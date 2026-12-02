import { eq } from 'drizzle-orm';
import { SITE_EVENT } from '@shared/events';
import { type DB, db, schema, type Tx } from '../db/client';
import { env } from '../env';
import { Effects } from '../lib/effects';
import { setSyncState } from '../lib/settings';
import { kasaSubesi } from '../lib/sube';

/**
 * Şubenin Asil yönetim panelindeki özellik anahtarları (docs/03-ENTEGRASYON.md §4b "Özellikler"). Bağlantı sorusunun
 * yanıtındaki `ozellikler: { garson: boolean }` alanı okunur ve `sync_state`'te (`panel.ozellikler`) saklanır: yeni
 * istek yok, var olan 10 dakikalık soru (server/sync/baglanti-dagitim.ts). Bağlantı değerlerinin aksine gün kapanışını
 * BEKLEMEZ, hemen geçerlidir (yalnız ekranda görünür olanı değiştirir, ayar dosyasına yazılmaz, yeniden başlatma yok).
 *
 * `garson` (şubenin "Garson çağır" özelliği): `false` iken masadan gelen çağrılar kasada hiç görünmez (zil, şerit, masa
 * rozeti, AsilPOS Uzaktan; server/sync/table-calls.ts). `true`, alan yok (eski panel), bozuk değer ve panel bağlantısı
 * kurulmamış kasa "bilinmiyor" ya da açık demektir: davranış bugünkü gibi, çağrılar görünür.
 */

const KEY = 'panel.ozellikler';

export interface PanelOzellikleri {
  /** Kesin boolean ya da bilinmiyor (null) */
  garson: boolean | null;
}

/**
 * Yanıtın `ozellikler` bölümü (saf). Yanıt geçerli değilse (`ok: true` değil) null: eldeki değer korunur. Geçerli
 * yanıtta alan yoksa ya da boolean değilse `garson: null` (bilinmiyor)
 */
export function ozellikleriOku(json: unknown): PanelOzellikleri | null {
  if (!json || typeof json !== 'object' || (json as { ok?: unknown }).ok !== true) return null;
  const o = (json as { ozellikler?: unknown }).ozellikler;
  const g = o && typeof o === 'object' ? (o as { garson?: unknown }).garson : undefined;
  return { garson: typeof g === 'boolean' ? g : null };
}

function saklanan(t: Tx | DB): PanelOzellikleri {
  const v = t.select().from(schema.syncState).where(eq(schema.syncState.key, KEY)).get()?.value as { garson?: unknown } | undefined;
  return { garson: typeof v?.garson === 'boolean' ? v.garson : null };
}

/**
 * Bağlantı yanıtından saklar (yalnız geçerli yanıtta; istek başarısızsa çağrılmaz, son değer kalır). Kapalılık durumu
 * değiştiyse açık ekranlar hemen yenilensin diye `tables` › `site.call.done` yayılır (çağrı listesi yeniden çekilir)
 */
export function ozellikleriHaber(json: unknown, now = Date.now()): void {
  const yeni = ozellikleriOku(json);
  if (!yeni) return;
  const onceki = saklanan(db);
  if (onceki.garson === yeni.garson) return;
  setSyncState(KEY, { garson: yeni.garson, at: now });
  if ((onceki.garson === false) !== (yeni.garson === false)) {
    const fx = new Effects();
    fx.emit({ topic: 'tables', kind: SITE_EVENT.callDone });
    fx.flush();
  }
}

/**
 * Panel bağlantısı kurulu mu (server/sync/platform-sinama.ts `panelBagli` ile aynı koşul; o modül teslimat ve platform
 * bağlarını çektiği için buradan çağrılmaz). Bağlantı kaldırılırsa soru bir daha sorulmaz, saklanan değer eskir
 */
const panelKurulu = () => !!env.lafmaliyetUrl && env.lafmaliyetToken.length >= 32 && !!kasaSubesi();

/**
 * Şubenin "Garson çağır" özelliği panelde kesin kapalı mı (saklanan değer `false`). Bilinmiyorsa, açıksa ve panel
 * bağlantısı kurulu değilse (kaldırıldıysa) false: eski değer süresiz gizlemesin
 */
export const masaCagrilariKapali = (t: Tx | DB = db): boolean => panelKurulu() && saklanan(t).garson === false;
