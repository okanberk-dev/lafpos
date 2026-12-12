import { allocate, birimAdimi, birimeYuvarla, type Kurus, paraAdi, percentOf, splitEven, splitKdv, tamBirimMi, tamBirimMetni, tl } from './money';
import { hmToMinutes, istanbulParts } from './time';
import { vergiAnahtari, vergiSirasi } from './vergi';

/** Servis ücretinin KDV oranı (yiyecek-içecek servisi; yazarkasa sepetindeki servis satırı da bunu kullanır) */
export const SERVICE_KDV_RATE = 10;

/**
 * Adisyon hesabının tek kaynağı. Sunucu her yazmada bunu çalıştırıp sonucu saklar (otoriter); istemci aynı
 * fonksiyonla gönderilmemiş kalemleri anında gösterir. Fiyatlar KDV dahildir.
 */

export interface CalcLine {
  id: string;
  qty: number;
  /** Seçeneklerin fark fiyatları dahil birim fiyat */
  unitPrice: Kurus;
  kdvRate: number;
  /**
   * Satış anında dondurulan vergi kodu (KP-6b; shared/vergi.ts): yalnız profilinde vergi bölümü olan şubede dolu. Doluysa
   * KDV dökümü oran ve kod başınadır (aynı orandaki iki kod ayrı satır); boşsa yalnız oran başına (Türkiye, bugünkü gibi)
   */
  taxCode?: string | null;
  /** Kaleme özel indirim, satırın toplamı için (birim değil) */
  discount: Kurus;
  /** İkram: ücretlendirilmez ama değeri raporlanır */
  complimentary: boolean;
  /** İptal: ücretlendirilmez, iptal raporuna girer */
  voided: boolean;
}

export type OrderDiscount = { type: 'percent' | 'amount'; value: number } | null;

export interface CalcInput {
  lines: CalcLine[];
  discount?: OrderDiscount;
  /** Servis ücreti yüzdesi (kafede genelde 0) */
  serviceRate?: number;
  serviceKdvRate?: number;
  /**
   * Şube profilinin kesri (shared/profil.ts; yoksa 2, bugünkü Türk lirası). 0 iken (KES, tam şilin) indirim, ikram ve
   * servis sonrası satır ve adisyon toplamı ana birimin katına yarım-yukarı yuvarlanır; KDV dökümü kuruşta kalır.
   * Sunucu ve ekran aynı kesri verir: süreçteki para ayarının tek okuma noktası `paraKesri()` (shared/money.ts)
   */
  kesir?: number;
}

export interface KdvRow {
  rate: number;
  /** Vergi kodu (KP-6b): yalnız kodlu kalemin satırında; Türkiye'de alan hiç yok */
  code?: string;
  /** KDV dahil tutar */
  gross: Kurus;
  /** Matrah */
  base: Kurus;
  kdv: Kurus;
}

export interface OrderTotals {
  /** İptal ve ikram dışındaki kalemlerin brüt toplamı (adet x birim fiyat) */
  gross: Kurus;
  lineDiscounts: Kurus;
  orderDiscount: Kurus;
  /** İkram edilen kalemlerin liste fiyatı değeri */
  complimentary: Kurus;
  /** İptal edilen kalemlerin liste fiyatı değeri */
  voided: Kurus;
  service: Kurus;
  /** Ödenecek tutar */
  total: Kurus;
  kdv: KdvRow[];
  /** Her kalemin bütün indirimler düşüldükten sonra ödenecek payı (iptal/ikram için 0) */
  lineNet: Record<string, Kurus>;
}

export function lineGross(line: Pick<CalcLine, 'qty' | 'unitPrice'>): Kurus {
  return line.qty * line.unitPrice;
}

/** Happy hour kuralı (veritabanı satırı ve açılış verisindeki `HappyHourDTO` aynı alanları taşır) */
export interface HappyHourRule {
  /** 1 = Pazartesi … 7 = Pazar */
  days: number[];
  /** "HH:MM", İstanbul saati */
  start: string;
  end: string;
  percent: number;
  categoryIds: string[];
  productIds: string[];
  active: boolean;
}

/**
 * Ürüne şu an geçerli happy hour indirimi (yüzde, kuralların en yükseği). Gece yarısını aşan aralıkta gece
 * kısmı önceki günün kuralına aittir. Sunucu kalemi eklerken, istemci gönderilmemiş kalemi tahmin ederken
 * aynı fonksiyonu çalıştırır; elle girilen fiyata happy hour uygulanmaz.
 */
