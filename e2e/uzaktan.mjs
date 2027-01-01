/**
 * AsilPOS Uzaktan (Vercel'deki salt okunur görünüm): VITE_ASILPOS_UZAKTAN=1 ile ayrı derlenir, api/uzaktan.ts'in kendi
 * işleyicisiyle (kafe bağlı değil: örnek gün, parolasız) Vercel'in yönlendirmeleriyle aynı statik sunucudan açılır.
 * Tarama (telefon, tablet, bilgisayar, koyu): ROUTES; giriş yokken İndir giriş ekranına döner, girişten sonra
 * menüde ve açılıyor; kafeden veri gelmemişken de (kabuksuz) açılıyor.
 * Üyelik (ASILPOS_UYE_EPOSTA, bellekte sahte Redis): ilk girişte parola belirlenir, yanlış parola girmez, doğrusu girer;
 * kafe bağlanmadan da İndir'e ulaşılır. İki şube (REMOTE_SHOP_ROUTES): şube şeridi, Tümü (biri çevrimdışı), tek şube.
 * Hesabın dili (hesapDiliFlow): giriş sayfasındaki seçim, hesaba yazma sorusu, dili seçili üyenin ekranları.
 * Kimlik (identityOutputs, identityCheck): Uzaktan derlemesinin açılış ekranı, simgesi ve manifest'i AsilPOS; kasa
 * derlemesinin (dist/web) ve tarayıcı demosunun çıktısı kasanın kimliğinde.
 */
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync } from 'node:fs';
import { createServer } from 'node:http';
import { extname, join, normalize, relative, sep } from 'node:path';
import { tsImport } from 'tsx/esm/api';
import { a11yIssues, focusIssues, overflowReport, ROOT, sessizKapanan, settle, smallTargets, VIEWPORTS } from './lib.mjs';

const OUT = join(ROOT, 'dist/uzaktan-e2e');
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.ico': 'image/x-icon', '.webmanifest': 'application/manifest+json', '.woff2': 'font/woff2' };

/**
 * Uzaktan taranan ekranlar (tests/web-kurucu.test.ts İndir'in, tests/kontrol-arayuz.test.ts Uzaktan yönetim'in ve
 * sekmelerinin burada olduğunu denetler). Uzaktan yönetim'in verisi bulutun örnek yanıtı (GET kontrol/durum, kontrol/uyeler,
 * kontrol/uye-gecmis)
 */
export const REMOTE_ROUTES = [
  '/patron',
  '/raporlar',
  '/merkez',
  '/uzaktan-yonetim',
  '/uzaktan-yonetim?sekme=roller',
  '/uzaktan-yonetim?sekme=menu',
  '/uzaktan-yonetim?sekme=kasa',
  '/uzaktan-yonetim?sekme=erisim',
  '/uzaktan-yonetim?sekme=gecmis',
  '/uzaktan-yonetim?sekme=hesap',
  '/indir',
];

/**
 * Uzaktan yönetimin pencereleri: örnek görünümde işlem düğmeleri kapalı olduğundan panelin verisi bağlı bir kasanınki
 * gibi döner (örnek yanıt, `demo` kapalı; kasa çevrimiçi, sahip). İşlem gönderilmez: pencere açılır, taranır, kapanır
 */
