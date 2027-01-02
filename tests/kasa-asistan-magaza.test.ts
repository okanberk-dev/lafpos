import { randomBytes } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { cevir, type DilAnahtari } from '@shared/dil';
import type { EtiketEkraniDTO, EtiketIsiDTO } from '@shared/etiket-ekrani';
import { KASA_ARACLARI, KASA_SISTEM_ISTEMI, ONAY_BEKLER } from '@shared/kasa-asistan';
import { tl } from '@shared/money';
import type { BootstrapDTO } from '@shared/types';
import { MAGAZA_PROFILI } from '../scripts/olcum/katalog';
import { aracCalistir, aracKuyrugu, type AsistanOrtami, type IsSorusu, isSorusuMetni, kalemiCoz, kartMetinleri } from '../src/lib/kasa-asistan';
import { asistanKorumasi, sozDefteri } from '../src/lib/sesli-onay';
import { type Harness, startApp } from './harness';

/**
 * Kasa asistanının mağaza işleri (K5; docs/ASISTAN-SES.md "Mağaza işleri"): stok sorusu, etiket basma, raftaki etiketler ve
 * mağaza ekranları. Gerçek kasa sunucusu ve deneme yazıcısıyla. Asıl söz: kafede hiçbiri istek göndermez; kör sayımda adet
 * söylenmez; indirimdeki üründe etiketin türü sorulmadan basılmaz; aynı istek iki kez basılmaz
 */
const trT = (k: DilAnahtari, d?: Record<string, string | number>) => cevir('tr', k, d);
const PROFIL = { ...MAGAZA_PROFILI, ozellikler: [...MAGAZA_PROFILI.ozellikler, 'etiket'] };

class HataYaniti extends Error {
  constructor(
    readonly code: string | null,
    m: string,
    readonly status: number,
  ) {
    super(m);
  }
}
let h: Harness;
let vt: typeof import('../server/db/client');
let ayar: typeof import('../server/lib/settings');
const profil = (p: unknown) => ayar.setSyncState('panel.profil', { uygulanan: p, bekleyen: null, at: Date.now() });

beforeAll(async () => {
  process.env.ASILPOS_ETIKET_SANAL = '1';
  h = await startApp();
  vt = await import('../server/db/client');
  ayar = await import('../server/lib/settings');
  const { db, schema } = vt;
  db.insert(schema.categories).values({ id: 'kat-ev', name: 'Ev', color: '#000000', sort: 99, customizable: false, active: true, stationId: null }).run();
  db.insert(schema.products)
    .values([
      { id: 'havlu', categoryId: 'kat-ev', name: 'Zeytin Havlu', price: 150_000, kdvRate: 16, barcode: '4006381333931', shelfText: 'Raf 3' },
      { id: 'mum', categoryId: 'kat-ev', name: 'Zeytin Mumu', price: 50_000, listPrice: 80_000, kdvRate: 16 },
      { id: 'nev-b', categoryId: 'kat-ev', name: 'Nevresim', price: 400_000, kdvRate: 16, sku: 'NV-1', attributes: JSON.stringify([{ name: 'Renk', value: 'Beyaz' }]) },
      { id: 'nev-g', categoryId: 'kat-ev', name: 'Nevresim', price: 400_000, kdvRate: 16, sku: 'NV-2', attributes: JSON.stringify([{ name: 'Renk', value: 'Gri' }]) },
      { id: 'bedava', categoryId: 'kat-ev', name: 'Fiyatsız Kutu', price: 0, kdvRate: 16 },
    ])
    .run();
  db.insert(schema.stockBalances).values([{ productId: 'havlu', qty: 7, updatedAt: Date.now() }, { productId: 'nev-b', qty: 3, updatedAt: Date.now() }, { productId: 'nev-g', qty: -2, updatedAt: Date.now() }]).run();
  profil(PROFIL);
  const { etiketKoprusuAyarla } = await import('../server/services/etiket-yazici');
  etiketKoprusuAyarla();
  await h.ok('mudur', 'POST', '/cash/day/open', { openingCash: 0 });
  // Canlı mağazada yazarkasa bağlantısı yoktur (deneme kasasının varsayılanı benzetimdir)
  ayar.updateSettings({ okcProvider: 'kapali' });
});
afterAll(async () => {
  (await import('../server/services/etiket-yazici')).etiketKoprusunuKur(null);
  delete process.env.ASILPOS_ETIKET_SANAL;
  h.cleanup();
});
beforeEach(() => profil(PROFIL));

