/**
 * Gün sonundan sonra yazarkasa fişinin fotoğrafı (GF1, 1 Aralık 2026): kasa sunucusu (server/sync/gun-fotografi.ts) ile
 * arayüzün (src/pages/cash/DayClosePhoto.tsx) ortak metinleri, türleri ve küçültme kuralı. Sözleşme Asil yönetim
 * panelinin docs/ASILPOS.md › "Kasanın gün sonu fotoğrafı"; kasada docs/03-ENTEGRASYON.md §4.12.
 */

/** Sahibin ipucu (30 Kasım 2026, 23:00): fotoğraf WhatsApp Web'den masaüstüne alınır ya da telefondan panele eklenir */
export const FOTO_IPUCU = "Fotoğrafı WhatsApp Web'den masaüstüne indirip buradan ekleyebilir ya da telefonunuzdan Asil yönetim panelinden ekleyebilirsiniz.";

/** Fişin türü: Marina'da Pavo'nun gün sonu fişi, Tuzla'da Beko'nun Z raporu (Z no fotoğraftan okunur) */
export type FotoFisi = 'pavo' | 'beko' | 'genel';

export const FOTO_FISI: Record<FotoFisi, { baslik: string; metin: string }> = {
  pavo: { baslik: 'Pavo gün sonu fişinin fotoğrafı', metin: `Pavo gün sonu fişinin fotoğrafını ekleyin. ${FOTO_IPUCU}` },
  beko: { baslik: 'Beko Z raporunun fotoğrafı', metin: `Beko Z raporunun fotoğrafını ekleyin; Z no fotoğraftan okunur. ${FOTO_IPUCU}` },
  genel: { baslik: 'Yazarkasa gün sonu fişinin fotoğrafı', metin: `Yazarkasanın gün sonu fişinin fotoğrafını ekleyin. ${FOTO_IPUCU}` },
};

/**
 * Hangi fiş: önce kasanın kendi yazarkasa ayarı (Token kablolu ya da TokenX Beko → Beko, Pavo → Pavo); ayar yoksa
 * panelin durum yanıtı (`beko`, `etiket`)
 */
export function fotoFisi(device: 'token' | 'pavo' | null, panel?: { beko?: boolean | null; etiket?: string | null } | null): FotoFisi {
  if (device === 'token') return 'beko';
  if (device === 'pavo') return 'pavo';
  if (panel?.beko === true || /beko/i.test(panel?.etiket ?? '')) return 'beko';
  if (/pavo/i.test(panel?.etiket ?? '')) return 'pavo';
  return 'genel';
}

export const FOTO_METIN = {
  eskiPanel: 'Asil yönetim paneli henüz güncel değil; fotoğrafı telefondan Asil yönetim panelinden ekleyin',
  internetYok: 'İnternet yok; fotoğrafı sonra telefondan ekleyebilirsiniz',
  mesgul: 'Asil yönetim paneli bu günün fotoğrafını şu an kaydediyor; birkaç saniye sonra yeniden deneyin',
  gunYok: 'Gün sonu Asil yönetim paneline henüz ulaşmadı; birkaç dakika sonra yeniden deneyin',
  gunGidiyor: 'Gün sonu Asil yönetim paneline gidiyor; ulaşınca fotoğraf eklenebilir',
  gunSayilmiyor: 'Asil yönetim paneli bu günü AsilPOS günü saymıyor; fotoğrafı telefondan Asil yönetim panelinden ekleyin',
  sinir: 'Bu gün için fotoğraf sınırı doldu',
  bolumDolu: 'Bu gün için fotoğraf sınırı doldu; yanlış fotoğraf varsa yönetici Asil yönetim panelinden siler',
  gunlukSinir: 'Bu gün için fotoğraf sınırı doldu; gerekirse fotoğrafı telefondan Asil yönetim panelinden ekleyin',
  hiz: 'Kısa sürede çok fotoğraf gönderildi; 10 dakika sonra yeniden deneyin',
  buyuk: 'Fotoğraf çok büyük ya da okunamadı; başka bir fotoğraf seçin',
  kucuk: 'Fotoğraf çok küçük; fişin daha net, daha büyük bir fotoğrafını seçin',
  tur: 'Yalnız JPG, PNG ya da WebP fotoğraf eklenir',
  gunDisi: 'Fotoğraf yalnız son 14 günün gün sonuna eklenir; gerekirse Asil yönetim panelinden ekleyin',
  raporElle: "Bu günün kasa raporu Asil yönetim panelinde elle girildi; fotoğrafı panelden raporun Düzenle'sinden ekleyin",
  reddedildi: 'Asil yönetim paneli fotoğrafı kabul etmedi',
  kaldirildi:
    'Bu fotoğraf daha önce gönderilmiş ve Asil yönetim panelinde rapordan kaldırılmış. Yeniden eklemek için başka bir fotoğraf seçin ya da telefonunuzdan Asil yönetim panelinden ekleyin',
  depo: 'Asil yönetim panelinde fotoğraf şu an eklenemiyor; fotoğrafı telefondan Asil yönetim panelinden ekleyin',
  gecici: 'Asil yönetim paneli şu an yanıt vermiyor; birkaç dakika sonra yeniden deneyin',
  zamanAsimi: 'Asil yönetim paneli zamanında yanıt vermedi; yeniden deneyin (aynı fotoğraf iki kez kaydedilmez)',
} as const;

