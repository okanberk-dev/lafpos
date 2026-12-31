import { type QueryClient, useQueryClient } from '@tanstack/react-query';
import { lazy, Suspense, useEffect, useState } from 'react';
import { Navigate, type NavigateProps, Route, Routes, useLocation } from 'react-router';
import type { Permission } from '@shared/permissions';
import { AcilisBekle, AcilisEkrani, AcilisYonlendirme } from './components/Acilis';
import { HataSiniri } from './components/HataSiniri';
import { AppShell } from './components/AppShell';
import { Button } from './components/ui/Button';
import { ADMIN_ROUTE_PERMS } from './components/admin/sections';
import { DemoSerit } from './components/DemoSerit';
import { PageLoading } from './components/ui/misc';
import { KodSatiri } from './components/ui/Kopyala';
import { ApiError, get } from './lib/api';
import { useAuth, useCan } from './lib/auth';
import { useBootQuery } from './lib/boot';
import { useDilDegeri, useT } from './lib/dil';
import { ekranHatasi } from './lib/ekran-hatasi';
import { useStalePageWatch } from './lib/buildWatch';
import { bostaCalistir, yuklenebilir } from './lib/onYukleme';
import { DOWNLOAD_PATH, KONTROL_PATH, MERKEZ_PATH } from './lib/download';
import { useHomePath } from './lib/serviceMode';
import { useProfil } from './lib/profilKapisi';
import { ekranAcik } from '@shared/profil-ekranlari';
import { onLive, startLive, stopLive } from './lib/live';
import { REMOTE, REMOTE_PATHS, useRemoteSignOut } from './lib/remote';
import { isBootDarkPath, useTheme } from './lib/theme';
import { DemoRolePicker } from './demo/DemoRolePicker';
import { DEMO } from './lib/demo';
import { LoginPage } from './pages/LoginPage';
import { RemoteLoginPage } from './pages/RemoteLoginPage';

// Ana ekran olabilenler ve adisyon önden yüklenebilir (src/lib/onYukleme.ts; `anaEkraniHazirla`)
const FloorPage = yuklenebilir(() => import('./pages/FloorPage'));
const CounterSalePage = yuklenebilir(() => import('./pages/CounterSalePage'));
const OrderPage = yuklenebilir(() => import('./pages/order/OrderPage'));
const OrdersPage = yuklenebilir(() => import('./pages/OrdersPage'));
const KitchenPage = yuklenebilir(() => import('./pages/KitchenPage'));
const CashPage = yuklenebilir(() => import('./pages/cash/CashPage'));
const DevicePage = lazy(() => import('./pages/DevicePage'));
const IadePage = lazy(() => import('./pages/IadePage'));
const EtiketPage = lazy(() => import('./pages/EtiketPage'));
const CustomersPage = lazy(() => import('./pages/CustomersPage'));
const ReservationsPage = lazy(() => import('./pages/ReservationsPage'));
const ReportsPage = lazy(() => import('./pages/reports/ReportsPage'));
const PatronPage = yuklenebilir(() => import('./pages/patron/PatronPage'));
const AdminPage = lazy(() => import('./pages/admin/AdminPage'));
const PickupBoardPage = lazy(() => import('./pages/PickupBoardPage'));
// Müşteri ekranı pakete gömülü (ayrı parça değil): güncellemeden sonra parçanın adı değişince ya da sunucu geç açılınca
// ekran "Yükleniyor"da kalıyordu (saha, 22 Kas 2026)
import CustomerDisplayPage from './pages/CustomerDisplayPage';
const DownloadPage = lazy(() => import('./pages/DownloadPage'));
const MerkezPage = lazy(() => import('./pages/MerkezPage'));
const KontrolPage = lazy(() => import('./pages/kontrol/KontrolPage'));
const HelpPage = yuklenebilir(() => import('./pages/HelpPage'));
const StandaloneDownloadPage = lazy(() => import('./pages/DownloadPage').then((m) => ({ default: m.StandaloneDownloadPage })));

/** Ana ekranın (src/lib/nav.ts `homePath`) parçası */
const ANA_EKRANLAR: Record<string, { onYukle: () => void }> = {
  '/masalar': FloorPage,
  '/satis': CounterSalePage,
  '/mutfak': KitchenPage,
  '/patron': PatronPage,
  '/siparisler': OrdersPage,
  '/kasa': CashPage,
  '/yardim': HelpPage,
};

