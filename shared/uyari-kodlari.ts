import { cevir, type Degerler, type Dil, type DilAnahtari, sozlukteVar } from './dil/index.js';

/**
 * Uyarı kodları (28 Aralık 2026): kişinin kendi düzeltemediği ya da sonucu belirsiz olan uyarının kısa adı. Kod nedeni
 * söyler (`K-301`), hata kaydının satır numarası o olayı (`kayıt 4839`). `K` kasa, `U` AsilPOS Uzaktan; Asil yönetim
 * panelinin kodları (`P-101`) panelin kendi listesindedir, kasa yalnız biçimine bakıp olduğu gibi gösterir.
 *
 * Metinler sözlükte: `uyariKod.K301.baslik` (en çok 60 harf; "Kopyala"nın ve belgenin sabit başlığı), `.neden`, `.yap` ve
 * `.metin` (bildirimin cümlesi, kodsuz; sona `kodEki` eklenir). Belge: `docs/UYARILAR.md` (`npm run uyari:belge`).
 *
 * Kurallar (tests/uyari-kodlari.test.ts): verilmiş kod silinmez, başka anlama verilmez; kullanılmayan `emekli: true` olur,
 * numarası boş kalır. `teknik` tarayıcıya da gider: adres, anahtar adı ve değeri, kişi adı yazılmaz. Kod kasanın kararına
 * girmez (yeniden deneme, kuyruk, oturum duruma ve `error`/`code`a bakar); yalnız gösterilir.
 */
export type UyariDuzeyi = 'bilgi' | 'uyari' | 'hata' | 'dur';

export interface UyariKodu {
  duzey: UyariDuzeyi;
  /** Kime gösterilir: `personel` herkese (müşteri ekranları hariç), `yonetici` müdür ve patrona */
  kim: 'personel' | 'yonetici';
  /** Geliştiriciye tek cümle */
  teknik: string;
  /** Hata kaydına yazılır mı; `dusebilir`: kayıt dosyasının kendisi yazılamıyorsa satır da yazılamaz */
  hataKaydi: 'evet' | 'dusebilir' | 'hayir';
  /** Artık kullanılmıyor; numarası başka anlama verilmez */
  emekli?: boolean;
}

export const UYARI_KODLARI = {
  'K-101': { duzey: 'hata', kim: 'personel', hataKaydi: 'dusebilir', teknik: 'SQLITE_FULL ya da ENOSPC: diskte yer kalmadı. SQLITE_FULL ise hata veren işlem geri alındı' },
  'K-102': { duzey: 'hata', kim: 'personel', hataKaydi: 'dusebilir', teknik: 'SQLITE_BUSY ya da SQLITE_READONLY: veritabanı kilitli ya da salt okunur' },
  'K-103': { duzey: 'hata', kim: 'personel', hataKaydi: 'dusebilir', teknik: 'SQLITE_CORRUPT, SQLITE_NOTADB ya da SQLITE_IOERR: veritabanı dosyası bozuk ya da disk okunamıyor' },
  'K-104': { duzey: 'hata', kim: 'personel', hataKaydi: 'hayir', teknik: 'Kasa bilgisayarının penceresi kendi sunucusundan yanıt alamadı: süreç kapalı ya da yeniden açılıyor' },
  'K-105': { duzey: 'hata', kim: 'personel', hataKaydi: 'hayir', teknik: 'Sunucuda olmayan uç (404 not_found) ya da yüklenemeyen parça dosyası: sekme ile sunucu ayrı derlemede' },
  'K-201': { duzey: 'hata', kim: 'personel', hataKaydi: 'hayir', teknik: 'Başka cihazdan kasaya giden istek yanıt almadı: ağ kopuk ya da kasa kapalı' },
  'K-202': { duzey: 'hata', kim: 'personel', hataKaydi: 'hayir', teknik: 'Süreli istek süresinde yanıt almadı (TimeoutError, AbortError); sunucu isteği işlemiş olabilir' },
  'K-203': { duzey: 'uyari', kim: 'personel', hataKaydi: 'hayir', teknik: '401: oturum süresi doldu, kapatıldı ya da kişinin PIN\'i veya rolü değişti' },
  'K-204': { duzey: 'hata', kim: 'personel', hataKaydi: 'hayir', teknik: '403: kişinin rolünde bu işin yetkisi yok' },
  'K-205': { duzey: 'hata', kim: 'personel', hataKaydi: 'hayir', teknik: 'Bağlantı yokken bekletilen kalemler gidince sunucu reddetti (4xx); kalemler bu cihazdaki sepete döndü' },
  'K-206': { duzey: 'uyari', kim: 'personel', hataKaydi: 'hayir', teknik: 'Kasa bilgisayarının yerel ağ adresi son bilinenden farklı; eski adresle açılan cihazlar bağlanamaz' },
  'K-301': { duzey: 'dur', kim: 'personel', hataKaydi: 'evet', teknik: 'Yazarkasa ödemeyi bildirdi, kasadaki kayıt işlemi hata verdi; fiş `hata` durumunda, sonucu fişte saklı' },
  'K-302': { duzey: 'dur', kim: 'personel', hataKaydi: 'hayir', teknik: 'Yazarkasa fişi eksik ödemeyle kapattı; eksik tutarın kalemleri açık kaldı' },
  'K-303': { duzey: 'dur', kim: 'personel', hataKaydi: 'hayir', teknik: 'Cihaza gönderme isteği yanıt almadı: sepet cihaza gitmiş, kart çekilmiş olabilir' },
  'K-306': { duzey: 'dur', kim: 'personel', hataKaydi: 'hayir', teknik: 'Ödeme isteği yanıt almadı; aynı deneme numarasıyla yinelenirse sunucu ikinci kez yazmaz' },
  'K-401': { duzey: 'hata', kim: 'personel', hataKaydi: 'hayir', teknik: 'Fiş yazıcısına bağlanılamadı (502 printer_unreachable)' },
  'K-402': { duzey: 'uyari', kim: 'personel', hataKaydi: 'hayir', teknik: 'Ödemeden ya da kapanıştan sonraki kâğıt yazdırılamadı; kayıt tamam' },
  'K-501': { duzey: 'hata', kim: 'personel', hataKaydi: 'hayir', teknik: 'Kasanın dışarıya giden isteği yanıt almadan düştü (503 internet)' },
  'K-900': { duzey: 'hata', kim: 'personel', hataKaydi: 'evet', teknik: 'Sunucuda tanınmayan hata (500 internal); nedeni Hata kaydındaki satırda' },
  'K-901': { duzey: 'hata', kim: 'personel', hataKaydi: 'evet', teknik: 'Ekranın kendi hatası: çizim ya da istemci betiği' },
  'U-105': { duzey: 'hata', kim: 'personel', hataKaydi: 'hayir', teknik: 'Uzaktan sayfasının isteği yanıt almadı: telefonun interneti yok ya da kesildi' },
  'U-900': { duzey: 'hata', kim: 'personel', hataKaydi: 'hayir', teknik: 'Uzaktan sayfasında tanınmayan hata' },
} as const satisfies Record<`${'K' | 'U'}-${number}`, UyariKodu>;

