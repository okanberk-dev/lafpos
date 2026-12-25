import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { tr } from '@shared/dil';
import { ADET_AYARI } from '../src/lib/belgeOkutma';
import { GEC_SONEK_MS, KOPMA_MS, PIN_AYARI } from '../src/lib/okuyucu/algilayici';

/**
 * Başı görülmeyen okutma (src/lib/okuyucu/useOkuyucu.ts, index.html `tusKosusu`): dinleyici okutmanın ortasında kurulduysa kalan
 * haneler kod sayılmaz, yeniden okutulması istenir. Başka hiçbir şey değişmez: rastgele tuş, duraklama, odak ve pencere
 * dizileri 0.115.0'ın dinleyicisine (tests/fixtures/okuyucu-0.115.0.mjs) ve bugünküne aynen verilir, kutular, tuşların
 * yazıldığı an ve okunan kodlar karşılaştırılır. Tarayıcı, olay döngüsüyle birlikte sahtedir
 */
const k = vi.hoisted(() => ({ efektler: [] as (() => void | (() => void))[], uyari: (_: string) => {}, ses: 0 }));
vi.mock('react', async (asil) => ({ ...(await asil<object>()), useRef: (ilk: unknown) => ({ current: ilk }), useEffect: (is: () => void) => void k.efektler.push(is) }));
vi.mock('../src/lib/toast', () => ({ toast: { warn: (m: string) => k.uyari(m) } }));
vi.mock('../src/lib/okuyucu/uyari-sesi', () => ({ uyar: () => k.ses++ }));

type Okuyucu = (etkin: boolean, on: (o: { kod: string; eksik?: true }) => void, ayar?: object, oncelik?: boolean) => void;
type Yer = 'satis' | 'adet' | 'pin';
type Olay =
  | { t: number; tur: 'tus'; key: string; repeat?: boolean }
  | { t: number; tur: 'odak'; kutu: string }
  | { t: number; tur: 'mesgul'; sure: number; onceTus: boolean }
  | { t: number; tur: 'dinle'; yer: Yer }
  | { t: number; tur: 'birak'; yer: Yer }
  | { t: number; tur: 'yenile'; yer: Yer };

class Dugum {
  isContentEditable = false;
  isConnected = true;
  type = 'text';
  value = '';
  constructor(readonly ad: string) {}
  /** Kodu kendisi isteyen alan (`data-okuyucu-alani`) */
  closest() {
    return this.ad === 'kod' ? this : null;
  }
  dispatchEvent(e: { key?: string }) {
    if (e.key) sayfa.yaz(this, e.key);
    return true;
  }
}
class Kutu extends Dugum {
  // Okuyucu bıraktığı metni imlecin yerine yazar
  setRangeText(metin: string) {
    for (const c of metin) sayfa.yaz(this, c);
  }
}
class Yok {}

let simdi = 0;
let isler: { an: number; is: () => void }[] = [];
let dinleyiciler: ((e: unknown) => void)[] = [];
let sayfa: { yaz: (yer: Dugum, key: string) => void };
let oncekiSurum: Okuyucu;
let bugun: Okuyucu;
const belge = { activeElement: null as unknown as Dugum, body: new Dugum('govde'), documentElement: { dataset: {} } };
const html = readFileSync(join(__dirname, '../index.html'), 'utf8');
const kayit = /\(function tusKosusu\(\) \{[\s\S]*?\n {6}\}\)\(\);/.exec(html)![0];

