import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { createElement, type FC } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import ts from 'typescript';
import { afterEach, describe, expect, it } from 'vitest';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cevir, type Dil, type DilAnahtari, en, magazaAnahtari, tr } from '@shared/dil';
import { surumEtiketi } from '../src/lib/text';
import { placeLabel, typeLabel } from '../src/lib/reportLabels';
import { sunucuMetni } from '../src/lib/sunucu-metni';
import { durumYazisi, hazirAdi, kalemYazisi, kisiYazisi, nedenYazisi, turYazisi, yerYazisi } from '@shared/rapor-dili';
import { dosyalar } from './ileti-metinleri';

/**
 * İngilizce seçiliyken mağazada kasanın hiçbir ekranında, bildiriminde, panosunda ve dosyasında Türkçe söz kalmaz
 * (docs/10-DIL.md). Türkçesi harfi harfine eskisi: yanıt, kayıt ve Türkçe ekran değişmez
 */
const kok = join(__dirname, '..');
const TURKCE = /[çğıöşüÇĞİÖŞÜ]/;
// Değişkenle: sunucunun tsconfig'i (jsx yok) .tsx'i çözmeye kalkmaz
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const yukle = (p: string): Promise<any> => import(/* @vite-ignore */ join(kok, p));
const { useDil } = (await yukle('src/lib/dil.ts')) as { useDil: { setState: (s: { dil: Dil }) => void } };
const enT = (k: DilAnahtari, d?: Record<string, string | number>) => cevir('en', k, d);
const trT = (k: DilAnahtari, d?: Record<string, string | number>) => cevir('tr', k, d);

afterEach(() => useDil.setState({ dil: 'tr' }));

// ─── Dilsiz çizilen metin ───────────────────────────────────────────────────

/** Türkçesi bilerek kaynakta duran dosyalar: sözlükle eşleştirilen listeler, arama sözcükleri, kâğıt ve destek metni */
const BUTUN_DOSYA = [
  'src/lib/faq.ts', // İngilizcesi faq-en.ts
  'src/lib/kasa-asistan.ts', // Tanınan söz kalıpları
  'src/lib/kasa-asistan-ses.ts', // Ajana giden araç yanıtları
  'src/lib/nav.ts', // Adları `navMetni` çevirir
  'src/lib/download.ts', // Adları `navMetni` çevirir
  'src/lib/print.tsx', // Kâğıt: şubenin dilinde
  'src/pages/cash/DayCloseGuide.tsx', // Asılan kâğıt (Türkiye kafesi)
  'src/lib/hata-kaydi-metin.ts', // Desteğe giden metin: ekranın dilinden bağımsız Türkçe
  'src/pages/admin/AuditAdmin.tsx', // Eylem adları `denetim.eylem.` ile eşleşir
];
/** Öteki dosyalarda kalan sabitler: sunucuya giden ya da sunucudan gelen değer, sözlükte karşılığı olan ad */
const SABITLER: Record<string, string[]> = {
  'src/components/PlatformInbox.tsx': ['Ürün tükendi', 'Çok yoğunuz', 'Kapanmak üzereyiz', 'Adres hizmet alanı dışında', 'Diğer'],
  'src/components/display/CustomerDisplayView.tsx': ['Hoş geldiniz', 'Teşekkürler, afiyet olsun', 'Uygulamayı indirin, damga kazanın'],
  'src/components/ui/passwordStrength.ts': ['Zayıf', 'İyi', 'Güçlü'],
  'src/lib/api.ts': ['Sunucuya ulaşılamadı. Kafe ağı bağlantısını kontrol edin'],
  'src/lib/boot.ts': ['Açılış verisi henüz yüklenmedi'],
  'src/lib/demo.ts': ['Tarayıcı demosu', 'Demo şeridi'],
  'src/lib/hata-kaydi.ts': ['Sahipsiz söz reddi'],
  'src/lib/kontrol.ts': ['Bu tarayıcı PIN’i şifreleyemiyor: güncel bir tarayıcıyla ve https adresinden açın', 'Kasanın PIN anahtarı okunamadı: kasa bir sonraki bağlantısında yeniler, birkaç dakika sonra yeniden deneyin'],
  'src/lib/period.ts': ['Bugün', 'Dün', 'Geçen hafta', 'Geçen ay', 'Tarih seç'],
  'src/lib/pwa-yol.ts': ['AsilPOS bu cihazda adres çubuğu olmadan, kendi penceresinde açılır', 'Safari’de Paylaş düğmesi › Ana Ekrana Ekle', 'Tarayıcı menüsü › Ana ekrana ekle; kısayol adres çubuğuyla açılır'],
  'src/lib/reportLabels.ts': ['önceki ay', 'geçen hafta', 'önceki ay', 'geçen hafta'],
  'src/lib/siteAlerts.ts': ['Kısık', 'Yüksek'],
  'src/lib/text.ts': ['Sürüm bilinmiyor', 'Sürüm', 'Sürüm'],
  'src/lib/uyari-sinifi.ts': ['Böyle bir uç yok'],
  'src/pages/admin/PlatformsAdmin.tsx': ['PLATFORM ÜRÜNÜ'],
  'src/pages/kontrol/FiyatPenceresi.tsx': ['bugünkü fiyatında'],
  'src/pages/kontrol/yardimci.ts': ['Aynı adlı başka satır var: bekleyen istek buradan iptal edilmez ({gecmis}’ten edilir); dokunursanız bu satır için yeni istek gider'],
  'src/pages/order/OrderPage.tsx': ['Ödeme türü yanlış girildi', 'Ürün eklenecek', 'Hesap yanlış kapandı'],
  'src/pages/order/PaymentModal.tsx': ['kapandı'],
  'src/pages/patron/TodayStats.tsx': ['Yemek kartı', 'Diğer'],
  'src/pages/reports/ReportsPage.tsx': ['İade: '],
};

