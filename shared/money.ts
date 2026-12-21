/**
 * Para her yerde kuruş (alt birim) cinsinden tam sayıdır (1 ₺ = 100 kuruş; 1 KES = 100 cent). Kayan nokta yalnız gösterimde ve
 * oran hesabının ara adımında kullanılır; sonuç her zaman yarım-yukarı yuvarlanmış tam kuruştur.
 */
export type Kurus = number;

// ─── Para biçimi (KP-5a; şube profilinin `paraBirimi`, `yerel` ve `kesir`'i, shared/profil.ts) ─────────────────

/** Biçimleyicinin okuduğu profil alanları */
export interface ParaProfili {
  paraBirimi: string;
  /** Sayı biçimi (BCP 47): ondalık ve binlik ayracı */
  yerel: string;
  /** Gösterimdeki ve toplamdaki ondalık hane; saklanan tutar hep alt birim (1/100) tam sayıdır */
  kesir: number;
}

/** Profili gelmeyen kasanın para biçimi: bugünkü Türk lirası */
export const VARSAYILAN_PARA: Readonly<ParaProfili> = Object.freeze({ paraBirimi: 'TRY', yerel: 'tr-TR', kesir: 2 });

/**
 * Para birimlerinin simgesi (tek yer). Simge tutarın önünde; `ara` simge ile sayı arasındaki boşluk. KES kod olarak yazılır
 * ("KES 5,260", madamecoco.co.ke'nin yazımı); Intl'in para birimi biçimine güvenilmez (ICU sürümüne göre "Ksh" ya da
 * "KES" ve boşluk değişir; Node, tarayıcı ve yazıcı çıktısı aynı olmalı)
 */
export const PARA_SIMGELERI: Record<string, ParaBirimiTanimi> = {
  TRY: {
    simge: '₺',
    ara: '',
    yerel: 'tr-TR',
    kesir: 2,
    ad: 'lira',
    adEn: 'lira',
    altAd: 'kuruş',
    altAdEn: 'kurus',
    fisEki: 'TL',
    // Bugünkü sayım listesi ve sırası (src/lib/cashCount.ts'ten taşındı; saklanan `b:<kuruş>` anahtarları aynı)
    kupurler: [20000, 10000, 5000, 2000, 1000, 500, 100, 50, 25, 10, 5],
    oneriNotlari: [1000, 2000, 5000, 10000, 20000],
  },
  KES: {
    simge: 'KES',
    ara: '\u00a0',
    yerel: 'en-KE',
    kesir: 0,
    ad: 'şilin',
    adEn: 'shilling',
    altAd: 'sent',
    altAdEn: 'cent',
    fisEki: null,
    // Banknot 1000, 500, 200, 100, 50; madeni 40, 20, 10, 5, 1 (tam şilin: kuruşlu küpür yok)
    kupurler: [100000, 50000, 20000, 10000, 5000, 4000, 2000, 1000, 500, 100],
    oneriNotlari: [5000, 10000, 20000, 50000, 100000],
  },
};

/** Para biriminin tablo satırı (simge, adlar, küpürler); yazımı biçimleyici yapar */
export interface ParaBirimiTanimi {
  /** Tutarın önündeki simge ya da kod */
  simge: string;
  /** Simge ile sayı arasındaki boşluk */
  ara: string;
  yerel: string;
  kesir: number;
  /** Ana birimin Türkçe adı (hata metni): "lira", "şilin" */
  ad: string;
  /** Ana birimin İngilizce adı */
  adEn: string;
  /** Alt birimin Türkçe adı; yalnız kesir > 0 iken anılır */
  altAd: string;
  altAdEn: string;
  /** Fişte tutarın ardındaki son ek (Türk lirasının "1.234,50 TL" yazımı); yoksa fiş simgeli tutarı yazar */
  fisEki: string | null;
  /** Kasa sayımının banknot ve madeni paraları (alt birim), büyükten küçüğe: sayım satırları bu sırayla */
  kupurler: readonly Kurus[];
  /** Nakit önerisinin yuvarladığı banknotlar (alt birim), küçükten büyüğe (`suggestCash`) */
  oneriNotlari: readonly Kurus[];
}

