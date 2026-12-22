import { tl } from '@shared/money';
import { PLATFORM_LABEL, type PlatformCourier, type PlatformOrderPayload } from '@shared/platforms';
import { trustedCallback, YS_REMOTE_ID, type YsSinama } from '@shared/yemeksepeti-mw';
import { kafeAnahtariVar, kafeFetch } from '../lib/kafe-anahtari';
import { networkError, type PlatformAdapter, PlatformHttpError, type PlatformNotify } from './adapter';

export { trustedCallback };

/**
 * Yemeksepeti (Delivery Hero POS middleware) bağdaştırıcısı. Platform siparişi kasaya değil herkese açık tek bir adrese
 * iter: AsilPOS Uzaktan (Vercel, api/uzaktan.ts `yemeksepeti/*`) siparişi JWT ile doğrulayıp restoranın Redis'teki gelen
 * kutusuna koyar ve `remoteOrderId` ile hemen yanıtlar; kasa gelen kutusunu imzalı olarak 20 saniyede bir çeker, işler
 * ve siler.
 *
 * Çok restoranlı yapı (29 Kasım 2026): Delivery Hero kullanıcı adını, parolayı ve plugin anahtarını restorana değil
 * entegratöre (NextGen Yazılım) verir; üçü yalnız AsilPOS Uzaktan'ın ortamında durur, kasaya hiç gelmez. Kasanın tek
 * Yemeksepeti bilgisi restoranın POS kimliğidir (remoteId; Asil yönetim panelinden gelir). Kasa kimliği Uzaktan'a
 * kaydeder (`POST /api/yemeksepeti/kayit`); kabul, ret ve aşamaları Uzaktan'a imzalı olarak verir, Uzaktan entegratörün
 * jetonuyla middleware'e iletir (`POST /api/yemeksepeti/mw/durum`; sipariş gövdesindeki `callbackUrls` varsa o
 * adreslere). Belgeler: Delivery Hero "POS Plugin API" (bize gelenler) ve "POS Middleware API" (bizim gönderdiklerimiz).
 */

export interface YemeksepetiConfig {
  /** Restoranın POS kimliği (remoteId) */
  remoteId: string;
  /** Yemeksepeti restoran kodu (ör. a83x; isteğe bağlı, kayda bilgi olarak gider) */
  restoranKodu?: string;
  cloudUrl: string;
  cloudSecret: string;
  /** Son kaydedilen POS kimliği (kimlik değişince ya da silinince eskisi Uzaktan'da bırakılır); registry sync_state'te tutar */
  kayitHafizasi?: { load(): { remoteId: string; at: number } | null; save(v: { remoteId: string; at: number } | null): void };
  /** Kasanın şubesi (kayıt ve middleware istekleri şubeyle imzalı sorguda) */
  sube?: () => string | null;
}

export const yemeksepetiConfigured = (c: YemeksepetiConfig) => !!(c.remoteId && YS_REMOTE_ID.test(c.remoteId) && c.cloudUrl && kafeAnahtariVar(c.cloudSecret));

// ─── Delivery Hero sipariş gövdesi (plugin.yaml / pluginOrder.yaml; alanlar isteğe bağlı okunur) ────────────────

export interface DhDiscount {
  name?: string;
  amount?: string | number;
  sponsorships?: { sponsor?: string; amount?: string | number }[];
}

export interface DhTopping {
  id?: string;
  name?: string;
  price?: string | number;
  quantity?: number | string;
  remoteCode?: string | null;
  type?: string;
  children?: DhTopping[];
  discounts?: DhDiscount[];
}

export interface DhProduct {
  id?: string;
  categoryName?: string | null;
  name?: string;
  paidPrice?: string | number;
  quantity?: string | number;
  remoteCode?: string | null;
  selectedToppings?: DhTopping[];
  unitPrice?: string | number;
  comment?: string | null;
  discounts?: DhDiscount[];
}

