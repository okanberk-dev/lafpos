import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { createElement, type FC, type ReactNode } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router';
import type { Dil } from '@shared/dil';
import { type Role, ROLES } from '@shared/permissions';
import type { SubeProfili } from '@shared/profil';
import { formRolu, rolAcik, rolAnahtari, yeniKisiRolu } from '@shared/profil-ekranlari';
import type { DenemeStatusDTO, MeDTO, OrderDTO, ZSummary } from '@shared/types';
import { type Harness, PINS, startApp } from './harness';

/**
 * Mağazanın açılış provasında bulunan iki ekran: Yönetim › Personel'in yeni kişi çekmecesi ve Yönetim › Ayarlar ve yedek.
 * Kafede ikisi de, gün sonu sayımının satırları ve günün özeti de olduğu gibi kalır: beklenen dosya
 * (tests/fixtures/magaza-prova-kafe.golden.json) bu işten ÖNCEKİ kodla (0.103.0, 06ba68a2) üretildi; yalnız bilerek yeniden
 * üretilir: ASILPOS_GOLDEN=1 npx vitest run --project node tests/magaza-prova-ekran.test.ts
 */

// Ekran sunucuda çizilir: etkiler (veri gelince taslağın kurulması) çizim sırasında çalışır, çekmece yerinde çizilir
vi.mock('react', async (asil) => {
  const r = await asil<typeof import('react')>();
  const useEffect: typeof r.useEffect = (fn, deps) => {
    const onceki = r.useRef<readonly unknown[] | null>(null);
    if (onceki.current && deps && deps.every((x, i) => Object.is(x, onceki.current![i]))) return;
    onceki.current = deps ?? [];
    try {
      fn();
    } catch {
      // Tarayıcı isteyen etki (odak, kaydırma) burada çalışmaz
    }
  };
  return { ...r, useEffect, useLayoutEffect: useEffect };
});
vi.mock('react-dom', async (asil) => ({ ...(await asil<typeof import('react-dom')>()), createPortal: (x: ReactNode) => x }));

// zustand sunucuda çizimde ilk durumu verir (oturumsuz): ekran o anki oturumla çizilsin
vi.mock('../src/lib/auth', async (asil) => {
  const m = await asil<typeof import('../src/lib/auth')>();
  return { ...m, useAuth: Object.assign((sec: (s: ReturnType<typeof m.useAuth.getState>) => unknown) => sec(m.useAuth.getState()), m.useAuth) };
});

const DOSYA = new URL('./fixtures/magaza-prova-kafe.golden.json', import.meta.url);
const URET = process.env.ASILPOS_GOLDEN === '1';
const KE: SubeProfili = {
  v: 1,
  ulke: 'KE',
  isTuru: 'perakende',
  sektor: 'ev_yasam',
  paraBirimi: 'KES',
  yerel: 'en-KE',
  kesir: 0,
  dil: 'en',
  vergi: { varsayilan: 'B', kodlar: [{ kod: 'B', oran: 16 }, { kod: 'C', oran: 0 }, { kod: 'A', oran: 0, muaf: true }] },
  ozellikler: ['barkod', 'mobilpara', 'stok', 'iade'],
};
const { sektor: _, ...KE_ORTAK } = KE;
const KAFE_KE: SubeProfili = { ...KE_ORTAK, isTuru: 'kafe' };
const TR_MAGAZA: SubeProfili = { v: 1, ulke: 'TR', isTuru: 'perakende', sektor: 'ev_yasam', paraBirimi: 'TRY', yerel: 'tr-TR', kesir: 2, dil: 'tr', ozellikler: ['barkod', 'stok', 'iade'] };

// Değişkenle: sunucu tsconfig'i (jsx yok) .tsx'i çözmeye kalkmaz
const yukle = async (yol: string) => (await import(/* @vite-ignore */ yol)) as Record<string, FC<Record<string, unknown>>>;

