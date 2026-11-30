/**
 * Kasa bilgisayarı modu (28 Kasım 2026, sahibin isteği: "PC'yi doğrudan AsilPOS sürümüne geçir; ana masaüstü ekranını
 * AsilPOS için düzenle, sistemi güzelleştir, estetikleştir, hızlandır"). Kurulan Windows bilgisayarı tek anahtarla bir kasa
 * bilgisayarı gibi görünür ve davranır; her öğe ayrı açılıp kapanır ve geri alınır (docs/05-KASA-BILGISAYARI.md §10).
 *
 * Liste SABİTTİR: Windows'a yalnız buradaki öğeler uygulanır, sunucudan serbest komut ya da yol gitmez. Aynı adlar aynı
 * sırayla scripts/kasa/windows/kurulum/kasa-bilgisayari.ps1'deki `$MAKINE` ve `$KULLANICI` listelerinde, bekçinin
 * bilgisayar-modu.mjs'inde ve kasa bekçisinin kasa-yazici.ps1'indeki `$KullaniciOgeleri`'nde geçer
 * (tests/kasa-bilgisayari.test.ts dördünü karşılaştırır).
 *
 * İki bölüm: makine ayarlarını sunucu bekçisi (SYSTEM) uygular, kullanıcı ayarlarını kasa bekçisi (oturumdaki kullanıcı).
 */
export const MAKINE_OGELERI = ['guc', 'ag', 'etkinSaatler', 'kenarKaydirma', 'kilitEkrani'] as const;
export const KULLANICI_OGELERI = ['duvarKagidi', 'ekranKoruyucu', 'baslangicGecikmesi', 'bildirimler', 'dokunmatikKlavye', 'hoparlor'] as const;
export const KASA_BILGISAYARI_OGELERI = [...MAKINE_OGELERI, ...KULLANICI_OGELERI] as const;

export type MakineOgesi = (typeof MAKINE_OGELERI)[number];
export type KullaniciOgesi = (typeof KULLANICI_OGELERI)[number];
export type KasaBilgisayariOgesi = (typeof KASA_BILGISAYARI_OGELERI)[number];
export type KasaBilgisayariBolumu = 'makine' | 'kullanici';

export const isKasaBilgisayariOgesi = (v: unknown): v is KasaBilgisayariOgesi => typeof v === 'string' && (KASA_BILGISAYARI_OGELERI as readonly string[]).includes(v);
export const bolumOf = (o: KasaBilgisayariOgesi): KasaBilgisayariBolumu => ((MAKINE_OGELERI as readonly string[]).includes(o) ? 'makine' : 'kullanici');

/**
 * Varsayılanı KAPALI öğeler (öteki öğeler varsayılan açık): yalnız Yönetim'de açıkça seçilince uygulanır. Uyarı sesleri
 * (30 Kasım 2026): modu açık olan canlı kasada güncellemeyle Windows'un ses çıkışı kendiliğinden değişmesin; yeni
 * kurulumun işaretiyle mod açık başlasa da kapalı kalır. Betik de `-Ogeler` verilmezse bunları uygulamaz
 */
export const VARSAYILAN_KAPALI_OGELER: readonly KasaBilgisayariOgesi[] = ['hoparlor'];
export const ogeVarsayilani = (o: KasaBilgisayariOgesi) => !VARSAYILAN_KAPALI_OGELER.includes(o);

