/**
 * Terimler sözlüğü (TERİM-1 kasa payı): kasada ve AsilPOS Uzaktan'da sade Türkçeye çevrilemeyen ya da kısa kalması
 * gereken teknik sözcüklerin açıklaması, TEK KAYNAK. Ekranlar `<Terim ad="…">` (src/components/ui/Terim.tsx) ile bu
 * dosyadan okur: sözcük kesik alt çizgiyle yazılır; üzerine gelince (bilgisayar), dokununca (telefon, tablet) ya da
 * klavyeyle odaklanınca buradaki açıklama açılır. Yardım sayfasındaki "Terimler" bölümü ve sık sorulan sorular
 * (src/lib/faq.ts) da aynı sözcüklere uyar.
 *
 * PANELLE AYNI SATIRLAR: Asil yönetim panelinin sözlüğü (lafmaliyet `src/lib/terimler.ts`, belgesi `docs/TERIMLER.md`)
 * ile aynı sözcüğü anlatan satırlar panelin metniyle HARFİ HARFİNE aynıdır: `PANELLE_AYNI` listesindekiler. Panel
 * metni değişirse bu satırlar ve `tests/terimler.test.ts` içindeki kopya birlikte güncellenir (kasa panel deposuna
 * yazmaz, yalnız okur). Panelde karşılığı olmayan satırlar (kasa ve Uzaktan'a özgü) bu listede değildir.
 *
 * Yazım kuralı: 1–2 cümle, sade Türkçe, "ne işe yarar, sizin için ne demek". Geliştirici dili (kip adı, alan adı,
 * uç adı) yok; "lafmaliyet" ve "ladmin" geçmez. Terim bir ekranda tekrarlanırsa yalnız ilk geçişi işaretlenir.
 *
 * Yalnız GÖRÜNEN metindir: menü kipinin iç değerleri (`site`, `karma`, `panel`), kayıt değerleri, uç adları ve panel ile
 * Uzaktan sözleşmesi buraya bağlı değildir ve değişmez (shared/panel-menu.ts).
 *
 * Saf modül: tarayıcıda da sunucuda da okunur; hiçbir şey içe aktarmaz.
 */

/** Sözlükteki bölümler (Yardım sayfasında bu sırayla) */
export const TERIM_BOLUMLERI = ['Menünün kaynağı', 'Kasa ve gün sonu', 'Cihaz ve bağlantı', 'Güncelleme'] as const;
export type TerimBolumu = (typeof TERIM_BOLUMLERI)[number];
/** Bölümlerin İngilizce adı (Yardım sayfası; bölümün kimliği Türkçe ad kalır) */
export const TERIM_BOLUMLERI_EN: Record<TerimBolumu, string> = {
  'Menünün kaynağı': 'Menu source',
  'Kasa ve gün sonu': 'Till and end of day',
  'Cihaz ve bağlantı': 'Devices and connections',
  Güncelleme: 'Updates',
};

export interface TerimTanimi {
  /** Terimin ekranda görünen sade adı (yardım sayfasında başlık; `<Terim>` çocuğu verilmezse bu görünür) */
  ad: string;
  /** Kısa açıklama: ne işe yarar, sizin için ne demek (1–2 cümle) */
  aciklama: string;
  bolum: TerimBolumu;
}

