import { useQuery } from '@tanstack/react-query';
import { useSyncExternalStore } from 'react';
import { cevir, type DilAnahtari, type Degerler, t as etkinCeviri } from '@shared/dil';
import { subeEtiketiOf, TUMU, type TumuYaniti } from '@shared/uzaktan-sube';
import { ApiError, get, setConditionalGets, setShopHeader } from './api';
import { DOWNLOAD_NAV, DOWNLOAD_PATH, KONTROL_NAV, KONTROL_PATH, MERKEZ_NAV, MERKEZ_PATH } from './download';
import type { NavItem } from './nav';
import { ESKI_ENV_ONEKI } from '@shared/eski-adlar';
import type { SubeProfili } from '@shared/profil';
import { kapiAcik, PROFIL_RAPORLARI } from '@shared/profil-ekranlari';

/**
 * AsilPOS Uzaktan: Vercel'deki salt okunur görünüm (vercel.json derlemede VITE_ASILPOS_UZAKTAN=1 verir; ad
 * değişikliğinden önceki adı da okunur, kanal derlemesi ikisini de siler). Veri kafedeki sunucunun ittiği canlı özetten
 * gelir; işlem düğmeleri gizlidir, canlı bağlantı yerine kısa aralıkla yenilenir.
 */
const uzaktanBayragi = import.meta.env.VITE_ASILPOS_UZAKTAN ?? (import.meta.env as Record<string, string | undefined>)[`VITE_${ESKI_ENV_ONEKI}UZAKTAN`];
export const REMOTE = uzaktanBayragi === '1' && import.meta.env.MODE !== 'demo';

/**
 * Uzaktaki canlı ekranların yoklama aralığı. Kasa değişikliği en sık 15 sn'de bir iter (server/sync/cloud.ts
 * MIN_INTERVAL_MS): daha sık sormak yeni veri getirmez. Satıştan ekrana en geç ~30 sn. Gün kapalıyken (gece kasa
 * 15 dk'da bir iter) 60 sn. Sekme gizliyken hiç sorulmaz (TanStack Query `refetchIntervalInBackground` kapalı, görünür
 * olunca bir kez yenilenir). Her yoklama koşulludur (`setConditionalGets`): özet değişmediyse sunucu 304 döner, Redis'te
 * yalnız küçük sürüm kaydı okunur (docs/07-UZAKTAN-ERISIM.md §4 "Upstash bütçesi")
 */
export const REMOTE_POLL_MS = 15_000;
export const REMOTE_IDLE_POLL_MS = 60_000;
/** Ağır değişen veri uzakta 5 dk'da bir: açılış verisi (menü, masa planı, gün) ve menüdeki Masalar; değişmediyse 304 */
export const REMOTE_SLOW_POLL_MS = 5 * 60_000;
export const remotePollMs = (dayOpen: boolean | undefined) => (dayOpen === false ? REMOTE_IDLE_POLL_MS : REMOTE_POLL_MS);

// ─── Şube seçimi (Merkez'e bağlı birden çok kasa; shared/uzaktan-sube.ts) ───

/**
 * Seçim adreste (`?sube=<dükkân>` ya da `?sube=tumu`: paylaşılan bağlantı aynı şubeyi açar) ve cihazda (localStorage)
 * durur; adresteki geçer. Her isteğe `x-laf-dukkan` olarak gider (api.ts). Birden çok şube veri gönderirken seçim hep
 * açıktır (ilk açılışta "Tümü"): seçimsiz istekte bulut en son veri göndereni gösterirdi, yoklamadan yoklamaya şube
 * değişirdi. Tek şubede seçici yok, "Tümü" yok sayılır (davranış eskisi gibi)
 */
const SHOP_STORE = 'asilpos.dukkan';
export const SHOP_PARAM = 'sube';
const SHOP_VALUE_RE = /^[a-z0-9-]{1,40}$/;
export interface RemoteShop {
  id: string;
  ad: string | null;
  at: number;
}

