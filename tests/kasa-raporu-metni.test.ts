import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { basliktakiIsletme, type GunSonuPaketi, kasaRaporuGirdisi, kasaRaporuMetni, type KasaRaporuAlanlari, type KasaRaporuMeta, zayiIkramOzeti } from '@shared/kasa-raporu-metni';
import { type Harness, startApp } from './harness';

/**
 * TUT-1 PR-3 (sahip, 3 Ara 2026: "her yerde aynı olsun"): kasanın "WhatsApp için kopyala" metni Asil yönetim panelinin
 * Kasa raporu metniyle aynı. Altın dosya panelin (lafmaliyet tests/fixtures/whatsapp-metni.golden.json, panel 0.29.0);
 * girdi panelin tests/whatsapp-kor.test.ts'indeki girdinin aynısı. Panelde biçim değişirse altın dosya oradan yeniden
 * kopyalanır ve bu test kasanın kopyasını aynı yere çeker.
 */

const NB = ' ';
const golden = JSON.parse(readFileSync(join(process.cwd(), 'tests/fixtures/whatsapp-metni.golden.json'), 'utf8')) as Record<string, string>;

const DATE = '2026-11-27';
// Panelin autoNote çıktısı (AsilPOS'un beklediği açılış, kapanış notu, yöneticinin eksik yönergesi)
const NOTE = `AsilPOS gün sonundan otomatik yazıldı. Açılış AsilPOS'ta beklenenden 35${NB}₺ fazla (beklenen 1.199${NB}₺); neden: bozuk para. Kapanış notu (AsilPOS): sakin geçti. Eksik: Banka POS: AsilPOS'tan Pavo gün sonu gelmedi.`;
const report: KasaRaporuAlanlari = {
  date: DATE,
  zNo: '4242',
  receipts: 57,
  zTotal: 9_870,
  cash: 6_010,
  card: 3_860,
  mealCard: 0,
  online: 0,
  other: 0,
  openingCash: 1_234,
  cashIn: 55,
  cashOut: 420,
  cashOutNote: null,
  countedCash: 5_678,
  handedOver: 4_321,
  handedToName: 'Ali',
  bankPos: null,
  offRevenue: null,
  discounts: 30,
  note: NOTE,
};
const meta: KasaRaporuMeta = {
  isletme: "L'Affogato",
  by: 'Ali',
  countedBy: 'Ayşe',
  revision: 2,
  branchName: 'Marina',
  waste: { ikram: '2× Latte', zayi: 'Süt 1 LT' },
  photos: { z: false, okc: true, pos: false },
  photoDiffs: [{ field: 'zTotal', label: 'Toplam satış', photo: 9_880 }],
  cashOuts: [
    { kind: 'harcama', amount: 150, store: 'Bim', description: 'süt', photo: true },
    { kind: 'teslim', amount: 270, store: null, description: null, photo: false },
  ],
  carry: { date: DATE, prevDate: '2026-11-26', carry: 1_199, opening: 1_234, diff: 35 },
  next: { date: '2026-11-28', prevDate: DATE, carry: 1_357, opening: 1_300, diff: -57 },
  // Panelin revisionChanges'i: sayılan nakit 5.600 → 5.678
  changes: [{ key: 'countedCash', label: 'Sayılan nakit', from: `5.600${NB}₺`, to: `5.678${NB}₺` }],
};
const asilposMeta: KasaRaporuMeta = {
  ...meta,
  kasa: 'AsilPOS',
  asilposDiffs: [
    { field: 'countedCash', label: 'Sayılan nakit', saved: 5_678, asilpos: 5_600 },
    { field: 'cashOut', label: 'Gün içinde çıkan', saved: 420, asilpos: 440 },
  ],
};

describe('kasanın WhatsApp metni panelin biçiminde (TUT-1 PR-3)', () => {
  it('panelin altın metniyle bayt bayt aynı: AsilPOS günü ve eski kasa günü', () => {
    expect(kasaRaporuMetni(report, asilposMeta)).toBe(golden.asilposStaff);
    expect(kasaRaporuMetni(report, meta)).toBe(golden.modposStaff);
  });

  it('Tuzla ve Marina aynı kuraldan: aynı girdide yalnız başlıktaki şube adı farklı', () => {
    const marina = kasaRaporuMetni(report, asilposMeta);
    const tuzla = kasaRaporuMetni(report, { ...asilposMeta, branchName: 'Tuzla' });
    expect(tuzla).toBe(marina.replace('KR-20261127 · Marina*', 'KR-20261127 · Tuzla*'));
    expect(tuzla).not.toBe(marina);
  });

  it('kart bloğu: Pavo banka gün sonu "Kart", yazarkasa rakamı varsa "Yazarkasa Z raporu" (iki cihazda aynı başlık)', () => {
    const bank = kasaRaporuMetni({ ...report, bankPos: 3_860 }, asilposMeta).replace(/ /g, ' ');
    expect(bank).toContain('*Kart*\nBanka POS: 3.860 ₺ ✅ AsilPOS ile aynı');
    const okc = kasaRaporuMetni({ ...report, okcZNo: '77', okcTotal: 9_870, okcCash: 6_010, okcCard: 3_860 }, asilposMeta).replace(/ /g, ' ');
    expect(okc).toContain('*Yazarkasa Z raporu*\nZ no: 77\n• Nakit: 6.010 ₺\n• Kredi kartı: 3.860 ₺\n✅ Kart AsilPOS ile aynı');
    // Yöneticinin satırları (günlük toplam, KDV) WhatsApp'ta yok
    expect(okc).not.toContain('Günlük toplam');
  });

  it('eski metnin bölümleri yok (dün / geçen hafta, Pavo banka gün sonu satırı, en çok satan, "☕ … · Gün sonu")', () => {
    const t = kasaRaporuMetni(report, asilposMeta);
    for (const s of ['☕', 'Dün:', 'Geçen hafta', 'Pavo banka gün sonu', 'En çok satan', '*Ödemeler*', '*Ciro dışı*']) expect(t).not.toContain(s);
  });
});

