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
 * - Dizinin başı bu algılayıcıya gelmediyse (`TusKosusu`: dinleyici ortasında kuruldu, ilk tuşlar başka yere gitti) uzunluk ve
 *   hız gelmeyen tuşlarla birlikte de ölçülür; okutma çıkarsa `eksik` döner, kod olarak kullanılmaz. Okutma çıkmazsa hiçbir şey
 *   değişmez.
 *
 * Zaman: `zaman` tuşun damgası (KeyboardEvent.timeStamp; aralık ve kopma buna bakar), `islenme` dinleyicinin tuşu işlediği
 * an (performance.now(); sessizlik buna bakar). İkisi aynı saatten. Saf: DOM'a ve React'e bağlı değil; tutulan her tuşla
 * çağıranın verdiği veri (`T`: hedef kutu, tuşun adı) saklanır ve bırakılırken aynen döner.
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

/**
 * Fiyat yazılan pencerenin ayarı (mağaza satışında fiyatı girilmemiş ürün, perakende/FiyatPenceresi.tsx). Fiyat elle yazılır,
 * Enter'ı ekler: yavaş okuyucunun (tuşları 35-50 ms aralıklı) kodu fiyat, Enter'ı onay sanılmasın. Aralarında KOPMA_MS'lik
 * duraklama olmadan gelen 4 karakter ve Enter okutmadır; elle yazılan fiyatın tuşları daha seyrektir, bırakılır
 */
export const FIYAT_AYARI: Readonly<Partial<OkuyucuAyari>> = { aralikUstMs: KOPMA_MS };

/** Tuş olayının algılayıcının gördüğü kadarı (KeyboardEvent'ten) */
export interface Tus {
  key: string;
  /** Tuşun damgası (ms) */
  zaman: number;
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

/** Aralıksız süren karakter tuşları: yalnız sayısı ve zamanı (index.html `tusKosusu`) */
export interface TusKosusu {
  sayi: number;
  bas: number;
  son: number;
}

export type Sonek = 'enter' | 'tab' | 'yok';

export interface Okutma {
  kod: string;
  sonek: Sonek;
  /** Başı görülmedi: `kod` barkodun yalnız sonudur */
  eksik?: true;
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

interface Tutulan<T> {
  c: string;
  t: number;
  islenme: number;
  veri: T;
}

export class OkuyucuAlgilayici<T = undefined> {
  readonly ayar: OkuyucuAyari;
  private dizi: Tutulan<T>[] = [];
  /** Son eksiz okutmanın son karakterinin damgası: geç gelen son ek için */
  private sonSessiz: number | null = null;
  /** Dizinin hemen öncesinde aralıksız basılanlar */
  private onceki: TusKosusu | null = null;
  /** Öncekiler bu dinleyiciye gelmedi: dizinin başı eksik */
  private eksik = false;
  /** Başı gelmediği bilinen dizinin ilk tuşunun damgası: dizi arada bırakılsa da kalanının başı eksiktir */
  private eksikBas: number | null = null;
  /** Buraya gelen son tuşun damgası */
  private sonTus: number | null = null;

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
    return son ? son.islenme + this.ayar.kopmaMs : null;
  }

  /** Dizi okutma hızında ve en az `enAz` karakter mi */
  private uygun(enAz: number): boolean {
    const olcu = (n: number, bas: number, son: number) => n >= enAz && n >= 2 && (son - bas) / (n - 1) <= this.ayar.aralikUstMs;
    const n = this.dizi.length;
    const once = this.eksik ? this.onceki : null;
    const son = this.dizi[n - 1]?.t ?? once?.son ?? 0;
    // Başı görülmeyen dizi bütünüyle de ölçülür: kalan birkaç hane tek başına okutma boyunda değildir
    return olcu(n, this.dizi[0]?.t ?? 0, son) || (!!once && olcu(n + once.sayi, once.bas, son));
  }

  private okut(sonek: Sonek): Okutma {
    const okutma: Okutma = { kod: this.dizi.map((k) => k.c).join(''), sonek, ...(this.eksik ? { eksik: true } : {}) };
    this.bitir();
    return okutma;
  }

  private bitir(): T[] {
    const out = this.dizi.map((k) => k.veri);
    this.dizi = [];
    this.onceki = null;
    this.eksik = false;
    return out;
  }

