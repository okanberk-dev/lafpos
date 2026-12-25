import { eq, inArray } from 'drizzle-orm';
import { schema, type Tx } from '../db/client';
import type { StokSayimAyrintisi } from '../db/schema';
import { SIPARIS_TURLERI } from './stok';
import { urunHaritasi } from './stok-belgesi';
import { bozanSilmeler, type GecisDuzeltmesi } from './stok-devir';
import { type ArsivKarari, type Bakiyeler, bakiyeleriTopla, beklenenAdetler, belgeleriSirala, type Defter, type DefterHareketi, duzeltmeyiDenetle, type EklenenBelge, type SayimDenetimi, sayimlariDuzelt, type SiraliBelge } from './stok-sayim-duzelt';

/**
 * Deneme satışlarını stok defterinden silen tek yol (docs/03-ENTEGRASYON.md §4k): bütün siparişlerin ve iadelerin satış,
 * iptal, iade ve hasar hareketleri tek çağrıda silinir, sayımların farkı onlar hiç olmamış gibi yeniden yazılır
 * (server/services/stok-sayim-duzelt.ts). Mal kabul, çıkış ve transfer hareketleri, belgeler ve ürünler olduğu gibi kalır.
 * Panelden geri getirilen belgeler deftere aynı döngüyle eklenir (server/services/stok-geri-getir.ts).
 *
 * Çağıranın işleminin içinde çalışır ve sonunda defteri yeniden okuyup denetler: her sayım satırı rafta sayılan adedi
 * vermeli, her bakiye hareketlerinin toplamı olmalı, korunan hareketler aynen durmalı. Tutmazsa atar; çağıranın işlemi
 * bütünüyle geri alınır. Önizleme aynı işlevi geri alınan bir işlemde çalıştırır (server/services/deneme-stoklu.ts)
 */

/** Hareketin yeri: iç depo ya da null (Mağaza) */
export type DefterYeri = number | null;
const yerAnahtari = (yer: DefterYeri, productId: string) => `${yer ?? 'magaza'}:${productId}`;

/** Silinen siparişler ve iade belgeleri: hepsi ya da verilen kimlikler */
export type SilinenSatislar = 'hepsi' | Iterable<string>;

/** Adedi değişen ya da rafta bakılması gereken ürün, yeriyle */
export interface UrunDegisimi {
  productId: string;
  yer: DefterYeri;
  once: number;
  sonra: number;
  /**
   * `satis`: satışları silindi, adet geri geldi; `sayim`: bir sayımın farkı düzeltildi; `sifirlandi`: sayılmadığı için
   * sıfırlanması gereken ürün (ikisinde de o sayımdan sonraki yerine belge geri geldiyse `satis`, önizlemede `belge`);
   * `degismedi`: adet aynı, yalnız rafa bakılacak
   */
  neden: 'satis' | 'sayim' | 'sifirlandi' | 'degismedi';
  /** Kasanın verisi karar vermeye yetmedi: adet kendiliğinden düzeltilmedi, rafta sayılmalı */
  belirsiz: boolean;
  /** Adet doğru görünüyor, rafa bir kez bakılmalı */
  rafaBak: boolean;
}

/** Deftere geri konan belge ve uygulanmış belge kaydının öbür alanları */
export interface GeriKonanBelge extends EklenenBelge {
  isaret: number;
  egitim: boolean;
  /** Sayımın panelde de sıfırladığı ürünler: rafına ayrıca bakılması gerekmez */
  sifirlanan?: ReadonlySet<string>;
}

/** Defterdeki değişiklik: silinen satışlar ya da geri konan belgeler ve arşive göre onarılan sayımlar */
export interface DefterIslemi {
  satislar?: SilinenSatislar;
  belgeler?: readonly GeriKonanBelge[];
  arsiv?: ReadonlyMap<number, ArsivKarari>;
}

