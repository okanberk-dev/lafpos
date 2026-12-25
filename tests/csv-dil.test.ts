import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { type DilAnahtari, en, tr } from '@shared/dil';
import { CSV_TYPES, csvBicimi, csvDili, csvRows, type CsvType, TR_CSV, toCsv } from '@shared/report-csv';
import { type Harness, startApp } from './harness';

/**
 * İndirilen listelerin sütun başlıkları, sabit değerleri ve dosya adı ekranın dilinde (docs/10-DIL.md §6): istekte `dil`.
 * Sayılar, tutarlar, ayraç, kodlama, satır ve sütun sırası, kişinin yazdığı metin iki dilde aynı. `dil` göndermeyen istek ve
 * Türkçe ekran önceki dosyayı bayt bayt alır; panele giden satış listesi dilden bağımsız Türkçe
 */
const TURKCE = /[çğıöşüÇĞİÖŞÜ]/;
const BOM = '\uFEFF';
/** Bu dilimden önceki dosyaların başlık satırları (komisyonlu platformlar dahil), harfi harfine */
const ESKI: Record<CsvType, string> = {
  urunler: 'Ürün;Boy;Kategori;Adet;Ciro;Pay %;İkram adet;İptal adet',
  adisyonlar: 'No;Durum;Tür;Yer;Açılış;Kapanış;Garson;Adet;Tutar;Ödeme',
  iptal: 'Zaman;Adisyon;Yer;Ürün;Adet;Tutar;Neden;Yapan;Onaylayan',
  ikram: 'Zaman;Adisyon;Yer;Ürün;Adet;Tutar;Tür;Kişi;Neden;Yapan;Onaylayan',
  indirim: 'Zaman;Adisyon;Yer;Ürün;Adet;Tutar;Neden;Yapan;Onaylayan',
  saatlik: 'Saat;Adisyon;Ciro',
  platformlar: 'Platform;Sipariş;Ciro;Ort. sepet;Ciro payı %;Restoran indirimi;Platform kampanyası;Platformda tahsil;Kasada tahsil;Açık sipariş;Açık tutar;Reddedilen;Süresi dolan;İptal;Kasaya alınmadı;Kaçan tutar;Komisyon oranı % (bugünkü);Tahmini komisyon',
};
const KALEM = [
  { id: 'k1', at: 1_765_000_000_000, orderNo: 7, place: 'Masa 3', name: 'Latte', qty: 2, value: 24050, compKind: 'odenmez', person: { kind: 'user', name: 'Ada' }, reason: 'Personel yemeği', by: 'Ada', approvedBy: null },
  { id: 'k2', at: 1_765_000_000_000, orderNo: 8, place: 'Tezgâh', name: 'Havlu; mavi', qty: 1, value: 1000, compKind: null, person: { kind: 'customer', name: 'Bilinmiyor' }, reason: 'İade: Yanlış giriş', by: null, approvedBy: 'Ada' },
  { id: 's1-adisyon', at: 1_765_000_000_000, orderNo: 9, place: 'Gel-al', name: 'Adisyon indirimi', qty: 1, value: 500, compKind: 'zayi', person: { kind: 'user', name: 'Personel' }, reason: 'Vitrin ürünü, çizik', by: 'Ada', approvedBy: null },
];
const ORNEK: Record<CsvType, unknown> = {
  urunler: { products: [{ name: '=Latte; büyük', size: 'Orta', category: 'Kahve', qty: 3, revenue: 123456, share: 12.5, complimentary: 1, voided: 0 }, { name: 'Banyo Havlusu', size: 'TEK', category: 'Havlu', qty: 2, revenue: 100000, share: 8, complimentary: 0, voided: 0 }] },
  adisyonlar: {
    rows: [
      { no: 1, status: 'kapali', type: 'masa', place: 'Masa 3', openedAt: 1_765_000_000_000, closedAt: null, waiter: 'Ada', qty: 2, total: 24050, methods: ['Nakit', 'Kart'] },
      { no: 2, status: 'iptal', type: 'tezgah', place: null, openedAt: 1_765_000_000_000, closedAt: 1_765_000_000_000, waiter: null, qty: 1, total: 0, methods: [] },
    ],
  },
  iptal: { rows: KALEM },
  ikram: { rows: KALEM },
  indirim: { rows: KALEM },
  saatlik: { hours: [{ hour: 9, orders: 4, revenue: 50000 }, { hour: 5, nextDay: true, orders: 1, revenue: 100 }] },
  platformlar: { platforms: [{ label: 'Getir', orders: 2, revenue: 40000, avgBasket: 20000, share: 5, discounts: 0, platformDiscount: 0, collectedByPlatform: 40000, collectedAtCounter: 0, open: { orders: 0, amount: 0 }, missed: { rejected: 1, expired: 0, cancelled: 0, unrecorded: 0, amount: 100 }, commissionPct: 12, commission: 4800 }] },
};
const T = '06.12.2025 08:46';
/** Türkçe satırlar (önceki dosyanın aynısı) ve İngilizceleri; yalnız sabit değerler farklı */
const SATIRLAR: Record<CsvType, { tr: string[]; en: string[] }> = {
  // Tek boyun kodu (`TEK`) İngilizce dosyada ekrandaki gibi boş
  urunler: {
    tr: [`"'=Latte; büyük";Orta;Kahve;3;1.234,56;12,5;1;0`, 'Banyo Havlusu;TEK;Havlu;2;1.000,00;8;0;0'],
    en: [`"'=Latte; büyük";Orta;Kahve;3;1.234,56;12,5;1;0`, 'Banyo Havlusu;;Havlu;2;1.000,00;8;0;0'],
  },
  adisyonlar: {
    tr: [`1;kapali;masa;Masa 3;${T};;Ada;2;240,50;Nakit, Kart`, `2;iptal;tezgah;;${T};${T};;1;0,00;`],
    en: [`1;closed;Table;Masa 3;${T};;Ada;2;240,50;Cash, Kart`, `2;cancelled;Counter;;${T};${T};;1;0,00;`],
  },
  iptal: {
    tr: [`${T};7;Masa 3;Latte;2;240,50;Personel yemeği;Ada;`, `${T};8;Tezgâh;"Havlu; mavi";1;10,00;İade: Yanlış giriş;;Ada`, `${T};9;Gel-al;Adisyon indirimi;1;5,00;Vitrin ürünü, çizik;Ada;`],
    en: [`${T};7;Masa 3;Latte;2;240,50;Staff meal;Ada;`, `${T};8;Counter;"Havlu; mavi";1;10,00;Return: Entered by mistake;;Ada`, `${T};9;Pickup;Sale discount;1;5,00;Vitrin ürünü, çizik;Ada;`],
  },
  ikram: {
    tr: [`${T};7;Masa 3;Latte;2;240,50;Ödenmez;Ada (personel);Personel yemeği;Ada;`, `${T};8;Tezgâh;"Havlu; mavi";1;10,00;İkram;Bilinmiyor (müşteri);İade: Yanlış giriş;;Ada`, `${T};9;Gel-al;Adisyon indirimi;1;5,00;Zayi;Personel (personel);Vitrin ürünü, çizik;Ada;`],
    en: [`${T};7;Masa 3;Latte;2;240,50;No charge;Ada (staff);Staff meal;Ada;`, `${T};8;Counter;"Havlu; mavi";1;10,00;Complimentary;Unknown (customer);Return: Entered by mistake;;Ada`, `${T};9;Pickup;Sale discount;1;5,00;Write-off;Staff (staff);Vitrin ürünü, çizik;Ada;`],
  },
  indirim: { tr: [], en: [] },
  saatlik: { tr: ['09:00;4;500,00', '05:00 (ertesi gün);1;1,00'], en: ['09:00;4;500,00', '05:00 (next day);1;1,00'] },
  platformlar: { tr: ['Getir;2;400,00;200,00;5;0,00;0,00;400,00;0,00;0;0,00;1;0;0;0;1,00;12;48,00'], en: ['Getir;2;400,00;200,00;5;0,00;0,00;400,00;0,00;0;0,00;1;0;0;0;1,00;12;48,00'] },
};
SATIRLAR.indirim = SATIRLAR.iptal;
/** CSV'yi okuyan sistem gibi: tırnaklı hücre, ayraç, CRLF */
function oku(csv: string, ayrac: string): string[][] {
  const satirlar: string[][] = [['']];
  let tirnak = false;
  for (let i = csv.startsWith(BOM) ? 1 : 0; i < csv.length; i++) {
    const [x, satir] = [csv[i]!, satirlar.at(-1)!];
    if (tirnak ? x === '"' && csv[i + 1] === '"' : false) satir[satir.length - 1] += csv[++i];
    else if (x === '"') tirnak = !tirnak;
    else if (!tirnak && x === ayrac) satir.push('');
    else if (!tirnak && x === '\r') i++, satirlar.push(['']);
    else satir[satir.length - 1] += x;
  }
  return satirlar.slice(0, -1);
}
const govde = (csv: string) => csv.slice(csv.indexOf('\r\n'));
const baslik = (csv: string) => csv.slice(0, csv.indexOf('\r\n'));

