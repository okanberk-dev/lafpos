import { BarChart3, CalendarClock, ChefHat, ClipboardList, Gauge, LayoutGrid, Settings, Store, Users, Wallet } from 'lucide-react';
import { useEffect } from 'react';
import { create } from 'zustand';
import { cevir, cevirisiVar, type Dil, type DilAnahtari, kucuk } from '@shared/dil';
import type { Permission } from '@shared/permissions';
import type { SubeProfili } from '@shared/profil';
import { ekranAcik, kapiAcik } from '@shared/profil-ekranlari';
import { DEFAULT_SERVICE_MODE, isCounterFirst, type ServiceMode, showsTables } from '@shared/service-mode';

/**
 * Rolüne ve servis moduna göre açılış sayfası. Masaya serviste sipariş alan masa planında açar; self ve yarı self
 * serviste doğrudan yeni tezgâh satışında (`/satis` boş satışı açıp adisyona geçer).
 */
export function homePath(can: (p: Permission) => boolean, mode: ServiceMode = DEFAULT_SERVICE_MODE, profil?: SubeProfili | null): string {
  if (can('siparis.al')) return isCounterFirst(mode) ? '/satis' : '/masalar';
  // Şube profilinin kapısı (KP-12): mağazada bar ekranı yok, servis modu self (yeni satış tezgâhta)
  if (can('mutfak.ekran') && ekranAcik('/mutfak', profil)) return '/mutfak';
  if (can('patron.panel')) return '/patron';
  if (can('paket.yonet')) return '/siparisler';
  // Kasa ekranını da açamayan (mağazada bar ekranı rolü) yardıma: kasa rotası geri çevirip döngü kurmasın
  if (!kapiAcik('mutfak', profil) && !KASA_IZINLERI.some((p) => can(p))) return '/yardim';
  return '/kasa';
}

/** Kasa ekranının rotasına girebilen yetkiler (src/App.tsx `/kasa`) */
const KASA_IZINLERI: Permission[] = ['kasa.gun', 'kasa.hareket', 'odeme.al', 'rapor.gor'];

export interface NavItem {
  to: string;
  /** Rayda ve alt sekmede görünen kısa ad (68 px'lik sütuna sığar) */
  label: string;
  /** Tam ad: telefonun üst şeridi, "Daha" listesi, komut paleti, rayın ipucu ve ekran okuyucu */
  title: string;
  icon: typeof LayoutGrid;
  perms: Permission[];
  primary?: boolean;
  /** Komut paletinde bu kelimelerle de bulunur */
  keywords?: string;
}

/** Kasa ekranları: tablette sol menü, telefonda alt sekmeler, komut paletinde "Ekranlar" */
export const POS_NAV: NavItem[] = [
  { to: '/masalar', label: 'Masalar', title: 'Masalar', icon: LayoutGrid, perms: ['siparis.al'], primary: true },
  { to: '/siparisler', label: 'Siparişler', title: 'Siparişler', icon: ClipboardList, perms: ['siparis.al', 'paket.yonet'], primary: true },
  { to: '/mutfak', label: 'Bar', title: 'Bar ve mutfak ekranı', icon: ChefHat, perms: ['mutfak.ekran'], primary: true },
  { to: '/kasa', label: 'Kasa', title: 'Kasa ve gün sonu', icon: Wallet, perms: ['kasa.gun', 'kasa.hareket', 'odeme.al'], primary: true },
  // Ekranın adı sayfanın başlığıyla aynı ("Açık hesap" sayfada); palet "açık hesap" ve "cari" ile de bulur
  { to: '/musteriler', label: 'Müşteriler', title: 'Müşteriler', icon: Users, perms: ['cari.yonet'], keywords: 'açık hesap cari veresiye tahsilat damga' },
  { to: '/rezervasyon', label: 'Rezerv.', title: 'Rezervasyonlar', icon: CalendarClock, perms: ['rezervasyon.yonet'] },
  { to: '/raporlar', label: 'Raporlar', title: 'Raporlar', icon: BarChart3, perms: ['rapor.gor'] },
  { to: '/patron', label: 'Patron', title: 'Patron Paneli', icon: Gauge, perms: ['patron.panel'], primary: true },
  { to: '/yonetim', label: 'Yönetim', title: 'Yönetim paneli', icon: Settings, perms: ['menu.yonet', 'ayar.yonet', 'personel.yonet', 'senkron.yonet'] },
];