async function ortam(who: string, ek: Partial<AsistanOrtami> = {}) {
  const istek = async <T,>(method: string, yol: string, govde?: unknown): Promise<T> => {
    const r = await h.call<T & { error?: string; code?: string }>(who, method, yol, govde);
    if (r.status !== 200) {
      const j = r.json as { error?: string; code?: string };
      throw new HataYaniti(j?.code ?? null, j?.error ?? `HTTP ${r.status}`, r.status);
    }
    return r.json as T;
  };
  const urunler = await istek<BootstrapDTO['products'] | { products: BootstrapDTO['products'] }>('GET', '/urunler').catch(() => h.boot.products);
  const boot: BootstrapDTO = { ...(await istek<BootstrapDTO>('GET', '/bootstrap')), products: Array.isArray(urunler) ? urunler : urunler.products };
  const kayit = { istekler: [] as [string, unknown][], sayim: [] as IsSorusu[], teyit: [] as IsSorusu[], ac: [] as string[] };
  const o: AsistanOrtami = {
    boot: () => boot,
    can: (p) => boot.me.permissions.includes(p),
    get: (y) => (kayit.istekler.push([y, null]), istek('GET', y)),
    post: (y, g) => (kayit.istekler.push([y, g]), istek('POST', y, g ?? {})),
    yetkiliyle: async (fn) => fn(),
    sor: async () => true,
    geriSayim: async (s) => (kayit.sayim.push(s), true),
    teyit: async (s) => (kayit.teyit.push(s), true),
    koruma: asistanKorumasi(sozDefteri()),
    bekleyenKalem: () => false,
    isSirada: () => false,
    yazdir: () => {},
    nushaBurada: () => false,
    ac: (y) => void kayit.ac.push(y),
    tazele: () => {},
    istekKimligi: () => randomBytes(16).toString('hex'),
    hataMetni: (e) => (e instanceof Error ? e.message : String(e)),
    hataKodu: (e) => (e instanceof HataYaniti ? e.code : null),
    hataDurumu: (e) => (e instanceof HataYaniti ? e.status : null),
    simdi: Date.now,
    ...ek,
  };
  return { o, kayit };
}
const kart = (r: Awaited<ReturnType<typeof aracCalistir>>) => kartMetinleri(r.kart!, trT);
const yazicidaki = async () => (await h.ok<EtiketEkraniDTO>('patron', 'GET', '/etiket')).is;
const bitsin = async () => {
  for (let i = 0; i < 300; i++) {
    const is = await yazicidaki();
    if (!is || is.asama === 'bitti') return is;
    await new Promise((r) => setTimeout(r, 20));
  }
  throw new Error('etiket işi bitmedi');
};

describe('kafede kapalı', () => {
  it('mağaza araçları ve ekranları kafede hiçbir istek göndermez', async () => {
    profil(null);
    const { o, kayit } = await ortam('patron');
    for (const [ad, p] of [
      ['kasa_stok_sor', { urun: 'zeytin havlu' }],
      ['kasa_etiket_bas', { urunler: [{ urun: 'zeytin havlu', adet: 1 }] }],
      ['kasa_raf_etiketleri', {}],
      ['kasa_ekran_ac', { ekran: 'etiket' }],
      ['kasa_ekran_ac', { ekran: 'stok' }],
    ] as const)
      expect((await aracCalistir(o, ad, p)).ajana, ad).toMatchObject({ tamam: false, hata: expect.stringContaining('yalnız mağaza') });
    expect(kayit.istekler).toEqual([]);
    expect(kayit.ac).toEqual([]);
  });
});