export const REMOTE_STATES = [
  {
    // Merkez'de dükkânın Uzaktan bağı (docs/07 §6): bağlı kafenin yanıtı taklit (örnek bulutta şube anahtarı yok). Yanlış
    // şubeye bağlı kasa satırda ve pencerede görünür, sahip doğru şubeyi seçer; onay penceresi taranır, yazılmaz
    route: '/merkez',
    name: 'uzaktan-bagi',
    run: async (page) => {
      const satir = (id, ad, kod, bag) => ({ id, ad, kod, bag, surum: '0.88.0', build: 1_796_500_000, createdAt: 1_790_000_000_000, lastSeen: Date.now(), online: true, gunAcik: false, guncelleme: null, gonderim: null, lisans: { durum: 'aktif', bitis: null, state: 'aktif', message: 'Aktif' }, mod: 'otomatik', hedef: null, gonderildi: null, bekleyen: false });
      const yanit = { kurulumlar: [satir('a'.repeat(24), 'Tuzla', 'TUZLA', 'MAGAZATESTSUBESI'), satir('b'.repeat(24), 'Marina', 'MRN', null)], enYeni: null, bagSubeleri: ['MARINA', 'MAGAZATESTSUBESI', 'TUZLA'] };
      let yazilan = 0;
      await page.route('**/api/merkez/kurulumlar', (r) => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(yanit) }));
      await page.route('**/api/merkez/bag', (r) => (yazilan++, r.abort()));
      await page.reload({ waitUntil: 'domcontentloaded' });
      await page.getByText('Uzaktan bağı: MAGAZATESTSUBESI').waitFor({ timeout: 15_000 });
      await page.getByRole('button', { name: /^Tuzla/ }).click();
      const pencere = page.getByRole('dialog', { name: 'Tuzla' });
      await pencere.getByRole('button', { name: 'Bağı kaldır' }).or(pencere.getByRole('button', { name: 'Bağla' })).first().waitFor({ timeout: 5000 });
      if (await pencere.getByRole('button', { name: 'Bağla', exact: true }).isEnabled()) throw new Error('Uzaktan bağı: seçim değişmeden düğme açık');
      await pencere.getByRole('combobox', { name: 'Uzaktan bağı' }).selectOption('TUZLA');
      await pencere.getByRole('button', { name: 'Bağla', exact: true }).click();
      const onay = page.getByRole('dialog', { name: 'Tuzla: TUZLA şubesine bağlansın mı?' });
      await onay.waitFor({ timeout: 5000 });
      return async () => {
        // İki pencere üst üste: tarayıcının tek Escape'i yalnız üsttekini kapatır, onayı bu adım Vazgeç'le kapatır
        await onay.getByRole('button', { name: 'Vazgeç' }).click();
        await onay.waitFor({ state: 'detached', timeout: 5000 });
        if (yazilan) throw new Error('Uzaktan bağı onaylanmadan yazıldı');
        await page.unroute('**/api/merkez/kurulumlar');
        await page.unroute('**/api/merkez/bag');
      };
    },
  },
  {
    // İki adımlı giriş (Hesabım): durum ve açmanın ilk adımı taklit (örnek bulut işlem yapmaz). Parola, sonra karekod,
    // elle girilecek anahtar ve ilk kodun alanı taranır; kod gönderilmez, pencere Vazgeç'le kapanır
    route: '/uzaktan-yonetim?sekme=hesap',
    name: 'iki-adim-ac',
    run: async (page) => {
      await page.route('**/api/uzaktan/iki-adim', (r) => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ acik: false, sifirlama: false }) }));
      await page.route('**/api/uzaktan/iki-adim/baslat', (r) => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(ikiAdimKurulumu()) }));
      await page.reload({ waitUntil: 'domcontentloaded' });
      await page.getByRole('button', { name: 'İki adımı aç' }).click({ timeout: 15_000 });
      const pencere = page.getByRole('dialog', { name: 'İki adımı aç' });
      await pencere.waitFor({ timeout: 5000 });
      await pencere.locator('#iki-adim-parola').fill('ornek-parola-2026');
      await pencere.getByRole('button', { name: 'Devam' }).click();
      await pencere.getByRole('img', { name: 'İki adımlı girişin karekodu' }).waitFor({ timeout: 5000 });
      if ((await pencere.locator('#iki-adim-kod[autocomplete="one-time-code"][inputmode="numeric"]').count()) !== 1) throw new Error('iki adım: ilk kodun alanı rakam klavyesi ve tek seferlik kod önerisiyle değil');
      return async () => {
        // Anahtar görünürken pencere arka plana ve Escape'e kapanmaz: Vazgeç
        await pencere.getByRole('button', { name: 'Vazgeç' }).click();
        await page.unroute('**/api/uzaktan/iki-adim');
        await page.unroute('**/api/uzaktan/iki-adim/baslat');
      };
    },
  },
  {
    route: '/uzaktan-yonetim?sekme=hesap',
    name: 'iki-adim-kapat',
    run: async (page) => {
      await page.route('**/api/uzaktan/iki-adim', (r) => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ acik: true, sifirlama: false }) }));
      await page.reload({ waitUntil: 'domcontentloaded' });
      await page.getByRole('button', { name: 'İki adımı kapat' }).click({ timeout: 15_000 });
      await page.getByRole('dialog', { name: 'İki adımı kapat' }).waitFor({ timeout: 5000 });
      return () => page.unroute('**/api/uzaktan/iki-adim');
    },
  },
  {
    // Erişim: iki adımı açık kişinin rozeti ve sahibin sıfırlaması (örnek üyelerde müdürün iki adımı açık); onay penceresi
    // taranır, sıfırlanmaz
    route: '/uzaktan-yonetim?sekme=erisim',
    name: 'iki-adim-sifirla',
    run: async (page) => {
      await page.getByRole('button', { name: 'İki adımı sıfırla: mudur@ornek.example' }).click({ timeout: 15_000 });
      await page.getByRole('dialog', { name: /için iki adımlı giriş sıfırlansın mı$/ }).waitFor({ timeout: 5000 });
    },
  },
  {
    // Üye başına şube (docs/07 §4): davette seçim sorulur, seçmeden gitmez; tek şube seçilince istek yalnız onu taşır.
    // Davet ucu taklit; seçili liste açıkken pencere taranır
    route: '/uzaktan-yonetim?sekme=erisim',
    name: 'davet-subeleri',
    run: async (page) => {
      // Tek şube: birden çok şubede ekran önce şube seçtirir (REMOTE_SHOP_ROUTES)
      const shops = shopMocks(Date.now()).shops.slice(0, 1);
      let giden = null;
      await page.route('**/api/uzaktan/dukkanlar', (r) => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(shops) }));
      await page.route('**/api/kontrol/uye', (r) => ((giden = r.request().postDataJSON()), r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ ok: true, kod: 'ORNK-1234-ABCD', bitis: Date.now() + 86_400_000 }) })));
      await page.reload({ waitUntil: 'domcontentloaded' });
      await page.getByRole('button', { name: 'Kişi ekle' }).click({ timeout: 15_000 });
      const d = page.getByRole('dialog', { name: 'Kişi ekle' });
      await d.getByLabel('E-posta').fill('yeni@ornek.example');
      const gonder = d.getByRole('button', { name: 'Davet kodu oluştur' });
      await gonder.click();
      await d.getByText('Göreceği şubeleri seçin').waitFor({ timeout: 5000 });
      await d.getByRole('radio', { name: /^Seçili şubeler/ }).check();
      await d.getByText('En az bir şube işaretleyin').waitFor({ timeout: 5000 });
      if (giden) throw new Error('şube seçilmeden davet gitti');
      await d.getByRole('checkbox').first().check();
      return async () => {
        await gonder.click();
        await page.getByRole('dialog', { name: 'Davet kodu' }).waitFor({ timeout: 5000 });
        if (JSON.stringify(giden?.subeler) !== JSON.stringify([shops[0].id])) throw new Error(`davet seçili şubeyi taşımadı: ${JSON.stringify(giden?.subeler)}`);
        await page.getByRole('button', { name: 'Tamam' }).click();
        await page.unroute('**/api/uzaktan/dukkanlar');
        await page.unroute('**/api/kontrol/uye');
      };
    },
  },
  {
    // Dalga 2: ürün görseli penceresi (satırın Görsel düğmesi)
    route: '/uzaktan-yonetim?sekme=menu',
    name: 'gorsel-penceresi',
    run: async (page) => {
      await page.getByRole('button', { name: /^Görsel: / }).first().click({ timeout: 10_000 });
      await page.getByRole('dialog', { name: 'Ürün görseli' }).waitFor({ timeout: 5000 });
    },
  },
  {
    // Dalga 2: toplu % (seçim, önizleme; gönderilmez). Panelin fiyatları örnek yanıtla
    route: '/uzaktan-yonetim?sekme=menu',
    name: 'toplu-penceresi',
    run: async (page) => {
      await page.route('**/api/kontrol/menu**', (r) => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(panelFiyatOrnegi()) }));
      await page.reload({ waitUntil: 'domcontentloaded' });
      await page.getByRole('button', { name: 'Toplu % değiştir' }).click({ timeout: 15_000 });
      await page.getByRole('button', { name: 'Görünenleri seç' }).click();
      await page.getByRole('button', { name: 'Önizle' }).click();
      const d = page.getByRole('dialog', { name: 'Toplu fiyat değişikliği' });
      await d.waitFor({ timeout: 5000 });
      await d.getByLabel(/Değişim/).fill('10');
      await d.getByRole('region', { name: 'Önizleme' }).waitFor({ timeout: 5000 });
    },
  },
  {
    route: '/uzaktan-yonetim?sekme=menu',
    name: 'kasa-urunu-duzenle',
    run: async (page) => {
      await page.getByRole('button', { name: /^Düzenle: / }).first().click({ timeout: 10_000 });
      await page.getByRole('dialog', { name: 'Ürünü düzenle' }).waitFor({ timeout: 5000 });
    },
  },
  {
    route: '/uzaktan-yonetim?sekme=menu',
    name: 'kasa-urunu-kaldir',
    run: async (page) => {
      await page.getByRole('button', { name: /^Kaldır: / }).first().click({ timeout: 10_000 });
      await page.getByRole('dialog', { name: /satıştan kaldırılsın mı$/ }).waitFor({ timeout: 5000 });
    },
  },
  {
    // Fiyat (K5): panelin fiyatları örnek yanıtla (örnek bulut panele gitmez); siteden gelen ürünün fiyat penceresi
    route: '/uzaktan-yonetim?sekme=menu',
    name: 'fiyat-penceresi',
    run: async (page) => {
      await page.route('**/api/kontrol/menu**', (r) => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(panelFiyatOrnegi()) }));
      await page.reload({ waitUntil: 'domcontentloaded' });
      await page.getByRole('button', { name: 'Düzenle (fiyat): Matcha Latte' }).click({ timeout: 15_000 });
      await page.getByRole('dialog', { name: 'Fiyatı değiştir' }).waitFor({ timeout: 5000 });
      await page.getByRole('button', { name: /^Yarın 05:00|^Bugün 05:00/ }).click();
    },
  },
  {
    // K1: büyük değişim (215 ₺ → 500 ₺, iki katından fazla) kırmızı onay ister; onaydan vazgeçilir, panele yazılmaz
    route: '/uzaktan-yonetim?sekme=menu',
    name: 'fiyat-buyuk-degisim',
    run: async (page) => {
      const yazilan = [];
      await page.route('**/api/kontrol/menu**', (r) => (r.request().method() === 'POST' ? (yazilan.push(r.request().postData()), r.fulfill({ status: 500, body: '{}' })) : r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(panelFiyatOrnegi()) })));
      await page.reload({ waitUntil: 'domcontentloaded' });
      await page.getByRole('button', { name: 'Fiyatı değiştir: Matcha Latte' }).click({ timeout: 15_000 });
      const pencere = page.getByRole('dialog', { name: 'Fiyatı değiştir' });
      await pencere.waitFor({ timeout: 5000 });
      await pencere.getByRole('textbox', { name: /^Fiyat/ }).fill('500');
      await pencere.getByText('Marina · Matcha Latte: 215 ₺ → 500 ₺ (+132,6 %) · Hemen').waitFor({ timeout: 5000 });
      await page.getByRole('button', { name: 'Panele yaz' }).click();
      await page.getByRole('dialog', { name: 'Fiyat çok değişiyor' }).waitFor({ timeout: 5000 });
      return async () => {
        await page.getByRole('dialog', { name: 'Fiyat çok değişiyor' }).getByRole('button', { name: 'Vazgeç' }).click();
        await page.getByRole('dialog', { name: 'Fiyat çok değişiyor' }).waitFor({ state: 'detached', timeout: 5000 });
        if (yazilan.length) throw new Error('büyük değişim: onaysız panele yazıldı');
        await page.unroute('**/api/kontrol/menu**');
      };
    },
  },
  {
    // K1: ana şube (Tuzla) yazımında panel öteki şubelerin de etkileneceğini söyler: iki seçenek, "yalnız Tuzla" seçili.
    // Seçenekler yalnız panel `takipci`yi bildiriyorsa (PR-P1); eski panelde bugünkü "Yine de değiştir" onayı
    route: '/uzaktan-yonetim?sekme=menu',
    name: 'fiyat-tuzla-secimi',
    run: async (page) => {
      const yazilan = [];
      await page.route('**/api/kontrol/menu**', (r) => {
        if (r.request().method() !== 'POST') return r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ ...panelFiyatOrnegi(), sube: 'tuzla', subeAdi: 'Tuzla', home: true, takipci: ['sabitle', 'birlikte'] }) });
        yazilan.push(JSON.parse(r.request().postData() ?? '{}'));
        return r.fulfill({ status: 409, contentType: 'application/json', body: JSON.stringify({ error: 'Marina şubesi bu ürünün fiyatını Tuzla’dan alıyor', code: 'taban_etkiler', subeler: [{ id: 'marina', ad: 'Marina' }] }) });
      });
      await page.reload({ waitUntil: 'domcontentloaded' });
      await page.getByRole('button', { name: 'Fiyatı değiştir: Matcha Latte' }).click({ timeout: 15_000 });
      const pencere = page.getByRole('dialog', { name: 'Fiyatı değiştir' });
      await pencere.getByRole('textbox', { name: /^Fiyat/ }).fill('230');
      await page.getByRole('button', { name: 'Panele yaz' }).click();
      const yalniz = pencere.getByRole('radio', { name: 'Yalnız Tuzla (Marina bugünkü fiyatında kalsın)' });
      await yalniz.waitFor({ timeout: 5000 });
      await pencere.getByRole('radio', { name: 'Marina’da da değişsin' }).waitFor({ timeout: 5000 });
      if (!(await yalniz.isChecked())) throw new Error('Tuzla seçimi: varsayılan "yalnız Tuzla" değil');
      if (yazilan.length !== 1 || 'takipci' in yazilan[0] || 'tabanOnay' in yazilan[0]) throw new Error('Tuzla seçimi: ilk yazım seçimsiz gitmeliydi');
      return async () => {
        await page.unroute('**/api/kontrol/menu**');
      };
    },
  },
  {
    // K1: Hemen yazılan fiyatın kasaya geçişi satırda: kasa yeni fiyatı alınca (açılış verisi) "Kasaya geçti hh:mm:ss"
    route: '/uzaktan-yonetim?sekme=menu',
    name: 'fiyat-kasaya-gecti',
    run: async (page) => {
      let yazildi = false;
      await page.route('**/api/kontrol/menu**', (r) => {
        if (r.request().method() !== 'POST') return r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(panelFiyatOrnegi()) });
        yazildi = true;
        const sonraki = { priceMinor: 23000, priceMinorL: 0 };
        return r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ ok: true, degisti: true, mesaj: 'Marina · Matcha Latte: hemen 215 ₺ → 230 ₺', onceki: { priceMinor: 21500, priceMinorL: 0 }, sonraki, effectiveFrom: new Date().toISOString(), hemen: true, siteyeYazildi: false, isaret: '7.0' }) });
      });
      // Kasa yeni fiyatı aldı: yazımdan sonraki açılış verisinde Matcha Latte 230 ₺ (koşullu istek yerine tam yanıt)
      await page.route('**/api/bootstrap**', async (r) => {
        if (!yazildi) return r.fallback();
        const headers = { ...r.request().headers() };
        delete headers['if-none-match'];
        const res = await r.fetch({ headers });
        const boot = await res.json();
        await r.fulfill({ response: res, json: { ...boot, products: boot.products.map((p) => (p.name === 'Matcha Latte' ? { ...p, price: 23000 } : p)) } });
      });
      await page.reload({ waitUntil: 'domcontentloaded' });
      await page.getByRole('button', { name: 'Fiyatı değiştir: Matcha Latte' }).click({ timeout: 15_000 });
      const pencere = page.getByRole('dialog', { name: 'Fiyatı değiştir' });
      await pencere.getByRole('textbox', { name: /^Fiyat/ }).fill('230');
      await page.getByRole('button', { name: 'Panele yaz' }).click();
      await pencere.waitFor({ state: 'detached', timeout: 5000 });
      await page.getByRole('status').filter({ hasText: /^Kasaya geçti \d\d:\d\d:\d\d$/ }).first().waitFor({ timeout: 20_000 });
      return async () => {
        await page.unroute('**/api/kontrol/menu**');
        await page.unroute('**/api/bootstrap**');
      };
    },
  },
  {
    // K1: panel yolu kapalı (panele ulaşılamadı): neden bir kez, Yeniden dene; siteden gelen satır dokunulmaz. Kasada
    // açılmış ürün yine açılır: yalnız fiyatlık pencere (`urun.duzenle`)
    route: '/uzaktan-yonetim?sekme=menu',
    name: 'fiyat-kapali-ve-kasa-urunu',
    run: async (page) => {
      await page.route('**/api/kontrol/menu**', (r) => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ ok: false, neden: 'Asil yönetim paneline ulaşılamadı; biraz sonra yeniden deneyin', kod: 'panel_ulasilamadi' }) }));
      await page.reload({ waitUntil: 'domcontentloaded' });
      await page.getByText('Fiyat düzenleme kapalı').waitFor({ timeout: 15_000 });
      await page.getByRole('button', { name: 'Yeniden dene' }).waitFor({ timeout: 5000 });
      if ((await page.getByRole('button', { name: 'Fiyatı değiştir: Matcha Latte' }).count()) > 0) throw new Error('kapalı bant: siteden gelen satır yine dokunulur');
      if (!(await page.getByRole('button', { name: 'Düzenle (fiyat): Matcha Latte' }).isDisabled())) throw new Error('kapalı bant: Düzenle açık');
      await page.getByRole('button', { name: /^Fiyatı değiştir: / }).first().click({ timeout: 5000 });
      const pencere = page.getByRole('dialog', { name: 'Fiyatı değiştir' });
      await pencere.getByText(/yalnız bu kasada satılır$/).waitFor({ timeout: 5000 });
      await pencere.getByRole('button', { name: 'Kasaya gönder' }).waitFor({ timeout: 5000 });
      return async () => {
        await page.unroute('**/api/kontrol/menu**');
      };
    },
  },
  {
    // Kasa Asistanı görüşme geçmişi (KEL-3): ortam hazırken Erişim'deki Asistan kartının altında son görüşmeler. Ayar ve
    // geçmiş uçları taklit (sahip, ortam tam): uzun özet, yarıda kalan görüşme ve sesli görüşme taranır
    route: '/uzaktan-yonetim?sekme=erisim',
    name: 'asistan-gecmisi',
    run: async (page) => {
      const ortam = Object.fromEntries(['ELEVENLABS_API_KEY', 'ELEVENLABS_POS_AGENT_ID', 'AGENT_TOOL_SECRET', 'AGENT_SESSION_SECRET', 'ELEVENLABS_WEBHOOK_SECRET'].map((k) => [k, true]));
      await page.route('**/api/asistan-ses/ayar', (r) => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ demo: false, hazir: true, ortam, ayar: { acik: true, deneme: false, gunlukSinir: 10, denemeSubesi: null } }) }));
      const simdi = Date.now();
      const gorusmeler = [
        { at: simdi - 120_000, baslangic: simdi - 300_000, sureSn: 3, aracSayisi: 0, aracAdlari: [], hata: 'Bağlantı koptu', kanal: 'sesli', ozet: null },
        { at: simdi - 3_600_000, baslangic: simdi - 3_800_000, sureSn: 185, aracSayisi: 3, aracAdlari: ['bugun_ciro', 'sube_karsilastir', 'en_cok_satanlar'], hata: null, kanal: 'yazili', ozet: 'Kullanıcı bugünkü ciroyu ve Tuzla ile Marina’nın karşılaştırmasını sordu. Asistan iki şubenin cirosunu, fiş sayısını ve ortalama fişi okudu; en çok satan ürünlerin Matcha Latte, Filtre Kahve ve San Sebastian olduğunu söyledi. Kullanıcı yarın için stok önerisi istedi; asistan yalnız okuyabildiğini, stok önerisi veremeyeceğini açıkladı.' },
        { at: simdi - 86_400_000, baslangic: null, sureSn: null, aracSayisi: 1, aracAdlari: ['bugun_ciro'], hata: null, kanal: null, ozet: 'Ciro soruldu' },
      ];
      await page.route('**/api/asistan-ses/gecmis', (r) => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ demo: false, hazir: true, gorusmeler }) }));
      await page.reload({ waitUntil: 'domcontentloaded' });
      const liste = page.getByRole('list', { name: 'Son görüşmeler' });
      await liste.waitFor({ timeout: 15_000 });
      const sorun = [];
      if ((await liste.getByRole('listitem').count()) !== 3) sorun.push('üç görüşme listelenmedi');
      if (!(await liste.getByText('Yarıda kaldı').isVisible())) sorun.push('yarıda kalan görüşme işaretlenmedi');
      if (!(await liste.getByText(/3 dk 5 sn · Yazılı · 3 rapor okundu$/).isVisible())) sorun.push('künye (süre, kanal, rapor) yazılmadı');
      if (!(await liste.getByText('Özet yok').isVisible())) sorun.push('özetsiz görüşme "Özet yok" demedi');
      if (sorun.length) throw new Error(`asistan geçmişi: ${sorun.join('; ')}`);
      return async () => {
        await page.unroute('**/api/asistan-ses/ayar');
        await page.unroute('**/api/asistan-ses/gecmis');
      };
    },
  },
  {
    // Kasa asistanının kurulumu (docs/ASISTAN-SES.md "Kasa asistanının ajanı"): Erişim'deki Asistan kartından önizleme, onay
    // ve sonuç. Üç uç da taklit: ElevenLabs'e istek gitmez. Önizleme penceresi taranır; onay planın özetiyle gider
    route: '/uzaktan-yonetim?sekme=erisim',
    name: 'kasa-asistani-kurulum',
    run: async (page) => {
      const durum = { demo: false, anahtar: true, onizlemeDagitimi: false, etkin: false, guncel: false, yarim: false, at: null };
      const ayar = (kod, yeni, eski = null) => ({ kod, eski, yeni });
      const plan = {
        ajan: 'yeni',
        ajanAdi: 'AsilPOS Kasa Asistanı',
        oncekiYok: true,
        ortamAtlandi: true,
        yeniAraclar: 10,
        degisenAraclar: 0,
        ayniAraclar: 0,
        ayarlar: [ayar('giris', true), ayar('izinler', null), ayar('istem', null), ayar('ekler', false, true), ayar('sesKaydi', false), ayar('saklama', 7), ayar('sure', 600), ayar('sinir', 600), ayar('model', 'claude-opus-5-5'), ayar('dusunme', 'medium'), ayar('sabir', 'patient')],
        izin: 'bilinmiyor',
        degisiklikVar: true,
        onay: 'e2e-onay',
      };
      const onaylar = [];
      const json = (body) => ({ status: 200, contentType: 'application/json', body: JSON.stringify(body) });
      await page.route('**/api/asistan-ses/kasa-kurulum/onizle', (r) => r.fulfill(json(plan)));
      await page.route('**/api/asistan-ses/kasa-kurulum', (r) => {
        if (r.request().method() === 'GET') return r.fulfill(json(durum));
        onaylar.push(r.request().postDataJSON());
        return r.fulfill(json({ ...durum, etkin: true, guncel: true, at: Date.now(), tutmayan: ['dinleme'] }));
      });
      const ac = async (satir = '10 kasa aracı eklenir') => {
        await page.reload({ waitUntil: 'domcontentloaded' });
        await page.getByRole('button', { name: 'Kasa asistanını kur', exact: true }).click({ timeout: 15_000 });
        const pencere = page.getByRole('dialog', { name: 'Kasa asistanı' });
        await pencere.getByText(satir, { exact: false }).waitFor({ timeout: 8000 });
        return pencere;
      };
      let pencere = await ac();
      if (onaylar.length) throw new Error('kasa asistanı: önizleme kurulumu başlattı');
      await pencere.getByText('Yanıttan önce düşünme').waitFor({ timeout: 5000 });
      await pencere.getByText('Daha önce kurulan ajan ElevenLabs hesabınızda bulunamadı', { exact: false }).waitFor({ timeout: 5000 });
      await pencere.getByText('Kaldırılır', { exact: true }).waitFor({ timeout: 5000 });
      await pencere.getByText('600 görüşme', { exact: true }).waitFor({ timeout: 5000 });
      await pencere.getByRole('button', { name: 'Onayla ve kur', exact: true }).click();
      await pencere.getByText('Kasa asistanı hazır').waitFor({ timeout: 8000 });
      await pencere.getByText('ElevenLabs şu ayarları almadı: Dinleme modeli').waitFor({ timeout: 5000 });
      if (JSON.stringify(onaylar) !== '[{"onay":"e2e-onay"}]') throw new Error(`kasa asistanı: onay beklenen gibi değil ${JSON.stringify(onaylar)}`);
      // Ajan zaten yeni sürümün ayarlarında: onay yine verilebilir, pencere yalnız kaydın yenileneceğini söyler
      const ilkPlan = { ...plan };
      Object.assign(plan, { ajan: 'var', oncekiYok: false, ortamAtlandi: false, yeniAraclar: 0, ayniAraclar: 10, ayarlar: [], izin: 'var' });
      pencere = await ac('10 kasa aracı aynı kalır');
      await pencere.getByText('yalnız kurulum kaydı yenilenir', { exact: false }).waitFor({ timeout: 5000 });
      await pencere.getByRole('button', { name: 'Onayla ve güncelle', exact: true }).waitFor({ timeout: 5000 });
      Object.assign(plan, ilkPlan);
      // Taranan durum önizlemedir (en uzun içerik)
      pencere = await ac();
      return async () => {
        await page.unroute('**/api/asistan-ses/kasa-kurulum/onizle');
        await page.unroute('**/api/asistan-ses/kasa-kurulum');
      };
    },
  },
  {
    // Kasa Asistanı (KEL-2): bulut ortamı tamken kart görünür. Oturum ucu ve ElevenLabs'in WebSocket'i taklit: dışarıya
    // hiçbir istek gitmez. Ajan yanıt yazar, servis modu taslağı ve adı tutmayan bir Tükendi isteği gelir; taslak kartı
    // (Uygula, Vazgeç) taranır, Vazgeç'le hiçbir komut gönderilmez
    route: '/uzaktan-yonetim?sekme=kasa',
    name: 'asistan-taslak',
    run: async (page) => {
      const giden = [];
      const komutlar = [];
      await page.route('**/api/kontrol/durum', async (r) => {
        const res = await r.fetch();
        await r.fulfill({ response: res, json: { ...(await res.json()), demo: false, asistan: true } });
      });
      await page.route('**/api/asistan-ses/oturum', (r) =>
        r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ signedUrl: 'wss://api.elevenlabs.io/v1/convai/conversation?agent_id=e2e&conversation_signature=e2e', bitis: new Date(Date.now() + 3600_000).toISOString(), dinamikDegiskenler: { secret__oturum: 'e2e', isletme: 'işletmeniz', kullanici_rolu: 'Sahip', oturum_kimligi: 'e2e' } }) }),
      );
      await page.route('**/api/kontrol/komut', (r) => (komutlar.push(r.request().postData()), r.fulfill({ status: 500, body: '{}' })));
      await page.routeWebSocket(/^wss:\/\/api\.elevenlabs\.io\//, (ws) => {
        ws.onMessage((m) => {
          const v = JSON.parse(String(m));
          giden.push(v);
          if (v.type === 'conversation_initiation_client_data') {
            ws.send(JSON.stringify({ type: 'conversation_initiation_metadata', conversation_initiation_metadata_event: { conversation_id: 'e2e' } }));
          } else if (v.type === 'user_message') {
            ws.send(JSON.stringify({ type: 'agent_response', agent_response_event: { agent_response: 'Bugün ciro 12.450,50 ₺. Servis modunu self servise almak için taslak hazırladım.' } }));
            ws.send(JSON.stringify({ type: 'client_tool_call', client_tool_call: { tool_name: 'servis_modu_taslagi', tool_call_id: 't1', parameters: { mod: 'self' } } }));
            ws.send(JSON.stringify({ type: 'client_tool_call', client_tool_call: { tool_name: 'tukendi_taslagi', tool_call_id: 't2', parameters: { ad: 'Böyle bir ürün yok', tur: 'urun', satista: false } } }));
          }
        });
      });
      await page.reload({ waitUntil: 'domcontentloaded' });
      await page.getByRole('button', { name: 'Asistanı aç' }).click({ timeout: 15_000 });
      const kutu = page.getByRole('textbox', { name: 'Asistana yazın' });
      await kutu.waitFor({ timeout: 5000 });
      await kutu.fill('bugün ciro ne kadar?');
      await page.locator('form').filter({ has: kutu }).getByRole('button', { name: 'Gönder', exact: true }).click();
      const gorusme = page.getByRole('list', { name: 'Görüşme' });
      await gorusme.getByText('Servis modu: Self servis').waitFor({ timeout: 5000 });
      await gorusme.getByRole('button', { name: 'Uygula', exact: true }).waitFor({ timeout: 5000 });
      // Araç sonuçları ajana döner: taslak "ekranda", tutmayan ad hata olarak (taslak açılmaz)
      for (let i = 0; i < 50 && giden.filter((v) => v.type === 'client_tool_result').length < 2; i++) await page.waitForTimeout(100);
      const sonuc = Object.fromEntries(giden.filter((v) => v.type === 'client_tool_result').map((v) => [v.tool_call_id, v]));
      const sorun = [];
      if (giden[0]?.type !== 'conversation_initiation_client_data' || giden[0]?.conversation_config_override?.conversation?.text_only !== true) sorun.push('ilk ileti yalnız metin görüşmesi değil');
      if (!sonuc.t1 || sonuc.t1.is_error) sorun.push('servis modu taslağının sonucu ajana dönmedi');
      if (!sonuc.t2 || !sonuc.t2.is_error) sorun.push('adı tutmayan Tükendi isteği hata olarak dönmedi');
      if ((await gorusme.getByText(/^Tükendi:/).count()) > 0) sorun.push('adı tutmayan ürüne taslak açıldı');
      if (komutlar.length) sorun.push('Uygula’ya basılmadan komut gönderildi');
      if (sorun.length) throw new Error(`asistan: ${sorun.join('; ')}`);
      // Kapanış (tarama ve ekran görüntüsünden sonra): Vazgeç komut göndermez, görüşme biter, yönlendirmeler kalkar
      return async () => {
        await gorusme.getByRole('button', { name: 'Vazgeç', exact: true }).click();
        await gorusme.getByText('Vazgeçildi; hiçbir şey gönderilmedi').waitFor({ timeout: 5000 });
        if (komutlar.length) throw new Error('asistan: Vazgeç komut gönderdi');
        await page.getByRole('button', { name: 'Görüşmeyi bitir' }).click();
        await page.unroute('**/api/kontrol/durum');
        await page.unroute('**/api/asistan-ses/oturum');
        await page.unroute('**/api/kontrol/komut');
      };
    },
  },
  {
    // Mağazanın denemesini uzaktan bitirme: sahibin kartı, kasanın gönderdiği sayılarla. Özet ve komut uçları taklit; düğme
    // ancak liste görülüp şubenin adı yazılınca açılır, komut görülen sayıların iziyle gider
    route: '/uzaktan-yonetim?sekme=kasa',
    name: 'deneme-bitir',
    run: async (page) => {
      const komutlar = [];
      const kuyruk = { bekleyen: [], bitti: null };
      const durum = denemePaneli({}, kuyruk);
      await page.route('**/api/kontrol/durum', durum);
      await page.route('**/api/kontrol/komut', denemeKomutu(komutlar, kuyruk));
      await page.reload({ waitUntil: 'domcontentloaded' });
      await page.getByRole('heading', { name: 'Denemeyi bitir', exact: true }).waitFor({ timeout: 15_000 });
      await denemeKarti(page, komutlar, kuyruk, { bitir: 'Denemeyi bitir', gordum: 'Listeyi gördüm', onay: /^Onay için şubenin adını yazın/, kalir: /KALIR$/, silinir: /SİLİNİR$/, onceListe: /^Önce listeye bakıp/, onceAd: 'Bitirmek için şubenin adını yazın', tutmuyor: 'şubenin adıyla aynı değil', bekliyor: /^Bitirme isteği gönderildi.*30 dakika/, geriAl: 'Geri al', bitti: /^Deneme bitti.*14 satış ve 3 gün silindi/ });
      return async () => {
        await page.unroute('**/api/kontrol/durum', durum);
        await page.unroute('**/api/kontrol/komut');
      };
    },
  },
];

