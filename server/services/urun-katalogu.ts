import { createHash } from 'node:crypto';
import { and, asc, eq, inArray, isNotNull, isNull, sql } from 'drizzle-orm';
import type { ProductDTO } from '@shared/types';
import { kapiAcik } from '@shared/profil-ekranlari';
import { aramaParcalari, hepsiTabloda, magazaEslesir, magazaEsanlamlari } from '@shared/magaza-arama';
import { barkodDenkleri, barkodYaz, urunKoduYaz, urunMagazaAlanlari } from '@shared/urun-alanlari';
import { BENZER_EN_COK, BENZER_ESIGI, fold, karsilikEslesir, similarTo, similarTokens, similarWords, variants } from '@shared/urun-arama';
import { satistaGorunur } from '@shared/urun-kaynagi';
import { etkinVergiKoduAlani } from '@shared/vergi';
import { type DB, schema, tx, type Tx } from '../db/client';
import { bus } from '../lib/events';
import { kasaProfili } from '../lib/profil';
import { kasadaEkAcik } from '../lib/profil-kapisi';
import { urunMaliyetiOkuyucu } from '../sync/maliyetler';
import { Effects } from '../lib/effects';

/**
 * Ürün kataloğu (KP-14; ölçüm ve hedefler docs/olcum/KP-14-buyuk-katalog.md): açılış verisinin ürün listesi, mağaza
 * kasasında koşullu ürün yükünün işareti, barkodla ürün ve sunucuda arama. Yanıtlardaki ürün HEP açılış verisindeki
 * biçimdedir (`ProductDTO`; maliyet yalnız `rapor.maliyet` ile, `withCost`).
 *
 * Kafe kasasında (profil varsayılan) liste bugünkü gibi açılış verisinin içindedir ve buradaki bellek hiç kurulmaz; mağaza
 * kasasında (`magazaUrun` eki) açılış verisi listenin yerine işaretini (`urunIsareti`) taşır, liste GET /api/urunler'den
 * ETag ile gelir (server/routes/urunler.ts).
 */

/**
 * Ürün listesi: açılış verisinin `products`'ı (Yönetim › Ürünler de bunu okur). `ids` verilirse yalnız o ürünler (barkodla
 * ürün): dizinli sorgularla, listenin tamamı kurulmadan
 */
export function menuProducts(t: Tx | DB, withCost: boolean, ids?: readonly string[]): ProductDTO[] {
  const q = urunSorgulari(t, ids);
  const byProduct = new Map<string, string[]>();
  for (const l of q.baglar.all()) (byProduct.get(l.productId) ?? byProduct.set(l.productId, []).get(l.productId)!).push(l.groupId);
  const maliyeti = withCost ? urunMaliyetiOkuyucu() : null;
  return q.urunler
    .all()
    .map((p) => ({
      id: p.id,
      categoryId: p.categoryId,
      name: p.name,
      shortName: p.shortName,
      description: p.description,
      price: p.price,
      priceL: p.priceL,
      kdvRate: p.kdvRate,
      // Vergi kodu (KP-6b): yalnız profilinde vergi bölümü olan kasada, kodsuz ürünün kodu orandan çözülmüş; Türkiye'de
      // alan hiç yok (açılış verisi ve ürün listesi aynı)
      ...etkinVergiKoduAlani(p.kdvRate, p.taxCode),
      stationId: p.stationId,
      color: p.color,
      image: p.image,
      active: p.active,
      soldOutBy: p.soldOutBy ?? null,
      hidden: p.hidden,
      favorite: p.favorite,
      sort: p.sort,
      tags: p.tags,
      allergens: p.allergens,
      barcode: p.barcode,
      isService: p.isService,
      portionsLeft: p.portionsLeft,
      extSource: p.extSource ?? null,
      extId: p.extId,
      siteMenuId: p.siteMenuId,
      extRemovedAt: p.extRemovedAt ?? null,
      posName: p.posName,
      // Mağaza ürün alanları (KP-13): yalnız dolu olanlar; kafede hiçbiri yazılmaz (yanıt aynı)
      ...urunMagazaAlanlari(p),
      ...(maliyeti ? { cost: maliyeti(p) } : {}),
      optionGroupIds: byProduct.get(p.id) ?? [],
    }));
}

