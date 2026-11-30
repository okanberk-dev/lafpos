import { and, eq, isNotNull, sql } from 'drizzle-orm';
import { tl } from '@shared/money';
import { MENU_ISARET_DESENI, type MenuKipi, menuKaynagiMetni, menuKipiOku, type PanelMenuDurumu, type UygulananKip } from '@shared/panel-menu';
import { PANEL_ADI } from '@shared/platform-panel';
import { posEnv } from '@shared/pos-env';
import { db, schema, type Tx, tx } from '../db/client';
import { env } from '../env';
import { Effects } from '../lib/effects';
import { ulid } from '../lib/ids';
import { getSyncState, setSyncState } from '../lib/settings';
import { signedFetch } from '../lib/signature';
import { kasaSubesi } from '../lib/sube';
import { getOpenDay } from '../services/orders';
import { siteLinked } from './laffogato-link';

/**
 * Menünün Asil yönetim panelinden alınması (docs/03-ENTEGRASYON.md §4e). Kasa şubesinin menüsünü panelin menü ucundan
 * (`GET /api/panel/pos/menu`, şubenin kasa anahtarıyla imzalı, koşullu) çeker ve kaynağı `panel` olan ürünleri yönetir.
 *
 * - **Kip** (şubenin panel ayarı): `site` (varsayılan) iken menü ucuna HİÇ istek gitmez, kasa bugünkü gibi çalışır.
 *   `karma`: site eşitlemesi aynen sürer; panel eşitlemesi yalnız siteye bağlı OLMAYAN kalemleri yönetir (aynı ürün iki
 *   kaynaktan gelmez). `panel` bu sürümde uygulanmaz: kasa kipini değiştirmez, durum kartında söyler. Kip yalnız
 *   panelin açıkça söylediği değerle değişir: alanı olmayan yanıt (eski panel), tanınmayan değer ve 404 kipi oynatmaz.
 *   `karma`ya geçiş gün kapalıyken ve adlı yedekten sonra; `site`ye dönüş hemen (yalnız istekler durur, ürün yazılmaz).
 * - **Tetik:** kendi zamanlayıcısı yok. 10 dakikalık bağlantı sorusunun yanıtındaki `menu.isaret` kasanın son
 *   uyguladığından farklıysa, gün açılınca, kasa yeniden başlayınca ve şubenin fiyat anında birer kez; istekler arası en
 *   az 60 sn; gün kapalıyken çekilmez (AGENTS.md kural 6).
 * - **Yazım** tek veritabanı işlemi: yarıda kesilirse eski menü ve eski işaret kalır. Ürün silinmez: şubenin menüsünden
 *   kaldırılan `ext_removed_at` ile işaretlenir, geri gelince işaret kalkar. Kasanın alanlarına (Tükendi, Gizle, istasyon,
 *   kısa ad, renk, porsiyon, sıra) dokunulmaz. Açık adisyon etkilenmez: kalem fiyatı ve KDV'yi eklendiği anda taşır.
 * - Eşitleme hatası satışı durdurmaz: hiçbir satış yolu bu dosyayı beklemez; hata durum kartına insan diliyle düşer.
 */

const STATE = 'panel.menu';
/** Menü ucuna iki istek arası en az süre (zorunlu eşitlemelerin tabanı, server/jobs.ts `MARKER_SYNC_MIN_MS` ile aynı) */
export const PANEL_MENU_MIN_MS = 60_000;
/** Uç yokken (404: eski panel ya da panel geri alındı) yeniden deneme aralığı */
export const PANEL_MENU_YOK_MS = 60 * 60_000;
/** Hız sınırı (429) `Retry-After` göndermezse beklenen süre: panelin penceresi */
export const PANEL_MENU_HIZ_MS = 60_000;
/** Şubenin fiyat anından bu kadar sonra tek çekim (iki saat arasındaki küçük kayma için pay) */
export const PANEL_MENU_FIYAT_GECIKME_MS = 5_000;
/** Bundan uzak fiyat anı zamanlayıcıya kurulmaz (`setTimeout` 24,8 günden uzunu hemen çalıştırır) */
const FIYAT_UFKU_MS = 24 * 3600_000;
/** İki saat arasındaki fark bundan büyükse yok sayılır (imza 5 dakikadan büyük kaymayı zaten reddeder) */
const SAAT_KAYMASI_MS = 10 * 60_000;
/** Tamamlanmayan listede (2.000 kalemi aşan şube) en çok bu kadar sayfa; hız sınırının (dakikada 12) altında */
const SAYFA_SINIRI = 5;
/** Kabul edilen KDV oranları (panelin satış kalemi: 0, 1, 10, 20) */
export const PANEL_KDV = [0, 1, 10, 20] as const;
/** Kuruş üst sınırı: yönetim ekranının `kurus` kuralıyla aynı */
const FIYAT_UST = 1_000_000_000;

const KALEM_KIMLIGI = /^[A-Za-z0-9_-]{1,40}$/;
const KATEGORI_ANAHTARI = /^[a-z0-9][a-z0-9_-]{0,39}$/;
const SITE_KIMLIGI = /^[A-Za-z0-9_-]{1,64}$/;

/** `sync_state` › `panel.menu` */
interface Durum {
  /** Kasanın uyguladığı kip (kayıt yoksa `site`) */
  kip?: UygulananKip;
  kipAt?: number;
  /** Panelin son söylediği kip; tanınmayan değer null */
  istenen?: MenuKipi | null;
  /** Gün kapanınca uygulanacak kip */
  bekleyen?: UygulananKip | null;
  kipHata?: string | null;
  /** Kip değişmeden önce alınan yedeğin dosya adı */
  yedek?: string | null;
  /** Son bağlantı yanıtında `menu` alanı var mıydı (yoksa panel eski: menü ucuna gidilmez) */
  alan?: boolean;
  /** Bağlantı yanıtının söylediği son işaret */
  isaret?: string | null;
  /** Kasanın bütünüyle uyguladığı son işaret (koşullu isteğin `If-None-Match`'i, kasanın raporu) */
  uygulanan?: string | null;
  /** Çekimi sonuçlanan son bağlantı işareti: aynı işaret ikinci kez çekilmez */
  gorulen?: string | null;
  lastCheckAt?: number;
  lastSuccessAt?: number;
  lastError?: string | null;
  lastErrorAt?: number;
  lastChanges?: number;
  not?: string | null;
  uyari?: string | null;
  /** Bu andan önce menü ucuna gidilmez (429, 404) */
  retryAt?: number;
  /** Son tam listede olmayan, henüz kaldırılmamış panel ürünleri (kalem kimlikleri): ikinci çekimde de yoksa kaldırılır */
  eksik?: string[];
  /** Şubenin sıradaki fiyat anı, kasanın saatiyle (ms; pay dahil) */
  nextPriceAt?: number | null;
}

