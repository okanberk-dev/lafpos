import { describe, expect, it } from 'vitest';
import { alttakiDuruyor, eskiFiyatBul, type KalanGrubu, rafaAsilan, type RafKaydi, rafListesi, type RafUrunu, yenilenecekler } from '@shared/etiket-raf';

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
  const GUN = 24 * 3_600_000;
  const kalan = (o: Partial<KalanGrubu>, son: 'urun' | 'indirim' = 'urun') => ({ son, gruplar: [{ tur: 'urun' as const, fiyat: 100, eski: null, kaynak: null, kopya: 7, ...o }] });
  it('son etiketi doğru olan ürün, kalanlar yanlışsa fiyatı değişenlerdedir; fiyat onlarınkine dönünce kalanlar sayılmaz', () => {
    expect(rafListesi({ ...u(80, null, urunEtiketi(80)), kalan: kalan({}) })).toBe('degisen');
    expect(yenilenecekler({ ...u(100, null, urunEtiketi(80)), kalan: kalan({}) }).map((x) => x.fiyat)).toEqual([80]);
  });
  it('indirim etiketi kaldıysa iki tutarına da bakılır', () => {
    const k = kalan({ tur: 'indirim', fiyat: 80, eski: 100, kaynak: 'panel' }, 'indirim');
    expect(rafListesi({ ...u(80, 120, urunEtiketi(130), indirim(80, 120)), kalan: k })).toBe('degisen');
    expect(yenilenecekler({ ...u(80, 100, urunEtiketi(130), indirim(80, 120)), kalan: k }).map((x) => x.eski)).toEqual([120]);
  });
  it('karışık kalan hiçbir fiyatta doğru sayılmaz; altta yanlış etiket olabilir, "duruyor" denmez', () => {
    const k = kalan({ karisik: true });
    expect(rafListesi({ ...u(100, null, urunEtiketi(100)), kalan: k })).toBe('degisen');
    const bitti = u(100, null, urunEtiketi(100), indirim(80, 100));
    expect([alttakiDuruyor({ ...bitti, kalan: kalan({}, 'indirim') }), alttakiDuruyor({ ...bitti, kalan: { ...k, son: 'indirim' } })]).toEqual([true, false]);
  });

  /**
   * Rafın kendisi: yerlerin her birinde görünen etiket. Kişi listenin önerdiği kadar basar, yenileri önce yanlış olanların yerine
   * asar; iş öbek öbek gider, yarıda durabilir, sürerken fiyat değişebilir
   */
  it('rastgele raf: yanlış etiketi olan ürün hep listede, önerilen sayı yanlışların hepsine yeter; hepsi yenilenince düşer', () => {
    let tohum = 7;
    const sec = (n: number) => (tohum = (tohum * 48_271) % 2_147_483_647) % n;
    for (let tur = 0; tur < 10_000; tur++) {
      const yer = 1 + sec(12);
      let fiyat = 100;
      let liste: number | null = null;
      let simdi = GUN;
      // Yarısında raftaki etiketler bu kasadan basılmamıştır: sayıları bilinmez, ilk işte kişi sayar
      let sayili = sec(2) === 0;
      let s: Pick<RafUrunu, 'urun' | 'indirim' | 'kalan'> = { urun: { fiyat, eski: null, kaynak: null, kopya: sayili ? yer : 0, at: 0 }, indirim: null };
      const raf: { tur: 'urun' | 'indirim'; fiyat: number; eski: number | null; kaynak: 'panel' | 'son' | null }[] = Array.from({ length: yer }, () => ({ tur: 'urun', fiyat, eski: null, kaynak: null }));
      const simdiki = (): RafUrunu => ({ ...s, fiyat, liste, simdi });
      const yanlis = (x: (typeof raf)[number], f = fiyat, l = liste) => x.fiyat !== f || (x.tur === 'indirim' && !(x.eski === l || (l === null && x.kaynak === 'son')));
      const yanlislar = () => raf.filter((x) => yanlis(x)).length;
      const degistir = (indirimde = sec(3) === 0) => {
        fiyat = [80, 90, 100, 110][sec(4)]!;
        liste = indirimde ? fiyat + 10 * (1 + sec(2)) : null;
      };
      const oneri = () => yenilenecekler(simdiki()).reduce((n, x) => n + x.kopya, 0);
      const iz: string[] = [];
      const ozet = () => `tohum ${tur}: ${iz.join(', ')} | raf ${JSON.stringify(raf.map((x) => `${x.fiyat}/${x.eski ?? ''}`))} | kayıt ${JSON.stringify(s)} | ${fiyat}/${liste}`;
      const denetle = () => sayili && expect(oneri(), ozet()).toBeGreaterThanOrEqual(yanlislar());
      for (let adim = 0; adim < 12; adim++) {
        simdi += 2 * GUN;
        if (sec(2)) degistir();
        denetle();
        const once = simdiki();
        const ad = rafListesi(once);
        const eskisi = eskiFiyatBul(once);
        // İndirimi süren üründe arada ürün etiketi de basılır
        const e = eskisi && sec(5) ? { tur: 'indirim' as const, fiyat, eski: eskisi.tutar, kaynak: eskisi.kaynak } : { tur: 'urun' as const, fiyat, eski: null, kaynak: null };
        if (!ad) {
          // Rafı doğru ürünün yırtılan etiketi: aynısı basılıp onun yerine asılır
          const e = raf[sec(yer)]!;
          const [satir, kopya] = [once[e.tur], 1 + sec(3)];
          // İndirim etiketi kayıtlı ürüne basılan ürün etiketi indirimi bitirir (aşağıda), tam yarıda kalan kadar basılan da onu
          // tamamlar: ikisi yırtılanın yenisi sayılmaz
          if (once.kalan?.gruplar.some((x) => x.kopya === kopya)) continue;
          if (!sayili || !satir || satir.fiyat !== e.fiyat || satir.eski !== e.eski || (e.tur === 'urun' && once.indirim && !once.kalan)) continue;
          const r = rafaAsilan(once, { ...e, kopya, adet: kopya, kalan: 0 });
          s = { ...s, kalan: r.kalan, [e.tur]: { ...satir, kaynak: e.kaynak, kopya: r.kopya }, ...(r.indirimKapanir ? { indirim: null } : {}) };
          iz.push(`yırtılan ${e.tur} ${e.fiyat}/${e.eski} ${kopya}`);
          continue;
        }
        const n = Math.max(1, sayili ? oneri() : Math.max(oneri(), yanlislar()));
        const dur = sec(3) ? n : sec(n + 1);
        iz.push(`${fiyat}/${liste} ${e.tur} ${n} (${dur})`);
        const eskiydi = ((f, l) => (x: (typeof raf)[number]) => yanlis(x, f, l))(fiyat, liste);
        for (let giden = 0; giden < dur; ) {
          const adet = Math.min(dur - giden, 1 + sec(5));
          // Fiyat etiketler yazıcıya giderken değişti: etiketler geçersizdir, asılmış da olabilir; satır orada biter
          if (sec(12) === 0) degistir(liste !== null);
          const v = simdiki();
          const gecersiz = yanlis(e);
          const asilir = !gecersiz || sec(2) === 0;
          giden += adet;
          const r = rafaAsilan(v, { ...e, kopya: giden, adet, kalan: n - giden });
          const satir = v[e.tur];
          s = { ...s, kalan: r.kalan, [e.tur]: { ...e, kopya: r.kopya, at: satir?.fiyat === e.fiyat && satir.eski === e.eski ? satir.at : simdi } };
          const altta = e.tur === 'urun' && v.liste !== null;
          // Yanlışlar önce, artanlar başka etiketlerin yerine; indirimi süren üründe ürün etiketi indirim etiketinin yerine geçmez
          for (let k = 0; asilir && k < adet; k++) {
            const yerler = raf.map((x, sira) => ({ x, sira })).filter(({ x }) => !(altta && x.tur === 'indirim'));
            const ayni = (x: (typeof raf)[number]) => x.tur === e.tur && x.fiyat === e.fiyat && x.eski === e.eski;
            const bos = yerler.find(({ x }) => eskiydi(x)) ?? yerler.find(({ x }) => !ayni(x)) ?? yerler[0];
            if (bos) raf[bos.sira] = e;
          }
          if (r.indirimKapanir) s = { ...s, indirim: null };
          if (gecersiz) break;
        }
        // Aynı tutarlı etiketler birbirinden ayrılmaz: eski fiyatın kaynağı son basılanınkidir
        if (dur) raf.forEach((x, k) => x.tur === e.tur && x.fiyat === e.fiyat && x.eski === e.eski && (raf[k] = e));
        if (dur) sayili = true;
        if (!sayili) continue;
        denetle();
        if (dur === n && e.tur === 'indirim' && !yanlis(e) && fiyat === e.fiyat && liste === once.liste) expect(rafListesi(simdiki()), ozet()).toBe(null);
      }
    }
  });
});

