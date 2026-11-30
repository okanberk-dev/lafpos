import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { addDays, businessDayStartMs } from '@shared/time';
import { type Harness, startApp } from './harness';

/**
 * Sahibin bildirdiği sorun (30 Kasım 2026): Tuzla kasası ModPOS geçmişini Asil yönetim panelinden kendiliğinden almadı.
 * Kendiliğinden çekim iş günü başına tek denemeydi: sabah internetsiz açılan kasa o gün bir daha denemiyor, panelde yeni
 * içe aktarma yapılınca kasa bunu bilmiyordu. Şimdi (server/sync/modpos.ts `modposOtoKarari`): iş günü başına bir, panelin
 * bağlantı sorusunun yanıtındaki `modpos.isaret` kasanın son çektiğinden farklıysa bir kez, başarısız denemeden 30 dakika
 * sonra yeniden (iş günü başına en çok 4 başarısız deneme); hepsi 5 dakikadan sık değil. Elle düğme yetkisizken kapalı
 * ve nedeni yazıyor.
 */
const LADMIN = 'https://ladmin.test';
const TOKEN = 'l'.repeat(40);
const MIN = 60_000;
const calls: string[] = [];
let answer: () => Response;
let h: Harness;

/** Panelin boş ModPOS dönemi (bu şubede ModPOS günü yok): içerik bu testlerde önemsiz, yalnız istek sayılır */
const empty = () => Response.json({ version: 1, sube: 'marina', switchDay: null, days: [] });
/** Gelecekte sabit bir iş günü (gerçek saatten bağımsız): 08:00 İstanbul */
const DAY = '2031-03-10';
const at = (day: string, hour: number, minute = 0) => businessDayStartMs(day) + (hour - 5) * 3_600_000 + minute * MIN;

beforeAll(async () => {
  h = await startApp();
  const { env } = await import('../server/env');
  Object.assign(env, { lafmaliyetUrl: LADMIN, lafmaliyetToken: TOKEN, cloudUrl: '', merkezUrl: '' });
  const realFetch = globalThis.fetch;
  vi.stubGlobal('fetch', async (input: string | URL | Request, init?: RequestInit) => {
    const u = new URL(String(input instanceof Request ? input.url : input));
    if (u.origin === LADMIN) {
      calls.push(u.pathname);
      return answer();
    }
    return realFetch(input, init);
  });
  answer = empty;
});
afterAll(() => {
  vi.unstubAllGlobals();
  h.cleanup();
});
beforeEach(() => {
  calls.length = 0;
});

const m = () => import('../server/sync/modpos');
const haber = async (modpos: unknown) => (await m()).modposHaber({ ok: true, surum: '', baglanti: {}, ...(modpos === undefined ? {} : { modpos }) });

describe('panel alanı göndermezse bugünkü davranış: iş günü başına bir', () => {
  it('ilk turda çeker, aynı iş gününde yeniden çekmez; alansız yanıt bir şey değiştirmez; ertesi iş günü bir kez', async () => {
    const { modposTick, modposStatus } = await m();
    const t = at(DAY, 8);
    expect(await modposTick(t)).toBe('ok');
    await haber(undefined);
    for (let i = 1; i <= 60; i++) expect(await modposTick(t + i * 10 * MIN)).toBe('skip');
    expect(calls).toEqual(['/api/panel/pos/modpos-gunler']);
    expect(modposStatus(t + MIN)).toMatchObject({ nextAutoAt: businessDayStartMs(addDays(DAY, 1)), nextAutoReason: 'gunluk', panelSignal: false, pendingSignal: false, autoFailures: 0 });
    // Ertesi iş günü 05:00'ten sonraki ilk tur
    expect(await modposTick(businessDayStartMs(addDays(DAY, 1)) - MIN)).toBe('skip');
    expect(await modposTick(businessDayStartMs(addDays(DAY, 1)))).toBe('ok');
    expect(calls).toHaveLength(2);
  });
});

