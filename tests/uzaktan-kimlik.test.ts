import { createHash } from 'node:crypto';
import { copyFileSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { inflateSync } from 'node:zlib';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ESKI_ENV_ONEKI } from '@shared/eski-adlar';
import { ASILPOS_ISARET, ASILPOS_KARO } from '../src/lib/imza';
import { UZAKTAN_ACILIS_BICEMI, UZAKTAN_KIMLIK_DOSYALARI, UZAKTAN_KIMLIK_KLASORU, uzaktanAcilisi, uzaktanDerlemesi, uzaktanKimligi, uzaktanKimliginiKopyala, uzaktanSabiti } from '../vite.config';

/**
 * AsilPOS Uzaktan'ın kimliği (30 Kasım 2026): kasa ile Uzaktan aynı index.html'den ve aynı public/ klasöründen derlenir;
 * Uzaktan'ın adresinde açılış ekranında, sekme simgesinde ve ana ekrana ekleme manifest'inde işletmenin markası (L'Af)
 * görünüyordu. Uzaktan derlemesinde (VITE_ASILPOS_UZAKTAN=1) üçü de AsilPOS: açılış ekranının karosu derlemede değişir
 * (vite.config.ts `uzaktanKimligi`), simgeler ve manifest public-uzaktan/'tan aynı adreslere yazılır. Kasanın kaynakları
 * (index.html, public/) ve kasa derlemesinin çıktısı değişmez; tarayıcı demosu kasanın demosudur. Derleme çıktılarının
 * karşılaştırması ve tarayıcıdaki denetim e2e/uzaktan.mjs'te
 */
/* eslint-disable @typescript-eslint/no-explicit-any */
type Mod = Record<string, any>;
const root = new URL('../', import.meta.url);
const yol = (p: string) => new URL(p, root);
const read = (p: string) => readFileSync(yol(p), 'utf8').replace(/\r\n/g, '\n');
const bytes = (p: string) => readFileSync(yol(p));
const load = (p: string) => import(/* @vite-ignore */ yol(p).href) as Promise<Mod>;
const sha = (b: Buffer | string) => createHash('sha256').update(b).digest('hex');
const between = (s: string, a: string, b: string) => {
  const i = s.indexOf(a);
  expect(i, a).toBeGreaterThanOrEqual(0);
  const j = s.indexOf(b, i + a.length);
  expect(j, b).toBeGreaterThan(i);
  return s.slice(i + a.length, j);
};

const html = read('index.html');
const ESKI_BAYRAK = `VITE_${ESKI_ENV_ONEKI}UZAKTAN`;
const GOVDE = ASILPOS_ISARET.filter((n) => !n[2]);
const CIZGI = ASILPOS_ISARET.filter((n) => n[2]);
/** Açılış ekranının karosundaki iki katman (harf ve çekirdek SVG'leri), yazıldığı gibi */
const katmanlar = (s: string) => [...s.matchAll(/<svg class="acilis-(?:harf|cekirdek)"[\s\S]*?<\/svg>/g)].map((m) => m[0]);
const daireler = (svg: string) => [...svg.matchAll(/<circle cx="([\d.]+)" cy="([\d.]+)" r="([\d.]+)"/g)].map((m) => [Number(m[1]), Number(m[2]), Number(m[3])]);

const dirs: string[] = [];
const gecici = () => {
  const d = mkdtempSync(join(tmpdir(), 'asilpos-uzaktan-kimlik-'));
  dirs.push(d);
  return d;
};
afterEach(() => {
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
  vi.unstubAllEnvs();
  vi.resetModules();
});

/** PNG: başlık, parça türleri ve pikseller (8 bit RGB; kasanın ve Uzaktan'ın simgeleri bu türde) */
function png(buf: Buffer) {
  expect(buf.subarray(0, 8).toString('hex'), 'PNG imzası').toBe('89504e470d0a1a0a');
  const parcalar: { tur: string; veri: Buffer }[] = [];
  for (let p = 8; p < buf.length; ) {
    const boy = buf.readUInt32BE(p);
    parcalar.push({ tur: buf.toString('latin1', p + 4, p + 8), veri: buf.subarray(p + 8, p + 8 + boy) });
    p += 12 + boy;
  }
  const baslik = parcalar[0]!.veri;
  const en = baslik.readUInt32BE(0);
  const boy = baslik.readUInt32BE(4);
  const bilgi = { en, boy, derinlik: baslik[8], renk: baslik[9], turler: [...new Set(parcalar.map((x) => x.tur))] };
  const piksel = () => {
    expect([bilgi.derinlik, bilgi.renk], 'RGB, 8 bit').toEqual([8, 2]);
    const ham = inflateSync(Buffer.concat(parcalar.filter((x) => x.tur === 'IDAT').map((x) => x.veri)));
    const satir = en * 3;
    const out = Buffer.alloc(satir * boy);
    for (let y = 0; y < boy; y++) {
      const suzgec = ham[y * (satir + 1)]!;
      for (let x = 0; x < satir; x++) {
        const a = x >= 3 ? out[y * satir + x - 3]! : 0;
        const b = y > 0 ? out[(y - 1) * satir + x]! : 0;
        const c = x >= 3 && y > 0 ? out[(y - 1) * satir + x - 3]! : 0;
        const pa = Math.abs(b - c);
        const pb = Math.abs(a - c);
        const pc = Math.abs(a + b - 2 * c);
        const tahmin = [0, a, b, (a + b) >> 1, pa <= pb && pa <= pc ? a : pb <= pc ? b : c][suzgec]!;
        out[y * satir + x] = (ham[y * (satir + 1) + 1 + x]! + tahmin) & 255;
      }
    }
    return (x: number, y: number) => [out[y * satir + x * 3]!, out[y * satir + x * 3 + 1]!, out[y * satir + x * 3 + 2]!];
  };
  return { ...bilgi, piksel };
}

