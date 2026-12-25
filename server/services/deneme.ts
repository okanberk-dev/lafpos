import { and, eq, inArray, isNotNull, isNull, like, ne, or, sql } from 'drizzle-orm';
import { businessDate } from '@shared/time';
import type { DayRangeDTO, DenemeGunleriDTO, DenemeStatusDTO, DenemeStokOnizlemeDTO } from '@shared/types';
import { type DB, db, schema, type Tx, tx } from '../db/client';
import { type AuthUser, hashPin } from '../lib/auth';
import { Effects } from '../lib/effects';
import { conflict, HttpError, ileti } from '../lib/http';
import { kasaProfili } from '../lib/profil';
import { getSettings, trainingMode, updateSettings } from '../lib/settings';
import { isSamplePin, isSamplePinHash } from '../lib/ornek-pin';
import { dogrulama } from '../sync/acilis-kasa';
import { bekleyenOzet, bekleyenPatronGecer, bekleyenPersonel, ilkPersoneliUygula } from './ilk-personel';
import type { IlkPersonelOzetiDTO } from '@shared/acilis';
import { markRemovedDays } from '../sync/cloud-reports';
import { getOpenDay } from './orders';
import { korunacakStok, sayimUygulandi, siparisHareketiVar, stokAcik, stokDefterSirasiniDaralt, stokTablolariniSil } from './stok';
import { degisimTablosunuSil, gunlerinDegisimleriniSil } from './degisim';
import { baskaGundeIadeEdilenler, gunlerinIadeleri, iadeleriSil, iadeTablolariniSil } from './iade';
import { denemedeUygulananlariSakla } from './stok-belgesi';
import { type StokDevirEngeli, stokDevirBaglami, stokDevirEngeli, stokOzetiYaz, stokOzetiYazGuvenli } from '../sync/stok-belgesi';
import { eksikUyarisiniBosalt } from '../sync/stok-eksik';
import { sunucuHatasi } from '../lib/hata-kaydi';
import { gecisiKuyrugaYaz } from './stok-devir';
import { sayimlariYenidenKur, urunAdlari, type YenidenKurma } from './stok-yeniden-kur';

/**
 * Deneme modu ve "Denemeyi bitir, gerçek kullanıma başla" (docs/03-ENTEGRASYON.md §4.3, docs/05-KASA-BILGISAYARI.md).
 *
 * Yeni kurulum deneme modunda açılır (`demoMode` ve eğitim yazarkasası, `trainingMode`): satışlar eğitimdir,
 * lafmaliyet'e gitmez. Kafede denedikten sonra patron bir kez "gerçek kullanıma başla" der: önce veritabanının yedeği
 * alınır, sonra tek işlemde bütün deneme hareketleri (adisyon, ödeme, gün, kasa hareketi, fiş, rezervasyon, platform
 * siparişi, müşteri, denetim kaydı) silinir; kurulum (menü, personel, masalar, ödeme türleri, istasyonlar, yazıcılar,
 * ayarlar) kalır. Örnek PIN'ler kapanır: patron yeni PIN'ini aynı pencerede verir, örnek PIN'iyle kalan öbür hesaplar
 * kapatılır. `liveSince` yazılır; bir daha hiçbir şey silinmez (işlem tekrarlanırsa yalnız "zaten başladı" döner).
 * Silinen günlerin tarihleri aynı işlemde AsilPOS Uzaktan'da boşaltılmak üzere yazılır (server/sync/cloud-reports.ts
 * `markRemovedDays`): bulutta eski deneme raporları kalmaz.
 *
 * **Mağazanın sayımı ve stoğu korunur:** korunacak stoğu olan kasada (`korunacakStok`: mağaza stoğu açık ya da panelden stok
 * belgesi uygulanmış) deneme bu yoldan bitirilmez, yarım geçiş tamamlanmaz: bu isteği yalnız eski sayfa gönderir, yanıt 409
 * `sayfa_eski`. Yedekten önce ve silmeyle aynı işlemde yeniden denetlenir, hiçbir satır değişmez. Böyle bir kasada deneme,
 * sayımlar düzeltilip yalnız satışlar silinerek biter (server/services/deneme-stoklu.ts); stoğu da silen temiz başlangıç
 * ayrı uçtur ve yazılı onay ister (server/services/deneme-temiz.ts). Kafede ve stoğu kapalı mağazada hiçbir şey değişmez
 */

/** Korunacak stoğu olan kasada bu yolu yalnız eski sayfa kullanır: hiçbir şey silinmedi */
const sayfaEski = () => conflict(ileti('hata.sayfa_eski'), 'sayfa_eski');

/**
 * Stoğu koruyan silme yarıda kaldı ya da yazdıktan sonraki denetim tutmadı; işlem bütünüyle geri alınmıştır. Neden hata
 * kaydına yazılır, patron hiçbir şeyin silinmediğini görür. Bilinen ret olduğu gibi kalır
 */
export function silmeHatasi(e: unknown, method: string, yer: string): HttpError {
  if (e instanceof HttpError) return e;
  console.error('[deneme] silme geri alındı', e);
  sunucuHatasi(method, yer, e);
  return new HttpError(500, ileti('hata.silme_geri_alindi'), 'silme_geri_alindi');
}

/** Stok belgeleri dururken deneme satışları şimdi silinemez: hiçbir şey silinmedi */
export function devirReddi(engel: StokDevirEngeli): HttpError {
  if (engel === 'stok_kapali') return conflict(ileti('hata.stok_kapali'), 'stok_kapali');
  if (engel === 'panel_eski') return conflict(ileti('hata.panel_eski'), 'panel_eski');
  return conflict(ileti('hata.sayim_ayrintisi'), 'sayim_ayrintisi');
}

// Örnek PIN'lerin denetimi ortak modülde (ilk personel de kullanır); eski içe aktarmalar buradan sürer
export { isSamplePin, isSamplePinHash } from '../lib/ornek-pin';

/** Silinen deneme kayıtlarının sayısı (onay penceresi ve denetim kaydı) */
function countRows(t: Tx | DB) {
  const n = (table: Parameters<ReturnType<typeof t.select>['from']>[0]) => t.select({ n: sql<number>`count(*)` }).from(table).get()?.n ?? 0;
  return {
    orders: n(schema.orders),
    payments: n(schema.payments),
    days: n(schema.businessDays),
    cashMovements: n(schema.cashMovements),
    reservations: n(schema.reservations),
    customers: n(schema.customers),
    platformOrders: n(schema.platformOrders),
    fiscalReceipts: n(schema.fiscalReceipts),
    audit: n(schema.auditLog),
    ...stokSayilari(t),
  };
}

