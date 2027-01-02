import { and, desc, eq, inArray, like, lt } from 'drizzle-orm';
import { afterLoss, lossOf } from '../sync/bildirim';
import { assertCanSell } from '../sync/merkez';
import { type Context, Hono } from 'hono';
import { z } from 'zod';
import { db, schema, type Tx } from '../db/client';
import { type AppEnv, actorFrom, blindOrder, can, needDirect, requirePermission } from '../lib/auth';
import { odemeTuruKapisi, profilEkKapisi, profilKapisi } from '../lib/profil-kapisi';
import { body, isoDateTime, kurus, query, tamBirim } from '../lib/http';
import { tekIslem } from '../lib/tek-islem';
import { CLOSED_PAGE_DEFAULT, CLOSED_PAGE_MAX, HISTORY_QUERY_MAX, KITCHEN_HISTORY_MAX } from '@shared/history';
import type { HediyeFisiDTO } from '@shared/hediye-fisi';
import { addDays, isCalendarDate } from '@shared/time';
import { productReport, reportToday } from '../services/reports';
import { afterDelivery } from '../delivery/service';
import { BEKLEYEN_AD_EN_COK, bekletmeyiDusur, bekleyenSatislar, satisiBeklet, satisiGeriCagir } from '../services/bekleyen-satis';
import { bootstrap } from '../services/bootstrap';
import { istekKimligi, satirIstegiYinelendi } from '../services/satir-istegi';
import { orderToDTO } from '../services/dto';
import { floorState, kitchenTickets, ordersAwaitingHand } from '../services/floor';
import { hediyeFisi } from '../services/hediye-fisi';
import { closedOrderDetail, closedOrders, kitchenHistory, todayDays } from '../services/history';
import { depodanAktar, stokUyarisi } from '../services/kasa-transfer';
import { setOptionSoldOut } from '../services/menu';
import * as orders from '../services/orders';
import { islemKoduGirdisi, islemKoduGovdesi } from '../services/islem-kodu';
import { linkRoom, startRoom, stopRoom } from '../services/rooms';
import { stokBelgeKuyrugunuGonder } from '../sync/stok-belgesi';
import { refreshSiteKaraoke, siteKaraokeOn } from '../sync/laffogato-karaoke';

export const posRoutes = new Hono<AppEnv>();

const approver = { approverPin: z.string().max(6).optional().nullable() };
const reason = z.string().max(200).default('');

/** Yazma işlemi: ucun bütün yazması tek veritabanı işlemi, sonra canlı olaylar */
const write = tekIslem;

posRoutes.get('/bootstrap', (c) => c.json(bootstrap(db, c.get('user'))));
posRoutes.get('/floor', (c) => {
  const f = floorState(db);
  // Sitedeki karaoke rezervasyonunun serbest metin notu yalnız oda kutusunu gören rollere (siparis.al ya da
  // rezervasyon.yonet; /sync/karaoke'nin kapısı): bar ekranı ve kurye gibi roller planı notsuz görür
  const u = c.get('user');
  if (f.siteKaraoke && !can(u, 'siparis.al') && !can(u, 'rezervasyon.yonet')) f.siteKaraoke = f.siteKaraoke.map((b) => ({ ...b, note: '' }));
  return c.json(f);
});

/** Adisyon yanıtı: kör kasada kapanmış adisyonun ödeme dökümü süzülür (blindOrder) */
const dto = (c: Context<AppEnv>, id: string) => blindOrder(c.get('user'), orders.getOrderDTO(db, id));

posRoutes.get('/orders', (c) => {
  const q = query(
    c,
    z.object({
      status: z.enum(['acik', 'kapali', 'iptal', 'tum']).default('acik'),
      dayId: z.string().optional(),
      type: z.string().optional(),
      /** Teslim bekleyen hazır kalemi olanlar: bar ekranının Hazır sekmesiyle aynı koşul (`awaitingHandWhere`) */
      ready: z.literal('1').optional(),
      limit: z.coerce.number().int().min(1).max(500).default(100),
    }),
  );
  const user = c.get('user');
  // Geçmiş günlerin adisyonları kalem ve toplamlarıyla yalnız rapor yetkisiyle (`/history/orders` ile aynı kural): personel
  // bugünün açık ve kapananlarını görür; başka bir gün (`dayId`) ya da açık gün yokken bütün geçmiş rapor.gor ister
  const days = todayDays(db);
  const reporter = can(user, 'rapor.gor');
  if (q.dayId && !days.ids.includes(q.dayId)) requirePermission(user, 'rapor.gor');
  const conds = [];
  if (q.ready) {
    // Siparişler › Açık'ın önce ödenmiş satışları: son 30 dakikada hazır olup teslim edilmemiş, açık günün; açık gün
    // yoksa boş (eskiden gün boyu ve gün sonundan sonra önceki günlerin "Ödendi" kartları birikiyordu)
    const ids = ordersAwaitingHand(db);
    if (!ids.length) return c.json([]);
    conds.push(inArray(schema.orders.id, ids));
  }
  if (q.status !== 'tum') conds.push(eq(schema.orders.status, q.status));
  if (q.dayId) conds.push(eq(schema.orders.dayId, q.dayId));
  if (q.type) conds.push(inArray(schema.orders.type, q.type.split(',') as ('masa' | 'tezgah' | 'gelal' | 'paket' | 'online')[]));
  if (q.status !== 'acik' && !q.dayId) {
    const day = orders.getOpenDay(db);
    if (day) conds.push(eq(schema.orders.dayId, day.id));
    // Açık gün yokken süzgeç eskiden hiç eklenmiyordu: rapor yetkisiz kullanıcı bugünün iş tarihindeki günlerle sınırlı
    else if (!reporter) {
      if (!days.ids.length) return c.json([]);
      conds.push(inArray(schema.orders.dayId, days.ids));
    }
  }
  const rows = db
    .select()
    .from(schema.orders)
    .where(conds.length ? and(...conds) : undefined)
    .orderBy(desc(schema.orders.openedAt))
    .limit(q.limit)
    .all();
  return c.json(rows.map((r) => blindOrder(user, orderToDTO(db, r))));
});

