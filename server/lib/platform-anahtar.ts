import { existsSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { CLOUD_KEY_GROUPS, cleanCloudKeys, subeEtiketi } from '@shared/baglanti';
import { env } from '../env';
import { getSettings } from './settings';

/**
 * Buluttan gelen platform anahtarlarının yerel kopyası (#75 İş 2): veri klasöründe `platform-anahtarlari.json` (0600).
 * Veritabanında değil (veritabanı buluta yedeklenir), ayarlar.env'de değil (bekçi o dosya değişince sunucuyu yeniden
 * başlatır; anahtar değişimi yeniden başlatma istemez, bağdaştırıcı yerinde kurulur). İnternet yokken kasa son çekilen
 * değerlerle sürer. Değerler buradan yalnız bağdaştırıcıya gider: arayüz, günlük ve denetim kaydı yalnız anahtar adını görür.
 * Değerler hangi şube için çekildiyse onunla saklanır; şube kimliği değişince eski şubeninkiler kullanılmaz
 * (`activeCloudKeys`), bir sonraki çekim yenisininkileri getirir.
 *
 * İki kaynak (29 Kasım 2026): AsilPOS Uzaktan (`values`) ve Asil yönetim paneli (`panel`; ladmin'in 10 dakikalık bağlantı
 * sorusunun yanıtındaki `platform` bölümü, server/sync/platform-anahtar.ts `applyPanelKeys`). Öncelik platform başına:
 * panelde o platformun en az bir değeri varsa platformun bütün değerleri panelden gelir, Uzaktan'ınkiler o platformda
 * kullanılmaz (bir platformun anahtarı ile sırrı iki ayrı kaynaktan karışmasın); yoksa Uzaktan'ınkiler.
 */

export interface CloudKeyStore {
  /** Bulutta dolu olan değerler (yalnız CLOUD_KEYS) */
  values: Record<string, string>;
  /** Son başarılı çekimin anı; hiç çekilmediyse null */
  at: number | null;
  /**
   * Değerlerin hangi şube için çekildiği (şube etiketi, 'MARINA'). Eski dosyada yok (null): değerler kullanılmaz, bir
   * sonraki çekim düzeltir
   */
  sube: string | null;
  /** Asil yönetim panelinden gelenler; panel hiç göndermediyse ya da sildiyse null */
  panel?: PanelKeyStore | null;
}

export interface PanelKeyStore {
  /** Paneldeki değerler (yalnız CLOUD_KEYS) */
  values: Record<string, string>;
  /** Son uygulamanın anı */
  at: number;
  /** Değerlerin şubesi (şube etiketi); kasanın şubesi değişince kullanılmaz */
  sube: string;
  /** Panelin değer özeti (16 onaltılık) */
  surum: string;
}

/** Değerin kaynağı: AsilPOS Uzaktan ya da Asil yönetim paneli */
export type CloudKeySource = 'bulut' | 'panel';

const file = () => resolve(env.dataDir, 'platform-anahtarlari.json');
let cache: CloudKeyStore | null = null;

function readStored(): CloudKeyStore {
  try {
    if (!existsSync(file())) return { values: {}, at: null, sube: null };
    const raw = JSON.parse(readFileSync(file(), 'utf8')) as { values?: unknown; at?: unknown; sube?: unknown; panel?: unknown };
    return { values: cleanCloudKeys(raw.values), at: typeof raw.at === 'number' ? raw.at : null, sube: subeEtiketi(raw.sube), panel: readPanel(raw.panel) };
  } catch {
    return { values: {}, at: null, sube: null };
  }
}

function readPanel(raw: unknown): PanelKeyStore | null {
  if (!raw || typeof raw !== 'object') return null;
  const p = raw as { values?: unknown; at?: unknown; sube?: unknown; surum?: unknown };
  const sube = subeEtiketi(p.sube);
  if (!sube || typeof p.at !== 'number' || typeof p.surum !== 'string') return null;
  return { values: cleanCloudKeys(p.values), at: p.at, sube, surum: p.surum };
}

export function cloudKeys(): CloudKeyStore {
  cache ??= readStored();
  return cache;
}

/** Önce geçici dosya, sonra yerine (yarım dosya kalmasın) */
export function saveCloudKeys(next: CloudKeyStore) {
  const panel = next.panel === undefined ? (cloudKeys().panel ?? null) : next.panel;
  cache = { values: { ...next.values }, at: next.at, sube: next.sube, panel: panel ? { ...panel, values: { ...panel.values } } : null };
  writeFileSync(`${file()}.yeni`, JSON.stringify(cache), { mode: 0o600 });
  renameSync(`${file()}.yeni`, file());
}

/**
 * Kasanın şimdiki şube etiketi (Yönetim › Ayarlar ve yedek › Şube kimliği: 'tuzla' → 'TUZLA'). Ayar okunamazsa
 * (açılışta veritabanı henüz hazır değil) ya da geçersizse null: buluttan gelen değer kullanılmaz
 */
export function currentSube(): string | null {
  try {
    return subeEtiketi(getSettings().branchId);
  } catch {
    return null;
  }
}

/**
 * Bu şubede geçerli değerler ve kaynakları: platform başına panelinkiler (panelde o platformun değeri varsa), yoksa
 * Uzaktan'ınkiler; ikisi de yalnız kasanın şimdiki şubesi için alındıysa (eski şubenin anahtarı kalmaz)
 */
export function activeCloudEntries(): Record<string, { value: string; kaynak: CloudKeySource }> {
  const c = cloudKeys();
  const sube = currentSube();
  if (!sube) return {};
  const cloud = c.sube === sube ? c.values : {};
  const panel = c.panel && c.panel.sube === sube ? c.panel.values : {};
  const out: Record<string, { value: string; kaynak: CloudKeySource }> = {};
  for (const g of CLOUD_KEY_GROUPS) {
    const fromPanel = g.keys.some((k) => panel[k]);
    for (const k of g.keys) {
      const v = fromPanel ? panel[k] : cloud[k];
      if (v) out[k] = { value: v, kaynak: fromPanel ? 'panel' : 'bulut' };
    }
  }
  return out;
}

/** Bu şubede geçerli değerler (`activeCloudEntries`'in yalnız değerleri) */
export function activeCloudKeys(): Record<string, string> {
  return Object.fromEntries(Object.entries(activeCloudEntries()).map(([k, e]) => [k, e.value]));
}

/** Bağdaştırıcının okuduğu ortam: yerel ayarlar, üstüne bu şubenin bulutta dolu olanları (bulut ezer, boşsa yerel kalır) */
export const platformVars = (): Record<string, string | undefined> => ({ ...process.env, ...activeCloudKeys() });

export interface PullState {
  /** Son denemenin anı ve sonucu (bellekte) */
  triedAt: number | null;
  ok: boolean | null;
  /** Kısa, değersiz neden ("İmza geçersiz", "Uzaktan'a ulaşılamadı") */
  error: string | null;
}

let pull: PullState = { triedAt: null, ok: null, error: null };
export const pullState = (): PullState => pull;
export function setPullState(next: PullState) {
  pull = next;
}

/** Testler: bellekteki kopyayı ve çekim durumunu unutur (dosyadan yeniden okunur) */
export function forgetCloudKeys() {
  cache = null;
  pull = { triedAt: null, ok: null, error: null };
}