/** Silinecek stok (mağaza): bakiyesi ya da hareketi olan ürünler ve hareketler. Stok kapalıyken (her kafe) sıfır */
function stokSayilari(t: Tx | DB) {
  if (!stokAcik(t)) return { stockProducts: 0, stockMovements: 0 };
  const urunler = new Set(t.selectDistinct({ id: schema.stockMoves.productId }).from(schema.stockMoves).all().map((r) => r.id));
  for (const r of t.select({ id: schema.stockBalances.productId }).from(schema.stockBalances).where(ne(schema.stockBalances.qty, 0)).all()) urunler.add(r.id);
  return { stockProducts: urunler.size, stockMovements: t.select({ n: sql<number>`count(*)` }).from(schema.stockMoves).get()?.n ?? 0 };
}

export type DenemeCounts = ReturnType<typeof countRows>;

export function samplePinUsers(t: Tx | DB) {
  return t
    .select({ id: schema.users.id, name: schema.users.name, role: schema.users.role, pinHash: schema.users.pinHash })
    .from(schema.users)
    .where(eq(schema.users.active, true))
    .all()
    .filter((u) => isSamplePinHash(u.pinHash));
}

/** Gerçek gün: deneme modu dışında kapanmış (lafmaliyet'e gidebilen) gün. Varsa deneme verisi silinmez */
export function realDayCount(t: Tx | DB) {
  return t.select({ n: sql<number>`count(*)` }).from(schema.businessDays).where(eq(schema.businessDays.trainingDay, false)).get()?.n ?? 0;
}

interface DayRow {
  id: string;
  date: string;
  trainingDay: boolean | null;
}

function closedDays(t: Tx | DB): DayRow[] {
  return t
    .select({ id: schema.businessDays.id, date: schema.businessDays.date, trainingDay: schema.businessDays.trainingDay })
    .from(schema.businessDays)
    .where(isNotNull(schema.businessDays.closedAt))
    .all();
}

/**
 * Gerçek olduğu kanıtlı günler: gerçek yazarkasa fişi (simülatör dışı sağlayıcı, durumu ne olursa olsun) kesilmiş,
 * lafmaliyet'e gönderilmiş (`exportedAt`) ya da giden kutusundaki `gun:<tarih>` kaydı gönderilmiş gün. Bunlar
 * "gerçek görünen ama deneme olan gün" sayılmaz, silinmeye hiç önerilmez
 */
function provenDayIds(t: Tx | DB, days: DayRow[]): Set<string> {
  if (!days.length) return new Set();
  const ids = days.map((d) => d.id);
  const proven = new Set<string>();
  for (const d of t.select({ id: schema.businessDays.id }).from(schema.businessDays).where(and(inArray(schema.businessDays.id, ids), isNotNull(schema.businessDays.exportedAt))).all()) proven.add(d.id);
  const fiscal = t
    .select({ dayId: schema.orders.dayId })
    .from(schema.fiscalReceipts)
    .innerJoin(schema.orders, eq(schema.orders.id, schema.fiscalReceipts.orderId))
    .where(and(inArray(schema.orders.dayId, ids), ne(schema.fiscalReceipts.provider, 'simulator')))
    .all();
  for (const r of fiscal) if (r.dayId) proven.add(r.dayId);
  const keys = days.map((d) => `gun:${d.date}`);
  const sent = new Set(
    t
      .select({ key: schema.outbox.dedupeKey })
      .from(schema.outbox)
      .where(and(eq(schema.outbox.target, 'lafmaliyet'), inArray(schema.outbox.dedupeKey, keys), isNotNull(schema.outbox.sentAt)))
      .all()
      .map((r) => r.key),
  );
  for (const d of days) if (sent.has(`gun:${d.date}`)) proven.add(d.id);
  return proven;
}

/**
 * Geçişi tamamlarken silinecek günler. Deneme günü: eğitimde kapanmış (`trainingDay` true) ya da işaret tutulmadan
 * önce kapanmış (null: AsilPOS o zaman canlıda değildi); ikisi de lafmaliyet'e hiç gitmez. Gerçek görünen günler
 * (`trainingDay` false) yalnız hepsi bugünden önceyse ve gerçek kullanım hiç başlamadıysa silinebilir: patron PIN'i
 * değişince deneme sessizce kapanıp sonraki deneme günleri "gerçek" kaydedilmişti (Marina, Kasım 2026). Gerçek olduğu
 * kanıtlı gün (Pavo fişi, lafmaliyet'e gönderim) ve ondan sonraki hiçbir gün önerilmez: dün kapanmış ilk gerçek gün
 * ertesi sabah silinmez
 */
export function finalizeDays(t: Tx | DB, now = Date.now()) {
  const days = closedDays(t);
  const trial = days.filter((d) => d.trainingDay !== false);
  const real = days.filter((d) => d.trainingDay === false);
  const today = businessDate(now);
  const proven = provenDayIds(t, real);
  const firstProven = real.filter((d) => proven.has(d.id)).map((d) => d.date).sort()[0];
  const early = iadeKesimi(t, real.filter((d) => !proven.has(d.id) && (firstProven == null || d.date < firstProven)));
  const earlyReal = getSettings().liveSince == null && early.length > 0 && real.every((d) => d.date < today) ? early : null;
  return { trial, earlyReal, keptReal: real.length - early.length };
}

/**
 * Silinecek gerçek görünen günlerden birinin fişinden kalan bir günde (ya da bugün) iade belgesi yazılmışsa (KP-17a;
 * mağaza kasası) o gün ve sonrası önerilmez: belge numaralıdır (KP-26 onu bildirir) ve nakdi kalan günün kasasından
 * çıkmıştır; asıl fiş silinirse belge yetim kalır ya da kalan günün beklenen nakdi bozulur. Kafede iade tablosu boştur
 */
function iadeKesimi(t: Tx | DB, early: DayRow[]): DayRow[] {
  let kalan = early;
  while (kalan.length) {
    const ids = kalan.map((d) => d.id);
    const bagli = new Set(baskaGundeIadeEdilenler(t, ids));
    if (!bagli.size) break;
    const kesim = kalan.filter((d) => bagli.has(d.id)).map((d) => d.date).sort()[0]!;
    kalan = kalan.filter((d) => d.date < kesim);
  }
  return kalan;
}

function rangeOf(days: DayRow[]): DayRangeDTO {
  const dates = days.map((d) => d.date).sort();
  return { days: days.length, from: dates[0] ?? null, to: dates.at(-1) ?? null };
}