describe('panelin ModPOS işareti', () => {
  const day = addDays(DAY, 1);
  it('işaret değişince bir sonraki turda çeker (5 dk sınırına uyarak); aynı işaretle yeniden çekmez', async () => {
    const { modposTick, modposStatus, panelModposIsareti } = await m();
    const last = businessDayStartMs(day);
    await haber({ isaret: '2031-03-11T08:00:00Z:7' });
    expect(panelModposIsareti()).toBe('2031-03-11T08:00:00Z:7');
    expect(modposStatus(last + MIN)).toMatchObject({ panelSignal: true, pendingSignal: true, nextAutoReason: 'isaret', nextAutoAt: last + 5 * MIN });
    // Son çekimden 5 dakika geçmeden istek yok
    expect(await modposTick(last + 2 * MIN)).toBe('skip');
    expect(calls).toEqual([]);
    expect(await modposTick(last + 5 * MIN)).toBe('ok');
    expect(calls).toHaveLength(1);
    expect(modposStatus(last + 6 * MIN)).toMatchObject({ pendingSignal: false, nextAutoReason: 'gunluk' });
    // Aynı işaret yeniden gelir: istek yok
    await haber({ isaret: '2031-03-11T08:00:00Z:7' });
    for (let i = 1; i <= 20; i++) expect(await modposTick(last + 5 * MIN + i * 10 * MIN)).toBe('skip');
    expect(calls).toHaveLength(1);
    // Yeni içe aktarma: yeni işaret, en geç bir sonraki dakikalık turda
    const t = last + 4 * 60 * MIN;
    await haber({ isaret: 'b2' });
    expect(await modposTick(t)).toBe('ok');
    expect(await modposTick(t + MIN)).toBe('skip');
    expect(calls).toHaveLength(2);
  });

  it('bozuk işaret değeri yok sayılır (önceki işaret kalır); alan kalkınca (eski panel) işaret unutulur', async () => {
    const { modposTick, panelModposIsareti } = await m();
    for (const bozuk of [{ isaret: 'boşluk var' }, { isaret: '' }, { isaret: 'x'.repeat(65) }, { isaret: 5 }, { isaret: null }, {}, 'b3', 7, [{ isaret: 'b3' }]]) {
      await haber(bozuk);
      expect(panelModposIsareti()).toBe('b2');
    }
    const t = businessDayStartMs(day) + 6 * 60 * MIN;
    expect(await modposTick(t)).toBe('skip');
    // `ok` olmayan yanıt da yok sayılır
    (await m()).modposHaber({ ok: false, modpos: { isaret: 'b4' } });
    (await m()).modposHaber(null);
    expect(panelModposIsareti()).toBe('b2');
    await haber(undefined);
    expect(panelModposIsareti()).toBeNull();
    expect(await modposTick(t + 10 * MIN)).toBe('skip');
    expect(calls).toEqual([]);
  });

  it('elle çekim de işareti kaydeder: ardından aynı işaretle kendiliğinden istek yok', async () => {
    const { modposTick, pullModposNow } = await m();
    const t = businessDayStartMs(day) + 8 * 60 * MIN;
    await haber({ isaret: 'c1' });
    await pullModposNow({ id: null }, t);
    expect(await modposTick(t + 6 * MIN)).toBe('skip');
    expect(calls).toHaveLength(1);
  });
});

