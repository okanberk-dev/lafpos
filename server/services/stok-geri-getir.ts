import { createHash } from 'node:crypto';
import { eq } from 'drizzle-orm';
import { STOK_DEVIR_SEVIYESI, type StokBelgeTuru, type StokEksikBelgeDTO, type StokGeriDurumu, type StokGeriListesiDTO, type StokGeriOnizlemeDTO, type StokGeriSonucuDTO } from '@shared/stok-belgesi';
import { schema, type Tx, tx } from '../db/client';
import type { AuthUser } from '../lib/auth';
import { Effects } from '../lib/effects';
import { sunucuHatasi } from '../lib/hata-kaydi';
import { conflict, HttpError, ileti } from '../lib/http';
import { ayarOnbelleginiBirak, getSettings, getSyncState, setSyncState, trainingMode } from '../lib/settings';
import { type ArsivBelgesi, eksikler, eksiktenDus, type PanelArsivi, paneldenArsiv } from '../sync/stok-eksik';
import { denemeBitisineHazirla, stokArsivBaglami, stokDevirBaglami, stokOzetiYaz } from '../sync/stok-belgesi';
import { geriAlinan } from './prova';
import { belgeGunlugu, belgeGunlugunuEsitle, bilinenKayiplar, kayitliKayiplar } from './stok-belge-gunlugu';
import { kasaAnina, panelAnina, SAAT_OYNAMASI_MS } from './stok-belge-hesap';
import { belgeOku, bilinmeyenDepolar, DENEMEDE_UYGULANAN, esle, GERI_GETIRME_EYLEMI, type StokBelgesi, type UrunHaritasi, urunHaritasi } from './stok-belgesi';
import { arsivAyrintilariniYaz, arsivAyrintisi, bozanSilmeler, type GecisDuzeltmesi, gecisiKuyrugaYaz } from './stok-devir';
import { anaGoreSira, type ArsivKarari, type ArsivSatiri, arsivKarari, belgeleriSirala, type Defter, sayimlariDuzelt } from './stok-sayim-duzelt';
import { defteriOku, defteriYenidenKur, type GeriKonanBelge, urunAdlari, type UrunDegisimi, type YenidenKurma } from './stok-yeniden-kur';

/**
 * Panelde olup kasada eksik kalan stok belgelerini geri getirme (docs/03-ENTEGRASYON.md §4k; yalnız patron). Kaynak panelin
 * arşividir (server/sync/stok-eksik.ts); hiçbir hareket, belge ya da bakiye silinmez, yalnız satır eklenir ve sayımların farkı
 * yeniden hesaplanır (server/services/stok-yeniden-kur.ts).
 *
 * - **Eski anlar:** belge kasada ilk uygulandığı an ve etkin anlarla, defterde o anki yerine girer. Sonraki bir sayım varsa
 *   raftaki adet yine onun saydığıdır; o sayımın bulmadığı ürün sıfırlanır ve önizlemede adıyla yazar.
 * - **Bütün ya da hiç:** ürünü ya da deposu bu kasada olmayan belge adıyla listelenir ve bekler, bir kısmı geri gelmez.
 * - **Pencere öğüt vermez:** kasa nelerin yeniden girildiğini bilemez. Listede belgenin ürünleri ve bilinenler yazar (aynı
 *   ürünleri yazan öbür belgeler, bilerek silinen stok, yedekten sonraki satışlar); hangi belgenin geri geleceğine patron,
 *   önizlemedeki adetleri raftakiyle karşılaştırarak karar verir. Kasada olan belge listelenmez.
 * - **Onarım:** altındaki gün sayım düzeltilmeden silinmiş sayımlar aynı işlemde panelin arşiviyle düzeltilir (`arsivKarari`:
 *   üç koşul birden tutmazsa defterin adedi kalır ve ürün listelenir). Onarılan sayım denetim kaydına yazılır, bir daha onarılmaz; karar
 *   verilemeyen ürünü kalan sayım onarılmış sayılmaz, listede kalır.
 * - **Önizleme** aynı işlevin geri alınan hâlidir: adedi değişen ve bir sayımın sıfırladığı her ürünü, o anki ve sonraki
 *   adediyle yazar. Geri getirme arşivi yeniden okur; adetler dahil parmak izi tutmazsa hiçbir şey yapmaz.
 */

export interface GeriGetirmeGirdisi {
  belgeler: readonly number[];
  parmak?: string;
  /** "Raftakiyle karşılaştırdım": her zaman şart */
  gordum?: boolean;
}

/** Hata kaydındaki yer */
const YOL = '/api/stock/geri-getir';
const TURLER: ReadonlySet<StokBelgeTuru> = new Set<StokBelgeTuru>(['sayim', 'mal_kabul', 'cikis', 'transfer']);

