import { z } from 'zod';
import { GECMIS_KEY, HISTORY_MAX_DAYS, HISTORY_MAX_PRODUCTS, HISTORY_SOURCE, HISTORY_SOURCE_UNKNOWN, type HistoryDay, type HistoryMonthProducts, type HistoryProducts, type HistoryStore, MODPOS_KEY, mergeHistory, plainHistoryText, validMonthProducts, validMonths, validProducts } from '@shared/gecmis';
import { roundHalfUp } from '@shared/money';
import { addDays, businessDate, businessDayStartMs, isCalendarDate } from '@shared/time';
import { tx } from '../db/client';
import { env } from '../env';
import { Effects } from '../lib/effects';
import { conflict, HttpError } from '../lib/http';
import { getSyncState, setSyncState } from '../lib/settings';
import { MIN_SECRET_LENGTH, signedFetch } from '../lib/signature';
import { kasaSubesi, subeGerekli } from '../lib/sube';
import { kasadaAcik } from '../lib/profil-kapisi';
import { httpErrorText, networkErrorText, PANEL_DENEYIN } from './lafmaliyet';

/**
 * ModPOS dönemi lafmaliyet'ten (ladmin): AsilPOS'tan önceki kasa programının günleri (ciro, ödeme türleri, indirim, ciro
 * dışı, KDV, Z numarası), dönemin ürün listesi ve (yeni panelde) ay ay ürün listeleri, `GET /api/panel/pos/modpos-gunler?sube=<şube>` (imzalı,
 * LAFMALIYET_SYNC_SECRET; docs/03-ENTEGRASYON.md §4.5). lafmaliyet şubenin geçiş gününden önceki günlerini kendi kasa
 * raporlarından (yoksa ModPOS föyünden) verir; AsilPOS onları geçmiş ciro günü (shared/gecmis.ts `HistoryDay`, kuruş)
 * olarak saklar (`sync_state` `lafmaliyet.modpos`).
 *
 * Bütçe (AGENTS.md kural 6'nın ruhu; `modposOtoKarari`): kendiliğinden çekim (a) iş günü başına bir kez (05:00'ten
 * sonraki ya da kasa açıldıktan sonraki ilk turda), (b) panelin bağlantı sorusunun yanıtında bildirdiği ModPOS işareti
 * (`modpos.isaret`) kasanın son başarıyla çektiğinden farklıysa (işaret başına bir kez), (c) son kendiliğinden deneme
 * başarısızsa 30 dakika sonra yeniden. Başarısız kendiliğinden deneme iş günü başına en çok 4: dördüncüden sonra o gün
 * yalnız henüz hiç denenmemiş yeni işaret bir kez denenir (elle düğme açık). Henüz denenmemiş yeni işaret 30 dakikayı da
 * beklemez. Başarılı çekim ve yeni işaretin ilk denemesi bütçeden düşmez: işaret başına bir kez olduğundan (işaret yalnız
 * panelde içerik değişince ve başarılı bir bağlantı sorusuyla gelir) kendileri sınırlıdır. Elle "ModPOS dönemini çek" (Yönetim › Entegrasyon); hepsi 5 dakikadan sık değil. Bağlantı tanımlı değilse
 * ya da şube seçilmediyse hiç istek yok; panel işaret göndermiyorsa (eski panel) yalnız (a) ve (c). Hata önceki günleri
 * silmez, satışı ve öbür işleri durdurmaz, Entegrasyon'da görünür.
 *
 * Kasa bu günleri elle yüklenen geçmişle (Merkez, `merkez.gecmis`) birleştirir (`historyStore`; aynı tarihte lafmaliyet
 * geçer): patron panelinin kıyası, kasadaki Raporlar ve Uzaktan'a giden gün raporları (server/sync/cloud-reports.ts) o
 * günleri görür. İş günü, Z zinciri ve lafmaliyet'e giden gün paketi görmez.
 */

