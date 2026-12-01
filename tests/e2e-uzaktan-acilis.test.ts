import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

/**
 * Uzaktan e2e'sinin açılış ekranı beklemesi (e2e/uzaktan.mjs `kurulumEkrani`). CI'da ara sıra "uzaktan · telefon · akış:
 * locator.waitFor: Timeout 15000ms exceeded" çıkıyordu (30 Kasım 2026 ve 1 Aralık 2026'da üç koşu): kimlik adımı
 * `#acilis[data-asama="kurulum"]` seçicisini 15 sn bekliyordu; oturumdan girişe yönlendirme sürerken ekranı tutan
 * bileşen olmadığından index.html'in ekranı bazen kalkıyor ve aynı aşamayı React'in ekranı (`.acilis--sayfa`) yazıyordu.
 * Bekleme artık olaya bağlı (kurulum sorusunun gitmesi) ve iki ekranı da kabul ediyor. Burada yalnız e2e'nin dayandığı
 * uygulama sözleşmesi ve e2e'nin biçimi denetlenir (tarayıcı CI'da koşar)
 */
const root = new URL('../', import.meta.url);
const read = (p: string) => readFileSync(new URL(p, root), 'utf8').replace(/\r\n/g, '\n');

const e2e = read('e2e/uzaktan.mjs');

describe('Uzaktan e2e: kurulum beklemesinde açılış ekranı', () => {
  it('e2e, uygulamanın yazdığı aşama ve sınıf adlarına dayanır', () => {
    // index.html'in ekranını tutan modül aşamayı `data-asama` olarak yazar
    expect(read('src/lib/acilis.ts')).toContain('e.dataset.asama = a;');
    // React'teki eşi aynı özniteliği ve `acilis--sayfa` sınıfını taşır
    const acilis = read('src/components/Acilis.tsx');
    expect(acilis).toContain("'acilis acilis--sayfa'");
    expect(acilis).toContain('data-asama={asama}');
    // Kurulum beklemesi Uzaktan giriş ekranında, kurulum sorgusu sürerken
    expect(read('src/pages/RemoteLoginPage.tsx')).toContain("<AcilisBekle asama={setup.isPending ? 'kurulum' : 'oturum'} />");
    expect(read('src/lib/remote.ts')).toContain("get<RemoteSetup>('/uzaktan/kurulum')");
    expect(e2e).toContain(`const SPLASH_INDEX = '#acilis[data-asama="kurulum"]';`);
    expect(e2e).toContain(`const SPLASH_PAGE = '.acilis--sayfa[data-asama="kurulum"]';`);
  });

  it("açılış ekranının tutulması oturumdan girişe yönlendirmede kesilebilir (e2e bunu bilir); App.tsx'in yönlendirmesi değişirse not gözden geçirilir", () => {
    const app = read('src/App.tsx');
    expect(app).toContain("if (!ready) return <AcilisBekle asama=\"oturum\" />;");
    expect(app).toContain("return <Navigate to=\"/giris\" replace state={{ from: location.pathname }} />;");
  });

  it('kimlik adımı süreye değil olaya bağlı bekler ve yalnız tek seçiciye bağlı kalmaz', () => {
    const adim = e2e.slice(e2e.indexOf('async function identityCheck'), e2e.indexOf('/** Üyelik akışının örnek üyesi'));
    expect(adim).toContain("page.waitForRequest((r) => new URL(r.url()).pathname === '/api/uzaktan/kurulum'");
    expect(adim).toContain('kurulumEkrani(page, asked, viewport)');
    // Eski beklemenin geri gelmesi: yalnız #acilis'i 15 sn bekleyen satır
    expect(adim).not.toMatch(/locator\('#acilis\[data-asama="kurulum"\]'\)\.waitFor/);
    // Üç koşuda da kaybolan 16 ekranın hangi adımda kaybolduğu iletide yazar
    expect(e2e).toContain("where(`akış › ${step}`)");
    for (const s of ['kimlik › açılış', '/indir › oturumsuz', 'giriş', 'pencereler', 'kimlik › açılış hatası', '/indir › veri-yok']) expect(e2e, s).toContain(`step = '${s}';`);
    expect(e2e).toContain('step = route;');
  });
});