export interface YenidenKurma {
  silinenHareket: number;
  /** Farkı değişen sayım satırı ve eklenen sıfırlama satırı */
  duzeltilen: number;
  eklenen: number;
  degisimler: UrunDegisimi[];
  /** Panele gidecek düzeltmeler: sayım satırının yeni beklenen adedi ve farkı */
  duzeltmeler: GecisDuzeltmesi[];
  /** Düzeltmesi panele yazılamayan ürünler: panelin kataloğunda karşılığı yok ya da satırı belli değil */
  panelDisi: string[];
  /**
   * Defterdeki bir sayımın, sayılmadığı için sıfırladığı ürünler ve o sayımda beklenen adedi (geri konan belgenin kendi
   * satırları hariç). `geri`: ürünü sayımdan önceki yerine geri konan bir belge getiriyor
   */
  sifirlanan: { belge: number; productId: string; yer: DefterYeri; adet: number; geri: boolean }[];
  /** Verinin karar veremediği ürünü olan sayımlar */
  belirsizSayimlar: ReadonlySet<number>;
}

const M = schema.stockMoves;
const D = schema.stockDocsApplied;
const B = schema.stockBalances;
const LB = schema.stockLocationBalances;
const SATIS: ReadonlySet<string> = new Set(SIPARIS_TURLERI);
const OBEK = 500;

/** Defter: bütün hareketler ve belgeler, sayımların ayrıntısıyla */
export function defteriOku(t: Tx): Defter {
  return {
    hareketler: t
      .select({ id: M.id, productId: M.productId, qty: M.qty, type: M.type, ref: M.ref, at: M.at, effectiveAt: M.effectiveAt, locationId: M.locationId, originalQty: M.originalQty })
      .from(M)
      .orderBy(M.id)
      .all(),
    belgeler: t.select({ panelDocId: D.panelDocId, kind: D.kind, appliedAt: D.appliedAt, sira: D.sira, detail: D.detail }).from(D).orderBy(D.panelDocId).all(),
  };
}

function saklananBakiyeler(t: Tx): Bakiyeler {
  return {
    toplam: new Map(t.select({ id: B.productId, qty: B.qty }).from(B).all().map((r) => [r.id, r.qty])),
    depo: new Map(t.select({ id: LB.productId, yer: LB.locationId, qty: LB.qty }).from(LB).all().map((r) => [yerAnahtari(r.yer, r.id), r.qty])),
  };
}

/** Bakiyeler hareketlerin toplamı olur; satışı silinip hareketi kalmayan ürünün satırı kalkar, değişmeyen satıra dokunulmaz */
function bakiyeleriYaz(t: Tx, saklanan: Bakiyeler, hedef: Bakiyeler, now: number, kaldir: boolean): void {
  if (kaldir) for (const productId of saklanan.toplam.keys()) if (!hedef.toplam.has(productId)) t.delete(B).where(eq(B.productId, productId)).run();
  for (const [productId, qty] of hedef.toplam) {
    if (saklanan.toplam.get(productId) === qty) continue;
    t.insert(B).values({ productId, qty, updatedAt: now }).onConflictDoUpdate({ target: B.productId, set: { qty, updatedAt: now } }).run();
  }
  const ayir = (k: string) => ({ locationId: Number(k.slice(0, k.indexOf(':'))), productId: k.slice(k.indexOf(':') + 1) });
  for (const [k, qty] of new Map([...(kaldir ? [...saklanan.depo.keys()].map((x) => [x, null] as const) : []), ...hedef.depo])) {
    if (qty !== null && saklanan.depo.get(k) === qty) continue;
    const { locationId, productId } = ayir(k);
    // Depoda hareketi kalmayan ürün olmaz (satış hareketinin yeri hep Mağaza'dır); olursa adedi 0'dır
    t.insert(LB).values({ productId, locationId, qty: qty ?? 0, updatedAt: now }).onConflictDoUpdate({ target: [LB.productId, LB.locationId], set: { qty: qty ?? 0, updatedAt: now } }).run();
  }
}

/** Ürünün yerlere göre adedi: Mağaza, toplamdan depolar çıkınca kalandır */
function yerlere(b: Bakiyeler): Map<string, number> {
  const out = new Map(b.depo);
  const depoda = new Map<string, number>();
  for (const [k, qty] of b.depo) {
    const id = k.slice(k.indexOf(':') + 1);
    depoda.set(id, (depoda.get(id) ?? 0) + qty);
  }
  for (const [id, qty] of b.toplam) out.set(yerAnahtari(null, id), qty - (depoda.get(id) ?? 0));
  return out;
}