beforeEach(async () => {
  const pencere = {
    addEventListener: (_: string, fn: (e: unknown) => void) => void dinleyiciler.push(fn),
    removeEventListener: (_: string, fn: (e: unknown) => void) => void (dinleyiciler = dinleyiciler.filter((d) => d !== fn)),
    dispatchEvent: () => true,
  };
  const olay = class {
    isTrusted = false;
    key?: string;
    constructor(_: string, o: { key?: string }) {
      this.key = o.key;
    }
  };
  const genel = { window: pencere, ...pencere, document: belge, Node: Dugum, Element: Dugum, HTMLElement: Dugum, HTMLInputElement: Kutu, HTMLTextAreaElement: Yok, HTMLSelectElement: Yok, KeyboardEvent: olay, InputEvent: olay };
  for (const [ad, deger] of Object.entries(genel)) vi.stubGlobal(ad, deger);
  // Tarayıcı kodu: testlerin tip denetimi sunucununkiyle koşar, dosyalar türsüz yüklenir
  const yukle = async (yol: string): Promise<Okuyucu> => (await import(/* @vite-ignore */ join(__dirname, yol))).useOkuyucu;
  oncekiSurum = await yukle('fixtures/okuyucu-0.115.0.mjs');
  bugun = await yukle('../src/lib/okuyucu/useOkuyucu.ts');
  return () => vi.unstubAllGlobals();
});

/** Karakterler aralarında KOPMA_MS'den uzun boşluk olmadıkça tek girişindir; Enter ve Tab ucu olduğu girişindir */
function girisler(olaylar: Olay[]): number[] {
  const out: number[] = [];
  let son: { t: number; surer: boolean } | null = null;
  let no = -1;
  for (const o of olaylar) {
    if (o.tur !== 'tus') continue;
    if (o.key === 'Shift') {
      out.push(-1);
      continue;
    }
    const karakter = o.key.length === 1 && o.key !== ' ' && !o.repeat;
    if (!son?.surer || o.t - son.t > KOPMA_MS || o.repeat) no++;
    out.push(no);
    son = { t: o.t, surer: karakter };
  }
  return out;
}

interface Sonuc {
  /** Kutuya yazılan karakterler, Enter'lar (kutunun o anki içeriğiyle) ve okunan kodlar, sırasıyla */
  yazilan: { yer: string; key: string; an: number; tus: number }[];
  kodlar: { yer: Yer; kod: string }[];
  uyarilar: string[];
  /** Reddedilen girişler (`girisler`) ve reddeden dinleyici */
  red: Map<number, string>;
  /** Tuş başına onu alması gereken: kurulu dinleyici ya da alanın kendisi */
  sahip: string[];
}

