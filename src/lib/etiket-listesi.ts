import { create } from 'zustand';
import { IS_ETIKET_EN_COK, KOPYA_EN_COK } from '@shared/etiket';
import type { EtiketIsiDTO, EtiketUrunuDTO } from '@shared/etiket-ekrani';
import { newRequestId } from './requestId';

/**
 * Basılacak etiketlerin listesi (mağaza; /etiket). Yalnız bu sekmede, bellekte: kasiyer satışa dönüp gelince liste durur,
 * sekme kapanınca gider. Fiyat burada durmaz, her zaman sunucudan okunur
 */
export interface EtiketSatiri {
  productId: string;
  kopya: number;
  /** Satırın kendi etiketi: true indirim etiketi, false ürün etiketi; dokunulmadıysa null, listenin yanıtı geçerlidir */
  eski: boolean | null;
}

interface Liste {
  satirlar: EtiketSatiri[];
  /** "Hangi etiket basılsın?" yanıtı: true indirim etiketi, false ürün etiketi. Liste boşalınca ya da indirimli ürün kalmayınca unutulur, sonra yeniden sorulur */
  yanit: boolean | null;
  /** Önizlemede görünen ürün */
  secili: string | null;
}

const BOS: Liste = { satirlar: [], yanit: null, secili: null };
export const useEtiketListesi = create<Liste>(() => BOS);
const { getState: al, setState: koy } = useEtiketListesi;

type IsinKayiplari = Pick<EtiketIsiDTO, 'id' | 'atlanan' | 'silinen' | 'bilinmeyen'>;
/** İşin geçersiz kalan, yazıcıdan silinen ve çıktığı bilinmeyen etiketleri */
const kayiplar = (is: IsinKayiplari) => [...is.atlanan.map((a) => a.gonderilen + a.belirsiz), ...is.silinen.map((s) => s.kopya), ...is.bilinmeyen.map((b) => b.kopya)].reduce((x, n) => x + n, 0);
/** Ekranda kapatılan son iş kartı. Yeni iş yeniden görünür; kapatıldıktan sonra yazıcıdaki etiketlerinden biri daha silinen ya da çıktığı bilinmeyen iş de */
export const useKapatilanIs = create<{ id: string | null; kayip: number }>(() => ({ id: null, kayip: 0 }));
export const etiketIsiniGizle = (is: IsinKayiplari) => useKapatilanIs.setState({ id: is.id, kayip: kayiplar(is) });
export const etiketIsiGizli = (is: IsinKayiplari, kapatilan: { id: string | null; kayip: number }) => is.id === kapatilan.id && kayiplar(is) <= kapatilan.kayip;

type GidenSatir = Pick<EtiketSatiri, 'productId' | 'kopya'>;
/**
 * Yanıtı gelmemiş baskı isteği: listeyle birlikte durur, ekrandan çıkıp dönünce de. İş sunucuda başladıysa satırları
 * listeden düşer (`etiketIstegiKabul`), aynı liste yeniden gönderilirse aynı kimlikle gider ve ikinci kez basılmaz
 */
let bekleyen: { id: string; govde: string; satirlar: readonly GidenSatir[] } | null = null;
const bosalt = () => {
  bekleyen = null;
  koy(BOS);
};

const kopyaSiniri = (n: number) => Math.max(1, Math.min(KOPYA_EN_COK, n));
const satirlariKoy = (satirlar: EtiketSatiri[]) => (satirlar.length ? koy({ satirlar }) : bosalt());

/** Okutulan ya da aranan ürün başa gelir; listedeyse etiketi bir artar, uzun listede de görünsün diye yine başa gelir. Liste ya da ürünün etiketi sınırdaysa eklenmez */
export function etiketEkle(productId: string): 'eklendi' | 'listeDolu' | 'urunDolu' {
  const { satirlar } = al();
  const var_ = satirlar.find((s) => s.productId === productId);
  if (!var_ && satirlar.length >= IS_ETIKET_EN_COK) return 'listeDolu';
  koy({ satirlar: [var_ ? { ...var_, kopya: kopyaSiniri(var_.kopya + 1) } : { productId, kopya: 1, eski: null }, ...satirlar.filter((s) => s !== var_)], secili: productId });
  return var_ && var_.kopya >= KOPYA_EN_COK ? 'urunDolu' : 'eklendi';
}