const kapali = () => conflict(ileti('hata.geri_kapali'), 'geri_kapali');
const degisti = () => conflict(ileti('hata.geri_degisti'), 'geri_degisti');
const geriHatasi =
  (method: string) =>
  (e: unknown): HttpError => {
    if (e instanceof HttpError) return e;
    console.error('[stok belgesi] geri getirme geri alındı', e);
    sunucuHatasi(method, YOL, e);
    return new HttpError(500, ileti('hata.geri_alinamadi'), 'geri_alinamadi');
  };

function patronMu(user: AuthUser): void {
  if (user.role !== 'patron' || user.id === 'uzaktan') throw new HttpError(403, ileti('hata.geri_patron'), 'geri_patron');
}

// ─── Eksik belgeler ─────────────────────────────────────────────────────────

interface Aday {
  dto: StokEksikBelgeDTO;
  ham: ArsivBelgesi;
  /** Yalnız `hazir` belgede */
  konan: GeriKonanBelge | null;
}

const panelAni = (b: ArsivBelgesi) => (typeof b.uygulandi === 'string' ? Date.parse(b.uygulandi) : NaN);
/** Aynı turda uygulanan belgelerden sayım sonuncudur (server/sync/stok-belgesi.ts `islemeSirasi`) */
const arsivSirasi = (a: ArsivBelgesi, b: ArsivBelgesi) => panelAni(a) - panelAni(b) || Number(a.tur === 'sayim') - Number(b.tur === 'sayim') || a.id - b.id;

/** Belgenin defterdeki yeri */
interface Yer {
  at: number;
  sira: number;
}
/** `an`: uygulandığı an, defterde o yerde geçerli saatle; etkin anlar bununla çevrilir. Kasanın saati değişmediyse `at`'tir */
type KonanYer = Yer & { an: number };

/** Belgenin panel saatiyle başladığı an: sayımda ilk okutma, öbürlerinde uygulandığı an */
function panelBasi(b: ArsivBelgesi): number {
  const o = b.tur === 'sayim' ? arsivdenOku(b) : null;
  return o?.tur === 'sayim' ? o.satirlar.reduce((x, s) => Math.min(x, s.ilk), Math.min(o.bitti, panelAni(b))) : panelAni(b);
}

/**
 * Eksik belgelerin kasada uygulandığı an ve defterdeki sırası. Sıra panelinkidir: ayrı zamanlarda geri getirilen belgeler de
 * öncekilerin ve sonrakilerin arasına girer. Panelde yazan an, kasada duran en yakın belgenin farkıyla çevrilir (yoksa arşiv
 * yanıtının farkıyla).
 *
 * Kasanın saati arada geri alınmışsa çevrilen an, sonra uygulanmış belgenin ardına düşebilir ya da önceki belge ileri
 * tarihli kalır. O zaman aradaki belgelerin anı sonraki belgenin (kasada yoksa şimdinin) farkıyla çevrilir: geri gelen mal
 * sonraki sayımdan önce girmiştir. Öncekinden sonra durduklarını an değil `sira` söyler. Hiçbir belge, panelde kendisinden
 * sonra uygulanıp kasada duran belgeyi geçmez.
 *
 * Etkin anlar (`an`) belgenin girdiği yerin saatiyle yazılır: hesap onları o saat döneminin farkıyla okur (`saatDonemleri`).
 * Dönemlerin bilmediği eski bir saatle yazılmış belgelerin yanına giren belge onlar kadar kayar, aralarındaki sıra bozulmaz
 */
