import { create } from 'zustand';
import { IS_ETIKET_EN_COK, KOPYA_EN_COK } from '@shared/etiket';
import type { EtiketUrunuDTO } from '@shared/etiket-ekrani';

/**
 * Basılacak etiketlerin listesi (mağaza; /etiket). Yalnız bu sekmede, bellekte: kasiyer satışa dönüp gelince liste durur,
 * sekme kapanınca gider. Fiyat burada durmaz, her zaman sunucudan okunur
 */
export interface EtiketSatiri {
  productId: string;
  kopya: number;
  /** Satırın eski fiyat anahtarı; dokunulmadıysa null, listenin yanıtı geçerlidir */
  eski: boolean | null;
}

interface Liste {
  satirlar: EtiketSatiri[];
  /** "Eski fiyat üstü çizili basılsın mı?" yanıtı; liste boşalınca unutulur, sonraki listede yeniden sorulur */
  yanit: boolean | null;
  /** Önizlemede görünen ürün */
  secili: string | null;
}

const BOS: Liste = { satirlar: [], yanit: null, secili: null };
export const useEtiketListesi = create<Liste>(() => BOS);
const { getState: al, setState: koy } = useEtiketListesi;

const kopyaSiniri = (n: number) => Math.max(1, Math.min(KOPYA_EN_COK, n));
const satirlariKoy = (satirlar: EtiketSatiri[]) => koy(satirlar.length ? { satirlar } : BOS);

/** Okutulan ya da aranan ürün başa gelir; listedeyse etiketi bir artar */
export function etiketEkle(productId: string): boolean {
  const { satirlar } = al();
  const var_ = satirlar.find((s) => s.productId === productId);
  if (!var_ && satirlar.length >= IS_ETIKET_EN_COK) return false;
  koy({ satirlar: var_ ? satirlar.map((s) => (s === var_ ? { ...s, kopya: kopyaSiniri(s.kopya + 1) } : s)) : [{ productId, kopya: 1, eski: null }, ...satirlar], secili: productId });
  return true;
}

/** Toplu ekleme (kategori, indirimdekiler, son iş): listede olan ürüne dokunmaz. Eklenen ürün sayısı; sığmazsa null */
export function etiketleriEkle(yeni: readonly EtiketSatiri[]): number | null {
  const { satirlar } = al();
  const olan = new Set(satirlar.map((s) => s.productId));
  const eklenen = yeni.filter((s) => !olan.has(s.productId));
  if (satirlar.length + eklenen.length > IS_ETIKET_EN_COK) return null;
  if (eklenen.length) koy({ satirlar: [...eklenen, ...satirlar], secili: eklenen[0]!.productId });
  return eklenen.length;
}

export const etiketKopyasi = (productId: string, kopya: number) => koy({ satirlar: al().satirlar.map((s) => (s.productId === productId ? { ...s, kopya: kopyaSiniri(kopya) } : s)) });
export const etiketEskisi = (productId: string, eski: boolean) => koy({ satirlar: al().satirlar.map((s) => (s.productId === productId ? { ...s, eski } : s)) });
export const etiketCikar = (productId: string) => satirlariKoy(al().satirlar.filter((s) => s.productId !== productId));
export const etiketSec = (secili: string) => koy({ secili });
export const etiketListesiniTemizle = () => koy(BOS);

/** Yanıt bütün listeye: elle çevrilmiş anahtarlar da ona döner */
export const etiketYaniti = (yanit: boolean) => koy({ yanit, satirlar: al().satirlar.map((s) => ({ ...s, eski: null })) });

/**
 * Yazıcıya giden satırlar listeden düşer. İstek sürerken okutulan ürün kalır: o sonraki listenin ilk ürünüdür ve eski fiyat
 * ona yeniden sorulur
 */
export function etiketGonderildi(giden: readonly { productId: string; kopya: number }[]): void {
  const adet = new Map(giden.map((g) => [g.productId, g.kopya]));
  const kalan = al().satirlar.flatMap((s) => {
    const kopya = s.kopya - (adet.get(s.productId) ?? 0);
    return kopya > 0 ? [{ productId: s.productId, kopya, eski: null }] : [];
  });
  koy({ ...BOS, satirlar: kalan });
}

/** Satırın etiketinde üstü çizili eski fiyat olacak mı */
export const eskiBasilir = (s: EtiketSatiri, urun: Pick<EtiketUrunuDTO, 'eski'> | null | undefined, yanit: boolean | null): boolean => !!urun?.eski && (s.eski ?? yanit === true);

/** Basılabilen satır: ürün satışta ve fiyatı var */
export const basilir = (urun: EtiketUrunuDTO | null | undefined): urun is EtiketUrunuDTO => !!urun && urun.fiyat > 0;