/**
 * Kapanmış adisyon bugünün dışındaki güne aitse rapor yetkisi ister (`closedOrderDetail` ile aynı kural); açık adisyon
 * (satış sürüyor) her zaman okunur. Adisyonu dönen her uç (okuma, hesap yazdırma) bunu kullanır
 */
function guardPastOrder(c: Context, id: string) {
  const row = db.select({ dayId: schema.orders.dayId, status: schema.orders.status }).from(schema.orders).where(eq(schema.orders.id, id)).get();
  const user = c.get('user');
  if (row && row.status !== 'acik' && !can(user, 'rapor.gor') && !todayDays(db).ids.includes(row.dayId)) requirePermission(user, 'rapor.gor');
}

/**
 * Mağazanın bekleyen satışları (KP-15b): bütün kasalar aynı listeyi görür. `/orders/:id`'den önce kayıtlı (yoksa
 * "bekleyenler" satış kimliği sayılır). Kafe kasasında 403 `profil_kapali`
 */
posRoutes.get('/orders/bekleyenler', (c) => {
  profilEkKapisi('magazaSatis');
  requirePermission(c.get('user'), 'siparis.al');
  return c.json(bekleyenSatislar(db));
});

posRoutes.get('/orders/:id', (c) => {
  const id = c.req.param('id');
  guardPastOrder(c, id);
  return c.json(dto(c, id));
});

posRoutes.post('/orders', async (c) => {
  // Lisans kapalıysa yeni adisyon açılmaz (Merkez); açık adisyonun tahsilatı sürer
  assertCanSell();
  const input = await body(
    c,
    z.object({
      type: z.enum(['masa', 'tezgah', 'gelal', 'paket']),
      tableId: z.string().nullish(),
      guests: z.number().int().min(1).max(99).optional(),
      customerId: z.string().nullish(),
      note: z.string().max(300).nullish(),
      newCheck: z.boolean().optional(),
      reuse: z.string().max(40).nullish(),
      deliveryName: z.string().max(80).nullish(),
      deliveryPhone: z.string().max(30).nullish(),
      deliveryAddress: z.string().max(400).nullish(),
      scheduledFor: isoDateTime.nullish(),
    }),
  );
  // Mağaza şubesinde masa yok (KP-12): masa siparişi ve masaya bağlı yeni adisyon 403 `profil_kapali`
  if (input.type === 'masa' || input.tableId) profilKapisi('masa');
  const actor = actorFrom(c);
  const order = write((t, fx) => orders.createOrder(t, actor, fx, input));
  return c.json(dto(c, order.id));
});

posRoutes.patch('/orders/:id', async (c) => {
  const input = await body(
    c,
    z.object({
      guests: z.number().int().min(1).max(99).optional(),
      note: z.string().max(300).nullish(),
      waiterId: z.string().optional(),
      customerId: z.string().nullish(),
      ...approver,
    }),
  );
  // Kişi sayısı ve garson ataması masa kavramı (KP-12): mağaza şubesinde 403 `profil_kapali`
  if (input.guests != null || input.waiterId) profilKapisi('masa');
  const actor = actorFrom(c, input.approverPin);
  write((t, fx) => orders.updateOrder(t, actor, fx, c.req.param('id'), input));
  return c.json(dto(c, c.req.param('id')));
});

/** Yarı self servis: masa no / numaratör ("12"); null siler. Kapanmış (ödenmiş) tezgâh satışında da düzeltilir */
posRoutes.put('/orders/:id/numarator', async (c) => {
  const input = await body(c, z.object({ numarator: z.string().max(20).nullable() }));
  const actor = actorFrom(c);
  write((t, fx) => orders.setNumarator(t, actor, fx, c.req.param('id'), input.numarator));
  return c.json(dto(c, c.req.param('id')));
});

/**
 * Gönderim kimliği ilk kez mi geliyor: aynı işlemde kaydedilir (yazımla birlikte ya hep ya hiç). Bir günden eski
 * kimlikler silinir (tablet en çok birkaç dakika bekletir)
 */
