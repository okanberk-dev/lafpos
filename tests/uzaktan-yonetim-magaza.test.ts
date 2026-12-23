import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createElement, type FC, type ReactNode } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { demoPanel } from '../api/_kontrol';
import { paraAyarla, paraBicimi } from '@shared/money';
import { bekleyenYerineGecerNotu, fiyatOzeti, type KontrolMenuPaneli, oranMetni, type PanelKalem, topluBekleyen, tuzlaMNotu } from '@shared/panel-fiyat';
import type { SubeProfili } from '@shared/profil';
import type { BootstrapDTO } from '@shared/types';
import { boyUyarisi, fiyatGirdisi, panelFiyatGirdisi } from '../src/pages/kontrol/yardimci';

/**
 * AsilPOS Uzaktan yönetiminde mağaza (KP-11/4; docs/09-KENYA-PERAKENDE.md KP-11): fiyat kutusunun ilk değeri ve okuması
 * kasanın para biçimiyle, panelin fiyat penceresi seçili ya da sütundaki şubenin parasıyla, etiketlerde o şubenin simgesi,
 * Kasa sekmesinde kafe kartları (servis modu, paket servis anahtarları, yerel ikizler) mağazada yok, boy uyarısının büyük
 * harfi kasanın ülkesinin kuralıyla, patron panelinin ödeme dağılımında yemek kartı satırı kapısıyla. Profil yokken
 * (Tuzla, Marina, "Tümü") hepsi bugünkü gibi. Veri uydurmadır
 */

// Pencereler kabukta portalla açılır (sunucu çiziminde portal yok): test pencerenin içini yerinde çizer
vi.mock('@/components/ui/Modal', () => ({
  Modal: ({ title, subtitle, children, footer }: { title: string; subtitle?: string; children: ReactNode; footer?: ReactNode }) =>
    createElement('div', { role: 'dialog', 'aria-label': title }, createElement('p', null, subtitle), children, footer),
}));

const NB = '\u00a0';
const KES = { paraBirimi: 'KES', yerel: 'en-KE', kesir: 0 } as const;
const KE_VERGI = { varsayilan: 'B', kodlar: [{ kod: 'B', oran: 16 }, { kod: 'C', oran: 0 }, { kod: 'A', oran: 0, muaf: true as const }] };
const KE_MAGAZA = { v: 1, ulke: 'KE', isTuru: 'perakende', sektor: 'ev_yasam', ...KES, dil: 'en', vergi: KE_VERGI, ozellikler: ['barkod'] } as unknown as SubeProfili;
const TR_MAGAZA = { v: 1, ulke: 'TR', isTuru: 'perakende', sektor: 'ev_yasam', paraBirimi: 'TRY', yerel: 'tr-TR', kesir: 2, dil: 'tr', ozellikler: [] } as unknown as SubeProfili;
/** Noktalı ondalıklı, kuruşlu para biçimi (yerelin ondalık ayracı "."): ilk değer virgülle yazılırsa yanlış okunurdu */
const NOKTALI = paraBicimi({ paraBirimi: 'KES', yerel: 'en-KE', kesir: 2 });
const kes = paraBicimi(KES);
const tr = paraBicimi(null);

const root = join(__dirname, '..');
const read = (f: string) => readFileSync(join(root, f), 'utf8');
/** Bileşen kabuğun takma adlarıyla yazılı (tsconfig.app.json): adresiyle yüklenir (tests/uzaktan-tek-sube.test.ts gibi) */
const yukle = async <T,>(yol: string) => (await import(/* @vite-ignore */ yol)) as T;
/** Etiketler arasındaki metin, "|" ile ayrılmış (bölünmez boşluk korunur) */
const duz = (html: string) => html.replace(/<[^>]+>/g, '|').replace(/\|+/g, '|');

