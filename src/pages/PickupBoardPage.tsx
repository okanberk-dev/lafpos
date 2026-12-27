import { PROFIL_KAPALI } from '@shared/profil-ekranlari';
import { useQuery } from '@tanstack/react-query';
import { Volume2, VolumeX } from 'lucide-react';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { cevir, type Dil, type DilAnahtari, dilEtiketi, gecerliDil, VARSAYILAN_DIL } from '@shared/dil';
import { LOGO_ZEMINLERI } from '@shared/isletme-logosu';
import { PLATFORM_LABEL } from '@shared/platforms';
import { fmtTime } from '@shared/time';
import type { PickupBoardDTO, PickupEntryDTO } from '@shared/types';
import { LafTile } from '@/components/LafMark';
import { IconButton } from '@/components/ui/Button';
import { Skeleton } from '@/components/ui/misc';
import { AsilPosImza } from '@/components/AsilPosImza';
import { AsilPosKaro } from '@/components/AsilPosLogo';
import { YuklenenLogo } from '@/components/display/YuklenenLogo';
import { ApiError, get, hataCevirisi } from '@/lib/api';
import { cn } from '@/lib/cn';
import { sayfaDiliniGeriVer } from '@/lib/dil';
import { useTick } from '@/lib/hooks';
import { useIsletmeLogosu } from '@/lib/isletmeLogosu';
import { sitesizSayfa } from '@/lib/kimlik';
import { useBusinessName } from '@/lib/publicInfo';
import { beep, unlockAudio } from '@/lib/sound';
import { useTheme } from '@/lib/theme';
import { useWakeLock } from '@/lib/wakelock';

/** Yeni hazır olan bu kadar süre vurgulu kalır */
const FRESH_MS = 45_000;

/**
 * Çağrı ekranı (televizyon ya da müşteriye dönük tablet): tezgâh ve gel-al siparişlerinin numarası, online
 * siparişte yalnız ad, paket platformunun gel-al siparişinde platformun kısa kodu. Bar "Hazır"a basınca numara sağa
 * geçer, ses çalar; 10 dakika sonra ya da teslim edilince düşer. Kasa menüsü olmadan tam ekran açılır, personel girişi istemez (Bar ekranındaki "Çağrı ekranı" düğmesi yeni pencerede açar).
 */