function firstSend(t: Tx, orderId: string, batchId: string): boolean {
  const key = `gonderim:${batchId}`;
  if (t.select({ key: schema.syncState.key }).from(schema.syncState).where(eq(schema.syncState.key, key)).get()) return false;
  const now = Date.now();
  t.insert(schema.syncState).values({ key, value: { orderId, at: now }, updatedAt: now }).run();
  t.delete(schema.syncState).where(and(like(schema.syncState.key, 'gonderim:%'), lt(schema.syncState.updatedAt, now - 24 * 3600_000))).run();
  return true;
}

const optionPick = z.object({ itemId: z.string(), qty: z.number().int().min(0).max(9).optional() });

posRoutes.post('/orders/:id/items', async (c) => {
  assertCanSell();
  const input = await body(
    c,
    z.object({
      items: z
        .array(
          z.object({
            productId: z.string(),
            size: z.enum(['M', 'L', 'TEK']).optional(),
            qty: z.number().int().min(1).max(99),
            options: z.array(optionPick).max(20).optional(),
            note: z.string().max(200).nullish(),
            priceOverride: kurus.nullish(),
          }),
        )
        .min(1)
        .max(60),
      /** Tezgâh satışında "Öde": kalemler ödeme alınınca bara gider (holdsUntilPaid) */
      hold: z.boolean().optional(),
      /**
       * Tabletin gönderim kimliği: kasaya ulaşamayan gönderim aynı kimlikle yeniden gelir; ilk deneme yazılıp yanıtı
       * kaybolduysa ikinci kez yazılmaz (src/lib/cart.ts SendBatch)
       */
      clientBatchId: z.string().regex(/^[A-Za-z0-9_-]{8,64}$/).optional(),
      ...approver,
    }),
  );
  tamBirim('hata.tutarAlani.elleFiyat', ...input.items.map((i) => i.priceOverride));
  const actor = actorFrom(c, input.approverPin);
  write((t, fx) => {
    if (input.clientBatchId && !firstSend(t, c.req.param('id'), input.clientBatchId)) return;
    orders.addItems(t, actor, fx, c.req.param('id'), input.items, { hold: input.hold ?? false });
  });
  return c.json(dto(c, c.req.param('id')));
});

/**
 * Mağazanın satış ekranı (KP-15a): aynı ürün yeniden okutulunca var olan satırın adedi artar (orders.increaseItemQty).
 * Satır uygun değilse 409 `line_not_mergeable` (ekran yeni satır ekler). `istek`: yanıtı kaybolan okutmanın yinelemesi
 * yazmaz, satışın güncel hâlini alır (KS05; server/services/satir-istegi.ts). Kafe kasasında 403 `profil_kapali`
 */
posRoutes.post('/orders/:id/items/:itemId/adet', async (c) => {
  profilEkKapisi('magazaSatis');
  const input = await body(c, z.object({ ekle: z.number().int().min(1).max(98), istek: istekKimligi.nullish() }));
  const actor = actorFrom(c);
  const [orderId, itemId] = [c.req.param('id'), c.req.param('itemId')];
  write((t, fx) => {
    if (input.istek && satirIstegiYinelendi(t, input.istek, { islem: 'adet', orderId, itemId, userId: actor.user.id, govde: String(input.ekle) })) return;
    orders.increaseItemQty(t, actor, fx, orderId, itemId, input.ekle);
  });
  return c.json(dto(c, orderId));
});

/**
 * Satıştaki ürünün Mağaza stoğu yetiyor mu (server/services/kasa-transfer.ts): yetmiyorsa eksik adet ve ürünün bulunduğu iç
 * depolar. Salt okunur, kasa içidir; satışı engellemez. Kafe kasasında 403 `profil_kapali`, hiçbir şey okunmaz
 */
posRoutes.get('/orders/:id/stok-uyarisi', (c) => {
  profilEkKapisi('magazaStok');
  requirePermission(c.get('user'), 'siparis.al');
  const q = query(c, z.object({ urun: z.string().min(1).max(64) }));
  return c.json(stokUyarisi(db, c.req.param('id'), q.urun));
});

/** İç depodan Mağaza'ya aktarır: `stok.yonet` ya da yetkili PIN'i. Aynı `islem` bir kez taşır */
posRoutes.post('/orders/:id/depodan-aktar', async (c) => {
  profilEkKapisi('magazaStok');
  requirePermission(c.get('user'), 'siparis.al');
  const input = await body(
    c,
    z.object({ urun: z.string().min(1).max(64), depo: z.number().int().min(1).max(2_147_483_647), adet: z.number().int().min(1).max(100_000), islem: z.uuid(), approverPin: z.string().max(6).optional().nullable() }),
  );
  const actor = actorFrom(c, input.approverPin);
  const orderId = c.req.param('id');
  const r = write((t, fx) => depodanAktar(t, actor, fx, orderId, { productId: input.urun, depo: input.depo, adet: input.adet, islem: input.islem.toLowerCase() }));
  void stokBelgeKuyrugunuGonder();
  return c.json({ ok: true, ...r });
});

