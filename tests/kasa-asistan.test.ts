import { randomBytes } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { adaGore, boyOku, KASA_ARAC_ADLARI, KASA_ARACLARI, KASA_SISTEM_ISTEMI, kalemleriOku, odemeTuruBul, verilenOku } from '@shared/kasa-asistan';
import { en, tr } from '@shared/dil';
import { tl } from '@shared/money';
import { PHONE_MEAL_TITLE, type PayConfirm } from '@shared/odeme-onay';
import type { BootstrapDTO, OrderDTO } from '@shared/types';
import { adisyonHedefi, type AsistanOrtami, aracCalistir, kalemiCoz } from '../src/lib/kasa-asistan';
import { type Harness, startApp } from './harness';

/**
 * Kasa içi asistan (KEL-4; docs/ASISTAN-SES.md "Kasa içi asistan"): araç tanımları ve ad eşleme saf; araçlar gerçek kasa
 * sunucusuyla (geçici veritabanı) çalışır. Asıl söz: "1 latte kredi kartı" tezgâh satışını açar ve ödemeyi alır; ad,
 * boy, seçenek ya da ödeme türü tutmazsa HİÇBİR istek gitmez; ödeme ödeme penceresinin yolundan (onay, yazarkasa).
 */

describe('araç tanımları ve ad eşleme (saf)', () => {
  it('araç adları tekil, zorunlu alanlar tanımlı, dizi parametrelerin öğesi var; istemde işletme adı gömülü değil', () => {
    expect(new Set(KASA_ARAC_ADLARI).size).toBe(KASA_ARACLARI.length);
    for (const a of KASA_ARACLARI) {
      expect(a.type).toBe('client');
      expect(a.expects_response).toBe(true);
      for (const r of a.parameters.required) expect(Object.keys(a.parameters.properties)).toContain(r);
      for (const p of Object.values(a.parameters.properties)) if (p.type === 'array') expect(p.items).toBeTruthy();
    }
    expect(KASA_ARAC_ADLARI).toEqual(expect.arrayContaining(['kasa_satis_yap', 'kasa_adisyonu_ode', 'kasa_adisyona_ekle', 'kasa_urun_ara', 'kasa_tukendi']));
    expect(KASA_SISTEM_ISTEMI).toContain('{{isletme}}');
    expect(KASA_SISTEM_ISTEMI).not.toMatch(/affogato|tuzla|marina/i);
    // Satış ve ödeme ödeme türü olmadan çağrılmaz (ajan sorar)
    for (const ad of ['kasa_satis_yap', 'kasa_adisyonu_ode']) expect(KASA_ARACLARI.find((a) => a.name === ad)!.parameters.required).toContain('odeme_turu');
  });

  it('ad: birebir önce, sonra sözcük başı; birden çoksa adaylar', () => {
    const l = [
      { id: '1', adlar: ['Latte'] },
      { id: '2', adlar: ['Buzlu Latte'] },
      { id: '3', adlar: ['Türk Kahvesi', 'Türk kahvesi'] },
    ];
    expect(adaGore(l, 'LATTE').tek?.id).toBe('1');
    expect(adaGore(l, 'buzlu lat').tek?.id).toBe('2');
    expect(adaGore(l, 'turk').tek?.id).toBe('3');
    expect(adaGore(l, 'lat').adaylar).toEqual(['Latte', 'Buzlu Latte']);
    // Sözcüğün ortası tutmaz
    expect(adaGore(l, 'atte')).toEqual({ tek: null, adaylar: [] });
    expect(adaGore(l, '  ')).toEqual({ tek: null, adaylar: [] });
  });

  it('satırlar: adet 1-20, en çok 10 satır, boş ad yok; denetim karakterleri atılır', () => {
    expect(kalemleriOku([{ urun: 'latte' }])).toEqual({ kalemler: [{ urun: 'latte', adet: 1, boy: null, secenekler: [], not: null }] });
    expect(kalemleriOku([{ urun: 'la\u0007tte', adet: 2, boy: 'büyük', secenekler: ['yulaf', 3], not: 'sıcak' }])).toEqual({
      kalemler: [{ urun: 'la tte', adet: 2, boy: 'büyük', secenekler: ['yulaf'], not: 'sıcak' }],
    });
    expect(kalemleriOku([])).toEqual({ hata: 'Ürün söylenmedi' });
    expect(kalemleriOku('latte')).toEqual({ hata: 'Ürün söylenmedi' });
    expect(kalemleriOku([{ urun: 'latte', adet: 21 }])).toHaveProperty('hata');
    expect(kalemleriOku([{ urun: 'latte', adet: 1.5 }])).toHaveProperty('hata');
    expect(kalemleriOku([{ urun: 'latte', adet: 0 }])).toHaveProperty('hata');
    expect(kalemleriOku(Array.from({ length: 11 }, () => ({ urun: 'latte', adet: 1 })))).toHaveProperty('hata');
    expect(kalemleriOku([{ adet: 1 }])).toEqual({ hata: 'Ürün adı boş' });
  });

  it('boy: küçük/orta → M, büyük → L, kasanın boy adları da; anlaşılmayan null', () => {
    const ad = { M: 'Medium', L: 'Large' };
    expect(boyOku('Küçük', ad)).toBe('M');
    expect(boyOku('orta', ad)).toBe('M');
    expect(boyOku('BÜYÜK', ad)).toBe('L');
    expect(boyOku('large', ad)).toBe('L');
    expect(boyOku('dev', ad)).toBeNull();
  });

  it('ödeme türü: "kredi kartı" tek kart türüne; yemek kartı birden çoksa adaylar; online, açık hesap ve mobil para alınmaz', () => {
    const turler = [
      { id: 'n', name: 'Nakit', kind: 'nakit' },
      { id: 'k', name: 'Kredi kartı', kind: 'kart' },
      { id: 'p', name: 'Pluxee', kind: 'yemek' },
      { id: 'm', name: 'Multinet', kind: 'yemek' },
      { id: 'o', name: 'Online', kind: 'online' },
      { id: 'c', name: 'Veresiye', kind: 'cari' },
    ];
    expect(odemeTuruBul('kredi kartı', turler).tek?.id).toBe('k');
    expect(odemeTuruBul('kartla', turler).tek?.id).toBe('k');
    expect(odemeTuruBul('nakit', turler).tek?.id).toBe('n');
    expect(odemeTuruBul('peşin', turler).tek?.id).toBe('n');
    expect(odemeTuruBul('multinet', turler).tek?.id).toBe('m');
    expect(odemeTuruBul('yemek kartı', turler)).toEqual({ tek: null, adaylar: ['Pluxee', 'Multinet'] });
    expect(odemeTuruBul('Veresiye', turler)).toMatchObject({ tek: null, neden: expect.stringContaining('ödeme ekranından') });
    expect(odemeTuruBul('online', turler).tek).toBeNull();
    // Kasada iki kart türü varsa adı söze uyan
    const iki = [...turler, { id: 'b', name: 'Banka kartı', kind: 'kart' }];
    expect(odemeTuruBul('kredi kartı', iki).tek?.id).toBe('k');
    expect(odemeTuruBul('kart', iki).adaylar).toEqual(['Kredi kartı', 'Banka kartı']);
  });

  it('verilen para kuruşa: "200" → 20000, 150.5 → 15050; boş ya da sıfır null', () => {
    expect(verilenOku('200')).toBe(20000);
    expect(verilenOku(150.5)).toBe(15050);
    expect(verilenOku('1.234,50')).toBe(123450);
    expect(verilenOku('')).toBeNull();
    expect(verilenOku(0)).toBeNull();
    expect(verilenOku('yüz')).toBeNull();
  });

  it('asistan metinlerinin İngilizcesi var, yer tutucular aynı', () => {
    const anahtarlar = Object.keys(tr).filter((k) => k.startsWith('asistan.'));
    expect(anahtarlar.length).toBeGreaterThan(20);
    for (const k of anahtarlar) expect(en[k as keyof typeof en], k).toBeTruthy();
  });
});

