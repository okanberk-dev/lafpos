import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { DEPO, DK, type StokluKasa, stokluKasa } from './stoklu-kasa';

/**
 * Kısa stok sorusu (server/sync/stok-sinyali.ts; docs/03-ENTEGRASYON.md §4l "Kısa stok sorusu"): mağaza kasası panele "yeni
 * belge var mı" diye sorar, işaret değiştiyse belge listesini hemen çeker; biten sayımın sonucu ve onaylı belgenin
 * bildirimi aynı turun sonunda gider. Kafe kasasının hiç sormadığı tests/stok-belgesi-kafe-sabit.test.ts'te
 */
const SN = 1000;
const SAAT = 3600_000;

let k: StokluKasa;
let ss: typeof import('../server/sync/stok-sinyali');
let gunAcik = false;

beforeAll(async () => {
  k = await stokluKasa();
  ss = await import('../server/sync/stok-sinyali');
}, 60_000);
afterAll(() => k?.cleanup());

const say = (yol: string) => k.panel.istekler.filter((i) => i.yol === yol).length;
const sorular = () => say('stok/isaret');
const cekimler = () => say('stok/belgeler');
const durum = () => k.ayar.getSyncState<Record<string, unknown>>('stok.belgeler')!;
/** Süren belge turu ve gönderim bitene dek: dakikalık iş bu testlerde hiç koşmaz */
async function durul() {
  for (let i = 0; i < 4; i++) await new Promise((r) => setTimeout(r, 15));
}
/** Saniyelik tik: saat bir saniye ilerler */
async function tik(ms = SN) {
  k.ilerle(ms);
  const r = await ss.stokSinyaliTick();
  await durul();
  return r;
}
async function saniyeler(n: number, adim = 1) {
  for (let i = 0; i < n; i += adim) {
    k.ilerle(adim * SN);
    await ss.stokSinyaliTick();
  }
  await durul();
}
const iso = (ms: number) => new Date(ms).toISOString();
const sayim = (id: number, o: Record<string, unknown> = {}) => ({ id, surum: 1, tur: 'sayim', durum: 'kasada', kapsam: 'bolum', kapsamUrunler: [3], acilis: false, bitti: iso(k.simdi()), satirlar: [[3, null, null, 4, k.simdi() - DK, k.simdi() - DK]], ...o });
const panelde = (...belgeler: unknown[]) => {
  k.panel.belgeler = belgeler;
  k.panel.isaret++;
};

/** Saat ne kadar ilerlerse ilerlesin personel oturumda kalır */
const oturumTazele = () => k.db.update(k.schema.sessions).set({ lastSeenAt: k.simdi(), expiresAt: k.simdi() + 30 * 24 * SAAT }).run();

/** Her deneme: gün kapalı, kasa panelin son işaretini işlemiş, panelde iş yok, sinyal yeni başlamış */
beforeEach(async () => {
  oturumTazele();
  if (gunAcik) await k.gunKapat();
  gunAcik = false;
  k.ertesiGun();
  Object.assign(k.panel, { belgeler: [], acik: [], sonra: 3, suren: true, isaretYaniti: null });
  k.panel.isaret++;
  await k.soru();
  await k.gonder();
  ss.stokSinyaliniSifirla(k.simdi());
  k.panel.istekler = [];
});
const gunAc = async () => {
  oturumTazele();
  await k.gunAc();
  gunAcik = true;
};

