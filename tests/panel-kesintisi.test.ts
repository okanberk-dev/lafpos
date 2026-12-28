import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { DK, GIRIS_UCU, GUN, GUN_UCU, type KesintiKasasi, kesintiKasasi, magazaYap, PANEL, type PanelHali, SAAT, SORU } from './sahte-kesinti';

/**
 * Asil yönetim paneli saatlerce ya da günlerce yanıt veremez, sonra döner (server/lib/panel-durumu.ts,
 * server/sync/catch-up.ts, server/sync/lafmaliyet.ts `sendDue`; docs/03-ENTEGRASYON.md §4). Kasanın gerçek zamanlayıcıları
 * sahte saatle koşar; panelin her hâli ayrı denenir: gövdeli 503 (`not_configured`), gövdesiz 503, 500, 401, zaman aşımı ve
 * bağlantı reddi. Sınananlar: dönüşte bekleyenler bir kez ve gün sırasıyla gider, teslim ucu düşükken döngü olmaz, kalıcı
 * ret ve `Retry-After` kendi beklemesinde kalır, sonraki gün geçici hatayla bekleyen önceki günü geçmez (en çok 30 dakika).
 * Sıranın kuralı ve istek sayıları tests/panel-gun-sirasi.test.ts'te
 */
/** 1 Aralık 2026 Salı 22:00 (İstanbul); her test kendi haftasında koşar */
const ILK = Date.parse('2026-12-01T22:00:00+03:00');
const an = (hafta: number) => ILK + hafta * 7 * GUN;
const gun = (t: number, ek = 0) => new Date(t + 3 * SAAT + ek * GUN).toISOString().slice(0, 10);

let k: KesintiKasasi;
beforeAll(async () => {
  k = await kesintiKasasi(ILK, { uzaktan: false, tik: DK });
}, 60_000);
afterAll(() => k?.kapat());

const HALLER: PanelHali[] = ['anahtar', '503', '500', '401', 'sure', 'ulasilmaz'];

