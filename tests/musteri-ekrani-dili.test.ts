import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createElement, type FC, type ReactNode } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { cevir, en, etkinDiliKur, tr } from '@shared/dil';
import { paraAyarla } from '@shared/money';
import type { CustomerDisplaySettings, DisplayConfigDTO, DisplayStateDTO } from '@shared/types';
import { MAGAZA_PROFILI } from '../scripts/olcum/katalog';
import { useDil } from '../src/lib/dil';
import { type Harness, startApp } from './harness';
import { kaynakTr } from './kaynak-tr';

/**
 * Müşteri ekranı şubenin dilinde (KS17; KP-32/8, açık E): `GET /api/public/display-config` şubenin dilini yalnız Türkçe
 * değilken taşır (profilsiz kasanın yanıtında alan yok), ekranın kendisi (CustomerDisplayView) o dilde çizilir; cihazda
 * seçilen dil ekranı değiştirmez. Türkçe çizim eski sabit metinleri harfi harfine taşır. Mağaza satış ekranının İşlemler ›
 * Müşteri ekranı penceresi (MusteriEkraniPenceresi) kafedeki pencerenin mağaza sözüyle aynısıdır.
 *
 * Kafe yanıtlarının ve çiziminin önceki ağaçla bayt karşılaştırması ayrıca yapılır; tarayıcıda e2e/perakende.mjs
 * `musteriEkraniAkisi` (kasiyer Türkçe, ekran İngilizce; Kasa 2).
 */
const root = join(__dirname, '..');
const read = (p: string) => readFileSync(join(root, p), 'utf8');
// Bileşen yol değişkeniyle yüklenir: testlerin tsconfig'i JSX ve DOM tiplerini derlemez
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const load = (p: string): Promise<any> => import(/* @vite-ignore */ join(root, p));

vi.mock('../src/components/ui/Modal', () => ({
  Modal: ({ open = true, title, subtitle, children }: { open?: boolean; title?: ReactNode; subtitle?: ReactNode; children?: ReactNode }) =>
    open ? createElement('div', { role: 'dialog' }, createElement('h2', null, title), subtitle ? createElement('p', null, subtitle) : null, children) : null,
}));

const dilde = (dil: 'tr' | 'en') => {
  etkinDiliKur(dil);
  useDil.setState({ dil });
};
afterEach(() => {
  dilde('tr');
  paraAyarla(null);
});

const AYAR: CustomerDisplaySettings = { theme: 'porselen', welcomeTitle: '', welcomeSubtitle: '', thanksTitle: '', messages: [], qrUrl: 'https://example.com/a', qrLabel: '', showClock: false, showOptions: true };
const SIPARIS: DisplayStateDTO = {
  kind: 'order',
  at: 0,
  label: 'Sale #7',
  lines: [
    { name: 'Cotton Pillow', size: null, qty: 2, options: '', total: 398_000 },
    { name: 'Gift Wrap', size: null, qty: 1, options: '', total: 0 },
  ],
  discount: 20_000,
  service: 10_000,
  total: 388_000,
  paid: 0,
  due: 388_000,
};
const DURUMLAR: Record<string, DisplayStateDTO> = {
  karsilama: { kind: 'idle', at: 0 },
  bos: { ...SIPARIS, lines: [], discount: 0, service: 0, total: 0, due: 0 },
  siparis: SIPARIS,
  tek: { ...SIPARIS, lines: [SIPARIS.lines[0]!].map((l) => ({ ...l, qty: 1 })) },
  odeme: { ...SIPARIS, paid: 100_000, due: 288_000 },
  tesekkur: { kind: 'thanks', at: 0, total: 388_000 },
  numara: { kind: 'thanks', at: 0, total: 388_000, call: 'No 34' },
  masa: { kind: 'thanks', at: 0, total: 388_000, call: 'Masa 12' },
};

