import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import ts from 'typescript';
import { afterEach, describe, expect, it } from 'vitest';
import { GECMIS_TUR_ETIKET, type GecmisTuru, KOMUT_TURLERI, KOMUT_ETIKET, type KomutTuru, type KomutVerileri, komutOzeti, type KontrolGecmisi, LIRA_OZETI, type OzetAdlari, SONUC_MESAJ_EN_COK, sonucMetniniKisalt } from '@shared/kontrol';
import { cevir, type DilAnahtari, type Degerler, tr } from '@shared/dil';
import { ORDER_TYPE_LABEL } from '@shared/labels';
import { temizMetin } from '@shared/panel-fiyat';
import { ALL_PERMISSIONS, ROLE_DEFAULTS } from '@shared/permissions';
import { kisiSozu, komutCevirisi, magazaSozunuKur, uyariCevirisi } from '@shared/sunucu-metni';
import { gocEngeli } from '@shared/surum-donusu';
import { subeOzetParasi } from '@shared/uzaktan-sube';
import * as y from '../src/pages/kontrol/yardimci';
import { kaynakOku, metinler, sabitleriOku, tsDosyalari } from './ileti-metinleri';
import { PANELIN_CUMLELERI } from './panel-cumleleri';

/**
 * AsilPOS Uzaktan İngilizce seçiliyken (K2): bekleyen ve geçmiş satırının özeti, sonucu, reddi ve duyurusu ekranın dilinde.
 * Sunucu ve kasa Türkçe yazar, saklanan satır ve imza değişmez; çeviri yalnız çizerken. Karşılaştırmalar (bekleyen işlem
 * hangi satırın) saklanan metinle sürer. Türkçede her metin olduğu gibi döner
 */
const TURKCE = /[çğıöşüÇĞİÖŞÜ]/;
const KAFE_SOZU = /adisyon|\bbills?\b|\btables?\b|\bbar\b|barista|\bmenu\b|service mode/i;
const TL = LIRA_OZETI;
const KES = subeOzetParasi({ paraBirimi: 'KES', yerel: 'en-KE', kesir: 0 })!;
const NB = /\u00a0/g;

const adlar: OzetAdlari = {
  personel: { p1: 'Amina' },
  urun: { u1: 'Kikoy', u2: 'Tote Bag (Large)' },
  secenek: { s1: 'Oat (Milk)' },
  kategori: { k1: 'Throws', k2: 'Bags' },
  urunOnce: { u1: { fiyat: 100_000, fiyatL: null, kdv: 16, kategori: 'k1', istasyon: null, kod: 'B' }, u2: { fiyat: 250_000, fiyatL: null, kdv: 16, kategori: 'k1', istasyon: 'i1', kod: 'B' } },
  istasyon: { i1: 'Counter' },
};