describe('panel geri gelince bekleyenler hemen gider', () => {
  it.each(HALLER.map((hal, i) => ({ hal, i })))('$hal: bir günden uzun kesinti, iki gün sonu; dönüşten sonraki ilk soruda bir kez ve sırayla', async ({ hal, i }) => {
    const t = an(i);
    await k.kesit(t, { tamami: i === 0 });
    await k.ilerle(5 * DK);
    k.panel.hal = hal;
    k.gunKapat(gun(t));
    await k.ilerle(GUN);
    k.gunKapat(gun(t, 1));
    await k.ilerle(17 * SAAT);
    expect(k.panel.kabul).toEqual([]);
    expect(k.kayit(gun(t))!.attempts).toBeGreaterThan(5);

    const donus = Date.now();
    k.panel.hal = 'iyi';
    await k.ilerle(10 * DK + 30_000);
    expect(k.panel.kabul).toEqual([gun(t), gun(t, 1)]);
    // Dönüşte bir kez: gün başına tek istek; sonra bekleyen kalmadığı için hiç gün isteği yok
    expect(k.panel.giden(GUN_UCU, donus).map((x) => x.gun)).toEqual([gun(t), gun(t, 1)]);
    await k.ilerle(6 * SAAT);
    expect(k.panel.giden(GUN_UCU, donus)).toHaveLength(2);
  }, 60_000);

  it('kesinti sürerken kapanıp açılan kasa: dönüşten sonraki ilk iyi yanıtta gider', async () => {
    const t = an(6);
    await k.kesit(t);
    k.panel.hal = 'anahtar';
    k.gunKapat(gun(t));
    await k.ilerle(14 * SAAT);
    // Panel kasa kapalıyken döndü: kasa hiçbir "kötü" yanıt görmeden iyi yanıtla başlar
    k.panel.hal = 'iyi';
    expect(k.kayit(gun(t))!.nextAttemptAt).toBeGreaterThan(Date.now() + 30 * DK);
    await k.yenidenBaslat();
    await k.ilerle(60_000);
    expect(k.panel.kabul).toEqual([gun(t)]);
  });

  it('kesintide yeniden başlayan kasa, sonra dönen panel', async () => {
    const t = an(7);
    await k.kesit(t);
    k.panel.hal = '503';
    k.gunKapat(gun(t));
    await k.ilerle(9 * SAAT);
    await k.yenidenBaslat();
    await k.ilerle(3 * SAAT);
    expect(k.panel.kabul).toEqual([]);
    k.panel.hal = 'iyi';
    await k.ilerle(10 * DK + 30_000);
    expect(k.panel.kabul).toEqual([gun(t)]);
  });

  it('dönüş bağlantı sorusundan önce başka bir iyi yanıtla da anlaşılır; gün sonunun kendi kabulü dönüş değildir', async () => {
    const t = an(8);
    await k.kesit(t);
    await k.ilerle(DK);
    k.panel.hal = 'anahtar';
    const id = k.gunKapat(gun(t));
    k.gunKapat(gun(t, -1));
    k.gunKapat(gun(t, -2));
    await k.h.call('mudur', 'GET', '/sync/lafmaliyet/stok/malzemeler');
    await k.ilerle(11 * SAAT + 2 * DK);
    k.panel.hal = 'iyi';
    // Elle gönderilen gün hemen ve tek başına gider
    await k.lm.pushDayNow(id);
    await k.ilerle(1_000);
    expect(k.panel.kabul).toEqual([gun(t)]);
    // Mal girişi ekranı malzeme listesini aldı: sorunun sırası beklenmez
    await k.h.ok('mudur', 'GET', '/sync/lafmaliyet/stok/malzemeler?yenile=1');
    await k.ilerle(1_000);
    expect(k.panel.kabul).toEqual([gun(t), gun(t, -2), gun(t, -1)]);
  });

  it('panel soruya yanıt verip teslimi reddederse döngü yok: bugünkü artan bekleme, fazladan istek yok', async () => {
    const say: Record<string, number> = {};
    for (const [i, hal] of (['anahtar', '503', '500', '401'] as const).entries()) {
      const t = an(9) + i * 2 * GUN;
      await k.kesit(t);
      k.panel.uc.set(GUN_UCU, hal);
      k.panel.uc.set(GIRIS_UCU, hal);
      k.gunKapat(gun(t));
      await k.ilerle(24 * SAAT);
      say[hal] = k.panel.giden(GUN_UCU).length;
      expect(k.panel.giden(SORU).length).toBeGreaterThan(140);
    }
    // 0, 2, 6, 14, 30, 62, 126, 254 dakika ve sonra 256 dakikada bir: 24 saatte 12 deneme
    expect(say).toEqual({ anahtar: 12, '503': 12, '500': 12, '401': 12 });
  });

  it('dönüşte yine düşen teslim: dönüş başına bir deneme, sonraki soruda yeniden denenmez; bekleme en çok yarım saatten sürer', async () => {
    const t = an(11);
    await k.kesit(t);
    k.panel.hal = '500';
    k.gunKapat(gun(t));
    await k.ilerle(20 * SAAT);
    k.panel.hal = 'iyi';
    k.panel.uc.set(GUN_UCU, '500');
    const donus = Date.now();
    await k.ilerle(30 * DK);
    expect(k.panel.giden(GUN_UCU, donus)).toHaveLength(1);
    k.panel.uc.clear();
    await k.ilerle(15 * DK);
    expect(k.panel.kabul).toEqual([gun(t)]);
  });

  it('gidip gelen panel: iki dönüş arasında en az 5 dakika', async () => {
    const t = an(12);
    await k.kesit(t);
    k.panel.hal = '500';
    k.gunKapat(gun(t));
    await k.ilerle(12 * SAAT);
    const cu = await import('../server/sync/catch-up');
    const { connectionsTick } = await import('../server/sync/baglanti-dagitim');
    k.panel.hal = 'iyi';
    k.panel.uc.set(GUN_UCU, '500');
    const bas = Date.now();
    for (let i = 0; i < 4; i++) {
      k.panel.uc.set(SORU, '500');
      await connectionsTick();
      await k.ilerle(61_000);
      k.panel.uc.delete(SORU);
      await connectionsTick();
      await k.ilerle(1_000);
    }
    expect(Date.now() - bas).toBeLessThan(cu.CATCH_UP_MIN_GAP_MS);
    expect(k.panel.giden(GUN_UCU, bas)).toHaveLength(1);
  });

  it('bir dakikadan kısa düşüş dönüş sayılmaz: gün kendi 2 dakikasını bekler', async () => {
    const t = an(12);
    await k.kesit(t);
    const { connectionsTick } = await import('../server/sync/baglanti-dagitim');
    await connectionsTick();
    k.panel.hal = '500';
    k.gunKapat(gun(t));
    await k.ilerle(1_000);
    await connectionsTick();
    await k.ilerle(20_000);
    k.panel.hal = 'iyi';
    const bas = Date.now();
    await connectionsTick();
    await k.ilerle(1_000);
    expect(k.panel.giden(SORU, bas)).toHaveLength(1);
    expect(k.panel.giden(GUN_UCU, bas)).toEqual([]);
    await k.ilerle(2 * DK);
    expect(k.panel.kabul).toEqual([gun(t)]);
  });

  it('kalıcı ret, şube, para birimi ve 429 panel dönünce öne alınmaz', async () => {
    const t = an(13);
    await k.kesit(t);
    await k.ilerle(DK);
    const { lm, panel } = k;
    const yanit = (status: number, error: string, headers: Record<string, string> = {}, ek: object = {}) => ({ status, body: { error, ...ek }, headers });
    panel.gunYaniti.set(gun(t, -5), yanit(400, 'invalid'));
    panel.gunYaniti.set(gun(t, -4), yanit(409, 'wrong_branch'));
    panel.gunYaniti.set(gun(t, -3), yanit(409, 'currency_mismatch', {}, { currency: 'KES', expected: 'TRY' }));
    panel.gunYaniti.set(gun(t, -2), yanit(503, 'currency_not_ready', { 'retry-after': '14400' }));
    panel.gunYaniti.set(gun(t, -1), yanit(429, 'rate_limited'));
    for (let i = -5; i < 0; i++) k.gunKapat(gun(t, i), { gonder: false });
    await lm.flushOutbox();
    const once = [-5, -4, -3, -2, -1].map((i) => k.kayit(gun(t, i))!.nextAttemptAt);
    // 429 da artan beklemede: uzun beklemesi elle kurulur (kesintiden önceki denemeler)
    const { eq } = await import('drizzle-orm');
    k.db.update(k.schema.outbox).set({ nextAttemptAt: Date.now() + 3 * SAAT }).where(eq(k.schema.outbox.dedupeKey, `gun:${gun(t, -1)}`)).run();
    once[4] = Date.now() + 3 * SAAT;
    panel.hal = '503';
    k.gunKapat(gun(t));
    await k.ilerle(2 * SAAT);
    const donus = Date.now();
    panel.hal = 'iyi';
    await k.ilerle(11 * DK);
    expect(panel.kabul).toEqual([gun(t)]);
    expect(panel.giden(GUN_UCU, donus).map((x) => x.gun)).toEqual([gun(t)]);
    expect([-5, -4, -3, -2, -1].map((i) => k.kayit(gun(t, i))!.nextAttemptAt)).toEqual(once);
  });

  it('para birimi kapısı ve kapalı fotoğraf deposu panelin kendi cevabıdır: ne kesinti ne dönüş', async () => {
    const t = an(22) + 3 * GUN;
    await k.kesit(t);
    await k.ilerle(DK);
    k.panel.uc.set(GUN_UCU, '500');
    k.gunKapat(gun(t));
    await k.ilerle(3 * SAAT);
    const oncekiler = k.panel.giden(GUN_UCU).length;
    const sonraki = k.kayit(gun(t))!.nextAttemptAt;
    // Bir uç yarım saat bu kodu verir, sonra 200: panel hiç susmamıştı, bekleyen gün öne alınmaz
    for (const kod of ['currency_not_ready', 'no_storage']) {
      const { signedFetch } = await import('../server/lib/signature');
      const sor = () => signedFetch('l'.repeat(40), 'GET', new URL('/api/panel/pos/gun-fotografi', PANEL));
      k.panel.tek.push(() => new Response(JSON.stringify({ error: kod }), { status: 503 }));
      await sor();
      await k.ilerle(2 * DK);
      await sor();
      expect(k.kayit(gun(t))!.nextAttemptAt).toBe(sonraki);
    }
    expect(k.panel.giden(GUN_UCU)).toHaveLength(oncekiler);
  });

  it('mal girişi: 503 ve 401 saatlik beklemesi dönüşte kalkar; reddedilen, hız sınırı ve eski panel bekler', async () => {
    const t = an(14);
    await k.kesit(t);
    const { h, panel } = k;
    const sg = await import('../server/sync/stok-girisi');
    const giris = (n: string) => h.ok('mudur', 'POST', '/sync/lafmaliyet/stok/giris', { anahtar: `ornek-giris-anahtari-${n}`, kalemler: [{ malzeme: 12, miktar: 3, birim: 'LT', carpan: 1000 }] });
    await h.ok('mudur', 'GET', '/sync/lafmaliyet/stok/malzemeler');
    const satir = (n: string) => k.db.select().from(k.schema.outbox).all().find((r) => r.dedupeKey === `stok:ornek-giris-anahtari-${n}`)!;
    panel.tek.push(() => new Response(JSON.stringify({ error: 'invalid', field: 'gun' }), { status: 400 }));
    await giris('ret1');
    panel.tek.push(() => new Response(JSON.stringify({ error: 'rate_limited' }), { status: 429, headers: { 'retry-after': '600' } }));
    await giris('hiz1');
    panel.tek.push(() => new Response(null, { status: 404 }));
    await giris('esk1');
    panel.hal = 'anahtar';
    await giris('bek1');
    panel.hal = '401';
    await giris('bek2');
    await k.ilerle(2 * DK);
    const once = ['ret1', 'hiz1', 'esk1'].map((n) => satir(n).nextAttemptAt);
    expect(satir('bek1').nextAttemptAt - Date.now()).toBeGreaterThan(50 * DK);
    const { connectionsTick } = await import('../server/sync/baglanti-dagitim');
    await connectionsTick();
    panel.hal = 'iyi';
    await k.ilerle(61_000);
    await connectionsTick();
    await k.ilerle(1_000);
    expect(panel.girisler).toEqual(['ornek-giris-anahtari-bek1', 'ornek-giris-anahtari-bek2']);
    expect(['ret1', 'hiz1', 'esk1'].map((n) => satir(n).nextAttemptAt)).toEqual(once);
    expect(sg.sonGirisler().find((g) => g.anahtar === 'ornek-giris-anahtari-ret1')!.durum).toBe('reddedildi');
  });

  it('bekleyen yokken dönüş hiçbir teslim isteği doğurmaz', async () => {
    const t = an(15);
    await k.kesit(t);
    k.panel.hal = '500';
    await k.ilerle(SAAT);
    const once = k.panel.istekler.length;
    k.panel.hal = 'iyi';
    await k.ilerle(9 * DK + 59_000);
    expect(k.panel.istekler.slice(once).filter((x) => x.method === 'POST' || x.yol === GUN_UCU)).toEqual([]);
    expect(k.panel.giden(SORU, Date.now() - 10 * DK)).toHaveLength(1);
  });

  it('bekleyen yokken dönüş 5 dakikalık payı kullanmaz: hemen ardından gelen kesintinin dönüşü beklemeden gider', async () => {
    const t = an(15);
    await k.kesit(t);
    const { connectionsTick } = await import('../server/sync/baglanti-dagitim');
    k.panel.hal = '500';
    await connectionsTick();
    await k.ilerle(61_000);
    k.panel.hal = 'iyi';
    await connectionsTick();
    await k.ilerle(500);
    k.panel.hal = '500';
    k.gunKapat(gun(t));
    await connectionsTick();
    await k.ilerle(61_000);
    k.panel.hal = 'iyi';
    await connectionsTick();
    await k.ilerle(500);
    expect(k.panel.kabul).toEqual([gun(t)]);
  });
});

