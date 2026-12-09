import { eq } from 'drizzle-orm';
import { gerekenProfilSeviyesi, profilOku, type SubeProfili, VARSAYILAN_PROFIL, varsayilanProfilMi } from '@shared/profil';
import { type DB, db, schema, type Tx } from '../db/client';

/**
 * Kasanın şube profili (KP-4; docs/03-ENTEGRASYON.md §4i). Asil yönetim panelinden gelen ve gün kapalıyken uygulanan
 * profil `sync_state`'te (`panel.profil`) durur; saklama ve uygulama server/sync/panel-profil.ts'te. Profil bir ayar
 * anahtarı değildir, `getSettings` üstüne binmez. Kimliğin aksine panel bağlantısı kaldırılınca düşmez (KES kasası TRY'ye
 * dönmez).
 */

export const PROFIL_KEY = 'panel.profil';

export interface ProfilKaydi {
  /** Uygulanan profil; hiç gelmediyse null (varsayılan) */
  uygulanan: SubeProfili | null;
  /** Gün açıkken gelen, gün kapanınca uygulanacak profil */
  bekleyen: SubeProfili | null;
  at: number;
  /** Son uyarının imzası (geçersiz ya da kilitli profil her 10 dakikalık soruda yeniden denetime yazılmasın) */
  uyarilan?: string | null;
}

/** Saklanan kayıt; profiller yeniden okunur (bozuk kayıt varsayılan sayılır) */
export function profilKaydi(t: Tx | DB = db): ProfilKaydi {
  const v = t.select().from(schema.syncState).where(eq(schema.syncState.key, PROFIL_KEY)).get()?.value as Partial<ProfilKaydi> | undefined;
  const oku = (p: unknown) => {
    if (p == null) return null;
    const r = profilOku(p);
    return r.durum === 'gecerli' ? r.profil : null;
  };
  return { uygulanan: oku(v?.uygulanan), bekleyen: oku(v?.bekleyen), at: typeof v?.at === 'number' ? v.at : 0, uyarilan: typeof v?.uyarilan === 'string' ? v.uyarilan : null };
}

/** Geçerli şube profili: uygulanan, yoksa varsayılan (bugünkü Türkiye kafesi) */
export function kasaProfili(t: Tx | DB = db): SubeProfili {
  return profilKaydi(t).uygulanan ?? VARSAYILAN_PROFIL;
}

/** Açılış verisinin `profil` alanı: yalnız varsayılan değilse (alanı hiç gelmeyen kasanın açılış verisi bugünkü gibi) */
export function acilisProfili(t: Tx | DB = db): SubeProfili | undefined {
  const p = kasaProfili(t);
  return varsayilanProfilMi(p) ? undefined : p;
}

/**
 * Kasanın gerektirdiği profil seviyesi (profil seviyesi; shared/profil.ts): uygulanan ya da bekleyen profil varsayılan
 * değilse bu derlemenin `PROFIL_SEVIYESI`'si, yoksa 0. Güncelleyiciye (guncelleme/profil.json), Merkez nabzına ve önceki
 * sürüme dönüşün denetimine gider
 */
export function kasaProfilSeviyesi(t: Tx | DB = db): number {
  const k = profilKaydi(t);
  return gerekenProfilSeviyesi(k.uygulanan, k.bekleyen);
}