/** Korunan hareketler ve belgeler aynen duruyor mu; yalnız sayımların farkı ve boş sıralar değişebilir, verilen belgeler eklenir */
function korunanlariDenetle(once: Defter, sonra: Defter, silinen: ReadonlySet<number>, duzeltilen: ReadonlyMap<number, number>, eklenen: number, belgeler: readonly SiraliBelge[]): void {
  const yeni = new Map(sonra.hareketler.map((m) => [m.id, m]));
  for (const m of once.hareketler) {
    const y = yeni.get(m.id);
    if (silinen.has(m.id)) {
      if (y) throw new Error(`Satış hareketi silinmedi: ${m.id}`);
      continue;
    }
    const qty = duzeltilen.get(m.id) ?? m.qty;
    if (!y || y.qty !== qty || y.productId !== m.productId || y.type !== m.type || y.ref !== m.ref || y.at !== m.at || y.effectiveAt !== m.effectiveAt || y.locationId !== m.locationId) throw new Error(`Korunan stok hareketi değişti: ${m.id}`);
  }
  if (sonra.hareketler.length !== once.hareketler.length - silinen.size + eklenen) throw new Error('Stok hareketlerinin sayısı tutmuyor');
  const belge = (l: Defter['belgeler']) => JSON.stringify([...l].sort((a, b) => a.panelDocId - b.panelDocId).map((b) => [b.panelDocId, b.kind, b.appliedAt, b.detail]));
  if (belge([...once.belgeler, ...belgeler]) !== belge(sonra.belgeler)) throw new Error('Uygulanmış stok belgeleri değişti');
}

/**
 * Sayımdan önce satılıp sayımdan sonra stoğa geri dönen ürünler (iptal ya da hasarsız iade): sayım anında ürünün rafta olup
 * olmadığını veri söylemez, bakiye sayıldığı gibi kalır
 */
function sayimAsanlar(t: Tx, once: Defter, silinen: readonly DefterHareketi[]): Set<string> {
  const out = new Set<string>();
  const sayimlar = belgeleriSirala(once).filter((b) => b.kind === 'sayim');
  if (!sayimlar.length || !silinen.length) return out;
  const iade = new Map(t.select({ id: schema.returns.id, orderId: schema.returns.orderId }).from(schema.returns).all().map((r) => [r.id, r.orderId]));
  const satislar = new Map<string, DefterHareketi[]>();
  for (const m of silinen) {
    const k = `${iade.get(m.ref ?? '') ?? m.ref}:${m.productId}`;
    satislar.set(k, [...(satislar.get(k) ?? []), m]);
  }
  const sayilan = new Map(sayimlar.map((b) => [String(b.panelDocId), new Set<string>()]));
  for (const m of once.hareketler) if (m.locationId === null && m.ref !== null && !SATIS.has(m.type)) sayilan.get(m.ref)?.add(m.productId);
  for (const l of satislar.values()) {
    const { productId } = l[0]!;
    for (const b of sayimlar) {
      if (!sayilan.get(String(b.panelDocId))!.has(productId)) continue;
      const giden = l.reduce((n, m) => (m.id <= b.sira ? n + m.qty : n), 0);
      const donen = l.reduce((n, m) => (m.id > b.sira && m.type !== 'satis' ? n + m.qty : n), 0);
      if (giden < 0 && donen > 0) out.add(productId);
    }
  }
  return out;
}

/**
 * Ayrıntısı olmayan sayımda karar verilemeyen ürünler. Kapsamı bilinmediğinden sıfırlama satırı eklenmez: sayım anında adedi 0
 * görünen, belgede satırı olmayan ve satışlar silinince adedi 0'dan ayrılan ürün. Satırı 0 olan ve beklenen adedi değişen
 * ürün de: satırı panelde reddedilmiş olabilir
 */
function ayrintisizBelirsizler(once: Defter, sonra: Defter): { yer: DefterYeri; productId: string }[] {
  const out: { yer: DefterYeri; productId: string }[] = [];
  for (const b of once.belgeler) {
    if (b.kind !== 'sayim' || b.detail) continue;
    const benim = once.hareketler.filter((m) => m.ref === String(b.panelDocId) && !SATIS.has(m.type));
    const satir = new Map(benim.map((m) => [m.productId, m]));
    const yer = benim[0]?.locationId ?? null;
    const bulunan = new Set<string>();
    for (const an of new Set([benim.reduce((n, m) => Math.max(n, m.effectiveAt ?? m.at), 0) || b.appliedAt, b.appliedAt])) {
      const eski = beklenenAdetler(once, b.panelDocId, yer, an);
      const yeni = beklenenAdetler(sonra, b.panelDocId, yer, an);
      for (const productId of new Set([...eski.keys(), ...yeni.keys()])) {
        const m = satir.get(productId);
        const x = eski.get(productId) ?? 0;
        if (x !== (yeni.get(productId) ?? 0) && (m ? m.qty === 0 && m.originalQty === null : x === 0)) bulunan.add(productId);
      }
    }
    for (const productId of bulunan) out.push({ yer, productId });
  }
  return out;
}

