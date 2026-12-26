import type { ZplDurumu } from '@shared/etiket-dil';
import type { AdliEtiket } from '@shared/etiket-ekrani';
import type { RafAni } from '../services/etiket-raf';
import type { YaziciKimlikKaydi } from './etiket-ayar';
import { getSyncState, setSyncState } from './settings';

/**
 * Zebra'nın belleği: gönderilmiş, çıktığı daha bilinmeyen etiketler (ZPL; öbür yazıcılarda hiç kullanılmaz). Yazıcı kaç
 * etiketinin kaldığını `~HS` yanıtında sayıyla söyler, hangileri olduğu gönderim sırasından bilinir. Yazıcı takılalı bir kez
 * bile yanıt vermediyse (`yanitli` değil) sayı bilinmez: iş onu beklemez, listesi yalnız bu süreçte durur. Yanıt verenin
 * listesi saklanır (`sync_state`): sunucu yeniden açılınca da içindeki etiketin fiyatı izlenir.
 *
 * Yazıcı çıkarılırsa, kapanırsa ya da köprüsü düşerse (`koptu`) içindekiler silinmiş olabilir: geri gelip hâlâ dolu olduğunu
 * söylerse izleme sürer, boşsa etiketlerin çıkıp çıkmadığı bilinmez ve söylenir (`kaybolunca`). Çıktı sayılmaz. Takılınca hiç
 * yanıt vermezse süresi dolunca bırakılır (`sessiziBirak`). Başka USB kapısına takılan yazıcının kaydı onunla gider (`bellekTasi`)
 */
export const ETIKET_BELLEK_KEY = 'etiket.bellek';

/** Bir gönderim: aynı etiketin en çok beş kopyası */
export interface BellekObegi {
  /** İşin kimliği; deneme etiketinde boş (yalnız sayılır) */
  is: string;
  satir: number;
  /** Satırın bu öbekten önce giden kopyası ve işin bu öbekten önce giden etiketi */
  kopya: number;
  once: number;
  adet: number;
  productId: string;
  ad: string;
  fiyat: number;
  eski: number | null;
  /** Eski fiyat panelin değil, ürünün son etiketinin */
  son?: true;
  /** Satırın sayısı stoktan geldi (server/services/etiket-stok.ts) */
  stoktan?: true;
  /** Ürünün raftaki etiketleri bu öbekten önce: silinirse kaydı buna döner (server/services/etiket-raf.ts) */
  raf?: RafAni;
  /**
   * Yazıcının sayılarından düştüğü an: son etiket daha kâğıtta olabilir, `cikti` kadar sonraki yanıtla çıkmış sayılır. Yazıcı
   * bir neden söylerken ya da susarken bu süre işlemez
   */
  yok?: number;
  /** Gönderildiğinden beri yazıcının kaç kez çıkarıldığı (ya da sunucunun yeniden açıldığı); yazıcı yanıt verince silinir */
  kopus?: number;
  /** Kişi baktı, çıkmış: çıktığı bilinmez denmez, yazıcıda durabileceği için izlenir */
  bakildi?: boolean;
}

interface Bellek {
  yol: string;
  /** Etiketlerin gittiği yazıcı: başka USB kapısında yolu değişir, bundan tanınır */
  kimlik?: YaziciKimlikKaydi;
  yanitli: boolean;
  koptu: boolean;
  /** Bellek silindi (`~JA`), yazıcının boş olduğunu (ya da yalnız ondan sonra gideni) söylemesi bekleniyor */
  silindi: boolean;
  /** Kişi "çıkmadı" dedi: içindekiler silinecek, komutu daha gitmedi. O zamana dek listede kalırlar */
  silinecek: boolean;
  obekler: BellekObegi[];
}

const BOS: Omit<Bellek, 'yol'> = { yanitli: false, koptu: false, silindi: false, silinecek: false, obekler: [] };
/** Hiç yanıt vermeyen yazıcının listesi büyümez */
const EN_COK_OBEK = 500;

/** undefined: kayıt daha okunmadı */
let bellek: Bellek | null | undefined;
/** Yazıcıdaki etiket: son yanıttaki sayı ve ondan sonra gönderilen */
let etiket = 0;
/**
 * Yazıcının sayılarının son değiştiği an. İzleme ve iş aynı saate bakar: yeni iş, izlemenin duruyor gördüğü sayacı baştan
 * beklemez. Boş `iz`: saat sıradaki yanıtla başlar
 */
