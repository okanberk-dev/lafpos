import { readFileSync } from 'node:fs';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cevir, type Dil, type DilAnahtari, etkinDiliKur } from '@shared/dil';
import { DISPLAY_CONFIG_KEY } from '../src/lib/bootDark';
import { initDil, useDil } from '../src/lib/dil';
import { sitesizAcilisi, uzaktanAcilisi, uzaktanSabiti } from '../vite.config';

/**
 * Açılış ekranının dili (docs/10-DIL.md §3 "Kişiden önce çizilenler"): index.html'in betiği uygulamanın açılıştaki diliyle
 * aynı kararı uygulamadan önce verir (src/lib/dil.ts `initDil`), İngilizcede `#acilis`'e giren her Türkçe metni çizilmeden
 * önce tablodan çevirir. Sayfanın kendi metni Türkçe kalır; Türkçede betik sayfaya hiç dokunmaz
 */
const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
const betik = (sayfa: string) => {
  const i = sayfa.indexOf('      (function acilisDili() {');
  const j = sayfa.indexOf('      })();\n', i);
  expect(i).toBeGreaterThan(0);
  return sayfa.slice(i, j + '      })();\n'.length);
};

/** Sahte belge: betiğin dokunduğu kadar (metin düğümleri, `#acilis`, gözcü) */
class Dugum {
  nodeType: number;
  childNodes: Dugum[] = [];
  data: string;
  constructor(tur: number, data = '') {
    this.nodeType = tur;
    this.data = data;
  }
  ekle(...c: (Dugum | string)[]) {
    for (const x of c) this.childNodes.push(typeof x === 'string' ? new Dugum(3, x) : x);
    return this;
  }
  get metin(): string {
    return this.nodeType === 3 ? this.data : this.childNodes.map((c) => c.metin).join('|');
  }
}
type Ayar = { depo?: Record<string, string>; yol?: string; depoYok?: boolean; sayfa?: string };
function ac({ depo = {}, yol = '/', depoYok = false, sayfa = html }: Ayar) {
  const kok = { lang: 'tr' };
  let acilis: Dugum | null = null;
  const gozculer: { f: () => void; hedefler: unknown[] }[] = [];
  class Gozcu {
    k: { f: () => void; hedefler: unknown[] };
    constructor(f: () => void) {
      this.k = { f, hedefler: [] };
      gozculer.push(this.k);
    }
    observe(h: unknown) {
      this.k.hedefler.push(h);
    }
    disconnect() {
      this.k.hedefler = [];
    }
  }
  const ls = {
    getItem: (k: string) => {
      if (depoYok) throw new Error('SecurityError');
      return depo[k] ?? null;
    },
  };
  new Function('document', 'location', 'localStorage', 'MutationObserver', betik(sayfa))({ documentElement: kok, getElementById: () => acilis }, { pathname: yol }, ls, Gozcu);
  return {
    kok,
    gozculer,
    /** Tarayıcı `#acilis`'i sayfaya koydu (ya da metni değişti): gözcüler çalışır */
    koy: (d: Dugum | null) => {
      acilis = d;
      for (const g of gozculer) if (g.hedefler.length) g.f();
    },
  };
}
/** Sayfadaki `#acilis`'in metinleri, sırasıyla */
const govde = html.slice(html.indexOf('<div class="acilis-alt">'), html.indexOf('<div id="root">'));
const sayfaMetinleri = [...govde.matchAll(/>([^<>]+)</g)].map((m) => m[1]!.trim()).filter(Boolean);
const j = (v: unknown) => JSON.stringify(v);

const CIFTLER: [string, string, DilAnahtari?][] = [
  ['AsilPOS açılıyor', 'AsilPOS is starting', 'acilis.aciliyor'],
  ['Uygulama yükleniyor', 'Loading the app', 'acilis.yukleniyor'],
  ['Bağlantı yavaş, bekleniyor', 'The connection is slow, waiting', 'acilis.yavas'],
  ['Yeniden dene', 'Try again', 'acilis.yenidenDene'],
  ['AsilPOS açılamadı', 'AsilPOS couldn’t start'],
  ['Program dosyaları yüklenemedi; bağlantıyı kontrol edip yeniden deneyin', 'The program files couldn’t be loaded; check the connection and try again'],
];

afterEach(() => {
  vi.unstubAllGlobals();
  etkinDiliKur('tr');
  useDil.setState({ dil: 'tr' });
});