/**
 * Girişten sonra ana ekrana geçerken (10 Aralık 2026, kasa hız ölçümü): ana ekranın parçası ve salonun verisi
 * yönlendirmeyle aynı anda istenir. Önceden parça kabuk çizilip yönlendirme bittikten sonra, salon verisi de parça
 * yüklenip ekran çizildikten sonra isteniyordu (4 kat yavaş işlemcide girişten salona bir saniyeyi aşıyordu). İkisi de
 * bir kez yapılır: parça aynı içe aktarımı, veri aynı sorguyu (`['floor']`, FloorPage) kullanır
 */
function anaEkraniHazirla(qc: QueryClient, home: string) {
  ANA_EKRANLAR[home]?.onYukle();
  if (home === '/masalar') void qc.prefetchQuery({ queryKey: ['floor'], queryFn: () => get('/floor') });
}

/**
 * Yönlendirme: açılış ekranı duruyorsa yönlendirme karesinde kalkmaz (ilk açılışta "/" → ana ekran, girişe ve girişten
 * dönüş; titreme olmasın, src/components/Acilis.tsx `AcilisYonlendirme`). Ekran kalktıysa düz `Navigate`
 */
function Yonlendir(props: NavigateProps) {
  return (
    <>
      <Navigate {...props} />
      <AcilisYonlendirme />
    </>
  );
}

function Guard({ perm, children }: { perm: Permission | Permission[]; children: React.ReactNode }) {
  const can = useCan();
  const home = useHomePath();
  const list = Array.isArray(perm) ? perm : [perm];
  if (!list.some((p) => can(p))) return <Yonlendir to={home} replace />;
  return <>{children}</>;
}

