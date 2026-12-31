import type { EtiketTuru } from './etiket';
import type { EskiFiyat, EskiFiyatKaynagi } from './etiket-ekrani';
import type { Kurus } from './money';
import { listeFiyatiIndirimli } from './urun-alanlari';

/**
 * Raftaki etiketlerin kuralları (mağaza; `label_prints`, server/services/etiket-raf.ts): hangi ürüne yeni etiket gerekiyor,
 * hangisinin indirimi bitti ve indirim etiketinin üstü çizili fiyatı nereden gelir. Listelerde yalnız tutarlar karşılaştırılır,
 * tarihe bakılmaz: fiyat eskisine dönen ürünün raftaki etiketi yine doğrudur. Tarih yalnız son etiketten gelen eski fiyatta
 * sayılır (`eskiFiyatBul`). Saf
 */

/** Son etiketteki fiyatın eski fiyat sayılması için o etiketin rafta durduğu en kısa süre */
const RAFTA_EN_AZ = 24 * 3_600_000;

/** Ürünün bir türden son etiketi, üstünde basılı tutarlarla */
export interface RafKaydi {
  fiyat: Kurus;
  /** İndirim etiketinin üstü çizili fiyatı ve kaynağı; ürün etiketinde yok */
  eski: Kurus | null;
  kaynak: EskiFiyatKaynagi | null;
  /** Yazıcıya giden sayı; 0: temel satırı, bu kasadan basılmadı */
  kopya: number;
  /** Bu tutarlarla ilk basıldığı an; aynı etiket yeniden basılınca değişmez */
  at: number;
}

/** Yarıda kalan işin yenilemediği etiketler: `kopya` tanesi hâlâ rafta, eski tutarlarıyla */
export type RafKalani = Omit<RafKaydi, 'at'> & {
  tur: EtiketTuru;
  /** Art arda yarıda kalan işlerden: etiketlerin bir kısmı daha da eski tutarlar taşır, hangilerinin olduğu bilinmez */
  karisik?: true;
};

export interface RafUrunu {
  /** Kasanın bugün aldığı fiyat */
  fiyat: Kurus;
  /** Panelin (ya da Yönetim › Ürünler'in) liste fiyatı, kayıttaki gibi */
  liste: Kurus | null;
  urun: RafKaydi | null;
  indirim: RafKaydi | null;
  kalan?: RafKalani | null;
  /** Kasanın saati */
  simdi: number;
}

const listesi = (u: RafUrunu): Kurus | null => (listeFiyatiIndirimli({ price: u.fiyat, listPrice: u.liste }) ? u.liste : null);

/**
 * Üstü çizilecek eski fiyat; hep panelin gönderdiği ya da rafta gerçekten durmuş bir tutar. Önce panelin liste fiyatı. Panel
 * göndermiyorsa (`son`): basılmış ve en az `RAFTA_EN_AZ` süredir raftaki ürün etiketinin fiyatı, bugünkünden büyükse (temel
 * satırı ve yanlış basılıp hemen düzeltilen etiket sayılmaz); yoksa bugünkü fiyatla basılmış indirim etiketininki (aynı etiket
 * ikinci kez basılabilsin). O etiketin üstü çizili fiyatı panelden geldiyse kullanılmaz: panel onu geri çekmiştir. Hiçbiri
 * değilse null: ürüne indirim etiketi basılmaz
 */
export function eskiFiyatBul(u: RafUrunu): EskiFiyat | null {
  const liste = listesi(u);
  if (liste !== null) return { kaynak: 'panel', tutar: liste };
  if (u.urun && u.urun.kopya > 0 && u.simdi - u.urun.at >= RAFTA_EN_AZ && u.urun.fiyat > u.fiyat) return { kaynak: 'son', tutar: u.urun.fiyat };
  const eski = u.indirim?.kaynak === 'son' && u.indirim.fiyat === u.fiyat ? u.indirim.eski : null;
  return eski !== null && eski > u.fiyat ? { kaynak: 'son', tutar: eski } : null;
}

/** İndirim etiketinin iki tutarı da bugün geçerli: panelden gelen üstü çizili fiyat panelin bugünküyle aynı kalmalıdır */
function indirimiDogru(u: RafUrunu, i: Pick<RafKaydi, 'fiyat' | 'eski' | 'kaynak'>): boolean {
  const liste = listesi(u);
  return i.fiyat === u.fiyat && (i.eski === liste || (liste === null && i.kaynak === 'son'));
}

/** Yarıda kalan işin yenilemediği etiketler bugün yanlış; fiyat eskisine döndüyse yeniden doğrudurlar (karışık olanlar hiç) */
export const kalaniEskidi = (u: RafUrunu): boolean => !!u.kalan && (!!u.kalan.karisik || !(u.kalan.tur === 'indirim' ? indirimiDogru(u, u.kalan) : u.kalan.fiyat === u.fiyat));

/**
 * Ürünün listesi; null: rafta doğru etiket var ya da AsilPOS etiketini bilmiyor. Ürün iki listeye birden girmez:
 * - `biten`: indirim etiketi var, ürün artık indirimde değil. Alttaki ürün etiketinin fiyatı da değiştiyse yine burada
 * - `degisen`: indirim sürüyor ama indirim etiketi yanlış; ya da indirim etiketi yok ve ürün etiketinin fiyatı bugünkü değil;
 *   ya da son etiketi doğru ama yarıda kalan işin yenilemedikleri rafta
 */
export const rafListesi = (u: RafUrunu): 'degisen' | 'biten' | null => sonEtiketinListesi(u) ?? (kalaniEskidi(u) ? 'degisen' : null);

/** `rafListesi`, yalnız son etiketten */
export function sonEtiketinListesi(u: RafUrunu): 'degisen' | 'biten' | null {
  if (u.indirim) return !eskiFiyatBul(u) ? 'biten' : indirimiDogru(u, u.indirim) ? null : 'degisen';
  return u.urun && u.urun.fiyat !== u.fiyat ? 'degisen' : null;
}

/**
 * İndirimi biten ürünün alttaki ürün etiketi bugünkü fiyatı taşıyor: yeniden basmak gerekmez. İndirim sürerken yazılan temel
 * satırı indirimli fiyatı taşır, altta gerçekte ne olduğu bilinmez: sayılmaz. Yarıda kalan işin yenilemedikleri yanlışsa da
 */
export const alttakiDuruyor = (u: RafUrunu): boolean => rafListesi(u) === 'biten' && !kalaniEskidi(u) && u.urun?.fiyat === u.fiyat && (u.urun.kopya > 0 || u.indirim?.fiyat !== u.fiyat);

/**
 * Bugünkü fiyatla ürün etiketi basıldı: indirim etiketi raftan kalkmış sayılır mı. Panelin indirimi sürüyorsa hayır, ürün
 * etiketi onun altında durur
 */
export const indirimiKapatir = (u: RafUrunu): boolean => !!u.indirim && listesi(u) === null;