/** Ekranın eski sabit Türkçe metinleri (KS17 öncesi CustomerDisplayView): sözlüğün Türkçesi bunlarla harfi harfine aynı */
const ESKI: Record<string, string> = {
  'musteriEkrani.hosGeldiniz': 'Hoş geldiniz',
  'musteriEkrani.tesekkurler': 'Teşekkürler, afiyet olsun',
  'musteriEkrani.karekod': 'Karekod',
  'musteriEkrani.siparisiniz': 'Siparişiniz',
  'musteriEkrani.bosSiparis': 'Ürünler eklendikçe burada görünür',
  'musteriEkrani.ikram': 'İkram',
  'musteriEkrani.odemeAliniyor': 'Ödeme alınıyor',
  'musteriEkrani.hesapOzeti': 'Hesap özeti',
  'musteriEkrani.kalanTutar': 'Kalan tutar',
  'musteriEkrani.toplam': 'Toplam',
  'musteriEkrani.urunSayisi': '{sayi} ürün',
  'musteriEkrani.urunSayisiTek': '{sayi} ürün',
  'musteriEkrani.indirim': 'İndirim',
  'musteriEkrani.servis': 'Servis',
  'musteriEkrani.odenen': 'Ödenen',
  'musteriEkrani.odemeAlindi': 'Ödeme alındı',
  'musteriEkrani.numaraniz': 'Numaranız',
  'musteriEkrani.cagriEkraninda': 'Hazır olunca çağrı ekranında görünür',
  'musteriEkrani.masaniza': 'Masanıza getirilecek',
};

describe('sözlük', () => {
  it('ekranın metinleri: Türkçesi eski sabit metinle harfi harfine aynı, İngilizcesi var ve Türkçe harf taşımaz', () => {
    for (const [k, eski] of Object.entries(ESKI)) {
      expect(tr[k as keyof typeof tr], k).toBe(eski);
      const ing = en[k as keyof typeof en];
      expect(ing, k).toBeTruthy();
      expect(ing, k).not.toMatch(/[çğıöşüÇĞİÖŞÜ]/);
    }
    expect(cevir('en', 'musteriEkrani.urunSayisi', { sayi: 3 })).toBe('3 items');
    expect(cevir('en', 'musteriEkrani.urunSayisiTek', { sayi: 1 })).toBe('1 item');
  });

  it('mağaza penceresinin metinleri iki dilde; "adisyon" geçmez', () => {
    const anahtarlar = Object.keys(tr).filter((k) => k.startsWith('perakende.musteriEkrani'));
    expect(anahtarlar.sort()).toEqual(['perakende.musteriEkrani', 'perakende.musteriEkraniAc', 'perakende.musteriEkraniAcik', 'perakende.musteriEkraniAdres', 'perakende.musteriEkraniAlt', 'perakende.musteriEkraniIpucu', 'perakende.musteriEkraniYansit']);
    for (const k of anahtarlar) {
      expect(tr[k as keyof typeof tr], k).not.toMatch(/adisyon/i);
      expect(en[k as keyof typeof en], k).toBeTruthy();
      expect(en[k as keyof typeof en], k).not.toMatch(/[çğıöşüÇĞİÖŞÜ]/);
    }
    // Adres cümlenin içinde ayrı çizilir: yer tutucu iki dilde de bir kez
    for (const d of [tr, en]) expect(d['perakende.musteriEkraniAdres']!.split('{adres}')).toHaveLength(2);
  });
});

