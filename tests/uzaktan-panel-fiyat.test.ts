import { describe, expect, it } from 'vitest';
import { FIYAT_SERI_EN_COK, kontrol, type KontrolDeps } from '../api/_kontrol';
import { readFileSync } from 'node:fs';
import { PANEL_YAZ_MS, panelAdresi, panelCagir, panelImzasi } from '../api/_panel-fiyat';
import { signFor } from '../api/uzaktan';
import { REDIS_ONEKI } from '../shared/eski-adlar';
import { fiyatIziOku, KOMUT_TURLERI, type KontrolGecmisi } from '../shared/kontrol';
import {
  anMetni,
  bekleyenMetni,
  bekleyenYerineGecerNotu,
  duzenleyiciOf,
  fiyatIstegiDogrula,
  fiyatMetni,
  fiyatSatiri,
  gonderilecekFiyat,
  iptalIstegiDogrula,
  kalemRef,
  kaynakEtiketi,
  type KontrolMenuYaniti,
  type PanelKalem,
  panelKalemiBul,
  panelKalemiOku,
  panelOkumasi,
  takipciBilinir,
  tekBoyMu,
  TOPLU_EN_COK,
  TOPLU_YUZDE_EN_AZ,
  TOPLU_YUZDE_EN_COK,
  topluBekleyen,
  topluSatiri,
  topluYeniFiyat,
  tuzlaMNotu,
  yuzdeOku,
} from '../shared/panel-fiyat';
import { TUMU } from '../shared/uzaktan-sube';
import { type UpstashCall, upstashCommand } from './fake-upstash';

/**
 * K5-a: Uzaktan › Menü'nün fiyatı Asil yönetim panelinden okunur ve oraya yazılır (shared/panel-fiyat.ts,
 * api/_panel-fiyat.ts, api/_kontrol.ts `kontrol/menu`). Panelin ucu (P7-a) burada sahtedir: imzayı panelin anahtarıyla
 * doğrular, gövdeyi kaydeder ve panelin gerçek yanıt biçimini döner (panelin deposu: src/server/asilpos/uzaktan-fiyat.ts).
 */
const KASA = 'a'.repeat(24);
const SECRET = 's'.repeat(40);
const PANEL_KEY = 'p'.repeat(40);
const VARS = { ASILPOS_CLOUD_SECRET: SECRET, ASILPOS_UZAKTAN_PANEL_SECRET: PANEL_KEY, ASILPOS_PANEL_URL: 'https://panel.ornek.test' };
const NOW = Date.parse('2026-12-03T22:50:00Z'); // 4 Aralık 01:50 İstanbul

const KALEM = {
  id: '211',
  siteMenuId: null,
  ad: 'Tea',
  kaynak: 'panel',
  tekBoy: false,
  fiyat: { priceMinor: 5000, priceMinorL: 7500 },
  kendi: true,
  bekleyen: [{ effectiveFrom: '2026-12-04T02:00:00.000Z', priceMinor: 7500, priceMinorL: 10000, kim: 'Selin (Uzaktan)' }],
  surum: '0123456789ab',
  can: true,
  zamanli: true,
};
const SITELI = { ...KALEM, id: '12', siteMenuId: 'latte', ad: 'Latte', kaynak: 'site', bekleyen: [], surum: 'abcdefabcdef' };
const OKU = { ok: true, v: 1, branch: 'marina', branchName: 'Marina', home: false, now: new Date(NOW).toISOString(), isaret: '6.0', kasa: { uygulanan: '5.0', kip: 'karma', at: '2026-12-03T20:00:00.000Z' }, yarin0500: '2026-12-04T02:00:00.000Z', yarin0500Etiket: 'Bugün 05:00 (4 Ara)', items: [KALEM, SITELI], maliyet: 999 };

interface Gelen {
  url: string;
  body: Record<string, unknown>;
  imzaTutar: boolean;
}

function sahtePanel(yanit: (body: Record<string, unknown>) => { status: number; json: unknown } | Error) {
  const gelen: Gelen[] = [];
  const f = (async (input: string | URL | Request, init?: RequestInit) => {
    const url = new URL(String(input));
    const body = String(init!.body);
    const h = new Headers(init!.headers);
    const ts = Number(h.get('x-laf-timestamp'));
    const imzaTutar = h.get('x-laf-signature') === `v1=${panelImzasi(PANEL_KEY, ts, 'POST', url, body)}`;
    gelen.push({ url: url.href, body: JSON.parse(body) as Record<string, unknown>, imzaTutar });
    const r = yanit(JSON.parse(body) as Record<string, unknown>);
    if (r instanceof Error) throw r;
    return new Response(typeof r.json === 'string' ? r.json : JSON.stringify(r.json), { status: r.status, headers: { 'content-type': 'application/json' } });
  }) as typeof fetch;
  return { f, gelen };
}

function kur(over: Partial<KontrolDeps> = {}, ozet: Record<string, unknown> | null = { sube: 'marina' }) {
  const store = new Map<string, string>();
  const log: UpstashCall[] = [];
  if (ozet) {
    store.set(
      `${REDIS_ONEKI}kontrol:durum:${KASA}`,
      JSON.stringify({ v: 1, at: NOW, acik: true, turler: [...KOMUT_TURLERI], anahtar: '', personel: [], roller: [], servisModu: 'masa', menu: { kip: 'karma', istenen: 'panel', kilit: false, ...ozet } }),
    );
  }
  const panel = sahtePanel((b) => (b.op === 'oku' ? { status: 200, json: OKU } : { status: 200, json: { ok: true, degisti: true, mesaj: 'Marina · Tea: hemen 50 ₺ / 75 ₺ → 75 ₺ / 100 ₺', onceki: KALEM.fiyat, sonraki: { priceMinor: 7500, priceMinorL: 10000 }, effectiveFrom: new Date(NOW).toISOString(), hemen: true, siteyeYazildi: false, isaret: '7.0', item: KALEM, gizli: 'x' } }));
  const deps: KontrolDeps = {
    redis: (async (...cmd: (string | number)[]) => upstashCommand(store, cmd.map(String), log)) as KontrolDeps['redis'],
    oturum: async () => ({ eposta: 'selin@ornek.test', rol: 'yonetici' }),
    demo: false,
    dukkan: async () => KASA,
    secilen: KASA,
    dukkanlar: async () => [KASA],
    secret: SECRET,
    sahipler: [],
    panelFetch: panel.f,
    vars: VARS,
    now: () => NOW,
    ...over,
  };
  return { deps, store, log, panel };
}

const oku = async (d: KontrolDeps, sorgu = '') => {
  const res = await kontrol(new Request(`https://bulut.test/api/uzaktan?yol=kontrol/menu${sorgu}`), new URL(`https://bulut.test/api/kontrol/menu?x=1${sorgu.replace('?', '&')}`), 'kontrol/menu', d);
  return { status: res.status, body: (await res.json()) as KontrolMenuYaniti & Record<string, unknown> };
};
const yaz = async (d: KontrolDeps, body: Record<string, unknown>) => {
  const res = await kontrol(new Request('https://bulut.test/api/uzaktan?yol=kontrol/menu', { method: 'POST', body: JSON.stringify(body) }), new URL('https://bulut.test/api/kontrol/menu'), 'kontrol/menu', d);
  const text = await res.text();
  return { status: res.status, text, body: JSON.parse(text) as Record<string, unknown> };
};
const ISTEK = { requestId: '0b6f2c1e-7a3d-4e5f-8b9c-1d2e3f4a5b6c', item: { id: '211' }, set: { priceMinor: 7500, priceMinorL: 10000 }, effectiveFrom: null, surum: '0123456789ab', ad: 'Tea', hedef: KASA };
const gecmisOf = (store: Map<string, string>) => (JSON.parse(store.get(`${REDIS_ONEKI}kontrol:gecmis:${KASA}`) ?? '[]') as string[]).map((s) => JSON.parse(s) as KontrolGecmisi);

