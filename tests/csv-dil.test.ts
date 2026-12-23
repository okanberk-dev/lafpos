import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { type DilAnahtari, en, tr } from '@shared/dil';
import { CSV_TYPES, csvBicimi, csvDili, csvRows, type CsvType, TR_CSV, toCsv } from '@shared/report-csv';
import { type Harness, startApp } from './harness';

/**
 * İndirilen listelerin sütun başlıkları ekranın dilinde (docs/10-DIL.md): istekte `dil`. Yalnız başlık satırı değişir;
 * değerler, ayraç, sayı biçimi, kodlama ve sütun sırası aynı. `dil` göndermeyen istek ve Türkçe ekran önceki dosyayı bayt
 * bayt alır; panele giden satış listesi dilden bağımsız Türkçe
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
const kalem = { rows: [{ at: 1_765_000_000_000, orderNo: 7, place: 'Masa 3', name: 'Latte', qty: 2, value: 24050, compKind: 'odenmez', person: { kind: 'user', name: 'Ada' }, reason: 'Personel yemeği', by: 'Ada', approvedBy: null }] };
const ORNEK: Record<CsvType, unknown> = {
  urunler: { products: [{ name: '=Latte; büyük', size: 'Orta', category: 'Kahve', qty: 3, revenue: 123456, share: 12.5, complimentary: 1, voided: 0 }] },
  adisyonlar: { rows: [{ no: 1, status: 'Kapandı', type: 'Masa', place: 'Masa 3', openedAt: 1_765_000_000_000, closedAt: null, waiter: 'Ada', qty: 2, total: 24050, methods: ['Nakit', 'Kart'] }] },
  iptal: kalem,
  ikram: kalem,
  indirim: kalem,
  saatlik: { hours: [{ hour: 9, orders: 4, revenue: 50000 }, { hour: 5, nextDay: true, orders: 1, revenue: 100 }] },
  platformlar: { platforms: [{ label: 'Getir', orders: 2, revenue: 40000, avgBasket: 20000, share: 5, discounts: 0, platformDiscount: 0, collectedByPlatform: 40000, collectedAtCounter: 0, open: { orders: 0, amount: 0 }, missed: { rejected: 1, expired: 0, cancelled: 0, unrecorded: 0, amount: 100 }, commissionPct: 12, commission: 4800 }] },
};
const govde = (csv: string) => csv.slice(csv.indexOf('\r\n'));
const baslik = (csv: string) => csv.slice(0, csv.indexOf('\r\n'));

describe('rapor CSV başlıkları', () => {
  it.each(CSV_TYPES)('%s: Türkçesi eskisinin aynısı; İngilizcede yalnız başlık değişir', (type) => {
    for (const b of [TR_CSV, csvBicimi(2)]) {
      const yaz = (dil?: 'tr' | 'en') => toCsv(csvRows(type, ORNEK[type], true, b, dil), b);
      expect(baslik(yaz())).toBe(BOM + ESKI[type].split(';').join(b.ayrac));
      expect(yaz('tr')).toBe(yaz());
      expect(baslik(yaz('en'))).not.toMatch(TURKCE);
      expect(baslik(yaz('en')).split(b.ayrac)).toHaveLength(ESKI[type].split(';').length);
      expect(new Set(baslik(yaz('en')).split(b.ayrac)).size).toBe(ESKI[type].split(';').length);
      expect(govde(yaz('en'))).toBe(govde(yaz()));
    }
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

  it('raporlar ve denetim kaydı: `dil=en` yalnız başlığı çevirir, `dil=tr` ve dilsiz istek aynı dosya', async () => {
    const simdi = Date.now();
    const yollar = [...CSV_TYPES.map((t) => `/reports/export.csv?type=${t}`), `/admin/audit.csv?from=${simdi - 86_400_000}&to=${simdi}`];
    for (const yol of yollar) {
      const [yok, turkce, ingilizce] = [await al(yol), await al(`${yol}&dil=tr`), await al(`${yol}&dil=en`)];
      expect(turkce.json, yol).toBe(yok.json);
      expect(baslik(ingilizce.json), yol).not.toBe(baslik(yok.json));
      expect(baslik(ingilizce.json), yol).not.toMatch(TURKCE);
      expect(govde(ingilizce.json), yol).toBe(govde(yok.json));
      expect(ingilizce.headers.get('content-disposition')).toBe(yok.headers.get('content-disposition'));
      expect(ingilizce.headers.get('content-type')).toBe(yok.headers.get('content-type'));
    }
  });

  it('panele giden satış listesi hep Türkçe', async () => {
    const yol = '/sync/lafmaliyet/satislar.csv';
    const yok = await al(yol);
    expect(yok.json).toContain('Ürün;Adet;Tutar');
    expect((await al(`${yol}?dil=en`)).json).toBe(yok.json);
  });
});

describe('ekranlar dili gönderir', () => {
  const oku = (p: string) => readFileSync(join(__dirname, '..', p), 'utf8');
  it('her listenin isteğinde ekranın dili var; panele giden listede yok', () => {
    const rapor = oku('src/pages/reports/ReportsPage.tsx');
    expect(rapor).toMatch(/reports\/export\.csv\?type=\$\{key\}[^`]*&dil=\$\{dil\}/);
    expect(rapor).toMatch(/satislar\.csv\?from=\$\{range\.from\}&to=\$\{range\.to\}`/);
    expect(oku('src/pages/admin/AuditAdmin.tsx')).toMatch(/audit\.csv\?[^`]*&dil=\$\{dil\}/);
    expect(oku('src/pages/admin/StokAdmin.tsx')).toMatch(/export\.csv\?\$\{new URLSearchParams\(\{ \.\.\.stokSorgusu\([^)]*\), dil \}\)/);
    expect(oku('src/pages/cash/IslemKodlari.tsx')).toContain('islem-kodlari.csv?dil=${dil}');
  });
});
