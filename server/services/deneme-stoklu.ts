import { createHash } from 'node:crypto';
import { and, eq, inArray, isNotNull, like, ne, or, sql } from 'drizzle-orm';
import type { DenemeGunleriDTO, DenemeStokOnizlemeDTO, DenemeStokSatiriDTO, DenemeStokSayilariDTO } from '@shared/types';
import { type DB, db, schema, type Tx, tx } from '../db/client';
import { type AuthUser, REMOTE_USER_ID, uzaktanSahip } from '../lib/auth';
import { Effects } from '../lib/effects';
import { conflict, HttpError, ileti } from '../lib/http';
import { ayarOnbelleginiBirak, getSettings, trainingMode } from '../lib/settings';
import { markRemovedDays } from '../sync/cloud-reports';
import { denemeBitisineHazirla, stokDevirBaglami, stokDevirEngeli, stokOzetiYaz } from '../sync/stok-belgesi';
import { degisimTablosunuSil } from './degisim';
import { acilisNotu, type DenemeCounts, devirReddi, finalizeDays, finalizeLive, type FinishInput, type FinishResult, gercegeGec, gunDurumu, purgeNotAllowed, realDayCount, silmeHatasi, uzaktanKosulu, yeniPiniDenetle } from './deneme';
import { iadeTablolariniSil } from './iade';
import { getOpenDay } from './orders';
import { korunacakStok, stokAcik, stokDefterSirasiniDaralt } from './stok';
import { gecisiKuyrugaYaz } from './stok-devir';
import { sayimlariYenidenKur, urunAdlari, type YenidenKurma } from './stok-yeniden-kur';

/**
 * Mağazanın denemesini stoğu ve sayımları koruyarak bitirme (docs/03-ENTEGRASYON.md §4.3 "Stoğu koruyarak"). Yalnız deneme
 * satışları silinir; sayım, mal kabul, stok çıkışı, depo transferi, ürünler, müşteriler, adresler ve rezervasyonlar kalır.
 *
 * - **Hangi kasada:** korunacak stoğu olan (`korunacakStok`). Kafede ve stoğu kapalı mağazada bugünkü "Denemeyi bitir".
 * - **Silinen:** adisyon, ödeme, fiş, iade, değişim, kasa hareketi, vardiya sayımı, iş günü ve Z; onların stok hareketleri,
 *   müşteri borcu ve denetim satırları; müşterinin damgası, ziyareti ve harcaması sıfırlanır.
 * - **Sayımlar:** farkları deneme satışları hiç olmamış gibi yeniden yazılır (server/services/stok-yeniden-kur.ts).
 * - **Belgeler gerçek olur:** `egitim` kalkar, panele devir mesajı ve yeni stok özeti aynı işlemde giden kutusuna yazılır.
 * - **Önce ret:** stok kapalı, panel devri bilmiyor, sayım ayrıntısı eksik, sayılar önizlemeden beri değişmiş ya da
 *   karar verilemeyen ürünler görülmemişse hiçbir şey silinmez. Hepsi yedekten önce ve silmenin işleminde yeniden bakılır.
 * - **Önizleme** aynı işlevin geri alınan hâlidir: gösterilen sayı ile olan sayı ayrılamaz.
 */

export interface StokluBitirmeGirdisi extends FinishInput {
  /** Önizlemenin parmak izi */
  parmak?: string;
  /** "Listeyi gördüm": karar verilemeyen ürün varken şart */
  gordum?: boolean;
  /** Yalnız AsilPOS Uzaktan'ın iç uçları verir (server/services/deneme-uzaktan.ts): işlemi yapan kasadaki patron değildir */
  uzaktan?: true;
  /** Yalnız uzaktan yolda: komutun kimliği ve yedeğin bulut kopyası, bitirmenin denetim satırına (aynı işlemde) yazılır */
  kayit?: UzaktanKayit;
}

