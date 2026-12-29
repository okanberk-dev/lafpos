import { and, asc, eq, inArray, isNotNull, isNull, lt, or, sql } from 'drizzle-orm';
import { STOK_DEVIR_SEVIYESI, type StokDevirDurumuDTO, type StokUygulanmamaNedeni } from '@shared/stok-belgesi';
import { businessDate } from '@shared/time';
import { schema, type Tx } from '../db/client';
import type { StokSayimAyrintisi } from '../db/schema';
import { ulidAni } from '../lib/ids';
import { beklenenAdetler, belgeleriSirala, type Defter } from './stok-sayim-duzelt';
import { kasaAnina } from './stok-belge-hesap';
import { saatDonemleri } from './stok-saati';
import { belgeOku, type BildirimKaydi, esle, GERI_GETIRME_EYLEMI, kapsamUrunleri, sifirlamaDisi, STOK_BELGE_HEDEF, subeninKaydi, tekrarAnahtari, uygulandiBildirildi, type UrunHaritasi, urunHaritasi } from './stok-belgesi';

/**
 * Denemenin devri (sözleşme docs/03-ENTEGRASYON.md §4l "Denemenin devri"): deneme bitince yalnız deneme satışları silinir,
 * denemede yapılan sayımlar ve öbür stok belgeleri gerçek stok olarak kalır. Burada istek atmayan kısım: panele giden `gecis`
 * mesajının giden kutusuna yazılması ve eski sayımların ayrıntısının panelin arşivinden kurulması. İstekler ve gönderim
 * server/sync/stok-devir.ts'te. Yazanlar: denemenin sayımları koruyarak bitmesi ve deneme gününün silinmesi, satışların
 * silindiği işlemde (server/services/deneme-stoklu.ts, server/services/deneme.ts).
 *
 * - **Kendi hedefi** (`lafmaliyet-stok-gecis`): önceki sürüm bu hedefi okumaz ve kapatmaz, mesaj o sürüm çalışırken bekler.
 * - **Bölme:** en çok 500 belge, 20.000 düzeltme ve 1 MB; fazlası ayrı mesaj, hepsinde aynı `an`, her birinde ayrı `anahtar`.
 *   `uygulandi` bildirimi panele ulaşmamış belgeler, ardından düzeltmeleri, öbürlerinden önce yazılır: ilk parçaya girer.
 * - **An:** panel saatiyle; kuyruktaki önceki mesajın anından hep sonra (panel bir ürünün düzeltmesinde anı yeni olanı tutar).
 *   Kasanın saati ileriyken yazılan an panelde reddedilir; gitmemiş mesajlara yenisi verilir (`gecisAnlariniDuzelt`).
 * - **Şube:** mesaj yazıldığı şubenindir. Kasanın şubesi değişince eski şubeninki ne gider ne yenisini bekletir, kutuda durur.
 */

/** Giden kutusunun hedefi (göç yok: `target` metin sütunu) */
export const STOK_DEVIR_HEDEF = 'lafmaliyet-stok-gecis' as const;
const GECIS_TURU = 'gecis' as const;

/** Bir mesajın sınırları (sözleşme). Boy zarfla birlikte panelin 1 MB'ının altında kalır */
export const GECIS_SINIRI = { belge: 500, duzeltme: 20_000, bayt: 1_000_000 };
/** Gönderilmiş ve sorunsuz mesajlar bu kadar kalır */
const SAKLA_MS = 90 * 86400_000;

export type GecisNedeni = 'deneme_bitti' | 'gun_silindi' | 'geri_yukle';
/** `[belge, uygulama anı (ISO, panel saati), [[perakendeId, neden]]]` */
export type GecisBelgesi = [number, string, [number, StokUygulanmamaNedeni][]];
/** `[belge, perakendeId, beklenen, fark]`: satırın yeni değerleri */
export type GecisDuzeltmesi = [number, number, number, number];

