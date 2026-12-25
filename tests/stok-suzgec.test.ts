import { join } from 'node:path';
import { createElement, type FC } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { en, etkinDiliKur, tr } from '@shared/dil';
import { paraAyarla } from '@shared/money';
import { STOK_CSV_SATIR, STOK_DURUMLARI, STOK_ESIK_EN_AZ, STOK_ESIK_EN_COK, STOK_ESIK_VARSAYILAN, stokEsigi } from '@shared/stok-listesi';
import type { StokBakiyeDTO, StokListesiDTO } from '@shared/types';
import { vergiAyarla } from '@shared/vergi';
import { type Harness, PINS, startApp } from './harness';

/**
 * Yönetim › Stok'ta biten, eksi ve az kalan süzgeçleri ve CSV (server/services/stok.ts `stokListesi`, `stokDokumu`;
 * server/routes/stok.ts GET /api/stock ve GET /api/stock/export.csv; src/pages/admin/StokAdmin.tsx). Süzgeçsiz liste
 * yanıtı ve okuyucunun tam kodu önceki sorgunun yanıtıyla bayt bayt aynı; süzgecin sınırları (izlenmeyen ürün biten değil,
 * eşik dahil, 1 … 999), aramayla birlikte çalışır, sıra aynı; CSV'de maliyet, fiyat ve değer yok, formül koruması, şubenin
 * biçimi ve dili (Kenya: İngilizce, virgül ayraç, ₺ ve Türkçe yok; Türkiye mağazası: Excel'in Türkçe ayarı), satır sınırı
 * aşılınca 422; yetki (`stok.yonet`) ve mağaza kapısı (kafede 403 `profil_kapali`). Kafe kasasının kilidi
 * tests/stok-kafe-sabit.test.ts ve tests/stok-kafe-kapi.test.ts (değişmedi)
 */

const KE_VERGI = { varsayilan: 'B', kodlar: [{ kod: 'B', oran: 16 }, { kod: 'C', oran: 0 }, { kod: 'A', oran: 0, muaf: true }] };
const PERAKENDE_KE = { v: 1, ulke: 'KE', isTuru: 'perakende', sektor: 'ev_yasam', paraBirimi: 'KES', yerel: 'en-KE', kesir: 0, dil: 'en', vergi: KE_VERGI, ozellikler: ['barkod', 'mobilpara', 'stok'] };
const TR_MAGAZA = { v: 1, ulke: 'TR', isTuru: 'perakende', sektor: 'ev_yasam', paraBirimi: 'TRY', yerel: 'tr-TR', kesir: 2, dil: 'tr', ozellikler: ['barkod', 'stok', 'iade'] };

/** Son hareketin anı: 2 Kasım 2026 09:00, İstanbul (ve Nairobi) saatiyle */
const T0 = Date.parse('2026-11-02T09:00:00+03:00');
const kok = join(import.meta.dirname, '..');

let h: Harness;
let client: typeof import('../server/db/client');
const ids: Record<string, string> = {};

beforeAll(async () => {
  h = await startApp();
  client = await import('../server/db/client');
}, 60_000);
afterAll(() => {
  paraAyarla(null);
  vergiAyarla(null);
  etkinDiliKur('tr');
  h?.cleanup();
});

async function profiliKur(p: unknown) {
  const { profilHaber } = await import('../server/sync/panel-profil');
  expect(['uygulandi', 'ayni']).toContain(profilHaber(p));
  for (const [who, pin] of Object.entries(PINS)) await h.login(who, pin);
}

/** Ürün ve (verilirse) bakiyesi, doğrudan veritabanına; hareketsiz ürün bakiyesizdir */
let sira = 0;
function urun(name: string, o: { qty?: number; at?: number; hidden?: boolean; isService?: boolean; barcode?: string; sku?: string; cost?: number; price?: number } = {}) {
  const { db, schema } = client;
  const categoryId = db.select().from(schema.categories).all().find((c) => !c.extSource)!.id;
  const id = `stok-suzgec-${++sira}`;
  db.insert(schema.products)
    .values({ id, categoryId, name, price: o.price ?? 10_000, kdvRate: 16, barcode: o.barcode ?? null, sku: o.sku ?? null, hidden: o.hidden ?? false, isService: o.isService ?? false, cost: o.cost ?? null })
    .run();
  if (o.qty !== undefined) db.insert(schema.stockBalances).values({ productId: id, qty: o.qty, updatedAt: o.at ?? T0 }).run();
  ids[name] = id;
  return id;
}

