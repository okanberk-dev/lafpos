import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { createElement, type FC } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { buyuk, cevir, type DilAnahtari, doldur, en, etkinDil, etkinDiliKur, kucuk, t, tr } from '@shared/dil';
import { ROLE_LABELS } from '@shared/permissions';
import { ApiError, errorMessage, hataCevirisi, statusMessage } from '../src/lib/api';
import { navAriaLabel, navMetni, POS_NAV, SALE_NAV } from '../src/lib/nav';
import { INSTALL_HINT } from '../src/lib/pwa-yol';
import { VOLUME_STEPS } from '../src/lib/siteAlerts';

/**
 * Kasada dil seçimi (KP-7): Türkçe kaynak ve varsayılan, İngilizcesi sözlükten; eksik anahtar Türkçeye düşer. Türkçe
 * ekran metni bu altyapıyla değişmez (sözlüğün Türkçesi eski metnin aynısı)
 */
const root = join(__dirname, '..');
const read = (p: string) => readFileSync(join(root, p), 'utf8');
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const load = (p: string): Promise<any> => import(/* @vite-ignore */ join(root, p));
// Dil mağazası (src/lib/dil.ts) yol değişkeniyle: testlerin tsconfig'i DOM tiplerini derlemez (src/lib/hooks.ts)
const { DIL_PREF, dilOku, initDil, useDil, uzunTarih, varsayilanDil } = (await load('src/lib/dil.ts')) as {
  DIL_PREF: string;
  dilOku: () => string;
  initDil: () => void;
  useDil: { getState: () => { dil: string; setDil: (d: string) => void }; setState: (s: { dil: string }) => void };
  uzunTarih: (date: string, dil: string) => string;
  varsayilanDil: () => string;
};

/**
 * Çevrilen ekranlar: giriş, tuş takımı, ana menü, ray ve kabuğun durumu, Araçlar çekmecesi ve giriş akışının hataları; mağaza
 * ürün bilgileri ve satış birimleri (KP-13; tests/urun-alanlari-dil.test.ts); stok, işlem kodu, satış ekranı, ödeme sonucu ve
 * İade (ekranı, fişi, Z bloğu, ayarı); açılış ekranı, sunucuya bağlanılamadı, internet rozeti, güncelleme teklifi ve kabuğun
 * şeritleri (KS04; tests/ekran-dili.test.ts); yetkili onayı, indirim ve neden pencereleri, ortak parçalar ve kapanış
 * hatırlatması (KS07; tests/onay-pencereleri-dil.test.ts); yönetimin yazarkasa, Asil yönetim paneli ve site, müşteri ekranı,
 * salon planı, seçenek, mal girişi ve paket platformları ekranları (tests/yonetim-dil-kafe.test.ts); kafenin satış, masa, ödeme, bar, rezervasyon ve gün sonu
 * ekranları (tests/kafe-satis-dil.test.ts)
 */
