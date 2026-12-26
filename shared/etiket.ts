import { birimeYuvarla, type Kurus, type ParaProfili } from './money';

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

/** Hazır rulo ölçüleri; hepsi aralıklı kâğıt */
export const RULO_HAZIR = {
  '40x30': { en: 40, boy: 30, bosluk: 2 },
  '50x30': { en: 50, boy: 30, bosluk: 2 },
  '58x40': { en: 58, boy: 40, bosluk: 2 },
  '60x40': { en: 60, boy: 40, bosluk: 2 },
} as const satisfies Record<string, EtiketRulosu>;
export type HazirRulo = keyof typeof RULO_HAZIR;
/** Rulonun boyu, genişlik x yükseklik (mm): hazır boylardan biri ya da mağazanın kendi yazdığı ("70x50"); `ruloOlcusu` denetler */
export type RuloBoyu = `${number}x${number}`;
export const VARSAYILAN_RULO: HazirRulo = '50x30';
/** Mağazanın kendi yazdığı boyun sınırları (mm, tam sayı); 104 mm, 4 inçlik yazıcının kafasıdır */
export const RULO_SINIRI = { enEnAz: 30, enEnCok: 104, boyEnAz: 25, boyEnCok: 100 } as const;

export const hazirMi = (boy: string): boy is HazirRulo => Object.hasOwn(RULO_HAZIR, boy);

/** Boyun ölçüsü; okunamıyorsa ya da sınırların dışındaysa null. Ekran da sunucu da boyu yalnız bununla denetler ve ölçer */
export function ruloOlcusu(boy: unknown): EtiketRulosu | null {
  if (typeof boy !== 'string') return null;
  if (hazirMi(boy)) return RULO_HAZIR[boy];
  const m = /^([1-9]\d{1,2})x([1-9]\d{1,2})$/.exec(boy);
  if (!m) return null;
  const [en, yukseklik] = [Number(m[1]), Number(m[2])];
  const { enEnAz, enEnCok, boyEnAz, boyEnCok } = RULO_SINIRI;
  return en >= enEnAz && en <= enEnCok && yukseklik >= boyEnAz && yukseklik <= boyEnCok ? { en, boy: yukseklik, bosluk: 2 } : null;
}

/** Kişinin iki kutuya yazdığı boy: uygunsa saklanacak hâli, değilse hangi kutunun hatalı olduğu */
export function boyYazimi(yazilan: { en: string; boy: string }): { rulo: RuloBoyu | null; hatali: { en: boolean; boy: boolean } } {
  const [en, boy] = [yazilan.en.trim(), yazilan.boy.trim()];
  const rulo = `${en}x${boy}`;
  return { rulo: ruloOlcusu(rulo) ? (rulo as RuloBoyu) : null, hatali: { en: !ruloOlcusu(`${en}x50`), boy: !ruloOlcusu(`50x${boy}`) } };
}

/** Etiketin türü; seçilip saklanmaz, eski fiyattan çıkar: satış fiyatından büyük eski fiyat varsa indirim etiketidir */
export type EtiketTuru = 'urun' | 'indirim';

/**
 * Etiketin açılıp kapanan parçaları ve varsayılanları. Ad, satış fiyatı ve birimi ile indirim etiketinin eski fiyatı burada
 * yoktur: hiçbir ayar onları kaldırmaz. Ürün etiketinin barkodu da hep basılır
 */
export const ETIKET_ALANLARI = {
  urun: { nitelik: true, sku: false, magaza: false },
  indirim: { nitelik: true, barkod: true, sku: false, yuzde: true, tasarruf: false, magaza: false },
} as const satisfies Record<EtiketTuru, Partial<Record<string, boolean>>>;
export type EtiketAlani = keyof (typeof ETIKET_ALANLARI)['indirim'];
/** Mağazanın değiştirdiği parçalar: yalnız varsayılandan farklı olanlar */
export type EtiketAlanlari = { [T in EtiketTuru]?: { [A in keyof (typeof ETIKET_ALANLARI)[T]]?: boolean } };

