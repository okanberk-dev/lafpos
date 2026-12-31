import { type BaskiOlcusu, type Etiket, IS_ETIKET_EN_COK } from '@shared/etiket';
import { etiketCiz, rasterAyarla } from '@shared/etiket-cizim';
import { type EtiketDili, etiketBaytlari } from '@shared/etiket-dil';
import type { AtlamaNedeni, AtlananDTO, BeklemeNedeni, DegisenFiyatDTO, EtiketEkraniDTO, EtiketIsAsamasi, EtiketIsiDTO, EskiFiyat, SilinenEtiketDTO } from '@shared/etiket-ekrani';
import { tx, type Tx } from '../db/client';
import type { AuthUser } from '../lib/auth';
import { Effects } from '../lib/effects';
import { etiketAyari, kayitliOlcu, type YaziciKimlikKaydi, yarimMi } from '../lib/etiket-ayar';
import { adlariyla, type BellekObegi, bellegeEkle, bellekBirak, bellekEtiketi, bellekSilindi, bellekSilinecek, bellektekiler, bellekteKopanlar, bellekYanitlandi, bellekYanitli, bosalmaz, isinBellegi, kaybolunca, nedensizDurdu, sayacDurdu, sayiTopla } from '../lib/etiket-bellek';
import { EtiketKopruError } from '../lib/etiket-kopru';
import { conflict, HttpError, ileti } from '../lib/http';
import { ulid } from '../lib/ids';
import { kasadaEkAcik } from '../lib/profil-kapisi';
import { getSyncState, setSyncState } from '../lib/settings';
import { panelMenuDurumu } from '../sync/panel-menu';
import { eskiFiyat, etiketKur, etiketUrunleri, sayisiGizliler, urunAdi, urunEskisi } from './etiket';
import { type RafAni, rafAni, rafaDondur, rafaYaz, rafKayitlari } from './etiket-raf';
import { gorulenIs, mesgulHatasi, stokAdediGorur } from './etiket-stok';
import { ayniYazici, type BagliYazici, bagliYazici, bellegiBosalt, cozunurlukBilinmiyor, dilBilinmiyor, etiketAyariDTO, etiketDurumuSor, etiketYayinla, etiketYaz, etiketYaziciDurumu, etiketYazimiBirak, isKilidi, istekBekliyor, silinmesiGerekince, siraAl, soruSur, SURELER, yarimEtiket, yarimEtiketYaz, yaziciBos, yaziciBosalinca, yaziciDolu, yaziciYok, zebraNedeni } from './etiket-yazici';

/**
 * Etiket baskı işi. Aynı anda tek iş; ürün gönderilmeden hemen önce kayıttan yeniden okunur, fiyatı kişinin onayladığından
 * başkaysa o ürün basılmaz ve listelenir: etikette kasanın almadığı bir fiyat olmaz. Yazıcıya giden baytlar geri alınmaz:
 * öbek yazıcıda beklerken (kâğıt bitti) ya da iş bitmeden ürün değişirse çıkan etiket sayısıyla listelenir, yeniden
 * basılması gerekir.
 * Kopyalar en çok beşerlik öbeklerle gider, iptal çabuk geçer.
 *
 * Kaç etiketinin kaldığını söyleyen Zebra'da (server/lib/etiket-bellek.ts) iş yazıcının belleğini doldurmaz: içinde beşten az
 * etiket kalınca sıradaki öbek gider, durdurulunca en çok on etiket daha çıkar. Susarsa (kâğıt bitti, kapak açık) hiçbir şey
 * gönderilmez, düzelince sürer. Bellekteki etiketin fiyatı değişirse bellek hemen silinir: değişen ürün listelenir, süren işin
 * öbür etiketleri yeniden gider (birkaçı iki kez çıkabilir, eski fiyatla hiç çıkmaz). Son öbek gidince iş kapanır, sonraki iş
 * beklemez; yazıcıda kalanları arkadaki izleme (`izle`) çıkana dek sürdürür. Kaç etiketin çıktığı bilinmiyorsa söylenir.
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
/** Yazıcıda bundan az etiket varken sıradaki öbek sorulmadan gider */
const YAZICIDA_EN_COK = 5;
export { SURELER };

export interface IsSatiri {
  productId: string;
  kopya: number;
  /** Kişinin gördüğü fiyat: yalnız karşılaştırılır */
  fiyat: number;
  eski?: EskiFiyat | null;
  /** Sayı stoktan geldi; yalnız stok yetkisi olandan sayılır */
  stoktan?: boolean;
  /** Kişi raftaki etiketleri sayıp sayısını yazdı (`sayisiGizliler`) */
  sayildi?: boolean;
}

interface IsKaydi {
  id: string;
  userId: string;
  at: number;
  /** `son`: eski fiyat panelin değil, ürünün son etiketinin */
  satirlar: { productId: string; ad: string; kopya: number; fiyat: number; eski: number | null; son?: true; stoktan?: true }[];
  toplam: number;
  /** Baştan basılmayanlar (fiyatı 0, artık satışta değil) */
  atlanan: Omit<AtlananDTO, 'gonderilen' | 'belirsiz'>[];
}

interface Obek {
  satir: number;
  kopya: number;
  adet: number;
  /** Öbekten önce gönderilen etiket */
  once: number;
  /** Ürünün raftaki etiketleri öbekten önce: çıkmadığı anlaşılırsa kaydı buna döner */
  raf?: RafAni;
  /** Ürünün liste fiyatı öbek giderken */
  liste?: number | null;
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
  atlanan: (Omit<AtlananDTO, 'belirsiz'> & { satir: number; gonderilen: number; belirsiz?: number })[];
  /** Yarıda kalırken yazıcının belleğinde olup çıktığı bilinmeyen öbekler; yoksa yazıcı sayı söylemiyor (`son` sorulur) */
  bellekte?: Obek[];
  /** Öbek, sayısını söyleyen yazıcıya gitti (`izli`) */
  izli?: boolean;
  /** Satırın, yazıcının belleğinden silinen kopyaları: silinmeden kaçının çıktığı bilinmez */
  belirsiz?: Record<number, number>;
  /** Kapanan işin (ya da önceki işlerin) fiyat değişince silinen, yeniden basılmayan etiketleri */
  silinen?: SilinenEtiketDTO[];
  /** Çıktığını yazıcının bildirmediği etiketler */
  bilinmeyen?: BellekObegi[];
  /**
   * `silinen` ve `bilinmeyen`den kişinin daha görmediği (kartı kapatmadı, listeye almadı): sonraki işin kartında da yazar
   * (`etiketIsiGoruldu`). Kapanan işin fiyatı değişip silinen etiketleri de buradadır (`degisti`)
   */
  tasinan?: { silinen: SilinenEtiketDTO[]; bilinmeyen: BellekObegi[] };
}

