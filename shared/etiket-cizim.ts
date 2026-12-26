import { alanAcik, type BaskiOlcusu, type Etiket, type EtiketAlani, type EtiketTuru, etiketTuru, etiketYuzdesi, NOKTA_203, NOKTA_300, type NoktaMm } from './etiket';
import { type BarkodCizimi, type CizilmemeNedeni, etiketBarkodu, etiketMetni, nitelikKisalt, ortadanKisalt, satirlaraBol } from './etiket-barkod';
import { metinCiz, noktaYaz, yaziBoyu, yaziEni } from './etiket-harf';
import { birimeYuvarla, type Kurus, paraBicimi, type ParaBicimi } from './money';
import type { Raster } from './raster';

/**
 * Rulo etiketin yerleşimi ve 1 bitlik çizimi. Tek yerleşim, ölçüden hesaplanır; yazıcıya giden görüntü ekrandaki önizlemenin
 * aynısıdır; bütün uzunluklar mm'dir, noktaya yazıcının çözünürlüğüyle çevrilir (`CIZIM`). Yukarıdan aşağıya: mağazanın adı, ad,
 * renk ve ebat, üstü çizili eski fiyat ile yanında indirim rozeti ve indirim tutarı, satış fiyatı ve birimi, barkod, haneleri ve
 * yanında stok kodu. Hangilerinin yazacağını mağaza seçer (`olcu.alanlar`, `ETIKET_ALANLARI`); ad ve fiyatlar hep yazar. Bütün
 * ölçüler tam nokta. İndirim etiketinde alçak ruloda çizgiler kısalır, yer satış fiyatına kalır.
 * Tek satıra sığmayan ad ikinci satıra iner; fiyat eşiğin altına inecekse önce adın yazısı küçülür, indirim etiketinde
 * ona da sığmayan ad için fiyat 6,5 mm (300 dpi'da en çok 6,35 mm) yazıya dek iner. Yer daralırsa sırayla mağazanın adı, indirim
 * tutarı, rozet, renk ve ebat düşer; hanelerin yanına sığmayan stok kodu da düşer, haneler onun için küçülmez. Fiyat ve barkod
 * sessizce düşmez: barkod çizilemezse nedeni `barkodNedeni`'ndedir ve kod yazıyla basılır; o da sığmazsa `kodKisaldi`. Saf:
 * DOM'a ve Node'a bağlı değil
 */

/** Bir çözünürlüğün çizim ölçüleri (nokta). Uzunluk yakın noktaya yuvarlanır, "en az" olan yukarı */
function cizimOlculeri(d: NoktaMm) {
  const nokta = (mm: number) => Math.round(mm * d);
  const enAz = (mm: number) => Math.ceil(mm * d);
  return {
    nokta,
    yanKenar: nokta(1.5),
    ustKenar: nokta(1),
    altKenar: nokta(1),
    /** Satırlar arası ve fiyatın virgül kuyruğu ile çizgiler arası */
    satirArasi: enAz(0.7),
    /** Çizgilerle haneler arası */
    haneArasi: enAz(0.6),
    /** Adın iki satırı arası; üstü çizilen fiyatta çizginin yandan taşması; rozetin üst ve alt payı */
    ince: nokta(0.25),
    rozetYani: nokta(0.625),
    /** Eski fiyatın üstündeki çizgi: küçük yazıda ince */
    cizgi: [nokta(0.25), nokta(0.375)] as const,
    kalinCizgiYazisi: nokta(3.5),
    /** Barkodun modülü: sığanın en büyüğü, 0,25 ile 0,375 mm arası */
    moduller: [nokta(0.375), enAz(0.25)],
    adEnAz: enAz(2.3),
    /** Uzun kod bu boya dek küçülür; altında okunup kasada yazılamaz */
    kodEnAz: enAz(1.8),
    fiyatEnCok: nokta(14),
    /** Fiyat yükseklikten bunun altına inecekse adın ikinci satırı, sonra renk ve ebat düşer */
    fiyatEnAz: nokta(5),
    /**
     * İki satırlık ad fiyatı bunun altına indiremez. Ad ilk eşikte hiçbir boyda tam sığmıyorsa, kısalmadan önce sonraki
     * denenir. 300 dpi'da yukarı yuvarlanan aralıklar biraz daha yer tutar: 40x30'da 35 harfli ad son adımda sığar
     */
    fiyatIkiSatirda: { urun: [nokta(7.5)], indirim: [nokta(7), nokta(6.5), ...(d === NOKTA_300 ? [nokta(6.35)] : [])] },
  };
}
type CizimOlculeri = ReturnType<typeof cizimOlculeri>;
export const CIZIM: Readonly<Record<NoktaMm, CizimOlculeri>> = { [NOKTA_203]: cizimOlculeri(NOKTA_203), [NOKTA_300]: cizimOlculeri(NOKTA_300) };