describe('gün sonları iş günü sırasıyla gider', () => {
  it('yalnız gün sonu ucu düşükken geçilen gün: yeni kapanan gün onu beklemez, kabulüyle o da aynı anda gider', async () => {
    const t = an(16);
    await k.kesit(t);
    k.panel.uc.set(GUN_UCU, '500');
    k.gunKapat(gun(t));
    await k.ilerle(23 * SAAT + 50 * DK);
    k.panel.uc.clear();
    expect(k.kayit(gun(t))!.nextAttemptAt).toBeGreaterThan(Date.now() + 10 * DK);
    await k.ilerle(9 * DK);
    expect(k.panel.kabul).toEqual([]);
    k.gunKapat(gun(t, 1));
    await k.ilerle(1_000);
    expect(k.panel.kabul).toEqual([gun(t, 1), gun(t)]);
  });

  it('eski gün kendi nedeniyle dönmeye devam ederse yeni gün en çok 30 dakika bekler; geçilen gün bir daha kimseyi tutmaz', async () => {
    const t = an(17);
    await k.kesit(t);
    await k.ilerle(DK);
    k.panel.gunYaniti.set(gun(t), { status: 500, body: { error: 'server_error' } });
    k.gunKapat(gun(t));
    await k.ilerle(DK);
    k.gunKapat(gun(t, 1));
    await k.ilerle(28 * DK);
    expect(k.panel.kabul).toEqual([]);
    // Tutulan gün denenmedi, hata almadı: "bekliyor"
    expect(k.kayit(gun(t, 1))).toMatchObject({ attempts: 0, lastError: null, sentAt: null });
    await k.ilerle(12 * DK);
    expect(k.panel.kabul).toEqual([gun(t, 1)]);
    // Bu sürede eski gün kendi takvimiyle denendi: 0, 2, 6, 14, 30 ve payın sonu
    expect(k.panel.giden(GUN_UCU, t).filter((x) => x.gun === gun(t)).length).toBeLessThanOrEqual(6);
    await k.ilerle(GUN - 42 * DK);
    // Ertesi gün: eski günün kendi nedeni belli, yeni gün hiç beklemez. Kabul edilen gün eskisine bir deneme daha verir
    // (panel gün alıyor), o da kendi uzun beklemesine döner
    const ertesi = Date.now();
    k.gunKapat(gun(t, 2));
    await k.ilerle(1_000);
    expect(k.panel.kabul).toEqual([gun(t, 1), gun(t, 2)]);
    await k.ilerle(DK);
    expect(k.panel.giden(GUN_UCU, ertesi).map((x) => x.gun)).toEqual([gun(t, 2), gun(t)]);
    expect(k.kayit(gun(t))!.nextAttemptAt).toBeGreaterThan(Date.now() + 2 * SAAT);
    k.panel.gunYaniti.clear();
    await k.ilerle(6 * SAAT);
    expect(k.panel.kabul).toEqual([gun(t, 1), gun(t, 2), gun(t)]);
  });

  it('dönüşte eski gün bir kez daha düşerse yeni gün onu geçmez, ikisi yarım saatte sırayla gider', async () => {
    const t = an(18);
    await k.kesit(t);
    k.panel.hal = '503';
    k.gunKapat(gun(t));
    await k.ilerle(GUN);
    k.gunKapat(gun(t, 1));
    await k.ilerle(6 * SAAT);
    k.panel.hal = 'iyi';
    k.panel.gunYaniti.set(gun(t), { status: 504, body: null });
    await k.ilerle(10 * DK + 5_000);
    expect(k.panel.kabul).toEqual([]);
    k.panel.gunYaniti.clear();
    await k.ilerle(31 * DK);
    expect(k.panel.kabul).toEqual([gun(t), gun(t, 1)]);
  });

  it('kalıcı ret, başka şube, para birimi ve Pavo bekleyen önceki gün yeni günü bir an tutmaz', async () => {
    const t = an(19);
    await k.kesit(t);
    await k.ilerle(DK);
    const { panel } = k;
    for (const [i, y] of ([[400, 'invalid'], [409, 'wrong_branch'], [409, 'currency_mismatch'], [503, 'currency_not_ready'], [429, 'rate_limited']] as const).entries()) {
      panel.gunYaniti.set(gun(t, -9 + i), { status: y[0], body: { error: y[1] } });
      k.gunKapat(gun(t, -9 + i));
      await k.ilerle(1_000);
    }
    // Pavo gün sonunu bekleyen gün: denenmedi, tutuluyor
    const id = k.gunKapat(gun(t, -1), { gonder: false });
    k.lm.enqueueDay(id, { holdMs: 10 * DK });
    const once = Date.now();
    k.gunKapat(gun(t));
    await k.ilerle(1_000);
    expect(panel.kabul).toEqual([gun(t)]);
    expect(panel.giden(GUN_UCU, once).map((x) => x.gun)).toEqual([gun(t)]);
  });

  it('daha önce gitmiş günün düzeltmesi sıraya girmez ve kimseyi tutmaz', async () => {
    const t = an(20);
    await k.kesit(t);
    const eski = k.gunKapat(gun(t, -1));
    await k.ilerle(DK);
    expect(k.panel.kabul).toEqual([gun(t, -1)]);
    // Düzeltme kendi nedeniyle düşüyor: yeni günün ilk gönderimi beklemez
    k.panel.gunYaniti.set(gun(t, -1), { status: 500, body: { error: 'server_error' } });
    k.lm.enqueueDay(eski);
    await k.lm.flushOutbox();
    k.gunKapat(gun(t));
    await k.ilerle(1_000);
    expect(k.panel.kabul).toEqual([gun(t, -1), gun(t)]);
    // Düzeltme, geçici hatayla bekleyen önceki günü de beklemez
    k.panel.gunYaniti.clear();
    k.panel.gunYaniti.set(gun(t, -3), { status: 500, body: null });
    k.gunKapat(gun(t, -3));
    await k.ilerle(1_000);
    k.lm.enqueueDay(eski);
    await k.lm.flushOutbox();
    expect(k.panel.kabul).toEqual([gun(t, -1), gun(t), gun(t, -1)]);
  });

  it('yeniden açılan günün bekleyen paketi kalkınca sıradaki tutulmaz', async () => {
    const t = an(21);
    await k.kesit(t);
    k.panel.uc.set(GUN_UCU, '502');
    const id = k.gunKapat(gun(t));
    await k.ilerle(GUN);
    k.gunKapat(gun(t, 1));
    await k.ilerle(DK);
    const { eq } = await import('drizzle-orm');
    k.panel.uc.clear();
    // Gün yeniden açıldı: paketi giden kutusundan çıktı (server/services/day.ts)
    k.db.delete(k.schema.outbox).where(eq(k.schema.outbox.dedupeKey, `gun:${gun(t)}`)).run();
    k.db.update(k.schema.businessDays).set({ closedAt: null }).where(eq(k.schema.businessDays.id, id)).run();
    await k.ilerle(3 * DK);
    expect(k.panel.kabul).toEqual([gun(t, 1)]);
  });

  it('"Gönder" ve "Geçmiş günleri gönder" sıra beklemez', async () => {
    const t = an(22);
    await k.kesit(t);
    await k.ilerle(DK);
    k.panel.gunYaniti.set(gun(t, -3), { status: 500, body: null });
    k.gunKapat(gun(t, -3));
    await k.ilerle(DK);
    const bekleyen = k.panel.giden(GUN_UCU).length;
    const id = k.gunKapat(gun(t, -1), { gonder: false });
    await k.lm.pushDayNow(id);
    expect(k.panel.kabul).toEqual([gun(t, -1)]);
    k.gunKapat(gun(t, -2), { gonder: false });
    // Elle toplu gönderim: her gün bir kez denenir, düşen gün öbürlerini tutmaz
    k.db.delete(k.schema.outbox).run();
    await k.h.ok('patron', 'POST', '/sync/lafmaliyet/backfill', { from: gun(t, -3), to: gun(t, -2) });
    await k.ilerle(1_000);
    expect(k.panel.kabul).toEqual([gun(t, -1), gun(t, -2)]);
    expect(k.panel.giden(GUN_UCU).length).toBe(bekleyen + 3);
  });
});

