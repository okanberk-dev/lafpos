import { and, asc, desc, eq, inArray, isNull, or, sql } from 'drizzle-orm';
import { type ElleBekleyen, fiseKalanAdet } from '@shared/elle-islem';
import { allocate, birimAdimi, paraKesri, tl } from '@shared/money';
import { type ItemPayLine, itemPayLines, itemsBreakdown, type PaidItem } from '@shared/order-calc';
import type { OrderDTO, ParaUyariKodu, ParaUyarisiDTO } from '@shared/types';
import { kodluMetin } from '@shared/uyari-kodlari';
import { db, type DB, schema, tx, type Tx } from '../db/client';
import { type Actor, need } from '../lib/auth';
import { Effects } from '../lib/effects';
import { conflict, HttpError, ileti, notFound } from '../lib/http';

/**
 * Yazarkasanın para uyarıları (28 Aralık 2026): cihaz parayı aldı ama ödeme adisyona yazılamadı (K-301) ya da cihaz fişi
 * eksik ödemeyle kapattı (K-302). Uyarı fişin sonucunda (`fiscal_receipts.result`) durur, ayrı sütun değil: sayfa ve kasa
 * programı yeniden açılsa da kaybolmaz, önceki sürüme dönüş açık kalır (eski sürüm bu alanlara bakmaz). Bir yetkili
 * "Anladım" diyene ya da fiş cihazda iptal edilene kadar bütün ekranlarda görünür.
 *
 * K-301 açıkken adisyonun tutarı değişmez, ödeme alınmaz, cihaza sepet gitmez (409 `okc_alindi`). "Anladım"dan sonra fişin
 * tutarı yalnız elle işlenir ("Başka yoldan aldım"): kalemleri cihaza yeniden gitmez, tutar işlenene kadar indirim, iptal
 * edilen kalem, ikram ve taşıma da beklenir (409 `okc_elle`; tutar adisyona sığmaz olurdu). Hangi ödemenin elle işleme
 * olduğunu ekran söyler (`elle`); öyle yazılan ödeme cihazın aldığından fazla olamaz, fişin dışındaki kalemi de içeremez
 * (`elleDagit`): fazlası alınmamış parayı alınmış gösterirdi. Söylemeyen ödemede kalemi ve adedi belirler; başka müşterinin
 * ödemesi sayılmaz. Adisyon kilitli kalmaz: elle ödeme, adisyonun iptali ve cihazdaki fiş iptali onu bitirir. K-302 eksik
 * tutar alınınca ya da adisyon kapanınca kendisi kapanır, adisyon yeniden açılınca dönmez.
 *
 * Cihazın parası adisyona sığmayabilir (`k301Durumu`): adisyon kapandı, kalemler başka yoldan ödendi. Sığmayan kısım elle
 * işlenmez, müşteriye geri verilir. "Anladım"dan sonra adisyon o para işlenmeden kapanır, iptal edilir ya da kalemleri başka
 * yoldan ödenirse uyarı döner. Geri verildi denen kısım bir daha istenmez; yalnız adisyonun ödemesi iptal edilip o kısmın
 * yeri açılınca bir kez sorulur (`geri`): para döndü mü, hâlâ bizde mi (`uyarilariTazele`; bağımsız inceleme, 29 Aralık 2026)
 */
export type { ParaUyariKodu };

/** Fişin sonucuna eklenen alanlar */
export interface FisUyarisi {
  uyari: ParaUyariKodu;
  uyariAt: number;
  /** K-301: cihazın gerçekten aldığı (fişin ikram edilen kısmı hariç); K-302: ödemesi olmayan tutar (kuruş) */
  uyariTutar?: number;
  /** Hata kaydının satırı */
  uyariKayit?: number;
  /**
   * Kapatıldıysa: ne zaman, kim. `kapali`: o sırada paranın adisyonda yeri yoktu (adisyon kapalı ya da kalemler başka yoldan
   * ödenmiş: elle işlenecek tutar yok; para geri verilir ya da fiş iptal edilir). `kendi`: K-302 eksik tutar alınınca kendisi
   * kapandı
   */
  uyariOnay?: { at: number; kim: string | null; kapali?: true; kendi?: true };
  /**
   * K-301: tutarı elle işleyen ödemeler ve bu fişe düşen kısımları (kuruş). İptal edilen ödeme sayılmaz; kimliği `null` olan
   * müşteriye geri verildi (kalem iadesi, satış iptali), yeniden beklenmez. `soz`: geri verildiğini uyarıyı kapatan kişi
   * söyledi
   */
  uyariElle?: ElleNotu[];
}
interface ElleNotu {
  id: string | null;
  tutar: number;
  soz?: true;
}

const F = schema.fiscalReceipts;
/** Uyarı taşıyabilen durumlar: fişi iptal edilen ve tamamlanan sepetin uyarısı biter */
const UYARILI_DURUM = ['hata', 'iptal', 'silindi'] as const;
const K301 = sql`json_extract(${F.result}, '$.uyari') = 'K-301'`;
const acikUyari = and(inArray(F.status, [...UYARILI_DURUM]), sql`json_extract(${F.result}, '$.uyari') in ('K-301', 'K-302')`, sql`json_extract(${F.result}, '$.uyariOnay') is null`);

/**
 * Veritabanına yazılamayan uyarılar (disk dolu, veritabanı kilitli): o sürede uyarı ve kilidi buradan gösterilir. `yaz` cihazın
 * sonucunu yeniden işler (ödeme yazılır ya da uyarı fişe geçer); bekleyen sepette bunu cihaz sorgusu da yapar, iptal sayılan
 * sepeti kimse sormaz. Yazılınca silinir. `iptal`: fiş bu arada cihazda iptal edildi ama o da yazılamadı; bekleyen artık
 * iptaldir, "ödendi" yeniden işlenmez (müşteriye dönen para adisyona yazılırdı)
 */
const bellekte = new Map<string, { u: Omit<ParaUyarisiDTO, 'kapali'>; yaz: () => void; iptal?: true }>();
/**
 * Uyarısı olmayan fişin (ödemesi adisyona yazılmıştı) cihazdaki iptali yazılamadı: uyarı göstermez, yalnız yeniden denenir.
 * Unutulsa müşteriye dönen para adisyonda ödenmiş kalırdı (28 Aralık 2026)
 */
