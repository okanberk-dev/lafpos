import type { CustomerDisplayTheme } from './types';

/**
 * İşletmenin yüklediği logo (sahibin isteği, 29 Kasım 2026: "İşletmeye özel logo alanı"). Yönetim › Müşteri ekranı'ndan
 * yüklenir, önizlenir, değişir ve kaldırılır. Her kasada tek kural: yüklenen logo, yoksa bugünkü çizim (siteye bağlı
 * kafede L'Af, öbürlerinde AsilPOS'un işareti ya da işletmenin adı). Göründüğü yerler: müşteri ekranı (karşılama,
 * sipariş, teşekkür), çağrı ekranı ve fotoğrafsız ürün kartının yer tutucusu (`src/components/IsletmeLogosu.tsx`). Fişe,
 * etikete, açılış ekranına, uygulama simgesine ve kasa bilgisayarının duvar kâğıdına girmez.
 *
 * Tarayıcıda hazırlanır (saydam kenar kırpılır, uzun kenar ≤ 1000 px; saydamlık PNG'de kalır, konum gibi EXIF bilgisi
 * düşer), kasa sunucusunda saklanır (`sync_state`, server/lib/isletme-logosu.ts) ve ekran görsellerinin ucundan
 * kimliğiyle okunur (`musteriGorselYolu`). SVG alınmaz: içinde kod taşıyabilir.
 */

/** Sunucunun kabul ettiği en büyük logo (bayt, çözülmüş) */
export const ISLETME_LOGOSU_MAX_BAYT = 600_000;
/** Tarayıcıdaki küçültme: uzun kenar; dosya sığmazsa saydamsızda JPEG, saydamda bir sonraki kenar */
export const ISLETME_LOGOSU_KUCULT = { kenarlar: [1000, 700, 500, 350], kalite: 0.9, enCokBayt: 400_000 } as const;
/** Kırpılmış logonun en az ölçüsü: bundan küçüğü ekranda bulanık ve okunmaz durur */
export const ISLETME_LOGOSU_UZUN_KENAR_MIN = 128;
export const ISLETME_LOGOSU_KISA_KENAR_MIN = 24;

export const ISLETME_LOGOSU_METIN = {
  tur: 'Logo JPEG, PNG ya da WebP olmalı; SVG yüklenemez',
  bozuk: 'Logo açılamadı; başka bir dosya deneyin',
  kucuk: `Logo çok küçük: uzun kenarı en az ${ISLETME_LOGOSU_UZUN_KENAR_MIN}, kısa kenarı en az ${ISLETME_LOGOSU_KISA_KENAR_MIN} piksel olmalı`,
  buyuk: 'Logo çok büyük; daha küçük bir dosya deneyin',
  bos: 'Logonun tamamı saydam; başka bir dosya deneyin',
} as const;

/* ---------- Okunurluk ---------- */

/**
 * Logonun piksellerinin özeti (tarayıcı küçük bir kopyasından çıkarır). `dolu`: görünen piksellerin payı (saydamsız
 * fotoğrafta 1); `tonlar`: görünen piksellerin koyudan açığa dağılımı, toplamı 1; `parcalar`: saydam boşlukla ayrılan
 * parçalar (amblem, adın harfleri; aynı tondakiler birlikte) en koyu ve en açık tonu ve payıyla. Ton ölçeği karşıtlığın
 * kendisidir: iki ton arasındaki fark, WCAG karşıtlık oranının logaritmasıdır
 */
export interface LogoOzeti {
  dolu: number;
  tonlar: readonly number[];
  parcalar: readonly (readonly [koyu: number, acik: number, pay: number])[];
}

const TON_SAYISI = 24;
const kanal = (v: number) => (v / 255 <= 0.04045 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4);
/** Rengin ton ölçeğindeki yeri, 0 (siyah) ile 1 (beyaz) arası */
const ton = (r: number, g: number, b: number) => Math.log((0.2126 * kanal(r) + 0.7152 * kanal(g) + 0.0722 * kanal(b) + 0.05) / 0.05) / Math.log(21);
const hexTonu = (hex: string) => ton(Number.parseInt(hex.slice(1, 3), 16), Number.parseInt(hex.slice(3, 5), 16), Number.parseInt(hex.slice(5, 7), 16));

