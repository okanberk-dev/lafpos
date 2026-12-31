import { randomUUID } from 'node:crypto';
import { and, asc, desc, eq, gt, inArray, isNotNull, or, sql } from 'drizzle-orm';
import { BELGE_ADI, type DocKind } from '@shared/belge-turu';
import { cevir } from '@shared/dil';
import { ORDER_TYPE_LABEL } from '@shared/labels';
import { allocate, tl } from '@shared/money';
import { type OrderTotals, SERVICE_KDV_RATE } from '@shared/order-calc';
import { fisDili } from '@shared/profil';
import type { OkcBekleyenDTO, ZSummary } from '@shared/types';
import { db, schema, tx } from '../db/client';
import { env } from '../env';
import { type Actor, type AuthUser, need, needDirect, seesCashNumbers, toAuthUser } from '../lib/auth';
import { Effects } from '../lib/effects';
import { sunucuHatasi } from '../lib/hata-kaydi';
import { isNetworkError } from '../lib/internet';
import { zSummaryFor } from '../lib/kor-kasa';
import { kasaProfili } from '../lib/profil';
import { bad, conflict, HttpError, ileti, iletiMetni, notFound } from '../lib/http';
import { getSettings, getSyncState, okcAutoOn, setSyncState, trainingMode, updateSettings } from '../lib/settings';
import { bekleyenSatisaYazilmaz } from '../services/bekleyen-satis';
import { labelOf } from '../services/adisyon-adi';
import { gunDegisimSayisi } from '../services/degisim';
import { orderItems, orderPayments } from '../services/dto';
import { tarayiciDemosu } from '../sync/acilis-kasa';
import { enqueueDay, flushOutbox } from '../sync/lafmaliyet';
import { addExternalPayments, assertNoActiveRoom, assertNoUnpricedLine, fiscalHeldQty, freeQty, getOpenDay, loadOrder, mergeSelection, refundExternalPayments, splitActive } from '../services/orders';
import { cihazMetni } from './cihaz-metni';
import { alinmisOdeme, alinmisOdemeSonucu, assertAlinmisOdemeYok, bellegeYaz, bellegiYazdirDur, bellekteIptalEt, bellekteIptalMi, bellekteMi, bellektenSil, bellektenYaz, adisyonOzeti, cihazdaAlinmis, elleIslenecek, elleNotu, elleOdemeleri, fisUyarisi, type ParaUyariKodu, uyarilariTazele, uyariliSonuc, uyariOlayi } from './para-uyarisi';
import { basketByRate, basketRates, buildBasket, clampPayments, KisimEksikError, type MethodKind } from './basket';
import { healSectionMap, kisimDurumu, knownSections, rememberCloudSections, unmappedRates } from './kisim';
import { kisimYokMesaji } from '@shared/okc-kisim';
import { kodluMetin } from '@shared/uyari-kodlari';
import { batchesOf, cardBasis } from './card-basis';
import { type FiscalProvider, type FiscalResult, providerFor } from './providers';
import type { FiscalBasket, PendingReceipt } from './providers/types';
import {
  busyMessage,
  eodAfter,
  type EodBaseline,
  eodCopyUnavailable,
  eodSummary,
  type EodReading,
  pairPavo,
  pavo,
  PavoAdresHatasi,
  type PavoEodSummary,
  PavoKdvRetHatasi,
  pavoGonderimi,
  pavoKdvGruplari,
  pavoProvider,
  pavoTiming,
  readEod,
  readEodBaseline,
  reconfigurePavo,
  sorguDongusu,
  usePavoConfig,
  usePavoMealMediators,
  usePavoStore,
} from './providers/pavo';
import { tokenKabloProvider } from './providers/tokenkablo';
import { kablo, KabloError } from './token-kablo';
import { pavoMediatorFor, tahsilatYolu, TOKEN_MEAL_OPERATORS, tokenOperatorFor } from '@shared/yemek-karti';
import { externalMealPlanFor, mealPosPlanFor } from './yemek-harici';
import { findPavo } from './pavo-bul';
import { aramaDurumu, aramaSuruyor, aramayiBekle, aramayiSifirla, beklemeyiSifirla, pavoAra, sertifikasiBaska, usePavoTakipBagi } from './pavo-takip';
import { fromTokenxSale, tokenx, tokenxProvider, webhookUrl } from './providers/tokenx';
import { describe as describePavo, PAIRING_LOST_MESSAGE, pairingLost, pavoAddress, PavoError, type PavoExchange, pavoSerial } from './pavo';
import { type TokenxBasket, TokenxError, type TokenxSale } from './tokenx';
import { PAVO_TABAN_KASA } from '@shared/eski-adlar';
import { posYonlendirmesi } from '@shared/pos-yonlendirme';
import { bitmisRet, hamRet, pavoKdvRetBildir, pavoKdvRetleri } from './kdv-ret';

/**
 * Yazarkasa POS (ÖKC) bağlantısı. Sağlayıcılar `providers/` altında (Token, eğitim cihazı...); burası markadan
 * bağımsız: adisyon sepet olarak cihaza gider, ödeme ve belge cihazda olur, sonuç (`FiscalResult`) adisyonun
 * ödemesi olarak işlenir. Bekleyen sepet, kilit, zorla iptal ve geç gelen sonuç kuralları her marka için aynıdır.
 */

type ReceiptRow = typeof schema.fiscalReceipts.$inferSelect;
const PENDING = ['gonderildi', 'kilitli'] as const;

export { tokenx, webhookUrl };
/** AsilPOS'un banka gün sonu kıyas tutarı (okc/card-basis.ts; testler ve çağıranlar buradan da alır) */
export { cardBasis };

/** Cihazın reddettiği son satışların yanıtı (kişi ve kart bilgisi gizli; okc/cihaz-yaniti.ts), en yenisi başta */
const PAVO_RETLER = 'pavo.retler';
const PAVO_RET_EN_COK = 5;
const pavoRetler = () => getSyncState<{ seri: string; x: PavoExchange }[]>(PAVO_RETLER) ?? [];

usePavoStore({
  getSequence: () => getSyncState<number>('pavo.sequence') ?? 0,
  setSequence: (n) => setSyncState('pavo.sequence', n),
  getCert: () => getSyncState<string>('pavo.cert'),
  setCert: (fp) => setSyncState('pavo.cert', fp),
  getFingerprint: () => getSyncState<string>('pavo.fingerprint'),
  setFingerprint: (fp) => setSyncState('pavo.fingerprint', fp),
  retKaydet: (x, seri) => setSyncState(PAVO_RETLER, [{ seri, x }, ...pavoRetler()].slice(0, PAVO_RET_EN_COK)),
  retler: (seri) => pavoRetler().flatMap((r) => (r.seri === seri ? [r.x] : [])),
});
// Cihazın adresi ve seri no'su yönetimden girildiyse o, yoksa ayarlar dosyası (PAVO_URL, PAVO_SERIAL)
usePavoConfig(() => getSettings().pavoDevice);
// Adresi değişen cihazı kasa kendisi bulur (pavo-takip.ts): ayar, denetim kaydı ve olay burada yazılır
usePavoTakipBagi({
  acik: () => !tarayiciDemosu() && getSettings().okcProvider === 'pavo',
  sertifika: () => getSyncState<string>('pavo.cert'),
  devral: devralinanAdres,
  degisti: () => {
    const fx = new Effects();
    fx.emit({ topic: 'okc', kind: 'okc.arama' });
    fx.flush();
  },
});
// Pavo'da yemek kartına eşlenmiş ödeme araçları: cihazın yanıtındaki bu no'lar yemek kartı ödemesidir
usePavoMealMediators(() => new Set(Object.keys(getSettings().okcPavoMediatorMethods).map(Number)));

/**
 * Yazarkasa durumu. Pavo'nun son banka gün sonu (`pavo.eod`) tutarları yalnız kasa rakamlarını görene (kör kasa:
 * `kasa.rakam` ya da `rapor.gor`); kullanıcısız çağrıda (sistem sağlığı) tutar gitmez
 */
export function okcStatus(user?: AuthUser) {
  const s = getSettings();
  const p = providerFor(s.okcProvider);
  const eod = getSyncState<PavoEodRecord>(EOD_LAST);
  const sonHata = getSyncState<{ message: string; at: number }>('okc.lastError');
  const kdvRet = pavoKdvRetleri(pavoProvider.terminalId());
  return {
    provider: s.okcProvider,
    mode: s.okcMode,
    sectionMap: s.okcSectionMap,
    operatorMethods: s.okcOperatorMethods,
    pavoMediatorMethods: s.okcPavoMediatorMethods,
    tokenOdemeSecili: s.okcTokenOdemeSecili,
    tokenKabloOto: s.okcTokenKabloOto,
    pavoAutoEod: s.okcPavoAutoEod,
    pavoOdemeSecili: s.okcPavoOdemeSecili,
    pavoEodFis: s.okcPavoEodFis,
    auto: okcAutoOn(s),
    active: p ? { label: p.label, configured: p.configured(), capabilities: p.capabilities } : null,
    tokenx: tokenxProvider.status() as { configured: boolean; terminalId: string | null; branchId: string | null; webhookUrl: string | null; webhookSecret: boolean },
    pavo: { ...pavoProvider.status(), arama: aramaDurumu(), eod: eod ? eodFor(user ?? null, eod) : null, mediators: getSyncState<{ id: number | null; name: string | null }[]>('pavo.mediators') ?? [] },
    tokenKablo: { ...tokenKabloProvider.status(), setup: getSyncState<unknown>('tokenkablo.kurulum'), held: s.okcProvider === 'tokenkablo' ? null : getSyncState<string>('tokenkablo.held') },
    /**
     * Cihaz dışında alınan yemek kartları (tahsilat yolu `harici`) ve bu kurulumda yazarkasaya nasıl gittikleri: fiş
     * cihazdan işlem başlatmadan mı kesilir, yoksa ödeme AsilPOS'a mı yazılır (nedeniyle). Yazarkasa POS › Yemek kartları
     */
    mealExternal: Object.fromEntries(
      db
        .select()
        .from(schema.paymentMethods)
        .where(eq(schema.paymentMethods.kind, 'yemek'))
        .all()
        .filter((m) => tahsilatYolu(m) === 'harici')
        .map((m) => [m.id, externalMealPlanFor(m)]),
    ),
    /**
     * POS'tan alınan yemek kartları (tahsilat yolu `cihaz`) ve bu kurulumda yazarkasaya nasıl gittikleri: eşleme, araç ya da
     * uygulama eksikse `warn`. Yazarkasa POS › Yemek kartları'nın satır göstergesi (yalnız ekleme; Ödeme türleri satırıyla
     * aynı karar: `mealPosPlanFor`)
     */
    mealPos: Object.fromEntries(
      db
        .select()
        .from(schema.paymentMethods)
        .where(eq(schema.paymentMethods.kind, 'yemek'))
        .all()
        .filter((m) => tahsilatYolu(m) === 'cihaz')
        .map((m) => [m.id, mealPosPlanFor(m)]),
    ),
    /** KDV oranları ve cihazdaki kısımlar: menünün her oranının cihazda karşılığı (yönetimin uyarısı, Genel bakış) */
    kisim: kisimDurumu(s),
    /** Pavo'nun reddettiği KDV oranları (kod 224; okc/kdv-ret.ts): süren retler ve biteli oranı geri alınmamış ürünler */
    kdvRet,
    lastError: bitmisRet(sonHata?.message, kdvRet) ? null : sonHata,
    /** Son hata cihazın başka programla eşleştiği (73/74): ekranda doğrudan "Yeniden eşleştir" */
    pairingLost: !!sonHata?.message?.includes(PAIRING_LOST_MESSAGE),
  };
}

export function receiptDTO(r: ReceiptRow) {
  return {
    id: r.id,
    orderId: r.orderId,
    provider: r.provider,
    mode: r.mode,
    status: r.status,
    /** Bekleyen sepetin satışı cihaza henüz gitmedi (Pavo'ya bağlanılıyor ya da kasa cihazı ağda arıyor): cihazda ödeme yok */
    gonderim: PENDING.includes(r.status as (typeof PENDING)[number]) ? pavoGonderimi(r.id) : null,
    amount: r.amount,
    items: r.items,
    zNo: r.zNo,
    receiptNo: r.receiptNo,
    /** Kesilen belge (ortak sonuçtan): tür ve e-belge no; eski kayıtlarda yok */
    docKind: (r.result as Partial<FiscalResult> | null)?.docKind ?? null,
    docId: (r.result as Partial<FiscalResult> | null)?.docId ?? null,
    error: r.error,
    /** Fişin para uyarısı (K-301, K-302): kod, kapatıldı mı, hata kaydının satırı ve elle işlenecek tutar; yoksa null */
    uyari: fisUyarisi(r),
    lockedBy: r.lockedBy,
    createdAt: r.createdAt,
    completedAt: r.completedAt,
    basket: r.basket,
    /**
     * Cihaz fişinin AsilPOS'ta oluşturduğu ödemeler: istemci "tutar olarak alınmış ödeme" kuralını (`okc_partial`:
     * tamamlanmış fişlerin ödemeleri cihazdan sayılır) sunucuyla birebir uygular
     */
    paymentIds: r.paymentIds,
  };
}
export type ReceiptDTO = ReturnType<typeof receiptDTO>;

function pendingOf(r: ReceiptRow): PendingReceipt {
  return { id: r.id, status: r.status, mode: r.mode, basket: r.basket as PendingReceipt['basket'], amount: r.amount };
}

function loadReceipt(id: string): ReceiptRow {
  const r = db.select().from(schema.fiscalReceipts).where(eq(schema.fiscalReceipts.id, id)).get();
  if (!r) throw notFound('Cihaz sepeti');
  return r;
}

function recordError(message: string) {
  setSyncState('okc.lastError', { message: cihazMetni(message), at: Date.now() });
}

/** Cihazın ya da sürücünün hatası ekrana ve kayda çıkacak hâliyle (okc/cihaz-metni.ts) */
const nedenOf = (e: unknown): string => (programHatasi(e) ? ISLENEMEDI_NEDENI : cihazMetni(e instanceof Error ? e.message : String(e)));

/** Cihazın değil programın hatası (tanımsız alan, veritabanı): metni kasiyere bir şey söylemez, hata kaydına gider */
const programHatasi = (e: unknown): boolean =>
  !isNetworkError(e) && (e instanceof TypeError || e instanceof ReferenceError || e instanceof RangeError || (e instanceof Error && /^(SqliteError|DrizzleQueryError)$/.test(e.name || e.constructor.name)) || /^Failed query:/.test((e as Error | null)?.message ?? ''));

/**
 * Cihaz yeniden çalışıyor (eşleştirme, başarılı bağlantı denemesi, alınan gün sonu): eski "Son hata" artık geçerli
 * değil, ekranda durmaz. Hata denetim kaydında ve günlükte kalır; burada silinen yalnız durum satırıdır
 */
function clearError() {
  if (getSyncState('okc.lastError')) db.delete(schema.syncState).where(eq(schema.syncState.key, 'okc.lastError')).run();
}

function publish(orderId: string, kind: string, message?: string, byUserId?: string) {
  const fx = new Effects();
  fx.emit({ topic: 'okc', kind, orderId, message, byUserId });
  fx.emit({ topic: 'orders', kind, orderId, byUserId });
  fx.flush();
}

/**
 * Gönderimin yemek kartı türü (`odeme: 'yemek'`). Kartın kimliği olmadan ya da kimliği bilinmeyen / yemek kartı olmayan
 * bir türle istek kabul edilmez (400 `okc_meal_method`): kimliksiz istek, kartın tahsilat yolunu (telefondan alınan kart
 * cihazda uygulama açmaz) ve operatörünü bilmeden sepete yemek kartı ödemesi yazardı. Ekran her zaman kimliği yollar
 * (`PaymentModal` `payOnDevice`); nakit ve kartta kimlik zorunlu değil
 */
function mealMethodOf(opts: { odeme?: 'nakit' | 'kart' | 'yemek'; methodId?: string }) {
  if (opts.odeme !== 'yemek') return null;
  const hint = 'Ekranı yenileyip yemek kartını yeniden seçin';
  if (!opts.methodId) throw bad(ileti('hata.yazarkasa.kartBelirsiz', { ipucu: { anahtar: 'hata.yazarkasa.kartIpucu' } }), 'okc_meal_method');
  const m = db.select().from(schema.paymentMethods).where(eq(schema.paymentMethods.id, opts.methodId)).get();
  if (!m) throw bad(ileti('hata.yazarkasa.kartYok', { ipucu: { anahtar: 'hata.yazarkasa.kartIpucu' } }), 'okc_meal_method');
  if (m.kind !== 'yemek') throw bad(ileti('hata.yazarkasa.kartDegil', { ad: m.name, ipucu: { anahtar: 'hata.yazarkasa.kartIpucu' } }), 'okc_meal_method');
  // Kapatılmış tür ödeme ucunda da reddedilir (services/orders.ts): eskimiş ekran kapatılan kartla gönderemesin
  if (!m.active) throw bad(ileti('hata.yazarkasa.kartKapali', { ad: m.name, ipucu: { anahtar: 'hata.yazarkasa.kartIpucu' } }), 'okc_meal_method');
  return m;
}