/** Kendiliğinden ya da elle iki çekim arası en az süre */
export const MODPOS_MIN_MS = 5 * 60_000;
export const MODPOS_PATH = '/api/panel/pos/modpos-gunler';
/** Başarısız kendiliğinden denemeden sonra yeniden deneme */
export const MODPOS_YENIDEN_MS = 30 * 60_000;
/** İş günü başına en çok başarısız kendiliğinden deneme */
export const MODPOS_OTO_HATA_EN_COK = 4;
/** Panelin ModPOS işareti (bağlantı sorusunun yanıtı, `modpos.isaret`; docs/03-ENTEGRASYON.md §4.5) */
export const MODPOS_ISARET_DESENI = /^[A-Za-z0-9._:-]{1,64}$/;
/** Panelin son bildirdiği işaret (`sync_state`; şubeyle) */
export const MODPOS_HABER_KEY = 'lafmaliyet.modpos.haber';
/** Kendiliğinden çekimin defteri: iş günü, o günün başarısız denemeleri, son başarıyla çekilen işaret */
export const MODPOS_OTO_KEY = 'lafmaliyet.modpos.oto';

interface ModposHaber {
  sube: string;
  /** null: panel alanı göndermiyor (eski panel) */
  isaret: string | null;
  at: number;
}
interface ModposOto {
  /** `hata`nın iş günü */
  gun: string;
  hata: number;
  /** Son başarılı çekimde panelin bildirdiği işaret (şubeyle) */
  cekilen?: { sube: string; isaret: string } | null;
  /** Son başarısız kendiliğinden denemede bilinen işaret: henüz denenmemiş yeni işaret bütçeden bağımsız bir kez denenir */
  denenen?: { sube: string; isaret: string } | null;
}
const otoOku = () => getSyncState<ModposOto>(MODPOS_OTO_KEY);
const ayniIsaret = (k: { sube: string; isaret: string } | null | undefined, sube: string, isaret: string) => k?.sube === sube && k.isaret === isaret;

const amount = z.number().finite().min(0).max(1e9);
const date = z.string().refine(isCalendarDate, 'tarih');
/**
 * lafmaliyet'in yanıtı (CONTRACT §5.1; TL iki haneli). Okuma hoşgörülü: biraz farklı bir lafmaliyet kasayı bozmasın.
 * Bilinmeyen alan yok sayılır; isteğe bağlı alan bozuksa yok sayılır (`catch`); bozuk gün tek başına düşer; bozuk ürün
 * listesi düşer, günler kalır. Yalnız zarf (`version`, `sube`, gün dizisi) bozuksa ya da gün geldiği hâlde hiçbiri
 * okunamıyorsa çekim hata sayılır ve önceki günler kalır
 */
const optAmount = amount.optional().catch(undefined);
const modposDay = z.object({
  date,
  ciro: amount,
  kart: optAmount,
  nakit: optAmount,
  yemek: optAmount,
  online: optAmount,
  diger: optAmount,
  // Yalnız föyden gelen günde null: indirim bilinmiyor (CONTRACT §9)
  indirim: amount.nullable().optional().catch(undefined),
  odenmez: optAmount,
  ikram: optAmount,
  fis: z.number().int().min(0).max(1e6).catch(0),
  zNo: z.string().max(40).nullable().optional().catch(null),
  kdv: z.array(z.object({ rate: z.number().min(0).max(100), base: amount, vat: amount })).max(10).optional().catch(undefined),
  // Günün lafmaliyet'teki kaynağı (bilgi): kasa raporu ya da yalnız ModPOS föyü; eski lafmaliyet göndermez
  kaynak: z.enum(['kasa_raporu', 'foy']).optional().catch(undefined),
});
// `adet` lafmaliyet'te ondalıklı olabilir; `boy` tek boylu ya da eşlenmemiş satırda null; uzun ad kısaltılır
const modposProductRow = z.object({ ad: z.string().trim().min(1).transform((s) => s.slice(0, 120)), boy: z.string().max(12).nullable().optional().catch(null), adet: amount, tutar: amount });
type ModposProductRow = z.infer<typeof modposProductRow>;
/** Dönemin ürün listesi: bozuk satır (eksi ya da sayı olmayan tutar) tek başına düşer, liste kalır; hiç satır kalmazsa liste yok */
const productRows = (rows: unknown[]) =>
  rows.flatMap((r): ModposProductRow[] => {
    const one = modposProductRow.safeParse(r);
    return one.success ? [one.data] : [];
  });
