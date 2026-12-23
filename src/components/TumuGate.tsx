import { useQuery } from '@tanstack/react-query';
import { Layers } from 'lucide-react';
import { lazy, type ReactNode, Suspense } from 'react';
import { useLocation } from 'react-router';
import { subeEtiketiOf } from '@shared/uzaktan-sube';
import { Button } from '@/components/ui/Button';
import { EmptyState, ErrorState, FLOAT_CARD, PageLoading } from '@/components/ui/misc';
import { Stage } from '@/components/ui/Stage';
import type { DilAnahtari } from '@shared/dil';
import { useHesapDili, useHesapT } from '@/lib/dil';
import { DOWNLOAD_PATH, KONTROL_PATH, MERKEZ_PATH } from '@/lib/download';
import { useBootQuery } from '@/lib/boot';
import { tumuQuery, useRemoteShops, useShopSwitchFailed, useShopSwitching } from '@/lib/remote';
import { GunSatiri } from './GunSatiri';
import { useChooseShop } from './RemoteShopPicker';

const TumuPaneli = lazy(() => import('@/pages/patron/TumuPaneli'));

/** Tek şubeyi gösteren ekranların adı ("Tümü"de şube seçtirirken başlıkta) */
function ekranAdi(pathname: string): DilAnahtari {
  if (pathname.startsWith(KONTROL_PATH)) return 'tumu.ekran.yonetim';
  if (pathname.startsWith('/masalar')) return 'tumu.ekran.masalar';
  if (pathname.startsWith('/mutfak')) return 'tumu.ekran.mutfak';
  if (pathname.startsWith('/raporlar')) return 'tumu.ekran.raporlar';
  if (pathname.startsWith('/adisyon')) return 'tumu.ekran.adisyon';
  return 'tumu.ekran.bu';
}

/**
 * Uzakta "Tümü" seçiliyken kabuğun içeriği (src/components/AppShell.tsx; öteki durumda null, ekran olduğu gibi): patron
 * paneli şubelerin toplamı (TumuPaneli), Merkez ve İndir zaten şubeden bağımsız, tek şubelik ekranlar (masalar, bar,
 * raporlar, adisyon, uzaktan yönetim) şube seçtirir. Uzaktan yönetimde neden yazılır: "Tümü"de kasaya işlem gitmez
 */
export function useTumuGate(): ReactNode | null {
  const { tumu, selected } = useRemoteShops();
  const switching = useShopSwitching();
  const failed = useShopSwitchFailed();
  const boot = useBootQuery();
  const { pathname } = useLocation();
  // Şube henüz seçilmedi ya da değişiyor: metin hesabın dilinde ("Tümü"de ekranın dili de odur)
  const t = useHesapT();
  // Şube değişiyor: yeni şubenin açılış verisi gelene dek ekran çizilmez (önceki şubenin menüsü yeni adla görünmesin)
  if (switching) return <PageLoading label={t('tumu.sec.aciliyor')} delay={0} />;
  // Yeni şubenin açılış verisi alınamadı (U2): kilitlenmez, eski şubenin verisi de görünmez; şerit açık, yeniden denenir
  if (failed && failed.shop === selected && boot.dataUpdatedAt < failed.at) {
    return (
      <div className="grid h-full place-items-center p-6">
        <ErrorState title={t('tumu.sec.alinamadi')} error={boot.error} retrying={boot.isFetching} onRetry={() => void boot.refetch()} />
      </div>
    );
  }
  if (!tumu) return null;
  // "/" kabuğun kendi yönlendirmesiyle /patron'a gider (ekran o zaman burada açılır)
  if (pathname === '/') return null;
  if (pathname === '/patron') {
    return (
      <Suspense fallback={<PageLoading />}>
        <TumuPaneli />
      </Suspense>
    );
  }
  if (pathname.startsWith(MERKEZ_PATH) || pathname.startsWith(DOWNLOAD_PATH)) return null;
  return <SubeSecin ekran={ekranAdi(pathname)} yonetim={pathname.startsWith(KONTROL_PATH)} />;
}

function SubeSecin({ ekran: ekranAnahtari, yonetim }: { ekran: DilAnahtari; yonetim: boolean }) {
  const t = useHesapT();
  const dil = useHesapDili();
  const ekran = t(ekranAnahtari);
  const { shops } = useRemoteShops();
  const choose = useChooseShop();
  // Uzaktan yönetimde (UZ2) her şubenin son sipariş ve gün sonu saati: yalnız açılınca ve odağa dönünce okunur, yoklama yok;
  // gelmezse (hata, eski bulut) satırlar yazılmaz, şube seçimi etkilenmez
  const gun = useQuery({ ...tumuQuery, enabled: yonetim, staleTime: 5 * 60_000, refetchInterval: false, refetchOnWindowFocus: false });
  const gunSatirlari = yonetim ? (gun.data?.subeler ?? []) : [];
  return (
    <Stage name={ekran} leafLabel={ekran} float>
      <div className="lp-leaf-pad grid grid-cols-[minmax(0,1fr)]">
        <EmptyState className={FLOAT_CARD} icon={<Layers />} title={yonetim ? t('tumu.sec.yonetim') : t('tumu.sec.tekSube', { ekran })}>
          <span className="block">
            {t(yonetim ? 'tumu.sec.yonetimMetin' : 'tumu.sec.metin')}
          </span>
          <span className="mt-4 flex flex-wrap justify-center gap-2">
            {shops.map((s) => (
              <Button key={s.id} variant="secondary" size="lg" onClick={() => choose(s.id)}>
                {subeEtiketiOf(s, dil)}
              </Button>
            ))}
          </span>
          {gunSatirlari.some((x) => x.gun) && (
            <ul aria-label={t('tumu.sec.gunSonu')} className="mx-auto mt-4 grid max-w-md gap-2">
              {gunSatirlari.map((x) => (
                <li key={x.id}>
                  <span className="block text-[13px] font-semibold leading-5 text-ink">{subeEtiketiOf(x, dil)}</span>
                  <GunSatiri gun={x.gun} gunAcik={x.gunAcik} at={x.at} />
                </li>
              ))}
            </ul>
          )}
        </EmptyState>
      </div>
    </Stage>
  );
}
