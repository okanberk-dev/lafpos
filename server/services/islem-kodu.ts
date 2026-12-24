import { and, asc, eq, isNull } from 'drizzle-orm';
import { z } from 'zod';
import { DEGISIM_NOTU, gecenAsli, REFUND_REWRITE } from '@shared/degisim';
import { islemKoduBicimi, ISLEM_KODU_BICIM_METNI, islemKoduNormal, islemKoduTumGecmis } from '@shared/islem-kodu';
import { tl } from '@shared/money';
import { islemKoduAcik } from '@shared/profil';
import { cevir, type DilAnahtari } from '@shared/dil';
import { fmtDateTime, fmtTime, istanbulParts } from '@shared/time';
import type { IslemKoduSatiri } from '@shared/types';
import { type DB, schema, type Tx } from '../db/client';
import { type Actor, need } from '../lib/auth';
import type { Effects } from '../lib/effects';
import { bad, HttpError, ileti } from '../lib/http';
import { kasaProfili } from '../lib/profil';

/**
 * Ödemede işlem kodu (KP-18; shared/islem-kodu.ts, docs/09-KENYA-PERAKENDE.md): ödemenin M-Pesa ya da kart onay kodu.
 * Yalnız profili varsayılan olmayan kasada ve ayarı boş olmayan türde (`payment_methods.reference`) okunur; öbür her
 * durumda gelen kod yok sayılır ve yazılmaz (Türkiye'nin çıktısı aynı: tests/islem-kodu-tr-sabit.test.ts).
 *
 * Kodun sorulduğu ödeme: `payments.reference` boş değil (kod girilmediyse boş metin `''`; Türkiye'de ve kod sorulmayan
 * türde hep null). Böyle ödemeye türün cinsi donar (`payment_reference_kinds`): türün cinsi ya da ayarı sonradan değişse de
 * geçmiş ödeme başka cinse taşınmaz, kapanmış günün listesi değişmez.
 *
 * Tekillik: aynı (donmuş) cinsteki iptal edilmemiş ödemeler arasında; mobil parada bütün geçmiş, öbür cinslerde aynı iş günü. Denetim ödemenin yazıldığı veritabanı işlemindedir (SQLite tek yazar: iki ödeme aynı kodu
 * yarışta alamaz). İkinci kullanım 409 `reference_taken`; istek `referenceOverride` ile yinelenirse ödeme iptaliyle aynı
 * yetki (`odeme.iade`, yoksa yetkili PIN'i) ister ve aşma denetim kaydına yazılır. İptal edilen ödemenin kodu serbesttir.
 */

type MethodRow = typeof schema.paymentMethods.$inferSelect;
type PaymentRow = typeof schema.payments.$inferSelect;

export interface IslemKoduGirdisi {
  reference?: string | null;
  referenceOverride?: boolean;
}

/**
 * Ödeme gövdelerinin kod alanları. Gevşek okunur: Türkiye'nin kasası bugün bilmediği alanı sessizce atar; burada da biçimi
 * ne olursa olsun reddedilmez, kodu taşımayan yerde yok sayılır (biçim denetimi `islemKoduDenetle`'de)
 */
export const islemKoduGovdesi = { reference: z.unknown().optional(), referenceOverride: z.unknown().optional() };

/** Gövdenin kod alanları servisin girdisine: metin olmayan kod yok, yalnız `true` aşma */
export function islemKoduGirdisi(g: { reference?: unknown; referenceOverride?: unknown }): { reference: string | null; referenceOverride: boolean } {
  return { reference: typeof g.reference === 'string' ? g.reference.slice(0, 200) : null, referenceOverride: g.referenceOverride === true };
}

/** Bu kasada bu türün ödemesi kod taşır mı (kapı açık ve türün ayarı boş değil) */
export function koduTasir(method: Pick<MethodRow, 'reference'>, t: Tx | DB): boolean {
  return !!method.reference && islemKoduAcik(kasaProfili(t));
}

/**
 * Aynı deneme kimliğiyle yinelenen istekte kod da aynı mı (ekranda kod düzeltildiyse yeni deneme sayılır). Kodun sorulmadığı
 * ödemede (`reference` null; Türkiye'de hep) gelen kod yok sayılır: türe, profile ve veritabanına bakmaz
 */
export function ayniIslemKodu(prev: Pick<PaymentRow, 'reference'>, ham: string | null | undefined): boolean {
  if (prev.reference == null) return true;
  return islemKoduNormal(ham) === prev.reference;
}

/** Ödemeye yazılacak kod alanı: kodun sorulduğu ödemede kod ya da boş metin (sorulmuş, girilmemiş); öbür her yerde alan yok */
export function islemKoduAlanlari(karar: Pick<IslemKoduKarari, 'reference' | 'kind'>): { reference?: string } {
  return karar.kind ? { reference: karar.reference ?? '' } : {};
}

