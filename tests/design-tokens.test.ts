import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { tr } from '@shared/dil';
import { kaynakTr } from './kaynak-tr';

/**
 * Renk değerlerinin erişilebilirliği (WCAG 2.2): okunan metin zeminde en az 4.5:1, alan kenarı ve odak halkası 3:1.
 * Değerler src/index.css'ten okunur. Kasa ekranları ve yönetim paneli aynı değerleri kullanır (AsilPOS turuncusu ve
 * gecesi, 29 Kas 2026; açık `:root`, koyu `.dark`; DESIGN.md §0 "Renk sistemi"); ortak adlar (`--bg`, `--ink`...)
 * `--admin-*`'e bağlanır. Turuncu iki belirteçtir: `--admin-primary` dolgu ve grafik nesnesi (3:1), `--admin-primary-ink`
 * yazı ve bağlantı (4.5:1). Test düşerse değeri düzelt, eşiği gevşetme.
 */
const css = readFileSync(join(__dirname, '../src/index.css'), 'utf8');

function block(selector: string): Record<string, string> {
  const start = css.indexOf(`${selector} {`);
  if (start < 0) throw new Error(`index.css'te ${selector} yok`);
  const body = css.slice(start, css.indexOf('}', start));
  const vars: Record<string, string> = {};
  for (const m of body.matchAll(/--([\w-]+):\s*([^;]+);/g)) vars[m[1]] = m[2].trim();
  return vars;
}

function luminance(hex: string): number {
  const h = hex.replace('#', '');
  const [r, g, b] = [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16) / 255).map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

export function contrast(a: string, b: string): number {
  const [x, y] = [luminance(a), luminance(b)].sort((p, q) => q - p);
  return (x + 0.05) / (y + 0.05);
}

/** var(--x) zincirini aynı blok ya da taban blok içinde çözer */
function resolver(...layers: Record<string, string>[]) {
  const get = (name: string): string => {
    for (const l of layers) {
      const v = l[name];
      if (!v) continue;
      const ref = v.match(/^var\(--([\w-]+)\)$/);
      return ref ? get(ref[1]) : v;
    }
    throw new Error(`--${name} tanımsız`);
  };
  return get;
}

const posLight = resolver(block(':root'));
const posDark = resolver(block('.dark'), block(':root'));
const adminLight = posLight;
const adminDark = posDark;

describe('kasa ekranları (AsilPOS Sahne)', () => {
  for (const [name, get] of [
    ['açık', posLight],
    ['koyu', posDark],
  ] as const) {
    it(`${name}: metin zeminde ve yüzeyde okunur`, () => {
      for (const text of ['ink', 'ink-2', 'muted']) {
        for (const ground of ['bg', 'surface']) expect(contrast(get(text), get(ground)), `${text}/${ground}`).toBeGreaterThanOrEqual(4.5);
      }
      // Turuncu yazı (text-primary-ink) zeminde ve kartta okunur; turuncu dolgunun (bg-primary) küçük yazısı mürekkep
      for (const ground of ['bg', 'surface']) expect(contrast(get('primary-ink'), get(ground)), `turuncu yazı/${ground}`).toBeGreaterThanOrEqual(4.5);
      expect(contrast(get('admin-on-primary-small'), get('primary')), 'turuncu dolgunun küçük yazısı').toBeGreaterThanOrEqual(4.5);
    });
  }
});

