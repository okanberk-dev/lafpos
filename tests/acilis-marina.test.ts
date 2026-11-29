import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import type { BootstrapDTO } from '@shared/types';
import { type Harness, PINS, startApp } from './harness';
import { ASIL, sahteLadmin } from './sahte-ladmin';

/**
 * Marina'ya dokunulmaz (docs/03-ENTEGRASYON.md §4d "Kapı"): zaten gerçek kullanımda olan kasada kasa açılışının hiçbir
 * parçası devreye girmez. Dört kasa hâli tek tek: gerçek kullanım başlamış (`liveSince`), şube kilitli (lafmaliyet bir
 * gün kabul etmiş), gerçek günü var (yarım geçiş), eski kasa işareti yazılı. Her birinde uçlar `{gerekli:false}`,
 * açılış verisinde şerit alanı yok, "Denemeyi bitir" ve "Geçişi tamamla" yanıtları bugünkü biçimde, ağ çağrısı sıfır.
 * Panel çalışır durumdadır ve yoklaması bellekte "var"dır (yeni kasa olsaydı açılış ladmin isterdi): kapı yine kapalı.
 * Sonda yeni kasa eski panelle (açılış ucu yok): bugünkü gibi.
 */

let h: Harness;
const panel = sahteLadmin();
const spy = vi.fn(panel.fetch);
const NEW_PIN = '482915';

/** Bugünkü yanıtların alanları (bu değişiklikten önceki sürüm) */
const DENEME_ALANLARI = ['counts', 'dayOpen', 'deneme', 'earlyRealDays', 'finalizeOnly', 'liveSince', 'mustChangeOwnPin', 'okcProvider', 'provenRealDays', 'realDays', 'samplePinUsers', 'trialDays'];
const BITIR_ALANLARI = ['already', 'backup', 'closedUsers', 'deleted'];
const TAMAMLA_ALANLARI = ['already', 'backup', 'closedUsers', 'deleted', 'finalized', 'purged'];
const ENTEGRASYON_ALANLARI = ['deneme', 'goLivePending', 'laffogatoPanel', 'laffogatoUrl', 'lafmaliyetPush', 'localStamps', 'okc', 'receiptPrinter', 'siteKaraoke', 'trainingDay'];

beforeAll(async () => {
  h = await startApp();
  vi.stubGlobal('fetch', spy);
  // Kasa yeniyken pencere bir kez açılmış: panel yoklandı ("var"), açılış ladmin isterdi
  expect(await h.ok('patron', 'GET', '/admin/acilis')).toMatchObject({ gerekli: true, adim: 'giris' });
  expect(spy).toHaveBeenCalledTimes(1);
  expect((await import('../server/sync/ladmin-acilis')).ladminGerekli()).toBe(true);
});
afterAll(() => {
  vi.unstubAllGlobals();
  h.cleanup();
});

async function mod() {
  const { db, schema } = await import('../server/db/client');
  const { eq } = await import('drizzle-orm');
  const { getSettings, setSyncState, updateSettings } = await import('../server/lib/settings');
  const { yeniKasa } = await import('../server/sync/acilis-kasa');
  const { ladminGerekli } = await import('../server/sync/ladmin-acilis');
  return { db, schema, eq, getSettings, setSyncState, updateSettings, yeniKasa, ladminGerekli };
}

/** Bütün günler ve hareketleri (hâller arasında temiz başlangıç) */
async function gunleriSil() {
  const { db, schema } = await mod();
  for (const t of [schema.fiscalReceipts, schema.payments, schema.orderItems, schema.orders, schema.cashMovements, schema.shiftCounts, schema.businessDays]) db.delete(t).run();
}

/** Kapı kapalı: uçlar `{gerekli:false}`, şerit yok, bugünkü alanlar, ağ çağrısı yok */
async function kapiKapali(who: string) {
  const { yeniKasa, ladminGerekli } = await mod();
  spy.mockClear();
  expect(yeniKasa()).toBe(false);
  expect(ladminGerekli()).toBe(false);
  expect(await h.ok(who, 'GET', '/admin/acilis')).toEqual({ gerekli: false });
  expect(await h.ok(who, 'POST', '/admin/acilis/giris', { eposta: ASIL.eposta, parola: ASIL.parola })).toEqual({ gerekli: false });
  expect(await h.ok(who, 'POST', '/admin/acilis/bagla', { sube: 'tuzla' })).toEqual({ gerekli: false });
  expect(await h.ok(who, 'POST', '/admin/acilis/ertele')).toEqual({ gerekli: false });
  const boot = await h.ok<BootstrapDTO>(who, 'GET', '/bootstrap');
  expect(Object.keys(boot.integrations).sort()).toEqual(ENTEGRASYON_ALANLARI);
  expect(Object.keys(await h.ok<object>(who, 'GET', '/admin/deneme')).sort()).toEqual(DENEME_ALANLARI);
  expect(Object.keys(await h.ok<object>(who, 'GET', '/admin/settings/branch-lock')).sort()).toEqual(['acceptedBranch', 'branchId', 'locked']);
  expect(spy).not.toHaveBeenCalled();
}

/** "Denemeyi bitir"in denetim kaydı bugünkü gibi: kasa açılışından söz etmez */
async function bitirKaydi() {
  const { db, schema } = await mod();
  const a = db.select().from(schema.auditLog).all().filter((r) => r.action === 'deneme.bitir').at(-1)!;
  expect(a.message).not.toMatch(/ladmin|Yönetim konsolu|doğrula/);
  expect(db.select().from(schema.auditLog).all().some((r) => r.action === 'personel.ilk')).toBe(false);
}

