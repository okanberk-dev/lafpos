import { gs1Tutar } from '@shared/etiket-barkod';

/**
 * Klavye gibi çalışan barkod okuyucunun algılayıcısı (KP-15a; mağaza kasasının satış ekranı, PIN istenen yerlerde
 * `PIN_AYARI`yla). USB ve Bluetooth okuyucu ile el terminali (Zebra DataWedge "Keystroke output") kodu tuş olayı olarak
 * yazar; insan yazımından ayıran hızdır.
 *
 * Kurallar:
 * - Karakter tuşları TUTULUR (olay yutulur, kutuya düşmez) ve sırayla biriktirilir. Ardışık iki karakter arası KOPMA_MS'yi
 *   geçerse dizi kopar: tutulanlar insan yazımıdır, sırasıyla bırakılır (çağıran onları geldikleri kutuya yazar).
 * - Okutma: dizi en az EN_AZ_UZUNLUK karakter, karakterler arası ortalama en çok ARALIK_UST_MS ve sonunda Enter ya da Tab
 *   (son ek). Son eki olmayan okuyucu: son karakterden KOPMA_MS sonra sessizlik geldiğinde dizi en az SESSIZ_EN_AZ (EAN-8)
 *   karakter ve okuyucu hızındaysa okutmadır; ardından GEC_SONEK_MS içinde gelen tek Enter ya da Tab yutulur.
 * - Okutma çıkmayan dizi (kısa, yavaş, son eki yok) bırakılır: insanın yazdığı metin kaybolmaz ve sırası bozulmaz; yalnız
 *   en çok KOPMA_MS gecikir. Bırakılanlar, kopmayı getiren tuştan ÖNCE yazılır.
 * - Değiştirici tuşlar (Shift, Ctrl, Alt, Meta …) diziyi bozmaz; büyük harf Shift'le gelen karakter olarak sayılır.
 * - Boşluk, denetim tuşları (Backspace, oklar, Escape), Ctrl / Alt / Meta ile basılan tuş, basılı tutulan tuşun tekrarı ve
 *   IME olayları (keyCode 229, "Unidentified", "Process", "Dead") diziyi okutma saymadan bitirir; tutulanlar bırakılır, tuş
 *   olduğu gibi geçer.
 * - Dizi EN_COK_UZUNLUK'u aşamaz: aşan tuş diziyi bırakır ve kendisi geçer.
 * - Başı görülmemiş dizi (`oncesi`: ilk haneleri dinleyici kurulmadan gelmiş; ./erken.ts) görülmeyen tuşlarla birlikte
 *   değerlendirilir. Okutmaysa `eksik` işaretlenir: kesik kod hiçbir zaman kod gibi çıkmaz.
 * - Beklenerek birleşen (`sabirMs`) son eksiz dizi, sağlaması tutan tek bir barkod değilse yine `eksik`tir: art arda iki
 *   okutma olabilir.
 * - Damgaları KOPMA_MS'den uzak ama sayfanın meşgul süresi düşülünce birleşen dizi (`ham`), parçalarından biri tek başına
 *   okutma boyundaysa hangi son ekle biterse bitsin `eksik`tir: iki ayrı giriş (yazılan adet ve okutma, iki okutma) olabilir,
 *   sağlama hanesi ayırmaya yetmez. Parçaların hepsi kısaysa tek barkod bütün çıkar, gerisi elle yazılmıştır, bırakılır.
 *
 * Zaman: `zaman` tuşun damgası (KeyboardEvent.timeStamp, meşgul süresi düşülmüş olabilir; aralık ve kopma buna bakar),
 * `islenme` dinleyicinin tuşu işlediği an (performance.now(); sessizlik buna bakar). İkisi aynı saatten. Saf: DOM'a ve
 * React'e bağlı değil; tutulan her tuşla çağıranın verdiği veri (`T`: hedef kutu, tuşun adı) saklanır ve bırakılırken aynen döner.
 * tests/okuyucu.test.ts doğrudan çalıştırır.
 */

