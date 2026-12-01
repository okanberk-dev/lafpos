import { and, eq, inArray, notInArray, or, sql } from 'drizzle-orm';
import { menuKipiOku, type MenuKipi } from '@shared/panel-menu';
import { db, schema, tx } from '../db/client';
import { salonMasalari, TOHUM_KEY, type TohumKaydi } from '../db/seed';
import { Effects } from '../lib/effects';
import { ulid } from '../lib/ids';
import { getSettings, getSyncState, PUBLIC_DEFAULTS, setSyncState, updateSettings } from '../lib/settings';
import { kurulumdaPaneleAl } from './panel-menu';

/**
 * Sitesiz kurulum (DS-2, Ş-E9 kasa payı; docs/03-ENTEGRASYON.md "Şube kurulumu"). İlk açılışta tohum (server/db/seed.ts)
 * kurulum kodu panele verilmeden ÖNCE koşar ve her yeni kasaya L'Affogato'nun menüsünü, köşkün masa planını ve karaokeyi
 * yazar; şubenin siteye bağlı olup olmadığını ancak kurulum yanıtı söyler. Yanıt (kurulum kodu ya da Yönetim konsolu
 * hesabıyla bağlama) üst düzeyde `site: false` derse, kasa hiç satış yapmamışken tohumun yazdığı satırlar kaldırılır: menü
 * boş, tek "Salon" bölümü ve 8 masa, karaoke yok. Yanıtta `kip: 'panel'` varsa menünün kaynağı kurulumda Asil yönetim
 * paneli olur (kasada siteden gelen ürün kalmadığı için rapor ve yeniden etiketleme gerekmez). Fiş altındaki site adresi
 * ve köşkün adresi (varsayılandaysa) kalkar. İşletme adı ve fiş başlığı yalnız yanıt `isletme` verirse değişir: panelde
 * sitesiz şube franchise'tır, marka L'Affogato'dur (tasarım K-5, P-15); satılan işletmenin adı DS-8'in işletme profiliyle
 * gelir.
 *
 * Bilinçli karar: sitenin seçenek grupları (süt, şurup, shot; `extSource = 'laffogato'`) da tohumla kalkar. Sitesiz
 * kasada o gruplar sitenin sabit listesidir ve kasada düzenlenmez; panel kipinde siteye bağlı kalem bunları bulamazsa
 * seçeneksiz açılır, grup kasada (Seçenek ve happy hour) açılıp bağlanır (docs/KALANLAR.md DS-2).
 *
 * Değişmeyenler: `site` alanı yoksa (eski panel) ya da `true` ise (Tuzla, Marina) hiçbir şey yapılmaz; tohum kaydı yoksa
 * (bu sürümden önce kurulmuş kasa), deneme modu bitmişse ya da kasada bir adisyon, gün, oda oturumu veya rezervasyon
 * varsa temizlik yapılmaz, neden kayda yazılır (DS-3'ün yolu). Temizlik bir kez yapılır.
 */

export const SITESIZ_KEY = 'kurulum.sitesiz';

/** Kurulum yanıtının DS-1 alanları (panel `kurulumKipi`; yalnız ekleme). Tanınmayan değer yok sayılır */
export interface KurulumKipi {
  /** Şube siteye bağlı mı; alan yoksa (eski panel) bilinmez */
  site?: boolean;
  /** Şubenin menü kaynağı */
  kip?: MenuKipi;
  /** İşletmenin adı (panel bugün göndermez; gelirse fiş ve giriş ekranı onu yazar) */
  isletme?: string;
}

export function kurulumKipiOku(json: unknown): KurulumKipi {
  if (!json || typeof json !== 'object') return {};
  const o = json as Record<string, unknown>;
  const kip = menuKipiOku(o.kip);
  const isletme = typeof o.isletme === 'string' ? o.isletme.replace(/\s+/g, ' ').trim().slice(0, 60) : '';
  return { ...(typeof o.site === 'boolean' ? { site: o.site } : {}), ...(kip ? { kip } : {}), ...(isletme ? { isletme } : {}) };
}

export interface SitesizDurum {
  at: number;
  /** Tohum kaldırıldı mı (bir kez) */
  temizlendi: boolean;
  /** Kaldırılmadıysa neden */
  neden: string | null;
  /** Menünün kaynağı kurulumda panel oldu mu */
  panel: boolean;
}

