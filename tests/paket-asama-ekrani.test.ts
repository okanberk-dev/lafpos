import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createElement, type FC, type ReactNode } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { type DilAnahtari, en, etkinDiliKur, tr } from '@shared/dil';
import type { PlatformOrderDTO, PlatformStageRetryDTO } from '@shared/platforms';

/**
 * Platformun reddettiği aşamanın ekranı (docs/PAKET-PLATFORMLARI.md "Reddedilen aşamayı yeniden deneme"): "Yeniden dene"
 * paketin durduğu yerde (Siparişler'in kartı, adisyon, Yönetim › Paket platformları'nın son 12 saati). Reddi olmayan
 * siparişte, kendiliğinden denenen aşamada, paketi ilerletemeyen kişide, platformsuz profilde ve AsilPOS Uzaktan'da düğme
 * yok. Sunucusu tests/paket-asama-yeniden.test.ts
 */
const root = join(__dirname, '..');
const read = (p: string) => readFileSync(join(root, p), 'utf8');
// Bileşen yol değişkeniyle yüklenir: testlerin tsconfig'i JSX ve DOM tiplerini derlemez
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const load = (p: string): Promise<any> => import(/* @vite-ignore */ join(root, p));
const { useDil } = (await load('src/lib/dil.ts')) as { useDil: { setState: (s: { dil: string }) => void } };
const { useAuth } = (await load('src/lib/auth.ts')) as { useAuth: { setState: (s: Record<string, unknown>) => void } };
const BILESEN = 'src/components/PlatformStageRetry.tsx';

// Sunucuda çizimde zustand kancası ilk durumu (oturumsuz) verir: yetki bugünkü durumdan okunsun
vi.mock('../src/lib/auth', async (asil) => {
  const m = await asil<typeof import('../src/lib/auth')>();
  return { ...m, useCan: () => (p: string) => !!m.useAuth.getState().me?.permissions.includes(p as never) };
});
/** Aynı kaynağın AsilPOS Uzaktan derlemesi (`REMOTE` derlemede sabit) */
const uzaktan = vi.hoisted(() => ({ acik: false }));
vi.mock('../src/lib/remote', async (asil) => {
  const m = await asil<typeof import('../src/lib/remote')>();
  return Object.defineProperty({ ...m }, 'REMOTE', { get: () => uzaktan.acik, enumerable: true });
});

const dilde = (dil: 'tr' | 'en') => {
  etkinDiliKur(dil);
  useDil.setState({ dil });
};
afterEach(() => {
  dilde('tr');
  uzaktan.acik = false;
});

const RET = 'Trendyol Go: "Hazır" bildirilemedi (sipariş bu durumda değil)';
const IPUCU = 'Sorun giderildiyse yeniden deneyin; olmazsa aşamayı platform uygulamasından işaretleyin';
const TURKCE = /[çğıöşüÇĞİÖŞÜâ]|(?<![\p{L}\d])(?:adisyon\p{L}*|yeniden|dene\p{L}*|kendiliğinden|platformun?|uygulama\p{L}*|kapandı|teslim|paket|sipariş\p{L}*)(?![\p{L}\d])/iu;