/** Mağazada satışı bekletir (KP-15b; isteğe bağlı kısa ad). Kafe kasasında 403 `profil_kapali`, hiçbir şey yazılmaz */
posRoutes.post('/orders/:id/beklet', async (c) => {
  profilEkKapisi('magazaSatis');
  const input = await body(c, z.object({ ad: z.string().max(BEKLEYEN_AD_EN_COK).nullish() }));
  const actor = actorFrom(c);
  write((t, fx) => satisiBeklet(t, actor, fx, c.req.param('id'), input.ad));
  return c.json(dto(c, c.req.param('id')));
});

/**
 * Bekleyen satışı geri çağırır (KP-15b). `ekrandaki`: çağıran ekranın satışı; aynı işlemde bekletilir, boşsa yerine konur.
 * İkinci kasa 409 `bekleyen_alindi` alır. `istek`: yanıtı kaybolan isteğin yinelemesi ilk sonucu alır. Kafe kasasında 403
 * `profil_kapali`
 */
posRoutes.post('/orders/:id/geri-cagir', async (c) => {
  profilEkKapisi('magazaSatis');
  const input = await body(c, z.object({ ekrandaki: z.string().max(40).nullish(), istek: z.string().regex(/^[A-Za-z0-9_-]{8,64}$/).nullish() }));
  const actor = actorFrom(c);
  const ekrandaki = write((t, fx) => satisiGeriCagir(t, actor, fx, c.req.param('id'), input.ekrandaki, input.istek));
  return c.json({ order: dto(c, c.req.param('id')), ekrandaki });
});

/** Ödeme bekleyen kalemleri ödeme alınmadan bara gönderir ("Bara gönder") */
posRoutes.post('/orders/:id/release', (c) => {
  const actor = actorFrom(c);
  write((t, fx) => orders.sendHeld(t, actor, fx, c.req.param('id')));
  return c.json(dto(c, c.req.param('id')));
});

/**
 * Kalem iptali. `istek` (mağazanın satış ekranının azaltması, KS05): yanıtı kaybolan iptalin yinelemesi yazmaz, satışın güncel
 * hâlini alır (server/services/satir-istegi.ts). Kimliksiz istek (kafe ekranı) bugünkü gibi
 */
posRoutes.post('/orders/:id/items/:itemId/void', async (c) => {
  const input = await body(c, z.object({ qty: z.number().int().min(1).optional(), reason, istek: istekKimligi.nullish(), ...approver }));
  const actor = actorFrom(c, input.approverPin);
  const before = lossOf('iptal', c.req.param('id')).value;
  write((t, fx) => {
    const [orderId, itemId] = [c.req.param('id'), c.req.param('itemId')];
    if (input.istek && satirIstegiYinelendi(t, input.istek, { islem: 'iptal', orderId, itemId, userId: actor.user.id, govde: JSON.stringify([input.qty ?? null, input.reason]) })) return;
    orders.voidItem(t, actor, fx, orderId, { itemId, qty: input.qty, reason: input.reason });
  });
  // Büyük iptal patronun telefonuna (eşik Yönetim'de; Uzaktan kurulu değilse hiçbir şey)
  afterLoss('iptal', c.req.param('id'), before, actor.user.id);
  return c.json(dto(c, c.req.param('id')));
});

/** Gönderilmiş kaleme not (boş metin siler); bar fişi canlı güncellenir */
posRoutes.put('/orders/:id/items/:itemId/note', async (c) => {
  const input = await body(c, z.object({ note: z.string().max(200).nullable() }));
  const actor = actorFrom(c);
  write((t, fx) => orders.setItemNote(t, actor, fx, c.req.param('id'), c.req.param('itemId'), input.note));
  return c.json(dto(c, c.req.param('id')));
});

/** Ödenmezin kişisi: kayıtlı personel (`user`) ya da müşteri (`customer`); ödenmezde zorunlu, öteki türlerde reddedilir */
const compPerson = z.object({ kind: z.enum(['user', 'customer']), id: z.string().min(1).max(64) }).nullish();

posRoutes.post('/orders/:id/items/:itemId/comp', async (c) => {
  // kind: ikram (varsayılan), ödenmez ya da zayi; geri almada (undo) tür kalemin kendisinden
  const input = await body(
    c,
    z.object({ qty: z.number().int().min(1).optional(), reason, undo: z.boolean().optional(), kind: z.enum(['ikram', 'odenmez', 'zayi']).optional(), person: compPerson, ...approver }),
  );
  const actor = actorFrom(c, input.approverPin);
  const before = lossOf('ikram', c.req.param('id')).value;
  write((t, fx) =>
    orders.compItem(t, actor, fx, c.req.param('id'), { itemId: c.req.param('itemId'), qty: input.qty, reason: input.reason, undo: input.undo, kind: input.kind, person: input.person }),
  );
  if (!input.undo) afterLoss('ikram', c.req.param('id'), before, actor.user.id);
  return c.json(dto(c, c.req.param('id')));
});

posRoutes.post('/orders/:id/comp', async (c) => {
  const input = await body(c, z.object({ kind: z.enum(['ikram', 'odenmez', 'zayi']), reason, person: compPerson, ...approver }));
  const actor = actorFrom(c, input.approverPin);
  const before = lossOf('ikram', c.req.param('id')).value;
  write((t, fx) => orders.compOrder(t, actor, fx, c.req.param('id'), { kind: input.kind, reason: input.reason, person: input.person }));
  afterLoss('ikram', c.req.param('id'), before, actor.user.id);
  return c.json(dto(c, c.req.param('id')));
});

