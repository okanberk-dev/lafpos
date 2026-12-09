import { paraKesri } from '@shared/money';
import { itemPayLines, itemsBreakdown, type OrderTotals, type PaidItem, SERVICE_KDV_RATE } from '@shared/order-calc';
import { kisimOrani } from '@shared/okc-kisim';
import { TOKENX_PAYMENT, type TokenxBasket, type TokenxItem, type TokenxSale } from './tokenx';

/**
 * Adisyondan cihaz sepeti üretir (saf fonksiyon). Kurallar:
 * - İptal ve ikram kalemleri sepete girmez (ücretsiz).
 * - Her kalem liste fiyatıyla gider; indirim payı kaleme `adjust.totalValue` olarak eklenir, böylece fişin
 *   toplamı AsilPOS'un hesabıyla kuruşu kuruşuna aynıdır.
 * - Kalem bazlı seçimde yalnız seçilen adetler gider. Tutar ödeme ekranıyla aynı hesaptır (`itemsBreakdown`): kalan
 *   bütün adetler satırın kalanını alır (net pay eksi canlı ödemelerin bu satıra ödediği), kısmi adetler adet
 *   paylarından sırayla. Yoksa iptal edilen adet ödemesinden sonra cihaz 1 kuruş eksik isterdi (money-17).
 * - KDV oranı cihazdaki kısım (sectionNo) ile eşlenir; eşleşmeyen oran hata verir.
 * - Bütün adisyon gönderiminde cihaz fişlerinin toplamı her KDV oranında AsilPOS'un dökümüne tamamlanır (`prior`).
 */

/**
 * Sepette cihazda eşlenmemiş KDV oranı var. Gönderim (`service.ts`) bunu yakalar: cihazdan kısımları okuyup eşlemeyi
 * onarmayı dener, olmazsa kasiyere cihazdaki kısımları sayan iletiyi gösterir (docs/04-YAZARKASA.md §9.4)
 */
export class KisimEksikError extends Error {
  constructor(readonly rate: number) {
    super(`Cihazda %${rate} KDV kısmı eşlenmemiş (Yönetim › Yazarkasa POS)`);
    this.name = 'KisimEksikError';
  }
}

/** Servis ücreti satırının adı (önceki fişlerde cihaza giden servis bununla bulunur) */
export const SERVICE_LINE = 'Servis ücreti';
/** Oranın kalan kalemlerine yazılamayan fark için satır (ör. ödenmiş kaleme düşen indirim payı küçüldü) */
export const ADJUST_LINE = 'İndirim farkı';

export interface BasketSourceItem {
  id: string;
  name: string;
  size: 'M' | 'L' | 'TEK';
  qty: number;
  paidQty: number;
  unitPrice: number;
  kdvRate: number;
  voided: boolean;
  complimentary: boolean;
}

export interface BuildBasketInput {
  basketId: string;
  orderNo: number;
  title: string;
  filter?: string;
  note?: string;
  items: BasketSourceItem[];
  totals: Pick<OrderTotals, 'lineNet'> & Partial<Pick<OrderTotals, 'service' | 'kdv'>>;
  /** Seçilmezse ödenmemiş bütün adetler */
  selection?: { itemId: string; qty: number }[] | null;
  /** Adisyonun ödemeleri: satıra ödenen tutar bunlardan bilinir (verilmezse adet payları sırayla sayılır) */
  payments?: { items: PaidItem[] | null; refundedAt?: number | null }[];
  sectionMap: Record<string, number>;
  sizeLabels: { M: string; L: string };
  callbackUrl?: string;
  /**
   * Seçimsiz (bütün adisyon) gönderimde adisyonun kalan tutarı; sepet toplamı buna eşitlenir, cihaz adisyonu kapatır.
   * Servis ücreti (`totals.service`, kalemlerin net payında yok) ayrı satır olarak gider; daha önce cihaza giden
   * servis düşülür. Kalem bazlı ödemeden sonra kalem eklenince adisyon indirimi kalemlere yeniden dağılır; bu kayma
   * aynı KDV oranının kalemlerine işlenir, "Servis ücreti" diye gitmez (inceleme, 26 ve 27 Eki 2026).
   */
  remainingDue?: number;
  /**
   * Bütün adisyon gönderiminde adisyonun daha önce ödenmiş kısmının KDV oranına göre brütü (cihaz fişleri ve
   * AsilPOS'ta kalem seçerek alınan ödemeler) ve cihaza giden servis ücreti. Verilirse sepet her oranda
   * `totals.kdv - prior.byRate` olur: cihaz fişlerinin KDV dökümü AsilPOS'unkiyle aynı kalır.
   */
  prior?: { byRate: Record<string, number>; service: number };
  /** Servis ücretinin KDV oranı (shared/order-calc.ts ile aynı) */
  serviceKdvRate?: number;
}

