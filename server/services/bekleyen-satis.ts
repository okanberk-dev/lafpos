import { and, asc, eq, inArray, like, lt, sql } from 'drizzle-orm';
import { tl } from '@shared/money';
import type { BekleyenSatisDTO, GeriCagirmaDTO } from '@shared/types';
import { type DB, schema, type Tx } from '../db/client';
import { type Actor, needDirect } from '../lib/auth';
import type { Effects } from '../lib/effects';
import { HttpError, ileti, notFound } from '../lib/http';
import { kasadaEkAcik } from '../lib/profil-kapisi';
import { orderItems, orderPayments, userNameMap } from './dto';
import { assertNoPendingDevice, cancelOrder, getOpenDay, isEmptyOrder } from './orders';

/**
 * Mağazada satışı bekletme ve geri çağırma (KP-15b; docs/09-KENYA-PERAKENDE.md §4). Bekletilen satış sunucuda açık durur,
 * yalnız `parked_sales`'te satırı vardır: bütün kasalar aynı listeyi görür, hangisi geri çağırırsa satış onundur. Para,
 * vergi, stok ve gün sonu değişmez: satış açık olduğu için gün sonunu tutar, kapanışta ya da iptalde bugünkü yolla kapanır.
 * Uçlar `magazaSatis` ekinin arkasındadır (kafede 403, hiçbir yazma yok; server/routes/pos.ts).
 */

type OrderRow = typeof schema.orders.$inferSelect;

/** Bekletilen satışa verilen kısa adın sınırı */
export const BEKLEYEN_AD_EN_COK = 40;

function satis(t: Tx | DB, id: string): OrderRow {
  const o = t.select().from(schema.orders).where(eq(schema.orders.id, id)).get();
  if (!o) throw notFound('Satış');
  return o;
}

const bekliyor = (t: Tx | DB, id: string) => !!t.select({ id: schema.parkedSales.orderId }).from(schema.parkedSales).where(eq(schema.parkedSales.orderId, id)).get();

/**
 * Bekleyen satışa ürün eklenmez, satırın adedi artmaz ve ödeme alınmaz (409 `bekleyen_satis`): satış önce geri çağrılır
 * ("Satışa devam et"). Ekran da engeller; bu, öbür yollar (ikinci kasa, eski sekme, kasa asistanı) için sunucunun kilidi.
 * Sipariş servisleri (server/services/orders.ts `addItems`, `increaseItemQty`, `addPayment`) ve yazarkasaya gönderim
 * (server/okc/service.ts `sendOrderToDevice`; cihazdan gelen sonuç reddedilmez) çağırır; kalem iadesinin kalanı yeniden
 * yazması yeni ödeme değildir, çağırmaz. Kafede (ek kapalı) elle kalmış satır da hiçbir şeyi engellemez; satırı olmayan
 * satışta profil okunmaz
 */
export function bekleyenSatisaYazilmaz(t: Tx | DB, id: string): void {
  if (bekliyor(t, id) && kasadaEkAcik('magazaSatis', t)) {
    throw new HttpError(409, 'Bu satış bekliyor: ürün eklemek ya da ödeme almak için önce “Satışa devam et”e basın', 'bekleyen_satis');
  }
}

/**
 * Bekleyen satışın müşterisi değişmez (KS15; 409 `bekleyen_satis`): satış ekranı onu salt okunur gösterir, müşteri seçimi
 * yalnız ekrandaki satışta. Öbür yollar (eski sekme, ikinci kasa) için sunucunun kilidi; kafede (ek kapalı) bir şey yapmaz
 */
export function bekleyenSatisinMusterisiDegismez(t: Tx | DB, id: string): void {
  if (bekliyor(t, id) && kasadaEkAcik('magazaSatis', t)) throw new HttpError(409, ileti('hata.bekleyen_satis.musteri'), 'bekleyen_satis');
}