/** Listenin iki sorgusu (seçenek bağları, ürünler); `ids` ile birincil anahtar ve bağın ürün dizininden (testte EXPLAIN) */
export function urunSorgulari(t: Tx | DB, ids?: readonly string[]) {
  const L = schema.productOptionGroups;
  const P = schema.products;
  return {
    baglar: t.select().from(L).where(ids ? inArray(L.productId, [...ids]) : undefined).orderBy(asc(L.sort)),
    urunler: t.select().from(P).where(ids ? inArray(P.id, [...ids]) : undefined).orderBy(asc(P.sort), asc(P.name)),
  };
}

/**
 * Açılış verisindeki ürünler: mağazada günlük porsiyon sayacı yok (KP-12), kafe iken yazılmış sayaç kayıtta kalır, satışta
 * sayılmaz, ekranda görünmez (`portionsLeft: null`)
 */
export function acilisUrunleri(t: Tx | DB, withCost: boolean, ids?: readonly string[]): ProductDTO[] {
  const list = menuProducts(t, withCost, ids);
  return kapiAcik('porsiyon', kasaProfili(t)) ? list : list.map((p) => ({ ...p, portionsLeft: null }));
}

// ─── Bellek: listenin metni, işareti ve arama dizini ─────────────────────────

/**
 * Menü ve ayar olaylarının sayacı: ürünü, seçenek bağını ve profili (vergi kodu, porsiyon kapısı) değiştiren her yazım
 * `menu` ya da `settings` yayar (AGENTS.md kural 5). Parmak izinin bir parçası
 */
let olaySayaci = 0;
bus.on('event', (e: { topic: string }) => {
  if (e.topic === 'menu' || e.topic === 'settings') olaySayaci += 1;
});

/**
 * Listenin parmak izi: olay sayacı ve ürün tablosunun özeti (satır sayısı, en son ve toplam `updated_at`, seçenek bağı
 * sayısı). Olay yaymayan bir yazım (`updated_at`'i değiştiren) de belleği eskitir; ikisi birden kaçmazsa liste tazedir.
 * Sorgu tabloyu tarar (10.000 üründe ~1 ms; ölçüm belgede), ürün kaydı okunmaz
 */
function parmakIzi(t: Tx | DB): string {
  const P = schema.products;
  const r = t.select({ n: sql<number>`count(*)`, u: sql<number | null>`max(${P.updatedAt})`, s: sql<number>`total(${P.updatedAt})` }).from(P).get();
  const o = t.select({ n: sql<number>`count(*)` }).from(schema.productOptionGroups).get();
  return `${olaySayaci}.${r?.n ?? 0}.${r?.u ?? 0}.${r?.s ?? 0}.${o?.n ?? 0}`;
}

/** Bir yetkinin (maliyet gören `m`, görmeyen `g`) listesi: yanıtın metni ve işareti */
export interface UrunGorunumu {
  /** ETag (tırnaklı): `"m-<özet>"` ya da `"g-<özet>"`; maliyet gören ile görmeyen aynı işareti paylaşmaz */
  etag: string;
  /** Açılış verisinin `urunIsareti`'si (tırnaksız) */
  isaret: string;
  /** GET /api/urunler gövdesi: `{"products":[…]}` */
  metin: string;
  urunler: ProductDTO[];
  /** Kimlikten ürüne (arama sonucunu listenin nesneleriyle verir) */
  harita: Map<string, ProductDTO>;
}

interface AramaSatiri {
  id: string;
  /** Katlanmış ad (adın başı) */
  ad: string;
  /** Katlanmış ad, kısa ad, barkod, stok kodu, grup kodu ve nitelik değerleri */
  icerik: string;
  /** Ad ve kısa adın sözcükleri (yazım hatası toleransı, `similarTokens`; kodlar ve nitelikler değil: okunan kodun bir hanesi
   * yanlışsa başka ürünün kodu "benzer" çıkmasın) */
  sozcukler: string[];
  /** Nitelik değerlerinin ve kategori yolunun sözcükleri: yalnız mağazanın eşanlamlı aramasında (shared/magaza-arama.ts) */
  nitelikler: string[];
  kategori: string[];
}