const modposProducts = z.object({ from: date, to: date, rows: z.array(z.unknown()).max(HISTORY_MAX_PRODUCTS) }).transform((u) => ({ ...u, rows: productRows(u.rows) }));
/**
 * Ay ay ürün listeleri (panelin `urunlerAylik`'i, 30 Kasım 2026; yalnız ekleme): her ay dönem bloğunun biçiminde ve
 * `ay`, `tam` ile. Hoşgörülü: bozuk ay bloğu tek başına düşer (öbür aylar ve günler kalır), bozuk satır tek başına düşer;
 * alan dizi değilse ya da yoksa (eski panel) ay listesi yok, dönem bloğunun bugünkü kuralı geçer
 */
const modposMonth = z
  .object({ ay: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/), from: date, to: date, tam: z.boolean(), rows: z.array(z.unknown()).max(HISTORY_MAX_PRODUCTS) })
  .transform((u) => ({ ...u, rows: productRows(u.rows) }));
type ModposMonth = z.infer<typeof modposMonth>;
const modposBody = z.object({
  version: z.literal(1),
  sube: z.string().min(1).max(40),
  switchDay: date.nullable().catch(null),
  days: z.array(z.unknown()).max(HISTORY_MAX_DAYS),
  urunler: z.unknown().optional(),
  urunlerAylik: z.unknown().optional(),
});
type ModposBody = { switchDay: string | null; days: z.infer<typeof modposDay>[]; urunler: z.infer<typeof modposProducts> | null; urunlerAylik?: ModposMonth[] };

/** Panelin ay listeleri: dizi değilse boş; her ay ayrı doğrulanır, bozuğu düşer (en çok 60 ay okunur) */
function modposMonths(u: unknown): ModposMonth[] {
  if (!Array.isArray(u)) return [];
  return u.slice(-60).flatMap((m): ModposMonth[] => {
    const one = modposMonth.safeParse(m);
    return one.success ? [one.data] : [];
  });
}

/** Kasada saklanan dönem: geçmiş kaydı biçiminde (kaynak "ModPOS") ve çekimin durumu */
export interface ModposState extends HistoryStore {
  source: 'ladmin';
  /** lafmaliyet'in geçiş günü (bilgi) */
  switchDay: string | null;
  /** Son başarılı çekim (0: hiç) */
  pulledAt: number;
  /** Son deneme (başarılı ya da değil): bütçe */
  checkedAt: number;
  lastError: string | null;
  lastErrorAt: number | null;
}

export const modposState = () => getSyncState<ModposState>(MODPOS_KEY);

const configured = () => !!env.lafmaliyetUrl && env.lafmaliyetToken.length >= MIN_SECRET_LENGTH;
const kurus = (tl: number) => roundHalfUp(tl * 100);
const PAY: [key: 'kart' | 'nakit' | 'yemek' | 'online' | 'diger', ad: string, alan: string][] = [
  ['kart', 'Kredi kartı', 'card'],
  ['nakit', 'Nakit', 'cash'],
  ['yemek', 'Yemek kartı', 'meal_card'],
  ['online', 'Online', 'online'],
  ['diger', 'Diğer', 'other'],
];

/**
 * lafmaliyet'in günleri → geçmiş ciro günleri (kuruş). Geçiş günü ve bugün ile sonrası alınmaz (AsilPOS'un). Ödeme türünün
 * adedi bilinmez (0). Ciro dışı = ödenmez + ikram. İndirim null (yalnız föyden gelen gün): bilinmiyor. KDV satırları
 * geldiği gibi (oran oran; ciroyu tutmuyorsa yazılmaz, rapor %10 sayar; %20 hiç varsayılmaz). Ürün listesi biçimi
 * bozuksa alınmaz
 */
