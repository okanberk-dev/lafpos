import { type BaskiOlcusu, type Etiket, IS_ETIKET_EN_COK } from '@shared/etiket';
import { etiketCiz, rasterAyarla } from '@shared/etiket-cizim';
import { type EtiketDili, etiketBaytlari } from '@shared/etiket-dil';
import type { AtlamaNedeni, AtlananDTO, BeklemeNedeni, DegisenFiyatDTO, EtiketEkraniDTO, EtiketIsAsamasi, EtiketIsiDTO, EskiFiyat } from '@shared/etiket-ekrani';
import { tx } from '../db/client';
import type { AuthUser } from '../lib/auth';
import { Effects } from '../lib/effects';
import { etiketAyari, kayitliOlcu, type YaziciKimlikKaydi, yarimMi } from '../lib/etiket-ayar';
import { EtiketKopruError } from '../lib/etiket-kopru';
import { conflict, HttpError, ileti } from '../lib/http';
import { getSyncState, setSyncState } from '../lib/settings';
import { panelMenuDurumu } from '../sync/panel-menu';
import { eskiFiyat, etiketKur, etiketUrunleri, urunAdi } from './etiket';
import { ayniYazici, bagliYazici, cozunurlukBilinmiyor, dilBilinmiyor, etiketAyariDTO, etiketDurumuSor, etiketYayinla, etiketYaz, etiketYaziciDurumu, etiketYazimiBirak, isKilidi, kimlikSorusunuBekle, SURELER, yarimEtiket, yarimEtiketYaz, yaziciBos, yaziciYok } from './etiket-yazici';

/**
 * Etiket baskı işi. Aynı anda tek iş; ürün gönderilmeden hemen önce kayıttan yeniden okunur, fiyatı kişinin onayladığından
 * başkaysa o ürün basılmaz ve listelenir: etikette kasanın almadığı bir fiyat olmaz. Yazıcıya giden baytlar geri alınmaz:
 * öbek yazıcıda beklerken (kâğıt bitti) ya da iş bitmeden ürün değişirse çıkan etiket sayısıyla listelenir, yeniden
 * basılması gerekir.
 * Kopyalar en çok beşerlik öbeklerle gider, iptal çabuk geçer.
 *
 * İlerleme her öbekten önce ve sonra saklanır. Sunucu kapanır, köprü düşer ya da yazıcı çıkarılırsa iş yarıda kalır ve
 * kendiliğinden sürmez: kişiye son etiketin çıkıp çıkmadığı sorulur. Aynı kimlikle gelen istek aynı işi döner (yeniden
 * açılıştan sonra da). Kapanan her iş denetim kaydına bir satır yazar.
 */

export const ETIKET_IS_KEY = 'etiket.is';
export const ETIKET_ILERLEME_KEY = 'etiket.is.ilerleme';
export const ETIKET_SON_ISLER_KEY = 'etiket.is.sonlar';
const SON_IS_SAYISI = 20;

/** Bir öbekteki en çok kopya */
const OBEK = 5;
export { SURELER };

export interface IsSatiri {
  productId: string;
  kopya: number;
  /** Kişinin gördüğü fiyat: yalnız karşılaştırılır */
  fiyat: number;
  eski?: EskiFiyat | null;
}

interface IsKaydi {
  id: string;
  userId: string;
  at: number;
  satirlar: { productId: string; ad: string; kopya: number; fiyat: number; eski: number | null }[];
  toplam: number;
  /** Baştan basılmayanlar (fiyatı 0, artık satışta değil) */
  atlanan: Omit<AtlananDTO, 'gonderilen'>[];
}

interface Obek {
  satir: number;
  kopya: number;
  adet: number;
  /** Öbekten önce gönderilen etiket */
  once: number;
}

interface Ilerleme {
  id: string;
  asama: EtiketIsAsamasi;
  neden: BeklemeNedeni | null;
  /** İşin kabul edildiği etiket ayarı: ölçü değiştiyse (`surum`) kişinin görmediği bir etiket basılmaz, iş yarıda kalır */
  surum?: number;
  /** Sıradaki satır ve ondan gönderilen kopya */
  satir: number;
  kopya: number;
  gonderilen: number;
  /** Son gönderilen (ya da gönderilirken sonucu bilinmeyen) öbek: "Son etiket çıktı mı?" bunun içindir */
  son: Obek | null;
  /** Öbek yazıcıya giderken: sunucu bu sırada kapandıysa yarım kalmış olabilir */
  ucusta: boolean;
  /** Son öbeğin gittiği yazıcı: yarım kalan etiket ona yazılır */
  yazici?: YaziciKimlikKaydi;
  /** Baskı sırasında değişen ürünler; `gonderilen` o üründen eski haliyle giden kopya */
  atlanan: (AtlananDTO & { satir: number; gonderilen: number })[];
}

