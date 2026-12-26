import { EventEmitter } from 'node:events';
import { eq } from 'drizzle-orm';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { baskiOlcusu, ETIKET_ALANLARI, type EtiketAlani, type EtiketAlanlari, type EtiketTuru, NOKTA_203, NOKTA_300, RULO_HAZIR } from '@shared/etiket';
import { denemeEtiketi, etiketCiz, etiketYerlesimi, rasterAyarla } from '@shared/etiket-cizim';
import { etiketBaytlari, zplHizala } from '@shared/etiket-dil';
import type { DenemeSonucuDTO, EtiketEkraniDTO, EtiketIsiDTO, EtiketListesiDTO, EtiketOnizlemeDTO, EtiketOrnegiDTO } from '@shared/etiket-ekrani';
import { ROLE_DEFAULTS } from '@shared/permissions';
import type { SubeProfili } from '@shared/profil';
import { uyariCevirisi } from '@shared/sunucu-metni';
import type { EtiketKopruError, EtiketYazicisi, KopruHali, UsbYazici, YaziciDurumu } from '../server/lib/etiket-kopru';
import { type Harness, PINS, startApp } from './harness';

/**
 * Etiket bas ekranının uçları: kapı ve yetki, listeler, baskı işi (fiyat karşılaştırması, atlama, bekleme, yarıda kalma,
 * iptal, yeniden açılış, denetim satırı), yazıcının seçilmesi ve ayarı. Yazıcı sahte: gelen baytlar burada toplanır
 */

const KE_VERGI = { varsayilan: 'B', kodlar: [{ kod: 'B', oran: 16 }, { kod: 'C', oran: 0 }, { kod: 'A', oran: 0, muaf: true }] };
const MAGAZA = { v: 1, ulke: 'KE', isTuru: 'perakende', sektor: 'ev_yasam', paraBirimi: 'KES', yerel: 'en-KE', kesir: 0, dil: 'en', vergi: KE_VERGI, ozellikler: ['barkod', 'mobilpara', 'stok', 'iade', 'etiket'] };

const cihaz = (o: Partial<UsbYazici> & { ad: string }): UsbYazici => {
  const { ad, ...ek } = o;
  const [uretici, model] = [ad.split(' ')[0]!, ad.split(' ').slice(1).join(' ')];
  return { yol: `usb#${ad}`, vid: '1234', pid: 'ABCD', seri: null, uretici, model, id1284: `MFG:${uretici};MDL:${model};CMD:XPP,XL;`, hata: null, kapi: null, kuyruklar: [], ...ek };
};
const XP420 = cihaz({ ad: 'Xprinter XP-420B', kapi: 'USB002', kuyruklar: [{ ad: 'Etiketlik', surucu: 'Genel' }] });
const TE200 = cihaz({ ad: 'TSC TE200' });
const IKI_KIPLI = cihaz({ ad: 'Xprinter XP-365B', kapi: 'USB003', kuyruklar: [{ ad: 'XP-365B', surucu: 'XP-365B' }] });
const YABANCI = cihaz({ ad: 'Ornek ET-9' });
/** Yeni takılan yazıcının ilk taramalarda okunamayan kimliği */
const okunmadan = (c: UsbYazici): UsbYazici => ({ ...c, uretici: null, model: null, id1284: null });
const FIS = cihaz({ ad: 'Xprinter XP-80C', kapi: 'USB001', kuyruklar: [{ ad: 'POS-80C', surucu: 'POS-80C' }] });

/** Yazmaları elle bitirilebilen sahte köprü */
class SahteKopru extends EventEmitter implements EtiketYazicisi {
  hal: KopruHali = { asama: 'kapali', neden: null };
  baslatma = 0;
  liste: UsbYazici[] = [XP420];
  yazilan: Uint8Array[] = [];
  durumlar: Partial<YaziciDurumu> = {};
  sorular: number[] = [];
  /** Yazıcının `~HI` yanıtı; null: yanıt yok */
  kimlik: string | null = null;
  /** Kimliği sorulan yazıcılar, sırayla */
  kimlikSorulan: string[] = [];
  /** Doluysa `~HI` yanıtı bunu bekler */
  kimlikTut: Promise<void> | null = null;
  /** Doluysa takılan yazımın nedeni sorulunca yanıt bunu bekler */
  durumTut: Promise<void> | null = null;
  /** Yazıcıyı başka program tutuyor: ne soru ne yazım ona ulaşır */
  baskasinda = false;
  /** Tutulurken gelen sorular (0: yazıcıya bayt göndermeyen bakış) */
  ulasmayan: number[] = [];
  /** Doluysa yazım bekler */
  tut = false;
  hata: EtiketKopruError | null = null;
  suren: { tamam: () => void; red: (e: Error) => void } | null = null;
  start() {
    this.baslatma++;
    this.hal = { asama: 'hazir', neden: null };
    this.emit('hal', this.hal);
    if (this.liste.length) this.emit('cihaz', this.liste);
    return this.hal;
  }
  stop() {
    if (this.hal.asama === 'kapali') return;
    this.hal = { asama: 'kapali', neden: null };
    this.emit('hal', this.hal);
    const s = this.suren;
    this.suren = null;
    s?.red(new Hata('kapali', 'kapandı', true));
  }
  cihazlar() {
    return this.hal.asama === 'hazir' ? this.liste : [];
  }
  tak(liste: UsbYazici[]) {
    this.liste = liste;
    this.emit('cihaz', liste);
  }
  yaz(_yol: string, veri: Uint8Array, bekliyor?: () => void) {
    if (this.hata) return Promise.reject(this.hata);
    if (this.baskasinda) return Promise.reject(new Hata('yazilamadi', '32: x', false));
    if (!this.tut) {
      this.yazilan.push(veri);
      return Promise.resolve();
    }
    return new Promise<void>((tamam, red) => {
      this.suren = { tamam: () => (this.yazilan.push(veri), tamam()), red };
      bekliyor?.();
    });
  }
  iptal() {
    const s = this.suren;
    this.suren = null;
    s?.red(new Hata('iptal', 'bırakıldı', true));
    return Promise.resolve();
  }
  async durum(yol: string, soru?: Uint8Array): Promise<YaziciDurumu> {
    if (this.baskasinda) {
      this.ulasmayan.push(soru?.length ?? 0);
      return { kagitYok: null, hata: null, yanit: new Uint8Array(), tutuluyor: true };
    }
    if (soru && Buffer.from(soru).toString('latin1').startsWith('~HI')) {
      this.kimlikSorulan.push(yol);
      await this.kimlikTut;
      return { kagitYok: null, hata: null, yanit: new Uint8Array(Buffer.from(this.kimlik ? `\x02${this.kimlik}\x03\r\n` : '', 'latin1')) };
    }
    this.sorular.push(soru?.length ?? 0);
    if (!soru) await this.durumTut;
    return Promise.resolve({ kagitYok: null, hata: null, yanit: new Uint8Array(), ...this.durumlar });
  }
}

let Hata: typeof EtiketKopruError;
let h: Harness;
let y: SahteKopru;
let yaziciModulu: typeof import('../server/services/etiket-yazici');
let isModulu: typeof import('../server/services/etiket-is');
let vt: typeof import('../server/db/client');
let ayarModulu: typeof import('../server/lib/settings');

async function profiliKur(p: unknown) {
  const { profilHaber } = await import('../server/sync/panel-profil');
  expect(['uygulandi', 'ayni']).toContain(profilHaber(p));
  for (const [who, pin] of Object.entries(PINS)) await h.login(who, pin);
}
const U = () => vt.schema.products;
function urun(id: string, o: Partial<typeof vt.schema.products.$inferInsert> = {}) {
  const kategori = vt.db.select().from(vt.schema.categories).all()[0]!.id;
  vt.db.insert(U()).values({ id, categoryId: kategori, name: `Urun ${id}`, price: 100_000, ...o, updatedAt: Date.now() }).run();
}
const degistir = (id: string, o: Partial<typeof vt.schema.products.$inferInsert>) => vt.db.update(U()).set(o).where(eq(U().id, id)).run();
const no = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
let sira = 0;
const ekran = (kim = 'kasa') => h.ok<EtiketEkraniDTO>(kim, 'GET', '/etiket');
const satir = (productId: string, kopya = 1, fiyat = 100_000, eski?: number) => ({ productId, kopya, fiyat, ...(eski ? { eski: { kaynak: 'panel', tutar: eski } } : {}) });
const basla = async (satirlar: unknown[], id = no(++sira), kim = 'kasa') => h.call<EtiketIsiDTO & { code?: string; satirlar: unknown[] }>(kim, 'POST', '/etiket/is', { id, ruloSurumu: (await ekran()).ayar.surum, satirlar });
const bekle = (asama: string) => vi.waitFor(async () => {
  const is = (await ekran()).is!;
  expect(is.asama).toBe(asama);
  return is;
}, { timeout: 3000, interval: 10 });
const denetim = () => vt.db.select().from(vt.schema.auditLog).where(eq(vt.schema.auditLog.action, 'etiket.basim')).all();
const isletmeAdi = () => ayarModulu.getSettings().businessName;

beforeAll(async () => {
  h = await startApp();
  vt = await import('../server/db/client');
  yaziciModulu = await import('../server/services/etiket-yazici');
  isModulu = await import('../server/services/etiket-is');
  ayarModulu = await import('../server/lib/settings');
  Hata = (await import('../server/lib/etiket-kopru')).EtiketKopruError;
  isModulu.SURELER.bekleme = 15;
  isModulu.SURELER.yayin = 0;
  isModulu.SURELER.kimlik = 10;
  isModulu.SURELER.tutulan = 10;
});
afterAll(() => {
  yaziciModulu.etiketKoprusunuKur(null);
  h.cleanup();
});

describe('kafede kapalı', () => {
  const UCLAR: [string, string][] = [
    ['GET', '/etiket'], ['GET', '/etiket/urunler?kaynak=indirimli'], ['POST', '/etiket/onizleme'], ['POST', '/etiket/is'], ['GET', `/etiket/is/${no(1)}`], ['POST', `/etiket/is/${no(1)}/devam`], ['POST', `/etiket/is/${no(1)}/iptal`], ['POST', `/etiket/is/${no(1)}/goruldu`],
    ['PATCH', '/etiket/yazici'], ['POST', '/etiket/yazici/hizala'], ['POST', '/etiket/yazici/deneme'], ['POST', '/etiket/yazici/deneme-sonucu'], ['POST', '/etiket/yazici/acildi'],
    ['GET', '/etiket/yazici/ornek'],
  ];
  it('her uç 403 profil_kapali; köprü başlamaz, yetki kimsede yok, hiçbir şey yazılmaz', async () => {
    const k = new SahteKopru();
    yaziciModulu.etiketKoprusunuKur(k);
    yaziciModulu.etiketKoprusuAyarla();
    expect(k.baslatma).toBe(0);
    for (const [m, yol] of UCLAR) for (const kim of ['patron', 'kasa']) expect(await h.call(kim, m, yol, m === 'GET' ? undefined : {}), `${m} ${yol}`).toMatchObject({ status: 403, json: { code: 'profil_kapali' } });
    for (const kim of ['patron', 'mudur', 'kasa']) expect((await h.ok<{ permissions: string[] }>(kim, 'GET', '/auth/me')).permissions).not.toContain('etiket.bas');
    expect(vt.db.select().from(vt.schema.syncState).all().filter((x) => x.key.startsWith('etiket'))).toEqual([]);
  });
  it('gerçek köprü de kafede kurulmaz', async () => {
    const { EtiketKopru } = await import('../server/lib/etiket-kopru');
    const spawner = vi.fn();
    yaziciModulu.etiketKoprusunuKur(new EtiketKopru({ spawner, supported: true }));
    yaziciModulu.etiketKoprusuAyarla();
    expect(spawner).not.toHaveBeenCalled();
    yaziciModulu.etiketKoprusunuKur(null);
  });
});

