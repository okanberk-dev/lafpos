import { and, asc, desc, eq, gt, inArray, isNotNull, isNull, lt, lte } from 'drizzle-orm';
import { z } from 'zod';
import { type FaturaKalemiGunu, STOK_ANAHTAR, STOK_METIN, STOK_SINIR, type StokGirisKalemi, type StokGirisSatiri, type StokMalzeme, type StokMalzemeListesi } from '@shared/stok-girisi';
import { addDays, businessDate, isCalendarDate } from '@shared/time';
import { db, schema, tx } from '../db/client';
import { env } from '../env';
import { Effects } from '../lib/effects';
import { bus } from '../lib/events';
import { conflict, HttpError } from '../lib/http';
import { getSyncState, setSyncState, trainingMode } from '../lib/settings';
import { signedFetch } from '../lib/signature';
import { subeGerekli } from '../lib/sube';
import { getOpenDay } from '../services/orders';
import { httpErrorText, lafmaliyetConfigured, lazyErrorText, networkErrorText, PANEL_DENEYIN, TRAINING_MESSAGE } from './lafmaliyet';

/**
 * Kasadan mal girişi (ST1-4k, kasa payı; panel ST1-4b, 4 Aralık 2026). Sözleşme panelin docs/ASILPOS.md › "Kasadan mal
 * girişi (ST1-4b)"; kasada docs/03-ENTEGRASYON.md §4.14. Faturası panele gelmeyen şubede (Marina) yetkili personel
 * (`stok.yonet`) Yönetim › Mal girişi'nde malzeme ve miktar seçer; kasa sunucusu girişi gün sonuyla aynı imza ve anahtarla
 * panele yazar (`POST /api/panel/pos/stok/giris`). İmza anahtarı tarayıcıya çıkmaz.
 *
 * - **Tutar yok:** gövde yalnız malzeme, miktar ve panelin verdiği birim çiftini taşır; panel son alış fiyatıyla değerler.
 * - **Kuyruk:** her giriş önce giden kutusuna yazılır (hedef `lafmaliyet-stok`; eski sürüm bu hedefi okumaz, dönüşte
 *   kayıt dokunulmadan bekler), sonra hemen gönderilir. Ağ kesik, zaman aşımı ya da panel hatasında artan beklemeyle
 *   kendiliğinden yeniden denenir. Her deneme kaydın kendi `anahtar`ını taşır: panel tekrarı her denetimden önce yanıtlar
 *   (200 `tekrar: true`), yanıtı yolda kalan giriş ikinci kez yazılmaz. Arayüz anahtarı formu açınca üretir; aynı formun
 *   ikinci basışı (çift dokunuş, yeniden gönderim) kasada da ikinci kayıt açmaz.
 * - **Şube kayıtta:** giriş yapıldığı anın şubesiyle gider; şube sonradan değişirse panel 409 verir, mal başka şubeye
 *   yazılmaz.
 * - **Malzeme listesi** (`GET /api/panel/pos/stok/malzemeler`) yalnız ekran isteyince çekilir, en sık 5 dakikada bir
 *   (Yenile en sık 15 sn); fiyat taşımaz, kasada saklanır (`sync_state`): internet yokken de ekran açılır, giriş kuyruğa
 *   girer.
 * - **Fatura kalemi uyarısı** (`v=2`): panel aynı yanıtta, kabul ettiği iki gün için hangi malzemenin fatura kaleminin
 *   deftere girdiğini de söyler (`faturaKalemleri`: gün ve kimlikler, başka hiçbir şey). Ekran girişin yazılacağı günü alır
 *   (`faturaUyarisi`), o malzeme seçilince uyarır. Giriş kapanmaz, uyarı girişle gönderilmez ve saklanmaz; alan bozuksa ya
 *   da yoksa liste bugünkü gibidir.
 * - Günlüğe ad ve kalem yazılmaz; denetim kaydına kişi ve kalem sayısı.
 */