export function modposDays(body: ModposBody, today: string): { gunler: HistoryDay[]; urunler?: HistoryProducts; urunlerAylik?: HistoryMonthProducts[] } {
  const out = new Map<string, HistoryDay>();
  for (const d of body.days) {
    if (d.date >= today || (body.switchDay && d.date >= body.switchDay)) continue;
    const ciro = kurus(d.ciro);
    const pay: HistoryDay['pay'] = [];
    for (const [key, ad, alan] of PAY) {
      const v = kurus(d[key] ?? 0);
      if (v > 0) pay.push([ad, alan, v, 0]);
    }
    // Föy gününde indirim bilinmez (null): brüt = ciro, raporlar "bilinmiyor" der (0 gibi gösterilmez)
    const unknown = d.indirim === null;
    const indirim = kurus(d.indirim ?? 0);
    const comp = kurus(d.odenmez ?? 0) + kurus(d.ikram ?? 0);
    const kdv = (d.kdv ?? []).filter((k) => k.base + k.vat > 0).map((k): [number, number, number, number] => [Math.round(k.rate), kurus(k.base) + kurus(k.vat), kurus(k.base), kurus(k.vat)]);
    const kdvOk = kdv.length > 0 && kdv.reduce((a, k) => a + k[1], 0) === ciro;
    const z = d.zNo?.trim();
    out.set(d.date, {
      date: d.date,
      ciro,
      adisyon: d.fis,
      closes: [],
      pay,
      ...(indirim ? { indirim } : {}),
      ...(unknown ? { indirimBilinmiyor: true as const } : {}),
      ...(comp ? { odenmez: comp } : {}),
      // KDV satırları geldiği gibi (karaoke %20, kafe %10); ciroyu tutmuyorsa yazılmaz, rapor %10 sayar
      ...(kdvOk ? { kdv: kdv.sort((a, b) => a[0] - b[0]) } : {}),
      ...(z ? { z } : {}),
    });
  }
  const u = body.urunler;
  // Adet ondalıklı gelebilir (lafmaliyet'te çift duyarlıklı): binde bire yuvarlanır. Toplam günlerin cirosuyla denetlenmez
  // (lafmaliyet'in listesi kuruşu kuruşuna tutmayabilir); yalnız biçimi bozuksa düşer
  const rowsOf = (rows: ModposProductRow[]): HistoryProducts['rows'] => rows.map((r) => [r.ad, r.boy ?? '', Math.round(r.adet * 1000) / 1000, kurus(r.tutar)]);
  const urunler = u?.rows.length ? validProducts({ from: u.from, to: u.to, rows: rowsOf(u.rows) }) : null;
  // Ay listeleri: ay geçiş gününden ve bugünden önce bitmeli (AsilPOS'un günleriyle çift sayılmasın); aralığı ayın dışına
  // taşan, satırı kalmayan ya da biçimi bozuk ay düşer. En yeni `HISTORY_MAX_MONTHS` ay (boyut sınırı; `validMonths`)
  const urunlerAylik = validMonths(
    (body.urunlerAylik ?? []).flatMap((m) => {
      if (m.to >= today || (body.switchDay && m.to >= body.switchDay)) return [];
      const one = validMonthProducts({ ay: m.ay, from: m.from, to: m.to, tam: m.tam, rows: rowsOf(m.rows) });
      return one ? [one] : [];
    }),
  );
  return { gunler: [...out.values()].sort((a, b) => (a.date < b.date ? -1 : 1)), ...(urunler ? { urunler } : {}), ...(urunlerAylik.length ? { urunlerAylik } : {}) };
}

function saveFailure(now: number, message: string): never {
  const prev = modposState();
  setSyncState(MODPOS_KEY, { ...(prev ?? { v: 1, kaynak: HISTORY_SOURCE, source: 'ladmin', at: 0, gunler: [], switchDay: null, pulledAt: 0 }), checkedAt: now, lastError: message, lastErrorAt: now } satisfies ModposState);
  throw new HttpError(502, message, 'lafmaliyet_modpos');
}

let running: Promise<ModposPullResult> | null = null;
export interface ModposPullResult {
  days: number;
  from: string | null;
  to: string | null;
  products: number;
  /** Ay ay ürün listesi sayısı (eski panelde 0) */
  productMonths: number;
  /** İçerik değişti (Uzaktan'a giden günler yeniden gider) */
  changed: boolean;
}