function initialShop(): string | null {
  let fromUrl: string | null = null;
  try {
    fromUrl = new URLSearchParams((globalThis as { location?: { search?: string } }).location?.search ?? '').get(SHOP_PARAM);
  } catch {
    fromUrl = null;
  }
  if (fromUrl && SHOP_VALUE_RE.test(fromUrl)) {
    try {
      localStorage.setItem(SHOP_STORE, fromUrl);
    } catch {
      /* depolama kapalı: seçim yalnız bu sekmede */
    }
    return fromUrl;
  }
  try {
    const v = localStorage.getItem(SHOP_STORE);
    return v && SHOP_VALUE_RE.test(v) ? v : null;
  } catch {
    return null;
  }
}

let selected: string | null = REMOTE ? initialShop() : null;
const listeners = new Set<() => void>();

/** Seçili şube (dükkân kimliği ya da TUMU); seçim yoksa null */
export function storedShop(): string | null {
  return selected;
}

/** Seçimi saklar ve isteklere ekler; null: seçim yok (tek şube) */
export function chooseShop(id: string | null) {
  selected = id;
  try {
    if (id) localStorage.setItem(SHOP_STORE, id);
    else localStorage.removeItem(SHOP_STORE);
  } catch {
    /* depolama kapalı: seçim yalnız bu sekmede */
  }
  setShopHeader(id);
  for (const l of listeners) l();
}

const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => listeners.delete(l);
};
export const useSelectedShop = () => useSyncExternalStore(subscribe, storedShop, storedShop);

/**
 * Ekranın şube profili (saf; KP-11/2): kasada açılış verisinin profili. AsilPOS Uzaktan'da açılış verisi seçili kasanın
 * anlık görüntüsüdür, profil o kasanınki (tek şubede seçim yok: kasanınki); "Tümü"de profil yok sayılır: toplam ekranı
 * Türk lirasıyla ve kapısız kalır (KP-11/1; şilinli şubenin rakamı orada ayrı satırda). Para biçimi, vergi listesi
 * (src/lib/para.ts) ve kapılar (src/lib/profilKapisi.ts) bunu okur
 */
export function ekranProfili(profil: SubeProfili | null | undefined, sube: string | null, uzaktan: boolean = REMOTE): SubeProfili | null {
  if (uzaktan && sube === TUMU) return null;
  return profil ?? null;
}

/**
 * Şube değişirken yeni şubenin açılış verisi gelene dek true: ekran yerine "Şube açılıyor" görünür (açılış verisi
 * sıfırlanmaz, kabuk onunla çizilir; ekranlar önceki şubenin menüsünü yeni şubenin adıyla göstermez)
 */
let switching = false;
const isSwitching = () => switching;
/**
 * Şube değişiminde yeni şubenin açılış verisi alınamadıysa (özeti düşmüş ya da süresi dolmuş şube, ağ hatası; U2): hangi
 * seçimde ve ne zaman. Ekran kilitli kalmaz, önceki şubenin verisi de yeni adla görünmez: kabuk "Şubenin verisi alınamadı"
 * ve "Yeniden dene" gösterir, şerit açık kalır; açılış verisi sonra gelirse (yeniden deneme ya da 5 dakikalık yoklama) kalkar
 */
export interface ShopSwitchFailure {
  shop: string | null;
  at: number;
}
let switchFailed: ShopSwitchFailure | null = null;
/** Son geçişin hatası (yoksa null); ekran `useShopSwitchFailed` ile okur */
export const failedSwitch = () => switchFailed;
export function setShopSwitching(v: boolean, failed: ShopSwitchFailure | null = null) {
  switching = v;
  switchFailed = v ? null : failed;
  for (const l of listeners) l();
}
export const useShopSwitching = () => useSyncExternalStore(subscribe, isSwitching, isSwitching);
export const useShopSwitchFailed = () => useSyncExternalStore(subscribe, failedSwitch, failedSwitch);

/**
 * Hızlı geçişte yarış (U2): A → B → C art arda seçilince B'nin yarıda kesilen açılış isteği biter bitmez "Şube açılıyor"
 * kalkıyordu; C'ninki gelene dek ekran A'nın verisini C'nin adıyla gösterirdi. Her geçiş bir sıra numarası alır, yalnız son
 * geçişin isteği ekranı açar
 */