let sayac = { iz: '', at: 0 };
/** Yazıcının en son bir neden söylediği ya da sustuğu an (`nedensizDurdu`) */
let engel = 0;
/** Yazıcı takılalı (ya da sunucu açılalı) yanıt verdi */
let sesli = false;
/** Hiç yanıt vermeden, nedensiz sustuğu sürenin başı; 0: susmuyor ya da nedeni belli (`sessiziBirak`) */
let sessiz = 0;
let kayitli = '';
let kaybolan: (obekler: BellekObegi[]) => void = () => undefined;

/** Sonucu bilinmeden kalan öbekleri işin kaydına yazan yer (server/services/etiket-is.ts) */
export const kaybolunca = (fn: typeof kaybolan): void => {
  kaybolan = fn;
};

/** Yazıcı köprüsü kurulunca: kayıt baştan okunur */
export function bellekSifirla(): void {
  bellek = undefined;
  etiket = 0;
  sesli = false;
  sayacSifirla();
  kayitli = '';
}

/** Yazıcı nedenini söyledi ya da değişti: sayacın duruşu baştan ölçülür */
export function sayacSifirla(): void {
  sayac = { iz: '', at: Date.now() };
  bellekEngeli();
}
/** Yazıcı neden söyledi ya da soru ona ulaşmadı: sayıları aynı kalsa da o süre `nedensizDurdu`ya girmez */
export function bellekEngeli(): void {
  engel = Date.now();
  sessiz = 0;
}
/**
 * Yazıcı susuyor: sayacın duruşu ve son etiketin kâğıda çıkma süresi, yeniden yanıt verince baştan ölçülür. `nedensiz`: hata
 * listesinde ve USB kapısında da bir neden yok
 */
export function bellekSustu(nedensiz: boolean): void {
  const basi = sessiz || Date.now();
  sayacSifirla();
  if (nedensiz) sessiz = basi;
  for (const o of oku()?.obekler ?? []) delete o.yok;
}
/** Yazıcının sayıları ne kadardır aynı (ms) */
export const sayacDurdu = (): number => Date.now() - sayac.at;
/** Yazıcı `sure` boyunca her soruyu yanıtladı, bir neden söylemedi ve sayısı hiç değişmedi */
export const nedensizDurdu = (sure: number): boolean => Date.now() - Math.max(sayac.at, engel) >= sure;

function oku(): Bellek | null {
  if (bellek === undefined) {
    const k = getSyncState<Pick<Bellek, 'yol' | 'kimlik' | 'silindi' | 'silinecek' | 'obekler'>>(ETIKET_BELLEK_KEY);
    // Sunucu kapalıyken yazıcı da kapanmış olabilir: boş çıkarsa etiketleri çıktı sayılmaz
    bellek = k?.obekler.length || k?.silindi || k?.silinecek ? { ...BOS, ...k, yanitli: true, koptu: true } : null;
    bellek?.obekler.forEach(kopar);
    etiket = bellek ? topla(bellek.obekler) : 0;
    kayitli = k ? JSON.stringify(k) : '';
  }
  return bellek;
}

/** Yanıt vermeyen yazıcının listesi saklanmaz (`bosalt`: saklanan eskisi silinir) */
function kaydet(m: Bellek, bosalt = false): void {
  if (!m.yanitli && !m.koptu && !bosalt) return;
  const k = { yol: m.yol, kimlik: m.kimlik, silindi: m.silindi, silinecek: m.silinecek, obekler: m.obekler };
  const metin = JSON.stringify(k);
  if (metin === kayitli || (!kayitli && !m.obekler.length && !m.silindi && !m.silinecek)) return;
  kayitli = metin;
  setSyncState(ETIKET_BELLEK_KEY, k);
}

const topla = (o: readonly BellekObegi[]) => o.reduce((n, x) => n + x.adet, 0);
const gercek = (o: BellekObegi) => o.is !== '';
const sorulur = (o: BellekObegi) => gercek(o) && !o.bakildi;
const kopar = (o: BellekObegi) => (o.kopus = (o.kopus ?? 0) + 1);