/** İndirim etiketinin çizgileri bu yüksekliğe dek (mm) 5 mm */
const KISA_CIZGI_BOYU = 35;
/** Fiyat yazısının ayrılan yeri (em): rakamın boyu ve virgülün kuyruğu */
const RAKAM_BOYU = 0.73;
const VIRGUL_KUYRUGU = 0.21;
/** Para birimi ve satış birimi fiyat yazısının bu kadarı */
const KUCUK_ORANI = 0.45;
const ROZET_ORANI = 0.85;
/** Mağaza adının yazısı ve stok kodunun hanelerden uzaklığı (mm) */
const MAGAZA_YAZISI = 2.3;
const SKU_ARASI = 2;

export type KutuTuru = 'magaza' | 'ad' | 'nitelik' | 'eski' | 'rozet' | 'tasarruf' | 'fiyat' | 'barkod' | 'kod' | 'sku';
/** Yer kalmayınca etiketten düşen parçalar, düşme sırasıyla; stok kodu yalnız hanelerin yanına sığmazsa */
export const DUSENLER = ['sku', 'magaza', 'tasarruf', 'rozet', 'nitelik'] as const;
export type DusenParca = (typeof DUSENLER)[number];

interface Yazi {
  metin: string;
  x: number;
  /** Taban çizgisi */
  y: number;
  boy: number;
  kalin: boolean;
}

/** Etiketin bir parçasının yeri (nokta; sol üst köşeden) ve içinde çizilenler */
export interface EtiketKutusu {
  tur: KutuTuru;
  x: number;
  y: number;
  en: number;
  boy: number;
  yazilar: Yazi[];
}

export interface EtiketYerlesimi {
  en: number;
  boy: number;
  kutular: EtiketKutusu[];
  /** Çizilen barkod: ilk çizginin solu ve modülün nokta genişliği (kutusu sessiz alanı da kapsar) */
  barkod: { cizim: BarkodCizimi; x: number; modul: number } | null;
  /** Barkodun çizilmeme nedeni; çiziliyorsa ya da ayarı kapalıysa null */
  barkodNedeni: CizilmemeNedeni | null;
  /** Ad ya da renk ve ebat "…" ile kısaldı: benzer adlı iki ürünün etiketi karışabilir */
  kisaldi: boolean;
  /** Barkodun ya da ürün kodunun yazısı "…" ile kısaldı: etiketteki kod kasada elle yazılamaz */
  kodKisaldi: boolean;
  /** Yer kalmadığı için basılmayanlar (ayarı kapalı olanlar değil) */
  dusen: DusenParca[];
}

/** Boşlukları tek boşluğa iner, yazı tipinde olmayan karakter değişir */
const duz = (metin: string) => etiketMetni(metin.replace(/[\s\u00a0]+/g, ' ').trim());

const yuksek = (k: Pick<EtiketKutusu, 'boy'>[], ara: number) => k.reduce((t, x) => t + x.boy + ara, 0);

/** Tek yazılık kutu; üstü en az rakam boyudur ki küçük harfli ve büyük harfli satırların tabanı aynı yere gelsin */
function yaziKutusu(s: CizimOlculeri, tur: KutuTuru, metin: string, boy: number, kalin: boolean): EtiketKutusu {
  const b = yaziBoyu(metin, kalin, boy);
  const ust = Math.max(b.ust, Math.ceil(boy * RAKAM_BOYU));
  return { tur, x: s.yanKenar, y: 0, en: yaziEni(metin, kalin, boy), boy: ust + b.alt, yazilar: [{ metin, x: 0, y: ust, boy, kalin }] };
}