let switchSeq = 0;
export const nextShopSwitch = () => ++switchSeq;
export const isLatestShopSwitch = (seq: number) => seq === switchSeq;

if (REMOTE) {
  setShopHeader(selected);
  setConditionalGets(true);
}

/**
 * Şube listesi: birden çok şubede açık ekran da listeyi 5 dakikada bir yeniler (sahip kişinin şubelerini değiştirdiyse ve
 * seçili şube açık kaldıysa hiçbir istek düşmez, seçici eski adla kalırdı). Tek şubede yoklanmaz
 */
export const listeAraligi = (liste: readonly unknown[] | undefined): number | false => (liste && liste.length > 1 ? REMOTE_SLOW_POLL_MS : false);

export const remoteShopsQuery = {
  queryKey: ['uzaktan', 'dukkanlar'],
  queryFn: () => get<RemoteShop[]>('/uzaktan/dukkanlar'),
  staleTime: 5 * 60_000,
  refetchInterval: (q: { state: { data?: RemoteShop[] } }) => listeAraligi(q.state.data),
};

/**
 * "Tümü"nün sorgusu: şubelerin rakamları ve gün durumu (son sipariş, gün sonu). Şubeden bağımsız değil (şube değişince
 * sıfırlanır); değişmeyen toplam 304. Patron panelinin "Tümü"sü kendi aralığıyla yoklar (TumuPaneli); Uzaktan yönetim ve
 * "Tümü"nün şube seçtirdiği ekran yalnız açılınca, odağa dönünce ve bir işlem bitince okur (düzenli yoklama yok)
 */
export const tumuQuery = { queryKey: ['uzaktan', 'tumu'], queryFn: () => get<TumuYaniti>('/uzaktan/tumu') };

/** Şube değişince sıfırlanmayan sorgular: şube listesi ve kurulum durumu (şubeden bağımsız) */
export const shopIndependent = (key: readonly unknown[]) => key[0] === 'uzaktan' && (key[1] === 'dukkanlar' || key[1] === 'kurulum');

/**
 * Uzakta şube durumu: liste, birden çok şube var mı, seçili şube ve "Tümü" mü. Tek şubede `tumu` hep false (adreste ya
 * da cihazda kalmış "Tümü" yok sayılır)
 */
export function useRemoteShops() {
  const q = useQuery({ ...remoteShopsQuery, enabled: REMOTE });
  const sel = useSelectedShop();
  const shops = q.data ?? [];
  const multi = REMOTE && shops.length > 1;
  const current = multi && sel && sel !== TUMU ? (shops.find((s) => s.id === sel) ?? null) : null;
  return { shops, multi, selected: sel, tumu: multi && sel === TUMU, current, loaded: q.isSuccess };
}

/**
 * Seçimi şube listesiyle uzlaştırır (kabukta bir kez): birden çok şubede seçim yoksa ya da artık listede olmayan bir
 * şubeyse "Tümü"; tek şubeye inince kalmış seçim kalkar. Listede olmayan seçim değişince sorgular yeni şubeden okunur
 */
export function reconcileShop(shops: RemoteShop[], sel: string | null): string | null | undefined {
  if (shops.length > 1) return sel === TUMU || shops.some((s) => s.id === sel) ? undefined : TUMU;
  if (sel === TUMU) return null;
  return undefined;
}

/**
 * Sahip bu kişinin göreceği şubeleri değiştirdiyse (api/_kapsam.ts) ekran eski şubeyle kalmaz: seçili şube artık yok
 * yanıtı alırsa seçim silinir, hiç şubesi kalmadıysa eldeki veri bırakılır; ikisinde de sayfa baştan açılır (bellekteki
 * liste ve özet gider). Yenilenmesi gerekiyorsa true
 */
export function subeKapandi(e: unknown, sel: string | null, veriVar: boolean): boolean {
  if (!(e instanceof ApiError) || e.status !== 404) return false;
  return (e.code === 'sube_yok' && !!sel && sel !== TUMU) || (e.code === 'uye_subesiz' && veriVar);
}