export const STOK_MALZEME_YOLU = '/api/panel/pos/stok/malzemeler';
export const STOK_GIRIS_YOLU = '/api/panel/pos/stok/giris';
/** Giden kutusundaki hedef: gün sonu (`lafmaliyet`) ve site (`laffogato`) gönderenleri bu kayıtlara dokunmaz */
export const STOK_HEDEF = 'lafmaliyet-stok' as const;
export const STOK_TUR = 'stok.giris';
const LISTE_ANAHTARI = 'stok.malzemeler';
/** Liste isteğinde söylenen seviye (`v`): 2 = `faturaKalemleri`'ni okur. Yanıtın `version`'ı 1 kalır; eski panel `v`'yi okumaz */
const LISTE_SEVIYESI = 2;
/** `faturaKalemleri`'nden okunan en çok gün ve gün başına kimlik (panel iki gün gönderir) */
const FATURA_SINIR = { gun: 7, malzeme: 5000, kimlik: 2_147_483_647 } as const;
/** Liste bundan eskiyse ekran açılınca yeniden çekilir */
export const LISTE_TAZE_MS = 5 * 60_000;
/** "Yenile" en sık bu arayla panele gider */
export const LISTE_YENILE_MIN_MS = 15_000;
/** Kalıcı ret (veri hatalı): kendiliğinden yeniden denenmez */
const PARK_MS = 365 * 86400_000;
/** Panel tarafında düzeltilebilecek ret (anahtar, şube, eski panel): saatte bir yeniden denenir */
const SAATLIK_MS = 3600_000;
/** Gönderilmiş kayıtlar bu kadar gün giden kutusunda kalır (Son girişler listesi) */
const SAKLA_MS = 60 * 86400_000;

export const stokZamanlama = {
  /** Gönderimin zaman aşımı */
  gonderSuresiMs: 15_000,
  listeSuresiMs: 10_000,
  /** Ağ hatasında n. denemeden sonraki bekleme: 30 sn, 1, 2, 4… en çok 30 dk (gün geçmeden yetişsin) */
  bekleme: (deneme: number) => Math.min(30 * 60_000, 30_000 * 2 ** Math.min(deneme - 1, 6)),
};

// ─── Malzeme listesi ──────────────────────────────────────────────────────

const listeGovdesi = z.object({
  version: z.literal(1),
  faturali: z.boolean().catch(false),
  items: z
    .array(
      z.object({
        id: z.number().int().positive(),
        name: z.string().trim().min(1).max(200),
        category: z.string().max(120).nullish().transform((v) => v ?? ''),
        units: z.array(z.object({ unit: z.string().trim().min(1).max(12), factor: z.number().finite().positive().max(STOK_SINIR.miktar) })).min(1).max(4),
      }),
    )
    .max(5000),
  // Şemada denetlenmez: bu alanın hiçbir değeri listeyi düşürmez (`faturaKalemleriOku`)
  faturaKalemleri: z.unknown().optional(),
});

/** Kasada saklanan liste: panelin iki günü olduğu gibi. Ekrana yalnız girişin günü gider (`ekranListesi`) */
interface SaklananListe extends Omit<StokMalzemeListesi, 'faturaUyarisi'> {
  faturaKalemleri?: FaturaKalemiGunu[];
}

/** Panelin `faturaKalemleri` alanı, hoşgörülü: dizi değilse yok; bozuk gün ve bozuk kimlik düşer, tanınmayan alan okunmaz */
function faturaKalemleriOku(raw: unknown): { faturaKalemleri?: FaturaKalemiGunu[] } {
  if (!Array.isArray(raw)) return {};
  const gunler = raw.slice(0, FATURA_SINIR.gun).flatMap((g: { gun?: unknown; malzemeler?: unknown } | null) => {
    if (typeof g?.gun !== 'string' || !isCalendarDate(g.gun) || !Array.isArray(g.malzemeler)) return [];
    const kimlikler = g.malzemeler.filter((id): id is number => Number.isInteger(id) && id >= 1 && id <= FATURA_SINIR.kimlik);
    return [{ gun: g.gun, malzemeler: [...new Set(kimlikler)].slice(0, FATURA_SINIR.malzeme) }];
  });
  return { faturaKalemleri: gunler };
}

