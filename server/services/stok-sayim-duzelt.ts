import type { StokHareketTuru, StokSayimAyrintisi } from '../db/schema';

/**
 * Sayımların yeniden hesabı (saf; veritabanına ve saate bağlı değil). Sayımın hareketi rafta sayılan ile o anda beklenen
 * adedin farkıdır; altındaki satışlar silinir ya da altına belge eklenirse beklenen değişir ve fark yeniden yazılmalıdır.
 * Sonuç, defterin o satışlar hiç olmadan baştan yürütülmesiyle aynıdır (tests/stok-sayim-duzelt.test.ts bunu bağımsız bir
 * yeniden oynatmayla sınar). Yazan ve denetleyen: server/services/stok-yeniden-kur.ts.
 *
 * - **Sıra:** satış hareketi kendi numarasında (`id`), belge `stock_docs_applied.sira`'nın hemen ardında durur; eşit sırada
 *   önce uygulanan (`applied_at`), sonra numarası küçük belge. Hesap, denetim ve sonraki her silme yalnız bu sırayı kullanır.
 *   Boş `sira` (eski belge) defterden bulunur ve sonuçla birlikte yazılmak üzere döner (`siralar`): sonradan eklenen
 *   sıfırlama satırının numarası büyüktür, sıra bir daha hareketlerden türetilemez.
 * - **Beklenen(ürün, belge, t):** ürünün belgenin yerinde, belgeden önce duran, etkin anı t ya da öncesi olan hareketleri.
 * - **Raftaki adet (S):** satırın adedi + beklenen; silmeden önce defterden okunur. Sıfırlanan satırda 0'dır.
 * - **Sessiz ürün:** "sayılmayanları sıfırla" kararlı sayımın kapsamında olup sayılmamış, dışarıda bırakılmamış, belgede
 *   hareketi olmayan ve bitişte beklenen adedi tam 0 olan ürün: sayımda sıfırlanacak bir şeyi yoktu. Beklenen artık 0
 *   değilse eksik sıfırlama satırı eklenir. Ayrıntısı olmayan sayımda hiçbir satır eklenmez.
 * - **Tek döngü:** sayımlar sırayla; her sayımda önce satırlar `S − beklenen` olur, sonra eksik satırlar eklenir, ancak
 *   ondan sonra sıradaki sayıma geçilir.
 * - **Reddedilen baş satır:** aynı kasa ürününe düşen satırların farkını perakende kimliği en küçük satır taşır. O satır
 *   panelde reddedildiyse ürünün 0 adetlik hareketi sayım değildir, düzeltilmez. 0 olmayan hareket her zaman sayımdır.
 *   Ayrıntı sonradan panelden geldiyse (`kaynak: 'panel'`) satırlar bugünkü katalogla bağlıdır; baş satırın hangisi
 *   olduğu bundan anlaşılmıyorsa ürün `belirsiz` listesine girer (`basSatirlar`).
 */

/** Hesabın gördüğü hareket (`stock_moves` satırı) */
export interface DefterHareketi {
  id: number;
  productId: string;
  qty: number;
  type: StokHareketTuru;
  ref: string | null;
  at: number;
  effectiveAt: number | null;
  locationId: number | null;
  originalQty: number | null;
}

/** Hesabın gördüğü belge (`stock_docs_applied` satırı) */
export interface DefterBelgesi {
  panelDocId: number;
  kind: 'sayim' | 'mal_kabul' | 'cikis' | 'transfer';
  appliedAt: number;
  sira: number | null;
  detail: StokSayimAyrintisi | null;
}

export interface Defter {
  hareketler: readonly DefterHareketi[];
  belgeler: readonly DefterBelgesi[];
}

const BELGE_TURLERI: ReadonlySet<StokHareketTuru> = new Set<StokHareketTuru>(['mal_kabul', 'cikis', 'transfer', 'sayim', 'acilis']);

// ─── Belgelerin sırası ──────────────────────────────────────────────────────

export type SiraliBelge = DefterBelgesi & { sira: number };

const belgeKiyas = (a: SiraliBelge, b: SiraliBelge) => a.sira - b.sira || a.appliedAt - b.appliedAt || a.panelDocId - b.panelDocId;

/** Hareketin belgesi; satış ve geri alınması ile belge kaydı olmayan hareket kendi numarasında durur (null) */
const belgesi = (m: { type: StokHareketTuru; ref: string | null }, belgeler: ReadonlyMap<string, unknown>) => (BELGE_TURLERI.has(m.type) && m.ref !== null && belgeler.has(m.ref) ? m.ref : null);

/**
 * Bir ana göre sıra: o ana dek yazılmış satış hareketlerinin en büyük numarası ile o ana dek uygulanmış belgelerin en büyük
 * sırası. Hiç hareketi olmayan eski belge ve panelden geri getirilen belge böyle yerleşir. Geri getirilen belgenin
 * hareketlerinin numarasına bakılmaz: yazıldıkları an eski, numaraları yenidir
 */
export function anaGoreSira(hareketler: readonly DefterHareketi[], belgeler: readonly SiraliBelge[], an: number): number {
  const kayitli = new Map(belgeler.map((b) => [String(b.panelDocId), b]));
  let n = 0;
  for (const m of hareketler) if (m.at <= an && m.id > n && belgesi(m, kayitli) === null) n = m.id;
  for (const b of belgeler) if (b.appliedAt <= an && b.sira > n) n = b.sira;
  return n;
}

