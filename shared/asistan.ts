/**
 * Kasa Asistanı (ElevenLabs ajanı; docs/ASISTAN-SES.md): AsilPOS Uzaktan ile Uzaktan yönetim ekranının ortak sözleşmesi.
 * Saf: düğüm modülü yok, değer yok; bulut (api/_asistan.ts) ve ekran (src/pages/kontrol/AsistanKarti.tsx) aynı adları ve
 * sınırları okur.
 *
 * Asistan varsayılan olarak kapalıdır ve ortam değişkenleri tam değilken açılamaz (anahtarsız kapalı ve zararsız): oturum
 * ucu "kapalı" der ve ElevenLabs'e istek gitmez, araç ve webhook uçları 403/401 döner, kart "Ortam hazır değil" der.
 */

/**
 * Asistanın ortam değişkenleri (adları; değerleri hiçbir yanıta girmez). Kart yalnız var/yok gösterir. Gizli değerlerin en
 * kısa boyu `ORTAM_EN_KISA`'da: daha kısası "yok" sayılır
 */
export const ASISTAN_ORTAM = ['ELEVENLABS_API_KEY', 'ELEVENLABS_POS_AGENT_ID', 'AGENT_TOOL_SECRET', 'AGENT_SESSION_SECRET', 'ELEVENLABS_WEBHOOK_SECRET'] as const;
export type AsistanOrtamAdi = (typeof ASISTAN_ORTAM)[number];

/** Ortam değişkeninin "var" sayıldığı en kısa boy */
export const ORTAM_EN_KISA: Record<AsistanOrtamAdi, number> = {
  ELEVENLABS_API_KEY: 20,
  ELEVENLABS_POS_AGENT_ID: 8,
  AGENT_TOOL_SECRET: 32,
  AGENT_SESSION_SECRET: 32,
  ELEVENLABS_WEBHOOK_SECRET: 16,
};

/** Kartın ortam satırları: kısa açıklama (değer asla) */
export const ORTAM_ETIKET: Record<AsistanOrtamAdi, string> = {
  ELEVENLABS_API_KEY: 'ElevenLabs anahtarı',
  ELEVENLABS_POS_AGENT_ID: 'Ajan kimliği',
  AGENT_TOOL_SECRET: 'Araç gizli değeri',
  AGENT_SESSION_SECRET: 'Oturum imza anahtarı',
  ELEVENLABS_WEBHOOK_SECRET: 'Görüşme kaydı gizli değeri',
};

/** Kişi başı günlük görüşme sınırının seçenekleri ve varsayılanı */
export const GUNLUK_SINIR_SECENEKLERI = [3, 5, 10, 20, 50] as const;
export const GUNLUK_SINIR_EN_COK = 100;

/** Asistanın ayarı (Redis'te; yalnız sahip değiştirir) */
export interface AsistanAyari {
  /** Asistan açık mı (varsayılan kapalı) */
  acik: boolean;
  /** Deneme modu: yalnız sahip kullanır (varsayılan açık) */
  deneme: boolean;
  /** Kişi başı günlük görüşme sınırı */
  gunlukSinir: number;
  /** Deneme modunda asistanın okuyabildiği tek şube (dükkân kimliği); null: bütün şubeler */
  denemeSubesi: string | null;
}

export const ASISTAN_VARSAYILAN: AsistanAyari = { acik: false, deneme: true, gunlukSinir: 10, denemeSubesi: null };

/** GET/POST asistan-ses/ayar yanıtı */
export interface AsistanAyarYaniti {
  /** Örnek görünüm (kafe bağlanmadı): değişiklik yok */
  demo: boolean;
  /** Ortam değişkenlerinin hepsi var ve yeterince uzun mu */
  hazir: boolean;
  /** Ortam değişkeni → var mı (değer asla) */
  ortam: Record<AsistanOrtamAdi, boolean>;
  ayar: AsistanAyari;
}

/** Ayar değişikliği (yalnız gönderilen alan değişir) */
export type AsistanAyarIstegi = Partial<AsistanAyari>;

export const ASISTAN_AYAR_YOLU = '/asistan-ses/ayar';

/**
 * Görüşme geçmişi (`GET asistan-ses/gecmis`, yalnız sahip; KEL-3): ElevenLabs'in görüşme sonu bildiriminden saklanan özet.
 * AsilPOS döküm ve ses saklamaz (döküm ElevenLabs hesabının görüşme geçmişinde, ElevenLabs'in saklama süresince kalır);
 * kimin sorduğu bu listede gösterilmez: görüşme özeti üyeyi yazmaz. Üyenin e-postası asistan günlüğünde (son 500 araç
 * çağrısı; listenin süresi her çağrıda yeniden 30 gün olur, satır başına süre yok) ve oturum kaydında 2 saat durur
 * (api/_asistan.ts başındaki Redis listesi). Kayıt 30 gün durur. Son `GECMIS_GOSTERILEN` görüşme, en yenisi önce
 */
