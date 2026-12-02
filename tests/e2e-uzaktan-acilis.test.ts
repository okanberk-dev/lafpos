import { readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';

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

  it("oturumdan girişe yönlendirme açılış ekranını tutar (titreme giderildi); e2e iki ekranı da kabul etmeye devam eder; App.tsx'in yönlendirmesi değişirse not gözden geçirilir", () => {
    const app = read('src/App.tsx');
    expect(app).toContain("if (!ready) return <AcilisBekle asama=\"oturum\" />;");
    // 2 Aralık 2026'dan beri yönlendirme `Yonlendir` (Navigate + AcilisYonlendirme): ekran yönlendirme karesinde kalkmaz.
    // e2e yine iki ekrandan hangisi tutuyorsa onu denetler (yavaş makinede devir yine olabilir; kurulumEkrani)
    expect(app).toContain("return <Yonlendir to=\"/giris\" replace state={{ from: location.pathname }} />;");
    expect(app).toContain('<AcilisYonlendirme />');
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

/**
 * `kurulumEkrani`'nın davranışı sahte bir sayfayla: hangi ekran tutuyorsa onun seçicisi döner, devirde "not" satırı
 * yazılır, kurulum sorusu gitmezse ya da hiçbir ekran görünmezse ileti ekran durumunu taşır. (Tarayıcıdaki gerçek
 * akış CI'da koşar; burada seçici ve dal mantığı yanlış yazılırsa dize aramaları değil bu testler kırılır)
 */
type Spec = {
  SPLASH_INDEX: string;
  SPLASH_PAGE: string;
  kurulumEkrani: (page: never, asked: Promise<unknown>, viewport: string) => Promise<string>;
};
const uzaktan = (): Promise<Spec> => import(/* @vite-ignore */ new URL('e2e/uzaktan.mjs', root).href);

function sahteSayfa({ index = false, sayfa = false, durum = 'durum=yukleniyor asama=kurulum' }) {
  const bekleyen: string[] = [];
  const locator = (sel: string) => ({
    // "#acilis ya da .acilis--sayfa" birleşik seçicisi: ikisinden biri varsa görünür, yoksa zaman aşımı
    first: () => ({
      waitFor: async () => {
        bekleyen.push(sel);
        if (!index && !sayfa) throw new Error('locator.waitFor: Timeout 10000ms exceeded.');
      },
    }),
    count: async () => (sel.startsWith('#acilis') ? Number(index) : sel.startsWith('.acilis--sayfa') ? Number(sayfa) : 0),
  });
  return { bekleyen, page: { locator, evaluate: async () => durum } as never };
}

describe('Uzaktan e2e: kurulumEkrani davranışı (sahte sayfa)', () => {
  it("index.html'in ekranı tutuyorsa #acilis döner, not yazılmaz", async () => {
    const { kurulumEkrani, SPLASH_INDEX, SPLASH_PAGE } = await uzaktan();
    const log = vi.spyOn(console, 'log').mockImplementation(() => {});
    const { page, bekleyen } = sahteSayfa({ index: true });
    await expect(kurulumEkrani(page, Promise.resolve(), 'telefon')).resolves.toBe('#acilis');
    // Beklenen, iki ekranı birden kabul eden birleşik seçici (tek seçiciye bağlı kalan eski bekleme değil)
    expect(bekleyen).toEqual([`${SPLASH_INDEX}, ${SPLASH_PAGE}`]);
    expect(log).not.toHaveBeenCalled();
    log.mockRestore();
  });

  it("ekran oturumdan girişe geçişte kalkmışsa React'in eşi (.acilis--sayfa) döner ve devir 'not' satırıyla yazılır", async () => {
    const { kurulumEkrani } = await uzaktan();
    const log = vi.spyOn(console, 'log').mockImplementation(() => {});
    const { page } = sahteSayfa({ sayfa: true });
    await expect(kurulumEkrani(page, Promise.resolve(), 'koyu')).resolves.toBe('.acilis--sayfa');
    expect(log).toHaveBeenCalledTimes(1);
    expect(String(log.mock.calls[0][0])).toContain('not    uzaktan · koyu · kimlik › açılış');
    log.mockRestore();
  });

  it('kurulum sorusu sayfadan çıkmazsa ileti ekranın durumunu taşır', async () => {
    const { kurulumEkrani } = await uzaktan();
    const { page } = sahteSayfa({ durum: 'adres /giris, #acilis yok' });
    await expect(kurulumEkrani(page, Promise.reject(new Error('Timeout 20000ms exceeded')), 'telefon')).rejects.toThrow(
      'kurulum sorusu sayfadan çıkmadı (adres /giris, #acilis yok)',
    );
  });

  it('soru gitti ama hiçbir açılış ekranı görünmezse ileti ekranın durumunu taşır', async () => {
    const { kurulumEkrani } = await uzaktan();
    const { page } = sahteSayfa({ durum: '#acilis durum=hata asama=kurulum' });
    await expect(kurulumEkrani(page, Promise.resolve(), 'telefon')).rejects.toThrow(
      'kurulum beklemesinde açılış ekranı görünmedi (#acilis durum=hata asama=kurulum)',
    );
  });
});
