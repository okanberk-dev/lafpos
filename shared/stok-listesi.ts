/**
 * Yönetim › Stok'un süzgeçleri ve dökümü (kasa içi; sunucu server/services/stok.ts `stokListesi`, `stokDokumu` ve
 * server/routes/stok.ts, ekran src/pages/admin/StokAdmin.tsx). Kural sunucudadır; burada yalnız adlar ve sınırlar.
 *
 * - `biten`: izlenen (hiç değilse bir hareketi olan) ve kalanı 0 olan ürün. Hiç hareketi olmayan ürün (bakiye 0 gösterilir)
 *   "biten" sayılmaz: hiç gelmemiştir.
 * - `eksi`: kalanı 0'dan küçük (satılan, defterdekinden fazla; sayımla düzelir).
 * - `az`: kalanı 0'dan büyük ve eşikten küçük ya da eşit. Eşik tam sayı, STOK_ESIK_EN_AZ ile STOK_ESIK_EN_COK arası;
 *   verilmezse STOK_ESIK_VARSAYILAN. Ekranda cihazın tercihi (`stok.esik`), şubeye yazılmaz.
 */
export const STOK_DURUMLARI = ['biten', 'eksi', 'az'] as const;
export type StokDurumu = (typeof STOK_DURUMLARI)[number];

export const STOK_ESIK_VARSAYILAN = 3;
export const STOK_ESIK_EN_AZ = 1;
export const STOK_ESIK_EN_COK = 999;

/** Stok CSV'sinin en çok satırı: aşılınca dosya kesilmez, 422 `stock_too_many_rows` döner (süzgeç ya da arama ister) */
export const STOK_CSV_SATIR = 50_000;

/** Eşik olarak geçerli mi: tam sayı ve sınırların içi. Yazılan metin de olur ("12"); değilse null */
export function stokEsigi(v: unknown): number | null {
  const n = typeof v === 'string' ? (/^\s*\d+\s*$/.test(v) ? Number(v) : NaN) : v;
  return typeof n === 'number' && Number.isInteger(n) && n >= STOK_ESIK_EN_AZ && n <= STOK_ESIK_EN_COK ? n : null;
}