export interface AsistanGorusmesi {
  /** Bildirimin geldiği an (ms) */
  at: number;
  /** Görüşmenin başladığı an (ms); ElevenLabs söylemediyse null */
  baslangic: number | null;
  sureSn: number | null;
  /**
   * Okunan raporlar: ajanın çağırdığı rapor araçlarının sayısı ve adları (ekran araçları ve raporu getirmeyen çağrı
   * sayılmaz). 0.50.0'dan önce yazılan kayıtta (en çok 30 gün) hata ile dönen rapor çağrısı da sayılmış olabilir
   */
  aracSayisi: number;
  aracAdlari: string[];
  /** Görüşme hata ile bittiyse kısa neden */
  hata: string | null;
  kanal: 'sesli' | 'yazili' | null;
  /** ElevenLabs'in görüşme özeti (kırpılmış; gizli dizeler "[gizli]") */
  ozet: string | null;
}

/** GET asistan-ses/gecmis yanıtı */
export interface AsistanGecmisYaniti {
  demo: boolean;
  hazir: boolean;
  gorusmeler: AsistanGorusmesi[];
}

export const GECMIS_GOSTERILEN = 20;
export const ASISTAN_GECMIS_YOLU = '/asistan-ses/gecmis';

// ─── Kasa asistanının kurulumu (yalnız sahip; api/_asistan-kurulum.ts) ───────

/** GET: durum; POST: önizlemesi onaylanan kurulumu yapar */
export const KASA_KURULUM_YOLU = '/asistan-ses/kasa-kurulum';
/** POST: kuru çalıştırma, hiçbir şey yazmaz */
export const KASA_KURULUM_ONIZLE_YOLU = '/asistan-ses/kasa-kurulum/onizle';

/** Ajanın yönetilen ayarları (ekranda `asistanKurulum.ayar.<kod>`) */
export const KASA_AYAR_KODLARI = [
  'giris',
  'izinler',
  'istem',
  'araclar',
  'ekler',
  'olaylar',
  'temel',
  'sesKaydi',
  'saklama',
  'sure',
  'sinir',
  'esZamanli',
  'realtime',
  'model',
  'dusunme',
  'yedek',
  'ses',
  'konusanSes',
  'dinleme',
  'sira',
  'bekleme',
  'sabir',
  'erken',
  'arkaPlan',
  'ingilizce',
] as const;
export type KasaAyarKodu = (typeof KASA_AYAR_KODLARI)[number];
export type KasaAyarDegeri = string | number | boolean | null;

/** Önizlemenin bir satırı: ayar neydi, ne olacak. `eski` null: ajanda yoktu; `yeni` null: değeri ekranda yazılmaz (istem) */
export interface KasaAyarDegisikligi {
  kod: KasaAyarKodu;
  eski: KasaAyarDegeri;
  yeni: KasaAyarDegeri;
}

/** Kurulumun önizlemesi (kuru çalıştırma): ne oluşacak, hangi ayar neye dönecek, anahtar yazabiliyor mu */
export interface KasaKurulumPlani {
  /** `yeni`: ayrı ajan oluşur; `var`: kurulu ajan; `bulundu`: yarıda kalan kurulumun ajanı; `ortam`: Vercel'e girilen boş ajan */
  ajan: 'yeni' | 'var' | 'bulundu' | 'ortam';
  ajanAdi: string;
  /** Daha önce kurulan ajan ElevenLabs'te bulunamadı (silinmiş): kopyasına ve eski araçlara dokunulmaz, kasa başka ajana geçer */
  oncekiYok: boolean;
  /** Vercel'deki ajan kimliği bu işe uygun değil (boş değil, başka bir kurulumun ya da bulunamadı): ona dokunulmaz */
  ortamAtlandi: boolean;
  yeniAraclar: number;
  degisenAraclar: number;
  ayniAraclar: number;
  ayarlar: KasaAyarDegisikligi[];
  /** ElevenLabs anahtarının ajan yazma izni (yan etkisiz yoklama) */
  izin: 'var' | 'yok' | 'bilinmiyor';
  /** Onaylanacak bir şey var mı; `ayarlar` boş ve araçlar aynıysa ajana yazılmaz, yalnız kurulum kaydı yenilenir */
  degisiklikVar: boolean;
  /** Önizlemenin özeti: kurulum yalnız bununla ve plan hâlâ aynıysa yapılır */
  onay: string;
}

/** GET asistan-ses/kasa-kurulum yanıtı (ajan kimliği ve anahtar hiçbir yanıtta yok) */
export interface KasaKurulumDurumu {
  demo: boolean;
  /** ELEVENLABS_API_KEY var mı (Uzaktan'ın asistanının öbür değerleri gerekmez) */
  anahtar: boolean;
  /** Vercel önizleme dağıtımı: canlı hesaba oradan yazılmaz */
  onizlemeDagitimi: boolean;
  /** Kasa asistanı kullanılabiliyor mu (kuruldu ve güvenlik ayarları geri okundu) */
  etkin: boolean;
  /** Ajan bu sürümün ayarlarıyla mı kuruldu */
  guncel: boolean;
  /** Sesli görüşme açılabilir mi: ElevenLabs'in günlük ve süre sınırları geri okunup tuttu */
  ses: boolean;
  /** Kurulum başladı ama etkinleşmedi */
  yarim: boolean;
  at: number | null;
}

/** POST asistan-ses/kasa-kurulum yanıtı */
export interface KasaKurulumSonucu extends KasaKurulumDurumu {
  /** Yazıldığı hâlde geri okununca tutmayan ayarlar */
  tutmayan: KasaAyarKodu[];
}