function oynat(useOkuyucu: Okuyucu, olaylar: Olay[]): Sonuc {
  const giris = girisler(olaylar);
  const s: Sonuc = { yazilan: [], kodlar: [], uyarilar: [], red: new Map(), sahip: [] };
  const kutular: Record<string, Dugum> = { a: new Kutu('a'), b: new Kutu('b'), kod: new Kutu('kod'), govde: belge.body };
  const kurulu: Partial<Record<Yer, { ad: string; sok: () => void }>> = {};
  const adlar = new Map<unknown, string>();
  let kurulan = 0;
  let tus = -1;
  [simdi, isler, dinleyiciler] = [0, [], []];
  belge.activeElement = belge.body;
  vi.stubGlobal('performance', { now: () => simdi });
  vi.stubGlobal('setTimeout', (is: () => void, ms = 0) => {
    const i = { an: simdi + ms, is };
    isler.push(i);
    return i;
  });
  vi.stubGlobal('clearTimeout', (i: unknown) => void (isler = isler.filter((x) => x !== i)));
  sayfa = { yaz: (yer, key) => void s.yazilan.push({ yer: yer.ad, key, an: simdi, tus }) };
  /** Kararı süren girişin tuşu getirdiyse o giriş; duraklama getirdiyse bu dinleyicinin tuttuğu son tuşunki */
  const reddet = (yer: Yer) => {
    let i = tus;
    if (!tusIsleniyor || giris.indexOf(giris[i]) === i) {
      if (tusIsleniyor) i--;
      while (giris[i] === -1 || !s.sahip[i].startsWith(yer)) i--;
    }
    s.red.set(giris[i], kurulu[yer]!.ad);
  };
  let tusIsleniyor = false;
  k.uyari = (m) => {
    s.uyarilar.push(m);
    reddet(kurulu.adet ? 'adet' : 'satis');
  };
  const kur = (yer: Yer) => {
    k.efektler.length = 0;
    const on = (o: { kod: string; eksik?: true }) => (o.eksik ? reddet(yer) : s.kodlar.push({ yer, kod: o.kod }));
    useOkuyucu(true, on, yer === 'pin' ? PIN_AYARI : yer === 'adet' ? ADET_AYARI : undefined, yer === 'pin');
    const sokucu = k.efektler.map((e) => e());
    const ad = `${yer}${kurulan++}`;
    adlar.set(dinleyiciler[dinleyiciler.length - 1], ad);
    kurulu[yer] = { ad, sok: () => sokucu.forEach((x) => x?.()) };
  };
  const sok = (yer: Yer) => {
    kurulu[yer]?.sok();
    delete kurulu[yer];
  };
  const ilerle = (an: number) => {
    for (;;) {
      const i = isler.filter((x) => x.an <= an).sort((x, y) => x.an - y.an)[0];
      if (!i) break;
      isler = isler.filter((x) => x !== i);
      simdi = Math.max(simdi, i.an);
      i.is();
    }
    simdi = Math.max(simdi, an);
  };

  // index.html'in kaydı sayfanın ilk dinleyicisidir
  new Function(kayit)();
  let bekleyen = false;
  for (const o of olaylar) {
    // Takılan sayfada sıradaki tuş zamanlayıcıdan önce de işlenebilir
    if (!(bekleyen && o.tur === 'tus' && o.t <= simdi)) {
      ilerle(Math.max(simdi, o.t));
      bekleyen = false;
    }
    // Onay açıkken alttaki ekranın dinleyicisi kurulmaz: onayınki hep sonra kurulur (useOkuyucu.ts)
    if ((o.tur === 'dinle' || o.tur === 'yenile') && o.yer !== 'pin' && kurulu.pin) continue;
    if (o.tur === 'mesgul') {
      simdi += o.sure;
      bekleyen = o.onceTus;
    } else if (o.tur === 'odak') belge.activeElement = kutular[o.kutu];
    else if (o.tur === 'dinle') {
      // Satış ekranı ile adet kutusu ayrı ekranlardadır: biri kurulurken öbürü kapanır; onay penceresi üstte açılır
      if (o.yer !== 'pin') sok(o.yer === 'satis' ? 'adet' : 'satis');
      if (!kurulu[o.yer]) kur(o.yer);
    }
    else if (o.tur === 'birak') sok(o.yer);
    else if (o.tur === 'yenile') {
      if (kurulu[o.yer]) {
        sok(o.yer);
        kur(o.yer);
      }
    } else {
      tus++;
      const hedef = belge.activeElement;
      let sahip = hedef.ad === 'kod' ? 'kod' : ((kurulu.pin ?? kurulu.adet ?? kurulu.satis)?.ad ?? '');
      let gecer = true;
      let durdu = false;
      const e = { isTrusted: true, key: o.key, code: '', timeStamp: o.t, target: hedef, keyCode: 0, repeat: !!o.repeat, preventDefault: () => (gecer = false), stopImmediatePropagation: () => (durdu = true) };
      tusIsleniyor = true;
      for (const d of [...dinleyiciler]) {
        if (durdu) break;
        d(e);
        // Onay açılırken yarıda tuttuğu okutmayı sürdüren satış ekranı da olabilir
        if (durdu) sahip = adlar.get(d)!;
      }
      s.sahip.push(sahip);
      tusIsleniyor = false;
      if (gecer) sayfa.yaz(hedef, o.key);
    }
  }
  ilerle(simdi + 1000);
  for (const yer of Object.keys(kurulu) as Yer[]) sok(yer);
  ilerle(simdi + 1000);
  return s;
}

const KOD = '6001234500029';
/** `kod`un tuşları `t`den başlayarak `aralik` ms arayla */
const tuslar = (kod: Iterable<string>, t: number, aralik = 5): Olay[] => [...kod].map((key, i) => ({ t: t + i * aralik, tur: 'tus', key }));
const sirala = (olaylar: Olay[]) => olaylar.map((o, i) => ({ o, i })).sort((a, b) => a.o.t - b.o.t || a.i - b.i).map((x) => x.o);