function Authed() {
  const qc = useQueryClient();
  const boot = useBootQuery();
  const home = useHomePath();
  const location = useLocation();
  const remoteSignOut = useRemoteSignOut();
  const profil = useProfil();
  const can = useCan();
  const t = useT();
  const dil = useDilDegeri();
  const satisYapar = can('siparis.al') || can('odeme.al');
  const bootHazir = !!boot.data;

  useEffect(() => {
    // Uzaktan görünümde canlı bağlantı yok: veri kafeden gelen özette, sorgular kısa aralıkla yenilenir
    if (REMOTE) return;
    startLive(qc);
    // Rol ya da kişi yetkisi değişince açık ekranın yetkileri de hemen değişsin
    const off = onLive((e) => {
      if (e.topic === 'users') void useAuth.getState().init();
    });
    return () => {
      off();
      stopLive();
    };
  }, [qc]);

  // Satış yapan kişide adisyon ekranının parçası (en büyük ekran) ilk ekran çizildikten sonra, tarayıcı boşken önden
  // yüklenir: ilk masaya basınca parçanın inmesi ve derlenmesi beklenmez
  useEffect(() => {
    if (REMOTE || !bootHazir || !satisYapar) return;
    return bostaCalistir(() => OrderPage.onYukle(), 4000);
  }, [bootHazir, satisYapar]);

  if (boot.isLoading) return <AcilisBekle asama="veri" />;
  // Uzaktan görünümde kafe henüz bağlanmadıysa (özet yok) üye doğrudan İndir'i görür: program buradan kurulur, kafe
  // bağlanınca canlı görünüm kendiliğinden açılır. İndir adresi başka bir açılış hatasında da kabuksuz açılır
  const noSnapshot = REMOTE && boot.error instanceof ApiError && boot.error.code === 'no_snapshot';
  if (REMOTE && (boot.isError || !boot.data) && (noSnapshot || location.pathname === DOWNLOAD_PATH)) {
    return (
      <Suspense fallback={<PageLoading />}>
        <StandaloneDownloadPage waiting={noSnapshot} retrying={boot.isFetching} onRetry={() => void boot.refetch()} />
      </Suspense>
    );
  }
  // Üyeye henüz şube açılmamış (Erişim'de seçilmedi ya da hepsi kaldırıldı): sunucu sorunu değil, ne yapılacağı yazılır
  const subesiz = REMOTE && boot.error instanceof ApiError && boot.error.code === 'uye_subesiz';
  if (boot.isError || !boot.data) {
    // Açılış ekranının hata hâli: marka yerinde, ne olduğu (hatanın sınıfından: kasaya ulaşılamıyor, kasa programında sorun,
    // ekran eski sürümde), Yeniden dene ve Çıkış. Uzaktan giriş parola sormadan giriyorsa Çıkış yok: aynı oturum hemen
    // yeniden açılıp bu ekrana dönerdi, Yeniden dene yeter
    const h = ekranHatasi(boot.error, dil);
    return (
      <AcilisEkrani
        hata={{
          baslik: subesiz ? t('uzaktan.subesiz') : (h.baslik ?? t('acilis.sunucuYok')),
          metin: subesiz ? t('uzaktan.subesizMetin') : h.uzun,
          kod: !subesiz && h.uyari && <KodSatiri uyari={h.uyari} ortali />,
          eylem: (
            <>
              <Button variant="primary" size="lg" loading={boot.isFetching} onClick={() => void boot.refetch()}>
                {t('acilis.yenidenDene')}
              </Button>
              {remoteSignOut && (
                <Button size="lg" variant="ghost" onClick={() => void useAuth.getState().logout()}>
                  {t('uzaktan.cikis')}
                </Button>
              )}
            </>
          ),
        }}
      />
    );
  }

  if (REMOTE && !REMOTE_PATHS.includes(location.pathname) && !location.pathname.startsWith('/adisyon/')) return <Yonlendir to="/patron" replace />;
  // Şube profilinin kapısı kapalı ekran (mağazada masa, bar, rezervasyon; yurt dışında yazarkasa, platformlar; KP-12,
  // shared/profil-ekranlari.ts) adresle de açılmaz: kişi ana ekranına döner. Asıl kapı sunucuda. Uzaktan'da (seçili kasa
  // mağazaysa) patron paneline: ana ekran kapalı ekran olsa döngü kurmaz
  if (!ekranAcik(location.pathname, profil)) return <Yonlendir to={REMOTE ? '/patron' : home} replace />;
  // Kök adres (girişten dönüş, kasa penceresinin açılışı) kabuk çizilmeden ana ekrana yönlenir; kabuk bir kez, ana
  // ekranla çizilir. Ana ekranın parçası ve verisi şimdiden istenir
  if (location.pathname === '/') {
    if (!REMOTE) anaEkraniHazirla(qc, home);
    return <Yonlendir to={home} replace />;
  }

  const demo = REMOTE && sessionStorage.getItem('asilpos.demo') === '1';
  return (
    // Uzaktan görünümün demo notu kabuğun şeridinde, sayfanın dışında: sayfa main'in tam yüksekliğini kullanır, içeride
    // dursa her ekranın altını keserdi. Uyarı değil bilgi
    <AppShell
      notice={
        demo && <DemoSerit />
      }
    >
      <HataSiniri resetKey={location.pathname}>
        <Suspense fallback={<PageLoading />}>
          <Routes>
            <Route path="/" element={<Yonlendir to={home} replace />} />
            <Route path="/masalar" element={<Guard perm="siparis.al"><FloorPage /></Guard>} />
            <Route path="/satis" element={<Guard perm="siparis.al"><CounterSalePage /></Guard>} />
            <Route path="/adisyon/:id" element={<Guard perm={['siparis.al', 'odeme.al']}><OrderPage /></Guard>} />
            <Route path="/siparisler" element={<Guard perm={['siparis.al', 'paket.yonet']}><OrdersPage /></Guard>} />
            <Route path="/mutfak" element={<Guard perm={['mutfak.ekran', 'siparis.al']}><KitchenPage /></Guard>} />
            <Route path="/kasa" element={<Guard perm={['kasa.gun', 'kasa.hareket', 'odeme.al', 'rapor.gor']}><CashPage /></Guard>} />
            <Route path="/cihaz" element={<Guard perm={['odeme.al', 'ayar.yonet']}><DevicePage /></Guard>} />
            <Route path="/iade" element={<Guard perm="iade.yap"><IadePage /></Guard>} />
            <Route path="/etiket" element={<Guard perm="etiket.bas"><EtiketPage /></Guard>} />
            <Route path="/musteriler" element={<Guard perm="cari.yonet"><CustomersPage /></Guard>} />
            <Route path="/rezervasyon" element={<Guard perm="rezervasyon.yonet"><ReservationsPage /></Guard>} />
            <Route path="/raporlar/*" element={<Guard perm="rapor.gor"><ReportsPage /></Guard>} />
            <Route path="/patron" element={<Guard perm="patron.panel"><PatronPage /></Guard>} />
            {/* Sık sorulan sorular: oturum açan herkese; sorular kişinin yetkisine göre süzülür (src/lib/faq.ts). Uzaktan görünümde yok */}
            {!REMOTE && <Route path="/yardim" element={<HelpPage />} />}
            {/* Siteden kurulum: yalnız AsilPOS Uzaktan'da ve girişten sonra (kasada program zaten kurulu) */}
            {REMOTE && <Route path={DOWNLOAD_PATH} element={<DownloadPage />} />}
            {REMOTE && <Route path={MERKEZ_PATH} element={<MerkezPage />} />}
            {REMOTE && <Route path={KONTROL_PATH} element={<KontrolPage />} />}
            {/* Bölümlerden birini açabilen girer (patron paneli Denetim kaydına, raporcu Genel bakışa); bölümün izni AdminPage'de */}
            <Route path="/yonetim/*" element={<Guard perm={ADMIN_ROUTE_PERMS}><AdminPage /></Guard>} />
            <Route path="*" element={<Yonlendir to="/" replace />} />
          </Routes>
        </Suspense>
      </HataSiniri>
    </AppShell>
  );
}

