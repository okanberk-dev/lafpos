import { vi } from 'vitest';
import { type Harness, PINS, startApp } from './harness';

// Beş günlük kesinti dakika dakika yürür: yüklü bilgisayarda 20 saniyeye sığmayabilir
vi.setConfig({ testTimeout: 90_000 });

/**
 * Kesinti yaşayan Asil yönetim paneli (panel saatlerce ya da günlerce yanıt veremez, sonra döner): sahte `fetch`, sahte saat
 * ve kasanın gerçek zamanlayıcıları (server/jobs.ts `startJobs`). Panelin hâli her an değişir; her istek anıyla ve sonucuyla
 * `istekler`'e yazılır. AsilPOS Uzaktan da sahtedir: bildirimler `bildirimler`'e düşer. Adresler bu bilgisayarın dinleyeni
 * olmayan kapılarıdır: internet yokken yapılan TCP denemesi dışarı çıkmaz, hep "bağlanamadı" der.
 */
export const PANEL = 'http://127.0.0.1:9';
export const UZAKTAN = 'http://127.0.0.1:7';
export const DK = 60_000;
export const SAAT = 3600_000;
export const GUN = 24 * SAAT;

/** Panelin yanıt veremediği hâller: gövdeli 503 (`anahtar`: `not_configured`), 500, 401, 404, zaman aşımı ve bağlantı reddi */
export type PanelHali = 'iyi' | 'anahtar' | '503' | '502' | '500' | '401' | '404' | 'sure' | 'ulasilmaz';

export interface Istek {
  at: number;
  method: string;
  yol: string;
  /** Gün sonunun günü ya da mal girişinin günü */
  gun: string | null;
  /** HTTP durumu; yanıt gelmediyse 0 */
  durum: number;
}

export interface Bildirim {
  at: number;
  kind: string;
  title: string;
  body: string;
}

const json = (status: number, body: unknown, headers: Record<string, string> = {}) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', ...headers } });

function halYaniti(hal: PanelHali): Response | null {
  if (hal === 'anahtar') return json(503, { error: 'not_configured' });
  if (hal === '503') return json(503, { error: 'service_unavailable' }, { 'retry-after': '60' });
  if (hal === '502') return new Response('<html>502</html>', { status: 502, headers: { 'content-type': 'text/html' } });
  if (hal === '500') return json(500, { error: 'server_error' });
  if (hal === '401') return json(401, { error: 'unauthorized' });
  if (hal === '404') return new Response('<html>404</html>', { status: 404, headers: { 'content-type': 'text/html' } });
  if (hal === 'sure') throw new DOMException('The operation was aborted due to timeout', 'TimeoutError');
  if (hal === 'ulasilmaz') throw new TypeError('fetch failed', { cause: Object.assign(new Error('connect ECONNREFUSED'), { code: 'ECONNREFUSED' }) });
  return null;
}

export class KesintiPaneli {
  /** Panelin bütün uçlarının hâli */
  hal: PanelHali = 'iyi';
  /** Yalnız bu uçların hâli (`hal`'den önce gelir): bağlantı sorusu yanıt verirken gün sonu ucu düşebilir */
  uc = new Map<string, PanelHali>();
  /** Yalnız bu günün gün sonuna verilen yanıt (gün kendi nedeniyle gitmez) */
  gunYaniti = new Map<string, { status: number; body: unknown; headers?: Record<string, string> }>();
  /** Tek kullanımlık yanıtlar: sıradaki isteğe */
  tek: ((i: Istek) => Response | null)[] = [];
  /** İsteğe göre hâl (`uc`'tan önce gelir): dalgalanan panel, tek uçta tek hata */
  secim: ((i: Istek) => PanelHali | null) | null = null;
  /** Yanıtın süresi (ms): yoldaki istek sürerken başka işler koşar */
  gecikme: ((i: Istek) => number) | null = null;
  /** Bağlantı sorusunun yanıtına eklenen alanlar */
  ek: Record<string, unknown> = {};
  istekler: Istek[] = [];
  /** Kabul edilen gün sonları, sırayla */
  kabul: string[] = [];
  girisler: string[] = [];
  bildirimler: Bildirim[] = [];
  uzaktan: string[] = [];

