import { and, desc, eq, inArray, or, sql } from 'drizzle-orm';
import type { ParaUyariKodu, ParaUyarisiDTO } from '@shared/types';
import { db, type DB, schema, tx, type Tx } from '../db/client';
import { type Actor, need } from '../lib/auth';
import { Effects } from '../lib/effects';
import { conflict, HttpError, ileti, notFound } from '../lib/http';

/**
 * Yazarkasanın para uyarıları (28 Aralık 2026): cihaz parayı aldı ama ödeme adisyona yazılamadı (K-301) ya da cihaz fişi
 * eksik ödemeyle kapattı (K-302). Uyarı fişin sonucunda (`fiscal_receipts.result`) durur, ayrı sütun değil: sayfa ve kasa
 * programı yeniden açılsa da kaybolmaz, önceki sürüme dönüş açık kalır (eski sürüm bu alanlara bakmaz). Bir yetkili
 * "Anladım" diyene ya da fiş cihazda iptal edilene kadar bütün ekranlarda görünür; K-301 kapatılmadan o adisyondan yeniden
 * ödeme alınmaz.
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
  /** Kapatıldıysa: ne zaman, kim */
  uyariOnay?: { at: number; kim: string };
}

const F = schema.fiscalReceipts;
/** Uyarı taşıyabilen durumlar: fişi iptal edilen ve tamamlanan sepetin uyarısı biter */
const UYARILI_DURUM = ['hata', 'iptal', 'silindi'] as const;
const acikUyari = and(inArray(F.status, [...UYARILI_DURUM]), sql`json_extract(${F.result}, '$.uyari') in ('K-301', 'K-302')`, sql`json_extract(${F.result}, '$.uyariOnay') is null`);

/**
 * Veritabanına yazılamayan uyarılar (disk dolu, veritabanı kilitli): fiş hâlâ bekliyor görünür, cihaz sorgusu sonucu yeniden
 * getirir ve yazmayı yeniden dener. O sürede uyarı buradan gösterilir; yazılınca silinir
 */
const bellekte = new Map<string, ParaUyarisiDTO>();

/** Yazılamayan uyarıyı bellekte tutar. Döner: bu fişin ilk uyarısı mı (olay bir kez yayılır) */
export function bellegeYaz(u: ParaUyarisiDTO): boolean {
  if (bellekte.has(u.id)) return false;
  bellekte.set(u.id, u);
  return true;
}
export const bellektenSil = (receiptId: string): boolean => bellekte.delete(receiptId);
export const bellekteMi = (receiptId: string): boolean => bellekte.has(receiptId);

/** Fişin sonucuna uyarı ekler; sonucun kendisi (Z ve fiş no) değişmez */
export const uyariliSonuc = (result: object, u: { kod: ParaUyariKodu; at: number; tutar?: number; kayit?: number }): object => ({
  ...result,
  uyari: u.kod,
  uyariAt: u.at,
  ...(u.tutar == null ? {} : { uyariTutar: u.tutar }),
  ...(u.kayit == null ? {} : { uyariKayit: u.kayit }),
});

/** Fişin uyarısı (adisyondaki fiş satırı): kod ve kapatıldı mı */
export function fisUyarisi(r: { id: string; status: string; result: unknown }): { kod: ParaUyariKodu; acik: boolean; kayit: number | null } | null {
  const bellek = bellekte.get(r.id);
  if (bellek) return { kod: bellek.kod, acik: true, kayit: bellek.kayit };
  const s = r.result as Partial<FisUyarisi> | null;
  if (!s?.uyari || !(UYARILI_DURUM as readonly string[]).includes(r.status)) return null;
  return { kod: s.uyari, acik: !s.uyariOnay, kayit: s.uyariKayit ?? null };
}

/**
 * Kapatılmamış para uyarıları, en yeni üstte. Tutar yalnız K-302'de (ekrandaki cümle onu söyler). K-302 adisyon kapanınca
 * kendiliğinden biter: eksik tutar alındı ya da adisyon iptal edildi. K-301 kapanan adisyonda da görünür
 */
export function paraUyarilari(): ParaUyarisiDTO[] {
  const rows = db
    .select({ id: F.id, orderId: F.orderId, result: F.result, updatedAt: F.updatedAt, no: schema.orders.no })
    .from(F)
    .innerJoin(schema.orders, eq(schema.orders.id, F.orderId))
    .where(and(acikUyari, or(sql`json_extract(${F.result}, '$.uyari') = 'K-301'`, eq(schema.orders.status, 'acik'))))
    .orderBy(desc(F.updatedAt))
    .limit(20)
    .all()
    .filter((r) => !bellekte.has(r.id))
    .map((r): ParaUyarisiDTO => {
      const s = r.result as FisUyarisi;
      return { id: r.id, orderId: r.orderId, no: r.no, kod: s.uyari, at: s.uyariAt ?? r.updatedAt, tutar: s.uyariTutar ?? null, kayit: s.uyariKayit ?? null };
    });
  return [...bellekte.values(), ...rows].sort((a, b) => b.at - a.at);
}

/** Adisyonda kapatılmamış K-301 var mı: para cihazda alındı, adisyona yazılmadı */
export function alinmisOdemeVar(t: Tx | DB, orderId: string): boolean {
  return !!t
    .select({ id: F.id })
    .from(F)
    .where(and(eq(F.orderId, orderId), acikUyari, sql`json_extract(${F.result}, '$.uyari') = 'K-301'`))
    .get();
}

/** Fişin sonucunda kapatılmamış K-301 var mı */
export const alinmisOdemeSonucu = (result: unknown): boolean => {
  const s = result as Partial<FisUyarisi> | null;
  return s?.uyari === 'K-301' && !s.uyariOnay;
};

/** İkinci kez para alınmasın: K-301 kapatılmadan bu adisyondan ödeme alınmaz, cihaza sepet gitmez, ikramla kapanmaz */
export function assertAlinmisOdemeYok(t: Tx | DB, orderId: string) {
  if (alinmisOdemeVar(t, orderId)) throw alinmisOdeme();
}

export const alinmisOdeme = () => new HttpError(409, ileti('uyariKod.K301.metin'), 'okc_alindi', { kod: 'K-301' });

/**
 * "Anladım": uyarı kapanır, denetim kaydına yazılır. K-301'i ödeme iptali yetkilisi kapatır (kasiyer yetkili PIN'i sorulan
 * pencereyi görür): kapandıktan sonra o adisyondan yeniden ödeme alınabilir
 */
export function uyariyiKapat(actor: Actor, receiptId: string): void {
  if (bellekte.has(receiptId)) throw conflict(ileti('hata.yazarkasa.uyariYazilamiyor'), 'okc_uyari_yazilamiyor');
  const fx = new Effects();
  tx((t) => {
    const r = t.select().from(F).where(eq(F.id, receiptId)).get();
    if (!r) throw notFound('Cihaz sepeti');
    const u = fisUyarisi(r);
    // Başka ekranda kapatıldı ya da fiş cihazda iptal edildi: yapılacak iş yok
    if (!u?.acik) return;
    const approverId = need(actor, u.kod === 'K-301' ? 'odeme.iade' : 'odeme.al', undefined, 'paraUyari.onayNedeni');
    t.update(F)
      .set({ result: { ...(r.result as object), uyariOnay: { at: Date.now(), kim: approverId ?? actor.user.id } } })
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