function kaybet(m: Bellek): void {
  const giden = m.obekler.filter(sorulur);
  Object.assign(m, { koptu: false, silindi: false, silinecek: false, obekler: [] });
  etiket = 0;
  kaydet(m, true);
  if (giden.length) kaybolan(giden);
}

/** Etiketin gittiği yazıcı (`BagliYazici`) */
type Yazici = { yol: string; kimlik: YaziciKimlikKaydi };

/** Bu yazıcının belleği; başka yazıcının kaydı ona geçmez, içindekilerin sonucu bilinmez kalır */
function al(yol: string): Bellek {
  const m = oku();
  if (m?.yol === yol) return m;
  if (m && (m.yanitli || m.koptu)) kaybet(m);
  etiket = 0;
  sesli = false;
  sayacSifirla();
  return (bellek = { yol, ...BOS, obekler: [] });
}

/**
 * Yazıcının sayıları (`~HS`): basılanlar listeden düşer. `cikti`: sayılardan düşen etiketin kâğıda da çıkması için geçen süre.
 * `soruldu`: sorunun gittiği an, duran sayacın süresine soru da girer. `engelli`: yazıcı bir neden söylüyor (kâğıt, kapak).
 * Yarım bıraktığı etiketi neden kalkınca baştan basar: sayıları boş olsa da son etiketi çıkmış sayılmaz.
 *
 * Çıkarılıp takılan yazıcı bir öbeği sayıyorsa o gönderildiğinden beri belleği silinmemiştir: aynı bağlantıda ondan önce
 * gidenler çıkmıştır. Daha önceki bağlantıda gidenler (`kopus`) silinmiş ya da çıkmış olabilir, bilinmez
 */
export function bellekYaniti(yol: string, { bekleyenIs, kalanEtiket }: Pick<ZplDurumu, 'bekleyenIs' | 'kalanEtiket'>, { cikti, soruldu, engelli }: { cikti: number; soruldu: number; engelli: boolean }, now = Date.now()): void {
  const m = al(yol);
  [sesli, sessiz] = [true, 0];
  const iz = `${bekleyenIs} ${kalanEtiket}`;
  if (iz !== sayac.iz) sayac = { iz, at: soruldu };
  const bos = !bekleyenIs && !kalanEtiket;
  const n = m.obekler.length;
  const icerde = Math.min(n, bekleyenIs + (kalanEtiket ? 1 : 0));
  const kayip = m.koptu ? m.obekler.slice(0, n - icerde).filter((o) => (o.kopus ?? 0) > (m.obekler[n - icerde]?.kopus ?? 0)) : [];
  // Geri gelen yazıcı saymıyor: silinmiş ya da son etiket yarım kalmış olabilir, hangisi olduğu neden kalkınca belli olur
  const belirsiz = engelli && kayip.length > 0;
  if (bos && !engelli && (m.koptu || !n)) m.silinecek = false;
  // İlk yanıttan önce gidenlerin sayılarda olmayanı çoktan çıktı
  const sure = m.yanitli ? cikti : 0;
  // Silindikten sonra deneme etiketi gitmiş olabilir: yazıcı ondan çoğunu saymıyorsa eskiler silinmiştir
  const yalnizYeni = bekleyenIs + (kalanEtiket ? 1 : 0) <= n && kalanEtiket <= (m.obekler[n - icerde]?.adet ?? 0);
  Object.assign(m, { yanitli: true, koptu: belirsiz, silindi: m.silindi && !yalnizYeni });
  // Basılmakta olan etiketin öbeği sayılardan düşmüş olabilir
  const yarim = engelli && !kalanEtiket ? n - icerde - 1 : n;
  m.obekler.forEach((o, x) => {
    if (belirsiz || x === yarim || x >= n - icerde) delete o.yok;
    else o.yok ??= now;
  });
  // Listede olmayan iş (başka programın, önceki bağlantının) tam öbek sayılır
  etiket = kalanEtiket + topla(bekleyenIs ? m.obekler.slice(-bekleyenIs) : []) + Math.max(0, bekleyenIs - n) * 5 + (yarim >= 0 && yarim < n ? 1 : 0);
  if (!belirsiz) {
    m.obekler = m.obekler.filter((o) => !kayip.includes(o));
    for (const o of m.obekler) delete o.kopus;
  }
  m.obekler = m.obekler.filter((o) => o.yok === undefined || now - o.yok < sure);
  if (bos && !engelli && !m.obekler.length) m.silinecek = false;
  kaydet(m);
  const giden = belirsiz ? [] : kayip.filter(sorulur);
  if (giden.length) kaybolan(giden);
}

