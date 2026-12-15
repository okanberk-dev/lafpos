import { and, eq, isNull } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { paraAyarla } from '@shared/money';
import { basePosName, normalizePosName, posNameKey, posNameOf, posNamesOf, soldPosName } from '@shared/pos-name';
import { ulkeBuyukHarf } from '@shared/profil';
import type { OrderDTO } from '@shared/types';
import { vergiAyarla } from '@shared/vergi';
import { type Harness, startApp } from './harness';

/**
 * POS adının büyük harfi şubenin ülkesinden (sahip, 15 Aralık 2026; docs/03-ENTEGRASYON.md §3.1): Türkiye kasasında çıktı
 * bayt bayt aynı (Türkçe kural, "i" → "İ"), Kenya kasasında İngilizce kural ("Pillow" → "PILLOW", "pide" → "PIDE"). Ülke
 * verilmeyen çağrı Türkiye'nin kuralıyla. Çakışma anahtarı (`posNameKey`) ülkeden bağımsız; satışta dondurulan ad yeniden
 * yazılmaz; aynı gün iki yazım (sürüm gün ortasında değişirse) panele tek satır gider. Türkiye'nin gün gövdesi ayrıca altın
 * dosyayla bağlı (tests/lafmaliyet-gun.test.ts: "BROWNİE", "CAPPUCCİNO MEDIUM", "TİRAMİSU" değişmeden geçer)
 */

const suffix = { M: 'MEDIUM', L: 'LARGE', TEK: '' };
const tek = (name: string, posName: string | null = null) => ({ name, posName, priceL: null });
const iki = (name: string, posName: string | null = null) => ({ name, posName, priceL: 21000 });

/** Override'ın sadeleştirmesi (büyük harf yok): `trim` + boşlukları teke indirme */
const sade = (s: string) => s.trim().replace(/\s+/g, ' ');

/** Türkçe, İngilizce ve karışık adlar (Türkiye'nin ve Kenya'nın kasasından); I / İ / ı / i ve birleşik nokta dahil */
const ADLAR = ['çay', 'ıhlamur', 'istanbul simidi', 'Latte', 'iced latte', 'Pillow', 'pide', 'Şiş köfte', 'Gözleme  ', '  Türk kahvesi', 'Iced Tea', 'İzmir boyoz', 'kilim', 'Duvet cover 200x220', 'i̇ki nokta', "Chef's kiss", 'Su (pet)', 'Brownie', 'TİRAMİSU', 'ice'];

/**
 * Değişiklikten önceki kodun (0.58.0'daki `shared/pos-name.ts`) Türkiye çıktısı, o kod koşturularak üretilip donduruldu,
 * elle yazılmadı: [ad, tek boy, iki boylunun M'si, L'si]. Eski kodda `normalizePosName(null, ad)`, `basePosName` ve adı
 * dondurulmamış kalemin `soldPosName`'i de bu adları veriyordu. ADLAR'ın hepsi ve uç durumlar (yalnız boşluk, ß, ﬁ bağlı
 * harfi, Yunanca, emoji, tek başına i / ı / I / İ). Yeni koddan yeniden üretilmez: Türkiye kasasının adı değişirse düşmeli
 */
