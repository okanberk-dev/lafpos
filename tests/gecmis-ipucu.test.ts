import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { gzipSync } from 'node:zlib';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { GECMIS_KEY, type HistoryDay, historyBoot, historyHintShown, historyHintText, historySpanText } from '@shared/gecmis';
import { VERCEL_ALANI } from '@shared/eski-adlar';
import { signedHeaders } from '../server/lib/signature';
import { type UpstashCall, upstashCommand } from './fake-upstash';
import { type Harness, startApp } from './harness';

/**
 * Raporlar'da AsilPOS öncesi günler için ipucu (Tuzla, 30 Kasım 2026: dönem "Bugün" iken Temmuz-Kasım görünmüyor sandı).
 * Seçili dönem geçmişi hiç kapsamıyorsa ("Bugün", "Dün", "Bu hafta") ve dükkânın geçmişi (ModPOS) varsa dönem seçicinin
 * altında kapatılamayan bir ipucu: aralık ve kaynağın adı veriden. Veri açılış verisinden (`BootstrapDTO.history`; kasada yerel
 * kayıt, Uzaktan'da kasanın özetiyle): yeni ağ isteği ve Upstash komutu yok. Geçmişi olmayan dükkânda ipucu yok.
 */
const day = (date: string, ciro = 100000): HistoryDay => ({ date, ciro, adisyon: 3, closes: [], pay: [['Nakit', 'cash', ciro, 3]] });
const MODPOS = [day('2026-07-09'), day('2026-10-30'), day('2026-11-28'), day('2026-07-10')];

