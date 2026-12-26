import { addDays, businessDayStartMs } from './time';

/**
 * Raporlar › Karşılaştır: kıyas döneminin tarihleri, bugünü içeren dönemde "aynı saate kadar" kesimi ve fark yüzdesi.
 * Rakamlar iki dönemde de sunucunun aynı rapor fonksiyonundan gelir (server/services/rapor-kiyas.ts); ekran ve CSV hazır
 * satırları yazar, hesap yapmaz. Seçimsiz ekranın kendiliğinden kıyası (server/services/reports.ts `comparison`) ayrıdır,
 * değişmez
 */

/** Geçen haftanın aynı günü, önceki dönem, geçen yıl */
export const KIYAS_MODLARI = ['hafta', 'onceki', 'yil'] as const;
export type KiyasModu = (typeof KIYAS_MODLARI)[number];

/** Kıyaslanabilen raporlar: sekmeler, "İptal ve indirim"de listeler (panele aktarılan dosya kıyaslanmaz) */
export const KIYAS_RAPORLARI = ['ciro', 'urunler', 'saatlik', 'hazirlama', 'adisyon', 'platformlar', 'iptal', 'ikram', 'indirim', 'iade', 'happy', 'personel'] as const;
export type KiyasRaporu = (typeof KIYAS_RAPORLARI)[number];

/** CSV'sine kıyas sütunları eklenen türler: kayıt listelerinin (adisyon, iptal, ikram, indirim) satırı kıyaslanmaz */
export const KIYAS_CSV = ['urunler', 'saatlik', 'platformlar'] as const;
export type KiyasCsv = (typeof KIYAS_CSV)[number];

/** Yazıldığı an tutulmayan kayıtlar (ikram, ödenmez, zayi, indirim): "aynı saate kadar" ayrılamaz, kıyas gününün tamamı sayılır */
export const KIYAS_TUM_GUN: readonly KiyasRaporu[] = ['ikram', 'indirim'];

export interface KiyasAraligi {
  from: string;
  to: string;
}

export interface KiyasSatiri {
  key: string;
  /** Verideki ad (ürün, ödeme türü, kişi, "10:00"); sabit satırlarda boş, ekran anahtarından yazar */
  ad: string;
  boy?: string;
  /** Ürünün kategorisi */
  grup?: string;
  /** Saatlik: gün 24 saati aştı, ertesi günün saati */
  ertesi?: true;
  birim: 'para' | 'sayi' | 'sure';
  donem: number | null;
  /** Kıyas döneminde bilinmiyorsa null ("veri yok"); sıfır, gerçekten sıfırdır */
  kiyas: number | null;
  /** Fark yüzdesi: kıyas sıfırsa ya da iki dönemden birinin rakamı eksikse null */
  yuzde: number | null;
  donemAdet?: number;
  kiyasAdet?: number | null;
  /** Brüt kâr: yalnız maliyet yetkisine. `eksik`: iki dönemden birinde bir ekin maliyeti 0 sayıldı */
  kar?: { donem: number | null; kiyas: number | null; yuzde: number | null; eksik?: true };
}

export interface KiyasYaniti {
  rapor: KiyasRaporu;
  mod: KiyasModu;
  donem: KiyasAraligi;
  kiyas: KiyasAraligi;
  /** Rakamların okunduğu an */
  saat: number;
  /** Dönem bugünü içeriyorsa kıyas dönemi bu ana kadar sayıldı; yoksa null */
  kesim: number | null;
  /** Dönem bugünü içeriyor ama raporun kayıtlarının saati yok (KIYAS_TUM_GUN): kıyas gününün bütün kayıtları sayıldı */
  tumGun?: true;
  /** `yok`: kıyas döneminde kayıt yok; `eksik`: iki dönemden birinin bazı günlerinde bu raporun ayrıntısı yok */
  durum: 'var' | 'yok' | 'eksik';
  /** Satış saatleri bilinmediği için kesimli kıyasa giremeyen gün (AsilPOS öncesi) */
  saatsizGun?: string;
  bolumler: Record<string, { satirlar: KiyasSatiri[]; toplam?: KiyasSatiri }>;
}

