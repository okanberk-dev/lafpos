import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { en, tr } from '@shared/dil';
import { paraAyarla, VARSAYILAN_PARA } from '@shared/money';
import { basliktakiIsletme, cikanNotu, type GunSonuPaketi, kasaRaporuGirdisi, kasaRaporuMetni, type KasaRaporuAlanlari, type KasaRaporuMeta, zayiIkramOzeti } from '@shared/kasa-raporu-metni';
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
    // Teslim "Gün içinde çıkan"ın içinde (panelde teslim edilen 0, devir sayılan); "Neye çıktı" notu panelin
    // cashOutNoteOf'u gibi parantezde
    expect(t).toContain('− Gün içinde çıkan: 320 ₺ (Buz, teslim (Patron))\n  · Buz 120 ₺\n  · Teslim (Patron) 200 ₺\n= Olması gereken: 1.700 ₺\nSayılan: 1.690 ₺\n🔴 *10 ₺ EKSİK*\nErtesi güne devir: 1.690 ₺');
    // Ödenmez ikramın içinde, zayi ayrı; hazırlanmış iptal (COOL LİME) zayi, hazırlanmamışlar (MOCHA, SODA, LATTE) değil
    expect(t).toContain('İkram: 1× ESPRESSO MEDIUM, 1× EXTRA SHOT, 1× TÜRK KAHVESİ MEDIUM, 1× BROWNİE\nZayi: 1× SU, 1× COOL LİME MEDIUM');
    expect(t).not.toMatch(/MOCHA|SODA|LATTE/);
    // Önceki gün verilmedi (panelde önceki rapor yok): açılış farkı AsilPOS'un beklediğiyle notta, uyarı satırı yok
    expect(t).not.toContain('Önceki devir');
    // Pavo'nun gün sonu alınamadı: banka satırı yok, kart yazarkasanın belge kartıyla
    expect(t).not.toContain('Banka gün sonu:');
  });

  it('açılış önceki günün devriyle tutmuyor: Kasa bloğunda uyarı, notta panelin cümlesi ve AsilPOS\'taki neden', () => {
    const g = kasaRaporuGirdisi(paket, { isletme: "L'Affogato", by: 'Ayşe', branchName: 'Marina', onceki: '2026-10-25' });
    const t = kasaRaporuMetni(g.rapor, g.meta).replace(/\u00a0/g, ' ');
    expect(t).toContain('Açılış (devir): 1.500 ₺\n⚠️ Önceki devir 1.400 ₺ (25 Ekim): açılış 100 ₺ fazla\n+ Nakit satış:');
    expect(t).toContain("Not: Açılış önceki raporun devrinden 100 ₺ fazla; AsilPOS'taki açılış yazıldı. Neden (AsilPOS): Sabah bozuk para eklendi. Kapanış notu (AsilPOS): Geç kapanış.");
    // 1 ₺ altı fark devir uyarısı değildir: AsilPOS'un farkı notta (panelin asilposOpeningNote'u, önceki rapor tutuyor)
    const az = kasaRaporuGirdisi({ ...paket, z: { ...paket.z, expectedOpening: 1499.5, openingDiff: 0.5 } }, { isletme: "L'Affogato", by: 'Ayşe', onceki: '2026-10-25' });
    expect(az.meta.carry).toBeNull();
    expect(az.rapor.note?.replace(/\u00a0/g, ' ')).toMatch(/^Açılış AsilPOS'ta beklenenden 0,50 ₺ fazla \(beklenen 1\.499,50 ₺\); neden: Sabah bozuk para eklendi\./);
  });

  it('ertesi sayılmış günün açılışı bu devirle tutmuyorsa uyarı (panelin "next" satırı)', () => {
    const g = kasaRaporuGirdisi(paket, { isletme: "L'Affogato", by: 'Ayşe', sonraki: { date: '2026-10-27', opening: 1_600 } });
    const t = kasaRaporuMetni(g.rapor, g.meta).replace(/\u00a0/g, ' ');
    expect(t).toContain('Ertesi güne devir: 1.690 ₺\n⚠️ 27 Ekim açılışı (1.600 ₺) bu devirle tutmuyor');
    const ok = kasaRaporuGirdisi(paket, { isletme: "L'Affogato", by: 'Ayşe', sonraki: { date: '2026-10-27', opening: 1_690 } });
    expect(ok.meta.next).toBeNull();
  });

  it('kapanıştan sonra cihazda iptal edilen kartlı fiş panelin asilposDayOf\'u gibi düşülür', () => {
    const gun: GunSonuPaketi = {
      ...paket,
      z: { ...paket.z, card: 1_000, cardTips: 0, cardCollections: 0 },
      offDevice: { card: 0, cash: 0, cardTips: 0 },
      okc: { cash: 0, card: 900, total: 900, voided: { cash: 0, card: 100 } },
      bankPos: { status: 'ok', pavoCard: 900, batches: [{ total: 900, dayClosed: true }] },
    };
    const g = kasaRaporuGirdisi(gun, { isletme: "L'Affogato", by: 'Ayşe' });
    expect(g.meta.offDevice).toEqual({ card: 100, cash: 0, okcCard: 900 });
    const t = kasaRaporuMetni(g.rapor, g.meta).replace(/\u00a0/g, ' ');
    expect(t).toContain('✅ Kart AsilPOS ile aynı (yazarkasadan geçmeyen kart düşüldü)\nBanka gün sonu: 900 ₺');
    expect(t).not.toContain('Banka gün sonu AsilPOS');
    // voided taşımayan eski gövde: yalnız yazarkasadan geçmeyen
    const eski = kasaRaporuGirdisi({ ...gun, okc: { cash: 0, card: 900, total: 900 } }, { isletme: "L'Affogato", by: 'Ayşe' });
    expect(eski.meta.offDevice).toEqual({ card: 0, cash: 0, okcCard: 900 });
  });

  it('"Neye çıktı" notu panelin kuralıyla: harcamada yer ya da açıklama, teslimde kime; 200 karakterde kesilir', () => {
    const h = (description: string | null) => ({ kind: 'harcama' as const, amount: 1, store: null, description, photo: false });
    expect(cikanNotu([])).toBeNull();
    expect(cikanNotu([h('Buz'), h(null), { kind: 'teslim', amount: 1, store: null, description: 'x', photo: false }])).toBe('Buz, harcama, teslim');
    const uzun = cikanNotu(Array.from({ length: 40 }, () => h('Süt ve peynir')))!;
    expect(uzun.length).toBeLessThanOrEqual(200);
    expect(uzun.endsWith('…')).toBe(true);
    // Alıcının boşlukları teke iner (panelin asilposRecipient'i)
    const g = kasaRaporuGirdisi({ ...paket, cashMoves: [{ kind: 'teslim', amount: 200, description: '', recipient: '  Ali   Veli ' }] }, { isletme: "L'Affogato", by: 'Ayşe' });
    expect(g.rapor.cashOutNote).toBe('teslim (Ali Veli)');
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
    // Türü göndermeyen eski kasa: nedenin "Zayi:" ön eki
    expect(zayiIkramOzeti([{ posName: 'SÜT', qty: 1, reason: 'Zayi: Döküldü' }], 'zayi')).toBe('1× SÜT');
  });

  it('başlıktaki işletme: L\'Affogato kasasında panelin sabit adı; başka işletmede şube adı çıkar', () => {
    expect(basliktakiIsletme("L'Affogato Marina", 'Marina')).toBe("L'Affogato");
    expect(basliktakiIsletme("L'Affogato", 'Tuzla')).toBe("L'Affogato");
    expect(basliktakiIsletme("L'AFFOGATO TUZLA", 'Tuzla')).toBe("L'Affogato");
    expect(basliktakiIsletme('L’Affogato Marina Şubesi', 'Marina')).toBe("L'Affogato");
    expect(basliktakiIsletme('Kafe Moda', 'Moda')).toBe('Kafe');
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

  it('açılış önceki günün devriyle tutmuyor: bu günün metninde uyarı ve neden, önceki günün metninde ertesi gün uyarısı', async () => {
    const { db, schema } = await import('../server/db/client');
    const { eq } = await import('drizzle-orm');
    const { addDays, businessDate } = await import('@shared/time');
    const today = businessDate(Date.now());
    // Bir tarihe tek Z: günler geçmiş tarihlere alınıp kapatılır (önceki testin günü de)
    const back = (id: string, days: number) => db.update(schema.businessDays).set({ date: addDays(today, days) }).where(eq(schema.businessDays.id, id)).run();
    db.update(schema.businessDays).set({ date: addDays(today, -10) }).where(eq(schema.businessDays.date, today)).run();
    const first = await h.ok<{ id: string }>('mudur', 'POST', '/cash/day/open', { openingCash: 0 });
    back(first.id, -2);
    await h.ok('mudur', 'POST', '/cash/day/close', { countedCash: 100000 });
    // Gerçek gün (kurulum modunda kapanan eğitim günü devir vermez)
    db.update(schema.businessDays).set({ trainingDay: false }).where(eq(schema.businessDays.id, first.id)).run();
    const second = await h.ok<{ id: string }>('mudur', 'POST', '/cash/day/open', { openingCash: 103500, reason: 'bozuk para' });
    back(second.id, -1);
    await h.ok('mudur', 'POST', '/cash/day/close', { countedCash: 103500 });
    db.update(schema.businessDays).set({ trainingDay: false }).where(eq(schema.businessDays.id, second.id)).run();
    const t2 = (await h.ok<{ text: string }>('mudur', 'GET', `/cash/days/${second.id}/whatsapp`)).text.replace(/\u00a0/g, ' ');
    expect(t2).toMatch(/Açılış \(devir\): 1\.035 ₺\n⚠️ Önceki devir 1\.000 ₺ \(\d+ \S+\): açılış 35 ₺ fazla\n/);
    expect(t2).toContain("Not: Açılış önceki raporun devrinden 35 ₺ fazla; AsilPOS'taki açılış yazıldı. Neden (AsilPOS): bozuk para.");
    const t1 = (await h.ok<{ text: string }>('mudur', 'GET', `/cash/days/${first.id}/whatsapp`)).text.replace(/\u00a0/g, ' ');
    expect(t1).toMatch(/Ertesi güne devir: 1\.000 ₺\n⚠️ \d+ \S+ açılışı \(1\.035 ₺\) bu devirle tutmuyor/);
  });
});

describe('İngilizce şubenin WhatsApp metni (M-K2, Kenya mağazası)', () => {
  const goldenEn = JSON.parse(readFileSync(join(process.cwd(), 'tests/fixtures/whatsapp-metni-en.golden.json'), 'utf8')) as Record<string, string>;
  const KES = { ...VARSAYILAN_PARA, paraBirimi: 'KES', yerel: 'en-KE', kesir: 0 } as typeof VARSAYILAN_PARA;
  const kes = <T>(fn: () => T): T => {
    paraAyarla(KES);
    try {
      return fn();
    } finally {
      paraAyarla(VARSAYILAN_PARA);
    }
  };
  const paket: GunSonuPaketi = {
    date: '2026-12-21',
    bankPos: null,
    z: { zNo: 12, receipts: 34, zTotal: 84_500, cash: 31_900, card: 40_000, mealCard: 0, online: 0, other: 12_600, offRevenue: 600, discounts: 1_200, openingCash: 5_000, cashOut: 850, countedCash: 6_000, handedOver: 30_000, cashIn: 200, expectedOpening: 5_200, openingDiff: -200, openingReason: 'Change for the float', closeNote: 'Quiet evening' },
    cashMoves: [
      { kind: 'harcama', amount: 850, description: 'Cleaning supplies' },
      { kind: 'teslim', amount: 30_000, description: '', recipient: 'Banka' },
    ],
    companyCardExpenses: [{ amount: 1_500, description: 'Printer paper' }],
    ikram: [{ posName: 'Bath towel', qty: 1.5, kind: 'zayi', reason: 'Damaged' }, { posName: 'Candle', qty: 1, kind: 'ikram' }],
    iadeler: { count: 1, total: 2_400, cash: 400, payments: [{ name: 'Cash', amount: 400 }, { name: 'M-Pesa', amount: 2_000 }], vat: [{ rate: 16, code: 'B', base: 2_069, vat: 331 }] },
  };
  const turler = [{ ad: 'Cash', tutar: 31_900 }, { ad: 'Card', tutar: 40_000 }, { ad: 'M-Pesa', tutar: 12_600 }, { ad: 'Voucher', tutar: 0 }];
  const metin = (p: GunSonuPaketi, o: Partial<Parameters<typeof kasaRaporuGirdisi>[1]> = {}) =>
    kes(() => {
      const g = kasaRaporuGirdisi(p, { isletme: 'Madame Coco', by: 'Jane', branchName: 'Links Road', dil: 'en', odemeler: turler, ...o });
      return kasaRaporuMetni(g.rapor, g.meta, 'en');
    });
  const TURKCE = /[çğıöşüÇĞİÖŞÜâ]|(?<![\p{L}\d])(?:kasa|gün|ciro|tutar|kime|banka|nakit|kart|teslim|harcama|ikram|zayi|toplam|devir|fazla|eksik|az|neden|diğer)(?![\p{L}\d:])/iu;

  it('altın metin: İngilizce, tam şilin, M-Pesa ve Card kendi adıyla, Banka "Bank"; Türkçe sözcük yok', () => {
    const dolu = metin(paket, { onceki: '2026-12-20', sonraki: { date: '2026-12-22', opening: 5_500 } });
    expect(dolu).toBe(goldenEn.magaza);
    expect(metin({ ...paket, z: { ...paket.z, countedCash: null, openingReason: null, expectedOpening: null, openingDiff: null, closeNote: null, offRevenue: 0, discounts: 0, cashIn: 0 }, cashMoves: [], companyCardExpenses: [], ikram: [], iadeler: null })).toBe(goldenEn.sayimsiz);
    for (const t of Object.values(goldenEn)) expect(TURKCE.exec(t)?.[0] ?? null).toBeNull();
    expect(dolu).toContain('• M-Pesa: KES\u00a012,600');
    expect(dolu).not.toContain('Other');
  });

  it('türlerin dökümü Z alanlarıyla tutmuyorsa (eski Z) Z alanları yazılır; sitede ödenen pay "Online" satırıdır', () => {
    expect(metin(paket, { odemeler: [{ ad: 'Cash', tutar: 1 }] })).toContain('• Cash: KES\u00a031,900\n• Card: KES\u00a040,000\n• Other: KES\u00a012,600');
    expect(metin(paket, { odemeler: null })).toContain('• Other: KES\u00a012,600');
    expect(metin({ ...paket, z: { ...paket.z, online: 900 } })).toContain('• M-Pesa: KES\u00a012,600\n• Online: KES\u00a0900');
  });

  it('bütün whatsapp anahtarlarının İngilizcesi var ve Türkçe değil; yer tutucular aynı', () => {
    const anahtarlar = (Object.keys(tr) as (keyof typeof tr)[]).filter((k) => k.startsWith('whatsapp.'));
    expect(anahtarlar.length).toBeGreaterThan(50);
    const yer = (s: string) => [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();
    for (const k of anahtarlar) {
      expect([k, yer(en[k] ?? '')]).toEqual([k, yer(tr[k])]);
      expect([k, TURKCE.exec((en[k] ?? '').replace(/\{\w+\}/g, ''))?.[0] ?? null]).toEqual([k, null]);
    }
  });
});