const oku = (): Durum => getSyncState<Durum>(STATE) ?? {};
/** Kayıttaki kip; kayıt yoksa ya da tanınmayan bir değer yazılıysa `site` */
const kipOf = (d: Durum): UygulananKip => (d.kip === 'karma' ? 'karma' : 'site');

/** Yalnız değişen durumu yazar: kip `site` iken her bağlantı sorusu veritabanına yazmasın */
function yaz(patch: Partial<Durum>): Durum {
  const prev = oku();
  const next = { ...prev, ...patch };
  if (JSON.stringify(prev) !== JSON.stringify(next)) setSyncState(STATE, next);
  return next;
}

/** Kasa panele bağlı mı: panel adresi ve anahtarı tanımlı, şube seçili (bağlantı sorusunun ön koşulları) */
export const panelMenuBagli = () => !!env.lafmaliyetUrl && env.lafmaliyetToken.length >= 32 && !!kasaSubesi();

/** Kasanın uyguladığı kip. Panel bağlantısı olmayan kasa `site` gibi davranır */
export function panelMenuKipi(): UygulananKip {
  return panelMenuBagli() ? kipOf(oku()) : 'site';
}

// ─── Yanıtın doğrulanması (saf) ─────────────────────────────────────────────

export interface PanelKategorisi {
  key: string;
  name: string;
  sort: number;
  /** Siteye bağlı kategoride sitenin kategori anahtarı: kasadaki site kategorisi yeniden kullanılır */
  siteKey: string | null;
}

export interface PanelKalemi {
  id: string;
  rev: number;
  name: string;
  category: string;
  kdv: number;
  priceMinor: number;
  /** 0 = tek boy */
  priceMinorL: number;
  onMenu: boolean;
  sort: number;
  siteMenuId: string | null;
  service: boolean;
}

export interface AtlananKalem {
  id: string | null;
  ad: string | null;
  neden: string;
}

export interface PanelMenuListesi {
  kaynak: MenuKipi;
  isaret: string;
  complete: boolean;
  nextAfter: string | null;
  now: string | null;
  nextPriceAt: string | null;
  categories: Map<string, PanelKategorisi>;
  items: PanelKalemi[];
  /** Listede kimliği okunan her kalem (bozuk olanlar dahil): bozuk gelen kalemin ürünü "listeden düştü" sayılmaz */
  gorulenler: string[];
  /** Kimliği okunamayan kalem sayısı: varsa bu listeyle hiçbir ürün kaldırılmaz */
  kimliksiz: number;
  atlanan: AtlananKalem[];
}

const nesne = (v: unknown): Record<string, unknown> | null => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : null);
const tamSayi = (v: unknown): v is number => typeof v === 'number' && Number.isInteger(v);
const kisa = (v: unknown) => String(v).replace(/\s+/g, ' ').slice(0, 24);

function kategoriOku(raw: unknown): PanelKategorisi | null {
  const o = nesne(raw);
  if (!o || typeof o.key !== 'string' || !KATEGORI_ANAHTARI.test(o.key)) return null;
  const name = typeof o.name === 'string' ? o.name.trim() : '';
  if (!name || name.length > 60) return null;
  if (o.sort !== undefined && !tamSayi(o.sort)) return null;
  if (o.siteKey !== undefined && o.siteKey !== null && (typeof o.siteKey !== 'string' || !KATEGORI_ANAHTARI.test(o.siteKey))) return null;
  return { key: o.key, name, sort: tamSayi(o.sort) ? o.sort : 0, siteKey: typeof o.siteKey === 'string' ? o.siteKey : null };
}

/**
 * Tek kalem: eksik ya da bozuk alanı olan kalem bütünüyle atlanır (yarım, sıfır fiyatla ya da geçersiz KDV ile yazılmaz).
 * Bilinmeyen alanlar okunmaz. `siteMenuId` alanı zorunludur (boşsa `null`): alan hiç yoksa kalemin siteye bağlı olup
 * olmadığı bilinemez, siteden gelen bir ürünün ikizi açılabilirdi
 */
function kalemOku(raw: unknown, categories: Map<string, PanelKategorisi>, seen: Set<string>): { ok: true; item: PanelKalemi } | { ok: false; id: string | null; ad: string | null; neden: string } {
  const o = nesne(raw);
  if (!o) return { ok: false, id: null, ad: null, neden: 'kalem okunamadı' };
  const id = typeof o.id === 'string' && KALEM_KIMLIGI.test(o.id) ? o.id : null;
  const ad = typeof o.name === 'string' && o.name.trim() ? o.name.trim().slice(0, 60) : null;
  const red = (neden: string) => ({ ok: false as const, id, ad, neden });
  if (!id) return red('kimliği yok ya da bozuk');
  if (seen.has(id)) return red('aynı kimlik listede iki kez');
  if (!tamSayi(o.rev) || o.rev < 0) return red('sürümü (rev) geçersiz');
  const name = typeof o.name === 'string' ? o.name.trim() : '';
  if (!name || name.length > 120) return red('adı boş ya da çok uzun');
  if (typeof o.category !== 'string' || !categories.has(o.category)) return red('kategorisi listede yok');
  if (!tamSayi(o.kdv) || !(PANEL_KDV as readonly number[]).includes(o.kdv)) return red(`KDV oranı geçersiz (${kisa(o.kdv)})`);
  if (!tamSayi(o.priceMinor) || o.priceMinor <= 0 || o.priceMinor > FIYAT_UST) return red(`fiyatı geçersiz (${kisa(o.priceMinor)})`);
  if (!tamSayi(o.priceMinorL) || o.priceMinorL < 0 || o.priceMinorL > FIYAT_UST) return red(`L fiyatı geçersiz (${kisa(o.priceMinorL)})`);
  if (typeof o.onMenu !== 'boolean') return red('menüde olup olmadığı belirtilmemiş');
  if (o.sort !== undefined && o.sort !== null && !tamSayi(o.sort)) return red('sırası geçersiz');
  const siteMenuId = o.siteMenuId === null ? null : typeof o.siteMenuId === 'string' && SITE_KIMLIGI.test(o.siteMenuId) ? o.siteMenuId : undefined;
  if (siteMenuId === undefined) return red('site kimliği alanı yok ya da bozuk');
  if (o.service !== undefined && typeof o.service !== 'boolean') return red('hizmet bilgisi bozuk');
  return {
    ok: true,
    item: {
      id,
      rev: o.rev,
      name,
      category: o.category,
      kdv: o.kdv,
      priceMinor: o.priceMinor,
      priceMinorL: o.priceMinorL,
      onMenu: o.onMenu,
      sort: tamSayi(o.sort) ? o.sort : 0,
      siteMenuId,
      service: o.service === true,
    },
  };
}

