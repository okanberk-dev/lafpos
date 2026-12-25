import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it } from 'vitest';
import { cevir, type DilAnahtari, en, etkinDiliKur, tr } from '@shared/dil';
import { MENU_KIPLERI, menuKaynagiMetni } from '@shared/panel-menu';
import { PANEL_PLATFORMLARI, panelDurumMetni, SINAMA_SONUCLARI } from '@shared/platform-panel';
import { AUTO_SKIP_PREFIX } from '@shared/platforms';
import { MENU_GECIS_ADLARI } from '@shared/terimler';
import { fmtDateTime } from '@shared/time';
import { MAGAZA_PROFILI } from '../scripts/olcum/katalog';
import { printerSetupStep, type WinPrinter } from '../server/lib/yazici';
import { pushErrorText } from '../server/sync/lafmaliyet';
import { cakismaDenetimi, type KodCakismasi, magazaUyarisi, panelMagazaOku } from '../server/sync/panel-magaza';
import { anomaliMetni } from '../src/lib/anomali-metni';
import { ApiError, errorMessage, hataCevirisi } from '../src/lib/api';
import { tarihSaat } from '../src/lib/rapor-bicim';
import { magazaAnahtari, magazaSozunuKur, sunucuCevirisi, sunucuMetni } from '../src/lib/sunucu-metni';
import { terimsiz } from './dil-terimleri';
import { turkceKaynak } from './turkce-kaynak';

/**
 * Yönetimin kalan ekranları ekranın dilinde: Site ve Asil paneli, Yazarkasa POS, Paket platformları, Masa planı, Seçenekler,
 * Mal girişi, Müşteri ekranı; bu ekranların gösterdiği sunucu metinleri ve hataları (docs/10-DIL.md). Yanıt ve kayıt
 * değişmez, Türkçe ekran eskisinin aynısı
 */