/** Terim kimliği (küçük harf) → tanım. Kimlik `<Terim ad="…">`'ın değeridir; yazım hatası tip denetiminde düşer */
export const TERIMLER = {
  // ---- Menünün kaynağı -------------------------------------------------------------------------------------------
  'geçiş dönemi': {
    ad: 'Geçiş dönemi',
    aciklama:
      'Menünün siteden panele taşındığı ara dönemdir. Kasa hem sitedeki ürünleri hem panelden eklediğiniz yeni ürünleri alır; hiçbir şey kaybolmaz ve istediğiniz an eski düzene dönebilirsiniz.',
    bolum: 'Menünün kaynağı',
  },
  'geçiş raporu': {
    ad: 'Geçiş raporu',
    aciklama:
      'Kasanın “şimdi panele geçsek ne olur?” diye yaptığı deneme karşılaştırmasıdır. Hiçbir şeyi değiştirmez; yalnız panelle kasadaki ürünlerin tuttuğunu ya da tutmadığını gösterir.',
    bolum: 'Menünün kaynağı',
  },
  engel: {
    ad: 'Engel',
    aciklama: 'Menüyü tamamen panele almayı durduran sorundur; örneğin aynı ürünün iki ayrı kayıtta olması. Engel çözülmeden geçiş yapılmaz.',
    bolum: 'Menünün kaynağı',
  },
  // Geçiş raporunun satır türleri (shared/panel-menu.ts GecisSatirTuru tanımlarıyla aynı anlam)
  eşleşen: {
    ad: 'Eşleşen',
    aciklama: 'Sitedeki ürünün panelde karşılığıyla eşleştirilmiş olmasıdır. Fiyat, boy ve KDV de aynıysa geçişte bu ürüne hiçbir şey olmaz.',
    bolum: 'Menünün kaynağı',
  },
  'alan farkı': {
    ad: 'Alan farkı',
    aciklama: 'Eşleşen üründe panelle kasa arasında bir bilginin tutmamasıdır. Fiyat, boy (L) ya da KDV farkı geçişi durdurur; ad ya da kategori farkı yalnız uyarıdır.',
    bolum: 'Menünün kaynağı',
  },
  çakışan: {
    ad: 'Çakışan',
    aciklama: 'Aynı site ürününün iki yerde birden bulunmasıdır (panelde iki kalem ya da kasada iki ürün). Geçiş onu iki kez bağlayacağı için engel sayılır.',
    bolum: 'Menünün kaynağı',
  },
  'eski site ürünü': {
    ad: 'Eski site ürünü',
    aciklama: 'Kasada kapalı duran ve panelin listesinde olmayan eski site ürünüdür. Panele bağlanmaz, menüden kaldırılmış sayılır; geçmiş satışları yerinde kalır.',
    bolum: 'Menünün kaynağı',
  },
  'yerel ürün': {
    ad: 'Yerel ürün',
    aciklama: 'Kasada elle açılmış, sitede ya da panelde karşılığı olmayan üründür. Geçişte olduğu gibi kalır.',
    bolum: 'Menünün kaynağı',
  },

  // ---- Kasa ve gün sonu ------------------------------------------------------------------------------------------
  'kör sayım': {
    ad: 'Kör sayım',
    aciklama:
      'Kasiyer çekmecedeki parayı, “olması gereken” rakamı görmeden önce sayıp kilitler; fark ancak sayım kilitlendikten sonra görünür. Böylece sayım rakama uydurulamaz.',
    bolum: 'Kasa ve gün sonu',
  },
  'kör kasa': {
    ad: 'Kör kasa',
    aciklama: 'Rolünüzde kasa rakamları gizlidir: beklenen tutarı ve farkı görmeden çekmeceyi sayarsınız. Fark yöneticinin ekranında ve gün sonu raporunda görünür.',
    bolum: 'Kasa ve gün sonu',
  },
  devir: {
    ad: 'Devir',
    aciklama: 'Önceki günün kapanış nakdinin ertesi günün açılışı olarak aktarılmasıdır. Açılış devirle tutmuyorsa arada kayıtsız para girmiş ya da çıkmış olabilir.',
    bolum: 'Kasa ve gün sonu',
  },
  'vardiya devri': {
    ad: 'Vardiya devri',
    aciklama: 'Gün içinde kasiyer değişirken çekmecedeki paranın sayılıp yeni kasiyere bırakılmasıdır. Sayım ve varsa fark kayda geçer.',
    bolum: 'Kasa ve gün sonu',
  },
  'z raporu': {
    ad: 'Z raporu',
    aciklama: 'Gün sonunda satışların, ödeme türlerinin, KDV’nin ve kasa sayımının döküldüğü kapanış raporudur. Yazarkasanın bastığı mali Z raporundan ayrıdır.',
    bolum: 'Kasa ve gün sonu',
  },
  'z no': {
    ad: 'Z no',
    aciklama: 'Gün sonu raporunun sıra numarasıdır; fişin numarası değildir. Gün yeniden açılıp kapansa da değişmez.',
    bolum: 'Kasa ve gün sonu',
  },

  // ---- Cihaz ve bağlantı -----------------------------------------------------------------------------------------
  ÖKC: {
    ad: 'ÖKC',
    aciklama:
      'Ödeme kaydedici cihazdır: satışı vergi için kaydeden ve ödemeyi alan mali cihaz (yazarkasanın yeni adı). Eğitim cihazı, gerçek cihaz bağlanana kadar denemek içindir.',
    bolum: 'Cihaz ve bağlantı',
  },
  anahtar: {
    ad: 'Anahtar',
    aciklama: 'İki sistemin birbirini tanıması için iki tarafa da yazılan gizli koddur; başkasına verilmez. İki taraftaki anahtar aynı değilse bağlantı kurulmaz.',
    bolum: 'Cihaz ve bağlantı',
  },
  'komisyon kanalı': {
    ad: 'Komisyon kanalı',
    aciklama: 'Ödeme türünün hangi firmaya (örneğin yemek kartı şirketine) bağlı olduğudur. Asil yönetim paneli komisyonu buna göre hesaplar.',
    bolum: 'Cihaz ve bağlantı',
  },

  // ---- Güncelleme ------------------------------------------------------------------------------------------------
  'sürüm sabitleme': {
    ad: 'Sürüm sabitleme',
    aciklama: 'Kasanın belirli bir sürümde tutulmasıdır: sabitlenen kasa daha yeni sürüm çıksa da kendiliğinden güncellenmez. Sabitleme kaldırılınca olağan güncellemeye dönülür.',
    bolum: 'Güncelleme',
  },
  'güncelleme kanalı': {
    ad: 'Güncelleme kanalı',
    aciklama: 'Yeni sürümlerin yayımlandığı yerdir; kasalar güncellemeyi buradan alır. Kanala giren sürüm kasaya gün kapalıyken kurulur.',
    bolum: 'Güncelleme',
  },
  derleme: {
    ad: 'Derleme',
    aciklama: 'Bir sürümün hazırlanmış kurulum hâlidir. Güncelleme sürüm numarasına değil derleme numarasına bakar; numarası büyük olan derleme daha yenidir.',
    bolum: 'Güncelleme',
  },
} as const satisfies Record<string, TerimTanimi>;

