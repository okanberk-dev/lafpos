import { checkConnValue, connField, SUBE_ANAHTARI_ENV } from '@shared/baglanti';
import { eq } from 'drizzle-orm';
import { db, schema } from '../db/client';
import { env } from '../env';
import { settingsFile, writeEnvEdits } from '../lib/ayar-dosyasi';
import { Effects } from '../lib/effects';
import { HttpError } from '../lib/http';
import { getSyncState, setSyncState } from '../lib/settings';
import { installedVersion } from '../lib/surum';
import { kisiDilleriHaber, panelKisiDiliSayisi } from '../lib/panel-kisi-dili';
import { kasaSubesi } from '../lib/sube';
import { signedFetch } from '../lib/signature';
import { getOpenDay } from '../services/orders';
import { envDegeri, yeniAdlarla } from '@shared/pos-env';
import { PANEL_ADI } from '@shared/platform-panel';
import { modposHaber } from './modpos';
import { panelMenuHaber, panelMenuTuru } from './panel-menu';
import { kimlikHaber } from './panel-kimlik';
import { ozellikleriHaber } from './panel-ozellikler';
import { applyPendingProfil, profilYanittanHaber } from './panel-profil';
import { applyPanelKeys } from './platform-anahtar';
import { stokBelgeTuru, stokHaber, stokSaatiOlc, stokSorgusu } from './stok-belgesi';
import { panelBagli, panelRaporu, panelSinamaTuru } from './platform-sinama';

/**
 * Kasanın Uzaktan ve site bağlantısı ladmin'den (docs/03-ENTEGRASYON.md §4b "Anahtar değişimi"): kasa 10 dakikada bir
 * ladmin'e sorar (`GET /api/panel/pos/baglanti`, lafmaliyet anahtarıyla imzalı). Değer değiştiyse yeni değerler
 * bekletilir (`sync_state` `baglanti.bekleyen`) ve **gün kapanınca** (gün açık değilse hemen) ayarlar dosyasına
 * yazılır; bekçi sunucuyu yeni ayarlarla yeniden başlatır. Böylece anahtar değişiminde satış günü bozulmaz. Yalnız kasada
 * zaten tanımlı olan bağlantı güncellenir: kapalı tutulan bağlantı (ör. açılış sırası beklenen site) kendiliğinden
 * açılmaz; yeni kasa bağlantılarını kurulum kodundan alır (kurulum-kodu.ts).
 *
 * Aynı yanıtın `platform` bölümü (paket servis anahtarları, Asil yönetim panelinden; docs/03-ENTEGRASYON.md §4b) ayrı
 * yoldan gider: bekletilmez, ayarlar dosyasına yazılmaz, hemen uygulanır (server/sync/platform-anahtar.ts
 * `applyPanelKeys`). Yeni istek yok: platform anahtarları bu 10 dakikalık soruyla gelir; kasanın raporu (`psurum`:
 * uyguladığı panel sürümü, `pdurum`: platform başına mod ve sınama sonucu; yalnız sabit kodlar) aynı sorunun sorgusunda
 * gider. Sorunun ardından bağlantı sınaması arka planda koşar (server/sync/platform-sinama.ts); sonucu bir sonraki
 * soruyla raporlanır. Daha hızlısı: Yönetim › Bağlantı bilgileri › "Panelden şimdi al" (`paneldenSimdiAl`).
 *
 * Yanıtın `menu: { isaret, kaynak }` alanı (şubenin menü işareti ve kipi; docs/03-ENTEGRASYON.md §4e) menü eşitlemesine
 * haber verilir (server/sync/panel-menu.ts `panelMenuHaber`: istek atmaz). Zamanlayıcının turu sorudan sonra menü turunu
 * başlatır (`panelMenuTuru`): kip `site` iken ve alan yokken (eski panel) menü ucuna hiç istek gitmez.
 *
 * Yanıtın `modpos: { isaret }` alanı (şubenin ModPOS döneminin işareti; docs/03-ENTEGRASYON.md §4.5) ModPOS çekimine
 * haber verilir (server/sync/modpos.ts `modposHaber`: istek atmaz). İşaret kasanın son çektiğinden farklıysa dakikalık
 * ModPOS turu dönemi bir kez çeker; alan yoksa (eski panel) bugünkü gibi iş günü başına bir.
 *
 * Yanıtın `ozellikler: { garson }` alanı (şubenin "Garson çağır" özelliği; docs/03-ENTEGRASYON.md §4b "Özellikler")
 * bekletilmez, hemen saklanır (server/sync/panel-ozellikler.ts): `false` iken masa çağrıları kasada görünmez. Alan yoksa
 * ya da bozuksa bilinmiyor, davranış bugünkü gibi; istek başarısızsa son değer kalır. Yeni istek yok.
 *
 * Yanıtın `stok: { isaret, v }` alanı (mağaza stok belgeleri; docs/03-ENTEGRASYON.md §4l) yalnız profili `perakende` olan
 * kasada okunur ve stok belgesi turuna haber verilir (server/sync/stok-belgesi.ts `stokHaber`: istek atmaz); tur sorudan
 * sonra işaret değiştiyse listeyi bir kez çeker. Sorgunun `stok` alanı da yalnız böyle kasada gider: kafe kasasının
 * sorusu ve davranışı bayt bayt aynı (tests/stok-belgesi-kafe-sabit.test.ts).
 *
 * Yanıtın `kimlik: { isletme, adres, telefon, fisUst, fisAlt }` alanı (TUT-1; server/sync/panel-kimlik.ts) hemen
 * saklanır ve yerel ayarın üstüne biner (fiş, başlık, bildirim); yerel değer silinmez, alan yoksa yerel değer geçerli.
 */