// ─── Kasanın uçlarıyla ───────────────────────────────────────────────────────

let h: Harness;
const P2 = 'p-asistan-latte';
const P1 = 'p-asistan-kahve';
const SUT = 'g-asistan-sut';
const TAT = 'g-asistan-tat';
const [NORMAL, YULAF, SADE, TATLI] = ['i-asistan-normal', 'i-asistan-yulaf', 'i-asistan-sade', 'i-asistan-tatli'];

class HataYaniti extends Error {
  constructor(
    readonly code: string | null,
    m: string,
  ) {
    super(m);
  }
}

beforeAll(async () => {
  h = await startApp();
  await h.ok('kasa', 'POST', '/cash/day/open', { openingCash: 0 });
  const { db, schema } = await import('../server/db/client');
  const category = db.select().from(schema.categories).all()[0]!;
  db.insert(schema.products)
    .values([
      { id: P2, categoryId: category.id, name: 'Zeytin Latte', price: 9000, priceL: 10500, kdvRate: 10, sort: 998 },
      { id: P1, categoryId: category.id, name: 'Zeytin Kahve', price: 7000, kdvRate: 10, sort: 999 },
    ])
    .run();
  db.insert(schema.optionGroups)
    .values([
      { id: SUT, name: 'Süt', kind: 'single', required: false, maxSelect: 1, sort: 1 },
      { id: TAT, name: 'Tatlılık', kind: 'single', required: true, maxSelect: 1, sort: 2 },
    ])
    .run();
  db.insert(schema.optionItems)
    .values([
      { id: NORMAL, groupId: SUT, name: 'Normal süt', price: 0, isDefault: true, sort: 0 },
      { id: YULAF, groupId: SUT, name: 'Yulaf sütü', price: 1500, sort: 1 },
      { id: SADE, groupId: TAT, name: 'Sade', price: 0, sort: 0 },
      { id: TATLI, groupId: TAT, name: 'Tatlı', price: 0, sort: 1 },
    ])
    .run();
  db.insert(schema.productOptionGroups)
    .values([
      { productId: P2, groupId: SUT, sort: 0 },
      { productId: P1, groupId: TAT, sort: 0 },
    ])
    .run();
});
afterAll(() => h.cleanup());