export interface DhOrder {
  token: string;
  code?: string;
  shortCode?: string | null;
  comments?: { customerComment?: string | null };
  createdAt?: string;
  customer?: { firstName?: string | null; lastName?: string | null; mobilePhone?: string | null };
  delivery?: {
    address?: {
      building?: string;
      city?: string;
      company?: string;
      deliveryArea?: string;
      deliveryInstructions?: string | null;
      deliveryMainArea?: string;
      entrance?: string;
      flatNumber?: string;
      floor?: string;
      intercom?: string;
      number?: string;
      postcode?: string;
      street?: string;
    } | null;
    expectedDeliveryTime?: string | null;
    riderPickupTime?: string | null;
  } | null;
  discounts?: DhDiscount[];
  expeditionType?: string;
  expiryDate?: string;
  payment?: { status?: string; type?: string };
  test?: boolean;
  preOrder?: boolean;
  pickup?: { pickupTime?: string | null; pickupCode?: string } | null;
  price?: { deliveryFees?: { name?: string; value?: number | string }[]; grandTotal?: string | number; payRestaurant?: string | number; collectFromCustomer?: string | number; riderTip?: string | number | null };
  products?: DhProduct[];
  callbackUrls?: { orderAcceptedUrl?: string; orderRejectedUrl?: string; orderPickedUpUrl?: string; orderPreparedUrl?: string };
  localInfo?: { platform?: string; platformKey?: string };
}

/** Aktarıcının gelen kutusundaki kayıt: sipariş ya da durum bildirimi (ORDER_CANCELLED, ORDER_PICKED_UP …) */
export type InboxItem =
  | { id: string; kind: 'order'; remoteId: string; receivedAt: number; order: DhOrder }
  | { id: string; kind: 'status'; remoteId: string; receivedAt: number; remoteOrderId: string; status: string; message?: string };

const toKurus = (v: unknown): number => {
  if (typeof v === 'number') return Number.isFinite(v) ? Math.round(v * 100) : 0;
  if (typeof v === 'string' && v.trim()) {
    const n = Number(v.replace(',', '.'));
    return Number.isFinite(n) ? Math.round(n * 100) : 0;
  }
  return 0;
};
const toQty = (v: unknown): number => {
  const n = typeof v === 'number' ? v : typeof v === 'string' ? Number(v) : 1;
  return Number.isFinite(n) && n >= 1 ? Math.round(n) : 1;
};
const text = (v: unknown): string | null => (typeof v === 'string' && v.trim() ? v.trim() : null);
const toMs = (v: unknown): number | null => {
  if (typeof v !== 'string' || !v.trim()) return null;
  const d = Date.parse(v);
  return Number.isNaN(d) ? null : d;
};

/** Kim götürür: pickup → gel-al; delivery ve riderPickupTime dolu → Yemeksepeti kuryesi; boş → kendi kuryemiz */
export function courierOf(o: DhOrder): PlatformCourier {
  if ((o.expeditionType ?? '').toLowerCase() === 'pickup') return 'gelal';
  return o.delivery?.riderPickupTime ? 'platform' : 'restoran';
}

/** Restoranın karşıladığı kısım (VENDOR sponsorluğu); sponsoru yazılmayan indirim restorana yazılmaz (belge) */
function vendorShare(list: DhDiscount[] | undefined): number {
  let sum = 0;
  for (const d of list ?? []) for (const s of d.sponsorships ?? []) if ((s.sponsor ?? '').toUpperCase() === 'VENDOR') sum += toKurus(s.amount);
  return sum;
}

function addressOf(o: DhOrder): string | null {
  const a = o.delivery?.address;
  if (!a) return null;
  const line = [a.street, a.number].map(text).filter(Boolean).join(' ');
  const detail = [a.building && `${a.building}`, a.entrance && `giriş ${a.entrance}`, a.floor && `kat ${a.floor}`, a.flatNumber && `daire ${a.flatNumber}`, a.intercom && `zil ${a.intercom}`].filter(Boolean).join(', ');
  const parts = [line, detail, a.deliveryArea, a.deliveryMainArea, a.city, a.deliveryInstructions].map(text).filter(Boolean);
  return parts.length ? parts.join(', ') : null;
}

function toppingNames(list: DhTopping[] | undefined, out: string[], depth = 0): number {
  let extra = 0;
  for (const t of list ?? []) {
    const name = text(t.name);
    if (name) out.push(toQty(t.quantity) > 1 ? `${toQty(t.quantity)}× ${name}` : name);
    extra += toKurus(t.price) * toQty(t.quantity);
    if (depth < 5) extra += toppingNames(t.children, out, depth + 1);
  }
  return extra;
}

/** Teslimat ücreti mi: Delivery Hero adı İngilizce ("delivery fee"); Türkçe ad gelirse de tanınır */
const isDeliveryFee = (name: string | null) => !name || /deliver|teslimat|getirme|kurye/.test(name.toLocaleLowerCase('tr-TR'));