/** Kaynaktaki Türkçe harfli sabitler (yorum, `Terim`in sözlük adı ve arama sözcüğü sayılmaz) */
function turkceSabitler(dosya: string): string[] {
  const k = ts.createSourceFile(dosya, readFileSync(join(kok, dosya), 'utf8'), ts.ScriptTarget.Latest, true, dosya.endsWith('x') ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
  const out: string[] = [];
  const terim = (n: ts.Node) => {
    const ust = ts.isAsExpression(n.parent) ? n.parent.parent : n.parent;
    return (ts.isJsxAttribute(ust) && /^(ad|terim)$/.test(ust.name.getText()) && ust.parent.parent.tagName.getText() === 'Terim') || (ts.isPropertyAssignment(ust) && /^(terim|keywords)$/.test(ust.name.getText()));
  };
  const gez = (n: ts.Node): void => {
    const metin = ts.isStringLiteralLike(n) || ts.isJsxText(n) || n.kind === ts.SyntaxKind.TemplateHead || n.kind === ts.SyntaxKind.TemplateMiddle || n.kind === ts.SyntaxKind.TemplateTail ? (n as unknown as { text: string }).text : '';
    if (TURKCE.test(metin) && !terim(n)) out.push(metin);
    ts.forEachChild(n, gez);
  };
  gez(k);
  return out;
}

describe('ekranda dilsiz metin', () => {
  const hepsi = dosyalar('src', /\.tsx?$/).filter((f) => !f.endsWith('faq-en.ts'));

  it('kaynakta Türkçe sabit metin yok; kalanlar bilinen listede ve listede fazlası yok', () => {
    const cikan: Record<string, string[]> = {};
    for (const f of hepsi) {
      const m = turkceSabitler(f).map((x) => x.trim());
      if (m.length && !BUTUN_DOSYA.includes(f)) cikan[f] = m;
    }
    expect(cikan).toEqual(Object.fromEntries(Object.entries(SABITLER).map(([f, l]) => [f, l.map((x) => x.trim())])));
    for (const f of BUTUN_DOSYA) expect(turkceSabitler(f).length, f).toBeGreaterThan(0);
  });

  it('sürüm kuruldu bildirimi, panoya kopyalama, bilinmeyen sürüm ve satış yeri', () => {
    expect(enT('guncelleme.kurulduDevam')).toBe('The new version is installed. You can carry on where you left off');
    expect(trT('guncelleme.kurulduDevam')).toBe('Yeni sürüm kuruldu. Kaldığınız yerden devam edebilirsiniz');
    expect(trT('ui.kopyalanamadi')).toBe('Panoya kopyalanamadı');
    expect([surumEtiketi(null), surumEtiketi(null, null, 'en'), surumEtiketi('0.4.0', '2ae0a9e', 'en')]).toEqual(['Sürüm bilinmiyor', 'Version unknown', 'AsilPOS 0.4.0 (2ae0a9e)']);
    expect(['Tezgâh', 'Gel-al', 'Paket', 'Masa', 'Online', 'Bahçe 4'].map((x) => placeLabel(enT, x))).toEqual(['Counter', 'Pickup', 'Delivery', 'Table', 'Online', 'Bahçe 4']);
    expect(['Tezgâh', 'Bahçe 4'].map((x) => placeLabel(trT, x))).toEqual(['Tezgâh', 'Bahçe 4']);
    expect([typeLabel(enT, 'tezgah'), typeLabel(enT, 'baska')]).toEqual(['Counter', 'baska']);
    // Yer çizilen iki ekran da ortak yardımcıdan okur
    for (const f of ['src/pages/patron/PatronPage.tsx', 'src/pages/reports/ReportsPage.tsx']) expect(readFileSync(join(kok, f), 'utf8')).toContain('placeLabel(t, ');
    expect(readFileSync(join(kok, 'src/pages/patron/PatronPage.tsx'), 'utf8')).not.toMatch(/\{o\.place\}/);
  });

  it('kopyalama hatasının metni zorunlu: çağıran ekranın dilinde verir', () => {
    expect(readFileSync(join(kok, 'src/lib/clipboard.ts'), 'utf8')).toContain('copyText(text: string, failMessage: string)');
  });

  it('kasa açılışında seçilemeyen şubenin nedeni', () => {
    expect(sunucuMetni('en', 'Şube kapalı')).toBe(en['sunucu.acilis.kapali']);
    const s = readFileSync(join(kok, 'src/components/admin/AcilisAdimlari.tsx'), 'utf8');
    expect(s).toContain('sunucuMetni(dil, s.neden)');
    expect(s).not.toMatch(/toast\.\w+\(e\.message\)|set\w+\([^)]*\be\.message/);
  });

  it('Hata kaydı: kasanın sabit sözleri ekranın dilinde, hatanın iletisi olduğu gibi; kopyalanan metin Türkçe', async () => {
    const { default: HataKaydiAdmin } = (await yukle('src/pages/admin/HataKaydiAdmin.tsx')) as { default: FC };
    const satir = (id: number, ileti: string, yer: string | null) => ({ id, at: 0, sonAt: 0, sayi: 1, kaynak: 'surec', ileti, yer, ayrinti: null });
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity } } });
    const satirlar = [satir(1, 'TypeError: x', 'sahipsiz söz reddi'), satir(2, 'Error: disk dolu', 'yakalanmamış hata'), satir(3, 'Bilinmeyen hata', '/satis'), satir(4, 'Sahipsiz söz reddi', null)];
    qc.setQueryData(['admin', 'hata-kaydi'], { satirlar, son24: 4 });
    const ciz = () => renderToStaticMarkup(createElement(QueryClientProvider, { client: qc }, createElement(HataKaydiAdmin)));
    const turkce = ciz();
    for (const s of ['sahipsiz söz reddi', 'yakalanmamış hata', 'Bilinmeyen hata', 'Sahipsiz söz reddi']) expect(turkce).toContain(`>${s}<`);
    useDil.setState({ dil: 'en' });
    const ingilizce = ciz();
    for (const s of ['unhandled promise rejection', 'uncaught error', 'Unknown error', 'Unhandled promise rejection', 'TypeError: x', 'Error: disk dolu']) expect(ingilizce).toContain(`>${s}<`);
    expect(ingilizce).not.toMatch(TURKCE);
    // Sözler sunucunun ve ekranın yazdığının aynısı
    const kaynak = readFileSync(join(kok, 'server/index.ts'), 'utf8') + readFileSync(join(kok, 'src/lib/hata-kaydi.ts'), 'utf8');
    for (const k of (Object.keys(tr) as DilAnahtari[]).filter((x) => x.startsWith('hataKaydi.soz.'))) expect(kaynak).toContain(`'${tr[k]}'`);
  });
});