function ortamOf(who: string, degis?: (b: BootstrapDTO) => BootstrapDTO, ek: Partial<AsistanOrtami> = {}) {
  let boot: BootstrapDTO;
  const kayit = { yazdir: [] as string[], sor: [] as PayConfirm[], ac: [] as string[], postlar: [] as string[] };
  const req = async <T,>(method: string, yol: string, govde?: unknown): Promise<T> => {
    const r = await h.call<T & { error?: string; code?: string }>(who, method, yol, govde);
    if (r.status !== 200) {
      const j = r.json as { error?: string; code?: string };
      throw new HataYaniti(j?.code ?? null, j?.error ?? `HTTP ${r.status}`);
    }
    return r.json as T;
  };
  const o: AsistanOrtami = {
    boot: () => boot,
    can: (p) => boot.me.permissions.includes(p),
    get: (y) => req('GET', y),
    post: (y, g) => {
      kayit.postlar.push(y);
      return req('POST', y, g ?? {});
    },
    yetkiliyle: async (fn) => fn(),
    sor: async (ask) => {
      kayit.sor.push(ask);
      return true;
    },
    tezgahAc: () => req('POST', '/orders', { type: 'tezgah' }),
    yazdir: (_order, p) => void kayit.yazdir.push(p.id),
    nushaBurada: () => false,
    ac: (y) => void kayit.ac.push(y),
    tazele: () => {},
    istekKimligi: () => randomBytes(16).toString('hex'),
    hataMetni: (e) => (e instanceof Error ? e.message : String(e)),
    hataKodu: (e) => (e instanceof HataYaniti ? e.code : null),
    simdi: Date.now,
    ...ek,
  };
  const tazele = async () => {
    const b = await req<BootstrapDTO>('GET', '/bootstrap');
    boot = degis ? degis(b) : b;
  };
  return { o, kayit, tazele };
}

const acikSayisi = async () => (await h.ok<OrderDTO[]>('patron', 'GET', '/orders?status=acik&limit=500')).length;
const adisyon = (id: string) => h.ok<OrderDTO>('patron', 'GET', `/orders/${id}`);
const sonAdisyon = async () => (await h.ok<OrderDTO[]>('patron', 'GET', '/orders?status=tum&limit=1'))[0]!;