const DENEME_SUBESI = 'Örnek Mağaza';
const BITIRME_OZETI = 'Denemeyi bitir: yalnız deneme satışları silinir, stok ve sayımlar kalır';
const BITIRME_SONUCU = 'Deneme bitti, gerçek kullanım başladı: 14 satış ve 3 gün silindi, 2 sayım kaldı. Yedek kasada ve bulutta';
/** Komut ucu: bitirme isteğini kuyruğa koyar, panel onu bekleyen olarak gösterir */
function denemeKomutu(komutlar, kuyruk) {
  return (r) => {
    komutlar.push(JSON.parse(r.request().postData()));
    const komut = { id: 'e2e-deneme-1', tur: 'deneme.bitir', ozet: BITIRME_OZETI, kim: 'Örnek', at: Date.now(), durum: 'bekliyor', mesaj: null, bitti: null };
    kuyruk.bekleyen.push(komut);
    return r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ ok: true, komut }) });
  };
}

/**
 * Denemesi süren, stoğu olan mağazanın özeti: kasanın son önizlemesi (shared/kontrol.ts DenemeOnizlemesi). `kuyruk`:
 * bekleyen bitirme isteği; `bitti` olunca kasa uygulamıştır (tür özetten düşer, sonuç geçmişte)
 */
function denemePaneli(ek = {}, kuyruk = { bekleyen: [], bitti: null }) {
  return async (r) => {
    const res = await r.fetch();
    const panel = await res.json();
    if (!panel.durum) return r.fulfill({ response: res, json: panel });
    const liste = [
      { ad: 'Uzun adlı örnek ürün, karar verilemeyen satır, büyük boy', depo: null, once: 12, sonra: 14, rafaBak: true, belirsiz: true },
      { ad: 'Örnek ürün', depo: 'Arka depo', once: 95, sonra: 100, rafaBak: true, belirsiz: false },
      ...Array.from({ length: 8 }, (_, i) => ({ ad: `Ürün ${i + 1}`, depo: null, once: i, sonra: i + 2, rafaBak: false, belirsiz: false })),
    ];
    const sayilar = {
      iz: 'a'.repeat(32),
      kalan: { sayim: 2, malKabul: 1, cikis: 0, transfer: 1, urun: 640, adet: 5210, musteri: 3 },
      silinen: { satis: 14, odeme: 15, iade: 1, gun: 3, kasaHareketi: 2 },
      ek: { musteri: 1, denetim: 22, fis: 0, platform: 0, rezervasyon: 0 },
      degisen: 72,
      liste,
      toplam: 72,
      urun: 72,
      gorulmeli: true,
      panelDisi: 1,
      kapanan: ['Örnek Kasiyer', 'Örnek Müdür'],
    };
    const { gun: _g, ...durum } = panel.durum;
    await r.fulfill({
      response: res,
      json: {
        ...panel,
        demo: false,
        ben: { ...panel.ben, rol: 'sahip' },
        bekleyen: kuyruk.bekleyen,
        gecmis: kuyruk.bitti ? [kuyruk.bitti, ...panel.gecmis] : panel.gecmis,
        kasa: { ...panel.kasa, sonGorulme: Date.now(), gunAcik: false },
        durum: kuyruk.bitti ? { ...durum, gun: null, ...ek } : { ...durum, gun: null, ...ek, turler: [...durum.turler, 'deneme.bitir'], deneme: { at: Date.now() - 60_000, sube: DENEME_SUBESI, sayilar } },
      },
    });
  };
}

/**
 * Kartın akışı iki dilde aynı: düğme kapalı başlar, liste ve ad tamamlanınca açılır, komut görülen sayıların iziyle gider.
 * Beklerken formun yerinde isteğin süresi ve Geri al, kasa uygulayınca kartın yerinde sonuç durur
 */
async function denemeKarti(page, komutlar, kuyruk, ad) {
  const kart = page.locator('#deneme');
  const dugme = kart.getByRole('button', { name: ad.bitir, exact: true });
  await page.getByText(ad.kalir).waitFor({ timeout: 5000 });
  await page.getByText(ad.silinir).waitFor({ timeout: 5000 });
  const kutu = page.getByRole('textbox', { name: ad.onay });
  if (!(await dugme.isDisabled())) throw new Error('deneme: ad yazılmadan bitirme düğmesi açık');
  await kutu.fill(DENEME_SUBESI);
  if (!(await dugme.isDisabled())) throw new Error('deneme: liste görülmeden bitirme düğmesi açık');
  // Kapalı düğmenin nedeni yazıyla: önce liste, sonra ad; yanlış ad alanın altında
  await page.getByText(ad.onceListe).waitFor({ timeout: 5000 });
  await page.getByRole('switch', { name: ad.gordum }).click();
  await kutu.fill('');
  await page.getByText(ad.onceAd).waitFor({ timeout: 5000 });
  await kutu.fill('Başka Şube');
  await page.getByRole('alert').filter({ hasText: ad.tutmuyor }).waitFor({ timeout: 5000 });
  if (!(await dugme.isDisabled())) throw new Error('deneme: yanlış adla bitirme düğmesi açık');
  await kutu.fill(DENEME_SUBESI);
  await dugme.click({ timeout: 5000 });
  for (let i = 0; i < 50 && !komutlar.length; i++) await page.waitForTimeout(100);
  const beklenen = { tur: 'deneme.bitir', veri: { islem: 'bitir', iz: 'a'.repeat(32), gordum: true, onay: DENEME_SUBESI } };
  const { tur, veri } = komutlar[0] ?? {};
  if (komutlar.length !== 1 || JSON.stringify({ tur, veri }) !== JSON.stringify(beklenen)) throw new Error(`deneme: giden komut ${JSON.stringify(komutlar)}`);
  const bekleyenNot = kart.getByRole('status').filter({ hasText: ad.bekliyor });
  await bekleyenNot.waitFor({ timeout: 5000 });
  if ((await kutu.count()) > 0) throw new Error('deneme: istek beklerken ad kutusu duruyor');
  if (!(await dugme.isDisabled()) || (await kart.getByRole('button', { name: ad.geriAl, exact: true }).isDisabled())) throw new Error('deneme: istek beklerken bitirme açık ya da Geri al kapalı');
  await ad.beklerken?.();
  // Kasa uyguladı: sonraki yoklamada kart kalkar, yerinde sonuç durur
  kuyruk.bitti = { ...kuyruk.bekleyen[0], durum: 'uygulandi', mesaj: BITIRME_SONUCU, bitti: Date.now() };
  kuyruk.bekleyen = [];
  await kart.getByText(ad.bitti).waitFor({ timeout: 25_000 });
  if ((await dugme.count()) > 0) throw new Error('deneme: bittikten sonra bitirme düğmesi duruyor');
}

/**
 * İki adımlı girişin açılışının yanıtı (shared/kontrol.ts IkiAdimBaslatYaniti): RFC 6238'in örnek anahtarı, gerçek hesap
 * değil
 */
function ikiAdimKurulumu() {
  const anahtar = 'GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ';
  return { ok: true, adres: `otpauth://totp/AsilPOS%20Uzaktan:sahip%40ornek.example?secret=${anahtar}&issuer=AsilPOS%20Uzaktan&algorithm=SHA1&digits=6&period=30`, anahtar, bitis: Date.now() + 600_000 };
}

/** Panelin fiyatları (GET kontrol/menu, shared/panel-fiyat.ts KontrolMenuPaneli): örnek özetin iki siteli ürünü */
function panelFiyatOrnegi() {
  const yarin = new Date(Date.now() + 86_400_000).toISOString();
  const kalem = (siteMenuId, ad, fiyat, bekleyen = []) => ({ id: null, siteMenuId, ad, kaynak: 'site', tekBoy: true, fiyat: { priceMinor: fiyat, priceMinorL: 0 }, kendi: true, bekleyen, surum: '0123456789ab', can: true, zamanli: true });
  return {
    ok: true,
    sube: 'marina',
    subeAdi: 'Marina',
    home: false,
    now: new Date().toISOString(),
    isaret: '6.0',
    kasa: null,
    yarin0500: yarin,
    yarin0500Etiket: 'Yarın 05:00 (4 Ara)',
    kalemler: [kalem('mnu-0001', 'Matcha Latte', 21500, [{ effectiveFrom: yarin, priceMinor: 23000, priceMinorL: 0, kim: 'Örnek (Uzaktan)' }]), kalem('mnu-0002', 'Çilekli Matcha', 26000)],
  };
}

/** Bağlı kasa gibi: örnek panelin `demo` işareti kalkar (yalnız REMOTE_STATES taranırken) */
async function connectedPanel(route) {
  const res = await route.fetch();
  const panel = await res.json();
  await route.fulfill({ response: res, json: { ...panel, demo: false } });
}

/**
 * İki şube (sahibin canlı düzeni, 29 Kasım 2026; shared/uzaktan-sube.ts): şube şeridi, "Tümü" (biri çevrimdışı), tek şube
 * ve "Tümü"de şube isteyen ekranlar. Şube listesi ve Tümü'nün yanıtı bulutun örneği (uydurma rakamlar), ekranların geri
 * kalanı örnek gün. Seçim adresten okunur (`?sube=`); her durum sayfayı o adresle açar
 */
const SUBE_A = 'a1b2c3d4e5f6a7b8c9d0e1f2';
const SUBE_B = 'f1e2d3c4b5a6f7e8d9c0b1a2';
export const REMOTE_SHOP_ROUTES = ['/patron?sube=tumu', '/uzaktan-yonetim?sube=tumu', '/masalar?sube=tumu', `/patron?sube=${SUBE_A}`, `/uzaktan-yonetim?sube=${SUBE_A}`];

function shopMocks(now) {
  const date = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Istanbul' }).format(new Date(now - 5 * 3600_000));
  const marina = { id: SUBE_B, ad: 'Tuzla Marina', at: now - 60_000, gunAcik: true, rakam: { t: date, n: 1_234_550, r: 41, oc: 3, ot: 45_000 }, sonGorulme: now - 60_000, surum: '0.4.0', build: 1000, dahil: 'dahil' };
  // Köşk iki saattir veri göndermiyor (internet kesik): rakamları aynı günün, toplamda kalır ve işaretlenir
  const kosk = { id: SUBE_A, ad: 'Tuzla Köşk', at: now - 2 * 3600_000, gunAcik: true, rakam: { t: date, n: 655_000, r: 19, oc: 1, ot: 9_900 }, sonGorulme: now - 2 * 3600_000, surum: '0.3.9', build: 990, dahil: 'dahil' };
  const ciro = marina.rakam.n + kosk.rakam.n;
  const adisyon = marina.rakam.r + kosk.rakam.r;
  return {
    shops: [
      { id: SUBE_A, ad: 'Tuzla Köşk', at: kosk.at },
      { id: SUBE_B, ad: 'Tuzla Marina', at: marina.at },
    ],
    tumu: { tarih: date, toplam: { ciro, adisyon, ortalama: Math.round(ciro / adisyon), acikAdet: 4, acikTutar: 54_900 }, dahil: [SUBE_A, SUBE_B], subeler: [kosk, marina] },
  };
}

/**
 * İki kafenin yanında şilinle çalışan Kenya mağazası (KP-11): bulutun yanıtı (tests/uzaktan-tumu-para.test.ts aynı biçimi
 * gerçek uçta denetler). Mağaza bir gün ileride; toplam ve günü iki kafenin kalır. Rakamlar uydurma
 */
const SUBE_KES = '0a1b2c3d4e5f6a7b8c9d0e1f';
/** Şube şeridinin adı seçili şubenin dilinde (S-08 2. dilim): Türkçe "Şube", mağazada "Branch" */
const SUBE_GRUBU = /^(Şube|Branch)$/;
const TR_HARF = /[çğıöşüÇĞİÖŞÜ]/;
const TR_IZINLI = new Set(['Geçmiş', 'Erişim', 'Hesabım', 'Tümü']);
function withKenya(mock, now) {
  const yarin = new Date(Date.parse(`${mock.tumu.tarih}T00:00:00Z`) + 86_400_000).toISOString().slice(0, 10);
  const nairobi = { id: SUBE_KES, ad: 'Nairobi Westlands', at: now - 30_000, gunAcik: true, rakam: { t: yarin, n: 52_600_000, r: 112, oc: 2, ot: 526_000 }, sonGorulme: now - 30_000, surum: '0.4.0', build: 1000, para: { paraBirimi: 'KES', yerel: 'en-KE', kesir: 0 }, dahil: 'baska-para' };
  return { shops: [...mock.shops, { id: SUBE_KES, ad: nairobi.ad, at: nairobi.at }], tumu: { ...mock.tumu, subeler: [...mock.tumu.subeler, nairobi] } };
}

/** Kenya mağazasının profili (KP-11/2): şilin, profilin yereli, mağaza (tests/uzaktan-tek-sube.test.ts aynı profil) */
const KE_MAGAZA = {
  v: 1,
  ulke: 'KE',
  isTuru: 'perakende',
  sektor: 'ev_yasam',
  paraBirimi: 'KES',
  yerel: 'en-KE',
  kesir: 0,
  dil: 'en',
  vergi: { varsayilan: 'B', kodlar: [{ kod: 'B', oran: 16 }, { kod: 'C', oran: 0 }, { kod: 'A', oran: 0, muaf: true }] },
  ozellikler: ['barkod'],
};

/**
 * Tek şube seçiliyken o şubenin profili (KP-11/2): Kenya mağazası şilinle ve profilin yereliyle; masa, bar ve kafe
 * raporları yok; yerel ürünün fiyat penceresinde yazılan "5,000" beş bin şilin gider. Uzaktan yönetimde (KP-11/4): ödeme
 * dağılımında yemek kartı satırı yok, Kasa sekmesinde servis modu ve paket servis anahtarları kartı yok, ürün formunun
 * etiketi ve ilk değeri şilinle, büyük boy uyarısında satış adı ülkenin büyük harfiyle ("PILLOW"). Örnek bulut her şubeye
 * örnek günü verir: Nairobi'nin açılış verisine mağaza profili ve mağaza kasasının ayarları (self servis, bar kapalı)
 * eklenir, kasanın gerçek anlık görüntüsü gibi; boy adımında bir de yerel tek boylu ürün ("Pillow"). Ekran mağazanın
 * dilinde (S-08, 1. dilim): her adımda `<html lang>` İngilizce, kasada çevrilmiş ortak ekranlar (menü, patron paneli,
 * raporlar, ortak pencereler) İngilizce; Uzaktan'a özgü ekranlar da (2. dilim: Uzaktan yönetimin Menü ve Kasa sekmeleri,
 * pencereleri; Türkçe kalıntı taranır). Ardından "Tümü" (toplam değişmez) ve Tuzla (Türk lirası döner, şilin sızmaz;
 * ikisinde de ekran yine Türkçe, Uzaktan yönetim de). Bulgular
 * şube taramasının dizisine (konsol, sayfa hatası ve 4xx oraya yazılır), her adımda ayrı; sayfa sayısını döner
 */