/**
 * Belgeler defterdeki sırasıyla. Boş `sira`: belgenin en küçük numaralı hareketinin bir eksiği; hareketi yoksa uygulandığı
 * ana göre (`anaGoreSira`)
 */
export function belgeleriSirala(d: Defter): SiraliBelge[] {
  const kayitli = new Map(d.belgeler.map((b) => [String(b.panelDocId), b]));
  const ilk = new Map<string, number>();
  for (const m of d.hareketler) {
    const ref = belgesi(m, kayitli);
    if (ref !== null && m.id < (ilk.get(ref) ?? Infinity)) ilk.set(ref, m.id);
  }
  const out: SiraliBelge[] = [];
  const hareketsiz: DefterBelgesi[] = [];
  for (const b of d.belgeler) {
    const enKucuk = ilk.get(String(b.panelDocId));
    if (b.sira !== null) out.push({ ...b, sira: b.sira });
    else if (enKucuk !== undefined) out.push({ ...b, sira: enKucuk - 1 });
    else hareketsiz.push(b);
  }
  hareketsiz.sort((a, b) => a.appliedAt - b.appliedAt || a.panelDocId - b.panelDocId);
  // Yerleşmemiş belgelerin hareketi yoktur: kayıtlı saymak yeter
  for (const b of hareketsiz) out.push({ ...b, sira: anaGoreSira(d.hareketler, out, b.appliedAt) });
  return out.sort(belgeKiyas);
}

// ─── Beklenen adet ──────────────────────────────────────────────────────────

/** Bir ürünün hareketi, sırasıyla: `belge` belgenin sıradaki yeri (yoksa satış, `id`'siyle durur) */
interface Yerlesik {
  belge: number | null;
  id: number;
  yer: number | null;
  an: number;
  qty: number;
}

/** Ürün başına hareketler, sıralı belgelere yerleştirilmiş */
class Akis {
  readonly urunler = new Map<string, Yerlesik[]>();
  private readonly yeri: ReadonlyMap<string, number>;

  constructor(
    hareketler: readonly DefterHareketi[],
    readonly belgeler: readonly SiraliBelge[],
  ) {
    this.yeri = new Map(belgeler.map((b, i) => [String(b.panelDocId), i]));
    for (const m of hareketler) this.ekle(m);
  }

  ekle(m: Omit<DefterHareketi, 'originalQty'>): Yerlesik {
    const ref = belgesi(m, this.yeri);
    const y: Yerlesik = { belge: ref === null ? null : this.yeri.get(ref)!, id: m.id, yer: m.locationId, an: m.effectiveAt ?? m.at, qty: m.qty };
    const l = this.urunler.get(m.productId);
    if (l) l.push(y);
    else this.urunler.set(m.productId, [y]);
    return y;
  }

  /** Sıradaki `i`. belgeden önce duran, `yer`deki, etkin anı `t` ya da öncesi olan hareketlerin toplamı */
  beklenen(productId: string, i: number, yer: number | null, t: number): number {
    const sira = this.belgeler[i]!.sira;
    let n = 0;
    for (const y of this.urunler.get(productId) ?? []) if (y.yer === yer && y.an <= t && (y.belge === null ? y.id <= sira : y.belge < i)) n += y.qty;
    return n;
  }
}

/** Beklenen adet: ürünün, belgenin yerinde ve ondan önce duran, etkin anı `t` ya da öncesi olan hareketleri */
export function beklenenAdet(d: Defter, belge: number, productId: string, yer: number | null, t: number): number {
  const sirali = belgeleriSirala(d);
  const i = sirali.findIndex((b) => b.panelDocId === belge);
  if (i < 0) throw new Error(`Belge defterde yok: ${belge}`);
  return new Akis(
    d.hareketler.filter((m) => m.productId === productId),
    sirali,
  ).beklenen(productId, i, yer, t);
}

/** Bütün ürünlerin beklenen adedi, bir belgenin yerinde ve anında (`beklenenAdet` gibi); belge defterde yoksa boş */
export function beklenenAdetler(d: Defter, belge: number, yer: number | null, t: number): Map<string, number> {
  const sirali = belgeleriSirala(d);
  const i = sirali.findIndex((b) => b.panelDocId === belge);
  if (i < 0) return new Map();
  const akis = new Akis(d.hareketler, sirali);
  return new Map([...akis.urunler.keys()].map((id) => [id, akis.beklenen(id, i, yer, t)]));
}

// ─── Sayımın ayrıntısından okunanlar ────────────────────────────────────────

/** Sayımın ürün başına sayılan adedi ve ilk okutması; `sayim` false: baş satırı reddedilmiş, 0 adetlik hareketi sayım değil */
interface SayilanUrun {
  sayilan: number;
  ilk: number;
  sayim: boolean;
}

/**
 * Uygulanan satırların ürünleri: adet, aynı ürüne düşen satırların toplamıdır (reddedilen satır da raftaki adedin
 * parçasıdır, kasa farkı onunla hesaplar); ilk okutma en erkeni
 */
