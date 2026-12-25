import { createHash } from 'node:crypto';
import { eq } from 'drizzle-orm';
import { STOK_DEVIR_SEVIYESI, type StokBelgeTuru, type StokEksikBelgeDTO, type StokGeriDurumu, type StokGeriListesiDTO, type StokGeriOnerisi, type StokGeriOnizlemeDTO, type StokGeriSatiriDTO, type StokGeriSonucuDTO, type StokGeriUyarisi, type StokGeriUyariTuru } from '@shared/stok-belgesi';
import { db, schema, type Tx, tx } from '../db/client';
import type { AuthUser } from '../lib/auth';
import { Effects } from '../lib/effects';
import { sunucuHatasi } from '../lib/hata-kaydi';
import { conflict, HttpError, ileti } from '../lib/http';
import { ayarOnbelleginiBirak, getSettings, getSyncState, setSyncState, trainingMode } from '../lib/settings';
import { type ArsivBelgesi, eksikler, eksiktenDus, type PanelArsivi, paneldenArsiv } from '../sync/stok-eksik';
import { denemeBitisineHazirla, stokArsivBaglami, stokBelgeListesiAl, stokDevirBaglami, stokOzetiYaz, stokYazacakBelgeler } from '../sync/stok-belgesi';
import { geriAlinan } from './prova';
import { belgeGunlugu, belgeGunlugunuEsitle, bilinenKayiplar, kayitliKayiplar } from './stok-belge-gunlugu';
import { kasaAnina } from './stok-belge-hesap';
import { belgeOku, bilinmeyenDepolar, DENEMEDE_UYGULANAN, esle, GERI_GETIRME_EYLEMI, type StokBelgesi, type UrunHaritasi, urunHaritasi } from './stok-belgesi';
import { arsivAyrintilariniYaz, arsivAyrintisi, bozanSilmeler, type GecisDuzeltmesi, gecisiKuyrugaYaz } from './stok-devir';
import { anaGoreSira, type ArsivKarari, type ArsivSatiri, arsivKarari, belgeleriSirala, type Defter, sayiminUrunleri, sayimlariDuzelt } from './stok-sayim-duzelt';
import { defteriOku, defteriYenidenKur, type GeriKonanBelge, urunAdlari, type YenidenKurma } from './stok-yeniden-kur';

/**
 * Panelde olup kasada eksik kalan stok belgelerini geri getirme (docs/03-ENTEGRASYON.md §4k; yalnız patron). Kaynak panelin
 * arşividir (server/sync/stok-eksik.ts); hiçbir hareket, belge ya da bakiye silinmez, yalnız satır eklenir ve sayımların farkı
 * yeniden hesaplanır (server/services/stok-yeniden-kur.ts).
 *
 * - **Eski anlar:** belge kasada ilk uygulandığı an ve etkin anlarla, defterde o anki yerine girer. Sonraki bir sayım varsa
 *   raftaki adet yine onun saydığıdır; o sayımın bulmadığı ürün sıfırlanır ve önizlemede adıyla yazar.
 * - **Bütün ya da hiç:** ürünü ya da deposu bu kasada olmayan belge adıyla listelenir ve bekler, bir kısmı geri gelmez.
 * - **Patron seçer:** kasa hiçbir belgeyi kendisi seçmez; belgenin geçmişinden bildiklerini satırında söyler (`uyarilariBul`),
 *   bilemediğini de öyle yazar. Uyarılı belge "Gördüm" denmeden geri gelmez. Belge uygulanırken kasada hangilerinin durduğunu
 *   veritabanının dışındaki günlük söyler (server/services/stok-belge-gunlugu.ts). Kasada olan belge listelenmez.
 * - **Onarım:** altındaki gün sayım düzeltilmeden silinmiş sayımlar aynı işlemde panelin arşiviyle düzeltilir (`arsivKarari`:
 *   üç koşul birden tutmazsa defterin adedi kalır ve ürün listelenir). Onarılan sayım denetim kaydına yazılır, bir daha onarılmaz; karar
 *   verilemeyen ürünü kalan sayım onarılmış sayılmaz, listede kalır.
 * - **Önizleme** aynı işlevin geri alınan hâlidir; geri getirme arşivi yeniden okur, parmak izi tutmazsa hiçbir şey yapmaz.
 */