/**
 * Denemede uygulanan stok, istenirse silinebilir mi (temiz başlangıç; server/services/deneme-temiz.ts): gerçek gün yok ve
 * kasadaki bütün stok belgeleri deneme kipinde uygulanmış
 */
export function stokSilinebilir(t: Tx | DB): boolean {
  if (realDayCount(t) > 0) return false;
  const D = schema.stockDocsApplied;
  return !t.select({ id: D.panelDocId }).from(D).where(eq(D.egitim, false)).limit(1).get();
}

/** Korunacak stoğu olan mağazanın durum alanları (kafede ve stoğu kapalı mağazada hiçbiri yok) */
function stokDurumu(t: Tx | DB, canli: boolean): Pick<DenemeStatusDTO, 'bitirilemez' | 'stokKorunur' | 'stokEngel' | 'stokSilinebilir'> {
  if (!korunacakStok(t)) return {};
  const engel = !canli && t.select({ id: schema.stockDocsApplied.panelDocId }).from(schema.stockDocsApplied).limit(1).get() ? stokDevirEngeli() : null;
  // `bitirilemez`: stoğu koruyan yolu bilmeyen eski sayfa bitirme düğmesi göstermez
  return { bitirilemez: 'stok_korunuyor', stokKorunur: true, ...(engel ? { stokEngel: engel } : {}), ...(!canli && stokSilinebilir(t) ? { stokSilinebilir: true as const } : {}) };
}

/** Deneme ve gerçek günler: durum yanıtı ile stoğu koruyan önizleme aynı yerden okur */
export function gunDurumu(t: Tx | DB): DenemeGunleriDTO {
  const fd = finalizeDays(t);
  const realDays = realDayCount(t);
  return {
    realDays,
    finalizeOnly: getSettings().liveSince == null && realDays > 0,
    trialDays: rangeOf(fd.trial),
    earlyRealDays: fd.earlyReal ? rangeOf(fd.earlyReal) : null,
    provenRealDays: fd.earlyReal ? fd.keptReal : 0,
  };
}

export function denemeStatus(user: AuthUser): DenemeStatusDTO {
  const s = getSettings();
  const sample = samplePinUsers(db);
  const me = db.select({ pinHash: schema.users.pinHash }).from(schema.users).where(eq(schema.users.id, user.id)).get();
  // ladmin'den gelen ilk personel (yalnız yeni kasada, kasa açılışında): ad ve rol, PIN yok. Yoksa alan hiç yok
  const ilk = s.liveSince == null ? bekleyenOzet() : null;
  return {
    deneme: trainingMode(s),
    liveSince: s.liveSince,
    dayOpen: !!getOpenDay(db),
    ...gunDurumu(db),
    counts: countRows(db),
    samplePinUsers: sample.filter((u) => u.id !== user.id).map((u) => ({ id: u.id, name: u.name, role: u.role })),
    // Bekleyen patron PIN'i işlenecekse yeni PIN zorunlu değil (patron yazarsa o geçer)
    mustChangeOwnPin: !!me && isSamplePinHash(me.pinHash) && !(ilk && bekleyenPatronGecer(db, user.id)),
    okcProvider: s.okcProvider,
    ...(ilk ? { ilkPersonel: ilk } : {}),
    ...stokDurumu(db, s.liveSince != null),
  };
}

export interface FinishInput {
  /** Patronun yeni PIN'i: kendi PIN'i hâlâ örnek PIN'se zorunlu */
  newPin?: string;
  /**
   * Geçişi tamamlarken bugünden önceki gerçek görünen günler de denemeydi: onlar da silinir. Yalnız bütün gerçek günler
   * bugünden önceyse ve gerçek kullanım hiç başlamadıysa geçerli
   */
  purgeReal?: boolean;
}

/**
 * Ön koşullar: yalnız patron, korunacak mağaza stoğu yok (`stokSilinir`: onaylanmış temiz başlangıç, kendi koşullarına çağıran
 * bakar), açık gün yok. Silmeden önce ve işlemin içinde yeniden denetlenir. Gerçek gün varsa
 * (`finalize`) hiçbir kayıt silinmez: geçiş yarım kalmış demektir (eski sürümde patron PIN'i değişince deneme sessizce
 * kapanıyor, sonraki gün gerçek kaydediliyordu); yalnız başlangıç yazılır ve örnek PIN'li hesaplar kapanır
 */
function assertCanFinish(t: Tx | DB, user: AuthUser, stokSilinir = false): { finalize: boolean } {
  if (user.role !== 'patron') throw new HttpError(403, ileti('hata.deneme.patronBitirir'), 'patron_only');
  // Açık günden önce: boşuna gün sonu aldırılmaz
  if (!stokSilinir && korunacakStok(t)) throw sayfaEski();
  if (getOpenDay(t)) throw conflict(ileti('hata.deneme.acikGun'), 'day_open');
  return { finalize: realDayCount(t) > 0 };
}

export function checkFinish(user: AuthUser, input: FinishInput) {
  if (getSettings().liveSince != null) return { already: true as const };
  assertCanFinish(db, user);
  yeniPiniDenetle(user, input);
  if (input.purgeReal && !finalizeDays(db).earlyReal) throw purgeNotAllowed();
  return { already: false as const };
}

/** Patronun yeni PIN'i: kendi PIN'i hâlâ örnek PIN'se zorunlu; örnek ya da başkasının PIN'i olamaz */
export function yeniPiniDenetle(user: AuthUser, input: FinishInput) {
  const me = db.select({ pinHash: schema.users.pinHash }).from(schema.users).where(eq(schema.users.id, user.id)).get();
  const needPin = !!me && isSamplePinHash(me.pinHash) && !bekleyenPatronGecer(db, user.id);
  if (needPin && !input.newPin) throw new HttpError(422, ileti('hata.deneme.yeniPin'), 'new_pin_required');
  if (input.newPin) {
    if (!/^\d{4,6}$/.test(input.newPin)) throw new HttpError(422, ileti('hata.deneme.pinBicim'), 'pin_invalid');
    if (isSamplePin(input.newPin)) throw new HttpError(422, ileti('hata.deneme.ornekPin'), 'pin_sample');
    const other = db.select({ id: schema.users.id }).from(schema.users).where(eq(schema.users.pinHash, hashPin(input.newPin))).get();
    if (other && other.id !== user.id) throw new HttpError(422, ileti('hata.deneme.pinAlinmis'), 'pin_taken');
  }
}

