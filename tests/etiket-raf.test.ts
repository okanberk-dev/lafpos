import { describe, expect, it } from 'vitest';
import { alttakiDuruyor, eskiFiyatBul, indirimiKapatir, kalaniEskidi, type RafKalani, type RafKaydi, rafListesi, type RafUrunu } from '@shared/etiket-raf';

/**
 * Raftaki etiketlerin kuralları (shared/etiket-raf.ts): üstü çizilecek eski fiyat, "Fiyatı değişenler", "İndirimi bitenler",
 * alttaki etiketin durup durmadığı. Listelerde yalnız fiyatlara bakılır; tarih yalnız son etiketten gelen eski fiyatta sayılır.
 * Tutarlar kuruş
 */

const SAAT = 3_600_000;
const SIMDI = 100 * SAAT;
/** `yas`: etiketin rafta olduğu süre */
const urunEtiketi = (fiyat: number, kopya = 2, yas = 48 * SAAT): RafKaydi => ({ fiyat, eski: null, kaynak: null, kopya, at: SIMDI - yas });
const indirim = (fiyat: number, eski: number, kaynak: 'panel' | 'son' = 'panel', kopya = 3): RafKaydi => ({ fiyat, eski, kaynak, kopya, at: SIMDI });
/** `liste`: panelin liste fiyatı, ham (satış fiyatından büyük olmayabilir) */
const u = (fiyat: number, liste: number | null, urun: RafKaydi | null = null, ind: RafKaydi | null = null): RafUrunu => ({ fiyat, liste, urun, indirim: ind, simdi: SIMDI });

describe('üstü çizilecek eski fiyat', () => {
  it('panelin liste fiyatı ilk kaynaktır; satış fiyatından büyük değilse yoktur', () => {
    expect(eskiFiyatBul(u(80, 100, urunEtiketi(95), indirim(80, 90, 'son')))).toEqual({ kaynak: 'panel', tutar: 100 });
    expect(eskiFiyatBul(u(100, 100))).toBeNull();
    expect(eskiFiyatBul(u(100, 90))).toBeNull();
    expect(eskiFiyatBul(u(100, null))).toBeNull();
  });
  it('panel göndermiyorsa ürün etiketinin fiyatı, bugünkünden büyükse', () => {
    expect(eskiFiyatBul(u(80, null, urunEtiketi(100)))).toEqual({ kaynak: 'son', tutar: 100 });
    expect(eskiFiyatBul(u(100, null, urunEtiketi(100)))).toBeNull();
    expect(eskiFiyatBul(u(120, null, urunEtiketi(100)))).toBeNull();
  });
  it('o etiket gerçekten basılmış ve en az 24 saattir rafta olmalı: yanlış yazılıp düzeltilen fiyat "eski fiyat" olmaz', () => {
    // Temel satırı: AsilPOS basmadı, rafta ne yazdığı bilinmiyor
    expect(eskiFiyatBul(u(80, null, urunEtiketi(100, 0)))).toBeNull();
    expect(eskiFiyatBul(u(80, null, urunEtiketi(100, 1, 24 * SAAT)))).toEqual({ kaynak: 'son', tutar: 100 });
    expect(eskiFiyatBul(u(80, null, urunEtiketi(100, 1, 24 * SAAT - 1)))).toBeNull();
    // Kasanın saati geri alındı
    expect(eskiFiyatBul(u(80, null, urunEtiketi(100, 1, -SAAT)))).toBeNull();
    // Panelin liste fiyatı etiketin yaşına bakmaz
    expect(eskiFiyatBul(u(80, 90, urunEtiketi(100, 1, 0)))).toEqual({ kaynak: 'panel', tutar: 90 });
  });
  it('yoksa aynı fiyatla basılmış indirim etiketininki: aynı etiket ikinci kez basılabilir', () => {
    expect(eskiFiyatBul(u(80, null, urunEtiketi(80), indirim(80, 100, 'son')))).toEqual({ kaynak: 'son', tutar: 100 });
    expect(eskiFiyatBul(u(80, null, null, indirim(80, 100, 'son')))).toEqual({ kaynak: 'son', tutar: 100 });
    // Fiyat o etiketten beri değişti: eski fiyat bilinmiyor
    expect(eskiFiyatBul(u(70, null, null, indirim(80, 100, 'son')))).toBeNull();
    expect(eskiFiyatBul(u(100, null, urunEtiketi(100), indirim(80, 100, 'son')))).toBeNull();
    // Panelin geri çektiği liste fiyatı etiketten geri gelmez
    expect(eskiFiyatBul(u(80, null, urunEtiketi(80), indirim(80, 100)))).toBeNull();
  });
});