/** Sunucunun, panelin ve kasa bilgisayarındaki betiklerin mağazada görünen cümleleri (sözlükteki yer tutucular örnekle dolu) */
const SUNUCU_CUMLELERI: [turkce: string, ingilizce: string][] = [
  ['Asil yönetim paneline ulaşılamadı: bağlantı kurulamadı (internet) [ECONNREFUSED]', 'The Asil admin panel can’t be reached: couldn’t connect (internet) [ECONNREFUSED]'],
  ['Asil yönetim paneline ulaşılamadı: bağlantı kurulamadı (internet)', 'The Asil admin panel can’t be reached: couldn’t connect (internet)'],
  ['Asil yönetim paneli çok istek geldiğini söyledi; biraz sonra yeniden denenecek', 'The Asil admin panel says it has received too many requests; it will be tried again shortly'],
  ['Asil yönetim panelinde bu şube mağaza değil ya da stok kapalı', 'In the Asil admin panel this branch isn’t a store, or stock is off'],
  ['Belge okutmaya kapalı', 'The document is closed to scanning'],
  ['Asil yönetim paneli bu kasanın anahtarını "ornek" şubesinin sayıyor: Yönetim › Ayarlar ve yedek › Şube kimliği doğru mu', 'The Asil admin panel says this till’s key belongs to branch “ornek”: is Admin › Settings and backup › Branch ID right'],
  ["Adres yönlendiriyor (HTTP 301 → https://ornek.com): Yönetim › Bağlantı bilgileri'nde adresi yönlendirmesiz, https:// ile ve sonunda yol olmadan yazın", 'The address redirects (HTTP 301 → https://ornek.com): under Admin › Connection details enter the address without a redirect, with https:// and without a path at the end'],
  ["Kurulumu yenileyin (AsilPOS-Kur.cmd'yi yeniden çalıştırın): kurulum dosyaları yenilenemedi (kasa.ps1); bekci.mjs eski kaldı (çalışırken değiştirilemez); kısayollar yenilenemedi (EPERM)", 'Renew the installation (run AsilPOS-Kur.cmd again): installation files couldn’t be renewed (kasa.ps1); bekci.mjs is still the old one (it can’t be replaced while running); shortcuts couldn’t be renewed (EPERM)'],
  ['Yeni sürüm indirilemedi: Güncelleme kanalına ulaşılamadı (internet yok olabilir) · a.ornek.com: a.ornek.com yanıt vermedi (502) · b.ornek.com: surum.json: derleme numarası anlaşılamadı', 'The new version couldn’t be downloaded: The update channel can’t be reached (there may be no internet) · a.ornek.com: a.ornek.com didn’t respond (502) · b.ornek.com: the update file couldn’t be understood (build number)'],
  ['Yeni sürüm hazırlanamadı: node.exe Windows x64 ikilisi değil', 'The new version couldn’t be prepared: node.exe isn’t a Windows x64 binary'],
  ['Önceki sürüme dönülmedi: Önceki sürüm hazırlanamadı: Uygulama yükü eksik', 'Didn’t go back to the earlier version: The earlier version couldn’t be prepared: The package is incomplete'],
  ['Yeni sürüm indirilemedi: app-1.zip beklenenden büyük; indirme bırakıldı', 'The new version couldn’t be downloaded: app-1.zip is larger than expected; the download was stopped'],
  ['Yeni sürüm 90 sn içinde açılmadı', 'The new version didn’t start within 90 s'],
  ['PIN deneme döneminin örnek PIN’i', 'The PIN is a sample PIN from the trial'],
];