export interface GecisGovdesi extends Record<string, unknown> {
  v: typeof STOK_DEVIR_SEVIYESI;
  sube: string;
  kasa: string;
  anahtar: string;
  an: string;
  neden: GecisNedeni;
  belgeler: GecisBelgesi[];
  duzeltmeler: GecisDuzeltmesi[];
}

/** Panelin işlemediği belgeler (200 yanıtının `yok` ve `baskaKasa`'sı) */
export interface GecisSorunu {
  yok: number[];
  baskaKasa: number[];
}

export interface GecisKaydi {
  yol: typeof GECIS_TURU;
  govde: GecisGovdesi;
  ozet: {
    parca: number;
    parcaSayisi: number;
    /** Yeniden denenen mesajın önceki yanıtındaki sorun: yanıt gelene dek ekranda kalır */
    sorun?: GecisSorunu;
  };
}

export function gecisKaydiMi(p: unknown): p is GecisKaydi {
  const k = p as Partial<GecisKaydi> | null;
  return !!k && k.yol === GECIS_TURU && !!k.govde && typeof k.govde.anahtar === 'string' && Array.isArray(k.govde.belgeler) && Array.isArray(k.govde.duzeltmeler);
}

const O = schema.outbox;
const D = schema.stockDocsApplied;

/** Kutudaki `gecis` kayıtları, yazıldıkları sırayla */
const kayitlar = (t: Tx) => t.select().from(O).where(eq(O.target, STOK_DEVIR_HEDEF)).orderBy(asc(O.id)).all();

/** Belgelerin ve düzeltmelerin mesajlara bölünmesi, verilen sırayla */
export function gecisiBol(belgeler: readonly GecisBelgesi[], duzeltmeler: readonly GecisDuzeltmesi[], ilkBelge = belgeler.length, ilkDuzeltme = 0): Pick<GecisGovdesi, 'belgeler' | 'duzeltmeler'>[] {
  const yeni = (): Pick<GecisGovdesi, 'belgeler' | 'duzeltmeler'> => ({ belgeler: [], duzeltmeler: [] });
  const parcalar = [yeni()];
  // Zarf: ortak alanlar (şube adı dahil) için geniş pay
  const ZARF = 1024;
  let boy = ZARF;
  const ekle = <K extends 'belgeler' | 'duzeltmeler'>(ad: K, x: GecisGovdesi[K][number], sinir: number) => {
    const n = JSON.stringify(x).length + 1;
    let p = parcalar.at(-1)!;
    if (p[ad].length >= sinir || (boy + n > GECIS_SINIRI.bayt && boy > ZARF)) {
      parcalar.push((p = yeni()));
      boy = ZARF;
    }
    (p[ad] as unknown[]).push(x);
    boy += n;
  };
  for (const x of belgeler.slice(0, ilkBelge)) ekle('belgeler', x, GECIS_SINIRI.belge);
  for (const x of duzeltmeler.slice(0, ilkDuzeltme)) ekle('duzeltmeler', x, GECIS_SINIRI.duzeltme);
  for (const x of belgeler.slice(ilkBelge)) ekle('belgeler', x, GECIS_SINIRI.belge);
  for (const x of duzeltmeler.slice(ilkDuzeltme)) ekle('duzeltmeler', x, GECIS_SINIRI.duzeltme);
  return parcalar;
}

export interface GecisGirdisi {
  neden: GecisNedeni;
  /** Gerçek stok olan belgelerin kimlikleri (`gun_silindi`'de gitmez: gün silmek hiçbir belgeyi gerçek yapmaz) */
  belgeler: readonly number[];
  /** Düzeltilen sayım satırları; sayım olmayan ya da bu kasada uygulanmamış belgeninki yazılmaz (panel mesajı bütünüyle reddeder) */
  duzeltmeler: readonly GecisDuzeltmesi[];
}

/**
 * Devri giden kutusuna yazar, değişikliği yapan işlemin içinde. `fark`: panel − kasa saat farkı. Dönen: yazılan mesaj sayısı.
 * `deneme_bitti` boşken de bir mesaj yazar: panel onunla bu kasanın uygulanmamış deneme sayımlarını geri verir
 */