/**
 * Önceki sürümün `stokListesi`'si, harfi harfine (origin/kapanan-gunler-arasi-arama): süzgeçsiz yanıt (ve var olan bütün
 * çağrılar: arama, okuyucunun tam kodu, sayfa) yeni uçta bununla bayt bayt aynı olmalı
 */
async function eskiListe(opts: { ara?: string; sayfa?: number }) {
  const { db: t, schema } = client;
  const { and, eq, isNotNull, or, sql } = await import('drizzle-orm');
  const STOK_SAYFA = 50;
  const kacis = (s: string) => s.replace(/[\\%_]/g, (c) => `\\${c}`);
  const P = schema.products;
  const B = schema.stockBalances;
  const ara = opts.ara?.trim() ?? '';
  const sayfa = Math.max(0, opts.sayfa ?? 0);
  const temel = and(eq(P.isService, false), or(eq(P.hidden, false), isNotNull(B.productId)));
  const desen = `%${kacis(ara)}%`;
  const aramaKosulu = ara
    ? or(
        sql`${P.name} like ${desen} escape '\\'`,
        sql`coalesce(${P.shortName}, '') like ${desen} escape '\\'`,
        sql`coalesce(${P.barcode}, '') like ${desen} escape '\\'`,
        sql`coalesce(${P.sku}, '') like ${desen} escape '\\'`,
      )
    : undefined;
  const kosul = aramaKosulu ? and(temel, aramaKosulu) : temel;
  const alanlar = { id: P.id, name: P.name, barcode: P.barcode, sku: P.sku, active: P.active, hidden: P.hidden, qty: B.qty, updatedAt: B.updatedAt };
  const dto = (r: { id: string; name: string; barcode: string | null; sku: string | null; active: boolean; hidden: boolean; qty: number | null; updatedAt: number | null }): StokBakiyeDTO => ({
    productId: r.id,
    name: r.name,
    barcode: r.barcode,
    sku: r.sku,
    onSale: r.active && !r.hidden,
    qty: r.qty ?? 0,
    tracked: r.qty != null,
    updatedAt: r.updatedAt,
  });
  let tam: StokBakiyeDTO | null = null;
  if (ara) {
    const r = t
      .select(alanlar)
      .from(P)
      .leftJoin(B, eq(B.productId, P.id))
      .where(and(temel, or(eq(P.barcode, ara), sql`upper(coalesce(${P.sku}, '')) = ${ara.toLocaleUpperCase('en')}`)))
      .orderBy(P.name)
      .limit(1)
      .get();
    if (r) tam = dto(r);
  }
  const toplam = t.select({ n: sql<number>`count(*)` }).from(P).leftJoin(B, eq(B.productId, P.id)).where(kosul).get()?.n ?? 0;
  const satirlar = t
    .select(alanlar)
    .from(P)
    .leftJoin(B, eq(B.productId, P.id))
    .where(kosul)
    .orderBy(sql`lower(${P.name})`, P.id)
    .limit(STOK_SAYFA)
    .offset(sayfa * STOK_SAYFA)
    .all()
    .map(dto);
  return { satirlar, toplam: Number(toplam), tam, sayfa, sayfaBoyu: STOK_SAYFA };
}

/** Listenin bütün sayfaları (ekranın "Daha fazla göster"i gibi) */
async function tumSayfalar(q: string) {
  const out: StokBakiyeDTO[] = [];
  for (let sayfa = 0; sayfa < 1000; sayfa++) {
    const r = await h.ok<StokListesiDTO>('mudur', 'GET', `/stock?${q}${q ? '&' : ''}sayfa=${sayfa}`);
    out.push(...r.satirlar);
    if ((sayfa + 1) * r.sayfaBoyu >= r.toplam) {
      expect(out).toHaveLength(r.toplam);
      return out;
    }
  }
  throw new Error('sayfalar bitmedi');
}