/**
 * Denemeyi uzaktan bitirmenin ek koşulları (server/services/deneme-uzaktan.ts). İşlemin içinde de bakılır.
 *
 * - Yalnız denemesi süren mağaza; yarım kalmış geçiş ve gerçek görünen gün kasada, patronun kendi kararıyla biter.
 * - Kimse dışarıda kalmaz: örnek PIN'li hesaplar kapanır (`gercegeGec`), PIN'i örnek olmayan en az bir açık patron
 *   hesabı kalmalı. Uzaktan kimliğin personel satırı yoktur, yeni PIN burada verilemez.
 * - Panelden gelen ilk patronun PIN'i örnek PIN'li patron hesabına kasada işlenir; uzaktan bitirme onu düşürürdü.
 */
export function uzaktanKosulu(t: Tx | DB, purgeReal: boolean): void {
  if (kasaProfili().isTuru !== 'perakende') throw conflict(ileti('hata.stok_yok'), 'stok_yok');
  if (purgeReal || !trainingMode() || realDayCount(t) > 0) throw conflict(ileti('hata.yarim_gecis'), 'yarim_gecis');
  const ornekli = samplePinUsers(t).filter((u) => u.role === 'patron');
  if (ornekli.length && bekleyenPersonel()?.kisi.some((k) => k.rol === 'patron')) throw conflict(ileti('hata.ilk_personel_bekliyor'), 'ilk_personel_bekliyor');
  const patronlar = t.select({ id: schema.users.id }).from(schema.users).where(and(eq(schema.users.active, true), eq(schema.users.role, 'patron'))).all();
  if (patronlar.length <= ornekli.length) throw conflict(ileti('hata.patron_ornek_pin'), 'patron_ornek_pin');
}

export const purgeNotAllowed = () =>
  new HttpError(422, ileti('hata.deneme.gercekGun'), 'purge_not_allowed');

export interface FinishResult {
  already: boolean;
  /** Yarım kalmış geçiş tamamlandı: deneme günleri (ve seçildiyse bugünden önceki gerçek görünen günler) silindi */
  finalized?: boolean;
  /** Geçişi tamamlarken silinenler */
  purged?: PurgeCounts;
  backup: string | null;
  deleted: DenemeCounts | null;
  closedUsers: string[];
  /** ladmin'den gelen ilk personelin sonucu: işlenen ve atlanan kişiler (PIN yok). Bekleyen personel yoksa alan yok */
  ilkPersonel?: IlkPersonelOzetiDTO;
}

/** Denetim kaydının sonuna kasa açılışının durumu: ladmin'le doğrulanmış şube ya da sonraya bırakılmış doğrulama */
export function acilisNotu(): string {
  const d = dogrulama();
  if (d?.sube) return `; şube ${d.sube.ad} Yönetim konsolundan doğrulandı${d.kisi ? ` (${d.kisi})` : ''}`;
  return d?.bekliyor ? '; Yönetim konsolu doğrulaması bekliyor (internet yoktu)' : '';
}

/**
 * Gerçek kullanıma geçişin hesap ve ayar adımı (bütün bitirme yolları). Patronun yeni PIN'i; ladmin'den gelen ilk personel;
 * örnek PIN'iyle kalan öbür hesaplar kapanır (Personel'den yeni PIN'le açılır). Deneme kapanır, eğitim yazarkasası kapalıya
 * döner (patron Pavo'yu Yazarkasa POS'tan seçer); paket platformlarının Deneme modu kapanır (deneme siparişi yalnız deneme
 * modunda açılır); gerçek kullanımın başlangıcı yazılır
 */
export function gercegeGec(t: Tx, user: AuthUser, input: FinishInput, fx: Effects): { ilk: IlkPersonelOzetiDTO | null; closedUsers: string[]; okcProvider: ReturnType<typeof getSettings>['okcProvider'] } {
  if (input.newPin) t.update(schema.users).set({ pinHash: hashPin(input.newPin) }).where(eq(schema.users.id, user.id)).run();
  const ilk = ilkPersoneliUygula(t, user, input.newPin, fx);
  const others = samplePinUsers(t).filter((u) => u.id !== user.id);
  if (others.length) {
    const ids = others.map((u) => u.id);
    t.update(schema.users).set({ active: false }).where(inArray(schema.users.id, ids)).run();
    t.delete(schema.sessions).where(inArray(schema.sessions.userId, ids)).run();
  }
  const s = getSettings();
  const platforms = Object.fromEntries(Object.entries(s.platforms).map(([id, p]) => [id, p.mode === 'deneme' ? { ...p, mode: 'kapali' as const } : p])) as typeof s.platforms;
  const okcProvider = s.okcProvider === 'simulator' ? 'kapali' : s.okcProvider;
  updateSettings({ demoMode: false, liveSince: Date.now(), platforms, ...(s.okcProvider === 'simulator' ? { okcProvider: 'kapali' as const } : {}) }, t);
  return { ilk, closedUsers: others.map((u) => u.name), okcProvider };
}

/** Temiz başlangıcın sildikleri: denetim kaydına yazılır */
interface TemizSayilari {
  k: DenemeStokOnizlemeDTO['kalan'];
  s: DenemeStokOnizlemeDTO['silinen'];
  hareket: number;
}

/**
 * Silme ve kapatma (tek işlem). Yedek çağıran tarafından önce alınmış olmalı (`backup`); yedek alınamadıysa buraya
 * gelinmez. `temiz` yalnız temiz başlangıçtan gelir (server/services/deneme-temiz.ts): işlemin başında yazılı onaya ve
 * koşullara yeniden bakar, denetim kaydına yazılacak sayıları döner (`k` silinen stok, `s` silinen satışlar). O olmadan korunacak stoğu olan kasa reddedilir
 */
