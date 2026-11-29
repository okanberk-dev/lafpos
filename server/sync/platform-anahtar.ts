import { CLOUD_KEY_GROUPS, cleanCloudKeys, subeEtiketi } from '@shared/baglanti';
import { PANEL_ADI } from '@shared/platform-panel';
import { tx } from '../db/client';
import { adapterFor, rebuildCloudAdapters } from '../delivery/registry';
import { env } from '../env';
import { Effects } from '../lib/effects';
import { activeCloudEntries, cloudKeys, currentSube, saveCloudKeys, setPullState } from '../lib/platform-anahtar';
import { kasaSubesi } from '../lib/sube';
import { kafeFetch } from '../lib/kafe-anahtari';
import { panelOtomatikYaz, panelSilindi } from './platform-sinama';

/**
 * Platform anahtarları buluttan (#75 İş 2): sahip Trendyol ve Yemeksepeti değerlerini bir kez Vercel'deki AsilPOS Uzaktan
 * projesine girer; kasa onları `GET /api/uzaktan/anahtarlar` ucundan (ASILPOS_CLOUD_SECRET imzası) açılışta ve 10
 * dakikada bir çeker. Uç yalnız Vercel ortamını okur, Redis'e dokunmaz (Upstash bütçesi). Değer değişince yerel kopyaya
 * yazılır, bağdaştırıcı yeniden kurulur ve denetim kaydına değersiz bir satır düşer. Çekim olmazsa (internet yok, uç
 * kapalı) kasa son değerlerle sürer. AsilPOS Uzaktan'dan gelen anahtar platformun modunu değiştirmez: açmak sahibin
 * kasadaki kararı.
 * Şubeye göre: kasa kendi şubesini (ayarlardaki branchId) imzalı sorguda gönderir; uç yalnız o şubenin
 * `<PLATFORM>_<ŞUBE>_<ALAN>` değerlerini verir (Marina kasası Tuzla'nın Trendyol anahtarını hiç almaz).
 *
 * Asil yönetim paneli (29 Kasım 2026): sahip değerleri ladmin'de Şube ayarları › Paket servis bağlantıları'na da girebilir;
 * kasa onları yeni bir istek atmadan, 10 dakikalık bağlantı sorusunun yanıtından alır (server/sync/baglanti-dagitim.ts →
 * `applyPanelKeys`). Panelde değeri olan platformda panelinki geçer, Uzaktan'ınki o platformu ezmez
 * (server/lib/platform-anahtar.ts `activeCloudEntries`). Panelden gelen değerle bağlantı sınanır ve platform
 * kendiliğinden açılır (sahibin isteği: "API'sini girer girmez aktifleştir"; server/sync/platform-sinama.ts); kapatmak
 * kasada her zaman mümkündür.
 */
export const PLATFORM_KEYS_PULL_MS = 10 * 60_000;
export const CLOUD_KEYS_PATH = '/api/uzaktan/anahtarlar';

const same = (a: Record<string, string>, b: Record<string, string>, keys: readonly string[]) => keys.every((k) => (a[k] ?? '') === (b[k] ?? ''));

/**
 * Bir çekim: kasanın şimdiki şubesi için. Yanıt o şubenin etiketiyle saklanır (şube sonradan değişirse kullanılmaz).
 * `changed`: bu şubede geçerli değeri değişen platformlar. Saklanan değerler başka şubeninse (şube kimliği değişti)
 * iki bağdaştırıcı da yeniden kurulur: eski şubenin anahtarı bağdaştırıcıda kalmaz
 */
