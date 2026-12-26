import { eq } from 'drizzle-orm';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { etiketCiz, rasterAyarla } from '@shared/etiket-cizim';
import { etiketBaytlari } from '@shared/etiket-dil';
import type { DenemeSonucuDTO, EtiketEkraniDTO, EtiketIsiDTO } from '@shared/etiket-ekrani';
import type { SanalYaziciAyari, UsbYazici, YaziciDurumu } from '../server/lib/etiket-kopru';
import { type Harness, PINS, startApp } from './harness';

/**
 * Kaç etiketinin kaldığını söyleyen Zebra'da baskı: kâğıt bitince beklemek, fiyat değişince belleğini silmek, durdurunca en
 * çok on etiket, kapanan işin izlenmesi ve çıktığı bilinmeyen etiketler. Yazıcı deneme Zebra'sıdır; kâğıda çıkan her etiketin
 * ürünü ve fiyatı görüntüsünden okunur
 */

const MAGAZA = {
  v: 1, ulke: 'KE', isTuru: 'perakende', sektor: 'ev_yasam', paraBirimi: 'KES', yerel: 'en-KE', kesir: 0, dil: 'en',
  vergi: { varsayilan: 'B', kodlar: [{ kod: 'B', oran: 16 }, { kod: 'C', oran: 0 }] }, ozellikler: ['barkod', 'mobilpara', 'stok', 'iade', 'etiket'],
};
const HIZ = 4;

let h: Harness;
let vt: typeof import('../server/db/client');
let kopruModulu: typeof import('../server/lib/etiket-kopru');
let bellek: typeof import('../server/lib/etiket-bellek');
let yazici: typeof import('../server/services/etiket-yazici');
let isModulu: typeof import('../server/services/etiket-is');
let urunler: typeof import('../server/services/etiket');
let ayar: typeof import('../server/lib/etiket-ayar');

const goruntu = (b: Uint8Array) => /\^GFA,[^^]*/.exec(Buffer.from(b).toString('latin1'))?.[0] ?? '';
/** Görüntü → "ürün@fiyat" */
const adlar = new Map<string, string>();
const taninan = new Set<string>();
const tani = (id: string) => {
  const p = urunler.etiketUrunleri([id]).get(id)!;
  if (taninan.has(`${id}@${p.price}`)) return;
  taninan.add(`${id}@${p.price}`);
  const olcu = ayar.kayitliOlcu();
  const raster = rasterAyarla(etiketCiz(urunler.etiketKur(p, false), olcu), ayar.etiketAyari(), olcu);
  adlar.set(goruntu(etiketBaytlari('zpl', raster, { ...olcu, kopya: 1, koyuluk: 'normal' })), `${id}@${p.price}`);
};

function kur(o: SanalYaziciAyari & { rulo?: number; cevap?: (soru: string, d: YaziciDurumu) => YaziciDurumu | Promise<YaziciDurumu> } = {}) {
  const { rulo, cevap, ...yaziciAyari } = o;
  const v = new kopruModulu.SanalYazici({ dil: 'zpl', hiz: HIZ, ...yaziciAyari });
  /** Kâğıda çıkanlar, sırayla */
  const cikan: string[] = [];
  /** Yazıcıya giden yazımlar: `~JA` ya da `ürün@fiyat x kopya` */
  const gelen: string[] = [];
  const sorular: string[] = [];
  let kalan = rulo ?? Infinity;
  v.on('etiket', (b: Uint8Array) => {
    cikan.push(adlar.get(goruntu(b)) ?? '?');
    if (--kalan === 0) v.kagit(false);
  });
  const yaz = v.yaz.bind(v);
  v.yaz = (yol, veri, bekliyor) => {
    const metin = Buffer.from(veri).toString('latin1');
    gelen.push(metin.startsWith('~JA') ? '~JA' : `${adlar.get(goruntu(veri)) ?? '?'} x${/\^PQ(\d+)/.exec(metin)?.[1] ?? 0}`);
    return yaz(yol, veri, bekliyor);
  };
  const durum = v.durum.bind(v);
  v.durum = async (yol, soru) => {
    const metin = soru ? Buffer.from(soru).toString('latin1').trim() : '';
    sorular.push(metin);
    const d = await durum(yol, soru);
    return cevap ? cevap(metin, d) : d;
  };
  yazici.etiketKoprusunuKur(v);
  yazici.etiketKoprusuAyarla();
  sanal = v;
  return { v, cikan, gelen, sorular, kagitTak: (etiket = Infinity) => ((kalan = etiket), v.kagit(true)) };
}
let sanal: InstanceType<typeof kopruModulu.SanalYazici> | null = null;
/** Bağlanan yazıcı kimliğini ve durumunu söyledi */
const hazir = async (sorular: string[]) => {
  await vi.waitFor(() => expect(sorular).toContain('~HS'));
  await bir(10);
};

const bir = (ms: number) => new Promise((r) => setTimeout(r, ms));
const U = () => vt.schema.products;
const fiyat = (id: string, price: number) => {
  vt.db.update(U()).set({ price }).where(eq(U().id, id)).run();
  tani(id);
};
const no = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
let sira = 0;
const ekran = () => h.ok<EtiketEkraniDTO>('kasa', 'GET', '/etiket');
const isi = async () => (await ekran()).is!;
const basla = async (...satirlar: [string, number][]) => {
  const { ayar: a } = await ekran();
  return h.ok<EtiketIsiDTO>('kasa', 'POST', '/etiket/is', {
    id: no(++sira),
    ruloSurumu: a.surum,
    satirlar: satirlar.map(([productId, kopya]) => ({ productId, kopya, fiyat: urunler.etiketUrunleri([productId]).get(productId)!.price })),
  });
};
const olsun = async (o: Partial<EtiketIsiDTO>) =>
  vi.waitFor(async () => {
    const is = await isi();
    expect(is).toMatchObject(o);
    return is;
  }, { timeout: 4000, interval: 5 });
const devam = (id: string, sonEtiketCikti: boolean) => vi.waitFor(async () => expect((await h.call('kasa', 'POST', `/etiket/is/${id}/devam`, { sonEtiketCikti })).status).toBe(200));
const yenidenAc = (v: InstanceType<typeof kopruModulu.SanalYazici>) => {
  yazici.etiketKoprusunuKur(v);
  yazici.etiketKoprusuAyarla();
};
/** Yazıcı başka USB kapısında: Windows'taki yolu değişir (seri numarası olmayan yazıcı). `ek`: takılan başka yazıcı */
const kapiDegistir = (v: InstanceType<typeof kopruModulu.SanalYazici>, yol: string, ek: Partial<UsbYazici> = {}) => {
  const asil = v.cihazlar.bind(v);
  v.cihazlar = () => asil().map((c) => ({ ...c, ...ek, yol }));
};
/** Yazıcıya aynı anda giden soru ve yazımların sayısı */
const ustUsteSay = (v: InstanceType<typeof kopruModulu.SanalYazici>) => {
  const say = { suren: 0, ustUste: 0 };
  for (const ad of ['yaz', 'durum'] as const) {
    const asil = v[ad].bind(v) as (...p: unknown[]) => Promise<unknown>;
    (v as unknown as Record<string, unknown>)[ad] = async (...p: unknown[]) => {
      if (say.suren++) say.ustUste++;
      await bir(2);
      return asil(...p).finally(() => say.suren--);
    };
  }
  return say;
};
/** Sayıları hiç değişmeyen yazıcı: bekleyen iş yok, bir etiket kaldı */
const SABIT = '\x02030,0,0,0240,000,0,0,0,000,0,0,0\x03\r\n\x02000,0,0,0,0,2,4,0,00000001,1,000\x03\r\n\x021234,0\x03\r\n';
const HATA = 'ERRORS: 0 00000000 00000000\r\nWARNINGS: 1 00000000 00000001\r\n';
/** `tutulur` diyen yazım bitmez: köprü 15 saniye sonra (burada hemen) bildirir, ancak bırakılınca düşer */
const yazimiTut = (v: InstanceType<typeof kopruModulu.SanalYazici>, tutulur: (metin: string) => boolean, bildir = 0) => {
  const say = { tutulan: 0, birakilan: 0 };
  let red: ((e: Error) => void) | null = null;
  const yaz = v.yaz.bind(v);
  v.yaz = (yol, veri, bekliyor) => {
    if (!tutulur(Buffer.from(veri).toString('latin1'))) return yaz(yol, veri, bekliyor);
    say.tutulan++;
    return new Promise<void>((_, reddet) => {
      red = reddet;
      setTimeout(() => bekliyor?.(), bildir);
    });
  };
  v.iptal = async () => {
    if (!red) return;
    say.birakilan++;
    red(new kopruModulu.EtiketKopruError('iptal', 'Yazım bırakıldı', true));
    red = null;
  };
  return say;
};
const DURAN = '\x02030,0,0,0240,001,0,0,0,000,0,0,0\x03\r\n\x02000,0,0,0,0,2,4,0,00000005,1,000\x03\r\n\x021234,0\x03\r\n';
/** `~HS` yanıtı: bekleyen iş, basılanın kalan etiketi; `kagitsiz` ve `alinmadi` yazıcının kendi söylediği neden */
const durumYaniti = (bekleyen: number, kalan: number, o: { kagitsiz?: boolean; alinmadi?: boolean } = {}) =>
  `\x02030,${o.kagitsiz ? 1 : 0},0,0240,00${bekleyen},0,0,0,000,0,0,0\x03\r\n\x02000,0,0,0,0,2,4,${o.alinmadi ? 1 : 0},0000000${kalan},1,000\x03\r\n\x021234,0\x03\r\n`;
/** Hata listesinde bir şey yok */
const HATASIZ = 'ERRORS: 0 00000000 00000000\r\nWARNINGS: 0 00000000 00000000\r\n';
const yanitYaz = (d: YaziciDurumu, metin: string): YaziciDurumu => ({ ...d, yanit: new Uint8Array(Buffer.from(metin)) });
const sayi = (l: string[], ad: string) => l.filter((x) => x === ad).length;
const sakin = async (l: string[], ms = 60) => {
  const n = l.length;
  await bir(ms);
  expect(l).toHaveLength(n);
};

beforeAll(async () => {
  h = await startApp();
  vt = await import('../server/db/client');
  kopruModulu = await import('../server/lib/etiket-kopru');
  bellek = await import('../server/lib/etiket-bellek');
  yazici = await import('../server/services/etiket-yazici');
  isModulu = await import('../server/services/etiket-is');
  urunler = await import('../server/services/etiket');
  ayar = await import('../server/lib/etiket-ayar');
  const { profilHaber } = await import('../server/sync/panel-profil');
  profilHaber(MAGAZA);
  for (const [who, pin] of Object.entries(PINS)) await h.login(who, pin);
  const categoryId = vt.db.select().from(vt.schema.categories).all()[0]!.id;
  for (const id of ['a', 'b', 'c', ...Array.from({ length: 40 }, (_, n) => `u${n}`)]) vt.db.insert(U()).values({ id, categoryId, name: `Urun ${id}`, price: 100_000, updatedAt: Date.now() }).run();
});
beforeEach(() => {
  Object.assign(isModulu.SURELER, { bekleme: 20, yayin: 0, kimlik: 10, tutulan: 10, hiz: 5, cikti: 15, ilk: 40, izleme: 120, duran: 250 });
  for (const key of ['etiket.yazici', 'etiket.is', 'etiket.is.ilerleme', 'etiket.bellek']) vt.db.delete(vt.schema.syncState).where(eq(vt.schema.syncState.key, key)).run();
  for (const id of ['a', 'b', 'c', ...Array.from({ length: 40 }, (_, n) => `u${n}`)]) fiyat(id, 100_000);
});
afterEach(async () => {
  sanal?.stop();
  sanal = null;
  await vi.waitFor(async () => expect((await ekran()).is?.asama ?? 'bitti').not.toMatch(/suruyor|bekliyor/));
  await bir(30);
});
afterAll(() => {
  yazici.etiketKoprusunuKur(null);
  h.cleanup();
});