export function happyHourPercentAt(rules: HappyHourRule[], product: { id: string; categoryId: string }, nowMs: number): number {
  const p = istanbulParts(nowMs);
  const minute = p.hour * 60 + p.minute;
  let best = 0;
  for (const r of rules) {
    if (!r.active) continue;
    const start = hmToMinutes(r.start);
    const end = hmToMinutes(r.end);
    const inRange = start <= end ? minute >= start && minute < end : minute >= start || minute < end;
    const day = start > end && minute < end ? (p.weekday === 1 ? 7 : p.weekday - 1) : p.weekday;
    if (!inRange || !r.days.includes(day)) continue;
    const scoped = r.productIds.length || r.categoryIds.length;
    const matches = !scoped || r.productIds.includes(product.id) || r.categoryIds.includes(product.categoryId);
    if (matches) best = Math.max(best, r.percent);
  }
  return best;
}

/** Happy hour indirimli birim fiyat: happyHourUnit(14000, 20) = 11200. `kesir` 0'da tam şiline yuvarlanır */
export function happyHourUnit(unit: Kurus, pct: number, kesir = 2): Kurus {
  return pct > 0 ? birimeYuvarla(unit - percentOf(unit, pct), kesir) : unit;
}

export function calcOrder(input: CalcInput): OrderTotals {
  // Kesir 2'de (Türk lirası) yuvarlama yok: `birim` tutarı aynen döndürür, hesap bugünküyle aynı
  const kesir = input.kesir ?? 2;
  const birim = (k: Kurus) => birimeYuvarla(k, kesir);
  const lineNet: Record<string, Kurus> = {};
  let gross = 0;
  let lineDiscounts = 0;
  let complimentary = 0;
  let voided = 0;

  const chargeable: { line: CalcLine; afterLineDiscount: Kurus }[] = [];
  for (const line of input.lines) {
    const g = lineGross(line);
    if (line.voided) {
      voided += g;
      lineNet[line.id] = 0;
      continue;
    }
    if (line.complimentary) {
      complimentary += g;
      lineNet[line.id] = 0;
      continue;
    }
    const d = Math.min(Math.max(0, line.discount), g);
    // Kesir 0: indirim sonrası satır tam ana birim (indirim tutarı yuvarlamanın farkını taşır). Satır liste tutarını
    // aşmaz: birim fiyatı kuruşlu kalem (profilden önce yazılmış ürün, kuruşlu eşitleme) yukarı yuvarlanırsa bir birim
    // aşağı iner; müşteri liste fiyatından fazla ödemez, kalem indirimi eksiye düşmez. Kesir 2'de `birim` tutarı aynen döndürür
    // ve bu düzeltme hiç çalışmaz (brütü eksi bozuk satırda da): Türk lirasının hesabı bugünküyle aynı
    let after = birim(g - d);
    if (kesir < 2 && after > g) after -= birimAdimi(kesir);
    gross += g;
    lineDiscounts += g - after;
    chargeable.push({ line, afterLineDiscount: after });
  }

  const subtotal = gross - lineDiscounts;
  let orderDiscount = 0;
  const disc = input.discount;
  if (disc && subtotal > 0) {
    if (disc.type === 'percent') orderDiscount = percentOf(subtotal, Math.min(100, Math.max(0, disc.value)));
    else orderDiscount = Math.min(subtotal, Math.max(0, Math.round(disc.value)));
    orderDiscount = subtotal - birim(subtotal - orderDiscount);
  }

  // Adisyon indirimini kalemlere matrahları oranında dağıt: KDV dökümü ve kalem bazlı ödeme doğru kalsın.
  const shares = allocate(
    orderDiscount,
    chargeable.map((c) => c.afterLineDiscount),
    kesir,
  );
  // KDV dökümü oran başına; vergi kodlu kalemde oran ve kod başına (KP-6b: Kenya'da %0 sıfır oranlı ile muaf ayrı satır).
  // Kodsuz kalemde anahtar yalnız oran, satırda `code` yok: Türkiye'nin dökümü bugünküyle aynı
  const byRate = new Map<string, { rate: number; code?: string; gross: Kurus }>();
  const add = (rate: number, code: string | null | undefined, g: Kurus) => {
    const key = vergiAnahtari({ rate, code: code || undefined });
    const row = byRate.get(key) ?? { rate, ...(code ? { code } : {}), gross: 0 };
    row.gross += g;
    byRate.set(key, row);
  };
  chargeable.forEach((c, i) => {
    const net = c.afterLineDiscount - (shares[i] ?? 0);
    lineNet[c.line.id] = net;
    add(c.line.kdvRate, c.line.taxCode, net);
  });

  const afterDiscount = subtotal - orderDiscount;
  const service = input.serviceRate ? birim(percentOf(afterDiscount, input.serviceRate)) : 0;
  if (service > 0) add(input.serviceKdvRate ?? SERVICE_KDV_RATE, null, service);

  const kdv: KdvRow[] = [...byRate.values()]
    .filter((r) => r.gross !== 0)
    .sort(vergiSirasi)
    .map(({ rate, code, gross: g }) => {
      const { net, kdv: tax } = splitKdv(g, rate);
      return { rate, ...(code ? { code } : {}), gross: g, base: net, kdv: tax };
    });

  return {
    gross,
    lineDiscounts,
    orderDiscount,
    complimentary,
    voided,
    service,
    total: afterDiscount + service,
    kdv,
    lineNet,
  };
}

