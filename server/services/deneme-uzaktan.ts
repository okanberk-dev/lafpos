import { and, eq } from 'drizzle-orm';
import { DENEME_LISTE_EN_COK, DENEME_SAYI_OMRU_MS, type DenemeOnizlemesi, denemeOnizlemesiTemiz, SAAT_PAYI_MS, SUBE_ADI_EN_COK, sonucMetniniKisalt, subeAdiTutar } from '@shared/kontrol';
import { db, schema } from '../db/client';
import { type AuthUser, uzaktanSahip } from '../lib/auth';
import { conflict, HttpError, ileti } from '../lib/http';
import { kasaProfili } from '../lib/profil';
import { getSettings, getSyncState, setSyncState, trainingMode } from '../lib/settings';
import { merkezBranch } from '../sync/merkez';
import { realDayCount } from './deneme';
import { onizleme, type StokluBitirmeSonucu, type UzaktanKayit } from './deneme-stoklu';
import { korunacakStok } from './stok';

/**
 * Mağazanın denemesini AsilPOS Uzaktan'dan bitirme (`deneme.bitir`; docs/03-ENTEGRASYON.md §4.3 "Uzaktan bitirme"). İkinci
 * bir silme yolu değildir: kasanın önizlemesi, retleri, doğrulanmış yedeği ve tek işlemi (server/services/deneme-stoklu.ts)
 * aynen çalışır. Burada yalnız uzaktan yolun kendi parçaları var: hangi kasanın bunu bildirdiği, son önizlemenin özete
 * konması, yazılan şube adının ve sayıların yaşının denetimi, sonucun metni.
 */

/** Son önizleme (`sync_state`); özete yalnız `uzaktanBitirilir` iken girer */
const DURUM = 'kontrol.deneme';

/** Kasa `deneme.bitir`'i bildirir mi: denemesi süren, korunacak stoğu olan mağaza. Kafede ilk koşulda durur */
export function uzaktanBitirilir(): boolean {
  return kasaProfili().isTuru === 'perakende' && getSettings().liveSince == null && trainingMode() && korunacakStok(db) && realDayCount(db) === 0;
}

export const denemeOzeti = (): DenemeOnizlemesi | undefined => denemeOnizlemesiTemiz(getSyncState(DURUM));
const sakla = (d: DenemeOnizlemesi) => setSyncState(DURUM, d);
const unut = () => void db.delete(schema.syncState).where(eq(schema.syncState.key, DURUM)).run();

/** Onayda yazılacak ad: Uzaktan'da görünen şube adı, yoksa kodu, yoksa işletmenin adı */
function subeAdi(): string {
  const b = merkezBranch();
  return (b?.name || b?.code || getSettings().businessName || 'AsilPOS').replace(/[\u0000-\u001f\u007f]+/g, ' ').slice(0, SUBE_ADI_EN_COK).trim() || 'AsilPOS';
}

function sahipDenetle(user: AuthUser): void {
  if (!uzaktanSahip(user)) throw new HttpError(403, ileti('hata.deneme.patronBitirir'), 'patron_only');
}

/** Sayıları çıkarır ve özete koyar; şimdi bitirilemiyorsa nedeni özete girer ve ret döner. Kasanın kayıtları değişmez */
export function uzaktanOnizle(user: AuthUser, now = Date.now()): { mesaj: string } {
  sahipDenetle(user);
  const bas = { at: now, sube: subeAdi() };
  try {
    const { dto, kapanan } = onizleme(user, { uzaktan: true });
    const { parmak, kalan, silinen, ek, degisen, liste, listeGorulmeli, panelDisi } = dto;
    sakla({
      ...bas,
      sayilar: {
        iz: parmak,
        kalan,
        silinen,
        ek,
        degisen,
        liste: liste.slice(0, DENEME_LISTE_EN_COK).map((x) => ({ ad: x.name.slice(0, 80), depo: x.depo?.name ?? null, once: x.once, sonra: x.sonra, rafaBak: x.rafaBak, belirsiz: x.belirsiz })),
        toplam: liste.length,
        urun: new Set(liste.map((x) => x.productId)).size,
        gorulmeli: listeGorulmeli,
        panelDisi: panelDisi.length,
        kapanan,
      },
    });
    return { mesaj: `Sayılar geldi: ${silinen.satis} satış ve ${silinen.gun} gün silinecek, ${kalan.sayim} sayım kalacak; henüz hiçbir şey silinmedi` };
  } catch (e) {
    if (e instanceof HttpError) sakla({ ...bas, engel: { kod: e.code ?? 'hata', metin: sonucMetniniKisalt(e.message), ...(e.soz ? { anahtar: e.soz.anahtar } : {}) } });
    else unut();
    throw e;
  }
}

