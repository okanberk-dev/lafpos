import type { OncekiTuslar, Tus } from './algilayici';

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

export interface ErkenTus extends Tus {
  islenme: number;
  /** Diziden önce gelen, içeriği tutulmayan tuşlar */
  once?: OncekiTuslar;
  /** Basıldığı ekran */
  yol: string;
}

type Kosu = { sayi: number; bas: number; son: number };

/** Ardışık iki tuş bundan uzak değilse aynı dizidendir (./algilayici.ts KOPMA_MS; tests/erken-okutma.test.ts eşit olduğunu denetler) */
export const DIZI_MS = 50;
/** Açılırken takılan sayfada bir kodun parçaları bundan uzak değildir: birlikte devralınır ya da birlikte reddedilir */
export const PARCA_MS = 600;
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
/** Aralıksız süren tuşlar, kime giderse gitsin: yalnız sayısı ve zamanı. Ctrl'lü tuş, boşluk ve denetim tuşu bitirir */
let kosu: Kosu | null = null;
const kosular = new WeakMap<Event, Kosu>();

/** Bu tuşun hemen öncesinde aralıksız basılanlar: dinleyici tutmuyorsa dizinin başı başka yere gitmiştir */
export const tustanOnce = (e: KeyboardEvent): Kosu | null => kosular.get(e) ?? null;

/** Ekrana en son dokunulan an (performance.now) */
export const sonDokunusAni = () => sonDokunus;

/** Ekranın dinleyicisi kuruldu (+1) ya da kapandı (-1): kuruluyken tuş onundur */
export const dinleyiciSay = (n: 1 | -1) => void (dinleyen += n);

/**
 * Tuşun damgası, sayfanın meşgul kaldığı süre düşülmüş. Bir önceki tuş olayı işlenmeden sonraki basılamadıysa (tuşları
 * sırayla gönderen yazılım okuyucusu) aradaki boşluk okuyucunun değil sayfanındır: kod ikiye bölünmez. Meşgulken basılmış
 * tuşun damgası zaten doğrudur, düşülmez. Takılmanın hemen ardından başlayan ayrı bir giriş de böyle yaklaşır: düzeltilmemiş
 * damga algılayıcıya ayrıca verilir (`ham`), iki giriş olabilecek dizi reddedilir
 */
export function tusZamani(e: KeyboardEvent, islenme = performance.now()): number {
  if (!gordukleri.has(e)) {
    gordukleri.add(e);
    if (sonOlay && e.timeStamp >= sonOlay.islenme) gecikme += sonOlay.islenme - sonOlay.zaman;
    if (e.type === 'keydown') {
      if (gecikme >= MESGUL_MS) kayma += gecikme;
      gecikme = 0;
    }
    sonOlay = { zaman: e.timeStamp, islenme };
  }
  return e.timeStamp - kayma;
}

const karakterMi = (t: { key: string }) => [...t.key].length === 1;

/** Kaydın sonunda aralıksız süren tuşlar; son tuş karakter değilse dizi bitmiştir */
function suren(kayit: ErkenTus[]): OncekiTuslar | null {
  const son = kayit[kayit.length - 1];
  if (!son || !karakterMi(son)) return null;
  let i = kayit.length - 1;
  while (i > 0 && kayit[i].zaman - kayit[i - 1].zaman <= DIZI_MS) i--;
  const { zaman, once } = kayit[i];
  const ekli = once && once.bas !== null && zaman - once.son <= DIZI_MS ? once : null;
  return { sayi: kayit.length - i + (ekli?.sayi ?? 0), bas: ekli?.bas ?? zaman, son: son.zaman };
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
  const surenKosu = kosu && zaman - kosu.son <= DIZI_MS ? kosu : null;
  if (surenKosu) kosular.set(e, surenKosu);
  const duz = karakterMi(e) && !!e.key.trim() && !e.ctrlKey && !e.altKey && !e.metaKey && !e.repeat && !e.isComposing && e.keyCode !== 229;
  kosu = duz ? { sayi: (surenKosu?.sayi ?? 0) + 1, bas: surenKosu?.bas ?? zaman, son: zaman } : null;
  const yol = location.pathname;
  if (sahipli(e, yol)) {
    const o = onceki ?? suren(tuslar);
    const surer = o && zaman - o.son <= DIZI_MS;
    onceki = karakterMi(e) ? { sayi: surer ? o.sayi + 1 : 1, bas: surer ? o.bas : zaman, son: zaman } : null;
    tuslar = [];
    return;
  }
  if (tuslar.length >= EN_COK) {
    // Tuş üstünde kalmış bir şey: kayıt baştan, süren dizinin başı bilinmez
    tuslar = [];
    onceki = { sayi: 1, bas: zaman, son: zaman };
    return;
  }
  const once = !tuslar.length && zaman - bas <= ACILIS_MS ? { sayi: 1, bas: null, son: zaman } : onceki && zaman - onceki.son <= PARCA_MS ? onceki : undefined;
  onceki = null;
  tuslar.push({ key: e.key, zaman, ham: e.timeStamp, islenme, keyCode: e.keyCode, shift: e.shiftKey, ctrl: e.ctrlKey, alt: e.altKey, meta: e.metaKey, repeat: e.repeat, composing: e.isComposing, yol, ...(once ? { once } : {}) });
}

export interface Erkenler {
  /** Bu ekran açılırken basılanlar */
  tuslar: ErkenTus[];
  /** Başka ekranda basılıp ardından ya da ortasında ekrana dokunulmuş diziler: bu ekrana yazılmaz */
  baska: ErkenTus[];
  /** Kalanı dinleyiciye gelecek dizinin başı: öbür dinleyicinin ya da bir kutunun yarısı, bu ekrana yazılmayan dizi */
  onceki: OncekiTuslar | null;
}

/** Kaydın dizileri: Enter, Tab ya da başka denetim tuşuyla veya uzun arayla biter */
function diziler(kayit: ErkenTus[]): ErkenTus[][] {
  const out: ErkenTus[][] = [];
  let son: ErkenTus | null = null;
  for (const t of kayit) {
    if (!son || !karakterMi(son) || t.zaman - son.zaman > PARCA_MS) out.push([]);
    out[out.length - 1].push(t);
    son = t;
  }
  return out;
}

/** Kurulan dinleyici kaydı devralır; kayıt boşalır. Karar tuşun değil dizinin: bir kod ikiye bölünmez */
export function erkenAl(simdi = performance.now()): Erkenler {
  const sonuc: Erkenler = { tuslar: [], baska: [], onceki };
  for (const dizi of diziler(tuslar)) {
    const eski = dizi.some((t) => simdi - t.islenme > SAKLAMA_MS);
    const baska = dizi.some((t) => t.yol !== location.pathname && t.islenme < sonDokunus);
    if (!eski) (baska ? sonuc.baska : sonuc.tuslar).push(...dizi);
    if (eski || baska) sonuc.onceki = suren(dizi);
  }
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