let h: Harness;
let ozet: ZSummary;
beforeAll(async () => {
  h = await startApp();
  // Kafenin günü: kartla ve nakitle birer satış, birinde kalem iadesi
  await h.ok('kasa', 'POST', '/cash/day/open', { openingCash: 0 });
  const urun = h.boot.products.find((p) => p.name === 'Americano')!;
  const tur = (kind: string) => h.boot.paymentMethods.find((m) => m.kind === kind)!.id;
  for (const kind of ['kart', 'nakit']) {
    const o = await h.ok<OrderDTO>('kasa', 'POST', '/orders', { type: 'tezgah' });
    const s = await h.ok<OrderDTO>('kasa', 'POST', `/orders/${o.id}/items`, { items: [{ productId: urun.id, size: 'M', qty: 2 }] });
    await h.ok('kasa', 'POST', `/orders/${o.id}/payments`, { methodId: tur(kind), amount: s.total });
    if (kind === 'kart') await h.ok('mudur', 'POST', `/orders/${o.id}/refund-items`, { items: [{ itemId: s.items[0]!.id, qty: 1 }], reason: 'Test' });
  }
  ozet = (await h.ok<{ summary: ZSummary }>('patron', 'GET', '/cash/day')).summary;
  // Profil gün kapalıyken değişir
  await h.ok('mudur', 'POST', '/cash/day/close', { countedCash: ozet.expectedCash });
}, 60_000);
afterAll(() => {
  vi.unstubAllGlobals();
  h.cleanup();
});

async function profiliKur(p: SubeProfili | null) {
  if (!p) return;
  const { profilHaber } = await import('../server/sync/panel-profil');
  expect(['uygulandi', 'ayni']).toContain(profilHaber(p));
  for (const [kim, pin] of Object.entries(PINS)) await h.login(kim, pin);
}

/** Ekranda okunan her şey sırayla: yazılar, düğme ve alan adları, silik yazılar */
const okunan = (html: string): string[] =>
  [...html.matchAll(/(?:aria-label|placeholder|title)="([^"]+)"|>([^<]+)</g)].map((m) => (m[1] ?? m[2])!.replaceAll('&#x27;', "'").replaceAll('&quot;', '"').replaceAll('&amp;', '&'));

/** Önceki günlerin fişlerine karta yapılan iade (günün özetindeki bölüm) */
const iadesi = (amount: number): ZSummary['oncekiGunIadeleri'] => {
  const { methodId, name, zField } = ozet.payments.find((p) => p.zField === 'card')!;
  return { count: 1, total: amount, cash: 0, payments: [{ methodId, name, zField, kind: 'kart', channel: null, count: 1, amount }], kdv: [], docs: [] };
};