const bekleyenIptal = new Map<string, () => void>();

/** Yazılamayan uyarıyı bellekte tutar. Döner: bu fişin ilk uyarısı mı (olay bir kez yayılır) */
export function bellegeYaz(u: Omit<ParaUyarisiDTO, 'kapali'>, yaz: () => void): boolean {
  if (bellekte.has(u.id)) return false;
  bellekte.set(u.id, { u, yaz });
  return true;
}
/** Fişin sonucu yazıldı: bekleyen iptali de kalmaz. Döner: ekranlarda uyarısı var mıydı */
export function bellektenSil(receiptId: string): boolean {
  bekleyenIptal.delete(receiptId);
  return bellekte.delete(receiptId);
}
export const bellekteMi = (receiptId: string): boolean => bellekte.has(receiptId);

/**
 * Fişin cihazdaki iptali yazılamadı: hatırlanır, bundan sonra yazılacak olan iptaldir. "Ödendi"si de bellekteyse uyarısı ve
 * kilidi durur. Döner: bu fişin ilk bekleyen iptali mi (hata kaydına bir kez)
 */
export function bellekteIptalEt(receiptId: string, yaz: () => void): boolean {
  const ilk = !bellekteIptalMi(receiptId);
  const b = bellekte.get(receiptId);
  if (b) bellekte.set(receiptId, { u: b.u, yaz, iptal: true });
  else bekleyenIptal.set(receiptId, yaz);
  return ilk;
}
export const bellekteIptalMi = (receiptId: string): boolean => bekleyenIptal.has(receiptId) || !!bellekte.get(receiptId)?.iptal;

/** Bellekteki sonucu yeniden işlemeyi dener. Döner: artık bellekte değil mi (yazıldı) */
export function bellektenYaz(receiptId: string): boolean {
  const yaz = bellekte.get(receiptId)?.yaz ?? bekleyenIptal.get(receiptId);
  if (!yaz) return true;
  try {
    yaz();
  } catch {
    // Hâlâ yazılamıyor: bellekte kalır, sonra yeniden denenir; kapatmak isteyene söylenir (`uyariyiKapat`)
    return false;
  }
  // Yazılan iptalin beklemesi biter; uyarıyı kendi işlemi kaldırır (`bellektenSil`)
  bekleyenIptal.delete(receiptId);
  return !bellekte.has(receiptId);
}

/** Bellektekileri yeniden dener. Döner: bekleyen kalmadı mı */
export function bellegiYazdir(): boolean {
  for (const id of [...bellekte.keys(), ...bekleyenIptal.keys()]) bellektenYaz(id);
  return bellekte.size === 0 && bekleyenIptal.size === 0;
}

let zaman: ReturnType<typeof setInterval> | null = null;
/** Bellekte bekleyen varken 30 sn'de bir yeniden dener (ağa çıkmaz; sorgu döngüsü iptal sayılan sepeti sormaz) */
export function bellegiYazdirDur(): void {
  if (zaman) return;
  zaman = setInterval(() => {
    if (!bellegiYazdir() || !zaman) return;
    clearInterval(zaman);
    zaman = null;
  }, 30_000);
  zaman.unref?.();
}

const adisyonAcik = (t: Tx | DB, orderId: string): boolean => {
  try {
    return t.select({ status: schema.orders.status }).from(schema.orders).where(eq(schema.orders.id, orderId)).get()?.status === 'acik';
  } catch {
    // Veritabanı okunamıyor: "müşteri iki kez ödemiş olabilir" denmez
    return true;
  }
};

/** Fişin sonucuna uyarı ekler; sonucun kendisi (Z ve fiş no) değişmez */
export const uyariliSonuc = (result: object, u: { kod: ParaUyariKodu; at: number; tutar?: number; kayit?: number }): object => ({
  ...result,
  uyari: u.kod,
  uyariAt: u.at,
  ...(u.tutar == null ? {} : { uyariTutar: u.tutar }),
  ...(u.kayit == null ? {} : { uyariKayit: u.kayit }),
});

type FisSatiri = Pick<typeof F.$inferSelect, 'id' | 'orderId' | 'status' | 'amount' | 'result' | 'paymentIds'>;
const uyariOf = (r: Pick<FisSatiri, 'status' | 'result'>): Partial<FisUyarisi> | null => {
  const s = r.result as Partial<FisUyarisi> | null;
  return s?.uyari && (UYARILI_DURUM as readonly string[]).includes(r.status) ? s : null;
};

type FisKalemi = { itemId: string; qty: number };

/** Kalem satırının adedinin bir kısmına düşen tutar (kuruş) */
const adetTutari = (i: PaidItem, adet: number): number => (adet <= 0 ? 0 : adet >= i.qty ? (i.amount ?? 0) : allocate(i.amount ?? 0, [adet, i.qty - adet], paraKesri())[0]!);

const kalemAdetleri = (l: FisKalemi[]): Map<string, number> => {
  const m = new Map<string, number>();
  for (const i of l) m.set(i.itemId, (m.get(i.itemId) ?? 0) + i.qty);
  return m;
};

/** Adisyonun K-301 fişleri (uyarısı açık ve kapatılmış; bellekte bekleyen hariç) */
const k301Fisleri = (t: Tx | DB, orderId: string) =>
  t
    .select({ id: F.id, amount: F.amount, items: F.items, result: F.result })
    .from(F)
    .where(and(eq(F.orderId, orderId), inArray(F.status, [...UYARILI_DURUM]), K301))
    .orderBy(asc(F.createdAt))
    .all()
    .filter((r) => !bellekte.has(r.id));

/** Cihazda alınıp adisyona yazılamayan paranın durumu */
interface K301Durumu {
  onay: FisUyarisi['uyariOnay'];
  /** Cihazın aldığının henüz elle işlenmeyen, geri verildi de denmeyen kısmı */
  kalan: number;
  /** Kalanın adisyona sığan kısmı: fişin ödenmemiş kalemlerinin bugünkü tutarı. Sığmayanı müşteri fazladan ödemiştir */
  sigan: number;
  /** Sığan kısmın kalemleri */
  kalemler: FisKalemi[];
  /** Fişin elle işlenmemiş bütün kalemleri, başka yoldan ödenmiş olsa da: cihaza yeniden gitmez */
  fiste: FisKalemi[];
  /** "Geri verildi" denmiş kısım ve onun adisyonda yeniden yeri olanı: döndü mü, bizde mi sorulur (0: sorulmaz) */
  soz: number;
  geri: number;
}

