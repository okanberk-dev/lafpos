/**
 * Mağaza ürün alanları (KP-13; docs/09-KENYA-PERAKENDE.md, docs/02-PLAN.md "Ürün"): stok kodu (SKU), grup kodu, nitelikler,
 * satış birimi ve liste fiyatı. Tek kaynak: sınırlar, satış birimi listesi, niteliklerin okunması ve özeti. Sunucu
 * doğrulaması (Zod) server/routes/admin.ts'te bu sabitlerle. Ürün kaydına yazan, yalnız mağaza kasasında (kapı
 * shared/profil-ekranlari.ts `PROFIL_EKLERI.magazaUrun`) ikisi: Yönetim › Ürünler, ve panelin mağaza ürününde (`r<numara>`)
 * panel menü eşitlemesi (KP-22a; server/sync/panel-magaza.ts): o ürünün alanları panelindir, kasada değişmez. Kasada açılmış
 * üründe, siteden gelende ve panelin sayısal kimlikli satış kaleminde alanlar kasanındır, hiçbir eşitleme dokunmaz.
 *
 * Kafe kasasında alanlar boştur ve ürün kaydında (açılış verisi, Yönetim › Ürünler listesi) HİÇ yazılmaz: boş alan `null`
 * olarak da gitmez (`urunMagazaAlanlari`), kafenin yanıtı bayt bayt aynı kalır (tests/urun-alanlari-sabit.test.ts).
 */
import { cevir, type Dil } from './dil';

/** Stok kodu ve grup kodunun en uzun hali (barkodla aynı) */
export const URUN_KODU_EN_COK = 40;
/** Bir üründe en çok nitelik çifti */
export const NITELIK_EN_COK = 8;
/** Nitelik adının en uzun hali ("Colour", "Size") */
export const NITELIK_ADI_EN_COK = 30;
/** Nitelik değerinin en uzun hali ("Beige", "200x220") */
export const NITELIK_DEGERI_EN_COK = 60;
/** Ürünün son bilinen yerinin en uzun hali; panel metni bu sınıra kendisi sığdırır (docs/03-ENTEGRASYON.md §4e) */
export const URUN_YERI_EN_COK = 120;

/**
 * Satış birimi kodları. Kod KARARLIDIR (ürün kaydında saklanır; eTIMS dalgası KRA'nın miktar birimi kodlarına buradan
 * eşler): yeni birim sona eklenir, var olan kod değişmez ve silinmez. Görünen ad çeviri sözlüğünde (`satisBirimi.<kod>`,
 * shared/dil/tr.ts ve en.ts): yeni birimin adı orada iki dilde yazılır
 */
export const SATIS_BIRIMLERI = ['adet', 'cift', 'takim', 'paket', 'metre', 'kg'] as const;
export type SatisBirimi = (typeof SATIS_BIRIMLERI)[number];

export const satisBirimiMi = (x: unknown): x is SatisBirimi => typeof x === 'string' && (SATIS_BIRIMLERI as readonly string[]).includes(x);

/** Birimin görünen adı sözlükten (verilen dilde; sunucu ve fiş Türkçe ister); bilinmeyen kod (yeni sürümün birimi) olduğu gibi */
export const satisBirimiAdi = (kod: string, dil: Dil = 'tr'): string => (satisBirimiMi(kod) ? cevir(dil, `satisBirimi.${kod}`) : kod);

/** Birimlerin iki dildeki adı (sözlükten; `satisBirimiAdi` ile aynı) */
export const SATIS_BIRIMI_ADLARI: Readonly<Record<SatisBirimi, { tr: string; en: string }>> = Object.fromEntries(
  SATIS_BIRIMLERI.map((b) => [b, { tr: satisBirimiAdi(b, 'tr'), en: satisBirimiAdi(b, 'en') }]),
) as Record<SatisBirimi, { tr: string; en: string }>;

/** Ad ve değer çifti: `{ name: 'Colour', value: 'Beige' }` */
export interface UrunNiteligi {
  name: string;
  value: string;
}

/**
 * Nitelik adının karşılaştırma anahtarı: aynı ad iki kez yazılmaz (büyük / küçük harf ayrımı yok, dilden bağımsız). Türkçe
 * kuralıyla küçültülür (İ → i), ardından ı da i sayılır: Türkçe kuralında büyük I küçük ı olur ve 'SIZE' 'sıze' kalırdı,
 * 'Size' ile eşleşmezdi (inceleme, 9 Ara 2026). Böylece 'Size' / 'SIZE', 'Fabric' / 'FABRIC' ve 'İpek' / 'ipek' aynı ad
 */
export const nitelikAnahtari = (ad: string): string => ad.trim().normalize('NFC').toLocaleLowerCase('tr-TR').replace(/ı/g, 'i');