function sayilanUrunler(a: StokSayimAyrintisi): Map<string, SayilanUrun> {
  const out = new Map<string, SayilanUrun & { bas: number }>();
  for (const [kimlik, urun, sayilan, ilk] of a.satirlar) {
    if (urun === null) continue;
    const g = out.get(urun);
    if (!g) out.set(urun, { sayilan, ilk, sayim: true, bas: kimlik });
    else {
      g.sayilan += sayilan;
      g.ilk = Math.min(g.ilk, ilk);
      g.bas = Math.min(g.bas, kimlik);
    }
  }
  for (const [kimlik, urun, sayilan, ilk] of a.reddedilen ?? []) {
    const g = urun === null ? undefined : out.get(urun);
    if (!g) continue;
    g.sayilan += sayilan ?? 0;
    if (ilk !== null) g.ilk = Math.min(g.ilk, ilk);
    if (kimlik < g.bas) {
      g.bas = kimlik;
      g.sayim = false;
    }
  }
  return out;
}

/**
 * Bugünkü katalogla bağlanmış satırlardan (`kaynak: 'panel'`), ürünün 0 adetlik hareketi sayım mı: baş satır onaylıysa fark
 * gerçekten 0 çıkmıştır (`sayim`), reddedildiyse hareket sayım değildir (`degil`). Sayım günü ürünün satırı olup bugün başka
 * ürüne ya da hiçbir ürüne bağlanan bir satır başı değiştirebilecekse `belirsiz`. Böyle bir onaylı satır iz bırakır: belge
 * uyguladığı her ürüne, fark 0 olsa da, hareket yazmıştır, bugünkü ürününün ise belgede hareketi yoktur. Reddedilen satırın
 * izi yoktur, bu yüzden numarası küçük olan her reddedilen satır olasıdır. Baştaki reddedilen satır da ürüne sayımdan sonra
 * bağlanmış olabilir: öbür satırların adedi beklenene (`beklenen`) eşitse 0 hareketi farkı 0 çıkmış bir sayım da olabilir
 */
function basSatirlar(a: StokSayimAyrintisi, hareketli: ReadonlySet<string>): (productId: string, beklenen: number) => 'sayim' | 'degil' | 'belirsiz' {
  const enKucuk = (l: readonly (readonly [number, string | null, ...unknown[]])[]) => {
    const m = new Map<string | null, number>();
    for (const [kimlik, urun] of l) m.set(urun, Math.min(m.get(urun) ?? Infinity, kimlik));
    return m;
  };
  const onayli = enKucuk(a.satirlar);
  // Hangi satırların reddedildiği bilinmiyorsa her ürünün başı reddedilmiş olabilir
  const red = a.reddedilen ? enKucuk(a.reddedilen) : new Map<string | null, number>([[null, -Infinity]]);
  const redSirali = [...red].sort((x, y) => x[1] - y[1]);
  const yersiz = a.satirlar.filter((r) => r[1] === null || !hareketli.has(r[1])).map((r) => r[0]);
  const yersizIlk = yersiz.reduce((x, k) => Math.min(x, k), Infinity);
  const yersizSon = yersiz.reduce((x, k) => Math.max(x, k), -Infinity);
  /** Onaylı satırlar ile onlardan büyük numaralı reddedilenlerin bir kısmı (o gün hangisi ürünündü bilinmiyor) `beklenen`i veriyor mu */
  const toplamiTutar = (id: string, beklenen: number) => {
    const benim = a.satirlar.filter((r) => r[1] === id);
    const kesin = benim.length ? benim : a.satirlar.filter((r) => yersiz.includes(r[0]));
    const bas = kesin.reduce((x, r) => Math.min(x, r[0]), Infinity);
    let olasi = new Set([kesin.reduce((n, r) => n + r[2], 0)]);
    for (const [kimlik, urun, sayilan] of a.reddedilen ?? []) {
      if (urun !== id || kimlik < bas) continue;
      if (sayilan === null) return true;
      olasi = new Set([...olasi, ...[...olasi].map((n) => n + sayilan).filter((n) => n <= beklenen)]);
    }
    return olasi.has(beklenen);
  };
  return (id, beklenen) => {
    const o = onayli.get(id) ?? Infinity;
    const r = red.get(id) ?? Infinity;
    const baskaRed = redSirali.find((x) => x[0] !== id)?.[1] ?? Infinity;
    if (r < o) return yersizIlk < r || (o === Infinity && !yersiz.length) || toplamiTutar(id, beklenen) ? 'belirsiz' : 'degil';
    // Bugün onaylı satırı yoksa hareketi yersiz satırlardan biri yazdırmıştır: reddedilenlerin hepsi onlardan büyükse baş onaylıdır
    return baskaRed < (o === Infinity ? yersizSon : o) ? 'belirsiz' : 'sayim';
  };
}

/**
 * Bugünkü katalogla bağlanmış satırı olup (`kaynak: 'panel'`) belgede hareketi olmayan ürünler: onaylı satır o gün bu ürünün
 * olsaydı hareketi olurdu, reddedileninki bilinmiyor. Ürün o gün sayılmamış ve sessiz olabilir
 */
function satiriSupheli(a: StokSayimAyrintisi | null, hareketli: ReadonlySet<string>, onarim: boolean): ReadonlySet<string> {
  const l = a?.kaynak === 'panel' ? [...a.satirlar, ...(onarim ? [] : (a.reddedilen ?? []))] : [];
  return new Set(l.flatMap((r) => (r[1] !== null && !hareketli.has(r[1]) ? [r[1]] : [])));
}

