import { and, desc, eq, gte, inArray, isNotNull, isNull, lte, ne, notInArray, or, sql } from 'drizzle-orm';
import { ulid } from '../lib/ids';
import {
  gunFarki,
  hijyenUygun,
  IADE_NEDEN_ADLARI,
  IADE_YOLU_OLMAYAN_CINSLER,
  type IadeNedeni,
  iadeNo,
  iadeSuresi,
  IADE_SURESI_VARSAYILAN,
} from '@shared/iade';
import { islemKoduBicimi, ISLEM_KODU_BICIM_METNI, islemKoduNormal, islemKoduSorulur } from '@shared/islem-kodu';
import { tl } from '@shared/money';
import { iadeKdvDokumu, iadeSatirTutari, iadeYoluSiniri } from '@shared/order-calc';
import { addDays } from '@shared/time';
import type { IadeAramaSatiri, IadeAyarDTO, IadeBugunSatiri, IadeBelgesiDTO, IadeSiparisDTO, OncekiGunIadeleri } from '@shared/types';
import { cesitliAd } from '@shared/urun-alanlari';
import { vergiDokumuTopla } from '@shared/vergi';
import { type DB, schema, type Tx } from '../db/client';
import { type Actor, type AuthUser, need, needDirect, seesCashNumbers } from '../lib/auth';
import type { Effects } from '../lib/effects';
import { bad, conflict, HttpError, ileti, notFound } from '../lib/http';
import { paraKesri } from '@shared/money';
import { trainingDayNow } from '../lib/settings';
import { calcFor, orderItems, orderPayments } from './dto';
import { fisKoduSatisi } from './fis-kodu';
import { koduTasir } from './islem-kodu';
import { getOpenDay, requireOpenDay } from './orders';
import { stokIadeHareketi } from './stok';

/**
 * Günler arası iade (KP-17a; docs/kenya/iade-tasarim.md): mağaza kasasında önceki iş günlerinin fişinden iade belgesi.
 * Kapı (profil `perakende` ve `iade` özelliği) uçlarda (server/routes/iade.ts); kafede hiçbir işlev çağrılmaz, iade
 * tabloları boştur ve Z'nin, gün yükünün okuması boş sonuç verir (tests/iade-kafe-sabit.test.ts).
 *
 * - Asıl sipariş, kalemleri ve ödemeleri hiç değişmez: kapanmış günün Z'si, gövdesi ve fişi aynı kalır. Belge ayrı kayıttır
 *   (`returns`, `return_items`, `return_payments`), bugünün iş gününe yazılır.
 * - Yalnız önceki iş günlerinin kapanmış, kasada satılmış fişleri (sitede ödenmiş ve platform siparişi değil). Bugünün fişi
 *   var olan aynı gün akışıyla (kalem iadesi, ödeme iptali) geri alınır.
 * - Tutar kalemin ödenen payıdır (`iadeSatirTutari`); sunucu her yazmada yeniden hesaplar, ekranın gördüğü tutar yalnız
 *   denetimdir (`beklenenToplam`). Denetimler yazmayla aynı işlemde: aynı kalemin iki iadesi satılanı aşamaz.
 * - Eğitim kipinde yalnız eğitim günlerinin fişi, gerçek kipte yalnız gerçek günlerin (deneme satışı gerçek iadeye karışmaz).
 */

const AYAR_KEY = 'iade.ayar';
const NO_KEY = 'iade.no';
/** Aramanın en çok sonucu */
const ARAMA_SINIRI = 50;

type OrderRow = typeof schema.orders.$inferSelect;
type DayRow = typeof schema.businessDays.$inferSelect;
type ItemRow = typeof schema.orderItems.$inferSelect;
type MethodRow = typeof schema.paymentMethods.$inferSelect;
type ReturnRow = typeof schema.returns.$inferSelect;

export function durumOku(t: Tx | DB, key: string): unknown {
  return t.select({ value: schema.syncState.value }).from(schema.syncState).where(eq(schema.syncState.key, key)).get()?.value;
}

export function durumYaz(t: Tx, key: string, value: unknown, now = Date.now()) {
  t.insert(schema.syncState).values({ key, value, updatedAt: now }).onConflictDoUpdate({ target: schema.syncState.key, set: { value, updatedAt: now } }).run();
}

// ─── Ayar ───────────────────────────────────────────────────────────────────

export function iadeAyari(t: Tx | DB): IadeAyarDTO {
  const v = durumOku(t, AYAR_KEY) as { sureGun?: unknown } | undefined;
  return { sureGun: iadeSuresi(v?.sureGun ?? IADE_SURESI_VARSAYILAN) };
}

export function iadeAyariYaz(t: Tx, actor: Actor, fx: Effects, input: IadeAyarDTO): IadeAyarDTO {
  needDirect(actor, 'ayar.yonet');
  const once = iadeAyari(t);
  const sonra = { sureGun: iadeSuresi(input.sureGun) };
  if (once.sureGun === sonra.sureGun) return sonra;
  durumYaz(t, AYAR_KEY, sonra);
  fx.audit(t, { userId: actor.user.id, action: 'iade.ayar', entity: 'settings', message: `${actor.user.name} iade süresini ${once.sureGun} günden ${sonra.sureGun} güne değiştirdi`, data: { once: once.sureGun, sonra: sonra.sureGun } });
  fx.emit({ topic: 'settings', kind: 'iade.ayar', byUserId: actor.user.id });
  return sonra;
}

// ─── Hijyen işareti ─────────────────────────────────────────────────────────

/** "İade edilmez (hijyen)" işaretli ürünler */
export function hijyenUrunleri(t: Tx | DB): string[] {
  return t.select({ id: schema.productNoReturn.productId }).from(schema.productNoReturn).all().map((r) => r.id);
}