const ESKI_CIKTI: [ad: string, tekBoy: string, m: string, l: string][] = [
  ['çay', 'ÇAY', 'ÇAY MEDIUM', 'ÇAY LARGE'],
  ['ıhlamur', 'IHLAMUR', 'IHLAMUR MEDIUM', 'IHLAMUR LARGE'],
  ['istanbul simidi', 'İSTANBUL SİMİDİ', 'İSTANBUL SİMİDİ MEDIUM', 'İSTANBUL SİMİDİ LARGE'],
  ['Latte', 'LATTE', 'LATTE MEDIUM', 'LATTE LARGE'],
  ['iced latte', 'İCED LATTE', 'İCED LATTE MEDIUM', 'İCED LATTE LARGE'],
  ['Pillow', 'PİLLOW', 'PİLLOW MEDIUM', 'PİLLOW LARGE'],
  ['pide', 'PİDE', 'PİDE MEDIUM', 'PİDE LARGE'],
  ['Şiş köfte', 'ŞİŞ KÖFTE', 'ŞİŞ KÖFTE MEDIUM', 'ŞİŞ KÖFTE LARGE'],
  ['Gözleme  ', 'GÖZLEME', 'GÖZLEME MEDIUM', 'GÖZLEME LARGE'],
  ['  Türk kahvesi', 'TÜRK KAHVESİ', 'TÜRK KAHVESİ MEDIUM', 'TÜRK KAHVESİ LARGE'],
  ['Iced Tea', 'ICED TEA', 'ICED TEA MEDIUM', 'ICED TEA LARGE'],
  ['İzmir boyoz', 'İZMİR BOYOZ', 'İZMİR BOYOZ MEDIUM', 'İZMİR BOYOZ LARGE'],
  ['kilim', 'KİLİM', 'KİLİM MEDIUM', 'KİLİM LARGE'],
  ['Duvet cover 200x220', 'DUVET COVER 200X220', 'DUVET COVER 200X220 MEDIUM', 'DUVET COVER 200X220 LARGE'],
  ['i̇ki nokta', 'İ̇Kİ NOKTA', 'İ̇Kİ NOKTA MEDIUM', 'İ̇Kİ NOKTA LARGE'],
  ["Chef's kiss", "CHEF'S KİSS", "CHEF'S KİSS MEDIUM", "CHEF'S KİSS LARGE"],
  ['Su (pet)', 'SU (PET)', 'SU (PET) MEDIUM', 'SU (PET) LARGE'],
  ['Brownie', 'BROWNİE', 'BROWNİE MEDIUM', 'BROWNİE LARGE'],
  ['TİRAMİSU', 'TİRAMİSU', 'TİRAMİSU MEDIUM', 'TİRAMİSU LARGE'],
  ['ice', 'İCE', 'İCE MEDIUM', 'İCE LARGE'],
  ['   ', 'ADSIZ ÜRÜN', 'ADSIZ ÜRÜN MEDIUM', 'ADSIZ ÜRÜN LARGE'],
  ['Straße', 'STRASSE', 'STRASSE MEDIUM', 'STRASSE LARGE'],
  ['ﬁle', 'FILE', 'FILE MEDIUM', 'FILE LARGE'],
  ['Ωmega', 'ΩMEGA', 'ΩMEGA MEDIUM', 'ΩMEGA LARGE'],
  ['☕ kahve', '☕ KAHVE', '☕ KAHVE MEDIUM', '☕ KAHVE LARGE'],
  ['i', 'İ', 'İ MEDIUM', 'İ LARGE'],
  ['ı', 'I', 'I MEDIUM', 'I LARGE'],
  ['I', 'I', 'I MEDIUM', 'I LARGE'],
  ['İ', 'İ', 'İ MEDIUM', 'İ LARGE'],
];

describe('ülkenin büyük harf kuralı (shared/profil.ts ulkeBuyukHarf)', () => {
  it('Türkiye "i" → "İ", Kenya "i" → "I"; ülke verilmezse Türkiye', () => {
    expect(ulkeBuyukHarf('pillow', 'TR')).toBe('PİLLOW');
    expect(ulkeBuyukHarf('pillow')).toBe('PİLLOW');
    expect(ulkeBuyukHarf('pillow', 'KE')).toBe('PILLOW');
    // Türkçe harfler iki kuralda da büyür; yalnız noktalı / noktasız i ayrılır
    expect(ulkeBuyukHarf('çay ıhlamur', 'KE')).toBe('ÇAY IHLAMUR');
    expect(ulkeBuyukHarf('çay ıhlamur', 'TR')).toBe('ÇAY IHLAMUR');
  });
});