describe('kâğıt bitince', () => {
  it('yedinci etikette: yeni etiket gitmez, nedeni yazar, sayı durur; kâğıt takılınca iş kendiliğinden biter, etiket eksilmez', async () => {
    const { cikan, gelen, sorular, kagitTak } = kur({ rulo: 7 });
    await hazir(sorular);
    await basla(['a', 100]);
    const { gonderilen } = await olsun({ asama: 'bekliyor', neden: 'kagit' });
    expect(gonderilen).toBeLessThanOrEqual(16);
    await sakin(gelen);
    expect(await isi()).toMatchObject({ asama: 'bekliyor', neden: 'kagit', gonderilen });
    expect(cikan).toHaveLength(7);
    kagitTak();
    expect(await olsun({ asama: 'bitti' })).toMatchObject({ gonderilen: 100, atlanan: [], yinelenen: 0, silinen: [], bilinmeyen: [] });
    await vi.waitFor(() => expect(cikan).toHaveLength(100));
    expect(gelen).not.toContain('~JA');
    await olsun({ neden: null, yazicida: 0, bilinmeyen: [] });
  });

  it('son etiketlerde: iş kapanır, kart yazıcının nedenini yazar; kâğıt takılınca kalanlar çıkar', async () => {
    const { cikan, sorular, kagitTak } = kur({ rulo: 4 });
    await hazir(sorular);
    await basla(['a', 5]);
    await olsun({ asama: 'bitti', gonderilen: 5, neden: 'kagit' });
    expect((await isi()).yazicida).toBeGreaterThan(0);
    // İzleme beklerken bitmez
    await bir(200);
    expect(await isi()).toMatchObject({ neden: 'kagit', bilinmeyen: [] });
    kagitTak();
    await olsun({ neden: null, yazicida: 0, bilinmeyen: [] });
    expect(cikan).toHaveLength(5);
  });

  it('nedeni USB kapısı söylemezse yazıcının hata listesinden okunur; hiçbiri yoksa "yanıt vermiyor"', async () => {
    for (const [satir, neden] of [['1 00000000 00000004', 'kapak'], ['1 00000000 00000002', 'serit'], ['1 00000000 00000010', 'sicak'], ['0 00000000 00000000', 'hizala'], ['', 'yanit']] as const) {
      const yanit = satir ? new Uint8Array(Buffer.from(`ERRORS: ${satir}\r\nWARNINGS: ${neden === 'hizala' ? 1 : 0} 00000000 0000000${neden === 'hizala' ? 1 : 0}\r\n`)) : new Uint8Array();
      let sus = false;
      const { sorular, gelen } = kur({ cevap: (soru, d) => (!sus ? d : { kagitYok: null, hata: null, yanit: soru === '~HQES' ? yanit : new Uint8Array() }) });
      await hazir(sorular);
      sus = true;
      await basla(['a', 5]);
      await olsun({ asama: 'bekliyor', neden });
      expect(gelen, neden).toEqual([]);
      sus = false;
      await olsun({ asama: 'bitti' });
      sanal!.stop();
      await bir(30);
    }
  });

  it('hiç yanıt vermemiş yazıcıda iş beklemez: etiketler gider, bellek izlenmez', async () => {
    const { v, gelen, sorular } = kur({ cevap: (_s, d) => ({ ...d, kagitYok: null, hata: null, yanit: new Uint8Array() }) });
    await hazir(sorular);
    sorular.length = 0;
    await basla(['a', 12]);
    expect(await olsun({ asama: 'bitti' })).toMatchObject({ gonderilen: 12, yazicida: 0, bilinmeyen: [] });
    expect(gelen).toEqual(['a@100000 x5', 'a@100000 x5', 'a@100000 x2']);
    // Dilindeki soru işte bir kez, sonra yalnız USB kapısı
    expect(sorular.filter(Boolean)).toEqual(['~HS']);
    await sakin(sorular);
    v.takili(false);
    expect(vt.db.select().from(vt.schema.syncState).where(eq(vt.schema.syncState.key, 'etiket.bellek')).all()).toEqual([]);
  });

  describe.each([
    ['yazıcı kâğıtsız bağlandı', async (_v: InstanceType<typeof kopruModulu.SanalYazici>, sorular: string[]) => {
      await hazir(sorular);
      return (await basla(['a', 100])).id;
    }],
    ['sunucu kâğıtsızken yeniden açıldı', async (v: InstanceType<typeof kopruModulu.SanalYazici>, sorular: string[]) => {
      await hazir(sorular);
      sorular.length = 0;
      yazici.etiketKoprusunuKur(null);
      yenidenAc(v);
      await hazir(sorular);
      return (await basla(['a', 100])).id;
    }],
    ['iş kâğıtsızken sürdürüldü', async (v: InstanceType<typeof kopruModulu.SanalYazici>, sorular: string[]) => {
      await hazir(sorular);
      const { id } = await basla(['a', 100]);
      await olsun({ asama: 'bekliyor', neden: 'kagit' });
      v.takili(false);
      await olsun({ asama: 'yarida' });
      v.takili(true);
      await devam(id, false);
      return id;
    }],
  ])('%s', (_ad, hazirla) => {
    it('kâğıt takılınca yazıcıya yeniden sorulur: kâğıt yine bitince durur, fiyatı değişen etiket çıkmaz', async () => {
      const { v, cikan, gelen, sorular, kagitTak } = kur();
      v.kagit(false);
      const id = await hazirla(v, sorular);
      await olsun({ id, asama: 'bekliyor', neden: 'kagit' });
      await bir(60);
      expect(gelen).toEqual([]);
      kagitTak(7);
      await vi.waitFor(() => expect(cikan).toHaveLength(7));
      const { gonderilen } = await olsun({ asama: 'bekliyor', neden: 'kagit' });
      expect(gonderilen).toBeLessThanOrEqual(16);
      expect((await isi()).yazicida).toBeGreaterThan(0);
      await sakin(gelen);
      fiyat('a', 120_000);
      await vi.waitFor(() => expect(gelen).toContain('~JA'));
      kagitTak();
      expect(await olsun({ asama: 'bitti', yazicida: 0 })).toMatchObject({ atlanan: [{ productId: 'a', neden: 'degisti' }] });
      await sakin(cikan);
      expect(cikan).toHaveLength(7);
    });
  });

  describe('kapağı açık bağlanan yazıcı ~HS yanıtı vermiyor', () => {
    const acikKapak = (hataSorusu: boolean) => {
      let acik = true;
      const y = kur({ cevap: (soru, d) => (acik && (soru === '~HS' || (soru === '~HQES' && !hataSorusu)) ? yanitYaz(d, '') : d) });
      y.v.kapak(true);
      return { ...y, kapat: () => ((acik = false), y.v.kapak(false)) };
    };

    it('hata listesi "kapak açık" diyorsa iş onu bekler; kapanınca yazıcının sayısı izlenir', async () => {
      const { cikan, gelen, sorular, kagitTak, kapat } = acikKapak(true);
      kagitTak(7);
      await hazir(sorular);
      expect((await h.call('patron', 'POST', '/etiket/yazici/deneme')).status).toBe(409);
      await basla(['a', 100]);
      await olsun({ asama: 'bekliyor', neden: 'kapak' });
      await bir(80);
      expect(await isi()).toMatchObject({ asama: 'bekliyor', neden: 'kapak' });
      expect(gelen).toEqual([]);
      kapat();
      await vi.waitFor(() => expect(cikan).toHaveLength(7));
      const { gonderilen } = await olsun({ asama: 'bekliyor', neden: 'kagit' });
      expect(gonderilen).toBeLessThanOrEqual(16);
      fiyat('a', 120_000);
      await vi.waitFor(() => expect(gelen).toContain('~JA'));
      kagitTak();
      await olsun({ asama: 'bitti', yazicida: 0 });
      expect(cikan).toHaveLength(7);
    });

    it('hiçbir soruya yanıt vermiyorsa baskı sürer; USB kapısındaki hata kalkınca bir kez daha sorulur', async () => {
      const { v, gelen, sorular, kapat } = acikKapak(false);
      await hazir(sorular);
      const yaz = v.yaz.bind(v);
      v.yaz = async (...p) => (await bir(10), yaz(...p));
      sorular.length = 0;
      const { id } = await basla(['a', 100], ['b', 100]);
      await vi.waitFor(() => expect(gelen.length).toBeGreaterThan(3));
      expect(sayi(sorular, '~HS')).toBe(1);
      kapat();
      await vi.waitFor(() => expect(sayi(sorular, '~HS')).toBeGreaterThan(1));
      fiyat('a', 120_000);
      await vi.waitFor(() => expect(gelen).toContain('~JA'));
      await olsun({ id, asama: 'bitti', yazicida: 0 });
    });
  });

  // Yazıcının yarım bıraktığı etiket kâğıt takılınca baştan basılır: sayıları boş olsa da o etiket daha içeride
  it.each([['takılı kaldı', false], ['bu sırada kablosu çıkıp takıldı', true]])('son etiket yarımken nedenini ~HS yanıtında söyleyen yazıcı (%s): neden yazar, fiyatı değişen etiket çıkmaz', async (_ad, kablo) => {
    let kagitsiz = false;
    const y: ReturnType<typeof kur> = kur({ rulo: 1, cevap: (soru, d) => ({ ...d, kagitYok: null, hata: null, yanit: kagitsiz && soru === '~HS' ? new Uint8Array(Buffer.from(durumYaniti(0, 0, { kagitsiz: true }))) : d.yanit }) });
    y.v.on('etiket', () => (kagitsiz = true));
    await hazir(y.sorular);
    await basla(['a', 2]);
    await olsun({ asama: 'bitti', neden: 'kagit' });
    if (kablo) {
      y.v.takili(false);
      await bir(30);
      y.v.takili(true);
    }
    await bir(100);
    expect(await isi()).toMatchObject({ neden: 'kagit', yazicida: 1 });
    fiyat('a', 120_000);
    await vi.waitFor(() => expect(y.gelen).toContain('~JA'));
    y.v.removeAllListeners('etiket');
    kagitsiz = false;
    let sonra = 0;
    y.v.on('etiket', () => sonra++);
    y.kagitTak();
    expect(await olsun({ neden: null, yazicida: 0 })).toMatchObject({ atlanan: [{ productId: 'a', neden: 'degisti' }] });
    await bir(60);
    expect(sonra).toBe(0);
  });

  it('nedenini ~HS yanıtında söyleyen yazıcı: kâğıt takılınca son etiket de çıkmış sayılır', async () => {
    let kagitsiz = false;
    const { v, sorular } = kur({ cevap: (soru, d) => (kagitsiz && soru === '~HS' ? yanitYaz(d, durumYaniti(0, 0, { kagitsiz: true })) : d) });
    v.on('etiket', () => (kagitsiz = true));
    await hazir(sorular);
    await basla(['a', 1]);
    await olsun({ asama: 'bitti', neden: 'kagit', yazicida: 1 });
    kagitsiz = false;
    await olsun({ neden: null, yazicida: 0, bilinmeyen: [], atlanan: [] });
  });

  it('sayıları boşaldıktan sonra susan yazıcının son etiketi, yeniden yanıt verince hemen çıkmış sayılmaz', async () => {
    isModulu.SURELER.cikti = 100;
    let hal: 'dolu' | 'bos' | 'sus' = 'dolu';
    const { gelen, sorular } = kur({ cevap: (soru, d) => (!soru.startsWith('~H') || soru === '~HI' ? d : { kagitYok: null, hata: null, yanit: new Uint8Array(Buffer.from(hal === 'sus' ? '' : soru === '~HQES' ? HATASIZ : durumYaniti(0, hal === 'bos' ? 0 : 1))) }) });
    await hazir(sorular);
    await basla(['a', 1]);
    await olsun({ asama: 'bitti' });
    hal = 'bos';
    await bir(40);
    hal = 'sus';
    await olsun({ neden: 'yanit' });
    await bir(120);
    hal = 'bos';
    await olsun({ neden: null });
    fiyat('a', 120_000);
    await vi.waitFor(() => expect(gelen).toContain('~JA'), { timeout: 300 });
  });

  it('dilindeki soruya hiç yanıt vermeyen yazıcı: kâğıt beklenirken sorulmaz, takılınca bir kez daha sorulur', async () => {
    const { v, gelen, sorular, kagitTak } = kur({ cevap: (_s, d) => ({ ...d, yanit: new Uint8Array() }) });
    v.kagit(false);
    await hazir(sorular);
    sorular.length = 0;
    await basla(['a', 12]);
    await olsun({ asama: 'bekliyor', neden: 'kagit' });
    await bir(80);
    expect(sorular.filter(Boolean)).toEqual(['~HS']);
    expect(gelen).toEqual([]);
    kagitTak();
    expect(await olsun({ asama: 'bitti' })).toMatchObject({ gonderilen: 12, yazicida: 0, bilinmeyen: [] });
    expect(sorular.filter(Boolean)).toEqual(['~HS', '~HS']);
  });

  it('etiketi ayıran yazıcı alınmayı bekliyorsa öyle yazar', async () => {
    let bekler = true;
    const { sorular } = kur({
      cevap: (soru, d) => (soru === '~HS' && bekler ? { ...d, yanit: new Uint8Array(Buffer.from('\x02030,0,0,0240,002,0,0,0,000,0,0,0\x03\r\n\x02000,0,0,0,0,1,4,1,00000004,1,000\x03\r\n\x021234,0\x03\r\n')) } : d),
    });
    await hazir(sorular);
    await basla(['a', 20]);
    await olsun({ asama: 'bekliyor', neden: 'alinmadi' });
    bekler = false;
    await olsun({ asama: 'bitti', gonderilen: 20 });
  });
});

