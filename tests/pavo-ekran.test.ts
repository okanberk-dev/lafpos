import { readFileSync } from 'node:fs';
import { createElement, type FC, type ReactNode } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, Route, Routes } from 'react-router';
import { cevir, type Dil, en, etkinDiliKur, tr } from '@shared/dil';
import type { OrderDTO, PavoCihazAramasi } from '@shared/types';
import { type Harness, PINS, startApp } from './harness';

/**
 * Cihazın adresi değişince ekranların sözü (docs/04-YAZARKASA.md §8.1): satış cihaza gitmeden ödeme penceresi "ödemeyi cihazdan
 * alın" demez; o adresteki cihazın sertifikası başkaysa Pavo kartı yeniden eşleştirmeyi gösterir. Sunucu tarafı:
 * tests/pavo-takip.test.ts; dar ekranda: e2e /yonetim/yazarkasa#pavo-arama ve #pavo-sertifika
 */
vi.mock('react-dom', async (asil) => ({ ...(await asil<typeof import('react-dom')>()), createPortal: (x: ReactNode) => x }));

// Değişkenle: sunucu tsconfig'i (jsx yok) .tsx'i çözmeye kalkmaz
const PENCERE = '../src/pages/order/PaymentModal';
const BILDIRIM = '../src/pages/admin/PavoArama';
const ADISYON = '../src/pages/order/OrderPage';
type Bilesen = FC<Record<string, unknown>>;
const SOZLUK = { tr, en };

let h: Harness;
let boot: { integrations: { okc: object } } & Record<string, unknown>;
let order: OrderDTO;
let PaymentModal: Bilesen;
let PavoAramaBildirimi: Bilesen;
let OrderPage: Bilesen;
beforeAll(async () => {
  h = await startApp();
  for (const [kim, pin] of Object.entries(PINS)) await h.login(kim, pin);
  await h.ok('kasa', 'POST', '/cash/day/open', { openingCash: 0 });
  boot = await h.ok('kasa', 'GET', '/bootstrap');
  order = await h.ok<OrderDTO>('kasa', 'POST', '/orders', { type: 'tezgah' });
  const kahve = h.boot.products.find((p) => p.name === 'Türk Kahvesi')!;
  order = await h.ok<OrderDTO>('kasa', 'POST', `/orders/${order.id}/items`, { items: [{ productId: kahve.id, qty: 1 }] });
  ({ PaymentModal } = (await import(/* @vite-ignore */ PENCERE)) as { PaymentModal: Bilesen });
  ({ PavoAramaBildirimi } = (await import(/* @vite-ignore */ BILDIRIM)) as { PavoAramaBildirimi: Bilesen });
  OrderPage = ((await import(/* @vite-ignore */ ADISYON)) as { default: Bilesen }).default;
  vi.stubGlobal('document', { body: {}, documentElement: { lang: '' }, addEventListener: () => {}, removeEventListener: () => {} });
  // Adisyon sayfası müşteri ekranının adresini yazar
  vi.stubGlobal('window', { location: { origin: 'http://kasa.test' }, matchMedia: () => ({ matches: false }) });
  const { useAuth } = await import('../src/lib/auth');
  // Sunucuda çizimde deponun ilk hâli okunur
  Object.assign(useAuth.getInitialState(), { me: { id: 'k1', name: 'Kasa', role: 'kasiyer', permissions: ['odeme.al'] } });
}, 60_000);
afterAll(() => {
  vi.unstubAllGlobals();
  h.cleanup();
});

const yazi = (html: string) => html.replace(/<svg[\s\S]*?<\/svg>/g, '').replace(/<[^>]+>/g, '|').replaceAll('&#x27;', "'").replaceAll('&quot;', '"').replaceAll('&amp;', '&');