/** Bu kimlikle yazılmış sepet (gönderimin kimliği saklanan sepetin `istek` alanında; göç yok) */
const gonderimiBul = (orderId: string, requestId: string) =>
  db
    .select()
    .from(schema.fiscalReceipts)
    .where(and(eq(schema.fiscalReceipts.orderId, orderId), sql`json_extract(${schema.fiscalReceipts.basket}, '$.istek') = ${requestId}`))
    .get();

/**
 * Adisyonu (ya da seçilen kalemleri) cihaza gönderir. `storeCopy`: sepeti gönderen ekran ödemeden sonra nüsha basan kasa
 * ekranı (fiş yazıcısı var, müşteri ve işyeri nüshasından en az birinin ayarı açık; her kâğıt kendi ayarıyla basılır);
 * cihaz ödeyince nüsha sunucuda bekler, bir kasa ekranı tam bir kez basar (`store-copy.ts`)
 */
export async function sendOrderToDevice(
  actor: Actor,
  orderId: string,
  selection: { itemId: string; qty: number }[] | null,
  opts: { storeCopy?: boolean; odeme?: 'nakit' | 'kart' | 'yemek'; methodId?: string; requestId?: string } = {},
  /** İç: kısım eşlemesi cihazdan onarıldı, gönderim baştan (bütün denetimlerle) bir kez daha */
  healed = false,
): Promise<ReceiptDTO> {
  needDirect(actor, 'odeme.al');
  // Yanıtı kaybolan gönderim yeniden geldiyse (K-303, "Yeniden dene") ikinci sepet yazılmaz, ilkinin bugünkü hâli döner.
  // Kimlik gövdeye bakmadan geçerlidir: ilki cihazda ödendiyse iki aynı üründen öteki de çekilirdi (28 Aralık 2026).
  // Kısım okuması beklenirken gelen yineleme de buradan döner: onarımdan sonra gönderim baştan geçer
  const onceki = opts.requestId ? gonderimiBul(orderId, opts.requestId) : null;
  if (onceki) return receiptDTO(onceki);
  // Yemek kartı isteği hangi kart olduğunu söylemeli (durum denetimlerinden önce: eksik istek 409'a değil 400'e düşer)
  const mealMethod = mealMethodOf(opts);
  const s = getSettings();
  if (s.okcProvider === 'kapali') throw conflict(ileti('hata.yazarkasa.kapali'), 'okc_off');
  const provider: FiscalProvider | null = providerFor(s.okcProvider);
  if (!provider) throw conflict(ileti('hata.yazarkasa.saglayiciYok'), 'okc_off');
  // Token kablolu cihaz bağlı değil: kasiyere "POS cihazını kapatıp açın, sonra Yeniden dene" (eksik bilgi ve kurulum
  // iletileri olduğu gibi; shared/pos-yonlendirme.ts)
  if (!provider.configured()) throw conflict(ileti('hata.metin', { neden: posYonlendirmesi(provider.notConfigured) }), 'okc_not_configured');
  if (s.okcMode === 'liste' ? !provider.capabilities.list : !provider.capabilities.instant) {
    throw conflict(ileti(s.okcMode === 'liste' ? 'hata.yazarkasa.modMasada' : 'hata.yazarkasa.modKasada', { cihaz: provider.label }), 'okc_mode');
  }

  const order = loadOrder(db, orderId);
  if (order.status !== 'acik') throw conflict(ileti('hata.adisyon.kapali'));
  if (order.extPaid) throw conflict(ileti('hata.adisyon.sitedeOdendi'));
  // Mağazada bekleyen satış cihaza gitmez (409 `bekleyen_satis`): cihazda ödenip kapanır, bekletme satırı kalırdı. Kilit
  // sepet yazılmadan önce; cihazdan gelen sonuç (`applyResult`) reddedilmez, çekilmiş para kayıtsız kalmasın
  bekleyenSatisaYazilmaz(db, orderId);
  // Fiyatsız satır mali fişe 0 tutarla girmez (mağaza; 409 `fiyatsiz_satir`)
  assertNoUnpricedLine(db, order);
  // Oda sayacı çalışırken hesap kapanmaz: cihazda ödenen adisyona sonradan oda ücreti yazılırdı
  assertNoActiveRoom(db, orderId);
  if (!getOpenDay(db)) throw new HttpError(409, ileti('hata.gun.acilmamis'), 'day_closed');
  // Parası cihazda alınmış ama adisyona yazılamamış fiş: uyarısı kapatılmadan yeni sepet gitmez (K-301)
  assertAlinmisOdemeYok(db, orderId);
  const pending = db
    .select()
    .from(schema.fiscalReceipts)
    .where(and(eq(schema.fiscalReceipts.orderId, orderId), inArray(schema.fiscalReceipts.status, [...PENDING])))
    .get();
  if (pending) throw conflict(ileti('hata.yazarkasa.sepetVar'), 'okc_pending');
  // Cihazda fişi kesilmiş ama AsilPOS'a tam işlenmemiş kalemler yeniden gitmez (ikinci fişe girerdi); adisyonun
  // fişe girmemiş kalemleri kalem seçilerek gidebilir (inceleme, 27 Eki 2026)
  const held = fiscalHeldQty(db, orderId);
  if (held.size) {
    const current = orderItems(db, orderId).filter((i) => !i.voided && !i.complimentary);
    const blocked = selection?.length
      ? mergeSelection(selection).some((sel) => {
          const it = current.find((i) => i.id === sel.itemId);
          return !!it && held.has(it.id) && sel.qty > freeQty(it, held);
        })
      : current.some((i) => held.has(i.id) && i.qty - i.paidQty > 0);
    if (blocked) {
      // Parası cihazda alınmış fiş (K-301, uyarısı kapatıldı): "kalanı kasadan alın" değil, o tutar elle işlenir
      const elle = [...elleIslenecek(db, orderId).values()];
      const kalan = elle.reduce((a, x) => a + x.tutar, 0);
      if (kalan > 0) throw conflict(ileti('hata.yazarkasa.elleIsleyin', { tutar: tl(kalan) }), 'okc_unresolved');
      if (elle.length && current.some((i) => freeQty(i, held) > 0)) throw conflict(ileti('hata.yazarkasa.cihazdaAlinmis'), 'okc_unresolved');
      throw conflict(
        selection?.length
          ? ileti('hata.yazarkasa.kalemIslenmemis')
          : ileti('hata.yazarkasa.adisyonIslenmemis'),
        'okc_unresolved',
      );
    }
  }
  // Hesap kişilere bölünmüşken kalem seçerek göndermek payları düşürmez (masa eksik öder): paylar Paylaş'tan
  const paidNow = orderPayments(db, orderId).reduce((a, p) => a + (p.refundedAt ? 0 : p.amount), 0);
  if (selection?.length && splitActive(db, order, order.total - paidNow)) {
    throw conflict(ileti('hata.bolme.acik'), 'split_active');
  }
  // Cihazdan gelen ödemeler fişleriyle bilinir (bölünmüş ödemenin ikincisi ya da servis fişi kalem taşımaz)
  const deviceIds = new Set(completedReceipts(orderId).flatMap((r) => r.paymentIds));
  const amountPayments = orderPayments(db, orderId).filter((p) => !p.refundedAt && !p.items?.length && !deviceIds.has(p.id));
  if (amountPayments.length && !selection?.length) {
    throw conflict(ileti('hata.yazarkasa.tutarAlinmis'), 'okc_partial');
  }

  // Cihaz dışında alınan yemek kartı (tahsilat yolu `harici`): yazarkasada kart işlemi başlatılmaz. Cihaz fişi işlem
  // başlatmadan kesebiliyorsa (Token kablolu: yemek kartı şirketinin operatör no'su, uygulaması cihazda yokken) gider;
  // kesemiyorsa sepet yazılmadan reddedilir, ödeme AsilPOS'a yazılır (docs/04-YAZARKASA.md §10)
  const external = mealMethod && tahsilatYolu(mealMethod) === 'harici' ? externalMealPlanFor(mealMethod) : null;
  if (external && !external.send) throw conflict(ileti('hata.metin', { neden: external.reason }), 'okc_meal_external');

  const items = orderItems(db, orderId);
  // Token: sepetin oranlarından cihazda eşlenmemiş (ya da cihazın bildirdiği kısımla çelişen) varsa önce cihazdan
  // kısımlar okunur (en sık 60 sn'de bir), oranı tutan kısım eşlemeye yazılır ve gönderim baştan yapılır. Tutan kısım
  // yoksa sepet yazılmadan reddedilir: ileti cihazdaki kısımları sayar (docs/04-YAZARKASA.md §9.4)
  if (!healed && (s.okcProvider === 'tokenkablo' || s.okcProvider === 'tokenx')) {
    const going = items.filter((i) => {
      const unpaid = i.qty - i.paidQty;
      return unpaid > 0 && (!selection?.length || selection.some((x) => x.itemId === i.id && x.qty > 0));
    });
    const wanted = basketRates(going, !selection?.length && (order.totals?.service ?? 0) > 0 ? SERVICE_KDV_RATE : null);
    if (unmappedRates(wanted, s.okcSectionMap, knownSections(s)?.sections ?? null).length) {
      const heal = await healSectionMap(wanted, actor.user.id);
      if (heal.missing.length) throw bad(heal.message!, 'okc_kisim').sozlu('hata.yazarkasa.kisimYok', { oran: heal.missing[0]! });
      return sendOrderToDevice(actor, orderId, selection, opts, true);
    }
  }
  const table = order.tableId ? db.select().from(schema.tables).where(eq(schema.tables.id, order.tableId)).get() : null;
  const section = table ? db.select().from(schema.sections).where(eq(schema.sections.id, table.sectionId)).get() : null;
  const basketId = randomUUID();
  let built;
  try {
    built = buildBasket({
      basketId,
      orderNo: order.no,
      title: table?.name ?? (order.type === 'tezgah' ? `Tezgâh ${order.no}` : order.deliveryName ? `${order.deliveryName}` : `Adisyon ${order.no}`),
      filter: section?.name ?? (order.type === 'tezgah' ? 'Tezgâh' : order.type === 'paket' ? 'Paket' : 'Gel-al'),
      note: `AsilPOS #${order.no}`,
      items,
      totals: order.totals ?? { lineNet: {} },
      selection: selection?.length ? mergeSelection(selection) : null,
      payments: orderPayments(db, orderId),
      remainingDue: order.total - order.paid,
      prior: selection?.length || !order.totals ? undefined : priorOf(orderId, items, order.totals),
      // Pavo kısım no değil KDV grubu (KDV10, KDV20) alır: grup orandan çıkar, eşleme gerekmez
      sectionMap: s.okcProvider === 'pavo' ? new Proxy({}, { get: () => 1 }) : s.okcSectionMap,
      sizeLabels: s.sizeLabels,
      callbackUrl: s.okcProvider === 'tokenx' ? (webhookUrl() ?? undefined) : undefined,
    });
    // Pavo: kasada seçilen ödeme türü (nakit, kart, eşlenmiş yemek kartı) cihazda önceden seçili gelir; ayar kapalıysa
    // kasiyer cihazda seçer
    if (s.okcProvider === 'pavo' && s.okcPavoOdemeSecili && opts.odeme) {
      const araci = opts.odeme === 'yemek' && opts.methodId ? pavoMediatorFor(opts.methodId, s.okcPavoMediatorMethods) : null;
      built = { ...built, basket: { ...built.basket, odemeTuru: opts.odeme, ...(araci != null ? { odemeAraci: araci } : {}) } };
    }
    if (external?.send && mealMethod) {
      // Cihaz dışı yemek kartı: Token kablolu sepete `type: 7` ve şirketin operatör no'su (cihaz yemek kartı bilgi fişini
      // işlem başlatmadan keser); eğitim cihazında ödeme bilgisi gitmez. Seçilen tür sepette kalır: cihazın sonucu ödemeyi
      // bu türe yazar (aynı şirkete eşlenmiş başka tür olsa da)
      const paymentItems = s.okcProvider === 'tokenkablo' ? [{ amount: built.amount, type: 7, ...(external.operatorId != null ? { operatorId: external.operatorId } : {}) }] : built.basket.paymentItems;
      built = { ...built, basket: { ...built.basket, ...(paymentItems ? { paymentItems } : {}), harici: { methodId: mealMethod.id, operatorId: external.operatorId } } };
    }
    // Token kablolu: ödeme sepetle gider (nakit 1, kart 3, yemek kartı 7 ve uygulaması): nakitte cihaz fişi hemen keser
    else if (s.okcProvider === 'tokenkablo' && s.okcTokenOdemeSecili && opts.odeme) {
      const method = opts.methodId ? db.select().from(schema.paymentMethods).where(eq(schema.paymentMethods.id, opts.methodId)).get() : null;
      const operatorId = opts.odeme === 'yemek' && method ? tokenOperatorFor(method.id, method.channel, s.okcOperatorMethods) : null;
      // POS'tan alınan yemek kartının uygulaması cihazda yoksa cihaz kartı çekmeden yalnız fiş keserdi (Token'ın "ÖKC
      // dışında alınan yemek kartı" yolu, §10): para alınmadan ödendi sayılmasın, sepet gitmeden söylenir
      const apps = kablo.connected ? kablo.state.paymentApps : [];
      if (operatorId != null && apps.length && !apps.includes(operatorId)) {
        throw new Error(
          `${method?.name ?? 'Bu yemek kartı'} uygulaması cihazda yüklü değil: gönderilirse cihaz kartı çekmeden fiş keser. Kartı telefondaki uygulamadan alın (Yönetim › Ödeme türleri › Tahsilat yolu “Telefondan”) ya da Token’a uygulamayı yükletin`,
        );
      }
      const type = opts.odeme === 'nakit' ? 1 : opts.odeme === 'kart' ? 3 : 7;
      built = { ...built, basket: { ...built.basket, paymentItems: [{ amount: built.amount, type, ...(operatorId != null ? { operatorId } : {}) }] } };
    }
    // Cihazın kabul etmeyeceği sepet (Pavo'da %0 KDV'li kalem gibi) kayıt yazılmadan reddedilir
    provider.validate?.(built.basket);
  } catch (e) {
    if (e instanceof KisimEksikError) {
      const token = s.okcProvider === 'tokenkablo' || s.okcProvider === 'tokenx';
      throw bad(kisimYokMesaji(e.rate, token ? (knownSections(s)?.sections ?? null) : null, { device: token ? 'token' : 'egitim' }), 'okc_kisim').sozlu(token ? 'hata.yazarkasa.kisimYok' : 'hata.yazarkasa.kisimEgitim', { oran: e.rate });
    }
    throw bad(ileti('hata.metin', { neden: e instanceof Error ? e.message : String(e) }), 'okc_basket');
  }
  const remaining = order.total - order.paid;
  if (built.amount > remaining) throw conflict(ileti('hata.yazarkasa.sepetAsiyor', { sepet: tl(built.amount), kalan: tl(remaining) }), 'okc_amount');

  // Kasa cihazı ağda arıyor: sepet yazılmadan söylenir (birkaç saniye sürer, bitince olayla ekranlar yenilenir)
  if (s.okcProvider === 'pavo' && aramaSuruyor()) throw conflict(ileti('hata.yazarkasa.araniyor'), 'okc_searching');

  const { okcProvider } = s;
  const now = Date.now();
  const kayit = {
    userId: actor.user.id,
    action: 'okc.send',
    orderId,
    entityId: basketId,
    amount: built.amount,
    message: `#${order.no} adisyon yazarkasaya gönderildi (${tl(built.amount)}, ${s.okcProvider === 'simulator' ? 'simülatör' : `${provider.label}, ${s.okcMode === 'anlik' ? 'kasada ödeme' : 'masada ödeme'}`})`,
  };
  // Sepet ve denetim satırı tek işlemde, cihaza gitmeden: gittikten sonra yazılamayan satır "kaydedilmedi" dedirtirdi
  tx((t) => {
    t.insert(schema.fiscalReceipts)
      .values({
        id: basketId,
        orderId,
        provider: okcProvider,
        mode: s.okcMode,
        terminalId: provider.terminalId(),
        status: 'gonderildi',
        amount: built.amount,
        items: built.lines,
        basket: opts.requestId ? { ...built.basket, istek: opts.requestId } : built.basket,
        sentBy: actor.user.id,
        storeCopy: opts.storeCopy ? 'bekliyor' : null,
        createdAt: now,
        updatedAt: now,
      })
      .run();
    new Effects().audit(t, kayit);
  });

  let unknown: string | null = null;
  if (provider.capabilities.transport === 'push') {
    try {
      await provider.send({ id: basketId, status: 'gonderildi', mode: s.okcMode, basket: built.basket, amount: built.amount });
    } catch (e) {
      const message = nedenOf(e);
      if (programHatasi(e)) sunucuHatasi('CIHAZ', '/okc/gonder', e);
      // Yanıt gelmediyse (zaman aşımı, bağlantı koptu) sepet cihaza ulaşmış olabilir: bekleyen kalır, adisyon kilitli
      // kalır ve durumu sorgulanır. Kesin retse sepet cihazda yoktur. Her iki durumda da yalnız hâlâ bekleyen sepet
      // güncellenir: sonuç (webhook) istek sürerken geldiyse işlenmiş sepet ezilmez (inceleme, 27 Eki 2026)
      const uncertain = (e as { uncertain?: unknown } | null)?.uncertain === true;
      const stillPending = and(eq(schema.fiscalReceipts.id, basketId), inArray(schema.fiscalReceipts.status, [...PENDING]));
      const satir = and(eq(schema.auditLog.action, 'okc.send'), eq(schema.auditLog.entityId, basketId));
      // KDV reddinde cihazın ham yanıtı sonuçta kalır: sepet sonradan kaldırılsa da ret bilinir (okc/kdv-ret.ts)
      const retSonucu = e instanceof PavoKdvRetHatasi ? { result: { status: 'cancelled', docKind: null, zNo: null, receiptNo: null, docId: null, payments: [], raw: e.response } satisfies FiscalResult } : {};
      const changed = tx((t) => {
        const n = t
          .update(schema.fiscalReceipts)
          .set(uncertain ? { error: `Gönderimin yanıtı alınamadı: ${message}`, updatedAt: Date.now() } : { status: 'hata', error: message, updatedAt: Date.now(), ...retSonucu })
          .where(stillPending)
          .run().changes;
        // Gönderimin satırı sonucuna uyar: yanıtı alınamadıysa bunu söyler, cihaza hiç gitmediyse ("gönderildi" yanlış) kalkar
        const gitmedi = !uncertain && (n > 0 || t.select({ s: schema.fiscalReceipts.status }).from(schema.fiscalReceipts).where(eq(schema.fiscalReceipts.id, basketId)).get()?.s === 'silindi');
        if (gitmedi) t.delete(schema.auditLog).where(satir).run();
        else if (n) t.update(schema.auditLog).set({ message: `${kayit.message}; cihazdan yanıt alınamadı (${message})` }).where(satir).run();
        return n;
      });
      if (changed) {
        // Adresi değişen cihaz bulunduysa hata geçmiştir; aranıyorsa "Son hata"ya asıl neden yazılır (kasiyere söylenen değil)
        const asil = e instanceof PavoAdresHatasi ? e.asil : message;
        if (asil) recordError(asil);
        if (e instanceof PavoKdvRetHatasi) {
          pavoKdvRetBildir(message, built.basket);
          // Kasiyer yalnız bilineni görür: satış reddedildi, cihazın sözü altında. "Fiş kesilmedi" ancak cihaza sorulup görüldüyse
          const hata = new HttpError(502, ileti(e.kesilmedi ? 'hata.yazarkasa.pavoRetKesilmedi' : 'hata.yazarkasa.pavoRet', { cihaz: message }), 'pavo_send');
          publish(orderId, 'okc.error', hata.message, actor.user.id);
          throw hata;
        }
        if (!uncertain) {
          // Cihaz ya da Token köprüsü yanıt vermedi, cihaz bağlı değil: kasiyere "POS cihazını kapatıp açın, sonra
          // Yeniden dene" (shared/pos-yonlendirme.ts). Öbür retler (sepeti almadı, KDV kısmı) olduğu gibi
          const shown = posYonlendirmesi(message);
          publish(orderId, 'okc.error', shown, actor.user.id);
          throw new HttpError(502, ileti('hata.yazarkasa.gonderilemedi', { neden: shown }), e instanceof TokenxError ? `tokenx_${e.code ?? 'hata'}` : e instanceof PavoError ? 'pavo_send' : e instanceof KabloError ? 'tokenkablo_send' : 'okc_send');
        }
        unknown = message;
      }
      // Gönderim sürerken sepet iptal sayıldı ve satış cihaza hiç gitmedi: "gönderildi" kaydı düşmez
      const now = changed || uncertain ? null : loadReceipt(basketId);
      if (now?.status === 'silindi') return receiptDTO(now);
    }
  }
  if (provider.poll) ensurePolling();
  if (unknown) {
    // Token X bulutuna ulaşılamadıysa (internet) cihazı kapatıp açmak çözmez: yönlendirme yalnız cihaz ve köprüde
    publish(orderId, 'okc.error', posYonlendirmesi('Yazarkasadan yanıt alınamadı; sepetin durumu sorgulanıyor', unknown), actor.user.id);
    throw new HttpError(
      502,
      ileti('hata.yazarkasa.yanitYok', { neden: unknown }),
      'okc_unknown',
    );
  }
  publish(orderId, 'okc.sent', undefined, actor.user.id);
  return receiptDTO(loadReceipt(basketId));
}

