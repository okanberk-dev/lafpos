import { eq, inArray, or, sql } from 'drizzle-orm';
import { type DegisimDTO, type DegisimFisi, degisimNo, DEGISIM_NOTU, type DegisimOnizleme, type DegisimPlani, degisimPlani, type DegisimSatiri, type DegisimYolu } from '@shared/degisim';
import { cevir } from '@shared/dil';
import { gunFarki, type IadeNedeni, iadeNo } from '@shared/iade';
import { islemKoduNormal } from '@shared/islem-kodu';
import { tl } from '@shared/money';
import { iadeKdvDokumu, refundCalc, refundKeeps } from '@shared/order-calc';
import { fisDili } from '@shared/profil';
import type { IadeSiparisDTO } from '@shared/types';
import { etkinVergiKodu } from '@shared/vergi';
import { type DB, schema, type Tx } from '../db/client';
import { type Actor, need, needDirect } from '../lib/auth';
import type { Effects } from '../lib/effects';
import { bad, conflict, ileti, notFound } from '../lib/http';
import { ulid } from '../lib/ids';
import { kasaProfili } from '../lib/profil';
import { trainingDayNow } from '../lib/settings';
import { bekleyenSatisaYazilmaz } from './bekleyen-satis';
import { calcFor, calcInputFor, orderItems, orderPayments } from './dto';
import { fisKoduAlani } from './fis-kodu';
import { degisimDokumu, durumOku, durumYaz, type IadeGirdisi, iadeSatirAdi, iadeSatirlari, iadeYaz } from './iade';
import { islemKoduCinsi } from './islem-kodu';
import { addPayment, assertNoUnpricedLine, assertPosOrder, loadOrder, recalc, refundItems, requireOpenDay } from './orders';

/**
 * Tek akışta değişim (mağaza; docs/kenya/iade-tasarim.md §9): bir iade ile bir yeni satış tek veritabanı işleminde yazılır.
 * Yeni para kuralı yoktur; iade ve satış bugünkü işlevlerle yapılır:
 *
 * - Önceki günün fişi `iadeYaz` (iade belgesi), bugünün fişi `refundItems` (asıl satış küçülür); denetimleri, onayları, stok
 *   hareketleri ve denetim kayıtları kendilerinindir.
 * - İadenin yeni satışı karşılayan kısmı (`degisimPlani`) aynı ödeme türleriyle ve asıl ödemenin koduyla yeni satışa yazılır
 *   (`addPayment` iç yolu): her tür gerçekte el değiştiren paraya iner. Rapor, gün sonu ve panel yeni alan istemez.
 * - Fark: yeni ürün pahalıysa olağan ödeme (kendi koduyla), ucuzsa kalan geri verilir; yalnız geri verilen kısım kod ister.
 *
 * Herhangi bir ret her şeyi geri alır. Kapı (`magazaIade`) uçta; kafede hiçbir işlev çağrılmaz, tablo boştur
 */

const NO_KEY = 'degisim.no';

type PaymentRow = typeof schema.payments.$inferSelect;
type ExchangeRow = typeof schema.exchanges.$inferSelect;

export interface DegisimOdemesi {
  methodId: string;
  amount: number;
  given?: number | null;
  reference?: string | null;
  referenceOverride?: boolean;
  customerId?: string | null;
  note?: string | null;
}

export interface DegisimGirdisi {
  requestId: string;
  orderId: string;
  returnLines: IadeGirdisi['lines'];
  reason: IadeNedeni;
  note?: string | null;
  saleId: string;
  /** Ekranın gördüğü tutarlar: tutmazsa 409 `exchange_changed` */
  expectReturn: number;
  expectNew: number;
  /** Farkın alındığı ödemeler (yeni ürün pahalıysa) */
  payments: DegisimOdemesi[];
  /** Geri verilen fark (yeni ürün ucuzsa): tür, tutar ve geri ödemenin kodu */
  refunds: { methodId: string; amount: number; reference?: string | null }[];
  sureDisi?: boolean;
}