describe('ekranda bekleyenler', () => {
  const RED = (field: string) => () => new Response(JSON.stringify({ error: 'invalid', field }), { status: 400 });
  const giris = (n: string) => k.h.ok('mudur', 'POST', '/sync/lafmaliyet/stok/giris', { anahtar: `ornek-giris-anahtari-${n}`, kalemler: [{ malzeme: 12, miktar: 3, birim: 'LT', carpan: 1000 }] });
  type Liste = { girisler: { anahtar: string; durum: string; hata: string | null; yeniRet: boolean }[] };

  it('bekleyen mal girişi internet satırında ve toplamda; reddedilen ayrı sayılır, toplama girmez', async () => {
    const t = an(23);
    await k.kesit(t);
    const { h, panel } = k;
    await h.ok('mudur', 'GET', '/sync/lafmaliyet/stok/malzemeler');
    const cu = await import('../server/sync/catch-up');
    expect(cu.pendingCounts()).toEqual({ lafmaliyet: 0, mal: 0, malRed: 0, site: 0, cloud: 0, reports: 0, total: 0 });
    panel.tek.push(RED('gun'));
    await giris('ret2');
    panel.hal = '503';
    await giris('bek3');
    expect(cu.pendingCounts()).toMatchObject({ mal: 1, malRed: 1, total: 1 });
    const s = await h.ok<{ internet: { pending: { mal: number; malRed: number; total: number } } }>('patron', 'GET', '/sync/status');
    expect(s.internet.pending).toMatchObject({ mal: 1, malRed: 1, total: 1 });
    // Kimse kapatmasa da sonsuza dek uyarmaz: 14 günden eski ret sayılmaz
    await k.ilerle(1_000);
    expect(cu.pendingCounts(Date.now() + 15 * GUN).malRed).toBe(0);
  });

  it('uyarı "yeniden girin" demez, nedenin yerini söyler; gördüm denince kapanır, sonra gelen ret yeniden uyarır', async () => {
    const t = an(23) + 2 * GUN;
    await k.kesit(t);
    const { h, panel } = k;
    const cu = await import('../server/sync/catch-up');
    const { STOK_METIN } = await import('@shared/stok-girisi');
    const { tr } = await import('@shared/dil/tr');
    const { en } = await import('@shared/dil/en');
    expect(tr['genel.dikkat.malRedDetay']).toBe('Kendiliğinden gitmez; nedeni ve ne yapılacağı Mal girişi › Son girişler’de');
    expect(`${tr['genel.dikkat.malRedDetay']} ${en['genel.dikkat.malRedDetay']}`).not.toMatch(/yeniden|again|oradan/);
    await h.ok('mudur', 'GET', '/sync/lafmaliyet/stok/malzemeler');
    panel.tek.push(RED('donem'));
    await giris('ret3');
    const once = await h.ok<Liste>('mudur', 'GET', '/sync/lafmaliyet/stok/girisler');
    expect(once.girisler).toMatchObject([{ durum: 'reddedildi', yeniRet: true, hata: STOK_METIN.donem }]);
    expect(once.girisler[0]!.hata).toMatch(/yeniden girmeyin/);
    // Liste okunduktan sonra bir giriş daha reddedildi: kişi onu görmedi
    panel.tek.push(RED('malzeme'));
    await giris('ret4');
    expect(cu.pendingCounts().malRed).toBe(2);
    expect((await h.call('garson', 'POST', '/sync/lafmaliyet/stok/girisler/goruldu', { anahtarlar: ['ornek-giris-anahtari-ret3'] })).status).toBe(403);
    const sonra = await h.ok<Liste>('mudur', 'POST', '/sync/lafmaliyet/stok/girisler/goruldu', { anahtarlar: once.girisler.map((g) => g.anahtar) });
    expect(sonra.girisler.map((g) => [g.anahtar.slice(-4), g.durum, g.yeniRet])).toEqual([['ret4', 'reddedildi', true], ['ret3', 'reddedildi', false]]);
    expect(cu.pendingCounts().malRed).toBe(1);
    await h.ok('mudur', 'POST', '/sync/lafmaliyet/stok/girisler/goruldu', { anahtarlar: ['ornek-giris-anahtari-ret4'] });
    expect(cu.pendingCounts().malRed).toBe(0);
  });

  it('sayılan ret 20 yeni girişin altında kalsa da Son girişler’de görünür; eski sürümden kalan ret uyarmaz', async () => {
    const t = an(23) + 4 * GUN;
    await k.kesit(t);
    const { h, panel, db, schema } = k;
    const cu = await import('../server/sync/catch-up');
    await h.ok('mudur', 'GET', '/sync/lafmaliyet/stok/malzemeler');
    panel.tek.push(RED('birim'));
    await giris('ret5');
    const kayit = db.select().from(schema.outbox).all().find((r) => r.dedupeKey === 'stok:ornek-giris-anahtari-ret5')!;
    const { id: _id, ...ornek } = kayit;
    const anahtarli = (n: string, ek: object) => ({ ...ornek, payload: { ...(ornek.payload as object), govde: { ...(ornek.payload as { govde: object }).govde, anahtar: `ornek-giris-anahtari-${n}` } }, dedupeKey: `stok:ornek-giris-anahtari-${n}`, ...ek });
    // Önceki sürümün reddi: `uyar` izi yok
    db.insert(schema.outbox).values(anahtarli('esk5', { response: { reddedildi: true } })).run();
    for (let i = 10; i < 32; i++) db.insert(schema.outbox).values(anahtarli(`ok${i}`, { sentAt: Date.now(), response: null, lastError: null })).run();
    expect(cu.pendingCounts().malRed).toBe(1);
    const l = await h.ok<Liste>('mudur', 'GET', '/sync/lafmaliyet/stok/girisler');
    expect(l.girisler).toHaveLength(21);
    expect(l.girisler.at(-1)).toMatchObject({ anahtar: 'ornek-giris-anahtari-ret5', durum: 'reddedildi', yeniRet: true });
  });
});

