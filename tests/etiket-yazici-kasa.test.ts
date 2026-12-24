import { createElement, type FC } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { cevir } from '@shared/dil';
import { ekAcik, PROFIL_EKLERI, profilEkKapaliMetni } from '@shared/profil-ekranlari';
import { type SubeProfili, VARSAYILAN_PROFIL } from '@shared/profil';
import type { BootstrapDTO } from '@shared/types';
import { type Harness, PINS, startApp } from './harness';

/**
 * Mağaza kasasına etiket yazıcısı takılınca fişler yanlış yazıcıya gitmez: seçim, Windows'un varsayılanı hâlâ etiket
 * yazıcısıyken kendiliğinden fişin durması ve Fiş yazıcısı kartının notu. Etiket basımı kapalı kasada (her kafe) hiçbir
 * yanıt değişmez ve hiçbir şey saklanmaz. Saf kurallar tests/yazici.test.ts ve tests/etiket-yazici.test.ts'te
 */

const KE_VERGI = { varsayilan: 'B', kodlar: [{ kod: 'B', oran: 16 }, { kod: 'C', oran: 0 }, { kod: 'A', oran: 0, muaf: true }] };
const MAGAZA = { v: 1, ulke: 'KE', isTuru: 'perakende', sektor: 'ev_yasam', paraBirimi: 'KES', yerel: 'en-KE', kesir: 0, dil: 'en', vergi: KE_VERGI, ozellikler: ['barkod', 'mobilpara', 'stok', 'iade', 'etiket'] };
const ETIKETSIZ = { ...MAGAZA, ozellikler: ['barkod', 'mobilpara', 'stok', 'iade'] };
const KAFE_KE = { v: 1, ulke: 'KE', isTuru: 'kafe', paraBirimi: 'KES', yerel: 'en-KE', kesir: 0, dil: 'en', vergi: KE_VERGI, ozellikler: ['etiket'] };
const profil = (p: unknown) => p as SubeProfili;

const FIS = { Name: 'POS-80C', PortName: 'USB001', DriverName: 'POS-80C' };
const ETIKET = { Name: 'XP-420B', PortName: 'USB002', DriverName: 'Xprinter XP-420B' };
const FIS58 = { Name: 'POS-58', PortName: 'USB003', DriverName: 'POS-58' };
const AG_FIS = { Name: 'KASA', PortName: '192.168.1.249', DriverName: 'POS-80C' };

type Gorunum = { effective: string | null; auto: boolean; labelPrinters?: string[]; reopen?: true };

let h: Harness;
beforeAll(async () => {
  h = await startApp();
});
afterAll(() => h.cleanup());

async function profiliKur(p: unknown) {
  const { profilHaber } = await import('../server/sync/panel-profil');
  expect(['uygulandi', 'ayni']).toContain(profilHaber(p));
  for (const [who, pin] of Object.entries(PINS)) await h.login(who, pin);
}
async function bildir(printers: unknown[]): Promise<string | null> {
  const { createApp } = await import('../server/app');
  const r = await createApp().request('/api/kasa/yazicilar', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ printers }) }, { incoming: { socket: { remoteAddress: '127.0.0.1' } } });
  expect(r.status).toBe(200);
  return ((await r.json()) as { name: string | null }).name;
}
const yanit = async () => (await import('../server/lib/settings')).getSyncState<{ name: string; at: number }>('kasa.yaziciYanit')?.name ?? null;
/** Son bildirimden sonra Windows'un varsayılanı bu yazıcı olsun */
const yanitYaz = async (name: string) => {
  const { getSyncState, setSyncState } = await import('../server/lib/settings');
  setSyncState('kasa.yaziciYanit', { name, at: getSyncState<{ at: number }>('kasa.yazicilar')!.at });
};
const varsayilan = <T extends object>(p: T) => ({ ...p, Default: true });
/** Saat ilerlesin: bildirimden sonra yapılan seçim bildirimden sonra sayılsın */
const birAn = () => new Promise((r) => setTimeout(r, 5));
const gorunum = () => h.ok<Gorunum>('patron', 'GET', '/admin/yazici');
const sec = (name: string | null) => h.ok<Gorunum>('patron', 'PUT', '/admin/yazici', { name });
const baglanti = async () => (await h.ok<BootstrapDTO>('kasa', 'GET', '/bootstrap')).integrations;
const fisCikar = async () => (await baglanti()).receiptPrinter;