function olay(fx: Effects, o: Pick<OrderRow, 'id'>, userId: string, kind: 'order.parked' | 'order.recalled') {
  fx.emit({ topic: 'orders', kind, orderId: o.id, byUserId: userId });
}

/** Alınmış (geri verilmemiş) ödemesi olan satış bekletilmez: kasada parası, rafta malı olan satış unutulmasın */
const odemesiVar = (t: Tx | DB, id: string) => orderPayments(t, id).some((p) => !p.refundedAt);

const ODEME_VAR = 'Ödemesi alınmış satış bekletilmez: önce satışı bitirin ya da ödemeyi iptal edin';

/** Koşullar denetlenip satır yazılır. `geriCagrilan`: geri çağırma ekrandaki satışı kendiliğinden bekletti (denetim iletisi) */
function beklet(t: Tx, actor: Actor, fx: Effects, o: OrderRow, label: string | null, geriCagrilan?: OrderRow): void {
  if (o.status !== 'acik') throw new HttpError(409, 'Satış kapanmış, bekletilmez', 'beklet_kapali');
  if (o.type !== 'tezgah' || o.source !== 'pos') throw new HttpError(409, 'Yalnız kasada açılan satış bekletilir', 'beklet_tur');
  if (odemesiVar(t, o.id)) throw new HttpError(409, ODEME_VAR, 'beklet_odeme');
  if (!orderItems(t, o.id).some((i) => !i.voided)) throw new HttpError(409, 'Satışta ürün yok, bekletilecek bir şey yok', 'beklet_bos');
  assertNoPendingDevice(t, o.id);
  t.insert(schema.parkedSales).values({ orderId: o.id, parkedAt: Date.now(), parkedBy: actor.user.id, label }).run();
  fx.audit(t, {
    userId: actor.user.id,
    action: 'order.park',
    orderId: o.id,
    amount: o.total,
    // Kısa ad kayda yazılmaz: müşterinin adı olabilir
    message: `${actor.user.name} #${o.no} satışı bekletti (${tl(o.total)}${geriCagrilan ? `; #${geriCagrilan.no} geri çağrılırken` : ''})`,
  });
  olay(fx, o, actor.user.id, 'order.parked');
}

/** Ekrandaki satışı bekletir. Zaten bekleyen satışta hiçbir şey yazılmaz (yanıtı kaybolan istek yeniden gelebilir) */
export function satisiBeklet(t: Tx, actor: Actor, fx: Effects, id: string, ad?: string | null): void {
  needDirect(actor, 'siparis.al');
  const o = satis(t, id);
  if (o.status === 'acik' && bekliyor(t, id)) return;
  // Kapanıp yeniden açılmış satışın eski satırı (uçların dışından kalan) yenisine yer açar
  t.delete(schema.parkedSales).where(eq(schema.parkedSales.orderId, id)).run();
  beklet(t, actor, fx, o, ad?.trim().slice(0, BEKLEYEN_AD_EN_COK) || null);
}

/**
 * Geri çağırmanın istek kimliği (istemcinin, `newBatchId`): yanıtı yolda kaybolan istek aynı kimlikle yinelenince ilk sonucu
 * yeniden alır, hiçbir şey yazılmaz. Yoksa satır silinmiş olduğu için 409 `bekleyen_alindi` alırdı ("başka kasada"), satış
 * ise ne listede ne ekranda kalırdı. Kayıt `sync_state`'te 24 saat durur (kalem gönderiminin `gonderim:` kaydı gibi)
 */
const ISTEK = 'geri-cagir:';
interface IstekKaydi {
  orderId: string;
  userId: string;
  ekrandaki: GeriCagirmaDTO['ekrandaki'];
}

function oncekiIstek(t: Tx, istek: string, id: string, userId: string): IstekKaydi | null {
  const v = t.select({ value: schema.syncState.value }).from(schema.syncState).where(eq(schema.syncState.key, ISTEK + istek)).get()?.value as IstekKaydi | undefined;
  return v && v.orderId === id && v.userId === userId ? v : null;
}

