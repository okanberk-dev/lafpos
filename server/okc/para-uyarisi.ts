import { and, asc, desc, eq, inArray, isNull, or, sql } from 'drizzle-orm';
import { tl } from '@shared/money';
import type { PaidItem } from '@shared/order-calc';
import type { OrderDTO, ParaUyariKodu, ParaUyarisiDTO } from '@shared/types';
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
 * olduğunu ekran söyler (`elle`), kalem seçilen ödemede kalemi belirler; başka müşterinin ödemesi sayılmaz. Adisyon kilitli
 * kalmaz: elle ödeme, adisyonun iptali ve cihazdaki fiş iptali onu bitirir. K-302 eksik tutar alınınca ya da adisyon kapanınca kendisi
 * kapanır, adisyon yeniden açılınca dönmez.
 */
export type { ParaUyariKodu };

/** Fişin sonucuna eklenen alanlar */
export interface FisUyarisi {
  uyari: ParaUyariKodu;
  uyariAt: number;
  /** K-302: ödemesi olmayan tutar (kuruş) */
  uyariTutar?: number;
  /** Hata kaydının satırı */
  uyariKayit?: number;
  /**
   * Kapatıldıysa: ne zaman, kim. `kapali`: o sırada adisyon açık değildi (elle işlenecek tutar yok; fişin parası geri verilir
   * ya da fiş iptal edilir). `kendi`: K-302 eksik tutar alınınca kendisi kapandı
   */
  uyariOnay?: { at: number; kim: string | null; kapali?: true; kendi?: true };
  /**
   * K-301: tutarı elle işleyen ödemeler ve bu fişe düşen kısımları (kuruş). İptal edilen ödeme sayılmaz; kimliği `null` olan
   * kalem iadesiyle müşteriye geri verildi, yeniden beklenmez
   */
  uyariElle?: { id: string | null; tutar: number }[];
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

/** Yazılamayan uyarıyı bellekte tutar. Döner: bu fişin ilk uyarısı mı (olay bir kez yayılır) */
export function bellegeYaz(u: Omit<ParaUyarisiDTO, 'kapali'>, yaz: () => void): boolean {
  if (bellekte.has(u.id)) return false;
  bellekte.set(u.id, { u, yaz });
  return true;
}
export const bellektenSil = (receiptId: string): boolean => bellekte.delete(receiptId);
export const bellekteMi = (receiptId: string): boolean => bellekte.has(receiptId);

/** Bellekte bekleyen fişin cihazdaki iptali de yazılamadı: kilit durur, bundan sonra yazılacak olan iptaldir */
export function bellekteIptalEt(receiptId: string, yaz: () => void): void {
  const b = bellekte.get(receiptId);
  if (b) bellekte.set(receiptId, { u: b.u, yaz, iptal: true });
}
export const bellekteIptalMi = (receiptId: string): boolean => !!bellekte.get(receiptId)?.iptal;

/** Bellekteki uyarının sonucunu yeniden işlemeyi dener. Döner: artık bellekte değil mi (yazıldı) */
export function bellektenYaz(receiptId: string): boolean {
  const b = bellekte.get(receiptId);
  if (!b) return true;
  try {
    b.yaz();
  } catch {
    // Hâlâ yazılamıyor: bellekte kalır, sonra yeniden denenir; kapatmak isteyene söylenir (`uyariyiKapat`)
    return false;
  }
  return !bellekte.has(receiptId);
}

/** Bellekte uyarı varken 30 sn'de bir yeniden dener (ağa çıkmaz; sorgu döngüsü iptal sayılan sepeti sormaz) */
export function bellegiYazdir(): boolean {
  for (const id of [...bellekte.keys()]) bellektenYaz(id);
  return bellekte.size === 0;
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

/** Ödemenin fişteki kalemlere düşen kısmı: kalem seçilerek alınan ödemede o kalemlerin tutarı, tutar ödemesinde hepsi */
function fiseDusen(p: { amount: number; items: PaidItem[] | null }, fis: { items: { itemId: string }[] }): number {
  if (!p.items?.length) return p.amount;
  const kalemler = new Set(fis.items.map((l) => l.itemId));
  return p.items.reduce((a, i) => a + (kalemler.has(i.itemId) ? (i.amount ?? 0) : 0), 0);
}

/** Uyarısı kapatılmış K-301 fişleri (bellekte bekleyen hariç) */
const kapatilmisK301 = (t: Tx | DB, orderId: string) =>
  t
    .select({ id: F.id, amount: F.amount, items: F.items, result: F.result })
    .from(F)
    .where(and(eq(F.orderId, orderId), inArray(F.status, [...UYARILI_DURUM]), K301, sql`json_extract(${F.result}, '$.uyariOnay') is not null`))
    .orderBy(asc(F.createdAt))
    .all()
    .filter((r) => !bellekte.has(r.id));

/**
 * Uyarısı kapatılmış K-301 fişlerinin elle işlenmeyi bekleyen tutarı ve kalemleri, fiş başına (karşılanan fiş de 0 ile
 * listededir). Yalnız `elleIsaretle`nin yazdığı, iptal edilmemiş ödemeler sayılır; uyarı adisyon açık değilken
 * kapatıldıysa ya da adisyon artık açık değilse 0
 */
export function elleIslenecek(t: Tx | DB, orderId: string): Map<string, { tutar: number; kalemler: string[] }> {
  const out = new Map<string, { tutar: number; kalemler: string[] }>();
  const bekleyen = kapatilmisK301(t, orderId);
  if (!bekleyen.length) return out;
  const acik = adisyonAcik(t, orderId);
  const gecerli = new Set(
    t
      .select({ id: schema.payments.id })
      .from(schema.payments)
      .where(and(eq(schema.payments.orderId, orderId), isNull(schema.payments.refundedAt)))
      .all()
      .map((p) => p.id),
  );
  for (const r of bekleyen) {
    const s = r.result as FisUyarisi;
    const islenen = (s.uyariElle ?? []).reduce((a, e) => a + (e.id == null || gecerli.has(e.id) ? e.tutar : 0), 0);
    out.set(r.id, { tutar: !acik || s.uyariOnay!.kapali ? 0 : Math.max(0, r.amount - islenen), kalemler: r.items.map((l) => l.itemId) });
  }
  return out;
}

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
  return { elle: { tutar: bekleyen.reduce((a, r) => a + r.tutar, 0), kalemler: [...new Set(bekleyen.flatMap((r) => r.kalemler))] } };
}

/**
 * Yazılan ödeme cihazda alınan parayı elle işliyorsa fişlerine not düşer: kalem seçildiyse o kalemlere düşen kısım, tutar
 * ödemesinde (yalnız ekran "Başka yoldan aldım" dediyse) beklenen tutar kadar. Öbür müşterinin ödemesi sayılmaz
 */
export function elleIsaretle(t: Tx, orderId: string, p: { id: string; amount: number; items: PaidItem[] | null }): void {
  let kalan = p.amount;
  const bekleyen = elleIslenecek(t, orderId);
  for (const r of bekleyen.size ? kapatilmisK301(t, orderId) : []) {
    const tutar = Math.min(kalan, bekleyen.get(r.id)?.tutar ?? 0, fiseDusen(p, r));
    if (tutar <= 0) continue;
    kalan -= tutar;
    const s = r.result as FisUyarisi;
    t.update(F)
      .set({ result: { ...s, uyariElle: [...(s.uyariElle ?? []), { id: p.id, tutar }] } })
      .where(eq(F.id, r.id))
      .run();
  }
}

/** Kalem iadesi ödemenin kalanını yeni kimlikle yazdı (`null`: kalan yok, hepsi geri verildi): elle işleme notu ona geçer */
export function elleTasi(t: Tx, orderId: string, eski: string, yeni: string | null): void {
  for (const r of kapatilmisK301(t, orderId)) {
    const s = r.result as FisUyarisi;
    if (!s.uyariElle?.some((e) => e.id === eski)) continue;
    t.update(F)
      .set({ result: { ...s, uyariElle: s.uyariElle.map((e) => (e.id === eski ? { ...e, id: yeni } : e)) } })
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
 * Kapatılmamış para uyarıları: K-301'ler üstte (ikinci kez para alınmasın), sonra en yeni. Tutar K-301'de fişin, K-302'de
 * ödemesi olmayan tutar. K-302 yalnız açık adisyonda; K-301 kapanan adisyonda da görünür (`kapali`: müşteri iki kez ödemiş
 * olabilir)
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
      return { id: r.id, orderId: r.orderId, no: r.no, kod: s.uyari, at: s.uyariAt ?? r.updatedAt, tutar: s.uyari === 'K-301' ? r.amount : (s.uyariTutar ?? null), kapali: r.durum !== 'acik', kayit: s.uyariKayit ?? null };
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

/** Fişin sonucunda K-301 var mı (kapatılmış da olsa): parası cihazda alındı, kalemleri cihaza yeniden gitmez */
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
 * sayılmaz. Fişe yazılır, adisyon yeniden açılınca dönmez
 */
export function eksikUyarisiniKapat(t: Tx, fx: Effects, orderId: string, kim: string | null, hepsi = false): void {
  const acik = t
    .select()
    .from(F)
    .where(and(eq(F.orderId, orderId), acikUyari, sql`json_extract(${F.result}, '$.uyari') = 'K-302'`))
    .orderBy(asc(F.createdAt))
    .all();
  if (!acik.length) return;
  const odemeler = hepsi ? [] : kasadaAlinan(t, orderId);
  for (const r of acik) {
    const s = r.result as FisUyarisi;
    if (!hepsi) {
      let eksik = s.uyariTutar ?? r.amount;
      for (const p of odemeler) {
        if (p.createdAt < s.uyariAt) continue;
        const pay = Math.min(eksik, p.kalan, fiseDusen(p, r));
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

/** Kasada alınan (cihaz fişinden gelmeyen, iptal edilmemiş) ödemeler, eskiden yeniye; `kalan` K-301'i elle işlemeyen kısım */
function kasadaAlinan(t: Tx, orderId: string) {
  const fisler = t.select({ paymentIds: F.paymentIds, result: F.result }).from(F).where(eq(F.orderId, orderId)).all();
  const cihazdan = new Set(fisler.flatMap((r) => r.paymentIds));
  const elle = new Map<string, number>();
  for (const r of fisler) for (const e of (r.result as Partial<FisUyarisi> | null)?.uyariElle ?? []) if (e.id) elle.set(e.id, (elle.get(e.id) ?? 0) + e.tutar);
  return t
    .select({ id: schema.payments.id, amount: schema.payments.amount, items: schema.payments.items, createdAt: schema.payments.createdAt })
    .from(schema.payments)
    .where(and(eq(schema.payments.orderId, orderId), isNull(schema.payments.refundedAt)))
    .orderBy(asc(schema.payments.createdAt))
    .all()
    .filter((p) => !cihazdan.has(p.id))
    .map((p) => ({ ...p, kalan: p.amount - (elle.get(p.id) ?? 0) }));
}

/**
 * "Anladım": uyarı kapanır, denetim kaydına yazılır. K-301'i ödeme iptali yetkilisi kapatır (kasiyer yetkili PIN'i sorulan
 * pencereyi görür). Uyarı bellekteyse önce cihazın sonucu yeniden işlenir: ödeme yazılırsa kapatılacak uyarı kalmaz
 */
export function uyariyiKapat(actor: Actor, receiptId: string): void {
  if (!bellektenYaz(receiptId)) throw conflict(ileti('hata.yazarkasa.uyariYazilamiyor'), 'okc_uyari_yazilamiyor');
  const fx = new Effects();
  tx((t) => {
    const r = t.select().from(F).where(eq(F.id, receiptId)).get();
    if (!r) throw notFound('Cihaz sepeti');
    const u = fisUyarisi(r, t);
    // Başka ekranda kapatıldı, ödeme bu arada yazıldı ya da fiş cihazda iptal edildi: yapılacak iş yok
    if (!u?.acik) return;
    const kapali = !adisyonAcik(t, r.orderId);
    const approverId =
      u.kod === 'K-301' ? need(actor, 'odeme.iade', undefined, kapali ? 'paraUyari.onayNedeniKapali' : 'paraUyari.onayNedeni') : need(actor, 'odeme.al', undefined, 'paraUyari.onayNedeniEksik');
    t.update(F)
      .set({ result: { ...(r.result as object), uyariOnay: { at: Date.now(), kim: approverId ?? actor.user.id, ...(kapali ? { kapali: true } : {}) } } })
      .where(eq(F.id, r.id))
      .run();
    const no = t.select({ no: schema.orders.no }).from(schema.orders).where(eq(schema.orders.id, r.orderId)).get()?.no;
    fx.audit(t, {
      userId: actor.user.id,
      approverId,
      action: 'okc.uyari_onay',
      severity: 'uyari',
      orderId: r.orderId,
      amount: u.kod === 'K-302' ? ((r.result as FisUyarisi).uyariTutar ?? r.amount) : r.amount,
      message: `#${no ?? '?'} adisyonun yazarkasa uyarısı (${u.kod}) kapatıldı`,
    });
    fx.emit({ topic: 'okc', kind: 'okc.uyari_kapandi', orderId: r.orderId, byUserId: actor.user.id });
  });
  fx.flush();
}
