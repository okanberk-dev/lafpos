import { createElement, type FC, type ReactNode } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { type Query, QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router';
import type { Dil } from '@shared/dil';
import type { SubeProfili } from '@shared/profil';
import type { MeDTO, OrderDTO } from '@shared/types';
import { type Harness, PINS, startApp } from './harness';

/**
 * İngilizce mağazada patronun, müdürün ve kasiyerin ekranları, gerçek bir günün kayıtlarıyla (satış, indirim, kalem iptali,
 * ikram, zayi, harcama, teslim, iade, gün sonu): ekranda okunan hiçbir yazıda, düğme adında ve ipucunda Türkçe ve kafenin
 * sözü yok. Ekran kendi isteklerini kasanın süreç içi sunucusuna atar; sabit değer gömülmez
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
vi.mock('../src/lib/auth', async (asil) => {
  const m = await asil<typeof import('../src/lib/auth')>();
  // Yetki de girişteki kişiden: yoksa ekranın yetkiye bağlı bölümleri (uyarılar, rakamlar) hiç çizilmez
  return { ...m, useCan: () => m.can, useAuth: Object.assign((sec: (s: ReturnType<typeof m.useAuth.getState>) => unknown) => sec(m.useAuth.getState()), m.useAuth) };
});

const KE: SubeProfili = {
  v: 1,
  ulke: 'KE',
  isTuru: 'perakende',
  sektor: 'ev_yasam',
  paraBirimi: 'KES',
  yerel: 'en-KE',
  kesir: 0,
  dil: 'en',
  vergi: { varsayilan: 'B', kodlar: [{ kod: 'B', oran: 16 }, { kod: 'C', oran: 0 }, { kod: 'A', oran: 0, muaf: true }] },
  ozellikler: ['barkod', 'mobilpara', 'stok', 'iade', 'etiket'],
};
const yukle = async (yol: string) => (await import(/* @vite-ignore */ yol)) as Record<string, FC<Record<string, unknown>>>;