const csv = async (who: string, q = '') => {
  const r = await h.call<string>(who, 'GET', `/stock/export.csv${q ? `?${q}` : ''}`);
  return { ...r, satirlar: r.status === 200 ? r.json.replace(/^\uFEFF/, '').replace(/\r\n$/, '').split('\r\n') : [] };
};
/** CSV satırının hücreleri (tırnaklı hücre ve "" kaçışı) */
function hucreler(satir: string, ayrac: string): string[] {
  const out: string[] = [];
  let i = 0;
  while (i <= satir.length) {
    if (satir[i] === '"') {
      let v = '';
      i++;
      while (i < satir.length) {
        if (satir[i] === '"' && satir[i + 1] === '"') (v += '"'), (i += 2);
        else if (satir[i] === '"') break;
        else v += satir[i++];
      }
      out.push(v);
      i += 2;
    } else {
      const j = satir.indexOf(ayrac, i);
      out.push(satir.slice(i, j < 0 ? satir.length : j));
      i = j < 0 ? satir.length + 1 : j + 1;
    }
  }
  return out;
}
const bugun = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Istanbul' }).format(new Date());

describe('kafe kasasında (profil varsayılan): mağaza kapısı', () => {
  it('süzgeçli liste ve CSV her rolde 403 profil_kapali; hiçbir şey yazılmaz', async () => {
    for (const kim of ['patron', 'mudur', 'kasa']) {
      for (const yol of ['/stock?durum=biten', '/stock?durum=az&esik=5', '/stock/export.csv', '/stock/export.csv?durum=eksi']) {
        const r = await h.call<{ code: string; ek: string; error: string }>(kim, 'GET', yol);
        expect([r.status, r.json.code, r.json.ek], `${kim} ${yol}`).toEqual([403, 'profil_kapali', 'magazaStok']);
        expect(r.json.error).toBe('Stok yalnız mağaza şubesinde kullanılır');
      }
    }
    expect(client.db.select().from(client.schema.stockBalances).all()).toEqual([]);
    expect(client.db.select().from(client.schema.stockMoves).all()).toEqual([]);
  });
});

