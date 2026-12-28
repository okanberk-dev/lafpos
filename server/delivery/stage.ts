import { and, desc, eq, gte, inArray } from 'drizzle-orm';
import type { PlatformOrderDTO, PlatformOrderPayload, PlatformStage } from '@shared/platforms';
import { type DB, schema, type Tx } from '../db/client';
import { getSyncState, setSyncState } from '../lib/settings';
import { adapterFor } from './registry';

/**
 * Teslim aşamalarının platforma bildirimi: hangi aşama sırada ve platformun kalıcı reddettiği (bekletilen,
 * `platform_orders.notifyParkedAt`) aşamanın durumu (docs/PAKET-PLATFORMLARI.md "Reddedilen aşamayı yeniden deneme").
 * İsteği `live.ts` gönderir (`reconcileNotifications`, `retryStage`); burada platforma gidilmez.
 */
type PlatformRow = typeof schema.platformOrders.$inferSelect;
type OrderRow = Pick<typeof schema.orders.$inferSelect, 'deliveryStatus' | 'status'>;

/** Aşama bildirimi ve platform iptalinin yeniden denenmesi yalnız son 48 saatte kabul edilenlerde (eskisi platformda kapanmıştır) */
export const RECONCILE_WINDOW_MS = 48 * 3600_000;

export const STEP_LABEL: Record<PlatformStage, string> = { hazir: 'Hazır', yolda: 'Yolda', teslim: 'Teslim edildi' };

/** Platforma yazılan aşamaların sırası: platform sıralı ister (hazır olmadan yolda yazılmaz) */
const STEPS: readonly (PlatformStage | 'picked')[] = ['picked', 'hazir', 'yolda', 'teslim'];

/**
 * Adisyonun teslim aşamasından platforma yazılması gereken son adım. Platform kuryesinde teslimi platform yazar;
 * kuryeye verilişi de (`handover`: Getir) ancak bağdaştırıcı isterse
 */
export function desiredStep(deliveryStatus: string | null, courier: PlatformOrderPayload['courier'], handover = false): PlatformStage | null {
  if (!deliveryStatus || deliveryStatus === 'hazirlaniyor') return null;
  if (deliveryStatus === 'hazir') return 'hazir';
  if (courier === 'platform') return handover ? 'yolda' : 'hazir';
  return deliveryStatus === 'yolda' ? 'yolda' : 'teslim';
}

/** Adisyonun aşamasına göre platforma daha gitmemiş aşamalar, sırayla (platformun kabul ettiği aşama bir daha gitmez) */
export function pendingSteps(row: Pick<PlatformRow, 'notifiedStatus' | 'payload'>, deliveryStatus: string | null, handover: boolean): PlatformStage[] {
  const want = desiredStep(deliveryStatus, row.payload.courier, handover);
  if (!want) return [];
  const have = STEPS.indexOf((row.notifiedStatus as PlatformStage | 'picked' | null) ?? 'picked');
  return STEPS.slice(have + 1, STEPS.indexOf(want) + 1) as PlatformStage[];
}

/**
 * Platformun reddettiği, kasadan yeniden denenebilecek aşama; yoksa null: bekletilen aşama yok, sipariş (kasada ya da
 * platformda) iptal, 48 saatten eski, deneme siparişi ya da kasada aşama geri alınmış. `auto`: denendi, ulaşılamadı
 */
export function refusedStage(row: PlatformRow, order: OrderRow | null | undefined, now: number): PlatformOrderDTO['stage'] | null {
  if (row.notifyParkedAt == null || row.status !== 'kabul' || row.cancelPendingAt != null || row.payload.simulated) return null;
  if (!order || order.status === 'iptal' || (row.decidedAt ?? 0) < now - RECONCILE_WINDOW_MS) return null;
  const step = pendingSteps(row, order.deliveryStatus, !!adapterFor(row.platform)?.handover)[0];
  return step ? { step, auto: isRetrying(row.id) } : null;
}

/**
 * Yeniden denenip platforma ulaşılamayan kayıtlar (yalnız kimlikler): olağan tur bunları da gönderir. Veritabanında
 * durur, kasa yeniden başlasa da sürer; kabulde, yeni rette ve kayıt artık bekletilmiyorsa silinir
 */
const RETRY_KEY = 'platform.notify.retry';
const retrying = (): string[] => getSyncState<{ ids?: string[] }>(RETRY_KEY)?.ids ?? [];
export const isRetrying = (id: string): boolean => retrying().includes(id);

/** Kaydın yazıldığı işlemin içinde çağrılır (aynı bağlantı: geri alınırsa bu da alınır) */
export function setRetrying(t: Tx, id: string, on: boolean) {
  const before = retrying();
  if (before.includes(id) === on) return;
  // Artık bekletilmeyen ya da 48 saati geçen kayıt listede birikmesin
  const live = (x: string) => {
    const row = t.select({ status: schema.platformOrders.status, parked: schema.platformOrders.notifyParkedAt, at: schema.platformOrders.decidedAt }).from(schema.platformOrders).where(eq(schema.platformOrders.id, x)).get();
    return row?.status === 'kabul' && row.parked != null && (row.at ?? 0) >= Date.now() - RECONCILE_WINDOW_MS;
  };
  const kept = before.filter((x) => x !== id && live(x));
  setSyncState(RETRY_KEY, { ids: on ? [...kept, id] : kept });
}

/**
 * Bu siparişin patronun listesindeki aşama uyarıları ("platform kabul etmedi" ve ondan önceki "gitmiyor"): aşama kabul
 * edilince `platform.notify_retry` kaydına yazılır
 */
export function stageAlarms(t: Tx, row: Pick<PlatformRow, 'orderId' | 'decidedAt'>): number[] {
  if (!row.orderId) return [];
  return t
    .select({ id: schema.auditLog.id })
    .from(schema.auditLog)
    .where(
      and(
        inArray(schema.auditLog.severity, ['uyari', 'alarm']),
        gte(schema.auditLog.at, row.decidedAt ?? 0),
        inArray(schema.auditLog.action, ['platform.notify_rejected', 'platform.notify_failed']),
        eq(schema.auditLog.orderId, row.orderId),
      ),
    )
    .orderBy(desc(schema.auditLog.id))
    .all()
    .map((a) => a.id);
}

/**
 * Platform aşamayı sonradan kabul etti: patronun "Dikkat isteyenler" listesinden kalkan alarmlar. Denetim kaydından
 * silinmez; hangi alarmın kalktığını kabulü yazan kayıt söyler (`data.cleared`)
 */
export function clearedStageAlarms(t: Tx | DB, since: number): number[] {
  return t
    .select({ data: schema.auditLog.data })
    .from(schema.auditLog)
    .where(and(eq(schema.auditLog.severity, 'info'), gte(schema.auditLog.at, since), eq(schema.auditLog.action, 'platform.notify_retry')))
    .all()
    .flatMap((a) => (Array.isArray(a.data?.cleared) ? (a.data.cleared as number[]) : []));
}