describe('fiyat değişince', () => {
  it('kâğıt yokken: önce bellek silinir, eski fiyat bir daha çıkmaz, değişen listelenir, öbürü yeniden gider', async () => {
    const { cikan, gelen, sorular, kagitTak } = kur({ rulo: 7 });
    await hazir(sorular);
    await basla(['a', 8], ['b', 20]);
    await olsun({ asama: 'bekliyor', neden: 'kagit' });
    const once = gelen.length;
    fiyat('a', 120_000);
    await vi.waitFor(() => expect(gelen.length).toBeGreaterThan(once));
    expect(gelen[once]).toBe('~JA');
    await bir(60);
    expect(gelen.slice(once).every((x) => x === '~JA')).toBe(true);
    kagitTak();
    const is = await olsun({ asama: 'bitti' });
    await vi.waitFor(async () => expect((await isi()).yazicida).toBe(0));
    expect(cikan.slice(7)).not.toContain('a@100000');
    expect(cikan).not.toContain('a@120000');
    expect(sayi(cikan, 'b@100000')).toBeGreaterThanOrEqual(20);
    const [a] = is.atlanan;
    expect(is.atlanan).toMatchObject([{ productId: 'a', neden: 'degisti' }]);
    // Kaçının çıktığı bilinmez: söylenen üst sınırdır
    expect(a!.belirsiz).toBeGreaterThan(0);
    expect(a!.gonderilen + a!.belirsiz).toBeGreaterThanOrEqual(7);
    expect(sayi(cikan, 'b@100000') - 20).toBeLessThanOrEqual(is.yinelenen);
  });

  it('kapanan işte: silinenler listelenir, kendiliğinden basılmaz; değişmeyen de listeye eklenebilir', async () => {
    const { cikan, gelen, sorular, kagitTak } = kur({ rulo: 2 });
    await hazir(sorular);
    await basla(['a', 1], ['b', 1], ['c', 1], ['u1', 1]);
    await olsun({ asama: 'bitti', neden: 'kagit' });
    fiyat('c', 90_000);
    await vi.waitFor(() => expect(gelen).toContain('~JA'));
    kagitTak();
    const is = await olsun({ asama: 'bitti', neden: null, yazicida: 0 });
    expect(cikan).toEqual(['a@100000', 'b@100000']);
    expect(is.atlanan).toMatchObject([{ productId: 'c', neden: 'degisti', gonderilen: 0, belirsiz: 1 }]);
    expect(is.silinen).toEqual(expect.arrayContaining([{ productId: 'u1', ad: 'Urun u1', kopya: 1, eski: false, degisti: false }]));
    expect(is.silinen.some((s) => s.degisti)).toBe(false);
    expect(is.kalan).toEqual(expect.arrayContaining([{ productId: 'c', kopya: 1, eski: false }, { productId: 'u1', kopya: 1, eski: false }]));
    await sakin(cikan);
  });

  it('önceki işin etiketi yazıcıdayken: yeni iş başlamadan bellek silinir, silinenler yeni işin kartında yazar', async () => {
    const { cikan, gelen, sorular, kagitTak } = kur({ rulo: 1 });
    await hazir(sorular);
    await basla(['a', 3]);
    await olsun({ asama: 'bitti', neden: 'kagit' });
    isModulu.SURELER.hiz = isModulu.SURELER.bekleme = 400;
    await bir(30);
    fiyat('a', 110_000);
    const { id } = await basla(['b', 2]);
    isModulu.SURELER.hiz = 5;
    isModulu.SURELER.bekleme = 20;
    await vi.waitFor(() => expect(gelen).toContain('~JA'), { timeout: 3000 });
    expect(gelen.indexOf('~JA')).toBeLessThan(gelen.includes('b@100000 x2') ? gelen.indexOf('b@100000 x2') : Infinity);
    kagitTak();
    const is = await olsun({ id, asama: 'bitti', yazicida: 0 });
    expect(is.silinen).toMatchObject([{ productId: 'a', kopya: 3, degisti: true }]);
    await vi.waitFor(() => expect(cikan).toEqual(['a@100000', 'b@100000', 'b@100000']));
  });

  describe('kapanan işin silinenleri ve çıktığı bilinmeyenleri', () => {
    const silindi = async () => {
      const y = kur({ rulo: 1 });
      await hazir(y.sorular);
      const { id } = await basla(['a', 2], ['b', 1]);
      await olsun({ asama: 'bitti', neden: 'kagit' });
      fiyat('a', 110_000);
      await olsun({ id, silinen: [{ productId: 'b', ad: 'Urun b', kopya: 1, eski: false, degisti: false }] });
      return { ...y, id };
    };
    const SILINEN = expect.arrayContaining([
      { productId: 'a', ad: 'Urun a', kopya: 2, eski: false, degisti: true },
      { productId: 'b', ad: 'Urun b', kopya: 1, eski: false, degisti: false },
    ]) as never;
    const goruldu = (id: string, productIds?: string[]) => h.ok<EtiketIsiDTO>('kasa', 'POST', `/etiket/is/${id}/goruldu`, productIds ? { productIds } : {});

    it('sonraki işlerin kartında da yazar; kapatılınca taşınmaz', async () => {
      const { cikan, kagitTak } = await silindi();
      kagitTak();
      for (const ad of ['c', 'u1']) {
        const { id } = await basla([ad, 1]);
        const is = await olsun({ id, asama: 'bitti', yazicida: 0, silinen: SILINEN });
        expect(is.silinen).toHaveLength(2);
        expect(is.kalan).toHaveLength(2);
      }
      await vi.waitFor(() => expect(cikan).toEqual(['a@100000', 'c@100000', 'u1@100000']));
      const { id } = await isi();
      expect((await goruldu(id)).silinen).toHaveLength(2);
      expect((await basla(['c', 1])).silinen).toEqual([]);
      await olsun({ asama: 'bitti', silinen: [] });
    });

    it('süren işin kartı yalnız silinenleri yeniden basmaya sunar, kendi basacaklarını değil; durdurulunca onlar da eklenir', async () => {
      const { kagitTak } = await silindi();
      const { id } = await basla(['c', 2]);
      await olsun({ id, asama: 'bekliyor', neden: 'kagit' });
      const adet = (is: EtiketIsiDTO) => is.kalan.map((x) => [x.productId, x.kopya]).sort();
      expect(adet(await isi())).toEqual([['a', 2], ['b', 1]]);
      await h.ok('kasa', 'POST', `/etiket/is/${id}/iptal`);
      expect(adet(await olsun({ id, asama: 'iptal' }))).toEqual([['a', 2], ['b', 1], ['c', 2]]);
      kagitTak();
      await olsun({ id, yazicida: 0 });
    });

    it('listeye geri alınan ürün taşınmaz, öbürü taşınır; sonradan silinen yine taşınır', async () => {
      const { id, kagitTak } = await silindi();
      await goruldu(id, ['a']);
      kagitTak(1);
      const ikinci = await basla(['c', 2]);
      expect(ikinci.silinen.map((s) => s.productId)).toEqual(['b']);
      await olsun({ id: ikinci.id, asama: 'bitti', neden: 'kagit' });
      await goruldu(ikinci.id);
      fiyat('c', 90_000);
      await olsun({ id: ikinci.id, atlanan: [expect.objectContaining({ productId: 'c', belirsiz: 2 })] as never });
      expect((await basla(['u1', 1])).silinen).toEqual([{ productId: 'c', ad: 'Urun c', kopya: 2, eski: false, degisti: true }]);
      kagitTak();
      await olsun({ asama: 'bitti', yazicida: 0 });
    });

    it('yazıcı kapanınca çıktığı bilinmeyenler de taşınır', async () => {
      const { v, sorular, kagitTak } = kur({ rulo: 1 });
      await hazir(sorular);
      await basla(['a', 3]);
      await olsun({ asama: 'bitti', neden: 'kagit' });
      await v.kapatAc();
      kagitTak();
      await olsun({ yazicida: 0, bilinmeyen: [{ ad: 'Urun a', kopya: 3 }] });
      await vi.waitFor(() => expect(bellek.bellekKopuk()).toBe(false));
      const { id } = await basla(['b', 1]);
      await olsun({ id, asama: 'bitti', yazicida: 0, bilinmeyen: [{ ad: 'Urun a', kopya: 3 }] });
      await goruldu(id);
      expect((await basla(['c', 1])).bilinmeyen).toEqual([]);
      await olsun({ asama: 'bitti' });
    });
  });

  it('baskı sürerken: bellekteki eski fiyat silinir, söylenen üst sınır çıkanı kapsar', async () => {
    const { cikan, gelen, sorular } = kur({ hiz: 12 });
    await hazir(sorular);
    await basla(['a', 40], ['b', 5]);
    await vi.waitFor(() => expect(cikan.length).toBeGreaterThan(8));
    fiyat('a', 70_000);
    const is = await olsun({ asama: 'bitti' });
    await vi.waitFor(() => expect(sayi(cikan, 'b@100000')).toBe(5));
    expect(gelen).toContain('~JA');
    expect(sayi(cikan, 'a@100000')).toBeLessThan(25);
    expect(sayi(cikan, 'a@100000')).toBeLessThanOrEqual(is.atlanan[0]!.gonderilen + is.atlanan[0]!.belirsiz);
    expect(sayi(cikan, 'a@100000')).toBeGreaterThanOrEqual(is.atlanan[0]!.gonderilen);
    expect(cikan).not.toContain('a@70000');
  });

  it('silindiği halde dolu olduğunu söyleyen yazıcı nedenini de söylüyorsa yeni etiket gitmez; neden kalkınca da hemen değil', async () => {
    Object.assign(isModulu.SURELER, { izleme: 200, duran: 400 });
    let neden = true;
    let dolu = false;
    const { gelen, sorular, kagitTak } = kur({ rulo: 3, cevap: (soru, d) => (dolu ? { kagitYok: null, hata: null, yanit: new Uint8Array(Buffer.from(soru === '~HS' ? DURAN : neden ? HATA : '')) } : d) });
    await hazir(sorular);
    await basla(['a', 20], ['b', 1]);
    await olsun({ asama: 'bekliyor', neden: 'kagit' });
    dolu = true;
    const son = gelen.length;
    fiyat('a', 60_000);
    kagitTak();
    await olsun({ asama: 'bekliyor', neden: 'hizala' });
    await bir(300);
    expect(await isi()).toMatchObject({ asama: 'bekliyor', neden: 'hizala' });
    expect(gelen.slice(son).length).toBeGreaterThan(2);
    neden = false;
    await bir(120);
    expect(gelen.slice(son).every((x) => x === '~JA')).toBe(true);
    await vi.waitFor(() => expect(gelen.at(-1)).toBe('b@100000 x1'));
    await olsun({ asama: 'bitti', atlanan: [{ productId: 'a', ad: 'Urun a', neden: 'degisti', gonderilen: 0, belirsiz: expect.any(Number) as number }] });
  });

  it('silinmesi beklenen yazıcıya nedeni sorulmadan yeni etiket gitmez, süresi iki bakış arasında dolsa da', async () => {
    let dolu = false;
    const { gelen, sorular, kagitTak } = kur({ rulo: 3, cevap: (soru, d) => (dolu ? { kagitYok: null, hata: null, yanit: new Uint8Array(Buffer.from(soru === '~HS' ? DURAN : HATA)) } : d) });
    await hazir(sorular);
    await basla(['a', 20], ['b', 1]);
    await olsun({ asama: 'bekliyor', neden: 'kagit' });
    dolu = true;
    // Süre ilk bakışta dolmamış, hemen ardından dolmuş görünür
    let bakis = 0;
    const asil = isModulu.SURELER.izleme;
    Object.defineProperty(isModulu.SURELER, 'izleme', { configurable: true, enumerable: true, get: () => (bellek.bellekSilindi() && bakis++ % 2 ? 0 : 100_000) });
    fiyat('a', 60_000);
    kagitTak();
    await vi.waitFor(() => expect(bakis).toBeGreaterThan(8));
    Object.defineProperty(isModulu.SURELER, 'izleme', { configurable: true, enumerable: true, writable: true, value: asil });
    expect(gelen).not.toContain('b@100000 x1');
    await olsun({ asama: 'bekliyor', neden: 'hizala' });
    dolu = false;
    await olsun({ asama: 'bitti' });
  });

  it('sayıları hiç değişmeyen yazıcıda bellek silindikten sonra gelen iş süresi dolunca başlar', async () => {
    const { v, gelen, sorular } = kur({ cevap: (soru, d) => (soru === '~HS' ? yanitYaz(d, SABIT) : soru === '~HQES' ? yanitYaz(d, '') : d) });
    // Süre silme komutunun gittiği andan ölçülür: testin onu görmesi yüklü makinede gecikir
    let silindi = 0;
    const yaz = v.yaz.bind(v);
    v.yaz = (yol, veri, bekliyor) => {
      if (Buffer.from(veri).toString('latin1').startsWith('~JA')) silindi ||= Date.now();
      return yaz(yol, veri, bekliyor);
    };
    await hazir(sorular);
    await basla(['a', 1]);
    await olsun({ asama: 'bitti' });
    fiyat('a', 110_000);
    await vi.waitFor(() => expect(gelen).toContain('~JA'));
    await basla(['b', 1]);
    await vi.waitFor(() => expect(gelen.at(-1)).toBe('b@100000 x1'), { timeout: 2000 });
    expect(Date.now() - silindi).toBeGreaterThanOrEqual(100);
    await olsun({ asama: 'bitti' });
    // Kaydı eski süreçten kalan da, iş gelmeden izlenirken de
    fiyat('b', 110_000);
    await vi.waitFor(() => expect(bellek.bellekSilindi()).toBe(true));
    yazici.etiketKoprusunuKur(null);
    yenidenAc(v);
    expect(bellek.bellekSilindi()).toBe(true);
    await vi.waitFor(() => expect(bellek.bellekSilindi()).toBe(false), { timeout: 2000 });
    await basla(['c', 1]);
    await vi.waitFor(() => expect(gelen.at(-1)).toBe('c@100000 x1'), { timeout: 2000 });
  });

  it('bellek silindikten sonra susan yazıcının sustuğu süre sayılmaz', async () => {
    let sus = false;
    const { gelen, sorular } = kur({ cevap: (soru, d) => (sus || soru === '~HQES' ? { ...yanitYaz(d, ''), kagitYok: null, hata: null } : soru === '~HS' ? yanitYaz(d, SABIT) : d) });
    await hazir(sorular);
    await basla(['a', 1]);
    await olsun({ asama: 'bitti' });
    sus = true;
    fiyat('a', 110_000);
    await vi.waitFor(() => expect(gelen).toContain('~JA'));
    await basla(['b', 1]);
    await olsun({ asama: 'bekliyor', neden: 'yanit' });
    await bir(200);
    sus = false;
    await bir(60);
    expect(gelen).not.toContain('b@100000 x1');
    await vi.waitFor(() => expect(gelen.at(-1)).toBe('b@100000 x1'));
  });

  it.each([
    ['yalnız onu', durumYaniti(0, 1), 0],
    ['ondan çoğunu, eskiler silinmemiş', durumYaniti(1, 3), 1],
  ])('bellek silindikten sonra gönderilen deneme etiketi: yazıcı %s sayıyorsa', async (_ad, hs, silme) => {
    let tut = false;
    const { cikan, gelen, sorular, kagitTak } = kur({ rulo: 1, cevap: (soru, d) => (tut && soru === '~HS' ? { ...yanitYaz(d, hs), kagitYok: null, hata: null } : d) });
    await hazir(sorular);
    await basla(['a', 3]);
    await olsun({ asama: 'bitti', neden: 'kagit' });
    fiyat('a', 120_000);
    await vi.waitFor(() => expect(gelen).toContain('~JA'));
    expect(await h.ok<DenemeSonucuDTO>('patron', 'POST', '/etiket/yazici/deneme')).toMatchObject({ bekliyor: false, neden: 'kagit' });
    const son = gelen.length;
    expect(gelen[son - 1]).toBe('? x1');
    // Kâğıt takıldı, yazıcı basmaya daha başlamadı
    tut = true;
    await bir(60);
    expect(gelen.slice(son).length > 0).toBe(silme > 0);
    tut = false;
    kagitTak();
    await olsun({ neden: null, yazicida: 0 });
    await bir(30);
    expect(cikan).toEqual(silme ? ['a@100000'] : ['a@100000', '?']);
  });

  it('deneme etiketinin yazımı takılıyken: yazım bırakılır, yazıcı kapatılıp açılınca eski fiyat çıkmaz', async () => {
    const { v, cikan, sorular, kagitTak } = kur({ rulo: 1 });
    await hazir(sorular);
    await basla(['a', 5]);
    await olsun({ asama: 'bitti', neden: 'kagit' });
    const say = yazimiTut(v, (m) => m.includes('^GFA'));
    expect(await h.ok<DenemeSonucuDTO>('patron', 'POST', '/etiket/yazici/deneme')).toMatchObject({ bekliyor: true });
    await bir(80);
    // Değişen yokken yazım sürer
    expect(say).toEqual({ tutulan: 1, birakilan: 0 });
    fiyat('a', 120_000);
    await vi.waitFor(() => expect(say.birakilan).toBe(1));
    await vi.waitFor(async () => expect((await ekran()).yazici).toMatchObject({ deneme: null, yarim: true }));
    await v.kapatAc();
    kagitTak();
    await sakin(cikan);
    expect(cikan).toEqual(['a@100000']);
  });
});

