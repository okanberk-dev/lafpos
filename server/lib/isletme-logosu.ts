import { inArray } from 'drizzle-orm';
import { ISLETME_LOGOSU_MAX_BAYT, ISLETME_LOGOSU_METIN } from '@shared/isletme-logosu';
import { MUSTERI_GORSEL_KIMLIK } from '@shared/musteri-gorselleri';
import { schema, type Tx } from '../db/client';
import { baytlar, type GorselKaydi, gorseliCoz } from './musteri-gorselleri';
import { getSyncState, setSyncState } from './settings';

/**
 * İşletmenin yüklediği logo (shared/isletme-logosu.ts), `sync_state`'te iki kayıt: küçük olanı yalnız kimliği taşır
 * (müşteri ekranı yarım dakikada, çağrı ekranı 3 sn'de bir okur), baytlar öbüründe ve yalnız logo istenince okunur.
 * Yedekle birlikte gider (veritabanının içinde); önceki sürüm bu kayıtları tanımaz, bugünkü çizimiyle çalışır.
 */
const KIMLIK = 'isletme.logo';
const VERI = 'isletme.logo.veri';

/** Yüklü logonun kimliği; yoksa null */
export function isletmeLogosu(): string | null {
  const id = getSyncState<{ id?: unknown }>(KIMLIK)?.id;
  return typeof id === 'string' && MUSTERI_GORSEL_KIMLIK.test(id) ? id : null;
}

/** Ekranların yanıtına eklenen alan: yalnız logo varken (logosuz kasanın yanıtı bayt bayt aynı kalır) */
export function logoAlani(): { isletmeLogosu?: string } {
  const id = isletmeLogosu();
  return id ? { isletmeLogosu: id } : {};
}

/** Logonun baytları ve türü; kimlik yüklü logonun değilse null */
export function isletmeLogosuGorseli(id: string): { tur: string; bytes: Uint8Array } | null {
  if (id !== isletmeLogosu()) return null;
  const g = getSyncState<GorselKaydi>(VERI);
  return g?.id === id && typeof g.veri === 'string' && typeof g.tur === 'string' ? { tur: g.tur, bytes: baytlar(g.veri) } : null;
}

/** Yazmadan önce denetler: tür içerikten, boyut sınırlı; uymayanda 422 ve ekrandaki logo durur */
export const logoyuCoz = (b64: string): GorselKaydi => gorseliCoz(b64, { enCok: ISLETME_LOGOSU_MAX_BAYT, metin: ISLETME_LOGOSU_METIN, kod: 'business_logo' });

/**
 * İstenen hâl zaten kayıtlı mı: aynı logo ya da (null) hiç logo yok. Görseli kaybolmuş ya da bozulmuş kayıt "aynı" sayılmaz:
 * "dosyayı yeniden yükleyin" uyarısına uyan sahibin dosyası yeniden yazılır
 */
export const logoKayitli = (g: GorselKaydi | null): boolean => (g?.id ?? null) === isletmeLogosu() && (!g || getSyncState<GorselKaydi>(VERI)?.veri === g.veri);

/** Logoyu yazar ya da (null) kaldırır; iki kayıt çağıranın işleminde birlikte değişir */
export function isletmeLogosunuYaz(t: Tx, g: GorselKaydi | null) {
  if (!g) {
    t.delete(schema.syncState).where(inArray(schema.syncState.key, [KIMLIK, VERI])).run();
    return;
  }
  setSyncState(VERI, g);
  setSyncState(KIMLIK, { id: g.id });
}
