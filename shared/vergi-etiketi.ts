import { cevir, type Dil, etkinDil } from './dil/index.js';
import { etkinVergiKoduTanimi, type VergiSatiri } from './vergi.js';

/**
 * KDV dökümü satırının oran etiketi (fiş, Z, gün sonu ekranı, Raporlar, ürün ekranı; KP-6b): kodsuz satırda bugünkü `%10`
 * (Türkiye, aynen); kodlu satırda sözlükten `KDV B %16` / `VAT B 16%`, muaf kodda `Muaf` / `Exempt`. Muaflık önce
 * satırın saklı işaretinden (`exempt`, Z'yle saklanan gün dökümü: profilden kod sonra düşse de eski Z "Muaf" kalır), yoksa
 * uygulanan profilden. Dil verilmezse ekranın (cihazın) dili; fiş şubenin dilini verir (shared/profil.ts `fisDili`).
 * shared/vergi.ts'ten ayrı: o modül AsilPOS Uzaktan'ın işlevine de girer (api/), sözlüğü oraya taşımaz
 */
export function vergiEtiketi(r: VergiSatiri, dil: Dil = etkinDil()): string {
  if (!r.code) return `%${r.rate}`;
  if (r.exempt || etkinVergiKoduTanimi(r.code)?.muaf) return cevir(dil, 'vergi.muaf');
  return cevir(dil, 'vergi.kod', { kod: r.code, oran: r.rate });
}