export function finishDeneme(user: AuthUser, input: FinishInput, backup: string, temiz?: (t: Tx) => TemizSayilari): FinishResult {
  const fx = new Effects();
  const result = tx((t): FinishResult => {
    // Yedek alınırken başka bir istek bitirmiş olabilir
    if (getSettings().liveSince != null) return { already: true, backup: null, deleted: null, closedUsers: [] };
    const stokSil = temiz?.(t);
    const { finalize } = assertCanFinish(t, user, !!stokSil);
    if (finalize) {
      const { sonuc: r } = finalizeLive(t, user, input, backup, fx);
      // Mağaza kasasının `deneme_bitti` özeti (KP-24): panel deneme özetini siler (kafede ve stok kapalıyken kayıt yok)
      stokOzetiYazGuvenli('deneme_bitti', { t });
      return r;
    }
    const deleted = countRows(t);
    // Uzaktan'da boşaltılacak tarihler: silinen bütün günlerin
    const removedDates = [...new Set(t.select({ date: schema.businessDays.date }).from(schema.businessDays).all().map((d) => d.date))];

    // Hareketler: önce bağlı kayıtlar, sonra adisyon ve gün (yabancı anahtar sırası). Günler arası iade belgeleri ve
    // sayacı (KP-17a; mağaza kasası, kafede boş) ile değişim kayıtları adisyondan önce; stok hareketleri aşağıda stok tablolarıyla
    degisimTablosunuSil(t);
    iadeTablolariniSil(t);
    t.delete(schema.fiscalReceipts).run();
    t.delete(schema.platformOrders).run();
    t.delete(schema.roomSessions).run();
    t.delete(schema.payments).run();
    t.delete(schema.orderItems).run();
    t.delete(schema.customerLedger).run();
    t.delete(schema.reservations).run();
    t.delete(schema.orders).run();
    t.delete(schema.customerAddresses).run();
    t.delete(schema.customers).run();
    t.delete(schema.cashMovements).run();
    t.delete(schema.shiftCounts).run();
    t.delete(schema.businessDays).run();
    t.delete(schema.auditLog).run();
    // Mağaza kasasının stok defteri (KP-16a): deneme satışlarının hareketleri, bakiyeler ve uygulanan panel belgeleri.
    // Kafede tablolar boştur. Bildirimi panele gitmemiş deneme belgeleri yeniden uygulanmasın diye saklanır (KP-16b)
    denemedeUygulananlariSakla(t);
    stokTablolariniSil(t);
    eksikUyarisiniBosalt();
    // Siparişlerin sırası (rowid) yeniden 1'den verilir: defterin başındaki sıra da iner (KP-16a; kafede defter yok). Defter
    // yalnız sıraya baktığından şarttır: inmezse yeni satışlar defterin dışında sayılırdı
    stokDefterSirasiniDaralt(t);
    markRemovedDays(t, removedDates);
    // lafmaliyet'e bekleyen (eğitim) kayıtlar; siteye giden kurulum yazımları (masa kodları, Tükendi) kalır
    t.delete(schema.outbox).where(eq(schema.outbox.target, 'lafmaliyet')).run();
    // Deneme döneminin cihaz ve gönderim durumu: simülatörün fiş sayacı, Pavo gün sonları, lafmaliyet gönderim özeti
    t.delete(schema.syncState)
      .where(or(like(schema.syncState.key, 'okc.%'), like(schema.syncState.key, 'pavo.eod.%'), eq(schema.syncState.key, 'lafmaliyet.push')))
      .run();
    // Porsiyon sayaçları günlüktür; denemede biten ürün yeniden satışa açılmaz (Tükendi kurulumdur, el değmez)

    // PIN'ler, ilk personel (denetim kaydı silindikten sonra) ve ayarlar
    const { ilk, closedUsers, okcProvider } = gercegeGec(t, user, input, fx);

    // Mağaza kasasının `deneme_bitti` özeti (KP-24): stok tabloları yukarıda boşaldı, panel deneme özetini siler; kuyrukta
    // bekleyen deneme özetinin yerine geçer (kafede ve stok kapalıyken kayıt yok)
    stokOzetiYazGuvenli('deneme_bitti', { t });

    fx.audit(t, {
      userId: user.id,
      action: 'deneme.bitir',
      severity: 'uyari',
      message: stokSil
        ? `${user.name} denemeyi temiz başlangıçla bitirdi, gerçek kullanım başladı: ${stokSil.s.satis} deneme satışı, ${stokSil.s.odeme} ödeme, ${stokSil.s.iade} iade, ${stokSil.s.gun} gün silindi; stok da silindi: ${stokSil.k.sayim} sayım, ${stokSil.k.malKabul} mal kabul, ${stokSil.k.cikis} stok çıkışı, ${stokSil.k.transfer} depo transferi, ${stokSil.k.urun} üründe ${stokSil.k.adet} adet; yedek ${backup}${closedUsers.length ? `. Örnek PIN'iyle kalan hesaplar kapatıldı: ${closedUsers.join(', ')}` : ''}${acilisNotu()}`
        : `${user.name} denemeyi bitirdi, gerçek kullanım başladı: ${deleted.orders} deneme adisyonu, ${deleted.days} gün, ${deleted.payments} ödeme silindi; yedek ${backup}${closedUsers.length ? `. Örnek PIN'iyle kalan hesaplar kapatıldı: ${closedUsers.join(', ')}` : ''}${acilisNotu()}`,
      data: { deleted, backup, closedUsers, okcProvider, remoteDays: removedDates.length, ...(stokSil ? { stokSilindi: { ...stokSil.k, hareket: stokSil.hareket } } : {}) },
    });
    return { already: false, backup, deleted, closedUsers, ...(ilk ? { ilkPersonel: ilk } : {}) };
  });
  if (!result.already) {
    for (const topic of ['orders', 'tables', 'kitchen', 'cash', 'settings', 'users', 'reservations', 'customers', 'delivery', 'okc', 'sync'] as const) fx.emit({ topic, kind: 'deneme.bitti', byUserId: user.id });
    if (temiz) fx.emit({ topic: 'stock', kind: 'deneme.bitti', byUserId: user.id });
  }
  fx.flush();
  return result;
}

/** Geçişi tamamlarken silinen kayıtlar (denetim kaydı ve pencere) */
export interface PurgeCounts {
  days: number;
  /** Silinen günlerin tarih aralığı */
  from: string | null;
  to: string | null;
  /** Silinen gerçek görünen gün sayısı (seçenek işaretliyse) */
  realDays: number;
  orders: number;
  items: number;
  payments: number;
  cashMovements: number;
  shiftCounts: number;
  fiscalReceipts: number;
  platformOrders: number;
  roomSessions: number;
  customerLedger: number;
  outbox: number;
  /** Silinen iade belgeleri (KP-17a; yalnız varken: kafenin sayıları ve denetim verisi aynı kalır) */
  returns?: number;
}

/**
 * Verilen günlerin bütün hareketleri, deneme silmesindeki sırayla (yabancı anahtar sırası): fiş, platform siparişi,
 * oda, ödeme, kalem, açık hesap satırı, adisyon, kasa hareketi, vardiya sayımı, gün. Açık hesap satırı silinince
 * müşterinin bakiyesi o kadar geri alınır. O günlerin lafmaliyet giden kutusu kayıtları (`gun:<tarih>`) da silinir;
 * kalan bir günle aynı tarihi taşıyan kayda dokunulmaz. Başka güne bağlı hiçbir kayda dokunulmaz. Silinen günlerin
 * tarihleri AsilPOS Uzaktan'da yenilenmek üzere yazılır (`markRemovedDays`): kalan günü olmayan tarih boşaltılır, kalan
 * günü olan tarihe yalnız o günün raporu gider. `removedDates`: kalan günü olmayan tarihler
 */