/** Okutma sayılmak için ardışık karakterler arası ortalamanın üst sınırı (ms) */
export const ARALIK_UST_MS = 35;
/** Ardışık iki karakter arası bundan uzunsa dizi kopar; son karakterden bu kadar sonra sessizlik denetlenir (ms) */
export const KOPMA_MS = 50;
/** Son ekle okutma sayılan en kısa kod */
export const EN_AZ_UZUNLUK = 4;
/** Son eksiz (sessizlikle biten) okutmanın en kısa kodu: EAN-8 */
export const SESSIZ_EN_AZ = 8;
/** Tutulan dizinin en uzun hâli */
export const EN_COK_UZUNLUK = 128;
/** Son eksiz okutmadan sonra bu süre içinde gelen tek Enter ya da Tab geç kalmış son ektir (ms) */
export const GEC_SONEK_MS = 300;

export interface OkuyucuAyari {
  aralikUstMs: number;
  kopmaMs: number;
  enAzUzunluk: number;
  sessizEnAz: number;
  enCokUzunluk: number;
  gecSonekMs: number;
}

export const OKUYUCU_AYARI: Readonly<OkuyucuAyari> = {
  aralikUstMs: ARALIK_UST_MS,
  kopmaMs: KOPMA_MS,
  enAzUzunluk: EN_AZ_UZUNLUK,
  sessizEnAz: SESSIZ_EN_AZ,
  enCokUzunluk: EN_COK_UZUNLUK,
  gecSonekMs: GEC_SONEK_MS,
};

/**
 * PIN istenen yerin ayarı (giriş ekranı, yetkili onayı): PIN en çok 6 hane, en kısa mağaza barkodu 8 (EAN-8). Orada ayıran
 * hız değil uzunluktur: arada KOPMA_MS'lik duraklama olmadan gelen 8 karakter PIN olamaz, ortalaması ne olursa olsun okutmadır
 * (Bluetooth okuyucunun 35-50 ms'lik aralığı da). 4-6 haneli PIN ne kadar hızlı yazılsa da okutma sayılmaz, bırakılır.
 *
 * Kural PIN istenen her yerde geçerlidir: giriş ve kilit ekranında ve yetkili onayında, düzenlenebilir satış ekranının üstünde
 * açılan onayda da. Orada satış ekranının dinleyicisi (OKUYUCU_AYARI) önce kurulmuştur ama PIN'in dinleyicisi öncelikli
 * kurulur, satış ekranınınki tuşa dokunmaz (./useOkuyucu.ts): çok hızlı yazılan PIN ve Enter onaya gider, tuşları 35-50 ms
 * aralıklı okuyucunun kodu PIN kutusuna düşmez (docs/03-ENTEGRASYON.md §4j)
 */
export const PIN_AYARI: Readonly<Partial<OkuyucuAyari>> = { enAzUzunluk: 8, sessizEnAz: 8, aralikUstMs: KOPMA_MS };

/** Tuş olayının algılayıcının gördüğü kadarı (KeyboardEvent'ten) */
export interface Tus {
  key: string;
  /** Tuşun damgası (ms) */
  zaman: number;
  /** Düzeltilmemiş damga (`zaman`dan sayfanın meşgul süresi düşüldüyse; ./erken.ts `tusZamani`). Verilmezse `zaman` */
  ham?: number;
  /** Tuşun işlendiği an (ms; verilmezse `zaman`) */
  islenme?: number;
  keyCode?: number;
  shift?: boolean;
  ctrl?: boolean;
  alt?: boolean;
  meta?: boolean;
  repeat?: boolean;
  composing?: boolean;
}

export type Sonek = 'enter' | 'tab' | 'yok';