/** Her işlem türü, `komutOzeti`'nin her dalıyla: veri ve İngilizcesi. Tür eklenince burası derlenmez */
const TABLO: { [T in KomutTuru]: [veri: KomutVerileri[T], en: string, magaza?: string][] } = {
  'personel.ekle': [
    [{ ad: 'Amina', rol: 'kasiyer', pin: 'x' }, 'Add staff member: Amina (Cashier / Barista)', 'Add staff member: Amina (Cashier)'],
    [{ ad: 'Amina (evening)', rol: 'mudur', pin: 'x' }, 'Add staff member: Amina (evening) (Manager)'],
  ],
  'personel.duzenle': [
    [{ id: 'p1', ad: 'Amina W.', rol: 'garson', aktif: true, indirim: 15 }, 'Edit staff member: Amina (name “Amina W.”, role Waiter, open the account, discount limit 15%)'],
    [{ id: 'p1', aktif: false }, 'Edit staff member: Amina (close the account)'],
    [{ id: 'yok', rol: 'kasiyer' }, 'Edit staff member: unknown staff member (role Cashier / Barista)', 'Edit staff member: unknown staff member (role Cashier)'],
  ],
  'personel.pin': [
    [{ id: 'p1', pin: 'x' }, 'Change PIN: Amina'],
    [{ id: 'yok', pin: 'x' }, 'Change PIN: unknown staff member'],
  ],
  'rol.yetki': [
    [{ rol: 'mudur', izinler: ['rapor.gor', 'indirim.uygula'] as never }, 'Role permissions: Manager (2 permissions)'],
    [{ rol: 'kasiyer', izinler: ['rapor.gor'] as never }, 'Role permissions: Cashier / Barista (1 permission)', 'Role permissions: Cashier (1 permission)'],
  ],
  'urun.satis': [
    [{ id: 'u1', satista: true }, 'Put on sale: Kikoy'],
    [{ id: 'u2', satista: false }, 'Sold out: Tote Bag (Large)'],
    [{ id: 'yok', satista: false }, 'Sold out: product'],
  ],
  'secenek.satis': [
    [{ id: 's1', satista: false }, 'Sold out: Oat (Milk)'],
    [{ id: 'yok', satista: true }, 'Put on sale: option'],
  ],
  'ayar.servis': [
    [{ mod: 'masa' }, 'Service mode: Table service'],
    [{ mod: 'self' }, 'Service mode: Self-service'],
  ],
  'urun.gorunum': [
    [{ id: 'u1', gorunur: true }, 'Show on the till: Kikoy'],
    [{ id: 'u1', gorunur: false }, 'Hide on the till: Kikoy'],
  ],
  'secenek.grubu': [[{ ad: 'Milk', zorunlu: false, ogeler: [{ ad: 'Oat', fiyat: 0, varsayilan: true }, { ad: 'Soy', fiyat: 0, varsayilan: false }], urunler: ['u1', 'u2'] }, 'Option group: Milk (Oat, Soy; 2 products)']],
  'urun.ekle': [
    [{ ad: 'Kikoy', kategori: 'k1', fiyat: 120_000, kdv: 16, gruplar: [] }, 'Add product: Kikoy ({1200})'],
    [{ ad: 'Tote Bag (Large)', kategori: 'k1', fiyat: 120_000, kdv: 16, gruplar: [] }, 'Add product: Tote Bag (Large) ({1200})'],
  ],
  'secenek.duzenle': [
    [{ grup: 'g', ogeler: [{ ad: 'Oat', fiyat: 0 }, { ad: 'Soy', fiyat: 0 }], urunler: [] }, 'Add to the option group: Oat, Soy'],
    [{ grup: 'g', ogeler: [{ ad: 'Oat', fiyat: 0 }], urunler: ['u1'] }, 'Add to the option group: Oat; 1 product'],
    [{ grup: 'g', ogeler: [], urunler: ['u1', 'u2'] }, 'Add to the option group: 2 products'],
  ],
  'gun.sonu': [
    [{ not: '' }, 'Close the day (Z)'],
    [{ not: '', acik: 'iptal' }, 'Close the day (Z); open sales are cancelled'],
  ],
  'urun.gorsel': [
    [{ id: 'u1', gorsel: 'data:image/png;base64,AA' }, 'Add image: Kikoy'],
    [{ id: 'u1', gorsel: null }, 'Remove image: Kikoy'],
  ],
  'urun.duzenle': [
    [{ id: 'u1', fiyat: 130_000 }, 'Edit product: Kikoy (price {1000 → 1300})'],
    [{ id: 'u2', ad: 'Tote Bag (XL)', kategori: 'k2', kdv: 0, kod: 'A' }, 'Edit product: Tote Bag (Large) (name “Tote Bag (XL)”, category Throws → Bags, VAT 16% B → 0% A)'],
    [{ id: 'u1', fiyatL: 150_000, istasyon: 'i1' }, 'Edit product: Kikoy (L {1500}, ticket printed at the category’s place → Counter)'],
    [{ id: 'u2', fiyatL: null, istasyon: null }, 'Edit product: Tote Bag (Large) (one size, ticket printed at Counter → the category’s place)'],
    [{ id: 'u1', kategori: 'yok', istasyon: 'yok' }, 'Edit product: Kikoy (category Throws → changed, ticket printed at the category’s place → changed)'],
    [{ id: 'yok', kategori: 'yok' }, 'Edit product: product (category changed)'],
  ],
  'urun.kaldir': [[{ id: 'u2' }, 'Take off sale: Tote Bag (Large)']],
  'surum.donus': [[{ build: 9, surum: '0.98.0', neden: 'Print problem' }, 'Return to the previous version: 0.98.0 (Print problem)']],
  'surum.sabit': [
    [{ build: 9, surum: '0.98.0', neden: '' }, 'Stay on this version: 0.98.0'],
    [{ build: 9, surum: '0.98.0', neden: 'Busy week' }, 'Stay on this version: 0.98.0 (Busy week)'],
  ],
  'ayar.kapanis': [
    [{ kapanis: '21:00', otomatik: { acik: true, saat: 23 } }, 'End of day settings: closing time 21:00, automatic end of day 23:00'],
    [{ kapanis: null, otomatik: { acik: false, saat: 23 } }, 'End of day settings: closing time reminder off, automatic end of day off'],
  ],
  'gun.acilis': [
    [{ gun: 'g', eski: 100_000, yeni: 200_000, neden: '' }, 'Correct the opening cash: {1000 → 2000}'],
    [{ gun: 'g', eski: 100_000, yeni: 200_000, neden: 'Counted again' }, 'Correct the opening cash: {1000 → 2000} (Counted again)'],
  ],
  'menu.panel': [
    [{ islem: 'dene' }, 'Try taking the menu from the panel (report)', 'Try taking the products from the panel (report)'],
    [{ islem: 'gec' }, 'Take the whole menu from the panel', 'Take all products from the panel'],
  ],
  'menu.ikiz': [
    [{ islem: 'dene' }, 'Local twins: dry run (list)'],
    [{ islem: 'geri' }, 'Local twins: undo'],
    [{ islem: 'uygula' }, 'Local twins: apply (the local copy is hidden, the website one is shown)'],
    [{ islem: 'uygula', secilen: ['a', 'b'] }, 'Local twins: apply (2 rows; the local copy is hidden, the website one is shown)'],
    [{ islem: 'oto', secilen: ['a'] }, 'Local twins: apply automatically while the day is closed (1 row)'],
    [{ islem: 'oto', secilen: ['a', 'b'], haric: ['Latte'] }, 'Local twins: apply automatically while the day is closed (2 rows; except: Latte)'],
    [{ islem: 'oto', secilen: ['a', 'b'], haric: ['Latte', 'Mocha', 'Flat White', 'Tea', 'Filter'] }, 'Local twins: apply automatically while the day is closed (2 rows; except: Latte, Mocha, Flat White and 2 more rows)'],
    [{ islem: 'oto-iptal' }, 'Local twins: withdraw the approval to apply automatically'],
  ],
  'platform.ikiz': [[{ yerelId: 'u1', ikizId: 'u2' }, 'Move the delivery match to the website copy: Kikoy']],
  'deneme.bitir': [
    [{ islem: 'onizle' } as never, 'End trial: get the numbers'],
    [{ islem: 'bitir' } as never, 'End trial: only the trial sales are deleted, stock and counts stay'],
  ],
};
/** Beklenen metindeki {sayılar}: özetin yazdığı biçimle (₺ ya da KES) */
const paraYaz = (s: string, p: typeof TL) => s.replace(/\{([^}]+)\}/g, (_, x: string) => p.yaz(x.replace(/\d+/g, (n) => p.sayi(Number(n) * 100))));

afterEach(() => magazaSozunuKur(false));

describe('işlemin özeti ekranın dilinde (K2-01)', () => {
  for (const tur of KOMUT_TURLERI)
    it(`${tur}: her dalı İngilizce, Türkçede olduğu gibi`, () => {
      for (const [veri, en, magazaEn] of TABLO[tur]) {
        for (const para of [TL, KES]) {
          const ozet = komutOzeti(tur, veri as never, adlar, para);
          expect(y.gecmisMetni(ozet, 'tr')).toBe(ozet);
          magazaSozunuKur(false);
          expect(y.gecmisMetni(ozet, 'en').replace(NB, ' ')).toBe(paraYaz(en, para).replace(NB, ' '));
          magazaSozunuKur(true);
          const magaza = y.gecmisMetni(ozet, 'en');
          expect(magaza.replace(NB, ' ')).toBe(paraYaz(magazaEn ?? en, para).replace(NB, ' '));
          expect(magaza).not.toMatch(TURKCE);
          if (tur !== 'ayar.servis') expect(magaza).not.toMatch(KAFE_SOZU);
          if (para === KES) expect(magaza).not.toContain('₺');
        }
      }
    });

  it('bilinmeyen özet ve kişinin yazdığı ad olduğu gibi kalır', () => {
    expect(y.gecmisMetni('Yeni bir işlem: Kikoy', 'en')).toBe('Yeni bir işlem: Kikoy');
    expect(komutCevirisi('en', 'Yeni bir işlem: Kikoy')).toBeNull();
    expect(y.gecmisMetni('Tükendi: Şeker Kavanozu', 'en')).toBe('Sold out: Şeker Kavanozu');
    // Parça tek başına işlem özeti değildir
    expect(komutCevirisi('en', 'tek boy')).toBeNull();
    // Kasanın iki cümlesinden biri tanınmazsa satır yarım çevrilmez
    const iki = 'Yeni bir ret nedeni. 1 açık adisyon iptal edildi (Tezgâh #13)';
    expect(y.gecmisMetni(iki, 'en')).toBe(iki);
  });

  it('özetsiz satırda işlemin adı da çevrilir; her türün adı var, Türkçesi bugünkü', () => {
    const cagri = (dil: 'tr' | 'en') => (tur: GecmisTuru) => y.gecmisTuruAdi(tur, (k: DilAnahtari, d?: Degerler) => cevir(dil, k, d));
    for (const tur of Object.keys(GECMIS_TUR_ETIKET) as GecmisTuru[]) {
      expect(cagri('tr')(tur), tur).toBe(GECMIS_TUR_ETIKET[tur]);
      expect(cagri('en')(tur), tur).not.toMatch(TURKCE);
      expect(cagri('en')(tur), tur).not.toBe(GECMIS_TUR_ETIKET[tur]);
    }
    expect(Object.keys(KOMUT_ETIKET).sort()).toEqual([...KOMUT_TURLERI].sort());
    // Yeni sürümün tanınmayan türü: bugünkü gibi türün kodu
    expect(cagri('en')('yeni.tur' as GecmisTuru)).toBe('yeni.tur');
  });
});

