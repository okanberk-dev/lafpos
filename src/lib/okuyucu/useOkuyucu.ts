import { type RefObject, useLayoutEffect, useRef } from 'react';
import { flushSync } from 'react-dom';
import { cevir, etkinDil } from '@shared/dil';
import { toast } from '../toast';
import { type Okutma, OKUYUCU_AYARI, OkuyucuAlgilayici, type OkuyucuAyari } from './algilayici';
import { dinleyiciSay, erkenAl, sonDokunusAni, tusZamani, yenidenGonderilen } from './erken';
import { ETKINLIK_OLAYI } from './etkinlik';
import { uyar } from './uyari-sesi';

/**
 * Okuyucu katmanının tarayıcı yanı (KP-15a; saf kurallar ./algilayici.ts). Belge düzeyinde, yakalama evresinde (pencerenin
 * kendi dinleyicilerinden ve odaktaki kutudan önce) `keydown` dinler:
 *
 * - Okuyucunun yazdığı kod odaktaki kutuya (arama, adet, indirim, ödeme penceresinin tutarı) DÜŞMEZ ve kutunun değeri
 *   bozulmaz: karakterler tutulur, okutma kesinleşince `onOkutma` çağrılır.
 * - İnsanın yazdığı (yavaş) karakterler tutulup en çok KOPMA_MS sonra geldikleri yere yazılır: yazı kutusuna metin olarak
 *   (`insertText`, kutunun kendi giriş olayıyla; React'in onChange'i görür), başka öğeye (tuş takımı) tuş olayı olarak.
 *   Her gönderim `flushSync` içindedir: tuş takımını dinleyenler (ödeme tutarı, yetkili PIN'i, indirim) değeri son çizimden
 *   okur; art arda bırakılan "1", "5" araya çizim girmeden gitseydi ikincisi birincinin üstüne yazılırdı ("15" → "5").
 * - Okuyucunun gördüğü her tuş, yutulsa da, `ETKINLIK_OLAYI`yla etkinlik sayılır (otomatik kilit sürekli okutan kasiyeri
 *   satışın ortasında kilitlemez; AppShell `useAutoLock`).
 * - Kodu kendisi isteyen alan (`data-okuyucu-alani`; ödeme penceresinin işlem kodu, KP-18) odaktayken hiçbir şeye
 *   dokunulmaz: okuyucu o alana yazar, Enter alanın işini yapar, ürün eklenmez. Açılır liste (select) ve düzenlenebilir
 *   metin de dokunulmaz.
 *
 * Dinleyici yalnız `etkin` iken kuruludur (mağaza kasasının satış ekranında satış açıkken; giriş ekranında ve yetkili onayı
 * açıkken, ./PinKorumasi.tsx); kafe kasasında hiç kurulmaz. Kuruluyken `<html data-okuyucu="acik">` (e2e ve tanı için).
 *
 * `ayar`: algılayıcının bu yerdeki ayarı (PIN istenen yerde `PIN_AYARI`); modül düzeyinde sabit nesne verilir (etkinin
 * bağımlılığı, çizim başına yeni nesne dinleyiciyi yeniden kurar). İki dinleyici aynı anda kurulu olabilir (satış ekranında
 * açılan yetkili onayı). Olayı ikisi de pencerede yakalama evresinde, kurulma sırasıyla görür; onayın dinleyicisi tembel
 * parçada olduğundan hep sonra kurulur. `oncelik`li dinleyici (./PinDinleyici.tsx) kuruluyken öbürü tuşa hiç dokunmaz:
 * okutmayı da PIN'i de onayın `PIN_AYARI` ayırır, satış ekranınınki değil (./algilayici.ts). Tek istisna, onay açılırken
 * öbürünün yarıda tuttuğu okutma: başladığı kuralla biter (yoksa kod ikiye bölünür, PIN'e düşen yarısı 8 haneden kısaysa
 * Enter'la onaya PIN diye giderdi). Yuttuğu öncelikliye gitmez, bıraktığını öncelikli yeniden işlemez.
 *
 * Sayfa açılırken okutma: dinleyici kurulurken o ana dek kimsenin duymadığı tuşları devralır (./erken.ts), yarısı önce
 * yarısı sonra gelen kod bütün çıkar. Başı bilinmeyen kod `onOkutma`ya gitmez, sesle ve sözle yeniden okutma istenir.
 * Öncelikli (PIN) dinleyici devralmaz. Kurulum çizimle aynı işte (`useLayoutEffect`): kendiliğinden odaklanan kutuya
 * dinleyiciden önce hane düşmez.
 *
 * `kutu`: ekranın kod kutusu. Odak yazı alanında değilken basılan ve okutma çıkmayan karakter oraya odaklanıp yazılır
 */