function ciz(node: ReturnType<typeof createElement>, boot: Partial<BootstrapDTO> = {}): string {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: Infinity, enabled: false } } });
  qc.setQueryData(['bootstrap'], boot);
  const html = renderToStaticMarkup(createElement(QueryClientProvider, { client: qc }, node));
  qc.clear();
  return html;
}

afterEach(() => void paraAyarla(null));

// ─── Fiyat kutusunun ilk değeri ve okuması ────────────────────────────────────────────────────────────────────

describe('fiyat kutusunun ilk değeri yerelin ondalık ayracıyla (fiyatGirdisi)', () => {
  it('Türk lirasında bugünkü yazım (bayt bayt): virgüllü, binliksiz', () => {
    for (const p of [undefined, tr]) {
      expect([45_050, 45_000, 12_345_678, 5, 0, null].map((k) => fiyatGirdisi(k, p))).toEqual(['450,5', '450', '123456,78', '0,05', '0', '']);
    }
  });

  it('noktalı ondalıklı para biriminde ilk değer noktalı ve aynı biçimle aynı tutara okunur', () => {
    expect(fiyatGirdisi(45_050, NOKTALI)).toBe('450.5');
    expect(fiyatGirdisi(12_345_678, NOKTALI)).toBe('123456.78');
    for (const k of [45_050, 12_345_678, 5, 100, 99]) expect(NOKTALI.parse(fiyatGirdisi(k, NOKTALI))).toBe(k);
  });

  it('tam şilinde ondalık yok; verilmezse ekranın (seçili kasanın) biçimi', () => {
    expect(fiyatGirdisi(526_000, kes)).toBe('5260');
    paraAyarla({ paraBirimi: 'KES', yerel: 'en-KE', kesir: 2 });
    expect(fiyatGirdisi(45_050)).toBe('450.5');
  });
});

describe('panelin fiyat penceresinin denetimi şubenin parasıyla (panelFiyatGirdisi)', () => {
  it('şilinli şubede "5,000" beş bin şilin; sınır metni şilinle', () => {
    expect(panelFiyatGirdisi({ m: '5,000', l: '', tek: true }, kes)).toEqual({ ok: true, m: 500_000, l: null });
    expect(panelFiyatGirdisi({ m: 'KES 5,260', l: '6,000', tek: false }, kes)).toEqual({ ok: true, m: 526_000, l: 600_000 });
    expect(panelFiyatGirdisi({ m: '0.4', l: '', tek: true }, kes)).toEqual({ ok: false, alan: 'm', metin: 'Fiyatı yazın (ör. 75)' });
    expect(panelFiyatGirdisi({ m: '5260', l: '0', tek: false }, kes)).toEqual({ ok: false, alan: 'l', metin: 'L fiyatını yazın (ör. 100)' });
    expect(panelFiyatGirdisi({ m: '0,5', l: '', tek: true }, NOKTALI)).toEqual({ ok: false, alan: 'm', metin: `Fiyat en az KES${NB}1.00` });
  });

  it('Türk lirasında bugünkü okuma ve metinler (bayt bayt)', () => {
    expect(panelFiyatGirdisi({ m: '5,000', l: '', tek: true }, tr)).toEqual({ ok: true, m: 500, l: null });
    expect(panelFiyatGirdisi({ m: '215', l: '260,50', tek: false }, tr)).toEqual({ ok: true, m: 21_500, l: 26_050 });
    expect(panelFiyatGirdisi({ m: '', l: '', tek: true }, tr)).toEqual({ ok: false, alan: 'm', metin: 'Fiyatı yazın (ör. 75)' });
    expect(panelFiyatGirdisi({ m: '0,5', l: '', tek: true }, tr)).toEqual({ ok: false, alan: 'm', metin: 'Fiyat en az 1 ₺' });
    expect(panelFiyatGirdisi({ m: '215', l: '', tek: false }, tr)).toEqual({ ok: false, alan: 'l', metin: 'L fiyatını yazın (ör. 100)' });
    expect(panelFiyatGirdisi({ m: '215', l: '0,5', tek: false }, tr)).toEqual({ ok: false, alan: 'l', metin: 'L fiyatı en az 1 ₺' });
  });
});