const CEVRILEN_ONEKLER = ['dil.', 'giris.', 'numpad.', 'nav.', 'ray.', 'kabuk.', 'rol.', 'cekmece.', 'ses.', 'hata.', 'magazaUrun.', 'satisBirimi.', 'stok.', 'islemKodu.', 'perakende.', 'odemeSonuc.', 'iade.', 'fis.', 'acilis.', 'guncelleme.', 'ui.', 'onay.', 'yetki.', 'indirim.', 'neden.', 'kapanis.', 'siparisler.', 'musteriEkrani.', 'urunler.', 'yonetim.', 'personel.', 'roller.', 'yetkiGrubu.', 'odemeTurleri.', 'ayarlar.', 'demo.', 'musteriler.', 'lisans.', 'surumSecimi.', 'kasaBilgisayari.', 'deneme.', 'genel.', 'rapor.', 'patron.', 'sunucu.', 'tukenen.', 'palet.', 'hataKaydi.', 'denetim.', 'ag.', 'kasaAcilis.', 'baglanti.', 'kontrol.', 'uzaktan.', 'hesap.', 'ikiAdim.', 'uzakGiris.', 'masalar.', 'oda.', 'siparis.', 'sepet.', 'adisyonGrup.', 'cirodisi.', 'cagri.', 'canli.', 'hazirAd.', 'rezOdeme.', 'urunPaneli.', 'secenek.', 'numarator.', 'onlineSerit.', 'hazirSerit.', 'yeniSatis.', 'masaIslem.', 'odenmez.', 'yazarkasa.', 'odeme.', 'calisanlar.', 'denemeGunu.', 'gunFoto.', 'siteUyari.', 'platformSerit.', 'barEkrani.', 'egitimCihazi.', 'rezervasyon.', 'cagriEkrani.', 'merkez.', 'indir.', 'tumu.', 'ayarFarki.', 'ikiz.', 'servisModu.', 'paketAnahtar.', 'uzAsistan.', 'asistanKarti.', 'asistanKurulum.', 'asistan.', 'yardim.', 'csv.', 'demoSerit.', 'entegre.', 'musteriEkraniAyar.', 'masaPlani.', 'malGirisi.', 'paketPlatform.', 'uyari.', 'uyariKod.', 'paraUyari.', 'hataSiniri.', 'sonUyari.'];
const CEVRILEN_DOSYALAR = ['src/lib/print.tsx', 'src/pages/LoginPage.tsx', 'src/components/AppShell.tsx', 'src/components/ToolsDrawer.tsx', 'src/components/ui/Numpad.tsx', 'src/components/DilSecimi.tsx', 'src/pages/admin/StokAdmin.tsx', 'src/components/IslemKoduAlani.tsx', 'src/pages/cash/IslemKodlari.tsx', 'src/pages/order/perakende/PerakendeSatis.tsx', 'src/pages/order/perakende/SatirPenceresi.tsx', 'src/pages/order/perakende/GrupPenceresi.tsx', 'src/pages/order/perakende/MusteriEkraniPenceresi.tsx', 'src/pages/order/perakende/BekleyenSatislar.tsx', 'src/pages/IadePage.tsx', 'src/App.tsx', 'src/components/Acilis.tsx', 'src/lib/acilis.ts', 'src/components/InternetBadge.tsx', 'src/components/UpdateOffer.tsx', 'src/lib/approval.tsx', 'src/pages/order/TableOps.tsx', 'src/components/ui/Confirm.tsx', 'src/components/ui/Button.tsx', 'src/components/ui/Field.tsx', 'src/components/ui/misc.tsx', 'src/components/ui/PasswordInput.tsx', 'src/components/ui/SwipeRow.tsx', 'src/components/ui/bell.ts', 'src/components/ClosingReminder.tsx', 'src/pages/OrdersPage.tsx', 'src/pages/orders/ClosedOrders.tsx', 'src/pages/admin/MenuAdmin.tsx', 'src/pages/admin/AdminPage.tsx', 'src/components/admin/AdminShell.tsx', 'src/components/admin/ui.tsx', 'src/pages/admin/UsersAdmin.tsx', 'src/pages/admin/RolesAdmin.tsx', 'src/pages/admin/StaffLink.tsx', 'src/pages/admin/PaymentsAdmin.tsx', 'src/pages/admin/SettingsAdmin.tsx', 'src/components/admin/PrinterCard.tsx', 'src/components/admin/CloudBackupCard.tsx', 'src/components/admin/UpdateCard.tsx', 'src/components/admin/DenemeCard.tsx', 'src/demo/DemoBar.tsx', 'src/demo/DemoRolePicker.tsx', 'src/components/admin/SurumSecimi.tsx', 'src/components/admin/KasaBilgisayariCard.tsx', 'src/pages/reports/ReportsPage.tsx', 'src/pages/admin/OverviewAdmin.tsx', 'src/pages/patron/PatronPage.tsx', 'src/pages/patron/TodayStats.tsx', 'src/pages/patron/KiyasDokum.tsx', 'src/pages/patron/KeelPanel.tsx', 'src/components/admin/SetupCard.tsx', 'src/components/charts.tsx', 'src/lib/period.ts', 'src/lib/reportLabels.ts', 'src/lib/compareText.ts', 'src/lib/lafmaliyet.ts', 'shared/gun-durumu.ts', 'src/components/SoldOutDialog.tsx', 'src/components/CommandPalette.tsx', 'src/pages/admin/HataKaydiAdmin.tsx', 'src/pages/admin/AuditAdmin.tsx', 'src/pages/admin/NetworkAdmin.tsx', 'src/components/admin/AcilisAdimlari.tsx', 'src/pages/admin/ConnectionsAdmin.tsx', 'src/components/admin/NotifyCard.tsx', 'shared/baglanti.ts', 'src/pages/kontrol/KontrolPage.tsx', 'src/pages/kontrol/ortak.tsx', 'src/pages/kontrol/yardimci.ts', 'src/pages/kontrol/MenuSekmesi.tsx', 'src/pages/kontrol/MenuDuzeni.tsx', 'src/pages/kontrol/FiyatPenceresi.tsx', 'src/pages/kontrol/YerelFiyatPenceresi.tsx', 'src/pages/kontrol/TopluPenceresi.tsx', 'src/pages/kontrol/GorselPenceresi.tsx', 'src/pages/kontrol/KasaSekmesi.tsx', 'src/pages/kontrol/KasaGunAyarlari.tsx', 'src/pages/kontrol/MenuKaynagiKarti.tsx', 'src/pages/kontrol/SubelerYanYana.tsx', 'src/pages/kontrol/UzaktanYonetimKarti.tsx', 'src/pages/kontrol/EkipSekmesi.tsx', 'src/pages/kontrol/RollerSekmesi.tsx', 'src/pages/kontrol/ErisimSekmesi.tsx', 'src/pages/kontrol/GecmisSekmesi.tsx', 'src/pages/kontrol/HesapSekmesi.tsx', 'src/pages/kontrol/SurumBolumu.tsx', 'src/pages/RemoteLoginPage.tsx', 'src/components/RemoteShopPicker.tsx', 'src/lib/remote.ts', 'shared/panel-fiyat.ts', 'src/lib/deneme-fisi.tsx', 'src/components/QrCode.tsx', 'shared/karaoke.ts', 'shared/odeme-fisi.ts', 'shared/odeme-onay.ts', 'shared/yemek-karti.ts', 'src/components/PlatformInbox.tsx', 'src/components/SiteInbox.tsx', 'src/lib/handoff.ts', 'src/lib/kafe-dil.ts', 'shared/paket-odemesi.ts', 'src/components/NedenGirdisi.tsx', 'src/lib/kasa-asistan.ts', 'src/lib/outbox.ts', 'src/lib/readyAlert.ts', 'src/lib/readyToHand.ts', 'src/lib/siteAlerts.ts', 'src/pages/CounterSalePage.tsx', 'src/pages/CustomersPage.tsx', 'src/pages/DevicePage.tsx', 'src/pages/FloorPage.tsx', 'src/pages/KitchenPage.tsx', 'src/pages/PickupBoardPage.tsx', 'src/pages/ReservationsPage.tsx', 'src/pages/cash/CashCount.tsx', 'src/pages/cash/DayClosePhoto.tsx', 'src/pages/cash/DeleteTrialDay.tsx', 'src/pages/cash/WorkedStaff.tsx', 'src/pages/cash/ZView.tsx', 'src/pages/order/CartPanel.tsx', 'src/pages/order/NumaratorModal.tsx', 'src/pages/order/OdenmezModal.tsx', 'src/pages/order/OkcPanel.tsx', 'src/pages/order/OnlineOrderBar.tsx', 'src/pages/order/OptionsModal.tsx', 'src/pages/order/OrderPage.tsx', 'src/pages/order/PaymentModal.tsx', 'src/pages/order/ProductPanel.tsx', 'src/pages/order/ReadyBar.tsx', 'src/pages/order/RoomBox.tsx', 'src/pages/order/cartGroups.ts', 'shared/kapanis-guncellemesi.ts', 'src/pages/cash/KapanisGuncellemesi.tsx', 'src/pages/MerkezPage.tsx', 'src/pages/DownloadPage.tsx', 'src/pages/patron/TumuPaneli.tsx', 'src/pages/patron/AyarFarki.tsx', 'src/components/TumuGate.tsx', 'src/lib/uzaktan-metni.ts', 'src/lib/nav.ts', 'src/lib/push.ts', 'shared/uzaktan-sube.ts', 'src/pages/kontrol/IkizKarti.tsx', 'src/pages/kontrol/PaketAnahtarKarti.tsx', 'src/pages/kontrol/AsistanKarti.tsx', 'src/pages/kontrol/KasaAsistaniKurulumu.tsx', 'src/pages/kontrol/AsistanPaneli.tsx', 'src/components/KasaAsistani.tsx', 'src/components/AsistanSorusu.tsx', 'src/pages/HelpPage.tsx', 'src/lib/faq-en.ts', 'src/components/DemoSerit.tsx', 'src/pages/admin/IntegrationAdmin.tsx', 'src/lib/kurulum-adimlari.ts', 'shared/panel-menu.ts', 'src/pages/admin/DisplayAdmin.tsx', 'src/pages/admin/FloorAdmin.tsx', 'src/pages/admin/OptionsAdmin.tsx', 'src/components/admin/OptionGroupEditor.tsx', 'src/pages/admin/MalGirisiAdmin.tsx', 'src/pages/admin/PlatformsAdmin.tsx', 'src/pages/admin/OkcAdmin.tsx', 'src/pages/admin/OkcKurulum.tsx', 'src/components/ParaUyarisi.tsx', 'src/components/HataSiniri.tsx', 'src/components/SonUyarilar.tsx', 'src/components/ui/Kopyala.tsx'];

