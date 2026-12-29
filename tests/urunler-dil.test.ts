import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { cevir, type DilAnahtari, en, etkinDiliKur, tr } from '@shared/dil';
import { type AvailabilityResultDTO, availabilityNotice } from '@shared/tukendi';
import { type MenuKipi, urunDuzenlemeYeri } from '@shared/urun-kaynagi';

/**
 * Yönetim › Ürünler ve yönetim kabuğu İngilizce (KS25, KP-33a): ekranın metinleri sözlükten (`urunler.*`, `yonetim.*`);
 * Türkçesi eski sabit metnin harfi harfine aynısı, İngilizcesinde Türkçe yok. Türkçe kasanın çizimi önceki sürümle bayt
 * bayt aynı (geçici aynılık koşusu, PR'da); İngilizce mağaza kasasının ekranı tarayıcıda (`e2e/perakende.mjs` `yonetimIngilizce`)
 */
const root = join(__dirname, '..');
const read = (p: string) => readFileSync(join(root, p), 'utf8');
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const load = (p: string): Promise<any> => import(/* @vite-ignore */ join(root, p));
type Ceviri = (k: DilAnahtari, d?: Record<string, string | number>) => string;
const trT: Ceviri = (k, d) => cevir('tr', k, d);
const enT: Ceviri = (k, d) => cevir('en', k, d);
const TURKCE_HARF = /[çğıöşüÇĞİÖŞÜ]/;