/** Kutuda yazan: önce geri verildi denmiş paranın sorusu. Yeri kapandıysa o da "geri verin" diye yazar */
const kutudaki = (d: K301Durumu): Pick<ParaUyarisiDTO, 'geri'> & { tutar: number; islenecek: number } =>
  d.geri > 0 ? { tutar: d.geri, islenecek: d.geri, geri: true } : { tutar: d.kalan || d.soz, islenecek: d.sigan };

/**
 * Adisyonun K-301 fişleri, fiş başına. İşlenmiş sayılan yalnız `elleIsaretle`nin yazdığı, iptal edilmemiş ödemelerdir;
 * kalemlerden o ödemelerde seçilenler düşer. Kalemi başka yoldan ödenen, ikram ya da iptal edilen fişin parası öbür
 * müşterilere yazılmaz (`sigan`). Aynı kaleme iki fiş düşüyorsa ilk fiş alır; parası geri verilmiş fiş en son bakılır
 */
function k301Durumu(t: Tx | DB, orderId: string): Map<string, K301Durumu> {
  const out = new Map<string, K301Durumu>();
  const fisler = k301Fisleri(t, orderId);
  if (!fisler.length) return out;
  const o = t.select({ status: schema.orders.status, total: schema.orders.total, paid: schema.orders.paid, totals: schema.orders.totals }).from(schema.orders).where(eq(schema.orders.id, orderId)).get();
  const odemeler = t
    .select({ id: schema.payments.id, items: schema.payments.items })
    .from(schema.payments)
    .where(and(eq(schema.payments.orderId, orderId), isNull(schema.payments.refundedAt)))
    .all();
  const satirlar = t.select().from(schema.orderItems).where(eq(schema.orderItems.orderId, orderId)).all();
  const lines = itemPayLines(satirlar.filter((i) => !i.voided && !i.complimentary), odemeler.map((p) => ({ items: p.items })));
  const totals = o?.totals ?? { lineNet: {} };
  let bos = o?.status === 'acik' ? Math.max(0, o.total - o.paid) : 0;
  const gecerli = new Map(odemeler.map((p) => [p.id, kalemAdetleri(p.items ?? [])]));
  const kalemsizOdeme = new Set(odemeler.filter((p) => !p.items?.length).map((p) => p.id));
  const geriVerilen = (r: (typeof fisler)[number]) => !!(r.result as FisUyarisi).uyariOnay?.kapali || elleNotu(r.result).some((e) => e.soz);
  const sirali = [...fisler.filter((x) => !geriVerilen(x)), ...fisler.filter(geriVerilen)].map((r) => {
    const s = r.result as FisUyarisi;
    const elle = elleNotu(s).filter((e) => !e.soz && (e.id == null || gecerli.has(e.id)));
    const fiste: FisKalemi[] = [];
    for (const [itemId, adet] of kalemAdetleri(r.items)) {
      let qty = adet;
      for (const id of new Set(elle.map((e) => e.id))) {
        const secilen = id == null ? undefined : gecerli.get(id);
        const dusen = Math.min(qty, secilen?.get(itemId) ?? 0);
        if (!dusen) continue;
        qty -= dusen;
        // Aynı ödemenin aynı adedi ikinci fişten düşmez
        secilen!.set(itemId, secilen!.get(itemId)! - dusen);
      }
      if (qty > 0) fiste.push({ itemId, qty });
    }
    // Kalem seçilmeden işlenen tutar da fişin ödenmemiş kalemlerini karşılamıştır
    const tutarla = elle.reduce((a, e) => a + (e.id != null && kalemsizOdeme.has(e.id) ? e.tutar : 0), 0);
    return { r, s, elle, fiste, tutarla };
  });
  for (const [sira, { r, s, elle, fiste, tutarla }] of sirali.entries()) {
    // Bölünemeyen satırda adet payları ödenme sırasına göre kuruş oynar: bu kadar fark beklenmez, geri de verilmez
    const kurus = r.items.reduce((a, i) => a + i.qty, 0) * birimAdimi(paraKesri());
    let hepsi = Math.max(0, (s.uyariTutar ?? r.amount) - elle.reduce((a, e) => a + e.tutar, 0));
    if (elle.length && !fiste.length && hepsi <= kurus) hepsi = 0;
    // Geri verildi denen kısım beklenmez, ama yeri varsa söylenir
    const soz = Math.min(hepsi, elleNotu(s).reduce((a, e) => a + (e.soz ? e.tutar : 0), 0));
    const kalan = hepsi - soz;
    // Parası geri verilip bitmiş fiş yer tutmaz: kalemi sıradaki fişe kalır
    const { tutar, kalemler } = hepsi > 0 || tutarla > 0 ? siganKalemler(totals, lines, fiste) : { tutar: 0, kalemler: [] };
    // Fişin kalem taşımayan kısmı (servis bedeli) kalemlerle birlikte sığar; satır tutarları yoksa (eski sepet) bilinmez
    const kalemsiz = r.items.every((i) => i.amount != null) ? Math.max(0, r.amount - r.items.reduce((a, i) => a + i.amount!, 0)) : 0;
    // Tutarla karşılanan kısım düşer; sırası sonra gelen fişin aynı kaleme işlediği de, satırda ona yetecek adet kalmadıysa.
    // Düşmezse fazlası öbür müşteriye yazılırdı
    const yetmez = (k: FisKalemi) => {
      const line = fiste.some((f) => f.itemId === k.itemId) ? lines.find((l) => l.id === k.itemId) : undefined;
      return !!line && line.qty - line.paidQty < k.qty;
    };
    const baskasi = sirali.slice(sira + 1).reduce((a, x) => a + (x.tutarla > 0 && x.fiste.some(yetmez) ? x.tutarla : 0), 0);
    const deger = Math.max(0, tutar + (kalemler.length ? kalemsiz : 0) - tutarla - baskasi);
    const yer = Math.min(bos, hepsi - deger <= kurus && kalemler.length ? hepsi : Math.min(hepsi, deger));
    const sigan = Math.min(yer, kalan);
    const geri = soz > 0 && yer - kalan > kurus ? yer - kalan : 0;
    bos -= yer;
    out.set(r.id, { onay: s.uyariOnay, kalan, sigan, kalemler: sigan > 0 ? kalemler : [], fiste, soz, geri });
  }
  return out;
}