describe('açılış ekranının metinleri', () => {
  it('sayfada ve betikte yazan her metnin İngilizcesi var; uygulamanın sözlüğüyle aynı', () => {
    const tablo = Object.fromEntries([...betik(html).matchAll(/^\s+'([^']+)': '([^']+)',$/gm)].map((m) => [m[1], m[2]]));
    expect(tablo).toEqual(Object.fromEntries(CIFTLER));
    for (const [t, e, anahtar] of CIFTLER) if (anahtar) expect([cevir('tr', anahtar), cevir('en', anahtar)]).toEqual([t, e]);
    expect(sayfaMetinleri).toHaveLength(4);
    for (const m of sayfaMetinleri) expect(tablo).toHaveProperty([m]);
    // Yavaş ve hatalı açılışın betikten yazılan metinleri
    const script = html.slice(html.indexOf('// Yavaş ve hatalı açılış'), html.indexOf('</script>'));
    const yazilan = [...script.matchAll(/(?:textContent = |satir\('[\w-]+', )'([^']+)'/g)].map((m) => m[1]!);
    expect(yazilan).toHaveLength(3);
    for (const m of yazilan) expect(tablo).toHaveProperty([m]);
  });

  it('Türkçede sayfaya hiç dokunmaz: gözcü kurulmaz, <html lang> değişmez', () => {
    for (const depo of [{}, { 'asilpos.pref.dil': j('tr'), 'asilpos.pref.subeDili': j('en') }, { 'asilpos.pref.dil': '{bozuk' }, { 'asilpos.pref.subeDili': j('de') }] as Record<string, string>[]) {
      const s = ac({ depo });
      expect(s.gozculer).toHaveLength(0);
      expect(s.kok.lang).toBe('tr');
    }
    // Depo açılmıyor (gizli pencere, engelli site verisi): Türkçe, hata atılmaz
    expect(ac({ depoYok: true }).gozculer).toHaveLength(0);
  });

  it('İngilizcede metinler sayfa parça parça gelirken de, sonradan yazılırken de çevrilir; tabloda olmayan aynen kalır', () => {
    const s = ac({ depo: { 'asilpos.pref.subeDili': j('en') } });
    expect(s.kok.lang).toBe('en');
    // Sayfa daha gelmedi
    s.koy(null);
    const durum = new Dugum(1).ekle('Uygulama yükleniyor');
    const ekran = new Dugum(1).ekle('\n        ', new Dugum(1).ekle('AsilPOS'), durum);
    s.koy(ekran);
    expect(ekran.metin).toBe('\n        |AsilPOS|Loading the app');
    const alt = new Dugum(1).ekle(new Dugum(1).ekle('Bağlantı yavaş, bekleniyor'), new Dugum(1), new Dugum(1).ekle('Yeniden dene'), new Dugum(1).ekle('AsilPOS açılıyor'));
    ekran.ekle(alt);
    s.koy(ekran);
    expect(alt.metin).toBe('The connection is slow, waiting||Try again|AsilPOS is starting');
    // Hata kutusu sonradan dolar; uygulamanın yazdığı aşama metni (kendi dilinde) değişmez
    alt.childNodes[1]!.ekle(new Dugum(1).ekle('AsilPOS açılamadı'), new Dugum(1).ekle('Program dosyaları yüklenemedi; bağlantıyı kontrol edip yeniden deneyin'));
    durum.childNodes = [new Dugum(3, 'Signing in')];
    s.koy(ekran);
    expect(alt.childNodes[1]!.metin).toBe('AsilPOS couldn’t start|The program files couldn’t be loaded; check the connection and try again');
    expect(durum.metin).toBe('Signing in');
    // `#acilis` bulununca yalnız o izlenir: uygulamanın kendi ekranı gözcüyü çalıştırmaz
    expect(s.gozculer).toHaveLength(1);
    expect(s.gozculer[0]!.hedefler).toEqual([ekran]);
  });

  it('kasanın ve sitesiz kasanın sayfası aynı betiği taşır; Uzaktan yalnız kendi anahtarına bakar', () => {
    expect(betik(sitesizAcilisi(html))).toBe(betik(html));
    expect(betik(uzaktanAcilisi(html))).toBe(betik(html));
    // Vite sayfadaki %AD%'ı derlemenin sabitiyle değiştirir (`define`'daki import.meta.env.AD): kasada '0', Uzaktan'da '1'
    const derle = (sayfa: string, env: Record<string, string>, kip = 'production') => {
      const [ad, deger] = Object.entries(uzaktanSabiti(env, kip))[0]!;
      const yer = `%${ad.replace('import.meta.env.', '')}%`;
      expect(sayfa.split(yer)).toHaveLength(2);
      return sayfa.replace(yer, JSON.parse(deger) as string);
    };
    const uzaktan = derle(uzaktanAcilisi(html), { VITE_ASILPOS_UZAKTAN: '1' });
    const dili = (depo: Record<string, string>) => ac({ depo, sayfa: uzaktan }).kok.lang;
    expect(dili({ 'asilpos.pref.uzaktanDil': j('en') })).toBe('en');
    // Ortak parolanın oturumunda da cihazın giriş dili; üyenin oturumunda dil hesabından gelir (açılışta Türkçe)
    expect(dili({ 'asilpos.pref.uzaktanDil': j('en'), 'asilpos.token': 'u1.123.imza' })).toBe('en');
    expect(dili({ 'asilpos.pref.uzaktanDil': j('en'), 'asilpos.token': 'u2.123.kisi~imza' })).toBe('tr');
    // Aynı adreste açılan demonun ve kasanın seçimleri Uzaktan'ı çevirmez
    expect(dili({ 'asilpos.pref.dil': j('en'), 'asilpos.pref.girisDili': j('en'), 'asilpos.pref.subeDili': j('en') })).toBe('tr');
    for (const sayfa of [html, derle(html, {})]) expect(ac({ depo: { 'asilpos.pref.uzaktanDil': j('en') }, sayfa }).kok.lang).toBe('tr');
    // Tarayıcı demosu Uzaktan'ın derlemesinde de kasa gibi açılır (remote.ts REMOTE)
    const demo = derle(html, { VITE_ASILPOS_UZAKTAN: '1' }, 'demo');
    expect(ac({ depo: { 'asilpos.pref.uzaktanDil': j('en') }, sayfa: demo, yol: '/demo/' }).kok.lang).toBe('tr');
    expect(ac({ depo: { 'asilpos.pref.dil': j('en') }, sayfa: demo, yol: '/demo/' }).kok.lang).toBe('en');
  });
});

describe('açılış ekranının dil kararı', () => {
  it('uygulamanın açılıştaki diliyle aynı (initDil): giriş ekranının seçimi yalnız oturum yokken, sonra cihaz, sonra şube', () => {
    let n = 0;
    const secenek = [undefined, j('tr'), j('en'), j('fr'), '{bozuk'];
    for (const giris of secenek)
      for (const cihaz of secenek)
        for (const sube of secenek)
          for (const token of [undefined, 'oturum']) {
            const depo: Record<string, string> = {};
            if (giris) depo['asilpos.pref.girisDili'] = giris;
            if (cihaz) depo['asilpos.pref.dil'] = cihaz;
            if (sube) depo['asilpos.pref.subeDili'] = sube;
            if (token) depo['asilpos.token'] = token;
            vi.stubGlobal('localStorage', { getItem: (k: string) => depo[k] ?? null, setItem: () => undefined, removeItem: () => undefined });
            initDil();
            const uygulama: Dil = useDil.getState().dil;
            expect(ac({ depo, yol: '/giris' }).kok.lang, j(depo)).toBe(uygulama);
            n++;
          }
    expect(n).toBe(250);
  });

  it('müşteriye dönük ekranlar şubenin dilinde: cihazda ve girişte seçilen dil onları çevirmez', () => {
    const lang = (yol: string, depo: Record<string, string>) => ac({ yol, depo }).kok.lang;
    const secim = { 'asilpos.pref.dil': j('en'), 'asilpos.pref.girisDili': j('en') };
    for (const yol of ['/musteri-ekrani', '/musteri-ekrani/', '/cagri', '/demo/musteri-ekrani']) expect(lang(yol, secim), yol).toBe('tr');
    for (const yol of ['/musteri-ekrani', '/cagri']) expect(lang(yol, { 'asilpos.pref.subeDili': j('en'), 'asilpos.pref.dil': j('tr') }), yol).toBe('en');
    // Müşteri ekranının sakladığı ayar şubenin dilini taşır; ayar varken dil alanı yoksa şube Türkçedir
    expect(lang('/musteri-ekrani', { [DISPLAY_CONFIG_KEY]: j({ dil: 'en' }) })).toBe('en');
    expect(lang('/musteri-ekrani', { [DISPLAY_CONFIG_KEY]: j({ theme: 'gece' }), 'asilpos.pref.subeDili': j('en') })).toBe('tr');
    expect(lang('/musteri-ekrani', { [DISPLAY_CONFIG_KEY]: '{bozuk', 'asilpos.pref.subeDili': j('en') })).toBe('en');
  });

  it('tarayıcı demosu kendi şubesinin anahtarına ve oturumuna bakar', () => {
    const lang = (depo: Record<string, string>) => ac({ yol: '/demo/giris', depo }).kok.lang;
    expect(lang({ 'asilpos.pref.subeDili': j('en') })).toBe('tr');
    expect(lang({ 'asilpos.pref.demo.subeDili': j('en') })).toBe('en');
    expect(lang({ 'asilpos.pref.girisDili': j('en'), 'asilpos.token': 'kasa' })).toBe('en');
    expect(lang({ 'asilpos.pref.girisDili': j('en'), 'asilpos.demo.token': 'demo' })).toBe('tr');
  });
});