/** Yarıda yakalanan dizinin başı: görülen ama içeriği bilinmeyen tuşlar. `bas` null: sayfa açılmadan basılanlar, sayısı bilinmez */
export interface OncekiTuslar {
  sayi: number;
  bas: number | null;
  son: number;
  /** Bu başın reddi söylendi: kalanı gelince yeniden uyarılmaz */
  soylendi?: true;
}

export interface Okutma {
  kod: string;
  sonek: Sonek;
  /** Kodun başı görülmedi ya da koptu (sayfa açılırken okutuldu): `kod` eksiktir, aranmaz */
  eksik?: true;
  /** Eksik kodun başı bu kadar önce bırakılmış bir dizide kaldı (ms) */
  kopma?: number;
  /** Reddi, başı görülünce söylendi */
  soylendi?: true;
}

export interface Karar<T> {
  /** Olay yutulsun mu (kutuya düşmez, başka dinleyiciye gitmez) */
  yut: boolean;
  /** Tutulan ama okutma çıkmayan tuşlar, geldikleri sırayla: çağıran olay geçmeden önce yazar */
  birak?: T[];
  okutma?: Okutma;
}

const DEGISTIRICI = new Set(['Shift', 'Control', 'Alt', 'AltGraph', 'Meta', 'OS', 'CapsLock', 'NumLock', 'ScrollLock', 'Fn', 'FnLock', 'Hyper', 'Super', 'Symbol', 'SymbolLock']);

/** Karakter taşımayan IME olayı (Android ekran klavyesi, bileşim) */
export const imeOlayi = (g: Pick<Tus, 'key' | 'keyCode' | 'composing'>): boolean => !!g.composing || g.keyCode === 229 || g.key === 'Unidentified' || g.key === 'Process' || g.key === 'Dead';

/** Tutulabilir karakter: tek kod noktası, boşluk ve denetim karakteri değil, Ctrl / Alt / Meta'sız */
export function karakterMi(g: Tus): boolean {
  if ([...g.key].length !== 1 || g.ctrl || g.alt || g.meta) return false;
  return !/[\s\u0000-\u001f\u007f]/u.test(g.key);
}

function sonekOf(g: Tus): Sonek | null {
  if (g.ctrl || g.alt || g.meta || g.shift) return null;
  if (g.key === 'Enter') return 'enter';
  if (g.key === 'Tab') return 'tab';
  return null;
}

/** Açılışta parçaları bu ortalama aralıkla gelip son ekle biten dizi bölünmüş okutmadır (ms); elle yazı daha yavaştır */
const KOSU_UST_MS = 80;

interface Tutulan<T> {
  c: string;
  t: number;
  ham: number;
  islenme: number;
  veri: T;
  /** Öncekiyle arası koptu sayılırdı, beklenerek ya da meşgul süresi düşülerek birleşti: yeni parça */
  parca?: true;
}

/** Sağlaması tutan tek barkod. EAN-8 değil: yazılan rakamla kısa bir kod da sekiz hanedir */
const tekBarkod = (kod: string) => /^\d{12,14}$/.test(kod) && gs1Tutar(kod);