const yerTutucular = (s: string) => [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();

describe('sözlük', () => {
  it("İngilizcede Türkçede olmayan anahtar yok (tip de denetler)", () => {
    for (const k of Object.keys(en)) expect(Object.hasOwn(tr, k), k).toBe(true);
  });

  it('çevrilen ekranların bütün anahtarlarının İngilizcesi var', () => {
    const eksik = Object.keys(tr).filter((k) => CEVRILEN_ONEKLER.some((o) => k.startsWith(o)) && !en[k as DilAnahtari]);
    expect(eksik).toEqual([]);
  });

  it('çevrilen dosyalarda kullanılan her anahtar sözlükte ve İngilizcesi var', () => {
    const kullanilan = new Set<string>();
    for (const f of CEVRILEN_DOSYALAR) for (const m of read(f).matchAll(/\b(?:t\(|cevir\(dil, )'([\w.]+)'/g)) kullanilan.add(m[1]);
    expect(kullanilan.size).toBeGreaterThan(40);
    for (const k of kullanilan) {
      expect(Object.hasOwn(tr, k), `${k} tr.ts'te yok`).toBe(true);
      expect(en[k as DilAnahtari], `${k} en.ts'te yok`).toBeTruthy();
    }
  });

  it('yer tutucular iki dilde aynı', () => {
    for (const [k, v] of Object.entries(en)) expect(yerTutucular(v!), k).toEqual(yerTutucular(tr[k as DilAnahtari]));
  });

  it('İngilizcede olmayan anahtar Türkçesine düşer; yer tutucu doldurulur', () => {
    const k: DilAnahtari = 'giris.ekip';
    const eski = en[k];
    delete en[k];
    try {
      expect(cevir('en', k)).toBe('Ekip');
    } finally {
      en[k] = eski;
    }
    expect(cevir('en', k)).toBe('Team');
    expect(cevir('tr', 'numpad.hane', { sayi: 4 })).toBe('4 hane girildi');
    expect(cevir('en', 'numpad.hane', { sayi: 4 })).toBe('4 digits entered');
    // Değeri verilmeyen yer tutucu olduğu gibi kalır
    expect(doldur('{a} ve {b}', { a: 1 })).toBe('1 ve {b}');
  });

  it('ödeme sonucunun Türkçesi eski metnin aynısı; mağazada çağrı satırı çizilmez', () => {
    expect([tr['odemeSonuc.kapandi'], tr['odemeSonuc.numara'], tr['odemeSonuc.cagri'], tr['odemeSonuc.yeniSatis'], tr['odemeSonuc.fisYazdir'], cevir('tr', 'odemeSonuc.pay', { pay: 2 }), cevir('tr', 'odemeSonuc.bahsisDahil', { tutar: '₺10,00' })]).toEqual([
      'Adisyon kapandı',
      'Sipariş numarası',
      'Hazır olunca çağrı ekranında görünür',
      'Yeni satış',
      'Fiş yazdır',
      'Pay 2 alındı',
      '₺10,00 bahşiş dahil',
    ]);
    const pay = read('src/pages/order/PaymentModal.tsx');
    expect(pay).toMatch(/const call = result\.closed && !magaza \? callFor\(order, serviceMode\) : null;/);
    for (const s of ["'Sipariş numarası'", 'Hazır olunca çağrı ekranında görünür', "'Yeni satış'", "'Kalanı al'"]) expect(pay).not.toContain(s);
  });

  it("Türkçe metin eski ekranın metninin aynısı (giriş ekranı)", () => {
    const login = read('src/pages/LoginPage.tsx');
    // Kaynakta Türkçe metin kalmadı: sözlükten geliyor
    for (const s of ['>Hoş geldiniz<', 'Devam etmek için PIN kodunuzu girin', 'aynı ağda olduğunu kontrol edin', '  Yeniden dene', "'Giriş'", 'Günaydın', '>Ekip<']) expect(login).not.toContain(s);
    expect(tr['giris.hosgeldiniz']).toBe('Hoş geldiniz');
    expect(tr['giris.pinGirin']).toBe('Devam etmek için PIN kodunuzu girin');
    expect(tr['giris.sunucuYok']).toBe('Kasa sunucusuna ulaşılamıyor; AsilPOS bilgisayarının açık ve aynı ağda olduğunu kontrol edin');
    expect(tr['giris.yenidenDene']).toBe('Yeniden dene');
    expect(tr['giris.giris']).toBe('Giriş');
    expect(tr['giris.urun']).toBe('AsilPOS · kasa');
    expect(tr['giris.ekip']).toBe('Ekip');
    expect([tr['giris.selam.sabah'], tr['giris.selam.gun'], tr['giris.selam.aksam'], tr['giris.selam.gece']]).toEqual(['Günaydın', 'İyi günler', 'İyi akşamlar', 'İyi geceler']);
    expect(tr['giris.demoBaslik']).toBe('Deneme modu: örnek PIN’ler');
    expect(tr['numpad.geriSil']).toBe('Geri sil');
    expect(tr['numpad.temizle']).toBe('Temizle');
  });

  it('Türkçe menü, rol, kurulum ipucu ve ses düzeyi adları kaynaklarıyla aynı', () => {
    for (const n of [...POS_NAV, SALE_NAV]) {
      const yol = n.to.slice(1);
      expect(tr[`nav.${yol}.ad` as DilAnahtari], n.to).toBe(n.label);
      expect(tr[`nav.${yol}.baslik` as DilAnahtari], n.to).toBe(n.title);
    }
    for (const [rol, ad] of Object.entries(ROLE_LABELS)) expect(tr[`rol.${rol}` as DilAnahtari]).toBe(ad);
    for (const [yol, ipucu] of Object.entries(INSTALL_HINT)) expect(tr[`cekmece.kur.${yol}` as DilAnahtari]).toBe(ipucu);
    for (const s of VOLUME_STEPS) expect(tr[`ses.${s.value}` as DilAnahtari]).toBe(s.label);
  });
});

describe('ana menü', () => {
  it('Türkçede öğe aynen döner; İngilizcede adlar sözlükten, yol, yetki ve sıra aynı', () => {
    for (const n of POS_NAV) expect(navMetni(n, 'tr')).toBe(n);
    const kasa = navMetni(POS_NAV.find((n) => n.to === '/kasa')!, 'en');
    expect(kasa).toMatchObject({ to: '/kasa', label: 'Till', title: 'Till and end of day', perms: ['kasa.gun', 'kasa.hareket', 'odeme.al'] });
    // Sözlükte olmayan ekranın adı olduğu gibi kalır
    const yeni = { ...POS_NAV[0], to: '/yeni-ekran', label: 'Yeni ekran', title: 'Yeni ekran' };
    expect(navMetni(yeni, 'en')).toMatchObject({ label: 'Yeni ekran', title: 'Yeni ekran' });
  });

  it('ekran okuyucu adı seçili dilde kurulur', () => {
    const bar = POS_NAV.find((n) => n.to === '/mutfak')!;
    expect(navAriaLabel(bar)).toBe('Bar ve mutfak ekranı');
    expect(navAriaLabel(navMetni(bar, 'en'), 'en')).toBe('Bar and kitchen display');
    const rez = navMetni(POS_NAV.find((n) => n.to === '/rezervasyon')!, 'en');
    expect(navAriaLabel(rez, 'en')).toBeUndefined();
  });
});

describe('dil seçimi (cihaz tercihi)', () => {
  let depo: Map<string, string>;
  let html: { lang: string };
  beforeEach(() => {
    depo = new Map();
    html = { lang: 'tr' };
    vi.stubGlobal('localStorage', {
      getItem: (k: string) => depo.get(k) ?? null,
      setItem: (k: string, v: string) => void depo.set(k, v),
      removeItem: (k: string) => void depo.delete(k),
    });
    vi.stubGlobal('document', { documentElement: html });
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    etkinDiliKur('tr');
    useDil.setState({ dil: 'tr' });
  });

  it('seçim yoksa Türkçe; lang "tr" kalır', () => {
    expect(varsayilanDil()).toBe('tr');
    initDil();
    expect(useDil.getState().dil).toBe('tr');
    expect(etkinDil()).toBe('tr');
    expect(html.lang).toBe('tr');
    expect(t('giris.hosgeldiniz')).toBe('Hoş geldiniz');
  });

  it('İngilizce seçilince cihaza yazılır, lang "en" olur, metin anında İngilizce; açılışta okunur', () => {
    useDil.getState().setDil('en');
    expect(depo.get(`asilpos.pref.${DIL_PREF}`)).toBe('"en"');
    expect(html.lang).toBe('en');
    expect(etkinDil()).toBe('en');
    expect(t('giris.hosgeldiniz')).toBe('Welcome');
    // Yeniden açılış: tercih okunur
    etkinDiliKur('tr');
    html.lang = 'tr';
    initDil();
    expect(useDil.getState().dil).toBe('en');
    expect(html.lang).toBe('en');
    // Türkçeye dönüş
    useDil.getState().setDil('tr');
    expect(html.lang).toBe('tr');
    expect(t('giris.hosgeldiniz')).toBe('Hoş geldiniz');
  });

  it('bilinmeyen ya da bozuk tercih varsayılana düşer', () => {
    depo.set(`asilpos.pref.${DIL_PREF}`, '"de"');
    expect(dilOku()).toBe('tr');
    depo.set(`asilpos.pref.${DIL_PREF}`, '{bozuk');
    expect(dilOku()).toBe('tr');
  });

  it('index.html lang="tr" kaynakta aynen kalır; seçim çalışma anında değiştirir', () => {
    expect(read('index.html')).toMatch(/<html lang="tr"/);
    expect(read('src/main.tsx')).toContain('initDil();');
    expect(read('src/lib/dil.ts')).toContain('document.documentElement.lang = dilEtiketi(dil)');
  });
});

describe('büyük harf ve tarih', () => {
  it('büyük harf dile bakar: İngilizcede "pizza" → "PIZZA", Türkçede "PİZZA"', () => {
    expect(buyuk('pizza', 'en')).toBe('PIZZA');
    expect(buyuk('pizza', 'tr')).toBe('PİZZA');
    expect(kucuk('ISTANBUL', 'en')).toBe('istanbul');
    expect(kucuk('ISTANBUL', 'tr')).toBe('ıstanbul');
    // Varsayılan etkin dil
    expect(buyuk('i')).toBe('İ');
    etkinDiliKur('en');
    try {
      expect(buyuk('i')).toBe('I');
    } finally {
      etkinDiliKur('tr');
    }
  });

  it('uzun tarih: Türkçede eski biçim, İngilizcede İngilizce', () => {
    expect(uzunTarih('2026-10-26', 'tr')).toBe('26 Ekim 2026 Pazartesi');
    expect(uzunTarih('2026-10-26', 'en')).toBe('Monday, 26 October 2026');
  });
});

describe('sunucu hatalarının çevirisi', () => {
  afterEach(() => etkinDiliKur('tr'));

  it('Türkçede sunucunun iletisi aynen; İngilizcede hata.<code>.<durum> ya da hata.<code>, sözlükte yoksa sunucunun iletisi', () => {
    const pin = new ApiError(401, 'PIN hatalı', 'pin_invalid', {});
    const bilinmeyen = new ApiError(422, 'Masa dolu', 'masa_dolu', {});
    const kodsuz = new ApiError(400, 'Bir şey oldu', null, {});
    expect(errorMessage(pin)).toBe('PIN hatalı');
    expect(hataCevirisi('pin_invalid', 401)).toBeNull();
    etkinDiliKur('en');
    expect(errorMessage(pin)).toBe('Wrong PIN');
    expect(errorMessage(new ApiError(0, 'Sunucuya ulaşılamadı. Kafe ağı bağlantısını kontrol edin', 'network', {}))).toBe('This device can’t reach the till. Check the Wi-Fi and that the till computer is on. (K-201)');
    expect(errorMessage(bilinmeyen)).toBe('Masa dolu');
    expect(errorMessage(kodsuz)).toBe('Bir şey oldu');
    expect(errorMessage('?')).toMatch(/\(K-901\)$/);
  });

  it('aynı kod başka işte başka anlamla gelirse kendi iletisi çevrilir, bilinmeyen ileti sunucunun Türkçesiyle kalır (inceleme, 9 Ara 2026)', () => {
    etkinDiliKur('en');
    // Personel PIN'inin biçimi (Yönetim › Personel, 400) ve denemeyi bitirmedeki yeni PIN (422): "Wrong PIN" değil
    expect(errorMessage(new ApiError(400, 'PIN 4-6 haneli rakam olmalı', 'pin_invalid', {}))).toBe('The PIN must be 4-6 digits');
    expect(errorMessage(new ApiError(422, 'Yeni PIN 4-6 haneli rakam olmalı', 'pin_invalid', {}))).toBe('The new PIN must be 4-6 digits');
    expect(errorMessage(new ApiError(400, 'Bilinmeyen ileti', 'pin_invalid', {}))).toBe('Bilinmeyen ileti');
    // Uzaktan'ın saatlik fiyat sınırı ve kasanın bağlantı dağıtımı: süresiz 429, hatalı deneme yok; ileti
    // sözlükte varsa kendi cümlesiyle
    const sinir = 'Bu saat içinde çok fiyat değiştirildi; biraz sonra yeniden deneyin';
    expect(errorMessage(new ApiError(429, sinir, 'rate_limited', { error: sinir, code: 'rate_limited' }))).toBe('Too many price changes this hour; try again a little later');
    expect(errorMessage(new ApiError(429, 'Bilinmeyen sınır', 'rate_limited', {}))).toBe('Bilinmeyen sınır');
    expect(hataCevirisi('rate_limited', 429)).toBeNull();
  });

  it('PIN kilidi: İngilizcede süresiyle (beklemeSn), saniye ya da dakika', () => {
    expect(errorMessage(new ApiError(429, 'Çok fazla hatalı PIN. 5 dakika sonra tekrar deneyin', 'rate_limited', { beklemeSn: 300 }))).toBe('Çok fazla hatalı PIN. 5 dakika sonra tekrar deneyin');
    etkinDiliKur('en');
    expect(errorMessage(new ApiError(429, 'Çok fazla hatalı PIN. 5 dakika sonra tekrar deneyin', 'rate_limited', { beklemeSn: 300 }))).toBe('Too many attempts. Try again in 5 minutes');
    expect(errorMessage(new ApiError(429, 'Çok fazla hatalı PIN. 30 saniye sonra tekrar deneyin', 'rate_limited', { beklemeSn: 30 }))).toBe('Too many attempts. Try again in 30 seconds');
    expect(errorMessage(new ApiError(429, 'Çok fazla PIN değişikliği denendi. 2 dakika sonra tekrar deneyin', 'rate_limited', { beklemeSn: 119.2 }))).toBe('Too many attempts. Try again in 120 seconds');
  });

  it('durum iletileri: Türkçesi eskisinin aynısı, İngilizcesi sözlükten', () => {
    expect(statusMessage(401)).toBe('Oturum kapandı. Yeniden giriş yapın');
    expect(statusMessage(403)).toBe('Bu işlem için yetkiniz yok');
    expect(statusMessage(404)).toBe('Kayıt bulunamadı; ekranı yenileyin');
    expect(statusMessage(409)).toBe('Kayıt başka bir ekranda değişti; ekranı yenileyip yeniden deneyin');
    expect(statusMessage(429)).toBe('Çok sık denendi. Biraz bekleyip yeniden deneyin');
    expect(statusMessage(502)).toBe("Kasa sunucusunda bir sorun oldu. Biraz sonra yeniden deneyin; sürerse AsilPOS'u yeniden başlatın");
    expect(statusMessage(418)).toBe('İşlem tamamlanamadı (hata 418). Yeniden deneyin');
    // Tanınmayan hata kodlu (28 Aralık 2026; tests/uyari-istemci.test.ts)
    expect(errorMessage('?')).toBe('İşlem tamamlanamadı: bu ekranda bir sorun oldu. Ekranı yenileyip kaydın yapılıp yapılmadığına bakın. (K-901)');
    etkinDiliKur('en');
    expect(statusMessage(401)).toBe('Your session has ended. Sign in again');
    expect(statusMessage(418)).toBe('Couldn’t complete the action (error 418). Try again');
  });
});

describe('bileşenler', () => {
  afterEach(() => {
    etkinDiliKur('tr');
    useDil.setState({ dil: 'tr' });
  });

  it('tuş takımı ve PIN noktaları seçili dilde; Türkçede eski metin', async () => {
    const { Numpad, PinDots } = (await load('src/components/ui/Numpad.tsx')) as { Numpad: FC<Record<string, unknown>>; PinDots: FC<Record<string, unknown>> };
    const cizim = () => renderToStaticMarkup(createElement('div', null, createElement(Numpad, { onKey: () => {}, size: 'md' }), createElement(PinDots, { filled: 3 })));
    const trHtml = cizim();
    expect(trHtml).toContain('aria-label="Geri sil"');
    expect(trHtml).toContain('Temizle');
    expect(trHtml).toContain('aria-label="3 hane girildi"');
    useDil.setState({ dil: 'en' });
    const enHtml = cizim();
    expect(enHtml).toContain('aria-label="Delete"');
    expect(enHtml).toContain('Clear');
    expect(enHtml).toContain('aria-label="3 digits entered"');
  });

  it('tuş takımının onay tuşu: uzun yazıda ok halkası çekilir, Türkçe tuş eskisi gibi', async () => {
    const { Numpad } = (await load('src/components/ui/Numpad.tsx')) as { Numpad: FC<Record<string, unknown>> };
    const tus = (label: string) => renderToStaticMarkup(createElement(Numpad, { onKey: () => {}, confirm: { label, onPress: () => {} } })).split('<button').at(-1)!;
    expect(tus('Approve')).toContain('px-2 [&amp;&gt;.lp-ring]:hidden max-');
    expect(tus('Onayla')).toContain('justify-between');
    expect(tus('Onayla')).not.toContain('px-2 [&amp;&gt;.lp-ring]:hidden max-');
  });

  it('dil seçimi: iki seçenek, erişilebilir ad, en az 44 px', async () => {
    const { DilSecimi } = (await load('src/components/DilSecimi.tsx')) as { DilSecimi: FC<Record<string, unknown>> };
    const h = renderToStaticMarkup(createElement(DilSecimi));
    expect(h).toContain('role="group" aria-label="Dil"');
    expect(h).toMatch(/aria-pressed="true"[^>]*>TR<span lang="tr" class="sr-only"> Türkçe<\/span>/);
    expect(h).toMatch(/aria-pressed="false"[^>]*>EN<span lang="en" class="sr-only"> English<\/span>/);
    expect(h).toContain('[&amp;&gt;button]:min-h-11');
    useDil.setState({ dil: 'en' });
    expect(renderToStaticMarkup(createElement(DilSecimi))).toContain('aria-label="Language"');
  });

  it('giriş ekranında ve kasanın Araçlar çekmecesinde dil seçimi var; AsilPOS Uzaktan\'da yok (dil seçili şubeden)', async () => {
    expect(read('src/pages/LoginPage.tsx')).toContain('<DilSecimi');
    const shell = read('src/components/AppShell.tsx');
    expect(shell).toContain('{!REMOTE && dilRow}');
    expect(shell).toMatch(/const dilRow = \([\s\S]*?<DilSecimi \/>/);
    expect(read('src/lib/dil.ts')).toMatch(/export function dilOku\(\): Dil \{\n  if \(REMOTE\) return VARSAYILAN_DIL;/);
  });

  it('giriş ekranında dil düğmesi odağı bırakır: klavyedeki Enter PIN\'i gönderir (inceleme, 9 Ara 2026)', () => {
    expect(read('src/pages/LoginPage.tsx')).toContain('<DilSecimi className="shrink-0" odakBirak />');
    expect(read('src/components/DilSecimi.tsx')).toMatch(/setDil\(d\);[\s\S]*?if \(odakBirak && document\.activeElement instanceof HTMLElement\) document\.activeElement\.blur\(\);/);
    // Çekmecede odak düğmede kalır (diyalogun içinde klavyeyle gezinilir)
    expect(read('src/components/AppShell.tsx')).not.toContain('odakBirak');
  });

  it('selam: Türkçede eski aralıklar; İngilizcede öğleye dek sabah, gece de akşam selamı', async () => {
    const { greeting } = (await load('src/pages/LoginPage.tsx')) as { greeting: (ms: number, t: (k: DilAnahtari) => string, dil?: string) => string };
    // İstanbul saati UTC+3
    const saat = (h: number) => Date.UTC(2026, 11, 9, (h + 21) % 24, 30);
    const trT = (k: DilAnahtari) => cevir('tr', k);
    const enT = (k: DilAnahtari) => cevir('en', k);
    expect([2, 6, 11, 15, 20, 23].map((h) => greeting(saat(h), trT, 'tr'))).toEqual(['İyi geceler', 'Günaydın', 'İyi günler', 'İyi günler', 'İyi akşamlar', 'İyi geceler']);
    expect([2, 6, 11, 12, 15, 20, 23].map((h) => greeting(saat(h), enT, 'en'))).toEqual(['Good evening', 'Good morning', 'Good morning', 'Good afternoon', 'Good afternoon', 'Good evening', 'Good evening']);
  });

  it('notlar düğmenin adını kendi dilinde verir; menünün, bölümün ve düğmenin adı sözlükteki gibi (KS25, KS28)', () => {
    // Denemeyi bitirme düğmesi KS28'den beri sözlükte: not düğmenin o dildeki adını verir
    expect(tr['ayarlar.deneme.bitir']).toBe('Denemeyi bitir, gerçek kullanıma başla');
    expect(tr['giris.demoNot']).toContain(`${tr['nav.yonetim.ad']} › ${tr['yonetim.bolum.ayarlar.ad']} › “${tr['ayarlar.deneme.bitir']}”`);
    expect(en['giris.demoNot']).toContain(`${en['nav.yonetim.ad']} › ${en['yonetim.bolum.ayarlar.ad']} › “${en['ayarlar.deneme.bitir']}”`);
    expect(en['ses.onlineIpucu']).toContain(`“${en['siteUyari.gordum']}”`);
  });
});