/**
 * Cihazdaki sepeti siler (ödeme alınmadıysa). `force`: internet ya da Token kesintisinde silme isteği gitmiyorsa
 * sepet yetkili onayıyla AsilPOS'ta iptal sayılır; yoksa adisyon ödenemez, iptal edilemez, gün kapanmaz (inceleme,
 * 26 Eki 2026). Cihazda yine de ödeme alınırsa geç gelen sonuç `okc.late_paid` alarmı verir.
 */
export async function cancelDeviceBasket(actor: Actor, receiptId: string, force = false): Promise<ReceiptDTO> {
  needDirect(actor, 'odeme.al');
  // Cihazın sonucu bellekte bekliyor (veritabanına yazılamadı, K-301): önce yeniden işlenir; olmazsa sepet iptal sayılmaz,
  // parası cihazda
  if (!bellektenYaz(receiptId)) throw alinmisOdeme();
  const r = loadReceipt(receiptId);
  // Cihazda fişi kesilmiş (eksik ödenmiş ya da AsilPOS'a işlenememiş) sepet silinmiş sayılmaz: fiş iptali ödemesini
  // geri alamaz, kalemleri ikinci fişe girerdi (inceleme, 27 Eki 2026). Yetkili onayı istenmeden reddedilir
  if (hasDocument(r)) throw unresolvedReceipt(r);
  if (!PENDING.includes(r.status as (typeof PENDING)[number]) && r.status !== 'hata') throw conflict(ileti('hata.yazarkasa.iptalEdilemez'));
  const approverId = force ? need(actor, 'odeme.iade', ileti('hata.yazarkasa.iptalSayOnay')) : null;
  let unreachable: string | null = null;
  const provider = providerFor(r.provider);
  if (r.provider !== 'simulator' && r.status !== 'hata') {
    try {
      if (!provider) throw new Error(`${r.provider} bağlantısı bu sürümde yok`);
      await provider.cancel(pendingOf(r));
    } catch (e) {
      // Pavo'da gün sonu sürüyor: cihaz meşgul ama ulaşılabilir, sepet "ulaşılamadı" diye iptal sayılmaz
      if (e instanceof PavoError && e.code === 'EOD_BUSY') throw conflict(ileti('hata.metin', { neden: e.message }), 'okc_busy');
      // Sepet bu arada ödendiyse ya da cihazda yoksa sonucu işlemek için durumu sorgula
      await refreshReceipt(r.id).catch(() => undefined);
      const message = nedenOf(e);
      const now = loadReceipt(r.id);
      settledMeanwhile(now);
      if (!PENDING.includes(now.status as (typeof PENDING)[number])) return receiptDTO(now);
      if (!force) throw new HttpError(502, ileti('hata.yazarkasa.silinemedi', { neden: message }), 'okc_delete');
      unreachable = message;
    }
  }
  // Yalnız hâlâ bekleyen ya da gönderilemeyen (sonucu olmayan hata) sepet silinmiş sayılır: silme sürerken gelen
  // "ödendi" ezilmez, belgesi kesilmiş hata sepeti hiç silinmez
  const fx = new Effects();
  const changed = tx((t) => {
    const n = t
      .update(schema.fiscalReceipts)
      .set({ status: 'silindi', error: unreachable ? `Cihaza ulaşılamadı, AsilPOS'ta iptal sayıldı: ${unreachable}` : null, updatedAt: Date.now() })
      .where(
        and(
          eq(schema.fiscalReceipts.id, r.id),
          or(
            inArray(schema.fiscalReceipts.status, [...PENDING]),
            and(eq(schema.fiscalReceipts.status, 'hata'), sql`coalesce(json_extract(${schema.fiscalReceipts.result}, '$.status'), '') <> 'paid'`),
          ),
        ),
      )
      .run().changes;
    if (!n) return 0;
    const order = loadOrder(t, r.orderId);
    fx.audit(
      t,
      unreachable
        ? {
            userId: actor.user.id,
            approverId,
            action: 'okc.force_cancel',
            severity: 'alarm',
            orderId: r.orderId,
            amount: r.amount,
            message: `#${order.no} adisyonun yazarkasa sepeti (${tl(r.amount)}) cihaza ulaşılamadan AsilPOS'ta iptal sayıldı. Cihazda ödeme alındıysa mali fişi cihazdan iptal edin`,
          }
        : { userId: actor.user.id, action: 'okc.delete', orderId: r.orderId, amount: r.amount, message: `#${order.no} adisyonun yazarkasa sepeti (${tl(r.amount)}) AsilPOS'tan iptal edildi` },
    );
    return n;
  });
  if (!changed) {
    const now = loadReceipt(r.id);
    settledMeanwhile(now);
    return receiptDTO(now);
  }
  fx.flush();
  publish(r.orderId, 'okc.cancelled', unreachable ? "Cihaza ulaşılamadı; sepet AsilPOS'ta iptal sayıldı" : 'Cihaz sepeti iptal edildi', actor.user.id);
  return receiptDTO(loadReceipt(r.id));
}

function completedReceipts(orderId: string): ReceiptRow[] {
  return db
    .select()
    .from(schema.fiscalReceipts)
    .where(and(eq(schema.fiscalReceipts.orderId, orderId), eq(schema.fiscalReceipts.status, 'tamamlandi')))
    .all();
}

/**
 * Adisyonun ödenmiş kısmının KDV oranına göre brütü ve cihaza giden servis: cihaz fişleri gönderilen sepetten
 * (fişin iade edilmemiş ödemesi kadar), AsilPOS'ta kalem seçerek alınan ödemeler kalemlerin bugünkü payıyla
 * oranlara bölünür. Bütün adisyon sepeti bunu AsilPOS'un KDV dökümüne tamamlar (inceleme, 27 Eki 2026).
 */
function priorOf(orderId: string, items: { id: string; qty: number; kdvRate: number }[], totals: OrderTotals): { byRate: Record<string, number>; service: number } {
  const live = orderPayments(db, orderId).filter((p) => !p.refundedAt);
  const byRate: Record<string, number> = {};
  let service = 0;
  const add = (amount: number, weights: Record<string, number>) => {
    const keys = Object.keys(weights);
    allocate(amount, keys.map((k) => weights[k])).forEach((v, i) => (byRate[keys[i]] = (byRate[keys[i]] ?? 0) + v));
  };
  const deviceIds = new Set<string>();
  for (const r of completedReceipts(orderId)) {
    for (const id of r.paymentIds) deviceIds.add(id);
    const paid = live.filter((p) => r.paymentIds.includes(p.id)).reduce((a, p) => a + p.amount, 0);
    if (paid <= 0) continue;
    // Fişin ödemesinin bir kısmı AsilPOS'ta iade edildiyse kalan ödeme fişin oranlarına bölünür
    const sent = basketByRate(r.basket as TokenxBasket);
    add(paid, sent.byRate);
    service += paid === r.amount ? sent.service : allocate(paid, [sent.service, r.amount - sent.service])[0];
  }
  for (const p of live) {
    if (deviceIds.has(p.id) || !p.items?.length) continue;
    const weights: Record<string, number> = {};
    for (const sel of p.items) {
      const it = items.find((i) => i.id === sel.itemId);
      if (!it || it.qty <= 0) continue;
      weights[String(it.kdvRate)] = (weights[String(it.kdvRate)] ?? 0) + ((totals.lineNet[it.id] ?? 0) * sel.qty) / it.qty;
    }
    if (Object.keys(weights).length) add(p.amount, weights);
  }
  return { byRate, service };
}

/**
 * Cihaz dışı yemek kartının sepeti (`basket.harici`): cihazın yemek kartı ödemesi kasada seçilen türe yazılır (operatörü
 * gönderilenle aynıysa ya da cihaz operatör vermediyse). Tür kapatılmış ya da yemek kartı değilse eşlemeye düşer
 */
function externalMethodFor(basket: unknown, p: { kind: MethodKind; operatorId: number | null }): string | null {
  const hint = (basket as FiscalBasket | null)?.harici;
  if (!hint || p.kind !== 'yemek') return null;
  if (p.operatorId != null && hint.operatorId != null && p.operatorId !== hint.operatorId) return null;
  const m = db.select().from(schema.paymentMethods).where(eq(schema.paymentMethods.id, hint.methodId)).get();
  return m && m.active && m.kind === 'yemek' ? m.id : null;
}

function methodFor(kind: MethodKind, operatorId: number | null, provider?: string): string | null {
  const methods = db.select().from(schema.paymentMethods).where(eq(schema.paymentMethods.active, true)).all();
  if (kind === 'yemek' && operatorId != null) {
    // Pavo'da no cihazın ödeme aracıdır (kendi eşlemesi), Token'da yemek kartı operatörü
    const s = getSettings();
    const mapped = (provider === 'pavo' ? s.okcPavoMediatorMethods : s.okcOperatorMethods)[String(operatorId)];
    if (mapped && methods.some((m) => m.id === mapped)) return mapped;
    // Token: elle eşlenmemişse kanalından (Multinet 1002, Pluxee 1004...)
    if (provider !== 'pavo') {
      const byChannel = methods.find((m) => m.kind === 'yemek' && m.channel != null && TOKEN_MEAL_OPERATORS[m.channel] === operatorId);
      if (byChannel) return byChannel.id;
    }
  }
  const byKind = methods.filter((m) => m.kind === kind).sort((a, b) => a.sort - b.sort)[0];
  if (byKind) return byKind.id;
  return methods.find((m) => m.kind === 'diger' || m.zField === 'other')?.id ?? null;
}

type ResultSource = 'webhook' | 'sorgu' | 'simulator' | 'cihaz';
const belgeAdi = (tur: DocKind) => cevir('tr', BELGE_ADI[tur]);

/** Token sonucunu işler (webhook, sorgu, eğitim cihazı); ortak sonuca çevirip `applyResult`'a verir */
export function applySale(receiptId: string, sale: TokenxSale, source: ResultSource, by?: { userId: string; approverId: string | null }) {
  const r = db.select().from(schema.fiscalReceipts).where(eq(schema.fiscalReceipts.id, receiptId)).get();
  if (!r) return;
  applyResult(receiptId, fromTokenxSale(sale, r.amount), source, by);
}

/**
 * Cihaz sonucunu işler (her sağlayıcı). Aynı sonuç birden çok kez gelebilir; işlem tekrarlanmaz.
 * paid = ödendi ve belge kesildi, cancelled = cihazda vazgeçildi, voided = belge cihazda iptal edildi.
 */
export function applyResult(receiptId: string, result: FiscalResult, source: ResultSource, by?: { userId: string; approverId: string | null }) {
  try {
    sonucuIsle(receiptId, result, source, by);
  } catch (e) {
    // Fişin cihazdaki iptali yazılamadı: hatırlanır, yazılana dek yeniden denenir (cihaz bir daha söylemeyebilir). "Ödendi"si
    // de bellekteyse bekleyen artık iptaldir
    if (result.status === 'voided') {
      if (bellekteIptalEt(receiptId, () => sonucuIsle(receiptId, result, source, by))) {
        console.error('[okc] fiş iptali veritabanına yazılamadı; bellekte tutuluyor', e);
        sunucuHatasi('CIHAZ', '/okc/sonuc', e);
      }
      bellegiYazdirDur();
    }
    throw e;
  }
}

