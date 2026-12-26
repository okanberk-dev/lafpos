import { isNotNull, or } from 'drizzle-orm';
import { cevir } from '@shared/dil';
import { paraKesri, tamBirimMi, tl, tlKesin } from '@shared/money';
import { PANEL_ADI } from '@shared/platform-panel';
import { panelEsigi } from '@shared/stok-listesi';
import {
  barkodDenkleri,
  barkodYaz,
  niteliklerGecerli,
  niteliklerMetni,
  niteliklerOku,
  satisBirimiAdi,
  satisBirimiMi,
  URUN_KODU_EN_COK,
  urunKoduYaz,
  urunYeriOku,
} from '@shared/urun-alanlari';
import { panelMagazaUrunu } from '@shared/urun-kaynagi';
import { schema, type Tx } from '../db/client';

/**
 * Asil yönetim panelinin mağaza kaleminin altı alanı (KP-22a; docs/03-ENTEGRASYON.md §4e "Mağaza kalemi"): barkod, stok
 * kodu, grup kodu, nitelikler, satış birimi ve liste fiyatı; yanlarında ürünün az kalan eşiği (`azEsigi`) ve son
 * bilinen yeri (`raf`). Menü eşitlemesi (server/sync/panel-menu.ts) bu alanları yalnız
 * mağaza kasasında (`PROFIL_EKLERI.magazaUrun`) ve yalnız panelin perakende kaleminde (`r<ürün numarası>`) okur ve yazar;
 * kafe kasasında ve panelin satış kaleminde (sayısal kimlik) bu dosyanın hiçbir kuralı çalışmaz, sütunlara dokunulmaz.
 *
 * Panel bu alanları **yalnız doluyken** gönderir: alanın olmaması "panelde boş" demektir, kasadaki sütun boşalır. Perakende
 * kimliği ve altı alan panelin aynı sürümünde geldi; kimliği gönderip alanları bilmeyen panel yoktur.
 */

/**
 * Alanların okunma kuralının sürümü: uygulanan işaretle birlikte kayda yazılır (`panel.menu` › `magazaIzi`, `"1@41.17"`).
 * Kural değişip eskiden düşen bir değer artık kabul edilecekse (yeni satış birimi gibi) bir artırılır: kasa aynı işareti bir
 * kez koşulsuz çeker. 2: az kalan eşiği okunuyor. 3: son bilinen yer okunuyor
 */
const OKUMA_SURUMU = 3;
/** Uygulanan işaretin mağaza izi: hangi okuma kuralıyla, hangi işarette */
export const magazaIziOf = (isaret: string | null | undefined): string | null => (isaret ? `${OKUMA_SURUMU}@${isaret}` : null);

/** Ürünün panelden yazılan mağaza sütunları, saklanan haliyle (boş alan null) */
export interface PanelMagazaAlanlari {
  barcode: string | null;
  sku: string | null;
  groupCode: string | null;
  /** Nitelik listesinin JSON metni (`niteliklerMetni`) */
  attributes: string | null;
  saleUnit: string | null;
  /** Liste fiyatı (alt birim); satış fiyatından küçük olamaz */
  listPrice: number | null;
  /** Az kalan eşiği (0 … 9999); boşsa Yönetim › Stok'un kendi sınırı geçer */
  lowStockLimit: number | null;
  /** Son bilinen yer (en çok URUN_YERI_EN_COK harf); boşsa bilinmiyor */
  shelfText: string | null;
}

/** Bozuk geldiği için yazılmayan mağaza alanı */
export interface BozukAlan {
  id: string;
  ad: string;
  neden: string;
}

/** Yönetim ekranının `kurus` kuralıyla aynı üst sınır */
const FIYAT_UST = 1_000_000_000;
const kisa = (v: unknown) => String(v).replace(/\s+/g, ' ').slice(0, 24);
const bos = (v: unknown) => v === undefined || v === null || v === '' || (Array.isArray(v) && !v.length);

