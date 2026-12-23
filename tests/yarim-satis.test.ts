import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { BekleyenSatisDTO, OrderDTO } from '@shared/types';

/**
 * Yarım kalan satış gözden kaybolmaz: mağazada "Satış" bu cihazın ekrandaki satışına döner (src/lib/counter.ts), boş, kapanmış,
 * bekleyen, başka günün ya da okunamayan satışta yeni satış açılır. "Yeni satış"ın yeniden kullandığı boş satış ayrı tutulur.
 */
class Depo {
  m = new Map<string, string>();
  getItem = (k: string) => this.m.get(k) ?? null;
  setItem = (k: string, v: string) => void this.m.set(k, v);
  removeItem = (k: string) => void this.m.delete(k);
}
const { get, post } = vi.hoisted(() => ({ get: vi.fn(), post: vi.fn() }));
vi.mock('../src/lib/api', () => ({ get, post, getToken: () => 'anahtar', sessionEnded: () => undefined }));

const GUN = 'gun1';
const satis = (ek: Partial<OrderDTO> = {}) =>
  ({ id: 's1', dayId: GUN, no: 7, type: 'tezgah', status: 'acik', source: 'pos', items: [{ voided: false }], payments: [], ...ek }) as unknown as OrderDTO;

let oturum: Depo;
let cihaz: Depo;
let c: typeof import('../src/lib/counter');
beforeEach(async () => {
  oturum = new Depo();
  cihaz = new Depo();
  vi.stubGlobal('sessionStorage', oturum);
  vi.stubGlobal('localStorage', cihaz);
  get.mockReset();
  post.mockReset();
  c = await import('../src/lib/counter');
});
afterEach(() => vi.unstubAllGlobals());

describe('surenSatis', () => {
  it('kayıt yoksa istek atmaz', async () => {
    expect(await c.surenSatis(GUN)).toBeNull();
    expect(get).not.toHaveBeenCalled();
  });
  it('ürünlü satışa döner; sekmenin kaydı öncelikli, tarayıcı yeniden açılınca cihazınki', async () => {
    c.ekrandakiSatisiYaz('s1');
    cihaz.setItem('asilpos.counterDraft', 'öbür-sekme');
    get.mockResolvedValue(satis());
    expect((await c.surenSatis(GUN))?.id).toBe('s1');
    expect(get).toHaveBeenLastCalledWith('/orders/s1');
    oturum.m.clear();
    await c.surenSatis(GUN);
    expect(get).toHaveBeenLastCalledWith(`/orders/${encodeURIComponent('öbür-sekme')}`);
  });
  it('ödemesi yarım kalmış, satırları silinmiş satışa da döner', async () => {
    c.ekrandakiSatisiYaz('s1');
    get.mockResolvedValue(satis({ items: [{ voided: true }], payments: [{ refundedAt: null }] } as never));
    expect(await c.surenSatis(GUN)).not.toBeNull();
  });
  it.each([
    ['kapanmış', { status: 'kapali' }],
    ['iptal', { status: 'iptal' }],
    ['tezgâh değil', { type: 'gelal' }],
    ['sitenin siparişi', { source: 'laffogato' }],
    ['başka günün', { dayId: 'dun' }],
    ['bekleyen', { bekletme: { parkedAt: 1, parkedBy: null, label: null } }],
    ['boş', { items: [] }],
    ['satırı silinmiş, ödemesi geri verilmiş', { items: [{ voided: true }], payments: [{ refundedAt: 5 }] }],
  ])('%s satışa dönmez', async (_ad, ek) => {
    c.ekrandakiSatisiYaz('s1');
    get.mockResolvedValue(satis(ek as never));
    expect(await c.surenSatis(GUN)).toBeNull();
  });
  it('okunamayan satışta (hata) ve depolama kapalıyken null', async () => {
    c.ekrandakiSatisiYaz('s1');
    get.mockRejectedValue(new Error('404'));
    expect(await c.surenSatis(GUN)).toBeNull();
    vi.stubGlobal('sessionStorage', undefined);
    vi.stubGlobal('localStorage', undefined);
    expect(await c.surenSatis(GUN)).toBeNull();
  });
});

