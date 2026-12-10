import { eq } from 'drizzle-orm';
import { PLATFORM_LABEL, type PlatformId, type PlatformStoreOpen, PLATFORMS } from '@shared/platforms';
import { db, schema, tx } from '../db/client';
import { Effects } from '../lib/effects';
import { getSyncState, setSyncState, trainingMode } from '../lib/settings';
import { getOpenDay } from '../services/orders';
import { type PlatformAdapter, transientError } from './adapter';
import { adapterFor } from './registry';
import { platformSettings } from './service';

/**
 * Gün açılınca restoranı platformda açma (docs/PAKET-PLATFORMLARI.md "Gün açılınca restoranı açma"). Sabah kasada gün
 * açılır ama restoran platformun uygulamasından ayrıca açılmazsa sipariş gelmez; kasa bunu kendisi yapar: gün
 * açılınca (`cash` / `day.opened`) restoranı açabilen bağdaştırıcıda (`PlatformAdapter.openStore`; bugün Trendyol Go)
 * çalışma durumunu okur, kapalıysa açar.
 *
 * - **Gün başına bir kez:** istek iş gününe yazılır (`platform.<p>.storeOpen`). Sonuçlanınca o gün yeniden denenmez:
 *   gün içinde platform uygulamasından elle kapatılan restoran (mal bitti, yoğunluk) kendiliğinden açılmaz. Kasa
 *   yeniden başlayınca ya da kapatılmış gün yeniden açılınca (`day.reopened`) da açılmaz.
 * - **Koşullar:** platform Canlı, anahtarlar tanımlı, ayar açık (`openWithDay`, varsayılan açık) ve kasa kurulum ya da
 *   eğitim modunda değil (eğitim kasası gerçek restorana sipariş açmasın). Bekleyen istek koşul bozulunca ya da gün
 *   kapanınca bırakılır.
 * - **Hata:** geçici hata (yanıt gelmedi, 5xx, 429) yoklama turunda (20 sn; aralık açılarak en çok 5 dk) yeniden
 *   denenir; üçüncü denemede uyarı, yarım saat açılamazsa alarm ve bırakma. Süre dolduktan sonra hiç denenmez (kesinti
 *   sürdü ya da kasa kapalı kaldı): geç kalan deneme, personelin o arada uygulamadan açıp kapattığı restoranı açmasın.
 *   Kalıcı hata (anahtar reddi, birden çok restoran) hemen uyarıdır, yeniden denenmez. Her durumda restoran platform
 *   uygulamasından elle açılabilir.
 * - **Bütçe:** gün başına bir okuma, kapalıysa bir yazma; hata yoksa başka istek yok (AGENTS kural 6'nın siteyle ilgisi
 *   yok: istek platforma gider, uç başına 10 saniyede 50 istek sınırının çok altında).
 */
interface StoreOpenState {
  /** İsteğin iş günü: gün kapanınca ya da başka gün açılınca bekleyen istek bırakılır */
  dayId: string;
  requestedAt: number;
  state: PlatformStoreOpen['state'];
  attempts: number;
  lastTryAt: number | null;
  error: string | null;
  /** Açılamadığı patrona bildirildi mi: bildirildiyse açılınca haber de uyarı olarak gider */
  warned: boolean;
  /** Sonucun anı */
  at: number;
}

/** Geçici hatada bu denemede uyarı (≈40 sn); gün açılışından bu kadar sonra alarm ve bırakma (sonrasında denenmez) */
export const STORE_OPEN_WARN_AFTER = 3;
export const STORE_OPEN_GIVE_UP_MS = 30 * 60_000;
const RETRY_MS = 20_000;
/** Denemeler arası bekleme: ilk üç deneme 20 sn arayla, sonra katlanır (en çok 5 dk) */
const retryWait = (attempts: number) => Math.min(5 * 60_000, RETRY_MS * 2 ** Math.min(Math.max(attempts - (STORE_OPEN_WARN_AFTER - 1), 0), 4));

const key = (p: PlatformId) => `platform.${p}.storeOpen`;
const read = (p: PlatformId) => getSyncState<StoreOpenState>(key(p));
const message = (e: unknown) => (e instanceof Error ? e.message : String(e));

type Opener = PlatformAdapter & Required<Pick<PlatformAdapter, 'openStore'>>;

/** Restoranı açacak bağdaştırıcı: koşullar tutuyorsa (yukarıda), yoksa null */
function opener(p: PlatformId): Opener | null {
  const a = adapterFor(p);
  if (!a?.openStore || !a.configured()) return null;
  const s = platformSettings()[p];
  if (s.mode !== 'canli' || !s.openWithDay || trainingMode()) return null;
  return a as Opener;
}

/** Bağdaştırıcı restoranı platformda açabiliyor mu (ayar yalnız o platformun kartında görünür) */
export const canOpenStore = (p: PlatformId) => !!adapterFor(p)?.openStore;

/** Yönetim › Paket platformları: açık günün isteğinin durumu (başka günün kaydı gösterilmez) */
export function storeOpenStatus(p: PlatformId): PlatformStoreOpen | null {
  const s = read(p);
  if (!s || s.dayId !== getOpenDay(db)?.id) return null;
  return { state: s.state, at: s.at, error: s.error };
}

/**
 * Durum ve denetim kaydı tek işlemde; olay (Yönetim kartı yenilensin) işlemden sonra. `next` null: kayıt silinir;
 * `undefined`: kayda dokunulmaz, yalnız denetim kaydı yazılır
 */