describe('stok sorusu', () => {
  it('tek ürünün adedi ve yeri söylenir; ad, barkod ve stok koduyla bulunur', async () => {
    const { o } = await ortam('kasa');
    for (const urun of ['zeytin havlu', '4006381333931']) expect((await aracCalistir(o, 'kasa_stok_sor', { urun })).ajana, urun).toEqual({ tamam: true, urun: 'Zeytin Havlu', stok: 7, yer: 'Raf 3' });
    const r = await aracCalistir(o, 'kasa_stok_sor', { urun: 'NV-1' });
    expect(r.ajana).toMatchObject({ urun: 'Nevresim · Beyaz', stok: 3 });
    expect(r.kart!.ac).toBeUndefined();
    expect((await aracCalistir(o, 'kasa_stok_sor', { urun: 'qwxz' })).ajana).toMatchObject({ tamam: false });
  });

  it('aynı addaki çeşitler ayrı adla listelenir; seçilen aday yazıldığı gibi gönderilince bulunur; eksi kayıt söylenir', async () => {
    const { o } = await ortam('kasa');
    const r = await aracCalistir(o, 'kasa_stok_sor', { urun: 'nevresim' });
    expect(r.ajana).toMatchObject({ tamam: true, ekranda: true });
    const adaylar = r.ajana.urunler as string[];
    expect([...adaylar].sort()).toEqual(['Nevresim · Beyaz', 'Nevresim · Gri']);
    expect(kart(r).satirlar.sort()).toEqual(['Nevresim · Beyaz: 3', 'Nevresim · Gri: -2']);
    const gri = await aracCalistir(o, 'kasa_stok_sor', { urun: 'Nevresim · Gri' });
    expect(gri.ajana).toMatchObject({ urun: 'Nevresim · Gri', stok: -2, not: expect.stringContaining('eksi') });
  });

  it('adet gösterme kapalıyken adet ne ajana ne karta gider; stoğu yöneten dağılımı ve Stok düğmesini görür', async () => {
    await h.ok('patron', 'PUT', '/urunler/stok-adedi', { goster: false });
    try {
      const { o } = await ortam('kasa');
      const r = await aracCalistir(o, 'kasa_stok_sor', { urun: 'zeytin havlu' });
      expect(r.ajana).toMatchObject({ tamam: true, stok: null });
      expect(JSON.stringify(r)).not.toContain('7');
    } finally {
      await h.ok('patron', 'PUT', '/urunler/stok-adedi', { goster: true });
    }
    const { o, kayit } = await ortam('patron');
    const r = await aracCalistir(o, 'kasa_stok_sor', { urun: 'zeytin havlu' });
    expect(kayit.istekler.map(([y]) => y)).toContain('/stock/havlu/moves');
    expect(r.kart!.ac).toEqual({ yol: '/yonetim/stok', tur: 'stok' });
    expect(kart(r).baslik).toBe('Zeytin Havlu: stokta 7');
    // Dağılım okunamazsa toplam yine söylenir, eksik kalan nedeniyle yazılır
    const get = o.get;
    o.get = (async (yol: string) => {
      if (yol.endsWith('/moves')) throw new Error('Kasaya ulaşılamadı');
      return get(yol);
    }) as typeof o.get;
    const e = await aracCalistir(o, 'kasa_stok_sor', { urun: 'zeytin havlu' });
    expect(e.ajana).toMatchObject({ tamam: true, stok: 7 });
    expect(kart(e).satirlar.filter((x) => x.includes('ayrımı okunamadı'))).toHaveLength(1);
  });
});

