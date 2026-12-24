import { and, asc, desc, eq, gte, inArray, isNotNull, isNull, lt, sql } from 'drizzle-orm';
import { odenmezByPerson } from '@shared/comp';
import { tl } from '@shared/money';
import { cleanRecipientName, handoverByRecipient } from '@shared/teslim';
import { calcOrder, type KdvRow, offDeviceTotals } from '@shared/order-calc';
import { vergiDokumuTopla } from '@shared/vergi';
import { addDays, businessDate, businessDayStartMs, fmtDateShort } from '@shared/time';
import { type BusinessDayDTO, type CashMovePayment, isCompanyCardMove, type ShiftCountDTO } from '@shared/types';
import { nextZNo } from '@shared/z-no';
import { type DB, schema, type Tx } from '../db/client';
import type { FiscalStatus, ZField, ZSummary } from '../db/schema';
import { type Actor, counterpartFor, need, needDirect, seesCashNumbers } from '../lib/auth';
import type { Effects } from '../lib/effects';
import { bad, conflict, HttpError, ileti, notFound, subeTarihi } from '../lib/http';
import { ulid } from '../lib/ids';
import { getSettings, trainingDayNow } from '../lib/settings';
import { getOpenDay, isEmptyOrder, requireCurrentDay, requireOpenDay } from './orders';
import { cevir } from '@shared/dil';
import { fisDili } from '@shared/profil';
import { kasaProfili } from '../lib/profil';
import { expectedOpening, OPENING_REASON_MIN, type OpeningExpectation } from './devir';
import { dropPending } from '../sync/outbox-flight';
import { ayniIslemKodu, islemKoduAlanlari, islemKoduAsimKaydi, islemKoduCinsiYaz, islemKoduDenetle, type IslemKoduGirdisi, ayniCekimdenOdemeler, oncekiGundenGecenler } from './islem-kodu';
import { oncekiGunIadeleri } from './iade';
import { satirAdlari } from './cesit-adi';

type DayRow = typeof schema.businessDays.$inferSelect;

export function dayToDTO(t: Tx | DB, d: DayRow | undefined | null): BusinessDayDTO | null {
  if (!d) return null;
  const opener = d.openedBy ? t.select({ name: schema.users.name }).from(schema.users).where(eq(schema.users.id, d.openedBy)).get() : null;
  return { id: d.id, date: d.date, zNo: d.zNo, openedAt: d.openedAt, openedByName: opener?.name ?? null, openingCash: d.openingCash, closedAt: d.closedAt, reopenedAt: d.reopenedAt, trainingDay: d.trainingDay };
}

/** Kayıtlı en büyük Z (açık gün ve eğitim günleri dahil); gün yoksa 0 */
export function lastZNo(t: Tx | DB): number {
  return t.select({ z: sql<number>`coalesce(max(${schema.businessDays.zNo}), 0)` }).from(schema.businessDays).get()?.z ?? 0;
}

/** Kör kasiyerin gördüğü metin: tutar ve yön yok (beklenen nakit kör kasada gizli; docs/03-ENTEGRASYON.md §4.6) */
export const OPENING_REASON_BLIND = 'Sayımınız beklenenden farklı; nedenini yazın';

/** "₺20,50 fazla", "₺79,50 eksik" */
const signedDiffText = (diff: number) => `${tl(Math.abs(diff))} ${diff > 0 ? 'fazla' : 'eksik'}`;

/**
 * Açılışın nedeni istenir mi: beklenen açılış biliniyorsa ve fark en az ₺1,00 ise neden yazılmalı (lafmaliyet'in kasa
 * raporu toleransı). Kör kasiyer (`blind`) tutar ve yön görmez; rakam gören beklenen ve farkı görür. Ret işlemin içinde
 * fırlatılır (gün açılmaz); denemenin denetim kaydını çağıran ayrı işlemde yazar (`auditOpeningAttempt`)
 */
export class OpeningReasonRequired extends HttpError {
  constructor(
    public readonly openingCash: number,
    public readonly expectation: OpeningExpectation,
    public readonly blind: boolean,
  ) {
    const diff = openingCash - expectation.amount;
    super(
      422,
      blind ? OPENING_REASON_BLIND : `Açılış beklenenden ${signedDiffText(diff)} (beklenen ${tl(expectation.amount)}, ${fmtDateShort(expectation.fromDate)} devri); nedenini yazın`,
      'opening_reason_required',
      blind ? undefined : { expected: expectation.amount, diff },
    );
    // Şubenin dilinde: kör kasiyere tutarsız aynı ileti; tarih şubenin yereliyle (KS09)
    if (blind) this.sozlu('hata.opening_reason_required.kor');
    else this.sozlu(diff > 0 ? 'hata.opening_reason_required.fazla' : 'hata.opening_reason_required.eksik', { fark: tl(Math.abs(diff)), beklenen: tl(expectation.amount), tarih: subeTarihi(expectation.fromDate, 'short') });
  }
}

/**
 * Nedeni eksik açılış denemesi denetime yazılır (gün açılmadı): kör kasiyer beklenen tutarı denemeyle bulmaya çalışırsa
 * her deneme patronun uyarılarına düşer. Rakam gören kullanıcının denemesi bilgi önemindedir (ekran farkı zaten gösterir)
 */
export function auditOpeningAttempt(t: Tx, actor: Actor, fx: Effects, e: OpeningReasonRequired) {
  const diff = e.openingCash - e.expectation.amount;
  fx.audit(t, {
    userId: actor.user.id,
    action: 'day.open_attempt',
    severity: e.blind ? 'uyari' : 'info',
    amount: e.openingCash,
    message: `${actor.user.name} günü açmayı denedi: açılış ${tl(e.openingCash)}, beklenen ${tl(e.expectation.amount)} (${signedDiffText(diff)}); neden yazılmadığı için açılmadı`,
    data: { openingCash: e.openingCash, expected: e.expectation.amount, diff, source: e.expectation.source, fromDate: e.expectation.fromDate, blind: e.blind },
  });
}

/** Gün sonunda kör kasiyerin gördüğü metin: tutar ve yön yok (açılıştaki `OPENING_REASON_BLIND` gibi) */
export const CLOSE_REASON_BLIND = 'Sayımınız beklenenden farklı; yeniden sayın ya da nedenini yazın';

/**
 * Gün sonunda büyük farkın nedeni istenir (gün sonu akışı, `askReason`): sayılan, beklenenden en az kasa farkı alarmı
 * (`alertCashDiffKurus`) kadar farklıysa ve not boşsa gün kapanmaz. Kör kasiyer tutar ve yön görmez; rakam gören farkı
 * görür. Açılıştaki `OpeningReasonRequired` kalıbı: ret işlemin içinde (gün ve aynı işlemdeki teslim geri alınır),
 * denemenin denetim kaydı ayrı işlemde (`auditCloseAttempt`)
 */
export class CloseReasonRequired extends HttpError {
  constructor(
    public readonly counted: number,
    public readonly expected: number,
    public readonly zNo: number,
    public readonly blind: boolean,
  ) {
    const diff = counted - expected;
    super(422, blind ? CLOSE_REASON_BLIND : `Kasa ${signedDiffText(diff)}; nedenini yazın`, 'close_reason_required', blind ? undefined : { expected, diff });
    if (blind) this.sozlu('hata.close_reason_required.kor');
    else this.sozlu(diff > 0 ? 'hata.close_reason_required.fazla' : 'hata.close_reason_required.eksik', { fark: tl(Math.abs(diff)) });
  }
}

/**
 * Nedeni eksik gün sonu denemesi denetime yazılır (gün kapanmadı): kör kasiyer beklenen tutarı deneyerek bulmaya
 * çalışırsa her deneme patronun uyarılarına düşer. Rakam gören kullanıcının denemesi bilgi önemindedir
 */
export function auditCloseAttempt(t: Tx, actor: Actor, fx: Effects, e: CloseReasonRequired) {
  const diff = e.counted - e.expected;
  fx.audit(t, {
    userId: actor.user.id,
    action: 'day.close_attempt',
    severity: e.blind ? 'uyari' : 'info',
    amount: e.counted,
    message: `${actor.user.name} gün sonu almayı denedi (Z ${e.zNo}): kasada kalan ${tl(e.counted)}, beklenen ${tl(e.expected)} (${signedDiffText(diff)}); neden yazılmadığı için kapanmadı`,
    data: { counted: e.counted, expected: e.expected, diff, blind: e.blind },
  });
}

/** Kasa bilgisayarının saati geride görünürken gün açılmaz (internetsiz, yerel denetim) */
export const CLOCK_BEHIND_TEXT = 'Kasa bilgisayarının tarihi ya da saati yanlış görünüyor; bilgisayarın saatini düzeltip yeniden deneyin';

/**
 * Saat koruması (internetsiz çalışma, 30 Kas 2026): internet yokken bilgisayarın saati internetten düzeltilemez; pil
 * bitmiş ya da elle geri alınmış saatle açılan gün yanlış tarihe yazılır, Z ve raporlar karışır. Şimdiki an son kapanan
 * günün kapanışından önceyse ya da iş günü tarihi son günün tarihinden gerideyse gün açılmaz. Yalnız yerel kayıtlara
 * bakar, internet istemez
 */
export function assertClockAhead(t: Tx | DB, now = Date.now()) {
  const lastClosed = t
    .select({ closedAt: schema.businessDays.closedAt })
    .from(schema.businessDays)
    .where(isNotNull(schema.businessDays.closedAt))
    .orderBy(desc(schema.businessDays.closedAt))
    .limit(1)
    .get();
  const lastDate = t.select({ date: schema.businessDays.date }).from(schema.businessDays).orderBy(desc(schema.businessDays.date)).limit(1).get();
  if ((lastClosed?.closedAt != null && now < lastClosed.closedAt) || (lastDate && businessDate(now) < lastDate.date)) throw conflict(CLOCK_BEHIND_TEXT, 'clock_behind').sozlu('hata.clock_behind');
}