const TURKCE_HARF = /[çğıöşüÇĞİÖŞÜ]/;
// Ekran bileşenleri sunucu yapılandırmasında derlenmez: çalışırken yüklenir
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const load = (p: string): Promise<any> => import(/* @vite-ignore */ join(__dirname, '..', p));
const ONEKLER = ['entegre.', 'musteriEkraniAyar.', 'masaPlani.', 'secenek.', 'malGirisi.', 'paketPlatform.', 'yazarkasa.', 'genel.kurulum.'];
const anahtarlar = (Object.keys(tr) as DilAnahtari[]).filter((k) => ONEKLER.some((o) => k.startsWith(o)));
const yt = (x: string) => [...x.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();

afterEach(() => {
  etkinDiliKur('tr');
  magazaSozunuKur(false);
});

describe('sözlük', () => {
  it('her anahtarın İngilizcesi var; özgün terimler dışında Türkçe harf yok, yer tutucular aynı', () => {
    expect(anahtarlar.length).toBeGreaterThan(600);
    for (const k of anahtarlar) {
      expect(en[k], k).toBeDefined();
      expect(terimsiz(en[k]!), k).not.toMatch(TURKCE_HARF);
      expect(yt(en[k]!), k).toEqual(yt(tr[k]));
    }
  });

  it('ekranların ortak adları: Türkçesi paylaşılan sabitlerle aynı, menünün kaynağı iki dilde', () => {
    expect([tr['kontrol.menuAdi.dene'], tr['kontrol.menuAdi.gec'], tr['kontrol.menuAdi.geri'], tr['entegre.gecis.baslik']]).toEqual([MENU_GECIS_ADLARI.dene, MENU_GECIS_ADLARI.gec, MENU_GECIS_ADLARI.geri, MENU_GECIS_ADLARI.baslik]);
    expect(menuKaynagiMetni('karma', true)).toBe('laffogato.net ve Asil yönetim paneli (geçiş dönemi)');
    for (const kip of MENU_KIPLERI) for (const site of [true, false]) expect(menuKaynagiMetni(kip, site, 'en')).not.toMatch(TURKCE_HARF);
  });

  it('kaynak okuyucu sözlükteki metni yerine koyar', () => {
    expect(turkceKaynak('src/pages/admin/DisplayAdmin.tsx')).toContain('<Card title="Önizleme"');
  });
});

describe('sunucunun metinleri', () => {
  it('panelden gelen paket bilgilerinin durumu: her platform, kip ve sonuç çevrilir', () => {
    for (const p of PANEL_PLATFORMLARI)
      for (const mod of ['kapali', 'deneme', 'canli'] as const)
        for (const sonuc of [...SINAMA_SONUCLARI, 'elle'] as const)
          for (const otomatik of [true, false]) {
            const { metin } = panelDurumMetni(p, mod, sonuc, otomatik);
            const c = sunucuCevirisi('en', metin);
            expect(c, metin).not.toBeNull();
            expect(c, metin).not.toMatch(TURKCE_HARF);
            expect(sunucuMetni('tr', metin)).toBe(metin);
          }
  });

  it('mağaza bilgilerinin uyarısı: nedenler ve çakışmalar tek tek çevrilir, ürün adı ve kod olduğu gibi', () => {
    const uzun = 'x'.repeat(41);
    const { bozuk } = panelMagazaOku({ barcode: 5, sku: uzun, grup: uzun, nitelikler: 'bozuk', birim: 'galon', listPriceMinor: -1 }, 10_000);
    expect(bozuk.length).toBe(6);
    const nedenler = [...bozuk, ...panelMagazaOku({ sku: 5, grup: 5, listPriceMinor: 5000 }, 10_000).bozuk];
    for (const n of nedenler) {
      expect(sunucuCevirisi('en', n), n).not.toBeNull();
      expect(sunucuMetni('en', n), n).not.toMatch(TURKCE_HARF);
    }
    const uyari = magazaUyarisi(nedenler.slice(0, 5).map((neden, i) => ({ id: String(i), ad: `Pillow ${i}`, neden })), [])!;
    const c = sunucuMetni('en', uyari);
    expect(c).not.toMatch(TURKCE_HARF);
    expect(c).toContain('Pillow 0: ');
    const cakisma = (['barkod', 'stok kodu'] as const).flatMap((alan) => [null, 'gizli', 'kaldirildi'].map((yer) => ({ extId: '1', ad: 'Towel', alan, deger: '600123', sahip: 'Bath Towel', sahipId: 'p1', yer }))) as unknown as KodCakismasi[];
    for (const l of [cakisma.slice(0, 3), cakisma.slice(3)]) {
      const m = sunucuMetni('en', magazaUyarisi([], l)!);
      expect(m).not.toMatch(TURKCE_HARF);
      expect(m).toContain('Towel: ');
      expect(m).toContain('on “Bath Towel”, hidden on the till');
    }
    // Denetim kaydı veridir: çevrilmez
    expect(cakismaDenetimi(cakisma)).toMatch(/^Asil yönetim panelinden gelen 6 barkod/);
  });

  it('"Kurulumu yap"ın yazıcı adımı: yazıcının adı kalır, seçimi ve sayısı çevrilir', () => {
    const y = (name: string) => ({ name, port: 'USB001', offline: false, isDefault: false }) as unknown as WinPrinter;
    const adimlar = [printerSetupStep([], null), printerSetupStep([y('POS-80')], null), printerSetupStep([y('POS-80'), y('Epson')], 'Epson'), printerSetupStep([y('Epson'), y('Brother')], null)];
    for (const a of adimlar) {
      expect(sunucuMetni('en', a.detail), a.detail).not.toBe(a.detail);
      expect(sunucuMetni('en', a.detail), a.detail).not.toMatch(TURKCE_HARF);
    }
    expect(sunucuMetni('en', adimlar[2]!.detail)).toBe('Epson · chosen · printers on this computer: 2');
  });

  it('platformun ağ ve ret nedenleri: bilinen parça çevrilir, sistemin iletisi kalır', () => {
    expect(sunucuMetni('en', 'kimlik reddedildi: invalid client')).toBe('the login details were refused: invalid client');
    expect(sunucuMetni('en', 'sipariş zaten onaylanmış (Getir 12)')).toBe('the order is already accepted (Getir 12)');
    expect(sunucuMetni('en', 'Getir yoklanamadı: bağlantı kurulamadı')).not.toMatch(TURKCE_HARF);
  });

  it('boş kalan ek parça metni eşleşmekten düşürmez', () => {
    const dolu = cevir('tr', 'sunucu.panelMenu.geriDonus', { urun: 4, ek: cevir('tr', 'sunucu.panelMenu.geriDonusEski', { eskiSite: 2 }) });
    const bos = cevir('tr', 'sunucu.panelMenu.geriDonus', { urun: 4, ek: '' });
    for (const x of [dolu, bos]) expect(sunucuMetni('en', x), x).not.toMatch(TURKCE_HARF);
  });

  /** Çevrilir, Türkçe harf kalmaz, Türkçede aynı */
  const cevrilir = (metin: string): string => {
    const c = sunucuMetni('en', metin);
    expect(c, metin).not.toBe(metin);
    expect(terimsiz(c), metin).not.toMatch(TURKCE_HARF);
    expect(sunucuMetni('tr', metin)).toBe(metin);
    return c;
  };

  it('gün sonunun 409 yanıtı: panelde kayıtlı Z cümlesi de çevrilir', () => {
    const govde = { z: { zNo: 13 } };
    expect(cevrilir(pushErrorText(409, { zNo: 12 }, govde))).toContain('The Asil admin panel already has Z 12 for this day; the one sent was Z 13. It isn’t');
    expect(cevrilir(pushErrorText(409, {}, govde))).toMatch(/HTTP 409\. It isn’t/);
    for (const durum of [400, 422]) cevrilir(pushErrorText(durum, {}, govde));
  });

  it('Bağlantı bilgileri: kurulumun hatası, Merkez uyarısı ve buluttan çekimin hatası', async () => {
    const son = '. Asil yönetim paneli › Şubeler’den yeni indirme bağlantısı alın';
    // Panelin kurulum yanıtındaki nedenler (docs/03-ENTEGRASYON.md §4b) ve kasanın kendi nedeni
    for (const neden of ['Kurulum kodu geçersiz', 'Kurulum kodu bulunamadı', 'Bu kurulum bağlantısı kullanılmış', 'Bu kurulum bağlantısı yenisiyle değiştirildi', 'Kurulum bağlantısının süresi dolmuş', 'Şube kapatıldı; bu kurulum bağlantısı geçersiz', 'Şube bulunamadı']) cevrilir(neden + son);
    expect(cevrilir('Asil yönetim paneline ulaşılamadı (fetch failed); internet gelince yeniden denenir')).toContain('(fetch failed)');
    cevrilir('Asil yönetim paneli yanıtı anlaşılmadı (HTTP 500); yeniden denenecek');
    expect(cevrilir('Şube kimliği kilitli (tuzla); marina yapılmadı')).toBe('The branch ID is locked (tuzla); it wasn’t changed to marina');
    for (const neden of ['en az 32 karakter olmalı', 'ortak anahtarla (ASILPOS_CLOUD_SECRET) aynı olamaz', 'ASILPOS_CLOUD_SECRET_B ile aynı olamaz']) expect(cevrilir(`Şube anahtarı geçersiz (ASILPOS_CLOUD_SECRET_A ${neden})`)).toMatch(/\(ASILPOS_CLOUD_SECRET_A (must|can’t) be/);
    const { cloudLine } = await load('src/pages/admin/ConnectionsAdmin.tsx');
    const satir = cloudLine([], { uzaktan: true, sube: 'moda', at: null, ok: false, error: 'Uzaktan’a ulaşılamadı' }, 'en');
    expect(satir).toContain(en['sunucu.platformAnahtar.ulasilamadi']);
    expect(satir).not.toMatch(TURKCE_HARF);
    const sayfa = readFileSync(join(__dirname, '../src/pages/admin/ConnectionsAdmin.tsx'), 'utf8');
    expect(sayfa).toContain('sunucuMetni(dil, d.hata)');
    expect(sayfa).toContain('{sunucuMetni(dil, k.merkezUyarisi)}');
  });

  it('yazarkasa: bankanın gün sonu (nedeni "; " taşısa da) ve kablolu Token’ın yaptığı ayarlar, bağlantı adıyla', () => {
    const neden = tr['sunucu.pavoSaglayici.ozetYok'];
    expect(neden).toContain('; ');
    expect(cevrilir(`Cihaz gün sonu: ${neden}`)).toBe(`Device end of day: ${en['sunucu.pavoSaglayici.ozetYok']}`);
    expect(sunucuMetni('en', 'Cihaz gün sonu: DEVICE BUSY')).toBe('Device end of day: DEVICE BUSY');
    const adlar = { kapali: 'yazarkasa.saglayici.kapali', simulator: 'yazarkasa.saglayici.egitim', tokenx: 'yazarkasa.saglayici.bulut' } as const;
    for (const [id, ad] of Object.entries(adlar)) expect(cevrilir(`bağlantı ${id} → Token kablolu`)).toBe(`connection: ${en[ad]} → ${en['yazarkasa.saglayici.kablo']}`);
    const hepsi = cevrilir('bağlantı pavo → Token kablolu; KDV → kısım %10→1, %20→2; yemek kartı 1 uygulama eşlendi');
    expect(hepsi).toBe('connection: Pavo → Token over cable; VAT → department: %10→1, %20→2; meal card apps matched: 1');
    expect(cevrilir('KDV → kısım %10→1; yemek kartı 3 uygulama eşlendi')).toContain('meal card apps matched: 3');
    expect(readFileSync(join(__dirname, '../src/pages/admin/OkcAdmin.tsx'), 'utf8')).toContain("sunucuMetni(dil, r.applied.join('; '))");
  });

  it('paket platformunun ve site kuyruğunun son hatası', () => {
    expect(cevrilir(`${AUTO_SKIP_PREFIX}: adisyon ₺120,00, platformun tutarı ₺100,00`)).toContain('the bill is ₺120,00, the platform’s amount is ₺100,00');
    expect(cevrilir('Yemeksepeti: yeniden onay gönderilemedi (bağlantı kurulamadı)')).toMatch(/^Yemeksepeti: /);
    cevrilir('Yemeksepeti: kasada iptal edilen sipariş platforma bildirilemedi (bağlantı kurulamadı)');
    cevrilir('Yemeksepeti iptal etti ama adisyon kapatılamadı: Paid');
    cevrilir('Yemeksepeti iptal etti; kasada elle kapatıldı');
    for (const m of ['Site Satışta bilgisini reddetti (HTTP 400)', 'Site Satışta bilgisini alamadı: HTTP 500', 'Site masa kodlarını reddetti (HTTP 400)', 'Site masa kodlarını alamadı: HTTP 500', "Site masa kodlarını reddetti: bir kod sitede başka şubenin masası (T1). Sitenin panelinde Masalar › masa › Düzenle › Şube'den düzeltip yeniden gönderin", 'Bu ürün bu şubenin menüsünde değil; Asil yönetim panelinden eklenir; kasada da kapatıldı']) cevrilir(m);
  });

  it('"Menüyü yenile"nin sonucu: her cümle ve eşitlemenin uyarısı', async () => {
    const { menuYenileMetni } = await load('src/lib/menuYenile.ts');
    const uyari = 'Satışta ve fiyat bilgisi alınamadı, ürünlerin Satışta durumu ve fiyatı değişmedi: HTTP 500';
    const satirlar = [
      { metin: 'Menü yenilendi: 1 değişiklik.' },
      { metin: 'Menü yenilendi; değişiklik yok. Site menüsü alınamadı.' },
      { metin: `Menü yenilendi: 3 değişiklik. Asil yönetim panelinden menü alınamadı. ${uyari}`, site: { durum: 'uygulandi', uyari } },
    ];
    for (const r of satirlar) {
      expect(menuYenileMetni(r, 'tr')).toBe(r.metin);
      expect(menuYenileMetni(r, 'en')).not.toMatch(TURKCE_HARF);
    }
    expect(menuYenileMetni(satirlar[0]!, 'en')).toBe('Menu refreshed; changes: 1.');
    expect(menuYenileMetni(satirlar[2]!, 'en')).toMatch(/^Menu refreshed; changes: 3\. The menu couldn’t be fetched from the Asil admin panel\. .+: HTTP 500$/);
  });

  it('alan farkı satırı: parçaları ayrı ayrı', () => {
    const satir = ['fiyat kasada ₺100,00, panelde ₺120,00', 'ad kasada “Çay”, panelde “Demleme Çay”'];
    const c = sunucuMetni('en', satir.join('; '));
    expect(c.split('; ')).toHaveLength(2);
    expect(c).not.toMatch(/kasada|panelde/);
    expect(c).toContain('“Demleme Çay”');
  });
});

describe('hata iletileri', () => {
  const hata = (code: string, metin: string, ek: Record<string, unknown> = {}) => new ApiError(409, metin, code, { code, error: metin, ...ek });

  it('kodu olmayan hatanın iletisi de çevrilir', () => {
    const e = new ApiError(409, 'Açık adisyonu olan masa kaldırılamaz', null, { error: 'Açık adisyonu olan masa kaldırılamaz' });
    expect(errorMessage(e, 'en')).toBe('A table with an open bill can’t be removed');
    expect(errorMessage(e, 'tr')).toBe('Açık adisyonu olan masa kaldırılamaz');
  });

  it('bilinen ileti koddan önce gelir; bilinmeyen iletide kodun genel karşılığı; Türkçede sunucunun iletisi', () => {
    const anahtar: DilAnahtari = 'sunucu.panelMenu.gec.gunAcik';
    for (const kod of ['okc_busy', 'hic_olmayan_kod']) {
      expect(errorMessage(hata(kod, tr[anahtar]), 'en')).toBe(en[anahtar]);
      expect(errorMessage(hata(kod, tr[anahtar]), 'tr')).toBe(tr[anahtar]);
    }
    expect(errorMessage(hata('okc_busy', 'Bilinmeyen yeni bir ileti'), 'en')).toBe(en['hata.okc_busy' as DilAnahtari]);
    expect(errorMessage(hata('hic_olmayan_kod', 'Bilinmeyen yeni bir ileti'), 'en')).toBe('Bilinmeyen yeni bir ileti');
  });
});

describe('günün dikkat isteyen satırları', () => {
  it('cümle, kısa tarih ve yüzde ekranın dilinde; Türkçede aynı', () => {
    const satirlar = ['İptal oranı yüksek', 'Bugün %4,5; son 4 haftanın aynı günü ortalaması %1,2', 'Z 12 (2 Kas Pzt) sayılmadan kapandı', 'Z 12 (30 Ağu Paz) gün sonunda ₺50,00 eksik', 'Bugün 3 kez', 'Bugün 2 kalem'];
    for (const s of satirlar) {
      expect(anomaliMetni('tr', s)).toBe(s);
      expect(anomaliMetni('en', s), s).not.toMatch(TURKCE_HARF);
    }
    expect(anomaliMetni('en', satirlar[1]!)).toContain('4.5%');
    expect(anomaliMetni('en', satirlar[2]!)).toContain('(Mon, 2 Nov)');
    expect(anomaliMetni('en', satirlar[3]!)).toBe('₺50,00 short at the end of day of Z 12 (Sun, 30 Aug)');
  });
});

describe('mağazanın sözü', () => {
  const magazada = (Object.keys(tr) as DilAnahtari[]).filter((k) => k.startsWith('magaza.'));

  it('`magaza.<anahtar>`: Türkçesi anahtarınkinin aynısı, İngilizcesinde menü ve adisyon sözü yok', () => {
    expect(magazada.length).toBeGreaterThan(30);
    for (const k of magazada) {
      const asil = k.slice('magaza.'.length) as DilAnahtari;
      // Alanın örnek metni ayrı: örnekteki ürün Türkçe mağazada da mağaza ürünü (docs/10-DIL.md §5)
      if (k !== 'magaza.urunler.form.panelAdiOrnek') expect(tr[k], k).toBe(tr[asil]);
      expect(yt(en[k]!), k).toEqual(yt(tr[k]));
      expect(en[k], k).not.toMatch(TURKCE_HARF);
      expect(en[k], k).not.toMatch(/\b(menu|bill|table|syrup)s?\b/i);
      expect(magazaAnahtari(asil, true)).toBe(k);
      expect(magazaAnahtari(asil, false)).toBe(asil);
    }
  });

  it('Asil yönetim paneli ekranı, bulut hataları ve dikkat isteyenler listesi mağazada kendi sözüyle; kafede aynı', () => {
    expect(anomaliMetni('en', 'Kapanmış adisyon açıldı', true)).toBe('Closed sale reopened');
    expect(anomaliMetni('en', 'Kapanmış adisyon açıldı')).toBe('Closed bill reopened');
    expect(anomaliMetni('tr', 'Kapanmış adisyon açıldı', true)).toBe('Kapanmış adisyon açıldı');
    expect(sunucuMetni('en', tr['sunucu.panelMenu.ulasilamadi'], true)).toBe(en['magaza.sunucu.panelMenu.ulasilamadi']);
    const sayfa = readFileSync(join(__dirname, '../src/pages/admin/IntegrationAdmin.tsx'), 'utf8');
    for (const ad of ['export default function IntegrationAdmin()', 'function PanelMenuCard(', 'function PanelGecisi(']) expect(sayfa.slice(sayfa.indexOf(ad), sayfa.indexOf(ad) + 400), ad).toContain('const t = useMagazaT();');
  });

  it('Müşteri ekranı: siteye bağlı olmayan kasada adresin örneği yansız ve ekranın dilinde; karekodun açıklaması mağazanın sözüyle', () => {
    const sayfa = readFileSync(join(__dirname, '../src/pages/admin/DisplayAdmin.tsx'), 'utf8');
    expect(sayfa).toContain("placeholder={siteBagli ? 'https://laffogato.net' : dil === 'tr' ? 'https://ornek.com' : 'https://example.com'}");
    expect(sayfa.slice(sayfa.indexOf('export default function DisplayAdmin()'))).toContain('const t = useMagazaT();');
    expect(en[magazaAnahtari('musteriEkraniAyar.qr.aciklama', true)]).toBe('App, website or Instagram: an address starting with http or https; not drawn if empty');
  });

  it('menünün kaynağı ve sürüm denetimlerinin menüyü anan her metninin mağazadaki hâli var', () => {
    const anan = (Object.keys(tr) as DilAnahtari[]).filter((k) => /^sunucu\.(panelMenu|surum|guncelleme|siteMenu|senkron)\./.test(k) && /\b(menu|bill|table)s?\b/i.test(en[k]!));
    expect(anan.length).toBeGreaterThan(40);
    expect(anan.filter((k) => magazaAnahtari(k, true) === k)).toEqual([]);
  });

  it('satış ekranının "Ürünleri yenile"si: sonuç ve 30 saniye sınırının iletisi İngilizce ve ürün sözüyle', async () => {
    const { menuYenileMetni } = await load('src/lib/menuYenile.ts');
    magazaSozunuKur(true);
    expect(menuYenileMetni({ metin: 'Menü yenilendi: 2 değişiklik.' }, 'en')).toBe('Products refreshed; changes: 2.');
    expect(menuYenileMetni({ metin: 'Menü yenilendi; değişiklik yok. Asil yönetim panelinden menü alınamadı.' }, 'en')).toBe('Products refreshed; no changes. The products couldn’t be fetched from the Asil admin panel.');
    expect(hataCevirisi('menu_yenile_sik', 429, {}, 'en', 'Menü az önce yenilendi; 12 saniye sonra yeniden deneyin')).toBe('Products were refreshed a moment ago; try again in 12 s');
    expect(menuYenileMetni({ metin: 'Menü yenilendi: 2 değişiklik.' }, 'tr')).toBe('Menü yenilendi: 2 değişiklik.');
    const ekran = readFileSync(join(__dirname, '../src/pages/order/perakende/PerakendeSatis.tsx'), 'utf8');
    expect(ekran).toContain('const yenilenir = !REMOTE && !!boot.integrations.menuYenile;');
    expect(ekran).toContain("run: () => void menuyuYenile(qc), show: yenilenir }");
  });

  it('bayrak verilmeyen her yer şubenin sözünü kullanır: durum satırı, hata bildirimi, sürüm listesi; kafede ve Türkçede aynı', async () => {
    const zaten = tr['sunucu.panelMenu.gec.zaten'];
    const hata = new ApiError(409, zaten, 'panel_menu', { code: 'panel_menu', error: zaten });
    const { DenetimListesi } = await load('src/components/admin/SurumSecimi.tsx');
    const { SabitDil } = await load('src/lib/dil.ts');
    const liste = () => renderToStaticMarkup(createElement(SabitDil, { dil: 'en' }, createElement(DenetimListesi, { denetimler: [{ kod: 'kip', ad: tr['sunucu.surum.ad.kip'], tamam: false, mesaj: tr['sunucu.surum.kipYok'] }] }))).replaceAll('&quot;', '"');
    etkinDiliKur('en');
    expect(errorMessage(hata)).toBe(en['sunucu.panelMenu.gec.zaten']);
    expect(liste()).toContain('Menu source');
    magazaSozunuKur(true);
    expect(errorMessage(hata)).toBe('The product source is already the Asil admin panel');
    expect(sunucuMetni('en', tr['sunucu.panelMenu.rapor.kaldirilmis'])).toBe(en['magaza.sunucu.panelMenu.rapor.kaldirilmis']);
    expect(liste()).toContain('Product source');
    expect(liste()).toContain(en['magaza.kontrol.menuAdi.geri']);
    expect(liste()).not.toMatch(/\bmenu\b/i);
    expect(errorMessage(hata, 'tr')).toBe(zaten);
    expect(sunucuMetni('tr', zaten)).toBe(zaten);
  });

  it('şubenin sözü açılış verisinin profilinden: mağazada açılır, kafenin verisiyle kapanır', async () => {
    const { acilisiTamamla } = await load('src/lib/boot.ts');
    const { etkinMagaza } = await load('src/lib/sunucu-metni.ts');
    await acilisiTamamla({ products: [], profil: MAGAZA_PROFILI });
    expect(etkinMagaza()).toBe(true);
    await acilisiTamamla({ products: [] });
    expect(etkinMagaza()).toBe(false);
  });
});

describe('aynı şeyin tek adı', () => {
  it('Kurulum modunun nedeni bölümü ve örnek PIN’i öteki metinler gibi adlandırır', () => {
    expect(en['sunucu.panel.kurulum']).toContain(`(Admin › ${en['yonetim.bolum.ayarlar.ad']} › ${en['ayarlar.kurulum.ad']})`);
    expect((Object.keys(en) as DilAnahtari[]).filter((k) => /example PIN|Admin › Settings(?! and backup)/i.test(en[k]!))).toEqual([]);
  });

  it('kablolu Token her yerde yazarkasa ekranındaki adıyla', () => {
    const ad = en['yazarkasa.saglayici.kablo']!;
    expect([en['genel.kurulum.metin.token'], en['genel.kurulum.metin.tokenModel']]).toEqual([`${ad} set up`, `${ad} set up · {model}`]);
    expect((Object.keys(en) as DilAnahtari[]).filter((k) => /cabled token/i.test(en[k]!))).toEqual([]);
  });

  it('Müşteri ekranının kurulum adımı satış ekranındaki anahtarın adını anar (kafede adisyon, mağazada satış)', () => {
    // Kafenin anahtarı src/pages/order/OrderPage.tsx'te; İngilizcesi "bills" sözüyle
    expect(tr['musteriEkraniAyar.kurulum.yansit']).toContain('“Bu cihazdaki adisyonlar müşteri ekranına yansısın”');
    expect(en['musteriEkraniAyar.kurulum.yansit']).toContain('“Show bills from this device on the customer display”');
    expect(en['musteriEkraniAyar.kurulum.yansitMagaza']).toContain(`“${en['perakende.musteriEkraniYansit']}”`);
  });
});

describe('tarih ve boşluk', () => {
  it('yönetimin bu ekranlarında tarih ve saat ekranın dilinde; Türkçesi aynı', () => {
    const at = Date.UTC(2026, 11, 18, 11, 30);
    expect(tarihSaat(at, 'tr')).toBe(fmtDateTime(at));
    expect(tarihSaat(at, 'en')).toBe('18/12/2026, 14:30');
    for (const ad of ['IntegrationAdmin', 'OkcAdmin', 'PlatformsAdmin', 'MalGirisiAdmin', 'OkcKurulum', 'ConnectionsAdmin']) {
      const sayfa = readFileSync(join(__dirname, `../src/pages/admin/${ad}.tsx`), 'utf8');
      expect(sayfa, ad).not.toMatch(/fmtDateTime\(/);
      for (const [cagri] of sayfa.matchAll(/fmt(?:Ago|DateShort|DateLong)\([^()]*\)/g)) expect(cagri, ad).toContain('dil');
    }
  });

  it('cümle ile ardındaki düğme arasında boşluk kalır', () => {
    expect(turkceKaynak('src/pages/admin/IntegrationAdmin.tsx')).toContain("yeniden denenir.{' '}");
  });
});