export function gecisiKuyrugaYaz(t: Tx, g: { sube: string; kasa: string; fark: number }, girdi: GecisGirdisi, now: number): number {
  const uygulanan = new Map(
    t
      .select({ id: D.panelDocId, kind: D.kind, appliedAt: D.appliedAt, reportedAt: D.reportedAt })
      .from(D)
      .all()
      .map((r) => [r.id, r]),
  );
  const kutu = t.select({ key: O.dedupeKey, payload: O.payload }).from(O).where(and(eq(O.target, STOK_BELGE_HEDEF), eq(O.kind, 'uygulandi'))).all();
  const bildirim = new Map(kutu.map((r) => [r.key, r.payload as BildirimKaydi | null]));
  const ulasmamis = (id: number) => uygulanan.get(id)?.reportedAt == null;
  const kiyas = (a: number, b: number) => Number(ulasmamis(b)) - Number(ulasmamis(a));

  const ids = girdi.neden === 'gun_silindi' ? [] : [...new Set(girdi.belgeler)].filter((id) => uygulanan.has(id));
  ids.sort((a, b) => kiyas(a, b) || uygulanan.get(a)!.appliedAt - uygulanan.get(b)!.appliedAt || a - b);
  const belgeler = ids.map((id): GecisBelgesi => {
    const uygulanmayan = ulasmamis(id) ? bildirim.get(`uygulandi:${id}`)?.govde?.uygulanmayan : null;
    return [id, new Date(uygulanan.get(id)!.appliedAt + g.fark).toISOString(), Array.isArray(uygulanmayan) ? (uygulanmayan as [number, StokUygulanmamaNedeni][]) : []];
  });
  const duzeltmeler = girdi.duzeltmeler.filter((d) => uygulanan.get(d[0])?.kind === 'sayim').sort((a, b) => kiyas(a[0], b[0]) || a[0] - b[0] || a[1] - b[1]);
  if (!belgeler.length && !duzeltmeler.length && girdi.neden !== 'deneme_bitti') return 0;

  const onceki = kayitlar(t).reduce((n, r) => Math.max(n, gecisKaydiMi(r.payload) ? Date.parse(r.payload.govde.an) || 0 : 0), 0);
  const an = new Date(Math.max(now + g.fark, onceki + 1)).toISOString();
  const parcalar = gecisiBol(belgeler, duzeltmeler, ids.filter(ulasmamis).length, duzeltmeler.filter((d) => ulasmamis(d[0])).length);
  parcalar.forEach((p, i) => {
    const anahtar = tekrarAnahtari();
    const kayit: GecisKaydi = { yol: GECIS_TURU, govde: { v: STOK_DEVIR_SEVIYESI, sube: g.sube, kasa: g.kasa, anahtar, an, neden: girdi.neden, ...p }, ozet: { parca: i + 1, parcaSayisi: parcalar.length } };
    t.insert(O).values({ target: STOK_DEVIR_HEDEF, kind: GECIS_TURU, dedupeKey: `${GECIS_TURU}:${anahtar}`, payload: kayit, createdAt: now, nextAttemptAt: now }).run();
  });
  // Saklama süresini geçen gönderilmiş mesajlar; panelin işlemediği belge taşıyan kalır
  t.delete(O).where(and(eq(O.target, STOK_DEVIR_HEDEF), isNotNull(O.sentAt), isNull(O.response), lt(O.createdAt, now - SAKLA_MS))).run();
  return parcalar.length;
}

/** Panelin saatinden bu kadar ileri an kabul edilir (sözleşme) */
const AN_ILERI_PAYI_MS = 10 * 60_000;

