import { cevir, type Dil, type DilAnahtari } from '@shared/dil';
import { LISANS_NEDENLERI, type LicenseState } from '@shared/lisans';

const DAY_MS = 86_400_000;
const gunFmtEn = new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Istanbul', day: 'numeric', month: 'long', year: 'numeric' });

/** Lisans yanıtının metne giren alanları (GET /api/sync/lisans) */
export interface LisansMetinAlanlari {
  state?: LicenseState;
  until?: number | null;
  message?: string;
  soon?: boolean;
  offline?: boolean;
}

/**
 * Lisans iletisi ekranın dilinde (KS34; şerit ve Ayarlar › Sürüm ve güncelleme). Türkçede sunucunun iletisi olduğu gibi
 * (shared/lisans.ts `licenseState`). Başka dilde metin yanıtın durum alanlarından kurulur: kalan gün bu andan, satışı
 * kapatan neden iletinin başından (`LISANS_NEDENLERI`); tanınmayan ileti olduğu gibi kalır. Yanıt değişmez
 */
export function lisansMetni(d: LisansMetinAlanlari, dil: Dil, now = Date.now()): string {
  const ileti = d.message ?? '';
  if (dil === 'tr' || !d.state) return ileti;
  const gun = (until: number) => Math.max(1, Math.ceil((until - now) / DAY_MS));
  const sayili = (anahtar: DilAnahtari, bir: DilAnahtari, n: number, ek: Record<string, string> = {}) => cevir(dil, n === 1 ? bir : anahtar, { ...ek, gun: n });
  if (d.state === 'aktif') {
    if (d.until == null) return cevir(dil, 'lisans.etkin');
    const tarih = gunFmtEn.format(new Date(d.until));
    return d.soon ? sayili('lisans.bitiyor', 'lisans.bitiyorBir', gun(d.until), { tarih }) : cevir(dil, 'lisans.etkinTarih', { tarih });
  }
  if (d.state === 'deneme') return d.until == null ? ileti : sayili('lisans.deneme', 'lisans.denemeBir', gun(d.until));
  const neden = (Object.keys(LISANS_NEDENLERI) as (keyof typeof LISANS_NEDENLERI)[]).find((k) => ileti.startsWith(`${LISANS_NEDENLERI[k]}:`));
  if (!neden) return ileti;
  const nedenMetni = cevir(dil, `lisans.neden.${neden}`);
  if (d.state === 'kapali') return cevir(dil, 'lisans.kapali', { neden: nedenMetni });
  if (d.offline || d.until == null) return cevir(dil, 'lisans.cevrimdisi', { neden: nedenMetni });
  return sayili('lisans.uyari', 'lisans.uyariBir', gun(d.until), { neden: nedenMetni });
}