describe('sonuç, ret ve iptal satırı (K2-05)', () => {
  const satir = (m: string) => y.gecmisMetni(m, 'en');
  it.each([
    ['kasa', 'Uygulandı', 'Applied'],
    ['kasa', 'Gün sonu alındı; 1 açık adisyon iptal edildi (Tezgâh #13)', 'The day is closed; 1 open sale cancelled (Counter #13)'],
    ['kasa', 'Gün sonu alındı; 2 açık adisyon iptal edildi (Tezgâh #12, Tezgâh #13)', 'The day is closed; 2 open sales cancelled (Counter #12, Counter #13)'],
    ['kasa', 'Gün sonu alınmadı. 1 adisyon kapatılamadı: Tezgâh #12 (kapatılamadı; adisyonu kasada açıp bakın)', 'The day wasn’t closed. 1 sale couldn’t be closed: Counter #12 (it couldn’t be closed; open the sale on the till and check)'],
    ['kasa', 'Elle kapatılacak açık adisyon var, hiçbiri iptal edilmedi: Tezgâh #12 (Ödemesinin bir kısmı alındı; kalanını tahsil edin ya da alınan ödemeyi iptal edin)', null],
    ['kasa', 'İşlem yarıda kaldı (kasa yeniden başladı); sonucu kasada denetleyin', 'The request was interrupted (the till restarted); check the result on the till'],
    ['kasa', 'Önceki sürüme dönüş isteği eskidi: 30 dakika içinde kasaya ulaşmadı', 'The request to return to the previous version expired: it didn’t reach the till within 30 minutes'],
    ['kasa', 'Gün sonu isteği eskidi: istekten sonra gün değişti ya da kasaya geç ulaştı', null],
    ['kasa', 'Bu PIN başka bir personelde kayıtlı; başka bir PIN seçin', 'Another staff member already uses this PIN; choose another one'],
    ['kasa', 'PIN 4-6 haneli rakam olmalı', null],
    ['kasa', 'KDV 0, 10 ya da 20 olmalı', 'VAT must be 0, 10 or 20'],
    ['kasa', 'KDV 0 ya da 16 olmalı', 'VAT must be 0 or 16'],
    ['kasa', 'Vergi kodu E bu şubede yok (B, C, A)', 'This branch has no tax code E (B, C, A)'],
    ['kasa', 'Vergi kodu C %0; %16 ile birlikte yazılamaz', 'Tax code C is 0%; it can’t be used with 16%'],
    ['kasa', 'Ürün fiyatı tam şilin olmalı (ör. KES 5,260)', 'Product price must be a whole shilling amount (e.g. KES 5,260)'],
    ['kasa', 'Ürün bulunamadı', 'Product not found'],
    ['kasa', 'Çok fazla PIN değişikliği denendi. 40 saniye sonra tekrar deneyin', 'Too many PIN changes were tried. Try again in 40 seconds'],
    ['kasa', 'Çok fazla PIN değişikliği denendi. 5 dakika sonra tekrar deneyin', 'Too many PIN changes were tried. Try again in 5 minutes'],
    ['kasa', 'Gün sonu isteği eskidi: istekten sonra gün değişti ya da kasaya geç ulaştı. 1 açık adisyon iptal edildi (Tezgâh #13)', 'The request to close the day expired: the day changed after the request, or it reached the till late. 1 open sale cancelled (Counter #13)'],
    ['kasa', 'Rapor çıktı: engel yok, menü tamamen panelden alınabilir; rapor Asil yönetim paneline gitti', null],
    ['kasa', 'Rapor çıktı: 3 engel var, menü tamamen panelden alınamaz; rapor Asil yönetim paneline gönderilemedi', null],
    ['kasa', 'Geçildi: menü artık Asil yönetim panelinden geliyor (12 ürün eşlendi, 2 yeni ürün açıldı); önce yedek alındı', null],
    ['bulut', 'Sahip iptal etti', 'Cancelled by the owner'],
    ['bulut', 'İptal eden: ece@ornek.test', 'Cancelled by: ece@ornek.test'],
    ['fiyat.panel', 'Asil yönetim paneline yazıldı', 'Written to the Asil admin panel'],
    ['fiyat.panel', 'Asil yönetim panelinde fiyat', 'Price in the Asil admin panel'],
    ['fiyat.panel', 'Asil yönetim panelinden silindi; kasa bugünkü fiyatla kalır', 'Deleted from the Asil admin panel; the till keeps today’s price'],
    ['fiyat.panel', 'M fiyatı yazıldı, L fiyatı yazılamadı', 'The M price was written, the L price wasn’t'],
    ['fiyat.panel', 'M fiyatı yazıldı, L fiyatı yazılamadı; güncel fiyata bakıp L’yi yeniden deneyin', 'The M price was written, the L price wasn’t; check the current price and try the L price again'],
    ['fiyat.panel', 'Fiyat: Kikoy: yalnız M yazıldı, L yazılamadı', 'Price: Kikoy: only the M price was written, the L price wasn’t'],
    ['fiyat.panel', 'Fiyat iptali: Bekleyen fiyat iptal edildi', 'Scheduled price cancelled'],
    ['fiyat.panel', 'Fiyat iptali: Sahil · Chai (Large): 7 Aralık 05:00’ten bekleyen 135 ₺ iptal edildi', 'Scheduled price cancelled: Sahil · Chai (Large), 135 ₺ from 7 Dec 05:00'],
    ['fiyat.panel', 'Fiyat iptali: Sahil · Kikoy: 7 Aralık 05:00’ten bekleyen ana şubenin fiyatına dönüş iptal edildi', 'Scheduled price cancelled: Sahil · Kikoy, return to the main branch’s price from 7 Dec 05:00'],
    ['fiyat.panel', 'Fiyat: Sahil · Kikoy: hemen 50 ₺ / 75 ₺ → 75 ₺ / 100 ₺', 'Price: Sahil · Kikoy: 50 ₺ / 75 ₺ → 75 ₺ / 100 ₺ right away'],
    ['fiyat.panel', 'Fiyat: Sahil · Kikoy: 7 Aralık 05:00’ten 50 ₺ → 75 ₺ · Liman bugünkü fiyatında kaldı', 'Price: Sahil · Kikoy: 50 ₺ → 75 ₺ from 7 Dec 05:00 · today’s price stays in Liman'],
    ['fiyat.panel', 'Fiyat: Fiyat yazıldı', 'Price: Price written'],
    ['fiyat.panel', 'Fiyat: Kikoy: KES 5,260 → KES 5,300', 'Price: Kikoy: KES 5,260 → KES 5,300'],
    ['fiyat.panel', 'Asil yönetim paneline yazıldı; kasa menüyü yenileyince alır, kapalıysa açılınca', 'Written to the Asil admin panel; the till gets it when it refreshes the menu, or when it opens if it’s off'],
    ['fiyat.panel', 'Asil yönetim paneline yazıldı (laffogato.net’e de); kasa o anda alır, kapalıysa açılınca', 'Written to the Asil admin panel (and to laffogato.net); the till gets it at that time, or when it opens if it’s off'],
    ['kasa', 'Elle uygulanacak seçili satır yok: 2 seçili satır o an değiştiği için atlandı; 1 satır artık uygulanabilir ama seçili değildi, dokunulmadı. Yeniden kuru çalıştırıp listeye bakın; hiçbir şey değişmedi', null],
    ['kasa', 'Elle uygulanacak notsuz satır yok: 3 satır dışarıda (2 dikkat notlu, 1 elle eşlenen; nedeni listede); hiçbir şey değişmedi', null],
    ['kasa', 'Elle uygulanacak notsuz satır yok (0 satır uygulanır, 2 satır elle bakılmalı); hiçbir şey değişmedi', null],
    ['kasa.panel', 'Şimdi güncelle', 'Update now'],
    ['kasa.panel', 'Sabitlemeyi kaldır: 0.98.0', 'Release the version: 0.98.0'],
    ['uye.islem', 'Panele davet: mudur@ornek.test (Yönetici)', 'Invited to the panel: mudur@ornek.test (Admin)'],
    ['uye.islem', 'Yeni davet kodu: izler@ornek.test (Yalnız görür)', 'New invite code: izler@ornek.test (View only)'],
    ['uye.islem', 'Rol değişti: mudur@ornek.test (Yönetici → Yalnız görür)', 'Role changed: mudur@ornek.test (Admin → View only)'],
    ['uye.islem', 'Göreceği şubeler değişti: mudur@ornek.test', 'Branches they can see changed: mudur@ornek.test'],
    ['uye.islem', 'Sahiplikten çıkınca rolü ve şubeleri: ortak@ornek.test (Yönetici)', 'Role and branches after they stop being an owner: ortak@ornek.test (Admin)'],
    ['uye.islem', 'Sahiplikten çıkınca kalacağı rol kaldırıldı: ortak@ornek.test', 'No role kept after they stop being an owner: ortak@ornek.test'],
    ['uye.islem', 'İki adımlı giriş sıfırlandı: mudur@ornek.test', 'Two-step sign-in reset: mudur@ornek.test'],
    ['uye.islem', 'Panelden kaldırıldı: mudur@ornek.test', 'Removed from the panel: mudur@ornek.test'],
    ['uye.islem', 'Üyelik açıldı: ortak@ornek.test (Sahip)', 'Membership opened: ortak@ornek.test (Owner)'],
    ['kasa.panel', 'Kasa olağan güncellemeye döner', 'The till goes back to normal updates'],
    ['kasa.panel', 'Güncelleme istendi (0.99.0); kasa gün kapalıyken kurar', 'Update requested (0.99.0); the till installs it while the day is closed'],
    ['kasa.panel', 'Güncelleme istendi; kasa gün kapalıyken kurar', 'Update requested; the till installs it while the day is closed'],
    ['kasa.panel', 'Kasa zaten en güncel sürümde', 'The till is already on the latest version'],
    ['kasa.panel', 'Gönderilmedi', 'Not sent'],
    ['kasa.panel', 'Kasanın sürümü sabit (0.98.0); güncellemek için önce sabitlemeyi kaldırın', null],
  ] as const)('%s: %s', (_kaynak, tr, en) => {
    expect(y.gecmisMetni(tr, 'tr')).toBe(tr);
    const c = satir(tr);
    if (en) expect(c).toBe(en);
    expect(c).not.toMatch(TURKCE);
  });

  it('mağazada "menu" yerine ürün listesi', () => {
    magazaSozunuKur(true);
    for (const m of [
      'Asil yönetim paneline yazıldı; kasa menüyü yenileyince alır, kapalıysa açılınca',
      'Rapor çıktı: engel yok, menü tamamen panelden alınabilir; rapor Asil yönetim paneline gitti',
      'Geçildi: menü artık Asil yönetim panelinden geliyor (12 ürün eşlendi); önce yedek alındı',
    ])
      expect(satir(m)).not.toMatch(/\bmenu\b/i);
  });

  it('isteyen: Asil yönetim paneli de çevrilir, e-posta olduğu gibi', () => {
    const t = (dil: 'tr' | 'en') => ((k: DilAnahtari, d?: Degerler) => cevir(dil, k, d)) as Parameters<typeof y.kimEtiketi>[2];
    expect(y.kimEtiketi('Asil yönetim paneli', null, t('en'))).toBe('Asil admin panel');
    expect(y.kimEtiketi('Asil yönetim paneli', null, t('tr'))).toBe('Asil yönetim paneli');
    expect(y.kimEtiketi('ece@ornek.test', null, t('en'))).toBe('ece@ornek.test');
  });
});

