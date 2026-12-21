import { useProfil } from '@/lib/profilKapisi';
import { useQuery } from '@tanstack/react-query';
import { ArrowLeftRight, ChevronLeft, Rows4, Search, WifiOff } from 'lucide-react';
import { Fragment, type ReactNode, useEffect } from 'react';
import { Link, NavLink, useLocation } from 'react-router';
import { satistaGorunur } from '@shared/urun-kaynagi';
import { InternetBadge } from '@/components/InternetBadge';
import { AsilPosKaro } from '@/components/AsilPosLogo';
import { MarkaKarosu } from '@/components/MarkaKarosu';
import { Avatar, RAIL_FADE, useRail } from '@/components/ui/misc';
import { TOP_BTN } from '@/components/ui/Button';
import { Stage } from '@/components/ui/Stage';
import { get } from '@/lib/api';
import { useAuth, useCan } from '@/lib/auth';
import { useBoot } from '@/lib/boot';
import { type Ceviri, useT } from '@/lib/dil';
import { cn } from '@/lib/cn';
import { useLive } from '@/lib/live';
import { REMOTE, REMOTE_PATHS } from '@/lib/remote';
import { useHomePath } from '@/lib/serviceMode';
import { useShell } from '@/lib/shell';
import { ADMIN_GROUPS, type AdminSection, visibleSections } from './sections';
import { Badge, ROW_ICON } from './ui';

interface SyncStatus {
  /** `failing`: denenip gidemeyen günler (kuyruğa yeni giren gün sayaca girmez) */
  lafmaliyet: { configured: boolean; failing: number; lastError: string | null };
  menu: { state: { lastError?: string | null } | null };
  online: { soldOutPush: { pending: number; rejected: number } };
}

/** İş bekleyen yerlerin sayacı (Innex §3 fikir 1): tükenen ürün, gönderilemeyen gün */
function useCounts(): Partial<Record<AdminSection['key'], number>> {
  const boot = useBoot();
  const can = useCan();
  const sync = useQuery({ queryKey: ['sync', 'status'], queryFn: () => get<SyncStatus>('/sync/status'), staleTime: 60_000, enabled: !REMOTE && (can('senkron.yonet') || can('ayar.yonet')) });
  const soldOut = boot.products.filter((p) => !p.active && satistaGorunur(p)).length;
  const failing = sync.data ? sync.data.lafmaliyet.failing + sync.data.online.soldOutPush.pending + sync.data.online.soldOutPush.rejected + (sync.data.menu.state?.lastError ? 1 : 0) : 0;
  return { menu: soldOut || undefined, entegrasyon: failing || undefined };
}

/**
 * Sayacın ne saydığı, bölümün kendi sözüyle (dar menünün adı, sayacın ipucu): Ürünler'de tükenen ürün (Tükendi
 * sekmesinin sayısı), Site ve lafmaliyet'te gidemeyen gün ve Satışta bilgisi, menü hatası. Çıplak "N bekleyen" onay ya
 * da eşitleme bekleyen ürün gibi okunuyordu
 */
const COUNT_TEXT: Partial<Record<AdminSection['key'], (t: Ceviri, n: number) => string>> = {
  menu: (t, n) => t('yonetim.sayac.menu', { sayi: n }),
  entegrasyon: (t, n) => t('yonetim.sayac.entegrasyon', { sayi: n }),
};
const countText = (t: Ceviri, key: AdminSection['key'], n: number) => COUNT_TEXT[key]?.(t, n) ?? String(n);

/**
 * Yönetim paneli kabuğu (AsilPOS Sahne): tablet ve bilgisayarda kasanın üst çubuğunun altında gri sahne. Geniş ekranda
 * (lg) sol sütunda shadcn'in Sidebar'ı gibi sade yan menü (grup başlıkları, ikonlu bölümler, seçili satır beyaz;
 * dipte kasaya dönüş ve sıkı görünüm), sağda beyaz yaprakta sayfanın başlığı, eylemleri ve içeriği. Tablette menü yatay
 * kayan hap şeridi. Telefonda kendi üst şeridi (geri, ad, arama, bağlantı, kişi) ve kasanın alt sekme çubuğu; bölüm
 * listesi /yonetim'de.
 */