export function openDay(t: Tx, actor: Actor, fx: Effects, input: { openingCash: number; reason?: string | null }): DayRow {
  needDirect(actor, 'kasa.gun');
  if (getOpenDay(t)) throw conflict(ileti('hata.day_open.zatenVar'), 'day_open');
  const now = Date.now();
  assertClockAhead(t, now);
  // Bir iş gününe tek Z: gece gün sonu alındıktan sonra satış gerekirse aynı gün yeniden açılır (lafmaliyet her
  // tarihe tek Z kaydeder; ikinci Z ilkinin yerine geçerdi, inceleme 26 Eki 2026)
  const closedToday = t
    .select({ zNo: schema.businessDays.zNo })
    .from(schema.businessDays)
    .where(and(eq(schema.businessDays.date, businessDate(now)), isNotNull(schema.businessDays.closedAt)))
    .get();
  if (closedToday) throw conflict(ileti('hata.day_closed_today', { z: closedToday.zNo }), 'day_closed_today');
  const openingCash = Math.max(0, Math.trunc(input.openingCash));
  // Kasa zinciri: beklenen açılış önceki gerçek günün devri (lafmaliyet'in ya da AsilPOS'un); fark en az ₺1,00 ise neden
  const expected = expectedOpening(t);
  const diff = expected ? openingCash - expected.amount : null;
  const reason = input.reason?.trim().slice(0, 200) || null;
  if (expected && diff != null && Math.abs(diff) >= OPENING_REASON_MIN && !reason) throw new OpeningReasonRequired(openingCash, expected, !seesCashNumbers(actor.user));
  const day = {
    id: ulid(now),
    date: businessDate(now),
    // Geçişte zincir ModPOS'un son Z'sinden devam eder (Yönetim › Ayarlar › İlk Z numarası); eğitim günleri de zincirde
    zNo: nextZNo(lastZNo(t), getSettings().zNoStart),
    openedAt: now,
    openedBy: actor.user.id,
    openingCash,
    lastOrderNo: 0,
    expectedOpening: expected?.amount ?? null,
    openingDiff: diff,
    openingReason: reason,
  };
  t.insert(schema.businessDays).values(day).run();
  claimEarlyOnlineOrders(t, day.id, day.date);
  // Fark gün sonu sayımıyla aynı eşikte uyarı ya da alarm (patronun uyarıları); beklenen bilinmiyorsa bilgi
  const threshold = getSettings().alertCashDiffKurus;
  fx.audit(t, {
    userId: actor.user.id,
    action: 'day.open',
    severity: diff == null || Math.abs(diff) < OPENING_REASON_MIN ? 'info' : Math.abs(diff) >= threshold ? 'alarm' : 'uyari',
    amount: day.openingCash,
    message: `${actor.user.name} günü açtı (Z ${day.zNo}, açılış ${tl(day.openingCash)}${
      expected && diff != null ? `, beklenen ${tl(expected.amount)}${diff === 0 ? '' : `, ${signedDiffText(diff)}`}${reason ? `: ${reason}` : ''}` : ''
    })`,
    data: expected ? { expected: expected.amount, diff, source: expected.source, ladminSource: expected.ladminSource ?? null, fromDate: expected.fromDate, reason } : null,
  });
  fx.emit({ topic: 'cash', kind: 'day.opened', byUserId: actor.user.id });
  fx.emit({ topic: 'settings', kind: 'day.opened', byUserId: actor.user.id });
  return t.select().from(schema.businessDays).where(eq(schema.businessDays.id, day.id)).get()!;
}

/**
 * Açılış nakdi düzeltmesinde nedenin istenmesi (KASA-24S): açılıştaki `OpeningReasonRequired` kalıbı. Kör kasiyer tutar
 * ve yön görmez (aynı metin, aynı kod: istemci açılıştaki gibi neden alanını açar); rakam gören beklenen ve farkı görür
 */
export class OpeningCorrectReasonRequired extends HttpError {
  constructor(
    public readonly openingCash: number,
    public readonly expected: number,
    public readonly zNo: number,
    public readonly blind: boolean,
  ) {
    const diff = openingCash - expected;
    super(
      422,
      blind ? OPENING_REASON_BLIND : `Açılış beklenenden ${signedDiffText(diff)} (beklenen ${tl(expected)}); nedenini yazın`,
      'opening_reason_required',
      blind ? undefined : { expected, diff },
    );
    if (blind) this.sozlu('hata.opening_reason_required.kor');
    else this.sozlu(diff > 0 ? 'hata.opening_reason_required.duzeltmeFazla' : 'hata.opening_reason_required.duzeltmeEksik', { fark: tl(Math.abs(diff)), beklenen: tl(expected) });
  }
}

/** Nedensiz düzeltme denemesi denetime yazılır (açılış değişmedi): kör kasiyer beklenen tutarı denemeyle bulamaz */
export function auditOpeningCorrectAttempt(t: Tx, actor: Actor, fx: Effects, e: OpeningCorrectReasonRequired) {
  const diff = e.openingCash - e.expected;
  fx.audit(t, {
    userId: actor.user.id,
    action: 'day.opening_correct_attempt',
    severity: e.blind ? 'uyari' : 'info',
    amount: e.openingCash,
    message: `${actor.user.name} açılış nakdini düzeltmeyi denedi (Z ${e.zNo}): ${tl(e.openingCash)}, beklenen ${tl(e.expected)} (${signedDiffText(diff)}); neden yazılmadığı için düzeltilmedi`,
    data: { openingCash: e.openingCash, expected: e.expected, diff, blind: e.blind },
  });
}

/**
 * Düzeltilmiş günün panele giden metni (`z.openingCorrection`): "Açılış ₺1.500,00 yazılmıştı, ₺150,00 olarak düzeltildi".
 * İlk yazılan tutara geri dönülmüşse net düzeltme yok: metin de yok (denetim kaydında her adım durur)
 */
export function openingCorrectionText(day: Pick<DayRow, 'openingEntered' | 'openingCorrectedAt' | 'openingCash'>): string | null {
  if (day.openingEntered == null || day.openingCorrectedAt == null) return null;
  if (day.openingEntered === day.openingCash) return null;
  return `Açılış ${tl(day.openingEntered)} yazılmıştı, ${tl(day.openingCash)} olarak düzeltildi`;
}

/**
 * Yanlış yazılan açılış nakdinin düzeltmesi (KASA-24S; docs/03-ENTEGRASYON.md §4.6). Tek işlem; yetki ve tutar sunucuda:
 *
 * - Yalnız açık gün (dünden açık kalan dahil); kapandıysa 409 `day_closed` (yeniden açıp düzeltilir). `dayId` açık gün
 *   değilse 409 `day_changed`, `from` şimdiki açılış değilse 409 `opening_changed` (iki kişi aynı anda düzeltmesin);
 *   aynı tutar 400.
 * - Yetki: `kasa.gun`; günü açan kişi, günde vardiya sayımı yokken doğrudan. Başkası ya da sayımdan sonra yetkili onayı
 *   (`rapor.gor`; patron ve müdür kendisi geçer). Uzaktan (`remoteActor`) bütün yetkilerle gelir; rol sınırı bulutta.
 * - Beklenen açılış biliniyorsa ve fark ₺1,00 ve üstüyse neden zorunlu (kör kasiyere tutar söylenmez). Fark ve neden
 *   yeniden yazılır.
 * - Vardiya sayımları: Δ = yeni − eski kadar beklenen artar, fark azalır (sayılan para değişmez; yanlış açılıştan türeyen
 *   beklenen düzelir).
 * - İz: ilk yazılan tutar (`openingEntered`, ilk düzeltmede) ve düzeltme anı; denetim kaydı eski → yeni, kim, onaylayan,
 *   kasa ya da Uzaktan.
 */
export function correctOpening(
  t: Tx,
  actor: Actor,
  fx: Effects,
  input: { dayId: string; from: number; openingCash: number; reason?: string | null },
): DayRow {
  needDirect(actor, 'kasa.gun');
  const open = getOpenDay(t);
  if (!open) {
    const asked = t.select({ id: schema.businessDays.id }).from(schema.businessDays).where(eq(schema.businessDays.id, input.dayId)).get();
    throw asked
      ? conflict(ileti('hata.day_closed.acilisKapandi'), 'day_closed')
      : conflict(ileti('hata.day_closed.acilisGunYok'), 'day_closed');
  }
  if (open.id !== input.dayId) {
    const asked = t.select({ closedAt: schema.businessDays.closedAt }).from(schema.businessDays).where(eq(schema.businessDays.id, input.dayId)).get();
    if (asked?.closedAt != null) throw conflict(ileti('hata.day_closed.acilisKapandi'), 'day_closed');
    throw conflict(ileti('hata.day_changed'), 'day_changed');
  }
  if (open.openingCash !== input.from) throw conflict(ileti('hata.opening_changed'), 'opening_changed');
  const openingCash = Math.trunc(input.openingCash);
  if (!Number.isSafeInteger(openingCash) || openingCash < 0) throw bad(ileti('hata.acilisGecersiz'));
  if (openingCash === open.openingCash) throw bad(ileti('hata.unchanged.acilis'), 'unchanged');
  const counts = shiftCountsOf(t, open.id);
  const self = open.openedBy === actor.user.id && counts.length === 0;
  const approverId = self
    ? null
    : need(actor, 'rapor.gor', ileti(counts.length ? 'hata.onay.acilisVardiyaSonrasi' : 'hata.onay.acilisBaskasi'));
  const expected = open.expectedOpening;
  const diff = expected != null ? openingCash - expected : null;
  const reason = input.reason?.replace(/[\u0000-\u001f\u007f]+/g, ' ').trim().slice(0, 200) || null;
  if (expected != null && diff != null && Math.abs(diff) >= OPENING_REASON_MIN && !reason) {
    throw new OpeningCorrectReasonRequired(openingCash, expected, open.zNo, !seesCashNumbers(actor.user));
  }
  const delta = openingCash - open.openingCash;
  const now = Date.now();
  t.update(schema.businessDays)
    .set({ openingCash, openingDiff: diff, openingReason: reason, openingEntered: open.openingEntered ?? open.openingCash, openingCorrectedAt: now })
    .where(eq(schema.businessDays.id, open.id))
    .run();
  // Vardiya sayımları: sayılan para aynı, beklenen yanlış açılıştan türemişti (fark gün başından birikir)
  for (const c of counts) t.update(schema.shiftCounts).set({ expected: c.expected + delta, diff: c.diff - delta }).where(eq(schema.shiftCounts.id, c.id)).run();
  const remote = actor.user.id === 'uzaktan';
  const approver = approverId ? (t.select({ name: schema.users.name }).from(schema.users).where(eq(schema.users.id, approverId)).get()?.name ?? null) : null;
  const threshold = getSettings().alertCashDiffKurus;
  fx.audit(t, {
    userId: actor.user.id,
    approverId,
    action: 'day.opening_correct',
    severity: Math.abs(delta) >= threshold ? 'alarm' : 'uyari',
    amount: openingCash,
    message: `${actor.user.name} açılış nakdini düzeltti (Z ${open.zNo}): ${tl(open.openingCash)} → ${tl(openingCash)}${reason ? `: ${reason}` : ''}${approver ? ` (onaylayan ${approver})` : ''}${remote ? ' · Uzaktan' : ''}`,
    data: { dayId: open.id, from: open.openingCash, to: openingCash, expected, diff, reason, via: remote ? 'uzaktan' : 'kasa', approver, shiftCountsAdjusted: counts.length },
  });
  fx.emit({ topic: 'cash', kind: 'day.opening_corrected', byUserId: actor.user.id });
  return t.select().from(schema.businessDays).where(eq(schema.businessDays.id, open.id)).get()!;
}

