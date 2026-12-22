import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { en, tr } from '@shared/dil';
import type { MeDTO } from '@shared/types';
import { ALAN_ADI } from '@shared/eski-adlar';
import { type Harness, startApp } from './harness';
import { pinSifrele } from './sahte-ladmin';

/**
 * Panel hesabının dili kasada (docs/03-ENTEGRASYON.md §4.8 "Kişi dilleri"): bağlantı sorusunun yanıtındaki `kisiDilleri`
 * okunur, saklanır ve bağlı personelin ekranına uygulanır; kasada kişi kendisi seçtiyse onunki geçer. Alanı göndermeyen
 * panelde hiçbir şey değişmez ve soru bayt bayt aynıdır (tests/baglanti-dagitim.test.ts de denetler).
 */
let h: Harness;
beforeAll(async () => {
  h = await startApp();
  const { env } = await import('../server/env');
  Object.assign(env, { lafmaliyetUrl: `https://panel.${ALAN_ADI}`, lafmaliyetToken: 'l'.repeat(40) });
});
afterAll(() => h.cleanup());

const db = async () => {
  const { db, schema } = await import('../server/db/client');
  return { db, schema };
};
const kisi = async (rol: 'kasiyer' | 'garson' | 'mudur') => {
  const m = await db();
  return m.db.select().from(m.schema.users).where(eq(m.schema.users.role, rol)).get()!;
};
const yaz = async (id: string, alan: { dil?: 'tr' | 'en' | null; staffRef?: string | null }) => {
  const m = await db();
  m.db.update(m.schema.users).set(alan).where(eq(m.schema.users.id, id)).run();
};
/** Bağlantı sorusu, sahte panel yanıtıyla; gönderilen adres döner */
const sor = async (ek: Record<string, unknown>, status = 200) => {
  const { pullConnections } = await import('../server/sync/baglanti-dagitim');
  const seen: URL[] = [];
  await pullConnections({ fetchImpl: (async (_s: string, _m: string, url: URL) => (seen.push(url), { status, json: { ok: true, surum: 'abcdef0123456789', baglanti: {}, ...ek } })) as never });
  return seen[0]!;
};
const saklanan = async () => {
  const { getSyncState } = await import('../server/lib/settings');
  return getSyncState<{ diller: Record<string, string> }>('panel.kisiDilleri');
};
const me = (kim: string) => h.ok<MeDTO>(kim, 'GET', '/auth/me');

beforeEach(async () => {
  const m = await db();
  m.db.update(m.schema.users).set({ dil: null, staffRef: null }).run();
  await sor({ kisiDilleri: {} });
});

describe('yanıtın çözülmesi (saf)', () => {
  it('yalnız geçerli yanıtın geçerli satırları; alan yoksa null (eldeki kalır), boş nesne boştur', async () => {
    const { kisiDilleriniOku } = await import('../server/lib/panel-kisi-dili');
    expect(kisiDilleriniOku({ ok: true, kisiDilleri: { 's:7': 'en', 's:12': 'tr' } })).toEqual({ 's:7': 'en', 's:12': 'tr' });
    expect(kisiDilleriniOku({ ok: true, kisiDilleri: { 's:7': 'de', 's:0': 'en', 'u:3': 'en', 's:9': 1, '': 'tr', 's:12': 'tr' } })).toEqual({ 's:12': 'tr' });
    expect(kisiDilleriniOku({ ok: true, kisiDilleri: {} })).toEqual({});
    for (const j of [null, 'x', {}, { ok: true }, { ok: false, kisiDilleri: { 's:7': 'en' } }, { ok: true, kisiDilleri: null }, { ok: true, kisiDilleri: [] }, { ok: true, kisiDilleri: 'en' }]) expect(kisiDilleriniOku(j), JSON.stringify(j)).toBeNull();
  });

  it('en çok 500 satır', async () => {
    const { kisiDilleriniOku } = await import('../server/lib/panel-kisi-dili');
    const cok = Object.fromEntries(Array.from({ length: 620 }, (_, i) => [`s:${i + 1}`, 'en']));
    expect(Object.keys(kisiDilleriniOku({ ok: true, kisiDilleri: cok })!)).toHaveLength(500);
  });
});

describe('soru ve saklama', () => {
  it('kasada panel dili yokken soruda `kdil` yok; varken sayısı gider; boş yanıt siler ve kayıt kalmaz', async () => {
    const once = (await sor({})).href;
    expect(new URL(once).searchParams.has('kdil')).toBe(false);
    expect(await saklanan()).toBeNull();
    // Dilleri getiren sorunun kendisi hâlâ alansız
    expect((await sor({ kisiDilleri: { 's:7': 'en', 's:12': 'tr' } })).href).toBe(once);
    expect((await saklanan())!.diller).toEqual({ 's:7': 'en', 's:12': 'tr' });
    // Alanı göndermeyen (geri dönmüş, eski) panel ve hatalı yanıt eldekini silmez
    expect((await sor({})).searchParams.get('kdil')).toBe('2');
    await sor({ kisiDilleri: {} }, 503);
    expect((await sor({ kisiDilleri: {} })).searchParams.get('kdil')).toBe('2');
    expect(await saklanan()).toBeNull();
    expect((await sor({})).href).toBe(once);
  });

  it('aynı harita yeniden yazılmaz', async () => {
    await sor({ kisiDilleri: { 's:7': 'en' } });
    const m = await db();
    const satir = () => m.db.select().from(m.schema.syncState).where(eq(m.schema.syncState.key, 'panel.kisiDilleri')).get();
    const ilk = satir();
    await sor({ kisiDilleri: { 's:7': 'en' } });
    expect(satir()).toEqual(ilk);
  });
});

