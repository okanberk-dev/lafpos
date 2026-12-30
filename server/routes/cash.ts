import { tutarIcerir } from '@shared/money';
import { Hono } from 'hono';
import { afterDayClose, afterDeviceEod, afterLoss, lossOf } from '../sync/bildirim';
import { KAPANIS_TESLIMI } from '@shared/teslim';
import { staleDayMessage } from '@shared/time';
import { z } from 'zod';
import { and, asc, desc, eq } from 'drizzle-orm';
import { CASH_MOVE_PAYMENTS, type ShiftCountDTO } from '@shared/types';
import { db, schema, tx } from '../db/client';
import { Effects } from '../lib/effects';
import type { BulkCloseResultDTO } from '@shared/types';
import { type AppEnv, type AuthUser, actorFrom, can, need, requirePermission, seesCashNumbers } from '../lib/auth';
import { kasaProfili } from '../lib/profil';
import { islemKoduAcik } from '@shared/profil';
import { cevir } from '@shared/dil';
import { csvBicimi, csvDili, type CsvValue, money, toCsv } from '@shared/report-csv';
import { islemKoduCinsAnahtari } from '@shared/islem-kodu';
import { bad, body, HttpError, ileti, kurus, query, tamBirim } from '../lib/http';
import { summaryFor } from '../lib/kor-kasa';
import {
  addCashMovement,
  auditCloseAttempt,
  auditOpeningAttempt,
  auditOpeningCorrectAttempt,
  closeDay,
  CloseReasonRequired,
  closedToday,
  collectCustomerPayment,
  computeSummary,
  correctOpening,
  countDueDay,
  dayToDTO,
  getDay,
  lafmaliyetZ,
  listDays,
  openDay,
  OpeningCorrectReasonRequired,
  OpeningReasonRequired,
  recordCount,
  recordShiftCount,
  reopenDay,
  setWorkedUsers,
  shiftCountsOf,
  shiftCountToDTO,
  voidCustomerCollection,
  workedUserIdsOf,
} from '../services/days';
import { profilEkKapisi } from '../lib/profil-kapisi';
import { autoEodExpected, deviceEndOfDay } from '../okc/service';
import { gunSonuWhatsapp } from '../sync/gun-sonu-whatsapp';
import { afterDayClosed, anyStaffLinked, categoriesIfStale, devirIfStale, enqueueDay, expenseCategories, flushOutbox, lafmaliyetConfigured } from '../sync/lafmaliyet';
import { gunDegisimSayisi } from '../services/degisim';
import { expectedOpening } from '../services/devir';
import { onlineOrdersDayOpened } from '../sync/laffogato-orders';
import { getOpenDay, requireOpenDay } from '../services/orders';
import { islemKodlari, islemKoduGirdisi, islemKoduGovdesi } from '../services/islem-kodu';
import { closeOpenCheck, openChecksById, openChecksFor } from '../services/acik-adisyon';
import { assertCanDeleteDay, dayDeleteCheck, deleteTrialDay, gunSilmeReddi } from '../services/deneme';
import { korunacakStok } from '../services/stok';
import { backupNamed, dogrulanmisYedek } from '../jobs';
import { requestUpdateAfterDayClose } from '../lib/surum';
import { underBekci } from '../sync/yedek';
import { write } from './pos';

export const cashRoutes = new Hono<AppEnv>();

const userNames = () => new Map(db.select({ id: schema.users.id, name: schema.users.name }).from(schema.users).all().map((u) => [u.id, u.name]));

function movementsOf(dayId: string) {
  const names = userNames();
  return db
    .select()
    .from(schema.cashMovements)
    .where(eq(schema.cashMovements.dayId, dayId))
    .orderBy(asc(schema.cashMovements.createdAt))
    .all()
    .map((m) => ({ ...m, userName: m.userId ? (names.get(m.userId) ?? null) : null }));
}

/**
 * Kör kasa (ModPOS "Kör Kasa" gibi): `kasa.rakam` ya da `rapor.gor` yetkisi olmayan kasiyer ara raporu,
 * beklenen nakdi ve kasa farkını görmez; gün sonunda saydığını yazar, fark yöneticinin ekranındadır.
 */
const seesNumbers = seesCashNumbers;

// Personel tutarlarının süzgeci (`summaryFor`) lib/kor-kasa.ts'te: fiş yazıcısının gün sonu kâğıdı da onu kullanır

/**
 * Vardiya sayımı kişiye göre: kör kasada beklenen nakit ve fark gitmez (sayılandan çıkarılıp beklenen nakit
 * bulunmasın); sayılan tutar ve banknotlar yalnız sayana ve devralana.
 */
function blindShiftCount(user: AuthUser, s: ShiftCountDTO): ShiftCountDTO {
  if (seesNumbers(user)) return s;
  const own = s.userId === user.id || s.toUserId === user.id;
  return { ...s, expected: null, diff: null, shiftDiff: null, ...(own ? {} : { counted: null, banknotes: null }) };
}