describe('mağaza kasasında (Kenya, stok açık)', () => {
  beforeAll(async () => {
    // Stok özelliği kapalı mağaza: CSV de "açık değil" der
    await profiliKur({ ...PERAKENDE_KE, ozellikler: ['barkod', 'mobilpara'] });
    const kapali = await h.call<{ code: string; error: string }>('patron', 'GET', '/stock/export.csv');
    expect([kapali.status, kapali.json.code, kapali.json.error]).toEqual([403, 'profil_kapali', 'Stok bu şubede açık değil']);
    await profiliKur(PERAKENDE_KE);
    // Kurulumun kafe menüsü de listede (hareketsiz: yalnız Tümü'nde)
    urun('Ayna Bej', { qty: 0, barcode: '6160000000011', sku: 'AYN-BEJ' });
    urun('Bardak Seti 6lı', { qty: -2, barcode: '6160000000028', sku: 'BRD-6' });
    urun('Battaniye Gri', { qty: 1, at: T0 + 60_000 });
    urun('Carsaf Beyaz', { qty: 3 });
    urun('Davlumbaz Filtresi', { qty: 4 });
    urun('Havlu Mavi', { barcode: '6160000000035' });
    // Satıştan kaldırılmış ama bakiyesi olan ürün listede (stoklu ürün kuralı)
    urun('Kilim Eski', { qty: 0, hidden: true });
    urun('Perde Tül', { qty: STOK_ESIK_EN_COK });
    urun('Yastık Kılıfı', { qty: STOK_ESIK_EN_COK + 1 });
    urun('Montaj hizmeti', { qty: 0, isService: true });
    urun('Montaj hizmeti eksi', { qty: -1, isService: true });
    // Formül gibi başlayan ad ve ayraçlı, tırnaklı ad (CSV); maliyeti ve fiyatı olan ürün
    urun('=HYPERLINK("http://ornek","tikla")', { qty: 2, cost: 12_345, price: 98_765 });
    urun('Nevresim; çift "kişilik"', { qty: -7, sku: '+90-NV', cost: 55_555, price: 77_777 });
  });

  describe('liste: süzgeçsiz yanıt bayt bayt aynı', () => {
    it('süzgeçsiz, aramalı, okuyucunun tam kodu ve sayfalar önceki sorguyla aynı', async () => {
      for (const [yol, opts] of [
        ['/stock', {}],
        ['/stock?sayfa=0', {}],
        ['/stock?sayfa=1', { sayfa: 1 }],
        ['/stock?q=bardak', { ara: 'bardak' }],
        ['/stock?q=6160000000011', { ara: '6160000000011' }],
        ['/stock?q=ayn-bej&sayfa=0', { ara: 'ayn-bej', sayfa: 0 }],
        ['/stock?q=%25', { ara: '%' }],
        ['/stock?q=zzz-yok', { ara: 'zzz-yok' }],
      ] as const) {
        const r = await h.call('mudur', 'GET', yol);
        expect(r.status, yol).toBe(200);
        expect(JSON.stringify(r.json), yol).toBe(JSON.stringify(await eskiListe(opts)));
      }
    });
  });

  describe('liste: süzgecin sınırları', () => {
    let hepsi: StokBakiyeDTO[];
    beforeAll(async () => {
      hepsi = await tumSayfalar('');
    });
    /** Süzgeçli listenin bütün sayfaları, adla; sıra süzgeçsiz listenin sırasıyla aynı */
    async function suz(q: string, beklenen: (s: StokBakiyeDTO) => boolean) {
      const r = await tumSayfalar(q);
      expect(
        r.map((s) => s.productId),
        q,
      ).toEqual(hepsi.filter(beklenen).map((s) => s.productId));
      return r.map((s) => s.name);
    }

    it('biten: izlenen ve kalanı 0 (hareketsiz ürün ve hizmet değil; satıştan kaldırılmış bakiyeli ürün dahil)', async () => {
      expect(await suz('durum=biten', (s) => s.tracked && s.qty === 0)).toEqual(['Ayna Bej', 'Kilim Eski']);
      // Eşik bitene bakmaz
      expect(JSON.stringify(await h.ok('mudur', 'GET', '/stock?durum=biten&esik=1'))).toBe(JSON.stringify(await h.ok('mudur', 'GET', '/stock?durum=biten')));
      const hareketsiz = hepsi.find((s) => s.productId === ids['Havlu Mavi'])!;
      expect(hareketsiz).toMatchObject({ qty: 0, tracked: false });
    });

    it('eksi: kalanı 0\'dan küçük', async () => {
      expect(await suz('durum=eksi', (s) => s.qty < 0)).toEqual(['Bardak Seti 6lı', 'Nevresim; çift "kişilik"']);
    });

    it(`az: 0'dan büyük ve eşikten küçük ya da eşit; eşik verilmezse ${STOK_ESIK_VARSAYILAN}`, async () => {
      expect(await suz('durum=az', (s) => s.qty > 0 && s.qty <= 3)).toEqual(['=HYPERLINK("http://ornek","tikla")', 'Battaniye Gri', 'Carsaf Beyaz']);
      expect(JSON.stringify(await h.ok('mudur', 'GET', `/stock?durum=az&esik=${STOK_ESIK_VARSAYILAN}`))).toBe(JSON.stringify(await h.ok('mudur', 'GET', '/stock?durum=az')));
      expect(await suz('durum=az&esik=1', (s) => s.qty === 1)).toEqual(['Battaniye Gri']);
      expect(await suz('durum=az&esik=2', (s) => s.qty > 0 && s.qty <= 2)).toEqual(['=HYPERLINK("http://ornek","tikla")', 'Battaniye Gri']);
      expect(await suz('durum=az&esik=4', (s) => s.qty > 0 && s.qty <= 4)).toContain('Davlumbaz Filtresi');
      const enCok = await suz(`durum=az&esik=${STOK_ESIK_EN_COK}`, (s) => s.qty > 0 && s.qty <= STOK_ESIK_EN_COK);
      expect(enCok).toContain('Perde Tül');
      expect(enCok).not.toContain('Yastık Kılıfı');
    });

    it('geçersiz durum ve eşik 422 (1 … 999 tam sayı)', async () => {
      for (const q of ['durum=tukenen', 'durum=', 'durum=az&esik=0', `durum=az&esik=${STOK_ESIK_EN_COK + 1}`, 'durum=az&esik=1.5', 'durum=az&esik=abc', 'durum=az&esik=-1', 'durum=az&esik=', 'esik=0']) {
        for (const yol of ['/stock', '/stock/export.csv']) {
          const r = await h.call<{ code: string }>('mudur', 'GET', `${yol}?${q}`);
          expect([r.status, r.json.code], `${yol}?${q}`).toEqual([422, 'validation']);
        }
      }
    });

    it('aramayla birlikte; okuyucunun tam kodu süzgeçten bağımsız (okutulan ürünün geçmişi açılır)', async () => {
      expect((await h.ok<StokListesiDTO>('mudur', 'GET', '/stock?q=bardak&durum=eksi')).satirlar.map((s) => s.name)).toEqual(['Bardak Seti 6lı']);
      expect((await h.ok<StokListesiDTO>('mudur', 'GET', '/stock?q=bardak&durum=biten')).toplam).toBe(0);
      // Ayna Bej biten: eksi süzgecinde listede yok, okutunca yine bulunur
      const r = await h.ok<StokListesiDTO>('mudur', 'GET', '/stock?q=6160000000011&durum=eksi');
      expect([r.toplam, r.satirlar, r.tam?.productId]).toEqual([0, [], ids['Ayna Bej']]);
      expect((await h.ok<StokListesiDTO>('mudur', 'GET', '/stock?q=ayn-bej&durum=biten')).tam?.productId).toBe(ids['Ayna Bej']);
      // Hizmet hiçbir süzgeçte yok
      for (const d of STOK_DURUMLARI) expect((await h.ok<StokListesiDTO>('mudur', 'GET', `/stock?q=montaj&durum=${d}`)).toplam, d).toBe(0);
    });

    it('yetki listeyle aynı: kasiyer 403, oturumsuz 401', async () => {
      expect((await h.call<{ code: string }>('kasa', 'GET', '/stock?durum=biten')).json.code).toBe('forbidden');
      expect((await h.call('', 'GET', '/stock?durum=biten')).status).toBe(401);
    });
  });

  describe('CSV', () => {
    it('ekrandaki süzgeçle bütün liste; sütunlar ürün, barkod, stok kodu, kalan, son hareket; şubenin dili ve biçimi (Kenya)', async () => {
      const r = await csv('mudur');
      expect(r.status).toBe(200);
      expect(r.headers.get('content-type')).toBe('text/csv; charset=utf-8');
      expect(r.headers.get('content-disposition')).toBe(`attachment; filename="asilpos-stock-${bugun()}.csv"`);
      // Yanıtın metni BOM'u yutar: baytlara bakılır
      const app = (await import('../server/app')).createApp();
      const bayt = new Uint8Array(await (await app.request('/api/stock/export.csv', { headers: { authorization: `Bearer ${h.tokens.mudur}` } })).arrayBuffer());
      expect([...bayt.slice(0, 3)]).toEqual([0xef, 0xbb, 0xbf]);
      expect(r.json.endsWith('\r\n')).toBe(true);
      const [baslik, ...satir] = r.satirlar;
      expect(baslik).toBe('Product,Barcode,SKU,On hand,Last movement');
      // Türkçe ekrana Türkçe başlık ve Türkçe dosya adı; satırlar aynı
      const turkce = await csv('mudur', 'dil=tr');
      expect(turkce.satirlar[0]).toBe('Ürün,Barkod,Stok kodu,Kalan,Son hareket');
      expect(turkce.satirlar.slice(1)).toEqual(satir);
      expect(turkce.headers.get('content-disposition')).toBe(`attachment; filename="asilpos-stok-${bugun()}.csv"`);
      expect((await csv('mudur', 'dil=en')).json).toBe(r.json);
      // Bütün liste (sayfasız), listenin sırasıyla
      const liste = await tumSayfalar('');
      expect(satir).toHaveLength(liste.length);
      expect(satir).toContain('Ayna Bej,6160000000011,AYN-BEJ,0,2026-11-02 09:00');
      expect(satir).toContain('Battaniye Gri,,,1,2026-11-02 09:01');
      // Hareketsiz ürün: kalan 0, son hareket boş
      expect(satir).toContain('Havlu Mavi,6160000000035,,0,');
      expect(satir).toContain('Bardak Seti 6lı,6160000000028,BRD-6,-2,2026-11-02 09:00');
      // Formül koruması ve tırnak; eksi sayı hücresine dokunulmaz
      expect(satir).toContain(`"'=HYPERLINK(""http://ornek"",""tikla"")",,,2,2026-11-02 09:00`);
      expect(satir).toContain(`"Nevresim; çift ""kişilik""",,'+90-NV,-7,2026-11-02 09:00`);
      // Satırların sırası listeninki: ilk hücre ürünün adı (formül korumasıyla)
      expect(satir.map((s) => hucreler(s, ',')[0])).toEqual(liste.map((s) => (/^[=+\-@]/.test(s.name) ? `'${s.name}` : s.name)));
    });

    it('maliyet, fiyat ve değer yok; ₺ ve Türkçe başlık yok', async () => {
      const r = await csv('patron');
      expect(r.satirlar[0]!.split(',')).toHaveLength(5);
      for (const yok of ['123.45', '12345', '987.65', '98765', '555.55', '55555', '777.77', '77777', 'Cost', 'Price', 'Value', 'Maliyet', 'Fiyat', 'Değer', '₺', 'TL']) expect(r.json, yok).not.toContain(yok);
      expect(r.satirlar[0]).not.toMatch(/[çğıöşüÇĞİÖŞÜ]/);
    });

    it('süzgeç ve arama CSV\'de de; dosya adı durumla ve eşikle', async () => {
      const az = await csv('mudur', 'durum=az&esik=2');
      expect(az.satirlar.slice(1).map((s) => s.split(',').at(-2))).toEqual(['2', '1']);
      expect(az.headers.get('content-disposition')).toBe(`attachment; filename="asilpos-stock-low-stock-2-${bugun()}.csv"`);
      expect((await csv('mudur', 'durum=az')).headers.get('content-disposition')).toContain(`asilpos-stock-low-stock-${STOK_ESIK_VARSAYILAN}-`);
      const biten = await csv('mudur', 'durum=biten');
      expect(biten.satirlar.slice(1).map((s) => s.split(',')[0])).toEqual(['Ayna Bej', 'Kilim Eski']);
      expect(biten.headers.get('content-disposition')).toContain('asilpos-stock-out-of-stock-');
      const eksi = await csv('mudur', 'durum=eksi&q=bardak');
      expect(eksi.satirlar).toEqual(['Product,Barcode,SKU,On hand,Last movement', 'Bardak Seti 6lı,6160000000028,BRD-6,-2,2026-11-02 09:00']);
      expect(eksi.headers.get('content-disposition')).toContain('asilpos-stock-negative-');
      // Boş sonuç: yalnız başlık
      expect((await csv('mudur', 'q=zzz-yok')).satirlar).toEqual(['Product,Barcode,SKU,On hand,Last movement']);
      // Her süzgeçte satırlar listenin aynısı
      for (const q of ['durum=biten', 'durum=eksi', 'durum=az', 'durum=az&esik=999', 'q=a', 'q=a&durum=az&esik=5']) {
        const liste = await tumSayfalar(q);
        expect((await csv('mudur', q)).satirlar.length - 1, q).toBe(liste.length);
      }
    });

    it('yetki ve kapı listeyle aynı: patron ve müdür alır; kasiyer 403, oturumsuz 401', async () => {
      expect((await csv('patron')).status).toBe(200);
      expect((await csv('mudur', 'durum=biten')).status).toBe(200);
      const kasa = await h.call<{ code: string }>('kasa', 'GET', '/stock/export.csv');
      expect([kasa.status, kasa.json.code]).toEqual([403, 'forbidden']);
      expect((await h.call('', 'GET', '/stock/export.csv')).status).toBe(401);
    });

    it('Türkiye mağazası: Excel\'in Türkçe ayarı (noktalı virgül, "02.11.2026 09:00"), Türkçe başlık ve dosya adı', async () => {
      await profiliKur(TR_MAGAZA);
      try {
        const r = await csv('mudur', 'durum=biten');
        expect(r.status).toBe(200);
        expect(r.satirlar).toEqual(['Ürün;Barkod;Stok kodu;Kalan;Son hareket', 'Ayna Bej;6160000000011;AYN-BEJ;0;02.11.2026 09:00', 'Kilim Eski;;;0;02.11.2026 09:00']);
        expect(r.headers.get('content-disposition')).toBe(`attachment; filename="asilpos-stok-biten-${bugun()}.csv"`);
        expect((await csv('mudur', 'durum=az&esik=3')).headers.get('content-disposition')).toContain('asilpos-stok-az-kalan-3-');
        expect((await csv('mudur', 'durum=eksi')).satirlar.slice(1)).toEqual(['Bardak Seti 6lı;6160000000028;BRD-6;-2;02.11.2026 09:00', `"Nevresim; çift ""kişilik""";;'+90-NV;-7;02.11.2026 09:00`]);
        expect((await csv('mudur')).headers.get('content-disposition')).toBe(`attachment; filename="asilpos-stok-${bugun()}.csv"`);
      } finally {
        await profiliKur(PERAKENDE_KE);
      }
    });

    it('satır sınırı aşılınca açık hata (dosya kesilmez); sınırda dosya iner', async () => {
      const { db, schema } = client;
      const { like } = await import('drizzle-orm');
      const categoryId = db.select().from(schema.categories).all().find((c) => !c.extSource)!.id;
      const parti = 500;
      for (let i = 0; i <= STOK_CSV_SATIR; i += parti) {
        const n = Math.min(parti, STOK_CSV_SATIR + 1 - i);
        db.insert(schema.products)
          .values(Array.from({ length: n }, (_, j) => ({ id: `toplu-${i + j}`, categoryId, name: `Toplu ${i + j}`, price: 100 })))
          .run();
      }
      const fazla = await h.call<{ code: string; error: string }>('mudur', 'GET', '/stock/export.csv?q=toplu');
      expect([fazla.status, fazla.json.code, fazla.json.error]).toEqual([422, 'stock_too_many_rows', tr['hata.stock_too_many_rows']]);
      // Bütün liste de aşar
      expect((await h.call('mudur', 'GET', '/stock/export.csv')).status).toBe(422);
      // Liste sayfalı: etkilenmez
      expect((await h.ok<StokListesiDTO>('mudur', 'GET', '/stock?q=toplu')).toplam).toBe(STOK_CSV_SATIR + 1);
      db.delete(schema.products).where(like(schema.products.id, 'toplu-0')).run();
      const tam = await csv('mudur', 'q=toplu');
      expect(tam.status).toBe(200);
      expect(tam.satirlar).toHaveLength(STOK_CSV_SATIR + 1);
      db.delete(schema.products).where(like(schema.products.id, 'toplu-%')).run();
    }, 180_000);
  });
});