/**
 * "Online (sitede ödendi)" toplamına giren online sipariş: sitede iptal ya da iade edildiği (`closed`), kasada
 * ödendiği (`paidAtTill`) ya da başka şubenin olduğu bilinen sipariş girmez; site ve lafmaliyet'in online kanalı onu
 * saymaz. Sonucu bilinmeyen (eski site) ve tamamlanan sayılır. docs/03-ENTEGRASYON.md §2.3 "Kapanış"
 */
export const onlineCounted = (o: { source: string; extOutcome?: string | null }) =>
  o.source === 'laffogato' && (o.extOutcome == null || o.extOutcome === 'completed');

/**
 * Gün açılmadan gelen online siparişler (sitede ödendi) geçici olarak son, kapanmış güne yazılır
 * (`upsertOnlineOrders`). İş günü (ödeme anından, 05:00 kuralı) açılan günün tarihiyse buraya taşınır: raporlar
 * online siparişi kendi tarihinde gösterir. Açık güne yazılmış sipariş (gün kapanmadan ödenmiş) taşınmaz.
 */
function claimEarlyOnlineOrders(t: Tx, dayId: string, date: string) {
  const from = businessDayStartMs(date);
  const to = businessDayStartMs(addDays(date, 1));
  const early = t
    .select({ id: schema.orders.id, openedAt: schema.orders.openedAt, closedAt: schema.businessDays.closedAt })
    .from(schema.orders)
    .innerJoin(schema.businessDays, eq(schema.businessDays.id, schema.orders.dayId))
    .where(and(eq(schema.orders.source, 'laffogato'), gte(schema.orders.openedAt, from), lt(schema.orders.openedAt, to)))
    .all()
    .filter((o) => o.closedAt != null && o.closedAt <= o.openedAt);
  if (early.length) t.update(schema.orders).set({ dayId }).where(inArray(schema.orders.id, early.map((o) => o.id))).run();
}

/**
 * Kasa hareketi. Harcamaya lafmaliyet'in gider kategorisi bağlanabilir (`categoryId`, son çekilen listeden; adı anlık
 * görüntü olarak saklanır): lafmaliyet satırı "Kasadan çıkanlar"a o kategoriyle alır. Teslim ve giriş kategorisizdir
 */
export function addCashMovement(
  t: Tx,
  actor: Actor,
  fx: Effects,
  input: { kind: 'harcama' | 'teslim' | 'giris'; amount: number; description: string; categoryId?: number | null; recipientUserId?: string | null; recipientName?: string | null; payment?: CashMovePayment | null },
  categories: { id: number; name: string }[] = [],
) {
  const approverId = need(actor, 'kasa.hareket');
  const day = requireOpenDay(t);
  const amount = Math.trunc(input.amount);
  if (amount <= 0) throw bad(ileti('hata.tutarSifir'));
  const description = input.description.trim();
  if (input.kind === 'harcama' && !description) throw bad(ileti('hata.reason_required.harcama'), 'reason_required');
  let category: { id: number; name: string } | null = null;
  if (input.categoryId != null) {
    if (input.kind !== 'harcama') throw bad(ileti('hata.category_not_allowed'), 'category_not_allowed');
    category = categories.find((c) => c.id === input.categoryId) ?? null;
    if (!category) throw new HttpError(422, ileti('hata.invalid_category'), 'invalid_category');
  }
  // Ödeme yolu yalnız harcamada (sahibin isteği, 6 Aralık 2026): şirket kartıyla ödenen harcama kasadan çıkmaz. Panelde
  // Aylık harcamalar'a kategorisiyle yazılır: kategori listesi varken (panel bağlı) kategorisi seçilmeli
  const payment: CashMovePayment = input.payment ?? 'nakit';
  if (payment !== 'nakit' && input.kind !== 'harcama') throw bad(ileti('hata.payment_not_allowed'), 'payment_not_allowed');
  if (payment === 'sirket_karti' && !category && categories.length) throw bad(ileti('hata.category_required'), 'category_required');
  // Teslimde paranın kime verildiği zorunlu (sahibin isteği): kullanıcıya teslimde kimliği ve o anki adı, "Banka" ya da
  // elle yazılan alıcıda yalnız ad. Harcama ve girişte alıcı olmaz
  const recipient = recipientOf(t, input);
  const row = {
    id: ulid(),
    dayId: day.id,
    kind: input.kind,
    amount,
    description,
    userId: actor.user.id,
    createdAt: Date.now(),
    categoryId: category?.id ?? null,
    categoryName: category?.name ?? null,
    recipientUserId: recipient?.userId ?? null,
    recipientName: recipient?.name ?? null,
    payment,
  };
  t.insert(schema.cashMovements).values(row).run();
  const label = payment === 'sirket_karti' ? 'şirket kartıyla harcama' : { harcama: 'kasadan harcama', teslim: 'kasadan teslim', giris: 'kasaya para girişi' }[input.kind];
  fx.audit(t, {
    userId: actor.user.id,
    approverId,
    action: `cash.${input.kind}`,
    severity: input.kind === 'giris' ? 'info' : amount >= 100000 ? 'uyari' : 'info',
    entity: 'cash_movement',
    entityId: row.id,
    amount,
    message: `${actor.user.name}: ${label} ${tl(amount)}${recipient ? ` → ${recipient.name}` : ''}${description ? ` (${description})` : ''}${category ? ` · ${category.name}` : ''}`,
    ...(category || payment !== 'nakit' ? { data: { ...(category ? { categoryId: category.id, categoryName: category.name } : {}), ...(payment !== 'nakit' ? { payment } : {}) } } : {}),
    ...(recipient ? { data: { recipientUserId: recipient.userId, recipientName: recipient.name } } : {}),
  });
  fx.emit({ topic: 'cash', kind: 'movement', byUserId: actor.user.id });
  return row;
}

/**
 * Teslimin alıcısı: kullanıcı seçildiyse etkin bir hesap olmalı (adı o anki hâliyle saklanır), değilse elle yazılan ad
 * (ör. "Banka"). Teslimde ikisi de yoksa 400 `recipient_required`; harcama ve girişte alıcı verilirse 400
 */
function recipientOf(t: Tx, input: { kind: string; recipientUserId?: string | null; recipientName?: string | null }): { userId: string | null; name: string } | null {
  const typed = cleanRecipientName(input.recipientName);
  if (input.kind !== 'teslim') {
    if (input.recipientUserId || typed) throw bad(ileti('hata.recipient_not_allowed'), 'recipient_not_allowed');
    return null;
  }
  if (input.recipientUserId) {
    const u = t.select({ id: schema.users.id, name: schema.users.name, active: schema.users.active }).from(schema.users).where(eq(schema.users.id, input.recipientUserId)).get();
    if (!u?.active) throw new HttpError(422, ileti('hata.invalid_reference.teslimAlan'), 'invalid_reference');
    return { userId: u.id, name: cleanRecipientName(u.name) || 'Personel' };
  }
  if (!typed) throw bad(ileti('hata.recipient_required'), 'recipient_required');
  return { userId: null, name: typed };
}

/** Cari (açık hesap) tahsilatı: satış değildir, Z cirosuna girmez ama nakitse kasaya girer. */
/**
 * Açık hesap tahsilatı: ödeme satırı (adisyonsuz), cari ekstresine tahsilat ve bakiye. Yanıtı kaybolan istek aynı
 * deneme kimliğiyle yeniden gelirse ikinci kez yazılmaz (ödemedeki gibi); yoksa borç iki kez düşüyor, beklenen nakit
 * iki kez artıyordu. Bakiyeden fazlası tahsil edilmez: fazlası müşteriye alacak olarak yazılır, sonraki açık hesap
 * satışında harcanırdı (gözden geçirme, 27 Eki 2026). Kimlik yalnız aynı müşteri, tür ve tutarda ilk sonucu döner.
 */