type KapaliIs = Pick<Ilerleme, 'id' | 'asama' | 'gonderilen'> & { toplam: number; at: number };

/** Bu süreçte süren iş; kayıtta sürüyor görünen ama burada olmayan iş yarıda kalmıştır */
let kosan: {
  id: string;
  iptal: boolean;
  /** Süren yazımın yolu; `takildi`: köprü bu yazımın bitmediğini bildirdi, iptal onu bırakır */
  yazim: string | null;
  takildi: boolean;
  uyan: (() => void) | null;
} | null = null;
let sonYayin = 0;

const ilerlemeOku = () => getSyncState<Ilerleme>(ETIKET_ILERLEME_KEY);
const acik = (i: Ilerleme) => i.asama === 'suruyor' || i.asama === 'bekliyor' || i.asama === 'yarida';

function yaz(i: Ilerleme, hemen = false): void {
  setSyncState(ETIKET_ILERLEME_KEY, i);
  const now = Date.now();
  if (!hemen && now - sonYayin < SURELER.yayin) return;
  sonYayin = now;
  etiketYayinla('is');
}

/** Son iş ve ilerlemesi. Sunucu iş sürerken kapandıysa ilk okumada yarıda kalmış yazılır */
function oku(): { is: IsKaydi; i: Ilerleme } | null {
  const is = getSyncState<IsKaydi>(ETIKET_IS_KEY);
  const i = ilerlemeOku();
  if (!is || !i || is.id !== i.id) return null;
  if ((i.asama === 'suruyor' || i.asama === 'bekliyor') && kosan?.id !== i.id) {
    yaridaBirak(i, i.ucusta);
  }
  return { is, i };
}

function yaridaBirak(i: Ilerleme, yarim: boolean): void {
  Object.assign(i, { asama: 'yarida', neden: null });
  tx(() => {
    setSyncState(ETIKET_ILERLEME_KEY, i);
    if (yarim && i.yazici) yarimEtiketYaz(i.yazici, true);
  });
  etiketYayinla('is');
}

/** Durdurulan işte basılmayı bekleyenler. Fiyatı değişen ürünün çıkan etiketi geçersizdir: bütün sayısı kalır */
function kalanlar(is: IsKaydi, i: Ilerleme): EtiketIsiDTO['kalan'] {
  if (i.asama !== 'iptal') return [];
  return is.satirlar.flatMap((s, n) => {
    const atlandi = i.atlanan.find((a) => a.satir === n);
    const kopya = atlandi ? (atlandi.neden === 'degisti' ? s.kopya : 0) : n < i.satir ? 0 : n === i.satir ? s.kopya - i.kopya : s.kopya;
    return kopya > 0 ? [{ productId: s.productId, kopya, eski: s.eski !== null }] : [];
  });
}

const dto = (is: IsKaydi, i: Ilerleme): EtiketIsiDTO => ({
  id: is.id,
  at: is.at,
  asama: i.asama,
  neden: i.neden,
  gonderilen: i.gonderilen,
  toplam: is.toplam,
  sonEtiket: i.asama === 'yarida' && i.son ? { ad: is.satirlar[i.son.satir]!.ad, kopya: i.son.adet } : null,
  iptalEdiliyor: kosan?.id === is.id && kosan.iptal,
  atlanan: [...is.atlanan.map((a) => ({ ...a, gonderilen: 0 })), ...i.atlanan.map(({ productId, ad, neden, gonderilen }) => ({ productId, ad, neden, gonderilen }))],
  satirlar: is.satirlar.map((s) => ({ productId: s.productId, kopya: s.kopya, eski: s.eski !== null })),
  kalan: kalanlar(is, i),
});

/** Süren, yarıda kalan ya da son kapanan iş */
export function etiketIsi(): EtiketIsiDTO | null {
  const k = oku();
  return k && dto(k.is, k.i);
}

