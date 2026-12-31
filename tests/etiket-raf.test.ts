import { describe, expect, it } from 'vitest';
import { alttakiDuruyor, alttakiKalir, eskiFiyatBul, etiketDogru, type KalanGrubu, rafaAsilan, type RafKaydi, rafListesi, raftakiIndirimler, type RafUrunu, yenilenecekler } from '@shared/etiket-raf';
import { listeFiyatiIndirimli } from '@shared/urun-alanlari';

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

  const rastgele = (tohum: number) => (n: number) => (tohum = (tohum * 48_271) % 2_147_483_647) % n;
  type Etiket = Pick<KalanGrubu, 'tur' | 'fiyat' | 'eski' | 'kaynak'>;
  type Kayit = Pick<RafUrunu, 'urun' | 'indirim' | 'kalan'>;
  /** Öbek gittikten sonra kayıt (server/services/etiket-raf.ts `rafaYaz` gibi): `basta` satır başlarken, `s` şimdi */
  const yaz = (s: Kayit, u: RafUrunu, e: Etiket, g: { giden: number; kalan: number; stoktan?: true; degisti?: boolean }): Kayit => {
    const r = rafaAsilan(u, { ...e, ...g });
    const satir = s[e.tur];
    const at = satir && satir.fiyat === e.fiyat && satir.eski === e.eski && satir.kopya ? satir.at : u.simdi;
    return { ...s, ...(r.indirimKapanir ? { indirim: null } : {}), kalan: r.kalan, [e.tur]: { fiyat: e.fiyat, eski: e.eski, kaynak: e.kaynak, kopya: r.kopya, at, ...(r.stoktan ? { stoktan: true } : {}) } };
  };
  const ayniEtiket = (x: Etiket, y: Etiket) => x.tur === y.tur && x.fiyat === y.fiyat && x.eski === y.eski;

  /**
   * Rafın kendisi: her yerde bir ürün etiketi, kiminin üstünde indirim etiketi. Kişi listenin önerdiği ya da raftan saydığı kadar
   * basar, yenileri önce yanlış olanların yerine asar (indirim sürerken ürün etiketi indirim etiketinin altına girer); iş öbek öbek
   * gider, yarıda durabilir, sürerken fiyat değişebilir. Arada yırtılanın yenisi, etiketi doğru ürünün indirim etiketleri basılır,
   * "Alttaki etiket duruyor"a basılır
   */
  function birRaf(sec: (n: number) => number, tur: number, adimlar: number): void {
    const yer = 1 + sec(12);
    let [fiyat, simdi, indirimde] = [100, GUN, false];
    let liste: number | null = null;
    // Yarısında raftaki etiketler bu kasadan basılmamıştır: sayıları bilinmez, ilk işte kişi sayar
    let sayili = sec(2) === 0;
    /** 1: etiketler giderken fiyat değişti, asılıp asılmadıkları bilinmez, sayı fazla çıkabilir. 2: üstüne iş daha gitti, sayı şaşabilir; ürün yine listededir */
    let belirsiz = 0;
    let s: Kayit = { urun: { fiyat, eski: null, kaynak: null, kopya: sayili ? yer : 0, at: 0 }, indirim: null };
    const raf = Array.from({ length: yer }, () => ({ urun: fiyat, indirim: null as Etiket | null }));
    type Yer = (typeof raf)[number];
    const gorunen = (y: Yer): Etiket => y.indirim ?? { tur: 'urun', fiyat: y.urun, eski: null, kaynak: null };
    const simdiki = (): RafUrunu => ({ ...s, fiyat, liste, simdi });
    const yanlis = (x: Etiket, f = fiyat, l = liste) => x.fiyat !== f || (x.tur === 'indirim' && !(x.eski === l || (l === null && x.kaynak === 'son')));
    const yanlislar = () => raf.filter((y) => yanlis(gorunen(y))).length;
    const degistir = () => {
      fiyat = [80, 90, 100, 110][sec(4)]!;
      indirimde = sec(3) === 0;
      liste = indirimde ? fiyat + 10 * (1 + sec(2)) : null;
    };
    const oneri = () => yenilenecekler(simdiki()).reduce((n, x) => n + x.kopya, 0);
    const iz: string[] = [];
    const ozet = () => `tohum ${tur}: ${iz.join(', ')} | raf ${raf.map((y) => `${y.urun}${y.indirim ? `(${y.indirim.fiyat}/${y.indirim.eski})` : ''}`).join(' ')} | kayıt ${JSON.stringify(s)} | ${fiyat}/${liste}`;
    const denetle = () => {
      if (!sayili) return;
      const n = oneri();
      if (n < (belirsiz > 1 ? Math.min(1, yanlislar()) : yanlislar()) || (!belirsiz && n > yer) || (rafListesi(simdiki()) === null) !== (n === 0)) expect.fail(`${n} etiket, ${yanlislar()} yanlış, ${yer} yer; ${ozet()}`);
      if (alttakiDuruyor(simdiki()) && raf.some((y) => y.urun !== fiyat)) expect.fail(`alttaki etiket duruyor; ${ozet()}`);
    };
    for (let adim = 0; adim < adimlar; adim++) {
      simdi += 2 * GUN;
      if (sec(2)) degistir();
      denetle();
      const once = simdiki();
      const ad = rafListesi(once);
      const eskisi = eskiFiyatBul(once);
      if (sayili && alttakiDuruyor(once) && sec(2)) {
        const r = alttakiKalir(once);
        s = { urun: { ...once.urun!, ...r }, indirim: null, kalan: null };
        for (const y of raf) y.indirim = null;
        iz.push('alttaki duruyor');
        denetle();
        continue;
      }
      // İndirimi süren üründe arada ürün etiketi de basılır
      const e: Etiket = eskisi && sec(5) ? { tur: 'indirim', fiyat, eski: eskisi.tutar, kaynak: eskisi.kaynak } : { tur: 'urun', fiyat, eski: null, kaynak: null };
      const altta = e.tur === 'urun' && liste !== null;
      const eksik = raf.filter((y) => !ayniEtiket(gorunen(y), e) && !(altta && y.indirim)).length;
      if (!ad && sec(2)) {
        // Rafı doğru ürünün yırtılan etiketi: aynısı basılıp onun yerine asılır
        if (!sayili) continue;
        const x = gorunen(raf[sec(yer)]!);
        // Kayıtta rafta yalnız indirim etiketi olan ürüne basılan ürün etiketi indirimi bitirir, yırtılanın yenisi sayılmaz
        if (x.tur === 'urun' && s.indirim && s.kalan?.son !== 'urun' && !s.kalan?.gruplar.some((k) => ayniEtiket(k, x))) continue;
        // Yanında doğru başka etiket de varsa indirim etiketi onun yerine asılmış sayılır: hangisi olduğu bilinemez
        if (x.tur === 'indirim' && raf.some((y) => !ayniEtiket(gorunen(y), x))) continue;
        const n = Math.min(1 + sec(3), raf.filter((y) => ayniEtiket(gorunen(y), x)).length);
        iz.push(`yırtılan ${x.fiyat}/${x.eski ?? ''} ${n}`);
        s = yaz(s, once, x, { giden: n, kalan: 0 });
        denetle();
        continue;
      }
      // Sayısı şaşmış olabilecek üründe kişi listeye uyar
      const n = ad ? Math.max(1, sayili && (belirsiz || sec(3)) ? oneri() : yanlislar()) : eksik;
      if (!n) continue;
      // Tersi de bilinemez: aynı ürün etiketi rafta varken basılan birkaçı yırtılanın yenisi sayılır, doğru indirim etiketinin yerine asılsa da
      if (!ad && e.tur === 'urun' && raf.some((y) => ayniEtiket(gorunen(y), e))) continue;
      const dur = sec(3) ? n : sec(n + 1);
      iz.push(`${fiyat}/${liste ?? ''} ${e.tur}${e.eski ? ` ${e.eski}` : ''} ${n}${dur < n ? ` (${dur})` : ''}`);
      const [f, l]: [number, number | null] = [fiyat, liste];
      let degisti = false;
      if (belirsiz) belirsiz = 2;
      for (let giden = 0; giden < dur; ) {
        const adet = Math.min(dur - giden, 1 + sec(5));
        // Fiyat etiketler yazıcıya giderken değişti: etiketler geçersizdir, asılmış da olabilir; satır orada biter
        if (sec(12) === 0) degistir();
        const gecersiz = !etiketDogru(simdiki(), e);
        degisti ||= gecersiz || liste !== l;
        if (degisti) belirsiz ||= 1;
        const asilir = !gecersiz || sec(2) === 0;
        giden += adet;
        s = yaz(s, degisti ? simdiki() : once, e, { giden: degisti ? adet : giden, kalan: n - giden, degisti });
        // Yanlışlar önce, artanlar başka etiketlerin yerine; indirimi süren üründe ürün etiketi indirim etiketinin altına
        const alttaki = e.tur === 'urun' && listeFiyatiIndirimli({ price: fiyat, listPrice: liste });
        for (let k = 0; asilir && k < adet; k++) {
          const yerler = raf.filter((y) => !(alttaki && y.indirim));
          const bos = yerler.find((y) => yanlis(gorunen(y), f, l) && !ayniEtiket(gorunen(y), e)) ?? yerler.find((y) => !ayniEtiket(gorunen(y), e));
          if (bos) Object.assign(bos, e.tur === 'indirim' ? { indirim: e } : { urun: e.fiyat, indirim: null });
          else if (alttaki) Object.assign(raf.find((y) => y.urun !== e.fiyat) ?? {}, { urun: e.fiyat });
        }
        if (gecersiz) break;
      }
      // Aynı tutarlı etiketler birbirinden ayrılmaz: eski fiyatın kaynağı son basılanınkidir
      if (dur) for (const y of raf) if (y.indirim && ayniEtiket(y.indirim, e)) y.indirim = e;
      if (dur) sayili = true;
      denetle();
      if (dur === n && !altta && !degisti && rafListesi(simdiki()) !== null) expect.fail(`iş bitti, ürün listede; ${ozet()}`);
    }
  }

  it('rastgele raf: yanlış etiketi olan ürün hep listede, önerilen sayı yanlışlara yeter ve raftaki yerleri geçmez; hepsi yenilenince düşer', () => {
    const sec = rastgele(7);
    for (let tur = 0; tur < 20_000; tur++) birRaf(sec, tur, 6);
  });
  it('fiyat gidip gelirken art arda birçok iş yarıda kalırsa kayıt şaşabilir, binde birden seyrek', () => {
    const sec = rastgele(7);
    const sasan: unknown[] = [];
    for (let tur = 0; tur < 20_000; tur++)
      try {
        birRaf(sec, tur, 12);
      } catch (e) {
        sasan.push(e);
      }
    expect(sasan.length, String(sasan[0])).toBeLessThan(20);
  });

  it('iş kaç öbekte giderse gitsin sonuç aynıdır', () => {
    const sec = rastgele(11);
    for (let tur = 0; tur < 5000; tur++) {
      let s: Kayit = { urun: { fiyat: 100, eski: null, kaynak: null, kopya: sec(13), at: 0 }, indirim: null };
      let t = s;
      for (let adim = 1; adim < 8; adim++) {
        const fiyat = [80, 90, 100][sec(3)]!;
        const liste = sec(2) ? fiyat + 20 : null;
        const simdi = adim * 2 * GUN;
        const [us, ut]: RafUrunu[] = [s, t].map((x) => ({ ...x, fiyat, liste, simdi }));
        const eskisi = eskiFiyatBul(us!);
        const e: Etiket = eskisi && sec(4) ? { tur: 'indirim', fiyat, eski: eskisi.tutar, kaynak: eskisi.kaynak } : { tur: 'urun', fiyat, eski: null, kaynak: null };
        const n = 1 + sec(15);
        const dur = sec(2) ? n : 1 + sec(n);
        for (let giden = 0; giden < dur; ) {
          giden = Math.min(dur, giden + 1 + sec(5));
          s = yaz(s, us!, e, { giden, kalan: n - giden });
        }
        t = yaz(t, ut!, e, { giden: dur, kalan: n - dur });
        if (JSON.stringify(s) !== JSON.stringify(t)) expect.fail(`tohum ${tur}: ${dur}/${n} ${JSON.stringify(e)} ${fiyat}/${liste} | önce ${JSON.stringify(ut)} | öbek öbek ${JSON.stringify(s)} | tek ${JSON.stringify(t)}`);
      }
    }
  });

  it('stoktan gelen sayı, gizli olmadan yazan hiçbir sayıya karışmaz', () => {
    const sec = rastgele(13);
    for (let tur = 0; tur < 20_000; tur++) {
      let s: Kayit = { urun: { fiyat: 100, eski: null, kaynak: null, kopya: 0, at: 0 }, indirim: null };
      const iz: string[] = [];
      for (let adim = 1; adim < 9; adim++) {
        const fiyat = [80, 90, 100][sec(3)]!;
        const u: RafUrunu = { ...s, fiyat, liste: sec(3) ? null : fiyat + 20, simdi: adim * 2 * GUN };
        for (const l of [yenilenecekler(u), raftakiIndirimler(u), u.urun ? [u.urun] : [], u.indirim ? [u.indirim] : []])
          if (!l.some((x) => x.stoktan) && !Number.isInteger(l.reduce((n, x) => n + x.kopya, 0))) expect.fail(`tohum ${tur}: ${iz.join(', ')} | ${fiyat}/${u.liste} | ${JSON.stringify(s)}`);
        const eskisi = eskiFiyatBul(u);
        // Arada fiyatı bu sırada değişen etiket (70)
        const e: Etiket = eskisi && sec(4) ? { tur: 'indirim', fiyat: sec(8) ? fiyat : 70, eski: eskisi.tutar, kaynak: eskisi.kaynak } : { tur: 'urun', fiyat: sec(8) ? fiyat : 70, eski: null, kaynak: null };
        // Stoktan gelen sayının kesri vardır, her işte ayrı: karıştığı sayıda görünür
        const kesir = sec(3) ? 0 : 2 ** -adim;
        const n = 1 + sec(20);
        const dur = sec(2) ? n : 1 + sec(n);
        iz.push(`${fiyat}/${u.liste ?? ''} ${e.tur} ${e.fiyat} ${n}${kesir ? ' stoktan' : ''} (${dur})`);
        s = yaz(s, u, e, { giden: dur + kesir, kalan: dur < n ? n - dur + kesir : 0, ...(kesir ? { stoktan: true as const } : {}) });
      }
    }
  });
});

describe('ürün etiketi basılınca indirim etiketi', () => {
  const kapanir = (x: RafUrunu, kalan = 0) => rafaAsilan(x, { tur: 'urun', fiyat: x.fiyat, eski: null, kaynak: null, giden: 1, kalan }).indirimKapanir;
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
    expect(rafaAsilan(x, { tur: 'urun', fiyat: 90, eski: null, kaynak: null, giden: 1, kalan: 0 }).indirimKapanir).toBe(false);
  });
});