describe('mağaza', () => {
  beforeAll(async () => {
    // Kasiyerin rolü mağaza olmadan önce düzenlenmişti: yetki bir kez eklenir
    const { updateSettings } = await import('../server/lib/settings');
    updateSettings({ rolePermissions: { kasiyer: ROLE_DEFAULTS.kasiyer.filter((p) => p !== 'etiket.bas'), garson: ['siparis.al'] } });
    await profiliKur(MAGAZA);
    urun('a');
    urun('b', { listPrice: 150_000, barcode: '4006381333931', attributes: JSON.stringify([{ name: 'Colour', value: 'White' }]) });
    urun('c');
    urun('sifir', { price: 0 });
    urun('gizli', { hidden: true });
    urun('kalkan', { extRemovedAt: 1 });
  });
  beforeEach(async () => {
    y = new SahteKopru();
    vt.db.delete(vt.schema.syncState).where(eq(vt.schema.syncState.key, 'etiket.yazici')).run();
    vt.db.delete(vt.schema.syncState).where(eq(vt.schema.syncState.key, 'etiket.is')).run();
    vt.db.delete(vt.schema.auditLog).where(eq(vt.schema.auditLog.action, 'etiket.basim')).run();
    degistir('a', { price: 100_000, extRemovedAt: null });
    degistir('b', { price: 100_000, listPrice: 150_000 });
    yaziciModulu.etiketKoprusunuKur(y);
    yaziciModulu.etiketKoprusuAyarla();
  });
  afterEach(async () => {
    // Süren iş sonraki testin yazıcısına geçmez
    y.tut = false;
    y.stop();
    await vi.waitFor(async () => expect((await ekran()).is?.asama ?? 'bitti').not.toMatch(/suruyor|bekliyor/));
  });

  it('yetki: kayıtlı kasiyer rolüne eklenir, garsona eklenmez; yazıcı ayarı ayar.yonet ister', async () => {
    expect(ROLE_DEFAULTS.kasiyer).toContain('etiket.bas');
    expect((await h.ok<{ permissions: string[] }>('kasa', 'GET', '/auth/me')).permissions).toContain('etiket.bas');
    expect(await h.call('garson', 'GET', '/etiket')).toMatchObject({ status: 403, json: { code: 'forbidden', permission: 'etiket.bas' } });
    for (const [m, yol] of [['PATCH', '/etiket/yazici'], ['POST', '/etiket/yazici/hizala'], ['POST', '/etiket/yazici/deneme'], ['POST', '/etiket/yazici/deneme-sonucu'], ['GET', '/etiket/yazici/ornek']] as const)
      expect(await h.call('kasa', m, yol, m === 'GET' ? undefined : {}), yol).toMatchObject({ status: 403, json: { permission: 'ayar.yonet' } });
  });

  it('listeler: indirimdekiler yalnız liste fiyatı büyük olanlar; gizli ve kaldırılmış yok; sayfa sayfa', async () => {
    const r = await h.ok<EtiketListesiDTO>('kasa', 'GET', '/etiket/urunler?kaynak=indirimli');
    expect(r.satirlar.map((s) => s.productId)).toEqual(['b']);
    expect(r.satirlar[0]).toMatchObject({ fiyat: 100_000, eski: { kaynak: 'panel', tutar: 150_000 }, nitelik: 'White' });
    const kategori = vt.db.select().from(U()).where(eq(U().id, 'a')).get()!.categoryId;
    const k = await h.ok<EtiketListesiDTO>('kasa', 'GET', `/etiket/urunler?kaynak=kategori&kategori=${kategori}`);
    const idler = k.satirlar.map((s) => s.productId);
    expect(idler).toEqual(expect.arrayContaining(['a', 'b', 'sifir']));
    expect(idler).not.toContain('gizli');
    expect(idler).not.toContain('kalkan');
    expect((await h.ok<EtiketListesiDTO>('kasa', 'GET', `/etiket/urunler?kaynak=kategori&kategori=${kategori}&sayfa=2`)).satirlar).toEqual([]);
  });

  it('toplu ekleme kasanın sırasıyla: önce kategorinin sırası, sonra ürünün', async () => {
    const K = vt.schema.categories;
    vt.db.insert(K).values([{ id: 'k-son', name: 'Aa', sort: 9_000 }, { id: 'k-on', name: 'Zz', sort: -5 }]).run();
    urun('s1', { categoryId: 'k-son', sort: 0, listPrice: 150_000 });
    urun('o2', { categoryId: 'k-on', sort: 2, listPrice: 150_000 });
    urun('o1', { categoryId: 'k-on', sort: 1, listPrice: 150_000 });
    try {
      expect((await h.ok<EtiketListesiDTO>('kasa', 'GET', '/etiket/urunler?kaynak=indirimli')).satirlar.map((s) => s.productId)).toEqual(['o1', 'o2', 'b', 's1']);
      expect((await h.ok<EtiketListesiDTO>('kasa', 'GET', '/etiket/urunler?kaynak=kategori&kategori=k-on')).satirlar.map((s) => s.productId)).toEqual(['o1', 'o2']);
    } finally {
      for (const id of ['s1', 'o1', 'o2']) vt.db.delete(U()).where(eq(U().id, id)).run();
      for (const id of ['k-son', 'k-on']) vt.db.delete(K).where(eq(K.id, id)).run();
    }
  });

  it('önizleme: etiket sunucudan, gizli ürün işaretli, kaldırılmış ürün null', async () => {
    const r = await h.ok<EtiketOnizlemeDTO>('kasa', 'POST', '/etiket/onizleme', { productIds: ['b', 'gizli', 'kalkan', 'olmayan'] });
    expect(r.etiketler.map((e) => [e.productId, e.urun?.gizli ?? null, !!e.etiket])).toEqual([['b', false, true], ['gizli', true, true], ['kalkan', null, false], ['olmayan', null, false]]);
    expect(r.etiketler[0]!.etiket).toEqual({ ad: 'Urun b', nitelik: 'White', fiyat: 100_000, eskiFiyat: 150_000, birim: '', barkod: '4006381333931', sku: null, para: { paraBirimi: 'KES', yerel: 'en-KE', kesir: 0 }, tasarruf: ['Save KES\u00a0500', 'Save 500'], magaza: isletmeAdi() });
    // İndirimde olmayan üründe tutar hiç yoktur
    expect(r.etiketler[1]!.etiket).not.toHaveProperty('tasarruf');
  });

  describe('etiketin içeriği', () => {
    const icerik = (alanlar: unknown, kim = 'patron') => h.call<EtiketEkraniDTO & { code?: string; error?: string }>(kim, 'PATCH', '/etiket/yazici', { alanlar });
    const kayit = () => vt.db.select().from(vt.schema.syncState).where(eq(vt.schema.syncState.key, 'etiket.yazici')).get()?.value as { alanlar?: unknown; surum: number } | undefined;
    const sonDenetim = () => vt.db.select().from(vt.schema.auditLog).where(eq(vt.schema.auditLog.action, 'etiket.yazici')).all().at(-1)?.message;
    /** Ekranın önizlemesinin çizdiği (src/components/etiket/EtiketResmi.tsx): sunucunun etiketi, ekrana gelen ayarla */
    const onizlemeBaytlari = async (id: string, kim: string, indirimli = true) => {
      const { ayar } = await ekran(kim);
      const { etiket } = (await h.ok<EtiketOnizlemeDTO>(kim, 'POST', '/etiket/onizleme', { productIds: [id] })).etiketler[0]!;
      const olcu = baskiOlcusu(ayar);
      const raster = rasterAyarla(etiketCiz(indirimli ? etiket! : { ...etiket!, eskiFiyat: null }, olcu), ayar, ayar);
      return Buffer.from(etiketBaytlari('tspl', raster, { rulo: olcu.rulo, nokta: olcu.nokta, kopya: 1, koyuluk: ayar.koyuluk })).toString('base64');
    };
    const basilan = () => Buffer.from(y.yazilan.at(-1)!).toString('base64');

    it('yalnız varsayılandan farklı olan saklanır ve gelir; kaldırılınca kayıtta iz kalmaz; sürüm ve denetim satırı yalnız değişince', async () => {
      const { ayar } = await ekran();
      expect(ayar).not.toHaveProperty('alanlar');
      const bir = (await icerik({ indirim: { tasarruf: true, yuzde: true }, urun: { sku: false } })).json;
      expect(bir.ayar).toMatchObject({ alanlar: { indirim: { tasarruf: true } }, surum: ayar.surum + 1 });
      expect(sonDenetim()).toBe('İndirim etiketinde indirim tutarı yazar');
      // Öbür anahtarlar olduğu gibi kalır; iki değişiklik tek satırda
      const iki = (await icerik({ indirim: { barkod: false }, urun: { magaza: true } })).json;
      expect(iki.ayar).toMatchObject({ alanlar: { urun: { magaza: true }, indirim: { barkod: false, tasarruf: true } }, surum: ayar.surum + 2 });
      expect(sonDenetim()).toBe('Ürün etiketinde mağaza adı yazar, indirim etiketinde barkod yazmaz');
      expect(kayit()!.alanlar).toEqual(iki.ayar.alanlar);
      // Aynı ayar yeniden gönderilince ne sürüm ne satır
      const satirlar = () => vt.db.select().from(vt.schema.auditLog).where(eq(vt.schema.auditLog.action, 'etiket.yazici')).all().length;
      const once = satirlar();
      expect((await icerik({ indirim: { barkod: false } })).json.ayar.surum).toBe(ayar.surum + 2);
      expect(satirlar()).toBe(once);
      const son = (await icerik({ indirim: { barkod: true, tasarruf: false }, urun: { magaza: false } })).json;
      expect(son.ayar).toEqual({ ...ayar, surum: ayar.surum + 3 });
      expect(kayit()).not.toHaveProperty('alanlar');
    });

    it('her anahtar açılıp kapanır, denetim satırının İngilizcesi vardır', async () => {
      for (const [tur, alanlar] of Object.entries(ETIKET_ALANLARI))
        for (const [alan, varsayilan] of Object.entries(alanlar))
          for (const v of [!varsayilan, varsayilan]) {
            const once = sonDenetim();
            expect((await icerik({ [tur]: { [alan]: v } })).json.ayar.alanlar?.[tur as EtiketTuru]).toEqual(v === varsayilan ? undefined : { [alan]: v });
            const metin = sonDenetim()!;
            expect(metin).not.toBe(once);
            expect(uyariCevirisi('en', metin), metin).toMatch(v ? /^The (product|discount) label prints the / : /^The (product|discount) label doesn’t print the /);
          }
    });

    it('fiyat, eski fiyat, ad ve ürün etiketinin barkodu kapatılamaz; tanınmayan parça 422', async () => {
      for (const g of [{ indirim: { eski: false } }, { indirim: { fiyat: false } }, { urun: { ad: false } }, { urun: { barkod: false } }, { urun: { tasarruf: true } }, { baska: { sku: true } }, { urun: { sku: 'evet' } }, 5]) expect((await icerik(g)).status, JSON.stringify(g)).toBe(422);
      expect(kayit()?.alanlar).toBeUndefined();
    });

    it('kasiyer değiştiremez ve örneği göremez; baskı ve deneme sürerken değişmez', async () => {
      expect(await icerik({ indirim: { tasarruf: true } }, 'kasa')).toMatchObject({ status: 403, json: { permission: 'ayar.yonet' } });
      y.tut = true;
      await basla([satir('a')]);
      await vi.waitFor(() => expect(y.suren).toBeTruthy());
      expect(await icerik({ urun: { sku: true } })).toMatchObject({ status: 409, json: { code: 'etiket_yazici_mesgul' } });
      expect(kayit()?.alanlar).toBeUndefined();
      y.tut = false;
      y.suren!.tamam();
      await bekle('bitti');
    });

    it('anahtar değişmeden önce hazırlanan iş başlamaz, nedeni yazar; yeni önizlemeyle basılır', async () => {
      const { surum } = (await ekran()).ayar;
      await icerik({ indirim: { tasarruf: true } });
      const r = await h.call('kasa', 'POST', '/etiket/is', { id: no(++sira), ruloSurumu: surum, satirlar: [satir('b', 1, 100_000, 150_000)] });
      expect(r).toMatchObject({ status: 409, json: { code: 'rulo_degisti', error: 'Etiket ayarı değişti. Önizlemeye bakıp yeniden basın', anahtar: 'hata.rulo_degisti' } });
      expect(y.yazilan).toEqual([]);
      await basla([satir('b', 1, 100_000, 150_000)]);
      await bekle('bitti');
      expect(y.yazilan).toHaveLength(1);
    });

    it('basılan önizlemenin aynısı: her anahtarla, iki etikette; Türkçe hesapla da etiket şubenin dilinde', async () => {
      degistir('b', { sku: 'ORN-42' });
      const birlesimler: [EtiketAlanlari, boolean][] = [
        [{ indirim: { tasarruf: true } }, true],
        [{ indirim: { tasarruf: true, yuzde: false, sku: true, magaza: true } }, true],
        [{ indirim: { barkod: false, nitelik: false } }, true],
        [{ urun: { sku: true, magaza: true, nitelik: false }, indirim: { barkod: false } }, false],
      ];
      try {
        const goruntuler = new Set<string>();
        for (const dil of ['tr', 'en'] as const) {
          await h.ok('patron', 'PATCH', '/auth/me/dil', { dil });
          for (const [alanlar, indirimli] of birlesimler) {
            const hepsi = Object.fromEntries(Object.entries(ETIKET_ALANLARI).map(([tur, v]) => [tur, { ...v, ...alanlar[tur as EtiketTuru] }]));
            expect((await icerik(hepsi)).status).toBe(200);
            const beklenen = await onizlemeBaytlari('b', 'patron', indirimli);
            expect((await basla([satir('b', 1, 100_000, indirimli ? 150_000 : undefined)], no(++sira), 'patron')).status).toBe(200);
            await bekle('bitti');
            expect(basilan(), JSON.stringify(alanlar)).toBe(beklenen);
            goruntuler.add(beklenen);
          }
        }
        // Dil değişince hiçbir görüntü değişmedi: iki dilde dört birleşim, dört ayrı görüntü
        expect(goruntuler.size).toBe(4);
        const { etiket } = (await h.ok<EtiketOnizlemeDTO>('patron', 'POST', '/etiket/onizleme', { productIds: ['b'] })).etiketler[0]!;
        expect(etiket!.tasarruf).toEqual(['Save KES\u00a0500', 'Save 500']);
      } finally {
        await h.ok('patron', 'PATCH', '/auth/me/dil', { dil: null });
        degistir('b', { sku: null });
      }
    });

    it('örnek: şubenin dilinde ve parasıyla, deneme etiketinin barkoduyla; her anahtar 60 x 40’ta görünür', async () => {
      const { etiket } = await h.ok<EtiketOrnegiDTO>('patron', 'GET', '/etiket/yazici/ornek');
      expect(etiket).toEqual({ ad: 'Sample Duvet Cover Set', nitelik: 'White · 200x220', fiyat: 1_104_200, eskiFiyat: 1_299_000, birim: '', barkod: '2000000000008', sku: 'ORN-0123', para: { paraBirimi: 'KES', yerel: 'en-KE', kesir: 0 }, tasarruf: ['Save KES\u00a01,948', 'Save 1,948'], magaza: isletmeAdi() });
      const hepsi = Object.fromEntries((Object.keys(ETIKET_ALANLARI.indirim) as EtiketAlani[]).map((a) => [a, true]));
      // Bu denemenin mağazası adsızdır; adı yazılmamış mağazanın satırı hiç basılmaz ve düşen sayılmaz
      const yer = etiketYerlesimi({ ...etiket, magaza: 'Ornek Home' }, baskiOlcusu({ rulo: '60x40', enCok: null, nokta: NOKTA_203, alanlar: { indirim: hepsi } }));
      expect([yer.dusen, yer.kutular.map((k) => k.tur).sort()]).toEqual([[], ['ad', 'barkod', 'eski', 'fiyat', 'kod', 'magaza', 'nitelik', 'rozet', 'sku', 'tasarruf']]);
      // Örnek hiçbir ürünü açmaz
      expect(vt.db.select().from(U()).where(eq(U().barcode, '2000000000008')).all()).toEqual([]);
    });

    it('kayıttaki bilinmeyen parça ve değer sayılmaz: başka sürümün yazdığı kayıtla etiket varsayılan hâliyle basılır', async () => {
      const { setSyncState } = await import('../server/lib/settings');
      setSyncState('etiket.yazici', { rulo: '50x30', surum: 7, alanlar: { indirim: { yeniParca: true, eski: false, yuzde: 'hayir' }, urun: { barkod: false }, baska: {} } });
      expect((await ekran()).ayar).toMatchObject({ rulo: '50x30', surum: 7 });
      expect((await ekran()).ayar).not.toHaveProperty('alanlar');
      setSyncState('etiket.yazici', { rulo: '50x30', surum: 7, alanlar: { indirim: { yeniParca: true, sku: true } } });
      expect((await ekran()).ayar.alanlar).toEqual({ indirim: { sku: true } });
    });

    it('mağazanın adı değişince etiketteki de değişir', async () => {
      const { updateSettings } = await import('../server/lib/settings');
      const once = isletmeAdi();
      try {
        updateSettings({ businessName: 'Ornek Home' });
        expect((await h.ok<EtiketOnizlemeDTO>('kasa', 'POST', '/etiket/onizleme', { productIds: ['a'] })).etiketler[0]!.etiket!.magaza).toBe('Ornek Home');
      } finally {
        updateSettings({ businessName: once });
      }
    });
  });

  describe('etiketin kendi boyu', () => {
    const boy = (rulo: unknown, kim = 'patron') => h.call<EtiketEkraniDTO & { code?: string; error?: string }>(kim, 'PATCH', '/etiket/yazici', { rulo });
    const sonDenetim = () => vt.db.select().from(vt.schema.auditLog).where(eq(vt.schema.auditLog.action, 'etiket.yazici')).all().at(-1)?.message;

    it('70 x 50 saklanır, sürüm artar, eski önizlemeyle iş başlamaz; yazıcıya 70 x 50 gider', async () => {
      const { surum } = (await ekran()).ayar;
      expect(await boy('70x50')).toMatchObject({ status: 200, json: { ayar: { rulo: '70x50', surum: surum + 1 } } });
      expect(sonDenetim()).toBe('Etiket boyu 70x50 mm');
      expect(await h.call('kasa', 'POST', '/etiket/is', { id: no(++sira), ruloSurumu: surum, satirlar: [satir('a')] })).toMatchObject({ status: 409, json: { code: 'rulo_degisti' } });
      expect(y.yazilan).toEqual([]);
      expect((await basla([satir('a')])).status).toBe(200);
      await bekle('bitti');
      const { ayar } = await ekran();
      const [a] = (await h.ok<EtiketOnizlemeDTO>('kasa', 'POST', '/etiket/onizleme', { productIds: ['a'] })).etiketler;
      const olcu = baskiOlcusu(ayar);
      const raster = etiketCiz(a!.etiket!, olcu);
      expect([raster.width, raster.height]).toEqual([560, 400]);
      expect(Buffer.from(y.yazilan.at(-1)!).toString('latin1')).toMatch(/^SIZE 70 mm,50 mm\r\nGAP 2 mm,0 mm\r\n/);
      expect(Buffer.from(y.yazilan.at(-1)!).equals(Buffer.from(etiketBaytlari('tspl', raster, { rulo: olcu.rulo, nokta: olcu.nokta, kopya: 1, koyuluk: 'normal' })))).toBe(true);
    });

    it('geçersiz boy aralığı söyler, hiçbir şey yazılmaz, eski boy kalır', async () => {
      await boy('58x40');
      const once = (await ekran()).ayar;
      for (const rulo of ['', 'x', '200x50', '70x101', '29x30', '50x24', '7.5x50', '70,5x50', '-70x50', '070x050', '70x', 'toString'])
        expect(await h.call('patron', 'PATCH', '/etiket/yazici', { rulo, sag: 1 }), rulo).toMatchObject({ status: 422, json: { code: 'etiket_boyu', error: 'Genişlik 30 ile 104 mm, yükseklik 25 ile 100 mm arasında tam sayı olmalı' } });
      for (const rulo of [70, null, {}]) expect((await boy(rulo)).status).toBe(422);
      expect((await ekran()).ayar).toEqual(once);
    });

    it('ayar yetkisi ister', async () => {
      expect((await boy('70x50', 'kasa')).status).toBe(403);
      expect((await ekran()).ayar.rulo).not.toBe('70x50');
    });

    it('kayıttaki okunamayan ya da aralık dışı boy 50 x 30 sayılır', async () => {
      const { setSyncState } = await import('../server/lib/settings');
      for (const rulo of ['200x50', '70x', '', null, 70, 'toString', { en: 70 }]) {
        setSyncState('etiket.yazici', { rulo, surum: 7 });
        expect((await ekran()).ayar, JSON.stringify(rulo)).toMatchObject({ rulo: '50x30', surum: 7 });
      }
      setSyncState('etiket.yazici', { rulo: '104x100', surum: 7 });
      expect((await ekran()).ayar.rulo).toBe('104x100');
    });
  });

  it('basılan bayt önizlemenin aynısı; kopyalar beşerlik; ayar baskıya geçer; tek denetim satırı', async () => {
    await h.ok('patron', 'PATCH', '/etiket/yazici', { sag: 0.5, ters: true, koyuluk: 'koyu' });
    const r = await basla([satir('b', 7, 100_000, 150_000), satir('a', 1)]);
    expect(r).toMatchObject({ status: 200, json: { asama: 'suruyor', toplam: 8 } });
    const is = await bekle('bitti');
    expect(is).toMatchObject({ gonderilen: 8, toplam: 8, atlanan: [] });
    const [b] = (await h.ok<EtiketOnizlemeDTO>('kasa', 'POST', '/etiket/onizleme', { productIds: ['b'] })).etiketler;
    const raster = rasterAyarla(etiketCiz(b!.etiket!, { rulo: RULO_HAZIR['50x30'], enCok: null, nokta: NOKTA_203 }), { sag: 0.5, asagi: 0, ters: true }, { nokta: NOKTA_203 });
    const beklenen = (kopya: number) => Buffer.from(etiketBaytlari('tspl', raster, { rulo: RULO_HAZIR['50x30'], nokta: NOKTA_203, kopya, koyuluk: 'koyu' })).toString('base64');
    expect(y.yazilan.slice(0, 2).map((v) => Buffer.from(v).toString('base64'))).toEqual([beklenen(5), beklenen(2)]);
    expect(y.yazilan).toHaveLength(3);
    expect(denetim()).toMatchObject([{ message: 'Etiket basımı bitti: yazıcıya 8 / 8 etiket gönderildi, 2 ürün, 1 indirimli', data: { sonuc: 'bitti', gonderilen: 8, urun: 2, indirimli: 1 } }]);
    // Yanıt vermeyen yazıcıya dilindeki soru bir kez sorulur
    expect(y.sorular.filter((n) => n > 0)).toHaveLength(1);
  });

  it('fiyatı değişmiş satır işi başlatmaz: 409 ve yeni fiyatlar; istemcinin tutarı basılmaz', async () => {
    degistir('b', { price: 90_000 });
    expect(await basla([satir('a'), satir('b', 1, 100_000, 150_000)])).toMatchObject({ status: 409, json: { code: 'fiyat_degisti', satirlar: [{ productId: 'b', fiyat: 90_000, eski: { kaynak: 'panel', tutar: 150_000 } }] } });
    // Eski fiyat da karşılaştırılır; indirim kalktıysa null döner
    degistir('b', { price: 100_000, listPrice: null });
    expect(await basla([satir('b', 1, 100_000, 150_000)])).toMatchObject({ status: 409, json: { satirlar: [{ productId: 'b', fiyat: 100_000, eski: null }] } });
    expect(y.yazilan).toEqual([]);
    expect((await ekran()).is).toBeNull();
  });

  it('eski fiyatı istenmeyen indirimli ürün normal etiketle basılır', async () => {
    await basla([satir('b')]);
    await bekle('bitti');
    expect(denetim()[0]!.data).toMatchObject({ indirimli: 0 });
  });

  it('fiyatı 0 ve kaldırılmış ürün adıyla atlanır; hepsi öyleyse iş başlamaz', async () => {
    const r = await basla([satir('sifir', 2, 0), satir('a'), satir('kalkan')]);
    expect(r.json).toMatchObject({ toplam: 1, atlanan: [{ ad: 'Urun sifir', neden: 'sifir' }, { ad: 'Urun kalkan', neden: 'yok' }] });
    await bekle('bitti');
    expect(await basla([satir('sifir', 1, 0)])).toMatchObject({ status: 409, json: { code: 'etiket_bos' } });
  });

  it('baskı sırasında fiyatı değişen ürün atlanır ve listelenir', async () => {
    y.tut = true;
    await basla([satir('a', 6), satir('b')]);
    await vi.waitFor(() => expect(y.suren).toBeTruthy());
    degistir('a', { price: 1 });
    y.tut = false;
    y.suren!.tamam();
    const is = await bekle('bitti');
    // Çıkan 5 etiket eski fiyatı taşıyor
    expect(is).toMatchObject({ gonderilen: 6, toplam: 7, atlanan: [{ ad: 'Urun a', neden: 'degisti', gonderilen: 5 }] });
    expect(denetim()[0]!.data).toMatchObject({ urun: 2, basilmayan: 1, eskiFiyatli: 1 });
  });

  it('ürünün son öbeği beklerken fiyatı değişirse çıkan etiketler söylenir; değişmeyen söylenmez', async () => {
    y.tut = true;
    await basla([satir('b', 5, 100_000, 150_000), satir('a')]);
    await bekle('bekliyor');
    degistir('b', { price: 120_000, listPrice: null });
    y.tut = false;
    y.suren!.tamam();
    expect(await bekle('bitti')).toMatchObject({ gonderilen: 6, toplam: 6, atlanan: [{ productId: 'b', neden: 'degisti', gonderilen: 5 }] });
    expect(denetim()).toMatchObject([{ message: 'Etiket basımı bitti: yazıcıya 6 / 6 etiket gönderildi, 2 ürün, 1 indirimli; 1 ürün baskı sırasında değişti, etiketi geçersiz', data: { eskiFiyatli: 1, basilmayan: 0 } }]);
  });

  it('etiketleri bittikten sonra, iş sürerken fiyatı değişen ürün de sayısıyla söylenir', async () => {
    y.tut = true;
    await basla([satir('b', 3, 100_000, 150_000), satir('a')]);
    await vi.waitFor(() => expect(y.suren).toBeTruthy());
    const ilk = y.suren!;
    ilk.tamam();
    await vi.waitFor(() => expect(y.suren && y.suren !== ilk).toBe(true));
    degistir('b', { price: 120_000 });
    y.tut = false;
    y.suren!.tamam();
    expect(await bekle('bitti')).toMatchObject({ gonderilen: 4, toplam: 4, atlanan: [{ productId: 'b', ad: 'Urun b', neden: 'degisti', gonderilen: 3 }] });
    expect(denetim()[0]!.data).toMatchObject({ eskiFiyatli: 1, basilmayan: 0, urun: 2 });
  });

  it('yarıda kalan son öbek için "çıktı" denirse de fiyatı değişen ürün söylenir', async () => {
    y.tut = true;
    const { json } = await basla([satir('a', 2)]);
    await bekle('bekliyor');
    y.stop();
    await bekle('yarida');
    degistir('a', { price: 120_000 });
    y.tut = false;
    y.start();
    await h.ok('kasa', 'POST', '/etiket/yazici/acildi');
    await h.ok('kasa', 'POST', `/etiket/is/${json.id}/devam`, { sonEtiketCikti: true });
    expect(await bekle('bitti')).toMatchObject({ gonderilen: 2, atlanan: [{ productId: 'a', neden: 'degisti', gonderilen: 2 }] });
    expect(y.yazilan).toEqual([]);
  });

  it('aynı kimlik aynı işi döner, yeniden açılıştan sonra da; ikinci iş 409', async () => {
    y.tut = true;
    const id = no(++sira);
    await basla([satir('a', 2)], id);
    await vi.waitFor(() => expect(y.suren).toBeTruthy());
    expect(await basla([satir('b')], id)).toMatchObject({ status: 200, json: { id, toplam: 2 } });
    expect(await basla([satir('b')])).toMatchObject({ status: 409, json: { code: 'etiket_yazici_mesgul' } });
    expect(await h.call('patron', 'PATCH', '/etiket/yazici', { rulo: '40x30' })).toMatchObject({ status: 409 });
    y.tut = false;
    y.suren!.tamam();
    await bekle('bitti');
    const sonraki = no(++sira);
    await basla([satir('b')], sonraki);
    await bekle('bitti');
    // Kapanmış önceki iş özetiyle döner, yeniden basılmaz
    const n = y.yazilan.length;
    expect(await basla([satir('a')], id)).toMatchObject({ status: 200, json: { id, asama: 'bitti', gonderilen: 2 } });
    expect(y.yazilan).toHaveLength(n);
    expect(denetim()).toHaveLength(2);
  });

  it('kâğıt bitince bekler, takılınca kendiliğinden sürer; kapak, şerit ve duraklatma ayrı', async () => {
    y.durumlar = { kagitYok: true };
    await basla([satir('a')]);
    expect(await bekle('bekliyor')).toMatchObject({ neden: 'kagit', gonderilen: 0 });
    for (const [bayt, neden] of [[0x01, 'kapak'], [0x08, 'serit'], [0x10, 'durakladi'], [0x02, 'kagit']] as const) {
      y.durumlar = { yanit: Uint8Array.of(bayt) };
      await vi.waitFor(async () => expect((await ekran()).is!.neden).toBe(neden));
    }
    y.durumlar = {};
    expect(await bekle('bitti')).toMatchObject({ gonderilen: 1, neden: null });
  });

  it('15 saniyede bitmeyen yazım: iş bekler, yazım bitince sürer', async () => {
    y.tut = true;
    await basla([satir('a')]);
    expect(await bekle('bekliyor')).toMatchObject({ neden: 'yanit' });
    y.durumlar = { kagitYok: true };
    await vi.waitFor(async () => expect((await ekran()).is!.neden).toBe('kagit'));
    y.durumlar = {};
    y.tut = false;
    y.suren!.tamam();
    await bekle('bitti');
  });

  it('beklerken iptal: yarım etiket; yazıcı kapatılıp açılana dek basılmaz', async () => {
    y.tut = true;
    const { json } = await basla([satir('a', 6)]);
    await bekle('bekliyor');
    await h.ok('kasa', 'POST', `/etiket/is/${json.id}/iptal`);
    await bekle('iptal');
    expect(denetim()).toMatchObject([{ data: { sonuc: 'iptal', gonderilen: 0, urun: 0 } }]);
    y.tut = false;
    expect((await ekran()).yazici.yarim).toBe(true);
    expect(await basla([satir('a')])).toMatchObject({ status: 409, json: { code: 'etiket_yarim' } });
    expect(await h.call('patron', 'POST', '/etiket/yazici/deneme')).toMatchObject({ status: 409, json: { code: 'etiket_yarim' } });
    // Kapanıp açıldı: USB'den düşüp geri geldi
    y.tak([]);
    await Promise.resolve();
    y.tak([XP420]);
    await vi.waitFor(async () => expect((await ekran()).yazici.yarim).toBe(false));
    await basla([satir('a')]);
    await bekle('bitti');
  });

  it('yarım etiket yazıcısına bağlıdır: seçimi bırakmak ya da başka yazıcı seçip dönmek onu silmez', async () => {
    const sec = (g: object) => h.ok<EtiketEkraniDTO>('patron', 'PATCH', '/etiket/yazici', g);
    y.tak([XP420, TE200]);
    y.tut = true;
    const { json } = await basla([satir('a')]);
    await bekle('bekliyor');
    await h.ok('kasa', 'POST', `/etiket/is/${json.id}/iptal`);
    await bekle('iptal');
    y.tut = false;
    // Öteki yazıcıda yarım etiket yok, basar; geri dönülünce engel yerinde
    expect((await sec({ cihaz: TE200.yol })).yazici).toMatchObject({ bagli: { ad: 'TSC TE200' }, yarim: false });
    await basla([satir('a')]);
    await bekle('bitti');
    expect((await sec({ cihaz: XP420.yol })).yazici.yarim).toBe(true);
    expect(await basla([satir('a')])).toMatchObject({ status: 409, json: { code: 'etiket_yarim' } });
    // Tek kesin yazıcı bırakılınca aynı istekte yeniden bağlanır, engel kalkmaz
    y.tak([XP420]);
    expect((await sec({ cihaz: null })).yazici).toMatchObject({ bagli: { ad: 'Xprinter XP-420B' }, yarim: true });
    expect(await basla([satir('a')])).toMatchObject({ status: 409, json: { code: 'etiket_yarim' } });
    // Başka yazıcı seçiliyken kapatılıp açılsa da silinir
    y.tak([XP420, TE200]);
    await sec({ cihaz: TE200.yol });
    y.tak([TE200]);
    await Promise.resolve();
    y.tak([XP420, TE200]);
    await Promise.resolve();
    expect((await sec({ cihaz: XP420.yol })).yazici.yarim).toBe(false);
  });

  it('sunucu yazım sürerken kapandıysa yarım etiket o anki yazıcıya yazılır, sonradan seçilene değil', async () => {
    const { getSyncState, setSyncState } = await import('../server/lib/settings');
    y.tak([XP420, TE200]);
    y.tut = true;
    const { json } = await basla([satir('a')]);
    await bekle('bekliyor');
    const [is, ilerleme] = ['etiket.is', 'etiket.is.ilerleme'].map((k) => getSyncState<object>(k)!);
    await h.ok('kasa', 'POST', `/etiket/is/${json.id}/iptal`);
    await bekle('iptal');
    y.tut = false;
    await h.ok('kasa', 'POST', '/etiket/yazici/acildi');
    // Yeniden açılış: kayıt yazım sürerkenki gibi; ilk istek yazıcıyı değiştiriyor
    setSyncState('etiket.is', is);
    setSyncState('etiket.is.ilerleme', ilerleme);
    expect((await h.ok<EtiketEkraniDTO>('patron', 'PATCH', '/etiket/yazici', { cihaz: TE200.yol })).yazici.yarim).toBe(false);
    expect((await ekran()).yazici.yarim).toBe(false);
    expect((await h.ok<EtiketEkraniDTO>('patron', 'PATCH', '/etiket/yazici', { cihaz: XP420.yol })).yazici.yarim).toBe(true);
    await h.ok('kasa', 'POST', `/etiket/is/${json.id}/iptal`);
  });

  it('yazım takılınca neden sorulurken gelen iptal de yazımı bırakır', async () => {
    let yanitla = () => {};
    y.durumTut = new Promise<void>((tamam) => (yanitla = tamam));
    y.tut = true;
    const { json } = await basla([satir('a', 6)]);
    await vi.waitFor(() => expect(y.sorular.at(-1)).toBe(0));
    expect((await ekran()).is!.asama).toBe('suruyor');
    await h.ok('kasa', 'POST', `/etiket/is/${json.id}/iptal`);
    yanitla();
    y.durumTut = null;
    expect(await bekle('iptal')).toMatchObject({ gonderilen: 0, iptalEdiliyor: false });
    expect((await ekran()).yazici.yarim).toBe(true);
    y.tut = false;
    await h.ok('kasa', 'POST', '/etiket/yazici/acildi');
    expect((await basla([satir('a')])).status).toBe(200);
    await bekle('bitti');
  });

  it('yarım etiket: köprü yeniden başlayınca silinmiş sayılmaz; kişi "Kapatıp açtım" deyince basılır', async () => {
    y.tut = true;
    const { json } = await basla([satir('a')]);
    await bekle('bekliyor');
    y.stop();
    const is = await bekle('yarida');
    expect(is).toMatchObject({ gonderilen: 0, sonEtiket: { ad: 'Urun a', kopya: 1 } });
    y.tut = false;
    y.start();
    await Promise.resolve();
    expect((await ekran()).yazici.yarim).toBe(true);
    expect(await h.call('kasa', 'POST', `/etiket/is/${json.id}/devam`, { sonEtiketCikti: false })).toMatchObject({ status: 409, json: { code: 'etiket_yarim' } });
    await h.ok('kasa', 'POST', '/etiket/yazici/acildi');
    await h.ok('kasa', 'POST', `/etiket/is/${json.id}/devam`, { sonEtiketCikti: false });
    expect(await bekle('bitti')).toMatchObject({ gonderilen: 1 });
    expect(denetim()).toHaveLength(1);
  });

  /** Yazımı yarıda bırakılan iş: yazıcıda yarım etiket kalır */
  const yarimBirak = async () => {
    y.tut = true;
    const { json } = await basla([satir('a')]);
    await bekle('bekliyor');
    await h.ok('kasa', 'POST', `/etiket/is/${json.id}/iptal`);
    await bekle('iptal');
    y.tut = false;
    expect((await ekran()).yazici.yarim).toBe(true);
  };

  it('yazıcı kapalıyken "Kapatıp açtım" denirse sonraki yarım etiket başka yazıcı takılınca silinmez', async () => {
    await yarimBirak();
    y.tak([]);
    await Promise.resolve();
    await h.ok('kasa', 'POST', '/etiket/yazici/acildi');
    y.tak([XP420]);
    await Promise.resolve();
    await yarimBirak();
    y.tak([XP420, TE200]);
    await Promise.resolve();
    expect((await ekran()).yazici.yarim).toBe(true);
  });

  it('köprü yeniden başlayınca kimliği ilk taramada okunamayan yazıcı kapanmış sayılmaz', async () => {
    y.tut = true;
    await basla([satir('a')]);
    await bekle('bekliyor');
    y.stop();
    await bekle('yarida');
    y.tut = false;
    y.liste = [okunmadan(XP420)];
    y.start();
    await Promise.resolve();
    expect((await ekran()).yazici.yarim).toBe(true);
    y.tak([XP420]);
    await Promise.resolve();
    expect((await ekran()).yazici).toMatchObject({ yarim: true, bagli: { ad: 'Xprinter XP-420B' } });
  });

  it('etiket yazıcısı kapalıyken takılan aynı numaralı başka yazıcı, kimliği okunmadan yarım etiketi sildirmez', async () => {
    await yarimBirak();
    for (const liste of [[], [okunmadan(FIS)], [FIS]]) {
      y.tak(liste);
      await Promise.resolve();
    }
    y.stop();
    expect((await ekran()).yazici.yarim).toBe(true);
    y.start();
    y.tak([FIS, okunmadan(XP420)]);
    await Promise.resolve();
    expect((await ekran()).yazici.yarim).toBe(true);
    y.tak([FIS, XP420]);
    await Promise.resolve();
    expect((await ekran()).yazici.yarim).toBe(false);
  });

  it('kâğıt beklerken fiyat değişip iş durdurulursa çıkan etiketler yine söylenir; yarıda kalan bırakılınca da', async () => {
    const baslat = async () => {
      degistir('a', { price: 100_000 });
      y.tut = true;
      const { json } = await basla([satir('a', 10), satir('b', 2)]);
      await vi.waitFor(() => expect(y.suren).toBeTruthy());
      y.durumlar = { kagitYok: true };
      y.tut = false;
      const s = y.suren!;
      y.suren = null;
      s.tamam();
      await bekle('bekliyor');
      return json.id;
    };
    const beklenen = { gonderilen: 5, atlanan: [{ productId: 'a', neden: 'degisti', gonderilen: 5 }], kalan: [{ productId: 'a', kopya: 10 }, { productId: 'b', kopya: 2 }] };
    let id = await baslat();
    degistir('a', { price: 120_000 });
    await h.ok('kasa', 'POST', `/etiket/is/${id}/iptal`);
    expect(await bekle('iptal')).toMatchObject(beklenen);
    y.durumlar = {};
    id = await baslat();
    y.tak([]);
    await bekle('yarida');
    degistir('a', { price: 120_000 });
    expect(await h.ok('kasa', 'POST', `/etiket/is/${id}/iptal`)).toMatchObject(beklenen);
    expect(denetim().map((d) => d.data)).toMatchObject([{ eskiFiyatli: 1 }, { eskiFiyatli: 1 }]);
  });

  it('durdurulan iş basılmayan etiketleri ürün ürün söyler; biten işte kalan yok', async () => {
    y.tut = true;
    const { json } = await basla([satir('c'), satir('a', 7), satir('b', 2, 100_000, 150_000)]);
    for (let n = 0; n < 2; n++) {
      await vi.waitFor(() => expect(y.suren).toBeTruthy());
      const s = y.suren!;
      y.suren = null;
      if (n) y.durumlar = { kagitYok: true };
      s.tamam();
    }
    await vi.waitFor(async () => expect((await ekran()).is).toMatchObject({ asama: 'bekliyor', neden: 'kagit', gonderilen: 6, kalan: [] }));
    await h.ok('kasa', 'POST', `/etiket/is/${json.id}/iptal`);
    expect((await bekle('iptal')).kalan).toEqual([{ productId: 'a', kopya: 2, eski: false }, { productId: 'b', kopya: 2, eski: true }]);
    y.durumlar = {};
    y.tut = false;
    await basla([satir('a')]);
    expect((await bekle('bitti')).kalan).toEqual([]);
  });

  it('iş kimliğiyle sorulur: araya başka iş girdiyse de sonucu söyler; başlamamış iş 404', async () => {
    const id = no(++sira);
    await basla([satir('a', 2)], id);
    await bekle('bitti');
    await basla([satir('b')]);
    await bekle('bitti');
    expect(await h.call('kasa', 'GET', `/etiket/is/${id}`)).toMatchObject({ status: 200, json: { id, asama: 'bitti', gonderilen: 2 } });
    expect(await h.call('kasa', 'GET', `/etiket/is/${no(++sira)}`)).toMatchObject({ status: 404 });
  });

  it('sağlıklı baskıda iptal öbeğin bitmesini bekler, yarım etiket kalmaz', async () => {
    y.durumlar = { kagitYok: true };
    const { json } = await basla([satir('a', 100)]);
    await bekle('bekliyor');
    await h.ok('kasa', 'POST', `/etiket/is/${json.id}/iptal`);
    await bekle('iptal');
    expect((await ekran()).yazici.yarim).toBe(false);
    expect(denetim()).toHaveLength(1);
  });

  it('yazıcı çıkarılınca iş yarıda kalır; "evet" sürdürür, "hayır" son öbeği yeniden basar, "bırak" kapatır', async () => {
    const yaridaBirak = async () => {
      y.yazilan = [];
      y.tut = true;
      const { json } = await basla([satir('a', 12)]);
      await vi.waitFor(() => expect(y.suren).toBeTruthy());
      const ilk = y.suren!;
      y.suren = null;
      ilk.tamam();
      // İkinci öbek yazıcıya giderken kablo çıktı
      await vi.waitFor(() => expect(y.suren).toBeTruthy());
      y.tak([]);
      y.suren!.red(new Hata('yazilamadi', 'çıkarıldı', true));
      y.suren = null;
      y.tut = false;
      expect(await bekle('yarida')).toMatchObject({ gonderilen: 5, toplam: 12, sonEtiket: { ad: 'Urun a', kopya: 5 } });
      expect((await ekran()).yazici).toMatchObject({ bagli: null, kopuk: 'Xprinter XP-420B' });
      expect(await h.call('kasa', 'POST', `/etiket/is/${json.id}/devam`, { sonEtiketCikti: true })).toMatchObject({ status: 409 });
      y.tak([{ ...XP420, yol: 'usb#baska-kapi', kapi: 'USB005' }]);
      await vi.waitFor(async () => expect((await ekran()).yazici).toMatchObject({ yarim: false, bagli: { ad: 'Xprinter XP-420B' } }));
      return json.id;
    };
    let id = await yaridaBirak();
    // Yazım yarıdayken yeni iş başlamaz
    expect(await basla([satir('b')])).toMatchObject({ status: 409, json: { code: 'etiket_yazici_mesgul' } });
    await h.ok('kasa', 'POST', `/etiket/is/${id}/devam`, { sonEtiketCikti: true });
    expect(await bekle('bitti')).toMatchObject({ gonderilen: 12 });
    // Yarım kalan ikinci öbek basılmamıştır: soru ilk öbek içindir, ikincisi sorulmadan yinelenir
    expect(y.yazilan).toHaveLength(3);
    id = await yaridaBirak();
    await h.ok('kasa', 'POST', `/etiket/is/${id}/devam`, { sonEtiketCikti: false });
    expect(await bekle('bitti')).toMatchObject({ gonderilen: 12 });
    expect(y.yazilan).toHaveLength(4);
    id = await yaridaBirak();
    expect(await h.ok('kasa', 'POST', `/etiket/is/${id}/iptal`)).toMatchObject({ asama: 'iptal', gonderilen: 5 });
    expect(denetim()).toHaveLength(3);
  });

  it('yazımı yarım kalan ürün basılmış sayılmaz: soru önceki ürünü adıyla sorar, "evet" yarım kalanı yeniden basar', async () => {
    y.tut = true;
    const { json } = await basla([satir('a'), satir('b'), satir('c')]);
    await vi.waitFor(() => expect(y.suren).toBeTruthy());
    const ilk = y.suren!;
    y.suren = null;
    ilk.tamam();
    await vi.waitFor(() => expect(y.suren).toBeTruthy());
    y.tak([]);
    y.suren!.red(new Hata('yazilamadi', 'çıkarıldı', true));
    y.suren = null;
    y.tut = false;
    expect(await bekle('yarida')).toMatchObject({ gonderilen: 1, sonEtiket: { ad: 'Urun a', kopya: 1 } });
    y.tak([XP420]);
    await vi.waitFor(async () => expect((await ekran()).yazici.yarim).toBe(false));
    await h.ok('kasa', 'POST', `/etiket/is/${json.id}/devam`, { sonEtiketCikti: true });
    expect(await bekle('bitti')).toMatchObject({ gonderilen: 3, atlanan: [] });
    expect(y.yazilan).toHaveLength(3);
  });

  it('ilk öbeğin yazımı yarım kaldıysa sorulacak etiket yok', async () => {
    y.tut = true;
    const { json } = await basla([satir('a', 2)]);
    await vi.waitFor(() => expect(y.suren).toBeTruthy());
    y.tak([]);
    y.suren!.red(new Hata('yazilamadi', 'çıkarıldı', true));
    y.suren = null;
    y.tut = false;
    expect(await bekle('yarida')).toMatchObject({ gonderilen: 0, sonEtiket: null });
    y.tak([XP420]);
    await vi.waitFor(async () => expect((await ekran()).yazici.yarim).toBe(false));
    await h.ok('kasa', 'POST', `/etiket/is/${json.id}/devam`, { sonEtiketCikti: true });
    expect(await bekle('bitti')).toMatchObject({ gonderilen: 2 });
    expect(y.yazilan).toHaveLength(1);
  });

  it('yazıcıya hiçbir şey gitmediyse son etiket önceki öbeğindir', async () => {
    y.tut = true;
    const { json } = await basla([satir('a', 6)]);
    await vi.waitFor(() => expect(y.suren).toBeTruthy());
    y.hata = new Hata('cihaz_yok', 'takılı değil');
    y.suren!.tamam();
    await bekle('yarida');
    y.hata = null;
    y.tut = false;
    await h.ok('kasa', 'POST', `/etiket/is/${json.id}/devam`, { sonEtiketCikti: true });
    expect(await bekle('bitti')).toMatchObject({ gonderilen: 6 });
    expect(y.yazilan).toHaveLength(2);
  });

  it('sunucu iş sürerken kapandıysa iş yarıda görünür ve kendiliğinden sürmez', async () => {
    const { setSyncState } = await import('../server/lib/settings');
    const id = no(++sira);
    setSyncState('etiket.is', { id, userId: 'u', at: 1, satirlar: [{ productId: 'a', ad: 'Urun a', kopya: 10, fiyat: 100_000, eski: null }], toplam: 10, atlanan: [] });
    setSyncState('etiket.is.ilerleme', { id, asama: 'suruyor', neden: null, satir: 0, kopya: 5, gonderilen: 5, son: { satir: 0, kopya: 0, adet: 5, once: 0 }, ucusta: false, atlanan: [] });
    expect((await ekran()).is).toMatchObject({ id, asama: 'yarida', gonderilen: 5, sonEtiket: { ad: 'Urun a', kopya: 5 } });
    expect(await basla([satir('a')], id)).toMatchObject({ status: 200, json: { id, asama: 'yarida' } });
    expect(y.yazilan).toEqual([]);
    await h.ok('kasa', 'POST', `/etiket/is/${id}/devam`, { sonEtiketCikti: false });
    expect(await bekle('bitti')).toMatchObject({ gonderilen: 10 });
    expect(y.yazilan).toHaveLength(2);
  });

  it('sınırlar: 2000 etiket, 100 kopya, aynı ürün iki kez, eski rulo sürümü', async () => {
    const cok = Array.from({ length: 21 }, (_, n) => satir(`x${n}`, 100));
    expect(await basla(cok)).toMatchObject({ status: 400, json: { code: 'etiket_cok' } });
    expect((await basla([satir('a', 101)])).status).toBe(422);
    expect((await basla([satir('a'), satir('a')])).status).toBe(422);
    const { surum } = (await ekran()).ayar;
    await h.ok('patron', 'PATCH', '/etiket/yazici', { rulo: '40x30' });
    expect(await h.call('kasa', 'POST', '/etiket/is', { id: no(++sira), ruloSurumu: surum, satirlar: [satir('a')] })).toMatchObject({ status: 409, json: { code: 'rulo_degisti' } });
  });

  it('gün kapalıyken de basılır; ekran günün kapalı olduğunu ve ürünlerin alındığı anı söyler', async () => {
    const { setSyncState } = await import('../server/lib/settings');
    setSyncState('laffogato.menu', { lastSuccessAt: 1234 });
    expect(await ekran()).toMatchObject({ gunAcik: false, urunlerAlindi: 1234 });
    await basla([satir('a')]);
    await bekle('bitti');
  });
});

