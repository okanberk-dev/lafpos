import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import type { KiyasSatiri, KiyasYaniti } from '@shared/rapor-kiyas';
import { ROLE_DEFAULTS } from '@shared/permissions';
import { CSV_TYPES, csvRows, toCsv } from '@shared/report-csv';
import type { OrderDTO } from '@shared/types';
import { type Harness, PINS, startApp } from './harness';

/**
 * Raporlar › Karşılaştır'ın sunucusu (server/services/rapor-kiyas.ts) ve ciro dışı listesinin onaylayanı. Saat sahte:
 * 3 Kasım 2026 salı kapanmış iş günü (14:00'ten önce ve sonra satışıyla), 10 Kasım salı açık gün, "şimdi" 14:00.
 */
let h: Harness;
const A = '2026-11-03';
const B = '2026-11-10';
const at = (gun: string, saat: string) => vi.setSystemTime(new Date(`${gun}T${saat}+03:00`));
const product = (name: string) => h.boot.products.find((p) => p.name === name)!;
const yeni = () => h.ok<OrderDTO>('kasa', 'POST', '/orders', { type: 'tezgah', reuse: null });
const ekle = (o: OrderDTO, items: { name: string; qty?: number; size?: 'M' | 'L' }[]) =>
  h.ok<OrderDTO>('kasa', 'POST', `/orders/${o.id}/items`, { items: items.map((i) => ({ productId: product(i.name).id, qty: i.qty ?? 1, ...(i.size ? { size: i.size } : {}) })) });
const ode = (o: OrderDTO, ad = 'Nakit') => h.ok('kasa', 'POST', `/orders/${o.id}/payments`, { methodId: h.boot.paymentMethods.find((m) => m.name === ad)!.id, amount: o.total });
const sat = async (items: { name: string; qty?: number; size?: 'M' | 'L' }[], ad?: string) => ode(await ekle(await yeni(), items), ad);
const personel = (rol: string) => ({ kind: 'user' as const, id: h.boot.users.find((u) => u.role === rol)!.id });
const kiyasla = (rapor: string, kiyas = 'hafta', r = { from: B, to: B }, who = 'patron') => h.ok<KiyasYaniti>(who, 'GET', `/reports/kiyas?rapor=${rapor}&kiyas=${kiyas}&from=${r.from}&to=${r.to}`);
const satir = (y: KiyasYaniti, bolum: string, bul: (s: KiyasSatiri) => boolean) => y.bolumler[bolum]!.satirlar.find(bul);
const girisler = async () => {
  for (const [who, pin] of Object.entries(PINS)) await h.login(who, pin);
};
const kahve = () => product('Türk Kahvesi').price;

beforeAll(async () => {
  vi.useFakeTimers({ toFake: ['Date'] });
  at(A, '08:00:00');
  h = await startApp();
  await h.ok('kasa', 'POST', '/cash/day/open', { openingCash: 0 });
  at(A, '10:00:00');
  await sat([{ name: 'Türk Kahvesi', qty: 2 }]);
  // Kesimden önce açılıp sonra kapanan adisyon: 14:00'te henüz satış değildi
  const gec = await ekle(await yeni(), [{ name: 'Türk Kahvesi', qty: 5 }]);
  // Kesimden önceki iptal
  let ip = await ekle(await yeni(), [{ name: 'Türk Kahvesi', qty: 3 }]);
  ip = await h.ok<OrderDTO>('kasa', 'POST', `/orders/${ip.id}/items/${ip.items[0]!.id}/void`, { qty: 1, reason: 'Yanlış giriş', approverPin: PINS.mudur });
  await ode(ip);
  at(A, '18:00:00');
  await girisler();
  await ode(gec, 'Kredi kartı');
  const indirimli = await ekle(await yeni(), [{ name: 'Espresso', size: 'M' }]);
  await ode(await h.ok<OrderDTO>('mudur', 'POST', `/orders/${indirimli.id}/items/${indirimli.items[0]!.id}/discount`, { type: 'amount', value: 100, reason: 'Müdavim' }));
  at(A, '22:00:00');
  await girisler();
  await h.ok('patron', 'POST', '/cash/day/close', { countedCash: 0 });
  at(B, '08:00:00');
  await girisler();
  await h.ok('kasa', 'POST', '/cash/day/open', { openingCash: 0 });
  at(B, '11:00:00');
  await sat([{ name: 'Türk Kahvesi', qty: 6 }]);
  await sat([{ name: 'Latte', size: 'M' }]);
  at(B, '14:00:00');
}, 120_000);
afterAll(() => {
  vi.useRealTimers();
  h?.cleanup();
});