describe('etiket basma', () => {
  it('geri sayımdan sonra yazıcıya gider: fiyat kasanın kaydından; "Dur" denirse iş başlamaz', async () => {
    const dur = await ortam('kasa', { geriSayim: async () => false });
    const d = await aracCalistir(dur.o, 'kasa_etiket_bas', { urunler: [{ urun: 'zeytin havlu', adet: 2 }] });
    expect(d.ajana).toMatchObject({ tamam: false });
    expect(dur.kayit.istekler.some(([y]) => y === '/etiket/is')).toBe(false);

    const { o, kayit } = await ortam('kasa');
    const r = await aracCalistir(o, 'kasa_etiket_bas', { urunler: [{ urun: 'zeytin havlu', adet: 2 }, { urun: 'nevresim gri', adet: 1 }] });
    expect(r.ajana).toMatchObject({ tamam: true, etiket: 3, durum: 'yazıcıya gönderildi' });
    expect(kart(r)).toEqual({ baslik: '3 etiket yazıcıya gönderildi', satirlar: [`2× Zeytin Havlu · ${tl(150_000)}`, `1× Nevresim · Gri · ${tl(400_000)}`] });
    expect(r.kart!.ac).toEqual({ yol: '/etiket', tur: 'etiket' });
    expect(isSorusuMetni(kayit.sayim[0]!, trT).baslik).toBe('3 etiket yazıcıya gönderiliyor');
    const is = await bitsin();
    expect(is!.satirlar).toEqual([expect.objectContaining({ productId: 'havlu', kopya: 2, eski: false }), expect.objectContaining({ productId: 'nev-g', kopya: 1, eski: false })]);
  });

  it('ajan aynı etiketi iki kez çağırırsa ikincisi sıraya girmez: "Dur"dan sonra basılmaz; aynı ürünün satırları toplamda sınırlı', async () => {
    const k = aracKuyrugu();
    let birak!: () => void;
    const soru = new Promise<void>((r) => (birak = r));
    const bir = k.ekle('kasa_etiket_bas', async () => (await soru, { ajana: { tamam: false } }), String);
    expect(k.ekle('kasa_etiket_bas', async () => ({ ajana: { tamam: true } }), String).reddedildi).toBe(true);
    birak();
    await bir.sonuc;
    const { o, kayit } = await ortam('kasa');
    expect((await aracCalistir(o, 'kasa_etiket_bas', { urunler: [{ urun: 'zeytin havlu', adet: 15 }, { urun: 'zeytin havlu', adet: 15 }] })).ajana).toMatchObject({ tamam: false });
    expect(kayit.istekler).toEqual([]);
  });

  it('aynı etiketler bir dakika içinde yeniden istenirse dokunuşla sorulur', async () => {
    const { o, kayit } = await ortam('kasa');
    const p = { urunler: [{ urun: 'zeytin havlu', adet: 1 }] };
    await aracCalistir(o, 'kasa_etiket_bas', p);
    await bitsin();
    await aracCalistir(o, 'kasa_etiket_bas', p);
    await bitsin();
    expect([kayit.sayim.length, kayit.teyit.length]).toEqual([1, 1]);
  });

  it('indirimdeki üründe etiketin türü sorulur; söylenince o etiket basılır, indirimde olmayana indirim etiketi basılmaz', async () => {
    const { o, kayit } = await ortam('kasa');
    const mum = { urunler: [{ urun: 'zeytin mumu', adet: 1 }] };
    expect((await aracCalistir(o, 'kasa_etiket_bas', mum)).ajana).toMatchObject({ tamam: false, eksik: 'etiket_turu' });
    expect(kayit.sayim).toEqual([]);
    for (const [tur, eski] of [['indirim', true], ['urun', false]] as const) {
      expect((await aracCalistir(o, 'kasa_etiket_bas', { ...mum, etiket_turu: tur })).ajana, tur).toMatchObject({ tamam: true });
      expect((await bitsin())!.satirlar).toEqual([expect.objectContaining({ productId: 'mum', eski })]);
    }
    expect((await aracCalistir(o, 'kasa_etiket_bas', { urunler: [{ urun: 'zeytin havlu', adet: 1 }], etiket_turu: 'indirim' })).ajana).toMatchObject({ tamam: false, hata: expect.stringContaining('indirimde değil') });
  });

  it('belirsiz ad, fiyatsız ürün, çok adet ve yetkisiz kişi: hiçbir iş başlamaz', async () => {
    const { o, kayit } = await ortam('kasa');
    const bas = (urun: string, adet = 1) => aracCalistir(o, 'kasa_etiket_bas', { urunler: [{ urun, adet }] });
    expect((await bas('nevresim')).ajana).toMatchObject({ tamam: false, adaylar: ['Nevresim · Beyaz', 'Nevresim · Gri'] });
    expect((await bas('zeytin havlu', 21)).ajana).toMatchObject({ tamam: false });
    expect(kayit.istekler).toEqual([]);
    expect((await bas('fiyatsız kutu')).ajana).toMatchObject({ tamam: false });
    const garson = await ortam('garson');
    expect((await aracCalistir(garson.o, 'kasa_etiket_bas', { urunler: [{ urun: 'zeytin havlu', adet: 1 }] })).ajana).toMatchObject({ tamam: false, hata: expect.stringContaining('yetkisi yok') });
    expect([...kayit.istekler, ...garson.kayit.istekler].some(([y]) => y === '/etiket/is')).toBe(false);
  });

  it('yanıtı kaybolan iş kimliğiyle bulunur; bulunamazsa "belli değil" der ve yineleme aynı kimlikle gider', async () => {
    const t = await ortam('kasa');
    const asil = t.o.post;
    // İş başladı, yanıt yolda kayboldu
    t.o.post = async <T,>(y: string, g?: unknown): Promise<T> => {
      const r = await asil<T>(y, g);
      if (y === '/etiket/is') throw new HataYaniti(null, 'bağlantı', 0);
      return r;
    };
    const p = { urunler: [{ urun: 'nevresim beyaz', adet: 1 }] };
    expect((await aracCalistir(t.o, 'kasa_etiket_bas', p)).ajana).toMatchObject({ tamam: true });
    await bitsin();
    // İstek kasaya hiç ulaşmadı
    const q = { urunler: [{ urun: 'nevresim beyaz', adet: 2 }] };
    const giden: string[] = [];
    t.o.post = async <T,>(y: string, g?: unknown): Promise<T> => {
      if (y !== '/etiket/is') return asil<T>(y, g);
      giden.push((g as { id: string }).id);
      if (giden.length === 1) throw new HataYaniti(null, 'bağlantı', 0);
      return asil<T>(y, g);
    };
    const r = await aracCalistir(t.o, 'kasa_etiket_bas', q);
    expect(r.ajana).toMatchObject({ tamam: false, belirsiz: true });
    expect(r.kart).toMatchObject({ ton: 'bekliyor', ac: { tur: 'etiket' } });
    expect((await aracCalistir(t.o, 'kasa_etiket_bas', q)).ajana).toMatchObject({ tamam: true });
    expect(giden[1]).toBe(giden[0]);
    await bitsin();
  });

  it('yazıcı hazır değilken ve iş sürerken basılmaz: neden söylenir, kart Etiket bas’ı açar', async () => {
    const { o, kayit } = await ortam('kasa');
    const asil = o.get;
    const ekran = await h.ok<EtiketEkraniDTO>('kasa', 'GET', '/etiket');
    const is = { id: 'x', asama: 'suruyor' } as EtiketIsiDTO;
    for (const [degis, neden] of [
      [{ is }, 'süren'],
      [{ is: { ...is, asama: 'yarida' } }, 'yarıda'],
      [{ yazici: { ...ekran.yazici, bagli: null } }, 'bağlı değil'],
      [{ yazici: { ...ekran.yazici, yarim: true } }, 'yarım'],
      [{ yazici: { ...ekran.yazici, dpi: null } }, 'ayarlanmamış'],
    ] as [Partial<EtiketEkraniDTO>, string][]) {
      o.get = async <T,>(y: string) => (y === '/etiket' ? ({ ...ekran, is: null, ...degis } as T) : asil<T>(y));
      const r = await aracCalistir(o, 'kasa_etiket_bas', { urunler: [{ urun: 'zeytin havlu', adet: 1 }] });
      expect(r.ajana, neden).toMatchObject({ tamam: false, hata: expect.stringContaining(neden) });
      expect(r.kart!.ac).toEqual({ yol: '/etiket', tur: 'etiket' });
    }
    expect(kayit.sayim).toEqual([]);
  });
});

