import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { tr } from '@shared/dil';
import { KOPMA_MS, OkuyucuAlgilayici, type OncekiTuslar, PIN_AYARI } from '../src/lib/okuyucu/algilayici';

/**
 * Sayfa açılırken okutulan barkod (src/lib/okuyucu/erken.ts): kod ya bütün gelir ya da bütünüyle, uyarıyla reddedilir;
 * kesik kod hiçbir anda kod gibi çıkmaz. Tuşlar sahte pencereye verilir, dinleyici (useOkuyucu) kodun her hanesinden sonra
 * kurulup denenir. Gerçek tarayıcıda e2e/perakende.mjs `acilisOkutmasi`
 */
const k = vi.hoisted(() => ({ efektler: [] as (() => void | (() => void))[], uyarilar: [] as string[], ses: 0 }));
vi.mock('react', async (asil) => ({
  ...(await asil<object>()),
  useRef: (ilk: unknown) => ({ current: ilk }),
  useLayoutEffect: (is: () => void) => void k.efektler.push(is),
}));
vi.mock('../src/lib/toast', () => ({ toast: { warn: (m: string) => k.uyarilar.push(m) } }));
vi.mock('../src/lib/okuyucu/uyari-sesi', () => ({ uyar: () => k.ses++ }));

const KOD = '6001234500029';

class Dugum {
  tagName = 'BODY';
  isContentEditable = false;
  isConnected = true;
  type = 'text';
  closest() {
    return null;
  }
  focus() {
    belge.activeElement = this;
  }
  dispatchEvent(e: { key: string }) {
    (e as { target?: unknown }).target = this;
    birakilan.push([this.tagName, e.key]);
    return true;
  }
}
class Kutu extends Dugum {
  override tagName = 'INPUT';
  #deger = '';
  get value() {
    return this.#deger;
  }
  set value(v: string) {
    this.#deger = v;
  }
}
/** Kodu kendisi isteyen alan (ödeme penceresinin işlem kodu) */
class KodAlani extends Kutu {
  override closest(): null {
    return this as unknown as null;
  }
}
const birakilan: [string, string][] = [];
const belge = { activeElement: null as unknown, body: new Dugum(), documentElement: { dataset: {} as Record<string, string> }, querySelector: () => (pencereAcik ? {} : null), querySelectorAll: () => (pencereAcik ? [{ contains: () => false }] : []) };
let pencereAcik = false;
let simdi = 0;
let dinleyiciler: [string, (e: unknown) => void][] = [];
// Tarayıcı kodu: testlerin tip denetimi sunucununkiyle koşar, dosyalar türsüz yüklenir
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const yukle = (ad: string): Promise<any> => import(/* @vite-ignore */ join(__dirname, '../src/lib/okuyucu', ad));
interface Erken {
  DIZI_MS: number;
  SAKLAMA_MS: number;
  erkenKur: (izle: boolean) => void;
  erkenAl: () => { tuslar: unknown[]; baska: unknown[]; onceki: OncekiTuslar | null };
}
let erken: Erken;
let useOkuyucu: (etkin: boolean, on: (o: { kod: string }) => void, ayar?: object, oncelik?: boolean, kutu?: { current: unknown }) => void;
/** Sahte `window` */
let pencere: Record<string, unknown>;

beforeEach(async () => {
  vi.resetModules();
  Object.assign(k, { efektler: [], uyarilar: [], ses: 0 });
  birakilan.length = 0;
  dinleyiciler = [];
  pencereAcik = false;
  simdi = 0;
  belge.activeElement = belge.body;
  const ekle = (ad: string, fn: (e: unknown) => void) => void dinleyiciler.push([ad, fn]);
  const cikar = (_: string, fn: (e: unknown) => void) => void (dinleyiciler = dinleyiciler.filter((d) => d[1] !== fn));
  pencere = { addEventListener: ekle, removeEventListener: cikar, dispatchEvent: () => true };
  for (const [ad, deger] of Object.entries({ window: pencere, ...pencere, document: belge, location: { pathname: '/adisyon/1' }, Node: Dugum, Element: Dugum, HTMLElement: Dugum, HTMLInputElement: Kutu, HTMLTextAreaElement: class {}, HTMLSelectElement: class {} })) vi.stubGlobal(ad, deger);
  vi.stubGlobal('KeyboardEvent', class { key: string; constructor(_: string, o: { key: string }) { this.key = o.key; } });
  // Kutuya yazma (React'in duyduğu `input` olayı): yazılan metin `data`da
  vi.stubGlobal('InputEvent', class { key: string; constructor(_: string, o: { data: string }) { this.key = `yaz:${o.data}`; } });
  vi.spyOn(performance, 'now').mockImplementation(() => simdi);
  erken = await yukle('erken.ts');
  ({ useOkuyucu } = await yukle('useOkuyucu.ts'));
  return () => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  };
});