export interface BuiltBasket {
  basket: TokenxBasket;
  amount: number;
  /** Sepetteki satırlar ve tutarları (kayma dahil): cihazda ödenince ödemenin kalem işaretleri olur */
  lines: { itemId: string; qty: number; amount: number }[];
}

const MAX_NAME = 32;

export function buildBasket(input: BuildBasketInput): BuiltBasket {
  const sectionOf = (rate: number) => {
    const section = input.sectionMap[String(rate)];
    if (section == null) throw new KisimEksikError(rate);
    return section;
  };
  const payLines = itemPayLines(input.items, input.payments ?? []);
  /** Sepet satırları; `cap` satırın çıkabileceği en yüksek tutar (liste fiyatı; servis ve fark satırı artmaz) */
  const slots: { item: TokenxItem; rate: number; gross: number; net: number; cap: number; kind: 'kalem' | 'servis' | 'fark'; itemId?: string; qty?: number }[] = [];
  for (const it of input.items) {
    if (it.voided || it.complimentary) continue;
    const unpaid = it.qty - it.paidQty;
    const wanted = input.selection ? (input.selection.find((s) => s.itemId === it.id)?.qty ?? 0) : unpaid;
    const qty = Math.min(wanted, unpaid);
    if (qty <= 0) continue;
    const net = input.totals.lineNet[it.id] ?? 0;
    if (net <= 0) continue;
    const partNet = itemsBreakdown(input.totals, payLines, [{ lineId: it.id, qty }], paraKesri())[0]?.amount ?? 0;
    const gross = it.unitPrice * qty;
    const label = it.size === 'TEK' ? it.name : `${it.name} ${input.sizeLabels[it.size]}`;
    const item: TokenxItem = {
      name: label.slice(0, MAX_NAME),
      price: it.unitPrice,
      sectionNo: sectionOf(it.kdvRate),
      taxPercent: it.kdvRate * 100,
      quantity: qty * 1000,
      unit: 'Adet',
    };
    slots.push({ item, rate: it.kdvRate, gross, net: partNet, cap: gross, kind: 'kalem', itemId: it.id, qty });
  }
  const sum = () => slots.reduce((a, p) => a + p.net, 0);
  /** Farkı verilen satırlara işler (en büyükten başlayarak; satır tavanını aşmaz, sıfırın altına inmez); kalanı döner */
  const absorb = (list: typeof slots, drift: number) => {
    for (const p of [...list].sort((a, b) => b.net - a.net)) {
      if (drift === 0) break;
      const d = drift > 0 ? Math.min(drift, p.cap - p.net) : Math.max(drift, -p.net);
      p.net += d;
      drift -= d;
    }
    return drift;
  };
  const flat = (rate: number, name: string, price: number, kind: 'servis' | 'fark') => {
    const item: TokenxItem = { name, price, sectionNo: sectionOf(rate), taxPercent: rate * 100, quantity: 1000, unit: 'Adet' };
    slots.push({ item, rate, gross: price, net: price, cap: price, kind });
  };

  if (!input.selection && input.remainingDue != null) {
    // Servis ücretinin cihaza gitmemiş kısmı (önceki bütün adisyon fişleri servisin o anki tutarını taşıdı)
    const serviceRate = input.serviceKdvRate ?? SERVICE_KDV_RATE;
    const service = Math.max(0, input.totals.service ?? 0) - (input.prior?.service ?? 0);
    if (service > 0) flat(serviceRate, SERVICE_LINE, service, 'servis');

    // Oran oran: sepet AsilPOS'un KDV dökümünden önceki fişleri düşünce kalan brüte eşitlenir. Fark önce aynı oranın
    // satırlarına işlenir; yazılamayan artı fark yuvarlamadan büyükse o oranda "İndirim farkı" satırı olur
    if (input.prior && input.totals.kdv) {
      const target = new Map<number, number>();
      for (const k of input.totals.kdv) target.set(k.rate, k.gross);
      for (const [rate, gross] of Object.entries(input.prior.byRate)) target.set(Number(rate), (target.get(Number(rate)) ?? 0) - gross);
      for (const p of slots) if (!target.has(p.rate)) target.set(p.rate, 0);
      for (const [rate, want] of target) {
        const own = slots.filter((p) => p.rate === rate);
        // Fark yalnız kalemlerin indirim payına yazılır; servis satırı AsilPOS'un servisi olarak kalır (inceleme, 27 Eki 2026)
        const left = absorb(own.filter((p) => p.kind === 'kalem'), want - own.reduce((a, p) => a + p.net, 0));
        // Kalem başına en çok 2 kuruşluk kayma indirim yuvarlamasıdır; oranlar arasında dengelenir
        const rounding = 2 * input.items.filter((i) => i.kdvRate === rate && !i.voided && !i.complimentary).length;
        if (left > rounding) flat(rate, ADJUST_LINE, left, 'fark');
      }
    }

    // Kalan kayma (yuvarlama, eksi fark): en büyük kalemden başlayarak indirim payına. Sepette indirimi taşıyacak
    // kalem kalmadıysa (yalnız servis) son çare servis satırına: cihazın toplamı adisyonun kalanından sapmaz
    const drift = absorb(slots.filter((p) => p.kind === 'kalem'), input.remainingDue - sum());
    if (absorb(slots.filter((p) => p.kind === 'servis'), drift) !== 0) {
      throw new Error("Cihaz sepeti adisyonun kalanını tutmuyor; kalanı kalem seçerek ya da AsilPOS'ta alın");
    }
  }
  // Kayma servis ya da fark satırını sıfırladıysa satır gitmez
  const items: TokenxItem[] = slots
    .filter((p) => p.kind === 'kalem' || p.net > 0)
    .map(({ item, gross, net, kind }) =>
      kind === 'kalem' ? (gross - net > 0 ? { ...item, adjust: { description: 'İndirim', discountOrSurcharge: 0, type: 0, totalValue: gross - net } } : item) : { ...item, price: net },
    );
  if (!items.length) throw new Error('Cihaza gönderilecek ücretli kalem yok');
  const basket: TokenxBasket = {
    basketID: input.basketId,
    checkNumber: input.orderNo,
    title: input.title.slice(0, 40),
    ...(input.filter ? { filter: input.filter.slice(0, 40) } : {}),
    ...(input.note ? { note: input.note.slice(0, 100) } : {}),
    documentType: 0,
    createInvoice: false,
    isVoid: false,
    items,
    ...(input.callbackUrl ? { callbackUrl: input.callbackUrl } : {}),
  };
  const lines = slots.filter((p) => p.kind === 'kalem').map((p) => ({ itemId: p.itemId!, qty: p.qty!, amount: p.net }));
  return { basket, amount: sum(), lines };
}