/** Ücret adı: bilinen Delivery Hero adları Türkçe, ötekiler olduğu gibi */
function feeLabel(name: string | null): string {
  const n = (name ?? '').toLocaleLowerCase('tr-TR');
  if (isDeliveryFee(name)) return 'Teslimat ücreti';
  if (/packag|container|ambalaj|paket/.test(n)) return 'Ambalaj ücreti';
  if (/service|hizmet/.test(n)) return 'Hizmet ücreti';
  if (/small|küçük/.test(n)) return 'Küçük sipariş ücreti';
  return name!;
}
/** Alan var mı (0,00 da geçerli bir değerdir) */
const present = (v: unknown) => v != null && !(typeof v === 'string' && !v.trim());

/**
 * Delivery Hero siparişi → AsilPOS'un tek biçimi. Birim fiyat ürün + seçenekler; ürünün `paidPrice`'ı (adet toplamı)
 * varsa birim ona göre düzeltilir. Ücretler (`deliveryFees`: teslimat, ambalaj…) adlarıyla ayrı satır olur
 * (`kind: 'fee'`); yalnız Yemeksepeti kuryesinin teslimat ücreti platformundur ve satır olmaz. İndirimlerin restoran
 * payı VENDOR sponsorluğu. Müşterinin bize ödediği: kapıda tahsilatta `collectFromCustomer`, yoksa `grandTotal`
 * (platform kuryesinde teslimat ücreti düşülür); kalanı platformun kampanyasıdır. Yemeksepeti kuryesi kapıda nakit
 * alıyorsa kasaya `payRestaurant` bırakır: o tutar kasada alınır. Kabul süresi platformun `expiryDate`'i; geri çağrı
 * adresi olmayan sipariş (dolaylı akış) tablette zaten kabul edilmiştir.
 */