describe('satış ve ödeme (kasanın uçlarıyla)', () => {
  it('"1 zeytin latte kredi kartı": tezgâh satışı Orta boyla açılır, ödeme alınır, adisyon kapanır, fiş basılır', async () => {
    const { o, kayit, tazele } = ortamOf('kasa');
    await tazele();
    const r = await aracCalistir(o, 'kasa_satis_yap', { kalemler: [{ urun: 'zeytin latte', adet: 1 }], odeme_turu: 'kredi kartı' });
    expect(r.ajana).toMatchObject({ tamam: true, tutar: tl(9000), odemeTuru: 'Kredi kartı', durum: 'ödendi, adisyon kapandı' });
    expect(r.kart?.ton).toBe('ok');
    const a = await adisyon(String(r.kart!.ac!.yol.split('/').pop()));
    expect(a.status).toBe('kapali');
    expect(a.type).toBe('tezgah');
    expect(a.items).toHaveLength(1);
    expect(a.items[0]).toMatchObject({ productId: P2, size: 'M', qty: 1, held: false });
    // İsteğe bağlı grubun varsayılanı (Normal süt) gönderilir; ücretsiz, tutar değişmez
    expect(a.items[0]!.options.map((x) => x.itemId)).toEqual([NORMAL]);
    expect(a.payments.map((p) => [p.methodName, p.amount])).toEqual([['Kredi kartı', 9000]]);
    expect(kayit.yazdir).toHaveLength(1);
    // Yazarkasa kapalı, kart: onay sorulmaz (ödeme penceresiyle aynı)
    expect(kayit.sor).toEqual([]);
  });

  it('büyük boy, yulaf sütü ve adet: fiyat sunucunun; nakitte verilen para üstü döner', async () => {
    const { o, tazele } = ortamOf('kasa');
    await tazele();
    const r = await aracCalistir(o, 'kasa_satis_yap', { kalemler: [{ urun: 'Zeytin latte', adet: 2, boy: 'büyük', secenekler: ['yulaf'] }], odeme_turu: 'nakit', verilen: '300' });
    const tutar = 2 * (10500 + 1500);
    expect(r.ajana).toMatchObject({ tamam: true, tutar: tl(tutar), odemeTuru: 'Nakit', paraUstu: tl(30000 - tutar) });
    const a = await sonAdisyon();
    expect(a.items[0]).toMatchObject({ size: 'L', qty: 2 });
    expect(a.items[0]!.options.map((x) => x.itemId)).toEqual([YULAF]);
  });

  it('belirsiz ad, olmayan ürün, belirsiz ödeme türü: adaylar döner ve HİÇBİR adisyon açılmaz', async () => {
    const { o, kayit, tazele } = ortamOf('kasa');
    await tazele();
    const once = await acikSayisi();
    const belirsiz = await aracCalistir(o, 'kasa_satis_yap', { kalemler: [{ urun: 'zeytin', adet: 1 }], odeme_turu: 'nakit' });
    expect(belirsiz.ajana).toMatchObject({ tamam: false, adaylar: ['Zeytin Latte', 'Zeytin Kahve'] });
    const yok = await aracCalistir(o, 'kasa_satis_yap', { kalemler: [{ urun: 'mars kahvesi', adet: 1 }], odeme_turu: 'nakit' });
    expect(yok.ajana).toMatchObject({ tamam: false, hata: expect.stringContaining('menüde yok') });
    const yemek = await aracCalistir(o, 'kasa_satis_yap', { kalemler: [{ urun: 'zeytin latte', adet: 1 }], odeme_turu: 'yemek kartı' });
    expect(yemek.ajana).toMatchObject({ tamam: false, adaylar: expect.arrayContaining(['Pluxee', 'Multinet']) });
    const boy = await aracCalistir(o, 'kasa_satis_yap', { kalemler: [{ urun: 'zeytin latte', adet: 1, boy: 'dev' }], odeme_turu: 'nakit' });
    expect(boy.ajana).toMatchObject({ tamam: false, adaylar: expect.any(Array) });
    const turYok = await aracCalistir(o, 'kasa_satis_yap', { kalemler: [{ urun: 'zeytin latte', adet: 1 }] });
    expect(turYok.ajana).toMatchObject({ tamam: false, hata: expect.stringContaining('Ödeme türü') });
    expect(kayit.postlar).toEqual([]);
    expect(await acikSayisi()).toBe(once);
  });

  it('zorunlu grupta seçim yoksa sorulur (kasada pencere açılır gibi); söylenince satılır', async () => {
    const { o, kayit, tazele } = ortamOf('kasa');
    await tazele();
    const sor = await aracCalistir(o, 'kasa_satis_yap', { kalemler: [{ urun: 'zeytin kahve', adet: 1 }], odeme_turu: 'nakit' });
    expect(sor.ajana).toMatchObject({ tamam: false, hata: 'Zeytin Kahve: Tatlılık seçilmeli', adaylar: ['Sade', 'Tatlı'] });
    expect(kayit.postlar).toEqual([]);
    const yap = await aracCalistir(o, 'kasa_satis_yap', { kalemler: [{ urun: 'zeytin kahve', adet: 1, secenekler: ['sade'] }], odeme_turu: 'nakit' });
    expect(yap.ajana).toMatchObject({ tamam: true, tutar: tl(7000) });
    expect((await sonAdisyon()).items[0]!.options.map((x) => x.itemId)).toEqual([SADE]);
    // Tek boylu üründe "büyük" sessizce tek boy satılmaz
    const tekBoy = await aracCalistir(o, 'kasa_satis_yap', { kalemler: [{ urun: 'zeytin kahve', adet: 1, boy: 'büyük', secenekler: ['sade'] }], odeme_turu: 'nakit' });
    expect(tekBoy.ajana).toMatchObject({ tamam: false, hata: 'Zeytin Kahve tek boy' });
  });

  it('tükenen ürün ve seçenek satılmaz; tukendi aracı kasadaki yoldan işaretler ve açar', async () => {
    const { o, tazele } = ortamOf('kasa');
    await tazele();
    // Kurulum menüsünde "Yulaf" adlı başka seçenek de var: birebir ad önce gelir, bu yüzden tam adıyla
    const kapat = await aracCalistir(o, 'kasa_tukendi', { ad: 'yulaf sütü', tur: 'secenek', satista: false });
    expect(kapat.ajana).toMatchObject({ tamam: true, durum: 'Yulaf sütü tükendi' });
    await tazele();
    const satma = await aracCalistir(o, 'kasa_satis_yap', { kalemler: [{ urun: 'zeytin latte', adet: 1, secenekler: ['yulaf'] }], odeme_turu: 'nakit' });
    expect(satma.ajana).toMatchObject({ tamam: false, hata: 'Yulaf sütü tükendi' });
    await aracCalistir(o, 'kasa_tukendi', { ad: 'yulaf sütü', tur: 'secenek', satista: true });
    const urun = await aracCalistir(o, 'kasa_tukendi', { ad: 'zeytin kahve', tur: 'urun', satista: false });
    expect(urun.ajana).toMatchObject({ tamam: true, durum: expect.stringContaining('Zeytin Kahve tükendi') });
    await tazele();
    expect(kalemiCoz(o.boot(), { urun: 'zeytin kahve', adet: 1, boy: null, secenekler: ['sade'], not: null })).toEqual({ hata: 'Zeytin Kahve tükendi', adaylar: [] });
    await aracCalistir(o, 'kasa_tukendi', { ad: 'zeytin kahve', tur: 'urun', satista: true });
  });

  it('masaya ekler (açık adisyon yoksa açar, bara gider), sonra adisyonu öder', async () => {
    const { o, tazele } = ortamOf('kasa');
    await tazele();
    const bir = await aracCalistir(o, 'kasa_adisyona_ekle', { adisyon: 'B1', kalemler: [{ urun: 'zeytin latte', adet: 1 }] });
    expect(bir.ajana).toMatchObject({ tamam: true, durum: 'bara gönderildi', toplam: tl(9000) });
    const iki = await aracCalistir(o, 'kasa_adisyona_ekle', { adisyon: 'masa b1', kalemler: [{ urun: 'zeytin kahve', adet: 2, secenekler: ['tatlı'] }] });
    expect(iki.ajana).toMatchObject({ tamam: true, toplam: tl(9000 + 2 * 7000) });
    const acik = (await h.ok<OrderDTO[]>('patron', 'GET', '/orders?status=acik&limit=500')).filter((x) => x.tableName === 'B1');
    expect(acik).toHaveLength(1);
    expect(acik[0]!.items.every((i) => !i.held)).toBe(true);
    const ode = await aracCalistir(o, 'kasa_adisyonu_ode', { adisyon: 'B1', odeme_turu: 'kredi kartı' });
    expect(ode.ajana).toMatchObject({ tamam: true, tutar: tl(23000), durum: 'ödendi, adisyon kapandı' });
    expect((await adisyon(acik[0]!.id)).status).toBe('kapali');
    const bos = await aracCalistir(o, 'kasa_adisyonu_ode', { adisyon: 'B1', odeme_turu: 'nakit' });
    expect(bos.ajana).toMatchObject({ tamam: false, hata: expect.stringContaining('açık adisyon yok') });
  });

  it('ödeme yetkisi olmayan (garson): satış açılır ama ödeme alınmaz, kalemler bara gitmez, ekran söylenir', async () => {
    const { o, tazele } = ortamOf('garson');
    await tazele();
    const r = await aracCalistir(o, 'kasa_satis_yap', { kalemler: [{ urun: 'zeytin latte', adet: 1 }], odeme_turu: 'nakit' });
    expect(r.ajana).toMatchObject({ tamam: false });
    expect(String(r.ajana.hata)).toContain('Satış açık kaldı');
    expect(r.kart).toMatchObject({ ton: 'uyari', ac: { tur: 'odeme' } });
    const a = await adisyon(String(r.kart!.ac!.yol.split('/').pop()));
    expect(a.status).toBe('acik');
    expect(a.items.every((i) => i.held)).toBe(true);
  });

  it('telefondan yemek kartı: ödeme penceresinin onayı aynı metinle sorulur; vazgeçilince ödeme isteği gitmez', async () => {
    const harici = (b: BootstrapDTO): BootstrapDTO => ({ ...b, paymentMethods: b.paymentMethods.map((m) => (m.name === 'Multinet' ? { ...m, collectVia: 'harici' } : m)) });
    const { o, kayit, tazele } = ortamOf('kasa', harici, { sor: async (ask) => (kayit.sor.push(ask), false) });
    await tazele();
    const r = await aracCalistir(o, 'kasa_satis_yap', { kalemler: [{ urun: 'zeytin latte', adet: 1 }], odeme_turu: 'multinet' });
    expect(kayit.sor.map((x) => x.title)).toEqual([PHONE_MEAL_TITLE]);
    expect(r.ajana).toMatchObject({ tamam: false, hata: expect.stringContaining('vazgeçildi') });
    expect(kayit.postlar.some((y) => y.endsWith('/payments'))).toBe(false);
  });

  it('yazarkasa otomatik gönderimde kart cihaza gider (ödeme penceresinin yolu); sonuç "yazarkasaya gönderildi"', async () => {
    const okc = (b: BootstrapDTO): BootstrapDTO => ({ ...b, integrations: { ...b.integrations, okc: { ...b.integrations.okc, provider: 'simulator', mode: 'anlik', auto: true } } });
    const gonderilen: unknown[] = [];
    const t = ortamOf('kasa', okc);
    const asil = t.o.post;
    t.o.post = async <T,>(y: string, g?: unknown): Promise<T> => {
      if (y.startsWith('/okc/')) {
        gonderilen.push([y, g]);
        return {} as T;
      }
      return asil<T>(y, g);
    };
    await t.tazele();
    const r = await aracCalistir(t.o, 'kasa_satis_yap', { kalemler: [{ urun: 'zeytin latte', adet: 1 }], odeme_turu: 'kredi kartı' });
    expect(r.ajana).toMatchObject({ tamam: true, durum: expect.stringContaining('yazarkasaya gönderildi') });
    expect(gonderilen).toHaveLength(1);
    expect(gonderilen[0]).toEqual([expect.stringMatching(/^\/okc\/orders\/.+\/send$/), { items: null, storeCopy: false, odeme: 'kart', methodId: expect.any(String) }]);
    expect(t.kayit.postlar.some((y) => y.endsWith('/payments'))).toBe(false);
  });

  it('kısmen ödenmiş ya da bölünmüş adisyon asistanla ödenmez: ödeme ekranı', async () => {
    const { o, tazele } = ortamOf('kasa');
    await tazele();
    await aracCalistir(o, 'kasa_adisyona_ekle', { adisyon: 'B2', kalemler: [{ urun: 'zeytin latte', adet: 2 }] });
    const a = (await h.ok<OrderDTO[]>('patron', 'GET', '/orders?status=acik&limit=500')).find((x) => x.tableName === 'B2')!;
    const nakit = o.boot().paymentMethods.find((m) => m.kind === 'nakit')!;
    await h.ok('kasa', 'POST', `/orders/${a.id}/payments`, { methodId: nakit.id, amount: 9000, tip: 0, requestId: randomBytes(16).toString('hex') });
    const r = await aracCalistir(o, 'kasa_adisyonu_ode', { adisyon: 'B2', odeme_turu: 'kredi kartı' });
    expect(r.ajana).toMatchObject({ tamam: false, hata: expect.stringContaining('ödeme ekranından') });
    expect(r.kart?.ac?.tur).toBe('odeme');
  });
});