const degisti = () => conflict(ileti('hata.exchange_changed'), 'exchange_changed');

/**
 * Asıl fişin dökümü (bugünün fişi de). Yalnız bu fişin ödeme yolları gelir, günün toplamı gelmez: kör kasada da kalem
 * iadesinin gördüğü kadarı (server/services/history.ts `fisOdemeleri`)
 */
export function degisimFisDokumu(t: Tx | DB, orderId: string): IadeSiparisDTO {
  const d = degisimDokumu(t, orderId);
  return d.bugunku ? { ...d.dto, bugun: true } : d.dto;
}

interface Hesap {
  iade: number;
  yollar: DegisimYolu[];
  /** Tür başına, asıl ödemelerden geri dönen kısımlar (alındıkları sırayla) */
  kaynak: { odeme: PaymentRow; tutar: number }[];
}

/** Seçilen satırların iade tutarı ve ödeme yolları; hiçbir şey yazmaz (ekranın ön izlemesi ve yazma aynı hesap) */
function hesapla(t: Tx | DB, d: ReturnType<typeof degisimDokumu>, lines: IadeGirdisi['lines'], reason: IadeNedeni): Hesap {
  const satirlar = iadeSatirlari(d.dto, d.items, lines, reason);
  const pays = orderPayments(t, d.o.id).filter((p) => !p.refundedAt);
  if (d.bugunku) {
    // Bugünün fişi: iadenin ortak hesabı (`refundItems` ile aynı); ödemeler sondan başlayarak geri döner
    const plan = refundCalc(calcInputFor(d.o, d.items), satirlar.map((s) => ({ lineId: s.item.id, qty: s.qty })));
    const kalan = refundKeeps(pays, plan.total);
    const kaynak = pays.map((odeme, i) => ({ odeme, tutar: odeme.amount - (kalan[i] ?? 0) })).filter((k) => k.tutar > 0);
    const yollar = new Map<string, DegisimYolu>();
    for (const k of kaynak) {
      const way = d.dto.ways.find((w) => w.methodId === k.odeme.methodId);
      const y = yollar.get(k.odeme.methodId) ?? { methodId: k.odeme.methodId, name: k.odeme.methodName, kind: d.methods.get(k.odeme.methodId)?.kind ?? 'diger', left: 0, reference: way?.reference ?? null };
      y.left += k.tutar;
      yollar.set(k.odeme.methodId, y);
    }
    return { iade: plan.refund, yollar: [...yollar.values()], kaynak };
  }
  // Önceki günün fişi: tür başına kalan sınır (`iadeYaz` ile aynı); önceki iadeler ödemelerin sonundan düşülür
  const kaynak = d.dto.ways.flatMap((w) => {
    const turun = pays.filter((p) => p.methodId === w.methodId);
    const kalan = refundKeeps(turun, w.left);
    return turun.map((odeme, i) => ({ odeme, tutar: kalan[i] ?? 0 })).filter((k) => k.tutar > 0);
  });
  return {
    iade: satirlar.reduce((a, s) => a + s.amount, 0),
    yollar: d.dto.ways.map((w) => ({ methodId: w.methodId, name: w.name, kind: w.kind, left: w.left, reference: w.reference })),
    kaynak,
  };
}

/** Ekranın ön izlemesi: seçilen satırların iade tutarı ve yolları. Ret nedenleri yazmayla aynıdır; onay istenmez */
export function degisimOnizle(t: Tx | DB, input: Pick<DegisimGirdisi, 'orderId' | 'returnLines' | 'reason'>): DegisimOnizleme {
  const d = degisimDokumu(t, input.orderId);
  const h = hesapla(t, d, input.returnLines, input.reason);
  if (h.iade <= 0) throw conflict(ileti('hata.refund_zero'), 'refund_zero');
  return { returnTotal: h.iade, ways: h.yollar };
}