describe('sunucunun metinleri', () => {
  it('bilinen cümle İngilizcede; Türkçede harfi harfine kaydın kendisi', () => {
    for (const [turkce, ingilizce] of SUNUCU_CUMLELERI) {
      expect(sunucuMetni('en', turkce, true), turkce).toBe(ingilizce);
      expect(sunucuMetni('tr', turkce, true)).toBe(turkce);
    }
  });

  it('kısa kalıp başka cümlenin kalanını yutmaz: bilinmeyen cümle olduğu gibi', () => {
    for (const s of ['Bu ekran şimdilik kapalı', 'Ters baskı kapalı', 'Cihaz ekranı yanıt vermedi (60 sn)', 'Kutunun içi beklenenden büyük']) expect(sunucuMetni('en', s, true), s).toBe(s);
    expect(sunucuMetni('en', 'Getir Yemek kapalı')).toBe('Getir Yemek is off');
  });

  it('menünün kaynağı ve menü sözü mağazada ürün diye geçer', () => {
    const s = 'Yeni sürüm 0.99.0 kurulmadı: menünün Asil yönetim panelinden alınmasını bilmiyor, menü bozulmasın diye bu kasaya kurulmaz. Daha yeni bir sürüm çıkınca kurulur';
    expect(sunucuMetni('en', s, false)).toContain('taking the menu from the Asil admin panel');
    expect(sunucuMetni('en', s, true)).toContain('taking the products from the Asil admin panel');
    expect(sunucuMetni('en', s, true)).not.toMatch(/menu/);
  });

  it('ekranlar kaydı doğrudan çizmez', () => {
    for (const [dosya, ham] of [
      ['src/pages/admin/StokBelgeleri.tsx', '{d!.hata}'],
      ['src/pages/admin/NetworkAdmin.tsx', '{last.message}'],
      ['src/pages/admin/NetworkAdmin.tsx', '{n.cloud.lastError}'],
      ['src/components/admin/CloudBackupCard.tsx', '{s.lastError}'],
      ['src/components/admin/UpdateCard.tsx', '{st.kurulumUyari}'],
      ['src/components/admin/SurumSecimi.tsx', '{s.not && '],
      ['src/components/admin/SurumSecimi.tsx', ' {s.ozet.length > 0'],
    ] as const) expect(readFileSync(join(kok, dosya), 'utf8').includes(ham), `${dosya} ${ham}`).toBe(false);
  });
});