export function hijyenYaz(t: Tx, actor: Actor, fx: Effects, productId: string, noReturn: boolean): { productId: string; noReturn: boolean } {
  needDirect(actor, 'menu.yonet');
  const p = t.select({ id: schema.products.id, name: schema.products.name }).from(schema.products).where(eq(schema.products.id, productId)).get();
  if (!p) throw notFound('Ürün');
  const var_ = !!t.select({ id: schema.productNoReturn.productId }).from(schema.productNoReturn).where(eq(schema.productNoReturn.productId, productId)).get();
  if (var_ === noReturn) return { productId, noReturn };
  if (noReturn) t.insert(schema.productNoReturn).values({ productId, setAt: Date.now(), setBy: actor.user.id }).run();
  else t.delete(schema.productNoReturn).where(eq(schema.productNoReturn.productId, productId)).run();
  fx.audit(t, {
    userId: actor.user.id,
    action: 'iade.hijyen_isareti',
    entity: 'product',
    entityId: productId,
    message: `${actor.user.name} ${p.name} ürününü ${noReturn ? '"iade edilmez (hijyen)" işaretledi' : 'yeniden iade edilir yaptı'}`,
  });
  fx.emit({ topic: 'menu', kind: 'iade.hijyen', byUserId: actor.user.id });
  return { productId, noReturn };
}

// ─── Uygunluk ───────────────────────────────────────────────────────────────

/** Bu kipte (eğitim ya da gerçek) bu günün fişi iade edilebilir mi */
const kipUygun = (d: Pick<DayRow, 'trainingDay'>, egitim: boolean) => (egitim ? d.trainingDay !== false : d.trainingDay === false);

/** Fiş önceki günün kapanmış, kasada satılmış fişi mi; değilse nedeni */
function uygunlukHatasi(o: OrderRow, od: DayRow | undefined, bugun: DayRow, egitim: boolean): HttpError | null {
  if (!od || od.id === bugun.id || od.closedAt == null) return conflict(ileti('hata.iade_bugun.onceki'), 'iade_bugun');
  if (o.status !== 'kapali') return conflict(ileti('hata.iade_uygun_degil.kapanmamis'), 'iade_uygun_degil');
  if (o.source !== 'pos' || o.extPaid || o.platform) return conflict(ileti('hata.iade_uygun_degil.online'), 'iade_uygun_degil');
  if (!kipUygun(od, egitim)) return conflict(ileti(egitim ? 'hata.iade_uygun_degil.denemeKipi' : 'hata.iade_uygun_degil.denemeGunu'), 'iade_uygun_degil');
  return null;
}

function gunOf(t: Tx | DB, id: string): DayRow | undefined {
  return t.select().from(schema.businessDays).where(eq(schema.businessDays.id, id)).get();
}

/** Kalem başına önceki iade belgelerinin adet ve tutarı */
function oncekiIadeler(t: Tx | DB, orderId: string): Map<string, { qty: number; amount: number }> {
  const rows = t
    .select({ itemId: schema.returnItems.orderItemId, qty: sql<number>`sum(${schema.returnItems.qty})`, amount: sql<number>`sum(${schema.returnItems.amount})` })
    .from(schema.returnItems)
    .innerJoin(schema.returns, eq(schema.returns.id, schema.returnItems.returnId))
    .where(eq(schema.returns.orderId, orderId))
    .groupBy(schema.returnItems.orderItemId)
    .all();
  return new Map(rows.map((r) => [r.itemId, { qty: Number(r.qty) || 0, amount: Number(r.amount) || 0 }]));
}

/** Kalem başına sonraki günlerde iade edilen adet (mağazanın hediye fişi, server/services/hediye-fisi.ts); iadesi yoksa boş */
export const iadeEdilenAdetler = (t: Tx | DB, orderId: string): Record<string, number> => Object.fromEntries([...oncekiIadeler(t, orderId)].map(([id, r]) => [id, r.qty]));

/** Tür başına önceki iadelerde geri verilen */
function oncekiYollar(t: Tx | DB, orderId: string): { methodId: string; amount: number }[] {
  return t
    .select({ methodId: schema.returnPayments.methodId, amount: schema.returnPayments.amount })
    .from(schema.returnPayments)
    .innerJoin(schema.returns, eq(schema.returns.id, schema.returnPayments.returnId))
    .where(eq(schema.returns.orderId, orderId))
    .all();
}

const engel = (i: ItemRow, net: number): IadeSiparisDTO['lines'][number]['blocked'] => (i.voided ? 'iptal' : i.complimentary ? 'ikram' : net <= 0 ? 'tutarsiz' : null);

interface Dokum {
  o: OrderRow;
  od: DayRow;
  dto: IadeSiparisDTO;
  items: ItemRow[];
  methods: Map<string, MethodRow>;
}