/** Fişin kalemlerinden adisyonda ödenmemiş olanlar ve bugünkü tutarları; ayrılan adetler `lines`tan düşer */
function siganKalemler(totals: { lineNet: Record<string, number> }, lines: ItemPayLine[], fiste: FisKalemi[]): { tutar: number; kalemler: FisKalemi[] } {
  let tutar = 0;
  const kalemler: FisKalemi[] = [];
  for (const k of itemsBreakdown(totals, lines, fiste.map((i) => ({ lineId: i.itemId, qty: i.qty })), paraKesri())) {
    const line = lines.find((l) => l.id === k.lineId)!;
    line.paidQty += k.qty;
    if (line.paidAmount != null) line.paidAmount += k.amount;
    if (k.amount <= 0) continue;
    tutar += k.amount;
    kalemler.push({ itemId: k.lineId, qty: k.qty });
  }
  return { tutar, kalemler };
}

/**
 * Uyarısı kapatılmış K-301 fişlerinin elle işlenmeyi bekleyen tutarı ve kalemleri, fiş başına (karşılanan fiş de 0 ile
 * listededir). Para geri verildiyse (`kapali`), adisyon açık değilse ya da kalemler başka yoldan ödendiyse 0
 */
export function elleIslenecek(t: Tx | DB, orderId: string): Map<string, ElleBekleyen> {
  const out = new Map<string, ElleBekleyen>();
  for (const [id, d] of k301Durumu(t, orderId)) if (d.onay) out.set(id, d.onay.kapali ? { tutar: 0, kalemler: [] } : { tutar: d.sigan, kalemler: d.kalemler });
  return out;
}

/** K-301 fişlerinin elle işlenmemiş kalemleri, fiş başına: mali fişe girdiler, cihaza yeniden gitmezler (`fiscalHeldQty`) */
export const k301Kalemleri = (t: Tx | DB, orderId: string): Map<string, FisKalemi[]> => new Map([...k301Durumu(t, orderId)].map(([id, d]) => [id, d.fiste]));

/**
 * Kapatılmış K-301 uyarıları yeniden sorulur, ödeme alınınca, adisyon kapanınca ve iptal edilince: cihazın parası daha
 * işlenmeden adisyonda yeri kalmadıysa müşteri fazladan ödemiştir, uyarı "geri verin" diye döner. `yerAcildi`: adisyonun
 * ödemesi iptal edildi ya da ikram geri alındı; geri verildi denmiş paranın yeri açıldıysa aynı tutar yeniden alınmasın diye
 * uyarı döner (`geri`: para bizde mi, döndü mü sorulur). Kapatılmış fişin iptal edilen elle ödemesi de döner; yerini o anda
 * öbür fiş tutuyor olsa da (sırası gelince işlenir). Kalem iadesinin ara adımlarında çağrılmaz
 */
export function uyarilariTazele(t: Tx, fx: Effects, orderId: string, yerAcildi = false): void {
  uyariHaliDegisti(t, fx, orderId);
  const donen = [...k301Durumu(t, orderId)].filter(([, d]) => d.onay && (d.geri > 0 ? yerAcildi : d.kalan > 0 && (d.onay.kapali ? yerAcildi : d.sigan <= 0)));
  for (const [id] of donen) {
    const r = t.select().from(F).where(eq(F.id, id)).get()!;
    const { uyariOnay: _, ...s } = r.result as FisUyarisi;
    t.update(F).set({ result: s }).where(eq(F.id, id)).run();
    uyariOlayi(fx, r, 'K-301', kodluMetin('tr', 'K-301', { kayit: s.uyariKayit }), { kayit: s.uyariKayit }, t);
  }
}

/** Açık uyarının söylediği iş adisyona bağlıdır (işle, geri ver): adisyon değişince ekranlar uyarıyı yeniden okur */
export function uyariHaliDegisti(t: Tx, fx: Effects, orderId: string): void {
  if (alinmisOdemeVar(t, orderId)) fx.emit({ topic: 'okc', kind: 'okc.uyari_degisti', orderId });
}

/** Adisyonun numarası ve açık mı; veritabanı okunamıyorsa (uyarı yine de çıksın) bilinmez */
export const adisyonOzeti = (orderId: string, t: Tx | DB = db): { no?: number; kapali: boolean } => {
  try {
    const o = t.select({ no: schema.orders.no, status: schema.orders.status }).from(schema.orders).where(eq(schema.orders.id, orderId)).get();
    return { no: o?.no, kapali: !!o && o.status !== 'acik' };
  } catch {
    return { kapali: false };
  }
};

/** K-301'in adisyondaki durumu; okunamıyorsa bilinmez */
const durumu = (t: Tx | DB, orderId: string, receiptId: string): K301Durumu | undefined => {
  try {
    return k301Durumu(t, orderId).get(receiptId);
  } catch {
    // Veritabanı okunamıyor: "geri verin" denmez, uyarı "yeniden almayın" der
    return undefined;
  }
};

/**
 * Para uyarısının olayı: kod, adisyon no, tutar ve adisyonun kapanmış olduğu da gider, ekran cümleyi kendi dilinde kurar;
 * `message` eski sekmenin okuduğu
 */
export function uyariOlayi(fx: Effects, r: { id: string; orderId: string; amount: number }, kod: ParaUyariKodu, message: string, ek: { kayit?: number; tutar?: number } = {}, t: Tx | DB = db): void {
  const { no, kapali } = adisyonOzeti(r.orderId, t);
  const d = kod === 'K-301' ? durumu(t, r.orderId, r.id) : undefined;
  const kutu = d && kutudaki(d);
  fx.emit({
    topic: 'okc',
    kind: 'okc.error',
    orderId: r.orderId,
    message,
    kod,
    tutar: kutu?.tutar ?? ek.tutar ?? r.amount,
    kapali,
    ...(kutu ? { islenecek: kutu.islenecek } : {}),
    ...(kutu?.geri ? { geri: true } : {}),
    ...(no == null ? {} : { no }),
    ...(ek.kayit == null ? {} : { kayit: ek.kayit }),
  });
}