describe('sınırlar ve sözlük (saf)', () => {
  it('eşik: tam sayı, 1 … 999; yazılan metin de', () => {
    expect([STOK_ESIK_EN_AZ, STOK_ESIK_VARSAYILAN, STOK_ESIK_EN_COK]).toEqual([1, 3, 999]);
    for (const v of [1, 3, 999, '12', ' 7 ']) expect(stokEsigi(v), String(v)).not.toBeNull();
    for (const v of [0, 1000, 1.5, -1, NaN, '', 'abc', '1.5', '1e2', null, undefined, '0']) expect(stokEsigi(v), String(v)).toBeNull();
    expect(stokEsigi('12')).toBe(12);
  });

  it('yeni anahtarların İngilizcesi var; CSV başlığı ve dosya adı İngilizcede Türkçesiz, dosya adı ASCII', () => {
    const yeni = Object.keys(tr).filter((k) => k.startsWith('stok.durum') || k.startsWith('stok.csv') || ['stok.esik', 'stok.tumunuGoster', 'hata.stock_too_many_rows'].includes(k));
    expect(yeni.length).toBeGreaterThan(20);
    for (const k of yeni) expect(en[k as keyof typeof en], k).toBeTruthy();
    for (const k of yeni.filter((x) => x.startsWith('stok.csv'))) expect(en[k as keyof typeof en], k).not.toMatch(/[çğıöşüÇĞİÖŞÜ₺]/);
    for (const k of yeni.filter((x) => x.startsWith('stok.csv.dosya'))) {
      expect(tr[k as keyof typeof tr], k).toMatch(/^[a-z-]+$/);
      expect(en[k as keyof typeof en], k).toMatch(/^[a-z-]+$/);
    }
    expect(tr['hata.stock_too_many_rows']).toContain(`${STOK_CSV_SATIR.toLocaleString('tr-TR')}’den`);
    expect(en['hata.stock_too_many_rows']).toContain(STOK_CSV_SATIR.toLocaleString('en-US'));
  });
});

