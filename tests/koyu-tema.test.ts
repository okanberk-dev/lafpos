import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { tr } from '@shared/dil';
import { kaynakTr } from './kaynak-tr';

/**
 * Koyu tema "gece" (sahibin isteği, 29 Kas 2026: sitenin gece zemini ve turuncusu; 22 Kas 2026'dan beri bordo yok).
 * Değerler src/index.css'in `.dark` bloğundan okunur; kontrast WCAG 2.2 göreli parlaklık formülüyle: okunan metin her
 * yüzeyde en az 4.5:1, kenar, ikon, odak halkası ve eylem dolgusu (arayüz öğesi) 3:1. Test düşerse değeri düzelt, eşiği
 * gevşetme.
 */
const root = join(__dirname, '..');
const css = readFileSync(join(root, 'src/index.css'), 'utf8');

function block(selector: string): Record<string, string> {
  const start = css.indexOf(`\n${selector} {`);
  if (start < 0) throw new Error(`index.css'te ${selector} yok`);
  const body = css.slice(start, css.indexOf('\n}', start));
  return Object.fromEntries([...body.matchAll(/--([\w-]+):\s*([^;]+);/g)].map((m) => [m[1], m[2].trim()]));
}

const dark = block('.dark');
const light = block(':root');
const get = (name: string): string => {
  const v = dark[name] ?? light[name];
  if (!v) throw new Error(`--${name} tanımsız`);
  const ref = v.match(/^var\(--([\w-]+)\)$/);
  return ref ? get(ref[1]) : v;
};

const channels = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);

