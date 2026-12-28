import { readFileSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { paraAyarla } from '@shared/money';
import { gerekenProfilSeviyesi, PROFIL_SEVIYESI, profilEngeli, VARSAYILAN_PROFIL } from '@shared/profil';
import { addDays, businessDate } from '@shared/time';
import type { OrderDTO, PaymentMethodDTO } from '@shared/types';
import { gunParasi, GunParaHatasi, toTL, TRY_GOVDESI } from '../server/sync/gun-parasi';
import { type Harness, startApp } from './harness';

/**
 * Gün yükünde para birimi ve mobil para, kasanın payı (KP-8 K1–K4; docs/03-ENTEGRASYON.md §4 "Para birimi ve mobil para",
 * docs/hesap-sozlesmesi.md §1, §5). Türkiye'de hiçbir şey değişmez: profili varsayılan kasanın gövdesinde `currency` yok,
 * tutarlar bugünkü `toTL` (altın gövdeler: tests/lafmaliyet-gun.test.ts, tests/kabul-gunu.test.ts ve ötekiler değişmeden
 * geçer). Kenya profilinde (KES, kesir 0) gövde `currency: "KES"`, tam şilin tutarlar, iki ondalıklı KDV vergisi ve mobil
 * para `kind: "mobil"` taşır. Panelin iki yeni yanıtı (503 currency_not_ready, 409 currency_mismatch) günü kaybettirmez;
 * öteki yanıtların işlenişi aynı.
 */

interface Reply {
  status: number;
  body: unknown;
  headers?: Record<string, string>;
}

let h: Harness;
let panel: Server;
const posts: { date?: string; currency?: unknown; payments?: { name: string; zField: string; kind: string; amount: number }[] }[] = [];
const ok200 = (body: { date?: string } | null): Reply => ({ status: 200, body: { ok: true, date: body?.date, counted: true, switchDay: '2026-11-22', nextOpening: null } });
let dayReply: (body: { date?: string } | null) => Reply = ok200;

const today = businessDate(Date.now());
let back = 0;

const KE = { v: 1, ulke: 'KE', isTuru: 'perakende', sektor: 'ev_yasam', paraBirimi: 'KES', yerel: 'en-KE', kesir: 0, dil: 'en', vergi: { varsayilan: 'B', kodlar: [{ kod: 'B', oran: 16 }, { kod: 'E', oran: 8 }, { kod: 'C', oran: 0 }, { kod: 'A', oran: 0, muaf: true }] }, ozellikler: ['barkod'] };
const NOT_READY = 'Asil yönetim paneli bu şubenin para birimini (KES) henüz kabul etmiyor; gün bekliyor, panel hazır olunca kendiliğinden gidecek';
const MISMATCH = 'Kasanın para birimi (KES) şubeninkiyle (TRY) uyuşmuyor; şube profili gelince gün yeniden gönderilecek';

beforeAll(async () => {
  panel = createServer((req, res) => {
    let raw = '';
    req.on('data', (c) => (raw += c));
    req.on('end', () => {
      const url = new URL(req.url ?? '/', 'http://x');
      const body = raw ? JSON.parse(raw) : null;
      if (url.pathname === '/api/pos/gun') posts.push(body);
      const reply: Reply =
        url.pathname === '/api/pos/gun'
          ? dayReply(body)
          : url.pathname === '/api/panel/pos/urunler'
            ? { status: 200, body: { version: 1, items: [] } }
            : { status: 404, body: { error: 'not_found' } };
      res.writeHead(reply.status, { 'content-type': 'application/json', ...reply.headers });
      res.end(JSON.stringify(reply.body));
    });
  });
  await new Promise<void>((r) => panel.listen(0, '127.0.0.1', r));
  const at = `http://127.0.0.1:${(panel.address() as AddressInfo).port}`;
  h = await startApp({ LAFMALIYET_URL: at, LAFMALIYET_SYNC_SECRET: 'z'.repeat(48) });
});

afterAll(() => {
  paraAyarla(null);
  panel.close();
  h.cleanup();
});

async function mod() {
  const { db, schema } = await import('../server/db/client');
  const { eq, isNull, and } = await import('drizzle-orm');
  const lm = await import('../server/sync/lafmaliyet');
  const openRow = () => db.select().from(schema.businessDays).where(isNull(schema.businessDays.closedAt)).get();
  const outRow = (date: string) => db.select().from(schema.outbox).where(and(eq(schema.outbox.target, 'lafmaliyet'), eq(schema.outbox.dedupeKey, `gun:${date}`))).get()!;
  const audits = (action: string) => db.select().from(schema.auditLog).where(eq(schema.auditLog.action, action)).all();
  return { db, schema, eq, lm, openRow, outRow, audits };
}

const method = (name: string) => h.boot.paymentMethods.find((m) => m.name === name)!;

/** Bir gün açılıp geçmiş bir tarihe alınarak kapatılır (bir tarihe tek Z); `sell` gün açıkken satış yapar */
async function closeBack(opening: number, sell?: () => Promise<void>) {
  const { db, schema, eq, openRow } = await mod();
  await h.ok('kasa', 'POST', '/cash/day/open', { openingCash: opening, reason: 'Deneme' });
  const open = openRow()!;
  // Satış bugünün gününde (eski güne satış yazılmaz), sonra gün geçmişe alınır
  await sell?.();
  const date = addDays(today, -60 + ++back);
  db.update(schema.businessDays).set({ date }).where(eq(schema.businessDays.id, open.id)).run();
  await h.ok('mudur', 'POST', '/cash/day/close', { countedCash: null });
  return { id: open.id, date };
}

const decimals = (n: number) => (String(n).split('.')[1] ?? '').length;

describe('gövdenin parası (saf)', () => {
  it('Türk lirası: bugünkü toTL (denetim yok, alan yok); kesir 2 profili aynı nesne', () => {
    const p = gunParasi(VARSAYILAN_PROFIL);
    expect(p).toBe(TRY_GOVDESI);
    expect(p.currency).toBeNull();
    for (const k of [0, 1, 1050, 8550, -1234, 526049, 12.6]) {
      expect(p.tutar(k, 'x')).toBe(toTL(k));
      expect(p.vergi(k)).toBe(toTL(k));
      expect(p.kdvSatiri(k, 1050)).toEqual({ base: toTL(k), vat: toTL(1050) });
      expect(toTL(k)).toBe(Math.round(k) / 100);
    }
  });

  it('KES (kesir 0): tutar tam şilin; tam olmayan tutar yuvarlanmaz, hata alanı ve tutarı söyler', () => {
    const p = gunParasi({ paraBirimi: 'KES', kesir: 0 });
    expect(p.currency).toBe('KES');
    expect(p.tutar(526000, 'z.cash')).toBe(5260);
    expect(p.tutar(-100, 'z.cashDiff')).toBe(-1);
    expect(p.tutar(0, 'z.cash')).toBe(0);
    let err: unknown;
    try {
      p.tutar(526050, 'z.cash');
    } catch (e) {
      err = e;
    }
    expect(err).toBeInstanceOf(GunParaHatasi);
    expect((err as GunParaHatasi).status).toBe(422);
    expect((err as GunParaHatasi).code).toBe('tam_birim');
    expect((err as Error).message).toBe('z.cash tutarı (5260.50 KES) tam şilin değil; tutarlar yuvarlanmadan gönderilmez, gün sonu gövdesi kurulmadı');
    // KDV: matrah tam şiline yarım-yukarı (hesap sözleşmesi §1), vergi = oranın neti − matrah (§6), en çok iki ondalık;
    // matrah + vergi = net (panel dökümü yalnız Σ(matrah + vergi) = ciro iken kullanır)
    expect(p.vergi(72552)).toBe(725.52);
    expect(p.kdvSatiri(453448, 72552)).toEqual({ base: 4534, vat: 726 });
    expect(p.kdvSatiri(453450, 72550)).toEqual({ base: 4535, vat: 725 });
    // İncelemenin örneği: %10, net 10.167 şilin (matrah 9.242,73 → 9.243, vergi 924,27 değil 924)
    expect(p.kdvSatiri(924273, 92427)).toEqual({ base: 9243, vat: 924 });
    // Net tam şilin değilse vergi iki ondalık kalır, toplam yine net
    const kesirli = p.kdvSatiri(924273, 92477);
    expect(kesirli).toEqual({ base: 9243, vat: 924.5 });
    expect(Math.round((kesirli.base + kesirli.vat) * 100)).toBe(924273 + 92477);
  });

  it('kesir 1: en çok bir ondalık; TRY dışında kesir 2 de denetimsiz ama alanlı', () => {
    const p = gunParasi({ paraBirimi: 'KES', kesir: 1 });
    expect(p.tutar(526050, 'x')).toBe(5260.5);
    expect(() => p.tutar(526055, 'x')).toThrow(/en çok bir ondalıklı değil/);
    const k2 = gunParasi({ paraBirimi: 'KES', kesir: 2 });
    expect(k2.currency).toBe('KES');
    expect(k2.tutar(526055, 'x')).toBe(5260.55);
  });
});

describe('profil seviyesi (gün sonu gövdesi profile bağlandı: 4; vergi oranları profilden: 5, tests/vergi-oranlari.test.ts)', () => {
  it('iki kopya eşit ve en az 4; varsayılan profilli kasanın güncellemesi engellenmez', async () => {
    expect(PROFIL_SEVIYESI).toBeGreaterThanOrEqual(4);
    expect(readFileSync('scripts/kasa/windows/kurulum/guncelle.mjs', 'utf8')).toContain(`export const PROFIL_SEVIYESI = ${PROFIL_SEVIYESI};`);
    expect(gerekenProfilSeviyesi(null)).toBe(0);
    expect(gerekenProfilSeviyesi(VARSAYILAN_PROFIL)).toBe(0);
    // Profilsiz kasa seviyesi 0 (eski) derlemeye de iner, Kenya kasası 3'e inmez
    expect(profilEngeli(0, 0)).toBe(false);
    expect(profilEngeli(gerekenProfilSeviyesi(null), 3)).toBe(false);
    expect(profilEngeli(PROFIL_SEVIYESI, 3)).toBe(true);
  });
});

describe('Türkiye: varsayılan profil', () => {
  it('gövdede currency yok; tutarlar TL iki ondalık; mobil para seçilemez', async () => {
    const { lm } = await mod();
    // Kurulum modundaki gün (eğitim günü) gönderilmez ama gövdesi kurulur
    await h.ok('kasa', 'POST', '/cash/day/open', { openingCash: 10050 });
    const { openRow } = await mod();
    const id = openRow()!.id;
    let o = await h.ok<OrderDTO>('kasa', 'POST', '/orders', { type: 'tezgah' });
    o = await h.ok<OrderDTO>('kasa', 'POST', `/orders/${o.id}/items`, { items: [{ productId: h.boot.products.find((p) => p.name === 'Brownie')!.id, qty: 1 }] });
    await h.ok('kasa', 'POST', `/orders/${o.id}/payments`, { methodId: method('Nakit').id, amount: o.total });
    // Bugünün yeri boşalsın (bir tarihe tek gün): gün geçmişe alınır
    const { db, schema, eq } = await mod();
    db.update(schema.businessDays).set({ date: addDays(today, -60 + ++back) }).where(eq(schema.businessDays.id, id)).run();
    await h.ok('mudur', 'POST', '/cash/day/close', { countedCash: null });
    const body = lm.buildDayPayload(id) as Record<string, unknown> & { z: { openingCash: number } };
    expect('currency' in body).toBe(false);
    expect(Object.keys(body).slice(0, 8)).not.toContain('currency');
    expect(body.z.openingCash).toBe(100.5);
    // Ödeme türleri: mobil para Türkiye'de reddedilir
    const r = await h.call<{ code: string; error: string }>('patron', 'POST', '/admin/payment-methods', { name: 'M-Pesa', kind: 'mobil', zField: 'other' });
    expect([r.status, r.json.code]).toEqual([400, 'mobil_profil']);
  });
});

describe('Kenya profili (KES, kesir 0)', () => {
  let mpesa: PaymentMethodDTO;
  let kesDay: { id: string; date: string };

  beforeAll(async () => {
    const { profilHaber } = await import('../server/sync/panel-profil');
    expect(profilHaber(KE)).toBe('uygulandi');
    const { updateSettings } = await import('../server/lib/settings');
    updateSettings({ demoMode: false, okcProvider: 'kapali' });
    // Mobil para yalnız Diğer alanına
    const bad = await h.call<{ code: string }>('patron', 'POST', '/admin/payment-methods', { name: 'M-Pesa', kind: 'mobil', zField: 'card' });
    expect([bad.status, bad.json.code]).toEqual([400, 'mobil_alan']);
    await h.ok('patron', 'POST', '/admin/payment-methods', { name: 'M-Pesa', kind: 'mobil', zField: 'other', color: '#2e7d32', sort: 5 });
    await h.ok('patron', 'POST', '/admin/products', { categoryId: h.boot.categories[0]!.id, name: 'Kikoy Throw', price: 526000, kdvRate: 16 });
    Object.assign(h.boot, await h.acilis('kasa'));
    mpesa = h.boot.paymentMethods.find((m) => m.name === 'M-Pesa')!;
    expect(mpesa.kind).toBe('mobil');
  });

  async function sellKikoy() {
    const kikoy = h.boot.products.find((p) => p.name === 'Kikoy Throw')!;
    let o = await h.ok<OrderDTO>('mudur', 'POST', '/orders', { type: 'tezgah' });
    o = await h.ok<OrderDTO>('mudur', 'POST', `/orders/${o.id}/items`, { items: [{ productId: kikoy.id, qty: 3 }] });
    // Yüzde indirim tam şiline yuvarlanır; adisyon indirimi satırlara tam şilinle dağılır
    o = await h.ok<OrderDTO>('mudur', 'POST', `/orders/${o.id}/discount`, { type: 'percent', value: 7, reason: 'Müdavim' });
    await h.ok('mudur', 'POST', `/orders/${o.id}/payments`, { methodId: method('Nakit').id, amount: 500000 });
    await h.ok('mudur', 'POST', `/orders/${o.id}/payments`, { methodId: mpesa.id, amount: o.total - 500000 });
  }

  it('gövde: currency KES (sube ardından), tutarlar tam şilin, KDV vergisi iki ondalık, mobil para kind mobil', async () => {
    const { lm } = await mod();
    dayReply = ok200;
    kesDay = await closeBack(500000, sellKikoy);
    const body = lm.buildDayPayload(kesDay.id) as Record<string, unknown> & {
      z: Record<string, unknown> & { vat: { rate: number; base: number; vat: number }[]; zTotal: number };
      lines: { revenue: number; gross: number; listPrices?: { price: number }[] }[];
      payments: { name: string; zField: string; kind: string; amount: number }[];
      discountLines: { amount: number; value: number; type: string }[];
    };
    const keys = Object.keys(body);
    expect(body.currency).toBe('KES');
    expect(keys.indexOf('currency')).toBe(keys.indexOf('sube') + 1);
    // Z'nin bütün tutarları tam şilin
    for (const [k, v] of Object.entries(body.z)) if (typeof v === 'number' && k !== 'zNo' && k !== 'receipts') expect([k, Number.isInteger(v)]).toEqual([k, true]);
    expect(body.z.zTotal).toBe(14675); // 3 × 5.260 = 15.780; %7 indirim 1.104,6 → 1.105 şilin
    expect(body.z.openingCash).toBe(5000);
    for (const l of body.lines) {
      expect(Number.isInteger(l.revenue) && Number.isInteger(l.gross)).toBe(true);
      for (const p of l.listPrices ?? []) expect(Number.isInteger(p.price)).toBe(true);
    }
    expect(body.lines.find((l) => l.listPrices)?.listPrices).toEqual([{ price: 5260, qty: 3 }]);
    for (const d of body.discountLines) expect(Number.isInteger(d.amount)).toBe(true);
    // KDV: matrah tam şilin, vergi en çok iki ondalık; matrah + vergi = ciro (sapma yok)
    expect(body.z.vat).toHaveLength(1);
    const [vat] = body.z.vat;
    expect(vat!.rate).toBe(16);
    expect(Number.isInteger(vat!.base)).toBe(true);
    expect(decimals(vat!.vat)).toBeLessThanOrEqual(2);
    expect(Math.round((vat!.base + vat!.vat) * 100)).toBe(body.z.zTotal * 100);
    // Mobil para: Diğer'in içinde, kind mobil
    const m = body.payments.find((p) => p.name === 'M-Pesa')!;
    expect(m).toEqual({ name: 'M-Pesa', zField: 'other', channel: null, count: 1, amount: 9675, kind: 'mobil' });
    expect(body.z.other).toBe(9675);
    expect(body.z.cash).toBe(5000);
  });

  it('gönderilen gövde de currency taşır; 200 alınca gün gitti', async () => {
    const { lm, outRow } = await mod();
    await lm.flushOutbox();
    expect(outRow(kesDay.date).sentAt).not.toBeNull();
    const sent = posts.at(-1)!;
    expect(sent.currency).toBe('KES');
    expect(sent.payments?.find((p) => p.kind === 'mobil')?.zField).toBe('other');
  });

  it('503 currency_not_ready: park yok, alarm yok, Retry-After taban, metin doğru, sıradaki günler tıkanmaz; panel hazır olunca gider', async () => {
    const { lm, db, schema, eq, outRow, audits } = await mod();
    const rejectedBefore = audits('sync.lafmaliyet_rejected').length;
    dayReply = () => ({ status: 503, body: { error: 'currency_not_ready', currency: 'KES' }, headers: { 'retry-after': '3600' } });
    const a = await closeBack(500000);
    const b = await closeBack(500000);
    const before = posts.length;
    await lm.flushOutbox();
    // İki gün de denendi: biri ötekini tıkamaz
    expect(posts.length - before).toBe(2);
    for (const d of [a, b]) {
      const row = outRow(d.date);
      expect(row.sentAt).toBeNull();
      expect(row.response).toEqual({ parked: 'currency_not_ready' });
      expect(row.lastError).toBe(NOT_READY);
      const wait = row.nextAttemptAt - Date.now();
      expect(wait).toBeGreaterThan(3600_000 - 60_000);
      expect(wait).toBeLessThanOrEqual(3600_000);
    }
    expect(audits('sync.lafmaliyet_rejected')).toHaveLength(rejectedBefore);
    // İnternet dönüşü panelin kapısını açmaz: eşitleme bu günleri yeniden göndermez, beklemeleri (Retry-After tabanı)
    // değişmez, internet bekleyen kayıt da sayılmazlar
    const cu = await import('../server/sync/catch-up');
    cu.resetCatchUp();
    const waits = [a, b].map((d) => outRow(d.date).nextAttemptAt);
    const beforeCatchUp = posts.length;
    await cu.catchUp();
    expect(posts.length).toBe(beforeCatchUp);
    expect([a, b].map((d) => outRow(d.date).nextAttemptAt)).toEqual(waits);
    expect(cu.pendingCounts().lafmaliyet).toBe(0);
    // Durum: hata değil, "bekliyor" ve nedeni
    const st = lm.lafmaliyetStatus();
    expect(st.failing).toBe(0);
    expect(st.lastError).toBeNull();
    expect(st.waiting).toBe(2);
    expect(st.waitingDays).toEqual([`gun:${a.date}`, `gun:${b.date}`]);
    expect(st.waitingReason).toBe(NOT_READY);
    // Elle "Gönder" nedeni yazar
    const push = await h.call<{ error: string }>('patron', 'POST', `/sync/lafmaliyet/gun/${a.id}/push`);
    expect(push.status).toBe(502);
    expect(push.json.error).toBe(`Gün gönderilmedi: ${NOT_READY}`);
    // Retry-After'sız 503'te bekleme bugünkü üstel düzen (ikinci deneme: 4 dk)
    dayReply = () => ({ status: 503, body: { error: 'currency_not_ready', currency: 'KES' } });
    db.update(schema.outbox).set({ nextAttemptAt: 0 }).where(eq(schema.outbox.dedupeKey, `gun:${b.date}`)).run();
    await lm.flushOutbox();
    const wait = outRow(b.date).nextAttemptAt - Date.now();
    expect(wait).toBeGreaterThan(4 * 60_000 - 60_000);
    expect(wait).toBeLessThanOrEqual(4 * 60_000);
    // Panel hazır: sırası gelen gün kendiliğinden gider (zamanı gelmiş sayılır)
    dayReply = ok200;
    db.update(schema.outbox).set({ nextAttemptAt: 0 }).where(eq(schema.outbox.target, 'lafmaliyet')).run();
    await lm.flushOutbox();
    expect(outRow(a.date).sentAt).not.toBeNull();
    expect(outRow(b.date).sentAt).not.toBeNull();
    expect(lm.lafmaliyetStatus()).not.toHaveProperty('waiting');
  });

  it('409 currency_mismatch: wrong_branch gibi (park yok, alarm yok, günde bir); panel şubenin para birimini düzeltince hemen yeniden', async () => {
    const { lm, outRow, audits } = await mod();
    const { profilHaber } = await import('../server/sync/panel-profil');
    const rejectedBefore = audits('sync.lafmaliyet_rejected').length;
    // Sahte panel para birimini gerçekten karşılaştırır: gövdenin birimi (yoksa TRY) şubeninkiyle aynı değilse 409
    let subeninBirimi = 'TRY';
    dayReply = (body) => {
      const currency = (body as { currency?: string } | null)?.currency ?? 'TRY';
      return currency === subeninBirimi ? ok200(body) : { status: 409, body: { error: 'currency_mismatch', currency, expected: subeninBirimi } };
    };
    const d = await closeBack(500000);
    await lm.flushOutbox();
    const row = outRow(d.date);
    expect(row.sentAt).toBeNull();
    expect(row.response).toEqual({ parked: 'currency_mismatch', expected: 'TRY' });
    expect(row.lastError).toBe(MISMATCH);
    const wait = row.nextAttemptAt - Date.now();
    expect(wait).toBeGreaterThan(lm.WRONG_BRANCH_RETRY_MS - 60_000);
    expect(wait).toBeLessThanOrEqual(lm.WRONG_BRANCH_RETRY_MS);
    expect(audits('sync.lafmaliyet_rejected')).toHaveLength(rejectedBefore);
    expect(lm.lafmaliyetStatus()).toMatchObject({ failing: 0, waiting: 1, waitingReason: MISMATCH });
    const push = await h.call<{ error: string }>('patron', 'POST', `/sync/lafmaliyet/gun/${d.id}/push`);
    expect(push.json.error).toBe(`Gün gönderilmedi: ${MISMATCH}`);
    const bekleyen = () => outRow(d.date).nextAttemptAt - Date.now();
    // Panelin TRY profili kasada kilitli (gerçek kullanım): gövde KES kalır, öne alınmaz (aynı gövde yine 409 alırdı)
    expect(profilHaber({ ...KE, paraBirimi: 'TRY', kesir: 2 })).toBe('kilitli');
    expect(bekleyen()).toBeGreaterThan(lm.WRONG_BRANCH_RETRY_MS - 60_000);
    // Yalnız dil değişse de (uygulandı) şubenin birimi hâlâ TRY: öne alınmaz
    expect(profilHaber({ ...KE, paraBirimi: 'TRY', kesir: 2, dil: 'tr' })).toBe('kilitli');
    expect(bekleyen()).toBeGreaterThan(lm.WRONG_BRANCH_RETRY_MS - 60_000);
    // Panel şubeyi KES'e düzeltti: profil kasadakiyle aynı ('ayni') ama gün hemen öne alınır, zamanlayıcı gönderir
    subeninBirimi = 'KES';
    const sent = posts.length;
    expect(profilHaber(KE)).toBe('ayni');
    expect(bekleyen()).toBeLessThanOrEqual(0);
    expect(outRow(d.date).response).toEqual({ parked: 'currency_mismatch', expected: 'TRY', denendi: 'KES' });
    await lm.flushOutbox();
    expect(outRow(d.date).sentAt).not.toBeNull();
    expect(posts.slice(sent).map((p) => p.currency)).toEqual(['KES']);

    // Aynı haber günü bir kez öne alır: profil KES derken panel hâlâ TRY bekliyorsa (tutarsız panel) bir deneme, sonra
    // günlük deneme; her 10 dakikalık soruda yeniden gitmez
    subeninBirimi = 'TRY';
    const e = await closeBack(500000);
    await lm.flushOutbox();
    expect(outRow(e.date).response).toEqual({ parked: 'currency_mismatch', expected: 'TRY' });
    expect(profilHaber(KE)).toBe('ayni');
    expect(outRow(e.date).nextAttemptAt).toBeLessThanOrEqual(Date.now());
    const once = posts.length;
    await lm.flushOutbox();
    expect(posts.length).toBe(once + 1);
    expect(outRow(e.date).response).toEqual({ parked: 'currency_mismatch', expected: 'TRY', denendi: 'KES' });
    expect(profilHaber(KE)).toBe('ayni');
    expect(outRow(e.date).nextAttemptAt - Date.now()).toBeGreaterThan(lm.WRONG_BRANCH_RETRY_MS - 60_000);
    // Günlük deneme sırası gelince gider (panel düzeldi)
    subeninBirimi = 'KES';
    const { db, schema, eq } = await mod();
    db.update(schema.outbox).set({ nextAttemptAt: 0 }).where(eq(schema.outbox.dedupeKey, `gun:${e.date}`)).run();
    await lm.flushOutbox();
    expect(outRow(e.date).sentAt).not.toBeNull();
    dayReply = ok200;
  });

  it('409 currency_mismatch şube değişince de hemen yeniden (retryWrongBranch)', async () => {
    const { lm, outRow } = await mod();
    dayReply = () => ({ status: 409, body: { error: 'currency_mismatch', currency: 'KES', expected: 'TRY' } });
    const d = await closeBack(500000);
    await lm.flushOutbox();
    expect(outRow(d.date).response).toEqual({ parked: 'currency_mismatch', expected: 'TRY' });
    expect(lm.retryWrongBranch()).toBe(1);
    expect(lm.retryCurrencyMismatch('KES')).toBe(0);
    dayReply = ok200;
    await lm.flushOutbox();
    expect(outRow(d.date).sentAt).not.toBeNull();
  });

  it('öteki yanıtların işlenişi aynı: 400, 409 z_conflict, 413, 422 park ve alarm; wrong_branch günde bir; 5xx ve öteki 503 üstel bekleme', async () => {
    const { lm, db, schema, eq, outRow, audits } = await mod();
    const cases: { reply: Reply; parked: boolean; daily?: boolean; text: RegExp; mark: unknown }[] = [
      { reply: { status: 400, body: { error: 'invalid', field: 'lines.0.qty' } }, parked: true, text: /^Asil yönetim paneli reddetti: HTTP 400 \(invalid: lines\.0\.qty\)\. Kendiliğinden yeniden denenmez/, mark: null },
      { reply: { status: 409, body: { error: 'z_conflict', zNo: 1 } }, parked: true, text: /^Asil yönetim paneli reddetti: HTTP 409 \(z_conflict\)\. Asil yönetim panelinde bu güne Z 1 kayıtlı/, mark: null },
      { reply: { status: 413, body: { error: 'too_large' } }, parked: true, text: /HTTP 413 \(too_large\)\. Kendiliğinden yeniden denenmez/, mark: null },
      { reply: { status: 422, body: { error: 'x' } }, parked: true, text: /HTTP 422 \(x\)\. Kendiliğinden yeniden denenmez/, mark: null },
      { reply: { status: 409, body: { error: 'wrong_branch', sube: 'marina', expected: 'tuzla' } }, parked: true, daily: true, text: /günde bir kendiliğinden yeniden denenir/, mark: { parked: 'wrong_branch' } },
      { reply: { status: 503, body: { error: 'maintenance' }, headers: { 'retry-after': '3600' } }, parked: false, text: /^HTTP 503 \(maintenance\): Asil yönetim paneli şu an yanıt vermiyor; bekleyen kayıtlar kasada durur, panel açılınca kendiliğinden gider$/, mark: undefined },
      { reply: { status: 500, body: { error: 'server_error' } }, parked: false, text: /^HTTP 500 \(server_error\): Asil yönetim paneli şu an yanıt vermiyor; bekleyen kayıtlar kasada durur, panel açılınca kendiliğinden gider$/, mark: undefined },
      { reply: { status: 502, body: null }, parked: false, text: /^HTTP 502: Asil yönetim paneli şu an yanıt vermiyor/, mark: undefined },
    ];
    for (const c of cases) {
      const alarms = audits('sync.lafmaliyet_rejected').length;
      dayReply = () => c.reply;
      const d = await closeBack(500000);
      await lm.flushOutbox();
      const row = outRow(d.date);
      const wait = row.nextAttemptAt - Date.now();
      expect([c.reply.status, row.sentAt, row.attempts]).toEqual([c.reply.status, null, 1]);
      expect(row.lastError).toMatch(c.text);
      if (c.parked) {
        expect(row.response).toEqual(c.mark);
        if (c.daily) expect(wait).toBeLessThanOrEqual(lm.WRONG_BRANCH_RETRY_MS);
        else expect(wait).toBeGreaterThan(300 * 86400_000);
        // Kalıcı ret ve şube reti patrona bir kez bildirilir (bugünkü gibi)
        expect(audits('sync.lafmaliyet_rejected')).toHaveLength(alarms + 1);
      } else {
        // Geçici: ilk bekleme 2 dk (Retry-After okunmaz), alarm yok, işaret yok
        expect(wait).toBeGreaterThan(60_000);
        expect(wait).toBeLessThanOrEqual(120_000);
        // Park işareti yok; yalnız son denemenin anı (gün sırası)
        expect(row.response).toEqual({ denendi: expect.any(Number) });
        expect(audits('sync.lafmaliyet_rejected')).toHaveLength(alarms);
      }
      expect(lm.lafmaliyetStatus().failing).toBeGreaterThan(0);
      db.delete(schema.outbox).where(eq(schema.outbox.id, row.id)).run();
    }
    expect(lm.lafmaliyetStatus()).not.toHaveProperty('waiting');
  });

  it('tam şilin olmayan tutar: gövde kurulmaz, sessizce yuvarlanmaz; neden denetim kaydında, "Gönder" 422 tam_birim', async () => {
    const { lm, db, schema, eq, audits } = await mod();
    dayReply = ok200;
    const d = await closeBack(500000);
    await lm.flushOutbox();
    // Bozuk kayıt (KP-5a buna izin vermez; elle yazılır): beklenen açılış kuruşlu
    db.update(schema.businessDays).set({ expectedOpening: 500050 }).where(eq(schema.businessDays.id, d.id)).run();
    expect(() => lm.buildDayPayload(d.id)).toThrow(GunParaHatasi);
    const before = posts.length;
    const r = await h.call<{ code: string; error: string }>('patron', 'POST', `/sync/lafmaliyet/gun/${d.id}/push`);
    expect([r.status, r.json.code]).toEqual([422, 'tam_birim']);
    expect(r.json.error).toMatch(/tutarı \(5000\.50 KES\) tam şilin değil; tutarlar yuvarlanmadan gönderilmez/);
    expect(posts.length).toBe(before);
    const failed = audits('sync.lafmaliyet_failed').filter((a) => a.entityId === d.id);
    expect(failed).toHaveLength(1);
    expect(failed[0]!.message).toMatch(/gövde kurulamadı \(z\.expectedOpening tutarı \(5000\.50 KES\) tam şilin değil/);
  });

  it('karışık oranlı gün (%0, %8, %16, adisyon indirimi, M-Pesa): her oranda matrah + vergi = oranın neti, toplam = ciro', async () => {
    const { lm } = await mod();
    dayReply = ok200;
    const cat = h.boot.categories[0]!.id;
    await h.ok('patron', 'POST', '/admin/products', { categoryId: cat, name: 'Sabuni', price: 35000, kdvRate: 8 });
    await h.ok('patron', 'POST', '/admin/products', { categoryId: cat, name: 'Unga', price: 21700, kdvRate: 0 });
    Object.assign(h.boot, await h.acilis('kasa'));
    const urun = (name: string) => h.boot.products.find((p) => p.name === name)!.id;
    const d = await closeBack(500000, async () => {
      let o = await h.ok<OrderDTO>('mudur', 'POST', '/orders', { type: 'tezgah' });
      o = await h.ok<OrderDTO>('mudur', 'POST', `/orders/${o.id}/items`, {
        items: [
          { productId: urun('Kikoy Throw'), qty: 1 },
          { productId: urun('Sabuni'), qty: 7 },
          { productId: urun('Unga'), qty: 3 },
        ],
      });
      o = await h.ok<OrderDTO>('mudur', 'POST', `/orders/${o.id}/discount`, { type: 'percent', value: 7, reason: 'Müdavim' });
      await h.ok('mudur', 'POST', `/orders/${o.id}/payments`, { methodId: mpesa.id, amount: o.total });
    });
    const body = lm.buildDayPayload(d.id) as { z: { vat: { rate: number; base: number; vat: number }[]; zTotal: number }; payments: { kind?: string; amount: number }[] };
    expect(body.z.vat.map((v) => v.rate)).toEqual([0, 8, 16]);
    let toplam = 0;
    for (const v of body.z.vat) {
      expect([v.rate, Number.isInteger(v.base), decimals(v.vat) <= 2]).toEqual([v.rate, true, true]);
      toplam += Math.round((v.base + v.vat) * 100);
    }
    expect(body.z.vat.find((v) => v.rate === 0)!.vat).toBe(0);
    expect(toplam).toBe(body.z.zTotal * 100);
    expect(body.payments.find((p) => p.kind === 'mobil')?.amount).toBe(body.z.zTotal);
  });

  it('"Geçmiş günleri gönder": gövdesi kurulamayan gün atlanır, nedeni denetim kaydında kalır; sağlam günler kuyruğa girer', async () => {
    const { lm, db, schema, eq, outRow, audits } = await mod();
    dayReply = ok200;
    const bad = await closeBack(500000);
    const good = await closeBack(500000);
    // Kapanışta kuyruğa giren kayıtlar silinir (gönderilmemiş kapanmış günler), sonra biri bozulur (KP-5a buna izin vermez)
    for (const d of [bad, good]) db.delete(schema.outbox).where(eq(schema.outbox.dedupeKey, `gun:${d.date}`)).run();
    db.update(schema.businessDays).set({ expectedOpening: 500050 }).where(eq(schema.businessDays.id, bad.id)).run();
    const failedBefore = audits('sync.lafmaliyet_failed').filter((a) => a.entityId === bad.id).length;
    const r = await h.call<{ queued: number; days: string[]; training: number; failed?: number; failedDays?: string[] }>('patron', 'POST', '/sync/lafmaliyet/backfill', { from: bad.date, to: good.date });
    expect(r.status).toBe(200);
    expect(r.json).toEqual({ queued: 1, days: [good.date], training: 0, failed: 1, failedDays: [bad.date] });
    // Neden denetim kaydında (işlem geri alınmadı), geçmiş gün kaydı atlananı sayar
    const failed = audits('sync.lafmaliyet_failed').filter((a) => a.entityId === bad.id);
    expect(failed).toHaveLength(failedBefore + 1);
    expect(failed.at(-1)!.message).toMatch(/gövde kurulamadı \(z\.expectedOpening tutarı \(5000\.50 KES\) tam şilin değil/);
    const backfill = audits('sync.lafmaliyet_backfill').at(-1)!;
    expect(backfill.message).toMatch(/: 1 gün \(.+\); 1 günün gövdesi kurulamadı, gönderilmedi$/);
    expect(backfill.data).toMatchObject({ days: [good.date], failed: [bad.date] });
    // Sağlam gün gider; bozuk günün kaydı yok
    await lm.flushOutbox();
    expect(outRow(good.date).sentAt).not.toBeNull();
    expect(db.select().from(schema.outbox).where(eq(schema.outbox.dedupeKey, `gun:${bad.date}`)).get()).toBeUndefined();
    // Yeniden basmak alarmı ikinci kez yazmaz (bildirim işareti de kaldı); yalnız bozuk gün kaldıysa hata söylenir
    const again = await h.call<{ queued: number; failed?: number }>('patron', 'POST', '/sync/lafmaliyet/backfill', { from: bad.date, to: good.date });
    expect(again.json).toMatchObject({ queued: 0, failed: 1 });
    expect(audits('sync.lafmaliyet_failed').filter((a) => a.entityId === bad.id)).toHaveLength(failedBefore + 1);
  });
});