/** Tuş `zaman`da basılır, `gec` ms sonra işlenir */
function bas(key: string, zaman: number, { gec = 0, hedef = belge.activeElement as unknown, type = 'keydown' } = {}) {
  simdi = zaman + gec;
  const e = { type, key, code: '', timeStamp: zaman, target: hedef, keyCode: 0, durdu: false, preventDefault() {}, stopImmediatePropagation() { this.durdu = true; } };
  for (const [ad, fn] of [...dinleyiciler]) if (ad === type && !e.durdu) fn(e);
  return e.durdu;
}
function kur(okunan: string[], { oncelik = false, kutu }: { oncelik?: boolean; kutu?: Kutu } = {}) {
  k.efektler.length = 0;
  useOkuyucu(true, (o) => okunan.push(o.kod), oncelik ? PIN_AYARI : undefined, oncelik, kutu ? { current: kutu } : undefined);
  const sok = k.efektler.map((e) => e());
  return () => sok.forEach((s) => s?.());
}
/** Ekrana dokunuş */
const dokun = (zaman: number) => {
  simdi = zaman;
  for (const [ad, fn] of [...dinleyiciler]) if (ad === 'pointerdown') fn({});
};
const bekle = (ms = 5) => new Promise((r) => setTimeout(r, ms));
const EKSIK = tr['okuyucu.eksik'];

