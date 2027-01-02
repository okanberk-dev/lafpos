import { and, asc, eq, inArray, isNotNull, isNull, lt, sql } from 'drizzle-orm';
import type { MagazaStokUyarisiDTO } from '@shared/types';
import { db, type DB, schema, type Tx } from '../db/client';
import { type Actor, need } from '../lib/auth';
import type { Effects } from '../lib/effects';
import { HttpError, ileti, notFound } from '../lib/http';
import { trainingMode } from '../lib/settings';
import { stokDevirBaglami } from '../sync/stok-belgesi';
import { belgeHareketiYaz, satisAlaniAdetleri, stokAcik } from './stok';
import { belgeSirasi, STOK_TRANSFER_HEDEF, subeninKaydi, urunHaritasi, uygulamaAni, uygulandiDepoBakiyeleri } from './stok-belgesi';

/**
 * Satış sırasında depodan Mağaza'ya transfer (mağaza kasası; docs/03-ENTEGRASYON.md §4l "Kasadan depo transferi").
 *
 * Satıştaki adet Mağaza'nın stoğunu aşınca satış ekranı uyarır (`stokUyarisi`); iç depoda varsa yetkilinin onayıyla oradan
 * aktarılır (`depodanAktar`). Taşıma kasanın defterinde tek işlemdir (depoda eksi, Mağaza'da artı; toplam değişmez) ve internet
 * istemez; panele giden kutusundan bildirilir, panel onu uygulanmış bir transfer belgesi olarak yazar. Panelin belge numarası
 * gelince hareketler o belgeye bağlanır (`transferBildirildi`): sonrası panelden gelmiş bir transferle aynıdır. Aynı `islem`
 * ikinci kez taşımaz. Satışı hiçbir uyarı engellemez. Stoğu kapalı ya da deposu olmayan kasada uyarı yoktur
 */

/** Panelin numarası gelene dek hareketlerin `ref`'i: `kasa:<islem>` */
export const KASA_TRANSFER_REF = 'kasa:';
const ref = (islem: string) => `${KASA_TRANSFER_REF}${islem}`;
/** Gönderilmiş kaydın saklanması: geç yinelenen aynı istek tanınır */
const SAKLA_MS = 30 * 24 * 3600_000;
/** Gövdenin sözleşme seviyesi: depo alanlarını taşıyan ve denemenin devrini bilen seviye (docs/03-ENTEGRASYON.md §4l) */
const TRANSFER_SEVIYESI = 4;
/** Kişi adının panele giden uzunluğu */
const ad = (s: string) => s.trim().slice(0, 60) || 'Kasa';

export interface TransferGovdesi {
  v: number;
  sube: string;
  kasa: string;
  islem: string;
  egitim: boolean;
  an: string;
  depo: number;
  onaylayan: string;
  isteyen: string | null;
  satirlar: [number, number][];
  bakiyeler: [number, number][];
  depoBakiyeleri: [number, number, number][];
}
export interface TransferKaydi {
  yol: 'transfer';
  govde: TransferGovdesi;
}
export const transferKaydiMi = (x: unknown): x is TransferKaydi => {
  const k = x as TransferKaydi | null;
  return !!k && typeof k === 'object' && k.yol === 'transfer' && !!k.govde && typeof k.govde.islem === 'string' && typeof k.govde.sube === 'string';
};

const O = schema.outbox;
const YETER: MagazaStokUyarisiDTO = { durum: 'yeter', eksik: 0, magaza: 0, depolar: [], aktarilir: false };

