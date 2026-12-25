import { createElement, type FC, type ReactNode } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router';
import { cevir, type Dil, type DilAnahtari } from '@shared/dil';
import type { SubeProfili } from '@shared/profil';
import type { DenemeStatusDTO, DenemeStokOnizlemeDTO, DenemeStokSatiriDTO, DenemeTemizOnizlemeDTO } from '@shared/types';
import { type Harness, PINS, startApp } from './harness';

/**
 * Stoğu korunan mağazanın "Denemeyi bitir" penceresi iki dilde (src/components/admin/DenemeCard.tsx, StokluBitir.tsx): yeşil
 * ve kırmızı kutu önizlemenin sayılarıyla, yalnız sıfırdan büyükken yazılan satırlar, değişen ürünlerin listesi, ret nedeni
 * varken alansız pencere, kapalı temiz başlangıç satırı. Basma ve silme gerçek tarayıcıda: e2e/deneme-stoklu.mjs
 */
vi.mock('react', async (asil) => {
  const r = await asil<typeof import('react')>();
  const useEffect: typeof r.useEffect = (fn, deps) => {
    const onceki = r.useRef<readonly unknown[] | null>(null);
    if (onceki.current && deps && deps.every((x, i) => Object.is(x, onceki.current![i]))) return;
    onceki.current = deps ?? [];
    try {
      fn();
    } catch {
      // Tarayıcı isteyen etki burada çalışmaz
    }
  };
  return { ...r, useEffect, useLayoutEffect: useEffect };
});
vi.mock('react-dom', async (asil) => ({ ...(await asil<typeof import('react-dom')>()), createPortal: (x: ReactNode) => x }));

const KE: SubeProfili = {
  v: 1, ulke: 'KE', isTuru: 'perakende', sektor: 'ev_yasam', paraBirimi: 'KES', yerel: 'en-KE', kesir: 0, dil: 'en',
  vergi: { varsayilan: 'B', kodlar: [{ kod: 'B', oran: 16 }] }, ozellikler: ['barkod', 'mobilpara', 'stok', 'iade'],
};
const yukle = async (yol: string) => (await import(/* @vite-ignore */ yol)) as Record<string, FC<Record<string, unknown>>>;

let h: Harness;
let boot: Record<string, unknown>;
let durum: DenemeStatusDTO;
let kart: Record<string, FC<Record<string, unknown>>>;
let parca: Record<string, FC<Record<string, unknown>>>;
beforeAll(async () => {
  h = await startApp();
  const { profilHaber } = await import('../server/sync/panel-profil');
  expect(profilHaber(KE)).toBe('uygulandi');
  for (const [kim, pin] of Object.entries(PINS)) await h.login(kim, pin);
  boot = await h.acilis<Record<string, unknown>>('patron');
  durum = await h.ok<DenemeStatusDTO>('patron', 'GET', '/admin/deneme');
  kart = await yukle('../src/components/admin/DenemeCard');
  parca = await yukle('../src/components/admin/StokluBitir');
  vi.stubGlobal('document', { body: {}, documentElement: { lang: '' }, addEventListener: () => {}, removeEventListener: () => {} });
}, 60_000);
afterAll(() => {
  vi.unstubAllGlobals();
  h.cleanup();
});

const satir = (i: number, ek: Partial<DenemeStokSatiriDTO> = {}): DenemeStokSatiriDTO => ({ productId: `u${i}`, name: `Ürün ${i}`, barcode: `60012345${i}`, sku: null, depo: null, once: i, sonra: i + 2, neden: 'satis', belirsiz: false, rafaBak: false, ...ek });
const SADE: DenemeStokOnizlemeDTO = {
  parmak: 'p1',
  kalan: { sayim: 3, malKabul: 4, cikis: 1, transfer: 2, urun: 1200, adet: 15300, musteri: 7 },
  silinen: { satis: 21, odeme: 22, iade: 2, gun: 5, kasaHareketi: 6 },
  degisen: 0,
  liste: [],
  listeGorulmeli: false,
  panelDisi: [],
  ek: { musteri: 0, denetim: 0, fis: 0, platform: 0, rezervasyon: 0 },
};
const TEMIZ: DenemeTemizOnizlemeDTO = { parmak: 't1', stok: SADE.kalan, silinen: SADE.silinen, hareket: 4321, rezervasyon: 0 };