describe('Türkiye: POS adı bayt bayt aynı', () => {
  it('Türkçe adlar: ülke verilmese de "TR" verilse de bugünkü çıktı', () => {
    for (const ulke of [undefined, 'TR'] as const) {
      expect(posNameOf(tek('çay'), 'TEK', suffix, ulke)).toBe('ÇAY');
      expect(posNameOf(tek('ıhlamur'), 'TEK', suffix, ulke)).toBe('IHLAMUR');
      expect(posNameOf(tek('istanbul simidi'), 'TEK', suffix, ulke)).toBe('İSTANBUL SİMİDİ');
      expect(posNameOf(tek('  Türk   kahvesi '), 'TEK', suffix, ulke)).toBe('TÜRK KAHVESİ');
      // İki boylu ürün ve boy eki (ek ayardan geldiği gibi eklenir, büyütülmez)
      expect(posNameOf(iki('çay'), 'M', suffix, ulke)).toBe('ÇAY MEDIUM');
      expect(posNameOf(iki('iced latte'), 'L', suffix, ulke)).toBe('İCED LATTE LARGE');
      expect(posNameOf(iki('Latte'), 'M', { M: 'orta', L: 'büyük', TEK: '' }, ulke)).toBe('LATTE orta');
      // Override olduğu gibi; iki boyluda taban ad, boy eki ikinci kez eklenmez
      expect(posNameOf(tek('Su', '  su   (pet) '), 'TEK', suffix, ulke)).toBe('su (pet)');
      expect(posNameOf(iki('Latte', 'LATTE  medium'), 'L', suffix, ulke)).toBe('LATTE LARGE');
      expect(posNameOf(iki('İzmir boyoz', 'boyoz'), 'M', suffix, ulke)).toBe('boyoz MEDIUM');
      // Boş ya da yalnız boşluk override yok sayılır; yedek ad Türkçe büyür
      expect(posNameOf(tek('Karaoke odası', '   '), 'TEK', suffix, ulke)).toBe('KARAOKE ODASI');
      expect(normalizePosName('', 'istanbul simidi', ulke)).toBe('İSTANBUL SİMİDİ');
      expect(normalizePosName('  ', '  ', ulke)).toBe('ADSIZ ÜRÜN');
      expect(basePosName(iki('iced latte'), suffix, ulke)).toBe('İCED LATTE');
      expect(posNamesOf(iki('istanbul simidi'), suffix, ulke)).toEqual([
        { size: 'M', name: 'İSTANBUL SİMİDİ MEDIUM' },
        { size: 'L', name: 'İSTANBUL SİMİDİ LARGE' },
      ]);
    }
  });

  it('bütün adlar ve boylar: Türkiye çıktısı değişiklikten önceki kodun dondurulmuş çıktısıyla aynı (ülkesiz çağrı da)', () => {
    expect(ESKI_CIKTI.map(([ad]) => ad)).toEqual(expect.arrayContaining(ADLAR));
    for (const [ad, adTek, adM, adL] of ESKI_CIKTI) {
      for (const ulke of [undefined, 'TR'] as const) {
        const m = `${JSON.stringify(ad)} (${ulke ?? 'ülkesiz'})`;
        expect(posNameOf(tek(ad), 'TEK', suffix, ulke), m).toBe(adTek);
        expect(posNameOf(iki(ad), 'M', suffix, ulke), m).toBe(adM);
        expect(posNameOf(iki(ad), 'L', suffix, ulke), m).toBe(adL);
        expect(normalizePosName(null, ad, ulke), m).toBe(adTek);
        expect(basePosName(tek(ad), suffix, ulke), m).toBe(adTek);
        expect(basePosName(iki(ad), suffix, ulke), m).toBe(adTek);
        expect(posNamesOf(tek(ad), suffix, ulke), m).toEqual([{ size: 'TEK', name: adTek }]);
        expect(posNamesOf(iki(ad), suffix, ulke), m).toEqual([
          { size: 'M', name: adM },
          { size: 'L', name: adL },
        ]);
      }
      // Adı dondurulmamış kalemin yedeği ülke almaz, Türkiye'nin kuralıyla
      expect(soldPosName(null, ad, 'TEK', suffix), ad).toBe(adTek);
      expect(soldPosName(null, ad, 'M', suffix), ad).toBe(adM);
      expect(soldPosName(null, ad, 'L', suffix), ad).toBe(adL);
    }
  });

  it("override'lı ürün: ad yazıldığı gibi (büyük harf yok), iki boyluda boy ekiyle; iki boylunun taban adı override'sız", () => {
    for (const ad of ADLAR) {
      for (const ulke of [undefined, 'TR'] as const) {
        const m = `${JSON.stringify(ad)} (${ulke ?? 'ülkesiz'})`;
        expect(posNameOf(tek(ad, ad), 'TEK', suffix, ulke), m).toBe(sade(ad));
        expect(posNameOf(iki(ad, ad), 'M', suffix, ulke), m).toBe(`${sade(ad)} MEDIUM`);
        expect(posNameOf(iki(ad, ad), 'L', suffix, ulke), m).toBe(`${sade(ad)} LARGE`);
        expect(basePosName(tek(ad, ad), suffix, ulke), m).toBe(sade(ad));
        // Eski kodda da iki boylunun taban adı override'a bakmıyordu (adın büyük harfi)
        expect(basePosName(iki(ad, ad), suffix, ulke), m).toBe(ESKI_CIKTI.find(([a]) => a === ad)![1]);
        expect(posNamesOf(iki(ad, `${ad} medium`), suffix, ulke), m).toEqual([
          { size: 'M', name: `${sade(ad)} MEDIUM` },
          { size: 'L', name: `${sade(ad)} LARGE` },
        ]);
      }
    }
  });
});

