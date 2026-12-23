import { mkdtempSync, readFileSync, rmSync, writeFileSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { GUN_SONU_ISTEGI, KAPANIS_DENETIM_MS, KAPANIS_ISTEK_MS, KAPANIS_KURULUM_MS, kapanisGuncellemesi, pendingUpdateRequest, requestUpdateAfterDayClose, type UpdateStatus } from '../server/lib/surum';
import { kapanisMetni } from '../shared/kapanis-guncellemesi';

/**
 * KAPANIŞTA-GÜNCELLE (4 Aralık 2026): gün sonu alınınca (banka gün sonu bittikten sonra) sunucu bekçiye "bekleyen
 * güncellemeyi şimdi kur" der; gün sonu penceresi kurulurken "bilgisayarı kapatmayın (1–2 dk)", bitince "Kapatabilirsiniz"
 * der. Güncelleyicinin tarafı tests/guncelleme.test.ts'te
 */
const root = new URL('../', import.meta.url);
const read = (f: string) => readFileSync(new URL(f, root), 'utf8');

const dirs: string[] = [];
afterEach(() => {
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
});
const veri = () => {
  const d = mkdtempSync(join(tmpdir(), 'kapanis-'));
  dirs.push(d);
  return d;
};

const T0 = Date.parse('2026-12-04T23:30:00.000Z');
const iso = (ms: number) => new Date(ms).toISOString();
const durum = (o: Partial<UpdateStatus>): UpdateStatus => ({
  durum: 'guncel',
  mesaj: '',
  yeni: null,
  sonKontrol: null,
  sonBasariliKontrol: null,
  sonHata: null,
  sonKurulum: null,
  sonIstek: null,
  guncellendi: null,
  kurulumUyari: null,
  donus: null,
  ...o,
});
const YENI = { surum: '0.25.2', build: 1_795_200_000 };
const asama = (status: UpdateStatus | null, o: { now?: number; istek?: boolean; eod?: boolean; bekci?: boolean } = {}) =>
  kapanisGuncellemesi({ status, canRequest: o.bekci ?? true, since: T0, now: o.now ?? T0 + 10_000, istekBekliyor: o.istek ?? false, eodSuruyor: o.eod ?? false }).asama;

describe('kapanışta güncelleme: sunucunun isteği', () => {
  it('Windows kurulumunda gün sonu isteği yazılır (elle istek değil: simdi yok); bekleyen "Şimdi güncelle" ezilmez', () => {
    const d = veri();
    expect(requestUpdateAfterDayClose(false, d, T0)).toBe(false);
    expect(pendingUpdateRequest(d, T0)).toBeNull();
    expect(requestUpdateAfterDayClose(true, d, T0)).toBe(true);
    expect(pendingUpdateRequest(d, T0)).toEqual({ at: T0, by: GUN_SONU_ISTEGI, simdi: false });
    // Bekleyen elle istek varsa üstüne yazılmaz
    mkdirSync(join(d, 'guncelleme'), { recursive: true });
    writeFileSync(join(d, 'guncelleme', 'istek.json'), JSON.stringify({ at: T0 + 1000, by: 'patron', simdi: true }));
    expect(requestUpdateAfterDayClose(true, d, T0 + 2000)).toBe(false);
    expect(pendingUpdateRequest(d, T0 + 2000)).toMatchObject({ by: 'patron', simdi: true });
  });

  it('gün sonu yolu: istek banka gün sonu bittikten sonra (Pavo yoksa hemen), gün sonunun sonucunu beklemeden', () => {
    const cash = read('server/routes/cash.ts');
    const yol = cash.slice(cash.indexOf("cashRoutes.post('/day/close'"), cash.indexOf('cashRoutes.get(\'/open-orders\''));
    expect(yol).toMatch(/void deviceEndOfDay\(day\.id[^]*?\.finally\(\(\) => requestUpdateAfterDayClose\(underBekci\(\)\)\);/);
    expect(read('server/lib/surum.ts')).toContain("export const GUN_SONU_ISTEGI = 'gun-sonu';");
  });
});

describe('kapanışta güncelleme: pencerenin aşaması', () => {
  it('güncelleyicisi olmayan kurulumda desteklenmiyor; otomatik güncelleme kapalıysa ya da durum yoksa yok', () => {
    expect(asama(durum({}), { bekci: false })).toBe('desteklenmiyor');
    expect(asama(durum({ durum: 'kapali' }))).toBe('yok');
    expect(asama(null)).toBe('yok');
  });

  it('banka gün sonu sürerken ya da istek alınmadan denetleniyor; kanala sorulunca kurulacak yoksa yok', () => {
    expect(asama(durum({}), { eod: true })).toBe('denetleniyor');
    expect(asama(durum({}), { istek: true })).toBe('denetleniyor');
    expect(asama(durum({ sonKontrol: iso(T0 - 60_000) }))).toBe('denetleniyor');
    expect(asama(durum({ sonKontrol: iso(T0 + 5_000) }))).toBe('yok');
    // Bekçi isteği hiç almadıysa (çalışmıyor) sonsuza dek beklenmez; banka gün sonu ve istek beklemesi kadar beklenir
    expect(asama(durum({}), { now: T0 + 4 * 60_000 })).toBe('denetleniyor');
    expect(asama(durum({}), { now: T0 + KAPANIS_DENETIM_MS + 1 })).toBe('yok');
  });

  it('bekçi isteği aldıysa (sonIstek) kanala sorulana dek denetleniyor; banka gün sonu uzasa da erken "kapatabilirsiniz" denmez', () => {
    // Banka gün sonu 3 dk sürdü, istek sonra yazıldı ve alındı; kanala henüz sorulmadı
    const istek = T0 + 200_000;
    expect(asama(durum({ sonIstek: iso(istek) }), { now: istek + 5_000 })).toBe('denetleniyor');
    expect(asama(durum({ sonIstek: iso(istek), sonKontrol: iso(istek + 3_000) }), { now: istek + 5_000 })).toBe('yok');
    expect(asama(durum({ sonIstek: iso(istek) }), { now: istek + KAPANIS_ISTEK_MS + 1 })).toBe('yok');
    // Gün sonundan önceki istek sayılmaz
    expect(asama(durum({ sonIstek: iso(T0 - 1_000), sonKontrol: iso(T0 + 2_000) }))).toBe('yok');
  });

  it('30 dakikadan eski gün sonu 30 dakika öncesi sayılır: "kapatmayın" takılı kalmaz', () => {
    const admin = read('server/routes/admin.ts');
    expect(admin).toContain('const since = Number.isFinite(raw) ? Math.max(now - 30 * 60_000, Math.min(raw, now)) : now;');
    const now = T0 + 30 * 60_000;
    expect(kapanisGuncellemesi({ status: durum({}), canRequest: true, since: T0, now, istekBekliyor: false, eodSuruyor: false }).asama).toBe('yok');
    expect(kapanisGuncellemesi({ status: durum({ durum: 'bekliyor', yeni: YENI }), canRequest: true, since: T0, now, istekBekliyor: false, eodSuruyor: false }).asama).toBe('yok');
  });

  it('indiriliyor, kuruluyor ve indirilmiş (gün kapalı) iken kuruluyor; en çok 10 dakika', () => {
    expect(kapanisGuncellemesi({ status: durum({ durum: 'indiriliyor', yeni: YENI }), canRequest: true, since: T0, now: T0 + 1, istekBekliyor: false, eodSuruyor: false })).toEqual({ asama: 'kuruluyor', yeni: YENI });
    expect(asama(durum({ durum: 'kuruluyor', yeni: YENI }))).toBe('kuruluyor');
    expect(asama(durum({ durum: 'bekliyor', yeni: YENI }), { eod: true })).toBe('kuruluyor');
    expect(asama(durum({ durum: 'bekliyor', yeni: YENI }), { now: T0 + KAPANIS_KURULUM_MS + 1 })).toBe('yok');
  });

  it('gün sonundan sonra kurulduysa bitti; kurulamadıysa hata; önceki kurulum ve hata sayılmaz', () => {
    expect(asama(durum({ sonKurulum: iso(T0 + 90_000) }), { now: T0 + 100_000 })).toBe('bitti');
    expect(asama(durum({ sonKurulum: iso(T0 - 86_400_000), sonKontrol: iso(T0 + 5_000) }))).toBe('yok');
    expect(asama(durum({ durum: 'geri-dondu', sonHata: { mesaj: 'açılmadı', at: iso(T0 + 80_000) } }), { now: T0 + 90_000 })).toBe('hata');
    expect(asama(durum({ durum: 'hata', sonHata: { mesaj: 'eski', at: iso(T0 - 60_000) }, sonKontrol: iso(T0 + 5_000) }))).toBe('yok');
  });
});

describe('kapanışta güncelleme: gün sonu penceresi', () => {
  it('sahibin istediği iletiler', () => {
    expect(kapanisMetni('kuruluyor').metin).toBe('Güncelleme kuruluyor, bilgisayarı kapatmayın (1–2 dk)');
    expect(kapanisMetni('kuruluyor', YENI).metin).toBe('Güncelleme kuruluyor (AsilPOS 0.25.2), bilgisayarı kapatmayın (1–2 dk)');
    expect(kapanisMetni('bitti').metin).toMatch(/Kapatabilirsiniz$/);
    expect(kapanisMetni('yok').metin).toBe('Kapatabilirsiniz');
    expect(kapanisMetni('hata').metin).toMatch(/eski sürüm çalışıyor\. Kapatabilirsiniz, sonraki açılışta yeniden denenir$/);
    expect(kapanisMetni('denetleniyor').metin).toMatch(/kapatmayın/);
    // Güncelleyicisi olmayan kurulumda eski not
    expect(kapanisMetni('desteklenmiyor').metin).toBe('Bilgisayarı 10 dakika açık bırakın; güncellemeler kurulur');
  });

  it('dili İngilizce olan kişiye her aşama İngilizce yazar', () => {
    for (const a of ['desteklenmiyor', 'denetleniyor', 'kuruluyor', 'bitti', 'hata', 'yok', null] as const) expect(kapanisMetni(a, null, 'en').metin).toMatch(/computer/);
    expect(kapanisMetni('kuruluyor', YENI, 'en').metin).toBe('Installing the update (AsilPOS 0.25.2), don’t turn off the computer (1–2 min)');
    for (const a of ['desteklenmiyor', 'kuruluyor', 'hata'] as const) expect(kapanisMetni(a, YENI, 'en').ton).toBe(kapanisMetni(a, YENI).ton);
    expect(read('src/pages/cash/KapanisGuncellemesi.tsx')).toContain('dil);');
  });

  it('pencere "Gün kapandı" adımında gün sonunun anıyla sorar; pencere sayfanın kendiliğinden yenilenmesini bekletir', () => {
    const akis = read('src/pages/cash/DayCloseFlow.tsx');
    expect(akis).toContain('<KapanisGuncellemesi since={at} />');
    const bilesen = read('src/pages/cash/KapanisGuncellemesi.tsx');
    expect(bilesen).toContain('/admin/guncelleme/kapanis?since=');
    // data-guncelleme taşırsa buildWatch pencereyi beklemeden yenilerdi ("Kapatabilirsiniz" görünmezdi)
    expect(bilesen).not.toContain('data-guncelleme ');
    expect(read('src/lib/buildWatch.ts')).toContain("!d.querySelector('[data-guncelleme]')");
    const admin = read('server/routes/admin.ts');
    expect(admin).toMatch(/adminRoutes\.get\('\/guncelleme\/kapanis'[^]*?canDecideUpdate\(c\.get\('user'\)\)/);
  });
});