interface Tutulan {
  hedef: EventTarget | null;
  key: string;
  code: string;
  shift: boolean;
  zaman: number;
  /** Dinleyici kurulmadan basılmıştı: sayfa onu o zaman gördü, bırakılınca yeniden yazılmaz */
  gecti?: true;
}

export interface OkutmaBaglami {
  /** Okutma sırasında odaktaki öğe */
  hedef: Element | null;
}

/** Az önce kapanan dinleyicinin algılayıcısı: hemen ardından kurulan dinleyici devralır */
let devredilen: { alg: OkuyucuAlgilayici<Tutulan>; zaman: ReturnType<typeof setTimeout> } | null = null;

/** Kurulu dinleyici sayısı: biri kapanınca öteki hâlâ dinliyorsa `data-okuyucu` kalır */
let kurulu = 0;

/** Kurulu öncelikli dinleyici sayısı (PIN istenen pencere): sıfırdan büyükken öncelikli olmayanlar tuşa dokunmaz */
let oncelikli = 0;

const ayniAyar = (a: OkuyucuAyari, b: OkuyucuAyari) => (Object.keys(OKUYUCU_AYARI) as (keyof OkuyucuAyari)[]).every((k) => a[k] === b[k]);

/** Ekran açılırken (ilk ACILIS_SURESI_MS) bırakılan tuşun bu kadar ardından başlayan okutmanın başı kopmuştur: sayfa takıldı */
const KOPUK_MS = 600;
const ACILIS_SURESI_MS = 2000;
/** Kopan baş bu kadar yakınsa kutuya düşmüş haneleri geri alınır */
const GERI_AL_MS = 100;
/** Ekran açılırken son eksiz kod bu kadar bekler: takılan sayfada kodun ilk yarısı bütün sanılmasın */
const SABIR_ACILIS_MS = 300;

/** Zamanlayıcı bundan geç çalıştıysa sayfa meşguldü: sıradaki tuş yolda olabilir (ms) */
const GECIKME_MS = 20;

/** Kodu kendisi isteyen alan ya da dokunulmayan öğe: işlem kodu, açılır liste, düzenlenebilir metin */
function dokunulmaz(el: EventTarget | null): boolean {
  if (!(el instanceof Element)) return false;
  if (el.closest('[data-okuyucu-alani]')) return true;
  if (el instanceof HTMLSelectElement) return true;
  return el instanceof HTMLElement && el.isContentEditable;
}

const METIN_TURLERI = new Set(['text', 'search', 'tel', 'url', 'email', 'password', 'number']);

function yaziKutusu(el: EventTarget | null): el is HTMLInputElement | HTMLTextAreaElement {
  if (el instanceof HTMLTextAreaElement) return !el.disabled && !el.readOnly;
  return el instanceof HTMLInputElement && METIN_TURLERI.has(el.type) && !el.disabled && !el.readOnly;
}

/** Metni kutunun imlecine yazar: odaktaysa tarayıcının kendi yazımıyla (giriş olayı, geri alma), değilse elle */
function kutuyaYaz(el: HTMLInputElement | HTMLTextAreaElement, metin: string) {
  if (!el.isConnected) return;
  if (document.activeElement === el && document.execCommand?.('insertText', false, metin)) return;
  try {
    const bas = el.selectionStart ?? el.value.length;
    const son = el.selectionEnd ?? bas;
    el.setRangeText(metin, bas, son, 'end');
  } catch {
    // setRangeText'i olmayan tür (number, email): sona eklenir
    const setter = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el), 'value')?.set;
    setter?.call(el, el.value + metin);
  }
  el.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertText', data: metin }));
}

/**
 * Bırakılan tuşları geldikleri yere sırasıyla yazar: aynı kutuya art arda gelenler tek metin. Her gönderim ayrı ve
 * `flushSync` içinde: sonraki tuşun dinleyicisi öncekinin çizdiği değeri görür. Yazılanları yerleriyle döner
 */
