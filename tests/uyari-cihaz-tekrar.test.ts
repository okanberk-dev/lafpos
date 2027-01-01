import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import type { LiveEvent } from '@shared/events';
import type { BootstrapDTO, OrderDTO } from '@shared/types';
import { bekleyenOku, type Deneme, denemeEkle, gonderilmedi, gonderimBitti, gonderimSonucu, gonderimKimligi, gonderimYaz, odemeBekliyor } from '../src/lib/cihaz-gonderimi';
import { type AracCalismasi, aracCalistir, type AsistanOrtami } from '../src/lib/kasa-asistan';
import { asistanKorumasi, sozDefteri } from '../src/lib/sesli-onay';
import { newRequestId } from '../src/lib/requestId';
import { type Harness, startApp } from './harness';

/**
 * Yanıtı kaybolan cihaz gönderiminin "Yeniden dene"si (K-303): aynı gönderim aynı kimlikle yinelenir, sunucu ikinci sepet
 * yazmaz, ilk gönderimin sonucunu döner. Cihaz eğitim cihazı; adlar ve tutarlar uydurma
 */
let h: Harness;
let servis: typeof import('../server/okc/service');

type Fis = { id: string; status: string; amount: number; error: string | null };
const KIMLIK = 'deneme-gonderim-0001';

beforeAll(async () => {
  h = await startApp();
  servis = await import('../server/okc/service');
  await h.ok('kasa', 'POST', '/cash/day/open', { openingCash: 0 });
  await h.ok('patron', 'PUT', '/okc/settings', { provider: 'simulator', mode: 'anlik' });
}, 60_000);
afterAll(() => h.cleanup());

async function adisyon(qty = 2) {
  const o = await h.ok<OrderDTO>('kasa', 'POST', '/orders', { type: 'tezgah' });
  const p = h.boot.products.find((x) => x.name === 'Türk Kahvesi')!;
  return h.ok<OrderDTO>('kasa', 'POST', `/orders/${o.id}/items`, { items: [{ productId: p.id, qty }] });
}
const gonder = (orderId: string, govde: Record<string, unknown>) => h.call<{ receipt: Fis; order: OrderDTO; code?: string }>('kasa', 'POST', `/okc/orders/${orderId}/send`, govde);
const odendi = (f: Fis) => servis.applySale(f.id, { basketID: f.id, status: 0, zNo: 7, receiptNo: 41, paymentItems: [{ type: 3, amount: f.amount }] }, 'simulator');
const fisler = (orderId: string) => h.ok<Fis[]>('kasa', 'GET', `/okc/orders/${orderId}/receipts`);