describe('yarım gün aynı saatle', () => {
  it('Ciro: kıyas günü 14:00’e kadar kapanan satışlarla; yüzde sunucudan', async () => {
    const y = await kiyasla('ciro');
    expect(y).toMatchObject({ durum: 'var', kiyas: { from: A, to: A }, kesim: Date.parse(`${A}T14:00:00+03:00`) });
    const ciro = satir(y, 'ozet', (s) => s.key === 'ciro')!;
    const bugun = await h.ok<{ netSales: number; previous: { netSales: number; change: number } }>('patron', 'GET', `/reports/summary?from=${B}&to=${B}`);
    expect(ciro.donem).toBe(bugun.netSales);
    expect(ciro.kiyas).toBe(4 * kahve());
    // Seçimsiz ekranın kıyasıyla aynı kural, aynı yuvarlama
    expect([ciro.kiyas, ciro.yuzde]).toEqual([bugun.previous.netSales, bugun.previous.change]);
    expect(satir(y, 'ozet', (s) => s.key === 'adisyon')).toMatchObject({ donem: 2, kiyas: 2, yuzde: 0, birim: 'sayi' });
    expect(satir(y, 'dokum', (s) => s.key === 'iptal')).toMatchObject({ donem: 0, kiyas: kahve(), yuzde: -100 });
    // Kesimden sonraki kartlı ödeme kıyasta yok
    expect(y.bolumler.odeme!.satirlar.map((s) => s.key)).toEqual(['Nakit']);
  });

  it('Ürünler: sıfırdan gelen üründe yüzde yok; kesimden sonra satılan ürün yok, geç kapanan adisyon sayılmaz', async () => {
    const y = await kiyasla('urunler');
    expect(satir(y, 'urun', (s) => s.ad === 'Türk Kahvesi')).toMatchObject({ donem: 6 * kahve(), kiyas: 4 * kahve(), yuzde: 50, donemAdet: 6, kiyasAdet: 4 });
    expect(satir(y, 'urun', (s) => s.ad === 'Latte')).toMatchObject({ kiyas: 0, kiyasAdet: 0, yuzde: null });
    expect(satir(y, 'urun', (s) => s.ad === 'Espresso')).toBeUndefined();
    const toplam = y.bolumler.urun!.toplam!;
    expect(toplam.donem).toBe(y.bolumler.urun!.satirlar.reduce((a, s) => a + (s.donem ?? 0), 0));
    expect(toplam.kiyas).toBe(4 * kahve());
  });

  it('saat ilerleyince kesim de ilerler: yalnız kıyasta satılan ürün %100 düşüşle görünür', async () => {
    at(B, '20:00:00');
    try {
      const y = await kiyasla('urunler');
      expect(satir(y, 'urun', (s) => s.ad === 'Espresso')).toMatchObject({ donem: 0, donemAdet: 0, kiyasAdet: 1, yuzde: -100 });
      expect(satir(y, 'urun', (s) => s.ad === 'Türk Kahvesi')).toMatchObject({ kiyasAdet: 9 });
      const tam = await h.ok<{ netSales: number }>('patron', 'GET', `/reports/summary?from=${A}&to=${A}`);
      expect(satir(await kiyasla('ciro'), 'ozet', (s) => s.key === 'ciro')!.kiyas).toBe(tam.netSales);
    } finally {
      at(B, '14:00:00');
    }
  });

  it('Saatlik, Adisyonlar, Personel, iptal listesi ve ödeme iptalleri aynı kesimle', async () => {
    const saat = await kiyasla('saatlik');
    expect(satir(saat, 'saat', (s) => s.ad === '10:00')).toMatchObject({ donem: 0, kiyas: 4 * kahve(), kiyasAdet: 2, yuzde: -100 });
    expect(satir(saat, 'saat', (s) => s.ad === '11:00')).toMatchObject({ kiyas: 0, yuzde: null });
    expect(satir(saat, 'saat', (s) => s.ad === '18:00')).toBeUndefined();
    expect(satir(await kiyasla('adisyon'), 'ozet', (s) => s.key === 'liste')).toMatchObject({ donem: 2, kiyas: 2 });
    expect((await kiyasla('personel')).bolumler.kisi!.toplam).toMatchObject({ kiyas: 4 * kahve() });
    expect(satir(await kiyasla('iptal'), 'ozet', (s) => s.key === 'tutar')).toMatchObject({ donem: 0, kiyas: kahve(), yuzde: -100 });
    expect(satir(await kiyasla('iade'), 'ozet', (s) => s.key === 'tutar')).toMatchObject({ donem: 0, kiyas: 0, yuzde: null });
  });
});