/** Ekranın geri verilen tutarları sunucunun planıyla aynı mı (tür başına) */
function geriOdemelerTutarli(refunds: DegisimGirdisi['refunds'], plan: DegisimPlani): boolean {
  const gelen = new Map<string, number>();
  for (const r of refunds) gelen.set(r.methodId, (gelen.get(r.methodId) ?? 0) + r.amount);
  const beklenen = plan.yollar.filter((y) => y.geri > 0);
  return gelen.size === beklenen.length && beklenen.every((y) => gelen.get(y.methodId) === y.geri);
}

/** İsteğin parası: ödemeler ve geri ödemeler (tür, tutar, kod), sıradan bağımsız */
const istekParasi = (input: Pick<DegisimGirdisi, 'payments' | 'refunds'>): string[] => {
  const satir = (yon: string) => (p: { methodId: string; amount: number; reference?: string | null }) => [yon, p.methodId, p.amount, islemKoduNormal(p.reference)].join('|');
  return [...input.payments.map(satir('al')), ...input.refunds.map(satir('ver'))].sort();
};

/**
 * Aynı kimlikle gelen istek yazılmış değişimle aynı mı. Yanıtı alınamayan istekten sonra ödeme değiştirilmişse "tamam" denmez:
 * alınan ikinci ödeme hiçbir yere yazılmamış olurdu. 409 değişimin nasıl yazıldığını söyler
 */
function yinelemeDenetle(onceki: ExchangeRow, input: DegisimGirdisi): void {
  if (onceki.orderId !== input.orderId || onceki.saleId !== input.saleId) throw conflict(ileti('hata.exchange_changed'), 'request_reused');
  const { istek, returnTotal, newTotal, difference, payments, refunds } = onceki.receipt;
  if (returnTotal === input.expectReturn && newTotal === input.expectNew && JSON.stringify(istek) === JSON.stringify(istekParasi(input))) return;
  const yollar = (difference > 0 ? payments : refunds).map((p) => `${p.name} ${tl(p.amount)}`).join(', ');
  const kayit = difference > 0 ? ({ anahtar: 'degisim.kayit.alindi', degerler: { yollar } } as const) : difference < 0 ? ({ anahtar: 'degisim.kayit.verildi', degerler: { yollar } } as const) : ({ anahtar: 'degisim.kayit.yok' } as const);
  throw conflict(ileti('hata.request_reused.degisim', { no: degisimNo(onceki.no), kayit }), 'request_reused');
}

/**
 * Değişimi yazar (çağıranın veritabanı işlemi). Aynı istek (`requestId`, ödemeler ve tutarlar) ilk sonucu döner. Sıra: yeni satışın denetimi, iadenin
 * tutarı ve planı, iade, geçen ödemeler, farkın ödemeleri (satış kapanır), değişim kaydı ve denetim kaydı
 */
