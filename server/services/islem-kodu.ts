import { and, asc, eq, inArray, isNotNull, isNull, or } from 'drizzle-orm';
import { z } from 'zod';
import { islemKoduBicimi, ISLEM_KODU_BICIM_METNI, islemKoduNormal, islemKoduTumGecmis } from '@shared/islem-kodu';
import { tl } from '@shared/money';
import { islemKoduAcik } from '@shared/profil';
import { fmtDateTime, fmtTime, istanbulParts } from '@shared/time';
import type { IslemKoduSatiri } from '@shared/types';
import { type DB, schema, type Tx } from '../db/client';
import { type Actor, need } from '../lib/auth';
import type { Effects } from '../lib/effects';
import { bad, HttpError } from '../lib/http';
import { kasaProfili } from '../lib/profil';

/**
 * Ödemede işlem kodu (KP-18; shared/islem-kodu.ts, docs/09-KENYA-PERAKENDE.md): ödemenin M-Pesa ya da kart onay kodu.
 * Yalnız profili varsayılan olmayan kasada ve ayarı boş olmayan türde (`payment_methods.reference`) okunur; öbür her
 * durumda gelen kod yok sayılır ve yazılmaz (Türkiye'nin çıktısı aynı: tests/islem-kodu-tr-sabit.test.ts).
 *
 * Tekillik: aynı cinsteki (`payment_methods.kind`) iptal edilmemiş ödemeler arasında; mobil parada bütün geçmiş, öbür
 * cinslerde aynı iş günü. Denetim ödemenin yazıldığı veritabanı işlemindedir (SQLite tek yazar: iki ödeme aynı kodu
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

/** Ödemeye yazılacak kod (normal biçimde); taşımayan türde ya da boş girdide null. Yalnız biçimlenir, denetlenmez */
export function etkinIslemKodu(t: Tx | DB, method: Pick<MethodRow, 'reference'> | undefined, ham: string | null | undefined): string | null {
  if (!method || !koduTasir(method, t)) return null;
  return islemKoduNormal(ham) || null;
}

/** Kodu kullanan iptal edilmemiş önceki ödeme (aynı cins; mobil parada bütün geçmiş, öbürlerinde aynı gün) */
function oncekiKullanim(t: Tx | DB, kod: string, cins: string, dayId: string): PaymentRow | undefined {
  const row = t
    .select({ p: schema.payments })
    .from(schema.payments)
    .innerJoin(schema.paymentMethods, eq(schema.paymentMethods.id, schema.payments.methodId))
    .where(and(eq(schema.payments.reference, kod), isNull(schema.payments.refundedAt), eq(schema.paymentMethods.kind, cins as MethodRow['kind']), ...(islemKoduTumGecmis(cins) ? [] : [eq(schema.payments.dayId, dayId)])))
    .orderBy(asc(schema.payments.createdAt))
    .get();
  return row?.p;
}

/** Önceki kullanımın yeri: adisyon ya da satış numarası, adisyonsuz ödemede açık hesap tahsilatı */
function yeri(t: Tx | DB, p: PaymentRow): string {
  if (!p.orderId) return 'açık hesap tahsilatı';
  const o = t.select({ no: schema.orders.no }).from(schema.orders).where(eq(schema.orders.id, p.orderId)).get();
  if (!o) return 'silinmiş adisyon';
  return kasaProfili(t).isTuru === 'perakende' ? `#${o.no} satış` : `#${o.no} adisyon`;
}

/** Önceki ödemenin anı: bugünse saat, başka günse tarih ve saat */
const ani = (ms: number) => (istanbulParts(ms).date === istanbulParts(Date.now()).date ? fmtTime(ms) : fmtDateTime(ms));

export interface IslemKoduKarari {
  /** Ödemeye yazılacak kod; taşımayan türde ya da kodsuz isteğe bağlı ödemede null */
  reference: string | null;
  /** İkinci kullanım yetkili onayıyla aşıldı: ödeme yazıldıktan sonra `islemKoduAsimKaydi` */
  asim: { onceki: PaymentRow; approverId: string | null } | null;
}