/**
 * Sıfırlama satırı eklenebilecek ürün mü: kapsamda, sayılmamış (ya da satırı şüpheli), dışarıda bırakılmamış. Karar
 * "sıfırla" değilse null
 */
function sifirlanabilir(a: StokSayimAyrintisi | null, supheli: ReadonlySet<string> = new Set()): ((productId: string) => boolean) | null {
  if (a?.sayilmayanlar !== 'sifirla') return null;
  const dokunulmaz = new Set<string | null>([...[...a.satirlar, ...(a.reddedilen ?? [])].map((r) => r[1]).filter((id) => id === null || !supheli.has(id)), ...a.uygulanmayan.map((r) => r[1]), ...a.disarida]);
  const kapsam = a.kapsam === 'bolum' ? new Set(a.kapsamUrunler.map((r) => r[1])) : null;
  return (id) => !dokunulmaz.has(id) && (!kapsam || kapsam.has(id));
}

// ─── Panelin arşivi ─────────────────────────────────────────────────────────

/** Panelin arşivindeki sayım satırı; sıfırlanan ürün `sayilan: 0` ve farkıyla */
export interface ArsivSatiri {
  perakendeId: number;
  /** Bugünkü katalogda karşılığı ve bunun perakende kimliğiyle mi (yoksa barkod ya da stok koduyla mı) bulunduğu */
  urun: { productId: string; kimlikle: boolean } | null;
  sayilan: number;
  fark: number;
  durum: 'uygulandi' | 'reddedildi' | 'uygulanmadi';
}

export interface ArsivKarari {
  /** Sayımın altındaki bir gün, sayımı düzeltmeyen bir sürümle silinmiş: defterin söylediği adet eksik ya da fazla olabilir */
  onarim: boolean;
  /** Sayılan adedi arşivden alınan ürünler */
  sayilan: Map<string, number>;
  /** Defterin adedi kalan, rafta bakılması gereken ürünler */
  supheli: string[];
  /** Onarımda, arşivde satırı olan ürünler: sessiz sayılmaz */
  satirli: ReadonlySet<string>;
  /** Onarımda, arşivin bir satırı bugün hiçbir ürüne bağlanmıyor: satırı bulunamayan ürüne sıfırlama satırı eklenmez, ürün `belirsiz`e girer */
  eksik: boolean;
}

/**
 * Sayılan adet defterden mi, panelin arşivinden mi. Kural defterdir: bugünkü katalog sayım günündekinden başka eşleyebilir.
 * Arşiv yalnız üç koşul birden tutarsa kazanır:
 * 1. sayım uygulandıktan sonra, sayımı düzeltmeyen bir sürüm gün silmiş (`silmeAnlari`; çağıran denetim kaydından verir);
 * 2. belgenin uygulanan her satırı, belgede hareketi olan bir ürüne bağlanıyor ve ürünün satırları perakende kimliğiyle;
 * 3. ürünün satırlarının panelde yazan farkları toplamı, defterdeki hareketin adedi.
 * Birincisi tutup öbürleri tutmazsa defterin adedi kalır ve ürün `supheli`'ye girer. Reddedilen bir satır sayım günü bu
 * ürünün satırı olup bugün başka yere bağlanıyor olabilirse adedin parçası eksiktir, yine defter kalır (`baskaydi`)
 */