/** Eski ekranın metinleri (MenuAdmin, sections, AdminShell, AdminPage, yönetim ui'si; KS25 öncesi): sözlüğün Türkçesi bunların aynısı */
const ESKI: [DilAnahtari, string][] = [
  ['urunler.baslik', 'Ürünler'],
  ['urunler.alinamadi', 'Ürünler alınamadı'],
  ['urunler.durum.kaldirildi', 'Menüden kaldırıldı'],
  ['urunler.durum.gizli', 'POS’ta gizli'],
  ['urunler.degisim.yeni', 'Yeni'],
  ['urunler.degisim.fiyat', 'Fiyat'],
  ['urunler.degisim.ad', 'Ad'],
  ['urunler.degisim.kdv', 'KDV'],
  ['urunler.degisim.boy', 'Boy'],
  ['urunler.degisim.kalkti', 'Satışta değil'],
  ['urunler.degisim.geri', 'Yeniden satışta'],
  ['urunler.degisim.kaldirildi', 'Menüden kaldırıldı'],
  ['urunler.degisim.menude', 'Yeniden menüde'],
  ['urunler.degisim.diger', 'Diğer'],
  ['urunler.ve', '{bas} ve {son}'],
  ['urunler.alan.satisDurumu', 'satış durumu'],
  ['urunler.alan.istasyon', 'istasyon'],
  ['urunler.alan.kisaAd', 'kısa ad'],
  ['urunler.alan.porsiyon', 'porsiyon'],
  ['urunler.alan.yerelUrunler', 'yerel ürünler'],
  ['urunler.alan.tukendi', 'tükendi'],
  ['urunler.aciklama.kaynakta', 'Ad, fiyat ve KDV {yer} değişir; burada {alanlar}'],
  ['urunler.yer.site', 'laffogato.net\'in panelinde'],
  ['urunler.yer.panel', 'Asil yönetim panelinde (Ürünler)'],
  ['urunler.yer.ikisi', '{site} ya da {panel}'],
  ['urunler.esitlendiUyari', 'Menü eşitlendi; {uyari}'],
  ['urunler.siteDegismemis', 'Site menüsü değişmemiş'],
  ['urunler.esitlendi', 'Menü eşitlendi: {yeni} yeni, {guncel} güncel'],
  ['urunler.paneldeAc', 'Asil yönetim panelinde aç'],
  ['urunler.sutun.urun', 'Ürün'],
  ['urunler.sutun.kategori', 'Kategori'],
  ['urunler.sutun.fiyat', 'Fiyat'],
  ['urunler.sutun.kdv', 'KDV'],
  ['urunler.sutun.porsiyon', 'Porsiyon'],
  ['urunler.sutun.durum', 'Durum'],
  ['urunler.maliyet', 'maliyet {tutar}'],
  ['urunler.oran', '%{oran}'],
  ['urunler.sikKullanilan', 'Sık kullanılan'],
  ['urunler.menuyuYenile', 'Menüyü yenile'],
  ['urunler.yerelUrun', 'Yerel ürün'],
  ['urunler.siteyleEsitle', 'Siteyle eşitle'],
  ['urunler.sitedeEkle', 'Sitede ürün ekle'],
  ['urunler.durumEtiketi', 'Ürün durumu'],
  ['urunler.sekme.tumu', 'Tümü'],
  ['urunler.sekme.kaldirilan', 'Kaldırılanlar'],
  ['urunler.ara', 'Ürün ya da kısa ad ara'],
  ['urunler.butunKategoriler', 'Bütün kategoriler'],
  ['urunler.gizliEki', ' (gizli)'],
  ['urunler.kaynak', 'Kaynak'],
  ['urunler.butunKaynaklar', 'Bütün kaynaklar'],
  ['urunler.sitedenVeYerel', 'Siteden ve yerel'],
  ['urunler.kaynakSayili', '{kaynak} ({sayi})'],
  ['urunler.sayac', '{sayi} ürün'],
  ['urunler.kategoriGorunuyor', '{ad} POS’ta yeniden görünüyor'],
  ['urunler.kategoriGizlendi', '{ad} POS’ta gizlendi; ürünleri kasada görünmez'],
  ['urunler.eylemler', '{ad} eylemleri'],
  ['urunler.hizliBakis', 'Hızlı bakış ve düzenle'],
  ['urunler.siktanCikar', 'Sık kullanılandan çıkar'],
  ['urunler.sigaEkle', 'Sık kullanılana ekle'],
  ['urunler.siktanCikti', 'Sık kullanılandan çıktı'],
  ['urunler.sigaEklendi', 'Sık kullanılana eklendi'],
  ['urunler.posGoster', 'POS’ta göster'],
  ['urunler.posGizle', 'POS’ta gizle'],
  ['urunler.suAnGizli', 'şu an gizli'],
  ['urunler.bos.baslik', 'Menüde ürün yok'],
  ['urunler.yerelUrunEkle', 'Yerel ürün ekle'],
  ['urunler.bos.site', 'Ürünler {yer} eklenir; eşitleyince buraya gelir'],
  ['urunler.bos.panel', 'Ürünler {yer} eklenir; gün açıkken kasaya gelir'],
  ['urunler.bos.magaza', 'Ürünler kasada gün açılınca gelir'],
  ['urunler.bos.yerel', 'Kasada satılan ürünleri yerel ürün olarak ekleyin'],
  ['urunler.bos.arama', '“{q}” ile eşleşen ürün yok'],
  ['urunler.bos.suzgec', 'Bu süzgeçte ürün yok'],
  ['urunler.suzgeciTemizle', 'Süzgeci temizle'],
  ['urunler.bos.ipucu', 'Aramayı ya da süzgeçleri değiştirin'],
  ['urunler.not.baslik', 'Menü nasıl çalışır'],
  ['urunler.not.site', 'Ürünler {yer} eklenir; site, uygulama ve kasa aynı menüyü okur. Süt, şurup ve shot site kodundaki sabit listeden gelir; kasaya özel seçenek grubu Seçenekler’de ya da ürünün çekmecesinde (Yeni grup) açılır.'],
  ['urunler.not.yerelHizmet', 'Yerel ürün yalnız kafede satılan hizmetler içindir (karaoke, etkinlik ücreti gibi).'],
  ['urunler.not.siteBaglantisi', 'Site bağlantısı ({adres}) yoksa sitede eklenen ürün kasaya gelmez. Ayrıntı: {belge}'],
  ['urunler.not.panel', 'Ürünler {yer} eklenir; kasa panelin menüsünü gün açıkken alır.'],
  ['urunler.not.yerel', 'Ürünler kasada yerel ürün olarak eklenir.'],
  ['urunler.not.secenek', ' Seçenek grubu Seçenekler’de ya da ürünün çekmecesinde (Yeni grup) açılır.'],
  ['urunler.not.herZaman', '{alanlar} her zaman kasada değişir.'],
  ['urunler.siteMenusu', 'Site menüsü'],
  ['urunler.onizleme.degisiklikYok', 'Son eşitlemeden beri sitede değişiklik yok'],
  ['urunler.onizleme.ozet', '{urun} ürün · {degisiklik} değişiklik'],
  ['urunler.uygula', 'Değişiklikleri uygula'],
  ['urunler.yeniKategoriler', 'Yeni kategoriler: '],
  ['urunler.ayni', 'AsilPOS menüsü sitedekiyle aynı'],
  ['urunler.kategori.panel', 'Asil paneli kategorisi'],
  ['urunler.kategori.site', 'Site kategorisi'],
  ['urunler.renk', 'Renk'],
  ['urunler.istasyon', 'İstasyon'],
  ['urunler.istasyonYok', 'Yok (bara ya da mutfağa gitmez)'],
  ['urunler.adGerekli', 'Ad gerekli'],
  ['urunler.fiyatGerekliKesirli', 'Fiyat gerekli (ör. 85 ya da 85,50)'],
  ['urunler.fiyatGerekli', 'Fiyat gerekli (ör. {ornek})'],
  ['urunler.kaydedildi', '{ad} kaydedildi'],
  ['urunler.eklendi', '{ad} eklendi'],
  ['urunler.kaldirilsin', '{ad} kaldırılsın mı'],
  ['urunler.kaldirNot', 'Satıldıysa gizlenir, hiç satılmadıysa silinir'],
  ['urunler.urunuKaldir', 'Ürünü kaldır'],
  ['urunler.kaldirildi', '{ad} kaldırıldı'],
  ['urunler.ayrinti', '{ad} ayrıntısı'],
  ['urunler.yeniYerel', 'Yeni yerel ürün'],
  ['urunler.yalnizAsilpos', 'Yalnız AsilPOS’ta satılan ürün'],
  ['urunler.yalnizAsilposKaraoke', 'Yalnız AsilPOS’ta satılan ürün (karaoke, etkinlik ücreti gibi)'],
  ['urunler.altBaslik', '{kaynak} · {kategori}'],
  ['urunler.kaydet', 'Kaydet'],
  ['urunler.satisDurumu', 'Satış durumu'],
  ['urunler.fiyatML', 'Fiyat (M / L)'],
  ['urunler.kdvDahil', '%{oran} KDV dahil'],
  ['urunler.marj', ' · KDV hariç marj %{marj}'],
  ['urunler.marjM', ' · KDV hariç marj %{marj} (M)'],
  ['urunler.menudenKaldirildi', 'Bu şubenin menüsünden kaldırıldı'],
  ['urunler.satisEkranindaYok', 'satış ekranında yok'],
  ['urunler.siteDeGuncellenir', 'site de güncellenir'],
  ['urunler.adFiyatKdv', 'Ad, fiyat ve KDV'],
  ['urunler.kasaAlanlari', 'Kasa alanları'],
  ['urunler.urunBilgisi', 'Ürün bilgisi'],
  ['urunler.form.ad', 'Ad'],
  ['urunler.form.fiyat', 'Fiyat ({simge})'],
  ['urunler.form.fiyatIpucu', 'M ya da tek boy'],
  ['urunler.form.fiyatL', 'L fiyatı ({simge})'],
  ['urunler.form.fiyatLIpucu', 'boşsa tek boy'],
  ['urunler.form.hizmet', 'Hizmet ürünü'],
  ['urunler.form.hizmetKaraoke', 'Karaoke, etkinlik ücreti gibi'],
  ['urunler.form.hizmetMagaza', 'Montaj, teslimat ücreti gibi'],
  ['urunler.form.kisaAd', 'Kısa ad'],
  ['urunler.form.kisaAdIpucu', 'düğme ve fişte'],
  ['urunler.form.panelAdi', 'Asil paneli adı'],
  ['urunler.form.boyEki', 'boy eki eklenir'],
  ['urunler.form.adBoy', 'boşsa AD BOY'],
  ['urunler.form.panelAdiOrnek', 'Ör. LATTE'],
  ['urunler.form.kategoriden', 'Kategoriden'],
  ['urunler.form.kdvRet', 'Pavo %{oran} KDV’li satışı reddetti. Ürünün doğru oranı %{oran} ise değiştirmek fişe yanlış oran yazar; değiştirirseniz sorun çözülünce geri alın'],
  ['urunler.form.porsiyon', 'Günlük porsiyon'],
  ['urunler.form.porsiyonIpucu', 'boşsa sınırsız'],
  ['urunler.form.secenekGruplari', 'Seçenek grupları'],
  ['urunler.form.yeniGrup', 'Yeni grup'],
  ['urunler.form.grupNotu', 'Kaydedince grup bu ürün için seçilir; ürünü kaydedince bağlanır'],
  ['urunler.form.grupEklendi', '{ad} grubu eklendi; ürünü kaydedince bağlanır'],
  ['urunler.bildirim.acildi', '{ad} satışa açıldı'],
  ['urunler.bildirim.tukendi', '{ad} tükendi'],
  ['urunler.bildirim.kuyrukSite', '{durum}. Site şu an yanıt vermiyor: kasada uygulandı, site düzelince güncellenecek'],
  ['urunler.bildirim.kuyrukInternet', '{durum}. İnternet yok: kasada uygulandı, site internet gelince güncellenecek'],
  ['urunler.bildirim.guncellendi', '{durum}; site ve uygulama da güncellendi'],
  ['urunler.bildirim.anahtarYok', '{durum}; site anahtarı yok, yalnız AsilPOS'],
  ['urunler.bildirim.baglantiYok', '{durum}; site bağlantısı kurulmadı, yalnız AsilPOS'],
  ['yonetim.bolum.genel.ad', 'Genel bakış'],
  ['yonetim.bolum.genel.aciklama', 'Bugünün rakamları, dikkat isteyenler, sistem sağlığı'],
  ['yonetim.bolum.raporlar.ad', 'Raporlar'],
  ['yonetim.bolum.raporlar.aciklama', 'Ciro, ürün, saat, personel ve Asil paneline aktarım'],
  ['yonetim.bolum.menu.ad', 'Ürünler'],
  ['yonetim.bolum.menu.aciklama', 'Satışta, tükendi, istasyon, kısa ad, site eşitlemesi'],
  ['yonetim.bolum.secenekler.ad', 'Seçenek ve happy hour'],
  ['yonetim.bolum.secenekler.aciklama', 'Süt, şurup, shot grupları ve indirim saatleri'],
  ['yonetim.bolum.malGirisi.ad', 'Mal girişi'],
  ['yonetim.bolum.malGirisi.aciklama', 'Faturasız gelen malı Asil paneline yazma'],
  ['yonetim.bolum.masaPlani.ad', 'Masa planı'],
  ['yonetim.bolum.masaPlani.aciklama', 'Bölümler, masalar, karaoke odası'],
  ['yonetim.bolum.musteriEkrani.ad', 'Müşteri ekranı'],
  ['yonetim.bolum.musteriEkrani.aciklama', 'Tema, görseller, karşılama ve teşekkür metni, duyurular, karekod'],
  ['yonetim.bolum.odeme.ad', 'Ödeme türleri'],
  ['yonetim.bolum.odeme.aciklama', 'Nakit, kart, yemek kartları, açık hesap'],
  ['yonetim.bolum.personel.ad', 'Personel'],
  ['yonetim.bolum.personel.aciklama', 'PIN, rol, kişiye özel yetki, indirim sınırı'],
  ['yonetim.bolum.roller.ad', 'Roller ve yetkiler'],
  ['yonetim.bolum.roller.aciklama', 'Rol başına yetki seti, kör kasa, kasadan tükendi'],
  ['yonetim.bolum.yazarkasa.ad', 'Yazarkasa POS'],
  ['yonetim.bolum.yazarkasa.aciklama', 'Pavo eşleştirme, Token, eğitim cihazı, kısım eşlemesi'],
  ['yonetim.bolum.entegrasyon.ad', 'Site ve Asil paneli'],
  ['yonetim.bolum.entegrasyon.aciklama', 'Menü eşitleme, online siparişler, gün sonu gönderimi'],
  ['yonetim.bolum.platformlar.ad', 'Paket platformları'],
  ['yonetim.bolum.platformlar.aciklama', 'Yemeksepeti, Getir, Trendyol Go, Migros ve hazırlık süresi'],
  ['yonetim.bolum.baglantiBilgileri.ad', 'Bağlantı bilgileri'],
  ['yonetim.bolum.baglantiBilgileri.aciklama', 'Asil paneli, Uzaktan, site, Token ve platform adresleri, anahtarları'],
  ['yonetim.bolum.ag.ad', 'Ağ ve uzaktan erişim'],
  ['yonetim.bolum.ag.aciklama', 'Tablet ve telefon adresi, karekod, Tailscale ile dışarıdan canlı erişim'],
  ['yonetim.bolum.ayarlar.ad', 'Ayarlar ve yedek'],
  ['yonetim.bolum.ayarlar.aciklama', 'Servis modu, işletme, kilit, gün sonu, yedekler'],
  ['yonetim.bolum.denetim.ad', 'Denetim kaydı'],
  ['yonetim.bolum.denetim.aciklama', 'İptal, ikram, indirim, kasa ve gün sonu izi'],
  ['yonetim.bolum.hataKaydi.ad', 'Hata kaydı'],
  ['yonetim.bolum.hataKaydi.aciklama', 'Kasanın beklenmeyen hataları, destek için'],
  ['yonetim.grup.genel', 'Genel'],
  ['yonetim.grup.menu', 'Menü'],
  ['yonetim.grup.salon', 'Salon ve kasa'],
  ['yonetim.grup.ekip', 'Ekip'],
  ['yonetim.grup.baglanti', 'Bağlantılar'],
  ['yonetim.grup.sistem', 'Sistem'],
  ['yonetim.sitesiz.menu.aciklama', 'Satışta, tükendi, istasyon, kısa ad'],
  ['yonetim.sitesiz.masaPlani.aciklama', 'Bölümler, masalar, kişi ve şekil'],
  ['yonetim.sitesiz.entegrasyon.ad', 'Asil paneli'],
  ['yonetim.sitesiz.entegrasyon.aciklama', 'Menü, gün sonu gönderimi'],
  ['yonetim.sitesiz.baglantiBilgileri.aciklama', 'Asil paneli, Uzaktan, Token ve platform adresleri, anahtarları'],
  ['yonetim.aciklama', 'Menü, masa planı, personel, cihazlar ve bağlantılar'],
  ['yonetim.sayac.menu', '{sayi} ürün tükendi'],
  ['yonetim.sayac.entegrasyon', '{sayi} sorun'],
  ['yonetim.patronaDon', 'Patron paneline dön'],
  ['yonetim.kasayaDon', 'Kasa ekranlarına dön'],
  ['yonetim.eylemler', 'Eylemler'],
  ['yonetim.sikiGorunum', 'Sıkı görünüm'],
  ['yonetim.sikiGorunumAcik', 'Sıkı görünüm açık'],
  ['yonetim.liste', 'Yönetim listesi'],
  ['yonetim.kopuk', 'Kopuk'],
  ['yonetim.kopukIpucu', 'Canlı güncellemeler gelmiyor; bağlantı gelince kendiliğinden yenilenir'],
  ['yonetim.kayitYok', 'Henüz kayıt yok'],
  ['yonetim.kurulumAdimlari', 'Kurulum adımları'],
];