it('denetim izi: asistanın etiket işi iki dilde kanalıyla düşer', async () => {
  const on = await h.ok<{ etiketler: { productId: string; urun: { fiyat: number } }[] }>('kasa', 'POST', '/etiket/onizleme', { productIds: ['nev-g'] });
  const ekran = await h.ok<EtiketEkraniDTO>('kasa', 'GET', '/etiket');
  const govde = { id: randomBytes(16).toString('hex'), ruloSurumu: ekran.ayar.surum, satirlar: [{ productId: 'nev-g', kopya: 1, fiyat: on.etiketler[0]!.urun.fiyat, eski: null }] };
  expect((await h.call('kasa', 'POST', '/etiket/is', govde, { 'x-asistan': 'sesli' })).status).toBe(200);
  await bitsin();
  const iz = (await h.ok<{ action: string; message: string; orderId: string | null }[]>('patron', 'GET', '/admin/audit?limit=200')).filter((a) => a.action === 'asistan.sesli');
  expect(iz.map((a) => [a.message, a.orderId])).toEqual([['Asistanla etiket yazıcıya gönderildi', null]]);
});

it('Etiket bas ekranının yanıtı gelmeyen isteği kimliğiyle sorulur: gitmişse yenisi gönderilmeden söylenir', async () => {
  const { etiketIstegi, etiketIstegiBirak } = await import('../src/lib/etiket-listesi');
  etiketIstegi('{}', []);
  try {
    const { o, kayit } = await ortam('kasa');
    const r = await aracCalistir(o, 'kasa_etiket_bas', { urunler: [{ urun: 'zeytin havlu', adet: 1 }] });
    // Kasada böyle bir iş yok: hiç başlamamış, yenisine engel değil
    expect(r.ajana).toMatchObject({ tamam: true });
    await bitsin();
    const giden = kayit.istekler.find(([y]) => y === '/etiket/is')![1] as { id: string };
    // Aynı kimlik kasada varsa iş gitmiştir: bir kez söylenir, kişi yeniden isterse gönderilir
    etiketIstegiBirak();
    const ekranin = etiketIstegi('{}', []);
    const asil = o.get;
    o.get = async <T,>(y: string) => asil<T>(y === `/etiket/is/${ekranin}` ? `/etiket/is/${giden.id}` : y);
    const q = { urunler: [{ urun: 'nevresim gri', adet: 1 }] };
    const s = await aracCalistir(o, 'kasa_etiket_bas', q);
    expect(s.ajana).toMatchObject({ tamam: false, hata: expect.stringContaining('yazıcıya gitmiş') });
    expect(s.kart!.ac).toEqual({ yol: '/etiket', tur: 'etiket' });
    expect((await aracCalistir(o, 'kasa_etiket_bas', q)).ajana).toMatchObject({ tamam: true });
    await bitsin();
    // Sorulamıyorsa gönderilmez
    etiketIstegi('{1}', []);
    o.get = async () => {
      throw new HataYaniti(null, 'bağlantı', 0);
    };
    expect((await aracCalistir(o, 'kasa_etiket_bas', q)).ajana).toMatchObject({ tamam: false });
  } finally {
    etiketIstegiBirak();
  }
});

