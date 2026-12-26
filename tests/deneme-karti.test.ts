import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createElement, type FC, type ReactElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { cevir, type Dil, etkinDiliKur } from '@shared/dil';
import { DENEME_OZETI, DENEME_SAYI_OMRU_MS, type DenemeOnizlemesi, type DenemeSayilari, type KontrolGecmisi, type KontrolPaneli } from '@shared/kontrol';
import { useDil } from '../src/lib/dil';
import { fmtTime } from '@shared/time';
import { tarihSaat } from '../src/lib/rapor-bicim';
import { ApiError } from '../src/lib/api';
import { denemeGeriAlinamadi, denemeyiBitirdi, gecmeyenNedeni, gecmisMetni, sonucDuyurusu } from '../src/pages/kontrol/yardimci';

/**
 * AsilPOS Uzaktan › Kasa'daki "Denemeyi bitir" kartı iki dilde: kapalı düğmenin nedeni, kasanın eski ve yeni reddi, ürün
 * sayısı. Yazma ve basma gerçek tarayıcıda: e2e/uzaktan.mjs `denemeKarti`
 */
const yukle = async (yol: string) => (await import(/* @vite-ignore */ yol)) as Record<string, FC<Record<string, unknown>>>;
let DenemeKarti: FC<Record<string, unknown>>;
let DenemeBitti: FC<Record<string, unknown>>;
beforeAll(async () => {
  const m = await yukle('../src/pages/kontrol/DenemeKarti');
  DenemeKarti = m.DenemeKarti!;
  DenemeBitti = m.DenemeBitti!;
}, 60_000);

const SIMDI = Date.parse('2026-12-25T12:00:00Z');
const SAYILAR: DenemeSayilari = {
  iz: 'a'.repeat(32),
  kalan: { sayim: 2, malKabul: 1, cikis: 0, transfer: 0, urun: 3, adet: 150, musteri: 0 },
  silinen: { satis: 3, odeme: 3, iade: 0, gun: 1, kasaHareketi: 0 },
  ek: { musteri: 0, denetim: 0, fis: 0, platform: 0, rezervasyon: 0 },
  degisen: 0,
  // Tek ürün, iki yerde
  liste: [null, 'Arka depo'].map((depo) => ({ ad: 'Örnek ürün', depo, once: 4, sonra: 4, rafaBak: true, belirsiz: true })),
  toplam: 2,
  urun: 1,
  gorulmeli: true,
  panelDisi: 0,
  kapanan: [],
};
const ENGEL = { kod: 'patron_ornek_pin', metin: cevir('tr', 'hata.patron_ornek_pin'), anahtar: 'hata.patron_ornek_pin' };

/** Kart şubenin sözünü önbellekteki açılış verisinden okur (`useUzaktanT`); burada profil yok */
const ciz = (x: ReactElement) => renderToStaticMarkup(createElement(QueryClientProvider, { client: new QueryClient() }, x));

function kart(dil: Dil, deneme: Omit<DenemeOnizlemesi, 'sube'>, gecmis: Partial<KontrolGecmisi>[] = [], ek: { bekleyen?: KontrolGecmisi[]; sonGorulme?: number } = {}) {
  useDil.setState({ dil });
  etkinDiliKur(dil);
  const panel = { bekleyen: ek.bekleyen, kasa: { sonGorulme: ek.sonGorulme ?? SIMDI }, gecmis: gecmis.map((x, i) => ({ id: `k${i}`, tur: 'deneme.bitir', ozet: '', kim: '', at: SIMDI, durum: 'reddedildi', mesaj: null, bitti: null, ...x })) } as unknown as KontrolPaneli;
  const html = ciz(createElement(DenemeKarti, { panel, deneme: { sube: 'Örnek Mağaza', ...deneme }, nedenler: { getir: null, bitir: null }, genel: null, simdi: SIMDI, gonder: async () => {}, geriAl: async () => [] }));
  return html.replaceAll('&#x27;', "'").replaceAll('&quot;', '"').replaceAll('&amp;', '&');
}
afterEach(() => {
  useDil.setState({ dil: 'tr' });
  etkinDiliKur('tr');
});