describe('başarısız kendiliğinden deneme', () => {
  const day = addDays(DAY, 2);
  it('30 dakika sonra yeniden denenir; iş günü başına en çok 4; denenmemiş yeni işaret bir kez beklemeden; ertesi gün yeniden', async () => {
    const { modposTick, modposStatus, modposState } = await m();
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    answer = () => Response.json({ error: 'boom' }, { status: 503 });
    const t0 = businessDayStartMs(day) + 2 * 60 * MIN;
    expect(await modposTick(t0)).toBe('error');
    expect(modposStatus(t0 + MIN)).toMatchObject({ autoFailures: 1, nextAutoReason: 'yeniden', nextAutoAt: t0 + 30 * MIN, error: { message: expect.stringMatching(/HTTP 503/) } });
    // 5 ve 29 dakika sonra yeniden deneme yok
    expect(await modposTick(t0 + 5 * MIN)).toBe('skip');
    expect(await modposTick(t0 + 29 * MIN)).toBe('skip');
    expect(calls).toHaveLength(1);
    expect(await modposTick(t0 + 30 * MIN)).toBe('error');
    // Başarısız denemeden sonra gelen, henüz denenmemiş yeni işaret 30 dakikayı beklemez; 5 dk sınırı sürer
    await haber({ isaret: 'd1' });
    expect(modposStatus(t0 + 31 * MIN)).toMatchObject({ nextAutoReason: 'isaret', nextAutoAt: t0 + 35 * MIN });
    expect(await modposTick(t0 + 34 * MIN)).toBe('skip');
    expect(await modposTick(t0 + 35 * MIN)).toBe('error');
    // O işaretle düştü: artık 30 dakika
    expect(await modposTick(t0 + 40 * MIN)).toBe('skip');
    expect(await modposTick(t0 + 64 * MIN)).toBe('skip');
    expect(await modposTick(t0 + 65 * MIN)).toBe('error');
    expect(calls).toHaveLength(4);
    // Dördüncüden sonra o iş günü aynı işaretle kendiliğinden istek yok
    for (let i = 1; i <= 30; i++) expect(await modposTick(t0 + 65 * MIN + i * 30 * MIN)).toBe('skip');
    expect(calls).toHaveLength(4);
    expect(modposStatus(t0 + 120 * MIN)).toMatchObject({ autoFailures: 4, autoMaxFailures: 4, nextAutoAt: businessDayStartMs(addDays(day, 1)), pendingSignal: true });
    // Yeni işaret (panelde yeni içe aktarma) bütçe dolmuşken de bir kez denenir; düşerse o işaretle bir daha yok
    const t1 = t0 + 10 * 60 * MIN;
    await haber({ isaret: 'd2' });
    expect(modposStatus(t1)).toMatchObject({ nextAutoReason: 'isaret', nextAutoAt: t1 });
    expect(await modposTick(t1)).toBe('error');
    expect(calls).toHaveLength(5);
    for (let i = 1; i <= 20; i++) expect(await modposTick(t1 + i * 30 * MIN)).toBe('skip');
    expect(calls).toHaveLength(5);
    expect(modposStatus(t1 + MIN)).toMatchObject({ nextAutoAt: businessDayStartMs(addDays(day, 1)), nextAutoReason: 'gunluk' });
    // Ertesi iş günü: bütçe yenilenir, panel düzelmiş
    answer = empty;
    expect(await modposTick(businessDayStartMs(addDays(day, 1)))).toBe('ok');
    expect(modposState()).toMatchObject({ lastError: null });
    expect(modposStatus(businessDayStartMs(addDays(day, 1)) + MIN)).toMatchObject({ autoFailures: 0, pendingSignal: false });
    expect(calls).toHaveLength(6);
    warn.mockRestore();
  });

  it('yeniden deneme başarılı olunca o gün başka istek yok', async () => {
    const { modposTick } = await m();
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const day2 = addDays(day, 2);
    answer = () => {
      throw new TypeError('fetch failed');
    };
    const t0 = businessDayStartMs(day2) + 60 * MIN;
    expect(await modposTick(t0)).toBe('error');
    answer = empty;
    expect(await modposTick(t0 + 30 * MIN)).toBe('ok');
    for (let i = 1; i <= 30; i++) expect(await modposTick(t0 + 30 * MIN + i * 30 * MIN)).toBe('skip');
    expect(calls).toHaveLength(2);
    warn.mockRestore();
  });

  it('sabah internetsiz açılan kasa: dört deneme düşer, internet dönünce panelin yeni işaretiyle bir sonraki turda çeker', async () => {
    const { modposTick, modposStatus } = await m();
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const gun = addDays(day, 4);
    answer = () => {
      throw new TypeError('fetch failed');
    };
    // 09:00, 09:30, 10:00, 10:30: ağ yok
    for (let i = 0; i < 4; i++) expect(await modposTick(at(gun, 9, i * 30))).toBe('error');
    expect(calls).toHaveLength(4);
    expect(await modposTick(at(gun, 11))).toBe('skip');
    expect(modposStatus(at(gun, 11))).toMatchObject({ autoFailures: 4, nextAutoAt: businessDayStartMs(addDays(gun, 1)) });
    // 11:00 internet döndü: bağlantı sorusu panelin yeni işaretini getirir; bir sonraki dakikalık turda çekim
    answer = empty;
    await haber({ isaret: 'g1' });
    expect(await modposTick(at(gun, 11, 1))).toBe('ok');
    expect(calls).toHaveLength(5);
    expect(modposStatus(at(gun, 11, 2))).toMatchObject({ pendingSignal: false, nextAutoAt: businessDayStartMs(addDays(gun, 1)) });
    // Aynı işaretle yeniden yok
    for (let i = 1; i <= 20; i++) expect(await modposTick(at(gun, 11, 1) + i * 10 * MIN)).toBe('skip');
    expect(calls).toHaveLength(5);
    warn.mockRestore();
  });

  it('bağlantı tanımlı değilse ya da şube seçilmediyse hiç istek yok, işaret de tutulmaz', async () => {
    const { env } = await import('../server/env');
    const { modposTick, modposStatus, panelModposIsareti } = await m();
    env.lafmaliyetUrl = '';
    await haber({ isaret: 'e1' });
    expect(await modposTick(at(addDays(DAY, 30), 8))).toBe('off');
    expect(modposStatus()).toMatchObject({ nextAutoAt: null });
    env.lafmaliyetUrl = LADMIN;
    expect(panelModposIsareti()).not.toBe('e1');
    expect(calls).toEqual([]);
  });
});