function istegiYaz(t: Tx, istek: string, kayit: IstekKaydi): void {
  const now = Date.now();
  t.insert(schema.syncState)
    .values({ key: ISTEK + istek, value: kayit, updatedAt: now })
    .onConflictDoUpdate({ target: schema.syncState.key, set: { value: kayit, updatedAt: now } })
    .run();
  t.delete(schema.syncState)
    .where(and(like(schema.syncState.key, `${ISTEK}%`), lt(schema.syncState.updatedAt, now - 24 * 3600_000)))
    .run();
}

/**
 * Bekleyen satışı geri çağırır. Satır silinebildiyse satış çağıran kasanındır; ikinci kasa 409 alır. Aynı işlemde
 * `ekrandaki` satış (çağıran ekranın açık satışı) da yerine konur:
 *
 * - içinde ürün varsa bekletilir (`bekletildi`); bekletilemiyorsa (ödemesi alınmış) geri çağırma da yapılmaz,
 * - hiç dokunulmamışsa açık kalır (`bos`): çağıran cihazın taslağıysa sıradaki "Yeni satış" onu yeniden kullanır
 *   (`createOrder` `reuse`), başka kasanın taslağıysa onun taslağı olarak kalır,
 * - ürünü kalmamış ya da başkasının açtığı boş satış kapanır (`kapandi`); sahipsiz açık satış kalmaz.
 *
 * `istek` verilirse aynı kişinin aynı kimlikle yinelenen isteği ilk sonucu alır (yukarıda `ISTEK`).
 */
export function satisiGeriCagir(t: Tx, actor: Actor, fx: Effects, id: string, ekrandaki?: string | null, istek?: string | null): GeriCagirmaDTO['ekrandaki'] {
  needDirect(actor, 'siparis.al');
  const o = satis(t, id);
  const onceki = istek ? oncekiIstek(t, istek, id, actor.user.id) : null;
  if (onceki) return onceki.ekrandaki;
  if (o.status !== 'acik') throw new HttpError(409, 'Bu satış bu arada kapanmış ya da iptal edilmiş', 'bekleyen_kapandi');
  const silinen = t.delete(schema.parkedSales).where(eq(schema.parkedSales.orderId, id)).returning({ id: schema.parkedSales.orderId }).all();
  if (!silinen.length) throw new HttpError(409, 'Bu satış artık beklemiyor: başka bir kasada geri çağrıldı', 'bekleyen_alindi');
  fx.audit(t, { userId: actor.user.id, action: 'order.recall', orderId: o.id, amount: o.total, message: `${actor.user.name} bekleyen #${o.no} satışı geri çağırdı (${tl(o.total)})` });
  olay(fx, o, actor.user.id, 'order.recalled');
  const sonuc = ekrandakiniKoy(t, actor, fx, o, ekrandaki);
  if (istek) istegiYaz(t, istek, { orderId: id, userId: actor.user.id, ekrandaki: sonuc });
  return sonuc;
}

function ekrandakiniKoy(t: Tx, actor: Actor, fx: Effects, geriCagrilan: OrderRow, id?: string | null): GeriCagirmaDTO['ekrandaki'] {
  if (!id || id === geriCagrilan.id) return null;
  const o = t.select().from(schema.orders).where(eq(schema.orders.id, id)).get();
  // Kapanmış satışın sonucuna ya da başka bir bekleyen satışa bakılıyordu: yerine konacak bir şey yok
  if (!o || o.status !== 'acik' || bekliyor(t, o.id)) return null;
  if (orderItems(t, o.id).some((i) => !i.voided) || odemesiVar(t, o.id)) {
    beklet(t, actor, fx, o, null, geriCagrilan);
    return 'bekletildi';
  }
  const yenidenKullanilir =
    o.type === 'tezgah' &&
    o.source === 'pos' &&
    o.openedBy === actor.user.id &&
    !o.customerId &&
    !o.note &&
    !o.numarator &&
    o.discountType == null &&
    o.splitPeople == null &&
    isEmptyOrder(t, o.id);
  if (yenidenKullanilir) return 'bos';
  cancelOrder(t, actor, fx, o.id, '');
  return 'kapandi';
}