function purgeDays(t: Tx, days: DayRow[], realDays: number): { counts: PurgeCounts; removedDates: string[]; stok: YenidenKurma | null } {
  const range = rangeOf(days);
  const zero: PurgeCounts = { ...range, realDays, orders: 0, items: 0, payments: 0, cashMovements: 0, shiftCounts: 0, fiscalReceipts: 0, platformOrders: 0, roomSessions: 0, customerLedger: 0, outbox: 0 };
  if (!days.length) return { counts: zero, removedDates: [], stok: null };
  const dayIds = days.map((d) => d.id);
  const O = schema.orders;
  // Alt sorgular: çok adisyonda SQLite değişken sınırına takılmaz
  const orderIds = t.select({ id: O.id }).from(O).where(inArray(O.dayId, dayIds));
  const paymentIds = t
    .select({ id: schema.payments.id })
    .from(schema.payments)
    .where(or(inArray(schema.payments.dayId, dayIds), inArray(schema.payments.orderId, orderIds)));
  const L = schema.customerLedger;
  const ledgerWhere = or(inArray(L.dayId, dayIds), inArray(L.orderId, orderIds), inArray(L.paymentId, paymentIds));

  // Müşteri bakiyesi açık hesap satırlarının toplamıdır: silinen satırlar bakiyeden düşülür
  const ledger = t.select({ customerId: L.customerId, amount: L.amount }).from(L).where(ledgerWhere).all();
  const byCustomer = new Map<string, number>();
  for (const r of ledger) byCustomer.set(r.customerId, (byCustomer.get(r.customerId) ?? 0) + r.amount);
  for (const [id, amount] of byCustomer) {
    if (amount !== 0) t.update(schema.customers).set({ balance: sql`${schema.customers.balance} - ${amount}` }).where(eq(schema.customers.id, id)).run();
  }

  const c = { ...zero };
  c.fiscalReceipts = t.delete(schema.fiscalReceipts).where(inArray(schema.fiscalReceipts.orderId, orderIds)).run().changes;
  c.platformOrders = t.delete(schema.platformOrders).where(inArray(schema.platformOrders.orderId, orderIds)).run().changes;
  c.roomSessions = t.delete(schema.roomSessions).where(inArray(schema.roomSessions.orderId, orderIds)).run().changes;
  c.customerLedger = t.delete(L).where(ledgerWhere).run().changes;
  c.payments = t.delete(schema.payments).where(inArray(schema.payments.id, paymentIds)).run().changes;
  // Mağaza kasasında silinen siparişlerin ve iadelerin stok hareketleri, hepsi tek çağrıda: sayımlar ve bakiyeler kalan
  // hareketlerden yeniden kurulur (kafede defter boştur, hiçbir şey yazılmaz)
  const iadeler = gunlerinIadeleri(t, dayIds);
  const stok = sayimlariYenidenKur(t, [...orderIds.all().map((o) => o.id), ...iadeler]);
  // O günlerin satışlarına bağlı değişim kayıtları (mağaza; kafede boş), iade belgesi ve siparişten önce
  gunlerinDegisimleriniSil(t, dayIds);
  // O günlerde yazılan ya da o günlerin fişinden yapılan iade belgeleri (KP-17a; kafede boş)
  if (iadeler.length) c.returns = iadeleriSil(t, iadeler);
  c.items = t.delete(schema.orderItems).where(inArray(schema.orderItems.orderId, orderIds)).run().changes;
  c.orders = t.delete(O).where(inArray(O.dayId, dayIds)).run().changes;
  // Boşalan en üst sıralar (rowid) yeniden verilir: defterin başındaki sıra kalanların en büyüğüne iner (KP-16a; kafede defter
  // yok). Defter yalnız sıraya baktığından şarttır: inmezse yeni satışlar defterin dışında sayılırdı
  stokDefterSirasiniDaralt(t);
  c.cashMovements = t.delete(schema.cashMovements).where(inArray(schema.cashMovements.dayId, dayIds)).run().changes;
  c.shiftCounts = t.delete(schema.shiftCounts).where(inArray(schema.shiftCounts.dayId, dayIds)).run().changes;
  t.delete(schema.businessDays).where(inArray(schema.businessDays.id, dayIds)).run();

  const dates = [...new Set(days.map((d) => d.date))];
  const kept = new Set(closedDays(t).map((d) => d.date));
  const removedDates = dates.filter((date) => !kept.has(date));
  const keys = removedDates.map((date) => `gun:${date}`);
  // Gönderilmiş kayıt iz olarak kalır (lafmaliyet o günü almıştır; AsilPOS'tan silmek orada silmez)
  if (keys.length) c.outbox = t.delete(schema.outbox).where(and(eq(schema.outbox.target, 'lafmaliyet'), inArray(schema.outbox.dedupeKey, keys), isNull(schema.outbox.sentAt))).run().changes;
  // Uzaktan'da bütün tarihler yenilenir: kalan günü olan tarihin raporu deneme satışı çıkmış hâliyle hemen gider
  // (beklerse bulutta günlük taramaya dek deneme satışıyla kalır), kalmayan tarih boşaltılır
  markRemovedDays(t, dates);
  return { counts: c, removedDates, stok };
}

const dateTr = (d: string | null) => (d ? d.split('-').reverse().join('.') : '');
/** Denetim iletisinin iade eki (yalnız iade belgesi silindiyse; kafenin iletisi aynı) */
const iadeSayisi = (c: Pick<PurgeCounts, 'returns'>) => (c.returns ? `, ${c.returns} iade belgesi` : '');

/**
 * Yarım kalmış geçişin tamamlanması (deneme kapanmış, gerçek gün var, `liveSince` yok). Deneme günleri ve bütün
 * hareketleri silinir; `purgeReal` işaretliyse bugünden önceki, gerçek olduğu kanıtlanmamış (Pavo fişi yok, lafmaliyet'e
 * gönderilmemiş) gerçek görünen günler de. Gerçek kalan günlere ve onlara bağlı kayıtlara dokunulmaz. Patronun yeni PIN'i, örnek PIN'iyle kalan öbür
 * hesapların kapanması, `liveSince` ve denetim kaydı; deneme ayarları (eğitim yazarkasası, platformların Deneme modu)
 * gerçeğe döner. Silinen günler Uzaktan'da da boşaltılır (`purgeDays`). Yedek çağıran tarafından önce alınmıştır.
 * `stoklu`: mağazanın stoğu korunarak bitiyor, denetim kaydını çağıran yazar (server/services/deneme-stoklu.ts)
 */