type DiscountTotals = Pick<OrderTotals, 'gross' | 'lineDiscounts' | 'orderDiscount'>;

/**
 * Adisyon küçülünce (kalem iptali, ikram, başka adisyona taşıma) saklı indirimin büyüyen kısmı: kalan indirim eksi
 * küçülmeden önceki indirim oranının kalan brüte düşen payı. Tutar indirimi aynı kalırken brüt küçülür, kalem
 * indirimi kalanın daha büyük payı olur; yüzde adisyon indiriminde yalnız 1-2 kuruşluk yuvarlama farkı çıkar.
 */
export function discountGrowth(before: DiscountTotals, after: DiscountTotals): Kurus {
  const now = after.lineDiscounts + after.orderDiscount;
  if (now <= 0) return 0;
  if (before.gross <= 0) return now;
  return now - Math.round(((before.lineDiscounts + before.orderDiscount) * after.gross) / before.gross);
}

/** Kalem bazlı ödemenin bir satırı: kaç adet ve (tutarı yazılan ödemelerde) bu adetlere düşen tutar */
export interface PaidItem {
  itemId: string;
  qty: number;
  amount?: Kurus;
}

/** Kalem bazlı ödeme için satır: ödenen adet ve, biliniyorsa, canlı ödemelerin bu satıra ödediği tutar */
export interface ItemPayLine {
  id: string;
  qty: number;
  paidQty: number;
  /** Bilinmiyorsa (tutarı yazılmamış eski ya da yazarkasa ödemesi) null: adet payları sırayla sayılır */
  paidAmount?: Kurus | null;
}

/**
 * Kalemlerin ödeme satırları. Satırın ödenmiş tutarı ancak bütün ödenmiş adetleri tutarı yazılmış canlı
 * ödemelerden geliyorsa bilinir; iptal edilen ödeme sayılmaz. Sunucu ve ödeme ekranı aynı hesabı kullanır.
 */
export function itemPayLines(
  items: { id: string; qty: number; paidQty: number }[],
  payments: { items: PaidItem[] | null; refundedAt?: number | null }[],
): ItemPayLine[] {
  const paid = new Map<string, { qty: number; amount: Kurus | null }>();
  for (const p of payments) {
    if (p.refundedAt) continue;
    for (const s of p.items ?? []) {
      const cur = paid.get(s.itemId) ?? { qty: 0, amount: 0 };
      paid.set(s.itemId, { qty: cur.qty + s.qty, amount: cur.amount != null && s.amount != null ? cur.amount + s.amount : null });
    }
  }
  return items.map((i) => {
    const p = paid.get(i.id);
    const paidAmount = i.paidQty === 0 ? 0 : p && p.qty === i.paidQty ? p.amount : null;
    return { id: i.id, qty: i.qty, paidQty: i.paidQty, paidAmount };
  });
}

/**
 * Kalem bazlı ödemede seçilen adetlerin satır satır tutarı. Kısmi adetler kalemin net payının adetlere bölünmüş
 * paylarından sırayla alınır. Kalemin kalan bütün adetleri seçildiyse kalan payının tamamı alınır: net pay eksi
 * bu satıra şimdiye kadar ödenen (yuvarlama artığı kalmasın). Ödenen tutar bilinmiyorsa paylar sırayla sayılır;
 * daha önce ödenen adetler baştaki payları tüketmiş sayılır. Bilinmesi önemli: baştaki (büyük) payı ödeyen ödeme
 * iptal edilip adet yeniden ödenirse sıradaki pay 1 kuruş küçük kalır, bütün kalemler ödendiği hâlde adisyonda
 * 0,01 ₺ borç kalıyordu (denetim, 26 Eki 2026).
 */