export const sitesizDurumu = () => getSyncState<SitesizDurum>(SITESIZ_KEY);

const say = (rows: { n: number } | undefined) => Number(rows?.n ?? 0);

/** Temizliği engelleyen durum; yoksa null */
function engel(tohum: TohumKaydi | null): string | null {
  if (!tohum) return 'kasa bu sürümden önce kurulmuş (tohum kaydı yok)';
  if (!getSettings().demoMode) return 'deneme modu bitmiş, kasa gerçek kullanımda';
  const n = (table: typeof schema.orders | typeof schema.businessDays | typeof schema.roomSessions | typeof schema.reservations) => say(db.select({ n: sql<number>`count(*)` }).from(table).get());
  if (n(schema.orders)) return 'kasada adisyon var';
  if (n(schema.businessDays)) return 'kasada açılmış gün var';
  if (n(schema.roomSessions)) return 'kasada oda oturumu var';
  if (n(schema.reservations)) return 'kasada rezervasyon var';
  return null;
}

/**
 * Varsayılanında duran fiş ve işletme alanları: fiş altındaki site adresi ve köşkün adresi kalkar; işletme adı ve fiş
 * başlığı yalnız panel işletmenin adını verdiyse (`isletme`) değişir, yoksa marka (L'Affogato franchise'ı) kalır
 */
function adlariYaz(t: Parameters<typeof updateSettings>[1], isletme: string | undefined) {
  const s = getSettings();
  const patch: Partial<Record<'businessName' | 'businessAddress' | 'receiptHeader' | 'receiptFooter', string>> = {};
  if (isletme && s.businessName === PUBLIC_DEFAULTS.businessName) patch.businessName = isletme;
  if (s.businessAddress === PUBLIC_DEFAULTS.businessAddress) patch.businessAddress = '';
  if (isletme && s.receiptHeader === PUBLIC_DEFAULTS.receiptHeader) patch.receiptHeader = isletme;
  if (s.receiptFooter === PUBLIC_DEFAULTS.receiptFooter) patch.receiptFooter = 'Bizi tercih ettiğiniz için teşekkürler';
  if (Object.keys(patch).length) updateSettings(patch, t);
  return Object.keys(patch);
}

/** Temizlik yapılmadı: denetime uyarı (Genel bakış'ta dikkat isteyenlerde görünür) */
function yapilmadi(fx: Effects, sube: { id: string; ad: string }, neden: string) {
  fx.audit(db, {
    action: 'kurulum.sitesiz',
    severity: 'uyari',
    entity: 'settings',
    entityId: 'kurulum',
    message: `Şube kurulumu (${sube.ad}): ilk kurulumun örnek menüsü ve masa planı kaldırılmadı: ${neden}`,
    data: { sube: sube.id, site: false, neden },
  });
  fx.flush();
}

/**
 * Kurulum yanıtı `site: false` dediğinde (kurulum-kodu.ts `apply`). Hata fırlatmaz: kurulum her durumda sürer, sonuç
 * `kurulum.sitesiz` kaydına ve denetim kaydına yazılır
 */