describe('okuma araçları', () => {
  it('ürün arama boyları ve seçenekleri verir; açık adisyonlar ve detay', async () => {
    const { o, tazele } = ortamOf('kasa');
    await tazele();
    const ara = await aracCalistir(o, 'kasa_urun_ara', { sorgu: 'zeytin' });
    expect(ara.ajana).toMatchObject({ tamam: true });
    const latte = (ara.ajana.urunler as { ad: string; boylar?: Record<string, string>; secenekler?: unknown[] }[]).find((x) => x.ad === 'Zeytin Latte')!;
    expect(Object.values(latte.boylar!)).toEqual([tl(9000), tl(10500)]);
    expect(latte.secenekler).toHaveLength(1);
    await aracCalistir(o, 'kasa_adisyona_ekle', { adisyon: 'B3', kalemler: [{ urun: 'zeytin latte', adet: 1, not: 'az köpük' }] });
    const liste = await aracCalistir(o, 'kasa_acik_adisyonlar', {});
    expect((liste.ajana.adisyonlar as { adisyon: string }[]).some((x) => x.adisyon.endsWith('B3'))).toBe(true);
    const detay = await aracCalistir(o, 'kasa_adisyon_detay', { adisyon: 'B3' });
    expect(detay.ajana).toMatchObject({ tamam: true, tutar: tl(9000), kalan: tl(9000) });
    expect(String((detay.ajana.kalemler as string[])[0])).toContain('Zeytin Latte');
  });

  it('gün özeti rapor yetkisi ister; maliyet ve kâr hiç gitmez', async () => {
    const kasa = ortamOf('kasa');
    await kasa.tazele();
    expect((await aracCalistir(kasa.o, 'kasa_gun_ozeti', {})).ajana).toMatchObject({ tamam: false });
    const patron = ortamOf('patron');
    await patron.tazele();
    const r = await aracCalistir(patron.o, 'kasa_gun_ozeti', {});
    expect(r.ajana).toMatchObject({ tamam: true, fisSayisi: expect.any(Number), ciro: expect.any(String) });
    expect(JSON.stringify(r.ajana)).not.toMatch(/cost|margin|maliyet|kar\b|kâr/i);
  });

  it('ekran açma yalnız bilinen ekranlar; bilinmeyen araç hata, görüşme sürer', async () => {
    const { o, kayit, tazele } = ortamOf('kasa');
    await tazele();
    expect((await aracCalistir(o, 'kasa_ekran_ac', { ekran: 'kasa' })).ajana).toMatchObject({ tamam: true });
    expect(kayit.ac).toEqual(['/kasa']);
    expect((await aracCalistir(o, 'kasa_ekran_ac', { ekran: 'constructor' })).ajana).toMatchObject({ tamam: false });
    expect((await aracCalistir(o, 'sil_her_seyi', {})).ajana).toEqual({ tamam: false, hata: 'Bu araç kasada yok' });
    expect(kayit.ac).toEqual(['/kasa']);
  });

  it('adisyon sözü: masa adı, "masa B1", "#12", "12 numara"', async () => {
    const boot = h.boot;
    expect(adisyonHedefi(boot, 'B1')).toMatchObject({ masa: { name: 'B1' } });
    expect(adisyonHedefi(boot, 'Masa b1')).toMatchObject({ masa: { name: 'B1' } });
    expect(adisyonHedefi(boot, '#12')).toEqual({ no: 12 });
    expect(adisyonHedefi(boot, '12 numara')).toEqual({ no: 12 });
    expect(adisyonHedefi(boot, 'adisyon 7')).toEqual({ no: 7 });
    expect(adisyonHedefi(boot, 'Z99')).toMatchObject({ hata: expect.stringContaining('masa yok') });
  });
});