type KapaliIs = Pick<Ilerleme, 'id' | 'asama' | 'gonderilen'> & { toplam: number; at: number; stoktan?: true };

/** Bu süreçte süren iş; kayıtta sürüyor görünen ama burada olmayan iş yarıda kalmıştır */
let kosan: {
  id: string;
  i: Ilerleme;
  iptal: boolean;
  /** Yazıcı kapanıp boş döndü: işin çıkıp çıkmadığı bilinmeyen öbekleri (`kaybolunca`) */
  kayip: BellekObegi[];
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
  yayinla(hemen);
}

function yayinla(hemen = false): void {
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

function yaridaBirak(i: Ilerleme, yarim: boolean, kayip: readonly BellekObegi[] = []): void {
  const bellekte = i.izli ? [...kayip, ...(isinBellegi(i.id) ?? []).filter((o) => !o.bakildi)].map(({ satir, kopya, adet, once, raf }) => ({ satir, kopya, adet, once, raf })) : undefined;
  Object.assign(i, { asama: 'yarida', neden: null, bellekte });
  tx(() => {
    setSyncState(ETIKET_ILERLEME_KEY, i);
    if (yarim && i.yazici) yarimEtiketYaz(i.yazici, true);
  });
  etiketYayinla('is');
}

/** Sayısı stoktan gelen satırın eki; öbüründe anahtar yok, yanıt ve kayıt eskisi gibi */
const stoktanEki = (s: { stoktan?: boolean } | undefined): { stoktan?: true } => (s?.stoktan ? { stoktan: true } : {});

/**
 * Durdurulan işte basılmayı bekleyenler ve kapanan işlerin yazıcıdan silinenleri. Fiyatı değişen ürünün çıkan etiketi
 * geçersizdir: bütün sayısı kalır. Süren işin basacakları kalan sayılmaz, onları iş kendisi basar
 */
function kalanlar(is: IsKaydi, i: Ilerleme): EtiketIsiDTO['kalan'] {
  if (i.asama !== 'iptal' && !i.silinen?.length) return [];
  const kalan = is.satirlar.flatMap((s, n) => {
    const atlandi = i.atlanan.find((a) => a.satir === n);
    const kopya = atlandi ? (atlandi.neden === 'degisti' ? s.kopya : 0) : acik(i) || n < i.satir ? 0 : n === i.satir ? s.kopya - i.kopya : s.kopya;
    return kopya > 0 ? [{ productId: s.productId, ad: s.ad, eski: s.eski !== null, ...sayiTopla(undefined, { kopya, stoktan: s.stoktan }) }] : [];
  });
  for (const s of i.silinen ?? []) {
    const ayni = kalan.find((k) => k.productId === s.productId);
    if (ayni) Object.assign(ayni, sayiTopla(ayni, s));
    else kalan.push({ productId: s.productId, ad: s.ad, eski: s.eski, ...sayiTopla(undefined, s) });
  }
  return kalan.map(({ ad, ...k }) => (k.stoktan ? { ...k, ad } : k));
}

/** Öbek yazıcıya giderken yarıda kaldı: sayısı daha eklenmedi */
const ucusta = (i: Ilerleme) => !!i.son && i.satir === i.son.satir && i.kopya === i.son.kopya;
/** Yarıda kalan işte çıkıp çıkmadığı sorulan öbekler, sırayla. Sayısını söyleyen yazıcıda belleğinde kalanlar, öbüründe son öbek */
const sorulacaklar = (i: Ilerleme): Obek[] => (i.bellekte ? [...i.bellekte, ...(ucusta(i) ? [i.son!] : [])] : i.son ? [i.son] : []);

function sonEtiketi(is: IsKaydi, i: Ilerleme): EtiketIsiDTO['sonEtiket'] {
  if (i.asama !== 'yarida') return null;
  const adlar = adlariyla(sorulacaklar(i).map((o) => ({ ...is.satirlar[o.satir]!, adet: o.adet })));
  const son = adlar.pop();
  return son ? { ...son, ...(adlar.length ? { once: adlar } : {}) } : null;
}

const bilinmeyenler = (i: Ilerleme) => adlariyla([...(i.bilinmeyen ?? []), ...(i.asama === 'yarida' ? [] : bellekteKopanlar())]);

/**
 * Çıktığı bilinmeyenler kartta ve kişi görene dek sonraki işlerde yazar. Rafta sayılmazlar: ürün listede kalır, en kötü bir
 * etiket iki kez basılır
 */
function bilinmezYaz(i: Ilerleme, obekler: readonly BellekObegi[]): void {
  if (!obekler.length) return;
  tx((t) => rafaDondur(t, obekler));
  i.bilinmeyen = [...(i.bilinmeyen ?? []), ...obekler];
  i.tasinan = { silinen: i.tasinan?.silinen ?? [], bilinmeyen: [...(i.tasinan?.bilinmeyen ?? []), ...obekler] };
}

/** Aynı ürünün silinenleri tek satırda */
function silinenEkle(onceki: readonly SilinenEtiketDTO[], yeni: readonly SilinenEtiketDTO[]): SilinenEtiketDTO[] {
  const m = new Map(onceki.map((s) => [s.productId, s]));
  for (const y of yeni) {
    const s = m.get(y.productId);
    m.set(y.productId, { ...y, ...sayiTopla(s, y), degisti: y.degisti || !!s?.degisti });
  }
  return [...m.values()];
}
/** Yazıcıda daha çıkmamış etiket. Sayısını söylemeyen yazıcıda bilinmez: 0 */
const yazicidakiler = (): number => {
  const y = bagliYazici();
  return y && izli(y) && bellektekiler().length ? bellekEtiketi() : 0;
};

const sayilariStoktan = (is: IsKaydi) => ({ stoktan: is.satirlar.some((s) => s.stoktan) });

/** Kapanan işin son görülen kaybı ve işareti: kayıp artınca işaret değişir (rastgele, kaç etiket olduğunu söylemez) */
const ETIKET_KAYIP_KEY = 'etiket.kayip';
function kayipIsareti({ id, asama, atlanan, silinen, bilinmeyen }: EtiketIsiDTO): { kayipIsareti?: string } {
  if (asama !== 'bitti' && asama !== 'iptal') return {};
  const sayi = [...atlanan.map((a) => a.gonderilen + a.belirsiz), ...silinen.map((s) => s.kopya), ...bilinmeyen.map((b) => b.kopya)].reduce((x, n) => x + n, 0);
  const son = getSyncState<{ is: string; sayi: number; isaret: string }>(ETIKET_KAYIP_KEY);
  const onceki = son?.is === id ? son : { sayi: 0, isaret: '' };
  const isaret = sayi > onceki.sayi ? ulid() : onceki.isaret;
  if (onceki.sayi !== sayi) setSyncState(ETIKET_KAYIP_KEY, { is: id, sayi, isaret });
  return sayi ? { kayipIsareti: isaret } : {};
}

const dto = (is: IsKaydi, i: Ilerleme): EtiketIsiDTO => {
  const d = isDTO(is, i);
  return { ...d, ...kayipIsareti(d) };
};
const isDTO = (is: IsKaydi, i: Ilerleme): EtiketIsiDTO => ({
  id: is.id,
  at: is.at,
  asama: i.asama,
  neden: i.neden ?? (i.asama === 'bitti' || i.asama === 'iptal' ? (izleyen?.neden ?? null) : null),
  gonderilen: i.gonderilen,
  toplam: is.toplam,
  sonEtiket: sonEtiketi(is, i),
  iptalEdiliyor: kosan?.id === is.id && kosan.iptal,
  atlanan: [...is.atlanan.map((a) => ({ ...a, gonderilen: 0, belirsiz: 0 })), ...i.atlanan.map(({ productId, ad, neden, gonderilen, belirsiz = 0 }) => ({ productId, ad, neden, gonderilen, belirsiz }))],
  satirlar: is.satirlar.map((s) => ({ productId: s.productId, kopya: s.kopya, eski: s.eski !== null, ...stoktanEki(s) })),
  kalan: kalanlar(is, i),
  yazicida: yazicidakiler(),
  ...(bellektekiler().some((o) => o.stoktan) ? { yazicidaStoktan: true as const } : {}),
  yinelenen: Object.entries(i.belirsiz ?? {}).reduce((n, [satir, adet]) => (i.atlanan.some((a) => a.satir === Number(satir)) ? n : n + adet), 0),
  silinen: i.silinen ?? [],
  bilinmeyen: bilinmeyenler(i),
  ...stoktanEki(sayilariStoktan(is)),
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
  return k ? { id, at: k.at, asama: k.asama, neden: null, gonderilen: k.gonderilen, toplam: k.toplam, sonEtiket: null, iptalEdiliyor: false, atlanan: [], satirlar: [], kalan: [], yazicida: 0, yinelenen: 0, silinen: [], bilinmeyen: [], ...stoktanEki(k) } : null;
}

/** Yeni iş: denetler, kaydeder ve başlatır; baskı arkada sürer */
export const etiketIsiBaslat = (user: AuthUser, g: IsIstegi): Promise<EtiketIsiDTO> => siraAl(() => isBaslat(user, g));

interface IsIstegi {
  id: string;
  ruloSurumu: number;
  satirlar: readonly IsSatiri[];
}

function isBaslat(user: AuthUser, g: IsIstegi): EtiketIsiDTO {
  const k = oku();
  if (k?.is.id === g.id) return dto(k.is, k.i);
  const kapali = kapaliIs(g.id);
  if (kapali) return kapali;
  if (k && acik(k.i)) throw mesgulHatasi(user, dto(k.is, k.i));
  yaziciBos();
  const istenen = g.satirlar.reduce((n, s) => n + s.kopya, 0);
  if (istenen > IS_ETIKET_EN_COK) throw new HttpError(400, ileti('hata.etiket_cok', { n: IS_ETIKET_EN_COK }), 'etiket_cok');
  yaziciHazir();
  if (g.ruloSurumu !== etiketAyari().surum) throw conflict(ileti('hata.rulo_degisti'), 'rulo_degisti');

  const urunler = etiketUrunleri(g.satirlar.map((s) => s.productId));
  const raf = rafKayitlari(g.satirlar.map((s) => s.productId));
  const is: IsKaydi = { id: g.id, userId: user.id, at: Date.now(), satirlar: [], toplam: 0, atlanan: [] };
  const degisen: DegisenFiyatDTO[] = [];
  const gorur = stokAdediGorur(user);
  // Sürümden önce açılmış sekme sayının stoktan geldiğini söylemez: raftaki stoktan sayının aynısı öyle sayılır
  const raftakiSayi = (id: string, kopya: number) => (['urun', 'indirim'] as const).some((tur) => raf.get(id)?.[tur]?.kopya === kopya && raf.get(id)?.[tur]?.stoktan);
  for (const s of g.satirlar) {
    const p = urunler.get(s.productId);
    if (!p || p.price <= 0) {
      is.atlanan.push({ productId: s.productId, ad: p?.name ?? urunAdi(s.productId) ?? '', neden: p ? 'sifir' : 'yok' });
      continue;
    }
    const eski = urunEskisi(p, raf.get(p.id));
    if (p.price !== s.fiyat || (s.eski && s.eski.tutar !== eski?.tutar)) degisen.push({ productId: p.id, fiyat: p.price, eski });
    is.satirlar.push({ productId: p.id, ad: p.name, kopya: s.kopya, fiyat: p.price, eski: s.eski && eski ? eski.tutar : null, ...(s.eski && eski?.kaynak === 'son' ? { son: true as const } : {}), ...stoktanEki({ stoktan: gorur && (s.stoktan || raftakiSayi(p.id, s.kopya)) }) });
    is.toplam += s.kopya;
  }
  if (degisen.length) throw new HttpError(409, ileti('hata.fiyat_degisti'), 'fiyat_degisti', { satirlar: degisen });
  if (!gorur) {
    const gizliler = sayisiGizliler([...urunler.values()].filter((p) => p !== null), raf);
    if (g.satirlar.some((s) => !s.sayildi && gizliler.has(s.productId))) throw conflict(ileti('hata.etiket_sayilmali'), 'etiket_sayilmali');
  }
  if (!is.satirlar.length) throw conflict(ileti('hata.etiket_bos'), 'etiket_bos');

  const i: Ilerleme = { id: is.id, asama: 'suruyor', neden: null, surum: g.ruloSurumu, satir: 0, kopya: 0, gonderilen: 0, son: null, ucusta: false, atlanan: [] };
  // Önceki işin, kapandıktan sonra yazıcıdan silinen ya da çıktığı bilinmeyen etiketleri: kişi daha görmemiş olabilir
  const tasinan = k?.i.tasinan;
  if (tasinan) Object.assign(i, { tasinan, silinen: tasinan.silinen, bilinmeyen: tasinan.bilinmeyen });
  tx(() => {
    setSyncState(ETIKET_IS_KEY, is);
    setSyncState(ETIKET_ILERLEME_KEY, i);
  });
  etiketYayinla('is');
  baslat(is, i);
  return dto(is, i);
}

/**
 * Kişi işin silinen ve çıktığı bilinmeyen etiketlerini gördü: kartta kalırlar, sonraki işe taşınmazlar. `productIds`: listeye
 * geri aldıkları (verilmezse kartı kapattı, hepsi). Stok yetkisi olmayan stoktan gelen sayıyı görmedi: o yanı sonraki işte de yazar
 */
export function etiketIsiGoruldu(user: AuthUser, id: string, productIds?: readonly string[]): EtiketIsiDTO {
  const k = oku();
  if (k?.is.id !== id) throw new HttpError(404, ileti('hata.etiket_is_yok'), 'not_found');
  // Süren işin ilerlemesi bellektedir, kayıttaki ezilir
  const i = kosan?.id === id ? kosan.i : k.i;
  if (i.tasinan) {
    const kalir = (x: { productId: string }) => !!productIds && !productIds.includes(x.productId);
    const gormedi = (x: { stoktan?: true }) => !!x.stoktan && !stokAdediGorur(user);
    const silinen = i.tasinan.silinen.flatMap((s) => {
      if (kalir(s)) return [s];
      const { elle = 0, ...stokYani } = s;
      return gormedi(s) ? [{ ...stokYani, kopya: s.kopya - elle }] : [];
    });
    const bilinmeyen = i.tasinan.bilinmeyen.filter((o) => kalir(o) || gormedi(o));
    i.tasinan = silinen.length || bilinmeyen.length ? { silinen, bilinmeyen } : undefined;
    setSyncState(ETIKET_ILERLEME_KEY, i);
  }
  return dto(k.is, i);
}

/** Yarıda kalan işi sürdürür; son etiket çıkmadıysa son öbek yeniden basılır */
export const etiketIsiSurdur = (id: string, sonEtiketCikti: boolean): Promise<EtiketIsiDTO> => siraAl(() => isSurdur(id, sonEtiketCikti));

function isSurdur(id: string, sonEtiketCikti: boolean): EtiketIsiDTO {
  const k = oku();
  if (k?.is.id !== id) throw new HttpError(404, ileti('hata.etiket_is_yok'), 'not_found');
  const { is, i } = k;
  // Çift dokunuş: iş zaten sürüyor
  if (i.asama !== 'yarida') return dto(is, i);
  yaziciBos();
  yaziciHazir();
  const sorulan = sorulacaklar(i);
  if (sorulan.length && i.bellekte) bellekYanitlandi(bagliYazici()!, i.id, sonEtiketCikti);
  tx((t) => {
    const [ilk] = sorulan;
    if (ilk) {
      // Basılırken atlanan satır son öbekten sonraysa yerinde kalır
      if (sonEtiketCikti) {
        if (ucusta(i)) gonderildi(t, is, i, i.son!.adet);
      } else {
        geriAl(i, ilk);
        rafaDondur(t, sorulan.map((o) => ({ productId: is.satirlar[o.satir]!.productId, raf: o.raf })));
      }
    }
    Object.assign(i, { asama: 'suruyor', neden: null, surum: etiketAyari().surum, son: null, ucusta: false, bellekte: undefined, izli: undefined });
    setSyncState(ETIKET_ILERLEME_KEY, i);
  });
  yayinla(true);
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
  if (i.asama === 'yarida') {
    // Sorusu yanıtlanmadan bırakılan işin etiketleri: yazıcıda durabilenler izlenir, öbürlerinin çıktığı bilinmez
    const icerde = isinBellegi(i.id) ?? [];
    const kayip = sorulacaklar(i).filter((o) => i.izli && !icerde.some((b) => b.once === o.once));
    bilinmezYaz(i, kayip.map((o) => ({ ...is.satirlar[o.satir]!, ...o, is: is.id })));
    Object.assign(i, { bellekte: undefined, son: null });
    kapat(is, i, 'iptal');
    yaziciyiIzle();
  }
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

/** Ürünün kaydı işteki satırdan ayrıldıysa nedeni. Son etiketten gelen eski fiyat, panel başka bir tutar göndermedikçe geçerlidir */
const degisti = (s: Pick<IsKaydi['satirlar'][number], 'fiyat' | 'eski' | 'son'>, p: ReturnType<typeof urunOku>): AtlamaNedeni | null =>
  !p ? 'yok' : p.price <= 0 ? 'sifir' : p.price !== s.fiyat || (s.eski !== null && (eskiFiyat(p) ?? (s.son ? s.eski : null)) !== s.eski) ? 'degisti' : null;

/** Sıradaki satır bu haliyle (artık) basılmaz: ondan giden kopyayla listelenir */
function atla(is: IsKaydi, i: Ilerleme, neden: AtlamaNedeni): void {
  const { productId, ad } = is.satirlar[i.satir]!;
  i.atlanan.push({ productId, ad, neden, satir: i.satir, gonderilen: i.kopya, belirsiz: i.belirsiz?.[i.satir] });
  Object.assign(i, { satir: i.satir + 1, kopya: 0 });
}

/**
 * Öbek yazıcıya geçti: ürünün raftaki etiketi artık odur. Yazıcıda beklerken ürün değiştiyse etiketler eski halini taşır: satır
 * orada biter ve listelenir
 */
function gonderildi(t: Tx, is: IsKaydi, i: Ilerleme, adet: number): void {
  const s = is.satirlar[i.satir]!;
  i.kopya += adet;
  i.gonderilen += adet;
  rafaYaz(t, { productId: s.productId, fiyat: s.fiyat, eski: s.eski, kaynak: s.eski === null ? null : s.son ? 'son' : 'panel', kopya: i.kopya, adet, kalan: Math.max(0, s.kopya - i.kopya), is: `${is.id}:${i.satir}`, liste: i.son?.liste, userId: is.userId, ...stoktanEki(s) });
  const neden = degisti(s, urunOku(s));
  if (neden) atla(is, i, neden);
  else if (i.kopya >= s.kopya) Object.assign(i, { satir: i.satir + 1, kopya: 0 });
}

/** İş bu öbeğe geri döner: o ve sonrakiler yeniden basılır */
const geriAl = (i: Ilerleme, { satir, kopya, once }: Obek) => Object.assign(i, { satir, kopya, gonderilen: once, atlanan: i.atlanan.filter((a) => a.satir < satir) });

const izli = (y: BagliYazici) => y.dil === 'zpl' && bellekYanitli(y.yol);

/** Yazıcının belleğindeki etiketlerden ürünü artık öyle olmayanlar (fiyatı değişti, satıştan kalktı) */
function bellektekiDegisenler(): BellekObegi[] {
  const obekler = bellektekiler();
  if (!obekler.length) return [];
  const urunler = etiketUrunleri(obekler.map((o) => o.productId));
  return obekler.filter((o) => degisti(o, urunler.get(o.productId)));
}

/** Bellek her şeyden önce silinir: içindeki bir etiketin fiyatı değişti ya da kişi "çıkmadı" dedi */
const silinmeli = (): boolean => bellekSilinecek() || bellektekiDegisenler().length > 0;
silinmesiGerekince(silinmeli);
/** Bu yazıcınınki silinmeli. "Çıkmadı" denen etiketleri, sonradan yanıt vermez olan yazıcı da tutuyor olabilir */
const silinir = (y: BagliYazici): boolean => (izli(y) ? silinmeli() : y.dil === 'zpl' && bellekSilinecek());

/**
 * Yazıcının belleğini siler. Silinenler (önceki işinkiler de) işin kaydına geçer: süren işte yeniden gider, kapananda
 * listelenir
 */
async function bellegiSil(y: BagliYazici, kayit: () => { is: IsKaydi; i: Ilerleme } | null): Promise<void> {
  const silinen = await bellegiBosalt(y);
  if (!silinen.length) return;
  const k = kayit();
  tx((t) => {
    rafaDondur(t, silinen);
    if (!k) return;
    silinenleriYaz(k.is, k.i, silinen);
    setSyncState(ETIKET_ILERLEME_KEY, k.i);
  });
  yayinla(true);
}

/** İşin daha gitmemiş sayılan öbeği: kişi "çıkmadı" dedi, iş ona zaten döndü */
const donuldu = (i: Ilerleme, o: Obek) => o.satir > i.satir || (o.satir === i.satir && o.kopya >= i.kopya);

/**
 * Yazıcının belleğinden silinen öbekler: süren ya da yarıda kalan iş ilkine geri döner, değişmeyenler yeniden gider. Kapanan
 * işte ve önceki işlerin etiketlerinde yalnız listelenir. Silinmeden hangilerinin çıktığı bilinmez. İşin zaten döndüğü öbekler
 * (`donuldu`) basılacaklarda sayılıdır, silinenlere eklenmez
 */
function silinenleriYaz(is: IsKaydi, i: Ilerleme, obekler: readonly BellekObegi[]): void {
  const bizim = obekler.filter((o) => o.is === is.id);
  /** Kapanan işin fiyatı değişenleri: bu kartta `atlanan`da, sonraki işinkinde silinenlerde yazar */
  const degisen: SilinenEtiketDTO[] = [];
  const listele = new Set(obekler.filter((o) => o.is !== is.id));
  const satirda = new Map<number, number>();
  for (const o of bizim) satirda.set(o.satir, (satirda.get(o.satir) ?? 0) + o.adet);
  if (acik(i)) {
    if (bizim.length) {
      if (!donuldu(i, bizim[0]!)) geriAl(i, bizim[0]!);
      Object.assign(i, { son: null, bellekte: i.bellekte && [] });
    }
  } else {
    const urunler = etiketUrunleri(bizim.map((o) => o.productId));
    for (const [satir, adet] of satirda) {
      const s = is.satirlar[satir]!;
      const neden = degisti(s, urunler.get(s.productId));
      const giden = i.atlanan.find((a) => a.satir === satir)?.gonderilen ?? (satir < i.satir ? s.kopya : satir === i.satir ? i.kopya : 0);
      const gidenden = bizim.reduce((n, o) => (o.satir === satir && !donuldu(i, o) ? n + o.adet : n), 0);
      if (neden) {
        i.atlanan = [...i.atlanan.filter((a) => a.satir !== satir), { productId: s.productId, ad: s.ad, neden, satir, gonderilen: Math.max(0, giden - gidenden), belirsiz: adet + (i.belirsiz?.[satir] ?? 0) }];
        degisen.push({ productId: s.productId, ad: s.ad, kopya: adet, eski: s.eski !== null, degisti: true, ...stoktanEki(s) });
      } else for (const o of bizim) if (o.satir === satir && !donuldu(i, o)) listele.add(o);
    }
  }
  // Kapanan işin değişmeyen etiketleri yeniden gitmez: silinenlerde sayılır, yinelenende değil
  for (const o of bizim) if (acik(i) || (donuldu(i, o) && !i.atlanan.some((a) => a.satir === o.satir))) (i.belirsiz ??= {})[o.satir] = (i.belirsiz[o.satir] ?? 0) + o.adet;
  const urunler = etiketUrunleri([...listele].map((o) => o.productId));
  const silinen = [...listele].map((o) => ({ productId: o.productId, ad: o.ad, kopya: o.adet, eski: o.eski !== null, degisti: !!degisti(o, urunler.get(o.productId)), ...stoktanEki(o) }));
  if (silinen.length) i.silinen = silinenEkle(i.silinen ?? [], silinen);
  if (silinen.length || degisen.length) i.tasinan = { silinen: silinenEkle(i.tasinan?.silinen ?? [], [...silinen, ...degisen]), bilinmeyen: i.tasinan?.bilinmeyen ?? [] };
}

const bekle = (ms: number) =>
  new Promise<void>((tamam) => {
    const z = setTimeout(tamam, ms);
    // İzleme sunucunun kapanmasını bekletmez
    if (!kosan) z.unref?.();
    else {
      kosan.uyan = () => {
        clearTimeout(z);
        tamam();
      };
    }
  });

/**
 * Yazıcı beklerken (kâğıt, kapak) geçen süre: bellek silinecekse (`silinmeli`) ya da silinmesi onaylanmadıysa hemen biter.
 * Kâğıt takılınca eski fiyat çıkmasın
 */
async function fiyatiIzleyerekBekle(y: BagliYazici, ms: number, dur: () => boolean): Promise<void> {
  const son = Date.now() + ms;
  do await bekle(Math.min(SURELER.hiz, ms));
  while (Date.now() < son && !dur() && !(izli(y) && bellekSilindi()) && !silinir(y));
}

const baslat = (is: IsKaydi, i: Ilerleme) => {
  // İşin kendisi hata fırlatmaz; veritabanı kapanırken (sunucu duruyor) kalan hata süreci düşürmez, iş açılışta yarıda görünür
  kos(is, i).catch((e) => console.error('[etiket] iş kapatılamadı:', e instanceof Error ? e.message : e));
};

/** İşi yürütür. Hata fırlatmaz: yazılamayan iş yarıda kalır */
async function kos(is: IsKaydi, i: Ilerleme): Promise<void> {
  const bu: NonNullable<typeof kosan> = { id: is.id, i, iptal: false, kayip: [], yazim: null, takildi: false, uyan: null };
  kosan = bu;
  isKilidi(true);
  /** Yazıcı bu işte dilindeki soruya yanıt vermediyse bir daha sorulmaz (her soru beklemeyle geçer) */
  let sorulur = true;
  /** Zebra kâğıtsızken ya da kapağı açıkken susar: neden ya da USB kapısındaki hata kalkınca bir kez daha sorulur */
  let nedenliSustu: 'neden' | 'hata' | null = null;
  /** Sayısını söyleyen yazıcıda (`izli`): sayı bu işte okundu mu, üst üste yanıtsız kalan soru */
  let taze = false;
  let yanitsiz = 0;
  /** Bu koşuda giden etiket ve sıradaki öbeğin en çok kopyası */
  let giden = 0;
  let sinir = OBEK;
  let baytlar = null as { anahtar: string; ver: (kopya: number) => Uint8Array } | null;
  const beklemeyeAl = (neden: BeklemeNedeni | null) => {
    const asama = neden ? 'bekliyor' : 'suruyor';
    if (i.asama === asama && i.neden === neden) return;
    Object.assign(i, { asama, neden });
    yaz(i, true);
  };
  const durdur = () => {
    bilinmezYaz(i, bu.kayip);
    kapat(is, i, 'iptal');
  };
  /** Belleği siler; silinemediyse (komut takıldı, yazıcı çıkarıldı) iş kapanır ve `false` döner */
  const sil = async (y: BagliYazici): Promise<boolean> => {
    try {
      await bellegiSil(y, () => ({ is, i }));
      return true;
    } catch (e) {
      if (!(e instanceof EtiketKopruError)) throw e;
      if (bu.iptal) durdur();
      else yaridaBirak(i, false);
      return false;
    }
  };
  try {
    // Son öbek gidince iş kapanır; o anda yazıcıdaki bir etiketin fiyatı değiştiyse önce o silinir
    const surer = () => {
      if (i.satir < is.satirlar.length) return true;
      const y = bagliYazici();
      return !!y && silinir(y);
    };
    while (surer()) {
      // Çizim etiket başına 11 ms (300 dpi'da daha uzun) sürer: her öbekten önce sıradaki istekler yanıtlanır (satış uzun listeyi beklemez)
      await new Promise((r) => setTimeout(r, 0));
      if (bu.iptal) return durdur();
      const y = bagliYazici();
      if (!y?.dil || !y.dpi || bu.kayip.length) return yaridaBirak(i, false, bu.kayip);
      if (silinir(y)) {
        // Eski fiyat ve yeniden basılacak etiket yazıcıdan çıkmasın: durumu sorulmadan, kâğıt beklenmeden silinir
        if (!(await sil(y))) return;
        taze = false;
        continue;
      }
      sinir = OBEK;
      if (!taze || !izli(y) || bellekSilindi() || bellekEtiketi() >= YAZICIDA_EN_COK) {
        const soruldu = Date.now();
        const d = await etiketDurumuSor(y.yol, y.dil, sorulur || izli(y));
        const soruSuresi = Date.now() - soruldu;
        if (sorulur && !d.yanitli && !d.tutuluyor) {
          sorulur = false;
          nedenliSustu = y.dil !== 'zpl' ? null : d.neden ? 'neden' : d.hata ? 'hata' : null;
        }
        // Yanıt beklenirken yazıcı değişmiş olabilir: baştan bakılır
        if (!ayniYazici(y) || bu.kayip.length) continue;
        if (i.surum !== undefined && i.surum !== etiketAyari().surum) return yaridaBirak(i, false);
        if (d.neden) {
          [taze, yanitsiz] = [false, 0];
          beklemeyeAl(d.neden);
          await fiyatiIzleyerekBekle(y, SURELER.bekleme, () => bu.iptal);
          continue;
        }
        if (bu.iptal) return durdur();
        if (nedenliSustu && !(nedenliSustu === 'hata' && d.hata)) {
          [sorulur, nedenliSustu] = [true, null];
          continue;
        }
        if (izli(y)) {
          taze = d.sayili;
          // Başka programın tuttuğu yazıcıya yazım da ulaşmaz: denenir, hatası söylenir
          if (!d.sayili && (!d.tutuluyor || bellekSilindi())) {
            // Tek yanıtsız soru yazıcının susması sayılmaz
            if (yanitsiz++) beklemeyeAl('yanit');
            await fiyatiIzleyerekBekle(y, yanitsiz > 1 ? SURELER.bekleme : SURELER.hiz, () => bu.iptal);
            continue;
          }
          yanitsiz = 0;
          const dolu = bellekEtiketi();
          const durdu = sayacDurdu();
          if (d.sayili && (bellekSilindi() || dolu >= YAZICIDA_EN_COK)) {
            const kesin = () => nedensizDurdu(SURELER.izleme);
            // İşin ilk etiketi, yazıcının duran sayacını beklemez. Yavaş basan yazıcının sayacı da bu kadar durur: duruş
            // kesinleşmeden ilk öbeğin kalanı gitmez, yoksa durdurulunca çıkacak etiket her işte çoğalır
            if (!giden && !bellekSilindi() && durdu >= SURELER.ilk) sinir = kesin() ? OBEK : 1;
            else {
              const uzun = durdu >= SURELER.izleme;
              const hata = d.alinmadi ? 'alinmadi' : uzun ? await zebraNedeni(y.yol) : null;
              if (bu.iptal || !ayniYazici(y)) continue;
              // Süre tam bu arada dolduysa nedeni daha sorulmadı: sıradaki tura kalır
              if (!hata && uzun && bosalmaz(SURELER.izleme)) {
                bellekBirak();
                continue;
              }
              if (!hata && uzun && giden < OBEK && !bellekSilindi() && kesin()) sinir = OBEK - giden;
              else {
                beklemeyeAl(hata ?? (nedensizDurdu(SURELER.duran) ? 'yanit' : null));
                // Silindiği halde boşalmayan yazıcı komutu almamış olabilir
                if (bellekSilindi() && !(await sil(y))) return;
                // Son soru, ilk etiketin süresi dolduğunda yanıtlanmış olsun
                await bekle(!giden && !bellekSilindi() ? Math.min(SURELER.hiz, Math.max(0, SURELER.ilk - durdu - soruSuresi)) : SURELER.hiz);
                continue;
              }
            }
          }
        }
      }
      if (i.surum !== undefined && i.surum !== etiketAyari().surum) return yaridaBirak(i, false);
      if (silinir(y)) continue;
      beklemeyeAl(null);

      const s = is.satirlar[i.satir]!;
      const p = urunOku(s);
      const neden = degisti(s, p);
      if (neden) {
        atla(is, i, neden);
        yaz(i);
        continue;
      }
      const etiket = etiketKur(p!, s.eski !== null, s.eski);
      const olcu = kayitliOlcu();
      const anahtar = JSON.stringify([etiket, y.dil, olcu]);
      if (baytlar?.anahtar !== anahtar) baytlar = { anahtar, ver: hazirla(etiket, y.dil, olcu) };
      const adet = Math.min(sinir, s.kopya - i.kopya);
      const onceki = i.son;
      i.son = { satir: i.satir, kopya: i.kopya, adet, once: i.gonderilen, liste: p!.listPrice };
      i.ucusta = true;
      i.yazici = y.kimlik;
      if (izli(y)) i.izli = true;
      setSyncState(ETIKET_ILERLEME_KEY, i);
      Object.assign(bu, { yazim: y.yol, takildi: false });
      let bitti = false;
      try {
        await etiketYaz(y, baytlar.ver(adet), () => {
          bu.takildi = true;
          if (bu.iptal) void etiketYazimiBirak(y.yol);
          else void takildi(y, () => bitti || bu.iptal, beklemeyeAl, s);
        });
      } catch (e) {
        bitti = true;
        // Baskı komutu öbeğin en sonundadır: köprü öbeğin bitmediğini bildirdiyse ondan etiket çıkmamıştır, son etiket önceki
        // öbeğindir. Köprü yazım sürerken kapandıysa ne kadarının gittiği bilinmez, kişiye bu öbek sorulur
        if (!(e instanceof EtiketKopruError && e.yarim && e.kod === 'kapali')) i.son = onceki;
        bu.yazim = null;
        i.ucusta = false;
        if (bu.iptal) return durdur();
        return yaridaBirak(i, false);
      }
      bitti = true;
      bu.yazim = null;
      i.ucusta = false;
      giden += adet;
      i.son.raf = rafAni(s.productId);
      if (y.dil === 'zpl') bellegeEkle(y, { is: is.id, ...i.son, productId: s.productId, ad: s.ad, fiyat: s.fiyat, eski: s.eski, ...(s.son ? { son: s.son } : {}), ...stoktanEki(s) });
      tx((t) => {
        gonderildi(t, is, i, adet);
        Object.assign(i, { asama: 'suruyor', neden: null });
        setSyncState(ETIKET_ILERLEME_KEY, i);
      });
      yayinla();
    }
    if (bu.kayip.length) return yaridaBirak(i, false, bu.kayip);
    kapat(is, i, 'bitti');
  } catch (e) {
    console.error('[etiket] iş yürütülemedi:', e instanceof Error ? e.message : e);
    yaridaBirak(i, false);
  } finally {
    if (kosan === bu) kosan = null;
    isKilidi(false);
    etiketYayinla('is');
    yaziciyiIzle();
  }
}

const hazirla = (etiket: Etiket, dil: EtiketDili, olcu: BaskiOlcusu) => {
  const a = etiketAyari();
  const raster = rasterAyarla(etiketCiz(etiket, olcu), a, olcu);
  return (kopya: number) => etiketBaytlari(dil, raster, { ...olcu, kopya, koyuluk: a.koyuluk, ustSifir: dil === 'zpl' && !!a.secili?.ustSifir });
};

/**
 * 15 saniyede bitmeyen yazım: nedeni USB kapısından okunur, yazım bitene (ya da iptal edilene) dek arada yeniden bakılır.
 * Sayısını söyleyen yazıcıda bu sırada bir etiketin fiyatı değişirse yazım bırakılır: süren yazımın arkasından silme komutu
 * gitmez, yazıcı kapatılıp açılınca belleği silinir
 */
async function takildi({ yol, dil }: BagliYazici, bitti: () => boolean, beklemeyeAl: (n: BeklemeNedeni) => void, giden: IsKaydi['satirlar'][number]): Promise<void> {
  while (!bitti()) {
    if (dil === 'zpl' && bellekYanitli(yol) && (silinmeli() || degisti(giden, urunOku(giden)))) return etiketYazimiBirak(yol);
    const { neden } = await etiketDurumuSor(yol, dil!, false);
    if (bitti()) return;
    beklemeyeAl(neden ?? 'yanit');
    await new Promise((r) => setTimeout(r, SURELER.bekleme));
  }
}

// ─── Kapanan işin yazıcıda kalan etiketleri ──────────────────────────────────

/** Süren izleme; `neden`: yazıcının beklediği (kapanan işin kartında yazar) */
let izleyen: { neden: BeklemeNedeni | null } | null = null;

/** Yazıcıda çıkmamış etiket var ve ona başka bir şey gitmiyor */
const izlenir = (y: BagliYazici | null): y is BagliYazici => !kosan && !yaziciDolu() && !yarimMi() && !!y && ((izli(y) && (bellektekiler().length > 0 || bellekSilindi())) || silinir(y));

/** Yazıcı boşalınca ve bağlanınca çağrılır; izlenecek etiket yoksa ya da izleniyorsa bir şey yapmaz */
function yaziciyiIzle(): void {
  if (izleyen || !izlenir(bagliYazici())) return;
  const bu = (izleyen = { neden: null });
  izle(bu)
    .catch((e) => console.error('[etiket] yazıcıdaki etiketler izlenemedi:', e instanceof Error ? e.message : e))
    .finally(() => {
      izleyen = null;
      etiketYayinla('is');
    });
}

/**
 * Yazıcıda kalan etiketler çıkana dek arada sorulur. Fiyatı değişen etiket çıkmadan bellek silinir ve silinenler son işin
 * kartında yazar. Yeni iş ya da deneme etiketi başlayınca biter (her tur `soruSur` ile sıraya girer), içindekileri yeni
 * iş izler; nedensiz duran sayaçta da: o etiketlerin çıktığı bilinmez. Yazıcının sustuğu ya da neden söylediği süre duruştan
 * sayılmaz: yarım kalan etiketi bitirene dek sayısı aynı kalır
 */
async function izle(bu: NonNullable<typeof izleyen>): Promise<void> {
  let yanitsiz = 0;
  for (;;) {
    const y = bagliYazici();
    const son = await soruSur(async (): Promise<{ neden: BeklemeNedeni | null } | null> => {
      if (!izlenir(y)) return null;
      try {
        if (silinmeli()) await bellegiSil(y, oku);
        const d = await etiketDurumuSor(y.yol, 'zpl', true);
        if (!ayniYazici(y)) return null;
        if (d.sayili && bellekSilindi()) await bellegiSil(y, oku);
        yanitsiz = d.sayili ? 0 : yanitsiz + 1;
        const neden = d.neden ?? (yanitsiz > 1 ? 'yanit' : d.alinmadi && bellekEtiketi() ? 'alinmadi' : null);
        if (neden || !d.sayili || sayacDurdu() < SURELER.izleme) return { neden };
        const hata = await zebraNedeni(y.yol, true);
        if (hata) return { neden: hata };
        // Yazıcıya sorulmadı ya da yeni iş başlıyor: etiketler ona izlenerek geçer
        if (istekBekliyor()) return { neden: bu.neden };
        // Yazıcı yeni düzeldi, içindekiler (silindiyse de eski fiyat) duruyor olabilir: süresi dolmadan bırakılmaz
        if (!nedensizDurdu(SURELER.izleme)) return { neden: null };
        bellekBirak();
        return null;
      } catch (e) {
        if (!(e instanceof EtiketKopruError)) throw e;
        return { neden: null };
      }
    });
    if (!son || !y) return;
    if (son.neden !== bu.neden) {
      bu.neden = son.neden;
      etiketYayinla('is');
    }
    await fiyatiIzleyerekBekle(y, son.neden ? SURELER.bekleme : SURELER.hiz, () => !izlenir(bagliYazici()));
  }
}

/** Yazıcı kapandı ya da sayacı durdu: son işin kartında yazar. Yarıda kalan iş kendi etiketlerini zaten sorar */
kaybolunca((obekler) => {
  const i = kosan?.i ?? ilerlemeOku();
  if (!i) return;
  const bizim = obekler.filter((o) => o.is === i.id);
  // "Çıkmadı" denip işin geri döndüğü öbekler yeniden basılıyor, bir daha sorulmaz
  if (kosan) kosan.kayip = [...kosan.kayip, ...bizim.filter((o) => !donuldu(i, o))];
  // Sunucu iş sürerken kapandı, yazıcı daha ekran açılmadan boş döndü
  else if (bizim.length && (i.asama === 'suruyor' || i.asama === 'bekliyor')) yaridaBirak(i, i.ucusta, bizim);
  const giden = obekler.filter((o) => o.is !== i.id || !acik(i));
  if (!giden.length) return;
  bilinmezYaz(i, giden);
  yaz(i, true);
});
yaziciBosalinca(yaziciyiIzle);

const SONUC_ADI = { bitti: 'bitti', iptal: 'durduruldu' } as const;

const eskisiGitti = (a: Ilerleme['atlanan'][number]) => a.gonderilen > 0 || !!a.belirsiz;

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
    if (neden) i.atlanan.push({ productId: s.productId, ad: s.ad, neden, satir: n, gonderilen: kopya, belirsiz: i.belirsiz?.[n] });
  }
  const giden = is.satirlar.filter((_, n) => {
    const atlandi = i.atlanan.find((a) => a.satir === n);
    return atlandi ? eskisiGitti(atlandi) : n < i.satir || (n === i.satir && i.kopya > 0);
  });
  const indirimli = giden.filter((s) => s.eski !== null).length;
  const eskiFiyatli = i.atlanan.filter(eskisiGitti).length;
  const basilmayan = is.atlanan.length + i.atlanan.filter((a) => a.gonderilen < is.satirlar[a.satir]!.kopya).length;
  Object.assign(i, { asama, neden: null, ucusta: false });
  const fx = new Effects();
  tx((t) => {
    setSyncState(ETIKET_ILERLEME_KEY, i);
    const son: KapaliIs = { id: is.id, asama, gonderilen: i.gonderilen, toplam: is.toplam, at: is.at, ...stoktanEki(sayilariStoktan(is)) };
    setSyncState(ETIKET_SON_ISLER_KEY, [son, ...(getSyncState<KapaliIs[]>(ETIKET_SON_ISLER_KEY) ?? []).filter((x) => x.id !== is.id)].slice(0, SON_IS_SAYISI));
    fx.audit(t, {
      userId: is.userId,
      action: 'etiket.basim',
      entity: 'etiket',
      entityId: is.id,
      message: `Etiket basımı ${SONUC_ADI[asama]}: yazıcıya ${i.gonderilen} / ${is.toplam} etiket gönderildi, ${giden.length} ürün${indirimli ? `, ${indirimli} indirimli` : ''}${eskiFiyatli ? `; ${eskiFiyatli} ürün baskı sırasında değişti, etiketi geçersiz` : ''}`,
      data: { sonuc: asama, gonderilen: i.gonderilen, toplam: is.toplam, urun: giden.length, indirimli, basilmayan, eskiFiyatli, ...stoktanEki(sayilariStoktan(is)) },
    });
    fx.emit({ topic: 'etiket', kind: 'is' });
  });
  fx.flush();
}

/** Ekranın kişiye giden açılış yanıtı. Yalnız yerel veritabanı: panele ya da siteye istek atmaz */
export function etiketEkrani(user: AuthUser): EtiketEkraniDTO {
  const panel = panelMenuDurumu();
  const site = getSyncState<{ lastSuccessAt?: number }>('laffogato.menu')?.lastSuccessAt ?? null;
  // Önce iş: sunucu yazım sürerken kapandıysa ilk okuma yarım etiketi yazıcıya yazar
  const is = etiketIsi();
  return {
    yazici: etiketYaziciDurumu(),
    ayar: etiketAyariDTO(),
    is: is && gorulenIs(user, is),
    urunlerAlindi: panel.kip === 'site' ? site : panel.lastSuccessAt,
    gunAcik: panel.gunAcik === true,
    ...(stokAdediGorur(user) && kasadaEkAcik('magazaStok') ? { stokAdedi: true as const } : {}),
  };
}
