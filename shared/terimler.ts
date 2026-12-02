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
 * Asil yönetim panelinin sözlüğüyle (lafmaliyet `src/lib/terimler.ts`) AYNI olan satırlar: metin panelinkiyle harfi
 * harfine eşittir (`tests/terimler.test.ts` panelin metninin kopyasıyla karşılaştırır).
 */
export const PANELLE_AYNI = ['geçiş dönemi', 'geçiş raporu', 'engel', 'kör sayım', 'devir'] as const satisfies readonly TerimAdi[];

/** Terimin tanımı; bilinmeyen kimlik null (ekran açıklamasız düz metin gösterir) */
export function terimTanimi(ad: string): TerimTanimi | null {
  return Object.hasOwn(TERIMLER, ad) ? TERIMLER[ad as TerimAdi] : null;
}

/** Bölüme göre sıralı liste (Yardım sayfasının "Terimler" bölümü) */
export function terimlerBolumlu(): { bolum: TerimBolumu; terimler: { id: TerimAdi; tanim: TerimTanimi }[] }[] {
  return TERIM_BOLUMLERI.map((bolum) => ({
    bolum,
    terimler: (Object.keys(TERIMLER) as TerimAdi[]).filter((id) => TERIMLER[id].bolum === bolum).map((id) => ({ id, tanim: TERIMLER[id] as TerimTanimi })),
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