/**
 * Stok kodu ve grup kodunun saklanan hali: baştaki ve sondaki boşluk atılır, iç boşluklar teke iner, harfler büyür (dilden
 * bağımsız `toUpperCase`): 'nv-bej-200', 'NV-BEJ-200' ve 'NV-BEJ-200 ' aynı kod, ürünler arasındaki tekillik ve grup
 * eşleşmesi buna bakar. Boş metin `null`. Arama ve okutma (KP-14, KP-15) aranan metni aynı yardımcıyla çevirir
 */
export const urunKoduYaz = (s: string): string | null => s.trim().replace(/\s+/g, ' ').toUpperCase() || null;

/**
 * Mağaza kasasında barkodun saklanan hali: bütün boşluklar atılır, harfler büyür (elle yazılan "6 001234 567890" ve Caps Lock
 * açıkken harfleri ters gönderen okutucu aynı barkodu bulsun). Boş metin `null`. Kafe kasasında barkod olduğu gibi saklanır.
 * Okutma ucu (KP-14) okunan metni aynı yardımcıyla çevirir
 */
export const barkodYaz = (s: string): string | null => s.replace(/\s+/g, '').toUpperCase() || null;

/** GTIN boyları (EAN-8, UPC-A, EAN-13, GTIN-14): soldan sıfırla tamamlanınca aynı 14 haneli GTIN aynı üründür */
const GTIN_BOYLARI = [8, 12, 13, 14] as const;

/**
 * Bir barkodun (ya da kodun) denkleri: yalnız rakamdan oluşan 8, 12, 13 ve 14 haneli kod GS1 kuralıyla soldan sıfırla
 * GTIN-14'e tamamlanır; aynı GTIN'in her GTIN boyundaki biçimi denktir (UPC-A `036000291452`, EAN-13 olarak okunan
 * `0036000291452`; inceleme, 11 Ara 2026). Okutucu ayarı UPC-A'yı 13 hane gönderse de ürün bulunur ve aynı GTIN iki ürüne
 * yazılamaz. Kodun kendisi her zaman listededir; başka biçimdeki kod yalnız kendisidir. En çok dört değer: okutma ucu ve
 * mağazadaki tekillik bunları dizinli `IN (…)` sorgusuyla arar
 */
export function barkodDenkleri(v: string): string[] {
  if (!/^\d+$/.test(v) || !(GTIN_BOYLARI as readonly number[]).includes(v.length)) return [v];
  const oz = v.replace(/^0+/, '');
  return GTIN_BOYLARI.filter((n) => n >= oz.length).map((n) => oz.padStart(n, '0'));
}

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
 * Ürün kaydındaki nitelik metnini okur. Okuma hoşgörülüdür (ileri uyum, §4g bilinçli dönüş): sınırların dışındaki liste
 * (yeni bir sürümün yazdığı 9. çift, daha uzun değer, aynı adın iki kez geçmesi) ve çiftteki fazla alan da okunur, ekranda
 * görünür ve kayıt sessizce silinmez; yazım sınırlara bakar (`niteliklerGecerli`, sunucuda Zod). Boş liste, bozuk JSON ya da
 * biçimi tanınmayan metin (dizi değil, adı ya da değeri metin olmayan çift) `null` döner: ürün listesi düşmez
 */
export function niteliklerOku(metin: string | null | undefined): UrunNiteligi[] | null {
  if (!metin) return null;
  let x: unknown;
  try {
    x = JSON.parse(metin);
  } catch {
    return null;
  }
  if (!Array.isArray(x)) return null;
  const out: UrunNiteligi[] = [];
  for (const n of x) {
    if (!n || typeof n !== 'object' || Array.isArray(n)) return null;
    const { name, value } = n as Record<string, unknown>;
    if (typeof name !== 'string' || typeof value !== 'string') return null;
    out.push({ name, value });
  }
  return out.length ? out : null;
}

/** Nitelik listesinin saklanan metni; boş liste `null` (sütun boş kalır) */
export const niteliklerMetni = (n: readonly UrunNiteligi[] | null | undefined): string | null =>
  n?.length ? JSON.stringify(n.map((x) => ({ name: x.name, value: x.value }))) : null;

/** Listede ikincil satır: değerler "Beige · 200x220" */
export const niteliklerOzeti = (n: readonly UrunNiteligi[] | null | undefined): string => (n ?? []).map((x) => x.value).join(' · ');

/** Gün yükünde satır adının sınırı (Asil yönetim paneli `src/lib/asilpos/day.ts` `posName`, iade satırında `name`): aşan ad günü reddettirir */
export const SATIR_ADI_EN_COK = 160;

/** Metni en çok `n` karaktere keser; ikiye bölünen simgenin yarısı kalmaz (tek başına yarım simge panelin kaydına yazılamaz) */
const kes = (s: string, n: number) => (s.length <= n ? s : s.slice(0, n).replace(/[\uD800-\uDBFF]$/, '').trimEnd());