export function fromDhOrder(o: DhOrder, remoteId: string, now = Date.now()): PlatformOrderPayload {
  const courier = courierOf(o);
  const paid = (o.payment?.status ?? '').toLowerCase() === 'paid';
  const lines: PlatformOrderPayload['lines'] = [];
  for (const p of o.products ?? []) {
    const qty = toQty(p.quantity);
    const modifiers: string[] = [];
    const extra = toppingNames(p.selectedToppings, modifiers);
    let unit = toKurus(p.unitPrice) + extra;
    const total = toKurus(p.paidPrice);
    if (total > 0 && Math.abs(total - unit * qty) > qty) unit = Math.round(total / qty);
    lines.push({ externalId: text(p.remoteCode) ?? text(p.id), name: text(p.name) ?? 'Ürün', qty, unitPrice: unit, modifiers, note: text(p.comment) });
  }
  let platformFees = 0;
  for (const f of o.price?.deliveryFees ?? []) {
    const value = toKurus(f.value);
    if (value <= 0) continue;
    const name = text(f.name);
    if (courier === 'platform' && isDeliveryFee(name)) {
      platformFees += value;
      continue;
    }
    const label = feeLabel(name);
    lines.push({ externalId: `ys-ucret:${label.toLocaleLowerCase('tr-TR')}`, name: label, qty: 1, unitPrice: value, modifiers: [], note: null, kind: 'fee' });
  }
  const subtotal = lines.reduce((a, l) => a + l.unitPrice * l.qty, 0);
  const productDiscounts = (o.products ?? []).reduce((a, p) => a + vendorShare(p.discounts) + (p.selectedToppings ?? []).reduce((b, t) => b + vendorShare(t.discounts), 0), 0);
  // Ürün düzeyindeki indirimler üst düzey listede de yer alır (belge): büyük olan alınır, iki kez sayılmaz
  const restaurantDiscount = Math.min(subtotal, Math.max(vendorShare(o.discounts), productDiscounts));
  const ourPart = subtotal - restaurantDiscount;
  // Müşterinin bize düşen ödemesi: kendi kuryemizin kapıda alacağı (collectFromCustomer, yalnız teslimatta ve sıfırdan
  // büyükse), yoksa grandTotal (Yemeksepeti kuryesinin teslimat ücreti düşülür)
  let ours = ourPart;
  /** grandTotal'ın kalemleri aşan kısmı (bilinen fark, kuryenin bahşişi, düşülmüş): adisyona girmez, doğrulanır */
  let excess = 0;
  const collect = toKurus(o.price?.collectFromCustomer);
  if (!paid && courier === 'restoran' && collect > 0) ours = collect;
  else if (present(o.price?.grandTotal)) {
    ours = Math.max(0, toKurus(o.price!.grandTotal) - platformFees);
    excess = ours - toKurus(o.price?.riderTip) - ourPart;
  }
  // Ödenmemiş siparişte kasada alınacak tutar sıfır görünüyorsa (eksik ya da 0,00 alan) tamamı platform payı sayılmaz;
  // tutar platformdan doğrulanmalı (otomatik kabul edilmez)
  let amountReview: string | null = null;
  if (!paid && ours <= 0) {
    ours = ourPart;
    amountReview = `Yemeksepeti'nde alınacak tutar sıfır göründü; ${tl(ourPart)} sayıldı, Yemeksepeti'nden doğrulayın`;
  } else if (excess > 0) {
    // Toplam kalemleri aşıyor (bahşiş tek başına aşmaz): fark adisyona ve platform alacağına girmez, doğrulanır
    amountReview = `Yemeksepeti'nde ${paid ? 'ödenen' : 'alınacak'} ${tl(ourPart + excess)}, kalemler ${tl(ourPart)}: farkı Yemeksepeti'nden doğrulayın`;
  } else if (paid && !present(o.price?.grandTotal)) {
    // Ödenmiş siparişin toplamı gelmedi: kalemlerle çapraz denetlenemez (Getir ve Trendyol Go'da da aynı kural)
    amountReview = "Yemeksepeti toplamı gelmedi: tutarı Yemeksepeti'nden doğrulayın";
  }
  let platformCollects = paid || courier === 'platform';
  let paymentLabel = paid ? `Online${text(o.payment?.type) ? ` ${o.payment!.type}` : ''}` : `Kapıda ${text(o.payment?.type) ?? 'ödeme'}`;
  // Yemeksepeti kuryesi kapıda alıyor ve kasaya nakit bırakıyor: o tutar kasada alınır, kalanı platformun payı
  const payRestaurant = toKurus(o.price?.payRestaurant);
  if (courier === 'platform' && !paid && payRestaurant > 0) {
    ours = payRestaurant;
    platformCollects = false;
    paymentLabel = `${paymentLabel} · kurye kasaya ${tl(payRestaurant)} bırakır`;
  }
  const customerTotal = Math.min(ours, ourPart);
  const platformDiscount = ourPart - customerTotal;
  const callbackUrls = o.callbackUrls ?? {};
  const preAccepted = !callbackUrls.orderAcceptedUrl;
  const name = [text(o.customer?.firstName), text(o.customer?.lastName)].filter(Boolean).join(' ') || null;
  const codeBase = text(o.shortCode) ?? text(o.code) ?? o.token.slice(-4);
  const noteParts = [o.test ? 'TEST SİPARİŞİ' : null, preAccepted ? 'Yemeksepeti tabletinde kabul edildi' : null, text(o.comments?.customerComment), o.pickup?.pickupCode ? `Teslim kodu ${o.pickup.pickupCode}` : null].filter(Boolean);
  // İleri tarihli siparişin saati, kabulde platforma bildirilen saatle aynı kuraldan: gel-alda müşterinin alma saati,
  // Yemeksepeti kuryesinde kuryenin alma saati, kendi kuryemizde teslim saati (yoksa ötekiler)
  const times = { pickupTime: toMs(o.pickup?.pickupTime), expectedDeliveryTime: toMs(o.delivery?.expectedDeliveryTime), riderPickupTime: toMs(o.delivery?.riderPickupTime) };
  const ownTime = courier === 'gelal' ? times.pickupTime : courier === 'platform' ? times.riderPickupTime : times.expectedDeliveryTime;
  const scheduled = o.preOrder ? (ownTime ?? times.expectedDeliveryTime ?? times.pickupTime ?? times.riderPickupTime) : null;
  return {
    platform: 'yemeksepeti',
    simulated: false,
    externalId: o.token,
    code: o.test ? `TEST ${codeBase}` : codeBase,
    placedAt: toMs(o.createdAt) ?? now,
    scheduledFor: scheduled,
    courier,
    platformCollects,
    paymentLabel,
    customer: { name, phone: courier === 'restoran' ? text(o.customer?.mobilePhone) : null, address: courier === 'restoran' ? addressOf(o) : null },
    note: noteParts.length ? noteParts.join(' · ') : null,
    lines,
    subtotal,
    restaurantDiscount,
    platformDiscount,
    customerTotal,
    expiresAt: preAccepted ? null : toMs(o.expiryDate),
    preAccepted,
    test: !!o.test,
    ...(amountReview ? { amountReview } : {}),
    // Ön sipariş ama saati yok: otomatik kabul edilmez
    ...(o.preOrder && scheduled == null ? { scheduledUnknown: true } : {}),
    platformData: {
      remoteId,
      token: o.token,
      callbackUrls,
      expeditionType: o.expeditionType ?? '',
      test: !!o.test,
      times,
    },
  };
}