/**
 * Kalemin mağaza alanları. Bozuk alan yalnız kendini düşürür: o alan boş sayılır (kasadaki eski değeri de kalkar; değer
 * artık panelin değeri değildir, eski liste fiyatı yanlış indirim gösterirdi) ve nedeni döner, kalem yine yazılır. Sınırlar
 * Yönetim › Ürünler'in kurallarıyla aynı (shared/urun-alanlari.ts; liste fiyatında tam birim ve "satış fiyatından küçük
 * değil"). Nitelik çiftinin bilinmeyen alanları okunmaz (kalemin kendisi gibi). Geçersiz az kalan eşiği hiç gelmemiş
 * sayılır, uyarı vermez: kasanın kendi sınırı geçer. Geçersiz yer de öyle: ürün satılır, yeri yazmaz
 */
export function panelMagazaOku(o: Record<string, unknown>, satisFiyati: number): { alanlar: PanelMagazaAlanlari; bozuk: string[] } {
  const bozuk: string[] = [];
  const red = (neden: string): null => {
    bozuk.push(neden);
    return null;
  };
  const kod = (v: unknown, ad: string, yaz: (s: string) => string | null): string | null => {
    if (bos(v)) return null;
    if (typeof v !== 'string') return red(`${ad} geçersiz (${kisa(v)})`);
    const k = yaz(v);
    return k && k.length > URUN_KODU_EN_COK ? red(`${ad} en çok ${URUN_KODU_EN_COK} harf olabilir`) : k;
  };
  const nitelikler = (v: unknown): string | null => {
    if (bos(v)) return null;
    const n = Array.isArray(v) ? v.map((x: unknown) => (x && typeof x === 'object' ? { name: (x as Record<string, unknown>).name, value: (x as Record<string, unknown>).value } : x)) : v;
    if (!niteliklerGecerli(n)) return red('nitelikleri geçersiz');
    return niteliklerMetni(n.map((x) => ({ name: x.name.trim(), value: x.value.trim() })));
  };
  const listeFiyati = (v: unknown): number | null => {
    if (v === undefined || v === null) return null;
    if (typeof v !== 'number' || !Number.isInteger(v) || v <= 0 || v > FIYAT_UST) return red(`liste fiyatı geçersiz (${kisa(v)})`);
    if (!tamBirimMi(v, paraKesri())) return red(`liste fiyatı tam birim değil (${tlKesin(v)})`);
    return v < satisFiyati ? red(`liste fiyatı (${tl(v)}) satış fiyatından (${tl(satisFiyati)}) küçük`) : v;
  };
  return {
    alanlar: {
      barcode: kod(o.barcode, 'barkodu', barkodYaz),
      sku: kod(o.sku, 'stok kodu', urunKoduYaz),
      groupCode: kod(o.grup, 'grup kodu', urunKoduYaz),
      attributes: nitelikler(o.nitelikler),
      saleUnit: bos(o.birim) ? null : satisBirimiMi(o.birim) ? o.birim : red(`satış birimi bilinmiyor (${kisa(o.birim)})`),
      listPrice: listeFiyati(o.listPriceMinor),
      lowStockLimit: panelEsigi(o.azEsigi),
      shelfText: urunYeriOku(o.raf),
    },
    bozuk,
  };
}

// ─── Barkod ve stok kodunun sahibi ──────────────────────────────────────────

/** Menüdeki panel ürününe yazılamayan kod: aynı kod (GTIN denkleri ve barkod / stok kodu çaprazı dahil) başka üründe */
export interface KodCakismasi {
  extId: string;
  ad: string;
  alan: 'barkod' | 'stok kodu';
  deger: string;
  /** Kodu taşıyan ürün */
  sahipId: string;
  sahip: string;
  yer: 'gizli' | 'kaldirildi' | null;
}