export async function pullPlatformKeys(now = Date.now()): Promise<{ changed: string[] } | { skipped: string }> {
  if (!env.cloudUrl || env.cloudSecret.length < 32) return { skipped: 'Uzaktan tanımlı değil' };
  // Anahtarlar şubenindir: şube seçilmemiş yeni kasa sormaz (hata sayılmaz, Bağlantı bilgileri şubenin seçilmediğini söyler)
  const branchId = kasaSubesi();
  if (!branchId) return { skipped: 'Şube seçilmedi' };
  const sube = subeEtiketi(branchId);
  let res: { status: number; json: unknown };
  try {
    const url = new URL(`${env.cloudUrl}${CLOUD_KEYS_PATH}`);
    url.searchParams.set('sube', branchId);
    res = await kafeFetch(env.cloudSecret, 'GET', url);
  } catch {
    // Hata nesnesi günlüğe yazılmaz: adres ya da yanıt parçası taşıyabilir
    setPullState({ triedAt: now, ok: false, error: 'Uzaktan’a ulaşılamadı' });
    return { skipped: 'ulaşılamadı' };
  }
  const body = res.json as { anahtarlar?: unknown; code?: unknown; error?: unknown } | null;
  if (res.status !== 200 || !body || typeof body.anahtarlar !== 'object') {
    // Şube anahtarı sorunu (docs/07-UZAKTAN-ERISIM.md §6): bulutun Türkçe nedeni olduğu gibi gösterilir (değer taşımaz)
    const subeSorunu = typeof body?.code === 'string' && body.code.startsWith('branch_key') && typeof body.error === 'string';
    setPullState({ triedAt: now, ok: false, error: res.status === 401 ? 'İmza geçersiz' : subeSorunu ? String(body.error).slice(0, 300) : `Uzaktan yanıtı ${res.status}` });
    return { skipped: `durum ${res.status}` };
  }
  const next = cleanCloudKeys(body.anahtarlar);
  // Önceki: bu şubede geçerli olan (`activeCloudKeys` kuralı); başka şubeninki ya da eski şubesiz dosya hiç geçerli değildi
  const stored = cloudKeys();
  const otherBranch = stored.sube !== sube;
  const prev = sube && !otherBranch ? stored.values : {};
  // Panelde değeri olan platformda Uzaktan'ın değeri geçerli değil: değişse de bağdaştırıcı ve denetim kaydı değişmez
  const panelOwns = new Set(Object.entries(activeCloudEntries()).filter(([, e]) => e.kaynak === 'panel').map(([k]) => k));
  const changedGroups = CLOUD_KEY_GROUPS.filter((g) => !g.keys.some((k) => panelOwns.has(k)) && !same(prev, next, g.keys));
  setPullState({ triedAt: now, ok: true, error: null });
  saveCloudKeys({ values: next, at: now, sube });
  if (otherBranch) rebuildCloudAdapters();
  if (!changedGroups.length) return { changed: [] };
  if (!otherBranch) rebuildCloudAdapters(changedGroups.map((g) => g.id));
  const fx = new Effects();
  tx((t) => {
    for (const g of changedGroups) {
      const keys = g.keys.filter((k) => (prev[k] ?? '') !== (next[k] ?? ''));
      fx.audit(t, { action: 'ayar.platform-anahtar', entity: 'platform', entityId: g.id, message: `${g.label} anahtarları buluttan güncellendi`, data: { keys } });
    }
  });
  fx.emit({ topic: 'settings', kind: 'ayar.platform-anahtar', message: 'Platform anahtarları buluttan güncellendi' });
  fx.flush();
  return { changed: changedGroups.map((g) => g.id) };
}

/** Denetim kaydında panelin adı (değer değil) */
export const PANEL_KAYNAGI = PANEL_ADI;
const PANEL_SURUM = /^[0-9a-f]{16}$/;

/**
 * Panelin yanıtındaki `platform` bölümü (ladmin `GET /api/panel/pos/baglanti`; sözleşme docs/03-ENTEGRASYON.md §4b
 * "Paket servis bağlantıları"): `{ sube, surum, anahtarlar, otomatik }`. Değerler `cleanCloudKeys` ile süzülür, yerel
 * kopyaya yazılır ve değişen platformun bağdaştırıcısı hemen yeniden kurulur (gün sonunu beklemez: anahtar ayarlar
 * dosyasına değil, yerel kopyaya gider, sunucu yeniden başlamaz); denetim kaydına değersiz satır ("kaynak: Asil yönetim
 * paneli").
 *
 * - `raw` yok (panel göndermedi: eski panel ya da panelde bu şubenin değeri kalmadı): panelden gelenler bırakılır,
 *   platform Uzaktan'daki ya da yerel değerlere döner. Bugünkü Uzaktan çekimi hiç değişmez.
 * - Biçim bozuksa ya da `sube` kasanın şubesi değilse hiçbir şey yapılmaz (eldeki değerler kalır).
 * - `otomatik` (panelin "Anahtar gelince platformu kendiliğinden aç" işareti; alan yoksa false) saklanır. Mod burada
 *   Canlı'ya geçmez: bağlantı sınaması geçince geçer (server/sync/platform-sinama.ts, bu çağrının ardından).
 * - Platformun değerleri panelden silinince kalan değerlerle bağlantı tanımlı değilse ve platform Canlı ise Kapalı
 *   yapılır (`panelSilindi`; aynı işlemde, denetim kaydıyla).
 */
