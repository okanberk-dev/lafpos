// İlk içe aktarım: eski önekli tarayıcı deposunu yeni öneke kopyalar (ad değişikliği), sepet ve oturum okunmadan önce
import './lib/eski-depo';
import { QueryCache, QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter } from 'react-router';
import type { BootstrapDTO } from '@shared/types';
import { App } from './App';
import { AcilisGozcu } from './components/Acilis';
import { HataSiniri } from './components/HataSiniri';
import { ConfirmHost } from './components/ui/Confirm';
import { DemoFailed, DemoFrame } from './demo/DemoBar';
import { ApprovalHost } from './lib/approval';
import { acilisAsama } from './lib/acilis';
import { useAuth } from './lib/auth';
import { DEMO, startDemo } from './lib/demo';
import { hataKaydiniKur } from './lib/hata-kaydi';
import { useLive } from './lib/live';
import { PrintHost } from './lib/print';
import { listenInstallPrompt } from './lib/pwa';
import { chooseShop, listeBayat, REMOTE, remoteShopsQuery, SHOP_PARAM, storedShop, subeKapandi } from './lib/remote';
import { servisCalisaniniKaydet } from './lib/servis-calisani';
import { onSessionEnd } from './lib/sessionEnd';
import { sorguAyarlari } from './lib/sorguAyarlari';
import { initDil } from './lib/dil';
import { initTheme } from './lib/theme';
import { Toaster } from './lib/toast';
import { uyariBaglaminiKur } from './lib/uyari-baglami';
import { kopuklukKur } from './lib/uyari-sinifi';
import './index.css';

// Demo /demo altında yayınlanır (vite.config.ts); kasada kök
const basename = import.meta.env.BASE_URL.replace(/\/$/, '') || undefined;

// Bar ekranı (/mutfak) ilk karede de koyu: sayfa kendi koyusunu kurana dek beyaz flaş olmasın
initTheme(basename && window.location.pathname.startsWith(basename) ? window.location.pathname.slice(basename.length) || '/' : window.location.pathname);
// Arayüz dili bu cihazın tercihinden (varsayılan Türkçe): ilk kare de seçilen dilde, <html lang> ona göre
initDil();

// AsilPOS güncellenince açık kalan tabletin istediği eski parça dosyası artık yoktur: sayfa bir kez yenilenip yeni
// sürümü alır (aynı dakikada ikinci kez yenilemez, döngüye girmez)
window.addEventListener('vite:preloadError', (e) => {
  try {
    const last = Number(sessionStorage.getItem('asilpos.reloadedAt') ?? 0);
    if (Date.now() - last < 60_000) return;
    sessionStorage.setItem('asilpos.reloadedAt', String(Date.now()));
  } catch {
    /* depolama yoksa da bir kez yenile */
  }
  e.preventDefault();
  window.location.reload();
});

// Tablet ve telefonda ana ekrana ekleme: tarayıcının "yükle" olayı sayfa açılır açılmaz gelir (kullanıcı menüsü sunar)
listenInstallPrompt();
hataKaydiniKur();
// AsilPOS Uzaktan: derleme dosyaları her açılışta siteye sorulmasın (public/sw.js); bildirim izni sorulmaz
if (REMOTE) servisCalisaniniKaydet();

// Yalnız Windows CI (scripts/kasa/windows/kurulum/ci-kurulum.mjs): güncelleme kanalının denemelik derlemesine verilen
// işaret ana betiğin içeriğini, dolayısıyla adını derlemeye göre değiştirir; denetim güncellemeden sonra kasa penceresinin
// yeni derlemeyi gösterdiğini ana betikten anlar. Gerçek derlemede tanımsızdır
if (import.meta.env.VITE_ASILPOS_CI_DERLEME) document.documentElement.dataset.ciDerleme = String(import.meta.env.VITE_ASILPOS_CI_DERLEME);

/** Seçimi adresten ve cihazdan siler, sayfayı baştan açar */
function subesizYenile() {
  chooseShop(null);
  const u = new URL(window.location.href);
  u.searchParams.delete(SHOP_PARAM);
  window.history.replaceState(null, '', u);
  window.location.reload();
}