/** Vardiya devirlerini kasa ekranını kullanan görür (Kasa'nın yetkileri); kurye, mutfak, yalnız garson görmez (notlar) */
const SHIFT_COUNT_READERS = ['kasa.gun', 'kasa.hareket', 'odeme.al', 'rapor.gor'] as const;
const readsShiftCounts = (user: AuthUser) => SHIFT_COUNT_READERS.some((p) => can(user, p));

function shiftCountsFor(user: AuthUser, dayId: string): ShiftCountDTO[] {
  if (!readsShiftCounts(user)) return [];
  const names = userNames();
  return shiftCountsOf(db, dayId).map((s, i, all) => blindShiftCount(user, shiftCountToDTO(s, names, i ? all[i - 1].diff : 0)));
}

/**
 * Açılış önerisi (kasa zinciri, docs/03-ENTEGRASYON.md §4.6): rakam gören kullanıcıya beklenen açılış, kaynağı ve
 * devrin günü; kör kasiyere yalnız "beklenen var, sayın" (`check`). Beklenen bilinmiyorsa null. Kaynak lafmaliyet'se
 * onun kaynağı da (`ladminSource`): `kasa_raporu` panelin Kasa raporu, `TEL_KAYNAK` (telde eski adla) rapor yokken geri söylenen sayım
 */
function openingFor(user: AuthUser) {
  const exp = expectedOpening(db);
  if (!exp) return null;
  if (!seesNumbers(user)) return { check: true as const };
  return { suggested: exp.amount, source: exp.source, ...(exp.source === 'lafmaliyet' && exp.ladminSource ? { ladminSource: exp.ladminSource } : {}), fromDate: exp.fromDate };
}

/** Kasanın gün raporundaki gün: değişimi olan günde (yalnız mağaza) sayısıyla; öbür her günde bugünkü gibi */
function raporGunu(day: Parameters<typeof dayToDTO>[1]) {
  const dto = dayToDTO(db, day);
  const n = dto ? gunDegisimSayisi(db, dto.id) : 0;
  return dto && n > 0 ? { ...dto, exchanges: n } : dto;
}

/** Açık gün, ara rapor (X) ve kasa hareketleri */
cashRoutes.get('/day', (c) => {
  const user = c.get('user');
  const day = getOpenDay(db);
  const blind = !seesNumbers(user);
  if (!day) {
    const closed = closedToday(db);
    // Gün kapalıyken lafmaliyet'e devir sorulur (bağlıysa, en sık 5 dakikada bir); yanıt gelince ekran yenilenir
    void devirIfStale();
    // Sayımsız kapanan son gün (KT1-PR2, yalnız ekleme): "Bugünün gün sonu alındı" kartı `closedToday.needsCount`'la,
    // gün 05:00'ten sonra kapandıysa (otomatik gün sonu) "Günü aç" kartı `countDue`'yla "Sayımı şimdi gir"i sorar.
    // Yalnız gün DTO'su (dayToDTO: kimlik, Z, tarih, açılış nakdi, açan, kapanış anı); beklenen, sayılan ve fark yok:
    // kör kasada beklenen nakit ve fark gitmez. Bu DTO'ya rakam eklenirse kör kasa ayrımı burada da gerekir
    const due = countDueDay(db);
    return c.json({
      day: null,
      summary: null,
      movements: [],
      shiftCounts: [],
      blind,
      closedToday: closed ? { ...dayToDTO(db, closed)!, needsCount: due?.id === closed.id } : null,
      countDue: dayToDTO(db, due),
      opening: openingFor(user),
    });
  }
  // Dünden açık kalan gün: yeni satış reddedilir (409 stale_day), kasa aynı metni bant olarak gösterir
  return c.json({
    day: raporGunu(day),
    summary: blind ? null : summaryFor(user, computeSummary(db, day)),
    movements: movementsOf(day.id),
    shiftCounts: shiftCountsFor(user, day.id),
    blind,
    stale: staleDayMessage(day),
    // Açılış nakdi düzeltmesi (KASA-24S, yalnız ekleme): rakam gören kullanıcıya açılışta beklenen tutar (bilinmiyorsa
    // null); pencere farkı ₺1,00 ve üstündeyse nedeni baştan sorar. Kör kasada gitmez (nedeni sunucu ister)
    ...(blind ? {} : { openingExpected: day.expectedOpening }),
  });
});

/**
 * Vardiya kasa sayımı: kasiyer değişirken devreden kasayı sayar (açık ve bugünün günü, `kasa.gun`). `approverPin`
 * devralanın PIN'idir: verilirse devir onaylanır, `toUserId` yoksa PIN'in sahibi devralır.
 */
