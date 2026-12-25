import { type BaskiOlcusu, type Etiket, etiketTuru, etiketYuzdesi, NOKTA_MM } from './etiket';
import { type BarkodCizimi, type CizilmemeNedeni, etiketBarkodu, etiketMetni, nitelikKisalt, ortadanKisalt, satirlaraBol } from './etiket-barkod';
import { metinCiz, noktaYaz, yaziBoyu, yaziEni } from './etiket-harf';
import { type Kurus, paraBicimi, type ParaBicimi } from './money';
import type { Raster } from './raster';

/**
 * Rulo etiketin yerleşimi ve 1 bitlik çizimi. Tek yerleşim, ölçüden hesaplanır; yazıcıya giden görüntü ekrandaki önizlemenin
 * aynısıdır. Yukarıdan aşağıya: ad, renk ve ebat, üstü çizili eski fiyat ile indirim rozeti, satış fiyatı ve birimi, barkod,
 * haneleri. Bütün ölçüler tam nokta (8 nokta/mm). İndirim etiketinde alçak ruloda çizgiler kısalır, yer satış fiyatına kalır.
 * Tek satıra sığmayan ad ikinci satıra iner; fiyat eşiğin altına inecekse önce adın yazısı küçülür, indirim etiketinde
 * ona da sığmayan ad için fiyat 6,5 mm yazıya dek iner. Yer daralırsa önce rozet, sonra renk ve ebat düşer; fiyat ve barkod
 * sessizce düşmez: barkod çizilemezse nedeni `barkodNedeni`'ndedir ve kod yazıyla basılır; o da sığmazsa `kodKisaldi`. Saf:
 * DOM'a ve Node'a bağlı değil
 */

const nokta = (mm: number) => Math.round(mm * NOKTA_MM);

const YAN_KENAR = nokta(1.5);
const UST_KENAR = nokta(1);
const ALT_KENAR = nokta(1);
/** Satırlar arası ve fiyatın virgül kuyruğu ile çizgiler arası: en az 0,7 mm */
const SATIR_ARASI = Math.ceil(0.7 * NOKTA_MM);
/** Çizgilerle haneler arası: en az 0,6 mm */
const HANE_ARASI = Math.ceil(0.6 * NOKTA_MM);
/** Adın iki satırı arası (nokta) */
const AD_ARASI = 2;
/** Barkodun modülü (nokta): sığanın en büyüğü; 3 nokta 0,375 mm */
const MODULLER = [3, 2] as const;

const AD_EN_AZ = Math.ceil(2.3 * NOKTA_MM);
/** Uzun kod bu boya dek küçülür; altında okunup kasada yazılamaz */
const KOD_EN_AZ = Math.ceil(1.8 * NOKTA_MM);
const FIYAT_EN_COK = nokta(14);
/** Fiyat yükseklikten bunun altına inecekse adın ikinci satırı, sonra renk ve ebat düşer */
const FIYAT_EN_AZ = nokta(5);
/** İki satırlık ad fiyatı bunun altına indiremez. Ad ilk eşikte hiçbir boyda tam sığmıyorsa, kısalmadan önce sonraki denenir */
const FIYAT_IKI_SATIRDA = { urun: [nokta(7.5)], indirim: [nokta(7), nokta(6.5)] } as const;
/** İndirim etiketinin çizgileri bu yüksekliğe dek (mm) 5 mm */
const KISA_CIZGI_BOYU = 35;
/** Fiyat yazısının ayrılan yeri (em): rakamın boyu ve virgülün kuyruğu */
const RAKAM_BOYU = 0.73;
const VIRGUL_KUYRUGU = 0.21;
/** Para birimi ve satış birimi fiyat yazısının bu kadarı */
const KUCUK_ORANI = 0.45;
const ROZET_ORANI = 0.85;

export type KutuTuru = 'ad' | 'nitelik' | 'eski' | 'rozet' | 'fiyat' | 'barkod' | 'kod';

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
  /** Barkodun çizilmeme nedeni; çiziliyorsa null */
  barkodNedeni: CizilmemeNedeni | null;
  /** Ad ya da renk ve ebat "…" ile kısaldı: benzer adlı iki ürünün etiketi karışabilir */
  kisaldi: boolean;
  /** Barkodun ya da ürün kodunun yazısı "…" ile kısaldı: etiketteki kod kasada elle yazılamaz */
  kodKisaldi: boolean;
  /** Yer kalmadığı için basılmayanlar */
  dusen: ('rozet' | 'nitelik')[];
}