const kayit = (x: Partial<PlatformOrderDTO> = {}): PlatformOrderDTO => ({
  id: 'p1',
  platform: 'trendyol',
  status: 'kabul',
  receivedAt: Date.now() - 25 * 60_000,
  expiresAt: null,
  orderId: 'o1',
  orderNo: 12,
  decidedBy: 'Deniz',
  reason: '20 dk',
  unmatched: [],
  soldOut: [],
  payload: {
    platform: 'trendyol',
    externalId: 'x1',
    code: 'K7PM',
    placedAt: Date.now() - 26 * 60_000,
    scheduledFor: null,
    courier: 'platform',
    platformCollects: true,
    paymentLabel: 'Online kart',
    customer: { name: 'Mert Kaya', phone: null, address: null },
    note: null,
    lines: [{ externalId: null, name: 'Latte', qty: 2, unitPrice: 20_000, modifiers: [], note: null }],
    subtotal: 40_000,
    restaurantDiscount: 0,
    platformDiscount: 0,
    customerTotal: 40_000,
  },
  lastError: RET,
  announced: false,
  cancelPending: false,
  stage: { step: 'hazir', auto: false },
  ...x,
});
const saglam = (x: Partial<PlatformOrderDTO> = {}) => {
  const { stage: _, ...k } = kayit({ lastError: null, ...x });
  return k as PlatformOrderDTO;
};
const acikSiparis = (x: Record<string, unknown> = {}) => ({
  id: 'o1',
  no: 12,
  type: 'paket',
  source: 'pos',
  status: 'acik',
  tableName: null,
  numarator: null,
  extLabel: null,
  extNo: null,
  deliveryName: 'Mert Kaya',
  deliveryPhone: null,
  deliveryAddress: null,
  deliveryStatus: 'hazir',
  platform: 'trendyol',
  platformCode: 'K7PM',
  openedAt: Date.now() - 20 * 60_000,
  closedAt: null,
  extPaid: false,
  extTotal: null,
  total: 40_000,
  paid: 0,
  courierId: null,
  items: [{ id: 'i1', name: 'Latte', size: 'TEK', qty: 2, unitPrice: 20_000, voided: false, held: false, stationId: null, status: 'servis' }],
  payments: [],
  ...x,
});

const KENYA = { v: 1, ulke: 'KE', isTuru: 'perakende', sektor: 'ev_yasam', paraBirimi: 'KES', yerel: 'en-KE', kesir: 0, dil: 'en', ozellikler: ['barkod', 'mobilpara'] };
function istemci(perms: string[], platformlar: PlatformOrderDTO[] | null, profil: unknown = null) {
  useAuth.setState({ me: { id: 'u1', name: 'Deniz', role: 'kasiyer', permissions: perms } });
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity } } });
  qc.setQueryData(['bootstrap'], { day: { id: 'g', zNo: 3, date: '2026-12-27' }, settings: { serviceMode: 'klasik', sizeLabels: {} }, integrations: {}, users: [], products: [], profil });
  if (platformlar) qc.setQueryData(['platforms'], { settings: Object.fromEntries(['yemeksepeti', 'getir', 'trendyol', 'migros'].map((p) => [p, { mode: p === 'trendyol' ? 'canli' : 'kapali', prepMinutes: 20, autoAccept: false, autoAcceptUserId: null, autoAcceptMaxKurus: 150_000, openWithDay: true }])), orders: platformlar });
  qc.setQueryData(['platforms', 'products'], { products: [] });
  return qc;
}
const ciz = (qc: QueryClient, el: ReactNode, path = '/siparisler') =>
  renderToStaticMarkup(createElement(QueryClientProvider, { client: qc }, createElement(MemoryRouter, { initialEntries: [path] }, el)))
    .replaceAll('&quot;', '"')
    .replaceAll('&#x27;', "'");
/** Çizilen parçanın yazısı: etiketler boşluk olur */
const yazisi = (html: string) => html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
const dugmeler = (html: string) => [...html.matchAll(/<button[^>]*>(.*?)<\/button>/gs)].map((m) => yazisi(m[1]!));
/** Görünen metin ve erişilebilir adlar; verideki adlar çıkarılır */
const turkceKalan = (html: string) =>
  [...html.matchAll(/(?:aria-label|title|placeholder)="([^"]*)"/g)]
    .map((m) => m[1]!)
    .concat(html.replace(/<[^>]+>/g, '\n').split('\n'))
    .map((s) => s.replaceAll('Mert Kaya', '').replaceAll('Deniz', '').trim())
    .filter((s) => s && TURKCE.test(s));

const siparisler = async (perms: string[], acik: unknown[], platformlar: PlatformOrderDTO[] | null, profil: unknown = null) => {
  const { default: OrdersPage } = (await load('src/pages/OrdersPage.tsx')) as { default: FC };
  const qc = istemci(perms, platformlar, profil);
  qc.setQueryData(['orders', 'acik'], acik);
  qc.setQueryData(['orders', 'kapali', 'teslim'], []);
  return ciz(qc, createElement(OrdersPage));
};
const KASIYER = ['siparis.al', 'odeme.al', 'paket.yonet'];