let h: Harness;
const depo = new Map<string, string>();
beforeAll(async () => {
  h = await startApp();
  const { profilHaber } = await import('../server/sync/panel-profil');
  expect(['uygulandi', 'ayni']).toContain(profilHaber(KE));
  for (const [kim, pin] of Object.entries(PINS)) await h.login(kim, pin);
  // Kurulum verisindeki kişi, kategori ve ürün adları uydurma İngilizce adlara döner: ekranda kalan Türkçe veri değil, sözdür
  const { db, schema } = await import('../server/db/client');
  const { eq } = await import('drizzle-orm');
  const adlar = ['Amina Kaya', 'Brian Otieno', 'Carol Wanjiru', 'David Mwangi', 'Esther Njeri', 'Felix Kamau', 'Grace Achieng', 'Hassan Ali'];
  db.select().from(schema.users).all().forEach((u, i) => db.update(schema.users).set({ name: adlar[i] ?? `Person ${i}`, ...(u.role === 'garson' || u.role === 'mutfak' ? { role: 'kasiyer' as const } : {}) }).where(eq(schema.users.id, u.id)).run());
  db.select().from(schema.products).all().forEach((p) => db.update(schema.products).set({ active: false, hidden: true, name: `Old product ${p.id.slice(-4)}`, shortName: null, posName: null }).where(eq(schema.products.id, p.id)).run());
  db.select().from(schema.categories).all().forEach((c, i) => db.update(schema.categories).set({ name: `Category ${i + 1}` }).where(eq(schema.categories.id, c.id)).run());

  db.delete(schema.paymentMethods).where(eq(schema.paymentMethods.kind, 'yemek')).run();
  const kat = (await h.ok<{ categories: { id: string; extSource: string | null }[] }>('patron', 'GET', '/admin/menu')).categories.find((c) => !c.extSource)!.id;
  const urunler: string[] = [];
  for (const [name, price] of [['Cotton Pillow', 189_000], ['Bath Towel', 60_000], ['Candle', 5_000]] as const) urunler.push((await h.ok<{ id: string }>('patron', 'POST', '/admin/products', { categoryId: kat, kdvRate: 16, name, price })).id);
  await h.ok('patron', 'POST', `/admin/products/${urunler[1]}/availability`, { active: false }).catch(() => undefined);
  await h.ok('kasa', 'POST', '/cash/day/open', { openingCash: 100_000 });
  const tur = (kind: string) => h.boot.paymentMethods.find((m) => m.kind === kind)!.id;
  const satis = async (adet = 2) => {
    const o = await h.ok<OrderDTO>('kasa', 'POST', '/orders', { type: 'tezgah' });
    return h.ok<OrderDTO>('kasa', 'POST', `/orders/${o.id}/items`, { items: [{ productId: urunler[0], qty: adet }, { productId: urunler[2], qty: 3 }] });
  };
  const ode = async (o: OrderDTO, kind: string) => {
    const g = await h.ok<OrderDTO>('kasa', 'GET', `/orders/${o.id}`);
    return h.ok<OrderDTO>('kasa', 'POST', `/orders/${o.id}/payments`, { methodId: tur(kind), amount: g.total - g.paid });
  };
  const olur = async (yol: string, govde: unknown) => {
    const r = await h.call('mudur', 'POST', yol, govde);
    expect([yol, r.status, r.status === 200 ? '' : JSON.stringify(r.json)]).toEqual([yol, 200, '']);
  };
  const bir = await satis();
  await olur(`/orders/${bir.id}/discount`, { type: 'percent', value: 10, reason: 'Personel' });
  await olur(`/orders/${bir.id}/items/${bir.items[1]!.id}/void`, { reason: 'Yanlış giriş', qty: 1 });
  await olur(`/orders/${bir.id}/items/${bir.items[1]!.id}/comp`, { reason: 'Doğum günü', kind: 'ikram', qty: 1 });
  await ode(bir, 'nakit');
  const iki = await satis(1);
  await ode(iki, 'kart');
  await olur(`/orders/${iki.id}/refund-items`, { items: [{ itemId: iki.items[0]!.id, qty: 1 }], reason: 'Müşteri iade etti' });
  await h.ok('mudur', 'POST', `/orders/${(await satis(1)).id}/cancel`, { reason: 'Müşteri vazgeçti' });
  await olur('/cash/movements', { kind: 'harcama', amount: 20_000, description: 'Tape' });
  const son = await satis(1);
  await h.ok('mudur', 'POST', `/orders/${son.id}/items`, { items: [{ productId: urunler[1], qty: 1, priceOverride: 50_000 }] });
}, 60_000);
afterAll(() => {
  vi.unstubAllGlobals();
  h.cleanup();
});

const okunan = (html: string): string[] =>
  [...html.matchAll(/(?:aria-label|placeholder|title|alt)="([^"]+)"|>([^<]+)</g)].map((m) => (m[1] ?? m[2])!.replaceAll('&#x27;', "'").replaceAll('&quot;', '"').replaceAll('&amp;', '&').replaceAll('\u00a0', ' '));