/** Fark yüzdesi, bir ondalık; önceki rakam sıfırsa yüzde yoktur. Raporların bütün fark yüzdeleri buradan */
export const farkYuzde = (cur: number, prev: number): number | null => (prev > 0 ? Math.round(((cur - prev) / prev) * 1000) / 10 + 0 : null);

const gunSayisi = (from: string, to: string) => Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000) + 1;
/** Kıyaslanan en uzun dönem (gün): iki dönem de okunur, okuma sürerken kasa bekler. Aşanı ekran kapatır, sunucu 422 verir */
export const KIYAS_EN_COK_GUN = 92;
export const kiyasUzun = (r: KiyasAraligi) => gunSayisi(r.from, r.to) > KIYAS_EN_COK_GUN;
/** Bugünden sonrası boştur: ileriye uzanan dönem bugüne kadar kıyaslanır */
const sonGun = (r: KiyasAraligi, today: string) => (r.from <= today && r.to > today ? today : r.to);

function hesapla(r: KiyasAraligi, mod: KiyasModu, today: string): KiyasAraligi & { denk: boolean } {
  const to = sonGun(r, today);
  const gun = gunSayisi(r.from, to);
  const geri = (n: number) => ({ from: addDays(r.from, -n), to: addDays(to, -n), denk: true });
  if (mod === 'hafta') return geri(Math.ceil(gun / 7) * 7);
  if (mod === 'yil') {
    const once = (d: string, artik: string) => `${Number(d.slice(0, 4)) - 1}${d.endsWith('-02-29') ? artik : d.slice(4)}`;
    // 29 Şubat'ın karşılığı 28 Şubat; dönem 29 Şubat'ta başlıyorsa 1 Mart'tan (dönemde olmayan gün kıyasa girmesin)
    return { from: once(r.from, gun > 1 ? '-03-01' : '-02-28'), to: once(to, '-02-28'), denk: gun === 1 || !to.endsWith('-02-29') };
  }
  if (gun > 1 && r.from.endsWith('-01') && r.from.slice(0, 7) === to.slice(0, 7)) {
    const [y, m] = r.from.split('-').map(Number);
    const from = new Date(Date.UTC(y!, m! - 2, 1)).toISOString().slice(0, 10);
    const ayGunu = new Date(Date.UTC(y!, m! - 1, 0)).getUTCDate();
    return { from, to: addDays(from, Math.min(gun, ayGunu) - 1), denk: gun <= ayGunu };
  }
  // Pazartesiden başlayan hafta geçen haftayla (hemen önceki altı gün salıdan başlardı)
  const pazartesi = new Date(`${r.from}T00:00:00Z`).getUTCDay() === 1;
  return geri(gun > 1 && gun <= 7 && pazartesi ? 7 : gun);
}

/**
 * Kıyas döneminin iş günleri. Geçen haftanın aynı günü: dönemi aşan en az tam hafta kadar geri. Önceki dönem: hemen önceki
 * aynı uzunluk; pazartesiden başlayan haftada geçen hafta, ayın 1'inden başlayan dönemde önceki ayın aynı günleri. Geçen
 * yıl: aynı takvim günleri
 */
export function kiyasAraligi(r: KiyasAraligi, mod: KiyasModu, today: string): KiyasAraligi {
  const { from, to } = hesapla(r, mod, today);
  return { from, to };
}

/**
 * Bugünü içeren dönemde kıyas döneminin sayılacağı son an: son gününün aynı saati, iş gününün başından (05:00) geçen
 * süreyle. Bugün bitmediyse yarım gün bütün günle kıyaslanmaz. Biten dönemde ve bugünün kıyas döneminde karşılığı yoksa
 * (30 Mart; Şubat 28 gün) kesim yok
 */
export function kiyasKesimi(r: KiyasAraligi, mod: KiyasModu, today: string, nowMs: number): number | null {
  const to = sonGun(r, today);
  const k = hesapla(r, mod, today);
  return to === today && k.denk ? businessDayStartMs(k.to) + (nowMs - businessDayStartMs(to)) : null;
}