export interface KodDagitimi {
  /** Kalem kimliği → yazılacak barkod ve stok kodu */
  kodlar: Map<string, Pick<PanelMagazaAlanlari, 'barcode' | 'sku'>>;
  cakismalar: KodCakismasi[];
  /** Panelin listesinden düşmüş ürünler: kodunu listedeki ürüne bırakır */
  birakilan: { id: string; extId: string; ad: string; degisen: { barcode?: null; sku?: null }; ayrinti: string }[];
}

interface KodSahibi {
  kim: string;
  ad: string;
  yer: KodCakismasi['yer'];
}

/** Kodun karşılaştırma anahtarı: aynı GTIN'in bütün biçimlerinde aynı (en uzun denk, GTIN-14); başka biçimde kodun kendisi */
const anahtar = (v: string): string => barkodDenkleri(v).at(-1)!;

/** Okutmanın aradığı kodların defteri (server/routes/admin.ts `magazaTekilligi` ile aynı kurallar, sorgusuz) */
class KodDefteri {
  private barkod = new Map<string, KodSahibi[]>();
  private stok = new Map<string, KodSahibi[]>();
  /** Stok kodunun boşluksuz biçimi: okutma 'AB 12'yi barkod olarak 'AB12' diye arar */
  private stokBosluksuz = new Map<string, KodSahibi[]>();

  private static koy(m: Map<string, KodSahibi[]>, k: string, s: KodSahibi) {
    const l = m.get(k);
    if (l) l.push(s);
    else m.set(k, [s]);
  }

  ekle(alan: 'barcode' | 'sku', v: string, s: KodSahibi) {
    if (alan === 'barcode') return KodDefteri.koy(this.barkod, anahtar(barkodYaz(v) ?? v), s);
    KodDefteri.koy(this.stok, anahtar(v), s);
    KodDefteri.koy(this.stokBosluksuz, anahtar(barkodYaz(v) ?? v), s);
  }

  /** Kodu taşıyan başka ürün; ürünün kendi barkodu ile kendi stok kodu aynı olabilir */
  baskasi(alan: 'barcode' | 'sku', v: string, kim: string): KodSahibi | null {
    const bosluksuz = anahtar(barkodYaz(v) ?? v);
    const adaylar = alan === 'barcode' ? [this.barkod.get(bosluksuz), this.stokBosluksuz.get(bosluksuz)] : [this.stok.get(anahtar(v)), this.barkod.get(bosluksuz)];
    for (const l of adaylar) {
      const s = l?.find((x) => x.kim !== kim);
      if (s) return s;
    }
    return null;
  }
}

/**
 * Listedeki mağaza kalemlerinin barkodu ve stok kodu, çakışmalar çözülmüş haliyle. Mağazada kod tekildir: aynı kod iki
 * üründe olursa okutma 409 `barcode_ambiguous` verir ve o barkodda satış durur. Bu yüzden ikinci kopya hiç yazılmaz; ürün
 * kodsuz yazılır, çekim düşmez. Kodu kim tutar:
 *
 * 1. **Panelin listesinin yönetmediği ürün** (kasada açılmış, siteden gelmiş, sayısal kimlikli panel kalemi; kasada gizli
 *    olsa da): eşitleme ona dokunmaz ve kodu zaten onda, okutma bugün onu buluyor. Kodu sessizce taşımak kasiyerin okuttuğu
 *    ürünü ve fiyatını habersiz değiştirirdi. Yönetici o üründen kodu kaldırınca sonraki olağan çekim panelin ürününe yazar
 *    (çakışma sürerken `magazaIzi` yazılmaz, çekim koşulsuz kalır).
 * 2. **Panelin kalemleri arasında:** menüdeki ürün menüde olmayandan önce, barkod stok kodundan önce (okutmanın asıl kodu),
 *    sonra listenin (kimlik) sırası: önce açılan ürün kodunu korur, sonuç çekimden çekime değişmez. Panel aynı kodu iki ürüne
 *    zaten yazmaz; burada kalan yalnız GTIN denkleri ve barkod / stok kodu çaprazıdır.
 * 3. **Panelin tam listesinde artık olmayan** perakende ürünü kodunu listedeki ürüne bırakır (panelde kalem silinmiş, kod
 *    başka ürüne verilmiş). Liste tamamlanmadıysa ya da kalemi bozuk geldiyse ürün kodunu korur.
 *
 * Hesap listenin SON haline bakar: panelde iki ürünün barkodu yer değiştirince arada sahte çakışma doğmaz
 */