describe('ürün adı: doğru çeşit', () => {
  it('stok kodu parçasıyla ya da sayısıyla başka ürün bulunmaz, kodun bütünüyle bulunur', async () => {
    const { o } = await ortam('kasa');
    for (const urun of ['nv', 'nv 01', '4006']) expect((await aracCalistir(o, 'kasa_etiket_bas', { urunler: [{ urun, adet: 1 }] })).ajana, urun).toMatchObject({ tamam: false, hata: expect.stringContaining('ürünlerde yok') });
    expect(kalemiCoz(o.boot(), { urun: 'nv-2', adet: 1, boy: null, secenekler: [], not: null })).toMatchObject({ kalem: { productId: 'nev-g', ad: 'Nevresim · Gri' } });
  });

  it('satışın onayında ve kartında hangi çeşidin satıldığı yazar', async () => {
    const sorulan: string[] = [];
    const defter = sozDefteri();
    defter.yazdi('bir gri nevresim nakit');
    const { o } = await ortam('kasa', { koruma: asistanKorumasi(defter), sor: async (s) => (sorulan.push(JSON.stringify(s)), true) });
    const r = await aracCalistir(o, 'kasa_satis_yap', { kalemler: [{ urun: 'nevresim gri', adet: 1 }], odeme_turu: 'nakit' });
    expect(r.ajana).toMatchObject({ tamam: true });
    expect(sorulan.join()).toContain('Nevresim · Gri');
    expect(JSON.stringify(r.kart)).toContain('Nevresim · Gri');
  });

  it('ajanın kendi seçtiği çeşit sorulmadan tükendi yapılmaz', async () => {
    const defter = sozDefteri();
    const { o, kayit } = await ortam('patron', { koruma: asistanKorumasi(defter), teyit: async (s) => (kayit.teyit.push(s), false) });
    defter.yazdi('nevresim tükendi');
    await aracCalistir(o, 'kasa_tukendi', { ad: 'Nevresim · Beyaz', satista: false });
    expect(kayit.teyit.length).toBe(1);
    defter.yazdi('beyaz nevresim tükendi');
    await aracCalistir(o, 'kasa_tukendi', { ad: 'Nevresim · Beyaz', satista: false });
    expect(kayit.teyit.length).toBe(1);
  });

  it('yazım yanlışıyla bulunan benzer ürünün adedi yanıt sayılmaz, ekranda listelenir', async () => {
    const { o } = await ortam('kasa');
    const asil = o.get;
    o.get = async <T,>(y: string) => (y.startsWith('/urunler/ara') ? ({ products: o.boot().products.filter((p) => p.id === 'havlu'), more: false, similarFrom: 0, stock: { havlu: 7 } } as T) : asil<T>(y));
    const r = await aracCalistir(o, 'kasa_stok_sor', { urun: 'zeytin halu' });
    expect(r.ajana).toMatchObject({ ekranda: true, urunler: ['Zeytin Havlu'], not: expect.stringContaining('benzerleri') });
    expect(r.ajana.stok).toBeUndefined();
  });
});