cashRoutes.post('/shift-counts', async (c) => {
  const input = await body(
    c,
    z.object({
      countedCash: kurus,
      banknotes: z.record(z.string().regex(/^\d{1,7}$/), z.number().int().min(0).max(100000)).optional(),
      note: z.string().max(500).nullish(),
      toUserId: z.string().max(40).nullish(),
      approverPin: z.string().nullish(),
    }),
  );
  tamBirim('hata.tutarAlani.sayilanNakit', input.countedCash);
  const actor = actorFrom(c, input.approverPin);
  const row = write((t, fx) => recordShiftCount(t, actor, fx, input));
  return c.json(shiftCountsFor(c.get('user'), row.dayId).find((s) => s.id === row.id));
});

/** Günün vardiya sayımları (varsayılan açık gün); başka bir günün sayımları rapor yetkisi ister */
cashRoutes.get('/shift-counts', (c) => {
  const user = c.get('user');
  const q = query(c, z.object({ dayId: z.string().max(40).optional() }));
  if (!readsShiftCounts(user)) requirePermission(user, 'kasa.gun');
  const open = getOpenDay(db);
  if (q.dayId && q.dayId !== open?.id) {
    requirePermission(user, 'rapor.gor');
    getDay(db, q.dayId);
  }
  const dayId = q.dayId ?? open?.id;
  return c.json(dayId ? shiftCountsFor(user, dayId) : []);
});

cashRoutes.post('/day/open', async (c) => {
  // `reason`: açılış beklenenden en az ₺1,00 farklıysa zorunlu (docs/03-ENTEGRASYON.md §4.6)
  const input = await body(c, z.object({ openingCash: kurus, reason: z.string().max(200).nullish() }));
  tamBirim('hata.tutarAlani.acilisNakiti', input.openingCash);
  const actor = actorFrom(c);
  let day;
  try {
    day = write((t, fx) => openDay(t, actor, fx, input));
  } catch (e) {
    // Nedensiz deneme gün açmaz ama iz bırakır: kör kasiyer beklenen tutarı sessizce deneyerek bulamaz. Ret işlemi geri
    // aldığı için denetim kaydı ayrı işlemde
    if (e instanceof OpeningReasonRequired) write((t, fx) => auditOpeningAttempt(t, actor, fx, e));
    throw e;
  }
  // Online siparişler hemen çekilir: gece seyrek sorulan sinyal, gün yokken bekleyen liste (beklemeden)
  void onlineOrdersDayOpened();
  return c.json(dayToDTO(db, day));
});

/**
 * Yanlış yazılan açılış nakdinin düzeltmesi (KASA-24S; docs/03-ENTEGRASYON.md §4.6): yalnız açık gün. `from` düzeltilen
 * tutardır (ekranın gördüğü; bu arada değiştiyse 409 `opening_changed`). Günü açan kişi, vardiya sayımı yokken doğrudan;
 * başkası ya da sayımdan sonra `approverPin` (yetkili onayı). `reason`: beklenenden ₺1,00 ve üstü farkta zorunlu
 */
cashRoutes.post('/day/opening', async (c) => {
  const input = await body(
    c,
    z.object({ dayId: z.string().min(1).max(40), from: kurus, openingCash: kurus, reason: z.string().max(200).nullish(), approverPin: z.string().nullish() }),
  );
  tamBirim('hata.tutarAlani.acilisNakiti', input.openingCash);
  const actor = actorFrom(c, input.approverPin);
  let day;
  try {
    day = write((t, fx) => correctOpening(t, actor, fx, input));
  } catch (e) {
    // Nedensiz deneme açılışı değiştirmez ama iz bırakır (açılıştaki gibi); ret işlemi geri aldığı için ayrı işlemde
    if (e instanceof OpeningCorrectReasonRequired) write((t, fx) => auditOpeningCorrectAttempt(t, actor, fx, e));
    throw e;
  }
  return c.json(dayToDTO(db, day));
});

