import { ikizAnahtari, ikizCiftleri, KALDIRILAN, TEMIZLENECEK } from '@shared/menu-ikiz';
import { posNameOf, type PosSize } from '@shared/pos-name';
import { db, schema } from '../db/client';
import { getSettings } from '../lib/settings';

/**
 * K7 (HER-ÜRÜN kasa payı, 3 Aralık 2026; docs/03-ENTEGRASYON.md §4.13): kasada açılmış, Asil yönetim panelinde karşılığı
 * olmayan ürünlerin listesi. Yerel ürün kaynağı boş üründür (`extSource` boş: ne siteden ne panelden gelir); panel onu
 * bilmez, fiyatı ve adı yalnız kasadadır. Liste gün sonu gövdesine gönderim anında (`finalBody`) `localProducts` alanı
 * olarak eklenir (yalnız ekleme: eski panel bilmediği alanı atar); panel "Kasada var, panelde yok" listesini ve "Panele
 * al"ı bununla gösterir. Kasa hiçbir ürünü değiştirmez, panele ürün açmaz.
 *
 * - **Kapsam:** kaynağı boş bütün ürünler (Tükendi ve kasada gizli olanlar dahil, işaretli). Hizmet satırı (karaoke saati
 *   gibi; panelde ayrı eşlenir) ve sahibin kaldırdığı ya da kasadan kalkacak adlar (`KALDIRILAN`, `TEMIZLENECEK`) girmez.
 * - **İkiz:** aynı adlı (MARINA-İKİZ kuralı, shared/menu-ikiz.ts) siteli ya da panelli kopyası olan yerel ürün `twin`
 *   taşır: panel bu ürünü "Panele al"la açmamalı (çift ürün olur); ikiz MARINA-İKİZ'de çözülür.
 * - **Kişisel veri yok:** ürün adı, kategori, lafmaliyet satır adı, fiyat, KDV ve durum; açıklama, maliyet, kim açtı gitmez.
 * - **Boyut:** liste en çok `YEREL_URUN_EN_COK` ürün ve `YEREL_URUN_BAYT` bayt; gün sonunun kendisi panelin sınırına
 *   (256 KB) yaklaşırsa liste kısalır ya da boş gider (`truncated` kaç ürünün gitmediğini söyler). Gün sonu bu alan
 *   yüzünden hiçbir zaman reddedilmez.
 */

/** Listede en çok bu kadar ürün */
export const YEREL_URUN_EN_COK = 400;
/** Listenin bayt bütçesi (JSON) */
export const YEREL_URUN_BAYT = 96 * 1024;
/** Gün sonu gövdesinin toplam bütçesi: panelin sınırı 256 KB (lafmaliyet `POS_DAY_MAX_BYTES`), altında pay bırakılır */
export const GUN_GOVDE_BAYT = 224 * 1024;

const AD_EN_COK = 120;
const KATEGORI_EN_COK = 80;

export interface YerelUrunIkizi {
  /** İkizin kaynağı: siteden (`laffogato`) ya da panelden (`panel`) */
  source: 'laffogato' | 'panel';
  name: string;
  /** İkizin laffogato.net kalemi (varsa) */
  siteMenuId: string | null;
  /** İkizin panel kalemi (panelden gelen ikizde `extId`) */
  panelId: string | null;
  /** Aynı ada uyan dış ürün sayısı (1'den büyükse ikiz belirsiz: elle bakılır) */
  count: number;
  /** İkiz kasada gizli mi */
  hidden: boolean;
}

export interface YerelUrun {
  /** Kasanın ürün kimliği (panel ileride ürünü bu kimlikle bağlar) */
  id: string;
  name: string;
  category: string | null;
  /** Gün sonu satırında görünen lafmaliyet adları: iki boylu üründe M ve L, tek boyluda bir ad */
  posNames: string[];
  /** M ya da tek boy fiyatı (TL, KDV dahil; gün sonu gövdesi gibi) */
  price: number;
  /** L fiyatı (TL); tek boylu üründe null */
  priceL: number | null;
  kdv: number;
  /** Satışta (false: Tükendi) */
  active: boolean;
  /** Kasa ekranında gizli */
  hidden: boolean;
  /** Siteli ya da panelli ikizi (varsa); null: ikizsiz */
  twin: YerelUrunIkizi | null;
}

export interface YerelUrunListesi {
  version: 1;
  /** Listenin çıkarıldığı an (ISO; gönderim anı) */
  at: string;
  /** Kapsamdaki bütün yerel ürünler */
  total: number;
  /** Bütçeye sığmadığı için gitmeyen ürün sayısı (`total - items.length`) */
  truncated: number;
  /** İkizi olan ürün sayısı (bütün liste üzerinden) */
  twins: number;
  items: YerelUrun[];
}

