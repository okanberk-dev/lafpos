import type { Tus } from './algilayici';

/**
 * Sayfa açılırken basılan tuşların kaydı. Okuyucuyu ekranın kendi dinleyicisi (./useOkuyucu.ts) dinler; ekran çizilene dek
 * gelen tuşları kimse duymuyordu, dinleyici kodun ortasında kurulunca kalan haneler tam kod sanılıp aranıyordu. Bu kayıt
 * sayfanın ilk satırından (index.html `__erkenTuslar`) beri kurulu durur, hiçbir tuşu yutmaz ve ekrana dokunmaz; dinleyici
 * kurulurken buradakileri devralır (`erkenAl`): kod bütün gelir ya da başı görülmediyse bütünüyle reddedilir.
 *
 * Ne basıldığı yalnız kimsenin olmayan tuşta tutulur. Yazı kutusuna, açık pencereye, giriş ekranına ya da kurulu bir
 * dinleyiciye giden tuşun yalnız geldiği bilinir (`OncekiTuslar`): PIN ve yazılan metin burada durmaz.
 *
 * Ayrı ve küçük dosya: ana paket okuyucunun algılayıcısını taşımaz
 */

/** Yarıda yakalanan dizinin başı: görülen ama içeriği bilinmeyen tuşlar. `bas` null: sayfa açılmadan basılanlar, sayısı bilinmez */
export interface OncekiTuslar {
  sayi: number;
  bas: number | null;
  son: number;
}

export interface ErkenTus extends Tus {
  islenme: number;
  /** Diziden önce gelen, içeriği tutulmayan tuşlar */
  once?: OncekiTuslar;
  /** Basıldığı ekran */
  yol: string;
}

/** Ardışık iki tuş bundan uzak değilse aynı dizidendir (./algilayici.ts KOPMA_MS; tests/erken-okutma.test.ts eşit olduğunu denetler) */
export const DIZI_MS = 50;
/** Sayfanın ilk bu kadar süresinde başlayan dizinin başı önceki sayfada kalmış olabilir */
export const ACILIS_MS = 250;
/** Bundan eski tuşlar devredilmez: kişi okuttuğunu unutmuştur */
export const SAKLAMA_MS = 10_000;
/** İki basış arasında olaylar toplam bu kadar beklediyse sayfa meşguldü */
const MESGUL_MS = 30;
const EN_COK = 512;
/** Yalnız `keydown` sayılır; öbür ikisi sayfanın meşgul kaldığını gösterir */
const OLAYLAR = ['keydown', 'keypress', 'keyup'] as const;

const gordukleri = new WeakSet<Event>();
/** Dinleyicinin yeniden gönderdiği (bıraktığı) tuş: ikinci kez sayılmaz */
export const yenidenGonderilen = new WeakSet<Event>();

let bas = 0;
let tuslar: ErkenTus[] = [];
let onceki: OncekiTuslar | null = null;
let sonOlay: { zaman: number; islenme: number } | null = null;
let kayma = 0;
/** Son basıştan beri olayların (basış, bırakış) beklediği toplam süre */
let gecikme = 0;
let sonDokunus = -1;
let dinleyen = 0;

/** Ekranın dinleyicisi kuruldu (+1) ya da kapandı (-1): kuruluyken tuş onundur */
export const dinleyiciSay = (n: 1 | -1) => void (dinleyen += n);

/**
 * Tuşun damgası, sayfanın meşgul kaldığı süre düşülmüş. Bir önceki tuş olayı işlenmeden sonraki basılamadıysa (tuşları
 * sırayla gönderen yazılım okuyucusu) aradaki boşluk okuyucunun değil sayfanındır: kod ikiye bölünmez. Meşgulken basılmış
 * tuşun damgası zaten doğrudur, düşülmez
 */
export function tusZamani(e: KeyboardEvent, islenme = performance.now()): number {
  if (!gordukleri.has(e)) {
    gordukleri.add(e);
    const ara = sonOlay ? e.timeStamp - sonOlay.islenme : -1;
    gecikme = ara >= 0 && ara <= DIZI_MS ? gecikme + sonOlay!.islenme - sonOlay!.zaman : 0;
    if (e.type === 'keydown') {
      if (gecikme >= MESGUL_MS) kayma += gecikme;
      gecikme = 0;
    }
    sonOlay = { zaman: e.timeStamp, islenme };
  }
  return e.timeStamp - kayma;
}

