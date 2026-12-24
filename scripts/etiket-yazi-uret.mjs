/**
 * Etiketin yazı tipini üretir: Inter'in iki ağırlığının (400 ve 600) harf ana hatlarını TrueType dosyasından okuyup
 * shared/etiket-yazi.ts'e yazar. Etiket yazısı bu ana hatlardan çizilir (shared/etiket-harf.ts): kasa bilgisayarında,
 * tarayıcı önizlemesinde ve testte aynı noktalar çıkar, yazıcının kendi yazı tipine ihtiyaç kalmaz.
 *
 * Yalnız yazı tipi ya da karakter kümesi değişince elle koşulur (derlemede koşmaz, dış paket istemez):
 *
 *   node scripts/etiket-yazi-uret.mjs <Inter 400 .ttf> <Inter 600 .ttf>
 *
 * Kaynak: Inter 4.001'in sabit ağırlıklı TrueType dosyaları (npm `@expo-google-fonts/inter@0.4.1`: `Inter_400Regular.ttf`,
 * `Inter_600SemiBold.ttf`) ya da Asil yönetim panelinin PDF'lerinde kullandığı alt kümeleri. Karakter kümesi panelin etiket
 * PDF'ininkiyle aynıdır. Kullanılan dosyaların SHA-256 özetleri üretilen dosyanın başına yazılır.
 *
 * Yazı tipi SIL Open Font License 1.1 ile dağıtılır: shared/etiket-yazi.OFL.txt.
 */
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';

/** Etikete yazılabilen karakterler (shared/etiket-barkod.ts `YAZILIR` ile aynı küme; tests/etiket-cizim.test.ts denetler) */
const ARALIKLAR = [
  [0x20, 0x7e],
  [0xa0, 0xac],
  [0xae, 0x148],
  [0x14a, 0x17f],
  [0x2013, 0x2014],
  [0x2018, 0x201d],
  [0x2022, 0x2022],
  [0x2026, 0x2026],
  [0x203a, 0x203a],
  [0x20ba, 0x20ba],
  [0x2192, 0x2192],
  [0x2212, 0x2212],
];

/** TrueType dosyasının gereken tabloları: karakter → harf, genişlik, ana hat (düz ve birleşik harf) */
function yaziTipi(yol) {
  const b = readFileSync(yol);
  const tablolar = new Map();
  for (let i = 0; i < b.readUInt16BE(4); i++) {
    const o = 12 + i * 16;
    tablolar.set(b.toString('latin1', o, o + 4), b.readUInt32BE(o + 8));
  }
  const tablo = (ad) => {
    const o = tablolar.get(ad);
    if (o === undefined) throw new Error(`${yol}: ${ad} tablosu yok (TrueType ana hatlı .ttf verin)`);
    return o;
  };
  const head = tablo('head');
  const kare = b.readUInt16BE(head + 18);
  const uzunLoca = b.readInt16BE(head + 50) === 1;
  const olculu = b.readUInt16BE(tablo('hhea') + 34);
  const [hmtx, loca, glyf, cmap] = [tablo('hmtx'), tablo('loca'), tablo('glyf'), tablo('cmap')];

  // Karakter tablosu: biçim 4 (temel düzlem; kümenin tamamı orada)
  let alt = -1;
  for (let i = 0; i < b.readUInt16BE(cmap + 2); i++) {
    const o = cmap + b.readUInt32BE(cmap + 4 + i * 8 + 4);
    if (b.readUInt16BE(o) === 4) alt = o;
  }
  if (alt < 0) throw new Error(`${yol}: biçim 4 karakter tablosu yok`);
  const parca = b.readUInt16BE(alt + 6) / 2;
  const harfNo = (kod) => {
    for (let i = 0; i < parca; i++) {
      if (kod > b.readUInt16BE(alt + 14 + i * 2)) continue;
      const bas = b.readUInt16BE(alt + 16 + parca * 2 + i * 2);
      if (kod < bas) return 0;
      const fark = b.readUInt16BE(alt + 16 + parca * 4 + i * 2);
      const yer = alt + 16 + parca * 6 + i * 2;
      const kayma = b.readUInt16BE(yer);
      if (kayma === 0) return (kod + fark) & 0xffff;
      const g = b.readUInt16BE(yer + kayma + (kod - bas) * 2);
      return g === 0 ? 0 : (g + fark) & 0xffff;
    }
    return 0;
  };
  const genislik = (g) => b.readUInt16BE(hmtx + Math.min(g, olculu - 1) * 4);

  /** Harfin kapalı eğrileri: her nokta [x, y, eğrinin üstünde mi] */
  const egriler = (g) => {
    const yer = (i) => (uzunLoca ? b.readUInt32BE(loca + i * 4) : b.readUInt16BE(loca + i * 2) * 2);
    if (yer(g) === yer(g + 1)) return [];
    let o = glyf + yer(g);
    const n = b.readInt16BE(o);
    o += 10;
    if (n < 0) return birlesik(o);
    const sonlar = Array.from({ length: n }, (_, i) => b.readUInt16BE(o + i * 2));
    o += n * 2;
    o += 2 + b.readUInt16BE(o);
    const adet = sonlar[n - 1] + 1;
    const bayraklar = [];
    while (bayraklar.length < adet) {
      const f = b[o++];
      bayraklar.push(f);
      if (f & 8) for (let k = b[o++]; k > 0; k--) bayraklar.push(f);
    }
    const eksen = (kisa, ayni) => {
      let v = 0;
      return bayraklar.map((f) => {
        if (f & kisa) v += f & ayni ? b[o++] : -b[o++];
        else if (!(f & ayni)) {
          v += b.readInt16BE(o);
          o += 2;
        }
        return v;
      });
    };
    const xler = eksen(2, 16);
    const yler = eksen(4, 32);
    let bas = 0;
    return sonlar.map((son) => {
      const c = [];
      for (let i = bas; i <= son; i++) c.push([xler[i], yler[i], (bayraklar[i] & 1) === 1]);
      bas = son + 1;
      return c;
    });
  };
  const birlesik = (o) => {
    const out = [];
    for (let devam = true; devam; ) {
      const f = b.readUInt16BE(o);
      const g = b.readUInt16BE(o + 2);
      o += 4;
      if (!(f & 2)) throw new Error('Nokta eşlemeli birleşik harf desteklenmiyor');
      const [dx, dy] = f & 1 ? [b.readInt16BE(o), b.readInt16BE(o + 2)] : [b.readInt8(o), b.readInt8(o + 1)];
      o += f & 1 ? 4 : 2;
      let m = [1, 0, 0, 1];
      const oran = () => {
        const v = b.readInt16BE(o) / 16384;
        o += 2;
        return v;
      };
      if (f & 8) {
        const s = oran();
        m = [s, 0, 0, s];
      } else if (f & 0x40) m = [oran(), 0, 0, oran()];
      else if (f & 0x80) m = [oran(), oran(), oran(), oran()];
      for (const c of egriler(g)) out.push(c.map(([x, y, ust]) => [Math.round(m[0] * x + m[2] * y) + dx, Math.round(m[1] * x + m[3] * y) + dy, ust]));
      devam = (f & 0x20) !== 0;
    }
    return out;
  };

  return { kare, ozet: createHash('sha256').update(b).digest('hex'), harf: (kod) => ({ no: harfNo(kod), genislik, egriler }) };
}

