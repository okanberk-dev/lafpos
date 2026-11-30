// AsilPOS Uzaktan'ın kimlik simgelerini üretir: public-uzaktan/ altına favicon.svg, favicon.ico ve icons/*.png.
// Uzaktan derlemesi (VITE_ASILPOS_UZAKTAN=1) bunları kasanınkilerle aynı adreslere koyar (vite.config.ts
// uzaktanKimligi); kasanın simgeleri public/'te durur ve değişmez. manifest.webmanifest elle yazılır, bu betik dokunmaz.
// Tek kaynak src/lib/imza.ts: noktalar ASILPOS_ISARET, ölçü ve renkler ASILPOS_KARO (uygulamadaki AsilPosKaro'nun
// görünümü: gece karosu, açık noktalar, turuncu çizgi). SVG'yi Chromium çizer (playwright-core; e2e'nin tarayıcısı),
// PNG'yi ve ICO'yu betik kendisi yazar: yeni bağımlılık yok. PNG'ler kasanınkilerin kuralında (opak, tam kare, yalnız
// IHDR/IDAT/IEND); yuvarlak köşe yalnız favicon.svg'de. CI'da koşmaz, üretilen dosyalar depoya girer: işaret ya da
// ölçüler değişince yeniden çalıştırılır (tests/uzaktan-kimlik.test.ts dosyaların işaretle tuttuğunu denetler).
// Kullanım: node scripts/uzaktan-simge.mjs
//   Tarayıcı: ASILPOS_E2E_CHROME (e2e ile aynı); yoksa /opt/pw-browsers/chromium, o da yoksa kurulu Chrome.
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { crc32, deflateSync } from 'node:zlib';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const OUT = join(ROOT, 'public-uzaktan');

/** Karonun köşesi (yalnız favicon.svg): kenarın %22'si, AsilPosKaro ile aynı */
export const KOSE = 0.22;

/**
 * `oran`: işaretin karodaki payı (36 birimlik karenin kenarı / karonun kenarı); `r`: nokta yarıçapı (yazılmazsa
 * ASILPOS_KARO.r). Uygulama simgelerinde AsilPosKaro'nun oranı (~%62); maskable'da işaret güvenli alanın (ortadaki %80
 * çaplı daire) içinde kalır. Sekme simgeleri küçük çizilir, işaret büyür: favicon.svg'de %75 ve imzadaki kalın nokta
 * (AsilPosImza, r 1.9; 16 pikselde ince nokta gri kalıyor); bit eşlemlerde noktalar piksele oturur (48 pikselde aralık
 * 4, 32 pikselde 3 piksel). 16 pikselde 9 nokta sığmaz: noktalar birbirine değer (r 2), "A" dolu çizgi olarak okunur
 */
const UYGULAMA = 36 / 58;
export const SVG_SIMGESI = { dosya: 'favicon.svg', oran: 36 / 48, r: 1.9 };
export const PNG_SIMGELERI = [
  { dosya: 'icons/icon-512.png', boy: 512, oran: UYGULAMA },
  { dosya: 'icons/icon-192.png', boy: 192, oran: UYGULAMA },
  { dosya: 'icons/apple-touch-icon.png', boy: 180, oran: UYGULAMA },
  { dosya: 'icons/icon-maskable-512.png', boy: 512, oran: 36 / 72 },
  { dosya: 'icons/icon-32.png', boy: 32, oran: 27 / 32 },
];
export const ICO_SIMGESI = {
  dosya: 'favicon.ico',
  girisler: [
    { boy: 16, oran: 27 / 32, r: 2 },
    { boy: 32, oran: 27 / 32 },
    { boy: 48, oran: 36 / 48 },
  ],
};

const sayi = (n) => String(Math.round(n * 1e4) / 1e4);

/**
 * Karo ve işaret tek SVG'de. Görünen alan işaretin birimleriyle yazılır (noktalar ASILPOS_ISARET'teki yerinde kalır),
 * karo işaretin çevresine `oran` kadar pay bırakır. `boy` verilirse o piksel boyunda çizilir (PNG için)
 */
export function karoSvg({ isaret, karo, oran, r = karo.r, kose = 0, boy = null }) {
  const pay = (karo.kare / oran - karo.kare) / 2;
  const kenar = karo.kare + 2 * pay;
  const noktalar = (cizgi) =>
    isaret
      .filter((n) => !!n[2] === cizgi)
      .map(([x, y]) => `<circle cx="${x}" cy="${y}" r="${r}"/>`)
      .join('');
  return [
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${sayi(-pay)} ${sayi(-pay)} ${sayi(kenar)} ${sayi(kenar)}"${boy ? ` width="${boy}" height="${boy}"` : ''}>`,
    `  <rect x="${sayi(-pay)}" y="${sayi(-pay)}" width="${sayi(kenar)}" height="${sayi(kenar)}"${kose ? ` rx="${sayi(kenar * kose)}"` : ''} fill="${karo.zemin}"/>`,
    `  <g fill="${karo.nokta}">${noktalar(false)}</g>`,
    `  <g fill="${karo.cizgi}">${noktalar(true)}</g>`,
    '</svg>',
    '',
  ].join('\n');
}