/** İstemcinin kimliğiyle gönderdiği iş: yanıtı kaybolan istek sunucuya ulaştı mı. Araya başka iş girdiyse özeti */
export function etiketIsiBul(id: string): EtiketIsiDTO {
  const k = oku();
  const is = k?.is.id === id ? dto(k.is, k.i) : kapaliIs(id);
  if (!is) throw new HttpError(404, ileti('hata.etiket_is_yok'), 'not_found');
  return is;
}

/** Daha önce kapanmış bir işin özeti (son 20) */
function kapaliIs(id: string): EtiketIsiDTO | null {
  const k = (getSyncState<KapaliIs[]>(ETIKET_SON_ISLER_KEY) ?? []).find((x) => x.id === id);
  return k ? { id, at: k.at, asama: k.asama, neden: null, gonderilen: k.gonderilen, toplam: k.toplam, sonEtiket: null, iptalEdiliyor: false, atlanan: [], satirlar: [], kalan: [] } : null;
}

const mesgul = (is: IsKaydi, i: Ilerleme) =>
  new HttpError(409, ileti('hata.etiket_yazici_mesgul', { n: i.gonderilen, toplam: is.toplam }), 'etiket_yazici_mesgul', { is: is.id });

/** Yeni iş: denetler, kaydeder ve başlatır; baskı arkada sürer */
export async function etiketIsiBaslat(user: AuthUser, g: { id: string; ruloSurumu: number; satirlar: readonly IsSatiri[] }): Promise<EtiketIsiDTO> {
  await kimlikSorusunuBekle();
  const k = oku();
  if (k?.is.id === g.id) return dto(k.is, k.i);
  const kapali = kapaliIs(g.id);
  if (kapali) return kapali;
  if (k && acik(k.i)) throw mesgul(k.is, k.i);
  yaziciBos();
  const istenen = g.satirlar.reduce((n, s) => n + s.kopya, 0);
  if (istenen > IS_ETIKET_EN_COK) throw new HttpError(400, ileti('hata.etiket_cok', { n: IS_ETIKET_EN_COK }), 'etiket_cok');
  yaziciHazir();
  if (g.ruloSurumu !== etiketAyari().surum) throw conflict(ileti('hata.rulo_degisti'), 'rulo_degisti');

  const urunler = etiketUrunleri(g.satirlar.map((s) => s.productId));
  const is: IsKaydi = { id: g.id, userId: user.id, at: Date.now(), satirlar: [], toplam: 0, atlanan: [] };
  const degisen: DegisenFiyatDTO[] = [];
  for (const s of g.satirlar) {
    const p = urunler.get(s.productId);
    if (!p || p.price <= 0) {
      is.atlanan.push({ productId: s.productId, ad: p?.name ?? urunAdi(s.productId) ?? '', neden: p ? 'sifir' : 'yok' });
      continue;
    }
    const eski = eskiFiyat(p);
    if (p.price !== s.fiyat || (s.eski && s.eski.tutar !== eski)) degisen.push({ productId: p.id, fiyat: p.price, eski: eski === null ? null : { kaynak: 'panel', tutar: eski } });
    is.satirlar.push({ productId: p.id, ad: p.name, kopya: s.kopya, fiyat: p.price, eski: s.eski ? eski : null });
    is.toplam += s.kopya;
  }
  if (degisen.length) throw new HttpError(409, ileti('hata.fiyat_degisti'), 'fiyat_degisti', { satirlar: degisen });
  if (!is.satirlar.length) throw conflict(ileti('hata.etiket_bos'), 'etiket_bos');

  const i: Ilerleme = { id: is.id, asama: 'suruyor', neden: null, surum: g.ruloSurumu, satir: 0, kopya: 0, gonderilen: 0, son: null, ucusta: false, atlanan: [] };
  tx(() => {
    setSyncState(ETIKET_IS_KEY, is);
    setSyncState(ETIKET_ILERLEME_KEY, i);
  });
  etiketYayinla('is');
  baslat(is, i);
  return dto(is, i);
}

