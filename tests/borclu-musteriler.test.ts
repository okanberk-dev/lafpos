import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { createElement, type FC } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { en, etkinDiliKur, tr } from '@shared/dil';
import { paraAyarla, tl } from '@shared/money';
import type { BorcluMusterilerDTO, BorcOzetiDTO } from '@shared/types';
import { type Harness, startApp } from './harness';

/**
 * Müşteriler › Borcu olanlar (server/services/customers.ts `debtorCustomers`, server/routes/customers.ts GET
 * /api/customers?borclu=1, src/pages/CustomersPage.tsx `BorcBasligi`): bakiyesi sıfırdan büyük müşteriler en çok borçlu
 * önce (eşit borçta ada göre, Türkçe alfabe sırasıyla, büyük-küçük harf ayırmadan), sıfır ve eksi bakiye dışarıda;
 * arama Tümü'yle aynı koşul; özet (borçlu sayısı, toplam) aramadan ve satır sınırından bağımsız. Yetki: `cari.yonet`
 * (sipariş alan personel 403); kör kasa: `kasa.rakam` yetkisi olmayana toplam hiç gitmez (rapor yetkisi olsa da), satır
 * bakiyeleri gider. Parametresiz yanıt (sipariş ekranının müşteri seçicisi) önceki sürümle bayt bayt aynı. Ekran:
 * sekmeler, borçlu sayısı ve toplam; kör kasada toplam satırı yok; İngilizce ve şilinli şubede ₺ ve Türkçe yok
 */

const kok = join(import.meta.dirname, '..');
const GUN = 86_400_000;
const T0 = Date.parse('2026-12-01T12:00:00+03:00');

let h: Harness;
let client: typeof import('../server/db/client');

type Musteri = { id: string; name: string; phone: string | null; balance: number; lastVisitAt: number | null };

beforeAll(async () => {
  h = await startApp();
  client = await import('../server/db/client');
  const { db, schema } = client;
  let sira = 0;
  const ekle = (name: string, balance: number, o: { phone?: string; lastVisitAt?: number | null } = {}) =>
    db
      .insert(schema.customers)
      .values({ id: `borclu-${++sira}`, name, balance, phone: o.phone ?? null, lastVisitAt: o.lastVisitAt === undefined ? T0 - sira * GUN : o.lastVisitAt, visits: sira, totalSpent: balance > 0 ? balance : 0, createdAt: T0 - 400 * GUN })
      .run();
  // Aylardır gelmeyen en çok borçlu (Tümü'de son gelene göre en altta kalır)
  ekle('Ayşe Kaya', 125_000, { phone: '5321112233', lastVisitAt: T0 - 120 * GUN });
  ekle('Burak Demir', 40_000, { lastVisitAt: T0 });
  ekle('cem yılmaz', 40_000, { phone: '5059998877' });
  ekle('Ali Veli', 40_000, { lastVisitAt: null });
  ekle('Deniz Su', 0, { phone: '5440001122' });
  // Eksi bakiye müşterinin alacağıdır (fazla ödeme): borçlu değil
  ekle('Ece Alacaklı', -15_000);
  ekle('Fatma Ak', 1);
  for (let i = 0; i < 25; i++) ekle(`Gelen Müşteri ${String(i).padStart(2, '0')}`, 0, { lastVisitAt: T0 + i * 60_000 });
}, 60_000);
afterAll(() => h?.cleanup());

/** Önceki sürümün `searchCustomers`'ı, harfi harfine (origin/stok-suzgec-ve-disa-aktar): parametresiz uç bununla bayt bayt aynı */
async function eskiArama(q: string, limit = 20) {
  const { db: t, schema } = client;
  const { desc, like, or } = await import('drizzle-orm');
  const { normalizePhone } = await import('../server/services/customers');
  const term = q.trim();
  if (!term) return t.select().from(schema.customers).orderBy(desc(schema.customers.lastVisitAt)).limit(limit).all();
  const phone = normalizePhone(term) ?? term.replace(/\D/g, '');
  return t
    .select()
    .from(schema.customers)
    .where(or(like(schema.customers.name, `%${term}%`), phone.length >= 3 ? like(schema.customers.phone, `%${phone}%`) : undefined))
    .orderBy(desc(schema.customers.lastVisitAt))
    .limit(limit)
    .all();
}

