import { createHash } from 'node:crypto';
import { MUSTERI_GORSEL_KIMLIK, MUSTERI_GORSEL_MAX, MUSTERI_GORSEL_MAX_BAYT, MUSTERI_GORSEL_METIN } from '@shared/musteri-gorselleri';
import { getSyncState, setSyncState } from './settings';
import { HttpError } from './http';

/**
 * Müşteri ekranının görselleri (shared/musteri-gorselleri.ts): `sync_state`'te tek kayıt, sırasıyla. Ayarların dışında
 * durur: ekranın yarım dakikada bir okuduğu ayar ve her cihazın açılış verisi görselin baytlarını taşımaz, yalnız
 * kimlikleri. Yedekle birlikte gider (veritabanının içinde).
 */
const KEY = 'musteri.gorseller';

interface Kayit {
  id: string;
  tur: 'image/jpeg' | 'image/png' | 'image/webp';
  /** base64 */
  veri: string;
}

function kayitlar(): Kayit[] {
  const v = getSyncState<{ gorseller?: Kayit[] }>(KEY)?.gorseller;
  return Array.isArray(v) ? v.filter((g) => typeof g?.id === 'string' && typeof g.veri === 'string') : [];
}

/** Ekranın sırasıyla göstereceği görsellerin kimlikleri */
export function musteriGorselleri(): string[] {
  return kayitlar().map((g) => g.id);
}

/** Bir görselin baytları ve türü; yoksa null */
export function musteriGorseli(id: string): { tur: string; bytes: Uint8Array } | null {
  if (!MUSTERI_GORSEL_KIMLIK.test(id)) return null;
  const g = kayitlar().find((x) => x.id === id);
  return g ? { tur: g.tur, bytes: baytlar(g.veri) } : null;
}

/** base64 → baytlar (`atob`: Node'da ve tarayıcı demosunda aynı; Buffer demoda yok) */
const baytlar = (b64: string) => Uint8Array.from(atob(b64), (ch) => ch.charCodeAt(0));

/** Türü içerikten (sihirli baytlar; gün fotoğrafının kuralı, server/sync/gun-fotografi.ts): JPEG, PNG, WebP */
function gorselTuru(b: Uint8Array): Kayit['tur'] | null {
  if (b.length >= 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'image/jpeg';
  if (b.length >= 8 && b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47 && b[4] === 0x0d && b[5] === 0x0a && b[6] === 0x1a && b[7] === 0x0a) return 'image/png';
  if (b.length >= 12 && String.fromCharCode(...b.subarray(0, 4)) === 'RIFF' && String.fromCharCode(...b.subarray(8, 12)) === 'WEBP') return 'image/webp';
  return null;
}

const kimlikOf = (b: Uint8Array) => createHash('sha256').update(b).digest('hex').slice(0, 16);

/**
 * Listeyi yazar. Her öğe ya var olan görselin kimliği (sırası değişir ya da kalır) ya da yeni görselin base64'ü; listede
 * olmayan eski görsel silinir. Türü içerikten (sihirli baytlar) denetlenir; boyut ve sayı sınırlı. Aynı görsel iki kez
 * eklenmez. Dönen: yeni kimlik listesi
 */
export function musteriGorselleriniYaz(liste: readonly string[]): string[] {
  if (liste.length > MUSTERI_GORSEL_MAX) throw new HttpError(422, MUSTERI_GORSEL_METIN.sinir, 'display_image_limit');
  const eski = new Map(kayitlar().map((g) => [g.id, g]));
  const yeni: Kayit[] = [];
  for (const oge of liste) {
    let kayit: Kayit | undefined;
    if (MUSTERI_GORSEL_KIMLIK.test(oge)) {
      kayit = eski.get(oge);
      if (!kayit) throw new HttpError(422, 'Görsel bulunamadı; sayfayı yenileyip yeniden deneyin', 'display_image_missing');
    } else {
      if (!/^[A-Za-z0-9+/]+={0,2}$/.test(oge)) throw new HttpError(422, MUSTERI_GORSEL_METIN.bozuk, 'display_image_invalid');
      // Boyut çözmeden: base64'ün 4 harfi 3 bayt (büyük gövde çözülmeden reddedilir)
      if (Math.floor((oge.length * 3) / 4) - (oge.endsWith('==') ? 2 : oge.endsWith('=') ? 1 : 0) > MUSTERI_GORSEL_MAX_BAYT) throw new HttpError(422, MUSTERI_GORSEL_METIN.buyuk, 'display_image_large');
      let bytes: Uint8Array;
      try {
        bytes = baytlar(oge);
      } catch {
        throw new HttpError(422, MUSTERI_GORSEL_METIN.bozuk, 'display_image_invalid');
      }
      if (bytes.length > MUSTERI_GORSEL_MAX_BAYT) throw new HttpError(422, MUSTERI_GORSEL_METIN.buyuk, 'display_image_large');
      const tur = gorselTuru(bytes);
      if (!tur) throw new HttpError(422, MUSTERI_GORSEL_METIN.tur, 'display_image_type');
      kayit = { id: kimlikOf(bytes), tur, veri: oge };
    }
    if (!yeni.some((g) => g.id === kayit.id)) yeni.push(kayit);
  }
  setSyncState(KEY, { gorseller: yeni, at: Date.now() });
  return yeni.map((g) => g.id);
}