const discountShape = { type: z.enum(['percent', 'amount']), value: z.number().min(0).max(1_000_000_000), reason, ...approver };

posRoutes.post('/orders/:id/items/:itemId/discount', async (c) => {
  const input = await body(c, z.object(discountShape));
  if (input.type === 'amount') tamBirim('hata.tutarAlani.indirim', input.value);
  const actor = actorFrom(c, input.approverPin);
  write((t, fx) => orders.setItemDiscount(t, actor, fx, c.req.param('id'), { itemId: c.req.param('itemId'), type: input.type, value: input.value, reason: input.reason }));
  return c.json(dto(c, c.req.param('id')));
});

posRoutes.post('/orders/:id/discount', async (c) => {
  const input = await body(c, z.object({ ...discountShape, remove: z.boolean().optional() }));
  if (input.type === 'amount' && !input.remove) tamBirim('hata.tutarAlani.indirim', input.value);
  const actor = actorFrom(c, input.approverPin);
  write((t, fx) => orders.setOrderDiscount(t, actor, fx, c.req.param('id'), input.remove ? null : { type: input.type, value: input.value, reason: input.reason }));
  return c.json(dto(c, c.req.param('id')));
});

posRoutes.post('/orders/:id/move', async (c) => {
  const input = await body(c, z.object({ tableId: z.string(), ...approver }));
  const actor = actorFrom(c, input.approverPin);
  write((t, fx) => orders.moveOrder(t, actor, fx, c.req.param('id'), input.tableId));
  return c.json(dto(c, c.req.param('id')));
});

posRoutes.post('/orders/:id/merge', async (c) => {
  const input = await body(c, z.object({ sourceOrderId: z.string(), ...approver }));
  const actor = actorFrom(c, input.approverPin);
  write((t, fx) => orders.mergeOrders(t, actor, fx, c.req.param('id'), input.sourceOrderId));
  return c.json(dto(c, c.req.param('id')));
});

posRoutes.post('/orders/:id/transfer', async (c) => {
  const input = await body(
    c,
    z.object({
      items: z.array(z.object({ itemId: z.string(), qty: z.number().int().min(1) })).min(1),
      tableId: z.string().nullish(),
      targetOrderId: z.string().nullish(),
      ...approver,
    }),
  );
  const actor = actorFrom(c, input.approverPin);
  const res = write((t, fx) => orders.transferItems(t, actor, fx, c.req.param('id'), input));
  return c.json({ source: dto(c, res.source.id), target: dto(c, res.target.id) });
});

posRoutes.post('/orders/:id/bill', (c) => {
  guardPastOrder(c, c.req.param('id'));
  const actor = actorFrom(c);
  write((t, fx) => orders.printBill(t, actor, fx, c.req.param('id')));
  return c.json(dto(c, c.req.param('id')));
});

/**
 * Mağazanın fiyatsız hediye fişi basılıyor (KP-36; M-K8). Yetki fişi yeniden yazdıranınki: kapanan satışın dökümünü açabilen
 * (`closedOrderDetail`; bugünün dışındaki gün rapor yetkisi ister). Satış, stok ve gün değişmez, yalnız denetim kaydı; yanıt o
 * döküm ve varsa sonraki günlerde iade edilen adetler (ekran fişi ondan çizer). Kafe kasasında 403 `profil_kapali`
 */
posRoutes.post('/orders/:id/hediye-fisi', (c) => {
  profilEkKapisi('magazaSatis');
  const actor = actorFrom(c);
  const dokum = closedOrderDetail(db, c.get('user'), c.req.param('id'));
  const iadeEdilen = write((t, fx) => hediyeFisi(t, actor, fx, dokum.order.id));
  const yanit: HediyeFisiDTO = Object.keys(iadeEdilen).length ? { ...dokum, iadeEdilen } : dokum;
  return c.json(yanit);
});

