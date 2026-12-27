import { useEffect, useReducer, useState } from 'react';
import {
  doluAlan,
  ISLETME_LOGOSU_KISA_KENAR_MIN,
  ISLETME_LOGOSU_KUCULT,
  ISLETME_LOGOSU_MAX_BAYT,
  ISLETME_LOGOSU_METIN,
  ISLETME_LOGOSU_UZUN_KENAR_MIN,
  type LogoOzeti,
  pikselOzeti,
} from '@shared/isletme-logosu';
import { musteriGorselYolu } from '@shared/musteri-gorselleri';
import { base64Of } from './gunFotografi';
import { dosyayiAc, GorselHatasi } from './musteriGorselleri';

/**
 * İşletmenin yüklediği logo tarayıcıda (shared/isletme-logosu.ts): yüklemeden önce kırpma ve küçültme, ekranlarda
 * gösterim. Logo ekran görselleri gibi `fetch` ile alınır (tarayıcı demosunda `<img src="/api…">` sunucuya gitmezdi) ve
 * çizilmeden önce açılır: inmeyen ya da bozuk logo hiçbir ekranda kırık görsel olarak görünmez, bugünkü çizim kalır.
 */

/** Çizilmeye hazır logo: adresi, piksel ölçüsü ve zemine göre taban seçimi için özeti */
export interface YukluLogo extends LogoOzeti {
  id: string;
  url: string;
  en: number;
  boy: number;
}
/** `bekliyor`: logo var, daha inmedi (eski çizim bir an belirmesin); null: logo yok ya da açılamadı */
export type LogoDurumu = YukluLogo | 'bekliyor' | null;

/** Görselin bir alanı, istenen ölçüde tuvale */
function tuvaleCiz(img: HTMLImageElement, alan: { x: number; y: number; en: number; boy: number }, en: number, boy: number) {
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(en));
  canvas.height = Math.max(1, Math.round(boy));
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) throw new GorselHatasi(ISLETME_LOGOSU_METIN.buyuk);
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(img, alan.x, alan.y, alan.en, alan.boy, 0, 0, canvas.width, canvas.height);
  return { canvas, pikseller: () => ctx.getImageData(0, 0, canvas.width, canvas.height).data };
}
const butunu = (img: HTMLImageElement) => ({ x: 0, y: 0, en: img.naturalWidth, boy: img.naturalHeight });
/** Uzun kenarı en çok `kenar` olan ölçü (büyütmez) */
const sigdir = (en: number, boy: number, kenar: number) => Math.min(1, kenar / Math.max(en, boy));

const dosyaya = (canvas: HTMLCanvasElement, tur: 'image/png' | 'image/jpeg', kalite?: number) =>
  new Promise<Blob>((resolve, reject) => canvas.toBlob((b) => (b ? resolve(b) : reject(new GorselHatasi(ISLETME_LOGOSU_METIN.buyuk))), tur, kalite));

/**
 * Seçilen dosyayı kasaya gidecek logoya çevirir ve base64 döner; olmazsa anlaşılır hata. Çevresindeki saydam boşluk
 * kırpılır (logo ekranda kutusunu doldursun). Saydam logo PNG kalır; saydamsızda PNG büyükse ya da dosya zaten JPEG ise JPEG
 */
export function logoyuHazirla(file: File): Promise<string> {
  return dosyayiAc(file, ISLETME_LOGOSU_METIN, async (img) => {
    // Sınır küçük kopyada aranır (telefon fotoğrafı 12 milyon piksel), kırpma asıl görselden
    const k = sigdir(img.naturalWidth, img.naturalHeight, 500);
    const kucuk = tuvaleCiz(img, butunu(img), img.naturalWidth * k, img.naturalHeight * k);
    const pikseller = kucuk.pikseller();
    const dolu = doluAlan(pikseller, kucuk.canvas.width, kucuk.canvas.height);
    if (!dolu) throw new GorselHatasi(ISLETME_LOGOSU_METIN.bos);
    // Küçük kopyanın bir pikseli kadar pay: kenar yumuşatması kesilmesin
    const [kx, ky] = [img.naturalWidth / kucuk.canvas.width, img.naturalHeight / kucuk.canvas.height];
    const x = Math.max(0, Math.floor((dolu.x - 1) * kx));
    const y = Math.max(0, Math.floor((dolu.y - 1) * ky));
    const alan = { x, y, en: Math.min(img.naturalWidth, Math.ceil((dolu.x + dolu.en + 1) * kx)) - x, boy: Math.min(img.naturalHeight, Math.ceil((dolu.y + dolu.boy + 1) * ky)) - y };
    if (Math.max(alan.en, alan.boy) < ISLETME_LOGOSU_UZUN_KENAR_MIN || Math.min(alan.en, alan.boy) < ISLETME_LOGOSU_KISA_KENAR_MIN) throw new GorselHatasi(ISLETME_LOGOSU_METIN.kucuk);
    const saydam = pikselOzeti(pikseller, kucuk.canvas.width).dolu < 0.999;
    let blob: Blob | null = null;
    for (const kenar of ISLETME_LOGOSU_KUCULT.kenarlar) {
      const s = sigdir(alan.en, alan.boy, kenar);
      const { canvas } = tuvaleCiz(img, alan, alan.en * s, alan.boy * s);
      blob = saydam || file.type !== 'image/jpeg' ? await dosyaya(canvas, 'image/png') : null;
      if (!saydam && (!blob || blob.size > ISLETME_LOGOSU_KUCULT.enCokBayt)) blob = await dosyaya(canvas, 'image/jpeg', ISLETME_LOGOSU_KUCULT.kalite);
      if (blob && blob.size <= ISLETME_LOGOSU_KUCULT.enCokBayt) break;
    }
    if (!blob || blob.size > ISLETME_LOGOSU_MAX_BAYT) throw new GorselHatasi(ISLETME_LOGOSU_METIN.buyuk);
    return base64Of(new Uint8Array(await blob.arrayBuffer()));
  });
}