/** Gönderilmiş sepetin KDV oranına göre brütü ve içindeki servis ücreti (önceki fişler için) */
export function basketByRate(basket: Pick<TokenxBasket, 'items'>): { byRate: Record<string, number>; service: number } {
  const byRate: Record<string, number> = {};
  let service = 0;
  for (const it of basket.items ?? []) {
    const gross = Math.round((it.price * it.quantity) / 1000) - (it.adjust?.totalValue ?? 0);
    const rate = String(Math.round(it.taxPercent / 100));
    byRate[rate] = (byRate[rate] ?? 0) + gross;
    if (it.name === SERVICE_LINE) service += gross;
  }
  return { byRate, service };
}

export type MethodKind = 'nakit' | 'kart' | 'yemek' | 'havale' | 'cari' | 'online' | 'diger';

/** Cihazdaki ödeme tipini AsilPOS ödeme türüne çevirir */
export function methodKindFor(type: number): MethodKind {
  switch (type) {
    case TOKENX_PAYMENT.NAKIT:
      return 'nakit';
    case TOKENX_PAYMENT.KREDI_KARTI:
    case TOKENX_PAYMENT.EPOS:
    case TOKENX_PAYMENT.MOBIL:
    case TOKENX_PAYMENT.E_PARA:
      return 'kart';
    case TOKENX_PAYMENT.YEMEK_KARTI:
      return 'yemek';
    case TOKENX_PAYMENT.ACIK_HESAP:
      return 'cari';
    case TOKENX_PAYMENT.PARA_TRANSFERI:
      return 'havale';
    default:
      return 'diger';
  }
}