/** Kenar komşuluğuyla birbirine bağlı görünen pikseller bir parçadır (yarı saydam kenar parçaları birleştirmez) */
function parcalariBul(data: Uint8ClampedArray, en: number): LogoOzeti['parcalar'] {
  const n = data.length / 4;
  const gorunen = (i: number) => data[i * 4 + 3]! >= 90;
  const bakildi = new Uint8Array(n);
  const adet = new Map<string, number>();
  let toplam = 0;
  for (let ilk = 0; ilk < n; ilk++) {
    if (bakildi[ilk] || !gorunen(ilk)) continue;
    bakildi[ilk] = 1;
    const parca = [ilk];
    for (let k = 0; k < parca.length; k++) {
      const p = parca[k]!;
      for (const q of [p % en ? p - 1 : -1, (p + 1) % en ? p + 1 : -1, p - en, p + en]) {
        if (q < 0 || q >= n || bakildi[q] || !gorunen(q)) continue;
        bakildi[q] = 1;
        parca.push(q);
      }
    }
    // Uçlardaki yirmide bir sayılmaz: küçültmenin karıştırdığı kenar pikseli parçanın tonu değildir
    const t = parca.map((p) => ton(data[p * 4]!, data[p * 4 + 1]!, data[p * 4 + 2]!)).sort((a, b) => a - b);
    const uclar = `${t[Math.floor(t.length * 0.05)]!.toFixed(2)} ${t[Math.floor(t.length * 0.95)]!.toFixed(2)}`;
    adet.set(uclar, (adet.get(uclar) ?? 0) + parca.length);
    toplam += parca.length;
  }
  return [...adet].map(([uclar, pay]) => [Number(uclar.split(' ')[0]), Number(uclar.split(' ')[1]), pay / toplam] as const);
}

/** RGBA piksellerin özeti (`en`: görselin eni); yarı saydam kenarlar saydamlıkları kadar sayılır */
export function pikselOzeti(data: Uint8ClampedArray, en: number): LogoOzeti {
  const tonlar = Array.from({ length: TON_SAYISI }, () => 0);
  let toplam = 0;
  for (let i = 0; i < data.length; i += 4) {
    const a = data[i + 3]! / 255;
    if (a < 0.1) continue;
    toplam += a;
    tonlar[Math.min(TON_SAYISI - 1, Math.floor(ton(data[i]!, data[i + 1]!, data[i + 2]!) * TON_SAYISI))]! += a;
  }
  return { dolu: data.length ? toplam / (data.length / 4) : 0, tonlar: toplam ? tonlar.map((v) => v / toplam) : tonlar, parcalar: parcalariBul(data, en) };
}

/** Logonun oturduğu zeminler: müşteri ekranının temaları (PALETTE `--d-bg`; ev yeşilinde kafenin degradesinin ortası da) */
export const LOGO_ZEMINLERI: Record<CustomerDisplayTheme, readonly string[]> = {
  gece: ['#050607'],
  porselen: ['#fafaf7'],
  yesil: ['#0c3b2d', '#155240'],
};
/** Logonun altına konan taban: okunmadığı zeminde beyaz ya da mürekkep kart (CSS'teki renkler: `.logo-yeri[data-taban]`) */
export const LOGO_TABANLARI = { acik: '#ffffff', koyu: '#0d1012' } as const;
export type LogoTabani = keyof typeof LOGO_TABANLARI;

/** Karşıtlık oranının ton ölçeğindeki karşılığı */
const oranTonu = (oran: number) => Math.log(oran) / Math.log(21);
/** Karşıtlığı bunun altında kalan renk o zeminde okunmaz sayılır */
const KARSITLIK_MIN = 2.2;
/** Taban logoyu en az bu kadar kat okunur yapmalı */
const TABAN_KAZANCI = 1.3;
/** Görünen piksellerin bundan azı (leke, küçücük im) kararı değiştirmez; büyük amblemin altındaki küçük, ince ad bundan çoktur */
const PARCA_PAYI = 0.005;