export function arsivKarari(belge: DefterBelgesi, hareketler: readonly DefterHareketi[], arsiv: readonly ArsivSatiri[], silmeAnlari: readonly number[]): ArsivKarari {
  const out: ArsivKarari = { onarim: silmeAnlari.some((x) => x > belge.appliedAt), sayilan: new Map(), supheli: [], satirli: new Set(), eksik: false };
  if (!out.onarim) return out;
  const ref = String(belge.panelDocId);
  const benim = (m: DefterHareketi) => m.ref === ref && BELGE_TURLERI.has(m.type);
  const yazilan = new Map(hareketler.filter(benim).map((m) => [m.productId, m.qty]));
  const satirlar = new Map<string, ArsivSatiri[]>();
  for (const s of arsiv) if (s.urun && s.durum !== 'uygulanmadi') satirlar.set(s.urun.productId, [...(satirlar.get(s.urun.productId) ?? []), s]);
  const belgeTam = arsiv.every((s) => s.durum !== 'uygulandi' || (s.urun !== null && yazilan.has(s.urun.productId)));
  out.satirli = new Set(arsiv.flatMap((s) => (s.urun ? [s.urun.productId] : [])));
  out.eksik = arsiv.some((s) => s.urun === null);
  const yersiz = arsiv.filter((s) => s.durum === 'uygulandi' && (s.urun === null || !yazilan.has(s.urun.productId))).map((s) => s.perakendeId);
  // Reddedilen satırın sayım günkü ürünü: kasanın kendi ayrıntısında yazar. Yoksa bugünkü ürünü, ona perakende kimliğiyle
  // bağlanıyor ve ürünün bu belgede hareketi varsa odur; değilse bilinmiyor. Ürünün sayımdan önceki hareketi bir şey
  // göstermez: kasada satılan ürün panel ürününe sonradan bağlanmış olabilir
  const gunku = belge.detail && belge.detail.kaynak !== 'panel' ? new Map((belge.detail.reddedilen ?? []).map((r) => [r[0], r[1]])) : null;
  const kopuk = arsiv.filter((s) => s.durum === 'reddedildi' && (gunku ? gunku.get(s.perakendeId) != null : !s.urun?.kimlikle || !yazilan.has(s.urun.productId)));
  /** Bugün başka yere bağlanan reddedilen satır, başı `bas` olan ürünündü ya da olabilirdi (baş olmayan satırın farkı 0'dır) */
  const baskaydi = (productId: string, bas: number, qty: number) =>
    kopuk.some((s) => s.urun?.productId !== productId && (gunku ? gunku.get(s.perakendeId) === productId : s.perakendeId < bas ? qty === 0 : s.fark === 0));
  for (const [productId, qty] of yazilan) {
    const l = satirlar.get(productId) ?? [];
    const bas = l.length ? l.reduce((x, s) => (s.perakendeId < x.perakendeId ? s : x)) : null;
    // Baş satırı reddedilmiş ürünün 0 hareketi sayım değildir. Satır o gün de bu ürününse: kasanın ayrıntısı öyle diyorsa,
    // ayrıntı yoksa ürüne perakende kimliğiyle bağlanıyorsa (koduyla bağlanan sonradan bağlanmış olabilir)
    const basKesin = !!bas && (gunku ? gunku.get(bas.perakendeId) === productId : bas.urun!.kimlikle);
    if (bas?.durum === 'reddedildi' && basKesin && qty === 0 && !yersiz.some((k) => k < bas.perakendeId)) continue;
    const fark = l.reduce((n, s) => n + (s.durum === 'uygulandi' ? s.fark : 0), 0);
    if (belgeTam && bas?.durum === 'uygulandi' && l.every((s) => s.urun!.kimlikle) && fark === qty && !baskaydi(productId, bas.perakendeId, qty)) out.sayilan.set(productId, l.reduce((n, s) => n + s.sayilan, 0));
    else out.supheli.push(productId);
  }
  return out;
}

// ─── Düzeltme ───────────────────────────────────────────────────────────────

/** Deftere yeniden konan belge. Sayımda hareket verilmez: satırları ayrıntısından hesaplanır */
export interface EklenenBelge {
  /** `sira` boşsa uygulandığı ana göre bulunur (`anaGoreSira`); deneme bitişiyle boşalmış defterin deneme belgesinde 0 */
  belge: DefterBelgesi;
  hareketler?: readonly { productId: string; qty: number; effectiveAt: number; locationId: number | null }[];
}

export interface DefterDegisikligi {
  /** Silinen satış, iptal, iade ve hasar hareketlerinin numaraları (bütün siparişler ve iadeler tek çağrıda) */
  silinen?: Iterable<number>;
  eklenen?: readonly EklenenBelge[];
  /** Panelin arşivine göre karar (belge numarasına göre; yalnız onarımda) */
  arsiv?: ReadonlyMap<number, ArsivKarari>;
  /** Altındaki bir gün, sayımı düzeltmeyen bir sürümle silinmiş sayımlar; arşiv kararı olan onarılır, olmayanın adedi kalır */
  bozuk?: ReadonlySet<number>;
}

export type YeniHareket = Omit<DefterHareketi, 'id'>;

/** Sayımın raftaki adedi: düzeltmeden sonra satır + beklenen yine buna eşit olmalıdır */
export interface SayimDenetimi {
  belge: number;
  productId: string;
  adet: number;
}

export interface SayimDuzeltmesi {
  /** Adedi değişen hareketler; `originalQty` ilk düzeltmeden önceki adet */
  degisen: { id: number; qty: number; originalQty: number }[];
  /** Yazılacak yeni hareketler, sırasıyla: geri konan belgelerinki ve eksik sıfırlama satırları (`originalQty` 0) */
  eklenen: YeniHareket[];
  /** Deftere eklenen belgeler, sırasıyla */
  belgeler: SiraliBelge[];
  /** Sırası boş olan belgelere yazılacak sıra */
  siralar: { panelDocId: number; sira: number }[];
  /** Eklenen sıfırlama satırları; `kesin` false: dışarıda bırakılan ya da reddedilen ürünler sayım günü tam kaydedilmemiş, rafa bakılmalı */
  sifirlanan: { belge: number; productId: string; qty: number; kesin: boolean }[];
  /**
   * Verinin karar veremediği, rafta bakılması gereken ürünler: 0 adetlik hareketinin sayım olup olmadığı anlaşılmayan ve bu
   * değişiklikten etkilenen; satırı ona sayımdan sonra bağlanmış olabilen sessiz ürün; onarımda, arşivin bir satırı
   * bağlanamadığı ya da ayrıntı bugünkü katalogdan geldiği için sıfırlama satırı eklenmeyen (sonradan sayılmadıysa); altı
   * bozulmuş ve onarılmayan "sıfırla" kararlı sayımda, satırı olmadan adedi 0'dan farklı görünen (sonradan sayılmadıysa)
   */
  belirsiz: { belge: number; productId: string }[];
  /** Sonuç yazıldıktan sonra `duzeltmeyiDenetle`'ye verilir */
  denetim: SayimDenetimi[];
}