cashRoutes.post('/day/close', async (c) => {
  const input = await body(
    c,
    z.object({
      countedCash: kurus.nullable(),
      cashCounts: z.record(z.string(), z.number().int().min(0)).nullish(),
      note: z.string().max(500).nullish(),
      // Gün sonu akışı (üç adım; yalnız ekleme, eski istemci göndermez): sayılandan yarına kalan dışındaki nakit teslim
      // edilir. `countedCash` kasada kalandır (yarının devri); teslim kapanışla aynı işlemde yazılır
      handover: z
        .object({
          amount: kurus,
          recipientUserId: z.string().min(1).max(64).nullish(),
          recipientName: z.string().max(200).nullish(),
          description: z.string().max(200).nullish(),
        })
        .nullish(),
      // Büyük farkta neden zorunlu (`CloseReasonRequired`); eski istemci ve uzaktan göndermez, davranış eskisi gibi
      askReason: z.boolean().optional(),
      // Teslim yetkisi (`kasa.hareket`) olmayanın teslimi yetkili PIN'iyle (kasa hareketi gibi)
      approverPin: z.string().nullish(),
    }),
  );
  const { handover, askReason, approverPin, ...closeInput } = input;
  // Sayımda yalnız `m:<tür>` tutardır; `b:<küpür>` banknot adedidir, tam birim denetimine girmez
  const sayimTutarlari = Object.entries(input.cashCounts ?? {})
    .filter(([k]) => k.startsWith('m:'))
    .map(([, v]) => v);
  tamBirim('hata.tutarAlani.sayilanTutar', input.countedCash, handover?.amount, ...sayimTutarlari);
  const actor = actorFrom(c, approverPin);
  // Uzaktan gün sonu (kontrol komutu `gun.sonu`): kasada kişi yok, kapanış sistem kapanışı gibi (closedBy boş: personel
  // tablosuna bağlı). Denetim kaydı isteyenin adıyla, `uzaktan` kimliğiyle: otomatik gün sonuyla karışmasın (inceleme,
  // 23 Kas 2026)
  const remote = actor.user.id === 'uzaktan';
  // Uzaktan gün sonu sayımsızdır, kasadan para çıkmaz: teslim taşıyan uzaktan istek reddedilir
  if (remote && handover) throw bad(ileti('hata.gun.uzaktanTeslim'), 'handover_not_allowed');
  let day;
  try {
    // Teslim ve kapanış tek işlemde (docs/03-ENTEGRASYON.md §4.6): kapanış reddedilirse (açık adisyon, neden, yetki)
    // teslim de yazılmaz. İkinci bir kayıt yolu değil: kasa hareketinin aynı servis işlevi (yetki, alıcı, denetim)
    day = write((t, fx) => {
      if (handover && handover.amount > 0) {
        addCashMovement(t, actor, fx, {
          kind: 'teslim',
          amount: handover.amount,
          description: handover.description?.trim() || KAPANIS_TESLIMI,
          recipientUserId: handover.recipientUserId,
          recipientName: handover.recipientName,
        });
      }
      return closeDay(t, remote ? null : actor, fx, closeInput, remote ? { userId: actor.user.id, name: actor.user.name } : undefined, { askReason });
    });
  } catch (e) {
    // Nedensiz deneme günü kapatmaz ama iz bırakır (açılıştaki gibi): ret işlemi geri aldığı için denetim ayrı işlemde
    if (e instanceof CloseReasonRequired) write((t, fx) => auditCloseAttempt(t, actor, fx, e));
    throw e;
  }
  // Gün lafmaliyet'e gider (bağlıysa, kurulum modunda değilse); maliyetler günde bir yenilenir. Pavo'nun otomatik gün sonu
  // başlayacaksa gövde onun sonucunu bekler (tek gövde, lafmaliyet'te tek e-posta). Atmaz: gövde kurulamazsa denetim
  // kaydına alarm ve patrona bildirim; gün kapandı, yanıt 200 ve aşağıdakiler yine çalışır
  afterDayClosed(day.id, { eodExpected: autoEodExpected(day.id) });
  // Kasa farkı eşiği geçtiyse patronun telefonuna
  afterDayClose(day.summary, day.zNo);
  // Pavo: cihazda banka gün sonu; beklenmez, cihaz yanıt vermese de gün kapalı kalır (docs/04-YAZARKASA.md §8.5).
  // Banka gün sonu bitince (Pavo yoksa hemen) bekçiye "bekleyen güncellemeyi şimdi kur" denir (KAPANIŞTA-GÜNCELLE, 4
  // Aralık 2026): kasa gün sonundan birkaç dakika sonra kapatılsa da güncellenir; gün sonu ekranı "kapatmayın" der
  void deviceEndOfDay(day.id, remote ? null : actor.user.id)
    .then(afterDeviceEod)
    .catch((e) => console.warn('[pavo] gün sonu', e instanceof Error ? e.message : e))
    .finally(() => requestUpdateAfterDayClose(underBekci()));
  if (!seesNumbers(c.get('user'))) return c.json({ day: dayToDTO(db, day), summary: null, lafmaliyet: null, blind: true });
  return c.json({ day: raporGunu(day), summary: summaryFor(c.get('user'), day.summary), lafmaliyet: day.summary ? lafmaliyetZ(day, day.summary) : null, blind: false });
});

/**
 * Gün sonunu tutan açık adisyonlar (gün sonu penceresinin listesi; sahibin isteği, 29 Kasım 2026): ad, kalem sayısı,
 * açılış ve toplu kapatmaya girmeyenin nedeni. Kör kasada tutar alanı hiç gelmez. Gün sonu yetkisi (`kasa.gun`) ister
 */
cashRoutes.get('/open-orders', (c) => {
  const user = c.get('user');
  requirePermission(user, 'kasa.gun');
  return c.json(openChecksFor(db, user));
});

