import { createHash } from 'node:crypto';
import { MUSTERI_GORSEL_KIMLIK, MUSTERI_GORSEL_MAX, MUSTERI_GORSEL_MAX_BAYT, MUSTERI_GORSEL_METIN } from '@shared/musteri-gorselleri';
import { eq } from 'drizzle-orm';
import { db, schema } from '../db/client';
import { getSyncState, setSyncState } from './settings';
import { HttpError } from './http';

/**
 * Müşteri ekranının görselleri (shared/musteri-gorselleri.ts), `sync_state`'te: sıralı kimlik listesi tek küçük kayıtta,
 * her görsel kendi kaydında. Ekranın yarım dakikada bir okuduğu ayar ve görselin adresi yalnız küçük listeyi çözer;
 * görselin baytları yalnız o görsel istenince okunur (bilinmeyen kimlik büyük kayda dokunmadan 404). Ayarların dışında
 * durur; yedekle birlikte gider (veritabanının içinde).
 */
const LISTE = 'musteri.gorseller';
const gorselKey = (id: string) => `musteri.gorsel.${id}`;

interface Kayit {
  id: string;
  tur: 'image/jpeg' | 'image/png' | 'image/webp';
  /** base64 */
  veri: string;
}

/** Ekranın sırasıyla göstereceği görsellerin kimlikleri */
export function musteriGorselleri(): string[] {
  const v = getSyncState<{ ids?: unknown }>(LISTE)?.ids;
  return Array.isArray(v) ? v.filter((id): id is string => typeof id === 'string' && MUSTERI_GORSEL_KIMLIK.test(id)) : [];
}

function kayit(id: string): Kayit | null {
  const g = getSyncState<Kayit>(gorselKey(id));
  return g && typeof g.veri === 'string' && typeof g.tur === 'string' ? g : null;
}

/** Bir görselin baytları ve türü; yoksa null */
export function musteriGorseli(id: string): { tur: string; bytes: Uint8Array } | null {
  if (!MUSTERI_GORSEL_KIMLIK.test(id) || !musteriGorselleri().includes(id)) return null;
  const g = kayit(id);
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
  const eski = musteriGorselleri();
  const yeni: string[] = [];
  const eklenen: Kayit[] = [];
  for (const oge of liste) {
    let id: string;
    if (MUSTERI_GORSEL_KIMLIK.test(oge)) {
      id = oge;
      if (!eski.includes(id)) throw new HttpError(422, 'Görsel bulunamadı; sayfayı yenileyip yeniden deneyin', 'display_image_missing');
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
      id = kimlikOf(bytes);
      if (!eski.includes(id) && !eklenen.some((g) => g.id === id)) eklenen.push({ id, tur, veri: oge });
    }
    if (!yeni.includes(id)) yeni.push(id);
  }
  // Önce yeni görseller, sonra liste, en son listeden çıkanlar: yarıda kalan yazma listede olmayan görseli göstermez
  for (const g of eklenen) setSyncState(gorselKey(g.id), g);
  setSyncState(LISTE, { ids: yeni, at: Date.now() });
  for (const id of eski) if (!yeni.includes(id)) db.delete(schema.syncState).where(eq(schema.syncState.key, gorselKey(id))).run();
  return yeni;
}
