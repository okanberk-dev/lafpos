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
  /** `kopya` stoktan geldi: stok yetkisi olmayana gösterilmez */
  stoktan?: true;
}

/** Aynı tutarları taşıyan etiketler, hâlâ rafta */
export type KalanGrubu = Omit<RafKaydi, 'at'> & {
  tur: EtiketTuru;
  /** Art arda yarıda kalan işlerden: bir kısmı daha da eski tutarlar taşır, hangilerinin olduğu bilinmez */
  karisik?: true;
};

/** Yarıda kalan işin yenilemediği etiketler; hiçbir iş yarıda kalmadıysa kayıt yoktur */
export interface RafKalani {
  /** Son basılan etiketin türü: rafta onun satırındakiler ve `gruplar` görünür */
  son: EtiketTuru;
  gruplar: KalanGrubu[];
  /** Bazı yerlerde ürün etiketi (indirim etiketinin altındaki de) satırındakinden başka tutar taşıyor olabilir */
  altKarisik?: true;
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
export const etiketDogru = (u: RafUrunu, x: Pick<KalanGrubu, 'tur' | 'fiyat' | 'eski' | 'kaynak' | 'karisik'>): boolean => !x.karisik && (x.tur === 'indirim' ? indirimiDogru(u, x) : x.fiyat === u.fiyat);

/** Rafta görünen etiketler. İlki son basılanlar (`son`): indirim etiketi ürün etiketinin üstündedir, yarıda kalan iş ürün etiketi basmadıysa */
function raftakiler(u: RafUrunu): { son: KalanGrubu | null; hepsi: KalanGrubu[] } {
  const tur = u.kalan?.son ?? (u.indirim ? 'indirim' : 'urun');
  const s = u[tur];
  const son: KalanGrubu | null = s && { tur, fiyat: s.fiyat, eski: s.eski, kaynak: s.kaynak, kopya: s.kopya, ...(s.stoktan ? { stoktan: true as const } : {}) };
  return { son, hepsi: [...(son ? [son] : []), ...(u.kalan?.gruplar ?? [])] };
}

/**
 * Ürünün listesi; null: rafta doğru etiket var ya da AsilPOS etiketini bilmiyor. Ürün iki listeye birden girmez:
 * - `biten`: indirim etiketi var, ürün artık indirimde değil. Alttaki ürün etiketinin fiyatı da değiştiyse yine burada
 * - `degisen`: indirim sürüyor ama indirim etiketi yanlış; ya da indirim etiketi yok ve ürün etiketinin fiyatı bugünkü değil;
 *   ya da satırlar doğru ama yarıda kalan işin etiketlerinden yanlış olan rafta
 * Yarıda kalan iş varsa satır tek başına yetmez: ürün, rafta yanlış etiket kaldıkça listededir
 */
export function rafListesi(u: RafUrunu): 'degisen' | 'biten' | null {
  const liste = satirListesi(u);
  return !u.kalan ? liste : yenilenecekler(u).length ? (liste ?? 'degisen') : null;
}

/** `rafListesi`, yalnız satırlardan */
export function satirListesi(u: RafUrunu): 'degisen' | 'biten' | null {
  if (u.indirim) return !eskiFiyatBul(u) ? 'biten' : indirimiDogru(u, u.indirim) ? null : 'degisen';
  return u.urun && u.urun.fiyat !== u.fiyat ? 'degisen' : null;
}

/** Rafta görünen indirim etiketleri */
export function raftakiIndirimler(u: RafUrunu): KalanGrubu[] {
  return raftakiler(u).hepsi.filter((x) => x.tur === 'indirim');
}

/** Rafta görünüp yenisi basılacak etiketler: son basılanlar yanlışsa onlar ve yarıda kalanlardan yanlış olanlar */
export const yenilenecekler = (u: RafUrunu): KalanGrubu[] => yanlisOlanlar(u, raftakiler(u));

function yanlisOlanlar(u: RafUrunu, { son, hepsi }: ReturnType<typeof raftakiler>): KalanGrubu[] {
  const liste = satirListesi(u);
  // İndirim etiketlerinin yerine yarıda kalan ürün etiketleri kendi fiyatlarına bakar, indirim satırına değil
  const sonDa = son && (u.indirim && son.tur === 'urun' ? son.fiyat !== u.fiyat : liste !== null);
  return hepsi.filter((x) => (x === son ? sonDa : !etiketDogru(u, x)));
}

/** Yazıcıya giden etiketler; `giden` işin başından beri, `kalan` işte daha gitmeyenler */
export type Basilan = Pick<KalanGrubu, 'tur' | 'fiyat' | 'eski' | 'kaynak' | 'stoktan'> & {
  giden: number;
  kalan: number;
  /** Ürünün fiyatı ya da liste fiyatı etiketler giderken değişti */
  degisti?: boolean;
};

export interface Asilan {
  /** Basılan türün satırındaki sayı ve stoktan gelip gelmediği */
  kopya: number;
  stoktan: boolean;
  kalan: RafKalani | null;
  /** Ürün etiketleri indirim etiketlerinin hepsinin yerine asıldı: indirim satırı kapanır */
  indirimKapanir: boolean;
}

const toplam = (l: readonly KalanGrubu[]) => l.reduce((n, x) => n + x.kopya, 0);

/**
 * Etiketler gittikten sonra raf. `u` işin başındaki hal, `giden` o andan beri giden sayıdır: sonuç, etiketlerin kaç öbekte
 * gittiğine bağlı değildir. Yalnız fiyat giderken değiştiyse `u` o etiketlerden hemen önceki haldir: asılmamış olabilirler,
 * raftakiler eksilmiş sayılmaz.
 *
 * Bütünüyle giden iş listede yazan yanlış etiketlerin hepsini yenilemiş sayılır, çünkü sayıyı rafı gören kişi yazar. Yarıda kalan
 * işte yenilenmeyenler, işin kalanı kadardır; birkaç ayrı tutar taşıyorlarsa hangilerinin yenilendiği bilinmez (`karisik`). Listede
 * olmayan doğru etiketler durur: fiyat yeniden değişince onlar da yenilenecek. Raftaki etiketlerin toplamı değişmez; iş ondan
 * çok basıyorsa işin sayısı geçerlidir. İndirimi panelde süren üründe ürün etiketi indirim etiketinin yerine değil altına girer
 */
export function rafaAsilan(u: RafUrunu, g: Basilan): Asilan {
  const raf = raftakiler(u);
  const { son } = raf;
  const gecersiz = g.degisti || !etiketDogru(u, g);
  const ayni = (x: Pick<KalanGrubu, 'tur' | 'fiyat' | 'eski' | 'karisik'>) => !x.karisik && x.tur === g.tur && x.fiyat === g.fiyat && x.eski === g.eski;
  const satir = u[g.tur];
  const satirdaki = satir && ayni({ tur: g.tur, ...satir }) ? satir : null;
  const is = g.giden + g.kalan;
  const yeni = (kopya: number, stoktan: boolean): KalanGrubu => ({ tur: g.tur, fiyat: g.fiyat, eski: g.eski, kaynak: g.kaynak, kopya, ...(stoktan ? { stoktan: true as const } : {}) });
  /** Temel satırının sayısı bilinmez, işin sayısıdır */
  const sayili = (x: KalanGrubu): KalanGrubu => (x.kopya ? x : { ...x, kopya: is, ...(g.stoktan ? { stoktan: true as const } : {}) });
  const stokluMu = (l: readonly KalanGrubu[]) => l.some((x) => x.stoktan);
  const kayit = (tur: EtiketTuru, gruplar: KalanGrubu[], altKarisik: boolean): RafKalani | null =>
    gruplar.length || altKarisik ? { son: tur, gruplar, ...(altKarisik ? { altKarisik: true as const } : {}) } : null;

  /** İndirim etiketinin altına giren ürün etiketi: yalnız indirim etiketi olmayan yerlerdekini yeniler */
  const altta = g.tur === 'urun' && listesi(u) !== null && raf.hepsi.some((x) => x.tur === 'indirim');
  const yerler = altta ? raf.hepsi.filter((x) => x.tur === 'urun') : raf.hepsi;
  const obur = raf.hepsi.filter((x) => !yerler.includes(x));
  const asilan = yerler.filter(ayni);
  /** Duran indirim etiketlerinin altındaki ürün etiketi, satıra şimdi yazılandan başka olabilir */
  const altBaska = g.tur === 'urun' && raf.hepsi.some((x) => x.tur === 'indirim') && (u.urun?.fiyat !== g.fiyat || (!u.urun.kopya && u.indirim?.fiyat === g.fiyat));
  const altKarisikti = !!u.kalan?.altKarisik || altBaska;
  const stoktan = !!g.stoktan || !!satirdaki?.stoktan || stokluMu(asilan);
  /** Satır rafta görünmüyorsa (indirim etiketinin altında) sayısı yalnız basılanlardır */
  const gizliSatir = { kopya: Math.max(satirdaki?.kopya ?? 0, g.giden), stoktan: !!g.stoktan || !!satirdaki?.stoktan };
  /** `ustte`: son basılanlar indirim etiketi ve yerlerinde duruyor, yeni ürün etiketleri yarıda kalanların arasına girer */
  const ustte = altta && son?.tur === 'indirim';
  const sonuc = (n: KalanGrubu, gruplar: KalanGrubu[], altKarisik: boolean): Asilan =>
    ustte
      ? { ...gizliSatir, kalan: kayit('indirim', [...gruplar, n, ...obur.filter((x) => x !== son)], altKarisik), indirimKapanir: false }
      : { kopya: n.kopya, stoktan: !!n.stoktan, kalan: kayit(g.tur, [...gruplar, ...obur], altKarisik), indirimKapanir: false };

  if (ustte && !yerler.length) return { ...gizliSatir, kalan: kayit('indirim', raf.hepsi.slice(1), altKarisikti && (gecersiz || g.giden < toplam(raf.hepsi))), indirimKapanir: false };

  if (gecersiz) {
    const duran = yerler.filter((x) => !ayni(x)).map(sayili);
    const n = toplam(asilan);
    return sonuc(yeni(duran.length ? n + g.giden : Math.max(n, g.giden), stoktan), duran, altKarisikti || g.tur === 'urun');
  }

  const yanlis = yanlisOlanlar(u, raf);
  let eskiyen = yerler.filter((x) => !ayni(x) && yanlis.includes(x));
  const hepsiDogru = !eskiyen.length;
  if (hepsiDogru && g.tur === 'urun') {
    // Bu etiketten zaten varsa yırtılanın yenisidir. Yoksa indirim etiketleri kalkıyor demektir, panelde indirim sürmüyor
    if (asilan.length && is <= toplam(asilan)) return { ...gizliSatir, kalan: kayit(son!.tur, u.kalan?.gruplar ?? [], altKarisikti), indirimKapanir: false };
    if (son && yerler.includes(son) && !ayni(son)) eskiyen = [son];
  }
  eskiyen = eskiyen.map(sayili);
  const duran = yerler.filter((x) => !ayni(x) && !eskiyen.some((y) => y.tur === x.tur && y.fiyat === x.fiyat && y.eski === x.eski && !y.karisik === !x.karisik)).map(sayili);
  const [a, e, d] = [toplam(asilan), toplam(eskiyen), toplam(duran)];
  const yer = altta ? a + e + d : Math.max(a + e + d, is);
  // Panel liste fiyatını geri çekince aynı tutarlı etiketi de listede sayılır; üstünde yazan aynıdır, yerine yenisi asılmaz
  const ayniKalan = asilan.some((x) => yanlis.includes(x)) ? a : 0;
  // İndirim etiketinin altına girenlerin sayısı ayrı bilinmez: önce açıktaki ürün etiketleri yenilenir
  let kalir = eskiyen.length && g.kalan ? Math.max(0, e - g.giden, altta ? 0 : Math.min(g.kalan - ayniKalan, yer - a - d)) : 0;
  // Öncekilerden biri yarıda kaldıysa kişinin yazdığı sayı bütün rafın değildir: bugün doğru olanları saymamıştır, onlar da durur
  const sayilmayan = !g.kalan && (hepsiDogru || u.kalan) ? e : 0;
  // Artanlar doğru etiketlerin yerine asılır. İkisi de bugün doğruysa indirim etiketi ürün etiketinden erken eskir: bilinmeyen
  // yerde indirim etiketi var sayılır. Ürün etiketi önce kendi türündekilerin yerine (yırtılanın yenisi), indirim etiketi önce
  // doğru ürün etiketlerinin üstüne
  const yenilenen = g.tur === 'urun' ? e - kalir + a : Math.max(0, toplam(eskiyen.filter((x) => !x.karisik)) - kalir);
  let bosalan = Math.min(d, Math.max(0, g.giden - yenilenen));
  const n = Math.min(a + Math.max(g.giden, Math.min(e + bosalan, g.giden + sayilmayan)), yer - kalir - (d - bosalan));
  if (kalir) kalir = Math.max(kalir, yer - n - (d - bosalan));
  const eksildi = bosalan > 0;
  const bilinen = stokluMu(raf.hepsi) || !!g.stoktan;
  const kalanDuran = duran.flatMap((x) => {
    const cikan = Math.min(x.kopya, bosalan);
    bosalan -= cikan;
    return x.kopya > cikan ? [cikan ? { ...x, kopya: x.kopya - cikan, ...(bilinen ? { stoktan: true as const } : {}) } : x] : [];
  });
  const yarim: KalanGrubu[] = [];
  /** Kalanların kiminin üstünde indirim etiketi var, kimi açıkta: hangilerinin yenilendiği bilinmez */
  let karisti = false;
  if (kalir) {
    const l = eksildi ? [...eskiyen, ...duran] : eskiyen;
    karisti = l.some((x) => x.tur === 'urun') && l.some((x) => x.tur === 'indirim');
    const { karisik: _karisik, stoktan: _stoktan, ...ilki } = l[0]!;
    yarim.push({ ...ilki, tur: l.some((x) => x.tur === 'indirim') ? 'indirim' : 'urun', kopya: kalir, ...(l.length > 1 || l[0]!.karisik ? { karisik: true as const } : {}), ...(bilinen ? { stoktan: true as const } : {}) });
  }
  const gruplar = [...yarim, ...kalanDuran];
  /** Bütün ürün etiketleri yenilendi: indirim etiketi kalmadı, satırdakinden başka tutar da yok */
  const hepsi = g.tur === 'urun' && !g.kalan && ![...gruplar, ...obur].some((x) => x.tur === 'indirim');
  const altindaki = (x: KalanGrubu) => !!u.urun && x.tur === 'urun' && (!!x.karisik || x.fiyat !== u.urun.fiyat);
  const altKarisik = karisti || (g.tur === 'indirim' ? altKarisikti || [...eskiyen, ...(eksildi ? duran : [])].some(altindaki) : altKarisikti && !hepsi && !(altta && g.giden >= toplam(raf.hepsi)));
  const cikti = sonuc(yeni(n, stoktan || (n !== a + g.giden && bilinen)), gruplar, altKarisik);
  // İndirim etiketlerinin altında kalmış olanlar da bu fiyattaysa sayıları azalmaz
  const alttan = hepsi && son?.tur === 'indirim' && satirdaki && satirdaki.kopya > cikti.kopya;
  return { ...cikti, ...(alttan ? { kopya: satirdaki.kopya } : {}), indirimKapanir: hepsi && !!u.indirim };
}

/**
 * İndirimi biten ürünün alttaki ürün etiketi bugünkü fiyatı taşıyor: yeniden basmak gerekmez. İndirim sürerken yazılan temel
 * satırı indirimli fiyatı taşır, altta gerçekte ne olduğu bilinmez: sayılmaz. Yarıda kalan işin yenilemedikleri yanlışsa da
 */
export const alttakiDuruyor = (u: RafUrunu): boolean => rafListesi(u) === 'biten' && !u.kalan?.altKarisik && !u.kalan?.gruplar.some((x) => (x.tur === 'urun' || x.karisik) && !etiketDogru(u, x)) && u.urun?.fiyat === u.fiyat && (u.urun.kopya > 0 || u.indirim?.fiyat !== u.fiyat);

/** "Alttaki etiket duruyor" denince ürün etiketi satırının sayısı: indirim etiketi sökülen yerlerde de o etiket var */
export function alttakiKalir(u: RafUrunu): { kopya: number; stoktan?: true } {
  const { hepsi } = raftakiler(u);
  const n = toplam(hepsi);
  const satir = u.urun!;
  if (n <= satir.kopya) return { kopya: satir.kopya, ...(satir.stoktan ? { stoktan: true } : {}) };
  return { kopya: n, ...(hepsi.some((x) => x.stoktan) ? { stoktan: true } : {}) };
}