/**
 * Ödeme yazımından önce, aynı veritabanı işleminde: kod gerekiyorsa ve yoksa 400 `reference_required`, biçim dışıysa 400
 * `reference_format`, aynı cinste kullanılmışsa 409 `reference_taken` (yetkiliyle aşılır: `referenceOverride`)
 */
export function islemKoduDenetle(t: Tx, actor: Actor, method: MethodRow, girdi: IslemKoduGirdisi, dayId: string): IslemKoduKarari {
  if (!koduTasir(method, t)) return { reference: null, asim: null };
  const kod = islemKoduNormal(girdi.reference);
  if (!kod) {
    if (method.reference === 'zorunlu') {
      throw bad(method.kind === 'mobil' ? `${method.name} ödemesinde işlem kodu gerekli: müşterinin onay mesajındaki 10 haneli kodu yazın` : `${method.name} ödemesinde işlem kodu gerekli: cihazın fişindeki onay kodunu yazın`, 'reference_required');
    }
    return { reference: null, asim: null };
  }
  const bicim = islemKoduBicimi(kod, method.kind);
  if (bicim) throw bad(ISLEM_KODU_BICIM_METNI[bicim], 'reference_format');
  const onceki = oncekiKullanim(t, kod, method.kind, dayId);
  if (!onceki) return { reference: kod, asim: null };
  if (!girdi.referenceOverride) {
    const saat = ani(onceki.createdAt);
    const tutar = tl(onceki.amount + onceki.tip);
    throw new HttpError(409, `${kod} kodu zaten kullanıldı: ${saat}, ${tutar}, ${yeri(t, onceki)}. Kodu denetleyin; doğruysa yetkili onayıyla yine de kullanılır`, 'reference_taken', {
      degerler: { kod, saat, tutar },
    });
  }
  const approverId = need(actor, 'odeme.iade', 'Aynı işlem kodunu yeniden kullanmak yetkili onayı gerektirir');
  return { reference: kod, asim: { onceki, approverId } };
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

/**
 * Günün işlem listesi (gün sonu, günün raporu, CSV): kodu olan ödemeler ve kod tutan türlerin (ayarı boş olmayan)
 * kodsuz ödemeleri, saat sırasıyla. Kapı kapalıysa ya da günde böyle bir tür ve ödeme yoksa boş
 */
export function islemKodlari(t: Tx | DB, dayId: string): IslemKoduSatiri[] {
  if (!islemKoduAcik(kasaProfili(t))) return [];
  const kodTutan = t
    .select({ id: schema.paymentMethods.id })
    .from(schema.paymentMethods)
    .where(isNotNull(schema.paymentMethods.reference))
    .all()
    .map((m) => m.id);
  return t
    .select({ p: schema.payments, kind: schema.paymentMethods.kind, no: schema.orders.no, user: schema.users.name })
    .from(schema.payments)
    .innerJoin(schema.paymentMethods, eq(schema.paymentMethods.id, schema.payments.methodId))
    .leftJoin(schema.orders, eq(schema.orders.id, schema.payments.orderId))
    .leftJoin(schema.users, eq(schema.users.id, schema.payments.userId))
    .where(and(eq(schema.payments.dayId, dayId), kodTutan.length ? or(isNotNull(schema.payments.reference), inArray(schema.payments.methodId, kodTutan)) : isNotNull(schema.payments.reference)))
    .orderBy(asc(schema.payments.createdAt), asc(schema.payments.id))
    .all()
    .map((r) => ({
      paymentId: r.p.id,
      reference: r.p.reference,
      methodName: r.p.methodName,
      kind: r.kind,
      amount: r.p.amount,
      tip: r.p.tip,
      at: r.p.createdAt,
      cashier: r.user ?? null,
      orderNo: r.no ?? null,
      refunded: r.p.refundedAt != null,
    }));
}