describe('bekleme kuralları (saf)', () => {
  it('aralık panelin dediği kadar, 3 ile 300 saniye arasında; söylemezse 60', () => {
    expect([3, 15, 60, 0, -5, 1, 299.5, 301, 1e9].map((x) => ss.stokSonraMs(x))).toEqual([3, 15, 60, 3, 3, 3, 299.5, 300, 300].map((x) => x * SN));
    for (const x of [undefined, null, '15', Number.NaN, Number.POSITIVE_INFINITY, {}]) expect(ss.stokSonraMs(x)).toBe(60 * SN);
  });

  it('404, 401, 409 ve 503 bir saat; 429 Retry-After kadar; 5xx 30 saniyeden iki katına, en çok 15 dakika', () => {
    for (const s of [404, 401, 409, 503]) expect(ss.stokYanitBeklemesi(s, undefined, 1)).toBe(SAAT);
    const b = (sn: string) => new Headers({ 'retry-after': sn });
    expect(ss.stokYanitBeklemesi(429, b('60'), 1)).toBe(60 * SN);
    expect(ss.stokYanitBeklemesi(429, b('200'), 1)).toBe(200 * SN);
    expect(ss.stokYanitBeklemesi(429, b('1'), 1)).toBe(3 * SN);
    expect(ss.stokYanitBeklemesi(429, b('999999'), 1)).toBe(SAAT);
    expect(ss.stokYanitBeklemesi(429, undefined, 1)).toBe(60 * SN);
    expect([1, 2, 3, 4, 5, 6, 7, 20].map((n) => ss.stokYanitBeklemesi(500, undefined, n) / SN)).toEqual([30, 60, 120, 240, 480, 900, 900, 900]);
  });

  it('gün kapalı ve iş sürmüyorsa sorulmaz; gün açık, iş sürüyor, yanıt henüz yok ya da yeni işaret varsa sorulur', () => {
    const bos = { gunAcik: false, suren: false, yeniIsaret: false };
    expect(ss.stokSorulurMu(bos)).toBe(false);
    for (const x of [{ gunAcik: true }, { suren: true }, { suren: null }, { yeniIsaret: true }]) expect(ss.stokSorulurMu({ ...bos, ...x }), JSON.stringify(x)).toBe(true);
  });
});

describe('belge birkaç saniyede', () => {
  it('biten sayım 3 saniyede iner ve sonucu hemen gider; onaylı belge 3 saniyede uygulanır ve bildirimi hemen gider', async () => {
    await gunAc();
    expect(await tik()).toBe('soruldu');
    expect([sorular(), cekimler()]).toEqual([1, 0]);

    // Telefonda "Bitir": sonraki soru en geç 3 saniye sonra
    panelde(sayim(901));
    await saniyeler(3);
    expect([sorular(), cekimler()]).toEqual([2, 1]);
    const sonuc = k.giden('belge/sonuc') as { belge: number; satirlar: number[][] }[];
    expect(sonuc).toHaveLength(1);
    expect(sonuc[0]).toMatchObject({ belge: 901, satirlar: [[3, 0, 4, 0]] });

    // Panelde onay
    panelde(sayim(901, { surum: 2, durum: 'onaylandi', onaylandi: iso(k.simdi()), onaylayan: 'Onaylayan', egitim: k.ayar.trainingMode(), sayilmayanlar: 'degistirme', satirlar: [[3, null, null, 4, (k.panel.belgeler[0] as { satirlar: number[][] }).satirlar[0]![4], 4]] }));
    await saniyeler(3);
    expect(cekimler()).toBe(2);
    expect(k.uygulanan(901)).toBeDefined();
    expect(k.giden('belge/uygulandi')).toMatchObject([{ belge: 901 }]);
    // Bağlantı sorusu hiç gitmedi: belge onu beklemedi
    expect(say('baglanti')).toBe(0);
  });

  it('istek imzalı, sorgusu yalnız şube; aralığı panel söyler', async () => {
    await gunAc();
    Object.assign(k.panel, { sonra: 15 });
    await saniyeler(1);
    expect([...k.panel.istekler.find((i) => i.yol === 'stok/isaret')!.q]).toEqual([['sube', 'marina']]);
    await saniyeler(14);
    expect(sorular()).toBe(1);
    await saniyeler(1);
    expect(sorular()).toBe(2);
  });

  it('aynı işarette liste çekilmez; aynı durum dakikada birden sık yazılmaz', async () => {
    await gunAc();
    await tik();
    const ilk = durum().panelAt;
    await saniyeler(30);
    expect(sorular()).toBeGreaterThan(8);
    expect(cekimler()).toBe(0);
    expect(durum().panelAt).toBe(ilk);
    await saniyeler(40);
    expect(durum().panelAt).toBeGreaterThan(ilk as number);
  });
});