/** Uzaktan bitirmenin izi: sonucu yazılamadan kapanan kasa komutu bundan tanır (deneme-uzaktan.ts `bitirilenSonuc`) */
export interface UzaktanKayit {
  komut: string;
  bulut: 'gitti' | 'gitmedi' | 'yok';
}

export interface StokluBitirmeSonucu extends FinishResult {
  /** Kalan ve silinen kayıtlar; zaten bitmişse yok */
  stok?: DenemeStokSayilariDTO & { degisen: number; kontrol: string[]; panelDisi: string[] };
}

/** Hata kaydındaki yer */
const YOL = '/api/admin/deneme/bitir-stoklu';

const sayilarDegisti = () => conflict(ileti('hata.sayilar_degisti'), 'sayilar_degisti');

/** Bitirilebilir mi: patron (kasadaki; Uzaktan'ın sahibi yalnız kendi ucundan), korunacak stok, belgelerin engeli, açık gün. Yarım kalmış geçişse `finalize` */
function kosul(t: Tx | DB, user: AuthUser, input: Pick<StokluBitirmeGirdisi, 'uzaktan' | 'purgeReal'>): { finalize: boolean } {
  if (input.uzaktan ? !uzaktanSahip(user) : user.role !== 'patron' || user.id === REMOTE_USER_ID) throw new HttpError(403, ileti('hata.deneme.patronBitirir'), 'patron_only');
  if (!korunacakStok(t)) throw conflict(ileti('hata.stok_yok'), 'stok_yok');
  // Açık günden önce: boşuna gün sonu aldırılmaz. Belgesi olmayan mağazada panelin bilmesi gereken bir devir yoktur
  const engel = say(t, schema.stockDocsApplied) ? stokDevirEngeli() : null;
  if (engel) throw devirReddi(engel);
  // Uzaktan'ın sahibi gün sonunu aynı sayfadaki karttan alır
  if (getOpenDay(t)) throw conflict(ileti(input.uzaktan ? 'hata.day_open.deneme' : 'hata.deneme.acikGun'), 'day_open');
  if (input.uzaktan) uzaktanKosulu(t, input.purgeReal === true);
  return { finalize: realDayCount(t) > 0 };
}

export const say = (t: Tx | DB, tablo: Parameters<ReturnType<Tx['select']>['from']>[0]) => t.select({ n: sql<number>`count(*)` }).from(tablo).get()?.n ?? 0;

/**
 * Bitirmeden önceki hâlin, sonucunu belirleyen her şeyle özeti: silinecek günler ve sayılar, stok defteri, belgeler, bakiyeler, müşteriler
 * ve ürünlerin stokla ilgili alanları. Pencereye verilen parmak izi buna yazılan sayıları da katar (`izliBitir`, `temizIzi`):
 * önizleme ile bitirme arasında biri değişirse bitirme reddedilir
 */
export function parmakIzi(t: Tx, purgeReal: boolean): string {
  const s = schema;
  const fd = finalizeDays(t);
  const P = s.products;
  const izler = [
    [purgeReal, fd.trial.map((d) => d.id), fd.earlyReal?.map((d) => d.id) ?? null],
    [s.orders, s.orderItems, s.payments, s.returns, s.exchanges, s.cashMovements, s.shiftCounts, s.customerLedger, s.customers].map((x) => say(t, x)),
    t.select({ id: s.businessDays.id, date: s.businessDays.date, closedAt: s.businessDays.closedAt, trainingDay: s.businessDays.trainingDay }).from(s.businessDays).orderBy(s.businessDays.id).all(),
    t.select().from(s.stockMoves).orderBy(s.stockMoves.id).all(),
    t.select({ id: s.stockDocsApplied.panelDocId, isaret: s.stockDocsApplied.isaret, at: s.stockDocsApplied.appliedAt, egitim: s.stockDocsApplied.egitim, sira: s.stockDocsApplied.sira, detail: s.stockDocsApplied.detail }).from(s.stockDocsApplied).orderBy(s.stockDocsApplied.panelDocId).all(),
    t.select({ id: s.stockBalances.productId, qty: s.stockBalances.qty }).from(s.stockBalances).orderBy(s.stockBalances.productId).all(),
    t.select({ id: s.stockLocationBalances.productId, yer: s.stockLocationBalances.locationId, qty: s.stockLocationBalances.qty }).from(s.stockLocationBalances).orderBy(s.stockLocationBalances.productId, s.stockLocationBalances.locationId).all(),
    t.select({ id: P.id, hidden: P.hidden, isService: P.isService, saleUnit: P.saleUnit, extSource: P.extSource, extId: P.extId }).from(P).orderBy(P.id).all(),
  ];
  return izle(izler);
}

