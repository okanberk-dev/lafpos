import { beforeEach, describe, expect, it } from 'vitest';
import { IS_ETIKET_EN_COK, KOPYA_EN_COK } from '@shared/etiket';
import type { EtiketSayisi, EtiketUrunuDTO } from '@shared/etiket-ekrani';
import { endSession } from '../src/lib/sessionEnd';
import {
  basilir,
  belgeUrunleriEkle,
  doldurulacaklar,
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
  etiketSayiModu,
  etiketSayildi,
  etiketSayilariKoy,
  etiketYaniti,
  indirimliKalmadiysaUnut,
  siganlar,
  sayilmali,
  sayisiStoktan,
  sorulur,
  stokSayilariniUnut,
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
  const gizli = (o: Partial<Parameters<typeof etiketIsiGizli>[0]> = {}) => etiketIsiGizli({ id: 'x', kayipIsareti: 'k1', ...o }, useKapatilanIs.getState());

  it('kapalı kalır; yeni iş ve kapatıldıktan sonra bir kaybı daha olan iş yeniden görünür', () => {
    expect(gizli()).toBe(false);
    etiketIsiniGizle({ id: 'x', kayipIsareti: 'k1' });
    expect(gizli()).toBe(true);
    expect(gizli({ id: 'y' })).toBe(false);
    expect(gizli({ kayipIsareti: 'k2' })).toBe(false);
    etiketIsiniGizle({ id: 'x' });
    expect(gizli({ kayipIsareti: undefined })).toBe(true);
    expect(gizli()).toBe(false);
  });

  it('oturum kapanınca sıradaki kişi kartı yeniden görür', () => {
    etiketIsiniGizle({ id: 'x', kayipIsareti: 'k1' });
    endSession();
    expect(gizli()).toBe(false);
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

describe('etiket sayısı satış alanından ya da belgeden', () => {
  beforeEach(etiketListesiniTemizle);
  const sayi = (adet: number, kopya = adet, not: EtiketSayisi['not'] = null): EtiketSayisi => ({ adet, kopya, not });
  const satir = (id: string) => al().satirlar.find((s) => s.productId === id)!;
  const doldur = (o: Record<string, EtiketSayisi>) => {
    etiketSayiModu('raf');
    etiketSayilariKoy(o);
  };

  it('varsayılan 1: seçilmedikçe doldurulacak satır yok; seçilince bütün satırlar bir kez dolar', () => {
    etiketEkle('a');
    etiketEkle('b');
    expect([al().mod, doldurulacaklar(al())]).toEqual([undefined, []]);
    etiketSayiModu('raf');
    expect(doldurulacaklar(al())).toEqual(['b', 'a']);
    etiketSayilariKoy({ a: sayi(37), b: sayi(0, 1, 'sifir') });
    expect(satirlar()).toEqual([['b', 1], ['a', 37]]);
    expect(doldurulacaklar(al())).toEqual([]);
    // İkinci yanıt (satış oldu) dolan satırı değiştirmez
    etiketSayilariKoy({ a: sayi(36) });
    expect(satir('a')).toMatchObject({ kopya: 37, dolu: { adet: 37 } });
    expect([sayisiStoktan(satir('a')), sayisiStoktan(satir('b'))]).toEqual([true, true]);
  });

  it('elle değişen sayı ezilmez; o sırada yanıtı gelmemiş olsa da', () => {
    for (const id of ['a', 'b', 'c']) etiketEkle(id);
    etiketKopyasi('a', 5);
    // Kutudan çıkılınca aynı sayı yeniden yazılır: elle değişmiş sayılmaz
    etiketKopyasi('b', 1);
    etiketSayiModu('raf');
    expect(doldurulacaklar(al())).toEqual(['c', 'b']);
    etiketKopyasi('c', 4);
    etiketSayilariKoy({ a: sayi(20), b: sayi(20), c: sayi(20) });
    expect(satirlar()).toEqual([['c', 4], ['b', 20], ['a', 5]]);
    // Dolduktan sonra değişen de: yanlışlıkla 1'e dönmez, stoktan geldiği unutulmaz
    etiketKopyasi('b', 18);
    etiketSayiModu(undefined);
    expect(satirlar()).toEqual([['c', 4], ['b', 18], ['a', 5]]);
    expect([sayisiStoktan(satir('b')), sayisiStoktan(satir('a'))]).toEqual([true, false]);
  });

  it('1 etikete dönünce dolan satır önceki sayısına döner', () => {
    etiketEkle('a');
    etiketleriTamamla([{ productId: 'r', kopya: 3, eski: null }]);
    doldur({ a: sayi(12), r: sayi(9) });
    expect(satirlar()).toEqual([['r', 9], ['a', 12]]);
    etiketSayiModu(undefined);
    expect(satirlar()).toEqual([['r', 3], ['a', 1]]);
    expect(al().satirlar.some(sayisiStoktan)).toBe(false);
  });

  it('seçimden sonra eklenen ürün de dolar; yeniden okutulan bir artar', () => {
    etiketEkle('a');
    doldur({ a: sayi(12) });
    etiketEkle('b');
    expect(doldurulacaklar(al())).toEqual(['b']);
    etiketSayilariKoy({ b: sayi(2) });
    etiketEkle('b');
    expect(satirlar()).toEqual([['b', 3], ['a', 12]]);
  });

  it('seçim hatırlanmaz: yeni liste 1 ile başlar', () => {
    etiketEkle('a');
    doldur({ a: sayi(12) });
    etiketGonderildi([{ productId: 'a', kopya: 12 }]);
    expect(al().mod).toBeUndefined();
    etiketEkle('a');
    expect(satirlar()).toEqual([['a', 1]]);
    doldur({ a: sayi(12) });
    etiketCikar('a');
    expect(al().mod).toBeUndefined();
    etiketEkle('a');
    doldur({ a: sayi(12) });
    etiketListesiniTemizle();
    expect(al().mod).toBeUndefined();
  });

  it('önceki işten geri gelen ürünün sayısı kalır (kalan etiketler); stoktan geldiği taşınır', () => {
    etiketEkle('a');
    doldur({ a: sayi(12) });
    etiketleriTamamla([{ productId: 'k', kopya: 7, eski: null, elle: true, stoktan: true }]);
    expect(doldurulacaklar(al())).toEqual([]);
    expect(satir('k')).toMatchObject({ kopya: 7 });
    expect(sayisiStoktan(satir('k'))).toBe(true);
  });

  it('belgenin ürünleri 1 etiketle başa gelir; listedeki ürün sayısını korur; gelen adet kadar seçilebilir', () => {
    etiketEkle('eski');
    etiketEkle('b');
    etiketKopyasi('b', 4);
    expect(belgeUrunleriEkle([{ productId: 'a', gelen: sayi(24) }, { productId: 'b', gelen: sayi(6) }, { productId: 'k', gelen: sayi(48, 1, 'olculu') }])).toBe(3);
    expect(satirlar()).toEqual([['a', 1], ['b', 4], ['k', 1], ['eski', 1]]);
    expect([satir('a').gelen, al().secili, al().mod]).toEqual([sayi(24), 'a', undefined]);
    etiketSayiModu('gelen');
    expect(satirlar()).toEqual([['a', 24], ['b', 4], ['k', 1], ['eski', 1]]);
    expect(doldurulacaklar(al())).toEqual([]);
    // Satış alanındakine geçince dolan satırlar yeniden sorulur
    etiketSayiModu('raf');
    expect(satirlar()).toEqual([['a', 1], ['b', 4], ['k', 1], ['eski', 1]]);
    expect(doldurulacaklar(al())).toEqual(['a', 'k', 'eski']);
    etiketSayilariKoy({ a: sayi(30), k: sayi(48, 1, 'olculu'), eski: sayi(2) });
    etiketSayiModu('gelen');
    expect(satirlar()).toEqual([['a', 24], ['b', 4], ['k', 1], ['eski', 1]]);
    // İkinci belge: seçim 1'e döner, gelen adet yalnız son belgeninki
    expect(belgeUrunleriEkle([{ productId: 'z', gelen: sayi(2) }])).toBe(1);
    expect(satirlar()).toEqual([['z', 1], ['a', 1], ['b', 4], ['k', 1], ['eski', 1]]);
    expect(al().satirlar.filter((s) => s.gelen).map((s) => s.productId)).toEqual(['z']);
    expect(belgeUrunleriEkle(Array.from({ length: IS_ETIKET_EN_COK }, (_, i) => ({ productId: `x${i}`, gelen: sayi(1) })))).toBeNull();
    expect(satirlar()).toHaveLength(5);
  });

  it('oturum kapanınca (ortak kasada sıradaki kişi) stoktan gelen sayılar listede kalmaz, ürünler kalır', () => {
    etiketEkle('elle');
    etiketKopyasi('elle', 3);
    belgeUrunleriEkle([{ productId: 'a', gelen: sayi(24) }]);
    doldur({ a: sayi(30) });
    etiketKopyasi('a', 29);
    etiketleriTamamla([{ productId: 'is', kopya: 9, eski: null, elle: true, stoktan: true }]);
    endSession();
    expect(satirlar()).toEqual([['is', 1], ['a', 1], ['elle', 3]]);
    expect(al().mod).toBeUndefined();
    expect(JSON.stringify(al().satirlar)).not.toMatch(/24|29|30|9/);
    // Değişecek bir şey yoksa ekran yeniden çizilmez
    const once = al();
    stokSayilariniUnut();
    expect(al()).toBe(once);
  });
});

describe('sayısı kişiye gizli ürün (raftaki etiketi stoktan sayıyla basılmış)', () => {
  beforeEach(etiketListesiniTemizle);
  const gizli = { sayiGizli: true } as EtiketUrunuDTO;
  const satir = (id: string) => al().satirlar.find((s) => s.productId === id)!;

  it('kişi sayı yazana dek bekler; yazılan 1 de sayıdır, okutmak sayı yerine geçmez, silinen sayı geri ister', () => {
    etiketEkle('a');
    expect([sayilmali(satir('a'), gizli), sayilmali(satir('a'), {} as EtiketUrunuDTO), sayilmali(satir('a'), null)]).toEqual([true, false, false]);
    etiketEkle('a');
    etiketKopyasi('a', 4);
    expect(sayilmali(satir('a'), gizli)).toBe(true);
    etiketSayildi('a', 1);
    expect([sayilmali(satir('a'), gizli), satir('a')]).toEqual([false, { productId: 'a', kopya: 1, eski: null, elle: true, sayildi: true }]);
    etiketSayildi('a', 7);
    etiketEkle('a');
    expect([sayilmali(satir('a'), gizli), satir('a').kopya]).toEqual([false, 8]);
    etiketSayildi('a', null);
    expect([sayilmali(satir('a'), gizli), satir('a')]).toEqual([true, { productId: 'a', kopya: 1, eski: null }]);
  });

  it('raf listesinde yazılan sayı listedeki satırın yerine geçer, küçük olsa da; sıradaki kişi yeniden yazar', () => {
    etiketEkle('a');
    etiketKopyasi('a', 9);
    expect(etiketleriTamamla([{ productId: 'a', kopya: 5, eski: null, elle: true, sayildi: true }])).toBe(1);
    expect([satir('a').kopya, sayilmali(satir('a'), gizli)]).toEqual([5, false]);
    endSession();
    expect(sayilmali(satir('a'), gizli)).toBe(true);
  });

  it('raf listesi açılınca sayısı yazılmamış ürün işaretli gelmez', () => {
    const liste = [{ id: 'a', kopya: 3 }, { id: 'b', kopya: 0 }, { id: 'c', kopya: 2 }];
    expect(siganlar(liste).map((x) => x.id)).toEqual(['a', 'c']);
  });
});