/** Kasadaki ret nedenleri → Delivery Hero neden kodları (shared.yaml `order_rejected`) */
export const DH_REJECT_REASONS: Record<string, string> = {
  'Ürün tükendi': 'ITEM_UNAVAILABLE',
  'Çok yoğunuz': 'TOO_BUSY',
  'Kapanmak üzereyiz': 'CLOSED',
  'Adres hizmet alanı dışında': 'OUTSIDE_DELIVERY_AREA',
};
export const DH_REJECT_OTHER = 'TOO_BUSY';

// ─── Middleware (AsilPOS Uzaktan üzerinden) ──────────────────────────────────

export class YemeksepetiHttpError extends PlatformHttpError {}

/** Uzaktan'da entegratörün bilgileri eksik (sistemi kuranın işi; bağlantı sınamasında `merkez`) */
export class YemeksepetiMerkezError extends YemeksepetiHttpError {
  constructor() {
    super(503, "Yemeksepeti entegratör bilgileri AsilPOS Uzaktan'da tanımlı değil");
  }
}

/** POS kimliği başka şubeye kayıtlı (bağlantı sınamasında `kayit`) */
export class YemeksepetiKayitError extends YemeksepetiHttpError {
  constructor() {
    super(409, 'Bu POS kimliği başka şubeye kayıtlı');
  }
}

function explain(status: number, json: unknown): string {
  const o = json && typeof json === 'object' ? (json as { message?: string; code?: string; error?: string }) : null;
  const msg = o ? (o.message ?? o.error ?? o.code) : typeof json === 'string' ? json.slice(0, 120) : null;
  const why = status === 401 || status === 403 ? 'kimlik reddedildi' : status === 409 ? 'sipariş bu durumda değil' : status === 404 ? 'sipariş bulunamadı' : `HTTP ${status}`;
  return msg ? `${why}: ${msg}` : why;
}

/** Uzaktan'ın Yemeksepeti adresi; şube ve restoran imzalı sorguda */
function cloudUrlFor(c: YemeksepetiConfig, path: string, restoran = false): URL {
  const url = new URL(`${c.cloudUrl}/api/yemeksepeti/${path}`);
  const sube = c.sube?.();
  if (sube) url.searchParams.set('sube', sube);
  if (restoran && c.remoteId) url.searchParams.set('restoran', c.remoteId);
  return url;
}

/** Kaydın yenilenme aralığı: Uzaktan'da 30 gün tutulur, kasa günde bir yeniler */
export const YS_KAYIT_YENILE_MS = 24 * 3600_000;

/**
 * Uzaktan üzerinden middleware: kayıt, bağlantı sınaması ve durum bildirimi. Entegratörün jetonu Uzaktan'da kalır; kasa
 * yalnız kafe anahtarıyla imzalar
 */
export class YemeksepetiRelay {
  /** Bu süreçte kaydedilen kimlik ve anı (sync_state'teki kayıtla birlikte) */
  private kayitli: { remoteId: string; at: number } | null = null;
  constructor(private readonly c: YemeksepetiConfig) {}