async function kenyaFlow(context, page, problems, base, viewport, failures) {
  const where = (r) => `uzaktan · ${viewport} · Kenya mağazası › ${r}`;
  // Boy adımının yerel ürünü: açılış verisinin ilk yerel ürününün kopyası, tek boy, 1.500 şilin
  let pillow = false;
  // Deneme şeridi yalnız denemeyi bitirme adımında görünür
  let seritli = false;
  const kenyaBoot = async (r) => {
    if (r.request().headers()['x-laf-dukkan'] !== SUBE_KES) return r.fallback();
    const headers = { ...r.request().headers() };
    delete headers['if-none-match'];
    const res = await r.fetch({ headers });
    const boot = await res.json();
    const ornek = boot.products.find((p) => !p.extSource && !p.hidden && !p.isService);
    veri.add(JSON.stringify(boot));
    const products = pillow && ornek ? [...boot.products, { ...ornek, id: 'e2e-pillow', name: 'Pillow', posName: null, price: 150_000, priceL: null, sort: 9999 }] : boot.products;
    await r.fulfill({ response: res, json: { ...boot, products, profil: KE_MAGAZA, ...(seritli ? { integrations: { ...boot.integrations, deneme: true } } : {}), settings: { ...boot.settings, serviceMode: 'self', barEnabled: false } } });
  };
  await context.route('**/api/bootstrap', kenyaBoot);
  const duz = (t) => (t ?? '').replace(/\u00a0/g, ' ');
  // Türkçe kalıntı (S-08 2. dilim): Uzaktan'a özgü ekranlar da mağazanın dilinde. Türkçe harfli sözcük yalnız veride
  // (ürün, kategori ve şube adları, sunucunun yazdığı neden ve özet), bilerek Türkçe kalan hesap sekmelerinin adlarında
  // (Geçmiş, Erişim, Hesabım), "Tümü"de ve sürüm kartında (KS34: sürüm seçimi Uzaktan'da Türkçe) olur
  const veri = new Set();
  const turkceKalan = async (kok = 'main') => {
    const { metin, haric } = await page.evaluate((secici) => {
      const yer = [...document.querySelectorAll(secici)].filter((e) => e.checkVisibility?.() ?? true);
      const nitelik = (e) => ['title', 'aria-label', 'placeholder'].map((a) => e.getAttribute(a) ?? '').join(' ');
      const icinde = (e) => `${e.innerText} ${[e, ...e.querySelectorAll('[title],[aria-label],[placeholder]')].map(nitelik).join(' ')}`;
      const surum = [...document.querySelectorAll('section')].filter((b) => b.querySelector('h3')?.textContent?.trim() === 'Sürüm');
      const gruplar = [...document.querySelectorAll('[role="group"]')].filter((g) => g.querySelector('button[aria-pressed]'));
      return { metin: yer.map(icinde).join(' '), haric: [...surum, ...gruplar].map(icinde).join(' ') };
    }, kok);
    const ayir = (t) => duz(t).split(/[\s.,:;()“”"’'·/|→+–—…!?%]+/);
    const disari = new Set(ayir(haric));
    const v = [...veri].join(' ');
    return [...new Set(ayir(metin).filter((w) => TR_HARF.test(w) && !TR_IZINLI.has(w) && !disari.has(w) && !v.includes(w)))];
  };
  const kalintiDenetle = async (ne, kok) => {
    const kalan = await turkceKalan(kok);
    if (kalan.length) problems.push(`${ne}: İngilizce mağazada Türkçe kalan sözcük ${JSON.stringify(kalan)}`);
  };
  const ana = async () => duz(await page.locator('main').innerText({ timeout: 5000 }).catch(() => ''));
  const ac = async (yol) => {
    await page.goto(`${base}${yol}${yol.includes('?') ? '&' : '?'}sube=${SUBE_KES}&uzaktan=1`, { waitUntil: 'domcontentloaded' });
    await page.getByRole('group', { name: SUBE_GRUBU }).waitFor({ timeout: 15_000 });
    await settle(page);
  };
  // Ekranın dili (S-08): Kenya mağazasında İngilizce, "Tümü"de ve Tuzla'da Türkçe; menünün Raporlar bağlantısı o dilde
  const dilDenetle = async (beklenen) => {
    const lang = await page.evaluate(() => document.documentElement.lang);
    if (lang !== beklenen) problems.push(`<html lang> ${JSON.stringify(lang)}, beklenen ${JSON.stringify(beklenen)}`);
    const rapor = { en: 'Reports', tr: 'Raporlar' }[beklenen];
    const bag = page.locator('a[href="/raporlar"]:visible');
    if ((await bag.count()) > 0 && !(await bag.allTextContents()).some((t) => t.includes(rapor))) problems.push(`menüde Raporlar bağlantısı ${beklenen} değil: ${JSON.stringify(await bag.allTextContents())}`);
  };
  const adim = async (ad, is, dil = 'en') => {
    problems.length = 0;
    try {
      await is();
      await dilDenetle(dil);
      await check(page, viewport, problems);
      await page.screenshot({ path: join(ROOT, 'e2e/out', `uzaktan-${viewport}-kenya-${ad}.png`) });
    } catch (e) {
      problems.push(String(e?.message ?? e).split('\n')[0]);
      await page.screenshot({ path: join(ROOT, 'e2e/out', `hata-uzaktan-${viewport}-kenya-${ad}.png`) }).catch(() => null);
    }
    for (const p of problems) failures.push(`${where(ad)}: ${p}`);
    return 1;
  };
  let pages = 0;
  try {
    // Patron paneli: tutarlar şilinle (en-KE), Türk lirası yok; menüde Masalar ve Bar yok
    pages += await adim('patron', async () => {
      await ac('/patron');
      const secili = await page.getByRole('group', { name: SUBE_GRUBU }).getByRole('button', { pressed: true }).allTextContents();
      if (secili.length !== 1 || !secili[0].includes('Nairobi Westlands')) problems.push(`şeritte seçili ${JSON.stringify(secili)}, beklenen Nairobi Westlands`);
      await page.locator('a[href="/uzaktan-yonetim"]', { hasText: 'Manage the till remotely' }).waitFor({ timeout: 15_000 });
      const metin = await ana();
      if (!/KES \d/.test(metin)) problems.push(`patron paneli şilinle yazmıyor: ${metin.slice(0, 160)}`);
      if (metin.includes('₺')) problems.push('patron panelinde Türk lirası simgesi var');
      if ((await page.locator('a[href="/masalar"]').count()) > 0) problems.push('mağaza seçiliyken menüde Masalar var');
      if ((await page.locator('a[href="/mutfak"]').count()) > 0) problems.push('mağaza seçiliyken menüde Bar var');
      // Ödeme dağılımı: mağazada yemek kartı yok (kapı), satırı da yok (grup adı ekranın dilinde)
      if (/Yemek kartı|Meal card/.test(metin)) problems.push('mağazanın ödeme dağılımında yemek kartı satırı var');
    });
    // Önceki gün iadeleri (KS24, KP-11/6): canlı özette ve gün kapalıyken son gün sonu kartında ayrı satır, belge sayısı ve
    // toplam şilinle (kasanın özeti `iadeler` taşır; iadesiz gün ve kafe göndermez). Gün kapalı özet: iki satır birlikte
    const iadeliPatron = async (r) => {
      if (r.request().headers()['x-laf-dukkan'] !== SUBE_KES) return r.fallback();
      const headers = { ...r.request().headers() };
      delete headers['if-none-match'];
      const res = await r.fetch({ headers });
      const d = await res.json();
      const lastClose = { date: d.date, zNo: 7, closedAt: d.now - 3_600_000, netSales: 52_600_000, receipts: 112, payments: [{ name: 'Cash', amount: 52_600_000, count: 112 }], iadeler: { count: 3, total: 1_890_000 }, cash: null };
      await r.fulfill({ response: res, json: { ...d, dayOpen: false, iadeler: { count: 2, total: 1_250_000 }, lastClose } });
    };
    await context.route('**/api/reports/patron', iadeliPatron);
    pages += await adim('iade', async () => {
      await ac('/patron');
      await page.getByText('End of day · Z 7').first().waitFor({ timeout: 15_000 });
      if ((await page.getByText('Gün sonu · Z 7').count()) > 0) problems.push('İngilizce mağazada gün sonu kartı Türkçe');
      const metin = await ana();
      const satirlar = metin.split('\n');
      const iki = satirlar.filter((s) => /Önceki gün iadeleri|Returns from earlier days/.test(s)).length;
      if (iki !== 2) problems.push(`önceki gün iadeleri ${iki} satır, beklenen 2 (canlı ve gün sonu kartı)`);
      for (const [belge, tutar] of [[/2 (iade belgesi|return documents)/, 'KES 12,500'], [/3 (iade belgesi|return documents)/, 'KES 18,900']]) {
        if (!belge.test(metin)) problems.push(`iade belge sayısı yok: ${belge}`);
        if (!metin.includes(tutar)) problems.push(`iade tutarı şilinle yok: ${tutar}`);
      }
      if (metin.includes('₺')) problems.push('iadeli patron panelinde Türk lirası simgesi var');
    });
    await context.unroute('**/api/reports/patron', iadeliPatron);
    // Masalar adresi de açılmaz: patron paneline döner
    pages += await adim('masalar', async () => {
      await ac('/masalar');
      if (new URL(page.url()).pathname !== '/patron') problems.push(`masalar adresi açıldı: ${new URL(page.url()).pathname}`);
    });
    // Raporlar: hazırlama süresi, paket platformları ve happy hour sekmesi yok; tutarlar şilinle
    pages += await adim('raporlar', async () => {
      await ac('/raporlar');
      // Raporlar kasada çevrilmiş ekran (KS36): Kenya mağazasında İngilizce
      await page.getByRole('tablist', { name: 'Report' }).waitFor({ timeout: 15_000 });
      for (const ad of ['Preparation time', 'Delivery platforms', 'Happy hour', 'Hazırlama süresi', 'Paket platformları']) if ((await page.getByRole('tab', { name: ad }).count()) > 0) problems.push(`mağazada "${ad}" sekmesi var`);
      if ((await page.getByRole('tab', { name: 'Sales', exact: true }).count()) !== 1) problems.push('Sales (Ciro) sekmesi yok');
      if ((await page.getByRole('tab', { name: 'Ciro', exact: true }).count()) > 0) problems.push('İngilizce mağazada Ciro sekmesi Türkçe');
      await settle(page);
      if ((await ana()).includes('₺')) problems.push('raporlarda Türk lirası simgesi var');
    });
    // Yerel ürünün fiyat penceresi: etiket ve özet şilinle; "5,000" beş bin şilin olarak kasaya gider
    // Kenya kasasının özeti vergi görüntüsünü taşır (KS23: profilinde vergi bölümü olan kasa yazar)
    const kenyaPanel = async (r) => {
      const res = await r.fetch();
      const panel = await res.json();
      veri.add(JSON.stringify(panel));
      await r.fulfill({ response: res, json: { ...panel, demo: false, durum: panel.durum ? { ...panel.durum, vergi: KE_MAGAZA.vergi } : panel.durum } });
    };
    await context.route('**/api/kontrol/durum', kenyaPanel);
    veri.add('Asil yönetim paneline ulaşılamadı; biraz sonra yeniden deneyin');
    const kapaliPanel = (r) => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ ok: false, neden: 'Asil yönetim paneline ulaşılamadı; biraz sonra yeniden deneyin', kod: 'panel_ulasilamadi' }) });
    await context.route('**/api/kontrol/menu**', kapaliPanel);
    const giden = [];
    const komut = (r) => {
      if (r.request().method() !== 'POST') return r.fallback();
      const istek = JSON.parse(r.request().postData() ?? '{}');
      giden.push(istek);
      return r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ ok: true, komut: { id: 'e2e-kenya-1', tur: istek.tur, ozet: `${istek.ad ?? ''}: fiyat`, kim: 'Örnek', at: Date.now(), durum: 'bekliyor', mesaj: null, bitti: null } }) });
    };
    await context.route('**/api/kontrol/komut', komut);
    pages += await adim('yerel-fiyat', async () => {
      await ac('/uzaktan-yonetim?sekme=menu');
      const fiyatDugmesi = page.getByRole('button', { name: /^Change price: / }).first();
      await fiyatDugmesi.waitFor({ timeout: 15_000 });
      await page.getByRole('heading', { name: 'On sale and sold out' }).waitFor({ timeout: 5000 });
      await kalintiDenetle('Menü sekmesi');
      await fiyatDugmesi.click();
      const pencere = page.getByRole('dialog', { name: 'Change price' });
      await pencere.waitFor({ timeout: 5000 });
      const kutu = pencere.getByRole('textbox', { name: /^(M )?[Pp]rice \(KES\)/ });
      if ((await kutu.count()) !== 1) problems.push('fiyat kutusunun etiketi şilinle değil');
      if ((await pencere.getByText(/\(₺\)/).count()) > 0) problems.push('pencerede Türk lirası etiketi var');
      await kutu.first().fill('5,000');
      await pencere.getByText(/→ KES\s5,000 \(.+\) · Now$/).waitFor({ timeout: 5000 });
      await kalintiDenetle('fiyat penceresi', '[role="dialog"]');
      await check(page, viewport, problems);
      await pencere.getByRole('button', { name: 'Send to the till' }).click();
      const onay = page.getByRole('dialog', { name: 'The price changes a lot' });
      if (await onay.waitFor({ timeout: 3000 }).then(() => true, () => false)) {
        await kalintiDenetle('büyük değişim onayı', '[role="dialog"]');
        await onay.getByRole('button', { name: 'Send anyway' }).click();
      }
      await pencere.waitFor({ state: 'detached', timeout: 10_000 });
      const veri = giden[0]?.veri;
      if (giden.length !== 1 || giden[0].tur !== 'urun.duzenle' || veri?.fiyat !== 500_000) problems.push(`kasaya giden fiyat beş bin şilin değil: ${JSON.stringify(giden)}`);
    });
    // Kasa sekmesi: mağazada servis modu (self servis) ve paket servis anahtarları kartı yok; gün sonu ve açılış nakdi var
    pages += await adim('kasa-sekmesi', async () => {
      await ac('/uzaktan-yonetim?sekme=kasa');
      await page.getByRole('heading', { name: 'End of day and update' }).waitFor({ timeout: 15_000 });
      await settle(page);
      await kalintiDenetle('Kasa sekmesi');
      for (const ad of ['Servis modu', 'Paket servis anahtarları', 'Service mode', 'Delivery switches']) if ((await page.getByRole('heading', { name: ad, exact: true }).count()) > 0) problems.push(`mağazada "${ad}" kartı var`);
      if ((await ana()).includes('₺')) problems.push('Kasa sekmesinde Türk lirası simgesi var');
    });
    // Denemesi süren mağaza: "End trial" kartı İngilizce; yazılan ad ve görülen listeyle komut gider
    pages += await adim('deneme-bitir', async () => {
      const kuyruk = { bekleyen: [], bitti: null };
      const deneme = denemePaneli({ vergi: KE_MAGAZA.vergi }, kuyruk);
      const denemeGiden = [];
      const bitirme = denemeKomutu(denemeGiden, kuyruk);
      await context.route('**/api/kontrol/durum', deneme);
      await context.route('**/api/kontrol/komut', bitirme);
      giden.length = 0;
      for (const v of [DENEME_SUBESI, 'Uzun adlı örnek ürün, karar verilemeyen satır, büyük boy', 'Örnek ürün', 'Örnek Kasiyer', 'Örnek Müdür', 'Arka depo']) veri.add(v);
      // Deneme şeridindeki düğme başka ekrandan kartın başına getirir
      seritli = true;
      await ac('/patron');
      await page.getByRole('note').getByRole('button', { name: 'End trial', exact: true }).click({ timeout: 15_000 });
      await page.waitForURL((u) => u.pathname === '/uzaktan-yonetim' && u.searchParams.get('sekme') === 'kasa' && u.hash === '#deneme', { timeout: 5000 });
      const baslik = page.getByRole('heading', { name: 'End trial', exact: true });
      await baslik.waitFor({ timeout: 15_000 });
      await settle(page);
      const yer = await baslik.boundingBox();
      if (!yer || yer.y < 0 || yer.y > page.viewportSize().height - 100) problems.push(`şeritteki düğme kartı göstermedi: ${JSON.stringify(yer)}`);
      await kalintiDenetle('deneme kartı');
      await check(page, viewport, problems);
      await denemeKarti(page, denemeGiden, kuyruk, { bitir: 'End trial', gordum: 'I have seen the list', onay: /^To confirm, type the branch name/, kalir: /STAY$/, silinir: /DELETED$/, onceListe: /^First check the list/, onceAd: 'Type the branch name to end the trial', tutmuyor: 'isn’t the branch name', bekliyor: /^The request to end the trial was sent.*30 minutes/, geriAl: 'Undo', bitti: /^The trial has ended/, beklerken: () => kalintiDenetle('bekleyen bitirme isteği') });
      await page.locator('#deneme').getByText(/deleted sales 14, deleted days 3/).waitFor({ timeout: 5000 });
      await kalintiDenetle('deneme bitti');
      seritli = false;
      await context.unroute('**/api/kontrol/komut', bitirme);
      await context.unroute('**/api/kontrol/durum', deneme);
    });
    // Ürün formu: etiket ve ilk değer şilinle; büyük boy eklenince satış adı ülkenin büyük harfiyle ("PILLOW", "PİLLOW" değil)
    pillow = true;
    pages += await adim('boy-uyarisi', async () => {
      await ac('/uzaktan-yonetim?sekme=menu');
      await page.getByRole('button', { name: 'Edit: Pillow' }).click({ timeout: 15_000 });
      const pencere = page.getByRole('dialog', { name: 'Edit product' });
      await pencere.waitFor({ timeout: 5000 });
      await kalintiDenetle('ürün formu', '[role="dialog"]');
      const fiyat = pencere.getByRole('textbox', { name: /^Price \(KES\)/ });
      if ((await fiyat.count()) !== 1) problems.push('ürün formunun fiyat etiketi şilinle değil');
      else if ((await fiyat.inputValue()) !== '1500') problems.push(`fiyat kutusunun ilk değeri ${JSON.stringify(await fiyat.inputValue())}, beklenen "1500"`);
      if ((await pencere.getByText(/\(₺\)/).count()) > 0) problems.push('ürün formunda Türk lirası etiketi var');
      await pencere.getByRole('textbox', { name: /^L price \(KES\)/ }).fill('2,000');
      await pencere.getByRole('button', { name: 'Send to the till' }).click();
      const onay = page.getByRole('dialog', { name: 'The sales name in the panel will change' });
      await onay.waitFor({ timeout: 5000 });
      await kalintiDenetle('boy uyarısı', '[role="dialog"]');
      const metin = duz(await onay.textContent());
      if (!metin.includes('“PILLOW MEDIUM” / “PILLOW LARGE”') || metin.includes('PİLLOW')) problems.push(`boy uyarısı ülkenin büyük harfiyle değil: ${metin.slice(0, 200)}`);
      await check(page, viewport, problems);
      // Onay penceresi ve ürün formu mağazanın dilinde (KS07; S-08 2. dilim)
      await onay.getByRole('button', { name: 'Cancel', exact: true }).click();
      await pencere.getByRole('button', { name: 'Cancel', exact: true }).click();
      await pencere.waitFor({ state: 'detached', timeout: 5000 });
      if (giden.some((g) => g.veri?.fiyatL != null)) problems.push(`vazgeçilen büyük boy kasaya gitti: ${JSON.stringify(giden)}`);
    });
    pillow = false;
    // Uzaktan'dan %16'lı ve muaf ürün (KS23, KP-11/5): seçenekler kasanın kodları (Türkiye'nin oranları yok); giden
    // komut oranı ve kodu taşır
    pages += await adim('vergi-kodu', async () => {
      await ac('/uzaktan-yonetim?sekme=menu');
      for (const [ad, etiket, kdv, kod] of [
        ['Kikoy Throw', '16% · B', 16, 'B'],
        ['Maize Seed', 'Exempt · A', 0, 'A'],
      ]) {
        giden.length = 0;
        await page.getByRole('button', { name: 'Add product', exact: true }).click({ timeout: 15_000 });
        const pencere = page.getByRole('dialog', { name: 'Add product' });
        await pencere.waitFor({ timeout: 5000 });
        const vergi = pencere.getByRole('combobox', { name: 'VAT (tax code)' });
        const secenekler = (await vergi.locator('option').allTextContents()).map(duz);
        if (JSON.stringify(secenekler) !== JSON.stringify(['16% · B', '0% · C', 'Exempt · A'])) problems.push(`vergi kodu seçenekleri ${JSON.stringify(secenekler)}`);
        if (duz(await vergi.locator('option:checked').textContent()) !== '16% · B') problems.push('ilk seçim kasanın varsayılan kodu (B) değil');
        await pencere.getByRole('textbox', { name: 'Product name' }).fill(ad);
        const kategori = pencere.getByRole('combobox', { name: 'Category' });
        await kategori.selectOption({ index: 1 });
        await pencere.getByRole('textbox', { name: /^Price \(KES\)/ }).fill('5,260');
        await vergi.selectOption({ label: etiket });
        await kalintiDenetle('ürün ekleme', '[role="dialog"]');
        await check(page, viewport, problems);
        await pencere.getByRole('button', { name: 'Add to till' }).click();
        await pencere.waitFor({ state: 'detached', timeout: 10_000 });
        const veri = giden[0]?.veri;
        if (giden.length !== 1 || giden[0].tur !== 'urun.ekle' || veri?.ad !== ad || veri?.kdv !== kdv || veri?.kod !== kod || veri?.fiyat !== 526_000) problems.push(`kasaya giden ürün ${etiket} değil: ${JSON.stringify(giden)}`);
      }
    });
    await context.unroute('**/api/kontrol/komut', komut);
    await context.unroute('**/api/kontrol/menu**', kapaliPanel);
    await context.unroute('**/api/kontrol/durum', kenyaPanel);
    // "Tümü": profil kurulmaz, toplam iki kafenin ve Türk lirasıyla (KP-11/1), mağaza kendi satırında şilinle
    pages += await adim('tumu', async () => {
      await ac('/patron');
      await page.getByRole('group', { name: SUBE_GRUBU }).getByRole('button', { name: /^Tümü/ }).click();
      await page.waitForURL((u) => u.searchParams.get('sube') === 'tumu', { timeout: 10_000 });
      const toplam = duz(await page.getByRole('region', { name: 'Türk lirasıyla çalışan şubelerin bugünkü cirosu' }).textContent({ timeout: 15_000 }));
      if (!toplam.includes('18.895,50') || toplam.includes('KES')) problems.push(`Tümü'nün toplamı değişti: ${toplam.slice(0, 160)}`);
      const satir = duz(await page.getByRole('button', { name: 'Nairobi Westlands şubesinin panelini aç' }).textContent({ timeout: 5000 }));
      if (!satir.includes('KES 526,000')) problems.push(`mağazanın satırı şilinle değil: ${satir}`);
    }, 'tr');
    // Tuzla: Türk lirası döner, şilin sızmaz; masalar menüde (profilsiz kafe, bugünkü gibi)
    pages += await adim('tuzla', async () => {
      await page.getByRole('group', { name: SUBE_GRUBU }).getByRole('button', { name: /^Tuzla Köşk/ }).click();
      await page.waitForURL((u) => u.searchParams.get('sube') === SUBE_A, { timeout: 10_000 });
      await page.locator('a[href="/uzaktan-yonetim"]', { hasText: 'Kasayı uzaktan yönet' }).waitFor({ timeout: 15_000 });
      await settle(page);
      const metin = await ana();
      if (!metin.includes('₺')) problems.push(`Tuzla Türk lirasıyla yazmıyor: ${metin.slice(0, 160)}`);
      if (metin.includes('KES')) problems.push('Tuzla’da şilin kaldı');
      if (viewport === 'bilgisayar' && (await page.locator('a[href="/masalar"]').count()) === 0) problems.push('Tuzla’da menüde Masalar yok');
    }, 'tr');
    // Tuzla'nın Uzaktan yönetimi yine Türkçe (S-08 2. dilim: Türkçe ekran bugünkü metin)
    pages += await adim('tuzla-yonetim', async () => {
      for (const [sekme, baslik, ingilizce] of [['menu', 'Satışta ve tükendi', 'On sale and sold out'], ['kasa', 'Gün sonu ve güncelleme', 'End of day and update']]) {
        await page.goto(`${base}/uzaktan-yonetim?sekme=${sekme}&sube=${SUBE_A}&uzaktan=1`, { waitUntil: 'domcontentloaded' });
        await page.getByRole('heading', { name: baslik }).waitFor({ timeout: 15_000 }).catch(() => problems.push(`Tuzla’da Uzaktan yönetimin "${baslik}" kartı yok`));
        await settle(page);
        if ((await page.getByText(ingilizce).count()) > 0) problems.push(`Tuzla’da İngilizce kaldı: ${ingilizce}`);
      }
    }, 'tr');
  } finally {
    await context.unroute('**/api/bootstrap', kenyaBoot);
  }
  return pages;
}