/** Yarıda kalan işi sürdürür; son etiket çıkmadıysa son öbek yeniden basılır */
export async function etiketIsiSurdur(id: string, sonEtiketCikti: boolean): Promise<EtiketIsiDTO> {
  await kimlikSorusunuBekle();
  const k = oku();
  if (k?.is.id !== id) throw new HttpError(404, ileti('hata.etiket_is_yok'), 'not_found');
  const { is, i } = k;
  // Çift dokunuş: iş zaten sürüyor
  if (i.asama !== 'yarida') return dto(is, i);
  yaziciBos();
  yaziciHazir();
  if (i.son) {
    const { satir, kopya, adet, once } = i.son;
    // Basılırken atlanan satır son öbekten sonraysa yerinde kalır
    if (sonEtiketCikti) {
      if (i.satir === satir && i.kopya === kopya) gonderildi(is, i, adet);
    } else Object.assign(i, { satir, kopya, gonderilen: once, atlanan: i.atlanan.filter((a) => a.satir < satir) });
  }
  Object.assign(i, { asama: 'suruyor', neden: null, surum: etiketAyari().surum, son: null, ucusta: false });
  yaz(i, true);
  baslat(is, i);
  return dto(is, i);
}

/** Süren işi durdurur ya da yarıda kalanı kapatır */
export async function etiketIsiniBitir(id: string): Promise<EtiketIsiDTO> {
  const k = oku();
  if (k?.is.id !== id) {
    const kapali = kapaliIs(id);
    if (kapali) return kapali;
    throw new HttpError(404, ileti('hata.etiket_is_yok'), 'not_found');
  }
  const { is, i } = k;
  if (i.asama === 'yarida') kapat(is, i, 'iptal');
  else if (kosan?.id === id && !kosan.iptal) {
    kosan.iptal = true;
    etiketYayinla('is');
    // Kâğıt beklerken yarım kalan yazım bırakılır; sağlıklı yazımda öbeğin bitmesi beklenir (yarım etiket kalmasın)
    if (kosan.takildi && kosan.yazim) await etiketYazimiBirak(kosan.yazim);
    kosan?.uyan?.();
  }
  return dto(is, i);
}

/** Yazıcı takılı, dili ve çözünürlüğü belli ve içinde yarım etiket yok; değilse 409 */
function yaziciHazir(): void {
  if (yarimMi()) throw yarimEtiket();
  const y = bagliYazici();
  if (!y) throw yaziciYok();
  if (!y.dil) throw dilBilinmiyor();
  if (!y.dpi) throw cozunurlukBilinmiyor();
}

const urunOku = (s: IsKaydi['satirlar'][number]) => etiketUrunleri([s.productId]).get(s.productId);

/** Ürünün kaydı işteki satırdan ayrıldıysa nedeni */
const degisti = (s: IsKaydi['satirlar'][number], p: ReturnType<typeof urunOku>): AtlamaNedeni | null =>
  !p ? 'yok' : p.price <= 0 ? 'sifir' : p.price !== s.fiyat || (s.eski !== null && eskiFiyat(p) !== s.eski) ? 'degisti' : null;

/** Sıradaki satır bu haliyle (artık) basılmaz: ondan giden kopyayla listelenir */
function atla(is: IsKaydi, i: Ilerleme, neden: AtlamaNedeni): void {
  const { productId, ad } = is.satirlar[i.satir]!;
  i.atlanan.push({ productId, ad, neden, satir: i.satir, gonderilen: i.kopya });
  Object.assign(i, { satir: i.satir + 1, kopya: 0 });
}

/** Öbek yazıcıya geçti. Yazıcıda beklerken ürün değiştiyse etiketler eski halini taşır: satır orada biter ve listelenir */
function gonderildi(is: IsKaydi, i: Ilerleme, adet: number): void {
  const s = is.satirlar[i.satir]!;
  i.kopya += adet;
  i.gonderilen += adet;
  const neden = degisti(s, urunOku(s));
  if (neden) atla(is, i, neden);
  else if (i.kopya >= s.kopya) Object.assign(i, { satir: i.satir + 1, kopya: 0 });
}

const bekle = (ms: number) =>
  new Promise<void>((tamam) => {
    const z = setTimeout(tamam, ms);
    if (kosan) {
      kosan.uyan = () => {
        clearTimeout(z);
        tamam();
      };
    }
  });

const baslat = (is: IsKaydi, i: Ilerleme) => {
  // İşin kendisi hata fırlatmaz; veritabanı kapanırken (sunucu duruyor) kalan hata süreci düşürmez, iş açılışta yarıda görünür
  kos(is, i).catch((e) => console.error('[etiket] iş kapatılamadı:', e instanceof Error ? e.message : e));
};