/** Fişlerin elle işlenmeyi bekleyen kalemleri tek listede */
const birlesik = (l: ElleBekleyen[]): Map<string, number> => kalemAdetleri(l.flatMap((r) => r.kalemler));

/** Elle işlenmeyi bekleyen toplam (kuruş) */
export const elleToplami = (t: Tx | DB, orderId: string): number => [...elleIslenecek(t, orderId).values()].reduce((a, r) => a + r.tutar, 0);

/**
 * Adisyonun yanıtındaki `elle` alanı: elle işlenecek tutar ve kalemleri. Ödenenle aynı yanıtta gider: ödeme penceresi eski
 * tutarı gösterip aynı parayı iki kez yazdırmasın. Bekleyen tutar yoksa alan hiç yok
 */
export function elleAlani(t: Tx | DB, order: { id: string; status: string }): Pick<OrderDTO, 'elle'> {
  if (order.status !== 'acik') return {};
  const bekleyen = [...elleIslenecek(t, order.id).values()].filter((r) => r.tutar > 0);
  if (!bekleyen.length) return {};
  const cari = [...cariSinirlari(t, order.id).values()].reduce((a, x) => a + x, 0);
  return { elle: { tutar: bekleyen.reduce((a, r) => a + r.tutar, 0), kalemler: [...birlesik(bekleyen)].map(([itemId, qty]) => ({ itemId, qty })), ...(cari > 0 ? { cari } : {}) } };
}

/** Bekleyen fişlerin cihazda açık hesaba kapatılan, müşterinin borcuna daha yazılmamış kısmı, fiş başına */
function cariSinirlari(t: Tx | DB, orderId: string): Map<string, number> {
  const bekleyen = elleIslenecek(t, orderId);
  const out = new Map<string, number>();
  for (const r of k301Fisleri(t, orderId)) {
    const cihazda = ((r.result as { payments?: { kind?: string; amount: number }[] }).payments ?? []).reduce((a, p) => a + (p.kind === 'cari' ? p.amount : 0), 0);
    if (cihazda <= 0) continue;
    const yazilan = new Set(
      t
        .select({ id: schema.payments.id })
        .from(schema.payments)
        .innerJoin(schema.paymentMethods, eq(schema.paymentMethods.id, schema.payments.methodId))
        .where(and(eq(schema.payments.orderId, orderId), isNull(schema.payments.refundedAt), eq(schema.paymentMethods.kind, 'cari')))
        .all()
        .map((p) => p.id),
    );
    const kalan = cihazda - elleNotu(r.result).reduce((a, e) => a + (e.id && yazilan.has(e.id) ? e.tutar : 0), 0);
    out.set(r.id, Math.max(0, Math.min(kalan, bekleyen.get(r.id)?.tutar ?? 0)));
  }
  return out;
}

/**
 * Cihazın aldığı para müşterinin borcuna yazılmaz (409 `okc_elle`): para alınmış, borç da kalmış olurdu. Cihazın açık hesaba
 * kapattığı kısım hariç. `dagilim`: ödemenin fişlere düşen kısmı (`elleDagit`)
 */
export function assertElleCari(t: Tx | DB, orderId: string, dagilim: Map<string, number>): void {
  if (!dagilim.size) return;
  const sinir = cariSinirlari(t, orderId);
  for (const [id, tutar] of dagilim) if (tutar > (sinir.get(id) ?? 0)) throw conflict(ileti('hata.yazarkasa.elleCari', { tutar: tl(elleToplami(t, orderId)) }), 'okc_elle');
}

/**
 * Ödemenin cihazda alınan paraya düşen kısmı, fiş başına (yazılmadan önce hesaplanır). `elle`: ekran "Başka yoldan aldım"
 * dedi, ödemenin tamamı o para olmalıdır: tutarı bekleyeni aşarsa, fişin dışında kalem ya da adet içerirse 409 `okc_elle`
 * (fazlası alınmamış parayı alınmış gösterir, hesap eksik parayla kapanırdı). Demediyse yalnız kalem seçilen ödemede fişin
 * kalemlerine düşen kısım sayılır; satırın fişte olmayan adedi önce ödenir. `odenmemis`: satırın bu ödemeden önceki adedi.
 * `cari`: açık hesap ödemesi önce cihazın açık hesaba kapattığı kısma düşer, öbür türler önce onun dışındakine
 */
export function elleDagit(t: Tx | DB, orderId: string, p: { amount: number; items: PaidItem[] | null }, elle: boolean, cari: boolean, odenmemis: (itemId: string) => number): Map<string, number> {
  const out = new Map<string, number>();
  if (!elle && !p.items?.length) return out;
  const bekleyen = [...elleIslenecek(t, orderId)].filter(([, r]) => r.tutar > 0);
  const fisteki = birlesik(bekleyen.map(([, r]) => r));
  /** Seçilen kalemlerin fişlere düşecek adedi ve tutarı; tutar ödemesinde null */
  const secim = p.items?.length
    ? p.items.map((i) => {
        const adet = elle ? Math.min(i.qty, fisteki.get(i.itemId) ?? 0) : fiseKalanAdet(i.qty, fisteki.get(i.itemId) ?? 0, odenmemis(i.itemId));
        return { itemId: i.itemId, qty: adet, amount: adetTutari(i, adet) };
      })
    : null;
  const sinir = cariSinirlari(t, orderId);
  const cariPayi = (id: string) => sinir.get(id) ?? 0;
  const sirali = [...bekleyen].sort(([a], [b]) => (cari ? cariPayi(b) - cariPayi(a) : cariPayi(a) - cariPayi(b)));
  let kalan = p.amount;
  const yaz = (id: string, tutar: number) => {
    if (tutar <= 0) return;
    kalan -= tutar;
    out.set(id, (out.get(id) ?? 0) + tutar);
  };
  if (!secim) for (const [id, r] of sirali) yaz(id, Math.min(kalan, cari ? cariPayi(id) : r.tutar - cariPayi(id)));
  for (const [id, r] of sirali) {
    let pay = kalan;
    if (secim) {
      pay = 0;
      const adetler = kalemAdetleri(r.kalemler);
      for (const s of secim) {
        const adet = Math.min(s.qty, adetler.get(s.itemId) ?? 0);
        const tutar = adetTutari(s, adet);
        pay += tutar;
        s.qty -= adet;
        s.amount -= tutar;
      }
    }
    yaz(id, Math.min(kalan, r.tutar - (out.get(id) ?? 0), pay));
  }
  if (elle && kalan > 0) throw conflict(ileti('hata.yazarkasa.elleFazla', { tutar: tl(bekleyen.reduce((a, [, r]) => a + r.tutar, 0)) }), 'okc_elle');
  return out;
}