  /** Kopan ya da sessizleşen diziyi değerlendirir: son eksiz okutma ya da bırakılacaklar */
  private kapat(): Karar<T> {
    if (!this.dizi.length) return { yut: false };
    if (this.uygun(Math.max(this.ayar.enAzUzunluk, this.ayar.sessizEnAz))) {
      this.sonSessiz = this.dizi[this.dizi.length - 1].t;
      return { yut: false, okutma: this.okut('yok') };
    }
    return { yut: false, birak: this.bitir() };
  }

  /** Dizi yeni bir tuşla kapandı: reddedilen okutmanın son eki artık beklenmez, sıradaki Enter yeni girişindir */
  private kopar(): Karar<T> {
    const karar = this.kapat();
    if (karar.okutma?.eksik) this.sonSessiz = null;
    return karar;
  }

  /** Bir tuş olayı (keydown); `veri` tutulursa bırakılırken aynen döner. `kosu`: hemen öncesinde aralıksız basılanlar */
  tus(g: Tus, veri: T, kosu: TusKosusu | null = null): Karar<T> {
    if (!imeOlayi(g) && DEGISTIRICI.has(g.key)) return { yut: false };
    if (!this.dizi.length) {
      this.onceki = kosu;
      this.eksik = !!kosu && (kosu.son !== this.sonTus || kosu.bas === this.eksikBas);
      if (this.eksik) this.eksikBas = kosu!.bas;
    }
    this.sonTus = g.zaman;
    const gec = this.sonSessiz;
    this.sonSessiz = null;
    const sonek = sonekOf(g);
    if (imeOlayi(g)) return temiz(this.kopar(), { yut: false });

    // Son eksiz okutmanın hemen ardından gelen tek Enter ya da Tab: okuyucunun geç kalmış son eki
    if (sonek && !g.repeat && !this.dizi.length && gec !== null && g.zaman - gec <= this.ayar.gecSonekMs) return { yut: true };

    // Önceki dizi koptu (sessizlik denetimi henüz çalışmadı): önce o değerlendirilir
    const son = this.dizi[this.dizi.length - 1];
    let once: Karar<T> | null = null;
    if (son && g.zaman - son.t > this.ayar.kopmaMs) {
      once = this.kopar();
      if (once.okutma && sonek && !g.repeat) return { ...once, yut: true };
    }

    if (sonek && !g.repeat) {
      if (this.uygun(this.ayar.enAzUzunluk)) return temiz(once, { yut: true, okutma: this.okut(sonek) });
      return temiz(once, { yut: false, birak: this.bitir() });
    }
    if (g.repeat || !karakterMi(g) || this.dizi.length >= this.ayar.enCokUzunluk) return temiz(once, { yut: false, birak: this.bitir() });

    this.dizi.push({ c: g.key, t: g.zaman, islenme: g.islenme ?? g.zaman, veri });
    return temiz(once, { yut: true });
  }

  /**
   * Sessizlik denetimi: `sessizlikZamani`nda (ya da sonra) çağrılır; `simdi` tuşların `islenme`siyle aynı saatten. Süre
   * dolmadıysa bir şey yapmaz
   */
  sessizlik(simdi: number): Karar<T> {
    const son = this.dizi[this.dizi.length - 1];
    if (!son || simdi - son.islenme < this.ayar.kopmaMs) return { yut: false };
    return temiz(null, this.kapat());
  }

  /** Algılayıcı yeni kurulan dinleyiciye geçti: tuttuğu dizi başındansa onunla sürer, değilse başı eksiktir */
  devral() {
    this.sonTus = null;
    if (!this.dizi.length) return;
    this.eksik = !!this.onceki;
    this.eksikBas = this.onceki?.bas ?? this.dizi[0].t;
  }

  /** Dinleyici kapanırken: tutulanlar bırakılır */
  sifirla(): T[] {
    this.sonSessiz = null;
    return this.bitir();
  }
}

/** Önceki dizinin kararıyla bu tuşunkini birleştirir; boş alanlar düşer */
function temiz<T>(once: Karar<T> | null, simdi: Karar<T>): Karar<T> {
  const birak = [...(once?.birak ?? []), ...(simdi.birak ?? [])];
  const okutma = once?.okutma ?? simdi.okutma;
  return { yut: simdi.yut, ...(birak.length ? { birak } : {}), ...(okutma ? { okutma } : {}) };
}
