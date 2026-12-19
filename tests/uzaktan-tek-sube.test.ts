import { readFileSync } from 'node:fs';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createElement, type FC } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { paraAyarla, paraBicimi } from '@shared/money';
import { fiyatMetni, fiyatOzeti, fiyatSatiri, type KontrolMenuPaneli, type PanelKalem } from '@shared/panel-fiyat';
import type { SubeProfili } from '@shared/profil';
import type { BootstrapDTO, ProductDTO } from '@shared/types';
import { TUMU } from '@shared/uzaktan-sube';
import { ekranProfili, REMOTE_REPORTS, uzaktanRaporu } from '../src/lib/remote';
import { useEk as kasaUseEk, useKapi as kasaUseKapi, useProfil as kasaUseProfil } from '../src/lib/profilKapisi';
import { yerelFiyatDuzenlemesi } from '../src/pages/kontrol/yardimci';

/**
 * AsilPOS Uzaktan'da tek kasa seçiliyken o kasanın profili (KP-11/2; docs/09-KENYA-PERAKENDE.md KP-11): kapılar (masa,
 * bar, platform, happy hour), rapor sekmeleri, şubeler yan yana ve yerel ürünün fiyat penceresi o kasanın para birimiyle
 * (şubeler yan yana'nın fiyat penceresi sütunun parasıyla, KP-11/4: tests/uzaktan-yonetim-magaza.test.ts).
 * "Tümü"de profil yok sayılır. Profilsiz kasada (Tuzla, Marina) hiçbir şey değişmez. Para biçiminin kendisi ve kasa geçişi:
 * tests/para-bicimi.test.ts. Veri uydurmadır
 */
const NB = ' ';
const KENYA = '0a1b2c3d4e5f6a7b8c9d0e1f';
const TUZLA = 'a1b2c3d4e5f6a7b8c9d0e1f2';
const MARINA = 'f1e2d3c4b5a6f7e8d9c0b1a2';
const KES = { paraBirimi: 'KES', yerel: 'en-KE', kesir: 0 } as const;
const KE_VERGI = { varsayilan: 'B', kodlar: [{ kod: 'B', oran: 16 }, { kod: 'C', oran: 0 }, { kod: 'A', oran: 0, muaf: true as const }] };
const KE_MAGAZA = { v: 1, ulke: 'KE', isTuru: 'perakende', sektor: 'ev_yasam', ...KES, dil: 'en', vergi: KE_VERGI, ozellikler: ['barkod'] } as unknown as SubeProfili;
const TR_MAGAZA = { v: 1, ulke: 'TR', isTuru: 'perakende', sektor: 'ev_yasam', paraBirimi: 'TRY', yerel: 'tr-TR', kesir: 2, dil: 'tr', ozellikler: [] } as unknown as SubeProfili;
const KE_KAFE = { v: 1, ulke: 'KE', isTuru: 'kafe', ...KES, dil: 'en', vergi: KE_VERGI, ozellikler: [] } as unknown as SubeProfili;

describe('ekranın profili (src/lib/remote.ts ekranProfili)', () => {
  it('kasada açılış verisinin profili; profil yoksa null', () => {
    expect(ekranProfili(KE_MAGAZA, null, false)).toBe(KE_MAGAZA);
    expect(ekranProfili(undefined, null, false)).toBeNull();
    expect(ekranProfili(null, TUZLA, false)).toBeNull();
  });

  it('Uzaktan\'da seçili kasanınki ve tek şubede (seçim yok) kasanınki; "Tümü"de yok', () => {
    expect(ekranProfili(KE_MAGAZA, KENYA, true)).toBe(KE_MAGAZA);
    expect(ekranProfili(KE_MAGAZA, null, true)).toBe(KE_MAGAZA);
    expect(ekranProfili(KE_MAGAZA, TUMU, true)).toBeNull();
    expect(ekranProfili(undefined, TUZLA, true)).toBeNull();
  });
});