const sorunlar: string[] = [];
/** Ekranı çizer; istediği her veriyi kendi isteğiyle (süreç içi sunucudan) alıp yeniden çizer, yeni istek kalmayana dek */
async function ciz(kim: string, dil: Dil, yol: string, adres: string, ad = 'default', props: Record<string, unknown> = {}, tercih: Record<string, unknown> = {}): Promise<string[]> {
  const { useDil } = await import('../src/lib/dil');
  const { useAuth } = await import('../src/lib/auth');
  const { magazaSozunuKur } = await import('../src/lib/sunucu-metni');
  const { etkinDiliKur } = await import('@shared/dil');
  const { paraAyarla } = await import('@shared/money');
  const boot = await h.acilis<Record<string, unknown> & { profil?: SubeProfili }>(kim);
  const { createApp } = await import('../server/app');
  const app = createApp();
  depo.clear();
  for (const [k, v] of Object.entries(tercih)) depo.set(`asilpos.pref.${k}`, JSON.stringify(v));
  vi.stubGlobal('localStorage', { getItem: (k: string) => (k === 'asilpos.token' ? h.tokens[kim] : (depo.get(k) ?? null)), setItem: (k: string, v: string) => depo.set(k, v), removeItem: (k: string) => depo.delete(k) });
  vi.stubGlobal('fetch', (u: string, i?: RequestInit) => app.request(String(u), i));
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  qc.setQueryData(['bootstrap'], boot);
  useAuth.setState({ me: await h.ok<MeDTO>(kim, 'GET', '/auth/me'), ready: true });
  useDil.setState({ dil });
  etkinDiliKur(dil);
  magazaSozunuKur(boot.profil?.isTuru === 'perakende');
  paraAyarla(boot.profil ?? null);
  const C = (await yukle(yol))[ad]!;
  vi.stubGlobal('window', { navigator: { userAgent: '', platform: '', language: 'en' }, location: { origin: 'http://localhost', hostname: 'localhost', protocol: 'http:', pathname: '/', search: '', hash: '', host: 'localhost' }, matchMedia: () => ({ matches: false, addEventListener: () => {}, removeEventListener: () => {} }), addEventListener: () => {}, removeEventListener: () => {} });
  vi.stubGlobal('document', { body: {}, documentElement: { lang: '' }, addEventListener: () => {}, removeEventListener: () => {} });
  const cizim = () => renderToStaticMarkup(createElement(QueryClientProvider, { client: qc }, createElement(MemoryRouter, { initialEntries: [adres] }, createElement(C, props))));
  let html = cizim();
  const denenen = new Set<string>();
  for (let tur = 0; tur < 6; tur++) {
    const eksik = qc.getQueryCache().getAll().filter((q: Query) => q.state.data === undefined && q.options.queryFn && !denenen.has(q.queryHash) && (q.options as { enabled?: unknown }).enabled !== false);
    if (!eksik.length) break;
    for (const q of eksik) {
      denenen.add(q.queryHash);
      await q.fetch().catch((e: unknown) => sorunlar.push(`${adres} ${q.queryHash}: ${String(e)}`));
    }
    html = cizim();
  }
  return okunan(html);
}

/** Türkçe ya da "menu" demesi doğru olanlar: kişi menüsünün adı, panelin okuduğu dosyanın sütunları, adres; neden listesinin satırları kişinin yazdığı veridir (alt alta); deneme kasasının tohum ürünleri siteden (mağaza siteye bağlanmaz) */
const DOGRU = /^Amina Kaya menu$|^Menu from the website$|: the Turkish column names the Asil admin panel reads$|^(?:http:\/)?\/|\n|in the person menu shows/;
const TURKCE = /[çğıöşüÇĞİÖŞÜ]|(?<![\p{L}\d])(?:adisyon|satış|kasa|hesap|toplam|ikram|zayi|iptal|indirim|adet|personel|yok|nakit|kart|iade|yemek|onay|ile|bilinmiyor|masa|tezgah|gün)(?![\p{L}\d])/iu;
const KAFE = /\b(menu|waiter|barista|bills?|latte|meal cards?|floor plan|syrup)\b/i;