describe('kapı', () => {
  it('yalnız mağazada ve etiket özelliği açıkken; kafede (profilsiz, varsayılan, Kenya kafesi) hiçbir zaman', () => {
    for (const p of [null, VARSAYILAN_PROFIL, profil(KAFE_KE), profil(ETIKETSIZ)]) expect(ekAcik('magazaEtiket', p)).toBe(false);
    expect(ekAcik('magazaEtiket', profil(MAGAZA))).toBe(true);
    expect(PROFIL_EKLERI.magazaEtiket).toMatchObject({ isTurleri: ['perakende'], ozellik: 'etiket' });
    expect(profilEkKapaliMetni('magazaEtiket', null)).toBe('Etiket basımı yalnız mağaza şubesinde kullanılır');
    expect(profilEkKapaliMetni('magazaEtiket', profil(ETIKETSIZ), 'en')).toBe('Label printing is not turned on for this branch');
  });
});

describe('etiket basımı kapalı kasada seçim ve yanıtlar aynı', () => {
  it.each([
    ['Türkiye kafesi', null],
    ['etiketsiz mağaza', ETIKETSIZ],
  ])('%s', async (_, p) => {
    if (p) await profiliKur(p);
    const { bus } = await import('../server/lib/events');
    const yay = vi.spyOn(bus, 'publish');
    // Bugünkü kural: tek yazıcı seçilir; adı fişe benzeyen iki yazıcıda seçim beklenir
    expect(await bildir([ETIKET])).toBe('XP-420B');
    expect(await fisCikar()).toBe(true);
    expect(await bildir([FIS, ETIKET])).toBeNull();
    // Kendiliğinden fişin durumu değişti, ama bugünkü gibi olay yayılmaz
    expect(yay).not.toHaveBeenCalled();
    yay.mockRestore();
    const v = await gorunum();
    expect(Object.keys(v).sort()).toEqual(['auto', 'chosen', 'effective', 'printers', 'reportedAt']);
    expect(v.effective).toBeNull();
    expect(await baglanti()).not.toHaveProperty('receiptDirectOnly');
    expect(await yanit()).toBeNull();
  });
});