posRoutes.post('/orders/:id/payments', async (c) => {
  const input = await body(
    c,
    z.object({
      methodId: z.string(),
      amount: kurus,
      tip: kurus.optional(),
      given: kurus.nullish(),
      items: z.array(z.object({ itemId: z.string(), qty: z.number().int().min(1) })).nullish(),
      customerId: z.string().nullish(),
      note: z.string().max(200).nullish(),
      // "Başka POS'tan çekildi": cihaza gidecek kart başka bir POS'tan çekildi (onay kodu `note`'ta); denetime yazılır
      cihazDisi: z.boolean().optional(),
      // "Başka yoldan aldım": cihazda alınmış, adisyona yazılamamış para (K-301) bu ödemeyle elle işleniyor
      elle: z.boolean().default(false),
      share: z.boolean().optional(),
      shareNo: z.number().int().min(1).max(30).optional(),
      // Ödeme denemesinin kimliği (istemci üretir): yeniden gelen istek ikinci kez yazılmaz
      requestId: z.string().regex(/^[A-Za-z0-9_-]{8,64}$/).nullish(),
      // İşlem kodu (KP-18; M-Pesa kodu, kart onay kodu) ve ikinci kullanımın aşılması; Türkiye'de yok sayılır
      ...islemKoduGovdesi,
      ...approver,
    }),
  );
  tamBirim('hata.tutarAlani.odeme', input.amount, input.tip, input.given);
  // Yemek kartı Türkiye kafesinin (KP-12): mağazada ve yurt dışında o türle ödeme 403 `profil_kapali`
  odemeTuruKapisi(input.methodId);
  const actor = actorFrom(c, input.approverPin);
  const res = write((t, fx) => orders.addPayment(t, actor, fx, c.req.param('id'), { ...input, ...islemKoduGirdisi(input) }));
  // Kaydedilen tutar ve pay da döner: kör kasada kapanan adisyonun ödeme dökümü gizlidir, ekran bunu gösterir. Bu
  // isteğin ödemesi de (`payment`): kasiyer az önce kendisi aldı, fişi bununla basılır. Kör kasiyerde adisyonu kapatan
  // ödemede fiş hiç çıkmıyordu (ekran yeni ödemeyi gizlenen dökümde arıyordu; inceleme, 23 Kas 2026)
  return c.json({ order: dto(c, res.order.id), closed: res.closed, change: res.change, amount: res.amount, share: res.share, payment: res.payment });
});

/**
 * Hesap paylaşımı: kişi sayısı (2-30) ya da kaldırmak için null. `amounts` isteğe bağlı elle paylardır: ödenmemiş
 * payların tutarları sırayla, kuruş; sunucu doğrular (tam sayı, her biri > 0, toplam = kalan, adet = ödenmemiş pay)
 */
posRoutes.put('/orders/:id/split', async (c) => {
  const input = await body(c, z.object({ people: z.number().int().nullable(), amounts: z.array(z.number()).max(30).nullish() }));
  const actor = actorFrom(c);
  write((t, fx) => orders.setSplit(t, actor, fx, c.req.param('id'), input.people, input.amounts ?? null));
  return c.json(dto(c, c.req.param('id')));
});

posRoutes.post('/orders/:id/payments/:paymentId/refund', async (c) => {
  const input = await body(c, z.object({ reason, ...approver }));
  const actor = actorFrom(c, input.approverPin);
  write((t, fx) => {
    bekletmeyiDusur(t, c.req.param('id'));
    orders.refundPayment(t, actor, fx, c.req.param('id'), { paymentId: c.req.param('paymentId'), reason: input.reason });
  });
  return c.json(dto(c, c.req.param('id')));
});

posRoutes.post('/orders/:id/close', (c) => {
  const actor = actorFrom(c);
  write((t, fx) => orders.closeOrder(t, actor, fx, c.req.param('id')));
  return c.json(dto(c, c.req.param('id')));
});

posRoutes.post('/orders/:id/reopen', async (c) => {
  const input = await body(c, z.object({ reason, ...approver }));
  const actor = actorFrom(c, input.approverPin);
  write((t, fx) => {
    bekletmeyiDusur(t, c.req.param('id'));
    orders.reopenOrder(t, actor, fx, c.req.param('id'), input.reason);
  });
  return c.json(dto(c, c.req.param('id')));
});

posRoutes.post('/orders/:id/cancel', async (c) => {
  const input = await body(c, z.object({ reason, ...approver }));
  const actor = actorFrom(c, input.approverPin);
  const id = c.req.param('id');
  const before = lossOf('iptal', id).value;
  write((t, fx) => orders.cancelOrder(t, actor, fx, id, input.reason));
  // Adisyonun toptan iptali de büyük iptal bildirimi: onaysız kapanan (az önce girilmiş, hazırlanmamış ya da boş)
  // adisyon hariç; denetim kaydının önemi onu söyler
  const audit = db
    .select({ severity: schema.auditLog.severity })
    .from(schema.auditLog)
    .where(and(eq(schema.auditLog.orderId, id), eq(schema.auditLog.action, 'order.cancel')))
    .orderBy(desc(schema.auditLog.at))
    .get();
  if (audit && audit.severity !== 'info') afterLoss('iptal', id, before, actor.user.id);
  return c.json(dto(c, id));
});

/**
 * Kalem kalem iade (orders.refundItems): seçilen adetler iade, kalan aynı ödeme türleriyle; büyük iptal bildirimi.
 * Geri verilen tutar ve ödeme türü dökümü de döner: kör kasada kapanan adisyonun ödemeleri gizlidir, kasiyer kasadan
 * ne kadar nakit vereceğini buradan görür
 */