describe('aynı anda birden çok yerin sayımı', () => {
  it('Mağaza ile deponun açık sayımları ayrı okutulur; ikisi birden bitince her birinin sonucu kendi yerinden hesaplanıp aynı turda gider', async () => {
    await k.fis(930, 'mal_kabul', [[5, 7]]);
    await k.fis(931, 'mal_kabul', [[5, 2]], { depo: DEPO });
    await gunAc();
    const baslik = (id: number, yer?: string) => ({ id, tur: 'sayim', kapsam: 'bolum', acildi: iso(k.simdi()), ...(yer ? { yer } : {}) });
    Object.assign(k.panel, { acik: [baslik(932), baslik(933, 'Arka depo')] });
    panelde();
    await saniyeler(4);
    expect(durum().acik).toMatchObject([{ belge: 932 }, { belge: 933, yer: 'Arka depo' }]);
    expect(k.sb.stokSayimiAcik()).toBe(true);
    // Biri bitince öbürü hâlâ açık: kör sayım sürer
    k.panel.istekler = [];
    const ortak = { kapsamUrunler: [5] };
    k.panel.acik = [baslik(933, 'Arka depo')];
    k.ilerle(2 * DK);
    const magaza = sayim(932, { ...ortak, satirlar: [[5, null, null, 6, k.simdi() - SN, k.simdi() - SN]] });
    panelde(magaza);
    await saniyeler(3);
    expect(k.sb.stokSayimiAcik()).toBe(true);
    k.panel.acik = [];
    panelde(magaza, sayim(933, { ...ortak, depo: DEPO, satirlar: [[5, null, null, 3, k.simdi() - SN, k.simdi() - SN]] }));
    await saniyeler(3);
    expect(k.sb.stokSayimiAcik()).toBe(false);
    expect(k.giden('belge/sonuc')).toMatchObject([{ belge: 932, satirlar: [[5, 7, -1, 0]] }, { belge: 933, satirlar: [[5, 2, 1, 0]] }]);
  });
});

describe('sinyal turu', () => {
  it('bağlantı sorusuyla aynı anda gelse de liste bir kez çekilir', async () => {
    await gunAc();
    await tik();
    k.ilerle(3 * SN);
    panelde(sayim(911));
    await k.bd.pullConnections();
    await Promise.all([ss.stokSinyaliTick(), k.sb.stokBelgeTuru({ neden: 'sinyal' }), k.sb.stokBelgeTuru({ neden: 'soru' }), k.sb.stokBelgeTuru({ neden: 'sinyal' })]);
    await durul();
    expect(cekimler()).toBe(1);
    expect(k.giden('belge/sonuc')).toHaveLength(1);
    expect((await k.sb.stokBelgeTuru({ neden: 'sinyal' })).neden).toBe('işaret işlendi');
  });

  it('bağlantı sorusunun son işlerini (arşiv) sinyal başlatmaz; sinyal sürerken gelen soru onları atlamaz', async () => {
    // Ayrıntısı saklanmamış eski sayım: arşive yalnız bağlantı sorusunun ardından bakılır
    const { schema, db } = k;
    db.insert(schema.stockDocsApplied).values({ panelDocId: 77, kind: 'sayim', isaret: '1', appliedAt: k.simdi() - SAAT, egitim: false } as never).run();
    k.ayar.setSyncState('stok.arsiv', {});
    await gunAc();
    panelde();
    await saniyeler(4);
    expect(cekimler()).toBe(1);
    expect(say('stok/uygulananlar')).toBe(0);
    panelde();
    k.ilerle(3 * SN);
    await k.bd.pullConnections();
    void k.sb.stokBelgeTuru({ neden: 'sinyal' });
    await k.sb.stokBelgeTuru({ neden: 'soru' });
    await durul();
    expect(cekimler()).toBe(2);
    expect(say('stok/uygulananlar')).toBeGreaterThan(0);
    db.delete(schema.stockDocsApplied).run();
  });

  it('liste alınamazsa bekleme kurallarına uyar: 2 dk, 10 dk, üçüncüden sonra yalnız bağlantı sorusu; yeni işaret beklemeyi kaldırmaz', async () => {
    await gunAc();
    await tik();
    panelde();
    k.ayar.setSyncState('stok.belgeler', { ...durum(), hata: 'x', hataTuru: 'ag', hataIsaret: 'eski', hataSayisi: 1, sonraki: k.simdi() + 2 * DK });
    await saniyeler(60);
    expect(cekimler()).toBe(0);
    await saniyeler(70);
    expect(cekimler()).toBe(1);

    panelde();
    k.ayar.setSyncState('stok.belgeler', { ...durum(), hata: 'x', hataTuru: 'ag', hataIsaret: String(k.panel.isaret), hataSayisi: 3, sonraki: 0 });
    await saniyeler(30);
    expect(cekimler()).toBe(1);
    await k.soru();
    expect(cekimler()).toBe(2);

    panelde();
    k.ayar.setSyncState('stok.belgeler', { ...durum(), hata: 'x', hataTuru: 'hiz', sonraki: k.simdi() + 60 * SN });
    await saniyeler(30);
    expect(cekimler()).toBe(2);
    await saniyeler(40);
    expect(cekimler()).toBe(3);
  });
});

