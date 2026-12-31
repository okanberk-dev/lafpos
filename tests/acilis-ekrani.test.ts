import { readFileSync } from 'node:fs';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { tr } from '@shared/dil';
import { type AppTheme, bootThemeFor, DISPLAY_CONFIG_KEY, KDS_THEME_PREF, resolveDark } from '../src/lib/bootDark';
import { acilisBicemi } from '../vite.config';

/**
 * Açılış ekranı (28 Kasım 2026, sahibin isteği: Uzaktan'ın adresine girerken "'AsilPOS yükleniyor' diyor; orayı
 * estetik ve yenilikçi şekilde aç"; DESIGN.md §3 "Açılış ekranı"). index.html'deki `#acilis` React'in kabının (#root)
 * üstünde durur, uygulama hazır olunca söner. Kendi satır içi biçemi ve betiğiyle JS ve biçem dosyası gelmeden çizilir;
 * dış kaynak yok. Durum satırı açılışın gerçek aşamasını yazar (src/lib/acilis.ts), 8 sn'de yavaş, 20 sn'de Yeniden
 * dene; dosya yüklenemezse hata. React'teki eşi (src/components/Acilis.tsx) aynı sınıflarla hata hâlini çizer.
 * Kasa programının Windows'taki açılış penceresi tests/masaustu-programi.test.ts'te
 */
const read = (p: string) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');
const html = read('index.html');
const between = (s: string, a: string, b: string) => {
  const i = s.indexOf(a);
  expect(i, a).toBeGreaterThanOrEqual(0);
  const j = s.indexOf(b, i + a.length);
  expect(j, b).toBeGreaterThan(i);
  return s.slice(i, j);
};
const style = between(html, '<style>', '</style>');
const script = between(html, '<script>', '</script>').slice('<script>'.length);
const body = between(html, '<body>', '</body>');
/** Biçemde bir kuralın gövdesi (seçici tam yazıldığı gibi) */
const rule = (selector: string) => between(style, `${selector} {`, '}');