export class OkuyucuAlgilayici<T = undefined> {
  readonly ayar: OkuyucuAyari;
  private dizi: Tutulan<T>[] = [];
  /** Son eksiz okutmanın son karakterinin damgası: geç gelen son ek için */
  private sonSessiz: number | null = null;
  /** Süren dizinin görülmeyen başı */
  private onceki: OncekiTuslar | null = null;
  /** Bırakılan son dizinin son karakterinin damgası */
  private sonBirakilan: number | null = null;
  /** Süren dizi bırakılan bir dizinin hemen ardından başladı: arası (ms) */
  private kopma: number | null = null;
  /**
   * Bırakılan dizinin bu kadar ardından başlayan okutma, başı kopmuş koddur (ekran açılırken takılan sayfa): `eksik` çıkar.
   * 0: denetlenmez
   */
  kopukMs = 0;
  /** Aralarında kopukMs'den uzun boşluk olmadan bırakılan dizilerin ilk damgası ve karakter sayısı */
  private kosu: { bas: number; sayi: number } | null = null;
  private unutulacak = false;
  /**
   * Son eksiz okutma sayılacak kadar uzamış dizi, sayfa takılıyorsa bu kadar bekler (ekran açılırken; 0: KOPMA_MS): kodun ilk
   * yarısı son eksiz kod sanılmaz, kalanı gelince kod bütündür
   */
  sabirMs = 0;
  /** Dizi beklenerek birleşti: okutma olduğu belli, hızına yeniden bakılmaz */
  private kesin = false;
  /** Dizi ancak sayfanın meşgul süresi düşülünce birleşti (`ham`) */
  private duraksadi = false;
  /** Dizi sürerken odak kodu kendisi isteyen alana geçti: kodun kimin olduğu belli değil */
  private bolundu = false;

  constructor(ayar: Partial<OkuyucuAyari> = {}) {
    this.ayar = { ...OKUYUCU_AYARI, ...ayar };
  }

  /** Tutulan karakter var mı */
  get tutuyor(): boolean {
    return this.dizi.length > 0;
  }

  /** Sessizlik denetiminin zamanı (işlenme saatinde): bu anda `sessizlik` çağrılır; dizi yoksa null */
  get sessizlikZamani(): number | null {
    const son = this.dizi[this.dizi.length - 1];
    return son ? son.islenme + this.bekleme() : null;
  }

  /** Son ek geldi: tek başına okutma sayılmayan parçalar birlikte bir kodun boyunda ve hızında mı */
  private bolunmus(zaman: number): boolean {
    if (!this.kopukMs || !this.kosu || this.sonBirakilan === null || (this.dizi[0]?.t ?? zaman) - this.sonBirakilan > this.kopukMs) return false;
    const n = this.kosu.sayi + this.dizi.length;
    const son = this.dizi[this.dizi.length - 1]?.t ?? this.sonBirakilan;
    return n >= this.sessizEsik && (son - this.kosu.bas) / (n - 1) <= KOSU_UST_MS;
  }

  /** Araya kişi girdi (ekrana dokundu): bırakılmış dizi sonraki okutmanın başı değildir */
  unut() {
    this.sonBirakilan = null;
    this.unutulacak = this.dizi.length > 0;
  }

  /**
   * Bundan sonraki dizinin görülmeyen başı; arası KOPMA_MS'yi geçerse bırakılmış dizi gibidir (`kopukMs`), tek tuşsa sayılmaz.
   * Daha yenisi biliniyorsa o kalır
   */
  oncesi(o: OncekiTuslar) {
    if (!this.dizi.length && (!this.onceki || o.son > this.onceki.son)) this.onceki = o;
  }

  /** `zaman`da basılan tuş tutulan dizinin devamı mı */
  surer(zaman: number): boolean {
    const son = this.dizi[this.dizi.length - 1];
    return !!son && zaman - son.t <= this.bekleme();
  }

  /** Tutulan dizi başka yerde sürüyor: okutma çıkarsa `eksik`tir */
  bol() {
    this.bolundu = this.dizi.length > 0;
  }

  /** Dizi bu kadar sessizlikte kopar */
  private bekleme(): number {
    return this.sabirMs > this.ayar.kopmaMs && this.uygun(this.sessizEsik) ? this.sabirMs : this.ayar.kopmaMs;
  }

  private get sessizEsik(): number {
    return Math.max(this.ayar.enAzUzunluk, this.ayar.sessizEnAz);
  }