/**
 * Verilen satışların stok hareketlerini siler ve sayımları yeniden kurar; hepsi çağıranın işleminde. Silinecek hareket yoksa
 * (her kafe) hiçbir şey yazmaz ve null döner; `hepsi`'de ve `bosDa` ile bakiyeler yine hareketlerden kurulur, karar verilemeyen
 * ürünler yine bulunur (denemenin bitişi: silinecek hareket kalmamış olsa da önceki silmenin bozduğu sayım listelenir)
 */
export function sayimlariYenidenKur(t: Tx, satislar: SilinenSatislar, now = Date.now(), bosDa = false): YenidenKurma | null {
  const kimlikler = satislar === 'hepsi' || bosDa ? null : new Set(satislar);
  if (kimlikler && !satisHareketleri(defteriOku(t), kimlikler).length) return null;
  return defteriYenidenKur(t, { satislar: kimlikler ?? satislar }, now);
}

const satisHareketleri = (d: Defter, kimlikler: ReadonlySet<string> | null) => d.hareketler.filter((m) => SATIS.has(m.type) && (!kimlikler || (m.ref !== null && kimlikler.has(m.ref))));

/**
 * Değişikliği yazar ve sayımları yeniden kurar; hepsi çağıranın işleminde. Geri konan belgeler hareketleriyle eklenir;
 * satış silinmiyorsa hiçbir hareket, belge ve bakiye satırı kalkmaz
 */