/** Kasanın bugünkü profiliyle ekranların çizimi */
async function ekranlar(dil: Dil, sayilan: ZSummary = ozet, methodCounts: Record<string, number> = {}) {
  const { useDil } = await import('../src/lib/dil');
  const { useAuth } = await import('../src/lib/auth');
  const { magazaSozunuKur } = await import('../src/lib/sunucu-metni');
  const { cevir, etkinDiliKur } = await import('@shared/dil');
  const { paraAyarla } = await import('@shared/money');
  const boot = await h.acilis<Record<string, unknown> & { profil?: SubeProfili }>('patron');
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const veri: [string[], string][] = [
    [['admin', 'settings'], '/admin/settings'],
    [['admin', 'deneme'], '/admin/deneme'],
    [['admin', 'roles'], '/admin/roles'],
    [['users', 'admin'], '/admin/users'],
  ];
  qc.setQueryData(['bootstrap'], boot);
  for (const [anahtar, yol] of veri) qc.setQueryData(anahtar, await h.ok('patron', 'GET', yol));
  useAuth.setState({ me: (await h.ok<MeDTO>('patron', 'GET', '/auth/me')), ready: true });
  useDil.setState({ dil });
  etkinDiliKur(dil);
  magazaSozunuKur(boot.profil?.isTuru === 'perakende');
  paraAyarla(boot.profil ?? null);
  const ciz = (C: FC<Record<string, unknown>>, adres: string, props: Record<string, unknown> = {}) =>
    renderToStaticMarkup(createElement(QueryClientProvider, { client: qc }, createElement(MemoryRouter, { initialEntries: [adres] }, createElement(C, props))));
  const [ayarlar, personel, roller, sayim, deneme, yazici, acikSatislar] = await Promise.all(['SettingsAdmin', 'UsersAdmin', 'RolesAdmin', '../cash/CashCount', '../../components/admin/DenemeCard', '../../components/admin/PrinterCard', '../cash/OpenChecks'].map((f) => yukle(`../src/pages/admin/${f}`)));
  vi.stubGlobal('document', { body: {}, documentElement: { lang: '' }, addEventListener: () => {}, removeEventListener: () => {} });
  try {
    const kisi = ciz(personel!.default!, '/yonetim/personel?kisi=yeni');
    // Çekmecenin ilk seçim kutusu rolündür: seçenekler ve seçili olan (seçilisi yoksa tarayıcı ilkini gösterir)
    const kutu = kisi.match(/<select[\s\S]*?<\/select>/)![0];
    // Yalnız mağazada: çekmecenin tamamı (yetkiler), rol ekranının tamamı, fiş yazıcısı kartı,
    // kişisi olmayan liste ve denemeyi bitirme penceresi (süren deneme ve yarım kalmış geçiş)
    const oteki: string[] = [];
    let kapatma: string[] = [];
    let korunan: string[][] = [];
    const korunanKart: string[][] = [];
    if (boot.profil?.isTuru === 'perakende') {
      // Çekmecenin tamamı; rol ekranında yalnız mağazanın rolleri (kafeden kalan kişilerin rolü adıyla listelenir)
      const cekmece = okunan(kisi.slice(kisi.indexOf('id="kisi-bilgi"')));
      expect(cekmece).toContain(cevir(dil, 'yetki.magaza.odeme.al'));
      const rolVerisi = qc.getQueryData<{ roles: { role: Role }[] }>(['admin', 'roles'])!;
      qc.setQueryData(['admin', 'roles'], { ...rolVerisi, roles: rolVerisi.roles.filter((r) => rolAcik(r.role, boot.profil)) });
      qc.setQueryData(['admin', 'yazici'], { reportedAt: null, printers: [], chosen: null, effective: null, auto: false });
      const acik = { id: 'x', no: 1, type: 'tezgah', label: 'Tezgâh', total: 100, paid: 0, items: 1, itemCount: 1, manual: null, openedAt: 0 };
      const kapat = { targets: [acik], blind: false, manualCount: 0, dil, magaza: true, onClose: () => {}, onIptal: async () => {}, onOdenmez: () => {} };
      oteki.push(...cekmece, ...okunan(ciz(roller!.default!, '/yonetim/roller')), ...okunan(ciz(yazici!.PrinterCard!, '/yonetim/ayarlar')));
      kapatma = okunan(ciz(acikSatislar!.BulkConfirm!, '/kasa', kapat));
      const kisiler = qc.getQueryData(['users', 'admin']);
      qc.setQueryData(['users', 'admin'], []);
      oteki.push(...okunan(ciz(personel!.default!, '/yonetim/personel')));
      qc.setQueryData(['users', 'admin'], kisiler);
      const durum = qc.getQueryData<DenemeStatusDTO>(['admin', 'deneme'])!;
      qc.setQueryData(['admin', 'acilis'], { gerekli: false });
      // Stoğu olmayan mağazanın penceresi (stok sayısı ve korunan stok alanları yok)
      const { stockProducts: _p, stockMovements: _h, ...stoksuzSayilar } = durum.counts;
      for (const ek of [{ finalizeOnly: false }, { finalizeOnly: true, deneme: false, realDays: 2 }]) {
        qc.setQueryData(['admin', 'deneme'], { ...durum, dayOpen: false, liveSince: null, samplePinUsers: durum.samplePinUsers.slice(0, 1), counts: stoksuzSayilar, bitirilemez: undefined, stokKorunur: undefined, stokSilinebilir: undefined, ...ek });
        oteki.push(...okunan(ciz(deneme!.DenemeCard!, '/yonetim/ayarlar')), ...okunan(ciz(deneme!.DenemeFinishLauncher!, '/yonetim/ayarlar', { onClose: () => {} })));
      }
      // Kasanın sunucusu stoğu koruyan yolu bilmiyorsa (`stokKorunur` yok), gün açıkken de: silme yok, yalnız neden
      for (const ek of [{ dayOpen: true }, { finalizeOnly: true, deneme: false, realDays: 2 }]) {
        qc.setQueryData(['admin', 'deneme'], { ...durum, liveSince: null, stokKorunur: undefined, stokSilinebilir: undefined, ...ek });
        korunan.push(okunan(ciz(deneme!.DenemeFinishLauncher!, '/yonetim/ayarlar', { onClose: () => {} })));
        korunanKart.push(okunan(ciz(deneme!.DenemeCard!, '/yonetim/ayarlar')));
      }
      qc.setQueryData(['admin', 'deneme'], durum);
    }
    return {
      ayarlar: okunan(ciz(ayarlar!.default!, '/yonetim/ayarlar')),
      kisi: okunan(kisi.slice(kisi.indexOf('id="kisi-bilgi"'), kisi.indexOf('aria-labelledby="kisi-yetki"'))),
      rol: { secili: kutu.match(/<option value="(\w+)" selected=""/)?.[1] ?? null, secenekler: [...kutu.matchAll(/<option value="(\w+)"[^>]*>([^<]+)</g)].map((m) => [m[1]!, m[2]!]) },
      roller: okunan(ciz(roller!.default!, '/yonetim/roller')).filter((x) => / · |varsayılana dön|reset to default/.test(x)),
      sayim: okunan(ciz(sayim!.SlipCounts!, '/kasa', { summary: sayilan, value: { countedCash: 0, banknotes: {}, methodCounts }, onChange: () => {} })),
      ...(oteki.length ? { oteki, kapatma, korunan, korunanKart } : {}),
    };
  } finally {
    vi.unstubAllGlobals();
  }
}