const isoAn = (v: unknown): string | null => (typeof v === 'string' && Number.isFinite(Date.parse(v)) ? v : null);

/**
 * Menü ucunun 200 yanıtı (panel `src/server/asilpos/menu.ts` › `servePosMenu`): `{ version: 1, now, sube, kaynak,
 * isaret, nextPriceAt, complete, nextAfter?, imageBase, categories, items }`. Zarf tanınmıyorsa (sürüm, şube, kip,
 * işaret, listeler) hiçbir şey uygulanmaz; kalemler tek tek doğrulanır, bozuk kalem atlanır, kalanlar uygulanır.
 * Görsel (`image`, `imageBase`) bu sürümde okunmaz
 */
export function panelMenuOku(json: unknown, sube: string): { ok: true; liste: PanelMenuListesi } | { ok: false; hata: string } {
  const o = nesne(json);
  const bicim = `${PANEL_ADI}nin menü yanıtı beklenen biçimde değil; menü uygulanmadı, kasa son menüyle sürüyor`;
  if (!o) return { ok: false, hata: bicim };
  if (o.version !== 1) return { ok: false, hata: `${PANEL_ADI}nin menü yanıtı tanınmayan biçimde (sürüm ${kisa(o.version)}); menü uygulanmadı. AsilPOS güncellenince alınır` };
  if (typeof o.sube === 'string' && o.sube !== sube) return { ok: false, hata: `${PANEL_ADI} başka şubenin menüsünü gönderdi (${kisa(o.sube)}); bu kasanın şubesi ${sube}. Menü uygulanmadı` };
  const kaynak = menuKipiOku(o.kaynak);
  if (!kaynak) return { ok: false, hata: `${PANEL_ADI} menünün kaynağı için tanınmayan bir değer gönderdi (${kisa(o.kaynak)}); menü uygulanmadı, kasa bugünkü gibi sürüyor` };
  if (typeof o.isaret !== 'string' || !MENU_ISARET_DESENI.test(o.isaret)) return { ok: false, hata: bicim };
  if (!Array.isArray(o.categories) || !Array.isArray(o.items)) return { ok: false, hata: bicim };
  const categories = new Map<string, PanelKategorisi>();
  for (const raw of o.categories) {
    const c = kategoriOku(raw);
    if (c && !categories.has(c.key)) categories.set(c.key, c);
  }
  const seen = new Set<string>();
  const items: PanelKalemi[] = [];
  const atlanan: AtlananKalem[] = [];
  let kimliksiz = 0;
  for (const raw of o.items) {
    const r = kalemOku(raw, categories, seen);
    if (r.ok) {
      seen.add(r.item.id);
      items.push(r.item);
      continue;
    }
    if (r.id) seen.add(r.id);
    else kimliksiz++;
    atlanan.push({ id: r.id, ad: r.ad, neden: r.neden });
  }
  const complete = o.complete === true;
  return {
    ok: true,
    liste: {
      kaynak,
      isaret: o.isaret,
      complete,
      nextAfter: !complete && typeof o.nextAfter === 'string' && /^[1-9]\d{0,9}$/.test(o.nextAfter) ? o.nextAfter : null,
      now: isoAn(o.now),
      nextPriceAt: isoAn(o.nextPriceAt),
      categories,
      items,
      gorulenler: [...seen],
      kimliksiz,
      atlanan,
    },
  };
}

// ─── Uygulama (tek işlem) ───────────────────────────────────────────────────

export interface PanelMenuChange {
  kind: 'yeni' | 'fiyat' | 'boy' | 'ad' | 'kdv' | 'kategori' | 'kaldirildi' | 'geri';
  productId: string | null;
  extId: string;
  name: string;
  detail: string;
}

export interface PanelMenuUygulama {
  changes: PanelMenuChange[];
  /** Veritabanına yazılan satır sayısı (ürün ve kategori); 0 ise hiçbir şey yazılmadı */
  writes: number;
  created: number;
  updated: number;
  removed: number;
  restored: number;
  /** Siteye bağlı olduğu için panel eşitlemesinin açmadığı kalem sayısı (o ürünler siteden gelir) */
  siteBagli: number;
  /** Listede olmayan, bu çekimde kaldırılmayan panel ürünleri (sonraki çekimde de yoksa kaldırılır) */
  eksik: string[];
}

const boyMetni = (k: number | null) => (k ? tl(k) : 'yok');

/**
 * Listeyi kasaya uygular (çağıran tek işlemde çalıştırır). Yalnız kaynağı `panel` olan ürünleri ve kategorileri yazar;
 * siteden gelen ve kasada açılan ürünlere dokunmaz.
 *
 * İki kaynak kuralı (`karma`): siteye bağlı kalem (`siteMenuId` dolu) için ürün AÇILMAZ, o ürün siteden gelir. Kasada
 * zaten `panel` kaynaklı duran ürünün kalemi sonradan siteye bağlanırsa ürün panelden yönetilmeye devam eder ve site
 * kimliği sütununa yazılır: site eşitlemesi kimliği taşıyan ürün varken ikizini açmaz (server/sync/laffogato-menu.ts).
 * Kimliği o sırada başka bir ürün taşıyorsa (site eşitlemesi daha önce açmış) panel ürünü yerini ona bırakır: menüden
 * kaldırılmış sayılır. Ürünler adla birleştirilmez: aynı adda iki ayrı kalem iki ayrı üründür.
 *
 * Yalnız değişen satır yazılır (ad, kategori, fiyat, L, KDV, hizmet, site kimliği, `ext_rev`, menüde mi). `onMenu: false`
 * `ext_removed_at` yazar, `true` boşaltır; `active` (Tükendi), `hidden` ve öteki kasa alanları değişmez. Listede hiç
 * olmayan ürün yalnız tam listede ve art arda iki çekimde yoksa kaldırılır; satır silinmez
 */
