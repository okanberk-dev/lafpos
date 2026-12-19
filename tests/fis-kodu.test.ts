import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { eq } from 'drizzle-orm';
import { createElement, type FC } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { FIS_KODU_UZUNLUK, fisKoduCoz, fisKoduGorunumu, fisKoduSaglama, fisKoduUret, parmakIzi } from '@shared/fis-kodu';
import { addDays, businessDate } from '@shared/time';
import type { BootstrapDTO, IadeAramaSatiri, IadeBugunSatiri, OrderDTO } from '@shared/types';
import { type Harness, PINS, startApp } from './harness';

/**
 * Satış fişinin iade kodu (KS21; KP-19/4, KP-19/5; shared/fis-kodu.ts, server/services/fis-kodu.ts): biçim ve sağlama,
 * sipariş yanıtının `fisKodu` alanı (yalnız İngilizce mağaza; kafede ve Türkiye mağazasında alan yok), fişin bitmap'inden
 * çözülen kodla İade aramasının tek satışı açması, bozuk, başka şubenin ve başka kasanın kodunun reddi, deneme kuralları.
 * Tarayıcıda (gerçek yazdırma yolunun görüntüsü, okuyucu, "İadeye git"): e2e/perakende.mjs `iadeKoduAkisi`; kâğıtta: e2e/fis.mjs
 */

const kok = join(__dirname, '..');
const src = (f: string) => readFileSync(join(kok, f), 'utf8');
const KE_VERGI = { varsayilan: 'B', kodlar: [{ kod: 'B', oran: 16 }, { kod: 'C', oran: 0 }, { kod: 'A', oran: 0, muaf: true }] };
const MAGAZA = { v: 1, ulke: 'KE', isTuru: 'perakende', sektor: 'ev_yasam', paraBirimi: 'KES', yerel: 'en-KE', kesir: 0, dil: 'en', vergi: KE_VERGI, ozellikler: ['barkod', 'mobilpara', 'stok', 'iade'] };
const TR_MAGAZA = { v: 1, ulke: 'TR', isTuru: 'perakende', sektor: 'ev_yasam', paraBirimi: 'TRY', yerel: 'tr-TR', kesir: 2, dil: 'tr', ozellikler: ['barkod', 'stok', 'iade'] };

type Coz = { fisGorselindenCoz: (g: { width: number; height: number; data: string }) => { kod: string | null; satir: number; farkli: string[] } };