export type TerimAdi = keyof typeof TERIMLER;

/**
 * Yalnız kapısı açık şubede geçen terimler (değer: shared/profil-ekranlari.ts PROFIL_KAPILARI anahtarı): menünün siteden
 * panele taşınması siteye bağlı kafenin, ÖKC Türkiye'nin işidir. Listede olmayan terim her şubede görünür
 */
export const TERIM_KAPILARI: Partial<Record<TerimAdi, 'site' | 'yazarkasa'>> = {
  'geçiş dönemi': 'site',
  'geçiş raporu': 'site',
  engel: 'site',
  eşleşen: 'site',
  'alan farkı': 'site',
  çakışan: 'site',
  'eski site ürünü': 'site',
  'yerel ürün': 'site',
  ÖKC: 'yazarkasa',
};

/**
 * Terimlerin İngilizcesi: ekranın dili İngilizceyken balonda ve çocuksuz `<Terim>`'de bu görünür (`terimTanimi(ad, dil)`).
 * Türkçe satırlardan ayrı durur ki panelle aynı olanlar (`PANELLE_AYNI`) harfi harfine kalsın; aynı yazım kuralı geçerlidir
 */
export const TERIMLER_EN: Record<TerimAdi, Pick<TerimTanimi, 'ad' | 'aciklama'>> = {
  'geçiş dönemi': {
    ad: 'Transition period',
    aciklama:
      'The in-between period while the menu moves from the website to the admin panel. The till takes both the products on the website and the new ones you add in the panel; nothing is lost and you can go back whenever you like.',
  },
  'geçiş raporu': {
    ad: 'Transition report',
    aciklama: 'A trial comparison the till makes to answer “what would happen if we moved to the panel now?”. It changes nothing; it only shows whether the products in the panel and on the till match.',
  },
  engel: {
    ad: 'Blocker',
    aciklama: 'A problem that stops the menu from moving fully to the panel, such as the same product existing in two records. The move can’t go ahead until it is solved.',
  },
  eşleşen: {
    ad: 'Matched',
    aciklama: 'A product on the website that is matched to its record in the panel. If the price, size and VAT are also the same, nothing happens to it in the move.',
  },
  'alan farkı': {
    ad: 'Field difference',
    aciklama: 'A detail of a matched product that differs between the panel and the till. A different price, size (L) or VAT stops the move; a different name or category is only a warning.',
  },
  çakışan: {
    ad: 'Conflicting',
    aciklama: 'The same website product found in two places (two items in the panel or two products on the till). It counts as a blocker because the move would link it twice.',
  },
  'eski site ürünü': {
    ad: 'Old website product',
    aciklama: 'An old website product that is switched off on the till and isn’t on the panel’s list. It isn’t linked to the panel and counts as removed from the menu; its past sales stay.',
  },
  'yerel ürün': {
    ad: 'Local product',
    aciklama: 'A product added by hand on the till, with no match on the website or in the panel. It stays as it is in the move.',
  },
  'kör sayım': {
    ad: 'Blind count',
    aciklama:
      'The cashier counts the cash in the drawer and locks the count before seeing how much there should be; the difference shows only after the count is locked. This way the count can’t be adjusted to match the figure.',
  },
  'kör kasa': {
    ad: 'Blind cash',
    aciklama: 'Cash figures are hidden for your role: you count the drawer without seeing the expected amount or the difference. The difference shows on the manager’s screen and in the end-of-day report.',
  },
  devir: {
    ad: 'Carry-over',
    aciklama: 'The closing cash of one day becoming the opening cash of the next. If the opening cash doesn’t match it, unrecorded cash may have gone in or out in between.',
  },
  'vardiya devri': {
    ad: 'Shift handover',
    aciklama: 'When the cashier changes during the day, the cash in the drawer is counted and left to the new cashier. The count and any difference are recorded.',
  },
  'z raporu': {
    ad: 'Z report',
    aciklama: 'The closing report at the end of the day, with sales, payment methods, VAT and the cash count. It is separate from any fiscal report printed by a cash register.',
  },
  'z no': {
    ad: 'Z no',
    aciklama: 'The running number of the end-of-day report; it isn’t a receipt number. It doesn’t change if the day is reopened and closed again.',
  },
  ÖKC: {
    ad: 'Fiscal device',
    aciklama: 'The cash register that records sales for tax and takes the payment. The training device is for practising until the real one is connected.',
  },
  anahtar: {
    ad: 'Key',
    aciklama: 'A secret code entered on both sides so that two systems recognise each other; don’t share it. If the keys on the two sides differ, they can’t connect.',
  },
  'komisyon kanalı': {
    ad: 'Commission channel',
    aciklama: 'The company a payment method belongs to, such as the card provider. The Asil admin panel works out the commission from it.',
  },
  'sürüm sabitleme': {
    ad: 'Version pinning',
    aciklama: 'Keeping the till on one version: a pinned till doesn’t update by itself when a newer version comes out. Normal updates resume once the pin is removed.',
  },
  'güncelleme kanalı': {
    ad: 'Update channel',
    aciklama: 'The place where new versions are published and tills get their updates. A version on the channel is installed while the day is closed.',
  },
  derleme: {
    ad: 'Build',
    aciklama: 'A version prepared for installation. Updates go by the build number, not the version number: the build with the higher number is the newer one.',
  },
};