/** Parça bu türün etiketinde basılıyor mu; türün parçası değilse barkod hep var, ötekiler hiç yok */
export function alanAcik(alanlar: EtiketAlanlari | undefined, tur: EtiketTuru, alan: EtiketAlani): boolean {
  const varsayilan = (ETIKET_ALANLARI[tur] as Partial<Record<EtiketAlani, boolean>>)[alan];
  if (varsayilan === undefined) return alan === 'barkod';
  return (alanlar?.[tur] as Partial<Record<EtiketAlani, boolean>> | undefined)?.[alan] ?? varsayilan;
}

/**
 * Saklanan ve çizime giden hali: bilinen parçaların varsayılandan farklı olanları, hep aynı sırayla; hiçbiri farklı değilse
 * undefined. Başka bir sürümün yazdığı bilinmeyen tür, parça ve değer atılır
 */
export function farkliAlanlar(ham: unknown): EtiketAlanlari | undefined {
  const oku = (x: unknown, k: string): unknown => (typeof x === 'object' && x !== null ? (x as Record<string, unknown>)[k] : undefined);
  const turler = (Object.keys(ETIKET_ALANLARI) as EtiketTuru[]).flatMap((tur) => {
    const farkli = Object.entries(ETIKET_ALANLARI[tur]).flatMap(([alan, varsayilan]) => {
      const v = oku(oku(ham, tur), alan);
      return typeof v === 'boolean' && v !== varsayilan ? [[alan, v] as const] : [];
    });
    return farkli.length ? [[tur, Object.fromEntries(farkli)] as const] : [];
  });
  return turler.length ? (Object.fromEntries(turler) as EtiketAlanlari) : undefined;
}

/**
 * Çizimin tek ölçüsü: rulodaki etiket, yazıcının baskı kafası ve çözünürlüğü. `enCok`: kafanın bastığı en büyük genişlik
 * (mm; null: basılabilen her boydan geniş ya da bilinmiyor). Kafadan geniş etiket kafanın genişliğinde çizilir: yoksa yazıcı sağ kenarı hata
 * vermeden keser. `nokta` zorunludur: unutulan bir çağrı etiketi sessizce yanlış boyda basardı
 */
export interface BaskiOlcusu {
  rulo: EtiketRulosu;
  enCok: number | null;
  nokta: NoktaMm;
  /** Etikette nelerin yazacağı; ölçüyle birlikte gider ki önizleme ile baskı ayrılmasın. Yoksa varsayılanlar */
  alanlar?: EtiketAlanlari;
}
/** Okunamayan boy varsayılan boydur */
export const baskiOlcusu = (a: { rulo: RuloBoyu; enCok: number | null; nokta: NoktaMm; alanlar?: EtiketAlanlari }): BaskiOlcusu => ({
  rulo: ruloOlcusu(a.rulo) ?? RULO_HAZIR[VARSAYILAN_RULO],
  enCok: a.enCok,
  nokta: a.nokta,
  ...(a.alanlar ? { alanlar: a.alanlar } : {}),
});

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
  /** Barkodu olmayan ürünün kodu yazıyla basılır; barkodu olanınki yalnız ayarı açıksa, hanelerin yanında */
  sku: string | null;
  /** İndirim tutarının yazısı, uzundan kısaya: "Save KES 1,948", "Save 1,948" (sığan ilki basılır); şubenin dilinde */
  tasarruf?: readonly string[];
  /** Mağazanın adı (ayarlardaki işletme adı) */
  magaza?: string;
  /** Tutarların yazımı şubenindir */
  para: ParaProfili;
}

/** Fiyatın birimi: adet, çift, takım ve paket fiyatı ürünün kendisinindir (boş); metre ve kilogram iki dilde de kısaltmayla */
export function etiketBirimi(satisBirimi: string | null | undefined): string {
  return satisBirimi === 'metre' ? '/ m' : satisBirimi === 'kg' ? '/ kg' : '';
}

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

/**
 * Etikette yazan indirim tutarı: basılı iki fiyatın farkı. Kuruşsuz yazılan parada kuruşu olan fiyat yuvarlanıp basılır; bu fark
 * indirimin kendisinden başka çıkıyorsa ya da sıfırsa yazılmaz (null)
 */
export function etiketTasarrufu(eski: Kurus, yeni: Kurus, kesir: number): Kurus | null {
  const fark = birimeYuvarla(eski, kesir) - birimeYuvarla(yeni, kesir);
  return fark > 0 && fark === birimeYuvarla(eski - yeni, kesir) ? fark : null;
}
