import { birimeYuvarla, PARA_SIMGELERI, tamBirimMi } from '@shared/money';
import type { SubeProfili } from '@shared/profil';
import { HttpError } from '../lib/http';

/**
 * Gün sonu gövdesinin parası (KP-8; docs/hesap-sozlesmesi.md §1, docs/03-ENTEGRASYON.md §4 "Para birimi"). Kasa her tutarı
 * alt birim (kuruş, sent) tam sayısıyla saklar; gövdede tutarlar şubenin para biriminin ana birimidir:
 *
 * - **Türk lirası (kesir 2):** bugünkü `toTL`, iki ondalık (`Math.round(k) / 100`); hiçbir denetim yok, gövde bayt bayt aynı.
 * - **Kesri olmayan birim (KES, kesir 0):** tutar tam ana birimdir (`k / 100`, tam sayı). Tam şilin olmayan bir tutar
 *   (KP-5a buna izin vermez; çıkarsa bir hata vardır) sessizce yuvarlanmaz: gövde kurulmaz (`GunParaHatasi`), neden günlüğe
 *   ve denetim kaydına düşer (server/sync/lafmaliyet.ts `dayPrepFailed`). Kesir 1'de tutar en çok bir ondalıklıdır.
 * - **KDV dökümü (`kdvSatiri`):** matrah (`z.vat[].base`) öteki tutarlar gibi ana birimdir, kesri olmayan birimde ana birime
 *   yarım-yukarı yuvarlanır; vergi tutarı (`z.vat[].vat`) oranın netinden yuvarlanmış matrahın farkıdır (sözleşme §6:
 *   "KDV = Σnet_oran − matrah") ve her birimde en çok iki ondalıktır (§1). Böylece her oranda matrah + vergi = oranın neti,
 *   Σ(matrah + vergi) = zTotal: panel dökümü ancak böyle kullanır (aksi hâlde günün KDV'sini standart oranla cirodan
 *   yeniden hesaplar). Türk lirasında matrah ve vergi bugünkü gibi ayrı ayrı `toTL` (adisyon başına yuvarlanmış kuruşlar;
 *   toplamları zaten net).
 *
 * `currency` yalnız profilin para birimi TRY değilken dolu: Türkiye'nin gövdesinde alan hiç yoktur (panel alansız gövdeyi
 * TRY sayar).
 */

/** Gövdenin para çeviricisi */
export interface GunParasi {
  /** Gövdenin `currency` alanı (ISO 4217); profil TRY ise null (alan gitmez) */
  readonly currency: string | null;
  /** Profilin kesri (gösterimdeki ondalık hane) */
  readonly kesir: number;
  /** Alt birim → ana birim. Kesir 2 ve üstünde bugünkü `toTL`; altında tutar profilin birimi değilse `GunParaHatasi` */
  tutar(k: number, alan: string): number;
  /** Vergi tutarı (KDV dökümü, ÖKC fişlerinin KDV'si): her birimde iki ondalık */
  vergi(k: number): number;
  /**
   * KDV dökümünün bir oranı (alt birimde matrah ve vergi, adisyon başına yuvarlanmış toplamlar): kesir 2'de ikisi de
   * `toTL`; kesri olmayan birimde matrah ana birime yarım-yukarı, vergi = net − yuvarlanmış matrah (iki ondalık)
   */
  kdvSatiri(base: number, kdv: number): { base: number; vat: number };
}

/** Bugünkü Türk lirası çevirisi (iki ondalık; fazlası yuvarlanır) */
export const toTL = (k: number) => Math.round(k) / 100;

/** Kesri olmayan birimde tam ana birim olmayan tutar: gövde kurulmaz (422, kod `tam_birim`) */
export class GunParaHatasi extends HttpError {
  constructor(
    public readonly alan: string,
    public readonly kurus: number,
    public readonly paraBirimi: string,
    kesir: number,
  ) {
    const ad = PARA_SIMGELERI[paraBirimi]?.ad ?? 'birim';
    const kesirli = Number.isFinite(kurus) ? (kurus / 100).toFixed(2) : String(kurus);
    super(
      422,
      `${alan} tutarı (${kesirli} ${paraBirimi}) ${kesir === 1 ? 'en çok bir ondalıklı' : `tam ${ad}`} değil; tutarlar yuvarlanmadan gönderilmez, gün sonu gövdesi kurulmadı`,
      'tam_birim',
      { alan, kurus, paraBirimi },
    );
    this.name = 'GunParaHatasi';
  }
}

/** Türk lirası gövdesi (profilsiz kasa): bugünkü çeviri, alan yok */
export const TRY_GOVDESI: GunParasi = Object.freeze({
  currency: null,
  kesir: 2,
  tutar: (k: number) => toTL(k),
  vergi: toTL,
  kdvSatiri: (base: number, kdv: number) => ({ base: toTL(base), vat: toTL(kdv) }),
});

/** Profilin gövde parası (saf) */
export function gunParasi(profil: Pick<SubeProfili, 'paraBirimi' | 'kesir'>): GunParasi {
  const currency = profil.paraBirimi === 'TRY' ? null : profil.paraBirimi;
  const kesir = profil.kesir;
  if (kesir >= 2) return currency ? { ...TRY_GOVDESI, currency, kesir } : kesir === 2 ? TRY_GOVDESI : { ...TRY_GOVDESI, kesir };
  return {
    currency,
    kesir,
    tutar(k, alan) {
      if (!tamBirimMi(k, kesir)) throw new GunParaHatasi(alan, k, profil.paraBirimi, kesir);
      return k / 100;
    },
    vergi: toTL,
    kdvSatiri(base, kdv) {
      const matrah = birimeYuvarla(Math.round(base), kesir);
      return { base: matrah / 100, vat: toTL(Math.round(base) + Math.round(kdv) - matrah) };
    },
  };
}