describe('biçim', () => {
  it('FNV-1a parmak izi: bilinen değerler (FNV spesifikasyonu: "" 0x811c9dc5, "a" 0xe40c292c, "foobar" 0xbf9cf968)', () => {
    expect(parmakIzi('', 3)).toBe(String(0x811c9dc5 % 1000).padStart(3, '0'));
    expect(parmakIzi('a', 3)).toBe(String(0xe40c292c % 1000).padStart(3, '0'));
    expect(parmakIzi('foobar', 3)).toBe(String(0xbf9cf968 % 1000).padStart(3, '0'));
    expect(parmakIzi('foobar', 3)).toBe('720');
  });

  it('22 rakam: sürüm, şube, kasa, Z, fiş no, doğrulama, sağlama; tam sayı olarak 97\'ye bölümünden kalan 1 (ISO 7064 MOD 97-10)', () => {
    const kod = fisKoduUret({ sube: '123', kasa: '456', zNo: 7, no: 42, dogrulama: '789' })!;
    expect(kod).toHaveLength(FIS_KODU_UZUNLUK);
    expect(kod.slice(0, 20)).toBe('11234560000700042789');
    expect(BigInt(kod) % 97n).toBe(1n);
    expect(kod.slice(20)).toBe(fisKoduSaglama('11234560000700042789'));
    expect(fisKoduCoz(kod)).toEqual({ durum: 'gecerli', kod, sube: '123', kasa: '456', zNo: 7, no: 42, dogrulama: '789' });
    expect(fisKoduGorunumu(kod)).toBe(`1123 4560 0007 0004 2789 ${kod.slice(20)}`);
    // Beş haneye sığmayan Z ya da fiş no, biçimsiz parça: kod yok
    expect(fisKoduUret({ sube: '123', kasa: '456', zNo: 100_000, no: 1, dogrulama: '789' })).toBeNull();
    expect(fisKoduUret({ sube: '123', kasa: '456', zNo: 1, no: 0, dogrulama: '789' })).toBeNull();
    expect(fisKoduUret({ sube: '12', kasa: '456', zNo: 1, no: 1, dogrulama: '789' })).toBeNull();
  });

  it('her tek rakam hatası ve yan yana iki farklı rakamın yer değiştirmesi bozuk sayılır', () => {
    const kod = fisKoduUret({ sube: '903', kasa: '018', zNo: 12_345, no: 678, dogrulama: '450' })!;
    for (let i = 0; i < kod.length; i++) {
      for (let d = 0; d <= 9; d++) {
        if (String(d) === kod[i]) continue;
        expect(fisKoduCoz(kod.slice(0, i) + d + kod.slice(i + 1)).durum, `${i}. hane ${d}`).toBe('bozuk');
      }
      if (i + 1 < kod.length && kod[i] !== kod[i + 1]) expect(fisKoduCoz(kod.slice(0, i) + kod[i + 1] + kod[i] + kod.slice(i + 2)).durum).toBe('bozuk');
    }
  });

  it('arındırma: görünmeyen karakterler (GS ayırıcı, sıfır genişlikli boşluk, yumuşak tire), boşluk ve tire atılır; 22 rakam değilse fiş kodu değil', () => {
    const kod = fisKoduUret({ sube: '123', kasa: '456', zNo: 7, no: 42, dogrulama: '789' })!;
    for (const ham of [` ${kod}\n`, `\u001d${kod}`, `${kod.slice(0, 5)}\u200b${kod.slice(5)}`, `${kod.slice(0, 9)}\u00ad${kod.slice(9)}`, fisKoduGorunumu(kod), kod.replace(/(\d{4})/g, '$1-')]) {
      expect(fisKoduCoz(ham)).toMatchObject({ durum: 'gecerli', kod });
    }
    for (const ham of ['', '42', '#42', 'SLK4H7Q2XY', kod.slice(1), `${kod}0`, `${kod.slice(0, 21)}A`]) expect(fisKoduCoz(ham)).toEqual({ durum: 'yok' });
    // Tanınmayan sürüm: sağlaması tutsa da bozuk
    const govde = `2${kod.slice(1, 20)}`;
    expect(fisKoduCoz(govde + fisKoduSaglama(govde))).toEqual({ durum: 'bozuk' });
  });
});

let h: Harness;
let client: typeof import('../server/db/client');
beforeAll(async () => {
  h = await startApp();
  client = await import('../server/db/client');
}, 60_000);
afterAll(() => h?.cleanup());

