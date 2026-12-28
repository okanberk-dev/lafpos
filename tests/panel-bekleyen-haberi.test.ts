import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { DK, GUN, GUN_UCU, type KesintiKasasi, kesintiKasasi, SAAT } from './sahte-kesinti';

/**
 * Gün sonu uzun süre Asil yönetim paneline gidemeyince patronun telefonuna tek haber (server/sync/lafmaliyet.ts
 * `bekleyenGunHaberi`; docs/03-ENTEGRASYON.md §4.2a, docs/07-UZAKTAN-ERISIM.md §4): 12 saat sonra ve yalnız 10:00 ile
 * 21:00 arasında, üç günü geçerse bir kez daha. Panel, saat ve zamanlayıcılar tests/sahte-kesinti.ts'ten
 */
const ILK = Date.parse('2026-12-01T22:00:00+03:00');
const an = (hafta: number) => ILK + hafta * 7 * GUN;
const gun = (t: number, ek = 0) => new Date(t + 3 * SAAT + ek * GUN).toISOString().slice(0, 10);
const saat = (at: number) => new Date(at + 3 * SAAT).toISOString().slice(11, 16);

let k: KesintiKasasi;
beforeAll(async () => {
  k = await kesintiKasasi(ILK, { tik: 5 * DK });
}, 60_000);
afterAll(() => k?.kapat());

const haberler = () => k.panel.bildirimler.filter((b) => b.kind === 'lafmaliyet');
const anahtarlar = async () => ((await import('../server/lib/settings')).getSyncState<string[]>('lafmaliyet.alarms') ?? []).filter((a) => a.startsWith('bekliyor:'));

