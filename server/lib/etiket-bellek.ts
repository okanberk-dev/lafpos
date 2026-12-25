import type { ZplDurumu } from '@shared/etiket-dil';
import type { AdliEtiket } from '@shared/etiket-ekrani';
import { getSyncState, setSyncState } from './settings';

/**
 * Zebra'nın belleği: gönderilmiş, çıktığı daha bilinmeyen etiketler (ZPL; öbür yazıcılarda hiç kullanılmaz). Yazıcı kaç
 * etiketinin kaldığını `~HS` yanıtında sayıyla söyler, hangileri olduğu gönderim sırasından bilinir. Yazıcı takılalı bir kez
 * bile yanıt vermediyse (`yanitli` değil) sayı bilinmez: iş onu beklemez, listesi yalnız bu süreçte durur. Yanıt verenin
 * listesi saklanır (`sync_state`): sunucu yeniden açılınca da içindeki etiketin fiyatı izlenir.
 *
 * Yazıcı çıkarılırsa ya da kapanırsa (`koptu`) içindekiler silinmiş olabilir: geri gelip hâlâ dolu olduğunu söylerse izleme
 * sürer, boşsa etiketlerin çıkıp çıkmadığı bilinmez ve söylenir (`kaybolunca`). Çıktı sayılmaz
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
  /**
   * Yazıcının sayılarından düştüğü an: son etiket daha kâğıtta olabilir, `cikti` kadar sonraki yanıtla çıkmış sayılır. Yazıcı
   * bir neden söylerken ya da susarken bu süre işlemez
   */
  yok?: number;
}

interface Bellek {
  yol: string;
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
}
/** Yazıcı susuyor: sayacın duruşu ve son etiketin kâğıda çıkma süresi, yeniden yanıt verince baştan ölçülür */
export function bellekSustu(): void {
  sayacSifirla();
  for (const o of oku()?.obekler ?? []) delete o.yok;
}
/** Yazıcının sayıları ne kadardır aynı (ms) */
export const sayacDurdu = (): number => Date.now() - sayac.at;
/** Yazıcı `sure` boyunca her soruyu yanıtladı, bir neden söylemedi ve sayısı hiç değişmedi */
export const nedensizDurdu = (sure: number): boolean => Date.now() - Math.max(sayac.at, engel) >= sure;

function oku(): Bellek | null {
  if (bellek === undefined) {
    const k = getSyncState<Pick<Bellek, 'yol' | 'silindi' | 'silinecek' | 'obekler'>>(ETIKET_BELLEK_KEY);
    // Sunucu kapalıyken yazıcı da kapanmış olabilir: boş çıkarsa etiketleri çıktı sayılmaz
    bellek = k?.obekler.length || k?.silindi ? { ...BOS, ...k, yanitli: true, koptu: true } : null;
    etiket = bellek ? topla(bellek.obekler) : 0;
    kayitli = k ? JSON.stringify(k) : '';
  }
  return bellek;
}

/** Yanıt vermeyen yazıcının listesi saklanmaz (`bosalt`: saklanan eskisi silinir) */
function kaydet(m: Bellek, bosalt = false): void {
  if (!m.yanitli && !m.koptu && !bosalt) return;
  const k = { yol: m.yol, silindi: m.silindi, silinecek: m.silinecek, obekler: m.obekler };
  const metin = JSON.stringify(k);
  if (metin === kayitli || (!kayitli && !m.obekler.length && !m.silindi)) return;
  kayitli = metin;
  setSyncState(ETIKET_BELLEK_KEY, k);
}

const topla = (o: readonly BellekObegi[]) => o.reduce((n, x) => n + x.adet, 0);
const gercek = (o: BellekObegi) => o.is !== '';

function kaybet(m: Bellek): void {
  const giden = m.obekler.filter(gercek);
  Object.assign(m, { koptu: false, silindi: false, silinecek: false, obekler: [] });
  etiket = 0;
  kaydet(m, true);
  if (giden.length) kaybolan(giden);
}

/** Bu yazıcının belleği; başka yazıcının kaydı ona geçmez, içindekilerin sonucu bilinmez kalır */
function al(yol: string): Bellek {
  const m = oku();
  if (m?.yol === yol) return m;
  if (m && (m.yanitli || m.koptu)) kaybet(m);
  etiket = 0;
  sayacSifirla();
  return (bellek = { yol, ...BOS, obekler: [] });
}