/** Fişin sonucundaki elle işleme notu; fiş cihazda iptal edilince de saklanır (`elleOdemeleri`) */
export const elleNotu = (result: unknown): ElleNotu[] => (result as Partial<FisUyarisi> | null)?.uyariElle ?? [];

/** Yazılan ödemenin cihazda alınan parayı işleyen kısmı (`elleDagit`) fişlerine not düşer */
export function elleIsaretle(t: Tx, orderId: string, paymentId: string, dagilim: Map<string, number>): void {
  for (const r of dagilim.size ? k301Fisleri(t, orderId) : []) {
    const tutar = dagilim.get(r.id);
    if (!tutar) continue;
    const s = r.result as FisUyarisi;
    t.update(F)
      .set({ result: { ...s, uyariElle: [...(s.uyariElle ?? []), { id: paymentId, tutar }] } })
      .where(eq(F.id, r.id))
      .run();
  }
}

/**
 * Fişi cihazda iptal edilen K-301'i elle işlemiş, hâlâ geçerli ödemeler. `geri`: tamamı bu fişin (ve daha önce iptal edilmiş
 * fişlerin) parası, fişle birlikte geri alınır. `kalan`: başka parayla (öbür kalem ya da geçerli başka fiş) aynı ödemede olan
 * kısım; ödeme bölünmez, kişi düzeltir
 */
export function elleOdemeleri(t: Tx | DB, r: { id: string; orderId: string; result: unknown }): { hepsi: string[]; geri: string[]; kalan: number } {
  const tutarlar = new Map<string, number>();
  const ekle = (result: unknown, yalniz?: Set<string>) => {
    for (const e of elleNotu(result)) if (e.id && (!yalniz || yalniz.has(e.id))) tutarlar.set(e.id, (tutarlar.get(e.id) ?? 0) + e.tutar);
  };
  ekle(r.result);
  const hepsi = [...tutarlar.keys()];
  if (!hepsi.length) return { hepsi, geri: [], kalan: 0 };
  const buFisin = new Map(tutarlar);
  for (const x of t.select({ id: F.id, result: F.result }).from(F).where(and(eq(F.orderId, r.orderId), eq(F.status, 'fis_iptal'))).all()) if (x.id !== r.id) ekle(x.result, new Set(hepsi));
  const geri: string[] = [];
  let kalan = 0;
  for (const p of t.select({ id: schema.payments.id, amount: schema.payments.amount }).from(schema.payments).where(and(inArray(schema.payments.id, hepsi), isNull(schema.payments.refundedAt))).all()) {
    if (p.amount <= tutarlar.get(p.id)!) geri.push(p.id);
    else kalan += buFisin.get(p.id)!;
  }
  return { hepsi, geri, kalan };
}

/**
 * Kalem iadesi ödemenin kalanını yeni kimlikle yazdı: elle işleme notu ona geçer, sığmayan kısmı geri verilmiş sayılır.
 * `yeni` yoksa (kalan yok ya da satış iptal edildi) hepsi geri verilmiştir
 */
export function elleTasi(t: Tx, orderId: string, eski: string, yeni: { id: string; amount: number } | null): void {
  let yer = yeni?.amount ?? 0;
  for (const r of t.select({ id: F.id, result: F.result }).from(F).where(eq(F.orderId, orderId)).all()) {
    const elle = elleNotu(r.result);
    if (!elle.some((e) => e.id === eski)) continue;
    t.update(F)
      .set({
        result: {
          ...(r.result as object),
          uyariElle: elle.flatMap((e): ElleNotu[] => {
            if (e.id !== eski) return [e];
            const kalan = Math.min(e.tutar, yer);
            yer -= kalan;
            return [
              ...(yeni && kalan > 0 ? [{ id: yeni.id, tutar: kalan }] : []),
              ...(e.tutar > kalan ? [{ id: null, tutar: e.tutar - kalan }] : []),
            ];
          }),
        },
      })
      .where(eq(F.id, r.id))
      .run();
  }
}

/** Fişin uyarısı (adisyondaki fiş satırı): kod, kapatıldı mı; kapatılan K-301'de elle işlenecek tutar */
export function fisUyarisi(r: FisSatiri, t: Tx | DB = db): { kod: ParaUyariKodu; acik: boolean; kayit: number | null; elle?: number } | null {
  const bellek = bellekte.get(r.id)?.u;
  if (bellek) return { kod: bellek.kod, acik: true, kayit: bellek.kayit };
  const s = uyariOf(r);
  if (!s) return null;
  const acik = !s.uyariOnay;
  return { kod: s.uyari!, acik, kayit: s.uyariKayit ?? null, ...(s.uyari === 'K-301' && !acik ? { elle: elleIslenecek(t, r.orderId).get(r.id)?.tutar ?? 0 } : {}) };
}

/**
 * Kapatılmamış para uyarıları: K-301'ler üstte (ikinci kez para alınmasın), sonra en yeni. Tutar K-301'de cihazda alınıp
 * işlenmeyen, K-302'de ödemesi olmayan tutar. K-302 yalnız açık adisyonda; K-301 kapanan adisyonda da görünür (`kapali`:
 * müşteri iki kez ödemiş olabilir; `islenecek` 0: adisyon açık ama kalemler başka yoldan ödenmiş)
 */