describe.each(['tr', 'en'] as const)('%s', (dil) => {
  const y = (k: Parameters<typeof cevir>[1], d?: Record<string, string | number>) => cevir(dil, k, d);

  it('kapalı düğmenin yanında neden yazar: önce liste, sonra şubenin adı', () => {
    const listeli = kart(dil, { at: SIMDI, sayilar: SAYILAR });
    expect(listeli).toContain(y('denemeUzak.onceListe'));
    expect(listeli).not.toContain(y('denemeUzak.onceAd'));
    const listesiz = kart(dil, { at: SIMDI, sayilar: { ...SAYILAR, gorulmeli: false } });
    expect(listesiz).toContain(y('denemeUzak.onceAd'));
    expect(listesiz).not.toContain(y('denemeUzak.adTutmuyor'));
  });

  it('rafta bakılacak ürün, satır değil ürün sayısıyla', () => {
    const html = kart(dil, { at: SIMDI, sayilar: SAYILAR });
    expect(html).toContain(y('deneme.stoklu.bakilacak', { n: 1 }));
    expect(html).not.toContain(y('deneme.stoklu.bakilacak', { n: 2 }));
  });

  it('kasanın engeli anıyla yazar; aynı ret ikinci kez yazılmaz', () => {
    const at = SIMDI - 5 * 60_000;
    const html = kart(dil, { at, engel: ENGEL }, [{ mesaj: ENGEL.metin, bitti: at + 2000 }]);
    expect(html).toContain(y('deneme.stoklu.simdiOlmaz'));
    expect(html).toContain(y('denemeUzak.engelAni', { an: tarihSaat(at, dil) }));
    expect(html).not.toContain(y('denemeUzak.sonRet'));
  });

  it('daha yeni ret, eski engelin arkasında kalmaz', () => {
    const html = kart(dil, { at: SIMDI - 5 * 60_000, engel: ENGEL }, [{ mesaj: cevir('tr', 'sunucu.deneme.uzaktanKapali'), bitti: SIMDI }, { mesaj: ENGEL.metin }]);
    expect(html).toContain(y('denemeUzak.sonRet'));
    expect(html).toContain(y('sunucu.deneme.uzaktanKapali'));
    expect(html).toContain(tarihSaat(SIMDI, dil));
  });

  it('30 dakikadan eski engel şimdiki durum gibi yazılmaz; son istek geçmişteki ret olarak kalır', () => {
    const at = SIMDI - DENEME_SAYI_OMRU_MS - 1;
    const html = kart(dil, { at, engel: ENGEL }, [{ mesaj: ENGEL.metin, bitti: at }]);
    expect(html).not.toContain(y('deneme.stoklu.simdiOlmaz'));
    expect(html).toContain(y('denemeUzak.sonRet'));
    expect(html).toContain(tarihSaat(at, dil));
  });

  it('silinen satışların yeri bulut yedeği olsa da doğru', () => {
    expect(kart(dil, { at: SIMDI, sayilar: SAYILAR })).toContain(y('denemeUzak.geriYok'));
    expect(y('denemeUzak.geriYok')).not.toMatch(/kasadaki|on the till/);
  });

  it('panelde açık sayımların etkilenmediğini söyler', () => {
    expect(kart(dil, { at: SIMDI, sayilar: SAYILAR })).toContain(y('denemeUzak.acikSayim'));
  });

  describe('bitirme isteği beklerken', () => {
    const DK = 60_000;
    const istek = (once: number, ozet: string = DENEME_OZETI.bitir, teslim?: true) => ({ id: 'k1', tur: 'deneme.bitir', ozet, kim: '', at: SIMDI - once * DK, durum: 'bekliyor', mesaj: null, bitti: null, ...(teslim ? { teslim } : {}) }) as KontrolGecmisi;
    const son = (once: number) => ({ dk: 30, son: fmtTime(SIMDI + (30 - once) * DK) });
    const dugme = (html: string, ad: string) => html.match(new RegExp(`<button[^>]*>(?:(?!</button>).)*${ad}</button>`))?.[0] ?? html.match(new RegExp(`<button[^>]*>(?:(?!</button>).)*${ad}(?:(?!</button>).)*</button>`))?.[0];

    it('formun yerinde isteğin süresi ve Geri al durur; gönderilmemiş gibi görünmez', () => {
      const html = kart(dil, { at: SIMDI, sayilar: SAYILAR }, [{ mesaj: ENGEL.metin }], { bekleyen: [istek(5)] });
      expect(html).toContain(y('denemeUzak.bekliyor'));
      expect(html).toContain(y('denemeUzak.bekliyorMetin', son(5)));
      expect(html).not.toMatch(/24 saat|24 hours/);
      expect(html).not.toContain('<input');
      expect(dugme(html, y('denemeUzak.bitir'))).toMatch(/ disabled=""/);
      expect(dugme(html, y('kontrol.geriAl'))).not.toMatch(/ disabled=""/);
      // Önceki isteğin reddi bekleyenin yanında durmaz
      expect(html).not.toContain(y('denemeUzak.sonRet'));
    });

    it('kasanın bağlantısı koptuysa isteğin hâlâ yolda olduğunu, süre dolduysa uygulanmayacağını söyler', () => {
      const kopuk = kart(dil, { at: SIMDI, sayilar: SAYILAR }, [], { bekleyen: [istek(12)], sonGorulme: SIMDI - 11 * DK });
      expect(kopuk).toContain(y('denemeUzak.bekliyorKopuk', son(12)));
      const gecti = kart(dil, { at: SIMDI, sayilar: SAYILAR }, [], { bekleyen: [istek(31)], sonGorulme: SIMDI - 31 * DK });
      expect(gecti).toContain(y('denemeUzak.bekliyorGecti', son(31)));
      expect(gecti).not.toContain(y('denemeUzak.bekliyorKopuk', son(31)));
      for (const html of [kopuk, gecti]) expect(dugme(html, y('kontrol.geriAl'))).not.toMatch(/ disabled=""/);
    });

    it('kasa isteği aldıysa "silinmez" ve "uygulamaz" demez, Geri al sunmaz; bağlantısı koptuysa denemenin bitmiş olabileceğini söyler', () => {
      const ciz = (once: number, gorulme: number) => kart(dil, { at: SIMDI, sayilar: SAYILAR }, [], { bekleyen: [istek(once, DENEME_OZETI.bitir, true)], sonGorulme: SIMDI - gorulme * DK });
      const [bagli, kopuk, gecti, bagliGecti] = [ciz(2, 0), ciz(12, 11), ciz(31, 30), ciz(31, 0)];
      expect(bagli).toContain(y('denemeUzak.bekliyorAldi'));
      for (const html of [kopuk, gecti, bagliGecti]) expect(html).toContain(y('denemeUzak.bekliyorAldiKopuk', { gecmis: 'Geçmiş' }));
      for (const [html, once] of [[bagli, 2], [kopuk, 12], [gecti, 31], [bagliGecti, 31]] as const) {
        for (const k of ['denemeUzak.bekliyorMetin', 'denemeUzak.bekliyorKopuk', 'denemeUzak.bekliyorGecti'] as const) expect(html).not.toContain(y(k, son(once)));
        expect(html).not.toContain(y('kontrol.geriAl'));
        expect(dugme(html, y('denemeUzak.bitir'))).toMatch(/ disabled=""/);
      }
    });

    it('bekleyen sayı isteği bitirme gibi görünmez, geri alınabilir', () => {
      const html = kart(dil, { at: SIMDI, sayilar: SAYILAR }, [], { bekleyen: [istek(1, DENEME_OZETI.onizle)] });
      expect(html).not.toContain(y('denemeUzak.bekliyor'));
    });

    it('geri alınamayan istek: kasanın aldığı ile kuyrukta olmayan ayrı söylenir', () => {
      expect(gecmeyenNedeni(new ApiError(409, 'x', 'delivered', {}))).toBe('alindi');
      expect(gecmeyenNedeni(new ApiError(404, 'x', 'not_found', {}))).toBe('yok');
      expect(gecmeyenNedeni(new ApiError(403, 'x', 'not_allowed', {}))).toBeNull();
      expect(gecmeyenNedeni(new Error('x'))).toBeNull();
      expect(denemeGeriAlinamadi('alindi')).toBe('denemeUzak.geriAlinamadi');
      expect(denemeGeriAlinamadi('yok')).toBe('hata.not_found.islem');
    });
  });

  it('bitince kasanın sonucu ekranın dilinde yazar', () => {
    useDil.setState({ dil });
    etkinDiliKur(dil);
    const deger = { satis: 1, gun: 1, sayim: 2 };
    const mesaj = cevir('tr', 'sunucu.deneme.bitti', { ...deger, yedek: cevir('tr', 'sunucu.deneme.yedekBulutta') });
    const html = ciz(createElement(DenemeBitti, { sonuc: { id: 'k1', tur: 'deneme.bitir', ozet: DENEME_OZETI.bitir, kim: '', at: SIMDI, durum: 'uygulandi', mesaj, bitti: SIMDI } }));
    expect(html).toContain(y('denemeUzak.bitti'));
    expect(html).toContain(y('sunucu.deneme.bitti', { ...deger, yedek: y('sunucu.deneme.yedekBulutta') }));
  });
});