/**
 * Bir çekim: istek, doğrulama ve kayıt. Deneme anı (`checkedAt`) hata olsa da yazılır (bütçe). Elle çekimde denetim
 * kaydı. Aynı anda ikinci çekim beklemez, ilkinin sonucunu alır
 */
export function pullModposDays(now = Date.now(), actor?: { id: string | null }): Promise<ModposPullResult> {
  if (!configured()) throw conflict('Asil yönetim paneli bağlantısı tanımlı değil (LAFMALIYET_URL, LAFMALIYET_SYNC_SECRET)', 'not_configured');
  running ??= pull(now, actor).finally(() => {
    running = null;
  });
  return running;
}

async function pull(now: number, actor?: { id: string | null }): Promise<ModposPullResult> {
  const sube = subeGerekli();
  // İstekten önce bilinen işaret: çekim başarılıysa bu işaretin içeriği alınmıştır (arada değiştiyse sonraki turda yeniden)
  const isaret = panelModposIsareti();
  let res: { status: number; json: unknown };
  try {
    res = await signedFetch(env.lafmaliyetToken, 'GET', new URL(`${MODPOS_PATH}?sube=${encodeURIComponent(sube)}`, env.lafmaliyetUrl));
  } catch (e) {
    saveFailure(now, `AsilPOS öncesi günler alınamadı: ${networkErrorText(e, PANEL_DENEYIN)}`);
  }
  if (res.status === 400 && (res.json as { field?: unknown } | null)?.field === 'sube') saveFailure(now, `AsilPOS öncesi günler alınamadı: bu kasanın şube kimliği ("${sube}") Asil yönetim panelinin beklediği biçimde değil (küçük harf, rakam ve tire; Yönetim › Ayarlar ve yedek › Şube kimliği)`);
  if (res.status === 409) saveFailure(now, `AsilPOS öncesi günler alınamadı: Asil yönetim paneli bu kasayı başka bir şubeye bağlı görüyor (şube kimliği "${sube}"; Yönetim › Ayarlar ve yedek › Şube kimliği)`);
  if (res.status === 404) saveFailure(now, `AsilPOS öncesi günler alınamadı (HTTP 404): Asil yönetim paneli bu ucu henüz sunmuyor ya da adres yanlış; Asil yönetim paneli güncellenince yeniden çekin`);
  if (res.status !== 200) saveFailure(now, `AsilPOS öncesi günler alınamadı (${httpErrorText(res.status, res.json, PANEL_DENEYIN)})`);
  const parsed = modposBody.safeParse(res.json);
  if (!parsed.success) {
    const where = parsed.error.issues[0]?.path.join('.') || 'gövde';
    saveFailure(now, `AsilPOS öncesi günler okunamadı: Asil yönetim panelinin yanıtı beklenen biçimde değil (${where}); önceki günler kaldı`);
  }
  if (parsed.data.sube !== sube) saveFailure(now, `AsilPOS öncesi günler alınamadı: Asil yönetim paneli "${parsed.data.sube}" şubesinin günlerini gönderdi, bu kasa "${sube}"`);
  const days = parsed.data.days.flatMap((d) => {
    const one = modposDay.safeParse(d);
    return one.success ? [one.data] : [];
  });
  if (parsed.data.days.length && !days.length) saveFailure(now, `AsilPOS öncesi günler okunamadı: Asil yönetim panelinin günleri beklenen biçimde değil (days.0); önceki günler kaldı`);
  const products = modposProducts.safeParse(parsed.data.urunler);
  const { gunler, urunler, urunlerAylik } = modposDays({ switchDay: parsed.data.switchDay, days, urunler: products.success ? products.data : null, urunlerAylik: modposMonths(parsed.data.urunlerAylik) }, businessDate(now));
  const prev = modposState();
  // Ay listeleri de içeriktir: ilk kez gelince ya da değişince an değişir, Uzaktan'a giden günler yeniden bakılır
  const changed = JSON.stringify([prev?.gunler ?? [], prev?.urunler ?? null, prev?.urunlerAylik ?? []]) !== JSON.stringify([gunler, urunler ?? null, urunlerAylik ?? []]);
  const next: ModposState = {
    v: 1,
    kaynak: HISTORY_SOURCE,
    source: 'ladmin',
    // İçerik değişmediyse anı da değişmez: Uzaktan'a giden günler yeniden gitmez (server/sync/cloud-reports.ts)
    at: changed || !prev?.at ? now : prev.at,
    gunler,
    ...(urunler ? { urunler } : {}),
    ...(urunlerAylik ? { urunlerAylik } : {}),
    switchDay: parsed.data.switchDay,
    pulledAt: now,
    checkedAt: now,
    lastError: null,
    lastErrorAt: null,
  };
  const fx = new Effects();
  tx((t) => {
    setSyncState(MODPOS_KEY, next);
    if (isaret) setSyncState(MODPOS_OTO_KEY, { ...(otoOku() ?? { gun: '', hata: 0 }), cekilen: { sube, isaret } } satisfies ModposOto);
    if (actor)
      fx.audit(t, {
        userId: actor.id,
        action: 'sync.lafmaliyet_modpos',
        message: `Asil yönetim panelinden AsilPOS öncesi günler çekildi: ${gunler.length} gün${gunler.length ? ` (${gunler[0]!.date} ile ${gunler.at(-1)!.date} arası)` : ''}`,
        data: { days: gunler.length, changed },
      });
    fx.emit({ topic: 'sync', kind: 'lafmaliyet.modpos' });
  });
  fx.flush();
  return { days: gunler.length, from: gunler[0]?.date ?? null, to: gunler.at(-1)?.date ?? null, products: urunler?.rows.length ?? 0, productMonths: urunlerAylik?.length ?? 0, changed };
}