/** İki şubenin taraması (her görünüm boyunda), ardından üç şubeli "Tümü"; sayfa sayısını döner */
async function shopFlow(browser, base, viewport, failures) {
  const where = (r) => `uzaktan · ${viewport} · şube › ${r}`;
  const { context, page, problems } = await open(browser, viewport);
  let mock = shopMocks(Date.now());
  await context.route('**/api/uzaktan/dukkanlar', (r) => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(mock.shops) }));
  await context.route('**/api/uzaktan/tumu', (r) => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(mock.tumu) }));
  let pages = 0;
  try {
    await signIn(page, base);
    for (const route of REMOTE_SHOP_ROUTES) {
      problems.length = 0;
      const [path, query] = route.split('?');
      const sube = new URLSearchParams(query).get('sube');
      await page.goto(`${base}${route}&uzaktan=1`, { waitUntil: 'domcontentloaded' });
      await page.getByRole('group', { name: 'Şube' }).waitFor({ timeout: 15_000 }).catch(() => problems.push('şube şeridi yok'));
      await settle(page);
      const strip = page.getByRole('group', { name: 'Şube' });
      const pressed = await strip.getByRole('button', { pressed: true }).allTextContents();
      const want = sube === 'tumu' ? 'Tümü' : 'Tuzla Köşk';
      if (pressed.length !== 1 || !pressed[0].includes(want)) problems.push(`şeritte seçili ${JSON.stringify(pressed)}, beklenen ${want}`);
      if ((await strip.getByRole('button').count()) !== 3) problems.push('şeritte Tümü ve iki şube yok');
      if (new URLSearchParams(new URL(page.url()).search).get('sube') !== sube) problems.push(`adreste şube yok: ${page.url()}`);
      const title = await page.title();
      if (!title.startsWith(`${want} · `)) problems.push(`sayfa başlığında şube yok: ${title}`);
      if (route === '/patron?sube=tumu') {
        if ((await page.getByText(/^Toplamda: Tuzla Köşk, Tuzla Marina/).count()) !== 1) problems.push('Tümü toplamın içerdiği şubeleri söylemiyor');
        if ((await page.getByText('Çevrimdışı', { exact: true }).count()) < 1) problems.push('çevrimdışı şube işaretlenmedi');
        if ((await page.getByText('Bazı şubelerden güncel veri gelmiyor').count()) !== 1) problems.push('eski veri uyarısı yok');
      }
      if (route === '/uzaktan-yonetim?sube=tumu' && (await page.getByText('Yönetmek için şube seçin').count()) !== 1) problems.push('Tümü’de uzaktan yönetim şube istemiyor');
      if (route === '/masalar?sube=tumu' && (await page.getByText('Masalar tek şubeyi gösterir').count()) !== 1) problems.push('Tümü’de masalar şube istemiyor');
      if (route === `/uzaktan-yonetim?sube=${SUBE_A}` && (await page.getByText(/İşlemler yalnız Tuzla Köşk kasasına gider/).count()) !== 1) problems.push('uzaktan yönetim hedef kasayı söylemiyor');
      if (new URL(page.url()).pathname !== path) problems.push(`yönlendirildi: ${new URL(page.url()).pathname}`);
      await check(page, viewport, problems);
      await page.screenshot({ path: join(ROOT, 'e2e/out', `uzaktan-${viewport}-sube-${route.slice(1).replace(/[^a-z0-9-]+/gi, '-').slice(0, 40)}.png`) });
      pages++;
      for (const p of problems) failures.push(`${where(route)}: ${p}`);
    }
    // Tümü'den şubeye: satıra dokununca o şubenin paneli, adres ve şerit değişir
    problems.length = 0;
    await page.goto(`${base}/patron?sube=tumu&uzaktan=1`, { waitUntil: 'domcontentloaded' });
    await page.getByRole('button', { name: 'Tuzla Marina şubesinin panelini aç' }).click({ timeout: 15_000 });
    await page.waitForURL((u) => u.searchParams.get('sube') === SUBE_B, { timeout: 10_000 }).catch(() => problems.push('satıra dokununca şube seçilmedi'));
    await page.locator('a[href="/uzaktan-yonetim"]', { hasText: 'Kasayı uzaktan yönet' }).waitFor({ timeout: 15_000 }).catch(() => problems.push('şubenin paneli açılmadı'));
    for (const p of problems) failures.push(`${where('Tümü › şube')}: ${p}`);
    // Başka para birimiyle çalışan şube (KP-11): toplam iki kafenin, mağaza kendi satırında "KES" ile ve "toplama girmez"
    problems.length = 0;
    mock = withKenya(mock, Date.now());
    await page.goto(`${base}/patron?sube=tumu&uzaktan=1`, { waitUntil: 'domcontentloaded' });
    const satir = page.getByRole('button', { name: 'Nairobi Westlands şubesinin panelini aç' });
    await satir.waitFor({ timeout: 15_000 }).catch(() => problems.push('üçüncü şubenin satırı yok'));
    await settle(page);
    const duz = (t) => (t ?? '').replace(/\u00a0/g, ' ');
    const satirMetni = duz(await satir.textContent().catch(() => ''));
    if (!satirMetni.includes('KES 526,000')) problems.push(`mağazanın cirosu kendi para biriminde değil: ${satirMetni}`);
    if (!satirMetni.includes('toplama girmez')) problems.push('mağazanın toplama girmediği satırında yazmıyor');
    if (satirMetni.includes('₺')) problems.push(`mağazanın satırında Türk lirası simgesi var: ${satirMetni}`);
    if ((await page.getByText(/^Toplamda: Tuzla Köşk, Tuzla Marina\. Toplamda yok: Nairobi Westlands \(başka para biriminde\)$/).count()) !== 1) problems.push('Tümü mağazanın neden toplamda olmadığını söylemiyor');
    const toplam = duz(await page.getByRole('region', { name: 'Türk lirasıyla çalışan şubelerin bugünkü cirosu' }).textContent({ timeout: 5000 }).catch(() => ''));
    if (!toplam.includes('18.895,50')) problems.push(`toplam yalnız iki kafenin değil: ${toplam.slice(0, 160)}`);
    await check(page, viewport, problems);
    await satir.scrollIntoViewIfNeeded().catch(() => null);
    await page.screenshot({ path: join(ROOT, 'e2e/out', `uzaktan-${viewport}-sube-tumu-baska-para.png`) });
    pages++;
    for (const p of problems) failures.push(`${where('Tümü › başka para birimi')}: ${p}`);
    pages += await kenyaFlow(context, page, problems, base, viewport, failures);
  } catch (e) {
    failures.push(`${where('akış')}: ${String(e?.message ?? e).split('\n')[0]}`);
    await page.screenshot({ path: join(ROOT, 'e2e/out', `hata-uzaktan-sube-${viewport}.png`) }).catch(() => null);
  } finally {
    await context.close();
  }
  return pages;
}

/**
 * Uzaktan'ın kimliği (30 Kasım 2026; vite.config.ts uzaktanKimligi, tests/uzaktan-kimlik.test.ts). Kasa ile Uzaktan aynı
 * index.html'den ve aynı public/ klasöründen derlenir; Uzaktan derlemesi açılış ekranının karosunu AsilPOS işaretine
 * çevirir, simgeleri ve manifest'i public-uzaktan/'tan aynı adreslere yazar. Kaynaklar: kasanın public/ ve Uzaktan'ın
 * public-uzaktan/ klasörü, işaretin noktaları ve renkleri src/lib/imza.ts
 */
const KIMLIK = join(ROOT, 'public-uzaktan');
const KASA_KIMLIK = join(ROOT, 'public');
const KASA_CIKTISI = join(ROOT, 'dist/web');
/** İşaretin noktaları ve karonun renkleri (`ASILPOS_ISARET`, `ASILPOS_KARO`) */
export const loadMark = () => tsImport(join(ROOT, 'src/lib/imza.ts'), import.meta.url);
const filesOf = (dir, base = dir) =>
  readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.name.startsWith('.') ? [] : e.isDirectory() ? filesOf(join(dir, e.name), base) : [relative(base, join(dir, e.name)).split(sep).join('/')]));
const sameFile = (a, b) => existsSync(a) && existsSync(b) && readFileSync(a).equals(readFileSync(b));
/** Açılış ekranının karosu (index.html'de yazıldığı gibi) ve içindeki çizim yolları */
const markOf = (html) => {
  const i = html.indexOf('<div class="acilis-marka"');
  return i < 0 ? '' : html.slice(i, html.indexOf('</div>', i));
};
const pathsOf = (mark) => [...mark.matchAll(/ d="([^"]+)"/g)].map((m) => m[1]);

/**
 * Derleme çıktılarının karşılaştırması. Uzaktan çıktısında (OUT) kimlik dosyaları public-uzaktan/ ile bayt bayt aynı,
 * karoda L'Af yolu yok ve noktalar işaretin noktaları kadar. Kasa çıktısında (dist/web; e2e'den önce `npm run build`) ve
 * varsa tarayıcı demosunun çıktısında (dist/web/demo) aynı dosyalar public/ ile bayt bayt aynı, karo kaynaktaki L'Af.
 * Bildirim betiği (sw.js) hepsinde kasanınki: bildirim simgesi Uzaktan'da adresinden AsilPOS olur
 */
export function identityOutputs({ ASILPOS_ISARET }, out = OUT) {
  const problems = [];
  const files = filesOf(KIMLIK);
  const source = markOf(readFileSync(join(ROOT, 'index.html'), 'utf8'));
  const laf = pathsOf(source);
  if (laf.length !== 2) problems.push(`index.html'in karosunda iki L'Af yolu bekleniyordu, ${laf.length} bulundu`);
  if (files.length < 8) problems.push(`public-uzaktan/ eksik: ${files.join(', ')}`);

  for (const f of files) if (!sameFile(join(out, f), join(KIMLIK, f))) problems.push(`Uzaktan çıktısında ${f} public-uzaktan/ ile aynı değil`);
  if (!sameFile(join(out, 'sw.js'), join(KASA_KIMLIK, 'sw.js'))) problems.push('Uzaktan çıktısında sw.js kasanınkiyle aynı değil');
  const remote = readFileSync(join(out, 'index.html'), 'utf8');
  const remoteMark = markOf(remote);
  if (laf.some((d) => remote.includes(d)) || /<path/.test(remoteMark)) problems.push("Uzaktan çıktısının açılış ekranında L'Af yolu var");
  const dots = remoteMark.match(/<circle /g)?.length ?? 0;
  if (dots !== ASILPOS_ISARET.length) problems.push(`Uzaktan çıktısının karosunda ${dots} nokta var, işaret ${ASILPOS_ISARET.length} nokta`);

  const kasa = [['kasa çıktısı (dist/web)', KASA_CIKTISI]];
  // Demo her tam denetimde yeniden derlenir (e2e/demo.mjs); yalnız bu modül koşarken eski ya da hiç olmayabilir
  if (existsSync(join(KASA_CIKTISI, 'demo/index.html'))) kasa.push(['tarayıcı demosu (dist/web/demo)', join(KASA_CIKTISI, 'demo')]);
  for (const [name, dir] of kasa) {
    for (const f of [...files, 'sw.js']) if (!sameFile(join(dir, f), join(KASA_KIMLIK, f))) problems.push(`${name}: ${f} public/ ile aynı değil`);
    const html = readFileSync(join(dir, 'index.html'), 'utf8');
    if (markOf(html) !== source) problems.push(`${name}: açılış ekranının karosu kaynaktaki L'Af değil`);
    if (/<circle /.test(markOf(html))) problems.push(`${name}: açılış ekranında AsilPOS işareti var`);
  }
  return problems;
}

/** Açılış ekranı tam görününce: içerik 140 ms sonra belirir (giriş hareketi bitmeden yazı saydam sayılır) */
const splashShown = (page, sel) =>
  page.waitForFunction((s) => {
    const el = document.querySelector(s);
    return !!el && [el, ...el.querySelectorAll('.acilis-marka, .acilis-ad, .acilis-alt')].every((e) => getComputedStyle(e).opacity === '1');
  }, sel, { timeout: 5000 });

const rgbOf = (hex) => `rgb(${[1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)).join(', ')})`;

/**
 * Sayfadaki açılış ekranının karosu AsilPOS mu (index.html'in ekranı `#acilis`, React'teki eşi `.acilis--sayfa`): gövde
 * noktaları ve ayrı katmanda üç turuncu nokta, L'Af yolu yok, işaret kare ve karonun %62'si, karo gece zemini
 */
export async function markProblems(page, sel, { ASILPOS_ISARET, ASILPOS_KARO }) {
  const m = await page.evaluate((s) => {
    const karo = document.querySelector(`${s} .acilis-marka`);
    if (!karo) return null;
    const box = (el) => {
      const r = el.getBoundingClientRect();
      return [r.width, r.height];
    };
    const layer = (cls) => {
      const el = karo.querySelector(`svg.${cls}`);
      return el ? { box: box(el), fills: [...el.querySelectorAll('circle')].map((c) => getComputedStyle(c).fill) } : { box: [0, 0], fills: [] };
    };
    const st = getComputedStyle(karo);
    return { box: box(karo), ground: st.backgroundColor, image: st.backgroundImage, paths: karo.querySelectorAll('path').length, body: layer('acilis-harf'), bar: layer('acilis-cekirdek') };
  }, sel);
  if (!m) return [`${sel}: karo yok`];
  const problems = [];
  const body = ASILPOS_ISARET.filter((n) => !n[2]).length;
  const bar = ASILPOS_ISARET.length - body;
  if (m.paths) problems.push("karoda L'Af yolu var");
  if (m.body.fills.length !== body || m.body.fills.some((f) => f !== rgbOf(ASILPOS_KARO.nokta))) problems.push(`gövde katmanında ${body} açık nokta bekleniyordu: ${m.body.fills.length} nokta, renkler ${[...new Set(m.body.fills)].join(' ')}`);
  if (m.bar.fills.length !== bar || m.bar.fills.some((f) => f !== rgbOf(ASILPOS_KARO.cizgi))) problems.push(`çizgi katmanında ${bar} turuncu nokta bekleniyordu: ${m.bar.fills.length} nokta, renkler ${[...new Set(m.bar.fills)].join(' ')}`);
  for (const [name, l] of [['gövde', m.body], ['çizgi', m.bar]]) {
    if (Math.abs(l.box[0] - l.box[1]) > 0.5 || Math.abs(l.box[0] - m.box[0] * 0.62) > 1) problems.push(`${name} katmanı kare ve karonun %62'si değil: ${l.box.map((n) => Math.round(n * 10) / 10).join('×')} (karo ${Math.round(m.box[0])})`);
  }
  if (m.ground !== rgbOf(ASILPOS_KARO.zemin) || m.image !== 'none') problems.push(`karo gece zemini değil: ${m.ground} ${m.image.slice(0, 40)}`);
  return problems;
}

/**
 * Kurulum sorusu askıdayken açılış ekranının iki hâli (src/lib/acilis.ts, src/components/Acilis.tsx): index.html'in
 * `#acilis` ekranı (uygulama onu `data-asama` ile tutar) ya da, ekran o arada kalkmışsa, React'in aynı yapıdaki eşi
 * `.acilis--sayfa`. İkisi de AsilPOS karosunu çizer ve aynı kurallarla denetlenir
 */
export const SPLASH_INDEX = '#acilis[data-asama="kurulum"]';
export const SPLASH_PAGE = '.acilis--sayfa[data-asama="kurulum"]';

/** Sayfanın açılış ekranı ve girişin durumu, bir satırda (zaman aşımı iletisinde neyin beklendiği anlaşılsın diye) */
export const splashState = (page) =>
  page
    .evaluate(() => {
      const a = document.getElementById('acilis');
      const p = document.querySelector('.acilis--sayfa');
      const at = (e) => (e ? `durum=${e.dataset.durum ?? '-'} asama=${e.dataset.asama ?? '-'}` : 'yok');
      return `adres ${location.pathname}${location.search}, #acilis ${at(a)}, .acilis--sayfa ${at(p)}, başlık "${document.querySelector('h1')?.textContent ?? ''}", uyarı "${(a?.querySelector('.acilis-uyari')?.textContent ?? '').slice(0, 80)}"`;
    })
    .catch((e) => `okunamadı: ${String(e?.message ?? e).split('\n')[0]}`);