/** Kodun sorulduğu ödemeye cinsi dondurur (ödemenin yazıldığı işlemde, ödemeden sonra); kod sorulmadıysa yazılmaz */
export function islemKoduCinsiYaz(t: Tx, paymentId: string, karar: Pick<IslemKoduKarari, 'kind'>) {
  if (karar.kind) t.insert(schema.paymentReferenceKinds).values({ paymentId, kind: karar.kind }).run();
}

/** Ödemeye donan cins (kalem iadesinde kalanın yeniden yazımı için); kod sorulmamış ödemede veritabanı okunmaz */
export function islemKoduCinsi(t: Tx | DB, p: Pick<PaymentRow, 'id' | 'reference'>): string | null {
  if (p.reference == null) return null;
  return t.select({ kind: schema.paymentReferenceKinds.kind }).from(schema.paymentReferenceKinds).where(eq(schema.paymentReferenceKinds.paymentId, p.id)).get()?.kind ?? null;
}

/** Kodu kullanan iptal edilmemiş önceki ödeme (ödemeye donan aynı cins; mobil parada bütün geçmiş, öbürlerinde aynı gün) */
function oncekiKullanim(t: Tx | DB, kod: string, cins: string, dayId: string): PaymentRow | undefined {
  return t
    .select({ p: schema.payments })
    .from(schema.payments)
    .innerJoin(schema.paymentReferenceKinds, eq(schema.paymentReferenceKinds.paymentId, schema.payments.id))
    .where(and(eq(schema.payments.reference, kod), isNull(schema.payments.refundedAt), eq(schema.paymentReferenceKinds.kind, cins), ...(islemKoduTumGecmis(cins) ? [] : [eq(schema.payments.dayId, dayId)])))
    .orderBy(asc(schema.payments.createdAt))
    .get()?.p;
}

/** Önceki kullanımın yeri, sözlük anahtarıyla: satış ya da adisyon numarası, adisyonsuz ödemede açık hesap tahsilatı */
function yerAnahtari(t: Tx | DB, p: PaymentRow): { anahtar: DilAnahtari; degerler?: { no: number } } {
  if (!p.orderId) return { anahtar: 'islemKodu.yer.tahsilat' };
  const o = t.select({ no: schema.orders.no }).from(schema.orders).where(eq(schema.orders.id, p.orderId)).get();
  if (!o) return { anahtar: 'islemKodu.yer.silinmis' };
  return { anahtar: kasaProfili(t).isTuru === 'perakende' ? 'islemKodu.yer.satis' : 'islemKodu.yer.adisyon', degerler: { no: o.no } };
}
/** Sunucunun Türkçe cümlesindeki yer (ör. "#12 satış") */
const yeri = (t: Tx | DB, p: PaymentRow) => {
  const y = yerAnahtari(t, p);
  return cevir('tr', y.anahtar, y.degerler);
};

/** Önceki ödemenin anı: bugünse saat, başka günse tarih ve saat */
const ani = (ms: number) => (istanbulParts(ms).date === istanbulParts(Date.now()).date ? fmtTime(ms) : fmtDateTime(ms));

export interface IslemKoduKarari {
  /** Ödemeye yazılacak kod; taşımayan türde ya da kodsuz isteğe bağlı ödemede null */
  reference: string | null;
  /** Ödemeye donan cins (`payment_reference_kinds`): kodun sorulduğu her ödemede türün cinsi, kod girilmese de; öbür her yerde null */
  kind: string | null;
  /** İkinci kullanım yetkili onayıyla aşıldı: ödeme yazıldıktan sonra `islemKoduAsimKaydi` */
  asim: { onceki: PaymentRow; approverId: string | null } | null;
}

/**
 * Ödeme yazımından önce, aynı veritabanı işleminde: kod gerekiyorsa ve yoksa 400 `reference_required`, biçim dışıysa 400
 * `reference_format`, aynı cinste kullanılmışsa 409 `reference_taken` (yetkiliyle aşılır: `referenceOverride`)
 */