export function degisimYaz(t: Tx, actor: Actor, fx: Effects, input: DegisimGirdisi): DegisimDTO {
  needDirect(actor, 'iade.yap');
  needDirect(actor, 'odeme.al');
  const onceki = t.select().from(schema.exchanges).where(eq(schema.exchanges.requestId, input.requestId)).get();
  if (onceki) {
    yinelemeDenetle(onceki, input);
    return degisimDTO(t, onceki);
  }
  const gun = requireOpenDay(t);
  const not = input.note?.trim().slice(0, 200) || null;
  if (input.reason === 'diger' && !not) throw bad(ileti('hata.note_required.diger'), 'note_required');

  // Yeni satış: bu günün açık, ödemesi alınmamış tezgâh satışı
  if (input.saleId === input.orderId) throw conflict(ileti('hata.exchange_sale'), 'exchange_sale');
  const acik = loadOrder(t, input.saleId);
  assertPosOrder(acik);
  if (acik.status !== 'acik' || acik.type !== 'tezgah' || acik.dayId !== gun.id || orderPayments(t, acik.id).some((p) => !p.refundedAt)) {
    throw conflict(ileti('hata.exchange_sale'), 'exchange_sale');
  }
  bekleyenSatisaYazilmaz(t, acik.id);
  assertNoUnpricedLine(t, acik);
  const satis = recalc(t, acik.id);
  if (satis.total <= 0) throw conflict(ileti('hata.exchange_empty'), 'exchange_empty');

  const d = degisimDokumu(t, input.orderId);
  const h = hesapla(t, d, input.returnLines, input.reason);
  if (h.iade <= 0) throw conflict(ileti('hata.refund_zero'), 'refund_zero');
  if (h.iade !== input.expectReturn || satis.total !== input.expectNew) throw degisti();
  const plan = degisimPlani(h.yollar, h.iade, satis.total);
  if (!plan.yeter) throw conflict(ileti('hata.exchange_ways'), 'iade_yolu_siniri');
  const alinacak = Math.max(0, plan.fark);
  if (input.payments.reduce((a, p) => a + p.amount, 0) !== alinacak || !geriOdemelerTutarli(input.refunds, plan)) throw degisti();

  // (a) İade, kendi denetimleriyle
  const gecen = new Map(plan.yollar.map((y) => [y.methodId, y.gecen]));
  const kodlar = new Map(input.refunds.map((r) => [r.methodId, r.reference ?? null]));
  let returnId: string | null = null;
  let returnNo: number | null = null;
  let iadeSatirKaydi: DegisimFisi['returned'];
  let iadeKdv: DegisimFisi['returnedKdv'];
  let approverId: string | null;
  let geriKodlari: Map<string, string | null>;
  if (d.bugunku) {
    // Onayın sahibi değişim kaydına da yazılır (iade kendi kaydına yazar)
    approverId = need(actor, 'odeme.iade', ileti('hata.onay.iade'));
    const ad = cevir(fisDili(kasaProfili(t)), `iade.neden.${input.reason}`);
    const r = refundItems(t, actor, fx, input.orderId, {
      items: input.returnLines.map((l) => ({ itemId: l.itemId, qty: l.qty, damaged: !(l.restock ?? input.reason !== 'kusurlu') })),
      reason: not ? `${ad}: ${not}` : ad,
      references: plan.yollar.filter((y) => y.geri > 0).map((y) => ({ methodId: y.methodId, reference: kodlar.get(y.methodId) ?? null })),
    });
    if (r.refunded !== h.iade || !r.fis) throw degisti();
    iadeSatirKaydi = r.fis.lines.map(({ name, qty, amount, kdvRate, taxCode, restock }) => ({ name, qty, amount, kdvRate, ...(taxCode ? { taxCode } : {}), restock }));
    iadeKdv = r.fis.kdv;
    geriKodlari = new Map(r.fis.payments.map((p) => [p.methodId, p.reference]));
  } else {
    const belge = iadeYaz(t, actor, fx, {
      orderId: input.orderId,
      lines: input.returnLines,
      reason: input.reason,
      note: not,
      payments: plan.yollar.map((y) => ({ methodId: y.methodId, amount: y.gecen + y.geri, reference: y.geri > 0 ? (kodlar.get(y.methodId) ?? null) : null })),
      expectTotal: h.iade,
      sureDisi: input.sureDisi,
      gecen,
    });
    returnId = belge.id;
    returnNo = belge.no;
    approverId = t.select({ id: schema.returns.approverId }).from(schema.returns).where(eq(schema.returns.id, belge.id)).get()?.id ?? null;
    iadeSatirKaydi = belge.lines.map(({ name, qty, amount, kdvRate, taxCode, restock }) => ({ name, qty, amount, kdvRate, ...(taxCode ? { taxCode } : {}), restock }));
    iadeKdv = belge.kdv;
    geriKodlari = new Map(belge.payments.map((p) => [p.methodId, p.reference]));
  }

  const now = Date.now();
  const enBuyuk = Number(t.select({ n: sql<number>`max(${schema.exchanges.no})` }).from(schema.exchanges).get()?.n) || 0;
  const sayac = Number((durumOku(t, NO_KEY) as { no?: unknown } | undefined)?.no) || 0;
  const no = Math.max(enBuyuk, sayac) + 1;
  durumYaz(t, NO_KEY, { no }, now);

  // (b, c) Geçen kısım: tür başına, asıl ödemenin kendi koduyla; kod o ödemeye aittir, yeniden denetlenmez
  const kalanGecen = new Map(gecen);
  const kaynaklar: Record<string, string> = {};
  for (const k of h.kaynak) {
    const tutar = Math.min(k.tutar, kalanGecen.get(k.odeme.methodId) ?? 0);
    if (tutar <= 0) continue;
    kalanGecen.set(k.odeme.methodId, kalanGecen.get(k.odeme.methodId)! - tutar);
    const r = addPayment(
      t,
      actor,
      fx,
      satis.id,
      { methodId: k.odeme.methodId, amount: tutar, customerId: k.odeme.customerId, note: `${DEGISIM_NOTU}${no}` },
      { reference: k.odeme.reference || null, kind: islemKoduCinsi(t, k.odeme), degisim: true, ayniBorc: true },
    );
    kaynaklar[r.payment.id] = k.odeme.id;
  }

  // (d) Fark: olağan ödemeler, kendi denetimleriyle
  const odemeler: DegisimFisi['payments'] = [];
  for (const p of input.payments) {
    const r = addPayment(t, actor, fx, satis.id, { methodId: p.methodId, amount: p.amount, given: p.given, reference: p.reference, referenceOverride: p.referenceOverride, customerId: p.customerId, note: p.note ?? undefined });
    odemeler.push({ name: r.payment.methodName, amount: r.payment.amount, given: p.given ?? null, change: r.change, reference: r.payment.reference ?? null });
  }

  // (e) Son ödemeyle satış kapandı
  const kapanan = loadOrder(t, satis.id);
  if (kapanan.status !== 'kapali' || kapanan.paid !== kapanan.total) throw degisti();

  const items = orderItems(t, kapanan.id);
  const hesap = calcFor(kapanan, items);
  const satilan: DegisimSatiri[] = items
    .filter((i) => !i.voided)
    .map((i) => {
      const taxCode = i.taxCode ?? etkinVergiKodu(i.kdvRate);
      return { name: iadeSatirAdi(i), qty: i.qty, amount: hesap.lineNet[i.id] ?? 0, kdvRate: i.kdvRate, ...(taxCode ? { taxCode } : {}) };
    });
  const ad = (id: string | null) => (id ? (t.select({ name: schema.users.name }).from(schema.users).where(eq(schema.users.id, id)).get()?.name ?? null) : null);
  const fis: DegisimFisi = {
    no,
    at: now,
    orderId: d.o.id,
    orderNo: d.o.no,
    originalDate: d.od.date,
    returnNo,
    reason: input.reason,
    note: not,
    saleId: kapanan.id,
    saleNo: kapanan.no,
    returnTotal: h.iade,
    newTotal: kapanan.total,
    carried: plan.gecen,
    difference: plan.fark,
    returned: iadeSatirKaydi,
    returnedKdv: iadeKdv,
    sold: satilan,
    soldKdv: iadeKdvDokumu(satilan),
    discount: hesap.lineDiscounts + hesap.orderDiscount,
    carriedBy: plan.yollar.filter((y) => y.gecen > 0).map((y) => ({ name: y.name, amount: y.gecen })),
    payments: odemeler,
    refunds: plan.yollar.filter((y) => y.geri > 0).map((y) => ({ name: y.name, kind: y.kind, amount: y.geri, reference: geriKodlari.get(y.methodId) ?? null })),
    training: trainingDayNow(),
    userName: actor.user.name,
    approverName: ad(approverId),
  };
  const row: ExchangeRow = {
    id: ulid(now),
    no,
    orderId: d.o.id,
    returnId,
    saleId: kapanan.id,
    carried: plan.gecen,
    difference: plan.fark,
    dayId: gun.id,
    createdAt: now,
    userId: actor.user.id,
    approverId,
    requestId: input.requestId,
    receipt: { ...fis, istek: istekParasi(input), kaynaklar },
  };
  t.insert(schema.exchanges).values(row).run();
  const farkMetni = plan.fark > 0 ? `${tl(plan.fark)} alındı` : plan.fark < 0 ? `${tl(-plan.fark)} geri verildi` : 'fark yok';
  fx.audit(t, {
    userId: actor.user.id,
    approverId,
    action: 'degisim.yap',
    orderId: kapanan.id,
    entity: 'exchange',
    entityId: row.id,
    amount: plan.fark,
    message: `${actor.user.name} ${degisimNo(no)} değişimini yaptı: ${d.od.date.split('-').reverse().join('.')} tarihli #${d.o.no} fişinden ${tl(h.iade)} iade${returnNo ? ` (${iadeNo(returnNo)})` : ''}, #${kapanan.no} yeni satış ${tl(kapanan.total)}; ${farkMetni}`,
    data: { no, originalOrderId: d.o.id, returnId, carried: plan.gecen, difference: plan.fark, lateDays: d.dto.late ? gunFarki(d.od.date, gun.date) : 0 },
  });
  return degisimDTO(t, row);
}