/**
 * Açık adisyonları topluca kapatır (gün sonu penceresinin "Hepsini kapat"ı). İkinci bir kapatma yolu değildir: her
 * adisyon kendi veritabanı işleminde var olan servisle kapanır (boş olan nedensiz iptal, ürünlü olan `mode` ile iptal
 * ya da ödenmez; `closeOpenCheck`) ve denetim kaydına tek tek yazılır, büyük iptal ve ikram bildirimi tek tek gider.
 * Gün sonu (`kasa.gun`) ve sipariş (`siparis.al`) yetkisi doğrudan; iptal (`siparis.iptal`) ya da ödenmez
 * (`siparis.odenmez`) yetkisi yoksa yetkili PIN'i, hiçbir adisyona dokunmadan önce bir kez sorulur. `orders` listenin
 * gördüğü sürümle gelir: arada değişen, ödenen, yazarkasaya giden ya da başka cihazda açılan adisyon atlanır ve nedeni
 * döner; kapananlar kapalı kalır. Kör kasada yanıtta tutar yok
 */
/** Adisyonun son iptal kaydının önemi (`/orders/:id/cancel`'ın bildirim kuralı) */
const cancelSeverity = (orderId: string) =>
  db
    .select({ severity: schema.auditLog.severity })
    .from(schema.auditLog)
    .where(and(eq(schema.auditLog.orderId, orderId), eq(schema.auditLog.action, 'order.cancel')))
    .orderBy(desc(schema.auditLog.at))
    .get()?.severity;

cashRoutes.post('/open-orders/close', async (c) => {
  const user = c.get('user');
  requirePermission(user, 'kasa.gun');
  requirePermission(user, 'siparis.al');
  const input = await body(
    c,
    z.object({
      mode: z.enum(['iptal', 'odenmez']),
      reason: z.string().max(200).default(''),
      person: z.object({ kind: z.enum(['user', 'customer']), id: z.string().min(1).max(64) }).nullish(),
      orders: z.array(z.object({ id: z.string().min(1).max(40), updatedAt: z.number().int() })).min(1).max(300),
      approverPin: z.string().max(6).nullish(),
    }),
  );
  requireOpenDay(db);
  const actor = actorFrom(c, input.approverPin);
  const reason = input.reason.trim();
  const ids = [...new Set(input.orders.map((o) => o.id))];
  const seen = new Map(input.orders.map((o) => [o.id, o.updatedAt]));
  const now = openChecksById(db, user, ids);
  // Kapanacak ürünlü adisyon varsa yetki, neden ve kişi önce: PIN ya da eksik alan yarıda sorulup bir kısmı kapanmış
  // kalmasın. Listeden sonra değişmiş olan zaten atlanır (`changed`), ona neden sorulmaz
  if ([...now.values()].some((o) => !o.manual && !o.empty && seen.get(o.id) === o.updatedAt)) {
    if (input.mode === 'iptal') need(actor, 'siparis.iptal', ileti('hata.onay.satislariIptal'));
    else need(actor, 'siparis.odenmez', ileti('hata.odenmez.topluOnay'));
    if (!reason) throw bad(input.mode === 'iptal' ? ileti('hata.reason_required.iptal') : 'Ödenmez nedeni yazılmalı', 'reason_required');
    if (input.mode === 'odenmez' && !input.person) throw bad(ileti('hata.odenmez.kisiGerekli'), 'person_required');
  }
  const blind = !seesCashNumbers(user);
  const res: BulkCloseResultDTO = { closed: [], skipped: [], alreadyClosed: 0 };
  for (const id of ids) {
    const check = now.get(id);
    if (!check) {
      res.alreadyClosed++;
      continue;
    }
    const loss = input.mode === 'odenmez' ? 'ikram' : 'iptal';
    const before = lossOf(loss, id).value;
    try {
      // Her adisyon ayrı işlem: ortada hata çıkarsa öncekiler kapanmıştır, yanıt "kaydedilmedi" demez (`tekIslem` değil)
      const fx = new Effects();
      const how = tx((t) => closeOpenCheck(t, actor, fx, { id, updatedAt: seen.get(id)!, mode: input.mode, reason, person: input.person }));
      fx.flush();
      res.closed.push({ id, no: check.no, label: check.label, how });
      // Büyük iptal ya da ödenmez patronun telefonuna (eşik Yönetim'de), tek adisyonun uçlarıyla aynı kural: ödenmez her
      // zaman, iptal yalnız denetim kaydı `info` değilse (kişinin az önce girdiği, hazırlanmamış kalem bildirim değildir)
      if (how === 'odenmez' || (how === 'iptal' && cancelSeverity(id) !== 'info')) afterLoss(loss, id, before, actor.user.id);
    } catch (e) {
      if (!(e instanceof HttpError)) throw e;
      if (e.code === 'order_closed') {
        res.alreadyClosed++;
        continue;
      }
      // Kör kasada tutarlı ret iletisi (ör. "Ödenecek ₺… kaldı"; para biriminin simgesi ya da kodu) genel metne iner
      const reasonText = blind && tutarIcerir(e.message) ? 'Kapatılamadı; adisyonu açıp bakın' : e.message;
      res.skipped.push({ id, no: check.no, label: check.label, code: e.code ?? 'error', reason: reasonText });
    }
  }
  return c.json(res);
});