describe('kasada', () => {
  const ids = { kat: '', urun: '', nakit: '' };
  const fis = { dun: {} as OrderDTO, bugun: {} as OrderDTO };
  type Ara = { rows: IadeAramaSatiri[]; todayRows?: IadeBugunSatiri[] };
  const ara = (q: string) => h.call<Ara & { code?: string; error?: string; anahtar?: string }>('kasa', 'POST', '/iade/ara', { q });

  async function profiliKur(p: unknown) {
    const { profilHaber } = await import('../server/sync/panel-profil');
    expect(['uygulandi', 'ayni']).toContain(profilHaber(p));
    for (const [who, pin] of Object.entries(PINS)) await h.login(who, pin);
  }
  async function satis(urun: string, n = 1) {
    const o = await h.ok<OrderDTO>('kasa', 'POST', '/orders', { type: 'tezgah' });
    const k = await h.ok<OrderDTO>('kasa', 'POST', `/orders/${o.id}/items`, { items: [{ productId: urun, qty: n }] });
    await h.ok('kasa', 'POST', `/orders/${o.id}/payments`, { methodId: ids.nakit, amount: k.total });
    return h.ok<OrderDTO>('kasa', 'GET', `/orders/${o.id}`);
  }
  /** Günü kapatır; kapanan gün `geri` gün öncesinin iş günü olur (aynı gün yeniden açılabilsin, profil değişebilsin) */
  async function gunuKapat(geri: number) {
    const x = await h.ok<{ day: { id: string }; summary: { expectedCash: number } }>('mudur', 'GET', '/cash/day');
    await h.ok('mudur', 'POST', '/cash/day/close', { countedCash: x.summary.expectedCash });
    client.db.update(client.schema.businessDays).set({ date: addDays(businessDate(Date.now()), -geri) }).where(eq(client.schema.businessDays.id, x.day.id)).run();
    return x.summary.expectedCash;
  }
  const gunuAc = (openingCash = 0) => h.ok('kasa', 'POST', '/cash/day/open', { openingCash });
  const beklenen = async (o: OrderDTO) => {
    const { fisKoduKasaIzi } = await import('../server/services/fis-kodu');
    const gun = client.db.select().from(client.schema.businessDays).where(eq(client.schema.businessDays.id, o.dayId)).get()!;
    return fisKoduUret({ sube: parmakIzi('marina', 3), kasa: fisKoduKasaIzi(), zNo: gun.zNo, no: o.no, dogrulama: parmakIzi(o.id, 3) });
  };

  beforeAll(async () => {
    ids.nakit = h.boot.paymentMethods.find((m) => m.kind === 'nakit')!.id;
    ids.kat = client.db.select().from(client.schema.categories).all().find((c) => !c.extSource)!.id;
  }, 60_000);

  it('kafede (profilsiz) ve Türkiye mağazasında sipariş yanıtında alan yok; kafede İade uçları kapalı', async () => {
    const kafeUrun = (await h.ok<{ id: string }>('patron', 'POST', '/admin/products', { categoryId: ids.kat, kdvRate: 10, name: 'Deneme Kurabiye', price: 5000 })).id;
    await gunuAc();
    const kafe = await satis(kafeUrun);
    expect(Object.keys(kafe)).not.toContain('fisKodu');
    expect((await ara('1')).status).toBe(403);
    await gunuKapat(5);
    await profiliKur(TR_MAGAZA);
    await gunuAc();
    const tr = await satis(kafeUrun);
    expect(Object.keys(tr)).not.toContain('fisKodu');
    expect(JSON.stringify(await h.ok('kasa', 'GET', '/orders'))).not.toContain('fisKodu');
    // Kod basmayan Türkiye mağazasında 22 rakam fiş kodu sayılmaz: eskisi gibi aranır (geçerli ya da bozuk, hata yok)
    const gecerli = fisKoduUret({ sube: parmakIzi('marina', 3), kasa: '123', zNo: 1, no: tr.no, dogrulama: parmakIzi(tr.id, 3) })!;
    for (const q of [gecerli, `${gecerli.slice(0, 21)}${(Number(gecerli[21]) + 1) % 10}`]) {
      const r = await ara(q);
      expect([r.status, r.json.rows]).toEqual([200, []]);
    }
    await gunuKapat(4);
  });

  it('İngilizce mağaza: açık ve kapanmış satışta kod; Z, fiş no ve satış kimliğinden; online sipariş kodsuz', async () => {
    await profiliKur(MAGAZA);
    ids.urun = (await h.ok<{ id: string }>('patron', 'POST', '/admin/products', { categoryId: ids.kat, kdvRate: 16, name: 'Cotton Pillow', price: 145000, barcode: '6001234500012' })).id;
    await gunuAc();
    const acik = await h.ok<OrderDTO>('kasa', 'POST', '/orders', { type: 'tezgah' });
    expect(acik.fisKodu).toBe(await beklenen(acik));
    fis.dun = await satis(ids.urun, 2);
    expect(fis.dun.fisKodu).toBe(await beklenen(fis.dun));
    expect(fisKoduCoz(fis.dun.fisKodu!)).toMatchObject({ durum: 'gecerli', sube: parmakIzi('marina', 3), no: fis.dun.no });
    // Kasaya Merkez kimliği sonradan gelse de basılmış kodlar geçerli kalır (kasanın izi ilk kullanımda sabitlenir)
    const { setSyncState } = await import('../server/lib/settings');
    setSyncState('merkez.kimlik', { id: 'merkez-kasa-kimligi-0001' });
    expect((await h.ok<OrderDTO>('kasa', 'GET', `/orders/${fis.dun.id}`)).fisKodu).toBe(fis.dun.fisKodu);
    // Siteden gelen (online) sipariş kasadan iade edilmez: kod yok
    const online = await satis(ids.urun);
    client.db.update(client.schema.orders).set({ source: 'laffogato', extPaid: true }).where(eq(client.schema.orders.id, online.id)).run();
    expect(Object.keys(await h.ok<OrderDTO>('kasa', 'GET', `/orders/${online.id}`))).not.toContain('fisKodu');
    await h.ok('patron', 'POST', `/orders/${acik.id}/cancel`, { reason: 'Test' });
    // Gün kapanır, üç gün öncesinin iş günü olur; yeni gün açılır ve bugünün satışı
    await gunuAc(await gunuKapat(3));
    fis.bugun = await satis(ids.urun);
  });

  it("fişin bitmap'inden çözülen kod İade aramasında tek satışı açar", async () => {
    const PRINT = '../src/lib/print';
    const p = (await import(/* @vite-ignore */ PRINT)) as { BillReceipt: FC<Record<string, unknown>> };
    const boot = await h.acilis<BootstrapDTO>('kasa');
    const html = renderToStaticMarkup(createElement(p.BillReceipt, { order: fis.dun, boot, sizeLabel: (s: string) => s, copy: true }));
    expect(html).toContain(`data-fis-kodu="${fis.dun.fisKodu}"`);
    expect(html).toContain(fisKoduGorunumu(fis.dun.fisKodu!));
    // Fişin çizgileri yazıcının 576 noktasına (72 mm) çizilir: modül ~3,27 nokta, siyah yarım nokta taşar, 1 bitlik satırlar
    const svg = /<svg class="rc-barkod-cizgi" viewBox="0 0 (\d+) 1"[^>]*>(.*?)<\/svg>/.exec(html)!;
    const genislik = Number(svg[1]);
    const cubuklar = [...svg[2]!.matchAll(/<rect x="(\d+)" y="0" width="(\d+)" height="1"><\/rect>/g)].map((m) => ({ x: Number(m[1]), w: Number(m[2]) }));
    const W = 576;
    const H = 24;
    const satirBayt = W / 8;
    const bits = new Uint8Array(satirBayt * H);
    for (let y = 0; y < H; y++) {
      for (let x = 0; x < W; x++) {
        const sol = ((x - 0.25) * genislik) / W;
        const sag = ((x + 1.25) * genislik) / W;
        if (cubuklar.some((c) => c.x < sag && c.x + c.w > sol && Math.min(sag, c.x + c.w) - Math.max(sol, c.x) >= (0.5 * genislik) / W)) bits[y * satirBayt + (x >> 3)]! |= 0x80 >> (x & 7);
      }
    }
    const { fisGorselindenCoz } = (await import(/* @vite-ignore */ join(kok, 'e2e/barkod-coz.mjs'))) as Coz;
    const okunan = fisGorselindenCoz({ width: W, height: H, data: Buffer.from(bits).toString('base64') });
    expect(okunan).toEqual({ kod: fis.dun.fisKodu, satir: H, farkli: [] });
    const r = await ara(okunan.kod!);
    expect(r.status).toBe(200);
    expect(r.json.rows.map((x) => x.orderId)).toEqual([fis.dun.id]);
    expect(r.json.todayRows).toBeUndefined();
    // Okuyucunun eklediği görünmeyen karakter ve elle gruplu yazı da aynı satışı açar
    expect((await ara(`\u001d${okunan.kod}`)).json.rows.map((x) => x.orderId)).toEqual([fis.dun.id]);
    expect((await ara(fisKoduGorunumu(okunan.kod!))).json.rows.map((x) => x.orderId)).toEqual([fis.dun.id]);
    // Döküm o satışın
    expect((await h.ok<{ orderId: string }>('kasa', 'GET', `/iade/siparis/${fis.dun.id}`)).orderId).toBe(fis.dun.id);
  });

  it("bugünün fişinin kodu Siparişler'e yönlendirilir (KS14 listesi); bu kasanın kodu ama satışı yoksa boş", async () => {
    const r = await ara(fis.bugun.fisKodu!);
    expect(r.json.rows).toEqual([]);
    expect(r.json.todayRows!.map((x) => x.orderId)).toEqual([fis.bugun.id]);
    // Aynı Z ve fiş no, başka satış kimliği (silinmiş deneme gününün fişi gibi): hiçbir satış açılmaz
    const c = fisKoduCoz(fis.dun.fisKodu!) as Extract<ReturnType<typeof fisKoduCoz>, { durum: 'gecerli' }>;
    const baska = fisKoduUret({ ...c, dogrulama: String((Number(c.dogrulama) + 1) % 1000).padStart(3, '0') })!;
    const b = await ara(baska);
    expect([b.status, b.json.rows, b.json.todayRows]).toEqual([200, [], undefined]);
  });

  it('bozuk kod 400, başka şubenin ve aynı şubenin başka kasasının kodu 409; iletiler şubenin dilinde de', async () => {
    const kod = fis.dun.fisKodu!;
    const bozuk = await ara(`${kod.slice(0, 10)}${(Number(kod[10]) + 1) % 10}${kod.slice(11)}`);
    expect([bozuk.status, bozuk.json.code, bozuk.json.error, bozuk.json.anahtar]).toEqual([400, 'fis_kodu_bozuk', 'Fiş kodu okunamadı: yeniden okutun ya da fiş no ile arayın', 'hata.fis_kodu_bozuk']);
    const c = fisKoduCoz(kod) as Extract<ReturnType<typeof fisKoduCoz>, { durum: 'gecerli' }>;
    const sube = await ara(fisKoduUret({ ...c, sube: parmakIzi('tuzla', 3) })!);
    expect([sube.status, sube.json.code, sube.json.anahtar]).toEqual([409, 'fis_kodu_sube', 'hata.fis_kodu_sube']);
    const kasa = await ara(fisKoduUret({ ...c, kasa: String((Number(c.kasa) + 1) % 1000).padStart(3, '0') })!);
    expect([kasa.status, kasa.json.code, kasa.json.anahtar]).toEqual([409, 'fis_kodu_kasa', 'hata.fis_kodu_kasa']);
    const { cevir } = await import('@shared/dil');
    for (const k of ['hata.fis_kodu_bozuk', 'hata.fis_kodu_sube', 'hata.fis_kodu_kasa'] as const) expect(cevir('en', k)).not.toMatch(/[çğıöşüÇĞİÖŞÜ]/);
  });

  it('deneme kuralları: gerçek kipte deneme gününün fişinin kodu satışı açmaz (iadenin kip kuralı)', async () => {
    const { updateSettings } = await import('../server/lib/settings');
    updateSettings({ liveSince: Date.now() });
    try {
      const r = await ara(fis.dun.fisKodu!);
      expect([r.status, r.json.rows]).toEqual([200, []]);
    } finally {
      updateSettings({ liveSince: null });
    }
    expect((await ara(fis.dun.fisKodu!)).json.rows).toHaveLength(1);
  });

  it('yetki: iade.yap olmayan kişi kodla da arayamaz', async () => {
    expect((await h.call('garson', 'POST', '/iade/ara', { q: fis.dun.fisKodu })).status).toBe(403);
  });
});