export function paraUyarilari(): ParaUyarisiDTO[] {
  const rows = db
    .select({ id: F.id, orderId: F.orderId, amount: F.amount, result: F.result, updatedAt: F.updatedAt, no: schema.orders.no, durum: schema.orders.status })
    .from(F)
    .innerJoin(schema.orders, eq(schema.orders.id, F.orderId))
    .where(and(acikUyari, or(K301, eq(schema.orders.status, 'acik'))))
    .orderBy(desc(K301), desc(F.updatedAt))
    .limit(20)
    .all()
    .filter((r) => !bellekte.has(r.id))
    .map((r): ParaUyarisiDTO => {
      const s = r.result as FisUyarisi;
      const d = s.uyari === 'K-301' ? k301Durumu(db, r.orderId).get(r.id) : undefined;
      const kutu = d && kutudaki(d);
      return {
        id: r.id,
        orderId: r.orderId,
        no: r.no,
        kod: s.uyari,
        at: s.uyariAt ?? r.updatedAt,
        tutar: kutu ? kutu.tutar : (s.uyariTutar ?? null),
        islenecek: kutu ? kutu.islenecek : null,
        kapali: r.durum !== 'acik',
        ...(kutu?.geri ? { geri: true } : {}),
        kayit: s.uyariKayit ?? null,
      };
    });
  const bellek = [...bellekte.values()].map(({ u }): ParaUyarisiDTO => ({ ...u, kapali: !adisyonAcik(db, u.orderId) }));
  return [...bellek, ...rows].sort((a, b) => a.kod.localeCompare(b.kod) || b.at - a.at);
}

/** Kapatılmamış para uyarısı var mı (yazarkasası kapatılmış kasanın açılış verisi; server/services/bootstrap.ts) */
export const paraUyarisiVar = (): boolean => paraUyarilari().length > 0;

/** Adisyonda kapatılmamış K-301 var mı: para cihazda alındı, adisyona yazılmadı */
export function alinmisOdemeVar(t: Tx | DB, orderId: string): boolean {
  for (const { u } of bellekte.values()) if (u.orderId === orderId && u.kod === 'K-301') return true;
  return !!t
    .select({ id: F.id })
    .from(F)
    .where(and(eq(F.orderId, orderId), acikUyari, K301))
    .get();
}

/** Fişin sonucunda para uyarısı var mı (kapatılmış da olsa): cihaz fişi kesti, kalemleri cihaza yeniden gitmez */
export const uyariliFis = (result: unknown): boolean => !!(result as Partial<FisUyarisi> | null)?.uyari;

/** Fişin sonucunda K-301 var mı (kapatılmış da olsa): parası cihazda alındı */
export const cihazdaAlinmis = (result: unknown): boolean => (result as Partial<FisUyarisi> | null)?.uyari === 'K-301';

/** Fişin sonucunda kapatılmamış K-301 var mı */
export const alinmisOdemeSonucu = (result: unknown): boolean => cihazdaAlinmis(result) && !(result as FisUyarisi).uyariOnay;

/** İkinci kez para alınmasın: K-301 kapatılmadan bu adisyonun hesabı değişmez, ödeme alınmaz, cihaza sepet gitmez */
export function assertAlinmisOdemeYok(t: Tx | DB, orderId: string) {
  if (alinmisOdemeVar(t, orderId)) throw alinmisOdeme();
}

export const alinmisOdeme = () => new HttpError(409, ileti('uyariKod.K301.ret'), 'okc_alindi', { kod: 'K-301' });

/** Cihazda alınan tutar elle işlenmeden hesap küçülmez: tutar adisyona sığmaz olurdu (409 `okc_elle`) */
export function assertElleIslendi(t: Tx | DB, orderId: string) {
  const elle = elleToplami(t, orderId);
  if (elle > 0) throw conflict(ileti('hata.yazarkasa.onceElle', { tutar: tl(elle) }), 'okc_elle');
}

/** Ekran elle işlemeyi gönderdi ama beklenen tutar yok (başka ekran işledi, fiş iptal edildi): ikinci kez yazılmaz */
export function assertElleBekliyor(t: Tx | DB, orderId: string) {
  if (elleToplami(t, orderId) <= 0) throw conflict(ileti('hata.yazarkasa.elleYok'), 'okc_elle_yok');
}

/**
 * Eksik ödemenin uyarısı (K-302) kendisi kapanır: uyarıdan sonra alınan ödemeler eksiği karşıladı ya da adisyon kapandı
 * (`hepsi`). Başka kalemin ödemesi, cihazın fişleri ve K-301'i elle işleyen kısım eksiği karşılamaz; aynı para iki uyarıya
 * sayılmaz. Fişe yazılır, adisyon yeniden açılınca dönmez. `cihazinki`: cihazdan şimdi yazılan, fişine daha işlenmemiş
 * ödemeler
 */
export function eksikUyarisiniKapat(t: Tx, fx: Effects, orderId: string, kim: string | null, hepsi = false, cihazinki: string[] = []): void {
  const acik = t
    .select()
    .from(F)
    .where(and(eq(F.orderId, orderId), acikUyari, sql`json_extract(${F.result}, '$.uyari') = 'K-302'`))
    .orderBy(asc(F.createdAt))
    .all();
  if (!acik.length) return;
  const odemeler = hepsi ? [] : gecerliOdemeler(t, orderId, cihazinki);
  const satirlar = hepsi ? [] : t.select({ id: schema.orderItems.id, qty: schema.orderItems.qty }).from(schema.orderItems).where(eq(schema.orderItems.orderId, orderId)).all();
  for (const r of acik) {
    const s = r.result as FisUyarisi;
    if (!hepsi) {
      let eksik = s.uyariTutar ?? r.amount;
      const fisteki = kalemAdetleri(r.items);
      // Satırın bu fişte olmayan adedi: önce o ödenir (öbür müşterinin malı aynı satırdadır)
      const oburleri = new Map(satirlar.map((i) => [i.id, Math.max(0, i.qty - (fisteki.get(i.id) ?? 0))]));
      for (const p of odemeler) {
        let pay = p.items?.length ? 0 : p.amount;
        for (const i of p.items ?? []) {
          const fisin = fisteki.get(i.itemId) ?? 0;
          const obur = Math.min(i.qty, oburleri.get(i.itemId) ?? 0);
          oburleri.set(i.itemId, (oburleri.get(i.itemId) ?? 0) - obur);
          pay += adetTutari(i, Math.min(fisin, i.qty - obur));
        }
        if (p.cihazdan || p.createdAt < s.uyariAt) continue;
        pay = Math.min(eksik, p.kalan, pay);
        p.kalan -= pay;
        eksik -= pay;
      }
      if (eksik > 0) continue;
    }
    t.update(F)
      .set({ result: { ...s, uyariOnay: { at: Date.now(), kim, kendi: true } } })
      .where(eq(F.id, r.id))
      .run();
    fx.emit({ topic: 'okc', kind: 'okc.uyari_kapandi', orderId, ...(kim ? { byUserId: kim } : {}) });
  }
}