  /** Dizi okutma hızında ve en az `enAz` karakter mi. Hiçbir hanesi görülmediyse (yalnız son eki kaldı) son eksiz kod boyu aranır */
  private uygun(enAz: number): boolean {
    const gorulen = this.dizi.length;
    const o = this.onceki;
    const son = this.dizi[gorulen - 1];
    if (!son) return !!o && o.bas !== null && o.sayi >= this.sessizEsik && (o.son - o.bas) / (o.sayi - 1) <= this.ayar.aralikUstMs;
    if (this.kesin) return true;
    // Sayfa açılmadan basılanların sayısı bilinmez: görülenlerin hızı yeter
    if (o && o.bas === null) return gorulen >= 2 && (son.t - this.dizi[0].t) / (gorulen - 1) <= this.ayar.aralikUstMs;
    const n = gorulen + (o?.sayi ?? 0);
    if (n < enAz || n < 2) return false;
    if (this.duraksadi && !o && this.elleYazilmis(n)) return false;
    return (son.t - (o?.bas ?? this.dizi[0].t)) / (n - 1) <= this.ayar.aralikUstMs;
  }

  /** Dizinin birleşen parçaları */
  private get parcalar(): string[] {
    const out: string[] = [];
    for (const k of this.dizi) {
      if (!out.length || k.parca) out.push('');
      out[out.length - 1] += k.c;
    }
    return out;
  }

  /** Birleşen parçaların hiçbiri okutma boyunda değil: meşgul sayfada yazan kişi. Açılışta uzunsa bölünmüş okutma sayılır */
  private elleYazilmis(n: number): boolean {
    if (this.kopukMs && n >= this.sessizEsik) return false;
    const { parcalar } = this;
    return !parcalar.some(this.okutmaBoyunda) && !tekBarkod(parcalar.join(''));
  }

  private okutmaBoyunda = (parca: string) => parca.length >= this.ayar.enAzUzunluk;

  private okut(sonek: Sonek): Okutma {
    const kod = this.dizi.map((k) => k.c).join('');
    const { kopma } = this;
    const soylendi = this.onceki?.soylendi;
    // Parçalar beklenerek ya da meşgul süresi düşülerek birleşti: tek barkod olduğu belli değilse iki ayrı giriş olabilir
    const birlesti = this.duraksadi || (sonek === 'yok' && this.kesin);
    const belirsiz = birlesti && (!tekBarkod(kod) || this.parcalar.some(this.duraksadi ? this.okutmaBoyunda : tekBarkod));
    const eksik = this.onceki !== null || kopma !== null || belirsiz || this.bolundu;
    this.dizi = [];
    this.bolundu = false;
    this.onceki = null;
    this.kopma = null;
    this.kesin = false;
    this.duraksadi = false;
    this.sonBirakilan = null;
    this.unutulacak = false;
    return { kod, sonek, ...(eksik ? { eksik } : {}), ...(kopma !== null ? { kopma } : {}), ...(soylendi ? { soylendi } : {}) };
  }

  private bitir(): T[] {
    const out = this.dizi.map((k) => k.veri);
    if (this.dizi.length) {
      this.sonBirakilan = this.unutulacak ? null : this.dizi[this.dizi.length - 1].t;
      this.unutulacak = false;
      this.kosu = this.kopma !== null && this.kosu ? { bas: this.kosu.bas, sayi: this.kosu.sayi + this.dizi.length } : { bas: this.dizi[0].t, sayi: this.dizi.length };
    }
    this.dizi = [];
    this.bolundu = false;
    this.onceki = null;
    this.kopma = null;
    this.kesin = false;
    this.duraksadi = false;
    return out;
  }

  /** Kopan ya da sessizleşen diziyi değerlendirir: son eksiz okutma ya da bırakılacaklar */
  private kapat(): Karar<T> {
    if (this.dizi.length && this.uygun(this.sessizEsik)) {
      this.sonSessiz = this.dizi[this.dizi.length - 1].t;
      return { yut: false, okutma: this.okut('yok') };
    }
    const birak = this.bitir();
    return birak.length ? { yut: false, birak } : { yut: false };
  }