export function applyPanelKeys(raw: unknown, now = Date.now()): { changed: string[] } | { skipped: string } {
  const sube = currentSube();
  if (!sube) return { skipped: 'Şube seçilmedi' };
  const stored = cloudKeys();
  let panel: { values: Record<string, string>; at: number; sube: string; surum: string } | null;
  if (raw === undefined || raw === null) {
    if (!stored.panel) return { changed: [] };
    panel = null;
  } else {
    if (typeof raw !== 'object') return { skipped: 'biçim' };
    const p = raw as { sube?: unknown; surum?: unknown; anahtarlar?: unknown; otomatik?: unknown };
    if (typeof p.surum !== 'string' || !PANEL_SURUM.test(p.surum) || !p.anahtarlar || typeof p.anahtarlar !== 'object') return { skipped: 'biçim' };
    // Değerler başka şubenin: uygulanmaz (panel yalnız kasanın kendi şubesininkini verir; bu, kasa tarafındaki ikinci kilit)
    if (subeEtiketi(p.sube) !== sube) return { skipped: 'şube uyuşmuyor' };
    // Yalnız açıkça true: alanı göndermeyen eski panelde mod değişmez (bugünkü davranış)
    panelOtomatikYaz(p.otomatik === true);
    const values = cleanCloudKeys(p.anahtarlar);
    if (stored.panel && stored.panel.sube === sube && stored.panel.surum === p.surum && same(stored.panel.values, values, Object.keys({ ...stored.panel.values, ...values })))
      return { changed: [] };
    panel = { values, at: now, sube, surum: p.surum };
  }
  const before = activeCloudEntries();
  saveCloudKeys({ ...stored, panel });
  const after = activeCloudEntries();
  const differs = (k: string) => before[k]?.value !== after[k]?.value || before[k]?.kaynak !== after[k]?.kaynak;
  const changedGroups = CLOUD_KEY_GROUPS.filter((g) => g.keys.some(differs));
  if (!changedGroups.length) return { changed: [] };
  rebuildCloudAdapters(changedGroups.map((g) => g.id));
  const fx = new Effects();
  tx((t) => {
    for (const g of changedGroups) {
      const keys = g.keys.filter(differs);
      const fromPanel = g.keys.some((k) => after[k]?.kaynak === 'panel');
      const fromCloud = g.keys.some((k) => after[k]?.kaynak === 'bulut');
      const message = fromPanel
        ? `${g.label} anahtarları ${PANEL_KAYNAGI}nden güncellendi`
        : `${g.label} anahtarları ${PANEL_KAYNAGI}nden kaldırıldı${fromCloud ? '; AsilPOS Uzaktan’daki değerler kullanılıyor' : ''}`;
      fx.audit(t, { action: 'ayar.platform-anahtar', entity: 'platform', entityId: g.id, message, data: { keys, kaynak: PANEL_KAYNAGI } });
      if (!fromPanel && g.keys.some((k) => before[k]?.kaynak === 'panel')) panelSilindi(t, fx, g.id);
    }
  });
  fx.emit({ topic: 'settings', kind: 'ayar.platform-anahtar', message: `Platform anahtarları ${PANEL_KAYNAGI}nden güncellendi` });
  fx.flush();
  return { changed: changedGroups.map((g) => g.id) };
}

/**
 * Şube kimliği değişince (Yönetim › Ayarlar ve yedek, yalnız patron; ladmin kurulumu şubeyi verince de): eski şubenin anahtarları hemen bırakılır
 * (bağdaştırıcılar yerel ayarlar ve yalnız yeni şube için çekilmiş değerlerle yeniden kurulur) ve yeni şubeninkiler
 * beklemeden çekilir. Uzaktan tanımlı değilse istek yok. Hata kasayı durdurmaz: çekim olmazsa 10 dakikalık çekim yeniden dener
 */
export function platformKeysBranchChanged(): Promise<void> {
  try {
    rebuildCloudAdapters();
  } catch {
    // Bağdaştırıcı kurulamasa da ayar kaydı sürer; bir sonraki başarılı çekim yeniden kurar
  }
  return pullPlatformKeys().then(
    () => undefined,
    () => undefined,
  );
}

/** Açılışta (birkaç saniye sonra) ve 10 dakikada bir; Uzaktan tanımlı değilse hiç istek yok */
export function startPlatformKeys(): ReturnType<typeof setTimeout>[] {
  // Veritabanı hazır olunca bir kez kurulur: modül yüklenirken şube ayarı henüz okunamamış olabilir (ilk kurulum)
  rebuildCloudAdapters();
  if (!env.cloudUrl || env.cloudSecret.length < 32) return [];
  // Çekimin ardından Yemeksepeti POS kimliğinin Uzaktan'daki kaydı (değişmediyse ve bir günden yeniyse istek yok)
  const tick = () =>
    void pullPlatformKeys()
      .catch(() => undefined)
      .then(() => adapterFor('yemeksepeti')?.register?.())
      .catch(() => undefined);
  return [setTimeout(tick, 5_000), setInterval(tick, PLATFORM_KEYS_PULL_MS)];
}