export function magazaKodlariniDagit(
  t: Tx,
  liste: {
    items: readonly { id: string; name: string; onMenu: boolean; magaza?: PanelMagazaAlanlari }[];
    gorulenler: readonly string[];
    complete: boolean;
    kimliksiz: number;
  },
  kasadaVar: (extId: string) => boolean,
): KodDagitimi {
  const out: KodDagitimi = { kodlar: new Map(), cakismalar: [], birakilan: [] };
  // Kasada olmayan ve menüde olmayan kalem için ürün açılmaz: kod tutmaz
  const kalemler = liste.items.filter((i) => i.magaza && (i.onMenu || kasadaVar(i.id)));
  if (!kalemler.length) return out;
  const yazilacak = new Set(kalemler.map((i) => i.id));
  const listede = new Set(liste.gorulenler);
  const tam = liste.complete && liste.kimliksiz === 0;
  const defter = new KodDefteri();
  const P = schema.products;
  const dusen: { id: string; extId: string; name: string; barcode: string | null; sku: string | null }[] = [];
  const satirlar = t
    .select({ id: P.id, name: P.name, barcode: P.barcode, sku: P.sku, extSource: P.extSource, extId: P.extId, hidden: P.hidden, extRemovedAt: P.extRemovedAt })
    .from(P)
    .where(or(isNotNull(P.barcode), isNotNull(P.sku)))
    .all();
  for (const p of satirlar) {
    if (p.extSource === 'panel' && p.extId && yazilacak.has(p.extId)) continue;
    if (tam && panelMagazaUrunu(p) && !listede.has(p.extId!)) {
      dusen.push({ id: p.id, extId: p.extId!, name: p.name, barcode: p.barcode, sku: p.sku });
      continue;
    }
    const s: KodSahibi = { kim: p.id, ad: p.name, yer: p.extRemovedAt != null ? 'kaldirildi' : p.hidden ? 'gizli' : null };
    if (p.barcode) defter.ekle('barcode', p.barcode, s);
    if (p.sku) defter.ekle('sku', p.sku, s);
  }
  for (const i of kalemler) out.kodlar.set(i.id, { barcode: null, sku: null });
  for (const menude of [true, false]) {
    for (const alan of ['barcode', 'sku'] as const) {
      for (const i of kalemler) {
        const v = i.onMenu === menude ? i.magaza![alan] : null;
        if (!v) continue;
        const kim = `panel:${i.id}`;
        const sahip = defter.baskasi(alan, v, kim);
        if (!sahip) {
          defter.ekle(alan, v, { kim, ad: i.name, yer: menude ? null : 'kaldirildi' });
          out.kodlar.get(i.id)![alan] = v;
        } else if (menude) {
          // Menüde olmayan ürünün yazılamayan kodu söylenmez: satılmıyor, menüye dönünce yeniden hesaplanır
          out.cakismalar.push({ extId: i.id, ad: i.name, alan: alan === 'barcode' ? 'barkod' : 'stok kodu', deger: v, sahipId: sahip.kim, sahip: sahip.ad, yer: sahip.yer });
        }
      }
    }
  }
  for (const p of dusen) {
    const degisen: { barcode?: null; sku?: null } = {};
    const ayrinti: string[] = [];
    if (p.barcode && defter.baskasi('barcode', p.barcode, p.id)) {
      degisen.barcode = null;
      ayrinti.push(`barkod ${p.barcode} → yok`);
    }
    if (p.sku && defter.baskasi('sku', p.sku, p.id)) {
      degisen.sku = null;
      ayrinti.push(`stok kodu ${p.sku} → yok`);
    }
    if (ayrinti.length) out.birakilan.push({ id: p.id, extId: p.extId, ad: p.name, degisen, ayrinti: ayrinti.join(', ') });
  }
  return out;
}

