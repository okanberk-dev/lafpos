import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { createElement, type FC } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it } from 'vitest';
import { cevir, type Dil, type DilAnahtari } from '../shared/dil';
import { en } from '../shared/dil/en';
import { tr } from '../shared/dil/tr';
import type { SubeProfili } from '../shared/profil';
import type { DenemeStatusDTO } from '../shared/types';
import { MAGAZA_PROFILI } from '../scripts/olcum/katalog';

/**
 * Mağaza ekranında kalan Türkçe ve kafe izleri: kaydedilmemiş değişiklik penceresi, deneme fişi bildirimleri, çizilemeyen
 * karekod ve "Denemeyi bitir"in silinecekler listesi. Türkçe değerler eski metnin harfi harfine aynısı
 */
const root = join(__dirname, '..');
const read = (p: string) => readFileSync(join(root, p), 'utf8');
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const load = (p: string): Promise<any> => import(/* @vite-ignore */ join(root, p));
const { useDil } = (await load('src/lib/dil.ts')) as { useDil: { setState: (s: { dil: Dil }) => void } };
const { QrCode } = (await load('src/components/QrCode.tsx')) as { QrCode: FC<{ value: string; label: string }> };
const { silinecekSatirlari } = (await load('src/lib/deneme-silinecek.ts')) as {
  silinecekSatirlari: (c: DenemeStatusDTO['counts'], p: SubeProfili | null, dil: Dil) => { anahtar: DilAnahtari; degerler: Record<string, string> }[];
};

afterEach(() => useDil.setState({ dil: 'tr' }));

const ESKI: [DilAnahtari, string][] = [
  ['ui.kaydedilmemis.baslik', 'Kaydedilmemiş değişiklikler var'],
  ['ui.kaydedilmemis.metin', 'Sayfadan çıkarsanız değişiklikler kaybolur'],
  ['ui.kaydedilmemis.cik', 'Kaydetmeden çık'],
  ['ui.kaydedilmemis.kal', 'Sayfada kal'],
  ['ui.karekod.cizilemedi', '{ad} çizilemedi'],
  ['ui.karekod.uzun', 'Karekod çizilemedi: adres çok uzun'],
  ['ayarlar.yazici.denemeGitti', 'Deneme fişi yazıcıya doğrudan gönderildi'],
  ['ayarlar.yazici.denemeTarayici', 'Yazıcıya doğrudan ulaşılamadı; fiş tarayıcıdan basıldı. Yazıcının ağ adresini ve açık olduğunu kontrol edin'],
];

describe('sözlük', () => {
  it('Türkçesi eski metnin aynısı, İngilizcesi var ve Türkçe harf taşımaz', () => {
    for (const [k, v] of [...ESKI, ['ayarlar.deneme.sayacMagaza', 'Şu ana kadar: {adisyon} satış, {odeme} ödeme, {gun} gün'] as [DilAnahtari, string]]) {
      expect(tr[k], k).toBe(v);
      expect(en[k], k).toBeTruthy();
      expect(en[k]!, k).not.toMatch(/[çğıöşüÇĞİÖŞÜ]/);
    }
    // Kaynakta sabit metin kalmadı
    for (const f of ['src/lib/unsavedGuard.ts', 'src/lib/deneme-fisi.tsx', 'src/components/QrCode.tsx']) for (const [, v] of ESKI.filter(([, x]) => !x.includes('{'))) expect(read(f), f).not.toContain(`'${v}'`);
  });
});

describe('karekod çizilemezse', () => {
  const uzun = 'x'.repeat(5000);
  it('Türkçede bugünkü metin, İngilizcede İngilizcesi', () => {
    const cizim = () => renderToStaticMarkup(createElement(QrCode, { value: uzun, label: 'Adres' }));
    expect(cizim()).toMatch(/^<div role="img" aria-label="Adres çizilemedi" class="[^"]+">Karekod çizilemedi: adres çok uzun<\/div>$/);
    useDil.setState({ dil: 'en' });
    expect(cizim()).toContain('aria-label="Adres couldn’t be drawn"');
    expect(cizim()).toContain('>The QR code couldn’t be drawn: the address is too long</div>');
  });
});

