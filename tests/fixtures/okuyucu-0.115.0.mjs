/**
 * 0.115.0'ın okuyucu dinleyicisi (8cfe963b src/lib/okuyucu/useOkuyucu.ts), değiştirilmez: tests/erken-okutma.test.ts elle
 * yazmanın o sürümdeki gibi kaldığını bununla karşılaştırır. Üretimi: o commit'in dosyasında
 * `npx esbuild useOkuyucu.ts --bundle --external:react --external:react-dom --format=esm --charset=utf8 --target=es2022`
 */
import { useEffect, useRef } from "react";
import { flushSync } from "react-dom";

var ARALIK_UST_MS = 35;
var KOPMA_MS = 50;
var EN_AZ_UZUNLUK = 4;
var SESSIZ_EN_AZ = 8;
var EN_COK_UZUNLUK = 128;
var GEC_SONEK_MS = 300;
var OKUYUCU_AYARI = {
  aralikUstMs: ARALIK_UST_MS,
  kopmaMs: KOPMA_MS,
  enAzUzunluk: EN_AZ_UZUNLUK,
  sessizEnAz: SESSIZ_EN_AZ,
  enCokUzunluk: EN_COK_UZUNLUK,
  gecSonekMs: GEC_SONEK_MS
};
var DEGISTIRICI = /* @__PURE__ */ new Set(["Shift", "Control", "Alt", "AltGraph", "Meta", "OS", "CapsLock", "NumLock", "ScrollLock", "Fn", "FnLock", "Hyper", "Super", "Symbol", "SymbolLock"]);
var imeOlayi = (g) => !!g.composing || g.keyCode === 229 || g.key === "Unidentified" || g.key === "Process" || g.key === "Dead";
function karakterMi(g) {
  if ([...g.key].length !== 1 || g.ctrl || g.alt || g.meta) return false;
  return !/[\s\u0000-\u001f\u007f]/u.test(g.key);
}
function sonekOf(g) {
  if (g.ctrl || g.alt || g.meta || g.shift) return null;
  if (g.key === "Enter") return "enter";
  if (g.key === "Tab") return "tab";
  return null;
}
var OkuyucuAlgilayici = class {
  constructor(ayar = {}) {
    this.dizi = [];
    /** Son eksiz okutmanın son karakterinin damgası: geç gelen son ek için */
    this.sonSessiz = null;
    this.ayar = { ...OKUYUCU_AYARI, ...ayar };
  }
  /** Tutulan karakter var mı */
  get tutuyor() {
    return this.dizi.length > 0;
  }
  /** Sessizlik denetiminin zamanı (işlenme saatinde): bu anda `sessizlik` çağrılır; dizi yoksa null */
  get sessizlikZamani() {
    const son = this.dizi[this.dizi.length - 1];
    return son ? son.islenme + this.ayar.kopmaMs : null;
  }
  /** Dizi okutma hızında ve en az `enAz` karakter mi */
  uygun(enAz) {
    const n = this.dizi.length;
    if (n < enAz || n < 2) return false;
    return (this.dizi[n - 1].t - this.dizi[0].t) / (n - 1) <= this.ayar.aralikUstMs;
  }
  okut(sonek) {
    const kod = this.dizi.map((k) => k.c).join("");
    this.dizi = [];
    return { kod, sonek };
  }
  bitir() {
    const out = this.dizi.map((k) => k.veri);
    this.dizi = [];
    return out;
  }
  /** Kopan ya da sessizleşen diziyi değerlendirir: son eksiz okutma ya da bırakılacaklar */
  kapat() {
    if (this.uygun(Math.max(this.ayar.enAzUzunluk, this.ayar.sessizEnAz))) {
      this.sonSessiz = this.dizi[this.dizi.length - 1].t;
      return { yut: false, okutma: this.okut("yok") };
    }
    const birak2 = this.bitir();
    return birak2.length ? { yut: false, birak: birak2 } : { yut: false };
  }
  /** Bir tuş olayı (keydown); `veri` tutulursa bırakılırken aynen döner */
  tus(g, veri) {
    if (!imeOlayi(g) && DEGISTIRICI.has(g.key)) return { yut: false };
    const gec = this.sonSessiz;
    this.sonSessiz = null;
    const sonek = sonekOf(g);
    if (imeOlayi(g)) return temiz(this.kapat(), { yut: false });
    if (sonek && !g.repeat && !this.dizi.length && gec !== null && g.zaman - gec <= this.ayar.gecSonekMs) return { yut: true };
    const son = this.dizi[this.dizi.length - 1];
    let once = null;
    if (son && g.zaman - son.t > this.ayar.kopmaMs) {
      once = this.kapat();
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
  sessizlik(simdi) {
    const son = this.dizi[this.dizi.length - 1];
    if (!son || simdi - son.islenme < this.ayar.kopmaMs) return { yut: false };
    return temiz(null, this.kapat());
  }
  /** Dinleyici kapanırken: tutulanlar bırakılır */
  sifirla() {
    this.sonSessiz = null;
    return this.bitir();
  }
};
function temiz(once, simdi) {
  const birak2 = [...once?.birak ?? [], ...simdi.birak ?? []];
  const okutma = once?.okutma ?? simdi.okutma;
  return { yut: simdi.yut, ...birak2.length ? { birak: birak2 } : {}, ...okutma ? { okutma } : {} };
}

var ETKINLIK_OLAYI = "asilpos:etkinlik";

var devredilen = null;
var kurulu = 0;
var oncelikli = 0;
var ayniAyar = (a, b) => Object.keys(OKUYUCU_AYARI).every((k) => a[k] === b[k]);
var yenidenGonderilen = /* @__PURE__ */ new WeakSet();
function dokunulmaz(el) {
  if (!(el instanceof Element)) return false;
  if (el.closest("[data-okuyucu-alani]")) return true;
  if (el instanceof HTMLSelectElement) return true;
  return el instanceof HTMLElement && el.isContentEditable;
}
var METIN_TURLERI = /* @__PURE__ */ new Set(["text", "search", "tel", "url", "email", "password", "number"]);
function yaziKutusu(el) {
  if (el instanceof HTMLTextAreaElement) return !el.disabled && !el.readOnly;
  return el instanceof HTMLInputElement && METIN_TURLERI.has(el.type) && !el.disabled && !el.readOnly;
}
function kutuyaYaz(el, metin) {
  if (!el.isConnected) return;
  if (document.activeElement === el && document.execCommand?.("insertText", false, metin)) return;
  try {
    const bas = el.selectionStart ?? el.value.length;
    const son = el.selectionEnd ?? bas;
    el.setRangeText(metin, bas, son, "end");
  } catch {
    const setter = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el), "value")?.set;
    setter?.call(el, el.value + metin);
  }
  el.dispatchEvent(new InputEvent("input", { bubbles: true, inputType: "insertText", data: metin }));
}
function birak(tuslar) {
  let i = 0;
  while (i < tuslar.length) {
    const { hedef } = tuslar[i];
    if (yaziKutusu(hedef)) {
      let metin = "";
      while (i < tuslar.length && tuslar[i].hedef === hedef) metin += tuslar[i++].key;
      flushSync(() => kutuyaYaz(hedef, metin));
      continue;
    }
    const t = tuslar[i++];
    const yer = t.hedef instanceof Node && t.hedef.isConnected ? t.hedef : document.activeElement ?? document.body;
    const olay = new KeyboardEvent("keydown", { key: t.key, code: t.code, shiftKey: t.shift, bubbles: true, cancelable: true });
    yenidenGonderilen.add(olay);
    flushSync(() => yer.dispatchEvent(olay));
  }
}
function useOkuyucu(etkin, onOkutma, ayar, oncelik = false) {
  const son = useRef(onOkutma);
  useEffect(() => {
    son.current = onOkutma;
  });
  useEffect(() => {
    if (!etkin) return;
    let alg = new OkuyucuAlgilayici(ayar);
    if (devredilen) {
      clearTimeout(devredilen.zaman);
      if (ayniAyar(devredilen.alg.ayar, alg.ayar)) alg = devredilen.alg;
      devredilen = null;
    }
    let zamanlayici = null;
    const uygula = (karar, hedef) => {
      if (karar.birak) birak(karar.birak);
      if (karar.okutma) son.current(karar.okutma, { hedef });
    };
    const kur = () => {
      if (zamanlayici) clearTimeout(zamanlayici);
      zamanlayici = null;
      const an = alg.sessizlikZamani;
      if (an == null) return;
      zamanlayici = setTimeout(() => {
        zamanlayici = null;
        uygula(alg.sessizlik(performance.now()), document.activeElement);
        kur();
      }, Math.max(0, an - performance.now()) + 1);
    };
    const onKey = (e) => {
      if (yenidenGonderilen.has(e)) return;
      if (!oncelik && oncelikli > 0 && !alg.tutuyor) return;
      window.dispatchEvent(new Event(ETKINLIK_OLAYI));
      if (dokunulmaz(e.target)) {
        const kalan = alg.sifirla();
        if (kalan.length) birak(kalan);
        return kur();
      }
      const karar = alg.tus(
        { key: e.key, zaman: e.timeStamp, islenme: performance.now(), keyCode: e.keyCode, shift: e.shiftKey, ctrl: e.ctrlKey, alt: e.altKey, meta: e.metaKey, repeat: e.repeat, composing: e.isComposing },
        { hedef: e.target, key: e.key, code: e.code, shift: e.shiftKey }
      );
      if (karar.yut) {
        e.preventDefault();
        e.stopImmediatePropagation();
      }
      uygula(karar, e.target instanceof Element ? e.target : null);
      kur();
    };
    window.addEventListener("keydown", onKey, true);
    kurulu++;
    if (oncelik) oncelikli++;
    document.documentElement.dataset.okuyucu = "acik";
    kur();
    return () => {
      window.removeEventListener("keydown", onKey, true);
      if (oncelik) oncelikli--;
      if (zamanlayici) clearTimeout(zamanlayici);
      if (--kurulu === 0) delete document.documentElement.dataset.okuyucu;
      const zaman = setTimeout(() => {
        if (devredilen?.alg === alg) devredilen = null;
        const kalan = alg.sifirla();
        if (kalan.length) birak(kalan);
      }, 0);
      devredilen = { alg, zaman };
    };
  }, [etkin, ayar, oncelik]);
}
export {
  useOkuyucu
};
