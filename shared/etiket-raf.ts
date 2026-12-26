import type { EskiFiyat, EskiFiyatKaynagi } from './etiket-ekrani';
import type { Kurus } from './money';
import { listeFiyatiIndirimli } from './urun-alanlari';

/**
 * Raftaki etiketlerin kuralları (mağaza; `label_prints`, server/services/etiket-raf.ts): hangi ürüne yeni etiket gerekiyor,
 * hangisinin indirimi bitti ve indirim etiketinin üstü çizili fiyatı nereden gelir. Yalnız tutarlar karşılaştırılır, tarihe
 * bakılmaz: fiyat eskisine dönen ürünün raftaki etiketi yine doğrudur. Saf
 */

/** Ürünün bir türden son etiketi, üstünde basılı tutarlarla */
export interface RafKaydi {
  fiyat: Kurus;
  /** İndirim etiketinin üstü çizili fiyatı ve kaynağı; ürün etiketinde yok */
  eski: Kurus | null;
  kaynak: EskiFiyatKaynagi | null;
  /** Yazıcıya giden sayı; 0: temel satırı, bu kasadan basılmadı */
  kopya: number;
}

export interface RafUrunu {
  /** Kasanın bugün aldığı fiyat */
  fiyat: Kurus;
  /** Panelin (ya da Yönetim › Ürünler'in) liste fiyatı, kayıttaki gibi */
  liste: Kurus | null;
  urun: RafKaydi | null;
  indirim: RafKaydi | null;
}

const listesi = (u: RafUrunu): Kurus | null => (listeFiyatiIndirimli({ price: u.fiyat, listPrice: u.liste }) ? u.liste : null);

/**
 * Üstü çizilecek eski fiyat; hep kasanın gerçekten aldığı ya da panelin gönderdiği bir tutar. Önce panelin liste fiyatı. Panel
 * göndermiyorsa (`son`): ürün etiketinin fiyatı bugünkünden büyükse o; yoksa bugünkü fiyatla basılmış indirim etiketininki
 * (aynı etiket ikinci kez basılabilsin). O etiketin üstü çizili fiyatı panelden geldiyse kullanılmaz: panel onu geri çekmiştir.
 * Hiçbiri değilse null: ürüne indirim etiketi basılmaz
 */
export function eskiFiyatBul(u: RafUrunu): EskiFiyat | null {
  const liste = listesi(u);
  if (liste !== null) return { kaynak: 'panel', tutar: liste };
  if (u.urun && u.urun.fiyat > u.fiyat) return { kaynak: 'son', tutar: u.urun.fiyat };
  const eski = u.indirim?.kaynak === 'son' && u.indirim.fiyat === u.fiyat ? u.indirim.eski : null;
  return eski !== null && eski > u.fiyat ? { kaynak: 'son', tutar: eski } : null;
}

/** İndirim etiketinin iki tutarı da bugün geçerli: panelden gelen üstü çizili fiyat panelin bugünküyle aynı kalmalıdır */
function indirimiDogru(u: RafUrunu, i: RafKaydi): boolean {
  const liste = listesi(u);
  return i.fiyat === u.fiyat && (i.eski === liste || (liste === null && i.kaynak === 'son'));
}

/**
 * Ürünün listesi; null: rafta doğru etiket var ya da AsilPOS etiketini bilmiyor. Ürün iki listeye birden girmez:
 * - `biten`: indirim etiketi var, ürün artık indirimde değil. Alttaki ürün etiketinin fiyatı da değiştiyse yine burada
 * - `degisen`: indirim sürüyor ama indirim etiketi yanlış; ya da indirim etiketi yok ve ürün etiketinin fiyatı bugünkü değil
 */
export function rafListesi(u: RafUrunu): 'degisen' | 'biten' | null {
  if (u.indirim) return !eskiFiyatBul(u) ? 'biten' : indirimiDogru(u, u.indirim) ? null : 'degisen';
  return u.urun && u.urun.fiyat !== u.fiyat ? 'degisen' : null;
}

/** İndirimi biten ürünün alttaki ürün etiketi bugünkü fiyatı taşıyor: yeniden basmak gerekmez */
export const alttakiDuruyor = (u: RafUrunu): boolean => rafListesi(u) === 'biten' && u.urun?.fiyat === u.fiyat;

/**
 * Bugünkü fiyatla ürün etiketi basıldı (`u.urun` onun satırı): indirim etiketi raftan kalkmış sayılır mı. İndirim sürüyorsa
 * hayır, ürün etiketi onun altında durur. Panel eski fiyat göndermiyorsa yalnız hâlâ doğru olan etiket kalır
 */
export const indirimiKapatir = (u: RafUrunu): boolean => !!u.indirim && listesi(u) === null && !indirimiDogru(u, u.indirim);