export function applyPanelMenu(t: Tx, liste: PanelMenuListesi, opts: { now: number; oncekiEksik: readonly string[]; barStationId: string | null }): PanelMenuUygulama {
  const P = schema.products;
  const C = schema.categories;
  const now = opts.now;
  const out: PanelMenuUygulama = { changes: [], writes: 0, created: 0, updated: 0, removed: 0, restored: 0, siteBagli: 0, eksik: [] };
  const yerel = t.select().from(P).where(eq(P.extSource, 'panel')).all();
  const byExt = new Map(yerel.map((p) => [p.extId ?? '', p]));
  // Site kimliğini taşıyan ürünler, kaynak ne olursa olsun: aynı site kalemi iki üründe olamaz (`products_site_menu_idx`)
  const siteSahibi = new Map(
    t
      .select({ id: P.id, site: P.siteMenuId })
      .from(P)
      .where(isNotNull(P.siteMenuId))
      .all()
      .map((r) => [r.site!, r.id]),
  );
  const kategoriAdi = new Map<string, string>();
  const kategoriKimligi = new Map<string, string>();
  const kategori = (key: string): string => {
    const hit = kategoriKimligi.get(key);
    if (hit) return hit;
    const c = liste.categories.get(key)!;
    let id = c.siteKey ? (t.select({ id: C.id }).from(C).where(and(eq(C.extSource, 'laffogato'), eq(C.extKey, c.siteKey))).get()?.id ?? null) : null;
    if (!id) {
      const mine = t.select().from(C).where(and(eq(C.extSource, 'panel'), eq(C.extKey, c.key))).get();
      if (mine) {
        if (mine.name !== c.name || mine.sort !== c.sort) {
          t.update(C).set({ name: c.name, sort: c.sort }).where(eq(C.id, mine.id)).run();
          out.writes++;
        }
        id = mine.id;
      } else {
        id = ulid();
        // Yeni kategori bara gider (site eşitlemesinin varsayılanı); istasyon, renk ve görünürlük sonra kasanındır
        t.insert(C).values({ id, name: c.name, sort: c.sort, stationId: opts.barStationId, customizable: false, extSource: 'panel', extKey: c.key }).run();
        out.writes++;
      }
    }
    kategoriKimligi.set(key, id);
    kategoriAdi.set(id, c.name);
    return id;
  };
  const adOf = (categoryId: string) => kategoriAdi.get(categoryId) ?? t.select({ name: C.name }).from(C).where(eq(C.id, categoryId)).get()?.name ?? 'bilinmeyen kategori';
  const kaldir = (p: (typeof yerel)[number], detail: string) => {
    t.update(P).set({ extRemovedAt: now, updatedAt: now }).where(eq(P.id, p.id)).run();
    out.writes++;
    out.removed++;
    out.changes.push({ kind: 'kaldirildi', productId: p.id, extId: p.extId ?? '', name: p.name, detail });
  };

  for (const i of liste.items) {
    const p = byExt.get(i.id);
    if (i.siteMenuId) {
      if (!p) {
        // Siteye bağlı kalem: ürünü site eşitlemesi açar ve yönetir
        out.siteBagli++;
        continue;
      }
      const sahip = siteSahibi.get(i.siteMenuId);
      if (sahip && sahip !== p.id) {
        if (p.extRemovedAt == null) kaldir(p, 'laffogato.net’e bağlandı: ürün artık siteden geliyor');
        continue;
      }
    }
    const priceL = i.priceMinorL > 0 ? i.priceMinorL : null;
    if (!p) {
      // Hiç gelmemiş ve şubenin menüsünden kaldırılmış kalem için ürün açılmaz
      if (!i.onMenu) continue;
      const id = ulid();
      t.insert(P)
        .values({
          id,
          categoryId: kategori(i.category),
          name: i.name,
          price: i.priceMinor,
          priceL,
          kdvRate: i.kdv,
          isService: i.service,
          // Sıra yalnız ürün ilk gelirken panelin; sonra kasanın
          sort: i.sort,
          active: true,
          extSource: 'panel',
          extId: i.id,
          extRev: i.rev,
          syncedAt: now,
          createdAt: now,
          updatedAt: now,
        })
        .run();
      out.writes++;
      out.created++;
      out.changes.push({ kind: 'yeni', productId: id, extId: i.id, name: i.name, detail: `${tl(i.priceMinor)}${priceL ? ` / ${tl(priceL)}` : ''}` });
      continue;
    }
    const categoryId = kategori(i.category);
    const extRemovedAt = i.onMenu ? null : (p.extRemovedAt ?? now);
    const degisen: PanelMenuChange[] = [];
    const kayit = (kind: PanelMenuChange['kind'], detail: string) => degisen.push({ kind, productId: p.id, extId: i.id, name: i.name, detail });
    if (p.price !== i.priceMinor) kayit('fiyat', `${tl(p.price)} → ${tl(i.priceMinor)}`);
    if ((p.priceL ?? null) !== priceL) kayit('boy', `L: ${boyMetni(p.priceL)} → ${boyMetni(priceL)}`);
    if (p.name !== i.name) kayit('ad', `“${p.name}” → “${i.name}”`);
    if (p.kdvRate !== i.kdv) kayit('kdv', `%${p.kdvRate} → %${i.kdv}`);
    if (p.categoryId !== categoryId) kayit('kategori', `${adOf(p.categoryId)} → ${adOf(categoryId)}`);
    if (p.extRemovedAt == null && extRemovedAt != null) kayit('kaldirildi', 'Şubenin menüsünden kaldırıldı');
    if (p.extRemovedAt != null && extRemovedAt == null) kayit('geri', 'Yeniden şubenin menüsünde');
    const sessiz = p.isService !== i.service || (p.siteMenuId ?? null) !== i.siteMenuId || p.extRev !== i.rev;
    if (!degisen.length && !sessiz) continue;
    t.update(P)
      .set({ categoryId, name: i.name, price: i.priceMinor, priceL, kdvRate: i.kdv, isService: i.service, siteMenuId: i.siteMenuId, extRev: i.rev, extRemovedAt, syncedAt: now, updatedAt: now })
      .where(eq(P.id, p.id))
      .run();
    if (p.siteMenuId && p.siteMenuId !== i.siteMenuId) siteSahibi.delete(p.siteMenuId);
    if (i.siteMenuId) siteSahibi.set(i.siteMenuId, p.id);
    out.writes++;
    out.updated++;
    if (degisen.some((c) => c.kind === 'kaldirildi')) out.removed++;
    if (degisen.some((c) => c.kind === 'geri')) out.restored++;
    out.changes.push(...degisen);
  }

  // Listede hiç olmayan panel ürünleri: yalnız tam ve kimliği okunamayan kalemi olmayan listede; ilk çekimde aday olur,
  // sonraki çekimde de yoksa kaldırılır (panelde kalem silinmiş). Tamamlanmayan liste adayları olduğu gibi bırakır
  if (liste.complete && liste.kimliksiz === 0) {
    const listede = new Set(liste.gorulenler);
    const once = new Set(opts.oncekiEksik);
    for (const p of yerel) {
      if (!p.extId || listede.has(p.extId) || p.extRemovedAt != null) continue;
      if (once.has(p.extId)) kaldir(p, `${PANEL_ADI}nin listesinde artık yok`);
      else out.eksik.push(p.extId);
    }
  } else out.eksik = [...opts.oncekiEksik];
  return out;
}