export function itemsBreakdown(
  totals: Pick<OrderTotals, 'lineNet'>,
  lines: ItemPayLine[],
  selection: { lineId: string; qty: number }[],
  /** Kesir 0'da adet payları tam ana birim (`CalcInput.kesir`) */
  kesir = 2,
): { lineId: string; qty: number; amount: Kurus }[] {
  const out: { lineId: string; qty: number; amount: Kurus }[] = [];
  for (const sel of selection) {
    const line = lines.find((l) => l.id === sel.lineId);
    if (!line || sel.qty <= 0) continue;
    const net = totals.lineNet[line.id] ?? 0;
    const unpaid = line.qty - line.paidQty;
    const qty = Math.min(sel.qty, unpaid);
    if (qty <= 0) continue;
    let amount = 0;
    if (qty === unpaid && line.paidAmount != null) amount = Math.max(0, net - line.paidAmount);
    else {
      const perUnitShares = allocate(net, Array.from({ length: line.qty }, () => 1), kesir);
      for (let i = line.paidQty; i < line.paidQty + qty; i++) amount += perUnitShares[i] ?? 0;
    }
    out.push({ lineId: line.id, qty, amount });
  }
  return out;
}

/**
 * Bölmede ödenmiş satırların yeniden hesaplanan net payıyla ödenen tutarı arasındaki bu kadar fark yuvarlamadır
 * (`splitLineDiscount`); indirim büyümesi denetimiyle aynı sınır (server/services/orders.ts `approveDiscountShrink`)
 */
const SPLIT_ROUNDING: Kurus = 2;

/** Tamamı ödenmiş, ödenen tutarı bilinen satırlarda net pay eksi ödenen tutarın toplamı (0: ödenenle aynı) */
function settledResidue(totals: Pick<OrderTotals, 'lineNet'>, lines: ItemPayLine[]): Kurus {
  let residue = 0;
  for (const l of lines) if (l.paidQty > 0 && l.paidQty >= l.qty && l.paidAmount != null) residue += (totals.lineNet[l.id] ?? 0) - l.paidAmount;
  return residue;
}

/**
 * Satırın ödenmemiş adetlerinden bir kısmı ayrılırken (iptal, ikram, başka adisyona taşıma) kalem indiriminin kalan
 * ve ayrılan parçaya bölüşü; ikisinin toplamı satırın indirimidir. `input` bölmeden önceki adisyon, `lines` onun
 * ödeme satırları (`itemPayLines`).
 * - Ödenmiş adedi olmayan satırda indirim adetle orantılı bölünür (ayrılan parçanın payı yarım-yukarı yuvarlanır).
 * - Ödenmiş adedi olan satırda kalan adetler kalem bazlı ödemenin adet paylarındaki (`itemsBreakdown`, en büyük kalan)
 *   indirimi korur, ayrılan parça kalanını alır. Kalan adetlerin hepsi ödenmişse adisyon indiriminin yeni dağılımının
 *   yuvarlaması da kapatılır: kalan parçanın indirimi en çok `SPLIT_ROUNDING` kuruş kaydırılarak ödenmiş satırların
 *   net payı ödenen tutara eşitlenir. Daha büyük fark yuvarlama değildir (tutar indirimi kalan adetlere biner): bölüş
 *   değişmez, fazla ödeme eskisi gibi reddedilir.
 * Yoksa ödenmiş satırın yeni payı yazılı ödemeyi 1 kuruşla tutmuyordu: adisyon ₺0,01 borçla ve seçilecek kalem
 * kalmadan açık kalıyor ya da işlem "ödenen yeni toplamı aşıyor" diye reddediliyordu (inceleme, 4 Kas 2026).
 */
