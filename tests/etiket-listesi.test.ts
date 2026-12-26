import { beforeEach, describe, expect, it } from 'vitest';
import { IS_ETIKET_EN_COK, KOPYA_EN_COK } from '@shared/etiket';
import type { EtiketUrunuDTO } from '@shared/etiket-ekrani';
import {
  basilir,
  eskiBasilir,
  etiketCikar,
  etiketEkle,
  etiketEskisi,
  etiketGonderildi,
  etiketIsiGizli,
  etiketIsiniGizle,
  etiketIstegi,
  etiketIstegiBirak,
  etiketIstegiKabul,
  etiketKopyasi,
  etiketleriEkle,
  etiketleriTamamla,
  etiketListesiniTemizle,
  etiketYaniti,
  indirimliKalmadiysaUnut,
  siganlar,
  sorulur,
  turuSecilir,
  useEtiketListesi,
  useKapatilanIs,
  yanitsizEtiketIstegi,
} from '../src/lib/etiket-listesi';

/** Etiket bas ekranının listesi: ekleme, eski fiyat sorusunun yanıtı ve baskıdan sonra kalanlar */
const al = () => useEtiketListesi.getState();
const satirlar = () => al().satirlar.map((s) => [s.productId, s.kopya]);
const indirimli = { eski: { tutar: 229_000 } } as unknown as Parameters<typeof eskiBasilir>[1];
/** Eski fiyatı panelden değil son etiketinden gelen ürün */
const sonFiyatli = { fiyat: 189_000, eski: { kaynak: 'son', tutar: 229_000 } } as EtiketUrunuDTO;

describe('kapatılan iş kartı', () => {
  const is = { id: 'x', atlanan: [], silinen: [], bilinmeyen: [{ ad: 'Urun a', kopya: 2 }] };
  const gizli = (o: Partial<Parameters<typeof etiketIsiGizli>[0]> = {}) => etiketIsiGizli({ ...is, ...o }, useKapatilanIs.getState());

  it('kapalı kalır; yeni iş ve kapatıldıktan sonra yazıcıdan etiketi silinen iş yeniden görünür', () => {
    expect(gizli()).toBe(false);
    etiketIsiniGizle(is);
    expect(gizli()).toBe(true);
    expect(gizli({ bilinmeyen: [] })).toBe(true);
    expect(gizli({ id: 'y' })).toBe(false);
    expect(gizli({ silinen: [{ productId: 'b', ad: 'Urun b', kopya: 1, eski: false, degisti: false }] })).toBe(false);
    expect(gizli({ atlanan: [{ productId: 'c', ad: 'Urun c', neden: 'degisti', gonderilen: 0, belirsiz: 1 }] })).toBe(false);
  });
});