describe('sözleşme (saf)', () => {
  it('panelin okuması: yalnız bilinen alanlar, bozuk kalem düşer, maliyet geçmez', () => {
    const o = panelOkumasi({ ...OKU, items: [...OKU.items, { ...KALEM, surum: 'kısa' }, { ...KALEM, id: null, siteMenuId: null }, 'x'] })!;
    expect(o).toMatchObject({ ok: true, sube: 'marina', subeAdi: 'Marina', home: false, yarin0500Etiket: 'Bugün 05:00 (4 Ara)' });
    expect(o.kalemler.map((k) => k.ad)).toEqual(['Tea', 'Latte']);
    expect(JSON.stringify(o)).not.toContain('maliyet');
    expect(panelOkumasi({ ...OKU, branch: 'Kötü' })).toBeNull();
    expect(panelOkumasi({ ok: false })).toBeNull();
    expect(panelKalemiOku({ ...KALEM, can: 'Seçenek fiyatı şubeye göre değişmez' })!.can).toBe('Seçenek fiyatı şubeye göre değişmez');
    expect(panelKalemiOku({ ...KALEM, ad: 'Te\u0007a' })!.ad).toBe('Te a');
  });

  it('istek doğrulaması: kimlik, ürün, fiyat, geçerlilik, sürüm', () => {
    expect(fiyatIstegiDogrula(ISTEK)).toMatchObject({ ok: true, istek: { item: { id: '211' }, set: { priceMinor: 7500, priceMinorL: 10000 }, effectiveFrom: null } });
    expect(fiyatIstegiDogrula({ ...ISTEK, item: { siteMenuId: 'latte' } })).toMatchObject({ ok: true, istek: { item: { siteMenuId: 'latte' } } });
    expect(fiyatIstegiDogrula({ ...ISTEK, requestId: 'x' })).toMatchObject({ ok: false });
    expect(fiyatIstegiDogrula({ ...ISTEK, item: { id: '0' } })).toMatchObject({ ok: false, hata: 'Ürün anlaşılamadı' });
    expect(fiyatIstegiDogrula({ ...ISTEK, set: {} })).toMatchObject({ ok: false, hata: 'Yeni fiyatı girin' });
    expect(fiyatIstegiDogrula({ ...ISTEK, set: { priceMinor: 0 } })).toMatchObject({ ok: false });
    expect(fiyatIstegiDogrula({ ...ISTEK, set: { priceMinor: 12.5 } })).toMatchObject({ ok: false });
    expect(fiyatIstegiDogrula({ ...ISTEK, effectiveFrom: 'yarın' })).toMatchObject({ ok: false, hata: 'Geçerlilik anlaşılamadı' });
    expect(fiyatIstegiDogrula({ ...ISTEK, surum: '' })).toMatchObject({ ok: false });
    const kotu = fiyatIstegiDogrula({ ...ISTEK, sube: 'Kötü Şube' });
    expect(kotu.ok && kotu.istek).not.toHaveProperty('sube');
  });

  it('düzenleyici ürünün kaynağına göre (Tuzla ve Marina aynı); eşleşme site kimliğiyle ya da kalem kimliğiyle', () => {
    const kalemler = panelOkumasi(OKU)!.kalemler;
    expect(duzenleyiciOf({ extSource: 'laffogato', extId: 'latte' })).toBe('site');
    expect(duzenleyiciOf({ extSource: 'panel', extId: '12', siteMenuId: 'latte' })).toBe('site');
    expect(duzenleyiciOf({ extSource: 'panel', extId: '211', siteMenuId: null })).toBe('panel');
    expect(duzenleyiciOf({ extSource: null, extId: null })).toBe('kasa');
    expect(panelKalemiBul({ extSource: 'laffogato', extId: 'latte' }, kalemler)!.ad).toBe('Latte');
    expect(panelKalemiBul({ extSource: 'panel', extId: '211', siteMenuId: null }, kalemler)!.ad).toBe('Tea');
    // Kasada açılmış ürün (Marina'nın yerel TEA'sı): panelde karşılığı yok
    expect(panelKalemiBul({ extSource: null, extId: null }, kalemler)).toBeNull();
    expect(kalemRef(kalemler[1]!)).toEqual({ siteMenuId: 'latte' });
    expect(kalemRef(kalemler[0]!)).toEqual({ id: '211' });
    expect(kaynakEtiketi('site')).toMatch(/laffogato\.net’e de yazılır/);
    expect(kaynakEtiketi('site', false)).toBe('Asil yönetim panelinden');
    expect(kaynakEtiketi('kasa')).toBe('Yalnız kasada');
  });

  it('satırın cümleleri: kasada şu an, panelde bekleyen, kasa kapalı/açık, kasaya geçiyor', () => {
    const k = panelKalemiOku(KALEM)!;
    expect(anMetni('2026-12-04T02:00:00.000Z')).toBe('4 Ara 05:00');
    expect(fiyatMetni({ priceMinor: 5000, priceMinorL: 7500 })).toBe('M 50 ₺ · L 75 ₺');
    expect(fiyatMetni({ priceMinor: 5050, priceMinorL: 0 })).toBe('50,50 ₺');
    const kapali = fiyatSatiri({ fiyat: 5000, fiyatL: 7500 }, k, false, NOW);
    expect(kapali).toEqual({ kasada: 'Kasada şu an M 50 ₺ · L 75 ₺', paneldeSimdi: null, bekleyen: 'Panelde bekleyen M 75 ₺ · L 100 ₺ (4 Ara 05:00 itibarıyla)', durum: 'Kasa kapalı: açılınca uygulanır' });
    expect(fiyatSatiri({ fiyat: 5000, fiyatL: 7500 }, k, true, NOW).durum).toBe('Kasa açık: o anda kendiliğinden geçer');
    // Hemen yazılmış, kasa henüz almamış
    const hemen = fiyatSatiri({ fiyat: 4000, fiyatL: 7500 }, { ...k, bekleyen: [] }, true, NOW);
    expect(hemen).toMatchObject({ paneldeSimdi: 'Panelde şu an M 50 ₺ · L 75 ₺', bekleyen: null, durum: 'Kasaya geçiyor (genelde 1 dk içinde)' });
    // Anı geçmiş satır bekleyen sayılmaz; aynı fiyatta durum yok
    expect(fiyatSatiri({ fiyat: 5000, fiyatL: 7500 }, k, true, Date.parse('2026-12-04T02:00:01Z'))).toMatchObject({ bekleyen: null, durum: null });
    // Tabana dönüş satırı
    expect(fiyatSatiri({ fiyat: 5000, fiyatL: 7500 }, { ...k, bekleyen: [{ effectiveFrom: '2026-12-04T02:00:00.000Z', priceMinor: null, priceMinorL: 0, kim: null }] }, true, NOW).bekleyen).toBe('Panelde bekleyen ana şubenin fiyatı (4 Ara 05:00 itibarıyla)');
  });
});