/**
 * Kurulum beklemesinin başladığı ana dek bekler ve hangi ekranın tuttuğunu söyler. Bekleme süreye değil olaya bağlı:
 * RemoteLoginPage açılıp kurulum sorusunu (askıdaki istek) sorduğunda `kurulum` aşaması yazılmıştır; o isteğin sayfadan
 * çıkması beklenir, sonra iki ekrandan hangisinin durduğuna bakılır. Daha önce yalnız "#acilis[data-asama=kurulum]"
 * 15 sn beklenirdi (CI'da ara sıra "uzaktan · … · akış: locator.waitFor: Timeout 15000ms exceeded"): oturumdan girişe
 * yönlendirme (App.tsx Navigate) sürerken hiçbir bileşen ekranı tutmazdı; o boşlukta bir kare sonraki denetim (acilis.ts
 * kapatmayiPlanla) ekranı kaldırırsa aynı aşamayı React'in eşi yazar ve bekleyen seçici hiç eşleşmezdi. 2 Aralık 2026'dan
 * beri yönlendirme ekranı tutar (App.tsx `Yonlendir`); bekleme yine iki ekranı da kabul eder (docs/KALANLAR.md › Uzaktan
 * açılış ekranı devri)
 */
export async function kurulumEkrani(page, asked, viewport) {
  try {
    await asked;
  } catch {
    throw new Error(`kurulum sorusu sayfadan çıkmadı (${await splashState(page)})`);
  }
  const any = page.locator(`${SPLASH_INDEX}, ${SPLASH_PAGE}`).first();
  try {
    await any.waitFor({ timeout: 10_000 });
  } catch {
    throw new Error(`kurulum beklemesinde açılış ekranı görünmedi (${await splashState(page)})`);
  }
  if ((await page.locator(SPLASH_INDEX).count()) > 0) return '#acilis';
  console.log(`  not    uzaktan · ${viewport} · kimlik › açılış: index.html'in ekranı oturumdan girişe geçişte kalkmıştı, kurulum beklemesini React'in ekranı tutuyor (.acilis--sayfa denetlendi)`);
  return '.acilis--sayfa';
}

/**
 * Uzaktan açılırken kimlik: kurulum sorusu yanıtlanmaz, açılış ekranı "Kafeye bağlanılıyor"da kalır (index.html'in
 * ekranı, o kalkmışsa React'in eşi); karosu AsilPOS, sayfanın manifest'i "AsilPOS Uzaktan", manifest ve simge
 * bağlantılarının verdiği dosyalar public-uzaktan/ ile bayt bayt aynı. Bulunanlar `problems`'a eklenir; sayfa aynı
 * bağlamda sonraki adımda yeniden açılır
 */
async function identityCheck(context, page, base, viewport, problems, mark) {
  const hold = () => {};
  await context.route('**/api/uzaktan/kurulum', hold);
  try {
    // İstek dinleyicisi sayfa açılmadan kurulur: kurulum sorusu açılışın ilk saniyesinde gidebilir
    const asked = page.waitForRequest((r) => new URL(r.url()).pathname === '/api/uzaktan/kurulum', { timeout: 20_000 });
    asked.catch(() => null);
    await page.goto(`${base}/patron?uzaktan=1`, { waitUntil: 'domcontentloaded' });
    const sel = await kurulumEkrani(page, asked, viewport);
    await splashShown(page, sel);
    problems.push(...(await markProblems(page, sel, mark)));
    const manifest = await page.evaluate(async () => {
      const link = document.querySelector('link[rel="manifest"]');
      const res = await fetch(link.href);
      return { status: res.status, json: await res.json() };
    });
    if (manifest.status !== 200 || manifest.json.name !== 'AsilPOS Uzaktan' || manifest.json.short_name !== 'AsilPOS') problems.push(`manifest AsilPOS Uzaktan değil: ${manifest.status} ${manifest.json.name} / ${manifest.json.short_name}`);
    const links = await page.evaluate(() => [...document.querySelectorAll('link[rel="manifest"], link[rel~="icon"], link[rel="apple-touch-icon"]')].map((l) => new URL(l.href).pathname));
    const served = [...new Set([...links, ...manifest.json.icons.map((i) => i.src)])];
    if (served.length !== filesOf(KIMLIK).length) problems.push(`sayfa ve manifest ${served.length} kimlik dosyası gösteriyor, public-uzaktan/ ${filesOf(KIMLIK).length} dosya`);
    for (const path of served) {
      const res = await fetch(`${base}${path}`);
      const file = join(KIMLIK, path);
      if (!res.ok || !existsSync(file) || !Buffer.from(await res.arrayBuffer()).equals(readFileSync(file))) problems.push(`${path} AsilPOS dosyası değil (${res.status})`);
    }
    await check(page, viewport, problems);
    await page.screenshot({ path: join(ROOT, 'e2e/out', `uzaktan-${viewport}-acilis.png`) });
  } finally {
    await context.unroute('**/api/uzaktan/kurulum', hold);
  }
}

/** Üyelik akışının örnek üyesi (gerçek kimse değil) ve sahte Redis'in adresi */
const MEMBER = { email: 'uye@ornek.test', password: 'ornek-parola-2026', invite: 'ORNK-2026-DAVT' };
const REDIS_URL = 'https://redis.e2e';
const redisStore = new Map();

/** Upstash REST'in bellekteki karşılığı: işleyicinin kullandığı komutlar */
function fakeRedis() {
  const realFetch = globalThis.fetch;
  globalThis.fetch = async (input, init) => {
    if (String(input) !== REDIS_URL) return realFetch(input, init);
    const [cmd, key, ...rest] = JSON.parse(String(init.body));
    let result = null;
    if (cmd === 'GET') result = redisStore.get(key) ?? null;
    else if (cmd === 'MGET') result = [key, ...rest].map((k) => redisStore.get(k) ?? null);
    else if (cmd === 'SET') {
      if (rest.includes('NX') && redisStore.has(key)) result = null;
      else (redisStore.set(key, rest[0]), (result = 'OK'));
    } else if (cmd === 'INCR') (redisStore.set(key, String(Number(redisStore.get(key) ?? 0) + 1)), (result = Number(redisStore.get(key))));
    else if (cmd === 'DEL') (redisStore.delete(key), (result = 1));
    else if (cmd === 'EXPIRE') result = redisStore.has(key) ? 1 : 0;
    // Dükkânların özet sürümü (hash; kafe bağlı değilken boş)
    else if (cmd === 'HGETALL') result = Object.entries(JSON.parse(redisStore.get(key) ?? '{}')).flat();
    else if (cmd === 'HGET') result = JSON.parse(redisStore.get(key) ?? '{}')[rest[0]] ?? null;
    // Kullanılan TOTP adımı (api/_iki-adim.ts ADIM_BETIGI): yalnız büyükse yazılır
    else if (cmd === 'EVAL' && String(key).startsWith('-- asilpos:totp-adim')) {
      const [, adimKey, adim] = rest;
      const son = redisStore.get(adimKey);
      if (son != null && Number(son) >= Number(adim)) result = 0;
      else (redisStore.set(adimKey, String(adim)), (result = 1));
    } else if (cmd === 'EVAL' && String(key).startsWith('-- asilpos:kayit-degistir')) {
      // Üye kaydı okunduğu gibi duruyorsa değişir (api/_kontrol.ts KAYIT_BETIGI)
      const [, kayitKey, eski, yeni] = rest;
      if (redisStore.get(kayitKey) !== eski) result = 0;
      else (redisStore.set(kayitKey, yeni), (result = 1));
    } else if (cmd === 'EVAL') throw new Error(`sahte Redis bu betiği bilmiyor: ${String(key).split('\n')[0]}`);
    return new Response(JSON.stringify({ result }), { status: 200 });
  };
  return () => (globalThis.fetch = realFetch);
}

/** Üyeliği açar ya da kapatır: işleyici ortamı her istekte okur */
function memberMode(on) {
  const vars = { ASILPOS_UYE_EPOSTA: MEMBER.email, ASILPOS_UYE_DAVET: MEMBER.invite, ASILPOS_CLOUD_SECRET: 'e'.repeat(40), KV_REST_API_URL: REDIS_URL, KV_REST_API_TOKEN: 't' };
  for (const [k, v] of Object.entries(vars)) on ? (process.env[k] = v) : delete process.env[k];
}

/** Güncelleme kanalının örneği: İndir sayfası sürümü buradan yazar */
const MANIFEST = { v: 1, build: 1795100000, version: '0.2.0', date: '2026-11-20T10:00:00.000Z', app: { file: 'lafpos-app-1795100000.zip', sha256: 'a'.repeat(64), size: 1 } };

async function startRemote() {
  execFileSync(process.execPath, [join(ROOT, 'node_modules/vite/bin/vite.js'), 'build', '--outDir', OUT, '--emptyOutDir', '--logLevel', 'warn'], {
    cwd: ROOT,
    stdio: 'inherit',
    env: { ...process.env, VITE_ASILPOS_UZAKTAN: '1' },
  });
  // Kafe bağlı değil: Redis ve anahtar yok, işleyici örnek günü açar
  for (const k of ['KV_REST_API_URL', 'KV_REST_API_TOKEN', 'UPSTASH_REDIS_REST_URL', 'UPSTASH_REDIS_REST_TOKEN', 'ASILPOS_CLOUD_SECRET', 'ASILPOS_UZAKTAN_DEMO', 'ASILPOS_UYE_EPOSTA']) delete process.env[k];
  const restoreFetch = fakeRedis();
  const handler = await tsImport(join(ROOT, 'api/uzaktan.ts'), import.meta.url);
  const server = createServer(async (req, res) => {
    const url = new URL(req.url, 'http://x');
    try {
      if (url.pathname.startsWith('/api/')) {
        const chunks = [];
        for await (const c of req) chunks.push(c);
        const method = req.method ?? 'GET';
        // Vercel gibi: koşullu istek (If-None-Match) ve seçili dükkân da işleve gider
        const pass = Object.fromEntries(['if-none-match', 'x-laf-dukkan'].filter((h) => req.headers[h]).map((h) => [h, String(req.headers[h])]));
        const r = await handler[method](new Request(`https://lafpos.vercel.app${req.url}`, { method, headers: { authorization: req.headers.authorization ?? '', 'content-type': req.headers['content-type'] ?? 'application/json', ...pass }, body: ['GET', 'HEAD'].includes(method) ? undefined : Buffer.concat(chunks) }));
        res.writeHead(r.status, Object.fromEntries(r.headers));
        res.end(r.status === 304 ? undefined : Buffer.from(await r.arrayBuffer()));
        return;
      }
      if (url.pathname === '/guncelleme/surum.json') {
        res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify(MANIFEST));
        return;
      }
      const path = normalize(decodeURIComponent(url.pathname)).replace(/^(\.\.[/\\])+/, '');
      let file = join(OUT, path);
      if (!existsSync(file) || statSync(file).isDirectory()) {
        if (path.startsWith('/assets/') || path.startsWith('/guncelleme/')) {
          res.writeHead(404).end();
          return;
        }
        file = join(OUT, 'index.html');
      }
      res.writeHead(200, { 'content-type': TYPES[extname(file)] ?? 'application/octet-stream' });
      res.end(readFileSync(file));
    } catch (e) {
      res.writeHead(500).end(String(e));
    }
  });
  await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
  return {
    base: `http://127.0.0.1:${server.address().port}`,
    stop: () => {
      restoreFetch();
      memberMode(false);
      return new Promise((ok) => server.close(ok));
    },
  };
}