export function finalizeLive(t: Tx, user: AuthUser, input: FinishInput, backup: string, fx: Effects, stoklu = false): { sonuc: FinishResult & { purged: PurgeCounts }; stok: YenidenKurma | null; remoteDays: number } {
  const fd = finalizeDays(t);
  if (input.purgeReal && !fd.earlyReal) throw purgeNotAllowed();
  const realGone = input.purgeReal && fd.earlyReal ? fd.earlyReal : [];
  const { counts: purged, removedDates, stok } = purgeDays(t, [...fd.trial, ...realGone], realGone.length);
  const { ilk, closedUsers } = gercegeGec(t, user, input, fx);
  if (stoklu) return { sonuc: { already: false, finalized: true, purged, backup, deleted: null, closedUsers, ...(ilk ? { ilkPersonel: ilk } : {}) }, stok, remoteDays: removedDates.length };
  const days = realDayCount(t);
  const what = purged.days
    ? `${purged.days} gün silindi (${dateTr(purged.from)}–${dateTr(purged.to)}${purged.realDays ? `; ${purged.realDays} tanesi gerçek görünen ama deneme olan gün` : ''}): ${purged.orders} adisyon, ${purged.payments} ödeme, ${purged.cashMovements} kasa hareketi${iadeSayisi(purged)}`
    : 'silinecek deneme günü yoktu, hiçbir kayıt silinmedi';
  fx.audit(t, {
    userId: user.id,
    action: 'deneme.bitir',
    severity: 'uyari',
    message: `${user.name} gerçek kullanıma geçişi tamamladı: ${what}; ${days} gerçek gün kaldı, yedek ${backup}${closedUsers.length ? `. Örnek PIN'iyle kalan hesaplar kapatıldı: ${closedUsers.join(', ')}` : ''}${acilisNotu()}`,
    data: { finalize: true, purged, realDaysLeft: days, backup, closedUsers, remoteDays: removedDates.length },
  });
  return { sonuc: { already: false, finalized: true, purged, backup, deleted: null, closedUsers, ...(ilk ? { ilkPersonel: ilk } : {}) }, stok, remoteDays: removedDates.length };
}

// ─── GS1: patron deneme gününü siler ─────────────────────────────────────────

/**
 * Gerçek kullanım başladıktan sonra kafede deneme için açılıp kapatılmış tek bir günün silinmesi (sahibin isteği; K8,
 * GS1). Yalnız patron, yalnız kapanmış gün ve yalnız gerçek olduğu kanıtlanmamış gün: Pavo'dan (simülatör dışı) mali fiş
 * kesilmiş, Asil yönetim paneline gönderilmiş, online ya da paket platformu siparişi olan, başka güne bağlı ödemesi ya
 * da açık hesap (veresiye) hareketi olan gün silinmez (nedeniyle). Silme geri alınamaz: route önce adlı yedek alır,
 * sonra tek işlemde "Geçişi tamamla"nın silmesiyle aynı yol (`purgeDays`: adisyon, ödeme, fiş, kasa hareketi, vardiya
 * sayımı, gün; gönderilmemiş panel kaydı; AsilPOS Uzaktan'da o tarih boşaltılır). Denetim kaydı ve gün öncesi kayıtları
 * (eski denetim satırları) kalır. Z numarası boşluk bırakır, yeniden kullanılmaz
 */
export interface DayDeleteCheck {
  dayId: string;
  date: string;
  zNo: number;
  /** Silinemiyorsa nedeni */
  block: string | null;
  /** Neden mağazanın sayımıysa kodu (silme isteğinin yanıtı da bu kodla); başka nedende ve kafede alan yok */
  blockCode?: StokDevirEngeli;
  orders: number;
  payments: number;
  cashMovements: number;
}

function dayDeleteBlock(t: Tx | DB, day: typeof schema.businessDays.$inferSelect): string | null {
  if (!day.closedAt) return 'Açık gün silinmez: önce gün sonunu alın';
  const O = schema.orders;
  const orderIds = t.select({ id: O.id }).from(O).where(eq(O.dayId, day.id));
  const real = t
    .select({ id: schema.fiscalReceipts.id })
    .from(schema.fiscalReceipts)
    .where(and(inArray(schema.fiscalReceipts.orderId, orderIds), ne(schema.fiscalReceipts.provider, 'simulator')))
    .get();
  if (real) return 'Bu günde yazarkasadan mali fiş kesilmiş: gerçek gün silinmez';
  if (provenDayIds(t, [{ id: day.id, date: day.date, trainingDay: day.trainingDay }]).has(day.id)) {
    return 'Bu gün Asil yönetim paneline gönderilmiş: kasada silinmez (panelde silinmesi ayrıca gelecek)';
  }
  const online = t
    .select({ id: O.id })
    .from(O)
    .where(and(eq(O.dayId, day.id), or(ne(O.source, 'pos'), eq(O.extPaid, true), isNotNull(O.platform))))
    .get();
  if (online) return 'Bu günde online ya da paket platformu siparişi var: müşterinin parası gerçek, gün silinmez';
  const P = schema.payments;
  const cross = t
    .select({ id: P.id })
    .from(P)
    .where(or(and(inArray(P.orderId, orderIds), ne(P.dayId, day.id)), and(eq(P.dayId, day.id), sql`${P.orderId} not in (select ${O.id} from ${O} where ${O.dayId} = ${day.id})`)))
    .get();
  if (cross) return 'Bu günün adisyonlarından biri başka bir günde ödenmiş (ya da başka günün adisyonu bu gün ödenmiş): gün silinmez';
  // Bu günün fişinden başka bir günde yazılmış iade belgesi (KP-17a; kafede tablo boş): belge numaralıdır, nakdi o günün
  // kasasından çıkmıştır; silinirse o günün beklenen nakdi geri ödenen kadar artar. Bu günde yazılmış iadeler günle gider
  if (baskaGundeIadeEdilenler(t, [day.id]).length) return 'Bu günün fişinden başka bir günde iade yapılmış (iade belgesi o günde kayıtlı): gün silinmez';
  const L = schema.customerLedger;
  const ledger = t
    .select({ id: L.id })
    .from(L)
    .where(or(eq(L.dayId, day.id), inArray(L.orderId, orderIds)))
    .get();
  if (ledger) return 'Bu günde açık hesap (veresiye) hareketi var: müşteri bakiyesi bozulmasın diye gün silinmez';
  return null;
}

/**
 * Gün silinince uygulanmış sayımın farkı yanlış kalır mı: panelden sayım uygulanmış ve bu günün satışlarının ya da iadelerinin
 * (`purgeDays`'in sildikleri) stok hareketi var. Kafede ve sayımsız mağazada hiçbir zaman
 */
