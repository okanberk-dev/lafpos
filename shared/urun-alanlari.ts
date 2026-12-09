/**
 * Mağaza ürün alanları (KP-13; docs/09-KENYA-PERAKENDE.md, docs/02-PLAN.md "Ürün"): stok kodu (SKU), grup kodu, nitelikler,
 * satış birimi ve liste fiyatı. Tek kaynak: sınırlar, satış birimi listesi, niteliklerin okunması ve özeti. Sunucu
 * doğrulaması (Zod) server/routes/admin.ts'te bu sabitlerle; ürün kaydına yazan yalnız Yönetim › Ürünler (mağaza kasasında,
 * kapı shared/profil-ekranlari.ts `PROFIL_EKLERI.magazaUrun`). Panel menü eşitlemesi, site eşitlemesi ve AsilPOS Uzaktan
 * bu alanlara dokunmaz (KP-22 gelene dek kasada elle girilen değer korunur).
 *
 * Kafe kasasında alanlar boştur ve ürün kaydında (açılış verisi, Yönetim › Ürünler listesi) HİÇ yazılmaz: boş alan `null`
 * olarak da gitmez (`urunMagazaAlanlari`), kafenin yanıtı bayt bayt aynı kalır (tests/urun-alanlari-sabit.test.ts).
 */

/** Stok kodu ve grup kodunun en uzun hali (barkodla aynı) */
export const URUN_KODU_EN_COK = 40;
/** Bir üründe en çok nitelik çifti */
export const NITELIK_EN_COK = 8;
/** Nitelik adının en uzun hali ("Colour", "Size") */
export const NITELIK_ADI_EN_COK = 30;
/** Nitelik değerinin en uzun hali ("Beige", "200x220") */
export const NITELIK_DEGERI_EN_COK = 60;

/**
 * Satış birimi kodları. Kod KARARLIDIR (ürün kaydında saklanır; eTIMS dalgası KRA'nın miktar birimi kodlarına buradan
 * eşler): yeni birim sona eklenir, var olan kod değişmez ve silinmez. Görünen ad `SATIS_BIRIMI_ADLARI`'ndan (dil seçimi
 * gelince çeviri sözlüğüne taşınır)
 */
export const SATIS_BIRIMLERI = ['adet', 'cift', 'takim', 'paket', 'metre', 'kg'] as const;
export type SatisBirimi = (typeof SATIS_BIRIMLERI)[number];

export const SATIS_BIRIMI_ADLARI: Readonly<Record<SatisBirimi, { tr: string; en: string }>> = {
  adet: { tr: 'Adet', en: 'Piece' },
  cift: { tr: 'Çift', en: 'Pair' },
  takim: { tr: 'Takım', en: 'Set' },
  paket: { tr: 'Paket', en: 'Pack' },
  metre: { tr: 'Metre', en: 'Metre' },
  kg: { tr: 'Kilogram', en: 'Kilogram' },
};

export const satisBirimiMi = (x: unknown): x is SatisBirimi => typeof x === 'string' && (SATIS_BIRIMLERI as readonly string[]).includes(x);

/** Birimin görünen adı; bilinmeyen kod (yeni sürümün birimi) olduğu gibi */
export const satisBirimiAdi = (kod: string, dil: 'tr' | 'en' = 'tr'): string => (satisBirimiMi(kod) ? SATIS_BIRIMI_ADLARI[kod][dil] : kod);

/** Ad ve değer çifti: `{ name: 'Colour', value: 'Beige' }` */
export interface UrunNiteligi {
  name: string;
  value: string;
}

/** Aynı ad iki kez yazılmaz (büyük / küçük harf ayrımı yok) */
export const nitelikAnahtari = (ad: string): string => ad.trim().toLocaleLowerCase('tr-TR');

/**
 * Nitelik listesi sınırların içinde mi: dizi, en çok 8 çift, her çiftte boş olmayan ad (en çok 30) ve değer (en çok 60)
 * metni, adlar tekil. Fazla alanı olan çift geçersizdir
 */
export function niteliklerGecerli(x: unknown): x is UrunNiteligi[] {
  if (!Array.isArray(x) || x.length > NITELIK_EN_COK) return false;
  const adlar = new Set<string>();
  for (const n of x) {
    if (!n || typeof n !== 'object' || Array.isArray(n)) return false;
    const { name, value, ...fazla } = n as Record<string, unknown>;
    if (Object.keys(fazla).length || typeof name !== 'string' || typeof value !== 'string') return false;
    if (!name.trim() || name.length > NITELIK_ADI_EN_COK || !value.trim() || value.length > NITELIK_DEGERI_EN_COK) return false;
    const k = nitelikAnahtari(name);
    if (adlar.has(k)) return false;
    adlar.add(k);
  }
  return true;
}

/**
 * Ürün kaydındaki nitelik metnini okur. Boş, bozuk JSON ya da sınır dışı metin `null` döner (ürün listesi düşmez; kayıt
 * yazılırken yeniden doğrulanır)
 */
export function niteliklerOku(metin: string | null | undefined): UrunNiteligi[] | null {
  if (!metin) return null;
  let x: unknown;
  try {
    x = JSON.parse(metin);
  } catch {
    return null;
  }
  return niteliklerGecerli(x) && x.length ? x.map((n) => ({ name: n.name, value: n.value })) : null;
}

/** Nitelik listesinin saklanan metni; boş liste `null` (sütun boş kalır) */
export const niteliklerMetni = (n: readonly UrunNiteligi[] | null | undefined): string | null =>
  n?.length ? JSON.stringify(n.map((x) => ({ name: x.name, value: x.value }))) : null;

/** Listede ikincil satır: değerler "Beige · 200x220" */
export const niteliklerOzeti = (n: readonly UrunNiteligi[] | null | undefined): string => (n ?? []).map((x) => x.value).join(' · ');

/** Ürün kaydının mağaza sütunları (veritabanı satırı) */
export interface UrunMagazaSatiri {
  sku: string | null;
  groupCode: string | null;
  attributes: string | null;
  saleUnit: string | null;
  listPrice: number | null;
}

/** Ürün kaydına (ProductDTO) giden mağaza alanları: yalnız dolu olanlar; kafede boş nesne (yanıt aynı) */
export interface UrunMagazaAlanlari {
  sku?: string;
  groupCode?: string;
  attributes?: UrunNiteligi[];
  saleUnit?: string;
  listPrice?: number;
}

export function urunMagazaAlanlari(p: UrunMagazaSatiri): UrunMagazaAlanlari {
  const out: UrunMagazaAlanlari = {};
  if (p.sku) out.sku = p.sku;
  if (p.groupCode) out.groupCode = p.groupCode;
  const n = niteliklerOku(p.attributes);
  if (n) out.attributes = n;
  if (p.saleUnit) out.saleUnit = p.saleUnit;
  if (p.listPrice != null) out.listPrice = p.listPrice;
  return out;
}

/** Liste fiyatı üstü çizili gösterilir mi: dolu ve satış fiyatından büyükse (eşitse ya da boşsa indirim yok) */
export const listeFiyatiIndirimli = (p: { price: number; listPrice?: number | null }): boolean => p.listPrice != null && p.listPrice > p.price;