async function open(browser, viewport) {
  const context = sessizKapanan(await browser.newContext({ ...VIEWPORTS[viewport], locale: 'tr-TR', timezoneId: 'Europe/Istanbul', reducedMotion: 'reduce' }));
  await context.route(/^https:\/\/laffogato\.net\//, (r) => r.fulfill({ status: 404 }));
  const page = await context.newPage();
  const problems = [];
  // Yanıt kodları aşağıda ayrıca sayılır (beklenenler ayıklanarak); tarayıcının aynı yanıt için yazdığı satır sayılmaz
  page.on('console', (m) => m.type() === 'error' && !m.text().startsWith('Failed to load resource') && problems.push(`konsol: ${m.text().slice(0, 200)}`));
  page.on('pageerror', (e) => problems.push(`sayfa hatası: ${e.message.slice(0, 200)}`));
  page.on('response', (r) => {
    const u = new URL(r.url());
    // Fiyat yazımının 409'u (panelin `taban_etkiler`i, `stale`) ekranın akışıdır: pencere seçimi ya da güncel fiyatı gösterir
    const beklenen = (r.status() === 503 && u.pathname === '/api/bootstrap') || (r.status() === 409 && u.pathname === '/api/kontrol/menu' && r.request().method() === 'POST');
    if (r.status() >= 400 && u.host !== 'laffogato.net' && !beklenen) problems.push(`istek ${r.status()}: ${u.pathname}`);
  });
  return { context, page, problems };
}

async function check(page, viewport, problems) {
  const overflow = await overflowReport(page);
  if (overflow.page > 1) problems.push(`sayfa ${overflow.page} px yatay taşıyor`);
  for (const o of overflow.items) problems.push(`${o.kind ?? 'taşan öğe'}: ${o.text} (sol ${o.left}, sağ ${o.right})`);
  if (VIEWPORTS[viewport].hasTouch) {
    const small = await smallTargets(page);
    if (small.length) problems.push(`44 px altı ${small.length} hedef: ${small.slice(0, 6).join(', ')}`);
  }
  // Erişilebilirlik (E1; e2e/lib.mjs a11yIssues, focusIssues): klavye odağı yalnız bilgisayarda
  for (const s of await a11yIssues(page)) problems.push(`erişilebilirlik: ${s}`);
  if (viewport === 'bilgisayar') for (const s of await focusIssues(page)) problems.push(`klavye: ${s}`);
}

const installerLink = (page) => page.locator('a[href="/guncelleme/AsilPOS-Kur.cmd"]').waitFor({ timeout: 20_000 });

/**
 * Örnek günde parolasız giriş kendiliğinden olur; giriş ekranından çıkana dek bekler. ?uzaktan=1: kafe bağlı değilken
 * site demoya (/demo/) döner, bu işaret örnek özetle uzaktan görünümde tutar (src/main.tsx)
 */
async function signIn(page, base) {
  await page.goto(`${base}/giris?uzaktan=1`, { waitUntil: 'domcontentloaded' });
  await page.waitForURL((u) => u.pathname !== '/giris', { timeout: 15_000 });
  await settle(page);
}

/**
 * Üyelik: ilk girişte "Üyeliği oluştur" (davet kodu, parola iki kez); kafe bağlanmadığı için girişten sonra doğrudan
 * İndir ("Kafe henüz bağlanmadı"); ikinci girişte davet sorulmaz, yanlış parola girmez, doğrusu girer. Sayfa sayısını döner
 */
async function memberFlow(browser, base, viewport, failures) {
  const where = (r) => `uzaktan · ${viewport} · üyelik › ${r}`;
  const shot = (page, name) => page.screenshot({ path: join(ROOT, 'e2e/out', `uzaktan-${viewport}-uyelik-${name}.png`) });
  redisStore.clear();
  memberMode(true);
  let pages = 0;
  const first = await open(browser, viewport);
  try {
    const { page, problems } = first;
    await page.goto(`${base}/giris`, { waitUntil: 'domcontentloaded' });
    await page.getByRole('heading', { name: 'Üyeliği oluştur' }).waitFor({ timeout: 15_000 });
    // Kafe bağlı değilken de demoya dönülmez (üye programı buradan indirir); demo bağlantı olarak durur
    if ((await page.locator('a[href="/demo/"]').count()) !== 1) problems.push('giriş ekranında demo bağlantısı yok');
    await check(page, viewport, problems);
    await shot(page, 'olustur');
    pages++;
    // İki parola aynı değilse üyelik açılmaz
    await page.locator('#eposta').fill(MEMBER.email);
    await page.locator('#davet').fill(MEMBER.invite.toLowerCase());
    await page.locator('#parola').fill(MEMBER.password);
    await page.locator('#parola2').fill(`${MEMBER.password}x`);
    await page.getByRole('button', { name: 'Üyeliği oluştur' }).click();
    await page.getByText('İki parola aynı değil').waitFor({ timeout: 5_000 });
    if (redisStore.has(`lafpos:uye:${MEMBER.email}`)) problems.push('parolalar farklıyken üyelik açıldı');
    await page.locator('#parola2').fill(MEMBER.password);
    await page.getByRole('button', { name: 'Üyeliği oluştur' }).click();
    // Kafe bağlı değil: giriş çalışır, canlı görünüm yerine doğrudan İndir açılır
    await page.getByText('Kafe henüz bağlanmadı').waitFor({ timeout: 15_000 });
    if (/ornek-parola/.test(redisStore.get(`lafpos:uye:${MEMBER.email}`) ?? 'ornek-parola')) problems.push('parola Redis\'e açık yazıldı ya da üyelik kaydı yok');
    await installerLink(page).catch(() => problems.push('üye girişinden sonra İndir bağlantısı yok'));
    if ((await page.getByRole('button', { name: 'Çıkış' }).count()) !== 1) problems.push('üye oturumunda Çıkış yok');
    await settle(page);
    await check(page, viewport, problems);
    await shot(page, 'indir');
    pages++;
    for (const p of problems) failures.push(`${where('ilk giriş')}: ${p}`);
  } catch (e) {
    failures.push(`${where('ilk giriş')}: ${String(e?.message ?? e).split('\n')[0]}`);
    await shot(first.page, 'hata-ilk').catch(() => null);
  } finally {
    await first.context.close();
  }
  const second = await open(browser, viewport);
  try {
    const { page, problems } = second;
    // Yanlış parolanın 401'i beklenir
    const expected = (p) => p === 'istek 401: /api/uzaktan/giris';
    await page.goto(`${base}/patron`, { waitUntil: 'domcontentloaded' });
    await page.getByRole('heading', { name: 'Üye girişi' }).waitFor({ timeout: 15_000 });
    if ((await page.locator('#parola2, #davet').count()) > 0) problems.push('üyelik varken davet kodu ya da parola yeniden soruldu');
    await page.locator('#eposta').fill(MEMBER.email);
    await page.locator('#parola').fill('yanlis-parola-1');
    await page.getByRole('button', { name: 'Giriş' }).click();
    await page.getByText('E-posta ya da parola yanlış').waitFor({ timeout: 10_000 });
    await check(page, viewport, problems);
    await shot(page, 'giris');
    pages++;
    await page.locator('#parola').fill(MEMBER.password);
    await page.getByRole('button', { name: 'Giriş' }).click();
    await page.getByText('Kafe henüz bağlanmadı').waitFor({ timeout: 15_000 });
    for (const p of problems.filter((x) => !expected(x))) failures.push(`${where('giriş')}: ${p}`);
  } catch (e) {
    failures.push(`${where('giriş')}: ${String(e?.message ?? e).split('\n')[0]}`);
    await shot(second.page, 'hata-giris').catch(() => null);
  } finally {
    await second.context.close();
  }
  // İki adımlı giriş (api/_iki-adim.ts): üyenin kaydına şifreli sır yazılır; parola doğruysa kod sorulur, yanlış kod
  // girmez, doğrusu girer. Sırrı olmayan üyenin girişi yukarıda (kod sorulmadı)
  const third = await open(browser, viewport);
  try {
    const { page, problems } = third;
    // Kod istemi ve yanlış kod girişin 401'iyle döner
    const expected = (p) => p === 'istek 401: /api/uzaktan/giris';
    const iki = await tsImport(join(ROOT, 'api/_iki-adim.ts'), import.meta.url);
    const sir = Buffer.from('12345678901234567890');
    const key = `lafpos:uye:${MEMBER.email}`;
    redisStore.set(key, JSON.stringify({ ...JSON.parse(redisStore.get(key)), t: iki.sirSifrele(sir, process.env.ASILPOS_CLOUD_SECRET, MEMBER.email) }));
    await page.goto(`${base}/patron`, { waitUntil: 'domcontentloaded' });
    await page.getByRole('heading', { name: 'Üye girişi' }).waitFor({ timeout: 15_000 });
    await page.locator('#eposta').fill(MEMBER.email);
    await page.locator('#parola').fill(MEMBER.password);
    await page.getByRole('button', { name: 'Giriş' }).click();
    await page.getByRole('heading', { name: 'İki adımlı giriş' }).waitFor({ timeout: 10_000 });
    const kod = page.locator('#kod');
    if ((await kod.getAttribute('autocomplete')) !== 'one-time-code' || (await kod.getAttribute('inputmode')) !== 'numeric') problems.push('kod alanı rakam klavyesi ve tek seferlik kod önerisiyle değil');
    // Pencerenin üç adımının kodu dışında bir kod: yanlış
    const adim = iki.adimOf(Date.now());
    const gecerli = new Set([-1, 0, 1, 2].map((d) => iki.hotp(sir, adim + d)));
    const yanlis = ['000000', '111111', '222222', '333333', '444444'].find((k) => !gecerli.has(k));
    await kod.fill(yanlis);
    await page.getByRole('button', { name: 'Doğrula ve gir' }).click();
    await page.getByText('Kod yanlış ya da az önce kullanıldı').waitFor({ timeout: 10_000 });
    await check(page, viewport, problems);
    await shot(page, 'iki-adim');
    pages++;
    await kod.fill(iki.hotp(sir, iki.adimOf(Date.now())));
    await page.getByRole('button', { name: 'Doğrula ve gir' }).click();
    await page.getByText('Kafe henüz bağlanmadı').waitFor({ timeout: 15_000 });
    for (const p of problems.filter((x) => !expected(x))) failures.push(`${where('iki adımlı giriş')}: ${p}`);
  } catch (e) {
    failures.push(`${where('iki adımlı giriş')}: ${String(e?.message ?? e).split('\n')[0]}`);
    await shot(third.page, 'hata-iki-adim').catch(() => null);
  } finally {
    await third.context.close();
  }
  // Üye başına şube (docs/07 §4): cihazda kapsamında olmayan şube seçili kalmış üye. Seçim silinir, sayfa baştan açılır;
  // hiç şubesi olmayana ne yapılacağı yazılır, çıkış açık, şube şeridi yok
  const fourth = await open(browser, viewport);
  try {
    const { page, problems } = fourth;
    const eposta = 'personel@ornek.test';
    const { h, at } = JSON.parse(redisStore.get(`lafpos:uye:${MEMBER.email}`));
    redisStore.set(`lafpos:uye:${eposta}`, JSON.stringify({ h, at, rol: 'yonetici', subeler: [] }));
    await page.goto(`${base}/giris?sube=${'b'.repeat(24)}`, { waitUntil: 'domcontentloaded' });
    await page.getByRole('heading', { name: 'Üye girişi' }).waitFor({ timeout: 15_000 });
    await page.locator('#eposta').fill(eposta);
    await page.locator('#parola').fill(MEMBER.password);
    await page.getByRole('button', { name: 'Giriş' }).click();
    await page.getByText('Hesabınıza açık şube yok').waitFor({ timeout: 20_000 });
    if (await page.evaluate(() => localStorage.getItem('asilpos.dukkan'))) problems.push('kapsam dışı şube seçimi cihazda kaldı');
    if ((await page.getByRole('button', { name: 'Çıkış' }).count()) !== 1) problems.push('şubesiz üyede Çıkış yok');
    if ((await page.getByRole('button', { name: 'Tümü' }).count()) > 0) problems.push('şubesiz üyede "Tümü" göründü');
    await check(page, viewport, problems);
    await shot(page, 'subesiz');
    pages++;
    for (const p of problems.filter((x) => !x.startsWith('istek 404: /api/'))) failures.push(`${where('şubesiz üye')}: ${p}`);
  } catch (e) {
    failures.push(`${where('şubesiz üye')}: ${String(e?.message ?? e).split('\n')[0]}`);
    await shot(fourth.page, 'hata-subesiz').catch(() => null);
  } finally {
    await fourth.context.close();
    memberMode(false);
  }
  return pages;
}

/** Örnek panelin kişileri ve ürünleri, dil düğmesindeki dilin kendi adı ve kişi menüsünün düğmesi: İngilizce ekranda da olduğu gibi durur */
const ORNEK_ADLAR = ['Elif Yılmaz', 'Burak Demir', 'Zeynep Aksoy', 'Can Öztürk', 'Ayşe Şahin', 'Deniz Kara', 'Ev yapımı limonata', 'Çilekli Matcha', 'Türkçe', 'Owner (remote) menu'];

/**
 * Kasası bağlı Kenya mağazasının özeti: örnek panel, şilinle ve mağaza kasasının türleriyle. Bekleyen ve geçmiş satırlar
 * bugünkü kasanın ve bulutun yazdığı Türkçe metinler; özetleri kasanın kendi fonksiyonu kurar (shared/kontrol.ts)
 */
async function magazaPaneli(rol) {
  const { komutOzeti } = await tsImport(join(ROOT, 'shared/kontrol.ts'), import.meta.url);
  const { subeOzetParasi } = await tsImport(join(ROOT, 'shared/uzaktan-sube.ts'), import.meta.url);
  const { uzaktanSurumBilgisi } = await tsImport(join(ROOT, 'shared/surum-donusu.ts'), import.meta.url);
  const kes = subeOzetParasi({ paraBirimi: 'KES', yerel: 'en-KE', kesir: 0 });
  // Sürüm kartı: kurulu sürüm sabit, biri dönülebilir, biri dönülemeyecek kadar eski; notları Türkçe yazılmış
  const derleme = (build, ad, son, ek = {}) => ({ build, surum: ad, tarih: '2026-12-01T09:00:00.000Z', not: `${ad} sürümünün Türkçe notu`, ozet: ['Örnek değişiklik'], goc: { son, ad: 'ornek' }, menuKipleri: ['site', 'karma', 'panel'], menuKipSeviyesi: 9, profilSeviyesi: 99, sabitleme: true, ...ek });
  const surum = uzaktanSurumBilgisi(
    { surumler: [derleme(1_796_500_000, '0.98.0', 1200), derleme(1_796_400_000, '0.97.0', 1200), derleme(1_796_300_000, '0.96.0', 1100, { profilSeviyesi: 0, menuKipSeviyesi: 0, menuKipleri: null })], gocler: [{ when: 1200, ad: '0001_ornek', ileriUyumlu: false, neden: 'silme' }] },
    { build: 1_796_500_000, gunAcik: false, gocSon: 1200, gerekenKipler: ['panel'], menuKipSeviyesi: 3, profilSeviyesi: 5, sabit: { build: 1_796_500_000, surum: '0.98.0', at: 1_796_000_000_000, kim: 'Uzaktan (parolalı giriş)', neden: '', donus: false } },
  );
  const adlar = { personel: { p1: 'Zeynep Aksoy' }, urun: { u1: 'Kikoy Throw' }, kategori: { k1: 'Throws', k2: 'Bags' }, urunOnce: { u1: { fiyat: 100_000, fiyatL: null, kdv: 16, kategori: 'k1', istasyon: null, kod: 'B' } } };
  const saat = 3_600_000;
  return async (r) => {
    const res = await r.fetch();
    const panel = await res.json();
    if (!panel.durum) return r.fulfill({ response: res, json: panel });
    const simdi = Date.now();
    let sira = 0;
    const satir = (tur, veri, durum, mesaj, kim = 'mudur@ornek.example') => {
      const at = simdi - ++sira * saat;
      return { id: `k_magaza${String(sira).padStart(14, '0')}`, tur, ozet: typeof veri === 'string' ? veri : komutOzeti(tur, veri, adlar, kes), kim, at, durum, mesaj, bitti: durum === 'bekliyor' ? null : at + 60_000 };
    };
    const { gun: _g, ...durum } = panel.durum;
    await r.fulfill({
      response: res,
      json: {
        ...panel,
        demo: false,
        ben: { ...panel.ben, rol: rol() },
        bekleyen: [satir('urun.duzenle', { id: 'u1', fiyat: 120_000, kategori: 'k2', kdv: 0, kod: 'A' }, 'bekliyor', null)],
        gecmis: [
          satir('gun.sonu', { not: '', acik: 'iptal' }, 'uygulandi', 'Gün sonu alındı; 1 açık adisyon iptal edildi (Tezgâh #13)'),
          satir('personel.pin', { id: 'p1', pin: 'x' }, 'reddedildi', 'Bu PIN başka bir personelde kayıtlı; başka bir PIN seçin'),
          satir('personel.duzenle', { id: 'p1', rol: 'kasiyer', aktif: true, indirim: 15 }, 'uygulandi', 'Uygulandı'),
          satir('urun.ekle', { ad: 'Kikoy Throw', kategori: 'k1', fiyat: 526_000, kdv: 16, gruplar: [] }, 'iptal', 'Sahip iptal etti'),
          satir('kasa.panel', 'Sabitlemeyi kaldır: 0.98.0', 'uygulandi', 'Kasa olağan güncellemeye döner', 'Asil yönetim paneli'),
          satir('fiyat.panel', 'Fiyat: Nairobi Westlands · Kikoy Throw: 7 Aralık 05:00’ten KES 5,260 → KES 5,300', 'uygulandi', 'Asil yönetim paneline yazıldı; kasa menüyü yenileyince alır, kapalıysa açılınca'),
          satir('surum.donus', { build: 9, surum: '0.98.0', neden: 'Print problem' }, 'reddedildi', 'Önceki sürüme dönüş isteği eskidi: 30 dakika içinde kasaya ulaşmadı'),
          satir('deneme.bitir', { islem: 'bitir' }, 'uygulandi', BITIRME_SONUCU),
        ],
        kasa: { ...panel.kasa, sonGorulme: simdi, gunAcik: false },
        // Mağazada garson yok
        durum: { ...durum, personel: durum.personel.filter((p) => p.rol !== 'garson'), roller: durum.roller.map((x) => (x.rol === 'garson' ? { ...x, kisi: 0 } : x)), gun: null, servisModu: 'self', vergi: KE_MAGAZA.vergi, turler: [...durum.turler, 'surum.donus', 'surum.sabit'] },
        ...(rol() === 'sahip' ? { surum } : {}),
      },
    });
  };
}

/** Mağazanın panel fiyatları: ikisi de şilinle, birinin yarın başlayacak fiyatı bekliyor */
function magazaFiyatlari() {
  const m = panelFiyatOrnegi();
  return { ...m, sube: 'nairobi', subeAdi: 'Nairobi Westlands', kalemler: m.kalemler.map((k) => ({ ...k, fiyat: { priceMinor: 526_000, priceMinorL: 0 }, bekleyen: k.bekleyen.map((b) => ({ ...b, priceMinor: 530_000 })) })) };
}

/**
 * Hesabın dili (docs/10-DIL.md "AsilPOS Uzaktan"; tests/uzaktan-hesap-dili.test.ts). Üye giriş sayfasında EN seçip üyeliğini
 * oluşturur, teklifi kabul eder: ekran İngilizceye geçer, seçim üyenin kaydına yazılır ve başka cihazda da geçer (o cihazın
 * giriş sayfası Türkçe). Ardından örnek günde dili İngilizce olan üye: "Tümü"de ve Türkçe şubede İngilizce, hesap ekranları,
 * Merkez (listesi ve dükkân penceresi) ve İndir İngilizce ve taşmasız; bağlı Kenya mağazasında sahibin ve dil seçmemiş tek
 * şubeli yöneticinin sekmelerinde Türkçe söz, kafe sözü ve Türk lirası yok; Hesabım'dan TR seçince hemen Türkçe, İngilizce
 * mağazada da. Telefonda ve bilgisayarda; sayfa sayısını döner
 */
async function hesapDiliFlow(browser, base, viewport, failures) {
  const where = (r) => `uzaktan · ${viewport} · hesabın dili › ${r}`;
  const shot = (page, name) => page.screenshot({ path: join(ROOT, 'e2e/out', `uzaktan-${viewport}-hesap-dili-${name}.png`) });
  const dilDenetle = (page, dil) =>
    page.waitForFunction((d) => document.documentElement.lang === d, dil, { timeout: 8000 }).catch(async () => {
      throw new Error(`sayfanın dili ${await page.evaluate(() => document.documentElement.lang)}, beklenen ${dil}`);
    });
  let pages = 0;
  redisStore.clear();
  memberMode(true);
  const kayitDili = () => JSON.parse(redisStore.get(`lafpos:uye:${MEMBER.email}`) ?? '{}').dil;
  for (const [ad, ilk] of [['ilk giriş', true], ['başka cihaz', false]]) {
    const { context, page, problems } = await open(browser, viewport);
    try {
      await page.goto(`${base}/giris`, { waitUntil: 'domcontentloaded' });
      await page.getByRole('heading', { name: ilk ? 'Üyeliği oluştur' : 'Üye girişi' }).waitFor({ timeout: 15_000 });
      await dilDenetle(page, 'tr');
      if (ilk) {
        await page.getByRole('group', { name: 'Dil', exact: true }).getByRole('button', { name: /^EN\b/ }).click();
        await page.getByRole('heading', { name: 'Create membership' }).waitFor({ timeout: 5000 });
        await dilDenetle(page, 'en');
        await check(page, viewport, problems);
        await shot(page, 'giris-en');
        pages++;
        await page.locator('#davet').fill(MEMBER.invite);
        await page.locator('#parola2').fill(MEMBER.password);
      }
      await page.locator('#eposta').fill(MEMBER.email);
      await page.locator('#parola').fill(MEMBER.password);
      await page.getByRole('button', { name: ilk ? 'Create membership' : 'Giriş' }).click();
      await installerLink(page);
      if (ilk) {
        // Giriş sayfasının seçimi üyenin oturumuna geçmez; kabul edince hesabına yazılır
        await dilDenetle(page, 'tr');
        if (kayitDili() !== undefined) problems.push('sorulmadan üyenin kaydına yazıldı');
        await page.getByText('Use English for your account?', { exact: true }).waitFor({ timeout: 8000 });
        await page.getByRole('button', { name: 'Yes, save it', exact: true }).click();
      }
      await dilDenetle(page, 'en');
      if (kayitDili() !== 'en') problems.push(`üyenin kaydında dil ${kayitDili()}`);
      for (const p of problems) failures.push(`${where(ad)}: ${p}`);
    } catch (e) {
      failures.push(`${where(ad)}: ${String(e?.message ?? e).split('\n')[0]}`);
      await shot(page, `hata-${ilk ? 'ilk' : 'ikinci'}`).catch(() => null);
    } finally {
      await context.close();
    }
  }
  memberMode(false);

  // Örnek günde dili seçili üye: kişinin yanıtı dil taşır, seçim örnek bulutta yazılmadan geri döner
  const { context, page, problems } = await open(browser, viewport);
  const mock = withKenya(shopMocks(Date.now()), Date.now());
  let dil = 'en';
  // Tek mağazanın yöneticisi (son adımlar): dil seçmemiş, listesinde yalnız kendi şubesi var
  let yonetici = false;
  // Kasanın ürün, kategori ve seçenek adları, günün özetindeki ürünler (veri)
  let urunAdlari = [];
  let gunUrunleri = [];
  page.on('response', async (r) => {
    if (new URL(r.url()).pathname === '/api/reports/patron' && r.ok()) gunUrunleri = ((await r.json().catch(() => null))?.top ?? []).map((x) => x.name);
  });
  await context.route('**/api/uzaktan/dukkanlar', (r) => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(yonetici ? mock.shops.filter((x) => x.id === SUBE_KES) : mock.shops) }));
  await context.route('**/api/uzaktan/tumu', (r) => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(mock.tumu) }));
  await context.route('**/api/auth/me', async (r) => {
    const res = await r.fetch();
    return res.ok() ? r.fulfill({ response: res, json: { ...(await res.json()), ...(yonetici ? { tekSube: true } : { dil }) } }) : r.fulfill({ response: res });
  });
  await context.route('**/api/bootstrap', async (r) => {
    // Tek şubeli üyenin isteği şube söylemez: bulut kendi şubesinin özetini verir
    if (!yonetici && r.request().headers()['x-laf-dukkan'] !== SUBE_KES) return r.fallback();
    const headers = { ...r.request().headers() };
    delete headers['if-none-match'];
    const res = await r.fetch({ headers });
    const boot = await res.json();
    urunAdlari = [...boot.products, ...boot.categories, ...boot.users, ...boot.optionGroups.flatMap((g) => [g, ...g.items])].map((x) => x.name).sort((a, b) => b.length - a.length);
    return r.fulfill({ response: res, json: { ...boot, profil: KE_MAGAZA, settings: { ...boot.settings, serviceMode: 'self', barEnabled: false } } });
  });
  const adim = async (ad, is) => {
    problems.length = 0;
    try {
      await is();
      await settle(page);
      await check(page, viewport, problems);
      await shot(page, ad);
    } catch (e) {
      problems.push(String(e?.message ?? e).split('\n')[0]);
      await shot(page, `hata-${ad}`).catch(() => null);
    }
    pages++;
    for (const p of problems) failures.push(`${where(ad)}: ${p}`);
  };
  const ac = async (yol) => {
    await page.goto(`${base}${yol}&uzaktan=1`, { waitUntil: 'domcontentloaded' });
    // Şube şeridi yalnız birden çok şubesi olan üyede
    await (yonetici ? page.locator('main').first() : page.getByRole('group', { name: SUBE_GRUBU })).waitFor({ timeout: 15_000 });
    await settle(page);
  };
  // Türkçe harfli sözcük yalnız veride (şube, kasa, kişi ve ürün adları) olur; mağazada kafe sözü ve Türk lirası da olmaz
  const kalinti = async (kok, veri = [], magaza = false) => {
    const metin = await kok.evaluate((e) => `${e.innerText} ${[...e.querySelectorAll('[title],[aria-label],[placeholder]')].map((x) => ['title', 'aria-label', 'placeholder'].map((a) => x.getAttribute(a) ?? '').join(' ')).join(' ')}`);
    const yazi = [...mock.shops.map((s) => s.ad), 'Örnek Kasa', ...veri].reduce((t, v) => t.split(v).join(' '), metin);
    const kalan = [...new Set(yazi.split(/[\s.,:;()“”"’·/|→–—!?%]+/).filter((w) => TR_HARF.test(w)))];
    if (kalan.length) problems.push(`İngilizcede Türkçe kalan sözcük ${JSON.stringify(kalan.slice(0, 12))}`);
    const kafe = magaza ? [...new Set(yazi.match(/\b(?:bills?|tables?|barista|waiter|menus?|meal cards?|caf[eé]s?)\b|₺/gi) ?? [])] : [];
    if (kafe.length) problems.push(`mağazada kafe sözü ya da Türk lirası ${JSON.stringify(kafe)}`);
  };
  try {
    await signIn(page, base);
    for (const [ad, sube] of [['tumu', 'tumu'], ['turkce-sube', SUBE_A]])
      await adim(ad, async () => {
        await ac(`/patron?sube=${sube}`);
        await dilDenetle(page, 'en');
        if (ad === 'tumu') await kalinti(page.locator('body'));
        const bag = await page.locator('a[href="/raporlar"]:visible').allTextContents();
        if (bag.length && !bag.some((t) => t.includes('Reports'))) problems.push(`menü İngilizce değil: ${JSON.stringify(bag)}`);
      });
    for (const [sekme, metin] of [['ekip', /^Staff/], ['roller', /^Roles/], ['erisim', /^Access/], ['gecmis', /^History/], ['hesap', /^My account/]])
      await adim(`sekme-${sekme}`, async () => {
        await ac(`/uzaktan-yonetim?sekme=${sekme}&sube=${SUBE_A}`);
        await page.getByRole('tab', { name: metin, selected: true }).filter({ visible: true }).first().waitFor({ timeout: 8000 });
        await dilDenetle(page, 'en');
        const adlar = (await page.getByRole('tab').filter({ visible: true }).allTextContents()).filter((t) => TR_HARF.test(t));
        if (adlar.length) problems.push(`sekme adı Türkçe kaldı: ${adlar.join(', ')}`);
        await kalinti(page.locator('main').first(), ORNEK_ADLAR);
      });
    // Kenya mağazası, kasası bağlı: bekleyen işlem, geçmişin her satır türü ve bekleyen fiyat kasanın ve bulutun yazdığı
    // Türkçe metinle gelir, ekranda İngilizce okunur (magazaPaneli)
    const magazaDurumu = await magazaPaneli(() => (yonetici ? 'yonetici' : 'sahip'));
    await context.route('**/api/kontrol/durum', magazaDurumu);
    await context.route('**/api/kontrol/menu**', (r) => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(magazaFiyatlari()) }));
    const magazaSekmesi = (kim, sekme, metin, gorunmeli = []) =>
      adim(`${kim}-${sekme}`, async () => {
        await ac(`/uzaktan-yonetim?sekme=${sekme}&sube=${SUBE_KES}`);
        await page.getByRole('tab', { name: metin, selected: true }).filter({ visible: true }).first().waitFor({ timeout: 8000 });
        await dilDenetle(page, 'en');
        for (const g of gorunmeli) await page.getByText(g).first().waitFor({ timeout: 5000 }).catch(() => problems.push(`görünmedi: ${g}`));
        await kalinti(page.locator('body'), [...ORNEK_ADLAR, ...urunAdlari], true);
      });
    const GECMIS = ['Close the day (Z); open sales are cancelled', 'Another staff member already uses this PIN; choose another one', 'The till goes back to normal updates', /^The trial ended/];
    const MAGAZA_SEKMELERI = [
      ['ekip', /^Staff/],
      ['roller', /^Roles/],
      ['menu', /^Products/, ['On sale and sold out']],
      ['kasa', /^Till/, ['End of day and update']],
      ['gecmis', /^History/, GECMIS],
      ['hesap', /^My account/],
    ];
    for (const [sekme, metin, gorunmeli] of MAGAZA_SEKMELERI) await magazaSekmesi('magaza', sekme, metin, gorunmeli);
    await magazaSekmesi('magaza', 'erisim', /^Access/);
    // Aynı mağazanın dil seçmemiş yöneticisi: hesabının ekranları da şubesinin dilinde
    yonetici = true;
    await adim('yonetici-patron', async () => {
      await ac(`/patron?sube=${SUBE_KES}`);
      await page.getByRole('heading', { name: 'Through the day' }).waitFor({ timeout: 8000 });
      await dilDenetle(page, 'en');
      // "Table": saatlik grafiğin tablo görünümü
      await kalinti(page.locator('body'), [...ORNEK_ADLAR, ...gunUrunleri, 'Hourly\nTable'], true);
    });
    for (const [sekme, metin, gorunmeli] of MAGAZA_SEKMELERI) await magazaSekmesi('yonetici', sekme, metin, gorunmeli);
    yonetici = false;
    await context.unroute('**/api/kontrol/menu**');
    await context.unroute('**/api/kontrol/durum', magazaDurumu);
    // Merkez'in örnek listesi: güncel, gönderilen ve kurulamayan kasa; dükkân penceresi de açılır
    const satir = (harf, ad, ek) => ({ id: harf.repeat(24), ad, kod: null, bag: null, surum: '0.88.0', build: 1_796_500_000, createdAt: 1_790_000_000_000, lastSeen: Date.now(), online: true, gunAcik: false, guncelleme: null, gonderim: null, lisans: { durum: 'aktif', bitis: null, state: 'aktif', message: 'Lisans etkin' }, mod: 'otomatik', hedef: null, gonderildi: null, bekleyen: false, ...ek });
    const kurulumlar = [satir('a', 'Örnek Kasa', { guncelleme: { durum: 'bekliyor', mesaj: '', yeni: null, secim: 'gunsonu', etiket: 'Gün sonunda kurulacak', kurulumUyari: null } }), satir('b', 'Second Till', { online: false, gonderim: { etiket: 'Kasa aldı · gün sonunda kurulacak', ton: 'info' } })];
    await context.route('**/api/merkez/kurulumlar', (r) => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ kurulumlar, enYeni: null, bagSubeleri: [] }) }));
    await adim('merkez', async () => {
      await page.goto(`${base}/merkez?uzaktan=1`, { waitUntil: 'domcontentloaded' });
      await page.getByRole('button', { name: /^Örnek Kasa/ }).waitFor({ timeout: 15_000 });
      await dilDenetle(page, 'en');
      await kalinti(page.locator('body'));
    });
    await adim('merkez-pencere', async () => {
      await page.getByRole('button', { name: /^Örnek Kasa/ }).click();
      const pencere = page.getByRole('dialog', { name: 'Örnek Kasa' });
      await pencere.waitFor({ timeout: 5000 });
      await kalinti(pencere);
    });
    await adim('indir', async () => {
      await page.goto(`${base}/indir?uzaktan=1`, { waitUntil: 'domcontentloaded' });
      await page.locator('a[href$="AsilPOS-Kur.cmd"]').first().waitFor({ timeout: 15_000 });
      await dilDenetle(page, 'en');
      await kalinti(page.locator('main').first());
      await ac(`/uzaktan-yonetim?sekme=hesap&sube=${SUBE_A}`);
    });
    await adim('hesabim-tr', async () => {
      dil = 'tr';
      await page.locator('main').getByRole('group', { name: 'Language', exact: true }).getByRole('button', { name: /^TR\b/ }).click();
      await dilDenetle(page, 'tr');
      await page.getByRole('heading', { name: 'Ekran dili', exact: true }).waitFor({ timeout: 5000 });
    });
    await adim('magaza-tr', async () => {
      await ac(`/patron?sube=${SUBE_KES}`);
      await dilDenetle(page, 'tr');
      if (!(await page.locator('main').innerText()).includes('KES')) problems.push('mağazanın parası şilinle değil');
    });
  } catch (e) {
    failures.push(`${where('akış')}: ${String(e?.message ?? e).split('\n')[0]}`);
  } finally {
    await context.close();
  }
  return pages;
}