function dokum(t: Tx | DB, o: OrderRow, od: DayRow, bugun: DayRow): Dokum {
  const sureGun = iadeAyari(t).sureGun;
  const items = orderItems(t, o.id);
  const net = calcFor(o, items).lineNet;
  const once = oncekiIadeler(t, o.id);
  const hijyen = new Set(hijyenUrunleri(t));
  const pays = orderPayments(t, o.id).filter((p) => !p.refundedAt);
  const methods = new Map(t.select().from(schema.paymentMethods).all().map((m) => [m.id, m]));
  const yollar = pays.filter((p) => !IADE_YOLU_OLMAYAN_CINSLER.includes(methods.get(p.methodId)?.kind ?? 'diger'));
  const sinir = iadeYoluSiniri(yollar, oncekiYollar(t, o.id));
  const ways = new Map<string, IadeSiparisDTO['ways'][number]>();
  for (const p of yollar) {
    const m = methods.get(p.methodId);
    const w = ways.get(p.methodId) ?? {
      methodId: p.methodId,
      name: p.methodName,
      kind: m?.kind ?? 'diger',
      zField: p.zField,
      paid: 0,
      left: sinir[p.methodId] ?? 0,
      reference: m && islemKoduSorulur(m.kind) && koduTasir(m, t) ? (m.reference ?? null) : null,
    };
    w.paid += p.amount;
    ways.set(p.methodId, w);
  }
  const returns = t
    .select({ id: schema.returns.id, no: schema.returns.no, at: schema.returns.createdAt, total: schema.returns.total })
    .from(schema.returns)
    .where(eq(schema.returns.orderId, o.id))
    .orderBy(schema.returns.no)
    .all();
  const dto: IadeSiparisDTO = {
    orderId: o.id,
    orderNo: o.no,
    date: od.date,
    zNo: od.zNo,
    closedAt: o.closedAt,
    total: o.total,
    late: gunFarki(od.date, bugun.date) > sureGun,
    sureGun,
    lines: items.map((i) => {
      const n = net[i.id] ?? 0;
      const r = once.get(i.id) ?? { qty: 0, amount: 0 };
      return {
        itemId: i.id,
        name: iadeSatirAdi(i),
        productId: i.productId,
        qty: i.qty,
        unitPrice: i.unitPrice,
        net: n,
        returnedQty: r.qty,
        returnedAmount: r.amount,
        blocked: engel(i, n),
        noReturn: !!i.productId && hijyen.has(i.productId),
        kdvRate: i.kdvRate,
        ...(i.taxCode ? { taxCode: i.taxCode } : {}),
      };
    }),
    ways: [...ways.values()],
    returns,
  };
  return { o, od, dto, items, methods };
}

/**
 * Değişimin asıl fişi: bugünün ya da önceki günün kapanmış kasa fişi, kalemleri ve iade yollarıyla. Önceki günün fişinde
 * iade ekranıyla aynı kural; bugünün fişi de olur (iadesi asıl satışın üstüne yazılır)
 */
export function degisimDokumu(t: Tx | DB, orderId: string): Dokum & { bugunku: boolean } {
  const bugun = getOpenDay(t);
  if (!bugun) throw new HttpError(409, ileti('hata.gunAcilmamis'), 'day_closed');
  const o = t.select().from(schema.orders).where(eq(schema.orders.id, orderId)).get();
  if (!o) throw notFound('Fiş');
  if (o.dayId === bugun.id) {
    if (o.status !== 'kapali') throw conflict(ileti('hata.iade_uygun_degil.kapanmamis'), 'iade_uygun_degil');
    if (o.source !== 'pos' || o.extPaid || o.platform) throw conflict(ileti('hata.iade_uygun_degil.online'), 'iade_uygun_degil');
    return { ...dokum(t, o, bugun, bugun), bugunku: true };
  }
  const od = gunOf(t, o.dayId);
  const hata = uygunlukHatasi(o, od, bugun, trainingDayNow());
  if (hata) throw hata;
  return { ...dokum(t, o, od!, bugun), bugunku: false };
}

/**
 * İade satırının adı (iade ekranı, belgesi ve fişi, gün yükünün `iadeler` bloğu): seçeneği ve satışta dondurulan çeşidiyle
 * ("Deneme Tabak · Mavi"); çeşitli ad panelin sınırında (160) kalır
 */
export const iadeSatirAdi = (i: Pick<typeof schema.orderItems.$inferSelect, 'name' | 'optionsText' | 'nitelikOzeti'>): string =>
  cesitliAd(i.optionsText ? `${i.name} (${i.optionsText})` : i.name, i.nitelikOzeti);

/** İade ekranının fiş dökümü (önceki günün kapanmış fişi) */
export function iadeSiparisi(t: Tx | DB, orderId: string): IadeSiparisDTO {
  const bugun = getOpenDay(t);
  if (!bugun) throw new HttpError(409, ileti('hata.gunAcilmamis'), 'day_closed');
  const o = t.select().from(schema.orders).where(eq(schema.orders.id, orderId)).get();
  if (!o) throw notFound('Fiş');
  const od = gunOf(t, o.dayId);
  const hata = uygunlukHatasi(o, od, bugun, trainingDayNow());
  if (hata) throw hata;
  return dokum(t, o, od!, bugun).dto;
}

// ─── Arama ──────────────────────────────────────────────────────────────────

export interface IadeAramaGirdisi {
  q?: string | null;
  from?: string | null;
  to?: string | null;
  min?: number | null;
  max?: number | null;
  sureDisi?: boolean;
}

/**
 * Aranan metnin koşulu: fişin iade kodu (KS21; okutulan ya da yazılan 22 rakam: yalnız o satış, bozuk ya da başka şubenin
 * kodu hata, server/services/fis-kodu.ts), fiş no (`12`, `#12`) ya da ödemenin işlem kodu (normal biçimde, baştan, en az 4
 * karakter); hiçbiri değilse null
 */
function aramaKosulu(t: Tx | DB, ham: string) {
  const O = schema.orders;
  const P = schema.payments;
  const satis = fisKoduSatisi(t, ham);
  // Bu kasanın kodu ama satış yok: hiçbir fişle eşleşmeyen koşul (arama boş döner)
  if (satis !== undefined) return eq(O.id, satis ?? '');
  const kod = islemKoduNormal(ham);
  const koda = kod.length >= 4 ? t.select({ id: P.orderId }).from(P).where(and(isNotNull(P.orderId), sql`${P.reference} like ${`${kod}%`}`)) : null;
  const no = /^#?\d{1,9}$/.test(ham) ? Number(ham.replace('#', '')) : null;
  const parca = [...(no != null ? [eq(O.no, no)] : []), ...(koda ? [inArray(O.id, koda)] : [])];
  if (!parca.length) return null;
  return parca.length === 1 ? parca[0]! : or(...parca)!;
}