/** ICO: tür ve girişler (her girişin verisi PNG) */
function ico(buf: Buffer) {
  const girisler = [...Array(buf.readUInt16LE(4))].map((_, i) => {
    const o = 6 + i * 16;
    const bayt = buf.readUInt32LE(o + 8);
    const konum = buf.readUInt32LE(o + 12);
    return { en: buf[o]!, boy: buf[o + 1]!, duzlem: buf.readUInt16LE(o + 4), bit: buf.readUInt16LE(o + 6), konum, bayt, veri: buf.subarray(konum, konum + bayt) };
  });
  return { ayrilmis: buf.readUInt16LE(0), tur: buf.readUInt16LE(2), girisler };
}

const renk = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
const yakin = (a: number[], b: number[], pay = 2) => a.every((v, i) => Math.abs(v - b[i]!) <= pay);

describe('Uzaktan derlemesi: etkinlik kuralı', () => {
  it("bayrak yokken kapalı; yeni adla ve eski adla '1' iken açık; tarayıcı demosunda hep kapalı (remote.ts REMOTE ile aynı)", () => {
    expect(uzaktanDerlemesi({}, 'production')).toBe(false);
    expect(uzaktanDerlemesi({ VITE_ASILPOS_UZAKTAN: '1' }, 'production')).toBe(true);
    expect(uzaktanDerlemesi({ VITE_ASILPOS_UZAKTAN: '1' }, 'development')).toBe(true);
    expect(uzaktanDerlemesi({ [ESKI_BAYRAK]: '1' }, 'production')).toBe(true);
    expect(uzaktanDerlemesi({ VITE_ASILPOS_UZAKTAN: '1' }, 'demo')).toBe(false);
    expect(uzaktanDerlemesi({ [ESKI_BAYRAK]: '1' }, 'demo')).toBe(false);
    for (const v of ['0', '', 'true', 'evet']) expect(uzaktanDerlemesi({ VITE_ASILPOS_UZAKTAN: v }, 'production'), v).toBe(false);
    // Yeni ad yazılıysa eski ada bakılmaz (remote.ts'teki `??`)
    expect(uzaktanDerlemesi({ VITE_ASILPOS_UZAKTAN: '0', [ESKI_BAYRAK]: '1' }, 'production')).toBe(false);
    // Arayüzün kuralı aynı ifade: biri değişirse açılış ekranı ile uygulama ayrı kimlikte açılırdı
    const remote = read('src/lib/remote.ts');
    expect(remote).toContain('const uzaktanBayragi = import.meta.env.VITE_ASILPOS_UZAKTAN ?? (import.meta.env as Record<string, string | undefined>)[`VITE_${ESKI_ENV_ONEKI}UZAKTAN`];');
    expect(remote).toContain("export const REMOTE = uzaktanBayragi === '1' && import.meta.env.MODE !== 'demo';");
  });

  it('kasa derlemesinde bayrak derleme anında sabit: Uzaktan\'ın kodu kasanın ilk betiğine girmez', () => {
    // Eski adın okunuşu (`import.meta.env[...]`) derlemede çözülemiyordu: REMOTE sabit olmadığından Uzaktan girişi,
    // Kontrol ve şube seçici kasanın açılış betiğine giriyordu. Yeni adın değeri artık derlemede yazılır ('1' ya da '0'),
    // `??` eski ada hiç bakmaz ve REMOTE sabit olur; kural uzaktanDerlemesi ile aynı kalır
    const ADI = 'import.meta.env.VITE_ASILPOS_UZAKTAN';
    const durumlar: [Record<string, string>, string][] = [
      [{}, 'production'],
      [{ VITE_ASILPOS_UZAKTAN: '1' }, 'production'],
      [{ VITE_ASILPOS_UZAKTAN: '1' }, 'development'],
      [{ [ESKI_BAYRAK]: '1' }, 'production'],
      [{ VITE_ASILPOS_UZAKTAN: '1' }, 'demo'],
      [{ [ESKI_BAYRAK]: '1' }, 'demo'],
      [{ VITE_ASILPOS_UZAKTAN: '0', [ESKI_BAYRAK]: '1' }, 'production'],
      [{ VITE_ASILPOS_UZAKTAN: 'true' }, 'production'],
    ];
    for (const [env, mode] of durumlar) {
      const sabit = uzaktanSabiti(env, mode);
      expect(Object.keys(sabit)).toEqual([ADI]);
      const deger = JSON.parse(sabit[ADI]!) as string;
      expect(deger === '1' ? '1' : '0').toBe(deger);
      // remote.ts: REMOTE = (yeni ?? eski) === '1' && MODE !== 'demo'; yeni ad artık hep yazılı
      expect(deger === '1' && mode !== 'demo', JSON.stringify([env, mode])).toBe(uzaktanDerlemesi(env, mode));
    }
    expect(read('vite.config.ts')).toContain('define: uzaktanSabiti(loadEnv(mode, process.cwd(), \'VITE_\'), mode),');
  });

  it('bayrak yalnız Vercel derlemesinin ilk komutunda; güncelleme kanalı ve Windows paketi kasanın kimliğiyle derlenir', () => {
    expect(JSON.parse(read('vercel.json')).buildCommand).toBe('VITE_ASILPOS_UZAKTAN=1 npm run build && npm run build:demo && npm run kanal');
    const kanal = read('scripts/kasa/windows/kurulum/kanal.mjs');
    expect(kanal).toContain('delete env.VITE_ASILPOS_UZAKTAN;');
    expect(kanal).toContain(`delete env.${ESKI_BAYRAK};`);
    expect(read('scripts/kasa/windows/kurulum/derle.mjs')).not.toContain('UZAKTAN');
    expect(read('vite.config.ts')).toContain('acilisBicemi(), uzaktanKimligi()],');
  });
});