/**
 * Panelin ModPOS işareti (server/sync/baglanti-dagitim.ts, bağlantı sorusunun yanıtı; istek atmaz). Yalnız geçerli yanıtta
 * (`ok: true`), bağlantı tanımlı ve şube seçiliyken. Alan yoksa (eski panel) işaret unutulur: bugünkü davranış (iş günü
 * başına bir). Bozuk değer yok sayılır (önceki işaret kalır). Yalnız değişince yazılır. Hata atabilir; çağıran yakalar
 */
export function modposHaber(json: unknown, now = Date.now()): void {
  if (!json || typeof json !== 'object' || Array.isArray(json)) return;
  const o = json as { ok?: unknown; modpos?: unknown };
  if (o.ok !== true || !configured()) return;
  const sube = kasaSubesi();
  if (!sube) return;
  let isaret: string | null = null;
  if (o.modpos !== undefined && o.modpos !== null) {
    const v = typeof o.modpos === 'object' ? (o.modpos as { isaret?: unknown }).isaret : undefined;
    if (typeof v !== 'string' || !MODPOS_ISARET_DESENI.test(v)) return;
    isaret = v;
  }
  const prev = getSyncState<ModposHaber>(MODPOS_HABER_KEY);
  if (prev ? prev.sube === sube && prev.isaret === isaret : isaret === null) return;
  setSyncState(MODPOS_HABER_KEY, { sube, isaret, at: now } satisfies ModposHaber);
}

/** Panelin bu şube için bildirdiği son işaret; yoksa (eski panel, başka şubenin haberi) null */
export function panelModposIsareti(): string | null {
  const h = getSyncState<ModposHaber>(MODPOS_HABER_KEY);
  const sube = kasaSubesi();
  return h?.isaret && sube && h.sube === sube && MODPOS_ISARET_DESENI.test(h.isaret) ? h.isaret : null;
}

export type ModposOtoNedeni = 'gunluk' | 'isaret' | 'yeniden';