export function islemKoduDenetle(t: Tx, actor: Actor, method: MethodRow, girdi: IslemKoduGirdisi, dayId: string): IslemKoduKarari {
  if (!koduTasir(method, t)) return { reference: null, kind: null, asim: null };
  const kod = islemKoduNormal(girdi.reference);
  if (!kod) {
    if (method.reference === 'zorunlu') {
      throw bad(ileti(method.kind === 'mobil' ? 'hata.reference_required.mobil' : 'hata.reference_required.kart', { yol: method.name }), 'reference_required');
    }
    return { reference: null, kind: method.kind, asim: null };
  }
  const bicim = islemKoduBicimi(kod, method.kind);
  if (bicim) throw bad(ISLEM_KODU_BICIM_METNI[bicim], 'reference_format').sozlu(`hata.reference_format.${bicim}`);
  const onceki = oncekiKullanim(t, kod, method.kind, dayId);
  if (!onceki) return { reference: kod, kind: method.kind, asim: null };
  if (!girdi.referenceOverride) {
    const saat = ani(onceki.createdAt);
    const tutar = tl(onceki.amount + onceki.tip);
    // Yer (satış ya da adisyon numarası, tahsilat) sözlük anahtarıyla: istemci kendi dilinde kurar (src/lib/api.ts)
    throw new HttpError(409, `${kod} kodu zaten kullanıldı: ${saat}, ${tutar}, ${yeri(t, onceki)}. Kodu denetleyin; doğruysa yetkili onayıyla yine de kullanılır`, 'reference_taken', {
      degerler: { kod, saat, tutar, yer: yerAnahtari(t, onceki) },
    });
  }
  // Yetkili PIN penceresinin konusu ödeme iptali değil, kodun yeniden kullanımı (alt başlık sözlükten)
  const approverId = need(actor, 'odeme.iade', ileti('hata.onay.islemKodu'), 'islemKodu.onayKonusu');
  return { reference: kod, kind: method.kind, asim: { onceki, approverId } };
}

/** Aşılan ikinci kullanımın denetim kaydı (ödemenin yazıldığı işlemde): kod, tür, yeni ve önceki ödeme, onaylayan */
export function islemKoduAsimKaydi(t: Tx, fx: Effects, actor: Actor, karar: IslemKoduKarari, odeme: { id: string; orderId: string | null; amount: number; method: MethodRow }) {
  if (!karar.asim || !karar.reference) return;
  const { onceki, approverId } = karar.asim;
  fx.audit(t, {
    userId: actor.user.id,
    approverId,
    action: 'payment.reference_reuse',
    severity: 'uyari',
    orderId: odeme.orderId,
    entity: 'payment',
    entityId: odeme.id,
    amount: odeme.amount,
    message: `${actor.user.name} ${karar.reference} işlem kodunu ikinci kez kullandı (${odeme.method.name}, ${tl(odeme.amount)}); önceki kullanım ${ani(onceki.createdAt)}, ${tl(onceki.amount + onceki.tip)}, ${yeri(t, onceki)}`,
    data: {
      reference: karar.reference,
      methodId: odeme.method.id,
      methodName: odeme.method.name,
      kind: odeme.method.kind,
      paymentId: odeme.id,
      previousPaymentId: onceki.id,
      approvedBy: approverId ?? actor.user.id,
    },
  });
}

type OdemeRow = typeof schema.payments.$inferSelect;

/**
 * Değişimle geçen ödemenin asıl fişteki ödemesi (`gecis`: geçerken yazılan ödemenin kimliği; `kaynak`: asıl fişin ödemeleri).
 * 0.104.0'dan önceki kayıtta kaynak yazılı değildir: aynı tür ve koddaki ödemeler
 */
const kaynakOdemeleri = (x: typeof schema.exchanges.$inferSelect, gecis: string, p: OdemeRow, kaynak: readonly OdemeRow[]): OdemeRow[] => {
  const kaynagi = x.receipt.kaynaklar?.[gecis];
  return kaynak.filter((k) => (kaynagi ? k.id === kaynagi : k.methodId === p.methodId && (k.reference ?? '') === (p.reference ?? '')));
};

/**
 * Önceki günün fişinden değişimle bugünün satışına geçen ödemeler (docs/kenya/iade-tasarim.md §9): para o gün alınmıştır,
 * bugünün ekstresinde ve kart cihazının raporunda yoktur. Bugünün fişinden geçen ödeme bugün alınmıştır ve sayılmaz; o fiş de
 * bir değişim satışıysa asıl ödemesine bakılır (değişim kaydının `kaynaklar`ı; eski kayıtta aynı tür ve kod, belirsizse
 * bugünün ödemesi sayılır). Değişimsiz günde boş. İşlem kodu listesinin işareti ve gün sonu sayımının ayırdığı ödemeler buradan
 */
export function oncekiGundenGecenler(t: Tx | DB, dayId: string): Set<string> {
  const gecen = new Set<string>();
  const odemeleri = (orderId: string) => t.select().from(schema.payments).where(eq(schema.payments.orderId, orderId)).all();
  for (const x of t.select().from(schema.exchanges).where(eq(schema.exchanges.dayId, dayId)).orderBy(asc(schema.exchanges.no)).all()) {
    const satis = odemeleri(x.saleId);
    const kaynak = x.returnId ? [] : odemeleri(x.orderId);
    for (const p of satis) {
      const gecis = gecenAsli(p, satis);
      if (!gecis) continue;
      const asil = kaynakOdemeleri(x, gecis, p, kaynak);
      if (x.returnId || (asil.length > 0 && asil.every((k) => gecen.has(k.id)))) gecen.add(p.id);
    }
  }
  return gecen;
}