/** Toplu ekleme (kategori, indirimdekiler): listede olan ürüne dokunmaz. Eklenen ürün sayısı; sığmazsa null */
export function etiketleriEkle(yeni: readonly EtiketSatiri[]): number | null {
  const { satirlar } = al();
  const olan = new Set(satirlar.map((s) => s.productId));
  const eklenen = yeni.filter((s) => !olan.has(s.productId));
  if (satirlar.length + eklenen.length > IS_ETIKET_EN_COK) return null;
  if (eklenen.length) koy({ satirlar: [...eklenen, ...satirlar], secili: eklenen[0]!.productId });
  return eklenen.length;
}

/**
 * Yazıcıdaki işten geri gelen ürünler: listede olanın sayısı işinkine çıkar (daha çoksa kalır), hepsi başa gelir. Eklenen ya da
 * sayısı artan ürün sayısı; sığmazsa null
 */
export function etiketleriTamamla(yeni: readonly EtiketSatiri[]): number | null {
  const { satirlar } = al();
  const olan = new Map(satirlar.map((s) => [s.productId, s]));
  const degisen = yeni.flatMap((y) => {
    const s = olan.get(y.productId);
    return !s ? [y] : s.kopya < y.kopya ? [{ ...s, kopya: kopyaSiniri(y.kopya) }] : [];
  });
  const idler = new Set(degisen.map((s) => s.productId));
  const son = [...degisen, ...satirlar.filter((s) => !idler.has(s.productId))];
  if (son.length > IS_ETIKET_EN_COK) return null;
  if (degisen.length) koy({ satirlar: son, secili: degisen[0]!.productId });
  return degisen.length;
}

/** Bir işe sığan ilk ürünler, listenin başından kesintisiz: raf listesi açılınca bunlar seçili gelir */
export function siganlar<T extends { kopya: number }>(urunler: readonly T[]): T[] {
  let toplam = 0;
  const tasan = urunler.findIndex((u) => (toplam += u.kopya) > IS_ETIKET_EN_COK);
  return urunler.slice(0, tasan < 0 ? undefined : tasan);
}

export const etiketKopyasi = (productId: string, kopya: number) => koy({ satirlar: al().satirlar.map((s) => (s.productId === productId ? { ...s, kopya: kopyaSiniri(kopya) } : s)) });
export const etiketEskisi = (productId: string, eski: boolean) => koy({ satirlar: al().satirlar.map((s) => (s.productId === productId ? { ...s, eski } : s)) });
export const etiketCikar = (productId: string) => satirlariKoy(al().satirlar.filter((s) => s.productId !== productId));
export const etiketSec = (secili: string) => koy({ secili });
export const etiketListesiniTemizle = bosalt;

type Bilgi = ReadonlyMap<string, { urun: EtiketUrunuDTO | null }>;
/** Satırların seçimi unutulur; soruya girmeyen ürününki (eski fiyatı son etiketinden) satırın kendisinindir, kalır */
const secimiUnut = (bilgi: Bilgi | undefined) => al().satirlar.map((s) => (bilgi?.get(s.productId)?.urun?.eski?.kaynak === 'son' ? s : { ...s, eski: null }));

/** Yanıt sorudaki bütün ürünlere: elle çevrilmiş anahtarlar da ona döner */
export const etiketYaniti = (yanit: boolean, bilgi?: Bilgi) => koy({ yanit, satirlar: secimiUnut(bilgi) });

/**
 * Yazıcıya giden satırlar listeden düşer. İstek sürerken okutulan ürün kalır: o sonraki listenin ilk ürünüdür ve hangi
 * etiketin basılacağı ona yeniden sorulur
 */