describe('boylar ve gönderilen alanlar (saf)', () => {
  const k = panelKalemiOku(KALEM)!;
  const fiyat = { priceMinor: 5000, priceMinorL: 7500 };

  it('iki boylu üründe yalnız değişen boy gider (dokunulmayan L panelde olduğu gibi kalır, sabitlenmez)', () => {
    // Marina'da yalnız M değişti: L gönderilmez (panel şubenin kendi L'sini korur ya da ana şubeyi izlemeye devam eder)
    expect(gonderilecekFiyat({ m: 6000, l: 7500 }, fiyat, false)).toEqual({ priceMinor: 6000 });
    expect(gonderilecekFiyat({ m: 5000, l: 9000 }, fiyat, false)).toEqual({ priceMinorL: 9000 });
    expect(gonderilecekFiyat({ m: 6000, l: 9000 }, fiyat, false)).toEqual({ priceMinor: 6000, priceMinorL: 9000 });
    // Hiçbiri değişmedi: yalnız M (panel "değişmedi" der, L'ye dokunmaz)
    expect(gonderilecekFiyat({ m: 5000, l: 7500 }, fiyat, false)).toEqual({ priceMinor: 5000 });
    // Tek boyda bugünkü gibi yalnız fiyat
    expect(gonderilecekFiyat({ m: 5000, l: null }, { priceMinor: 5000, priceMinorL: 0 }, true)).toEqual({ priceMinor: 5000 });
    // Panelin şube fiyatı penceresiyle aynı: gövde sözleşmeden geçer (tek alan kabul)
    expect(fiyatIstegiDogrula({ ...ISTEK, set: gonderilecekFiyat({ m: 5000, l: 9000 }, fiyat, false) })).toMatchObject({ ok: true, istek: { set: { priceMinorL: 9000 } } });
  });

  it('bayat değer geri yazılmaz: pencere panelin yeni okumasına göre karşılaştırır', () => {
    // Panelde M 50 → 60 oldu; pencere yeni okumayı gördü, kullanıcı yalnız L'yi değiştirdi: M (60) gönderilmez
    expect(gonderilecekFiyat({ m: 6000, l: 9000 }, { priceMinor: 6000, priceMinorL: 7500 }, false)).toEqual({ priceMinorL: 9000 });
  });

  it('kasada Büyük boyu kapalı ürün (L boş) tek boy: L karşılaştırılmaz, gösterilmez, kalıcı "Kasaya geçiyor" yok', () => {
    expect(tekBoyMu({ fiyatL: null }, k)).toBe(true);
    expect(tekBoyMu({ fiyatL: 7500 }, k)).toBe(false);
    expect(tekBoyMu({ fiyatL: 7500 }, { tekBoy: true })).toBe(true);
    const satir = fiyatSatiri({ fiyat: 5000, fiyatL: null }, { ...k, bekleyen: [] }, true, NOW);
    expect(satir).toEqual({ kasada: 'Kasada şu an 50 ₺', paneldeSimdi: null, bekleyen: null, durum: null });
    const farkli = fiyatSatiri({ fiyat: 4000, fiyatL: null }, k, true, NOW);
    expect(farkli).toMatchObject({ paneldeSimdi: 'Panelde şu an 50 ₺', bekleyen: 'Panelde bekleyen 75 ₺ (4 Ara 05:00 itibarıyla)' });
  });

  it('bekleyen satırın L’si 0 (L ana şubeyi izliyor): iki boylu üründe M ve L ayrı yazar', () => {
    expect(bekleyenMetni({ priceMinor: 7500, priceMinorL: 0 }, false)).toBe('M 75 ₺ · L ana şubenin fiyatı');
    expect(bekleyenMetni({ priceMinor: 7500, priceMinorL: 10000 }, false)).toBe('M 75 ₺ · L 100 ₺');
    expect(bekleyenMetni({ priceMinor: 7500, priceMinorL: 0 }, true)).toBe('75 ₺');
    expect(bekleyenMetni({ priceMinor: null, priceMinorL: 0 }, false)).toBe('ana şubenin fiyatı');
    const satir = fiyatSatiri({ fiyat: 5000, fiyatL: 7500 }, { ...k, bekleyen: [{ effectiveFrom: '2026-12-04T02:00:00.000Z', priceMinor: 7500, priceMinorL: 0, kim: null }] }, false, NOW);
    expect(satir.bekleyen).toBe('Panelde bekleyen M 75 ₺ · L ana şubenin fiyatı (4 Ara 05:00 itibarıyla)');
  });
});

describe('panele imzalı çağrı', () => {
  it('imza Uzaktan’ın imzasıyla aynı kural; adres yalnız https', () => {
    const url = new URL('https://panel.ornek.test/api/asilpos/uzaktan/menu');
    expect(panelImzasi(PANEL_KEY, 1_800_000_000, 'POST', url, '{"a":1}')).toBe(signFor(PANEL_KEY, 1_800_000_000, 'POST', url, '{"a":1}'));
    expect(panelAdresi({})).toBe('https://ladmin.laffogato.net');
    expect(panelAdresi({ ASILPOS_PANEL_URL: 'https://panel.ornek.test/yol' })).toBe('https://panel.ornek.test');
    expect(panelAdresi({ ASILPOS_PANEL_URL: 'http://panel.ornek.test' })).toBeNull();
    expect(panelAdresi({ ASILPOS_PANEL_URL: 'http://localhost:3000' })).toBe('http://localhost:3000');
    expect(panelAdresi({ ASILPOS_PANEL_URL: 'https://a:b@panel.ornek.test' })).toBeNull();
  });

  it('Uzaktan işlevinin süresi panel yazımının bekleme süresinden uzun (işlev panel yazarken kesilmez)', () => {
    const vercel = JSON.parse(readFileSync(new URL('../vercel.json', import.meta.url), 'utf8')) as { functions: Record<string, { maxDuration?: number }> };
    const sure = vercel.functions['api/uzaktan.ts']!.maxDuration!;
    expect(sure * 1000).toBeGreaterThanOrEqual(PANEL_YAZ_MS + 15_000);
    expect(sure).toBeLessThanOrEqual(60);
  });

  it('anahtar yok, kasa anahtarıyla aynı, ulaşılamadı, eski panel, imza tutmadı: kapalı ve neden', async () => {
    const ok = sahtePanel(() => ({ status: 200, json: OKU }));
    expect(await panelCagir({ op: 'oku' }, { vars: { ...VARS, ASILPOS_UZAKTAN_PANEL_SECRET: '' }, fetch: ok.f })).toMatchObject({ tur: 'kapali', kod: 'not_configured' });
    expect(await panelCagir({ op: 'oku' }, { vars: { ...VARS, ASILPOS_UZAKTAN_PANEL_SECRET: SECRET }, fetch: ok.f })).toMatchObject({ tur: 'kapali', kod: 'panel_key_invalid' });
    expect(ok.gelen).toHaveLength(0);
    expect(await panelCagir({ op: 'oku' }, { vars: VARS, fetch: sahtePanel(() => new TypeError('fetch failed')).f })).toMatchObject({ tur: 'kapali', kod: 'panel_ulasilamadi', status: 502 });
    expect(await panelCagir({ op: 'oku' }, { vars: VARS, fetch: sahtePanel(() => ({ status: 404, json: '<html>yok</html>' })).f })).toMatchObject({ tur: 'kapali', kod: 'panel_eski' });
    expect(await panelCagir({ op: 'oku' }, { vars: VARS, fetch: sahtePanel(() => ({ status: 401, json: { error: 'İmza geçersiz', code: 'unauthorized' } })).f })).toMatchObject({ tur: 'kapali', kod: 'panel_baglanti' });
    // Kalem yok: kapalı değil, panelin yanıtı
    expect(await panelCagir({ op: 'fiyat' }, { vars: VARS, fetch: sahtePanel(() => ({ status: 404, json: { error: 'karşılığı yok', code: 'item_not_found' } })).f })).toMatchObject({ tur: 'yanit', status: 404 });
  });
});