export function splitLineDiscount(input: CalcInput, lines: ItemPayLine[], lineId: string, part: number): { kept: Kurus; part: Kurus } {
  const line = input.lines.find((l) => l.id === lineId);
  if (!line || part <= 0) return { kept: line?.discount ?? 0, part: 0 };
  if (part >= line.qty) return { kept: 0, part: line.discount };
  const keep = line.qty - part;
  const pay = lines.find((l) => l.id === lineId);
  const kesir = input.kesir ?? 2;
  if (!pay || pay.paidQty <= 0) {
    const share = birimeYuvarla(Math.round((line.discount * part) / line.qty), kesir);
    return { kept: line.discount - share, part: share };
  }
  const gross = lineGross(line);
  const discount = Math.min(Math.max(0, line.discount), gross);
  const unitShares = allocate(gross - discount, Array.from({ length: line.qty }, () => 1), kesir);
  const natural = keep * line.unitPrice - unitShares.slice(0, keep).reduce((a, b) => a + b, 0);
  const split = (kept: Kurus) => ({ kept, part: line.discount - kept });
  if (pay.paidQty < keep || pay.paidAmount == null) return split(natural);

  const keptLines = lines.map((l) => (l.id === lineId ? { ...l, qty: keep } : l));
  const residueWith = (kept: Kurus) =>
    settledResidue(calcOrder({ ...input, lines: input.lines.map((l) => (l.id === lineId ? { ...l, qty: keep, discount: kept } : l)) }), keptLines);
  const residue = residueWith(natural);
  if (residue === 0 || Math.abs(residue) > SPLIT_ROUNDING * birimAdimi(kesir)) return split(natural);
  // Net pay ödenenden fazlaysa kalan parçanın indirimi artar, azsa azalır; ayrılan parça kendi brütünden fazlasını almaz.
  // Kesir 0'da adım tam ana birim
  const step = (residue > 0 ? 1 : -1) * birimAdimi(kesir);
  const lo = Math.max(0, discount - part * line.unitPrice);
  const hi = Math.min(discount, keep * line.unitPrice);
  for (let n = 1, kept = natural + step; n <= SPLIT_ROUNDING && kept >= lo && kept <= hi; n++, kept += step) {
    if (residueWith(kept) === 0) return split(kept);
  }
  return split(natural);
}

/** Kalem bazlı ödemede seçilen adetlerin tutarı (`itemsBreakdown` toplamı) */
export function amountForItems(totals: Pick<OrderTotals, 'lineNet'>, lines: ItemPayLine[], selection: { lineId: string; qty: number }[], kesir = 2): Kurus {
  return itemsBreakdown(totals, lines, selection, kesir).reduce((a, l) => a + l.amount, 0);
}

/**
 * Kalemin ödenmemiş adetlerinin tutarı ("Kalem seç"te satırın kalanı): satırın kalanının tamamını tek başına seçmek
 * bu tutarı öder. Sunucu kalem ödemesini adisyonun ödenecek kalanıyla sınırlar (`remaining` = toplam − ödenen):
 * kısmi ödemeden sonra adisyona indirim yapılınca ödenmiş adetlerin payı küçülür, kalan adetlerin payı ödenecek
 * kalanı aşabilir. Satır da aynı sınırla gösterilir ki kart terminaline fazla tutar girilmesin. Satır `itemPayLines`'tan
 * verilirse satıra ödenmiş tutar düşülür (seçince alınacak tutarla aynı).
 */
export function unpaidLineAmount(totals: Pick<OrderTotals, 'lineNet'>, line: ItemPayLine, remaining: Kurus, kesir = 2): Kurus {
  return Math.min(amountForItems(totals, [line], [{ lineId: line.id, qty: line.qty - line.paidQty }], kesir), Math.max(0, remaining));
}

export interface RefundCalc {
  /** İade sonrası adisyon indirimi: tutar indirimi kalan kalemlerle orantılı küçülür, yüzde aynı kalır */
  discount: OrderDiscount;
  /** İade sonrası ödenecek toplam */
  total: Kurus;
  /** Müşteriye geri verilecek tutar: önceki toplam eksi yeni toplam */
  refund: Kurus;
}

/**
 * Kapanmış adisyonda kalem iadesinin hesabı: sunucu yazarken, ekran onaydan önce aynı hesabı yapar (kasiyerin gördüğü
 * tutar ile kasadan çıkan tutar tutsun; ekran adet × liste fiyatı gösteriyordu, %20 indirimli lattede ₺39 fazla).
 * İade edilen adetler çıkar, adisyon indirimi kalan kalemlerde oranını korur. Yüzde indirim kendiliğinden korunur; tutar
 * indirimi kalanın ara toplamıyla orantılı küçülür: ₺195 indirimli 3 lattede (latte başına ₺130 ödendi) 1 latte iade
 * edilince ₺130 geri verilir. İndirim aynı kalsaydı ₺195 geri verilir, iki lattelik adisyonda tek latte iadesi
 * adisyonun tamamını sıfırlardı. Ödemeler iade sırasında iptal edildiği için satırlar ödenmemiş sayılır; kalem indirimi
 * `splitLineDiscount` ile bölünür (sunucunun kalemi böldüğü hesap).
 */