/** Satıştaki ürünün Mağaza stoğu: yetiyorsa `yeter`; yetmiyorsa eksik adet ve ürünün bulunduğu etkin depolar (çok olan önce) */
export function stokUyarisi(t: Tx | DB, orderId: string, productId: string): MagazaStokUyarisiDTO {
  if (!stokAcik(t)) return YETER;
  const L = schema.stockLocations;
  const aktif = t.select({ id: L.id, name: L.name }).from(L).where(eq(L.active, true)).all();
  if (!aktif.length) return YETER;
  const o = t.select({ status: schema.orders.status }).from(schema.orders).where(eq(schema.orders.id, orderId)).get();
  if (!o) throw notFound('Adisyon');
  if (o.status !== 'acik') return YETER;
  const I = schema.orderItems;
  const satista = Number(
    t
      .select({ n: sql<number>`coalesce(sum(${I.qty}), 0)` })
      .from(I)
      .where(and(eq(I.orderId, orderId), eq(I.productId, productId), eq(I.voided, false), eq(I.isService, false)))
      .get()?.n ?? 0,
  );
  if (!satista) return YETER;
  const magaza = satisAlaniAdetleri(t, [productId]).get(productId) ?? 0;
  const eksik = satista - magaza;
  if (eksik <= 0) return YETER;
  const LB = schema.stockLocationBalances;
  const adlar = new Map(aktif.map((d) => [d.id, d.name]));
  const depolar = t
    .select({ id: LB.locationId, qty: LB.qty })
    .from(LB)
    .where(and(eq(LB.productId, productId), inArray(LB.locationId, [...adlar.keys()])))
    .all()
    .filter((d) => d.qty > 0)
    .map((d) => ({ id: d.id, name: adlar.get(d.id)!, qty: d.qty }))
    .sort((a, b) => b.qty - a.qty || a.id - b.id);
  return { durum: 'eksik', eksik, magaza, depolar, aktarilir: depolar.length > 0 && !!stokDevirBaglami() && urunHaritasi(t as Tx).urunler.get(productId)?.perakendeId != null };
}

export interface AktarmaGirdisi {
  productId: string;
  depo: number;
  adet: number;
  islem: string;
}

/** Depodan Mağaza'ya aktarır, çağıranın işleminde. Aynı `islem` yinelenirse hiçbir şey yazmaz (`tekrar`) */
export function depodanAktar(t: Tx, actor: Actor, fx: Effects, orderId: string, g: AktarmaGirdisi, now = Date.now()): { tekrar: boolean } {
  if (t.select({ id: O.id }).from(O).where(and(eq(O.target, STOK_TRANSFER_HEDEF), eq(O.dedupeKey, g.islem))).get()) return { tekrar: true };
  const approverId = need(actor, 'stok.yonet', ileti('hata.onay.depodanAktar'), 'onay.konu.depodanAktar');
  const b = stokAcik(t) ? stokDevirBaglami() : null;
  if (!b) throw new HttpError(409, ileti('hata.transfer_kapali'), 'transfer_kapali');
  const o = t.select({ id: schema.orders.id, no: schema.orders.no }).from(schema.orders).where(eq(schema.orders.id, orderId)).get();
  if (!o) throw notFound('Adisyon');
  const u = urunHaritasi(t).urunler.get(g.productId);
  const urun = t.select({ name: schema.products.name }).from(schema.products).where(eq(schema.products.id, g.productId)).get();
  if (!urun) throw notFound('Ürün');
  const L = schema.stockLocations;
  const depo = t.select({ name: L.name, active: L.active }).from(L).where(eq(L.id, g.depo)).get();
  if (!depo?.active || u?.perakendeId == null) throw new HttpError(409, ileti('hata.transfer_kapali'), 'transfer_kapali');
  const LB = schema.stockLocationBalances;
  const depoda = t.select({ qty: LB.qty }).from(LB).where(and(eq(LB.productId, g.productId), eq(LB.locationId, g.depo))).get()?.qty ?? 0;
  if (depoda < g.adet) throw new HttpError(409, ileti('hata.depo_yetmiyor', { depo: depo.name, sayi: Math.max(0, depoda) }), 'depo_yetmiyor', { kalan: Math.max(0, depoda) });

  const an = uygulamaAni(t, belgeSirasi(t), now);
  const hareket = { productId: g.productId, type: 'transfer' as const, ref: ref(g.islem), effectiveAt: an, userId: actor.user.id };
  belgeHareketiYaz(t, { ...hareket, qty: -g.adet, locationId: g.depo }, an);
  belgeHareketiYaz(t, { ...hareket, qty: g.adet, locationId: null }, an);

  const egitim = trainingMode();
  const onaylayan = approverId && actor.approver ? actor.approver.name : actor.user.name;
  const S = schema.stockBalances;
  // Aynı perakende kimliğine düşen iki kasa ürününün bakiyesi toplanır (özetteki gibi)
  const esler = [...urunHaritasi(t).urunler.values()].filter((x) => x.stoklu && x.perakendeId === u.perakendeId).map((x) => x.id);
  const urunler = esler.includes(g.productId) ? esler : [...esler, g.productId];
  const toplam = t.select({ qty: S.qty }).from(S).where(inArray(S.productId, urunler)).all().reduce((n, r) => n + r.qty, 0);
  const govde: TransferGovdesi = {
    v: TRANSFER_SEVIYESI,
    sube: b.sube,
    kasa: b.kasa,
    islem: g.islem,
    egitim,
    an: new Date(now + b.fark).toISOString(),
    depo: g.depo,
    onaylayan: ad(onaylayan),
    isteyen: approverId ? ad(actor.user.name) : null,
    satirlar: [[u.perakendeId, g.adet]],
    bakiyeler: [[u.perakendeId, toplam]],
    depoBakiyeleri: uygulandiDepoBakiyeleri(t, [g.depo], urunler.map((productId) => ({ perakendeId: u.perakendeId!, productId }))),
  };
  t.insert(O).values({ target: STOK_TRANSFER_HEDEF, kind: 'transfer', dedupeKey: g.islem, payload: { yol: 'transfer', govde } satisfies TransferKaydi, createdAt: now, nextAttemptAt: now }).run();
  t.delete(O).where(and(eq(O.target, STOK_TRANSFER_HEDEF), isNotNull(O.sentAt), lt(O.sentAt, now - SAKLA_MS))).run();
  fx.audit(t, {
    userId: actor.user.id,
    approverId,
    action: 'stok.kasa_transfer',
    severity: 'uyari',
    orderId,
    entity: 'urun',
    entityId: g.productId,
    message: `${onaylayan} onayladı, satış #${o.no} için ${g.adet} × ${urun.name} aktarıldı: ${depo.name} → Mağaza${egitim ? ' (deneme kipi)' : ''}`,
    data: { islem: g.islem, depo: g.depo, adet: g.adet, onaylayan, egitim },
  });
  fx.emit({ topic: 'stock', kind: 'stok.hareket', orderId, byUserId: actor.user.id });
  return { tekrar: false };
}