describe('Uzaktan ucu: kontrol/menu', () => {
  it('okuma: seçili kasanın şubesi özetten; imzalı, kişi e-postasıyla; panelin alanlarından yalnız sözleşme', async () => {
    const { deps, panel, log } = kur();
    const r = await oku(deps);
    expect(r.status).toBe(200);
    expect(r.body).toMatchObject({ ok: true, sube: 'marina', subeAdi: 'Marina', isaret: '6.0' });
    expect((r.body as { kalemler: PanelKalem[] }).kalemler).toHaveLength(2);
    expect(JSON.stringify(r.body)).not.toContain('maliyet');
    expect(panel.gelen).toHaveLength(1);
    expect(panel.gelen[0]).toMatchObject({ url: 'https://panel.ornek.test/api/asilpos/uzaktan/menu', imzaTutar: true, body: { v: 1, op: 'oku', branch: 'marina', actor: { email: 'selin@ornek.test', name: 'selin', role: 'yonetici' } } });
    // Redis: yalnız kasanın özeti
    expect(log.map((c) => c.cmd)).toEqual(['GET']);
    expect(JSON.stringify(r.body)).not.toContain(PANEL_KEY);
  });

  it('eski kasa (özette şube yok): ekranın gönderdiği şube; ikisi tutmazsa 409; hiçbiri yoksa neden', async () => {
    const eski = kur({}, {});
    expect((await oku(eski.deps, '?panelSube=tuzla')).body).toMatchObject({ ok: true });
    expect(eski.panel.gelen[0]!.body.branch).toBe('tuzla');
    expect((await oku(eski.deps)).body).toMatchObject({ ok: false, kod: 'sube_yok' });
    const yeni = kur();
    expect((await oku(yeni.deps, '?panelSube=tuzla')).body).toMatchObject({ ok: false, kod: 'sube_uyusmuyor' });
    expect((await yaz(yeni.deps, { ...ISTEK, sube: 'tuzla' })).status).toBe(409);
    expect(yeni.panel.gelen).toHaveLength(0);
  });

  it('yetki: yalnız görür ve e-postasız oturum okumaz/yazmaz; Tümü şube ister; örnek görünüm yazmaz', async () => {
    const izleyici = kur({ oturum: async () => ({ eposta: 'izle@ornek.test', rol: 'izleyici' }) });
    expect((await oku(izleyici.deps)).body).toMatchObject({ ok: false, kod: 'remote_readonly' });
    expect((await yaz(izleyici.deps, ISTEK)).status).toBe(403);
    const parola = kur({ oturum: async () => ({ eposta: null, rol: 'sahip' }) });
    expect((await oku(parola.deps)).body).toMatchObject({ ok: false, kod: 'eposta_yok' });
    expect((await yaz(parola.deps, ISTEK)).body.code).toBe('eposta_yok');
    const tumu = kur({ secilen: TUMU });
    expect((await oku(tumu.deps)).body).toMatchObject({ ok: false, kod: 'sube_secilmeli' });
    expect((await yaz(tumu.deps, ISTEK)).body.code).toBe('sube_secilmeli');
    for (const k of [izleyici, parola, tumu]) expect(k.panel.gelen).toHaveLength(0);
    const demo = kur({ demo: true });
    expect((await oku(demo.deps)).body).toMatchObject({ ok: false, kod: 'demo' });
    expect((await yaz(demo.deps, ISTEK)).status).toBe(403);
    expect((await oku(kur({ oturum: async () => null }).deps)).status).toBe(401);
  });

  it('panel kapalıysa okuma 200 ve neden (ekran düzenlemeyi kapatır), yazım hata', async () => {
    const yok = kur({ vars: { ...VARS, ASILPOS_UZAKTAN_PANEL_SECRET: '' } });
    expect((await oku(yok.deps)).body).toMatchObject({ ok: false, kod: 'not_configured' });
    const r = await yaz(yok.deps, ISTEK);
    expect([r.status, r.body.code]).toEqual([503, 'not_configured']);
    expect(r.text).not.toContain(PANEL_KEY);
  });

  it('yazım: panele imzalı, Hemen; Geçmiş’e satır, sayaç; panelin fazla alanı geçmez', async () => {
    const { deps, panel, store } = kur({ oturum: async () => ({ eposta: 'sahip@ornek.test', rol: 'sahip' }) });
    const r = await yaz(deps, ISTEK);
    expect(r.status).toBe(200);
    expect(r.body).toMatchObject({ ok: true, degisti: true, hemen: true, isaret: '7.0', sonraki: { priceMinor: 7500, priceMinorL: 10000 } });
    expect(r.body).not.toHaveProperty('gizli');
    expect(panel.gelen[0]).toMatchObject({ imzaTutar: true, body: { v: 1, op: 'fiyat', requestId: ISTEK.requestId, branch: 'marina', item: { id: '211' }, set: ISTEK.set, effectiveFrom: null, surum: ISTEK.surum, actor: { email: 'sahip@ornek.test', role: 'sahip' } } });
    expect(panel.gelen[0]!.body).not.toHaveProperty('hedef');
    expect(panel.gelen[0]!.body).not.toHaveProperty('ad');
    const g = gecmisOf(store);
    expect(g).toHaveLength(1);
    expect(g[0]).toMatchObject({ tur: 'fiyat.panel', durum: 'uygulandi', kim: 'sahip@ornek.test', ozet: 'Fiyat: Marina · Tea: hemen 50 ₺ / 75 ₺ → 75 ₺ / 100 ₺' });
    expect(g[0]!.id).toMatch(/^k_/);
    expect([...store.keys()].filter((k) => k.includes('fiyat-sayac'))).toHaveLength(1);
  });

  it('panelin hataları: stale güncel kalemle, taban_etkiler şubelerle, kalem yok 404; Geçmiş’e yazılmaz', async () => {
    const yanitlar: { status: number; json: unknown }[] = [
      { status: 409, json: { error: 'Fiyat panelde bu arada değişti', code: 'stale', item: { ...KALEM, fiyat: { priceMinor: 6000, priceMinorL: 8000 } } } },
      { status: 409, json: { error: 'Marina şubesinde bu ürünün kendi fiyatı yok', code: 'taban_etkiler', subeler: [{ id: 'marina', ad: 'Marina' }], sir: 'x' } },
      { status: 404, json: { error: 'Bu ürünün Asil yönetim panelinde bu şubede karşılığı yok', code: 'item_not_found' } },
      { status: 500, json: { error: 'İşlem tamamlanamadı', code: 'server_error' } },
    ];
    const { deps, store } = kur({ panelFetch: sahtePanel(() => yanitlar.shift()!).f });
    const stale = await yaz(deps, ISTEK);
    expect([stale.status, stale.body.code]).toEqual([409, 'stale']);
    expect((stale.body.item as PanelKalem).fiyat).toEqual({ priceMinor: 6000, priceMinorL: 8000 });
    const taban = await yaz(deps, ISTEK);
    expect(taban.body).toEqual({ error: 'Marina şubesinde bu ürünün kendi fiyatı yok', code: 'taban_etkiler', kural: 'fiyat', subeler: [{ id: 'marina', ad: 'Marina' }] });
    const yok = await yaz(deps, ISTEK);
    expect([yok.status, yok.body.code]).toEqual([404, 'item_not_found']);
    expect((await yaz(deps, ISTEK)).status).toBe(502);
    expect(gecmisOf(store)).toHaveLength(0);
  });

  it('aynı istek kimliğinin yeniden denemesi (panel saklı yanıtı döner) Geçmiş’e ikinci satır yazmaz', async () => {
    const { deps, store } = kur();
    expect((await yaz(deps, ISTEK)).status).toBe(200);
    expect((await yaz(deps, ISTEK)).status).toBe(200);
    const g = gecmisOf(store);
    expect(g).toHaveLength(1);
    // Yeni istek kimliği yeni satır; kimlik istekten türer (aynı istek aynı satır)
    expect((await yaz(deps, { ...ISTEK, requestId: '1b6f2c1e-7a3d-4e5f-8b9c-1d2e3f4a5b6c' })).status).toBe(200);
    const g2 = gecmisOf(store);
    expect(g2).toHaveLength(2);
    expect(g2[0]!.id).not.toBe(g2[1]!.id);
    expect(g2[1]!.id).toBe(g[0]!.id);
  });

  it('ana şubede M yazılıp L yazılamadı (kismi): ileti, güncel kalem ve yarım yazım geçer; Geçmiş’e bir kez düşer', async () => {
    const kismi = { status: 409, json: { error: 'M fiyatı yazıldı, L yazılamadı: Fiyat sitede bu arada değişti', code: 'stale', kismi: { priceMinor: 6000 }, item: { ...KALEM, fiyat: { priceMinor: 6000, priceMinorL: 7500 }, surum: 'fedcba987654' } } };
    const { deps, store } = kur({ panelFetch: sahtePanel(() => kismi).f, oturum: async () => ({ eposta: 'sahip@ornek.test', rol: 'sahip' }) });
    const r = await yaz(deps, ISTEK);
    expect(r.status).toBe(409);
    expect(r.body).toMatchObject({ code: 'stale', error: 'M fiyatı yazıldı, L yazılamadı: Fiyat sitede bu arada değişti', kismi: { priceMinor: 6000 }, item: { surum: 'fedcba987654' } });
    await yaz(deps, ISTEK);
    const g = gecmisOf(store);
    expect(g).toHaveLength(1);
    expect(g[0]).toMatchObject({ tur: 'fiyat.panel', durum: 'uygulandi', kim: 'sahip@ornek.test', ozet: 'Fiyat: Tea: yalnız M yazıldı, L yazılamadı', mesaj: 'M fiyatı yazıldı, L yazılamadı: Fiyat sitede bu arada değişti' });
  });

  it('saatte 60 yazım (e-posta başına): 61. istek panele gitmez', async () => {
    // Sahip: sahip olmayanın art arda yazımı ayrıca 10 dakikada 10 ile sınırlı (dalga 2, aşağıda)
    const { deps, panel } = kur({ oturum: async () => ({ eposta: 'selin@ornek.test', rol: 'sahip' as const }) });
    for (let i = 0; i < 60; i++) expect((await yaz(deps, { ...ISTEK, requestId: `0b6f2c1e-7a3d-4e5f-8b9c-${String(i).padStart(12, '0')}` })).status).toBe(200);
    const r = await yaz(deps, ISTEK);
    expect([r.status, r.body.code]).toEqual([429, 'rate_limited']);
    expect(panel.gelen).toHaveLength(60);
  });

  it('bozuk istek 400, panele gitmez', async () => {
    const { deps, panel } = kur();
    expect((await yaz(deps, { ...ISTEK, set: {} })).status).toBe(400);
    expect((await yaz(deps, { ...ISTEK, hedef: 'b'.repeat(24) })).body.code).toBe('hedef_uyusmuyor');
    expect(panel.gelen).toHaveLength(0);
  });
});