describe('geçmiş özeti ve ipucunun kuralı (shared/gecmis.ts)', () => {
  it('açılış verisinin özeti: kaynak, ilk ve son gün, gün sayısı; geçmiş yoksa null', () => {
    expect(historyBoot({ kaynak: 'ModPOS', gunler: MODPOS })).toEqual({ kaynak: 'ModPOS', from: '2026-07-09', to: '2026-11-28', days: 4 });
    expect(historyBoot({ kaynak: 'ModPOS', gunler: [] })).toBeNull();
    expect(historyBoot(null)).toBeNull();
  });

  it('ipucu: geçmişi olan dükkânda dönem geçmişi kapsamıyorsa görünür; kapsıyorsa, Tarih seç iken ve geçmişsizde görünmez', () => {
    const h = historyBoot({ kaynak: 'ModPOS', gunler: MODPOS })!;
    // 30 Kasım "Bugün", 1 Aralık "Bu ay"
    expect(historyHintShown(h, { from: '2026-11-30' }, false)).toBe(true);
    expect(historyHintShown(h, { from: '2026-12-01' }, false)).toBe(true);
    // 28 Kasım'ı kapsayan dönem (bu hafta: 23 Kasım) geçmişi gösterir: ipucu yok
    expect(historyHintShown(h, { from: '2026-11-23' }, false)).toBe(false);
    expect(historyHintShown(h, { from: '2026-11-28' }, false)).toBe(false);
    // Tarih seç: kullanıcı aralığı zaten seçiyor
    expect(historyHintShown(h, { from: '2026-11-30' }, true)).toBe(false);
    // Geçmişi olmayan dükkân (ve eski sunucu): alan yok
    expect(historyHintShown(null, { from: '2026-11-30' }, false)).toBe(false);
    expect(historyHintShown(undefined, { from: '2026-11-30' }, false)).toBe(false);
  });

  it('ipucu metni: aralık ve kaynağın adı veriden, tarih yazılmaz sabit', () => {
    expect(historyHintText({ kaynak: 'ModPOS', from: '2026-07-09', to: '2026-11-28', days: 143 })).toBe('AsilPOS öncesi günler (ModPOS, 9 Temmuz–28 Kasım) için Tarih seç’ten aralığı seçin');
    expect(historyHintText({ kaynak: 'Önceki kasa programı', from: '2026-03-02', to: '2026-04-30', days: 20 })).toBe('AsilPOS öncesi günler (Önceki kasa programı, 2 Mart–30 Nisan) için Tarih seç’ten aralığı seçin');
    // Yıllar farklıysa yıllarıyla
    expect(historySpanText({ from: '2025-12-20', to: '2026-02-03' })).toBe('20 Aralık 2025–3 Şubat 2026');
  });

  it('Raporlar ekranı: ipucu dönem seçicinin altında, kapatma düğmesi yok; "Aralığı aç" Tarih seç aralığını geçmişin ilk gününden bugüne kurar', () => {
    const page = readFileSync(join(__dirname, '../src/pages/reports/ReportsPage.tsx'), 'utf8');
    expect(page).toContain('const showHistoryHint = historyHintShown(history, range, period === \'ozel\');');
    expect(page).toContain('{historyHintText(history)}');
    expect(page).toContain("setCustom({ from: [history.from, addDays(today, -399)].reduce((a, b) => (a > b ? a : b)), to: today });");
    expect(page).toContain("setPeriod('ozel');");
    // Yeni ağ isteği yok: veri açılış verisinden
    expect(page).toContain('const history = boot.history;');
    expect(page).not.toMatch(/get<[^>]*>\(['"`]\/(history|gecmis)/);
  });
});

describe('kasa: açılış verisinde geçmiş özeti', () => {
  let h: Harness;
  beforeAll(async () => {
    h = await startApp();
  });
  afterAll(() => h.cleanup());

  it('geçmişi olmayan dükkânda alan yok; ModPOS dönemi gelince kaynak, aralık ve gün sayısı; kayıt silinince yine yok', async () => {
    const { setSyncState } = await import('../server/lib/settings');
    const boot = () => h.ok<Record<string, unknown>>('kasa', 'GET', '/bootstrap');
    expect('history' in (await boot())).toBe(false);
    setSyncState(GECMIS_KEY, { at: 1, kaynak: 'ModPOS', gunler: MODPOS });
    expect((await boot()).history).toEqual({ kaynak: 'ModPOS', from: '2026-07-09', to: '2026-11-28', days: 4 });
    setSyncState(GECMIS_KEY, { at: 2, kaynak: 'ModPOS', gunler: [] });
    expect('history' in (await boot())).toBe(false);
  });
});

describe('Uzaktan: ipucu için ek komut yok (açılış verisi kasanın özetiyle gelir)', () => {
  const CLOUD = `https://${VERCEL_ALANI}`;
  const SECRET = 'k'.repeat(40);
  const REDIS = 'https://redis.test';
  const store = new Map<string, string>();
  const log: UpstashCall[] = [];
  const ENV = ['ASILPOS_CLOUD_SECRET', 'KV_REST_API_URL', 'KV_REST_API_TOKEN', 'ASILPOS_UZAKTAN_PAROLA_GEREKLI', 'ASILPOS_UZAKTAN_DEMO', 'ASILPOS_UYE_EPOSTA'];
  const saved: Record<string, string | undefined> = {};
  const BASE = JSON.parse(readFileSync(join(__dirname, '../api/demo-ozet.json'), 'utf8')) as { at: number; bootstrap: Record<string, unknown>; patron: Record<string, unknown>; orders: Record<string, unknown> };

  beforeAll(() => {
    for (const k of ENV) saved[k] = process.env[k];
    for (const k of ENV) delete process.env[k];
    Object.assign(process.env, { ASILPOS_CLOUD_SECRET: SECRET, KV_REST_API_URL: REDIS, KV_REST_API_TOKEN: 't' });
    vi.stubGlobal('fetch', async (input: string | URL | Request, init?: RequestInit) => {
      if (String(input) !== REDIS) throw new Error(`beklenmeyen istek: ${String(input)}`);
      return new Response(JSON.stringify({ result: upstashCommand(store, JSON.parse(String(init!.body)) as string[], log) }));
    });
  });
  afterAll(() => {
    vi.unstubAllGlobals();
    for (const k of ENV) saved[k] === undefined ? delete process.env[k] : (process.env[k] = saved[k]);
  });

  const snap = (at: number, history?: object) => ({ ...BASE, at, bootstrap: { ...BASE.bootstrap, serverTime: at, ...(history ? { history } : {}) }, patron: { ...BASE.patron, now: at, stats: { v: 1, guests: 0, days: {}, daily: [], topPrev: [] } } });
  async function push(s: object) {
    const { POST } = await import('../api/uzaktan');
    const body = JSON.stringify({ gz: gzipSync(JSON.stringify(s)).toString('base64') });
    const headers = signedHeaders(SECRET, 'POST', new URL(`${CLOUD}/api/uzaktan/push`), body);
    return (await (await POST(new Request(`${CLOUD}/api/uzaktan?yol=uzaktan/push`, { method: 'POST', body, headers }))).json()) as { ok: boolean };
  }
  async function bootstrap(token: string, tag?: string | null) {
    const { GET } = await import('../api/uzaktan');
    const res = await GET(new Request(`${CLOUD}/api/uzaktan?yol=bootstrap`, { headers: { authorization: `Bearer ${token}`, ...(tag ? { 'if-none-match': tag } : {}) } }));
    return { status: res.status, tag: res.headers.get('etag'), body: res.status === 200 ? ((await res.json()) as { history?: unknown }) : null };
  }

  it('geçmişli dükkânın açılış verisi history alanını taşır; geçmişsizde yok; komut sayısı ve 304 aynı', async () => {
    const { POST } = await import('../api/uzaktan');
    const login = async () => ((await (await POST(new Request(`${CLOUD}/api/uzaktan?yol=uzaktan/giris`, { method: 'POST', body: '{}' }))).json()) as { token: string }).token;
    const T = BASE.at;
    const sayilar: string[][] = [];
    for (const history of [undefined, { kaynak: 'ModPOS', from: '2026-07-09', to: '2026-11-28', days: 143 }]) {
      store.clear();
      await push(snap(T, history));
      const token = await login();
      log.length = 0;
      const first = await bootstrap(token);
      expect(first.status).toBe(200);
      expect(first.body!.history).toEqual(history);
      expect('history' in first.body!).toBe(!!history);
      sayilar.push(log.map((c) => c.cmd));
      // Değişmeyen açılış verisi: tek komut, 304
      log.length = 0;
      expect((await bootstrap(token, first.tag)).status).toBe(304);
      sayilar.push(log.map((c) => c.cmd));
    }
    // Geçmişli ve geçmişsiz dükkân aynı komutları kullanır
    expect(sayilar[0]).toEqual(sayilar[2]);
    expect(sayilar[1]).toEqual(sayilar[3]);
    expect(sayilar[1]).toEqual(['HGETALL']);
  });
});