export interface GeriGetirmeGirdisi {
  belgeler: readonly number[];
  parmak?: string;
  /** "Gördüm": karar verilemeyen ürün ya da uyarılı belge varken şart */
  gordum?: boolean;
}

/** Hata kaydındaki yer */
const YOL = '/api/stock/geri-getir';
const TURLER: ReadonlySet<StokBelgeTuru> = new Set<StokBelgeTuru>(['sayim', 'mal_kabul', 'cikis', 'transfer']);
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

/** Belgenin defterdeki yeri */
interface Yer {
  at: number;
  sira: number;
}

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
 * sonra uygulanıp kasada duran belgeyi geçmez
 */
function kasaYerleri(t: Tx, arsiv: PanelArsivi, bosaltma: number, now: number): Map<number, Yer> {
  const d = defteriOku(t);
  const belgeler = belgeleriSirala(d);
  const kasada = new Map(belgeler.map((b): [number, Yer] => [b.panelDocId, { at: b.appliedAt, sira: b.sira }]));
  const sonSira = d.hareketler.reduce((n, m) => Math.max(n, m.id), belgeler.at(-1)?.sira ?? 0);
  const uygulanan = new Map(arsiv.belgeler.filter((b) => b.durum === 'uygulandi' && Number.isFinite(panelAni(b))).map((b) => [b.id, b]));
  const sirali = [...uygulanan.values()].sort(arsivSirasi);
  const farki = (b: ArsivBelgesi) => panelAni(b) - kasada.get(b.id)!.at;
  const duran = sirali.filter((b) => kasada.has(b.id));
  const yakinFark = (an: number) => {
    const y = duran.reduce<ArsivBelgesi | null>((x, b) => (x && Math.abs(panelAni(x) - an) <= Math.abs(panelAni(b) - an) ? x : b), null);
    return y ? farki(y) : arsiv.fark;
  };
  const out = new Map<number, Yer>();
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
    const sonraki = s ? { ...kasada.get(s.id)!, fark: farki(s), basi: panelBasi(s) } : { at: Infinity, sira: sonSira, fark: arsiv.fark, basi: now + arsiv.fark };
    const tahmin = ara.map((b) => panelAni(b) - yakinFark(panelAni(b)));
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
      out.set(b.id, onceki);
    });
  }
  return out;
}