/**
 * Ad: tek satırda sığana dek küçülür; sığmazsa izin verilen satıra bölünür, yine sığmazsa ortasından kısalır. İki satırda
 * `yer`e (fiyata kalan yer) sığan en büyük yazı seçilir
 */
function adKutulari(o: CizimOlculeri, ad: string, en: number, enBuyuk: number, satir: number, yer: (kutular: EtiketKutusu[]) => boolean): { kutular: EtiketKutusu[]; kisaldi: boolean } {
  if (!ad) return { kutular: [], kisaldi: false };
  for (let n = 1; n <= satir; n++)
    for (let boy = enBuyuk; boy >= o.adEnAz; boy--) {
      // Bölmeden önce kaba ölçü: toplam genişliği satırlara sığmayan ad bölünerek de sığmaz (uzun adda bölmek pahalı)
      if (yaziEni(ad, true, boy) > n * en + n * boy) continue;
      const s = satirlaraBol(ad, en, Infinity, (m) => yaziEni(m, true, boy));
      if (s.length > n) continue;
      const kutular = s.map((m) => yaziKutusu(o, 'ad', m, boy, true));
      if (n === 1 || yer(kutular)) return { kutular, kisaldi: false };
    }
  return { kutular: satirlaraBol(ad, en, satir, (m) => yaziEni(m, true, o.adEnAz)).map((m) => yaziKutusu(o, 'ad', m, o.adEnAz, true)), kisaldi: true };
}

/** Satış fiyatı: para birimi küçük, sayı büyük, birim küçük; üçü aynı tabanda */
function fiyatKutusu(s: CizimOlculeri, tutar: Kurus, birim: string, para: ParaBicimi, boy: number): EtiketKutusu {
  const p = para.tlParcalari(tutar);
  const sayi = duz(`${p.tam}${p.kesir}`);
  const kucuk = Math.round(boy * KUCUK_ORANI);
  // Yuvarlak rakamlar düz olanlardan bir nokta yüksek çıkabilir
  const ust = Math.max(Math.ceil(boy * RAKAM_BOYU), yaziBoyu(sayi, true, boy).ust);
  const yazilar: Yazi[] = [];
  let x = 0;
  const yaz = (metin: string, b: number, ara: number) => {
    if (!metin) return;
    if (yazilar.length) x += Math.ceil(boy * ara);
    yazilar.push({ metin, x, y: ust, boy: b, kalin: true });
    x += yaziEni(metin, true, b);
  };
  yaz(duz(p.simge), kucuk, 0);
  yaz(sayi, boy, para.ara ? 0.16 : 0.06);
  yaz(duz(birim), kucuk, 0.16);
  return { tur: 'fiyat', x: s.yanKenar, y: 0, en: x, boy: ust + Math.ceil(boy * VIRGUL_KUYRUGU), yazilar };
}

/** Üstü çizilecek eski fiyat: çizgi yazının iki yanından 0,25 mm taşar */
function eskiKutusu(s: CizimOlculeri, metin: string, en: number, enBuyuk: number): EtiketKutusu {
  let boy = enBuyuk;
  while (boy > 1 && yaziEni(metin, false, boy) + 2 * s.ince > en) boy--;
  const k = yaziKutusu(s, 'eski', metin, boy, false);
  return { ...k, en: k.en + 2 * s.ince, yazilar: k.yazilar.map((y) => ({ ...y, x: s.ince })) };
}

/** İndirim rozeti: siyah zeminde beyaz "-30%", eski fiyatın boyunda */
function rozetKutusu(s: CizimOlculeri, yuzde: number, eski: EtiketKutusu): EtiketKutusu {
  const metin = `-${yuzde}%`;
  const boy = Math.round(eski.yazilar[0]!.boy * ROZET_ORANI);
  const pay = s.rozetYani;
  const { ust, alt } = yaziBoyu(metin, true, boy);
  const yukseklik = Math.max(eski.boy, ust + alt + 2 * s.ince);
  return { tur: 'rozet', x: 0, y: 0, en: yaziEni(metin, true, boy) + 2 * pay, boy: yukseklik, yazilar: [{ metin, x: pay, y: Math.floor((yukseklik - ust - alt) / 2) + ust, boy, kalin: true }] };
}