export type UyariKod = keyof typeof UYARI_KODLARI;

/** Kodun biçimi: kasa, Uzaktan ve panel */
export const KOD_BICIMI = /^[PKU]-\d{3}$/;

export const uyariKoduMu = (v: unknown): v is UyariKod => typeof v === 'string' && Object.hasOwn(UYARI_KODLARI, v);

/** Kodun listedeki kaydı (`as const` tipleri yerine ortak tip) */
export const uyariKodu = (kod: UyariKod): UyariKodu => UYARI_KODLARI[kod];

/** Yazılan sözde kod: "k301", "K 301" ve "K-301" aynı kod; kod gibi durmuyorsa null (listede olmayan kod da döner) */
export function kodOf(yazilan: string): string | null {
  const m = /^\s*([pku])[\s-]*(\d{3})\s*$/i.exec(yazilan);
  return m ? `${m[1]!.toUpperCase()}-${m[2]}` : null;
}

/**
 * Yardım'daki aramada yazılan kodlar: metnin neresinde olursa olsun ("K-301 nedir", bildirimin kopyalanan sonu
 * "(K-900, kayıt 12)"). Yalnız üç rakam yazıldıysa listedeki o numaralı kodlar (K-105 ve U-105); listede yoksa sıradan arama
 */
export function aramadakiKodlar(aranan: string): string[] {
  const kodlar = [...aranan.matchAll(/(?<![\p{L}\p{N}])([pku])[\s-]*(\d{3})(?!\d)/giu)].map((m) => `${m[1]!.toUpperCase()}-${m[2]}`);
  if (kodlar.length) return [...new Set(kodlar)];
  const no = /^[\s(]*(\d{3})[\s).]*$/.exec(aranan)?.[1];
  return no ? (['K', 'U'] as const).map((x) => `${x}-${no}`).filter(uyariKoduMu) : [];
}

export type UyariAlani = 'baslik' | 'neden' | 'yap' | 'metin';

/** Kodun sözlük anahtarı: `K-301`, `baslik` → `uyariKod.K301.baslik` */
export const uyariAnahtari = (kod: UyariKod, alan: UyariAlani): DilAnahtari => `uyariKod.${kod.replace('-', '')}.${alan}` as DilAnahtari;

/** Kayıt numarası: hata kaydının satırı; tam sayı değilse yok sayılır */
export const kayitNoOf = (v: unknown): number | null => (typeof v === 'number' && Number.isSafeInteger(v) && v > 0 ? v : null);

/** Metnin sonundaki kod: "(K-900, kayıt 12)", İngilizcede "(K-900, record 12)" */
export function kodEki(dil: Dil, kod: string, kayit?: number | null): string {
  const no = kayitNoOf(kayit);
  return no == null ? `(${kod})` : `(${kod}, ${cevir(dil, 'uyariKod.kayit', { no })})`;
}

/** Kodlu cümle: kodun `metin`i (ya da verilen anahtar) ve sonunda kod */
export function kodluMetin(dil: Dil, kod: UyariKod, secenek: { kayit?: number | null; degerler?: Degerler; anahtar?: DilAnahtari } = {}): string {
  return `${cevir(dil, secenek.anahtar ?? uyariAnahtari(kod, 'metin'), secenek.degerler)} ${kodEki(dil, kod, secenek.kayit)}`;
}

/**
 * Metnin sonundaki kod ve kayıt numarası (`kodEki`nin tersi): bildirim, metni kuran yeri bilmeden kodu tanır ve Kopyala'yı
 * çizer. Yalnız metnin en sonunda ve listedeki kodda; yoksa null
 */
export function kodOku(metin: string): { kod: UyariKod; kayit: number | null } | null {
  const m = /\(([KU]-\d{3})(?:, (?:kayıt|record) (\d{1,12}))?\)\s*$/.exec(metin);
  if (!m || !uyariKoduMu(m[1])) return null;
  return { kod: m[1], kayit: m[2] ? kayitNoOf(Number(m[2])) : null };
}

/** Sözlükte kodun bütün alanları var mı (liste sınanırken) */
export const metniVar = (kod: UyariKod, alan: UyariAlani) => sozlukteVar(uyariAnahtari(kod, alan));