/** Kasaya geri getirme ile gelmiş belgeler */
function geriGelenler(t: Tx): Set<number> {
  const A = schema.auditLog;
  return new Set(t.select({ data: A.data }).from(A).where(eq(A.action, GERI_GETIRME_EYLEMI)).all().flatMap((r) => (Array.isArray(r.data?.belgeler) ? (r.data.belgeler as number[]) : [])));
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
function belgeyiKur(b: ArsivBelgesi, o: OnayliBelge, x: Yer & { h: UrunHaritasi; fark: number; denemede: boolean }): GeriKonanBelge | null {
  const yazilmayan = uygulanmayanlar(b);
  const ortak = { isaret: o.surum, egitim: x.denemede && b.egitim === true };
  const belge = { panelDocId: o.id, kind: o.tur, appliedAt: x.at, sira: x.sira };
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

// ─── Uyarılar ───────────────────────────────────────────────────────────────

type EksikBelge = { ham: ArsivBelgesi; o: OnayliBelge | null; at: number; konan: GeriKonanBelge | null };

interface YazanBelge {
  id: number;
  malKabul: boolean;
  /** Yazdığı yerler (iç depo; Mağaza null) */
  yerler: ReadonlySet<number | null>;
  /** Adedini belirlediği yer; sayım değilse ya da ayrıntısı bilinmiyorsa undefined */
  sayilanYer: number | null | undefined;
  /** Kasada uygulandığı an */
  at: number;
  /** Kasada yok */
  eksik: boolean;
  /** Adedini yazdığı ürünler, sayımın sıfırladıkları dahil; bilinmiyorsa hepsi */
  urunler: ReadonlySet<string>;
}

/** Kasada duran ve eksik belgeler, panelin uygulama sırasıyla */
function yazanBelgeler(d: Defter, panelde: ReadonlyMap<number, ArsivBelgesi>, eksik: readonly EksikBelge[], h: UrunHaritasi): YazanBelge[] {
  const hareketli = new Map(d.belgeler.map((b) => [String(b.panelDocId) as string | null, { urunler: new Set<string>(), yerler: new Set<number | null>() }]));
  for (const m of d.hareketler) {
    const b = hareketli.get(m.ref);
    b?.urunler.add(m.productId);
    b?.yerler.add(m.locationId);
  }
  const satirli = eksik.map(({ ham, o }) => {
    const yazilmayan = uygulanmayanlar(ham);
    return new Set((o ? [...o.satirlar, ...(o.tur === 'sayim' ? o.sifirla : [])] : []).flatMap((s) => (yazilmayan.has(s.perakendeId) ? [] : (esle(h, s)?.id ?? []))));
  });
  const hepsi = new Set([...[...hareketli.values()].map((b) => b.urunler), ...satirli].flatMap((s) => [...s]));
  const yazdigi = (sayim: boolean, detail: GeriKonanBelge['belge']['detail'] | undefined, satirlar: ReadonlySet<string>) => {
    if (!sayim) return satirlar;
    const yazar = detail && sayiminUrunleri(detail);
    return yazar ? new Set([...hepsi].filter((p) => satirlar.has(p) || yazar(p))) : hepsi;
  };
  return [
    ...d.belgeler.map((b): YazanBelge => {
      const { urunler, yerler } = hareketli.get(String(b.panelDocId))!;
      return { id: b.panelDocId, malKabul: b.kind === 'mal_kabul', yerler, sayilanYer: b.detail?.yer, at: b.appliedAt, eksik: false, urunler: yazdigi(b.kind === 'sayim', b.detail, urunler) };
    }),
    ...eksik.map(({ ham, o, at, konan }, i): YazanBelge => {
      const detail = konan?.belge.detail;
      const yerler = new Set(o ? [o.depo, ...(o.tur === 'transfer' ? [o.hedefDepo] : [])] : []);
      return { id: ham.id, malKabul: o?.tur === 'mal_kabul', yerler, sayilanYer: detail?.yer, at, eksik: true, urunler: yazdigi(!o || o.tur === 'sayim', detail, satirli[i]!) };
    }),
  ].sort((a, b) => {
    const [x, y] = [panelde.get(a.id), panelde.get(b.id)];
    return x && y ? arsivSirasi(x, y) : a.at - b.at || a.id - b.id;
  });
}

/** Aynı malı yazmış olabilirler: ortak ürünleri var ya da ikisi de mal kabul (aynı mal başka ürün kaydına girilmiş olabilir) */
function ayniMal(a: YazanBelge, b: YazanBelge): boolean {
  if (a.malKabul && b.malKabul) return true;
  const az = a.urunler.size < b.urunler.size ? a : b;
  const cok = az === a ? b : a;
  for (const p of az.urunler) if (cok.urunler.has(p)) return true;
  return false;
}

/** `x` eksik: aynı malı yazan `y` karşısında patrona söylenen. Sonraki sayım, saydığı yerdeki adedi kendisi belirler: ikisi birden durunca mal iki kez sayılmaz */
function onerisi(x: YazanBelge, y: YazanBelge, xSonra: boolean): StokGeriOnerisi {
  const [once, sonra] = xSonra ? [y, x] : [x, y];
  const sayar = sonra.sayilanYer !== undefined && once.yerler.has(sonra.sayilanYer);
  if (sayar) return xSonra ? 'sayim' : y.eksik ? 'sonraki_sayim' : 'kasadaki_sayim';
  return y.eksik ? 'biri' : 'secme';
}

/**
 * Eksik belgelerin uyarıları (`StokGeriUyarisi`). Aynı malı yazan iki belgeden sonraki (y) uygulanırken öncekinin (x) kasada
 * olup olmadığı sırasıyla:
 * 1. belge günlüğü y'nin uygulandığını yazdıysa o dönem söyler. Sonradan geri gelen x'in y ile birlikte durması bir şey
 *    söylemez. x, y onaylandıktan sonra geldiyse bilinmiyor (null);
 * 2. günlük ikisinden sonra başladıysa ilk dönemi söyler; kasada birlikte duranlardan sonraki öncekinin üstüne uygulanmıştır;
 * 3. y bu veritabanında uygulanmış, x bu veritabanında yoksa değildi;
 * 4. biri geri getirilmişse, x'ten sonra veritabanı yedekten yüklenmişse ya da y'nin neden gittiği kayıtlı değilse
 *    bilinmiyor: yüklenen veritabanı öncekinin kayıtlarını da götürür;
 * 5. yoksa yalnız aralarında stoğu boşaltan bitirme varsa değildi
 */
function uyarilariBul(t: Tx, arsiv: PanelArsivi, eksik: readonly EksikBelge[], h: UrunHaritasi, denemede: boolean): Map<number, StokGeriUyarisi[]> {
  const panelde = new Map(arsiv.belgeler.flatMap((b) => (b.durum === 'uygulandi' && Number.isFinite(panelAni(b)) ? [[b.id, b] as const] : [])));
  const belgeler = yazanBelgeler(defteriOku(t), panelde, eksik, h);
  const gunluk = belgeGunlugu();
  const donemler = (gunluk?.donemler ?? []).map((d) => ({ ...d, sonra: new Set(d.sonra), hepsi: new Set([...d.belgeler, ...d.sonra]) }));
  const uygulandigi = new Map(belgeler.map((y) => [y.id, donemler.flatMap((d, i) => (d.sonra.has(y.id) ? [i] : []))]));
  const { bosaltan, silinen, yuklenen } = bilinenKayiplar(t, gunluk);
  const kayiplar = [...bosaltan, ...yuklenen];
  /** Kasadan belge gittiği hâlde arasında kayıtlı kayıp olmayan dönemler: veritabanı dosyası kayıt bırakmadan değişmiştir */
  const kayitsizlar = donemler.flatMap((d, i) => {
    const onceki = donemler[i - 1];
    const giden = new Set([...(onceki?.hepsi ?? [])].filter((id) => !d.belgeler.includes(id)));
    return onceki && giden.size && !kayiplar.some((g) => g > onceki.at && g <= d.at) ? [{ at: d.at, giden }] : [];
  });
  const geriGelen = geriGelenler(t);
  /** Belgenin kasa saatiyle onaylandığı an; bilinmiyorsa en eski */
  const onayi = (id: number) => {
    const o = panelde.get(id)?.onaylandi;
    return typeof o === 'string' ? Date.parse(o) - arsiv.fark || -Infinity : -Infinity;
  };
  const yoktu = (x: YazanBelge, y: YazanBelge): boolean | null => {
    const donemi = uygulandigi.get(y.id)!;
    if (donemi.length) {
      if (donemi.some((i) => !donemler[i]!.hepsi.has(x.id))) return true;
      return donemler.slice(0, donemi.at(-1)).some((d, i) => !d.hepsi.has(x.id) && donemler[i + 1]!.at >= onayi(y.id)) ? null : false;
    }
    const ilk = donemler.find((d) => d.hepsi.has(y.id));
    if (ilk?.bastan) return !ilk.hepsi.has(x.id);
    const geriGeldi = !!ilk || geriGelen.has(y.id);
    if (x.eksik && !y.eksik && !geriGeldi) return true;
    if (geriGeldi || geriGelen.has(x.id) || yuklenen.some((g) => g >= x.at) || !kayiplar.some((g) => g >= y.at)) return null;
    return bosaltan.some((g) => x.at <= g && g < y.at);
  };

  const yazan = new Map(eksik.map((e) => [e.ham.id, [] as StokGeriUyarisi[]]));
  const yaz = (tur: StokGeriUyariTuru, oneri: StokGeriOnerisi, kime: number, belge: number) => {
    const l = yazan.get(kime)!;
    const u = l.find((z) => z.tur === tur && z.oneri === oneri);
    if (u) u.belgeler.push(belge);
    else l.push({ tur, oneri, belgeler: [belge] });
  };
  belgeler.forEach((x, i) => {
    for (let n = i + 1; n < belgeler.length; n++) {
      const y = belgeler[n]!;
      if ((!x.eksik && !y.eksik) || !ayniMal(x, y)) continue;
      const sonuc = yoktu(x, y);
      if (sonuc === false) continue;
      const tur = sonuc ? 'yazildi' : 'yazilmis_olabilir';
      if (x.eksik) yaz(tur, onerisi(x, y, false), x.id, y.id);
      if (y.eksik) yaz(tur, onerisi(y, x, true), y.id, x.id);
    }
  });

  const bekleyenler = stokYazacakBelgeler();
  const bekleyen = bekleyenler.flatMap((b) => (b.tur === 'sayim' ? [] : [b.belge]));
  const bekleyenSayim = bekleyenler.flatMap((b) => (b.tur === 'sayim' ? [b.belge] : []));
  /** Veritabanı denemede ama panelde gerçek belge var: bitişten önceki bir yedektir */
  const sonGercek = denemede ? Math.max(...[...panelde.values()].map((b) => (b.egitim === false ? panelAni(b) : -Infinity))) : -Infinity;
  return new Map(
    eksik.map(({ ham, at }) => {
      const l = yazan.get(ham.id)!;
      const once = (anlar: readonly number[]) => anlar.some((g) => g >= at);
      const uyari = (tur: StokGeriUyariTuru, varsa: boolean, belgeler: number[] = []): StokGeriUyarisi[] => (varsa ? [{ tur, belgeler }] : []);
      return [
        ham.id,
        [
          ...l.filter((u) => u.tur === 'yazildi'),
          ...l.filter((u) => u.tur !== 'yazildi'),
          ...uyari('bekleyen', bekleyen.length > 0, bekleyen),
          ...uyari('bekleyen_sayim', bekleyenSayim.length > 0, bekleyenSayim),
          ...uyari('silindi', once(silinen)),
          ...uyari('silinmis_olabilir', ham.egitim === true && panelAni(ham) < sonGercek && !once(bosaltan)),
          ...uyari('satis', once(yuklenen)),
          ...uyari('bilinmiyor', !once(kayiplar) || kayitsizlar.some((x) => x.at >= at || x.giden.has(ham.id))),
        ],
      ];
    }),
  );
}

/** Panelde bu kasanın uyguladığı, kasada olmayan bütün belgeler, eskiden yeniye; deneme ya da gerçek */
function adaylar(t: Tx, arsiv: PanelArsivi, now: number): Aday[] {
  const eksik = eksikler(t, arsiv.belgeler).sort(arsivSirasi);
  if (!eksik.length) return [];
  const yerler = kasaYerleri(t, arsiv, Math.max(0, ...kayitliKayiplar(t).bosaltan), now);
  const h = urunHaritasi(t);
  // Gerçek kullanım başladıysa geri gelen belge gerçek stoktur
  const denemede = getSettings().liveSince == null && trainingMode();
  const l = eksik.map((b) => {
    const o = arsivdenOku(b);
    const yer = yerler.get(b.id);
    const tur = o?.tur ?? (TURLER.has(b.tur as StokBelgeTuru) ? (b.tur as StokBelgeTuru) : null);
    const dto = { belge: b.id, tur, at: yer?.at ?? now, egitim: b.egitim === true, satir: 0, eksikUrunler: [], eksikUrun: 0, uyarilar: [] };
    const bekler = (durum: StokGeriDurumu, ek: Partial<StokEksikBelgeDTO> = {}) => ({ ham: b, o, at: dto.at, konan: null, dto: { ...dto, durum, ...ek } });
    if (!o || !yer) return { ...bekler('okunamadi'), o: null };
    const yazilmayan = uygulanmayanlar(b);
    const satirlar = [...o.satirlar, ...(o.tur === 'sayim' ? o.sifirla : [])].filter((s) => !yazilmayan.has(s.perakendeId));
    const satir = satirlar.length;
    if (bilinmeyenDepolar(t, o)) return bekler('depo_yok', { satir });
    const yok = satirlar.filter((s) => !esle(h, s));
    if (yok.length) return bekler('urun_yok', { satir, eksikUrun: yok.length, eksikUrunler: yok.slice(0, URUN_LISTESI).map(kodu) });
    const konan = belgeyiKur(b, o, { h, ...yer, fark: arsiv.fark, denemede });
    return konan ? { ...bekler('hazir', { satir }), konan } : bekler('okunamadi', { satir });
  });
  const uyarilar = uyarilariBul(t, arsiv, l, h, denemede);
  return l.map(({ ham, konan, dto }) => ({ ham, konan, dto: { ...dto, uyarilar: uyarilar.get(ham.id)! } }));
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

interface GeriSonucu {
  parmak: string;
  kur: YenidenKurma;
  sonuc: StokGeriSonucuDTO;
  uyarilar: StokGeriOnizlemeDTO['uyarilar'];
  /** Karar verilemeyen ürün ya da listede uyarısı olan belge var */
  gorulmeli: boolean;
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
  const hepsi = adaylar(t, arsiv, now);
  const konanlar = hepsi.filter((a) => secim.has(a.dto.belge));
  if (konanlar.length !== secim.size || konanlar.some((a) => !a.konan)) throw degisti();
  const defter = defteriOku(t);
  const { kararlar } = onarimKararlari(t, arsiv, defter);
  if (!secim.size && !kararlar.size) throw new HttpError(422, ileti('hata.geri_secim_yok'), 'geri_secim_yok');
  const kur = defteriYenidenKur(t, { belgeler: konanlar.map((a) => a.konan!), arsiv: kararlar }, now);

  const parmak = createHash('sha256')
    .update(JSON.stringify([[...secim].sort((a, b) => a - b), konanlar.map((a) => [a.ham, a.dto.uyarilar]), arsiv.belgeler.filter((b) => kararlar.has(b.id)), defter.belgeler.map((b) => b.panelDocId)]))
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

  // Eksik kalacak belge seçilenle birlikte yazmaz: önizlemede adı geçmez
  const kalacak = new Set(hepsi.flatMap((a) => (secim.has(a.dto.belge) ? [] : [a.dto.belge])));
  const uyarilar = konanlar.flatMap(({ dto: { belge, tur, uyarilar } }) => {
    const l = uyarilar.map((u) => ({ ...u, belgeler: u.belgeler.filter((id) => !kalacak.has(id)) })).filter((u, i) => u.belgeler.length || !uyarilar[i]!.belgeler.length);
    return l.length ? [{ belge, tur, uyarilar: l }] : [];
  });
  const kararsiz = new Set(kararsizlar(kararlar, kur.belirsizSayimlar));
  const onarilan = [...kararlar.keys()].filter((id) => !kararsiz.has(id));
  // Yedeğin adı yeter: klasörü Yönetim › Ayarlar'da yazar
  const yedek = backup.split(/[\\/]/).at(-1)!;
  const sonuc: StokGeriSonucuDTO = {
    backup: yedek,
    belgeler: konanlar.map((a) => a.dto.belge),
    onarim: onarilan.length,
    kararsiz: kararsiz.size,
    degisen: new Set(kur.degisimler.filter((d) => d.once !== d.sonra).map((d) => d.productId)).size,
    kontrol: urunAdlari(t, kur.degisimler.filter((d) => d.rafaBak).map((d) => d.productId)),
    satisEksik: uyarilar.some((b) => b.uyarilar.some((u) => u.tur === 'satis')),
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
      ...(kararsiz.size ? { onarilanUrunler: [...kararsiz].map((id) => [id, [...kararlar.get(id)!.sayilan.keys(), ...kur.sifirlanan.filter((x) => x.belge === id).map((x) => x.productId)]]) } : {}),
      eklenen: kur.eklenen,
      duzeltilen: kur.duzeltilen,
    },
  });
  return { parmak, kur, sonuc, uyarilar, gorulmeli: konanlar.some((a) => a.dto.uyarilar.length) || kur.degisimler.some((d) => d.belirsiz) };
}

/**
 * Panelin arşivi; kapalıysa ve okunamazsa hiçbir şey yapılmaz. `taze` iken önce belge listesi alınır: panelde onaylanmış,
 * kasanın henüz almadığı belge uygulanır ya da bekleyenlere girer
 */
async function arsivAl(taze: boolean): Promise<PanelArsivi> {
  const b = stokArsivBaglami();
  if (!b) throw kapali();
  const listeAlindi = !taze || (await stokBelgeListesiAl()).cekildi;
  const r = listeAlindi && (await paneldenArsiv(b, { taze }));
  if (!r || !r.ok) throw new HttpError(502, ileti('hata.arsiv_okunamadi'), 'arsiv_okunamadi');
  // Uyarılar günlükten okunur: listede, önizlemede ve geri getirirken aynı olsun, son eksilme de yazılmış olsun
  belgeGunlugunuEsitle();
  return r.arsiv;
}

/** Eksik belgeler ve onarılacak sayımlar. Kasa ya da panel devri henüz bilmiyorsa `acik` false, istek yok */
export async function eksikBelgeListesi(user: AuthUser): Promise<StokGeriListesiDTO> {
  patronMu(user);
  if (!stokArsivBaglami()) return { acik: false, belgeler: [], onarim: 0, kararsiz: 0, onarilamayan: 0, depoVar: false };
  const arsiv = await arsivAl(true);
  return geriAlinan(geriHatasi('GET'), (t) => {
    arsivAyrintilariniYaz(t, arsiv.belgeler, arsiv.fark);
    const belgeler = adaylar(t, arsiv, Date.now()).map((a) => a.dto);
    const defter = defteriOku(t);
    const { kararlar, kalan } = onarimKararlari(t, arsiv, defter);
    const kararsiz = kararlar.size ? kararsizlar(kararlar, new Set(sayimlariDuzelt(defter, { arsiv: kararlar }).belirsiz.map((x) => x.belge))).length : 0;
    return { acik: true, belgeler, onarim: kararlar.size - kararsiz, kararsiz, onarilamayan: kalan, depoVar: !!t.select({ id: schema.stockLocations.id }).from(schema.stockLocations).limit(1).get() };
  });
}

const provaEt = (user: AuthUser, belgeler: readonly number[], arsiv: PanelArsivi) => geriAlinan(geriHatasi('POST'), (t) => geriGetir(t, user, belgeler, arsiv, '', new Effects(), Date.now()));

/** Seçilen belgeler geri gelirse hangi ürünün adedi kaç olur; hiçbir şey yazmaz */
export async function geriGetirmeOnizlemesi(user: AuthUser, belgeler: readonly number[]): Promise<StokGeriOnizlemeDTO> {
  patronMu(user);
  const { parmak, kur, sonuc, uyarilar, gorulmeli } = provaEt(user, belgeler, await arsivAl(false));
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
    .map((x) => ({ name: urunler.get(x.productId)?.name ?? x.productId, depo: x.yer === null ? null : yerAdi(x.yer), adet: x.adet, belge: x.belge, geri: x.geri }))
    .sort((a, b) => a.name.localeCompare(b.name) || a.belge - b.belge);
  return { parmak, degisen: sonuc.degisen, liste, sifirlanan, uyarilar, listeGorulmeli: gorulmeli, onarim: sonuc.onarim, panelDisi: sonuc.panelDisi };
}

function onayla(r: GeriSonucu, g: GeriGetirmeGirdisi): StokGeriSonucuDTO {
  if (r.parmak !== g.parmak) throw degisti();
  if (r.gorulmeli && !g.gordum) throw conflict(ileti('hata.geri_liste_gorulmedi'), 'geri_liste_gorulmedi');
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
  if (sonuc.belgeler.length) belgeGunlugunuEsitle();
  for (const topic of ['stock', 'sync'] as const) fx.emit({ topic, kind: 'stok.geri_getir', byUserId: user.id });
  fx.flush();
  return sonuc;
}
