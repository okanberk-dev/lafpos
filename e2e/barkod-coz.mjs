/**
 * Test yardımcısı: basılan fiş görüntüsünden Code 128 çözücü (KS21; uygulamaya girmez, dış paket yok). Okuyucunun yaptığını
 * kâğıdın bitmap'inde yapar: her nokta satırında siyah-beyaz koşuları (run) ölçer, START simgesini arar, her simgenin altı
 * koşusunu toplamına göre 11 modüle ölçekler ve standardın kenardan kenara ölçüsüyle (yan yana çubuk + boşluk toplamları,
 * t1–t4; yazıcının siyahı taşırması bunlarda birbirini götürür, Code 128'de bu dörtlü her simgede farklı) en yakın desene
 * eşler; modül genişliği tam sayı nokta olmasa da okur. Sağlama simgesini ve STOP'u denetler.
 *
 * Girdiler: doğrudan basmanın 1 bitlik görüntüsü (`/api/kasa/fis` gövdesi: genişlik 576, satır başına 72 bayt, en soldaki en
 * yüksek bit, 1 = siyah; src/lib/print.tsx `packBits`) ya da ekran görüntüsünün PNG'si (aynı eşikle siyaha çevrilir).
 * Tablo shared/barkod128.ts'tekinin kopyası değil, ondan okunmaz: kodlayıcının tablosundaki bir hata burada yakalanır.
 * Kullananlar: tests/barkod128.test.ts, tests/fis-kodu.test.ts, e2e/fis.mjs, e2e/perakende.mjs (`iadeKoduAkisi`).
 */
import { inflateSync } from 'node:zlib';

/** Code 128 desenleri (ISO/IEC 15417 tablosu; değer → çubukla başlayan altı genişlik). STOP'un ilk altısı ayrı */
const DESENLER = (
  '212222 222122 222221 121223 121322 131222 122213 122312 132212 221213 221312 231212 112232 122132 122231 113222 123122 ' +
  '123221 223211 221132 221231 213212 223112 312131 311222 321122 321221 312212 322112 322211 212123 212321 232121 111323 ' +
  '131123 131321 112313 132113 132311 211313 231113 231311 112133 112331 132131 113123 113321 133121 313121 211331 231131 ' +
  '213113 213311 213131 311123 311321 331121 312113 312311 332111 314111 221411 431111 111224 111422 121124 121421 141122 ' +
  '141221 112214 112412 122114 122411 142112 142211 241211 221114 413111 241112 134111 111242 121142 121241 114212 124112 ' +
  '124211 411212 421112 421211 212141 214121 412121 111143 111341 131141 114113 114311 411113 411311 113141 114131 311141 ' +
  '411131 211412 211214 211232 233111'
)
  .split(' ')
  .map((d) => [...d].map(Number));
const STOP = 106;
/** Bir simgenin kenardan kenara ölçülerinin en çok toplam sapması (modül): üstündeki eşleşme okunmamış sayılır */
const EN_COK_SAPMA = 2;

/** Altı koşuyu 11 modüle ölçekleyip kenardan kenara ölçüsü en yakın desen (eşitlikte öğe öğe en yakını); yoksa -1 */
function simge(kosular) {
  const top = kosular.reduce((a, b) => a + b, 0);
  if (!top) return -1;
  const p = kosular.map((k) => (k * 11) / top);
  let enIyi = -1;
  let enAz = Infinity;
  for (let v = 0; v < DESENLER.length; v++) {
    const d = DESENLER[v];
    let kenar = 0;
    let oge = 0;
    for (let i = 0; i < 4; i++) kenar += Math.abs(p[i] + p[i + 1] - d[i] - d[i + 1]);
    for (let i = 0; i < 6; i++) oge += Math.abs(p[i] - d[i]);
    const puan = kenar + oge / 100;
    if (puan < enAz) {
      enAz = puan;
      enIyi = v;
    }
  }
  return enAz <= EN_COK_SAPMA ? enIyi : -1;
}

/** Simge değerlerinden metin (A kümesi ve FNC yok: fiş kodu C, öteki B) */
function metne(degerler) {
  let kume = degerler[0] === 105 ? 'C' : degerler[0] === 104 ? 'B' : null;
  if (!kume) return null;
  let s = '';
  for (const v of degerler.slice(1)) {
    if (kume === 'C') {
      if (v < 100) s += String(v).padStart(2, '0');
      else if (v === 100) kume = 'B';
      else return null;
    } else if (v < 95) s += String.fromCharCode(v + 32);
    else if (v === 99) kume = 'C';
    else return null;
  }
  return s;
}

/**
 * Tek nokta satırını çözer (`siyah`: 0/1 dizisi). START (B ya da C) her siyah koşuda denenir; simgeler STOP'a dek okunur,
 * sağlama (START + Σ konum × değer, mod 103) tutmalı. Okunamazsa null
 */
export function satirCoz(siyah) {
  const kosular = [];
  const renk = [];
  for (let x = 0; x < siyah.length; x++) {
    const r = siyah[x] ? 1 : 0;
    if (renk.length && renk.at(-1) === r) kosular[kosular.length - 1]++;
    else {
      renk.push(r);
      kosular.push(1);
    }
  }
  for (let b = 0; b + 6 <= kosular.length; b++) {
    if (renk[b] !== 1) continue;
    const bas = simge(kosular.slice(b, b + 6));
    if (bas !== 104 && bas !== 105) continue;
    const degerler = [bas];
    let i = b + 6;
    let bitti = false;
    while (i + 6 <= kosular.length) {
      const v = simge(kosular.slice(i, i + 6));
      if (v < 0) break;
      i += 6;
      if (v === STOP) {
        bitti = i < kosular.length && renk[i] === 1;
        break;
      }
      degerler.push(v);
    }
    if (!bitti || degerler.length < 3) continue;
    const saglama = degerler.pop();
    let t = degerler[0];
    for (let k = 1; k < degerler.length; k++) t += k * degerler[k];
    if (t % 103 !== saglama) continue;
    const s = metne(degerler);
    if (s != null) return s;
  }
  return null;
}