/**
 * Deneme gününü sil (GS1; services/deneme.ts `deleteTrialDay`): önce silinebilir mi ve ne silinecek (onay penceresi),
 * sonra patronun yazdığı tarihle silme. Yalnız patron. Yedek alınamazsa hiçbir şey silinmez
 */
cashRoutes.get('/days/:id/delete', (c) => {
  assertCanDeleteDay(c.get('user'));
  return c.json(dayDeleteCheck(db, c.req.param('id')));
});

cashRoutes.post('/days/:id/delete', async (c) => {
  const user = c.get('user');
  assertCanDeleteDay(user);
  const input = await body(c, z.object({ confirmDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/) }));
  const dayId = c.req.param('id');
  // Yedekten önce denetim: silinemeyecek gün için yedek alınmaz
  const check = dayDeleteCheck(db, dayId);
  if (input.confirmDate !== check.date) throw new HttpError(422, ileti('hata.deneme.tarihAyniDegil'), 'confirm_mismatch');
  const ret = gunSilmeReddi(check);
  if (ret) throw ret;
  let backup: string;
  try {
    // Sayımı ya da stok belgesi olan mağazada yedek açılıp denetlenir
    backup = await (korunacakStok(db) ? dogrulanmisYedek : backupNamed)('gun-silme-oncesi');
  } catch (e) {
    console.error('[gün silme] yedek alınamadı', e);
    throw new HttpError(500, ileti('hata.yedek.alinamadi'), 'backup_failed');
  }
  return c.json(deleteTrialDay(user, { dayId, confirmDate: input.confirmDate }, backup));
});

cashRoutes.post('/days/:id/reopen', async (c) => {
  const input = await body(c, z.object({ reason: z.string().max(200), approverPin: z.string().nullish() }));
  const actor = actorFrom(c, input.approverPin);
  const day = write((t, fx) => reopenDay(t, actor, fx, c.req.param('id'), input.reason));
  void onlineOrdersDayOpened();
  return c.json(dayToDTO(db, day));
});

cashRoutes.post('/days/:id/count', async (c) => {
  const input = await body(
    c,
    z.object({
      countedCash: kurus,
      methodCounts: z.record(z.string(), kurus).optional(),
      banknotes: z.record(z.string(), z.number().int().min(0).max(100000)).optional(),
      note: z.string().max(500).nullish(),
      approverPin: z.string().nullish(),
    }),
  );
  tamBirim('hata.tutarAlani.sayilanTutar', input.countedCash, ...Object.values(input.methodCounts ?? {}));
  const actor = actorFrom(c, input.approverPin);
  const day = write((t, fx) => recordCount(t, actor, fx, c.req.param('id'), input));
  if (enqueueDay(day.id)) void flushOutbox();
  const blind = !seesNumbers(c.get('user'));
  return c.json({ day: dayToDTO(db, day), summary: blind ? null : summaryFor(c.get('user'), day.summary), blind });
});

cashRoutes.post('/movements', async (c) => {
  const input = await body(
    c,
    z.object({
      kind: z.enum(['harcama', 'teslim', 'giris']),
      amount: kurus,
      description: z.string().max(200).default(''),
      // Yalnız harcamada: lafmaliyet'in personel gider kategorisi (GET /cash/expense-categories listesinden)
      categoryId: z.number().int().positive().nullish(),
      // Yalnız teslimde ve orada zorunlu: parayı alan kullanıcı (bootstrap listesinden) ya da elle yazılan ad ("Banka")
      recipientUserId: z.string().min(1).max(64).nullish(),
      recipientName: z.string().max(200).nullish(),
      // Yalnız harcamada: ödeme yolu (yoksa nakit). Şirket kartıyla ödenen harcama kasadan çıkmaz
      payment: z.enum(CASH_MOVE_PAYMENTS).nullish(),
      approverPin: z.string().nullish(),
    }),
  );
  tamBirim('hata.tutarAlani.kasaHareketi', input.amount);
  const actor = actorFrom(c, input.approverPin);
  write((t, fx) => addCashMovement(t, actor, fx, input, expenseCategories()));
  return c.json({ ok: true });
});

/**
 * Harcama kategorileri (lafmaliyet'in personelin seçebildiği gider kategorileri; docs/03-ENTEGRASYON.md §4.7): son
 * çekilen liste hemen döner. Gün açıkken ve liste 5 dakikadan eskiyse lafmaliyet'ten arka planda yenilenir, gelince
 * ekran yenilenir; internet yokken son liste kalır, bağlantı yoksa liste boş (harcama kategorisiz kaydedilir)
 */