const borclu = (who: string, qs = '') => h.call<BorcluMusterilerDTO<Musteri>>(who, 'GET', `/customers?borclu=1${qs}`);
const adlar = (r: { musteriler: Musteri[] }) => r.musteriler.map((m) => m.name);
const TOPLAM = 125_000 + 40_000 * 3 + 1;

describe('servis: borçlu süzgeci, sıra ve özet', () => {
  it('yalnız bakiyesi sıfırdan büyük; en çok borçlu önce, eşit borçta ada göre (büyük-küçük harf ayırmadan)', async () => {
    const { debtorCustomers } = await import('../server/services/customers');
    const r = debtorCustomers(client.db, '', 200, true);
    expect(adlar(r)).toEqual(['Ayşe Kaya', 'Ali Veli', 'Burak Demir', 'cem yılmaz', 'Fatma Ak']);
    expect(r.musteriler.map((m) => m.balance)).toEqual([125_000, 40_000, 40_000, 40_000, 1]);
    // Sıfır ve eksi bakiye dışarıda
    expect(adlar(r)).not.toContain('Deniz Su');
    expect(adlar(r)).not.toContain('Ece Alacaklı');
    expect(r.ozet).toEqual({ sayi: 5, toplam: TOPLAM });
  });

  it('satır süzgeçsiz listenin satırıyla aynı biçim (müşteri kaydının bütün alanları)', async () => {
    const { debtorCustomers } = await import('../server/services/customers');
    const [ayse] = debtorCustomers(client.db, '', 1, true).musteriler;
    const tumu = (await eskiArama('Ayşe'))[0];
    expect(ayse).toEqual(tumu);
    expect(Object.keys(ayse)).toEqual(Object.keys(tumu));
  });

  it('özet aramadan ve satır sınırından bağımsız; toplam istenmezse alan yok', async () => {
    const { debtorCustomers } = await import('../server/services/customers');
    expect(debtorCustomers(client.db, '', 2, true)).toMatchObject({ ozet: { sayi: 5, toplam: TOPLAM } });
    expect(adlar(debtorCustomers(client.db, '', 2, true))).toEqual(['Ayşe Kaya', 'Ali Veli']);
    expect(debtorCustomers(client.db, 'ali', 200, true).ozet).toEqual({ sayi: 5, toplam: TOPLAM });
    const kor = debtorCustomers(client.db, '', 200, false);
    expect(kor.ozet).toEqual({ sayi: 5 });
    expect(Object.hasOwn(kor.ozet, 'toplam')).toBe(false);
    // Satırların bakiyesi kör kasada da gider (Tümü'deki gibi)
    expect(kor.musteriler.map((m) => m.balance)).toEqual([125_000, 40_000, 40_000, 40_000, 1]);
  });

  it('arama Tümü ile aynı koşul: ad ya da telefonda geçen, yalnız borçlular içinde', async () => {
    const { debtorCustomers } = await import('../server/services/customers');
    expect(adlar(debtorCustomers(client.db, 'ali', 200, true))).toEqual(['Ali Veli']);
    expect(adlar(debtorCustomers(client.db, ' 532 111 22 ', 200, true))).toEqual(['Ayşe Kaya']);
    expect(adlar(debtorCustomers(client.db, '0532 111 22 33', 200, true))).toEqual(['Ayşe Kaya']);
    expect(adlar(debtorCustomers(client.db, '999 88', 200, true))).toEqual(['cem yılmaz']);
    // Borcu olmayan müşteri aramayla da gelmez
    expect(adlar(debtorCustomers(client.db, 'Deniz', 200, true))).toEqual([]);
    expect((await eskiArama('Deniz')).map((m) => m.name)).toEqual(['Deniz Su']);
  });

  it('eşit borçta Türkçe alfabe sırası (Ç, ı, İ, Ö, Ş, Ü yerinde); satır sınırı eşit borçlu grubu da bu sırayla keser', async () => {
    const { debtorCustomers } = await import('../server/services/customers');
    const { like } = await import('drizzle-orm');
    const { db, schema } = client;
    // Kayıt sırası (id) alfabeden bilerek farklı: sınırda id'ye göre kesilse yanlış adlar kalırdı
    const grup = ['Zeynep Tan', 'Ümit Al', 'Şule Öz', 'Umut Ek', 'İpek Ay', 'Irmak Su', 'ılgın Ok', 'Ömer Can', 'Çağla Er', 'ali Uz'];
    grup.forEach((name, i) => db.insert(schema.customers).values({ id: `borclu-tr-${i}`, name, balance: 10_000, createdAt: T0 }).run());
    try {
      const sirali = ['ali Uz', 'Çağla Er', 'ılgın Ok', 'Irmak Su', 'İpek Ay', 'Ömer Can', 'Şule Öz', 'Umut Ek', 'Ümit Al', 'Zeynep Tan'];
      expect(adlar(debtorCustomers(db, '', 200, true))).toEqual(['Ayşe Kaya', 'Ali Veli', 'Burak Demir', 'cem yılmaz', ...sirali, 'Fatma Ak']);
      // Sınır grubun ortasına düşer: ilk dördün ardından grubun alfabede ilk ikisi
      expect(adlar(debtorCustomers(db, '', 6, true))).toEqual(['Ayşe Kaya', 'Ali Veli', 'Burak Demir', 'cem yılmaz', 'ali Uz', 'Çağla Er']);
      expect(adlar(debtorCustomers(db, '', 4, true))).toEqual(['Ayşe Kaya', 'Ali Veli', 'Burak Demir', 'cem yılmaz']);
      expect(adlar(debtorCustomers(db, '', 14, true))).toEqual(['Ayşe Kaya', 'Ali Veli', 'Burak Demir', 'cem yılmaz', ...sirali]);
      // Aramayla sınır da aynı sırayla
      expect(adlar(debtorCustomers(db, 'a', 7, true))).toEqual(['Ayşe Kaya', 'Ali Veli', 'Burak Demir', 'cem yılmaz', 'ali Uz', 'Çağla Er', 'Irmak Su']);
      expect(adlar(debtorCustomers(db, 'u', 4, true))).toEqual(['Burak Demir', 'ali Uz', 'Irmak Su', 'Şule Öz']);
      expect(debtorCustomers(db, '', 6, true).ozet).toEqual({ sayi: 15, toplam: TOPLAM + 10 * 10_000 });
    } finally {
      db.delete(schema.customers).where(like(schema.customers.id, 'borclu-tr-%')).run();
    }
    expect(debtorCustomers(db, '', 200, true).ozet).toEqual({ sayi: 5, toplam: TOPLAM });
  });

  it('hiç borçlu yoksa boş liste, sayı 0 ve toplam 0', async () => {
    const { debtorCustomers } = await import('../server/services/customers');
    const { eq } = await import('drizzle-orm');
    const { db, schema } = client;
    const bakiyeler = db.select({ id: schema.customers.id, balance: schema.customers.balance }).from(schema.customers).all();
    try {
      db.update(schema.customers).set({ balance: 0 }).run();
      expect(debtorCustomers(db, '', 200, true)).toEqual({ musteriler: [], ozet: { sayi: 0, toplam: 0 } });
      expect(debtorCustomers(db, '', 200, false)).toEqual({ musteriler: [], ozet: { sayi: 0 } });
    } finally {
      for (const b of bakiyeler) db.update(schema.customers).set({ balance: b.balance }).where(eq(schema.customers.id, b.id)).run();
    }
    expect(debtorCustomers(client.db, '', 200, true).ozet).toEqual({ sayi: 5, toplam: TOPLAM });
  });
});