/** Satır satır özetlenir: defter uzun olabilir */
export function izle(izler: readonly unknown[]): string {
  const h = createHash('sha256');
  for (const x of izler) h.update(`${JSON.stringify(x)}\n`);
  return h.digest('hex').slice(0, 32);
}

/**
 * Bir satışa, ödemeye, iadeye, kasa hareketine ya da güne ait denetim satırları. Kalan: ürün, personel, ayar, stok belgesi ve
 * silinen deneme günlerinin kaydı (`day.delete`)
 */
function denemeDenetiminiSil(t: Tx): number {
  const A = schema.auditLog;
  const kosul = or(
    isNotNull(A.orderId),
    inArray(A.entity, ['order', 'order_item', 'payment', 'return', 'exchange', 'fiscal_receipt', 'cash_movement', 'shift_count', 'day']),
    ...['order.%', 'item.%', 'payment.%', 'cash.%', 'day.%', 'customer.collect%'].map((x) => like(A.action, x)),
    inArray(A.action, ['iade.yap', 'iade.sure_disi', 'iade.hijyen', 'degisim.yap']),
  );
  return t.delete(A).where(and(kosul, ne(A.action, 'day.delete'))).run().changes;
}

/**
 * Müşteriler kalır. Silinen satışa, ödemeye ya da güne bağlı borç satırları silinir, bakiye kalan satırların toplamıdır;
 * damga, ziyaret, harcama ve son ziyaret denemenindir, sıfırlanır
 */
function musterileriSifirla(t: Tx): number {
  const L = schema.customerLedger;
  const C = schema.customers;
  const n = t
    .delete(L)
    .where(or(inArray(L.orderId, t.select({ id: schema.orders.id }).from(schema.orders)), inArray(L.paymentId, t.select({ id: schema.payments.id }).from(schema.payments)), inArray(L.dayId, t.select({ id: schema.businessDays.id }).from(schema.businessDays))))
    .run().changes;
  t.update(C)
    .set({ balance: sql`coalesce((select sum(${L.amount}) from ${L} where ${L.customerId} = ${C}.id), 0)`, stamps: 0, totalSpent: 0, visits: 0, lastVisitAt: null })
    .run();
  return n;
}

/** Bütün deneme satışları ve onlara bağlı kayıtlar; stok hareketleri çağırandan önce silinmiştir */
function satislariSil(t: Tx): { deleted: DenemeCounts; iade: number; remoteDays: number } {
  const s = schema;
  const sil = (tablo: Parameters<Tx['delete']>[0]) => t.delete(tablo).run().changes;
  const removedDates = [...new Set(t.select({ date: s.businessDays.date }).from(s.businessDays).all().map((d) => d.date))];
  musterileriSifirla(t);
  // Önce bağlı kayıtlar, sonra adisyon ve gün (yabancı anahtar sırası; bekleyen satış adisyonla gider)
  degisimTablosunuSil(t);
  const iade = say(t, s.returns);
  iadeTablolariniSil(t);
  const fiscalReceipts = sil(s.fiscalReceipts);
  const platformOrders = sil(s.platformOrders);
  sil(s.roomSessions);
  const payments = sil(s.payments);
  sil(s.orderItems);
  const orders = sil(s.orders);
  const cashMovements = sil(s.cashMovements);
  sil(s.shiftCounts);
  const days = sil(s.businessDays);
  const audit = denemeDenetiminiSil(t);
  // Siparişlerin sırası yeniden 1'den verilir: defterin başındaki sıra da iner
  stokDefterSirasiniDaralt(t);
  markRemovedDays(t, removedDates);
  // Eğitim günlerinin panele gitmeyecek kayıtları; stok bildirimleri ayrı hedeflerdedir, kalır
  t.delete(s.outbox).where(eq(s.outbox.target, 'lafmaliyet')).run();
  t.delete(s.syncState).where(or(like(s.syncState.key, 'okc.%'), like(s.syncState.key, 'pavo.eod.%'), eq(s.syncState.key, 'lafmaliyet.push'))).run();
  return { deleted: { orders, payments, days, cashMovements, reservations: 0, customers: 0, platformOrders, fiscalReceipts, audit, stockProducts: 0, stockMovements: 0 }, iade, remoteDays: removedDates.length };
}