/** Bir harfin satırı: "<kod, onaltılık> <genişlik> <eğri>;<eğri>…"; eğri: önceki noktadan fark çiftleri, eğri dışı nokta "q" ile */
function satir(tip, kod) {
  const h = tip.harf(kod);
  if (h.no === 0) throw new Error(`Yazı tipinde yok: U+${kod.toString(16)}`);
  const egri = (c) => {
    let [px, py] = [0, 0];
    return c
      .map(([x, y, ust]) => {
        const m = `${ust ? '' : 'q'}${x - px} ${y - py}`;
        [px, py] = [x, y];
        return m;
      })
      .join(' ');
  };
  return `${kod.toString(16)} ${h.genislik(h.no)} ${h.egriler(h.no).map(egri).join(';')}`.trimEnd();
}

const [normalYolu, kalinYolu] = process.argv.slice(2);
if (!normalYolu || !kalinYolu) {
  console.error('Kullanım: node scripts/etiket-yazi-uret.mjs <Inter 400 .ttf> <Inter 600 .ttf>');
  process.exit(1);
}
const normal = yaziTipi(normalYolu);
const kalin = yaziTipi(kalinYolu);
if (normal.kare !== kalin.kare) throw new Error('İki ağırlığın birim karesi farklı');
const kodlar = ARALIKLAR.flatMap(([ilk, son]) => Array.from({ length: son - ilk + 1 }, (_, i) => ilk + i));
const liste = (tip) => kodlar.map((k) => `  '${satir(tip, k)}',`).join('\n');

writeFileSync(
  new URL('../shared/etiket-yazi.ts', import.meta.url),
  `/*!
 * Inter yazı tipinin harf ana hatları (400 ve 600). Copyright 2020 The Inter Project Authors
 * (https://github.com/rsms/inter). SIL Open Font License 1.1; tam metni: shared/etiket-yazi.OFL.txt
 */
/**
 * ÜRETİLEN DOSYA, elle değiştirilmez: scripts/etiket-yazi-uret.mjs. Çözen ve çizen: shared/etiket-harf.ts
 *
 * Satır: karakterin kodu (onaltılık), genişliği, sonra ";" ile ayrılmış kapalı eğriler. Eğri: önceki noktadan fark çiftleri
 * (x sağa, y yukarı; taban çizgisi 0), "q" eğri dışı denetim noktasıdır (TrueType'ın ikinci derece eğrisi). Birim: karenin
 * \`YAZI_KARESI\`'nde biri
 *
 * Kaynak dosyaların SHA-256 özetleri:
 *   400: ${normal.ozet}
 *   600: ${kalin.ozet}
 */
export const YAZI_KARESI = ${normal.kare};

export const YAZI_NORMAL: readonly string[] = [
${liste(normal)}
];

export const YAZI_KALIN: readonly string[] = [
${liste(kalin)}
];
`,
);
console.log(`shared/etiket-yazi.ts: ${kodlar.length} karakter, iki ağırlık`);