describe('panel yanıt vermeyince', () => {
  it('404 (eski panel): bir saat susar, sonra bir kez daha sorar', async () => {
    await gunAc();
    k.panel.isaretYaniti = () => new Response(null, { status: 404 });
    expect(await tik()).toBe('bekle');
    await saniyeler(3590, 10);
    expect(sorular()).toBe(1);
    await saniyeler(20);
    expect(sorular()).toBe(2);
  });

  it('ağ hatası ve 5xx artan beklemeyle; internet durumu "yok"a dönmez; iyi yanıt sayacı sıfırlar', async () => {
    const { internetState } = await import('../server/lib/internet');
    await gunAc();
    k.panel.isaretYaniti = () => 'ag';
    expect(await tik()).toBe('hata');
    expect(internetState().state).not.toBe('yok');
    await saniyeler(29);
    expect(sorular()).toBe(1);
    await saniyeler(1);
    expect(sorular()).toBe(2);
    await saniyeler(59);
    expect(sorular()).toBe(2);
    k.panel.isaretYaniti = null;
    await saniyeler(1);
    expect(sorular()).toBe(3);
    expect(ss.stokSinyaliDurumu()).toMatchObject({ hatalar: 0, sonHata: null });
  });

  it('beklenen alanı taşımayan yanıt geçersizdir: bilinen işaret bozulmaz, hata beklemesi', async () => {
    await gunAc();
    const once = durum();
    for (const govde of [{ ok: true }, { stok: { isaret: '999', v: 1 } }, { ok: true, stok: { isaret: 'boşluk var', v: 1 } }]) {
      ss.stokSinyaliniSifirla(k.simdi());
      k.panel.isaretYaniti = () => Response.json(govde);
      expect(await tik()).toBe('hata');
    }
    expect(durum()).toMatchObject({ alan: true, panelIsaret: once.panelIsaret });
  });
});

describe('gün kapalıyken', () => {
  it('iş sürmüyorsa bir sorudan sonra susar; bağlantı sorusu yeni işaret getirince ve gün açılınca yeniden sorar', async () => {
    Object.assign(k.panel, { sonra: 60, suren: false });
    await saniyeler(600, 10);
    expect(sorular()).toBe(1);

    // Gece sayımı: işaret bağlantı sorusuyla gelir, iş sürdükçe sinyal de sorar
    Object.assign(k.panel, { sonra: 3, suren: true });
    panelde();
    await k.soru();
    await saniyeler(9);
    expect(sorular()).toBeGreaterThanOrEqual(3);

    Object.assign(k.panel, { sonra: 60, suren: false });
    await saniyeler(4);
    const n = sorular();
    await saniyeler(600, 10);
    expect(sorular()).toBe(n);
    await gunAc();
    await tik();
    expect(sorular()).toBe(n + 1);
  });

  it('unutulan açık belge geceyi uyanık geçirtmez: iş sürmüyorsa sorulmaz; yeni işaret ve kasanın yeniden başlaması yine sordurur', async () => {
    // Panel: açık belge durmuş (15 sn), son 2 saatte dokunulmamış
    Object.assign(k.panel, { sonra: 15, suren: false, acik: [{ id: 921, tur: 'sayim', kapsam: 'tam', acildi: iso(k.simdi()) }] });
    panelde();
    await k.soru();
    expect((durum().acik as unknown[]).length).toBe(1);
    await saniyeler(600, 10);
    expect(sorular()).toBe(1);
    panelde();
    await k.soru();
    await saniyeler(600, 10);
    expect(sorular()).toBe(2);
    ss.stokSinyaliniSifirla(k.simdi());
    await saniyeler(600, 10);
    expect(sorular()).toBe(3);
    // Gün açıkken aynı yanıtla 15 saniyede bir
    await gunAc();
    await tik();
    const n = sorular();
    await saniyeler(60);
    expect(sorular()).toBe(n + 4);
  });
});

it('mağazanın stoğu kapanınca ve panel bağlantısı kalkınca soru çıkmaz', async () => {
  const { env } = await import('../server/env');
  await gunAc();
  const adres = env.lafmaliyetUrl;
  env.lafmaliyetUrl = '';
  await saniyeler(300, 10);
  expect(sorular()).toBe(0);
  env.lafmaliyetUrl = adres;
  await saniyeler(70, 10);
  expect(sorular()).toBeGreaterThan(0);
});