/** Eklentiyi sahte yapılandırmayla kurar (Vite'in configResolved'a verdiği kadarı) */
function eklenti(env: Record<string, string>, mode: string, outDir = 'dist/web') {
  const p = uzaktanKimligi();
  const gunluk: string[] = [];
  (p.configResolved as (c: unknown) => void)({ env, mode, root: fileURLToPath(root), build: { outDir }, logger: { info: (m: string) => gunluk.push(m) } });
  const donusum = p.transformIndexHtml as { order: string; handler: (h: string) => string };
  const yaz = (dir: string | undefined) => (p.writeBundle as (o: { dir?: string }) => void)({ dir });
  const araKatman = () => {
    const eklenen: ((req: { url?: string }, res: Mod, next: () => void) => void)[] = [];
    (p.configureServer as (s: unknown) => void)({ middlewares: { use: (f: (typeof eklenen)[number]) => eklenen.push(f) } });
    return eklenen;
  };
  return { donusum, yaz, araKatman, gunluk };
}

describe('Uzaktan derlemesi: açılış ekranı', () => {
  const uzaktan = uzaktanAcilisi(html);

  it('bayraksız derlemede index.html birebir aynı kalır; tarayıcı demosunda da', () => {
    for (const [env, mode] of [
      [{}, 'production'],
      [{}, 'development'],
      [{ VITE_ASILPOS_UZAKTAN: '1' }, 'demo'],
      [{ [ESKI_BAYRAK]: '1' }, 'demo'],
    ] as const) {
      const { donusum } = eklenti(env, mode);
      expect(donusum.handler(html), mode).toBe(html);
    }
    // Uzaktan'da (yeni ve eski adla) dönüşüm; kaynak sayfa üzerinde, Vite'in işlemesinden önce
    for (const env of [{ VITE_ASILPOS_UZAKTAN: '1' }, { [ESKI_BAYRAK]: '1' }] as Record<string, string>[]) {
      const { donusum } = eklenti(env, 'production');
      expect(donusum.order).toBe('pre');
      expect(donusum.handler(html)).toBe(uzaktan);
    }
    expect(uzaktan).not.toBe(html);
  });

  it("karoda L'Af yolu kalmaz; noktalar ASILPOS_ISARET ile aynı, turuncu üç nokta ayrı katmanda (yerine düşen o)", async () => {
    const { LETTERS, BEAN } = await load('src/components/LafMark.tsx');
    expect(html).toContain(LETTERS);
    expect(html).toContain(BEAN);
    expect(uzaktan).not.toContain(LETTERS);
    expect(uzaktan).not.toContain(BEAN);
    const karo = between(uzaktan, '<div class="acilis-marka" aria-hidden="true">', '</div>');
    expect(karo).not.toMatch(/<path|1035\.2/);
    const [harf, cekirdek, ...fazla] = katmanlar(karo);
    expect(fazla).toEqual([]);
    const kare = `viewBox="0 0 ${ASILPOS_KARO.kare} ${ASILPOS_KARO.kare}"`;
    expect(harf).toContain(`<svg class="acilis-harf" ${kare} fill="${ASILPOS_KARO.nokta}" focusable="false">`);
    expect(cekirdek).toContain(`<svg class="acilis-cekirdek" ${kare} fill="${ASILPOS_KARO.cizgi}" focusable="false">`);
    expect(daireler(harf!)).toEqual(GOVDE.map(([x, y]) => [x, y, ASILPOS_KARO.r]));
    expect(daireler(cekirdek!)).toEqual(CIZGI.map(([x, y]) => [x, y, ASILPOS_KARO.r]));
    expect(CIZGI).toHaveLength(3);
    expect(karo.match(/<circle /g)).toHaveLength(ASILPOS_ISARET.length);
    // Yerine düşme hareketi çekirdek katmanına bağlı ve Uzaktan çıktısında da duruyor
    expect(uzaktan).toMatch(/\.acilis-cekirdek \{\s+animation: acilis-damla /);
    // Renkler ve ölçü uygulamadaki karonun (AsilPosKaro) aynısı
    const logo = read('src/components/AsilPosLogo.tsx');
    expect(logo).toContain(`viewBox="0 0 ${ASILPOS_KARO.kare} ${ASILPOS_KARO.kare}"`);
    expect(logo).toContain(`r = ${ASILPOS_KARO.r} }`);
    expect(logo).toContain(`bg-[${ASILPOS_KARO.zemin}] text-[${ASILPOS_KARO.nokta}]`);
    expect(read('src/index.css')).toContain(`--admin-primary: ${ASILPOS_KARO.cizgi};`);
  });

  it('kare işaretin biçemi yalnız Uzaktan çıktısında, sayfanın gerisi kaynakla birebir aynı', () => {
    expect(html).not.toContain(UZAKTAN_ACILIS_BICEMI);
    expect(uzaktan.split(UZAKTAN_ACILIS_BICEMI)).toHaveLength(2);
    // Kasanın kurallarından sonra (aynı seçici: sonraki geçer), biçemin içinde
    const at = uzaktan.indexOf(UZAKTAN_ACILIS_BICEMI);
    expect(at).toBeGreaterThan(uzaktan.indexOf('.acilis--hemen :is('));
    expect(uzaktan.slice(at + UZAKTAN_ACILIS_BICEMI.length).startsWith('    </style>')).toBe(true);
    expect(UZAKTAN_ACILIS_BICEMI).toMatch(/\.acilis-harf,\n {6}\.acilis-cekirdek \{\n {8}width: calc\(var\(--karo\) \* 0\.62\);\n {8}height: calc\(var\(--karo\) \* 0\.62\);\n {6}\}/);
    expect(UZAKTAN_ACILIS_BICEMI).toContain(`background: ${ASILPOS_KARO.zemin};`);
    // Gece karosu gece zemininde ince çizgiyle görünür: çizgi gölge listesinde değil (`--a-golge` gecede `none`,
    // listede geçersiz), kenarlıkta
    expect(UZAKTAN_ACILIS_BICEMI).toContain('border: 1px solid rgb(255 255 255 / 0.1);');
    expect(UZAKTAN_ACILIS_BICEMI).toContain('box-shadow: var(--a-golge);');
    expect(between(html, "html.dark .acilis {", '}')).toContain('--a-golge: none;');
    // Açılış ekranının kuralları Uzaktan'da da geçerli: dış kaynak yok, uzun tire yok, tek modül betiği
    expect(UZAKTAN_ACILIS_BICEMI).not.toMatch(/url\(|@import|@font-face|[–—]/);
    expect(between(uzaktan, '<div id="acilis"', '<div id="root">')).not.toMatch(/\s(src|href|xlink:href)=/);
    // Karo ve ek biçem geri alınınca kaynak sayfa: başka hiçbir şey değişmedi
    const [h0, c0] = katmanlar(html);
    const [h1, c1] = katmanlar(uzaktan);
    expect(uzaktan.replace(UZAKTAN_ACILIS_BICEMI, '').replace(h1!, h0!).replace(c1!, c0!)).toBe(html);
  });

  it('aranan yapı yoksa derleme durur (Uzaktan sessizce kasanın kimliğiyle çıkmaz)', () => {
    expect(() => uzaktanAcilisi('<html><head><style>\n    </style></head><body></body></html>')).toThrow(/bulunamadı/);
    expect(() => uzaktanAcilisi(html.replace('class="acilis-cekirdek"', 'class="acilis-baska"'))).toThrow(/bulunamadı/);
    expect(() => uzaktanAcilisi(html.replace('    </style>', '    <!-- -->'))).toThrow(/bulunamadı/);
  });

  it("React'teki eş iki kipte doğru markayı çizer: kasada ve demoda L'Af, Uzaktan'da index.html'in Uzaktan çıktısıyla aynı katmanlar", async () => {
    const { createElement } = await import('react');
    const { renderToStaticMarkup } = await import('react-dom/server');
    const ciz = async (env: Record<string, string>) => {
      vi.unstubAllEnvs();
      vi.resetModules();
      // Testi koşturan ortamda bayrak tanımlıysa da sonuç değişmesin: yazılmayan ad tanımsız
      for (const [k, v] of Object.entries({ VITE_ASILPOS_UZAKTAN: undefined, [ESKI_BAYRAK]: undefined, ...env })) vi.stubEnv(k, v);
      const { AcilisEkrani } = await load('src/components/Acilis.tsx');
      const cizim = renderToStaticMarkup(createElement(AcilisEkrani, {}));
      expect(cizim).toContain('<div class="acilis-marka" aria-hidden="true">');
      // React kapanış etiketini ayrı yazar; index.html kendi kendini kapatan etiketle
      return katmanlar(cizim).map((s) => s.replace(/><\/(circle|path)>/g, ' />'));
    };
    expect(await ciz({})).toEqual(katmanlar(html));
    expect(await ciz({ VITE_ASILPOS_UZAKTAN: '1' })).toEqual(katmanlar(uzaktan));
    expect(await ciz({ [ESKI_BAYRAK]: '1' })).toEqual(katmanlar(uzaktan));
    expect(await ciz({ VITE_ASILPOS_UZAKTAN: '1', MODE: 'demo' })).toEqual(katmanlar(html));
    const tsx = read('src/components/Acilis.tsx');
    expect(tsx).toContain("import { REMOTE } from '@/lib/remote';");
    expect(tsx).toMatch(/function AcilisMarka\(\) \{\n {2}if \(REMOTE\) \{/);
  });
});

describe('Uzaktan derlemesi: simge ve manifest (public-uzaktan)', () => {
  const kasa = (f: string) => bytes(`public/${f}`);
  const uzak = (f: string) => bytes(`${UZAKTAN_KIMLIK_KLASORU}/${f}`);
  const PNGLER = UZAKTAN_KIMLIK_DOSYALARI.filter((f) => f.endsWith('.png'));

  it('klasörde yalnız kimlik dosyaları var; hepsi kasanınkilerle aynı adreste ve onlardan farklı', () => {
    // Gizli dosyalar (işletim sisteminin bıraktığı) sayılmaz
    const dosyalar = (dir: string): string[] =>
      readdirSync(yol(`${dir}/`), { withFileTypes: true }).flatMap((e) => (e.name.startsWith('.') ? [] : e.isDirectory() ? dosyalar(`${dir}/${e.name}`) : [`${dir}/${e.name}`]));
    expect(dosyalar(UZAKTAN_KIMLIK_KLASORU).map((f) => f.slice(UZAKTAN_KIMLIK_KLASORU.length + 1)).sort()).toEqual([...UZAKTAN_KIMLIK_DOSYALARI].sort());
    // Kasanın public/ klasöründe başka dosya yalnız bildirim betiği (iki derlemede ortak). public/'e yeni dosya eklenince
    // burası düşer: kimlik dosyasıysa (simge, manifest) AsilPOS karşılığı public-uzaktan/'a ve listeye, değilse buraya yazılır
    expect(dosyalar('public').map((f) => f.slice('public/'.length)).sort()).toEqual([...UZAKTAN_KIMLIK_DOSYALARI, 'sw.js'].sort());
    for (const f of UZAKTAN_KIMLIK_DOSYALARI) expect(sha(uzak(f)), f).not.toBe(sha(kasa(f)));
    // index.html'in bağlantıları bu adresleri gösterir; bildirim simgesi de (sw.js değişmeden AsilPOS olur)
    for (const f of ['favicon.ico', 'favicon.svg', 'manifest.webmanifest', 'icons/icon-32.png', 'icons/icon-192.png', 'icons/apple-touch-icon.png']) expect(html, f).toContain(`href="/${f}"`);
    expect(read('public/sw.js')).toContain("icon: '/icons/icon-192.png',");
  });

  it('kasanın kimlik dosyaları değişmedi (özetler sabit)', () => {
    // Kasa penceresinin simgesi ve ana ekrana eklenen kasa bunlardan; bilerek değiştirilirse özet de güncellenir.
    // Metin dosyaları satır sonu LF ile özetlenir (çalışma kopyası CRLF olabilir)
    const metin = (f: string) => sha(read(`public/${f}`));
    expect(metin('manifest.webmanifest')).toBe('0b585a151f8fd157291a8c567972c2d238b8fa3ac83fc9d2fc065e1e513200fd');
    expect(metin('favicon.svg')).toBe('93347a53fa0c7ad2d2d5fd351f9c74487ce750a2b180df7837ee9e911ea80448');
    expect(sha(kasa('favicon.ico'))).toBe('1a3ac161e247f05133446fd75fed9363db1b7b1be1b781ead2d2645ee26d5eea');
    expect(sha(kasa('icons/icon-32.png'))).toBe('033b91801bcc1952bc5f9b692fad2a3108c0527646d708f361472e7917553e45');
    expect(sha(kasa('icons/icon-192.png'))).toBe('5fe7f275c6df0a123c681cf8c6f764a7ec40a3851329eeb96796594aa0d9c5ab');
    expect(sha(kasa('icons/icon-512.png'))).toBe('9f1db0ba10ae0f27a37891e7d2ca9f1f58f6c4d906331eee97fcf112d3f45ff3');
    expect(sha(kasa('icons/icon-maskable-512.png'))).toBe('c49d373f1fb294fecb04600034a46332149f244f1924cf35f0f5cfa7abd76e25');
    expect(sha(kasa('icons/apple-touch-icon.png'))).toBe('d127d036aa4131d973c138368f8ca36799e9cc551ba9088bd00532ae0b1d2445');
  });

  it("manifest: adı AsilPOS Uzaktan, açıklamada işletme adı yok; kimlik, kapsam, görünüm, renkler ve simge yolları kasanınkiyle aynı", () => {
    const k = JSON.parse(read('public/manifest.webmanifest'));
    const u = JSON.parse(read(`${UZAKTAN_KIMLIK_KLASORU}/manifest.webmanifest`));
    expect(u.name).toBe('AsilPOS Uzaktan');
    expect(u.short_name).toBe('AsilPOS');
    expect(u.description).toBe('AsilPOS Uzaktan: dükkânın canlı özeti, raporlar ve uzaktan yönetim');
    expect(JSON.stringify(u)).not.toMatch(/affogato|lafmaliyet|ladmin/i);
    // Aynı kimlik ve kapsam: ana ekrana eklenmiş Uzaktan aynı uygulama kalır (bildirim aboneliği de)
    expect({ ...u, name: k.name, description: k.description }).toEqual(k);
    expect(u).toMatchObject({ id: '/', start_url: '/', scope: '/', display: 'standalone', orientation: 'any', lang: 'tr' });
    for (const i of u.icons) expect(UZAKTAN_KIMLIK_DOSYALARI as readonly string[], i.src).toContain(i.src.slice(1));
  });

  it('PNG simgeler kasanınkilerle aynı boyda ve aynı kuralda: opak, tam kare, 8 bit RGB', async () => {
    const { PNG_SIMGELERI } = await load('scripts/uzaktan-simge.mjs');
    expect(PNG_SIMGELERI.map((s: Mod) => s.dosya).sort()).toEqual([...PNGLER].sort());
    const boylar: Record<string, number> = { 'icons/icon-32.png': 32, 'icons/icon-192.png': 192, 'icons/icon-512.png': 512, 'icons/icon-maskable-512.png': 512, 'icons/apple-touch-icon.png': 180 };
    for (const f of PNGLER) {
      const k = png(kasa(f));
      const u = png(uzak(f));
      expect([u.en, u.boy], f).toEqual([boylar[f], boylar[f]]);
      expect([u.en, u.boy, u.derinlik, u.renk], f).toEqual([k.en, k.boy, k.derinlik, k.renk]);
      expect(PNG_SIMGELERI.find((s: Mod) => s.dosya === f).boy, f).toBe(u.boy);
      // Saydamlık kanalı ve saydam renk yok (apple-touch-icon opak olmalı); köşeler de karonun rengi: yuvarlatılmamış
      expect([u.derinlik, u.renk], f).toEqual([8, 2]);
      expect(u.turler, f).toEqual(['IHDR', 'IDAT', 'IEND']);
      expect(k.turler, f).toEqual(['IHDR', 'IDAT', 'IEND']);
      const p = u.piksel();
      for (const [x, y] of [[0, 0], [u.en - 1, 0], [0, u.boy - 1], [u.en - 1, u.boy - 1]] as const) expect(p(x, y), `${f} köşe`).toEqual(renk(ASILPOS_KARO.zemin));
    }
  });

  it('simgelerdeki işaret ASILPOS_ISARET: her nokta yerinde ve renginde, ızgaranın boş gözleri karo rengi; maskable güvenli alanda', async () => {
    const { PNG_SIMGELERI } = await load('scripts/uzaktan-simge.mjs');
    const zemin = renk(ASILPOS_KARO.zemin);
    const dolu = new Set(ASILPOS_ISARET.map(([x, y]) => `${x},${y}`));
    for (const s of PNG_SIMGELERI as { dosya: string; boy: number; oran: number }[]) {
      const u = png(uzak(s.dosya));
      const p = u.piksel();
      // İşaretin birimi piksel olarak; nokta merkezinin düştüğü piksel
      const olcek = (s.boy * s.oran) / ASILPOS_KARO.kare;
      const pay = (s.boy * (1 - s.oran)) / 2;
      const at = (n: number) => Math.min(s.boy - 1, Math.floor(pay + n * olcek));
      // Büyük simgede nokta merkezi tam renginde; 32 pikselde nokta 2 piksel, merkez pikseli kenar yumuşatmasıyla açık kalır
      const tam = olcek * ASILPOS_KARO.r > 2;
      for (const [x, y, cizgi] of ASILPOS_ISARET) {
        const c = p(at(x), at(y));
        const beklenen = renk(cizgi ? ASILPOS_KARO.cizgi : ASILPOS_KARO.nokta);
        expect(tam ? yakin(c, beklenen) : yakin(c, beklenen, 48), `${s.dosya} nokta ${x},${y}: ${c}`).toBe(true);
      }
      for (let gx = 2; gx < ASILPOS_KARO.kare; gx += 4) {
        for (let gy = 2; gy < ASILPOS_KARO.kare; gy += 4) {
          if (!dolu.has(`${gx},${gy}`)) expect(yakin(p(at(gx), at(gy)), zemin, tam ? 2 : 48), `${s.dosya} boş göz ${gx},${gy}`).toBe(true);
        }
      }
      // İşaret karonun ortasında: sol ve sağ yarı ayna (kenar yumuşatması iki yanda birkaç ton ayrışabilir)
      for (const y of [at(2), at(22), at(34)]) for (let x = 0; x < s.boy / 2; x++) expect(yakin(p(x, y), p(s.boy - 1 - x, y), 24), `${s.dosya} ayna ${x},${y}`).toBe(true);
    }
    // Uygulama simgelerinde AsilPosKaro'nun oranı (~%62); maskable'da işaret küçülür
    const oran = (f: string) => (PNG_SIMGELERI as Mod[]).find((s) => s.dosya === f)!.oran as number;
    for (const f of ['icons/icon-512.png', 'icons/icon-192.png', 'icons/apple-touch-icon.png']) expect(oran(f), f).toBeCloseTo(0.62, 2);
    expect(oran('icons/icon-maskable-512.png')).toBeLessThan(oran('icons/icon-512.png'));
    // Maskable: karo dışındaki her piksel ortadaki %80 çaplı dairenin içinde (hangi biçimle kırpılırsa kırpılsın görünür)
    const m = png(uzak('icons/icon-maskable-512.png'));
    const mp = m.piksel();
    let enUzak = 0;
    for (let y = 0; y < m.boy; y++) for (let x = 0; x < m.en; x++) if (!yakin(mp(x, y), zemin, 12)) enUzak = Math.max(enUzak, Math.hypot(x + 0.5 - m.en / 2, y + 0.5 - m.boy / 2));
    expect(enUzak).toBeGreaterThan(m.en * 0.25);
    expect(enUzak).toBeLessThanOrEqual(m.en * 0.4);
  });

  it('favicon.ico 16, 32 ve 48 pikselin PNG girişleriyle (kasanınki gibi); favicon.svg üreticinin çıktısı', async () => {
    const { ICO_SIMGESI, SVG_SIMGESI, KOSE, karoSvg } = await load('scripts/uzaktan-simge.mjs');
    for (const dosya of [kasa('favicon.ico'), uzak('favicon.ico')]) {
      const i = ico(dosya);
      expect([i.ayrilmis, i.tur]).toEqual([0, 1]);
      expect(i.girisler.map((g) => g.en)).toEqual([16, 32, 48]);
      let konum = 6 + 16 * i.girisler.length;
      for (const g of i.girisler) {
        expect([g.boy, g.duzlem, g.bit, g.konum], `${g.en}`).toEqual([g.en, 1, 32, konum]);
        const p = png(Buffer.from(g.veri));
        expect([p.en, p.boy, p.derinlik, p.renk, p.turler], `${g.en}`).toEqual([g.en, g.en, 8, 2, ['IHDR', 'IDAT', 'IEND']]);
        konum += g.bayt;
      }
      expect(konum).toBe(dosya.length);
    }
    expect(ICO_SIMGESI.girisler.map((g: Mod) => g.boy)).toEqual([16, 32, 48]);
    // Uzaktan'ın girişlerinde karo rengi ve işaretin iki rengi var (16 pikselde noktalar birleşir, renkler yumuşar)
    const zemin = renk(ASILPOS_KARO.zemin);
    for (const g of ico(uzak('favicon.ico')).girisler) {
      const p = png(Buffer.from(g.veri)).piksel();
      expect(p(0, 0), `${g.en}`).toEqual(zemin);
      let acik = 0;
      let turuncu = 0;
      for (let y = 0; y < g.en; y++) {
        for (let x = 0; x < g.en; x++) {
          const [r, gr, b] = p(x, y) as [number, number, number];
          if (r > 150 && gr > 150 && b > 150) acik++;
          else if (r > 150 && gr < 130 && b < 90) turuncu++;
        }
      }
      expect(acik, `${g.en} açık`).toBeGreaterThan(g.en);
      expect(turuncu, `${g.en} turuncu`).toBeGreaterThan(0);
    }
    // SVG: yuvarlak köşeli gece karosu ve noktalar; dosya üreticinin bugünkü çıktısı (işaret değişince yeniden üretilir)
    const svg = read(`${UZAKTAN_KIMLIK_KLASORU}/favicon.svg`);
    expect(svg).toBe(karoSvg({ isaret: ASILPOS_ISARET, karo: ASILPOS_KARO, ...SVG_SIMGESI, kose: KOSE }));
    expect(svg).toMatch(new RegExp(`<rect [^>]*rx="[\\d.]+" fill="${ASILPOS_KARO.zemin}"/>`));
    expect(KOSE).toBe(0.22);
    const [govde, cizgi] = [between(svg, `<g fill="${ASILPOS_KARO.nokta}">`, '</g>'), between(svg, `<g fill="${ASILPOS_KARO.cizgi}">`, '</g>')];
    expect(daireler(govde).map(([x, y]) => [x, y])).toEqual(GOVDE.map(([x, y]) => [x, y]));
    expect(daireler(cizgi).map(([x, y]) => [x, y])).toEqual(CIZGI.map(([x, y]) => [x, y]));
    expect(svg).not.toMatch(/<path|href|<script|<image/);
  });
});

describe('Uzaktan derlemesi: kimlik dosyaları çıktıya yazılır', () => {
  /** Vite'in paketi yazmadan önce yaptığı: public/ çıktı klasörüne kopyalanır */
  const kasaCiktisi = () => {
    const out = gecici();
    for (const f of [...UZAKTAN_KIMLIK_DOSYALARI, 'sw.js']) {
      mkdirSync(dirname(join(out, f)), { recursive: true });
      copyFileSync(yol(`public/${f}`), join(out, f));
    }
    return out;
  };
  const ayni = (out: string, kaynak: string, f: string) => readFileSync(join(out, f)).equals(bytes(`${kaynak}/${f}`));

  it('paket yazılınca kasanın dosyalarının üstüne, aynı adreslere; bildirim betiği ortak kalır', () => {
    const out = kasaCiktisi();
    const uzaktan = eklenti({ VITE_ASILPOS_UZAKTAN: '1' }, 'production');
    uzaktan.yaz(out);
    for (const f of UZAKTAN_KIMLIK_DOSYALARI) expect(ayni(out, UZAKTAN_KIMLIK_KLASORU, f), f).toBe(true);
    expect(ayni(out, 'public', 'sw.js')).toBe(true);
    // Derleme günlüğüne bir satır (Vercel'de kimliğin yazıldığı oradan görülür)
    expect(uzaktan.gunluk).toEqual([`AsilPOS Uzaktan kimliği: açılış ekranı, simge ve manifest (public-uzaktan/, ${UZAKTAN_KIMLIK_DOSYALARI.length} dosya)`]);
    // Çıktı klasörü Vite'in bildirdiği klasördür; bildirilmezse yapılandırmadaki (kök klasöre göre)
    const bos = gecici();
    eklenti({ [ESKI_BAYRAK]: '1' }, 'production', bos).yaz(undefined);
    for (const f of UZAKTAN_KIMLIK_DOSYALARI) expect(ayni(bos, UZAKTAN_KIMLIK_KLASORU, f), f).toBe(true);
    expect(readdirSync(bos).sort()).toEqual(['favicon.ico', 'favicon.svg', 'icons', 'manifest.webmanifest']);
  });

  it('kasa derlemesinde ve tarayıcı demosunda hiçbir dosyaya dokunulmaz', () => {
    for (const [env, mode] of [
      [{}, 'production'],
      [{ VITE_ASILPOS_UZAKTAN: '0' }, 'production'],
      [{ VITE_ASILPOS_UZAKTAN: '1' }, 'demo'],
    ] as const) {
      const out = kasaCiktisi();
      const e = eklenti(env, mode);
      e.yaz(out);
      for (const f of [...UZAKTAN_KIMLIK_DOSYALARI, 'sw.js']) expect(ayni(out, 'public', f), `${mode} ${f}`).toBe(true);
      expect(e.araKatman(), mode).toEqual([]);
      expect(e.gunluk, mode).toEqual([]);
    }
  });

  it('eksik kimlik dosyası derlemeyi durdurur', () => {
    const kaynak = gecici();
    expect(() => uzaktanKimliginiKopyala(kaynak, gecici())).toThrow(/ENOENT/);
  });

  it('geliştirme sunucusunda (bayrakla) aynı adreslerden sunulur; öteki istekler sıradakine geçer', () => {
    const [ara, ...fazla] = eklenti({ VITE_ASILPOS_UZAKTAN: '1' }, 'development').araKatman();
    expect(fazla).toEqual([]);
    const iste = (url: string) => {
      const yanit = { basliklar: {} as Record<string, string>, govde: null as Buffer | null, gecti: false };
      ara!({ url }, { setHeader: (k: string, v: string) => (yanit.basliklar[k] = v), end: (b: Buffer) => (yanit.govde = b) }, () => (yanit.gecti = true));
      return yanit;
    };
    const turler: Record<string, string> = { 'favicon.ico': 'image/x-icon', 'favicon.svg': 'image/svg+xml', 'manifest.webmanifest': 'application/manifest+json', 'icons/icon-192.png': 'image/png' };
    for (const f of UZAKTAN_KIMLIK_DOSYALARI) {
      const y = iste(`/${f}?v=1`);
      expect(y.gecti, f).toBe(false);
      expect(y.govde!.equals(bytes(`${UZAKTAN_KIMLIK_KLASORU}/${f}`)), f).toBe(true);
      if (turler[f]) expect(y.basliklar['content-type'], f).toBe(turler[f]);
    }
    for (const url of ['/sw.js', '/', '/patron', '/icons/', '/icons/../manifest.webmanifest', '/src/main.tsx', '/public-uzaktan/favicon.ico']) {
      const y = iste(url);
      expect(y.gecti, url).toBe(true);
      expect(y.govde, url).toBeNull();
    }
  });
});