/**
 * Bugünün fişi değişince ödemesi bölünebilir: kalanı eski satışta yeniden yazılır, iade edilen kısmı yeni satışa geçer. Müşteri
 * cihazda bir kez ödemiştir. Dönen küme, asıl ödemesi başka bir satırla zaten sayılan ödemeler (asıl ödeme başına ilk satır
 * dışındakiler): gün sonu sayımının işlem sayısı bunları saymaz (docs/kenya/iade-tasarim.md §9). `odemeler`: günün iptal
 * edilmemiş ödemeleri. Günde kendi fişinden değişim yoksa boş; asıl ödemesi belirsiz eski kayıt ayrı işlem sayılır
 */
export function ayniCekimdenOdemeler(t: Tx | DB, dayId: string, odemeler: readonly OdemeRow[]): Set<string> {
  const tekrar = new Set<string>();
  const degisimler = t.select().from(schema.exchanges).where(and(eq(schema.exchanges.dayId, dayId), isNull(schema.exchanges.returnId))).all();
  if (!degisimler.length) return tekrar;
  const satisin = new Map(degisimler.map((x) => [x.saleId, x]));
  const siparis = new Map<string, OdemeRow[]>();
  const odemeleri = (orderId: string) => {
    const okunan = siparis.get(orderId) ?? t.select().from(schema.payments).where(eq(schema.payments.orderId, orderId)).all();
    siparis.set(orderId, okunan);
    return okunan;
  };
  /** Ödemenin cihazdan geçtiği asıl satır: iadenin yeniden yazdığı kalan ve değişimle geçen, zincirin başına kadar izlenir */
  const cekim = (p: OdemeRow, derinlik = 0): string => {
    if (!p.orderId || !p.note || derinlik > 100) return p.id;
    if (p.note.startsWith(REFUND_REWRITE)) {
      const asilId = p.note.slice(REFUND_REWRITE.length);
      const asil = odemeleri(p.orderId).find((o) => o.id === asilId);
      return asil ? cekim(asil, derinlik + 1) : p.id;
    }
    const x = p.note.startsWith(DEGISIM_NOTU) ? satisin.get(p.orderId) : undefined;
    if (!x) return p.id;
    const asillar = new Set(kaynakOdemeleri(x, p.id, p, odemeleri(x.orderId)).map((k) => cekim(k, derinlik + 1)));
    return asillar.size === 1 ? [...asillar][0]! : p.id;
  };
  const sayilan = new Set<string>();
  for (const p of odemeler) {
    const c = cekim(p);
    if (sayilan.has(c)) tekrar.add(p.id);
    else sayilan.add(c);
  }
  return tekrar;
}

/**
 * Günün işlem listesi (gün sonu, günün raporu, CSV): kodun sorulduğu ödemeler (kodlu ya da kodsuz), saat sırasıyla. Ödemeye
 * donan cinsten kurulur (`payment_reference_kinds`): türün ayarı ya da cinsi sonradan değişse de kapanmış günün listesi
 * değişmez. Kapı kapalıysa ya da günde böyle bir ödeme yoksa boş. `exchange`: önceki günün fişinden değişimle geçen ödeme
 */
export function islemKodlari(t: Tx | DB, dayId: string): IslemKoduSatiri[] {
  if (!islemKoduAcik(kasaProfili(t))) return [];
  const gecenler = oncekiGundenGecenler(t, dayId);
  return t
    .select({ p: schema.payments, kind: schema.paymentReferenceKinds.kind, no: schema.orders.no, user: schema.users.name })
    .from(schema.payments)
    .innerJoin(schema.paymentReferenceKinds, eq(schema.paymentReferenceKinds.paymentId, schema.payments.id))
    .leftJoin(schema.orders, eq(schema.orders.id, schema.payments.orderId))
    .leftJoin(schema.users, eq(schema.users.id, schema.payments.userId))
    .where(eq(schema.payments.dayId, dayId))
    .orderBy(asc(schema.payments.createdAt), asc(schema.payments.id))
    .all()
    .map((r) => ({
      paymentId: r.p.id,
      reference: r.p.reference || null,
      methodName: r.p.methodName,
      kind: r.kind,
      amount: r.p.amount,
      tip: r.p.tip,
      at: r.p.createdAt,
      cashier: r.user ?? null,
      orderNo: r.no ?? null,
      refunded: r.p.refundedAt != null,
      ...(gecenler.has(r.p.id) ? { exchange: true as const } : {}),
    }));
}