/** Kasadaki stok belgeleri, eldeki adetler ve müşteriler */
export function kalanlar(t: Tx): DenemeStokSayilariDTO['kalan'] {
  const D = schema.stockDocsApplied;
  const tur = new Map(t.select({ kind: D.kind, n: sql<number>`count(*)` }).from(D).groupBy(D.kind).all().map((r) => [r.kind, r.n]));
  const B = schema.stockBalances;
  const stok = t.select({ urun: sql<number>`count(*)`, adet: sql<number>`coalesce(sum(${B.qty}), 0)` }).from(B).where(ne(B.qty, 0)).get()!;
  return { sayim: tur.get('sayim') ?? 0, malKabul: tur.get('mal_kabul') ?? 0, cikis: tur.get('cikis') ?? 0, transfer: tur.get('transfer') ?? 0, urun: stok.urun, adet: stok.adet, musteri: say(t, schema.customers) };
}

const degisenler = (kur: YenidenKurma) => new Set(kur.degisimler.filter((d) => d.once !== d.sonra).map((d) => d.productId)).size;
const listeGorulmeli = (kur: YenidenKurma) => kur.degisimler.some((d) => d.belirsiz);

/** Müşterinin satışlara bağlı alanları: bitirme önce ve sonra karşılaştırılır */
const musteriIzleri = (t: Tx) => {
  const C = schema.customers;
  const l = t.select({ id: C.id, balance: C.balance, stamps: C.stamps, totalSpent: C.totalSpent, visits: C.visits, lastVisitAt: C.lastVisitAt }).from(C).all();
  return new Map(l.map(({ id, ...x }) => [id, JSON.stringify(x)]));
};

