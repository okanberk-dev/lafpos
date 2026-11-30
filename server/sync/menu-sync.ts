import { eq, isNotNull } from 'drizzle-orm';
import { db, schema, tx } from '../db/client';
import { Effects } from '../lib/effects';
import { requireSiteLinked } from './laffogato-link';
import { applyMenu, cdnStale, fetchPanelMenu, fetchPublicMenu, type MenuPreview, type PanelRead, panelKipiSiteEsitlemesi, previewMenu, recordMenuSync } from './laffogato-menu';
import { panelMenuKaydiKipi } from './panel-menu';
import { settleSiteWrites, withSiteMenuLock } from './site-outbox';

let running: Promise<unknown> | null = null;

function stations() {
  const all = db.select().from(schema.stations).where(eq(schema.stations.active, true)).all();
  return { barStationId: all.find((s) => s.kind === 'bar')?.id ?? null, kitchenStationId: all.find((s) => s.kind === 'mutfak')?.id ?? null };
}

/**
 * Site menüsünü çeker; `apply` true ise uygular. Aynı anda tek senkron çalışır.
 * Otomatik senkron (zamanlayıcı) uygular ve değişiklikleri denetim kaydına yazar; elle senkron önce önizler.
 */
export async function runMenuSync(opts: {
  apply: boolean;
  force?: boolean;
  /**
   * İşarete bağlı adres (`fetchPublicMenu`): sitenin değişen menü işareti ya da elle eşitlemede zaman. ETag'siz okunur,
   * CDN'in eski kopyası atlanır (AGENTS.md kural 6)
   */
  fresh?: string | null;
  userId?: string | null;
  userName?: string;
}): Promise<{
  status: 'degismedi' | 'onizleme' | 'uygulandi';
  preview?: MenuPreview;
  result?: { created: number; updated: number; deactivated: number; reactivated: number; removed: number; restored: number };
  /** İmzalı panel alınamadı: ad, KDV ve yeni ürünler uygulandı; Satışta bilgisi ve bağlı ürünlerin fiyatı değişmedi */
  warning?: string;
  /** CDN'deki herkese açık liste bayat: çağıran kısa süre sonra bir kez ETag'siz yeniden eşitler (aynı kalemler için bir kez) */
  cdnStale?: boolean;
  /** Bayatlığın kalemleri (sitenin kimlikleri, sıralı): panelde satışta, listede yok; kasada olmayan yeni kalem dahil */
  staleIds?: string[];
}> {
  // Bağlantı yoksa (LAFFOGATO_URL) hiçbir istek gitmez; durum kaydına hata da yazılmaz, "kurulmadı" hata değildir
  requireSiteLinked();
  if (running) await running.catch(() => undefined);
  const job = (async () => {
    try {
      // Herkese açık menü kilidin dışında (CDN, ETag): Tükendi dokunuşu bu isteği beklemez
      const fetched = await fetchPublicMenu({ force: opts.force, fresh: opts.fresh });
      if (fetched.status === 'degismedi') {
        recordMenuSync({ changes: 0 });
        return { status: 'degismedi' as const };
      }
      // Panel okuması ile uygulama siteye Satışta yazımlarıyla aynı kilitte: istek yoldayken kasada basılan Tükendi,
      // yazımdan önceki panel görüntüsüyle geri alınmaz (server/sync/site-outbox.ts)
      return await withSiteMenuLock(async () => {
        // Anahtar varken Satışta bilgisinin ve fiyatın taze kaynağı imzalı panel (CDN'deki liste bayat olabilir; şubesiz
        // ya da eski sitede herkese açık liste Tuzla'nın). Alınamazsa ad, KDV ve yeni ürünler yine
        // uygulanır, ürünlerin Satışta bilgisine ve bağlı ürünlerin fiyatına dokunulmaz (son imzalı fiyat kalır); hata
        // durum kaydına düşer (Entegrasyon) ve ETag yazılmaz, sonraki tur yeniden dener
        let read: PanelRead | null = null;
        let panelError: string | null = null;
        try {
          read = await fetchPanelMenu();
        } catch (e) {
          panelError = e instanceof Error ? e.message : String(e);
        }
        const panel = read?.items ?? null;
        const keep = panelError !== null;
        const held = keep ? new Set<string>() : settleSiteWrites(db, panel);
        // Menünün kaynağı Asil yönetim paneliyse (`panel` kipi) site eşitlemesi daralır: yalnız seçenek grupları ve
        // site kimliği olan ürünlerin Satışta bilgisi; ürün açılmaz, ad ve fiyat yazılmaz, ürün menüden kaldırılmaz
        // (laffogato-menu.ts `panelKipiSiteEsitlemesi`). Kip kilidin içinde, uygulamadan hemen önce okunur; kayıttaki
        // kipten: panel bağlantısı kalksa da `panel`deki kasada site eşitlemesi dar kalır (ikiz açmaz, eski site ürününü yazmaz)
        const panelKipi = panelMenuKaydiKipi() === 'panel';
        // Eksiksiz imzalı listede hiç olmayan bağlı kalem sitede silinmiştir: ürünü menüden kaldırılır (K8; yalnız geniş eşitlemede)
        const tam = read?.tam ?? false;
        const preview = panelKipi ? panelKipiSiteEsitlemesi(db, fetched.menu, { panel, keep, held }, false).preview : previewMenu(db, fetched.menu, { panel, keep, held, tam });
        // Kasada olan site kalemleri site kimliğiyle sayılır (ürünü kim yönetirse yönetsin). `panel` kipinde yeni ürün siteden
        // açılmadığı için bayat liste yeniden eşitleme istemez
        const stale = panelKipi ? [] : cdnStale(db.select({ extId: schema.products.siteMenuId }).from(schema.products).where(isNotNull(schema.products.siteMenuId)).all(), fetched.menu, panel);
        const warning = panelError ? `Satışta ve fiyat bilgisi alınamadı, ürünlerin Satışta durumu ve fiyatı değişmedi: ${panelError}` : null;
        if (!opts.apply) return { status: 'onizleme' as const, preview, ...(warning ? { warning } : {}) };
        const fx = new Effects();
        const result = tx((t) => {
          // Dar eşitleme ürünü menüden kaldırmaz ve geri almaz: `removed` ve `restored` yalnız geniş eşitlemede (applyMenu)
          const r = panelKipi ? { ...panelKipiSiteEsitlemesi(t, fetched.menu, { panel, keep, held }, true).result, removed: 0, restored: 0 } : applyMenu(t, fetched.menu, { ...stations(), panel, keep, held, tam });
          if (preview.changes.length || preview.newCategories.length) {
            fx.audit(t, {
              userId: opts.userId ?? null,
              action: 'menu.sync',
              message: `Site menüsü ${opts.userName ? `${opts.userName} tarafından ` : ''}eşitlendi: ${preview.changes.length} değişiklik (${r.created} yeni, ${r.deactivated} satışta değil${r.reactivated ? `, ${r.reactivated} yeniden satışta` : ''}${r.removed ? `, ${r.removed} şubenin menüsünden kaldırıldı` : ''}${r.restored ? `, ${r.restored} yeniden menüde` : ''})${warning ? '; Satışta ve fiyat bilgisi alınamadı' : ''}`,
              data: { changes: preview.changes.slice(0, 100) },
            });
          }
          return r;
        });
        // ETag liste bayat görünse de yazılır: CDN yenilenince ETag değişir, sonraki yoklama taze listeyi alır (kısa süre
        // sonra bir kez ETag'siz de eşitlenir). Şubeyi yok sayan eski sitede herkese açık liste ana şubenin (Tuzla)
        // Satışta'sını gösterir: Marina'da satılan, Tuzla'da tükenen ürün listede yoktur ve "bayat" görünür; ETag
        // yazılmasaydı her 15 dakikalık yoklama tam liste ve imzalı panel okuması isterdi (laffogato src/lib/mobile/menu.ts).
        // ETag adresinin şubesiyle yazılır: yoklama onu yalnız aynı şubenin adresine gönderir (`m` yanıtı değiştirmez)
        // Şube fiyatının bir sonraki anı uygulanan imzalı okumadan (server/jobs.ts o ana bir eşitleme kurar)
        const prices = read ? { prices: { nextPriceAt: read.nextPriceAt, readAt: read.readAt, readLocalAt: read.readLocalAt }, homeBranch: read.homeBranch } : {};
        recordMenuSync(warning ? { changes: preview.changes.length, error: warning } : { etag: fetched.etag, etagBranch: fetched.branch, changes: preview.changes.length, ...prices });
        fx.emit({ topic: 'menu', kind: 'menu.synced' });
        fx.emit({ topic: 'sync', kind: 'menu.synced' });
        fx.flush();
        return { status: 'uygulandi' as const, preview, result, ...(warning ? { warning } : {}), ...(stale.length ? { cdnStale: true, staleIds: stale } : {}) };
      });
    } catch (e) {
      recordMenuSync({ error: e instanceof Error ? e.message : String(e) });
      throw e;
    }
  })();
  running = job;
  try {
    return await job;
  } finally {
    running = null;
  }
}