export interface UzaktanBitirmeGirdisi {
  iz: string;
  gordum: boolean;
  onay: string;
}

/** Yedeğin buluttaki kopyası: gitti, gidemedi ya da bulut yedeği kurulu değil */
export type BulutKopyasi = UzaktanKayit['bulut'];

/** Sonucun metni. Türkçe kaydedilir; Uzaktan `sunucu.deneme.` anahtarlarıyla ekranın dilinde yazar */
function sonucMetni(satis: number, gun: number, sayim: number, raf: number, bulut: BulutKopyasi): string {
  const yedek = { gitti: 'Yedek kasada ve bulutta', gitmedi: 'Yedek kasada, bulut kopyasının gittiği doğrulanamadı', yok: 'Yedek kasada, bulut yedeği kurulu değil' }[bulut];
  return `Deneme bitti, gerçek kullanım başladı: ${satis} satış ve ${gun} gün silindi, ${sayim} sayım kaldı. ${yedek}${raf ? `. Rafta bir kez kontrol edilecek ürün: ${raf}` : ''}`;
}

/**
 * Bu komut denemeyi bitirdiyse sonucu, bitirmediyse null. Bitirme ve denetim satırı aynı işlemde yazılır: sonucunu
 * yazamadan kapanan (ya da silmeden sonra hata alan) kasa komutu yeniden uygulamaz, buradan uygulandı diye bildirir
 */
export function bitirilenSonuc(komut: string): { mesaj: string; at: number } | null {
  const a = schema.auditLog;
  const satir = db.select({ at: a.at, data: a.data }).from(a).where(and(eq(a.action, 'deneme.bitir'), eq(a.entity, 'kontrol'), eq(a.entityId, komut))).get();
  if (!satir) return null;
  const d = satir.data as { stok: Pick<NonNullable<StokluBitirmeSonucu['stok']>, 'kalan' | 'silinen' | 'kontrol'>; bulut: BulutKopyasi };
  return { mesaj: sonucMetni(d.stok.silinen.satis, d.stok.silinen.gun, d.stok.kalan.sayim, d.stok.kontrol.length, d.bulut), at: satir.at };
}

/**
 * Bitirir. `calistir`: kasadaki "Denemeyi bitir"in sırası (retler → doğrulanmış yedek → tek işlem;
 * server/routes/admin.ts `stokluBitir`). Sayılar değiştiyse ya da gün açıldıysa eski önizleme düşer: sahip yenisini ister
 */
export async function uzaktanBitir(
  user: AuthUser,
  g: UzaktanBitirmeGirdisi,
  calistir: (input: { parmak: string; gordum: boolean; uzaktan: true }) => Promise<{ sonuc: StokluBitirmeSonucu; bulut: BulutKopyasi }>,
  now = Date.now(),
): Promise<{ mesaj: string }> {
  sahipDenetle(user);
  // İkinci bitirme isteği (sahibin öbür cihazı, kasadaki pencere): önizleme düşmüştür, "sayılar eski" demek yanlış olurdu
  if (getSettings().liveSince != null) {
    unut();
    throw conflict(ileti('hata.deneme.zatenBasladi'), 'already_live');
  }
  if (!subeAdiTutar(g.onay, subeAdi())) throw conflict(ileti('hata.sube_adi_tutmadi'), 'sube_adi_tutmadi');
  const onceki = denemeOzeti();
  if (!onceki?.sayilar || now - onceki.at > DENEME_SAYI_OMRU_MS + SAAT_PAYI_MS) throw conflict(ileti('hata.sayilar_eski'), 'sayilar_eski');
  let r: Awaited<ReturnType<typeof calistir>>;
  try {
    r = await calistir({ parmak: g.iz, gordum: g.gordum, uzaktan: true });
  } catch (e) {
    if (e instanceof HttpError && (e.code === 'sayilar_degisti' || e.code === 'day_open')) unut();
    throw e;
  }
  unut();
  const stok = r.sonuc.stok;
  if (r.sonuc.already || !stok) throw conflict(ileti('hata.deneme.zatenBasladi'), 'already_live');
  return { mesaj: sonucMetni(stok.silinen.satis, stok.silinen.gun, stok.kalan.sayim, stok.kontrol.length, r.bulut) };
}