describe('Marina: kapı kapalı, bugünkü davranış', () => {
  it('1. gerçek kullanım başlamış (liveSince): "Denemeyi bitir" yalnız "zaten başladı" der', async () => {
    const { updateSettings } = await mod();
    updateSettings({ liveSince: Date.now() - 86_400_000, demoMode: false });
    await kapiKapali('patron');
    spy.mockClear();
    expect(await h.ok('patron', 'POST', '/admin/deneme/bitir', { pin: PINS.patron })).toEqual({ already: true, backup: null, deleted: null, closedUsers: [] });
    // Şube kimliği bugünkü gibi değişir (ladmin bağlantısı yok)
    expect((await h.call('patron', 'PUT', '/admin/settings', { branchId: 'kadikoy' })).status).toBe(200);
    expect((await h.call('patron', 'PUT', '/admin/settings', { branchId: 'marina' })).status).toBe(200);
    expect(spy).not.toHaveBeenCalled();
  });

  it('2. şube kilitli (lafmaliyet bir gün kabul etti): "Denemeyi bitir" bugünkü gibi biter', async () => {
    const { updateSettings, setSyncState, getSettings } = await mod();
    updateSettings({ liveSince: null, demoMode: true });
    setSyncState('lafmaliyet.push', { lastSuccessAt: Date.now() - 3_600_000, acceptedBranch: 'marina' });
    await kapiKapali('patron');
    spy.mockClear();
    const r = await h.ok<Record<string, unknown>>('patron', 'POST', '/admin/deneme/bitir', { pin: PINS.patron, newPin: NEW_PIN });
    expect(Object.keys(r).sort()).toEqual(BITIR_ALANLARI);
    expect(r.already).toBe(false);
    expect(getSettings().liveSince).not.toBeNull();
    await bitirKaydi();
    expect(spy).not.toHaveBeenCalled();
    await h.login('patron', NEW_PIN);
  });

  it('3. gerçek günü var (yarım geçiş): "Geçişi tamamla" bugünkü gibi', async () => {
    const { updateSettings, db, schema } = await mod();
    updateSettings({ liveSince: null, demoMode: false });
    await h.ok('patron', 'POST', '/cash/day/open', { openingCash: 0 });
    await h.ok('patron', 'POST', '/cash/day/close', { countedCash: 0 });
    db.update(schema.businessDays).set({ trainingDay: false }).run();
    await kapiKapali('patron');
    spy.mockClear();
    const r = await h.ok<Record<string, unknown>>('patron', 'POST', '/admin/deneme/bitir', { pin: NEW_PIN });
    expect(Object.keys(r).sort()).toEqual(TAMAMLA_ALANLARI);
    expect(r).toMatchObject({ already: false, finalized: true, deleted: null });
    await bitirKaydi();
    expect(spy).not.toHaveBeenCalled();
  });

  it('4. eski kasa işareti yazılı (çok şubeli sürümden önceki kasa): "Denemeyi bitir" bugünkü gibi', async () => {
    const { updateSettings, setSyncState } = await mod();
    await gunleriSil();
    updateSettings({ liveSince: null, demoMode: true });
    setSyncState('sube.eskiKasaDenetimi', { at: Date.now(), yazildi: true });
    await kapiKapali('patron');
    spy.mockClear();
    const r = await h.ok<Record<string, unknown>>('patron', 'POST', '/admin/deneme/bitir', { pin: NEW_PIN });
    expect(Object.keys(r).sort()).toEqual(BITIR_ALANLARI);
    expect(r.already).toBe(false);
    await bitirKaydi();
    expect(spy).not.toHaveBeenCalled();
  });

  it('sonra da: canlı kasada açılış uçları ağa çıkmaz', async () => {
    await kapiKapali('patron');
  });
});

describe('yeni kasa, eski panel (açılış ucu yok): bugünkü gibi', () => {
  it('yoklama panelin JSON’u olmayan 404 alır; uçlar `{gerekli:false}`, "Denemeyi bitir" bugünkü gibi biter', async () => {
    const { db, schema, eq, updateSettings, yeniKasa, ladminGerekli } = await mod();
    // Yeni kasa: deneme, gün yok, kilit yok, eski kasa işareti yok
    db.delete(schema.syncState).where(eq(schema.syncState.key, 'sube.eskiKasaDenetimi')).run();
    updateSettings({ liveSince: null, demoMode: true });
    expect(yeniKasa()).toBe(true);
    (await import('../server/sync/ladmin-acilis')).acilisBelleginiSil();
    panel.mod = 'eski';
    spy.mockClear();
    expect(await h.ok('patron', 'GET', '/admin/acilis')).toEqual({ gerekli: false });
    expect(spy).toHaveBeenCalledTimes(1);
    expect(ladminGerekli()).toBe(false);
    expect(Object.keys(await h.ok<object>('patron', 'GET', '/admin/deneme')).sort()).toEqual(DENEME_ALANLARI);
    const r = await h.ok<Record<string, unknown>>('patron', 'POST', '/admin/deneme/bitir', { pin: NEW_PIN });
    expect(Object.keys(r).sort()).toEqual(BITIR_ALANLARI);
    expect(r.already).toBe(false);
    await bitirKaydi();
    expect(spy).toHaveBeenCalledTimes(1);
  });
});