/** Fişlerin iptal edilmemiş ödemeleri: tür, tutar ve işlem kodu */
function odemeleriOku(t: Tx | DB, ids: string[]): Map<string, IadeAramaSatiri['payments']> {
  const P = schema.payments;
  const odemeler = new Map<string, IadeAramaSatiri['payments']>();
  for (const p of t.select().from(P).where(and(inArray(P.orderId, ids), isNull(P.refundedAt))).all()) {
    const l = odemeler.get(p.orderId!) ?? odemeler.set(p.orderId!, []).get(p.orderId!)!;
    l.push({ name: p.methodName, amount: p.amount, reference: p.reference || null });
  }
  return odemeler;
}

/**
 * Fişi bul: fiş no (o günün sipariş numarası), ödemenin işlem kodu (KP-18; normal biçimde, baştan eşleşir), iş günü tarihi
 * aralığı ve tutar aralığı. Süre içindeki günlerle sınırlı; `sureDisi` (yetkili onayıyla, route'ta) bütün geçmiş
 */
export function iadeAra(t: Tx | DB, actor: Actor, input: IadeAramaGirdisi): IadeAramaSatiri[] {
  const bugun = getOpenDay(t);
  if (!bugun) throw new HttpError(409, ileti('hata.gunAcilmamis'), 'day_closed');
  const egitim = trainingDayNow();
  const sureGun = iadeAyari(t).sureGun;
  if (input.sureDisi) need(actor, 'iade.onay', ileti('hata.onay.sureDisiArama'), 'iade.sureDisiKonusu');
  const O = schema.orders;
  const D = schema.businessDays;
  const P = schema.payments;
  const kosul = [
    eq(O.status, 'kapali'),
    eq(O.source, 'pos'),
    eq(O.extPaid, false),
    isNull(O.platform),
    ne(O.dayId, bugun.id),
    isNotNull(D.closedAt),
    egitim ? or(isNull(D.trainingDay), eq(D.trainingDay, true)) : eq(D.trainingDay, false),
  ];
  if (!input.sureDisi) kosul.push(gte(D.date, addDays(bugun.date, -sureGun)));
  if (input.from) kosul.push(gte(D.date, input.from));
  if (input.to) kosul.push(lte(D.date, input.to));
  if (input.min != null) kosul.push(gte(O.total, input.min));
  if (input.max != null) kosul.push(lte(O.total, input.max));
  const ham = (input.q ?? '').trim();
  if (ham) {
    const parca = aramaKosulu(t, ham);
    if (!parca) return [];
    kosul.push(parca);
  }
  const rows = t
    .select({ o: O, date: D.date, zNo: D.zNo })
    .from(O)
    .innerJoin(D, eq(D.id, O.dayId))
    .where(and(...kosul))
    .orderBy(desc(O.closedAt))
    .limit(ARAMA_SINIRI)
    .all();
  if (!rows.length) return [];
  const ids = rows.map((r) => r.o.id);
  const iadeler = new Map(
    t
      .select({ orderId: schema.returns.orderId, total: sql<number>`sum(${schema.returns.total})` })
      .from(schema.returns)
      .where(inArray(schema.returns.orderId, ids))
      .groupBy(schema.returns.orderId)
      .all()
      .map((r) => [r.orderId, Number(r.total) || 0]),
  );
  const odemeler = odemeleriOku(t, ids);
  return rows.map((r) => ({
    orderId: r.o.id,
    orderNo: r.o.no,
    date: r.date,
    zNo: r.zNo,
    closedAt: r.o.closedAt,
    total: r.o.total,
    returned: iadeler.get(r.o.id) ?? 0,
    late: gunFarki(r.date, bugun.date) > sureGun,
    payments: odemeler.get(r.o.id) ?? [],
  }));
}

/**
 * Aramayla eşleşen bugünün fişleri (KS14; KP-19/3): burada iade edilmez (yazma ve döküm 409 `iade_bugun`), ekran onları
 * "bulunamadı" yerine ayrı listede Siparişler › kapanana yönlendirir. Yalnız fiş no ya da işlem koduyla aranınca; tarih ve
 * tutar süzgeci de uyar (tarih aralığı bugünü dışarıda bırakırsa boş). Kapanmış, kasada satılmış fiş (sitede ödenmiş ve
 * platform siparişi değil): Siparişler'de kalem iadesi ve satış iptali olanlar. Kör kasada (`seesCashNumbers` yok) ödemeler
 * boş gelir: kasiyer numarayla tek tek arayıp günün nakit satışlarını toplayamaz (Kapanan listesi ve dökümüyle aynı)
 */
export function iadeAraBugun(t: Tx | DB, user: AuthUser, input: IadeAramaGirdisi): IadeBugunSatiri[] {
  const ham = (input.q ?? '').trim();
  const bugun = getOpenDay(t);
  if (!ham || !bugun) return [];
  if ((input.from && input.from > bugun.date) || (input.to && input.to < bugun.date)) return [];
  const O = schema.orders;
  const parca = aramaKosulu(t, ham);
  if (!parca) return [];
  const kosul = [eq(O.dayId, bugun.id), eq(O.status, 'kapali'), eq(O.source, 'pos'), eq(O.extPaid, false), isNull(O.platform), parca];
  if (input.min != null) kosul.push(gte(O.total, input.min));
  if (input.max != null) kosul.push(lte(O.total, input.max));
  const rows = t.select().from(O).where(and(...kosul)).orderBy(desc(O.closedAt)).limit(ARAMA_SINIRI).all();
  if (!rows.length) return [];
  const odemeler = seesCashNumbers(user) ? odemeleriOku(t, rows.map((o) => o.id)) : new Map<string, IadeBugunSatiri['payments']>();
  return rows.map((o) => ({ orderId: o.id, orderNo: o.no, closedAt: o.closedAt, total: o.total, payments: odemeler.get(o.id) ?? [] }));
}