const DEGISTIRICI = /^(Shift|Control|Alt|AltGraph|Meta|CapsLock|NumLock)$/;

/** Tuşun bir sahibi var mı: içeriği tutulmaz */
function sahipli(e: KeyboardEvent, yol: string): boolean {
  if (dinleyen > 0 || /\/giris$/.test(yol) || document.querySelector('[role="dialog"]')) return true;
  const el = e.target;
  return el instanceof HTMLElement && (el.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName));
}

function isle(e: KeyboardEvent, islenme: number) {
  const zaman = tusZamani(e, islenme);
  if (e.type !== 'keydown' || yenidenGonderilen.has(e) || DEGISTIRICI.test(e.key)) return;
  const yol = location.pathname;
  const karakter = [...e.key].length === 1;
  if (sahipli(e, yol)) {
    const surer = onceki && zaman - onceki.son <= DIZI_MS;
    onceki = karakter ? { sayi: surer ? onceki!.sayi + 1 : 1, bas: surer ? onceki!.bas : zaman, son: zaman } : null;
    tuslar = [];
    return;
  }
  if (tuslar.length >= EN_COK) {
    // Tuş üstünde kalmış bir şey: kayıt baştan, süren dizinin başı bilinmez
    tuslar = [];
    onceki = { sayi: 1, bas: zaman, son: zaman };
    return;
  }
  const once = !tuslar.length && zaman - bas <= ACILIS_MS ? { sayi: 1, bas: null, son: zaman } : onceki && zaman - onceki.son <= DIZI_MS ? onceki : undefined;
  onceki = null;
  tuslar.push({ key: e.key, zaman, islenme, keyCode: e.keyCode, shift: e.shiftKey, ctrl: e.ctrlKey, alt: e.altKey, meta: e.metaKey, repeat: e.repeat, composing: e.isComposing, yol, ...(once ? { once } : {}) });
}

export interface Erkenler {
  /** Bu ekran açılırken basılanlar */
  tuslar: ErkenTus[];
  /** Başka ekranda basılıp ardından ekrana dokunulmuş olanlar: bu ekrana yazılmaz */
  baska: ErkenTus[];
  /** Kayıtta tuş yokken süren dizi (öbür dinleyicinin ya da bir kutunun yarısı) */
  onceki: OncekiTuslar | null;
}

/** Kurulan dinleyici kaydı devralır; kayıt boşalır */
export function erkenAl(simdi = performance.now()): Erkenler {
  const yeni = tuslar.filter((t) => simdi - t.islenme <= SAKLAMA_MS);
  const baskaMi = (t: ErkenTus) => t.yol !== location.pathname && t.islenme < sonDokunus;
  const sonuc = { tuslar: yeni.filter((t) => !baskaMi(t)), baska: yeni.filter(baskaMi), onceki };
  tuslar = [];
  onceki = null;
  return sonuc;
}

type HamKayit = [KeyboardEvent, number][] & { bas: number; al: (e: KeyboardEvent) => void };

/** Uygulama açılınca index.html'in kaydını devralır. `izle` false (AsilPOS Uzaktan: okuyucu yok): kayıt bırakılır */
export function erkenKur(izle: boolean) {
  const w = window as unknown as { __erkenTuslar?: HamKayit };
  const ham = w.__erkenTuslar;
  if (ham) {
    for (const ad of OLAYLAR) removeEventListener(ad, ham.al, true);
    delete w.__erkenTuslar;
  }
  if (!izle) return;
  bas = ham?.bas ?? performance.now();
  for (const [e, an] of ham ?? []) isle(e, an);
  const al = (e: KeyboardEvent) => isle(e, performance.now());
  for (const ad of OLAYLAR) addEventListener(ad, al, true);
  addEventListener('pointerdown', () => (sonDokunus = performance.now()), true);
}