describe('bağlı personelin ekranı', () => {
  it('panel hesabının dili sonraki istekte geçerli; bağsız kişi ve başka kayıt etkilenmez', async () => {
    const garson = await kisi('garson');
    await yaz(garson.id, { staffRef: 's:7' });
    expect('dil' in (await me('garson'))).toBe(false);
    await sor({ kisiDilleri: { 's:7': 'en', 's:12': 'en' } });
    expect((await me('garson')).dil).toBe('en');
    expect('dil' in (await me('kasa'))).toBe(false);
    await sor({ kisiDilleri: {} });
    expect('dil' in (await me('garson'))).toBe(false);
  });

  it('kişinin kasadaki seçimi panelinkinden önce; seçimi kalkınca panelinkine döner', async () => {
    const garson = await kisi('garson');
    await yaz(garson.id, { staffRef: 's:7' });
    await sor({ kisiDilleri: { 's:7': 'en' } });
    expect((await h.ok<MeDTO>('garson', 'PATCH', '/auth/me/dil', { dil: 'tr' })).dil).toBe('tr');
    expect((await me('garson')).dil).toBe('tr');
    expect((await h.ok<MeDTO>('garson', 'PATCH', '/auth/me/dil', { dil: null })).dil).toBe('en');
  });

  it('kasa yeniden başlayınca saklanan harita okunur', async () => {
    const garson = await kisi('garson');
    await yaz(garson.id, { staffRef: 's:7' });
    await sor({ kisiDilleri: { 's:7': 'en' } });
    const { panelKisiDilleriniBirak, panelKisiDili } = await import('../server/lib/panel-kisi-dili');
    panelKisiDilleriniBirak();
    expect(panelKisiDili('s:7')).toBe('en');
    expect((await me('garson')).dil).toBe('en');
    expect(panelKisiDili(null)).toBeUndefined();
    expect(panelKisiDili('toString')).toBeUndefined();
  });

  it('açık ekranın dilini iş ortasında değiştirmez: `users` olayı yayılmaz', async () => {
    const { bus } = await import('../server/lib/events');
    const olaylar: { topic: string }[] = [];
    const dinle = (e: { topic: string }) => void olaylar.push(e);
    bus.on('event', dinle);
    await sor({ kisiDilleri: { 's:7': 'en' } });
    bus.off('event', dinle);
    expect(olaylar.filter((e) => e.topic === 'users')).toEqual([]);
  });
});

describe('Yönetim › Personel', () => {
  it('liste panel hesabının dilini yalnız varsa taşır; harita yokken liste aynı', async () => {
    const garson = await kisi('garson');
    await yaz(garson.id, { staffRef: 's:7' });
    const once = await h.ok<{ id: string; dil?: string; panelDil?: string }[]>('patron', 'GET', '/admin/users');
    expect(once.some((u) => 'panelDil' in u)).toBe(false);
    await sor({ kisiDilleri: { 's:7': 'en' } });
    const sonra = await h.ok<typeof once>('patron', 'GET', '/admin/users');
    expect(sonra).toEqual(once.map((u) => (u.id === garson.id ? { ...u, panelDil: 'en' } : u)));
  });

  it('çekmecenin ipucu iki dilde', () => {
    expect(tr['dil.panelden']).toBe('Panel hesabından: {dil}');
    expect(en['dil.panelden']).toBe('From the panel account: {dil}');
  });
});

describe('ilk personelin dili', () => {
  it('panel seçtiyse hesaba yazılır; seçmediyse alan hiç yok ve kayıt bugünkü gibi', async () => {
    const { personeliCoz, kasaAlani } = await import('../server/sync/acilis-kasa');
    const k = (await kasaAlani({ acikAnahtar: true })).acikAnahtar!;
    const r = (await personeliCoz([
      { rol: 'patron', ad: 'A', pin: pinSifrele('590417', k) },
      { rol: 'mudur', ad: 'B', pin: pinSifrele('731942', k), dil: 'en' },
      { rol: 'kasiyer', ad: 'C', pin: pinSifrele('864203', k), dil: 'de' },
    ]))!;
    expect(r.atlanan).toEqual([]);
    expect(r.kisi.map((x) => ('dil' in x ? x.dil : null))).toEqual([null, 'en', null]);
    expect('dil' in r.kisi[0]!).toBe(false);
    expect('dil' in r.kisi[2]!).toBe(false);

    const { ilkPersoneliUygula, personeliSakla } = await import('../server/services/ilk-personel');
    const { tx } = await import('../server/db/client');
    const { Effects } = await import('../server/lib/effects');
    const { toAuthUser } = await import('../server/lib/auth');
    const m = await db();
    const patron = m.db.select().from(m.schema.users).where(eq(m.schema.users.role, 'patron')).get()!;
    const kasiyer = await kisi('kasiyer');
    await yaz(kasiyer.id, { dil: 'en' });
    personeliSakla({ id: 'nairobi', ad: 'Mağaza' }, r.kisi);
    tx((t) => ilkPersoneliUygula(t, toAuthUser(patron), '481516', new Effects()));
    expect((await kisi('mudur')).dil).toBe('en');
    // Dil gelmeyen kişinin kaydına dokunulmaz
    expect((await kisi('kasiyer')).dil).toBe('en');
    expect((await kisi('kasiyer')).name).toBe('C');
  });
});