/** Bitirmenin kendisi, çağıranın işleminde: önizleme de bunu çalıştırır ve geri alır */
function bitir(t: Tx, user: AuthUser, input: StokluBitirmeGirdisi, backup: string, fx: Effects): { sonuc: StokluBitirmeSonucu; kur: YenidenKurma; ek: DenemeStokOnizlemeDTO['ek']; gunler: DenemeGunleriDTO } {
  const { finalize } = kosul(t, user, input);
  const gunler = gunDurumu(t);
  const musteriler = musteriIzleri(t);
  // Deneme kipi bitirmeden önce kapandıysa panelde bu kasanın gerçek özeti olabilir (ayarlar aşağıda değişir)
  const gercekOzetli = finalize || !trainingMode();
  const now = Date.now();
  const D = schema.stockDocsApplied;
  const belgeler = t.select({ id: D.panelDocId, egitim: D.egitim }).from(D).all();
  const devir = belgeler.length ? stokDevirBaglami() : null;
  if (belgeler.length && !devir) throw devirReddi('panel_eski');

  let sonuc: StokluBitirmeSonucu;
  let kur: YenidenKurma;
  let silinen: DenemeStokSayilariDTO['silinen'];
  let remoteDays: number;
  if (finalize) {
    const r = finalizeLive(t, user, input, backup, fx, true);
    // Silinen günlerin stok hareketi yoksa da karar verilemeyen ürünler aranır
    kur = r.stok ?? sayimlariYenidenKur(t, [], now, true)!;
    const p = r.sonuc.purged;
    silinen = { satis: p.orders, odeme: p.payments, iade: p.returns ?? 0, gun: p.days, kasaHareketi: p.cashMovements };
    sonuc = r.sonuc;
    remoteDays = r.remoteDays;
  } else {
    // Sayımlar en önce: iadenin hangi satıştan olduğu satışlar dururken okunur
    kur = sayimlariYenidenKur(t, 'hepsi', now)!;
    const r = satislariSil(t);
    const { ilk, closedUsers } = gercegeGec(t, user, input, fx);
    const d = r.deleted;
    silinen = { satis: d.orders, odeme: d.payments, iade: r.iade, gun: d.days, kasaHareketi: d.cashMovements };
    sonuc = { already: false, backup, deleted: { ...d, stockMovements: kur.silinenHareket }, closedUsers, ...(ilk ? { ilkPersonel: ilk } : {}) };
    remoteDays = r.remoteDays;
  }

  // Belgeler gerçek stoktur; panele devir ve özet aynı işlemde yazılır (ayarlar yukarıda gerçek kullanıma döndü)
  t.update(D).set({ egitim: false }).run();
  if (stokAcik(t)) denemeBitisineHazirla(t, now);
  if (devir) {
    gecisiKuyrugaYaz(t, devir, { neden: 'deneme_bitti', belgeler: belgeler.filter((b) => b.egitim).map((b) => b.id), duzeltmeler: kur.duzeltmeler }, now);
    if (!stokOzetiYaz('belge', { t, now })) throw devirReddi('panel_eski');
  } else {
    // `deneme_bitti` panelde yalnız deneme özetini siler; gerçek özet, kalan günlerin bakiyeleriyle yenilenir
    stokOzetiYaz(gercekOzetli ? 'belge' : 'deneme_bitti', { t, now });
  }

  const kalan = kalanlar(t);
  const silinenler = sonuc.deleted ?? sonuc.purged;
  const ek = {
    musteri: [...musteriIzleri(t)].filter(([id, iz]) => musteriler.get(id) !== iz).length,
    denetim: sonuc.deleted?.audit ?? 0,
    fis: silinenler?.fiscalReceipts ?? 0,
    platform: silinenler?.platformOrders ?? 0,
    rezervasyon: say(t, schema.reservations),
  };
  const kontrol = urunAdlari(t, kur.degisimler.filter((d) => d.rafaBak).map((d) => d.productId));
  sonuc.stok = { kalan, silinen, degisen: degisenler(kur), kontrol, panelDisi: urunAdlari(t, kur.panelDisi) };
  const { closedUsers } = sonuc;
  fx.audit(t, {
    userId: user.id,
    action: 'deneme.bitir',
    severity: 'uyari',
    ...(input.kayit ? { entity: 'kontrol', entityId: input.kayit.komut } : {}),
    message: `${user.name} denemeyi stoğu koruyarak bitirdi, gerçek kullanım başladı: ${silinen.satis} deneme satışı, ${silinen.odeme} ödeme, ${silinen.iade} iade, ${silinen.gun} gün silindi; ${kalan.sayim} sayım, ${kalan.malKabul} mal kabul, ${kalan.cikis} stok çıkışı, ${kalan.transfer} depo transferi kaldı, ${sonuc.stok.degisen} ürünün adedi değişti; yedek ${backup}${closedUsers.length ? `. Örnek PIN'iyle kalan hesaplar kapatıldı: ${closedUsers.join(', ')}` : ''}${acilisNotu()}`,
    data: {
      ...(finalize ? { finalize: true, purged: sonuc.purged, realDaysLeft: realDayCount(t) } : { deleted: sonuc.deleted }),
      stokDuzeltildi: true,
      stok: { kalan, silinen, hareket: kur.silinenHareket, duzeltilen: kur.duzeltilen, eklenen: kur.eklenen, degisen: sonuc.stok.degisen, kontrol, panelDisi: sonuc.stok.panelDisi },
      backup,
      closedUsers,
      remoteDays,
      ...(input.kayit ? { bulut: input.kayit.bulut } : {}),
    },
  });
  return { sonuc, kur, ek, gunler };
}

