import { tx } from '../db/client';
import { Effects } from '../lib/effects';
import { HttpError } from '../lib/http';
import { PANEL_ADI } from '@shared/platform-panel';
import { siteLinked } from './laffogato-link';
import { runMenuSync } from './menu-sync';
import { panelMenuDurumu, panelMenuEsitle, panelMenuKalan, panelMenuKipi } from './panel-menu';

/**
 * "Menüyü yenile" (K8; menü yönetimi tasarımı §5.2, `POST /api/sync/menu/refresh`): satış ekranının İşlemler menüsünde ve
 * Yönetim › Ürünler'de. Her kasa kullanıcısı basabilir (yalnız okur; kasiyer menüyü bayat bulduğunda yönetici
 * beklemesin). Önizlemesiz uygular (otomatik eşitlemenin aynısı), ETag'siz ve zamana bağlı adresle (`&m=<an>`: CDN'in
 * eski kopyası atlanır). Menü panelden de geliyorsa (geçiş dönemi `karma` ya da `panel` kipi) Asil yönetim panelinin menüsü de
 * çekilir (`panel` kipinde site eşitlemesi dardır: yalnız Satışta bilgisi; ad, fiyat ve kaldırma panelden). Gün kapalıyken de
 * çalışır: kullanıcının isteğidir, AGENTS.md kural 6 otomatik isteklere bakar. Yine de sunucuda en sık 30 saniyede bir
 * (bütün kullanıcılar için tek sayaç). Denetim kaydı "menü yenilendi"
 */

/** İki yenileme arası en az süre (bütün kasa kullanıcıları için) */
export const MENU_YENILE_MS = 30_000;

let sonYenileme = 0;

/** Testler için: 30 sn sayacı sıfırlanır */
export function resetMenuYenile() {
  sonYenileme = 0;
}

export interface MenuYenileSonucu {
  /** Siteden: değişmedi ya da uygulandı; site bağlı değilse yok */
  site?: { durum: 'degismedi' | 'uygulandi'; degisiklik: number; uyari?: string } | { durum: 'hata'; hata: string };
  /** Asil yönetim panelinden (`karma` ya da `panel`): değişmedi, uygulandı ya da hata */
  panel?: { durum: 'degismedi' | 'uygulandi' | 'hata' | 'atlandi' | 'kip'; degisiklik: number };
  /** Kullanıcıya gösterilecek tek satır */
  metin: string;
}

/** Yenilenecek bir liste var mı: menü siteden ya da Asil yönetim panelinden geliyor (açılış verisinde `menuYenile`) */
export const menuYenilenir = () => siteLinked() || panelMenuKipi() !== 'site';

function bagliOlmali() {
  if (!menuYenilenir()) throw new HttpError(409, 'Bu kasa menüyü siteden ya da Asil yönetim panelinden almıyor; yenilenecek bir şey yok', 'menu_bagli_degil');
}

/** Son "Menüyü yenile"den sonra kalan süre (ms); kasanın saati geri alındıysa beklenmez */
const yenilemeKalan = (now: number) => MENU_YENILE_MS - Math.abs(now - sonYenileme);