describe('etiket basan mağaza', () => {
  beforeAll(() => profiliKur(MAGAZA));
  beforeEach(async () => {
    await sec(null);
  });

  it('etiket yazıcısı takılınca fiş yazıcısı aynı kalır; betiğe söylenen ad saklanır', async () => {
    expect(await bildir([FIS])).toBe('POS-80C');
    expect(await yanit()).toBe('POS-80C');
    expect(await gorunum()).not.toHaveProperty('labelPrinters');
    expect(await bildir([FIS, ETIKET])).toBe('POS-80C');
    const v = await gorunum();
    expect(v).toMatchObject({ effective: 'POS-80C', auto: true, labelPrinters: ['XP-420B'] });
    expect(v).not.toHaveProperty('reopen');
    expect(await fisCikar()).toBe(true);
  });

  it('yalnız etiket yazıcısı varsa fiş yazıcısı yok; betiğe ad söylenmediyse varsayılan bilinmez', async () => {
    expect(await bildir([ETIKET])).toBeNull();
    expect(await fisCikar()).toBe(false);
    const v = await gorunum();
    expect(v).toMatchObject({ effective: null, labelPrinters: ['XP-420B'] });
    // Yeniden açmak bir şey değiştirmez: not yok
    expect(v).not.toHaveProperty('reopen');
    expect(await yanit()).toBeNull();
  });

  it("Windows'un varsayılanı hâlâ etiket yazıcısıysa kendiliğinden fiş durur; kasa penceresi yeniden açılınca sürer ve ekran haber alır", async () => {
    const { bus } = await import('../server/lib/events');
    await bildir([FIS, ETIKET]);
    await yanitYaz('XP-420B');
    expect(await fisCikar()).toBe(false);
    expect(await gorunum()).toMatchObject({ effective: 'POS-80C', reopen: true });
    const yay = vi.spyOn(bus, 'publish');
    expect(await bildir([FIS, ETIKET])).toBe('POS-80C');
    expect(yay.mock.calls.map(([e]) => [e.topic, e.kind])).toEqual([['settings', 'ayar.yazici']]);
    expect(await fisCikar()).toBe(true);
    expect(await gorunum()).not.toHaveProperty('reopen');
    yay.mockClear();
    await bildir([FIS, ETIKET]);
    expect(yay).not.toHaveBeenCalled();
    yay.mockRestore();
  });

  it('kişi etiket yazıcısını fiş için seçtiyse o kalır; başka yazıcıya dönünce pencere yeniden açılana dek fiş durur', async () => {
    await bildir([FIS, ETIKET]);
    expect(await sec('XP-420B')).toMatchObject({ effective: 'XP-420B', auto: false });
    expect(await bildir([FIS, ETIKET])).toBe('XP-420B');
    expect(await fisCikar()).toBe(true);
    expect(await sec(null)).toMatchObject({ effective: 'POS-80C', reopen: true });
    expect(await fisCikar()).toBe(false);
    expect(await bildir([FIS, ETIKET])).toBe('POS-80C');
    expect(await fisCikar()).toBe(true);
  });

  it('ağ yazıcısına doğrudan giden fiş sürer ama tarayıcıya düşmez, kart yine uyarır; doğrudan basma kapalıysa fiş durur', async () => {
    await bildir([AG_FIS, ETIKET]);
    await yanitYaz('XP-420B');
    expect(await gorunum()).toMatchObject({ effective: 'KASA', reopen: true });
    expect(await baglanti()).toMatchObject({ receiptPrinter: true, receiptDirectOnly: true });
    const { updateSettings } = await import('../server/lib/settings');
    updateSettings({ receiptDirect: false });
    expect(await fisCikar()).toBe(false);
    expect(await baglanti()).not.toHaveProperty('receiptDirectOnly');
    updateSettings({ receiptDirect: true });
    expect(await bildir([AG_FIS, ETIKET])).toBe('KASA');
    expect(await baglanti()).not.toHaveProperty('receiptDirectOnly');
    expect(await gorunum()).not.toHaveProperty('reopen');
  });

  it('bildirimde görünmeyen yazıcı varsayılan yapılamaz: varsayılan bildirilendir, boş bildirim onu değiştirmez', async () => {
    await bildir([AG_FIS, FIS, ETIKET]);
    await sec('KASA');
    expect(await bildir([varsayilan(FIS), ETIKET])).toBe('KASA');
    expect(await yanit()).toBe('POS-80C');
    expect(await gorunum()).not.toHaveProperty('reopen');
    expect(await bildir([])).toBe('KASA');
    expect(await yanit()).toBe('POS-80C');
    // Bildirimde varsayılan yazmıyorsa bilinmez
    expect(await bildir([FIS, ETIKET])).toBe('KASA');
    expect(await yanit()).toBeNull();
    expect(await gorunum()).toMatchObject({ effective: 'KASA', reopen: true });
  });

  it('kendiliğinden fiş durunca ya da başlayınca açık kasa ekranı haber alır; değişmeyince almaz', async () => {
    const { bus } = await import('../server/lib/events');
    await bildir([varsayilan(FIS), ETIKET]);
    const yay = vi.spyOn(bus, 'publish');
    const haber = async (printers: unknown[]) => {
      yay.mockClear();
      await bildir(printers);
      return yay.mock.calls.map(([e]) => [e.topic, e.kind]);
    };
    expect(await haber([varsayilan(ETIKET)])).toEqual([['settings', 'ayar.yazici']]);
    expect(await fisCikar()).toBe(false);
    expect(await haber([varsayilan(ETIKET)])).toEqual([]);
    expect(await haber([FIS, varsayilan(ETIKET)])).toEqual([['settings', 'ayar.yazici']]);
    expect(await fisCikar()).toBe(true);
    expect(await haber([varsayilan(FIS), ETIKET])).toEqual([]);
    yay.mockRestore();
  });

  // Betik ad almadıysa varsayılanı sabitlemez: Windows onu son kullanılan yazıcıya çevirebilir, liste değişmediği için de
  // yeni bildirim gelmez
  it.each([
    ['etiket yazıcısı', [FIS, FIS58, varsayilan(ETIKET)]],
    ['fiş yazıcısı', [varsayilan(FIS), FIS58, ETIKET]],
    ['bilinmiyor', [FIS, FIS58, ETIKET]],
  ])('betiğe yazıcı söylenmediyse (bildirilen varsayılan: %s) sonra seçilen yazıcı için pencere yeniden açılır', async (_, liste) => {
    expect(await bildir(liste)).toBeNull();
    expect(await yanit()).toBeNull();
    expect(await sec('POS-58')).toMatchObject({ effective: 'POS-58', reopen: true });
    expect(await fisCikar()).toBe(false);
    expect(await bildir(liste)).toBe('POS-58');
    expect(await gorunum()).not.toHaveProperty('reopen');
    expect(await fisCikar()).toBe(true);
  });

  it('söylenen yazıcı bildirimde yoksa varsayılan yine bildirilendir', async () => {
    await bildir([AG_FIS, FIS, ETIKET]);
    await sec('KASA');
    expect(await bildir([FIS, varsayilan(ETIKET)])).toBe('KASA');
    expect(await yanit()).toBe('XP-420B');
    expect(await gorunum()).toMatchObject({ effective: 'KASA', reopen: true });
  });
});