/**
 * Panel sıradaki mesajın anını ileri buldu: kasanın saati ileriyken yazılmıştır. Gitmemiş mesajlardan anı böyle ileri
 * olanların hepsi, sıraları bozulmadan, yeni an ve yeni anahtar alır: bir devrin parçaları aynı anı paylaşmayı sürdürür,
 * ilki panelin şimdiki saatini alır, hepsi panelin kabul ettiklerinden sonradır. `panelSimdi`: yeni ölçülmüş panel saati.
 * Reddedilen an panelin saatinden ileri değilse hiçbir şey değişmez (false)
 */
export function gecisAnlariniDuzelt(t: Tx, reddedilen: string, panelSimdi: number, now: number): boolean {
  const an = Date.parse(reddedilen);
  if (!(an > panelSimdi)) return false;
  const esik = Math.min(an, panelSimdi + AN_ILERI_PAYI_MS);
  let son = panelSimdi - 1;
  const ileri: { id: number; kayit: GecisKaydi; an: number }[] = [];
  for (const r of kayitlar(t)) {
    if (!gecisKaydiMi(r.payload)) continue;
    const kendi = Date.parse(r.payload.govde.an);
    if (r.sentAt == null && kendi >= esik) ileri.push({ id: r.id, kayit: r.payload, an: kendi });
    else if (kendi > son) son = kendi;
  }
  const yeni = new Map<number, string>();
  for (const { id, kayit, an: eski } of ileri) {
    if (!yeni.has(eski)) yeni.set(eski, new Date(++son).toISOString());
    const anahtar = tekrarAnahtari();
    const payload: GecisKaydi = { ...kayit, govde: { ...kayit.govde, anahtar, an: yeni.get(eski)! } };
    t.update(O).set({ payload, dedupeKey: `${GECIS_TURU}:${anahtar}`, nextAttemptAt: now }).where(eq(O.id, id)).run();
  }
  return true;
}

/** Şubenin sıradaki mesajı: gönderilmemişlerin en eskisi (vakti gelmemiş ya da reddedilmiş olsa da sonrakiler onu bekler) */
export const siradakiGecis = (t: Tx, sube: string | null) =>
  t.select().from(O).where(and(eq(O.target, STOK_DEVIR_HEDEF), isNull(O.sentAt), subeninKaydi(sube))).orderBy(asc(O.id)).limit(1).get() ?? null;

const uygulandiBekliyor = (sube: string | null) => and(eq(O.target, STOK_BELGE_HEDEF), eq(O.kind, 'uygulandi'), isNull(O.sentAt), isNull(O.response), subeninKaydi(sube));

/** Gönderilmeyi bekleyen `uygulandi` var mı (reddedilen ve düşürülen sayılmaz: onları `gecis` taşır) */
export const uygulandiKuyrukta = (t: Tx, sube: string | null) => !!t.select({ id: O.id }).from(O).where(uygulandiBekliyor(sube)).limit(1).get();

/**
 * Mesaj kabul edildi: taşıdığı belgeler panelde uygulanmıştır, bildirilmiş sayılır ve reddedilmiş ya da düşürülmüş
 * `uygulandi` kayıtları kapanır. Panelin işlemediği belgeler (`sorun`) olduğu gibi kalır
 */
export function gecisBildirildi(t: Tx, govde: GecisGovdesi, sorun: GecisSorunu, now: number): void {
  const kalan = new Set([...sorun.yok, ...sorun.baskaKasa]);
  for (const [id] of govde.belgeler) {
    if (kalan.has(id)) continue;
    uygulandiBildirildi(t, id, now);
    t.update(O).set({ sentAt: now, lastError: null, response: null }).where(and(eq(O.target, STOK_BELGE_HEDEF), eq(O.dedupeKey, `uygulandi:${id}`), isNull(O.sentAt))).run();
  }
}