describe('Uzaktan raporlarının sekmeleri seçili kasanın kapılarıyla (uzaktanRaporu)', () => {
  const sekmeler = (p: SubeProfili | null) => REMOTE_REPORTS.filter((k) => uzaktanRaporu(k, p));
  const MAGAZADA_YOK = ['hazirlama', 'platformlar', 'happy'];

  it('profilsiz kasada bugünkü sekmelerin hepsi, aynı sırayla', () => {
    expect(sekmeler(null)).toEqual([...REMOTE_REPORTS]);
  });

  it('mağazada (Kenya ya da Türkiye) hazırlama süresi, paket platformları ve happy hour yok; kafe raporları Uzaktan dışında da yok', () => {
    expect(sekmeler(KE_MAGAZA)).toEqual(REMOTE_REPORTS.filter((k) => !MAGAZADA_YOK.includes(k)));
    expect(sekmeler(TR_MAGAZA)).toEqual(REMOTE_REPORTS.filter((k) => !MAGAZADA_YOK.includes(k)));
    expect(uzaktanRaporu('aktarim', null)).toBe(false);
  });

  it('Türkiye dışındaki kafede yalnız paket platformları kapanır (ülke kapısı)', () => {
    expect(sekmeler(KE_KAFE)).toEqual(REMOTE_REPORTS.filter((k) => k !== 'platformlar'));
  });
});

// ─── Kapılar: useProfil, useKapi, useEk ─────────────────────────────────────────────────────────────────────

type Kancalar = { useProfil: typeof kasaUseProfil; useKapi: typeof kasaUseKapi; useEk: typeof kasaUseEk };

/** Kancaların gördüğü: profilin para birimi, masa ve bar kapısı, mağazanın satış eki */
function kapilar(k: Kancalar, boot: Partial<BootstrapDTO>): { para: string | null; masa: boolean; bar: boolean; magazaSatis: boolean } {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: Infinity } } });
  qc.setQueryData(['bootstrap'], boot);
  let gorulen: ReturnType<typeof kapilar> | null = null;
  const Prob: FC = () => {
    const p = k.useProfil();
    gorulen = { para: p?.paraBirimi ?? null, masa: k.useKapi('masa'), bar: k.useKapi('mutfak'), magazaSatis: k.useEk('magazaSatis') };
    return null;
  };
  renderToStaticMarkup(createElement(QueryClientProvider, { client: qc }, createElement(Prob)));
  qc.clear();
  return gorulen!;
}

describe('kapılar kasada açılış verisinin profilinden (değişmez)', () => {
  const kasa: Kancalar = { useProfil: kasaUseProfil, useKapi: kasaUseKapi, useEk: kasaUseEk };

  it('profilsiz kasa: hiçbir kapı kapanmaz, ek yok; mağaza: masa ve bar kapalı, satış eki açık', () => {
    expect(kapilar(kasa, {})).toEqual({ para: null, masa: true, bar: true, magazaSatis: false });
    expect(kapilar(kasa, { profil: KE_MAGAZA })).toEqual({ para: 'KES', masa: false, bar: false, magazaSatis: true });
  });
});

describe('kapılar AsilPOS Uzaktan\'da seçili kasanın profilinden (KP-11/2)', () => {
  let uz: Kancalar;
  let chooseShop: (id: string | null) => void;
  beforeAll(async () => {
    vi.stubEnv('VITE_ASILPOS_UZAKTAN', '1');
    vi.resetModules();
    const remote = await import('../src/lib/remote');
    expect(remote.REMOTE).toBe(true);
    chooseShop = remote.chooseShop;
    uz = await import('../src/lib/profilKapisi');
  });
  afterAll(() => {
    chooseShop(null);
    vi.unstubAllEnvs();
    vi.resetModules();
  });

  it('mağaza seçiliyken masa ve bar kapısı kapalı, profil o kasanın; ekler Uzaktan\'da kapalı kalır (adisyon ekranı salt okunur)', () => {
    chooseShop(KENYA);
    expect(kapilar(uz, { profil: KE_MAGAZA })).toEqual({ para: 'KES', masa: false, bar: false, magazaSatis: false });
  });

  it('profilsiz kasa seçiliyken bugünkü gibi: kapı kapanmaz', () => {
    chooseShop(TUZLA);
    expect(kapilar(uz, {})).toEqual({ para: null, masa: true, bar: true, magazaSatis: false });
  });

  it('"Tümü"de profil yok sayılır: açılış verisi mağazanınki olsa da kapı kapanmaz', () => {
    chooseShop(TUMU);
    expect(kapilar(uz, { profil: KE_MAGAZA })).toEqual({ para: null, masa: true, bar: true, magazaSatis: false });
  });

  it('tek şubeli Uzaktan (seçim yok): kasanın profili', () => {
    chooseShop(null);
    expect(kapilar(uz, { profil: KE_MAGAZA })).toEqual({ para: 'KES', masa: false, bar: false, magazaSatis: false });
  });

  it('ekranın dili seçili mağazanın profilinden (S-08): Kenya mağazasında İngilizce, "Tümü"de ve profilsiz kasada Türkçe', async () => {
    const { acilisiTamamla } = await import('../src/lib/boot');
    const { useDil } = await import('../src/lib/dil');
    const acilis = (profil?: SubeProfili) => ({ products: [], ...(profil ? { profil } : {}) }) as unknown as Parameters<typeof acilisiTamamla>[0];
    const dilde = async (sube: string | null, profil?: SubeProfili) => {
      chooseShop(sube);
      await acilisiTamamla(acilis(profil), sube);
      return useDil.getState().dil;
    };
    expect(await dilde(KENYA, KE_MAGAZA)).toBe('en');
    expect(await dilde(TUMU, KE_MAGAZA)).toBe('tr');
    expect(await dilde(TUZLA)).toBe('tr');
    expect(await dilde(null, KE_MAGAZA)).toBe('en');
    expect(await dilde(KENYA, TR_MAGAZA)).toBe('tr');
    expect(await dilde(KENYA, KE_KAFE)).toBe('tr');
  });
});