// ─── Yazma ──────────────────────────────────────────────────────────────────

export interface IadeGirdisi {
  orderId: string;
  lines: { itemId: string; qty: number; restock?: boolean | null }[];
  reason: IadeNedeni;
  note?: string | null;
  buyerName?: string | null;
  buyerPhone?: string | null;
  payments: { methodId: string; amount: number; reference?: string | null }[];
  /** Ekranın gördüğü toplam: tutmazsa 409 `iade_degisti` */
  expectTotal?: number | null;
  /** Süre dışı fişin iadesi bilerek isteniyor (ekran uyarıyı gösterdi) */
  sureDisi?: boolean;
  requestId?: string | null;
  /**
   * Yalnız değişimden (server/services/degisim.ts): tür başına yeni satışa geçen, geri verilmeyen tutar. Tamamı geçen türde
   * geri ödeme yoktur, işlem kodu istenmez
   */
  gecen?: ReadonlyMap<string, number>;
}

interface IadeSatiri {
  item: ItemRow;
  qty: number;
  amount: number;
  restock: boolean;
  hijyen: boolean;
}

/** Seçilen satırların denetimi ve tutarları (yazma ve değişimin ön izlemesi); hiçbir şey yazmaz */
export function iadeSatirlari(dto: IadeSiparisDTO, items: ItemRow[], lines: IadeGirdisi['lines'], neden: IadeNedeni): IadeSatiri[] {
  // Satırlar: kalem başına toplanır; adet tam sayı, satılan eksi önceki iadeler kadar. Belgede kalem başına tek stok durumu
  // vardır: aynı kalem iki satırda farklı durumla gelirse (biri satılabilir, biri hasarlı) toplanmaz, 400 (sonuncusu ötekini
  // ezerdi: satılabilir adet stoğa dönmez ya da hasarlı adet döner)
  const secim = new Map<string, { qty: number; restock: boolean }>();
  for (const l of lines) {
    const q = Math.trunc(l.qty);
    if (!(q >= 1)) continue;
    const s = secim.get(l.itemId);
    const restock = l.restock ?? s?.restock ?? neden !== 'kusurlu';
    if (s && s.restock !== restock) throw bad(ileti('hata.iade_stok_durumu'), 'iade_stok_durumu');
    secim.set(l.itemId, { qty: (s?.qty ?? 0) + q, restock });
  }
  if (!secim.size) throw bad(ileti('hata.items_required'), 'items_required');
  const kesir = paraKesri();
  const satirlar: IadeSatiri[] = [];
  for (const [itemId, s] of secim) {
    const line = dto.lines.find((l) => l.itemId === itemId);
    const item = items.find((i) => i.id === itemId);
    if (!line || !item) throw conflict(ileti('hata.refund_item.fisteYok'), 'refund_item');
    if (line.blocked === 'iptal') throw conflict(ileti('hata.refund_item.iptal', { urun: line.name }), 'refund_item');
    if (line.blocked === 'ikram') throw conflict(ileti('hata.refund_item.ikramOdenmez', { urun: line.name }), 'refund_item');
    if (line.blocked === 'tutarsiz') throw conflict(ileti('hata.refund_item.tutarsiz', { urun: line.name }), 'refund_item');
    const kalan = line.qty - line.returnedQty;
    if (s.qty > kalan) throw conflict(kalan > 0 ? ileti('hata.iade_adet.enCok', { urun: line.name, adet: kalan }) : ileti('hata.iade_adet.zaten', { urun: line.name }), 'iade_adet');
    if (line.noReturn && !hijyenUygun(neden, s.restock)) {
      throw new HttpError(422, ileti('hata.iade_hijyen.urun', { urun: line.name }), 'iade_hijyen');
    }
    const amount = iadeSatirTutari(line.net, line.qty, line.returnedQty, line.returnedAmount, s.qty, kesir);
    satirlar.push({ item, qty: s.qty, amount, restock: s.restock, hijyen: line.noReturn });
  }
  return satirlar;
}

/**
 * Aynı kimlikle gelen iade isteği: fiş, adetler ve geri ödeme yolları (sorulduysa kodu) yazılanla aynıysa ilk belge döner.
 * Yanıtı alınamayan istekten sonra değiştirilmişse 409: ekran "yapıldı" demez, belgenin nasıl yazıldığını söyler
 */
function yinelenenIade(belge: IadeBelgesiDTO, input: IadeGirdisi): IadeBelgesiDTO {
  const topla = (satirlar: [string, number][]) => {
    const m = new Map<string, number>();
    for (const [k, n] of satirlar) if (Math.trunc(n) > 0) m.set(k, (m.get(k) ?? 0) + Math.trunc(n));
    return JSON.stringify([...m].sort(([a], [b]) => (a < b ? -1 : 1)));
  };
  const ayni =
    belge.orderId === input.orderId &&
    topla(belge.lines.map((l) => [l.itemId, l.qty])) === topla(input.lines.map((l) => [l.itemId, l.qty])) &&
    topla(belge.payments.map((p) => [p.methodId, p.amount])) === topla(input.payments.map((p) => [p.methodId, p.amount])) &&
    belge.payments.every((p) => !p.reference || p.reference === islemKoduNormal(input.payments.find((x) => x.methodId === p.methodId)?.reference));
  if (ayni) return belge;
  throw conflict(ileti('hata.request_reused.iade', { no: iadeNo(belge.no), yollar: belge.payments.map((p) => `${p.name} ${tl(p.amount)}`).join(', ') }), 'request_reused');
}