/** Kasanın şubesi değişti: panele gitmemiş mesaj ve `uygulandi` bildirimlerinden yeni şubenin olmayanlar, eski şubeleriyle */
export function oncekiSubeninKayitlari(t: Tx, sube: string): { sayi: number; subeler: string[] } {
  const l = t
    .select({ sube: sql<string | null>`json_extract(${O.payload}, '$.govde.sube')` })
    .from(O)
    .where(and(or(eq(O.target, STOK_DEVIR_HEDEF), and(eq(O.target, STOK_BELGE_HEDEF), eq(O.kind, 'uygulandi'), isNull(O.response))), isNull(O.sentAt)))
    .all()
    .flatMap((r) => (r.sube !== null && r.sube !== sube ? [r.sube] : []));
  return { sayi: l.length, subeler: [...new Set(l)].sort() };
}

const sayilar = (x: unknown): number[] => (Array.isArray(x) ? x.filter((n): n is number => typeof n === 'number' && Number.isInteger(n) && n > 0) : []);
export const sorunOku = (x: { yok?: unknown; baskaKasa?: unknown } | null | undefined): GecisSorunu => ({ yok: sayilar(x?.yok), baskaKasa: sayilar(x?.baskaKasa) });
export const sorunVar = (s: GecisSorunu) => s.yok.length + s.baskaKasa.length > 0;

/**
 * "Panelden belgeleri al": sıradaki mesaj beklemeden yeniden denenir (önündeki `uygulandi` bildirimleri de); panelin çok istek
 * dediği kayıt (`hizMetni`) kendi süresini bekler. Panelin işlemediği belgeler, düzeltmeleriyle ve aynı `an` ile, `geri_yukle`
 * olarak yeniden sorulur: belge bu arada panelde onaylandıysa ya da öbür kasadan bırakıldıysa gerçek stok olur
 */
export function gecisleriYenidenDene(t: Tx, sube: string | null, hizMetni: string, now: number): void {
  for (const r of kayitlar(t)) {
    const sorun = r.sentAt == null ? null : sorunOku(r.response);
    if (!sorun || !sorunVar(sorun) || !gecisKaydiMi(r.payload) || !buSubenin(r.payload, sube)) continue;
    const kalan = new Set([...sorun.yok, ...sorun.baskaKasa]);
    const { govde, ozet } = r.payload;
    const anahtar = tekrarAnahtari();
    const kayit: GecisKaydi = {
      yol: GECIS_TURU,
      govde: { ...govde, anahtar, neden: govde.neden === 'deneme_bitti' ? 'geri_yukle' : govde.neden, belgeler: govde.belgeler.filter((b) => kalan.has(b[0])), duzeltmeler: govde.duzeltmeler.filter((d) => kalan.has(d[0])) },
      ozet: { ...ozet, sorun },
    };
    t.update(O).set({ payload: kayit, dedupeKey: `${GECIS_TURU}:${anahtar}`, sentAt: null, response: null, lastError: null, attempts: 0, nextAttemptAt: now }).where(eq(O.id, r.id)).run();
  }
  if (!siradakiGecis(t, sube)) return;
  t.update(O)
    .set({ nextAttemptAt: now })
    .where(and(or(and(eq(O.target, STOK_DEVIR_HEDEF), isNull(O.sentAt), subeninKaydi(sube)), uygulandiBekliyor(sube)), sql`${O.nextAttemptAt} > ${now}`, sql`${O.lastError} is not ${hizMetni}`))
    .run();
}

const buSubenin = (k: GecisKaydi, sube: string | null) => sube === null || k.govde.sube === sube;