export function collectCustomerPayment(
  t: Tx,
  actor: Actor,
  fx: Effects,
  input: { customerId: string; methodId: string; amount: number; note?: string | null; requestId?: string | null } & IslemKoduGirdisi,
) {
  need(actor, 'cari.yonet');
  const day = requireOpenDay(t);
  const amount = Math.trunc(input.amount);
  if (input.requestId) {
    const prev = t
      .select()
      .from(schema.payments)
      .where(and(isNull(schema.payments.orderId), eq(schema.payments.requestId, input.requestId)))
      .get();
    if (prev) {
      // Kodun sorulduğu tahsilatta kod da aynı olmalı (KP-18); öbür her yerde gelen kod yok sayılır (veritabanı okunmaz)
      const kodFarkli = !ayniIslemKodu(prev, input.reference);
      if (prev.customerId !== input.customerId || prev.methodId !== input.methodId || prev.amount !== amount || kodFarkli) {
        throw conflict(ileti('hata.request_reused.tahsilat'), 'request_reused');
      }
      // İptal edilen tahsilatın (KS33) yinelemesi yazılmaz ve başarı da sayılmaz: ekran yenilenir, yeni deneme olur
      if (prev.refundedAt) throw conflict(ileti('hata.request_refunded.tahsilat'), 'request_refunded');
      return;
    }
  }
  const cust = t.select().from(schema.customers).where(eq(schema.customers.id, input.customerId)).get();
  if (!cust) throw notFound('Müşteri');
  const method = t.select().from(schema.paymentMethods).where(eq(schema.paymentMethods.id, input.methodId)).get();
  if (!method || !method.active || method.kind === 'cari') throw bad(ileti('hata.tahsilatTuru'));
  if (amount <= 0) throw bad(ileti('hata.tutarSifir'));
  if (amount > cust.balance) {
    throw conflict(cust.balance > 0 ? ileti('hata.over_balance', { ad: cust.name, tutar: tl(cust.balance) }) : ileti('hata.over_balance.borcYok', { ad: cust.name }), 'over_balance');
  }
  // İşlem kodu (KP-18): M-Pesa ya da kartla tahsilat da kodu taşır, aynı tekillikle
  const kod = islemKoduDenetle(t, actor, method, input, day.id);
  const now = Date.now();
  const paymentId = ulid(now);
  t.insert(schema.payments)
    .values({
      id: paymentId,
      orderId: null,
      dayId: day.id,
      methodId: method.id,
      methodName: method.name,
      zField: method.zField,
      amount,
      customerId: cust.id,
      note: input.note?.trim() || 'Açık hesap tahsilatı',
      userId: actor.user.id,
      createdAt: now,
      requestId: input.requestId ?? null,
      ...islemKoduAlanlari(kod),
    })
    .run();
  islemKoduCinsiYaz(t, paymentId, kod);
  islemKoduAsimKaydi(t, fx, actor, kod, { id: paymentId, orderId: null, amount, method });
  t.insert(schema.customerLedger)
    .values({ id: ulid(now), customerId: cust.id, kind: 'tahsilat', amount: -amount, paymentId, methodId: method.id, dayId: day.id, note: input.note?.trim() || null, userId: actor.user.id, createdAt: now })
    .run();
  t.update(schema.customers).set({ balance: cust.balance - amount }).where(eq(schema.customers.id, cust.id)).run();
  fx.audit(t, { userId: actor.user.id, action: 'customer.collect', entity: 'customer', entityId: cust.id, amount, message: `${cust.name} açık hesabından ${tl(amount)} ${method.name} tahsil edildi` });
  fx.emit({ topic: 'customers', kind: 'ledger', byUserId: actor.user.id });
  fx.emit({ topic: 'cash', kind: 'collection', byUserId: actor.user.id });
}

/**
 * Yanlış girilen açık hesap tahsilatının iptali (KS33; uç yalnız mağazada: server/routes/cash.ts). Ödeme silinmez, iptal
 * olarak işaretlenir (`refundedAt`, `refundedBy`, `refundReason`; ödeme iptaliyle aynı alanlar): Z'nin tahsilat toplamı,
 * beklenen nakit, panele giden tahsilatlar ve kart tabanı iptal edilmemiş ödemeleri saydığından tahsilat hiç olmamış gibi
 * olur; Z iptali ayrı satırda gösterir (`cariIptalleri`). Cari ekstresine ters kayıt (`duzeltme`, +tutar) yazılır, bakiye
 * geri gelir; kodun sorulduğu tahsilatın kodu serbest kalır (islem-kodu.ts yalnız iptal edilmemiş ödemelere bakar).
 * Ödeme iptaliyle aynı yetki (`odeme.iade`, yoksa yetkili PIN'i) ve zorunlu neden; yalnız tahsilatın iş günü açıkken.
 * Denetim ve yazım tek veritabanı işleminde: aynı tahsilatın ikinci (eşzamanlı da) iptali 409 `collection_voided`
 */
export function voidCustomerCollection(t: Tx, actor: Actor, fx: Effects, paymentId: string, reason: string) {
  need(actor, 'cari.yonet');
  const approverId = need(actor, 'odeme.iade', ileti('hata.onay.tahsilatIptali'), 'tahsilatIptali.baslik');
  const why = reason.trim().slice(0, 200);
  if (!why) throw bad(ileti('hata.reason_required.iptal'), 'reason_required');
  const p = t
    .select()
    .from(schema.payments)
    .where(and(eq(schema.payments.id, paymentId), isNull(schema.payments.orderId), isNotNull(schema.payments.customerId)))
    .get();
  if (!p) throw notFound('Tahsilat');
  if (p.refundedAt) throw conflict(ileti('hata.tahsilatZatenIptal'), 'collection_voided');
  const day = getOpenDay(t);
  if (!day || p.dayId !== day.id) throw conflict(ileti('hata.day_closed.tahsilatIptali'), 'day_closed');
  const cust = t.select().from(schema.customers).where(eq(schema.customers.id, p.customerId!)).get();
  if (!cust) throw notFound('Müşteri');
  const now = Date.now();
  // Koşullu yazım: aynı işlemde az önce okunan durum; ikinci yazım hiçbir satırı değiştirmez
  const yazilan = t
    .update(schema.payments)
    .set({ refundedAt: now, refundedBy: actor.user.id, refundReason: why })
    .where(and(eq(schema.payments.id, p.id), isNull(schema.payments.refundedAt)))
    .run();
  if (yazilan.changes !== 1) throw conflict(ileti('hata.tahsilatZatenIptal'), 'collection_voided');
  t.insert(schema.customerLedger)
    .values({ id: ulid(now), customerId: cust.id, kind: 'duzeltme', amount: p.amount, paymentId: p.id, methodId: p.methodId, dayId: day.id, note: cevir(fisDili(kasaProfili(t)), 'tahsilatIptali.not', { neden: why }), userId: actor.user.id, createdAt: now })
    .run();
  t.update(schema.customers).set({ balance: sql`${schema.customers.balance} + ${p.amount}` }).where(eq(schema.customers.id, cust.id)).run();
  fx.audit(t, {
    userId: actor.user.id,
    approverId,
    action: 'customer.collect_void',
    severity: 'uyari',
    entity: 'customer',
    entityId: cust.id,
    amount: p.amount,
    message: `${actor.user.name} ${cust.name} açık hesabından alınan ${tl(p.amount)} ${p.methodName} tahsilatını iptal etti (${why})`,
    data: { paymentId: p.id, methodId: p.methodId, methodName: p.methodName, ...(p.reference ? { reference: p.reference } : {}) },
  });
  fx.emit({ topic: 'customers', kind: 'ledger', byUserId: actor.user.id });
  fx.emit({ topic: 'cash', kind: 'collection', byUserId: actor.user.id });
}

const Z_FIELDS: ZField[] = ['cash', 'card', 'meal_card', 'online', 'other'];

/**
 * Günlerin ödemelerine ait yazarkasa fişleri: "yazarkasadan geçmeyen"in girdisi (shared/order-calc.ts
 * `offDeviceTotals`). Yalnız ödemesi AsilPOS'a işlenmiş (`paymentIds` dolu) fişler; fiş, ödemesinin adisyonundadır
 * (birleştirmede ikisi birlikte taşınır, gün aşırı ödemede de). Adisyonlar alt sorguyla seçilir: uzun dönemde kimlik
 * listesi SQLite'ın değişken sınırına takılmaz (günler en çok 400)
 */
export function deviceReceipts(t: Tx | DB, dayIds: string[]): { paymentIds: string[]; status: FiscalStatus }[] {
  const orderIds = t.select({ id: schema.payments.orderId }).from(schema.payments).where(inArray(schema.payments.dayId, dayIds));
  return t
    .select({ paymentIds: schema.fiscalReceipts.paymentIds, status: schema.fiscalReceipts.status })
    .from(schema.fiscalReceipts)
    .where(and(inArray(schema.fiscalReceipts.orderId, orderIds), sql`${schema.fiscalReceipts.paymentIds} <> '[]'`))
    .all();
}