  /**
   * POS kimliğini Uzaktan'a kaydeder (gerekirse): kimlik değiştiyse, hiç kaydedilmediyse ya da son kayıt bir günden
   * eskiyse. Kimlik silindiyse eskisi bırakılır. Hata fırlatır (kayıt olmadan sipariş gelmez); 409 başka şubeye kayıtlı
   */
  async register(now = Date.now(), force = false): Promise<void> {
    if (!this.c.cloudUrl || !kafeAnahtariVar(this.c.cloudSecret)) return;
    const prev = this.kayitli ?? this.c.kayitHafizasi?.load() ?? null;
    const remoteId = YS_REMOTE_ID.test(this.c.remoteId) ? this.c.remoteId : '';
    if (!force && prev && prev.remoteId === remoteId && now - prev.at < YS_KAYIT_YENILE_MS) return;
    if (!remoteId && !prev?.remoteId) return;
    const onceki = prev?.remoteId && prev.remoteId !== remoteId ? prev.remoteId : undefined;
    const { status, json } = await kafeFetch(this.c.cloudSecret, 'POST', cloudUrlFor(this.c, 'kayit'), { ...(remoteId ? { remoteId } : {}), ...(this.c.restoranKodu ? { kod: this.c.restoranKodu } : {}), ...(onceki ? { onceki } : {}) }).catch((e) => {
      throw networkError(e, 8000);
    });
    if (status === 409) throw new YemeksepetiKayitError();
    if (status !== 200) throw new YemeksepetiHttpError(status, `POS kimliği AsilPOS Uzaktan'a kaydedilemedi (${explain(status, json)})`);
    const next = remoteId ? { remoteId, at: now } : null;
    this.kayitli = next ?? { remoteId: '', at: now };
    this.c.kayitHafizasi?.save(next);
  }

  /**
   * Siparişin geri çağrı adresine bildirim (Uzaktan iletir): Uzaktan'ın yanıtı `{ durum, yanit }` (middleware'in durum
   * kodu). Middleware 2xx değilse ya da Uzaktan reddederse `YemeksepetiHttpError`
   */
  async post(url: string, token: string, body: Record<string, unknown>): Promise<void> {
    const { status, json } = await kafeFetch(this.c.cloudSecret, 'POST', cloudUrlFor(this.c, 'mw/durum'), { remoteId: this.c.remoteId, token, url, govde: body }).catch((e) => {
      throw networkError(e, 8000);
    });
    if (status === 503 && (json as { code?: unknown } | null)?.code === 'merkez') throw new YemeksepetiMerkezError();
    if (status !== 200) throw new YemeksepetiHttpError(status, explain(status, json));
    const r = json as { durum?: unknown; yanit?: unknown } | null;
    const durum = typeof r?.durum === 'number' ? r.durum : 502;
    if (durum < 200 || durum >= 300) throw new YemeksepetiHttpError(durum, explain(durum, r?.yanit));
  }

  /**
   * Bağlantı sınaması: kayıt (gerekirse) ve Uzaktan'ın entegratör bilgileriyle `POST /v2/login`'i. Siparişe ve gelen
   * kutusuna dokunmaz. Geçmezse `PlatformHttpError` (401 bilgiler reddedildi, 503 ulaşılamadı) ya da merkez/kayıt hatası
   */
  async probe(timeoutMs?: number): Promise<void> {
    await this.register(Date.now(), true);
    const { status, json } = await kafeFetch(this.c.cloudSecret, 'POST', cloudUrlFor(this.c, 'mw/sina', true), {}, timeoutMs).catch((e) => {
      throw networkError(e, timeoutMs ?? 8000);
    });
    if (status !== 200) throw new YemeksepetiHttpError(status === 401 ? 502 : status, `AsilPOS Uzaktan sınamayı yapamadı (${explain(status, json)})`);
    const sonuc = (json as { sonuc?: YsSinama } | null)?.sonuc;
    if (sonuc === 'ok') return;
    if (sonuc === 'merkez') throw new YemeksepetiMerkezError();
    if (sonuc === 'kayit') throw new YemeksepetiKayitError();
    if (sonuc === 'yetki') throw new YemeksepetiHttpError(401, 'Delivery Hero entegratör bilgilerini kabul etmedi');
    throw new YemeksepetiHttpError(503, "Yemeksepeti middleware'ine ulaşılamadı");
  }
}

// ─── Aktarıcı (AsilPOS Uzaktan) ───────────────────────────────────────────────

/**
 * Aktarıcının adresi; restoranın kimliği imzalı sorguda (`?restoran=`): aktarıcı yalnız bu restoranın gelen kutusunu
 * verir ve siler (api/uzaktan.ts `pullLists`). Eski aktarıcı sorguyu yok sayar (ortak kutu, bugünkü davranış)
 */
function relayUrl(c: YemeksepetiConfig, path: string): URL {
  const url = new URL(`${c.cloudUrl}/api/yemeksepeti/${path}`);
  if (c.remoteId) url.searchParams.set('restoran', c.remoteId);
  return url;
}