/**
 * İade belgesini yazar (tek veritabanı işlemi, çağıranın işlemi). Sıra: yetki (`iade.onay`, yoksa yetkili PIN'i), fişin
 * uygunluğu, süre, neden, satırlar (adet, ikram ve iptal, hijyen), tutar ve beklenen toplam, yollar (tür başına sınır,
 * toplam, işlem kodu), sonra belge, stok hareketleri ve denetim kaydı. Herhangi bir ret hiçbir şey yazmaz
 */
export function iadeYaz(t: Tx, actor: Actor, fx: Effects, input: IadeGirdisi): IadeBelgesiDTO {
  needDirect(actor, 'iade.yap');
  if (input.requestId) {
    const onceki = t.select().from(schema.returns).where(eq(schema.returns.requestId, input.requestId)).get();
    if (onceki) return yinelenenIade(iadeBelgesi(t, onceki.id), input);
  }
  const bugun = requireOpenDay(t);
  const egitim = trainingDayNow();
  const o = t.select().from(schema.orders).where(eq(schema.orders.id, input.orderId)).get();
  if (!o) throw notFound('Fiş');
  const od = gunOf(t, o.dayId);
  const hata = uygunlukHatasi(o, od, bugun, egitim);
  if (hata) throw hata;
  const { dto, items, methods } = dokum(t, o, od!, bugun);
  if (dto.late && !input.sureDisi) {
    throw conflict(ileti('hata.iade_sure_disi.gun', { sure: dto.sureGun, gecen: gunFarki(od!.date, bugun.date) }), 'iade_sure_disi');
  }
  const neden = input.reason;
  const not = input.note?.trim().slice(0, 200) || null;
  if (neden === 'diger' && !not) throw bad(ileti('hata.note_required.diger'), 'note_required');

  const satirlar = iadeSatirlari(dto, items, input.lines, neden);
  const total = satirlar.reduce((a, s) => a + s.amount, 0);
  if (input.expectTotal != null && input.expectTotal !== total) throw conflict(ileti('hata.iade_degisti.dokum'), 'iade_degisti');
  if (total <= 0) throw conflict(ileti('hata.refund_zero'), 'refund_zero');

  // Yollar: tür başına toplanır; tür asıl fişte olmalı, kalanı aşmamalı; toplam belgenin tutarına eşit
  const yollar = new Map<string, { amount: number; reference: string | null }>();
  for (const p of input.payments) {
    const a = Math.trunc(p.amount);
    if (!(a > 0)) continue;
    const y = yollar.get(p.methodId);
    yollar.set(p.methodId, { amount: (y?.amount ?? 0) + a, reference: y?.reference ?? (p.reference ?? null) });
  }
  const odenen = [...yollar.values()].reduce((a, y) => a + y.amount, 0);
  if (odenen !== total) throw bad(ileti('hata.iade_yolu_toplam.tutar', { odenen: tl(odenen), toplam: tl(total) }), 'iade_yolu_toplam');
  const yazilacak: { method: MethodRow | undefined; way: IadeSiparisDTO['ways'][number]; amount: number; reference: string | null }[] = [];
  for (const [methodId, y] of yollar) {
    const way = dto.ways.find((w) => w.methodId === methodId);
    if (!way) throw bad(ileti('hata.iade_yolu.odenmemis'), 'iade_yolu');
    if (y.amount > way.left) throw conflict(ileti('hata.iade_yolu_siniri.tutar', { yol: way.name, tutar: tl(way.left) }), 'iade_yolu_siniri');
    const method = methods.get(methodId);
    let reference: string | null = null;
    if (way.reference && y.amount > (input.gecen?.get(methodId) ?? 0)) {
      const kod = islemKoduNormal(y.reference);
      if (!kod && way.reference === 'zorunlu') throw bad(ileti('hata.reference_required.iade', { yol: way.name }), 'reference_required');
      if (kod) {
        const bicim = islemKoduBicimi(kod, way.kind);
        if (bicim) throw bad(ISLEM_KODU_BICIM_METNI[bicim], 'reference_format').sozlu(`hata.reference_format.${bicim}`);
        reference = kod;
      }
    }
    yazilacak.push({ method, way, amount: y.amount, reference });
  }

  const approverId = need(actor, 'iade.onay', ileti('hata.onay.iade'), 'iade.onayKonusu');

  const now = Date.now();
  const enBuyuk = Number(t.select({ n: sql<number>`max(${schema.returns.no})` }).from(schema.returns).get()?.n) || 0;
  const sayac = Number((durumOku(t, NO_KEY) as { no?: unknown } | undefined)?.no) || 0;
  const no = Math.max(enBuyuk, sayac) + 1;
  durumYaz(t, NO_KEY, { no }, now);
  const id = ulid(now);
  const buyerName = input.buyerName?.trim().slice(0, 80) || null;
  const buyerPhone = input.buyerPhone?.trim().slice(0, 30) || null;
  t.insert(schema.returns)
    .values({ id, no, orderId: o.id, orderDayId: od!.id, dayId: bugun.id, createdAt: now, userId: actor.user.id, approverId, reason: neden, note: not, buyerName, buyerPhone, total, late: dto.late, training: egitim, requestId: input.requestId || null })
    .run();
  t.insert(schema.returnItems)
    .values(satirlar.map((s) => ({ id: ulid(now), returnId: id, orderItemId: s.item.id, productId: s.item.productId, name: iadeSatirAdi(s.item), qty: s.qty, amount: s.amount, kdvRate: s.item.kdvRate, taxCode: s.item.taxCode, restock: s.restock })))
    .run();
  t.insert(schema.returnPayments)
    .values(yazilacak.map((y) => ({ id: ulid(now), returnId: id, methodId: y.way.methodId, methodName: y.method?.name ?? y.way.name, zField: y.method?.zField ?? y.way.zField, kind: y.method?.kind ?? y.way.kind, amount: y.amount, reference: y.reference })))
    .run();

  let hareket = 0;
  for (const s of satirlar) hareket += stokIadeHareketi(t, { returnId: id, orderId: o.id, productId: s.item.productId, isService: s.item.isService, qty: s.qty, restock: s.restock, userId: actor.user.id }, now);

  const belge = iadeNo(no);
  const hijyen = satirlar.filter((s) => s.hijyen);
  const yolMetni = yazilacak.map((y) => `${y.method?.name ?? y.way.name} ${tl(y.amount)}`).join(', ');
  fx.audit(t, {
    userId: actor.user.id,
    approverId,
    action: 'iade.yap',
    orderId: o.id,
    entity: 'return',
    entityId: id,
    amount: total,
    message: `${actor.user.name} ${od!.date.split('-').reverse().join('.')} tarihli #${o.no} fişinden ${belge} iadesi yaptı: ${tl(total)} (${IADE_NEDEN_ADLARI[neden]}${not ? `: ${not}` : ''}); ${yolMetni}`,
    data: {
      no,
      reason: neden,
      late: dto.late,
      training: egitim,
      lines: satirlar.map((s) => ({ name: cesitliAd(s.item.name, s.item.nitelikOzeti), qty: s.qty, amount: s.amount, restock: s.restock })),
      payments: yazilacak.map((y) => ({ name: y.method?.name ?? y.way.name, amount: y.amount })),
    },
  });
  if (dto.late) {
    fx.audit(t, {
      userId: actor.user.id,
      approverId,
      action: 'iade.sure_disi',
      severity: 'uyari',
      orderId: o.id,
      entity: 'return',
      entityId: id,
      amount: total,
      message: `${belge}: #${o.no} fişi ${dto.sureGun} günlük iade süresinin dışındaydı (${gunFarki(od!.date, bugun.date)} gün); yetkili onayıyla iade edildi`,
    });
  }
  if (hijyen.length) {
    fx.audit(t, {
      userId: actor.user.id,
      approverId,
      action: 'iade.hijyen',
      severity: 'uyari',
      orderId: o.id,
      entity: 'return',
      entityId: id,
      message: `${belge}: iade edilmez (hijyen) ürün kusurlu olarak geri alındı: ${hijyen.map((s) => `${s.qty}× ${s.item.name}`).join(', ')}`,
    });
  }
  fx.emit({ topic: 'cash', kind: 'iade.yazildi', byUserId: actor.user.id });
  fx.emit({ topic: 'orders', kind: 'iade.yazildi', orderId: o.id, byUserId: actor.user.id });
  if (hareket) fx.emit({ topic: 'stock', kind: 'stok.hareket', byUserId: actor.user.id });
  return iadeBelgesi(t, id);
}