/** Self ve yarı self serviste ilk sekme: yeni tezgâh satışı (masa planındaki düğmeyle aynı ad) */
export const SALE_NAV: NavItem = { to: '/satis', label: 'Satış', title: 'Tezgâh satışı', icon: Store, perms: ['siparis.al'], primary: true, keywords: 'yeni satış' };

/**
 * Menünün seçenekleri: masa kullanımda mı (self servis), bar ekranı açık mı, şube profili (KP-12; profil verilir ve varsayılan
 * değilse kapalı ekran menüde yok: shared/profil-ekranlari.ts)
 */
export interface NavOpts {
  tablesInUse?: boolean;
  bar?: boolean;
  profil?: SubeProfili | null;
}

/**
 * Servis moduna göre kasa menüsü. Masaya servis bugünkü menü. Yarı self ve QR + self: "Satış" başta, Masalar kalır
 * (doluluk; QR siparişi masaya düşer) ama telefonda alt sekmeden "Daha"ya iner. Self: Masalar yalnız masada açık
 * adisyon varsa (masa kullanılıyorsa) görünür. Bar ekranı ayardan kapalıysa (`bar: false`) Bar menüde yok.
 */
export function navFor(mode: ServiceMode, opts: NavOpts = {}): NavItem[] {
  const acik = opts.profil ? POS_NAV.filter((n) => ekranAcik(n.to, opts.profil)) : POS_NAV;
  const pos = opts.bar === false ? acik.filter((n) => n.to !== '/mutfak') : acik;
  if (!isCounterFirst(mode)) return pos;
  const out: NavItem[] = [SALE_NAV];
  for (const n of pos) {
    if (n.to !== '/masalar') out.push(n);
    else if (showsTables(mode) || opts.tablesInUse) out.push({ ...n, primary: false });
  }
  return out;
}

/** Ekran kişiye açık mı: yetki istemeyen ekran (uzakta Merkez ve İndir; oturum yeter) herkese. Menü ve palet aynı kural */
export const navAllowed = (n: NavItem, can: (p: Permission) => boolean) => n.perms.length === 0 || n.perms.some((p) => can(p));

/** Kişinin yetkisine göre süzülmüş menü */
export function visibleNav(can: (p: Permission) => boolean, mode: ServiceMode, opts: NavOpts = {}): NavItem[] {
  return navFor(mode, opts).filter((n) => navAllowed(n, can));
}

/**
 * Telefonun alt sekmeleri (beş yer). Ekran az ise hepsi sekmedir, "Daha" yok (garsonun üç ekranı). Çoksa dört sekme
 * ve "Daha": önce birincil ekranlar, eksik kalan yer menü sırasıyla dolar. Patron panelini görebilende (patron,
 * müdür) Patron sekmesi Bar'ın yerini alır: dışarıdayken telefonda baktığı ekran o, bar ekranı bar tabletinin.
 */
export function phoneTabs(items: NavItem[]): { tabs: NavItem[]; more: NavItem[] } {
  if (items.length <= 5) return { tabs: items, more: [] };
  let pick = items.filter((n) => n.primary);
  if (pick.some((n) => n.to === '/patron')) pick = pick.filter((n) => n.to !== '/mutfak');
  pick = [...pick, ...items.filter((n) => !pick.includes(n))].slice(0, 4);
  const tabs = items.filter((n) => pick.includes(n));
  return { tabs, more: items.filter((n) => !pick.includes(n)) };
}

/**
 * Ekran okuyucunun ve sesle kullanımın adı: tam ad görünen kısa adla başlıyorsa tam ad ("Rezerv." → "Rezervasyonlar",
 * "Bar" → "Bar ve mutfak ekranı"); başlamıyorsa görünen ad kalır (WCAG 2.5.3: söylenen etiket adın başında).
 */
export function navAriaLabel(n: NavItem, dil: Dil = 'tr'): string | undefined {
  const short = kucuk(n.label.replace(/\.$/, ''), dil);
  return n.title !== n.label && kucuk(n.title, dil).startsWith(short) ? n.title : undefined;
}