/** Dağıtılan anahtarlar. ladmin Uzaktan'ınkileri bugün eski adla gönderir: yanıt `yeniAdlarla` çevrilir, ayarlar dosyasına
 * yeni adla yazılır (dosyadaki eski adlı satır yerinde yeni ada döner; server/lib/ayar-dosyasi.ts). Uzaktan'ın şube
 * anahtarı (`ASILPOS_CLOUD_SUBE_SECRET`) yalnız yurt dışındaki ya da mağaza şubesine, ortak anahtarın yerine gelir
 * (docs/07-UZAKTAN-ERISIM.md §6); alan gelmiyorsa (kafeler) kasada elle girilmiş şube anahtarına dokunulmaz */
export const DAGITILAN_ANAHTARLAR = ['ASILPOS_CLOUD_URL', 'ASILPOS_CLOUD_SECRET', SUBE_ANAHTARI_ENV, 'LAFFOGATO_URL', 'LAFFOGATO_SYNC_SECRET'] as const;
/** Adres anahtarı → onunla birlikte giden gizli anahtarlar (adres ve en az biri gelmezse hiçbiri yazılmaz) */
const CIFTLER: [string, readonly string[]][] = [
  ['ASILPOS_CLOUD_URL', ['ASILPOS_CLOUD_SECRET', SUBE_ANAHTARI_ENV]],
  ['LAFFOGATO_URL', ['LAFFOGATO_SYNC_SECRET']],
];

const BEKLEYEN = 'baglanti.bekleyen';
const UYGULANAN = 'baglanti.uygulanan';
export const PULL_MS = 10 * 60_000;

export interface Bekleyen {
  surum: string;
  edits: Record<string, string>;
  at: number;
}

/**
 * ladmin'in yanıtından kasaya yazılacaklar (saf): tanınan, geçerli ve kasada tanımlı bağlantının farklı değerleri. Çift
 * eksikse (adres var anahtar yok) o çift yazılmaz. Uzaktan'da ortak anahtar yerine yalnız şube anahtarı gelebilir: o
 * zaman yalnız o yazılır, kasadaki öbür satırlara dokunulmaz
 */
