import { FOTO_KISA_KENAR_MIN, FOTO_KUCULT, FOTO_KUCULT_ADIMLARI, FOTO_MAX_BAYT, FOTO_METIN, fitWithin } from '@shared/gun-fotografi';
import { KullaniciHatasi } from './uyari-sinifi';

/**
 * Gün sonu fotoğrafının tarayıcıdaki hazırlığı (GF1; shared/gun-fotografi.ts): seçilen dosya çözülür, panelin kuralıyla
 * küçültülür (uzun kenar ≤ 2576 px, ~3,7 MP, JPEG 0,7; ~1,8 MB'ı aşarsa daha düşük kalite ve ölçü) ve base64 olur. Yeniden
 * kodlama konum gibi EXIF bilgilerini de atar. Görsel kasa sunucusuna gider; panele imzayla sunucu iletir
 */

export class FotoHazirlikHatasi extends KullaniciHatasi {}

const TURLER = new Set(['image/jpeg', 'image/png', 'image/webp']);

/** Dosya türü panelin kabul ettiği türlerden mi (türü boş gelen dosyada uzantıya bakılır) */
export function fotoDosyasiMi(file: Pick<File, 'type' | 'name'>): boolean {
  if (file.type) return TURLER.has(file.type);
  return /\.(jpe?g|png|webp)$/i.test(file.name);
}

async function cozumle(url: string): Promise<HTMLImageElement> {
  const img = new Image();
  img.decoding = 'async';
  img.src = url;
  await img.decode();
  return img;
}

function jpeg(img: HTMLImageElement, width: number, height: number, quality: number): Promise<Blob> {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) return Promise.reject(new FotoHazirlikHatasi(FOTO_METIN.buyuk));
  // Saydam PNG'nin zemini beyaz (JPEG'de siyah olurdu)
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, width, height);
  ctx.drawImage(img, 0, 0, width, height);
  return new Promise((resolve, reject) => canvas.toBlob((b) => (b ? resolve(b) : reject(new FotoHazirlikHatasi(FOTO_METIN.buyuk))), 'image/jpeg', quality));
}

/** Baytlar → base64 (öneksiz); büyük dizide yığın taşmasın diye parça parça */
export function base64Of(bytes: Uint8Array): string {
  let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(bin);
}

export interface HazirFoto {
  /** Önizleme adresi (işi bitince `URL.revokeObjectURL`) */
  url: string;
  /** Görselin base64'ü (öneksiz, JPEG) */
  gorsel: string;
  width: number;
  height: number;
  bytes: number;
}

/** Dosyayı panele gidecek JPEG'e çevirir; açılamayan, çok küçük ya da sığmayan fotoğrafta anlaşılır hata */
export async function fotoHazirla(file: File): Promise<HazirFoto> {
  if (!fotoDosyasiMi(file)) throw new FotoHazirlikHatasi(FOTO_METIN.tur);
  const src = URL.createObjectURL(file);
  try {
    let img: HTMLImageElement;
    try {
      img = await cozumle(src);
    } catch {
      throw new FotoHazirlikHatasi(FOTO_METIN.buyuk);
    }
    const { width, height } = fitWithin(img.naturalWidth, img.naturalHeight, FOTO_KUCULT.maxEdge, FOTO_KUCULT.maxPixels);
    if (Math.min(width, height) < FOTO_KISA_KENAR_MIN) throw new FotoHazirlikHatasi(FOTO_METIN.kucuk);
    let blob = await jpeg(img, width, height, FOTO_KUCULT.quality);
    let size = { width, height };
    for (const step of FOTO_KUCULT_ADIMLARI) {
      if (blob.size <= FOTO_KUCULT.maxBytes) break;
      size = { width: Math.max(1, Math.round(width * step.scale)), height: Math.max(1, Math.round(height * step.scale)) };
      blob = await jpeg(img, size.width, size.height, step.quality);
    }
    if (blob.size > FOTO_MAX_BAYT || Math.min(size.width, size.height) < FOTO_KISA_KENAR_MIN) throw new FotoHazirlikHatasi(FOTO_METIN.buyuk);
    const bytes = new Uint8Array(await blob.arrayBuffer());
    return { url: URL.createObjectURL(blob), gorsel: base64Of(bytes), width: size.width, height: size.height, bytes: bytes.length };
  } finally {
    URL.revokeObjectURL(src);
  }
}