describe('gün sonu paketinden girdi (panelin otomatik raporuyla aynı eşleme)', () => {
  const paket = JSON.parse(readFileSync(join(process.cwd(), 'tests/fixtures/lafmaliyet-gun.golden.json'), 'utf8')) as GunSonuPaketi;

  it('kasanın altın gövdesinden metin: rakamlar, kasadan çıkanlar, zayi ve ikram, not', () => {
    const g = kasaRaporuGirdisi(paket, { isletme: "L'Affogato", by: 'Ayşe', branchName: 'Marina' });
    const t = kasaRaporuMetni(g.rapor, g.meta).replace(/ /g, ' ');
    expect(t.split('\n\n').map((b) => b.split('\n')[0])).toEqual([
      "*L'Affogato · Gün sonu kasa raporu KR-20261026 · Marina*",
      '*AsilPOS gün sonu (Z)*',
      '*Kasa (nakit)*',
      '*Yazarkasa Z raporu*',
      '*Zayi & ikram*',
      "Not: Açılış AsilPOS'ta beklenenden 100 ₺ fazla (beklenen 1.400 ₺); neden: Sabah bozuk para eklendi. Kapanış notu (AsilPOS): Geç kapanış.",
    ]);
    expect(t).toContain('26 Ekim Pazartesi · Ayşe\nZ no: 1 · 10 fiş');
    // Teslim "Gün içinde çıkan"ın içinde (panelde teslim edilen 0, devir sayılan)
    expect(t).toContain('− Gün içinde çıkan: 320 ₺\n  · Buz 120 ₺\n  · Teslim (Patron) 200 ₺\n= Olması gereken: 1.700 ₺\nSayılan: 1.690 ₺\n🔴 *10 ₺ EKSİK*\nErtesi güne devir: 1.690 ₺');
    // Ödenmez ikramın içinde, zayi ayrı
    expect(t).toContain('İkram: 1× ESPRESSO MEDIUM, 1× EXTRA SHOT, 1× TÜRK KAHVESİ MEDIUM, 1× BROWNİE\nZayi: 1× SU');
    // Pavo'nun gün sonu alınamadı: banka satırı yok, kart yazarkasanın belge kartıyla
    expect(t).not.toContain('Banka gün sonu:');
  });

  it('sayılmamış gün: sayılan, fark ve devir yerine "Sayılan: sayılmadı"', () => {
    const g = kasaRaporuGirdisi({ ...paket, z: { ...paket.z, countedCash: null } }, { isletme: "L'Affogato", by: 'Ayşe' });
    const t = kasaRaporuMetni(g.rapor, g.meta).replace(/ /g, ' ');
    expect(t).toContain('= Olması gereken: 1.700 ₺\nSayılan: sayılmadı\n\n');
    expect(t).not.toMatch(/EKSİK|FAZLA|Kasa tutuyor|Ertesi güne devir/);
    expect(t.split('\n')[0]).toBe("*L'Affogato · Gün sonu kasa raporu KR-20261026*");
  });

  it('zayi / ikram özeti panelin biçiminde: birleşir, en çok 6 kalem', () => {
    const l = (posName: string, qty: number, kind: 'ikram' | 'odenmez' | 'zayi' = 'ikram') => ({ posName, qty, kind });
    expect(zayiIkramOzeti([l('LATTE', 1), l('LATTE', 1), l('SU', 0.5, 'zayi')], 'ikram')).toBe('2× LATTE');
    expect(zayiIkramOzeti([l('SU', 0.5, 'zayi')], 'zayi')).toBe('0,5× SU');
    expect(zayiIkramOzeti(['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H'].map((n) => l(n, 1)), 'ikram')).toBe('1× A, 1× B, 1× C, 1× D, 1× E, 1× F +2');
    expect(zayiIkramOzeti([], 'zayi')).toBeNull();
  });

  it('başlıktaki işletme: şube adı işletme adından çıkar', () => {
    expect(basliktakiIsletme("L'Affogato Marina", 'Marina')).toBe("L'Affogato");
    expect(basliktakiIsletme("L'Affogato", 'Tuzla')).toBe("L'Affogato");
    expect(basliktakiIsletme('', 'Tuzla')).toBe('Tuzla');
  });
});

describe('GET /cash/days/:id/whatsapp', () => {
  let h: Harness;
  beforeAll(async () => {
    h = await startApp();
  });
  afterAll(() => h.cleanup());

  it('kapanmış gün: rakam gören alır, kör kasiyer alamaz, açık gün 409', async () => {
    const opened = await h.ok<{ id: string }>('mudur', 'POST', '/cash/day/open', { openingCash: 0 });
    const id = opened.id;
    expect((await h.call('mudur', 'GET', `/cash/days/${id}/whatsapp`)).status).toBe(409);
    await h.ok('mudur', 'POST', '/cash/day/close', { countedCash: 0 });
    const r = await h.ok<{ text: string }>('mudur', 'GET', `/cash/days/${id}/whatsapp`);
    expect(r.text).toMatch(/· Gün sonu kasa raporu KR-\d{8}/);
    expect(r.text).toContain('*AsilPOS gün sonu (Z)*');
    expect(r.text).toContain('*Kasa (nakit)*');
    expect((await h.call('garson', 'GET', `/cash/days/${id}/whatsapp`)).status).toBe(403);
  });
});