interface Bellek {
  iz: string;
  gorunum: { m?: UrunGorunumu; g?: UrunGorunumu };
  /** Satış ekranında görünen ürünler (gizli ve menüden kaldırılmış hariç), listenin sırasıyla */
  dizin?: { satirlar: AramaSatiri[]; gorunur: Set<string> };
}

let bellek: Bellek | null = null;
/** Testler için: liste ve dizin kaç kez kuruldu */
export const katalogSayaci = { liste: 0, dizin: 0 };

function bellekAl(t: Tx | DB): Bellek {
  const iz = parmakIzi(t);
  if (!bellek || bellek.iz !== iz) bellek = { iz, gorunum: {} };
  return bellek;
}

/** Yetkinin listesi (bellekten; parmak izi değiştiyse yeniden kurulur) */
export function urunGorunumu(t: Tx | DB, withCost: boolean): UrunGorunumu {
  return gorunumKur(t, bellekAl(t), withCost);
}

function gorunumKur(t: Tx | DB, b: Bellek, withCost: boolean): UrunGorunumu {
  const k = withCost ? 'm' : 'g';
  const var_ = b.gorunum[k];
  if (var_) return var_;
  katalogSayaci.liste += 1;
  const urunler = acilisUrunleri(t, withCost);
  const metin = JSON.stringify({ products: urunler });
  const isaret = `${k}-${createHash('sha1').update(metin).digest('base64url')}`;
  const g: UrunGorunumu = { etag: `"${isaret}"`, isaret, metin, urunler, harita: new Map(urunler.map((p) => [p.id, p])) };
  b.gorunum[k] = g;
  return g;
}