describe('saati tutulmayan kayıtlar', () => {
  it('ikram, ödenmez, zayi ve indirim kıyas gününün tamamıyla kıyaslanır, yanıt bunu söyler; saati olan iptal kesimle', async () => {
    for (const rapor of ['ikram', 'indirim']) expect(await kiyasla(rapor), rapor).toMatchObject({ kesim: null, tumGun: true, durum: 'var' });
    // 18:00'deki satışla indirim yazılan kalem de kıyas gününün kaydıdır
    expect(satir(await kiyasla('indirim'), 'ozet', (s) => s.key === 'kayit')).toMatchObject({ kiyas: 1 });
    for (const rapor of ['iptal', 'iade', 'ciro']) {
      const y = await kiyasla(rapor);
      expect(y.kesim, rapor).not.toBeNull();
      expect('tumGun' in y, rapor).toBe(false);
    }
    // Biten günde kesim zaten yok: söylenecek bir şey de yok
    expect('tumGun' in (await kiyasla('ikram', 'hafta', { from: A, to: A }))).toBe(false);
  });
});

describe('kıyas döneminde veri yok', () => {
  it.each(['ciro', 'urunler', 'saatlik', 'hazirlama', 'adisyon', 'platformlar', 'iptal', 'ikram', 'indirim', 'iade', 'happy', 'personel'])('%s: "veri yok", hiçbir satırda kıyas rakamı ve yüzde yok', async (rapor) => {
    // 9 Kasım ve 10 Kasım 2025: iş günü açılmadı
    for (const mod of ['onceki', 'yil']) {
      const y = await kiyasla(rapor, mod);
      expect(y.durum).toBe('yok');
      for (const b of Object.values(y.bolumler)) for (const s of [...b.satirlar, ...(b.toplam ? [b.toplam] : [])]) expect([s.kiyas, s.yuzde]).toEqual([null, null]);
    }
    expect(JSON.stringify(await kiyasla(rapor, 'yil'))).not.toMatch(/Infinity|NaN/);
  });

  it('AsilPOS öncesi gün: ciro kıyaslanır, ürün ayrıntısı yoktur; saati bilinmeyen gün yarım günle kıyaslanmaz', async () => {
    const { setSyncState } = await import('../server/lib/settings');
    setSyncState('merkez.gecmis', { at: 1, kaynak: 'ModPOS', gunler: [{ date: '2025-11-03', ciro: 100_000, adisyon: 10, closes: [], pay: [['Nakit', 'cash', 100_000, 10]] }, { date: '2025-11-10', ciro: 50_000, adisyon: 5, closes: [], pay: [['Nakit', 'cash', 50_000, 5]] }] });
    try {
      const biten = await kiyasla('ciro', 'yil', { from: A, to: A });
      expect(biten.durum).toBe('var');
      expect(satir(biten, 'ozet', (s) => s.key === 'ciro')).toMatchObject({ kiyas: 100_000 });
      // Gün toplamında ürün adedi yok: sıfır değil "bilinmiyor"
      expect(satir(biten, 'ozet', (s) => s.key === 'urun')).toMatchObject({ kiyas: null, yuzde: null });
      expect((await kiyasla('urunler', 'yil', { from: A, to: A })).durum).toBe('yok');
      expect((await kiyasla('ciro', 'yil')).durum).toBe('yok');
      // Birkaç günde saati bilinmeyen gün kıyasa girmez, adı söylenir; fark yazılmaz
      const uzun = await kiyasla('ciro', 'yil', { from: A, to: B });
      expect(uzun).toMatchObject({ durum: 'var', saatsizGun: '2025-11-10' });
      expect(satir(uzun, 'ozet', (s) => s.key === 'ciro')).toMatchObject({ kiyas: 100_000, yuzde: null });
    } finally {
      setSyncState('merkez.gecmis', { at: 1, gunler: [] });
    }
  });
});