/** Ayrıştırıcının tutardan sildiği simge ve kodlar (büyük-küçük harf fark etmez) */
const SIMGE_RE = /KES|KSh|TL|₺/gi;

export interface ParaBicimi {
  readonly paraBirimi: string;
  readonly yerel: string;
  readonly kesir: number;
  /** Simgeli tutar: "₺1.234,50", "KES 5,260" */
  tl(k: Kurus): string;
  /** Simgesiz tutar (fiş ve tablolar): "1.234,50", "5,260" */
  tlPlain(k: Kurus): string;
  /** Simgesiz, gereksiz sıfırsız (dar yerler): "85", "85,5"; kesir 0'da tlPlain ile aynı */
  tlCompact(k: Kurus): string;
  /** Dar yerler için simgeli kısa tutar: "₺85", "₺85,50"; kesir 0'da tl ile aynı */
  tlShort(k: Kurus): string;
  /** İki ondalıkla simgeli tutar (KDV matrahı ve vergisi kuruş hassasiyetindedir): TRY'de tl ile aynı */
  tlKesin(k: Kurus): string;
  /** İki ondalıkla simgesiz tutar: TRY'de tlPlain ile aynı */
  tlKesinPlain(k: Kurus): string;
  /** Kullanıcının yazdığı tutar → alt birim; tanınmazsa null. Kesir 0'da tam ana birime yarım-yukarı yuvarlanır */
  parse(input: string): Kurus | null;
  /** Simge ya da kod tek başına (girdi alanı eki, tablo başlığı): "₺", "KES" */
  readonly simge: string;
  /** Simge ile sayı arasındaki boşluk ("" ya da bölünmez boşluk) */
  readonly ara: string;
  /** Fişin son ekli yazımı: TRY "1.234,50 TL" (bugünkü `${tlPlain(k)} TL`); son eki olmayan birim simgeli ("KES 5,260") */
  tlFis(k: Kurus): string;
  /** Tutar girdisinin yer tutucusu: "0,00", "0" */
  readonly yerTutucu: string;
  /** Simgeli tutarı, simgeyi ve tutarı parça parça verir: ["₺", "1.234", ",50"], ["KES\u00a0", "5,260", ""]; eksi işaret sayıda */
  tlParcalari(k: Kurus): { simge: string; tam: string; kesir: string };
}

/**
 * Profilin geçerli para alanları (fırlatmaz): tanınmayan para birimi varsayılana (Türk lirası), bozuk yerel ya da kesir para
 * biriminin olağanına düşer
 */
function paraAlanlari(p?: Partial<ParaProfili> | null): ParaProfili {
  const birim = p?.paraBirimi ? PARA_SIMGELERI[p.paraBirimi] : undefined;
  if (!birim) return { ...VARSAYILAN_PARA };
  const kesir = Number.isInteger(p?.kesir) && (p!.kesir as number) >= 0 && (p!.kesir as number) <= 3 ? (p!.kesir as number) : birim.kesir;
  let yerel = typeof p?.yerel === 'string' && p.yerel ? p.yerel : birim.yerel;
  try {
    new Intl.NumberFormat(yerel);
  } catch {
    yerel = birim.yerel;
  }
  return { paraBirimi: p!.paraBirimi!, yerel, kesir };
}

/** Tutar kuruş hassasiyetinden kaba mı yuvarlanır: kesir 0'da 100 (tam ana birim), 1'de 10; 2 ve üstünde 1 (kuruş) */
export function birimAdimi(kesir: number): number {
  return kesir >= 2 ? 1 : kesir === 1 ? 10 : 100;
}

/** Alt birim tutarı ana birimin (kesir 0'da tam şilin) katına yarım-yukarı yuvarlar; kesir 2'de tutar aynen döner */
export function birimeYuvarla(k: Kurus, kesir: number): Kurus {
  const adim = birimAdimi(kesir);
  return adim === 1 ? k : roundHalfUp(k / adim) * adim;
}