describe('yönetim paneli (AsilPOS Sahne)', () => {
  const tones = [
    ['primary-ink', 'primary-soft'],
    ['blue', 'blue-soft'],
    ['success', 'success-soft'],
    ['warning', 'warning-soft'],
    ['danger-ink', 'danger-soft'],
    ['info', 'info-soft'],
    ['accent-ink', 'accent-soft'],
    ['text-soft', 'neutral-soft'],
    ['hue-blue', 'hue-blue-soft'],
    ['hue-amber', 'hue-amber-soft'],
    ['hue-rose', 'hue-rose-soft'],
    ['hue-violet', 'hue-violet-soft'],
    ['hue-green', 'hue-green-soft'],
    ['partial', 'partial-soft'],
  ] as const;

  for (const [name, get] of [
    ['açık', adminLight],
    ['koyu', adminDark],
  ] as const) {
    it(`${name}: metin gri zeminde, kartta ve kuyuda okunur`, () => {
      for (const text of ['admin-text', 'admin-text-soft', 'admin-text-mute']) {
        // Sahne (gri ve sol sütun) de okunan metnin zemini: durum cümlesi, numaralı menü, büyük sayıların etiketi
        for (const ground of ['admin-bg', 'admin-stage', 'admin-surface', 'admin-surface-2', 'admin-panel']) expect(contrast(get(text), get(ground)), `${text}/${ground}`).toBeGreaterThanOrEqual(4.5);
      }
    });
    it(`${name}: ana eylem (mürekkep hap) ve ok halkası seçilir`, () => {
      // Halka mürekkep düğmenin üstünde 3:1 (grafik nesne), halkadaki ok halkanın üstünde 3:1
      expect(contrast(get('ok-ring'), get('admin-ink-fill')), 'halka düğmede').toBeGreaterThanOrEqual(3);
      expect(contrast(get('ok-arrow'), get('ok-ring')), 'ok halkada').toBeGreaterThanOrEqual(3);
      // Zamanı daralan (turuncu yazı tonu): yumuşak zemininde ve sahnede okunur
      expect(contrast(get('admin-signal'), get('admin-signal-soft')), 'zamanı daralan yumuşak zeminde').toBeGreaterThanOrEqual(4.5);
      expect(contrast(get('admin-signal'), get('admin-stage')), 'zamanı daralan sahnede').toBeGreaterThanOrEqual(4.5);
      expect(contrast(get('admin-signal'), get('admin-surface')), 'zamanı daralan yaprakta').toBeGreaterThanOrEqual(4.5);
    });
    it(`${name}: birincil (marka turuncusu) dolguda ve grafikte, turuncu yazı ayrı tonda`, () => {
      // Dolgunun üstündeki küçük etiket mürekkep (4.5:1); beyaz yalnız iri ya da kalın etikette (WCAG iri metin, 3:1)
      expect(contrast(get('admin-on-primary-small'), get('admin-primary')), 'küçük etiket').toBeGreaterThanOrEqual(4.5);
      expect(contrast(get('admin-on-primary'), get('admin-primary')), 'iri ya da kalın etiket').toBeGreaterThanOrEqual(3);
      // Dolgu ve grafik nesnesi (ilerleme, anahtar, nokta, grafik vurgusu) kartta ve zeminde 3:1
      for (const ground of ['admin-surface', 'admin-bg', 'admin-stage']) expect(contrast(get('admin-primary'), get(ground)), `dolgu/${ground}`).toBeGreaterThanOrEqual(3);
      // Turuncu yazı ve bağlantı her yüzeyde 4.5:1 (sis ve kâğıt yüzeyde, yumuşak turuncunun üstüne gelme tonunda da)
      for (const ground of ['admin-surface', 'admin-bg', 'admin-stage', 'admin-surface-2', 'admin-panel', 'admin-primary-soft', 'admin-primary-soft-hover'])
        expect(contrast(get('admin-primary-ink'), get(ground)), `turuncu yazı/${ground}`).toBeGreaterThanOrEqual(4.5);
    });
    it(`${name}: her durum tonu ve grup rengi kendi açık zemininde AA`, () => {
      for (const [fg, bg] of tones) expect(contrast(get(`admin-${fg}`), get(`admin-${bg}`)), `${fg}/${bg}`).toBeGreaterThanOrEqual(4.5);
    });
    it(`${name}: boş alanın kenarı kartta bulunur (3:1)`, () => {
      expect(contrast(get('admin-border-field'), get('admin-surface'))).toBeGreaterThanOrEqual(3);
    });
    it(`${name}: odak halkası (turuncu) kartta ve zeminde seçilir (3:1)`, () => {
      for (const ground of ['admin-surface', 'admin-bg', 'admin-stage', 'admin-surface-2', 'admin-panel']) expect(contrast(get('focus'), get(ground)), ground).toBeGreaterThanOrEqual(3);
    });
    it(`${name}: mürekkep düğme (ödeme) ve pirinç dolgu okunur`, () => {
      expect(contrast(get('admin-on-ink'), get('admin-ink-fill')), 'mürekkep düğme').toBeGreaterThanOrEqual(4.5);
      expect(contrast(get('admin-gold-ink'), get('admin-gold-fill')), 'pirinç dolgu').toBeGreaterThanOrEqual(4.5);
      expect(contrast(get('admin-gold'), get('admin-bg')), 'altın metin').toBeGreaterThanOrEqual(4.5);
    });
    it(`${name}: durum mavisi kartta okunur ("barda", hazırlanıyor)`, () => {
      expect(contrast(get('admin-blue'), get('admin-surface'))).toBeGreaterThanOrEqual(4.5);
      expect(contrast(get('admin-blue'), get('admin-bg'))).toBeGreaterThanOrEqual(4.5);
    });
  }

  it('kasa ekranlarının kimliği (29 Kas 2026): sis beyazı zemin, mürekkep, marka turuncusu; gecede aynı turuncu', () => {
    expect(posLight('bg')).toBe('#fcfcfa');
    expect(posLight('primary')).toBe('#ff5a1f');
    expect(posLight('ink')).toBe('#0d1012');
    expect(posDark('bg')).toBe('#050607');
    expect(posDark('primary')).toBe('#ff5a1f');
  });

  it('AsilPOS paleti (DESIGN.md §0 "Renk sistemi"; 29 Kas 2026): sis beyazı zemin, beyaz kart, mürekkep eylem, turuncu vurgu, canlı durum renkleri', () => {
    // Üst çubuk ve sahne tek zeminde; zemin sis beyazı (sahibin seçimi: "mist, noktasız"), kart beyaz (tonla ve saç teliyle
    // ayrılır), ikincil yüzey sis, kuyu kâğıt
    expect(adminLight('admin-bg')).toBe('#fcfcfa');
    expect(contrast(adminLight('admin-bg'), adminLight('admin-surface')), 'kart zeminden bir ton açık').toBeGreaterThan(1.02);
    expect(adminLight('admin-stage')).toBe(adminLight('admin-bg'));
    expect(adminLight('admin-surface')).toBe('#ffffff');
    expect(adminLight('admin-surface-2')).toBe('#fafaf7');
    expect(adminLight('admin-panel')).toBe('#eef0ec');
    expect(adminLight('admin-border')).toBe('#e9e9ea');
    expect(adminLight('admin-primary')).toBe('#ff5a1f');
    expect(adminLight('admin-primary-hover')).toBe('#f04e14');
    expect(adminLight('admin-primary-ink')).toBe('#bf3908');
    expect(adminLight('admin-text')).toBe('#0d1012');
    expect(adminLight('admin-text-soft')).toBe('#3b423e');
    expect(adminLight('admin-text-mute')).toBe('#5b6560');
    // AsilPOS Keel (22 Kas 2026): ana eylem ve seçim mürekkep dolgu (Keel'in koyu düğmesi); marka ok halkasında turuncu
    expect(adminLight('admin-ink-fill')).toBe('#0d1012');
    expect(adminLight('ok-ring')).toBe('#ff5a1f');
    expect(posDark('admin-ink-fill')).toBe('#ffffff');
    // Yan menü açık temada açık ve ferah (sahibin isteği, 29 Kas 2026: "sidebar da açık renk … daha ferah olur açık
    // temada"): kartın beyazı, saç teli; gecede mürekkep panel kalır. Degrade yok. Seçili ekranda zemin yok (aynı gün:
    // "tıklayınca işaretin rengini değiştir, arka planı öyle yapma"): ikon marka turuncusu, ad mürekkep (gecede beyaz)
    expect(adminLight('rail-bg')).toBe('#ffffff');
    expect(adminLight('rail')).toBe(adminLight('admin-surface'));
    expect(css).toMatch(/--rail-line:\s*var\(--k-card-line\);/);
    expect(css).not.toMatch(/--rail-active-bg:/);
    expect(adminLight('rail-active-ink')).toBe('#0d1012');
    expect(adminLight('rail-active-icon')).toBe('#ff5a1f');
    expect(adminLight('rail-active-icon')).toBe(adminLight('admin-primary'));
    expect(posDark('rail-active-ink')).toBe('#ffffff');
    expect(posDark('rail-active-icon')).toBe('#ff5a1f');
    expect(posDark('rail-bg')).toBe('#0d1012');
    expect(css.match(/--rail-bg:\s*#0d1012;/g)?.length).toBe(1);
    // Zamanı daralan: markanın turuncusu (yazı tonu); ahududu tehlikenin pembe kırmızısıyla karışıyordu
    expect(adminLight('admin-signal')).toBe(adminLight('admin-primary-ink'));
    expect(posDark('admin-signal')).toBe(posDark('admin-primary-ink'));
    // Dolu masa marka turuncusunun derin degradesi: beyaz yazı en açık durakta da 4.5:1
    expect(css).toMatch(/--table-busy:\s*linear-gradient\(155deg, #d6410b/);
    for (const stop of ['#d6410b', '#c23a08', '#9f2f05', '#c93d09', '#ab3306']) expect(contrast('#ffffff', stop), `dolu masada beyaz yazı ${stop}`).toBeGreaterThanOrEqual(4.5);
    // Masa kartının işaretleri: hesap hapının yazısı beyaz hapta, hazır hapının koyu yeşili beyaz hapta 4.5:1
    expect(contrast(adminLight('table-flag-ink'), adminLight('table-flag')), 'hesap hapı').toBeGreaterThanOrEqual(4.5);
    expect(contrast(adminLight('table-ready-ink'), '#ffffff'), 'hazır hapı').toBeGreaterThanOrEqual(4.5);
    // Alanın kenarı kartta 3:1'in üstünde (3.4:1)
    expect(adminLight('admin-border-field')).toBe('#868c88');
    expect(adminLight('admin-blue')).toBe('#2459e0');
    expect(adminLight('admin-gold-fill')).toBe('#f2c94c');
    expect(adminLight('admin-bordo')).toBe('#9d2543');
    // Durum renkleri: başarı yeşil kalır; tehlike pembeye kayan kırmızı ve uyarı sarı (ikisi de turuncuyla karışmaz)
    expect(adminLight('admin-success')).toBe('#0f7a45');
    expect(adminLight('admin-danger')).toBe('#d11a3f');
    expect(adminLight('admin-warning')).toBe('#8a5a00');
    expect(adminLight('admin-info')).toBe('#0b6f8a');
    // Marka karosu (uygulama ikonu): gece zemini
    expect(css).toMatch(/--brand-tile:\s*radial-gradient\([^;]*#2a2f33[^;]*#0d1012[^;]*#050607/);
  });

  it('yazı: panodaki gibi Inter (değişken ağırlık ve optik boy), pakette; dış kaynaktan yazı yok (operatör, 20 Kas 2026)', () => {
    expect(css).toMatch(/--font-sans:\s*'Inter',/);
    expect(css).toMatch(/--font-headline:\s*'Inter',/);
    expect(css).toContain('@fontsource-variable/inter/files/inter-latin-opsz-normal.woff2');
    // Türkçe harfler (ğ, ş, İ) ve ₺ (U+20BA) latin-ext dosyasında
    const ext = css.slice(css.indexOf('@fontsource-variable/inter/files/inter-latin-ext-opsz-normal.woff2'));
    expect(ext.slice(0, ext.indexOf('}'))).toMatch(/U\+0100-02BA[\s\S]*U\+20AD-20C0/);
    expect(css).toMatch(/h1,\s*h2,\s*h3 \{[^}]*font-family: var\(--font-headline\)/);
    expect(css).not.toMatch(/fonts\.googleapis|fonts\.gstatic|@fontsource\/poppins|@fontsource-variable\/gabarito/i);
    const pkg = JSON.parse(readFileSync(join(__dirname, '../package.json'), 'utf8')) as { dependencies: Record<string, string> };
    expect(pkg.dependencies['@fontsource-variable/inter']).toBeTruthy();
    expect(Object.keys(pkg.dependencies).filter((d) => /poppins|gabarito/.test(d))).toEqual([]);
  });

  const src = (path: string) => readFileSync(join(__dirname, '..', path), 'utf8');

  it('mürekkep zeminli bildirimde odak halkası beyaz (bildirim açık temada da gece zemininde)', () => {
    expect(contrast(adminLight('admin-on-ink'), '#0d1012'), 'açık halka mürekkepte').toBeGreaterThanOrEqual(3);
    expect(css).toMatch(/--color-night:\s*#0d1012;/);
    const toast = src('src/lib/toast.tsx');
    expect(toast).toContain("const NIGHT_FOCUS = '[--focus:var(--admin-on-ink)] dark:[--focus:var(--admin-primary)]'");
    // Bildirim tonlarının kendisi (yalnız sabitin tanımı değil): mürekkep zeminli dört ton da halkayı krem yapar
    for (const tone of ['ok', 'err', 'info', 'warn']) expect(toast, tone).toContain(`${tone}: \`\${NIGHT_FOCUS} bg-night`);
    // Kapat, bildirimin eylemi ve Kopyala
    expect(toast.match(/focus-visible:-outline-offset-2/g)?.length, 'halka düğmenin içinde').toBe(3);
  });

  it('pirinç dolgunun üstündeki yazının kendi adı var (text-on-gold); text-gold-ink altın metindir', () => {
    expect(css).toMatch(/--color-on-gold:\s*var\(--admin-gold-ink\);/);
    expect(css).toMatch(/--color-gold-ink:\s*var\(--admin-gold\);/);
  });

  it('tarayıcı çubuğu ve kurulu uygulama zeminle aynı renkte (theme-color, manifest)', () => {
    const light = adminLight('admin-bg');
    const dark = block('.dark')['admin-bg'];
    expect(src('src/lib/theme.ts')).toContain(`dark ? '${dark}' : '${light}'`);
    expect(src('index.html')).toContain(`<meta name="theme-color" content="${light}" />`);
    const manifest = JSON.parse(src('public/manifest.webmanifest')) as { background_color: string; theme_color: string };
    expect([manifest.background_color, manifest.theme_color]).toEqual([light, light]);
  });

  it('koyu temadaki çizim diskinde yüzdeli dolgu yok (üst öğenin genişliğine göre hesaplanır, çizim sıfıra iner)', () => {
    const ill = src('src/components/Illustration.tsx');
    expect(ill).not.toMatch(/dark:p-\[\d+%\]/);
    expect(ill).toContain('dark:size-[76%]');
  });
});

/**
 * Köşe ve gölge belirteçleri (DESIGN.md §2 "Biçim"; gnbsite Area Board kitinin yarıçap merdiveni): kasa ve yönetim aynı
 * sahne dilinde (sahne 28, yaprak 24, cam çubuk 22, kart 18, alan 12; düğme, çip, rozet ve segment hap). Ortak kit köşeyi
 * belirteçten okur; sayfaların rounded-xl / rounded-2xl'si Tailwind'in köşe değişkeniyle aynı merdivene uyar. Gölge yalnız
 * açılan ve yüzen parçada (kart çok hafif, sıcak toprak).
 */
describe('köşe ve gölge belirteçleri, sahne', () => {
  const src = (f: string) => readFileSync(join(__dirname, '../src', f), 'utf8');
  const tokens = (() => {
    const at = css.indexOf(':root {\n  --r-card:');
    if (at < 0) throw new Error('index.css: köşe belirteçleri yok');
    const body = css.slice(at, css.indexOf('}', at));
    return Object.fromEntries([...body.matchAll(/--([\w-]+):\s*([^;]+);/g)].map((m) => [m[1], m[2].trim()]));
  })();

  it('panonun merdiveni bir boy sıkı (operatör 20 Kas 2026: "radiusu biraz azalt"): ray 22, yaprak, kart ve cam 18, karo 12, alan ve düğme 10, rozet 6; sekme ve segment başparmağı 12 (sahibin örnekleri, 26 Kas 2026), sütun 6', () => {
    expect(tokens).toMatchObject({
      'r-stage': '1.375rem',
      'r-leaf': '1.125rem',
      'r-glass': '1.125rem',
      'r-card': '1.125rem',
      'r-control': '0.625rem',
      'r-btn': '0.625rem',
      'r-chip': '0.375rem',
      'r-segment': '0.75rem',
      'r-bar': '6px',
      'r-track': '9999px',
      'r-tile': '0.75rem',
    });
    expect(block('@theme')).toMatchObject({ 'radius-lg': '0.5rem', 'radius-xl': '0.625rem', 'radius-2xl': '0.875rem', 'radius-3xl': '1.125rem' });
    // Zeminde yüzen kartın yumuşak gölgesi: ev yeşilinin gecesi
    // AsilPOS Keel (DESIGN.md §0): kart gölgesiz, zeminden ton farkıyla ayrılır
    expect(block('@theme')['shadow-card']).toBe('none');
  });

  it('kurumsal yüzey yok: yönetim ve raporlar kasayla aynı sahnede (Stage), köşeler küçülmez', () => {
    expect(css).not.toContain('.surface-corporate');
    expect(src('components/admin/AdminShell.tsx')).not.toContain('surface-corporate');
    expect(src('components/admin/AdminShell.tsx')).toMatch(/<Stage\b/);
    // Başlık sözlükten (KS36): Türkçesi eskisinin aynısı ("Raporlar")
    expect(src('pages/reports/ReportsPage.tsx')).toMatch(/<AdminShell title=\{t\('rapor\.baslik'\)\}>/);
    expect(tr['rapor.baslik']).toBe('Raporlar');
    for (const f of ['pages/FloorPage.tsx', 'pages/patron/PatronPage.tsx', 'pages/cash/CashPage.tsx', 'pages/OrdersPage.tsx']) expect(src(f), f).toMatch(/<Stage\b/);
  });

  it('ortak kit köşeyi belirteçten okur (kapsül sabit değil)', () => {
    const button = src('components/ui/Button.tsx');
    expect(button.match(/rounded-\[var\(--r-btn\)\]/g)?.length).toBe(8); // dört ölçü, sabit ve uzayan (wrap) merdivende
    expect(button).not.toMatch(/rounded-full/);
    const field = src('components/ui/Field.tsx');
    // Seçim çipi düğmeyle aynı köşede (pano: 12)
    expect(field).toContain('rounded-[var(--r-btn)] border px-3.5');
    expect(field).toContain("'rounded-[var(--r-segment)]'");
    const misc = src('components/ui/misc.tsx');
    // Rozet Keel hapı: tam yuvarlak, kenarsız (sahibin örneğindeki "↓ 3")
    expect(misc).toMatch(/whitespace-nowrap rounded-\[var\(--k-r-pill\)\] px-2\.5 py-0\.5/);
    const admin = src('components/admin/ui.tsx');
    expect(admin).toContain('justify-center rounded-[var(--r-btn)] ');
    expect(admin).toContain('bg-[var(--table-head-bg)]');
    expect(admin.match(/rounded-\[var\(--r-segment\)\]/g)?.length).toBeGreaterThanOrEqual(2);
    const charts = src('components/charts.tsx');
    expect(charts).toContain("getPropertyValue('--r-bar')");
    expect(charts).toContain('rounded-[var(--r-track)]');
  });

  it('ana eylem kitin düğmesi: mürekkep hap ve sağında ok halkası (primary ve ink), kare ikon düğmesinde halka yok', () => {
    const button = src('components/ui/Button.tsx');
    expect(button).toMatch(/const RING: ButtonVariant\[\] = \['primary', 'ink'\];/);
    expect(button).toMatch(/primary: INK,\s*ink: INK,/);
    expect(button).toContain('<span aria-hidden="true" className="lp-ring">');
    expect(button).toMatch(/ring=\{false\} className=\{cn\(squares\[size\], className\)\}/);
    expect(css).toMatch(/\.lp-ring \{[^}]*background: var\(--ok-ring\);/);
  });

  it('kasa ekranının yönetimdeki birebir önizlemesi kasa köşelerinde (surface-soft = @theme köşeleri ve :root --r-*)', () => {
    const soft = block('.surface-soft');
    const theme = block('@theme');
    for (const k of ['radius-lg', 'radius-xl', 'radius-2xl', 'radius-3xl']) expect(soft[k], k).toBe(theme[k]);
    for (const k of ['r-card', 'r-control', 'r-btn', 'r-chip', 'r-segment', 'r-bar', 'r-track']) expect(soft[k], k).toBe(tokens[k]);
    expect(src('components/display/CustomerDisplayView.tsx')).toMatch(/className=\{cn\('surface-soft relative h-full w-full/);
  });

  it('rapor tablosu ve roller matrisi kitin DataTable başlığıyla aynı: zemin --table-head-bg, başlık çizgisi', () => {
    const head = 'border-b border-[var(--admin-border)] bg-[var(--table-head-bg)]';
    expect(src('components/admin/ui.tsx')).toContain(`<tr className="${head}">`);
    expect(src('pages/reports/ReportsPage.tsx')).toContain(`<tr className="${head}">`);
    const roles = src('pages/admin/RolesAdmin.tsx');
    expect(roles).toContain(`<tr className="${head}">`);
    // Yapışkan ilk hücre opak: yatay kayan hücreler altından görünmez
    expect(roles).toContain('sticky left-0 z-[1] h-12 min-w-44 bg-[var(--admin-surface)]');
    expect(src('pages/reports/ReportsPage.tsx')).not.toContain('<tr className="bg-[var(--admin-surface-2)]">');
  });

  it('yan menü shadcn düzeninde sade: grup başlığı, ikonlu satır, seçili satır açık nane zeminde; numara yok (operatör, 17-18 Kas 2026)', () => {
    const shell = src('components/admin/AdminShell.tsx');
    expect(shell).toContain('<div className="lp-menu lp-menu-col">');
    expect(shell).toContain('<span className="lp-menu-label">{g.label}</span>');
    expect(shell).toMatch(/\{icon && <sec\.icon aria-hidden="true" \/>\}/);
    // Sol sütun yalnız gezinme; başlık, açıklama ve eylemler yaprağın başında
    expect(shell).toMatch(/<Stage\s+\/\/[^\n]*\n[^<]*headerInLeaf/);
    expect(shell).toMatch(/<div ref=\{strip\} className=\{cn\('lp-menu', RAIL_FADE\)\}>/);
    expect(css).not.toMatch(/counter\(/);
    const selected = css.slice(css.indexOf("  .lp-menu-item:is([aria-current='page']"));
    const rule = selected.slice(0, selected.indexOf('}'));
    expect(rule).toMatch(/background: var\(--menu-active-bg\);\s*color: var\(--menu-active-ink\);\s*font-weight: 600;/);
    expect(rule).not.toMatch(/gradient|box-shadow/);
  });

  it('seçili satır üstüne gelinince de seçili zeminde kalır: açık zeminde beyaz yazı olmaz (sahibin bildirimi, 28 Kasım 2026)', () => {
    // Sütun düzenindeki hover kuralı seçili kuralla aynı ağırlıkta ve ondan sonra gelir: zemini ezerse seçilinin yazısı
    // (açık temada beyaz) hover zemininde kaybolur. Dokunmatikte dokunulan satırda hover kalır: Yönetim'in alt menüsünde
    // açık sayfanın satırı, adisyonda seçili kategori görünmez olurdu
    const hover = css.indexOf('    :where(.lp-menu-col) .lp-menu-item:hover {');
    const fix = css.indexOf("    :where(.lp-menu-col) .lp-menu-item:is([aria-current='page'], [aria-current='true'], [aria-selected='true'], [aria-pressed='true']):hover {");
    expect(hover).toBeGreaterThan(-1);
    expect(fix).toBeGreaterThan(hover);
    const rule = css.slice(fix, css.indexOf('}', fix));
    expect(rule).toMatch(/background: var\(--menu-active-bg\);\s*color: var\(--menu-active-ink\);/);
  });

  it('adisyonun kategorileri yönetimin alt menüsüyle tek bileşen; yerleşim ve ızgara belirteçlerle (operatör, 20 Kas 2026)', () => {
    // "espresso based vs. kısmı da ekteki gibi olabilir, componentleri bir yap farklı olmasın; layoutları gridleri de belirle"
    const panel = kaynakTr(src('pages/order/ProductPanel.tsx'));
    expect(panel).toContain('<nav aria-label="Menü" className="lp-subnav hidden w-[var(--side-w)] shrink-0 xl:block">');
    expect(panel).toContain('<div className="lp-menu lp-menu-col">');
    expect(panel).toContain('<span className="lp-menu-label">Kategoriler</span>');
    expect(panel).toMatch(/role="tab" aria-selected=\{active\} onClick=\{onClick\} className=\{cn\('lp-menu-item/);
    expect(panel).not.toMatch(/CategoryBadge|CategoryRow|CategoryChip|lp-catalog/);
    // Yönetimin alt menüsü aynı kart; ızgara aynı genişliği okur
    expect(src('components/ui/Stage.tsx')).toContain('<aside className="lp-side lp-subnav max-md:hidden">');
    expect(css).toMatch(/grid-template-columns: var\(--side-w\) minmax\(0, 1fr\);/);
    expect(css).not.toMatch(/\.lp-catalog/);
    for (const token of ['--shell-gap: 12px;', '--grid-gap: 16px;', '--tile-gap: 12px;', '--side-w: 15rem;', '--aside-w: 19.5rem;']) {
      expect(css).toContain(token);
    }
    // Kart ızgaraları sabit: ürün ve masa karo ızgarasında, sipariş kartları kart ızgarasında; hesap ve iskelet belirteçle
    expect(panel).toContain("'lp-enter lp-tiles scroll-thin");
    expect(src('pages/FloorPage.tsx')).toContain('className="lp-enter lp-tiles [--tile-min:9.375rem]"');
    expect(src('pages/OrdersPage.tsx')).toContain('className="lp-cards animate-fade"');
    expect(src('pages/order/OrderPage.tsx')).toContain("editable ? 'w-[var(--cart-w)]'");
    expect(src('components/AppShell.tsx')).toContain('md:gap-[var(--shell-gap)] md:p-[var(--shell-gap)]');
  });

  it('tek kart: Raporlar\'ın kartı her ekranda (29 Kas 2026, sahibin isteği: "raporlar sayfasındaki kart tasarımı site genelinde")', () => {
    const misc = src('components/ui/misc.tsx');
    const admin = src('components/admin/ui.tsx');
    // Kap tek sınıf: yönetimin CARD'ı kasanın FLOAT_CARD'ı (köşe, saç teli, kartın yüzeyi, gölgesiz)
    expect(misc).toContain("export const FLOAT_CARD = 'rounded-[var(--r-card)] border border-[var(--card-line)] bg-[var(--admin-surface)] shadow-[var(--card-shadow)]';");
    expect(admin).toContain('export const CARD = FLOAT_CARD;');
    // Başlık tek bileşen (CardHeader): çizgisiz, 16 px yarı kalın başlık, 13 px soluk açıklama; kasa kartı da onu kullanır
    expect(misc).toContain("<header className={cn('flex flex-wrap items-center gap-x-3 gap-y-2 px-4 pt-4 sm:px-5 sm:pt-5', divided && 'border-b border-[var(--admin-divider)] pb-3', className)}>");
    expect(misc).toContain('text-base font-semibold leading-6 tracking-[-0.015em] text-[var(--admin-text)]');
    expect(misc).toContain('<p className="mt-0.5 text-[13px] text-[var(--admin-text-mute)]">{subtitle}</p>');
    expect(misc).toMatch(/export function Card\(\{[^)]*divided = false \}/);
    expect(misc).toContain('<section className={cn(FLOAT_CARD, \'min-w-0\', className)}>');
    expect(admin).toContain('<CardHeader as="h2" title={title} subtitle={subtitle} actions={actions} divided={divided} />');
    // Eski kasa başlığı (56 px şerit ve altında çizgi) kalmadı
    expect(misc).not.toContain('min-h-[56px]');
  });

  it('marka rayı (pano, operatör 20 Kas 2026: "menüsüne kadar 1:1"): ikon üstte kısa ad altta, seçili ekran zeminsiz, turuncu ikon (29 Kas 2026)', () => {
    const shell = src('components/AppShell.tsx');
    // Ray temanın kendi belirteçleriyle çizilir: açıkta açık ray, gecede mürekkep panel (zorla gece yok)
    // Ad sözlükten (shared/dil: nav.ekranlar = "Ekranlar")
    expect(shell).toContain('<nav aria-label={t(\'nav.ekranlar\')} className="lp-rail">');
    expect(shell).not.toContain('lp-rail dark');
    expect(shell).toMatch(/className="lp-rail-item">\s*<span aria-hidden="true" className="lp-rail-icon">\s*<n\.icon \/>/);
    expect(shell).toContain('<span className="lp-rail-label">{n.label}</span>');
    // Menüde olmayan ekranın yeri de seçili görünür (adisyonun geldiği ekran, Eğitim cihazında Kasa)
    expect(shell).toContain('data-on={on(n.to, isAt(n.to)) || undefined}');
    const rail = css.slice(css.indexOf('    .lp-rail {\n      display: flex;'));
    expect(rail.slice(0, rail.indexOf('}'))).toMatch(/background: var\(--rail-bg\);/);
    // Seçili ekran zeminsiz (sahibin isteği, 29 Kas 2026): yalnız ad ve ikonun rengi değişir; üzerine gelince ve basınca
    // da zemin yok (renk ve opaklık). Seçim aria-current'la da bildirilir (NavLink), odak halkası yerinde
    const block = (sel: string) => {
      const at = css.indexOf(`  ${sel} {\n`);
      expect(at, sel).toBeGreaterThan(-1);
      return css.slice(at, css.indexOf('}', at));
    };
    const on = block(".lp-rail-item:is([aria-current='page'], [data-on])");
    expect(on).toMatch(/color: var\(--rail-active-ink\);\s*font-weight: 600;/);
    expect(on).not.toMatch(/background|box-shadow/);
    expect(block(".lp-rail-item:is([aria-current='page'], [data-on]) .lp-rail-icon > svg")).toMatch(/color: var\(--rail-active-icon\);/);
    expect(block('.lp-rail-item:hover')).toMatch(/^\s*\.lp-rail-item:hover \{\s*color: var\(--rail-text\);\s*$/);
    expect(block('.lp-rail-item:active')).toMatch(/^\s*\.lp-rail-item:active \{\s*opacity: 0\.64;\s*$/);
    expect(block('.lp-rail-item')).toMatch(/background: transparent;/);
    expect(block('.lp-rail-item:focus-visible')).toMatch(/outline: 2px solid var\(--k-ink\);/);
    expect(css).not.toMatch(/\.lp-rail-item[^{]*\{[^}]*background: var\(/);
    expect(css).not.toMatch(/\.lp-rail-icon[^{]*\{[^}]*background/);
    expect(shell).toContain("aria-current={on(n.to, isAt(n.to)) ? 'page' : undefined}");
    for (const [name, get] of [
      ['açık', posLight],
      ['koyu', posDark],
    ] as const) {
      // Rayın yazısı degradenin en açık durağında da okunur
      for (const t of ['rail-text', 'rail-soft', 'rail-active-ink']) expect(contrast(get(t), get('rail')), `${name} ${t}/ray`).toBeGreaterThanOrEqual(4.5);
      expect(contrast(get('rail-mute'), get('rail')), `${name} rail-mute/ray`).toBeGreaterThanOrEqual(4.5);
      // Seçimin vurgusu ikonda (rayda ve sekmede turuncu): zeminsiz, doğrudan rayda grafik nesnesi, 3:1
      expect(contrast(get('rail-active-icon'), get('rail')), `${name} seçili ekranın ikonu`).toBeGreaterThanOrEqual(3);
      expect(contrast(get('menu-active-icon'), get('menu-active-bg')), `${name} seçili sekmenin ikonu`).toBeGreaterThanOrEqual(3);
      expect(contrast(get('menu-active-ink'), get('menu-active-bg')), `${name} seçili sekme`).toBeGreaterThanOrEqual(4.5);
      // Sekme şeridi ve başlık satırı zeminde: soluk yazı ve sayı da okunur
      for (const text of ['admin-text-soft', 'admin-text-mute']) expect(contrast(get(text), get('admin-stage')), `${name} ${text}/zemin`).toBeGreaterThanOrEqual(4.5);
    }
  });

  it('üst çubuk (pano): ortada ekranın sekmeleri, sağda durum, arama ve kişi; Araçlar ana eylemle yarışmaz', () => {
    const shell = src('components/AppShell.tsx');
    expect(shell).toContain('<div ref={setTabsSlot} className="lp-topnav');
    expect(shell).toContain('<TopTabsSlot.Provider value={tabsSlot}>');
    expect(src('components/ui/Stage.tsx')).toContain('{menuOnTop ? createPortal(menuNode, topTabs) : menuNode}');
    // Araçlar ve kişinin düğmesi: ana eylemin mürekkebi ve ok halkası yok
    expect(shell).not.toMatch(/<Ring \/>|buttonClass\('primary'/);
    // Telefonun alt sekmesi de açık nane hapta
    expect(shell).toContain("on ? 'bg-[var(--menu-active-bg)] font-semibold text-[var(--menu-active-ink)]'");
    // Sekmenin seçimi açık nane zeminde yeşil, kalın; renk geçişi ve gölge yok
    const selected = css.slice(css.indexOf("  .lp-menu-item:is([aria-current='page']"));
    const rule = selected.slice(0, selected.indexOf('}'));
    expect(rule).toMatch(/background: var\(--menu-active-bg\);\s*color: var\(--menu-active-ink\);\s*font-weight: 600;/);
    expect(rule).not.toMatch(/gradient|box-shadow/);
  });

  it('dev büyük harfli ad yok: ekranın başlığı ölçülü, büyük harf dönüşümü yok (operatör, 17 Kas 2026)', () => {
    const name = css.slice(css.indexOf('  .lp-name {'), css.indexOf('}', css.indexOf('  .lp-name {')));
    expect(name).not.toMatch(/text-transform/);
    expect(name).toMatch(/font: 700 1\.375rem\/1\.1 var\(--font-headline\);/);
    for (const f of ['components/ui/Stage.tsx', 'components/ui/misc.tsx', 'components/admin/ui.tsx', 'components/ToolsDrawer.tsx', 'pages/FloorPage.tsx', 'pages/order/OrderPage.tsx']) expect(src(f), f).not.toMatch(/\buppercase\b/);
  });
});