/**
 * Kapanmış satış yeniden açılırken (yeniden açma, ödeme iptali) eski bekletme satırı düşer: satış bekletilmişken başka
 * yoldan (toplu kapatma, Uzaktan) kapanmış olabilir, açılınca beklemez. Kafede hiçbir şey yapmaz
 */
export function bekletmeyiDusur(t: Tx, id: string): void {
  if (!kasadaEkAcik('magazaSatis', t)) return;
  const o = t.select({ status: schema.orders.status }).from(schema.orders).where(eq(schema.orders.id, id)).get();
  if (o && o.status !== 'acik') t.delete(schema.parkedSales).where(eq(schema.parkedSales.orderId, id)).run();
}

/**
 * Bekleyen satışlar, en eskisi üstte; yalnız hâlâ açık olanlar (başka yoldan kapanan ya da iptal edilen listede yok). Ardından
 * açık günün yarım kalan satışları (`yarim`), açılış sırasıyla: kasada açılmış, bekletilmemiş, canlı satırı ya da geri
 * verilmemiş ödemesi olan tezgâh satışı. Ekrandan ayrılan kasiyerin satışı da böylece her kasadan bulunur
 */
export function bekleyenSatislar(t: Tx | DB): BekleyenSatisDTO[] {
  const bekletilen = t
    .select({ id: schema.orders.id, no: schema.orders.no, total: schema.orders.total, parkedAt: schema.parkedSales.parkedAt, parkedBy: schema.parkedSales.parkedBy, label: schema.parkedSales.label })
    .from(schema.parkedSales)
    .innerJoin(schema.orders, eq(schema.orders.id, schema.parkedSales.orderId))
    .where(eq(schema.orders.status, 'acik'))
    .orderBy(asc(schema.parkedSales.parkedAt), asc(schema.orders.no))
    .all();
  const bekleyenler = new Set(bekletilen.map((r) => r.id));
  const gun = getOpenDay(t);
  const acik = gun
    ? t
        .select({ id: schema.orders.id, no: schema.orders.no, total: schema.orders.total, parkedAt: schema.orders.openedAt, parkedBy: schema.orders.openedBy })
        .from(schema.orders)
        .where(and(eq(schema.orders.dayId, gun.id), eq(schema.orders.status, 'acik'), eq(schema.orders.type, 'tezgah'), eq(schema.orders.source, 'pos')))
        .orderBy(asc(schema.orders.openedAt), asc(schema.orders.no))
        .all()
        .filter((r) => !bekleyenler.has(r.id))
    : [];
  const kimlikler = [...bekleyenler, ...acik.map((r) => r.id)];
  if (!kimlikler.length) return [];
  const adetler = new Map(
    t
      .select({ orderId: schema.orderItems.orderId, n: sql<number>`sum(${schema.orderItems.qty})` })
      .from(schema.orderItems)
      .where(and(inArray(schema.orderItems.orderId, kimlikler), eq(schema.orderItems.voided, false)))
      .groupBy(schema.orderItems.orderId)
      .all()
      .map((r) => [r.orderId, r.n]),
  );
  const adlar = userNameMap(t);
  const satirda = (r: { id: string; parkedBy: string | null }) => ({ parkedBy: (r.parkedBy && adlar.get(r.parkedBy)) || null, items: adetler.get(r.id) ?? 0 });
  return [
    ...bekletilen.map((r) => ({ ...r, ...satirda(r) })),
    ...acik.filter((r) => adetler.has(r.id) || odemesiVar(t, r.id)).map((r) => ({ ...r, label: null, ...satirda(r), yarim: true as const })),
  ];
}