function kasaYerleri(t: Tx, arsiv: PanelArsivi, bosaltma: number, now: number): Map<number, KonanYer> {
  const d = defteriOku(t);
  const saatler = d.saatler ?? [];
  const donemFarki = (y: Yer) => (saatler.length ? panelAnina(saatler, { sira: y.sira, belge: y.at }, 0) : 0);
  const bugun = { fark: arsiv.fark, kayma: 0 };
  const belgeler = belgeleriSirala(d);
  const kasada = new Map(belgeler.map((b): [number, Yer] => [b.panelDocId, { at: b.appliedAt, sira: b.sira }]));
  const sonSira = d.hareketler.reduce((n, m) => Math.max(n, m.id), belgeler.at(-1)?.sira ?? 0);
  const uygulanan = new Map(arsiv.belgeler.filter((b) => b.durum === 'uygulandi' && Number.isFinite(panelAni(b))).map((b) => [b.id, b]));
  const sirali = [...uygulanan.values()].sort(arsivSirasi);
  const farki = (b: ArsivBelgesi) => panelAni(b) - kasada.get(b.id)!.at;
  const duran = sirali.filter((b) => kasada.has(b.id));
  const etkin = new Map(d.hareketler.flatMap((m) => (m.effectiveAt !== null && m.ref !== null ? [[m.ref, m.effectiveAt]] : [])));
  const ayrintilar = new Map(belgeler.map((b) => [b.panelDocId, b.detail]));
  /** Belgenin etkin anlarının yazıldığı fark; hareketi (sayımda ayrıntısı) yoksa NaN */
  const etkinFark = (b: ArsivBelgesi) => {
    const [panel, kasa] = b.tur === 'sayim' ? [b.bitti, ayrintilar.get(b.id)?.bitti] : [b.onaylandi, etkin.get(String(b.id))];
    return typeof panel === 'string' && kasa !== undefined ? Date.parse(panel) - kasa : NaN;
  };
  const etkinli = duran.filter((b) => Number.isFinite(etkinFark(b)));
  const enYakin = (l: ArsivBelgesi[], an: number) => l.reduce<ArsivBelgesi | null>((x, b) => (x && Math.abs(panelAni(x) - an) <= Math.abs(panelAni(b) - an) ? x : b), null);
  /**
   * `kayma`: etkin anların yazıldığı fark ile defterde o yerde okunduğu farkın arası; saat dönemleri doğruysa 0. Uygulandığı
   * an geri getirilmiş belgede başka dönemin saatiyle olabilir: etkin anı olmayan belgede en yakın etkin anlı belgeninki
   */
  const saati = (b: ArsivBelgesi) => {
    const e = enYakin(etkinli, panelAni(b));
    return { fark: farki(b), kayma: saatler.length ? (e ? etkinFark(e) : farki(b)) - donemFarki(kasada.get((e ?? b).id)!) : 0 };
  };
  const yakinSaat = (an: number) => {
    const y = enYakin(duran, an);
    return y ? saati(y) : bugun;
  };
  const out = new Map<number, KonanYer>();
  let onceki: Yer | null = null;
  for (let i = 0; i < sirali.length; i++) {
    const duranYer = kasada.get(sirali[i]!.id);
    if (duranYer) {
      onceki = duranYer;
      continue;
    }
    const ara: ArsivBelgesi[] = [];
    while (i < sirali.length && !kasada.has(sirali[i]!.id)) ara.push(sirali[i++]!);
    const s = sirali[i--];
    const sonraki = s ? { ...kasada.get(s.id)!, ...saati(s), basi: panelBasi(s) } : { at: Infinity, sira: sonSira, ...bugun, basi: now + arsiv.fark };
    const yakin = ara.map((b) => yakinSaat(panelAni(b)));
    const tahmin = ara.map((b, n) => panelAni(b) - yakin[n]!.fark);
    const oncekiAn = onceki?.at ?? -Infinity;
    const saatDegisti = ara.some((b, n) => tahmin[n]! >= sonraki.at || tahmin[n]! <= oncekiAn || (panelAni(b) <= sonraki.basi && tahmin[n]! > sonraki.basi - sonraki.fark));
    ara.forEach((b, n) => {
      let at = Math.min(tahmin[n]!, now, saatDegisti ? panelAni(b) - sonraki.fark : Infinity);
      let sira = at <= bosaltma ? 0 : anaGoreSira(d.hareketler, belgeler, saatDegisti ? Math.max(tahmin[n]!, oncekiAn) : at);
      sira = Math.min(Math.max(sira, onceki?.sira ?? 0), sonraki.sira);
      if (onceki && sira <= onceki.sira && at <= onceki.at) {
        if (saatDegisti && n === 0 && sira < sonraki.sira) sira = onceki.sira + 1;
        else at = onceki.at + 1;
      }
      // Aynı sırada an belirler: sonraki belgeden önce, kendisinden sonraki eksik belgelere de yer kalır
      if (sira === sonraki.sira) at = Math.min(at, sonraki.at - (ara.length - n));
      onceki = { at, sira };
      const { kayma } = saatDegisti && panelAni(b) - sonraki.fark < tahmin[n]! ? sonraki : yakin[n]!;
      const an = panelAni(b) - donemFarki(onceki) - kayma;
      out.set(b.id, { ...onceki, an: saatler.length && Math.abs(an - at) > SAAT_OYNAMASI_MS ? an : at });
    });
  }
  return out;
}

const uygulanmayanlar = (b: ArsivBelgesi) => new Set((Array.isArray(b.uygulanmayan) ? b.uygulanmayan : []).flatMap((x) => (Array.isArray(x) && typeof x[0] === 'number' ? [x[0]] : [])));