describe('durdurma ve bekletmeme', () => {
  const ISLER: [string, [string, number][]][] = [
    ['bir ürün, 50 kopya', [['a', 50]]],
    ['40 ürün, birer', Array.from({ length: 40 }, (_, n): [string, number] => [`u${n}`, 1])],
  ];
  it.each(ISLER)('%s: durdurunca en çok on etiket daha çıkar, sayı doğru kalır', async (_ad, satirlar) => {
    // Yazıcı, etiketlerin çiziminden yavaştır: hız gözetilmezse sıra yazıcıda birikir
    const { cikan, sorular } = kur({ hiz: 60 });
    await hazir(sorular);
    const { id } = await basla(...satirlar);
    await vi.waitFor(() => expect(cikan.length).toBeGreaterThan(4), { timeout: 4000 });
    const once = cikan.length;
    await h.ok('kasa', 'POST', `/etiket/is/${id}/iptal`);
    const is = await olsun({ asama: 'iptal' });
    await olsun({ asama: 'iptal', yazicida: 0, neden: null });
    await sakin(cikan);
    expect(cikan.length - once).toBeLessThanOrEqual(10);
    expect(cikan).toHaveLength(is.gonderilen);
    expect(is.kalan.reduce((n, k) => n + k.kopya, 0)).toBe(satirlar.reduce((n, s) => n + s[1], 0) - is.gonderilen);
  });

  it.each([['ilk', 0], ['yinelenen', 1]])('belleği silen %s komut takılıyken durdurulan iş durur, basılacakları listelenir', async (_ad, gecen) => {
    let dolu = false;
    const { v, sorular } = kur({ rulo: 7, cevap: (soru, d) => (dolu ? { kagitYok: null, hata: null, yanit: new Uint8Array(Buffer.from(soru === '~HS' ? DURAN : '')) } : d) });
    await hazir(sorular);
    const { id } = await basla(['a', 8], ['b', 20]);
    await olsun({ asama: 'bekliyor', neden: 'kagit' });
    dolu = gecen > 0;
    let n = 0;
    const say = yazimiTut(v, (m) => m.startsWith('~JA') && n++ >= gecen, 60);
    fiyat('a', 120_000);
    await vi.waitFor(() => expect(say.tutulan).toBe(1));
    await h.ok('kasa', 'POST', `/etiket/is/${id}/iptal`);
    const is = await olsun({ asama: 'iptal' });
    expect(is).toMatchObject({ sonEtiket: null });
    expect(is.kalan.find((k) => k.productId === 'b')!.kopya).toBeGreaterThan(0);
  });

  it('belleği silen komut takılırsa ve iş durdurulmadıysa yarıda kalır', async () => {
    const { v, sorular } = kur({ rulo: 7 });
    await hazir(sorular);
    await basla(['a', 8], ['b', 20]);
    await olsun({ asama: 'bekliyor', neden: 'kagit' });
    yazimiTut(v, (m) => m.startsWith('~JA'));
    fiyat('a', 120_000);
    await olsun({ asama: 'yarida' });
  });

  it('biten işin ardından ikinci iş beklemeden başlar; izleme ve iş aynı anda yazmaz', async () => {
    const { v, cikan, sorular } = kur({ hiz: 10 });
    await hazir(sorular);
    const say = ustUsteSay(v);
    await basla(['a', 1]);
    await olsun({ asama: 'bitti' });
    await basla(['b', 1]);
    await olsun({ asama: 'bitti' });
    await basla(['c', 1]);
    await olsun({ asama: 'bitti', yazicida: 0 });
    await vi.waitFor(() => expect(cikan).toEqual(['a@100000', 'b@100000', 'c@100000']));
    expect(say.ustUste).toBe(0);
  });

  it('kimlik sorusu sürerken gelen iş, ardından sıraya giren izlemeden önce başlar; ikisi aynı anda yazmaz', async () => {
    Object.assign(isModulu.SURELER, { kimlik: 150, bekleme: 1000 });
    let birak = () => {};
    let kimlik = 0;
    const { v, gelen, kagitTak } = kur({
      rulo: 1,
      cevap: async (soru, d) => {
        if (soru !== '~HI') return d;
        if (++kimlik === 2) await new Promise<void>((tamam) => (birak = tamam));
        return yanitYaz(d, '');
      },
    });
    const say = ustUsteSay(v);
    await vi.waitFor(() => expect(kimlik).toBe(1));
    await basla(['a', 3]);
    await olsun({ asama: 'bitti', neden: 'kagit' });
    await vi.waitFor(() => expect(kimlik).toBe(2));
    const istek = basla(['b', 2]);
    await bir(30);
    // Fiyat değişince izleme de sıraya girer, işin arkasına
    fiyat('a', 110_000);
    await bir(30);
    expect(gelen).toEqual(['a@100000 x3']);
    birak();
    const { id } = await istek;
    isModulu.SURELER.bekleme = 20;
    await vi.waitFor(() => expect(gelen).toContain('~JA'));
    kagitTak();
    const is = await olsun({ id, asama: 'bitti', yazicida: 0 });
    expect(is.silinen).toMatchObject([{ productId: 'a', kopya: 3, degisti: true }]);
    expect(say.ustUste).toBe(0);
    expect(sayi(gelen, 'b@100000 x2')).toBe(1);
  });

  it('izleme yazıcıya nedenini soracakken gelen iş: yazıcıda bekleyenler unutulmaz, fiyatı değişen silinir', async () => {
    let duruyor = true;
    const istek: Promise<EtiketIsiDTO>[] = [];
    let gonder = false;
    const y: ReturnType<typeof kur> = kur({
      cevap: async (soru, d) => {
        if (!duruyor) return d;
        if (soru === '~HQES') return yanitYaz(d, 'ERRORS: 0 00000000 00000000\r\nWARNINGS: 1 00000000 00000001\r\n');
        // Yazıcı ilk işten önce boştu
        if (soru !== '~HS' || !y.gelen.length) return d;
        if (gonder) {
          gonder = false;
          istek.push(basla(['b', 1]));
          await bir(40);
        }
        return yanitYaz(d, DURAN);
      },
    });
    const { gelen, sorular } = y;
    await hazir(sorular);
    await basla(['a', 3]);
    await olsun({ asama: 'bitti', neden: 'hizala' });
    // Sıradaki tur, yazıcıya nedenini soracak kadar sonra
    isModulu.SURELER.hiz = isModulu.SURELER.bekleme = 200;
    await bir(40);
    gonder = true;
    await vi.waitFor(() => expect(istek).toHaveLength(1));
    const { id } = await istek[0]!;
    expect((await isi()).bilinmeyen).toEqual([]);
    Object.assign(isModulu.SURELER, { hiz: 5, bekleme: 20 });
    fiyat('a', 110_000);
    await vi.waitFor(() => expect(gelen).toContain('~JA'));
    duruyor = false;
    const is = await olsun({ id, asama: 'bitti', yazicida: 0 });
    expect(is.silinen).toMatchObject([{ productId: 'a', kopya: 3, degisti: true }]);
  });

  it('sayacı duran yazıcı: izleme biter, etiketlerin çıktığı bilinmez denir; ikinci iş bir saniyeden önce gider', async () => {
    Object.assign(isModulu.SURELER, { hiz: 300, ilk: 700, bekleme: 2000 });
    const { gelen, sorular } = kur({ cevap: (soru, d) => (soru === '~HS' ? yanitYaz(d, DURAN) : d) });
    await hazir(sorular);
    const basi = Date.now();
    await basla(['a', 1]);
    await vi.waitFor(() => expect(gelen).toEqual(['a@100000 x1']), { timeout: 1200 });
    await olsun({ asama: 'bitti' });
    await olsun({ bilinmeyen: [{ ad: 'Urun a', kopya: 1 }] });
    const ikinci = Date.now();
    await basla(['b', 1]);
    await vi.waitFor(() => expect(gelen).toEqual(['a@100000 x1', 'b@100000 x1']), { timeout: 1200 });
    expect(Date.now() - ikinci).toBeLessThan(1100);
    expect(ikinci - basi).toBeGreaterThan(0);
  });

  it.each([
    ['nedenini söylemeden sustu', '', HATASIZ],
    ['etiketin alınmasını bekledi', durumYaniti(0, 3, { alinmadi: true }), HATASIZ],
    ['etiketlerin arasını bulamadı', durumYaniti(0, 3), HATA],
  ])('kapanan işte yazıcı %s, sonra aynı sayıyı söyledi: izleme hemen bitmez, fiyatı değişen etiket çıkmaz', async (_ad, hs, hqes) => {
    let engel = false;
    const y: ReturnType<typeof kur> = kur({
      rulo: 2,
      cevap: (soru, d) => {
        const durum = { ...d, kagitYok: null, hata: null };
        if (y.cikan.length !== 2 || soru === '~HI') return durum;
        return yanitYaz(durum, soru === '~HS' ? (engel ? hs : durumYaniti(0, 3)) : soru === '~HQES' && (!engel || hs) ? (engel ? hqes : HATASIZ) : '');
      },
    });
    await hazir(y.sorular);
    await basla(['a', 5]);
    await vi.waitFor(() => expect(y.cikan).toHaveLength(2));
    await olsun({ asama: 'bitti', yazicida: 3 });
    engel = true;
    await vi.waitFor(async () => expect((await isi()).neden).not.toBeNull());
    await bir(200);
    engel = false;
    await olsun({ neden: null });
    await bir(40);
    expect(await isi()).toMatchObject({ yazicida: 3, bilinmeyen: [] });
    fiyat('a', 120_000);
    await vi.waitFor(() => expect(y.gelen).toContain('~JA'));
    y.kagitTak();
    await olsun({ yazicida: 0, bilinmeyen: [] });
    await sakin(y.cikan);
    expect(y.cikan).toHaveLength(2);
  });

  it('hata sorusuna yanıt vermeyen, sayacı duran yazıcıya hata sorusu bağlanınca bir kez gider, izleme yinelemez', async () => {
    const { v, sorular } = kur({ cevap: (soru, d) => (soru === '~HS' ? yanitYaz(d, SABIT) : soru === '~HQES' ? yanitYaz(d, '') : d) });
    await hazir(sorular);
    // Bağlanınca sorulur: ilk yanıtsız soru gelen işi bekletmez
    expect(sayi(sorular, '~HQES')).toBe(1);
    const bas = async (id: string) => {
      await basla([id, 1]);
      await olsun({ asama: 'bitti', bilinmeyen: expect.arrayContaining([{ ad: `Urun ${id}`, kopya: 1 }]) as never });
    };
    await bas('a');
    expect(sayi(sorular, '~HQES')).toBe(1);
    await bas('b');
    expect(sayi(sorular, '~HQES')).toBe(1);
    v.takili(false);
    v.takili(true);
    await bir(30);
    await bas('c');
    expect(sayi(sorular, '~HQES')).toBe(2);
  });

  // Gerçek köprüde yanıtlanan her soru en az 270 ms sürer
  it.each([0, 50, 150, 280])('sayacı duran yazıcı, soru %i ms: izlemenin gördüğü duruş sayılır, ikinci iş bir saniyeden önce gider', async (sure) => {
    Object.assign(isModulu.SURELER, { bekleme: 2000, hiz: 300, cikti: 1000, ilk: 700, izleme: 5000, duran: 30_000 });
    const { v, gelen, sorular } = kur({
      cevap: async (soru, d) => {
        await bir(sure);
        return soru === '~HS' ? yanitYaz(d, DURAN) : d;
      },
    });
    await hazir(sorular);
    await bir(sure);
    await basla(['a', 1]);
    await vi.waitFor(() => expect(gelen).toEqual(['a@100000 x1']), { timeout: 2000 });
    // Hemen ardından gelen iş de en çok iki kez sorar
    await olsun({ asama: 'bitti' });
    await basla(['b', 1]);
    const once = sorular.length;
    let sorulan = 0;
    const yaz = v.yaz.bind(v);
    v.yaz = (...p) => ((sorulan ||= sorular.length - once), yaz(...p));
    await vi.waitFor(() => expect(gelen).toHaveLength(2), { timeout: 2000 });
    if (sure === 280) expect(sorulan).toBeLessThanOrEqual(2);
    await olsun({ asama: 'bitti' });
    await bir(1200);
    const ucuncu = Date.now();
    await basla(['c', 1]);
    await vi.waitFor(() => expect(gelen).toHaveLength(3), { timeout: 2000, interval: 5 });
    expect(Date.now() - ucuncu).toBeLessThan(1000);
    await olsun({ asama: 'bitti' });
  });

  // Etiketi 0,5-0,85 saniyede basan yazıcı, her süre beşte bir: sayacı ilk öbeğin beklediği sürede hep aynı görünebilir
  describe.each([100, 130, 170])('etiketi %i ms süren yazıcı', (hiz) => {
    it.each<[string, number[]]>([['20 etiketlik işin', [20]], ['beşer etiketlik altı işin', [5, 5, 5, 5, 5, 5]], ['birer etiketlik sekiz işin', [5, 5, 1, 1, 1, 1, 1, 1, 1, 1]]])('%s hemen ardından gelen iş durdurulunca da en çok on etiket daha çıkar', async (_ad, isler) => {
      Object.assign(isModulu.SURELER, { bekleme: 400, hiz: 60, cikti: 200, ilk: 140, izleme: 1000, duran: 6000 });
      const { cikan, gelen, sorular } = kur({ hiz, cevap: async (_s, d) => (await bir(56), d) });
      await hazir(sorular);
      await bir(150);
      const bitir = (id: string, o: Partial<EtiketIsiDTO>) => vi.waitFor(async () => expect(await isi()).toMatchObject({ id, ...o }), { timeout: 15_000, interval: 5 });
      for (const kopya of isler) await bitir((await basla(['a', kopya])).id, { asama: 'bitti' });
      const { id } = await basla(['b', 50]);
      await vi.waitFor(() => expect(gelen.some((x) => x.startsWith('b@'))).toBe(true), { timeout: 5000, interval: 5 });
      await h.ok('kasa', 'POST', `/etiket/is/${id}/iptal`);
      await bitir(id, { asama: 'iptal' });
      const giden = gelen.reduce((n, x) => n + Number(/ x(\d+)$/.exec(x)![1]), 0);
      expect(giden - cikan.length).toBeLessThanOrEqual(10);
    });
  });

  it('sayacı duran yazıcıda ikinci işin ilk etiketi hemen, ilk öbeğin kalanı duruş kesinleşince gider', async () => {
    const { gelen, sorular } = kur({ cevap: (soru, d) => (soru === '~HS' ? yanitYaz(d, DURAN) : soru === '~HQES' ? yanitYaz(d, HATASIZ) : d) });
    await hazir(sorular);
    await basla(['a', 1]);
    await olsun({ asama: 'bitti' });
    await basla(['b', 4]);
    await olsun({ asama: 'bitti', gonderilen: 4 });
    expect(gelen).toEqual(['a@100000 x1', 'b@100000 x1', 'b@100000 x3']);
  });

  it('sayacı bir nedenle duran yazıcıya ilk etiketten sonrası gitmez', async () => {
    const { gelen, sorular } = kur({ cevap: (soru, d) => (soru === '~HS' ? yanitYaz(d, DURAN) : soru === '~HQES' ? yanitYaz(d, HATA) : d) });
    await hazir(sorular);
    await basla(['a', 1]);
    await olsun({ asama: 'bitti' });
    const { id } = await basla(['b', 4]);
    await olsun({ id, asama: 'bekliyor', neden: 'hizala' });
    await bir(300);
    expect(sayi(gelen, 'b@100000 x1')).toBe(gelen.length - 1);
    expect(gelen.length).toBeLessThanOrEqual(2);
    await h.ok('kasa', 'POST', `/etiket/is/${id}/iptal`);
  });
});

