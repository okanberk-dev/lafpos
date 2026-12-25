import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { TEMIZ_SOZLERI, temizSozuMu } from '@shared/deneme-temiz';
import { cevir } from '@shared/dil';
import type { DenemeStatusDTO, DenemeStokOnizlemeDTO, DenemeTemizOnizlemeDTO } from '@shared/types';
import { uyariCevirisi } from '../src/lib/sunucu-metni';
import { PINS } from './harness';
import { ekKayitEkle, STOKLU, STOKSUZ, type StokluKasa, stokluKasa, YENI_PIN } from './stoklu-kasa';

/**
 * Temiz başlangıç (server/services/deneme-temiz.ts; docs/03-ENTEGRASYON.md §4.3): mağazanın stoğunu silen tek yol. Sınananlar:
 * yazılı söz, `stokSil`, PIN ve kendi parmak izi olmadan hiçbir satır değişmez; stoğu koruyan uç hangi gövdeyle çağrılırsa
 * çağrılsın stoğu silmez; gerçek gün ya da gerçek belge varken sunulmaz; stok kapalıyken de gerçek sayılar; sonuç kafenin
 * bitirmesindeki gibi boş bir kasadır
 */
const YOL = '/admin/deneme/temiz-baslangic';
const KORUYAN = '/admin/deneme/bitir-stoklu';
interface Sonuc {
  code: string;
  error: string;
  already: boolean;
  backup: string | null;
}
let k: StokluKasa;
let sifirla: () => void;
let dolu: () => void;
beforeAll(async () => {
  k = await stokluKasa();
  sifirla = k.kaydet();
  sifirla();
  await k.soru();
  await k.gunAc();
  await k.h.ok('kasa', 'POST', '/customers', { name: 'Örnek Müşteri', phone: '0700000001' });
  await k.fis(1, 'mal_kabul', [[3, 20], [4, 5]]);
  await k.satis([[3, 2]]);
  await k.say(11, [[3, 18], [4, 5]]);
  await k.satis([[4, 1]]);
  await k.gunKapat();
  dolu = k.kaydet();
}, 60_000);
afterAll(() => k?.cleanup());
beforeEach(async () => {
  dolu();
  await k.soru();
  await k.gonder();
  k.panel.istekler = [];
});

const onizle = () => k.h.call<DenemeTemizOnizlemeDTO & Sonuc>('patron', 'GET', YOL);
const durum = () => k.h.ok<DenemeStatusDTO>('patron', 'GET', '/admin/deneme');
const iste = (g: Record<string, unknown> = {}, yol = YOL) => k.h.call<Sonuc>('patron', 'POST', yol, { pin: PINS.patron, newPin: YENI_PIN, stokSil: true, soz: TEMIZ_SOZLERI.tr, ...g });
async function ret(istek: () => Promise<{ status: number; json: { code: string } }>, status: number, code: string) {
  const once = [k.goruntu(), k.yedekler()];
  const r = await istek();
  expect([r.status, r.json.code]).toEqual([status, code]);
  expect([k.goruntu(), k.yedekler()]).toEqual(once);
}

describe('yazılı söz', () => {
  it('iki dilin sözü; harf boyu, İ ve boşluk fark etmez, eksik ya da başka söz geçmez', () => {
    for (const x of ['STOKU SİL', 'STOKU SIL', 'stoku sil', ' Stoku  Sil ', 'DELETE STOCK', 'delete stock']) expect(temizSozuMu(x), x).toBe(true);
    for (const x of ['', 'SİL', 'STOKU', 'STOKUSİL', 'DELETE', 'STOKU SİLME', 'evet', null, undefined]) expect(temizSozuMu(x), String(x)).toBe(false);
  });
});