describe('mağaza kasasının stok bildirimleri', () => {
  it('saatlik beklemedeki "uygulandı", sonuç ve özet dönüşte bir kez gider; reddedilen kalır', async () => {
    const t = an(24);
    await k.kesit(t);
    await magazaYap();
    k.panel.ek = { stok: { isaret: '1', v: 1 } };
    await k.ilerle(DK);
    const { db, schema, panel } = k;
    const O = schema.outbox;
    const sb = await import('../server/sync/stok-belgesi');
    const sube = 'marina';
    const ekle = (yol: 'uygulandi' | 'durum', n: number, ek: object = {}) =>
      db.insert(O).values({ target: 'lafmaliyet-stok-belge', kind: yol, dedupeKey: `${yol}:${n}`, payload: { yol, govde: { v: 1, sube, kasa: 'ornek-kasa-0001', anahtar: `ornek-bildirim-000${n}`, belge: n, surum: 1 } }, createdAt: Date.now(), nextAttemptAt: Date.now(), ...ek }).run();
    panel.hal = '401';
    ekle('uygulandi', 1);
    ekle('durum', 2, { nextAttemptAt: Date.now() + 365 * GUN, lastError: 'Asil yönetim paneli bildirimi kabul etmedi', response: { reddedildi: true } });
    ekle('durum', 3, { nextAttemptAt: Date.now() + SAAT, attempts: 1, lastError: 'HTTP 404: adreste Asil yönetim paneli yok' });
    expect(sb.stokOzetiYaz('belge')).toBe(true);
    await sb.stokBelgeKuyrugunuGonder();
    const satir = (kind: string) => db.select().from(O).all().find((r) => r.kind === kind && !r.sentAt);
    expect(satir('uygulandi')!.nextAttemptAt - Date.now()).toBeGreaterThan(55 * DK);
    expect(satir('ozet')!.nextAttemptAt - Date.now()).toBeGreaterThan(55 * DK);
    await k.ilerle(12 * DK);
    const donus = Date.now();
    panel.hal = 'iyi';
    await k.ilerle(10 * DK + 5_000);
    expect(satir('uygulandi')).toBeUndefined();
    expect(satir('ozet')).toBeUndefined();
    expect(panel.giden('/api/panel/pos/stok/belge/uygulandi', donus)).toHaveLength(1);
    expect(panel.giden('/api/panel/pos/stok/ozet', donus)).toHaveLength(1);
    // Reddedilen ve eski panelin tanımadığı bildirim kendi beklemesinde
    expect(panel.giden('/api/panel/pos/stok/belge/durum', donus)).toEqual([]);
  });
});
