import type { SubeProfili } from './profil.js';

/**
 * Vergi (KDV / VAT) oranı listelerinin tek kaynağı (KP-6a; docs/09-KENYA-PERAKENDE.md KP-6, docs/03-ENTEGRASYON.md §4i).
 * Hangi oranın seçilebildiği, hangisinin kabul edildiği ve yeni ürünün varsayılan oranı yalnız buradan okunur; başka bir
 * dosyada oran listesi yazılmaz (tests/vergi-oranlari.test.ts tarar; Türkiye yazarkasasının kısımları ve Pavo oranları
 * shared/okc-kisim.ts'te, bu kuralın dışında).
 *
 * **Türkiye (profil varsayılan ya da profilde vergi bölümü yok):** her yüzeyin bugünkü listesi aynen, bugünkü sırasıyla.
 * Yüzeylerin listeleri bugün farklıdır ve birleştirilmez: kasanın ürün yazımı 0, 10, 20; Asil yönetim panelinin satış
 * kalemi 0, 1, 10, 20; AsilPOS Uzaktan'ın ürün komutları 0, 10, 20 (formunda 10, 20, 0 sırasıyla).
 *
 * **Profilde vergi bölümü varsa (Kenya):** kasanın ürün yazımı, ürün ekranı ve panel menüsünün kabulü profilin
 * oranlarını kullanır (profildeki sırayla, aynı oran bir kez: B %16, C %0, A muaf %0 → 16, 0). Bu işte kod saklanmaz,
 * yalnız oran: %0'lı kod ile muaf kod bugün ayırt edilmez (vergi kodu sütunu KP-6b'nin işi). Kalemde oran satış anında
 * dondurulur (AGENTS kural 2); ürünün oranı sonra değişse de eski kalem değişmez.
 *
 * AsilPOS Uzaktan (`api/`, src/pages/kontrol/) profil okumaz: tek süreç birçok kasaya bakar, komut doğrulaması Türkiye
 * listesiyle kalır (kasa başına vergi listesi KP-11'in işi). Kasa Uzaktan'dan gelen ürün komutunu ayrıca kendi profilinin
 * oranlarıyla doğrular (server/sync/kontrol.ts).
 */

/** Türkiye'nin bugünkü KDV oranı listeleri, yüzey başına (yüzde; sıra yüzeyin bugünkü sırası) */
export const TR_KDV_ORANLARI = Object.freeze({
  /** Kasanın ürün yazımı (Yönetim › Ürünler, `POST`/`PATCH /api/admin/products`) ve ürün ekranının seçenekleri, bu sırayla */
  urun: Object.freeze([0, 10, 20]) as readonly number[],
  /** Asil yönetim panelinin menü ucundan gelen satış kalemi (server/sync/panel-menu.ts) */
  panelMenu: Object.freeze([0, 1, 10, 20]) as readonly number[],
  /** AsilPOS Uzaktan'ın ürün komutları (`urun.ekle`, `urun.duzenle`; shared/kontrol.ts sözleşmesi) */
  uzaktan: Object.freeze([0, 10, 20]) as readonly number[],
  /** AsilPOS Uzaktan'ın ürün formlarındaki seçeneklerin sırası (src/pages/kontrol/MenuDuzeni.tsx) */
  uzaktanSecenek: Object.freeze([10, 20, 0]) as readonly number[],
});

/** Türkiye'de yeni ürünün varsayılan KDV oranı (bugünkü %10) */
export const TR_VARSAYILAN_KDV = 10;

/** Profile bağlı yüzeyler: Kenya'da ikisi de profilin oranlarını kullanır */
export type VergiYuzeyi = 'urun' | 'panelMenu';

type VergiProfili = Pick<SubeProfili, 'vergi'> | null | undefined;

/**
 * Şubede yüzeyin oranları (saf): profilde vergi bölümü yoksa Türkiye'nin o yüzeydeki bugünkü listesi; varsa profilin
 * oranları, profildeki sırayla ve aynı oran bir kez. Tam sayı olmayan oran düşer (kalemin oranı tam sayı yüzde saklanır)
 */
export function vergiOranlari(profil: VergiProfili, yuzey: VergiYuzeyi): readonly number[] {
  const v = profil?.vergi;
  if (!v) return TR_KDV_ORANLARI[yuzey];
  return [...new Set(v.kodlar.map((k) => k.oran).filter((o) => Number.isInteger(o)))];
}

/** Yeni ürünün varsayılan oranı (saf): Türkiye'de %10; profilde vergi bölümü varsa varsayılan kodun oranı */
export function varsayilanVergiOrani(profil: VergiProfili): number {
  const v = profil?.vergi;
  if (!v) return TR_VARSAYILAN_KDV;
  const oran = v.kodlar.find((k) => k.kod === v.varsayilan)?.oran;
  return oran !== undefined && Number.isInteger(oran) ? oran : (vergiOranlari(profil, 'urun')[0] ?? TR_VARSAYILAN_KDV);
}

/**
 * Ürün ekranının oran seçenekleri (saf): yüzeyin listesi; düzenlenen ürünün kendi oranı listede yoksa (profilden önce
 * açılmış ürün; Türkiye'de kip `site`e dönünce kasada düzenlenen %1'li panel ürünü) o oran da başta ek seçenek olarak,
 * AsilPOS Uzaktan'ın ürün penceresindeki gibi. Listedeki oranlı üründe ve yeni üründe liste aynen
 */
export function oranSecenekleri(oranlar: readonly number[], mevcut?: number | null): readonly number[] {
  return mevcut == null || oranlar.includes(mevcut) ? oranlar : [mevcut, ...oranlar];
}

/** Oran listesinin metni: [0, 10, 20] → "0, 10 ya da 20"; [16, 0] → "16 ya da 0" */
export function oranlarMetni(oranlar: readonly number[]): string {
  if (oranlar.length <= 1) return oranlar.map(String).join('');
  return `${oranlar.slice(0, -1).join(', ')} ya da ${oranlar[oranlar.length - 1]}`;
}

/** Kabul edilmeyen oranın ret metni: Türkiye'de bugünkü "KDV 0, 10 ya da 20 olmalı", bayt bayt aynı */
export function kdvOranHatasi(oranlar: readonly number[]): string {
  return `KDV ${oranlarMetni(oranlar)} olmalı`;
}

// ─── Süreçteki profil (shared/money.ts `paraAyarla`'nın eşi) ─────────────────

let etkin: Pick<SubeProfili, 'vergi'> | null = null;

/**
 * Kasa sunucusunun ve kasa ekranının vergi listesi uygulanan şube profilinden: sunucuda server/lib/para.ts
 * `paraProfiliniKur` (açılışta ve profil uygulanınca), ekranda src/lib/para.ts `paraProfiliniKur` (açılış verisi her
 * gelişinde). Profil yoksa ya da vergi bölümü yoksa Türkiye'nin listeleri. AsilPOS Uzaktan ve Merkez çağırmaz
 */
export function vergiAyarla(profil: VergiProfili): void {
  etkin = profil?.vergi ? { vergi: profil.vergi } : null;
}

/** Uygulanan profilde yüzeyin oranları */
export function etkinVergiOranlari(yuzey: VergiYuzeyi): readonly number[] {
  return vergiOranlari(etkin, yuzey);
}

/** Uygulanan profilde yeni ürünün varsayılan oranı */
export function etkinVarsayilanVergiOrani(): number {
  return varsayilanVergiOrani(etkin);
}