function sonucuIsle(receiptId: string, result: FiscalResult, source: ResultSource, by?: { userId: string; approverId: string | null }) {
  const r = db.select().from(schema.fiscalReceipts).where(eq(schema.fiscalReceipts.id, receiptId)).get();
  if (!r) return;
  const now = Date.now();
  const fx = new Effects();
  const doc = [result.zNo != null ? `Z${result.zNo}` : '', result.receiptNo != null ? `${belgeAdi(result.docKind ?? 'okc_fis')} ${result.receiptNo}` : '', result.docId ? `${belgeAdi(result.docKind ?? 'e_arsiv')} ${result.docId}` : '']
    .filter(Boolean)
    .join(' ');

  const stored = r.result as Partial<FiscalResult> | null;
  if (result.status === 'paid') {
    // Fişin cihazdaki iptali yazılmayı bekliyor: bir sepet bir kez ödenir, bu eski "ödendi"nin tekrarıdır. Önce iptal yazılır
    if (bellekteIptalMi(r.id)) return void bellektenYaz(r.id);
    // Aynı "ödendi" ikinci kez: işlenmiş (ya da işlenip hataya düşmüş) sonuç tekrarlanmaz. Fişi iptal edilmiş
    // sepete gelen "ödendi" de eski sonucun tekrarıdır (bir sepet bir kez ödenir)
    if (r.status === 'tamamlandi' || hasDocument(r) || r.status === 'fis_iptal') return bellektenKaldir(r);
    if (r.status === 'iptal' || r.status === 'silindi') {
      // Bu sepet için geç gelen "ödendi" zaten bildirildi
      if (stored?.status === 'paid') return bellektenKaldir(r);
      // İptal sayılan sepete geç gelen "ödendi": adisyon kendiliğinden yeniden kapanmaz, yönetici bakar. Sonuç (Z ve
      // fiş no) sepette saklanır: tekrarı yeni alarm vermez, sonradan gelen fiş iptali belgenin kesildiğini bilir
      const alinan = cihazOdemeleri(r, result).reduce((a, p) => a + p.amount, 0);
      const u = yazilamayan(r, alinan);
      try {
        tx((t) => {
          t.update(schema.fiscalReceipts)
            .set({ result: uyariliSonuc(result, { ...u, at: now }), zNo: result.zNo, receiptNo: result.receiptNo, updatedAt: now })
            .where(eq(schema.fiscalReceipts.id, r.id))
            .run();
          fx.audit(t, {
            userId: by?.userId ?? null,
            action: 'okc.late_paid',
            severity: 'alarm',
            orderId: r.orderId,
            amount: r.amount,
            message: `Yazarkasada iptal sayılan sepet için "ödendi" bildirimi geldi (${tl(r.amount)}${doc ? `, ${doc}` : ''}, ${source})${alinan < r.amount ? `; cihazda alınan ${tl(alinan)}, kalanı ödemesiz` : ''}; cihazdaki fişi kontrol edin`,
          });
        });
      } catch (e) {
        bellekteBeklet(r, result, u, e, now);
        return;
      }
      // Para cihazda alındı, adisyona yazılmadı: her ekranda görünür (K-301). Bellekten yazıldıysa olay o zaman çıktı
      if (!bellektenSil(r.id)) uyariOlayi(fx, r, u.kod, uyariMetni(u), { tutar: u.tutar });
      fx.flush();
      return;
    }
    const sender = r.sentBy ? db.select().from(schema.users).where(eq(schema.users.id, r.sentBy)).get() : null;
    const userId = sender?.id ?? 'sistem';
    const payments = cihazOdemeleri(r, result).map((p) => ({ ...p, note: `Yazarkasa${doc ? ` ${doc}` : ''}` }));
    const gap = r.amount - payments.reduce((a, p) => a + p.amount, 0);
    if (gap > 0) {
      applyUnderpaid(r, result, payments, gap, userId, source, doc);
      return;
    }
    // `try` yalnız yazma işlemi: ondan sonra (olay, ödeme adları) çıkan hata "ödeme yazılamadı" değildir, ödeme yazılmıştır
    let res: ReturnType<typeof addExternalPayments>;
    try {
      res = tx((t) => {
        const out = addExternalPayments(t, userId, fx, r.orderId, { payments, items: r.items, fis: r.items });
        t.update(schema.fiscalReceipts)
          .set({ status: 'tamamlandi', zNo: result.zNo, receiptNo: result.receiptNo, result, paymentIds: out.paymentIds, completedAt: now, updatedAt: now, error: null })
          .where(eq(schema.fiscalReceipts.id, r.id))
          .run();
        fx.audit(t, {
          userId,
          action: 'okc.paid',
          orderId: r.orderId,
          amount: r.amount,
          message: `#${out.order.no} yazarkasada ödendi: ${tl(r.amount)}${doc ? `, ${doc}` : ''} (${source})`,
        });
        return out;
      });
    } catch (e) {
      islenemedi(r, result, r.amount, e, now);
      return;
    }
    bellektenSil(r.id);
    // Cihazın gerçek ödemeleri olayla gider: sonuç ekranı para üstünü AsilPOS'taki seçimden değil bundan hesaplar.
    // Fişin kimliği de gider: kasa ekranı işyeri nüshasını onunla alır (store-copy.ts). Gönderimin
    // kimliği (`istek`) ve fişin tutarı: gönderen ekran kendi sepetini tanır, başkasının sonucunu kendi tutarıyla yazmaz
    const methods = new Map(db.select({ id: schema.paymentMethods.id, kind: schema.paymentMethods.kind, name: schema.paymentMethods.name }).from(schema.paymentMethods).all().map((m) => [m.id, m]));
    const { istek } = (r.basket ?? {}) as { istek?: string };
    const paid = payments.map((p) => ({ kind: methods.get(p.methodId)?.kind ?? 'diger', name: methods.get(p.methodId)?.name ?? 'Yazarkasa', amount: p.amount }));
    fx.emit({ topic: 'okc', kind: 'okc.paid', orderId: r.orderId, receiptId: r.id, message: res.closed ? 'Yazarkasada ödendi, adisyon kapandı' : 'Yazarkasada ödendi', paid, tutar: r.amount, ...(istek ? { istek } : {}) });
    fx.flush();
    return;
  }

  if (result.status === 'voided') {
    if (r.status === 'fis_iptal') return bellektenKaldir(r);
    // Belge kesilmişti: tamamlanan, cihazda kapanıp AsilPOS'a tam işlenemeyen (hata), iptal sayıldıktan sonra "ödendi"
    // bildirimi gelen ya da "ödendi"si veritabanına yazılamayıp bellekte bekleyen sepet. AsilPOS'a işlenmiş ödemesi olan sepet her durumda belgelidir: fiş iptali o
    // ödemeleri geri alır (eski kayıtta belgeli hata sepeti "silindi" olmuş olabilir; inceleme, 27 Eki 2026)
    const documented = r.status === 'tamamlandi' || hasDocument(r) || r.paymentIds.length > 0 || stored?.status === 'paid' || bellekteMi(r.id);
    const pending = PENDING.includes(r.status as (typeof PENDING)[number]) || (r.status === 'hata' && !stored);
    // Fiş kesilmemiş, zaten kapanmış sepete aynı iptal ikinci kez geldi: işlem ve kayıt tekrarlanmaz
    if (!documented && !pending && stored?.status === 'voided') return;
    // Elle işlenen ödeme (K-301, "Başka yoldan aldım") de fişin parasıdır: müşteriye döndü, fişle birlikte geri alınır
    const elle = elleOdemeleri(db, r);
    // Elle işleme notu sonuçla kalır: aynı ödemede parası olan öbür fiş de iptal edilince ödeme bütünüyle geri alınır
    const sonuc = elleNotu(stored).length ? { ...result, uyariElle: elleNotu(stored) } : result;
    const closedDay = documented ? closedDayOf(r) : null;
    if (closedDay) {
      // Kapanmış günün Z'si değişmez: ödeme o günden geri alınmaz, adisyon o günde açılmaz. İade bugünün işidir,
      // yönetici alarmı görür ve parayı geri verdiyse bugünün kasasından çıkış olarak işler (inceleme, 27 Eki 2026)
      tx((t) => {
        t.update(schema.fiscalReceipts)
          .set({ status: 'fis_iptal', result: sonuc, error: `Fiş ${closedDay.date} gününe ait; gün kapandığı için ödeme AsilPOS'ta geri alınmadı`, updatedAt: now })
          .where(eq(schema.fiscalReceipts.id, r.id))
          .run();
        const order = loadOrder(t, closedDay.orderId);
        fx.audit(t, {
          userId: by?.userId ?? null,
          approverId: by?.approverId ?? null,
          action: 'okc.void_closed_day',
          severity: 'alarm',
          orderId: order.id,
          amount: r.amount,
          message: `#${order.no} adisyonun ${closedDay.date} tarihli yazarkasa fişi (${tl(r.amount)}) cihazda iptal edildi; gün kapandığı için ödeme AsilPOS'ta geri alınmadı. Müşteriye iade yapıldıysa bugünün kasasından çıkış olarak işleyin`,
        });
      });
      // Gövdedeki yazarkasa belgeleri (okc.voided, okc.card) ve kart kıyası (bankPos.dayCard) değişti: gün paketi
      // lafmaliyet'e yeniden gider, saveEod gibi (inceleme, 24 Kas 2026)
      try {
        enqueueDay(closedDay.dayId);
      } catch (e) {
        console.warn('[okc] kapanmış gün fiş iptali lafmaliyet', e instanceof Error ? e.message : e);
      }
    } else if (documented) {
      tx((t) => {
        const out = refundExternalPayments(t, by?.userId ?? null, fx, [...r.paymentIds, ...elle.geri], 'Yazarkasada fiş iptal edildi');
        t.update(schema.fiscalReceipts).set({ status: 'fis_iptal', result: sonuc, updatedAt: now }).where(eq(schema.fiscalReceipts.id, r.id)).run();
        for (const id of new Set([r.orderId, ...out.orders.map((o) => o.order.id)])) uyarilariTazele(t, fx, id, true);
        const target = out.orders[0]?.order ?? loadOrder(t, r.orderId);
        const reopened = out.orders.some((o) => o.reopened);
        fx.audit(t, {
          userId: by?.userId ?? null,
          approverId: by?.approverId ?? null,
          action: 'okc.void',
          severity: 'alarm',
          orderId: target.id,
          amount: r.amount,
          message: elle.kalan
            ? `#${target.no} adisyonun yazarkasa fişi (${tl(r.amount)}) iptal edildi; elle işlenen ${tl(elle.kalan)} başka parayla aynı ödemede olduğu için geri alınmadı. O ödemeyi adisyondan iptal edip kalanını yeniden alın`
            : out.refunded
            ? `#${target.no} adisyonun yazarkasa fişi iptal edildi; ${tl(out.refunded)} ödeme geri alındı${reopened ? ' ve adisyon yeniden açıldı' : ''}`
            : r.paymentIds.length || elleNotu(stored).length
              ? `#${target.no} adisyonun yazarkasa fişi (${tl(r.amount)}) iptal edildi; ödemesi AsilPOS'ta zaten iptal edilmişti, adisyon değişmedi`
              : `#${target.no} adisyonun yazarkasa fişi (${tl(r.amount)}) iptal edildi; AsilPOS'a işlenmiş ödemesi yoktu, adisyon değişmedi`,
        });
      });
    } else if (pending) {
      // Belge kesilmemiş, bekleyen (ya da gönderilemeyen) sepet için iptal: sepet kapanır, ödeme yok
      tx((t) => {
        t.update(schema.fiscalReceipts).set({ status: 'iptal', result, updatedAt: now }).where(eq(schema.fiscalReceipts.id, r.id)).run();
        fx.audit(t, {
          userId: by?.userId ?? null,
          approverId: by?.approverId ?? null,
          action: 'okc.cancelled',
          orderId: r.orderId,
          amount: r.amount,
          message: `#${loadOrder(t, r.orderId).no} adisyonun yazarkasa sepeti (${tl(r.amount)}) cihazda iptal edildi; fiş kesilmemişti (${source})`,
        });
      });
    } else {
      // AsilPOS'ta silinen ya da cihazda vazgeçilen sepete fiş iptali geldi: durum değişmez (AsilPOS'un iptali kalır).
      // "Ödendi" bildirimi hiç ulaşmadıysa cihazda fiş kesilip iptal edilmiş olabilir; bir kez not düşülür, sonuç
      // saklanır ki tekrarı yeni kayıt yazmasın
      tx((t) => {
        t.update(schema.fiscalReceipts).set({ result, updatedAt: now }).where(eq(schema.fiscalReceipts.id, r.id)).run();
        fx.audit(t, {
          userId: by?.userId ?? null,
          approverId: by?.approverId ?? null,
          action: 'okc.void',
          severity: 'uyari',
          orderId: r.orderId,
          amount: r.amount,
          message: `#${loadOrder(t, r.orderId).no} adisyonun ${r.status === 'silindi' ? "AsilPOS'ta iptal sayılan" : 'cihazda vazgeçilen'} yazarkasa sepeti (${tl(r.amount)}) için fiş iptali bildirimi geldi; AsilPOS'a işlenmiş ödemesi yok, adisyon değişmedi (${source})`,
        });
      });
    }
    // Bellekte bekleyen "ödendi" yeniden işlenmez: para cihazda geri verildi
    bellektenSil(r.id);
    fx.emit({ topic: 'okc', kind: 'okc.void', orderId: r.orderId, message: elle.kalan && !closedDay ? iletiMetni(ileti('hata.yazarkasa.iptalElle', { tutar: tl(elle.kalan) })) : 'Yazarkasada fiş iptal edildi' });
    fx.flush();
    return;
  }

  // Cihazda vazgeçildi: yalnız bekleyen sepet kapanır (işlenmiş ya da iptal sayılmış sepet değişmez)
  if (!PENDING.includes(r.status as (typeof PENDING)[number])) return;
  // Kasiyer beklemeden sonra gelen KDV reddi (kod 224): kimse vazgeçmedi, cihaz satışı almadı
  const ret = r.provider === 'pavo' ? hamRet(result) : null;
  tx((t) => {
    t.update(schema.fiscalReceipts).set({ status: 'iptal', result, updatedAt: now, ...(ret ? { error: ret } : {}) }).where(eq(schema.fiscalReceipts.id, r.id)).run();
    fx.audit(t, {
      userId: by?.userId ?? null,
      action: 'okc.cancelled',
      orderId: r.orderId,
      amount: r.amount,
      message: `#${loadOrder(t, r.orderId).no} adisyonun yazarkasa sepeti (${tl(r.amount)}) cihazda ödenmeden kapatıldı (${source})`,
    });
  });
  if (ret) {
    recordError(ret);
    pavoKdvRetBildir(ret, r.basket);
    fx.emit({ topic: 'okc', kind: 'okc.error', orderId: r.orderId, message: iletiMetni(ileti('hata.yazarkasa.pavoRet', { cihaz: ret })) });
  } else fx.emit({ topic: 'okc', kind: 'okc.cancelled', orderId: r.orderId, message: 'Cihazda ödemeden vazgeçildi' });
  fx.emit({ topic: 'orders', kind: 'okc.cancelled', orderId: r.orderId });
  fx.flush();
}

/** Cihazda belge kesildi ama AsilPOS'a tam işlenemedi (hata durumunda, sonuç saklı) */
function hasDocument(r: ReceiptRow): boolean {
  return r.status === 'hata' && (r.result as Partial<FiscalResult> | null)?.status === 'paid';
}

function unresolvedReceipt(r: ReceiptRow, meanwhile = false) {
  // Para cihazda alındı, adisyona yazılamadı: "kalanı kasadan alın" denmez, ikinci kez alınırdı (K-301)
  if (alinmisOdemeSonucu(r.result)) return alinmisOdeme();
  if (cihazdaAlinmis(r.result)) return conflict(ileti('hata.yazarkasa.alinmisSilinmez'), 'okc_unresolved');
  return conflict(
    ileti(meanwhile ? 'hata.yazarkasa.buAradaFis' : 'hata.yazarkasa.fisKesildi'),
    'okc_unresolved',
  );
}

/** Sepet iptali sürerken sonuç geldiyse (ödendi ya da belgeli hata) iptal başarılı sayılmaz */
function settledMeanwhile(now: ReceiptRow) {
  if (now.status === 'tamamlandi') throw conflict(ileti('hata.yazarkasa.buAradaOdendi'), 'okc_paid');
  if (hasDocument(now)) throw unresolvedReceipt(now, true);
}

/**
 * Cihaz belgeyi sepet tutarıyla kesti ama ödemelerin bir kısmının AsilPOS'ta karşılığı yok (ikram, ödemesiz ya da
 * eşlenmemiş tür). Alınan ödemeler tutar olarak işlenir (kasa sayımı doğru kalsın, fiş iptali onları geri alsın);
 * kalemler ödenmiş sayılmaz, sepet hataya düşer ve yöneticiye alarm gider. Bu adisyon kalan çözülene kadar cihaza
 * yeniden gönderilmez: aynı kalemler ikinci fişe girerdi (inceleme, 27 Eki 2026).
 */
function applyUnderpaid(
  r: ReceiptRow,
  result: FiscalResult,
  payments: { methodId: string; amount: number; note: string }[],
  gap: number,
  userId: string,
  source: ResultSource,
  doc: string,
) {
  const now = Date.now();
  const fx = new Effects();
  try {
    tx((t) => {
      const out = payments.length ? addExternalPayments(t, userId, fx, r.orderId, { payments, items: [], fis: r.items }) : { order: loadOrder(t, r.orderId), paymentIds: [] as string[] };
      t.update(schema.fiscalReceipts)
        .set({
          status: 'hata',
          zNo: result.zNo,
          receiptNo: result.receiptNo,
          result: uyariliSonuc(result, { kod: 'K-302', at: now, tutar: gap }),
          paymentIds: out.paymentIds,
          completedAt: now,
          updatedAt: now,
          error: `Cihazda ${tl(gap)} ödemesiz kapandı (ikram, ödemesiz ya da eşlenmemiş tür); kalemler ödenmiş sayılmadı`,
        })
        .where(eq(schema.fiscalReceipts.id, r.id))
        .run();
      fx.audit(t, {
        userId,
        action: 'okc.underpaid',
        severity: 'alarm',
        orderId: r.orderId,
        amount: gap,
        message: `#${out.order.no} adisyon yazarkasada ${tl(r.amount)} fişle kapandı${doc ? ` (${doc})` : ''} ama ${tl(gap)} için AsilPOS'ta karşılığı olan ödeme yok (ikram, ödemesiz ya da eşlenmemiş tür; ${source}). Kalanı kasadan alın ya da fişi cihazdan iptal edin`,
      });
    });
  } catch (e) {
    islenemedi(r, result, r.amount - gap, e, now);
    return;
  }
  bellektenSil(r.id);
  uyariOlayi(fx, r, 'K-302', eksikMetni(gap), { tutar: gap });
  fx.flush();
}