const toTL = (k: number) => Math.round(k) / 100;
const kirp = (s: string, n: number) => (s.length > n ? s.slice(0, n) : s);

/** Kasanın yerel ürünleri, sıralı: görünen ikizsizler önce (panelin "Panele al"ı), sonra ikizliler, en sonda gizliler */
export function yerelUrunler(): YerelUrun[] {
  const P = schema.products;
  const urunler = db.select().from(P).all();
  const kategori = new Map(
    db
      .select({ id: schema.categories.id, name: schema.categories.name })
      .from(schema.categories)
      .all()
      .map((c) => [c.id, c.name]),
  );
  const ikizi = new Map(
    ikizCiftleri(urunler.map((p) => ({ id: p.id, name: p.name, extSource: p.extSource ?? null, extRemovedAt: p.extRemovedAt ?? null, hidden: p.hidden, price: p.price, priceL: p.priceL ?? null }))).map((c) => [c.yerel.id, c]),
  );
  const kayit = new Map(urunler.map((p) => [p.id, p]));
  const suffix = getSettings().posSizeSuffix;
  const out: YerelUrun[] = [];
  for (const p of urunler) {
    if (p.extSource || p.isService) continue;
    const anahtar = ikizAnahtari(p.name);
    if (KALDIRILAN.has(anahtar) || TEMIZLENECEK.has(anahtar)) continue;
    const c = ikizi.get(p.id);
    const ilk = c?.dis ?? c?.disler[0] ?? null;
    const dis = ilk ? kayit.get(ilk.id) : undefined;
    const boylar: PosSize[] = p.priceL != null ? ['M', 'L'] : ['TEK'];
    out.push({
      id: p.id,
      name: kirp(p.name, AD_EN_COK),
      category: kategori.has(p.categoryId) ? kirp(kategori.get(p.categoryId)!, KATEGORI_EN_COK) : null,
      posNames: boylar.map((b) => kirp(posNameOf({ name: p.name, posName: p.posName ?? null, priceL: p.priceL ?? null }, b, suffix), AD_EN_COK)),
      price: toTL(p.price),
      priceL: p.priceL != null ? toTL(p.priceL) : null,
      kdv: p.kdvRate,
      active: p.active,
      hidden: p.hidden,
      twin:
        c && dis
          ? {
              source: dis.extSource === 'panel' ? 'panel' : 'laffogato',
              name: kirp(dis.name, AD_EN_COK),
              siteMenuId: dis.siteMenuId ?? (dis.extSource === 'laffogato' ? (dis.extId ?? null) : null),
              panelId: dis.extSource === 'panel' ? (dis.extId ?? null) : null,
              count: c.disler.length,
              hidden: dis.hidden,
            }
          : null,
    });
  }
  const sira = (u: YerelUrun) => (u.hidden ? 2 : u.twin ? 1 : 0);
  return out.sort((a, b) => sira(a) - sira(b) || a.name.localeCompare(b.name, 'tr') || a.id.localeCompare(b.id));
}

const bayt = (v: unknown) => Buffer.byteLength(JSON.stringify(v), 'utf8');

/**
 * Gün sonu gövdesinin `localProducts` alanı. `gerisi`: gövdenin bu alan olmadan bayt boyu; liste hem kendi bütçesine
 * (`YEREL_URUN_BAYT`, `YEREL_URUN_EN_COK`) hem gövdenin toplam bütçesine (`GUN_GOVDE_BAYT`) sığdırılır: sondan kısalır
 * (önce gizliler, sonra ikizliler gider). Okunamazsa (beklenmeyen hata) null: alan gitmez, gün sonu yine gider
 */
export function yerelUrunAlani(gerisi: number, now = Date.now()): YerelUrunListesi | null {
  try {
    const hepsi = yerelUrunler();
    const liste: YerelUrunListesi = { version: 1, at: new Date(now).toISOString(), total: hepsi.length, truncated: 0, twins: hepsi.filter((u) => u.twin).length, items: hepsi.slice(0, YEREL_URUN_EN_COK) };
    const butce = Math.min(YEREL_URUN_BAYT, GUN_GOVDE_BAYT - gerisi - 32);
    const bos = bayt({ ...liste, items: [], truncated: liste.total });
    if (butce < bos) return { ...liste, items: [], truncated: liste.total };
    // Ürün başına boyut: sondan atılır, toplam bütçenin altına inene dek
    let toplam = bayt(liste);
    while (liste.items.length && toplam > butce) {
      const son = liste.items.pop()!;
      toplam -= bayt(son) + 1;
    }
    liste.truncated = liste.total - liste.items.length;
    return liste;
  } catch (e) {
    console.error('[gün sonu] yerel ürün listesi çıkarılamadı (alan gitmez):', e instanceof Error ? e.message : e);
    return null;
  }
}