const RAPORLAR = ['ciro', 'urunler', 'saatlik', 'adisyon', 'kayip', 'personel', 'aktarim'] as const;
const EKRANLAR: readonly (readonly [string, string, string, string?, Record<string, unknown>?, Record<string, unknown>?])[] = [
  ['patron', '../src/pages/patron/PatronPage', '/patron'],
  ...RAPORLAR.map((r) => ['patron', '../src/pages/reports/ReportsPage', '/raporlar', 'default', {}, { 'reports.key': r }] as const),
  ...(['iptal', 'ikram', 'indirim', 'iade'] as const).map((l) => ['patron', '../src/pages/reports/ReportsPage', '/raporlar', 'default', {}, { 'reports.key': 'kayip', 'reports.loss': l }] as const),
  ['patron', '../src/pages/admin/AdminPage', '/yonetim'],
  ...(['Overview', 'Menu', 'Stok', 'Payments', 'Users', 'Roles', 'Integration', 'Connections', 'Network', 'Settings', 'Audit', 'HataKaydi', 'Display'] as const).map((a) => ['patron', `../src/pages/admin/${a}Admin`, '/yonetim/x'] as const),
  ['mudur', '../src/pages/cash/CashPage', '/kasa'],
  ['kasa', '../src/pages/cash/CashPage', '/kasa'],
  ['kasa', '../src/pages/OrdersPage', '/siparisler'],
  ['kasa', '../src/pages/CustomersPage', '/musteriler'],
  ['kasa', '../src/pages/IadePage', '/iade'],
  ['mudur', '../src/pages/EtiketPage', '/etiket'],
  ['kasa', '../src/pages/HelpPage', '/yardim'],
];

describe('İngilizce mağazada ekranlar', () => {
  it.each(EKRANLAR.map((e) => [`${e[0]} ${e[1].split('/').pop()} ${JSON.stringify(e[5] ?? '')}`, e] as const))('%s: Türkçe ve kafe sözü yok', async (_ad, [kim, yol, adres, ad, props, tercih]) => {
    const yazilar = (await ciz(kim, 'en', yol, adres, ad, props, tercih)).filter((x) => !DOGRU.test(x));
    expect(yazilar.length).toBeGreaterThan(3);
    expect({ turkce: [...new Set(yazilar.filter((x) => TURKCE.test(x)))], kafe: [...new Set(yazilar.filter((x) => KAFE.test(x)))] }).toEqual({ turkce: [], kafe: [] });
  });

  it('dikkat isteyenlerde kişinin iki sözcüklü adı ürün adına karışmaz (Genel bakış ve Patron)', async () => {
    const { alerts } = await h.ok<{ alerts: { action: string; message: string; kisi?: string }[] }>('patron', 'GET', '/reports/patron');
    const satir = alerts.find((a) => a.action === 'item.price_override')!;
    expect(satir.kisi).toMatch(/^\p{L}+ \p{L}+$/u);
    expect(satir.message.startsWith(`${satir.kisi} Bath Towel `)).toBe(true);
    for (const yol of ['../src/pages/admin/OverviewAdmin', '../src/pages/patron/PatronPage'])
      expect((await ciz('patron', 'en', yol, '/x')).join('\n'), yol).toMatch(new RegExp(`${satir.kisi} entered (?:KSh|KES) 500 instead of (?:KSh|KES) 600 as the price of Bath Towel \\(#`));
  });

  it('gün sonundan sonra: Z, Genel bakış, Patron, raporlar ve denetim kaydı', async () => {
    const acik = await h.ok<OrderDTO[]>('mudur', 'GET', '/orders?status=acik').catch(() => []);
    for (const o of acik) await h.ok('mudur', 'POST', `/orders/${o.id}/cancel`, { reason: 'Müşteri vazgeçti' });
    await h.ok('mudur', 'POST', '/cash/day/close', { countedCash: 50_000, note: 'Short' });
    const kalan: Record<string, string[]> = {};
    for (const [kim, yol, adres, ad, props, tercih] of EKRANLAR) {
      const y = (await ciz(kim, 'en', yol, adres, ad, props, tercih)).filter((x) => !DOGRU.test(x) && (TURKCE.test(x) || KAFE.test(x)));
      if (y.length) kalan[`${yol} ${JSON.stringify(tercih ?? '')}`] = [...new Set(y)];
    }
    expect(kalan).toEqual({});
  }, 60_000);

  it('ekranların istekleri yanıt aldı', () => expect(sorunlar).toEqual([]));
});