describe('K-303: "Yeniden dene" kartı ikinci kez çekmez', () => {
  it('iki aynı üründen biri cihazda ödendi, yanıtı kayboldu: yineleme ikinci sepet yazmaz, ilk sonucu döner', async () => {
    const o = await adisyon(2);
    const govde = { items: [{ itemId: o.items[0].id, qty: 1 }], odeme: 'kart', requestId: KIMLIK };
    const ilk = (await gonder(o.id, govde)).json.receipt;
    odendi(ilk);
    const yine = await gonder(o.id, govde);
    expect(yine.status).toBe(200);
    expect(yine.json.receipt).toMatchObject({ id: ilk.id, status: 'tamamlandi' });
    expect(await fisler(o.id)).toHaveLength(1);
    expect((await h.ok<OrderDTO>('kasa', 'GET', `/orders/${o.id}`)).paid).toBe(ilk.amount);
  });

  it('ilk sepet hâlâ cihazda bekliyorsa yineleme onu döner; başka kimlik ikinci sepet yazamaz', async () => {
    const o = await adisyon(1);
    const ilk = (await gonder(o.id, { requestId: KIMLIK })).json.receipt;
    expect((await gonder(o.id, { requestId: KIMLIK })).json.receipt).toMatchObject({ id: ilk.id, status: 'gonderildi' });
    expect(await gonder(o.id, { requestId: 'deneme-gonderim-0002' })).toMatchObject({ status: 409, json: { code: 'okc_pending' } });
    expect(await fisler(o.id)).toHaveLength(1);
  });

  it('bütün hesap cihazda ödenip adisyon kapandıysa yineleme "adisyon kapalı" demez, ödendiğini söyler', async () => {
    const o = await adisyon(1);
    const ilk = (await gonder(o.id, { requestId: KIMLIK })).json.receipt;
    odendi(ilk);
    expect(await gonder(o.id, { requestId: KIMLIK })).toMatchObject({ status: 200, json: { receipt: { id: ilk.id, status: 'tamamlandi' }, order: { status: 'kapali' } } });
  });

  it('gövde değişse de (kasiyer başka kalem ya da tür seçti) ilk gönderimin sonucu öğrenilmeden ikinci sepet gitmez', async () => {
    const o = await adisyon(3);
    const kalem = o.items[0].id;
    const ilk = (await gonder(o.id, { items: [{ itemId: kalem, qty: 1 }], odeme: 'kart', requestId: KIMLIK })).json.receipt;
    odendi(ilk);
    expect((await gonder(o.id, { items: [{ itemId: kalem, qty: 2 }], odeme: 'nakit', requestId: KIMLIK })).json.receipt.id).toBe(ilk.id);
    expect(await fisler(o.id)).toHaveLength(1);
  });

  it('ilk sepet iptal edildiyse yineleme bunu söyler; sonraki basış yeni kimlikle yeni sepettir', async () => {
    const o = await adisyon(1);
    const ilk = (await gonder(o.id, { requestId: KIMLIK })).json.receipt;
    await h.ok('kasa', 'POST', `/okc/receipts/${ilk.id}/cancel`, {});
    expect((await gonder(o.id, { requestId: KIMLIK })).json.receipt).toMatchObject({ id: ilk.id, status: 'silindi' });
    expect((await gonder(o.id, { requestId: 'deneme-gonderim-0003' })).json.receipt).toMatchObject({ status: 'gonderildi' });
  });

  it('kimlik cihaza giden sepette yok, yalnız saklanan sepette; başka adisyonun aynı kimliği karışmaz', async () => {
    const { providerFor } = await import('../server/okc/providers');
    const { randomUUID } = await import('node:crypto');
    const cihaz = providerFor('simulator')!;
    const eski = cihaz.capabilities.transport;
    const giden: string[] = [];
    (cihaz.capabilities as { transport: string }).transport = 'push';
    const casus = vi.spyOn(cihaz, 'send').mockImplementation(async (r) => void giden.push(JSON.stringify(r)));
    try {
      const kimlik = randomUUID();
      const a = await adisyon(1);
      const b = await adisyon(1);
      const fa = (await gonder(a.id, { requestId: kimlik })).json.receipt;
      const fb = (await gonder(b.id, { requestId: kimlik })).json.receipt;
      expect(fa.id).not.toBe(fb.id);
      expect(giden).toHaveLength(2);
      expect(giden.join()).not.toContain(kimlik);
      expect((await h.ok<{ basket: { istek?: string } }[]>('kasa', 'GET', `/okc/orders/${a.id}/receipts`))[0].basket.istek).toBe(kimlik);
    } finally {
      (cihaz.capabilities as { transport: string }).transport = eski;
      casus.mockRestore();
    }
  });

  it('"ödendi" olayı gönderimin kimliğini ve fişin tutarını taşır: ekran kendi sepetini başkasınınkinden ayırır', async () => {
    const olaylar: Omit<LiveEvent, 'seq' | 'at'>[] = [];
    const { bus } = await import('../server/lib/events');
    const dinle = (e: LiveEvent) => void olaylar.push(e);
    bus.on('event', dinle);
    try {
      const o = await adisyon(1);
      odendi((await gonder(o.id, { requestId: KIMLIK })).json.receipt);
      const kimliksiz = await adisyon(1);
      odendi((await gonder(kimliksiz.id, {})).json.receipt);
      const olay = (id: string) => olaylar.find((e) => e.kind === 'okc.paid' && e.orderId === id);
      expect(olay(o.id)).toMatchObject({ istek: KIMLIK, tutar: o.total });
      expect(olay(kimliksiz.id)).toMatchObject({ tutar: o.total });
      expect(olay(kimliksiz.id)).not.toHaveProperty('istek');
    } finally {
      bus.off('event', dinle);
    }
  });

  it('kimliksiz istek (eski ekran) bugünkü gibi çalışır', async () => {
    const o = await adisyon(1);
    expect((await gonder(o.id, {})).status).toBe(200);
    expect(await gonder(o.id, {})).toMatchObject({ status: 409, json: { code: 'okc_pending' } });
  });
});