describe('kazayla ulaşılamaz: hiçbir satır değişmez, yedek alınmaz', () => {
  it('söz, stokSil, PIN, parmak izi ve kişi', async () => {
    const parmak = (await onizle()).json.parmak;
    await ret(() => iste({ parmak, soz: undefined }), 422, 'soz_yanlis');
    await ret(() => iste({ parmak, soz: 'SİL' }), 422, 'soz_yanlis');
    await ret(() => iste({ parmak, stokSil: undefined }), 422, 'soz_yanlis');
    await ret(() => iste({ parmak, stokSil: false }), 422, 'soz_yanlis');
    await ret(() => iste({ parmak, newPin: undefined }), 422, 'new_pin_required');
    await ret(() => iste(), 409, 'sayilar_degisti');
    // Stoğu koruyan önizlemenin izi bu yolu açmaz
    const koruyan = await k.h.ok<DenemeStokOnizlemeDTO>('patron', 'GET', KORUYAN);
    await ret(() => iste({ parmak: koruyan.parmak }), 409, 'sayilar_degisti');
    await ret(() => k.h.call('mudur', 'POST', YOL, { pin: PINS.mudur, newPin: YENI_PIN, stokSil: true, soz: TEMIZ_SOZLERI.tr, parmak }), 403, 'patron_only');
    await ret(() => k.h.call('mudur', 'GET', YOL), 403, 'patron_only');
    expect((await iste({ parmak, pin: '0000' })).json.code).toBe('pin_invalid');
  });

  it('silme servisi doğrudan çağrılınca da sözü ve sayıları arar; sözsüz bitirme stoklu kasayı reddeder', async () => {
    const parmak = (await onizle()).json.parmak;
    const { temizBaslat } = await import('../server/services/deneme-temiz');
    const { finishDeneme } = await import('../server/services/deneme');
    const u = k.db.select().from(k.schema.users).all().find((x) => x.role === 'patron')!;
    const kisi = { id: u.id, name: u.name, role: 'patron' } as Parameters<typeof temizBaslat>[0];
    const once = k.goruntu();
    for (const g of [{ parmak }, { parmak, stokSil: true }, { parmak, soz: TEMIZ_SOZLERI.tr }]) expect(() => temizBaslat(kisi, { newPin: YENI_PIN, ...g }, 'yedek.db')).toThrow(expect.objectContaining({ code: 'soz_yanlis' }));
    expect(() => temizBaslat(kisi, { newPin: YENI_PIN, stokSil: true, soz: TEMIZ_SOZLERI.en, parmak: 'x' }, 'yedek.db')).toThrow(expect.objectContaining({ code: 'sayilar_degisti' }));
    expect(() => finishDeneme(kisi, { newPin: YENI_PIN }, 'yedek.db')).toThrow(expect.objectContaining({ code: 'sayfa_eski' }));
    expect(k.goruntu()).toEqual(once);
  });

  it('önizlemeden sonra belge ya da satış gelirse yeniden bakılır', async () => {
    const parmak = (await onizle()).json.parmak;
    await k.fis(2, 'mal_kabul', [[5, 3]]);
    await ret(() => iste({ parmak }), 409, 'sayilar_degisti');
    const yeni = (await onizle()).json;
    expect(yeni.stok.malKabul).toBe(2);
    k.ertesiGun();
    await k.gunAc();
    await ret(() => iste({ parmak: yeni.parmak }), 409, 'day_open');
    await ret(onizle, 409, 'day_open');
    await k.satis([[3, 1]]);
    await k.gunKapat();
    await ret(() => iste({ parmak: yeni.parmak }), 409, 'sayilar_degisti');
  });

  it.each(['denetim', 'fis', 'platform', 'rezervasyon'] as const)('silinecek %s sayısı önizlemede ve izin içinde', async (tur) => {
    const once = (await onizle()).json;
    expect(once).toMatchObject({ denetim: k.goruntu().audit_log!.length, fis: 0, platform: 0, rezervasyon: 0 });
    ekKayitEkle(k, tur);
    await ret(() => iste({ parmak: once.parmak }), 409, 'sayilar_degisti');
    const o = (await onizle()).json;
    expect(o).toEqual({ ...once, parmak: o.parmak, [tur]: once[tur] + 1 });
    expect((await iste({ parmak: o.parmak })).status).toBe(200);
  });

  it('gerçek gün ya da gerçek kullanımda uygulanmış belge varken sunulmaz ve reddedilir', async () => {
    const parmak = (await onizle()).json.parmak;
    k.db.update(k.schema.businessDays).set({ trainingDay: false }).run();
    expect('stokSilinebilir' in (await durum())).toBe(false);
    await ret(onizle, 409, 'stok_gercek');
    await ret(() => iste({ parmak }), 409, 'stok_gercek');
    k.db.update(k.schema.businessDays).set({ trainingDay: true }).run();
    expect((await durum()).stokSilinebilir).toBe(true);
    k.db.update(k.schema.stockDocsApplied).set({ egitim: false }).run();
    expect('stokSilinebilir' in (await durum())).toBe(false);
    await ret(() => iste({ parmak }), 409, 'stok_gercek');
  });

  it('stoğu olmayan kasada yol yok', async () => {
    k.db.delete(k.schema.stockDocsApplied).run();
    await k.profiliKur(STOKSUZ);
    await ret(onizle, 409, 'stok_yok');
    await ret(() => iste({ parmak: 'x' }), 409, 'stok_yok');
    expect('stokSilinebilir' in (await durum())).toBe(false);
    await k.profiliKur(STOKLU);
  });

  it('bitirme korur ya da reddeder, hiçbir zaman silmez: eski yollar reddeder, koruyan uç silme sözüyle çağrılsa da stoğu silmez', async () => {
    await ret(() => iste({}, '/admin/deneme/bitir'), 409, 'sayfa_eski');
    await ret(() => iste({ purgeReal: true }, '/admin/deneme/bitir'), 409, 'sayfa_eski');
    const o = await k.h.ok<DenemeStokOnizlemeDTO>('patron', 'GET', KORUYAN);
    const r = await iste({ parmak: o.parmak, gordum: true }, KORUYAN);
    expect([r.status, r.json.already]).toEqual([200, false]);
    expect([k.bakiye(3), k.bakiye(4)]).toEqual([18, 5]);
    expect(k.goruntu().stock_docs_applied).toHaveLength(2);
    expect(k.goruntu().customers).toHaveLength(1);
  });
});