/** İptal edilmemiş ödemeler, eskiden yeniye: `cihazdan` cihaz fişinden mi geldi, `kalan` K-301'i elle işlemeyen kısmı */
function gecerliOdemeler(t: Tx, orderId: string, cihazinki: string[]) {
  const fisler = t.select({ paymentIds: F.paymentIds, result: F.result }).from(F).where(eq(F.orderId, orderId)).all();
  const cihazdan = new Set([...fisler.flatMap((r) => r.paymentIds), ...cihazinki]);
  const elle = new Map<string, number>();
  for (const r of fisler) for (const e of elleNotu(r.result)) if (e.id) elle.set(e.id, (elle.get(e.id) ?? 0) + e.tutar);
  return t
    .select({ id: schema.payments.id, amount: schema.payments.amount, items: schema.payments.items, createdAt: schema.payments.createdAt })
    .from(schema.payments)
    .where(and(eq(schema.payments.orderId, orderId), isNull(schema.payments.refundedAt)))
    .orderBy(asc(schema.payments.createdAt))
    .all()
    .map((p) => ({ ...p, cihazdan: cihazdan.has(p.id), kalan: p.amount - (elle.get(p.id) ?? 0) }));
}

/**
 * "Anladım": uyarı kapanır, denetim kaydına yazılır. K-301'i ödeme iptali yetkilisi kapatır (kasiyer yetkili PIN'i sorulan
 * pencereyi görür). Uyarı bellekteyse önce cihazın sonucu yeniden işlenir: ödeme yazılırsa kapatılacak uyarı kalmaz.
 * `gorulen`: kişinin ekranında yazan durum; adisyon bu arada değiştiyse kapanmaz (409 `okc_uyari_degisti`), "geri verdim"
 * diyen kişinin sözü "elle işleyeceğim" sayılmasın. Kutu ne kadarının işleneceğini bilmiyorduysa (`islenecek` null) hepsi
 * işlenecek sanılmıştır. `geri`: geri verildi denmiş para için verilen cevap; başka işlenecek para varsa uyarı onun için
 * açık kalır
 */
export function uyariyiKapat(actor: Actor, receiptId: string, cevap: { gorulen?: Pick<ParaUyarisiDTO, 'tutar' | 'islenecek' | 'kapali'> | null; geri?: boolean | null } = {}): void {
  if (!bellektenYaz(receiptId)) throw conflict(ileti('hata.yazarkasa.uyariYazilamiyor'), 'okc_uyari_yazilamiyor');
  const fx = new Effects();
  tx((t) => {
    const r = t.select().from(F).where(eq(F.id, receiptId)).get();
    if (!r) throw notFound('Cihaz sepeti');
    const u = fisUyarisi(r, t);
    // Başka ekranda kapatıldı, ödeme bu arada yazıldı ya da fiş cihazda iptal edildi: yapılacak iş yok
    if (!u?.acik) return;
    const acik = adisyonAcik(t, r.orderId);
    const d = u.kod === 'K-301' ? k301Durumu(t, r.orderId).get(r.id) : undefined;
    // Paranın adisyonda yeri yok (kapalı ya da kalemler başka yoldan ödenmiş): elle işleme beklenmez, geri verilir
    const kapali = d ? (d.geri > 0 ? cevap.geri === true : d.sigan <= 0) : !acik;
    const g = cevap.gorulen;
    const kutu = d && kutudaki(d);
    if (kutu && (!!kutu.geri !== (cevap.geri != null) || (g && (g.kapali !== !acik || (g.tutar != null && g.tutar !== kutu.tutar) || (g.islenecek ?? kutu.tutar) !== kutu.islenecek)))) {
      throw conflict(ileti('hata.yazarkasa.uyariDegisti'), 'okc_uyari_degisti');
    }
    const approverId =
      u.kod === 'K-301'
        ? need(actor, 'odeme.iade', undefined, !acik ? 'paraUyari.onayNedeniKapali' : kapali ? 'paraUyari.onayNedeniFazla' : 'paraUyari.onayNedeni')
        : need(actor, 'odeme.al', undefined, 'paraUyari.onayNedeniEksik');
    // Geri verilen tutar not edilir, bir daha istenmez. Yeri açılınca sorulup yine "geri verildi" denmişse söz kesinleşir
    const notlar = elleNotu(r.result).filter((e) => !e.soz);
    if (d?.geri) {
      if (cevap.geri) notlar.push({ id: null, tutar: d.soz });
      else if (d.soz > d.geri) notlar.push({ id: null, tutar: d.soz - d.geri, soz: true });
    } else if (d) {
      const soz = d.soz + (kapali ? d.kalan : 0);
      if (soz > 0) notlar.push({ id: null, tutar: soz, soz: true });
    }
    const kapanir = !(d?.geri && d.kalan > 0);
    t.update(F)
      .set({
        result: {
          ...(r.result as object),
          ...(d ? { uyariElle: notlar } : {}),
          ...(kapanir ? { uyariOnay: { at: Date.now(), kim: approverId ?? actor.user.id, ...(kapali ? { kapali: true } : {}) } } : {}),
        },
      })
      .where(eq(F.id, r.id))
      .run();
    const no = t.select({ no: schema.orders.no }).from(schema.orders).where(eq(schema.orders.id, r.orderId)).get()?.no;
    fx.audit(t, {
      userId: actor.user.id,
      approverId,
      action: 'okc.uyari_onay',
      severity: 'uyari',
      orderId: r.orderId,
      amount: kutu ? kutu.tutar : ((r.result as FisUyarisi).uyariTutar ?? r.amount),
      message: cevap.geri == null ? `#${no ?? '?'} adisyonun yazarkasa uyarısı (${u.kod}) kapatıldı` : cevap.geri ? `#${no ?? '?'} adisyonda cihazın parası için "Geri verildi" dendi` : `#${no ?? '?'} adisyonda cihazın parası için "Para bizde" dendi`,
    });
    fx.emit({ topic: 'okc', kind: 'okc.uyari_kapandi', orderId: r.orderId, byUserId: actor.user.id });
  });
  fx.flush();
}