describe('yazıcı kapanınca ya da çıkarılınca', () => {
  describe('kâğıt yokken başka USB kapısına takılan yazıcı', () => {
    // Yüklü makinede testin kendi duraklaması, yazıcının sayacı durdu sanılmasın
    beforeEach(() => void Object.assign(isModulu.SURELER, { izleme: 2000, duran: 4000 }));

    const tasi = async (v: InstanceType<typeof kopruModulu.SanalYazici>) => {
      v.takili(false);
      await bir(20);
      kapiDegistir(v, 'sanal-2');
      v.takili(true);
    };

    it.each<[string, (v: InstanceType<typeof kopruModulu.SanalYazici>) => Promise<void> | void]>([
      ['çıkarılıp takılınca', tasi],
      ['iki tarama arasında taşınınca', (v) => {
        kapiDegistir(v, 'sanal-2');
        v.emit('cihaz', v.cihazlar());
      }],
      ['sunucu kapalıyken taşınınca', (v) => {
        yazici.etiketKoprusunuKur(null);
        kapiDegistir(v, 'sanal-2');
        yenidenAc(v);
      }],
    ])('kapanan işin bekleyenleri unutulmaz (%s): fiyatı değişen silinir, eski fiyat çıkmaz', async (_ad, tasin) => {
      const { v, cikan, gelen, sorular, kagitTak } = kur({ rulo: 7 });
      await hazir(sorular);
      await basla(['a', 10]);
      await olsun({ asama: 'bitti', neden: 'kagit' });
      await tasin(v);
      await bir(60);
      expect(await isi()).toMatchObject({ neden: 'kagit' });
      expect((await isi()).yazicida).toBeGreaterThanOrEqual(3);
      expect(gelen).not.toContain('~JA');
      fiyat('a', 120_000);
      await vi.waitFor(() => expect(gelen).toContain('~JA'));
      kagitTak();
      await olsun({ neden: null, yazicida: 0, bilinmeyen: [], atlanan: [expect.objectContaining({ productId: 'a', neden: 'degisti' })] as never });
      await sakin(cikan);
      expect(cikan).toHaveLength(7);
    });

    it('yarıda kalan işin sorusu yanıtlanmadan da fiyatı değişen silinir', async () => {
      const { v, cikan, gelen, sorular, kagitTak } = kur({ rulo: 7 });
      await hazir(sorular);
      await basla(['a', 100]);
      await olsun({ asama: 'bekliyor', neden: 'kagit' });
      v.takili(false);
      await olsun({ asama: 'yarida' });
      kapiDegistir(v, 'sanal-2');
      v.takili(true);
      await bir(60);
      fiyat('a', 120_000);
      await vi.waitFor(() => expect(gelen).toContain('~JA'));
      kagitTak();
      await sakin(cikan);
      expect(cikan).toHaveLength(7);
    });

    const gorunmedenTasi = async (v: InstanceType<typeof kopruModulu.SanalYazici>) => {
      kapiDegistir(v, 'sanal-2');
      v.emit('cihaz', v.cihazlar());
      await bir(60);
    };
    /** `once`, yazıcıya giden sıradaki durum sorusundan hemen önce bir kez çalışır */
    const siradakiSorudanOnce = (v: InstanceType<typeof kopruModulu.SanalYazici>, once: () => Promise<void> | void) => {
      const durum = v.durum.bind(v);
      let bekliyor = true;
      v.durum = async (yol, soru) => {
        if (bekliyor && Buffer.from(soru ?? []).toString('latin1').startsWith('~HS')) {
          bekliyor = false;
          await once();
        }
        return durum(yol, soru);
      };
    };

    it('iş iki soru arasındaki taşınmayı görmediyse kâğıt takılınca sürer, etiket eksilmez', async () => {
      const { v, cikan, gelen, sorular, kagitTak } = kur({ rulo: 7 });
      await hazir(sorular);
      await basla(['a', 30]);
      await olsun({ asama: 'bekliyor', neden: 'kagit' });
      await gorunmedenTasi(v);
      // Kâğıt soruyla aynı anda takılır: ilk yanıtta etiketler daha yazıcıdadır (yüklü makinede de)
      siradakiSorudanOnce(v, () => kagitTak());
      await olsun({ asama: 'bitti', gonderilen: 30, yazicida: 0, bilinmeyen: [] });
      expect(cikan).toHaveLength(30);
      expect(gelen).not.toContain('~JA');
    });

    it('taşınan yazıcı ilk sorudan önce boşaldıysa belleği silinmiş de olabilir: iş durup sorar, "çıktı" denince eksiksiz biter', async () => {
      const { v, cikan, gelen, sorular, kagitTak } = kur({ rulo: 7 });
      await hazir(sorular);
      const { id } = await basla(['a', 30]);
      const { gonderilen } = await olsun({ asama: 'bekliyor', neden: 'kagit' });
      await gorunmedenTasi(v);
      siradakiSorudanOnce(v, async () => {
        kagitTak();
        await vi.waitFor(() => expect(cikan).toHaveLength(gonderilen), { interval: 1 });
        // Son etiket kâğıda çıkarken daha sayılır
        await bir(5 * HIZ);
      });
      await olsun({ asama: 'yarida', gonderilen });
      await devam(id, true);
      await olsun({ asama: 'bitti', gonderilen: 30, yazicida: 0, bilinmeyen: [] });
      expect(cikan).toHaveLength(30);
      expect(gelen).not.toContain('~JA');
    });

    it('fiyat değişmediyse bekleyenler çıkar, bilinmeyen kalmaz; belleği silinmişse çıktıkları bilinmez', async () => {
      const { v, cikan, sorular, kagitTak } = kur({ rulo: 7 });
      await hazir(sorular);
      await basla(['a', 10]);
      await olsun({ asama: 'bitti', neden: 'kagit' });
      await tasi(v);
      kagitTak(2);
      await olsun({ neden: 'kagit', bilinmeyen: [] });
      await v.kapatAc();
      kagitTak();
      await olsun({ neden: null, yazicida: 0, bilinmeyen: [{ ad: 'Urun a', kopya: expect.any(Number) as number }] });
      expect(cikan).toHaveLength(9);
    });

    it('seçim bırakılıp yazıcı başka kapıda yeniden bağlansa da izlenir', async () => {
      const { v, cikan, gelen, sorular, kagitTak } = kur({ rulo: 7 });
      await hazir(sorular);
      await basla(['a', 10]);
      await olsun({ asama: 'bitti', neden: 'kagit' });
      v.takili(false);
      await h.ok('patron', 'PATCH', '/etiket/yazici', { cihaz: null });
      kapiDegistir(v, 'sanal-2');
      v.takili(true);
      await bir(60);
      fiyat('a', 120_000);
      await vi.waitFor(() => expect(gelen).toContain('~JA'));
      kagitTak();
      await sakin(cikan);
      expect(cikan).toHaveLength(7);
    });

    it('başka yazıcı seçilirse kayıt ona geçmez: öncekilerin çıktığı bilinmez, yenisinden bir şey silinmez', async () => {
      const { v, gelen, sorular } = kur({ rulo: 7 });
      await hazir(sorular);
      await basla(['a', 10]);
      await olsun({ asama: 'bitti', neden: 'kagit' });
      v.takili(false);
      kapiDegistir(v, 'sanal-2', { seri: 'BASKA1' });
      v.takili(true);
      await h.ok('patron', 'PATCH', '/etiket/yazici', { cihaz: 'sanal-2' });
      v.kagit(true);
      await olsun({ yazicida: 0, bilinmeyen: [{ ad: 'Urun a', kopya: expect.any(Number) as number }] });
      fiyat('a', 120_000);
      await bir(60);
      expect(gelen).not.toContain('~JA');
    });
  });

  describe('yazıcı köprüsü düşüp geri geldi', () => {
    beforeEach(() => void Object.assign(isModulu.SURELER, { izleme: 2000, duran: 4000 }));

    const kapandi = async () => {
      const y = kur({ rulo: 7 });
      await hazir(y.sorular);
      await basla(['a', 10]);
      await olsun({ asama: 'bitti', neden: 'kagit' });
      y.v.stop();
      return y;
    };

    it('bu sırada yazıcı kapatılıp açıldıysa bekleyenlerin çıktığı bilinmez denir', async () => {
      const { v, cikan, kagitTak } = await kapandi();
      (v as unknown as { bellek: unknown[] }).bellek = [];
      kagitTak();
      v.start();
      const is = await olsun({ yazicida: 0, bilinmeyen: [{ ad: 'Urun a', kopya: expect.any(Number) as number }] });
      await bir(60);
      expect(cikan).toHaveLength(7);
      expect((await isi()).bilinmeyen[0]!.kopya).toBe(is.bilinmeyen[0]!.kopya);
      expect(is.bilinmeyen[0]!.kopya).toBeGreaterThanOrEqual(3);
    });

    it('yazıcı hâlâ doluysa izleme sürer: fiyatı değişen silinir', async () => {
      const { v, cikan, gelen, kagitTak } = await kapandi();
      v.start();
      await bir(60);
      expect(await isi()).toMatchObject({ neden: 'kagit' });
      fiyat('a', 120_000);
      await vi.waitFor(() => expect(gelen).toContain('~JA'));
      kagitTak();
      await olsun({ neden: null, yazicida: 0, bilinmeyen: [] });
      await sakin(cikan);
      expect(cikan).toHaveLength(7);
    });
  });

  it('yarıda kalan işte "çıktı" denen etiketleri yazıcı hâlâ sayıyorsa izlenirler: fiyatı değişen silinir, yeniden sorulmazlar', async () => {
    const { v, cikan, gelen, sorular } = kur();
    v.on('etiket', () => cikan.length === 7 && v.kapak(true));
    await hazir(sorular);
    const { id } = await basla(['a', 10], ['b', 10]);
    await olsun({ asama: 'bekliyor', neden: 'kapak' });
    const dus = async () => {
      v.stop();
      await olsun({ asama: 'yarida' });
      v.start();
      // Yazıcı kaç etiketinin kaldığını yeniden söyledi
      await vi.waitFor(() => expect(bellek.bellekKopuk()).toBe(false));
    };
    await dus();
    expect((await isi()).sonEtiket).not.toBeNull();
    await devam(id, true);
    await olsun({ asama: 'bekliyor', neden: 'kapak' });
    expect((await isi()).yazicida).toBeGreaterThan(0);
    await dus();
    expect((await isi()).sonEtiket).toBeNull();
    fiyat('a', 120_000);
    await vi.waitFor(() => expect(gelen).toContain('~JA'));
    v.kapak(false);
    await devam(id, true);
    await olsun({ asama: 'bitti', yazicida: 0 });
    expect(sayi(cikan, 'a@100000')).toBe(7);
    await vi.waitFor(() => expect(sayi(cikan, 'b@100000')).toBeGreaterThanOrEqual(10));
  });

  it('"çıkmadı" denen iş kaç etiketi kaldığını söylemeyen başka Zebra ile sürer: aynı etiketler ikinci kez sorulmaz', async () => {
    let susan = false;
    const { v, cikan, sorular, kagitTak } = kur({ rulo: 7, cevap: (soru, d) => (susan && soru === '~HS' ? { ...d, yanit: new Uint8Array() } : d) });
    await hazir(sorular);
    const { id } = await basla(['a', 6], ['b', 10]);
    await olsun({ asama: 'bekliyor', neden: 'kagit' });
    await v.kapatAc();
    v.takili(false);
    await olsun({ asama: 'yarida' });
    susan = true;
    kapiDegistir(v, 'sanal-2', { seri: 'BASKA1' });
    v.takili(true);
    kagitTak();
    await h.ok('patron', 'PATCH', '/etiket/yazici', { cihaz: 'sanal-2' });
    await devam(id, false);
    const asamalar: string[] = [];
    await vi.waitFor(async () => {
      asamalar.push((await isi()).asama);
      expect(asamalar.at(-1)).toMatch(/bitti|yarida/);
    }, { timeout: 4000, interval: 5 });
    expect(asamalar).not.toContain('yarida');
    await vi.waitFor(() => expect(sayi(cikan, 'b@100000')).toBeGreaterThanOrEqual(10));
  });

  it('iş sürerken kapatılıp açıldı: çıkmayan etiketler sorulur, "çıkmadı" hepsini yeniden basar', async () => {
    const { v, cikan, sorular, kagitTak } = kur({ rulo: 7 });
    await hazir(sorular);
    const { id } = await basla(['a', 6], ['b', 10]);
    const { gonderilen } = await olsun({ asama: 'bekliyor', neden: 'kagit' });
    await v.kapatAc();
    kagitTak();
    const is = await olsun({ asama: 'yarida' });
    const sorulan = [...(is.sonEtiket!.once ?? []), is.sonEtiket!].reduce((n, e) => n + e.kopya, 0);
    expect(gonderilen - sorulan).toBeLessThanOrEqual(7);
    expect(sorulan).toBeGreaterThanOrEqual(gonderilen - 7);
    await vi.waitFor(async () => expect((await h.call('kasa', 'POST', `/etiket/is/${id}/devam`, { sonEtiketCikti: false })).status).toBe(200));
    await olsun({ asama: 'bitti' });
    await vi.waitFor(() => expect(sayi(cikan, 'b@100000')).toBeGreaterThanOrEqual(10));
    expect(sayi(cikan, 'a@100000')).toBeGreaterThanOrEqual(6);
  });

  it('kapanan işin etiketleri yazıcıdayken kapatıldı: çıktıkları bilinmez, adıyla yazar', async () => {
    const { v, sorular, kagitTak } = kur({ rulo: 1 });
    await hazir(sorular);
    await basla(['a', 3]);
    await olsun({ asama: 'bitti', neden: 'kagit' });
    await v.kapatAc();
    kagitTak();
    await olsun({ bilinmeyen: [{ ad: 'Urun a', kopya: 3 }] });
  });

  it('yalnız kablosu çıktı, bu sırada fiyat değişti: takılınca önce bellek silinir', async () => {
    const { v, cikan, gelen, sorular, kagitTak } = kur({ rulo: 1 });
    await hazir(sorular);
    await basla(['a', 3]);
    await olsun({ asama: 'bitti', neden: 'kagit' });
    v.takili(false);
    fiyat('a', 50_000);
    await olsun({ bilinmeyen: [{ ad: 'Urun a', kopya: 3 }] });
    const once = gelen.length;
    v.takili(true);
    await vi.waitFor(() => expect(gelen[once]).toBe('~JA'));
    kagitTak();
    await olsun({ yazicida: 0, bilinmeyen: [], atlanan: [{ productId: 'a', ad: 'Urun a', neden: 'degisti', gonderilen: 0, belirsiz: 3 }] });
    await sakin(cikan);
    expect(cikan).toEqual(['a@100000']);
  });

  it('sunucu yeniden açıldı: bellektekiler unutulmaz, fiyatı değişen silinir; iş yarıda sorusuyla durur', async () => {
    const { v, gelen, sorular } = kur({ rulo: 2 });
    await hazir(sorular);
    await basla(['a', 1], ['b', 30]);
    await olsun({ asama: 'bekliyor', neden: 'kagit' });
    // Yeni süreç: köprü ve bellek kaydı baştan okunur
    yazici.etiketKoprusunuKur(null);
    await olsun({ asama: 'yarida' });
    expect((await isi()).sonEtiket).toMatchObject({ ad: 'Urun b' });
    fiyat('b', 80_000);
    const once = gelen.length;
    yazici.etiketKoprusunuKur(v);
    yazici.etiketKoprusuAyarla();
    await vi.waitFor(() => expect(gelen[once]).toBe('~JA'));
    v.kagit(true);
    await vi.waitFor(async () => expect(bellek.bellekSilindi()).toBe(false));
    expect(await isi()).toMatchObject({ asama: 'yarida', sonEtiket: null });
    expect(gelen.slice(once).every((x) => x === '~JA')).toBe(true);
  });

  describe.each([
    ['sunucu yeniden açıldı', async (v: InstanceType<typeof kopruModulu.SanalYazici>) => {
      yazici.etiketKoprusunuKur(null);
      await olsun({ asama: 'yarida' });
      yenidenAc(v);
    }],
    ['kablosu çıkıp takıldı', async (v: InstanceType<typeof kopruModulu.SanalYazici>) => {
      v.takili(false);
      await olsun({ asama: 'yarida' });
      v.takili(true);
    }],
  ])('kâğıt yokken %s, "çıkmadı" dendi', (_ad, kes) => {
    it('önce bellek silinir: sonra fiyatı değişen ürünün eski etiketi çıkmaz, çıkmış olabilen söylenir', async () => {
      const { v, cikan, gelen, sorular, kagitTak } = kur({ rulo: 2 });
      await hazir(sorular);
      const { id } = await basla(['a', 30]);
      await olsun({ asama: 'bekliyor', neden: 'kagit' });
      await kes(v);
      await bir(60);
      const once = gelen.length;
      await devam(id, false);
      fiyat('a', 50_000);
      await vi.waitFor(() => expect(gelen[once]).toBe('~JA'));
      await sakin(cikan);
      kagitTak();
      const is = await olsun({ asama: 'bitti', yazicida: 0 });
      expect(cikan).toEqual(['a@100000', 'a@100000']);
      expect(is.atlanan).toMatchObject([{ productId: 'a', neden: 'degisti', gonderilen: 0 }]);
      expect(is.atlanan[0]!.belirsiz).toBeGreaterThanOrEqual(2);
      expect(is.kalan).toEqual([]);
    });

    it('yanıttan hemen sonra durdurulan işte belleği izleme siler, basılacaklar iki kez sayılmaz', async () => {
      const { v, cikan, gelen, sorular, kagitTak } = kur({ rulo: 2 });
      await hazir(sorular);
      const { id } = await basla(['a', 30]);
      await olsun({ asama: 'bekliyor', neden: 'kagit' });
      await kes(v);
      await bir(60);
      const once = gelen.length;
      await isModulu.etiketIsiSurdur(id, false);
      await isModulu.etiketIsiniBitir(id);
      await vi.waitFor(() => expect(gelen[once]).toBe('~JA'));
      kagitTak();
      const is = await olsun({ asama: 'iptal', yazicida: 0, neden: null });
      expect(is.kalan).toEqual([{ productId: 'a', kopya: 30, eski: false }]);
      expect(is.silinen).toEqual([]);
      expect(is.yinelenen).toBeGreaterThanOrEqual(2);
      await sakin(cikan);
      expect(cikan).toHaveLength(2);
    });

    it('önceki kapanan işin yazıcıdan silinen etiketleri listelenir', async () => {
      const { v, cikan, sorular, kagitTak } = kur({ rulo: 2, hiz: 150 });
      await hazir(sorular);
      await basla(['a', 4]);
      await olsun({ asama: 'bitti' });
      const { id } = await basla(['b', 10]);
      await olsun({ id, asama: 'bekliyor', neden: 'kagit' });
      expect((await isi()).gonderilen).toBeGreaterThan(0);
      await kes(v);
      await bir(60);
      await devam(id, false);
      await bir(60);
      kagitTak();
      const is = await olsun({ id, asama: 'bitti' });
      await vi.waitFor(() => expect(sayi(cikan, 'b@100000')).toBe(10), { timeout: 4000 });
      expect(sayi(cikan, 'a@100000')).toBe(2);
      expect(is.silinen).toEqual([{ productId: 'a', ad: 'Urun a', kopya: 4, eski: false, degisti: false }]);
      expect(is.kalan).toEqual([{ productId: 'a', kopya: 4, eski: false }]);
    });
  });

  describe('kâğıt yokken kablosu çıkıp takıldı, sonra deneme etiketi basıldı', () => {
    const deneme = () => h.ok<DenemeSonucuDTO>('patron', 'POST', '/etiket/yazici/deneme');
    const tak = async (v: InstanceType<typeof kopruModulu.SanalYazici>) => {
      v.takili(false);
      await bir(20);
      v.takili(true);
      await bir(60);
    };

    it('kapanan işin yazıcıda bekleyenleri unutulmaz: fiyatı değişince bellek silinir, eski fiyat çıkmaz', async () => {
      const { v, cikan, gelen, sorular, kagitTak } = kur({ rulo: 7 });
      await hazir(sorular);
      await basla(['a', 10]);
      await olsun({ asama: 'bitti', neden: 'kagit' });
      await tak(v);
      expect(await deneme()).toMatchObject({ bekliyor: false, neden: 'kagit' });
      await bir(40);
      const is = await isi();
      expect(is.neden).toBe('kagit');
      expect(is.yazicida).toBeGreaterThanOrEqual(3);
      expect(gelen).not.toContain('~JA');
      fiyat('a', 120_000);
      await vi.waitFor(() => expect(gelen).toContain('~JA'));
      kagitTak();
      await olsun({ neden: null, yazicida: 0, atlanan: [expect.objectContaining({ productId: 'a', neden: 'degisti' })] as never });
      await sakin(cikan);
      expect(sayi(cikan, 'a@100000')).toBe(7);
    });

    it('yarıda kalan işte "çıkmadı" denince bellek silinir: eski fiyat çıkmaz', async () => {
      const { v, cikan, gelen, sorular, kagitTak } = kur({ rulo: 7 });
      await hazir(sorular);
      const { id } = await basla(['a', 100]);
      await olsun({ asama: 'bekliyor', neden: 'kagit' });
      v.takili(false);
      await olsun({ asama: 'yarida' });
      v.takili(true);
      await bir(60);
      await deneme();
      const once = gelen.length;
      await devam(id, false);
      await vi.waitFor(() => expect(gelen[once]).toBe('~JA'));
      fiyat('a', 120_000);
      kagitTak();
      const is = await olsun({ asama: 'bitti', yazicida: 0 });
      await sakin(cikan);
      expect(sayi(cikan, 'a@100000')).toBe(7);
      expect(is.atlanan).toMatchObject([{ productId: 'a', neden: 'degisti' }]);
      expect(is.atlanan[0]!.gonderilen + is.atlanan[0]!.belirsiz).toBeGreaterThanOrEqual(7);
    });

    it('fiyat değişmediyse bekleyenler de deneme etiketi de çıkar, bir şey silinmez', async () => {
      const { v, cikan, gelen, sorular, kagitTak } = kur({ rulo: 2 });
      await hazir(sorular);
      await basla(['a', 5]);
      await olsun({ asama: 'bitti', neden: 'kagit' });
      await tak(v);
      await deneme();
      kagitTak();
      await olsun({ neden: null, yazicida: 0, bilinmeyen: [] });
      expect(cikan).toEqual([...Array<string>(5).fill('a@100000'), '?']);
      expect(gelen).not.toContain('~JA');
    });

    it('yazıcı kapatılıp açıldıysa yalnız deneme etiketini sayar: öncekilerin çıktığı bilinmez denir', async () => {
      const { v, cikan, sorular, kagitTak } = kur({ rulo: 1, hiz: 60 });
      await hazir(sorular);
      await basla(['a', 3]);
      await olsun({ asama: 'bitti', neden: 'kagit' });
      await v.kapatAc();
      await bir(60);
      await deneme();
      // Sunucu bu sırada yeniden açılsa da
      yazici.etiketKoprusunuKur(null);
      yenidenAc(v);
      kagitTak();
      await olsun({ neden: null, yazicida: 0, bilinmeyen: [{ ad: 'Urun a', kopya: 3 }] });
      await vi.waitFor(() => expect(cikan).toEqual(['a@100000', '?']));
    });
  });

  describe('etiketi varken çıkarılıp takılan yazıcı bir daha hiç yanıt vermiyor', () => {
    const sussun = async (satir: [string, number]) => {
      let sus = false;
      const y = kur({ rulo: 1, cevap: (_soru, d) => (sus ? { kagitYok: null, hata: null, yanit: new Uint8Array() } : d) });
      await hazir(y.sorular);
      const { id } = await basla(satir);
      return { ...y, id, sustur: async () => ((sus = true), y.v.kapatAc()) };
    };

    it.each([['takılı kalınca', false], ['sunucu yeniden açılınca', true]])('%s süresi dolar: etiketlerin çıktığı bilinmez, sonraki iş hiç yanıt vermemiş yazıcıdaki gibi basılır', async (_ad, yeniden) => {
      const { v, gelen, kagitTak, sustur } = await sussun(['a', 2]);
      await olsun({ asama: 'bitti', neden: 'kagit' });
      await sustur();
      if (yeniden) {
        yazici.etiketKoprusunuKur(null);
        yenidenAc(v);
      }
      kagitTak();
      const { id } = await basla(['b', 1]);
      await olsun({ id, asama: 'bekliyor', neden: 'yanit' });
      expect(gelen).not.toContain('b@100000 x1');
      expect(await olsun({ id, asama: 'bitti' })).toMatchObject({ bilinmeyen: [{ ad: 'Urun a', kopya: 2 }] });
      expect(gelen.at(-1)).toBe('b@100000 x1');
      const basi = Date.now();
      await basla(['c', 1]);
      await vi.waitFor(() => expect(gelen.at(-1)).toBe('c@100000 x1'));
      expect(Date.now() - basi).toBeLessThan(150);
      // Yeniden açılışta da beklenmez
      yazici.etiketKoprusunuKur(null);
      yenidenAc(v);
      expect(bellek.bellekYanitli('sanal')).toBe(false);
    });

    it('bekleyen etiketin fiyatı değiştiyse bırakılmadan önce bellek bir kez silinir', async () => {
      const { gelen, sustur } = await sussun(['a', 3]);
      await olsun({ asama: 'bitti', neden: 'kagit' });
      await sustur();
      fiyat('a', 120_000);
      await vi.waitFor(() => expect(gelen).toContain('~JA'));
      await basla(['b', 1]);
      await vi.waitFor(() => expect(gelen.at(-1)).toBe('b@100000 x1'), { timeout: 2000 });
      expect(sayi(gelen, '~JA')).toBe(1);
    });

    it('nedeni bilinen sessizlik süreden sayılmaz', async () => {
      const { v, gelen, sorular } = kur({ rulo: 1 });
      await hazir(sorular);
      await basla(['a', 3]);
      await olsun({ asama: 'bitti', neden: 'kagit' });
      v.takili(false);
      v.takili(true);
      await bir(400);
      expect(await isi()).toMatchObject({ neden: 'kagit' });
      expect((await isi()).yazicida).toBeGreaterThan(0);
      fiyat('a', 120_000);
      await vi.waitFor(() => expect(gelen).toContain('~JA'));
    });

    it('liste bırakıldıktan sonra "çıkmadı" denirse de önce bellek silinir', async () => {
      const { gelen, id, sustur } = await sussun(['a', 12]);
      await olsun({ asama: 'bekliyor', neden: 'kagit' });
      await sustur();
      await olsun({ asama: 'yarida' });
      await vi.waitFor(() => expect(bellek.bellekYanitli('sanal')).toBe(false), { timeout: 2000 });
      const once = gelen.length;
      await devam(id, false);
      await olsun({ asama: 'bitti', gonderilen: 12 });
      expect(gelen[once]).toBe('~JA');
      expect(sayi(gelen, '~JA')).toBe(1);
    });

    it('"çıktı" denen etiketler yeniden sorulmaz', async () => {
      const { gelen, id, sustur } = await sussun(['a', 12]);
      await olsun({ asama: 'bekliyor', neden: 'kagit' });
      await sustur();
      await olsun({ asama: 'yarida' });
      await devam(id, true);
      expect(await olsun({ asama: 'bitti' })).toMatchObject({ gonderilen: 12, bilinmeyen: [] });
      expect(gelen).not.toContain('~JA');
    });
  });

  it('yarıda kalan iş yanıtlanmadan bırakılırsa etiketlerin çıktığı bilinmez denir', async () => {
    const { v, sorular } = kur({ rulo: 2 });
    await hazir(sorular);
    const { id } = await basla(['a', 30]);
    await olsun({ asama: 'bekliyor', neden: 'kagit' });
    await v.kapatAc();
    v.kagit(true);
    await olsun({ asama: 'yarida' });
    await bir(80);
    await h.ok('kasa', 'POST', `/etiket/is/${id}/iptal`);
    const is = await olsun({ asama: 'iptal' });
    expect(is.bilinmeyen).toMatchObject([{ ad: 'Urun a' }]);
    expect(is.bilinmeyen[0]!.kopya).toBeGreaterThanOrEqual(is.gonderilen - 2);
  });
});