export default function PickupBoardPage() {
  const businessName = useBusinessName();
  const now = useTick(5_000);
  useWakeLock(true);
  // Müşteriye dönük tabela hep koyu: gece loş salonda en parlak yüzey olmasın (çizimden önce, beyaz kare yok)
  const setForce = useTheme((s) => s.setForce);
  useLayoutEffect(() => {
    setForce('dark');
    // Adres açılışta koyu çizildiyse (theme.ts BOOT_DARK_PATHS) o koyu artık sayfanın kendisinde
    useTheme.getState().releaseBootDark();
    return () => setForce(null);
  }, [setForce]);
  // Oturumsuz ekran: canlı bağlantı yok, birkaç saniyede bir yoklanır
  const board = useQuery({ queryKey: ['pickup-board'], queryFn: () => get<PickupBoardDTO>('/public/board'), refetchInterval: (q) => (kapali(q.state.error) ? false : 3_000) });

  const yuklenenLogo = useIsletmeLogosu(board.data?.isletmeLogosu);
  const logo = yuklenenLogo === 'bekliyor' ? null : yuklenenLogo;

  // Yeni hazır olan için ses (ilk yüklemede çalmaz)
  const known = useRef<Set<string> | null>(null);
  const [sound, setSound] = useState(true);
  useEffect(() => {
    const ready = board.data?.ready ?? [];
    if (known.current && sound && ready.some((r) => !known.current!.has(r.id))) beep('tamam');
    known.current = new Set(ready.map((r) => r.id));
  }, [board.data, sound]);

  // Müşterinin gördüğü ekran şubenin dilinde (docs/10-DIL.md): bu cihazda seçili dil ve ekranı açan kişi değiştirmez
  const dil = gecerliDil(board.data?.dil) ? board.data.dil : VARSAYILAN_DIL;
  const t = (anahtar: DilAnahtari) => cevir(dil, anahtar);
  // Sayfanın dili metinlerinin dilidir (kapalı ekranda iletinin): ekranı açan kişinin dili <html lang>'de kalmaz. Her çizimde
  // yazılır, çünkü kişinin dili sayfa açıkken de uygulanabilir; sayfadan çıkınca ekranın o anki dili yazılır (açılıştaki
  // değer değil: kişinin dili bu arada gelmiş olabilir)
  const iletiDili = kapali(board.error) ? board.error.data?.dil : dil;
  const sayfaDili = gecerliDil(iletiDili) ? iletiDili : VARSAYILAN_DIL;
  useLayoutEffect(() => sayfaDiliniGeriVer, []);
  useLayoutEffect(() => {
    document.documentElement.lang = dilEtiketi(sayfaDili);
  });
  const preparing = board.data?.preparing ?? [];
  const ready = board.data?.ready ?? [];
  // İlk yüklemede iskelet; hiç veri gelmeden bağlantı koptuysa sütun bunu söyler: bekleyen müşteri sahte "sipariş yok" görmesin
  const loading = board.isPending;
  const offline = board.isError && !board.data;

  // Şube profilinin kapısı (KP-12): mağaza şubesinde çağrı ekranı yok; sunucu 403 `profil_kapali` ve nedenini söyler
  if (kapali(board.error)) {
    return (
      <div className="grid h-full place-items-center bg-bg p-6">
        <p role="status" className="max-w-[32ch] text-balance text-center text-xl text-muted md:text-2xl">
          {hataCevirisi(board.error.code, board.error.status, board.error.data, sayfaDili) ?? board.error.message}
        </p>
      </div>
    );
  }

  return (
    <div className="flex h-full flex-col gap-3 bg-bg p-3 md:p-5" onPointerDown={unlockAudio}>
      <header className="flex items-center gap-4 px-1">
        {/* İşletmenin yüklediği logo; yoksa (ya da inene dek) karo: siteye bağlı olmayan kasada kafeninki yerine AsilPOS'unki.
            Adı yanında yazar */}
        {logo ? <YuklenenLogo logo={logo} yer="cagri" zeminler={LOGO_ZEMINLERI.gece} /> : sitesizSayfa() ? <AsilPosKaro size="lg" /> : <LafTile size="lg" />}
        <div className="min-w-0 flex-1">
          <h1 className="truncate text-xl font-semibold md:text-2xl">{businessName}</h1>
          {/* Telefonda sütunlar alt alta: yön tarifi yalnız geniş ekranda */}
          <p className="hidden text-base text-muted md:block">{t('cagriEkrani.yon')}</p>
        </div>
        {/* Personel kontrolü müşteri yüzünde sessiz: yalnız ikon; aç-kapa düğmesinin adı sabit, durumu aria-pressed */}
        <IconButton label={t('cagriEkrani.ses')} title={sound ? t('barEkrani.sesKapat') : t('barEkrani.sesAc')} aria-pressed={sound} onClick={() => setSound(!sound)} className="text-muted">
          {sound ? <Volume2 className="size-5" /> : <VolumeX className="size-5" />}
        </IconButton>
        {/* Saat numaralarla yarışmaz; yoklama düşerse personel küçük bir işaret görür (müşteriyi korkutmaz) */}
        <span className="flex flex-col items-end">
          <span className="tabular font-headline text-xl font-semibold text-muted md:text-2xl">{fmtTime(now)}</span>
          {/* Asil Pos imzası: müşteriye görünen ekranda küçük ve soluk, kalıcı (src/lib/imza.ts) */}
          <AsilPosImza className="text-[11px] leading-4 text-muted md:text-xs" />
          {board.isError && !offline && (
            <span role="status" className="inline-flex items-center gap-1.5 text-[13px] text-muted">
              <span aria-hidden="true" className="size-2 rounded-full bg-[var(--admin-warning)]" />
              {t('cagriEkrani.baglanti')}
            </span>
          )}
        </span>
      </header>

      <div className="grid min-h-0 flex-1 gap-3 md:grid-cols-[1fr_1.4fr]">
        <Column title={t('cagriEkrani.hazirlaniyor')} count={preparing.length} tone="muted" loading={loading} empty={offline ? t('cagriEkrani.baglanti') : t('cagriEkrani.bosHazirlanan')}>
          {preparing.map((e) => (
            <Entry key={e.id} entry={e} dil={dil} />
          ))}
        </Column>
        <Column title={t('cagriEkrani.hazir')} count={ready.length} tone="ready" loading={loading} empty={offline ? t('cagriEkrani.bosBaglanti') : t('cagriEkrani.bosHazir')}>
          {ready.map((e) => (
            <Entry key={e.id} entry={e} dil={dil} ready fresh={now - e.readyAt < FRESH_MS} />
          ))}
        </Column>
      </div>
    </div>
  );
}

/** Çağrı ekranı bu şubede kapalı mı (sunucunun profil kapısı) */
const kapali = (e: unknown): e is ApiError => e instanceof ApiError && e.code === PROFIL_KAPALI;