describe('etiket listesi', () => {
  beforeEach(etiketListesiniTemizle);

  it('okutulan ürün başa gelir; listedeyse etiketi bir artar ve o da başa gelir (uzun listede görünsün)', () => {
    etiketEkle('a');
    etiketEkle('b');
    etiketEkle('a');
    expect(satirlar()).toEqual([['a', 2], ['b', 1]]);
    expect(al().secili).toBe('a');
  });

  it('satırda etiket seçimi: yanıttan önce ve indirimde olmayan üründe yok; iki indirimli ürün varken ya da satır yanıttan ayrıldıysa var', () => {
    const s = (eski: boolean | null) => ({ productId: 'a', kopya: 1, eski });
    const urun = { ...indirimli, fiyat: 189_000 } as EtiketUrunuDTO;
    const olagan = { ...urun, eski: null };
    for (const cok of [true, false]) expect([turuSecilir(s(null), urun, null, cok), turuSecilir(s(null), olagan, true, cok), turuSecilir(s(null), undefined, true, cok)]).toEqual([false, false, false]);
    for (const yanit of [true, false]) expect([turuSecilir(s(null), urun, yanit, true), turuSecilir(s(null), urun, yanit, false), turuSecilir(s(!yanit), urun, yanit, false), turuSecilir(s(yanit), urun, yanit, false)]).toEqual([true, false, true, false]);
  });

  it('etiket sayısı 1 ile üst sınır arasında kalır', () => {
    etiketEkle('a');
    etiketKopyasi('a', 0);
    expect(satirlar()).toEqual([['a', 1]]);
    etiketKopyasi('a', KOPYA_EN_COK - 1);
    expect(etiketEkle('a')).toBe('eklendi');
    // Sınırdaki ürün okutulunca eklenmediği söylenir
    expect(etiketEkle('a')).toBe('urunDolu');
    etiketKopyasi('a', KOPYA_EN_COK + 50);
    expect(satirlar()).toEqual([['a', KOPYA_EN_COK]]);
  });

  it('toplu ekleme listedeki ürüne dokunmaz; sığmayan küme hiç eklenmez', () => {
    etiketEkle('a');
    etiketKopyasi('a', 4);
    const satir = (productId: string) => ({ productId, kopya: 1, eski: null });
    expect(etiketleriEkle([satir('a'), satir('b')])).toBe(1);
    expect(satirlar()).toEqual([['b', 1], ['a', 4]]);
    expect(etiketleriEkle(Array.from({ length: IS_ETIKET_EN_COK }, (_, i) => satir(`x${i}`)))).toBeNull();
    expect(al().satirlar).toHaveLength(2);
  });

  it('işten geri gelen ürün listedeyse sayısı işinkine tamamlanır, fazlası azalmaz', () => {
    for (const id of ['a', 'b', 'c']) etiketEkle(id);
    etiketKopyasi('b', 7);
    etiketEskisi('a', true);
    const satir = (productId: string, kopya: number) => ({ productId, kopya, eski: null });
    expect(etiketleriTamamla([satir('a', 10), satir('b', 5), satir('d', 2)])).toBe(2);
    expect(satirlar()).toEqual([['a', 10], ['d', 2], ['c', 1], ['b', 7]]);
    expect(al().satirlar[0]!.eski).toBe(true);
    expect(al().secili).toBe('a');
    expect(etiketleriTamamla([satir('a', 10)])).toBe(0);
    expect(etiketleriTamamla(Array.from({ length: IS_ETIKET_EN_COK }, (_, i) => satir(`x${i}`, 1)))).toBeNull();
    expect(satirlar()).toHaveLength(4);
  });

  it('eski fiyat: yanıt bütün listeye, anahtar yalnız kendi satırına; indirimde olmayan üründe hiç basılmaz', () => {
    etiketEkle('a');
    etiketEkle('b');
    const satir = (id: string) => al().satirlar.find((s) => s.productId === id)!;
    expect(eskiBasilir(satir('a'), indirimli, al().yanit)).toBe(false);
    etiketYaniti(true);
    etiketEskisi('b', false);
    expect(eskiBasilir(satir('a'), indirimli, al().yanit)).toBe(true);
    expect(eskiBasilir(satir('b'), indirimli, al().yanit)).toBe(false);
    expect(eskiBasilir(satir('a'), { eski: null }, al().yanit)).toBe(false);
    etiketYaniti(true);
    expect(eskiBasilir(satir('b'), indirimli, al().yanit)).toBe(true);
  });

  it('eski fiyatı son etiketinden gelen ürün soruya girmez: ürün etiketi basılır, indirim etiketi satırından seçilir', () => {
    const bilgi = new Map([['a', { urun: { ...sonFiyatli, eski: { kaynak: 'panel' as const, tutar: 229_000 } } }], ['s', { urun: sonFiyatli }]]);
    etiketEkle('a');
    etiketEkle('s');
    const satir = (id: string) => al().satirlar.find((s) => s.productId === id)!;
    const basilan = () => ['a', 's'].map((id) => eskiBasilir(satir(id), bilgi.get(id)!.urun, al().yanit));
    expect(['a', 's'].map((id) => sorulur(bilgi.get(id)!.urun))).toEqual([true, false]);
    expect([sorulur(null), sorulur({ eski: null })]).toEqual([false, false]);
    etiketYaniti(true, bilgi);
    expect(basilan()).toEqual([true, false]);
    // Satırın seçimi soru yanıtlanmadan da vardır ve yanıtla değişmez
    for (const yanit of [null, true, false]) expect(turuSecilir(satir('s'), sonFiyatli, yanit, false)).toBe(true);
    etiketEskisi('s', true);
    etiketYaniti(false, bilgi);
    expect(basilan()).toEqual([false, true]);
    // Soruyu tutmaz; soru kalkınca satırın seçimi durur
    etiketCikar('a');
    indirimliKalmadiysaUnut(bilgi);
    expect(al()).toMatchObject({ yanit: null, satirlar: [{ productId: 's', eski: true }] });
  });

  it('liste boşalınca yanıt unutulur', () => {
    etiketEkle('a');
    etiketYaniti(true);
    etiketCikar('a');
    expect(al()).toEqual({ satirlar: [], yanit: null, secili: null });
  });

  it('son indirimli ürün listeden çıkınca ya da indirimi bitince yanıt unutulur: sonra okutulan indirimli ürüne yeniden sorulur', () => {
    const bilgi = (indirimdekiler: string[], ...olagan: string[]) =>
      new Map<string, { urun: EtiketUrunuDTO | null }>([...indirimdekiler, ...olagan].map((id) => [id, { urun: { fiyat: 189_000, eski: indirimdekiler.includes(id) ? { tutar: 229_000 } : null } as EtiketUrunuDTO }]));
    etiketEkle('duz');
    etiketEkle('a');
    etiketYaniti(true);
    etiketEskisi('duz', true);
    indirimliKalmadiysaUnut(bilgi(['a'], 'duz'));
    expect(al().yanit).toBe(true);
    // Bilgisi gelmemiş satır indirimli olabilir: beklenir
    etiketCikar('a');
    etiketEkle('b');
    indirimliKalmadiysaUnut(bilgi([], 'duz'));
    expect(al().yanit).toBe(true);
    etiketCikar('b');
    indirimliKalmadiysaUnut(bilgi(['a'], 'duz'));
    expect(al()).toMatchObject({ yanit: null, satirlar: [{ productId: 'duz', kopya: 1, eski: null }] });
    // Üründe indirim bitti; fiyatı olmayan ve satıştan kalkan ürün basılmadığından soruyu tutmaz
    etiketEkle('a');
    etiketYaniti(false);
    indirimliKalmadiysaUnut(bilgi([], 'duz').set('a', { urun: null }));
    expect(al().yanit).toBeNull();
    // Unutacak bir şey yoksa liste değişmez (ekran yeniden çizilmez)
    const once = al();
    indirimliKalmadiysaUnut(bilgi([], 'duz', 'a'));
    expect(al()).toBe(once);
  });

  it('yazıcıya giden satırlar düşer; istek sürerken okutulan kalır ve ona soru yeniden sorulur', () => {
    etiketEkle('a');
    etiketEkle('b');
    etiketYaniti(true);
    etiketEskisi('a', true);
    const giden = al().satirlar.map(({ productId, kopya }) => ({ productId, kopya }));
    etiketEkle('a');
    etiketEkle('c');
    etiketGonderildi(giden);
    expect(al().satirlar).toEqual([
      { productId: 'c', kopya: 1, eski: null },
      { productId: 'a', kopya: 1, eski: null },
    ]);
    expect(al().yanit).toBeNull();
  });

  it('yanıtı kaybolan istek listeyle kalır: iş görününce satırları düşer, aynı liste aynı kimlikle gider', () => {
    etiketEkle('a');
    const giden = [{ productId: 'a', kopya: 1 }];
    const id = etiketIstegi('govde', giden);
    expect(etiketIstegi('govde', giden)).toBe(id);
    expect(yanitsizEtiketIstegi()).toBe(id);
    // Ekrandan çıkılıp dönüldü, bu arada yeni ürün okutuldu
    etiketEkle('b');
    expect(etiketIstegiKabul('baska-is')).toBe(false);
    expect(etiketIstegiKabul(id)).toBe(true);
    expect(satirlar()).toEqual([['b', 1]]);
    expect(yanitsizEtiketIstegi()).toBeNull();
    expect(etiketIstegiKabul(id)).toBe(false);
    expect(etiketIstegi('govde', giden)).not.toBe(id);
  });

  it('raf listesinden doğrudan basılan ürünler basılacaklar listesini ve yanıtını bozmaz', () => {
    etiketEkle('a');
    etiketYaniti(true);
    const id = etiketIstegi('raf', []);
    expect(etiketIstegiKabul(id)).toBe(true);
    expect([satirlar(), al().yanit, yanitsizEtiketIstegi()]).toEqual([[['a', 1]], true, null]);
  });

  it('raf listesinde bir işe sığan ilk ürünler seçili gelir', () => {
    const u = (kopya: number) => ({ kopya });
    expect(siganlar([])).toEqual([]);
    expect(siganlar([u(1), u(3)])).toEqual([u(1), u(3)]);
    // Sığmayanda durulur: seçim listenin başından kesintisiz
    expect(siganlar([u(IS_ETIKET_EN_COK - 1), u(2), u(1)])).toEqual([u(IS_ETIKET_EN_COK - 1)]);
    expect(siganlar(Array.from({ length: IS_ETIKET_EN_COK + 5 }, () => u(1)))).toHaveLength(IS_ETIKET_EN_COK);
  });

  it('istek reddedilince, liste değişince ve temizlenince kimlik yeniden kullanılmaz', () => {
    const giden = [{ productId: 'a', kopya: 1 }];
    etiketEkle('a');
    const ilk = etiketIstegi('govde', giden);
    etiketIstegiBirak();
    const ikinci = etiketIstegi('govde', giden);
    expect(ikinci).not.toBe(ilk);
    expect(etiketIstegi('baska', giden)).not.toBe(ikinci);
    // Temizlenen listenin işi sonradan görünse de yeni okutulan ürün düşmez
    const son = etiketIstegi('govde', giden);
    etiketListesiniTemizle();
    etiketEkle('a');
    expect(etiketIstegiKabul(son)).toBe(false);
    expect(satirlar()).toEqual([['a', 1]]);
  });

  it('fiyatsız ve satışta olmayan ürün basılmaz', () => {
    expect(basilir(null)).toBe(false);
    expect(basilir({ fiyat: 0 } as Parameters<typeof basilir>[0])).toBe(false);
    expect(basilir({ fiyat: 100 } as Parameters<typeof basilir>[0])).toBe(true);
  });
});