posRoutes.post('/orders/:id/refund-items', async (c) => {
  const input = await body(
    c,
    z.object({
      // `damaged`: hasarlı iade, stoğa dönmez (yalnız stok defteri olan mağaza kasasında; stok kapalıyken yok sayılır; KP-16a)
      items: z.array(z.object({ itemId: z.string(), qty: z.number().int().min(1), damaged: z.boolean().optional() })).min(1).max(100),
      reason,
      expectTotal: kurus.nullish(),
      // Geri ödemenin işlem kodu (M-Pesa, kart): isteğe bağlı, yalnız mağaza kasasında okunur
      references: z.array(z.object({ methodId: z.string(), reference: z.string().max(200).nullish() })).max(50).optional(),
      ...approver,
    }),
  );
  const actor = actorFrom(c, input.approverPin);
  const id = c.req.param('id');
  const before = lossOf('iptal', id).value;
  const res = write((t, fx) => orders.refundItems(t, actor, fx, id, { items: input.items, reason: input.reason, expectTotal: input.expectTotal, references: input.references }));
  afterLoss('iptal', id, before, actor.user.id);
  // `fis`: mağazada basılacak iade fişi; kafede alan yok
  return c.json({ order: dto(c, id), refunded: res.refunded, methods: res.methods, ...(res.fis ? { fis: res.fis } : {}) });
});

/**
 * En çok satanlar (satış ekranı): son 7 ya da 30 günün ürün kimlikleri, adede göre; oturumu olan herkes okur (tutar
 * dönmez). Gün içinde yenilenir (ekran 5 dakikada bir sorar); ürün raporunun hesabı, yeni kayıt yok. Sonuç dönem ve iş
 * günü başına 5 dakika saklanır (inceleme, 23 Kas 2026: her kasa ve tablet 5 dakikada bir, dönemin bütün kalemlerini
 * okuyan ürün raporunu baştan çalıştırıyordu; okuma sürerken kasa bekler). Gün değişince hemen yeniden hesaplanır
 */
const TOP_TTL_MS = 5 * 60_000;
const topMemo = new Map<number, { day: string; at: number; ids: string[] }>();
posRoutes.get('/top-products', (c) => {
  const days = c.req.query('days') === '30' ? 30 : 7;
  const to = reportToday();
  const now = Date.now();
  const hit = topMemo.get(days);
  // Saat geri alındıysa (eksi yaş) saklanan sonuç kullanılmaz
  if (hit && hit.day === to && now >= hit.at && now - hit.at < TOP_TTL_MS) return c.json({ days, ids: hit.ids });
  const rows = productReport({ from: addDays(to, -(days - 1)), to }, false).products;
  const qty = new Map<string, number>();
  for (const r of rows) {
    const id = r.key.split('|')[0]!;
    qty.set(id, (qty.get(id) ?? 0) + r.qty);
  }
  const ids = [...qty.entries()].sort((a, b) => b[1] - a[1]).slice(0, 12).map(([id]) => id);
  topMemo.set(days, { day: to, at: now, ids });
  return c.json({ days, ids });
});

/** Kapanmış siparişi iptal: ödemeler iptal, adisyon iptal (orders.cancelClosedOrder); büyük iptal bildirimi */
posRoutes.post('/orders/:id/cancel-closed', async (c) => {
  const input = await body(c, z.object({ reason, ...approver }));
  const actor = actorFrom(c, input.approverPin);
  const id = c.req.param('id');
  const before = lossOf('iptal', id).value;
  write((t, fx) => orders.cancelClosedOrder(t, actor, fx, id, input.reason));
  afterLoss('iptal', id, before, actor.user.id);
  return c.json(dto(c, id));
});

posRoutes.post('/orders/:id/delivery', async (c) => {
  const input = await body(c, z.object({ deliveryStatus: z.enum(['hazirlaniyor', 'hazir', 'yolda', 'teslim']).optional(), courierId: z.string().nullish() }));
  const actor = actorFrom(c);
  write((t, fx) => {
    const before = t.select({ s: schema.orders.deliveryStatus }).from(schema.orders).where(eq(schema.orders.id, c.req.param('id'))).get()?.s ?? null;
    orders.setDelivery(t, actor, fx, c.req.param('id'), input);
    // Platform siparişi: tahsilatı platform yapıyorsa kuryeye verilince / teslimde kapanır
    afterDelivery(t, actor.user, fx, c.req.param('id'), before);
  });
  return c.json(dto(c, c.req.param('id')));
});

/** `bookingId`: sayacı sitedeki karaoke rezervasyonuna bağlar (oda kutusunun önerisi; docs/03-ENTEGRASYON.md §2.4) */
posRoutes.post('/orders/:id/room/start', async (c) => {
  const actor = actorFrom(c);
  const input = await body(c, z.object({ bookingId: z.string().min(1).max(64).nullish() }));
  write((t, fx) => startRoom(t, actor, fx, c.req.param('id'), { bookingId: input.bookingId ?? null }));
  return c.json(dto(c, c.req.param('id')));
});

posRoutes.post('/orders/:id/room/stop', async (c) => {
  const actor = actorFrom(c);
  // Ücret düğmeye basıldığı ana göre: aşağıdaki site okuması (en çok 8 sn) süreye eklenmesin
  const at = Date.now();
  // Rezervasyona bağlı sayaç: ücret rezervasyonun güncel durumuyla yazılsın (ödemesi bu arada tamamlanmış olabilir).
  // Liste geride kaldıysa bir çekim; site ulaşılamazsa eldeki listeyle (ya da bağlanırken saklananla) devam
  const running = orders.activeRoom(db, c.req.param('id'));
  if (running?.bookingId && siteKaraokeOn()) await refreshSiteKaraoke().catch(() => undefined);
  write((t, fx) => stopRoom(t, actor, fx, c.req.param('id'), { at }));
  return c.json(dto(c, c.req.param('id')));
});

