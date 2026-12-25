import { createHash } from 'node:crypto';
import { inArray } from 'drizzle-orm';
import { STOK_DEVIR_SEVIYESI, type StokBelgeTuru, type StokEksikBelgeDTO, type StokGeriDurumu, type StokGeriListesiDTO, type StokGeriOnizlemeDTO, type StokGeriSatiriDTO, type StokGeriSonucuDTO } from '@shared/stok-belgesi';
import { db, schema, type Tx, tx } from '../db/client';
import type { AuthUser } from '../lib/auth';
import { Effects } from '../lib/effects';
import { sunucuHatasi } from '../lib/hata-kaydi';
import { conflict, HttpError, ileti } from '../lib/http';
import { ayarOnbelleginiBirak, getSettings, getSyncState, setSyncState, trainingMode } from '../lib/settings';
import { type ArsivBelgesi, eksikler, eksiktenDus, type PanelArsivi, paneldenArsiv } from '../sync/stok-eksik';
import { denemeBitisineHazirla, stokArsivBaglami, stokDevirBaglami, stokOzetiYaz } from '../sync/stok-belgesi';
import { geriAlinan } from './prova';
import { kasaAnina } from './stok-belge-hesap';
import { belgeOku, bilinmeyenDepolar, DENEMEDE_UYGULANAN, esle, type StokBelgesi, type UrunHaritasi, urunHaritasi } from './stok-belgesi';
import { arsivAyrintilariniYaz, arsivAyrintisi, bozanSilmeler, type GecisDuzeltmesi, gecisiKuyrugaYaz, GERI_GETIRME_EYLEMI } from './stok-devir';
import { type ArsivKarari, type ArsivSatiri, arsivKarari, type Defter } from './stok-sayim-duzelt';
import { defteriOku, defteriYenidenKur, type GeriKonanBelge, urunAdlari, type YenidenKurma } from './stok-yeniden-kur';

/**
 * Panelde olup kasada eksik kalan stok belgelerini geri getirme (docs/03-ENTEGRASYON.md §4k; yalnız patron). Kaynak panelin
 * arşividir (server/sync/stok-eksik.ts); hiçbir hareket, belge ya da bakiye silinmez, yalnız satır eklenir ve sayımların farkı
 * yeniden hesaplanır (server/services/stok-yeniden-kur.ts).
 *
 * - **Eski anlar:** belge kasada ilk uygulandığı an ve etkin anlarla, defterde o anki yerine girer. Sonraki bir sayım varsa
 *   raftaki adet yine onun saydığıdır; o sayımın bulmadığı ürün sıfırlanır ve önizlemede adıyla yazar.
 * - **Bütün ya da hiç:** ürünü ya da deposu bu kasada olmayan belge adıyla listelenir ve bekler, bir kısmı geri gelmez.
 * - **İkinci kez girmez:** kasada olan belge listelenmez. Belge gittikten sonra aynı türden belge girilmişse mal yeniden
 *   yazılmış olabilir: `ayniTur`, ekranda seçili gelmez.
 * - **Onarım:** altındaki gün sayım düzeltilmeden silinmiş sayımlar aynı işlemde panelin arşiviyle düzeltilir (`arsivKarari`:
 *   üç koşul birden tutmazsa defterin adedi kalır ve ürün listelenir). Onarılan sayım denetim kaydına yazılır, bir daha onarılmaz.
 * - **Önizleme** aynı işlevin geri alınan hâlidir; geri getirme arşivi yeniden okur, parmak izi tutmazsa hiçbir şey yapmaz.
 */

export interface GeriGetirmeGirdisi {
  belgeler: readonly number[];
  parmak?: string;
  /** "Listeyi gördüm": karar verilemeyen ürün varken şart */
  gordum?: boolean;
}

/** Hata kaydındaki yer */
const YOL = '/api/stock/geri-getir';
const URUN_LISTESI = 20;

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

/**
 * Eksik belgelerin kasada uygulandığı an. Panelde yazan an, kasada duran en yakın belgenin farkıyla çevrilir (yoksa arşiv
 * yanıtının farkıyla). Sıra panelinkidir: ayrı zamanlarda geri getirilen belgeler de öncekilerin ve sonrakilerin arasına girer
 */
