import { asc, eq, inArray } from 'drizzle-orm';
import { happyHourPercentAt } from '@shared/order-calc';
import { posNameOf } from '@shared/pos-name';
import type { SelectedOption, Size } from '@shared/types';
import { type DB, db, schema, type Tx } from '../db/client';
import type { Effects } from '../lib/effects';
import { bad, conflict, ileti, notFound } from '../lib/http';
import { kasaProfili } from '../lib/profil';
import { kasadaAcik } from '../lib/profil-kapisi';
import { getSettings } from '../lib/settings';

type Product = typeof schema.products.$inferSelect;
type Category = typeof schema.categories.$inferSelect;
type Group = typeof schema.optionGroups.$inferSelect;
type Item = typeof schema.optionItems.$inferSelect;

export interface SaleProduct {
  product: Product;
  category: Category;
  groups: (Group & { items: Item[] })[];
}

export function loadSaleProduct(t: Tx | DB, productId: string): SaleProduct {
  const product = t.select().from(schema.products).where(eq(schema.products.id, productId)).get();
  if (!product) throw notFound('Ürün');
  const category = t.select().from(schema.categories).where(eq(schema.categories.id, product.categoryId)).get();
  if (!category) throw notFound('Kategori');
  const links = t
    .select()
    .from(schema.productOptionGroups)
    .where(eq(schema.productOptionGroups.productId, productId))
    .orderBy(asc(schema.productOptionGroups.sort))
    .all();
  const groupIds = links.map((l) => l.groupId);
  const groups = groupIds.length ? t.select().from(schema.optionGroups).where(inArray(schema.optionGroups.id, groupIds)).all() : [];
  const items = groupIds.length
    ? t.select().from(schema.optionItems).where(inArray(schema.optionItems.groupId, groupIds)).orderBy(asc(schema.optionItems.sort)).all()
    : [];
  const ordered = links
    .map((l) => groups.find((g) => g.id === l.groupId))
    .filter((g): g is Group => !!g && g.active)
    .map((g) => ({ ...g, items: items.filter((i) => i.groupId === g.id && i.active) }));
  return { product, category, groups: ordered };
}

export function sizePrice(product: Product, size: Size): number {
  if (size === 'L') {
    if (product.priceL == null) throw bad(ileti('hata.secenek.tekBoy', { urun: product.name }), 'size_invalid');
    return product.priceL;
  }
  if (size === 'M' && product.priceL == null) return product.price;
  return product.price;
}

/** Ürünün geçerli boy etiketi: L fiyatı varsa M/L, yoksa TEK */
export function normalizeSize(product: Product, size: Size | undefined): Size {
  if (product.priceL == null) return 'TEK';
  return size === 'L' ? 'L' : 'M';
}

/**
 * İstemcinin seçtiği seçenekleri veritabanındaki tanımlara göre doğrular ve fiyatlandırır; istemcinin
 * gönderdiği fiyata asla güvenilmez. Seçilmeyen tek seçimlik gruplarda varsayılan kullanılır.
 *
 * `lenient`: paket platformu satırı. Platformun seçimleri notta yazar; seçilmeyen grupta varsayılan eklenmez, zorunlu
 * grup sorulmaz (kasada karşılığı olmayan seçim siparişi durdurmasın).
 * `refuseSoldOut`: kasa satışı. Kasada Tükendi işaretli seçenek açıkça seçildiyse (her grupta) ya da seçilmeyen zorunlu
 * tek seçimlik grubun varsayılanı tükendiyse (Türk kahvesinde Orta şeker) 409 `option_sold_out`. Paket platformu satırı
 * reddedilmez (sipariş platformda verildi).
 * Seçilmeyen isteğe bağlı tek seçimlik grubun varsayılanı tükendiyse o grup için seçenek yazılmaz, satış reddedilmez:
 * site Süt ve Kavrum gruplarını sudan çaya bütün içeceklere bağlar; Normal süt bitti diye su ve espresso satılamaz
 * olmasın, yerine başka bir süt de yazılmaz (lafmaliyet'e yanlış ALTERNATIF SÜT satırı, fazladan ek fiyat)
 */