const metin = (html: string) =>
  [...html.matchAll(/(?:aria-label|placeholder|title)="([^"]+)"|>([^<]+)</g)].map((m) => (m[1] ?? m[2])!.replaceAll('&#x27;', "'").replaceAll('&quot;', '"').replaceAll('&amp;', '&'));

async function ciz(dil: Dil, C: FC<Record<string, unknown>>, props: Record<string, unknown>, d: Partial<DenemeStatusDTO> = {}, onizleme?: DenemeStokOnizlemeDTO, acilis: Record<string, unknown> = { gerekli: false }) {
  const { useDil } = await import('../src/lib/dil');
  const { etkinDiliKur } = await import('@shared/dil');
  const { magazaSozunuKur } = await import('../src/lib/sunucu-metni');
  useDil.setState({ dil });
  etkinDiliKur(dil);
  magazaSozunuKur(true);
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  qc.setQueryData(['bootstrap'], boot);
  qc.setQueryData(['admin', 'acilis'], acilis);
  qc.setQueryData(['admin', 'deneme'], { ...durum, ...d });
  if (onizleme) qc.setQueryData(['admin', 'deneme', 'bitir-stoklu', false], onizleme);
  const html = renderToStaticMarkup(createElement(QueryClientProvider, { client: qc }, createElement(MemoryRouter, { initialEntries: ['/yonetim/ayarlar'] }, createElement(C, props))));
  return { html, yazilar: metin(html) };
}
const pencere = (dil: Dil, d: Partial<DenemeStatusDTO>, o?: DenemeStokOnizlemeDTO) => ciz(dil, kart.DenemeFinishLauncher!, { onClose: () => {} }, d, o);

const S = {
  tr: {
    kalir: 'Stok ve sayımlar KALIR',
    kalan: '3 sayım, 4 mal kabul, 1 stok çıkışı, 2 depo transferi · 1.200 üründe 15.300 adet',
    oteki: 'Ürünler, fiyatlar, müşteriler (7), personel ve ayarlar da kalır',
    silinir: 'Yalnız deneme satışları SİLİNİR',
    silinen: '21 satış, 22 ödeme, 2 iade, 5 iş günü ve Z raporu, 6 kasa hareketi',
    musteri: 'Müşterilerin denemedeki borcu, damgası ve ziyareti sıfırlanır; kayıtları kalır',
    degisen: 'Silinen satışlar yüzünden 2 ürünün eldeki adedi değişecek.',
    gordum: 'Listeyi gördüm',
    temiz: 'Stoku da sil (temiz başlangıç)',
    sozlu: 'Onaylamak için STOKU SİL yazın',
  },
  en: {
    kalir: 'Stock and counts STAY',
    kalan: '3 counts, 4 goods receipts, 1 stock exits, 2 transfers · 15,300 pieces in 1,200 products',
    oteki: 'Products, prices, customers (7), staff and settings also stay',
    silinir: 'Only trial sales are DELETED',
    silinen: '21 sales, 22 payments, 2 returns, 5 business days and Z reports, 6 cash movements',
    musteri: 'Customers’ trial debts, stamps and visits are reset; their records stay',
    degisen: 'The on-hand quantity of 2 products will change because the sales are removed.',
    gordum: 'I have seen the list',
    temiz: 'Also delete stock (clean start)',
    sozlu: 'Type DELETE STOCK to confirm',
  },
} as const;