const saklananListe = (sube: string): SaklananListe | null => {
  const l = getSyncState<SaklananListe>(LISTE_ANAHTARI);
  return l && l.sube === sube && Array.isArray(l.items) ? { at: l.at, sube: l.sube, faturali: !!l.faturali, items: l.items, ...faturaKalemleriOku(l.faturaKalemleri) } : null;
};

type FaturaUyarisi = Pick<StokMalzemeListesi, 'faturaUyarisi'>;

/** Panelin günlerinden yalnız girişin şimdi yazılacağı gün; o gün yoksa alan yok (bilinmiyor) */
function girisGunununUyarisi(gunler: FaturaKalemiGunu[] | undefined): FaturaUyarisi {
  const gun = girisGunu();
  const o = gunler?.find((g) => g.gun === gun);
  return o ? { faturaUyarisi: o } : {};
}

/** Ekranın listesi: panelin günleri değil, girişin günü gider (saklanan listede de her yanıtta yeniden bulunur) */
const ekranListesi = ({ faturaKalemleri, ...liste }: SaklananListe): StokMalzemeListesi => ({ ...liste, ...girisGunununUyarisi(faturaKalemleri) });

function yanlisSube(json: unknown, sube: string): HttpError {
  const expected = String((json as { expected?: unknown } | null)?.expected ?? '?');
  return new HttpError(409, `Asil yönetim paneli bu kasanın şubesini ("${sube}") değil "${expected}" şubesini bekliyor: Yönetim › Ayarlar ve yedek › Şube kimliği doğru mu`, 'wrong_branch');
}

let listeYolda: Promise<SaklananListe> | null = null;
let sonCekim = 0;

async function listeCek(sube: string): Promise<SaklananListe> {
  const url = new URL(STOK_MALZEME_YOLU, env.lafmaliyetUrl);
  url.searchParams.set('sube', sube);
  url.searchParams.set('v', String(LISTE_SEVIYESI));
  sonCekim = Date.now();
  const saklanan = saklananListe(sube);
  let res: { status: number; json: unknown };
  try {
    res = await signedFetch(env.lafmaliyetToken, 'GET', url, undefined, stokZamanlama.listeSuresiMs);
  } catch (e) {
    if (saklanan) return { ...saklanan, hata: networkErrorText(e, PANEL_DENEYIN) };
    throw new HttpError(503, `Malzeme listesi alınamadı: ${networkErrorText(e, PANEL_DENEYIN)}`, 'ladmin_unavailable');
  }
  if (res.status === 404 || res.status === 405) return { at: Date.now(), sube, faturali: false, items: [], eskiPanel: true, hata: STOK_METIN.eskiPanel };
  if (res.status === 409 && (res.json as { error?: unknown } | null)?.error === 'wrong_branch') throw yanlisSube(res.json, sube);
  const p = res.status === 200 ? listeGovdesi.safeParse(res.json) : null;
  if (!p?.success) {
    const neden = res.status === 200 ? 'Asil yönetim panelinin yanıtı beklenen biçimde değil' : lazyErrorText(res.status, res.json);
    if (saklanan) return { ...saklanan, hata: neden };
    throw new HttpError(503, `Malzeme listesi alınamadı: ${neden}`, 'ladmin_unavailable');
  }
  const liste: SaklananListe = { at: Date.now(), sube, faturali: p.data.faturali, items: p.data.items, ...faturaKalemleriOku(p.data.faturaKalemleri) };
  setSyncState(LISTE_ANAHTARI, liste);
  return liste;
}

/** Ekranın malzeme listesi (`listeAl`) ve girişin gününde fatura kalemi olan malzemeler */
export const malzemeListesi = async (opts: { yenile?: boolean } = {}): Promise<StokMalzemeListesi> => ekranListesi(await listeAl(opts));

/**
 * Girişin şimdi yazılacağı günün uyarısı, yalnız saklanan listeden: panele istek gitmez. Açık duran ekran gün açılıp kapanınca,
 * 05:00'te ve ekrana dönünce sorar; liste ne kadar eski olursa olsun gün doğru kalır
 */