// ─── Panelin fiyat penceresi (src/pages/kontrol/FiyatPenceresi.tsx) ─────────────────────────────────────────────

describe('panelin fiyat penceresi şubenin parasıyla yazar ve okur', () => {
  const kalem = (o: Partial<PanelKalem>): PanelKalem => ({ id: 'r184', siteMenuId: null, ad: 'Kikoy Throw', kaynak: 'panel', tekBoy: true, fiyat: { priceMinor: 550_000, priceMinorL: 0 }, kendi: true, bekleyen: [], surum: '0123456789ab', can: true, zamanli: 'Bu ürünün fiyatı hemen geçerli olur', ...o });
  const menu = (subeAdi: string, kalemler: PanelKalem[]): KontrolMenuPaneli => ({ ok: true, sube: subeAdi.toLowerCase(), subeAdi, home: false, now: new Date(0).toISOString(), isaret: null, kasa: null, yarin0500: new Date(0).toISOString(), yarin0500Etiket: 'Yarın 05:00', kalemler });
  type Props = Record<string, unknown>;
  let FiyatPenceresi: FC<Props>;
  beforeAll(async () => {
    ({ FiyatPenceresi } = await yukle<{ FiyatPenceresi: FC<Props> }>('../src/pages/kontrol/FiyatPenceresi'));
  });
  const ortak = (urun: Props, k: PanelKalem, subeAdi: string) => ({ urun, kalem: k, menu: menu(subeAdi, [k]), duzenleyici: 'panel', siteBagli: false, kasaAcik: true, hedef: undefined, panelSube: null, sahip: true, onClose: () => undefined });

  it('verilen para (Şubeler yan yana: sütunun şubesi) etiketi, ilk değeri ve tutarları o biçimle yazar; ₺ yok', () => {
    const k = kalem({ fiyat: { priceMinor: 550_000, priceMinorL: 0 } });
    const html = ciz(createElement(FiyatPenceresi, { ...ortak({ ad: 'Kikoy Throw', fiyat: 526_000, fiyatL: null }, k, 'Nairobi'), para: kes }));
    const metin = duz(html);
    expect(metin).toContain('|Fiyat (KES)|');
    expect(html).toContain('value="5500"');
    expect(metin).toContain(`|KES${NB}5,260|`);
    expect(metin).toContain(`|Panelde şu an|KES${NB}5,500 |`);
    expect(html).not.toContain('₺');
  });

  it('bekleyen fiyatın notları da o biçimle: "anı gelince yerine geçer" notunda ₺ yok', () => {
    const k = kalem({ bekleyen: [{ effectiveFrom: '2099-01-02T02:00:00Z', priceMinor: 600_000, priceMinorL: 0, kim: 'Örnek' }] });
    const html = ciz(createElement(FiyatPenceresi, { ...ortak({ ad: 'Kikoy Throw', fiyat: 526_000, fiyatL: null }, k, 'Nairobi'), para: kes }));
    const metin = duz(html);
    expect(metin).toContain(`KES${NB}6,000`);
    expect(metin).toMatch(/Bekleyen [^|]*fiyatı \(KES\u00a06,000\) anı gelince/);
    expect(html).not.toContain('₺');
  });

  it('para verilmezse ekranın biçimi (seçili şube): şilinli kasa seçiliyken şilin', () => {
    paraAyarla(KES);
    const html = ciz(createElement(FiyatPenceresi, ortak({ ad: 'Kikoy Throw', fiyat: 526_000, fiyatL: null }, kalem({}), 'Nairobi')));
    expect(duz(html)).toContain('|Fiyat (KES)|');
    expect(html).not.toContain('₺');
  });

  it('Türk lirasında bugünkü çizim: "Fiyat (₺)", "M fiyatı (₺)", virgüllü ilk değer', () => {
    const tek = ciz(createElement(FiyatPenceresi, ortak({ ad: 'Matcha Latte', fiyat: 21_500, fiyatL: null }, kalem({ ad: 'Matcha Latte', fiyat: { priceMinor: 21_550, priceMinorL: 0 } }), 'Tuzla')));
    expect(duz(tek)).toContain('|Fiyat (₺)|');
    expect(tek).toContain('value="215,5"');
    expect(duz(tek)).toContain('|215 ₺|');
    const iki = ciz(createElement(FiyatPenceresi, ortak({ ad: 'Latte', fiyat: 12_000, fiyatL: 15_000 }, kalem({ ad: 'Latte', tekBoy: false, fiyat: { priceMinor: 12_000, priceMinorL: 15_000 } }), 'Tuzla')));
    expect(duz(iki)).toContain('|M fiyatı (₺)|');
    expect(duz(iki)).toContain('|L fiyatı (₺)|');
    expect(iki).toContain('value="150"');
  });
});