type OnayliBelge = Exclude<StokBelgesi, { durum: 'kasada' }>;
/** Arşivdeki belge, listedeki onaylı belge gibi okunur (biçimi aynıdır) */
function arsivdenOku(b: ArsivBelgesi): OnayliBelge | null {
  const r = belgeOku({ ...b, durum: 'onaylandi' }, STOK_DEVIR_SEVIYESI);
  return r.ok && r.belge.durum === 'onaylandi' && r.belge.onaylandi !== null ? r.belge : null;
}

/** Belgenin kasaya yazılan satırları; sayımın sıfırladığı ürün `adet: 0` */
function yazilanSatirlar(b: ArsivBelgesi, o: OnayliBelge) {
  const yazilmayan = uygulanmayanlar(b);
  const satirlar = o.tur === 'sayim' ? [...o.satirlar.map((s) => ({ ...s, adet: s.sayilan })), ...o.sifirla.map((s) => ({ ...s, adet: 0 }))] : o.satirlar;
  return satirlar.filter((s) => !yazilmayan.has(s.perakendeId));
}

const kodu = (s: { perakendeId: number; barkod: string | null; sku: string | null }) => s.barkod ?? s.sku ?? `#${s.perakendeId}`;

/** Geri konacak belge: satırlarının hareketleri (sayımda ayrıntısı), kasanın yazmadığı satırlar hariç */
function belgeyiKur(b: ArsivBelgesi, o: OnayliBelge, x: KonanYer & { h: UrunHaritasi; fark: number; denemede: boolean }): GeriKonanBelge | null {
  const ortak = { isaret: o.surum, egitim: x.denemede && b.egitim === true };
  const belge = { panelDocId: o.id, kind: o.tur, appliedAt: x.at, sira: x.sira };
  if (o.tur === 'sayim') {
    const detail = arsivAyrintisi(b, { panelDocId: o.id, isaret: o.surum, appliedAt: x.an }, { fark: x.fark, h: x.h, defter: () => ({ hareketler: [], belgeler: [] }), bozuk: false });
    return detail && { ...ortak, belge: { ...belge, detail } };
  }
  const effectiveAt = kasaAnina(o.onaylandi!, panelAni(b) - x.an, x.an);
  const hareketler = yazilanSatirlar(b, o).flatMap((s) => {
    const m = { productId: esle(x.h, s)!.id, effectiveAt };
    if (o.tur === 'transfer') return [{ ...m, qty: -s.adet, locationId: o.depo }, { ...m, qty: s.adet, locationId: o.hedefDepo }];
    return [{ ...m, qty: o.tur === 'cikis' ? -s.adet : s.adet, locationId: o.depo }];
  });
  return { ...ortak, belge: { ...belge, detail: null }, hareketler };
}

/** Depoların adı; satış alanında null */
function yerAdlari(t: Tx): (yer: number | null) => string | null {
  const L = schema.stockLocations;
  const ad = new Map(t.select({ id: L.id, name: L.name }).from(L).all().map((d) => [d.id, d.name]));
  return (yer) => (yer === null ? null : (ad.get(yer) ?? `#${yer}`));
}

/** Panelde bu kasanın uyguladığı, kasada olmayan bütün belgeler, eskiden yeniye; deneme ya da gerçek */
function adaylar(t: Tx, arsiv: PanelArsivi, now: number): Aday[] {
  const eksik = eksikler(t, arsiv.belgeler).sort(arsivSirasi);
  if (!eksik.length) return [];
  const yerler = kasaYerleri(t, arsiv, Math.max(0, ...kayitliKayiplar(t).bosaltan), now);
  const h = urunHaritasi(t);
  const P = schema.products;
  const adlar = new Map(t.select({ id: P.id, name: P.name }).from(P).all().map((p) => [p.id, p.name]));
  const yerAdi = yerAdlari(t);
  const { silinen, yuklenen } = bilinenKayiplar(t, belgeGunlugu());
  // Gerçek kullanım başladıysa geri gelen belge gerçek stoktur
  const denemede = getSettings().liveSince == null && trainingMode();
  const l = eksik.map((b) => {
    const o = arsivdenOku(b);
    const yer = yerler.get(b.id);
    const at = yer?.at ?? now;
    const satirlar = (o ? yazilanSatirlar(b, o) : []).map((s) => ({ s, urun: esle(h, s)?.id }));
    const durum: StokGeriDurumu = !o || !yer ? 'okunamadi' : bilinmeyenDepolar(t, o) ? 'depo_yok' : satirlar.some((x) => !x.urun) ? 'urun_yok' : 'hazir';
    const konan = durum === 'hazir' ? belgeyiKur(b, o!, { h, ...yer!, fark: arsiv.fark, denemede }) : null;
    const dto: StokEksikBelgeDTO = {
      belge: b.id,
      tur: o?.tur ?? (TURLER.has(b.tur as StokBelgeTuru) ? (b.tur as StokBelgeTuru) : null),
      at,
      egitim: b.egitim === true,
      durum: durum === 'hazir' && !konan ? 'okunamadi' : durum,
      yerler: o ? [o.depo, ...(o.tur === 'transfer' ? [o.hedefDepo] : [])].map(yerAdi) : [],
      satirlar: satirlar.map(({ s, urun }) => ({ name: (urun && adlar.get(urun)) ?? kodu(s), adet: s.adet, ...(urun ? {} : { yok: true as const }) })),
      ayni: [],
      silindi: silinen.some((g) => g >= at),
      satisEksik: yuklenen.some((g) => g >= at),
    };
    return { ham: b, konan, dto, urunler: new Set(satirlar.flatMap((x) => x.urun ?? [])) };
  });
  // Aynı ürünleri yazan öbür belgeler, kasada olan ve olmayan
  const d = defteriOku(t);
  const kasada = new Map(d.belgeler.map((b) => [String(b.panelDocId) as string | null, { belge: b.panelDocId, tur: b.kind as StokBelgeTuru, at: b.appliedAt, eksik: false, urunler: new Set<string>() }]));
  for (const m of d.hareketler) kasada.get(m.ref)?.urunler.add(m.productId);
  const hepsi = [...kasada.values(), ...l.map(({ dto, urunler }) => ({ belge: dto.belge, tur: dto.tur, at: dto.at, eksik: true, urunler }))].sort((a, b) => a.at - b.at || a.belge - b.belge);
  for (const { dto, urunler } of l) dto.ayni = hepsi.flatMap(({ urunler: u, ...b }) => (b.belge !== dto.belge && [...u].some((id) => urunler.has(id)) ? [b] : []));
  return l.map(({ ham, konan, dto }) => ({ ham, konan, dto }));
}