/** Kasanın ve bulutun bu komut için yazabildiği bütün cümleler: ad, sonuç, ret, kesinti, iptal */
const CUMLELER = [
  DENEME_OZETI.onizle,
  DENEME_OZETI.bitir,
  'Sayılar geldi: 1 satış ve 1 gün silinecek, 2 sayım kalacak; henüz hiçbir şey silinmedi',
  'Deneme bitti, gerçek kullanım başladı: 1 satış ve 1 gün silindi, 2 sayım kaldı. Yedek kasada, bulut kopyasının gittiği doğrulanamadı. Rafta bir kez kontrol edilecek ürün: 3',
  'Kasa denemeyi bitirmeden yeniden başladı: bu istek hiçbir şey silmedi. Sayıları yeniden getirin',
  'Kasa sayıları çıkarmadan yeniden başladı: hiçbir şey silinmedi. Sayıları yeniden getirin',
  'Denemeyi bitirme isteği eskidi: 30 dakika içinde kasaya ulaşmadı',
  'Sayı isteği eskidi: 30 dakika içinde kasaya ulaşmadı. Sayıları yeniden getirin',
  'Bu işlem daha önce işlendi ya da çok eski',
  'İşlemin zamanı ileride: kasanın saati yanlış olabilir',
  'Kasada uzaktan yönetim kapalı',
  'Yalnız görme yetkisi olan üye değişiklik yapamaz',
  'Denemeyi uzaktan yalnız sahip bitirir',
  'Kasada beklenmeyen bir hata oluştu',
  'İşlem uygulanamadı (500)',
  'İmza tutmadı: işlem başka bir şubenin kasası için gönderilmiş; bu kasada uygulanmadı',
  'İmza tutmadı: işlem bu kasa için AsilPOS Uzaktan’dan gelmiyor ya da kasanın anahtarı farklı',
  'İptal eden: sahip@ornek.com',
  'Sahip iptal etti',
  ...(['hata.day_open.deneme', 'hata.stok_yok', 'hata.panel_eski', 'hata.sayim_ayrintisi', 'hata.sayilar_degisti', 'hata.liste_gorulmedi', 'hata.sayilar_eski', 'hata.sube_adi_tutmadi', 'hata.patron_ornek_pin', 'hata.ilk_personel_bekliyor', 'hata.yarim_gecis', 'hata.silme_geri_alindi', 'hata.yedek.alinamadi', 'hata.deneme.zatenBasladi', 'hata.deneme.patronBitirir'] as const).map((k) => cevir('tr', k)),
];

