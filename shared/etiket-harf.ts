import { YAZI_KALIN, YAZI_KARESI, YAZI_NORMAL } from './etiket-yazi';
import type { Raster } from './raster';

/**
 * Etiket yazısının ölçümü ve çizimi: gömülü Inter ana hatlarından (shared/etiket-yazi.ts) 1 bitlik noktalara. Tarayıcının ya da
 * yazıcının yazı motoru kullanılmaz; yalnız dört işlem yapıldığından aynı metin her bilgisayarda aynı noktaları verir. Harfler
 * tam noktadan başlar: aynı harf etiketin her yerinde aynı görünür. Saf: DOM'a ve Node'a bağlı değil
 */

interface Harf {
  /** Genişlik (em) */
  en: number;
  /** Kapalı çokgenler (em; y yukarı, taban çizgisi 0): x0, y0, x1, y1 … */
  cokgenler: Float64Array[];
  /** Mürekkebin sınırı (em); boşlukta null */
  sinir: { sol: number; sag: number; alt: number; ust: number } | null;
}

/** Eğri parçası bu kadar doğruya bölünür: en büyük fiyat yazısında sapma noktanın onda birinin altında kalır */
const EGRI_PARCASI = 6;

/** Kapalı TrueType eğrisini çokgene açar; yan yana iki denetim noktasının ortası eğrinin üstündedir */
function cokgen(egri: string): Float64Array {
  const noktalar: { x: number; y: number; ust: boolean }[] = [];
  const s = egri.split(' ');
  let [x, y] = [0, 0];
  for (let i = 0; i < s.length; i += 2) {
    const ust = !s[i]!.startsWith('q');
    x += Number(ust ? s[i] : s[i]!.slice(1));
    y += Number(s[i + 1]);
    noktalar.push({ x: x / YAZI_KARESI, y: y / YAZI_KARESI, ust });
  }
  const orta = (a: { x: number; y: number }, b: { x: number; y: number }) => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, ust: true });
  const n = noktalar.length;
  const ilk = noktalar.findIndex((p) => p.ust);
  // Üstünde nokta olmayan eğri (yalnız denetim noktaları) ilk iki denetim noktasının ortasından başlar
  const bas = ilk >= 0 ? noktalar[ilk]! : orta(noktalar[n - 1]!, noktalar[0]!);
  const sira = Array.from({ length: n }, (_, i) => noktalar[((ilk >= 0 ? ilk + 1 : 0) + i) % n]!);
  if (ilk < 0) sira.push(bas);
  const out = [bas.x, bas.y];
  let [px, py] = [bas.x, bas.y];
  let q: { x: number; y: number } | null = null;
  const ekle = (son: { x: number; y: number }) => {
    if (q === null) out.push(son.x, son.y);
    else
      for (let k = 1; k <= EGRI_PARCASI; k++) {
        const t = k / EGRI_PARCASI;
        const u = 1 - t;
        out.push(u * u * px + 2 * u * t * q.x + t * t * son.x, u * u * py + 2 * u * t * q.y + t * t * son.y);
      }
    [px, py] = [son.x, son.y];
  };
  for (const p of sira) {
    if (p.ust) {
      ekle(p);
      q = null;
    } else {
      if (q !== null) ekle(orta(q, p));
      q = p;
    }
  }
  if (q !== null) ekle(bas);
  return Float64Array.from(out);
}

/** Üretilen satırı çözer: "<kod> <genişlik> <eğriler>" */
function harfCoz(satir: string): Harf {
  const a = satir.indexOf(' ');
  const b = satir.indexOf(' ', a + 1);
  const cokgenler = b < 0 ? [] : satir.slice(b + 1).split(';').map(cokgen);
  let sinir: Harf['sinir'] = null;
  for (const c of cokgenler)
    for (let i = 0; i < c.length; i += 2) {
      const [x, y] = [c[i]!, c[i + 1]!];
      if (sinir === null) sinir = { sol: x, sag: x, alt: y, ust: y };
      else sinir = { sol: Math.min(sinir.sol, x), sag: Math.max(sinir.sag, x), alt: Math.min(sinir.alt, y), ust: Math.max(sinir.ust, y) };
    }
  return { en: Number(satir.slice(a + 1, b < 0 ? undefined : b)) / YAZI_KARESI, cokgenler, sinir };
}

/** Ağırlığın satırları karakterine göre; harf ilk kullanıldığında çözülür */
function tablo(satirlar: readonly string[]): (ch: string) => Harf {
  let ham: Map<string, string> | null = null;
  const cozulen = new Map<string, Harf>();
  return (ch) => {
    let h = cozulen.get(ch);
    if (h) return h;
    ham ??= new Map(satirlar.map((s) => [String.fromCodePoint(Number.parseInt(s, 16)), s]));
    h = harfCoz(ham.get(ch) ?? ham.get('?')!);
    cozulen.set(ch, h);
    return h;
  };
}