/** Yönetim › Stok'un kartı: bekleyen mesaj ya da işlenmeyen belge yoksa null. Eski şubenin gitmemiş mesajları ayrıca (`oncekiSube`) */
export function devirDurumu(t: Tx, sube: string | null): StokDevirDurumuDTO | null {
  const hepsi = kayitlar(t);
  const eski = hepsi.flatMap((r) => (r.sentAt == null && gecisKaydiMi(r.payload) && !buSubenin(r.payload, sube) ? [r.payload.govde.sube] : []));
  const l = hepsi.filter((r) => !gecisKaydiMi(r.payload) || buSubenin(r.payload, sube));
  const bekleyen = l.filter((r) => r.sentAt == null);
  const yok = new Set<number>();
  const baskaKasa = new Set<number>();
  for (const r of l) {
    const s = r.sentAt == null ? (gecisKaydiMi(r.payload) ? r.payload.ozet.sorun : null) : sorunOku(r.response);
    s?.yok.forEach((x) => yok.add(x));
    s?.baskaKasa.forEach((x) => baskaKasa.add(x));
  }
  if (!bekleyen.length && !yok.size && !baskaKasa.size && !eski.length) return null;
  // Sıradaki mesajın önünde bekleyen `uygulandi` varsa onun hatası: mesaj onu bekliyor
  const onundeki = bekleyen.length ? t.select({ hata: O.lastError }).from(O).where(uygulandiBekliyor(sube)).orderBy(asc(O.id)).limit(1).get()?.hata : null;
  const sirali = (s: Set<number>) => [...s].sort((a, b) => a - b);
  return {
    bekleyen: bekleyen.length,
    hata: onundeki ?? bekleyen[0]?.lastError ?? null,
    reddedildi: bekleyen[0]?.response?.reddedildi === true,
    yok: sirali(yok),
    baskaKasa: sirali(baskaKasa),
    ...(bekleyen[0]?.response?.yanlisSube === true ? { yanlisSube: true as const } : {}),
    ...(eski.length ? { oncekiSube: { sayi: eski.length, subeler: [...new Set(eski)].sort() } } : {}),
  };
}

// ─── Eski sayımların ayrıntısı (panelin arşivi) ─────────────────────────────

/** Ayrıntısı saklanmamış, uygulanmış sayımlar (eski sürümün uyguladıkları) */
export const ayrintisizSayimlar = (t: Tx): number[] =>
  t
    .select({ id: D.panelDocId })
    .from(D)
    .where(and(eq(D.kind, 'sayim'), isNull(D.detail)))
    .orderBy(asc(D.panelDocId))
    .all()
    .map((r) => r.id);

/** Defter, belgelerin ayrıntısı okunmadan */
function defteriOku(t: Tx): Defter {
  const belgeler = t.select({ panelDocId: D.panelDocId, kind: D.kind, appliedAt: D.appliedAt, sira: D.sira }).from(D).all();
  return { hareketler: t.select().from(schema.stockMoves).all(), belgeler: belgeler.map((b) => ({ ...b, detail: null })), saatler: saatDonemleri(t) };
}

interface Silme {
  at: number;
  /** Silinen en eski günün tarihi ve açıldığı an; bilinmiyorsa null */
  tarih: string | null;
  acildi: number | null;
}

/**
 * Denetim kaydından, stoğu düzeltmeden silinen günler: `day.delete` ya da geçişi tamamlama. Satışı ve iadesi olmayan gün
 * hiçbir hareket götürmez, null. Sayıları yazmayan kayıt günü bilinmeyen silmedir
 */
function silmeOku(r: { at: number; action: string; data: Record<string, unknown> | null }): Silme | null {
  const gecis = r.action === 'deneme.bitir';
  if ((!gecis && r.action !== 'day.delete') || (gecis && r.data?.finalize !== true) || r.data?.stokDuzeltildi === true) return null;
  const sayi = (gecis ? r.data?.purged : r.data?.counts) as Record<string, unknown> | null | undefined;
  if (sayi?.orders === 0 && !sayi.returns) return null;
  const tarih = gecis ? sayi?.from : r.data?.date;
  return { at: r.at, tarih: typeof tarih === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(tarih) ? tarih : null, acildi: gecis ? null : ulidAni(r.data?.dayId) };
}

/**
 * Belgeden önce yazılmış bir hareket silinmiş mi. Hareket numarası yeniden kullanılmaz: belgenin sırasına kadar hiçbir numara
 * eksik değilse altından bir şey silinmemiştir. Eksikse hangi silmeden kaldığı bilinmez
 */