  async cevapla(method: string, url: URL, raw: string | null): Promise<Response> {
    const body = raw ? (JSON.parse(raw) as Record<string, unknown>) : null;
    const gun = typeof body?.date === 'string' ? body.date : typeof body?.gun === 'string' ? body.gun : null;
    const i: Istek = { at: Date.now(), method, yol: url.pathname, gun, durum: 0 };
    this.istekler.push(i);
    const hal = this.secim?.(i) ?? this.uc.get(url.pathname) ?? this.hal;
    const sure = this.gecikme?.(i) ?? 0;
    if (sure) await new Promise((r) => setTimeout(r, sure));
    const res = this.tek.shift()?.(i) ?? halYaniti(hal) ?? this.iyiYanit(i, body);
    i.durum = res.status;
    return res;
  }

  private iyiYanit(i: Istek, body: Record<string, unknown> | null): Response {
    const simdi = new Date().toISOString();
    if (i.yol === '/api/panel/pos/baglanti') return json(200, { ok: true, surum: '', baglanti: {}, ...this.ek });
    if (i.yol === '/api/pos/gun') {
      const ozel = this.gunYaniti.get(i.gun!);
      if (ozel) return json(ozel.status, ozel.body, ozel.headers);
      this.kabul.push(i.gun!);
      return json(200, { ok: true, date: i.gun, lines: 0, matched: 0, unmatched: [], counted: true });
    }
    if (i.yol === '/api/panel/pos/stok/malzemeler') return json(200, { version: 1, now: simdi, faturali: false, items: [{ id: 12, name: 'Süt', category: 'Süt ürünleri', units: [{ unit: 'LT', factor: 1000 }] }] });
    if (i.yol === '/api/panel/pos/stok/giris') {
      this.girisler.push(String(body!.anahtar));
      return json(200, { ok: true, kayit: 1, tekrar: false });
    }
    if (i.yol === '/api/panel/pos/stok/belgeler') return json(200, { v: 1, sube: 'marina', simdi, isaret: (this.ek.stok as { isaret?: string } | undefined)?.isaret ?? '1', belgeler: [], acik: [] });
    // Kısa stok sorusu: panel stok konuşuyorsa bağlantı yanıtındaki alan; sürmekte olan iş yok
    if (i.yol === KISA_SORU && this.ek.stok) return json(200, { ok: true, stok: this.ek.stok, sonra: 60, suren: false, simdi });
    if (i.yol === '/api/panel/pos/stok/ozet' || i.yol.startsWith('/api/panel/pos/stok/belge/')) return json(200, { ok: true, simdi, tekrar: false });
    if (i.yol === '/api/panel/pos/gun-fotografi') return json(200, { ok: true, date: i.gun, durum: 'acik', istenir: true, var: 0 });
    return json(404, { error: 'not_found' });
  }

  /** Panele giden istekler: `yol` verilirse yalnız o uç, `beri` verilirse yalnız o andan sonrakiler */
  giden(yol?: string, beri = 0): Istek[] {
    return this.istekler.filter((i) => (!yol || i.yol === yol) && i.at >= beri);
  }
}

/** Mağaza kasasının profili (örnek: Kenya, perakende): stok belgeleri ve özetleri yalnız bu kasada */
export const PERAKENDE_KE = {
  v: 1,
  ulke: 'KE',
  isTuru: 'perakende',
  sektor: 'ev_yasam',
  paraBirimi: 'KES',
  yerel: 'en-KE',
  kesir: 0,
  dil: 'en',
  vergi: { varsayilan: 'B', kodlar: [{ kod: 'B', oran: 16 }, { kod: 'C', oran: 0 }, { kod: 'A', oran: 0, muaf: true }] },
  ozellikler: ['barkod', 'mobilpara', 'stok'],
} as const;

/** Kasayı mağaza yapar: profil doğrudan yazılır (gerçek kullanımda profil kilitlidir, testin aynı kasası iki işi de görsün) */
export async function magazaYap() {
  const { profilOku } = await import('@shared/profil');
  const { PROFIL_KEY } = await import('../server/lib/profil');
  const { setSyncState } = await import('../server/lib/settings');
  const p = profilOku(PERAKENDE_KE);
  if (p.durum !== 'gecerli') throw new Error('profil');
  setSyncState(PROFIL_KEY, { uygulanan: p.profil, bekleyen: null, at: 1 });
}

