/** Termal yazıcıya giden 1 bitlik görüntü: fiş (server/lib/escpos.ts) ve etiket (shared/etiket-cizim.ts) */
export interface Raster {
  /** Nokta; 8'in katı */
  width: number;
  height: number;
  /** Satır satır, her bayt 8 nokta (en soldaki en yüksek bit), 1 = siyah */
  bits: Uint8Array;
}