describe('uç: GET /api/customers?borclu=1', () => {
  it('müdür ve patron: liste ve toplamlı özet', async () => {
    for (const kim of ['mudur', 'patron']) {
      const r = await borclu(kim, '&limit=200');
      expect(r.status, kim).toBe(200);
      expect(adlar(r.json), kim).toEqual(['Ayşe Kaya', 'Ali Veli', 'Burak Demir', 'cem yılmaz', 'Fatma Ak']);
      expect(r.json.ozet, kim).toEqual({ sayi: 5, toplam: TOPLAM });
    }
  });

  it('arama ve satır sınırı; sınır bugünkü üst sınır (200), fazlası 422', async () => {
    expect(adlar((await borclu('mudur', '&q=kaya&limit=200')).json)).toEqual(['Ayşe Kaya']);
    const iki = await borclu('mudur', '&limit=2');
    expect([adlar(iki.json), iki.json.ozet]).toEqual([['Ayşe Kaya', 'Ali Veli'], { sayi: 5, toplam: TOPLAM }]);
    // Sınır verilmezse süzgeçsiz listeyle aynı varsayılan (20)
    expect(adlar((await borclu('mudur')).json)).toHaveLength(5);
    expect((await borclu('mudur', '&limit=201')).status).toBe(422);
    expect((await h.call('mudur', 'GET', '/customers?borclu=0')).status).toBe(422);
  });

  it('sipariş alan personel (garson: yalnız siparis.al) borçlu dökümünü görmez: 403; müşteri araması açık kalır', async () => {
    const r = await h.call<{ code: string }>('garson', 'GET', '/customers?borclu=1');
    expect([r.status, r.json.code]).toEqual([403, 'forbidden']);
    expect((await h.call('garson', 'GET', '/customers?q=ali&borclu=1&limit=200')).status).toBe(403);
    const arama = await h.call<Musteri[]>('garson', 'GET', '/customers?q=ali');
    expect([arama.status, arama.json.map((m) => m.name)]).toEqual([200, ['Ali Veli']]);
    expect((await h.call('', 'GET', '/customers?borclu=1')).status).toBe(401);
  });

  it('kör kasa: kasiyer (cari.yonet var, kasa.rakam yok) listeyi ve sayıyı alır, toplamı almaz', async () => {
    const r = await h.call<BorcluMusterilerDTO<Musteri>>('kasa', 'GET', '/customers?borclu=1&limit=200');
    expect(r.status).toBe(200);
    expect(adlar(r.json)).toEqual(['Ayşe Kaya', 'Ali Veli', 'Burak Demir', 'cem yılmaz', 'Fatma Ak']);
    expect(r.json.ozet).toEqual({ sayi: 5 });
    expect(Object.keys(r.json.ozet)).toEqual(['sayi']);
    expect(JSON.stringify(r.json.ozet)).not.toContain(String(TOPLAM));
    // Satır bakiyeleri bugünkü gibi gider
    expect(r.json.musteriler[0].balance).toBe(125_000);
  });

  it('kapı kasa.rakam: kasiyere verilince toplam gider; müdürden alınınca rapor yetkisi olsa da gitmez', async () => {
    const { updateSettings } = await import('../server/lib/settings');
    const { ROLE_DEFAULTS } = await import('@shared/permissions');
    updateSettings({ rolePermissions: { kasiyer: [...ROLE_DEFAULTS.kasiyer, 'kasa.rakam'], mudur: ROLE_DEFAULTS.mudur.filter((p) => p !== 'kasa.rakam') } });
    try {
      expect((await borclu('kasa')).json.ozet).toEqual({ sayi: 5, toplam: TOPLAM });
      expect(ROLE_DEFAULTS.mudur).toContain('rapor.gor');
      expect((await borclu('mudur')).json.ozet).toEqual({ sayi: 5 });
      // cari.yonet alınan kasiyer: borçlu dökümü 403, sipariş için arama açık
      updateSettings({ rolePermissions: { kasiyer: ROLE_DEFAULTS.kasiyer.filter((p) => p !== 'cari.yonet') } });
      expect((await borclu('kasa')).status).toBe(403);
      expect((await h.call('kasa', 'GET', '/customers?q=ali')).status).toBe(200);
    } finally {
      updateSettings({ rolePermissions: {} });
    }
    expect((await borclu('kasa')).json.ozet).toEqual({ sayi: 5 });
  });

  it('parametresiz yanıt (sipariş ekranının müşteri seçicisi) önceki sürümle bayt bayt aynı: dizi, son gelen önce', async () => {
    for (const [who, qs, q, limit] of [
      ['kasa', '', '', 20],
      ['garson', '?limit=12', '', 12],
      ['mudur', '?q=&limit=100', '', 100],
      ['kasa', '?q=ali&limit=12', 'ali', 12],
      ['garson', '?q=0532%20111%2022%2033&limit=20', '0532 111 22 33', 20],
      ['patron', '?q=Gelen&limit=6', 'Gelen', 6],
      ['mudur', '?q=z&limit=200', 'z', 200],
    ] as const) {
      const r = await h.call<Musteri[]>(who, 'GET', `/customers${qs}`);
      expect(r.status, qs).toBe(200);
      expect(Array.isArray(r.json), qs).toBe(true);
      expect(JSON.stringify(r.json), qs).toBe(JSON.stringify(await eskiArama(q, limit)));
    }
    // Tümü son gelene göre: aylardır gelmeyen en çok borçlu ilk 20'de yok (Borcu olanlar'ın çözdüğü sorun)
    const tumu = await h.call<Musteri[]>('mudur', 'GET', '/customers');
    expect(tumu.json.map((m) => m.name)).not.toContain('Ayşe Kaya');
    expect(adlar((await borclu('mudur')).json)[0]).toBe('Ayşe Kaya');
  });

  it('yalnız okur: müşteri kayıtları ve denetim kaydı değişmez', async () => {
    const { schema, db } = client;
    const once = JSON.stringify([db.select().from(schema.customers).all(), db.select().from(schema.auditLog).all().length]);
    for (const kim of ['patron', 'mudur', 'kasa', 'garson']) await borclu(kim, '&limit=200');
    expect(JSON.stringify([db.select().from(schema.customers).all(), db.select().from(schema.auditLog).all().length])).toBe(once);
  });
});