export function dagitimFarki(json: unknown, current: Record<string, string | undefined>): { surum: string; edits: Record<string, string> } | null {
  if (!json || typeof json !== 'object') return null;
  const o = json as { ok?: unknown; surum?: unknown; baglanti?: unknown };
  if (o.ok !== true || typeof o.surum !== 'string' || !/^[0-9a-f]{0,16}$/.test(o.surum)) return null;
  const raw = yeniAdlarla((o.baglanti && typeof o.baglanti === 'object' ? o.baglanti : {}) as Record<string, unknown>);
  const valid: Record<string, string> = {};
  for (const key of DAGITILAN_ANAHTARLAR) {
    const field = connField(key);
    const v = raw[key];
    if (!field || typeof v !== 'string') continue;
    const c = checkConnValue(field, v);
    if ('value' in c && c.value) valid[key] = c.value;
  }
  const edits: Record<string, string> = {};
  for (const [urlKey, secretKeys] of CIFTLER) {
    // Kasadaki değer yeni ya da eski adla (kurulu kasanın ayarlar.env'i)
    const nowUrl = envDegeri(current, urlKey)?.trim();
    // Kasada bu bağlantı yoksa (adres boş) dokunulmaz; ladmin'de çift tam değilse de
    const gelen = secretKeys.filter((k) => valid[k]);
    if (!nowUrl || !valid[urlKey] || !gelen.length) continue;
    if (nowUrl.replace(/\/+$/, '') !== valid[urlKey].replace(/\/+$/, '')) edits[urlKey] = valid[urlKey];
    for (const k of gelen) if (envDegeri(current, k)?.trim() !== valid[k]) edits[k] = valid[k]!;
  }
  return { surum: o.surum, edits };
}

/**
 * Panelin `platform` bölümü: yalnız geçerli yanıtta (`ok: true`); bölüm yoksa panelden gelenler bırakılır (Uzaktan'a
 * dönülür). Hata bağlantı sorusunu durdurmaz; hata nesnesi günlüğe yazılmaz (değer taşıyabilir)
 */
function panelPlatform(json: unknown, now?: number) {
  if (!json || typeof json !== 'object' || (json as { ok?: unknown }).ok !== true) return;
  try {
    applyPanelKeys((json as { platform?: unknown }).platform, now ?? Date.now());
  } catch {
    console.error('[bağlantı] panelin platform anahtarları uygulanamadı');
  }
}

/**
 * Panelin `menu` alanı: yalnız geçerli yanıtta (`ok: true`). Hata bağlantı sorusunu durdurmaz: bağlantı ve paket servis
 * anahtarları menü haberinden bağımsız işlenir
 */
function panelMenu(json: unknown, now?: number) {
  try {
    panelMenuHaber(json, now ?? Date.now());
  } catch (e) {
    console.error('[bağlantı] panelin menü işareti işlenemedi', e instanceof Error ? e.message : e);
  }
}

/**
 * Panelin `modpos` alanı: yalnız geçerli yanıtta (`ok: true`). Hata bağlantı sorusunu durdurmaz: bağlantı, paket servis
 * anahtarları ve menü haberi bundan bağımsız işlenir
 */
function panelModpos(json: unknown, now?: number) {
  try {
    modposHaber(json, now ?? Date.now());
  } catch (e) {
    console.error('[bağlantı] panelin ModPOS işareti işlenemedi', e instanceof Error ? e.message : e);
  }
}

/**
 * Panelin `kimlik` alanı (işletme adı, adres, telefon, fiş üstü ve altı; server/sync/panel-kimlik.ts): yalnız geçerli
 * yanıtta, hemen geçerlidir, yerel ayarı silmez. Hata bağlantı sorusunu durdurmaz
 */
function panelKimlik(json: unknown, now?: number) {
  try {
    kimlikHaber(json, now ?? Date.now());
  } catch (e) {
    console.error('[bağlantı] panelin işletme kimliği işlenemedi', e instanceof Error ? e.message : e);
  }
}

/**
 * Panelin `ozellikler` alanı (şubenin "Garson çağır" anahtarı; server/sync/panel-ozellikler.ts): yalnız geçerli yanıtta
 * (`ok: true`), hemen geçerlidir. Hata bağlantı sorusunu durdurmaz
 */