/** Gitmeyi bekleyen transfer var mı: panel belgeyi yazmış, numarası kasaya dönmemiş olabilir */
export const bekleyenTransfer = (t: Tx | DB): boolean => !!t.select({ id: O.id }).from(O).where(and(eq(O.target, STOK_TRANSFER_HEDEF), isNull(O.sentAt))).limit(1).get();

/** Sıradaki kayıt (yazıldığı sırayla); eski şubeninki ayrılır */
export const siradakiTransferler = (sube: string | null, enCok: number) =>
  db.select().from(O).where(and(eq(O.target, STOK_TRANSFER_HEDEF), isNull(O.sentAt), subeninKaydi(sube))).orderBy(asc(O.id)).limit(enCok).all();

/**
 * Panel belgeyi yazdı: kayıt kapanır, hareketler belgenin numarasına bağlanır ve belge uygulanmış sayılır. Stok bu arada
 * boşaltıldıysa (temiz başlangıç) hareket yoktur, yalnız kayıt kapanır. Çağıranın işleminde
 */
export function transferBildirildi(t: Tx, kayitId: number, g: TransferGovdesi, belge: number, surum: number, now: number): void {
  const M = schema.stockMoves;
  const rows = t.select({ id: M.id, at: M.at }).from(M).where(and(eq(M.type, 'transfer'), eq(M.ref, ref(g.islem)))).orderBy(asc(M.id)).all();
  if (rows.length) {
    t.update(M).set({ ref: String(belge) }).where(inArray(M.id, rows.map((r) => r.id))).run();
    t.insert(schema.stockDocsApplied)
      .values({ panelDocId: belge, kind: 'transfer', isaret: surum, appliedAt: rows[0]!.at, egitim: g.egitim, sira: rows[0]!.id - 1, reportedAt: now, detail: null })
      .onConflictDoNothing()
      .run();
  }
  t.update(O).set({ sentAt: now, lastError: null, response: { belge, surum } }).where(eq(O.id, kayitId)).run();
}

/**
 * Deneme stok korunarak bitti: gitmemiş transferler artık gerçek stoktur. Panel birini deneme diye yazmış, yanıtı yolda
 * kaybolmuş olabilir; aynı işlem gerçek olarak yeniden gelince belgeyi gerçeğe çevirir. Çağıranın işleminde
 */
export function bekleyenTransferleriGercekYap(t: Tx): void {
  for (const r of t.select({ id: O.id, payload: O.payload }).from(O).where(and(eq(O.target, STOK_TRANSFER_HEDEF), isNull(O.sentAt))).all()) {
    if (transferKaydiMi(r.payload) && r.payload.govde.egitim) t.update(O).set({ payload: { ...r.payload, govde: { ...r.payload.govde, egitim: false } } }).where(eq(O.id, r.id)).run();
  }
}