/** İşi yürütür. Hata fırlatmaz: yazılamayan iş yarıda kalır */
async function kos(is: IsKaydi, i: Ilerleme): Promise<void> {
  const bu: NonNullable<typeof kosan> = { id: is.id, iptal: false, yazim: null, takildi: false, uyan: null };
  kosan = bu;
  isKilidi(true);
  /** Yazıcı bu işte dilindeki soruya yanıt vermediyse bir daha sorulmaz (her soru beklemeyle geçer) */
  let sorulur = true;
  let baytlar = null as { anahtar: string; ver: (kopya: number) => Uint8Array } | null;
  const beklemeyeAl = (neden: BeklemeNedeni | null) => {
    const asama = neden ? 'bekliyor' : 'suruyor';
    if (i.asama === asama && i.neden === neden) return;
    Object.assign(i, { asama, neden });
    yaz(i, true);
  };
  try {
    while (i.satir < is.satirlar.length) {
      // Çizim etiket başına 11 ms (300 dpi'da daha uzun) sürer: her öbekten önce sıradaki istekler yanıtlanır (satış uzun listeyi beklemez)
      await new Promise((r) => setTimeout(r, 0));
      if (bu.iptal) return kapat(is, i, 'iptal');
      const y = bagliYazici();
      if (!y?.dil || !y.dpi) return yaridaBirak(i, false);
      const d = await etiketDurumuSor(y.yol, y.dil, sorulur);
      if (sorulur && !d.yanitli) sorulur = false;
      // Yanıt beklenirken yazıcı değişmiş olabilir: baştan bakılır
      if (!ayniYazici(y)) continue;
      if (i.surum !== undefined && i.surum !== etiketAyari().surum) return yaridaBirak(i, false);
      if (d.neden) {
        beklemeyeAl(d.neden);
        await bekle(SURELER.bekleme);
        continue;
      }
      if (bu.iptal) return kapat(is, i, 'iptal');
      beklemeyeAl(null);

      const s = is.satirlar[i.satir]!;
      const p = urunOku(s);
      const neden = degisti(s, p);
      if (neden) {
        atla(is, i, neden);
        yaz(i);
        continue;
      }
      const etiket = etiketKur(p!, s.eski !== null);
      const olcu = kayitliOlcu();
      const anahtar = JSON.stringify([etiket, y.dil, olcu]);
      if (baytlar?.anahtar !== anahtar) baytlar = { anahtar, ver: hazirla(etiket, y.dil, olcu) };
      const adet = Math.min(OBEK, s.kopya - i.kopya);
      const onceki = i.son;
      i.son = { satir: i.satir, kopya: i.kopya, adet, once: i.gonderilen };
      i.ucusta = true;
      i.yazici = y.kimlik;
      setSyncState(ETIKET_ILERLEME_KEY, i);
      Object.assign(bu, { yazim: y.yol, takildi: false });
      let bitti = false;
      try {
        await etiketYaz(y, baytlar.ver(adet), () => {
          bu.takildi = true;
          if (bu.iptal) void etiketYazimiBirak(y.yol);
          else void takildi(y.yol, y.dil!, () => bitti || bu.iptal, beklemeyeAl);
        });
      } catch (e) {
        bitti = true;
        // Baskı komutu öbeğin en sonundadır: köprü öbeğin bitmediğini bildirdiyse ondan etiket çıkmamıştır, son etiket önceki
        // öbeğindir. Köprü yazım sürerken kapandıysa ne kadarının gittiği bilinmez, kişiye bu öbek sorulur
        if (!(e instanceof EtiketKopruError && e.yarim && e.kod === 'kapali')) i.son = onceki;
        bu.yazim = null;
        i.ucusta = false;
        if (bu.iptal) return kapat(is, i, 'iptal');
        return yaridaBirak(i, false);
      }
      bitti = true;
      bu.yazim = null;
      i.ucusta = false;
      gonderildi(is, i, adet);
      Object.assign(i, { asama: 'suruyor', neden: null });
      yaz(i);
    }
    kapat(is, i, 'bitti');
  } catch (e) {
    console.error('[etiket] iş yürütülemedi:', e instanceof Error ? e.message : e);
    yaridaBirak(i, false);
  } finally {
    if (kosan === bu) kosan = null;
    isKilidi(false);
    etiketYayinla('is');
  }
}

const hazirla = (etiket: Etiket, dil: EtiketDili, olcu: BaskiOlcusu) => {
  const a = etiketAyari();
  const raster = rasterAyarla(etiketCiz(etiket, olcu), a, olcu);
  return (kopya: number) => etiketBaytlari(dil, raster, { ...olcu, kopya, koyuluk: a.koyuluk });
};