export function AdminShell({ title, children }: { title: string; children: ReactNode }) {
  const can = useCan();
  const me = useAuth((s) => s.me)!;
  const live = useLive((s) => s.status);
  const { compact, toggleCompact, setPalette, setUserMenu } = useShell();
  const location = useLocation();
  const counts = useCounts();
  const home = useHomePath();
  const boot = useBoot();
  const t = useT();
  // Uzaktan görünümde yalnız uzakta açılan bölümler (Raporlar); kasada site bağı yoksa bölüm adları site sözü geçmeden
  const profil = useProfil();
  const sections = visibleSections(can, REMOTE || !!boot.integrations.laffogatoUrl, !!boot.integrations.lafmaliyetPush, profil).filter((s) => !REMOTE || REMOTE_PATHS.includes(s.to));
  const atIndex = location.pathname === '/yonetim' || location.pathname === '/yonetim/';
  const strip = useRail<HTMLDivElement>(location.pathname);

  useEffect(() => {
    const root = document.documentElement;
    root.dataset.area = 'admin';
    return () => {
      delete root.dataset.area;
    };
  }, []);
  useEffect(() => {
    const root = document.documentElement;
    if (compact) root.dataset.density = 'compact';
    else delete root.dataset.density;
  }, [compact]);

  const current = sections.find((s) => location.pathname.startsWith(s.to));
  const groups = ADMIN_GROUPS.filter((g) => sections.some((s) => s.group === g.key));
  const back = !atIndex && (location.pathname.startsWith('/yonetim') || sections.length > 1);

  /** Bölümün sayacı: rakam gözle okunur, ne saydığı adın parçası olarak ekran okuyucuya ("Ürünler 3" değil) */
  const counted = (key: AdminSection['key']) => {
    const count = counts[key];
    return count ? { count, text: countText(t, key, count) } : null;
  };
  const sectionLink = (sec: AdminSection, icon: boolean) => {
    const c = counted(sec.key);
    return (
      <NavLink key={sec.key} to={sec.to} className="lp-menu-item">
        {icon && <sec.icon aria-hidden="true" />}
        <span className="min-w-0 flex-1 truncate" data-text={sec.label}>
          {sec.label}
          {c && <span className="sr-only">, {c.text}</span>}
        </span>
        {c && (
          <span aria-hidden="true" title={c.text} className="n">
            {c.count}
          </span>
        )}
      </NavLink>
    );
  };

  // Geniş ekran (shadcn'in Sidebar'ı gibi sade): grup başlığı küçük ve soluk, altında bölümler ikonlarıyla; seçili satır
  // beyaz yüzeyde. Bütün bölümler bir bakışta, açılıp kapanan grup yok
  const columnMenu = (
    <nav aria-label={t('nav.yonetim.ad')} className="max-lg:hidden">
      <div className="lp-menu lp-menu-col">
        {groups.map((g) => (
          <Fragment key={g.key}>
            <span className="lp-menu-label">{g.label}</span>
            {sections.filter((x) => x.group === g.key).map((x) => sectionLink(x, true))}
          </Fragment>
        ))}
      </div>
    </nav>
  );
  // Tablet: bütün bölümler yatay kayan şeritte (seçili olan görünür kalır). Her bölüm zeminde kendi beyaz hapı (Keel
  // sekmesi; üst çubuğun sekmeleriyle aynı), seçili mürekkep; kenarı alttaki kartlarla aynı hizada
  const stripMenu = (
    <nav aria-label={t('nav.yonetim.ad')} className="mx-1 max-md:hidden lg:hidden">
      <div ref={strip} className={cn('lp-menu', RAIL_FADE)}>
        {sections.map((x) => sectionLink(x, false))}
      </div>
    </nav>
  );
  // Sütunun dibi (shadcn'in SidebarFooter'ı): kasaya dönüş ve sıkı görünüm
  const tools = (
    // Alt menü kartının dibi (geniş ekran); tablette kasaya dönüş kabuğun rayında. Bağlantı menü satırıyla aynı hizada
    // (ikon ve yazı satırların ikon ve yazısının altında); yazı 13 px ve tek satır: 240 px kartta Sıkı görünüm düğmesinin
    // yanında iki satıra kırılmaz
    <div className="flex w-full items-center gap-0.5 border-t border-[var(--admin-border)] pt-2 max-lg:hidden">
      <Link to={home} className={cn(ROW_ICON, 'min-w-0 flex-1 justify-start gap-2.5 px-2.5 text-[13px] font-medium text-[var(--admin-text-soft)] hover:bg-hover pointer-fine:min-h-9')}>
        <ArrowLeftRight className="size-4 shrink-0" aria-hidden="true" />
        <span className="truncate">{REMOTE ? t('yonetim.patronaDon') : t('yonetim.kasayaDon')}</span>
      </Link>
      {/* Aç-kapa düğmesi: adı sabit, durumu aria-pressed ve gri zemin söyler; yalnız fareyle etkili */}
      <button
        type="button"
        onClick={toggleCompact}
        aria-pressed={compact}
        aria-label={t('yonetim.sikiGorunum')}
        title={compact ? t('yonetim.sikiGorunumAcik') : t('yonetim.sikiGorunum')}
        className={cn(ROW_ICON, 'hidden hover:bg-hover pointer-fine:inline-flex pointer-fine:min-h-9 pointer-fine:min-w-9', compact && 'bg-[var(--menu-active-bg)] text-[var(--menu-active-ink)] hover:bg-[var(--menu-active-bg)]')}
      >
        <Rows4 className="size-4" aria-hidden="true" />
      </button>
    </div>
  );

  return (
    <div className="flex h-full min-h-0 flex-col text-[var(--admin-text)]">
      {/* Telefonda (ana ekrandan açılınca) çentik ve saat başlığın üstünde kalır */}
      <header className="flex min-h-16 shrink-0 items-center gap-2 bg-[var(--admin-bg)] pl-3 pr-2 pt-[env(safe-area-inset-top)] md:hidden">
        {back ? (
          <Link to="/yonetim" aria-label={t('yonetim.liste')} className={cn(TOP_BTN, 'lp-top-pill -ml-1 grid size-11 shrink-0 place-items-center rounded-full')}>
            <ChevronLeft className="size-5" />
          </Link>
        ) : REMOTE ? (
          // AsilPOS Uzaktan ürünün kendisi: AsilPOS logosu; siteye bağlı kasada işletmenin L'Af karosu, sitesiz kasada AsilPOS
          <AsilPosKaro size="md" title="AsilPOS" />
        ) : (
          <MarkaKarosu size="md" />
        )}
        <p className={cn('min-w-0 flex-1 truncate font-headline text-[18px] font-bold tracking-[-0.025em]', !back && 'pl-1')}>{current?.label ?? title}</p>
        <button type="button" onClick={() => setPalette(true)} className={cn(TOP_BTN, 'lp-top-pill grid size-11 shrink-0 place-items-center rounded-full')} aria-label={t('kabuk.ara')}>
          <Search className="size-5 shrink-0" aria-hidden="true" />
        </button>
        {/* İnternet yokken bekleyen kayıtlar (kabuğun telefon şeridindeki rozet; her şey yolundayken boş) */}
        <InternetBadge compact />
        {/* Canlı bağlantı: sağlıklıyken yalnız ekran okuyucuya; kopunca yazıyla söylenir (renk tek başına durum taşımaz) */}
        <span role="status" aria-live="polite" className="inline-flex shrink-0">
          {live === 'kopuk' ? (
            <Badge tone="danger" title={t('yonetim.kopukIpucu')}>
              <WifiOff aria-hidden="true" className="size-3" />
              {t('yonetim.kopuk')}
            </Badge>
          ) : (
            <span className="sr-only">{live === 'canli' ? t('kabuk.canli') : t('kabuk.baglaniyor')}</span>
          )}
        </span>
        {/* Kişi: yuvarlak avatar (kabuğun telefon şeridiyle aynı) */}
        <button type="button" onClick={() => setUserMenu(true)} aria-label={t('cekmece.menusu', { ad: me.name })} className="grid size-11 shrink-0 place-items-center rounded-full">
          <Avatar name={me.name} color={me.color} className="size-11 text-[13px]" />
        </button>
      </header>
      <Stage
        // shadcn düzeni: sol sütun yalnız gezinme (menü ve dipte kasaya dönüş); sayfanın başlığı, açıklaması ve eylemleri
        // yaprağın başında. Telefonda başlığı kabuğun kendi şeridi yazar (PageHeader'ın h1'i ekran okuyucuda)
        headerInLeaf
        className="min-h-0 flex-1"
        menu={
          <>
            {columnMenu}
            {stripMenu}
          </>
        }
        actions={tools}
        // Pano: kartlar zeminde yüzer; başlık ve eylemler zeminin üstünde (panonun "Welcome back" satırı)
        float
        leafClassName="scroll-thin @container"
      >
        {/* Yatayda kırpılır (kaydırma kabı olmadan, yapışkan şeritler çalışır): telefonda kenara uzanan sekme rayı ve
            kaydedilmemiş değişiklik şeridi (-mx-4) bu kabın 4 px payını aşar; kırpılmasa yaprak 12 px yana kayardı */}
        <div className="overflow-x-clip px-1 pb-10 pt-3 sm:px-2 lg:px-3 lg:pt-2">{children}</div>
      </Stage>
    </div>
  );
}