describe('ekran', () => {
  const dil = async (d: 'tr' | 'en') => {
    const { useDil } = (await import(/* @vite-ignore */ join(kok, 'src/lib/dil.ts'))) as { useDil: { setState: (s: { dil: string }) => void } };
    etkinDiliKur(d);
    useDil.setState({ dil: d });
  };
  afterEach(async () => {
    await dil('tr');
    paraAyarla(null);
  });

  async function ciz(ozet: BorcOzetiDTO | undefined, sekme: 'tumu' | 'borclu' = 'tumu') {
    const { BorcBasligi } = (await import(/* @vite-ignore */ join(kok, 'src/pages/CustomersPage.tsx'))) as { BorcBasligi: FC<{ sekme: string; onSekme: (s: string) => void; ozet: BorcOzetiDTO | undefined }> };
    return renderToStaticMarkup(createElement(BorcBasligi, { sekme, onSekme: () => undefined, ozet })).replaceAll('<!-- -->', '');
  }
  const yazi = (html: string) => html.replace(/<[^>]+>/g, '\n').split('\n').map((s) => s.trim()).filter(Boolean);

  it('sekmeler (Tümü seçili), Borcu olanlar\'da borçlu sayısı ve toplam açık hesap', async () => {
    const html = await ciz({ sayi: 5, toplam: TOPLAM });
    expect(html).toContain(`role="tablist" aria-label="${tr['musteriler.sekme']}"`);
    expect(html).toMatch(/role="tab" aria-selected="true"[^>]*>(<[^>]+>)*Tümü</);
    expect(html).toMatch(/role="tab" aria-selected="false"[^>]*>(<[^>]+>)*Borcu olanlar</);
    expect(yazi(html)).toEqual(['Tümü', 'Borcu olanlar', '5', 'Toplam açık hesap', tl(TOPLAM)]);
    expect(tl(TOPLAM)).toBe('₺2.450,01');
    expect(html).toContain('text-danger-ink');
    // Dokunmatikte sekme en az 44 px (Tabs `sm`: pointer-coarse:min-h-11)
    expect(html).toContain('pointer-coarse:min-h-11');
    expect(await ciz({ sayi: 5, toplam: TOPLAM }, 'borclu')).toMatch(/role="tab" aria-selected="true"[^>]*>(<[^>]+>)*Borcu olanlar</);
  });

  it('kör kasa: toplam gelmeyince satır hiç çizilmez, sayı kalır; özet gelmeden sayı ve toplam yok', async () => {
    const kor = await ciz({ sayi: 5 });
    expect(yazi(kor)).toEqual(['Tümü', 'Borcu olanlar', '5']);
    expect(kor).not.toContain(tr['musteriler.toplamAcikHesap']);
    expect(kor).not.toContain('₺');
    expect(yazi(await ciz(undefined))).toEqual(['Tümü', 'Borcu olanlar']);
  });

  it('borçlu yoksa sayı yazılmaz, toplam sıfır ve renksiz', async () => {
    const html = await ciz({ sayi: 0, toplam: 0 });
    expect(yazi(html)).toEqual(['Tümü', 'Borcu olanlar', 'Toplam açık hesap', '₺0,00']);
    expect(html).not.toContain('text-danger-ink');
  });

  it('İngilizce, şilinli şube: sözlükten, şubenin parasıyla; ₺ ve Türkçe harf yok', async () => {
    await dil('en');
    paraAyarla({ paraBirimi: 'KES', yerel: 'en-KE', kesir: 0 });
    const html = await ciz({ sayi: 3, toplam: 1_250_000 });
    expect(yazi(html)).toEqual([en['musteriler.sekme.tumu'], en['musteriler.sekme.borclu'], '3', en['musteriler.toplamAcikHesap'], tl(1_250_000)]);
    expect(tl(1_250_000)).toMatch(/^KES\s?12,500$/);
    expect(html).toContain(`aria-label="${en['musteriler.sekme']}"`);
    expect(yazi(html).join(' ')).not.toMatch(/[çğıöşüÇĞİÖŞÜ₺]/);
  });

  it('sayfa: Tümü\'nün sorgusu değişmedi; Borcu olanlar ucun üst sınırıyla ve süzgeç parametresiyle ister', () => {
    const src = readFileSync(join(kok, 'src/pages/CustomersPage.tsx'), 'utf8');
    expect(src).toContain("get<Customer[]>(`/customers?q=${encodeURIComponent(q)}&limit=100`)");
    expect(src).toContain('`/customers?borclu=1&q=${encodeURIComponent(borcAra)}&limit=${BORCLU_SATIR}`');
    expect(src).toMatch(/export const BORCLU_SATIR = 200;/);
    expect(readFileSync(join(kok, 'server/routes/customers.ts'), 'utf8')).toContain('z.coerce.number().int().min(1).max(200).default(20)');
    // Sipariş ekranının müşteri seçicileri parametresiz uçla (borçlu süzgeci yok)
    for (const f of ['src/pages/order/CustomerModal.tsx', 'src/pages/order/OdenmezModal.tsx']) expect(readFileSync(join(kok, f), 'utf8'), f).not.toContain('borclu');
  });
});