export interface SalePayment {
  kind: MethodKind;
  type: number;
  amount: number;
  operatorId: number | null;
  description: string | null;
}

/**
 * Cihaz sonucundaki ödeme kalemlerini AsilPOS ödemelerine çevirir. Toplam sepet tutarını aşan kısım (ör.
 * yuvarlama) kırpılır; eksik kalan kısım için kalem üretilmez (adisyon açık kalır, kalan AsilPOS'ta alınır).
 */
export function salePayments(sale: TokenxSale, basketAmount: number): SalePayment[] {
  const raw = (sale.paymentItems ?? [])
    .filter((p) => p.type !== TOKENX_PAYMENT.IKRAM && p.type !== TOKENX_PAYMENT.ODEMESIZ)
    .map((p) => ({ kind: methodKindFor(p.type), type: p.type, amount: Math.round(p.amount), operatorId: p.operatorId ?? null, description: p.description ?? null }));
  return clampPayments(raw, basketAmount);
}

/** Ödemeleri sepet tutarına kırpar: toplamı aşan kısım atılır, sıfır ve eksi kalemler düşer (her sağlayıcı için) */
export function clampPayments<T extends { amount: number }>(payments: T[], basketAmount: number): T[] {
  const out: T[] = [];
  let left = basketAmount;
  for (const p of payments) {
    if (left <= 0) break;
    const amount = Math.min(Math.round(p.amount), left);
    if (amount <= 0) continue;
    out.push({ ...p, amount });
    left -= amount;
  }
  return out;
}

/**
 * KDV oranı → kısım no eşlemesi: cihazdaki kısımlardan, oranı tutan ilk etkin kısım. Oranı okunamayan kısım
 * (`kisimOrani` null: bilinmeyen ya da belirsiz değer) hiçbir orana eşlenmez
 */
export function autoSectionMap(sections: { sectionNo: number; taxPercent: number; status?: number }[]): Record<string, number> {
  const map: Record<string, number> = {};
  for (const s of sections) {
    if (s.status === 0) continue;
    const rate = kisimOrani(s.taxPercent);
    if (rate == null) continue;
    if (!(String(rate) in map)) map[String(rate)] = s.sectionNo;
  }
  return map;
}

/** Sepetin gerektireceği oranlar: kalemlerin (iptal ve ikram dışı) ve servis ücretinin */
export function basketRates(items: Pick<BasketSourceItem, 'kdvRate' | 'voided' | 'complimentary'>[], service: number | null): number[] {
  const rates = new Set(items.filter((i) => !i.voided && !i.complimentary).map((i) => i.kdvRate));
  if (service != null) rates.add(service);
  return [...rates].sort((a, b) => a - b);
}