/** Cihazın sonucundaki ödemeler sepet tutarına kırpılır ve AsilPOS türlerine çevrilir; karşılığı olmayan tür (ikram) düşer */
function cihazOdemeleri(r: ReceiptRow, result: FiscalResult) {
  return clampPayments(result.payments, r.amount)
    .map((p) => ({ methodId: externalMethodFor(r.basket, p) ?? methodFor(p.kind, p.operatorId, r.provider), amount: p.amount }))
    .filter((p): p is { methodId: string; amount: number } => !!p.methodId);
}

/** Yazılamayan sonucun uyarısı: cihaz para aldıysa K-301 ve aldığı tutar; hiç almadıysa (hepsi ikram) K-302 ve fişin tutarı */
const yazilamayan = (r: ReceiptRow, alinan: number): { kod: ParaUyariKodu; tutar: number } => (alinan > 0 ? { kod: 'K-301', tutar: alinan } : { kod: 'K-302', tutar: r.amount });
const eksikMetni = (tutar: number) => `Yazarkasada ${tl(tutar)} ödemesiz kapandı; adisyonu kontrol edin`;
const uyariMetni = (u: { kod: ParaUyariKodu; tutar: number }, kayit?: number) => (u.kod === 'K-301' ? kodluMetin('tr', 'K-301', { kayit }) : eksikMetni(u.tutar));

/**
 * Cihaz parayı aldı ama ödeme adisyona yazılamadı (K-301). Uyarı fişin sonucuna yazılır ve bir yetkili kapatana kadar
 * bütün ekranlarda durur (okc/para-uyarisi.ts). İş kuralının nedeni (gün kapalı, tutar fazla) olduğu gibi yazılır; başka
 * hatanın ham metni ekrana ve denetim kaydına çıkmaz, hata kaydına gider. Bu yazma da olmazsa uyarı bellekte bekler
 */
function islenemedi(r: ReceiptRow, result: FiscalResult, alinan: number, e: unknown, now: number) {
  const u = yazilamayan(r, alinan);
  const kayit = bellekteMi(r.id) ? undefined : hataSatiri(e, u.kod);
  const neden = e instanceof HttpError ? e.message : ISLENEMEDI_NEDENI;
  const fx = new Effects();
  try {
    tx((t) => {
      t.update(schema.fiscalReceipts)
        .set({ status: 'hata', result: uyariliSonuc(result, { ...u, at: now, kayit }), error: u.kod === 'K-301' ? `Ödeme alındı ama AsilPOS'a işlenemedi: ${neden}` : `Fiş kesildi ama AsilPOS'a işlenemedi: ${neden}`, updatedAt: now })
        .where(eq(schema.fiscalReceipts.id, r.id))
        .run();
      fx.audit(t, { action: 'okc.apply_failed', severity: 'alarm', orderId: r.orderId, amount: r.amount, message: `Yazarkasada ${tl(r.amount)} ${alinan < r.amount ? `fiş kesildi (alınan ${tl(alinan)})` : 'ödendi'} ama AsilPOS'a işlenemedi: ${neden}` });
    });
  } catch (yazma) {
    bellekteBeklet(r, result, u, yazma, now, kayit);
    return;
  }
  // Bellekten yazıldıysa uyarı ekranlarda zaten var: olay o zaman çıktı
  if (!bellektenSil(r.id)) uyariOlayi(fx, r, u.kod, uyariMetni(u, kayit), { kayit, tutar: u.tutar });
  fx.flush();
}

/** Ödemeyi yazamayan hata, hata kaydına bir kez */
function hataSatiri(e: unknown, kod: ParaUyariKodu): number | undefined {
  console.error('[okc] ödeme adisyona yazılamadı', e);
  return sunucuHatasi('CIHAZ', '/okc/sonuc', e, kod).kayit;
}

/**
 * Uyarı veritabanına da yazılamadı (disk dolu, veritabanı kilitli): cihazın sonucuyla bellekte bekler, ekranlar onu oradan
 * görür, ödeme alınmaz. 30 sn'de bir ve "Anladım"da yeniden işlenir; yazılınca bellekten çıkar
 */
function bellekteBeklet(r: ReceiptRow, result: FiscalResult, u: { kod: ParaUyariKodu; tutar: number }, yazma: unknown, now: number, kayit = bellekteMi(r.id) ? undefined : hataSatiri(yazma, u.kod)) {
  const no = adisyonOzeti(r.orderId).no;
  const ilk = bellegeYaz({ id: r.id, orderId: r.orderId, no: no ?? null, ...u, islenecek: null, at: now, kayit: kayit ?? null }, () => applyResult(r.id, result, 'sorgu'));
  if (!ilk) return;
  console.error('[okc] para uyarısı veritabanına yazılamadı; bellekte tutuluyor', yazma);
  bellegiYazdirDur();
  const fx = new Effects();
  uyariOlayi(fx, r, u.kod, uyariMetni(u, kayit), { kayit, tutar: u.tutar });
  fx.flush();
}

/** Fişin sonucu veritabanında belli: bellekteki uyarı (varsa) kalkar, ekranlar listeyi yeniler */
function bellektenKaldir(r: Pick<ReceiptRow, 'id' | 'orderId'>) {
  if (!bellektenSil(r.id)) return;
  const fx = new Effects();
  fx.emit({ topic: 'okc', kind: 'okc.uyari_kapandi', orderId: r.orderId });
  fx.flush();
}

/** İş kuralı dışındaki hatanın ekrandaki nedeni; asıl metin hata kaydında */
const ISLENEMEDI_NEDENI = 'kasa programında bir sorun oldu';

/** Fişin (iade edilmemiş, elle işlenen dahil) ödemelerinden biri açık gün dışındaysa o günün tarihi ve ödemenin adisyonu */
function closedDayOf(r: ReceiptRow): { dayId: string; date: string; orderId: string } | null {
  const odemeler = [...r.paymentIds, ...elleOdemeleri(db, r).hepsi];
  if (!odemeler.length) return null;
  const day = getOpenDay(db);
  const live = db
    .select({ dayId: schema.payments.dayId, orderId: schema.payments.orderId, refundedAt: schema.payments.refundedAt })
    .from(schema.payments)
    .where(inArray(schema.payments.id, odemeler))
    .all()
    .filter((p) => !p.refundedAt);
  const old = live.find((p) => p.dayId !== day?.id);
  if (!old) return null;
  const date = db.select({ date: schema.businessDays.date }).from(schema.businessDays).where(eq(schema.businessDays.id, old.dayId)).get()?.date ?? '?';
  return { dayId: old.dayId, date, orderId: old.orderId ?? r.orderId };
}

export function setLock(receiptId: string, locked: boolean, by?: string | null) {
  const r = db.select().from(schema.fiscalReceipts).where(eq(schema.fiscalReceipts.id, receiptId)).get();
  if (!r || !PENDING.includes(r.status as (typeof PENDING)[number])) return;
  db.update(schema.fiscalReceipts)
    .set({ status: locked ? 'kilitli' : 'gonderildi', lockedBy: locked ? (by ?? null) : null, updatedAt: Date.now() })
    .where(eq(schema.fiscalReceipts.id, receiptId))
    .run();
  publish(r.orderId, locked ? 'okc.locked' : 'okc.unlocked', locked ? 'Sepet cihazda açıldı' : undefined);
}

/** Sepetin durumunu sağlayıcıdan sorgular (webhook ulaşmadığında). */
export async function refreshReceipt(receiptId: string) {
  const r = loadReceipt(receiptId);
  const provider = providerFor(r.provider);
  if (!provider?.poll || !provider.configured() || !PENDING.includes(r.status as (typeof PENDING)[number])) return receiptDTO(r);
  const out = await provider.poll(pendingOf(r)).catch(deviceError);
  const stillPending = and(eq(schema.fiscalReceipts.id, r.id), inArray(schema.fiscalReceipts.status, [...PENDING]));
  if (out.kind === 'result') applyResult(r.id, out.result, 'sorgu');
  else if (out.kind === 'deleted' || out.kind === 'missing') {
    // Silindi: sepet cihazdan kaldırıldı. Yok: yanıtı alınamayan gönderim cihaza hiç ulaşmamış; adisyonun kilidi açılır
    const deleted = out.kind === 'deleted';
    const fx = new Effects();
    const changed = tx((t) => {
      const n = t
        .update(schema.fiscalReceipts)
        .set(deleted ? { status: 'silindi', updatedAt: Date.now() } : { status: 'hata', error: `Sepet cihaza ulaşmadı${r.error ? ` (${r.error})` : ''}`, updatedAt: Date.now() })
        .where(stillPending)
        .run().changes;
      if (n) {
        const no = loadOrder(t, r.orderId).no;
        fx.audit(t, {
          action: deleted ? 'okc.cancelled' : 'okc.not_delivered',
          severity: deleted ? 'info' : 'uyari',
          orderId: r.orderId,
          amount: r.amount,
          message: deleted ? `#${no} adisyonun yazarkasa sepeti (${tl(r.amount)}) cihazdan silindi (sorgu)` : `#${no} adisyonun yazarkasa sepeti (${tl(r.amount)}) cihaza ulaşmadı; adisyon kasadan alınabilir`,
        });
      }
      return n;
    });
    fx.flush();
    if (changed) publish(r.orderId, deleted ? 'okc.cancelled' : 'okc.error', deleted ? 'Sepet cihazdan silindi' : 'Sepet cihaza ulaşmadı; hesabı yeniden gönderin ya da kasadan alın');
  } else if (out.locked !== (r.status === 'kilitli')) setLock(r.id, out.locked, out.lockedBy);
  return receiptDTO(loadReceipt(r.id));
}

/** Durumu sorgulanabilen sağlayıcılar (sorgu döngüsü yalnız bunların sepetlerine bakar) */
const POLLED = ['tokenx', 'tokenkablo', 'pavo'] as const;

// ─── Sorgulama döngüsü ──────────────────────────────────────────────────────

let pollTimer: NodeJS.Timeout | null = null;
let polling = false;

/** 8 saatten eski bekleyen sepet kendiliğinden sorgulanmaz (elle yenilenir); yalnız onlar kaldıysa döngü durur */
const POLL_MAX_AGE_MS = 8 * 3600_000;

/** Pavo'nun adresi değişince eski sepetler de bu ana dek sorulur (`pavoSepetleriniSor`) */
let pavoHepsiSon = 0;

/** Kendiliğinden sorgulanan sepetler: sorgulanabilir sağlayıcı, bekliyor, 8 saatten yeni (adresi az önce değişen Pavo'da hepsi) */
const polledNow = () => {
  const now = Date.now();
  const yeni = gt(schema.fiscalReceipts.createdAt, now - POLL_MAX_AGE_MS);
  return and(
    inArray(schema.fiscalReceipts.provider, [...POLLED]),
    inArray(schema.fiscalReceipts.status, [...PENDING]),
    now < pavoHepsiSon ? or(yeni, eq(schema.fiscalReceipts.provider, 'pavo')) : yeni,
  );
};

/**
 * Pavo'ya yeni adresinde ulaşılacak: sonucu beklenen sepetler hemen sorulur, sorgusu durmuş (8 saati geçmiş) olanlar da.
 * 10 dakika: "başarısız" okumanın doğrulanması (15 sn) ve geç uyanan cihaz için yeter; sonra eski kural
 */
function pavoSepetleriniSor() {
  pavoHepsiSon = Date.now() + 10 * 60_000;
  resumePolling();
}

/** Bekleyen (sorgulanabilir) sepet varken 2,5 sn'de bir (liste modunda 10 sn) durum sorar; kalmayınca durur. */
export function ensurePolling() {
  if (pollTimer) return;
  pollTimer = setInterval(async () => {
    if (polling || sorguDongusu.duraklat) return;
    polling = true;
    try {
      const pending = db.select().from(schema.fiscalReceipts).where(polledNow()).all();
      if (!pending.length) {
        clearInterval(pollTimer!);
        pollTimer = null;
        return;
      }
      const now = Date.now();
      for (const r of pending) {
        const age = now - r.createdAt;
        if (r.mode === 'liste' && (now - r.updatedAt < 10_000 || age < 5_000)) continue;
        const cihaz = r.provider === 'pavo' ? pavo() : null;
        // Sorgu sürerken cihazın adresi değiştiyse hata eski adrese aittir: silinmiş "Son hata" geri gelmez
        await refreshReceipt(r.id).catch((e) => void (r.provider === 'pavo' && pavo() !== cihaz ? null : recordError(nedenOf(e))));
      }
    } finally {
      polling = false;
    }
  }, 2500);
}

/**
 * Sunucu açılışında: önceki süreçten kalan sorgulanabilir bekleyen sepet varsa sorgu döngüsü yeniden başlar
 * (webhook yokken sonuç yalnız sorguyla gelir; yoksa adisyon kilitli kalırdı, inceleme 27 Eki 2026)
 */
export function resumePolling() {
  const pending = db.select({ id: schema.fiscalReceipts.id }).from(schema.fiscalReceipts).where(polledNow()).get();
  if (pending) ensurePolling();
}

export function receiptsForOrder(orderId: string): ReceiptDTO[] {
  return db.select().from(schema.fiscalReceipts).where(eq(schema.fiscalReceipts.orderId, orderId)).orderBy(desc(schema.fiscalReceipts.createdAt)).all().map(receiptDTO);
}

// ─── Webhook ────────────────────────────────────────────────────────────────

export function handleTokenxWebhook(authHeader: string | undefined, payload: unknown): { ok: boolean } {
  const secret = process.env.TOKENX_WEBHOOK_SECRET ?? '';
  if (secret.length < 16) throw new HttpError(503, 'Webhook kapalı', 'not_configured');
  if ((authHeader ?? '').trim() !== `Bearer ${secret}`) throw new HttpError(401, 'Yetkisiz', 'unauthorized');
  const p = payload as { operation?: string; data?: { basketID?: string; lockedBy?: string } & Partial<TokenxSale> };
  const basketId = p?.data?.basketID;
  if (!basketId) return { ok: true };
  if (p.operation === 'BASKET_COMPLETED' && typeof p.data?.status === 'number') {
    applySale(basketId, p.data as TokenxSale, 'webhook');
    // Sonuç yazılamadı, yalnız bellekte: kasa yeniden açılınca kaybolurdu. "Alındı" denmez, bulut yeniden gönderebilsin
    if (bellekteMi(basketId)) throw new HttpError(503, 'Sonuç henüz yazılamadı', 'okc_yazilamadi');
  } else if (p.operation === 'BASKET_LOCKED') setLock(basketId, true, p.data?.lockedBy ?? null);
  else if (p.operation === 'BASKET_UNLOCKED') setLock(basketId, false);
  return { ok: true };
}

// ─── Simülatör (eğitim cihazı) ──────────────────────────────────────────────

export function simulatorBaskets() {
  return db
    .select()
    .from(schema.fiscalReceipts)
    .where(and(eq(schema.fiscalReceipts.provider, 'simulator'), inArray(schema.fiscalReceipts.status, [...PENDING])))
    .orderBy(desc(schema.fiscalReceipts.createdAt))
    .all()
    .map(receiptDTO);
}

/** Son tamamlanan eğitim fişleri (fiş iptali denemek için) */
export function simulatorRecent() {
  return db
    .select()
    .from(schema.fiscalReceipts)
    .where(and(eq(schema.fiscalReceipts.provider, 'simulator'), inArray(schema.fiscalReceipts.status, ['tamamlandi', 'fis_iptal', 'iptal'])))
    .orderBy(desc(schema.fiscalReceipts.updatedAt))
    .limit(10)
    .all()
    .map(receiptDTO);
}

export function simulatorComplete(actor: Actor, receiptId: string, payments: { type: number; amount: number; operatorId?: number }[]) {
  needDirect(actor, 'odeme.al');
  const r = loadReceipt(receiptId);
  if (r.provider !== 'simulator') throw bad(ileti('hata.yazarkasa.simulatorDegil'));
  if (!PENDING.includes(r.status as (typeof PENDING)[number])) throw conflict(ileti('hata.yazarkasa.artikBeklemiyor'));
  const total = payments.reduce((a, p) => a + p.amount, 0);
  if (total !== r.amount) throw bad(ileti('hata.yazarkasa.toplamEsit', { odenen: tl(total), sepet: tl(r.amount) }), 'okc_amount');
  const day = getOpenDay(db);
  const counter = (getSyncState<number>('okc.sim.receiptNo') ?? 0) + 1;
  setSyncState('okc.sim.receiptNo', counter);
  applySale(r.id, { basketID: r.id, status: 0, zNo: day?.zNo ?? 0, receiptNo: counter, message: 'OK', paymentCount: payments.length, paymentItems: payments, UUID: randomUUID() }, 'simulator');
  return receiptDTO(loadReceipt(r.id));
}