/** "Tümü"nün satırları şube listesinden ayrıldıysa liste bayattır (şube açıldı ya da kapandı) */
export function listeBayat(tumu: unknown, liste: unknown): boolean {
  const satirlar = (tumu as TumuYaniti | undefined)?.subeler;
  if (!Array.isArray(satirlar) || !Array.isArray(liste)) return false;
  const a = new Set(satirlar.map((s) => s.id));
  return a.size !== liste.length || (liste as RemoteShop[]).some((s) => !a.has(s.id));
}

/** Sayfa başlığı: birden çok şubede seçili şube ya da "Tümü" ("Marina · AsilPOS Uzaktan"); tek şubede değişmez */
export function remoteTitle(multi: boolean, tumu: boolean, current: RemoteShop | null, t: (anahtar: DilAnahtari, degerler?: Degerler) => string = etkinCeviri): string | null {
  if (!multi) return null;
  // "Tümü" her zaman Türkçe (KS36): başlığı da bugünkü metin
  if (tumu) return cevir('tr', 'uzaktan.baslik', { ad: 'Tümü' });
  return t('uzaktan.baslik', { ad: current ? subeEtiketiOf(current) : t('uzaktan.sube') });
}

/** Uzakta görünen ekranlar; Merkez, Uzaktan yönetim ve İndir (siteden kurulum) yalnız uzakta ve yalnız oturumda */
export const REMOTE_PATHS = ['/patron', '/masalar', '/mutfak', '/raporlar', MERKEZ_PATH, KONTROL_PATH, DOWNLOAD_PATH];

/**
 * Uzaktan görünümde Merkez ve Uzaktan yönetim kime açık (src/lib/kontrol.ts useUzaktanErisim): Merkez yalnız panelin
 * sahibine (yönetici ve izleyici 403 alır), ikisi de parolasız görünümde hiç (uçları gerçek giriş ister)
 */
export interface UzaktanErisim {
  merkez: boolean;
  kontrol: boolean;
}
const HEPSI: UzaktanErisim = { merkez: true, kontrol: true };

/**
 * Uzaktan görünümün menüsü: kişinin menüsünden uzakta açılan ekranlar, sonra Merkez ve Uzaktan yönetim (kişiye açıksa),
 * sonunda İndir (oturum yeter). Kasada menü aynen kalır
 */
export function remoteNav(items: NavItem[], remote = REMOTE, erisim: UzaktanErisim = HEPSI): NavItem[] {
  if (!remote) return items;
  return [...items.filter((n) => REMOTE_PATHS.includes(n.to)), ...(erisim.merkez ? [MERKEZ_NAV] : []), ...(erisim.kontrol ? [KONTROL_NAV] : []), DOWNLOAD_NAV];
}

/**
 * Uzakta açılan rapor sekmeleri: kasanın günlük özetlerinden toplananlar (api/uzaktan.ts, shared/remote-calc.ts). Yalnız
 * lafmaliyet aktarımı kafede (maliyet ve gönderim kasanın işi)
 */
export const REMOTE_REPORTS = ['ciro', 'urunler', 'saatlik', 'hazirlama', 'adisyon', 'platformlar', 'kayip', 'happy', 'personel'] as const;

/**
 * Rapor sekmesi Uzaktan'da açık mı: uzakta açılanlardan ve seçili kasanın profil kapısı açıksa (kasanın Raporlar'ıyla
 * aynı tablo, shared/profil-ekranlari.ts `PROFIL_RAPORLARI`: mağazada hazırlama süresi ve happy hour, Türkiye dışında
 * paket platformları yok). Profil yoksa ("Tümü", profilsiz kasa) bugünkü sekmelerin hepsi
 */
export function uzaktanRaporu(key: string, profil: SubeProfili | null): boolean {
  return (REMOTE_REPORTS as readonly string[]).includes(key) && kapiAcik(PROFIL_RAPORLARI[key], profil);
}