describe('ekranın çizimi (CustomerDisplayView)', () => {
  const ciz = async (state: DisplayStateDTO, dil?: 'tr' | 'en', config: CustomerDisplaySettings = AYAR) => {
    const { CustomerDisplayView } = (await load('src/components/display/CustomerDisplayView.tsx')) as { CustomerDisplayView: FC<Record<string, unknown>> };
    return renderToStaticMarkup(createElement(CustomerDisplayView, { state, config, businessName: 'Deneme', now: 0, ...(dil ? { dil } : {}) }));
  };

  it('Türkçe (dil verilmezse de): eski metinler; dil niteliği yok', async () => {
    const hepsi = (await Promise.all(Object.values(DURUMLAR).map((s) => ciz(s)))).join('\n');
    for (const metin of ['Hoş geldiniz', 'Teşekkürler, afiyet olsun', 'Siparişiniz', 'Ürünler eklendikçe burada görünür', 'İkram', 'Ödeme alınıyor', 'Hesap özeti', 'Kalan tutar', 'Toplam', '3 ürün', '1 ürün', 'İndirim', 'Servis', 'Ödenen', 'Ödeme alındı', 'Numaranız', 'Hazır olunca çağrı ekranında görünür', 'Masanıza getirilecek'])
      expect(hepsi, metin).toContain(`>${metin}<`);
    // Karekodun yazısı boşsa erişilebilir adı sözlükten
    expect(hepsi).toContain('"Karekod"');
    expect(hepsi).not.toContain(' lang=');
    // Açıkça Türkçe verilen çizim, dil verilmeyenle aynı
    for (const s of Object.values(DURUMLAR)) expect(await ciz(s, 'tr')).toBe(await ciz(s));
  });

  it('İngilizce: bütün metinler İngilizce, Türkçe metin kalmaz; cihazın dili ekranı değiştirmez', async () => {
    // Kasiyer cihazında Türkçe seçmiş: ekran yine şubenin dilinde
    dilde('tr');
    const hepsi = (await Promise.all(Object.values(DURUMLAR).map((s) => ciz(s, 'en')))).join('\n');
    for (const metin of ['Welcome', 'Thank you', 'Your order', 'Items appear here as they’re added', 'Free', 'Taking payment', 'Order summary', 'Balance due', 'Total', '3 items', '1 item', 'Discount', 'Service', 'Paid', 'Payment received', 'Your number', 'It appears on the call screen when it’s ready', 'We’ll bring it to your table'])
      expect(hepsi, metin).toContain(`>${metin}<`);
    expect(hepsi).toContain('"QR code"');
    for (const eski of new Set(Object.values(ESKI))) if (!eski.includes('{')) expect(hepsi, eski).not.toContain(`>${eski}<`);
    expect(hepsi).not.toContain('"Karekod"');
    expect(hepsi).not.toMatch(/\d ürün</);
    expect(hepsi).toContain(' lang="en"');
    // Cihaz İngilizce, şube Türkçe: ekran Türkçe
    dilde('en');
    expect(await ciz(DURUMLAR.siparis!, 'tr')).toContain('>Siparişiniz<');
    expect(await ciz(DURUMLAR.siparis!)).toContain('>Hesap özeti<');
  });

  it('işletmenin yazdığı karşılama ve teşekkür çevrilmez; yalnız boş bırakılan sözlükten gelir', async () => {
    const yazili = { ...AYAR, welcomeTitle: 'Karibu', thanksTitle: 'Asante sana', qrLabel: 'Scan me' };
    const karsilama = await ciz(DURUMLAR.karsilama!, 'en', yazili);
    expect(karsilama).toContain('>Karibu<');
    expect(karsilama).not.toContain('>Welcome<');
    expect(karsilama).toContain('Scan me');
    const tesekkur = await ciz(DURUMLAR.tesekkur!, 'en', yazili);
    expect(tesekkur).toContain('>Asante sana<');
    expect(tesekkur).not.toContain('>Thank you<');
  });

  it('sitesiz kasada (mağaza) L\'Affogato logosu yerine işletmenin adı; siteye bağlı kasada çizim eskisiyle aynı (M-K3)', async () => {
    const { CustomerDisplayView } = (await load('src/components/display/CustomerDisplayView.tsx')) as { CustomerDisplayView: FC<Record<string, unknown>> };
    const { LETTERS } = (await load('src/components/LafMark.tsx')) as { LETTERS: string };
    const cizim = (state: DisplayStateDTO, ek: Record<string, unknown> = {}) => renderToStaticMarkup(createElement(CustomerDisplayView, { state, config: AYAR, businessName: 'Madame Coco', now: 0, dil: 'en', ...ek }));
    for (const [ad, s] of Object.entries(DURUMLAR)) {
      const magaza = cizim(s, { logo: false });
      expect(magaza, ad).not.toContain(LETTERS);
      expect(magaza, ad).not.toMatch(/affogato/i);
      // Ad her görünümde bir kez (karşılamada ortada, satışta ve teşekkürde üstte)
      expect(magaza.match(/data-isletme-adi/g), ad).toHaveLength(1);
      expect(magaza, ad).toContain('>Madame Coco<');
      // Verilmezse L'Af logosu, bugünkü çizim
      expect(cizim(s), ad).toBe(cizim(s, { logo: true }));
      expect(cizim(s), ad).toContain(LETTERS);
      expect(cizim(s), ad).not.toContain('data-isletme-adi');
    }
    // Ad henüz bilinmiyorsa (ilk açılış) başkasının markası da adı da yok
    expect(cizim(DURUMLAR.karsilama!, { logo: false, businessName: '' })).not.toMatch(/data-isletme-adi|affogato/i);
    const sayfa = read('src/pages/CustomerDisplayPage.tsx');
    expect(sayfa).toContain('logo={!sitesiz}');
    expect(sayfa).toContain('{ ...ilkAyar(dil, !sitesiz), ...config.data,');
    expect(read('src/pages/admin/DisplayAdmin.tsx')).toContain('logo={!!boot.integrations.laffogatoUrl}');
  });

  it('ayar hiç gelmemişken: kafe bugünkü gibi; sitesiz kasada karşılama metni yok, yalnız işaret; İngilizcede Türkçe metin yok', async () => {
    const { CustomerDisplayView, DISPLAY_DEFAULTS, ilkAyar } = (await load('src/components/display/CustomerDisplayView.tsx')) as {
      CustomerDisplayView: FC<Record<string, unknown>>;
      DISPLAY_DEFAULTS: CustomerDisplaySettings;
      ilkAyar: (dil: 'tr' | 'en', siteBagli: boolean) => CustomerDisplaySettings;
    };
    expect(ilkAyar('tr', true)).toEqual(DISPLAY_DEFAULTS);
    const cizim = (state: DisplayStateDTO, dil: 'tr' | 'en', siteBagli: boolean, bekliyor = true) =>
      renderToStaticMarkup(createElement(CustomerDisplayView, { state, config: ilkAyar(dil, siteBagli), businessName: '', now: 0, dil, logo: siteBagli, ayarBekliyor: bekliyor }));
    // Siteye bağlı kafe: bayt bayt eski çizim
    expect(cizim(DURUMLAR.karsilama!, 'tr', true)).toBe(renderToStaticMarkup(createElement(CustomerDisplayView, { state: DURUMLAR.karsilama!, config: DISPLAY_DEFAULTS, businessName: '', now: 0, dil: 'tr', logo: true })));
    for (const dil of ['tr', 'en'] as const) {
      const bos = cizim(DURUMLAR.karsilama!, dil, false);
      expect(bos).toContain('data-karsilama="asilpos"');
      // Başlık boş da çizilmez (ekran okuyucu boş başlık okumasın)
      expect(bos).not.toMatch(/<h1|<p (?!data-asilpos-imza)/);
      for (const metin of ['Hoş geldiniz', 'Welcome', 'afiyet', 'damga', 'data-isletme-adi']) expect(bos, metin).not.toContain(metin);
      // Ayar geldi, ad yok: karşılama bugünkü gibi
      expect(cizim(DURUMLAR.karsilama!, dil, false, false)).toContain(dil === 'en' ? '>Welcome<' : '>Hoş geldiniz<');
      // Ayar okunamadı (hata), satış görünüyor: teşekkür mağazaya yakışan ve şubenin dilinde
      expect(cizim(DURUMLAR.tesekkur!, dil, false)).toContain(dil === 'en' ? '>Thank you<' : '>Bizi tercih ettiğiniz için teşekkürler<');
    }
    expect(cizim(DURUMLAR.karsilama!, 'en', true)).toContain('>Welcome<');
    expect(cizim(DURUMLAR.karsilama!, 'en', true)).not.toMatch(/[çğışÇĞİŞ]/);
    expect(read('src/pages/CustomerDisplayPage.tsx')).toContain('ayarBekliyor={!config.data}');
  });

  it('sayfa ayarın dilini, önizleme şubenin dilini verir; bileşende sabit Türkçe metin kalmadı', () => {
    const sayfa = read('src/pages/CustomerDisplayPage.tsx');
    expect(sayfa).toContain('const dil = !config.data ? varsayilanDil() : gecerliDil(config.data.dil) ? config.data.dil : VARSAYILAN_DIL;');
    expect(sayfa).toMatch(/<CustomerDisplayView [^>]*dil=\{dil\}/);
    expect(sayfa).not.toMatch(/useT\(|\bt\('/);
    const ayar = read('src/pages/admin/DisplayAdmin.tsx');
    expect(ayar).toContain('const subeDili = fisDili(boot.profil);');
    expect(ayar).toContain('images={images.map((g) => g.url)} dil={subeDili} />');
    const bilesen = read('src/components/display/CustomerDisplayView.tsx');
    // Cihazın diline bakan çeviri yok: yalnız verilen dille `cevir`
    expect(bilesen).not.toMatch(/useT\(|\bt\('|etkinDil/);
    const govde = bilesen.slice(bilesen.indexOf('export function CustomerDisplayView'));
    for (const eski of new Set(Object.values(ESKI))) if (!eski.includes('{')) expect(govde, eski).not.toMatch(new RegExp(`(>|'|label=")${eski}(<|'|")`));
  });
});

describe('mağaza satış ekranının penceresi (MusteriEkraniPenceresi)', () => {
  // Kasa bilgisayarının penceresi: localhost ile açılır, kasanın ağdaki adresi sunucudan gelir (lib/ag-adresi.ts)
  const ciz = async (code: string, open = true, url: string | null = 'http://10.0.0.5:4100') => {
    const sorgular = new QueryClient();
    sorgular.setQueryData(['ag', 'adres'], { url, degisim: null });
    const { MusteriEkraniPenceresi } = (await load('src/pages/order/perakende/MusteriEkraniPenceresi.tsx')) as { MusteriEkraniPenceresi: FC<Record<string, unknown>> };
    vi.stubGlobal('window', { location: { hostname: 'localhost', origin: 'http://localhost:4100' } });
    try {
      return renderToStaticMarkup(createElement(QueryClientProvider, { client: sorgular }, createElement(MusteriEkraniPenceresi, { open, onClose: () => {}, code, onCode: () => {} })));
    } finally {
      vi.unstubAllGlobals();
    }
  };

  it('kapalıyken: anahtar kapalı, ekran seçici yok; açıkken seçici ve seçili ekranın adresi', async () => {
    const kapali = await ciz('');
    expect(kapali).toContain('Müşteri ekranı');
    expect(kapali).toContain('Bu cihazdaki satışlar müşteri ekranına yansısın');
    expect(kapali).toContain('aria-checked="false"');
    expect(kapali).not.toContain('Hangi müşteri ekranı');
    expect(kapali).toContain('Ekranı yeni pencerede aç');
    expect(kapali).toMatch(/tarayıcıda <span[^>]*>http:\/\/10\.0\.0\.5:4100\/musteri-ekrani<\/span> adresini açın; personel girişi gerekmez/);
    expect(kapali, 'tablette açılmayan adres yazılmaz').not.toContain('localhost');
    expect(kapali).not.toMatch(/adisyon/i);
    const kasa = await ciz('kasa');
    expect(kasa).toContain('aria-checked="true"');
    expect(kasa).toContain('Hangi müşteri ekranı');
    expect(kasa).toContain('Kasa 2');
    expect(kasa).toMatch(/<span[^>]*>http:\/\/10\.0\.0\.5:4100\/musteri-ekrani<\/span>/);
    expect(await ciz('kasa-2')).toMatch(/<span[^>]*>http:\/\/10\.0\.0\.5:4100\/musteri-ekrani\?ekran=kasa-2<\/span>/);
    // Kasa ağda görünmüyorsa adres yerine nedeni
    const agsiz = await ciz('kasa', true, null);
    expect(agsiz).toContain(cevir('tr', 'musteriEkrani.agYok'));
    expect(agsiz).not.toContain('/musteri-ekrani');
    expect(await ciz('kasa', false)).toBe('');
  });

  it('İngilizce cihazda İngilizce', async () => {
    dilde('en');
    const html = await ciz('kasa-2');
    for (const metin of ['Customer display', 'Show this device’s sales on the customer display', 'Which customer display', 'Till 2', 'Open the display in a new window', 'no staff sign-in is needed']) expect(html, metin).toContain(metin);
    expect(html).not.toMatch(/[çğıöşüÇĞİÖŞÜ]/);
  });

  it('satış ekranı: İşlemler öğesi ödeme alana, uzaktan değilken; ekran bu ekranın durumundaki adla ve şubenin dilindeki adla yansır', () => {
    const satis = read('src/pages/order/perakende/PerakendeSatis.tsx');
    expect(satis).toContain("label: displayCode ? t('perakende.musteriEkraniAcik') : t('perakende.musteriEkrani'),");
    expect(satis).toContain('show: !REMOTE && odemeAlir,');
    expect(satis).toContain("<MusteriEkraniPenceresi open={pencere === 'ekran'} onClose={() => setPencere(null)} code={displayCode} onCode={setDisplayCode} />");
    expect(satis).toContain("order ? cevir(fisDili(boot.profil), 'perakende.no', { no: order.no }) : '', displayCode);");
    // Kafenin penceresi değişmedi; yansıtma da pencerenin değiştirdiği adla (adisyonda açılan ekran o adisyonda başlar)
    const kafe = kaynakTr(read('src/pages/order/OrderPage.tsx'));
    expect(kafe).toContain('useCustomerDisplay(boot, order, pending, displayLabel, displayCode);');
    expect(kafe).toContain('label="Bu cihazdaki adisyonlar müşteri ekranına yansısın"');
  });
});

describe('GET /api/public/display-config', () => {
  let h: Harness;
  beforeAll(async () => {
    h = await startApp();
  });
  afterAll(() => h.cleanup());

  it('profilsiz kasada dil alanı yok; İngilizce mağazada şubenin dili gelir, Türkçeye dönünce yine yok', async () => {
    const kafe = await h.ok<DisplayConfigDTO>('', 'GET', '/public/display-config');
    expect('dil' in kafe).toBe(false);
    expect('para' in kafe).toBe(false);
    expect(Object.keys(kafe).sort()).toEqual(['businessName', 'images', 'messages', 'qrLabel', 'qrUrl', 'showClock', 'showOptions', 'thanksTitle', 'theme', 'welcomeSubtitle', 'welcomeTitle']);

    const { profilHaber } = await import('../server/sync/panel-profil');
    expect(['uygulandi', 'ayni']).toContain(profilHaber(MAGAZA_PROFILI));
    const magaza = await h.ok<DisplayConfigDTO>('', 'GET', '/public/display-config');
    expect(magaza.dil).toBe('en');
    expect(magaza.para).toBeTruthy();

    expect(['uygulandi', 'ayni']).toContain(profilHaber({ ...MAGAZA_PROFILI, dil: 'tr' }));
    const turkce = await h.ok<DisplayConfigDTO>('', 'GET', '/public/display-config');
    expect('dil' in turkce).toBe(false);
    expect(turkce.para).toBeTruthy();
  });
});