// ─── Bekleyen fiyatın notları (shared/panel-fiyat.ts) ────────────────────────────────────────────────────────────

describe('bekleyen fiyatın ve ana şubenin notları şubenin parasıyla; Türk lirasında bugünkü metin', () => {
  const b = [
    { effectiveFrom: '2030-01-02T02:00:00Z', priceMinor: 600_050 },
    { effectiveFrom: '2030-01-05T02:00:00Z', priceMinor: null },
  ];
  const now = Date.parse('2030-01-01T00:00:00Z');
  const bKes = [{ effectiveFrom: '2030-01-02T02:00:00Z', priceMinor: 600_000 }];
  const tuzla = { home: true, siteli: true, hemen: false, set: { priceMinorL: 30_000 }, an: 'Yarın 05:00' };

  it('Türk lirasında (para verilmeden ya da Türk lirasıyla) metinler bayt bayt bugünkü', () => {
    const beklenen = [
      'Satır M fiyatını da 215,50 ₺ olarak taşır: Yarın 05:00 M yeniden 215,50 ₺ olur. Arada M’yi değiştirecekseniz M’yi de burada yazın',
      'Bekleyen 2 Oca 05:00 fiyatı (6.000,50 ₺) anı gelince bu fiyatın yerine geçer; istemiyorsanız önce onu iptal edin',
      { engel: null, not: 'Bekleyen fiyat var (2 Oca 05:00: 6.000,50 ₺): anı gelince bu yeni fiyatın yerine geçer' },
      { engel: 'Bu andan önce bekleyen fiyatı var (2 Oca 05:00: 6.000,50 ₺): o andaki fiyat önizlemedekinden farklı olur; kendi penceresinden değiştirin', not: null },
      { engel: null, not: 'Sonra bekleyen fiyat var (2 Oca 05:00: 6.000,50 ₺): anı gelince bunun yerine geçer' },
      { engel: 'Bu andan önce bekleyen fiyatı var (2 Oca 05:00: ana şubenin fiyatına dönüş): o andaki fiyat önizlemedekinden farklı olur; kendi penceresinden değiştirin', not: null },
    ];
    for (const para of [undefined, tr]) {
      expect([
        tuzlaMNotu({ ...tuzla, m: 21_550 }, para),
        bekleyenYerineGecerNotu(b, now, para),
        topluBekleyen(b, null, now, para),
        topluBekleyen(b, '2030-01-03T02:00:00Z', now, para),
        topluBekleyen(b, '2030-01-01T12:00:00Z', now, para),
        topluBekleyen([{ effectiveFrom: '2030-01-02T02:00:00Z', priceMinor: null }], '2030-01-03T02:00:00Z', now, para),
      ]).toEqual(beklenen);
    }
  });

  it('şilinli şubede tutarlar şilinle, ₺ yok', () => {
    const notlar = [
      tuzlaMNotu({ ...tuzla, m: 550_000 }, kes),
      bekleyenYerineGecerNotu(bKes, now, kes),
      ...Object.values(topluBekleyen(bKes, null, now, kes)),
      ...Object.values(topluBekleyen(bKes, '2030-01-03T02:00:00Z', now, kes)),
      ...Object.values(topluBekleyen(bKes, '2030-01-01T12:00:00Z', now, kes)),
    ].filter((x): x is string => x != null);
    expect(notlar).toHaveLength(5);
    for (const n of notlar) expect(n).not.toContain('₺');
    expect(notlar[0]).toBe(`Satır M fiyatını da KES${NB}5,500 olarak taşır: Yarın 05:00 M yeniden KES${NB}5,500 olur. Arada M’yi değiştirecekseniz M’yi de burada yazın`);
    expect(notlar[1]).toBe(`Bekleyen 2 Oca 05:00 fiyatı (KES${NB}6,000) anı gelince bu fiyatın yerine geçer; istemiyorsanız önce onu iptal edin`);
    expect(notlar[2]).toBe(`Bekleyen fiyat var (2 Oca 05:00: KES${NB}6,000): anı gelince bu yeni fiyatın yerine geçer`);
  });

  it('İngilizce ekranda ana şubenin M notu İngilizce, an iki yazımıyla da', () => {
    expect(tuzlaMNotu({ ...tuzla, m: 21_550, an: 'Tomorrow 05:00 (2 Jan)' }, tr, 'en')).toBe('This also carries the M price at 215,50 ₺: when it takes effect Tomorrow 05:00 (2 Jan), M goes back to 215,50 ₺. If you’ll change M before then, enter the M price here too');
    expect(tuzlaMNotu({ ...tuzla, m: 550_000, an: 'from 2 Jan 05:00' }, kes, 'en')).toBe(`This also carries the M price at KES${NB}5,500: when it takes effect from 2 Jan 05:00, M goes back to KES${NB}5,500. If you’ll change M before then, enter the M price here too`);
    expect(tuzlaMNotu({ ...tuzla, home: false, m: 21_550 }, tr, 'en')).toBeNull();
  });

  it('değişim yüzdesinin ondalığı şubenin sayı biçiminde; Türk lirasında bugünkü', () => {
    for (const para of [undefined, tr]) expect([0.125, -0.4, 0].map((o) => oranMetni(o, para))).toEqual(['+12,5 %', '−40 %', '0 %']);
    expect([0.125, -0.4, 0].map((o) => oranMetni(o, kes))).toEqual(['+12.5 %', '−40 %', '0 %']);
    const ozet = { sube: 'Westlands', ad: 'Kikoy', onceki: { priceMinor: 120_000, priceMinorL: null }, yeni: { m: 135_000, l: null }, tek: true, gecerlilik: 'Now' };
    expect(fiyatOzeti({ ...ozet, para: kes, dil: 'en' })).toContain('(+12.5 %)');
    expect(fiyatOzeti({ ...ozet, para: tr })).toContain('(+12,5 %)');
    // Pencerelerde yüzde hep şubenin parasıyla yazılır
    for (const f of ['FiyatPenceresi.tsx', 'TopluPenceresi.tsx', 'YerelFiyatPenceresi.tsx']) {
      const cagrilar = read(`src/pages/kontrol/${f}`).match(/oranMetni\([^()]*\)/g) ?? [];
      expect(cagrilar.length, f).toBeGreaterThan(0);
      for (const c of cagrilar) expect(c, f).toMatch(/, para\)$/);
    }
  });

  it('pencereler kendi paralarını notlara geçirir', () => {
    expect(read('src/pages/kontrol/FiyatPenceresi.tsx')).toMatch(/tuzlaMNotu\(\{[^}]*\}, para, dil\)/);
    expect(read('src/pages/kontrol/FiyatPenceresi.tsx')).toContain('bekleyenYerineGecerNotu(bekleyenler, now, para, dil)');
    expect(read('src/pages/kontrol/TopluPenceresi.tsx')).toContain('topluBekleyen(u.kalem.bekleyen, effectiveFrom, Date.now(), para, dil)');
  });
});