function numarasiEksikler(d: Defter): (belge: number) => boolean {
  const siralar = new Map(belgeleriSirala(d).map((b) => [b.panelDocId, b.sira]));
  return (belge) => {
    const sira = siralar.get(belge);
    return sira === undefined || d.hareketler.reduce((n, m) => n + Number(m.id <= sira), 0) < sira;
  };
}

/**
 * Bir sayımın altındaki günün, sayım düzeltilmeden silindiği anlar (`day.delete` ya da geçişi tamamlama): böyle bir sayımın
 * beklenen adedi defterden okunmaz. Sayımları düzelten silmenin kaydında `stokDuzeltildi` yazar. Satışı olmayan günün,
 * sayımdan sonra açılan günün ve satışlarının hepsi sayımdan sonra olan günün silinmesi sayımı bozmaz; sonradan onarılan
 * sayımın onarımdan önceki silmeleri de sayılmaz (`onarilan`)
 */
export function bozanSilmeler(t: Tx): (b: { panelDocId: number; appliedAt: number }) => number[] {
  const A = schema.auditLog;
  const kayitlar = t
    .select({ at: A.at, action: A.action, data: A.data })
    .from(A)
    .where(inArray(A.action, ['day.delete', 'deneme.bitir', GERI_GETIRME_EYLEMI]))
    .all();
  const silmeler = kayitlar.flatMap((r) => silmeOku(r) ?? []);
  const altiEksik = silmeler.length ? numarasiEksikler(defteriOku(t)) : () => false;
  const onarim = new Map<number, number>();
  for (const r of kayitlar) if (r.action === GERI_GETIRME_EYLEMI) for (const id of sayilar(r.data?.onarilan)) onarim.set(id, Math.max(onarim.get(id) ?? 0, r.at));
  return (b) => {
    if (!altiEksik(b.panelDocId)) return [];
    const gun = businessDate(b.appliedAt);
    const sonra = (x: Silme) => (x.tarih !== null && x.tarih > gun) || (x.acildi !== null && x.acildi > b.appliedAt);
    return silmeler.flatMap((x) => (x.at > b.appliedAt && x.at > (onarim.get(b.panelDocId) ?? 0) && !sonra(x) ? [x.at] : []));
  };
}

/**
 * Arşivdeki sayımın ayrıntısı (`kaynak: 'panel'`): ürünler bugünkü katalogla bağlanır, sayım günkü eşlemenin kanıtı değildir.
 * Anlar kasa saatine, belgenin uygulandığı anın farkıyla çevrilir (panelde yazan uygulama anı − kasadaki); o an yoksa yanıtın
 * farkıyla. Okunamayan belge, sayım olmayan ve kasanın uyguladığından sonra yeniden onaylanmış sürüm null
 */