/** Gün açıkken kafeden bu kadar süredir veri gelmediyse "kafeden veri gelmiyor" (kasa nabzı 5 dk'da bir iter) */
export const REMOTE_STALE_MS = 10 * 60_000;

/**
 * Uzaktaki canlı rakamların durumu: `live` taze; `stale` gün açık ama kafenin son itmesi 10 dakikadan eski (internet,
 * elektrik ya da kasa bilgisayarı); gün kapalıyken boşta itme 15 dk'da bir olduğundan eskilik sayılmaz (`closed`)
 */
export function remoteFreshness(nowMs: number, dataAt: number, dayOpen: boolean): 'live' | 'stale' | 'closed' {
  if (!dayOpen) return 'closed';
  return nowMs - dataAt > REMOTE_STALE_MS ? 'stale' : 'live';
}

const clockFmt = new Intl.DateTimeFormat('tr-TR', { timeZone: 'Europe/Istanbul', hour: '2-digit', minute: '2-digit', second: '2-digit' });
/** Saniyeli saat ("14:05:09"): uzaktaki "son güncelleme" */
export const fmtClock = (ms: number) => clockFmt.format(new Date(ms));

/** Uzaktan erişimin kurulum durumu (`GET /api/uzaktan/kurulum`, anahtarsız açık): yalnız var/yok, hiçbir değer dönmez */
export interface RemoteSetup {
  secret: boolean;
  password: boolean;
  redis: boolean;
  snapshotAt: number | null;
  /** Kafe bağlanmadı: örnek gün parolasız açılır */
  demo?: boolean;
  /** Parolasız görünüm (ASILPOS_UZAKTAN_PAROLA_GEREKLI yoksa): gerçek veri de parola sormadan açılır */
  open?: boolean;
  /** Üyelik açık (ASILPOS_UYE_EPOSTA): 'new' üye ilk girişte parolasını belirler, 'ready' e-posta ve parolayla girer */
  member?: 'new' | 'ready';
}

export const remoteSetupQuery = { queryKey: ['uzaktan', 'kurulum'], queryFn: () => get<RemoteSetup>('/uzaktan/kurulum') };

/** Kurulum tamam mı: ortak anahtar, parola (parolasız görünümde gerekmez; uç o zaman `password: true` döner) ve Redis */
export function remoteSetupReady(s: RemoteSetup): boolean {
  return s.secret && s.password && s.redis;
}

/** Giriş ekranı parola sormadan girer mi: demo ya da kurulumu tamam parolasız görünüm; üyelik açıksa hiç (form görünür) */
export function remoteAutoEnters(s: RemoteSetup): boolean {
  if (s.member) return false;
  return !!s.demo || (!!s.open && remoteSetupReady(s));
}

/**
 * Uzaktan görünümde "Çıkış" (kullanıcı menüsü, komut paleti, açılış hatası) gösterilsin mi. Giriş ekranı parola
 * sormadan girecekse çıkış aynı oturumu hemen yeniden açar: gösterilmez. Karar giriş ekranının şimdi ne yapacağından
 * verilir, oturumun hangi sekmede nasıl açıldığından değil: jeton localStorage'da 12 saat geçerlidir, yeniden açılan
 * uygulama giriş ekranından geçmeden oturuma döner. Kurulum sorulurken gizli (gelip gitmesin), okunamazsa görünür.
 */
export function remoteSignOutFor(setup: { data?: RemoteSetup; isError: boolean }): boolean {
  return setup.data ? !remoteAutoEnters(setup.data) : setup.isError;
}

/** `remoteSignOutFor` kurulumun güncel durumuyla; kasada ve tarayıcı demosunda hiç (orada Ekranı kilitle var) */
export function useRemoteSignOut(): boolean {
  // Açılışta bir kez okunur (her okuma kafenin özetini Redis'ten çeker); giriş ekranı açılınca kendisi tazeler
  const setup = useQuery({ ...remoteSetupQuery, enabled: REMOTE, staleTime: Infinity, refetchOnWindowFocus: false });
  return REMOTE && remoteSignOutFor(setup);
}