// ─── Kip ────────────────────────────────────────────────────────────────────

function kipYaz(kip: UygulananKip, now: number, yedek: string | null = null) {
  const fx = new Effects();
  tx((t) => {
    yaz({ kip, kipAt: now, bekleyen: null, kipHata: null, eksik: [], ...(yedek ? { yedek } : {}) });
    fx.audit(t, {
      action: 'menu.kaynak',
      entity: 'settings',
      entityId: 'menu-kaynagi',
      message:
        kip === 'karma'
          ? `Menünün kaynağı değişti: ${menuKaynagiMetni('karma', siteLinked())}. ${PANEL_ADI}nde bu şubeye eklenen ürünler kasaya gelir; siteden gelen ürünler bugünkü gibi${yedek ? ` (önce yedek alındı: ${yedek})` : ''}`
          : `Menünün kaynağı değişti: ${menuKaynagiMetni('site', siteLinked())}. ${PANEL_ADI}nden ürün alınmaz; panelden gelmiş ürünler kasada olduğu gibi kalır`,
      data: { kip, yedek },
    });
  });
  fx.emit({ topic: 'sync', kind: 'panel.menu.kip' });
  fx.flush();
}

/** Panelin söylediği kipten kasanın yapacağı: `site` hemen, `karma` gün kapanınca (bekletilir), ötekiler değişiklik yok */
function kipKarari(d: Durum, istenen: MenuKipi | null, now: number): Partial<Durum> {
  const kip = kipOf(d);
  if (istenen === 'site') {
    if (kip !== 'site') kipYaz('site', now);
    return { bekleyen: null, kipHata: null };
  }
  if (istenen === 'karma' && kip !== 'karma' && d.bekleyen !== 'karma') return { bekleyen: 'karma' };
  return {};
}

/**
 * Bağlantı sorusunun yanıtındaki `menu: { isaret, kaynak }` (panel `GET /api/panel/pos/baglanti`): şubenin menü işareti
 * ve kipi. Alan yoksa (eski ya da geri alınmış panel) kip değişmez ve menü ucuna gidilmez. İstek atmaz
 */
export function panelMenuHaber(json: unknown, now = Date.now()): void {
  const o = nesne(json);
  if (!o || o.ok !== true || !panelMenuBagli()) return;
  const d = oku();
  const menu = nesne(o.menu);
  if (!menu) {
    if (d.alan) yaz({ alan: false });
    return;
  }
  const istenen = menuKipiOku(menu.kaynak);
  const isaret = typeof menu.isaret === 'string' && MENU_ISARET_DESENI.test(menu.isaret) ? menu.isaret : null;
  const karar = kipKarari(d, istenen, now);
  yaz({ alan: true, istenen, ...(isaret ? { isaret } : {}), ...karar });
}

/**
 * Bekleyen kipi uygular: yalnız gün kapalıyken ve adlı yedek alındıktan sonra (`<önek>menu-kaynagi-oncesi-<an>.db`);
 * yedek alınamazsa geçiş yapılmaz, gün kapalıyken sonraki bağlantı sorusunda yeniden denenir
 */
export async function panelKipUygula(opts: { backup?: () => Promise<string>; now?: number } = {}): Promise<boolean> {
  if (oku().bekleyen !== 'karma' || !panelMenuBagli() || getOpenDay(db)) return false;
  let dosya: string;
  try {
    dosya = await (opts.backup ?? (async () => (await import('../jobs')).backupNamed('menu-kaynagi-oncesi')))();
  } catch (e) {
    console.warn('[panel menü] kip uygulanamadı, yedek alınamadı:', e instanceof Error ? e.message : e);
    yaz({ kipHata: 'Geçiş başlamadı: önce alınması gereken yedek yazılamadı (disk dolu olabilir). Gün kapalıyken yeniden denenecek' });
    return false;
  }
  // Yedek sürerken gün açıldıysa ya da panel vazgeçtiyse uygulanmaz
  if (oku().bekleyen !== 'karma' || getOpenDay(db)) return false;
  kipYaz('karma', opts.now ?? Date.now(), dosya.split(/[\\/]/).pop() ?? null);
  return true;
}

// ─── Çekim ──────────────────────────────────────────────────────────────────

export interface PanelMenuSecenekleri {
  fetchImpl?: typeof signedFetch;
  backup?: () => Promise<string>;
  now?: number;
}