describe('sonuç', () => {
  it('önizlemenin sayıları tablodaki gerçek sayılardır, stok kapalıyken de; stok kapalıyken tek yol budur', async () => {
    const o = (await onizle()).json;
    expect(o).toMatchObject({ stok: { sayim: 1, malKabul: 1, cikis: 0, transfer: 0, urun: 2, adet: 22, musteri: 1 }, silinen: { satis: 2, odeme: 2, iade: 0, gun: 1 }, rezervasyon: 0 });
    expect(o.hareket).toBe(k.goruntu().stock_moves!.length);
    await k.profiliKur(STOKSUZ);
    expect((await onizle()).json).toMatchObject({ stok: o.stok, silinen: o.silinen, hareket: o.hareket });
    expect(await durum()).toMatchObject({ stokKorunur: true, stokEngel: 'stok_kapali', stokSilinebilir: true });
    expect((await iste({ parmak: (await onizle()).json.parmak })).status).toBe(200);
    expect(k.goruntu().stock_docs_applied).toEqual([]);
    await k.profiliKur(STOKLU).catch(() => null);
  });

  it.each([3, 4])('panel seviye %i: yalnız kurulum kalır, stok sıfırdan başlar, denetim kaydı stoğun silindiğini söyler', async (v) => {
    k.panel.v = v;
    await k.soru();
    const urunler = k.goruntu().products;
    const r = await iste({ parmak: (await onizle()).json.parmak, soz: 'delete stock' });
    expect([r.status, r.json.already]).toEqual([200, false]);
    const g = k.goruntu();
    for (const ad of ['orders', 'order_items', 'payments', 'business_days', 'customers', 'stock_moves', 'stock_balances', 'stock_location_balances', 'stock_docs_applied']) expect(g[ad], ad).toEqual([]);
    expect(g.products).toEqual(urunler);
    expect(k.ayar.getSettings()).toMatchObject({ demoMode: false, liveSince: expect.any(Number) });
    expect(k.yedekler().some((x) => x.includes('deneme-oncesi')) || !('function' in k.c.sqlite)).toBe(true);
    const kayit = k.db.select().from(k.schema.auditLog).all().find((x) => x.action === 'deneme.bitir')!;
    expect(kayit.message).toContain('denemeyi temiz başlangıçla bitirdi, gerçek kullanım başladı: 2 deneme satışı, 2 ödeme, 0 iade, 1 gün silindi; stok da silindi: 1 sayım, 1 mal kabul, 0 stok çıkışı, 0 depo transferi, 2 üründe 22 adet; yedek ');
    expect(uyariCevirisi('en', kayit.message)).toMatch(/clean start.*stock deleted too: stock counts 1, goods receipts 1.*products 2, pieces 22/);
    // Panele devir mesajı gitmez, deneme özeti silinir
    await k.soru();
    await k.gonder();
    expect(k.giden('gecis')).toEqual([]);
    expect(k.giden('ozet').at(-1)).toMatchObject({ egitim: false, neden: 'deneme_bitti', bakiyeler: [] });
    // İkinci basış hiçbir şey yapmaz
    await k.h.login('patron', YENI_PIN);
    const once = k.goruntu();
    expect((await iste({ pin: YENI_PIN, newPin: undefined, parmak: 'x' })).json.already).toBe(true);
    expect(k.goruntu().orders).toEqual(once.orders);
    expect((await onizle()).json.code).toBe('already_live');
  });

  it('retlerin her birinin iki dilde kendi metni var', () => {
    const kodlar = ['sayfa_eski', 'soz_yanlis', 'stok_gercek', 'stok_yok', 'stok_kapali', 'panel_eski', 'sayim_ayrintisi', 'sayilar_degisti', 'liste_gorulmedi', 'silme_geri_alindi'] as const;
    for (const dil of ['tr', 'en'] as const) {
      const metinler = kodlar.map((x) => cevir(dil, `hata.${x}`));
      expect(new Set(metinler).size).toBe(kodlar.length);
    }
    // Ne yapılacağı ve ne bekleneceği
    for (const x of ['panel_eski', 'sayim_ayrintisi'] as const) {
      expect(cevir('tr', `hata.${x}`)).toContain(`Yönetim › Stok › ${cevir('tr', 'stok.belgeler.al')}'a bas`);
      expect(cevir('en', `hata.${x}`)).toContain(`Admin › Stock › ${cevir('en', 'stok.belgeler.al')}`);
    }
    expect(cevir('tr', 'hata.sayim_ayrintisi')).toContain(cevir('tr', 'stok.belgeler.alindi'));
    expect(cevir('en', 'hata.sayim_ayrintisi')).toContain(cevir('en', 'stok.belgeler.alindi'));
  });
});