/** Tutar profilin yazılabilir birimi mi (kesir 0'da 100'ün katı); kesir 2'de her tam sayı kuruş */
export function tamBirimMi(k: Kurus, kesir: number): boolean {
  return Number.isInteger(k) && k % birimAdimi(kesir) === 0;
}

/**
 * Ana birimin katı olmayan tutarın hata metni (sunucu 400 `tam_birim`; ekran aynı metni gösterir): "Ödeme tutarı tam şilin
 * olmalı (ör. KES 5,260)". Kesir 1'de "tek ondalıklı"
 */
export function tamBirimMetni(alan: string, kesir = paraKesri()): string {
  const ad = PARA_SIMGELERI[etkin.paraBirimi]?.ad ?? 'birim';
  return kesir === 1 ? `${alan} en çok bir ondalıklı olmalı (ör. ${etkin.tl(526050)})` : `${alan} tam ${ad} olmalı (ör. ${etkin.tl(526000)})`;
}

/**
 * Bugünkü Türk lirası biçimi: Intl nesneleri ve mantık KP-5a'dan önceki shared/money.ts'in aynısı (bayt bayt aynı çıktı;
 * tests/para-sabit.test.ts)
 */
function turkLirasi(): ParaBicimi {
  const currency = new Intl.NumberFormat('tr-TR', {
    style: 'currency',
    currency: 'TRY',
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
  const plain = new Intl.NumberFormat('tr-TR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const compact = new Intl.NumberFormat('tr-TR', { minimumFractionDigits: 0, maximumFractionDigits: 2 });
  /** 123450 -> "₺1.234,50" */
  const tl = (k: Kurus) => currency.format(k / 100);
  /** 123450 -> "1.234,50" */
  const tlPlain = (k: Kurus) => plain.format(k / 100);
  return {
    ...VARSAYILAN_PARA,
    tl,
    tlPlain,
    /** 8500 -> "85", 8550 -> "85,5" */
    tlCompact: (k) => compact.format(k / 100),
    /** 8500 -> "₺85", 8550 -> "₺85,50" */
    tlShort: (k) => (k % 100 === 0 ? `₺${compact.format(k / 100)}` : tl(k)),
    tlKesin: tl,
    tlKesinPlain: tlPlain,
    parse: parseTurkLirasi,
    simge: '₺',
    ara: '',
    /** 123450 -> "1.234,50 TL" (fişlerin bugünkü yazımı) */
    tlFis: (k) => `${tlPlain(k)} TL`,
    yerTutucu: '0,00',
    tlParcalari: (k) => parcalara(tl(k), '₺', '', 2),
  };
}

/**
 * Simgeli metni simge, tam kısım ve ondalık kuyruğa ayırır: "₺1.234,50" → ₺ / 1.234 / ,50; "-₺1,50" → ₺ / -1 / ,50;
 * "KES 5,260" → "KES " / 5,260 / ""
 */
function parcalara(metin: string, simge: string, ara: string, kesir: number): { simge: string; tam: string; kesir: string } {
  const eksi = metin.startsWith('-');
  const govde = (eksi ? metin.slice(1) : metin).slice(simge.length + ara.length);
  const n = kesir > 0 ? kesir + 1 : 0;
  const tam = n ? govde.slice(0, -n) : govde;
  return { simge: `${simge}${ara}`, tam: eksi ? `-${tam}` : tam, kesir: n ? govde.slice(-n) : '' };
}

/**
 * "12", "12,5", "12.50", "1.234,56", "₺ 1 234,56" kabul edilir (bugünkü parseTL). Tanınmayan girdi için null
 */
function parseTurkLirasi(input: string): Kurus | null {
  let s = input.replace(/[₺\s]|TL/gi, '').trim();
  if (!s) return null;
  const neg = s.startsWith('-');
  if (neg) s = s.slice(1);
  const lastComma = s.lastIndexOf(',');
  const lastDot = s.lastIndexOf('.');
  if (lastComma > -1 && lastDot > -1) {
    // Hangisi sondaysa ondalık ayracıdır, diğeri binlik.
    if (lastComma > lastDot) s = s.replace(/\./g, '').replace(',', '.');
    else s = s.replace(/,/g, '');
  } else if (lastComma > -1) {
    s = s.replace(',', '.');
  } else if (lastDot > -1) {
    // "1.234" binlik mi ondalık mı? Noktadan sonra tam 3 hane ve birden çok nokta/uzun sayı varsa binlik say.
    const parts = s.split('.');
    if (parts.length > 2 || (parts.length === 2 && parts[1].length === 3 && parts[0].length >= 1 && !/^0$/.test(parts[0]))) {
      s = parts.join('');
    }
  }
  return kurusOf(s, neg);
}

/** "1234.5" biçimindeki (nokta ondalık, binliksiz) metin → kuruş; iki haneden uzun kesir kuruşa yuvarlanır ("0.255" -> 26) */
function kurusOf(s: string, neg: boolean): Kurus | null {
  if (!/^\d+(\.\d*)?$/.test(s)) return null;
  const [whole, frac = ''] = s.split('.');
  const value = Number(whole) * 100 + roundHalfUp(Number(`0.${frac || '0'}`) * 100);
  return neg ? -value : value;
}

/** Yerelin ondalık ve binlik ayracı (Intl'den) */
function ayraclar(yerel: string): { ondalik: string; binlik: string } {
  const parts = new Intl.NumberFormat(yerel, { minimumFractionDigits: 1, useGrouping: true }).formatToParts(12345.6);
  const ondalik = parts.find((x) => x.type === 'decimal')?.value ?? '.';
  const binlik = parts.find((x) => x.type === 'group')?.value ?? (ondalik === ',' ? '.' : ',');
  return { ondalik, binlik };
}

/**
 * Türk lirası dışındaki (ya da başka yerel ya da kesirli TRY) biçim: sayı yerelin ondalık biçimleyicisiyle, simge
 * tablodan elle (`PARA_SIMGELERI`). Eksi işaret simgenin önünde ("-KES 5,260")
 */
function genelBicim(p: ParaProfili): ParaBicimi {
  const { simge, ara, fisEki } = PARA_SIMGELERI[p.paraBirimi] ?? PARA_SIMGELERI[VARSAYILAN_PARA.paraBirimi]!;
  const sabit = (n: number) => new Intl.NumberFormat(p.yerel, { minimumFractionDigits: n, maximumFractionDigits: n });
  const duz = sabit(p.kesir);
  const kesin = sabit(2);
  const kisa = new Intl.NumberFormat(p.yerel, { minimumFractionDigits: 0, maximumFractionDigits: p.kesir });
  const sayi = (f: Intl.NumberFormat, k: Kurus) => {
    const metin = f.format(Math.abs(k) / 100);
    // Sıfıra yuvarlanan eksi tutar "-0" yazılmaz
    return k < 0 && /[1-9]/.test(metin) ? `-${metin}` : metin;
  };
  const simgeli = (f: Intl.NumberFormat, k: Kurus) => {
    const metin = sayi(f, k);
    return metin.startsWith('-') ? `-${simge}${ara}${metin.slice(1)}` : `${simge}${ara}${metin}`;
  };
  const { ondalik, binlik } = ayraclar(p.yerel);
  const adim = birimAdimi(p.kesir);
  const tl = (k: Kurus) => simgeli(duz, k);
  return {
    ...p,
    tl,
    tlPlain: (k) => sayi(duz, k),
    tlCompact: (k) => sayi(kisa, k),
    tlShort: (k) => (k % 100 === 0 ? simgeli(kisa, k) : tl(k)),
    tlKesin: (k) => simgeli(kesin, k),
    tlKesinPlain: (k) => sayi(kesin, k),
    simge,
    ara,
    tlFis: (k) => (fisEki ? `${sayi(duz, k)} ${fisEki}` : tl(k)),
    yerTutucu: sayi(duz, 0),
    tlParcalari: (k) => parcalara(tl(k), simge, ara, p.kesir),
    parse(input) {
      let s = input.replace(SIMGE_RE, '').replace(/\s/g, '').trim();
      if (!s) return null;
      const neg = s.startsWith('-');
      if (neg) s = s.slice(1);
      const sonOndalik = s.lastIndexOf(ondalik);
      const sonBinlik = s.lastIndexOf(binlik);
      if (sonOndalik > -1 && sonBinlik > -1) {
        // İkisi de varsa sondaki ondalıktır (yerelin tersi yazılmışsa da: "1.234,56" en-KE'de 1234,56)
        const [o, b] = sonOndalik > sonBinlik ? [ondalik, binlik] : [binlik, ondalik];
        const i = s.lastIndexOf(o);
        s = `${s.slice(0, i).split(b).join('')}.${s.slice(i + 1)}`;
      } else if (sonBinlik > -1) {
        // Yalnız binlik ayracı: üçerli öbekse binlik ("5,260", "1,234,567"), değilse ondalık yazılmış sayılır ("12,5")
        s = new RegExp(`^\\d{1,3}(${kacis(binlik)}\\d{3})+$`).test(s) ? s.split(binlik).join('') : s.split(binlik).length === 2 ? s.replace(binlik, '.') : '';
      } else if (sonOndalik > -1 && ondalik !== '.') {
        s = s.replace(ondalik, '.');
      }
      const k = kurusOf(s, neg);
      return k == null || adim === 1 ? k : birimeYuvarla(k, p.kesir);
    },
  };
}

const kacis = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

const TURK_LIRASI = turkLirasi();

/**
 * Profilin para biçimi (saf): TRY, tr-TR ve kesir 2 bugünkü Türk lirası biçimidir (aynı nesneler); başka profil sayıyı
 * yerelin ondalık biçimleyicisiyle, simgeyi tablodan yazar. Tanınmayan para birimi ya da bozuk yerel varsayılana düşer
 */
export function paraBicimi(profil?: Partial<ParaProfili> | null): ParaBicimi {
  const p = paraAlanlari(profil);
  return p.paraBirimi === VARSAYILAN_PARA.paraBirimi && p.yerel === VARSAYILAN_PARA.yerel && p.kesir === VARSAYILAN_PARA.kesir ? TURK_LIRASI : genelBicim(p);
}

/**
 * Süreçteki para biçimi: kasa sunucusu (açılışta ve profil uygulanınca; server/lib/para.ts) ve kasa ekranı (açılış
 * verisinin profilinden; src/lib/para.ts) kurar. AsilPOS Uzaktan'ın ekranı da aynı yerden, seçili kasanın açılış
 * verisindeki profille kurar ("Tümü"de profil yok sayılır: Türk lirası; KP-11/2). Bulut işlevleri (`api/`) ve Uzaktan
 * yönetimin ekranları (`src/pages/kontrol/`) hiç kurmaz: bulutta tek süreç birçok kasaya hizmet eder, varsayılan kalır;
 * yönetim ekranları kurulanı okur (tests/para-bicimi.test.ts tarar)
 */
let etkin: ParaBicimi = TURK_LIRASI;

/** Süreçteki para biçimini profilden kurar; `null` ya da eksik profil varsayılan (Türk lirası) */
export function paraAyarla(profil?: Partial<ParaProfili> | null): ParaBicimi {
  etkin = paraBicimi(profil);
  return etkin;
}

/** Süreçteki para biçimi (ve kesri: adisyon hesabına verilen tek okuma noktası `paraKesri`) */
export function paraAyari(): ParaBicimi {
  return etkin;
}

/** Süreçteki kesir: sunucu ve ekran adisyon hesabına (shared/order-calc.ts) bunu verir */
export function paraKesri(): number {
  return etkin.kesir;
}

/** 123450 -> "₺1.234,50" */
export function tl(k: Kurus): string {
  return etkin.tl(k);
}

/** 123450 -> "1.234,50" (para birimi simgesi olmadan, fiş ve tablolar için) */
export function tlPlain(k: Kurus): string {
  return etkin.tlPlain(k);
}

/** 8500 -> "85", 8550 -> "85,5" (ürün düğmeleri gibi dar yerler için) */
export function tlCompact(k: Kurus): string {
  return etkin.tlCompact(k);
}

/** 8500 -> "₺85", 8550 -> "₺85,50": dar yerler (masa, ürün kartı) için kısa tutar; simge tl() ile aynı yerde */
export function tlShort(k: Kurus): string {
  return etkin.tlShort(k);
}

/**
 * Simgeli tutar iki parçada (Keel: rakam iri, kuruş soluk): ["₺1.234", ",50"]; kesir 0'da kuyruk boş (["KES 5,260", ""]).
 * Kuyruk ondalık ayraç ve kesir haneleridir; TRY'de bugünkü `tl(k).slice(0, -3)` ve `.slice(-3)`'ün aynısı
 */
export function tlParcala(k: Kurus): [string, string] {
  const t = etkin.tl(k);
  const n = etkin.kesir > 0 ? etkin.kesir + 1 : 0;
  return n ? [t.slice(0, -n), t.slice(-n)] : [t, ''];
}

/** KDV matrahı ve vergisi: kesir 0'da da iki ondalık ("KES 4,534.48"); TRY'de tl ile aynı */
export function tlKesin(k: Kurus): string {
  return etkin.tlKesin(k);
}

/** KDV matrahı ve vergisi, simgesiz (fiş ve Z'nin KDV tablosu); TRY'de tlPlain ile aynı */
export function tlKesinPlain(k: Kurus): string {
  return etkin.tlKesinPlain(k);
}

/** Süreçteki para biriminin simgesi ya da kodu tek başına (girdi alanı eki, tablo başlığı "Tutar (₺)"): "₺", "KES" */
export function paraSimgesi(): string {
  return etkin.simge;
}

/** Simge parçası, sayının önüne konduğu biçimiyle (boşluk dahil): "₺", "KES\u00a0" */
export function paraSimgeOnu(): string {
  return `${etkin.simge}${etkin.ara}`;
}

/**
 * Para biriminin adı: ana birim ve (kesir > 0 iken) alt birim. Türkçe "lira" / "kuruş", "şilin" / null (tam şilin);
 * İngilizce "lira" / "kurus", "shilling" / null
 */
export function paraAdi(dil: 'tr' | 'en' = 'tr', p: Pick<ParaBicimi, 'paraBirimi' | 'kesir'> = etkin): { ana: string; alt: string | null } {
  const t = PARA_SIMGELERI[p.paraBirimi] ?? PARA_SIMGELERI[VARSAYILAN_PARA.paraBirimi]!;
  return dil === 'en' ? { ana: t.adEn, alt: p.kesir > 0 ? t.altAdEn : null } : { ana: t.ad, alt: p.kesir > 0 ? t.altAd : null };
}

/** Fişin son ekli tutarı: TRY "1.234,50 TL" (bugünkü fiş yazımı, bayt bayt), KES "KES 5,260" */
export function tlFis(k: Kurus): string {
  return etkin.tlFis(k);
}

/** Tutar girdisinin yer tutucusu: TRY "0,00", KES "0" */
export function paraYerTutucu(): string {
  return etkin.yerTutucu;
}

/** Simgeli tutarın parçaları (rakam iri, simge ve kuruş soluk): TRY ₺ / 1.234 / ,50; KES "KES " / 5,260 / "" */
export function tlParcalari(k: Kurus): { simge: string; tam: string; kesir: string } {
  return etkin.tlParcalari(k);
}

/**
 * Yerelin ondalık ve binlik ayracı (tuş takımıyla yazılan tutarın gösterimi, fiyat kutusunun ilk değeri): TRY "," ve ".",
 * en-KE "." ve ",". Verilmezse süreçteki biçiminki
 */
export function paraAyraclari(p: Pick<ParaBicimi, 'yerel'> = etkin): { ondalik: string; binlik: string } {
  return ayraclar(p.yerel);
}

/** Tutar metninde kuruşu başlatan ayraç: TRY ","; kesirsiz birimde (tam şilin) "" (kuruş kuyruğu yok) */
export function paraOndalikAyraci(): string {
  return etkin.kesir > 0 ? ayraclar(etkin.yerel).ondalik : '';
}

/** Kasa sayımının banknot ve madeni paraları (alt birim), büyükten küçüğe; TRY bugünkü liste ve sıra */
export function kupurler(): readonly Kurus[] {
  return (PARA_SIMGELERI[etkin.paraBirimi] ?? PARA_SIMGELERI[VARSAYILAN_PARA.paraBirimi]!).kupurler;
}

/**
 * Metin süreçteki para biriminde bir tutar yazıyor mu (kör kasiyere tutar gösterilmez): TRY "₺", KES "KES" kodu.
 * Simgesi tablodan; sözcük içindeki harf dizisi sayılmaz
 */
export function tutarIcerir(metin: string): boolean {
  const s = etkin.simge;
  return /^[A-Z]+$/.test(s) ? new RegExp(`(^|[^\\p{L}])${s}(?![\\p{L}])`, 'u').test(metin) : metin.includes(s);
}

/**
 * Kullanıcının yazdığı tutarı kuruşa çevirir. "12", "12,5", "12.50", "1.234,56", "₺ 1 234,56" kabul edilir.
 * Tanınmayan girdi için null döner. Kesir 0'da (KES) "KES 5,260", "Ksh 5,260" de; tam ana birime yuvarlanır
 */
export function parseTL(input: string): Kurus | null {
  return etkin.parse(input);
}

/**
 * Aramada sayı biçimindeki sözcüğün tutarı (alt birim, 1/100; Siparişler › Kapanan'ın tutar araması): "450" 45000, "450,00"
 * ve "450.00" 45000, "12,5" 1250, "1.250,00" ve "1,250.00" 125000. Ayraçtan sonra üç hane binliktir, bir ya da iki hane
 * kesir; ayracın hangisi olduğu şubenin biçimine bakmaz (iki yazım da her şubede tutar), yuvarlanmaz (tam şilinli şubede
 * "450,50" hiçbir toplamla eşleşmez). Sayı biçiminde değilse null ("12a", "1,2345", "₺450")
 */
export function aramaTutari(w: string): Kurus | null {
  const m = /^(\d{1,12}(?:[.,]\d{3})*)(?:[.,](\d{1,2}))?$/.exec(w);
  if (!m) return null;
  return Number(m[1]!.replace(/[.,]/g, '')) * 100 + Number((m[2] ?? '').padEnd(2, '0'));
}

/** Yarım-yukarı (sıfırdan uzağa) yuvarlama: 0,5 -> 1, -0,5 -> -1. */
export function roundHalfUp(x: number): number {
  // Kayan nokta artığını (ör. 2.675 * 100 = 267.49999) temizlemek için önce 1e-9 hassasiyetle düzelt.
  const fixed = Math.round(x * 1e6) / 1e6;
  return fixed >= 0 ? Math.floor(fixed + 0.5) : -Math.floor(-fixed + 0.5);
}

/** Tutarın yüzdesi, kuruşa yuvarlanmış: percentOf(12345, 10) = 1235 */
export function percentOf(amount: Kurus, ratePct: number): Kurus {
  return roundHalfUp((amount * ratePct) / 100);
}

/** KDV dahil tutarı matrah ve KDV'ye ayırır. splitKdv(11000, 10) = { net: 10000, kdv: 1000 } */
export function splitKdv(gross: Kurus, ratePct: number): { net: Kurus; kdv: Kurus } {
  if (ratePct <= 0) return { net: gross, kdv: 0 };
  const net = roundHalfUp((gross * 100) / (100 + ratePct));
  return { net, kdv: gross - net };
}

/** KDV dahil tutarın KDV hariç karşılığı (matrah): netOfKdv(20000, 10) = 18182 */
export function netOfKdv(gross: Kurus, ratePct: number): Kurus {
  return splitKdv(gross, ratePct).net;
}

/**
 * KDV hariç brüt marj yüzdesi: fiyat KDV dahil, maliyet KDV hariç (lafmaliyet `costMinor`, docs/03-ENTEGRASYON.md §4.1).
 * Fiyat 200 TL (%10 KDV), maliyet 60 TL → net 181,82 TL, marj %67 (KDV dahil fiyattan %70 görünürdü). Net fiyat yoksa null
 */
export function netMarginPct(gross: Kurus, ratePct: number, cost: Kurus): number | null {
  const net = netOfKdv(gross, ratePct);
  return net > 0 ? Math.round(((net - cost) / net) * 100) : null;
}

/**
 * Toplamı ağırlıklara göre kuruşu kuruşuna dağıtır (en büyük kalan yöntemi). Dağıtılan parçaların toplamı
 * her zaman `total`a eşittir. Ağırlıkların hepsi sıfırsa eşit dağıtır. `kesir` 0 iken (tam şilin) parçalar ana birimin
 * katıdır; toplam katı değilse artan ilk parçaya eklenir. Kesir 2'de (varsayılan) kuruş kuruş
 */
export function allocate(total: Kurus, weights: number[], kesir = 2): Kurus[] {
  const adim = birimAdimi(kesir);
  if (adim === 1) return allocateKurus(total, weights);
  const artan = total % adim;
  const parts = allocateKurus((total - artan) / adim, weights).map((x) => x * adim);
  if (artan && parts.length) parts[0] = parts[0]! + artan;
  return parts;
}

function allocateKurus(total: Kurus, weights: number[]): Kurus[] {
  const n = weights.length;
  if (n === 0) return [];
  const sumW = weights.reduce((a, b) => a + Math.max(0, b), 0);
  const w = sumW > 0 ? weights.map((x) => Math.max(0, x)) : weights.map(() => 1);
  const sum = sumW > 0 ? sumW : n;
  const sign = total < 0 ? -1 : 1;
  const abs = Math.abs(total);
  const raw = w.map((x) => (abs * x) / sum);
  const base = raw.map((x) => Math.floor(x + 1e-9));
  let rest = abs - base.reduce((a, b) => a + b, 0);
  const order = raw
    .map((x, i) => ({ i, frac: x - Math.floor(x + 1e-9) }))
    .sort((a, b) => b.frac - a.frac || a.i - b.i);
  for (let k = 0; rest > 0; k = (k + 1) % n, rest--) base[order[k].i] += 1;
  return base.map((x) => x * sign);
}

/** Toplamı n eşit parçaya böler; artan kuruşlar ilk parçalara gider. splitEven(1000, 3) = [334, 333, 333]. `kesir` 0'da tam şilin */
export function splitEven(total: Kurus, parts: number, kesir = 2): Kurus[] {
  if (parts < 1) return [];
  return allocate(total, Array.from({ length: parts }, () => 1), kesir);
}

/** Nakit ödemede para üstü: verilen tutar ödenecekten azsa 0. */
export function changeDue(due: Kurus, given: Kurus): Kurus {
  return Math.max(0, given - due);
}

/**
 * Nakitte müşterinin büyük olasılıkla vereceği tutarlar: tutar her banknotun katına yukarı yuvarlanır (₺187,50 →
 * ₺190, ₺200; KES 5,260 → 5,300, 5,400, 5,500, 6,000), eksik kalırsa ayarlardaki sabit tutarlarla tamamlanır. Tam tutar
 * ayrı düğmede olduğundan dışarıda. Banknotlar süreçteki para biriminin tablosundan (`PARA_SIMGELERI`)
 */
export function suggestCash(due: Kurus, fixed: Kurus[] = [], max = 4): Kurus[] {
  if (due <= 0) return [];
  const out = new Set<Kurus>();
  for (const n of (PARA_SIMGELERI[etkin.paraBirimi] ?? PARA_SIMGELERI[VARSAYILAN_PARA.paraBirimi]!).oneriNotlari) out.add(Math.ceil(due / n) * n);
  for (const f of fixed) out.add(f);
  return [...out].filter((v) => v > due).sort((a, b) => a - b).slice(0, max);
}