describe('Kenya: POS adı İngilizce kuralla', () => {
  it('"Pillow" → "PILLOW", "pide" → "PIDE"; iki boylu ürün, boy eki, yedek ad, taban ad', () => {
    expect(posNameOf(tek('Pillow'), 'TEK', suffix, 'KE')).toBe('PILLOW');
    expect(posNameOf(tek('pide'), 'TEK', suffix, 'KE')).toBe('PIDE');
    expect(posNameOf(tek('  Duvet   cover 200x220 '), 'TEK', suffix, 'KE')).toBe('DUVET COVER 200X220');
    expect(posNameOf(iki('iced latte'), 'M', suffix, 'KE')).toBe('ICED LATTE MEDIUM');
    expect(posNameOf(iki('iced latte'), 'L', suffix, 'KE')).toBe('ICED LATTE LARGE');
    expect(normalizePosName('', 'pillow', 'KE')).toBe('PILLOW');
    expect(basePosName(iki('iced latte'), suffix, 'KE')).toBe('ICED LATTE');
    expect(basePosName(tek('Pillow'), suffix, 'KE')).toBe('PILLOW');
    expect(posNamesOf(iki('kilim'), suffix, 'KE')).toEqual([
      { size: 'M', name: 'KILIM MEDIUM' },
      { size: 'L', name: 'KILIM LARGE' },
    ]);
    // Override Kenya'da da olduğu gibi (büyük harfe çevrilmez; yazanın yazımı)
    expect(posNameOf(tek('Pillow', 'Pillow case'), 'TEK', suffix, 'KE')).toBe('Pillow case');
    expect(posNameOf(iki('Latte', 'LATTE medium'), 'L', suffix, 'KE')).toBe('LATTE LARGE');
    // Kenya çıktısında noktalı İ yok (adın kendisinde yoksa)
    for (const ad of ADLAR.filter((a) => !a.includes('İ'))) expect(posNameOf(tek(ad), 'TEK', suffix, 'KE'), ad).not.toMatch(/İ/);
  });
});