export interface PanelMenuSonucu {
  durum: 'atlandi' | 'degismedi' | 'uygulandi' | 'kip' | 'hata';
  /** HTTP durumu (yanıt geldiyse) */
  status?: number;
  changes?: PanelMenuChange[];
  atlanan?: AtlananKalem[];
}

/** Bu süreçte bir çekim sonuçlandı mı (kasa yeniden başlayınca bir kez çekilir) */
let surecEsitlendi = false;
/** Gün açıldı, açılış çekimi henüz sonuçlanmadı */
let gunBekliyor = false;
let sonIstekAt = 0;
let fiyatSayaci: NodeJS.Timeout | null = null;
let calisan: Promise<PanelMenuSonucu> | null = null;

/** Testler ve kapanış için: bellekteki tetik durumu ve fiyat anı zamanlayıcısı sıfırlanır */
export function resetPanelMenu() {
  if (fiyatSayaci) clearTimeout(fiyatSayaci);
  fiyatSayaci = null;
  surecEsitlendi = false;
  gunBekliyor = false;
  sonIstekAt = 0;
}

function hata(now: number, mesaj: string, status?: number, extra: Partial<Durum> = {}): PanelMenuSonucu {
  yaz({ lastCheckAt: now, lastError: mesaj, lastErrorAt: now, not: null, ...extra });
  return { durum: 'hata', ...(status ? { status } : {}) };
}

/** Çekim sonuçlandı (uygulandı, değişmedi ya da yeniden denenmeyecek): yeniden başlama ve gün açılışı çekimleri tamam */
function sonuclandi() {
  surecEsitlendi = true;
  gunBekliyor = false;
}

function durumHatasi(res: { status: number; json: unknown; headers?: Headers }, now: number, sube: string, hedef: string | null): PanelMenuSonucu {
  const body = nesne(res.json) ?? {};
  const s = res.status;
  if (s === 404) {
    // Uç yok: eski panel ya da panel geri alındı. Kip değişmez, hata sayılmaz; seyrek yeniden denenir
    yaz({ lastCheckAt: now, lastError: null, retryAt: now + PANEL_MENU_YOK_MS, not: `${PANEL_ADI} menü göndermiyor (panel eski sürümde ya da menü ucu kapalı); kasa son menüyle sürüyor` });
    return { durum: 'hata', status: s };
  }
  if (s === 429) {
    const sn = Number(res.headers?.get('retry-after'));
    const bekle = Number.isFinite(sn) && sn > 0 ? Math.min(Math.max(sn * 1000, 10_000), 3600_000) : PANEL_MENU_HIZ_MS;
    return hata(now, `${PANEL_ADI} çok sık soruldu; menü ${Math.ceil(bekle / 1000)} saniye sonra yeniden istenecek, kasa son menüyle sürüyor`, s, { retryAt: now + bekle });
  }
  if (s === 401) return hata(now, `${PANEL_ADI} kasanın anahtarını kabul etmedi; menü alınamadı. Yönetim › Bağlantı bilgileri’nde panel anahtarını ve kasa bilgisayarının saatini denetleyin`, s);
  if (s === 409) {
    const beklenen = typeof body.expected === 'string' && /^[\w-]{1,24}$/.test(body.expected) ? body.expected : null;
    return hata(now, `${PANEL_ADI} bu kasayı başka şubenin kasası olarak tanıyor (kasa: ${sube}${beklenen ? `, panel: ${beklenen}` : ''}); menü uygulanmadı. Bağlantı bilgileri’ndeki panel anahtarı bu şubenin olmalı`, s);
  }
  if (s === 503) return hata(now, `${PANEL_ADI}nde bu şubenin kasa anahtarı tanımlı değil; menü alınamadı, kasa son menüyle sürüyor`, s);
  if (s === 400) {
    // İstek biçimi kabul edilmedi: aynı işaret için yeniden denenmez
    sonuclandi();
    const alan = typeof body.field === 'string' && /^[\w-]{1,40}$/.test(body.field) ? ` (alan: ${body.field})` : '';
    return hata(now, `${PANEL_ADI} menü isteğini kabul etmedi${alan}; kasa son menüyle sürüyor. AsilPOS güncel değilse güncelleyin`, s, hedef ? { gorulen: hedef } : {});
  }
  return hata(now, `${PANEL_ADI} menüyü veremedi (HTTP ${s}); kasa son menüyle sürüyor, sonraki soruda yeniden denenecek`, s);
}

/** Şubenin sıradaki fiyat anı kasanın saatiyle (panelin `now`'ıyla aradaki kayma kadar kaydırılır) ve payıyla; yoksa null */
function fiyatAni(liste: PanelMenuListesi, now: number): number | null {
  const at = Date.parse(liste.nextPriceAt ?? '');
  if (!Number.isFinite(at)) return null;
  const panelNow = Date.parse(liste.now ?? '');
  const kayma = Number.isFinite(panelNow) && Math.abs(now - panelNow) <= SAAT_KAYMASI_MS ? now - panelNow : 0;
  return at + kayma + PANEL_MENU_FIYAT_GECIKME_MS;
}

function uyariMetni(atlanan: AtlananKalem[]): string {
  const ornek = atlanan.slice(0, 3).map((a) => `${a.ad ?? (a.id ? `kalem ${a.id}` : 'adsız kalem')}: ${a.neden}`);
  return `${atlanan.length} kalem eksik ya da bozuk geldi, atlandı (${ornek.join('; ')}${atlanan.length > ornek.length ? '; …' : ''}). Öteki ürünler eşitlendi; ${PANEL_ADI}nde ürünü denetleyin`;
}

function denetimMetni(r: PanelMenuUygulama): string {
  const say = (kind: PanelMenuChange['kind']) => r.changes.filter((c) => c.kind === kind).length;
  const parcalar = [
    r.created && `${r.created} yeni`,
    say('fiyat') + say('boy') && `${say('fiyat') + say('boy')} fiyat`,
    say('ad') && `${say('ad')} ad`,
    say('kdv') && `${say('kdv')} KDV`,
    say('kategori') && `${say('kategori')} kategori`,
    r.removed && `${r.removed} menüden kaldırıldı`,
    r.restored && `${r.restored} yeniden menüde`,
  ].filter(Boolean);
  // Fiyat değişikliği eski → yeni tutarla (AGENTS.md kural 4); uzun listede ilk beşi, tamamı kaydın ayrıntısında
  const fiyatlar = r.changes.filter((c) => c.kind === 'fiyat' || c.kind === 'boy');
  const ornek = fiyatlar.slice(0, 5).map((c) => `${c.name} ${c.detail}`);
  return `Menü ${PANEL_ADI}nden eşitlendi: ${r.changes.length} değişiklik (${parcalar.join(', ')})${ornek.length ? `; fiyat: ${ornek.join(', ')}${fiyatlar.length > ornek.length ? ' …' : ''}` : ''}`;
}