function kasaAnlari(t: Tx, arsiv: PanelArsivi, now: number): Map<number, number> {
  const D = schema.stockDocsApplied;
  const kasada = new Map(t.select({ id: D.panelDocId, at: D.appliedAt }).from(D).all().map((r) => [r.id, r.at]));
  const sirali = arsiv.belgeler.filter((b) => b.durum === 'uygulandi' && Number.isFinite(panelAni(b))).sort(arsivSirasi);
  const duran = sirali.flatMap((b) => (kasada.has(b.id) ? [{ panel: panelAni(b), kasa: kasada.get(b.id)! }] : []));
  const out = new Map<number, number>();
  let onceki = -Infinity;
  sirali.forEach((b, i) => {
    const var_ = kasada.get(b.id);
    if (var_ !== undefined) {
      onceki = var_;
      return;
    }
    const an = panelAni(b);
    const yakin = duran.reduce<{ panel: number; kasa: number } | null>((x, y) => (x && Math.abs(x.panel - an) <= Math.abs(y.panel - an) ? x : y), null);
    const sonraki = sirali.slice(i + 1).find((x) => kasada.has(x.id));
    const ust = Math.min(now, sonraki ? kasada.get(sonraki.id)! - 1 : Infinity);
    onceki = Math.max(Math.min(an - (yakin ? yakin.panel - yakin.kasa : arsiv.fark), ust), onceki + 1);
    out.set(b.id, onceki);
  });
  return out;
}

/** Belgelerin kasadan gittiği anlar: stoğu boşaltan eski bitirme ve veritabanının yedekten geri yüklenmesi */
function kayipAnlari(t: Tx): { bosaltma: number; hepsi: number[]; geriGelen: Set<number> } {
  const A = schema.auditLog;
  const l = t.select({ at: A.at, action: A.action, data: A.data }).from(A).where(inArray(A.action, ['deneme.bitir', 'yedek', GERI_GETIRME_EYLEMI])).all();
  const bosaltan = l.filter((r) => r.action === 'deneme.bitir' && r.data?.finalize !== true && r.data?.stokDuzeltildi !== true).map((r) => r.at);
  const yuklenen = l.filter((r) => r.action === 'yedek' && r.data?.appliedAt != null && !r.data.hata).map((r) => r.at);
  const geri = l.flatMap((r) => (r.action === GERI_GETIRME_EYLEMI && Array.isArray(r.data?.belgeler) ? (r.data.belgeler as number[]) : []));
  return { bosaltma: Math.max(0, ...bosaltan), hepsi: [...bosaltan, ...yuklenen], geriGelen: new Set(geri) };
}

const uygulanmayanlar = (b: ArsivBelgesi) => new Set((Array.isArray(b.uygulanmayan) ? b.uygulanmayan : []).flatMap((x) => (Array.isArray(x) && typeof x[0] === 'number' ? [x[0]] : [])));

type OnayliBelge = Exclude<StokBelgesi, { durum: 'kasada' }>;
/** Arşivdeki belge, listedeki onaylı belge gibi okunur (biçimi aynıdır) */
function arsivdenOku(b: ArsivBelgesi): OnayliBelge | null {
  const r = belgeOku({ ...b, durum: 'onaylandi' }, STOK_DEVIR_SEVIYESI);
  return r.ok && r.belge.durum === 'onaylandi' && r.belge.onaylandi !== null ? r.belge : null;
}

const kodu = (s: { perakendeId: number; barkod: string | null; sku: string | null }) => s.barkod ?? s.sku ?? `#${s.perakendeId}`;