/** Panelin ürününe bağlanan, kasada açılmış ürün */
export interface BaglananUrun {
  productId: string;
  extId: string;
  ad: string;
  kod: string;
  eski: number;
  yeni: number;
}

/**
 * Kasada açılmış ürünün panelin yeni kalemiyle aynı ürün olduğu tek durum (yalnız `panel` kipinde): menüdeki kalem kasada
 * henüz yok, barkodu kasada tam bir üründe (stok kodu olarak da başkasında değil) ve listede başka kalemde yok; o ürün
 * kasada açılmış ve gizli değil. Kimliği döner; çağıran satırı panele bağlar: ürün kimliği, satış geçmişi, stok bakiyesi
 * ve açık satışın kalemleri yerinde kalır, ad ve fiyat panelinki olur ve değişiklik söylenir. Öteki bütün durumlarda kodu
 * tutan ürün kodunu korur (`magazaKodlariniDagit` kural 1) ve uyarı verilir
 */
export function barkodlaBaglanacaklar(t: Tx, items: readonly { id: string; onMenu: boolean; siteMenuId: string | null; magaza?: PanelMagazaAlanlari }[], kasadaVar: (extId: string) => boolean): Map<string, string> {
  const out = new Map<string, string>();
  const adaylar = items.filter((i) => i.magaza?.barcode && i.onMenu && !i.siteMenuId && !kasadaVar(i.id));
  if (!adaylar.length) return out;
  const listedeKac = new Map<string, number>();
  for (const i of items) if (i.magaza?.barcode) listedeKac.set(anahtar(i.magaza.barcode), (listedeKac.get(anahtar(i.magaza.barcode)) ?? 0) + 1);
  const P = schema.products;
  const satirlar = t
    .select({ id: P.id, barcode: P.barcode, sku: P.sku, extSource: P.extSource, hidden: P.hidden, extRemovedAt: P.extRemovedAt })
    .from(P)
    .where(or(isNotNull(P.barcode), isNotNull(P.sku)))
    .all();
  const tasiyan = new Map<string, Set<string>>();
  const barkodlu = new Map<string, (typeof satirlar)[number]>();
  for (const p of satirlar) {
    for (const v of [p.barcode, p.sku]) {
      if (!v) continue;
      const k = anahtar(barkodYaz(v) ?? v);
      (tasiyan.get(k) ?? tasiyan.set(k, new Set()).get(k)!).add(p.id);
    }
    if (p.barcode) barkodlu.set(anahtar(barkodYaz(p.barcode) ?? p.barcode), p);
  }
  for (const i of adaylar) {
    const k = anahtar(i.magaza!.barcode!);
    const p = barkodlu.get(k);
    if (!p || listedeKac.get(k) !== 1 || tasiyan.get(k)!.size !== 1) continue;
    if (p.extSource != null || p.hidden || p.extRemovedAt != null) continue;
    out.set(i.id, p.id);
  }
  return out;
}

/** Bağlanan ürünün iletisi: değişiklik listesi ve denetim kaydı (Genel bakış uyarısı ekranın dilinde yazar) */
export const baglandiMetni = (b: BaglananUrun): string => cevir('tr', 'uyari.menuBaglandi', { ad: b.ad, kod: b.kod, eski: tl(b.eski), yeni: tl(b.yeni) });

// ─── Karşılaştırma ve metinler ──────────────────────────────────────────────

const ozet = (metin: string | null) => {
  const n = niteliklerOku(metin);
  return n ? n.map((x) => `${x.name}: ${x.value}`).join(', ') : 'yok';
};