const okunmayan = (o: LogoOzeti, hex: string) => {
  const zemin = hexTonu(hex);
  return o.tonlar.reduce((n, pay, i) => (Math.abs((i + 0.5) / TON_SAYISI - zemin) < oranTonu(KARSITLIK_MIN) ? n + pay : n), 0);
};
/** Bu zeminde en zor görülen parçanın zeminden uzaklığı (ton). İki tonlu parçayı (yazılı rozet) zeminden uzak tonu gösterir */
const enZayifParca = (o: LogoOzeti, hex: string) => {
  const zemin = hexTonu(hex);
  let birikim = 0;
  const uzakliklar = o.parcalar.map(([koyu, acik, pay]) => [Math.max(Math.abs(koyu - zemin), Math.abs(acik - zemin)), pay] as const).sort((a, b) => a[0] - b[0]);
  return uzakliklar.find(([, pay]) => (birikim += pay) >= PARCA_PAYI)?.[0] ?? 1;
};

/**
 * Logo bu zeminde olduğu gibi mi durur (null), yoksa altına açık ya da koyu taban mı gerekir: koyu logo gecede, beyaz
 * logo açık temada kaybolmasın. Önce parçalar: renkli amblemin altındaki koyu ad pikselce küçüktür ama logonun
 * söylediğidir; okunmayan bir parça varsa en zayıf parçayı en iyi gösteren zemin seçilir (sarı amblem ve siyah ad açık
 * temada tabansız kalır: mürekkep taban adı yutardı). Parçaları görünen logoda bitişik renklere bakılır (yarısı koyu
 * yazı). Kendi zemini olan görsele (saydamsız fotoğraf, dolu yuvarlak rozet) taban eklenmez; taban logoyu daha okunur
 * yapmıyorsa da eklenmez (yarısı siyah yarısı beyaz yazı)
 */
export function logoTabani(o: LogoOzeti, zeminler: readonly string[]): LogoTabani | null {
  if (o.dolu > 0.98) return null;
  const zayif = Math.min(...zeminler.map((z) => enZayifParca(o, z)));
  if (zayif < oranTonu(KARSITLIK_MIN)) {
    const [acik, koyu] = [enZayifParca(o, LOGO_TABANLARI.acik), enZayifParca(o, LOGO_TABANLARI.koyu)];
    return Math.max(acik, koyu) - zayif < oranTonu(TABAN_KAZANCI) ? null : acik >= koyu ? 'acik' : 'koyu';
  }
  const ciplak = Math.max(...zeminler.map((z) => okunmayan(o, z)));
  if (ciplak <= 0.12 || (o.dolu >= 0.7 && ciplak < 0.9)) return null;
  const [acik, koyu] = [okunmayan(o, LOGO_TABANLARI.acik), okunmayan(o, LOGO_TABANLARI.koyu)];
  return ciplak - Math.min(acik, koyu) < 0.08 ? null : acik <= koyu ? 'acik' : 'koyu';
}

/* ---------- Ölçü ---------- */

/** RGBA görselin saydam olmayan alanı; hepsi saydamsa null */
export function doluAlan(data: Uint8ClampedArray, en: number, boy: number): { x: number; y: number; en: number; boy: number } | null {
  let [sol, ust, sag, alt] = [en, boy, -1, -1];
  for (let y = 0; y < boy; y++)
    for (let x = 0; x < en; x++) {
      if (data[(y * en + x) * 4 + 3]! < 16) continue;
      sol = Math.min(sol, x);
      sag = Math.max(sag, x);
      ust = Math.min(ust, y);
      alt = Math.max(alt, y);
    }
  return sag < 0 ? null : { x: sol, y: ust, en: sag - sol + 1, boy: alt - ust + 1 };
}

/**
 * Sipariş ve teşekkürün başlık satırında (36-40 px) logo okunur mu (`oran`: en / boy). Çok dik logo orada ince bir çizgi,
 * çok uzunu birkaç piksellik bir şerit kalırdı: satırda işletmenin adı yazar, karşılamada yine logo
 */
export const satiraSigar = (oran: number): boolean => oran >= 0.5 && oran <= 12;

/** Satıra sığan ama kareye yakın logo: içindeki ad 36-40 px boyda okunmaz, işletmenin adı logonun yanında da yazar */
export const satirdaAdla = (oran: number): boolean => oran < 2;
