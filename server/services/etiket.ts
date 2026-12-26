import { and, asc, eq, inArray, isNotNull, isNull } from 'drizzle-orm';
import { cevir } from '@shared/dil';
import { type Etiket, etiketBirimi, etiketTasarrufu } from '@shared/etiket';
import { DENEME_KODU } from '@shared/etiket-cizim';
import type { EtiketListesiDTO, EtiketOnizlemeDTO, EtiketOrnegiDTO, EtiketUrunuDTO } from '@shared/etiket-ekrani';
import { type Kurus, paraAyari, paraBicimi } from '@shared/money';
import { fisDili } from '@shared/profil';
import { listeFiyatiIndirimli, niteliklerOku, niteliklerOzeti } from '@shared/urun-alanlari';
import { menudenKaldirildi, satistaGorunur } from '@shared/urun-kaynagi';
import { db, schema } from '../db/client';
import { kasaProfili } from '../lib/profil';
import { getSettings } from '../lib/settings';

/**
 * Etiket basılacak ürünler ve etiketin içeriği. Etiketteki fiyat her zaman kasanın o anda aldığı fiyattır
 * (`products.price`); eski fiyat yalnız ürünün liste fiyatından ve satış fiyatından büyükse. İstemcinin gönderdiği tutar
 * hiçbir zaman basılmaz, yalnız karşılaştırılır (server/services/etiket-is.ts)
 */

type Urun = typeof schema.products.$inferSelect;

/** Bir sayfadaki ürün; ekran listenin tamamını sayfa sayfa alır */
export const SAYFA_BOYU = 500;

/** Artık satışta olmayan ürün (menüden kaldırılmış) null: etiketi kasadan basılmaz */
export function etiketUrunleri(ids: readonly string[]): Map<string, Urun | null> {
  const out = new Map<string, Urun | null>(ids.map((id) => [id, null]));
  // SQLite'ın değişken sınırı
  for (let i = 0; i < ids.length; i += 500)
    for (const p of db.select().from(schema.products).where(inArray(schema.products.id, ids.slice(i, i + 500))).all()) if (!menudenKaldirildi(p)) out.set(p.id, p);
  return out;
}

/** Basılmayan ürünün adı (menüden kaldırılmış olsa da); kaydı yoksa null */
export const urunAdi = (id: string): string | null => db.select({ ad: schema.products.name }).from(schema.products).where(eq(schema.products.id, id)).get()?.ad ?? null;

export const eskiFiyat = (p: Pick<Urun, 'price' | 'listPrice'>): number | null => (listeFiyatiIndirimli(p) ? p.listPrice : null);

/**
 * Etiketin şubenin dilinde kurulan yazıları: indirim tutarı (basılı iki fiyattan; uzundan kısaya) ve mağazanın adı. Hep
 * gönderilir, basılıp basılmayacağını ayar söyler (`olcu.alanlar`); ekran bu yazıları çevirmez, önizleme baskının aynısıdır
 */
function yazilarla(e: Omit<Etiket, 'para' | 'tasarruf' | 'magaza'>): Etiket {
  const { paraBirimi, yerel, kesir } = paraAyari();
  const para = { paraBirimi, yerel, kesir };
  return { ...e, para, ...(e.eskiFiyat === null ? {} : { tasarruf: tasarrufYazilari(e.eskiFiyat, e.fiyat, paraBicimi(para)) }), magaza: getSettings().businessName };
}

/** "Save KES 1,948", "Save 1,948"; Türkçe şubede "₺1.948 indirim", "1.948 indirim". Tutar yazılamıyorsa boş */
function tasarrufYazilari(eski: Kurus, yeni: Kurus, para: ReturnType<typeof paraBicimi>): string[] {
  const fark = etiketTasarrufu(eski, yeni, para.kesir);
  if (fark === null) return [];
  const uzun = para.tlShort(fark);
  return [uzun, uzun.slice(para.simge.length + para.ara.length)].map((tutar) => cevir(fisDili(kasaProfili()), 'etiket.tasarruf', { tutar }));
}

/** Ürünün etiketi; `eskiyle`: indirimdeyse üstü çizili eski fiyatıyla */
export const etiketKur = (p: Urun, eskiyle: boolean): Etiket =>
  yazilarla({
    ad: p.name,
    nitelik: niteliklerOzeti(niteliklerOku(p.attributes)),
    fiyat: p.price,
    eskiFiyat: eskiyle ? eskiFiyat(p) : null,
    birim: etiketBirimi(p.saleUnit),
    barkod: p.barcode || null,
    sku: p.sku || null,
  });

/** "Etiketin içeriği" kartının örneği; hiçbir ürünün değildir ve basılmaz (deneme etiketinin barkodu) */
export function etiketOrnegi(): EtiketOrnegiDTO {
  const dil = fisDili(kasaProfili());
  return { etiket: yazilarla({ ad: cevir(dil, 'etiket.ornek.ad'), nitelik: cevir(dil, 'etiket.ornek.nitelik'), fiyat: 1_104_200, eskiFiyat: 1_299_000, birim: '', barkod: DENEME_KODU, sku: 'ORN-0123' }) };
}

function urunDTO(p: Urun): EtiketUrunuDTO {
  const e = etiketKur(p, true);
  return {
    productId: p.id,
    ad: e.ad,
    nitelik: e.nitelik,
    barkod: e.barkod,
    sku: e.sku,
    fiyat: e.fiyat,
    eski: e.eskiFiyat === null ? null : { kaynak: 'panel', tutar: e.eskiFiyat },
    birim: e.birim,
    gizli: p.hidden,
    extSource: p.extSource ?? null,
    extId: p.extId,
    siteMenuId: p.siteMenuId,
  };
}

/**
 * Kategorideki ya da indirimdeki satılan ürünler (kasada gizli ve menüden kaldırılmış olanlar hariç). Kasadaki sırayla: önce
 * kategori, sonra ürün; etiketler de bu sırayla çıkar, rafa reyon reyon takılır
 */
export function etiketListesi(o: { kaynak: 'kategori' | 'indirimli'; kategori?: string; sayfa: number }): EtiketListesiDTO {
  const [P, K] = [schema.products, schema.categories];
  const hepsi = db
    .select({ p: P })
    .from(P)
    .innerJoin(K, eq(P.categoryId, K.id))
    .where(and(isNull(P.extRemovedAt), eq(P.hidden, false), o.kaynak === 'kategori' ? eq(P.categoryId, o.kategori ?? '') : isNotNull(P.listPrice)))
    .orderBy(asc(K.sort), asc(K.name), asc(P.sort), asc(P.name))
    .all()
    .map(({ p }) => p)
    .filter((p) => satistaGorunur(p) && !p.isService && (o.kaynak === 'kategori' || eskiFiyat(p) !== null));
  return { satirlar: hepsi.slice((o.sayfa - 1) * SAYFA_BOYU, o.sayfa * SAYFA_BOYU).map(urunDTO), toplam: hepsi.length, sayfa: o.sayfa, sayfaBoyu: SAYFA_BOYU };
}

export function etiketOnizleme(ids: readonly string[]): EtiketOnizlemeDTO {
  return { etiketler: [...etiketUrunleri(ids)].map(([productId, p]) => ({ productId, urun: p && urunDTO(p), etiket: p && etiketKur(p, true) })) };
}