/**
 * Bitmap'in bütün satırlarını çözer: en sık okunan metin, kaç satırda okunduğu ve satırlarda başka metin okunup okunmadığı
 * (`farkli`: yanlış okuma; olmamalı). `nokta(x, y)` siyahsa true
 */
export function bitmaptenCoz(width, height, nokta) {
  const sayac = new Map();
  for (let y = 0; y < height; y++) {
    const satir = new Uint8Array(width);
    for (let x = 0; x < width; x++) satir[x] = nokta(x, y) ? 1 : 0;
    const s = satirCoz(satir);
    if (s != null) sayac.set(s, (sayac.get(s) ?? 0) + 1);
  }
  const sirali = [...sayac.entries()].sort((a, b) => b[1] - a[1]);
  return { kod: sirali[0]?.[0] ?? null, satir: sirali[0]?.[1] ?? 0, farkli: sirali.slice(1).map(([k]) => k) };
}

/** Doğrudan basmanın 1 bitlik görüntüsünden (`/api/kasa/fis` gövdesi: `{ width, height, data }`, data base64) */
export function fisGorselindenCoz({ width, height, data }) {
  const bits = Buffer.from(data, 'base64');
  const satirBayt = width / 8;
  if (bits.length !== satirBayt * height) throw new Error(`görüntünün boyu tutmuyor: ${bits.length} bayt, ${width}×${height}`);
  return bitmaptenCoz(width, height, (x, y) => (bits[y * satirBayt + (x >> 3)] & (0x80 >> (x & 7))) !== 0);
}

/** PNG (8 bit; gri, gri+alfa, RGB, RGBA; taramasız) → RGBA */
export function pngCoz(buf) {
  if (buf.readUInt32BE(0) !== 0x89504e47) throw new Error('PNG değil');
  let o = 8;
  let w = 0;
  let h = 0;
  let tur = 0;
  const idat = [];
  while (o < buf.length) {
    const n = buf.readUInt32BE(o);
    const ad = buf.toString('latin1', o + 4, o + 8);
    const veri = buf.subarray(o + 8, o + 8 + n);
    if (ad === 'IHDR') {
      w = veri.readUInt32BE(0);
      h = veri.readUInt32BE(4);
      if (veri[8] !== 8 || veri[12] !== 0) throw new Error('yalnız 8 bit, taramasız PNG');
      tur = veri[9];
    } else if (ad === 'IDAT') idat.push(veri);
    else if (ad === 'IEND') break;
    o += 12 + n;
  }
  const kanal = { 0: 1, 2: 3, 4: 2, 6: 4 }[tur];
  if (!kanal) throw new Error(`PNG renk türü ${tur} desteklenmiyor`);
  const ham = inflateSync(Buffer.concat(idat));
  const satir = w * kanal;
  const piksel = new Uint8Array(satir * h);
  for (let y = 0; y < h; y++) {
    const f = ham[y * (satir + 1)];
    const kaynak = ham.subarray(y * (satir + 1) + 1, (y + 1) * (satir + 1));
    const hedef = piksel.subarray(y * satir, (y + 1) * satir);
    const ust = y ? piksel.subarray((y - 1) * satir, y * satir) : new Uint8Array(satir);
    for (let i = 0; i < satir; i++) {
      const a = i >= kanal ? hedef[i - kanal] : 0;
      const b = ust[i];
      const c = i >= kanal ? ust[i - kanal] : 0;
      let p;
      if (f === 0) p = 0;
      else if (f === 1) p = a;
      else if (f === 2) p = b;
      else if (f === 3) p = (a + b) >> 1;
      else {
        const t = a + b - c;
        const pa = Math.abs(t - a);
        const pb = Math.abs(t - b);
        const pc = Math.abs(t - c);
        p = pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
      }
      hedef[i] = (kaynak[i] + p) & 0xff;
    }
  }
  const rgba = new Uint8Array(w * h * 4);
  for (let i = 0; i < w * h; i++) {
    const s = i * kanal;
    const [r, g, b] = kanal >= 3 ? [piksel[s], piksel[s + 1], piksel[s + 2]] : [piksel[s], piksel[s], piksel[s]];
    rgba.set([r, g, b, kanal === 4 ? piksel[s + 3] : kanal === 2 ? piksel[s + 1] : 255], i * 4);
  }
  return { width: w, height: h, rgba };
}

/** PNG'den: print.tsx `packBits`'in eşiği ve parlaklık formülüyle siyaha çevrilip çözülür */
export function pngdenCoz(buf, esik = 160) {
  const { width, height, rgba } = pngCoz(buf);
  return bitmaptenCoz(width, height, (x, y) => {
    const i = (y * width + x) * 4;
    const a = rgba[i + 3] / 255;
    return (0.299 * rgba[i] + 0.587 * rgba[i + 1] + 0.114 * rgba[i + 2]) * a + 255 * (1 - a) < esik;
  });
}
