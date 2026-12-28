import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { FOTO_METIN } from '@shared/gun-fotografi';
import { sunucuMetni } from '@shared/sunucu-metni';
import { DK, GUN, GUN_UCU, type KesintiKasasi, kesintiKasasi, SAAT } from './sahte-kesinti';

/**
 * Panel yanıt veremeyince kasanın söyledikleri (27 Ara 2026 kesintisi; docs/03-ENTEGRASYON.md §4.2a): panelin arızası
 * "anahtarı düzeltin" ya da "internetinizi denetleyin" diye okunmaz, kayıtların beklediği ve kendiliğinden gideceği söylenir.
 * Anahtarın eksik olduğu yalnız panel bu kasayı hiç kabul etmediyse kesin söylenir
 */
const ILK = Date.parse('2026-12-01T22:00:00+03:00');
const gun = (ek = 0) => new Date(ILK + 3 * SAAT + ek * GUN).toISOString().slice(0, 10);
const BEKLER = 'bekleyen kayıtlar kasada durur, panel açılınca kendiliğinden gider';
const YOK = { error: 'not_configured' };

let k: KesintiKasasi;
let foto: typeof import('../server/sync/gun-fotografi');
let durum: typeof import('../server/lib/panel-durumu');
beforeAll(async () => {
  k = await kesintiKasasi(ILK, { uzaktan: false, tik: DK });
  foto = await import('../server/sync/gun-fotografi');
  durum = await import('../server/lib/panel-durumu');
}, 60_000);
afterAll(() => k?.kapat());
beforeEach(async () => {
  await k.kesit(ILK);
  k.durdur();
});

/** İngilizcesi sözlükten: Türkçe kalmaz, kasanın bekleyen kayıtlarını o da söyler */
function ingilizcesi(metin: string, icerir: string | RegExp = 'waiting records stay on the till') {
  const en = sunucuMetni('en', metin);
  expect(en).not.toBe(metin);
  expect(en).not.toMatch(/[ğışİ]|yanıt|panel açılınca/);
  expect(en).toMatch(typeof icerir === 'string' ? new RegExp(icerir) : icerir);
}

describe('panelin yanıtı insan diline', () => {
  it.each([
    [503, null, ''],
    [503, { error: 'service_unavailable' }, ' (service_unavailable)'],
    [500, { error: 'server_error' }, ' (server_error)'],
    [502, null, ''],
    [504, null, ''],
  ] as const)('%i %j: panel şu an yanıt vermiyor, kayıtlar bekler', (status, body, ayrinti) => {
    const metin = k.lm.httpErrorText(status, body);
    expect(metin).toBe(`HTTP ${status}${ayrinti}: Asil yönetim paneli şu an yanıt vermiyor; ${BEKLER}`);
    expect(metin).not.toMatch(/anahtar|SECRET|internet/i);
    ingilizcesi(metin);
  });

  it('zaman aşımı: panel zamanında yanıt vermedi, kayıtlar bekler', () => {
    const metin = k.lm.networkErrorText(new DOMException('aborted', 'TimeoutError'));
    expect(metin).toBe(`Asil yönetim paneli zamanında yanıt vermedi; ${BEKLER}`);
    ingilizcesi(metin);
  });

  it('not_configured: hiç kabul edilmemiş kasada anahtar eksik; az önce ya da daha önce kabul edildiyse iki olasılık', async () => {
    const eksik = k.lm.httpErrorText(503, YOK);
    expect(eksik).toMatch(/^HTTP 503 \(not_configured\): Asil yönetim panelinde .+ tanımlı değil, bağlantı panelde kapalı$/);
    ingilizcesi(eksik, 'isn’t set in the Asil admin panel');
    // Bu süreçte bir uç iyi yanıt verdi
    k.baslat();
    await k.ilerle(DK);
    k.durdur();
    const belki = k.lm.httpErrorText(503, YOK);
    expect(belki).toBe(`HTTP 503 (not_configured): Asil yönetim paneli şu an yanıt veremiyor ya da bu kasanın anahtarı panelden kaldırıldı; ${BEKLER}`);
    ingilizcesi(belki);
    // Süreç yeniden başladı, panel hâlâ kapalı: kasanın kabul edilmiş bir günü varsa yine iki olasılık
    durum.resetPanelDurumu();
    expect(k.lm.httpErrorText(503, YOK)).toBe(eksik);
    k.gunKapat(gun());
    await k.ilerle(1_000);
    expect(k.panel.kabul).toEqual([gun()]);
    durum.resetPanelDurumu();
    expect(k.lm.httpErrorText(503, YOK)).toBe(belki);
  });

  it('"Gönder" düşünce bekleyiş bir kez söylenir; İngilizcesi de', async () => {
    const id = k.gunKapat(gun(), { gonder: false });
    k.panel.uc.set(GUN_UCU, '500');
    const r = await k.h.call<{ error: string }>('patron', 'POST', `/sync/lafmaliyet/gun/${id}/push`, {});
    expect(r.status).toBe(502);
    expect(r.json.error).toBe(`Asil yönetim paneline gönderilemedi: HTTP 500 (server_error): Asil yönetim paneli şu an yanıt vermiyor; ${BEKLER}`);
    ingilizcesi(r.json.error);
    // Öteki geçici hatalarda ek cümle eskisi gibi
    k.panel.uc.set(GUN_UCU, '401');
    const id2 = k.gunKapat(gun(1), { gonder: false });
    const r2 = await k.h.call<{ error: string }>('patron', 'POST', `/sync/lafmaliyet/gun/${id2}/push`, {});
    expect(r2.json.error).toMatch(/Giden kutusunda bekliyor, sonra tekrar denenecek$/);
  });
});