describe('Siparişler: paketin kartında', () => {
  it('platformun nedeni, ne yapılacağı ve "Yeniden dene"; İngilizcede Türkçe kalmaz', async () => {
    const html = await siparisler(KASIYER, [acikSiparis()], [kayit()]);
    expect(html).toContain(RET);
    expect(html).toContain(IPUCU);
    expect(dugmeler(html)).toContain('Yeniden dene');
    // Garson (paket yetkisi yok, siparis.al var) paketi ilerletebilir: düğme onda da
    expect(dugmeler(await siparisler(['siparis.al'], [acikSiparis()], [kayit()]))).toContain('Yeniden dene');
    dilde('en');
    const ing = await siparisler(KASIYER, [acikSiparis()], [kayit()]);
    expect(dugmeler(ing)).toContain('Try again');
    expect(turkceKalan(ing)).toEqual([]);
  });

  it('kendiliğinden yeniden denenen aşamada düğme yok, durum yazar', async () => {
    const html = await siparisler(KASIYER, [acikSiparis()], [kayit({ stage: { step: 'hazir', auto: true } })]);
    expect(html).toContain('Kasa kendiliğinden yeniden deniyor');
    expect(html).not.toContain(IPUCU);
    expect(dugmeler(html)).not.toContain('Yeniden dene');
  });

  it('reddi olmayan, başka siparişin reddi ve platform verisi gelmemiş ekran bugünkünün aynısı', async () => {
    vi.useFakeTimers({ now: Date.now() });
    const siparis = acikSiparis();
    const bugunku = await siparisler(KASIYER, [siparis], null);
    expect(await siparisler(KASIYER, [siparis], [saglam()])).toBe(bugunku);
    // Kabuldeki öteki hatalar (ör. geçici) düğme getirmez: yalnız sunucunun `stage` alanı
    expect(await siparisler(KASIYER, [siparis], [saglam({ lastError: RET })])).toBe(bugunku);
    vi.useRealTimers();
  });

  it('kapanmış siparişin reddi Paket sekmesinde durur (sayıda da): kod, ad, "Adisyon kapandı" ve düğme; 12 saati geçince kalkar', async () => {
    // Yalnız paket yetkisi olan (kurye) Paket sekmesinde açılır
    const html = await siparisler(['paket.yonet'], [], [kayit()]);
    for (const s of ['Trendyol Go', 'K7PM', 'Mert Kaya', 'Adisyon kapandı', RET]) expect(html, s).toContain(s);
    expect(dugmeler(html)).toContain('Yeniden dene');
    expect(html).not.toContain('Açık paket ya da gel-al siparişi yok');
    expect(yazisi(html.match(/<button[^>]*role="tab"[^>]*aria-selected="true".*?<\/button>/s)![0])).toBe('Paket ve gel-al 1');
    // Adisyonu açık olan kendi kartında: bir kez
    expect((await siparisler(['paket.yonet'], [acikSiparis()], [kayit()])).split(RET)).toHaveLength(2);
    const eski = await siparisler(['paket.yonet'], [], [kayit({ receivedAt: Date.now() - 13 * 3600_000 })]);
    expect(eski).toContain('Açık paket ya da gel-al siparişi yok');
    expect(dugmeler(eski)).not.toContain('Yeniden dene');
    // İleri tarihli sipariş teslim saatinden sayılır
    const ileri = kayit({ receivedAt: Date.now() - 13 * 3600_000 });
    ileri.payload = { ...ileri.payload, scheduledFor: Date.now() - 3600_000 };
    expect(dugmeler(await siparisler(['paket.yonet'], [], [ileri]))).toContain('Yeniden dene');
    dilde('en');
    expect(turkceKalan(await siparisler(['paket.yonet'], [], [kayit()]))).toEqual([]);
  });
});