// ─── Okuma ──────────────────────────────────────────────────────────────────

function degisimDTO(t: Tx | DB, r: ExchangeRow): DegisimDTO {
  const satis = t.select().from(schema.orders).where(eq(schema.orders.id, r.saleId)).get();
  const { istek: _i, kaynaklar: _k, ...fis } = r.receipt;
  // İptal edilen satışın fişi iptali yazar; iade kodu verilmez, o satıştan iade yapılamaz
  if (satis?.status === 'iptal') return { ...fis, id: r.id, iptal: true };
  return { ...fis, id: r.id, ...(satis ? fisKoduAlani(t, satis) : {}) };
}

/** Yeni satışın değişim fişi (yeniden basım) */
export function satisinDegisimi(t: Tx | DB, saleId: string): DegisimDTO {
  const r = t.select().from(schema.exchanges).where(eq(schema.exchanges.saleId, saleId)).get();
  if (!r) throw notFound('Değişim');
  return degisimDTO(t, r);
}

/** Satış bir değişimin yeni satışıysa numarası (kapanan satışın dökümü); değilse ve kafede null */
export function degisimNumarasi(t: Tx | DB, saleId: string): number | null {
  return t.select({ no: schema.exchanges.no }).from(schema.exchanges).where(eq(schema.exchanges.saleId, saleId)).get()?.no ?? null;
}