/** Hanelerin yazımı: EAN ve UPC'de okunur öbekler, öteki kodda kendisi */
function haneler(c: BarkodCizimi): string {
  const k = c.kod;
  if (c.simge === 'ean_13') return `${k[0]} ${k.slice(1, 7)} ${k.slice(7)}`;
  if (c.simge === 'ean_8') return `${k.slice(0, 4)} ${k.slice(4)}`;
  if (c.simge === 'upc_a') return `${k[0]} ${k.slice(1, 6)} ${k.slice(6, 11)} ${k[11]}`;
  return k;
}

/** Kodun yazısı: sığana dek küçülür; yine sığmazsa ortasından kısalır (çeşitleri çoğu zaman kodun sonu ayırır: "…-200X220") */
function kodKutusu(s: CizimOlculeri, metin: string, en: number, enBuyuk: number): { kutu: EtiketKutusu; kisaldi: boolean } {
  let boy = enBuyuk;
  while (boy > s.kodEnAz && yaziEni(metin, false, boy) > en) boy--;
  const yazi = ortadanKisalt(metin, en, (m) => yaziEni(m, false, boy));
  return { kutu: yaziKutusu(s, 'kod', yazi, boy, false), kisaldi: yazi !== metin };
}

/** Barkodun etiketteki modülü (nokta): sessiz alanlarıyla sığan en büyük tam nokta; en küçüğü de sığmıyorsa null */
function barkodModulu(s: CizimOlculeri, c: BarkodCizimi, en: number): number | null {
  const n = c.moduller.length + c.sessiz[0] + c.sessiz[1];
  return s.moduller.find((m) => n * m <= en) ?? null;
}

/** Kodun bu ruloda çizilememe nedeni (`etiketYerlesimi`nin `barkodNedeni`si, yerleşim kurmadan); çiziliyorsa ya da bu etikette barkod istenmiyorsa null */
export function barkodSorunu(kod: string | null, olcu: BaskiOlcusu, tur: EtiketTuru = 'urun'): CizilmemeNedeni | null {
  if (!alanAcik(olcu.alanlar, tur, 'barkod')) return null;
  const c = etiketBarkodu(kod);
  return c.simge === null ? c.neden : barkodModulu(CIZIM[olcu.nokta], c, etiketOlcusu(olcu).en) === null ? 'uzun' : null;
}

/** Çizilen genişlik (mm): rulonunki, yazıcının kafası darsa kafanınki */
const cizilenEn = ({ rulo, enCok }: BaskiOlcusu): number => Math.min(rulo.en, enCok ?? rulo.en);

/** Etiketin görüntü ölçüsü (nokta): genişlik 8'in katına iner */
export const etiketOlcusu = (o: BaskiOlcusu): { en: number; boy: number } => ({ en: Math.floor((cizilenEn(o) * o.nokta) / 8) * 8, boy: Math.floor(o.rulo.boy * o.nokta) });

