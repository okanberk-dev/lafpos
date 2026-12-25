import type { Kurus, ParaProfili } from './money';

/**
 * Rulo etiketin ortak tipleri ve sınırları: mağaza kasasının etiket yazıcısı. Etiketi sunucu ürünün o anki kaydından kurar,
 * çizimi (shared/etiket-cizim.ts) hem yazıcıya giden görüntü hem ekrandaki önizlemedir. Saf: DOM'a ve Node'a bağlı değil
 */

/** Basılabilen çözünürlükler (dpi) */
export type EtiketDpi = 203 | 300;
/** Milimetredeki nokta. 203 dpi: tam 8 (203/25,4 yazılmaz; 3 nokta tam 0,375 mm'dir) */
export const NOKTA_203 = 8 as const;
/**
 * 300 dpi: 11,8. Zebra'nın belgelerinde 12 de yazar; 11,8 ile çizilen etiket en çok 1 mm dar kalır, 12 ile çizilen
 * yazıcı 11,8 ise sağından kesilirdi
 */
export const NOKTA_300 = 11.8 as const;
export type NoktaMm = typeof NOKTA_203 | typeof NOKTA_300;
export const noktaMm = (dpi: EtiketDpi): NoktaMm => (dpi === 300 ? NOKTA_300 : NOKTA_203);

/** Rulodaki etiketin ölçüsü (mm): genişlik, yükseklik ve iki etiket arasındaki boşluk */
export interface EtiketRulosu {
  en: number;
  boy: number;
  bosluk: number;
}

/** Hazır rulo ölçüleri; ilk sürümde yalnız bunlar, hepsi aralıklı kâğıt */
export const RULO_HAZIR = {
  '40x30': { en: 40, boy: 30, bosluk: 2 },
  '50x30': { en: 50, boy: 30, bosluk: 2 },
  '58x40': { en: 58, boy: 40, bosluk: 2 },
  '60x40': { en: 60, boy: 40, bosluk: 2 },
} as const satisfies Record<string, EtiketRulosu>;
export type RuloBoyu = keyof typeof RULO_HAZIR;
export const VARSAYILAN_RULO: RuloBoyu = '50x30';

/**
 * Çizimin tek ölçüsü: rulodaki etiket, yazıcının baskı kafası ve çözünürlüğü. `enCok`: kafanın bastığı en büyük genişlik
 * (mm; null: her hazır boydan geniş). Kafadan geniş etiket kafanın genişliğinde çizilir: yoksa yazıcı sağ kenarı hata
 * vermeden keser. `nokta` zorunludur: unutulan bir çağrı etiketi sessizce yanlış boyda basardı
 */
export interface BaskiOlcusu {
  rulo: EtiketRulosu;
  enCok: number | null;
  nokta: NoktaMm;
}
export const baskiOlcusu = (a: { rulo: RuloBoyu; enCok: number | null; nokta: NoktaMm }): BaskiOlcusu => ({ rulo: RULO_HAZIR[a.rulo], enCok: a.enCok, nokta: a.nokta });

/** Bir üründen bir işte en çok kopya */
export const KOPYA_EN_COK = 100;
/** Bir işte en çok etiket */
export const IS_ETIKET_EN_COK = 2000;

/** Basılacak etiket. Ad, renk ve ebat dosyadaki gibi; tutarlar kuruş */
export interface Etiket {
  ad: string;
  /** Renk ve ebat: "Beyaz · 200x220" (shared/urun-alanlari.ts `niteliklerOzeti`); yoksa boş */
  nitelik: string;
  /** Kasanın o anda aldığı fiyat */
  fiyat: Kurus;
  /** Üstü çizili eski fiyat; satış fiyatından büyük değilse çizilmez */
  eskiFiyat: Kurus | null;
  /** Fiyatın birimi, fiyatın yanında ("/ m", "/ kg"; `etiketBirimi`); fiyat ürünün kendisininse boş */
  birim: string;
  barkod: string | null;
  /** Barkodu olmayan ürünün kodu yazıyla basılır */
  sku: string | null;
  /** Tutarların yazımı şubenindir */
  para: ParaProfili;
}

/** Fiyatın birimi: adet, çift, takım ve paket fiyatı ürünün kendisinindir (boş); metre ve kilogram iki dilde de kısaltmayla */
export function etiketBirimi(satisBirimi: string | null | undefined): string {
  return satisBirimi === 'metre' ? '/ m' : satisBirimi === 'kg' ? '/ kg' : '';
}

/** Etiketin türü; seçilip saklanmaz, eski fiyattan çıkar: satış fiyatından büyük eski fiyat varsa indirim etiketidir */
export type EtiketTuru = 'urun' | 'indirim';
export const etiketTuru = (e: Pick<Etiket, 'fiyat' | 'eskiFiyat'>): EtiketTuru => (e.eskiFiyat !== null && e.eskiFiyat > e.fiyat ? 'indirim' : 'urun');

/**
 * Etikette yazan indirim yüzdesi. Panelin A4 etiketiyle aynı kural (lafmaliyet `src/lib/perakende/etiket.ts`
 * `etiketYuzdesi`): biri değişirse öbürü de değişir. Aşağı yuvarlanır (etiket indirimi olduğundan büyük göstermez); %1'in altı
 * yazmaz (null). Tek ayrık durum: fiyat, bir üst yüzdenin şubenin adımına (`adim`, kuruş) yuvarlanmışıysa o yüzde yazar
 * (12.990 KES'e %15 = 11.041,50 → 11.042). En çok çeyrek puan: ucuz üründe yuvarlama yüzdeyi değiştirir. `eski` > `yeni`
 */
export function etiketYuzdesi(eski: Kurus, yeni: Kurus, adim = 1): number | null {
  const pay = (eski - yeni) * 100;
  const tam = (pay - (pay % eski)) / eski;
  // Fiyatın, bir üst yüzdenin yuvarlanmamış fiyatından fazlası (yüz katı; hep sıfırdan büyük): yuvarlama en çok yarım adım ekler
  const fazla = (tam + 1) * eski - pay;
  const yuzde = yeni % adim === 0 && fazla <= 50 * adim && fazla * 4 <= eski ? tam + 1 : tam;
  return yuzde >= 1 ? yuzde : null;
}