/** Günün değişim sayısı (yalnız kasanın gün raporu; Z özetine ve panel gövdesine girmez) */
export function gunDegisimSayisi(t: Tx | DB, dayId: string): number {
  return Number(t.select({ n: sql<number>`count(*)` }).from(schema.exchanges).where(eq(schema.exchanges.dayId, dayId)).get()?.n) || 0;
}

// ─── Deneme ─────────────────────────────────────────────────────────────────

/** "Denemeyi bitir": bütün değişim kayıtları ve sayaç (iade belgelerinden ve siparişlerden önce) */
export function degisimTablosunuSil(t: Tx) {
  t.delete(schema.exchanges).run();
  t.delete(schema.syncState).where(eq(schema.syncState.key, NO_KEY)).run();
}

/** Silinen günlerde yapılan ya da o günlerin satışlarına bağlı değişim kayıtları */
export function gunlerinDegisimleriniSil(t: Tx, dayIds: readonly string[]): void {
  if (!dayIds.length) return;
  const siparisler = t.select({ id: schema.orders.id }).from(schema.orders).where(inArray(schema.orders.dayId, [...dayIds]));
  t.delete(schema.exchanges)
    .where(or(inArray(schema.exchanges.dayId, [...dayIds]), inArray(schema.exchanges.orderId, siparisler), inArray(schema.exchanges.saleId, siparisler)))
    .run();
}