/** Bitirme ve parmak izi: önceki hâl ile pencerede yazan bütün sayılar */
function izliBitir(...[t, user, input, backup, fx]: Parameters<typeof bitir>): { parmak: string } & ReturnType<typeof bitir> {
  const onceki = parmakIzi(t, input.purgeReal === true);
  const r = bitir(t, user, input, backup, fx);
  const { kalan, silinen, degisen } = r.sonuc.stok!;
  // Uzaktan'ın kartında yazan her şey ize girer: kapanacak hesaplar (arada PIN değişebilir), ürün satırları ve panele
  // yazılamayanlar. Önizleme yeniden başlatmadan sonra da durur: güncellenen kasa başka hesaplarsa sahip yenisini görür
  return { parmak: izle([onceki, kalan, silinen, degisen, r.ek, r.gunler, ...(input.uzaktan ? [r.sonuc.closedUsers, r.kur.degisimler, r.kur.panelDisi] : [])]), ...r };
}

/** Geri alınan işlemin sonucu: yalnız bu dosya fırlatır ve yakalar */
class GeriAl extends Error {}

/** `fn`'i işlemde çalıştırır ve her durumda geri alır; işlemin ayarlardan önbelleğe düşen değerleri de bırakılır */
function geriAlinan<T>(fn: (t: Tx) => T): T {
  let sonuc: { deger: T } | null = null;
  try {
    tx((t) => {
      sonuc = { deger: fn(t) };
      throw new GeriAl();
    });
  } catch (e) {
    if (!(e instanceof GeriAl)) throw silmeHatasi(e, 'GET', YOL);
  } finally {
    ayarOnbelleginiBirak();
  }
  return sonuc!.deger;
}

function provaEt(user: AuthUser, { purgeReal = false, uzaktan }: Pick<StokluBitirmeGirdisi, 'uzaktan' | 'purgeReal'>): ReturnType<typeof izliBitir> {
  return geriAlinan((t) => {
    // Patronun PIN'i önizlemede sorulmaz: PIN'in denetimi bitirmenindir (`yeniPiniDenetle`)
    return izliBitir(t, user, { purgeReal, ...(uzaktan ? { uzaktan } : { newPin: ONIZLEME_PIN }) }, '', new Effects());
  });
}
/** Önizlemede patronun yeni PIN'inin yerine: hiçbir hesaba yazılmaz (işlem geri alınır), biçimi de PIN değildir */
const ONIZLEME_PIN = 'onizleme';

/** Bitirilirse ne kalır, ne silinir, hangi ürünün adedi kaç olur; hiçbir şey yazmaz */
export function denemeStokOnizlemesi(user: AuthUser, purgeReal: boolean): DenemeStokOnizlemeDTO {
  return onizleme(user, { purgeReal }).dto;
}

