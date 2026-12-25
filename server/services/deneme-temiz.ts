import { temizSozuMu } from '@shared/deneme-temiz';
import type { DenemeTemizOnizlemeDTO } from '@shared/types';
import { type DB, db, schema, type Tx, tx } from '../db/client';
import type { AuthUser } from '../lib/auth';
import { conflict, HttpError, ileti } from '../lib/http';
import { ayarOnbelleginiBirak, getSettings } from '../lib/settings';
import { finishDeneme, type FinishInput, type FinishResult, silmeHatasi, stokSilinebilir, yeniPiniDenetle } from './deneme';
import { izle, kalanlar, parmakIzi, say } from './deneme-stoklu';
import { getOpenDay } from './orders';
import { korunacakStok } from './stok';

/**
 * Temiz başlangıç: mağazanın denemesini stoğu ve sayımları da silerek bitirme (docs/03-ENTEGRASYON.md §4.3 "Temiz
 * başlangıç"). Stoğu koruyan bitirmenin (server/services/deneme-stoklu.ts) seçeneği değil, ayrı uçtur: patron onu bilerek
 * açar, silinecek sayıları görür, "STOKU SİL" yazar ve kendi PIN'ini girer.
 *
 * - **Şartlar:** `stokSil: true`, yazılı söz ve önizlemenin parmak izi; üçüne de yedekten önce ve silmenin işleminde bakılır.
 * - **Sunulmaz:** gerçek gün ya da gerçek kipte uygulanmış stok belgesi varken.
 * - **Sayılar** mağaza stoğu kapalıyken de tablodaki gerçek sayılardır.
 * - **Silinen** kafenin "Denemeyi bitir"indeki her şey ve stok; ürünler, personel ve ayarlar kalır.
 */
export interface TemizGirdisi extends Pick<FinishInput, 'newPin'> {
  stokSil?: boolean;
  soz?: string;
  parmak?: string;
}

const YOL = '/api/admin/deneme/temiz-baslangic';

function onayliMi(g: TemizGirdisi): void {
  if (g.stokSil !== true || !temizSozuMu(g.soz)) throw new HttpError(422, ileti('hata.soz_yanlis'), 'soz_yanlis');
}

function kosul(t: Tx | DB, user: AuthUser): void {
  if (user.role !== 'patron' || user.id === 'uzaktan') throw new HttpError(403, ileti('hata.deneme.patronBitirir'), 'patron_only');
  if (!korunacakStok(t)) throw conflict(ileti('hata.stok_yok'), 'stok_yok');
  if (!stokSilinebilir(t)) throw conflict(ileti('hata.stok_gercek'), 'stok_gercek');
  if (getOpenDay(t)) throw conflict(ileti('hata.deneme.acikGun'), 'day_open');
}

function sayilar(t: Tx): Omit<DenemeTemizOnizlemeDTO, 'parmak'> {
  const s = schema;
  return {
    stok: kalanlar(t),
    silinen: { satis: say(t, s.orders), odeme: say(t, s.payments), iade: say(t, s.returns), gun: say(t, s.businessDays), kasaHareketi: say(t, s.cashMovements) },
    hareket: say(t, s.stockMoves),
    rezervasyon: say(t, s.reservations),
    fis: say(t, s.fiscalReceipts),
    platform: say(t, s.platformOrders),
    denetim: say(t, s.auditLog),
  };
}

/** Önceki hâl ile pencerede yazan bütün sayılar. Stoğu koruyan önizlemenin izinden ayrı: birinin izi öbür yolu açmaz */
const temizIzi = (t: Tx) => izle(['temiz', parmakIzi(t, false), say(t, schema.customerAddresses), sayilar(t)]);

const ayniMi = (t: Tx, g: TemizGirdisi) => {
  if (temizIzi(t) !== g.parmak) throw conflict(ileti('hata.sayilar_degisti'), 'sayilar_degisti');
};

/** Silinecek her şeyin sayısı; hiçbir şey yazmaz */
export function temizOnizleme(user: AuthUser): DenemeTemizOnizlemeDTO {
  if (getSettings().liveSince != null) throw conflict(ileti('hata.deneme.zatenBasladi'), 'already_live');
  return tx((t) => {
    kosul(t, user);
    return { parmak: temizIzi(t), ...sayilar(t) };
  });
}

/** Yedekten önce bütün retler */
export function temizDenetimi(user: AuthUser, g: TemizGirdisi): { already: boolean } {
  onayliMi(g);
  if (getSettings().liveSince != null) return { already: true };
  kosul(db, user);
  yeniPiniDenetle(user, g);
  tx((t) => ayniMi(t, g));
  return { already: false };
}

/** Siler ve gerçek kullanımı başlatır (tek işlem); doğrulanmış yedek çağıran tarafından önce alınmıştır */
export function temizBaslat(user: AuthUser, g: TemizGirdisi, backup: string): FinishResult {
  onayliMi(g);
  try {
    return finishDeneme(user, { newPin: g.newPin }, backup, (t) => {
      kosul(t, user);
      ayniMi(t, g);
      const { stok: k, silinen: s, hareket } = sayilar(t);
      return { k, s, hareket };
    });
  } catch (e) {
    // Geri alınan işlemin ayarları önbellekte kalmaz
    ayarOnbelleginiBirak();
    throw silmeHatasi(e, 'POST', YOL);
  }
}