/** Yönetim kartındaki ad ve tek satırlık açıklama (Türkçe, sade; başlıkta sonda nokta yok) */
export const KASA_BILGISAYARI_ETIKET: Record<KasaBilgisayariOgesi, { ad: string; aciklama: string }> = {
  guc: {
    ad: 'Güç planı: AsilPOS Kasa',
    aciklama: 'Prizdeyken ekran, uyku, hazırda bekletme ve disk kapanmaz; USB uykuya geçmez, kapak kapanınca bir şey olmaz, uyanınca parola sorulmaz',
  },
  ag: { ad: 'Ağ kartı uyumaz', aciklama: 'Windows ağ kartını kapatıp tablet ve yazarkasa bağlantısını koparmaz; bilgisayar yeniden açılınca tam geçerli olur' },
  etkinSaatler: { ad: 'Windows Update çalışma saatleri', aciklama: 'Kafe açıkken güncelleme için yeniden başlatmaz: 07:00 ile kapanış saatinden bir saat sonrası arası (kapanış saati yoksa 01:00)' },
  kenarKaydirma: { ad: 'Kenardan kaydırma kapalı', aciklama: 'Dokunmatik ekranın kenarından kaydırınca Windows menüleri açılmaz' },
  kilitEkrani: { ad: 'Kilit ekranı AsilPOS', aciklama: 'Kilit ekranında AsilPOS görseli; Windows Home sürümünde ayarlanamayabilir' },
  duvarKagidi: { ad: 'AsilPOS duvar kâğıdı', aciklama: 'Masaüstünde AsilPOS simgesi ve şubenin adı; ekranın çözünürlüğünde bu bilgisayarda çizilir' },
  ekranKoruyucu: { ad: 'Ekran koruyucu kapalı', aciklama: 'Kasa boşta beklerken ekran koruyucu açılmaz' },
  baslangicGecikmesi: { ad: 'Açılışta bekleme yok', aciklama: 'Oturum açılınca Windows başlangıç programlarını bekletmez; kasa ekranı daha erken açılır' },
  bildirimler: { ad: 'Windows bildirimleri kapalı', aciklama: 'Köşedeki bildirimler ve güncellemeden sonraki tam ekran tanıtım kasanın önüne çıkmaz' },
  dokunmatikKlavye: { ad: 'Dokunmatik klavye', aciklama: 'Fiziksel klavye takılı değilken yazı alanına dokununca ekran klavyesi açılır' },
  hoparlor: {
    ad: 'Uyarı sesleri yalnız bu bilgisayarın hoparlöründen',
    aciklama: 'Yeni sipariş ve zil sesleri müşteri ekranından ya da kulaklıktan çıkmaz: Windows’un varsayılan ses çıkışı dakikada bir denetlenir, bilgisayarın kendi hoparlörüne alınır',
  },
};

/**
 * Windows Update'in etkin saatleri (bu saatlerde güncelleme için yeniden başlatmaz). Başlangıç 07:00; bitiş kapanış
 * saatinden (Yönetim › Ayarlar › Kapanış saati) bir saat sonra, saate yuvarlanarak (23:30 kapanış → 01:00). Kapanış saati
 * yoksa 07:00 ile 01:00 arası (kasa hazırlığının bugünkü değeri). Windows en çok 18 saat kabul eder: aralık uzarsa
 * başlangıç ileri kayar
 */
export function etkinSaatler(closingTime: string | null | undefined): { bas: number; bit: number } {
  const m = /^(\d{2}):(\d{2})$/.exec(closingTime ?? '');
  if (!m) return { bas: 7, bit: 1 };
  const h = Number(m[1]);
  const dk = Number(m[2]);
  if (h > 23 || dk > 59) return { bas: 7, bit: 1 };
  const bit = (h + (dk > 0 ? 1 : 0) + 1) % 24;
  let bas = 7;
  const aralik = (bit - bas + 24) % 24;
  if (aralik === 0 || aralik > 18) bas = (bit - 18 + 24) % 24;
  return { bas, bit };
}

/** Bildirilen öğe durumu (betiğin durum dosyası): uygulandı, uygulanamadı, kapalı (uygulanmadı ya da geri alındı), geri alınamadı */
export const OGE_DURUMLARI = ['uygulandi', 'uygulanamadi', 'kapali', 'geri-alinamadi'] as const;
export type OgeDurumu = (typeof OGE_DURUMLARI)[number];

/** Kartta görünen durum: bildirilenle istenenin karşılaştırması ("bekliyor": bekçi henüz uygulamadı ya da geri almadı) */
export type OgeGorunumu = 'uygulandi' | 'bekliyor' | 'uygulanamadi' | 'kapali' | 'geri-alinamadi';

export interface KasaBilgisayariOgeView {
  id: KasaBilgisayariOgesi;
  bolum: KasaBilgisayariBolumu;
  ad: string;
  aciklama: string;
  /** Yönetimde öğenin anahtarı (ana anahtar kapalıyken de saklanır) */
  istenen: boolean;
  durum: OgeGorunumu;
  neden: string | null;
  /** Son uygulama ya da geri alma anı (ISO) */
  at: string | null;
}

export interface KasaBilgisayariView {
  /** Windows kurulumu (bekçi) mu: değilse kart görünmez, yazma 409 */
  destek: boolean;
  acik: boolean;
  ogeler: KasaBilgisayariOgeView[];
  /** Mod yeni kurulumla açık başladıysa anı (ms); var olan kurulumda null */
  yeniKurulum: number | null;
  /** Son değişikliğin anı (ms; bekçilere giden isteğin numarası); hiç değişmediyse null */
  degisti: number | null;
  /** Kasa programının son açılışı (kasa bekçisi günlükten bildirir): süre ms ve an */
  sonAcilis: { ms: number; at: number } | null;
}