/** Etiketin parçalarının yeri. Kutular birbirine değmez ve etiketin içindedir (tests/etiket-cizim.test.ts) */
export function etiketYerlesimi(e: Etiket, o: BaskiOlcusu): EtiketYerlesimi {
  const { en: W, boy: H } = etiketOlcusu(o);
  const c = CIZIM[o.nokta];
  const { nokta } = c;
  const ic = W - 2 * c.yanKenar;
  const alcak = o.rulo.boy <= 30;
  const tur = etiketTuru(e);
  const acik = (alan: EtiketAlani) => alanAcik(o.alanlar, tur, alan);
  const olcu = {
    ad: nokta(cizilenEn(o) <= 40 ? 2.8 : 3.3),
    nitelik: nokta(alcak ? 2.3 : 2.8),
    eski: nokta(alcak ? 3 : 3.6),
    kod: nokta(alcak ? 2.5 : 2.8),
    magaza: nokta(MAGAZA_YAZISI),
    cubuk: tur === 'indirim' && o.rulo.boy <= KISA_CIZGI_BOYU ? nokta(5) : alcak ? nokta(6.5) : Math.round(H * 0.27),
  };
  const para = paraBicimi(e.para);
  const kutular: EtiketKutusu[] = [];
  const dustu = new Set<DusenParca>();

  // Alttan yukarı: haneler (yanında stok kodu), üstünde çizgiler. Ayarı kapalı barkodun haneleri de yoktur; barkodu olmayan
  // ürünün kodu ayara bakmadan yazar: kasada elle yazılabilen tek şey odur
  const barkodVar = acik('barkod');
  const b = barkodVar ? etiketBarkodu(e.barkod) : ({ simge: null, neden: null } as const);
  const modul = b.simge === null ? null : barkodModulu(c, b, W);
  let barkod: EtiketYerlesimi['barkod'] = null;
  let alt = H - c.altKenar;
  const sku = acik('sku') ? duz(e.sku ?? '') : '';
  const barkodsuz = (e.barkod ?? null) === null;
  const kodMetni = barkodsuz ? duz(e.sku ?? '') : barkodVar ? duz(b.simge !== null && modul !== null ? haneler(b) : (e.barkod ?? '')) : sku;
  let kodKisaldi = false;
  if (kodMetni) {
    const { kutu: k, kisaldi } = kodKutusu(c, kodMetni, ic, olcu.kod);
    kodKisaldi = kisaldi;
    // Yanına sığmayan stok kodu düşer: haneler onun için küçülmez ve kısalmaz. Barkodla aynıysa ikinci kez yazılmaz
    const { y: taban, boy: hane } = k.yazilar[0]!;
    const yan = !barkodsuz && barkodVar && sku && sku !== duz(e.barkod ?? '') ? yaziKutusu(c, 'sku', sku, hane, false) : null;
    const sigar = yan !== null && k.en + nokta(SKU_ARASI) + yan.en <= ic;
    if (yan && !sigar) dustu.add('sku');
    const satir = yan && sigar ? [k, yan] : [k];
    // İkisi aynı tabanda; kuyruklu harf yalnız kendi yazısının altına iner
    const tabanY = alt - Math.max(...satir.map((x) => x.boy - x.yazilar[0]!.y));
    k.y = tabanY - taban;
    k.x = Math.floor((W - (yan && sigar ? k.en + nokta(SKU_ARASI) + yan.en : k.en)) / 2);
    if (yan && sigar) [yan.x, yan.y] = [k.x + k.en + nokta(SKU_ARASI), tabanY - yan.yazilar[0]!.y];
    kutular.push(...satir);
    alt = Math.min(...satir.map((x) => x.y));
  }
  if (b.simge !== null && modul !== null) {
    const en = (b.moduller.length + b.sessiz[0] + b.sessiz[1]) * modul;
    const x = Math.floor((W - en) / 2);
    const y = alt - c.haneArasi - olcu.cubuk;
    kutular.push({ tur: 'barkod', x, y, en, boy: olcu.cubuk, yazilar: [] });
    barkod = { cizim: b, x: x + b.sessiz[0] * modul, modul };
    alt = y;
  }
  const fiyatAlti = kodMetni ? alt - c.satirArasi : alt;

  // Eski fiyat, yanında rozet ve indirim tutarı: sığmazsa önce tutar, sonra rozet düşer. Yüzde basılı iki fiyattan çıkar
  const eskiFiyat = tur === 'indirim' ? e.eskiFiyat : null;
  const eski = eskiFiyat === null ? null : eskiKutusu(c, duz(para.tl(eskiFiyat)), ic, olcu.eski);
  const basili = (k: Kurus) => birimeYuvarla(k, e.para.kesir);
  const yuzde = eskiFiyat === null || !acik('yuzde') ? null : etiketYuzdesi(basili(eskiFiyat), basili(e.fiyat), 100 / 10 ** e.para.kesir);
  let rozet = eski && yuzde !== null ? rozetKutusu(c, yuzde, eski) : null;
  if (eski && rozet && eski.en + c.satirArasi + rozet.en > ic) {
    rozet = null;
    dustu.add('rozet');
  }
  const tutarlar = eski && acik('tasarruf') ? (e.tasarruf ?? []) : [];
  const tutarX = eski ? c.yanKenar + eski.en + (rozet ? c.satirArasi + rozet.en : 0) + c.satirArasi : 0;
  const tasarruf = eski && !dustu.has('rozet') ? (tutarlar.map((m) => yaziKutusu(c, 'tasarruf', duz(m), Math.min(olcu.nitelik, eski.yazilar[0]!.boy), false)).find((k) => tutarX + k.en <= W - c.yanKenar) ?? null) : null;
  if (tutarlar.length && !tasarruf) dustu.add('tasarruf');
  const eskiBoyu = Math.max(eski?.boy ?? 0, rozet?.boy ?? 0, tasarruf?.boy ?? 0);

  // Üst satırlar ve kalan yere sığan en büyük fiyat; fiyat yükseklikten fazla küçülecekse önce adın ikinci satırı,
  // sonra renk ve ebat düşer
  const nitelik = acik('nitelik') ? duz(e.nitelik) : '';
  let fiyatEnle = c.fiyatEnCok;
  while (fiyatEnle > 1 && fiyatKutusu(c, e.fiyat, e.birim, para, fiyatEnle).en > ic) fiyatEnle--;
  const dene = (nitelikVar: boolean, satir: number, magaza: EtiketKutusu | null = null) => {
    const kisa = nitelikVar ? nitelikKisalt(nitelik, ic, (m) => yaziEni(m, false, olcu.nitelik)) : '';
    const nit = kisa ? yaziKutusu(c, 'nitelik', kisa, olcu.nitelik, false) : null;
    /** Ad bu kutularla basılınca fiyatın üstü ve sığan en büyük yazısı */
    const fiyatYeri = (ad: EtiketKutusu[], ikiSatirda: number) => {
      const adBoyu = ad.length ? yuksek(ad, c.ince) - c.ince + c.satirArasi : 0;
      const fiyatUstu = c.ustKenar + (magaza ? magaza.boy + c.satirArasi : 0) + adBoyu + (nit ? nit.boy + c.satirArasi : 0) + (eskiBoyu ? eskiBoyu + c.satirArasi : 0);
      let boy = fiyatEnle;
      while (boy > 1 && fiyatKutusu(c, e.fiyat, e.birim, para, boy).boy > fiyatAlti - fiyatUstu) boy--;
      return { fiyatUstu, boy, yeter: boy >= Math.min(ad.length > 1 ? ikiSatirda : c.fiyatEnAz, fiyatEnle) };
    };
    const adDene = (ikiSatirda: number) => {
      const ad = adKutulari(c, duz(e.ad), ic, olcu.ad, satir, (k) => fiyatYeri(k, ikiSatirda).yeter);
      return { magaza, ad, nit, esik: ikiSatirda, ...fiyatYeri(ad.kutular, ikiSatirda), kisaldi: ad.kisaldi || kisa !== (nitelikVar ? nitelik : '') };
    };
    const [ilk, ...sonraki] = c.fiyatIkiSatirda[tur];
    const s = adDene(ilk!);
    // Son eşikte de kısalan ad ilk eşikte kalır: fiyat boşuna küçülmez
    for (const esik of s.ad.kisaldi && satir > 1 ? sonraki : []) {
      const d = adDene(esik);
      if (!d.ad.kisaldi) return d;
    }
    return s;
  };
  const denemeler: [boolean, number][] = [...(nitelik ? ([[true, 2], [true, 1]] as [boolean, number][]) : []), [false, 2], [false, 1]];
  let s = dene(...denemeler[0]!);
  for (const d of denemeler.slice(1)) if (!s.yeter) s = dene(...d);
  if (nitelik && !s.nit) dustu.add('nitelik');
  // Mağazanın adı artan yere yazılır: satıra sığmıyorsa ya da onun için fiyat eşiğin altına inecek, ad kısalacak ya da başka bir
  // satır düşecekse ilk o düşer
  const magazaMetni = acik('magaza') ? duz(e.magaza ?? '') : '';
  if (magazaMetni) {
    const m = dene(...denemeler[0]!, yaziKutusu(c, 'magaza', magazaMetni, olcu.magaza, false));
    if (m.magaza!.en <= ic && s.yeter && m.yeter && !dustu.has('nitelik') && m.ad.kisaldi === s.ad.kisaldi && m.esik === s.esik) s = m;
    else dustu.add('magaza');
  }

  let y = c.ustKenar;
  const koy = (k: EtiketKutusu, ara: number) => {
    kutular.push({ ...k, y });
    y += k.boy + ara;
  };
  if (s.magaza) koy(s.magaza, c.satirArasi);
  s.ad.kutular.forEach((k, i) => koy(k, i === s.ad.kutular.length - 1 ? c.satirArasi : c.ince));
  if (s.nit) koy(s.nit, c.satirArasi);
  // Artan boşluk fiyatın üstüne ve altına eşit dağılır; eski fiyat satış fiyatının hemen üstündedir
  const fiyat = fiyatKutusu(c, e.fiyat, e.birim, para, s.boy);
  y += Math.max(0, Math.floor((fiyatAlti - s.fiyatUstu - fiyat.boy) / 2));
  if (eski) {
    kutular.push({ ...eski, y: y + Math.floor((eskiBoyu - eski.boy) / 2) });
    if (rozet) kutular.push({ ...rozet, x: c.yanKenar + eski.en + c.satirArasi, y: y + Math.floor((eskiBoyu - rozet.boy) / 2) });
    // Tutar eski fiyatla aynı tabanda
    if (tasarruf) kutular.push({ ...tasarruf, x: tutarX, y: y + Math.floor((eskiBoyu - eski.boy) / 2) + eski.yazilar[0]!.y - tasarruf.yazilar[0]!.y });
    y += eskiBoyu + c.satirArasi;
  }
  koy(fiyat, 0);
  return { en: W, boy: H, kutular, barkod, barkodNedeni: b.simge === null ? b.neden : modul === null ? 'uzun' : null, kisaldi: s.kisaldi, kodKisaldi, dusen: DUSENLER.filter((x) => dustu.has(x)) };
}