export function simulatorCancel(actor: Actor, receiptId: string, voidReceipt = false) {
  needDirect(actor, 'odeme.al');
  const r = loadReceipt(receiptId);
  if (r.provider !== 'simulator') throw bad(ileti('hata.yazarkasa.simulatorDegil'));
  let approverId: string | null = null;
  if (voidReceipt) {
    // Fiş iptali ödeme iptalidir: AsilPOS'taki ödeme iptaliyle aynı yetki ve aynı gün kuralı
    approverId = need(actor, 'odeme.iade', ileti('hata.yazarkasa.fisIptalOnay'));
    if (!getOpenDay(db) || closedDayOf(r)) throw conflict(ileti('hata.yazarkasa.fisIptalGun'), 'day_closed');
  }
  applySale(r.id, { basketID: r.id, status: voidReceipt ? 99 : -1, message: 'CANCELLED' }, 'simulator', { userId: actor.user.id, approverId });
  return receiptDTO(loadReceipt(r.id));
}

export function simulatorLock(actor: Actor, receiptId: string, locked: boolean) {
  needDirect(actor, 'odeme.al');
  setLock(receiptId, locked, locked ? 'SIMULATOR' : null);
}

/** "Bağlantıyı dene" aramanın bitmesini en çok bu kadar bekler; süre yetmezse ekran bitince kendiliğinden yenilenir */
const DENEME_ARAMA_MS = 25_000;

/**
 * Cihaz `/Ping`'i reddetti ("seri no tutmuyor"): eski adresi mağazanın başka bir Pavo'su almış olabilir (iki cihazın
 * sertifikası aynı olabilir). Kasa kendi cihazını arar; bulamazsa o adresin yanıtı olduğu gibi gösterilir
 */
async function reddedildiyseAra(out: unknown) {
  if ((out as { ping?: { ok?: boolean } } | null)?.ping?.ok !== false) return out;
  return (await aramayiBekle(pavoAra(true), DENEME_ARAMA_MS)) === 'bulundu' ? pavoProvider.test!() : out;
}

/**
 * Bağlantı denemesi cihaza ulaşamadı: kasa cihazı hemen arar (bekleme süresine bakmadan), bulursa deneme yeni adreste
 * yinelenir (yalnız `/Ping` ve ödeme araçları; satış değil)
 */
async function arayipDene(neden: PavoError) {
  const sonuc = await aramayiBekle(pavoAra(true), DENEME_ARAMA_MS);
  if (sonuc === 'bulundu' || sonuc === 'ayni') return pavoProvider.test!().catch(deviceError);
  if (sonuc === 'suruyor') throw new HttpError(502, ileti('hata.yazarkasa.araniyorSuruyor'), 'pavo_device');
  if (sonuc === 'secim') throw new HttpError(502, ileti('hata.yazarkasa.adresSec', { neden: neden.message }), 'pavo_device');
  return deviceError(neden);
}

/** Seçili cihaz bağlantısını dener (Token'da terminal, kısımlar ve önerilen KDV → kısım eşlemesi) */
export async function testProvider() {
  const provider = providerFor(getSettings().okcProvider);
  if (!provider?.test) throw conflict(ileti('hata.yazarkasa.denemeYok'), 'okc_no_test');
  if (!provider.configured()) throw conflict(ileti('hata.metin', { neden: provider.notConfigured }), 'okc_not_configured');
  const out = await provider
    .test()
    .then((o) => (provider.id === 'pavo' ? reddedildiyseAra(o) : o))
    .catch((e: unknown) => (provider.id === 'pavo' && e instanceof PavoError && e.ulasmadi ? arayipDene(e) : deviceError(e)));
  // Token bulut: okunan kısımlar saklanır (yönetimin kısım listesi ve satıştaki onarım bunları bilir)
  const sections = (out as { sections?: unknown } | null)?.sections;
  if (provider.id === 'tokenx' && Array.isArray(sections)) rememberCloudSections(sections);
  // Pavo: cihaz yanıt verdi ve eşleştirme tutuyor; Token: deneme hatasız bitti
  const pavoOut = out as { ping?: { ok?: boolean }; paired?: boolean; mediators?: { id: number | null; name: string | null }[] } | null;
  // Pavo'nun ödeme araçları saklanır: yemek kartı eşlemesi ekranı listeyi buradan gösterir
  if (provider.id === 'pavo' && pavoOut?.mediators?.length) rememberPavoMediators(pavoOut.mediators);
  if (provider.id === 'tokenkablo' ? tokenKabloProvider.configured() : provider.id !== 'pavo' || (pavoOut?.ping?.ok && pavoOut.paired)) clearError();
  return out;
}

export function rememberPavoMediators(list: { id: number | null; name: string | null }[]) {
  setSyncState('pavo.mediators', list.slice(0, 50));
}

/** Pavo cihazının KDV grupları: yalnız okur, sonuç ekranda görünür ve kopyalanır; hiçbir ayar yazılmaz */
export async function readPavoTaxGroups() {
  if (getSettings().okcProvider !== 'pavo') throw conflict(ileti('hata.yazarkasa.denemeYok'), 'okc_no_test');
  if (!pavoProvider.configured()) throw conflict(ileti('hata.metin', { neden: pavoProvider.notConfigured }), 'okc_not_configured');
  return pavoKdvGruplari().catch(deviceError);
}

/** Pavo eşleştirmesi: cihazda onay ekranı açılır, kasiyer onaylayınca AsilPOS cihaza satış gönderebilir */
export async function pairDevice(actor: Actor) {
  if (getSettings().okcProvider !== 'pavo') throw conflict(ileti('hata.yazarkasa.eslesmeYok'), 'okc_no_pair');
  if (!pavoProvider.configured()) throw conflict(ileti('hata.metin', { neden: pavoProvider.notConfigured }), 'okc_not_configured');
  const out = await pairPavo().catch(deviceError);
  const fx = new Effects();
  tx((t) => {
    clearError();
    fx.audit(t, { userId: actor.user.id, action: 'okc.pair', message: `Pavo cihazı eşleştirildi (${pavoProvider.terminalId()})` });
    fx.emit({ topic: 'okc', kind: 'okc.device', message: 'Pavo cihazı eşleştirildi', byUserId: actor.user.id });
  });
  fx.flush();
  return out;
}

type PavoBilgisi = { url: string; serial: string };
const pavoBilgisi = () => pavoProvider.status() as { url: string | null; serial: string | null };

/**
 * Adresi değişen aynı cihaz mı: seri no aynı, iki adres de HTTPS ve eşleştirmede sertifikası saklanmış. O zaman eşleştirme
 * kalır: her istekten önce yeni adresteki sertifika saklananla karşılaştırılır, tutmazsa gövde gitmez (pavo.ts `post`). HTTP'de
 * ve sertifikasız eşleşmede karşıdakinin aynı cihaz olduğu denetlenemez: eskisi gibi yeniden eşleştirilir
 */
function ayniCihaz(once: { url: string | null; serial: string | null }, yeni: PavoBilgisi): boolean {
  return once.serial === yeni.serial && !!once.url?.startsWith('https:') && yeni.url.startsWith('https:') && !!getSyncState<string>('pavo.cert');
}

/** Cihazın bilgilerini yazar (ayar, eşleştirme, denetim kaydı tek işlemde), istemciyi yeni adrese kurar */
function pavoBilgisiniYaz(yeni: PavoBilgisi, opts: { userId: string | null; sifirla: boolean; hatayiSil: boolean; denetim: string; olay: { kind: string; message: string } }) {
  const fx = new Effects();
  tx((t) => {
    updateSettings({ pavoDevice: yeni }, t);
    // Başka cihaz: sıra no ve sertifika izi onun değildir, eşleştirme yeniden yapılır
    if (opts.sifirla) t.delete(schema.syncState).where(inArray(schema.syncState.key, ['pavo.sequence', 'pavo.cert'])).run();
    if (opts.hatayiSil) clearError();
    fx.audit(t, { userId: opts.userId, action: 'okc.pavo_device', message: opts.denetim });
  });
  fx.emit({ topic: 'okc', kind: opts.olay.kind, message: opts.olay.message, ...(opts.userId ? { byUserId: opts.userId } : {}) });
  reconfigurePavo();
  fx.flush();
}

/**
 * Pavo cihazının adresi ve seri numarası (Yönetim › Yazarkasa POS › Pavo). Adres "192.168.1.50" gibi de yazılır
 * (`pavoAddress`: şema yoksa https, port yoksa 4567). Aynı cihazın yalnız adresi değiştiyse (`ayniCihaz`) eşleştirme kalır,
 * sonucu beklenen sepet varken de değişir ve sepetler yeni adreste sorulur. Başka seri no'da, HTTP'de ya da sertifikasız
 * eşleşmede eşleştirme sıfırlanır (başka cihazın sertifikasına güvenilmez, yeniden "Eşleştir" gerekir) ve cihaz sonucunu
 * bekleyen sepet varken değişmez (sonuç eski cihazdan sorulur; ileti hesabı söyler). Cihazda süren satış ya da gün sonu
 * varken hiç değişmez; ulaşılamayan adrese giden istek cihazı en çok 10 sn meşgul gösterir (`pavoBaglanti`)
 */
export function setPavoDevice(actor: Actor, input: { address: string; serial: string }) {
  const url = pavoAddress(input.address);
  if (!url) throw bad(ileti('hata.yazarkasa.adres'), 'pavo_address');
  const serial = pavoSerial(input.serial);
  if (!serial) throw bad(ileti('hata.yazarkasa.seri'), 'pavo_serial');
  const c = pavo();
  if (c?.busyWith) throw conflict(ileti('hata.metin', { neden: busyMessage(c, 'bitince değiştirin') ?? 'Cihaz meşgul' }), 'okc_busy');
  const before = pavoBilgisi();
  const changed = before.url !== url || before.serial !== serial;
  const korunur = changed && ayniCihaz(before, { url, serial });
  // Aramada o adreste başka sertifika görüldüyse (cihaz sıfırlanmış olabilir) seçilen adres yeniden eşleştirme ister
  const baska = (korunur || !changed) && sertifikasiBaska(url);
  if (changed && !korunur) {
    const waiting = bekleyenSepetler(['pavo']);
    if (waiting.length) throw sonucBekleniyor(waiting);
  }
  pavoBilgisiniYaz(
    { url, serial },
    {
      userId: actor.user.id,
      sifirla: changed && !korunur,
      hatayiSil: korunur,
      denetim: korunur
        ? `Pavo cihazının adresi değiştirildi: ${before.url} → ${url} · seri no ${serial}; ${baska ? 'sertifikası eşleştirmedekinden farklı, yeniden eşleştirme gerekli' : 'eşleştirme korundu'}`
        : changed
          ? `Pavo cihazı: ${url} · seri no ${serial}${before.url ? ` (önceki ${before.url} · ${before.serial})` : ''}; eşleştirme gerekli`
          : `Pavo cihazının bilgileri yeniden kaydedildi (${url})`,
      olay: { kind: 'okc.device', message: 'Pavo cihazının bilgileri değişti' },
    },
  );
  aramayiSifirla(baska ? url : null);
  if (korunur) pavoSepetleriniSor();
}

/** Kasanın ağda bulduğu cihazın yeni adresi (pavo-takip.ts denetledi: aynı sertifika, aynı seri no, tek adres) */
function devralinanAdres(eski: string, serial: string, yeni: string): boolean {
  const before = pavoBilgisi();
  if (before.url !== eski || before.serial !== serial || !ayniCihaz(before, { url: yeni, serial })) return false;
  pavoBilgisiniYaz(
    { url: yeni, serial },
    {
      userId: null,
      sifirla: false,
      hatayiSil: true,
      denetim: `Pavo cihazının adresi değişmişti; kasa cihazı yeni adresinde buldu: ${eski} → ${yeni} · seri no ${serial}; eşleştirme korundu`,
      olay: { kind: 'okc.adres', message: 'Pavo cihazının adresi değişmişti; kasa cihazı yeni adresinde buldu' },
    },
  );
  pavoSepetleriniSor();
  return true;
}

/**
 * Gün açılınca ve gün açıkken sunucu başlayınca cihaza tek `/Ping`: gece adresi değişen cihaz ilk satıştan önce bulunsun.
 * Satış ya da gün sonu sürerken, eşleştirilmemiş cihazda ve Pavo seçili değilken gitmez; yanıtsız kalırsa cihaz aranır
 */
export async function pavoYokla(): Promise<void> {
  if (tarayiciDemosu() || getSettings().okcProvider !== 'pavo' || !getOpenDay(db)) return;
  beklemeyiSifirla();
  const c = pavo();
  if (!c || c.busyWith || aramaSuruyor() || (getSyncState<number>('pavo.sequence') ?? 0) <= 0) return;
  // Sonuç istemcinin bildirimleriyle işlenir (`ulasamadi`, `yanitladi`); hata kasiyere gösterilecek bir işin parçası değil
  await c.ping().catch(() => undefined);
}

// ─── Cihazda sonucu beklenen hesaplar ───────────────────────────────────────

function bekleyenSepetler(saglayicilar: ReceiptRow['provider'][]) {
  return db
    .select({ r: schema.fiscalReceipts, o: schema.orders })
    .from(schema.fiscalReceipts)
    .innerJoin(schema.orders, eq(schema.orders.id, schema.fiscalReceipts.orderId))
    .where(and(inArray(schema.fiscalReceipts.provider, saglayicilar), inArray(schema.fiscalReceipts.status, [...PENDING])))
    .orderBy(asc(schema.fiscalReceipts.createdAt))
    .all();
}

/** Cihaz bilgileri neden değişmedi: ilk bekleyen hesap no'su ve adıyla, öbürleri sayıyla (nerede görüneceği ve ne yapılacağı) */
function sonucBekleniyor(rows: ReturnType<typeof bekleyenSepetler>) {
  const { o } = rows[0]!;
  const label = labelOf(db, o);
  const tur = ORDER_TYPE_LABEL[o.type];
  // Tür adı ("Tezgâh") sözlükten, masa ve kişi adı veridir
  const ad = label === tur || label.startsWith(`${tur} · `) ? { ad: { anahtar: `acikSatis.tur.${o.type}` as const }, ek: label.slice(tur.length) } : { ad: label, ek: '' };
  return conflict(rows.length > 1 ? ileti('hata.yazarkasa.sonucBekleniyorCok', { no: o.no, ...ad, sayi: rows.length - 1 }) : ileti('hata.yazarkasa.sonucBekleniyor', { no: o.no, ...ad }), 'okc_pending');
}

/**
 * Cihazda sonucu beklenen hesaplar (Yönetim › Yazarkasa POS): eğitim cihazı dışındaki bütün sağlayıcılar, adisyonu kapanmış
 * olanlar da (cihaz bilgisi değişikliğini, güncellemeyi ve gün sonunu onlar da bekletir). Satışı cihaza henüz gitmemiş
 * olan (gönderimi sürüyor, saniyeler içinde sonuçlanır) listede yoktur. Kör kasada tutar gitmez
 */
export function bekleyenHesaplar(user: AuthUser): OkcBekleyenDTO[] {
  const gorur = seesCashNumbers(user);
  const cihazda = bekleyenSepetler(['tokenx', 'tokenkablo', 'pavo']).filter(({ r }) => !pavoGonderimi(r.id));
  return cihazda.map(({ r, o }) => ({
    id: r.id,
    orderId: o.id,
    no: o.no,
    type: o.type,
    label: labelOf(db, o),
    amount: gorur ? r.amount : null,
    createdAt: r.createdAt,
    acik: o.status === 'acik',
  }));
}

/** Yerel ağda Pavo arar (cihaza yalnız `/Ping` gider; seri no yazıldıysa onunla, tutup tutmadığı görünür) */
export async function findPavoDevices(serial?: string | null) {
  return findPavo({ serial: (serial && pavoSerial(serial)) || '' });
}

// ─── Pavo banka gün sonu ────────────────────────────────────────────────────

/** Bir AsilPOS gününde alınmış başarılı gün sonu (günün kaydında saklı kalır, sonraki deneme ezmez) */
export interface PavoEodBatch {
  batchNo: string | null;
  deviceDateTime: string | null;
  grandTotalKurus: number | null;
  /** Denemenin başladığı an (AsilPOS saati): sonraki gün sonunun kıyası bundan sonraki kart ödemeleriyle */
  at: number;
  trigger: 'otomatik' | 'elle';
  /** Deneme başlarken AsilPOS günü kapalıydı (gün sonundan sonra alınan gün sonu) */
  dayClosed: boolean;
}

/**
 * Cihaz gün sonunun saklanan sonucu (`sync_state` `pavo.eod.<gün>` ve `pavo.eod.last`). Yalnız özet: kart no, işlem
 * dökümü, slip ve işyeri bilgisi saklanmaz. `ok` alındı · `failed` cihaz alamadı ya da gün sonu gönderilmedi
 * (yeniden denenebilir) · `unknown` yanıt alınamadı, alınmış olabilir (önce doğrulanır; kendiliğinden yeniden
 * denenmez) · `running` gün sonu sürüyor (süreç bu sırada kapanırsa açılışta `unknown` olur) · `skipped` denenmedi.
 */