// ─── Ürün formları ve öteki etiketler ──────────────────────────────────────────────────────────────────────────

describe('ürün formlarının, toplu pencerenin ve açılış nakdinin etiketleri şubenin parasıyla', () => {
  it('kaynakta elle "₺" yok: etiketler biçimleyicinin simgesinden (Türk lirasında "₺", şilinde "KES")', () => {
    for (const f of ['FiyatPenceresi.tsx', 'MenuDuzeni.tsx', 'KasaGunAyarlari.tsx', 'TopluPenceresi.tsx']) {
      const kod = read(`src/pages/kontrol/${f}`).replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:'"`\\])\/\/.*$/gm, '$1');
      expect([f, kod.includes('₺')]).toEqual([f, false]);
    }
  });

  it('toplu pencerenin yuvarlaması: Türk lirasında bugünkü üç seçenek; tam şilinde kuruşlu seçenek yok', async () => {
    const { yuvarlamaSecenekleri } = await yukle<{ yuvarlamaSecenekleri: (p: typeof tr) => { value: string; label: string }[] }>('../src/pages/kontrol/TopluPenceresi');
    expect(yuvarlamaSecenekleri(tr)).toEqual([
      { value: '100', label: 'Tam lira' },
      { value: '500', label: '5 ₺' },
      { value: '1', label: 'Kuruşlu' },
    ]);
    expect(yuvarlamaSecenekleri(kes)).toEqual([
      { value: '100', label: 'Tam şilin' },
      { value: '500', label: `KES${NB}5` },
    ]);
  });
});