/**
 * Çeşidi görünen satır adı: "Deneme Tabak · Mavi"; aynı ad ve nitelikteki başka ürünle çakışan satırda stok koduyla
 * ("Deneme Tabak · Mavi [DT-01]"). Ad ve değerler çevrilmez, büyük küçük harfi değişmez. Sınırı aşarsa ürünün adı kısalır,
 * çeşidi ayıran son kalır. Özet ve kod yoksa (kafe, Türkçe mağaza, niteliksiz ürün) ad olduğu gibi döner
 */
export function cesitliAd(ad: string, ozet: string | null | undefined, kod?: string | null): string {
  if (!ozet && !kod) return ad;
  const son = (o: string) => `${o ? ` · ${o}` : ''}${kod ? ` [${kod}]` : ''}`;
  const tam = `${ad}${son(ozet ?? '')}`;
  if (tam.length <= SATIR_ADI_EN_COK) return tam;
  const kisa = son(kes(ozet ?? '', 100));
  return `${kes(ad, SATIR_ADI_EN_COK - kisa.length)}${kisa}`;
}

/**
 * Menü kaleminin `raf`'ı (son bilinen yer): kırpılmış metin, 1 … URUN_YERI_EN_COK harf; başka her değer (alanın olmaması da)
 * null. Panel metni bitmiş gönderir ("Raf 3 · Arka depo: R1"): bölünmez, çevrilmez, uzunu kesilmez
 */
export function urunYeriOku(v: unknown): string | null {
  const yer = typeof v === 'string' ? v.trim() : '';
  return yer && yer.length <= URUN_YERI_EN_COK ? yer : null;
}

/** Ürün kaydının mağaza sütunları (veritabanı satırı) */
export interface UrunMagazaSatiri {
  sku: string | null;
  groupCode: string | null;
  attributes: string | null;
  saleUnit: string | null;
  listPrice: number | null;
  shelfText: string | null;
}

/** Ürün kaydına (ProductDTO) giden mağaza alanları: yalnız dolu olanlar; kafede boş nesne (yanıt aynı) */
export interface UrunMagazaAlanlari {
  sku?: string;
  groupCode?: string;
  attributes?: UrunNiteligi[];
  saleUnit?: string;
  listPrice?: number;
  shelf?: string;
}

export function urunMagazaAlanlari(p: UrunMagazaSatiri): UrunMagazaAlanlari {
  const out: UrunMagazaAlanlari = {};
  if (p.sku) out.sku = p.sku;
  if (p.groupCode) out.groupCode = p.groupCode;
  const n = niteliklerOku(p.attributes);
  if (n) out.attributes = n;
  if (p.saleUnit) out.saleUnit = p.saleUnit;
  if (p.listPrice != null) out.listPrice = p.listPrice;
  if (p.shelfText) out.shelf = p.shelfText;
  return out;
}

/** Çekmecenin mağaza alanları, gönderilecek haliyle (boş metin `null`, nitelikler kırpılmış) */
export interface MagazaTaslakAlanlari {
  sku: string | null;
  groupCode: string | null;
  attributes: UrunNiteligi[];
  saleUnit: string | null;
  listPrice: number | null;
}

const kirp = (n: readonly UrunNiteligi[] | null | undefined) => JSON.stringify((n ?? []).map((x) => ({ name: x.name.trim(), value: x.value.trim() })));

/**
 * Yönetim › Ürünler çekmecesinin göndereceği mağaza alanları: yeni üründe hepsi, düzenlemede KDV gibi yalnız kayıtlı değerden
 * farklı olanlar. Sonraki bir sürümün yazdığı değer (bu sürümün bilmediği satış birimi, sınır dışı nitelik listesi) başka bir
 * alanın kaydını engellemez, dokunulmadıkça gönderilmez ve sessizce silinmez (§4j "İleri uyum"); fiyatı sonradan liste fiyatını
 * aşan ürünün liste fiyatı da yeniden denetlenmez
 */
export function magazaDegisenAlanlar(yeni: MagazaTaslakAlanlari, kayitli: UrunMagazaAlanlari | null): Partial<MagazaTaslakAlanlari> {
  if (!kayitli) return { ...yeni };
  const out: Partial<MagazaTaslakAlanlari> = {};
  if (yeni.sku !== (kayitli.sku ?? null)) out.sku = yeni.sku;
  if (yeni.groupCode !== (kayitli.groupCode ?? null)) out.groupCode = yeni.groupCode;
  if (kirp(yeni.attributes) !== kirp(kayitli.attributes)) out.attributes = yeni.attributes;
  if (yeni.saleUnit !== (kayitli.saleUnit ?? null)) out.saleUnit = yeni.saleUnit;
  if (yeni.listPrice !== (kayitli.listPrice ?? null)) out.listPrice = yeni.listPrice;
  return out;
}

/** Liste fiyatı üstü çizili gösterilir mi: dolu ve satış fiyatından büyükse (eşitse ya da boşsa indirim yok) */
export const listeFiyatiIndirimli = (p: { price: number; listPrice?: number | null }): boolean => p.listPrice != null && p.listPrice > p.price;