function gunSayimiBozar(t: Tx | DB, dayId: string): boolean {
  if (!sayimUygulandi(t)) return false;
  const O = schema.orders;
  return siparisHareketiVar(t, t.select({ id: O.id }).from(O).where(eq(O.dayId, dayId))) || siparisHareketiVar(t, gunlerinIadeleri(t, [dayId]));
}

/** Silinemeyen günün hatası (409); silinebiliyorsa null */
export function gunSilmeReddi(check: DayDeleteCheck): HttpError | null {
  if (check.blockCode) return devirReddi(check.blockCode);
  return check.block ? conflict(ileti('hata.metin', { neden: check.block }), 'day_not_deletable') : null;
}

const countWhere = (t: Tx | DB, table: typeof schema.orders | typeof schema.payments | typeof schema.cashMovements, dayId: string) =>
  t.select({ n: sql<number>`count(*)` }).from(table).where(eq(table.dayId, dayId)).get()?.n ?? 0;

export function dayDeleteCheck(t: Tx | DB, dayId: string): DayDeleteCheck {
  const day = t.select().from(schema.businessDays).where(eq(schema.businessDays.id, dayId)).get();
  if (!day) throw new HttpError(404, 'Gün bulunamadı', 'not_found');
  const block = dayDeleteBlock(t, day);
  // Kalıcı nedenlerden sonra: gün onlarla zaten silinmez
  // Sayımı düzelterek silmek panele de yazılır: panel devri bilmeden gün silinmez
  const stok = block == null && gunSayimiBozar(t, day.id) ? stokDevirEngeli() : null;
  return {
    dayId: day.id,
    date: day.date,
    zNo: day.zNo,
    block: stok ? devirReddi(stok).message : block,
    ...(stok ? { blockCode: stok } : {}),
    orders: countWhere(t, schema.orders, day.id),
    payments: countWhere(t, schema.payments, day.id),
    cashMovements: countWhere(t, schema.cashMovements, day.id),
  };
}

/** Yalnız patron (kasadaki kişi; Uzaktan'ın patron kimliği değil) */
export function assertCanDeleteDay(user: AuthUser) {
  if (user.role !== 'patron' || user.id === 'uzaktan') throw new HttpError(403, ileti('hata.deneme.patronSiler'), 'patron_only');
}

export interface DayDeleteResult {
  date: string;
  zNo: number;
  backup: string;
  counts: PurgeCounts;
  /**
   * Yalnız sayım düzeltildiyse: adedi değişen ürün sayısı, rafta bir kez bakılması gereken ürünlerin ve düzeltmesi panele
   * yazılamayan ürünlerin (stok kasada doğru, panelin sayım raporunda eski fark kalır) adları
   */
  stok?: { degisen: number; kontrol: string[]; panelDisi: string[] };
}

/**
 * Gün silinince mağazanın stoğu (silmeyle aynı işlemde): düzeltilen sayım satırları panele `gun_silindi` olarak, yeni bakiyeler
 * stok özetiyle ve kasanın şimdiki kipiyle gider. Belgelerin deneme işareti değişmez: gün silmek belgeyi gerçek yapmaz
 */
function gunSilmeyiYaz(t: Tx, stok: YenidenKurma, now: number): DayDeleteResult['stok'] {
  const duzeldi = stok.duzeltilen + stok.eklenen > 0;
  if (duzeldi) {
    const b = stokDevirBaglami();
    if (!b) throw devirReddi('panel_eski');
    gecisiKuyrugaYaz(t, b, { neden: 'gun_silindi', belgeler: [], duzeltmeler: stok.duzeltmeler }, now);
  }
  stokOzetiYaz('belge', { t, now });
  const kontrol = stok.degisimler.filter((d) => d.rafaBak).map((d) => d.productId);
  if (!duzeldi && !kontrol.length) return undefined;
  return { degisen: new Set(stok.degisimler.filter((d) => d.once !== d.sonra).map((d) => d.productId)).size, kontrol: urunAdlari(t, kontrol), panelDisi: urunAdlari(t, stok.panelDisi) };
}

/**
 * Silme (tek işlem). `confirmDate`: patronun onay penceresine yazdığı tarih (YYYY-AA-GG); günün tarihiyle aynı değilse hiçbir
 * şey silinmez. Denetim işlemin içinde yeniden yapılır (yedek alınırken gün değişmiş olabilir). Yedek çağıran tarafından
 * önce alınmıştır
 */
export function deleteTrialDay(user: AuthUser, input: { dayId: string; confirmDate: string }, backup: string): DayDeleteResult {
  assertCanDeleteDay(user);
  const fx = new Effects();
  const sil = (t: Tx): DayDeleteResult => {
    const check = dayDeleteCheck(t, input.dayId);
    if (input.confirmDate !== check.date) throw new HttpError(422, ileti('hata.deneme.tarihAyniDegil'), 'confirm_mismatch');
    const ret = gunSilmeReddi(check);
    if (ret) throw ret;
    const day = t.select({ id: schema.businessDays.id, date: schema.businessDays.date, trainingDay: schema.businessDays.trainingDay }).from(schema.businessDays).where(eq(schema.businessDays.id, input.dayId)).get()!;
    const { counts, stok: kur } = purgeDays(t, [day], 0);
    if (kur) fx.emit({ topic: 'stock', kind: 'day.deleted', byUserId: user.id });
    const stok = kur ? gunSilmeyiYaz(t, kur, Date.now()) : undefined;
    fx.audit(t, {
      userId: user.id,
      action: 'day.delete',
      severity: 'alarm',
      message: `${user.name} deneme gününü sildi: Z ${check.zNo} (${dateTr(check.date)}): ${counts.orders} adisyon, ${counts.payments} ödeme, ${counts.cashMovements} kasa hareketi${iadeSayisi(counts)}; yedek ${backup}`,
      data: { dayId: check.dayId, date: check.date, zNo: check.zNo, counts, backup, ...(korunacakStok(t) ? { stokDuzeltildi: true } : {}), ...(stok ? { stok } : {}) },
    });
    return { date: check.date, zNo: check.zNo, backup, counts, ...(stok ? { stok } : {}) };
  };
  let result: DayDeleteResult;
  try {
    result = tx(sil);
  } catch (e) {
    throw korunacakStok(db) ? silmeHatasi(e, 'POST', '/api/cash/days/:id/delete') : e;
  }
  for (const topic of ['orders', 'tables', 'cash', 'sync'] as const) fx.emit({ topic, kind: 'day.deleted', byUserId: user.id });
  fx.flush();
  return result;
}
