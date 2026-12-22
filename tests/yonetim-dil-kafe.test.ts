import { afterEach, describe, expect, it } from 'vitest';
import { cevir, type DilAnahtari, en, etkinDiliKur, tr } from '@shared/dil';
import { MENU_KIPLERI, menuKaynagiMetni } from '@shared/panel-menu';
import { PANEL_PLATFORMLARI, panelDurumMetni, SINAMA_SONUCLARI } from '@shared/platform-panel';
import { MENU_GECIS_ADLARI } from '@shared/terimler';
import { printerSetupStep, type WinPrinter } from '../server/lib/yazici';
import { cakismaDenetimi, magazaUyarisi, panelMagazaOku } from '../server/sync/panel-magaza';
import { anomaliMetni } from '../src/lib/anomali-metni';
import { ApiError, errorMessage } from '../src/lib/api';
import { sunucuCevirisi, sunucuMetni } from '../src/lib/sunucu-metni';
import { terimsiz } from './dil-terimleri';
import { turkceKaynak } from './turkce-kaynak';

/**
 * Yönetimin kalan ekranları ekranın dilinde: Site ve Asil paneli, Yazarkasa POS, Paket platformları, Masa planı, Seçenekler,
 * Mal girişi, Müşteri ekranı; bu ekranların gösterdiği sunucu metinleri ve hataları (docs/10-DIL.md). Yanıt ve kayıt
 * değişmez, Türkçe ekran eskisinin aynısı
 */
const TURKCE_HARF = /[çğıöşüÇĞİÖŞÜ]/;
const ONEKLER = ['entegre.', 'musteriEkraniAyar.', 'masaPlani.', 'secenek.', 'malGirisi.', 'paketPlatform.', 'yazarkasa.', 'genel.kurulum.'];
const anahtarlar = (Object.keys(tr) as DilAnahtari[]).filter((k) => ONEKLER.some((o) => k.startsWith(o)));
const yt = (x: string) => [...x.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();

afterEach(() => etkinDiliKur('tr'));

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
    const uyari = magazaUyarisi(nedenler.slice(0, 5).map((neden, i) => ({ ad: `Pillow ${i}`, neden })) as Parameters<typeof magazaUyarisi>[0], [])!;
    const c = sunucuMetni('en', uyari);
    expect(c).not.toMatch(TURKCE_HARF);
    expect(c).toContain('Pillow 0: ');
    const cakisma = (['barkod', 'stok kodu'] as const).flatMap((alan) => [null, 'gizli', 'kaldirildi'].map((yer) => ({ extId: '1', ad: 'Towel', alan, deger: '600123', sahip: 'Bath Towel', sahipId: 'p1', yer }))) as unknown as Parameters<typeof magazaUyarisi>[1];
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
    expect(sunucuMetni('en', 'kimlik reddedildi: invalid client')).toBe('credentials refused: invalid client');
    expect(sunucuMetni('en', 'sipariş zaten onaylanmış (Getir 12)')).toBe('the order is already accepted (Getir 12)');
    expect(sunucuMetni('en', 'Getir yoklanamadı: bağlantı kurulamadı')).not.toMatch(TURKCE_HARF);
  });

  it('boş kalan ek parça metni eşleşmekten düşürmez', () => {
    const dolu = cevir('tr', 'sunucu.panelMenu.geriDonus', { urun: 4, ek: cevir('tr', 'sunucu.panelMenu.geriDonusEski', { eskiSite: 2 }) });
    const bos = cevir('tr', 'sunucu.panelMenu.geriDonus', { urun: 4, ek: '' });
    for (const x of [dolu, bos]) expect(sunucuMetni('en', x), x).not.toMatch(TURKCE_HARF);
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