export function defteriYenidenKur(t: Tx, islem: DefterIslemi, now: number): YenidenKurma {
  const once = defteriOku(t);
  const satislar = islem.satislar ?? [];
  const silinen = satisHareketleri(once, satislar === 'hepsi' ? null : new Set(satislar));
  const ids = new Set(silinen.map((m) => m.id));
  const onceki = saklananBakiyeler(t);
  const asan = sayimAsanlar(t, once, silinen);
  // Sayımı düzeltmeyen bir sürüm gün silmişse ondan önceki sayımların beklenen adedi artık bilinmez; arşivle onarılan hariç
  const bozan = once.belgeler.some((b) => b.kind === 'sayim') ? bozanSilmeler(t) : () => [];
  const bozulan = new Set(once.belgeler.filter((b) => b.kind === 'sayim' && bozan(b).length).map((b) => b.panelDocId));
  const eklenen = islem.belgeler ?? [];

  const s = sayimlariDuzelt(once, { silinen: ids, eklenen, arsiv: islem.arsiv, bozuk: bozulan });

  const liste = [...ids];
  let n = 0;
  for (let i = 0; i < liste.length; i += OBEK) n += t.delete(M).where(inArray(M.id, liste.slice(i, i + OBEK))).run().changes;
  if (n !== ids.size) throw new Error('Satış hareketlerinin hepsi silinemedi');
  for (const d of s.degisen) t.update(M).set({ qty: d.qty, originalQty: d.originalQty }).where(eq(M.id, d.id)).run();
  for (const h of s.eklenen) t.insert(M).values({ ...h, userId: null }).run();
  const kayit = new Map(eklenen.map((e) => [e.belge.panelDocId, e]));
  // Panel bu belgeleri uygulanmış biliyor: bildirilmiş sayılırlar
  for (const b of s.belgeler) t.insert(D).values({ ...b, isaret: kayit.get(b.panelDocId)!.isaret, egitim: kayit.get(b.panelDocId)!.egitim, reportedAt: now }).run();
  for (const b of s.siralar) t.update(D).set({ sira: b.sira }).where(eq(D.panelDocId, b.panelDocId)).run();

  const sonra = defteriOku(t);
  bakiyeleriYaz(t, onceki, bakiyeleriTopla(sonra.hareketler), now, islem.satislar !== undefined);
  const yazilan = saklananBakiyeler(t);
  duzeltmeyiDenetle(sonra, s.denetim, yazilan);
  korunanlariDenetle(once, sonra, ids, new Map(s.degisen.map((d) => [d.id, d.qty])), s.eklenen.length, s.belgeler);

  // Listelenen ürünler, yerleriyle
  const hareket = new Map(once.hareketler.map((m) => [m.id, m]));
  const belgeler = [...once.belgeler, ...s.belgeler];
  const yeri = new Map(belgeler.map((b) => [b.panelDocId, b.detail?.yer ?? null]));
  const anahtarlar = (l: Iterable<{ yer: DefterYeri; productId: string }>) => new Set([...l].map((x) => yerAnahtari(x.yer, x.productId)));
  const sirasi = new Map(belgeleriSirala(sonra).map((b, i) => [b.panelDocId, i]));
  /** Geri konan belgelerin ürüne bir yerde yazdığı ilk ve son sıra */
  const gelen = new Map<string, [ilk: number, son: number]>();
  for (const h of s.eklenen) {
    if (h.qty === 0 || !kayit.has(Number(h.ref))) continue;
    const k = yerAnahtari(h.locationId, h.productId);
    const n = sirasi.get(Number(h.ref))!;
    const x = gelen.get(k);
    gelen.set(k, x ? [Math.min(x[0], n), Math.max(x[1], n)] : [n, n]);
  }
  const gelenVar = (belge: number, productId: string, yer: DefterYeri, sonradan: boolean) => {
    const x = gelen.get(yerAnahtari(yer, productId));
    return !!x && (sonradan ? x[1] > sirasi.get(belge)! : x[0] < sirasi.get(belge)!);
  };
  /** Adedi sayım belirledi: ondan sonraki yerine geri konan bir belge yoksa */
  const sayimdan = (l: { belge: number; yer: DefterYeri; productId: string }[]) => anahtarlar(l.filter((x) => !gelenVar(x.belge, x.productId, x.yer, true)));
  const duzeltilen = sayimdan(
    s.degisen.map((d) => {
      const m = hareket.get(d.id)!;
      return { belge: Number(m.ref), yer: m.locationId, productId: m.productId };
    }),
  );
  const sifirlanan = sayimdan(s.sifirlanan.map((x) => ({ belge: x.belge, yer: yeri.get(x.belge) ?? null, productId: x.productId })));
  const onarimda = new Map([...(islem.arsiv ?? [])].map(([id, k]) => [String(id), new Set(k.supheli)]));
  const belirsiz = anahtarlar([
    ...s.belirsiz.map((x) => ({ yer: yeri.get(x.belge) ?? null, productId: x.productId })),
    ...ayrintisizBelirsizler(once, sonra),
    ...once.hareketler.filter((m) => m.ref !== null && !SATIS.has(m.type) && (onarimda.get(m.ref)?.has(m.productId) ?? bozulan.has(Number(m.ref)))).map((m) => ({ yer: m.locationId, productId: m.productId })),
  ]);
  const panelSifirladi = new Map((islem.belgeler ?? []).map((b) => [b.belge.panelDocId, b.sifirlanan]));
  const rafaBak = anahtarlar([...[...asan].map((productId) => ({ yer: null, productId })), ...s.sifirlanan.filter((x) => !x.kesin && !panelSifirladi.get(x.belge)?.has(x.productId)).map((x) => ({ yer: yeri.get(x.belge) ?? null, productId: x.productId }))]);
  const eski = yerlere(onceki);
  const yeni = yerlere(yazilan);
  const degisimler: UrunDegisimi[] = [];
  for (const k of new Set([...eski.keys(), ...yeni.keys(), ...belirsiz, ...rafaBak])) {
    const [x, y] = [eski.get(k) ?? 0, yeni.get(k) ?? 0];
    if (x === y && !belirsiz.has(k) && !rafaBak.has(k)) continue;
    const yer = k.slice(0, k.indexOf(':'));
    degisimler.push({
      productId: k.slice(k.indexOf(':') + 1),
      yer: yer === 'magaza' ? null : Number(yer),
      once: x,
      sonra: y,
      neden: x === y ? 'degismedi' : sifirlanan.has(k) ? 'sifirlandi' : duzeltilen.has(k) ? 'sayim' : 'satis',
      belirsiz: belirsiz.has(k),
      rafaBak: rafaBak.has(k) || belirsiz.has(k),
    });
  }
  return {
    silinenHareket: ids.size,
    duzeltilen: s.degisen.length,
    eklenen: s.eklenen.length,
    degisimler,
    sifirlanan: s.sifirlanan
      .filter((x) => !kayit.has(x.belge))
      .map((x) => ({ belge: x.belge, productId: x.productId, yer: yeri.get(x.belge) ?? null, adet: -x.qty, geri: gelenVar(x.belge, x.productId, yeri.get(x.belge) ?? null, false) })),
    belirsizSayimlar: new Set(s.belirsiz.map((x) => x.belge)),
    ...panelDuzeltmeleri(t, { ...once, belgeler }, [...s.degisen.map((d) => ({ ...hareket.get(d.id)!, qty: d.qty })), ...s.eklenen], s.denetim),
  };
}

