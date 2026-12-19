import { and, eq } from 'drizzle-orm';
import { fisKoduCoz, fisKoduUret, parmakIzi } from '@shared/fis-kodu';
import { ekAcik } from '@shared/profil-ekranlari';
import { fisDili } from '@shared/profil';
import type { OrderDTO } from '@shared/types';
import { type DB, schema, type Tx } from '../db/client';
import { bad, conflict, ileti } from '../lib/http';
import { kasaProfili } from '../lib/profil';
import { getSyncState, setSyncState } from '../lib/settings';
import { kasaSubesi } from '../lib/sube';
import { kasaKimligi } from '../sync/acilis-kasa';

/**
 * Satış fişinin iade kodu (KS21; biçim shared/fis-kodu.ts). Kod yalnız mağaza kasasında (iade eki açık: perakende profil ve
 * `iade` özelliği) ve fiş dili Türkçe olmayan şubede verilir: Türkiye'nin fişi (kafe ve mağaza) bugünkü gibi kodsuz, sipariş
 * yanıtında alan yok (bayt bayt aynı). Kasada satılmış satış (`source: pos`, platform siparişi değil) içindir.
 *
 * Deneme modu (yazılı karar): deneme kipinde basılan fişe de kod basılır (fiş zaten eğitim damgasını taşır, KP-19/2). Kodla
 * açılan satış iadenin bugünkü kip kuralından geçer (server/services/iade.ts): deneme kipinde yalnız deneme günlerinin, gerçek
 * kipte yalnız gerçek günlerin fişi. "Denemeyi bitir" ya da deneme gününün silinmesi o günlerin satışlarını siler; aynı Z ve
 * fiş no'yu yeniden alan satış kodun doğrulama haneleriyle elenir, deneme fişinin kodu gerçek satışı açmaz.
 */

const KASA_KEY = 'fisKodu.kasa';

/**
 * Kasanın parmak izi: ilk kullanımda kasanın kimliğinden (`kasaKimligi`: Merkez'in verdiği ya da kasada üretilen) hesaplanıp
 * sabitlenir. Sonradan Merkez'e bağlanan kasanın kimliği değişse de basılmış fişlerin kodu geçerli kalır
 */
export function fisKoduKasaIzi(): string {
  const v = getSyncState<unknown>(KASA_KEY);
  if (typeof v === 'string' && /^\d{3}$/.test(v)) return v;
  const iz = parmakIzi(kasaKimligi(), 3);
  setSyncState(KASA_KEY, iz);
  return iz;
}

/** Şubenin parmak izi (şubesiz kasada boş kimliğin izi) */
export const fisKoduSubeIzi = (): string => parmakIzi(kasaSubesi() ?? '', 3);

/** Bu kasa fişe iade kodu basar mı: mağaza, iade eki açık, fiş dili Türkçe değil */
export function fisKoduAcik(t: Tx | DB): boolean {
  const p = kasaProfili(t);
  return ekAcik('magazaIade', p) && fisDili(p) !== 'tr';
}

type OrderRow = typeof schema.orders.$inferSelect;

/** Sipariş yanıtının kod alanı: kod basılmayan kasada ve satışta boş nesne (alan yazılmaz) */
export function fisKoduAlani(t: Tx | DB, order: OrderRow): Pick<OrderDTO, 'fisKodu'> {
  if (order.source !== 'pos' || order.platform || !fisKoduAcik(t)) return {};
  const gun = t.select({ zNo: schema.businessDays.zNo }).from(schema.businessDays).where(eq(schema.businessDays.id, order.dayId)).get();
  if (!gun) return {};
  const kod = fisKoduUret({ sube: fisKoduSubeIzi(), kasa: fisKoduKasaIzi(), zNo: gun.zNo, no: order.no, dogrulama: parmakIzi(order.id, 3) });
  return kod ? { fisKodu: kod } : {};
}

/**
 * İade aramasında okutulan ya da yazılan metin fiş koduysa satışın kimliği. Fiş kodu değilse (22 rakam değil) ya da kasa kod
 * basmıyorsa undefined: arama fiş no ve işlem koduyla sürer. Kod bu kasanınsa ama satış yoksa (silinmiş deneme günü, başka satışa geçmiş Z ve fiş
 * no) null: arama boş döner. Bozuk kod 400 `fis_kodu_bozuk`, başka şubenin kodu 409 `fis_kodu_sube`, aynı şubenin başka
 * kasasının kodu 409 `fis_kodu_kasa`
 */
export function fisKoduSatisi(t: Tx | DB, ham: string): string | null | undefined {
  // Kod basmayan kasada (Türkiye mağazası) 22 rakam eskisi gibi fiş no ve işlem koduyla aranır
  if (!fisKoduAcik(t)) return undefined;
  const c = fisKoduCoz(ham);
  if (c.durum === 'yok') return undefined;
  if (c.durum === 'bozuk') throw bad(ileti('hata.fis_kodu_bozuk'), 'fis_kodu_bozuk');
  if (c.sube !== fisKoduSubeIzi()) throw conflict(ileti('hata.fis_kodu_sube'), 'fis_kodu_sube');
  if (c.kasa !== fisKoduKasaIzi()) throw conflict(ileti('hata.fis_kodu_kasa'), 'fis_kodu_kasa');
  const O = schema.orders;
  const D = schema.businessDays;
  const adaylar = t
    .select({ id: O.id })
    .from(O)
    .innerJoin(D, eq(D.id, O.dayId))
    .where(and(eq(D.zNo, c.zNo), eq(O.no, c.no)))
    .all();
  return adaylar.find((o) => parmakIzi(o.id, 3) === c.dogrulama)?.id ?? null;
}