it('Uzaktan’ın ortak kişisinin adı da çevrilir; bulutun gönderdiği ad sözlükteki gibi, kişinin adı aynı', () => {
  const ad = /^  name: '([^']+)',$/m.exec(readFileSync('api/uzaktan.ts', 'utf8'))![1]!;
  expect(kisiSozu('en', ad)).toBe('Owner (remote)');
  expect(kisiSozu('tr', ad)).toBe(ad);
  expect(kisiSozu('en', 'Amina')).toBeNull();
});

describe('sürüm kartında dönülemeyen sürümün nedeni', () => {
  const G0 = 100;
  const G1 = 200;
  const G2 = 300;
  const engel = async (gocler: string[]) => {
    const { gocUyumu } = await import(join(process.cwd(), 'scripts/kasa/windows/kurulum/surum-gecmisi.mjs'));
    const liste = gocler.map((sql, i) => ({ when: [G1, G2][i]!, ad: `000${i + 1}_ornek`, ...gocUyumu(sql) }));
    return gocEngeli({ son: G0, ad: '0000_ilk' }, G0 + 100 * liste.length, liste)!;
  };
  it.each([
    ['DROP TABLE `a`', 'something is deleted'],
    ['ALTER TABLE `a` RENAME TO `b`', 'something is renamed'],
    ["UPDATE `a` SET `b` = 1", 'data is changed'],
    ['PRAGMA foreign_keys=OFF', 'a table is rebuilt'],
    ['ALTER TABLE `a` ADD `b` text NOT NULL', 'a new required column (a.b)'],
    ['ALTER TABLE `a` ADD `b` text UNIQUE', 'a new unique column (a.b)'],
    ['CREATE UNIQUE INDEX `i` ON `a` (`b`)', 'a unique rule on an existing table (a)'],
    ['VACUUM', 'an unexpected change (vacuum)'],
  ])('göçün nedeni de çevrilir: %s', async (sql, en) => {
    const tek = await engel([sql]);
    expect(y.gecmisMetni(tek, 'tr')).toBe(tek);
    expect(y.gecmisMetni(tek, 'en')).toBe(`The database has a change this version can’t undo (0001_ornek: ${en})`);
    expect(y.gecmisMetni(await engel([sql, sql]), 'en')).toBe(`The database has a change this version can’t undo (0001_ornek: ${en} and 1 more change)`);
  });
});