describe('sayfa açılırken okutma', () => {
  it('dinleyici kodun hangi hanesinden sonra kurulursa kurulsun kod bütün gelir', async () => {
    erken.erkenKur(true);
    for (let kac = 0; kac <= KOD.length + 1; kac++) {
      const okunan: string[] = [];
      const t0 = 1000 + kac * 1000;
      let sok = () => {};
      [...KOD, 'Enter'].forEach((c, i) => {
        if (i === kac) sok = kur(okunan);
        bas(c, t0 + i * 5);
      });
      if (kac === KOD.length + 1) sok = kur(okunan);
      await bekle();
      expect(okunan, `${kac} haneden sonra`).toEqual([KOD]);
      sok();
      await bekle();
    }
    expect([k.uyarilar, birakilan]).toEqual([[], []]);
  });

  it('başı sayfa açılmadan basılmış kod aranmaz: bir kez uyarı ve ses', async () => {
    // Kayıt kodun ortasında başladı: ilk haneler önceki sayfada kaldı
    simdi = 500;
    erken.erkenKur(true);
    const okunan: string[] = [];
    [...KOD.slice(3), 'Enter'].forEach((c, i) => bas(c, 503 + i * 5));
    const sok = kur(okunan);
    await bekle();
    expect([okunan, k.uyarilar, k.ses]).toEqual([[], [EKSIK], 1]);
    // Sonraki okutma olağan
    [...KOD, 'Enter'].forEach((c, i) => bas(c, 3000 + i * 5));
    expect(okunan).toEqual([KOD]);
    sok();
  });

  it('başı bir yazı kutusuna ya da açık pencereye düşmüş kod kesik aranmaz', async () => {
    erken.erkenKur(true);
    for (const nerede of ['kutu', 'pencere'] as const) {
      const okunan: string[] = [];
      k.uyarilar.length = 0;
      const t0 = nerede === 'kutu' ? 1000 : 5000;
      pencereAcik = nerede === 'pencere';
      [...KOD.slice(0, 2)].forEach((c, i) => bas(c, t0 + i * 5, { hedef: nerede === 'kutu' ? new Kutu() : belge.body }));
      pencereAcik = false;
      const sok = kur(okunan);
      [...KOD.slice(2), 'Enter'].forEach((c, i) => bas(c, t0 + 10 + i * 5));
      await bekle();
      expect([okunan, k.uyarilar], nerede).toEqual([[], [EKSIK]]);
      sok();
      await bekle();
    }
  });

  it('kutuya, pencereye ve giriş ekranına yazılanın yalnız sayısı bilinir, ne olduğu tutulmaz', () => {
    erken.erkenKur(true);
    [...'2468'].forEach((c, i) => bas(c, 1000 + i * 20, { hedef: new Kutu() }));
    expect(erken.erkenAl()).toEqual({ tuslar: [], baska: [], onceki: { sayi: 4, bas: 1000, son: 1060 } });
    vi.stubGlobal('location', { pathname: '/giris' });
    [...'2468'].forEach((c, i) => bas(c, 2000 + i * 20));
    expect(erken.erkenAl().tuslar).toEqual([]);
  });

  it('öncelikli (PIN) dinleyici kaydı devralmaz', async () => {
    erken.erkenKur(true);
    const okunan: string[] = [];
    [...KOD, 'Enter'].forEach((c, i) => bas(c, 1000 + i * 5));
    const sok = kur(okunan, { oncelik: true });
    await bekle();
    expect([okunan, k.uyarilar, birakilan]).toEqual([[], [], []]);
    sok();
  });

  it('açılışta elle yazılan okutma sayılmaz ve sonradan kutuya düşmez; eski tuşlar unutulur', async () => {
    erken.erkenKur(true);
    const okunan: string[] = [];
    [...'havlu', 'Enter'].forEach((c, i) => bas(c, 1000 + i * 120));
    const sok = kur(okunan);
    await bekle(KOPMA_MS + 10);
    expect([okunan, k.uyarilar, birakilan]).toEqual([[], [], []]);
    sok();
    await bekle();
    [...KOD, 'Enter'].forEach((c, i) => bas(c, 5000 + i * 5));
    simdi = 5000 + erken.SAKLAMA_MS + 200;
    kur(okunan)();
    await bekle();
    expect(okunan).toEqual([]);
  });

  it('başka ekranda okutulup ekrana dokunularak geçilen kod buraya yazılmaz, söylenir', async () => {
    erken.erkenKur(true);
    const okunan: string[] = [];
    vi.stubGlobal('location', { pathname: '/yardim' });
    [...KOD, 'Enter'].forEach((c, i) => bas(c, 1000 + i * 5));
    simdi = 1500;
    for (const [ad, fn] of [...dinleyiciler]) if (ad === 'pointerdown') fn({});
    vi.stubGlobal('location', { pathname: '/etiket' });
    const sok = kur(okunan);
    await bekle();
    expect([okunan, k.uyarilar]).toEqual([[], [EKSIK]]);
    sok();
  });

  it('okutma sürerken dokunulup başka ekrana geçilirse kod hangi haneden kesilirse kesilsin bütünüyle reddedilir: bir uyarı', async () => {
    erken.erkenKur(true);
    const tuslar = [...KOD, 'Enter'];
    let t0 = 1000;
    for (let dokunus = 1; dokunus < tuslar.length; dokunus++) {
      for (let kurulum = dokunus; kurulum <= tuslar.length; kurulum++) {
        const okunan: string[] = [];
        k.uyarilar.length = 0;
        t0 += 1000;
        let sok = () => {};
        vi.stubGlobal('location', { pathname: '/yardim' });
        tuslar.forEach((c, i) => {
          if (i === dokunus) dokun(t0 + i * 15 - 5);
          if (i === kurulum) {
            vi.stubGlobal('location', { pathname: '/etiket' });
            sok = kur(okunan);
          }
          expect(bas(c, t0 + i * 15), `${dokunus} / ${kurulum} / ${i}`).toBe(i >= kurulum);
        });
        vi.stubGlobal('location', { pathname: '/etiket' });
        if (kurulum === tuslar.length) sok = kur(okunan);
        await bekle(1);
        expect([okunan, k.uyarilar], `dokunuş ${dokunus}, dinleyici ${kurulum} haneden sonra`).toEqual([[], [EKSIK]]);
        sok();
        await bekle(1);
      }
    }
    expect(birakilan).toEqual([]);
  });

  it('saklama süresi kodun ortasında dolarsa kod bölünmez: bütün gelir ya da hiç gelmez', async () => {
    erken.erkenKur(true);
    for (let i = 0; i <= KOD.length + 1; i++) {
      const okunan: string[] = [];
      const t0 = 1000 + i * 20_000;
      [...KOD, 'Enter'].forEach((c, n) => bas(c, t0 + n * 5));
      simdi = t0 + i * 5 + erken.SAKLAMA_MS - 1;
      const sok = kur(okunan);
      await bekle(1);
      expect(okunan, `${i} haneden sonra`).toEqual(i ? [] : [KOD]);
      sok();
      await bekle(1);
    }
    expect(k.uyarilar).toEqual([]);
  });

  it('dinleyiciden önce okutulan kod, yarısı sonra gelen ikinciden önce verilir', async () => {
    erken.erkenKur(true);
    const okunan: string[] = [];
    [...KOD, 'Enter'].forEach((c, i) => bas(c, 1000 + i * 5));
    const ikinci = [...'6001234500111', 'Enter'];
    ikinci.slice(0, 5).forEach((c, i) => bas(c, 1200 + i * 5));
    const sok = kur(okunan);
    ikinci.slice(5).forEach((c, i) => bas(c, 1225 + i * 5));
    await bekle();
    expect([okunan, k.uyarilar]).toEqual([[KOD, '6001234500111'], []]);
    sok();
  });

  it('dinleyici okutmanın ortasında kapanırsa kalanı arkadaki kutuya ya da pencereye düşmez, bir kez uyarılır', async () => {
    erken.erkenKur(true);
    const onceki = dinleyiciler.length;
    for (const araver of [false, true]) {
      for (let kac = 1; kac <= KOD.length; kac++) {
        const okunan: string[] = [];
        k.uyarilar.length = 0;
        const kutu = new Kutu();
        const t0 = 10_000 * kac + (araver ? 5000 : 0);
        const sok = kur(okunan, { kutu });
        const pencereDugmesi = new Dugum();
        for (const [i, c] of [...KOD, 'Enter'].entries()) {
          if (i === kac) {
            sok();
            pencereAcik = true;
            belge.activeElement = pencereDugmesi;
            if (araver) await bekle(2);
          }
          expect(bas(c, t0 + i * 5), `${kac} / ${i}`).toBe(true);
        }
        await bekle(2);
        expect([okunan, k.uyarilar, kutu.value, birakilan], `${kac} haneden sonra`).toEqual([[], [EKSIK], '', []]);
        expect(belge.activeElement).toBe(pencereDugmesi);
        expect(dinleyiciler.length).toBe(onceki);
        pencereAcik = false;
        belge.activeElement = belge.body;
      }
    }
  });

  it('dinleyici kapanırken elle yazılan hane kaybolmaz ama açık pencerenin arkasındaki kutu odaklanmaz', async () => {
    erken.erkenKur(true);
    const kutu = new Kutu();
    const sok = kur([], { kutu });
    bas('h', 5000);
    pencereAcik = true;
    sok();
    simdi = 5100;
    await bekle(KOPMA_MS * 2 + 20);
    expect([birakilan, belge.activeElement === belge.body, k.uyarilar]).toEqual([[['BODY', 'h']], true, []]);
    // Dinleyici kuruluyken de: pencere açıksa gövdeye yazılan arkadaki kutuya gitmez
    const sok2 = kur([], { kutu });
    bas('a', 9000);
    bas('b', 9120);
    expect([birakilan.at(-1), belge.activeElement === belge.body]).toEqual([['BODY', 'a'], true]);
    sok2();
    simdi = 9300;
    await bekle(KOPMA_MS * 2 + 20);
    expect(birakilan.at(-1)).toEqual(['BODY', 'b']);
  });

  it('onay penceresi okutmanın ortasında kapanırsa satış ekranı kalan haneleri kod sanmaz: bir uyarı', async () => {
    erken.erkenKur(true);
    for (const kod of [KOD, 'PIL01']) {
      for (const araver of [false, true]) {
        for (let kac = 1; kac <= kod.length; kac++) {
          const satis: string[] = [];
          k.uyarilar.length = 0;
          const t0 = simdi + 5000;
          const satisSok = kur(satis);
          const onaySok = kur([], { oncelik: true });
          for (const [i, c] of [...kod, 'Enter'].entries()) {
            if (i === kac) {
              onaySok();
              await bekle(araver || kod.length < 8 ? 2 : 0);
            }
            expect(bas(c, t0 + i * 15), `${kod} ${kac} / ${i}`).toBe(true);
          }
          await bekle(2);
          expect([satis, k.uyarilar, birakilan], `${kod}: ${kac} haneden sonra`).toEqual([[], [EKSIK], []]);
          // Sonraki okutma satışın
          [...kod, 'Enter'].forEach((c, i) => bas(c, t0 + 1000 + i * 15));
          expect(satis).toEqual([kod]);
          satisSok();
          await bekle(1);
        }
      }
    }
  });

  it('onay penceresi kapanırken sayfa takılsa da kalan haneler kod sanılmaz: zamanlayıcı tuştan önce çalışır', () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    try {
      erken.erkenKur(true);
      // 60 ms: gecikmiş zamanlayıcı bir kez çalıştı; 130 ms: ek bekleme de doldu, tutulanlar bırakıldı
      for (const takilma of [60, 130]) {
        for (let kac = 1; kac <= KOD.length; kac++) {
          const satis: string[] = [];
          k.uyarilar.length = 0;
          birakilan.length = 0;
          const t0 = simdi + 5000;
          const satisSok = kur(satis);
          const onaySok = kur([], { oncelik: true });
          [...KOD, 'Enter'].forEach((c, i) => {
            if (i === kac) {
              simdi = t0 + (i - 1) * 12 + 1;
              onaySok();
              simdi += 150;
              vi.advanceTimersByTime(takilma);
            }
            const zaman = t0 + i * 12;
            bas(c, zaman, { gec: Math.max(0, simdi - zaman) });
          });
          vi.advanceTimersByTime(400);
          expect([satis, k.uyarilar], `${takilma} ms, ${kac} haneden sonra`).toEqual([[], [EKSIK]]);
          if (takilma === 60) expect(birakilan).toEqual([]);
          // Sonraki okutma satışın
          const t1 = simdi + 1000;
          [...KOD, 'Enter'].forEach((c, i) => bas(c, t1 + i * 12));
          expect(satis).toEqual([KOD]);
          satisSok();
          vi.advanceTimersByTime(400);
        }
      }
    } finally {
      vi.useRealTimers();
    }
  });

  it('tek dinleyicinin erken bıraktığı ya da sığmadığı için bıraktığı başın kalanı da aranmaz', () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    try {
      erken.erkenKur(true);
      const okunan: string[] = [];
      const sok = kur(okunan);
      // Sayfa ek beklemeden de uzun takıldı: ilk beş hane bırakıldı
      [...KOD.slice(0, 5)].forEach((c, i) => bas(c, 5000 + i * 12));
      simdi = 5300;
      vi.advanceTimersByTime(130);
      [...KOD.slice(5), 'Enter'].forEach((c, i) => bas(c, 5060 + i * 12, { gec: 240 }));
      expect([okunan, k.uyarilar]).toEqual([[], [EKSIK]]);
      [...'A'.repeat(140), 'Enter'].forEach((c, i) => bas(c, 9000 + i * 5));
      expect([okunan, k.uyarilar]).toEqual([[], [EKSIK, EKSIK]]);
      // Ctrl'lü ön ekle gelen kod eksik değildir
      for (const [ad, fn] of [...dinleyiciler]) if (ad === 'keydown') fn({ type: ad, key: 'b', ctrlKey: true, timeStamp: 12_000, target: belge.body, preventDefault() {}, stopImmediatePropagation() {} });
      [...KOD, 'Enter'].forEach((c, i) => bas(c, 12_005 + i * 5));
      expect(okunan).toEqual([KOD]);
      sok();
    } finally {
      vi.useRealTimers();
    }
  });

  it('PIN istenirken takılan sayfa kodu bölerse kalan haneler PIN olarak gitmez', () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    try {
      erken.erkenKur(true);
      const okunan: string[] = [];
      const sok = kur(okunan, { oncelik: true });
      [...KOD.slice(0, 7)].forEach((c, i) => bas(c, 5000 + i * 12));
      simdi = 5300;
      vi.advanceTimersByTime(60);
      const once = birakilan.length;
      [...KOD.slice(7), 'Enter'].forEach((c, i) => expect(bas(c, 5084 + i * 12, { gec: 216 })).toBe(true));
      vi.advanceTimersByTime(400);
      expect([okunan.length, birakilan.length - once, k.uyarilar]).toEqual([1, 0, []]);
      // Hızlı yazılan PIN okutma değildir: Enter onaya gider
      [...'2468'].forEach((c, i) => bas(c, 9000 + i * 5));
      expect(bas('Enter', 9020)).toBe(false);
      expect(okunan.length).toBe(1);
      sok();
    } finally {
      vi.useRealTimers();
    }
  });

  it('kod alanında başlayan okutma alan ortadan kalkınca kesik aranmaz: hangi haneden sonra olursa olsun bir uyarı', async () => {
    erken.erkenKur(true);
    const okunan: string[] = [];
    const sok = kur(okunan);
    for (let kac = 1; kac <= KOD.length; kac++) {
      const t0 = 5000 * kac;
      k.uyarilar.length = 0;
      const alan = new KodAlani();
      belge.activeElement = alan;
      for (const [i, c] of [...KOD, 'Enter'].entries()) {
        if (i === kac) belge.activeElement = belge.body;
        // Alanın tuşuna dokunulmaz, kalanı yutulur
        expect(bas(c, t0 + i * 12), `${kac} / ${i}`).toBe(i >= kac);
      }
      expect([okunan, k.uyarilar, birakilan], `${kac} haneden sonra`).toEqual([[], [EKSIK], []]);
      // Alan kodu bütün aldıysa ya da elle yazıldıysa sonraki okutma olağan
      belge.activeElement = alan;
      [...'SLK4', 'Enter'].forEach((c, i) => expect(bas(c, t0 + 1000 + i * 120)).toBe(false));
      belge.activeElement = belge.body;
      [...KOD, 'Enter'].forEach((c, i) => bas(c, t0 + 2000 + i * 12));
      expect(okunan.splice(0)).toEqual([KOD]);
    }
    sok();
  });

  it('okutma sürerken odak kod alanına geçerse kod bölünmez: sayfaya ve alana düşmez, bir uyarı', async () => {
    erken.erkenKur(true);
    const okunan: string[] = [];
    const sok = kur(okunan);
    for (let kac = 1; kac <= KOD.length; kac++) {
      const t0 = 5000 * kac;
      k.uyarilar.length = 0;
      const alan = new KodAlani();
      belge.activeElement = belge.body;
      for (const [i, c] of [...KOD, 'Enter'].entries()) {
        if (i === kac) belge.activeElement = alan;
        expect(bas(c, t0 + i * 12), `${kac} / ${i}`).toBe(true);
      }
      expect([okunan, k.uyarilar, birakilan, alan.value], `${kac} haneden sonra`).toEqual([[], [EKSIK], [], '']);
    }
    // Elle yazılan: önceki hane yerine, sonrakiler ve Enter alana gider
    const alan = new KodAlani();
    belge.activeElement = belge.body;
    bas('5', 90_000);
    belge.activeElement = alan;
    expect([...'SL', 'Enter'].map((c, i) => bas(c, 90_120 + i * 120))).toEqual([false, false, false]);
    expect(birakilan).toEqual([['BODY', '5']]);
    // Duraksız basılmış iki tuş okutma değildir: tutulan alana yazılır, Enter alanın işini yapar
    birakilan.length = 0;
    belge.activeElement = belge.body;
    bas('7', 95_000);
    belge.activeElement = alan;
    expect([bas('S', 95_040), bas('Enter', 95_160)]).toEqual([true, false]);
    expect(birakilan).toEqual([['BODY', '7'], ['INPUT', 'yaz:S']]);
    sok();
  });

  it('kod kutusu verilen ekranda 36-50 ms aralıklı okuyucunun kodu ve Enter\'ı kutuya gider, odak başka yerdeyken de', async () => {
    erken.erkenKur(true);
    for (const dt of [36, 40, 44, 50]) {
      for (const hedef of [belge.body, new Dugum()]) {
        birakilan.length = 0;
        const okunan: string[] = [];
        const kutu = new Kutu();
        const t0 = simdi + 5000;
        const sok = kur(okunan, { kutu });
        belge.activeElement = hedef;
        [...KOD].forEach((c, i) => bas(c, t0 + i * dt));
        expect(bas('Enter', t0 + KOD.length * dt), `${dt} ms`).toBe(true);
        expect([okunan, k.uyarilar, birakilan]).toEqual([[], [], [['INPUT', `yaz:${KOD}`], ['INPUT', 'Enter']]]);
        // Odak kutudayken Enter zaten kutunundur: ikinci kez gönderilmez
        birakilan.length = 0;
        [...KOD].forEach((c, i) => bas(c, t0 + 3000 + i * dt));
        expect(bas('Enter', t0 + 3000 + KOD.length * dt)).toBe(false);
        expect(birakilan).toEqual([['INPUT', `yaz:${KOD}`]]);
        sok();
        await bekle(1);
      }
    }
  });

  it('tuşu sırayla bekleyen okuyucunun kodu meşgul sayfada kesik aranmaz, yeniden istenir; kişinin yazımı değişmez', () => {
    erken.erkenKur(true);
    const okunan: string[] = [];
    const sok = kur(okunan);
    // Basış 26, bırakış 22 ms bekledi: ikinci hane ilkinden 63 ms sonra basılabildi
    bas('6', 1000, { gec: 26 });
    bas('6', 1033, { gec: 22, type: 'keyup' });
    [...KOD.slice(1), 'Enter'].forEach((c, i) => bas(c, 1063 + i * 5));
    expect([okunan, k.uyarilar, birakilan]).toEqual([[], [EKSIK], []]);
    // 120 ms aralıklı yazım, her tuş 40 ms beklese de okutma değildir
    [...'12345678', 'Enter'].forEach((c, i) => bas(c, 5000 + i * 120, { gec: 40 }));
    expect([okunan, k.uyarilar]).toEqual([[], [EKSIK]]);
    sok();
  });

  it('meşgul sayfanın birleştirdiği iki ayrı giriş tek kod olmaz: bir uyarı; her hanesi bekleyen barkod bütün gelir', () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    try {
      erken.erkenKur(true);
      const okunan: string[] = [];
      const sok = kur(okunan);
      const EAN = '4006381333931';
      const UPC = '036000291452';
      /** Parçalar 5 ms aralıklı; her parçanın son tuşu `gec` ms bekler, sıradaki parça ondan `ara` ms sonra basılır */
      const dene = (parcalar: string[][], gec: number, ara: number) => {
        okunan.length = k.uyarilar.length = birakilan.length = 0;
        let t = simdi + 5000;
        for (const p of parcalar) {
          p.forEach((c, i) => bas(c, (t += 5), { gec: i === p.length - 1 ? gec : 0 }));
          t += gec + ara - 5;
        }
        for (let i = 0; i < 40; i++) {
          simdi += 10;
          vi.advanceTimersByTime(10);
        }
        return [[...okunan], [...k.uyarilar]];
      };
      const RED = [[], [EKSIK]];
      for (const ara of [1, 10, 45]) {
        // Yazılan adet ve okutma: son ekli, son eksiz
        for (const adet of ['2', '0', '12', '17']) {
          for (const kod of [KOD, UPC, 'PIL01']) expect(dene([[...adet], [...kod, 'Enter']], 300, ara), `${adet} + ${kod} / ${ara} ms`).toEqual(RED);
          expect(dene([[...adet], [...KOD]], 300, ara), `${adet} + son eksiz / ${ara} ms`).toEqual(RED);
        }
        // Son eksiz iki okutma; son eksiz okutma ve ardından yazılan adet
        expect(dene([[...EAN], [...KOD]], 400, ara), `iki okutma / ${ara} ms`).toEqual(RED);
        expect(dene([[...UPC], ['9']], 400, ara), `okutma + adet / ${ara} ms`).toEqual(RED);
        // Ortasında takılan tek kod da iki girişten ayrılmaz: kesik değil, reddedilir
        for (let i = 1; i < EAN.length; i++) expect(dene([[...EAN.slice(0, i)], [...EAN.slice(i), 'Enter']], 300, ara), `${i} / ${ara} ms`).toEqual(RED);
        // Her hanesi bekleyen barkod iki giriş olamaz
        expect(dene([...[...EAN].map((c) => [c]), ['Enter']], 60, ara), `hane hane / ${ara} ms`).toEqual(ara > 35 ? [[], []] : [[EAN], []]);
        expect(dene([[...'PIL'], [...'01-AB', 'Enter']], 300, ara), `iç kod / ${ara} ms`).toEqual(RED);
        // Birleşmeyen (düşülünce de aralı) iki giriş eskisi gibi ayrıdır
        expect(dene([['2'], [...KOD, 'Enter']], 300, 60)).toEqual([[KOD], []]);
        expect(birakilan).toEqual([['BODY', '2']]);
      }
      // Her tuşu bekleten sayfada elle yazılan ne okutmadır ne reddedilir: yerine yazılır, Enter geçer
      okunan.length = k.uyarilar.length = birakilan.length = 0;
      const t0 = simdi + 5000;
      expect([...'havlu', 'Enter'].map((c, i) => bas(c, t0 + i * 120, { gec: 100 })).at(-1)).toBe(false);
      expect([okunan, k.uyarilar, birakilan.map((b) => b[1]).join('')]).toEqual([[], [], 'havlu']);
      sok();
    } finally {
      vi.useRealTimers();
    }
  });

  it('dinleyiciden önce basılıp meşgul sayfanın birleştirdiği iki giriş de tek kod olmaz', async () => {
    erken.erkenKur(true);
    const okunan: string[] = [];
    bas('2', 1000, { gec: 300 });
    [...KOD, 'Enter'].forEach((c, i) => bas(c, 1310 + i * 5));
    const sok = kur(okunan);
    await bekle();
    expect([okunan, k.uyarilar]).toEqual([[], [EKSIK]]);
    sok();
  });

  it('kod kutusu verilen ekranda gövdeye elle yazılan karakter o kutuya gider, okutulan hiç düşmez', async () => {
    erken.erkenKur(true);
    const okunan: string[] = [];
    const kutu = new Kutu();
    const sok = kur(okunan, { kutu });
    bas('h', 5000);
    bas('a', 5120);
    [...KOD, 'Enter'].forEach((c, i) => bas(c, 5400 + i * 5));
    expect([okunan, birakilan.map((b) => b.join())]).toEqual([[KOD], ['INPUT,yaz:h', 'INPUT,yaz:a']]);
    expect(belge.activeElement).toBe(kutu);
    sok();
  });

  it('sayfa takılıp kod ikiye bölünürse kalanı aranmaz, kutuya düşen başı geri alınır', async () => {
    erken.erkenKur(true);
    const okunan: string[] = [];
    const kutu = new Kutu();
    const sok = kur(okunan, { kutu });
    belge.activeElement = kutu;
    // Ekran açılırken: ilk hane 80 ms önde kaldı ve kutuya bırakıldı
    kutu.value = 'havlu';
    bas('6', 1000);
    [...KOD.slice(1), 'Enter'].forEach((c, i) => bas(c, 1080 + i * 5));
    expect([okunan, k.uyarilar, kutu.value]).toEqual([[], [EKSIK], 'havlu']);
    // Açılış geçince adet yazıp hemen okutmak okutmadır
    bas('7', 8000);
    [...KOD, 'Enter'].forEach((c, i) => bas(c, 8060 + i * 5));
    expect(okunan).toEqual([KOD]);
    sok();
  });

  it('açılışta da araya dokunuş girdiyse okutma okutmadır; elle yazılan arama ve Enter geçer', () => {
    erken.erkenKur(true);
    const okunan: string[] = [];
    const sok = kur(okunan);
    [...'nevresim'].forEach((c, i) => bas(c, 100 + i * 100));
    expect(bas('Enter', 900)).toBe(false);
    simdi = 950;
    for (const [ad, fn] of [...dinleyiciler]) if (ad === 'pointerdown') fn({});
    [...KOD, 'Enter'].forEach((c, i) => bas(c, 1000 + i * 5));
    expect([okunan, k.uyarilar, birakilan.map((x) => x[1]).join('')]).toEqual([[KOD], [], 'nevresim']);
    sok();
  });

  it('her hanesi ayrı düşen kod da sessizce kaybolmaz: dinleyiciden önce de sonra da uyarı çıkar', async () => {
    erken.erkenKur(true);
    const okunan: string[] = [];
    [...KOD, 'Enter'].forEach((c, i) => bas(c, 1000 + i * 60));
    let sok = kur(okunan);
    await bekle();
    expect([okunan, k.uyarilar]).toEqual([[], [EKSIK]]);
    sok();
    await bekle();
    sok = kur(okunan);
    [...KOD, 'Enter'].forEach((c, i) => bas(c, 1900 + i * 60));
    expect([okunan, k.uyarilar]).toEqual([[], [EKSIK, EKSIK]]);
    sok();
  });

  it('ekran açılırken takılma daha uzun: ilk iki saniyede bir saniyeye dek kopan baş da aranmaz', () => {
    erken.erkenKur(true);
    const okunan: string[] = [];
    const sok = kur(okunan);
    bas('6', 100);
    [...KOD.slice(1), 'Enter'].forEach((c, i) => bas(c, 600 + i * 5));
    expect([okunan, k.uyarilar]).toEqual([[], [EKSIK]]);
    sok();
  });

  it('ekran açılırken takılma kodun ortasındaysa ilk yarısı son eksiz kod sanılmaz, kod bütün gelir', () => {
    erken.erkenKur(true);
    const okunan: string[] = [];
    const sok = kur(okunan);
    [...KOD.slice(0, 10)].forEach((c, i) => bas(c, 100 + i * 5));
    [...KOD.slice(10), 'Enter'].forEach((c, i) => bas(c, 345 + i * 5));
    expect(okunan).toEqual([KOD]);
    sok();
  });

  it("index.html'in tuttuğu olaylar devralınır; Uzaktan'da kayıt bırakılır ve hiçbir şey dinlenmez", async () => {
    const ham = Object.assign([...KOD, 'Enter'].map((key, i) => [{ type: 'keydown', key, timeStamp: 900 + i * 5, target: belge.body }, 1000]), { bas: 100, al: () => {} });
    Object.assign(pencere, { __erkenTuslar: ham });
    simdi = 1000;
    erken.erkenKur(true);
    const okunan: string[] = [];
    kur(okunan)();
    await bekle();
    expect(okunan).toEqual([KOD]);
    dinleyiciler = [];
    Object.assign(pencere, { __erkenTuslar: ham });
    erken.erkenKur(false);
    expect([dinleyiciler, erken.erkenAl().tuslar, '__erkenTuslar' in pencere]).toEqual([[], [], false]);
  });

  it('eşik algılayıcınınkiyle aynı; kaydı index.html başlatır, ana paket devralır', () => {
    expect(erken.DIZI_MS).toBe(KOPMA_MS);
    expect(readFileSync('index.html', 'utf8')).toMatch(/__erkenTuslar[\s\S]*<body/);
    expect(readFileSync('src/main.tsx', 'utf8')).toContain('erkenKur(!REMOTE)');
  });
});