// ─── Panelin fiyat cümleleri ve yerel ürünün fiyat penceresi ───────────────────────────────────────────────

describe('panelin fiyat cümleleri şubenin parasıyla (shared/panel-fiyat.ts)', () => {
  const kes = paraBicimi(KES);
  const kalem = (o: Partial<PanelKalem> = {}): PanelKalem => ({ id: 'r184', siteMenuId: null, ad: 'Kikoy Throw', kaynak: 'panel', tekBoy: true, fiyat: { priceMinor: 550_000, priceMinorL: 0 }, kendi: true, bekleyen: [], surum: '0123456789ab', can: true, zamanli: true, ...o });

  it('para verilmezse ya da Türk lirasıysa bugünkü yazım (bayt bayt)', () => {
    for (const p of [undefined, paraBicimi(null)]) {
      expect(fiyatMetni({ priceMinor: 21_500, priceMinorL: null }, p)).toBe('215 ₺');
      expect(fiyatMetni({ priceMinor: 21_550, priceMinorL: 26_000 }, p)).toBe('M 215,50 ₺ · L 260 ₺');
      expect(fiyatOzeti({ sube: 'Marina', ad: 'Latte', onceki: { priceMinor: 12_000, priceMinorL: null }, yeni: { m: 13_500, l: null }, tek: true, gecerlilik: 'Hemen', para: p })).toBe('Marina · Latte: 120 ₺ → 135 ₺ (+12,5 %) · Hemen');
    }
  });

  it('şilinli şubede tutar şubenin biçimiyle; ₺ yok', () => {
    expect(fiyatMetni({ priceMinor: 526_000, priceMinorL: null }, kes)).toBe(`KES${NB}5,260`);
    expect(fiyatOzeti({ sube: 'Nairobi', ad: 'Kikoy Throw', onceki: { priceMinor: 526_000, priceMinorL: null }, yeni: { m: 500_000, l: null }, tek: true, gecerlilik: 'Hemen', para: kes })).toBe(`Nairobi · Kikoy Throw: KES${NB}5,260 → KES${NB}5,000 (−4,9 %) · Hemen`);
    const an = Date.parse('2026-12-16T09:00:00Z');
    const s = fiyatSatiri({ fiyat: 526_000, fiyatL: null }, kalem({ bekleyen: [{ effectiveFrom: '2026-12-17T02:00:00Z', priceMinor: 580_000, priceMinorL: 0, kim: 'Örnek' }] }), false, an, kes);
    expect(s.kasada).toBe(`Kasada şu an KES${NB}5,260`);
    expect(s.paneldeSimdi).toBe(`Panelde şu an KES${NB}5,500`);
    expect(s.bekleyen).toBe(`Panelde bekleyen KES${NB}5,800 (17 Ara 05:00 itibarıyla)`);
    expect(JSON.stringify(s)).not.toContain('₺');
  });
});