export function refundCalc(input: CalcInput, selection: readonly { lineId: string; qty: number }[]): RefundCalc {
  const before = calcOrder(input);
  const lines = input.lines.map((l) => ({ ...l }));
  for (const s of selection) {
    const line = lines.find((l) => l.id === s.lineId);
    if (!line || line.voided || line.complimentary || s.qty <= 0) continue;
    if (s.qty >= line.qty) {
      line.voided = true;
      continue;
    }
    const unpaid = lines.map((l) => ({ id: l.id, qty: l.qty, paidQty: 0, paidAmount: 0 }));
    line.discount = splitLineDiscount({ ...input, lines }, unpaid, line.id, s.qty).kept;
    line.qty -= s.qty;
  }
  let discount = input.discount ?? null;
  if (discount?.type === 'amount') {
    const was = before.gross - before.lineDiscounts;
    const kept = calcOrder({ ...input, lines, discount: null });
    const now = kept.gross - kept.lineDiscounts;
    discount = { type: 'amount', value: allocate(before.orderDiscount, [now, Math.max(0, was - now)], input.kesir)[0] ?? 0 };
  }
  const after = calcOrder({ ...input, lines, discount });
  return { discount, total: after.total, refund: before.total - after.total };
}

/**
 * İade sonrası hangi ödeme ne kadar kalır: ödemeler alındıkları sırayla yeni toplamı karşılar, karşılanmayan kısım
 * (son alınandan başlayarak) iade edilir. Dönen dizi ödemelerle aynı sırada kalan tutarlardır (0: tamamı iade). Ekran
 * onaydan önce "Nakit ₺195 kasadan, Kart ₺195 banka POS'undan" diyebilsin diye sunucuyla ortak
 */
export function refundKeeps(payments: readonly { amount: Kurus }[], total: Kurus): Kurus[] {
  let left = Math.max(0, total);
  return payments.map((p) => {
    const keep = Math.min(p.amount, left);
    left -= keep;
    return keep;
  });
}

export interface PaymentLike {
  amount: Kurus;
  refunded?: boolean;
}

export function paidTotal(payments: PaymentLike[]): Kurus {
  return payments.reduce((a, p) => a + (p.refunded ? 0 : p.amount), 0);
}

export function remainingDue(total: Kurus, payments: PaymentLike[]): Kurus {
  return total - paidTotal(payments);
}

/** Yazarkasadan geçmeyen kart ve nakit toplamı (kuruş) */
export interface OffDeviceTotals {
  card: Kurus;
  cash: Kurus;
}

/** `offDeviceTotals`'ın okuduğu ödeme alanları (veritabanının `payments` satırı da olur) */
export interface OffDevicePayment {
  id: string;
  /** Adisyonsuz ödeme açık hesap tahsilatıdır: satış değil */
  orderId: string | null;
  /** Ödeme alınırken dondurulan Z alanı (`cash`, `card`, `meal_card`, `online`, `other`) */
  zField: string;
  amount: Kurus;
  refundedAt?: number | null;
}

/**
 * "Yazarkasadan geçmeyen": satış ödemelerinden mali fişi yazarkasada (ÖKC) kesilmeyenlerin kart ve nakit toplamı. Tanımın
 * tek yeri; X, Z, Raporlar ve AsilPOS Uzaktan bunu kullanır (docs/04-YAZARKASA.md §4.2).
 *
 * Ödeme cihazdan geçmiştir, ancak bir yazarkasa fişinin ödemesiyse: cihaz belgeyi kesip sonucu AsilPOS'a işleyince
 * ödemenin kimliği o fişin `paymentIds`'ine yazılır (`receipts`; eğitim cihazınınki de, eğitimde satır gerçek
 * kullanımdaki gibi çalışsın). Geri kalanı "AsilPOS'a yaz (fiş ayrıca)", "Başka yoldan aldım", kısmi tutar, paylaşımlı
 * hesabın payı ya da yazarkasa bağlantısı kapalıyken alınmıştır: mali fişi cihazda ayrıca kesilmiş olmalı.
 * - Yalnız Z'nin nakit (`cash`) ve kredi kartı (`card`) alanı. Yemek kartı (mali fiş değil bilgi fişi kesilir), havale,
 *   açık hesap, online ve diğer bu satıra girmez; Z'de kendi satırlarındadır.
 * - Bahşiş girmez: satış değildir, mali fiş satış tutarına kesilir (yalnız `amount`).
 * - Kısmi ödemede her ödeme ayrı sayılır: hesabın AsilPOS'ta alınan kısmı girer, aynı hesabın cihazdan geçen kısmı girmez.
 * - İptal edilen ödeme (cihazda fişi iptal edilen dahil) ve açık hesap tahsilatı girmez.
 */