describe('çakışma anahtarı (posNameKey) ülkeden bağımsız ve değişmedi', () => {
  it('Kenya\'da "Pillow", "PİLLOW" ve "PILLOW" aynı anahtar; anahtarın kendisi bugünkü gibi', () => {
    expect(posNameKey('Pillow')).toBe('PILLOW');
    expect(posNameKey('PİLLOW')).toBe('PILLOW');
    expect(posNameKey('PILLOW')).toBe('PILLOW');
    expect(posNameKey(posNameOf(tek('Pillow'), 'TEK', suffix, 'KE'))).toBe(posNameKey(posNameOf(tek('Pillow'), 'TEK', suffix, 'TR')));
    // Anahtar lafmaliyet'in posMatchKey'iyle aynı sadeleştirme: Türkçe harfler korunur, I / İ ve kesme işareti birleşir
    expect(posNameKey('istanbul simidi')).toBe('ISTANBUL SIMIDI');
    expect(posNameKey('  çay   MEDIUM')).toBe('ÇAY MEDIUM');
    expect(posNameKey('ıhlamur')).toBe('IHLAMUR');
    expect(posNameKey('Chef’s kiss')).toBe("CHEF'S KISS");
  });

  it('her ad ve boyda iki ülkenin adı aynı anahtarı verir (satır anahtarı ve yönetimin çakışma denetimi kaymaz)', () => {
    for (const ad of ADLAR) {
      expect(posNameKey(posNameOf(tek(ad), 'TEK', suffix, 'KE')), ad).toBe(posNameKey(posNameOf(tek(ad), 'TEK', suffix, 'TR')));
      for (const size of ['M', 'L'] as const) expect(posNameKey(posNameOf(iki(ad), size, suffix, 'KE')), ad).toBe(posNameKey(posNameOf(iki(ad), size, suffix, 'TR')));
    }
  });
});

describe('satılmış kalemin adı (soldPosName) yeniden yazılmaz', () => {
  it('dondurulan "PİLLOW" de "PILLOW" da aynen gider; adsız kalemin yedeği bugünkü gibi', () => {
    expect(soldPosName('PİLLOW', 'Pillow', 'TEK', suffix)).toBe('PİLLOW');
    expect(soldPosName('PILLOW', 'Pillow', 'TEK', suffix)).toBe('PILLOW');
    expect(soldPosName('İCED LATTE MEDIUM', 'iced latte', 'M', suffix)).toBe('İCED LATTE MEDIUM');
    expect(soldPosName(null, 'istanbul simidi', 'TEK', suffix)).toBe('İSTANBUL SİMİDİ');
  });
});

// ─── Kasa sunucusu: Türkiye kasası, sonra Kenya profili ─────────────────────────────────────────────────────────

const KE_PROFIL = { v: 1, ulke: 'KE', isTuru: 'kafe', paraBirimi: 'KES', yerel: 'en-KE', kesir: 0, dil: 'en', vergi: { varsayilan: 'B', kodlar: [{ kod: 'B', oran: 16 }] }, ozellikler: [] };