function panelOzellikler(json: unknown, now?: number) {
  try {
    ozellikleriHaber(json, now ?? Date.now());
  } catch (e) {
    console.error('[bağlantı] panelin özellik anahtarları işlenemedi', e instanceof Error ? e.message : e);
  }
}

/**
 * Panelin `profil` alanı (şube profili; server/sync/panel-profil.ts): yalnız geçerli yanıtta, gün açıkken bekler, alan
 * yoksa değişiklik yok. Hata bağlantı sorusunu durdurmaz
 */
function panelProfil(json: unknown, now?: number) {
  try {
    profilYanittanHaber(json, now ?? Date.now());
  } catch (e) {
    console.error('[bağlantı] panelin şube profili işlenemedi', e instanceof Error ? e.message : e);
  }
}

/**
 * Panelin `stok` alanı (mağaza stok belgelerinin işareti; server/sync/stok-belgesi.ts): yalnız mağaza kasasında saklanır,
 * istek atmaz. Hata bağlantı sorusunu durdurmaz
 */
function panelStok(json: unknown, now?: number) {
  try {
    stokHaber(json, now ?? Date.now());
  } catch (e) {
    console.error('[bağlantı] panelin stok işareti işlenemedi', e instanceof Error ? e.message : e);
  }
}

/** Yanıtın saati (server/sync/stok-belgesi.ts `stokSaatiOlc`): yalnız mağaza kasasında. Hata bağlantı sorusunu durdurmaz */
function panelSaati(date: string | null | undefined, istekAni: number) {
  try {
    stokSaatiOlc(date, istekAni, Date.now());
  } catch (e) {
    console.error('[bağlantı] panelin saati ölçülemedi', e instanceof Error ? e.message : e);
  }
}

/**
 * Panelin `kisiDilleri` alanı (bağlı personelin panel hesabındaki dil; server/lib/panel-kisi-dili.ts): yalnız geçerli
 * yanıtta, alan yoksa değişiklik yok. Hata bağlantı sorusunu durdurmaz
 */
function panelKisiDilleri(json: unknown, now?: number) {
  try {
    kisiDilleriHaber(json, now ?? Date.now());
  } catch (e) {
    console.error('[bağlantı] panelin kişi dilleri işlenemedi', e instanceof Error ? e.message : e);
  }
}

export const bekleyenBaglanti = () => getSyncState<Bekleyen>(BEKLEYEN);
const clearPending = () => db.delete(schema.syncState).where(eq(schema.syncState.key, BEKLEYEN)).run();

interface SoruSecenekleri {
  fetchImpl?: typeof signedFetch;
  now?: number;
}

/**
 * Bağlantı sorusu (tek istek). lafmaliyet bağlantısı yoksa ya da şube seçilmediyse (yeni kasa, kurulum bağlantısından
 * önce) sorulmaz, null: bağlantılar şubenindir. Sorguya kasanın raporu eklenir: `uygulanan` (bağlantı sürümü), `psurum`
 * ve `pdurum` (paket servis anahtarları; kasa panelden değer almadıysa yok), `ksurum` ve `kbuild` (kurulu sürüm). İmza gönderilen adresin tamamını kapsar;
 * eski panel bilmediği alanı okumaz
 */