/** Önizleme ve kapanacak hesapların adları (Uzaktan'ın kartı ikisini de yazar) */
export function onizleme(user: AuthUser, secenek: Pick<StokluBitirmeGirdisi, 'uzaktan' | 'purgeReal'>): { dto: DenemeStokOnizlemeDTO; kapanan: string[] } {
  if (getSettings().liveSince != null) throw conflict(ileti('hata.deneme.zatenBasladi'), 'already_live');
  kosul(db, user, secenek);
  if (secenek.purgeReal && !finalizeDays(db).earlyReal) throw purgeNotAllowed();
  const { parmak, sonuc, kur, ek, gunler } = provaEt(user, secenek);
  const P = schema.products;
  const urunler = new Map(db.select({ id: P.id, name: P.name, barcode: P.barcode, sku: P.sku }).from(P).all().map((p) => [p.id, p]));
  const depolar = new Map(db.select({ id: schema.stockLocations.id, name: schema.stockLocations.name }).from(schema.stockLocations).all().map((d) => [d.id, d.name]));
  const onem = (d: DenemeStokSatiriDTO) => (d.belirsiz ? 0 : d.rafaBak ? 1 : 2);
  const liste = kur.degisimler
    .map((d): DenemeStokSatiriDTO => {
      const p = urunler.get(d.productId);
      return {
        productId: d.productId,
        name: p?.name ?? d.productId,
        barcode: p?.barcode ?? null,
        sku: p?.sku ?? null,
        depo: d.yer === null ? null : { id: d.yer, name: depolar.get(d.yer) ?? `#${d.yer}` },
        once: d.once,
        sonra: d.sonra,
        neden: d.neden,
        belirsiz: d.belirsiz,
        rafaBak: d.rafaBak,
      };
    })
    .sort((a, b) => onem(a) - onem(b) || a.name.localeCompare(b.name) || (a.depo?.id ?? 0) - (b.depo?.id ?? 0));
  const { kalan, silinen, degisen, panelDisi } = sonuc.stok!;
  return { dto: { parmak, kalan, silinen, degisen, liste, listeGorulmeli: listeGorulmeli(kur), panelDisi, ek, gunler }, kapanan: sonuc.closedUsers };
}

/** Yedekten önce bütün retler; `already` dönerse gerçek kullanım zaten başlamıştır ve hiçbir şey yapılmaz */
export function stokluBitirmeDenetimi(user: AuthUser, input: StokluBitirmeGirdisi): { already: boolean } {
  if (getSettings().liveSince != null) return { already: true };
  kosul(db, user, input);
  yeniPiniDenetle(user, input);
  if (input.purgeReal && !finalizeDays(db).earlyReal) throw purgeNotAllowed();
  const { parmak, kur } = provaEt(user, input);
  if (parmak !== input.parmak) throw sayilarDegisti();
  if (listeGorulmeli(kur) && !input.gordum) throw conflict(ileti('hata.liste_gorulmedi'), 'liste_gorulmedi');
  return { already: false };
}

/**
 * Denemeyi bitirir (tek işlem). Doğrulanmış yedek çağıran tarafından önce alınmıştır. Retler ve parmak izi burada yeniden
 * bakılır: yedek alınırken belge uygulanmış ya da ikinci pencere bitirmiş olabilir. Herhangi bir adım ya da yazdıktan
 * sonraki denetim tutmazsa bütün veritabanı eskisi gibi kalır
 */
export function denemeyiStokluBitir(user: AuthUser, input: StokluBitirmeGirdisi, backup: string): StokluBitirmeSonucu {
  const fx = new Effects();
  let sonuc: StokluBitirmeSonucu;
  try {
    sonuc = tx((t): StokluBitirmeSonucu => {
      if (getSettings().liveSince != null) return { already: true, backup: null, deleted: null, closedUsers: [] };
      kosul(t, user, input);
      const r = izliBitir(t, user, input, backup, fx);
      if (r.parmak !== input.parmak) throw sayilarDegisti();
      if (listeGorulmeli(r.kur) && !input.gordum) throw conflict(ileti('hata.liste_gorulmedi'), 'liste_gorulmedi');
      return r.sonuc;
    });
  } catch (e) {
    // Geri alınan işlemin ayarları önbellekte kalmaz
    ayarOnbelleginiBirak();
    throw silmeHatasi(e, 'POST', YOL);
  }
  if (!sonuc.already) {
    for (const topic of ['orders', 'tables', 'kitchen', 'cash', 'settings', 'users', 'reservations', 'customers', 'delivery', 'okc', 'stock', 'sync'] as const) fx.emit({ topic, kind: 'deneme.bitti', byUserId: user.id });
  }
  fx.flush();
  return sonuc;
}