/** `fmtDateTime` (Türkçe biçim) yalnız burada kullanılır: ortak biçim, Türkçe destek metni, Türkçe kasa kâğıtları; açılış ekranı Uzaktan'ın diliminde */
const TURKCE_TARIH = ['src/lib/rapor-bicim.ts', 'src/lib/print.tsx', 'src/lib/hata-kaydi-metin.ts', 'src/pages/cash/ZView.tsx'];

describe('tarih ve büyük harf', () => {
  it('ekranlar tarihi seçili dilin biçimiyle yazar (tarihSaat); Türkçe biçim yalnız izinli dosyalarda', () => {
    const dosya = (d: string) => d.replace(/\\/g, '/').replace(/^.*?(src\/)/, '$1');
    const bulunan = dosyalar('src', /\.tsx?$/).filter((d) => /\bfmtDateTime\b/.test(readFileSync(d, 'utf8'))).map(dosya);
    expect(bulunan.sort()).toEqual([...TURKCE_TARIH].sort());
  });

  it('adın baş harfleri İngilizcede noktalı İ olmaz', async () => {
    const { Avatar } = (await yukle('src/components/ui/misc.tsx')) as unknown as { Avatar: FC<{ name: string; color: string }> };
    const ciz = () => renderToStaticMarkup(createElement(Avatar, { name: 'Diana', color: '#123456' }));
    expect(ciz()).toContain('>Dİ<');
    useDil.setState({ dil: 'en' });
    expect(ciz()).toContain('>DI<');
  });
});

describe('raporun sabit değerleri (shared/rapor-dili.ts)', () => {
  it('sunucunun yazdığı söz İngilizcede, kişinin yazdığı olduğu gibi', () => {
    expect(['Bilinmiyor', 'Atanmamış', 'Personel', 'Müşteri', 'Kişi seçilmemiş', 'Işıl'].map((ad) => kisiYazisi('en', ad))).toEqual(['Unknown', 'Unassigned', 'Staff', 'Customer', 'No person chosen', 'Işıl']);
    expect(kalemYazisi('en', { id: 'x-adisyon', name: 'Adisyon indirimi' }, true)).toBe('Sale discount');
    expect(kalemYazisi('en', { id: 'x', name: 'Adisyon indirimi' }, true)).toBe('Adisyon indirimi');
    expect(['İade: Ürün bitti', 'Boş adisyon (gün sonu)', 'Adisyon iptali', 'Hesap yanlış kapandı', 'İade: Kutusu ezik', 'Ezik kutu'].map((x) => nedenYazisi('en', x, true))).toEqual(['Return: Out of stock', 'Empty sale (end of day)', 'Sale cancelled', 'Sale closed by mistake', 'Return: Kutusu ezik', 'Ezik kutu']);
    expect([yerYazisi('en', 'Tezgâh'), yerYazisi('en', 'Vitrin'), turYazisi('en', 'gelal'), durumYazisi('en', 'iptal'), durumYazisi('en', 'x'), hazirAdi('en', 'odeme', 'Nakit'), hazirAdi('en', 'odeme', 'Mobil')]).toEqual(['Counter', 'Vitrin', 'Pickup', 'cancelled', 'x', 'Cash', 'Mobil']);
  });

  it('Türkçede hepsi geldiği gibi', () => {
    for (const x of ['Bilinmiyor', 'Tezgâh', 'kapali', 'gelal', 'Adisyon iptali', 'Nakit']) for (const f of [kisiYazisi, yerYazisi, durumYazisi, turYazisi, nedenYazisi]) expect(f('tr', x)).toBe(x);
    expect(kalemYazisi('tr', { id: 'x-adisyon', name: 'Adisyon indirimi' }, true)).toBe('Adisyon indirimi');
  });

  it('sözler sunucunun yazdığının aynısı', () => {
    const kaynak = ['server/services/reports.ts', 'server/services/days.ts', 'shared/comp.ts', 'server/services/orders.ts', 'server/sync/cloud-reports.ts'].map((d) => readFileSync(join(kok, d), 'utf8')).join('\n');
    for (const k of ['rapor.sabit.bilinmiyor', 'rapor.sabit.atanmamis', 'rapor.sabit.personel', 'rapor.sabit.musteri', 'rapor.sabit.secilmemis', 'rapor.sabit.adisyonIndirimi', 'rapor.sabit.diger', 'hazirAd.yazilan.bosAdisyon', 'hazirAd.yazilan.adisyonIptali'] as const) expect(kaynak, k).toContain(`'${tr[k]}'`);
  });
});