function save(p: PlatformId, next: StoreOpenState | null | undefined, audit?: { action: string; severity: 'info' | 'uyari' | 'alarm'; message: string }) {
  const fx = new Effects();
  tx((t) => {
    if (next) setSyncState(key(p), next);
    else if (next === null) t.delete(schema.syncState).where(eq(schema.syncState.key, key(p))).run();
    if (audit) fx.audit(t, { ...audit, entity: 'platform', entityId: p });
  });
  fx.emit({ topic: 'delivery', kind: 'platform.live' });
  fx.flush();
}

/**
 * Gün açıldı: koşulları tutan her platform için o günün isteği yazılır (aynı gün için ikinci kez yazılmaz). İstek
 * atmaz; denemeyi `storeOpenTick` yapar
 */
export function requestStoreOpen(now = Date.now()): PlatformId[] {
  const day = getOpenDay(db);
  if (!day) return [];
  const out: PlatformId[] = [];
  for (const p of PLATFORMS) {
    if (!opener(p) || read(p)?.dayId === day.id) continue;
    save(p, { dayId: day.id, requestedAt: now, state: 'bekliyor', attempts: 0, lastTryAt: null, error: null, warned: false, at: now });
    out.push(p);
  }
  return out;
}

async function tryOpen(p: PlatformId, now: number): Promise<void> {
  const s = read(p);
  if (!s || s.state !== 'bekliyor') return;
  const a = opener(p);
  // İstek o günündü ve koşullar o gündü: gün kapandıysa, ayar ya da mod değiştiyse bırakılır (kayıt silinir)
  if (!a || getOpenDay(db)?.id !== s.dayId) return save(p, null);
  const label = PLATFORM_LABEL[p];
  // Süre doldu (kesinti sürdü ya da kasa kapalı kaldı): artık denenmez
  if (now - s.requestedAt >= STORE_OPEN_GIVE_UP_MS) {
    const why = `${s.attempts} deneme${s.error ? `, son hata: ${s.error}` : ''}`;
    return save(p, { ...s, state: 'hata', error: s.error ?? 'süresinde denenemedi', at: now }, { action: 'platform.store_open_failed', severity: 'alarm', message: `${label} restoranı gün açılınca kendiliğinden açılamadı (${why}). Kasa denemeyi bıraktı; restoranı platform uygulamasından açın` });
  }
  if (s.lastTryAt != null && now - s.lastTryAt < retryWait(s.attempts) - 500) return;
  const attempts = s.attempts + 1;
  // İstek sürerken kayıt değiştiyse (ayar kapandı, gün kapandı, yeni gün açıldı) sonuç onun üstüne yazılmaz
  const current = () => {
    const c = read(p);
    return !!c && c.dayId === s.dayId && c.state === 'bekliyor';
  };
  try {
    const r = await a.openStore();
    const keep = current();
    const name = r.name ? ` (${r.name})` : '';
    if (r.result === 'opened') {
      // Restoran açıldı: kayıt değişmiş olsa da yapılan iş denetim kaydına yazılır
      save(p, keep ? { ...s, state: 'acildi', attempts, lastTryAt: now, error: null, at: now } : undefined, { action: 'platform.store_opened', severity: s.warned ? 'uyari' : 'info', message: `${label} restoranı${name} gün açılınca platformda açıldı` });
    } else if (keep) {
      // Zaten açıktı: yazma yok, denetim kaydı da yok; yalnız açılamadığı bildirildiyse haber verilir
      save(p, { ...s, state: 'acikti', attempts, lastTryAt: now, error: null, at: now }, s.warned ? { action: 'platform.store_opened', severity: 'uyari', message: `${label} restoranı${name} platformda açık` } : undefined);
    }
  } catch (e) {
    if (!current()) return;
    const error = message(e);
    const next = { ...s, attempts, lastTryAt: now, error, at: now };
    if (!transientError(e)) {
      // Kalıcı: düzeltilmeden geçmez (anahtar reddi, restoran belirsiz); yeniden denenmez
      save(p, { ...next, state: 'hata' }, { action: 'platform.store_open_failed', severity: 'uyari', message: `${label} restoranı gün açılınca kendiliğinden açılamadı: ${error}. Restoranı platform uygulamasından açın` });
    } else if (attempts === STORE_OPEN_WARN_AFTER && !s.warned) {
      save(p, { ...next, warned: true }, { action: 'platform.store_open_failed', severity: 'uyari', message: `${label} restoranı henüz açılamadı: ${error} (${attempts}. deneme). Kasa denemeyi sürdürüyor; beklemeden açmak için platform uygulamasından açın` });
    } else {
      save(p, next);
    }
  }
}

let running = false;

/** Bekleyen açılış isteklerini dener (gün açılınca hemen, sonra yoklama turunda); bekleyen yoksa istek atmaz */
export async function storeOpenTick(now = Date.now()): Promise<void> {
  if (running) return;
  running = true;
  try {
    for (const p of PLATFORMS) await tryOpen(p, now).catch((e) => console.warn('[platform] restoran açılışı', message(e)));
  } finally {
    running = false;
  }
}

/** Gün açıldı (`server/jobs.ts`): istek yazılır ve ilk deneme hemen yapılır */
export async function onStoreDayOpened(now = Date.now()): Promise<void> {
  if (requestStoreOpen(now).length) await storeOpenTick(now);
}