describe('listeler', () => {
  it('hiç etiketi olmayan ve etiketi doğru olan ürün hiçbir listede yok', () => {
    expect(rafListesi(u(100, null))).toBeNull();
    expect(rafListesi(u(80, 100))).toBeNull();
    expect(rafListesi(u(100, null, urunEtiketi(100)))).toBeNull();
    // İndirim sürerken alınan temel
    expect(rafListesi(u(80, 100, urunEtiketi(80, 0)))).toBeNull();
  });
  it('indirim başladı: etiketi basılana dek fiyatı değişenlerde, doğru indirim etiketi basılınca değil', () => {
    expect(rafListesi(u(80, 100, urunEtiketi(100)))).toBe('degisen');
    expect(rafListesi(u(80, 100, urunEtiketi(100), indirim(80, 100)))).toBeNull();
    // Panel liste fiyatı göndermiyor
    expect(rafListesi(u(80, null, urunEtiketi(100)))).toBe('degisen');
    expect(rafListesi(u(80, null, urunEtiketi(100), indirim(80, 100, 'son')))).toBeNull();
  });
  it('indirimli fiyat ya da liste fiyatı değişti: indirim etiketi yanlış, indirim sürüyor', () => {
    expect(rafListesi(u(70, 100, urunEtiketi(100), indirim(80, 100)))).toBe('degisen');
    expect(rafListesi(u(80, 110, urunEtiketi(100), indirim(80, 100)))).toBe('degisen');
    // Altındaki ürün etiketi bugünkü fiyatla basılmış olsa da
    expect(rafListesi(u(70, 100, urunEtiketi(70), indirim(80, 100)))).toBe('degisen');
    expect(rafListesi(u(70, null, urunEtiketi(100), indirim(80, 100, 'son')))).toBe('degisen');
    // Panel sonradan başka bir liste fiyatı göndermeye başladı
    expect(rafListesi(u(80, 120, urunEtiketi(100), indirim(80, 100, 'son')))).toBe('degisen');
    expect(rafListesi(u(80, 100, urunEtiketi(100), indirim(80, 100, 'son')))).toBeNull();
  });
  it('panel liste fiyatını kaldırdı, satış fiyatı aynı: indirim etiketi yanlış; alttaki etiket bugünkü fiyatlaysa indirim bitmiştir', () => {
    expect(rafListesi(u(80, null, urunEtiketi(100), indirim(80, 100)))).toBe('degisen');
    const duran = u(80, null, urunEtiketi(80), indirim(80, 100));
    expect([rafListesi(duran), alttakiDuruyor(duran)]).toEqual(['biten', true]);
    expect(rafListesi(u(80, null, null, indirim(80, 100)))).toBe('biten');
    // Alttaki etiketin fiyatı eski fiyat sayılmıyor (basılmadı ya da yeni): üstü çizilecek fiyat kalmadı
    for (const e of [urunEtiketi(100, 0), urunEtiketi(100, 2, SAAT)]) expect(rafListesi(u(80, null, e, indirim(80, 100)))).toBe('biten');
  });
  it('indirim bitti: yalnız indirimi bitenlerde; alttaki etiket yalnız fiyatı bugünküyse durur', () => {
    const dondu = u(100, null, urunEtiketi(100), indirim(80, 100));
    expect([rafListesi(dondu), alttakiDuruyor(dondu)]).toEqual(['biten', true]);
    const zamli = u(130, null, urunEtiketi(100), indirim(80, 100));
    expect([rafListesi(zamli), alttakiDuruyor(zamli)]).toEqual(['biten', false]);
    // Liste fiyatı satış fiyatına eşit kaldı
    expect(rafListesi(u(100, 100, urunEtiketi(100), indirim(80, 100)))).toBe('biten');
    const etiketsiz = u(100, null, null, indirim(80, 100, 'son'));
    expect([rafListesi(etiketsiz), alttakiDuruyor(etiketsiz)]).toEqual(['biten', false]);
  });
  it('indirim sürerken alınan temel indirimli fiyatı taşır: altta ne olduğu bilinmez, alttaki etiket duruyor denmez', () => {
    const kalici = u(80, null, urunEtiketi(80, 0), indirim(80, 100));
    expect([rafListesi(kalici), alttakiDuruyor(kalici)]).toEqual(['biten', false]);
    // Temel indirimden önceki fiyatla alındıysa alttaki etiket bilinir
    expect(alttakiDuruyor(u(100, null, urunEtiketi(100, 0), indirim(80, 100)))).toBe(true);
  });
  it('indirim etiketi olmayan ürünün fiyatı ürün etiketindekinden başka: zam da indirim de', () => {
    expect(rafListesi(u(120, null, urunEtiketi(100, 0)))).toBe('degisen');
    expect(rafListesi(u(90, null, urunEtiketi(100)))).toBe('degisen');
    // Fiyat eskisine döndü: rafta doğru etiket var
    expect(rafListesi(u(100, null, urunEtiketi(100)))).toBeNull();
  });
});