describe('K1: öteki şubeler için seçim (takipci), sahip kapısı, Geçmiş’in fiyat ayrıntısı', () => {
  const sahip = async () => ({ eposta: 'sahip@ornek.test', rol: 'sahip' as const });

  it('istek doğrulaması: takipci yalnız sabitle ya da birlikte; bilinmeyen değer reddedilir', () => {
    expect(fiyatIstegiDogrula({ ...ISTEK, takipci: 'sabitle' })).toMatchObject({ ok: true, istek: { takipci: 'sabitle' } });
    expect(fiyatIstegiDogrula({ ...ISTEK, takipci: 'birlikte' })).toMatchObject({ ok: true, istek: { takipci: 'birlikte' } });
    expect(fiyatIstegiDogrula({ ...ISTEK, takipci: 'hepsi' })).toMatchObject({ ok: false, hata: 'Öteki şubeler için seçim anlaşılamadı' });
    const yok = fiyatIstegiDogrula(ISTEK);
    expect(yok.ok && yok.istek).not.toHaveProperty('takipci');
    // Sözleşme: takipci ile tabanOnay asla birlikte (panel geri alınırsa tabanOnay "birlikte" sayılırdı)
    for (const takipci of ['sabitle', 'birlikte']) expect(fiyatIstegiDogrula({ ...ISTEK, takipci, tabanOnay: true })).toMatchObject({ ok: false });
  });

  it('takipci panele aynen gider, tabanOnay asla onunla birlikte gitmez; eski onay (tabanOnay) tek başına gider', async () => {
    const { deps, panel } = kur({ oturum: sahip });
    expect((await yaz(deps, { ...ISTEK, takipci: 'sabitle' })).status).toBe(200);
    expect(panel.gelen[0]!.body).toMatchObject({ takipci: 'sabitle' });
    expect(panel.gelen[0]!.body).not.toHaveProperty('tabanOnay');
    expect((await yaz(deps, { ...ISTEK, requestId: '2b6f2c1e-7a3d-4e5f-8b9c-1d2e3f4a5b6c', takipci: 'birlikte' })).status).toBe(200);
    expect(panel.gelen[1]!.body).toMatchObject({ takipci: 'birlikte' });
    expect(panel.gelen[1]!.body).not.toHaveProperty('tabanOnay');
    // Seçimsiz yazım bugünkü gibi
    expect((await yaz(deps, { ...ISTEK, requestId: '3b6f2c1e-7a3d-4e5f-8b9c-1d2e3f4a5b6c' })).status).toBe(200);
    expect(panel.gelen[2]!.body).not.toHaveProperty('takipci');
    expect(panel.gelen[2]!.body).not.toHaveProperty('tabanOnay');
    // Eski panelin onayı (ekran `takipci` alanını görmediyse): yalnız tabanOnay
    expect((await yaz(deps, { ...ISTEK, requestId: '4b6f2c1e-7a3d-4e5f-8b9c-1d2e3f4a5b6c', tabanOnay: true })).status).toBe(200);
    expect(panel.gelen[3]!.body).toMatchObject({ tabanOnay: true });
    expect(panel.gelen[3]!.body).not.toHaveProperty('takipci');
    // İkisi birden gelen istek panele hiç gitmez
    expect((await yaz(deps, { ...ISTEK, requestId: '5b6f2c1e-7a3d-4e5f-8b9c-1d2e3f4a5b6c', takipci: 'sabitle', tabanOnay: true })).status).toBe(400);
    expect(panel.gelen).toHaveLength(4);
  });

  it('okumanın yetenek alanı: panel takipci’yi bildiriyorsa iki seçenek, eski panelde alan yok (bugünkü onay)', async () => {
    const yeni = panelOkumasi({ ...OKU, takipci: ['sabitle', 'birlikte', 'bilinmeyen'] });
    expect(yeni?.takipci).toEqual(['sabitle', 'birlikte']);
    expect(takipciBilinir(yeni)).toBe(true);
    expect(takipciBilinir(yeni, 'birlikte')).toBe(true);
    const eski = panelOkumasi(OKU);
    expect(eski).not.toHaveProperty('takipci');
    expect(takipciBilinir(eski)).toBe(false);
    expect(takipciBilinir(panelOkumasi({ ...OKU, takipci: 'sabitle' }))).toBe(false);
    expect(takipciBilinir(panelOkumasi({ ...OKU, takipci: ['sabitle'] }), 'birlikte')).toBe(false);
    // Bulut alanı ekrana geçirir
    const { deps } = kur({ panelFetch: sahtePanel(() => ({ status: 200, json: { ...OKU, takipci: ['sabitle', 'birlikte'] } })).f });
    expect((await oku(deps)).body).toMatchObject({ ok: true, takipci: ['sabitle', 'birlikte'] });
  });

  it('panelin yöneticiye not_owner’ı şubelerle, sabitlemeden sonraki hata sabitlenen şubelerle geçer', async () => {
    const notOwner = { error: 'Marina şubesinin fiyatını da birlikte değiştirmeyi yalnız sahip onaylayabilir; Tuzla fiyatı değişmedi', code: 'not_owner', subeler: [{ id: 'marina', ad: 'Marina' }] };
    const a = kur({ oturum: sahip, panelFetch: sahtePanel(() => ({ status: 403, json: notOwner })).f });
    const r1 = await yaz(a.deps, { ...ISTEK, takipci: 'birlikte' });
    expect([r1.status, r1.body]).toEqual([403, { ...notOwner, kural: 'fiyat' }]);
    const site = { error: 'laffogato.net’e ulaşılamadı (Marina bugünkü fiyatında sabitlendi; fiyatı değişmedi, Fiyatlar › Sabitleme’den geri alınabilir)', code: 'site', sabitlenen: [{ id: 'marina', ad: 'Marina', fazla: 1 }] };
    const b = kur({ oturum: sahip, panelFetch: sahtePanel(() => ({ status: 502, json: site })).f });
    const r2 = await yaz(b.deps, { ...ISTEK, takipci: 'sabitle' });
    expect([r2.status, r2.body]).toEqual([502, { error: site.error, code: 'site', kural: 'fiyat', sabitlenen: [{ id: 'marina', ad: 'Marina' }] }]);
    const sabitlenemedi = { error: 'Marina şubesinin fiyatı sabitlenemedi; Tuzla fiyatı değişmedi', code: 'sabitlenemedi', subeler: [{ id: 'marina', ad: 'Marina' }], sabitlenen: [] };
    const c = kur({ oturum: sahip, panelFetch: sahtePanel(() => ({ status: 409, json: sabitlenemedi })).f });
    const r3 = await yaz(c.deps, { ...ISTEK, takipci: 'sabitle' });
    expect([r3.status, r3.body]).toEqual([409, { error: sabitlenemedi.error, code: 'sabitlenemedi', kural: 'fiyat', subeler: [{ id: 'marina', ad: 'Marina' }] }]);
  });

  it('yazımın zaman aşımı "yazılmış olabilir, yeniden deneyin" der (okumanınki demez)', async () => {
    const zaman = sahtePanel(() => new DOMException('zaman', 'TimeoutError')).f;
    expect(await panelCagir({ op: 'fiyat' }, { vars: VARS, fetch: zaman })).toMatchObject({ tur: 'kapali', kod: 'panel_ulasilamadi', neden: expect.stringMatching(/yazılmış olabilir/) });
    expect(await panelCagir({ op: 'oku' }, { vars: VARS, fetch: zaman })).toMatchObject({ tur: 'kapali', neden: expect.not.stringMatching(/yazılmış/) });
  });

  it('öteki şubelerde de değiştirmek yalnız sahibin: yönetici birlikte ya da tabanOnay ile 403, panele gidilmez; sabitle serbest', async () => {
    const { deps, panel, store } = kur();
    for (const ek of [{ takipci: 'birlikte' }, { tabanOnay: true }]) {
      const r = await yaz(deps, { ...ISTEK, ...ek });
      expect([r.status, r.body.code]).toEqual([403, 'not_allowed']);
      expect(r.body.error).toMatch(/yalnız sahip/);
    }
    expect(panel.gelen).toHaveLength(0);
    expect(gecmisOf(store)).toHaveLength(0);
    expect((await yaz(deps, { ...ISTEK, takipci: 'sabitle' })).status).toBe(200);
    expect(panel.gelen).toHaveLength(1);
  });

  it('409 taban_etkiler saatlik sayaca girmez (panel bir şey yazmadı): seçimli tekrarla aynı yazım bir kez sayılır', async () => {
    const yanitlar: { status: number; json: unknown }[] = [
      { status: 409, json: { error: 'Marina şubesi de etkilenir', code: 'taban_etkiler', subeler: [{ id: 'marina', ad: 'Marina' }] } },
      { status: 200, json: { ok: true, degisti: true, mesaj: 'Tuzla · Tea', onceki: KALEM.fiyat, sonraki: { priceMinor: 7500, priceMinorL: 10000 }, effectiveFrom: new Date(NOW).toISOString(), hemen: true, siteyeYazildi: false, isaret: '7.0', item: KALEM } },
    ];
    const { deps, store } = kur({ oturum: sahip, panelFetch: sahtePanel(() => yanitlar.shift()!).f });
    const sayac = () => Number([...store.entries()].find(([k]) => k.includes('fiyat-sayac'))?.[1] ?? 0);
    expect((await yaz(deps, ISTEK)).body.code).toBe('taban_etkiler');
    expect(sayac()).toBe(0);
    expect((await yaz(deps, { ...ISTEK, requestId: '2b6f2c1e-7a3d-4e5f-8b9c-1d2e3f4a5b6c', takipci: 'sabitle' })).status).toBe(200);
    expect(sayac()).toBe(1);
  });

  it('bugünkü panel takipci’yi bilmez: "yalnız bu şube"ye de 409 taban_etkiler döner, aynen iletilir (ekran sahibe onay sorar)', async () => {
    const { deps } = kur({ oturum: sahip, panelFetch: sahtePanel(() => ({ status: 409, json: { error: 'Marina şubesi de etkilenir', code: 'taban_etkiler', subeler: [{ id: 'marina', ad: 'Marina' }] } })).f });
    const r = await yaz(deps, { ...ISTEK, takipci: 'sabitle' });
    expect(r.body).toEqual({ error: 'Marina şubesi de etkilenir', code: 'taban_etkiler', kural: 'fiyat', subeler: [{ id: 'marina', ad: 'Marina' }] });
  });

  it('panelin sabitlediği şubeler yanıta yalnız kimlik ve adla geçer', async () => {
    const yanit = { ok: true, degisti: true, mesaj: 'Tuzla · Tea', onceki: KALEM.fiyat, sonraki: { priceMinor: 7500, priceMinorL: 10000 }, effectiveFrom: new Date(NOW).toISOString(), hemen: true, siteyeYazildi: false, isaret: '7.0', item: KALEM, sabitlenen: [{ id: 'marina', ad: 'Marina', sir: 'x' }, 'bozuk'] };
    const { deps } = kur({ oturum: sahip, panelFetch: sahtePanel(() => ({ status: 200, json: yanit })).f });
    const r = await yaz(deps, { ...ISTEK, takipci: 'sabitle' });
    expect(r.body.sabitlenen).toEqual([{ id: 'marina', ad: 'Marina' }]);
    expect(r.text).not.toContain('sir');
  });

  it('Geçmiş satırı fiyat ayrıntısını taşır (şube, ürün, önceki ve yeni fiyat, Hemen): "Önceki fiyata dön" bundan', async () => {
    const { deps, store } = kur();
    expect((await yaz(deps, ISTEK)).status).toBe(200);
    const g = gecmisOf(store)[0]!;
    expect(g.fiyat).toEqual({ sube: 'marina', item: { id: '211' }, ad: 'Tea', onceki: { priceMinor: 5000, priceMinorL: 7500 }, sonraki: { priceMinor: 7500, priceMinorL: 10000 }, hemen: true });
    expect(fiyatIziOku(g.fiyat)).toEqual(g.fiyat);
    // Bozuk ayrıntı okunmaz (eski satırda alan yok)
    expect(fiyatIziOku(undefined)).toBeNull();
    expect(fiyatIziOku({ ...g.fiyat, sube: 'Kötü' })).toBeNull();
    expect(fiyatIziOku({ ...g.fiyat, item: { id: '0' } })).toBeNull();
    expect(fiyatIziOku({ ...g.fiyat, onceki: { priceMinor: -1, priceMinorL: 0 } })).toBeNull();
    expect(fiyatIziOku({ ...g.fiyat, item: { siteMenuId: 'latte' } })).toMatchObject({ item: { siteMenuId: 'latte' } });
  });
});