/**
 * Bir sonraki kendiliğinden deneme (saf okuma; `at` <= şimdi: bu turda). Bağlantı ya da şube yoksa null.
 * (a) bu iş gününde hiç deneme yok → hemen (son denemeden 5 dk geçtiyse); işaret yeni ve henüz hiç denenmemişse son
 * denemeden 5 dk sonra (b; bütçeden ve 30 dakikadan bağımsız, işaret başına bir); dördüncü başarısız denemeden sonra
 * yarının 05:00'i; son deneme başarısızsa ve bugün kendiliğinden deneme düştüyse ya da işaret yeniyse (o işaretle zaten
 * düştüyse) son denemeden 30 dk sonra (c); işaret yeniyse son denemeden 5 dk sonra (b); yoksa yarının 05:00'i (kasa
 * kapalıysa açıldıktan sonraki ilk tur)
 */
export function modposOtoKarari(now = Date.now()): { at: number; neden: ModposOtoNedeni } | null {
  if (!configured()) return null;
  const sube = kasaSubesi();
  if (!sube) return null;
  const s = modposState();
  const checked = s?.checkedAt ?? 0;
  const gun = businessDate(now);
  const enErken = checked ? checked + MODPOS_MIN_MS : 0;
  if (!checked || businessDate(checked) < gun) return { at: enErken, neden: 'gunluk' };
  const yarin = { at: businessDayStartMs(addDays(gun, 1)), neden: 'gunluk' as const };
  const oto = otoOku();
  const hata = oto?.gun === gun ? oto.hata : 0;
  const isaret = panelModposIsareti();
  const yeni = !!isaret && !ayniIsaret(oto?.cekilen, sube, isaret);
  // Henüz hiç denenmemiş yeni işaret: bütçeden ve 30 dakikadan bağımsız bir deneme (işaret başına bir; 5 dk sınırı
  // sürer). İşaret ancak başarılı bir bağlantı sorusuyla gelir: panel o an erişilebilir. Sabah internetsiz açılıp
  // dört denemesi düşen kasa, panel aynı gün içe aktarma yapınca beklemez
  if (yeni && !ayniIsaret(oto?.denenen, sube, isaret)) return { at: enErken, neden: 'isaret' };
  if (hata >= MODPOS_OTO_HATA_EN_COK) return yarin;
  if (s?.lastError) return hata > 0 || yeni ? { at: Math.max(checked + MODPOS_YENIDEN_MS, enErken), neden: yeni ? 'isaret' : 'yeniden' } : yarin;
  return yeni ? { at: enErken, neden: 'isaret' } : yarin;
}

let otoSuruyor = false;
/**
 * Kendiliğinden çekim (server/jobs.ts, dakikada bir tur): kural `modposOtoKarari`. Başarısız deneme o iş gününün
 * defterine yazılır (en çok 4). Hata işi bozmaz, Entegrasyon'da görünür (elle de çekilir)
 */
export async function modposTick(now = Date.now()): Promise<'off' | 'skip' | 'ok' | 'error'> {
  if (!configured()) return 'off';
  // ModPOS dönemi Türkiye şubelerinin (KP-12; kapı `oncekiDonem`): Türkiye dışındaki şubenin kasası sormaz
  if (!kasadaAcik('oncekiDonem')) return 'off';
  // Dönem şubenindir: şube seçilmemiş yeni kasa sormaz (durum Entegrasyon'da; hata döngüsü yok)
  if (!kasaSubesi()) return 'skip';
  // Önceki turun çekimi sürüyorsa ikinci deneme sayılmaz
  if (otoSuruyor) return 'skip';
  const karar = modposOtoKarari(now);
  if (!karar || karar.at > now) return 'skip';
  otoSuruyor = true;
  // Denemede bilinen işaret: düşerse bu işaretin bütçe dışı hakkı kullanılmış olur
  const sube = kasaSubesi();
  const isaret = panelModposIsareti();
  try {
    await pullModposDays(now);
    return 'ok';
  } catch (e) {
    try {
      const gun = businessDate(now);
      const oto = otoOku();
      const denenen = isaret && sube ? { sube, isaret } : (oto?.denenen ?? null);
      setSyncState(MODPOS_OTO_KEY, { ...oto, gun, hata: (oto?.gun === gun ? oto.hata : 0) + 1, denenen } satisfies ModposOto);
    } catch {
      // Defter yazılamazsa da tur düşmez (son deneme anı ModPOS kaydında: 5 dk sınırı sürer)
    }
    console.warn('[lafmaliyet] ModPOS dönemi alınamadı:', e instanceof Error ? e.message : e);
    return 'error';
  } finally {
    otoSuruyor = false;
  }
}

