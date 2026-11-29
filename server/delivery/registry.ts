import type { PlatformId } from '@shared/platforms';
import { env } from '../env';
import { configFrom } from '../env-config';
import { platformVars } from '../lib/platform-anahtar';
import { getSyncState, setSyncState } from '../lib/settings';
import { kasaSubesi } from '../lib/sube';
import type { PlatformAdapter } from './adapter';
import { getirAdapter } from './getir';
import { trendyolAdapter } from './trendyol';
import { yemeksepetiAdapter } from './yemeksepeti';

/**
 * Getir'in son girişte verdiği restoran kimliği (sync_state): kasa yeniden başlayıp Getir'e giremese de aktarıcıdan
 * yalnız kendi gelen kutusunu ister (docs/PAKET-PLATFORMLARI.md). Eski kimlik zararsızdır: girişe dek sipariş alınmaz
 */
const GETIR_RESTAURANT_KEY = 'platform.getir.restaurant';
/** Yemeksepeti POS kimliğinin AsilPOS Uzaktan'daki son kaydı (kimlik değişince eskisi bırakılır) */
const YEMEKSEPETI_KAYIT_KEY = 'platform.yemeksepeti.kayit';
const yemeksepetiKayitHafizasi = {
  load: () => {
    const v = getSyncState<{ remoteId?: unknown; at?: unknown }>(YEMEKSEPETI_KAYIT_KEY);
    return v && typeof v.remoteId === 'string' && v.remoteId && typeof v.at === 'number' ? { remoteId: v.remoteId, at: v.at } : null;
  },
  save: (v: { remoteId: string; at: number } | null) => setSyncState(YEMEKSEPETI_KAYIT_KEY, v),
};

/**
 * Gerçek bağdaştırıcılar: anahtarları `.env`'den (server/env-config.ts) okur; Trendyol ve Yemeksepeti'nin anahtarları
 * buluttan da gelebilir (server/lib/platform-anahtar.ts, bulutta dolu olan ezer). Anahtarı olmayan platformun canlı
 * modu seçilemez; tarayıcı demosunda ortam boştur, hiçbiri yapılandırılmış değildir. Yemeksepeti ve Getir siparişi
 * iter: AsilPOS Uzaktan aktarır, kasa oradan çeker (Getir'de yedek olarak doğrudan Getir'den de). Migros Yemek'in
 * belgesi yok (docs/PAKET-PLATFORMLARI.md).
 */
const adapters: Partial<Record<PlatformId, PlatformAdapter>> = {
  getir: getirAdapter({
    ...env.getir,
    cloudUrl: env.cloudUrl,
    cloudSecret: env.cloudSecret,
    restaurantMemory: {
      load: () => {
        const id = getSyncState<unknown>(GETIR_RESTAURANT_KEY);
        return typeof id === 'string' && id ? id : null;
      },
      save: (id) => setSyncState(GETIR_RESTAURANT_KEY, id),
    },
  }),
};

/**
 * Buluttan anahtarı gelen bağdaştırıcıları yeniden kurar (açılışta ve anahtar değişince). Platformun modu (Kapalı,
 * Deneme, Canlı) ayarda durur, değişmez: bağdaştırıcı yalnız yeni anahtarla kurulur
 */
export function rebuildCloudAdapters(platforms: readonly ('trendyol' | 'yemeksepeti')[] = ['trendyol', 'yemeksepeti']) {
  const c = configFrom(platformVars());
  if (platforms.includes('trendyol')) adapters.trendyol = trendyolAdapter(c.trendyol);
  if (platforms.includes('yemeksepeti')) adapters.yemeksepeti = yemeksepetiAdapter({ ...c.yemeksepeti, cloudUrl: env.cloudUrl, cloudSecret: env.cloudSecret, kayitHafizasi: yemeksepetiKayitHafizasi, sube: kasaSubesi });
}
rebuildCloudAdapters();

export function adapterFor(platform: PlatformId): PlatformAdapter | null {
  return adapters[platform] ?? null;
}

/** Testler sahte sunucuya bağlı bir bağdaştırıcı takar */
export function setAdapter(platform: PlatformId, adapter: PlatformAdapter | null) {
  if (adapter) adapters[platform] = adapter;
  else delete adapters[platform];
}
