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

/** Aynı tutarları taşıyan etiketler, hâlâ rafta */
export type KalanGrubu = Omit<RafKaydi, 'at'> & {
  tur: EtiketTuru;
  /** Art arda yarıda kalan işlerden: bir kısmı daha da eski tutarlar taşır, hangilerinin olduğu bilinmez */
  karisik?: true;
  /** `kopya` stoktan geldi */
  stoktan?: true;
};

/** Yarıda kalan işin yenilemediği etiketler; hepsi yenilenince kayıt kalmaz */
export interface RafKalani {
  /** Son basılan etiketin türü: rafta onun satırındakiler ve `gruplar` görünür */
  son: EtiketTuru;
  gruplar: KalanGrubu[];
}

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

/** Etiket bugün doğru; karışık olanlar hiçbir fiyatta sayılmaz */
const etiketDogru = (u: RafUrunu, x: KalanGrubu): boolean => !x.karisik && (x.tur === 'indirim' ? indirimiDogru(u, x) : x.fiyat === u.fiyat);

/** Rafta görünen son etiketler: indirim etiketi ürün etiketinin üstündedir, yarıda kalan iş ürün etiketi basmadıysa */
function sonBasilan(u: RafUrunu): KalanGrubu | null {
  const tur = u.kalan?.son ?? (u.indirim ? 'indirim' : 'urun');
  const s = u[tur];
  return s && { tur, fiyat: s.fiyat, eski: s.eski, kaynak: s.kaynak, kopya: s.kopya };
}

/**
 * Ürünün listesi; null: rafta doğru etiket var ya da AsilPOS etiketini bilmiyor. Ürün iki listeye birden girmez:
 * - `biten`: indirim etiketi var, ürün artık indirimde değil. Alttaki ürün etiketinin fiyatı da değiştiyse yine burada
 * - `degisen`: indirim sürüyor ama indirim etiketi yanlış; ya da indirim etiketi yok ve ürün etiketinin fiyatı bugünkü değil;
 *   ya da satırlar doğru ama yarıda kalan işin etiketlerinden yanlış olan rafta
 */
export const rafListesi = (u: RafUrunu): 'degisen' | 'biten' | null => satirListesi(u) ?? (yenilenecekler(u).length ? 'degisen' : null);

/** `rafListesi`, yalnız satırlardan */
export function satirListesi(u: RafUrunu): 'degisen' | 'biten' | null {
  if (u.indirim) return !eskiFiyatBul(u) ? 'biten' : indirimiDogru(u, u.indirim) ? null : 'degisen';
  return u.urun && u.urun.fiyat !== u.fiyat ? 'degisen' : null;
}

/** Rafta görünüp yenisi basılacak etiketler: son basılanlar yanlışsa onlar ve yarıda kalanlardan yanlış olanlar */
export function yenilenecekler(u: RafUrunu): KalanGrubu[] {
  const liste = satirListesi(u);
  const son = sonBasilan(u);
  // İndirim etiketlerinin yerine yarıda kalan ürün etiketleri: indirim yeniden sürüyorsa onların yerine de indirim etiketi gerekir
  const sonDa = son && (u.indirim && son.tur === 'urun' ? son.fiyat !== u.fiyat || liste === 'degisen' : liste !== null);
  return [...(sonDa ? [son] : []), ...(u.kalan?.gruplar.filter((x) => !etiketDogru(u, x)) ?? [])];
}

/** Yazıcıya giden etiketler; `adet` şimdi gidenler, `kopya` işin başından beri, `kalan` işte daha gitmeyenler */
export type Basilan = Omit<KalanGrubu, 'karisik'> & { adet: number; kalan: number };

/**
 * Etiketler gittikten sonra satırlarındaki sayı ve hâlâ raftaki öbür etiketler (`u`: gitmeden önceki hal). Yenileri önce yanlış
 * olanların yerine asılır, kaç tanesinin kaldığını işin sayısı söyler; iş bitince yanlışlar kalmamış sayılır, çünkü sayıyı rafı
 * gören kişi yazar. Doğru olanlar durur: fiyat yeniden değişince onlar da yenilenecek. Yazıcıya giderken fiyatı değişen etiket
 * geçersizdir, asılmamış olabilir: raftakileri eksiltmez.
 *
 * `indirimKapanir`: ürün etiketleri indirim etiketlerinin hepsinin yerine asıldı, indirim satırı kapanır. Panelin indirimi sürüyorsa
 * hayır, ürün etiketi onun altında durur
 */