describe('Gönderimin kimliği (ekran)', () => {
  let n = 0;
  const yeni = () => `kimlik-${++n}`;

  it('sonucu karşılanana dek aynı kimlik: fişi listede görünse de, araya başka adisyon girse de; sonra yenisi', () => {
    expect(gonderimKimligi('a', yeni)).toEqual({ id: 'kimlik-1', yineleme: false });
    expect(gonderimKimligi('a', yeni)).toEqual({ id: 'kimlik-1', yineleme: true });
    expect(gonderimKimligi('b', yeni)).toEqual({ id: 'kimlik-2', yineleme: false });
    expect(gonderimKimligi('a', yeni)).toEqual({ id: 'kimlik-1', yineleme: true });
    gonderimBitti('a');
    expect(gonderimKimligi('a', yeni)).toEqual({ id: 'kimlik-3', yineleme: false });
    expect(bekleyenOku('b').gonderim?.id).toBe('kimlik-2');
    gonderimBitti('a');
    gonderimBitti('b');
  });

  it('K-303 ve K-306 kaydı birbirini silmez; biten gönderimin geç yanıtı yenisine yazılmaz', () => {
    const { id } = gonderimKimligi('a', yeni);
    gonderimYaz('a', id, { belirsizAt: 5 });
    odemeBekliyor('a', { at: 7, istek: { requestId: 'x' } });
    expect(bekleyenOku('a')).toMatchObject({ gonderim: { id, belirsizAt: 5 }, odeme: { at: 7 } });
    odemeBekliyor('a', null);
    expect(bekleyenOku('a').gonderim?.belirsizAt).toBe(5);
    gonderimBitti('a');
    const son = gonderimKimligi('a', yeni);
    gonderimYaz('a', id, { belirsizAt: 9 });
    expect(bekleyenOku('a').gonderim).toEqual({ id: son.id, denemeler: [], belirsizAt: null });
    gonderimBitti('a');
    expect(bekleyenOku('a')).toEqual({ gonderim: null, odeme: null });
  });

  // Sonuç ekranı kasiyere ne kadar para üstü vereceğini söyler: ilk denemenin bilgisiyle yazılırsa yanlış para verilir
  describe('yanıtı kaybolan gönderimin sonuç ekranı', () => {
    const kart = (amount = 24500) => ({ kind: 'kart', methodName: 'Kart', amount, given: null }) as const;
    const nakit = (given: number | null, amount = 24500) => ({ kind: 'nakit', methodName: 'Nakit', amount, given }) as const;
    const cihaz = (kind: string, amount = 24500) => [{ kind, name: kind === 'nakit' ? 'Nakit' : 'Kart', amount }];
    const sonuc = (denemeler: Deneme[], paid: ReturnType<typeof cihaz> | undefined, tutar = 24500, istek?: string) => {
      const { id } = gonderimKimligi('a', yeni);
      for (const d of denemeler) denemeEkle('a', id, d);
      const g = bekleyenOku('a').gonderim;
      gonderimBitti('a');
      return gonderimSonucu(g, { istek: istek ?? id, tutar, paid });
    };

    it.each([
      ['tek deneme, nakit ₺300', [nakit(30000)], 'nakit', 5500],
      ['kart kayboldu, nakit ₺300 verildi', [kart(), nakit(30000)], 'nakit', 5500],
      ['nakit ₺300 kayboldu, ₺250 olarak düzeltildi', [nakit(30000), nakit(25000)], 'nakit', 500],
      ['nakit ₺300 kayboldu, pencere kapanıp açıldı: verilen boş geldi', [nakit(30000), nakit(null)], 'nakit', 5500],
      ['nakit ₺300 kayboldu, kasiyer verileni sildi (tam para)', [nakit(30000), { ...nakit(null), silindi: true }], 'nakit', 0],
      ['nakit denendi, kasaya giden ilk karttı', [kart(), nakit(30000)], 'kart', 0],
      ['kart denendi, kasaya giden ilk nakitti', [nakit(30000), kart()], 'nakit', 5500],
      ['müşteri kart yerine nakit ödedi', [kart()], 'nakit', 0],
    ] as [string, Deneme[], string, number][])('%s', (_ad, denemeler, odenen, paraUstu) => {
      expect(sonuc(denemeler, cihaz(odenen))).toEqual({ change: paraUstu, method: odenen === 'nakit' ? 'Nakit' : 'Kart' });
    });

    it('verilen başka tutar için yazıldıysa para üstü tahmin edilmez; o tutarın verileni varsa o', () => {
      expect(sonuc([kart(), nakit(50000, 49000)], cihaz('nakit'))).toMatchObject({ change: null });
      expect(sonuc([nakit(30000), nakit(50000, 49000)], cihaz('nakit'))).toMatchObject({ change: 5500 });
      expect(sonuc([kart(), nakit(50000, 49000)], cihaz('kart'))).toMatchObject({ change: 0 });
      // Tutar değişince pencere yeniden açıldı: o tutar için verilen yazılmadı, öbürününki tahmin edilmez
      expect(sonuc([nakit(50000, 49000), nakit(null)], cihaz('nakit'))).toMatchObject({ change: null });
    });

    it('cihazın ödemeleri okunamıyorsa (kör kasa) para üstü cihazın fişinden; verilen yazılmadıysa söylenecek bir şey yok', () => {
      expect(sonuc([nakit(30000), kart()], undefined)).toMatchObject({ change: null });
      expect(sonuc([kart()], undefined)).toMatchObject({ change: 0 });
    });

    it('başka ekranın sepeti ya da elle gönderilen sepet bu ekranın tutarıyla yazılmaz', () => {
      expect(sonuc([nakit(30000)], cihaz('kart', 49000), 49000, 'baska-gonderim')).toBeNull();
      expect(sonuc([], cihaz('kart'))).toBeNull();
      expect(gonderimSonucu(null, { tutar: 24500, paid: cihaz('kart') })).toBeNull();
    });

    it('biten gönderimin geç denemesi yazılmaz', () => {
      const { id } = gonderimKimligi('a', yeni);
      gonderimBitti('a');
      denemeEkle('a', id, kart());
      expect(bekleyenOku('a').gonderim).toBeNull();
    });
  });

  it('kimlik yalnız "cihaza gitmedi" kesinse bırakılır', () => {
    for (const [status, code, beklenen] of [
      [0, 'network', false],
      [401, 'unauthorized', false],
      [403, 'forbidden', false],
      [429, null, false],
      [500, 'internal', false],
      [502, null, false],
      [502, 'okc_unknown', false],
      [502, 'pavo_send', true],
      [502, 'okc_send', true],
      [400, 'okc_kisim', true],
      [409, 'okc_pending', true],
    ] as const)
      expect([status, code, gonderilmedi({ status, code })]).toEqual([status, code, beklenen]);
  });

  it('cihaza her gönderim yolu kimlik taşır', async () => {
    const { readFileSync } = await import('node:fs');
    for (const f of ['src/pages/order/PaymentModal.tsx', 'src/pages/order/OkcPanel.tsx', 'src/lib/kasa-asistan.ts']) {
      const satirlar = readFileSync(f, 'utf8').split('\n').filter((x) => x.includes('/send`,'));
      expect(satirlar.length).toBeGreaterThan(0);
      for (const s of satirlar) expect(s).toMatch(/\brequestId\b/);
    }
  });
});