describe('ürün etiketi basılınca indirim etiketi', () => {
  const kapanir = (x: RafUrunu, kalan = 0) => rafaAsilan(x, { tur: 'urun', fiyat: x.fiyat, eski: null, kaynak: null, kopya: 1, adet: 1, kalan }).indirimKapanir;
  it('indirim bittiyse kapanır, sürüyorsa kalır: ikisi de rafta', () => {
    expect(kapanir(u(100, null, urunEtiketi(100), indirim(80, 100)))).toBe(true);
    expect(kapanir(u(80, 100, urunEtiketi(80), indirim(80, 100)))).toBe(false);
    // İndirim sürüyor ama raftaki indirim etiketi eski fiyatlı: satır kalır, yenisi basılana dek listelenir
    expect(kapanir(u(70, 100, urunEtiketi(70), indirim(80, 100)))).toBe(false);
  });
  it('panel eski fiyat göndermiyorsa kapanır, etiketin tutarları bugünküyle aynı olsa da: yoksa ürün listeden hiç düşmezdi', () => {
    expect(kapanir(u(80, null, urunEtiketi(80), indirim(80, 100)))).toBe(true);
    expect(kapanir(u(80, null, urunEtiketi(80), indirim(80, 100, 'son')))).toBe(true);
    expect(kapanir(u(70, null, urunEtiketi(70), indirim(80, 100, 'son')))).toBe(true);
    expect(kapanir(u(100, null, urunEtiketi(100)))).toBe(false);
  });
  it('iş yarıdayken ya da etiketin fiyatı bu arada değiştiyse kapanmaz', () => {
    const x = u(100, null, urunEtiketi(100), indirim(80, 100));
    expect(kapanir(x, 3)).toBe(false);
    expect(rafaAsilan(x, { tur: 'urun', fiyat: 90, eski: null, kaynak: null, kopya: 1, adet: 1, kalan: 0 }).indirimKapanir).toBe(false);
  });
});