async function ciz(dil: Dil, C: Bilesen, props: Record<string, unknown>, sepetler: object[] = [], from?: string) {
  const { useDil } = await import('../src/lib/dil');
  useDil.setState({ dil });
  etkinDiliKur(dil);
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  qc.setQueryData(['bootstrap'], { ...boot, integrations: { ...boot.integrations, okc: { ...boot.integrations.okc, provider: 'pavo', mode: 'anlik', auto: true } } });
  qc.setQueryData(['okc', order.id], sepetler);
  qc.setQueryData(['order', order.id], { ...order, status: 'kapali' });
  const yol = createElement(Routes, null, createElement(Route, { path: '/adisyon/:id', element: createElement(C, props) }));
  const router = createElement(MemoryRouter, { initialEntries: [{ pathname: `/adisyon/${order.id}`, state: { from } }] }, yol);
  return yazi(renderToStaticMarkup(createElement(QueryClientProvider, { client: qc }, router)));
}

describe.each(['tr', 'en'] as const)('%s', (dil) => {
  const s = SOZLUK[dil];
  const pencere = (sepet: object) =>
    ciz(dil, PaymentModal, { order, open: true, onClose: () => {}, onDone: () => {}, act: async () => null }, [
      { id: 'r1', orderId: order.id, provider: 'pavo', mode: 'anlik', status: 'gonderildi', amount: order.total, createdAt: 1, error: null, ...sepet },
    ]);

  it.each([
    ['araniyor', 'yazarkasa.araniyor'],
    ['baglaniyor', 'yazarkasa.baglaniyor'],
  ] as const)('satış cihaza gitmedi (%s): pencere cihazdan ödeme istemez, sepet iptali göstermez', async (gonderim, anahtar) => {
    const y = await pencere({ gonderim });
    expect(y).toContain(s[anahtar]);
    expect(y).toContain(s['odeme.cihazaGitmedi']);
    for (const k of ['odeme.cihazBekliyor', 'yazarkasa.bekleniyor', 'yazarkasa.sepetiIptal'] as const) expect(y, k).not.toContain(s[k]);
  });

  it('satış cihazda (ya da eski sunucu): bugünkü sözler ve sepet iptali', async () => {
    for (const sepet of [{ gonderim: null }, {}]) {
      const y = await pencere(sepet);
      for (const k of ['odeme.cihazBekliyor', 'yazarkasa.bekleniyor', 'yazarkasa.sepetiIptal'] as const) expect(y, k).toContain(s[k]);
      expect(y).not.toContain(s['odeme.cihazaGitmedi']);
    }
  });

  it('kayıtlı adreste başka sertifika: kart nedeni ve yeniden eşleştirmeyi gösterir', async () => {
    const arama: PavoCihazAramasi = { suruyor: false, at: 1, sonrakiAt: null, sonuc: 'sertifika', eski: 'https://192.168.1.50:4567', yeni: null, adaylar: [] };
    const y = await ciz(dil, PavoAramaBildirimi, { arama, kullanilan: null, kilitli: false, eslesiyor: false, onKullan: () => {}, onEslestir: () => {} });
    expect(y).toContain(cevir(dil, 'yazarkasa.pavo.arama.sertifika', { eski: '192.168.1.50' }));
    expect(y).toContain(s['yazarkasa.pavo.arama.sertifikaNot']);
    expect(y).toContain(s['yazarkasa.pavo.yenidenEslestir']);
  });

  it('cihazda sonucu beklenen hesaplardan açılan adisyonun dönüş düğmesi gideceği yeri söyler', async () => {
    expect(await ciz(dil, OrderPage, {}, [], 'yazarkasa')).toContain(s['siparis.yazarkasayaDon']);
    const y = await ciz(dil, OrderPage, {});
    expect(y).toContain(s['siparis.sipariseDon']);
    expect(y).not.toContain(s['siparis.yazarkasayaDon']);
    // Ödeme sonucunun düğmesi de öyle yazar: tezgâh satışı kapanınca yeni satış açılmaz, oraya dönülür
    const kaynak = readFileSync(new URL('../src/pages/order/OrderPage.tsx', import.meta.url), 'utf8');
    expect(kaynak).toContain("fromOkc ? t('siparis.yazarkasayaDon') : undefined");
    expect(kaynak).toContain('const saleAfterClose = counter && !fromDayClose && !fromOkc;');
  });
});
