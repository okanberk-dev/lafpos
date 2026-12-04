/**
 * Paket servis anahtarları telefondan (PS1-tel; api/_paket-anahtar.ts): Uzaktan › Kasa'daki kartın sözleşmesi. Değer
 * hiçbir yanıtta yoktur; yalnız alanın tanımlı olup olmadığı, kaynağı ve son değişikliğin anı ile kimin yaptığı
 */
export interface PaketAnahtarDurumu {
  /** Öneksiz alan adı (TRENDYOL_API_KEY) */
  key: string;
  /** Alanın görünen adı (Bağlantı bilgileri'ndekiyle aynı) */
  ad: string;
  /** Gizli anahtar mı (ekranda parola alanı) */
  gizli: boolean;
  istegeBagli: boolean;
  /** Uzaktan'dan girilmiş kayıt: anı, kimin girdiği; `cozulemedi`: ortak anahtar değişti, yeniden girilmeli */
  uzaktan: { at: number | null; kim: string | null; cozulemedi: boolean } | null;
  /** Vercel ortamında şube adıyla tanımlı mı (Uzaktan'daki kayıt varsa o geçer) */
  vercel: boolean;
}

export interface PaketAnahtarYaniti {
  /** Şube etiketi (TUZLA) */
  sube: string;
  gruplar: { id: string; ad: string; alanlar: PaketAnahtarDurumu[] }[];
  /** Yalnız yazmanın yanıtında: değişen alanlar */
  degisen?: string[];
}