cashRoutes.get('/expense-categories', (c) => {
  const user = c.get('user');
  if (!can(user, 'kasa.hareket')) requirePermission(user, 'kasa.gun');
  if (getOpenDay(db)) void categoriesIfStale();
  return c.json({ items: expenseCategories(), configured: lafmaliyetConfigured() });
});

cashRoutes.post('/collect', async (c) => {
  const input = await body(
    c,
    z.object({
      customerId: z.string(),
      methodId: z.string(),
      amount: kurus,
      note: z.string().max(200).nullish(),
      // Tahsilat denemesinin kimliği (istemci üretir): yeniden gelen istek ikinci kez yazılmaz
      requestId: z.string().regex(/^[A-Za-z0-9_-]{8,64}$/).nullish(),
      approverPin: z.string().nullish(),
      // İşlem kodu (KP-18): M-Pesa ya da kartla tahsilatta; Türkiye'de yok sayılır
      ...islemKoduGovdesi,
    }),
  );
  tamBirim('hata.tutarAlani.tahsilat', input.amount);
  const actor = actorFrom(c, input.approverPin);
  write((t, fx) => collectCustomerPayment(t, actor, fx, { ...input, ...islemKoduGirdisi(input) }));
  return c.json({ ok: true });
});

/**
 * Yanlış girilen açık hesap tahsilatının aynı gün iptali (KS33; services/days.ts `voidCustomerCollection`). Önce yalnız
 * mağazada (sahibin 16 Aralık yetkisiyle; kafeye açılması sahibin kararı): kafe kasasında 403 `profil_kapali`, hiçbir şey
 * okunmaz ve yazılmaz. Neden zorunlu; ödeme iptaliyle aynı yetki ya da yetkili PIN'i
 */
cashRoutes.post('/collections/:id/void', async (c) => {
  profilEkKapisi('magazaSatis');
  const input = await body(c, z.object({ reason: z.string().max(500), approverPin: z.string().nullish() }));
  const actor = actorFrom(c, input.approverPin);
  write((t, fx) => voidCustomerCollection(t, actor, fx, c.req.param('id'), input.reason));
  return c.json({ ok: true });
});

cashRoutes.get('/days', (c) => {
  requirePermission(c.get('user'), 'rapor.gor');
  const q = query(c, z.object({ limit: z.coerce.number().int().min(1).max(366).default(60) }));
  return c.json(
    listDays(db, q.limit).map((d) => ({
      ...dayToDTO(db, d),
      netSales: d.summary?.netSales ?? null,
      cashDiff: d.cashDiff,
      receipts: d.summary?.receipts ?? null,
    })),
  );
});

cashRoutes.get('/days/:id', (c) => {
  requirePermission(c.get('user'), 'rapor.gor');
  const day = getDay(db, c.req.param('id'));
  const summary = day.summary ?? computeSummary(db, day);
  return c.json({
    day: raporGunu(day),
    summary: summaryFor(c.get('user'), summary),
    movements: movementsOf(day.id),
    shiftCounts: shiftCountsFor(c.get('user'), day.id),
    lafmaliyet: lafmaliyetZ(day, summary),
    note: day.note,
    cashCounts: day.cashCounts,
    worked: workedFor(day),
  });
});

/**
 * "Bugün çalışanlar" (docs/03-ENTEGRASYON.md §4.8): kayıtlardan çıkan liste, düzeltme ve seçilebilecek personel
 * (kapalı hesaplar yalnız listedeyse). `linked`: lafmaliyet personeline bağlı mı (kimlik gitmez; yemek kartı günü yalnız
 * bağlı kişide sayılır)
 */
function workedFor(day: Parameters<typeof workedUserIdsOf>[1]) {
  const w = workedUserIdsOf(db, day);
  const listed = new Set([...w.ids, ...w.derived]);
  const people = db
    .select({ id: schema.users.id, name: schema.users.name, active: schema.users.active, staffRef: schema.users.staffRef })
    .from(schema.users)
    .orderBy(asc(schema.users.name))
    .all()
    .filter((u) => u.active || listed.has(u.id))
    .map((u) => ({ id: u.id, name: u.name, active: u.active, linked: u.staffRef != null }));
  return { ids: w.ids, derivedIds: w.derived, corrected: w.corrected, people };
}

cashRoutes.put('/days/:id/worked', async (c) => {
  const user = c.get('user');
  requirePermission(user, 'rapor.gor');
  const input = await body(c, z.object({ userIds: z.array(z.string().min(1).max(64)).max(200).nullable() }));
  const day = write((t, fx) => setWorkedUsers(t, user, fx, c.req.param('id'), input.userIds));
  // Gönderilmiş gün yeniden gider (yeni sıra, düzeltme değil): gövdenin `workedStaffRefs`'i yalnız bağlı kullanıcı varken
  if (anyStaffLinked() && enqueueDay(day.id)) void flushOutbox();
  return c.json({ worked: workedFor(day) });
});