function istek(d: Durum, sube: string, after: string | null, opts: PanelMenuSecenekleri) {
  const url = new URL('/api/panel/pos/menu', env.lafmaliyetUrl);
  url.searchParams.set('sube', sube);
  if (after) url.searchParams.set('after', after);
  // Kasanın raporu: son bütünüyle uyguladığı işaret ve kipi (panel şubenin satırına yazar)
  if (d.uygulanan) url.searchParams.set('uygulanan', d.uygulanan);
  url.searchParams.set('kip', kipOf(d));
  // Koşullu istek: işaret aynıysa 304 (sayfanın devamı koşulsuz istenir)
  const headers: Record<string, string> = !after && d.uygulanan ? { 'if-none-match': `"${d.uygulanan}"` } : {};
  return (opts.fetchImpl ?? signedFetch)(env.lafmaliyetToken, 'GET', url, undefined, 10_000, headers);
}

async function cek(opts: PanelMenuSecenekleri): Promise<PanelMenuSonucu> {
  const now = opts.now ?? Date.now();
  const sube = kasaSubesi();
  const d = oku();
  if (!panelMenuBagli() || !sube || kipOf(d) !== 'karma') return { durum: 'atlandi' };
  sonIstekAt = now;
  // Bağlantı yanıtının işareti: çekim sonuçlanınca bu işaret görülmüş sayılır (aynı işaret ikinci kez çekilmez)
  const hedef = d.isaret ?? null;
  const ag = `${PANEL_ADI}ne ulaşılamadı; kasa son menüyle sürüyor, internet gelince yeniden alınacak`;
  let res: Awaited<ReturnType<typeof signedFetch>>;
  try {
    res = await istek(d, sube, null, opts);
  } catch {
    // Hata nesnesi iletiye girmez (adres taşıyabilir)
    return hata(now, ag);
  }
  if (res.status === 304) {
    sonuclandi();
    // Kaçan fiyat anı bir kez denendi: yeni an bir sonraki 200 yanıtında okunur
    yaz({ gorulen: hedef, lastCheckAt: now, lastSuccessAt: now, lastError: null, not: null, retryAt: 0, ...(d.nextPriceAt && d.nextPriceAt <= now ? { nextPriceAt: null } : {}) });
    return { durum: 'degismedi', status: 304 };
  }
  if (res.status !== 200) return durumHatasi(res, now, sube, hedef);
  const ilk = panelMenuOku(res.json, sube);
  if (!ilk.ok) return hata(now, ilk.hata, 200);
  let liste = ilk.liste;
  // Emniyet sınırını (2.000 kalem) aşan şube: liste `after` ile sürdürülür; tamamlanmadan hiçbir ürün kaldırılmaz
  for (let sayfa = 1; !liste.complete && liste.nextAfter && liste.kaynak !== 'site' && sayfa < SAYFA_SINIRI; sayfa++) {
    let r: Awaited<ReturnType<typeof signedFetch>>;
    try {
      r = await istek(d, sube, liste.nextAfter, opts);
    } catch {
      return hata(now, ag);
    }
    if (r.status !== 200) return durumHatasi(r, now, sube, hedef);
    const s = panelMenuOku(r.json, sube);
    if (!s.ok) return hata(now, s.hata, 200);
    if (s.liste.isaret !== liste.isaret || s.liste.kaynak !== liste.kaynak) return hata(now, `Menü alınırken ${PANEL_ADI}nde değişti; sonraki soruda yeniden alınacak`, 200);
    liste = {
      ...s.liste,
      categories: new Map([...liste.categories, ...s.liste.categories]),
      items: [...liste.items, ...s.liste.items.filter((i) => !liste.gorulenler.includes(i.id))],
      gorulenler: [...new Set([...liste.gorulenler, ...s.liste.gorulenler])],
      kimliksiz: liste.kimliksiz + s.liste.kimliksiz,
      atlanan: [...liste.atlanan, ...s.liste.atlanan],
    };
  }
  // Çekim sürerken kip değiştiyse (bağlantı sorusu şubenin siteye alındığını söyledi) liste uygulanmaz
  if (kipOf(oku()) !== 'karma') return { durum: 'atlandi' };
  if (liste.kaynak === 'site') {
    // Panel şubeyi siteye aldı: hiçbir ürün yazılmaz, kaldırılmaz; kasa yalnız kipi öğrenir ve istekleri keser
    sonuclandi();
    kipYaz('site', now);
    yaz({ istenen: 'site', lastCheckAt: now, lastSuccessAt: now, lastError: null, not: null, retryAt: 0 });
    return { durum: 'kip', status: 200 };
  }
  for (const a of liste.atlanan.slice(0, 20)) console.warn(`[panel menü] kalem atlandı: kimlik=${a.id ?? '-'} neden=${a.neden}`);
  const barStationId = db.select().from(schema.stations).where(eq(schema.stations.active, true)).all().find((s) => s.kind === 'bar')?.id ?? null;
  const fx = new Effects();
  let r: PanelMenuUygulama;
  try {
    r = tx((t) => {
      const u = applyPanelMenu(t, liste, { now, oncekiEksik: d.eksik ?? [], barStationId });
      if (u.changes.length) fx.audit(t, { action: 'menu.sync', message: denetimMetni(u), data: { kaynak: 'panel', isaret: liste.isaret, changes: u.changes.slice(0, 100) } });
      // Kaldırma adayı ya da tamamlanmamış liste varken işaret uygulanmış sayılmaz: sonraki soruda bir kez daha çekilir
      const tamam = liste.complete && u.eksik.length === 0;
      // Durum ürünlerle aynı işlemde: yazım yarıda kesilirse işaret de ilerlemez
      yaz({
        istenen: liste.kaynak,
        uygulanan: tamam ? liste.isaret : (d.uygulanan ?? null),
        gorulen: tamam ? hedef : (d.gorulen ?? null),
        eksik: u.eksik,
        lastCheckAt: now,
        lastSuccessAt: now,
        lastError: null,
        lastChanges: u.changes.length,
        not: null,
        uyari: liste.atlanan.length ? uyariMetni(liste.atlanan) : null,
        retryAt: 0,
        nextPriceAt: fiyatAni(liste, now),
      });
      return u;
    });
  } catch (e) {
    console.error('[panel menü] menü yazılamadı:', e instanceof Error ? e.message : e);
    return hata(now, 'Menü kasaya yazılamadı; eski menü olduğu gibi duruyor, sonraki soruda yeniden denenecek', 200);
  }
  sonuclandi();
  if (r.writes) {
    console.log(`[senkron] ${PANEL_ADI} menüsü uygulandı: ${r.changes.length} değişiklik`);
    fx.emit({ topic: 'menu', kind: 'menu.synced' });
  }
  fx.flush();
  return { durum: r.writes ? 'uygulandi' : 'degismedi', status: 200, changes: r.changes, atlanan: liste.atlanan };
}