async function sor(opts: SoruSecenekleri): Promise<{ status: number; json: unknown; applied: string } | null> {
  if (!env.lafmaliyetUrl || env.lafmaliyetToken.length < 32) return null;
  const sube = kasaSubesi();
  if (!sube) return null;
  const url = new URL('/api/panel/pos/baglanti', env.lafmaliyetUrl);
  url.searchParams.set('sube', sube);
  const applied = getSyncState<{ surum: string }>(UYGULANAN)?.surum ?? '';
  if (applied) url.searchParams.set('uygulanan', applied);
  const rapor = panelRaporu();
  if (rapor.psurum) url.searchParams.set('psurum', rapor.psurum);
  if (rapor.pdurum) url.searchParams.set('pdurum', rapor.pdurum);
  // Kasanın kurulu sürümü ve derlemesi (TUT-1): panel geride kalan kasayı görsün; eski panel bilmediği alanı okumaz
  const kurulu = installedVersion();
  if (kurulu.version) url.searchParams.set('ksurum', kurulu.version.slice(0, 40));
  if (kurulu.build != null) url.searchParams.set('kbuild', String(kurulu.build));
  // Mağaza kasasının stok belgesi seviyesi (KP-16b; §4l): kafe kasasında alan gitmez, sorgu bayt bayt aynı
  const stok = stokSorgusu();
  if (stok !== null) url.searchParams.set('stok', stok);
  // Kasada duran kişi dili sayısı (§4.8): panel boşalan haritayı da yazsın diye. Hiç yokken alan gitmez, sorgu aynı
  const kdil = panelKisiDiliSayisi();
  if (kdil) url.searchParams.set('kdil', String(kdil));
  const istekAni = Date.now();
  const res = await (opts.fetchImpl ?? signedFetch)(env.lafmaliyetToken, 'GET', url, undefined, 10_000);
  if (res.status === 200) panelSaati(res.headers?.get('date'), istekAni);
  return { status: res.status, json: res.json, applied };
}

/**
 * ladmin'e sorar; değişen bağlantıyı bekletir, paket servis anahtarlarını hemen uygular. lafmaliyet bağlantısı yoksa ya
 * da şube seçilmediyse bir şey yapmaz
 */
export async function pullConnections(opts: SoruSecenekleri = {}): Promise<Bekleyen | null> {
  const res = await sor(opts);
  return res ? isle(res, opts) : null;
}

function isle(res: { status: number; json: unknown; applied: string }, opts: SoruSecenekleri): Bekleyen | null {
  const { applied } = res;
  if (res.status !== 200) return bekleyenBaglanti();
  panelPlatform(res.json, opts.now);
  panelMenu(res.json, opts.now);
  panelModpos(res.json, opts.now);
  panelOzellikler(res.json, opts.now);
  panelKimlik(res.json, opts.now);
  panelProfil(res.json, opts.now);
  panelStok(res.json, opts.now);
  panelKisiDilleri(res.json, opts.now);
  const diff = dagitimFarki(res.json, process.env);
  if (!diff) return bekleyenBaglanti();
  if (!Object.keys(diff.edits).length) {
    // Kasa zaten güncel: bekleyen kalmaz, uygulanan sürüm ladmin'e söylenir
    clearPending();
    if (diff.surum && diff.surum !== applied) setSyncState(UYGULANAN, { surum: diff.surum, at: opts.now ?? Date.now() });
    return null;
  }
  const next: Bekleyen = { surum: diff.surum, edits: diff.edits, at: opts.now ?? Date.now() };
  setSyncState(BEKLEYEN, next);
  return next;
}

/**
 * Bekleyen bağlantıyı yazar: yalnız gün kapalıyken ve ayarlar dosyası varken (Windows kurulumu). Yazınca bekçi sunucuyu
 * yeniden başlatır; denetime uyarı (anahtarların adı, değeri değil)
 */
export function applyPendingConnections(now = Date.now()): boolean {
  const pending = bekleyenBaglanti();
  if (!pending || !Object.keys(pending.edits).length) return false;
  if (getOpenDay(db)) return false;
  const file = settingsFile();
  if (!file) return false;
  writeEnvEdits(file, pending.edits);
  setSyncState(UYGULANAN, { surum: pending.surum, at: now });
  clearPending();
  const fx = new Effects();
  fx.audit(db, {
    action: 'settings.connections',
    severity: 'uyari',
    entity: 'settings',
    entityId: 'connections',
    message: `Bağlantı bilgileri Asil yönetim panelinden güncellendi (gün kapalıyken): ${Object.keys(pending.edits).join(', ')}`,
    data: { keys: Object.keys(pending.edits), surum: pending.surum },
  });
  fx.emit({ topic: 'settings', kind: 'settings.updated' });
  fx.flush();
  return true;
}