describe.each(['tr', 'en'] as const)('%s', (dil) => {
  const s = S[dil];
  const y = (k: DilAnahtari, d?: Record<string, string>) => cevir(dil, k, d);

  it('durum stoğu koruyan yolu bildirir', () => {
    expect(durum).toMatchObject({ stokKorunur: true, stokSilinebilir: true, dayOpen: false });
  });

  it('yeşil ve kırmızı kutu; sıfır olan satırlar yazılmaz; temiz başlangıç kapalı satır, sözü ve kırmızı stok kutusu görünmez', async () => {
    const { html, yazilar } = await pencere(dil, {}, SADE);
    expect(yazilar).toEqual(expect.arrayContaining([s.kalir, s.kalan, s.oteki, s.silinir, s.silinen, s.temiz, y('deneme.ayrica.yedek'), y('deneme.pin.onay')]));
    // Yeşil kutu kırmızıdan önce, temiz başlangıç en altta
    const sira = [s.kalir, s.silinir, y('deneme.pin.onay'), s.temiz].map((x) => yazilar.indexOf(x));
    expect(sira).toEqual([...sira].sort((a, b) => a - b));
    for (const x of [s.musteri, s.gordum, s.sozlu, y('deneme.temiz.stokSilinir'), y('deneme.temiz.bitir'), y('deneme.stoklu.listeGor'), y('hata.stok_korunuyor'), y('deneme.silinecekKayitlar')]) expect(yazilar, x).not.toContain(x);
    expect(html).toMatch(/aria-expanded="false"[^>]*>[^<]*(Stoku da sil|Also delete stock)/);
  });

  it('nötr satırlar, liste, karar verilemeyen ürün başta ve "gördüm" işareti', async () => {
    const o: DenemeStokOnizlemeDTO = {
      ...SADE,
      degisen: 2,
      liste: [satir(1, { belirsiz: true, rafaBak: true, depo: { id: 4, name: 'Arka depo' } }), satir(2)],
      listeGorulmeli: true,
      panelDisi: ['Ürün 9'],
      ek: { musteri: 3, denetim: 41, fis: 5, platform: 2, rezervasyon: 6 },
    };
    const { yazilar } = await pencere(dil, {}, o);
    const n = (k: DilAnahtari, sayi: string) => y(k, { sayi });
    expect(yazilar).toEqual(expect.arrayContaining([s.musteri, s.degisen, s.gordum, n('deneme.stoklu.denetim', '41'), n('deneme.stoklu.fis', '5'), n('deneme.stoklu.platform', '2'), n('deneme.stoklu.rezervasyon', '6'), y('denemeGunu.stok.panelDisi', { liste: 'Ürün 9' }), y('stok.csvIndir'), y('deneme.stok.belirsiz'), y('deneme.stok.neden.satis'), '1 → 3', '60012345' + '1 · Arka depo']));
    expect(yazilar.indexOf('Ürün 1')).toBeLessThan(yazilar.indexOf('Ürün 2'));
  });

  it('uzun listede ilk 100 satır; karar verilemeyenlerin hepsi', async () => {
    const liste = Array.from({ length: 250 }, (_, i) => satir(i + 1, { belirsiz: i < 130 }));
    const say = (x: string[]) => x.filter((m) => /^Ürün \d+$/.test(m)).length;
    const cok = await pencere(dil, {}, { ...SADE, degisen: 250, liste, listeGorulmeli: true });
    expect(say(cok.yazilar)).toBe(130);
    expect(cok.yazilar).toContain(y('deneme.stoklu.dahasi', { n: '120' }));
    const az = await pencere(dil, {}, { ...SADE, degisen: 250, liste: liste.map((x) => ({ ...x, belirsiz: false })) });
    // Karar verilemeyen yoksa liste kapalı gelir, düğmesi vardır
    expect(say(az.yazilar)).toBe(0);
    expect(az.yazilar).toContain(y('deneme.stoklu.listeGor'));
  });

  it.each(['stok_kapali', 'panel_eski', 'sayim_ayrintisi'] as const)('%s: kendi nedeni, yeniden dene; kutu, PIN ve bitirme düğmesi yok; temiz başlangıç satırı var; gün açıkken de', async (kod) => {
    const { ApiError } = await import('../src/lib/api');
    const d = { dayOpen: true, stokEngel: kod };
    // Sayılar gelmeden: alan yok, stoğu silen satır kapalı durur
    const { html, yazilar } = await pencere(dil, d);
    expect(yazilar).toContain(s.temiz);
    for (const x of [s.kalir, s.silinir, y('deneme.pin.onay'), y('ayarlar.deneme.gunAcik')]) expect(yazilar).not.toContain(x);
    expect(html).not.toContain('<input');
    // Yanıt ret: eski sayı bellekte olsa da çizilmez
    const b = { temiz: false, purgeReal: false, onizleme: { isError: true, isFetching: false, error: new ApiError(409, cevir('tr', `hata.${kod}`), kod, {}), data: SADE } };
    const ret = await ciz(dil, parca.StokluKutular!, { b, status: durum, ayrica: null });
    expect(ret.yazilar).toEqual([y('deneme.stoklu.simdiOlmaz'), y(`hata.${kod}`), y('ui.yenidenDene')]);
    const k = await ciz(dil, kart.DenemeCard!, {}, d);
    expect(k.yazilar).toEqual(expect.arrayContaining([y('deneme.stoklu.simdiOlmaz'), y(`hata.${kod}`)]));
    expect(k.yazilar).not.toContain(y('ayarlar.deneme.gunAcik'));
  });

  it('önce giriş ya da şube istenen yeni kasada neden o adımın üstünde yazar; engel yokken yazmaz', async () => {
    const acilis = { gerekli: true, adim: 'giris', eposta: null, adres: 'https://ornek.com', adresGizli: false };
    const ac = (d: Partial<DenemeStatusDTO>) => ciz(dil, kart.DenemeFinishLauncher!, { onClose: () => {} }, d, undefined, acilis);
    const engelli = (await ac({ stokEngel: 'panel_eski' })).yazilar;
    expect(engelli).toEqual(expect.arrayContaining([y('kasaAcilis.giris.baslik'), y('deneme.stoklu.simdiOlmaz'), y('hata.panel_eski')]));
    expect(engelli.indexOf(y('deneme.stoklu.simdiOlmaz'))).toBeLessThan(engelli.indexOf(y('kasaAcilis.eposta')));
    const acik = (await ac({})).yazilar;
    expect(acik).toContain(y('kasaAcilis.giris.baslik'));
    expect(acik).not.toContain(y('deneme.stoklu.simdiOlmaz'));
  });

  it('gerçek gün varken temiz başlangıç satırı yok; geçişin günleri ve kutular var', async () => {
    const { stokSilinebilir: _, ...gecis } = { ...durum, finalizeOnly: true, deneme: false, realDays: 2 };
    const { yazilar } = await pencere(dil, { ...gecis, stokSilinebilir: undefined }, { ...SADE, ek: { ...SADE.ek, musteri: 1 } });
    expect(yazilar).toEqual(expect.arrayContaining([y('deneme.stoklu.musteriGecis'), y('deneme.silinecekGunler'), s.kalir, s.silinir, y('deneme.gercekGunler', { sayi: '2' })]));
    for (const x of [s.temiz, s.musteri, y('deneme.ayrica.gercek')]) expect(yazilar).not.toContain(x);
  });

  it('kart: yalnız satışların silineceğini söyler; gün açıkken önce gün sonu ister', async () => {
    const k = await ciz(dil, kart.DenemeCard!, {}, { dayOpen: true });
    expect(k.yazilar.join('')).toContain(dil === 'en' ? 'only trial sales are deleted, your stock, counts, customers and setup' : 'yalnız deneme satışları silinir, stok, sayımlar, müşteriler ve kurulumunuz');
    expect(k.yazilar).toContain(y('ayarlar.deneme.gunAcik'));
    expect(k.yazilar).not.toContain(y('hata.stok_korunuyor'));
  });

  it('temiz başlangıç açıkken iki kutu da kırmızı, silinecek stok sayılarıyla; söz istenir', async () => {
    const b = { temiz: true, purgeReal: false, setTemiz: () => {}, onizleme: { data: SADE }, temizlik: { data: { ...TEMIZ, rezervasyon: 6 } }, gordum: false, setGordum: () => {}, soz: '', setSoz: () => {}, hazir: true, eksik: 'soz', istek: () => ({}) };
    const ust = await ciz(dil, parca.StokluKutular!, { b, status: durum, ayrica: null });
    expect(ust.yazilar).toEqual(expect.arrayContaining([y('deneme.temiz.stokSilinir'), s.kalan, y('deneme.temiz.oteki', { hareket: dil === 'en' ? '4,321' : '4.321', musteri: '7' }), y('deneme.temiz.rezervasyon', { sayi: '6' }), y('deneme.temiz.satisSilinir'), s.silinen, y('deneme.ayrica.stok')]));
    for (const x of [s.kalir, s.oteki, s.silinir]) expect(ust.yazilar).not.toContain(x);
    expect(ust.html).not.toContain('--admin-success-soft');
    const alt = await ciz(dil, parca.TemizSatiri!, { b, tried: true, disabled: false });
    expect(alt.yazilar).toEqual(expect.arrayContaining([s.temiz, s.sozlu, y('hata.soz_yanlis')]));
    expect(alt.html).toContain('aria-expanded="true"');
  });
});