/** Çalışan, rezervasyonsuz sayacı sitedeki bir karaoke rezervasyonuna bağlar (oda kutusu "Rezervasyona bağla"; §2.4) */
posRoutes.post('/orders/:id/room/link', async (c) => {
  const actor = actorFrom(c);
  const input = await body(c, z.object({ bookingId: z.string().min(1).max(64) }));
  write((t, fx) => linkRoom(t, actor, fx, c.req.param('id'), input.bookingId));
  return c.json(dto(c, c.req.param('id')));
});

// ─── Bar / mutfak ekranı ─────────────────────────────────────────────────────

/** Geçmiş aramasının metni (bar geçmişi, kapanan adisyonlar): kısa ve sınırlı */
const historyQuery = z.string().trim().max(HISTORY_QUERY_MAX).optional();

/**
 * `history=1` bar geçmişi: açık günün hazırlanan ve teslim edilen fişleri, en yeni üstte, en çok 100 (`limit`);
 * `q` günün bütün fişlerinde arar (no, masa, ürün). Geri alma `POST /kitchen/status` ile (yetki ve denetim orada)
 */
posRoutes.get('/kitchen', (c) => {
  const q = query(
    c,
    z.object({
      station: z.string().optional(),
      history: z.enum(['0', '1']).optional(),
      ready: z.enum(['0', '1']).optional(),
      q: historyQuery,
      limit: z.coerce.number().int().min(1).max(KITCHEN_HISTORY_MAX).default(KITCHEN_HISTORY_MAX),
    }),
  );
  const actor = actorFrom(c);
  if (!actor.user.permissions.has('mutfak.ekran') && !actor.user.permissions.has('siparis.al')) needDirect(actor, 'mutfak.ekran');
  if (q.history === '1') return c.json(kitchenHistory(db, { stationId: q.station || null, q: q.q, limit: q.limit }));
  return c.json(kitchenTickets(db, { stationId: q.station || null, ready: q.ready === '1' }));
});

// ─── Kapanan adisyonlar (Siparişler › Kapanan) ───────────────────────────────

/**
 * Kapanan adisyonlar: sayfalı (`limit` en çok 100, `before` imleci), aramalı (`q`: no, masa, müşteri, ürün; sayı biçimindeki
 * sözcük ayrıca toplamı). `date` verilmezse bugün; başka gün rapor yetkisi ister (`rapor.gor`). Günler arası aralık
 * (`from`, `to`; iş günü tarihleri, en çok 31 gün, bugünü geçmez) her zaman rapor yetkisi ister; `date` ile birlikte
 * verilmez (400). Kör kasada ödeme türleri gelmez
 */
posRoutes.get('/history/orders', (c) => {
  const q = query(
    c,
    z.object({
      date: z.string().refine(isCalendarDate).optional(),
      from: z.string().refine(isCalendarDate).optional(),
      to: z.string().refine(isCalendarDate).optional(),
      q: historyQuery,
      limit: z.coerce.number().int().min(1).max(CLOSED_PAGE_MAX).default(CLOSED_PAGE_DEFAULT),
      before: z.string().regex(/^\d{1,16}_[A-Za-z0-9]{1,40}$/).optional(),
    }),
  );
  return c.json(closedOrders(db, c.get('user'), q));
});

/** Kapanan adisyonun ayrıntısı: kalemler, ödemeler (kör kasada gizli) ve yazarkasa fişi; önceki gün rapor yetkisi ister */
posRoutes.get('/history/orders/:id', (c) => c.json(closedOrderDetail(db, c.get('user'), c.req.param('id'))));


posRoutes.post('/kitchen/status', async (c) => {
  const input = await body(
    c,
    // "yeni"ye dönüş yok: başlamış kalemin başlama zamanı silinip onaysız iptal açılırdı (orders.setItemsStatus).
    // "servis" Teslim edildi; teslimden "hazir"a dönüş onun Geri al'ı
    z.object({ itemIds: z.array(z.string()).min(1).max(100), status: z.enum(['hazirlaniyor', 'hazir', 'servis']).optional() }),
  );
  const actor = actorFrom(c);
  write((t, fx) => orders.setItemsStatus(t, actor, fx, input));
  return c.json({ ok: true });
});

// ─── Seçenek tükendi ─────────────────────────────────────────────────────────

/**
 * Seçeneği kasada Tükendi yap / satışa aç (yulaf sütü bitti): ürünün Tükendi'siyle aynı yetki (`urun.tukendi` ya da
 * menü yetkisi). Yalnız AsilPOS'ta; siteye gitmez
 */
posRoutes.post('/option-items/:id/sold-out', async (c) => {
  const user = c.get('user');
  if (!can(user, 'menu.yonet')) requirePermission(user, 'urun.tukendi');
  const input = await body(c, z.object({ soldOut: z.boolean() }));
  return c.json(write((t, fx) => setOptionSoldOut(t, fx, c.req.param('id'), input.soldOut, { id: user.id, name: user.name })));
});

export { write };