/** Geri konacak belge: satırlarının hareketleri (sayımda ayrıntısı), kasanın yazmadığı satırlar hariç */
function belgeyiKur(b: ArsivBelgesi, o: OnayliBelge, x: { h: UrunHaritasi; at: number; bosaltma: number; fark: number; denemede: boolean }): GeriKonanBelge | null {
  const yazilmayan = uygulanmayanlar(b);
  const ortak = { isaret: o.surum, egitim: x.denemede && b.egitim === true };
  const belge = { panelDocId: o.id, kind: o.tur, appliedAt: x.at, sira: x.at <= x.bosaltma ? 0 : null };
  if (o.tur === 'sayim') {
    const detail = arsivAyrintisi(b, { panelDocId: o.id, isaret: o.surum, appliedAt: x.at }, { fark: x.fark, h: x.h, defter: () => ({ hareketler: [], belgeler: [] }), bozuk: false });
    return detail && { ...ortak, belge: { ...belge, detail }, sifirlanan: new Set(o.sifirla.flatMap((s) => (yazilmayan.has(s.perakendeId) ? [] : [esle(x.h, s)!.id]))) };
  }
  const effectiveAt = kasaAnina(o.onaylandi!, panelAni(b) - x.at, x.at);
  const hareketler = o.satirlar
    .filter((s) => !yazilmayan.has(s.perakendeId))
    .flatMap((s) => {
      const m = { productId: esle(x.h, s)!.id, effectiveAt };
      if (o.tur === 'transfer') return [{ ...m, qty: -s.adet, locationId: o.depo }, { ...m, qty: s.adet, locationId: o.hedefDepo }];
      return [{ ...m, qty: o.tur === 'cikis' ? -s.adet : s.adet, locationId: o.depo }];
    });
  return { ...ortak, belge: { ...belge, detail: null }, hareketler };
}