/** Sayımların defterde bugün belirlediği adetler: satırların raftaki adedi ve sessiz ürünler (değişiklikten önce) */
function sayimlariOku(d: Defter, once: readonly SiraliBelge[], arsivler?: ReadonlyMap<number, ArsivKarari>, bozuklar?: ReadonlySet<number>) {
  const onceAkis = new Akis(d.hareketler, once);
  const satirlar = new Map<string, DefterHareketi[]>();
  for (const m of d.hareketler) {
    if (m.ref === null || !BELGE_TURLERI.has(m.type)) continue;
    const l = satirlar.get(m.ref);
    if (l) l.push(m);
    else satirlar.set(m.ref, [m]);
  }

  /** Var olan satırın raftaki adedi; sayım olmayan (baş satırı reddedilmiş) satır burada yoktur */
  const raf = new Map<number, number>();
  /** Baş satırı anlaşılmayan 0 hareketleri ve değişiklikten önce beklenen adetleri: beklenen değişirse ürün listelenir */
  const kuskulu = new Map<number, number>();
  /** `ekle` false: sessiz olduğu kesin değil, satır eklenmez, ürün listelenir */
  const sessiz = new Map<number, { aday: (productId: string) => boolean; ekle: (productId: string) => boolean }>();
  once.forEach((b, i) => {
    if (b.kind !== 'sayim') return;
    const arsiv = arsivler?.get(b.panelDocId);
    const urunler = b.detail ? sayilanUrunler(b.detail) : null;
    const benim = satirlar.get(String(b.panelDocId)) ?? [];
    const hareketli = new Set(benim.map((m) => m.productId));
    const bugunku = b.detail?.kaynak === 'panel' ? basSatirlar(b.detail, hareketli) : null;
    for (const m of benim) {
      const beklenen = onceAkis.beklenen(m.productId, i, m.locationId, m.effectiveAt ?? m.at);
      const arsivden = arsiv?.sayilan.get(m.productId);
      // Daha önce düzeltilmiş hareketin sayım olduğu bellidir, adedi sonradan 0 olmuş olsa da
      if (urunler && m.qty === 0 && m.originalQty === null && arsivden === undefined) {
        const u = urunler.get(m.productId);
        const karar = bugunku ? bugunku(m.productId, beklenen) : u?.sayim === false ? 'degil' : 'sayim';
        if (karar === 'degil') continue;
        if (karar === 'belirsiz') {
          kuskulu.set(m.id, beklenen);
          // Fark 0 ise sayılan beklenendir: satırların toplamı bunu tutuyorsa hareket sayım gibi düzeltilir, tutmuyorsa kalır
          if (u?.sayilan !== beklenen || !u.sayim) continue;
        }
      }
      raf.set(m.id, arsivden ?? m.qty + beklenen);
    }
    const supheli = satiriSupheli(b.detail, hareketli, !!arsiv?.onarim);
    const aday = sifirlanabilir(b.detail, supheli);
    if (!aday) return;
    const { yer, bitti } = b.detail!;
    // Onarımda beklenen bozulmuştur: ölçü adedin 0 olması değil, arşivde satırının olmamasıdır
    const konusan = arsiv?.onarim ? new Set([...arsiv.satirli].filter((id) => !supheli.has(id))) : new Set([...onceAkis.urunler.keys()].filter((id) => onceAkis.beklenen(id, i, yer, bitti) !== 0));
    // Onarımda, bugünkü katalogla bağlanan ayrıntı ürünün sayım günü kapsamda olduğunun kanıtı değildir: dışarıda bırakılmış
    // olabilir. Adedi kalır, ürün listelenir
    const kanitsiz = !!arsiv?.onarim && b.detail!.kaynak === 'panel';
    // Altı bozulmuş, arşivle onarılmayan sayımda ürünün adedi sayımda 0 iken bugün başka görünüyor olabilir: listelenir
    const kayip = !arsiv && !!bozuklar?.has(b.panelDocId);
    sessiz.set(b.panelDocId, { aday: (id) => aday(id) && !hareketli.has(id) && (kayip || !konusan.has(id)), ekle: (id) => !kanitsiz && !arsiv?.eksik && !supheli.has(id) && !konusan.has(id) });
  });
  /** Sayımın, ürünün adedini belirleyen satırı (belge ürüne tek hareket yazar) */
  const belirleyen = new Map<string, DefterHareketi>();
  for (const b of once) if (b.kind === 'sayim') for (const m of satirlar.get(String(b.panelDocId)) ?? []) if (raf.has(m.id)) belirleyen.set(`${b.panelDocId}:${m.productId}`, m);
  return { satirlar, raf, kuskulu, sessiz, belirleyen };
}

/** Sayımın bir üründe belirlediği adet: önüne belge eklenince ya da önünden satış silinince değişmez */
export interface TutulanAdet {
  adet: number;
  /** İlk okutma; sıfırlanan üründe sayımın bitişi */
  an: number;
}

/** Defterdeki sayımların adedini belirlediği ürünler, yeriyle; belirlemiyorsa (sayılmamış, reddedilmiş, dışarıda) null */
export function defterdekiSayimlar(d: Defter): (belge: number, productId: string, yer: number | null) => TutulanAdet | null {
  const sirali = belgeleriSirala(d);
  const { raf, sessiz, belirleyen } = sayimlariOku(d, sirali);
  const belgeler = new Map(sirali.map((b) => [b.panelDocId, b]));
  return (belge, productId, yer) => {
    const m = belirleyen.get(`${belge}:${productId}`);
    if (m?.locationId === yer) return { adet: raf.get(m.id)!, an: m.effectiveAt ?? m.at };
    const s = sessiz.get(belge);
    const a = belgeler.get(belge)?.detail;
    return s && a && a.yer === yer && s.aday(productId) && s.ekle(productId) ? { adet: 0, an: a.bitti } : null;
  };
}