describe('dalga 2: bekleyen fiyatın iptali, toplu değişiklik, notlar', () => {
  const sahipOturum = async () => ({ eposta: 'sahip@ornek.test', rol: 'sahip' as const });
  const IPTAL = { islem: 'iptal', requestId: '3b6f2c1e-7a3d-4e5f-8b9c-1d2e3f4a5b6c', item: { id: '211' }, effectiveFrom: '2026-12-04T02:00:00.000Z', surum: '0123456789ab', ad: 'Tea', hedef: KASA };

  it('iptal isteğinin doğrulaması: kimlik, ürün, an, sürüm; bilinmeyen alan geçmez', () => {
    expect(iptalIstegiDogrula(IPTAL)).toMatchObject({ ok: true, istek: { islem: 'iptal', item: { id: '211' }, effectiveFrom: '2026-12-04T02:00:00.000Z', surum: '0123456789ab', hedef: KASA } });
    expect(iptalIstegiDogrula({ ...IPTAL, islem: 'fiyat' })).toMatchObject({ ok: false });
    expect(iptalIstegiDogrula({ ...IPTAL, effectiveFrom: undefined })).toMatchObject({ ok: false, hata: 'Bekleyen fiyatın anı anlaşılamadı' });
    expect(iptalIstegiDogrula({ ...IPTAL, item: { id: '0' } })).toMatchObject({ ok: false, hata: 'Ürün anlaşılamadı' });
    expect(iptalIstegiDogrula({ ...IPTAL, surum: 'kısa' })).toMatchObject({ ok: false });
    const r = iptalIstegiDogrula({ ...IPTAL, set: { priceMinor: 1 }, sube: 'Kötü Şube' });
    expect(r.ok && r.istek).not.toHaveProperty('set');
    expect(r.ok && r.istek).not.toHaveProperty('sube');
  });

  it('okumanın iptal yeteneği yalnız panel bildiriyorsa (eski panelde alan yok)', () => {
    expect(panelOkumasi({ ...OKU, iptal: true })!.iptal).toBe(true);
    expect(panelOkumasi(OKU)).not.toHaveProperty('iptal');
    expect(panelOkumasi({ ...OKU, iptal: 'evet' })).not.toHaveProperty('iptal');
  });

  it('iptal panele imzalı op iptal olarak gider; Geçmiş’e bir satır, aynı kimlikle ikinci kez yazılmaz', async () => {
    const yanit = { ok: true, iptal: true, mesaj: 'Marina · Tea: 4 Aralık 05:00’ten bekleyen 75 ₺ / 100 ₺ iptal edildi', effectiveFrom: IPTAL.effectiveFrom, isaret: '8.0', item: { ...KALEM, bekleyen: [] }, gizli: 'x' };
    const p = sahtePanel(() => ({ status: 200, json: yanit }));
    const { deps, store } = kur({ panelFetch: p.f });
    const r = await yaz(deps, IPTAL);
    expect(r.status).toBe(200);
    expect(r.body).toMatchObject({ ok: true, iptal: true, mesaj: yanit.mesaj, effectiveFrom: IPTAL.effectiveFrom, isaret: '8.0' });
    expect(r.text).not.toContain('gizli');
    expect(p.gelen).toHaveLength(1);
    expect(p.gelen[0]!.imzaTutar).toBe(true);
    expect(p.gelen[0]!.body).toMatchObject({ v: 1, op: 'iptal', requestId: IPTAL.requestId, branch: 'marina', item: { id: '211' }, effectiveFrom: IPTAL.effectiveFrom, surum: '0123456789ab', actor: { email: 'selin@ornek.test' } });
    expect(p.gelen[0]!.body).not.toHaveProperty('set');
    expect(gecmisOf(store).map((g) => g.ozet)).toEqual([`Fiyat iptali: ${yanit.mesaj}`]);
    // Aynı istek kimliğinin yeniden denemesi (panel saklı yanıtı döner): Geçmiş’e ikinci satır yok
    expect((await yaz(deps, IPTAL)).status).toBe(200);
    expect(gecmisOf(store)).toHaveLength(1);
  });

  it('iptalin hataları: eski panel panel_eski, Tuzla satırı Marina’yı etkiliyorsa not_owner şubelerle, stale güncel kalemle; Geçmiş’e yazılmaz', async () => {
    const eski = kur({ panelFetch: sahtePanel(() => ({ status: 400, json: { error: 'Geçersiz istek', code: 'invalid', field: 'op' } })).f });
    const r1 = await yaz(eski.deps, IPTAL);
    expect([r1.status, r1.body.code]).toEqual([400, 'panel_eski']);
    expect(r1.body.error).toMatch(/henüz bilmiyor/);
    const sahipDegil = kur({ panelFetch: sahtePanel(() => ({ status: 403, json: { error: 'Marina de etkilenir; yalnız sahip', code: 'not_owner', subeler: [{ id: 'marina', ad: 'Marina', x: 1 }] } })).f });
    const r2 = await yaz(sahipDegil.deps, IPTAL);
    expect([r2.status, r2.body.code, r2.body.subeler]).toEqual([403, 'not_owner', [{ id: 'marina', ad: 'Marina' }]]);
    const bayat = kur({ panelFetch: sahtePanel(() => ({ status: 409, json: { error: 'Bekleyen fiyat artık yok', code: 'stale', item: KALEM } })).f });
    const r3 = await yaz(bayat.deps, IPTAL);
    expect([r3.status, r3.body.code, (r3.body.item as PanelKalem).surum]).toEqual([409, 'stale', KALEM.surum]);
    for (const k of [eski, sahipDegil, bayat]) expect(gecmisOf(k.store)).toHaveLength(0);
  });

  it('iptal: yalnız görür okuyamaz, bozuk istek panele gitmez', async () => {
    const iz = kur({ oturum: async () => ({ eposta: 'iz@ornek.test', rol: 'izleyici' }) });
    expect((await yaz(iz.deps, IPTAL)).status).toBe(403);
    const bozuk = kur();
    expect((await yaz(bozuk.deps, { ...IPTAL, effectiveFrom: 'yarın' })).status).toBe(400);
    expect(iz.panel.gelen).toHaveLength(0);
    expect(bozuk.panel.gelen).toHaveLength(0);
  });

  it('toplu yazım yalnız sahibin: yönetici 403 (panele gidilmez), sahip yazar; toplu bayrağı panele gitmez', async () => {
    const y = kur();
    const r = await yaz(y.deps, { ...ISTEK, toplu: true });
    expect([r.status, r.body.code]).toEqual([403, 'not_allowed']);
    expect(r.body.error).toMatch(/yalnız sahip/);
    expect(y.panel.gelen).toHaveLength(0);
    const s = kur({ oturum: sahipOturum });
    expect((await yaz(s.deps, { ...ISTEK, toplu: true })).status).toBe(200);
    expect(s.panel.gelen).toHaveLength(1);
    expect(s.panel.gelen[0]!.body).not.toHaveProperty('toplu');
    expect(fiyatIstegiDogrula({ ...ISTEK, toplu: 'evet' })).toMatchObject({ ok: true, istek: expect.not.objectContaining({ toplu: expect.anything() }) });
  });

  it('art arda yazım sunucuda da toplu sayılır: sahip olmayan 10 dakikada en çok 10 ürün (bayraksız da), sahip serbest', async () => {
    const y = kur();
    const kimlik = (i: number) => `0b6f2c1e-7a3d-4e5f-8b9c-${String(i).padStart(12, '0')}`;
    for (let i = 0; i < FIYAT_SERI_EN_COK; i++) expect((await yaz(y.deps, { ...ISTEK, requestId: kimlik(i) })).status).toBe(200);
    const r = await yaz(y.deps, { ...ISTEK, requestId: kimlik(99) });
    expect([r.status, r.body.code]).toEqual([403, 'not_allowed']);
    expect(r.body.error).toMatch(/yalnız sahip/);
    expect(y.panel.gelen).toHaveLength(FIYAT_SERI_EN_COK);
    // Reddedilen deneme saatlik sayaca girmez
    expect(Number([...y.store.entries()].find(([k]) => k.includes('fiyat-sayac'))?.[1])).toBe(FIYAT_SERI_EN_COK);
    // Daha önce sayılmış isteğin yeniden denemesi (saklı yanıt) sınır dolu olsa da geçer, yeniden sayılmaz
    expect((await yaz(y.deps, { ...ISTEK, requestId: kimlik(3) })).status).toBe(200);
    // Pencere geçince yeniden yazar
    const sonra = { ...y.deps, now: () => NOW + 11 * 60_000 };
    expect((await yaz(sonra, { ...ISTEK, requestId: kimlik(100) })).status).toBe(200);
    const s = kur({ oturum: sahipOturum });
    for (let i = 0; i < FIYAT_SERI_EN_COK + 2; i++) expect((await yaz(s.deps, { ...ISTEK, requestId: kimlik(i) })).status).toBe(200);
  });

  it('seri sınırında yalnız başarılı ve yeni yazım sayılır: panelin reddi, "değişmedi" ve aynı kimliğin saklı yanıtı sayılmaz', async () => {
    const kimlik = (i: number) => `1b6f2c1e-7a3d-4e5f-8b9c-${String(i).padStart(12, '0')}`;
    let kod = 502;
    const tamam = { ok: true, degisti: true, mesaj: 'Marina · Tea', onceki: KALEM.fiyat, sonraki: { priceMinor: 7500, priceMinorL: 10000 }, effectiveFrom: new Date(NOW).toISOString(), hemen: true, siteyeYazildi: false, isaret: '7.0', item: KALEM };
    const hatalar: Record<number, unknown> = {
      502: { error: 'Site kapalı', code: 'site' },
      409: { error: 'Fiyat panelde bu arada değişti', code: 'stale', item: KALEM },
      422: { error: 'Kural', code: 'rule' },
      403: { error: 'Yönetici değil', code: 'not_admin' },
      429: { error: 'Çok istek', code: 'rate_limited' },
    };
    const { deps, store, panel } = kur({
      panelFetch: sahtePanel((b) => (b.op === 'oku' ? { status: 200, json: OKU } : kod === 200 ? { status: 200, json: tamam } : kod === 201 ? { status: 200, json: { ...tamam, degisti: false } } : { status: kod, json: hatalar[kod] })).f,
    });
    const seri = () => Number([...store.entries()].find(([k]) => k.includes('fiyat-seri:'))?.[1] ?? 0);
    // Site kapalıyken ve panelin öteki retlerinde: 15 başarısız deneme sayılmaz
    let n = 0;
    for (const k of [502, 409, 422, 403, 429]) {
      kod = k;
      for (let i = 0; i < 3; i++) expect((await yaz(deps, { ...ISTEK, requestId: kimlik(n++) })).status).toBe(k);
    }
    // "Değişmedi" (panel bir şey yazmadı) sayılmaz
    kod = 201;
    expect((await yaz(deps, { ...ISTEK, requestId: kimlik(n++) })).status).toBe(200);
    expect(seri()).toBe(0);
    // 10 başarılı yazım; her birinin yeniden denemesi (saklı yanıt) sayılmaz
    kod = 200;
    for (let i = 0; i < FIYAT_SERI_EN_COK; i++) {
      const id = kimlik(100 + i);
      expect((await yaz(deps, { ...ISTEK, requestId: id })).status).toBe(200);
      expect((await yaz(deps, { ...ISTEK, requestId: id })).status).toBe(200);
    }
    expect(seri()).toBe(FIYAT_SERI_EN_COK);
    const gidenler = panel.gelen.length;
    const r = await yaz(deps, { ...ISTEK, requestId: kimlik(200) });
    expect([r.status, r.body.code]).toEqual([403, 'not_allowed']);
    expect(panel.gelen.length).toBe(gidenler);
  });

  it('okumada Tuzla’nın zamanlı yazımı ayrı alanla (anaZamanli): bu kasa zamanlı sayar, alan yoksa neden kalır', () => {
    const neden = 'Ana şubede siteden gelen ürünün zamanlı fiyatı yok';
    expect(panelKalemiOku({ ...SITELI, zamanli: neden, anaZamanli: true })!.zamanli).toBe(true);
    expect(panelKalemiOku({ ...SITELI, zamanli: neden })!.zamanli).toBe(neden);
    expect(panelKalemiOku({ ...SITELI, zamanli: neden, anaZamanli: 'evet' })!.zamanli).toBe(neden);
    // Kalem yazılamıyorsa (can nedeni) zamanlı da açılmaz
    expect(panelKalemiOku({ ...SITELI, can: 'Seçenek', zamanli: 'Seçenek', anaZamanli: true })!.zamanli).toBe('Seçenek');
  });

  it('toplu değişiklikte bekleyen fiyat: Hemen not, zamanlı yazımda o andan önce bekleyen engel, sonra bekleyen not', () => {
    const b = [
      { effectiveFrom: '2026-12-05T02:00:00.000Z', priceMinor: 16000 },
      { effectiveFrom: '2026-12-01T02:00:00.000Z', priceMinor: 9000 },
    ];
    expect(topluBekleyen([], null, NOW)).toEqual({ engel: null, not: null });
    expect(topluBekleyen([{ effectiveFrom: '2026-12-01T02:00:00.000Z', priceMinor: 9000 }], null, NOW)).toEqual({ engel: null, not: null });
    expect(topluBekleyen(b, null, NOW)).toMatchObject({ engel: null, not: expect.stringMatching(/160.+yerine geçer/) });
    expect(topluBekleyen(b, '2026-12-04T02:00:00.000Z', NOW)).toMatchObject({ engel: null, not: expect.stringMatching(/Sonra bekleyen/) });
    expect(topluBekleyen(b, '2026-12-05T02:00:00.000Z', NOW)).toMatchObject({ engel: expect.stringMatching(/önce bekleyen/), not: null });
    expect(topluBekleyen([{ effectiveFrom: '2026-12-05T02:00:00.000Z', priceMinor: null }], null, NOW).not).toMatch(/ana şubenin fiyatına dönüş/);
    // Satır notu taşır, engelli satır taşımaz
    expect(topluSatiri({ urun: 'u', ad: 'Latte', yol: 'panel', onceki: { m: 10000, l: null }, yuzde: 10, adim: 100, not: 'n' }).not).toBe('n');
    expect(topluSatiri({ urun: 'u', ad: 'Latte', yol: 'panel', onceki: { m: 10000, l: null }, yuzde: 10, adim: 100, engel: 'e', not: 'n' }).not).toBeNull();
  });

  it('toplu yeni fiyat: kuruşta tam sayı, adıma yuvarlanır, en az 1 ₺; yüzde metni', () => {
    expect(topluYeniFiyat(10000, 10, 100)).toBe(11000);
    expect(topluYeniFiyat(13500, 7.5, 100)).toBe(14500); // 145,125 → 145
    expect(topluYeniFiyat(13500, 7.5, 1)).toBe(14513); // 145,125 ₺ → 14512,5 kuruş yukarı
    expect(topluYeniFiyat(13500, 10, 500)).toBe(15000); // 148,5 → 150
    expect(topluYeniFiyat(4990, 10, 100)).toBe(5500); // 54,89 → 55
    expect(topluYeniFiyat(150, -90, 100)).toBe(100); // 0,15 ₺ → en az 1 ₺
    expect(topluYeniFiyat(0, 10, 100)).toBeNull();
    expect(topluYeniFiyat(1000, Number.NaN, 100)).toBeNull();
    // Kayan nokta: 0,1 × 3 gibi değil; 3 × 1,1 tam 3,30 ₺
    expect(topluYeniFiyat(300, 10, 1)).toBe(330);
    expect(yuzdeOku('10')).toBe(10);
    expect(yuzdeOku('+7,5')).toBe(7.5);
    expect(yuzdeOku('−5 %')).toBe(-5);
    expect(yuzdeOku('%-12.5')).toBe(-12.5);
    expect(yuzdeOku('7,55')).toBeNull();
    expect(yuzdeOku('1000')).toBeNull();
    expect(yuzdeOku('on')).toBeNull();
    expect([TOPLU_EN_COK, TOPLU_YUZDE_EN_AZ, TOPLU_YUZDE_EN_COK]).toEqual([30, -90, 300]);
  });

  it('toplu önizleme satırı: iki boy aynı yüzdeyle, değişim seviyesi tek pencereyle aynı, yuvarlamada değişmeyen ve engelli atlanır', () => {
    const a = topluSatiri({ urun: 'u1', ad: 'Latte', yol: 'panel', onceki: { m: 10000, l: 12000 }, yuzde: 10, adim: 100 });
    expect(a).toMatchObject({ yeni: { m: 11000, l: 13200 }, degisim: { seviye: 'olagan' }, engel: null });
    expect(topluSatiri({ urun: 'u1', ad: 'Latte', yol: 'panel', onceki: { m: 10000, l: null }, yuzde: 30, adim: 100 })).toMatchObject({ yeni: { m: 13000, l: null }, degisim: { seviye: 'uyari' } });
    expect(topluSatiri({ urun: 'u1', ad: 'Latte', yol: 'panel', onceki: { m: 10000, l: null }, yuzde: -50, adim: 100 }).degisim!.seviye).toBe('tehlike');
    expect(topluSatiri({ urun: 'u1', ad: 'Latte', yol: 'panel', onceki: { m: 10000, l: null }, yuzde: 150, adim: 100 }).degisim!.seviye).toBe('tehlike');
    expect(topluSatiri({ urun: 'u1', ad: 'Su', yol: 'kasa', onceki: { m: 1000, l: null }, yuzde: 1, adim: 500 }).engel).toBe('Yuvarlamayla fiyat değişmiyor');
    expect(topluSatiri({ urun: 'u1', ad: 'Su', yol: 'kasa', onceki: { m: 1000, l: null }, yuzde: 10, adim: 100, engel: 'Bu ürünün fiyatı yalnız hemen değişir' }).engel).toBe('Bu ürünün fiyatı yalnız hemen değişir');
    // L'si 0 (ana şubeyi izliyor) ya da yok: yalnız M
    expect(topluSatiri({ urun: 'u1', ad: 'Latte', yol: 'panel', onceki: { m: 10000, l: 0 }, yuzde: 10, adim: 100 }).yeni).toEqual({ m: 11000, l: null });
  });

  it('Tuzla notları: zamanlı L satırı M’yi taşır; Hemen yazımda bekleyen fiyat yerine geçer', () => {
    const t = { home: true, siteli: true, hemen: false, set: { priceMinorL: 15000 }, m: 13500, an: '7 Aralık 05:00 itibarıyla' };
    expect(tuzlaMNotu(t)).toMatch(/M fiyatını da 135/);
    expect(tuzlaMNotu({ ...t, home: false })).toBeNull();
    expect(tuzlaMNotu({ ...t, siteli: false })).toBeNull();
    expect(tuzlaMNotu({ ...t, hemen: true })).toBeNull();
    expect(tuzlaMNotu({ ...t, set: { priceMinor: 14000, priceMinorL: 15000 } })).toBeNull();
    const b = [
      { effectiveFrom: '2026-12-05T02:00:00.000Z', priceMinor: 16000 },
      { effectiveFrom: '2026-12-04T02:00:00.000Z', priceMinor: 15000 },
      { effectiveFrom: '2026-12-01T02:00:00.000Z', priceMinor: 9000 },
    ];
    expect(bekleyenYerineGecerNotu(b, NOW)).toMatch(/150/);
    expect(bekleyenYerineGecerNotu([], NOW)).toBeNull();
    expect(bekleyenYerineGecerNotu([{ effectiveFrom: '2026-12-05T02:00:00.000Z', priceMinor: null }], NOW)).toBeNull();
  });
});