function doldur(r: Raster, x: number, y: number, en: number, boy: number): void {
  for (let j = y; j < y + boy; j++) for (let i = x; i < x + en; i++) noktaYaz(r, i, j, true);
}

/** Etiketin yazıcıya giden görüntüsü (dik, kaydırılmamış; `rasterAyarla` yazıcının ayarını uygular) */
export function etiketCiz(e: Etiket, o: BaskiOlcusu): Raster {
  const y = etiketYerlesimi(e, o);
  const { cizgi, kalinCizgiYazisi } = CIZIM[o.nokta];
  const r: Raster = { width: y.en, height: y.boy, bits: new Uint8Array((y.en / 8) * y.boy) };
  for (const k of y.kutular) {
    if (k.tur === 'rozet') doldur(r, k.x, k.y, k.en, k.boy);
    for (const m of k.yazilar) metinCiz(r, m.metin, k.x + m.x, k.y + m.y, m.boy, m.kalin, k.tur === 'rozet');
    if (k.tur === 'eski') {
      const m = k.yazilar[0]!;
      const kalinlik = cizgi[m.boy >= kalinCizgiYazisi ? 1 : 0];
      doldur(r, k.x, k.y + m.y - Math.round((m.boy * RAKAM_BOYU + kalinlik) / 2), k.en, kalinlik);
    }
    if (k.tur === 'barkod' && y.barkod)
      for (const m of y.barkod.cizim.moduller.matchAll(/1+/g)) doldur(r, y.barkod.x + m.index * y.barkod.modul, k.y, m[0].length * y.barkod.modul, k.boy);
  }
  return r;
}