/** Gelen kutusunu çeker (imzalı; en çok 50 kayıt) */
export async function fetchInbox(c: YemeksepetiConfig): Promise<InboxItem[]> {
  const { status, json } = await kafeFetch(c.cloudSecret, 'GET', relayUrl(c, 'inbox')).catch((e) => {
    throw networkError(e, 8000);
  });
  if (status !== 200) throw new YemeksepetiHttpError(status, `aktarıcı gelen kutusu alınamadı (${explain(status, json)})`);
  const body = json as { items?: unknown } | null;
  if (!body || !Array.isArray(body.items)) throw new YemeksepetiHttpError(502, 'aktarıcı gelen kutusu beklenen biçimde gelmedi');
  return body.items.filter((i): i is InboxItem => !!i && typeof (i as InboxItem).id === 'string' && ((i as InboxItem).kind === 'order' || (i as InboxItem).kind === 'status'));
}

/** İşlenen kayıtları siler; silinemezse bir sonraki çekimde yine gelir (tekilleştirme kasada) */
export async function ackInbox(c: YemeksepetiConfig, ids: string[]): Promise<void> {
  if (!ids.length) return;
  const { status } = await kafeFetch(c.cloudSecret, 'POST', relayUrl(c, 'inbox/ack'), { ids });
  if (status !== 200) throw new YemeksepetiHttpError(status, 'aktarıcı gelen kutusu temizlenemedi');
}

type Times = { pickupTime?: number | null; expectedDeliveryTime?: number | null; riderPickupTime?: number | null };
type Data = {
  token?: string;
  callbackUrls?: { orderAcceptedUrl?: string; orderRejectedUrl?: string; orderPickedUpUrl?: string; orderPreparedUrl?: string };
  expeditionType?: string;
  test?: boolean;
  times?: Times;
};
const dataOf = (o: PlatformOrderPayload): Data => (o.platformData ?? {}) as Data;

/**
 * Kabulde bildirilen saat: platformun saatine uyulur (gel-alda müşterinin alma saati, kendi kuryemizde teslim saati,
 * Yemeksepeti kuryesinde kuryenin alma saati; belge: farklı saat müşteriye bildirilir); o saat hazırlıktan erkense ya
 * da yoksa şimdi + hazırlık (kendi kuryemizde +20 dk yol). En az 3 dakika sonrası.
 */
export function acceptanceTime(courier: PlatformCourier, prepMinutes: number, times: Times = {}, now = Date.now()): string {
  const ready = now + Math.max(3, prepMinutes + (courier === 'restoran' ? 20 : 0)) * 60_000;
  const wanted = courier === 'gelal' ? times.pickupTime : courier === 'restoran' ? times.expectedDeliveryTime : times.riderPickupTime;
  return new Date(wanted && wanted > ready ? wanted : ready).toISOString();
}