export function offDeviceTotals(payments: readonly OffDevicePayment[], receipts: readonly { paymentIds: readonly string[] }[]): OffDeviceTotals {
  const viaDevice = new Set(receipts.flatMap((r) => r.paymentIds));
  const off = payments.filter((p) => p.orderId != null && p.refundedAt == null && !viaDevice.has(p.id));
  return { card: paidTotal(off.filter((p) => p.zField === 'card')), cash: paidTotal(off.filter((p) => p.zField === 'cash')) };
}

export interface SplitState {
  /** Hesabın bölündüğü kişi sayısı */
  people: number;
  /** Ödenmiş pay sayısı */
  paid: number;
  /** Ödenmemiş pay sayısı */
  left: number;
  /** Ödenmemiş payların tutarları, sırayla (toplamları kalan tutara eşit; eşit bölüşte kuruş artığı baştakilere) */
  shares: Kurus[];
  /** Paylar elle girildi: `shares` kayıtlı tutarlardır. Eşit bölüşte ya da kayıtlı tutarlar geçersizse false */
  manual: boolean;
}

/** Elle payların doğrulamasındaki hata: Türkçe ileti ve kodu (sunucu 400 olarak döner, ekran aynı iletiyi söyler) */
export interface SplitAmountsError {
  code: 'split_amounts_count' | 'split_amount_kurus' | 'split_amount_positive' | 'split_amounts_total' | 'tam_birim';
  message: string;
}

/**
 * Elle girilen pay tutarları geçerli mi: ödenmemiş her paya bir tutar, her biri tam sayı kuruş ve sıfırdan büyük,
 * toplamı o anki kalan tutara kuruşu kuruşuna eşit. Geçerliyse null. Sunucu kaydederken de okurken de buna bakar:
 * hesap değiştiyse kayıtlı tutarlar tutmaz, eşit bölüşe dönülür (bayat tutar çekilmez)
 */
export function splitAmountsError(amounts: readonly number[], left: number, remaining: Kurus, kesir = 2): SplitAmountsError | null {
  if (amounts.length !== left) {
    return { code: 'split_amounts_count', message: `Ödenmemiş ${left} pay var; her paya bir tutar girin (${amounts.length} tutar geldi)` };
  }
  if (amounts.some((a) => !Number.isSafeInteger(a))) return { code: 'split_amount_kurus', message: `Pay tutarı tam ${paraAdi().alt ?? paraAdi().ana} olmalı` };
  if (amounts.some((a) => a <= 0)) return { code: 'split_amount_positive', message: 'Pay sıfır ya da eksi olamaz' };
  // Kesir 0 (tam şilin): pay ödeme tutarıdır, ana birimin katı olmalı. Kesir 2'de her tam kuruş geçer
  if (amounts.some((a) => !tamBirimMi(a, kesir))) return { code: 'tam_birim', message: tamBirimMetni('Pay tutarı', kesir) };
  const sum = amounts.reduce((a, b) => a + b, 0);
  if (sum !== remaining) {
    return { code: 'split_amounts_total', message: `Payların toplamı (${tl(sum)}) kalan tutara (${tl(remaining)}) eşit olmalı` };
  }
  return null;
}

/**
 * Paylaşımlı hesap: kalan tutar ödenmemiş paylara eşit bölünür ya da elle girilen tutarlarla (`amounts`, ödenmemiş
 * payların tutarları sırayla). Elle tutarlar yalnız geçerliyse kullanılır (`splitAmountsError`): bölündükten sonra
 * kalem eklenir, iptal edilir ya da bir pay iptal edilirse sunucu onları düşürür ve paylar kendiliğinden yeniden eşit
 * dağılır; sunucu ödemeyi de bu hesapla alır (istemciye güvenilmez).
 */
