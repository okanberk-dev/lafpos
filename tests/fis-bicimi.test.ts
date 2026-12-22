import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { en, tr } from '@shared/dil';
import { tlPlain } from '@shared/money';
import { NUMARATOR_MAX } from '@shared/service-mode';

/**
 * Fişin biçemi (src/index.css `.rc-*`): başlıklar ve tutarlar kalın, başlık ve toplam gövdeden büyük, uzun ad alta
 * kayar, tutar kırılmaz. Fiş iki basım yolunda da görüntü olarak basılır (doğrudan basmada 1 bitlik raster, yoksa
 * tarayıcının yazdırması): ESC/POS'un kalın (ESC E) ve büyük yazı (GS !) komutları görüntüye etki etmez, kalınlık ve boy
 * biçemdedir. Burada kurallar kaynaktan okunur ve satır genişliği hesapla sınanır; tarayıcıdaki gerçek düzeni
 * e2e/fis.mjs dener (72 mm ve 48 mm yazı alanı)
 */
const root = join(__dirname, '..');
const read = (p: string) => readFileSync(join(root, p), 'utf8');

interface Rule {
  selectors: string[];
  decl: Record<string, string>;
  /** Kuralı saran `@media …` (yoksa null) */
  at: string | null;
}

/** Fiş bölümü: başlık yorumundan dosyanın sonuna (fiş kuralları, `.rc-raster` ve yazdırma ortamı) */
const section = (() => {
  const css = read('src/index.css');
  const start = css.indexOf('80 mm termal yazıcı için fiş çıktısı');
  if (start < 0) throw new Error("index.css'te fiş bölümü yok");
  return css.slice(css.indexOf('*/', start) + 2).replace(/\/\*[\s\S]*?\*\//g, '');
})();

function parse(src: string, at: string | null = null, out: Rule[] = []): Rule[] {
  let i = 0;
  for (;;) {
    const open = src.indexOf('{', i);
    if (open < 0) return out;
    let depth = 1;
    let j = open + 1;
    for (; j < src.length && depth; j++) depth += src[j] === '{' ? 1 : src[j] === '}' ? -1 : 0;
    const head = src.slice(i, open).trim();
    const body = src.slice(open + 1, j - 1);
    if (head.startsWith('@media')) parse(body, head, out);
    else {
      const decl: Record<string, string> = {};
      for (const m of body.matchAll(/([\w-]+)\s*:\s*([^;{}]+);/g)) decl[m[1]!] = m[2]!.trim();
      out.push({ selectors: head.split(',').map((s) => s.trim().replace(/\s+/g, ' ')), decl, at });
    }
    i = j;
  }
}
const rules = parse(section);

/** Seçicinin (yazdırma ortamı dışındaki ya da verilen ortamdaki) bildirimleri, kaynaktaki sırayla üst üste */
function rule(selector: string, at: string | null = null): Record<string, string> {
  const found = rules.filter((r) => r.at === at && r.selectors.includes(selector));
  if (!found.length) throw new Error(`index.css'te ${selector} kuralı yok`);
  return Object.assign({}, ...found.map((r) => r.decl));
}
const px = (v: string | undefined) => {
  const m = /^(\d+(?:\.\d+)?)px$/.exec(v ?? '');
  if (!m) throw new Error(`px değil: ${v}`);
  return Number(m[1]);
};
const size = (selector: string) => px(rule(selector)['font-size']);

/** Gövde yazısı: iki basım yolunun kabı da aynı boyda */
const BASE = px(rule('.rc-raster')['font-size']);

describe('fişte başlıklar ve tutarlar kalın', () => {
  it('işletme adı, fişin adı, bölüm başlığı, toplam, büyük numara, çağrı, adet, ürün adı, sağ sütun ve eğitim damgası 700 ve üstü', () => {
    for (const sel of ['.rc-name', '.rc-title', '.rc-caption', '.rc-total', '.rc-big-label', '.rc-big-no', '.rc-call', '.rc-qty', '.rc-item-name', '.rc-r', '.rc-strong', '.rc-stamp']) {
      expect(Number(rule(sel)['font-weight']), sel).toBeGreaterThanOrEqual(700);
    }
  });

  it('başlıklar, vurgulu satır ve toplam gövdeden büyük; gövde 12 px’te kalır (satır kısalmaz, fiş uzamaz)', () => {
    expect(BASE).toBe(12);
    for (const sel of ['.rc-name', '.rc-title', '.rc-total', '.rc-big-no', '.rc-call', '.rc-row.rc-strong', '.rc-stamp']) expect(size(sel), sel).toBeGreaterThan(BASE);
    expect(size('.rc-caption')).toBeGreaterThanOrEqual(BASE);
    // Sıra: sipariş no en büyük, sonra çağrı, işletme adı, toplam, vurgulu satır
    expect(size('.rc-big-no')).toBeGreaterThan(size('.rc-call'));
    expect(size('.rc-call')).toBeGreaterThan(size('.rc-name'));
    expect(size('.rc-name')).toBeGreaterThanOrEqual(size('.rc-total'));
    expect(size('.rc-total')).toBeGreaterThan(size('.rc-row.rc-strong'));
  });

  it('seçenek ve not gövde boyunda (bar ve hazırlık bunlardan okur); en küçük yazı 11 px', () => {
    // Kendi boyu yok: kabın 12 px'ini alır
    expect(rule('.rc-item-sub')['font-size']).toBeUndefined();
    const sizes = rules.filter((r) => 'font-size' in r.decl && !r.selectors.includes('.print-area.print-sheet')).map((r) => px(r.decl['font-size']));
    expect(sizes.length).toBeGreaterThan(8);
    expect(Math.min(...sizes)).toBeGreaterThanOrEqual(11);
  });

  it('yazı boyları tam sayı px: doğrudan basmada html-to-image kesirli boyu aşağı yuvarlar (10,5 px yazı 9,9 px basılıyordu)', () => {
    for (const r of rules) if ('font-size' in r.decl) expect(r.decl['font-size'], r.selectors.join(', ')).toMatch(/^\d+px$/);
  });
});

describe('fişte kırılma: uzun ad alta kayar, tutar kırılmaz', () => {
  it('kalem ızgarası ve kırılma kuralları yerinde', () => {
    expect(rule('.rc-item')).toMatchObject({ display: 'grid', 'grid-template-columns': '4.5ch minmax(0, 1fr) auto' });
    expect(rule('.rc-item-sub')['grid-column']).toBe('2 / 4');
    expect(rule('.rc-item-sub.rc-item-sub-l')['grid-column']).toBe('2 / 3');
    expect(rule('.rc-raster .rc')['overflow-wrap']).toBe('anywhere');
    expect(rule('.print-area .rc')['overflow-wrap']).toBe('anywhere');
    expect(rule('.rc-big-no')['overflow-wrap']).toBe('anywhere');
    expect(rule('.rc-l')['min-width']).toBe('0');
    // Hiçbir yazı kesilmez (üç nokta, gizlenen taşma yok)
    expect(section).not.toMatch(/text-overflow|overflow:\s*hidden|line-clamp/);
  });

  it('yalnız sağ sütun kırılmaz; toplam satırı sığmazsa sarar ve tutarı sağa yaslar', () => {
    expect(rule('.rc-r')).toMatchObject({ flex: 'none', 'white-space': 'nowrap', 'text-align': 'right' });
    expect(rules.filter((r) => r.decl['white-space'] === 'nowrap').map((r) => r.selectors.join(', '))).toEqual(['.rc-r']);
    expect(rule('.rc-total')).toMatchObject({ display: 'flex', 'flex-wrap': 'wrap', 'justify-content': 'space-between' });
    expect(rule('.rc-total .rc-r')['margin-left']).toBe('auto');
    // Öteki satırlarda sol metin kendi içinde alta kayar, tutar aynı satırda kalır
    expect(rule('.rc-row')).toMatchObject({ display: 'flex', 'justify-content': 'space-between' });
    expect(rule('.rc-row')['flex-wrap']).toBeUndefined();
  });

  it('yalnız siyah: gri ve zemin termal kâğıtta noktalı basılır', () => {
    const colors = [...section.matchAll(/#[0-9a-fA-F]{3,8}\b/g)].map((m) => m[0].toLowerCase());
    expect(new Set(colors)).toEqual(new Set(['#000', '#fff']));
    expect(section).not.toMatch(/rgba?\(|oklch\(|hsla?\(|opacity/);
    // Beyaz yalnız iki kabın zemini; içerideki her şey siyaha zorlanır
    expect(rules.filter((r) => Object.values(r.decl).some((v) => v.includes('#fff'))).map((r) => r.selectors.join(', ')).sort()).toEqual(['.print-area', '.rc-raster']);
    for (const [sel, at] of [
      ['.rc-raster .rc *', null],
      ['.print-area .rc *', '@media print'],
    ] as const) {
      expect(rule(sel, at)).toMatchObject({ color: '#000 !important', background: 'transparent !important' });
    }
  });

  it('iki basım yolu aynı yazıyla: doğrudan basma 272 px (72 mm), yazdırma 80 mm sayfada 72 mm', () => {
    const raster = rule('.rc-raster');
    const paper = rule('.print-area', '@media print');
    expect(raster['font-family']).toBe(paper['font-family']);
    expect(raster['font-family']).toMatch(/Consolas.*, monospace$/);
    expect(paper['font-size']).toBe(raster['font-size']);
    expect(px(raster.width)).toBe(Math.round((72 * 96) / 25.4));
    expect(paper).toMatchObject({ width: '80mm', padding: '2mm 4mm 6mm' });
    expect(rule('@page', '@media print').size).toBe('80mm auto');
  });

  it('sağ güvenlik payı (ayar `receiptRightMargin`) yalnız kabın sağ dolgusu: en, sol kenar ve yazı boyu aynı; pay yokken kural eşleşmez', () => {
    // Doğrudan basma: en dolguyla birlikte 272 px kalır (görüntü 576 nokta, sağ şerit beyaz)
    expect(rule('.rc-raster[data-sag-pay]')).toEqual({ 'box-sizing': 'border-box', 'padding-right': 'var(--rc-sag-pay)' });
    // Yazdırma: 80 mm sayfanın 4 mm sağ boşluğuna eklenir
    expect(rule('.print-area[data-sag-pay]', '@media print')).toEqual({ 'padding-right': 'calc(4mm + var(--rc-sag-pay))' });
    expect(rules.filter((r) => r.selectors.some((x) => x.includes('sag-pay')))).toHaveLength(2);
    // A4 sayfa (masa kartları) payı almaz; iki kap niteliği yalnız pay varken yazar
    const source = read('src/lib/print.tsx');
    expect(source).toContain('className="print-area print-sheet hidden print:block">');
    expect(source).toContain("return mm > 0 ? `${mm}mm` : null;");
    expect(source.match(/sagPay\(/g)).toHaveLength(2);
    expect(source).toMatch(/if \(pay\) \{\n\s+host\.dataset\.sagPay = '';\n\s+host\.style\.setProperty\('--rc-sag-pay', pay\);/);
    expect(source).toContain("{...(pay ? { 'data-sag-pay': '', style: { '--rc-sag-pay': pay } as CSSProperties } : {})}");
  });
});

/**
 * Satır genişliği. Yazı eş aralıklıdır: harfin genişliği yazı tipine göre 0,55 em (Consolas) ile 0,6 em (Courier New,
 * Menlo ve yedekler) arasındadır; hesap en kötüsüyle (0,61 em) yapılır. Yazı alanı 80 mm kâğıtta 72 mm (272 px), 58 mm
 * kâğıtta 48 mm (181 px). Kırılabilen metin alta kayar; sınanan, kırılmayan parçaların sığdığıdır
 */
describe('satır genişliği: 80 mm ve 58 mm kâğıt', () => {
  const EM = 0.61;
  const mm = (v: number) => (v * 96) / 25.4;
  const WIDE = 272;
  const NARROW = Math.floor(mm(48));
  const len = (s: string) => [...s].length;
  /** Metnin genişliği (px): harf sayısı × (harf + harf aralığı) × boy */
  const width = (s: string, fontSize: number, spacing = 0) => len(s) * (EM + spacing) * fontSize;
  const spacing = (selector: string) => Number(/^([\d.]+)em$/.exec(rule(selector)['letter-spacing'] ?? '')?.[1] ?? 0);
  /** Yedi haneli tutar: kafenin bir günde göreceğinden büyük */
  const BIG = tlPlain(999_999_999);

  it('yazı alanı: 272 px ve 181 px', () => {
    expect(px(rule('.rc-raster').width)).toBe(WIDE);
    expect(NARROW).toBe(181);
    expect(BIG).toBe('9.999.999,99');
  });

  it('en uzun tutar iki kâğıtta da tek satıra sığar (satırda, küçük satırda, vurgulu satırda, toplamda)', () => {
    const cases: [string, number][] = [
      [`-${BIG}`, BASE],
      [`-${BIG}`, size('.rc-small')],
      [`${BIG} TL`, size('.rc-row.rc-strong')],
      [`${BIG} TL`, size('.rc-total')],
    ];
    for (const [text, fontSize] of cases) expect(width(text, fontSize), `${text} @ ${fontSize}px`).toBeLessThanOrEqual(NARROW);
  });

  it('toplam satırı: 80 mm’de adı ve tutarı yan yana; 58 mm’de sığmayınca tutar kendi satırında', () => {
    const total = size('.rc-total');
    const gap = mm(Number(/^0 ([\d.]+)mm$/.exec(rule('.rc-total').gap ?? '')?.[1]));
    expect(gap).toBeGreaterThan(0);
    const pairs: [string, string][] = [
      ['TOPLAM', `${BIG} TL`],
      ['NET CİRO', `${BIG} TL`],
      ['ALINAN', `${BIG} TL`],
      ['ÖDENMEZ', '0,00 TL'],
      ['FARK VAR!', 'Pavo fazla'],
      // İngilizce fiş (KP-19): yedi haneli şilin
      [en['fis.toplam']!, 'KES 9,999,999'],
      [en['fis.alinan']!, 'KES 9,999,999'],
      // Hesap hareketleri fişinin bakiyesi (tahsilat fişinin toplamı "ALINAN")
      [tr['fis.hesap.bakiye'], `-${BIG} TL`],
      [en['fis.hesap.bakiye']!, '-KES 9,999,999'],
      [en['fis.ciroDisi.odenmez']!, 'KES 0'],
      [en['fis.ciroDisi.zayi']!, 'KES 0'],
    ];
    for (const [label, amount] of pairs) {
      expect(width(label, total) + gap + width(amount, total), `${label} ${amount}`).toBeLessThanOrEqual(WIDE);
      // Dar kâğıtta her biri kendi satırına sığar
      expect(width(label, total), label).toBeLessThanOrEqual(NARROW);
      expect(width(amount, total), amount).toBeLessThanOrEqual(NARROW);
    }
    // Sarmanın nedeni: yedi haneli ciro dar kâğıtta adıyla yan yana sığmaz
    expect(width('NET CİRO', total) + gap + width(`${BIG} TL`, total)).toBeGreaterThan(NARROW);
  });

  it('fiş adları 80 mm’de tek satır; banka kıyas başlığı da (panelin kâğıt okuyucusu başlığı tek satırda arar)', async () => {
    const source = read('src/lib/print.tsx');
    // Satış, gün sonu, teslim ve deneme fişinin adı sözlükten (KP-19), banka gün sonununki kaynakta sabit. Yeni bir fiş
    // adı eklenirse buraya da eklensin
    const SOZLUKTEN = ['fis.adisyon', 'fis.musteriNushasi', 'fis.isyeriNushasi', 'fis.z.baslik', 'fis.x.baslik', 'fis.teslim.baslik', 'fis.deneme.baslik', 'fis.tahsilat.baslik', 'fis.hesap.baslik', 'fis.hediye'] as const;
    for (const k of SOZLUKTEN) expect(source, k).toContain(`'${k}'`);
    // Türkçesi eski kâğıdın adının aynısı; son üçü açık hesap tahsilatının fişi, hesap hareketleri ve mağazanın hediye fişi (yeni)
    expect(SOZLUKTEN.map((k) => tr[k])).toEqual(['ADİSYON', 'MÜŞTERİ NÜSHASI', 'İŞYERİ NÜSHASI', 'GÜN SONU · Z {no}', 'ARA RAPOR (X)', 'TESLİM FİŞİ · Z {no}', 'DENEME FİŞİ', 'TAHSİLAT FİŞİ', 'HESAP HAREKETLERİ', 'HEDİYE FİŞİ']);
    const sabit = ['BANKA GÜN SONU · PAVO'];
    for (const t of sabit) expect(source, t).toContain(t);
    const titles = [...SOZLUKTEN.flatMap((k) => [tr[k], en[k]!]).map((t) => t.replace('{no}', '99999')), ...sabit];
    expect(source.match(/<Header boot=\{boot\} title=/g)).toHaveLength(9);
    // Mağaza iade fişinin adı sözlükten gelir (iki dilde): o da tek satıra sığar
    for (const t of ['İADE / RETURN', 'RETURN']) expect(width(t, size('.rc-title'), spacing('.rc-title')), t).toBeLessThanOrEqual(WIDE);
    expect(source.match(/className="rc-title"/g)).toHaveLength(2);
    for (const t of titles) expect(width(t, size('.rc-title'), spacing('.rc-title')), t).toBeLessThanOrEqual(WIDE);
    // Dar kâğıtta ad sözcük arasından kırılır: en uzun sözcük sığar
    const longest = Math.max(...titles.flatMap((t) => t.split(' ')).map(len));
    expect(longest * (EM + spacing('.rc-title')) * size('.rc-title')).toBeLessThanOrEqual(NARROW);

    // Arayüz modülü (tsconfig'te JSX yok: fis.test.ts gibi çalışma anında yüklenir)
    const PRINT = '../src/lib/print';
    const { BANKA_KIYAS_BASLIGI } = (await import(/* @vite-ignore */ PRINT)) as { BANKA_KIYAS_BASLIGI: string };
    expect(width(BANKA_KIYAS_BASLIGI, size('.rc-caption'), spacing('.rc-caption'))).toBeLessThanOrEqual(WIDE);
  });

  it('80 mm kâğıtta 6 mm sağ payla da toplam satırı tek satır, fiş adları sığar (68 mm e2e/fis.mjs’te çizilir)', () => {
    const PAYLI = WIDE - mm(6);
    const total = size('.rc-total');
    for (const [label, amount] of [
      [en['fis.toplam']!, 'KES 9,999,999'],
      [tr['fis.toplam'], `${tlPlain(99_999_999)} TL`],
    ]) expect(width(label!, total) + mm(2) + width(amount!, total), `${label} ${amount}`).toBeLessThanOrEqual(PAYLI);
    for (const k of ['fis.adisyon', 'fis.musteriNushasi', 'fis.isyeriNushasi', 'fis.deneme.baslik', 'fis.hediye'] as const) for (const t of [tr[k], en[k]!]) expect(width(t, size('.rc-title'), spacing('.rc-title')), t).toBeLessThanOrEqual(PAYLI);
  });

  it('kalem: tutar sütunundan sonra ürün adına yer kalır; büyük numara ve çağrı kırılabilir', () => {
    const ch = EM * BASE;
    const fixed = 4.5 * ch + 2 * mm(Number(/^([\d.]+)mm$/.exec(rule('.rc-item')['column-gap'] ?? '')?.[1])) + width('99.999,99', BASE);
    // Ad sütunu (harf): 80 mm'de en az 20, 58 mm'de en az 8; daha uzunu alta kayar
    expect((WIDE - fixed) / ch).toBeGreaterThanOrEqual(20);
    expect((NARROW - fixed) / ch).toBeGreaterThanOrEqual(8);
    // Büyük numara harf harf kırılabilir (overflow-wrap); çağrıda kırılmayan en uzun parça masa no (6 harf)
    expect(width('W', size('.rc-big-no'))).toBeLessThanOrEqual(NARROW);
    expect(width('W'.repeat(NUMARATOR_MAX), size('.rc-call'))).toBeLessThanOrEqual(NARROW);
  });
});