describe('yarıda kalan işin yenilemediği etiketler', () => {
  const kalan = (o: Partial<RafKalani>): RafKalani => ({ tur: 'urun', fiyat: 100, eski: null, kaynak: null, kopya: 7, ...o });
  it('son etiketi doğru olan ürün, kalanlar yanlışsa fiyatı değişenlerdedir; fiyat onlarınkine dönünce değil', () => {
    expect(rafListesi({ ...u(80, null, urunEtiketi(80)), kalan: kalan({}) })).toBe('degisen');
    expect(kalaniEskidi({ ...u(100, null, urunEtiketi(80)), kalan: kalan({}) })).toBe(false);
    expect(kalaniEskidi(u(80, null, urunEtiketi(80)))).toBe(false);
  });
  it('indirim etiketi kaldıysa iki tutarına da bakılır', () => {
    const k = kalan({ tur: 'indirim', fiyat: 80, eski: 100, kaynak: 'panel' });
    expect(rafListesi({ ...u(80, 120, urunEtiketi(130), indirim(80, 120)), kalan: k })).toBe('degisen');
    expect(kalaniEskidi({ ...u(80, 100, urunEtiketi(130), indirim(80, 120)), kalan: k })).toBe(false);
  });
  it('karışık kalan hiçbir fiyatta doğru sayılmaz; altta yanlış etiket olabilir, "duruyor" denmez', () => {
    const k = kalan({ karisik: true });
    expect(rafListesi({ ...u(100, null, urunEtiketi(100)), kalan: k })).toBe('degisen');
    const bitti = u(100, null, urunEtiketi(100), indirim(80, 100));
    expect([alttakiDuruyor({ ...bitti, kalan: kalan({}) }), alttakiDuruyor({ ...bitti, kalan: k })]).toEqual([true, false]);
  });
});

describe('ürün etiketi basılınca indirim etiketi', () => {
  it('indirim bittiyse kapanır, sürüyorsa kalır: ikisi de rafta', () => {
    expect(indirimiKapatir(u(100, null, urunEtiketi(100), indirim(80, 100)))).toBe(true);
    expect(indirimiKapatir(u(80, 100, urunEtiketi(80), indirim(80, 100)))).toBe(false);
    // İndirim sürüyor ama raftaki indirim etiketi eski fiyatlı: satır kalır, yenisi basılana dek listelenir
    expect(indirimiKapatir(u(70, 100, urunEtiketi(70), indirim(80, 100)))).toBe(false);
  });
  it('panel eski fiyat göndermiyorsa kapanır, etiketin tutarları bugünküyle aynı olsa da: yoksa ürün listeden hiç düşmezdi', () => {
    expect(indirimiKapatir(u(80, null, urunEtiketi(80), indirim(80, 100)))).toBe(true);
    expect(indirimiKapatir(u(80, null, urunEtiketi(80), indirim(80, 100, 'son')))).toBe(true);
    expect(indirimiKapatir(u(70, null, urunEtiketi(70), indirim(80, 100, 'son')))).toBe(true);
    expect(indirimiKapatir(u(100, null, urunEtiketi(100)))).toBe(false);
  });
});