/**
 * Yazıcının sayıları (`~HS`): basılanlar listeden düşer. `cikti`: sayılardan düşen etiketin kâğıda da çıkması için geçen süre.
 * `soruldu`: sorunun gittiği an, duran sayacın süresine soru da girer. `engelli`: yazıcı bir neden söylüyor (kâğıt, kapak).
 * Yarım bıraktığı etiketi neden kalkınca baştan basar: sayıları boş olsa da son etiketi çıkmış sayılmaz
 */
export function bellekYaniti(yol: string, { bekleyenIs, kalanEtiket }: Pick<ZplDurumu, 'bekleyenIs' | 'kalanEtiket'>, { cikti, soruldu, engelli }: { cikti: number; soruldu: number; engelli: boolean }, now = Date.now()): void {
  const m = al(yol);
  const iz = `${bekleyenIs} ${kalanEtiket}`;
  if (iz !== sayac.iz) sayac = { iz, at: soruldu };
  const bos = !bekleyenIs && !kalanEtiket;
  // Geri gelen yazıcı boş: içindekiler silinmiş ya da son etiket yarım kalmış olabilir, hangisi olduğu neden kalkınca belli olur
  const belirsiz = m.koptu && bos && engelli && m.obekler.length > 0;
  if (m.koptu && bos && !belirsiz) kaybet(m);
  // İlk yanıttan önce gidenlerin sayılarda olmayanı çoktan çıktı
  const sure = m.yanitli ? cikti : 0;
  const n = m.obekler.length;
  const icerde = Math.min(n, bekleyenIs + (kalanEtiket ? 1 : 0));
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
  m.obekler = m.obekler.filter((o) => o.yok === undefined || now - o.yok < sure);
  if (!m.obekler.length) m.silinecek = false;
  kaydet(m);
}

/** Öbek yazıcıya geçti */
export function bellegeEkle(yol: string, o: BellekObegi): void {
  const m = al(yol);
  if (m.koptu && !m.yanitli) kaybet(m);
  m.obekler = [...m.obekler, o].slice(-EN_COK_OBEK);
  etiket += o.adet;
  sayac.at = Date.now();
  kaydet(m);
}

/** Yazıcının belleği silindi: silinen öbekler döner. Boş olduğunu yazıcı söyleyene dek yeni etiket gitmez (`bellekSilindi`) */
export function bellekBosaldi(yol: string): BellekObegi[] {
  const m = al(yol);
  const giden = m.obekler.filter(gercek);
  if (!m.silindi) sayac.at = Date.now();
  Object.assign(m, { silindi: true, silinecek: false, obekler: [] });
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
  sayacSifirla();
  if (m.yanitli || m.koptu) {
    Object.assign(m, { yanitli: false, koptu: true });
    kaydet(m);
  } else bellek = null;
}

/**
 * Kişi yarıda kalan işin son etiketlerini yanıtladı. `cikti`: bakılmış, izlenmez (yazıcı hâlâ dolu olabilirse izlenir).
 * Değilse yeniden basılacaklar: yazıcıda duranlar her şeyden önce silinir (`bellekSilinecek`), iki kez çıkmaz
 */
export function bellekYanitlandi(is: string, cikti: boolean): void {
  const m = oku();
  if (!m || (cikti && !m.koptu) || !m.obekler.some((o) => o.is === is)) return;
  if (cikti) {
    m.obekler = m.obekler.filter((o) => o.is !== is);
    etiket = topla(m.obekler);
  } else m.silinecek = true;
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
export const bellekSilindi = (): boolean => !!oku()?.silindi;
/** Belleği silinen yazıcının sayısı `sure` boyunca nedensiz durdu: komut ona ulaştı, sayısı boşalmayı göstermiyor. Daha beklenmez */
export const bosalmaz = (sure: number): boolean => bellekSilindi() && nedensizDurdu(sure);
export const bellekSilinecek = (): boolean => !!oku()?.silinecek;
export const bellekEtiketi = (): number => (oku(), etiket);
/** Çıktığı bilinmeyen öbekler, en eskisi başta */
export const bellektekiler = (): BellekObegi[] => (oku()?.obekler ?? []).filter(gercek);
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

/** Aynı ürünün etiketleri tek satırda */
export function adlariyla(obekler: readonly Pick<BellekObegi, 'productId' | 'ad' | 'adet'>[]): AdliEtiket[] {
  const m = new Map<string, AdliEtiket>();
  for (const o of obekler) {
    const s = m.get(o.productId);
    if (s) s.kopya += o.adet;
    else m.set(o.productId, { ad: o.ad, kopya: o.adet });
  }
  return [...m.values()];
}