/** Günün özeti. Gün açıkken ara rapor (X), kapanışta Z olarak saklanır. */
export function computeSummary(t: Tx | DB, day: DayRow): ZSummary {
  const orders = t.select().from(schema.orders).where(eq(schema.orders.dayId, day.id)).all();
  const orderIds = orders.map((o) => o.id);
  const items = orderIds.length ? t.select().from(schema.orderItems).where(inArray(schema.orderItems.orderId, orderIds)).all() : [];
  const pays = t.select().from(schema.payments).where(and(eq(schema.payments.dayId, day.id), isNull(schema.payments.refundedAt))).all();
  // İptal edilen açık hesap tahsilatları (KS33; iptal ucu yalnız mağazada): ciroya, beklenen nakde ve tahsilat toplamına
  // girmez, Z'de ayrı satır. İptali olmayan günde alan yok (özet bugünkü gibi)
  const cariIptalleri = iptalEdilenTahsilatlar(t, day.id);
  const moves = t.select().from(schema.cashMovements).where(eq(schema.cashMovements.dayId, day.id)).all();
  const methods = t.select().from(schema.paymentMethods).all();
  const users = new Map(t.select({ id: schema.users.id, name: schema.users.name }).from(schema.users).all().map((u) => [u.id, u.name]));

  const posOrders = orders.filter((o) => o.source === 'pos');
  const closed = posOrders.filter((o) => o.status === 'kapali');
  const itemsBy = new Map<string, typeof items>();
  for (const i of items) (itemsBy.get(i.orderId) ?? itemsBy.set(i.orderId, []).get(i.orderId)!).push(i);

  let gross = 0;
  let discounts = 0;
  let complimentary = 0;
  let odenmez = 0;
  let zayi = 0;
  const odenmezItems: (typeof items)[number][] = [];
  let service = 0;
  let netSales = 0;
  // KDV dökümü: adisyonların saklı satırları oran başına; vergi kodlu şubede oran ve kod başına (KP-6b, shared/vergi.ts)
  const kdvSatirlari: KdvRow[] = [];
  // Satır anahtarı satırın adıdır: mağazada renk ve bedeniyle, aynı kalan iki ürün stok koduyla (./cesit-adi.ts)
  const satirAdi = satirAdlari(items, t);
  const products = new Map<string, { name: string; qty: number; amount: number }>();
  const byUser = new Map<string, { orders: number; amount: number }>();

  for (const o of closed) {
    const its = itemsBy.get(o.id) ?? [];
    const totals = o.totals ?? calcOrder({ lines: [], discount: null });
    gross += totals.gross;
    discounts += totals.lineDiscounts + totals.orderDiscount;
    complimentary += totals.complimentary;
    service += totals.service;
    netSales += totals.total;
    kdvSatirlari.push(...totals.kdv);
    for (const i of its) {
      if (!i.voided && i.complimentary && i.compKind === 'odenmez') {
        odenmez += i.qty * i.unitPrice;
        odenmezItems.push(i);
      }
      if (!i.voided && i.complimentary && i.compKind === 'zayi') zayi += i.qty * i.unitPrice;
      if (i.voided || i.complimentary) continue;
      const ad = satirAdi(i);
      const key = `${ad}|${i.size}`;
      const p = products.get(key) ?? { name: i.size === 'TEK' ? ad : `${ad} ${i.size}`, qty: 0, amount: 0 };
      p.qty += i.qty;
      p.amount += totals.lineNet[i.id] ?? 0;
      products.set(key, p);
    }
    const w = o.waiterId ?? 'yok';
    const u = byUser.get(w) ?? { orders: 0, amount: 0 };
    u.orders += 1;
    u.amount += totals.total;
    byUser.set(w, u);
  }

  // İptaller bütün adisyonlardan (kapanmış, açık, iptal edilmiş)
  let voided = 0;
  let voidAfterSendCount = 0;
  for (const i of items) {
    const o = orders.find((x) => x.id === i.orderId);
    if (!i.voided || o?.source !== 'pos') continue;
    voided += i.qty * i.unitPrice;
    if (i.voidAfterSend) voidAfterSendCount += 1;
  }

  const salesPays = pays.filter((p) => p.orderId);
  const collections = pays.filter((p) => !p.orderId);
  const byZField = Object.fromEntries(Z_FIELDS.map((f) => [f, 0])) as Record<ZField, number>;
  const payMap = new Map<string, ZSummary['payments'][number]>();
  // Önceki günün fişinden değişimle geçen ödeme bugün cihazdan geçmedi: tutarda ve sayıda kalır, sayım ekranı ayırır (kafede
  // hiç yok). Beklenen tutar ondan değil önceki gün iadesinden düşer: nakitte burada, öbür türlerde src/lib/cashCount.ts
  const gecenler = oncekiGundenGecenler(t, day.id);
  // Bugünün fişi değişince bölünen ödeme cihazda tek işlemdir: satırın sayısı kalır, sayım ekranı fazlasını düşer
  const ayniCekim = ayniCekimdenOdemeler(t, day.id, salesPays);
  for (const p of salesPays) {
    byZField[p.zField] += p.amount;
    const m = methods.find((x) => x.id === p.methodId);
    const row = payMap.get(p.methodId) ?? { methodId: p.methodId, name: p.methodName, zField: p.zField, channel: m?.channel ?? null, count: 0, amount: 0, tips: 0 };
    row.count += 1;
    row.amount += p.amount;
    row.tips += p.tip;
    if (p.zField !== 'cash' && gecenler.has(p.id)) {
      row.oncekiGunden = (row.oncekiGunden ?? 0) + p.amount;
      row.oncekiGundenAdet = (row.oncekiGundenAdet ?? 0) + 1;
    } else if (p.zField !== 'cash' && ayniCekim.has(p.id)) {
      row.ayniCekimAdet = (row.ayniCekimAdet ?? 0) + 1;
    }
    payMap.set(p.methodId, row);
  }
  // Çekmeceye giren nakit, Z'nin nakit alanıyla aynı bilgiden: ödemeye alındığı an dondurulan Z alanı. Ödeme türü
  // sonradan değişse (Nakit → Kart) de Z nakdi ve beklenen nakit aynı ödemeleri sayar; lafmaliyet'in beklenen nakit
  // formülü (açılış + nakit + cash_in − harcama − teslim) AsilPOS'unkini verir. Z'de "Diğer"e yazılan ödeme (döviz
  // gibi çekmeceye ayrı giren) TL beklenen nakde girmez; Yönetim Z'de nakdi yalnız Nakit türüne verir
  const cashSales = salesPays.filter((p) => p.zField === 'cash').reduce((a, p) => a + p.amount + p.tip, 0);
  const cashCollections = collections.filter((p) => p.zField === 'cash').reduce((a, p) => a + p.amount, 0);
  const cashIn = moves.filter((m) => m.kind === 'giris').reduce((a, m) => a + m.amount, 0);
  // Şirket kartıyla ödenen harcama çekmeceden çıkmaz (sahibin isteği, 6 Aralık 2026): beklenen nakde, Z'nin harcamasına
  // ve lafmaliyet'in kasadan çıkanına girmez; ayrı toplamı `companyCard`
  const cashOut = moves.filter((m) => m.kind === 'harcama' && !isCompanyCardMove(m)).reduce((a, m) => a + m.amount, 0);
  const companyCard = moves.filter(isCompanyCardMove).reduce((a, m) => a + m.amount, 0);
  const handedOver = moves.filter((m) => m.kind === 'teslim').reduce((a, m) => a + m.amount, 0);
  // Teslim kime olursa olsun çekmeceden çıkar (beklenen nakit aynı formül); döküm yalnız raporda, kime ne kadar gitti
  const handedOverBy = handoverByRecipient(moves);
  // Önceki gün iadeleri (KP-17a; mağaza kasası): ciroya girmez, ayrı blok; nakit iade çekmeceden çıkar. Kafede hiç yok
  const iadeler = oncekiGunIadeleri(t, day.id);
  const expectedCash = day.openingCash + cashSales + cashCollections + cashIn - cashOut - handedOver - (iadeler?.cash ?? 0);
  const cariSales = salesPays.filter((p) => methods.find((m) => m.id === p.methodId)?.kind === 'cari').reduce((a, p) => a + p.amount, 0);
  const online = orders.filter(onlineCounted);
  // Kart ve nakdin mali fişi yazarkasada kesilmeyen kısmı: cihaz fişinden gelen ödemeler düşülür
  const offDevice = offDeviceTotals(salesPays, deviceReceipts(t, [day.id]));

  return {
    orders: posOrders.length,
    receipts: closed.filter((o) => o.total > 0).length,
    guests: closed.filter((o) => o.type === 'masa').reduce((a, o) => a + o.guests, 0),
    gross,
    discounts,
    complimentary,
    odenmez,
    zayi,
    odenmezPeople: odenmezByPerson(odenmezItems),
    voided,
    voidAfterSendCount,
    service,
    netSales,
    payments: [...payMap.values()].sort((a, b) => b.amount - a.amount),
    byZField,
    offDevice,
    kdv: vergiDokumuTopla(kdvSatirlari),
    tips: salesPays.reduce((a, p) => a + p.tip, 0),
    cariSales,
    cariCollections: collections.reduce((a, p) => a + p.amount, 0),
    cashIn,
    cashOut,
    handedOver,
    ...(handedOverBy.length ? { handedOverBy } : {}),
    ...(companyCard ? { companyCard } : {}),
    openingCash: day.openingCash,
    expectedCash,
    countedCash: day.countedCash,
    cashDiff: day.cashDiff,
    onlineOrders: online.length,
    onlineTotal: online.reduce((a, o) => a + (o.extTotal ?? 0), 0),
    topProducts: [...products.values()].sort((a, b) => b.amount - a.amount).slice(0, 15),
    byUser: [...byUser.entries()].map(([userId, v]) => ({ userId, name: users.get(userId) ?? 'Bilinmiyor', ...v })).sort((a, b) => b.amount - a.amount),
    openOrdersAtClose: posOrders.filter((o) => o.status === 'acik').length,
    ...(iadeler ? { oncekiGunIadeleri: iadeler } : {}),
    ...(cariIptalleri ? { cariIptalleri } : {}),
  };
}

/** Günün iptal edilen açık hesap tahsilatları (KS33): sayı ve toplam; yoksa null (Z'de alan yok) */
function iptalEdilenTahsilatlar(t: Tx | DB, dayId: string): { count: number; total: number } | null {
  const p = schema.payments;
  const r = t
    .select({ count: sql<number>`count(*)`, total: sql<number>`coalesce(sum(${p.amount}), 0)` })
    .from(p)
    .where(and(eq(p.dayId, dayId), isNull(p.orderId), isNotNull(p.refundedAt)))
    .get();
  return r && r.count > 0 ? { count: Number(r.count), total: Number(r.total) } : null;
}

/**
 * Bugünün kapanmış gününü yeniden açar (gece Z alındıktan sonra gelen müşteri). Yalnız son gün, yalnız bugünün
 * tarihi ve açık gün yokken; ödeme iptaliyle aynı yetki (yetkili onayı). Z numarası aynı kalır, gün yeniden
 * kapanınca lafmaliyet'e aynı tarih ve Z ile yeniden gider (öncekinin yerine geçer).
 */