// ─── Boy uyarısı ───────────────────────────────────────────────────────────────────────────────────────────────

describe('boy uyarısının satış adı kasanın ülkesinin büyük harfiyle (boyUyarisi)', () => {
  const pillow = { ad: 'Pillow', fiyatL: null, posName: null };
  it('Kenya kasasında "PILLOW"; L kaldırılınca da', () => {
    const u = boyUyarisi(pillow, { fiyatL: 200_000 }, 'KE');
    expect(u).toBe('Büyük boy eklenince Asil yönetim panelinde satış adı “PILLOW MEDIUM” / “PILLOW LARGE” olur (şimdi “PILLOW”); reçeteyi panelde yeniden bağlayın');
    expect(boyUyarisi({ ...pillow, fiyatL: 200_000 }, { fiyatL: null, ad: 'Silk Pillow' }, 'KE')).toBe('Büyük boy kaldırılınca Asil yönetim panelinde satış adı “PILLOW” olur (şimdi “PILLOW MEDIUM” / “PILLOW LARGE”); reçeteyi panelde yeniden bağlayın');
  });

  it('Türkiye kasasında ve ülke bilinmezken bugünkü gibi (bayt bayt)', () => {
    const bugun = 'Büyük boy eklenince Asil yönetim panelinde satış adı “PİLLOW MEDIUM” / “PİLLOW LARGE” olur (şimdi “PİLLOW”); reçeteyi panelde yeniden bağlayın';
    expect(boyUyarisi(pillow, { fiyatL: 200_000 })).toBe(bugun);
    expect(boyUyarisi(pillow, { fiyatL: 200_000 }, 'TR')).toBe(bugun);
    expect(boyUyarisi(pillow, { fiyatL: undefined })).toBeNull();
  });

  it('ürün penceresi ülkeyi seçili kasanın profilinden verir', () => {
    expect(read('src/pages/kontrol/MenuDuzeni.tsx')).toMatch(/boyUyarisi\(urun, r\.veri, useProfil\(\)\?\.ulke\)|boyUyarisi\(urun, r\.veri, ulke(, t)?\)/);
  });
});

// ─── Kasa sekmesi (src/pages/kontrol/KasaSekmesi.tsx) ──────────────────────────────────────────────────────────