/** Boşlukları tek boşluğa iner, yazı tipinde olmayan karakter değişir */
const duz = (metin: string) => etiketMetni(metin.replace(/[\s\u00a0]+/g, ' ').trim());

const yuksek = (k: Pick<EtiketKutusu, 'boy'>[], ara: number) => k.reduce((t, x) => t + x.boy + ara, 0);

/** Tek yazılık kutu; üstü en az rakam boyudur ki küçük harfli ve büyük harfli satırların tabanı aynı yere gelsin */
function yaziKutusu(tur: KutuTuru, metin: string, boy: number, kalin: boolean): EtiketKutusu {
  const b = yaziBoyu(metin, kalin, boy);
  const ust = Math.max(b.ust, Math.ceil(boy * RAKAM_BOYU));
  return { tur, x: YAN_KENAR, y: 0, en: yaziEni(metin, kalin, boy), boy: ust + b.alt, yazilar: [{ metin, x: 0, y: ust, boy, kalin }] };
}

/**
 * Ad: tek satırda sığana dek küçülür; sığmazsa izin verilen satıra bölünür, yine sığmazsa ortasından kısalır. İki satırda
 * `yer`e (fiyata kalan yer) sığan en büyük yazı seçilir
 */
function adKutulari(ad: string, en: number, enBuyuk: number, satir: number, yer: (kutular: EtiketKutusu[]) => boolean): { kutular: EtiketKutusu[]; kisaldi: boolean } {
  if (!ad) return { kutular: [], kisaldi: false };
  for (let n = 1; n <= satir; n++)
    for (let boy = enBuyuk; boy >= AD_EN_AZ; boy--) {
      // Bölmeden önce kaba ölçü: toplam genişliği satırlara sığmayan ad bölünerek de sığmaz (uzun adda bölmek pahalı)
      if (yaziEni(ad, true, boy) > n * en + n * boy) continue;
      const s = satirlaraBol(ad, en, Infinity, (m) => yaziEni(m, true, boy));
      if (s.length > n) continue;
      const kutular = s.map((m) => yaziKutusu('ad', m, boy, true));
      if (n === 1 || yer(kutular)) return { kutular, kisaldi: false };
    }
  return { kutular: satirlaraBol(ad, en, satir, (m) => yaziEni(m, true, AD_EN_AZ)).map((m) => yaziKutusu('ad', m, AD_EN_AZ, true)), kisaldi: true };
}

/** Satış fiyatı: para birimi küçük, sayı büyük, birim küçük; üçü aynı tabanda */
function fiyatKutusu(tutar: Kurus, birim: string, para: ParaBicimi, boy: number): EtiketKutusu {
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
  return { tur: 'fiyat', x: YAN_KENAR, y: 0, en: x, boy: ust + Math.ceil(boy * VIRGUL_KUYRUGU), yazilar };
}

/** Üstü çizilecek eski fiyat: çizgi yazının iki yanından ikişer nokta taşar */
function eskiKutusu(metin: string, en: number, enBuyuk: number): EtiketKutusu {
  let boy = enBuyuk;
  while (boy > 1 && yaziEni(metin, false, boy) + 4 > en) boy--;
  const k = yaziKutusu('eski', metin, boy, false);
  return { ...k, en: k.en + 4, yazilar: k.yazilar.map((y) => ({ ...y, x: 2 })) };
}