export function reopenDay(t: Tx, actor: Actor, fx: Effects, dayId: string, reason: string): DayRow {
  needDirect(actor, 'kasa.gun');
  const approverId = need(actor, 'odeme.iade', ileti('hata.onay.gunuYenidenAc'));
  if (!reason.trim()) throw bad(ileti('hata.reason_required.neden'), 'reason_required');
  if (getOpenDay(t)) throw conflict(ileti('hata.day_open.var'), 'day_open');
  const day = getDay(t, dayId);
  const last = t.select({ z: sql<number>`max(${schema.businessDays.zNo})` }).from(schema.businessDays).get();
  if (!day.closedAt || day.zNo !== last?.z || day.date !== businessDate(Date.now())) {
    throw conflict(ileti('hata.day_not_reopenable'), 'day_not_reopenable');
  }
  t.update(schema.businessDays)
    .set({
      closedAt: null,
      closedBy: null,
      countedCash: null,
      cashCounts: null,
      expectedCash: null,
      cashDiff: null,
      summary: null,
      exportedAt: null,
      trainingDay: null,
      reopenedAt: Date.now(),
      // lafmaliyet'e giden gövdenin düzeltmesi (`correction`): neden saklanır; önceki sayım düzeltmesi yeni kapanışın
      // sayımıyla geçersiz
      reopenReason: reason.trim().slice(0, 200),
      recountReason: null,
      recountedAt: null,
    })
    .where(eq(schema.businessDays.id, dayId))
    .run();
  // Henüz gitmemiş eski Z lafmaliyet'e gün açıkken gitmesin; gün yeniden kapanınca güncel Z kuyruğa girer. Yoldaki
  // (yanıtı beklenen) kayıt silinmez: 200 alırsa gönderilmiş sayılır, almazsa gönderen onu atar (gün açık)
  dropPending(t, 'lafmaliyet', `gun:${day.date}`);
  fx.audit(t, {
    userId: actor.user.id,
    approverId,
    action: 'day.reopen',
    severity: 'alarm',
    message: `${actor.user.name} Z ${day.zNo} gün sonunu geri aldı ve günü yeniden açtı (${reason.trim()})`,
  });
  fx.emit({ topic: 'cash', kind: 'day.reopened', byUserId: actor.user.id });
  // Masa planı ve tabletler açık günü kurulum verisinden okur (açma ve kapamadaki gibi)
  fx.emit({ topic: 'settings', kind: 'day.reopened', byUserId: actor.user.id });
  return getDay(t, dayId);
}

/**
 * Günün kayıtlarından o gün iş yapan AsilPOS kullanıcıları (kimlik, sıralı): günü açan ve kapatan, adisyonu açan, kapatan
 * ve garsonu, kalemi yazan, ödemeyi alan, kasa hareketini yazan, vardiya sayımını yapan ve devralan. Mesai kaydı yok (4
 * Kas 2026'da kaldırıldı): ortak girişle çalışan ya da hiç giriş yapmayan (bar) görünmez, yalnız günü kapatan yönetici
 * görünür; düzeltmesi "Bugün çalışanlar" (`business_days.workedCorrection`)
 */
export function derivedWorkedUserIds(t: Tx | DB, day: Pick<DayRow, 'id' | 'openedBy' | 'closedBy'>): string[] {
  const ids = new Set<string>();
  const add = (...vs: (string | null | undefined)[]) => vs.forEach((v) => v && ids.add(v));
  add(day.openedBy, day.closedBy);
  for (const o of t.select({ w: schema.orders.waiterId, o: schema.orders.openedBy, c: schema.orders.closedBy }).from(schema.orders).where(eq(schema.orders.dayId, day.id)).all()) add(o.w, o.o, o.c);
  const orderIds = t.select({ id: schema.orders.id }).from(schema.orders).where(eq(schema.orders.dayId, day.id));
  for (const i of t.selectDistinct({ u: schema.orderItems.createdBy }).from(schema.orderItems).where(inArray(schema.orderItems.orderId, orderIds)).all()) add(i.u);
  for (const p of t.selectDistinct({ u: schema.payments.userId }).from(schema.payments).where(eq(schema.payments.dayId, day.id)).all()) add(p.u);
  for (const m of t.selectDistinct({ u: schema.cashMovements.userId }).from(schema.cashMovements).where(eq(schema.cashMovements.dayId, day.id)).all()) add(m.u);
  for (const sc of t.select({ u: schema.shiftCounts.userId, to: schema.shiftCounts.toUserId }).from(schema.shiftCounts).where(eq(schema.shiftCounts.dayId, day.id)).all()) add(sc.u, sc.to);
  // Yalnız gerçek personel (sistem yazanları: site, platform, uzaktan kimlikleri düşer)
  const known = new Set(t.select({ id: schema.users.id }).from(schema.users).all().map((u) => u.id));
  return [...ids].filter((id) => known.has(id)).sort();
}

/**
 * Günün çalışanları (sıralı): kayıtlardan çıkan, "Bugün çalışanlar" düzeltmesi varsa onun eklediği katılır, çıkardığı
 * düşer. Kapanmış günde bu, düzeltmede seçilenin tamamıdır; gün yeniden açılıp kapanınca sonradan kayıtlara giren de
 * katılır
 */
export function workedUserIdsOf(t: Tx | DB, day: Pick<DayRow, 'id' | 'openedBy' | 'closedBy' | 'workedCorrection'>) {
  const derived = derivedWorkedUserIds(t, day);
  const c = day.workedCorrection;
  if (!c) return { ids: derived, derived, corrected: false };
  const removed = new Set(c.remove);
  const ids = [...new Set([...derived, ...c.add])].filter((id) => !removed.has(id)).sort();
  return { ids, derived, corrected: true };
}

/**
 * Kasa › Geçmiş günler › "Bugün çalışanlar" düzeltmesi (docs/03-ENTEGRASYON.md §4.8): kapanmış günde yönetimin seçtiği
 * personel o günün listesi olur (ortak girişle çalışan, hiç giriş yapmayan bar personeli eklenir; yalnız günü kapatan
 * yönetici çıkarılır). Kayıtlardan çıkan listeye göre fark olarak saklanır: gün yeniden açılıp kapanırsa düzeltmenin
 * eklediği ve çıkardığı kalır, yeniden açılıştan sonra iş yapan da katılır. null kayıtlara döndürür, boş liste "kimse"
 * demektir. lafmaliyet'e giden gövdenin `workedStaffRefs`'i bundan çözülür (yemek kartı günleri): denetime uyarı önemiyle
 * yazılır (`previous`: önceki düzeltilmiş liste, düzeltme yoksa null)
 */
export function setWorkedUsers(t: Tx, actor: { id: string; name: string }, fx: Effects, dayId: string, userIds: string[] | null): DayRow {
  const day = getDay(t, dayId);
  if (!day.closedAt) throw conflict(ileti('hata.gun.calisanlarSonra'), 'day_open');
  const names = new Map(t.select({ id: schema.users.id, name: schema.users.name }).from(schema.users).all().map((u) => [u.id, u.name]));
  const ids = userIds == null ? null : [...new Set(userIds)];
  if (ids?.some((id) => !names.has(id))) throw new HttpError(422, ileti('hata.gun.personelListede'), 'validation');
  const before = workedUserIdsOf(t, day);
  const derived = new Set(before.derived);
  const picked = new Set(ids);
  const correction = ids == null ? null : { add: ids.filter((id) => !derived.has(id)).sort(), remove: before.derived.filter((id) => !picked.has(id)) };
  t.update(schema.businessDays).set({ workedCorrection: correction }).where(eq(schema.businessDays.id, dayId)).run();
  fx.audit(t, {
    userId: actor.id,
    action: 'day.worked_staff',
    severity: 'uyari',
    entity: 'day',
    entityId: dayId,
    message:
      ids == null
        ? `${actor.name} Z ${day.zNo} (${fmtDateShort(day.date)}) çalışan listesini kayıtlara döndürdü`
        : `${actor.name} Z ${day.zNo} (${fmtDateShort(day.date)}) çalışan listesini düzeltti: ${ids.length ? ids.map((id) => names.get(id)).join(', ') : 'kimse'}`,
    data: { userIds: ids, previous: before.corrected ? before.ids : null },
  });
  fx.emit({ topic: 'cash', kind: 'day.worked', byUserId: actor.id });
  return getDay(t, dayId);
}

/**
 * Son kapanan gün (eğitim günü dahil; en büyük Z, eşitse son kapanan; services/devir.ts `lastClosedRealDay` ile aynı
 * sıra). Kasa föyünün ilk sayımını rapor yetkisi olmayan kasiyer yalnız bu güne girer (`recordCount`; KT1 sorun 11)
 */
export function lastClosedDay(t: Tx | DB): DayRow | null {
  return t.select().from(schema.businessDays).where(isNotNull(schema.businessDays.closedAt)).orderBy(desc(schema.businessDays.zNo), desc(schema.businessDays.closedAt)).get() ?? null;
}

/**
 * Sayımı kasadan girilecek gün: son kapanan gün sayımsız kapandıysa (gün sonunda "Şimdi sayamıyorum", Uzaktan ya da
 * otomatik gün sonu) o gün, yoksa null. Eğitim günü de sorulur (föy orada da açık; deneme gününde personel alışsın), devri
 * yalnız gerçek gün verir. Kasa ekranı bunu "Sayımı şimdi gir" diye sorar; girilen sayım kasa zincirini tamamlar (yarının
 * beklenen açılışı, docs/03-ENTEGRASYON.md §4.6)
 */
export function countDueDay(t: Tx | DB): DayRow | null {
  const last = lastClosedDay(t);
  return last && last.countedCash == null ? last : null;
}

/** Açık gün yokken bugünün kapanmış günü (kasa ekranındaki "Günü yeniden aç" için) */
export function closedToday(t: Tx | DB): DayRow | null {
  return (
    t
      .select()
      .from(schema.businessDays)
      .where(and(eq(schema.businessDays.date, businessDate(Date.now())), isNotNull(schema.businessDays.closedAt)))
      .orderBy(desc(schema.businessDays.zNo))
      .get() ?? null
  );
}

/**
 * Gün sonu. `actor` null: kasada kişi yok (otomatik ya da uzaktan gün sonu); kapanış ve adisyonun `closedBy`'ı boş kalır
 * (personel tablosuna bağlı). `system`: kişisiz kapanışı kimin istediği ("Uzaktan (e-posta)", `uzaktan`): denetim kaydı
 * onun adıyla yazılır, yoksa "Otomatik gün sonu". Uzaktan gün sonu zamanlanmış kapanışla karışıyordu (inceleme, 23 Kas
 * 2026). `opts.askReason` (gün sonu akışı gönderir; eski istemci, uzaktan ve otomatik gün sonu göndermez): kasada kişi
 * varken sayılan beklenenden kasa farkı alarmı kadar farklıysa ve not boşsa `CloseReasonRequired` (422)
 */