/**
 * "sqljs" projesinde drizzle her `all()`'da hazırladığı iki sorgunun birini bırakmaz; demo onları her kaydedişte kapatır.
 * Günler süren testte de kesit başında kapanır, yoksa veritabanının belleği dolar
 */
async function sorgulariBirak() {
  const { currentDb, exportDatabase } = await import('../demo/sqljs');
  try {
    currentDb();
  } catch {
    return; // better-sqlite3
  }
  exportDatabase();
}

export const SORU = '/api/panel/pos/baglanti';
export const KISA_SORU = '/api/panel/pos/stok/isaret';
export const GUN_UCU = '/api/pos/gun';
export const GIRIS_UCU = '/api/panel/pos/stok/giris';

/**
 * Kasayı kurar: panel ve (istenirse) Uzaktan bağlı, sahte saat `basla`'da, kurulum modu kapalı, yazarkasasız. Zamanlayıcılar
 * gerçektir (`startJobs`). Günler süren testlerde `tik` verilir: kasanın bütün işleri yerine yalnız panelinkiler (bağlantı
 * sorusu, giden kutuları, dönüş ve bekleyen gün haberi) o aralıkla koşar; Uzaktan'a yalnız bildirim gider
 */
export async function kesintiKasasi(basla: number, opts: { uzaktan?: boolean; tik?: number } = {}) {
  const panel = new KesintiPaneli();
  const h: Harness = await startApp();
  const { env } = await import('../server/env');
  // Merkez kapalı: adresi ortamda tanımlı bilgisayarda da istekler ve bildirimler aynı sayılır
  Object.assign(env, { merkezUrl: '', lafmaliyetUrl: PANEL, lafmaliyetToken: 'l'.repeat(40), ...(opts.uzaktan === false ? {} : { cloudUrl: UZAKTAN, cloudSecret: 'u'.repeat(40) }) });
  const gercek = globalThis.fetch;
  globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
    const url = new URL(typeof input === 'string' ? input : input instanceof URL ? input.href : input.url);
    const method = (init?.method ?? 'GET').toUpperCase();
    const raw = typeof init?.body === 'string' ? init.body : null;
    if (url.origin === PANEL) return panel.cevapla(method, url, raw);
    if (url.origin === UZAKTAN) {
      panel.uzaktan.push(`${method} ${url.pathname}`);
      if (uzaktanHali === 'yok') throw new TypeError('fetch failed', { cause: Object.assign(new Error('getaddrinfo ENOTFOUND'), { code: 'ENOTFOUND' }) });
      if (uzaktanHali !== 200) return json(uzaktanHali, { error: 'service_unavailable' });
      if (url.pathname === '/api/uzaktan/bildirim') {
        const b = JSON.parse(raw!) as Bildirim;
        panel.bildirimler.push({ at: Date.now(), kind: b.kind, title: b.title, body: b.body });
      }
      return json(200, { ok: true });
    }
    throw new TypeError('fetch failed');
  }) as typeof fetch;
  let uzaktanHali: number | 'yok' = 200;
  vi.useFakeTimers({ now: basla, toFake: ['Date', 'setTimeout', 'setInterval', 'clearTimeout', 'clearInterval'] });
  const ayar = await import('../server/lib/settings');
  ayar.updateSettings({ demoMode: false, liveSince: basla - 30 * GUN, okcProvider: 'kapali' });
  const jobs = await import('../server/jobs');
  const { db, schema } = await import('../server/db/client');
  const ilerle = async (ms: number) => {
    await vi.advanceTimersByTimeAsync(ms);
  };
  const lm = await import('../server/sync/lafmaliyet');
  const sg = await import('../server/sync/stok-girisi');
  const sb = await import('../server/sync/stok-belgesi');
  const bd = await import('../server/sync/baglanti-dagitim');
  const cu = await import('../server/sync/catch-up');
  let tik = opts.tik;
  let kisa: NodeJS.Timeout[] = [];
  const baslat = () => {
    if (tik) {
      const soru = () => void bd.connectionsTick();
      const isler = [() => void lm.flushOutbox(), () => void sg.stokKuyrugunuGonder(), () => void sb.stokBelgeKuyrugunuGonder(), () => void lm.bekleyenGunHaberi()];
      // TCP denemesi gerçek ağa çıkmaz: zaman aşımında panelin bilgisayarına yine bağlanılır (internet var, panel susuyor)
      const baglanilir = async (_host: string, port: number) => (port === 7 ? uzaktanHali !== 'yok' : panel.hal !== 'ulasilmaz');
      for (const t of cu.startCatchUp()) clearInterval(t);
      kisa = [setTimeout(soru, 45_000), setInterval(soru, bd.PULL_MS), ...isler.map((f) => setInterval(f, tik)), setInterval(() => void cu.probeTick(baglanilir), cu.PROBE_MS)];
      return;
    }
    process.env.ASILPOS_NO_JOBS = '0';
    // `tik`li testte Uzaktan'ın kendi zamanlayıcıları (canlı özet, raporlar, komutlar) kurulmaz
    const bulut = env.cloudUrl;
    if (opts.tik) env.cloudUrl = '';
    jobs.startJobs();
    env.cloudUrl = bulut;
  };
  const durdur = () => {
    for (const t of kisa) clearInterval(t);
    kisa = [];
    jobs.stopJobs();
    process.env.ASILPOS_NO_JOBS = '1';
  };
  const { ulid } = await import('../server/lib/ids');
  let zNo = 500;
  /** Bellekteki durum: süreç yeniden başlayınca bunlar kaybolur, veritabanı kalır */
  const bellegiUnut = async () => {
    (await import('../server/lib/internet')).resetInternet();
    cu.resetCatchUp();
    (await import('../server/lib/panel-durumu')).resetPanelDurumu();
  };
  return {
    h,
    panel,
    db,
    schema,
    lm,
    ilerle,
    baslat,
    durdur,
    /** AsilPOS Uzaktan'ın yanıtı: durum kodu ya da `yok` (internet yok) */
    uzaktanHali: (h: number | 'yok') => void (uzaktanHali = h),
    /** Kapanmış, satışsız gerçek bir iş günü o an giden kutusuna girer (gün kapanışındaki gibi, hemen denenir); `kuyruksuz`: girmez */
    gunKapat(date: string, opts: { gonder?: boolean; kuyruksuz?: boolean } = {}): string {
      const id = ulid();
      const at = Date.now();
      db.insert(schema.businessDays).values({ id, date, zNo: ++zNo, openedAt: at - 12 * SAAT, openingCash: 0, closedAt: at, trainingDay: false }).run();
      if (opts.kuyruksuz) return id;
      lm.enqueueDay(id);
      if (opts.gonder !== false) void lm.flushOutbox();
      return id;
    },
    /** Günün giden kutusundaki en yeni kaydı */
    kayit(date: string) {
      return db.select().from(schema.outbox).all().filter((r) => r.target === 'lafmaliyet' && r.dedupeKey === `gun:${date}`).at(-1);
    },
    /** Kasa kesinti sürerken kapanıp açıldı */
    async yenidenBaslat() {
      durdur();
      await bellegiUnut();
      baslat();
    },
    /** Yeni kesit: saat ileri alınır, giden kutusu ve günler boş, panel ayakta, zamanlayıcılar çalışır (`tamami`: bütün işlerle) */
    async kesit(an: number, o: { tamami?: boolean } = {}) {
      tik = o.tamami ? undefined : opts.tik;
      durdur();
      vi.setSystemTime(an);
      await sorgulariBirak();
      db.delete(schema.outbox).run();
      db.delete(schema.businessDays).run();
      const { eq, or, like } = await import('drizzle-orm');
      const S = schema.syncState;
      db.delete(S).where(or(like(S.key, 'lafmaliyet.%'), like(S.key, 'bildirim.%'), eq(S.key, 'stok.belgeler'))).run();
      Object.assign(panel, { hal: 'iyi', uc: new Map(), gunYaniti: new Map(), tek: [], secim: null, gecikme: null, ek: {}, istekler: [], kabul: [], girisler: [], bildirimler: [], uzaktan: [] });
      uzaktanHali = 200;
      await bellegiUnut();
      for (const [who, pin] of Object.entries(PINS)) await h.login(who, pin);
      baslat();
    },
    kapat() {
      durdur();
      vi.useRealTimers();
      globalThis.fetch = gercek;
      h.cleanup();
    },
  };
}
export type KesintiKasasi = Awaited<ReturnType<typeof kesintiKasasi>>;