const queryClient: QueryClient = new QueryClient({
  defaultOptions: sorguAyarlari(REMOTE),
  // Uzaktan: kişinin şubeleri değiştiyse seçili şube ve bellekteki liste eskisiyle kalmaz (src/lib/remote.ts `subeKapandi`)
  ...(REMOTE
    ? {
        queryCache: new QueryCache({
          onError: (e) => {
            if (subeKapandi(e, storedShop(), !!queryClient.getQueryData(['bootstrap']))) subesizYenile();
          },
          onSuccess: (veri, q) => {
            if (q.queryKey[0] === 'uzaktan' && q.queryKey[1] === 'tumu' && listeBayat(veri, queryClient.getQueryData(remoteShopsQuery.queryKey))) void queryClient.invalidateQueries({ queryKey: remoteShopsQuery.queryKey });
          },
        }),
      }
    : {}),
});
// Oturum kapanınca (Kilitle, otomatik kilit, çıkış, oturum düştü) önbellek boşalır: kasada sonra giren kişi öncekinin
// verisini bir an bile görmez (kör kasiyer patronun ara raporunu, cirosunu ve beklenen nakdini; AGENTS.md kural 3)
onSessionEnd(() => queryClient.clear());
// "Kopyala"nın ekrandan bildiği şube ve rol; bağlantı kopukken inmeyen parça "sürüm farklı" sayılmaz (src/lib/uyari-sinifi.ts)
uyariBaglaminiKur(() => ({ rol: useAuth.getState().me?.role ?? null, sube: queryClient.getQueryData<BootstrapDTO>(['bootstrap'])?.branchName ?? null }));
kopuklukKur(() => useLive.getState().status === 'kopuk' || navigator.onLine === false);

// Dokunmatik ekranlı bilgisayar (kasa): fare de bağlı olsa dokunmatik ölçüler açılır (index.css `pointer-coarse`)
try {
  if (navigator.maxTouchPoints > 0 || window.matchMedia('(any-pointer: coarse)').matches) document.documentElement.dataset.touch = '';
} catch {
  /* eski tarayıcı: fare ölçüleri */
}

const root = createRoot(document.getElementById('root')!);

function render() {
  root.render(
    <StrictMode>
      <QueryClientProvider client={queryClient}>
        <BrowserRouter basename={basename}>
          {/* Çizilemeyen ekran boş sayfa bırakmaz: ne olduğu ve ne yapılacağı yazar */}
          <HataSiniri kok>
            {DEMO ? (
              <DemoFrame>
                <App />
              </DemoFrame>
            ) : (
              <App />
            )}
            <AcilisGozcu />
            <ApprovalHost />
            <ConfirmHost />
            <Toaster />
            <PrintHost />
          </HataSiniri>
        </BrowserRouter>
      </QueryClientProvider>
    </StrictMode>,
  );
}

// Beklerken index.html'in açılış ekranı durur ve aşamayı söyler (src/lib/acilis.ts); kap boş kalır
if (DEMO) {
  // Tarayıcı demosu: önce sayfanın içindeki AsilPOS sunucusu açılır (ilk açılışta örnek gün kurulur)
  acilisAsama('demo');
  startDemo().then(render, (e: unknown) => {
    // Ekran kodu yazar (K-901); asıl neden konsolda, demonun hata kaydı yok
    console.error('[demo] açılamadı', e);
    root.render(<DemoFailed error={e} />);
  });
} else if (REMOTE && !new URLSearchParams(window.location.search).has('uzaktan')) {
  // AsilPOS Uzaktan: kafe henüz bağlanmadıysa (yalnız örnek özet var) site tam etkileşimli demoyu açar. Kafe
  // bağlanınca uzaktan görünüm açılır; ?uzaktan=1 örnek özetle uzaktan görünümde kalır. Üyelik açıksa demoya
  // dönülmez: üye girişi görünür (program buradan indirilir), demo giriş ekranında bağlantı olarak durur
  acilisAsama('kurulum');
  fetch('/api/uzaktan/kurulum')
    .then((r) => r.json() as Promise<{ demo?: boolean; member?: string }>)
    .then((s) => (s.demo && !s.member ? window.location.replace('/demo/') : render()), render);
} else {
  render();
}