/**
 * Etiketi varken çıkarılıp takılan (ya da sunucu yeniden açılan) yazıcı `sure` boyunca hiç yanıt vermedi, nedeni de yok:
 * daha beklenmez, takılalı yanıt vermemiş yazıcı sayılır. İçindekilerin sonucu bilinmez kalır
 */
export function sessiziBirak(yol: string, sure: number): void {
  const m = oku();
  if (m?.yol !== yol || !m.koptu || sesli || !sessiz || Date.now() - sessiz < sure) return;
  m.yanitli = false;
  kaybet(m);
}

/** Öbek yazıcıya geçti. Çıkarılıp takılan yazıcıda bekleyenler deneme etiketinden sonra da izlenir */
export function bellegeEkle({ yol, kimlik }: Yazici, o: BellekObegi): void {
  const m = al(yol);
  m.kimlik = kimlik;
  // İçi boşken çıkarılıp takılan yazıcı daha yanıt vermedi: hiç yanıt vermemiş sayılır, listesi saklanmaz
  if (m.koptu && !m.yanitli && !m.silindi && !m.obekler.length) m.koptu = false;
  // Kopyası durur: izlerken yazılan izler (`yok`, `kopus`) sonraki deneme etiketine geçmesin
  m.obekler = [...m.obekler, { ...o }].slice(-EN_COK_OBEK);
  etiket += o.adet;
  sayac.at = Date.now();
  kaydet(m);
}

/** Yazıcının belleği silindi: silinen öbekler döner. Boş olduğunu yazıcı söyleyene dek yeni etiket gitmez (`bellekSilindi`) */
export function bellekBosaldi({ yol, kimlik }: Yazici): BellekObegi[] {
  const m = al(yol);
  m.kimlik = kimlik;
  // Yanıt vermeyen yazıcının listesinde çoktan çıkanlar da durur, boşaldığını da söylemez
  const sayar = m.yanitli || m.koptu;
  const giden = sayar ? m.obekler.filter(gercek) : [];
  if (!m.silindi) sayac.at = Date.now();
  Object.assign(m, { silindi: sayar, silinecek: false, obekler: [] });
  etiket = 0;
  kaydet(m);
  return giden;
}

/** Yazıcının sayacı duruyor: içindekilerin sonucu bilinmez kalır, izlenmez */
export function bellekBirak(): void {
  const m = oku();
  if (m) kaybet(m);
}

/** Yazıcı çıkarıldı ya da kapandı: belleği silinmiş olabilir, takılınca yeniden yanıt vermesi beklenir */
export function bellekKoptu(yol: string): void {
  const m = oku();
  if (m?.yol !== yol) return;
  sesli = false;
  sayacSifirla();
  if (m.yanitli || m.koptu) {
    m.obekler.forEach(kopar);
    Object.assign(m, { yanitli: false, koptu: true });
    kaydet(m);
  } else bellek = null;
}

/** Köprü düştü ya da durdu: yazıcı o sırada kapatılıp açılsa da görülmez, içinde etiket varsa çıkarılmış sayılır */
export function bellekKoprusuDustu(): void {
  const m = oku();
  if (m && bellekYanitli(m.yol) && !bellekKopuk() && (m.silindi || m.obekler.length)) bellekKoptu(m.yol);
}

/** Aynı yazıcı başka USB kapısında: bekleyenler onda olabilir, çıkarılıp takılmış yazıcı gibi yanıtı beklenir */
export function bellekTasi(yol: string): void {
  const m = oku();
  if (!m || m.yol === yol) return;
  m.yol = yol;
  bellekKoptu(yol);
}

/**
 * Kişi yarıda kalan işin son etiketlerini yanıtladı. `cikti`: bakılmış, yeniden sorulmaz; sayısını söyleyen yazıcıda durabileceği
 * için yazıcı onları saymayana dek izlenir. Değilse yeniden basılacaklar: yazıcıda duranlar her şeyden önce silinir
 * (`bellekSilinecek`), iki kez çıkmaz. Liste bu arada bırakıldıysa da (`bellekBirak`, `sessiziBirak`) silinir: yazıcı onları
 * tutuyor olabilir
 */