const PNG_IMZASI = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

function pngParcasi(tur, veri) {
  const b = Buffer.alloc(12 + veri.length);
  b.writeUInt32BE(veri.length, 0);
  b.write(tur, 4, 'latin1');
  veri.copy(b, 8);
  b.writeUInt32BE(crc32(b.subarray(4, 8 + veri.length)), 8 + veri.length);
  return b;
}

/** RGBA piksellerden opak PNG (8 bit RGB, süzgeçsiz satırlar): kasanın simgeleri gibi saydamlık kanalı yok */
export function pngYaz(boy, rgba) {
  const satir = boy * 3 + 1;
  const ham = Buffer.alloc(satir * boy);
  for (let y = 0; y < boy; y++) {
    for (let x = 0; x < boy; x++) {
      const p = (y * boy + x) * 4;
      if (rgba[p + 3] !== 255) throw new Error(`Simge opak değil: ${x},${y} pikselinde saydamlık var`);
      rgba.copy(ham, y * satir + 1 + x * 3, p, p + 3);
    }
  }
  const baslik = Buffer.alloc(13);
  baslik.writeUInt32BE(boy, 0);
  baslik.writeUInt32BE(boy, 4);
  baslik[8] = 8;
  baslik[9] = 2;
  return Buffer.concat([PNG_IMZASI, pngParcasi('IHDR', baslik), pngParcasi('IDAT', deflateSync(ham, { level: 9 })), pngParcasi('IEND', Buffer.alloc(0))]);
}

/** PNG girişli ICO (kasanın favicon.ico'su gibi: tür 1, giriş başına 1 düzlem ve 32 bit) */
export function icoYaz(girisler) {
  const bas = Buffer.alloc(6 + 16 * girisler.length);
  bas.writeUInt16LE(1, 2);
  bas.writeUInt16LE(girisler.length, 4);
  let konum = bas.length;
  girisler.forEach(({ boy, png }, i) => {
    const o = 6 + i * 16;
    bas[o] = boy;
    bas[o + 1] = boy;
    bas.writeUInt16LE(1, o + 4);
    bas.writeUInt16LE(32, o + 6);
    bas.writeUInt32LE(png.length, o + 8);
    bas.writeUInt32LE(konum, o + 12);
    konum += png.length;
  });
  return Buffer.concat([bas, ...girisler.map((g) => g.png)]);
}

async function tarayici() {
  const { chromium } = await import('playwright-core');
  const yol = process.env.ASILPOS_E2E_CHROME || (existsSync('/opt/pw-browsers/chromium') ? '/opt/pw-browsers/chromium' : undefined);
  return chromium.launch({ headless: true, ...(yol ? { executablePath: yol } : { channel: 'chrome' }) });
}

/** SVG'yi tuvale çizip piksellerini okur (ekran ölçeğinden bağımsız, tam `boy` piksel) */
async function pikseller(page, svg, boy) {
  const b64 = await page.evaluate(
    async ({ svg, boy }) => {
      const img = new Image();
      img.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
      await img.decode();
      const tuval = document.createElement('canvas');
      tuval.width = tuval.height = boy;
      const cizim = tuval.getContext('2d');
      cizim.drawImage(img, 0, 0, boy, boy);
      const veri = cizim.getImageData(0, 0, boy, boy).data;
      let metin = '';
      for (let i = 0; i < veri.length; i += 0x8000) metin += String.fromCharCode(...veri.subarray(i, i + 0x8000));
      return btoa(metin);
    },
    { svg, boy },
  );
  return Buffer.from(b64, 'base64');
}

/** Bütün dosyaları üretir; `cikti` verilmezse public-uzaktan/ (deneme için başka klasöre de yazılabilir) */
export async function uret({ isaret, karo, cikti = OUT }) {
  const yaz = (dosya, veri) => {
    mkdirSync(dirname(join(cikti, dosya)), { recursive: true });
    writeFileSync(join(cikti, dosya), veri);
    console.log(`✓ ${dosya} · ${veri.length} bayt`);
  };
  yaz(SVG_SIMGESI.dosya, karoSvg({ isaret, karo, ...SVG_SIMGESI, kose: KOSE }));
  const browser = await tarayici();
  try {
    const page = await browser.newPage();
    const png = async ({ boy, oran, r }) => pngYaz(boy, await pikseller(page, karoSvg({ isaret, karo, oran, r, boy }), boy));
    for (const s of PNG_SIMGELERI) yaz(s.dosya, await png(s));
    const girisler = [];
    for (const g of ICO_SIMGESI.girisler) girisler.push({ boy: g.boy, png: await png(g) });
    yaz(ICO_SIMGESI.dosya, icoYaz(girisler));
  } finally {
    await browser.close();
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const { tsImport } = await import('tsx/esm/api');
  const { ASILPOS_ISARET, ASILPOS_KARO } = await tsImport(join(ROOT, 'src/lib/imza.ts'), import.meta.url);
  await uret({ isaret: ASILPOS_ISARET, karo: ASILPOS_KARO });
}