describe('rapor CSV başlıkları', () => {
  it.each(CSV_TYPES)('%s: Türkçesi eskisinin aynısı; İngilizcede başlık ve sabit değerler', (type) => {
    for (const b of [TR_CSV, csvBicimi(2)]) {
      const yaz = (dil?: 'tr' | 'en') => toCsv(csvRows(type, ORNEK[type], true, b, dil, true), b);
      expect(baslik(yaz())).toBe(BOM + ESKI[type].split(';').join(b.ayrac));
      expect(yaz('tr')).toBe(yaz());
      expect(baslik(yaz('en'))).not.toMatch(TURKCE);
      expect(baslik(yaz('en')).split(b.ayrac)).toHaveLength(ESKI[type].split(';').length);
      expect(new Set(baslik(yaz('en')).split(b.ayrac)).size).toBe(ESKI[type].split(';').length);
      if (b === TR_CSV) for (const dil of ['tr', 'en'] as const) expect(govde(yaz(dil))).toBe(`\r\n${SATIRLAR[type][dil].join('\r\n')}\r\n`);
      // Geri okununca satır ve sütun sayısı, sayı, tutar ve tarih hücreleri iki dilde aynı
      const [turkce, ingilizce] = [oku(yaz('tr'), b.ayrac), oku(yaz('en'), b.ayrac)];
      const sayilar = (satirlar: string[][]) => satirlar.slice(1).map((s) => s.map((h) => (/^[\d.,:\- ]+$/.test(h) ? h : typeof h)));
      expect(sayilar(ingilizce)).toEqual(sayilar(turkce));
    }
  });

  it('mağazada garson yerine kasiyer; adisyonun toplam indirimi kafede Bill, mağazada Sale', () => {
    const yaz = (tur: CsvType, magaza: boolean) => toCsv(csvRows(tur, ORNEK[tur], false, TR_CSV, 'en', magaza));
    expect(baslik(yaz('adisyonlar', true))).toContain(';Cashier;');
    expect(baslik(yaz('adisyonlar', false))).toContain(';Waiter;');
    expect(yaz('indirim', false)).toContain(';Bill discount;');
    // Aynı adlı ürün veridir: yalnız adisyon satırının adı sabittir
    expect(toCsv(csvRows('indirim', { rows: [{ ...KALEM[2], id: 'k9' }] }, false, TR_CSV, 'en', true))).toContain(';Adisyon indirimi;');
  });

  it('başlık anahtarlarının ikisi de dolu; İngilizcesinde ayraç yok (tırnak gerektirmez)', () => {
    const k = (Object.keys(tr) as DilAnahtari[]).filter((x) => x.startsWith('csv.'));
    expect(k.length).toBeGreaterThan(30);
    for (const x of k) expect(en[x], x).toMatch(/^[^;,"\r\n]+$/);
  });

  it('dil yalnız geçerliyse; yoksa ucun önceki dili', () => {
    expect([csvDili('en'), csvDili('tr', 'en'), csvDili(undefined), csvDili('de'), csvDili('', 'en'), csvDili(null, 'en')]).toEqual(['en', 'tr', 'tr', 'tr', 'en', 'en']);
  });
});

describe('kasanın uçları', () => {
  let h: Harness;
  beforeAll(async () => {
    h = await startApp();
  }, 60_000);
  afterAll(() => h?.cleanup());
  const al = async (yol: string) => {
    const r = await h.call<string>('patron', 'GET', yol);
    expect(r.status, yol).toBe(200);
    return r;
  };

  it('raporlar ve denetim kaydı: `dil=en` başlığı ve dosya adını çevirir, `dil=tr` ve dilsiz istek aynı dosya', async () => {
    const simdi = Date.now();
    const yollar = [...CSV_TYPES.map((t) => `/reports/export.csv?type=${t}`), `/admin/audit.csv?from=${simdi - 86_400_000}&to=${simdi}`];
    for (const yol of yollar) {
      const [yok, turkce, ingilizce] = [await al(yol), await al(`${yol}&dil=tr`), await al(`${yol}&dil=en`)];
      expect(turkce.json, yol).toBe(yok.json);
      expect(baslik(ingilizce.json), yol).not.toBe(baslik(yok.json));
      expect(baslik(ingilizce.json), yol).not.toMatch(TURKCE);
      expect(govde(ingilizce.json).split('\r\n')).toHaveLength(govde(yok.json).split('\r\n').length);
      const ad = (r: { headers: Headers }) => /filename="asilpos-([a-z-]+)-(\d.*\.csv)"/.exec(r.headers.get('content-disposition') ?? '')!;
      expect(ad(turkce)[0]).toBe(ad(yok)[0]);
      expect(ad(yok)[1], yol).toBe(/type=(\w+)/.exec(yol)?.[1] ?? 'denetim');
      expect(ad(ingilizce)[1], yol).not.toBe(ad(yok)[1]);
      expect(ad(ingilizce)[2]).toBe(ad(yok)[2]);
      expect(ingilizce.headers.get('content-type')).toBe(yok.headers.get('content-type'));
    }
  });

  it('denetim kaydı 200 satırdan uzunken de iner; tarayıcı demosunda olmayan `setImmediate` kullanılmaz', async () => {
    const { db, schema } = await import('../server/db/client');
    const at = Date.now() - 1000;
    db.insert(schema.auditLog).values(Array.from({ length: 450 }, (_, i) => ({ at, action: 'product.sold_out', message: `Ada: Havlu ${i} tükendi` }))).run();
    vi.stubGlobal('setImmediate', undefined);
    try {
      const r = await al(`/admin/audit.csv?from=${at - 86_400_000}&to=${at + 86_400_000}&dil=en`);
      expect(r.json).toContain('Ada marked Havlu 449 sold out');
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('panele giden satış listesi hep Türkçe', async () => {
    const yol = '/sync/lafmaliyet/satislar.csv';
    const yok = await al(yol);
    expect(yok.json).toContain('Ürün;Adet;Tutar');
    const ingilizce = await al(`${yol}?dil=en`);
    expect(ingilizce.json).toBe(yok.json);
    expect(ingilizce.headers.get('content-disposition')).toBe(yok.headers.get('content-disposition'));
    expect(ingilizce.headers.get('content-disposition')).toContain('asilpos-satislar-');
    // Panelin yapıştırma kutusunun okuduğu biçim: noktalı virgül, üç sütun, Türkçe başlık
    expect(oku(yok.json, ';').every((s) => s.length === 3)).toBe(true);
    expect(oku(yok.json, ';')[0]).toEqual(['Ürün', 'Adet', 'Tutar']);
  });
});

describe('ekranlar dili gönderir', () => {
  const kaynak = (p: string) => readFileSync(join(__dirname, '..', p), 'utf8');
  it('her listenin isteğinde ekranın dili var; panele giden listede yok', () => {
    const rapor = kaynak('src/pages/reports/ReportsPage.tsx');
    expect(rapor).toMatch(/reports\/export\.csv\?type=\$\{key\}[^`]*&dil=\$\{dil\}/);
    expect(rapor).toMatch(/satislar\.csv\?from=\$\{range\.from\}&to=\$\{range\.to\}`/);
    expect(kaynak('src/pages/admin/AuditAdmin.tsx')).toMatch(/audit\.csv\?[^`]*&dil=\$\{dil\}/);
    expect(kaynak('src/pages/admin/StokAdmin.tsx')).toMatch(/export\.csv\?\$\{new URLSearchParams\(\{ \.\.\.stokSorgusu\([^)]*\), dil \}\)/);
    expect(kaynak('src/pages/cash/IslemKodlari.tsx')).toContain('islem-kodlari.csv?dil=${dil}');
  });
});