/** Yönetim › Entegrasyon › "ModPOS dönemini çek": son denemeden 5 dakika geçmediyse 429 */
export function pullModposNow(actor: { id: string | null }, now = Date.now()) {
  if (!configured()) throw conflict('Asil yönetim paneli bağlantısı tanımlı değil (LAFMALIYET_URL, LAFMALIYET_SYNC_SECRET)', 'not_configured');
  subeGerekli();
  const checked = modposState()?.checkedAt ?? 0;
  if (checked && now - checked < MODPOS_MIN_MS) {
    const min = Math.max(1, Math.ceil((MODPOS_MIN_MS - (now - checked)) / 60_000));
    throw new HttpError(429, `AsilPOS öncesi günler az önce çekildi; ${min} dakika sonra yeniden deneyin`, 'too_soon');
  }
  return pullModposDays(now, actor);
}

/** Entegrasyon'un satırı: kaç gün, hangi aralık, son çekim ve hata, sonraki kendiliğinden deneme (tutar yok) */
export function modposStatus(now = Date.now()) {
  const s = modposState();
  return {
    configured: configured(),
    pulledAt: s?.pulledAt || null,
    checkedAt: s?.checkedAt || null,
    days: s?.gunler.length ?? 0,
    from: s?.gunler[0]?.date ?? null,
    to: s?.gunler.at(-1)?.date ?? null,
    products: s?.urunler?.rows.length ?? 0,
    /** Ay ay ürün listesi sayısı (yalnız ekleme) */
    productMonths: s?.urunlerAylik?.length ?? 0,
    switchDay: s?.switchDay ?? null,
    error: s?.lastError ? { message: plainHistoryText(s.lastError), at: s.lastErrorAt ?? null } : null,
    ...modposOtoDurumu(now),
  };
}

/** Entegrasyon için kendiliğinden çekimin durumu: sonraki deneme, bugünün başarısız denemeleri, panelin işareti */
function modposOtoDurumu(now: number) {
  const karar = modposOtoKarari(now);
  const gun = businessDate(now);
  const oto = otoOku();
  const isaret = panelModposIsareti();
  return {
    /** Sonraki kendiliğinden deneme (geçmişte ya da şimdiyse: bir sonraki turda); bağlantı ya da şube yoksa null */
    nextAutoAt: karar ? Math.max(karar.at, now) : null,
    nextAutoReason: karar?.neden ?? null,
    autoFailures: oto?.gun === gun ? oto.hata : 0,
    autoMaxFailures: MODPOS_OTO_HATA_EN_COK,
    /** Panel ModPOS işareti gönderiyor */
    panelSignal: !!isaret,
    /** Panelde kasanın henüz çekmediği değişiklik var */
    pendingSignal: !!isaret && !(oto?.cekilen?.sube === kasaSubesi() && oto.cekilen.isaret === isaret),
  };
}

/** Merkez'den gelen elle yüklenmiş geçmiş (server/sync/merkez.ts `takeHistory`) */
interface ManualHistory {
  at: number;
  gunler: HistoryDay[];
  kaynak?: string;
  urunler?: HistoryProducts;
}

/**
 * Kasanın geçmiş cirosu: elle yüklenen (Merkez) ve lafmaliyet'ten gelen, tarih başına lafmaliyet'inki geçerek
 * (shared/gecmis.ts `mergeHistory`). İkisi de yoksa null
 */
export function historyStore(): HistoryStore | null {
  const manual = getSyncState<ManualHistory>(GECMIS_KEY);
  const ladmin = modposState();
  return mergeHistory(manual?.gunler?.length ? { kaynak: manual.kaynak || HISTORY_SOURCE_UNKNOWN, at: manual.at, gunler: manual.gunler, urunler: manual.urunler } : null, ladmin?.gunler.length ? ladmin : null);
}