/** `defterdekiSayimlar`ın, deftere geri konacak sayım için olanı */
export function geriKonacakSayim(a: StokSayimAyrintisi): (productId: string, yer: number | null) => TutulanAdet | null {
  const urunler = sayilanUrunler(a);
  const aday = sifirlanabilir(a);
  return (productId, yer) => {
    if (yer !== a.yer) return null;
    const u = urunler.get(productId);
    if (u) return u.sayim ? { adet: u.sayilan, an: u.ilk } : null;
    return aday?.(productId) ? { adet: 0, an: a.bitti } : null;
  };
}

/**
 * Değişikliği (silinen satışlar, geri konan belgeler) uygular ve bütün sayımları yeniden hesaplar. Hiçbir şey yazmaz: sonucu
 * çağıran tek işlemde yazar, bakiyeleri hareketlerden kurar ve `duzeltmeyiDenetle` ile sınar
 */
export function sayimlariDuzelt(d: Defter, degisiklik: DefterDegisikligi): SayimDuzeltmesi {
  const silinen = new Set(degisiklik.silinen ?? []);
  for (const m of d.hareketler) if (silinen.has(m.id) && BELGE_TURLERI.has(m.type)) throw new Error(`Belge hareketi silinemez: ${m.id}`);
  const once = belgeleriSirala(d);
  // 1. Değişiklikten önce: raftaki adetler ve sessiz ürünler
  const { satirlar, raf, kuskulu, sessiz, belirleyen } = sayimlariOku(d, once, degisiklik.arsiv, degisiklik.bozuk);

  // 2. Değişiklik
  const yeniBelgeler: SiraliBelge[] = [];
  const kalan = d.hareketler.filter((m) => !silinen.has(m.id));
  for (const { belge } of [...(degisiklik.eklenen ?? [])].sort((x, y) => x.belge.appliedAt - y.belge.appliedAt || x.belge.panelDocId - y.belge.panelDocId)) {
    if ([...once, ...yeniBelgeler].some((b) => b.panelDocId === belge.panelDocId)) throw new Error(`Belge defterde zaten var: ${belge.panelDocId}`);
    if (belge.kind === 'sayim' && !belge.detail) throw new Error(`Sayım ayrıntısı olmadan geri konamaz: ${belge.panelDocId}`);
    // Hareketleri bu ayrıntıdan yazılır: eşlemesi artık belgenin kendisinindir
    const detail = belge.detail?.kaynak === 'panel' ? { ...belge.detail, kaynak: 'geri' as const } : belge.detail;
    yeniBelgeler.push({ ...belge, detail, sira: belge.sira ?? anaGoreSira(d.hareketler, [...once, ...yeniBelgeler], belge.appliedAt) });
  }
  const sirali = [...once, ...yeniBelgeler].sort(belgeKiyas);
  const akis = new Akis([], sirali);
  const yazilan = new Map<number, Yerlesik>();
  for (const m of kalan) yazilan.set(m.id, akis.ekle(m));
  const out: SayimDuzeltmesi = { degisen: [], eklenen: [], belgeler: yeniBelgeler.sort(belgeKiyas), siralar: [], sifirlanan: [], belirsiz: [], denetim: [] };
  const yeni = (b: SiraliBelge, m: Pick<DefterHareketi, 'productId' | 'qty' | 'type' | 'effectiveAt' | 'locationId' | 'originalQty'>) => {
    const h: YeniHareket = { ...m, ref: String(b.panelDocId), at: b.appliedAt };
    out.eklenen.push(h);
    akis.ekle({ ...h, id: 0 });
  };
  const konan = new Map((degisiklik.eklenen ?? []).map((e) => [e.belge.panelDocId, e]));
  for (const b of out.belgeler) if (b.kind !== 'sayim') for (const m of konan.get(b.panelDocId)!.hareketler ?? []) yeni(b, { ...m, type: b.kind, originalQty: null });

  const sonraSayildi = (i: number, productId: string, yer: number | null, bitti: number) =>
    sirali.slice(i + 1).some((b) => {
      const m = belirleyen.get(`${b.panelDocId}:${productId}`);
      return !!m && m.locationId === yer && (m.effectiveAt ?? m.at) >= bitti;
    });

  // 3. Sayımlar sırayla: önce satırlar, sonra eksik sıfırlama satırları
  sirali.forEach((b, i) => {
    if (b.kind !== 'sayim') return;
    const geriKonan = konan.get(b.panelDocId);
    if (geriKonan) {
      for (const [productId, u] of sayilanUrunler(b.detail!)) {
        const qty = u.sayim ? u.sayilan - akis.beklenen(productId, i, b.detail!.yer, u.ilk) : 0;
        yeni(b, { productId, qty, type: b.detail!.acilis ? 'acilis' : 'sayim', effectiveAt: u.ilk, locationId: b.detail!.yer, originalQty: null });
        if (u.sayim) out.denetim.push({ belge: b.panelDocId, productId, adet: u.sayilan });
      }
    } else {
      for (const m of satirlar.get(String(b.panelDocId)) ?? []) {
        const beklenen = akis.beklenen(m.productId, i, m.locationId, m.effectiveAt ?? m.at);
        if (kuskulu.has(m.id) && kuskulu.get(m.id) !== beklenen) out.belirsiz.push({ belge: b.panelDocId, productId: m.productId });
        const adet = raf.get(m.id);
        if (adet === undefined) continue;
        const qty = adet - beklenen;
        yazilan.get(m.id)!.qty = qty;
        if (qty !== m.qty) out.degisen.push({ id: m.id, qty, originalQty: m.originalQty ?? m.qty });
        out.denetim.push({ belge: b.panelDocId, productId: m.productId, adet });
      }
    }
    // Geri konan sayımda sayılmayan her ürün adaydır: sıfırlanacak adet yeniden hesaplanır
    const hepsi = geriKonan ? sifirlanabilir(b.detail) : null;
    const s = hepsi ? { aday: hepsi, ekle: () => true } : sessiz.get(b.panelDocId);
    if (!s) return;
    const { yer, bitti, acilis, kaynak, reddedilen, reddedilenEksik } = b.detail!;
    const kesin = kaynak === 'kasa' && reddedilen !== null && !reddedilenEksik && !degisiklik.arsiv?.get(b.panelDocId)?.onarim;
    for (const productId of [...akis.urunler.keys()]) {
      if (!s.aday(productId)) continue;
      const n = akis.beklenen(productId, i, yer, bitti);
      if (n === 0) continue;
      if (!s.ekle(productId)) {
        // Ürün o yerde sonradan sayılmışsa adedi belli: önceki sayımın sıfırlayıp sıfırlamadığı fark etmez
        if (!sonraSayildi(i, productId, yer, bitti)) out.belirsiz.push({ belge: b.panelDocId, productId });
        continue;
      }
      yeni(b, { productId, qty: -n, type: acilis ? 'acilis' : 'sayim', effectiveAt: bitti, locationId: yer, originalQty: geriKonan ? null : 0 });
      out.sifirlanan.push({ belge: b.panelDocId, productId, qty: -n, kesin });
      out.denetim.push({ belge: b.panelDocId, productId, adet: 0 });
    }
  });
  const siraliOnce = new Map(once.map((b) => [b.panelDocId, b.sira]));
  for (const b of d.belgeler) if (b.sira === null) out.siralar.push({ panelDocId: b.panelDocId, sira: siraliOnce.get(b.panelDocId)! });
  return out;
}