afterEach(() => etkinDiliKur('tr'));

describe('sözlük', () => {
  it('Türkçe değerler eski metnin aynısı; anahtarların hepsi listede', () => {
    for (const [k, v] of ESKI) expect(tr[k], k).toBe(v);
    const anahtarlar = Object.keys(tr).filter((k) => k.startsWith('urunler.') || k.startsWith('yonetim.'));
    expect(anahtarlar.sort()).toEqual(ESKI.map(([k]) => k).sort());
  });

  it('her anahtarın İngilizcesi var, Türkçe harf yok, yer tutucular aynı', () => {
    const yt = (x: string) => [...x.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();
    for (const [k] of ESKI) {
      expect(en[k], k).toBeTruthy();
      expect(en[k]!, k).not.toMatch(TURKCE_HARF);
      expect(yt(en[k]!), k).toEqual(yt(tr[k]));
    }
  });
});

describe('Ürünler ekranının yardımcıları', () => {
  const SITE: AvailabilityResultDTO[] = [{ site: 'guncellendi' }, { site: 'bagli_degil' }, { site: 'anahtar_yok' }, { site: 'baglanti_yok' }, { site: 'kuyrukta', neden: 'internet' }, { site: 'kuyrukta', neden: 'site' }, { site: 'kuyrukta' }];

  it('Tükendi / Satışa aç bildirimi: Türkçesi ortak bildirimin (admin) aynısı, İngilizcesi Türkçesiz', async () => {
    const { stokBildirimi } = await load('src/pages/admin/MenuAdmin.tsx');
    for (const r of SITE)
      for (const active of [true, false]) {
        expect(stokBildirimi(trT, 'Latte', active, r), JSON.stringify([r, active])).toEqual(availabilityNotice('Latte', active, r, { admin: true }));
        const e = stokBildirimi(enT, 'Latte', active, r);
        expect(e.tone).toBe(availabilityNotice('Latte', active, r, { admin: true }).tone);
        expect(e.text).not.toMatch(TURKCE_HARF);
      }
    expect(stokBildirimi(enT, 'Cotton Pillow', false, { site: 'bagli_degil' }).text).toBe('Cotton Pillow is sold out');
  });

  it('düzenleme yeri: Türkçesi urunDuzenlemeYeri\'nin aynısı, her kaynak ve kipte', async () => {
    const { duzenlemeYeri } = await load('src/pages/admin/MenuAdmin.tsx');
    for (const kaynak of ['panel', 'laffogato', null])
      for (const kip of ['site', 'karma', 'panel', undefined] as (MenuKipi | undefined)[]) {
        expect(duzenlemeYeri(trT, kaynak, kip)).toBe(urunDuzenlemeYeri(kaynak, kip));
        expect(duzenlemeYeri(enT, kaynak, kip)).not.toMatch(TURKCE_HARF);
      }
    expect(duzenlemeYeri(enT, 'laffogato', 'karma')).toBe('in the laffogato.net panel or in the Asil admin panel (Products)');
  });
});

describe('yönetim kabuğu', () => {
  it('bölüm ve grup adları seçili dilde: Türkçede eski adlar, İngilizcede sözlük; sitesiz adlar da', async () => {
    const { ADMIN_GROUPS, ADMIN_SECTIONS, visibleSections } = await load('src/components/admin/sections.ts');
    const hepsi = () => true;
    etkinDiliKur('tr');
    const trAdlar = ADMIN_SECTIONS.map((s: { label: string; desc: string }) => [s.label, s.desc]);
    expect(trAdlar.find(([a]: string[]) => a === 'Ürünler')).toEqual(['Ürünler', 'Satışta, tükendi, istasyon, kısa ad, site eşitlemesi']);
    expect(ADMIN_GROUPS.map((g: { label: string }) => g.label)).toEqual(['Genel', 'Menü', 'Salon ve kasa', 'Ekip', 'Bağlantılar', 'Sistem']);
    expect(visibleSections(hepsi, false).find((s: { key: string }) => s.key === 'entegrasyon')).toMatchObject({ label: 'Asil paneli', desc: 'Menü, gün sonu gönderimi', keywords: 'senkron asil paneli' });
    etkinDiliKur('en');
    for (const s of ADMIN_SECTIONS as { key: string; label: string; desc: string }[]) {
      expect(s.label, s.key).not.toMatch(TURKCE_HARF);
      expect(s.desc, s.key).not.toMatch(TURKCE_HARF);
    }
    for (const s of visibleSections(hepsi, false) as { key: string; label: string; desc: string }[]) expect(`${s.label} ${s.desc}`, s.key).not.toMatch(TURKCE_HARF);
    expect(ADMIN_GROUPS.map((g: { label: string }) => g.label)).toEqual(['General', 'Menu', 'Floor and till', 'Team', 'Connections', 'System']);
    expect(ADMIN_SECTIONS.find((s: { key: string }) => s.key === 'menu').label).toBe('Products');
  });

  it('boş ürün listesi: ürünü panelden gelen mağazada gün açılınca geleceği yazar, öbür kasalarda bugünkü üç metin', () => {
    const kaynak = read('src/pages/admin/MenuAdmin.tsx').replace(/\s+/g, ' ');
    expect(kaynak).toContain("{magaza && kip === 'panel' ? t('urunler.bos.magaza') : siteUrl ? t('urunler.bos.site',");
    expect(cevir('en', 'urunler.bos.magaza')).toBe('Products arrive when the day is opened on the till');
  });

  it('ekranların kaynağında yorum dışında Türkçe metin kalmadı (arama sözcükleri hariç)', () => {
    for (const f of ['src/pages/admin/MenuAdmin.tsx', 'src/components/admin/AdminShell.tsx', 'src/components/admin/sections.ts', 'src/pages/admin/AdminPage.tsx', 'src/components/admin/ui.tsx']) {
      const satirlar = read(f)
        .replace(/\{\/\*[\s\S]*?\*\/\}/g, '')
        .replace(/\/\*[\s\S]*?\*\//g, '')
        .split('\n')
        .map((l) => l.replace(/(^|[^:'"`])\/\/.*$/, '$1'))
        .filter((l) => TURKCE_HARF.test(l) && !/\bkeywords\b/.test(l));
      expect(satirlar, f).toEqual([]);
    }
  });
});