describe('ekranlar (kaynak)', () => {
  it('İade ekranına giden durum: satışa dönüş ve okutulan kod; başka şekil kod sayılmaz', async () => {
    const { iadeDonusu, iadeDurumu, iadeKodu } = await import('../src/lib/nav');
    expect(iadeDurumu('S1')).toEqual({ satis: 'S1' });
    expect(iadeDurumu('S1', '11')).toEqual({ satis: 'S1', kod: '11' });
    expect(iadeDonusu(iadeDurumu('S1', '11'))).toBe('/adisyon/S1');
    expect(iadeKodu(iadeDurumu('S1', '11'))).toBe('11');
    for (const x of [null, undefined, {}, { satis: 'S1' }, { kod: '' }, { kod: 11 }, 'x']) expect(iadeKodu(x)).toBeNull();
  });

  it("satış ekranı: ürün bulunamayan kod geçerli fiş koduysa ve iade yetkisi varsa \"İadeye git\"; İade kodla aranmış açılır", () => {
    const satis = src('src/pages/order/perakende/PerakendeSatis.tsx');
    expect(satis).toContain("const iadeVar = useEk('magazaIade') && can('iade.yap');");
    const bulunamadi = satis.slice(satis.indexOf('const bulunamadi = (kod: string) => {'), satis.indexOf("toast.warn(t('perakende.bulunamadi'"));
    expect(bulunamadi).toMatch(/if \(iadeVar && fisKoduCoz\(kod\)\.durum === 'gecerli'\) \{/);
    expect(bulunamadi).toContain("navigate('/iade', { state: iadeDurumu(id, kod) })");
    const iade = src('src/pages/IadePage.tsx');
    expect(iade).toContain('useOkuyucu(true, (okutma) => {');
    expect(iade).toContain('const [ilkKod, setIlkKod] = useState(() => iadeKodu(konum.state));');
  });
});