describe('başı görülmeyen okutma', () => {
  it('dinleyici kodun hangi hanesinden sonra kurulursa kurulsun kalan aranmaz: bir ses, bir uyarı', () => {
    for (const sonek of ['Enter', 'Tab', '']) {
      const hepsi = sonek ? [...KOD, sonek] : [...KOD];
      for (let kac = 0; kac < hepsi.length; kac++) {
        k.ses = 0;
        const s = oynat(bugun, sirala([{ t: 1000 + kac * 5 - 1, tur: 'dinle', yer: 'satis' }, ...tuslar(hepsi, 1000), ...tuslar([...KOD, 'Enter'], 3000)]));
        const where = `${kac} haneden sonra, son ek ${sonek || 'yok'}`;
        const butun = { yer: 'satis', kod: KOD };
        expect(s.kodlar, where).toEqual(kac ? [butun] : [butun, butun]);
        expect([s.uyarilar, k.ses], where).toEqual(kac ? [[tr['okuyucu.eksik']], 1] : [[], 0]);
        // Dinleyiciden önceki haneler sayfaya olduğu gibi gitti, kalanı hiçbir yere yazılmadı
        expect(s.yazilan.map((y) => y.key), where).toEqual(hepsi.slice(0, kac));
      }
    }
  });

  it('dinleyici takılan sayfada kalanın başını erken bıraktıysa sonu yine aranmaz', () => {
    const [bas, son] = [tuslar(KOD.slice(0, 4), 1000), tuslar([...KOD.slice(4), 'Enter'], 1020)];
    const s = oynat(bugun, [...bas.slice(0, 2), { t: 1008, tur: 'dinle', yer: 'satis' }, ...bas.slice(2), { t: 1016, tur: 'mesgul', sure: 100, onceTus: false }, ...son]);
    expect([s.kodlar, s.uyarilar]).toEqual([[], [tr['okuyucu.eksik']]]);
  });

  it('kapanan onay penceresinden, pencere açılmadan önceki ekrandan ve işlem kodu alanından artan haneler aranmaz', () => {
    const okutma = tuslar([...KOD, 'Enter'], 1000);
    const orta: Record<string, Olay[]> = {
      onay: [{ t: 0, tur: 'dinle', yer: 'satis' }, { t: 1, tur: 'dinle', yer: 'pin' }, { t: 1022, tur: 'birak', yer: 'pin' }],
      alan: [{ t: 0, tur: 'dinle', yer: 'satis' }, { t: 1, tur: 'odak', kutu: 'kod' }, { t: 1022, tur: 'odak', kutu: 'govde' }],
      yenilenen: [{ t: 0, tur: 'dinle', yer: 'satis' }, { t: 1022, tur: 'birak', yer: 'satis' }, { t: 1032, tur: 'dinle', yer: 'satis' }],
    };
    for (const [ad, olaylar] of Object.entries(orta)) {
      const s = oynat(bugun, sirala([...olaylar, ...okutma]));
      expect([s.kodlar, s.uyarilar], ad).toEqual([[], [tr['okuyucu.eksik']]]);
    }
    // PIN istenen pencere okutmanın sonunda açıldı: kalan haneler PIN olarak gitmez
    const pin = oynat(bugun, sirala([...okutma, { t: 1052, tur: 'dinle', yer: 'pin' }]));
    expect([pin.yazilan.map((y) => y.key).join(''), pin.kodlar, pin.red.size]).toEqual([KOD.slice(0, 11), [], 1]);
  });

  it('reddedilen son eksiz okutmanın geç Enter\'ı yutulur, ardından yazılanınki yutulmaz', () => {
    const okutma = [{ t: 1012, tur: 'dinle', yer: 'satis' } as Olay, ...tuslar(KOD, 1000)];
    const gec = oynat(bugun, sirala([...okutma, { t: 1200, tur: 'tus', key: 'Enter' }]));
    expect([gec.yazilan.map((y) => y.key).join(''), gec.uyarilar.length]).toEqual([KOD.slice(0, 3), 1]);
    // Sayfa takıldı: okutmanın sessizliği ölçülemeden sıradaki yazı geldi
    const yazi = oynat(bugun, sirala([...okutma, { t: 1062, tur: 'mesgul', sure: 70, onceTus: true }, { t: 1130, tur: 'tus', key: '2' }, { t: 1240, tur: 'tus', key: 'Enter' }]));
    expect([yazi.yazilan.map((y) => y.key).join(' '), yazi.uyarilar.length]).toEqual(['6 0 0 2 Enter', 1]);
  });

  it('kayıt basılanı tutmaz, yalnız sayısını ve zamanını; ölçüsü algılayıcınınkiyle aynı', () => {
    [simdi, dinleyiciler] = [0, []];
    new Function(kayit)();
    [...'2468', 'Enter'].forEach((key, i) => dinleyiciler[0]({ isTrusted: true, key, timeStamp: i * 10 }));
    expect((globalThis as unknown as { window: object }).window).toHaveProperty('__tusKosusu', { once: { sayi: 4, bas: 0, son: 30 } });
    expect(kayit).toContain(`<= ${KOPMA_MS} ?`);
  });
});