export function rafaAsilan(u: RafUrunu, g: Basilan): { kopya: number; kalan: RafKalani | null; indirimKapanir: boolean } {
  const esit = (x: KalanGrubu) => !x.karisik && x.tur === g.tur && x.fiyat === g.fiyat && x.eski === g.eski;
  const son = sonBasilan(u);
  const gruplar = u.kalan?.gruplar ?? [];
  const satir = u[g.tur];
  const satirdaki = satir && satir.fiyat === g.fiyat && satir.eski === g.eski ? satir.kopya : 0;
  const yanlis = (x: KalanGrubu) => !etiketDogru(u, x);
  /** Yenilenmeye başlanan etiketlerden işin daha yenilemedikleri; aralarında indirim etiketi olan karışık, indirim etiketi sayılır */
  const yarim = (hedef: readonly KalanGrubu[], n = g.kalan): KalanGrubu[] => {
    const [ilki] = hedef;
    if (!ilki || n <= 0) return [];
    const { karisik: _karisik, stoktan: _stoktan, ...x } = ilki;
    return [{ ...x, tur: hedef.some((y) => y.tur === 'indirim') ? 'indirim' : 'urun', kopya: n, ...(hedef.length > 1 || ilki.karisik ? { karisik: true as const } : {}), ...(g.stoktan ? { stoktan: true as const } : {}) }];
  };
  const sonuc = (taban: number, tur: EtiketTuru, l: KalanGrubu[]) => ({
    kopya: Math.max(satirdaki, taban + g.adet, g.kopya),
    kalan: l.length ? { son: tur, gruplar: l } : null,
    indirimKapanir: !!u.indirim && tur === 'urun' && !yanlis(g) && (!g.kalan || !l.length) && !l.some((x) => x.tur === 'indirim'),
  });

  if (yanlis(g)) {
    if (!son) return sonuc(0, g.tur, []);
    if (esit(son)) return sonuc(gruplar.length ? son.kopya : 0, g.tur, gruplar);
    return sonuc(gruplar.find(esit)?.kopya ?? 0, g.tur, [{ ...son, kopya: son.kopya || g.adet + g.kalan }, ...gruplar.filter((x) => !esit(x))]);
  }
  // Raftaki bütün etiketler doğru ve bu onlardan biri: yırtılanın yenisi
  if (son && !yanlis(son) && gruplar.some(esit) && !gruplar.some(yanlis)) return sonuc(0, son.tur, gruplar);
  // İndirimi süren üründe ürün etiketi indirim etiketinin altındadır: yalnız indirim etiketi olmayan yerlerdekini yeniler. Etiketi
  // doğru olan indirimin eski fiyatı son etiketten geliyorsa, öyle yer yoksa ürün etiketi indirim etiketinin yerinedir
  const altta = g.tur === 'urun' && listesi(u) !== null;
  const hedef = gruplar.filter((x) => x.tur === 'urun' && yanlis(x));
  if (g.tur === 'urun' && son?.tur === 'indirim' && (altta || (hedef.length && !yanlis(son)))) {
    if (!hedef.length) return sonuc(0, son.tur, gruplar);
    const yeni = { tur: g.tur, fiyat: g.fiyat, eski: g.eski, kaynak: null, kopya: g.adet + (gruplar.find(esit)?.kopya ?? 0), ...(g.stoktan ? { stoktan: true as const } : {}) };
    return sonuc(0, son.tur, [...yarim(hedef), yeni, ...gruplar.filter((x) => !esit(x) && !hedef.includes(x))]);
  }
  const yenilenir = (x: KalanGrubu) => yanlis(x) && !(altta && x.tur === 'indirim');
  const eskiyen = gruplar.filter((x) => !esit(x) && yenilenir(x));
  const duran = gruplar.filter((x) => !esit(x) && !yenilenir(x));
  // Yarıda kalanın devamı: aynı etiket, öbürlerinin yerine. Öbürleri bugün doğruysa ancak tam onlar kadar basılıyorsa öyledir,
  // değilse yırtılanın yenisi
  if (son && esit(son)) {
    const ilki = eskiyen.length ? undefined : duran.find((x) => !(altta && x.tur === 'indirim') && x.kopya === g.adet + g.kalan);
    const kalan = duran.flatMap((x) => (x !== ilki ? [x] : g.kalan ? [{ ...x, kopya: g.kalan }] : []));
    return sonuc(eskiyen.length || ilki ? son.kopya : 0, g.tur, [...yarim(eskiyen), ...kalan]);
  }
  const taban = gruplar.find(esit)?.kopya ?? 0;
  if (!son) return sonuc(taban, g.tur, []);
  // Listede yalnız yarıda kalanlar sayıldıysa son basılanlar yerinde durur; listede olmayan ürününkiler ise yenileniyordur,
  // bilinen sayılarından çoğu kalmaz
  if (eskiyen.length && !yenilenecekler(u).some((x) => !gruplar.includes(x))) return sonuc(taban, g.tur, [...yarim(eskiyen), son, ...duran]);
  const enCok = eskiyen.length || yanlis(son) || !son.kopya ? g.kalan : son.kopya;
  return sonuc(taban, g.tur, [...yarim([son, ...eskiyen], Math.min(g.kalan, enCok)), ...duran]);
}

/**
 * İndirimi biten ürünün alttaki ürün etiketi bugünkü fiyatı taşıyor: yeniden basmak gerekmez. İndirim sürerken yazılan temel
 * satırı indirimli fiyatı taşır, altta gerçekte ne olduğu bilinmez: sayılmaz. Yarıda kalan işin yenilemedikleri yanlışsa da
 */
export const alttakiDuruyor = (u: RafUrunu): boolean => rafListesi(u) === 'biten' && !u.kalan?.gruplar.some((x) => !etiketDogru(u, x)) && u.urun?.fiyat === u.fiyat && (u.urun.kopya > 0 || u.indirim?.fiyat !== u.fiyat);