describe('yerel ürünün fiyat penceresinin denetimi ekranın para biriminde (yerelFiyatDuzenlemesi)', () => {
  const urun = { id: 'u1', ad: 'Kikoy Throw', kategoriId: 'c1', fiyat: 526_000, fiyatL: null, kdv: 16 };
  afterEach(() => void paraAyarla(null));

  it('şilinli kasa seçiliyken "5,000" beş bin şilin gider; sınır ve örnek metinleri şilinle', () => {
    paraAyarla(KES);
    expect(yerelFiyatDuzenlemesi(urun, { fiyat: '5,000', fiyatL: '' })).toEqual({ hata: null, veri: { id: 'u1', fiyat: 500_000 } });
    expect(yerelFiyatDuzenlemesi(urun, { fiyat: '0', fiyatL: '' }).hata).toEqual({ alan: 'fiyat', metin: `Fiyat en az KES${NB}1` });
    expect(yerelFiyatDuzenlemesi(urun, { fiyat: '200,000', fiyatL: '' }).hata).toEqual({ alan: 'fiyat', metin: `Fiyat en çok KES${NB}100,000` });
    expect(yerelFiyatDuzenlemesi(urun, { fiyat: 'beş', fiyatL: '' }).hata).toEqual({ alan: 'fiyat', metin: 'Fiyatı yazın (ör. 250; ücretsizse 0)' });
    const iki = { ...urun, fiyatL: 600_000 };
    expect(yerelFiyatDuzenlemesi(iki, { fiyat: '5260', fiyatL: '0' }).hata).toEqual({ alan: 'fiyatL', metin: `L fiyatı en az KES${NB}1` });
    expect(yerelFiyatDuzenlemesi(iki, { fiyat: '5260', fiyatL: '150,000' }).hata).toEqual({ alan: 'fiyatL', metin: `L fiyatı en çok KES${NB}100,000` });
  });

  it('Türk lirasında bugünkü metinler ve okuma (bayt bayt)', () => {
    const tr = { ...urun, fiyat: 21_500, kdv: 10 };
    expect(yerelFiyatDuzenlemesi(tr, { fiyat: '5,000', fiyatL: '' })).toEqual({ hata: null, veri: { id: 'u1', fiyat: 500 } });
    expect(yerelFiyatDuzenlemesi(tr, { fiyat: '0,5', fiyatL: '' }).hata).toEqual({ alan: 'fiyat', metin: 'Fiyat en az 1 ₺' });
    expect(yerelFiyatDuzenlemesi(tr, { fiyat: '200.000', fiyatL: '' }).hata).toEqual({ alan: 'fiyat', metin: 'Fiyat en çok 100.000 ₺' });
    expect(yerelFiyatDuzenlemesi(tr, { fiyat: 'beş', fiyatL: '' }).hata).toEqual({ alan: 'fiyat', metin: 'Fiyatı yazın (ör. 250 ya da 250,50; ücretsizse 0)' });
    const iki = { ...tr, fiyatL: 26_000 };
    expect(yerelFiyatDuzenlemesi(iki, { fiyat: '215', fiyatL: '0' }).hata).toEqual({ alan: 'fiyatL', metin: 'L fiyatı en az 1 ₺' });
    expect(yerelFiyatDuzenlemesi(iki, { fiyat: '215', fiyatL: '150.000' }).hata).toEqual({ alan: 'fiyatL', metin: 'L fiyatı en çok 100.000 ₺' });
  });
});

// ─── Şubeler yan yana (src/pages/kontrol/SubelerYanYana.tsx) ─────────────────────────────────────────────────