/** 15 saniyede bitmeyen yazım: nedeni USB kapısından okunur, yazım bitene (ya da iptal edilene) dek arada yeniden bakılır */
async function takildi(yol: string, dil: EtiketDili, bitti: () => boolean, beklemeyeAl: (n: BeklemeNedeni) => void): Promise<void> {
  while (!bitti()) {
    const { neden } = await etiketDurumuSor(yol, dil, false);
    if (bitti()) return;
    beklemeyeAl(neden ?? 'yanit');
    await new Promise((r) => setTimeout(r, SURELER.bekleme));
  }
}

const SONUC_ADI = { bitti: 'bitti', iptal: 'durduruldu' } as const;

/** İşi kapatır: son işler listesi ve tek denetim satırı aynı işlemde */
function kapat(is: IsKaydi, i: Ilerleme, asama: 'bitti' | 'iptal'): void {
  // Ürünü bu arada değişen satırın çıkan etiketleri geçersizdir (tamamı gitmiş olsa da, iş ortasında durdurulsa da): söylenir
  const cikan = is.satirlar.flatMap((s, n) => {
    const kopya = n < i.satir ? s.kopya : n === i.satir ? i.kopya : 0;
    return kopya > 0 && !i.atlanan.some((a) => a.satir === n) ? [{ s, n, kopya }] : [];
  });
  const simdi = etiketUrunleri(cikan.map((c) => c.s.productId));
  for (const { s, n, kopya } of cikan) {
    const neden = degisti(s, simdi.get(s.productId));
    if (neden) i.atlanan.push({ productId: s.productId, ad: s.ad, neden, satir: n, gonderilen: kopya });
  }
  const giden = is.satirlar.filter((_, n) => {
    const atlandi = i.atlanan.find((a) => a.satir === n);
    return atlandi ? atlandi.gonderilen > 0 : n < i.satir || (n === i.satir && i.kopya > 0);
  });
  const indirimli = giden.filter((s) => s.eski !== null).length;
  const eskiFiyatli = i.atlanan.filter((a) => a.gonderilen > 0).length;
  const basilmayan = is.atlanan.length + i.atlanan.filter((a) => a.gonderilen < is.satirlar[a.satir]!.kopya).length;
  Object.assign(i, { asama, neden: null, ucusta: false });
  const fx = new Effects();
  tx((t) => {
    setSyncState(ETIKET_ILERLEME_KEY, i);
    const son: KapaliIs = { id: is.id, asama, gonderilen: i.gonderilen, toplam: is.toplam, at: is.at };
    setSyncState(ETIKET_SON_ISLER_KEY, [son, ...(getSyncState<KapaliIs[]>(ETIKET_SON_ISLER_KEY) ?? []).filter((x) => x.id !== is.id)].slice(0, SON_IS_SAYISI));
    fx.audit(t, {
      userId: is.userId,
      action: 'etiket.basim',
      entity: 'etiket',
      entityId: is.id,
      message: `Etiket basımı ${SONUC_ADI[asama]}: yazıcıya ${i.gonderilen} / ${is.toplam} etiket gönderildi, ${giden.length} ürün${indirimli ? `, ${indirimli} indirimli` : ''}${eskiFiyatli ? `; ${eskiFiyatli} ürün baskı sırasında değişti, etiketi geçersiz` : ''}`,
      data: { sonuc: asama, gonderilen: i.gonderilen, toplam: is.toplam, urun: giden.length, indirimli, basilmayan, eskiFiyatli },
    });
    fx.emit({ topic: 'etiket', kind: 'is' });
  });
  fx.flush();
}

/** Ekranın açılış yanıtı. Yalnız yerel veritabanı: panele ya da siteye istek atmaz */
export function etiketEkrani(): EtiketEkraniDTO {
  const panel = panelMenuDurumu();
  const site = getSyncState<{ lastSuccessAt?: number }>('laffogato.menu')?.lastSuccessAt ?? null;
  // Önce iş: sunucu yazım sürerken kapandıysa ilk okuma yarım etiketi yazıcıya yazar
  const is = etiketIsi();
  return {
    yazici: etiketYaziciDurumu(),
    ayar: etiketAyariDTO(),
    is,
    urunlerAlindi: panel.kip === 'site' ? site : panel.lastSuccessAt,
    gunAcik: panel.gunAcik === true,
  };
}