describe('yetki', () => {
  it('raporu göremeyen kıyası da göremez; Personel ve kâr maliyet yetkisi ister', async () => {
    const yol = (rapor: string) => `/reports/kiyas?rapor=${rapor}&kiyas=hafta&from=${B}&to=${B}`;
    expect((await h.call('garson', 'GET', yol('ciro'))).status).toBe(403);
    const { setSyncState, updateSettings } = await import('../server/lib/settings');
    const { db, schema } = await import('../server/db/client');
    const p = db.select().from(schema.products).where(eq(schema.products.name, 'Türk Kahvesi')).get()!;
    setSyncState('lafmaliyet.costs', { at: Date.now(), map: { [`${p.siteMenuId}:M`]: 1000 } });
    updateSettings({ rolePermissions: { kasiyer: [...ROLE_DEFAULTS.kasiyer, 'rapor.gor'] } });
    try {
      await girisler();
      const kasa = await h.call<KiyasYaniti>('kasa', 'GET', yol('urunler'));
      expect(kasa.status).toBe(200);
      expect(JSON.stringify(kasa.json)).not.toMatch(/"kar|margin|cost/);
      expect((await h.call('kasa', 'GET', yol('personel'))).status).toBe(403);
      expect(JSON.stringify((await h.call('kasa', 'GET', yol('platformlar'))).json)).not.toMatch(/commission|komisyon/i);
      const kar = satir(await kiyasla('urunler'), 'urun', (s) => s.ad === 'Türk Kahvesi')!.kar!;
      expect(kar.donem! - 6 * 1000).not.toBe(0);
      expect(kar.yuzde).toBe(50);
    } finally {
      updateSettings({ rolePermissions: {} });
      setSyncState('lafmaliyet.costs', { at: 0, map: {} });
      await girisler();
    }
  });

  it('tanınmayan rapor ya da kıyas 422', async () => {
    expect((await h.call('patron', 'GET', `/reports/kiyas?rapor=ciro&kiyas=asir&from=${B}&to=${B}`)).status).toBe(422);
    expect((await h.call('patron', 'GET', `/reports/kiyas?rapor=aktarim&kiyas=hafta&from=${B}&to=${B}`)).status).toBe(422);
  });
});

describe('kasa beklemez', () => {
  it('en çok 92 gün: uzun dönem 422, CSV de; karşılaştırmasız rapor uzun dönemde eskisi gibi', async () => {
    const yol = (from: string) => `from=${from}&to=${B}`;
    // 11 Ağustos – 10 Kasım 92 gün, 10 Ağustos'tan 93
    expect((await h.call('patron', 'GET', `/reports/kiyas?rapor=ciro&kiyas=yil&${yol('2026-08-11')}`)).status).toBe(200);
    const uzun = await h.call<{ error: string; code: string }>('patron', 'GET', `/reports/kiyas?rapor=ciro&kiyas=yil&${yol('2026-08-10')}`);
    expect([uzun.status, uzun.json.code]).toEqual([422, 'compare_too_long']);
    expect(uzun.json.error).toBe('Karşılaştırma en çok 92 günlük dönemde yapılır; daha kısa bir aralık seçin');
    expect((await h.call('patron', 'GET', `/reports/export.csv?type=urunler&kiyas=yil&${yol('2026-08-10')}`)).status).toBe(422);
    for (const u of ['/reports/export.csv?type=urunler', '/reports/summary?', '/reports/export.csv?type=ikram&kiyas=yil']) expect((await h.call('patron', 'GET', `${u}&${yol('2026-08-10')}`)).status, u).toBe(200);
  });

  it('iki dönem ayrı turlarda okunur: arada gelen istek yanıtlanır', async () => {
    const { raporOkumalari } = await import('../server/services/reports');
    const { kiyasRaporu } = await import('../server/services/rapor-kiyas');
    const donem = (d: string) => raporOkumalari.filter((k) => k.startsWith(`${d}|`)).length;
    raporOkumalari.length = 0;
    let arada: unknown = null;
    // Kıyastan önce kurulan zamanlayıcı: kıyas iki dönemi tek parça okusaydı ikisi de okunmuş olurdu
    setTimeout(() => void h.call('kasa', 'GET', '/bootstrap').then((r) => (arada = [r.status, donem(B) > 0, donem(A)])), 0);
    const y = await kiyasRaporu('urunler', { from: B, to: B }, 'hafta', true);
    expect(arada).toEqual([200, true, 0]);
    expect(donem(A)).toBe(1);
    expect(y.durum).toBe('var');
  });
});

describe('CSV', () => {
  const al = async (type: string, ek = '') => (await h.call<string>('patron', 'GET', `/reports/export.csv?type=${type}&from=${B}&to=${B}${ek}`)).json;
  /** Yanıtın metni okunurken dosyanın başındaki BOM düşer */
  const bomsuz = (csv: string) => csv.replace(/^\uFEFF/, '');

  it('kıyassız dosya eskisinin aynısı', async () => {
    const m = await import('../server/services/reports');
    const r = { from: B, to: B };
    const rapor = { urunler: () => m.productReport(r, true), adisyonlar: () => m.checksReport(r, null), saatlik: () => m.hourlyReport(r), platformlar: () => m.platformReport(r, true) } as Record<string, () => unknown>;
    for (const type of CSV_TYPES) expect(await al(type), type).toBe(bomsuz(toCsv(csvRows(type, (rapor[type] ?? (() => m.itemListReport(r, type as 'iptal')))(), true))));
    expect((await al('urunler')).split('\r\n')[0]).toBe('Ürün;Boy;Kategori;Adet;Ciro;Pay %;İkram adet;İptal adet');
  });

  it('kıyaslı dosya: eski sütunların hepsi yerinde ve aynı, kıyas ve fark sağa eklenir', async () => {
    for (const type of ['urunler', 'saatlik', 'platformlar']) {
      const [eski, yeniDosya] = [await al(type), await al(type, '&kiyas=hafta')].map((x) => x.split('\r\n').filter(Boolean));
      for (const e of eski!) expect(yeniDosya!.some((y) => y.startsWith(`${e};`)), `${type}: ${e}`).toBe(true);
      const sutun = eski![0]!.split(';').length + 3;
      for (const y of yeniDosya!) expect(y.split(';'), y).toHaveLength(sutun);
    }
    const [baslik, ...satirlar] = (await al('urunler', '&kiyas=hafta')).split('\r\n');
    expect(baslik).toBe('Ürün;Boy;Kategori;Adet;Ciro;Pay %;İkram adet;İptal adet;Adet (2026-11-03 14:00 itibarıyla);Ciro (2026-11-03 14:00 itibarıyla);Ciro farkı %');
    expect(satirlar.find((s) => s.startsWith('Türk Kahvesi;'))).toMatch(/;6;[\d,]+;80;0;0;4;[\d,]+;50$/);
    // Sıfırdan gelende fark boş; kıyas dönemi yoksa sıfır değil "Veri yok"
    expect(satirlar.find((s) => s.startsWith('Latte;'))).toMatch(/;0;0,00;$/);
    expect((await al('urunler', '&kiyas=yil')).split('\r\n')[1]).toMatch(/;Veri yok;Veri yok;$/);
    const saatler = (await al('saatlik', '&kiyas=hafta')).split('\r\n');
    expect(saatler.find((s) => s.startsWith('10:00;'))).toMatch(/^10:00;0;0,00;2;[\d,]+;-100$/);
    expect((await al('urunler', '&kiyas=hafta&dil=en')).split('\r\n')[0]).toBe('Product;Size;Category;Qty;Sales;Share %;Free qty;Cancelled qty;Qty (2026-11-03 up to 14:00);Sales (2026-11-03 up to 14:00);Sales change %');
  });

  it('yalnız kıyas döneminde satılan ürün de yazılır: dönemin sütunları sıfır', async () => {
    at(B, '20:00:00');
    try {
      expect((await al('urunler', '&kiyas=hafta')).split('\r\n').find((s) => s.startsWith('Espresso;'))).toMatch(/^Espresso;M;[^;]+;0;0,00;0;0;0;1;[\d,]+;-100$/);
    } finally {
      at(B, '14:00:00');
    }
  });

  it('kayıt listesinin kıyas sütunu yoktur: aynı dosya', async () => {
    expect(await al('ikram', '&kiyas=hafta')).toBe(await al('ikram'));
  });
});

describe('ciro dışı listesinde onaylayan', () => {
  type Row = { orderNo: number; compKind: string; by: string | null; approvedBy: string | null; onay?: string; qty: number };
  const liste = async () => (await h.ok<{ rows: Row[] }>('patron', 'GET', `/reports/items?kind=ikram&from=${B}&to=${B}`)).rows;
  const ad = (rol: string) => h.boot.users.find((u) => u.role === rol)!.name;
  const no: Record<string, number> = {};

  beforeAll(async () => {
    const kalem = async (key: string, who: string, govde: Record<string, unknown>, qty = 1) => {
      const o = await ekle(await yeni(), [{ name: 'Türk Kahvesi', qty }]);
      no[key] = o.no;
      return h.ok<OrderDTO>(who, 'POST', `/orders/${o.id}/items/${o.items[0]!.id}/comp`, govde);
    };
    await kalem('ikram', 'garson', { kind: 'ikram', reason: 'Müdavim', approverPin: PINS.mudur });
    await kalem('odenmez', 'garson', { kind: 'odenmez', person: personel('garson'), reason: 'Personel yemeği', approverPin: PINS.patron });
    await kalem('zayi', 'garson', { kind: 'zayi', reason: 'Döküldü', approverPin: PINS.mudur });
    // Satırın bir kısmı: ikram edilen parça yeni satırdır
    await kalem('kismi', 'garson', { kind: 'ikram', qty: 1, reason: 'Müdavim', approverPin: PINS.patron }, 3);
    await kalem('kendi', 'patron', { kind: 'ikram', reason: 'Tadım' });
    const tam = await ekle(await yeni(), [{ name: 'Türk Kahvesi', qty: 2 }]);
    no.adisyon = tam.no;
    await h.ok('garson', 'POST', `/orders/${tam.id}/comp`, { kind: 'zayi', reason: 'Döküldü', approverPin: PINS.mudur });
  });
  const bul = async (key: string) => (await liste()).find((r) => r.orderNo === no[key])!;

  it('ikram, ödenmez, zayi, satırın bir kısmı ve adisyonun tamamı', async () => {
    expect(await bul('ikram')).toMatchObject({ compKind: 'ikram', by: ad('garson'), approvedBy: ad('mudur'), onay: 'onaylayan' });
    expect(await bul('odenmez')).toMatchObject({ compKind: 'odenmez', approvedBy: ad('patron'), onay: 'onaylayan' });
    expect(await bul('zayi')).toMatchObject({ compKind: 'zayi', approvedBy: ad('mudur'), onay: 'onaylayan' });
    expect(await bul('kismi')).toMatchObject({ qty: 1, approvedBy: ad('patron'), onay: 'onaylayan' });
    expect(await bul('adisyon')).toMatchObject({ compKind: 'zayi', approvedBy: ad('mudur'), onay: 'onaylayan' });
    // Yetkisi olan kendisi yazdı: onay hiç istenmedi, başkasının adı uydurulmaz
    expect(await bul('kendi')).toMatchObject({ approvedBy: null, onay: 'kendi' });
  });

  it('eski kayıt: satırın kimliği yazılmamış denetim kaydı da okunur; birbirini tutmayan ya da olmayan kayıtta "kayıtlı değil"', async () => {
    const { db, schema } = await import('../server/db/client');
    const kayitlar = db.select().from(schema.auditLog).all().filter((a) => /^(item|order)\.(comp|odenmez|zayi)$/.test(a.action));
    const eskit = (data: Record<string, unknown> | null) => {
      const { itemId: _a, itemIds: _b, ...eski } = data ?? {};
      return eski;
    };
    for (const a of kayitlar) db.update(schema.auditLog).set({ data: eskit(a.data) }).where(eq(schema.auditLog.id, a.id)).run();
    expect(await bul('ikram')).toMatchObject({ approvedBy: ad('mudur'), onay: 'onaylayan' });
    expect(await bul('kismi')).toMatchObject({ approvedBy: ad('patron'), onay: 'onaylayan' });
    expect(await bul('adisyon')).toMatchObject({ approvedBy: ad('mudur'), onay: 'onaylayan' });
    // Aynı satırdan aynı kişinin ikinci parçası başka onaylayanla: hangisi hangisinin, eski kayıttan bilinmez
    const o = (await h.ok<{ rows: { id: string; no: number }[] }>('patron', 'GET', `/reports/checks?from=${B}&to=${B}`)).rows;
    expect(o.length).toBeGreaterThan(0);
    const kismi = kayitlar.find((a) => a.message.includes(`#${no.kismi} `))!;
    db.insert(schema.auditLog).values({ ...kismi, id: undefined, approverId: h.boot.users.find((u) => u.role === 'mudur')!.id, data: eskit(kismi.data) }).run();
    expect(await bul('kismi')).toMatchObject({ approvedBy: null, onay: 'yok' });
    for (const a of kayitlar.filter((x) => x.message.includes(`#${no.zayi} `))) db.delete(schema.auditLog).where(eq(schema.auditLog.id, a.id)).run();
    expect(await bul('zayi')).toMatchObject({ approvedBy: null, onay: 'yok' });
  });

  it('eski adisyon kaydı yalnız kalem sayısı tutuyorsa: başka adisyona geçen ikramlı parça oradaki onaylayanı almaz', async () => {
    const { db, schema } = await import('../server/db/client');
    const { ulid } = await import('../server/lib/ids');
    const tamKayit = (orderId: string) => db.select().from(schema.auditLog).all().find((a) => a.orderId === orderId && a.action === 'order.zayi')!;
    const kapat = async (adet: number) => {
      const o = await ekle(await yeni(), [{ name: 'Türk Kahvesi', qty: adet }, { name: 'Latte', size: 'M' }]);
      await h.ok('garson', 'POST', `/orders/${o.id}/comp`, { kind: 'zayi', reason: 'Döküldü', approverPin: PINS.mudur });
      const { itemIds: _a, ...eski } = tamKayit(o.id).data as Record<string, unknown>;
      db.update(schema.auditLog).set({ data: eski }).where(eq(schema.auditLog.id, tamKayit(o.id).id)).run();
      return o;
    };
    const satirlar = async (n: number) => (await liste()).filter((r) => r.orderNo === n).map((r) => [r.approvedBy, r.onay]);
    const o = await kapat(1);
    expect(await satirlar(o.no)).toEqual([[ad('mudur'), 'onaylayan'], [ad('mudur'), 'onaylayan']]);
    // Aynı kişinin başka adisyonda, başka onayla zayi yazdığı satırın parçası buraya taşınmış: hangisi olduğu bilinmez
    const asil = db.select().from(schema.orderItems).where(eq(schema.orderItems.orderId, o.id)).all()[0]!;
    db.insert(schema.orderItems).values({ ...asil, id: ulid() }).run();
    const sonra = await satirlar(o.no);
    expect(sonra).toHaveLength(3);
    expect(sonra.every(([kim, onay]) => kim === null && onay === 'yok')).toBe(true);
  });

  it('CSV ve buluta giden özet değişmez: onaylayan yalnız kasanın ekranında', async () => {
    const m = await import('../server/services/reports');
    const rows = m.itemListReport({ from: B, to: B }, 'ikram').rows;
    expect(rows.length).toBeGreaterThan(0);
    expect(rows.every((r) => r.approvedBy === null && !('onay' in r))).toBe(true);
  });
});