export function saklananUyari(): FaturaUyarisi {
  baglantiGerekli();
  return girisGunununUyarisi(saklananListe(subeGerekli())?.faturaKalemleri);
}

/**
 * Panelin bu şubedeki malzeme listesi: saklanan liste 5 dakikadan yeniyse ondan (Yenile'de 15 sn), değilse panelden.
 * Panele ulaşılamazsa saklanan liste nedeniyle döner (giriş kuyruğa girer); hiç liste yoksa 503
 */
async function listeAl(opts: { yenile?: boolean }): Promise<SaklananListe> {
  baglantiGerekli();
  const sube = subeGerekli();
  const saklanan = saklananListe(sube);
  const taze = opts.yenile ? LISTE_YENILE_MIN_MS : LISTE_TAZE_MS;
  if (saklanan && Date.now() - saklanan.at < taze) return saklanan;
  // Az önce denendi ve başarısız oldu: saklananı bekletmeden ver (her ekran açılışı panele gitmesin)
  if (saklanan && Date.now() - sonCekim < LISTE_YENILE_MIN_MS) return saklanan;
  if (!listeYolda) {
    listeYolda = listeCek(sube).finally(() => {
      listeYolda = null;
    });
  }
  return listeYolda;
}

/** Testler için: saklanan liste ve sayaç silinir (`yalnizSayac`: yalnız son çekimin anı) */
export function stokListesiniUnut(opts: { yalnizSayac?: boolean } = {}) {
  sonCekim = 0;
  if (opts.yalnizSayac) return;
  db.delete(schema.syncState).where(eq(schema.syncState.key, LISTE_ANAHTARI)).run();
}

// ─── Giriş ────────────────────────────────────────────────────────────────

function baglantiGerekli() {
  if (!lafmaliyetConfigured()) throw new HttpError(409, 'Bu kasa Asil yönetim paneline bağlı değil; mal girişi Asil yönetim panelinden yapılır', 'not_configured');
}

/** Panele giden gövde (sözleşme: bilinmeyen alan 400; boş isteğe bağlı alan gönderilmez) */
interface StokGovde {
  sube: string;
  gun: string;
  anahtar: string;
  kisi?: string;
  kalemler: StokGirisKalemi[];
  tedarikci?: string;
  not?: string;
}

/** Giden kutusundaki kayıt: gövde ve yalnız kasada kalan görünen adlar */
interface StokKaydi {
  govde: StokGovde;
  adlar: string[];
}

export const stokGirisSemasi = z.object({
  anahtar: z.string().regex(STOK_ANAHTAR, { error: 'Formu yenileyip yeniden deneyin' }),
  kalemler: z
    .array(
      z.object({
        malzeme: z.number().int().positive(),
        miktar: z.number().finite().gt(0, { error: 'Miktar sıfırdan büyük olmalı' }).max(STOK_SINIR.miktar),
        birim: z.string().trim().min(1).max(12),
        carpan: z.number().finite().positive().max(STOK_SINIR.miktar),
      }),
    )
    .min(1, { error: 'En az bir malzeme seçin' })
    .max(STOK_SINIR.kalem, { error: `Bir girişte en çok ${STOK_SINIR.kalem} malzeme olur` }),
  tedarikci: z.string().trim().max(STOK_SINIR.tedarikci).nullish(),
  not: z.string().trim().max(STOK_SINIR.not).nullish(),
});

