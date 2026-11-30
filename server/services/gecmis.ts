import { and, eq, gte, inArray, isNull, lte, or } from 'drizzle-orm';
import type { HistoryDay, HistoryMonthProducts, HistoryProducts } from '@shared/gecmis';
import { db, schema } from '../db/client';
import { trainingMode } from '../lib/settings';
import { historyStore } from '../sync/modpos';

/**
 * Kasadaki geçmiş ciro (AsilPOS öncesi, ModPOS; server/sync/modpos.ts `historyStore`) bir dönemde nerede geçer. Geçmiş
 * günü yalnız AsilPOS'ta gerçek iş günü olmayan, bugünden önceki tarihte geçer:
 * - o tarihte iş günü hiç yoksa geçmiş günü yazılır;
 * - varsa ve hepsi deneme günüyse (eğitimde ya da işaretten önce kapanmış: `trainingDay` true/null) ve kasa gerçek
 *   kullanımdaysa geçmiş günü o deneme günlerinin yerine geçer (`replaced`: raporlar o günlerin adisyonlarını okumaz);
 * - gerçek iş günü (`trainingDay` false) varsa ve hepsi kapalıysa ama hiçbirinde satış yoksa (ödenmiş ya da kapanmış
 *   adisyon, sitede ödenen online sipariş yok; yalnız iptal olabilir: sahibin o gün eski programla sattığı, AsilPOS'ta yalnız
 *   geçiş gününü açtığı tarih, 28 Kasım 2026) geçmiş günü yine yerine geçer: AsilPOS'un 0 TL'si geçmişin cirosunu
 *   gizlemez, ikisi toplanmaz;
 * - satışı olan gerçek iş günü ya da açık gün varsa AsilPOS'unki kalır.
 * Kurulum modunda deneme günleri kendi aralarında sayılır (patron panelinin kıyası gibi): geçmiş yalnız boş tarihe yazılır.
 * İş günü, Z zinciri, kasa sayımı, gün sonu kayıtları ve lafmaliyet'e giden gün paketi bunu hiç okumaz: yalnız rapor görünümü.
 */
export interface HistoryIn {
  kaynak: string;
  /** Kaydın anı (değişince Uzaktan'a yeniden gider) */
  at: number;
  /** Dönemde geçen geçmiş günleri, tarih sırasıyla */
  days: HistoryDay[];
  /** Geçmiş gününün yerine geçtiği deneme iş günlerinin tarihleri */
  replaced: string[];
  /** Dönemin bugünden önceki bütün geçmiş günleri (ürün bloğunun "tam" denetimi) */
  inRange: HistoryDay[];
  urunler?: HistoryProducts;
  /** Ay ay ürün listeleri (yeni panel; yoksa dönem bloğunun kuralı) */
  urunlerAylik?: HistoryMonthProducts[];
}

/**
 * Satışı olan iş günlerinin kimlikleri: kapanmış POS adisyonu (tutarı sıfır olsa da: ikram, kapanmış adisyon "satış yok"
 * değildir) ya da sitede ödenip sayılan online sipariş (`onlineCounted`). İptal edilmiş adisyon, açık kalem iptali ve
 * boş gün satış sayılmaz. Yalnız verilen günler okunur (geçmişin tarihlerindeki birkaç gerçek gün)
 */
function daysWithSales(dayIds: string[]): Set<string> {
  if (!dayIds.length) return new Set();
  const rows = db
    .selectDistinct({ dayId: schema.orders.dayId })
    .from(schema.orders)
    .where(
      and(
        inArray(schema.orders.dayId, dayIds),
        or(
          and(eq(schema.orders.status, 'kapali'), eq(schema.orders.source, 'pos')),
          and(eq(schema.orders.source, 'laffogato'), or(isNull(schema.orders.extOutcome), eq(schema.orders.extOutcome, 'completed'))),
        ),
      ),
    )
    .all();
  return new Set(rows.map((r) => r.dayId));
}

export function historyFor(range: { from: string; to: string }, today: string): HistoryIn | null {
  const store = historyStore();
  if (!store) return null;
  const inRange = store.gunler.filter((d) => d.date >= range.from && d.date <= range.to && d.date < today);
  if (!inRange.length) return null;
  const rows = db
    .select({ id: schema.businessDays.id, date: schema.businessDays.date, trainingDay: schema.businessDays.trainingDay, closedAt: schema.businessDays.closedAt })
    .from(schema.businessDays)
    .where(and(gte(schema.businessDays.date, inRange[0]!.date), lte(schema.businessDays.date, inRange.at(-1)!.date)))
    .all();
  const byDate = new Map<string, typeof rows>();
  for (const r of rows) byDate.set(r.date, [...(byDate.get(r.date) ?? []), r]);
  const live = !trainingMode();
  // Kapalı gerçek iş günlerinden satışı olanlar (satışsız gerçek gün geçmişin yerine geçebilir); deneme günü ve açık gün okunmaz
  const withSales = live ? daysWithSales(rows.filter((r) => r.closedAt != null && r.trainingDay === false).map((r) => r.id)) : new Set<string>();
  const days: HistoryDay[] = [];
  const replaced: string[] = [];
  for (const d of inRange) {
    const own = byDate.get(d.date);
    if (!own) days.push(d);
    else if (live && own.every((r) => r.closedAt != null && (r.trainingDay !== false || !withSales.has(r.id)))) {
      days.push(d);
      replaced.push(d.date);
    }
  }
  return { kaynak: store.kaynak, at: store.at, days, replaced, inRange, ...(store.urunler ? { urunler: store.urunler } : {}), ...(store.urunlerAylik?.length ? { urunlerAylik: store.urunlerAylik } : {}) };
}