export function resolveOptions(
  sp: SaleProduct,
  picked: { itemId: string; qty?: number }[],
  { lenient = false, refuseSoldOut = false }: { lenient?: boolean; refuseSoldOut?: boolean } = {},
): SelectedOption[] {
  const out: SelectedOption[] = [];
  const refuse = (item: Item, grup?: string) => {
    if (refuseSoldOut && item.soldOut) throw conflict(grup ? ileti('hata.secenek.tukendiSecin', { urun: item.name, grup }) : ileti('hata.sold_out', { urun: item.name }), 'option_sold_out');
  };
  for (const g of sp.groups) {
    const chosen = picked.filter((p) => g.items.some((i) => i.id === p.itemId));
    if (lenient && !chosen.length) continue;
    if (g.kind === 'single') {
      if (chosen.length > 1) throw bad(ileti('hata.secenek.tekSecim', { grup: g.name }), 'option_invalid');
      const item = chosen[0] ? g.items.find((i) => i.id === chosen[0].itemId) : g.items.find((i) => i.isDefault);
      if (!item) {
        if (g.required) throw bad(ileti('hata.secenek.gerekli', { grup: g.name }), 'option_required');
        continue;
      }
      // Seçilmeyen grupta varsayılan yazılır. Tükendiyse: isteğe bağlı grupta seçenek yazılmaz (Normal süt bitti, su
      // yine satılır); zorunlu grupta kasiyer başkasını seçer (409 "Orta tükendi; Şeker seçin")
      if (!chosen[0] && item.soldOut && !g.required) continue;
      refuse(item, chosen[0] ? undefined : g.name);
      out.push(toSelected(g, item, 1));
    } else if (g.kind === 'multi') {
      const unique = [...new Set(chosen.map((c) => c.itemId))];
      if (unique.length > g.maxSelect) throw bad(ileti('hata.secenek.enCok', { grup: g.name, sayi: g.maxSelect }), 'option_invalid');
      if (g.required && unique.length === 0) throw bad(ileti('hata.secenek.gerekli', { grup: g.name }), 'option_required');
      for (const id of unique) {
        const item = g.items.find((i) => i.id === id)!;
        refuse(item);
        out.push(toSelected(g, item, 1));
      }
    } else {
      // Aynı seçenek birden çok kez gönderilirse adetleri toplanır: sınır seçenek başınadır, yirmi kez "+1 shot"
      // yirmi shot olmaz (denetim, 26 Eki 2026)
      const qtyOf = new Map<string, number>();
      for (const c of chosen) {
        const qty = Math.trunc(c.qty ?? 1);
        if (qty < 0) throw bad(ileti('hata.secenek.adet', { grup: g.name }), 'option_invalid');
        qtyOf.set(c.itemId, (qtyOf.get(c.itemId) ?? 0) + qty);
      }
      for (const [id, qty] of qtyOf) {
        const item = g.items.find((i) => i.id === id)!;
        if (qty > item.maxQty) throw bad(ileti('hata.secenek.enCokAdet', { ad: item.name, sayi: item.maxQty }), 'option_invalid');
        if (qty > 0) {
          refuse(item);
          out.push(toSelected(g, item, qty));
        }
      }
    }
  }
  const known = new Set(sp.groups.flatMap((g) => g.items.map((i) => i.id)));
  const unknown = picked.find((p) => !known.has(p.itemId));
  if (unknown) throw bad(ileti('hata.secenek.yabanci'), 'option_invalid');
  return out;
}

/**
 * Seçeneği kasada Tükendi yapar ya da satışa açar (yulaf sütü bitti). Yalnız AsilPOS'ta: siteye ve uygulamaya gitmez
 * (sözleşmede böyle bir alan yok), menü senkronu ve yönetimdeki grup düzenlemesi dokunmaz; site grubunun seçeneği de
 * işaretlenir. Durumu zaten istenen gibi olan seçenekte bir şey yazılmaz (iki kasa aynı anda bastıysa)
 */