describe('bağlantı sorusu: modpos alanı bozuk ya da hatalıyken bağlantı ve paket servis işlenir', () => {
  const OLD = 'o'.repeat(40);
  const NEW = 'n'.repeat(40);
  const SURUM = '0123456789abcdef';
  const yanit = (modpos: () => unknown) => {
    const json: Record<string, unknown> = {
      ok: true,
      surum: 'abcdef0123456789',
      baglanti: { ASILPOS_CLOUD_URL: 'https://uzak.test', ASILPOS_CLOUD_SECRET: NEW },
      platform: { sube: 'marina', surum: SURUM, otomatik: false, anahtarlar: { TRENDYOL_SUPPLIER_ID: '6734843', TRENDYOL_API_KEY: 'ty-anahtar-1a2b', TRENDYOL_API_SECRET: 'ty-sir-3c4d' } },
    };
    Object.defineProperty(json, 'modpos', { enumerable: true, get: modpos });
    return json;
  };
  const fake = (json: unknown) => (async () => ({ status: 200, json })) as never;

  it('modpos alanını okumak hata atsa da bağlantı bekletilir ve paket servis anahtarları uygulanır', async () => {
    Object.assign(process.env, { ASILPOS_CLOUD_URL: 'https://uzak.test', ASILPOS_CLOUD_SECRET: OLD });
    const err = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const { pullConnections } = await import('../server/sync/baglanti-dagitim');
    const { panelRaporu } = await import('../server/sync/platform-sinama');
    const { panelModposIsareti } = await m();
    const once = panelModposIsareti();
    const pending = await pullConnections({
      fetchImpl: fake(
        yanit(() => {
          throw new Error('bozuk alan');
        }),
      ),
    });
    expect(pending).toMatchObject({ edits: { ASILPOS_CLOUD_SECRET: NEW } });
    expect(panelRaporu().psurum).toBe(SURUM);
    expect(err.mock.calls.some((c) => String(c[0]).includes('ModPOS işareti işlenemedi'))).toBe(true);
    expect(panelModposIsareti()).toBe(once);
    err.mockRestore();
  });

  it('bozuk modpos değeri: bağlantı ve paket servis işlenir, işaret değişmez; geçerli değer işaret olur', async () => {
    const { pullConnections } = await import('../server/sync/baglanti-dagitim');
    const { panelRaporu } = await import('../server/sync/platform-sinama');
    const { panelModposIsareti } = await m();
    const once = panelModposIsareti();
    expect(await pullConnections({ fetchImpl: fake(yanit(() => ({ isaret: '<script>' }))) })).toMatchObject({ edits: { ASILPOS_CLOUD_SECRET: NEW } });
    expect(panelRaporu().psurum).toBe(SURUM);
    expect(panelModposIsareti()).toBe(once);
    await pullConnections({ fetchImpl: fake(yanit(() => ({ isaret: 'f1' }))) });
    expect(panelModposIsareti()).toBe('f1');
  });
});

describe('elle çekim yetkisizken', () => {
  it('uç 403; arayüzde düğme kapalı ve neden kapalı olduğu yazar; satırda sonraki deneme', async () => {
    const r = await h.call<{ code?: string }>('kasa', 'POST', '/sync/lafmaliyet/modpos/pull');
    expect(r.status).toBe(403);
    const page = readFileSync(join(__dirname, '../src/pages/admin/IntegrationAdmin.tsx'), 'utf8');
    expect(page).toContain("'Bu düğme yalnız patron ve yönetici içindir; geçmiş kendiliğinden de iner.'");
    expect(page).toContain('disabled={!canSync} onClick={() => void run(\'/sync/lafmaliyet/modpos/pull\'');
    expect(page).toContain('{!canSync && <p className="text-xs text-muted">{MODPOS_YETKI_METNI}</p>}');
    expect(page).toContain('{next && <span className={DETAIL}>{next}</span>}');
    // Kasiyer de durumu okur (sonraki deneme dahil)
    const s = await h.ok<{ modpos: { nextAutoAt: number | null; autoMaxFailures: number } }>('kasa', 'GET', '/sync/status');
    expect(s.modpos).toMatchObject({ autoMaxFailures: 4 });
    expect(typeof s.modpos.nextAutoAt).toBe('number');
  });
});
