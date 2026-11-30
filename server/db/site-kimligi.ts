import { and, eq, isNotNull, isNull, sql } from 'drizzle-orm';
import { schema, tx } from './client';

/**
 * Siteden gelen ürünlerin laffogato.net kimliğini kendi sütununa (`site_menu_id`) kopyalar. Göç yalnız sütunu ve dizini
 * ekler; bu sürümden önce kurulmuş kasada sütun boştur. Her açılışta çağrılır (sunucu, tarayıcı demosu ve testler aynı
 * yoldan): tek işlem, yalnız boş olanlar yazılır, ikinci çağrı hiçbir satıra dokunmaz. Bir önceki sürüme dönülüp
 * yeniden güncellenirse arada siteden gelen yeni ürünler de dolar. Kimliği başka bir ürün taşıyorsa (aynı site kalemi
 * iki üründe olamaz) satır atlanır: açılış kısıt hatasıyla durmaz. Döndürür: doldurulan ürün sayısı.
 */
export function fillSiteMenuIds(): number {
  const p = schema.products;
  return tx(
    (t) =>
      t
        .update(p)
        .set({ siteMenuId: sql`${p.extId}` })
        .where(and(eq(p.extSource, 'laffogato'), isNotNull(p.extId), isNull(p.siteMenuId), sql`not exists (select 1 from products o where o.site_menu_id = ${p.extId})`))
        .run().changes,
  );
}