describe('raftaki etiketler, ekranlar ve istem', () => {
  it('raf sayıları gelir; yetkisiz kişiye gelmez', async () => {
    const { o } = await ortam('kasa');
    const sayilar = await h.ok<{ degisen: number; rafta: number; biten: number }>('kasa', 'GET', '/etiket/raf');
    const r = await aracCalistir(o, 'kasa_raf_etiketleri', {});
    expect(r.ajana).toMatchObject({ tamam: true, fiyatiDegisen: sayilar.degisen, indirimiBiten: sayilar.biten, raftaIndirimEtiketi: sayilar.rafta });
    // Fiyat değişince ürün yenilenecekler listesine girer
    const { eq } = await import('drizzle-orm');
    vt.db.update(vt.schema.products).set({ price: 160_000 }).where(eq(vt.schema.products.id, 'havlu')).run();
    const s = await aracCalistir(o, 'kasa_raf_etiketleri', {});
    expect(s.ajana.fiyatiDegisen).toBe(sayilar.degisen + 1);
    expect(kart(s)).toMatchObject({ baslik: 'Raftaki etiketler', satirlar: expect.arrayContaining([`Fiyatı değişen: ${sayilar.degisen + 1} ürün`]) });
    expect((await aracCalistir((await ortam('garson')).o, 'kasa_raf_etiketleri', {})).ajana).toMatchObject({ tamam: false });
  });

  it('Etiket bas ve Stok ekranı yalnız yetkisi olana açılır', async () => {
    const kasa = await ortam('kasa');
    expect((await aracCalistir(kasa.o, 'kasa_ekran_ac', { ekran: 'etiket' })).ajana).toMatchObject({ tamam: true });
    expect((await aracCalistir(kasa.o, 'kasa_ekran_ac', { ekran: 'stok' })).ajana).toMatchObject({ tamam: false });
    const patron = await ortam('patron');
    await aracCalistir(patron.o, 'kasa_ekran_ac', { ekran: 'stok' });
    expect([kasa.kayit.ac, patron.kayit.ac]).toEqual([['/etiket'], ['/yonetim/stok']]);
  });

  it('istem ve tanımlar: etiket aracı onay bekler, "basıldı" denmez, kafede çağrılmaz', () => {
    expect(KASA_ARACLARI.find((a) => a.name === 'kasa_etiket_bas')!.response_timeout_secs).toBe(ONAY_BEKLER);
    expect(KASA_SISTEM_ISTEMI).toMatch(/"yazıcıya gönderildi" de, "basıldı" deme/);
    expect(KASA_SISTEM_ISTEMI).toMatch(/Şube türü "kafe" ise: stok ve etiket araçlarını çağırma/);
  });
});