describe('kasadaki sonucun duyurusu (K2-02)', () => {
  const t = (dil: 'tr' | 'en') => ((k: DilAnahtari, d?: Degerler) => cevir(dil, k, d)) as Parameters<typeof y.sonucDuyurusu>[1] & {};
  const g = (tur: GecmisTuru, durum: string, ozet: string, mesaj: string | null = null) => ({ tur, durum, ozet, mesaj }) as Parameters<typeof y.sonucDuyurusu>[0];
  it('özet ve ret çerçevesiyle aynı dilde: ekranın işlemi ekranın, hesap ekranınınki hesabın dilinde', () => {
    const enHesapTrEkran = y.hesapDuyurulari(t('en'), 'tr', 'en');
    const trHesapEnEkran = y.hesapDuyurulari(t('tr'), 'en', 'tr');
    expect(trHesapEnEkran.sonucDuyurusu(g('urun.satis', 'uygulandi', 'Tükendi: Kikoy'), t('en'))!.bildirim).toBe('Applied on the till: Sold out: Kikoy');
    expect(trHesapEnEkran.sonucDuyurusu(g('personel.pin', 'uygulandi', 'PIN değiştir: Amina'), t('en'))!.bildirim).toBe('Kasada uygulandı: PIN değiştir: Amina');
    expect(enHesapTrEkran.sonucDuyurusu(g('personel.pin', 'reddedildi', 'PIN değiştir: Amina', 'Kasada uzaktan yönetim kapalı'), t('tr'))!.bildirim).toBe('Refused: Change PIN: Amina. Remote management is off on the till');
    expect(enHesapTrEkran.sonucDuyurusu(g('urun.satis', 'uygulandi', 'Tükendi: Kikoy'), t('tr'))!.bildirim).toBe('Kasada uygulandı: Tükendi: Kikoy');
  });
});