/** Deneme etiketindeki ve örnek etiketteki barkod: mağaza içi kodların aralığında, hiçbir ürüne verilmez */
export const DENEME_KODU = '2000000000008';

/**
 * Deneme etiketi: kenardan 1 mm içeride çerçeve (hizalama ve kaydırma ondan görülür), başlık, rulonun ölçüsü ve okutulabilen
 * örnek bir barkod. Fiyat yazmaz
 */
export function denemeEtiketi(o: BaskiOlcusu, baslik: string): Raster {
  const { en: W, boy: H } = etiketOlcusu(o);
  const s = CIZIM[o.nokta];
  const { nokta, satirArasi } = s;
  const r: Raster = { width: W, height: H, bits: new Uint8Array((W / 8) * H) };
  const [pay, kalinlik] = [nokta(1), s.cizgi[1]];
  doldur(r, pay, pay, W - 2 * pay, kalinlik);
  doldur(r, pay, H - pay - kalinlik, W - 2 * pay, kalinlik);
  doldur(r, pay, pay, kalinlik, H - 2 * pay);
  doldur(r, W - pay - kalinlik, pay, kalinlik, H - 2 * pay);
  const ic = W - 2 * (pay + kalinlik + satirArasi);
  let y = pay + kalinlik + satirArasi;
  const yaz = (metin: string, enBuyuk: number, kalin: boolean) => {
    let boy = enBuyuk;
    while (boy > 1 && yaziEni(metin, kalin, boy) > ic) boy--;
    const { ust, alt } = yaziBoyu(metin, kalin, boy);
    metinCiz(r, metin, Math.floor((W - yaziEni(metin, kalin, boy)) / 2), y + ust, boy, kalin);
    y += ust + alt + satirArasi;
  };
  yaz(duz(baslik), nokta(4), true);
  yaz(`${o.rulo.en} x ${o.rulo.boy} mm`, nokta(3), false);
  const c = etiketBarkodu(DENEME_KODU);
  const modul = c.simge === null ? null : barkodModulu(s, c, W - 2 * (pay + kalinlik));
  if (c.simge === null || modul === null) return r;
  const x = Math.floor((W - (c.moduller.length + c.sessiz[0] + c.sessiz[1]) * modul) / 2) + c.sessiz[0] * modul;
  const cubuk = Math.min(nokta(10), H - pay - kalinlik - satirArasi - y);
  for (const m of c.moduller.matchAll(/1+/g)) doldur(r, x + m.index * modul, y, m[0].length * modul, cubuk);
  return r;
}