describe('uzun süre gidemeyen gün sonu: patronun telefonuna tek haber', () => {
  it.each(['anahtar', 'sure'] as const)('22:00’de kapanan gün gece haber vermez; ertesi sabah 10:00’da bir kez, ne bekliyor ve ne yapılacak (%s)', async (hal) => {
    const t = an(hal === 'sure' ? 1 : 0);
    // Biri kasanın bütün zamanlayıcılarıyla: haber gerçekten kurulu
    await k.kesit(t, { tamami: hal === 'anahtar' });
    await k.ilerle(5 * DK);
    k.panel.hal = hal;
    k.gunKapat(gun(t));
    // 22:05'ten 09:59'a: on iki saat dolmadı ve gece; haber yok
    await k.ilerle(11 * SAAT + 50 * DK);
    expect(haberler()).toEqual([]);
    await k.ilerle(60 * DK);
    expect(haberler()).toHaveLength(1);
    const [b] = haberler();
    expect(saat(b!.at) >= '10:00' && saat(b!.at) <= '10:20').toBe(true);
    expect(b!.title).toBe('Gün sonu Asil yönetim paneline gidemiyor');
    expect(b!.body).toMatch(/^\d+ \S+ \S+: gün sonu kasada bekliyor\. Hiçbir kayıt kaybolmadı, kasa kendiliğinden yeniden deniyor\. Telefonunuzdan paneli açın: açılmıyorsa destekle görüşün, açılıyorsa Kasa › Geçmiş günler › Z › Gönder ile yeniden gönderin$/);
    if (hal === 'sure') return;
    // Aynı gün ve ertesi gün yinelenmez; ikinci bekleyen gün ayrı haber değildir
    await k.ilerle(11 * SAAT);
    k.gunKapat(gun(t, 1));
    await k.ilerle(24 * SAAT);
    expect(haberler()).toHaveLength(1);
    // Kasada alarm kaydı açılmaz: gün gidince kendiliğinden kapanmazdı
    const denetim = k.db.select().from(k.schema.auditLog).all().filter((r) => r.action === 'sync.lafmaliyet_failed');
    expect(denetim).toEqual([]);
  }, 60_000);

  it('gece yarısından sonra on iki saati dolan gün sabahı bekler; akşam 21:00’den sonra da haber gitmez', async () => {
    const t = an(2);
    await k.kesit(t);
    await k.ilerle(DK);
    k.panel.hal = '500';
    // 11:30'da kapanan gün 23:30'da on iki saati doldurur
    await k.ilerle(13 * SAAT + 29 * DK);
    k.gunKapat(gun(t));
    await k.ilerle(22 * SAAT + 25 * DK);
    expect(haberler()).toEqual([]);
    await k.ilerle(20 * DK);
    expect(haberler().map((b) => saat(b.at).slice(0, 2))).toEqual(['10']);
  });

  it('kesinti günlerce sürerse üç gün dolunca bir kez daha (kaç gün, kaç gün sonu), sonra yok', async () => {
    const t = an(3);
    await k.kesit(t);
    await k.ilerle(DK);
    k.panel.hal = '503';
    for (let i = 0; i < 6; i++) {
      k.gunKapat(gun(t, i));
      await k.ilerle(GUN);
    }
    expect(haberler()).toHaveLength(2);
    const ikinci = haberler()[1]!;
    expect(ikinci.title).toBe('Gün sonu 3 gündür Asil yönetim paneline gidemiyor');
    expect(ikinci.body).toContain(': bu günden beri 4 gün sonu kasada bekliyor. ');
    expect(Math.max(...haberler().map((b) => b.body.length))).toBeLessThanOrEqual(240);
    expect(Math.max(...haberler().map((b) => b.title.length))).toBeLessThanOrEqual(80);
    for (const b of haberler()) expect(saat(b.at) >= '10:00' && saat(b.at) < '21:00').toBe(true);
    // Panel dönünce günler gider, haberin izi kalkar; yeni bir kesinti yeniden haber verir
    k.panel.hal = 'iyi';
    await k.ilerle(11 * DK);
    expect(k.panel.kabul).toHaveLength(6);
    expect(await anahtarlar()).toEqual([]);
    await k.ilerle(GUN);
    expect(haberler()).toHaveLength(2);
    k.panel.hal = '503';
    k.gunKapat(gun(t, 7));
    await k.ilerle(GUN);
    expect(haberler()).toHaveLength(3);
    expect(haberler()[2]!.title).toBe('Gün sonu Asil yönetim paneline gidemiyor');
  });

  it('sabaha dönen panel: gün gitti, haber hiç gitmez', async () => {
    const t = an(5);
    await k.kesit(t);
    await k.ilerle(DK);
    k.panel.hal = '500';
    k.gunKapat(gun(t));
    await k.ilerle(9 * SAAT);
    k.panel.hal = 'iyi';
    await k.ilerle(GUN);
    expect(k.panel.kabul).toEqual([gun(t)]);
    expect(haberler()).toEqual([]);
  });

  it('kapalı kasa sabah açılınca önce gün denenir: gittiyse haber yok', async () => {
    const t = an(6);
    await k.kesit(t);
    await k.ilerle(DK);
    k.panel.hal = '500';
    k.gunKapat(gun(t));
    await k.ilerle(DK);
    k.durdur();
    await k.ilerle(16 * SAAT);
    k.panel.hal = 'iyi';
    await k.yenidenBaslat();
    await k.ilerle(3 * DK);
    expect(k.panel.kabul).toEqual([gun(t)]);
    expect(haberler()).toEqual([]);
  });

  it('kendi nedeniyle günlerdir bekleyen gün, yeni kesintinin haberini susturmaz', async () => {
    const t = an(7);
    await k.kesit(t);
    await k.ilerle(DK);
    k.panel.gunYaniti.set(gun(t), { status: 500, body: { error: 'server_error' } });
    k.gunKapat(gun(t));
    await k.ilerle(GUN);
    expect(haberler()).toHaveLength(1);
    k.gunKapat(gun(t, 1));
    await k.ilerle(GUN);
    expect(k.panel.kabul).toEqual([gun(t, 1)]);
    k.panel.hal = '500';
    k.gunKapat(gun(t, 2));
    await k.ilerle(GUN - 2 * SAAT);
    expect(haberler()).toHaveLength(2);
  });

  it('Uzaktan yanıt vermezse 5 dakikada bir yeniden denenir, kuyruğa girmez; gün o arada gittiyse haber de yok', async () => {
    const t = an(9);
    await k.kesit(t);
    await k.ilerle(DK);
    k.panel.hal = '500';
    k.gunKapat(gun(t));
    k.uzaktanHali(503);
    await k.ilerle(12 * SAAT + 30 * DK);
    const denemeler = k.panel.uzaktan.filter((x) => x.endsWith('/bildirim')).length;
    expect(denemeler).toBeGreaterThan(2);
    expect(denemeler).toBeLessThanOrEqual(7);
    const { pendingNotices } = await import('../server/sync/bildirim');
    expect(pendingNotices()).toBe(0);
    expect(await anahtarlar()).toEqual([]);
    k.panel.hal = 'iyi';
    await k.ilerle(11 * DK);
    k.uzaktanHali(200);
    await k.ilerle(GUN);
    expect(k.panel.kabul).toEqual([gun(t)]);
    expect(haberler()).toEqual([]);
  });

  it('haberin denemeleri arasında 5 dakika vardır; günün denemesinin vakti geldiyse önce gün denenir', async () => {
    const t = an(10);
    await k.kesit(t);
    await k.ilerle(DK);
    k.panel.hal = '500';
    k.gunKapat(gun(t));
    k.uzaktanHali(503);
    await k.ilerle(12 * SAAT + 30 * DK);
    const { db, schema } = await import('../server/db/client');
    const { eq } = await import('drizzle-orm');
    const { bekleyenGunHaberi } = await import('../server/sync/lafmaliyet');
    const denenir = (at: number) => db.update(schema.outbox).set({ nextAttemptAt: at }).where(eq(schema.outbox.dedupeKey, `gun:${gun(t)}`)).run();
    const istek = async (at: number) => {
      const once = k.panel.uzaktan.length;
      await bekleyenGunHaberi(at);
      return k.panel.uzaktan.length - once;
    };
    const bas = Date.now() + 10 * DK;
    denenir(bas + SAAT);
    expect(await istek(bas)).toBe(1);
    expect(await istek(bas + 4 * DK)).toBe(0);
    expect(await istek(bas + 5 * DK)).toBe(1);
    denenir(bas + 10 * DK);
    expect(await istek(bas + 11 * DK)).toBe(0);
  });

  it('kalıcı ret, internet kesintisi, kapalı bildirim ve panelsiz kasa bu haberi vermez', async () => {
    const t = an(11);
    await k.kesit(t);
    await k.ilerle(DK);
    const ayar = await import('../server/lib/settings');
    const { env } = await import('../server/env');
    // Kalıcı ret kendi haberini hemen verir; "bekliyor" haberi ayrıca gitmez
    k.panel.gunYaniti.set(gun(t), { status: 422, body: { error: 'invalid' } });
    k.gunKapat(gun(t));
    await k.ilerle(GUN);
    expect(haberler().map((b) => b.title)).toEqual([expect.not.stringContaining('gidemiyor')]);
    k.db.delete(k.schema.outbox).run();

    k.panel.hal = '500';
    k.gunKapat(gun(t, 1));
    ayar.setSyncState('bildirim.ayar', { enabled: false });
    await k.ilerle(GUN);
    expect(haberler()).toHaveLength(1);
    ayar.setSyncState('bildirim.ayar', { enabled: true });
    // İnternet yok: haber de gidemez, gün de; internet dönünce panel hâlâ kapalıysa gider
    k.panel.hal = 'ulasilmaz';
    k.uzaktanHali('yok');
    const once = k.panel.uzaktan.filter((x) => x.endsWith('/bildirim')).length;
    await k.ilerle(GUN);
    expect(k.panel.uzaktan.filter((x) => x.endsWith('/bildirim')).length).toBeLessThanOrEqual(once + 1);
    expect(haberler()).toHaveLength(1);
    k.uzaktanHali(200);
    // Panel bağlantısı kaldırıldı
    const url = env.lafmaliyetUrl;
    env.lafmaliyetUrl = '';
    await k.ilerle(GUN);
    expect(haberler()).toHaveLength(1);
    // Uzaktan kurulu değil
    Object.assign(env, { lafmaliyetUrl: url });
    const bulut = env.cloudUrl;
    k.panel.hal = '500';
    env.cloudUrl = '';
    await k.ilerle(GUN);
    expect(haberler()).toHaveLength(1);
    env.cloudUrl = bulut;
    await k.ilerle(GUN);
    expect(haberler()).toHaveLength(2);
    expect(k.panel.giden(GUN_UCU).length).toBeGreaterThan(5);
  });
});