// ─── Onarım ─────────────────────────────────────────────────────────────────

/** Arşivdeki sayımın satırları, `arsivKarari`'nin okuduğu biçimde; sayım okunamıyorsa ya da reddedilenleri bilinmiyorsa null */
function arsivSatirlari(b: ArsivBelgesi, h: UrunHaritasi): ArsivSatiri[] | null {
  const o = arsivdenOku(b);
  if (o?.tur !== 'sayim' || !Array.isArray(b.reddedilen)) return null;
  const urun = (s: { perakendeId: number; barkod: string | null; sku: string | null }): ArsivSatiri['urun'] => {
    const u = esle(h, s);
    return u && { productId: u.id, kimlikle: u.perakendeId === s.perakendeId };
  };
  const yazilmayan = uygulanmayanlar(b);
  const satir = (s: { perakendeId: number; barkod: string | null; sku: string | null }, sayilan: number, fark: number): ArsivSatiri => ({ perakendeId: s.perakendeId, urun: urun(s), sayilan, fark, durum: yazilmayan.has(s.perakendeId) ? 'uygulanmadi' : 'uygulandi' });
  const out = [...o.satirlar.map((s) => satir(s, s.sayilan, s.fark)), ...o.sifirla.map((s) => satir(s, 0, -s.beklenen))];
  for (const r of b.reddedilen as unknown[]) {
    if (!Array.isArray(r) || typeof r[0] !== 'number' || !Number.isInteger(r[3])) return null;
    const s = { perakendeId: r[0], barkod: typeof r[1] === 'string' ? r[1] : null, sku: typeof r[2] === 'string' ? r[2] : null };
    out.push({ perakendeId: s.perakendeId, urun: urun(s), sayilan: r[3] as number, fark: 0, durum: 'reddedildi' });
  }
  return out;
}

/** Kararı eksik kalan sayımlarda önceki onarımın düzelttiği ürünler (`data.onarilanUrunler`): panelin kaydı onlardan eski olabilir */
function onarilmisUrunler(t: Tx): (belge: number, silmeler: readonly number[]) => ReadonlySet<string> {
  const A = schema.auditLog;
  const l = t.select({ at: A.at, data: A.data }).from(A).where(eq(A.action, GERI_GETIRME_EYLEMI)).all();
  return (belge, silmeler) => {
    const son = Math.max(...silmeler);
    return new Set(l.flatMap((r) => (r.at >= son && Array.isArray(r.data?.onarilanUrunler) ? (r.data.onarilanUrunler as [number, string[]][]).flatMap(([id, urunler]) => (id === belge ? urunler : [])) : [])));
  };
}

/** Karar verilemeyen ürünü kalan sayım düzeltilmiş sayılmaz: listede kalır, panelin kaydı düzelince onarılır */
const kararsizlar = (kararlar: ReadonlyMap<number, ArsivKarari>, belirsiz: ReadonlySet<number>) => [...kararlar].flatMap(([id, k]) => (k.supheli.length || belirsiz.has(id) ? [id] : []));

