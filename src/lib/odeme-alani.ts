import type { PaymentMethodDTO } from '@shared/types';

/**
 * Yönetim › Ödeme türleri: türün Kasa raporundaki alanı. Tür değişince alanın ne olacağı ve cari türün kart alanına
 * yazılmasının uyarısı (ekran: src/pages/admin/PaymentsAdmin.tsx)
 */
type Tur = PaymentMethodDTO['kind'];
type Alan = PaymentMethodDTO['zField'];

/** Türün olağan alanı: tür değişince alan da ona geçer (nakit türü yalnız Nakit alanına gider) */
export const ZFIELD_OF: Record<Tur, Alan> = { nakit: 'cash', kart: 'card', yemek: 'meal_card', havale: 'other', cari: 'other', online: 'online', diger: 'other', mobil: 'other' };
/** Türün bağlanabildiği tek alan: nakit yalnız Nakit'e, mobil para yalnız Diğer'e (sunucu da denetler) */
export const ONLY_FIELD: Partial<Record<Tur, Alan>> = { nakit: 'cash', mobil: 'other' };

/**
 * Tür değişince alan. Mağazada, alan eski türün olağan alanıysa (elle seçilmemişse) yeni türünkine geçer: yeni tür kartla
 * açılır, "Cari" seçilince alan kartta kalırsa veresiye satış raporda kart cirosu görünür. Elle seçilen alan kalır
 */
export function turunAlani(kind: Tur, eski: { kind: Tur; zField: Alan }, magaza: boolean): Alan {
  return ONLY_FIELD[kind] || eski.zField === 'cash' || (magaza && eski.zField === ZFIELD_OF[eski.kind]) ? ZFIELD_OF[kind] : eski.zField;
}

/** Cari tür kart alanına bağlı: veresiye satış kart cirosu sayılır (mağazada uyarılır, engellenmez) */
export const cariKartta = (m: { kind: Tur; zField: Alan }, magaza: boolean) => magaza && m.kind === 'cari' && m.zField === 'card';