export function yemeksepetiAdapter(c: YemeksepetiConfig, client = new YemeksepetiRelay(c)): PlatformAdapter {
  // Adresin middleware alan adında olduğunu Uzaktan denetler (entegratörün middleware adresi yalnız orada); kasa
  // yalnız adresin var olup olmadığına bakar (yoksa o bildirim gönderilmez)
  const cb = (d: Data, key: keyof NonNullable<Data['callbackUrls']>): string | null => d.callbackUrls?.[key] || null;
  const tokenOf = (order: PlatformOrderPayload) => dataOf(order).token ?? order.externalId;
  return {
    platform: 'yemeksepeti',
    label: PLATFORM_LABEL.yemeksepeti,
    configured: () => yemeksepetiConfigured(c),
    /**
     * Bağlantı sınaması: POS kimliğinin kaydı ve Uzaktan'ın entegratör bilgileriyle middleware girişi
     * (`POST /v2/login`). Siparişe ve gelen kutusuna dokunmaz
     */
    probe: (timeoutMs) => client.probe(timeoutMs),
    /** POS kimliğini Uzaktan'a kaydeder (değiştiyse ya da bir günden eskiyse; bağlantı turunda ve yoklamada) */
    register: () => client.register(),
    async poll(_since, now) {
      // Kayıt olmadan Delivery Hero'nun siparişi bu restorana yönlendirilmez; kaydın hatası yoklamayı durdurmaz
      await client.register().catch(() => undefined);
      const items = await fetchInbox(c);
      const orders: PlatformOrderPayload[] = [];
      const cancelled: string[] = [];
      const invalid: { externalId: string; error: string }[] = [];
      // Kayıt kimliği → siparişin belirteci (kasada kalacaklar için)
      const tokenOf = new Map<string, string>();
      /** Başka restoranın kayıtları (ortak gelen kutusunda): hiç silinmez, o restoranın kasası alır */
      const foreign = new Set<string>();
      for (const item of items) {
        const token = item.kind === 'order' ? (item.order && typeof item.order.token === 'string' ? item.order.token : item.id) : item.remoteOrderId;
        tokenOf.set(item.id, token);
        // Başka restoranın kimliği: atlanır ve kutuda bırakılır ama bildirilir (yanlış ayarda siparişler sessizce kaybolmasın)
        if (item.remoteId && c.remoteId && item.remoteId !== c.remoteId) {
          foreign.add(item.id);
          invalid.push({ externalId: token, error: `başka restoranın kimliği (${item.remoteId}); bu kasanın POS kimliği ${c.remoteId}, kayıt gelen kutusunda o restorana bırakıldı` });
          continue;
        }
        if (item.kind === 'order') {
          // Bozuk sipariş ötekileri durdurmaz: atlanır, kimliğiyle bildirilir
          try {
            if (!item.order || typeof item.order.token !== 'string') throw new Error('sipariş belirteci yok');
            orders.push(fromDhOrder(item.order, item.remoteId, now));
          } catch (e) {
            invalid.push({ externalId: token, error: e instanceof Error ? e.message : String(e) });
          }
        } else if (item.status === 'ORDER_CANCELLED') cancelled.push(item.remoteOrderId);
      }
      // Kasada işlenenler silinir; başka restoranınki, kayda alınmayan (Kapalı), kaydı düşen ve iptali ertelenen kutuda kalır
      const commit = (keep: ReadonlySet<string>) => ackInbox(c, items.filter((i) => !foreign.has(i.id) && !keep.has(tokenOf.get(i.id) ?? '')).map((i) => i.id));
      return { orders, cancelled, invalid, commit };
    },
    async accept(order, prepMinutes) {
      const d = dataOf(order);
      const url = cb(d, 'orderAcceptedUrl');
      // Geri çağrı adresi yok: dolaylı akış, sipariş tablette kabul edildi; platforma gönderilecek bir şey yok
      if (!url) return;
      await client.post(url, tokenOf(order), { status: 'order_accepted', acceptanceTime: acceptanceTime(order.courier, prepMinutes, d.times), remoteOrderId: tokenOf(order) });
    },
    async reject(order, reason, opts) {
      const d = dataOf(order);
      const url = cb(d, 'orderRejectedUrl');
      if (!url) throw new YemeksepetiHttpError(409, 'sipariş Yemeksepeti tabletinde kabul edildi; ret ve iptal tabletten yapılır');
      // Kabulden sonra kasadan iptal: neden kodları kurye ve teslim olaylarına özgü (belge), kasanın iptali karşılamaz
      if (opts?.afterAccept) throw new YemeksepetiHttpError(409, 'kabul edilmiş siparişin iptali kasadan gönderilmez; Yemeksepeti uygulamasından iptal edin');
      let code = d.test ? 'TEST_ORDER' : (DH_REJECT_REASONS[reason] ?? DH_REJECT_OTHER);
      // Adres dışı yalnız kendi kuryemizde geçerli (belge: Vendor Delivery)
      if (code === 'OUTSIDE_DELIVERY_AREA' && order.courier !== 'restoran') code = DH_REJECT_OTHER;
      await client.post(url, tokenOf(order), { status: 'order_rejected', reason: code, message: reason });
    },
    async notify(order, status: PlatformNotify, courier) {
      const d = dataOf(order);
      if (courier === 'platform') {
        // Yemeksepeti kuryesi: yalnız "hazır" (preparation-completed), o da adres verildiyse; alma ve teslimi platform yazar
        if (status !== 'hazir') return false;
        const url = cb(d, 'orderPreparedUrl');
        if (!url) return false;
        await client.post(url, tokenOf(order), {});
        return true;
      }
      // Kendi kuryemiz ve gel-al: "alındı" bir kez, yolda adımında (teslime doğrudan geçilse de aşama turu yoldan
      // geçer); adres yoksa gönderilmez (belge: "If the URL is not present, you should skip it")
      if (status !== 'yolda') return false;
      const url = cb(d, 'orderPickedUpUrl');
      if (!url) return false;
      await client.post(url, tokenOf(order), { status: 'order_picked_up' });
      return true;
    },
  };
}