describe('bekleyen işlem kendi satırını İngilizcede de işaretler (K2-03)', () => {
  it('karşılaştırma saklanan metinle; çizilen İngilizce özet hiçbir satırı bulmaz, saklanan satır değişmez', () => {
    const bul = y.hedefBulucu({ personel: [{ id: 'p1', ad: 'Amina' }], urun: [{ id: 'u1', ad: 'Kikoy' }], secenek: [{ id: 's1', ad: 'Oat (Milk)' }] });
    const islem = <T extends KomutTuru>(tur: T, veri: KomutVerileri[T], para = KES) => Object.freeze({ id: 'k', tur, ozet: komutOzeti(tur, veri, adlar, para), kim: 'ece@ornek.test', at: 1, durum: 'bekliyor', mesaj: null, bitti: null }) as KontrolGecmisi;
    const satirlar: [KontrolGecmisi, string][] = [
      [islem('urun.satis', { id: 'u1', satista: false }), 'urun:u1'],
      [islem('secenek.satis', { id: 's1', satista: false }), 'secenek:s1'],
      [islem('personel.pin', { id: 'p1', pin: 'x' }), 'personel:p1'],
      [islem('personel.duzenle', { id: 'p1', aktif: false }), 'personel:p1'],
      [islem('rol.yetki', { rol: 'kasiyer', izinler: [] }), 'rol:kasiyer'],
      [islem('ayar.servis', { mod: 'self' }), 'servis'],
    ];
    for (const [k, anahtar] of satirlar) {
      expect(y.gecmisMetni(k.ozet, 'en')).not.toBe(k.ozet);
      expect(bul(k).map((h) => h.anahtar), k.ozet).toEqual([anahtar]);
      expect(bul({ ...k, ozet: y.gecmisMetni(k.ozet, 'en') }), k.ozet).toEqual([]);
    }
    const duzenle = islem('urun.duzenle', { id: 'u1', fiyat: 130_000 });
    expect([...y.kasaUrunuIsleri([duzenle], [{ id: 'u1', ad: 'Kikoy' }]).keys()]).toEqual(['u1']);
    expect([...y.gizliUrunIsleri([islem('urun.gorunum', { id: 'u1', gorunur: true })], [{ id: 'u1', ad: 'Kikoy' }]).keys()]).toEqual(['u1']);
  });

  it('çizilen metin yalnız çizilir: karşılaştırmaya girmez, satıra ve isteğe yazılmaz', () => {
    for (const f of readdirSync('src/pages/kontrol').filter((x) => /\.tsx?$/.test(x))) {
      const kaynak = readFileSync(`src/pages/kontrol/${f}`, 'utf8');
      expect(kaynak, f).not.toMatch(/(?:===|!==)\s*(?:gecmisOzeti|gecmisMetni|komutCevirisi)\(|(?:gecmisOzeti|gecmisMetni|komutCevirisi)\([^()]*\)\s*(?:===|!==|\.startsWith)/);
      expect(kaynak, f).not.toMatch(/\.\.\.\w+,\s*ozet: gecmis(?:Ozeti|Metni)\(/);
    }
  });
});

/**
 * Kasa uzaktan işlemi kendi uçlarıyla uygular; ret Geçmiş'e ucun metniyle, kodsuz döner. Bu yüzden işlemlerin geçtiği
 * uçların her hata metni koduna bakılmadan da tanınır
 */
describe('işlemin geçtiği uçların reddi metninden çevrilir', () => {
  const UCLAR = ['server/sync/kontrol.ts', 'server/routes/admin.ts', 'server/routes/cash.ts', 'server/routes/sync.ts', 'server/routes/platforms.ts', 'server/sync/menu-ikiz.ts', 'server/sync/surum-donusu.ts', 'server/services/days.ts', 'server/services/deneme-uzaktan.ts'];
  const ISTISNA = [
    // Uzaktan işlemin çağırmadığı uçlar: kasanın ekranı koduyla çevirir
    'server/routes/admin.ts: Nakit, açık hesap ve yemek platformu türünde işlem kodu sorulmaz',
    'server/routes/cash.ts: Ödenmez nedeni yazılmalı',
    'server/routes/cash.ts: İşlem kodu yalnız Türkiye dışındaki şubede tutulur',
    'server/routes/admin.ts: Geçersiz alan: saleUnit (bilinmeyen satış birimi “ORNEK”; ORNEK olmalı)',
    // Parçaları gerçek değerle tanınır (yukarıdaki "sonuç, ret ve iptal satırı")
    'server/sync/menu-ikiz.ts: Elle uygulanacak seçili satır yok: ORNEK seçili satır o an değiştiği için atlandı; ORNEK. Yeniden kuru çalıştırıp listeye bakın; hiçbir şey değişmedi',
    'server/sync/menu-ikiz.ts: Elle uygulanacak notsuz satır yok: ORNEK satır dışarıda (ORNEK; nedeni listede); hiçbir şey değişmedi',
    'server/sync/menu-ikiz.ts: Elle uygulanacak notsuz satır yok (ORNEK); hiçbir şey değişmedi',
  ];
  const DEGERLER = ['ORNEK', '2', 'KES 2'];
  const cevrilmeyen = (m: string) => {
    const c = y.gecmisMetni(m, 'en');
    return c === m || TURKCE.test(c.replaceAll('ORNEK', ''));
  };
  it('çevrilmeyen metin yok', () => {
    sabitleriOku(['server', 'shared'].flatMap(tsDosyalari).map(kaynakOku));
    const eksik: string[] = [];
    let sayi = 0;
    for (const dosya of UCLAR) {
      const gez = (n: ts.Node): void => {
        if ((ts.isCallExpression(n) || ts.isNewExpression(n)) && /^(?:HttpError|bad|conflict)$/.test(n.expression.getText())) {
          const x = n.arguments?.[n.expression.getText() === 'HttpError' ? 1 : 0];
          const sozluk = [...(x?.getText().matchAll(/\bileti\('([\w.]+)'/g) ?? [])].map((e) => tr[e[1] as DilAnahtari]);
          for (const kalip of [...sozluk, ...metinler(x, false, true).filter((m) => m != null)]) {
            sayi++;
            if (DEGERLER.every((d) => cevrilmeyen(kalip.replace(/\{\w+\}|ORNEK/g, d)))) eksik.push(`${dosya}: ${kalip}`);
          }
        }
        ts.forEachChild(n, gez);
      };
      gez(kaynakOku(dosya));
    }
    expect(sayi).toBeGreaterThan(150);
    expect([...new Set(eksik)].sort()).toEqual([...ISTISNA].sort());
  });
});

describe('uzun olduğu için kesilen metin', () => {
  const satir = (m: string) => y.gecmisMetni(m, 'en').replace(NB, ' ');
  const KISMI = 'Ödemesinin bir kısmı alındı; kalanını tahsil edin ya da alınan ödemeyi iptal edin';
  const KISMI_EN = 'Part of it is paid; take the rest or void the payment';
  const T = ORDER_TYPE_LABEL.tezgah;
  const elle = (...adlar: string[]) => sonucMetniniKisalt(`Elle kapatılacak açık adisyon var, hiçbiri iptal edilmedi: ${adlar.map((a) => `${a} (${KISMI})`).join('; ')}`);
  const ELLE_EN = 'Some open sales have to be closed by hand, so none was cancelled: ';

  it('gün sonunun reddi: tam satışlar çevrilir, kesikte kalan yarım satış düşer, "…" durur', () => {
    magazaSozunuKur(true);
    expect(satir(elle(`${T} #12`, `${T} #13`))).toBe(`${ELLE_EN}Counter #12 (${KISMI_EN}); Counter #13 (${KISMI_EN})`);
    const uc = elle(`${T} #12`, `${T} #13`, `${T} #14`);
    expect(uc.endsWith('…')).toBe(true);
    expect(satir(uc)).toBe(`${ELLE_EN}Counter #12 (${KISMI_EN}); Counter #13 (${KISMI_EN})…`);
    expect(y.gecmisMetni(uc, 'tr')).toBe(uc);
    // Kesim listenin içinde nereye düşerse düşsün cümle İngilizce, tam satış kaybolmaz
    for (let n = 0; n < 90; n++) {
      const c = satir(elle(`${T} · ${'W'.repeat(n + 1)} #12`, `${T} #13`, `${T} #14`));
      expect(c, String(n)).toContain(`#12 (${KISMI_EN})`);
      expect(c, String(n)).not.toMatch(TURKCE);
      expect(c, String(n)).not.toMatch(/Sepet|Tezg|Ödeme/);
    }
  });

  it('ilk satış bile sığmazsa cümle yine İngilizce; yarım neden Türkçe harf taşımasa da sızmaz', () => {
    expect(satir(sonucMetniniKisalt(`Elle kapatılacak açık adisyon var, hiçbiri iptal edilmedi: ${T} · ${'W'.repeat(200)} #12 (Sepeti yazarkasada bekliyor; cihazda ödeyin ya da sepeti iptal edin)`))).toBe(`${ELLE_EN}…`);
  });

  it('kapanmayan ve iptal edilen satışların iki listesi de kesilebilir', () => {
    magazaSozunuKur(true);
    const kalan = 'Gün sonu alınmadı. 1 adisyon kapatılamadı: Tezgâh #12 (kapatılamadı; adisyonu kasada açıp bakın)';
    const satislar = Array.from({ length: 40 }, (_, i) => `${T} #${100 + i}`);
    const en = 'The day wasn’t closed. 1 sale couldn’t be closed: Counter #12 (it couldn’t be closed; open the sale on the till and check)';
    const uzun = sonucMetniniKisalt(`${kalan}. 40 açık adisyon iptal edildi (${satislar.join(', ')})`);
    expect(satir(uzun)).toMatch(/^The day wasn’t closed\. 1 sale couldn’t be closed: Counter #12 \(.*\)\. 40 open sales cancelled \(Counter #100, .*Counter #\d{3}…$/);
    expect(satir(sonucMetniniKisalt(`${kalan}; ${T} #13 (${KISMI}); ${T} · Wanjiru Kamau #14 (${KISMI})`.replace('1 adisyon', '3 adisyon')))).toBe(`${en.replace('1 sale', '3 sales')}; Counter #13 (${KISMI_EN})…`);
    const alindi = sonucMetniniKisalt(`Gün sonu alındı; 40 açık adisyon iptal edildi (${satislar.join(', ')})`);
    const c = satir(alindi);
    expect(c).toMatch(/^The day is closed; 40 open sales cancelled \(Counter #100, .*Counter #\d{3}…$/);
    // Tam yazılan her satış durur
    expect(c.match(/#\d{3}/g)).toEqual(alindi.match(/#\d{3}(?=,|…)/g));
  });

  it('tanınmayan tam satış düşürülmez: kesilmemiş metindeki gibi yazıldığı hâliyle durur', () => {
    magazaSozunuKur(true);
    const bas = 'Elle kapatılacak açık adisyon var, hiçbiri iptal edilmedi: ';
    const bilinmeyen = `${T} #12 (yeni bir ödeme nedeni)`;
    const tamMetin = satir(`${bas}${bilinmeyen}; ${T} #13 (${KISMI})`);
    expect(tamMetin).toContain('(yeni bir ödeme nedeni)');
    const m = sonucMetniniKisalt(`${bas}${bilinmeyen}; ${T} #13 (${KISMI}); ${T} · Wanjiru #14 (${KISMI}); ${T} #15 (${KISMI})`);
    expect(m.endsWith('…')).toBe(true);
    expect(satir(m).startsWith(tamMetin)).toBe(true);
    const yabanci = `${`Yeni bir cümle: ${'ş'.repeat(300)}`.slice(0, 299)}…`;
    expect(satir(yabanci)).toBe(yabanci);
    // Bilinen cümlenin ardında tanınmayan bitmiş bir not varsa o da sessizce düşmez: satır yazıldığı gibi kalır
    const not = `M fiyatı yazıldı, L yazılamadı: Siteye ulaşılamadı; fiyat değişmedi. Tekrar dene. (yeni bir not). ${'Devamı '.repeat(4)}…`;
    expect(satir(not)).toBe(not);
  });

  it('kasanın denetim kaydındaki red satırı da aynı kesik nedeni taşır', () => {
    const c = uyariCevirisi('en', `Uzaktan (mudur@ornek.example) isteği reddedildi: Gün sonu (Z) al; açık adisyonlar iptal. Neden: ${elle(`${T} #12`, `${T} #13`, `${T} #14`)}`, true)!;
    expect(c).toContain(`Counter #13 (${KISMI_EN})…`);
    expect(c).not.toMatch(TURKCE);
  });

  it('satışın adındaki müşteri çevrilmez, önündeki satış türü çevrilir', () => {
    magazaSozunuKur(true);
    expect(satir(elle(`${T} · Şeker Paket #12`))).toBe(`${ELLE_EN}Counter · Şeker Paket #12 (${KISMI_EN})`);
    expect(satir(`Gün sonu alındı; 2 açık adisyon iptal edildi (${ORDER_TYPE_LABEL.gelal} · Dr. Deniz #12, Teras · Köşe #13)`)).toBe('The day is closed; 2 open sales cancelled (Pickup · Dr. Deniz #12, Teras · Köşe #13)');
  });

  it('ikizlerin uygulanma sonucu', () => {
    const m = sonucMetniniKisalt(
      'Uygulandı: 120 satır; 3 seçili satır o an değiştiği için atlandı. Geri almak için “Geri al”. 100 siteli ürün görünür, 100 ürün gizlendi, 4 üründe Büyük boy bu şubede kapalı; 12 satır seçilmediği için dokunulmadı; 3 satır dışarıda kaldı (2 dikkat notlu, 1 elle eşlenen); 25 ürün fiyat farkı yüzünden bekliyor. Önce yedek alındı (ornek.db)',
    );
    expect(m.endsWith('…')).toBe(true);
    const c = satir(m);
    expect(c).toMatch(/^Applied: 120 rows; 3 selected rows were skipped .* 100 products hidden, the large size of 4 products is off at this branch; 12 rows were left alone .*…$/);
    expect(c).not.toMatch(TURKCE);
  });

  it('200 karakterde düz kesilen özet: yarım ayrıntı düşer, sonuna "…" gelir', () => {
    const uzun = 'Handwoven Cotton Throw With Tassels Extra Large Natural Blue';
    const a: OzetAdlari = { ...adlar, urun: { u1: uzun }, kategori: { k1: 'Throws And Blankets For The Living Room', k2: 'Bags And Baskets For The Market Day' } };
    const ozet = komutOzeti('urun.duzenle', { id: 'u1', kategori: 'k2', fiyat: 130_000, kdv: 0, kod: 'A', istasyon: 'i1' } as never, a, KES);
    expect(ozet.length).toBeGreaterThan(200);
    const c = satir(ozet.slice(0, 200));
    expect(c).toMatch(new RegExp(`^Edit product: ${uzun} \\(category Throws And Blankets For The Living Room → Bags And Baskets For The Market Day.*…$`));
    expect(c).not.toMatch(/kategori|fiyat|KDV|fiş/);
    const grup = komutOzeti('secenek.grubu', { ad: 'Colour', zorunlu: false, ogeler: Array.from({ length: 30 }, (_, i) => ({ ad: `Shade ${i + 10}`, fiyat: 0, varsayilan: false })), urunler: ['u1'] } as never, a, KES);
    expect(satir(grup.slice(0, 200))).toMatch(/^Option group: Colour \(Shade 10, Shade 11, .*Shade \d{2}…$/);
    const fiyat = `Fiyat: Sahil · ${uzun}: hemen 50 ₺ / 75 ₺ → 75 ₺ / 100 ₺ · Liman, İskele, Çarşı Meydanı, Yukarı Mahalle, Güney Kapısı, Kuzey Kapısı bugünkü fiyatında kaldı`;
    expect(satir(temizMetin(fiyat, 200))).toBe(`Price: Sahil · ${uzun}: 50 ₺ / 75 ₺ → 75 ₺ / 100 ₺ right away…`);
    // Kesilmemiş tanınmayan özet olduğu gibi
    expect(satir(`${ozet.slice(0, 150)}`)).toBe(ozet.slice(0, 150));
  });
});

describe('panelin fiyat yanıtındaki cümleler', () => {
  const satir = (m: string) => y.gecmisMetni(m, 'en').replace(NB, ' ');
  it.each(Object.entries(PANELIN_CUMLELERI))('%s', (anahtar, cumle) => {
    expect(y.gecmisMetni(cumle, 'tr')).toBe(cumle);
    // Şube adı ("İskele") yazıldığı gibi
    const c = satir(cumle).replace('İskele', '').replace('Bu kategoriye yazılamaz', '');
    expect(c).not.toMatch(TURKCE);
    expect(c).not.toMatch(/fiyat|Tekrar dene/);
    if (anahtar.startsWith('sunucu.panelFiyat.') && !anahtar.includes('sabitlendi')) {
      const yarim = `M fiyatı yazıldı, L yazılamadı: ${cumle}`;
      expect(satir(yarim)).toBe(`The M price was written, the L price wasn’t: ${satir(cumle)}`);
      const sabitli = `${yarim} (Liman, İskele bugünkü fiyatında sabitlendi; fiyatı değişmedi, Fiyatlar › Sabitleme'den geri alınabilir)`;
      expect(satir(sabitli)).toBe(`The M price was written, the L price wasn’t: ${satir(cumle)} (Liman, İskele pinned at today’s price; it didn’t change and can be undone in Prices › Pinning)`);
      // Bulut iletiyi 300 karakterde düz keser: not kesilse de cümle İngilizce
      const kesik = satir(temizMetin(sabitli, SONUC_MESAJ_EN_COK));
      expect(kesik).toContain(satir(cumle));
      expect(kesik.replace('İskele', '').replace('Bu kategoriye yazılamaz', '')).not.toMatch(TURKCE);
    }
  });

  it('sitenin şimdiki fiyatı ve sabitlenen şubeler', () => {
    expect(satir('Bu ürün sitede bu arada değişti (sitede şimdi 135 ₺); fiyat değişmedi. Sitenin güncel değeri panele yüklendi: bakıp yeniden dene.')).toBe(
      'This product changed on the website in the meantime (now 135 ₺ there); the price didn’t change. The website’s current value is in the panel now: check it and try again',
    );
  });

  it('sitenin reddi: kendi iletisi yazıldığı gibi, alanın adı İngilizce, tanınmayan alan kodu olduğu gibi', () => {
    expect(satir('Site kabul etmedi: Bu kategoriye yazılamaz; fiyat değişmedi.')).toBe('The website didn’t accept it: Bu kategoriye yazılamaz; the price didn’t change');
    const alan = (a: string) => satir(`Site değeri kabul etmedi (${a}); fiyat değişmedi.`);
    expect(alan("M fiyatı 0'dan büyük, kuruşu tam ve sitenin üst sınırının altında olmalı")).toBe('The website didn’t accept the value (the M price must be above 0, in whole cents and below the website’s limit); the price didn’t change');
    for (const [a, e] of [['L fiyatı kuruşu tam ve sitenin üst sınırının altında olmalı', 'the L price must be in whole cents and below the website’s limit'], ['menü durumu', 'menu status'], ['kullanıcı adı', 'user name'], ['kalem kimliği', 'item ID'], ['gönderilecek değişiklik yok', 'no change to send'], ['istek gövdesi', 'request body'], ['beklenen değer', 'expected value'], ['geçersiz alan', 'invalid field'], ['priceMinorXl', 'priceMinorXl']] as const)
      expect(alan(a)).toBe(`The website didn’t accept the value (${e}); the price didn’t change`);
    // Panelin yeni bir alan sözü: cümle yarım çevrilmez
    expect(alan('yeni bir söz')).toBe('Site değeri kabul etmedi (yeni bir söz); fiyat değişmedi.');
  });

  it('tanınmayan panel nedeni: cümle yarım çevrilmez', () => {
    for (const m of ['M fiyatı yazıldı, L yazılamadı: Yeni bir panel nedeni', "M fiyatı yazıldı, L yazılamadı: Yeni bir panel nedeni (Liman bugünkü fiyatında sabitlendi; fiyatı değişmedi, Fiyatlar › Sabitleme'den geri alınabilir)"]) expect(satir(m)).toBe(m);
  });
});

describe('Roller sekmesi: ekranda olmayan yetki gönderilen sette durur', () => {
  // Mağazanın kasası masa, bar ve garson yetkilerini de taşır; İngilizce ekran onları çizmez
  const kasanin = ROLE_DEFAULTS.mudur;
  it('kasanın seti, işaretlenen yetki dışında aynen gider', () => {
    for (const p of ALL_PERMISSIONS) {
      const sonra = y.yetkiCevir(kasanin, p);
      expect([...sonra].sort()).toEqual(kasanin.includes(p) ? kasanin.filter((x) => x !== p).sort() : [...kasanin, p].sort());
      expect([...y.yetkiCevir(sonra, p)].sort()).toEqual([...kasanin].sort());
    }
  });
  it('çizim için süzülen liste komuta girmez', () => {
    const kaynak = readFileSync('src/pages/kontrol/RollerSekmesi.tsx', 'utf8');
    expect(kaynak).toContain('const izinler = taslak[x.rol]!;');
    expect(kaynak).toContain("gonder({ tur: 'rol.yetki', veri: { rol: x.rol, izinler } })");
    expect(kaynak).toContain('[r.rol]: yetkiCevir(x[r.rol] ?? taban(r), p)');
    // Taslağa yalnız işaret, "Varsayılana dön" (bütün yetkilerle) ve vazgeçme yazar
    expect(kaynak.match(/setTaslak\(/g)).toHaveLength(4);
  });
});