export type FotoKod = 'kaldirildi' | 'eski_panel' | 'internet_yok' | 'mesgul' | 'gun_yok' | 'sinir' | 'buyuk' | 'gun_disi' | 'rapor_elle' | 'reddedildi' | 'hiz' | 'gecici' | 'anahtar' | 'sube' | 'depo';

/** `POST /api/sync/lafmaliyet/gun/:dayId/fotograf` yanıtı */
export type FotoSonucu =
  | { ok: true; var: number | null; durum: 'bagli' | 'bekliyor' | null; yeni: boolean }
  /** `yeniden`: aynı fotoğraf sonra yeniden gönderilebilir (aynı istek kimliğiyle); false ise başka fotoğraf ya da telefon */
  | { ok: false; kod: FotoKod; mesaj: string; yeniden: boolean };

export type FotoDurumKodu = 'acik' | 'gun_yok' | 'gun_disi' | 'rapor_elle' | 'eski_panel' | 'internet_yok' | 'kapali' | 'hata';

/** `GET /api/sync/lafmaliyet/gun/:dayId/fotograf` yanıtı */
export interface FotoDurumu {
  /** `kapali`: bağlantı yok, şube yok, eğitim günü ya da panelde fotoğraf deposu yok; kart görünmez */
  durum: FotoDurumKodu;
  /** Panel fotoğraf istiyor mu (eklenmedi ya da okunamadı) */
  istenir: boolean;
  /** Günün yazarkasa bölümündeki fotoğraf sayısı (telefondan eklenenler dahil) */
  var: number;
  /** Panelin fotoğrafa verdiği ad ("Pavo gün sonu fişi", "Beko yazarkasa Z raporu"); bilinmiyorsa null */
  etiket: string | null;
  /** Şubenin yazarkasası Beko mu (panelden); bilinmiyorsa null */
  beko: boolean | null;
  /** Kasadan bugün daha kaç fotoğraf kabul edilir; bilinmiyorsa null */
  kalan: number | null;
  /** Günün gün sonu panele ulaştı mı (kasanın kaydı) */
  gonderildi: boolean;
  mesaj: string | null;
}

/**
 * Tarayıcının küçültmesi: panelin telefondaki küçültmesiyle aynı (panel `src/lib/photo-compress.ts` › `PHOTO_COMPRESS`):
 * uzun kenar en çok 2576 px, en çok ~3,7 megapiksel, JPEG 0,7; ~1,8 MB'ı aşarsa sırayla daha düşük kalite ve ölçü
 */
export const FOTO_KUCULT = { maxEdge: 2576, maxPixels: 3_700_000, quality: 0.7, maxBytes: 1_800_000 } as const;
export const FOTO_KUCULT_ADIMLARI = [
  { quality: 0.6, scale: 1 },
  { quality: 0.5, scale: 1 },
  { quality: 0.5, scale: 0.8 },
  { quality: 0.5, scale: 0.64 },
] as const;
/** Panelin ölçü kuralı: kısa kenar en az 200 px, uzun kenar en çok 4096 px */
export const FOTO_KISA_KENAR_MIN = 200;
/** Panelin görsel sınırı (2 MB) */
export const FOTO_MAX_BAYT = 2 * 1024 * 1024;
export const FOTO_TURLERI = 'image/jpeg,image/png,image/webp';

/** En uzun kenarı `max`'ı, alanı `maxPixels`'ı aşmayacak boyut; oran korunur, küçük görsel büyütülmez */
export function fitWithin(width: number, height: number, max: number, maxPixels = Infinity): { width: number; height: number } {
  const k = Math.min(1, max / Math.max(width, height), Math.sqrt(maxPixels / (width * height)));
  if (!(k < 1)) return { width: Math.max(1, Math.round(width)), height: Math.max(1, Math.round(height)) };
  return { width: Math.max(1, Math.round(width * k)), height: Math.max(1, Math.round(height * k)) };
}