/**
 * Asistan ödeme penceresinin deposunu paylaşır: yanıtı kaybolan gönderim ya da ödeme orada kimliğiyle durur, asistan onu
 * kendisi yinelemez (sesle "yeniden dene" ikinci sepet olmasın); kişi ödeme penceresinde aynı kimlikle sonucunu öğrenir
 */
describe('Asistanın ödemesi: yanıtı kaybolan istek', () => {
  class Hata extends Error {
    constructor(
      readonly status: number,
      readonly code: string | null,
      m: string,
    ) {
      super(m);
    }
  }
  /** `kaybet`: istek kasaya ulaşır ve işlenir ama yanıtı düşer. `once`: istek kasaya hiç ulaşmadan ne olsun */
  async function asistan(auto = true) {
    const b = await h.ok<BootstrapDTO>('kasa', 'GET', '/bootstrap');
    const boot: BootstrapDTO = { ...b, integrations: { ...b.integrations, okc: { ...b.integrations.okc, provider: 'simulator', mode: 'anlik', auto } } };
    const durum = { kaybet: false, hata: null as Hata | null, sorulan: 0, giden: [] as { yol: string; govde: Record<string, unknown> }[] };
    const istek = async <T,>(method: string, yol: string, govde?: unknown): Promise<T> => {
      const r = await h.call<T & { error?: string; code?: string }>('kasa', method, yol, govde);
      if (r.status !== 200) throw new Hata(r.status, r.json.code ?? null, r.json.error ?? '');
      return r.json;
    };
    const o: AsistanOrtami = {
      boot: () => boot,
      can: (p) => boot.me.permissions.includes(p),
      get: (y) => istek('GET', y),
      post: async <T,>(yol: string, govde?: unknown): Promise<T> => {
        const para = /\/(send|payments)$/.test(yol);
        if (para) durum.giden.push({ yol, govde: govde as Record<string, unknown> });
        if (para && durum.hata) throw durum.hata;
        const r = await istek<T>('POST', yol, govde ?? {});
        if (para && durum.kaybet) throw new Hata(0, 'network', 'yanıt gelmedi');
        return r;
      },
      yetkiliyle: async (fn) => fn(),
      // Asistanın iki aşamalı sorusu her ödemede vardır; sayılan ödeme penceresinin kendi onayı (telefondan yemek kartı)
      sor: async ({ ask }) => (ask && durum.sorulan++, true),
      geriSayim: async () => true,
      teyit: async () => true,
      koruma: { ...asistanKorumasi(sozDefteri()), paraHakki: () => true, sozdeGecer: () => true },
      bekleyenKalem: () => false,
      isSirada: () => false,
      yazdir: () => {},
      nushaBurada: () => false,
      ac: () => {},
      tazele: () => {},
      istekKimligi: newRequestId,
      hataMetni: (e) => (e instanceof Error ? e.message : String(e)),
      hataKodu: (e) => (e instanceof Hata ? e.code : null),
      hataDurumu: (e) => (e instanceof Hata ? e.status : null),
      simdi: Date.now,
    };
    return { o, durum };
  }
  const ode = (o: AsistanOrtami, no: number, tur = 'kredi kartı') => aracCalistir(o, 'kasa_adisyonu_ode', { adisyon: `#${no}`, odeme_turu: tur });
  /** "Ödeme alınmadı" denmez: ne karta ne ajana */
  const belirsizMi = (r: AracCalismasi) => {
    expect(r.ajana).toMatchObject({ tamam: false, belirsiz: true });
    expect(r.kart).toMatchObject({ ton: 'bekliyor', baslik: { anahtar: 'asistan.kart.odemeBelirsiz' }, ac: { tur: 'odeme' } });
    expect(JSON.stringify(r)).not.toMatch(/asistan\.kart\.(odemeYok|satisAcik|adisyonAcik)|açık kaldı|alınmadı/);
  };

  it('cihazda alınmış tutar elle işlenmeyi bekliyorsa (K-301) asistan para istemez, ödeme ekranına gönderir', async () => {
    const { o, durum } = await asistan();
    const a = await adisyon(1);
    const f = (await gonder(a.id, {})).json.receipt;
    await h.ok('kasa', 'POST', `/okc/receipts/${f.id}/cancel`, {});
    odendi(f);
    await h.ok('mudur', 'POST', `/okc/para-uyarilari/${f.id}/onay`, {});
    expect((await h.ok<OrderDTO>('kasa', 'GET', `/orders/${a.id}`)).elle).toMatchObject({ tutar: a.total });
    for (const tur of ['kredi kartı', 'nakit']) expect(await ode(o, a.no, tur)).toMatchObject({ ajana: { tamam: false }, kart: { ac: { tur: 'odeme' } } });
    expect([durum.giden.length, durum.sorulan]).toEqual([0, 0]);
  });

  it('cihaza gidip yanıtı kaybolan satış: tek sepet; asistan yinelemez, başka tür de almaz; pencerenin "Yeniden dene"si aynı kimlikle sonucu bulur', async () => {
    const { o, durum } = await asistan();
    durum.kaybet = true;
    const a = await adisyon(1);
    const r = await ode(o, a.no);
    belirsizMi(r);
    expect(JSON.stringify(r)).toContain('K-303');
    const suren = bekleyenOku(a.id).gonderim!;
    expect(suren).toMatchObject({ id: durum.giden[0].govde.requestId, belirsizAt: expect.any(Number), denemeler: [{ kind: 'kart', amount: a.total, given: null }] });
    const [ilk] = await fisler(a.id);
    // Cihaz ödemeyi almadan sepeti kaldırmadı; kasiyer sesle yeniden denese de, türü değiştirse de hiçbir para isteği gitmez
    durum.kaybet = false;
    for (const tur of ['kredi kartı', 'nakit']) expect((await ode(o, a.no, tur)).ajana.tamam).toBe(false);
    expect(durum.giden).toHaveLength(1);
    expect(await fisler(a.id)).toHaveLength(1);
    // Ödeme penceresi: aynı depo, aynı kimlik
    const { id, yineleme } = gonderimKimligi(a.id);
    expect([id, yineleme]).toEqual([suren.id, true]);
    odendi(ilk);
    expect((await gonder(a.id, { requestId: id, odeme: 'kart' })).json).toMatchObject({ receipt: { id: ilk.id, status: 'tamamlandi' }, order: { status: 'kapali', paid: a.total } });
    expect(await fisler(a.id)).toHaveLength(1);
    gonderimBitti(a.id);
  });

  it('istek kasaya hiç ulaşmadıysa da asistan kendisi yeniden göndermez, onay sormaz; kişi pencereden gönderir', async () => {
    const { o, durum } = await asistan();
    durum.hata = new Hata(0, 'network', 'ulaşılamadı');
    const a = await adisyon(1);
    belirsizMi(await ode(o, a.no));
    expect(await fisler(a.id)).toEqual([]);
    durum.hata = null;
    durum.sorulan = 0;
    for (const tur of ['kredi kartı', 'nakit', 'multinet']) belirsizMi(await ode(o, a.no, tur));
    expect([durum.giden.length, durum.sorulan]).toEqual([1, 0]);
    expect((await h.ok<OrderDTO>('kasa', 'GET', `/orders/${a.id}`)).paid).toBe(0);
    gonderimBitti(a.id);
  });

  it('kasa programı yarıda kaldıysa (500) sonuç bilinmez; kesin retse kimlik bırakılır, sonraki deneme gider', async () => {
    const { o, durum } = await asistan();
    durum.hata = new Hata(500, 'internal', 'İşlem tamamlanamadı. (K-900)');
    const a = await adisyon(1);
    belirsizMi(await ode(o, a.no));
    durum.giden.length = 0;
    belirsizMi(await ode(o, a.no));
    expect(durum.giden).toEqual([]);
    gonderimBitti(a.id);
    durum.hata = new Hata(502, 'okc_send', 'Cihaz sepeti almadı');
    expect((await ode(o, a.no)).ajana).toMatchObject({ tamam: false, hata: expect.stringContaining('Cihaz sepeti almadı') });
    expect(bekleyenOku(a.id).gonderim).toBeNull();
    durum.hata = null;
    expect((await ode(o, a.no)).ajana).toMatchObject({ tamam: true, durum: expect.stringContaining('yazarkasaya gönderildi') });
    // Yanıtı gelen gönderimi kasa bilir: kimlik ekranda beklemez, bekleyen sepeti sunucu korur
    expect(bekleyenOku(a.id).gonderim).toBeNull();
    expect(new Set(durum.giden.map((x) => x.govde.requestId)).size).toBe(2);
  });

  it('sonucu belli olan gönderim (cihazda vazgeçildi) yeni denemeyi engellemez, yenisi yeni kimlikle gider', async () => {
    const { o, durum } = await asistan();
    durum.kaybet = true;
    const a = await adisyon(2);
    belirsizMi(await ode(o, a.no));
    const [ilk] = await fisler(a.id);
    servis.applyResult(ilk.id, { status: 'cancelled', payments: [], zNo: null, receiptNo: null } as never, 'simulator');
    expect((await fisler(a.id))[0].status).toBe('iptal');
    durum.kaybet = false;
    expect((await ode(o, a.no)).ajana).toMatchObject({ tamam: true });
    const iki = await fisler(a.id);
    expect(iki.map((f) => f.status).sort()).toEqual(['gonderildi', 'iptal']);
  });

  it('kasaya yazılan ödemenin yanıtı kaybolduysa (K-306) istek pencereye kimliğiyle kalır: yineleme ikinci kez yazmaz', async () => {
    const { o, durum } = await asistan(false);
    durum.kaybet = true;
    const a = await adisyon(1);
    const r = await ode(o, a.no, 'nakit');
    belirsizMi(r);
    expect(JSON.stringify(r)).toContain('K-306');
    expect(await h.ok<OrderDTO>('kasa', 'GET', `/orders/${a.id}`)).toMatchObject({ status: 'kapali', paid: a.total });
    const istek = bekleyenOku(a.id).odeme!.istek as { govde: Record<string, unknown>; tip: number; refGovdesi: () => object };
    expect(istek).toMatchObject({ tip: 0, govde: JSON.parse(JSON.stringify(durum.giden[0].govde)) });
    expect(istek.refGovdesi()).toEqual({});
    await h.ok('kasa', 'POST', `/orders/${a.id}/payments`, istek.govde);
    // Kör kasada kapanan adisyonun ödemeleri kasiyere gelmez: patron sayar
    const son = await h.ok<OrderDTO>('patron', 'GET', `/orders/${a.id}`);
    expect([son.paid, son.payments.length]).toEqual([a.total, 1]);
    odemeBekliyor(a.id, null);
  });

  it('sonucu bilinmeyen ödeme varken asistan o adisyondan ödeme almaz', async () => {
    const { o, durum } = await asistan(false);
    durum.hata = new Hata(0, 'network', 'ulaşılamadı');
    const a = await adisyon(1);
    belirsizMi(await ode(o, a.no, 'nakit'));
    durum.hata = null;
    belirsizMi(await ode(o, a.no, 'kredi kartı'));
    expect(durum.giden).toHaveLength(1);
    odemeBekliyor(a.id, null);
    expect((await ode(o, a.no, 'nakit')).ajana).toMatchObject({ tamam: true });
  });
});