export function etiketGonderildi(giden: readonly GidenSatir[]): void {
  const adet = new Map(giden.map((g) => [g.productId, g.kopya]));
  const kalan = al().satirlar.flatMap((s) => {
    const kopya = s.kopya - (adet.get(s.productId) ?? 0);
    return kopya > 0 ? [{ productId: s.productId, kopya, eski: null }] : [];
  });
  koy({ ...BOS, satirlar: kalan });
}

/** Gönderilecek isteğin kimliği; `govde` önceki yanıtsız isteğinkiyle aynıysa onunki */
export function etiketIstegi(govde: string, satirlar: readonly GidenSatir[]): string {
  if (bekleyen?.govde !== govde) bekleyen = { id: newRequestId(), govde, satirlar };
  return bekleyen.id;
}
/** Sunucu işi reddetti: kimlik bir daha kullanılmaz */
export const etiketIstegiBirak = (): void => {
  bekleyen = null;
};
/** Yanıtı gelmemiş isteğin kimliği */
export const yanitsizEtiketIstegi = (): string | null => bekleyen?.id ?? null;
/** Sunucudaki iş yanıtı beklenen istekse satırları listeden düşer */
export function etiketIstegiKabul(isId: string): boolean {
  if (bekleyen?.id !== isId) return false;
  // Raf listesinden doğrudan basılan ürünler basılacaklar listesinden gelmez: o liste olduğu gibi kalır
  if (bekleyen.satirlar.length) etiketGonderildi(bekleyen.satirlar);
  bekleyen = null;
  return true;
}

/**
 * "Hangi etiket basılsın?" bu ürünü kapsar mı: yalnız panelin (ya da Yönetim › Ürünler'in) liste fiyatı olanı. Eski fiyatı son
 * etiketinden gelen ürün indirimde olmayabilir: ürün etiketi basılır, indirim etiketi satırından seçilir
 */
export const sorulur = (urun: Pick<EtiketUrunuDTO, 'eski'> | null | undefined): boolean => !!urun?.eski && urun.eski.kaynak !== 'son';

/** Satırdan indirim etiketi mi çıkacak: üstü çizili eski fiyatıyla */
export const eskiBasilir = (s: EtiketSatiri, urun: Pick<EtiketUrunuDTO, 'eski'> | null | undefined, yanit: boolean | null): boolean => !!urun?.eski && (s.eski ?? (yanit === true && sorulur(urun)));

/**
 * Listede basılacak indirimli ürün kalmadıysa yanıt ve satırların seçimi unutulur: soru da ekrandan kalkmıştır, sonra eklenen
 * indirimli ürün önceden yanıtlanmış gelmez. Bilgisi gelmemiş satır varken beklenir
 */
export function indirimliKalmadiysaUnut(bilgi: Bilgi): void {
  const { satirlar, yanit } = al();
  if (yanit === null) return;
  for (const { productId } of satirlar) {
    const b = bilgi.get(productId);
    if (!b || (basilir(b.urun) && sorulur(b.urun))) return;
  }
  koy({ yanit: null, satirlar: secimiUnut(bilgi) });
}

/**
 * Satırda etiketi ürün ürün seçme düğmesi: soru yanıtlanınca, listede birden çok indirimli ürün varken (`cok`) ya da satır
 * yanıttan ayrıldıysa. Tek indirimli üründe sorunun kendisi yeter. Soruya girmeyen üründe hep
 */
export const turuSecilir = (s: EtiketSatiri, urun: EtiketUrunuDTO | null | undefined, yanit: boolean | null, cok: boolean): boolean =>
  basilir(urun) && !!urun.eski && (!sorulur(urun) || (yanit !== null && (cok || (s.eski !== null && s.eski !== yanit))));

/** Basılabilen satır: ürün satışta ve fiyatı var */
export const basilir = (urun: EtiketUrunuDTO | null | undefined): urun is EtiketUrunuDTO => !!urun && urun.fiyat > 0;
