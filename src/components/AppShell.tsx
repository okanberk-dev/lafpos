import { useProfil } from '@/lib/profilKapisi';
import { rolAnahtari } from '@shared/profil-ekranlari';
import { ChevronDown, Expand, Lock, LogOut, MoreHorizontal, RotateCw, Search, Shrink, SlidersHorizontal, SquarePlus, WifiOff } from 'lucide-react';
import { lazy, type ReactNode, Suspense, useCallback, useEffect, useRef, useState } from 'react';
import { NavLink, useLocation, useNavigate } from 'react-router';
import { ROLE_LABELS } from '@shared/permissions';
import { fmtTime } from '@shared/time';
import { useAuth, useCan } from '@/lib/auth';
import { useBankEodSlip, useDeviceCopies } from '@/lib/after-payment';
import { useBoot } from '@/lib/boot';
import { useBuildWatch, useRemoteBuildWatch } from '@/lib/buildWatch';
import { usePavoAdresBildirimi } from '@/lib/okc-adres';
import { useOutbox } from '@/lib/outbox';
import { cn } from '@/lib/cn';
import { DEMO } from '@/lib/demo';
import { DENEME_BITIR_YOLU } from '@/lib/download';
import { useLive } from '@/lib/live';
import { ekBaslikAnahtari, EXTRA_TITLES, isAdminArea, navAlias, navAriaLabel, type NavItem, navMetni, phoneTabs, useNavOrigin, visibleNav } from '@/lib/nav';
import { useDilDegeri, useHesapDili, useT } from '@/lib/dil';
import { cevir, cevirisiVar } from '@shared/dil';
import { kisiSozu } from '@shared/sunucu-metni';
import { usePushEsitle } from '@/lib/pushEsitle';
import { useBarEnabled, useServiceMode, useTablesInUse } from '@/lib/serviceMode';
import { useShell } from '@/lib/shell';
import { alertPerms } from '@/lib/siteAlerts';
import { confirmLeave } from '@/lib/unsavedGuard';
import { type KdsTheme, setBarTheme, useTheme } from '@/lib/theme';
import { toast } from '@/lib/toast';
import { useReadyAlerts } from '@/lib/readyAlert';
import { useWakeLock } from '@/lib/wakelock';
import { useInstallOffer } from '@/lib/pwa';
import { AgAdresiSeridi } from './AgAdresiSeridi';
import { ClosingReminder } from './ClosingReminder';
import { CommandPalette } from './CommandPalette';
import { InternetBadge, InternetStrip } from './InternetBadge';
import { AsilPosKaro } from './AsilPosLogo';
import { MarkaKarosu } from './MarkaKarosu';
import { LicenseStrip } from './LicenseStrip';
import { ParaUyarisiSeridi } from './ParaUyarisi';
import { PlatformInbox } from './PlatformInbox';
import { UpdateOffer } from './UpdateOffer';
import { RemoteShopBar } from './RemoteShopPicker';
import { useTumuGate } from './TumuGate';
import { SiteInbox } from './SiteInbox';
import { AlertSoundGroup, DrawerArrow, DrawerGroup, DrawerLabel, drawerRow, ToolsDrawer } from './ToolsDrawer';
import { AsistanDugmesi, KasaAsistaniKoku } from './KasaAsistani';
import { DilSecimi } from './DilSecimi';
import { KILIT_ETKINLIKLERI } from '@/lib/okuyucu/etkinlik';
import { Segmented } from './ui/Field';
import { Avatar } from './ui/misc';
import { useDenemeUzaktanBiter, useUzaktanErisim } from '@/lib/kontrol';
import { REMOTE, remoteNav, useRemoteSignOut } from '@/lib/remote';
import { TopTabsClaim, TopTabsSlot } from './shellSlots';
import { Button, IconButton, TOP_BTN } from './ui/Button';

/** "Denemeyi bitir" penceresi yalnız patron basınca yüklenir (yönetim kodu kasa ekranının paketine girmez) */
const DenemeFinish = lazy(() => import('./admin/DenemeCard').then((m) => ({ default: m.DenemeFinishLauncher })));
/** "ladmin doğrulaması bekliyor" şeridinin "Bağla"sı: giriş ve şube penceresi, yalnız basınca yüklenir */
const AcilisBagla = lazy(() => import('./admin/AcilisAdimlari').then((m) => ({ default: m.AcilisBaglaLauncher })));

function useClock() {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 20_000);
    return () => clearInterval(t);
  }, []);
  return now;
}

/** Ayarlardaki süre boyunca dokunulmazsa ekranı kilitler (oturumu kapatır). */
function useAutoLock(minutes: number) {
  const logout = useAuth((s) => s.logout);
  const last = useRef(Date.now());
  useEffect(() => {
    if (!minutes) return;
    const touch = () => (last.current = Date.now());
    // Okuyucunun yuttuğu tuşlar da (mağaza kasasının satış ekranı) etkinliktir: KILIT_ETKINLIKLERI
    const events = KILIT_ETKINLIKLERI;
    events.forEach((e) => window.addEventListener(e, touch, { passive: true }));
    const t = setInterval(() => {
      if (Date.now() - last.current > minutes * 60_000) void logout();
    }, 15_000);
    return () => {
      events.forEach((e) => window.removeEventListener(e, touch));
      clearInterval(t);
    };
  }, [minutes, logout]);
}

/*
 * Marka rayı (pano, 20 Kasım 2026; operatör: "menüsüne kadar 1:1"): tablette ve bilgisayarda solda kart zemininde saç telli
 * düz dikey ray. Her ekran ikon üstte, kısa ad altta; seçili ekran mürekkep karoda (gecede açık karo),
 * adı kalın (panonun seçili rayı). Dipte Araçlar (kişinin menüsü, tema, tam ekran) ve Kilitle. Sınıflar
 * index.css'te (.lp-rail, .lp-rail-item)
 */
const AVATAR = { xs: 'size-7 text-[11px]', sm: 'size-8 text-[11px]', md: 'size-9 text-xs', lg: 'size-11 text-[13px]' } as const;

/**
 * Kasa ekranlarının kabuğu. `notice`: ekranın üstünde, sayfanın dışında duran şerit (uzaktan görünümün demo notu);
 * sayfa `main`'in tam yüksekliğini kullandığı için içeride dursa sayfanın altını keserdi.
 */