describe('yazıcının seçilmesi', () => {
  const tak = async (...liste: UsbYazici[]) => {
    y.tak(liste);
    return (await ekran()).yazici;
  };
  const sec = (g: object) => h.call<EtiketEkraniDTO>('patron', 'PATCH', '/etiket/yazici', g);
  const yazicilar = async (...printers: { Name: string; PortName: string; DriverName: string }[]) => {
    const { createApp } = await import('../server/app');
    await createApp().request('/api/kasa/yazicilar', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ printers }) }, { incoming: { socket: { remoteAddress: '127.0.0.1' } } });
  };
  beforeEach(async () => {
    const { updateSettings } = await import('../server/lib/settings');
    updateSettings({ receiptPrinter: null });
    for (const key of ['etiket.yazici', 'etiket.is', 'kasa.yazicilar', 'kasa.yaziciYanit']) vt.db.delete(vt.schema.syncState).where(eq(vt.schema.syncState.key, key)).run();
    y = new SahteKopru();
    y.liste = [];
    yaziciModulu.etiketKoprusunuKur(y);
    yaziciModulu.etiketKoprusuAyarla();
  });

  it('tek kesin etiket yazıcısı kendiliğinden bağlanır, hiçbir şey basmaz; çıkarılınca seçili kalır', async () => {
    expect(await tak(FIS, XP420)).toMatchObject({ bagli: { ad: 'Xprinter XP-420B' }, dil: 'tspl', dilSorulur: false, cihazlar: [{ sinif: 'fis' }, { sinif: 'kesin', bagli: true }] });
    expect(y.yazilan).toEqual([]);
    expect(await tak(FIS)).toMatchObject({ bagli: null, kopuk: 'Xprinter XP-420B' });
    // Başka kesin yazıcı takıldı: seçim kendiliğinden değişmez
    expect(await tak(TE200)).toMatchObject({ bagli: null, kopuk: 'Xprinter XP-420B' });
    expect(await sec({ cihaz: TE200.yol })).toMatchObject({ status: 200, json: { yazici: { bagli: { ad: 'TSC TE200' }, kopuk: null } } });
  });

  it('iki kesin yazıcıda kişi seçer; iki kipli ve bilinmeyen kendiliğinden bağlanmaz; fiş ve desteklenmeyen seçilemez', async () => {
    expect((await tak(XP420, TE200)).bagli).toBeNull();
    expect((await sec({ cihaz: XP420.yol })).json.yazici.bagli).toEqual({ ad: 'Xprinter XP-420B' });
    expect((await sec({ cihaz: null })).json.yazici).toMatchObject({ bagli: null, kopuk: null });
    const brother = cihaz({ ad: 'Brother QL-800' });
    expect(await tak(IKI_KIPLI, YABANCI, FIS, brother)).toMatchObject({ bagli: null, cihazlar: [{ sinif: 'iki_kipli' }, { sinif: 'bilinmiyor' }, { sinif: 'fis' }, { sinif: 'desteklenmiyor', neden: 'dil' }] });
    for (const c of [FIS, brother]) expect(await sec({ cihaz: c.yol })).toMatchObject({ status: 409, json: { code: 'etiket_yazici_secilemez' } });
    expect((await sec({ cihaz: IKI_KIPLI.yol })).json.yazici.bagli).toEqual({ ad: 'Xprinter XP-365B' });
  });

  it('kişinin fiş için seçtiği yazıcı alınmaz; fişlerin kendiliğinden gittiği yazıcı onay ister', async () => {
    await yazicilar({ Name: 'XP-365B', PortName: 'USB003', DriverName: 'XP-365B' });
    expect((await tak(IKI_KIPLI)).cihazlar[0]).toMatchObject({ engel: 'fis' });
    expect(await sec({ cihaz: IKI_KIPLI.yol })).toMatchObject({ status: 409, json: { code: 'etiket_yazici_onay' } });
    expect((await sec({ cihaz: IKI_KIPLI.yol, onay: true })).json.yazici).toMatchObject({ bagli: { ad: 'Xprinter XP-365B' }, fisYazicisiYok: true });
    await h.ok('patron', 'PUT', '/admin/yazici', { name: 'XP-365B' });
    expect((await ekran()).yazici).toMatchObject({ bagli: null, cihazlar: [{ engel: 'fis_secili' }] });
    expect(await sec({ cihaz: IKI_KIPLI.yol, onay: true })).toMatchObject({ status: 409, json: { code: 'etiket_yazici_secilemez' } });
  });

  it('seçili USB fiş yazıcısı varken kapısı bilinmeyen yazıcı kendiliğinden bağlanmaz, sorulur', async () => {
    await yazicilar({ Name: 'POS-80C', PortName: 'USB001', DriverName: 'POS-80C' });
    await h.ok('patron', 'PUT', '/admin/yazici', { name: 'POS-80C' });
    expect(await tak(TE200)).toMatchObject({ bagli: null, cihazlar: [{ sinif: 'kesin', engel: 'kapi' }] });
    expect((await sec({ cihaz: TE200.yol })).json.yazici.bagli).toEqual({ ad: 'TSC TE200' });
  });

  it('bağlanan yazıcının Windows adı fişe seçilmez, köprü kapalıyken de; kasa penceresi yeniden açılana dek fiş çıkmaz', async () => {
    const fis = async () => (await h.ok<{ effective: string | null; reopen?: true }>('patron', 'GET', '/admin/yazici'));
    await yazicilar({ Name: 'Etiketlik', PortName: 'USB002', DriverName: 'Genel' });
    expect((await fis()).effective).toBe('Etiketlik');
    expect(await tak(XP420)).toMatchObject({ bagli: { ad: 'Xprinter XP-420B' }, fisYazicisiYok: true });
    expect((await fis()).effective).toBeNull();
    yaziciModulu.etiketKoprusunuKur(null);
    expect((await fis()).effective).toBeNull();
    // Fiş yazıcısı seçildi ama Windows'un varsayılanı hâlâ etiket yazıcısı
    await yazicilar({ Name: 'Etiketlik', PortName: 'USB002', DriverName: 'Genel' }, { Name: 'POS-80C', PortName: 'USB001', DriverName: 'POS-80C' });
    expect((await fis()).effective).toBe('POS-80C');
  });

  it('başka USB kapısına taşınan yazıcının eski Windows adı da fişlere ayrılmaz; bırakılınca unutulur', async () => {
    const fis = async () => (await h.ok<{ effective: string | null }>('patron', 'GET', '/admin/yazici')).effective;
    // Yalnız etiket yazıcısı var, Windows'taki adı ve sürücüsü tanınmıyor
    await yazicilar({ Name: 'Etiketlik', PortName: 'USB002', DriverName: 'Genel' });
    await tak(XP420);
    expect(await fis()).toBeNull();
    await tak({ ...XP420, yol: 'usb#yeni', kapi: 'USB004', kuyruklar: [{ ad: 'Etiketlik (Kopya 1)', surucu: 'Genel' }] });
    await yazicilar({ Name: 'Etiketlik', PortName: 'USB002', DriverName: 'Genel' }, { Name: 'Etiketlik (Kopya 1)', PortName: 'USB004', DriverName: 'Genel' });
    expect(await fis()).toBeNull();
    await yazicilar({ Name: 'Etiketlik', PortName: 'USB002', DriverName: 'Genel' });
    expect(await fis()).toBeNull();
    // Kişinin yeniden seçtiği aynı yazıcıda da
    await sec({ cihaz: 'usb#yeni' });
    expect(await fis()).toBeNull();
    y.tak([]);
    await sec({ cihaz: null });
    expect(await fis()).toBe('Etiketlik');
  });

  it('yanlış kapıya kurulan fiş yazıcısı kendi kapısına alınınca fişler ona döner', async () => {
    const fis = async () => (await h.ok<{ effective: string | null }>('patron', 'GET', '/admin/yazici')).effective;
    const kuyruk = (ad: string, surucu = ad) => ({ ad, surucu });
    await yazicilar({ Name: 'Etiketlik', PortName: 'USB002', DriverName: 'Genel' }, { Name: 'POS-80C', PortName: 'USB002', DriverName: 'POS-80C' });
    await tak({ ...XP420, kuyruklar: [kuyruk('Etiketlik', 'Genel'), kuyruk('POS-80C')] }, { ...FIS, kuyruklar: [] });
    expect(await fis()).toBeNull();
    // Kuyruk etiket yazıcısının kapısından ayrıldı; fiş yazıcısı henüz takılı değil
    await tak(XP420);
    expect(await fis()).toBe('POS-80C');
    // Etiket yazıcısı taşındıktan sonra kuyruk takılı öteki yazıcıya geçti
    await tak({ ...XP420, kuyruklar: [kuyruk('Etiketlik', 'Genel'), kuyruk('POS-80C')] });
    await tak({ ...XP420, yol: 'usb#yeni', kapi: 'USB004', kuyruklar: [] });
    expect(await fis()).toBeNull();
    await tak({ ...XP420, yol: 'usb#yeni', kapi: 'USB004', kuyruklar: [] }, FIS);
    expect(await fis()).toBe('POS-80C');
  });

  it('kimliği ilk taramada okunamayan yazıcı okununca bağlı kalır, iki yönde de', async () => {
    const ZEBRA = cihaz({ ad: 'Zebra', uretici: 'Zebra Technologies', model: 'ZTC ZD220-203dpi ZPL', id1284: 'MFG:Zebra Technologies;MDL:ZTC ZD220-203dpi ZPL;CMD:ZPL;', kapi: 'USB006', kuyruklar: [{ ad: 'ZDesigner ZD220-203dpi ZPL', surucu: 'ZDesigner ZD220-203dpi ZPL' }] });
    expect(await tak(okunmadan(ZEBRA))).toMatchObject({ bagli: { ad: 'ZDesigner ZD220-203dpi ZPL' }, dil: 'zpl' });
    expect(await tak(ZEBRA)).toMatchObject({ bagli: { ad: 'Zebra Technologies ZTC ZD220-203dpi ZPL' }, kopuk: null, dil: 'zpl' });
    await basla([satir('a')]);
    await bekle('bitti');
    // Çıkarılıp takıldı, kimliği yine geç okundu: adı ve kimliği unutulmaz
    await tak();
    expect(await tak(okunmadan(ZEBRA))).toMatchObject({ bagli: { ad: 'Zebra Technologies ZTC ZD220-203dpi ZPL' }, kopuk: null });
    // Aynı donanım numaralı başka model, başka kapıda: kimliği okunmadan o sayılmaz
    expect(await tak({ ...okunmadan(ZEBRA), yol: 'usb#baska', kapi: 'USB009', kuyruklar: [] })).toMatchObject({ bagli: null, kopuk: 'Zebra Technologies ZTC ZD220-203dpi ZPL' });
    expect(await tak({ ...ZEBRA, yol: 'usb#baska', kapi: 'USB009', kuyruklar: [] })).toMatchObject({ bagli: { ad: 'Zebra Technologies ZTC ZD220-203dpi ZPL' } });
  });

  it('kimliği okunmadan yarım kalan etiket, kimliği okununca da o yazıcınındır', async () => {
    const [once, sonra] = [okunmadan(XP420), XP420].map((c) => ({ ...c, kuyruklar: [{ ad: 'XP-420B', surucu: 'XP-420B' }] }));
    expect(await tak(once!)).toMatchObject({ bagli: { ad: 'XP-420B' }, dil: 'tspl' });
    y.tut = true;
    const { json } = await basla([satir('a')]);
    await bekle('bekliyor');
    await h.ok('kasa', 'POST', `/etiket/is/${json.id}/iptal`);
    await bekle('iptal');
    y.tut = false;
    // Aynı donanım numaralı fiş yazıcısı da takılı
    expect(await tak(sonra!, FIS)).toMatchObject({ yarim: true });
    await tak(FIS);
    await Promise.resolve();
    await tak(sonra!, FIS);
    expect((await ekran()).yazici.yarim).toBe(false);
  });

  it('kendiliğinden bağlanan yazıcının kimliği okununca basılamayan model çıkarsa bırakılır', async () => {
    const z = cihaz({ ad: 'Zebra ZTC', uretici: 'Zebra Technologies', model: 'ZTC ZT411-600dpi ZPL', id1284: 'MFG:Zebra Technologies;MDL:ZTC ZT411-600dpi ZPL;CMD:ZPL;', kapi: 'USB006', kuyruklar: [{ ad: 'ZDesigner ZD421', surucu: 'ZDesigner ZD421' }] });
    expect((await tak(okunmadan(z))).bagli).toEqual({ ad: 'ZDesigner ZD421' });
    expect(await tak(z)).toMatchObject({ bagli: null, kopuk: null, cihazlar: [{ sinif: 'desteklenmiyor', neden: 'cozunurluk' }] });
    expect(await tak(z, XP420)).toMatchObject({ bagli: { ad: 'Xprinter XP-420B' } });
  });

  it('kişinin seçtiği iki kipli yazıcı taşınınca fişler fiş yazıcısında kalır', async () => {
    const kasa = { Name: 'Kasa', PortName: 'USB001', DriverName: 'Generic / Text Only' };
    const fis = async () => (await h.ok<{ effective: string | null }>('patron', 'GET', '/admin/yazici')).effective;
    await tak(IKI_KIPLI);
    await sec({ cihaz: IKI_KIPLI.yol });
    await yazicilar(kasa, { Name: 'XP-365B', PortName: 'USB003', DriverName: 'XP-365B' });
    expect(await fis()).toBe('Kasa');
    await tak({ ...IKI_KIPLI, yol: 'usb#yeni', kapi: 'USB004', kuyruklar: [{ ad: 'XP-365B (Kopya 1)', surucu: 'XP-365B' }] });
    await yazicilar(kasa, { Name: 'XP-365B', PortName: 'USB003', DriverName: 'XP-365B' }, { Name: 'XP-365B (Kopya 1)', PortName: 'USB004', DriverName: 'XP-365B' });
    expect(await fis()).toBe('Kasa');
  });

  /** Adı çözünürlük söylemeyen Zebra */
  const zebra = (model: string, o: Partial<UsbYazici> = {}): UsbYazici => cihaz({ ad: `Zebra ${model}`, vid: '0A5F', id1284: `MFG:Zebra Technologies;MDL:ZTC ${model};CMD:ZPL;`, uretici: 'Zebra Technologies', model: `ZTC ${model}`, kapi: 'USB006', ...o });
  const kayit = () => vt.db.select().from(vt.schema.syncState).where(eq(vt.schema.syncState.key, 'etiket.yazici')).get()!.value as unknown as { surum: number; secili: Record<string, unknown> | null };
  const sonMetin = () => Buffer.from(y.yazilan.at(-1)!).toString('latin1');

  it('kimlik yalnız bağlı ZPL etiket yazıcısına sorulur; yanıt saklanır, kapı değişince de kalır, aynı yanıt sürümü artırmaz', async () => {
    y.kimlik = 'ZD421-203dpi,V93.21.26Z,8,8192KB';
    await tak(FIS, IKI_KIPLI, YABANCI);
    await tak(XP420);
    expect(y.kimlikSorulan).toEqual([]);
    await sec({ cihaz: null });
    y.tak([]);
    vt.db.delete(vt.schema.syncState).where(eq(vt.schema.syncState.key, 'etiket.yazici')).run();
    const Z = zebra('ZD421');
    await tak(Z, FIS);
    await vi.waitFor(() => expect(kayit().secili).toMatchObject({ dpm: 8, dpmKaynak: 'yazici', model: 'ZD421-203dpi' }));
    const { surum } = kayit();
    expect(y.kimlikSorulan).toEqual([Z.yol]);
    // Başka USB kapısı: söylediği hemen geçerli, yeniden sorulur, aynı yanıt hiçbir şeyi değiştirmez
    y.tak([]);
    await tak({ ...Z, yol: 'usb#yeni', kapi: 'USB007' });
    expect(kayit().secili).toMatchObject({ yol: 'usb#yeni', dpm: 8, dpmKaynak: 'yazici', model: 'ZD421-203dpi' });
    await vi.waitFor(() => expect(y.kimlikSorulan).toEqual([Z.yol, 'usb#yeni']));
    expect(kayit().surum).toBe(surum);
    expect(y.yazilan).toEqual([]);
  });

  it('fişler için seçilen Zebra’ya hiçbir bayt gitmez', async () => {
    await yazicilar({ Name: 'ZDesigner ZD421', PortName: 'USB006', DriverName: 'ZDesigner ZD421' });
    await h.ok('patron', 'PUT', '/admin/yazici', { name: 'ZDesigner ZD421' });
    y.kimlik = 'ZD421-203dpi,V93.21.26Z,8,8192KB';
    expect(await tak(zebra('ZD421', { hata: '32: x', kuyruklar: [{ ad: 'ZDesigner ZD421', surucu: 'ZDesigner ZD421' }] }))).toMatchObject({ bagli: null, cihazlar: [{ engel: 'fis_secili', baskaProgram: false }] });
    await new Promise((r) => setTimeout(r, 40));
    expect([y.kimlikSorulan, y.sorular, y.yazilan]).toEqual([[], [], []]);
  });

  const ZD421 = { ad: 'ZDesigner ZD421', surucu: 'ZDesigner ZD421' };
  const ZD421_WIN = { Name: ZD421.ad, PortName: 'USB006', DriverName: ZD421.surucu };
  const POS_WIN = { Name: 'POS-80C', PortName: 'USB001', DriverName: 'POS-80C' };
  const fisSec = (name: string | null) => h.ok('patron', 'PUT', '/admin/yazici', { name });
  /** Yanıt vermeyen yazıcının bütün kimlik soruları geçsin, sayaçlar sıfırlansın */
  const sorularBitsin = async () => {
    await vi.waitFor(() => expect(y.kimlikSorulan).toHaveLength(3));
    // Kimliğinden sonra durumu bir kez sorulur
    await vi.waitFor(() => expect(y.sorular.at(-1)).toBe(5));
    await new Promise((r) => setTimeout(r, 30));
    y.kimlikSorulan = [];
    y.sorular = [];
  };
  const baytGitmedi = async () => {
    await new Promise((r) => setTimeout(r, 40));
    expect([y.kimlikSorulan, y.sorular, y.yazilan]).toEqual([[], [], []]);
  };

  it('kendiliğinden bağlanan Zebra fişler için seçilince başka kapıda da, kapısı bilinmezken de alınmaz', async () => {
    const Z = zebra('ZD421', { kuyruklar: [ZD421] });
    await yazicilar(ZD421_WIN);
    expect((await tak(Z)).bagli).not.toBeNull();
    await sorularBitsin();
    await fisSec(ZD421.ad);
    for (const c of [{ ...Z, yol: 'usb#yeni', kapi: 'USB007', kuyruklar: [{ ...ZD421, ad: `${ZD421.ad} (Kopya 1)` }] }, { ...Z, yol: 'usb#yeni', kapi: null, kuyruklar: [] }]) {
      y.tak([]);
      expect(await tak(c), String(c.kapi)).toMatchObject({ bagli: null, kopuk: null, cihazlar: [{ engel: 'fis_secili' }] });
      await baytGitmedi();
    }
  });

  it('fişler için seçilen Zebra ilk kez başka kapıda görünürse kendiliğinden bağlanmaz, sorulur', async () => {
    const Z = zebra('ZD421', { yol: 'usb#yeni', kapi: 'USB007' });
    await yazicilar(ZD421_WIN);
    await fisSec(ZD421.ad);
    for (const kuyruklar of [[], [{ ...ZD421, ad: `${ZD421.ad} (Kopya 1)` }]]) expect(await tak({ ...Z, kuyruklar })).toMatchObject({ bagli: null, cihazlar: [{ sinif: 'kesin', engel: 'kapi' }] });
    await baytGitmedi();
    // Kişi "etiket yazıcısı" derse bağlanır
    expect((await sec({ cihaz: Z.yol })).json.yazici.bagli).not.toBeNull();
    await vi.waitFor(() => expect(y.kimlikSorulan).toContain(Z.yol));
  });

  it('fişler için seçilen Zebra takılı değilken bağlı etiket yazıcısı bağlı kalır', async () => {
    await yazicilar(ZD421_WIN);
    await tak(XP420);
    await fisSec(ZD421.ad);
    expect(await tak(XP420)).toMatchObject({ bagli: { ad: 'Xprinter XP-420B' } });
  });

  it('kendiliğinden bağlanan yazıcı kapısı okunana dek bağlı sayılmaz ve sorulmaz', async () => {
    await yazicilar(POS_WIN);
    await fisSec('POS-80C');
    expect((await tak(zebra('ZD421'))).bagli).not.toBeNull();
    await sorularBitsin();
    y.tak([]);
    expect(await tak(zebra('ZD421', { kapi: null }))).toMatchObject({ bagli: null, kopuk: null, cihazlar: [{ engel: 'kapi' }] });
    await baytGitmedi();
    expect((await tak(zebra('ZD421'))).bagli).not.toBeNull();
    await vi.waitFor(() => expect(y.kimlikSorulan.length).toBeGreaterThan(0));
  });

  it('fişler Zebra’dan alınınca yazıcı USB’den çıkmadan bağlanır ve kimliği sorulur', async () => {
    y.kimlik = 'ZD421-203dpi,V93.21.26Z,8,8192KB';
    await yazicilar(ZD421_WIN, POS_WIN);
    await fisSec(ZD421.ad);
    expect((await tak(zebra('ZD421', { kuyruklar: [ZD421] }))).bagli).toBeNull();
    await fisSec('POS-80C');
    expect((await ekran()).yazici.bagli).not.toBeNull();
    await vi.waitFor(() => expect(kayit().secili).toMatchObject({ dpm: 8, model: 'ZD421-203dpi' }));
  });

  it('seçili fiş yazıcısının kapısı yeni bildirimle belli olunca etiket yazıcısı bağlanır', async () => {
    const pos = { ...POS_WIN, PortName: 'USB006' };
    await yazicilar(pos);
    await fisSec('POS-80C');
    expect((await tak(zebra('ZD421')))).toMatchObject({ bagli: null, cihazlar: [{ engel: 'fis_secili' }] });
    await yazicilar(POS_WIN);
    expect((await ekran()).yazici.bagli).not.toBeNull();
  });

  it('genel sürücüyle kurulan etiket yazıcısı USB kimliğinden tanınır, fişler ona gitmez; köprü kapalıyken de', async () => {
    const GENEL = { ad: 'Generic / Text Only', surucu: 'Generic / Text Only' };
    const fis = async () => (await h.ok<{ effective: string | null }>('patron', 'GET', '/admin/yazici')).effective;
    for (const model of ['ZT411-600dpi ZPL', 'LP2844']) {
      vt.db.delete(vt.schema.syncState).where(eq(vt.schema.syncState.key, 'etiket.yazici')).run();
      yaziciModulu.etiketKoprusunuKur((y = new SahteKopru()));
      y.liste = [];
      yaziciModulu.etiketKoprusuAyarla();
      await yazicilar({ Name: GENEL.ad, PortName: 'USB006', DriverName: GENEL.surucu });
      expect(await fis(), model).toBe(GENEL.ad);
      expect(await tak(zebra(model, { kuyruklar: [GENEL] })), model).toMatchObject({ bagli: null, cihazlar: [{ sinif: 'desteklenmiyor' }] });
      expect(await fis(), model).toBeNull();
      y.tak([]);
      yaziciModulu.etiketKoprusunuKur(null);
      expect(await fis(), model).toBeNull();
    }
    // Aynı ad artık fiş yazıcısının kapısında
    yaziciModulu.etiketKoprusunuKur((y = new SahteKopru()));
    y.liste = [{ ...FIS, kuyruklar: [GENEL] }];
    yaziciModulu.etiketKoprusuAyarla();
    expect(await fis()).toBe(GENEL.ad);
  });

  describe('genel sürücüyle kurulan Zebra fişler için seçiliyken etiket yazıcısı seçimi değişirse yazıcı yine korunur', () => {
    const GENEL = { ad: 'Generic / Text Only', surucu: 'Generic / Text Only' };
    const GENEL_WIN = { Name: GENEL.ad, PortName: 'USB006', DriverName: GENEL.surucu };
    const Z = zebra('ZD421', { kuyruklar: [GENEL] });
    const TASINAN = { ...Z, yol: 'usb#yeni', kapi: 'USB007', kuyruklar: [{ ...GENEL, ad: `${GENEL.ad} (Kopya 1)` }] };
    const fisZebrasi = async () => {
      await yazicilar(GENEL_WIN);
      expect((await tak(Z)).bagli).not.toBeNull();
      await sorularBitsin();
      await fisSec(GENEL.ad);
    };

    it('yazıcı takılı değilken kaldırılır, sonra başka kapıya takılır', async () => {
      await fisZebrasi();
      expect((await tak()).kopuk).not.toBeNull();
      expect((await sec({ cihaz: null })).json.yazici.kopuk).toBeNull();
      expect(await tak(TASINAN)).toMatchObject({ bagli: null, cihazlar: [{ engel: 'kapi' }] });
      await baytGitmedi();
    });

    it('yazıcı başka kapıdayken öbür etiket yazıcısı seçilip kaldırılır', async () => {
      await fisZebrasi();
      await tak(TASINAN, XP420);
      expect((await sec({ cihaz: XP420.yol })).json.yazici.bagli).toEqual({ ad: 'Xprinter XP-420B' });
      expect((await sec({ cihaz: null })).json.yazici).toMatchObject({ bagli: null, cihazlar: [{ engel: 'kapi' }, {}] });
      expect(await tak(TASINAN)).toMatchObject({ bagli: null, cihazlar: [{ engel: 'kapi' }] });
      await baytGitmedi();
    });

    it('adı yalnız seçili yazıcının kaydındaysa da: kaldırılınca ve başka yazıcı seçilince', async () => {
      for (const secilen of [null, XP420.yol]) {
        await fisSec(null);
        vt.db.delete(vt.schema.syncState).where(eq(vt.schema.syncState.key, 'etiket.yazici')).run();
        y.tak([]);
        await fisZebrasi();
        await tak();
        const { etiketAyariYaz } = await import('../server/lib/etiket-ayar');
        etiketAyariYaz({ taninanlar: [] });
        await tak(XP420);
        await sec({ cihaz: secilen });
        expect((await tak(TASINAN, XP420)).cihazlar[0], String(secilen)).toMatchObject({ engel: 'kapi', bagli: false });
        await baytGitmedi();
      }
    });
  });

  describe('kimliği okunduktan sonra başka programın tuttuğu Zebra', () => {
    const Z = zebra('ZT410-203dpi ZPL', { kuyruklar: [{ ad: 'ZDesigner ZT410', surucu: 'ZDesigner ZT410' }] });
    const tutuluyor = async () => (await ekran()).yazici.cihazlar[0]!.baskaProgram;
    const ALTI_YUZ = 'ZT410-600dpi,V92.21.26Z,24,65536KB';

    it('ulaşmayan soru deneme sayılmaz; kart söyler, bırakılınca sorulur', async () => {
      y.baskasinda = true;
      await tak(Z);
      await vi.waitFor(async () => expect(await tutuluyor()).toBe(true));
      await vi.waitFor(() => expect(y.ulasmayan.length).toBeGreaterThan(4));
      // İlk soru ulaşmayınca yazıcıya yalnız bakılır
      expect(y.ulasmayan.filter((n) => n > 0)).toHaveLength(1);
      y.kimlik = ALTI_YUZ;
      y.baskasinda = false;
      await vi.waitFor(async () => expect((await ekran()).yazici).toMatchObject({ bagli: null, cihazlar: [{ sinif: 'desteklenmiyor', neden: 'cozunurluk', baskaProgram: false }] }));
      expect(y.kimlikSorulan).toEqual([Z.yol]);
    });

    it('Windows yazıcısı kaldırılınca aralık beklenmeden sorulur', async () => {
      isModulu.SURELER.tutulan = 60_000;
      try {
        y.baskasinda = true;
        await tak(Z);
        await vi.waitFor(async () => expect(await tutuluyor()).toBe(true));
        y.kimlik = ALTI_YUZ;
        y.baskasinda = false;
        await tak({ ...Z, kuyruklar: [] });
        await vi.waitFor(async () => expect((await ekran()).yazici.cihazlar[0]).toMatchObject({ neden: 'cozunurluk', baskaProgram: false }));
      } finally {
        isModulu.SURELER.tutulan = 10;
      }
    });

    it('sorular yanıtsız bittikten sonra tutulursa: yarıda kalan işin nedeni kartta, bırakılınca kimlik yeniden sorulur', async () => {
      await tak(Z);
      await sorularBitsin();
      y.baskasinda = true;
      await basla([satir('a')]);
      await bekle('yarida');
      expect(await tutuluyor()).toBe(true);
      y.kimlik = 'ZT410-203dpi,V92.21.26Z,8,65536KB';
      y.baskasinda = false;
      await vi.waitFor(() => expect(kayit().secili).toMatchObject({ dpm: 8 }));
      expect(await tutuluyor()).toBe(false);
    });

    it('fişler için seçilince ona bakılmaz', async () => {
      await yazicilar({ Name: 'ZDesigner ZT410', PortName: 'USB006', DriverName: 'ZDesigner ZT410' });
      y.baskasinda = true;
      await tak(Z);
      await vi.waitFor(async () => expect(await tutuluyor()).toBe(true));
      await fisSec('ZDesigner ZT410');
      expect(await tutuluyor()).toBe(false);
      await new Promise((r) => setTimeout(r, 30));
      y.ulasmayan = [];
      await new Promise((r) => setTimeout(r, 40));
      expect(y.ulasmayan).toEqual([]);
    });

    it('kendi yazımı sürerken açılamayan yazıcı başka programda sayılmaz', async () => {
      await tak(Z);
      await sorularBitsin();
      y.tut = true;
      await basla([satir('a')]);
      await bekle('bekliyor');
      y.baskasinda = true;
      await vi.waitFor(() => expect(y.ulasmayan.length).toBeGreaterThan(1));
      expect(await tutuluyor()).toBe(false);
      y.baskasinda = false;
      y.tut = false;
      y.suren!.tamam();
      await bekle('bitti');
    });
  });

  it('başka program bırakınca kimlik baştan sorulur; tutarken sorulmaz ve deneme sayılmaz', async () => {
    const Z = zebra('ZT410', { kuyruklar: [{ ad: 'ZDesigner ZT410', surucu: 'ZDesigner ZT410' }] });
    expect((await tak({ ...okunmadan(Z), hata: '32: x' })).bagli).not.toBeNull();
    await baytGitmedi();
    y.kimlik = 'ZT410-600dpi,V92.21.26Z,24,65536KB';
    await tak({ ...Z, kuyruklar: [] });
    await vi.waitFor(async () => expect((await ekran()).yazici).toMatchObject({ bagli: null, cihazlar: [{ sinif: 'desteklenmiyor', neden: 'cozunurluk' }] }));
    expect(y.kimlikSorulan).toEqual([Z.yol]);
  });

  it('kimliği okunmadan yanıtsız kalan yazıcıya, kimliği okununca yeniden sorulur', async () => {
    const Z = zebra('ZT410', { kuyruklar: [{ ad: 'ZDesigner ZT410', surucu: 'ZDesigner ZT410' }] });
    await tak(okunmadan(Z));
    await sorularBitsin();
    y.kimlik = 'ZT410-203dpi,V92.21.26Z,8,65536KB';
    await tak(Z);
    await vi.waitFor(() => expect(kayit().secili).toMatchObject({ dpm: 8 }));
  });

  describe('kimlik sorusu sürerken gelen istek yanıtı bekler', () => {
    const DAR = 'ZD611-203dpi,V93.21.26Z,8,8192KB';
    const ALTI_YUZ = 'ZT411-600dpi,V93.21.26Z,24,8192KB';
    let birak: () => void;
    const takVeTut = async (rulo: string, kimlikYaniti: string) => {
      await sec({ rulo });
      y.kimlik = kimlikYaniti;
      y.kimlikTut = new Promise((r) => (birak = r));
      await tak(zebra('Label'));
      expect(y.kimlikSorulan).toHaveLength(1);
    };
    const istek = async <T>(fn: () => Promise<T>) => {
      const r = fn();
      await new Promise((t) => setTimeout(t, 40));
      expect(y.yazilan).toEqual([]);
      birak();
      return r;
    };

    it('iş: basılamayan çözünürlükte 409, hiçbir şey gitmez', async () => {
      await takVeTut('50x30', ALTI_YUZ);
      expect(await istek(() => basla([satir('a', 5), satir('b')]))).toMatchObject({ status: 409, json: { code: 'etiket_yazici_yok' } });
      expect(y.yazilan).toEqual([]);
    });

    it('iş: kafa darsa eski önizlemeyle başlamaz, ölçü aynı kalıyorsa başlar', async () => {
      await takVeTut('60x40', DAR);
      expect(await istek(() => basla([satir('a')]))).toMatchObject({ status: 409, json: { code: 'rulo_degisti' } });
      expect(y.yazilan).toEqual([]);
      y.tak([]);
      vt.db.delete(vt.schema.syncState).where(eq(vt.schema.syncState.key, 'etiket.yazici')).run();
      y.kimlikSorulan = [];
      await takVeTut('50x30', DAR);
      expect(await istek(() => basla([satir('a')]))).toMatchObject({ status: 200 });
      await bekle('bitti');
      expect((await ekran()).ayar.enCok).toBe(56);
    });

    it('deneme etiketi: basılamayan yazıcıya gitmez, dar kafada dar çizilir', async () => {
      await takVeTut('60x40', ALTI_YUZ);
      expect(await istek(() => h.call('patron', 'POST', '/etiket/yazici/deneme'))).toMatchObject({ status: 409, json: { code: 'etiket_yazici_yok' } });
      expect(y.yazilan).toEqual([]);
      expect((await ekran()).yazici.deneme).toBeNull();
      y.tak([]);
      vt.db.delete(vt.schema.syncState).where(eq(vt.schema.syncState.key, 'etiket.yazici')).run();
      y.kimlikSorulan = [];
      await takVeTut('60x40', DAR);
      expect(await istek(() => h.call('patron', 'POST', '/etiket/yazici/deneme'))).toMatchObject({ status: 200 });
      expect(sonMetin()).toContain('^PW448^LL320');
    });

    it('300 dpi diyen yazıcı: 203 dpi önizlemeyle iş başlamaz, deneme etiketi 300 dpi ve dar çizilir, çözünürlük sorulmaz', async () => {
      await takVeTut('60x40', 'ZD611-300dpi,V93.21.26Z,12,8192KB');
      expect(await istek(() => basla([satir('a')]))).toMatchObject({ status: 409, json: { code: 'rulo_degisti' } });
      expect((await ekran()).ayar).toMatchObject({ enCok: 54, nokta: NOKTA_300 });
      expect(await h.ok('patron', 'POST', '/etiket/yazici/deneme')).toEqual({ dil: 'zpl', dpi: null, sor: false, bekliyor: false, neden: null });
      expect(sonMetin()).toMatch(/^\^XA\^MUD,300,300.*\^PW632\^LL472/);
    });
  });

  it('durum sorulurken yazıcının modeli okunup basılamayan çıkarsa iş ve deneme ona gitmez', async () => {
    const z = zebra('ZT411-600dpi ZPL', { kuyruklar: [{ ad: 'ZDesigner ZT411-203dpi ZPL', surucu: 'ZDesigner ZT411-203dpi ZPL' }] });
    /** Durum sorusu gelince yazıcının kimliği okunur */
    const okunsun = () => {
      const asil = y.durum.bind(y);
      y.durum = async (yol, soru) => {
        if (soru && !Buffer.from(soru).toString('latin1').startsWith('~HI')) y.tak([z]);
        return asil(yol, soru);
      };
    };
    await tak(okunmadan(z));
    await sorularBitsin();
    okunsun();
    expect(await basla([satir('a')])).toMatchObject({ status: 200 });
    expect(await bekle('yarida')).toMatchObject({ gonderilen: 0, sonEtiket: null });
    yaziciModulu.etiketKoprusunuKur((y = new SahteKopru()));
    vt.db.delete(vt.schema.syncState).where(eq(vt.schema.syncState.key, 'etiket.yazici')).run();
    y.liste = [okunmadan(z)];
    yaziciModulu.etiketKoprusuAyarla();
    await sorularBitsin();
    okunsun();
    expect(await h.call('patron', 'POST', '/etiket/yazici/deneme')).toMatchObject({ status: 409, json: { code: 'etiket_yazici_yok' } });
    expect(y.yazilan).toEqual([]);
    expect((await ekran()).yazici.deneme).toBeNull();
  });

  it('iş başladıktan sonra etiketin ölçüsü değişirse iş durur; sürdüren kişi yeni önizlemeyle basar', async () => {
    const Z = zebra('ZD611-203dpi ZPL', { kuyruklar: [{ ad: 'ZDesigner 203 dpi', surucu: 'ZDesigner 203 dpi' }] });
    await tak(okunmadan(Z));
    await sorularBitsin();
    await sec({ rulo: '60x40' });
    const asil = y.durum.bind(y);
    y.durum = async (yol, soru) => {
      y.tak([Z]);
      return asil(yol, soru);
    };
    const { json } = await basla([satir('a')]);
    await bekle('yarida');
    expect(y.yazilan).toEqual([]);
    await h.ok('kasa', 'POST', `/etiket/is/${json.id}/devam`, { sonEtiketCikti: true });
    await bekle('bitti');
    expect(sonMetin()).toContain('^PW448^LL320');
  });

  it('dar kafa öğrenilince ölçüsü değişmeyen etikette sürüm artmaz', async () => {
    for (const rulo of ['50x30', '40x30'] as const) {
      y.tak([]);
      vt.db.delete(vt.schema.syncState).where(eq(vt.schema.syncState.key, 'etiket.yazici')).run();
      y.kimlik = 'ZD611-203dpi,V93.21.26Z,8,8192KB';
      await sec({ rulo });
      const { surum } = (await ekran()).ayar;
      await tak(zebra('Label'));
      await vi.waitFor(() => expect(kayit().secili).toMatchObject({ enCok: 56 }));
      expect(kayit().surum, rulo).toBe(surum);
    }
  });

  it('yanıt gelmezse üç kez sorulur, sonra susulur; çözünürlük adından bilinir. Baskı sürerken sorulmaz', async () => {
    isModulu.SURELER.kimlik = 80;
    y.tut = true;
    await tak(zebra('ZD421-203dpi ZPL'));
    expect(y.kimlikSorulan).toHaveLength(1);
    await basla([satir('a')]);
    await bekle('bekliyor');
    await new Promise((r) => setTimeout(r, 250));
    expect(y.kimlikSorulan).toHaveLength(1);
    y.tut = false;
    y.suren!.tamam();
    await bekle('bitti');
    isModulu.SURELER.kimlik = 10;
    await vi.waitFor(() => expect(y.kimlikSorulan).toHaveLength(3));
    await new Promise((r) => setTimeout(r, 60));
    expect(y.kimlikSorulan).toHaveLength(3);
    expect(kayit().secili).not.toHaveProperty('dpm');
    // Aynı yazıcının Windows adı değişti: yeniden sorulmaz. Kişi yeniden seçince sorulur
    await tak(zebra('ZD421-203dpi ZPL', { kuyruklar: [{ ad: 'Etiketlik', surucu: 'ZDesigner ZD421' }] }));
    expect(y.kimlikSorulan).toHaveLength(3);
    await sec({ cihaz: zebra('ZD421-203dpi ZPL').yol });
    await vi.waitFor(() => expect(y.kimlikSorulan).toHaveLength(6));
  });

  it('6 ve 24 nokta diyen yazıcıya basılmaz, nedeni yazar; sürüm artar', async () => {
    for (const dpm of [6, 24]) {
      y.tak([]);
      vt.db.delete(vt.schema.syncState).where(eq(vt.schema.syncState.key, 'etiket.yazici')).run();
      y.kimlik = `ZD421,V93.21.26Z,${dpm},8192KB`;
      await tak(zebra('ZD421'));
      await vi.waitFor(async () => expect((await ekran()).yazici).toMatchObject({ bagli: null, kopuk: null, cihazlar: [{ sinif: 'desteklenmiyor', neden: 'cozunurluk' }] }));
      // Kaydı yeni başlayan kasada sürüm 1'dir
      expect(kayit().surum, String(dpm)).toBe(2);
      expect(await basla([satir('a')])).toMatchObject({ status: 409, json: { code: 'etiket_yazici_yok' } });
      expect(await sec({ cihaz: zebra('ZD421').yol })).toMatchObject({ status: 409, json: { code: 'etiket_yazici_secilemez' } });
    }
    expect(y.yazilan).toEqual([]);
    // Basılamayan yazıcı takılıyken basabilen kesin yazıcı bağlanır
    expect(await tak(zebra('ZD421'), XP420)).toMatchObject({ bagli: { ad: 'Xprinter XP-420B' } });
  });

  it('modeli yazıcının yanıtından öğrenilen dar kafa: önizleme ve baskı daralır, eski önizlemeyle iş başlamaz', async () => {
    await tak(zebra('Label'));
    await vi.waitFor(() => expect(y.kimlikSorulan).toHaveLength(3));
    await sec({ rulo: '60x40' });
    const { surum, enCok } = (await ekran()).ayar;
    expect(enCok).toBeNull();
    y.kimlik = 'ZD611-203dpi,V93.21.26Z,8,8192KB';
    y.tak([]);
    y.tak([zebra('Label')]);
    await vi.waitFor(async () => expect((await ekran()).ayar).toMatchObject({ enCok: 56, surum: surum + 1 }));
    expect(await h.call('kasa', 'POST', '/etiket/is', { id: no(++sira), ruloSurumu: surum, satirlar: [satir('b')] })).toMatchObject({ status: 409, json: { code: 'rulo_degisti' } });
    await basla([satir('b')]);
    await bekle('bitti');
    const [b] = (await h.ok<EtiketOnizlemeDTO>('kasa', 'POST', '/etiket/onizleme', { productIds: ['b'] })).etiketler;
    const raster = etiketCiz({ ...b!.etiket!, eskiFiyat: null }, { rulo: RULO_HAZIR['60x40'], enCok: 56, nokta: NOKTA_203 });
    expect(raster.width).toBe(448);
    expect(sonMetin()).toBe(Buffer.from(etiketBaytlari('zpl', raster, { rulo: RULO_HAZIR['60x40'], nokta: NOKTA_203, kopya: 1, koyuluk: 'normal' })).toString('latin1'));
    // Hizalama ve deneme etiketi de aynı genişlikte
    await h.ok('patron', 'POST', '/etiket/yazici/hizala');
    expect(sonMetin().match(/\^PW\d+\^LL\d+/g)).toEqual(['^PW448^LL320', '^PW448^LL320']);
    // Çıkarılınca ölçü değişmez; kimliği okunamadan dönünce de
    y.tak([]);
    expect((await ekran()).ayar).toMatchObject({ enCok: 56, surum: surum + 1 });
    await tak(okunmadan(zebra('Label')));
    expect((await ekran()).ayar).toMatchObject({ enCok: 56, surum: surum + 1 });
  });

  describe('çözünürlük: yazıcının söylediği, sonra kişinin yanıtı, sonra adı', () => {
    const post = (yol: string, g?: object) => h.ok<DenemeSonucuDTO>('patron', 'POST', `/etiket/yazici/${yol}`, g);
    const sonuc = (sonuc_: string, dpi: number | null = null, dil = 'zpl') => post('deneme-sonucu', { dil, dpi, sonuc: sonuc_ });
    const bitti = { dil: 'zpl', dpi: null, sor: false, bekliyor: false, neden: null };
    const soruldu = (dpi: number) => ({ ...bitti, dpi, sor: true });
    const denetim = () => vt.db.select().from(vt.schema.auditLog).where(eq(vt.schema.auditLog.action, 'etiket.yazici')).all().map((x) => x.message);
    const SESSIZ = zebra('ZD421');
    const sessiz = async (c = SESSIZ) => {
      const r = await tak(c);
      await sorularBitsin();
      return r;
    };

    it('bilinmeyen yazıcıya iş gitmez, deneme etiketi gider; kişi yanıtlayınca iş basılır ve yanıt saklanır', async () => {
      expect(await sessiz()).toMatchObject({ bagli: {}, dil: 'zpl', dpi: null });
      expect(await basla([satir('a')])).toMatchObject({ status: 409, json: { code: 'etiket_cozunurluk_bilinmiyor' } });
      expect(y.yazilan).toEqual([]);
      expect(await post('deneme')).toEqual(soruldu(203));
      expect(sonMetin()).toMatch(/^\^XA\^MUD,200,200.*\^PW400\^LL240/);
      // Yanıtlanana dek yine gitmez
      expect(await basla([satir('a')])).toMatchObject({ status: 409, json: { code: 'etiket_cozunurluk_bilinmiyor' } });
      const { surum } = (await ekran()).ayar;
      const once = denetim().length;
      expect(await sonuc('duzgun', 203)).toEqual(bitti);
      expect(kayit().secili).toMatchObject({ dpm: 8, dpmKaynak: 'kisi', dil: null });
      expect((await ekran()).yazici).toMatchObject({ dil: 'zpl', dpi: 203 });
      // Önizleme zaten 203 dpi çizilmişti
      expect((await ekran()).ayar.surum).toBe(surum);
      expect(denetim().slice(once)).toEqual(['Etiket yazıcısının çözünürlüğü 203 dpi']);
      expect((await basla([satir('a')])).status).toBe(200);
      await bekle('bitti');
      // Aynı yanıt yeni kayıt yazmaz
      expect(await sonuc('duzgun', 203)).toEqual(bitti);
      expect(denetim()).toHaveLength(once + 1);
    });

    it('çerçeve küçük kaldı: 300 dpi basılıp yeniden sorulur; düzgün denince önizleme ve iş 300 dpi, eski önizleme geçmez', async () => {
      await sessiz();
      const { surum } = (await ekran()).ayar;
      await post('deneme');
      const kayitOnce = kayit();
      expect(await sonuc('kucuk', 203)).toEqual(soruldu(300));
      // Sorulan yanıt saklanmaz
      expect(kayit()).toEqual(kayitOnce);
      expect(sonMetin()).toMatch(/^\^XA\^MUD,300,300.*\^PW584\^LL354/);
      expect(await sonuc('duzgun', 300)).toEqual(bitti);
      expect(kayit().secili).toMatchObject({ dpm: 12, dpmKaynak: 'kisi' });
      expect((await ekran()).ayar).toMatchObject({ nokta: NOKTA_300, surum: surum + 1 });
      expect((await ekran()).yazici.dpi).toBe(300);
      expect(await h.call('kasa', 'POST', '/etiket/is', { id: no(++sira), ruloSurumu: surum, satirlar: [satir('a')] })).toMatchObject({ status: 409, json: { code: 'rulo_degisti' } });
      await basla([satir('a')]);
      await bekle('bitti');
      const { ayar } = await ekran();
      const [a] = (await h.ok<EtiketOnizlemeDTO>('kasa', 'POST', '/etiket/onizleme', { productIds: ['a'] })).etiketler;
      const olcu = baskiOlcusu(ayar);
      const raster = rasterAyarla(etiketCiz({ ...a!.etiket!, eskiFiyat: null }, olcu), ayar, olcu);
      expect(raster.width).toBe(584);
      expect(sonMetin()).toBe(Buffer.from(etiketBaytlari('zpl', raster, { ...olcu, kopya: 1, koyuluk: 'normal' })).toString('latin1'));
    });

    it('çerçeve taştı: 203 dpi basılıp yeniden sorulur', async () => {
      await sessiz();
      await post('deneme');
      expect(await sonuc('kucuk', 203)).toEqual(soruldu(300));
      expect(await sonuc('tasti', 300)).toEqual(soruldu(203));
      expect(sonMetin()).toContain('^MUD,200,200');
      expect(kayit().secili).not.toHaveProperty('dpm');
    });

    it('düzgün değil: dili bilinen yazıcıda bir şey basılmaz ve saklanmaz', async () => {
      await sessiz();
      await post('deneme');
      const [n, once] = [y.yazilan.length, kayit()];
      expect(await sonuc('bozuk', 203)).toEqual(bitti);
      expect(y.yazilan).toHaveLength(n);
      expect(kayit()).toEqual(once);
      expect(await basla([satir('a')])).toMatchObject({ status: 409, json: { code: 'etiket_cozunurluk_bilinmiyor' } });
    });

    it('hizalamadan sonra da sorulur; öğrenilen çözünürlükte basar', async () => {
      await sessiz();
      expect(await post('hizala')).toEqual(soruldu(203));
      await sonuc('kucuk', 203);
      await sonuc('duzgun', 300);
      expect(await post('hizala')).toEqual(soruldu(300));
      const olcu = baskiOlcusu((await ekran()).ayar);
      const raster = denemeEtiketi(olcu, 'Test label');
      expect(sonMetin()).toBe(Buffer.concat([zplHizala(raster, olcu), etiketBaytlari('zpl', raster, { ...olcu, kopya: 1, koyuluk: 'normal' })]).toString('latin1'));
    });

    it('adı 300 dpi diyen yazıcı sorulmadan basar; kişinin yanıtı addan, yazıcınınki kişiden önce gelir', async () => {
      const ADLI = zebra('ZD421-300dpi ZPL');
      expect(await sessiz(ADLI)).toMatchObject({ dpi: 300 });
      await basla([satir('a')]);
      await bekle('bitti');
      expect(sonMetin()).toContain('^PW584^LL354');
      // Yazıcı kendi söylemedi: deneme etiketinden sonra yine sorulur
      expect(await post('deneme')).toEqual(soruldu(300));
      expect(await sonuc('tasti', 300)).toEqual(soruldu(203));
      await sonuc('duzgun', 203);
      expect((await ekran()).yazici.dpi).toBe(203);
      y.kimlik = 'ZD421-300dpi,V93.21.26Z,12,8192KB';
      await tak();
      await tak(ADLI);
      await vi.waitFor(() => expect(kayit().secili).toMatchObject({ dpm: 12, dpmKaynak: 'yazici' }));
      expect((await ekran()).yazici.dpi).toBe(300);
      // Yazıcının söylediği sorulmaz
      expect(await post('deneme')).toEqual(bitti);
    });

    it('soru açıkken yazıcı çözünürlüğünü söylerse kişinin yanıtı onu değiştirmez', async () => {
      await sessiz();
      expect(await post('deneme')).toEqual(soruldu(203));
      y.kimlik = 'ZD421-300dpi,V93.21.26Z,12,8192KB';
      await sec({ cihaz: SESSIZ.yol });
      await vi.waitFor(() => expect(kayit().secili).toMatchObject({ dpm: 12, dpmKaynak: 'yazici' }));
      const n = y.yazilan.length;
      for (const s of ['duzgun', 'kucuk', 'tasti']) expect(await sonuc(s, 203), s).toEqual(bitti);
      expect(y.yazilan).toHaveLength(n);
      expect(kayit().secili).toMatchObject({ dpm: 12, dpmKaynak: 'yazici' });
    });

    it('önceki sürümün kaydında çözünürlük yazmaz: yazıcı görülünce adından tamamlanır, iş beklemeden basılır', async () => {
      const ADLI = zebra('ZD421-203dpi ZPL');
      await sessiz(ADLI);
      const { dpi: _, ...eski } = kayit().secili!;
      vt.db.update(vt.schema.syncState).set({ value: { ...kayit(), secili: eski } as never }).where(eq(vt.schema.syncState.key, 'etiket.yazici')).run();
      const { surum } = kayit();
      expect(await tak(ADLI)).toMatchObject({ bagli: {}, dpi: 203 });
      expect(kayit().surum).toBe(surum);
      expect((await basla([satir('a')])).status).toBe(200);
      await bekle('bitti');
    });

    it('yanıt başka USB kapısında ve kimliği okunmadan dönünce kalır, başka modelde yeniden sorulur', async () => {
      const Z = zebra('ZD421', { kuyruklar: [ZD421] });
      await sessiz(Z);
      await post('deneme');
      await sonuc('kucuk', 203);
      await sonuc('duzgun', 300);
      await tak();
      expect(await tak({ ...Z, yol: 'usb#yeni', kapi: 'USB009' })).toMatchObject({ dpi: 300 });
      await tak();
      expect(await tak(okunmadan(Z))).toMatchObject({ bagli: {}, dpi: 300 });
      await tak();
      expect((await sec({ cihaz: null })).status).toBe(200);
      expect(await tak(zebra('ZT230'))).toMatchObject({ bagli: {}, dpi: null });
    });

    it('TSPL yazıcısı hep 203 dpi: sorulmaz, işi bekletilmez, yanıtı 300 yapmaz', async () => {
      expect(await tak(XP420)).toMatchObject({ dil: 'tspl', dpi: 203 });
      for (const yol of ['deneme', 'hizala']) expect(await post(yol)).toMatchObject({ dil: 'tspl', dpi: null, sor: false });
      const n = y.yazilan.length;
      for (const s of ['duzgun', 'kucuk', 'tasti']) expect(await sonuc(s, null, 'tspl'), s).toMatchObject({ dil: 'tspl', sor: false });
      expect(y.yazilan).toHaveLength(n);
      expect((await ekran()).ayar.nokta).toBe(NOKTA_203);
      expect((await basla([satir('a')])).status).toBe(200);
      await bekle('bitti');
      expect(sonMetin()).toMatch(/^SIZE 50 mm,30 mm/);
    });

    it('dili bilinmeyen yazıcıda dil ile çözünürlük birlikte öğrenilir; dil TSPL çıkarsa çözünürlük silinir', async () => {
      await tak(YABANCI);
      await sec({ cihaz: YABANCI.yol });
      expect(await post('deneme')).toMatchObject({ dil: 'tspl', dpi: null, sor: true });
      expect(await sonuc('bozuk', null, 'tspl')).toEqual(soruldu(203));
      expect(await sonuc('kucuk', 203)).toEqual(soruldu(300));
      expect(sonMetin()).toMatch(/^\^XA\^MUD,300,300/);
      expect(await sonuc('duzgun', 300)).toEqual(bitti);
      expect(kayit().secili).toMatchObject({ dil: 'zpl', dpm: 12, dpmKaynak: 'kisi' });
      // Adından Zebra sanılıp çözünürlüğü sorulmuş, dili bilinmeyen yazıcı
      await sorularBitsin();
      vt.db.update(vt.schema.syncState).set({ value: { ...kayit(), secili: { ...kayit().secili, dil: null } } as never }).where(eq(vt.schema.syncState.key, 'etiket.yazici')).run();
      expect(await post('deneme')).toMatchObject({ dil: 'tspl', dpi: null, sor: true });
      await sonuc('duzgun', null, 'tspl');
      expect(kayit().secili).toMatchObject({ dil: 'tspl' });
      expect(kayit().secili).not.toHaveProperty('dpm');
      expect((await ekran()).ayar.nokta).toBe(NOKTA_203);
    });

    it.each([['Zebra değil', '1234'], ['Zebra', '0A5F']])('öğrenilen dil ve çözünürlük "düzgün değil" ile silinmez, hizalamada da deneme etiketinde de (%s)', async (_, vid) => {
      const c = { ...YABANCI, vid };
      await tak(c);
      await sec({ cihaz: c.yol });
      await post('deneme');
      if (vid !== '0A5F') await sonuc('bozuk', null, 'tspl');
      await sonuc('kucuk', 203);
      await sonuc('duzgun', 300);
      await sorularBitsin();
      const once = kayit();
      expect(once.secili).toMatchObject({ dil: 'zpl', dpm: 12, dpmKaynak: 'kisi' });
      for (const yol of ['hizala', 'deneme']) {
        expect(await post(yol), yol).toEqual(soruldu(300));
        const n = y.yazilan.length;
        expect(await sonuc('bozuk', 300), yol).toEqual(bitti);
        expect(y.yazilan, yol).toHaveLength(n);
        expect(kayit(), yol).toEqual(once);
      }
      expect((await basla([satir('a')])).status).toBe(200);
      await bekle('bitti');
      // Yanlış öğretildiyse: bırakılıp yeniden seçilen yazıcının dili baştan sorulur
      await sec({ cihaz: null });
      expect((await sec({ cihaz: c.yol })).json.yazici).toMatchObject({ bagli: {}, dil: null, dpi: null });
    });

    it('yanıt ancak etiketin çıktığı yazıcıya ve o etikete yazılır', async () => {
      const [A, B] = [zebra('ZD421'), zebra('ZT230', { kapi: 'USB007' })];
      const eski = async (s: string, dpi: number, dil = 'zpl') => {
        const [once, n] = [kayit(), y.yazilan.length];
        expect(await h.call('patron', 'POST', '/etiket/yazici/deneme-sonucu', { dil, dpi, sonuc: s }), `${s} ${dpi}`).toMatchObject({ status: 409, json: { code: 'etiket_deneme_eski' } });
        expect(kayit()).toEqual(once);
        expect(y.yazilan).toHaveLength(n);
      };
      await tak(A, B);
      await sec({ cihaz: A.yol });
      // Hiç deneme etiketi basılmadı
      await eski('duzgun', 203);
      await post('deneme');
      expect(await sonuc('kucuk', 203)).toEqual(soruldu(300));
      // Yanıt son çıkan etiketin olmalı
      await eski('duzgun', 203);
      await sec({ cihaz: B.yol });
      for (const s of ['duzgun', 'tasti', 'bozuk']) await eski(s, 300);
      expect((await ekran()).yazici).toMatchObject({ bagli: { ad: 'Zebra Technologies ZTC ZT230' }, dpi: null });
      await post('deneme');
      await eski('duzgun', 300);
      expect(await sonuc('duzgun', 203)).toEqual(bitti);
      expect(kayit().secili).toMatchObject({ dpm: 8, dpmKaynak: 'kisi' });
      // Kimliği aynı ikinci yazıcı da başka yazıcıdır
      const ikiz = { ...B, yol: 'usb#ikiz', kapi: 'USB008' };
      await post('deneme');
      await tak(ikiz);
      await eski('duzgun', 203);
    });

    describe('kimliği aynı, seri numarası olmayan iki yazıcı', () => {
      const ikizi = (c: UsbYazici): UsbYazici => ({ ...c, yol: `${c.yol}#ikiz`, kapi: 'USB008', kuyruklar: [] });
      const ogret = async (c: UsbYazici) => {
        await tak(c, ikizi(c));
        await sec({ cihaz: c.yol });
        await post('deneme');
        await sonuc('kucuk', 203);
        await sonuc('duzgun', 300);
        await sorularBitsin();
        expect((await ekran()).yazici).toMatchObject({ bagli: {}, dpi: 300 });
      };

      it('ikincisi seçilince çözünürlüğü baştan sorulur, iş gitmez; aynı yazıcı yeniden seçilince yanıt kalır', async () => {
        await ogret(SESSIZ);
        expect((await sec({ cihaz: SESSIZ.yol })).json.yazici).toMatchObject({ bagli: {}, dpi: 300 });
        await sorularBitsin();
        expect((await sec({ cihaz: ikizi(SESSIZ).yol })).json.yazici).toMatchObject({ bagli: {}, dil: 'zpl', dpi: null });
        expect(kayit().secili).toMatchObject({ yol: ikizi(SESSIZ).yol });
        expect(kayit().secili).not.toHaveProperty('dpm');
        await sorularBitsin();
        const n = y.yazilan.length;
        expect(await basla([satir('a')])).toMatchObject({ status: 409, json: { code: 'etiket_cozunurluk_bilinmiyor' } });
        expect(y.yazilan).toHaveLength(n);
      });

      it('ikincisi seçilince öğrenilen dil de baştan sorulur', async () => {
        await tak(YABANCI, ikizi(YABANCI));
        await sec({ cihaz: YABANCI.yol });
        await post('deneme');
        await sonuc('duzgun', null, 'tspl');
        expect((await sec({ cihaz: YABANCI.yol })).json.yazici).toMatchObject({ dil: 'tspl' });
        expect((await sec({ cihaz: ikizi(YABANCI).yol })).json.yazici).toMatchObject({ bagli: {}, dil: null });
        expect(await basla([satir('a')])).toMatchObject({ status: 409, json: { code: 'etiket_dil_bilinmiyor' } });
      });

      it('seçili olan fişlere geçince etiketler kendiliğinden ikincisine gitmez; kişi seçince çözünürlüğü sorulur', async () => {
        await yazicilar({ Name: 'Raf', PortName: 'USB006', DriverName: 'Generic / Text Only' });
        await ogret(SESSIZ);
        await h.ok('patron', 'PUT', '/admin/yazici', { name: 'Raf' });
        expect(await tak(SESSIZ, ikizi(SESSIZ))).toMatchObject({ bagli: null, kopuk: null, cihazlar: [{ engel: 'fis_secili' }, { bagli: false }] });
        expect(kayit().secili).toMatchObject({ yol: SESSIZ.yol });
        expect((await sec({ cihaz: ikizi(SESSIZ).yol })).json.yazici).toMatchObject({ bagli: {}, dpi: null });
      });

      it('seçili olanın kimliği henüz okunmadıysa ikincisi onun yerine geçmez; okununca seçili olan yanıtıyla döner', async () => {
        await ogret(SESSIZ);
        const once = kayit();
        expect(await tak(okunmadan(SESSIZ), ikizi(SESSIZ))).toMatchObject({ bagli: null });
        expect(await tak(SESSIZ, ikizi(SESSIZ))).toMatchObject({ dpi: 300, cihazlar: [{ bagli: true }, { bagli: false }] });
        expect(kayit()).toEqual(once);
        // Okunmadan yeniden seçilen yazıcı da yanıtını korur, ikincisi almaz
        await tak(okunmadan(SESSIZ), ikizi(SESSIZ));
        expect((await sec({ cihaz: SESSIZ.yol })).json.yazici.cihazlar).toMatchObject([{}, { bagli: false }]);
        expect(kayit().secili).toMatchObject({ yol: SESSIZ.yol, dpm: 12, dpmKaynak: 'kisi' });
        expect((await sec({ cihaz: ikizi(SESSIZ).yol })).json.yazici).toMatchObject({ bagli: {}, dpi: null });
      });
    });

    it('tanınmayan yanıt ve çözünürlük 422', async () => {
      await sessiz();
      for (const g of [{ dil: 'zpl' }, { dil: 'zpl', sonuc: 'evet' }, { dil: 'zpl', dpi: 600, sonuc: 'duzgun' }, { dil: 'zpl', dogru: true }]) expect((await h.call('patron', 'POST', '/etiket/yazici/deneme-sonucu', g)).status, JSON.stringify(g)).toBe(422);
    });
  });

  it('başka programın tuttuğu Zebra: neden kartta ve baskı hatasında; başka markada söylenmez', async () => {
    const ZD = { ad: 'ZDesigner ZD421', surucu: 'ZDesigner ZD421' };
    const tutulan = { ...okunmadan(zebra('ZD421')), hata: '32: x', kuyruklar: [ZD] };
    expect(await tak(tutulan)).toMatchObject({ bagli: { ad: 'ZDesigner ZD421' }, cihazlar: [{ baskaProgram: true }] });
    y.hata = new Hata('yazilamadi', '5: Erişim engellendi', false);
    expect(await h.call('patron', 'POST', '/etiket/yazici/deneme')).toMatchObject({ status: 409, json: { code: 'etiket_baska_program' } });
    y.hata = new Hata('yazilamadi', '31: x', false);
    expect(await h.call('patron', 'POST', '/etiket/yazici/deneme')).toMatchObject({ status: 409, json: { code: 'etiket_yazilamadi' } });
    y.hata = null;
    expect((await tak(zebra('ZD421', { yol: tutulan.yol, kuyruklar: [] }))).cihazlar[0]).toMatchObject({ baskaProgram: false, bagli: true });
    y.tak([]);
    expect((await tak({ ...XP420, hata: '32: x' })).cihazlar[0]).toMatchObject({ baskaProgram: false });
  });

  it('adından tanınmayan Zebra: deneme önce ZPL ile, "hayır" denirse TSPL ile', async () => {
    const taninmayan: UsbYazici = { ...YABANCI, vid: '0A5F' };
    expect(await tak(taninmayan)).toMatchObject({ bagli: null, cihazlar: [{ sinif: 'bilinmiyor' }] });
    await sec({ cihaz: taninmayan.yol });
    expect(await h.ok<DenemeSonucuDTO>('patron', 'POST', '/etiket/yazici/deneme')).toMatchObject({ dil: 'zpl', sor: true });
    expect(sonMetin()).toMatch(/^\^XA/);
    expect(y.kimlikSorulan).toEqual([]);
    const sonuc = (g: object) => h.ok<DenemeSonucuDTO>('patron', 'POST', '/etiket/yazici/deneme-sonucu', g);
    expect(await sonuc({ dil: 'zpl', dpi: 203, sonuc: 'bozuk' })).toMatchObject({ dil: 'tspl', dpi: null, sor: true });
    expect(sonMetin()).toMatch(/^SIZE/);
    expect(await sonuc({ dil: 'tspl', sonuc: 'bozuk' })).toMatchObject({ dil: null, sor: false });
    // Dili öğrenilince kimliği sorulur
    y.kimlik = 'ZD230-203dpi,V1,8,8192KB';
    await h.ok('patron', 'POST', '/etiket/yazici/deneme');
    await sonuc({ dil: 'zpl', dpi: 203, sonuc: 'kucuk' });
    await sonuc({ dil: 'zpl', dpi: 300, sonuc: 'duzgun' });
    await vi.waitFor(() => expect(kayit().secili).toMatchObject({ dil: 'zpl', dpm: 8, dpmKaynak: 'yazici', model: 'ZD230-203dpi' }));
  });

  it('deneme Zebra’sı kendiliğinden bağlanır ve kimliğini söyler; hizalama ZPL ile', async () => {
    const { SanalYazici } = await import('../server/lib/etiket-kopru');
    yaziciModulu.etiketKoprusunuKur(new SanalYazici({ dil: 'zpl' }));
    yaziciModulu.etiketKoprusuAyarla();
    expect((await ekran()).yazici).toMatchObject({ sanal: true, bagli: { ad: 'Zebra Technologies ZTC ZD421-203dpi ZPL' }, dil: 'zpl', dilSorulur: false });
    await vi.waitFor(() => expect(kayit().secili).toMatchObject({ dpm: 8, model: 'ZD421-203dpi' }));
    expect(await h.ok('patron', 'POST', '/etiket/yazici/hizala')).toMatchObject({ dil: 'zpl', bekliyor: false, neden: null });
  });

  it('dili bilinmeyen yazıcı: iş 409; deneme TSPL basar, hayır ZPL dener, evet saklar', async () => {
    await tak(YABANCI);
    await sec({ cihaz: YABANCI.yol });
    expect(y.yazilan).toEqual([]);
    expect(await basla([satir('a')])).toMatchObject({ status: 409, json: { code: 'etiket_dil_bilinmiyor' } });
    expect(await h.call('patron', 'POST', '/etiket/yazici/hizala')).toMatchObject({ status: 409, json: { code: 'etiket_dil_bilinmiyor' } });
    const metin = () => Buffer.from(y.yazilan.at(-1)!).toString('latin1');
    expect(await h.ok<DenemeSonucuDTO>('patron', 'POST', '/etiket/yazici/deneme')).toEqual({ dil: 'tspl', dpi: null, sor: true, bekliyor: false, neden: null });
    expect(metin()).toMatch(/^SIZE 50 mm,30 mm/);
    const sonuc = (g: object) => h.ok<DenemeSonucuDTO>('patron', 'POST', '/etiket/yazici/deneme-sonucu', g);
    expect(await sonuc({ dil: 'tspl', sonuc: 'bozuk' })).toEqual({ dil: 'zpl', dpi: 203, sor: true, bekliyor: false, neden: null });
    expect(metin()).toMatch(/^\^XA/);
    expect(await sonuc({ dil: 'zpl', dpi: 203, sonuc: 'duzgun' })).toEqual({ dil: 'zpl', dpi: null, sor: false, bekliyor: false, neden: null });
    expect((await ekran()).yazici).toMatchObject({ dil: 'zpl', dilSorulur: true });
    await basla([satir('a')]);
    await bekle('bitti');
    expect(metin()).toMatch(/^\^XA/);
    // Öğrenilen dil ancak yazıcı bırakılıp yeniden seçilince baştan sorulur
    expect(await sonuc({ dil: 'zpl', dpi: 203, sonuc: 'bozuk' })).toEqual({ dil: 'zpl', dpi: null, sor: false, bekliyor: false, neden: null });
    expect((await ekran()).yazici.dil).toBe('zpl');
  });

  it('hizalama boşluğu öğretir ve deneme etiketi basar; bekleyen deneme sırasında iş başlamaz', async () => {
    await tak(XP420);
    expect(await h.ok('patron', 'POST', '/etiket/yazici/hizala')).toEqual({ dil: 'tspl', dpi: null, sor: false, bekliyor: false, neden: null });
    expect(Buffer.from(y.yazilan[0]!).toString('latin1')).toMatch(/GAPDETECT\r\nSIZE/);
    y.tut = true;
    expect(await h.ok('patron', 'POST', '/etiket/yazici/deneme')).toMatchObject({ bekliyor: true });
    expect((await ekran()).yazici.deneme).toEqual({ asama: 'bekliyor', neden: 'yanit' });
    // Neden arada yeniden okunur
    y.durumlar = { kagitYok: true };
    await vi.waitFor(async () => expect((await ekran()).yazici.deneme).toEqual({ asama: 'bekliyor', neden: 'kagit' }));
    y.durumlar = {};
    expect(await basla([satir('a')])).toMatchObject({ status: 409, json: { code: 'etiket_yazici_mesgul' } });
    y.tut = false;
    y.suren!.tamam();
    await vi.waitFor(async () => expect((await ekran()).yazici.deneme).toBeNull());
  });

  it('deneme etiketi yazıcının durumunu önce sorar: kapak, şerit ve duraklatma adıyla söylenir, yazıcıya bir şey gitmez', async () => {
    await tak(XP420);
    for (const [bayt, neden] of [[0x01, 'kapak'], [0x08, 'serit'], [0x10, 'durakladi']] as const) {
      y.durumlar = { yanit: Uint8Array.of(bayt) };
      for (const yol of ['hizala', 'deneme']) expect(await h.call('patron', 'POST', `/etiket/yazici/${yol}`), `${yol} ${neden}`).toMatchObject({ status: 409, json: { code: `etiket_yazici_hazir_degil`, neden } });
    }
    expect(y.yazilan).toEqual([]);
    expect((await ekran()).yazici.deneme).toBeNull();
    // Kâğıt yok diyen yazıcıya hizalama yine gider (etiketin arasını bilmeyen yazıcı da böyle der); "gönderildi" denmez
    y.durumlar = { kagitYok: true };
    expect(await h.ok('patron', 'POST', '/etiket/yazici/hizala')).toEqual({ dil: 'tspl', dpi: null, sor: false, bekliyor: false, neden: 'kagit' });
    expect(y.yazilan).toHaveLength(1);
  });

  it('deneme yazıcısında kâğıt yokken ve kapak açıkken hizalama nedenini söyler, düzelince biter', async () => {
    const { SanalYazici } = await import('../server/lib/etiket-kopru');
    const v = new SanalYazici();
    yaziciModulu.etiketKoprusunuKur(v);
    yaziciModulu.etiketKoprusuAyarla();
    v.kagit(false);
    expect(await h.ok('patron', 'POST', '/etiket/yazici/hizala')).toMatchObject({ bekliyor: true, neden: 'kagit' });
    expect((await ekran()).yazici.deneme).toEqual({ asama: 'bekliyor', neden: 'kagit' });
    v.kagit(true);
    await vi.waitFor(async () => expect((await ekran()).yazici.deneme).toBeNull());
    v.kapak(true);
    expect(await h.call('patron', 'POST', '/etiket/yazici/hizala')).toMatchObject({ status: 409, json: { neden: 'kapak' } });
    v.kapak(false);
    expect(await h.ok('patron', 'POST', '/etiket/yazici/hizala')).toMatchObject({ bekliyor: false, neden: null });
  });

  it('ayar: sınır dışı kaydırma 422, boş istek 422; yalnız boy sürümü artırır', async () => {
    for (const g of [{ sag: 2.5 }, { sag: 0.3 }, { koyuluk: 'cok' }, { rulo: '10x10' }, {}]) expect((await sec(g)).status, JSON.stringify(g)).toBe(422);
    const { surum } = (await ekran()).ayar;
    expect((await sec({ sag: -2, asagi: 1.5, ters: true, koyuluk: 'acik' })).json.ayar).toEqual({ rulo: '50x30', sag: -2, asagi: 1.5, ters: true, koyuluk: 'acik', enCok: null, nokta: NOKTA_203, surum });
    expect((await sec({ rulo: '58x40' })).json.ayar).toMatchObject({ rulo: '58x40', surum: surum + 1 });
  });

  it('yazıcı yokken iş ve deneme 409 etiket_yazici_yok', async () => {
    expect(await basla([satir('a')])).toMatchObject({ status: 409, json: { code: 'etiket_yazici_yok' } });
    expect(await h.call('patron', 'POST', '/etiket/yazici/deneme')).toMatchObject({ status: 409, json: { code: 'etiket_yazici_yok' } });
  });
});