describe('şubeler yan yana: her sütun kendi şubesinin parasıyla; başka para birimli sütun da yazılır (pencere sütunun parasıyla)', () => {
  const urun = (id: string, name: string, price: number, o: Partial<ProductDTO>): ProductDTO =>
    ({ id, name, categoryId: 'c1', price, priceL: null, active: true, hidden: false, isService: false, sort: 1, extSource: null, extId: null, image: null, ...o }) as unknown as ProductDTO;
  const boot = (products: ProductDTO[], profil?: SubeProfili): Partial<BootstrapDTO> => ({ products, categories: [{ id: 'c1', name: 'Ürünler', sort: 1 }] as BootstrapDTO['categories'], integrations: { laffogatoUrl: null } as unknown as BootstrapDTO['integrations'], ...(profil ? { profil } : {}) });
  const kalem = (o: Partial<PanelKalem>): PanelKalem => ({ id: null, siteMenuId: null, ad: '', kaynak: 'panel', tekBoy: true, fiyat: { priceMinor: 0, priceMinorL: 0 }, kendi: true, bekleyen: [], surum: '0123456789ab', can: true, zamanli: true, ...o });
  const menu = (sube: string, subeAdi: string, kalemler: PanelKalem[]): KontrolMenuPaneli => ({ ok: true, sube, subeAdi, home: false, now: new Date(0).toISOString(), isaret: null, kasa: null, yarin0500: new Date(0).toISOString(), yarin0500Etiket: 'Yarın 05:00', kalemler });

  const tuzla = { shop: { id: TUZLA, ad: 'Tuzla', at: 1 }, boot: boot([urun('t1', 'Matcha Latte', 21_500, { extSource: 'panel', extId: 'k1' })]), menu: menu('tuzla', 'Tuzla', [kalem({ id: 'k1', ad: 'Matcha Latte', fiyat: { priceMinor: 21_500, priceMinorL: 0 } })]) };
  const marina = { shop: { id: MARINA, ad: 'Marina', at: 1 }, boot: boot([urun('m1', 'Matcha Latte', 23_000, { extSource: 'panel', extId: 'k1' })]), menu: menu('marina', 'Marina', [kalem({ id: 'k1', ad: 'Matcha Latte', fiyat: { priceMinor: 23_000, priceMinorL: 0 } })]) };
  const nairobi = { shop: { id: KENYA, ad: 'Nairobi', at: 1 }, boot: boot([urun('n1', 'Kikoy Throw', 526_000, { extSource: 'panel', extId: 'r184' })], KE_MAGAZA), menu: menu('nairobi', 'Nairobi', [kalem({ id: 'r184', ad: 'Kikoy Throw', fiyat: { priceMinor: 550_000, priceMinorL: 0 } })]) };
  type Sube = typeof tuzla;

  // Bileşen kabuğun takma adlarıyla yazılı (tsconfig.app.json): adresiyle yüklenir (tests/uzaktan-tumu-para.test.ts gibi).
  // Biçimleyici bileşenle aynı modül kaydından alınır (önceki bölüm modülleri sıfırladı)
  let SubelerYanYana: FC<{ subeler: readonly { id: string; ad: string; at: number }[]; ara: string }>;
  let ekranParasi: typeof paraAyarla;
  beforeAll(async () => {
    const YOL = '../src/pages/kontrol/SubelerYanYana';
    ({ SubelerYanYana } = (await import(/* @vite-ignore */ YOL)) as { SubelerYanYana: typeof SubelerYanYana });
    ekranParasi = (await import('@shared/money')).paraAyarla;
  });
  afterEach(() => void ekranParasi(null));

  function ciz(subeler: Sube[]): string {
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: Infinity } } });
    for (const s of subeler) {
      qc.setQueryData(['bootstrap', 'dukkan', s.shop.id], s.boot);
      qc.setQueryData(['kontrol', 'menu', s.shop.id, '', s.shop.id], s.menu);
    }
    const html = renderToStaticMarkup(createElement(QueryClientProvider, { client: qc }, createElement(SubelerYanYana, { subeler: subeler.map((s) => s.shop), ara: '' })));
    qc.clear();
    return html;
  }
  const dugme = (html: string, ad: string, sube: string) => html.includes(`aria-label="Fiyatı değiştir: ${ad}, ${sube} şubesi"`);
  const duz = (html: string) => html.replace(/<[^>]+>/g, '|').replace(/\|+/g, '|');

  it('profilsiz iki şube: iki sütun da Türk lirasıyla ve yazılır (bugünkü gibi)', () => {
    const html = ciz([tuzla, marina]);
    expect(duz(html)).toContain('|₺215|');
    expect(duz(html)).toContain('|₺230|');
    expect(dugme(html, 'Matcha Latte', 'Tuzla')).toBe(true);
    expect(dugme(html, 'Matcha Latte', 'Marina')).toBe(true);
    expect(html).not.toContain('KES');
  });

  it('Türk lirasıyla çalışan şube seçiliyken (ya da "Tümü"): şilinli sütun kendi biçimiyle görünür ve yazılır (KP-11/4)', () => {
    const html = ciz([tuzla, nairobi]);
    expect(duz(html)).toContain('|₺215|');
    expect(duz(html)).toContain(`|KES${NB}5,260|`);
    expect(duz(html)).toContain(`|Panelde şu an KES${NB}5,500|`);
    expect(dugme(html, 'Matcha Latte', 'Tuzla')).toBe(true);
    expect(dugme(html, 'Kikoy Throw', 'Nairobi')).toBe(true);
    expect(html).not.toContain('Başka para biriminde');
  });

  it('şilinli şube seçiliyken: iki sütun da yazılır; biçimler karışmaz', () => {
    ekranParasi(KES);
    const html = ciz([tuzla, nairobi]);
    expect(duz(html)).toContain('|₺215|');
    expect(duz(html)).toContain(`|KES${NB}5,260|`);
    expect(dugme(html, 'Kikoy Throw', 'Nairobi')).toBe(true);
    expect(dugme(html, 'Matcha Latte', 'Tuzla')).toBe(true);
  });

  it('fiyat penceresi sütunun parasını alır (seçili şubeninkinden başka olsa da)', () => {
    expect(readFileSync(new URL('../src/pages/kontrol/SubelerYanYana.tsx', import.meta.url), 'utf8')).toMatch(/dukkan=\{acikSutun\.shop\.id\}\s+para=\{acikSutun\.para\}/);
  });
});