function birak(hepsi: Tutulan[], kutu?: HTMLInputElement | null): Tutulan[] {
  const tuslar = hepsi.filter((t) => !t.gecti).map((t) => (kutu && !yaziKutusu(t.hedef) && yaziKutusu(kutu) ? { ...t, hedef: kutu } : t));
  if (kutu && tuslar.some((t) => t.hedef === kutu)) kutu.focus();
  let i = 0;
  while (i < tuslar.length) {
    const { hedef } = tuslar[i];
    if (yaziKutusu(hedef)) {
      let metin = '';
      while (i < tuslar.length && tuslar[i].hedef === hedef) metin += tuslar[i++].key;
      flushSync(() => kutuyaYaz(hedef, metin));
      continue;
    }
    const t = tuslar[i++];
    const yer = t.hedef instanceof Node && t.hedef.isConnected ? t.hedef : (document.activeElement ?? document.body);
    const olay = new KeyboardEvent('keydown', { key: t.key, code: t.code, shiftKey: t.shift, bubbles: true, cancelable: true });
    yenidenGonderilen.add(olay);
    flushSync(() => yer.dispatchEvent(olay));
  }
  return tuslar;
}

/** Reddedilen okutmanın kutuya düşmüş başını siler: kişinin yazdığı ve sonradan değişen metne dokunmaz */
function geriAl(tuslar: Tutulan[]) {
  const el = tuslar[tuslar.length - 1]?.hedef ?? null;
  if (!yaziKutusu(el) || tuslar.some((t) => t.hedef !== el)) return;
  const metin = tuslar.map((t) => t.key).join('');
  if (!el.value.endsWith(metin)) return;
  Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el), 'value')?.set?.call(el, el.value.slice(0, -metin.length));
  el.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'deleteContentBackward' }));
}

/** Başı görülmeyen okutma: aranmaz, yeniden okutulması istenir */
function eksikOkutma() {
  uyar();
  toast.warn(cevir(etkinDil(), 'okuyucu.eksik'));
}

/**
 * Dinleyici kurulmadan basılan tuşlar. Bitmiş okutmalar bu ekranın okutmasıdır (kurulum bitince verilir); süren dizi
 * `alg`'da kalır. `alg` null: süren okutma önceki dinleyiciden devralındı, kayıt yalnız boşaltılır
 */
function erkenleriOynat(alg: OkuyucuAlgilayici<Tutulan> | null, ver: (o: Okutma) => void) {
  const e = erkenAl();
  if (!alg) return;
  const simdi = performance.now();
  const oynat = (a: OkuyucuAlgilayici<Tutulan>, tuslar: typeof e.tuslar) =>
    tuslar.flatMap((t) => {
      if (t.once) a.oncesi(t.once);
      return a.tus({ ...t, islenme: simdi }, { hedef: null, key: t.key, code: '', shift: !!t.shift, zaman: t.zaman, gecti: true }).okutma ?? [];
    });
  // Başka ekranda okutulup ardından buraya geçilmiş: bu ekrana yazılmaz, söylenir
  const baska = new OkuyucuAlgilayici<Tutulan>(alg.ayar);
  const reddedilen = oynat(baska, e.baska).length + (baska.sessizlik(Infinity).okutma ? 1 : 0);
  const okutmalar = oynat(alg, e.tuslar);
  if (e.onceki) alg.oncesi(e.onceki);
  if (!reddedilen && !okutmalar.length) return;
  setTimeout(() => {
    if (reddedilen || okutmalar.some((o) => o.eksik)) eksikOkutma();
    for (const o of okutmalar) if (!o.eksik) ver(o);
  }, 0);
}

