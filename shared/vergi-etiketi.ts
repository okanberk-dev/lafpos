import { t } from './dil/index.js';
import { etkinVergiKoduTanimi, type VergiSatiri } from './vergi.js';

/**
 * KDV dökümü satırının oran etiketi (fiş, Z, gün sonu ekranı, Raporlar, ürün ekranı; KP-6b): kodsuz satırda bugünkü `%10`
 * (Türkiye, aynen); kodlu satırda sözlükten `KDV B %16` / `VAT B 16%`, muaf kodda `Muaf` / `Exempt`. Muaflık önce
 * satırın saklı işaretinden (`exempt`, Z'yle saklanan gün dökümü: profilden kod sonra düşse de eski Z "Muaf" kalır), yoksa
 * uygulanan profilden. shared/vergi.ts'ten ayrı: o modül AsilPOS Uzaktan'ın işlevine de girer (api/), sözlüğü oraya taşımaz
 */
export function vergiEtiketi(r: VergiSatiri): string {
  if (!r.code) return `%${r.rate}`;
  if (r.exempt || etkinVergiKoduTanimi(r.code)?.muaf) return t('vergi.muaf');
  return t('vergi.kod', { kod: r.code, oran: r.rate });
}