describe('yazıcının kendi kaydırması', () => {
  it('^LT0 yalnız anahtar açıkken gider; başka yazıcıya geçince kalkar, denetim satırı yazılır', async () => {
    const yazilan: string[] = [];
    const { v, sorular } = kur();
    await hazir(sorular);
    const yaz = v.yaz.bind(v);
    v.yaz = (yol, veri, b) => (yazilan.push(Buffer.from(veri).toString('latin1')), yaz(yol, veri, b));
    const deneme = () => h.ok<DenemeSonucuDTO>('patron', 'POST', '/etiket/yazici/hizala');
    await deneme();
    expect(yazilan.at(-1)).not.toContain('^LT');
    expect((await ekran()).ayar).not.toHaveProperty('ustSifir');
    expect((await h.ok<EtiketEkraniDTO>('patron', 'PATCH', '/etiket/yazici', { ustSifir: true })).ayar.ustSifir).toBe(true);
    await deneme();
    expect(yazilan.at(-1)!.match(/\^LS0\^LT0\^PON/g)).toHaveLength(2);
    await basla(['a', 1]);
    await olsun({ asama: 'bitti' });
    expect(yazilan.at(-1)).toContain('^LS0^LT0^PON');
    expect((await h.call('kasa', 'PATCH', '/etiket/yazici', { ustSifir: false })).status).toBe(403);
    await h.ok('patron', 'PATCH', '/etiket/yazici', { ustSifir: false });
    expect((await ekran()).ayar).not.toHaveProperty('ustSifir');
    const denetim = vt.db.select().from(vt.schema.auditLog).where(eq(vt.schema.auditLog.action, 'etiket.yazici')).all().map((x) => x.message);
    expect(denetim.filter((m) => m.includes('kendi kaydırması'))).toHaveLength(2);
  });

  it('ZPL konuşmayan yazıcıda açılamaz', async () => {
    kur({ dil: 'tspl' });
    expect((await h.call('patron', 'PATCH', '/etiket/yazici', { ustSifir: true })).status).toBe(409);
  });
});