/**
 * Menü öğesinin seçili dildeki adları (sözlükte `nav.<yol>.ad` ve `nav.<yol>.baslik`). Türkçede öğe olduğu gibi döner;
 * sözlükte olmayan ekran Türkçe kalır. Menünün kendisi (yetki, sıra, sekmeler) değişmez. AsilPOS Uzaktan'ın şubeye ait
 * olmayan ekranları (Merkez, İndir) seçili şubenin değil hesabın dilinde (`hesap`; verilmezse ekranınki)
 */
export function navMetni(n: NavItem, ekranDili: Dil, hesap: Dil = ekranDili): NavItem {
  const dil = HESAP_EKRANLARI.includes(n.to) ? hesap : ekranDili;
  if (dil === 'tr') return n;
  const yol = n.to.slice(1);
  const ad = `nav.${yol}.ad`;
  const baslik = `nav.${yol}.baslik`;
  return {
    ...n,
    label: cevirisiVar(dil, ad) ? cevir(dil, ad) : n.label,
    title: cevirisiVar(dil, baslik) ? cevir(dil, baslik) : n.title,
  };
}

/** Uzaktan'ın hesaba ait ekranları (src/lib/download.ts; adları hesabın dilinde) */
const HESAP_EKRANLARI: readonly string[] = ['/merkez', '/indir'];

/** Adisyonun geldiği ekran: rayda ve alt sekmede o ekran etkin görünür */
export const useNavOrigin = create<{ to: string | null }>(() => ({ to: null }));

/** Sayfa açıkken geldiği ekranı (`useNavOrigin`) bildirir; sayfa kapanınca boşalır */
export function useSetNavOrigin(to: string | null) {
  useEffect(() => {
    useNavOrigin.setState({ to });
    return () => useNavOrigin.setState({ to: null });
  }, [to]);
}

/**
 * Menüde olmayan ekranın menüdeki yeri: Eğitim cihazı Kasa'dan açılır, adisyon geldiği ekranın (`origin`; bilinmiyorsa
 * hiçbir öğe etkin değil), İade satış ekranından açıldıysa Satış'ın, değilse Kasa'nın; Etiket
 * satıştan açıldıysa Satış'ın, değilse Yönetim'in. Menüdeki ekranlar için null: onları
 * adres zaten eşler
 */
export function navAlias(pathname: string, origin: string | null): string | null {
  if (pathname === '/cihaz') return '/kasa';
  if (pathname === '/iade') return origin ?? '/kasa';
  if (pathname === '/etiket') return origin ?? '/yonetim';
  if (pathname.startsWith('/adisyon/')) return origin;
  return null;
}

/**
 * İade ekranının geldiği satış (KP-17): mağaza satış ekranının İşlemler menüsü satışın kimliğini adres durumunda verir
 * (`state: { satis }`), İade "Satışa dön" ile o satışın adresine döner. Kasa'dan ya da adresle açılan İade'de null
 */
export function iadeDonusu(state: unknown): string | null {
  const satis = (state as { satis?: unknown } | null | undefined)?.satis;
  return typeof satis === 'string' && satis ? `/adisyon/${satis}` : null;
}

/**
 * Satış ekranından İade'ye geçişin adres durumu: geldiği satış ve (KS21) satış ekranında okutulan fiş kodu. Kodla gelen İade
 * o kodla aranmış açılır (`iadeKodu`)
 */
export const iadeDurumu = (satis: string, kod?: string) => (kod ? { satis, kod } : { satis });

/** İade'ye satış ekranından okutulan fiş koduyla gelindiyse kod (KS21; KP-19/5); öbür yollarda null */
export function iadeKodu(state: unknown): string | null {
  const kod = (state as { kod?: unknown } | null | undefined)?.kod;
  return typeof kod === 'string' && kod ? kod : null;
}

/**
 * Satış ekranının İşlemler › Değişim'inden İade ekranına geçiş (docs/kenya/iade-tasarim.md §9): ekran aynı, kasiyer getirilen
 * ürünün fişini ve satırlarını seçer (bugünün fişi de seçilir), hiçbir şey yazılmadan geldiği satışa döner
 */