/** Menüyü panelden çeker ve uygular (aynı anda tek çekim). Kip `karma` değilse ya da panel bağlı değilse istek gitmez */
export function panelMenuEsitle(opts: PanelMenuSecenekleri = {}): Promise<PanelMenuSonucu> {
  if (calisan) return calisan;
  const job = cek(opts).finally(() => {
    calisan = null;
  });
  calisan = job;
  return job;
}

/**
 * Şimdi çekim gerekiyor mu; gerekiyorsa nedeni. Hiçbir istek atmaz. Sırasıyla: panel bağlı, kip `karma`, son bağlantı
 * yanıtında `menu` alanı var (yoksa panel eski), gün açık, geri çekilme süresi doldu, son istekten 60 sn geçti; sonra
 * kasa yeniden başladı, gün açıldı, şubenin fiyat anı geldi ya da bağlantı yanıtının işareti uygulanandan farklı
 */
export function panelMenuGerekli(now = Date.now()): 'yeniden-baslama' | 'gun-acilisi' | 'fiyat-ani' | 'isaret' | null {
  if (!panelMenuBagli()) return null;
  const d = oku();
  if (kipOf(d) !== 'karma' || !d.alan) return null;
  if (!getOpenDay(db)) return null;
  if (now < (d.retryAt ?? 0) || now - sonIstekAt < PANEL_MENU_MIN_MS) return null;
  if (!surecEsitlendi) return 'yeniden-baslama';
  if (gunBekliyor) return 'gun-acilisi';
  if (d.nextPriceAt && now >= d.nextPriceAt) return 'fiyat-ani';
  if (d.isaret && d.isaret !== d.uygulanan && d.isaret !== d.gorulen) return 'isaret';
  return null;
}

/** Şubenin sıradaki fiyat anına tek çekim (gün açıkken, 24 saat içindeyse); zamanlayıcılar kapalıyken kurulmaz */
function fiyatSayaciKur(now: number) {
  if (fiyatSayaci) clearTimeout(fiyatSayaci);
  fiyatSayaci = null;
  if (posEnv(process.env, 'NO_JOBS') === '1') return;
  const d = oku();
  if (panelMenuKipi() !== 'karma' || !d.nextPriceAt || !getOpenDay(db)) return;
  const bekle = d.nextPriceAt - now;
  if (bekle > FIYAT_UFKU_MS) return;
  fiyatSayaci = setTimeout(
    () => {
      fiyatSayaci = null;
      void panelMenuTuru();
    },
    Math.max(0, bekle) + 250,
  );
}

/**
 * Tetik turu: bağlantı sorusundan sonra, gün açılınca ve fiyat anında çağrılır. Bekleyen kipi (gün kapalıysa) uygular,
 * çekim gerekiyorsa bir kez çeker. Hiçbir hata dışarı çıkmaz: kasa ve satış bu turu beklemez
 */
export async function panelMenuTuru(opts: PanelMenuSecenekleri = {}): Promise<PanelMenuSonucu | null> {
  try {
    if (!panelMenuBagli()) return null;
    await panelKipUygula(opts);
    const now = opts.now ?? Date.now();
    if (!panelMenuGerekli(now)) return null;
    const r = await panelMenuEsitle(opts);
    fiyatSayaciKur(now);
    return r;
  } catch (e) {
    console.error('[panel menü] tur tamamlanamadı:', e instanceof Error ? e.message : e);
    return null;
  }
}

/** Gün açıldı: gece çekilmeyen menü bir kez (koşullu) */
export function onPanelMenuDayOpened(opts: PanelMenuSecenekleri = {}): Promise<PanelMenuSonucu | null> {
  gunBekliyor = true;
  return panelMenuTuru(opts);
}

// ─── Durum kartı ────────────────────────────────────────────────────────────

/** Yönetim › Site ve Asil paneli'ndeki kartın verisi. Yalnız yerel veritabanı; istek atmaz */
export function panelMenuDurumu(): PanelMenuDurumu {
  const d = oku();
  const bagli = panelMenuBagli();
  const P = schema.products;
  const say = db
    .select({ hepsi: sql<number>`count(*)`, kaldirilan: sql<number>`coalesce(sum(case when ${P.extRemovedAt} is not null then 1 else 0 end), 0)` })
    .from(P)
    .where(eq(P.extSource, 'panel'))
    .get();
  const kaldirilan = Number(say?.kaldirilan ?? 0);
  return {
    bagli,
    site: siteLinked(),
    kip: bagli ? kipOf(d) : 'site',
    istenen: d.istenen ?? null,
    bekleyen: d.bekleyen === 'karma' ? 'karma' : null,
    kipHata: d.kipHata ?? null,
    urun: Number(say?.hepsi ?? 0) - kaldirilan,
    kaldirilan,
    lastSuccessAt: d.lastSuccessAt ?? null,
    lastError: d.lastError ?? null,
    lastErrorAt: d.lastErrorAt ?? null,
    not: d.not ?? null,
    uyari: d.uyari ?? null,
  };
}