export function useOkuyucu(
  etkin: boolean,
  onOkutma: (okutma: Okutma, baglam: OkutmaBaglami) => void,
  ayar?: Readonly<Partial<OkuyucuAyari>>,
  oncelik = false,
  kutu?: RefObject<HTMLInputElement | null>,
) {
  const son = useRef(onOkutma);
  /** Dinleyicinin kuruluşu (ekranın ya da pencerenin açılışı); ayarı değişince baştan sayılmaz */
  const acilis = useRef<number | null>(null);
  useLayoutEffect(() => {
    son.current = onOkutma;
  });

  useLayoutEffect(() => {
    if (!etkin) {
      acilis.current = null;
      return;
    }
    // Bir önceki dinleyici az önce kapandıysa (satıştan yeni satışa geçiş: eski ekran söküldü, yenisi kuruldu) yarım kalan
    // okutma onunla sürer. Ayarı farklıysa (satış ekranı → giriş ekranı) devralınmaz: yarım dizi başka ekrana yazılmıştı,
    // yeni ekrana (PIN kutusuna) düşmeden atılır
    let alg = new OkuyucuAlgilayici<Tutulan>(ayar);
    const yeni = alg;
    if (devredilen) {
      clearTimeout(devredilen.zaman);
      if (ayniAyar(devredilen.alg.ayar, alg.ayar)) alg = devredilen.alg;
      devredilen = null;
    }
    /** Az önce kutuya bırakılan karakterler: okutmanın kopan başıysa geri alınır */
    let yazilan: Tutulan[] = [];
    acilis.current ??= performance.now();
    let sonTus = performance.now();
    const kopukAyarla = () => {
      if (oncelik) return;
      const acilirken = performance.now() - acilis.current! <= ACILIS_SURESI_MS;
      alg.kopukMs = acilirken ? KOPUK_MS : 0;
      if (sonDokunusAni() > sonTus) alg.unut();
      sonTus = performance.now();
      alg.sabirMs = acilirken ? SABIR_ACILIS_MS : 0;
    };
    kopukAyarla();
    let zamanlayici: ReturnType<typeof setTimeout> | null = null;

    const uygula = (karar: ReturnType<typeof alg.tus>, hedef: Element | null) => {
      if (karar.birak) {
        for (const t of birak(karar.birak, kutu?.current)) {
          if (yazilan.length && t.zaman - yazilan[yazilan.length - 1].zaman > GERI_AL_MS) yazilan = [];
          yazilan.push(t);
        }
      }
      if (karar.okutma?.eksik) {
        if ((karar.okutma.kopma ?? Infinity) <= GERI_AL_MS) geriAl(yazilan);
        eksikOkutma();
      } else if (karar.okutma) son.current(karar.okutma, { hedef });
    };
    const sessizlik = () => {
      zamanlayici = null;
      uygula(alg.sessizlik(performance.now()), document.activeElement);
      kur();
    };
    const kur = () => {
      if (zamanlayici) clearTimeout(zamanlayici);
      zamanlayici = null;
      const an = alg.sessizlikZamani;
      if (an == null) return;
      zamanlayici = setTimeout(() => {
        zamanlayici = null;
        // Meşgul sayfa sessizliği ölçemez: tutulanlar bir süre daha bekler, yoksa kodun ilk hanesi kutuya düşer, kalanı aranırdı
        if (!oncelik && performance.now() - an > GECIKME_MS) {
          zamanlayici = setTimeout(sessizlik, alg.ayar.kopmaMs);
          return;
        }
        sessizlik();
      }, Math.max(0, an - performance.now()) + 1);
    };

    const onKey = (e: KeyboardEvent) => {
      if (yenidenGonderilen.has(e)) return;
      // Öncelikli dinleyici kuruluyken tuş onundur; yalnız yarıda tutulan okutma burada başladığı kuralla biter
      if (!oncelik && oncelikli > 0 && !alg.tutuyor) return;
      window.dispatchEvent(new Event(ETKINLIK_OLAYI));
      if (dokunulmaz(e.target)) {
        // Önce tutulanlar yerine yazılır, sonra tuş alanına olduğu gibi gider
        const kalan = alg.sifirla();
        if (kalan.length) birak(kalan, kutu?.current);
        return kur();
      }
      const zaman = oncelik ? e.timeStamp : tusZamani(e);
      kopukAyarla();
      const karar = alg.tus(
        { key: e.key, zaman, islenme: performance.now(), keyCode: e.keyCode, shift: e.shiftKey, ctrl: e.ctrlKey, alt: e.altKey, meta: e.metaKey, repeat: e.repeat, composing: e.isComposing },
        { hedef: e.target, key: e.key, code: e.code, shift: e.shiftKey, zaman },
      );
      if (karar.yut) {
        e.preventDefault();
        e.stopImmediatePropagation();
      }
      uygula(karar, e.target instanceof Element ? e.target : null);
      kur();
    };

    window.addEventListener('keydown', onKey, true);
    kurulu++;
    dinleyiciSay(1);
    if (oncelik) oncelikli++;
    document.documentElement.dataset.okuyucu = 'acik';
    if (!oncelik) erkenleriOynat(yeni === alg ? alg : null, (o) => son.current(o, { hedef: document.activeElement }));
    kur();
    return () => {
      window.removeEventListener('keydown', onKey, true);
      dinleyiciSay(-1);
      if (oncelik) oncelikli--;
      if (zamanlayici) clearTimeout(zamanlayici);
      if (--kurulu === 0) delete document.documentElement.dataset.okuyucu;
      // Kapanırken algılayıcı bir an bekler: aynı çizimde yeni dinleyici kurulursa (yeni satış) yarım okutma onunla sürer;
      // kurulmazsa tutulanlar yerine yazılır (flushSync temizlik sırasında çalışmaz: sonraki görevde)
      const zaman = setTimeout(() => {
        if (devredilen?.alg === alg) devredilen = null;
        const kalan = alg.sifirla();
        if (kalan.length) birak(kalan, kutu?.current);
      }, 0);
      devredilen = { alg, zaman };
    };
  }, [etkin, ayar, oncelik, kutu]);
}