describe('elle yazma ve bütün okutma 0.115.0 ile aynı', () => {
  /** Tohumlu rastgele sayı (mulberry32) */
  const rastgele = (tohum: number) => () => {
    tohum = (tohum + 0x6d2b79f5) | 0;
    let x = Math.imul(tohum ^ (tohum >>> 15), 1 | tohum);
    x = (x + Math.imul(x ^ (x >>> 7), 61 | x)) ^ x;
    return ((x ^ (x >>> 14)) >>> 0) / 4294967296;
  };

  /** Elle yazılan, okutulan ve ikisinin sınırındaki girişler; arada odak, pencere, dinleyici ve takılan sayfa. Her karakter tektir */
  function uret(tohum: number): Olay[] {
    const r = rastgele(tohum);
    const arasi = (a: number, b: number) => Math.floor(a + r() * (b - a + 1));
    const sec = <T,>(x: readonly T[]) => x[arasi(0, x.length - 1)];
    const olaylar: Olay[] = [];
    let t = 100;
    let harf = 0x4e00;
    for (let g = arasi(2, 7); g > 0; g--) {
      const [enAz, enCok] = sec([[2, 15], [2, 15], [30, 55], [55, 220], [80, 160]] as const);
      const bas = t;
      // Yavaş sayfa: her tuşun işlenmesi sürer
      const yavas = r() < 0.15 ? arasi(20, 90) : 0;
      for (let i = arasi(1, 14); i > 0; i--) {
        if (r() < 0.04) olaylar.push({ t, tur: 'tus', key: 'Shift' });
        olaylar.push(r() < 0.02 ? { t, tur: 'tus', key: sec([' ', 'Backspace', 'Dead']) } : { t, tur: 'tus', key: String.fromCharCode(harf++), ...(r() < 0.01 ? { repeat: true } : {}) });
        if (yavas) olaylar.push({ t, tur: 'mesgul', sure: yavas, onceTus: r() < 0.5 });
        t += arasi(enAz, enCok);
      }
      if (r() < 0.75) olaylar.push({ t, tur: 'tus', key: sec(['Enter', 'Enter', 'Tab']) });
      // Girişin içinde ya da hemen ardında olanlar
      for (let i = arasi(0, 3); i > 0; i--) {
        const an = arasi(bas - 20, t + 60) + 0.5;
        const yer = sec(['satis', 'satis', 'adet', 'pin'] as const);
        olaylar.push(
          sec<Olay>([
            { t: an, tur: 'odak', kutu: sec(['a', 'b', 'kod', 'govde']) },
            { t: an, tur: 'odak', kutu: sec(['a', 'b']) },
            { t: an, tur: 'mesgul', sure: arasi(20, 300), onceTus: r() < 0.7 },
            { t: an, tur: 'dinle', yer },
            { t: an, tur: 'dinle', yer },
            { t: an, tur: 'birak', yer },
            { t: an, tur: 'yenile', yer },
          ]),
        );
      }
      t += arasi(5, 500);
    }
    if (r() < 0.6) olaylar.push({ t: 0, tur: 'dinle', yer: sec(['satis', 'satis', 'adet', 'pin']) });
    return sirala(olaylar);
  }

  it('aynı tuş, duraklama, odak ve pencere dizisi: tek fark, başı görülmeyen okutmanın reddi', () => {
    const say = { red: 0, kod: 0, yazilan: 0 };
    for (let tohum = 1; tohum <= 6000; tohum++) {
      const olaylar = uret(tohum);
      const giris = girisler(olaylar);
      const [once, simdiki] = [oynat(oncekiSurum, olaylar), oynat(bugun, olaylar)];
      const where = `tohum ${tohum}`;
      const basilan = olaylar.filter((o) => o.tur === 'tus');
      const harfGirisi = new Map(basilan.map((o, i) => [o.key, giris[i]]));
      expect([once.red.size, once.uyarilar], where).toEqual([0, []]);
      for (const [g, eden] of simdiki.red) {
        // Reddedilen: en az dört tuşluk, okuyucu hızında, tuşları tek dinleyiciye gitmemiş giriş
        const n = giris.flatMap((x, i) => (x === g ? [i] : []));
        const kar = n.filter((i) => basilan[i].key.length === 1);
        expect(new Set([eden, ...n.map((i) => simdiki.sahip[i])]).size, `${where}: başı görülmüş giriş reddedildi`).toBeGreaterThan(1);
        expect(kar.length, where).toBeGreaterThanOrEqual(4);
        expect((basilan[kar[kar.length - 1]].t - basilan[kar[0]].t) / (kar.length - 1), where).toBeLessThanOrEqual(KOPMA_MS);
      }
      for (const { kod } of simdiki.kodlar) {
        // Okunan kod girişin başından başlar; tek istisna, tek dinleyicinin gördüğü girişi takılan sayfanın bölmesi
        const [ilk, son] = [kod[0], kod[kod.length - 1]].map((c) => basilan.findIndex((o) => o.key === c));
        const bas = giris.indexOf(giris[ilk]);
        if (bas !== ilk) expect(new Set(simdiki.sahip.filter((_, i) => i >= bas && i <= son && giris[i] === giris[ilk])).size, `${where}: kesik kod okundu`).toBe(1);
      }
      // Reddedilen girişin tuşları (ve geç son eki sayılabilecek Enter) iki taraftan da düşülür, kalan her şey aynıdır
      const reddedilen = (i: number) => simdiki.red.has(giris[i]) || (/^(Enter|Tab)$/.test(basilan[i].key) && basilan.some((o, j) => j < i && simdiki.red.has(giris[j]) && basilan[i].t - o.t <= GEC_SONEK_MS));
      const ozet = (s: Sonuc) => ({
        yazilan: s.yazilan.filter((y) => (y.key.length === 1 && y.key !== ' ' ? !simdiki.red.has(harfGirisi.get(y.key)!) : !reddedilen(y.tus))),
        kodlar: s.kodlar.filter((o) => ![...o.kod].some((c) => simdiki.red.has(harfGirisi.get(c)!))),
      });
      expect(ozet(simdiki), where).toEqual(ozet(once));
      say.red += simdiki.red.size;
      say.kod += simdiki.kodlar.length;
      say.yazilan += simdiki.yazilan.length;
    }
    // Karşılaştırma boş değil: her türden çok sayıda
    expect(Math.min(say.red, say.kod), JSON.stringify(say)).toBeGreaterThan(500);
    expect(say.yazilan).toBeGreaterThan(20_000);
  });
});