/** İndirim rozeti: siyah zeminde beyaz "-30%", eski fiyatın boyunda */
function rozetKutusu(yuzde: number, eski: EtiketKutusu): EtiketKutusu {
  const metin = `-${yuzde}%`;
  const boy = Math.round(eski.yazilar[0]!.boy * ROZET_ORANI);
  const pay = 5;
  const { ust, alt } = yaziBoyu(metin, true, boy);
  const yukseklik = Math.max(eski.boy, ust + alt + 4);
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
function kodKutusu(metin: string, en: number, enBuyuk: number): { kutu: EtiketKutusu; kisaldi: boolean } {
  let boy = enBuyuk;
  while (boy > KOD_EN_AZ && yaziEni(metin, false, boy) > en) boy--;
  const yazi = ortadanKisalt(metin, en, (m) => yaziEni(m, false, boy));
  return { kutu: yaziKutusu('kod', yazi, boy, false), kisaldi: yazi !== metin };
}

/** Barkodun etiketteki modülü (nokta): sessiz alanlarıyla sığan en büyük tam nokta; 2 nokta da sığmıyorsa null */
export function barkodModulu(c: BarkodCizimi, en: number): number | null {
  const n = c.moduller.length + c.sessiz[0] + c.sessiz[1];
  return MODULLER.find((m) => n * m <= en) ?? null;
}

/** Kodun bu ruloda çizilememe nedeni (`etiketYerlesimi`nin `barkodNedeni`si, yerleşim kurmadan); çiziliyorsa null */
export function barkodSorunu(kod: string | null, olcu: BaskiOlcusu): CizilmemeNedeni | null {
  const c = etiketBarkodu(kod);
  return c.simge === null ? c.neden : barkodModulu(c, etiketOlcusu(olcu).en) === null ? 'uzun' : null;
}

/** Çizilen genişlik (mm): rulonunki, yazıcının kafası darsa kafanınki */
const cizilenEn = ({ rulo, enCok }: BaskiOlcusu): number => Math.min(rulo.en, enCok ?? rulo.en);

/** Etiketin görüntü ölçüsü (nokta): genişlik 8'in katına iner */
export const etiketOlcusu = (o: BaskiOlcusu): { en: number; boy: number } => ({ en: Math.floor((cizilenEn(o) * NOKTA_MM) / 8) * 8, boy: Math.floor(o.rulo.boy * NOKTA_MM) });

/** Etiketin parçalarının yeri. Kutular birbirine değmez ve etiketin içindedir (tests/etiket-cizim.test.ts) */
export function etiketYerlesimi(e: Etiket, o: BaskiOlcusu): EtiketYerlesimi {
  const { en: W, boy: H } = etiketOlcusu(o);
  const ic = W - 2 * YAN_KENAR;
  const alcak = o.rulo.boy <= 30;
  const tur = etiketTuru(e);
  const olcu = {
    ad: nokta(cizilenEn(o) <= 40 ? 2.8 : 3.3),
    nitelik: nokta(alcak ? 2.3 : 2.8),
    eski: nokta(alcak ? 3 : 3.6),
    kod: nokta(alcak ? 2.5 : 2.8),
    cubuk: tur === 'indirim' && o.rulo.boy <= KISA_CIZGI_BOYU ? nokta(5) : alcak ? nokta(6.5) : Math.round(H * 0.27),
  };
  const para = paraBicimi(e.para);
  const kutular: EtiketKutusu[] = [];
  const dusen: EtiketYerlesimi['dusen'] = [];

  // Alttan yukarı: haneler, üstünde çizgiler
  const c = etiketBarkodu(e.barkod);
  const modul = c.simge === null ? null : barkodModulu(c, W);
  let barkod: EtiketYerlesimi['barkod'] = null;
  let alt = H - ALT_KENAR;
  const kodMetni = duz(c.simge !== null && modul !== null ? haneler(c) : (e.barkod ?? e.sku ?? ''));
  let kodKisaldi = false;
  if (kodMetni) {
    const { kutu: k, kisaldi } = kodKutusu(kodMetni, ic, olcu.kod);
    kodKisaldi = kisaldi;
    k.y = alt - k.boy;
    k.x = Math.floor((W - k.en) / 2);
    kutular.push(k);
    alt = k.y;
  }
  if (c.simge !== null && modul !== null) {
    const en = (c.moduller.length + c.sessiz[0] + c.sessiz[1]) * modul;
    const x = Math.floor((W - en) / 2);
    const y = alt - HANE_ARASI - olcu.cubuk;
    kutular.push({ tur: 'barkod', x, y, en, boy: olcu.cubuk, yazilar: [] });
    barkod = { cizim: c, x: x + c.sessiz[0] * modul, modul };
    alt = y;
  }
  const fiyatAlti = kodMetni ? alt - SATIR_ARASI : alt;

  // Eski fiyat ve rozet: rozet yanına sığmazsa düşer
  const eskiFiyat = tur === 'indirim' ? e.eskiFiyat : null;
  const eski = eskiFiyat === null ? null : eskiKutusu(duz(para.tl(eskiFiyat)), ic, olcu.eski);
  const yuzde = eskiFiyat === null ? null : etiketYuzdesi(eskiFiyat, e.fiyat, 100 / 10 ** e.para.kesir);
  let rozet = eski && yuzde !== null ? rozetKutusu(yuzde, eski) : null;
  if (eski && rozet && eski.en + SATIR_ARASI + rozet.en > ic) {
    rozet = null;
    dusen.push('rozet');
  }
  const eskiBoyu = Math.max(eski?.boy ?? 0, rozet?.boy ?? 0);

  // Üst satırlar ve kalan yere sığan en büyük fiyat; fiyat yükseklikten fazla küçülecekse önce adın ikinci satırı,
  // sonra renk ve ebat düşer
  const nitelik = duz(e.nitelik);
  let fiyatEnle = FIYAT_EN_COK;
  while (fiyatEnle > 1 && fiyatKutusu(e.fiyat, e.birim, para, fiyatEnle).en > ic) fiyatEnle--;
  const dene = (nitelikVar: boolean, satir: number) => {
    const kisa = nitelikVar ? nitelikKisalt(nitelik, ic, (m) => yaziEni(m, false, olcu.nitelik)) : '';
    const nit = kisa ? yaziKutusu('nitelik', kisa, olcu.nitelik, false) : null;
    /** Ad bu kutularla basılınca fiyatın üstü ve sığan en büyük yazısı */
    const fiyatYeri = (ad: EtiketKutusu[], ikiSatirda: number) => {
      const adBoyu = ad.length ? yuksek(ad, AD_ARASI) - AD_ARASI + SATIR_ARASI : 0;
      const fiyatUstu = UST_KENAR + adBoyu + (nit ? nit.boy + SATIR_ARASI : 0) + (eskiBoyu ? eskiBoyu + SATIR_ARASI : 0);
      let boy = fiyatEnle;
      while (boy > 1 && fiyatKutusu(e.fiyat, e.birim, para, boy).boy > fiyatAlti - fiyatUstu) boy--;
      return { fiyatUstu, boy, yeter: boy >= Math.min(ad.length > 1 ? ikiSatirda : FIYAT_EN_AZ, fiyatEnle) };
    };
    const adDene = (ikiSatirda: number) => {
      const ad = adKutulari(duz(e.ad), ic, olcu.ad, satir, (k) => fiyatYeri(k, ikiSatirda).yeter);
      return { ad, nit, ...fiyatYeri(ad.kutular, ikiSatirda), kisaldi: ad.kisaldi || kisa !== (nitelikVar ? nitelik : '') };
    };
    const [ilk, ...sonraki] = FIYAT_IKI_SATIRDA[tur];
    const s = adDene(ilk);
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
  if (nitelik && !s.nit) dusen.push('nitelik');

  let y = UST_KENAR;
  const koy = (k: EtiketKutusu, ara: number) => {
    kutular.push({ ...k, y });
    y += k.boy + ara;
  };
  s.ad.kutular.forEach((k, i) => koy(k, i === s.ad.kutular.length - 1 ? SATIR_ARASI : AD_ARASI));
  if (s.nit) koy(s.nit, SATIR_ARASI);
  // Artan boşluk fiyatın üstüne ve altına eşit dağılır; eski fiyat satış fiyatının hemen üstündedir
  const fiyat = fiyatKutusu(e.fiyat, e.birim, para, s.boy);
  y += Math.max(0, Math.floor((fiyatAlti - s.fiyatUstu - fiyat.boy) / 2));
  if (eski) {
    kutular.push({ ...eski, y: y + Math.floor((eskiBoyu - eski.boy) / 2) });
    if (rozet) kutular.push({ ...rozet, x: YAN_KENAR + eski.en + SATIR_ARASI, y: y + Math.floor((eskiBoyu - rozet.boy) / 2) });
    y += eskiBoyu + SATIR_ARASI;
  }
  koy(fiyat, 0);
  return { en: W, boy: H, kutular, barkod, barkodNedeni: c.simge === null ? c.neden : modul === null ? 'uzun' : null, kisaldi: s.kisaldi, kodKisaldi, dusen };
}

function doldur(r: Raster, x: number, y: number, en: number, boy: number): void {
  for (let j = y; j < y + boy; j++) for (let i = x; i < x + en; i++) noktaYaz(r, i, j, true);
}

/** Etiketin yazıcıya giden görüntüsü (dik, kaydırılmamış; `rasterAyarla` yazıcının ayarını uygular) */
export function etiketCiz(e: Etiket, o: BaskiOlcusu): Raster {
  const y = etiketYerlesimi(e, o);
  const r: Raster = { width: y.en, height: y.boy, bits: new Uint8Array((y.en / 8) * y.boy) };
  for (const k of y.kutular) {
    if (k.tur === 'rozet') doldur(r, k.x, k.y, k.en, k.boy);
    for (const m of k.yazilar) metinCiz(r, m.metin, k.x + m.x, k.y + m.y, m.boy, m.kalin, k.tur === 'rozet');
    if (k.tur === 'eski') {
      const m = k.yazilar[0]!;
      const kalinlik = m.boy >= nokta(3.5) ? 3 : 2;
      doldur(r, k.x, k.y + m.y - Math.round((m.boy * RAKAM_BOYU + kalinlik) / 2), k.en, kalinlik);
    }
    if (k.tur === 'barkod' && y.barkod)
      for (const m of y.barkod.cizim.moduller.matchAll(/1+/g)) doldur(r, y.barkod.x + m.index * y.barkod.modul, k.y, m[0].length * y.barkod.modul, k.boy);
  }
  return r;
}

/** Deneme etiketindeki örnek barkod: mağaza içi kodların aralığında, hiçbir ürüne verilmez */
const DENEME_KODU = '2000000000008';

/**
 * Deneme etiketi: kenardan 1 mm içeride çerçeve (hizalama ve kaydırma ondan görülür), başlık, rulonun ölçüsü ve okutulabilen
 * örnek bir barkod. Fiyat yazmaz
 */
export function denemeEtiketi(o: BaskiOlcusu, baslik: string): Raster {
  const { en: W, boy: H } = etiketOlcusu(o);
  const r: Raster = { width: W, height: H, bits: new Uint8Array((W / 8) * H) };
  const [pay, kalinlik] = [nokta(1), 3];
  doldur(r, pay, pay, W - 2 * pay, kalinlik);
  doldur(r, pay, H - pay - kalinlik, W - 2 * pay, kalinlik);
  doldur(r, pay, pay, kalinlik, H - 2 * pay);
  doldur(r, W - pay - kalinlik, pay, kalinlik, H - 2 * pay);
  const ic = W - 2 * (pay + kalinlik + SATIR_ARASI);
  let y = pay + kalinlik + SATIR_ARASI;
  const yaz = (metin: string, enBuyuk: number, kalin: boolean) => {
    let boy = enBuyuk;
    while (boy > 1 && yaziEni(metin, kalin, boy) > ic) boy--;
    const { ust, alt } = yaziBoyu(metin, kalin, boy);
    metinCiz(r, metin, Math.floor((W - yaziEni(metin, kalin, boy)) / 2), y + ust, boy, kalin);
    y += ust + alt + SATIR_ARASI;
  };
  yaz(duz(baslik), nokta(4), true);
  yaz(`${o.rulo.en} x ${o.rulo.boy} mm`, nokta(3), false);
  const c = etiketBarkodu(DENEME_KODU);
  const modul = c.simge === null ? null : barkodModulu(c, W - 2 * (pay + kalinlik));
  if (c.simge === null || modul === null) return r;
  const x = Math.floor((W - (c.moduller.length + c.sessiz[0] + c.sessiz[1]) * modul) / 2) + c.sessiz[0] * modul;
  const cubuk = Math.min(nokta(10), H - pay - kalinlik - SATIR_ARASI - y);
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
function ayarliNoktalar(r: Raster, a: BaskiAyari, gor: (x: number, y: number) => boolean | void): void {
  const [dx, dy] = [nokta(a.sag), nokta(a.asagi)];
  const satir = r.width >> 3;
  for (let y = 0; y < r.height; y++)
    for (let x = 0; x < r.width; x++) {
      if ((r.bits[y * satir + (x >> 3)]! & (0x80 >> (x & 7))) === 0) continue;
      if (gor((a.ters ? r.width - 1 - x : x) + dx, (a.ters ? r.height - 1 - y : y) + dy)) return;
    }
}

/**
 * Ayarı görüntüye uygular; önizleme de aynı görüntüyü gösterir. Kaydırma yazıcının kaçıklığını düzelttiğinden kâğıda göredir:
 * baş aşağı basınca yönü değişmez. Dışarı taşan nokta kesilir (`ayarTasiyor` söyler)
 */
export function rasterAyarla(r: Raster, a: BaskiAyari): Raster {
  if (!a.ters && nokta(a.sag) === 0 && nokta(a.asagi) === 0) return r;
  const out: Raster = { width: r.width, height: r.height, bits: new Uint8Array(r.bits.length) };
  ayarliNoktalar(r, a, (x, y) => noktaYaz(out, x, y, true));
  return out;
}

/**
 * Bu ayarla etiketin bir parçası kesiliyor mu: kenar boşluğu 1 mm (yanlarda 1,5 mm), kaydırma ondan büyük olabilir. Ekran
 * kaydırma ayarının yanında uyarır; kesilen barkodun hanesi, ad ya da fiyat olabilir
 */
export function ayarTasiyor(r: Raster, a: BaskiAyari): boolean {
  let tasti = false;
  ayarliNoktalar(r, a, (x, y) => (tasti = x < 0 || y < 0 || x >= r.width || y >= r.height));
  return tasti;
}