/** Altındaki gün sayım düzeltilmeden silinmiş sayımlar: arşivde bulunanların kararı ve bulunamayanların sayısı */
function onarimKararlari(t: Tx, arsiv: PanelArsivi, d: Defter): { kararlar: Map<number, ArsivKarari>; kalan: number } {
  const kararlar = new Map<number, ArsivKarari>();
  const sayimlar = d.belgeler.filter((b) => b.kind === 'sayim');
  const bozan = sayimlar.length ? bozanSilmeler(t) : () => [];
  const bozuk = sayimlar.flatMap((b) => {
    const anlar = bozan(b);
    return anlar.length ? [{ b, anlar }] : [];
  });
  if (!bozuk.length) return { kararlar, kalan: 0 };
  const h = urunHaritasi(t);
  const onarilmis = onarilmisUrunler(t);
  const panelde = new Map(arsiv.belgeler.filter((b) => b.durum === 'uygulandi').map((b) => [b.id, b]));
  for (const { b, anlar } of bozuk) {
    const ham = panelde.get(b.panelDocId);
    const satirlar = ham ? arsivSatirlari(ham, h) : null;
    if (!satirlar) continue;
    const karar = arsivKarari(b, d.hareketler, satirlar, anlar);
    const bitmis = onarilmis(b.panelDocId, anlar);
    kararlar.set(b.panelDocId, { ...karar, supheli: karar.supheli.filter((id) => !bitmis.has(id)) });
  }
  return { kararlar, kalan: bozuk.length - kararlar.size };
}

// ─── Geri getirme ───────────────────────────────────────────────────────────

/**
 * Geri konan sayımların panelde yazan satırlarından değişenler: aynı ürüne düşen öbür satırların farkı 0'dır, artık
 * sıfırlanacak adedi olmayan ürünün satırı da
 */
function geriDuzeltmeleri(t: Tx, konanlar: readonly Aday[], kur: YenidenKurma): GecisDuzeltmesi[] {
  const idler = new Set(konanlar.map((a) => a.dto.belge));
  const out = kur.duzeltmeler.filter((d) => !idler.has(d[0]));
  if (!idler.size) return out;
  const h = urunHaritasi(t);
  const disi = new Set(kur.panelDisi);
  for (const { ham, dto } of konanlar) {
    const o = arsivdenOku(ham);
    if (o?.tur !== 'sayim') continue;
    const yeni = new Map(kur.duzeltmeler.filter((d) => d[0] === dto.belge).map((d) => [d[1], d]));
    const yazilmayan = uygulanmayanlar(ham);
    const satirlar = [...o.satirlar.map((s) => ({ s, sayilan: s.sayilan, fark: s.fark })), ...o.sifirla.map((s) => ({ s, sayilan: 0, fark: -s.beklenen }))];
    for (const { s, sayilan, fark } of satirlar) {
      const d = yeni.get(s.perakendeId) ?? [dto.belge, s.perakendeId, sayilan, 0];
      yeni.delete(s.perakendeId);
      if (d[3] !== fark && !yazilmayan.has(s.perakendeId) && !disi.has(esle(h, s)!.id)) out.push(d as GecisDuzeltmesi);
    }
    out.push(...yeni.values());
  }
  return out;
}

type Satir = Pick<UrunDegisimi, 'productId' | 'yer' | 'once' | 'sonra' | 'belirsiz'> & { sifirlandi: boolean };
interface GeriSonucu {
  parmak: string;
  satirlar: Satir[];
  sonuc: StokGeriSonucuDTO;
}

/** Önizlemenin satırları: adedi değişen, karar verilemeyen ve (adedi aynı kalsa da) bir sayımın sıfırladığı her ürün, yeriyle */
function onizlemeSatirlari(kur: YenidenKurma): Satir[] {
  const out = new Map(kur.degisimler.map(({ productId, yer, once, sonra, belirsiz }): [string, Satir] => [`${yer}:${productId}`, { productId, yer, once, sonra, belirsiz, sifirlandi: false }]));
  for (const { productId, yer, adet } of kur.sifirlanan) {
    const k = `${yer}:${productId}`;
    out.set(k, { productId, yer, once: adet, sonra: adet, belirsiz: false, ...out.get(k), sifirlandi: true });
  }
  return [...out.values()];
}

/**
 * Geri getirmenin kendisi, çağıranın işleminde: önizleme de bunu çalıştırır ve geri alır. Sıra: seçilen belgeler ve onarım →
 * defter ve öz denetim → `stok.denemede` ve bekleyen sonuçlar → panele devir ve özet → denetim kaydı
 */
