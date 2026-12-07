import { useEffect, useState } from 'react';
import { MUSTERI_GORSEL_KISA_KENAR_MIN, MUSTERI_GORSEL_KUCULT, MUSTERI_GORSEL_MAX_BAYT, MUSTERI_GORSEL_METIN, musteriGorselYolu } from '@shared/musteri-gorselleri';
import { base64Of } from './gunFotografi';

/**
 * Müşteri ekranının görselleri tarayıcıda (shared/musteri-gorselleri.ts): ekleme öncesi küçültme ve ekranda gösterim.
 * Görsel `fetch` ile alınır (tarayıcı demosunda `/api` istekleri ağa çıkmadan sunucuya gider; `<img src>` gitmezdi),
 * nesne adresi olarak çizilir. Sunucu kalıcı önbellek başlığı verir: aynı görsel bir kez iner.
 */

export class GorselHatasi extends Error {}

const TURLER = new Set(['image/jpeg', 'image/png', 'image/webp']);

function jpeg(img: HTMLImageElement, width: number, height: number, quality: number): Promise<Blob> {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) return Promise.reject(new GorselHatasi(MUSTERI_GORSEL_METIN.buyuk));
  // Saydam PNG'nin zemini beyaz (JPEG'de siyah olurdu)
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, width, height);
  ctx.drawImage(img, 0, 0, width, height);
  return new Promise((resolve, reject) => canvas.toBlob((b) => (b ? resolve(b) : reject(new GorselHatasi(MUSTERI_GORSEL_METIN.buyuk))), 'image/jpeg', quality));
}

/** Seçilen dosyayı ekrana uygun JPEG'e çevirir (uzun kenar ≤ 1920 px) ve base64 döner; olmazsa anlaşılır hata */
export async function musteriGorseliHazirla(file: File): Promise<string> {
  if (file.type ? !TURLER.has(file.type) : !/\.(jpe?g|png|webp)$/i.test(file.name)) throw new GorselHatasi(MUSTERI_GORSEL_METIN.tur);
  const src = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.decoding = 'async';
    img.src = src;
    try {
      await img.decode();
    } catch {
      throw new GorselHatasi(MUSTERI_GORSEL_METIN.bozuk);
    }
    const w0 = img.naturalWidth;
    const h0 = img.naturalHeight;
    if (Math.min(w0, h0) < MUSTERI_GORSEL_KISA_KENAR_MIN) throw new GorselHatasi(MUSTERI_GORSEL_METIN.kucuk);
    const k = Math.min(1, MUSTERI_GORSEL_KUCULT.maxEdge / Math.max(w0, h0));
    const width = Math.max(1, Math.round(w0 * k));
    const height = Math.max(1, Math.round(h0 * k));
    let blob = await jpeg(img, width, height, MUSTERI_GORSEL_KUCULT.quality);
    for (const q of MUSTERI_GORSEL_KUCULT.steps) {
      if (blob.size <= MUSTERI_GORSEL_KUCULT.maxBytes) break;
      blob = await jpeg(img, width, height, q);
    }
    if (blob.size > MUSTERI_GORSEL_MAX_BAYT) throw new GorselHatasi(MUSTERI_GORSEL_METIN.buyuk);
    return base64Of(new Uint8Array(await blob.arrayBuffer()));
  } finally {
    URL.revokeObjectURL(src);
  }
}

/**
 * Kimliklerin ekranda çizilecek adresleri (sırası korunur). İnmeyen görsel listede yer almaz; liste değişince eski
 * adresler bırakılır. Kimlik görselin özeti olduğundan aynı kimlik yeniden indirilmez
 */
export function useMusteriGorselleri(ids: readonly string[] | undefined): string[] {
  return useMusteriGorselListesi(ids).map((g) => g.url);
}

/** Kimliği ve adresiyle (yönetimdeki küçük resimler: kaldırılacak görsel kimliğiyle gider) */
export function useMusteriGorselListesi(ids: readonly string[] | undefined): { id: string; url: string }[] {
  const key = (ids ?? []).join(',');
  const [urls, setUrls] = useState<{ key: string; list: { id: string; url: string }[] }>({ key: '', list: [] });
  useEffect(() => {
    const list = key ? key.split(',') : [];
    if (!list.length) {
      setUrls({ key, list: [] });
      return;
    }
    let live = true;
    const made: string[] = [];
    void Promise.all(
      list.map(async (id) => {
        try {
          const res = await fetch(`/api${musteriGorselYolu(id)}`);
          if (!res.ok) return null;
          const url = URL.createObjectURL(await res.blob());
          made.push(url);
          return { id, url };
        } catch {
          return null;
        }
      }),
    ).then((got) => {
      if (live) setUrls({ key, list: got.filter((g): g is { id: string; url: string } => g !== null) });
    });
    return () => {
      live = false;
      // Bir sonraki liste çizilene dek eskisi görünür; bırakma bir sonraki karede (yanıp sönmesin)
      setTimeout(() => made.forEach((u) => URL.revokeObjectURL(u)), 2_000);
    };
  }, [key]);
  return urls.list;
}