describe('başı görülmeyen dizi (algılayıcı)', () => {
  const oynat = (metin: string, dt: number, once: { sayi: number; bas: number | null; son: number }) => {
    const alg = new OkuyucuAlgilayici<string>();
    alg.oncesi(once);
    const kararlar = [...metin, 'Enter'].map((key, i) => alg.tus({ key, zaman: 1000 + i * dt }, key));
    return { okutma: kararlar.flatMap((x) => x.okutma ?? []), birak: kararlar.flatMap((x) => x.birak ?? []).join('') };
  };
  it('okutma hızındaysa tek hane kalsa da eksiktir; arası açık ya da elle yazılmışsa olduğu gibi bırakılır', () => {
    expect(oynat('9', 5, { sayi: 12, bas: 935, son: 995 })).toEqual({ okutma: [{ kod: '9', sonek: 'enter', eksik: true }], birak: '' });
    expect(oynat('29', 5, { sayi: 1, bas: null, son: 1000 }).okutma[0]).toMatchObject({ eksik: true });
    expect(oynat('0029', 5, { sayi: 3, bas: 900, son: 940 }).okutma).toEqual([{ kod: '0029', sonek: 'enter' }]);
    expect(oynat('12', 120, { sayi: 3, bas: 700, son: 960 })).toEqual({ okutma: [], birak: '12' });
    // Haneleri görülmemiş kodun yalnız son eki kaldı: Enter odaktaki düğmeye basmaz. PIN boyunda dizide geçer
    expect(oynat('', 5, { sayi: 13, bas: 935, son: 995 }).okutma).toEqual([{ kod: '', sonek: 'enter', eksik: true }]);
    expect(oynat('', 5, { sayi: 6, bas: 970, son: 995 }).okutma).toEqual([]);
  });

  /** Açılıştaki gibi (son eksiz kod 300 ms bekler) son eksiz diziler: aralarında `ara` ms */
  const sonEksiz = (parcalar: string[], ara: number) => {
    const alg = new OkuyucuAlgilayici<string>();
    alg.sabirMs = 300;
    let t = 1000;
    const okutma: ({ kod: string; eksik?: true } | undefined)[] = [];
    for (const p of parcalar) {
      for (const key of p) okutma.push(alg.tus({ key, zaman: (t += 5) }, key).okutma);
      t += ara - 5;
    }
    okutma.push(alg.sessizlik(t + 1000).okutma);
    return okutma.flatMap((o) => (o ? [o.eksik ? 'eksik' : o.kod] : []));
  };
  it('açılışta son eksiz okuyucuyla art arda iki okutma tek kod olmaz: reddedilir; takılan tek barkod bütün gelir', () => {
    for (const ara of [60, 100, 200, 290]) {
      expect(sonEksiz([KOD, KOD], ara), `${ara} ms`).toEqual(['eksik']);
      // Sağlaması tutan barkod nerede takılırsa takılsın bütündür
      for (let i = 8; i < 13; i++) expect(sonEksiz(['4006381333931'.slice(0, i), '4006381333931'.slice(i)], ara), `${i} / ${ara} ms`).toEqual(['4006381333931']);
    }
    expect(sonEksiz([KOD, KOD], 400)).toEqual([KOD, KOD]);
  });

  it('dinleyiciden önceki yarısından sonra takılan kod da aranmaz (açılışta); elle yazılan tek hane bölmez', () => {
    const dene = (sayi: number) => {
      const alg = new OkuyucuAlgilayici<string>();
      alg.kopukMs = 600;
      alg.oncesi({ sayi, bas: 900, son: 940 });
      return ['0', '0', '2', '9', 'Enter'].map((key, i) => alg.tus({ key, zaman: 1140 + i * 5 }, key).okutma).at(-1)?.eksik;
    };
    expect([dene(9), dene(1)]).toEqual([true, undefined]);
  });
});