function geriGetir(t: Tx, user: AuthUser, belgeler: readonly number[], arsiv: PanelArsivi, backup: string, fx: Effects, now: number): GeriSonucu {
  patronMu(user);
  const devir = stokDevirBaglami();
  if (!devir) throw kapali();
  const secim = new Set(belgeler);
  // Eski sayımların ayrıntısı elde: sıfırladığı ürünler de yeniden hesaplanır
  arsivAyrintilariniYaz(t, arsiv.belgeler, arsiv.fark);
  const konanlar = adaylar(t, arsiv, now).filter((a) => secim.has(a.dto.belge));
  if (konanlar.length !== secim.size || konanlar.some((a) => !a.konan)) throw degisti();
  const defter = defteriOku(t);
  const { kararlar } = onarimKararlari(t, arsiv, defter);
  if (!secim.size && !kararlar.size) throw new HttpError(422, ileti('hata.geri_secim_yok'), 'geri_secim_yok');
  const kur = defteriYenidenKur(t, { belgeler: konanlar.map((a) => a.konan!), arsiv: kararlar }, now);

  const satirlar = onizlemeSatirlari(kur);
  // Adetlerin kendisi de girer: arada satılan ürünün "sonra"sı artık doğru değildir
  const parmak = createHash('sha256')
    .update(JSON.stringify([[...secim].sort((a, b) => a - b), konanlar.map((a) => a.ham), arsiv.belgeler.filter((b) => kararlar.has(b.id)), defter.belgeler.map((b) => b.panelDocId), satirlar]))
    .digest('hex')
    .slice(0, 32);

  const denemede = getSyncState<unknown>(DENEMEDE_UYGULANAN);
  if (Array.isArray(denemede) && denemede.some((id) => secim.has(id as number))) setSyncState(DENEMEDE_UYGULANAN, denemede.filter((id) => !secim.has(id as number)));
  eksiktenDus(secim);
  denemeBitisineHazirla(t, now);
  gecisiKuyrugaYaz(t, devir, { neden: 'geri_yukle', belgeler: konanlar.filter((a) => !a.konan!.egitim).map((a) => a.dto.belge), duzeltmeler: geriDuzeltmeleri(t, konanlar, kur) }, now);
  if (!stokOzetiYaz('belge', { t, now })) throw kapali();

  const kararsiz = new Set(kararsizlar(kararlar, kur.belirsizSayimlar));
  const onarilan = [...kararlar.keys()].filter((id) => !kararsiz.has(id));
  // Yedeğin adı yeter: klasörü Yönetim › Ayarlar'da yazar
  const yedek = backup.split(/[\\/]/).at(-1)!;
  const sonuc: StokGeriSonucuDTO = {
    backup: yedek,
    belgeler: konanlar.map((a) => a.dto.belge),
    onarim: onarilan.length,
    kararsiz: kararsiz.size,
    degisen: new Set(satirlar.filter((d) => d.once !== d.sonra).map((d) => d.productId)).size,
    panelDisi: urunAdlari(t, kur.panelDisi),
  };
  const kac = (tur: StokBelgeTuru) => konanlar.filter((a) => a.dto.tur === tur).length;
  fx.audit(t, {
    userId: user.id,
    action: GERI_GETIRME_EYLEMI,
    severity: 'uyari',
    entity: 'stok_belge',
    message: `${user.name} eksik stok belgelerini Asil yönetim panelinden geri getirdi: ${kac('sayim')} sayım, ${kac('mal_kabul')} mal kabul, ${kac('cikis')} stok çıkışı, ${kac('transfer')} depo transferi; ${onarilan.length} sayım onarıldı, ${sonuc.degisen} ürünün adedi değişti; yedek ${yedek}`,
    // Geri konan sayım da doğrudur: altındaki eski gün silmesi onu bozmuş sayılmaz
    data: {
      ...sonuc,
      onarilan: [...onarilan, ...konanlar.filter((a) => a.dto.tur === 'sayim').map((a) => a.dto.belge)],
      ...(kararsiz.size ? { onarilanUrunler: [...kararsiz].map((id) => [id, [...kararlar.get(id)!.sayilan.keys(), ...kur.sifirlanan.filter((x) => x.belge === id && !kararlar.get(id)!.supheli.includes(x.productId)).map((x) => x.productId)]]) } : {}),
      eklenen: kur.eklenen,
      duzeltilen: kur.duzeltilen,
    },
  });
  return { parmak, satirlar, sonuc };
}

/** Panelin arşivi; kapalıysa ve okunamazsa hiçbir şey yapılmaz */
async function arsivAl(taze: boolean): Promise<PanelArsivi> {
  const b = stokArsivBaglami();
  if (!b) throw kapali();
  const r = await paneldenArsiv(b, { taze });
  if (!r.ok) throw new HttpError(502, ileti('hata.arsiv_okunamadi'), 'arsiv_okunamadi');
  belgeGunlugunuEsitle();
  return r.arsiv;
}