// ─── Okuma ──────────────────────────────────────────────────────────────────

export function iadeBelgesi(t: Tx | DB, id: string): IadeBelgesiDTO {
  const r = t.select().from(schema.returns).where(eq(schema.returns.id, id)).get();
  if (!r) throw notFound('İade belgesi');
  return belgeDTO(t, r);
}

function belgeDTO(t: Tx | DB, r: ReturnRow): IadeBelgesiDTO {
  const o = t.select({ no: schema.orders.no }).from(schema.orders).where(eq(schema.orders.id, r.orderId)).get();
  const od = gunOf(t, r.orderDayId);
  const ad = (uid: string | null) => (uid ? (t.select({ name: schema.users.name }).from(schema.users).where(eq(schema.users.id, uid)).get()?.name ?? null) : null);
  const lines = t.select().from(schema.returnItems).where(eq(schema.returnItems.returnId, r.id)).all();
  const pays = t.select().from(schema.returnPayments).where(eq(schema.returnPayments.returnId, r.id)).all();
  // Değişimin iadesi: tutarın bir kısmı ya da tamamı yeni satışa geçti; ekran iade fişi yerine değişim fişini basar
  const degisim = t.select({ no: schema.exchanges.no, saleId: schema.exchanges.saleId }).from(schema.exchanges).where(eq(schema.exchanges.returnId, r.id)).get();
  return {
    id: r.id,
    no: r.no,
    at: r.createdAt,
    orderId: r.orderId,
    orderNo: o?.no ?? 0,
    originalDate: od?.date ?? '',
    originalZNo: od?.zNo ?? 0,
    reason: r.reason,
    note: r.note,
    buyerName: r.buyerName,
    buyerPhone: r.buyerPhone,
    total: r.total,
    late: r.late,
    training: r.training,
    userName: ad(r.userId),
    approverName: ad(r.approverId),
    lines: lines.map((l) => ({ itemId: l.orderItemId, name: l.name, qty: l.qty, amount: l.amount, kdvRate: l.kdvRate, ...(l.taxCode ? { taxCode: l.taxCode } : {}), restock: l.restock })),
    payments: pays.map((p) => ({ methodId: p.methodId, name: p.methodName, kind: p.kind, amount: p.amount, reference: p.reference })),
    kdv: iadeKdvDokumu(lines),
    ...(degisim ? { exchange: degisim } : {}),
  };
}