describe('ekrandakiSatisiUnut', () => {
  const kayit = () => [oturum.getItem('asilpos.counterDraft'), cihaz.getItem('asilpos.counterDraft')];
  it('bekletilen ya da başka kasaya geçen satışa "Satış" dönmez, sunucuda açık görünse de; yeniden yazılınca döner', async () => {
    c.ekrandakiSatisiYaz('s1');
    c.ekrandakiSatisiUnut('s1');
    get.mockResolvedValue(satis());
    expect(await c.surenSatis(GUN)).toBeNull();
    expect(get).not.toHaveBeenCalled();
    c.ekrandakiSatisiYaz('s1');
    expect((await c.surenSatis(GUN))?.id).toBe('s1');
  });
  it('yalnız o satışın kaydı silinir: başka satışın ve öbür sekmenin kaydı kalır, bu sekme öbürünün satışına geçmez', async () => {
    c.ekrandakiSatisiYaz('s2');
    c.ekrandakiSatisiUnut('s1');
    expect(kayit()).toEqual(['s2', 's2']);
    c.ekrandakiSatisiYaz('s1');
    cihaz.setItem('asilpos.counterDraft', 'öbür-sekme');
    c.ekrandakiSatisiUnut('s1');
    expect(cihaz.getItem('asilpos.counterDraft')).toBe('öbür-sekme');
    get.mockResolvedValue(satis({ id: 'öbür-sekme' }));
    expect(await c.surenSatis(GUN)).toBeNull();
  });
  it('depolama kapalıyken hata vermez', () => {
    vi.stubGlobal('sessionStorage', undefined);
    vi.stubGlobal('localStorage', undefined);
    expect(() => c.ekrandakiSatisiUnut('s1')).not.toThrow();
  });
  it('satış başka kasada bekletilince cihaz başka ekrandayken de unutur; öbür olaylar kaydı değiştirmez', async () => {
    const { startLive, stopLive } = await import('../src/lib/live');
    const olay = (kind: string, orderId: string) => `event: live\ndata: ${JSON.stringify({ topic: 'orders', kind, orderId })}\n\n`;
    let akis!: ReadableStreamDefaultController<Uint8Array>;
    vi.stubGlobal('fetch', async () => new Response(new ReadableStream<Uint8Array>({ start: (k) => void (akis = k) })));
    c.ekrandakiSatisiYaz('s1');
    startLive({ invalidateQueries: async () => undefined } as never);
    try {
      await vi.waitFor(() => expect(akis).toBeDefined());
      const yolla = async (metin: string) => {
        akis.enqueue(new TextEncoder().encode(metin));
        await new Promise((r) => setTimeout(r, 20));
      };
      await yolla(olay('order.items', 's1') + olay('order.parked', 's2') + olay('order.recalled', 's1'));
      expect(kayit()).toEqual(['s1', 's1']);
      await yolla(olay('order.parked', 's1'));
      expect(oturum.getItem('asilpos.counterDraft')).toBeFalsy();
      expect(cihaz.getItem('asilpos.counterDraft')).toBeNull();
    } finally {
      stopLive();
    }
  });
});

describe('openCounterSale', () => {
  it('açılan satış iki depoya da yazılır; başka satış ekrana gelse de sıradaki "Yeni satış" bu sekmenin boş satışını önerir', async () => {
    post.mockResolvedValueOnce(satis({ id: 'bos' }));
    await c.openCounterSale();
    expect(post).toHaveBeenLastCalledWith('/orders', { type: 'tezgah' });
    expect([oturum.getItem('asilpos.counterDraft'), cihaz.getItem('asilpos.counterDraft')]).toEqual(['bos', 'bos']);
    c.ekrandakiSatisiYaz('cagrilan');
    post.mockResolvedValueOnce(satis({ id: 'bos' }));
    await c.openCounterSale();
    expect(post).toHaveBeenLastCalledWith('/orders', { type: 'tezgah', reuse: 'bos' });
  });
});

describe('ekranlar', () => {
  const src = (p: string) => readFileSync(join(__dirname, '..', p), 'utf8');
  it('yalnız mağazanın "Satış" girişi yarım satışa döner; "Yeni satış" yolları hep yeni satış açar', () => {
    expect(src('src/pages/CounterSalePage.tsx')).toContain('(magaza ? surenSatis(gunId).then((o) => o ?? openCounterSale()) : openCounterSale())');
    for (const p of ['src/pages/FloorPage.tsx', 'src/pages/order/OrderPage.tsx', 'src/pages/order/perakende/PerakendeSatis.tsx']) expect(src(p), p).not.toContain('surenSatis(');
  });
  it('satış ekranı kaydı satış burada düzenlenirken yazar, bekleyen ya da başka kasadaki satışta siler', () => {
    expect(src('src/pages/order/perakende/PerakendeSatis.tsx')).toMatch(/if \(donulecek\) ekrandakiSatisiYaz\(id\);\s*else if \(kilitli\) ekrandakiSatisiUnut\(id\);\s*\}, \[donulecek, kilitli, id\]\);/);
  });
  it('liste: ekrandaki satış girmez; yanıtı kaybolan geri çağırmanın satışı yarım görünse de bekletilmiş kalır', async () => {
    // Yol değişkenle: testlerin tsconfig'i JSX derlemez
    const yol = join(__dirname, '..', 'src/pages/order/perakende/BekleyenSatislar.tsx');
    const { ekliListe } = (await import(/* @vite-ignore */ yol)) as { ekliListe: (liste: BekleyenSatisDTO[] | undefined, alinan: BekleyenSatisDTO | null, ekrandaki: string | null) => BekleyenSatisDTO[] };
    const x = (id: string, yarim?: true) => ({ id, ...(yarim ? { yarim } : {}) }) as BekleyenSatisDTO;
    expect(ekliListe([x('a'), x('b', true), x('c', true)], null, 'b').map((r) => r.id)).toEqual(['a', 'c']);
    expect(ekliListe([x('a'), x('b', true)], x('b'), 'c')).toEqual([x('a'), x('b')]);
    expect(ekliListe(undefined, null, 'b')).toEqual([]);
  });
});
