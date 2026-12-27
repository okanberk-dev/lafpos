import { eq } from 'drizzle-orm';
import { db, schema, tx } from '../db/client';
import { Effects } from '../lib/effects';
import { kasaSubesi } from '../lib/sube';
import { oncekiSubeninKayitlari } from '../services/stok-devir';
import { flushOutbox, retryWrongBranch } from './lafmaliyet';
import { resetStaffCache } from './lafmaliyet-personel';
import { panelMaliyetleriniBirak } from './maliyetler';
import { platformKeysBranchChanged } from './platform-anahtar';

/**
 * Kasanın şubesi değişti ya da ilk kez belli oldu (Yönetim › Ayarlar ve yedek › Şube kimliği, ladmin kurulumu;
 * docs/03-ENTEGRASYON.md §4c). Eski şubenin önbellekleri bırakılır: lafmaliyet devri (başka şubenin çekmecesi),
 * personel listesi ve başka şubeden geçiliyorsa panel ürünlerinin maliyetleri (para birimi başka olabilir). Şube retiyle
 * (409 `wrong_branch`) bekleyen günler günlük denemeyi beklemeden, şubesizken biriken günler hemen gönderilir; platform
 * anahtarları yeni şube için çekilir. Eski şubenin gitmemiş stok bildirimleri denetim kaydına yazılır. Hiçbiri beklenmez,
 * hata kaydı bozmaz
 */
export function subeDegisti(onceki: string | null): void {
  try {
    db.delete(schema.syncState).where(eq(schema.syncState.key, 'lafmaliyet.devir')).run();
    resetStaffCache();
    if (onceki !== null) panelMaliyetleriniBirak();
    const retried = retryWrongBranch();
    if (retried || onceki === null) void flushOutbox();
  } catch (e) {
    console.warn('[şube] eski şubenin önbelleği bırakılamadı:', e instanceof Error ? e.message : e);
  }
  try {
    eskiStokBildirimleri();
  } catch (e) {
    console.warn('[şube] eski şubenin stok bildirimleri yazılamadı:', e instanceof Error ? e.message : e);
  }
  void platformKeysBranchChanged();
}

/** Mağaza stoğu (docs/03-ENTEGRASYON.md §4l): eski şubenin bildirimi yeni şubenin anahtarıyla gitmez, kutuda durur; şube geri alınırsa gider */
function eskiStokBildirimleri(): void {
  const sube = kasaSubesi();
  if (!sube) return;
  const fx = new Effects();
  tx((t) => {
    const { sayi, subeler } = oncekiSubeninKayitlari(t, sube);
    if (sayi) fx.audit(t, { action: 'stok.gecis_onceki_sube', severity: 'uyari', entity: 'stok_gecis', message: `Kasanın şubesi değişti: önceki şubenin (${subeler.join(', ')}) Asil yönetim paneline gitmemiş ${sayi} stok bildirimi bu şubeden gönderilmez, kasada durur`, data: { sayi, subeler } });
  });
  fx.flush();
}