/**
 * Kayıtlı ürünle panelin değerleri arasındaki fark, denetim kaydının diliyle (eski → yeni); fark yoksa null. Liste fiyatı
 * ayrı: fiyat değişikliği gibi sayılır ve tutarıyla söylenir (AGENTS.md kural 4). Az kalan eşiği ve son bilinen yer burada
 * yok: sessiz yazılırlar (applyPanelMenu), mağazanın eşiği değişince ya da sayım uygulanınca bütün ürünler listeye dökülmesin
 */
export function magazaFarki(once: PanelMagazaAlanlari, yeni: PanelMagazaAlanlari): { bilgi: string | null; liste: string | null } {
  const satir = (ad: string, a: string | null, b: string | null, yaz: (v: string | null) => string = (v) => v ?? 'yok') => (a !== b ? `${ad} ${yaz(a)} → ${yaz(b)}` : null);
  const bilgi = [
    satir('barkod', once.barcode, yeni.barcode),
    satir('stok kodu', once.sku, yeni.sku),
    satir('grup kodu', once.groupCode, yeni.groupCode),
    satir('nitelikler', once.attributes, yeni.attributes, ozet),
    satir('satış birimi', once.saleUnit, yeni.saleUnit, (v) => (v ? satisBirimiAdi(v) : 'yok')),
  ].filter((x): x is string => !!x);
  const tutar = (v: number | null) => (v == null ? 'yok' : tl(v));
  return { bilgi: bilgi.length ? bilgi.join(', ') : null, liste: once.listPrice !== yeni.listPrice ? `liste fiyatı ${tutar(once.listPrice)} → ${tutar(yeni.listPrice)}` : null };
}

const YER = { gizli: ', kasada gizli', kaldirildi: ', şubenin menüsünde değil' } as const;
const cakismaMetni = (c: KodCakismasi) => `${c.ad}: ${c.alan} ${c.deger}, “${c.sahip}” ürününde${c.yer ? YER[c.yer] : ''}`;
const ornekler = (l: string[]) => `${l.slice(0, 3).join('; ')}${l.length > 3 ? '; …' : ''}`;

/** Çakışmanın denetim kaydı: yalnız yeni çıkan çakışmalar (aynı çakışma her çekimde yeniden yazılmaz) */
export const cakismaDenetimi = (l: KodCakismasi[]): string =>
  l.length === 1
    ? cevir('tr', 'uyari.menuKodCakisma', { ad: l[0]!.ad, kod: l[0]!.deger, sahip: l[0]!.sahip })
    : `${PANEL_ADI}nden gelen ${l.length} barkod ya da stok kodu yazılmadı, kod başka bir üründe: ${ornekler(l.map(cakismaMetni))}`;

/** Çakışmanın kayıttaki izi: kalem, alan, değer ve kodu taşıyan ürün */
export const cakismaIzi = (c: KodCakismasi): string => `${c.extId}|${c.alan}|${c.deger}|${c.sahipId}`;

/** Durum kartının mağaza uyarısı (bozuk alanlar ve çakışmalar); yoksa null */
export function magazaUyarisi(bozuk: readonly BozukAlan[], cakismalar: readonly KodCakismasi[]): string | null {
  const parcalar = [
    bozuk.length && `${bozuk.length} mağaza bilgisi geçersiz geldi, yalnız o bilgi boş bırakıldı (${ornekler(bozuk.map((b) => `${b.ad}: ${b.neden}`))}). ${PANEL_ADI}nde ürünü denetleyin`,
    cakismalar.length &&
      `${cakismalar.length} barkod ya da stok kodu başka bir üründe olduğu için yazılmadı (${ornekler(cakismalar.map(cakismaMetni))}). Kodu öteki üründen kaldırın ya da ${PANEL_ADI}nde düzeltin; sonraki eşitlemede yazılır`,
  ].filter((x): x is string => !!x);
  return parcalar.length ? parcalar.join('. ') : null;
}