export function sitesizKurulum(input: { sube: { id: string; ad: string }; kip?: MenuKipi; isletme?: string }, now = Date.now()): SitesizDurum {
  const once = sitesizDurumu();
  if (once?.temizlendi) {
    const panel = input.kip === 'panel' && !once.panel ? kurulumdaPaneleAl(now) : once.panel;
    return kaydet({ ...once, panel });
  }
  const tohum = getSyncState<TohumKaydi>(TOHUM_KEY);
  const neden = engel(tohum);
  const fx = new Effects();
  if (neden || !tohum) {
    yapilmadi(fx, input.sube, neden ?? 'tohum kaydı yok');
    return kaydet({ at: now, temizlendi: false, neden, panel: false });
  }
  let sonuc: { urun: number; masa: number; adlar: string[] };
  try {
    sonuc = tx((t) => {
      const P = schema.products;
      const POG = schema.productOptionGroups;
      const urunler = tohum.urunler.length ? tohum.urunler : ['-'];
      const gruplar = tohum.gruplar.length ? tohum.gruplar : ['-'];
      t.delete(POG).where(or(inArray(POG.productId, urunler), inArray(POG.groupId, gruplar))).run();
      t.delete(schema.optionItems).where(inArray(schema.optionItems.groupId, gruplar)).run();
      t.delete(schema.optionGroups).where(inArray(schema.optionGroups.id, gruplar)).run();
      const urun = t.delete(P).where(inArray(P.id, urunler)).run().changes;
      // Kasada sonradan açılmış ürünün kategorisi kalır
      const dolu = t.select({ id: P.categoryId }).from(P).all().map((r) => r.id);
      const kategoriler = tohum.kategoriler.filter((id) => !dolu.includes(id));
      if (kategoriler.length) t.delete(schema.categories).where(inArray(schema.categories.id, kategoriler)).run();
      const masalar = tohum.masalar.length ? tohum.masalar : ['-'];
      const masa = t.delete(schema.tables).where(inArray(schema.tables.id, masalar)).run().changes;
      const dolubolum = t.select({ id: schema.tables.sectionId }).from(schema.tables).all().map((r) => r.id);
      const bolumler = tohum.bolumler.filter((id) => !dolubolum.includes(id));
      if (bolumler.length) t.delete(schema.sections).where(and(inArray(schema.sections.id, bolumler), notInArray(schema.sections.id, dolubolum.length ? dolubolum : ['-']))).run();
      // Tek bölüm: Salon ve 8 masa (kasada sonradan bölüm açılmadıysa)
      if (!t.select({ id: schema.sections.id }).from(schema.sections).get()) {
        const salon = ulid();
        t.insert(schema.sections).values({ id: salon, name: 'Salon', sort: 0 }).run();
        t.insert(schema.tables).values(salonMasalari(salon)).run();
      }
      const adlar = adlariYaz(t, input.isletme);
      // Bilgi kaydı (uyarı değil): beklenen kurulum adımı, Genel bakış'ın dikkat isteyenlerine düşmez
      fx.audit(t, {
        action: 'kurulum.sitesiz',
        entity: 'settings',
        entityId: 'kurulum',
        message: `Şube kurulumu (${input.sube.ad}): ilk kurulumun örnek menüsü (${urun} ürün), masa planı ve karaoke kaldırıldı; tek bölüm Salon${input.isletme && adlar.includes('businessName') ? `; işletme adı ${input.isletme}` : ''}`,
        data: { sube: input.sube.id, site: false, urun, masa, adlar },
      });
      return { urun, masa, adlar };
    });
  } catch (e) {
    // Yabancı anahtar (tohum ürününe bağlanmış bir kayıt) ya da disk: hiçbir şey silinmedi, kasa tohumuyla sürer
    const neden = `kaldırılamadı (${e instanceof Error ? e.message.slice(0, 120) : String(e)})`;
    console.warn('[kurulum] sitesiz kurulum: tohum', neden);
    try {
      yapilmadi(new Effects(), input.sube, neden);
    } catch {
      // Denetim de yazılamadıysa (disk) kayıt yine denenir; kurulum sürer
    }
    return kaydet({ at: now, temizlendi: false, neden, panel: false });
  }
  fx.emit({ topic: 'menu', kind: 'menu.synced' });
  fx.emit({ topic: 'tables', kind: 'floor.updated' });
  fx.emit({ topic: 'settings', kind: 'settings.updated' });
  fx.flush();
  console.log(`[kurulum] şube siteye bağlı değil: ilk kurulumun menüsü (${sonuc.urun} ürün) ve masa planı kaldırıldı`);
  const panel = input.kip === 'panel' ? kurulumdaPaneleAl(now) : false;
  return kaydet({ at: now, temizlendi: true, neden: null, panel });
}

function kaydet(d: SitesizDurum): SitesizDurum {
  setSyncState(SITESIZ_KEY, d);
  return d;
}

/** Sitesiz kurulumda kasada siteden gelen ürün kaldı mı (test ve durum için) */
export function siteUrunuSayisi(): number {
  return say(db.select({ n: sql<number>`count(*)` }).from(schema.products).where(eq(schema.products.extSource, 'laffogato')).get());
}