export function arsivAyrintisi(
  ham: unknown,
  b: { panelDocId: number; isaret: number; appliedAt: number },
  o: { fark: number; h: UrunHaritasi; defter: () => Defter; bozuk: boolean },
): StokSayimAyrintisi | null {
  const x = (ham && typeof ham === 'object' && !Array.isArray(ham) ? ham : {}) as Record<string, unknown>;
  const r = belgeOku({ ...x, durum: 'onaylandi' }, STOK_DEVIR_SEVIYESI);
  if (!r.ok || r.belge.tur !== 'sayim' || r.belge.durum !== 'onaylandi') return null;
  const s = r.belge;
  if (x.durum === 'onaylandi' && s.surum !== b.isaret) return null;
  const panelAni = x.durum === 'uygulandi' && typeof x.uygulandi === 'string' ? Date.parse(x.uygulandi) : NaN;
  const fark = Number.isFinite(panelAni) ? panelAni - b.appliedAt : o.fark;
  const an = (ms: number) => kasaAnina(ms, fark, b.appliedAt);

  const kodlar = new Map([...s.satirlar, ...s.sifirla].map((k) => [k.perakendeId, k]));
  const urunu = (perakendeId: number, barkod: string | null = null, sku: string | null = null) => esle(o.h, kodlar.get(perakendeId) ?? { perakendeId, barkod, sku })?.id ?? null;
  const kimlik = (k: unknown): k is number => typeof k === 'number' && Number.isInteger(k) && k > 0;
  const kod = (k: unknown): string | null => (typeof k === 'string' ? k : null);
  const uygulanmayan = (Array.isArray(x.uygulanmayan) ? x.uygulanmayan : []).flatMap((k): [number, string | null][] => (Array.isArray(k) && kimlik(k[0]) ? [[k[0], urunu(k[0])]] : []));
  const uygulanmadi = new Set(uygulanmayan.map((k) => k[0]));
  const redTam = Array.isArray(x.reddedilen) && x.reddedilen.every((k) => Array.isArray(k) && kimlik(k[0]) && Number.isInteger(k[3]));
  const reddedilen: StokSayimAyrintisi['reddedilen'] = redTam ? (x.reddedilen as unknown[][]).map((k) => [k[0] as number, urunu(k[0] as number, kod(k[1]), kod(k[2])), k[3] as number, null]) : null;
  const satirlar = s.satirlar.filter((k) => !uygulanmadi.has(k.perakendeId)).map((k): StokSayimAyrintisi['satirlar'][number] => [k.perakendeId, urunu(k.perakendeId), k.sayilan, an(k.ilk)]);
  const bitti = an(s.bitti);

  let disarida: string[] = [];
  if (s.sayilmayanlar === 'sifirla') {
    const d = o.defter();
    const ref = String(b.panelDocId);
    const hareketli = d.hareketler.filter((m) => m.ref === ref && (m.type === 'sayim' || m.type === 'acilis')).map((m) => m.productId);
    const belgede = new Set([...hareketli, ...satirlar.map((k) => k[1]), ...(reddedilen ?? []).map((k) => k[1]), ...uygulanmayan.map((k) => k[1])]);
    disarida = sifirlamaDisi(o.h, s, belgede, o.bozuk ? new Map() : beklenenAdetler(d, b.panelDocId, s.depo, bitti));
  }
  return { kaynak: 'panel', yer: s.depo, bitti, acilis: s.acilis, kapsam: s.kapsam, kapsamUrunler: kapsamUrunleri(o.h, s), sayilmayanlar: s.sayilmayanlar, satirlar, reddedilen, uygulanmayan, disarida };
}

/**
 * Arşiv sayfasındaki belgelerden, ayrıntısı boş sayımların ayrıntısını yazar; hareket, bakiye ve belgenin kendisi değişmez,
 * kasanın yazdığı ayrıntının üstüne yazılmaz. Dönen: ayrıntısı yazılan belgeler
 */
export function arsivAyrintilariniYaz(t: Tx, belgeler: readonly unknown[], fark: number): number[] {
  const bos = new Map(
    t
      .select({ panelDocId: D.panelDocId, isaret: D.isaret, appliedAt: D.appliedAt })
      .from(D)
      .where(and(eq(D.kind, 'sayim'), isNull(D.detail)))
      .all()
      .map((r) => [r.panelDocId, r]),
  );
  let h: UrunHaritasi | null = null;
  let defter: Defter | null = null;
  let bozan: ReturnType<typeof bozanSilmeler> | null = null;
  const yazilan: number[] = [];
  for (const ham of belgeler) {
    const b = bos.get((ham as { id?: unknown } | null)?.id as number);
    if (!b) continue;
    const detail = arsivAyrintisi(ham, b, { fark, h: (h ??= urunHaritasi(t)), defter: () => (defter ??= defteriOku(t)), bozuk: (bozan ??= bozanSilmeler(t))(b).length > 0 });
    if (!detail) continue;
    t.update(D).set({ detail }).where(eq(D.panelDocId, b.panelDocId)).run();
    bos.delete(b.panelDocId);
    yazilan.push(b.panelDocId);
  }
  return yazilan;
}