describe('komutun bütün cümleleri okuyanın dilinde', () => {
  const enT = (k: Parameters<typeof cevir>[1], d?: Record<string, string | number>) => cevir('en', k, d);
  const g = (durum: string, mesaj: string | null, ozet: string = DENEME_OZETI.bitir) => ({ tur: 'deneme.bitir', durum, ozet, mesaj }) as Parameters<typeof sonucDuyurusu>[0];

  it('Geçmiş ve bildirim İngilizcede Türkçe söz taşımaz, Türkçede metin olduğu gibi', () => {
    for (const m of CUMLELER) {
      expect(gecmisMetni(m, 'tr')).toBe(m);
      const en = gecmisMetni(m, 'en');
      expect(en, m).not.toBe(m);
      expect(en.replace('AsilPOS Uzaktan', ''), m).not.toMatch(/[çğıöşüÇĞİÖŞÜ]|Yedek|Rafta|Hesap/);
      for (const durum of ['reddedildi', 'uygulandi']) expect(sonucDuyurusu(g(durum, m), enT, undefined, 'en')!.bildirim.replace('AsilPOS Uzaktan', ''), m).not.toMatch(/[çğıöşüÇĞİÖŞÜ]/);
    }
    // Öteki işlemlerin metni de (K2-01)
    expect(gecmisMetni('Kasada uzaktan yönetim kapalı', 'en')).toBe('Remote management is off on the till');
  });

  it('uygulanan bitirmenin bildirimi isteğin adını değil sonucu söyler ve daha uzun kalır', () => {
    const mesaj = CUMLELER[3]!;
    expect(sonucDuyurusu(g('uygulandi', mesaj))).toMatchObject({ ton: 'ok', bildirim: mesaj, duyuru: mesaj });
    expect(sonucDuyurusu(g('uygulandi', mesaj))!.sure).toBeGreaterThan(4000);
    expect(denemeyiBitirdi(g('uygulandi', mesaj))).toBe(true);
    expect(denemeyiBitirdi(g('uygulandi', CUMLELER[2]!, DENEME_OZETI.onizle))).toBe(false);
    expect(denemeyiBitirdi(g('reddedildi', mesaj))).toBe(false);
  });

  it('sayı 1 iken tekil', () => {
    const bir = Object.fromEntries(['sayim', 'malKabul', 'cikis', 'transfer', 'urun', 'adet', 'adisyon', 'odeme', 'iade', 'gun', 'hareket', 'n'].map((x) => [x, '1']));
    expect(cevir('en', 'deneme.stoklu.kalan', bir)).toBe('1 count, 1 goods receipt, 1 stock exit, 1 transfer · 1 piece in 1 product');
    expect(cevir('en', 'deneme.stoklu.silinen', bir)).toBe('1 sale, 1 payment, 1 return, 1 business day and Z report, 1 cash movement');
    expect(cevir('en', 'deneme.stoklu.degisecek', bir)).toContain('1 product will');
    expect(cevir('en', 'deneme.stoklu.bakilacak', bir)).toBe('Check 1 product on the shelf once.');
  });
});