describe('"Denemeyi bitir": silinecek kayıtlar', () => {
  const say = { orders: 1250, payments: 1300, fiscalReceipts: 0, days: 4, cashMovements: 9, reservations: 0, platformOrders: 0, customers: 7, audit: 2100 } as DenemeStatusDTO['counts'];
  const metin = (p: SubeProfili | null, dil: Dil, ek: Partial<DenemeStatusDTO['counts']> = {}) => silinecekSatirlari({ ...say, ...ek }, p, dil).map((x) => cevir(dil, x.anahtar, x.degerler));
  const magaza = MAGAZA_PROFILI as unknown as SubeProfili;
  const kafe = [
    'Adisyonlar ve satırları (1.250), ödemeler (1.300), yazarkasa fişleri (0)',
    'İş günleri ve Z raporları (4), kasa hareketleri (9) ve vardiya sayımları',
    'Rezervasyonlar (0), paket platformu siparişleri (0)',
    'Müşteriler ve açık hesapları (7)',
    'Denetim kaydı (2.100); yerine bu işlemin kaydı yazılır',
  ];

  it('kafede liste ve sayı biçimi aynen; Türkiye mağazasında yalnız adisyon yerine satış', () => {
    expect(metin(null, 'tr')).toEqual(kafe);
    expect(metin({ ...magaza, ulke: 'TR', paraBirimi: 'TRY', yerel: 'tr-TR', kesir: 2, dil: 'tr', vergi: undefined } as SubeProfili, 'tr')).toEqual([kafe[0]!.replace('Adisyonlar', 'Satışlar'), ...kafe.slice(1)]);
  });

  it('Türkiye dışındaki mağazada yazarkasa, rezervasyon ve paket platformu yok; sayılar ekranın dilinde', () => {
    expect(metin(magaza, 'en')).toEqual([
      'Sales and their lines (1,250), payments (1,300)',
      'Business days and Z reports (4), cash movements (9) and shift counts',
      'Customers and their accounts (7)',
      'Audit log (2,100); a record of this action is written in its place',
    ]);
  });

  it('mağazada stoğun da silineceği söylenir (sayılarla); stok kapalı ve kaydı yoksa söylenmez, kafede liste aynı kalır', () => {
    expect(metin(magaza, 'en', { stockProducts: 640, stockMovements: 1310 })).toContain('Stock: on-hand quantities of 640 products and 1,310 stock movements (including the opening count, goods receipts and transfers)');
    expect(metin(magaza, 'tr', { stockProducts: 0, stockMovements: 0 })).toContain('Stok: 0 ürünün eldeki adedi ve 0 stok hareketi (açılış sayımı, mal kabul, transfer dahil)');
    const stoksuz = { ...magaza, ozellikler: ['barkod'] } as SubeProfili;
    expect(metin(stoksuz, 'en', { stockProducts: 0, stockMovements: 0 })).toHaveLength(4);
    expect(metin(stoksuz, 'en', { stockProducts: 1, stockMovements: 0 })).toHaveLength(5);
    expect(metin(null, 'tr', { stockProducts: 0, stockMovements: 0 })).toEqual(kafe);
    expect(cevir('en', 'deneme.ayrica.stok')).toBe('Stock starts from zero. Do the opening count after this step, with the day open on the till');
  });

  it('mağazada yeni PIN’iyle girecek ilk personel "örnek PIN’i kapanır" listesinde sayılmaz', () => {
    const kart = read('src/components/admin/DenemeCard.tsx');
    expect(kart).toContain("const kapananlar = magaza && ilk ? status.samplePinUsers.filter((u) => !ilk.some((k) => k.ad === u.name)) : status.samplePinUsers;");
  });

  it('silinecek kaydı varsa gizlenmez (kasa mağaza olmadan önce kafe gibi denendiyse)', () => {
    const m = metin(magaza, 'en', { fiscalReceipts: 3, reservations: 2 });
    expect(m[0]).toContain('cash register receipts (3)');
    expect(m[2]).toBe('Bookings (2)');
    expect(metin(magaza, 'en', { platformOrders: 1 })[2]).toBe('Bookings (0), delivery platform orders (1)');
  });
});