cashRoutes.get('/days/:id/lafmaliyet.json', (c) => {
  requirePermission(c.get('user'), 'rapor.gor');
  const day = getDay(db, c.req.param('id'));
  const summary = day.summary ?? computeSummary(db, day);
  c.header('content-disposition', `attachment; filename="asilpos-z-${day.date}.json"`);
  return c.json(lafmaliyetZ(day, summary));
});

/**
 * Günün işlem listesi (KP-18; docs/09-KENYA-PERAKENDE.md "Kart cihazı belirsiz"): M-Pesa ve kart ödemelerinin işlem kodu,
 * tür, cins, tutar, saat, kasiyer, adisyon ya da satış numarası ve iptal işareti; gün sonu penceresinde ve günün raporunda.
 * Yalnız profili varsayılan olmayan kasada (Türkiye'de 403 `profil_kapali`, ekran çağırmaz). Listenin tutarları günün M-Pesa
 * ve kart toplamını ortaya çıkarır: kör kasaya (`kasa.rakam` yok) gönderilmez. Gün sonu ya da rapor yetkisi ister
 */
function islemKoduGunu(c: { get: (k: 'user') => AuthUser; req: { param: (k: string) => string } }) {
  const user = c.get('user');
  if (!can(user, 'kasa.gun')) requirePermission(user, 'rapor.gor');
  if (!islemKoduAcik(kasaProfili())) throw new HttpError(403, ileti('hata.gun.islemKoduYok'), 'profil_kapali');
  if (!seesNumbers(user)) throw new HttpError(403, ileti('hata.forbidden.islemListesi'), 'forbidden');
  return getDay(db, c.req.param('id'));
}

cashRoutes.get('/days/:id/islem-kodlari', (c) => {
  const day = islemKoduGunu(c);
  return c.json({ rows: islemKodlari(db, day.id) });
});

/**
 * İşlem listesinin CSV'si (shared/report-csv.ts): başlıklar, sabit değerler ve dosya adı indirenin ekranının dilinde (`dil`, yoksa şubenin); liste yalnız profili varsayılan olmayan kasada
 * açık olduğundan sayı ve tarih şubenin biçiminde (virgül ayraç, noktalı ondalık, "2026-12-11 19:20")
 */
cashRoutes.get('/days/:id/islem-kodlari.csv', (c) => {
  const day = islemKoduGunu(c);
  const { dil, kesir } = kasaProfili();
  const bicim = csvBicimi(kesir);
  const kisinin = csvDili(c.req.query('dil'), dil);
  const b = (k: Parameters<typeof cevir>[1]) => cevir(kisinin, k);
  const rows: CsvValue[][] = [
    [b('islemKodu.kod'), b('islemKodu.tur'), b('islemKodu.cins'), b('islemKodu.tutar'), b('islemKodu.saat'), b('islemKodu.kasiyer'), b('islemKodu.adisyon'), b('islemKodu.durum')],
    ...islemKodlari(db, day.id).map((r) => [r.reference ?? '', r.methodName, b(islemKoduCinsAnahtari(r.kind)), money(r.amount + r.tip), bicim.tarih(r.at), r.cashier ?? '', r.orderNo ?? b('islemKodu.tahsilat'), [r.exchange && b('islemKodu.degisimden'), r.refunded && b('islemKodu.iptal')].filter(Boolean).join(' · ')]),
  ];
  c.header('content-type', 'text/csv; charset=utf-8');
  c.header('content-disposition', `attachment; filename="asilpos-${b('islemKodu.csv.dosya')}-${day.date}.csv"`);
  return c.body(toCsv(rows, bicim));
});

/**
 * Kapanmış günün WhatsApp metni (TUT-1 PR-3; Z penceresinde ve Geçmiş günler'de "WhatsApp için kopyala"): Asil yönetim
 * panelinin Kasa raporu metniyle aynı biçim. Metin sayımı taşır: yalnız kasa rakamlarını gören (kör kasa değil) gün
 * sonu ya da rapor yetkilisi alır
 */
cashRoutes.get('/days/:id/whatsapp', (c) => {
  const user = c.get('user');
  if (!can(user, 'kasa.gun') && !can(user, 'rapor.gor')) requirePermission(user, 'rapor.gor');
  if (!seesNumbers(user)) throw new HttpError(403, ileti('hata.gun.metinRakam'), 'forbidden');
  const day = getDay(db, c.req.param('id'));
  if (day.closedAt == null) throw new HttpError(409, ileti('hata.day_open.kapanmadi'), 'day_open');
  return c.json({ text: gunSonuWhatsapp(day.id) });
});