/** Yazıcının baskı ayarı: sağa ve aşağı kaydırma (mm; eksi sola ve yukarı), baş aşağı basma */
export interface BaskiAyari {
  sag: number;
  asagi: number;
  ters: boolean;
}

/** Siyah noktaların ayardan sonraki yeri: önce çevrilir, sonra kaydırılır. `gor` true dönerse durur */
function ayarliNoktalar(r: Raster, a: BaskiAyari, d: NoktaMm, gor: (x: number, y: number) => boolean | void): void {
  const [dx, dy] = [CIZIM[d].nokta(a.sag), CIZIM[d].nokta(a.asagi)];
  const satir = r.width >> 3;
  for (let y = 0; y < r.height; y++)
    for (let x = 0; x < r.width; x++) {
      if ((r.bits[y * satir + (x >> 3)]! & (0x80 >> (x & 7))) === 0) continue;
      if (gor((a.ters ? r.width - 1 - x : x) + dx, (a.ters ? r.height - 1 - y : y) + dy)) return;
    }
}

/**
 * Ayarı görüntüye uygular (kaydırma görüntünün çözünürlüğüyle noktaya çevrilir); önizleme de aynı görüntüyü gösterir. Kaydırma yazıcının kaçıklığını düzelttiğinden kâğıda göredir:
 * baş aşağı basınca yönü değişmez. Dışarı taşan nokta kesilir (`ayarTasiyor` söyler)
 */
export function rasterAyarla(r: Raster, a: BaskiAyari, { nokta }: Pick<BaskiOlcusu, 'nokta'>): Raster {
  if (!a.ters && a.sag === 0 && a.asagi === 0) return r;
  const out: Raster = { width: r.width, height: r.height, bits: new Uint8Array(r.bits.length) };
  ayarliNoktalar(r, a, nokta, (x, y) => noktaYaz(out, x, y, true));
  return out;
}

/**
 * Bu ayarla etiketin bir parçası kesiliyor mu: kenar boşluğu 1 mm (yanlarda 1,5 mm), kaydırma ondan büyük olabilir. Ekran
 * kaydırma ayarının yanında uyarır; kesilen barkodun hanesi, ad ya da fiyat olabilir
 */
export function ayarTasiyor(r: Raster, a: BaskiAyari, { nokta }: Pick<BaskiOlcusu, 'nokta'>): boolean {
  let tasti = false;
  ayarliNoktalar(r, a, nokta, (x, y) => (tasti = x < 0 || y < 0 || x >= r.width || y >= r.height));
  return tasti;
}
