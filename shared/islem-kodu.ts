/**
 * Ödemede işlem kodu (KP-18; docs/09-KENYA-PERAKENDE.md): M-Pesa işlem kodu ya da kart onay kodu ödeme kaydına yazılır.
 * Kasa ile ekranın paylaştığı saf kurallar: ödeme türünün ayarı, kodun normal biçimi ve biçim denetimi. Kapı (yalnız profili
 * varsayılan olmayan şubede) shared/profil.ts `islemKoduAcik`; tekillik ve yetkili onayı sunucuda (server/services/islem-kodu.ts).
 *
 * Türün ayarı (`payment_methods.reference`): boş (null) kod sorulmaz, `istege` isteğe bağlı, `zorunlu` kodsuz ödeme alınmaz.
 */

export const ISLEM_KODU_AYARLARI = ['istege', 'zorunlu'] as const;
export type IslemKoduAyari = (typeof ISLEM_KODU_AYARLARI)[number];

/** Kod sorulmayan türler: nakit (kod yok), açık hesap (para alınmaz) ve yemek platformu (online ödenmiş) */
export const ISLEM_KODSUZ_TURLER: readonly string[] = ['nakit', 'cari', 'online'];
export const islemKoduSorulur = (kind: string) => !ISLEM_KODSUZ_TURLER.includes(kind);

export const islemKoduAyari = (v: unknown): IslemKoduAyari | null => (typeof v === 'string' && (ISLEM_KODU_AYARLARI as readonly string[]).includes(v) ? (v as IslemKoduAyari) : null);

/** Okuyucudan ya da klavyeden gelen kodun saklanan biçimi: boşluklar atılır, büyük harf (İngilizce kuralıyla: "i" → "I") */
export function islemKoduNormal(ham: string | null | undefined): string {
  return (ham ?? '').replace(/\s+/g, '').toUpperCase();
}

/** M-Pesa işlem kodu: tam 10 harf ya da rakam (ör. SLK4H7Q2XY) */
const MOBIL_RE = /^[A-Z0-9]{10}$/;
/** Kart onay kodu ve öteki türler: 4–20 harf, rakam ya da tire */
const DIGER_RE = /^[A-Z0-9-]{4,20}$/;

/** Kodun en uzun hâli (alanın sınırı): normal biçimde 20 */
export const ISLEM_KODU_UZUNLUK = 20;

/** Biçim hatasının cinsi: ekranda sözlükten (`islemKodu.bicim.mobil` / `islemKodu.bicim.diger`), sunucuda Türkçe cümle */
export type IslemKoduBicimHatasi = 'mobil' | 'diger';

/** Normal biçimdeki kod türün cinsine uyuyor mu; uymuyorsa hatanın cinsi */
export function islemKoduBicimi(kod: string, cins: string): IslemKoduBicimHatasi | null {
  if (cins === 'mobil') return MOBIL_RE.test(kod) ? null : 'mobil';
  return DIGER_RE.test(kod) ? null : 'diger';
}

/** Sunucunun Türkçe ret cümlesi (Türkçede ekran bunu gösterir; İngilizcesi `hata.<code>` sözlükten) */
export const ISLEM_KODU_BICIM_METNI: Record<IslemKoduBicimHatasi, string> = {
  mobil: 'M-Pesa kodu 10 harf ve rakamdan oluşur (ör. SLK4H7Q2XY)',
  diger: 'İşlem kodu 4 ile 20 arasında harf, rakam ya da tireden oluşur',
};

/**
 * Tekilliğin penceresi: mobil parada (M-Pesa) kod ülke çapında tekildir, bütün geçmişte aranır; kart onay kodu kısadır ve
 * günler arasında yinelenebilir, yalnız aynı iş gününde aranır
 */
export const islemKoduTumGecmis = (cins: string): boolean => cins === 'mobil';

/** İşlem listesinde türün cinsi (sözlük anahtarı): mobil para, kart, öbürleri */
export const islemKoduCinsAnahtari = (kind: string) => (kind === 'mobil' ? 'islemKodu.cins.mobil' : kind === 'kart' ? 'islemKodu.cins.kart' : 'islemKodu.cins.diger') as 'islemKodu.cins.mobil' | 'islemKodu.cins.kart' | 'islemKodu.cins.diger';