describe('ekran', () => {
  const satir = (i: number, over: Partial<StokBakiyeDTO> = {}): StokBakiyeDTO => ({ productId: `p${i}`, name: `Ürün ${i}`, barcode: null, sku: null, onSale: true, qty: i, tracked: true, updatedAt: T0, ...over });

  async function ciz(liste: StokListesiDTO) {
    const { QueryClient, QueryClientProvider } = await import('@tanstack/react-query');
    const { default: StokAdmin } = (await import(/* @vite-ignore */ join(kok, 'src/pages/admin/StokAdmin.tsx'))) as { default: FC };
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity } } });
    qc.setQueryData(['stok-defteri', 'liste', '', 'tumu', null], { pages: [liste], pageParams: [0] });
    return renderToStaticMarkup(createElement(QueryClientProvider, { client: qc }, createElement(StokAdmin)));
  }

  it('durum sekmeleri (Tümü seçili), CSV indir; boş listede CSV yok', async () => {
    etkinDiliKur('tr');
    const html = await ciz({ satirlar: [satir(2), satir(-1)], toplam: 2, tam: null, sayfa: 0, sayfaBoyu: 50 });
    expect(html).toContain('aria-label="Stok durumu"');
    for (const ad of ['Tümü', 'Biten', 'Eksi', 'Az kalan']) expect(html, ad).toMatch(new RegExp(`role="tab"[^>]*>(<[^>]+>)*${ad}<`));
    expect(html).toMatch(/role="tab" aria-selected="true"[^>]*>(<[^>]+>)*Tümü</);
    expect(html).toContain('CSV indir');
    // Az kalanın sınırı yalnız Az kalan seçiliyken
    expect(html).not.toContain('Az kalan sınırı');
    const bos = await ciz({ satirlar: [], toplam: 0, tam: null, sayfa: 0, sayfaBoyu: 50 });
    expect(bos).not.toContain('CSV indir');
    expect(bos).toContain(tr['stok.bosBaslik']);
  });

  it('İngilizce ekran: sekmeler ve düğme sözlükten, Türkçe harf yok', async () => {
    const { useDil } = await import(/* @vite-ignore */ join(kok, 'src/lib/dil.ts'));
    etkinDiliKur('en');
    (useDil as { setState: (s: { dil: string }) => void }).setState({ dil: 'en' });
    try {
      const html = await ciz({ satirlar: [satir(2, { name: 'Cotton Pillow' })], toplam: 1, tam: null, sayfa: 0, sayfaBoyu: 50 });
      for (const k of ['stok.durum.tumu', 'stok.durum.biten', 'stok.durum.eksi', 'stok.durum.az', 'stok.csvIndir'] as const) expect(html, k).toContain(en[k]);
      expect(html).toContain(`aria-label="${en['stok.durum']}"`);
      expect(html.replace(/<[^>]+>/g, ' ')).not.toMatch(/[çğıöşüÇĞİÖŞÜ₺]/);
    } finally {
      etkinDiliKur('tr');
      (useDil as { setState: (s: { dil: string }) => void }).setState({ dil: 'tr' });
    }
  });

  it('sorgu: arama, durum ve eşik (eşik yalnız az kalanda)', async () => {
    const { stokSorgusu } = (await import(/* @vite-ignore */ join(kok, 'src/pages/admin/StokAdmin.tsx'))) as { stokSorgusu: (a: string, s: string, e: number) => Record<string, string> };
    expect(stokSorgusu('', 'tumu', 5)).toEqual({});
    expect(stokSorgusu('pil', 'tumu', 5)).toEqual({ q: 'pil' });
    expect(stokSorgusu('', 'biten', 5)).toEqual({ durum: 'biten' });
    expect(stokSorgusu('pil', 'az', 5)).toEqual({ q: 'pil', durum: 'az', esik: '5' });
  });
});