/**
 * Düzeltilen satırların panele gidecek değerleri. Ürünün farkını perakende kimliği en küçük satır taşır (`sayimGrubu`), öbür
 * satırlar değişmez; sıfırlanan ürünün satırı bugünkü kimliğiyledir. Ayrıntısı olmayan sayımın düzeltmesi gitmez.
 *
 * Panel, kataloğunda olmayan tek ürün için mesajın hepsini geri çevirir: kasanın kataloğunda kimliği bulunmayan ürün
 * yazılmaz, listelenir. Belgenin kendi satırları panelin kataloğundandır; belgede bu kataloğun tek bir ürünü bile yoksa
 * (kasanın şubesi değişmiş olabilir) onlar da yazılmaz. Bugünkü katalogla bağlanan ayrıntıda satırların toplamı raftaki
 * adedi vermiyorsa ürünün satırı belli değildir, o da listelenir
 */
function panelDuzeltmeleri(t: Tx, d: Defter, satirlar: readonly Pick<DefterHareketi, 'productId' | 'qty' | 'ref'>[], denetim: readonly SayimDenetimi[]): Pick<YenidenKurma, 'duzeltmeler' | 'panelDisi'> {
  const duzeltmeler: GecisDuzeltmesi[] = [];
  const panelDisi = new Set<string>();
  if (!satirlar.length) return { duzeltmeler, panelDisi: [] };
  const h = urunHaritasi(t);
  const belgeler = new Map(d.belgeler.map((b) => [String(b.panelDocId), b]));
  const raf = new Map(denetim.map((x) => [`${x.belge}:${x.productId}`, x.adet]));
  const satirKimligi = (a: StokSayimAyrintisi, productId: string, adet: number): { kimlik: number; sayilan: number } | null => {
    const benim = a.satirlar.filter((r) => r[1] === productId);
    if (a.kaynak === 'panel') {
      const red = (a.reddedilen ?? []).filter((r) => r[1] === productId);
      if (red.some((r) => r[2] === null) || [...benim, ...red].reduce((n, r) => n + r[2]!, 0) !== adet) return null;
    }
    if (benim.length) {
      const bas = benim.reduce((x, r) => (r[0] < x[0] ? r : x));
      return a.satirlar.some((r) => h.perakende.has(r[0])) ? { kimlik: bas[0], sayilan: bas[2] } : null;
    }
    const kimlik = h.urunler.get(productId)?.perakendeId ?? null;
    return a.sayilmayanlar === 'sifirla' && adet === 0 && kimlik !== null && h.perakende.get(kimlik)!.length === 1 ? { kimlik, sayilan: 0 } : null;
  };
  for (const m of satirlar) {
    const { panelDocId, detail } = belgeler.get(m.ref!)!;
    if (!detail) continue;
    const x = satirKimligi(detail, m.productId, raf.get(`${panelDocId}:${m.productId}`) ?? NaN);
    if (x) duzeltmeler.push([panelDocId, x.kimlik, x.sayilan - m.qty, m.qty]);
    else panelDisi.add(m.productId);
  }
  return { duzeltmeler, panelDisi: [...panelDisi] };
}

/** Ürünlerin adları, verilen sırayla (denetim kaydı ve bitirme sonucu) */
export function urunAdlari(t: Tx, ids: readonly string[]): string[] {
  if (!ids.length) return [];
  const ad = new Map(t.select({ id: schema.products.id, name: schema.products.name }).from(schema.products).all().map((p) => [p.id, p.name]));
  return [...new Set(ids)].map((id) => ad.get(id) ?? id);
}