export const degisimSecimDurumu = (satis: string) => ({ satis, kip: 'degisim' as const });

/** İade ekranı değişim için açıldıysa yeni ürünlerin okutulacağı satışın kimliği; öbür yollarda null */
export function degisimSatisi(state: unknown): string | null {
  const d = state as { satis?: unknown; kip?: unknown } | null | undefined;
  return d?.kip === 'degisim' && typeof d.satis === 'string' && d.satis ? d.satis : null;
}

/**
 * Biten iadeden "Değişim için yeni satış"la açılan satışın adres durumu: geri verilen tutar (kuruş) ve yolları. Yalnız
 * gösterim için, saklanmaz; satıştan çıkılınca ya da sıradaki satışta yoktur
 */
export const degisimDurumu = (tutar: number, yollar: string[]) => ({ degisim: { tutar, yollar } });

export function degisimden(state: unknown): { tutar: number; yollar: string[] } | null {
  const d = (state as { degisim?: { tutar?: unknown; yollar?: unknown } } | null | undefined)?.degisim;
  return d && typeof d.tutar === 'number' && d.tutar > 0 && Array.isArray(d.yollar) ? { tutar: d.tutar, yollar: d.yollar.filter((y): y is string => typeof y === 'string') } : null;
}

/**
 * İade aramasında bulunan bugünün fişi Siparişler › Kapanan'da (KS14; KP-19/3): İade ekranının bağlantısı fişin kimliğini
 * ve numarasını adres durumunda verir (`state: { kapanan: { id, no } }`); Siparişler Kapanan sekmesinde, fişin numarasıyla
 * aranmış ve dökümü açık gelir (kalem iadesi, satışın iptali). Adresle ya da menüden açılan Siparişler'de null
 */
export const kapananDurumu = (id: string, no: number) => ({ kapanan: { id, no } });

export function kapananaGelen(state: unknown): { id: string; no: number } | null {
  const k = (state as { kapanan?: { id?: unknown; no?: unknown } } | null | undefined)?.kapanan;
  return k && typeof k.id === 'string' && k.id && typeof k.no === 'number' ? { id: k.id, no: k.no } : null;
}

/**
 * Tarayıcının geçmişinde bu ekrandan önce uygulamanın bir ekranı var mı. Yönlendirici (BrowserRouter) kaydın sırasını
 * `history.state.idx`'te tutar; sekmenin ilk ekranında 0. Geldiği ekrana dönen bağlantı buna bakar: varsa geçmişi geri sarar
 * (`navigate(-1)`), yoksa ekranın adresine geçer
 */
export function oncekiEkranVar(gecmisDurumu: unknown): boolean {
  const sira = (gecmisDurumu as { idx?: unknown } | null | undefined)?.idx;
  return typeof sira === 'number' && sira > 0;
}

/** Menüde olmayan ekranların telefon üst şeridindeki adı */
export const EXTRA_TITLES: Record<string, string> = { '/cihaz': 'Eğitim cihazı', '/yardim': 'Yardım' };
/**
 * Menüde olmayan, adı sözlükten gelen ekranlar (İade, KP-17a: mağazada Kasa'dan ya da satış ekranından açılır; eğitim
 * cihazı ve Yardım, KS04: Türkçesi EXTRA_TITLES'takinin aynısı)
 */
export const EXTRA_TITLE_KEYS: Record<string, DilAnahtari> = { '/iade': 'iade.baslik', '/etiket': 'etiket.baslik', '/cihaz': 'kabuk.baslik.cihaz', '/yardim': 'cekmece.yardim' };

/** O adın sözlük anahtarı; değişim için açılan İade ekranı (`degisimSatisi`) sayfasındaki gibi "Değişim" */
export const ekBaslikAnahtari = (pathname: string, state: unknown): DilAnahtari | undefined => (pathname === '/iade' && degisimSatisi(state) ? 'degisim.baslik' : EXTRA_TITLE_KEYS[pathname]);

/** Yönetim paneli ve raporlar Innex kabuğunda açılır; kasanın sol menüsü ve üst şeridi orada çizilmez */
export function isAdminArea(pathname: string): boolean {
  return pathname.startsWith('/yonetim') || pathname.startsWith('/raporlar');
}