/**
 * Asil yönetim panelinin sözlüğüyle (lafmaliyet `src/lib/terimler.ts`) AYNI olan satırlar: metin panelinkiyle harfi
 * harfine eşittir (`tests/terimler.test.ts` panelin metninin kopyasıyla karşılaştırır).
 */
export const PANELLE_AYNI = ['geçiş dönemi', 'geçiş raporu', 'engel', 'kör sayım', 'devir'] as const satisfies readonly TerimAdi[];

/** Terimin ekranın dilindeki tanımı; bilinmeyen kimlik null (ekran açıklamasız düz metin gösterir) */
export function terimTanimi(ad: string, dil: 'tr' | 'en' = 'tr'): TerimTanimi | null {
  if (!Object.hasOwn(TERIMLER, ad)) return null;
  const tanim = TERIMLER[ad as TerimAdi];
  return dil === 'en' ? { ...tanim, ...TERIMLER_EN[ad as TerimAdi] } : tanim;
}

/** Bölüme göre sıralı liste (Yardım sayfasının "Terimler" bölümü); `ad`: bölümün ekranın dilindeki adı */
export function terimlerBolumlu(dil: 'tr' | 'en' = 'tr'): { bolum: TerimBolumu; ad: string; terimler: { id: TerimAdi; tanim: TerimTanimi }[] }[] {
  return TERIM_BOLUMLERI.map((bolum) => ({
    bolum,
    ad: dil === 'en' ? TERIM_BOLUMLERI_EN[bolum] : bolum,
    terimler: (Object.keys(TERIMLER) as TerimAdi[]).filter((id) => TERIMLER[id].bolum === bolum).map((id) => ({ id, tanim: terimTanimi(id, dil)! })),
  })).filter((b) => b.terimler.length > 0);
}

/**
 * Menüyü panelden alma düğmelerinin ve başlıklarının görünen adları. Asil yönetim paneli kasadaki düğmeleri tırnakta bu
 * adlarla anar (ve kendi düğmeleri aynı sözcüklerdir: "Geçiş dönemine al", "Menüyü tamamen panelden al", "Menüyü yine
 * siteden al"). Yalnız görünen ad: uç adları (`/sync/panel-menu/gecis`, `…/gecis/dene`, `…/geri`) ve kayıt değerleri aynen.
 */
export const MENU_GECIS_ADLARI = {
  /** Eskiden "Panele geçişi dene": raporu çıkarır, hiçbir ürünü değiştirmez */
  dene: 'Menüyü panelden almayı dene',
  /** Eskiden "Panele geç": menünün tamamı panelden gelir (panelin "Menüyü tamamen panelden al" düğmesiyle aynı söz) */
  gec: 'Menüyü tamamen panelden al',
  /** Eskiden "Menüyü yeniden siteden al": kasa hemen geçiş dönemine döner (panelin "Menüyü yine siteden al" düğmesiyle aynı söz) */
  geri: 'Menüyü yine siteden al',
  /** Eskiden "Panele geçiş": bölüm başlığı */
  baslik: 'Menüyü panelden alma',
} as const;