describe('yalnız okuyan düğmeler bekleyen kayıt sözü vermez', () => {
  const DENEYIN = 'birkaç dakika sonra yeniden deneyin';
  it.each([
    ['POST', '/sync/lafmaliyet/costs/pull'],
    ['GET', '/sync/lafmaliyet/stok/malzemeler?yenile=1'],
    ['GET', '/admin/ladmin-personel?yenile=1'],
    ['POST', '/sync/lafmaliyet/modpos/pull'],
  ] as const)('%s %s', async (method, yol) => {
    // Kasa kabul edilmiş, sonra panel düşmüş
    k.baslat();
    await k.ilerle(DK);
    k.durdur();
    for (const [hal, soz] of [
      ['500', `HTTP 500 (server_error): Asil yönetim paneli şu an yanıt vermiyor; ${DENEYIN}`],
      ['anahtar', `HTTP 503 (not_configured): Asil yönetim paneli şu an yanıt veremiyor ya da bu kasanın anahtarı panelden kaldırıldı; ${DENEYIN}`],
      ['sure', `Asil yönetim paneli zamanında yanıt vermedi; ${DENEYIN}`],
    ] as const) {
      k.panel.hal = hal;
      await k.ilerle(20 * DK);
      const r = await k.h.call<{ error?: string; hata?: string }>('patron', method, yol);
      const metin = r.json.error ?? r.json.hata ?? '';
      expect(metin).toContain(soz);
      expect(metin).not.toMatch(/kayıtlar|kendiliğinden/);
      ingilizcesi(metin, 'try again in a few minutes');
    }
  });

  it('gider kategorileri (ekran isteyince arkada çekilir): saklanan hata da öyle', async () => {
    const { getSyncState } = await import('../server/lib/settings');
    for (const [hal, soz] of [['500', `HTTP 500 (server_error): Asil yönetim paneli şu an yanıt vermiyor; ${DENEYIN}`], ['sure', `Asil yönetim paneli zamanında yanıt vermedi; ${DENEYIN}`]] as const) {
      k.panel.hal = hal;
      await k.ilerle(10 * DK);
      expect(await k.lm.categoriesIfStale()).toBe(true);
      const hata = getSyncState<{ lastError: string }>('lafmaliyet.expenseCategories')!.lastError;
      expect(hata).toContain(soz);
      ingilizcesi(hata, 'try again in a few minutes');
    }
  });
});

describe('menü kartının ve düğmelerin sözü İngilizce de', () => {
  const MENU = 'kasa son menüyle sürüyor, panel açılınca menü yeniden alınacak';
  it.each([
    `Asil yönetim paneli şu an yanıt vermiyor (HTTP 500); ${MENU}`,
    `Asil yönetim paneli şu an yanıt vermiyor; ${MENU}`,
    `Asil yönetim paneli şu an yanıt veremiyor ya da bu kasanın anahtarı panelden kaldırıldı; ${MENU}`,
    'Asil yönetim paneli şu an yanıt vermiyor (HTTP 500); hiçbir şey değişmedi, birkaç dakika sonra yeniden deneyin',
    'Asil yönetim paneli şu an yanıt vermiyor; hiçbir şey değişmedi, birkaç dakika sonra yeniden deneyin',
  ])('%s', (metin) => {
    ingilizcesi(metin, /last menu|nothing changed/);
    // Mağazanın sözü: menü değil ürün listesi
    if (metin.includes(MENU)) expect(sunucuMetni('en', metin, true)).toMatch(/last product list/);
  });
});

describe('gün sonu fotoğrafının kartı', () => {
  it('kasayı tanıyan panelin not_configured’ı geçicidir: kart durur, fotoğraf aynı gün yeniden denenir', async () => {
    // Hiç kabul edilmemiş kasa: bugünkü gibi kart gizlenir, gönderim telefona yönlendirir
    expect(foto.durumYaniti(503, YOK, gun(), true)).toMatchObject({ durum: 'kapali' });
    expect(foto.fotoYaniti(503, YOK, gun())).toEqual({ ok: false, kod: 'depo', mesaj: FOTO_METIN.depo, yeniden: false });
    k.gunKapat(gun());
    await k.ilerle(1_000);
    expect(foto.durumYaniti(503, YOK, gun(), true)).toMatchObject({ durum: 'hata', mesaj: FOTO_METIN.gecici });
    expect(foto.fotoYaniti(503, YOK, gun())).toEqual({ ok: false, kod: 'gecici', mesaj: FOTO_METIN.gecici, yeniden: true });
    // Fotoğraf deposu kapalı panel: kart yine gizlenir
    expect(foto.durumYaniti(503, { error: 'no_storage' }, gun(), true)).toMatchObject({ durum: 'kapali' });
  });
});