describe('etiket basımı yazıcılar takılıyken açılınca (yeni bildirim gelmeden)', () => {
  /** Kapı kapalıyken bildirilir, sonra açılır; bildirimle açılış arasında `arada` */
  async function acilinca(printers: unknown[], secili: string | null = null, arada?: () => Promise<unknown>) {
    await profiliKur(ETIKETSIZ);
    await sec(secili);
    await birAn();
    await bildir(printers);
    await birAn();
    await arada?.();
    await profiliKur(MAGAZA);
    return { v: await gorunum(), fis: await fisCikar() };
  }

  it('varsayılan etiket yazıcısıysa fiş durur ve kart söyler; pencere yeniden açılınca düzelir', async () => {
    const r = await acilinca([FIS, varsayilan(ETIKET)]);
    expect(r).toMatchObject({ v: { effective: 'POS-80C', reopen: true }, fis: false });
    expect(await bildir([FIS, varsayilan(ETIKET)])).toBe('POS-80C');
    expect(await gorunum()).not.toHaveProperty('reopen');
    expect(await fisCikar()).toBe(true);
  });

  it('eski açık dönemden kalan yanıt geçmez', async () => {
    await profiliKur(MAGAZA);
    await sec(null);
    await bildir([FIS, ETIKET]);
    expect(await yanit()).toBe('POS-80C');
    await birAn();
    expect(await acilinca([FIS, varsayilan(ETIKET)])).toMatchObject({ v: { reopen: true }, fis: false });
  });

  it('betiğe fiş yazıcısı söylendiyse fiş sürer: betik listeyi varsayılanı değiştirmeden önce bildirir', async () => {
    for (const secili of ['POS-80C', null]) {
      // Seçilmemişken tek fiş yazıcısı söylenir (etiket yazıcısının adı fişe benzemiyor)
      const etiket = secili ? ETIKET : { ...ETIKET, Name: 'Depo', DriverName: 'TSC TE200' };
      const r = await acilinca([FIS, varsayilan(etiket)], secili);
      expect(r).toMatchObject({ v: { effective: 'POS-80C' }, fis: true });
      expect(r.v).not.toHaveProperty('reopen');
    }
  });

  it('betiğe ad söylenmediyse bildirilen varsayılana güvenilmez: pencere yeniden açılana dek fiş durur', async () => {
    for (const liste of [[varsayilan(FIS), ETIKET], [FIS, ETIKET]]) expect(await acilinca(liste)).toMatchObject({ v: { effective: 'POS-80C', reopen: true }, fis: false });
    expect(await bildir([varsayilan(FIS), ETIKET])).toBe('POS-80C');
    expect(await gorunum()).not.toHaveProperty('reopen');
    expect(await fisCikar()).toBe(true);
  });

  it('seçilen yazıcı son bildirimde yokken listede tutulduysa varsayılan yapılmış sayılmaz', async () => {
    /** Kapı kapalıyken seçilen yazıcı önce görünür (`once`), son bildirimde (`sonra`) yoktur */
    const kayipken = async (secili: { Name: string }, once: unknown[], sonra: unknown[]) => {
      await profiliKur(ETIKETSIZ);
      await sec(secili.Name);
      await bildir(once);
      await birAn();
      expect(await bildir(sonra)).toBe(secili.Name);
      await profiliKur(MAGAZA);
      return { v: await gorunum(), b: await baglanti() };
    };
    const PAYLASIM = { ...AG_FIS, PortName: 'WSD-1' };
    const sonra = [FIS, varsayilan(ETIKET)];
    // Ağ adresi varsa fiş yalnız doğrudan gider, yoksa durur
    let r = await kayipken(AG_FIS, [AG_FIS, FIS, ETIKET], sonra);
    expect(r).toMatchObject({ v: { effective: 'KASA', reopen: true }, b: { receiptPrinter: true, receiptDirectOnly: true } });
    r = await kayipken(PAYLASIM, [PAYLASIM, FIS, ETIKET], sonra);
    expect(r).toMatchObject({ v: { effective: 'KASA', reopen: true }, b: { receiptPrinter: false } });
    // Tutulan satırda eski varsayılan işareti kalmış olabilir
    r = await kayipken(PAYLASIM, [varsayilan(PAYLASIM), FIS, ETIKET], sonra);
    expect(r).toMatchObject({ v: { effective: 'KASA', reopen: true }, b: { receiptPrinter: false } });
    // Etiket basımı açıkken gelen aynı bildirim de aynı sonucu verir
    await bildir(sonra);
    expect(await gorunum()).toMatchObject({ effective: 'KASA', reopen: true });
    // Varsayılan başka bir fiş yazıcısıysa iki durumda da etikete gitmez: not yok
    r = await kayipken(PAYLASIM, [PAYLASIM, FIS, ETIKET], [varsayilan(FIS), ETIKET]);
    expect(r.b.receiptPrinter).toBe(true);
    expect(r.v).not.toHaveProperty('reopen');
    // Son sırada ama gerçekten bildirildi ve varsayılan
    r = await kayipken(PAYLASIM, [FIS, ETIKET, PAYLASIM], [FIS, ETIKET, varsayilan(PAYLASIM)]);
    expect(r.b.receiptPrinter).toBe(true);
    expect(r.v).not.toHaveProperty('reopen');
    await sec(null);
  });

  it('seçim son bildirimden sonra değiştiyse söylenen bilinmez: pencere yeniden açılana dek fiş durur', async () => {
    expect(await acilinca([FIS, ETIKET], 'XP-420B', () => sec(null))).toMatchObject({ v: { effective: 'POS-80C', reopen: true }, fis: false });
    expect(await acilinca([FIS, varsayilan(ETIKET)], null, () => sec('POS-80C'))).toMatchObject({ v: { effective: 'POS-80C', reopen: true }, fis: false });
    // Kişi etiket yazıcısını seçtiyse uyarı yok
    expect((await acilinca([FIS, ETIKET], null, () => sec('XP-420B'))).v).not.toHaveProperty('reopen');
    await sec(null);
  });
});