export interface PavoEodRecord extends PavoEodSummary {
  at: number;
  /** Denemenin bağlı olduğu AsilPOS günü (kapanan gün ya da elle denemede açık gün) */
  dayId: string | null;
  trigger: 'otomatik' | 'elle';
  status: 'ok' | 'failed' | 'unknown' | 'running' | 'skipped';
  errorCode: string | null;
  message: string | null;
  /**
   * AsilPOS'un kıyas tutarı (bahşiş dahil, kuruş): günün ilk gün sonunda kapanan günün kart toplamı; aynı günün sonraki
   * gün sonunda önceki gün sonundan (`dayCardSinceBatch`) sonra alınan kart ödemeleri. Gün açıkken null
   */
  dayCardKurus: number | null;
  /** Kıyas önceki gün sonundan sonraki ödemelerleyse o gün sonunun batch no'su */
  dayCardSinceBatch?: string | null;
  /** Deneme başlarken AsilPOS günü kapalıydı */
  dayClosed?: boolean;
  /** Aynı günün bu denemeden önceki başarılı gün sonları (eskiden yeniye); günün gün sonları ezilmez */
  earlier?: PavoEodBatch[];
  /** Denemeden önceki son gün sonunun batch no'su (taban): yanıtı alınamayan deneme bununla doğrulanır */
  prevBatchNo: string | null;
  /** Tabanın kaynağı (`EodBaseline`); eski kayıtlarda yok: AsilPOS'un bildiği */
  prevBatchFrom?: EodBaseline['prevBatchFrom'];
  /** Belirsiz ya da alınamayan deneme cihazdan doğrulandıysa o an */
  verifiedAt?: number | null;
}

const EOD_LAST = 'pavo.eod.last';
/** Kâğıdı fiş yazıcısına verilmiş son gün sonunun batch no'su (`takeEodSlip`) */
const EOD_SLIP = 'pavo.eod.fis';
/** Son başarılı gün sonunun batch no'su (cihaz okunamazsa tabanın yedeği) */
const EOD_BATCH = 'pavo.eod.batch';
const eodDayKey = (dayId: string) => `pavo.eod.${dayId}`;

/** Sonucu bilinmeyen deneme: yanıtı alınamadı ya da süreç gün sonu sürerken kapandı (doğrulanmadan yenisi alınmaz) */
const unresolved = (rec: PavoEodRecord | null | undefined) => rec?.status === 'unknown' || rec?.status === 'running';

/** Blind kasa: kasa rakamlarını görmeyene tutarlar gitmez (sayılar ve durum gider) */
function eodFor(user: AuthUser | null, rec: PavoEodRecord) {
  const earlier = rec.earlier ?? [];
  if (user && seesCashNumbers(user)) return { ...rec, earlier, amountsHidden: false };
  return {
    ...rec,
    earlier: earlier.map((b) => ({ ...b, grandTotalKurus: null })),
    grandTotalKurus: null,
    dayCardKurus: null,
    acquirers: rec.acquirers.map((a) => ({ ...a, totalKurus: null })),
    amountsHidden: true,
  };
}
function eodSummaryFor(user: AuthUser | null, s: PavoEodSummary | null) {
  if (!s || (user && seesCashNumbers(user))) return s;
  return { ...s, grandTotalKurus: null, acquirers: s.acquirers.map((a) => ({ ...a, totalKurus: null })) };
}

/** Cihaz gün sonu neden denenmez; null: denenebilir. `auto`: gün kapanınca (ayara bağlı) */
function eodBlocker(auto: boolean): { message: string; code: string } | null {
  const s = getSettings();
  if (s.okcProvider !== 'pavo') return { message: 'Cihazda gün sonu yalnız Pavo bağlantısında', code: 'okc_no_eod' };
  if (!pavoProvider.configured()) return { message: pavoProvider.notConfigured, code: 'okc_not_configured' };
  if (trainingMode(s)) return { message: 'Kurulum (eğitim) modunda cihazda banka gün sonu alınmaz', code: 'okc_training' };
  if (auto && !s.okcPavoAutoEod) return { message: 'Gün kapanınca cihazda gün sonu alma kapalı (Yönetim › Yazarkasa POS)', code: 'okc_eod_off' };
  if ((getSyncState<number>('pavo.sequence') ?? 0) <= 0) return { message: 'Cihaz eşleştirilmemiş; Yönetim › Yazarkasa POS › Eşleştir', code: 'okc_not_paired' };
  const busy = busyMessage(pavo()!, 'gün sonu alınmadı');
  if (busy) return { message: busy, code: 'okc_busy' };
  return null;
}

/**
 * Otomatik deneme (gün kapanınca) neden gönderilmez: son ya da bu günün denemesinin sonucu belirsizse (ikinci gün sonu
 * belirsizliği büyütür, önce doğrulanır) ya da bu gün için gün kapandıktan sonra gün sonu zaten alındıysa (gün yeniden
 * açılıp kapandı: kimlik aynı, ikinci gün sonu boş batch açar). Gün içinde (gün açıkken) elle alınan gün sonu engel
 * değil: kapanışın gün sonu ondan sonraki kart işlemlerini kapatır
 */
function autoEodHeld(dayId: string | null): { message: string; code: string } | null {
  const last = getSyncState<PavoEodRecord>(EOD_LAST);
  const day = dayId ? getSyncState<PavoEodRecord>(eodDayKey(dayId)) : null;
  if (unresolved(last) || unresolved(day)) {
    return { message: 'Önceki gün sonunun sonucu belirsiz; kendiliğinden yeni gün sonu alınmadı. Önce Yönetim › Yazarkasa POS › Doğrula', code: 'okc_eod_unknown' };
  }
  const done = batchesOf(day).filter((b) => b.dayClosed);
  if (done.length) {
    const b = done.at(-1)!;
    return {
      message: `Bu gün için cihaz gün sonu zaten alındı${b.batchNo ? ` (batch ${b.batchNo})` : ''}; yeniden kapanan günde ikinci kez kendiliğinden alınmaz, gerekirse Yönetim › Yazarkasa POS'tan elle alın`,
      code: 'okc_eod_done',
    };
  }
  return null;
}

/**
 * Sonucu saklar, denetim kaydına yazar ve yayar (tek işlem). Atlanan deneme belirsiz ya da süren sonucu ve aynı günün
 * denenmiş sonucunu ezmez. `verified`: sonuç cihazdan doğrulandı; `note` denetim mesajını verir
 */
function saveEod(rec: PavoEodRecord, actorId: string | null, verified = false, note?: { severity: 'info' | 'uyari' | 'alarm'; message: string }) {
  const skipped = rec.status === 'skipped';
  const lastPrev = getSyncState<PavoEodRecord>(EOD_LAST);
  const keepLast = skipped && !!lastPrev && (unresolved(lastPrev) || (lastPrev.dayId === rec.dayId && lastPrev.status !== 'skipped'));
  const dayKey = rec.dayId ? eodDayKey(rec.dayId) : null;
  const dayPrev = dayKey ? getSyncState<PavoEodRecord>(dayKey) : null;
  const keepDay = skipped && !!dayPrev && dayPrev.status !== 'skipped';
  const where = [rec.batchNo ? `batch ${rec.batchNo}` : '', rec.deviceDateTime ?? ''].filter(Boolean).join(', ');
  const diff = rec.status === 'ok' && rec.grandTotalKurus != null && rec.dayCardKurus != null ? rec.grandTotalKurus - rec.dayCardKurus : 0;
  const basis = rec.dayCardSinceBatch
    ? `AsilPOS'ta önceki gün sonundan (batch ${rec.dayCardSinceBatch}) sonra alınan kart ödemelerinden (${tl(rec.dayCardKurus ?? 0)})`
    : `AsilPOS gün sonundaki kart toplamından (${tl(rec.dayCardKurus ?? 0)})`;
  const banks = rec.acquirers.map((a) => `${a.name}${a.totalKurus != null ? ` ${tl(a.totalKurus)}` : ''}`).join(', ');
  const audit = note
    ? note
    : rec.status === 'ok'
      ? {
          severity: (diff ? 'uyari' : 'info') as 'uyari' | 'info',
          message: `Pavo cihazında banka gün sonu ${verified ? 'doğrulandı' : 'alındı'}${where ? ` (${where})` : ''}${rec.grandTotalKurus != null ? `: ${tl(rec.grandTotalKurus)}` : ''}${banks ? ` · ${banks}` : ''}${
            diff
              ? `. Cihazın kart toplamı ${basis} ${tl(Math.abs(diff))} ${diff > 0 ? 'fazla' : 'eksik'}: cihazda AsilPOS dışı ya da başka güne ait kart işlemi, başka cihazda alınan kart ödemesi olabilir`
              : ''
          }`,
        }
      : rec.status === 'failed'
        ? { severity: 'alarm' as const, message: `Pavo cihazında banka gün sonu alınamadı: ${rec.message}. Yönetim › Yazarkasa POS'tan yeniden deneyin ya da cihazın menüsünden alın` }
        : rec.status === 'unknown'
          ? {
              severity: 'alarm' as const,
              message: `Pavo cihazında banka gün sonunun sonucu alınamadı (${rec.message}); gün sonu cihazda alınmış olabilir. Yeniden denemeden önce Yönetim › Yazarkasa POS › Doğrula`,
            }
          : { severity: 'info' as const, message: `Pavo cihazında banka gün sonu alınmadı: ${rec.message}` };
  const fx = new Effects();
  tx((t) => {
    if (!keepLast) setSyncState(EOD_LAST, rec);
    if (dayKey && !keepDay) setSyncState(dayKey, rec);
    if (rec.status === 'ok' && rec.batchNo) setSyncState(EOD_BATCH, rec.batchNo);
    fx.audit(t, {
      userId: actorId,
      action: 'okc.eod',
      severity: audit.severity,
      amount: rec.status === 'ok' ? rec.grandTotalKurus : null,
      message: audit.message,
      data: { status: rec.status, trigger: rec.trigger, batchNo: rec.batchNo, errorCode: rec.errorCode, verified },
    });
  });
  fx.emit({ topic: 'okc', kind: 'okc.eod', message: rec.status === 'ok' ? 'Cihazda gün sonu alındı' : (rec.message ?? undefined) });
  fx.flush();
  // Kapanmış günün banka gün sonu sonucu lafmaliyet'e de gider (Pavo - AsilPOS kıyası): gün paketi yeniden kuyruğa girer ve
  // hemen gönderilir (tutulan ilk gövdenin yerine; lafmaliyet gün sonu e-postasını bununla gönderir). Kapanıştaki otomatik
  // deneme atlandıysa da gider (`bankPosPending: false`): lafmaliyet Pavo'yu boşuna beklemez (25 Kasım 2026: ikinci gövde
  // gelmedi, e-posta gitmedi). Dakikalık işi beklemez: güncelleme gün sonundan hemen sonra kurulur
  const autoSkipped = skipped && rec.trigger === 'otomatik';
  if (rec.dayId && (!skipped || autoSkipped) && rec.status !== 'running' && rec.dayClosed !== false) {
    try {
      if (enqueueDay(rec.dayId)) void flushOutbox();
    } catch (e) {
      console.warn('[pavo] gün sonu lafmaliyet', e instanceof Error ? e.message : e);
    }
  }
}

/**
 * Gün şimdi kapanırsa Pavo'nun otomatik banka gün sonu denenecek mi (deviceEndOfDay'in engelleri; lafmaliyet'e giden ilk
 * gövde onu bekler, sync/lafmaliyet.ts afterDayClosed)
 */
export function autoEodExpected(dayId: string): boolean {
  return getSettings().okcProvider === 'pavo' && !eodBlocker(true) && !autoEodHeld(dayId);
}

/**
 * Açılış verisi için (`integrations.okc.autoEod`): gün kapanınca Pavo'nun banka gün sonu kendiliğinden alınacak mı,
 * alınmayacaksa neden. `autoEodExpected` ile aynı engeller; tek fark cihazın o anki "meşgul" hali sayılmaz (geçici:
 * kapanışa dek değişir, açılış verisi her çağrıda titremesin). Bağlantı Pavo değilse null (karar yok)
 */
export function autoEodForecast(dayId: string): { expected: boolean; reason: string | null } | null {
  if (getSettings().okcProvider !== 'pavo') return null;
  const blocker = eodBlocker(true);
  const why = blocker && blocker.code !== 'okc_busy' ? blocker : autoEodHeld(dayId);
  return { expected: !why, reason: why?.message ?? null };
}

/**
 * Gün sonu gönderilmeden hemen önce: "sürüyor" kaydı (son sonuç ve günün kaydı). Süreç gün sonu sürerken kapanırsa
 * açılışta belirsiz olur (`recoverDeviceEod`); denetim kaydı sonuçla yazılır
 */
function markEodRunning(rec: PavoEodRecord) {
  const fx = new Effects();
  tx(() => {
    setSyncState(EOD_LAST, rec);
    if (rec.dayId) setSyncState(eodDayKey(rec.dayId), rec);
  });
  fx.emit({ topic: 'okc', kind: 'okc.eod', message: 'Cihazda gün sonu sürüyor' });
  fx.flush();
}

/**
 * Cihazın son gün sonu (taban), gün sonu gönderilmeden hemen önce. Cihaz yanıt verip son gün sonunu vermezse AsilPOS'un
 * bildiği son batch: hata yanıtı, özetsiz yanıt ya da kopyayı hiç vermeyen cihaz (uç yok, gövde boş; sahada N86
 * `/PrintEODCopy`'ye HTTP 404 döndü ve gün sonu hiç gönderilemedi). Cihaza ulaşılamazsa (bağlantı, zaman aşımı) ya da
 * eşleştirme bozulmuşsa (73, 74) hata atar: gün sonu gönderilmez
 */
async function deviceBaseline(c: NonNullable<ReturnType<typeof pavo>>): Promise<EodBaseline> {
  const stored: EodBaseline = { prevBatchNo: getSyncState<string>(EOD_BATCH), prevBatchFrom: PAVO_TABAN_KASA };
  try {
    return readEodBaseline(await c.eodCopy(undefined, pavoTiming.eodCopyMs)) ?? stored;
  } catch (e) {
    if (eodCopyUnavailable(e)) return stored;
    throw e;
  }
}

/**
 * Pavo cihazında banka gün sonu (kart işlemlerinin batch'i kapanır). AsilPOS gün sonundan sonra çağrılır, onu
 * beklemez: çağıran sonucu beklemeden bırakır (`void ... .catch`), cihaz yanıt vermese de gün kapalı kalır.
 * Denenmeyen durumlar (bilgi eksik, kurulum modu, cihaz meşgul, eşleştirme yok, otomatik kapalı; otomatikte ayrıca
 * önceki sonuç belirsiz ya da bu gün için zaten alındı) bilgi kaydıyla atlanır; Pavo seçili değilse hiçbir şey
 * yazılmaz. Göndermeden önce cihazın son gün sonu okunur (taban) ve "sürüyor" kaydı yazılır. Yanıtı alınamayan
 * deneme `unknown` kalır, kendiliğinden yeniden denenmez (ikinci gün sonu boş batch açardı; doğrulama
 * `verifyDeviceEod`).
 */
export async function deviceEndOfDay(dayId: string | null, actorId: string | null, opts: { manual?: boolean; print?: boolean } = {}): Promise<PavoEodRecord | null> {
  if (getSettings().okcProvider !== 'pavo') return null;
  const earlier = batchesOf(dayId ? getSyncState<PavoEodRecord>(eodDayKey(dayId)) : null);
  const dayClosed = !!dayId && !!db.select({ closedAt: schema.businessDays.closedAt }).from(schema.businessDays).where(eq(schema.businessDays.id, dayId)).get()?.closedAt;
  const base: PavoEodRecord = {
    at: Date.now(),
    dayId,
    trigger: opts.manual ? 'elle' : 'otomatik',
    status: 'skipped',
    batchNo: null,
    deviceDateTime: null,
    grandTotalKurus: null,
    acquirers: [],
    errorCode: null,
    message: null,
    dayCardKurus: null,
    dayCardSinceBatch: null,
    dayClosed,
    earlier,
    prevBatchNo: getSyncState<string>(EOD_BATCH),
    prevBatchFrom: PAVO_TABAN_KASA,
  };
  const blocked = eodBlocker(!opts.manual) ?? (opts.manual ? null : autoEodHeld(dayId));
  if (blocked) {
    const rec = { ...base, errorCode: blocked.code, message: blocked.message };
    saveEod(rec, actorId);
    return rec;
  }
  let baseline: EodBaseline = { prevBatchNo: base.prevBatchNo, prevBatchFrom: PAVO_TABAN_KASA };
  // Hata nerede: gönderimden önce (taban okunamadı: gün sonu gitmedi, kesin) ya da gönderimde
  let stage = 'start' as 'start' | 'baseline' | 'sent';
  let reading: EodReading;
  try {
    const res = await pavo()!.performEod({
      // Gün sonunda (gün kapanınca ya da elle) cihaz kendi gün sonu slibini bir kez basar (sahibin isteği, #154, #157).
      // `okcPavoEodFis` yalnız fiş yazıcısının kâğıdını açıp kapatır: kapalıyken cihaz da basmıyordu, "yalnız cihazdan
      // çıkacak" diyen ayar hiç kâğıt bırakmıyordu (inceleme, 23 Kas 2026). Doğrulama (eodCopy) basmaz
      print: opts.print ?? true,
      timeoutMs: pavoTiming.eodMs,
      before: async () => {
        stage = 'baseline';
        baseline = await deviceBaseline(pavo()!);
        markEodRunning({ ...base, ...baseline, status: 'running', message: 'Cihazda gün sonu sürüyor; bankalara bağlanıyor' });
        stage = 'sent';
      },
    });
    reading = readEod(res);
  } catch (e) {
    const hata = e instanceof Error ? e.message : String(e);
    // Cihaza ulaşılamadı ve kasa cihazı arıyor: gün sonu kendiliğinden yinelenmez, bulununca elle yeniden alınır
    const message = e instanceof PavoError && e.ulasmadi && aramaSuruyor() ? `${hata}; kasa cihazı ağda arıyor` : hata;
    const code = e instanceof PavoError ? e.code : null;
    reading =
      stage === 'baseline'
        ? { kind: 'failed', code, message: pairingLost(code) ? `${message}; gün sonu gönderilmedi` : `Cihaz son gün sonunu vermedi (${message}); gün sonu gönderilmedi` }
        : // Bağlantı hiç kurulamadıysa gün sonu gitmedi; yanıt gelmediyse (ya da beklenmeyen hata) gitmiş olabilir
          stage === 'start' || (e instanceof PavoError && !e.uncertain)
          ? { kind: 'failed', code, message }
          : { kind: 'unknown', code, message };
  }
  const tried = { ...base, ...baseline };
  const rec: PavoEodRecord =
    reading.kind === 'ok'
      ? { ...tried, ...(reading.summary ?? {}), status: 'ok', message: reading.message, ...cardBasis(dayId, earlier) }
      : { ...tried, status: reading.kind, errorCode: reading.code, message: cihazMetni(reading.message) };
  if (rec.status !== 'ok') recordError(`Cihaz gün sonu: ${rec.message}`);
  else clearError();
  saveEod(rec, actorId);
  return rec;
}