/** Menüyü hemen yeniler. Bağlantı yoksa 409, 30 sn içinde ikinci basış 429; iki kaynak da alınamadıysa 502 */
export async function menuyuYenile(user: { id: string; name: string }, now = Date.now()): Promise<MenuYenileSonucu> {
  bagliOlmali();
  const site = siteLinked();
  const panel = panelMenuKipi() !== 'site';
  const kalan = yenilemeKalan(now);
  if (kalan > 0) throw new HttpError(429, `Menü az önce yenilendi; ${Math.ceil(kalan / 1000)} saniye sonra yeniden deneyin`, 'menu_yenile_sik');
  sonYenileme = now;

  const out: MenuYenileSonucu = { metin: '' };
  if (site) {
    try {
      const r = await runMenuSync({ apply: true, force: true, fresh: String(now), userId: user.id, userName: user.name });
      out.site = { durum: r.status === 'uygulandi' ? 'uygulandi' : 'degismedi', degisiklik: r.preview?.changes.length ?? 0, ...(r.warning ? { uyari: r.warning } : {}) };
    } catch (e) {
      out.site = { durum: 'hata', hata: e instanceof Error ? e.message : String(e) };
    }
  }
  if (panel) {
    const r = await panelMenuEsitle({ now });
    out.panel = { durum: r.durum, degisiklik: r.changes?.length ?? 0 };
  }

  const siteHata = out.site?.durum === 'hata';
  const panelHata = out.panel?.durum === 'hata';
  if ((!out.site || siteHata) && (!out.panel || panelHata)) {
    const neden = out.site?.durum === 'hata' ? out.site.hata : `${PANEL_ADI}nden menü alınamadı`;
    throw new HttpError(502, `Menü yenilenemedi: ${neden}. Kasa son menüyle sürüyor`, 'menu_yenile');
  }
  const degisiklik = (out.site && out.site.durum !== 'hata' ? out.site.degisiklik : 0) + (out.panel?.degisiklik ?? 0);
  const eksik = siteHata ? ' Site menüsü alınamadı.' : panelHata ? ` ${PANEL_ADI}nden menü alınamadı.` : '';
  const uyari = out.site && out.site.durum !== 'hata' && out.site.uyari ? ` ${out.site.uyari}` : '';
  out.metin = `${degisiklik ? `Menü yenilendi: ${degisiklik} değişiklik.` : 'Menü yenilendi; değişiklik yok.'}${eksik}${uyari}`.trim();

  // Denetim kaydı (kural 4): kim yeniledi; ürün değişiklikleri eşitlemenin kendi kaydında ("menü senkronu")
  const fx = new Effects();
  tx((t) => {
    fx.audit(t, {
      userId: user.id,
      action: 'menu.refresh',
      entity: 'settings',
      entityId: 'menu',
      message: `${user.name} menüyü yeniledi: ${degisiklik} değişiklik${siteHata ? '; site menüsü alınamadı' : ''}${panelHata ? `; ${PANEL_ADI}nden menü alınamadı` : ''}`,
      data: { site: out.site ?? null, panel: out.panel ?? null },
    });
  });
  fx.flush();
  return out;
}

/** Stok belgesi için yenilemenin sonucu: `degisti` kasadaki ürünlere bir şey yazıldı, `bekleMs` yenilemeye kalan süre */
export type UrunYenileme = { durum: 'yenilendi'; degisti: boolean } | { durum: 'bekle'; bekleMs: number } | { durum: 'hata'; hata: string };

/**
 * Ürünü kasada olmayan stok belgesi için "Menüyü yenile" (server/sync/stok-belgesi.ts). Belgeleri alan kişi ürünleri ayrıca
 * istemediğinden kendiliğinden eşitlemelerin aralığı da geçerlidir (menü ucuna 60 sn'de bir, panelin `Retry-After`'ı): erken
 * basış hata değil, kalan süredir. Ürün panelden gelir: panel alınamadıysa sitenin alınması yetmez, neden durum kartınınkidir
 */
export async function belgeIcinYenile(user: { id: string; name: string }, now = Date.now()): Promise<UrunYenileme> {
  bagliOlmali();
  const panel = panelMenuKipi() !== 'site';
  const bekleMs = Math.max(0, yenilemeKalan(now), panel ? panelMenuKalan(now) : 0);
  if (bekleMs) return { durum: 'bekle', bekleMs };
  try {
    const r = await menuyuYenile(user, now);
    if (r.panel?.durum !== 'hata' && r.panel?.durum !== 'atlandi') return { durum: 'yenilendi', degisti: r.panel?.durum === 'uygulandi' || r.site?.durum === 'uygulandi' };
  } catch (e) {
    if (!panel) return { durum: 'hata', hata: e instanceof Error ? e.message : String(e) };
  }
  const d = panelMenuDurumu();
  return { durum: 'hata', hata: d.lastError ?? d.not ?? d.kipHata ?? `${PANEL_ADI}nden menü alınamadı` };
}