// ─── Bakiyeler ve öz denetim ────────────────────────────────────────────────

export interface Bakiyeler {
  /** Ürünün bütün yerlerdeki toplamı (`stock_balances`) */
  toplam: Map<string, number>;
  /** İç depoların ürün bakiyesi (`stock_location_balances`): `<depo>:<ürün>` */
  depo: Map<string, number>;
}

/** Hareketlerden bakiyeler (hareketi olan her ürün, sıfır dahil) */
export function bakiyeleriTopla(hareketler: readonly DefterHareketi[]): Bakiyeler {
  const toplam = new Map<string, number>();
  const depo = new Map<string, number>();
  for (const m of hareketler) {
    toplam.set(m.productId, (toplam.get(m.productId) ?? 0) + m.qty);
    if (m.locationId !== null) depo.set(`${m.locationId}:${m.productId}`, (depo.get(`${m.locationId}:${m.productId}`) ?? 0) + m.qty);
  }
  return { toplam, depo };
}

/**
 * Öz denetim: düzeltme yazıldıktan sonra yeniden okunan defterde her sayım satırı raftaki adedini yeniden vermeli, saklanan
 * her bakiye hareketlerinin toplamı olmalı. Tutmazsa atar; çağıranın işlemi bütünüyle geri alınır
 */
export function duzeltmeyiDenetle(d: Defter, denetim: readonly SayimDenetimi[], saklanan: Bakiyeler): void {
  const sirali = belgeleriSirala(d);
  const yeri = new Map(sirali.map((b, i) => [b.panelDocId, i]));
  const akis = new Akis(d.hareketler, sirali);
  const satir = new Map<string, DefterHareketi>();
  for (const m of d.hareketler) if (BELGE_TURLERI.has(m.type)) satir.set(`${m.ref}:${m.productId}`, m);
  for (const k of denetim) {
    const m = satir.get(`${k.belge}:${k.productId}`);
    const i = yeri.get(k.belge);
    if (!m || i === undefined) throw new Error(`Sayım satırı eksik: belge ${k.belge}`);
    if (m.qty + akis.beklenen(k.productId, i, m.locationId, m.effectiveAt ?? m.at) !== k.adet) throw new Error(`Sayım satırı sayılan adedi vermiyor: belge ${k.belge}`);
  }
  const olan = bakiyeleriTopla(d.hareketler);
  for (const ad of ['toplam', 'depo'] as const) {
    for (const k of new Set([...olan[ad].keys(), ...saklanan[ad].keys()])) if ((olan[ad].get(k) ?? 0) !== (saklanan[ad].get(k) ?? 0)) throw new Error('Bakiye hareketlerin toplamını tutmuyor');
  }
}