/** "Panelden şimdi al" en sık bu aralıkla (yeni düzenli istek değil: sahibin elle başlattığı tek soru) */
export const PANELDEN_AL_ARALIK_MS = 30_000;
let sonElleSoru = 0;

/**
 * Yönetim › Bağlantı bilgileri › "Panelden şimdi al": bağlantı sorusunu bir kez hemen yapar, paket servis anahtarlarını
 * uygular ve panelden gelen platformların bağlantısını yeniden sınar (sonuç beklenir: ekran hemen gösterir). En sık 30
 * saniyede bir (deneme başarısız olsa da sayılır). Bekleyen Uzaktan ve site anahtarları burada yazılmaz: onlar gün
 * kapanınca, zamanlayıcının turunda (yazınca AsilPOS yeniden başlar). Hata iletileri değersizdir
 */
export async function paneldenSimdiAl(opts: SoruSecenekleri = {}): Promise<void> {
  const now = opts.now ?? Date.now();
  if (!panelBagli()) throw new HttpError(409, `${PANEL_ADI} bu kasaya bağlı değil: Asil yönetim paneli adresi ve anahtarı Bağlantı bilgileri’nde tanımlı, şube seçili olmalı`, 'panel_bagli_degil');
  const kalan = sonElleSoru + PANELDEN_AL_ARALIK_MS - now;
  if (kalan > 0) throw new HttpError(429, `Az önce alındı; ${Math.ceil(kalan / 1000)} saniye sonra yeniden deneyin`, 'rate_limited');
  sonElleSoru = now;
  let res: Awaited<ReturnType<typeof sor>>;
  try {
    res = await sor(opts);
  } catch (e) {
    // Hata nesnesi iletiye girmez (adres ya da yanıt parçası taşıyabilir). Süre dolduysa sorun internet değil panelin yanıtıdır
    if (e instanceof Error && (e.name === 'TimeoutError' || e.name === 'AbortError')) throw new HttpError(502, `${PANEL_ADI} yanıt vermedi; biraz sonra yeniden deneyin`, 'panel_yanit');
    throw new HttpError(502, `${PANEL_ADI}ne ulaşılamadı; internet bağlantısını kontrol edip yeniden deneyin`, 'panel_ulasilamadi');
  }
  if (!res || res.status !== 200) throw new HttpError(502, `${PANEL_ADI} yanıt vermedi${res ? ` (durum ${res.status})` : ''}; biraz sonra yeniden deneyin`, 'panel_yanit');
  isle(res, opts);
  await panelSinamaTuru({ zorla: true, now: opts.now });
}

let running = false;
/**
 * Zamanlayıcı: sor, gün kapalıysa uygula (hata kasayı durdurmaz). Ardından paket servis bağlantı sınaması arka planda:
 * beklenmez (satış ve gün sonu bu yoldan geçmez), soru yanıtsız kalsa da koşar (ulaşılamayan platform eldeki değerlerle
 * yeniden denenir; panel kapalıyken de). Menü turu da arka planda (server/sync/panel-menu.ts): bekleyen kipi gün
 * kapalıysa uygular, yanıtın menü işareti değiştiyse menüyü bir kez çeker; hatası dışarı çıkmaz
 */
export async function connectionsTick() {
  if (running) return;
  running = true;
  try {
    await pullConnections().catch((e) => console.error('[bağlantı] ladmin sorulamadı', e instanceof Error ? e.message : e));
    applyPendingConnections();
    // Gün açıkken gelen şube profili: gün kapalıysa şimdi (gün kapanışını kaçıran kasa için)
    try {
      applyPendingProfil();
    } catch (e) {
      console.error('[bağlantı] bekleyen şube profili uygulanamadı', e instanceof Error ? e.message : e);
    }
    void panelSinamaTuru();
    void panelMenuTuru();
    // Mağaza stok belgeleri: işaret değiştiyse liste bir kez (kafe kasasında hiçbir şey yapmaz)
    void stokBelgeTuru({ neden: 'soru' });
  } finally {
    running = false;
  }
}