/**
 * Sunucu açılışında: önceki süreç gün sonu sürerken kapandıysa (`running` kalmış) sonuç bilinmez, gün sonu cihazda
 * alınmış olabilir. Belirsiz olur ve alarm düşer; yeniden denemeden önce doğrulanır
 */
export function recoverDeviceEod() {
  const last = getSyncState<PavoEodRecord>(EOD_LAST);
  const day = last?.dayId ? getSyncState<PavoEodRecord>(eodDayKey(last.dayId)) : null;
  const orphan = last?.status === 'running' ? last : day?.status === 'running' ? day : null;
  if (!orphan) return;
  const rec: PavoEodRecord = { ...orphan, status: 'unknown', message: 'AsilPOS gün sonu sürerken kapandı; cihazın yanıtı alınamadı' };
  saveEod(rec, null, false, {
    severity: 'alarm',
    message: 'Pavo cihazında banka gün sonu sürerken AsilPOS kapandı; sonuç bilinmiyor, gün sonu cihazda alınmış olabilir. Yeniden denemeden önce Yönetim › Yazarkasa POS › Doğrula',
  });
}

/**
 * Elle gün sonunun günü. Son kapanan günün denemesi alınamadı, belirsiz kaldı (doğrulandıktan sonra) ya da atlandıysa
 * bu onun yenisidir: o güne yazılır (ertesi sabah gün açılmış olsa da). Değilse açık gün, yoksa son kapanan gün
 */
function eodDayId(): string | null {
  const lastClosed =
    db
      .select({ id: schema.businessDays.id })
      .from(schema.businessDays)
      .where(isNotNull(schema.businessDays.closedAt))
      .orderBy(desc(schema.businessDays.closedAt))
      .limit(1)
      .get()?.id ?? null;
  const last = getSyncState<PavoEodRecord>(EOD_LAST);
  if (lastClosed && last && last.status !== 'ok' && last.dayId === lastClosed) return lastClosed;
  return getOpenDay(db)?.id ?? lastClosed;
}

/**
 * Yönetim › Yazarkasa POS › Cihazda gün sonu al (elle ya da başarısız denemenin yenisi). Ayar kapalı olsa da çalışır.
 * Önceki deneme belirsizse (ya da süreç gün sonu sürerken kapanmışsa) önce doğrulanmalı: belirsiz sonucun üstüne
 * ikinci gün sonu boş batch açar.
 */
export async function runDeviceEod(actor: Actor, opts: { print?: boolean; force?: boolean } = {}) {
  const blocked = eodBlocker(false);
  if (blocked) throw conflict(ileti('hata.metin', { neden: blocked.message }), blocked.code);
  const last = getSyncState<PavoEodRecord>(EOD_LAST);
  if (unresolved(last) && !opts.force) {
    throw conflict(ileti('hata.yazarkasa.gunSonuBelirsiz'), 'okc_eod_unknown');
  }
  const rec = (await deviceEndOfDay(eodDayId(), actor.user.id, { manual: true, print: opts.print }))!;
  if (rec.status === 'skipped') throw conflict(ileti('hata.metin', { neden: rec.message ?? 'Gün sonu alınmadı' }), rec.errorCode ?? 'okc_busy');
  if (rec.status === 'failed') throw new HttpError(502, ileti('hata.yazarkasa.gunSonuOlmadi', { neden: String(rec.message) }), 'pavo_eod');
  if (rec.status === 'unknown') throw new HttpError(502, ileti('hata.yazarkasa.gunSonuYanitYok', { neden: String(rec.message) }), 'pavo_eod_unknown');
  return eodFor(actor.user, rec);
}

/**
 * Doğrula: cihazın son gün sonu (`/PrintEODCopy`, slip basılmaz) sorulur. Son deneme alınamadı, belirsiz ya da
 * atlandıysa ve cihazdaki gün sonu ondan sonraysa (`eodAfter`: batch no denemeden hemen önce cihazdan okunan tabandan
 * büyük ve cihaz saati denemeden önce değil; cihazın menüsünden alınmış ya da yanıtı kaybolmuş) sonuç "alındı" olur,
 * tutarlar cihazınkiyle yazılır.
 */
export async function verifyDeviceEod(actor: Actor) {
  const s = getSettings();
  if (s.okcProvider !== 'pavo') throw conflict(ileti('hata.yazarkasa.gunSonuPavo'), 'okc_no_eod');
  if (!pavoProvider.configured()) throw conflict(ileti('hata.metin', { neden: pavoProvider.notConfigured }), 'okc_not_configured');
  if ((getSyncState<number>('pavo.sequence') ?? 0) <= 0) throw conflict(ileti('hata.yazarkasa.eslesmemis'), 'okc_not_paired');
  const c = pavo()!;
  const busy = busyMessage(c, 'bitince doğrulayın');
  if (busy) throw conflict(ileti('hata.metin', { neden: busy }), 'okc_busy');
  const res = await c.eodCopy(undefined, pavoTiming.eodCopyMs).catch((e: unknown) => {
    // Cihaz yanıt verdi ama kopyayı vermedi (uç yok, gövde boş): doğrulanamaz; kasiyer cihazın menüsünden bakar
    if (eodCopyUnavailable(e)) {
      throw new HttpError(502, ileti('hata.yazarkasa.kopyaYok', { neden: nedenOf(e) }), 'pavo_eod_nocopy');
    }
    return deviceError(e);
  });
  const last = getSyncState<PavoEodRecord>(EOD_LAST);
  const user = actor.user;
  if (res.HasError && pairingLost(res.ErrorCode)) throw new HttpError(502, ileti('hata.metin', { neden: PAIRING_LOST_MESSAGE }), 'pavo_pairing');
  if (res.HasError) {
    // 5075: cihazda kayıtlı gün sonu yok. Belirsiz deneme de alınmamış demektir: yeniden denenebilir
    if (String(res.ErrorCode ?? '') === '5075') {
      if (unresolved(last)) {
        const rec: PavoEodRecord = { ...last!, status: 'failed', message: 'Doğrulandı: cihazda kayıtlı gün sonu yok', verifiedAt: Date.now() };
        saveEod(rec, user.id, true, {
          severity: 'uyari',
          message: "Pavo cihazında belirsiz kalan banka gün sonu doğrulandı: alınmamış (cihazda kayıtlı gün sonu yok). Yönetim › Yazarkasa POS'tan yeniden deneyin",
        });
        return { changed: true, record: eodFor(user, rec), device: null, message: 'Gün sonu alınmamış (cihazda kayıtlı gün sonu yok); yeniden deneyin' };
      }
      return { changed: false, record: last ? eodFor(user, last) : null, device: null, message: 'Cihazda kayıtlı gün sonu yok' };
    }
    throw new HttpError(502, ileti('hata.yazarkasa.sonGunSonu', { neden: describePavo(res) }), 'pavo_device');
  }
  const device = eodSummary((res.Data as { eodData?: unknown } | null | undefined)?.eodData);
  if (!device?.batchNo) throw new HttpError(502, ileti('hata.yazarkasa.gunSonuOzeti'), 'pavo_device');
  const seen = `batch ${device.batchNo}${device.deviceDateTime ? `, ${device.deviceDateTime}` : ''}`;
  if (last && last.status !== 'ok' && eodAfter(device, last)) {
    const rec: PavoEodRecord = {
      ...last,
      ...device,
      status: 'ok',
      errorCode: null,
      message: 'Gün sonu cihazda alınmış (doğrulandı)',
      ...cardBasis(last.dayId, last.earlier ?? []),
      verifiedAt: Date.now(),
    };
    saveEod(rec, user.id, true);
    return { changed: true, record: eodFor(user, rec), device: eodSummaryFor(user, device), message: `Gün sonu cihazda alınmış (${seen})` };
  }
  if (unresolved(last)) {
    // Belirsizlik çözüldü: cihazda bu denemeden sonra gün sonu yok, deneme alınamadı sayılır (yeniden denenebilir)
    const rec: PavoEodRecord = { ...last!, status: 'failed', message: `Doğrulandı: cihazda bu denemeden sonra gün sonu yok (son: ${seen})`, verifiedAt: Date.now() };
    saveEod(rec, user.id, true, {
      severity: 'uyari',
      message: `Pavo cihazında belirsiz kalan banka gün sonu doğrulandı: alınmamış (cihazdaki son gün sonu ${seen}). Yönetim › Yazarkasa POS'tan yeniden deneyin`,
    });
    return { changed: true, record: eodFor(user, rec), device: eodSummaryFor(user, device), message: `Gün sonu alınmamış (cihazdaki son gün sonu ${seen}); yeniden deneyin` };
  }
  const message =
    last && last.status !== 'ok'
      ? `Cihazdaki son gün sonu (${seen}) bu denemeden önce; gün sonu alınmamış`
      : last?.batchNo === device.batchNo
        ? `Cihazdaki son gün sonu AsilPOS'takiyle aynı (${seen})`
        : `Cihazdaki son gün sonu: ${seen}`;
  return { changed: false, record: last ? eodFor(user, last) : null, device: eodSummaryFor(user, device), message };
}

/** Cihazın hatası arayüze okunur mesajla döner (beklenmeyen 500 değil) */
function deviceError(e: unknown): never {
  if (e instanceof PavoError) throw new HttpError(502, ileti('hata.metin', { neden: nedenOf(e) }), e.code === 'CERT_CHANGED' ? 'pavo_cert' : 'pavo_device');
  throw e;
}

export function receiptActor(userId: string): Actor | null {
  const u = db.select().from(schema.users).where(eq(schema.users.id, userId)).get();
  return u ? { user: toAuthUser(u), approver: null } : null;
}

export { env as okcEnv };

/** Fiş yazıcısına basılacak banka gün sonu kâğıdı (`takeEodSlip`) */
export interface PavoEodSlip {
  batchNo: string;
  deviceDateTime: string | null;
  grandTotalKurus: number | null;
  acquirers: PavoEodSummary['acquirers'];
  /** AsilPOS'un kıyas tutarı (kapanan günün kart toplamı); kayıt kâğıdı olduğundan kör kasada da basılır */
  dayCardKurus: number | null;
  /**
   * Kapanan günün Z özeti (AsilPOS gün sonu kâğıdı banka gün sonuyla birlikte basılır). Gün kapalı değilse ya da
   * isteyen kasa rakamlarını görmüyorsa (kör kasa) null: kâğıt yalnız banka kısmıyla basılır
   */
  z: {
    date: string;
    zNo: number;
    closedAt: number | null;
    summary: ZSummary;
    /**
     * Kapanan gün eğitim (deneme) günü (`business_days.trainingDay`): Z'de damga (src/lib/print.tsx `egitimGunu`). Yalnız öyleyse
     * ve fişin dili Türkçe değilse (Siparişler'in dökümüyle aynı koşul); Türkiye'nin yanıtında alan yok
     */
    trainingDay?: true;
    /** Günün değişim sayısı (yalnız mağazada, varsa): gün raporundan basılan Z ile aynı satır; öbür günde alan yok */
    exchanges?: number;
  } | null;
  trigger: 'otomatik' | 'elle';
  at: number;
}

/** Kapanan günün Z'si isteyenin gözüyle: kasa uçlarıyla aynı süzgeç (lib/kor-kasa.ts) */
function zOf(user: AuthUser, dayId: string | null): PavoEodSlip['z'] {
  if (!dayId) return null;
  const d = db
    .select({ date: schema.businessDays.date, zNo: schema.businessDays.zNo, closedAt: schema.businessDays.closedAt, summary: schema.businessDays.summary, trainingDay: schema.businessDays.trainingDay })
    .from(schema.businessDays)
    .where(eq(schema.businessDays.id, dayId))
    .get();
  if (!d?.closedAt || d.zNo == null) return null;
  const summary = zSummaryFor(user, d.summary);
  if (!summary) return null;
  // Eğitim gününün Z'si (damga, KP-19/2): yalnız fişin dili Türkçe değilse; Türkiye'nin kâğıdı ve yanıtı bugünkü gibi
  const degisim = gunDegisimSayisi(db, dayId);
  return { date: d.date, zNo: d.zNo, closedAt: d.closedAt, summary, ...(d.trainingDay === true && fisDili(kasaProfili()) !== 'tr' ? { trainingDay: true as const } : {}), ...(degisim > 0 ? { exchanges: degisim } : {}) };
}

/** Bu süreden eski gün sonunun kâğıdı basılmaz (kasa ekranı ertesi gün açıldığında eski kâğıt çıkmasın) */
const EOD_SLIP_MAX_AGE_MS = 12 * 60 * 60 * 1000;

/**
 * Son başarılı banka gün sonunun kâğıdı: batch başına bir kez, ilk soran ekrana (iki sekme ya da iki kasa ekranı
 * aynı kâğıdı basmaz). Ayar kapalıysa, son deneme başarısızsa ya da gün sonu eskiyse null. Banka tutarları cihazın
 * kendi slibindekilerle aynı; Pavo - AsilPOS kart kıyası (`dayCardKurus`) kayıt kâğıdı olduğundan herkese, kör kasada da
 * basılır (sahibin isteği, #154). AsilPOS'un Z'si kasa uçlarındaki kuralla: kasa rakamlarını görmeyene hiç gitmez
 * (beklenen nakit, sayılan, fark), personel tutarları yalnız maliyet yetkisi olana (inceleme, 23 Kas 2026)
 */
export function takeEodSlip(user: AuthUser, now = Date.now()): PavoEodSlip | null {
  const s = getSettings();
  if (s.okcProvider !== 'pavo' || !s.okcPavoEodFis) return null;
  const rec = getSyncState<PavoEodRecord>(EOD_LAST);
  if (!rec || rec.status !== 'ok' || !rec.batchNo || now - rec.at > EOD_SLIP_MAX_AGE_MS) return null;
  if (getSyncState<string>(EOD_SLIP) === rec.batchNo) return null;
  setSyncState(EOD_SLIP, rec.batchNo);
  return slipOf(user, rec);
}

/** Yeniden basılabilecek en eski gün sonu (bir hafta: kayıt kâğıdı kaybolduysa ertesi günlerde de basılır) */
const EOD_REPRINT_MAX_AGE_MS = 7 * 86400_000;

/**
 * Son başarılı banka gün sonunun kâğıdını yeniden verir (Yönetim › Yazarkasa POS › "Kâğıdı yeniden bas"): kâğıt ilk
 * soran ekrana verildiği anda "basıldı" sayılır, yazıcı o an kapalıysa ya da kâğıt bittiyse kayıt kâğıdı kaybolurdu.
 * Ayardan bağımsız (elle istenen kâğıt), batch'i yeniden "basılmadı" yapmaz. Z, takeEodSlip'teki kuralla (kör kasada yok)
 */
export function reprintEodSlip(user: AuthUser, now = Date.now()): PavoEodSlip {
  if (getSettings().okcProvider !== 'pavo') throw conflict(ileti('hata.yazarkasa.kagitPavo'), 'okc_no_eod');
  const rec = getSyncState<PavoEodRecord>(EOD_LAST);
  if (!rec || rec.status !== 'ok' || !rec.batchNo) throw conflict(ileti('hata.yazarkasa.kagitYok'), 'okc_no_slip');
  if (now - rec.at > EOD_REPRINT_MAX_AGE_MS) throw conflict(ileti('hata.yazarkasa.kagitEski'), 'okc_no_slip');
  return slipOf(user, rec);
}

function slipOf(user: AuthUser, rec: PavoEodRecord): PavoEodSlip {
  return {
    batchNo: rec.batchNo!,
    deviceDateTime: rec.deviceDateTime,
    grandTotalKurus: rec.grandTotalKurus,
    acquirers: rec.acquirers,
    dayCardKurus: rec.dayCardKurus,
    trigger: rec.trigger,
    at: rec.at,
    z: zOf(user, rec.dayId),
  };
}