describe('kasa sunucusu: kalemin POS adı şubenin ülkesinden', () => {
  let h: Harness;
  let pillowId = '';
  let mod: {
    db: typeof import('../server/db/client').db;
    schema: typeof import('../server/db/client').schema;
    buildDayPayload: typeof import('../server/sync/lafmaliyet').buildDayPayload;
    yerelUrunler: typeof import('../server/sync/yerel-urunler').yerelUrunler;
  };
  beforeAll(async () => {
    h = await startApp();
    const client = await import('../server/db/client');
    mod = { db: client.db, schema: client.schema, buildDayPayload: (await import('../server/sync/lafmaliyet')).buildDayPayload, yerelUrunler: (await import('../server/sync/yerel-urunler')).yerelUrunler };
  });
  afterAll(() => {
    paraAyarla(null);
    vergiAyarla(null);
    h.cleanup();
  });

  const nakit = () => h.boot.paymentMethods.find((m) => m.name === 'Nakit')!;
  const kategori = () => h.boot.categories[0]!.id;
  const urunEkle = async (name: string, price: number, kdvRate: number, priceL?: number) =>
    (await h.ok<{ id: string }>('patron', 'POST', '/admin/products', { categoryId: kategori(), name, price, kdvRate, ...(priceL ? { priceL } : {}) })).id;
  const sat = async (items: { productId: string; size?: 'M' | 'L' }[]) => {
    const o = await h.ok<OrderDTO>('kasa', 'POST', '/orders', { type: 'tezgah' });
    return h.ok<OrderDTO>('kasa', 'POST', `/orders/${o.id}/items`, { items: items.map((i) => ({ ...i, qty: 1 })) });
  };
  const ode = (o: OrderDTO) => h.ok('kasa', 'POST', `/orders/${o.id}/payments`, { methodId: nakit().id, amount: o.total - o.paid });
  const kalemAdi = (itemId: string) => mod.db.select({ posName: mod.schema.orderItems.posName }).from(mod.schema.orderItems).where(eq(mod.schema.orderItems.id, itemId)).get()!.posName;
  const acikGun = () => mod.db.select().from(mod.schema.businessDays).where(isNull(mod.schema.businessDays.closedAt)).get()!;
  const urunAdi = (id: string) => mod.db.select({ posName: mod.schema.products.posName }).from(mod.schema.products).where(eq(mod.schema.products.id, id)).get()!.posName;

  it('Türkiye kasası (profil yok): Türkçe adlar bugünkü gibi donar; ürün adı değişince sabitlenen ad Türkçe kuralla', async () => {
    await h.ok('kasa', 'POST', '/cash/day/open', { openingCash: 10000 });
    const simit = await urunEkle('istanbul simidi', 3000, 10);
    const ihlamur = await urunEkle('ıhlamur', 9000, 10);
    const cay = await urunEkle('çay', 2000, 10, 3000);
    const o = await sat([{ productId: simit }, { productId: ihlamur }, { productId: cay, size: 'M' }, { productId: cay, size: 'L' }]);
    expect(o.items.map((i) => kalemAdi(i.id))).toEqual(['İSTANBUL SİMİDİ', 'IHLAMUR', 'ÇAY MEDIUM', 'ÇAY LARGE']);
    await ode(o);
    expect(mod.yerelUrunler().find((u) => u.id === simit)!.posNames).toEqual(['İSTANBUL SİMİDİ']);
    // Ad değişince eski etkin ad sabitlenir (server/routes/admin.ts): Türkiye'de bugünkü "İSTANBUL SİMİDİ"
    await h.ok('patron', 'PATCH', `/admin/products/${simit}`, { name: 'İstanbul simidi (susamlı)' });
    expect(urunAdi(simit)).toBe('İSTANBUL SİMİDİ');
    await h.ok('mudur', 'POST', '/cash/day/close', { countedCash: null });
  });

  it('Kenya profili: yeni kalem "PILLOW", "PIDE", "ICED LATTE MEDIUM"; yerel ürün listesi ve sabitlenen ad da', async () => {
    const { profilHaber } = await import('../server/sync/panel-profil');
    expect(profilHaber(KE_PROFIL)).toBe('uygulandi');
    // Bugünün deneme günü yeniden açılır (aynı gün ikinci açılış reddedilir; tests/para-bicimi.test.ts gibi)
    const kapali = mod.db.select().from(mod.schema.businessDays).where(eq(mod.schema.businessDays.trainingDay, true)).all().find((d) => d.closedAt)!;
    mod.db.update(mod.schema.businessDays).set({ closedAt: null }).where(eq(mod.schema.businessDays.id, kapali.id)).run();
    const pillow = await urunEkle('Pillow', 52600, 16);
    pillowId = pillow;
    const pide = await urunEkle('pide', 30000, 16);
    const latte = await urunEkle('iced latte', 40000, 16, 50000);
    const o = await sat([{ productId: pillow }, { productId: pide }, { productId: latte, size: 'M' }]);
    expect(o.items.map((i) => kalemAdi(i.id))).toEqual(['PILLOW', 'PIDE', 'ICED LATTE MEDIUM']);
    await ode(o);
    expect(mod.yerelUrunler().find((u) => u.id === pillow)!.posNames).toEqual(['PILLOW']);
    expect(mod.yerelUrunler().find((u) => u.id === latte)!.posNames).toEqual(['ICED LATTE MEDIUM', 'ICED LATTE LARGE']);
    // Ad değişince sabitlenen ad kasanın yazdığıyla aynı ("PILLOW"; noktalı İ değil)
    await h.ok('patron', 'PATCH', `/admin/products/${pide}`, { name: 'Pide (cheese)' });
    expect(urunAdi(pide)).toBe('PIDE');
    // Türkiye döneminin dondurulmuş adları yerinde (geçmiş kalem yeniden yazılmaz)
    const eskiler = mod.db.select({ posName: mod.schema.orderItems.posName }).from(mod.schema.orderItems).all().map((i) => i.posName);
    expect(eskiler).toEqual(expect.arrayContaining(['İSTANBUL SİMİDİ', 'IHLAMUR', 'ÇAY MEDIUM', 'ÇAY LARGE']));
  });

  it('aynı gün iki yazım ("PİLLOW" eski sürümden, "PILLOW" yeni): panele tek satır; ikram ve iptal aynı adla; donmuş ad değişmez', async () => {
    const { db, schema } = mod;
    const day = acikGun();
    const id = pillowId;
    // Gün ortasında kurulan sürümden önce satılmış kalem: 0.58.0 Kenya'da da Türkçe kuralla "PİLLOW" yazıyordu
    const once = await sat([{ productId: id }]);
    db.update(schema.orderItems).set({ posName: 'PİLLOW' }).where(eq(schema.orderItems.id, once.items[0]!.id)).run();
    await ode(once);
    // Yeni sürümle: satış, ikram ve iptal
    let sonra = await sat([{ productId: id }, { productId: id }, { productId: id }]);
    const [satis, ikram, iptal] = sonra.items;
    expect([satis, ikram, iptal].map((i) => kalemAdi(i!.id))).toEqual(['PILLOW', 'PILLOW', 'PILLOW']);
    sonra = await h.ok<OrderDTO>('mudur', 'POST', `/orders/${sonra.id}/items/${ikram!.id}/comp`, { reason: 'Müşteri memnuniyeti' });
    sonra = await h.ok<OrderDTO>('mudur', 'POST', `/orders/${sonra.id}/items/${iptal!.id}/void`, { reason: 'Yanlış okutma' });
    await ode(sonra);

    const payload = mod.buildDayPayload(day.id) as unknown as { lines: { posName: string; qty: number }[]; ikram: { posName: string }[]; iptal: { posName: string }[] };
    const pillowSatirlari = payload.lines.filter((l) => posNameKey(l.posName) === 'PILLOW');
    expect(pillowSatirlari).toHaveLength(1);
    // Günün iki satışı (eski yazımlı ve yeni yazımlı) tek satırda; ad yazımlardan biri (panel I / İ farkını yok sayar)
    expect(pillowSatirlari[0]!.qty).toBe(3);
    expect(['PİLLOW', 'PILLOW']).toContain(pillowSatirlari[0]!.posName);
    // Panelin kuralı: günde bir ada bir satır (tam adla ve anahtarla)
    expect(new Set(payload.lines.map((l) => l.posName)).size).toBe(payload.lines.length);
    expect(new Set(payload.lines.map((l) => posNameKey(l.posName))).size).toBe(payload.lines.length);
    // İkram ve iptal satırın adını taşır (lafmaliyet "satırla aynı ad")
    expect(payload.ikram.filter((r) => posNameKey(r.posName) === 'PILLOW').map((r) => r.posName)).toEqual([pillowSatirlari[0]!.posName]);
    expect(payload.iptal.filter((r) => posNameKey(r.posName) === 'PILLOW').map((r) => r.posName)).toEqual([pillowSatirlari[0]!.posName]);
    // Donmuş adlar gün paketi kurulunca yeniden yazılmadı
    expect(kalemAdi(once.items[0]!.id)).toBe('PİLLOW');
    expect(kalemAdi(satis!.id)).toBe('PILLOW');
    const pillowKalemleri = db
      .select({ posName: schema.orderItems.posName })
      .from(schema.orderItems)
      .where(and(eq(schema.orderItems.productId, id), eq(schema.orderItems.voided, false)))
      .all()
      .map((i) => i.posName);
    expect(pillowKalemleri.sort()).toEqual(['PILLOW', 'PILLOW', 'PILLOW', 'PİLLOW'].sort());
  });
});