/** Bugünün (açık günün) iade belgeleri, en yeni üstte */
export function bugunkuIadeler(t: Tx | DB): IadeBelgesiDTO[] {
  const bugun = getOpenDay(t);
  if (!bugun) return [];
  return t.select().from(schema.returns).where(eq(schema.returns.dayId, bugun.id)).orderBy(desc(schema.returns.no)).all().map((r) => belgeDTO(t, r));
}

// ─── Z ve gün yükü ──────────────────────────────────────────────────────────

/**
 * Günün önceki gün iadeleri bloğu (Z'nin `oncekiGunIadeleri`): belge sayısı, toplam, nakit, tür başına ve KDV dökümü
 * (belge başına ayrılan dökümlerin toplamı), belgeler. İadesi olmayan günde (kafede her gün) null: Z ve gövde aynı kalır
 */
export function oncekiGunIadeleri(t: Tx | DB, dayId: string): OncekiGunIadeleri | null {
  const rows = t.select().from(schema.returns).where(eq(schema.returns.dayId, dayId)).orderBy(schema.returns.no).all();
  if (!rows.length) return null;
  const ids = rows.map((r) => r.id);
  const lines = t.select().from(schema.returnItems).where(inArray(schema.returnItems.returnId, ids)).all();
  const pays = t.select().from(schema.returnPayments).where(inArray(schema.returnPayments.returnId, ids)).all();
  const methods = new Map(t.select({ id: schema.paymentMethods.id, channel: schema.paymentMethods.channel }).from(schema.paymentMethods).all().map((m) => [m.id, m.channel]));
  const orders = new Map(t.select({ id: schema.orders.id, no: schema.orders.no }).from(schema.orders).where(inArray(schema.orders.id, rows.map((r) => r.orderId))).all().map((o) => [o.id, o.no]));
  const days = new Map(t.select({ id: schema.businessDays.id, date: schema.businessDays.date, zNo: schema.businessDays.zNo }).from(schema.businessDays).where(inArray(schema.businessDays.id, rows.map((r) => r.orderDayId))).all().map((d) => [d.id, d]));
  const byMethod = new Map<string, OncekiGunIadeleri['payments'][number]>();
  for (const p of pays) {
    const m = byMethod.get(p.methodId) ?? { methodId: p.methodId, name: p.methodName, zField: p.zField, kind: p.kind, channel: methods.get(p.methodId) ?? null, count: 0, amount: 0 };
    m.count += 1;
    m.amount += p.amount;
    byMethod.set(p.methodId, m);
  }
  const kdv = vergiDokumuTopla(rows.flatMap((r) => iadeKdvDokumu(lines.filter((l) => l.returnId === r.id))));
  return {
    count: rows.length,
    total: rows.reduce((a, r) => a + r.total, 0),
    cash: pays.filter((p) => p.zField === 'cash').reduce((a, p) => a + p.amount, 0),
    payments: [...byMethod.values()].sort((a, b) => b.amount - a.amount),
    kdv,
    docs: rows.map((r) => ({
      id: r.id,
      no: r.no,
      at: r.createdAt,
      orderNo: orders.get(r.orderId) ?? 0,
      originalDate: days.get(r.orderDayId)?.date ?? '',
      originalZNo: days.get(r.orderDayId)?.zNo ?? 0,
      reason: r.reason,
      late: r.late,
      total: r.total,
      lines: lines.filter((l) => l.returnId === r.id).map((l) => ({ name: l.name, qty: l.qty, amount: l.amount, restock: l.restock })),
    })),
  };
}

// ─── Deneme ─────────────────────────────────────────────────────────────────

/**
 * Denemeyi bitir (server/services/deneme.ts): bütün iade belgeleri ve iade sayacı silinir (stok hareketleri stok
 * tablolarıyla birlikte silinir). Hijyen işaretleri ve iade süresi kurulumdur, kalır
 */
export function iadeTablolariniSil(t: Tx) {
  t.delete(schema.returnPayments).run();
  t.delete(schema.returnItems).run();
  t.delete(schema.returns).run();
  t.delete(schema.syncState).where(eq(schema.syncState.key, NO_KEY)).run();
}

/**
 * Silinen günlerin iadeleri (deneme günlerinin silinmesi): o günlerde yazılan ve o günlerin siparişlerinden yapılan
 * belgeler. Kimlikleri döner (stok hareketleri çağıranda silinir). Sayaç geri gitmez
 */
export function gunlerinIadeleri(t: Tx | DB, dayIds: readonly string[]): string[] {
  if (!dayIds.length) return [];
  return t
    .select({ id: schema.returns.id })
    .from(schema.returns)
    .where(or(inArray(schema.returns.dayId, [...dayIds]), inArray(schema.returns.orderDayId, [...dayIds])))
    .all()
    .map((r) => r.id);
}

/**
 * Verilen günlerin fişlerinden, bu günlerin DIŞINDAKİ bir günde yazılmış iade belgelerinin asıl günleri (gün silmenin
 * engeli; server/services/deneme.ts). Kafede tablo boştur
 */
export function baskaGundeIadeEdilenler(t: Tx | DB, dayIds: readonly string[]): string[] {
  if (!dayIds.length) return [];
  const R = schema.returns;
  return t
    .selectDistinct({ id: R.orderDayId })
    .from(R)
    .where(and(inArray(R.orderDayId, [...dayIds]), notInArray(R.dayId, [...dayIds])))
    .all()
    .map((r) => r.id);
}

export function iadeleriSil(t: Tx, ids: readonly string[]): number {
  if (!ids.length) return 0;
  return t.delete(schema.returns).where(inArray(schema.returns.id, [...ids])).run().changes;
}