export function AppShell({ children, notice }: { children: ReactNode; notice?: ReactNode }) {
  const boot = useBoot();
  // Cihaz ödemesinin işyeri nüshası (kasa ekranında): ödeme penceresi kapanmış olsa da; olay kaçtıysa açılışta ve canlı
  // bağlantı yeniden kurulunca sunucuda bekleyenler basılır
  useDeviceCopies(boot);
  useBankEodSlip(boot);
  usePavoAdresBildirimi();
  const can = useCan();
  const me = useAuth((s) => s.me)!;
  const [finishing, setFinishing] = useState(false);
  const closeFinish = useCallback(() => setFinishing(false), []);
  const [binding, setBinding] = useState(false);
  const closeBinding = useCallback(() => setBinding(false), []);
  // Uzakta "Tümü" seçiliyken: patron paneli şubelerin toplamı, tek şubelik ekranlar şube seçtirir (öteki durumda null)
  const tumuGate = useTumuGate();
  const logout = useAuth((s) => s.logout);
  const live = useLive((s) => s.status);
  const { theme, setTheme } = useTheme();
  // Arayüz dili (bu cihazın tercihi, yoksa şubenin dili): menü adları, ray, şeritler ve Araçlar çekmecesi; öbür ekranlar
  // henüz Türkçe
  const t = useT();
  const dil = useDilDegeri();
  // Uzaktan'ın ortak kişisi ("Patron (uzaktan)") ekranın dilinde; kişinin kendi adı olduğu gibi
  const kisiAdi = kisiSozu(dil, me.name) ?? me.name;
  const hesapDili = useHesapDili();
  const barDark = useTheme((s) => s.force === 'dark');
  const navigate = useNavigate();
  const location = useLocation();
  const now = useClock();
  const menuOpen = useShell((s) => s.userMenuOpen);
  const setMenuOpen = useShell((s) => s.setUserMenu);
  const setPalette = useShell((s) => s.setPalette);
  const [moreOpen, setMoreOpen] = useState(false);
  // Üst çubuğun ortası: ekranın sekmeleri buraya taşınır (Stage)
  const [tabsSlot, setTabsSlot] = useState<HTMLElement | null>(null);
  // Üst çubuk yalnız ekranın sekmeleri (Masalar'ın bölümleri, Siparişler, Kasa) varken görünür; boşken kaldırılır ve
  // içerik yukarı yayılır (sahibin isteği, 21 Kas 2026). Durum ve arama o zaman marka rayında. Sekmeleri taşıyan sahne
  // bunu çizimden önce bildirir (TopTabsClaim): çubuk sayfa çizildikten sonra gelip içeriği itmez
  const [tabClaims, setTabClaims] = useState(0);
  const claimTopTabs = useCallback(() => {
    setTabClaims((n) => n + 1);
    return () => setTabClaims((n) => n - 1);
  }, []);
  const hasTabs = tabClaims > 0;
  // Ekran değişince gezinme sayfaları kapanır: kaydedilmemiş değişiklik koruması bağlantının tıklamasını yakalayıp
  // onaydan sonra kendisi gezdiğinde bağlantının onClick'i (sayfayı kapat) çalışmamış olur
  useEffect(() => {
    setMoreOpen(false);
    setMenuOpen(false);
  }, [location.pathname, setMenuOpen]);
  // Kasa yeni sürümle yeniden açılınca ekran kendiliğinden yenilenir ve kaldığı yerden devam eder
  useBuildWatch(!REMOTE && !DEMO);
  // Uzaktan: ekrana dönünce sitedeki son yayına bakılır, yeniyse yenilenir
  useRemoteBuildWatch(REMOTE && !DEMO);
  useAutoLock(boot.settings.autoLockMinutes);
  useWakeLock(boot.settings.keepAwake);
  // Kasaya ulaşamayan gönderimler kasa dönünce kendiliğinden gider (hangi ekranda olunursa olsun)
  useOutbox(boot);
  useReadyAlerts();
  const [full, setFull] = useState(() => typeof document !== 'undefined' && !!document.fullscreenElement);
  useEffect(() => {
    const on = () => setFull(!!document.fullscreenElement);
    document.addEventListener('fullscreenchange', on);
    return () => document.removeEventListener('fullscreenchange', on);
  }, []);
  /** Sayfayı yeniden yükler (kasa penceresinde tarayıcı düğmesi yok); kaydedilmemiş ayarı tarayıcı sorar (unsavedGuard) */
  const reload = () => window.location.reload();
  const toggleFull = () => {
    setMenuOpen(false);
    if (document.fullscreenElement) void document.exitFullscreen().catch(() => null);
    else void document.documentElement.requestFullscreen().catch(() => toast.warn(t('kabuk.tamEkranIzinYok')));
  };
  // Ana ekrana ekle: Chrome ve Edge'de tarayıcının yükleme penceresi, Safari'de ve http'deki Android'de yol tarifi
  const installOffer = useInstallOffer();
  const addToHome = () => {
    if (!installOffer) return;
    setMenuOpen(false);
    if (installOffer.way !== 'prompt') {
      toast.info(installOffer.way ? t(`cekmece.kur.${installOffer.way}` as const) : installOffer.hint);
      return;
    }
    void installOffer.install().then((ok) => {
      if (ok) toast.ok(t('kabuk.anaEkranaEklendi'));
    });
  };

  // Servis moduna göre menü: self modlarda "Satış" başta, Masalar ikinci planda (shared/service-mode.ts)
  const mode = useServiceMode();
  const tablesInUse = useTablesInUse(mode);
  // Bar ekranı ayardan kapalıysa Bar menüde yok (Yönetim › Ayarlar › "Bar ekranı ve Bara gönder")
  const bar = useBarEnabled();
  // Uzakta Merkez yalnız panelin sahibine, Uzaktan yönetim parolasız görünümde hiç (kasada etkisiz)
  const erisim = useUzaktanErisim();
  const denemeUzaktan = useDenemeUzaktanBiter(!DEMO && !!boot.integrations.deneme);
  usePushEsitle();
  // Şube profilinin kapısı kapalı ekran (mağazada masa, bar, rezervasyon; KP-12) menüde yok
  const profil = useProfil();
  const items = remoteNav(visibleNav(can, mode, { tablesInUse, bar, profil }), REMOTE, erisim).map((n) => navMetni(n, dil, hesapDili));
  const { tabs, more } = phoneTabs(items);
  const isAt = (to: string) => location.pathname === to || location.pathname.startsWith(`${to}/`);
  // Menüde olmayan ekranın menüdeki yeri (navAlias): adisyon açıkken geldiği ekran (Masalar, Tezgâh satışı ya da
  // Siparişler), Eğitim cihazında Kasa etkin görünür. Yalnız görünüm: aria-current'ı NavLink verir, yalnız adresin ekranına
  const origin = useNavOrigin((s) => s.to);
  const alias = navAlias(location.pathname, origin);
  const on = (to: string, isActive: boolean) => isActive || to === alias;
  // Telefon üst şeridinde saat yerine ekranın adı (saat rayda ve kilit ekranında); "Daha"daki ekrandaysa Daha etkin
  const current = items.find((n) => isAt(n.to));
  const ekBaslik = ekBaslikAnahtari(location.pathname, location.state);
  const moreHere = more.some((n) => isAt(n.to));
  const moreActive = moreHere || more.some((n) => n.to === alias);
  const admin = isAdminArea(location.pathname);
  const fullBleed = admin || location.pathname.startsWith('/adisyon/') || location.pathname === '/mutfak';
  // Üst şeridi olmayan ekranda (adisyon, bar ekranı) kişinin menüsü alt sekmede: tek ekranlı rol (Bar) de telefonda
  // kilitleyip oturumu kapatabilsin. Tek sekmelik çubuk çizilmez (kuryenin tek ekranı; menüsü üst şeritte)
  const meTab = !admin && fullBleed && tabs.length + (more.length ? 1 : 0) < 5;
  const showTabs = tabs.length > 1 || meTab;
  const lock = async () => {
    setMenuOpen(false);
    // Kilitlemek sayfadan çıkmaktır: Ayarlarda kaydedilmemiş değişiklik varsa önce sorulur (otomatik kilit sormaz)
    if (!(await confirmLeave())) return;
    await logout();
    navigate('/giris');
  };
  // Bar ekranı kendi tercihinde (cihazda, varsayılan koyu) açılır; orada tema satırı o tercihi değiştirir
  const onBar = location.pathname === '/mutfak';

  // Bağlantı: canlıyken yeşil nokta; koptuğunda yazıyla (dokunmatikte ipucu görünmez, yalnız ikon süs gibi okunurdu)
  const liveLabel = t(live === 'canli' ? 'kabuk.canli' : live === 'baglaniyor' ? 'kabuk.baglaniyor' : 'kabuk.koptuDeneniyor');
  const dayText = boot.day ? `Z ${boot.day.zNo}` : t('cekmece.gunKapali');
  // Gün durumu küçük harfle (ekran okuyucu etiketi) ve kasa hapının ipucu
  const dayAria = boot.day ? t('cekmece.gunAcik', { no: boot.day.zNo }) : t('kabuk.gunKapaliKucuk');
  const kasaTitle = boot.day ? `${t('nav.kasa.baslik')} · ${liveLabel}` : `${t('kabuk.gunKapaliKasada')} · ${liveLabel}`;
  const kasaAria = `${liveLabel}, ${dayAria}; ${t('kabuk.kasaGunSonuKucuk')}`;
  // Kasaya girebilene durum hapı kasaya götürür (Z no); giremeyene yalnız durum
  const canKasa = (['kasa.gun', 'kasa.hareket', 'odeme.al', 'rapor.gor'] as const).some((p) => can(p));
  /**
   * Telefonun üst şeridinde durum, ekranın adının altında tek soluk satır (29 Kas 2026, sahibin isteği: "telde en üst
   * bölümü güzel tasarla"): nokta bağlantıyı söyler, yanında gün (Z no); gün kapalıyken sarı, kopunca kırmızı ve yazıyla.
   * Satır dokunulmaz (44 px altı hedef olmasın): kasaya alt sekmeden gidilir. İnternet rozeti varsa düğmelerin yanında
   */
  const phoneStatus = REMOTE ? (
    <span className="inline-flex items-center gap-1.5" title={t('uzaktan.gorunumIpucu')}>
      <span aria-hidden="true" className="size-1.5 rounded-full bg-[var(--admin-success)]" />
      {t('uzaktan.gorunum')}
    </span>
  ) : live === 'kopuk' ? (
    <span role="status" className="inline-flex items-center gap-1 font-medium text-danger-ink">
      <WifiOff aria-hidden="true" className="size-3.5" />
      {t('kabuk.koptu')}
    </span>
  ) : (
    <span role="status" aria-label={`${liveLabel}, ${dayAria}`} className={cn('inline-flex items-center gap-1.5', !boot.day && 'font-medium text-warning-ink')}>
      {boot.day ? (
        <span aria-hidden="true" className={cn('size-1.5 rounded-full', live === 'canli' ? 'bg-[var(--admin-success)]' : 'bg-[var(--admin-warning)]')} />
      ) : (
        <Lock aria-hidden="true" className="size-3 stroke-2" />
      )}
      <span className="tabular">{boot.day ? (live === 'baglaniyor' ? `${t('kabuk.baglaniyor')} · Z ${boot.day.zNo}` : t('cekmece.gunAcik', { no: boot.day.zNo })) : t('cekmece.gunKapali')}</span>
    </span>
  );
  /**
   * Durum hapı (kitin .health'i; 29 Kas 2026'da sadeleşti): nokta bağlantıyı söyler (canlı yeşil ve halkalı, bağlanıyor
   * sarı), yanında saat (yarı kalın, mürekkep) ve ince ayraçtan sonra soluk gün; kopunca kırmızı dolgu ve beyaz yazı, gün
   * kapalıyken sarı. Kasaya girebilene dokununca kasa (Z no), giremeyene yalnız durum
   */
  const lost = live === 'kopuk' && !REMOTE;
  const healthCls = cn(
    // Zeminde sekmeyle aynı hap (44 px); kopukta kırmızı dolgu, gün kapalıyken sarı
    'lp-top-pill hidden h-11 shrink-0 items-center gap-2.5 whitespace-nowrap rounded-[var(--r-segment)] pl-3.5 pr-4 text-[13px] font-medium lg:inline-flex',
    lost ? 'bg-danger-600 text-white' : 'bg-[var(--k-tab-bg)] text-ink-2',
    !boot.day && !REMOTE && !lost && 'bg-warning-soft text-warning-ink',
  );
  const healthCalm = !lost && (REMOTE || !!boot.day);
  const healthDot = REMOTE ? (
    <span aria-hidden="true" className="size-2 rounded-full bg-[var(--admin-success)] shadow-[0_0_0_4px_var(--admin-success-soft)]" />
  ) : lost ? (
    <WifiOff aria-hidden="true" className="size-4" />
  ) : (
    <span aria-hidden="true" className={cn('size-2 rounded-full', live === 'canli' ? 'bg-[var(--admin-success)] shadow-[0_0_0_4px_var(--admin-success-soft)]' : 'bg-[var(--admin-warning)]')} />
  );
  const healthSep = <span aria-hidden="true" className="h-3.5 w-px bg-current opacity-25" />;
  const healthBody = lost ? (
    <span>{t('kabuk.koptu')}</span>
  ) : (
    <>
      <span className={cn('tabular text-sm font-semibold', healthCalm && 'text-ink')}>{fmtTime(now)}</span>
      {healthSep}
      <span className="tabular">{REMOTE ? t('uzaktan.kisa') : dayText}</span>
    </>
  );
  const healthPill =
    canKasa && !REMOTE ? (
      <NavLink to="/kasa" title={kasaTitle} aria-label={kasaAria} className={cn(healthCls, 'transition-[color,background-color,filter] duration-150', healthCalm ? 'hover:bg-[color-mix(in_oklab,var(--k-tab-bg),var(--k-ink)_5%)] hover:text-ink' : 'hover:brightness-95')}>
        {healthDot}
        {healthBody}
      </NavLink>
    ) : (
      <span role="status" title={liveLabel} className={healthCls}>
        {healthDot}
        {healthBody}
        <span className="sr-only">, {liveLabel}</span>
      </span>
    );
  // Kitin avatarı (personel ve giriş ekranıyla tek): ince iç halka, açık kişi renginde koyu harf. Ad düğmenin etiketinde
  // Üst çubukta ve rayda köşeli (sahibin örneğindeki kişi karosu); çekmecenin başlığında yuvarlak
  const avatar = (size: keyof typeof AVATAR, square?: boolean) => <Avatar name={kisiAdi} color={me.color} className={cn(AVATAR[size], square && (size === 'lg' ? 'rounded-[var(--r-segment)]' : 'rounded-[9px]'))} />;
  // Alt sekme: ikon hapın içinde; etkin sekme yan menüyle aynı mürekkep hapta beyaz ikonla ve kalın yazıyla
  // Telefonun alt menüsü (yüzen dok): her sekme 56 px yüksek, yuvarlak karo; etkin sekmenin bütün karosu mürekkep dolgu, ikonu
  // ve adı beyaz (yan menünün seçimi; gecede açık dolgu). Dokununca hafifçe içe basar (hareket azaltmada yok)
  const tab = (on: boolean) =>
    cn(
      'group relative flex min-h-14 min-w-0 flex-1 flex-col items-center justify-center gap-0.5 rounded-[1.125rem] text-[11px] leading-4 transition-[background-color,color,transform] duration-150 active:scale-[0.96] motion-reduce:active:scale-100',
      on ? 'bg-[var(--menu-active-bg)] font-semibold text-[var(--menu-active-ink)]' : 'font-medium text-muted active:bg-press',
    );
  const tabPill = (_on: boolean) => 'grid h-7 place-items-center';
  // Menünün başlığı kişi: adı ve rolü (tek şubeli kasada işletmenin adı bilgi taşımaz)
  const rolKey = rolAnahtari(me.role, profil);
  const roleLabel = cevirisiVar(dil, rolKey) ? cevir(dil, rolKey) : ROLE_LABELS[me.role];
  const menuSubtitle = REMOTE ? t('cekmece.yalnizGoruntuleme') : (roleLabel !== kisiAdi ? roleLabel : undefined);
  // Uzaktan giriş ekranı parola sormadan giriyorsa (demo ya da parolasız görünüm) çıkış aynı oturumu yeniden açar: satır yok
  const remoteSignOut = useRemoteSignOut();

  // Araçlar çekmecesi kişinin menüsüdür de: telefonda avatar, "Daha" sekmesi ve geniş ekranda Araçlar düğmesi açar
  const toolsOpen = menuOpen || moreOpen;
  const closeTools = () => {
    setMenuOpen(false);
    setMoreOpen(false);
  };
  const drawerRows = items.map((n, i) => (
    <NavLink
      key={n.to}
      to={n.to}
      onClick={closeTools}
      aria-label={navAriaLabel(n, dil)}
      aria-current={on(n.to, isAt(n.to)) ? 'page' : undefined}
      style={{ animationDelay: `${120 + i * 35}ms` }}
      className={cn(drawerRow, on(n.to, isAt(n.to)) && 'text-[var(--band-accent)]')}
    >
      <DrawerLabel>{n.title}</DrawerLabel>
      <DrawerArrow />
    </NavLink>
  ));
  // Telefonda (alt pencere) ekranlar üçlü karo ızgarası: ikon yuvarlak karede, altında kısa ad; etkin ekran mürekkep dolgu
  const drawerTiles = items.map((n) => {
    const here = on(n.to, isAt(n.to));
    return (
      <NavLink
        key={n.to}
        to={n.to}
        onClick={closeTools}
        aria-label={navAriaLabel(n, dil)}
        aria-current={here ? 'page' : undefined}
        className={cn(
          'flex min-h-[5.5rem] flex-col items-center justify-center gap-2 rounded-[1.125rem] px-1 text-center text-[13px] font-medium leading-4 transition-[background-color,transform] duration-150 active:scale-[0.97] motion-reduce:active:scale-100',
          here ? 'bg-[var(--menu-active-bg)] font-semibold text-[var(--menu-active-ink)]' : 'bg-[var(--admin-surface-2)] text-[var(--admin-text)] active:bg-press',
        )}
      >
        <span aria-hidden="true" className={cn('grid size-11 place-items-center rounded-[0.875rem]', here ? 'bg-[color-mix(in_oklab,var(--menu-active-ink)_16%,transparent)]' : 'bg-[var(--admin-panel)]')}>
          <n.icon className="size-[22px]" />
        </span>
        <span className="max-w-full truncate">{n.label}</span>
      </NavLink>
    );
  });
  const themeRow = (
    // Tema: üç seçenek (Cihaz bir dokunuşta kaybolmasın); bar ekranında bu cihazın bar tercihi
    <div className={cn(drawerRow, 'flex-wrap gap-y-2 hover:pl-0.5')} style={{ animationDelay: `${120 + items.length * 35}ms` }}>
      <DrawerLabel hint={onBar ? t('cekmece.cihazdaSaklanir') : undefined}>{onBar ? t('cekmece.barTema') : t('cekmece.tema')}</DrawerLabel>
      {/* Çekmece uygulamanın yüzeyinde (.lp-drawer): segment kartın içindeki gibi, ayrı renk ezmesi yok */}
      <span>
        {onBar ? (
          <Segmented<KdsTheme>
            label={t('cekmece.barTemaEtiket')}
            value={barDark ? 'koyu' : 'acik'}
            onChange={setBarTheme}
            options={[
              { value: 'acik', label: t('cekmece.temaAcik') },
              { value: 'koyu', label: t('cekmece.temaKoyu') },
            ]}
          />
        ) : (
          <Segmented<typeof theme>
            label={t('cekmece.tema')}
            value={theme}
            onChange={setTheme}
            options={[
              { value: 'acik', label: t('cekmece.temaAcik') },
              { value: 'koyu', label: t('cekmece.temaKoyu') },
              { value: 'sistem', label: t('cekmece.temaCihaz') },
            ]}
          />
        )}
      </span>
    </div>
  );

  const dilRow = (
    // Dil: Türkçe ya da İngilizce; kişinin hesabına yazılır (demoda cihaza), anında uygulanır; tema satırının kalıbında.
    // Ayar yetkisi olan kişi bu cihazın dilini de seçer: kendi dilini seçmemiş personel cihazda onu görür
    <>
      <div className={cn(drawerRow, 'flex-wrap gap-y-2 hover:pl-0.5')} style={{ animationDelay: `${155 + items.length * 35}ms` }}>
        <DrawerLabel hint={t(DEMO && !me.dil ? 'dil.ipucu' : 'dil.hesapIpucu')}>{t('dil.etiket')}</DrawerLabel>
        <span>
          <DilSecimi />
        </span>
      </div>
      {!DEMO && can('ayar.yonet') && (
        <div className={cn(drawerRow, 'flex-wrap gap-y-2 hover:pl-0.5')} style={{ animationDelay: `${190 + items.length * 35}ms` }}>
          <DrawerLabel hint={t('dil.cihazIpucu')}>{t('dil.cihaz')}</DrawerLabel>
          <span>
            <DilSecimi hedef="cihaz" />
          </span>
        </div>
      )}
    </>
  );

  return (
    // Kitin kabuğu: tablette ve bilgisayarda solda tam boy marka rayı (marka, ana ekranlar, durum, Araçlar), sağında
    // sekmeler varken üst çubuk, uyarı şeritleri ve ekranın sahnesi. Telefonda üst şerit ve alt sekme çubuğu. Yatay
    // telefonda çentik yanlarda: kök kapsayıcı yan güvenli alanı bırakır
    <div className="flex h-full flex-col bg-bg pl-[env(safe-area-inset-left)] pr-[env(safe-area-inset-right)]">
      {/* Telefon: üst şerit (adisyon, bar ve yönetimde yok: onların kendi şeridi var) */}
      {!fullBleed && (
        // Ana ekrandan açılan uygulamada çentik ve durum çubuğu payı
        // Telefonun üst şeridi (29 Kas 2026): solda marka karosu, yanında iki satır (ekranın adı; altında soluk durum: nokta
        // ve gün), sağda yuvarlak arama düğmesi ve kişinin yuvarlak avatarı (menüsünü açar). Altında ince çizgi yok: şerit
        // zeminle aynı yüzeyde, içerik hemen altında başlar
        <header className="flex min-h-16 items-center gap-2 bg-bg pb-2 pl-3 pr-2 pt-[max(0.5rem,env(safe-area-inset-top))] md:hidden">
          {/* Marka: siteye bağlı kasada işletmenin L'Af karosu, sitesiz kasada AsilPOS (MarkaKarosu); AsilPOS Uzaktan ürünün
              kendisi, orada AsilPOS logosu (29 Kas 2026) */}
          {REMOTE ? <AsilPosKaro size="md" title="AsilPOS" /> : <MarkaKarosu size="md" />}
          <div className="ml-1 min-w-0 flex-1">
            <p className="truncate font-headline text-[18px] font-bold leading-[1.375rem] tracking-[-0.025em]">{current?.title ?? (ekBaslik ? t(ekBaslik) : EXTRA_TITLES[location.pathname]) ?? ''}</p>
            <p className="mt-px flex min-w-0 items-center truncate text-xs leading-4 text-muted">{phoneStatus}</p>
          </div>
          {!REMOTE && <InternetBadge compact />}
          <AsistanDugmesi yer="telefon" className={cn(TOP_BTN, 'lp-top-pill size-11 rounded-full pointer-coarse:size-11')} />
          <IconButton label={t('kabuk.ara')} size="lg" onClick={() => setPalette(true)} className={cn(TOP_BTN, 'lp-top-pill size-11 rounded-full pointer-coarse:size-11')}>
            <Search className="size-5" />
          </IconButton>
          <button type="button" onClick={() => setMenuOpen(true)} aria-label={t('cekmece.menusu', { ad: kisiAdi })} className="grid size-11 shrink-0 place-items-center rounded-full">
            {avatar('lg')}
          </button>
        </header>
      )}
      <div className="flex min-h-0 flex-1 md:gap-[var(--shell-gap)] md:p-[var(--shell-gap)] md:pb-[max(var(--shell-gap),env(safe-area-inset-bottom))]">
        {/* Tablet ve bilgisayar: marka rayı (panonun menüsü). Ekranlar ikon ve kısa adla; dipte Araçlar ve Kilitle */}
        <nav aria-label={t('nav.ekranlar')} className="lp-rail">
          {/* Marka karosu rayın başında (her ekranda aynı yerde; ana ekrana götürür) */}
          <NavLink to="/" title={REMOTE ? 'AsilPOS Uzaktan' : boot.integrations.laffogatoUrl ? "L'Affogato · AsilPOS" : [boot.settings.businessName, 'AsilPOS'].filter(Boolean).join(' · ')} aria-label={t('nav.anaEkran')} className="lp-rail-brand">
            {REMOTE ? <AsilPosKaro size="md" /> : <MarkaKarosu size="md" />}
          </NavLink>
          <div className="lp-rail-list">
            {items.map((n) => (
              // Seçili görünüm data-on'da: menüde olmayan ekranın yeri de (adisyonun geldiği ekran, Eğitim cihazında Kasa)
              // etkin görünür; aria-current'ı NavLink yalnız adresin ekranına verir
              <NavLink key={n.to} to={n.to} title={n.title} aria-label={navAriaLabel(n, dil)} data-on={on(n.to, isAt(n.to)) || undefined} className="lp-rail-item">
                <span aria-hidden="true" className="lp-rail-icon">
                  <n.icon />
                </span>
                <span className="lp-rail-label">{n.label}</span>
              </NavLink>
            ))}
          </div>
          <div className="lp-rail-foot">
            {/*
             * Üst çubuk yokken durum rayın dibinde tek satırda: nokta ve saat (gün kapalıyken "Kapalı"; dokununca kasa),
             * genişte yanında arama (Ctrl K da açar). İnternet sorunu varsa rozeti üstünde. Ray kısa kalsın diye öğe değil satır
             */}
            {!hasTabs && (
              <>
                <span className="flex justify-center empty:hidden">
                  <InternetBadge compact />
                </span>
                {/* Durum ve arama alt alta: yan yana sığmıyor, saat "1…" diye kısalıyordu (22 Kas 2026). Arama düğmesi yalnız
                    geniş ve yüksek ekranda (fareyle; alçak ekranda ray listesi kesilmesin, Ctrl K yine açar); uzaktan
                    görünümde yok */}
                <div className="flex min-w-0 flex-col items-stretch">
                  {canKasa && !REMOTE ? (
                    <NavLink
                      to="/kasa"
                      title={kasaTitle}
                      aria-label={kasaAria}
                      className="lp-rail-item min-h-11 min-w-0 flex-1 flex-row gap-1.5 px-1"
                    >
                      {healthDot}
                      <span className="tabular min-w-0 truncate text-xs">{live === 'kopuk' ? t('kabuk.koptuKisa') : boot.day ? fmtTime(now) : t('kabuk.kapaliKisa')}</span>
                    </NavLink>
                  ) : (
                    <span role="status" title={liveLabel} className="lp-rail-item min-h-11 min-w-0 flex-1 cursor-default flex-row gap-1.5 px-1">
                      {healthDot}
                      <span className="tabular min-w-0 truncate text-xs">{REMOTE ? t('uzaktan.kisa') : live === 'kopuk' ? t('kabuk.koptuKisa') : fmtTime(now)}</span>
                      <span className="sr-only">, {liveLabel}</span>
                    </span>
                  )}
                  {!REMOTE && (
                    <button type="button" onClick={() => setPalette(true)} title={`${t('kabuk.ara')} (Ctrl K)`} aria-label={t('kabuk.ara')} className="lp-rail-item hidden h-9 min-h-0 w-full shrink-0 p-0 [@media(min-width:64rem)_and_(min-height:860px)_and_(pointer:fine)]:flex">
                      <Search aria-hidden="true" className="size-[18px]" />
                    </button>
                  )}
                </div>
              </>
            )}
            {/*
             * Yenile: kasa programının penceresinde tarayıcının yenile düğmesi yok (sahibin isteği, 28 Kas 2026). Sayfa
             * yeniden yüklenir; gönderilmemiş kalemler cihazda durur (src/lib/cart.ts), kaydedilmemiş ayar varsa tarayıcı sorar
             */}
            {/* Kasa içi asistan (ayar açıkken; KasaAsistani.tsx) */}
            <AsistanDugmesi yer="ray" />
            <button type="button" onClick={reload} title={t('ray.yenileIpucu')} aria-label={t('cekmece.yenile')} className="lp-rail-item">
              <span aria-hidden="true" className="lp-rail-icon">
                <RotateCw />
              </span>
              <span className="lp-rail-label">{t('ray.yenile')}</span>
            </button>
            {/* Üst çubuk yokken kimin oturumda olduğu burada: kişinin avatarı ve adı (menüsünü açar); varken Araçlar */}
            {hasTabs ? (
              <button type="button" onClick={() => setMenuOpen(true)} aria-expanded={toolsOpen} title={t('ray.araclarIpucu')} className="lp-rail-item">
                <span aria-hidden="true" className="lp-rail-icon">
                  <SlidersHorizontal />
                </span>
                <span className="lp-rail-label">{t('ray.araclar')}</span>
              </button>
            ) : (
              <button type="button" onClick={() => setMenuOpen(true)} aria-expanded={toolsOpen} aria-label={`${t('cekmece.menusu', { ad: kisiAdi })} · ${t('ray.araclar')}`} title={`${kisiAdi} · ${roleLabel} · ${t('ray.araclar')}`} className="lp-rail-item">
                <span className="lp-rail-icon lp-rail-avatar">{avatar('xs', true)}</span>
                <span aria-hidden="true" className="lp-rail-label max-w-full truncate">
                  {kisiAdi.split(' ')[0]}
                </span>
              </button>
            )}
            {!REMOTE && (
              <button type="button" onClick={lock} title={DEMO ? t('cekmece.kilitleIpucuDemo') : t('cekmece.kilitleIpucu')} className="lp-rail-item">
                <span aria-hidden="true" className="lp-rail-icon">
                  <LogOut />
                </span>
                <span className="lp-rail-label">{t('ray.kilitle')}</span>
              </button>
            )}
            {remoteSignOut && (
              <button type="button" onClick={lock} title={t('cekmece.cikisIpucu')} className="lp-rail-item">
                <span aria-hidden="true" className="lp-rail-icon">
                  <LogOut />
                </span>
                <span className="lp-rail-label">{t('ray.cikis')}</span>
              </button>
            )}
          </div>
        </nav>
        {/*
         * Rayın sağındaki sütun: üst çubuk, uyarı şeritleri ve ekran. Çubuk ve şeritler (platform siparişi, site zili,
         * deneme, lisans) yalnız bu sütunda açılıp kapanır: sol ray hiçbir ekranda ve hiçbir uyarıda yerinden oynamaz
         */}
        {/* Telefonda üst şerit yokken (adisyon, bar, yönetim) uyarı şeritleri üstten pay alır: kenara ve çentiğe yapışmaz */}
        <div className={cn('flex min-h-0 min-w-0 flex-1 flex-col md:gap-[var(--shell-gap)]', fullBleed && 'max-md:[--strip-top:max(0.5rem,env(safe-area-inset-top))]')}>
              {/*
               * Tablet ve bilgisayar: üst çubuk, rayın sağındaki sütunda (sahibin örneği, 26 Kas 2026): kendi yüzeyi yok,
               * zeminde; ortada ekranın sekmeleri ayrı beyaz haplar (sayfa sahnesi buraya taşır, TopTabsSlot), sağda durum
               * hapı (saat ve Z), arama ve kişi karosu (zeminde 44 px beyaz kareler). Ray, çubuk ve içerik --shell-gap
               * (12 px) aralıklı. Çubuk rayın üstünü kaplamaz: açılıp kapanınca ray kaymaz
               */}
          <header className={cn('relative z-30 hidden h-11 shrink-0 items-center gap-3 lg:gap-4', hasTabs && 'md:flex')}>
            <div ref={setTabsSlot} className="lp-topnav flex min-w-0 flex-1 items-center justify-center" />
            <div className="flex shrink-0 items-center gap-1.5">
              {/* İnternet yokken bekleyen kayıtlar ve dönünce "Bekleyenler gönderildi" (her şey yolundayken boş) */}
              <span className="hidden xl:inline-flex">
                <InternetBadge />
              </span>
              <span className="inline-flex xl:hidden">
                <InternetBadge compact />
              </span>
              {healthPill}
              {/*
               * Arama (29 Kas 2026, sahibin isteği: "en sağ arama, profil, saat kısmını daha estetik yap"): geniş ekranda
               * alan gibi görünen hap ("Ara" ve fareyle kullanılan ekranda kısayol çipi), darda aynı hapın kare ikonu
               */}
              <button
                type="button"
                onClick={() => setPalette(true)}
                aria-label={t('kabuk.ara')}
                title={`${t('kabuk.ara')} (Ctrl K)`}
                className={cn(TOP_BTN, 'lp-top-pill inline-flex h-11 min-w-11 shrink-0 items-center justify-center gap-2 transition-colors duration-150 xl:min-w-36 xl:justify-start xl:pl-3.5 xl:pr-2')}
              >
                <Search aria-hidden="true" className="size-[18px] text-ink-2" />
                <span aria-hidden="true" className="hidden flex-1 text-left text-[13px] font-medium text-muted xl:inline">
                  {t('kabuk.araKisa')}
                </span>
                <kbd aria-hidden="true" className="hidden h-6 items-center rounded-md border border-line bg-surface px-1.5 font-sans text-[11px] font-medium text-muted xl:pointer-fine:inline-flex">
                  Ctrl K
                </kbd>
              </button>
              {/*
               * Kişinin düğmesi: yuvarlak avatar, geniş ekranda yanında adı ve rolü, sonda aşağı ok; kişinin menüsünü
               * (Araçlar çekmecesi) açar. Darda yalnız avatar (adı ve rolü ipucunda)
               */}
              <button
                type="button"
                onClick={() => setMenuOpen(true)}
                aria-expanded={toolsOpen}
                aria-label={`${t('cekmece.menusu', { ad: kisiAdi })} · ${t('ray.araclar')}`}
                title={`${kisiAdi} · ${roleLabel}`}
                className={cn(TOP_BTN, 'lp-top-pill inline-flex h-11 min-w-11 shrink-0 items-center justify-center gap-2.5 rounded-full p-1 transition-colors duration-150 xl:justify-start xl:rounded-[var(--r-segment)] xl:pr-2.5')}
              >
                {avatar('md')}
                <span aria-hidden="true" className="hidden min-w-0 text-left leading-tight xl:block">
                  <span className="block max-w-32 truncate text-[13px] font-semibold text-ink">{kisiAdi}</span>
                  {roleLabel !== kisiAdi && <span className="block text-[11px] text-muted">{roleLabel}</span>}
                </span>
                <ChevronDown aria-hidden="true" className="hidden size-4 text-muted xl:block" />
              </button>
            </div>
          </header>
          {/* Cihazda alınan ama adisyona yazılamayan ödeme: yetkili kapatana kadar her ekranda, en üstte */}
          {!REMOTE && <ParaUyarisiSeridi />}
          {!REMOTE && <PlatformInbox />}
          {!REMOTE && <KasaAsistaniKoku />}
          {/* Diğer sistemlerin uyarıları: online sipariş zili ve karaoke (laffogato, lafmobil); ilk dokunuş sesi açar */}
          {!REMOTE && <SiteInbox />}
          {/* İnternet yokken ve site ya da paket platformu bağlıyken: "online ve paket siparişleri gelmiyor, satış sürüyor" */}
          {!REMOTE && <InternetStrip />}
          {/*
           * Deneme modu (yeni kurulum; patron Yönetim › Ayarlar ve yedek'ten bitirir): her ekranda sakin, ince bir şerit;
           * eylemi nötr ikincil düğme (yumuşak turuncu düğme bilgi şeridinin camgöbeği zemininde renk çatışırdı).
           * Gecede renkli zemin siyah sahnede parlar: şerit nötr yüzeyde, bilgi rengi yalnız küçük noktada.
           * Tarayıcı demosunda yok (demo şeridi zaten var)
           */}
          {!DEMO && boot.integrations.deneme && (
            <div
              role="note"
              className="flex shrink-0 flex-wrap items-center justify-center gap-x-3 gap-y-1 border-b border-[var(--admin-info-line)] bg-[var(--admin-info-soft)] px-4 py-1.5 text-center text-[13px] font-medium leading-5 text-ink md:rounded-xl md:border dark:border-[var(--admin-border)] dark:bg-surface dark:text-ink-2"
            >
              <span className="inline-flex items-center gap-2">
                <span aria-hidden="true" className="hidden size-1.5 shrink-0 rounded-full bg-[var(--admin-info)] dark:inline-block" />
                {t('kabuk.deneme')}
              </span>
              {/* Çıkış patronun: yedek alınır, deneme kayıtları silinir, PIN'le onaylanır (Ayarlar ve yedek'teki kartla aynı pencere).
                  Uzaktan'da o pencere yok: düğme, denemeyi oradan bitirebilen sahibi Uzaktan yönetim › Kasa'daki karta götürür */}
              {REMOTE
                ? denemeUzaktan && (
                    <Button size="sm" variant="secondary" onClick={() => void confirmLeave().then((ok) => ok && navigate(DENEME_BITIR_YOLU))}>
                      {t('denemeUzak.bitir')}
                    </Button>
                  )
                : me.role === 'patron' && (
                    <Button size="sm" variant="secondary" onClick={() => setFinishing(true)}>
                      {t('kabuk.denemeyiBitir')}
                    </Button>
                  )}
            </div>
          )}
          {/* Deneme kapanmış ama geçiş yarım (eski sürümde PIN değişince): yalnız patrona, aynı pencereyle tamamlanır */}
          {!DEMO && !REMOTE && !boot.integrations.deneme && boot.integrations.goLivePending && me.role === 'patron' && (
            <div
              role="note"
              className="flex shrink-0 flex-wrap items-center justify-center gap-x-3 gap-y-1 border-b border-[var(--admin-info-line)] bg-[var(--admin-info-soft)] px-4 py-1.5 text-center text-[13px] font-medium leading-5 text-ink md:rounded-xl md:border"
            >
              <span>{t('kabuk.gecisYarim')}</span>
              <Button size="sm" variant="secondary" onClick={() => setFinishing(true)}>
                {t('kabuk.gecisiTamamla')}
              </Button>
            </div>
          )}
          {/*
           * Yeni kasada ladmin doğrulaması internet yokken sonraya bırakıldı (docs/03-ENTEGRASYON.md §4d): yalnız patrona,
           * yalnız o durumda. "Bağla" giriş ve şube penceresini açar; bağlanınca şerit kalkar. Canlı kasada (Marina) alan yok
           */}
          {!DEMO && !REMOTE && !boot.integrations.deneme && boot.integrations.acilisBekliyor && me.role === 'patron' && (
            <div
              role="note"
              className="flex shrink-0 flex-wrap items-center justify-center gap-x-3 gap-y-1 border-b border-[var(--admin-warning-line)] bg-[var(--admin-warning-soft)] px-4 py-1.5 text-center text-[13px] font-medium leading-5 text-ink md:rounded-xl md:border dark:border-[var(--admin-border)] dark:bg-surface dark:text-ink-2"
            >
              <span className="inline-flex items-center gap-2">
                <span aria-hidden="true" className="hidden size-1.5 shrink-0 rounded-full bg-[var(--admin-warning)] dark:inline-block" />
                {t('kabuk.dogrulamaBekliyor')}
              </span>
              <Button size="sm" variant="secondary" onClick={() => setBinding(true)}>
                {t('kabuk.bagla')}
              </Button>
            </div>
          )}
          {binding && (
            <Suspense fallback={null}>
              <AcilisBagla onClose={closeBinding} />
            </Suspense>
          )}
          {finishing && (
            <Suspense fallback={null}>
              <DenemeFinish onClose={closeFinish} />
            </Suspense>
          )}
          <AgAdresiSeridi />
          <LicenseStrip />
          {/* Uzakta iki ve daha çok şube: şube şeridi her ekranın üstünde, her boyda (telefonda da; tek şubede yok) */}
          {REMOTE && <RemoteShopBar />}
          {notice && <div className="shrink-0">{notice}</div>}
          {/* Alt sekme çubuğu yokken (tek ekranlı rol: kuryenin Siparişler'i) ev çubuğu payını ana alan bırakır */}
          <main
            className={cn(
              'min-h-0 min-w-0 flex-1 overflow-hidden',
              // Ev çubuğu payını dok yoksa ana alan bırakır; kapanış kartı varken kartın kendisi bırakır (iki kez değil)
              !showTabs && 'max-md:pb-[env(safe-area-inset-bottom)] max-md:[html:has([data-closing-reminder])_&]:pb-0',
            )}
          >
            <TopTabsClaim.Provider value={claimTopTabs}>
              <TopTabsSlot.Provider value={tabsSlot}>
                <div className="h-full">{tumuGate ?? children}</div>
              </TopTabsSlot.Provider>
            </TopTabsClaim.Provider>
          </main>
          {/* Kapanış saatine 30 dk kala "Gün sonu al" (Ayarlar › Gün sonu ve Z; uzaktan görünümde yok): akışta, ana alanın
              altında; ekranın üstüne binmez, telefonda dokun üstünde, geniş ekranda sağ alt köşede */}
          {!REMOTE && <ClosingReminder dock={showTabs} />}
        </div>
      </div>
      {/*
       * Telefon: alt menü, zeminin üstünde yüzen yuvarlak dok (kenarlarda zemin görünür); ev çubuğu payı dokun altında.
       * Akışın içinde durur: içeriğin üstüne binmez, son kart dokun arkasında kalmaz
       */}
      {showTabs && (
        <nav
          aria-label={t('nav.ekranlar')}
          className="mx-2.5 mb-[max(0.5rem,env(safe-area-inset-bottom))] mt-1.5 flex shrink-0 gap-0.5 rounded-[1.5rem] border border-line bg-surface p-1 shadow-[0_12px_32px_-16px_rgb(13_16_18/0.4)] md:hidden dark:shadow-none"
        >
          {tabs.map((n) => (
            <NavLink key={n.to} to={n.to} aria-label={navAriaLabel(n, dil)} className={({ isActive }) => tab(on(n.to, isActive))}>
              {({ isActive }) => (
                <>
                  <span className={tabPill(on(n.to, isActive))}>
                    <n.icon className={cn('size-[22px]', on(n.to, isActive) && 'stroke-[2.25]')} />
                  </span>
                  <span className="max-w-full truncate px-1">{n.label}</span>
                </>
              )}
            </NavLink>
          ))}
          {more.length > 0 && (
            <button type="button" onClick={() => setMoreOpen(true)} aria-current={moreHere ? 'page' : undefined} className={tab(moreActive)}>
              <span className={tabPill(moreActive)}>
                <MoreHorizontal className={cn('size-[22px]', moreActive && 'stroke-[2.25]')} />
              </span>
              {t('nav.daha')}
            </button>
          )}
          {meTab && (
            <button type="button" onClick={() => setMenuOpen(true)} aria-label={t('cekmece.menusu', { ad: kisiAdi })} className={tab(false)}>
              <span className={tabPill(false)}>{avatar('xs')}</span>
              <span className="max-w-full truncate px-1">{kisiAdi}</span>
            </button>
          )}
        </nav>
      )}

      {/* Kasada yeni sürüm teklifi: Şimdi güncelle / Gün sonunda güncelle (uzaktan görünümde ve demoda yok) */}
      {!REMOTE && !DEMO && <UpdateOffer />}
      <ToolsDrawer
        open={toolsOpen}
        onClose={closeTools}
        subtitle={
          <span className="flex items-center gap-2.5">
            {avatar('sm')}
            <span className="truncate">
              {kisiAdi}
              {menuSubtitle && <span className="text-[var(--band-muted)]"> · {menuSubtitle}</span>}
            </span>
          </span>
        }
        // Siteye bağlı kafede bugünkü marka; öbür kasalarda işletmenin adı, adı yoksa yalnız AsilPOS
        foot={`${boot.integrations.laffogatoUrl ? 'L’Affogato · ' : boot.settings.businessName ? `${boot.settings.businessName} · ` : ''}AsilPOS · ${boot.day ? t('cekmece.gunAcik', { no: boot.day.zNo }) : t('cekmece.gunKapali')} · ${fmtTime(now)}`}
      >
        <DrawerGroup label={t('nav.ekranlar')} className="max-md:hidden">
          {drawerRows}
        </DrawerGroup>
        <section aria-label={t('nav.ekranlar')} className="mt-4 md:hidden">
          <h2 className="mb-2 font-sans text-xs font-medium tracking-normal text-[var(--band-muted)]">{t('nav.ekranlar')}</h2>
          <div className="grid grid-cols-3 gap-2">{drawerTiles}</div>
        </section>
        <DrawerGroup label={t('cekmece.cihazOturum')}>
          {REMOTE && (
            // Uzaktan görünüm salt okunur; kasanın kendisi tarayıcı demosunda denenir (ayrı adres, ayrı veri)
            <a href="/demo/" className={drawerRow}>
              <DrawerLabel hint={t('cekmece.kasaDeneIpucu')}>{t('cekmece.kasaDene')}</DrawerLabel>
              <DrawerArrow />
            </a>
          )}
          {/* Kilit ve çıkış tek satır: ikisi de oturumu kapatıp giriş ekranına döner */}
          {!REMOTE && (
            <button type="button" onClick={lock} className={drawerRow}>
              <DrawerLabel hint={DEMO ? t('cekmece.kilitleIpucuDemo') : t('cekmece.kilitleIpucu')}>{t('cekmece.kilitle')}</DrawerLabel>
              <Lock aria-hidden="true" className="size-5 shrink-0 text-[var(--band-muted)]" />
            </button>
          )}
          {remoteSignOut && (
            <button type="button" onClick={lock} className={drawerRow}>
              <DrawerLabel hint={t('cekmece.cikisIpucu')}>{t('cekmece.cikis')}</DrawerLabel>
              <LogOut aria-hidden="true" className="size-5 shrink-0 text-[var(--band-muted)]" />
            </button>
          )}
          {/* Telefonda ray yok: yenile burada */}
          <button type="button" onClick={reload} className={drawerRow}>
            <DrawerLabel hint={t('cekmece.yenileIpucu')}>{t('cekmece.yenile')}</DrawerLabel>
            <RotateCw aria-hidden="true" className="size-5 shrink-0 text-[var(--band-muted)]" />
          </button>
          {themeRow}
          {!REMOTE && dilRow}
          {typeof document !== 'undefined' && document.fullscreenEnabled && (
            <button type="button" onClick={toggleFull} className={drawerRow}>
              <DrawerLabel hint={full ? t('cekmece.tamEkrandanCikIpucu') : t('cekmece.tamEkranIpucu')}>{full ? t('cekmece.tamEkrandanCik') : t('cekmece.tamEkran')}</DrawerLabel>
              {full ? <Shrink aria-hidden="true" className="size-5 shrink-0 text-[var(--band-muted)]" /> : <Expand aria-hidden="true" className="size-5 shrink-0 text-[var(--band-muted)]" />}
            </button>
          )}
          {/* Tablet ve telefonda ana ekrana ekleme (src/lib/pwa.ts); kasa bilgisayarında AsilPOS zaten kurulu program */}
          {installOffer && !DEMO && (
            <button type="button" onClick={addToHome} className={drawerRow}>
              <DrawerLabel hint={installOffer.way ? t(`cekmece.kur.${installOffer.way}` as const) : installOffer.hint}>{t('cekmece.anaEkranaEkle')}</DrawerLabel>
              <SquarePlus aria-hidden="true" className="size-5 shrink-0 text-[var(--band-muted)]" />
            </button>
          )}
        </DrawerGroup>
        {!REMOTE && <AlertSoundGroup {...alertPerms(can)} site={!!boot.integrations.laffogatoUrl} delay={160 + items.length * 35} />}
        {/* Yardım en sonda: sık sorulan sorular, kişinin yetkisine göre (src/lib/faq.ts); uzaktan görünümde yok */}
        {!REMOTE && (
          <DrawerGroup label={t('cekmece.yardim')}>
            <NavLink to="/yardim" onClick={closeTools} aria-current={isAt('/yardim') ? 'page' : undefined} className={cn(drawerRow, isAt('/yardim') && 'text-[var(--band-accent)]')}>
              <DrawerLabel hint={t('cekmece.sssIpucu')}>{t('cekmece.sss')}</DrawerLabel>
              <DrawerArrow />
            </NavLink>
          </DrawerGroup>
        )}
      </ToolsDrawer>
      <CommandPalette />
    </div>
  );
}
