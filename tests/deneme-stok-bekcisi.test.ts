import { existsSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { eq, sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { cevir } from '@shared/dil';
import type { DenemeStatusDTO, OrderDTO } from '@shared/types';
import type { AuthUser } from '../server/lib/auth';
import { sunucuMetni } from '../src/lib/sunucu-metni';
import { type Harness, PINS, startApp } from './harness';

/**
 * Deneme biterken mağazanın sayımı ve stoğu korunur (server/services/deneme.ts, server/services/stok.ts `korunacakStok`):
 *
 * - Mağaza stoğu açıkken ya da panelden belge uygulanmışken (stok sonradan kapatılsa da) eski sayfanın isteği ("Denemeyi
 *   bitir" ve "Geçişi tamamla") 409 `sayfa_eski`: yedek alınmaz, hiçbir tablo değişmez. Denetim silmenin işleminde de yapılır.
 * - Sayım uygulanmışsa stok hareketi olan gün (satışı ya da iadesi) panel devri bilmeden silinmez; stok hareketi olmayan gün silinir.
 * - Kurulum modunu kapatmak stok tablolarına dokunmaz, eski istek yine reddedilir.
 * - Kafede ve stoğu kapalı mağazada yanıtta yeni alan yok, deneme bugünkü gibi biter.
 */

const KE_VERGI = { varsayilan: 'B', kodlar: [{ kod: 'B', oran: 16 }, { kod: 'C', oran: 0 }, { kod: 'A', oran: 0, muaf: true }] };
const STOKLU = { v: 1, ulke: 'KE', isTuru: 'perakende', sektor: 'ev_yasam', paraBirimi: 'KES', yerel: 'en-KE', kesir: 0, dil: 'en', vergi: KE_VERGI, ozellikler: ['barkod', 'mobilpara', 'stok', 'iade'] } as const;
const STOKSUZ = { ...STOKLU, ozellikler: ['barkod', 'mobilpara', 'iade'] } as const;

const YENI_PIN = '482915';
const BITIR = '/admin/deneme/bitir';
const RET_TR = cevir('tr', 'hata.sayfa_eski');
/** Kasa panele bağlı değil: gün silmenin düzeltmesini alacak panel yok */
const GUN_TR = cevir('tr', 'hata.panel_eski');

let h: Harness;
let client: typeof import('../server/db/client');
let deneme: typeof import('../server/services/deneme');
const ids = { havlu: '', kurulum: '' };

beforeAll(async () => {
  h = await startApp();
  client = await import('../server/db/client');
  deneme = await import('../server/services/deneme');
}, 60_000);
afterAll(() => h?.cleanup());

type Gun = { id: string; date: string };
interface Denetim {
  date: string;
  block: string | null;
  blockCode?: string;
}

/** Bütün tabloların bütün satırları (oturumun son görülme anı dışında) ve yedek klasörü */
function goruntu() {
  const tablolar = client.db.all<{ name: string }>(sql`select name from sqlite_master where type = 'table' and name not like 'sqlite_%' and name <> 'sessions' order by name`);
  const klasor = join(process.env.ASILPOS_DATA_DIR!, 'backups');
  return {
    satirlar: Object.fromEntries(tablolar.map(({ name }) => [name, client.db.all(sql`select * from ${sql.identifier(name)}`)])),
    yedekler: existsSync(klasor) ? readdirSync(klasor).sort() : [],
  };
}
const stokTablolari = () => {
  const { db, schema } = client;
  return [schema.stockMoves, schema.stockBalances, schema.stockLocationBalances, schema.stockDocsApplied].map((t) => db.select().from(t).all());
};
const patron = (): AuthUser => {
  const u = client.db.select().from(client.schema.users).all().find((x) => x.role === 'patron')!;
  return { id: u.id, name: u.name, role: 'patron' } as AuthUser;
};
const durum = () => h.ok<DenemeStatusDTO>('patron', 'GET', '/admin/deneme');
const bitir = (govde: Record<string, unknown> = {}) => h.call<{ code: string; error: string; anahtar?: string; already?: boolean }>('patron', 'POST', BITIR, { pin: PINS.patron, newPin: YENI_PIN, ...govde });

async function profiliKur(p: unknown) {
  const { profilHaber } = await import('../server/sync/panel-profil');
  expect(['uygulandi', 'ayni']).toContain(profilHaber(p));
  for (const [who, pin] of Object.entries(PINS)) await h.login(who, pin);
}
async function satis(productId: string, qty = 1) {
  const o = await h.ok<OrderDTO>('kasa', 'POST', '/orders', { type: 'tezgah' });
  const k = await h.ok<OrderDTO>('kasa', 'POST', `/orders/${o.id}/items`, { items: [{ productId, qty }] });
  await h.ok('kasa', 'POST', `/orders/${o.id}/payments`, { methodId: h.boot.paymentMethods.find((m) => m.kind === 'nakit')!.id, amount: k.total });
  return k;
}
const gunAc = () => h.ok('kasa', 'POST', '/cash/day/open', { openingCash: 0 });
async function gunKapat(): Promise<Gun> {
  const x = await h.ok<{ day: Gun; summary: { expectedCash: number } }>('mudur', 'GET', '/cash/day');
  await h.ok('mudur', 'POST', '/cash/day/close', { countedCash: x.summary.expectedCash });
  return x.day;
}
/** Kapanan günü geçmişe alır: aynı iş gününde yeni gün açılabilsin */
function geriAl(g: Gun, date: string): Gun {
  client.db.update(client.schema.businessDays).set({ date }).where(eq(client.schema.businessDays.id, g.id)).run();
  return { ...g, date };
}
const denetle = (g: Gun) => h.ok<Denetim>('patron', 'GET', `/cash/days/${g.id}/delete`);
const sil = (g: Gun) => h.call<{ code: string; error: string }>('patron', 'POST', `/cash/days/${g.id}/delete`, { confirmDate: g.date });
const belge = (panelDocId: number, kind: 'sayim' | 'mal_kabul') => client.db.insert(client.schema.stockDocsApplied).values({ panelDocId, kind, isaret: 1, appliedAt: Date.now(), egitim: true }).run();
/** Reddin ardından hiçbir satır ve hiçbir yedek değişmedi */
async function retVeAyni(istek: () => Promise<{ status: number; json: { code: string; error: string } }>, code: 'sayfa_eski' | 'panel_eski' | 'stok_kapali' = 'sayfa_eski') {
  const once = goruntu();
  const r = await istek();
  expect([r.status, r.json.code, r.json.error]).toEqual([409, code, cevir('tr', `hata.${code}`)]);
  expect(goruntu()).toEqual(once);
  return r;
}

describe('kafe ve stoğu kapalı mağaza: yeni alan ve engel yok', () => {
  it('kafe: durumda ve gün denetiminde alan yok, gün silinir', async () => {
    await gunAc();
    await satis(h.boot.products.find((p) => p.name === 'Latte')!.id);
    const g = await gunKapat();
    expect('bitirilemez' in (await durum())).toBe(false);
    const d = await denetle(g);
    expect(d.block).toBeNull();
    expect('blockCode' in d).toBe(false);
    expect((await sil(g)).status).toBe(200);
  });

  it('stoğu kapalı mağaza: durumda alan yok', async () => {
    await profiliKur(STOKSUZ);
    expect('bitirilemez' in (await durum())).toBe(false);
  });
});

describe('stoğu açık mağaza', () => {
  let satisli: Gun;
  let bos: Gun;
  let iadeli: Gun;

  beforeAll(async () => {
    await profiliKur(STOKLU);
    const kat = client.db.select().from(client.schema.categories).all().find((k) => !k.extSource)!.id;
    const yeni = async (body: Record<string, unknown>) => (await h.ok<{ id: string }>('patron', 'POST', '/admin/products', { categoryId: kat, kdvRate: 16, price: 150000, ...body })).id;
    ids.havlu = await yeni({ name: 'Bath Towel' });
    ids.kurulum = await yeni({ name: 'Home delivery', isService: true });
    await h.ok('kasa', 'POST', '/customers', { name: 'Örnek Müşteri' });
    await gunAc();
    await satis(ids.havlu, 2);
  });

  it('gün açıkken de belge yokken de reddedilir: müşteriler dahil hiçbir satır değişmez, yedek alınmaz', async () => {
    expect(client.db.select().from(client.schema.stockDocsApplied).all()).toEqual([]);
    expect(await durum()).toMatchObject({ bitirilemez: 'stok_korunuyor', dayOpen: true, finalizeOnly: false });
    // Boşuna gün sonu istenmez: neden açık günden önce söylenir
    const r = await retVeAyni(() => bitir());
    // Şube İngilizce: yanıt sözlük anahtarını taşır, ekran kendi dilinde yazar
    expect(r.json).toMatchObject({ anahtar: 'hata.sayfa_eski' });
    satisli = geriAl(await gunKapat(), '2026-12-01');
    await retVeAyni(() => bitir());
    // Eski sayfa yeni PIN'i sormadan da gönderebilir: yine aynı yanıt
    await retVeAyni(() => bitir({ newPin: undefined }));
  });

  it('yanlış PIN yine PIN hatasıdır; bitirme yalnız patronun', async () => {
    expect((await bitir({ pin: '0000' })).json.code).toBe('pin_invalid');
    expect((await h.call('mudur', 'POST', BITIR, { pin: PINS.mudur, newPin: YENI_PIN })).status).toBe(403);
  });

  it('silme servisi doğrudan çağrılınca da reddeder', () => {
    const once = goruntu();
    expect(() => deneme.checkFinish(patron(), { newPin: YENI_PIN })).toThrow(RET_TR);
    expect(() => deneme.finishDeneme(patron(), { newPin: YENI_PIN }, 'yedek.db')).toThrow(RET_TR);
    expect(goruntu()).toEqual(once);
  });

  it('sayım uygulanmadıkça (yalnız mal kabul) stok hareketi olan gün silinebilir görünür', async () => {
    belge(1, 'mal_kabul');
    expect((await denetle(satisli)).block).toBeNull();
  });

  it('sayım uygulanınca satışı olan gün silinmez: denetim nedeni, silme aynı reddi verir, hiçbir satır değişmez', async () => {
    belge(2, 'sayim');
    expect(await denetle(satisli)).toMatchObject({ block: GUN_TR, blockCode: 'panel_eski' });
    // Gün silme penceresi nedeni ekranın dilinde yazar (src/pages/cash/DeleteTrialDay.tsx)
    expect([sunucuMetni('en', GUN_TR), sunucuMetni('tr', GUN_TR)]).toEqual([cevir('en', 'hata.panel_eski'), GUN_TR]);
    await retVeAyni(() => sil(satisli), 'panel_eski');
    const once = goruntu();
    expect(() => deneme.deleteTrialDay(patron(), { dayId: satisli.id, confirmDate: satisli.date }, 'yedek.db')).toThrow(GUN_TR);
    expect(goruntu()).toEqual(once);
    // Yanlış tarih bugünkü gibi önce söylenir
    expect((await sil({ ...satisli, date: '1999-01-01' })).json.code).toBe('confirm_mismatch');
  });

  it('yalnız iadesi stok hareketi yazmış gün de silinmez', async () => {
    await gunAc();
    iadeli = geriAl(await gunKapat(), '2026-12-02');
    expect((await denetle(iadeli)).block).toBeNull();
    const { db, schema } = client;
    const o = db.select().from(schema.orders).all().find((x) => x.dayId === satisli.id)!;
    db.insert(schema.returns)
      .values({ id: 'IADE1', no: 1, dayId: iadeli.id, orderId: o.id, orderDayId: satisli.id, userId: patron().id, reason: 'Örnek', total: 0, createdAt: Date.now() })
      .run();
    expect((await denetle(iadeli)).block).toBeNull();
    db.insert(schema.stockMoves).values({ productId: ids.havlu, qty: 1, type: 'iade', ref: 'IADE1', at: Date.now(), userId: null }).run();
    expect(await denetle(iadeli)).toMatchObject({ block: GUN_TR, blockCode: 'panel_eski' });
    await retVeAyni(() => sil(iadeli), 'panel_eski');
  });

  it('stok hareketi olmayan gün (yalnız hizmet satışı) sayımdan sonra da silinir; stok aynı kalır', async () => {
    await gunAc();
    await satis(ids.kurulum);
    bos = geriAl(await gunKapat(), '2026-12-03');
    const once = stokTablolari();
    expect((await denetle(bos)).block).toBeNull();
    expect((await sil(bos)).status).toBe(200);
    expect(stokTablolari()).toEqual(once);
  });

  it('gerçek gün varken "Geçişi tamamla" da reddedilir (gerçek görünen günleri silme seçeneğiyle de)', async () => {
    const D = client.schema.businessDays;
    client.db.update(D).set({ trainingDay: false }).where(eq(D.id, satisli.id)).run();
    expect(await durum()).toMatchObject({ finalizeOnly: true, bitirilemez: 'stok_korunuyor' });
    await retVeAyni(() => bitir());
    await retVeAyni(() => bitir({ purgeReal: true }));
    const once = goruntu();
    expect(() => deneme.finishDeneme(patron(), { newPin: YENI_PIN, purgeReal: true }, 'yedek.db')).toThrow(RET_TR);
    expect(goruntu()).toEqual(once);
    client.db.update(D).set({ trainingDay: true }).where(eq(D.id, satisli.id)).run();
  });

  it('kurulum modunu kapatmak stok, belge ve satışlara dokunmaz; bitirme yine reddedilir', async () => {
    const once = [...stokTablolari(), client.db.select().from(client.schema.orders).all()];
    await h.ok('patron', 'PUT', '/admin/settings', { demoMode: false });
    expect([...stokTablolari(), client.db.select().from(client.schema.orders).all()]).toEqual(once);
    await retVeAyni(() => bitir());
    await h.ok('patron', 'PUT', '/admin/settings', { demoMode: true });
  });

  it('stok sonradan kapatılsa da uygulanmış belge varken reddedilir', async () => {
    await profiliKur(STOKSUZ);
    expect(await durum()).toMatchObject({ bitirilemez: 'stok_korunuyor' });
    await retVeAyni(() => bitir());
    await retVeAyni(() => sil(iadeli), 'stok_kapali');
  });

  it('ön denetimden sonra belge uygulanırsa silmenin işlemi reddeder', () => {
    const { db, schema } = client;
    db.delete(schema.stockDocsApplied).run();
    expect(deneme.checkFinish(patron(), { newPin: YENI_PIN })).toEqual({ already: false });
    belge(3, 'mal_kabul');
    const once = goruntu();
    expect(() => deneme.finishDeneme(patron(), { newPin: YENI_PIN }, 'yedek.db')).toThrow(RET_TR);
    expect(goruntu()).toEqual(once);
    db.delete(schema.stockDocsApplied).run();
  });

  it('stoğu kapalı ve belgesiz mağaza denemeyi bugünkü gibi bitirir; ikinci istek hiçbir şey silmez', async () => {
    expect('bitirilemez' in (await durum())).toBe(false);
    const r = await bitir();
    expect([r.status, r.json.already]).toEqual([200, false]);
    expect(client.db.select().from(client.schema.orders).all()).toEqual([]);
    await h.login('patron', YENI_PIN);
    // Gerçek kullanımda stok açılıp belge uygulanınca da yanıt "zaten başladı"
    belge(4, 'sayim');
    const once = goruntu();
    const tekrar = await bitir({ pin: YENI_PIN, newPin: undefined });
    expect([tekrar.status, tekrar.json.already]).toEqual([200, true]);
    expect(goruntu()).toEqual(once);
  });
});