/** Serbest metin: kontrol karakterleri boşluk, art arda boşluk tek; boşsa yok */
function temiz(s: string | null | undefined, max: number): string | undefined {
  const v = (s ?? '')
    .replace(/[\u0000-\u001f\u007f-\u009f\u2028\u2029]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return v ? [...v].slice(0, max).join('') : undefined;
}

/**
 * Girişin iş günü: açık gün (gece yarısını geçmiş olabilir) bugünün ya da dünün iş günüyse onun tarihi, değilse şu anın
 * iş günü. Eski panel yalnız bu ikisini kabul eder; gün sonu unutulmuş eski açık gün girişi reddettirmesin
 */
export function girisGunu(now = Date.now()): string {
  const bugun = businessDate(now);
  const acik = getOpenDay(db)?.date;
  return acik && acik >= addDays(bugun, -1) && acik <= bugun ? acik : bugun;
}

const kaydiOku = (payload: unknown): StokKaydi | null => {
  const p = payload as Partial<StokKaydi> | null;
  return p && typeof p === 'object' && p.govde && typeof p.govde === 'object' && Array.isArray(p.govde.kalemler) ? (p as StokKaydi) : null;
};

type OutboxRow = typeof schema.outbox.$inferSelect;

/** Panelin reddettiği giriş `uyar` izi taşır; "gördüm" denince iz kalkar. Eski sürümün retleri izsizdir, uyarmaz */
const uyariyor = (response: unknown) => (response as { uyar?: unknown } | null)?.uyar === true;
/** Görülmemiş ret bu süre boyunca uyarır */
export const YENI_RET_MS = 14 * 86400_000;

function satirOf(row: OutboxRow): StokGirisSatiri | null {
  const k = kaydiOku(row.payload);
  if (!k) return null;
  const durum = row.sentAt != null ? 'gonderildi' : (row.response as { reddedildi?: unknown } | null)?.reddedildi === true ? 'reddedildi' : 'bekliyor';
  return {
    anahtar: k.govde.anahtar,
    at: row.createdAt,
    gun: k.govde.gun,
    kisi: k.govde.kisi ?? null,
    kalemler: k.govde.kalemler.map((x, i) => ({ ad: k.adlar[i] ?? `#${x.malzeme}`, miktar: x.miktar, birim: x.birim })),
    tedarikci: k.govde.tedarikci ?? null,
    not: k.govde.not ?? null,
    durum,
    hata: row.sentAt != null ? null : row.lastError,
    sonraki: durum === 'bekliyor' ? row.nextAttemptAt : null,
    yeniRet: durum === 'reddedildi' && uyariyor(row.response),
  };
}

const kayitByAnahtar = (anahtar: string) =>
  db
    .select()
    .from(schema.outbox)
    .where(and(eq(schema.outbox.target, STOK_HEDEF), eq(schema.outbox.dedupeKey, `stok:${anahtar}`)))
    .get();

/** Panelin reddettiği, henüz "gördüm" denmemiş girişler (en yeni üstte): Genel bakış bunları sayar, Son girişler gösterir */
export function yeniRetler(now = Date.now()): OutboxRow[] {
  return db
    .select()
    .from(schema.outbox)
    .where(and(eq(schema.outbox.target, STOK_HEDEF), isNull(schema.outbox.sentAt), isNotNull(schema.outbox.response), gt(schema.outbox.createdAt, now - YENI_RET_MS)))
    .orderBy(desc(schema.outbox.id))
    .all()
    .filter((r) => uyariyor(r.response));
}

/** Son girişler (en yeni üstte): son 20 ve onlardan eski olsa da görülmemiş retler */
export function sonGirisler(): StokGirisSatiri[] {
  const son = db.select().from(schema.outbox).where(eq(schema.outbox.target, STOK_HEDEF)).orderBy(desc(schema.outbox.id)).limit(20).all();
  const eski = yeniRetler().filter((r) => !son.some((s) => s.id === r.id));
  return [...son, ...eski].map(satirOf).filter((s): s is StokGirisSatiri => !!s);
}

export const stokGorulduSemasi = z.object({ anahtarlar: z.array(z.string().regex(STOK_ANAHTAR)).min(1).max(200) });

/** "Reddedilenleri gördüm": yalnız kişinin listede gördüğü retlerin uyarısı kapanır, kayıtları kalır */
export function retleriGor(anahtarlar: readonly string[]): StokGirisSatiri[] {
  const gorulen = new Set(anahtarlar.map((a) => `stok:${a}`));
  const satirlar = yeniRetler().filter((r) => r.dedupeKey && gorulen.has(r.dedupeKey));
  if (satirlar.length) {
    db.update(schema.outbox)
      .set({ response: { reddedildi: true } })
      .where(inArray(schema.outbox.id, satirlar.map((r) => r.id)))
      .run();
    bus.publish({ topic: 'sync', kind: 'stok.giris' });
  }
  return sonGirisler();
}

/**
 * Girişi giden kutusuna yazar ve hemen gönderir; sonuç girişin satırı (gönderildi, kuyrukta ya da reddedildi). Kalemler
 * saklanan malzeme listesinden denetlenir: malzeme listede, birim ve çarpan panelin verdiği çiftlerden biri. Aynı
 * `anahtar`la ikinci istek yeni kayıt açmaz, ilkinin durumunu döner
 */
export async function stokGirisiYap(input: z.infer<typeof stokGirisSemasi>, user: { id: string; name: string }): Promise<StokGirisSatiri> {
  baglantiGerekli();
  if (trainingMode()) throw conflict(TRAINING_MESSAGE.replace('gün gönderilmez', 'mal girişi gönderilmez'), 'training_mode');
  const sube = subeGerekli();
  const var_ = kayitByAnahtar(input.anahtar);
  if (var_) {
    // Aynı formun yeniden basışı (yanıtı kasaya ulaşmadı): ilk kayıt döner. İçerik değiştiyse ilk kayıt yazılmış olabilir;
    // değişen içerik sessizce yutulmasın, kişi Son girişler'e bakıp yeni form açar
    const k = kaydiOku(var_.payload);
    const ayni = k && JSON.stringify(k.govde.kalemler) === JSON.stringify(input.kalemler.map((x) => ({ malzeme: x.malzeme, miktar: x.miktar, birim: x.birim, carpan: x.carpan })));
    if (!ayni) throw conflict('Bu giriş az önce kaydedildi; Son girişler’e bakın, değişiklik için yeni giriş yapın', 'stok_ayni_anahtar');
    return (await gonderVeOku(input.anahtar)) ?? satirOf(var_)!;
  }
  const liste = saklananListe(sube);
  if (!liste || liste.eskiPanel) throw conflict('Malzeme listesi henüz alınmadı; ekranı yenileyin', 'list_missing');
  const byId = new Map<number, StokMalzeme>(liste.items.map((i) => [i.id, i]));
  const adlar: string[] = [];
  for (const [i, k] of input.kalemler.entries()) {
    const m = byId.get(k.malzeme);
    if (!m) throw new HttpError(422, `${i + 1}. satır: ${STOK_METIN.malzeme}`, 'stok_malzeme');
    if (!m.units.some((u) => u.unit === k.birim && u.factor === k.carpan)) throw new HttpError(422, `${m.name}: ${STOK_METIN.birim}`, 'stok_birim');
    adlar.push(m.name);
  }
  const govde: StokGovde = {
    sube,
    gun: girisGunu(),
    anahtar: input.anahtar,
    ...(temiz(user.name, STOK_SINIR.kisi) ? { kisi: temiz(user.name, STOK_SINIR.kisi) } : {}),
    kalemler: input.kalemler.map((k) => ({ malzeme: k.malzeme, miktar: k.miktar, birim: k.birim, carpan: k.carpan })),
    ...(temiz(input.tedarikci, STOK_SINIR.tedarikci) ? { tedarikci: temiz(input.tedarikci, STOK_SINIR.tedarikci) } : {}),
    ...(temiz(input.not, STOK_SINIR.not) ? { not: temiz(input.not, STOK_SINIR.not) } : {}),
  };
  const now = Date.now();
  const fx = new Effects();
  tx((t) => {
    t.insert(schema.outbox)
      .values({ target: STOK_HEDEF, kind: STOK_TUR, dedupeKey: `stok:${input.anahtar}`, payload: { govde, adlar } satisfies StokKaydi, createdAt: now, nextAttemptAt: now })
      .run();
    // Eski gönderilmiş girişler atılır (liste kısa kalsın); bekleyen ve reddedilen kalır
    t.delete(schema.outbox)
      .where(and(eq(schema.outbox.target, STOK_HEDEF), isNotNull(schema.outbox.sentAt), lt(schema.outbox.createdAt, now - SAKLA_MS)))
      .run();
    fx.audit(t, {
      userId: user.id,
      action: 'stok.giris',
      entity: 'stok_giris',
      entityId: input.anahtar,
      message: `${user.name} mal girişi yaptı (${govde.gun}): ${adlar.length} malzeme, Asil yönetim paneline`,
      data: { kalem: adlar.length, gun: govde.gun },
    });
  });
  fx.flush();
  return (await gonderVeOku(input.anahtar)) ?? satirOf(kayitByAnahtar(input.anahtar)!)!;
}

async function gonderVeOku(anahtar: string): Promise<StokGirisSatiri | null> {
  await stokKuyrugunuGonder();
  const row = kayitByAnahtar(anahtar);
  return row ? satirOf(row) : null;
}

/** "Şimdi dene": bekleyen (reddedilmemiş) girişler hemen gönderilir */
export async function bekleyenleriSimdiDene(): Promise<StokGirisSatiri[]> {
  baglantiGerekli();
  const now = Date.now();
  db.update(schema.outbox)
    .set({ nextAttemptAt: now })
    .where(and(eq(schema.outbox.target, STOK_HEDEF), isNull(schema.outbox.sentAt), lte(schema.outbox.nextAttemptAt, now + PARK_MS / 2)))
    .run();
  await stokKuyrugunuGonder();
  return sonGirisler();
}

// ─── Gönderim ─────────────────────────────────────────────────────────────

/** Panelin yanıtı → kaydın sonucu: gönderildi, ne zaman yeniden denenecek ya da kalıcı ret */
export function stokYaniti(status: number, json: unknown, retryAfter: string | null, deneme: number): { ok: true } | { ok: false; metin: string; bekle: number; kalici: boolean } {
  const b = (json ?? {}) as { ok?: unknown; error?: unknown; field?: unknown };
  if (status === 200) {
    if (b.ok === true) return { ok: true };
    // Araya giren bir sayfa (giriş, bakım): gönderildi sayılmaz
    return { ok: false, metin: 'Adresten Asil yönetim paneli yanıtı gelmedi (HTTP 200, beklenen gövde yok)', bekle: stokZamanlama.bekleme(deneme), kalici: false };
  }
  if (status === 400) {
    const field = typeof b.field === 'string' ? b.field : '';
    const metin = field === 'gun' ? STOK_METIN.gunGecti : field === 'donem' ? STOK_METIN.donem : field === 'malzeme' || field.startsWith('kalemler') ? STOK_METIN.malzeme : field === 'birim' ? STOK_METIN.birim : `Asil yönetim paneli girişi kabul etmedi${field ? ` (alan: ${field.slice(0, 40)})` : ''}`;
    return { ok: false, metin, bekle: PARK_MS, kalici: true };
  }
  if (status === 413) return { ok: false, metin: 'Giriş Asil yönetim paneli için çok büyük; daha az malzemeyle yeniden girin', bekle: PARK_MS, kalici: true };
  if (status === 429) {
    const s = Number(retryAfter);
    return { ok: false, metin: STOK_METIN.hiz, bekle: (Number.isFinite(s) && s > 0 ? Math.min(s, 600) : 60) * 1000, kalici: false };
  }
  if (status === 404 || status === 405) return { ok: false, metin: STOK_METIN.eskiPanelKuyruk, bekle: SAATLIK_MS, kalici: false };
  if (status === 409 && b.error === 'wrong_branch') {
    const exp = String((json as { expected?: unknown }).expected ?? '?');
    return { ok: false, metin: `Asil yönetim paneli bu girişi "${exp}" şubesinin anahtarıyla bekliyor: Yönetim › Ayarlar ve yedek › Şube kimliği doğru mu`, bekle: SAATLIK_MS, kalici: false };
  }
  if (status === 401 || (status === 503 && b.error === 'not_configured')) return { ok: false, metin: httpErrorText(status, json), bekle: SAATLIK_MS, kalici: false };
  return { ok: false, metin: httpErrorText(status, json), bekle: stokZamanlama.bekleme(deneme), kalici: false };
}

let yolda: Promise<{ sent: number; failed: number }> | null = null;

/**
 * Vakti gelmiş girişleri sırayla gönderir (dakikalık iş ve her yeni giriş). Süren gönderim varsa onu bekleyip bir kez
 * daha bakar: yeni giriş, yoldaki turun listesinde olmasa da gider
 */
export function stokKuyrugunuGonder(): Promise<{ sent: number; failed: number }> {
  if (!lafmaliyetConfigured()) return Promise.resolve({ sent: 0, failed: 0 });
  if (yolda) return yolda.then(() => stokKuyrugunuGonder());
  yolda = gonder()
    .catch((e) => {
      console.warn('[mal girişi] gönderilemedi:', e instanceof Error ? e.message : e);
      return { sent: 0, failed: 0 };
    })
    .finally(() => {
      yolda = null;
    });
  return yolda;
}

async function gonder(): Promise<{ sent: number; failed: number }> {
  let sent = 0;
  let failed = 0;
  const due = db
    .select()
    .from(schema.outbox)
    .where(and(eq(schema.outbox.target, STOK_HEDEF), isNull(schema.outbox.sentAt), lte(schema.outbox.nextAttemptAt, Date.now())))
    .orderBy(asc(schema.outbox.id))
    .limit(20)
    .all();
  for (const row of due) {
    const k = kaydiOku(row.payload);
    if (!k) {
      db.update(schema.outbox).set({ lastError: 'Kayıt okunamadı', nextAttemptAt: Date.now() + PARK_MS, response: { reddedildi: true } }).where(eq(schema.outbox.id, row.id)).run();
      continue;
    }
    const url = new URL(STOK_GIRIS_YOLU, env.lafmaliyetUrl);
    url.searchParams.set('sube', k.govde.sube);
    const deneme = row.attempts + 1;
    let sonuc: ReturnType<typeof stokYaniti>;
    try {
      const res = await signedFetch(env.lafmaliyetToken, 'POST', url, k.govde, stokZamanlama.gonderSuresiMs);
      sonuc = stokYaniti(res.status, res.json, res.headers?.get('retry-after') ?? null, deneme);
    } catch (e) {
      // Zaman aşımında panel yazmış olabilir: aynı anahtarla yeniden denenir, panel tekrar der
      sonuc = { ok: false, metin: networkErrorText(e), bekle: stokZamanlama.bekleme(deneme), kalici: false };
    }
    const now = Date.now();
    if (sonuc.ok) {
      db.update(schema.outbox).set({ sentAt: now, attempts: deneme, lastError: null }).where(eq(schema.outbox.id, row.id)).run();
      sent++;
    } else {
      db.update(schema.outbox)
        .set({ attempts: deneme, lastError: sonuc.metin, nextAttemptAt: now + sonuc.bekle, response: sonuc.kalici ? { reddedildi: true, uyar: true } : null })
        .where(eq(schema.outbox.id, row.id))
        .run();
      // Birim ya da malzeme reddi: saklanan liste eskimiş, ekran yeniden açılınca panelden çekilsin
      if (sonuc.metin === STOK_METIN.birim || sonuc.metin === STOK_METIN.malzeme) stokListesiniEskit();
      failed++;
    }
    console.info(`[mal girişi] gun=${k.govde.gun} kalem=${k.govde.kalemler.length} sonuc=${sonuc.ok ? 'ok' : sonuc.kalici ? 'ret' : 'bekliyor'}`);
  }
  if (sent || failed) bus.publish({ topic: 'sync', kind: 'stok.giris' });
  return { sent, failed };
}

function stokListesiniEskit() {
  const l = getSyncState<SaklananListe>(LISTE_ANAHTARI);
  if (l) setSyncState(LISTE_ANAHTARI, { ...l, at: 0 });
}