/** Eksik belgeler ve onarılacak sayımlar. Kasa ya da panel devri henüz bilmiyorsa `acik` false, istek yok */
export async function eksikBelgeListesi(user: AuthUser): Promise<StokGeriListesiDTO> {
  patronMu(user);
  if (!stokArsivBaglami()) return { acik: false, belgeler: [], onarim: 0, kararsiz: 0, onarilamayan: 0 };
  const arsiv = await arsivAl(true);
  return geriAlinan(geriHatasi('GET'), (t) => {
    arsivAyrintilariniYaz(t, arsiv.belgeler, arsiv.fark);
    const belgeler = adaylar(t, arsiv, Date.now()).map((a) => a.dto);
    const defter = defteriOku(t);
    const { kararlar, kalan } = onarimKararlari(t, arsiv, defter);
    const kararsiz = kararlar.size ? kararsizlar(kararlar, new Set(sayimlariDuzelt(defter, { arsiv: kararlar }).belirsiz.map((x) => x.belge))).length : 0;
    return { acik: true, belgeler, onarim: kararlar.size - kararsiz, kararsiz, onarilamayan: kalan };
  });
}

const provaEt = <T>(user: AuthUser, belgeler: readonly number[], arsiv: PanelArsivi, oku: (t: Tx, r: GeriSonucu) => T) =>
  geriAlinan(geriHatasi('POST'), (t) => oku(t, geriGetir(t, user, belgeler, arsiv, '', new Effects(), Date.now())));

/** Seçilen belgeler geri gelirse hangi ürünün adedi kaç olur; hiçbir şey yazmaz */
export async function geriGetirmeOnizlemesi(user: AuthUser, belgeler: readonly number[]): Promise<StokGeriOnizlemeDTO> {
  patronMu(user);
  return provaEt(user, belgeler, await arsivAl(false), (t, { parmak, satirlar, sonuc }) => {
    const P = schema.products;
    const urunler = new Map(t.select({ id: P.id, name: P.name, barcode: P.barcode, sku: P.sku }).from(P).all().map((p) => [p.id, p]));
    const yerAdi = yerAdlari(t);
    const liste = satirlar
      .map(({ yer, ...d }) => {
        const p = urunler.get(d.productId);
        return { ...d, name: p?.name ?? d.productId, barcode: p?.barcode ?? null, sku: p?.sku ?? null, depo: yer === null ? null : { id: yer, name: yerAdi(yer)! } };
      })
      .sort((a, b) => Number(b.belirsiz) - Number(a.belirsiz) || a.name.localeCompare(b.name) || (a.depo?.id ?? 0) - (b.depo?.id ?? 0));
    return { parmak, degisen: sonuc.degisen, liste, onarim: sonuc.onarim, panelDisi: sonuc.panelDisi };
  });
}

function onayla(r: GeriSonucu, g: GeriGetirmeGirdisi): StokGeriSonucuDTO {
  if (r.parmak !== g.parmak) throw degisti();
  if (!g.gordum) throw conflict(ileti('hata.geri_liste_gorulmedi'), 'geri_liste_gorulmedi');
  return r.sonuc;
}

/** Yedekten önce bütün retler, yeni okunan arşivle; geri getirme aynı arşivi kullanır */
export async function geriGetirmeDenetimi(user: AuthUser, g: GeriGetirmeGirdisi): Promise<PanelArsivi> {
  patronMu(user);
  const arsiv = await arsivAl(true);
  provaEt(user, g.belgeler, arsiv, (_t, r) => onayla(r, g));
  return arsiv;
}

/**
 * Seçilen belgeleri geri koyar ve bozuk sayımları onarır (tek işlem). Doğrulanmış yedek çağıran tarafından önce alınmıştır;
 * retler ve parmak izi burada yeniden bakılır. Herhangi bir adım ya da yazdıktan sonraki denetim tutmazsa hiçbir şey değişmez
 */
export function eksikBelgeleriGeriGetir(user: AuthUser, g: GeriGetirmeGirdisi, arsiv: PanelArsivi, backup: string): StokGeriSonucuDTO {
  const fx = new Effects();
  let sonuc: StokGeriSonucuDTO;
  try {
    sonuc = tx((t) => onayla(geriGetir(t, user, g.belgeler, arsiv, backup, fx, Date.now()), g));
  } catch (e) {
    ayarOnbelleginiBirak();
    throw geriHatasi('POST')(e);
  }
  if (sonuc.belgeler.length) belgeGunlugunuEsitle();
  for (const topic of ['stock', 'sync'] as const) fx.emit({ topic, kind: 'stok.geri_getir', byUserId: user.id });
  fx.flush();
  return sonuc;
}