function luminance(hex: string): number {
  const [r, g, b] = channels(hex).map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrast(a: string, b: string): number {
  const [x, y] = [luminance(a), luminance(b)].sort((p, q) => q - p);
  return (x + 0.05) / (y + 0.05);
}

function hue(hex: string): number {
  const [r, g, b] = channels(hex);
  const max = Math.max(r, g, b);
  const d = max - Math.min(r, g, b);
  if (!d) return 0;
  const h = max === r ? ((g - b) / d) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return (h * 60 + 360) % 360;
}

const hueGap = (a: string, b: string) => {
  const d = Math.abs(hue(a) - hue(b)) % 360;
  return Math.min(d, 360 - d);
};

/** Metnin durduğu her yüzey: zemin, sahne, kart, kart içi alan, kuyu, yüzen yüzey, rozet zeminleri değil */
const SURFACES = ['admin-bg', 'admin-stage', 'admin-surface', 'admin-surface-2', 'admin-panel', 'surface-raised'];
/** Yüzeyde okunan metin ve durum yazıları */
const TEXTS = ['admin-text', 'admin-text-soft', 'admin-text-mute', 'admin-primary-ink', 'admin-danger-ink', 'admin-warning', 'admin-success', 'admin-info', 'admin-blue', 'admin-signal', 'admin-gold', 'admin-accent-ink', 'admin-bordo', 'admin-partial'];
/** Rozet ve etiketler: yazı kendi yumuşak zemininde, yumuşak zemin her yüzeyde */
const BADGES: [string, string][] = [
  ['admin-primary-ink', 'admin-primary-soft'],
  ['admin-success', 'admin-success-soft'],
  ['admin-warning', 'admin-warning-soft'],
  ['admin-danger-ink', 'admin-danger-soft'],
  ['admin-info', 'admin-info-soft'],
  ['admin-blue', 'admin-blue-soft'],
  ['admin-signal', 'admin-signal-soft'],
  ['admin-accent-ink', 'admin-accent-soft'],
  ['admin-bordo', 'admin-bordo-soft'],
  ['admin-text-soft', 'admin-neutral-soft'],
  ['admin-hue-blue', 'admin-hue-blue-soft'],
  ['admin-hue-amber', 'admin-hue-amber-soft'],
  ['admin-hue-rose', 'admin-hue-rose-soft'],
  ['admin-hue-violet', 'admin-hue-violet-soft'],
  ['admin-hue-green', 'admin-hue-green-soft'],
  ['admin-partial', 'admin-partial-soft'],
  ['menu-active-ink', 'menu-active-bg'],
];

/** Doygunluk: en parlak ve en soluk kanalın farkı (0 gri, 1 saf renk) */
const chroma = (hex: string) => {
  const c = channels(hex);
  return Math.max(...c) - Math.min(...c);
};

describe('koyu tema: gece', () => {
  it('gece zemini: düşük doygunlukta soğuk ton (sıcak ya da bordo değil), zemin siyaha yakın, yüzeyler katman katman açılır', () => {
    const steps = ['admin-bg', 'admin-surface', 'admin-surface-2', 'admin-panel'].map(get);
    // Sitenin gecesi: griye çok yakın soğuk ton. Kanallar arası fark en çok 10/255 ve kırmızı kanal hiçbir yüzeyde baskın
    // değil (sıcak siyah, bordo ya da kahve tonu yok)
    for (const n of ['admin-bg', 'admin-stage', 'admin-surface', 'admin-surface-2', 'admin-panel', 'surface-raised', 'admin-border', 'admin-border-strong', 'admin-divider', 'admin-border-field', 'band', 'band-2', 'band-line']) {
      expect(chroma(get(n)), `${n} doygunluğu`).toBeLessThanOrEqual(0.04);
      const [r, g, b] = channels(get(n)) as [number, number, number];
      expect(r <= g && r <= b, `${n} soğuk ton`).toBe(true);
    }
    expect(luminance(get('admin-bg'))).toBeLessThan(0.002);
    // Her basamak bir öncekinden açık
    for (let i = 1; i < steps.length; i++) expect(luminance(steps[i]!), `${steps[i]} > ${steps[i - 1]}`).toBeGreaterThan(luminance(steps[i - 1]!) * 1.15);
    expect(luminance(get('surface-raised'))).toBeGreaterThan(luminance(get('admin-panel')));
    expect(get('shadow-card')).toBe('none');
    // Kart zeminden tonla ayrılır ama fark az (kart #0D1012, zemin #050607: 1.06:1): zemindeki kartı (pano, bar ekranı)
    // ince çizgi de çizer; çizgi hem zeminde hem kartın üstünde seçilir
    expect(luminance(get('admin-surface'))).toBeGreaterThan(luminance(get('admin-bg')));
    expect(css).toMatch(/\.dark :is\(\.lp-bare, \.lp-float\) \{\s*--card-line: var\(--k-card-line\);/);
    const keel = readFileSync(join(root, 'src/styles/keel.css'), 'utf8');
    const cardLine = keel.slice(keel.indexOf('\n.dark {')).match(/--k-card-line:\s*(#[0-9a-f]{6});/)?.[1];
    expect(cardLine, 'gecede kart çizgisi').toBe(get('admin-border'));
    expect(contrast(get('admin-border'), get('admin-bg')), 'kart çizgisi zeminde seçilir').toBeGreaterThanOrEqual(1.3);
    expect(contrast(get('admin-border'), get('admin-surface')), 'çizgi kartın üstünde seçilir').toBeGreaterThanOrEqual(1.2);
  });

  it('metin kâğıt beyazı (saf beyaz değil); ikincil ve soluk adaçayı grisi', () => {
    expect(get('admin-text')).not.toBe('#ffffff');
    expect(luminance(get('admin-text'))).toBeGreaterThan(0.85);
    for (const n of ['admin-text', 'admin-text-soft', 'admin-text-mute', 'band-text', 'band-muted']) expect(chroma(get(n)), `${n} doygunluğu`).toBeLessThanOrEqual(0.05);
    expect(luminance(get('admin-text'))).toBeGreaterThan(luminance(get('admin-text-soft')));
    expect(luminance(get('admin-text-soft'))).toBeGreaterThan(luminance(get('admin-text-mute')));
  });

  it('gövde ve durum metni her yüzeyde en az 4.5:1', () => {
    for (const t of TEXTS) for (const s of SURFACES) expect(contrast(get(t), get(s)), `${t} / ${s}`).toBeGreaterThanOrEqual(4.5);
  });

  it('rozet ve etiket yazısı kendi zemininde 4.5:1; beyaz metin yumuşak zeminlerde de okunur', () => {
    for (const [fg, bg] of BADGES) expect(contrast(get(fg), get(bg)), `${fg} / ${bg}`).toBeGreaterThanOrEqual(4.5);
    // Seçili hap (AsilPOS Keel) yumuşak zemin değil dolgudur: üstünde yalnız kendi yazısı (menu-active-ink) durur
    for (const [, bg] of BADGES) if (bg !== 'menu-active-bg') expect(contrast(get('admin-text'), get(bg)), `admin-text / ${bg}`).toBeGreaterThanOrEqual(4.5);
  });

  it('hap zeminleri yumuşak: koyu ve renkli (kartın grisinden ayrılır), yazıyla yarışmaz', () => {
    for (const n of ['admin-success-soft', 'admin-danger-soft', 'admin-warning-soft', 'admin-info-soft', 'admin-primary-soft', 'admin-blue-soft', 'admin-signal-soft', 'admin-accent-soft']) {
      expect(luminance(get(n)), `${n} koyu`).toBeLessThan(0.03);
      expect(chroma(get(n)), `${n} renkli`).toBeGreaterThan(0.06);
    }
  });

  it('eylem dolguları: yazısı 4.5:1, dolgu yüzeyde 3:1; ok halkası seçilir', () => {
    expect(contrast(get('admin-on-ink'), get('admin-ink-fill')), 'ana eylem yazısı').toBeGreaterThanOrEqual(4.5);
    // Turuncu dolgunun küçük yazısı mürekkep; beyaz yalnız iri ya da kalın etikette (WCAG iri metin, 3:1)
    expect(contrast(get('admin-on-primary-small'), get('admin-primary')), 'turuncu dolgunun küçük yazısı').toBeGreaterThanOrEqual(4.5);
    expect(contrast(get('admin-on-primary'), get('admin-primary')), 'turuncu dolgunun iri yazısı').toBeGreaterThanOrEqual(3);
    expect(contrast(get('chart-on-accent'), get('admin-chart-line')), 'grafik değer hapı').toBeGreaterThanOrEqual(4.5);
    expect(contrast(get('admin-gold-ink'), get('admin-gold-fill')), 'pirinç dolgu').toBeGreaterThanOrEqual(4.5);
    for (const s of SURFACES) {
      expect(contrast(get('admin-ink-fill'), get(s)), `ana eylem / ${s}`).toBeGreaterThanOrEqual(3);
      expect(contrast(get('admin-primary'), get(s)), `turuncu dolgu / ${s}`).toBeGreaterThanOrEqual(3);
    }
    expect(contrast(get('ok-ring'), get('admin-ink-fill')), 'halka düğmede').toBeGreaterThanOrEqual(3);
    expect(contrast(get('ok-arrow'), get('ok-ring')), 'ok halkada').toBeGreaterThanOrEqual(3);
  });

  it('kenar, ikon ve odak halkası (arayüz öğesi) her yüzeyde 3:1', () => {
    for (const s of SURFACES) {
      expect(contrast(get('focus'), get(s)), `odak / ${s}`).toBeGreaterThanOrEqual(3);
      expect(contrast(get('admin-border-field'), get(s)), `alan kenarı / ${s}`).toBeGreaterThanOrEqual(3);
    }
    for (const s of ['admin-surface', 'admin-surface-2']) expect(contrast(get('chart-context'), get(s)), `kıyas çizgisi / ${s}`).toBeGreaterThanOrEqual(3);
    // Odak halkası ana eylemin etrafında da seçilir (2 px boşlukla; yine de dolguya karşı 3:1)
    expect(contrast(get('focus'), get('admin-ink-fill')), 'odak / ana eylem').toBeGreaterThanOrEqual(3);
  });

  it('AsilPOS Keel (DESIGN.md §0): ray kartın yüzeyi, seçili ekran ve ana eylem ters dolgu; marka açık temanın turuncusu, bordo yok', () => {
    for (const t of ['rail-text', 'rail-soft', 'rail-mute']) expect(contrast(get(t), get('rail')), `${t} / ray`).toBeGreaterThanOrEqual(4.5);
    // Seçili ekran zeminsiz (29 Kas 2026): beyaz ad ve turuncu ikon doğrudan mürekkep rayda
    expect(contrast(get('rail-active-ink'), get('rail')), 'seçili ekranın adı').toBeGreaterThanOrEqual(4.5);
    expect(contrast(get('rail-active-icon'), get('rail')), 'seçili ekranın ikonu').toBeGreaterThanOrEqual(3);
    expect(get('rail-active-ink')).toBe('#ffffff');
    expect(get('rail-active-icon')).toBe('#ff5a1f');
    expect(dark['rail-active-bg']).toBeUndefined();
    const house = light['admin-primary']!;
    // Ray kartla aynı yüzey (sade yan menü); seçili ekran zeminsiz (beyaz yazı, turuncu ikon). Ana eylem ve seçili sekme
    // gecede açık dolgu (beyaz ve kâğıt beyazı), üstünde mürekkep
    expect(get('rail')).toBe(get('admin-surface'));
    for (const n of ['admin-ink-fill', 'menu-active-bg']) {
      expect(chroma(get(n)), `${n} nötr`).toBeLessThan(0.03);
      expect(luminance(get(n)), `${n} açık`).toBeGreaterThan(0.8);
    }
    expect(get('admin-primary'), 'marka turuncusu iki temada aynı').toBe(house);
    // Bordo (ton 330-355°, doygun, koyu) hiçbir koyu yüzeyde yok; tehlikenin ve gülün yumuşak hap zemini ile çizgisi
    // (pembe kırmızının koyusu) yüzey değil rozettir
    for (const [name, value] of Object.entries(dark)) {
      for (const hex of value.match(/#[0-9a-f]{6}\b/gi) ?? []) {
        const wine = hue(hex) > 330 && hue(hex) < 355 && chroma(hex) > 0.05 && luminance(hex) < 0.08;
        if (wine) expect(['admin-danger-soft', 'admin-danger-line', 'admin-hue-rose-soft', 'admin-rose-line'], `--${name}: ${hex} bordo`).toContain(name);
      }
    }
  });

  it('durum renkleri anlam taşır ve turuncuyla karışmaz: artış yeşil, düşüş pembe kırmızı, uyarı sarı, bilgi camgöbeği', () => {
    const brand = get('admin-primary');
    const up = hue(get('admin-success'));
    expect(up > 120 && up < 160, `başarı yeşil ${up.toFixed(0)}°`).toBe(true);
    // Tehlike pembeye kayan kırmızı (ton 335-360°): turuncudan (16°) en az 20° uzak, "sil" ile "onayla" karışmaz
    const danger = hue(get('admin-danger-ink'));
    expect(danger > 335 && danger < 360, `tehlike pembe kırmızı ${danger.toFixed(0)}°`).toBe(true);
    expect(hueGap(get('admin-danger-ink'), brand), 'tehlike turuncudan ayrı').toBeGreaterThanOrEqual(20);
    // Saf kırmızıdan yumuşak: kanalların en soluğu da açık
    expect(Math.min(...channels(get('admin-danger-ink')))).toBeGreaterThan(0.35);
    expect(hueGap(get('admin-danger-soft'), get('admin-success-soft')), 'düşüş ve artış zemini ayrı').toBeGreaterThan(90);
    // Uyarı sarı (ton 38-55°): kehribar turuncuya yakındı
    const warn = hue(get('admin-warning'));
    expect(warn > 38 && warn < 55, `uyarı sarı ${warn.toFixed(0)}°`).toBe(true);
    expect(hueGap(get('admin-warning'), brand), 'uyarı turuncudan ayrı').toBeGreaterThanOrEqual(20);
    const info = hue(get('admin-info'));
    expect(info > 180 && info < 240, `bilgi camgöbeği ${info.toFixed(0)}°`).toBe(true);
    // Açık temada da aynı ayrım
    expect(hueGap(light['admin-danger']!, light['admin-primary']!), 'açıkta tehlike turuncudan ayrı').toBeGreaterThanOrEqual(20);
    expect(hueGap(light['admin-warning']!, light['admin-primary']!), 'açıkta uyarı turuncudan ayrı').toBeGreaterThanOrEqual(20);
  });

  it('kısmen ödendi fuşya: tehlikenin pembe kırmızısından, online morundan ve turuncudan ayrı ton (iki temada)', () => {
    // Eskiden grup renginin gülüydü (#c8175d, 336°): tehlikeden (348°) yalnız 12° uzaktı, "kalan borç" hata gibi okunurdu
    for (const [tema, t] of [
      ['açık', (n: string) => light[n]!],
      ['gece', get],
    ] as const) {
      const partial = t('admin-partial');
      const h = hue(partial);
      expect(h > 290 && h < 325, `${tema}: kısmen ödendi fuşya ${h.toFixed(0)}°`).toBe(true);
      expect(hueGap(partial, t('admin-danger-ink')), `${tema}: tehlikeden ayrı`).toBeGreaterThanOrEqual(35);
      expect(hueGap(partial, t('admin-hue-violet')), `${tema}: online morundan ayrı`).toBeGreaterThanOrEqual(35);
      expect(hueGap(partial, t('admin-accent-ink')), `${tema}: online morunun yazısından ayrı`).toBeGreaterThanOrEqual(35);
      expect(hueGap(partial, t('admin-primary')), `${tema}: turuncudan ayrı`).toBeGreaterThanOrEqual(35);
      expect(hueGap(t('admin-partial-soft'), t('admin-danger-soft')), `${tema}: hap zemini tehlikenin zemininden ayrı`).toBeGreaterThanOrEqual(25);
    }
    // Açık temada da yazı her yüzeyde ve kendi zemininde okunur (gece SURFACES ve BADGES'te)
    for (const s of ['admin-bg', 'admin-surface', 'admin-surface-2', 'admin-panel']) expect(contrast(light['admin-partial']!, light[s]!), `açık: kısmen ödendi / ${s}`).toBeGreaterThanOrEqual(4.5);
    // Kısmen ödendi her ekranda bu tonda: adisyonun çipi (rozet tonu pink), Siparişler'in "₺X kaldı"sı, Patron ekranı
    const misc = readFileSync(join(root, 'src/components/ui/misc.tsx'), 'utf8');
    expect(misc).toContain("pink: 'bg-[var(--admin-partial-soft)] text-[var(--admin-partial)]'");
    expect(misc).toContain("pink: 'bg-[var(--admin-partial)]'");
    expect(kaynakTr(readFileSync(join(root, 'src/pages/order/OrderPage.tsx'), 'utf8'))).toContain("tone: 'pink' as const, label: 'Kısmen ödendi'");
    // Kalan tutar sözlükten (KS14): Türkçesi eskisinin aynısı ("{tutar} kaldı")
    expect(readFileSync(join(root, 'src/pages/OrdersPage.tsx'), 'utf8')).toContain(`text-partial-ink">{t('siparisler.kaldi', { tutar: tl(o.total - o.paid) })}`);
    expect(tr['siparisler.kaldi']).toBe('{tutar} kaldı');
    // Patron ekranındaki ad sözlükten (KS36): Türkçesi eskisinin aynısı
    expect(readFileSync(join(root, 'src/pages/patron/PatronPage.tsx'), 'utf8')).toContain("{ text: t('patron.adisyon.kismen'), cls: 'text-partial-ink' }");
    expect(tr['patron.adisyon.kismen']).toBe('Kısmen ödendi');
    expect(css).toContain('--color-partial-ink: var(--admin-partial);');
  });

  it('tarayıcı çubuğu koyu zeminle aynı; müşteri ekranının gece paleti aynı gece', () => {
    expect(readFileSync(join(root, 'src/lib/theme.ts'), 'utf8')).toContain(`dark ? '${get('admin-bg')}'`);
    const display = readFileSync(join(root, 'src/components/display/CustomerDisplayView.tsx'), 'utf8');
    const gece = display.slice(display.indexOf('  gece: {'), display.indexOf('  porselen: {'));
    for (const [k, t] of [
      ['d-bg', 'admin-bg'],
      ['d-surface', 'admin-surface'],
      ['d-chip', 'admin-panel'],
      ['d-line', 'admin-border'],
      ['d-text', 'admin-text'],
      ['d-soft', 'admin-text-soft'],
      ['d-mute', 'admin-text-mute'],
      ['d-accent', 'admin-primary'],
    ] as const) expect(gece, k).toContain(`'--${k}': '${get(t)}'`);
  });

  it('bar ekranının "Hepsi hazır"ı gecede ana eylem belirtecinde (ham yeşil ölçek değil)', () => {
    const button = readFileSync(join(root, 'src/components/ui/Button.tsx'), 'utf8');
    const success = button.slice(button.indexOf('  success:'), button.indexOf('  // Pirinç dolgu'));
    expect(success).toContain('dark:bg-[var(--admin-ink-fill)]');
    expect(success).toContain('dark:text-[var(--admin-on-ink)]');
    expect(success).not.toMatch(/dark:[\w:-]*bg-success-\d/);
  });

  it('açık temanın kimliği yerinde (sis beyazı zemin, beyaz kart, mürekkep, marka turuncusu: DESIGN.md §0)', () => {
    expect(light['admin-bg']).toBe('#fcfcfa');
    expect(light['admin-surface']).toBe('#ffffff');
    expect(light['admin-primary']).toBe('#ff5a1f');
    expect(light['admin-text']).toBe('#0d1012');
    expect(light['admin-ink-fill']).toBe('#0d1012');
    // Ray açık temada açık (29 Kas 2026, sahibin isteği: "sidebar da açık renk … daha ferah"), gecede mürekkep panel
    expect(light['rail']).toBe('#ffffff');
    expect(get('rail')).toBe('#0d1012');
    for (const t of ['rail', 'rail-text', 'rail-soft', 'rail-active-ink']) expect(light[t], t).not.toBe(get(t));
    // Seçili ekranın ikonu iki temada da marka turuncusu, zeminsiz (29 Kas 2026: "işaretin rengini değiştir, arka planı
    // öyle yapma")
    expect(light['rail-active-icon']).toBe('#ff5a1f');
    expect(get('rail-active-icon')).toBe(light['admin-primary']);
    expect(light['rail-active-bg']).toBeUndefined();
  });
});