/** Panelde bu kasanın uyguladığı, kasada olmayan bütün belgeler, eskiden yeniye; deneme ya da gerçek */
function adaylar(t: Tx, arsiv: PanelArsivi, now: number): Aday[] {
  const eksik = eksikler(t, arsiv.belgeler).sort(arsivSirasi);
  if (!eksik.length) return [];
  const D = schema.stockDocsApplied;
  const anlar = kasaAnlari(t, arsiv, now);
  const { bosaltma, hepsi, geriGelen } = kayipAnlari(t);
  const kasadaki = t.select({ id: D.panelDocId, kind: D.kind, at: D.appliedAt }).from(D).all().filter((r) => !geriGelen.has(r.id));
  const h = urunHaritasi(t);
  // Gerçek kullanım başladıysa geri gelen belge gerçek stoktur
  const denemede = getSettings().liveSince == null && trainingMode();
  return eksik.map((b): Aday => {
    const o = arsivdenOku(b);
    const at = anlar.get(b.id);
    const dto = { belge: b.id, tur: o?.tur ?? null, at: at ?? now, egitim: b.egitim === true, satir: 0, eksikUrunler: [], eksikUrun: 0, ayniTur: false };
    const bekler = (durum: StokGeriDurumu, ek: Partial<StokEksikBelgeDTO> = {}): Aday => ({ ham: b, konan: null, dto: { ...dto, durum, ...ek } });
    if (!o || at === undefined) return bekler('okunamadi');
    const yazilmayan = uygulanmayanlar(b);
    const satirlar = [...o.satirlar, ...(o.tur === 'sayim' ? o.sifirla : [])].filter((s) => !yazilmayan.has(s.perakendeId));
    const gittigi = Math.min(...hepsi.filter((x) => x >= at));
    const olcu = Number.isFinite(gittigi) ? gittigi : at;
    const ek = { satir: satirlar.length, ayniTur: kasadaki.some((r) => r.kind === o.tur && r.at > olcu) };
    if (bilinmeyenDepolar(t, o)) return bekler('depo_yok', ek);
    const yok = satirlar.filter((s) => !esle(h, s));
    if (yok.length) return bekler('urun_yok', { ...ek, eksikUrun: yok.length, eksikUrunler: yok.slice(0, URUN_LISTESI).map(kodu) });
    const konan = belgeyiKur(b, o, { h, at, bosaltma, fark: arsiv.fark, denemede });
    return konan ? { ham: b, konan, dto: { ...dto, durum: 'hazir', ...ek } } : bekler('okunamadi', ek);
  });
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
  const panelde = new Map(arsiv.belgeler.filter((b) => b.durum === 'uygulandi').map((b) => [b.id, b]));
  for (const { b, anlar } of bozuk) {
    const ham = panelde.get(b.panelDocId);
    const satirlar = ham ? arsivSatirlari(ham, h) : null;
    if (satirlar) kararlar.set(b.panelDocId, arsivKarari(b, d.hareketler, satirlar, anlar));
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

interface GeriSonucu {
  parmak: string;
  kur: YenidenKurma;
  sonuc: StokGeriSonucuDTO;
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
  const konanlar = adaylar(t, arsiv, now).filter((a) => secim.has(a.dto.belge));
  if (konanlar.length !== secim.size || konanlar.some((a) => !a.konan)) throw degisti();
  // Eski sayımların ayrıntısı elde: sıfırladığı ürünler de yeniden hesaplanır
  arsivAyrintilariniYaz(t, arsiv.belgeler, arsiv.fark);
  const defter = defteriOku(t);
  const { kararlar } = onarimKararlari(t, arsiv, defter);
  if (!secim.size && !kararlar.size) throw new HttpError(422, ileti('hata.geri_secim_yok'), 'geri_secim_yok');
  const kur = defteriYenidenKur(t, { belgeler: konanlar.map((a) => a.konan!), arsiv: kararlar }, now);

  const parmak = createHash('sha256')
    .update(JSON.stringify([[...secim].sort((a, b) => a - b), konanlar.map((a) => a.ham), arsiv.belgeler.filter((b) => kararlar.has(b.id)), defter.belgeler.map((b) => b.panelDocId)]))
    // Adedin kendisi değil değişimi: gün açıkken yapılan satış önizlemeyi geçersiz kılmaz
    .update(JSON.stringify([kur.degisimler.map((d) => [d.productId, d.yer, d.sonra - d.once, d.neden, d.belirsiz, d.rafaBak]), kur.sifirlanan]))
    .digest('hex')
    .slice(0, 32);

  const denemede = getSyncState<unknown>(DENEMEDE_UYGULANAN);
  if (Array.isArray(denemede) && denemede.some((id) => secim.has(id as number))) setSyncState(DENEMEDE_UYGULANAN, denemede.filter((id) => !secim.has(id as number)));
  eksiktenDus(secim);
  denemeBitisineHazirla(t, now);
  gecisiKuyrugaYaz(t, devir, { neden: 'geri_yukle', belgeler: konanlar.filter((a) => !a.konan!.egitim).map((a) => a.dto.belge), duzeltmeler: geriDuzeltmeleri(t, konanlar, kur) }, now);
  if (!stokOzetiYaz('belge', { t, now })) throw kapali();

  // Yedeğin adı yeter: klasörü Yönetim › Ayarlar'da yazar
  const yedek = backup.split(/[\\/]/).at(-1)!;
  const sonuc: StokGeriSonucuDTO = {
    backup: yedek,
    belgeler: konanlar.map((a) => a.dto.belge),
    onarim: kararlar.size,
    degisen: new Set(kur.degisimler.filter((d) => d.once !== d.sonra).map((d) => d.productId)).size,
    kontrol: urunAdlari(t, kur.degisimler.filter((d) => d.rafaBak).map((d) => d.productId)),
    panelDisi: urunAdlari(t, kur.panelDisi),
  };
  const kac = (tur: StokBelgeTuru) => konanlar.filter((a) => a.dto.tur === tur).length;
  fx.audit(t, {
    userId: user.id,
    action: GERI_GETIRME_EYLEMI,
    severity: 'uyari',
    entity: 'stok_belge',
    message: `${user.name} eksik stok belgelerini Asil yönetim panelinden geri getirdi: ${kac('sayim')} sayım, ${kac('mal_kabul')} mal kabul, ${kac('cikis')} stok çıkışı, ${kac('transfer')} depo transferi; ${kararlar.size} sayım onarıldı, ${sonuc.degisen} ürünün adedi değişti; yedek ${yedek}`,
    // Geri konan sayım da doğrudur: altındaki eski gün silmesi onu bozmuş sayılmaz
    data: { ...sonuc, onarilan: [...kararlar.keys(), ...konanlar.filter((a) => a.dto.tur === 'sayim').map((a) => a.dto.belge)], eklenen: kur.eklenen, duzeltilen: kur.duzeltilen },
  });
  return { parmak, kur, sonuc };
}

const listeGorulmeli = (kur: YenidenKurma) => kur.degisimler.some((d) => d.belirsiz);

/** Panelin arşivi; kapalıysa ve okunamazsa hiçbir şey yapılmaz */
async function arsivAl(taze: boolean): Promise<PanelArsivi> {
  const b = stokArsivBaglami();
  if (!b) throw kapali();
  const r = await paneldenArsiv(b, { taze });
  if (!r.ok) throw new HttpError(502, ileti('hata.arsiv_okunamadi'), 'arsiv_okunamadi');
  return r.arsiv;
}

/** Eksik belgeler ve onarılacak sayımlar. Kasa ya da panel devri henüz bilmiyorsa `acik` false, istek yok */
export async function eksikBelgeListesi(user: AuthUser): Promise<StokGeriListesiDTO> {
  patronMu(user);
  if (!stokArsivBaglami()) return { acik: false, belgeler: [], onarim: 0, onarilamayan: 0 };
  const arsiv = await arsivAl(true);
  return geriAlinan(geriHatasi('GET'), (t) => {
    const belgeler = adaylar(t, arsiv, Date.now()).map((a) => a.dto);
    const { kararlar, kalan } = onarimKararlari(t, arsiv, defteriOku(t));
    return { acik: true, belgeler, onarim: kararlar.size, onarilamayan: kalan };
  });
}

const provaEt = (user: AuthUser, belgeler: readonly number[], arsiv: PanelArsivi) => geriAlinan(geriHatasi('POST'), (t) => geriGetir(t, user, belgeler, arsiv, '', new Effects(), Date.now()));

/** Seçilen belgeler geri gelirse hangi ürünün adedi kaç olur; hiçbir şey yazmaz */
export async function geriGetirmeOnizlemesi(user: AuthUser, belgeler: readonly number[]): Promise<StokGeriOnizlemeDTO> {
  patronMu(user);
  const { parmak, kur, sonuc } = provaEt(user, belgeler, await arsivAl(false));
  const P = schema.products;
  const urunler = new Map(db.select({ id: P.id, name: P.name, barcode: P.barcode, sku: P.sku }).from(P).all().map((p) => [p.id, p]));
  const L = schema.stockLocations;
  const depolar = new Map(db.select({ id: L.id, name: L.name }).from(L).all().map((d) => [d.id, d.name]));
  const yerAdi = (yer: number) => depolar.get(yer) ?? `#${yer}`;
  const onem = (d: StokGeriSatiriDTO) => (d.belirsiz ? 0 : d.rafaBak ? 1 : 2);
  const liste = kur.degisimler
    .map((d): StokGeriSatiriDTO => {
      const p = urunler.get(d.productId);
      return {
        productId: d.productId,
        name: p?.name ?? d.productId,
        barcode: p?.barcode ?? null,
        sku: p?.sku ?? null,
        depo: d.yer === null ? null : { id: d.yer, name: yerAdi(d.yer) },
        once: d.once,
        sonra: d.sonra,
        neden: d.neden === 'satis' ? 'belge' : d.neden,
        belirsiz: d.belirsiz,
        rafaBak: d.rafaBak,
      };
    })
    .sort((a, b) => onem(a) - onem(b) || a.name.localeCompare(b.name) || (a.depo?.id ?? 0) - (b.depo?.id ?? 0));
  const sifirlanan = kur.sifirlanan
    .map((x) => ({ name: urunler.get(x.productId)?.name ?? x.productId, depo: x.yer === null ? null : yerAdi(x.yer), adet: x.adet, belge: x.belge }))
    .sort((a, b) => a.name.localeCompare(b.name) || a.belge - b.belge);
  return { parmak, degisen: sonuc.degisen, liste, sifirlanan, listeGorulmeli: listeGorulmeli(kur), onarim: sonuc.onarim, panelDisi: sonuc.panelDisi };
}

function onayla(r: GeriSonucu, g: GeriGetirmeGirdisi): StokGeriSonucuDTO {
  if (r.parmak !== g.parmak) throw degisti();
  if (listeGorulmeli(r.kur) && !g.gordum) throw conflict(ileti('hata.geri_liste_gorulmedi'), 'geri_liste_gorulmedi');
  return r.sonuc;
}

/** Yedekten önce bütün retler, yeni okunan arşivle; geri getirme aynı arşivi kullanır */
export async function geriGetirmeDenetimi(user: AuthUser, g: GeriGetirmeGirdisi): Promise<PanelArsivi> {
  patronMu(user);
  const arsiv = await arsivAl(true);
  onayla(provaEt(user, g.belgeler, arsiv), g);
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
  for (const topic of ['stock', 'sync'] as const) fx.emit({ topic, kind: 'stok.geri_getir', byUserId: user.id });
  fx.flush();
  return sonuc;
}