export async function runRemote(browser) {
  const server = await startRemote();
  mkdirSync(join(ROOT, 'e2e/out'), { recursive: true });
  const failures = [];
  let pages = 0;
  try {
    // Derleme çıktıları: Uzaktan'ınki AsilPOS, kasanınki ve demonunki kasanın kimliği
    const mark = await loadMark();
    for (const p of identityOutputs(mark)) failures.push(`uzaktan · kimlik › derleme çıktısı: ${p}`);
    for (const viewport of Object.keys(VIEWPORTS)) {
      const { context, page, problems } = await open(browser, viewport);
      const where = (r) => `uzaktan · ${viewport} · ${r}`;
      // Akış yarıda kesilirse hangi adımda olduğu iletide yazar (Playwright'ın ilk satırı beklenen öğeyi söylemiyor)
      let step = 'başlangıç';
      try {
        // Açılış ekranı, simge ve manifest AsilPOS (kasanın kimliği değil)
        step = 'kimlik › açılış';
        await identityCheck(context, page, server.base, viewport, problems, mark);
        pages++;
        for (const p of problems) failures.push(`${where('kimlik › açılış')}: ${p}`);
        problems.length = 0;
        // Oturum yokken İndir açılmaz: parolalı kurulumda giriş ekranında kalınır, indirme bağlantısı yok
        step = '/indir › oturumsuz';
        const locked = (r) => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ secret: true, password: true, redis: true, snapshotAt: null, demo: false, open: false }) });
        await context.route('**/api/uzaktan/kurulum', locked);
        await page.goto(`${server.base}/indir`, { waitUntil: 'domcontentloaded' });
        await page.getByRole('heading', { name: 'Üye girişi' }).waitFor({ timeout: 15_000 });
        if (new URL(page.url()).pathname !== '/giris') failures.push(`${where('/indir')}: oturumsuz giriş ekranına dönmedi (${new URL(page.url()).pathname})`);
        if ((await page.locator('a[href$="AsilPOS-Kur.cmd"], a[href="/indir"]').count()) > 0) failures.push(`${where('/indir')}: oturumsuz indirme bağlantısı göründü`);
        await check(page, viewport, problems);
        await page.screenshot({ path: join(ROOT, 'e2e/out', `uzaktan-${viewport}-giris.png`) });
        pages++;
        for (const p of problems) failures.push(`${where('/giris')}: ${p}`);
        await context.unroute('**/api/uzaktan/kurulum', locked);
        step = 'giriş';
        await signIn(page, server.base);
        for (const route of REMOTE_ROUTES) {
          step = route;
          problems.length = 0;
          await page.evaluate((to) => {
            history.pushState(null, '', to);
            dispatchEvent(new PopStateEvent('popstate'));
          }, route);
          await settle(page);
          const path = route.split('?')[0];
          if (new URL(page.url()).pathname !== path) problems.push(`yönlendirildi: ${new URL(page.url()).pathname}`);
          if (route === '/patron' && (await page.locator('a[href="/uzaktan-yonetim"]', { hasText: 'Kasayı uzaktan yönet' }).count()) !== 1) problems.push('patron panelinde Kasayı uzaktan yönet kartı yok');
          if (path === '/uzaktan-yonetim') {
            // Örnek görünüm: sekmeler ve işlem düğmeleri görünür ama kapalı; veri alınamadıysa hata kartı çıkar
            if ((await page.getByRole('tab', { name: /^Ekip/ }).count()) === 0) problems.push('Uzaktan yönetim sekmeleri yok');
            if ((await page.getByText('Uzaktan yönetim açılamadı').count()) > 0) problems.push('Uzaktan yönetim verisi alınamadı');
            if ((await page.getByText(/^Örnek görünüm/).count()) === 0) problems.push('örnek görünüm notu yok');
            if ((await page.locator('a[href="/uzaktan-yonetim"]').count()) === 0) problems.push('menüde Uzaktan yönetim yok');
          }
          if (route === '/indir') {
            const link = page.locator('a[href="/guncelleme/AsilPOS-Kur.cmd"]');
            if ((await link.count()) !== 1) problems.push('İndir bağlantısı yok');
            if ((await page.getByText('Son sürüm 0.2.0').count()) === 0) problems.push('sürüm satırı yok');
            // Menüde İndir (telefonda alt sekmede ya da Daha'da)
            if ((await page.locator('a[href="/indir"]').count()) === 0) problems.push('menüde İndir yok');
          }
          await check(page, viewport, problems);
          await page.screenshot({ path: join(ROOT, 'e2e/out', `uzaktan-${viewport}-${route.slice(1).replace(/[^a-z0-9-]+/gi, '-')}.png`) });
          pages++;
          for (const p of problems) failures.push(`${where(route)}: ${p}`);
        }
        // Pencereler (bağlı kasa gibi): sayfa açılır, düğmeye basılır, pencere taranır, Escape ile kapanır
        step = 'pencereler';
        await context.route('**/api/kontrol/durum', connectedPanel);
        for (const state of REMOTE_STATES) {
          problems.length = 0;
          const name = `${state.route} › ${state.name}`;
          try {
            // Sayfa yeniden açılır: panelin önbellekteki örnek verisi (15 sn taze) bağlı kasanınkine yenilensin
            await page.goto(`${server.base}${state.route}${state.route.includes('?') ? '&' : '?'}uzaktan=1`, { waitUntil: 'domcontentloaded' });
            await settle(page);
            const kapanis = await state.run(page);
            await settle(page);
            await check(page, viewport, problems);
            await page.screenshot({ path: join(ROOT, 'e2e/out', `uzaktan-${viewport}-${state.name}.png`) });
            pages++;
            // Durumun kendi kapanışı (run döndürürse; ör. asistan: Vazgeç, görüşmeyi bitir, yönlendirmeleri kaldır)
            if (typeof kapanis === 'function') await kapanis();
            await page.keyboard.press('Escape');
            await page.getByRole('dialog').waitFor({ state: 'detached', timeout: 5000 });
          } catch (e) {
            problems.push(String(e?.message ?? e).split('\n')[0]);
            await page.screenshot({ path: join(ROOT, 'e2e/out', `hata-uzaktan-${viewport}-${state.name}.png`) }).catch(() => null);
          }
          for (const p of problems) failures.push(`${where(name)}: ${p}`);
        }
        await context.unroute('**/api/kontrol/durum', connectedPanel);
        // Açılış verisi alınamadı: açılış ekranının React'teki eşi (hatanın adı ve kodu, U-900) de AsilPOS karosuyla
        step = 'kimlik › açılış hatası';
        problems.length = 0;
        const down = (r) => r.fulfill({ status: 503, contentType: 'application/json', body: JSON.stringify({ error: 'Kafeye ulaşılamadı' }) });
        await context.route('**/api/bootstrap', down);
        await page.goto(`${server.base}/patron?uzaktan=1`, { waitUntil: 'domcontentloaded' });
        await page.getByRole('alert').filter({ hasText: "AsilPOS Uzaktan'da bir sorun oldu" }).waitFor({ timeout: 15_000 });
        await splashShown(page, '.acilis--sayfa');
        problems.push(...(await markProblems(page, '.acilis--sayfa', mark)));
        await check(page, viewport, problems);
        await page.screenshot({ path: join(ROOT, 'e2e/out', `uzaktan-${viewport}-acilis-hata.png`) });
        pages++;
        for (const p of problems) failures.push(`${where('kimlik › açılış hatası')}: ${p}`);
        await context.unroute('**/api/bootstrap', down);
        // Kafeden veri gelmemiş: kabuk açılamaz, İndir kabuksuz açılır
        step = '/indir › veri-yok';
        problems.length = 0;
        await context.route('**/api/bootstrap', (r) => r.fulfill({ status: 503, contentType: 'application/json', body: JSON.stringify({ error: 'Kafeden henüz veri gelmedi', code: 'no_snapshot' }) }));
        await page.goto(`${server.base}/indir?uzaktan=1`, { waitUntil: 'domcontentloaded' });
        // Açılış birkaç kez yeniden dener, sonra kabuksuz İndir gelir
        await installerLink(page).catch(() => problems.push('veri yokken İndir bağlantısı yok'));
        await settle(page);
        await check(page, viewport, problems);
        await page.screenshot({ path: join(ROOT, 'e2e/out', `uzaktan-${viewport}-indir-veri-yok.png`) });
        pages++;
        for (const p of problems) failures.push(`${where('/indir › veri-yok')}: ${p}`);
      } catch (e) {
        // O ana dek biriken bulgular (konsol, sayfa hatası, 4xx) da yazılır: bekleme neden takıldı sorusunun ipucu
        const seen = problems.length ? ` [o ana dek: ${problems.slice(0, 3).join(' | ').slice(0, 300)}]` : '';
        failures.push(`${where(`akış › ${step}`)}: ${String(e?.message ?? e).split('\n')[0]}${seen}`);
        await page.screenshot({ path: join(ROOT, 'e2e/out', `hata-uzaktan-${viewport}.png`) }).catch(() => null);
      } finally {
        await context.close();
      }
      pages += await memberFlow(browser, server.base, viewport, failures);
      if (viewport === 'telefon' || viewport === 'bilgisayar') pages += await hesapDiliFlow(browser, server.base, viewport, failures);
      pages += await shopFlow(browser, server.base, viewport, failures);
    }
  } finally {
    await server.stop();
    rmSync(OUT, { recursive: true, force: true });
  }
  return { failures, pages };
}