const HARF = { normal: tablo(YAZI_NORMAL), kalin: tablo(YAZI_KALIN) };
const harf = (ch: string, kalin: boolean) => (kalin ? HARF.kalin : HARF.normal)(ch);

/** Metnin ilerleme genişliği (nokta): harf genişliklerinin toplamı, yukarı yuvarlanmış */
export function yaziEni(metin: string, kalin: boolean, boy: number): number {
  let toplam = 0;
  for (const ch of metin) toplam += harf(ch, kalin).en;
  return Math.max(0, Math.ceil(toplam * boy - 1e-9));
}

/** Metnin taban çizgisinin üstünde ve altında kapladığı en çok tam nokta (mürekkep; harfin yarım noktası da sayılır) */
export function yaziBoyu(metin: string, kalin: boolean, boy: number): { ust: number; alt: number } {
  let [ust, alt] = [0, 0];
  for (const ch of metin) {
    const s = harf(ch, kalin).sinir;
    if (s) [ust, alt] = [Math.max(ust, s.ust), Math.min(alt, s.alt)];
  }
  return { ust: Math.max(0, Math.ceil(ust * boy - 1e-9)), alt: Math.max(0, Math.ceil(-alt * boy - 1e-9)) };
}

/** Bir nokta satırında üst üste taranan çizgi sayısı */
const TARAMA = 5;

/** Bir harfin noktaları: kaplanan alan yarıyı geçerse siyah. `yaz` harfin noktasını hedefe işler (x sağa, y aşağı, taban 0) */
function harfCiz(h: Harf, boy: number, yaz: (x: number, y: number) => void): void {
  if (!h.sinir) return;
  const [solN, sagN] = [Math.floor(h.sinir.sol * boy), Math.ceil(h.sinir.sag * boy)];
  const [ustN, altN] = [Math.floor(-h.sinir.ust * boy), Math.ceil(-h.sinir.alt * boy)];
  const alan = new Float64Array(sagN - solN + 1);
  for (let satir = ustN; satir < altN; satir++) {
    alan.fill(0);
    for (let k = 0; k < TARAMA; k++) {
      const y = -(satir + (k + 0.5) / TARAMA) / boy;
      const kesim: { x: number; yon: number }[] = [];
      for (const c of h.cokgenler)
        for (let i = 0; i < c.length; i += 2) {
          const j = (i + 2) % c.length;
          const [y1, y2] = [c[i + 1]!, c[j + 1]!];
          if (y1 <= y === y2 <= y) continue;
          kesim.push({ x: (c[i]! + ((y - y1) * (c[j]! - c[i]!)) / (y2 - y1)) * boy - solN, yon: y2 > y1 ? 1 : -1 });
        }
      kesim.sort((a, b) => a.x - b.x);
      // Sarım sayısı sıfır değilken içerideyiz (üst üste binen parçalar delik açmaz)
      let sarim = 0;
      for (let i = 0; i < kesim.length - 1; i++) {
        sarim += kesim[i]!.yon;
        if (sarim === 0) continue;
        const [a, b] = [kesim[i]!.x, kesim[i + 1]!.x];
        for (let n = Math.floor(a); n < b; n++) alan[n]! += Math.min(b, n + 1) - Math.max(a, n);
      }
    }
    for (let n = 0; n < alan.length; n++) if (alan[n]! >= TARAMA / 2) yaz(solN + n, satir);
  }
}

/** Metni görüntüye yazar: `x` ilk harfin solu, `y` taban çizgisi (taban çizgisinin altındaki ilk nokta satırı). `beyaz`: siyah zemine beyaz */
export function metinCiz(r: Raster, metin: string, x: number, y: number, boy: number, kalin: boolean, beyaz = false): void {
  let ilerleme = 0;
  for (const ch of metin) {
    const h = harf(ch, kalin);
    const x0 = x + Math.round(ilerleme * boy);
    harfCiz(h, boy, (dx, dy) => noktaYaz(r, x0 + dx, y + dy, !beyaz));
    ilerleme += h.en;
  }
}

/** Tek nokta; görüntünün dışı atlanır */
export function noktaYaz(r: Raster, x: number, y: number, siyah: boolean): void {
  if (x < 0 || y < 0 || x >= r.width || y >= r.height) return;
  const i = y * (r.width >> 3) + (x >> 3);
  const m = 0x80 >> (x & 7);
  if (siyah) r.bits[i]! |= m;
  else r.bits[i]! &= ~m;
}