describe('Kasa sekmesi mağazada kafe kartlarını göstermez (profil kapıları)', () => {
  type Props = Record<string, unknown>;
  let KasaSekmesi: FC<Props>;
  beforeAll(async () => {
    ({ KasaSekmesi } = await yukle<{ KasaSekmesi: FC<Props> }>('../src/pages/kontrol/KasaSekmesi'));
  });
  const now = Date.parse('2026-12-16T09:00:00Z');
  const sekme = (profil?: SubeProfili) => {
    const panel = { ...demoPanel(now), demo: false };
    const props = { panel, durum: panel.durum, genel: null, neden: () => null, bekleyen: new Map(), uygulanan: new Map(), gonder: async () => ({}), geriAl: async () => [], dukkan: 'Nairobi' };
    const boot = { integrations: { laffogatoUrl: null, panel: { sube: 'nairobi' } } } as unknown as Partial<BootstrapDTO>;
    return duz(ciz(createElement(KasaSekmesi, props), profil ? { ...boot, profil } : boot));
  };

  it('profilsiz kasada bugünkü kartlar: servis modu ve paket servis anahtarları', () => {
    const m = sekme();
    expect(m).toContain('|Servis modu|');
    expect(m).toContain('|Paket servis anahtarları|');
    expect(m).toContain('|Gün sonu ve güncelleme|');
  });

  it('mağazada (Kenya ya da Türkiye) servis modu ve paket servis anahtarları yok; gün sonu ve açılış nakdi kalır', () => {
    for (const p of [KE_MAGAZA, TR_MAGAZA]) {
      const m = sekme(p);
      expect(m).not.toContain('|Servis modu|');
      expect(m).not.toContain('|Paket servis anahtarları|');
      expect(m).toContain('|Gün sonu ve güncelleme|');
      expect(m).toContain('|Açılış nakdi|');
    }
  });
});

// ─── Patron panelinin ödeme dağılımı (src/pages/patron/KeelPanel.tsx) ──────────────────────────────────────────

describe('ödeme dağılımında yemek kartı yalnız kapısı açıkken (yemekKarti)', () => {
  type Props = Record<string, unknown>;
  let PaymentGaugeCard: FC<Props>;
  beforeAll(async () => {
    ({ PaymentGaugeCard } = await yukle<{ PaymentGaugeCard: FC<Props> }>('../src/pages/patron/KeelPanel'));
  });
  const odemeler = [
    { name: 'Nakit', zField: 'cash', amount: 60_000, count: 3 },
    { name: 'Kart', zField: 'card', amount: 30_000, count: 2 },
    { name: 'M-Pesa', zField: 'other', amount: 10_000, count: 1 },
  ];

  it('kapı açıkken (varsayılan) bugünkü dört satır, yemek kartı "yok"', () => {
    const m = duz(renderToStaticMarkup(createElement(PaymentGaugeCard, { payments: odemeler })));
    expect(m).toContain('|Yemek kartı|yok|');
    expect(duz(renderToStaticMarkup(createElement(PaymentGaugeCard, { payments: odemeler, yemekKarti: true })))).toBe(m);
  });

  it('kapı kapalıyken satır yok; adıyla yemek kartı sayılan ödeme Diğer’e girer (toplam aynı)', () => {
    const m = duz(renderToStaticMarkup(createElement(PaymentGaugeCard, { payments: [...odemeler, { name: 'Ticket Restaurant', amount: 5_000, count: 1 }], yemekKarti: false })));
    expect(m).not.toContain('Yemek kartı');
    expect(m).toMatch(/\|Diğer\|[^|]*15[^|]*\|/);
  });

  it('patron paneli kapıyı şubenin profilinden verir', () => {
    expect(read('src/pages/patron/PatronPage.tsx')).toMatch(/<PaymentGaugeCard payments=\{d\.payments\} yemekKarti=\{yemekKarti\} \/>/);
    expect(read('src/pages/patron/PatronPage.tsx')).toContain("const yemekKarti = useKapi('yemekKarti');");
  });
});