describe('ölü düğme yok', () => {
  it('AsilPOS Uzaktan, paketi ilerletemeyen kişi ve platformsuz profil', async () => {
    const { AdisyonAsamasi } = (await load(BILESEN)) as { AdisyonAsamasi: FC<{ orderId: string }> };
    const cizAdisyon = (perms: string[], profil: unknown = null) => ciz(istemci(perms, [kayit()], profil), createElement(AdisyonAsamasi, { orderId: 'o1' }), '/adisyon/o1');
    expect(dugmeler(cizAdisyon(KASIYER))).toEqual(['Yeniden dene']);
    expect(cizAdisyon(['odeme.al', 'patron.ekran'])).toBe('');
    expect(cizAdisyon(KASIYER, KENYA)).toBe('');
    uzaktan.acik = true;
    expect(cizAdisyon(KASIYER)).toBe('');
  });

  it('adisyon ekranı yalnız kendi siparişinin reddini gösterir; ekranda bir kez, hesabın üstünde', async () => {
    const { AdisyonAsamasi } = (await load(BILESEN)) as { AdisyonAsamasi: FC<{ orderId: string }> };
    expect(ciz(istemci(KASIYER, [kayit()]), createElement(AdisyonAsamasi, { orderId: 'baska' }))).toBe('');
    expect(ciz(istemci(KASIYER, [saglam()]), createElement(AdisyonAsamasi, { orderId: 'o1' }))).toBe('');
    const sayfa = read('src/pages/order/OrderPage.tsx');
    expect(sayfa.match(/<AdisyonAsamasi /g)).toHaveLength(1);
    expect(sayfa).toContain('{order.platform && <AdisyonAsamasi orderId={order.id} />}');
  });
});

describe('Yönetim › Paket platformları', () => {
  const yonetim = async (perms: string[], platformlar: PlatformOrderDTO[]) => {
    const { default: PlatformsAdmin } = (await load('src/pages/admin/PlatformsAdmin.tsx')) as { default: FC };
    return ciz(istemci(perms, platformlar), createElement(PlatformsAdmin), '/yonetim/platformlar');
  };

  it('son 12 saatin satırında, kırmızı hatanın altında; ayar yöneten ama paketi ilerletemeyen kişide düğme yok', async () => {
    const html = await yonetim(['senkron.yonet', 'paket.yonet'], [kayit()]);
    expect(html).toContain(RET);
    expect(dugmeler(html)).toContain('Yeniden dene');
    const yetkisiz = await yonetim(['senkron.yonet'], [kayit()]);
    expect(yetkisiz).toContain(RET);
    expect(dugmeler(yetkisiz)).not.toContain('Yeniden dene');
  });

  it('yoğun günde de kaybolmaz: 20 satırın altında kalan ret yine listede', async () => {
    const dolu = Array.from({ length: 24 }, (_, i) => saglam({ id: `s${i}`, orderId: `so${i}`, payload: { ...kayit().payload, code: `S${i}` } }));
    const html = await yonetim(['paket.yonet'], [...dolu, kayit()]);
    expect(dugmeler(html).filter((d) => d === 'Yeniden dene')).toHaveLength(1);
    expect(html).toContain('S19');
    expect(html).not.toContain('S20');
  });
});

