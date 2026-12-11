import { createHash } from 'node:crypto';
import { asc, eq, inArray, sql } from 'drizzle-orm';
import type { ProductDTO } from '@shared/types';
import { kapiAcik } from '@shared/profil-ekranlari';
import { barkodYaz, urunKoduYaz, urunMagazaAlanlari } from '@shared/urun-alanlari';
import { fold } from '@shared/urun-arama';
import { satistaGorunur } from '@shared/urun-kaynagi';
import { etkinVergiKoduAlani } from '@shared/vergi';
import { type DB, schema, type Tx } from '../db/client';
import { bus } from '../lib/events';
import { kasaProfili } from '../lib/profil';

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
      ...(withCost ? { cost: p.cost } : {}),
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
 * Tam barkod ya da stok koduyla eşleşen ürünler: tek dizinli sorgu (products_barcode_idx, products_sku_idx; tests/buyuk-katalog
 * EXPLAIN QUERY PLAN'ı denetler), listenin sırasıyla, en çok `limit`
 */
export function koduSorgusu(t: Tx | DB, alan: 'barcode' | 'sku', v: string, limit: number) {
  const P = schema.products;
  return t
    .select({ id: P.id, name: P.name, hidden: P.hidden, active: P.active })
    .from(P)
    .where(eq(alan === 'barcode' ? P.barcode : P.sku, v))
    .orderBy(asc(P.sort), asc(P.name))
    .limit(limit);
}

export type BarkodSonucu =
  | { durum: 'tek'; urun: ProductDTO; yol: 'barcode' | 'sku' }
  | { durum: 'yok' }
  | { durum: 'cok'; eslesen: { id: string; name: string; hidden: boolean; active: boolean }[] };

/**
 * Okunan metin önce barkod (`barkodYaz`: boşluksuz, büyük harf), bulunmazsa stok kodu (`urunKoduYaz`; raf etiketi) olarak
 * aranır; ikisi de dizinli tek sorgudur (products_barcode_idx, products_sku_idx). Ürün açılış verisindeki gibi döner:
 * gizli, Tükendi ya da şubenin menüsünden kaldırılmış ürün de durumuyla (`hidden`, `active`, `extRemovedAt`) gelir, satış
 * ekranı karar verir ("bu barkod yok" denmez: kasiyer ürünü yeniden açmaya kalkmaz). Mağazada barkod ve stok kodu yazma
 * anında tekildir; kafeden dönen kasanın eski yinelenen barkodunda `cok` (tek ürün sanılıp yanlışı satılmaz)
 */
export function barkodlaUrun(t: Tx | DB, okunan: string, withCost: boolean): BarkodSonucu {
  for (const [alan, v] of [
    ['barcode', barkodYaz(okunan)],
    ['sku', urunKoduYaz(okunan)],
  ] as const) {
    const x = v ? koduSorgusu(t, alan, v, 11).all() : [];
    if (x.length > 1) return { durum: 'cok', eslesen: x.slice(0, 10) };
    if (x.length === 1) {
      const urun = acilisUrunleri(t, withCost, [x[0]!.id])[0];
      if (urun) return { durum: 'tek', urun, yol: alan };
    }
  }
  return { durum: 'yok' };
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
  const satirlar = urunler.filter(satistaGorunur).map((p) => ({
    id: p.id,
    ad: fold(p.name),
    icerik: fold([p.name, p.shortName, p.barcode, p.sku, p.groupCode, ...(p.attributes ?? []).map((a) => a.value)].filter(Boolean).join(' ')),
  }));
  b.dizin = { satirlar, gorunur: new Set(satirlar.map((d) => d.id)) };
  return b.dizin;
}

/**
 * Satış ekranının araması, sunucuda: ad, kısa ad, barkod, stok kodu, grup kodu ve nitelik değerleri; büyük/küçük harf ve
 * aksan istemcinin aramasıyla aynı kuralla (`fold`, shared/urun-arama.ts: Türkçe küçültme, ı → i, aksan atılır) gözetilmez.
 * Sıra: tam barkod ya da stok kodu (dizinli sorgu), adın başı, içerik (sorgunun bütün sözcükleri); aynı sırada listenin
 * sırası. Gizli ve menüden kaldırılmış ürün yok (satış ekranının araması gibi: `satistaGorunur`), Tükendi ürün durumuyla.
 * En çok `limit` (≤ 50) ürün; `more` fazlası var mı. Boş sorgu boş liste; tek harf yalnız adın başını ve tam kodu arar
 */
export function urunAra(t: Tx | DB, q: string, limit: number, withCost: boolean): { products: ProductDTO[]; more: boolean } {
  const k = fold(q).trim().replace(/\s+/g, ' ');
  if (!k) return { products: [], more: false };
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
  const bk = barkodYaz(q);
  const sk = urunKoduYaz(q);
  if (bk) for (const r of koduSorgusu(t, 'barcode', bk, limit + 1).all()) ekle(r.id);
  if (sk) for (const r of koduSorgusu(t, 'sku', sk, limit + 1).all()) ekle(r.id);
  // 2. Adın başı, 3. içerik
  for (const d of dizin) {
    if (secilen.length > limit) break;
    if (d.ad.startsWith(k)) ekle(d.id);
  }
  if (k.length >= ICERIK_EN_AZ) {
    const sozcukler = k.split(' ');
    for (const d of dizin) {
      if (secilen.length > limit) break;
      if (sozcukler.every((w) => d.icerik.includes(w))) ekle(d.id);
    }
  }
  return { products: secilen.slice(0, limit).flatMap((id) => gorunum.harita.get(id) ?? []), more: secilen.length > limit };
}