export function setOptionSoldOut(t: Tx, fx: Effects, itemId: string, soldOut: boolean, actor: { id: string; name: string }): { changed: boolean } {
  const item = t.select().from(schema.optionItems).where(eq(schema.optionItems.id, itemId)).get();
  if (!item?.active) throw notFound('Seçenek');
  if (item.soldOut === soldOut) return { changed: false };
  const group = t.select({ name: schema.optionGroups.name }).from(schema.optionGroups).where(eq(schema.optionGroups.id, item.groupId)).get();
  t.update(schema.optionItems).set({ soldOut }).where(eq(schema.optionItems.id, itemId)).run();
  fx.audit(t, {
    userId: actor.id,
    action: 'menu.option_sold_out',
    entity: 'option_item',
    entityId: itemId,
    message: `${actor.name}: ${item.name}${group ? ` (${group.name})` : ''} ${soldOut ? 'tükendi' : 'satışa açıldı'}`,
    data: { soldOut },
  });
  fx.emit({ topic: 'menu', kind: soldOut ? 'option.sold_out' : 'option.available', byUserId: actor.id });
  return { changed: true };
}

function toSelected(g: Group, item: Item, qty: number): SelectedOption {
  return { groupId: g.id, group: g.name, groupKey: g.extKey, itemId: item.id, name: item.name, code: item.code, price: item.price, qty };
}

/**
 * Fişte görünen seçenek metni. İsteğe bağlı gruplarda ücretsiz varsayılan (Normal süt, Yoğun kavrum, Şurup yok)
 * yazılmaz; zorunlu gruplarda (Türk kahvesi şekeri gibi) seçim her zaman yazılır.
 */
export function optionsText(opts: SelectedOption[], groupsDefaults: Map<string, string>, requiredGroups: Set<string> = new Set()): string {
  const parts: string[] = [];
  for (const o of opts) {
    if (groupsDefaults.get(o.groupId) === o.itemId && o.price === 0 && !requiredGroups.has(o.groupId)) continue;
    if (o.groupKey === 'extraShot') parts.push(o.qty > 1 ? `+${o.qty} shot` : '+1 shot');
    else if (o.groupKey === 'sugar') parts.push(`${o.qty} şeker`);
    else if (o.groupKey === 'roast') parts.push(`${o.name} kavrum`);
    else parts.push(o.qty > 1 ? `${o.qty}× ${o.name}` : o.name);
  }
  return parts.join(' · ');
}

export function defaultsOf(sp: SaleProduct): Map<string, string> {
  const m = new Map<string, string>();
  for (const g of sp.groups) {
    const d = g.items.find((i) => i.isDefault);
    if (d) m.set(g.id, d.id);
  }
  return m;
}

export function requiredOf(sp: SaleProduct): Set<string> {
  return new Set(sp.groups.filter((g) => g.required).map((g) => g.id));
}

export function optionsUnitTotal(opts: SelectedOption[]): number {
  return opts.reduce((a, o) => a + o.price * o.qty, 0);
}

/**
 * Şu an geçerli happy hour indirimi (yüzde); kural eşleşmesi istemcinin tahminiyle ortak (`happyHourPercentAt`). Mağaza
 * şubesinde happy hour yok (KP-12, kapı `secenek`): kafe iken açılmış kural kayıtta kalır, fiyata binmez
 */
export function happyHourPercent(t: Tx | DB, product: Product, nowMs = Date.now()): number {
  if (!kasadaAcik('secenek', t)) return 0;
  const rules = t.select().from(schema.happyHours).where(eq(schema.happyHours.active, true)).all();
  return rules.length ? happyHourPercentAt(rules, product, nowMs) : 0;
}

/**
 * lafmaliyet satış listesindeki ad: tek boylu üründe posName'i, iki boylu üründe posName taban ad + boy eki; posName
 * yoksa "AD BOYEKİ". Kural `shared/pos-name.ts`'te (docs/03-ENTEGRASYON.md §3.1). Büyük harf şubenin ülkesinin kuralıyla
 * (uygulanan şube profilinin `ulke`'si; profili gelmemiş kasada Türkiye, bugünkü gibi): kalem bununla satışta donar
 */
export function posNameFor(product: Pick<Product, 'name' | 'posName' | 'priceL'>, size: Size, t: Tx | DB = db): string {
  return posNameOf(product, size, getSettings().posSizeSuffix, kasaProfili(t).ulke);
}

/** Ürünün istasyonu: ürüne özel, yoksa kategorininki */
export function stationFor(product: Product, category: Category): string | null {
  return product.stationId ?? category.stationId ?? null;
}