export function closeDay(
  t: Tx,
  actor: Actor | null,
  fx: Effects,
  input: { countedCash: number | null; cashCounts?: Record<string, number> | null; note?: string | null },
  system?: { userId: string; name: string },
  opts?: { askReason?: boolean },
): DayRow {
  if (actor) needDirect(actor, 'kasa.gun');
  const by = actor?.user ?? system ?? null;
  const byId = actor?.user.id ?? system?.userId ?? null;
  const day = requireOpenDay(t);
  const counted = input.countedCash == null ? null : Math.max(0, Math.trunc(input.countedCash));
  const cashCounts = closeCounts(input.cashCounts, counted);
  const open = t
    .select({ id: schema.orders.id, no: schema.orders.no })
    .from(schema.orders)
    .where(and(eq(schema.orders.dayId, day.id), eq(schema.orders.status, 'acik'), eq(schema.orders.source, 'pos')))
    .all();
  // Kalemsiz ve ödemesiz adisyon parasal iz bırakmaz: gün sonunu tutmaz, kendiliğinden kapanır
  const emptyAt = Date.now();
  const openPos = open.filter((o) => {
    if (!isEmptyOrder(t, o.id)) return true;
    t.update(schema.orders).set({ status: 'iptal', cancelReason: 'Boş adisyon (gün sonu)', closedAt: emptyAt, closedBy: actor?.user.id ?? null, updatedAt: emptyAt }).where(eq(schema.orders.id, o.id)).run();
    fx.audit(t, { userId: byId, action: 'order.cancel', severity: 'info', orderId: o.id, amount: 0, message: `#${o.no} boş adisyon gün sonunda kapatıldı` });
    return false;
  });
  if (openPos.length) {
    throw conflict(ileti('hata.open_orders', { liste: openPos.map((o) => `#${o.no}`).join(', ') }), 'open_orders');
  }
  // Açık kalan online siparişler sitenin; Z'ye girmezler, gün kapandıktan sonra da aşamaları güncellenebilir
  const summary = computeSummary(t, day);
  const diff = counted == null ? null : counted - summary.expectedCash;
  const threshold = getSettings().alertCashDiffKurus;
  // Eşik ayarda 0 olabilir: tutan kasada neden istenmesin; açılıştaki gibi en az ₺1 farkta sorulur
  if (actor && opts?.askReason && counted != null && diff != null && Math.abs(diff) >= Math.max(threshold, OPENING_REASON_MIN) && !input.note?.trim()) {
    throw new CloseReasonRequired(counted, summary.expectedCash, day.zNo, !seesCashNumbers(actor.user));
  }
  const now = Date.now();
  summary.countedCash = counted;
  summary.cashDiff = diff;
  t.update(schema.businessDays)
    .set({
      closedAt: now,
      closedBy: actor?.user.id ?? null,
      countedCash: counted,
      cashCounts,
      expectedCash: summary.expectedCash,
      cashDiff: diff,
      note: input.note?.trim() || null,
      summary,
      // Kurulum modunda kapanan gün eğitim günüdür: lafmaliyet'e hiç gitmez (kurulum modu sonra kapansa da)
      trainingDay: trainingDayNow(),
    })
    .where(eq(schema.businessDays.id, day.id))
    .run();
  fx.audit(t, {
    userId: byId,
    action: 'day.close',
    severity: diff == null ? 'info' : Math.abs(diff) >= threshold ? 'alarm' : diff !== 0 ? 'uyari' : 'info',
    amount: summary.netSales,
    message: `${by ? `${by.name} gün sonu aldı` : 'Otomatik gün sonu alındı'} (Z ${day.zNo}): ciro ${tl(summary.netSales)}, kasa farkı ${diff == null ? 'sayılmadı' : diff === 0 ? 'yok' : tl(diff)}`,
    data: { expectedCash: summary.expectedCash, counted },
  });
  fx.emit({ topic: 'cash', kind: 'day.closed', byUserId: actor?.user.id });
  fx.emit({ topic: 'settings', kind: 'day.closed', byUserId: actor?.user.id });
  return t.select().from(schema.businessDays).where(eq(schema.businessDays.id, day.id)).get()!;
}

/**
 * Banknot banknot sayım (Yönetim › Ayarlar › Kasa ve gün; `banknoteCount`, varsayılan kapalı): kapalıyken her yerde
 * (gün sonu, kasa föyü, vardiya devri) yalnız toplam nakit girilir; sunucu banknot adedi beklemez, gelen adedi
 * denetlemez ve saklamaz (eski sekmeden gelen döküm toplamla çelişen kayıt bırakmasın). Açıkken bugünkü kural
 */
const banknotesOn = () => getSettings().banknoteCount;

/**
 * Banknot dökümü sayılan nakdi tutmalı (vardiya sayımındaki gibi): föy penceresi kaydedilmiş adetlerle açılır, toplamı
 * tutmayan döküm sayılanla çelişen bir gün kaydı bırakırdı. `notes` banknotun kuruş değeri → adet; sıfırlar sayılmaz.
 * Banknot sayımı kapalıyken denetlenmez (`banknotesOn`)
 */
function checkBanknotes(notes: Record<string, number>, counted: number) {
  if (!banknotesOn()) return;
  const positive = Object.entries(notes).filter(([, n]) => n > 0);
  const fromNotes = positive.reduce((a, [k, n]) => a + Number(k) * n, 0);
  if (positive.length && fromNotes !== counted) {
    throw new HttpError(422, ileti('hata.validation.banknot', { notlar: tl(fromNotes), sayilan: tl(counted) }), 'validation');
  }
}

/**
 * Gün sonunda saklanan sayım (`b:` banknot adedi, `m:` ödeme türünün sayılan tutarı). Sayımsız kapanışta ("sonra
 * gireceğim") banknot adedi saklanmaz: yarım kalan sayım föye taşınıp sayılanla çelişmesin; slip tutarları kalır.
 */
function closeCounts(input: Record<string, number> | null | undefined, counted: number | null): Record<string, number> | null {
  if (!input) return null;
  if (counted == null || !banknotesOn()) return Object.fromEntries(Object.entries(input).filter(([k]) => !k.startsWith('b:')));
  checkBanknotes(Object.fromEntries(Object.entries(input).filter(([k]) => k.startsWith('b:')).map(([k, n]) => [k.slice(2), n])), counted);
  return input;
}

export function listDays(t: Tx | DB, limit = 60) {
  return t.select().from(schema.businessDays).orderBy(desc(schema.businessDays.openedAt)).limit(limit).all();
}

export function getDay(t: Tx | DB, id: string): DayRow {
  const d = t.select().from(schema.businessDays).where(eq(schema.businessDays.id, id)).get();
  if (!d) throw notFound('Gün');
  return d;
}

const toTL = (k: number) => Math.round(k) / 100;

/**
 * lafmaliyet Kasa raporu alanları, formdaki sırayla (TL, iki ondalık). docs/03-ENTEGRASYON.md §3.2. Gün sonu gövdesi
 * `tutar`'ı şubenin para biriminden verir (KP-8; server/sync/gun-parasi.ts): kesri olmayan birimde tam ana birim
 */
export function lafmaliyetZ(day: DayRow, s: ZSummary, tutar: (k: number, alan: string) => number = (k) => toTL(k)) {
  return {
    date: day.date,
    z_no: day.zNo,
    receipts: s.receipts,
    z_total: tutar(Object.values(s.byZField).reduce((a, b) => a + b, 0), 'z.zTotal'),
    cash: tutar(s.byZField.cash, 'z.cash'),
    card: tutar(s.byZField.card, 'z.card'),
    meal_card: tutar(s.byZField.meal_card, 'z.mealCard'),
    online: tutar(s.byZField.online, 'z.online'),
    other: tutar(s.byZField.other, 'z.other'),
    off_revenue: tutar(s.complimentary, 'z.offRevenue'),
    discounts: tutar(s.discounts, 'z.discounts'),
    opening_cash: tutar(s.openingCash, 'z.openingCash'),
    cash_out: tutar(s.cashOut, 'z.cashOut'),
    counted_cash: s.countedCash == null ? null : tutar(s.countedCash, 'z.countedCash'),
    handed_over: tutar(s.handedOver, 'z.handedOver'),
    // Satış dışında çekmeceye giren nakit (giriş, nakit cari tahsilatı, nakit bahşiş): lafmaliyet beklenen nakdi
    // bununla AsilPOS'unkine eşitler (açılış + nakit satış + kasaya giren − harcama − teslim)
    // Önceki gün nakit iadesi (KP-17a) beklenen nakitten düşülmüştür; burada geri eklenir: `cash_in` "satış dışında giren"
    // kalır, iade gövdenin `iadeler` bloğuyla ayrı gider (yalnız iadesi olan mağaza gününde; kafede terim yok)
    cash_in: tutar(Math.max(0, s.expectedCash - s.openingCash - s.byZField.cash + s.cashOut + s.handedOver + (s.oncekiGunIadeleri?.cash ?? 0)), 'z.cashIn'),
    expected_cash: tutar(s.expectedCash, 'z.expectedCash'),
    cash_diff: s.cashDiff == null ? null : tutar(s.cashDiff, 'z.cashDiff'),
  };
}

type ShiftCountRow = typeof schema.shiftCounts.$inferSelect;

/**
 * Vardiya kasa sayımı (gün içinde kasiyer değişirken): devreden kasayı sayar, o anki beklenen nakit (ara rapor) ve
 * fark saklanır. Kasa hareketi değildir: beklenen nakdi, Z'yi ve gün sonu sayımını değiştirmez; Asil yönetim paneline
 * gün sonu gövdesinde kişisiz gider (`shiftCounts`: an, sayılan, beklenen, fark, onaylı mı; kişi adı gitmez).
 * Devralan kendi PIN'ini girerse (`approverPin`) devir iki kişilik onaylanır; devralan seçilmediyse PIN'in sahibidir.
 * Fark gün sonu sayımıyla aynı eşikte uyarı ya da alarm yazar.
 */