function Column({ title, count, tone, loading, empty, children }: { title: string; count: number; tone: 'muted' | 'ready'; loading: boolean; empty: string; children: React.ReactNode }) {
  return (
    <section className={cn('flex min-h-0 flex-col overflow-hidden rounded-2xl border bg-surface', tone === 'ready' ? 'border-[var(--admin-success-line)]' : 'border-line')}>
      <header className={cn('flex items-center gap-3 border-b px-5 py-3.5', tone === 'ready' ? 'border-[var(--admin-success-line)] bg-[var(--admin-success-soft)]' : 'border-[var(--admin-divider)]')}>
        <h2 className={cn('text-2xl font-bold tracking-[-0.01em] md:text-3xl', tone === 'ready' ? 'text-[var(--admin-success)]' : 'text-ink-2')}>{title}</h2>
        {/* Sıfır sayı yazılmaz (kitin sekme sayısı gibi): boş sütun yarım kalmış görünmesin */}
        {count > 0 && <span className="tabular inline-flex min-h-7 items-center rounded-full bg-surface-3 px-3 text-base font-semibold text-ink-2">{count}</span>}
      </header>
      {!loading && count === 0 ? (
        // Boş sütunun sözü ortada: televizyonu dolduran sütunun tepesinde yalnız bir satır bitmemiş görünüyordu
        <div className="grid flex-1 place-items-center p-6">
          <p className="max-w-[24ch] text-balance text-center text-xl text-muted md:text-2xl">{empty}</p>
        </div>
      ) : (
        // Hazır numaralar daha büyük: sütun hücresi de geniş (üç haneli numara kırpılmasın)
        <div className={cn('scroll-thin grid min-h-0 flex-1 auto-rows-min gap-3 overflow-y-auto p-4', tone === 'ready' ? 'grid-cols-[repeat(auto-fill,minmax(220px,1fr))]' : 'grid-cols-[repeat(auto-fill,minmax(160px,1fr))]')}>
          {loading ? [0, 1, 2].map((i) => <Skeleton key={i} className={cn('rounded-xl', tone === 'ready' ? 'h-40' : 'h-28')} />) : children}
        </div>
      )}
    </section>
  );
}

function Entry({ entry, dil, ready, fresh }: { entry: PickupEntryDTO; dil: Dil; ready?: boolean; fresh?: boolean }) {
  const t = (anahtar: DilAnahtari) => cevir(dil, anahtar);
  // Platformun kodu müşterinin uygulamada gördüğü kimlik ("A7KX", Getir'de 4 rakam); uzun kod küçük yazılır, kırpılmaz
  const big = entry.table ?? entry.code ?? String(entry.no);
  const long = !entry.table && !!entry.code && entry.code.length > 5;
  return (
    <div
      className={cn(
        'flex flex-col items-center justify-center rounded-xl px-3 py-5 text-center',
        // Hazır en okunaklı numara: mürekkep rengi büyük rakam, yeşili kenar ve zemin taşır; hazırlanan sönük
        ready ? 'border-2 border-[var(--admin-success)] bg-[var(--admin-success-soft)]' : 'border border-line bg-surface-2',
        fresh && 'animate-ring motion-reduce:animate-none',
      )}
    >
      {/* Yarı self servis: numara yerine masa; müşteri kalkmaz, personel getirir. Etiketler büyük harfsiz, uzaktan okunur boyda */}
      {entry.table && <span className="mb-1 text-base font-semibold text-ink-2">{t('cagriEkrani.masa')}</span>}
      <span
        className={cn(
          'tabular max-w-full leading-none tracking-tight',
          long ? 'break-all' : 'truncate',
          ready ? (long ? 'text-[clamp(2.25rem,3.5vw,3.5rem)] font-bold text-ink' : 'text-[clamp(4rem,6vw,6.5rem)] font-bold text-ink') : long ? 'text-3xl font-semibold text-muted' : 'text-5xl font-semibold text-muted',
        )}
      >
        {big}
      </span>
      {entry.table && <span className="mt-2 text-sm font-medium text-ink-2">{ready ? t('cagriEkrani.geliyor') : t('cagriEkrani.getirilecek')}</span>}
      {entry.platform && !entry.table && <span className="mt-2 text-base font-semibold text-ink-2">{PLATFORM_LABEL[entry.platform]}</span>}
      {entry.name && <span className="mt-2 max-w-full truncate text-lg font-semibold">{entry.name}</span>}
      {entry.online && <span className="mt-1 text-sm font-medium text-muted">{t('cagriEkrani.uygulama')}</span>}
    </div>
  );
}