  /** Bir tuş olayı (keydown); `veri` tutulursa bırakılırken aynen döner */
  tus(g: Tus, veri: T): Karar<T> {
    if (!imeOlayi(g) && DEGISTIRICI.has(g.key)) return { yut: false };
    const gec = this.sonSessiz;
    this.sonSessiz = null;
    const sonek = sonekOf(g);
    if (imeOlayi(g)) return temiz(this.kapat(), { yut: false });

    // Son eksiz okutmanın hemen ardından gelen tek Enter ya da Tab: okuyucunun geç kalmış son eki
    if (sonek && !g.repeat && !this.dizi.length && gec !== null && g.zaman - gec <= this.ayar.gecSonekMs) {
      this.onceki = null;
      return { yut: true };
    }

    // Önceki dizi koptu (sessizlik denetimi henüz çalışmadı): önce o değerlendirilir
    const son = this.dizi[this.dizi.length - 1];
    let once: Karar<T> | null = null;
    const ara = son ? g.zaman - son.t : 0;
    const ham = g.ham ?? g.zaman;
    if (ara > this.ayar.kopmaMs && ara <= this.bekleme()) this.kesin = true;
    else if (ara > this.ayar.kopmaMs) {
      once = this.kapat();
      if (once.okutma && sonek && !g.repeat) return { ...once, yut: true };
    }

    if (!this.dizi.length && this.onceki && g.zaman - this.onceki.son > this.ayar.kopmaMs) {
      if (this.onceki.sayi > 1) this.sonBirakilan = Math.max(this.sonBirakilan ?? -Infinity, this.onceki.son);
      this.onceki = null;
    }

    if (sonek && !g.repeat) {
      if (this.uygun(this.ayar.enAzUzunluk)) return temiz(once, { yut: true, okutma: this.okut(sonek) });
      if (this.bolunmus(g.zaman)) {
        const kopma = this.kopma ?? 0;
        return temiz(once, { yut: true, okutma: { ...this.okut(sonek), eksik: true, kopma } });
      }
      return temiz(once, { yut: false, birak: this.bitir() });
    }
    if (g.repeat || !karakterMi(g) || this.dizi.length >= this.ayar.enCokUzunluk) return temiz(once, { yut: false, birak: this.bitir() });

    if (!this.dizi.length) {
      const bosluk = this.sonBirakilan === null ? Infinity : g.zaman - this.sonBirakilan;
      this.kopma = this.kopukMs > 0 && bosluk <= this.kopukMs ? bosluk : null;
    }
    const parca = !!this.dizi.length && ham - son.ham > this.ayar.kopmaMs;
    if (parca && ara <= this.ayar.kopmaMs) this.duraksadi = true;
    this.dizi.push({ c: g.key, t: g.zaman, ham, islenme: g.islenme ?? g.zaman, veri, ...(parca ? { parca } : {}) });
    return temiz(once, { yut: true });
  }

  /**
   * Sessizlik denetimi: `sessizlikZamani`nda (ya da sonra) çağrılır; `simdi` tuşların `islenme`siyle aynı saatten. Süre
   * dolmadıysa bir şey yapmaz
   */
  sessizlik(simdi: number): Karar<T> {
    const son = this.dizi[this.dizi.length - 1];
    if (!son || simdi - son.islenme < this.bekleme()) return { yut: false };
    return temiz(null, this.kapat());
  }
}

/** Önceki dizinin kararıyla bu tuşunkini birleştirir; boş alanlar düşer */
function temiz<T>(once: Karar<T> | null, simdi: Karar<T>): Karar<T> {
  const birak = [...(once?.birak ?? []), ...(simdi.birak ?? [])];
  const okutma = once?.okutma ?? simdi.okutma;
  return { yut: simdi.yut, ...(birak.length ? { birak } : {}), ...(okutma ? { okutma } : {}) };
}