describe('kafe', () => {
  it('ayarlar, yeni kişi çekmecesi, roller, sayım satırları ve günün özeti olduğu gibi', async () => {
    const sabit = ({ payments, ...o }: ZSummary) => ({ ...o, byUser: o.byUser.length, payments: payments.map(({ methodId: _m, ...p }) => p) });
    const kimliksiz = (x: unknown) => JSON.parse(JSON.stringify(x).replace(/[0-9A-HJKMNP-TV-Z]{26}/g, 'KIMLIK')) as unknown;
    const cikan: Record<string, unknown> = { ozet: sabit(ozet), 'tr, tr': await ekranlar('tr'), 'tr, en': await ekranlar('en') };
    await profiliKur(KAFE_KE);
    cikan['ke, en'] = await ekranlar('en');
    const simdi = kimliksiz(cikan);
    if (URET) writeFileSync(DOSYA, `${JSON.stringify(simdi, null, 1)}\n`);
    expect(existsSync(DOSYA)).toBe(true);
    expect(simdi).toEqual(JSON.parse(readFileSync(DOSYA, 'utf8')));
  });
});

describe('mağaza', () => {
  // Kenya mağazası İngilizce, Türkiye mağazası Türkçe
  const KAFE_SOZU = { en: /\b(bill|menu|table|barista|waiter|kitchen|size|meal|tab|spilled|sent item|order number)s?\b/i, tr: /adisyon|menü|masa(?!üst)|barista|garson|mutfak|hesap fişi|boy ad|boylar|personel yemeği|dökül|gönderilmiş kalem|sipariş numarası/i } as const;
  const ROLLER = {
    en: [['patron', 'Owner'], ['mudur', 'Manager'], ['kasiyer', 'Cashier'], ['kurye', 'Courier']],
    tr: [['patron', 'Patron'], ['mudur', 'Müdür'], ['kasiyer', 'Kasiyer'], ['kurye', 'Kurye']],
  } as const;
  const BEKLENEN = {
    en: ['the receipt says “this is not a tax invoice” by itself', 'if a customer is linked to the sale, their name is printed on the receipt', 'not taken while a sale is open; the count is entered later', 'Sales, payments and ends of day during the trial are training', 'So far: 2 sales, 3 payments, 1 days', 'e.g. broken, damaged', 'e.g. staff use, owner’s account'],
    tr: ['fişe “mali değeri yoktur” kendiliğinden yazılır', 'satışa müşteri bağlıysa adı fişe yazılır', 'açık satış varsa alınmaz; sayım sonra Kasa föyünden girilir', 'Deneme sırasında açılan satışlar, ödemeler ve gün sonları eğitimdir', 'Şu ana kadar: 2 satış, 3 ödeme, 1 gün', 'ör. kırıldı, hasarlı', 'ör. personel kullanımı, patron hesabı'],
  } as const;
  const OTEKI = {
    en: ['Closing a sale or item as unpaid or waste (staff use, owner’s account, damaged item)', 'Taking payments and closing sales', 'receipt number in large print, items; says “this is not a tax invoice”', 'Deactivated people are listed here; their name stays on past sales', 'Products and prices, staff and roles, payment types, printers and all settings.', 'Real days (2) and their records. Products and prices, staff and roles, payment types, printers, customers'],
    tr: ['Satışı ya da kalemi ödenmez ve zayi kapatma (personel kullanımı, patron hesabı, hasarlı ürün)', 'Ödeme alma ve satış kapatma', 'Ödeme iptali, kapanmış satışı yeniden açma', 'fiş numarası büyük, kalemler; “mali değeri yoktur” yazar', 'Kapatılan kişi burada listelenir; geçmiş satışlarında adı kalır', 'Ürünler ve fiyatlar, personel ve roller, ödeme türleri, yazıcılar ve bütün ayarlar.', 'Ürünler ve fiyatlar, personel ve roller, ödeme türleri, yazıcılar, müşteriler'],
  } as const;

  for (const [dil, profil] of [['en', KE], ['tr', TR_MAGAZA]] as const) {
    it(`${profil.ulke}, ${dil}: yeni kişi kasiyerdir, kutuda görünen odur; kasiyerin adında bar yok; ayarlarda satış ve fiş yazar`, async () => {
      await profiliKur(profil);
      const degisimli = { ...ozet, payments: ozet.payments.map((p) => (p.zField === 'card' ? { ...p, count: 2, amount: 480_000, oncekiGunden: 30_000, oncekiGundenAdet: 1 } : p)), oncekiGunIadeleri: iadesi(30_000) };
      const e = await ekranlar(dil, degisimli);
      expect(e.rol).toEqual({ secili: 'kasiyer', secenekler: ROLLER[dil] });
      expect(e.roller.some((x) => x.startsWith(dil === 'en' ? 'Cashier · ' : 'Kasiyer · '))).toBe(true);
      // Neden listelerinin satırları kişinin yazdığı veridir (alt alta): ekranın sözü değil
      expect([...e.ayarlar, ...e.oteki!].filter((x) => !x.includes('\n') && KAFE_SOZU[dil].test(x))).toEqual([]);
      expect(e.roller.join()).not.toContain('Barista');
      for (const x of BEKLENEN[dil]) expect(e.ayarlar.some((y) => y.startsWith(x)), x).toBe(true);
      // Gün sonunda açık satışları kapatma penceresinin örneği de mağazanın
      expect(e.kapatma!.some((y) => y.includes(dil === 'en' ? '(staff use, owner’s account)' : '(personel kullanımı, patron hesabı)'))).toBe(true);
      // Korunan stok: başlık, "hiçbir şey silinmez", neden ve Kapat; bitirme düğmesi, PIN alanı ve silinecekler listesi yok
      const [baslik, gecis, alt, nedenBasligi, neden] =
        dil === 'en'
          ? ['Start live use', 'Finish the switch to live use', 'Nothing is deleted', 'The stock counts are protected', 'This version can’t keep the stock counts when trial data is deleted. Nothing was deleted. Wait for the new version.']
          : ['Gerçek kullanıma başla', 'Gerçek kullanıma geçişi tamamla', 'Hiçbir şey silinmez', 'Stok sayımları korunuyor', 'Bu sürüm deneme verisini silerken stok sayımlarını koruyamıyor. Hiçbir şey silinmedi. Yeni sürümü bekleyin.'];
      expect(e.korunan!.map((x) => x.filter((y, i) => x.indexOf(y) === i).sort())).toEqual([baslik, gecis].map((b) => [b, alt, nedenBasligi, neden, dil === 'en' ? 'Close' : 'Kapat'].sort()));
      // Kartlar da (süren deneme, yarım geçiş) aynı nedeni yazar: bitirmeye çağırmaz, silme sözü vermez. Stoğu korunmayan
      // mağazanın kartlarında ikisi de durur
      const cagri = dil === 'en' ? [/before opening the day/, /deletes the trial days/, /trial records are deleted/] : [/Gün açmadan önce/, /deneme günleri silinir/, /deneme kayıtları silinir/];
      for (const c of cagri) expect(e.oteki!.some((x) => c.test(x)), String(c)).toBe(true);
      expect(e.korunanKart).toHaveLength(2);
      for (const kart of e.korunanKart!) {
        expect(kart).toEqual(expect.arrayContaining([nedenBasligi, neden]));
        expect(kart.filter((x) => cagri.some((c) => c.test(x)))).toEqual([]);
      }
      for (const x of OTEKI[dil]) expect(e.oteki!.some((y) => y.includes(x)), x).toBe(true);
      expect(e.kapatma!.filter((x) => KAFE_SOZU[dil].test(x))).toEqual([]);
      if (dil === 'tr') expect(e.kapatma).toContain('1 açık satışı kapatmak istediğinize emin misiniz?');
      // Sayımda satır: beklenen 4.500, altında tek satır açıklama; ötekinde ve değişimsiz günde yok
      const metin = e.sayim.join('\n').replaceAll('\u00a0', ' ');
      expect(metin).toContain(dil === 'en' ? 'System KES 4,500 · transactions: 1\nKES 300 exchanged from an earlier day’s receipt is not counted here' : 'Sistem ₺4.500,00 · 1 işlem\nÖnceki günün fişinden değişimle geçen ₺300,00 burada sayılmaz');
      expect((await ekranlar(dil)).sayim.join('\n')).not.toMatch(/earlier day|Önceki gün/);
      // Karta geri verilen düşülür; geri verilen alınandan fazlaysa beklenen eksidir ve yazılacak kutu yoktur
      const sayim = async (amount: number, iade: number, methodCounts?: Record<string, number>) => {
        const kart = ozet.payments.find((p) => p.zField === 'card')!;
        const x = await ekranlar(dil, { ...ozet, payments: amount ? [{ ...kart, count: 1, amount }] : [], oncekiGunIadeleri: iadesi(iade) }, methodCounts);
        return x.sayim.join('\n').replaceAll('\u00a0', ' ');
      };
      const kutuAdi = dil === 'en' ? /slip amount/ : /slip tutarı/;
      const duz = await sayim(100_000, 20_000);
      expect(duz).toContain(dil === 'en' ? 'System KES 800 · transactions: 1\nKES 200 refunded on earlier days’ receipts is deducted' : 'Sistem ₺800,00 · 1 işlem\nÖnceki günlerin fişlerine geri verilen ₺200,00 düşüldü');
      expect(duz).toMatch(kutuAdi);
      const eksi = await sayim(0, 20_000);
      expect(eksi).toContain(dil === 'en' ? 'System −KES 200 · transactions: 0' : 'Sistem −₺200,00 · 0 işlem');
      expect(eksi).toContain(dil === 'en' ? 'More was refunded than taken; enter nothing here' : 'Geri verilen alınandan fazla; buraya tutar yazılmaz');
      expect(eksi).not.toMatch(kutuAdi);
      // Önceden yazılmış tutar düzeltilebilsin diye kutu durur
      expect(await sayim(0, 20_000, { [ozet.payments.find((p) => p.zField === 'card')!.methodId]: 500 })).toMatch(kutuAdi);
    });
  }

  it('formun rolü: seçilebilen ya da kişinin kayıtlı rolü; öbürü bu şubenin ilk rolüne iner, patrona inmez', () => {
    for (const p of [KE, TR_MAGAZA]) {
      expect(yeniKisiRolu(p)).toBe('kasiyer');
      expect(formRolu('garson', undefined, p)).toBe('kasiyer');
      expect(formRolu('garson', 'garson', p)).toBe('garson');
      expect(formRolu('mutfak', 'garson', p)).toBe('kasiyer');
      expect(rolAnahtari('kasiyer', p)).toBe('rol.magaza.kasiyer');
    }
    for (const p of [null, KAFE_KE]) {
      expect(yeniKisiRolu(p)).toBe('garson');
      for (const r of ROLES) expect([formRolu(r, undefined, p), rolAnahtari(r, p)]).toEqual([r, `rol.${r}`]);
    }
    // Her mağazada ilk rol seçilebilen roldür
    for (const p of [null, KE, KAFE_KE, TR_MAGAZA]) expect(rolAcik(yeniKisiRolu(p), p)).toBe(true);
  });

  it('formda seçili gelen rolle kayıt yazılır', async () => {
    const r = await h.call<{ role?: string }>('patron', 'POST', '/admin/users', { name: 'Deneme Kişi', role: yeniKisiRolu(TR_MAGAZA), color: '#0f766e', maxDiscountPct: 10, permGrant: [], permRevoke: [], active: true, pin: '7351' });
    expect(r.status).toBe(200);
  });
});