/** İstekteki `If-None-Match` bu işareti taşıyor mu (liste, `W/` öneki, `*`) */
export function isaretUyar(ifNoneMatch: string | undefined | null, etag: string): boolean {
  if (!ifNoneMatch) return false;
  return ifNoneMatch.split(',').some((x) => {
    const v = x.trim().replace(/^W\//, '');
    return v === '*' || v === etag;
  });
}

// ─── Barkodla ürün ───────────────────────────────────────────────────────────

/**
 * Barkod ya da stok koduyla eşleşen ürünler: tek dizinli sorgu (products_barcode_idx, products_sku_idx; tests/buyuk-katalog
 * EXPLAIN QUERY PLAN'ı denetler), listenin sırasıyla, en çok `limit`. Değer listesi (`barkodDenkleri`: aynı GTIN'in en çok
 * dört biçimi) `IN (…)` ile aranır, yine dizinden
 */
export function koduSorgusu(t: Tx | DB, alan: 'barcode' | 'sku', v: string | readonly string[], limit: number) {
  const P = schema.products;
  const kolon = alan === 'barcode' ? P.barcode : P.sku;
  return t
    .select({ id: P.id, name: P.name, hidden: P.hidden, active: P.active })
    .from(P)
    .where(typeof v === 'string' ? eq(kolon, v) : inArray(kolon, [...v]))
    .orderBy(asc(P.sort), asc(P.name))
    .limit(limit);
}

export type BarkodSonucu =
  | { durum: 'tek'; urun: ProductDTO; yol: 'barcode' | 'sku' }
  | { durum: 'yok' }
  | { durum: 'cok'; eslesen: { id: string; name: string; hidden: boolean; active: boolean }[] };

/** Okunan metnin barkod ve stok kodu olarak aranacak değerleri (`barkodYaz`, `urunKoduYaz`; ikisinde de GTIN denkleri) */
export function okunanDegerler(okunan: string): { barcode: string[]; sku: string[] } {
  const b = barkodYaz(okunan);
  const s = urunKoduYaz(okunan);
  return { barcode: b ? barkodDenkleri(b) : [], sku: s ? barkodDenkleri(s) : [] };
}

/**
 * Okunan metin barkod (`barkodYaz`: boşluksuz, büyük harf) ve stok kodu (`urunKoduYaz`; raf etiketi) olarak aranır; ikisi de
 * dizinli tek sorgudur (products_barcode_idx, products_sku_idx) ve GTIN denkleriyle (`barkodDenkleri`: EAN-13 olarak okunan
 * UPC-A da bulunur). Barkod eşleşmesi önce gelir (`yol`), ama iki sorgu HEP koşar: bir ürünün barkodu başka bir ürünün stok
 * koduyla aynıysa (raf etiketi) iki ürün eşleşir ve `cok` döner (inceleme, 11 Ara 2026: tek ürün sanılıp yanlışı satılmaz).
 * Ürün açılış verisindeki gibi döner: gizli, Tükendi ya da şubenin menüsünden kaldırılmış ürün de durumuyla (`hidden`,
 * `active`, `extRemovedAt`) gelir, satış ekranı karar verir ("bu barkod yok" denmez: kasiyer ürünü yeniden açmaya kalkmaz).
 * Mağazada barkod ve stok kodu yazma anında tekildir (çapraz ve GTIN denkleriyle); kafeden dönen kasanın eski yinelenen
 * barkodunda `cok`. Kafe döneminden kalan çevrilmemiş barkodlar profil mağazaya geçerken ve açılışta bir kez çevrilir
 * (`magazaBarkodlariniYaz`), okutma onları eşit sorguyla bulur
 */
export function barkodlaUrun(t: Tx | DB, okunan: string, withCost: boolean): BarkodSonucu {
  const d = okunanDegerler(okunan);
  const eslesen = new Map<string, { id: string; name: string; hidden: boolean; active: boolean }>();
  const yol = new Map<string, 'barcode' | 'sku'>();
  for (const alan of ['barcode', 'sku'] as const) {
    if (!d[alan].length) continue;
    for (const x of koduSorgusu(t, alan, d[alan], 11).all()) {
      if (!eslesen.has(x.id)) eslesen.set(x.id, x);
      if (!yol.has(x.id)) yol.set(x.id, alan);
    }
  }
  if (eslesen.size > 1) return { durum: 'cok', eslesen: [...eslesen.values()].slice(0, 10) };
  const [tek] = eslesen.keys();
  if (tek) {
    const urun = acilisUrunleri(t, withCost, [tek])[0];
    if (urun) return { durum: 'tek', urun, yol: yol.get(tek)! };
  }
  return { durum: 'yok' };
}

/**
 * Mağaza kasasında saklanan barkodların `barkodYaz` biçimine çevrilmesi (inceleme, 11 Ara 2026): kafe kasası barkodu olduğu
 * gibi saklar ('6161000000019 ', küçük harf); kasa mağazaya dönünce bu kayıtlar okutmanın eşit sorgusuyla bulunmaz ve aynı
 * barkodu çevrilmiş haliyle taşıyan yeni ürün tek ürün sanılır. Profil mağazaya geçerken (server/sync/panel-profil.ts) ve
 * kasa açılırken bir kez koşar; çevrilecek kayıt yoksa hiçbir şey yazmaz. Her çevrim denetim kaydına yazılır; çevrimden
 * sonra çevrilen bir ürünle başka bir ürün aynı barkodu (ya da aynı GTIN'i) taşıyorsa uyarı yazılır (okutma o barkodda 409 verir, ürün listeden seçilir).
 * Kafe kasasında hiçbir şey yapmaz. `menu` olayını çağıran yayar (döndürülen sayı > 0 ise)
 */
export function magazaBarkodlariniYaz(t: Tx | DB, fx: Effects, now = Date.now()): number {
  if (!kasadaEkAcik('magazaUrun', t)) return 0;
  const P = schema.products;
  const satirlar = t.select({ id: P.id, name: P.name, barcode: P.barcode }).from(P).where(isNotNull(P.barcode)).all();
  let n = 0;
  const cevrilen = new Set<string>();
  const gtin = new Map<string, { id: string; name: string; barcode: string }[]>();
  for (const p of satirlar) {
    const yeni = barkodYaz(p.barcode!);
    if (yeni !== p.barcode) {
      t.update(P).set({ barcode: yeni, updatedAt: now }).where(eq(P.id, p.id)).run();
      fx.audit(t, {
        action: 'menu.product',
        entity: 'product',
        entityId: p.id,
        message: `Mağaza kasası barkodu okutmaya uygun biçime çevirdi: ${p.name} ${JSON.stringify(p.barcode)} → ${yeni ?? 'boş'}`,
        data: { from: { barcode: p.barcode }, to: { barcode: yeni } },
      });
      n++;
      cevrilen.add(p.id);
    }
    if (!yeni) continue;
    const k = barkodDenkleri(yeni).at(-1)!;
    (gtin.get(k) ?? gtin.set(k, []).get(k)!).push({ id: p.id, name: p.name, barcode: yeni });
  }
  if (!n) return 0;
  // Uyarı yalnız bu çevrimin ortaya çıkardığı yinelenme için (önceden de yinelenen barkod okutmada zaten 409 veriyordu)
  for (const [k, urunler] of gtin) {
    if (urunler.length < 2 || !urunler.some((u) => cevrilen.has(u.id))) continue;
    const barkodlar = [...new Set(urunler.map((u) => u.barcode))].join(' / ');
    fx.audit(t, {
      action: 'menu.product',
      severity: 'uyari',
      entity: 'product',
      entityId: urunler[0]!.id,
      message: `${barkodlar} barkodu birden çok üründe: ${urunler.map((u) => u.name).join(', ')}. Okutmada ürün listeden seçilir; yinelenen barkodu Yönetim › Ürünler'de düzeltin`,
      data: { barcode: k, products: urunler.map((u) => u.id) },
    });
  }
  return n;
}

/** Açılışta bir kez (server/index.ts): tek işlem, sonra `menu` olayı; kafede ve çevrilecek kayıt yokken hiçbir şey yazmaz */
export function acilistaMagazaBarkodlari(): number {
  if (!kasadaEkAcik('magazaUrun')) return 0;
  const fx = new Effects();
  const n = tx((t) => magazaBarkodlariniYaz(t, fx));
  if (n) fx.emit({ topic: 'menu', kind: 'product.updated' });
  fx.flush();
  return n;
}

// ─── Aynı grubun ürünleri ───────────────────────────────────────────────────

/** Bir grubun satış ekranına verilen ürünleri en çok bu kadar (bir türün renk ve ebat çeşitleri) */
export const GRUP_EN_COK = 50;

/**
 * Grup koduyla satışta görünen ürünlerin kimlikleri: tek dizinli sorgu (products_group_code_idx; tests/urun-grubu
 * EXPLAIN QUERY PLAN'ı denetler), listenin sırasıyla (eş sıra ve adda kimlikle: sınırda hangi ürünün düşeceği istekten
 * isteğe değişmez), en çok `limit`. Kasada gizli ve şubenin menüsünden kaldırılmış ürün yok (`satistaGorunur`'ün sorgudaki
 * karşılığı)
 */
export function grupSorgusu(t: Tx | DB, kod: string, limit: number) {
  const P = schema.products;
  return t
    .select({ id: P.id })
    .from(P)
    .where(and(eq(P.groupCode, kod), eq(P.hidden, false), isNull(P.extRemovedAt)))
    .orderBy(asc(P.sort), asc(P.name), asc(P.id))
    .limit(limit);
}

/**
 * Aynı grubun ürünleri (KS16; satış ekranında "öbür renk ve ebatlar"): grup kodu saklandığı biçimde aranır (`urunKoduYaz`),
 * ürünler açılış verisindeki biçimde ve listenin sırasıyla döner; Tükendi ürün durumuyla, gizli ve menüden kaldırılmış ürün
 * hiç (aramadaki gibi). Katalog belleği kurulmaz: kimlikler dizinden, ürünler birincil anahtardan okunur. En çok `limit`
 * (≤ 50) ürün; `more` fazlası var mı. Boş kod boş liste
 */
export function grupUyeleri(t: Tx | DB, kod: string, limit: number, withCost: boolean): { products: ProductDTO[]; more: boolean } {
  const k = urunKoduYaz(kod);
  if (!k) return { products: [], more: false };
  const ids = grupSorgusu(t, k, limit + 1).all().map((r) => r.id);
  if (!ids.length) return { products: [], more: false };
  // Sıra kimlik sorgusununki: ürün okuması eş sıra ve adda kendi sırasıyla dönebilir
  const yer = new Map(ids.map((id, i) => [id, i]));
  const urunler = acilisUrunleri(t, withCost, ids.slice(0, limit)).sort((a, b) => yer.get(a.id)! - yer.get(b.id)!);
  return { products: urunler, more: ids.length > limit };
}

// ─── Sunucuda arama ─────────────────────────────────────────────────────────

export const ARAMA_EN_COK = 50;
export const ARAMA_VARSAYILAN = 20;
/** İçerik araması (adın ortası, kodlar, nitelikler) en az bu kadar harfle; daha kısa sorgu yalnız adın başını arar */
export const ICERIK_EN_AZ = 2;

function dizinAl(t: Tx | DB, b: Bellek): { satirlar: AramaSatiri[]; gorunur: Set<string> } {
  if (b.dizin) return b.dizin;
  katalogSayaci.dizin += 1;
  // Kaynak liste maliyetsiz görünüm: arama alanları yetkiye bağlı değil
  const urunler = gorunumKur(t, b, false).urunler;
  const kategoriler = new Map(t.select({ id: schema.categories.id, name: schema.categories.name }).from(schema.categories).all().map((k) => [k.id, similarTokens(fold(k.name))]));
  const satirlar = urunler.filter(satistaGorunur).map((p) => {
    const icerik = fold([p.name, p.shortName, p.barcode, p.sku, p.groupCode, ...(p.attributes ?? []).map((a) => a.value)].filter(Boolean).join(' '));
    return {
      id: p.id,
      ad: fold(p.name),
      icerik,
      sozcukler: similarTokens(fold([p.name, p.shortName].filter(Boolean).join(' '))),
      nitelikler: similarTokens(fold((p.attributes ?? []).map((a) => a.value).join(' '))),
      kategori: kategoriler.get(p.categoryId) ?? [],
    };
  });
  b.dizin = { satirlar, gorunur: new Set(satirlar.map((d) => d.id)) };
  return b.dizin;
}

/**
 * Yazılan sözcük katlanmış metinde bir sözcüğün başında mı. Metin parçalanmadan bakılır: yazılan sözcük noktalama taşıyabilir
 * ("blue-mug" kodu, "off-white" rengi, "cup & saucer" adı). Noktalamayla başlayan yazılış nerede geçerse geçsin baştadır
 */
function sozcukBasinda(metin: string, w: string): boolean {
  const harf = /[a-z0-9]/;
  for (let i = metin.indexOf(w); i >= 0; i = metin.indexOf(w, i + 1)) if (i === 0 || !harf.test(metin[i - 1]!) || !harf.test(w[0]!)) return true;
  return false;
}

/**
 * Satış ekranının araması, sunucuda: ad, kısa ad, barkod, stok kodu, grup kodu ve nitelik değerleri; büyük/küçük harf ve
 * aksan istemcinin aramasıyla aynı kuralla (`fold`, shared/urun-arama.ts: Türkçe küçültme, ı → i, aksan atılır) gözetilmez.
 * Kesin sonuçların sırası: tam barkod ya da stok kodu (dizinli sorgu), adın başı, içerik (sorgunun bütün sözcükleri). Sonra
 * benzerler: shared/urun-arama.ts'in işlevleriyle Türkçe ↔ İngilizce karşılıklar (`variants` sorgunun karşılıkla
 * değiştirilmiş hali; `karsilikEslesir` yalnız adın ve kısa adın sözcük başında, kodlarda ve niteliklerde değil) ve
 * bunlarla bulunan bu kadardan azsa (`BENZER_ESIGI`) en çok `BENZER_EN_COK` yazım hatası benzeri (`similarTo`); aynı sırada
 * listenin sırası. Dili Türkçe olmayan mağazada karşılıklardan sonra eşanlamlılar da aranır (shared/magaza-arama.ts: "blue
 * towels" rengi Mavi olan Havlu'yu bulur; önce ad ve nitelikte, sonra kategori yoluyla) ve onlar da benzerdir; orada
 * sözlükteki bir sözcüğü yalnız sözcük ortasında taşıyan ürün ("bag" → "Tabağı") en sona kalır. Kesin sonuçlar ve sıraları
 * benzerlerden etkilenmez, benzerler yalnız sona eklenir ve `similarFrom` (benzerlerin listedeki ilk yeri; benzer yoksa
 * listenin boyu) onları ayırır: satış ekranı benzerleri "Benzer" başlığıyla gösterir, Enter yalnız kesin sonucu ekler. Gizli
 * ve menüden kaldırılmış ürün yok (satış ekranının araması gibi: `satistaGorunur`), Tükendi ürün durumuyla. En çok `limit`
 * (≤ 50) ürün; `more` fazlası var mı. Boş sorgu boş liste; tek harf yalnız adın başını ve tam kodu arar
 */
export function urunAra(t: Tx | DB, q: string, limit: number, withCost: boolean): { products: ProductDTO[]; more: boolean; similarFrom: number } {
  const k = fold(q).trim().replace(/\s+/g, ' ');
  if (!k) return { products: [], more: false, similarFrom: 0 };
  const b = bellekAl(t);
  const gorunum = gorunumKur(t, b, withCost);
  const { satirlar: dizin, gorunur } = dizinAl(t, b);
  const secilen: string[] = [];
  const alindi = new Set<string>();
  const ekle = (id: string) => {
    if (alindi.has(id) || !gorunur.has(id)) return;
    alindi.add(id);
    secilen.push(id);
  };
  // 1. Tam barkod ve stok kodu (dizinli)
  const kod = okunanDegerler(q);
  if (kod.barcode.length) for (const r of koduSorgusu(t, 'barcode', kod.barcode, limit + 1).all()) ekle(r.id);
  if (kod.sku.length) for (const r of koduSorgusu(t, 'sku', kod.sku, limit + 1).all()) ekle(r.id);
  // 2. Adın başı, 3. içerik
  for (const d of dizin) {
    if (secilen.length > limit) break;
    if (d.ad.startsWith(k)) ekle(d.id);
  }
  const sozcukler = k.split(' ');
  const icerikte = (d: AramaSatiri) => sozcukler.every((w) => d.icerik.includes(w));
  // Dili Türkçe olmayan mağazada sorgunun eşanlamlı parçaları (shared/magaza-arama.ts); öbür kasalarda null
  const parcalar = k.length >= ICERIK_EN_AZ && magazaEsanlamlari(kasaProfili(t)) ? aramaParcalari(k) : null;
  const ortasiSonra = parcalar !== null && hepsiTabloda(parcalar);
  if (k.length >= ICERIK_EN_AZ) {
    for (const d of dizin) {
      if (secilen.length > limit) break;
      if (icerikte(d) && (!ortasiSonra || sozcukler.every((w) => sozcukBasinda(d.icerik, w)))) ekle(d.id);
    }
  }
  // Kesin sonuçlar burada biter; sonrakiler benzer (satış ekranında "Benzer" başlığıyla, Enter eklemez)
  const kesin = secilen.length;
  if (k.length >= ICERIK_EN_AZ) {
    // 4. Türkçe ↔ İngilizce karşılıklar (kasa ekranının sözlüğü): adın ve kısa adın sözcük başı (`karsilikEslesir`)
    for (const v of variants(k).slice(1)) {
      for (const d of dizin) {
        if (secilen.length > limit) break;
        if (karsilikEslesir(v, d.sozcukler)) ekle(d.id);
      }
    }
    // Dili Türkçe olmayan mağaza: İngilizce sorgu Türkçe adı ve rengi bulur, sonra ürünün kategori yolu
    if (parcalar) {
      for (const kategoriyle of [false, true]) {
        for (const d of dizin) {
          if (secilen.length > limit) break;
          if (magazaEslesir(parcalar, d, kategoriyle)) ekle(d.id);
        }
      }
      // Sözlükteki sözcüğü yalnız bir sözcüğün ortasında taşıyanlar ("bag" → "Tabağı") en sonda
      if (ortasiSonra)
        for (const d of dizin) {
          if (secilen.length > limit) break;
          if (icerikte(d)) ekle(d.id);
        }
    }
    // 5. Yetmezse benzerler (yazım hatası toleransı, kasa ekranının kuralı)
    const kelimeler = similarWords(k);
    if (secilen.length < BENZER_ESIGI && kelimeler.length) {
      let benzer = 0;
      for (const d of dizin) {
        if (benzer >= BENZER_EN_COK || secilen.length > limit) break;
        if (alindi.has(d.id) || !similarTo(kelimeler, d.sozcukler)) continue;
        ekle(d.id);
        benzer += 1;
      }
    }
  }
  const products: ProductDTO[] = [];
  let similarFrom = -1;
  secilen.slice(0, limit).forEach((id, i) => {
    const p = gorunum.harita.get(id);
    if (!p) return;
    if (i >= kesin && similarFrom < 0) similarFrom = products.length;
    products.push(p);
  });
  return { products, more: secilen.length > limit, similarFrom: similarFrom < 0 ? products.length : similarFrom };
}