describe('Fiş yazıcısı kartı', () => {
  // Değişkenle: sunucu tsconfig'i (jsx yok) .tsx'i çözmeye kalkmaz
  const yukle = async (yol: string) => (await import(/* @vite-ignore */ yol)) as Record<string, FC>;
  const yazici = (name: string, port = 'USB001') => ({ name, port, driver: null, isDefault: false, offline: false });
  async function kart(veri: object): Promise<string> {
    const { PrinterCard } = await yukle('../src/components/admin/PrinterCard');
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity } } });
    qc.setQueryData(['bootstrap'], h.boot);
    qc.setQueryData(['admin', 'yazici'], { reportedAt: 1_766_000_000_000, chosen: null, auto: true, ...veri });
    const html = renderToStaticMarkup(createElement(QueryClientProvider, { client: qc }, createElement(MemoryRouter, null, createElement(PrinterCard!))));
    qc.clear();
    return html;
  }
  const metin = (k: Parameters<typeof cevir>[1]) => cevir('tr', k);

  it('etiket yazıcısı işaretlenir; varsayılan hâlâ etiket yazıcısıysa ne yapılacağını söyler', async () => {
    const html = await kart({ effective: 'POS-80C', printers: [yazici('POS-80C'), yazici('XP-420B', 'USB002')], labelPrinters: ['XP-420B'], reopen: true });
    expect(html).toContain('USB002 · etiket yazıcısı');
    expect(html).toContain('Fişler için kasa penceresini kapatıp açın');
  });

  it('yalnız etiket yazıcısı varsa fiş yazıcısı yok denir, seçim istenmez', async () => {
    const html = await kart({ effective: null, printers: [yazici('XP-420B')], labelPrinters: ['XP-420B'] });
    expect(html).toContain(metin('ayarlar.yazici.yalnizEtiket'));
    expect(html).not.toContain(metin('ayarlar.yazici.birdenCok'));
  });

  it('etiket yazıcısı olmayan kasada kartta yeni söz yok', async () => {
    const tek = await kart({ effective: 'POS-80C', printers: [yazici('POS-80C')] });
    const cok = await kart({ effective: null, printers: [yazici('HP LaserJet'), yazici('Canon Ofis')] });
    const yok = await kart({ effective: null, printers: [] });
    for (const html of [tek, cok, yok]) for (const k of ['etiketYazicisi', 'yenidenAc', 'yalnizEtiket'] as const) expect(html).not.toContain(metin(`ayarlar.yazici.${k}`));
    expect(cok).toContain(metin('ayarlar.yazici.birdenCok'));
    expect(yok).toContain(metin('ayarlar.yazici.yok'));
  });
});