export function splitState(people: number, paidShares: number, remaining: Kurus, amounts?: readonly Kurus[] | null, kesir = 2): SplitState {
  const left = Math.max(0, people - paidShares);
  if (left <= 0 || remaining <= 0) return { people, paid: paidShares, left, shares: [], manual: false };
  const manual = !!amounts && splitAmountsError(amounts, left, remaining, kesir) === null;
  return { people, paid: paidShares, left, shares: manual ? [...amounts!] : splitEven(remaining, left, kesir), manual };
}

// ─── Günler arası iade (KP-17a; docs/kenya/iade-tasarim.md §3) ──────────────

/**
 * Önceki günün fişinden iade edilen adetlerin tutarı: kalemin müşterinin ödediği payı (`lineNet`; kalem ve adisyon
 * indirimi düşülmüş, KDV dahil) adetlere eşit bölünür (`allocate`; kesir 0'da tam şilin), iade edilen adetler sıradaki
 * payları alır. Kalemin son adetleri iade edilince tutar `net − önceki iadelerin tutarı`dır: yuvarlama son iadede kapanır,
 * toplam iade ödenen payı hiç aşmaz. `onceAdet` ve `onceTutar` bu kalemin önceki iade belgelerinin toplamı. Adet tam sayı;
 * kalanı aşan adet kalana indirilir (sunucu ayrıca reddeder)
 */
export function iadeSatirTutari(net: Kurus, qty: number, onceAdet: number, onceTutar: Kurus, adet: number, kesir = 2): Kurus {
  const n = Math.max(0, Math.trunc(qty));
  const once = Math.min(n, Math.max(0, Math.trunc(onceAdet)));
  const k = Math.min(n - once, Math.max(0, Math.trunc(adet)));
  if (k <= 0 || net <= 0) return 0;
  if (once + k >= n) return Math.max(0, net - onceTutar);
  const paylar = allocate(net, Array.from({ length: n }, () => 1), kesir);
  let toplam = 0;
  for (let i = once; i < once + k; i++) toplam += paylar[i] ?? 0;
  return Math.min(toplam, Math.max(0, net - onceTutar));
}

/**
 * İade belgesinin KDV dökümü: satırlar oran ve vergi kodu başına (asıl kalemden donmuş), KDV dahil tutar `splitKdv` ile
 * belge başına ayrılır (adisyonun dökümü gibi). Gün toplamı belgelerin dökümlerinin toplamıdır (`vergiDokumuTopla`)
 */
export function iadeKdvDokumu(satirlar: readonly { amount: Kurus; kdvRate: number; taxCode?: string | null }[]): KdvRow[] {
  const m = new Map<string, { rate: number; code?: string; gross: Kurus }>();
  for (const s of satirlar) {
    const code = s.taxCode || undefined;
    const key = vergiAnahtari({ rate: s.kdvRate, code });
    const row = m.get(key) ?? { rate: s.kdvRate, ...(code ? { code } : {}), gross: 0 };
    row.gross += s.amount;
    m.set(key, row);
  }
  return [...m.values()]
    .filter((r) => r.gross !== 0)
    .sort(vergiSirasi)
    .map(({ rate, code, gross }) => {
      const { net, kdv } = splitKdv(gross, rate);
      return { rate, ...(code ? { code } : {}), gross, base: net, kdv };
    });
}

/**
 * İade yollarının sınırı: ödeme türü başına asıl fişte o türle alınan (iptal edilmemiş ödemeler, bahşiş hariç) eksi önceki
 * iade belgelerinde o türle geri verilen. Bir yol bu kalanı aşamaz (nakitle ödenmiş fişin parası M-Pesa'ya iade edilmez)
 */
export function iadeYoluSiniri(
  odemeler: readonly { methodId: string; amount: Kurus }[],
  oncekiIadeler: readonly { methodId: string; amount: Kurus }[],
): Record<string, Kurus> {
  const kalan: Record<string, Kurus> = {};
  for (const p of odemeler) kalan[p.methodId] = (kalan[p.methodId] ?? 0) + p.amount;
  for (const r of oncekiIadeler) if (r.methodId in kalan) kalan[r.methodId] = kalan[r.methodId]! - r.amount;
  for (const k of Object.keys(kalan)) kalan[k] = Math.max(0, kalan[k]!);
  return kalan;
}
