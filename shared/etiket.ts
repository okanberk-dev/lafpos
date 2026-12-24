import type { Kurus, ParaProfili } from './money';

/**
 * Rulo etiketin ortak tipleri ve sınırları: mağaza kasasının etiket yazıcısı. Etiketi sunucu ürünün o anki kaydından kurar,
 * çizimi (shared/etiket-cizim.ts) hem yazıcıya giden görüntü hem ekrandaki önizlemedir. Saf: DOM'a ve Node'a bağlı değil
 */

/** Yazıcının çözünürlüğü (203 dpi): tam 8 nokta/mm. 203/25,4 yazılmaz; 3 nokta tam 0,375 mm'dir */
export const NOKTA_MM = 8;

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
 * Çizimin tek ölçüsü: rulodaki etiket ve yazıcının baskı kafası. `enCok`: kafanın bastığı en büyük genişlik (mm; null: her
 * hazır boydan geniş). Kafadan geniş etiket kafanın genişliğinde çizilir: yoksa yazıcı sağ kenarı hata vermeden keser
 */
export interface BaskiOlcusu {
  rulo: EtiketRulosu;
  enCok: number | null;
}
export const baskiOlcusu = (a: { rulo: RuloBoyu; enCok: number | null }): BaskiOlcusu => ({ rulo: RULO_HAZIR[a.rulo], enCok: a.enCok });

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

/**
 * İndirim yüzdesi, aşağı yuvarlanır: etiket indirimi olduğundan büyük göstermez. Eski fiyat büyük değilse ya da indirim
 * %1'i bulmuyorsa null (rozet basılmaz)
 */
export function indirimYuzdesi(eski: Kurus | null, yeni: Kurus): number | null {
  if (eski === null || eski <= yeni || yeni < 0) return null;
  const yuzde = Math.floor(((eski - yeni) * 100) / eski);
  return yuzde >= 1 ? yuzde : null;
}