// ─── Mağazanın sözü ─────────────────────────────────────────────────────────

describe('mağazada İngilizce ürün ve satıştan söz eder', () => {
  const magazada = (k: DilAnahtari, d?: Record<string, string | number>) => cevir('en', magazaAnahtari(k, true), d);
  it('Ürünler, Yönetim, Patron, rapor, personel bağı ve asistan', () => {
    const beklenen: [DilAnahtari, string][] = [
      ['asistan.ornek', 'E.g. 1 blanket by card'],
      ['asistan.oneri.satis', '1 blanket by card'],
      ['urunler.durum.kaldirildi', 'Removed from sale'],
      ['urunler.menuyuYenile', 'Refresh products'],
      ['urunler.bos.baslik', 'No products yet'],
      ['urunler.not.baslik', 'How the product list works'],
      ['urunler.menudenKaldirildi', 'Removed from this branch’s products'],
      ['yonetim.grup.menu', 'Products'],
      ['yonetim.grup.salon', 'Till'],
      ['yonetim.bolum.odeme.aciklama', 'Cash, card, mobile money, on account'],
      ['yonetim.bolum.ayarlar.aciklama', 'Business, lock, end of day, backups'],
      ['yonetim.aciklama', 'Products, staff, devices and connections'],
      ['rapor.hesaptanSonra', 'After the receipt'],
      ['patron.karo.acik', 'Open sales'],
      ['patron.adisyon.hesapIstendi', 'Receipt requested'],
      ['patron.adisyon.garsonYok', 'No cashier'],
    ];
    for (const [k, metin] of beklenen) expect([k, magazada(k)]).toEqual([k, metin]);
    expect(cevir('en', 'hesap.ekip.etkinNot')).toContain('past sales');
    expect(cevir('en', 'cekmece.sssIpucu')).toContain('answers use the names on screen');
  });

  it('panel adının örneği mağazada mağaza ürünüdür (iki dilde de); kafede aynı', () => {
    const k = 'urunler.form.panelAdiOrnek';
    expect([magazada(k), cevir('tr', magazaAnahtari(k, true)), cevir('en', k), cevir('tr', k)]).toEqual(['E.g. BATH TOWEL', 'Ör. BANYO HAVLUSU', 'E.g. LATTE', 'Ör. LATTE']);
  });

  it('kafede sözler değişmez, Türkçe iki şubede de aynı', () => {
    expect(cevir('en', magazaAnahtari('urunler.menuyuYenile', false))).toBe('Refresh menu');
    for (const k of Object.keys(tr) as DilAnahtari[]) {
      // Örnek metni ayrı: örnekteki ürün Türkçe mağazada da mağaza ürünü
      if (!k.startsWith('magaza.') || !Object.hasOwn(tr, k.slice(7)) || k === 'magaza.urunler.form.panelAdiOrnek') continue;
      expect([k, tr[k]]).toEqual([k, tr[k.slice(7) as DilAnahtari]]);
    }
  });

  it('tek kişide tekil: "1 person", "2 people"', () => {
    expect([1, 2].map((sayi) => magazada('roller.kisi', { sayi }))).toEqual(['1 person', '2 people']);
  });
});
