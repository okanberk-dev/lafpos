import { satisKalemiKimligiMi } from '@shared/urun-kaynagi';
import type { Size } from '@shared/types';
import { getSyncState, setSyncState } from '../lib/settings';

/**
 * Asil yönetim panelinin birim maliyetleri (docs/03-ENTEGRASYON.md §4.1): saklanan durum, satırın okunması ve satılan
 * kalemin maliyetinin bulunması. Çekim ./lafmaliyet.ts `pullCosts`'ta. Burada yalnız ayarlar ve ortak kod var: ürün
 * kataloğu (services/urun-katalogu.ts) lafmaliyet.ts'i yüklemeden okur. Maliyet yalnız `rapor.maliyet` yetkisine gider;
 * bu modül yetki bakmaz, çağıran bakar.
 *
 * İki anahtar: siteye bağlı ürün site kimliğiyle (`map`), siteye bağlı olmayan panel ürünü panelin satış kalemi
 * kimliğiyle (`panel`). İkisi ayrı alanda durur: önceki sürüm yalnız `map`'i okur, oraya yeni anahtar girmez.
 */

/** İstekte söylenen seviye (`v`): 2 = `siteMenuId`'siz satırı `id` ile okur. Yanıtın `version`'ı 1 kalır */
export const MALIYET_SEVIYESI = 2;

export interface MaliyetDurumu {
  /** Son başarılı çekim */
  at: number;
  /** `<siteMenuId>:<M|L>` → birim maliyet (kuruş, KDV hariç); 0 gelen (reçetesiz) yazılmaz: bilinmiyor */
  map: Record<string, number>;
  /**
   * `<satış kalemi kimliği>:<M|L>` → birim maliyet: siteye bağlı olmayan panel ürünleri. 0 yalnız L'si belli ürünün
   * maliyetsiz M'sinde durur (bilinmiyor). Alan yoksa bu sürümle hiç çekilmedi
   */
  panel?: Record<string, number>;
  lastError?: string | null;
  lastErrorAt?: number | null;
}

const ANAHTAR = 'lafmaliyet.costs';

export const maliyetDurumu = () => getSyncState<MaliyetDurumu>(ANAHTAR);
export const maliyetDurumunuYaz = (d: MaliyetDurumu) => setSyncState(ANAHTAR, d);

/**
 * Listenin bir satırı: hangi haritaya, hangi anahtarla, kaç kuruş. `siteMenuId` doluysa satır siteye bağlı üründür (`id`
 * okunmaz); yoksa, `null` ya da boşsa satış kalemi kimliğiyle. Okunamayan satır null: yalnız o satır atlanır
 */
export function maliyetSatiri(raw: unknown): { harita: 'map' | 'panel'; anahtar: string; kurus: number } | null {
  if (!raw || typeof raw !== 'object') return null;
  const { siteMenuId, id, slot, costMinor } = raw as Record<string, unknown>;
  if (slot !== 'M' && slot !== 'L') return null;
  if (typeof costMinor !== 'number' || !(costMinor >= 0)) return null;
  const kurus = Math.round(costMinor);
  if (!Number.isSafeInteger(kurus)) return null;
  if (siteMenuId == null || siteMenuId === '') return typeof id === 'string' && satisKalemiKimligiMi(id) ? { harita: 'panel', anahtar: `${id}:${slot}`, kurus } : null;
  return typeof siteMenuId === 'string' && siteMenuId.length <= 64 ? { harita: 'map', anahtar: `${siteMenuId}:${slot}`, kurus } : null;
}

/** Hesabın okuduğu maliyetler: siteye bağlı ürünler (`site`; ekler de bununla) ve panel ürünleri (`panel`) */
export interface Maliyetler {
  site: Record<string, number>;
  panel: Record<string, number>;
}

export function maliyetler(): Maliyetler {
  const d = maliyetDurumu();
  return { site: d?.map ?? {}, panel: d?.panel ?? {} };
}

/**
 * Satılan boyun birim maliyeti; bilinmiyorsa null. Siteye bağlı ürün yalnız site kimliğiyle okunur (panel kimliğine
 * düşmez). Panel ürününde satılan boyun kendi maliyeti; tek boyda M, panelde yalnız L boyu varsa L'ninki (kasanın menüsünde
 * tek fiyat olduğu için boysuzdur). M'si olup maliyeti bilinmeyen üründe (0) L'ye düşülmez. Kasada açılan ürün ve mağaza
 * ürünü (`r<numara>`) burada bilinmez
 */
export function birimMaliyet(p: { siteMenuId: string | null; extSource: string | null; extId: string | null } | undefined, size: Size, m: Maliyetler): number | null {
  if (!p) return null;
  if (p.siteMenuId) return m.site[`${p.siteMenuId}:${size === 'L' ? 'L' : 'M'}`] ?? null;
  if (p.extSource !== 'panel' || !satisKalemiKimligiMi(p.extId)) return null;
  const boy = (b: 'M' | 'L') => m.panel[`${p.extId}:${b}`];
  return (size === 'TEK' ? (boy('M') ?? boy('L')) : boy(size)) || null;
}

/**
 * Ürün listesinde (Yönetim › Ürünler) görünen maliyet: tek boyun ya da M'nin. Siteye bağlı olmayan panel ürününde saklanan
 * listeden bulunur, `products.cost`'a yazılmaz: önceki sürüm o sütunu yalnız siteye bağlı üründe tazeler, dönen kasada eski
 * rakam sonsuza dek kalırdı. Öteki ürünlerde ve `panel` hiç yazılmamışken sütunun kendisi
 */
export function urunMaliyetiOkuyucu(): (p: { cost: number | null; priceL: number | null; siteMenuId: string | null; extSource: string | null; extId: string | null }) => number | null {
  const d = maliyetDurumu();
  if (!d?.panel) return (p) => p.cost;
  const m: Maliyetler = { site: d.map, panel: d.panel };
  return (p) => (!p.siteMenuId && p.extSource === 'panel' ? birimMaliyet(p, p.priceL == null ? 'TEK' : 'M', m) : p.cost);
}

/**
 * Kasa başka şubeye geçti: panel ürünlerinin maliyetleri bırakılır, sonraki çekime dek bilinmez. Satış kalemi kimlikleri
 * şubelerde ortaktır, para birimi değil: lira şubesinin rakamı yurt dışı şubesinde kendi parası gibi görünmesin
 */
export function panelMaliyetleriniBirak(): void {
  const d = maliyetDurumu();
  if (d?.panel && Object.keys(d.panel).length) maliyetDurumunuYaz({ ...d, panel: {} });
}