export function bellekYanitlandi({ yol, kimlik }: Yazici, is: string, cikti: boolean): void {
  const m = oku() ?? (cikti ? null : (bellek = { yol, kimlik, ...BOS, obekler: [] }));
  if (!m) return;
  const bizim = m.obekler.filter((o) => o.is === is);
  if (!cikti) {
    if (m.yol !== yol && !bizim.length) return;
    m.silinecek = true;
  } else if (m.yanitli || m.koptu) for (const o of bizim) o.bakildi = true;
  else if (bizim.length) {
    m.obekler = m.obekler.filter((o) => o.is !== is);
    etiket = topla(m.obekler);
  }
  kaydet(m);
}

/**
 * Yazıcı takılalı en az bir kez yanıt verdi: susarsa bir nedeni vardır. Çıkarılıp takılan yazıcıda etiket kalmış olabilirse
 * de öyle sayılır (kablosu çıkan yazıcının belleği silinmez): boş olduğunu söylemeden yeni etiket gitmez
 */
export const bellekYanitli = (yol: string): boolean => {
  const m = oku();
  return m?.yol === yol && (m.yanitli || (m.koptu && (m.silindi || m.obekler.length > 0)));
};
export const bellekYolu = (): string | null => oku()?.yol ?? null;
export const bellekKimligi = (): YaziciKimlikKaydi | null => oku()?.kimlik ?? null;
export const bellekSilindi = (): boolean => !!oku()?.silindi;
/** Belleği silinen yazıcının sayısı `sure` boyunca nedensiz durdu: komut ona ulaştı, sayısı boşalmayı göstermiyor. Daha beklenmez */
export const bosalmaz = (sure: number): boolean => bellekSilindi() && nedensizDurdu(sure);
export const bellekSilinecek = (): boolean => !!oku()?.silinecek;
export const bellekEtiketi = (): number => (oku(), etiket);
/** Çıktığı bilinmeyen öbekler, en eskisi başta */
export const bellektekiler = (): BellekObegi[] => (oku()?.obekler ?? []).filter(gercek);
/** Kapanan ya da çıkarılan yazıcıda kalanlar: geri gelip dolu olduğunu söyleyene dek çıktıkları bilinmez */
export const bellekteKopanlar = (): BellekObegi[] => (bellekKopuk() ? bellektekiler().filter(sorulur) : []);
/** İşin çıktığı bilinmeyen öbekleri; null: yazıcı sayı söylemiyor, bilinmez */
export const isinBellegi = (is: string): BellekObegi[] | null => {
  const m = oku();
  return m && (m.yanitli || m.koptu) ? m.obekler.filter((o) => o.is === is).map(({ yok: _yok, ...o }) => o) : null;
};
/** Yazıcı kapandı ya da çıkarıldı, geri gelip dolu olduğunu söyleyene dek içindekilerin sonucu bilinmez */
export const bellekKopuk = (): boolean => {
  const m = oku();
  return !!m?.koptu && !m.yanitli;
};

type Sayi = { kopya: number; stoktan?: boolean; elle?: number };
/** Aynı ürünün iki sayısı: biri stoktan geldiyse toplam da öyledir, elle yazılan yanı ayrı durur (`elle`) */
export function sayiTopla(a: Sayi | undefined, b: Sayi): { kopya: number; stoktan?: true; elle?: number } {
  const elle = (s: Sayi | undefined) => (!s ? 0 : s.stoktan ? (s.elle ?? 0) : s.kopya);
  const [kopya, yazilan] = [(a?.kopya ?? 0) + b.kopya, elle(a) + elle(b)];
  return { kopya, ...(a?.stoktan || b.stoktan ? { stoktan: true as const, ...(yazilan ? { elle: yazilan } : {}) } : {}) };
}

/** Aynı ürünün etiketleri tek satırda */
export function adlariyla(obekler: readonly Pick<BellekObegi, 'productId' | 'ad' | 'adet' | 'stoktan'>[]): AdliEtiket[] {
  const m = new Map<string, AdliEtiket>();
  for (const o of obekler) {
    const s = m.get(o.productId);
    m.set(o.productId, { ad: s?.ad ?? o.ad, ...sayiTopla(s, { kopya: o.adet, stoktan: o.stoktan }) });
  }
  return [...m.values()];
}