export function recordShiftCount(
  t: Tx,
  actor: Actor,
  fx: Effects,
  input: { countedCash: number; banknotes?: Record<string, number>; note?: string | null; toUserId?: string | null },
): ShiftCountRow {
  needDirect(actor, 'kasa.gun');
  const day = requireCurrentDay(t);
  const counted = Math.max(0, Math.trunc(input.countedCash));
  // Banknot sayımı kapalıyken döküm alınmaz ve denetlenmez (`banknotesOn`): yalnız toplam
  const notes = banknotesOn() ? Object.fromEntries(Object.entries(input.banknotes ?? {}).filter(([, n]) => n > 0).map(([k, n]) => [k, Math.trunc(n)])) : {};
  const fromNotes = Object.entries(notes).reduce((a, [k, n]) => a + Number(k) * n, 0);
  if (Object.keys(notes).length && fromNotes !== counted) {
    throw new HttpError(422, ileti('hata.validation.banknot', { notlar: tl(fromNotes), sayilan: tl(counted) }), 'validation');
  }
  let toUserId = input.toUserId ?? null;
  if (toUserId === actor.user.id) throw bad(ileti('hata.self_handover'), 'self_handover');
  const confirmed = !!actor.approver;
  if (actor.approver) toUserId = counterpartFor(actor, toUserId);
  const to = toUserId ? t.select({ id: schema.users.id, name: schema.users.name, active: schema.users.active }).from(schema.users).where(eq(schema.users.id, toUserId)).get() : null;
  if (toUserId && !to?.active) throw new HttpError(422, ileti('hata.invalid_reference.devralan'), 'invalid_reference');
  const expected = computeSummary(t, day).expectedCash;
  const diff = counted - expected;
  // Fark günün başından birikir: önceki devirde bulunan eksik sonraki devirde yeniden alarm olmasın, devralana
  // yazılmasın. Uyarı ve mesaj bu vardiyanın kendi farkıyla (önceki sayımdan bu yana); saklanan fark gün toplamı.
  const prevDiff = shiftCountsOf(t, day.id).at(-1)?.diff ?? 0;
  const shiftDiff = diff - prevDiff;
  const now = Date.now();
  const row: ShiftCountRow = {
    id: ulid(now),
    dayId: day.id,
    userId: actor.user.id,
    toUserId,
    confirmed,
    counted,
    expected,
    diff,
    banknotes: Object.keys(notes).length ? notes : null,
    note: input.note?.trim() || null,
    createdAt: now,
  };
  t.insert(schema.shiftCounts).values(row).run();
  const threshold = getSettings().alertCashDiffKurus;
  const who = to ? `${actor.user.name} vardiyayı devretti, kasayı ${to.name} devraldı${confirmed ? ' (PIN ile onayladı)' : ''}` : `${actor.user.name} vardiya sayımı yaptı`;
  fx.audit(t, {
    userId: actor.user.id,
    approverId: confirmed ? toUserId : null,
    action: 'cash.shift_count',
    severity: Math.abs(shiftDiff) >= threshold ? 'alarm' : shiftDiff !== 0 ? 'uyari' : 'info',
    entity: 'shift_count',
    entityId: row.id,
    amount: shiftDiff,
    message: `${who} (Z ${day.zNo}): sayılan ${tl(counted)}, ${shiftDiffText(shiftDiff, diff)}`,
    data: { dayId: day.id, counted, expected, diff, shiftDiff, toUserId },
  });
  fx.emit({ topic: 'cash', kind: 'shift.counted', byUserId: actor.user.id });
  return row;
}

/** "fark yok", "fark -₺150,00"; gün toplamı vardiyanınkinden ayrıysa o da: "bu vardiyada fark yok (gün toplamı -₺150,00)" */
function shiftDiffText(shiftDiff: number, dayDiff: number): string {
  const signed = (k: number) => `${k > 0 ? '+' : ''}${tl(k)}`;
  const own = shiftDiff === 0 ? 'yok' : signed(shiftDiff);
  return dayDiff === shiftDiff ? `fark ${own}` : `bu vardiyada fark ${own} (gün toplamı ${dayDiff === 0 ? 'denk' : signed(dayDiff)})`;
}

/** Günün vardiya sayımları, sırayla */
export function shiftCountsOf(t: Tx | DB, dayId: string): ShiftCountRow[] {
  return t.select().from(schema.shiftCounts).where(eq(schema.shiftCounts.dayId, dayId)).orderBy(asc(schema.shiftCounts.createdAt)).all();
}

/** `prevDiff`: aynı günün bir önceki sayımının farkı (yoksa 0); vardiyanın kendi farkı bundan bulunur */
export function shiftCountToDTO(s: ShiftCountRow, names: Map<string, string>, prevDiff: number): ShiftCountDTO {
  return {
    id: s.id,
    dayId: s.dayId,
    userId: s.userId,
    userName: names.get(s.userId) ?? 'Bilinmiyor',
    toUserId: s.toUserId,
    toUserName: s.toUserId ? (names.get(s.toUserId) ?? 'Bilinmiyor') : null,
    confirmed: s.confirmed,
    counted: s.counted,
    expected: s.expected,
    diff: s.diff,
    shiftDiff: s.diff - prevDiff,
    banknotes: s.banknotes,
    note: s.note,
    createdAt: s.createdAt,
  };
}

/**
 * Kasa föyü: gün kapandıktan sonra (otomatik gün sonu ya da sayımsız kapanış) nakit sayımı ve ödeme türü
 * bazında sayılan tutarlar (banka POS slipi, yemek kartı raporları) girilir; sistemle fark hesaplanır.
 */
export function recordCount(
  t: Tx,
  actor: Actor,
  fx: Effects,
  dayId: string,
  input: { countedCash: number; methodCounts?: Record<string, number>; banknotes?: Record<string, number>; note?: string | null },
): DayRow {
  needDirect(actor, 'kasa.gun');
  const day = getDay(t, dayId);
  if (!day.closedAt) throw conflict(ileti('hata.day_open.sayim'), 'day_open');
  // İlk sayım kasiyerin işi, yalnız son kapanan günde (sayımsız kapanan günün sayımı kasadan, KT1 sorun 11); daha eski
  // günün ilk sayımı da kaydedilmiş sayımı değiştirmek (farkı yeniden yazmak) de yetkili onayı ister
  const approverId =
    day.countedCash != null
      ? need(actor, 'rapor.gor', ileti('hata.onay.sayimDegistir'))
      : lastClosedDay(t)?.id !== day.id
        ? need(actor, 'rapor.gor', ileti('hata.onay.oncekiFoy'))
        : null;
  const summary = day.summary ?? computeSummary(t, day);
  const counted = Math.max(0, Math.trunc(input.countedCash));
  checkBanknotes(input.banknotes ?? {}, counted);
  const diff = counted - summary.expectedCash;
  summary.countedCash = counted;
  summary.cashDiff = diff;
  const counts: Record<string, number> = {};
  // Banknot sayımı kapalıyken döküm saklanmaz (`banknotesOn`): yalnız toplam
  if (banknotesOn()) for (const [k, v] of Object.entries(input.banknotes ?? {})) counts[`b:${k}`] = Math.max(0, Math.trunc(v));
  // Ödeme türü tutarları gönderilmezse (Kasa'nın "Sayımı şimdi gir"i yalnız nakdi sorar) kaydedilmiş slip tutarları kalır;
  // gönderilen liste (föy) yerine geçer
  const methodCounts = input.methodCounts ?? Object.fromEntries(Object.entries(day.cashCounts ?? {}).flatMap(([k, v]) => (k.startsWith('m:') ? [[k.slice(2), v]] : [])));
  for (const [k, v] of Object.entries(methodCounts)) counts[`m:${k}`] = Math.max(0, Math.trunc(v));
  // Not gönderilmezse (ya da null) kalır; gönderilen metin yerine geçer, boş metin notu siler (föy kayıtlı notla açılır)
  const note = input.note == null ? day.note : input.note.trim() || null;
  // Kaydedilmiş sayımın değişmesi lafmaliyet'e giden günün düzeltmesidir (`correction` recount); ilk sayım değil, aynı
  // tutarla yeniden kaydetmek de değil (föyün notu ya da dökümü sayımla birlikte kaydedilir): önceki neden kalır
  const recounted = day.countedCash != null && day.countedCash !== counted;
  const recountReason = recounted ? `Kasa sayımı değiştirildi: ${tl(day.countedCash!)} → ${tl(counted)}` : day.recountReason;
  // Düzeltmenin anı: yalnız ondan sonra kurulan ilk kabul edilen gövde düzeltmeyi taşır (sync/lafmaliyet.ts correctionFor)
  const recountedAt = recounted ? Date.now() : day.recountedAt;
  t.update(schema.businessDays).set({ countedCash: counted, cashDiff: diff, cashCounts: counts, summary, note, recountReason, recountedAt }).where(eq(schema.businessDays.id, dayId)).run();
  const threshold = getSettings().alertCashDiffKurus;
  fx.audit(t, {
    userId: actor.user.id,
    approverId,
    action: day.countedCash != null ? 'day.recount' : 'day.count',
    severity: Math.abs(diff) >= threshold || day.countedCash != null ? 'alarm' : diff !== 0 ? 'uyari' : 'info',
    amount: diff,
    message:
      day.countedCash != null
        ? `${actor.user.name} Z ${day.zNo} kasa sayımını değiştirdi: ${tl(day.countedCash)} → ${tl(counted)}, fark ${diff === 0 ? 'yok' : tl(diff)}`
        : `${actor.user.name} Z ${day.zNo} kasa föyünü girdi: sayılan ${tl(counted)}, fark ${diff === 0 ? 'yok' : tl(diff)}`,
  });
  fx.emit({ topic: 'cash', kind: 'day.counted', byUserId: actor.user.id });
  return getDay(t, dayId);
}