/* ---------- Gösterim ---------- */

/** İnmeyen logo bu kadar sonra yeniden istenir; bakan kalmayan logonun adresi de bu kadar sonra bırakılır */
const YENIDEN_MS = 30_000;

/**
 * Sayfadaki inmiş logolar. Aynı logoyu birçok yer çizer (yüz ürün kartı, üç önizleme): bir kez iner. Adres, bakan son yer
 * de gidince bırakılır; ekranda duran logonun adresi bırakılmaz. `sayac`: bakan varken yeniden isteme, yokken bırakma
 */
interface Kayit {
  durum: LogoDurumu;
  bakan: Set<() => void>;
  isteniyor: boolean;
  sayac?: ReturnType<typeof setTimeout>;
}
const depo = new Map<string, Kayit>();

async function indir(id: string): Promise<YukluLogo | null> {
  let url = '';
  try {
    const res = await fetch(`/api${musteriGorselYolu(id)}`, { signal: AbortSignal.timeout(10_000) });
    if (!res.ok) return null;
    url = URL.createObjectURL(await res.blob());
    const img = new Image();
    img.src = url;
    await img.decode();
    // Amblemle adın arasındaki dar boşluk ve ince harfler küçük kopyada da ayrı kalsın
    const k = sigdir(img.naturalWidth, img.naturalHeight, 192);
    const kucuk = tuvaleCiz(img, butunu(img), img.naturalWidth * k, img.naturalHeight * k);
    const ozet = pikselOzeti(kucuk.pikseller(), kucuk.canvas.width);
    return { id, url, en: img.naturalWidth, boy: img.naturalHeight, ...ozet };
  } catch {
    if (url) URL.revokeObjectURL(url);
    return null;
  }
}

function iste(id: string, k: Kayit) {
  if (k.isteniyor) return;
  k.isteniyor = true;
  void indir(id).then((logo) => {
    k.isteniyor = false;
    // Bu arada bırakıldıysa adres sızmasın
    if (depo.get(id) !== k) {
      if (logo) URL.revokeObjectURL(logo.url);
      return;
    }
    k.durum = logo;
    if (!logo && k.bakan.size) k.sayac = setTimeout(() => iste(id, k), YENIDEN_MS);
    k.bakan.forEach((f) => f());
  });
}

/** Logoya bakan bir yer: durum değişince haber verilir. Dönen: bakmayı bırakma */
function bak(id: string, degisti: () => void) {
  const k: Kayit = depo.get(id) ?? { durum: 'bekliyor', bakan: new Set(), isteniyor: false };
  depo.set(id, k);
  if (!k.bakan.size) {
    clearTimeout(k.sayac);
    if (!k.durum || k.durum === 'bekliyor') iste(id, k);
  }
  k.bakan.add(degisti);
  // Çizim ile bu etki arasında inmiş olabilir
  if (k.durum !== 'bekliyor') degisti();
  return () => {
    k.bakan.delete(degisti);
    if (k.bakan.size) return;
    clearTimeout(k.sayac);
    k.sayac = setTimeout(() => {
      depo.delete(id);
      if (k.durum && k.durum !== 'bekliyor') URL.revokeObjectURL(k.durum.url);
    }, YENIDEN_MS);
  };
}

/**
 * Yüklü logonun çizilecek hâli. Logo değişince yenisi inene dek eskisi görünür; kaldırılınca hemen gider; inmezse null
 * (bugünkü çizim) ve yarım dakikada bir yeniden denenir. Kimlik yoksa hiçbir istek gitmez
 */
export function useIsletmeLogosu(id: string | null | undefined): LogoDurumu {
  const [, yenile] = useReducer((n: number) => n + 1, 0);
  useEffect(() => (id ? bak(id, yenile) : undefined), [id]);
  const kayit = id ? depo.get(id) : undefined;
  const simdi: LogoDurumu = !id ? null : kayit ? kayit.durum : 'bekliyor';
  // Önceki çizimin logosu (React'in "önceki değeri saklama" kalıbı)
  const [son, setSon] = useState<YukluLogo | null>(null);
  const kalan = simdi === 'bekliyor' ? son : simdi;
  if (kalan !== son) setSon(kalan);
  const sonId = son?.id;
  useEffect(() => (sonId ? bak(sonId, () => {}) : undefined), [sonId]);
  return simdi === 'bekliyor' && son ? son : simdi;
}