/**
 * Açılışta oturum okunamadı (kasa yeniden açılıyor, ağ kopuk): oturum düşmez, ne olduğu yazılır ve yeniden denenir. Giriş
 * ekranına dönmek kişinin seçimidir (o zaman oturum bu cihazda kapanır)
 */
function OturumOkunamadi({ hata }: { hata: unknown }) {
  const t = useT();
  const h = ekranHatasi(hata, useDilDegeri());
  const [bekle, setBekle] = useState(false);
  // Kasa geri gelince ekran kendiliğinden açılır: önceden bu durumda giriş ekranına düşülür, o da hata sürerken 5 sn'de bir
  // sorardı (LoginPage `refetchInterval`); aynı aralık, kasanın kendi sunucusuna. Uzaktan'da yalnız ekrana dönünce ve ağ gelince
  useEffect(() => {
    let suruyor = false;
    const sor = () => {
      if (suruyor || document.visibilityState !== 'visible') return;
      suruyor = true;
      void useAuth
        .getState()
        .init()
        .finally(() => {
          suruyor = false;
        });
    };
    document.addEventListener('visibilitychange', sor);
    window.addEventListener('online', sor);
    const sayac = REMOTE ? null : setInterval(sor, 5000);
    return () => {
      if (sayac) clearInterval(sayac);
      document.removeEventListener('visibilitychange', sor);
      window.removeEventListener('online', sor);
    };
  }, []);
  const dene = () => {
    setBekle(true);
    void useAuth
      .getState()
      .init()
      .finally(() => setBekle(false));
  };
  return (
    <AcilisEkrani
      hata={{
        baslik: h.baslik ?? t('acilis.sunucuYok'),
        metin: h.uzun,
        kod: h.uyari && <KodSatiri uyari={h.uyari} ortali />,
        eylem: (
          <>
            <Button variant="primary" size="lg" loading={bekle} onClick={dene}>
              {t('acilis.yenidenDene')}
            </Button>
            <Button size="lg" variant="ghost" onClick={() => useAuth.getState().clear()}>
              {t('acilis.giriseDon')}
            </Button>
          </>
        ),
      }}
    />
  );
}

export function App() {
  const { me, ready, init, acilisHatasi } = useAuth();
  const location = useLocation();

  useEffect(() => {
    init();
  }, [init]);

  // Kasa: güncellemeden sonra eski derlemeyle açılan sayfa (tarayıcı önbelleği ya da güncellemeden hemen önce açılmış
  // giriş ekranı) girişi beklemeden kendiliğinden yeni sürüme geçer (src/lib/buildWatch.ts)
  useStalePageWatch(!REMOTE && !DEMO);

  // Açılıştaki bar ekranı koyusu (main.tsx initTheme) adres oradan çıkınca bırakılır: giriş ya da yetki
  // yönlendirmesi başka ekrana götürdüyse o ekran temasıyla açılır. Bar ekranı açıkken kendi koyusunu tutar
  useEffect(() => {
    if (!isBootDarkPath(location.pathname) && location.pathname !== '/giris') useTheme.getState().releaseBootDark();
  }, [location.pathname]);

  // Müşteriye dönük ekranlar (çağrı, müşteri ekranı) personel girişi istemez: tablette ya da televizyonda kimsenin
  // oturumu açık kalmaz; kasa menüsü ve otomatik kilit yok. Uzaktan görünümde yoklar
  if (!REMOTE && (location.pathname === '/cagri' || location.pathname === '/musteri-ekrani')) {
    return <Suspense fallback={<PageLoading />}>{location.pathname === '/cagri' ? <PickupBoardPage /> : <CustomerDisplayPage />}</Suspense>;
  }
  if (!ready) return <AcilisBekle asama="oturum" />;
  if (!me && acilisHatasi) return <OturumOkunamadi hata={acilisHatasi} />;
  if (!me) {
    if (location.pathname !== '/giris') return <Yonlendir to="/giris" replace state={{ from: location.pathname }} />;
    return REMOTE ? <RemoteLoginPage /> : DEMO ? <DemoRolePicker /> : <LoginPage />;
  }
  if (location.pathname === '/giris') return <Yonlendir to="/" replace />;
  return <Authed />;
}