describe('sonucun bildirimi', () => {
  const SONUCLAR: [Partial<PlatformStageRetryDTO>, string, string, string][] = [
    [{ result: 'accepted', step: 'teslim', accepted: ['hazir', 'yolda', 'teslim'] }, 'ok', 'Trendyol Go kabul etti: Hazır, Yolda, Teslim edildi', 'Trendyol Go accepted: Ready, On the way, Delivered'],
    [{ result: 'accepted', step: 'hazir', accepted: ['hazir'], next: 'teslim' }, 'ok', 'Trendyol Go kabul etti: Hazır. “Teslim edildi” birazdan kendiliğinden gönderilecek', 'Trendyol Go accepted: Ready. “Delivered” will be sent shortly by itself'],
    [{ result: 'refused', step: 'hazir', reason: 'sipariş bu durumda değil' }, 'err', 'Trendyol Go “Hazır” aşamasını kabul etmedi (sipariş bu durumda değil): aşamayı platform uygulamasından işaretleyin', 'Trendyol Go didn’t accept “Ready” (the order isn’t in this state): mark it in the platform’s app'],
    [
      { result: 'refused', step: 'yolda', accepted: ['hazir'], reason: 'sipariş bu durumda değil' },
      'err',
      'Trendyol Go kabul etti: Hazır. Trendyol Go “Yolda” aşamasını kabul etmedi (sipariş bu durumda değil): aşamayı platform uygulamasından işaretleyin',
      'Trendyol Go accepted: Ready. Trendyol Go didn’t accept “On the way” (the order isn’t in this state): mark it in the platform’s app',
    ],
    [{ result: 'unreachable', step: 'hazir', next: 'hazir', reason: 'bağlantı kurulamadı' }, 'warn', '“Hazır” şimdi gönderilemedi (bağlantı kurulamadı); kendiliğinden yeniden denenecek', '“Ready” couldn’t be sent now (couldn’t connect); it will be tried again by itself'],
    [
      { result: 'unreachable', step: 'yolda', accepted: ['hazir'], next: 'yolda', reason: 'bağlantı kurulamadı' },
      'warn',
      'Trendyol Go kabul etti: Hazır. “Yolda” şimdi gönderilemedi (bağlantı kurulamadı); kendiliğinden yeniden denenecek',
      'Trendyol Go accepted: Ready. “On the way” couldn’t be sent now (couldn’t connect); it will be tried again by itself',
    ],
    [{ result: 'early', step: 'hazir', next: 'hazir', reason: 'Getir aşamalar arasında 1 dk ister; 40 sn sonra yeniden denenecek' }, 'info', 'Getir aşamalar arasında 1 dk ister; 40 sn sonra yeniden denenecek', ''],
    [{ result: 'passed', step: 'hazir' }, 'ok', '“Hazır” platformda zaten işaretli; gönderilecek bir şey kalmadı', '“Ready” is already marked on the platform; there’s nothing left to send'],
    [{ result: 'passed', step: 'hazir', next: 'teslim' }, 'ok', '“Hazır” platformda zaten işaretli. “Teslim edildi” birazdan kendiliğinden gönderilecek', '“Ready” is already marked on the platform. “Delivered” will be sent shortly by itself'],
    [{ result: 'nothing', step: null }, 'info', 'Yeniden denenecek aşama kalmadı', 'There’s no stage left to try again'],
    [{ result: 'cancelled', step: null }, 'info', 'Sipariş iptal edildi; aşama artık gönderilmez', 'The order was cancelled; the stage is no longer sent'],
    [{ result: 'old', step: null }, 'info', 'Sipariş 48 saatten eski: aşamayı platform uygulamasından işaretleyin', 'The order is over 48 hours old: mark the stage in the platform’s app'],
  ];

  it('her sonuç kişiye olanı söyler, iki dilde', async () => {
    const { asamaSonucu } = (await load(BILESEN)) as { asamaSonucu: (r: PlatformStageRetryDTO, platform: string) => { ton: string; metin: string } };
    for (const [r, ton, trMetin, enMetin] of SONUCLAR) {
      const yanit = { accepted: [], next: null, reason: null, ...r } as PlatformStageRetryDTO;
      dilde('tr');
      expect(asamaSonucu(yanit, 'trendyol'), `${r.result} tr`).toEqual({ ton, metin: trMetin });
      dilde('en');
      const ing = asamaSonucu(yanit, 'trendyol').metin;
      if (enMetin) expect(ing, `${r.result} en`).toBe(enMetin);
      expect(ing, `${r.result} en`).not.toMatch(TURKCE);
    }
  });

  it('bütün anahtarların İngilizcesi var ve Türkçe değil; başlık ve düğme sonunda nokta yok', () => {
    const anahtarlar = Object.keys(tr).filter((k) => k.startsWith('platformAsama.')) as DilAnahtari[];
    expect(anahtarlar.length).toBeGreaterThan(8);
    for (const k of anahtarlar) {
      expect(en[k], `${k} en.ts'te yok`).toBeTruthy();
      expect(en[k]!.replace(/\{\w+\}/g, ''), k).not.toMatch(TURKCE);
      for (const s of [tr[k], en[k]!]) expect(s, k).not.toMatch(/[.]$/);
    }
    const kod = read(BILESEN).replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:'"`\\])\/\/.*$/gm, '$1');
    expect(kod).not.toMatch(/[çğıöşüÇĞİÖŞÜ]/);
  });
});