// WCAG göreli parlaklık ve oran (saydam renk zeminle karıştırılır)
const rgb = (c: string): [number, number, number, number] => {
  const hex = /^#([0-9a-f]{6})$/i.exec(c);
  if (hex) return [0, 2, 4].map((i) => parseInt(hex[1]!.slice(i, i + 2), 16)).concat(1) as [number, number, number, number];
  const m = /^rgb\((\d+) (\d+) (\d+) \/ ([\d.]+)\)$/.exec(c);
  if (!m) throw new Error(`renk okunamadı: ${c}`);
  return [Number(m[1]), Number(m[2]), Number(m[3]), Number(m[4])];
};
const over = (top: string, under: string) => {
  const [r, g, b, a] = rgb(top);
  const [R, G, B] = rgb(under);
  return [r * a + R * (1 - a), g * a + G * (1 - a), b * a + B * (1 - a)];
};
const lum = (c: number[]) => {
  const f = (v: number) => ((v /= 255) <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
  return 0.2126 * f(c[0]!) + 0.7152 * f(c[1]!) + 0.0722 * f(c[2]!);
};
const ratio = (fg: string, bg: string) => {
  const [hi, lo] = [lum(over(fg, bg)), lum(over(bg, bg))].sort((a, b) => b - a);
  return (hi! + 0.05) / (lo! + 0.05);
};
/**
 * src/lib/acilis.ts tarayıcı modülü (DOM türleri): testler sunucunun tsconfig'iyle (DOM'suz) denetlenir, modül türsüz
 * yüklenir; kullanılan kadarı burada
 */
interface AcilisModulu {
  YAVAS_MS: number;
  YENIDEN_DENE_MS: number;
  acilisAcik(): boolean;
  acilisTut(): () => void;
  acilisAsama(a: string): void;
  acilisKapat(): void;
  kapatmayiPlanla(): void;
  asamaMetni(a: string, uzaktan?: boolean): string;
}
const ACILIS_MODULU = '../src/lib/acilis';
const acilisModulu = () => import(/* @vite-ignore */ ACILIS_MODULU) as Promise<AcilisModulu>;
const vars = (block: string) => Object.fromEntries([...block.matchAll(/(--a-[\w-]+): ([^;]+);/g)].map((m) => [m[1], m[2]!.trim()]));

describe('index.html açılış ekranı', () => {
  it("#root'un dışında, ondan önce: React kabı boş başlar; uygulama ikonu satır içi, dış kaynak yok", () => {
    expect(body.indexOf('<div id="acilis" class="acilis" data-durum="yukleniyor" style="--acilis-oran: 0.3">')).toBeGreaterThan(0);
    expect(body.indexOf('id="acilis"')).toBeLessThan(body.indexOf('<div id="root"></div>'));
    expect(body).toContain('<p class="acilis-ad">AsilPOS</p>');
    // Simge uygulama ikonunun kendisi (public/favicon.svg ve LafMark): aynı harf ve çekirdek yolları, krem harf ve marka
    // turuncusu çekirdek; karo LafTile'ın degradesi (--brand-tile: açıkta ve gecede ayrı ton, --a-karo)
    const ikon = read('public/favicon.svg');
    const yollar = [...ikon.matchAll(/ d="([^"]+)"/g)].map((m) => m[1]!);
    expect(yollar).toHaveLength(2);
    expect(body).toContain(`<svg class="acilis-harf" viewBox="0 0 1035.2 846" focusable="false"><path fill-rule="evenodd" fill="#fbf6f1" d="${yollar[0]}" /></svg>`);
    expect(body).toContain(`<svg class="acilis-cekirdek" viewBox="0 0 1035.2 846" focusable="false"><path fill-rule="evenodd" fill="#ff5a1f" d="${yollar[1]}" /></svg>`);
    expect(ikon).toContain('fill="#fbf6f1"');
    expect(ikon).toContain('fill="#ff5a1f"');
    const tiles = [...read('src/index.css').matchAll(/--brand-tile: (radial-gradient\([^;]+\));/g)].map((m) => m[1]);
    expect(tiles).toHaveLength(2);
    expect(rule('.acilis-marka')).toContain('background: var(--a-karo);');
    expect(vars(rule('.acilis'))['--a-karo'], 'açık karo').toBe(tiles[0]);
    expect(vars(between(style, "html[data-acilis='koyu'] #acilis,\n      html.dark .acilis {", '}'))['--a-karo'], 'gece karosu').toBe(tiles[1]);
    // Hiçbir şey dışarıdan yüklenmez: kaynak bağlantısı, yazı tipi ya da görsel yok; yazı sistemin yazısı
    expect(between(html, '<div id="acilis"', '<div id="root">')).not.toMatch(/\s(src|href|xlink:href)=/);
    expect(style).not.toMatch(/url\(|@import|@font-face|Inter/);
    expect(script).not.toMatch(/fetch|XMLHttpRequest|import\(|\.src\b/);
    // Sayfanın ana betiği hâlâ tek modül betiği (sayfa denetimi ve Windows CI onu okur)
    const etiketler = html.toLowerCase().split('<script').slice(1).map((t) => t.slice(0, t.indexOf('>') + 1));
    expect(etiketler).toEqual(['>', ' type="module" src="/src/main.tsx">']);
  });

  it('ekran okuyucuya tek bildirim: görünen satırlar gizli, tek durum bölgesi ("AsilPOS açılıyor"); hata uyarı bölgesinde', () => {
    const alt = between(body, '<div class="acilis-alt">', '<div id="root">');
    expect(alt).toContain('<div class="acilis-cizgi" aria-hidden="true">');
    expect(alt).toContain('<p class="acilis-asama" aria-hidden="true">Uygulama yükleniyor</p>');
    expect(alt).toContain('<p class="acilis-yavas" aria-hidden="true">Bağlantı yavaş, bekleniyor</p>');
    expect(alt).toContain('<div class="acilis-uyari" role="alert"></div>');
    expect(alt).toContain('<button type="button" class="acilis-dugme">Yeniden dene</button>');
    expect(alt).toContain('<p class="acilis-sr" role="status">AsilPOS açılıyor</p>');
    expect(alt.match(/role="status"/g)).toHaveLength(1);
    expect(between(body, '<div class="acilis-marka"', '</div>')).toContain('aria-hidden="true"');
    // Uzun tire yok (arayüz metni kuralı)
    expect(html).not.toMatch(/[–—]/);
  });

  it('zemin ilk karede uygulamanın zemini (iki tema); renkler iki temada okunur (AA), düğme 44 px', () => {
    const keel = read('src/styles/keel.css');
    const canvas = [...keel.matchAll(/--k-canvas: (#\w+);/g)].map((m) => m[1]);
    expect(canvas).toEqual(['#fcfcfa', '#050607']);
    const acik = vars(rule('.acilis'));
    const koyu = vars(between(style, "html[data-acilis='koyu'] #acilis,\n      html.dark .acilis {", '}'));
    expect(acik['--a-zemin']).toBe(canvas[0]);
    expect(koyu['--a-zemin']).toBe(canvas[1]);
    // Betik karar veremezse cihazın teması; aynı değerler
    expect(vars(between(style, 'html:not([data-acilis]) #acilis {', '}'))).toEqual(koyu);
    expect(rule('.acilis')).toContain('background: var(--a-zemin);');
    expect(rule('.acilis')).not.toContain('animation');
    for (const [ad, t] of Object.entries({ acik, koyu })) {
      const z = t['--a-zemin']!;
      // Ad ve başlık mürekkep, durum ve açıklama soluk, yavaş satırı gövde: metin 4.5:1
      for (const k of ['--a-murekkep', '--a-govde', '--a-soluk']) expect(ratio(t[k]!, z), `${ad} ${k}`).toBeGreaterThanOrEqual(4.5);
      expect(ratio(t['--a-dugme-yazi']!, t['--a-dugme']!), `${ad} düğme`).toBeGreaterThanOrEqual(4.5);
      // İlerleme çizgisi ve odak halkası: arayüz öğesi 3:1 (çizgi izinde ve zeminde)
      expect(ratio(t['--a-dolgu']!, z), `${ad} çizgi`).toBeGreaterThanOrEqual(3);
      expect(ratio(t['--a-dolgu']!, over(t['--a-iz']!, z).map((v) => Math.round(v).toString(16).padStart(2, '0')).reduce((a, b) => a + b, '#')), `${ad} çizgi izde`).toBeGreaterThanOrEqual(3);
      expect(ratio(t['--a-odak']!, z), `${ad} odak`).toBeGreaterThanOrEqual(3);
    }
    expect(rule('.acilis-dugme')).toContain('min-height: 2.75rem;');
    expect(rule('.acilis-dugme:focus-visible')).toContain('outline: 2px solid var(--a-odak);');
    // Tarayıcının çubuğu koyu açılışta da zeminin renginde
    expect(script).toContain("if (koyu && renk) renk.setAttribute('content', '#050607');");
  });

  it('tek açılış anı: 140 ms sonra, yalnız saydamlık ve konum (betik çalışırken de akar); hareket azaltmada yok', () => {
    for (const [sel, ad, gecikme] of [
      ['.acilis-marka', 'acilis-karo', '0.14s'],
      ['.acilis-cekirdek', 'acilis-damla', '0.36s'],
      ['.acilis-ad', 'acilis-yuksel', '0.24s'],
      ['.acilis-alt', 'acilis-gor', '0.4s'],
    ] as const) {
      expect(style, sel).toMatch(new RegExp(`\\${sel} \\{\\s+animation: ${ad} [\\d.]+s [^;]* calc\\(var\\(--acilis-gecikme, 0s\\) \\+ ${gecikme.replace('.', '\\.')}\\) both;`));
    }
    // Kare kareleri yalnız opacity ve transform (bileşim katmanında; SVG çizimi ya da genişlik yok)
    const kareler = [...style.matchAll(/@keyframes [\w-]+ \{([\s\S]*?)\n {6}\}/g)].map((m) => m[1]!);
    expect(kareler.length).toBe(5);
    for (const k of kareler) for (const [, ozellik] of k.matchAll(/([\w-]+):/g)) expect(['opacity', 'transform']).toContain(ozellik);
    // Çizgi aşamaya geçişle dolar (transform), ışığı sonsuz ama yalnız süs; geçişler listelenmiş (all yok)
    expect(rule('.acilis-cizgi > span')).toContain('transform: scaleX(var(--acilis-oran, 0.3));');
    expect(style).not.toMatch(/transition: all/);
    const azalt = between(style, '@media (prefers-reduced-motion: reduce) {', '/* index.html');
    expect(azalt).toContain('transition: none !important;');
    expect(azalt).toContain('animation: acilis-gor 1ms calc(var(--acilis-gecikme, 0s) + 0.14s) both !important;');
    expect(azalt).toMatch(/\.acilis-cizgi::after \{\s+display: none;/);
    // Uygulamanın eşi index.html'in ekranını devralırken hareket etmez; girişten sonra geç belirir
    expect(style).toMatch(/\.acilis--hemen :is\(\.acilis-marka, \.acilis-cekirdek, \.acilis-ad, \.acilis-alt\) \{\s+animation: none !important;/);
    expect(rule('.acilis--gec')).toContain('--acilis-gecikme: 0.16s;');
    // Söner: tıklamalar hemen uygulamaya geçer
    expect(rule(".acilis[data-durum='bitti']")).toMatch(/opacity: 0;\s+pointer-events: none;/);
  });

  it('alçak ekranda küçülür, yazı ölçeği büyüyünce taşmaz (rem, kayan ekran, ortalama kırpmaz)', () => {
    expect(rule('.acilis')).toContain('overflow: auto;');
    expect(rule('.acilis')).toContain('display: flex;');
    // Ortalamayı otomatik kenar yapar: içerik ekrandan uzunsa üstü kesilmez, kayar
    expect(rule('.acilis-govde')).toContain('margin: auto;');
    expect(style).toMatch(/@media \(max-height: 30rem\) \{\s+\.acilis \{\s+--karo: 3\.75rem;/);
    for (const sel of ['.acilis-ad', '.acilis-asama', '.acilis-baslik']) expect(rule(sel), sel).toMatch(/font-size: [\d.]+rem;/);
    expect(style).toMatch(/\.acilis-metin \{\s+max-width: 32ch;[^}]*font-size: 0\.875rem;/);
    expect(rule('.acilis')).toContain('env(safe-area-inset-top)');
  });

  it('yavaş ve hatalı açılış: 8 sn ve 20 sn (acilis.ts ile aynı), betik ya da biçem yüklenemezse ne olduğu ve Yeniden dene', async () => {
    const { YAVAS_MS, YENIDEN_DENE_MS } = await acilisModulu();
    expect(script).toContain(`}, kalan(${YAVAS_MS}));`);
    expect(script).toContain(`}, kalan(${YENIDEN_DENE_MS}));`);
    expect(script).toContain("s.textContent = 'Bağlantı yavaş, bekleniyor';");
    expect(script).toContain("if (t.tagName !== 'SCRIPT' && !(t.tagName === 'LINK' && /^(stylesheet|preload|modulepreload)$/.test(t.rel))) return;");
    expect(script).toContain("satir('acilis-baslik', 'AsilPOS açılamadı');");
    expect(script).toContain("satir('acilis-metin', 'Program dosyaları yüklenemedi; bağlantıyı kontrol edip yeniden deneyin');");
    expect(script).toContain("if (t && t.closest && t.closest('#acilis .acilis-dugme')) location.reload();");
    // Hata hâlinde çizgi ve durum satırı çekilir, düğme görünür; 20 sn'de düğme ikincil (kenarlı)
    expect(style).toMatch(/\.acilis\[data-durum='hata'\] :is\(\.acilis-cizgi, \.acilis-asama, \.acilis-yavas\) \{\s+display: none;/);
    expect(style).toContain(".acilis[data-yavas='2']:not([data-durum='hata']) .acilis-dugme {");
    // Görünmeyen satır görünmez (taramanın okunurluk denetimi saydam yazıyı okunmaz sayar): visibility ile gizli
    expect(rule('.acilis-yavas')).toContain('visibility: hidden;');
  });

  it('React ilk çizimde #root\'a yazar (hydrate değil); bekleyen yerler açılış ekranını tutar, kökte gözcü', () => {
    const main = read('src/main.tsx');
    expect(main).toContain("const root = createRoot(document.getElementById('root')!);");
    expect(main).not.toMatch(/hydrateRoot|PageLoading/);
    expect(main).toContain('<AcilisGozcu />');
    // Demo ve Uzaktan beklerken kap boş: açılış ekranı aşamayı söyler
    expect(main).toContain("acilisAsama('demo');");
    expect(main).toContain("acilisAsama('kurulum');");
    const app = read('src/App.tsx');
    expect(app).toContain('if (!ready) return <AcilisBekle asama="oturum" />;');
    expect(app).toContain('if (boot.isLoading) return <AcilisBekle asama="veri" />;');
    // Başlık hatanın sınıfından (28 Aralık 2026), kodsuz hatada eski başlık; ekranın dilinde sözlükten (KS04)
    expect(app).toMatch(/<AcilisEkrani\s+hata=\{\{\s+baslik: subesiz \? t\('uzaktan\.subesiz'\) : \(h\.baslik \?\? t\('acilis\.sunucuYok'\)\),/);
    expect(tr['acilis.sunucuYok']).toBe('Sunucuya bağlanılamadı');
    expect(app).not.toContain('AsilPOS açılıyor');
    expect(read('src/pages/RemoteLoginPage.tsx')).toContain("return <AcilisBekle asama={setup.isPending ? 'kurulum' : 'oturum'} />;");
    // Demonun hata ekranı da ekranın dilinde (KS34); Türkçesi eski metin
    expect(read('src/demo/DemoBar.tsx')).toMatch(/<AcilisEkrani\s+hata=\{\{\s+baslik: t\('demo\.acilamadi'\),/);
    expect(tr['demo.acilamadi']).toBe('Demo açılamadı');
    // İlk ekranın parçası ve verisi (Suspense, sayfanın PageLoading'i) açılış ekranı duruyorken onu tutar
    expect(read('src/components/ui/misc.tsx')).toContain("if (useAcilisTut('ekran')) return null;");
    // Yönlendirme karesi de tutar (titreme yok): App.tsx'te her yönlendirme `Yonlendir`den geçer; tutucu ekran kalktıysa
    // hiçbir şey çizmez (AcilisBekle gibi açılış ekranını yeniden göstermez)
    expect(app.match(/<Navigate\b/g)?.length).toBe(1);
    expect(app).toMatch(/function Yonlendir\(props: NavigateProps\) \{\s+return \(\s+<>\s+<Navigate \{\.\.\.props\} \/>\s+<AcilisYonlendirme \/>/);
    expect(app).toContain('return <Yonlendir to="/giris" replace state={{ from: location.pathname }} />;');
    expect(app).toContain('<Route path="/" element={<Yonlendir to={home} replace />} />');
    expect(read('src/components/Acilis.tsx')).toMatch(/export function AcilisYonlendirme\(\) \{\s+useAcilisTut\(\);\s+return null;\s+\}/);
  });

  it('React\'teki eş aynı yapı: sınıfları index.html\'in biçeminde, karo aynı yollar', () => {
    const tsx = read('src/components/Acilis.tsx');
    const siniflar = new Set([...tsx.matchAll(/className=(?:"([^"]+)"|\{cn\(([^)]*)\))/g)].flatMap((m) => (m[1] ?? m[2]!.match(/'[^']+'/g)!.join(' ').replaceAll("'", '')).split(/\s+/)));
    expect(siniflar.size).toBeGreaterThan(12);
    for (const s of siniflar) expect(style, s).toContain(`.${s}`);
    expect(tsx).toContain('<path fillRule="evenodd" fill="#fbf6f1" d={LETTERS} />');
    expect(tsx).toContain('<path fillRule="evenodd" fill="#ff5a1f" d={BEAN} />');
    expect(tsx).toContain('<p className="acilis-sr" role="status">');
    expect(tsx).toContain('<div className="acilis-uyari" role="alert">');
  });

  it('derlemede biçem dosyası ilk çizimi bekletmez (önden yüklenir, yüklenince uygulanır)', () => {
    const p = acilisBicemi();
    const t = p.transformIndexHtml as { order: string; handler: (h: string) => string };
    expect(t.order).toBe('post');
    const once = '<script type="module" crossorigin src="/assets/index-A1.js"></script>\n<link rel="stylesheet" crossorigin href="/assets/index-B2.css">';
    expect(t.handler(once)).toBe(`<script type="module" crossorigin src="/assets/index-A1.js"></script>\n<link rel="preload" as="style" crossorigin href="/assets/index-B2.css" onload="this.onload=null;this.rel='stylesheet'">`);
    expect(t.handler('<link rel="stylesheet" crossorigin href="/demo/assets/index-C3.css">')).toContain('href="/demo/assets/index-C3.css" onload=');
    // Simgeler ve bildirim dosyası dokunulmaz
    expect(t.handler('<link rel="icon" href="/favicon.ico" />')).toBe('<link rel="icon" href="/favicon.ico" />');
  });

  it('koyu tema: açılış ekranının rengi uygulamanın ilk karesiyle aynı karar (theme.ts, bootDark.ts)', () => {
    const tema = between(script, '(function () {', '      // Yavaş ve hatalı açılış');
    const run = (o: { path: string; search?: string; store?: Record<string, string>; sys?: boolean; storageFails?: boolean }) => {
      const attrs: Record<string, string> = {};
      const meta: Record<string, string> = {};
      const doc = {
        documentElement: { setAttribute: (k: string, v: string) => (attrs[k] = v) },
        querySelector: (s: string) => (s === 'meta[name="theme-color"]' ? { setAttribute: (k: string, v: string) => (meta[k] = v) } : null),
      };
      const ls = {
        getItem: (k: string) => {
          if (o.storageFails) throw new Error('SecurityError');
          return o.store?.[k] ?? null;
        },
      };
      new Function('document', 'location', 'localStorage', 'matchMedia', tema)(doc, { pathname: o.path, search: o.search ?? '' }, ls, () => ({ matches: !!o.sys }));
      expect(meta.content, 'tarayıcı çubuğu').toBe(attrs['data-acilis'] === 'koyu' ? '#050607' : undefined);
      return attrs['data-acilis'];
    };
    let n = 0;
    const paths = ['/', '/giris', '/masalar', '/kasa/', '/mutfak', '/mutfak/', '/cagri', '/musteri-ekrani', '/demo/', '/demo/musteri-ekrani', '/demo/mutfak', '/yonetim/musteri-ekrani'];
    for (const path of paths) {
      for (const search of ['', '?tema=acik', '?ekran=kasa&tema=acik', '?ekran=kasa']) {
        for (const theme of [null, 'acik', 'koyu', 'sistem', 'bozuk']) {
          for (const sys of [false, true]) {
            for (const kds of [null, 'acik', 'koyu']) {
              for (const display of [null, 'porselen', 'gece']) {
                const store: Record<string, string> = {};
                if (theme) store['asilpos.theme'] = theme;
                if (kds) store[`asilpos.pref.${KDS_THEME_PREF}`] = JSON.stringify(kds);
                if (display) store[DISPLAY_CONFIG_KEY] = JSON.stringify({ theme: display });
                // Uygulamanın kararı (main.tsx initTheme: yol demo öneki atılmış, theme.ts read, readKdsTheme, readDisplayTheme)
                const appPath = path.replace(/^\/demo(?=\/|$)/, '') || '/';
                const appTheme: AppTheme = theme === 'acik' || theme === 'koyu' || theme === 'sistem' ? theme : 'sistem';
                const force = bootThemeFor(appPath, search, kds === 'acik' ? 'acik' : 'koyu', display);
                const want = resolveDark(appTheme, force, sys) ? 'koyu' : 'acik';
                expect(run({ path, search, store, sys }), JSON.stringify({ path, search, theme, sys, kds, display })).toBe(want);
                n++;
              }
            }
          }
        }
      }
    }
    expect(n).toBeGreaterThan(2000);
    // Depolama açılmazsa (gizli pencere, engelli site verisi) karar cihazın temasıyla verilir, hata atılmaz
    expect(run({ path: '/', storageFails: true, sys: true })).toBe('koyu');
    expect(run({ path: '/', storageFails: true, sys: false })).toBe('acik');
    expect(run({ path: '/musteri-ekrani', storageFails: true })).toBe('koyu');
  });
});

/**
 * src/lib/acilis.ts: bekleyen varken ekran kalmaz mı, sonuncusu kalkınca bir kare sonra söner mi, aşama geri gider mi.
 * Sahte belge: yalnız modülün dokunduğu kadar
 */
describe('açılış ekranını tutma ve kaldırma', () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.resetModules();
  });

  async function kur({ bicem = true, azalt = false } = {}) {
    vi.useFakeTimers();
    vi.resetModules();
    const satir = { textContent: 'Uygulama yükleniyor' };
    const ozellik: Record<string, string> = { '--acilis-oran': '0.3' };
    const durum = { bicem, silindi: false };
    const el = {
      dataset: { durum: 'yukleniyor' } as Record<string, string>,
      style: { getPropertyValue: (k: string) => ozellik[k] ?? '', setProperty: (k: string, v: string) => (ozellik[k] = v) },
      querySelector: (s: string) => (s === '.acilis-asama' ? satir : null),
      addEventListener: () => {},
      remove: () => (durum.silindi = true),
    };
    vi.stubGlobal('document', { getElementById: (id: string) => (id === 'acilis' && !durum.silindi ? el : null), documentElement: {}, visibilityState: 'visible' });
    vi.stubGlobal('getComputedStyle', () => ({ getPropertyValue: (k: string) => (k === '--k-canvas' && durum.bicem ? '#ffffff' : '') }));
    vi.stubGlobal('matchMedia', () => ({ matches: azalt }));
    vi.stubGlobal('requestAnimationFrame', (f: () => void) => setTimeout(f, 16));
    const m = await acilisModulu();
    return { m, el, satir, ozellik, durum };
  }

  it('bekleyen varken kalır; sonuncusu bırakınca bir kare sonra söner (çizgi dolar), sonra silinir', async () => {
    const { m, el, durum, ozellik } = await kur();
    expect(m.acilisAcik()).toBe(true);
    const a = m.acilisTut();
    const b = m.acilisTut();
    a();
    a(); // ikinci bırakma sayılmaz
    await vi.advanceTimersByTimeAsync(100);
    expect(el.dataset.durum).toBe('yukleniyor');
    // Aynı anda biten ve başlayan bekleme: arada kapanmaz
    b();
    const c = m.acilisTut();
    await vi.advanceTimersByTimeAsync(100);
    expect(el.dataset.durum).toBe('yukleniyor');
    c();
    await vi.advanceTimersByTimeAsync(40);
    expect(el.dataset.durum).toBe('bitti');
    expect(ozellik['--acilis-oran']).toBe('1');
    expect(m.acilisAcik()).toBe(false);
    await vi.advanceTimersByTimeAsync(700);
    expect(durum.silindi).toBe(true);
    // Kalktıktan sonra tutmak ekranı geri getirmez
    m.acilisTut()();
    expect(m.acilisAcik()).toBe(false);
  });

  it('hareket azaltmada hemen silinir; biçem yerine oturmadan kalkmaz', async () => {
    const { m, durum, el } = await kur({ bicem: false, azalt: true });
    m.kapatmayiPlanla();
    await vi.advanceTimersByTimeAsync(500);
    expect(el.dataset.durum).toBe('yukleniyor');
    durum.bicem = true;
    await vi.advanceTimersByTimeAsync(60);
    expect(durum.silindi).toBe(true);
  });

  it('aşama durum satırını ve çizgiyi yazar, çizgi geri gitmez; hata gösteren ekran kalkmaz', async () => {
    const { m, el, satir, ozellik } = await kur();
    m.acilisAsama('veri');
    expect(satir.textContent).toBe('Menü ve masalar alınıyor');
    expect(el.dataset.asama).toBe('veri');
    expect(ozellik['--acilis-oran']).toBe('0.7');
    m.acilisAsama('oturum');
    expect(satir.textContent).toBe('Oturum açılıyor');
    expect(ozellik['--acilis-oran']).toBe('0.7');
    expect(m.asamaMetni('veri', true)).toBe('Kafenin son durumu alınıyor');
    el.dataset.durum = 'hata';
    m.acilisKapat();
    expect(m.acilisAcik()).toBe(true);
    m.acilisAsama('ekran');
    expect(satir.textContent).toBe('Oturum açılıyor');
  });
});
