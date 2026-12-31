import { createHash } from 'node:crypto';
import { and, asc, desc, eq, gt, gte, inArray, isNotNull, isNull, lte, or } from 'drizzle-orm';
import { z } from 'zod';
import { cleanRecipientName } from '@shared/teslim';
import { compReasonText } from '@shared/comp';
import { allocate, paraKesri, splitKdv } from '@shared/money';
import { calcOrder, offDeviceTotals } from '@shared/order-calc';
import { PLATFORM_FEE_POS_NAME, posNameKey, posNamesOf, posSlotOf, soldPosName } from '@shared/pos-name';
import { addDays, businessDate, fmtDateShort, isCalendarDate, istanbulParts } from '@shared/time';
import { isCompanyCardMove, type SelectedOption } from '@shared/types';
import { db, schema, type Tx, tx } from '../db/client';
import { env } from '../env';
import { money, toCsv } from '../lib/csv';
import { Effects } from '../lib/effects';
import { bus } from '../lib/events';
import { conflict, HttpError, notFound } from '../lib/http';
import { getSettings, getSyncState, setSyncState, trainingDayNow, trainingMode } from '../lib/settings';
import { internetState, isNetworkError } from '../lib/internet';
import { kasadaEkAcik } from '../lib/profil-kapisi';
import { GUN_SONU_YOLU, panelAyakta, panelIyiGoruldu } from '../lib/panel-durumu';
import { MIN_SECRET_LENGTH, signedFetch } from '../lib/signature';
import { basketByRate } from '../okc/basket';
import { batchesOf, cardBasis } from '../okc/card-basis';
import type { PavoEodRecord } from '../okc/service';
import type { TokenxBasket } from '../okc/tokenx';
import { cesitKodlari, katalogUrunleri, ozetDuz } from '../services/cesit-adi';
import { closedToday, computeSummary, deviceReceipts, lafmaliyetZ, openingCorrectionText, shiftCountsOf, workedUserIdsOf } from '../services/days';
import { dayPushPending, type DevirState, kurusOf, lastClosedRealDay } from '../services/devir';
import { getOpenDay, REFUND_REWRITE, REFUND_VOID } from '../services/orders';
import { anlikBildirim, notify, notifyReady } from './bildirim';
import { dropPending, land, takeOff } from './outbox-flight';
import { GUN_GOVDE_BAYT, yerelUrunAlani } from './yerel-urunler';
import { TEL_KART_ALANI, TEL_KAYNAK } from '@shared/eski-adlar';
import { cesitliAd } from '@shared/urun-alanlari';
import { satisKalemiKimligiMi, urunPerakendeKimligi } from '@shared/urun-kaynagi';
import { iadeNo } from '@shared/iade';
import { PANEL_ANAHTAR_METNI } from '@shared/pos-env';
import { kasaSubesi, subeGerekli } from '../lib/sube';
import { kasaProfili } from '../lib/profil';
import { type GunParasi, GunParaHatasi, gunParasi } from './gun-parasi';
import { MALIYET_SEVIYESI, maliyetDurumu, maliyetDurumunuYaz, maliyetSatiri } from './maliyetler';

/**
 * AsilPOS → lafmaliyet. Gün sonu giden kutusundan imzalı `POST /api/pos/gun` ile gider (lafmaliyet'te canlı); maliyet
 * `GET /api/panel/pos/urunler`'den günde bir gelir. Elle yedek: Satışlar ekranına yüklenen "Ürün;Adet;Tutar" listesi
 * ve Kasa raporu alanları. Bağlantı `.env`'de LAFMALIYET_URL ve LAFMALIYET_SYNC_SECRET yokken kapalı; kurulum
 * modunda kapanan gün (eğitim günü) hiç gönderilmez. docs/03-ENTEGRASYON.md §3-4
 */

export interface SaleLine {
  posName: string;
  siteMenuId: string | null;
  slot: 'M' | 'L' | null;
  qty: number;
  /** kuruş, KDV dahil */
  revenue: number;
  /** kuruş: satırın liste değeri, indirim öncesi (mutlu saat birim fiyata işlenmiş); servis satırında servis ücreti */
  gross: number;
  isService: boolean;
  /** Birleşen satırda ek parçası var (EXTRA SHOT, SYRUP, ALTERNATIF SÜT: içeceğin seçeneğinden gelen) */
  isAddon: boolean;
  /**
   * POS-KİMLİK: Asil yönetim panelinin satış kalemi kimliği (panelden gelen ürünün `extId`'si, metin "184"). Kasada
   * bilinmiyorsa (siteden ya da kasada açılmış ürün, ek parçası, hizmet) ya da birleşen parçalar farklı kalemlerdense null
   */
  saleItemId: string | null;
  /**
   * KP-22b: panelin perakende ürün kimliği (panelden gelen mağaza ürününün `extId`'si `r184` → 184; yalnız mağaza
   * kasasında). Kasada açılmış ürün, kafe kalemi, ek parçası ve hizmette ya da birleşen parçalar farklı ürünlerdense null
   */
  perakendeId: number | null;
  /**
   * Satılan parçaların dondurulan liste birim fiyatları (kuruş) → adet: ana parçada kalemin `basePrice`'ı (boyun liste
   * fiyatı, seçenek, indirim ve mutlu saat öncesi), ekte seçeneğin fiyatı. Fiyatın değiştiği günde birleşen satır iki
   * fiyat taşır (şube fiyatı; gövdede `lines[].listPrices`). Hizmet satırında boş
   */
  listPrices: Map<number, number>;
}

type ItemRow = typeof schema.orderItems.$inferSelect;
export type AddonKey = 'extraShot' | 'syrup' | 'milk';

/** Seçenek eklerinin lafmaliyet'teki ürün adları (ModPOS'taki adlarla aynı) */
const ADDON_NAMES: Record<AddonKey, string> = { extraShot: 'EXTRA SHOT', syrup: 'SYRUP', milk: 'ALTERNATIF SÜT' };
/** Masa servis ücreti: ürün değil, lafmaliyet'te HİZMET satırı (satırların toplamı Z toplamını tutsun) */
export const SERVICE_POS_NAME = 'SERVİS ÜCRETİ';
/** Eklerin sitedeki sabit kalemleri (laffogato menüsü, `extras` kategorisi; server/db/menu-snapshot.json) */
const ADDON_SITE_IDS: Record<AddonKey, string> = { syrup: 'mnu-0080', extraShot: 'mnu-0081', milk: 'mnu-0082' };

/**
 * Kasanın kendi yazdığı lafmaliyet satırının adı mı (servis ücreti, platform ücreti, ekler): başka ürüne verilirse o
 * ürünün satışı bu satıra karışır (platform ücreti adı hizmet de sayılır). Ek adı yalnız ekin site kalemine, platform
 * ücreti yalnız kendi gizli ürününe uyar (`siteId`, `feeProduct`); null: ad serbest
 */
export function reservedPosName(name: string): { siteId: string | null; feeProduct: boolean } | null {
  const key = posNameKey(name);
  if (key === posNameKey(SERVICE_POS_NAME)) return { siteId: null, feeProduct: false };
  if (key === posNameKey(PLATFORM_FEE_POS_NAME)) return { siteId: null, feeProduct: true };
  const addon = (Object.keys(ADDON_NAMES) as AddonKey[]).find((k) => posNameKey(ADDON_NAMES[k]) === key);
  return addon ? { siteId: ADDON_SITE_IDS[addon], feeProduct: false } : null;
}
/** Ek sayılmayan varsayılan seçenek kodları (sitenin `customization` kimlikleri) */
const ADDON_NONE: Partial<Record<AddonKey, string>> = { milk: 'normal', syrup: 'none' };
const isAddonKey = (k: string | null): k is AddonKey => k === 'extraShot' || k === 'syrup' || k === 'milk';

/**
 * Kalemin lafmaliyet'e ayrı satır giden ekleri. Seçim fiyata göre değil koda göre: laktozsuz süt 0 TL'dir ama
 * alternatif süttür (reçete tüketimi); "Normal" süt ve "Şurup yok" ek değildir; ekstra shot adediyle.
 */
export function addonsOf(options: SelectedOption[]): { key: AddonKey; qty: number; price: number }[] {
  const out: { key: AddonKey; qty: number; price: number }[] = [];
  for (const op of options) {
    if (!isAddonKey(op.groupKey) || op.qty <= 0) continue;
    const none = ADDON_NONE[op.groupKey];
    // Kodsuz (eski) seçenekte yalnız ücretli olan ek sayılır
    if (none && (op.code ? op.code === none : op.price <= 0)) continue;
    out.push({ key: op.groupKey, qty: op.qty, price: op.price });
  }
  return out;
}

/**
 * Eklerin site kimlikleri: önce sabit kimlik (yerelde varsa), yoksa `extras` kategorisinde ada göre. Siteye bağlı ürün
 * site kimliği (`site_menu_id`) dolu olandır; ürünü sitenin ya da Asil yönetim panelinin yönetmesi fark etmez
 */
export function addonSiteIds(): Record<AddonKey, string | null> {
  const linked = db
    .select({ name: schema.products.name, siteMenuId: schema.products.siteMenuId, categoryKey: schema.categories.extKey })
    .from(schema.products)
    .innerJoin(schema.categories, eq(schema.categories.id, schema.products.categoryId))
    .where(isNotNull(schema.products.siteMenuId))
    .all();
  const ids = new Set(linked.map((p) => p.siteMenuId));
  const extras = linked.filter((p) => p.categoryKey === 'extras');
  const find = (key: AddonKey, re: RegExp) => (ids.has(ADDON_SITE_IDS[key]) ? ADDON_SITE_IDS[key] : (extras.find((e) => re.test(e.name.toLocaleLowerCase('tr-TR')))?.siteMenuId ?? null));
  return { extraShot: find('extraShot', /shot/), syrup: find('syrup', /şurup|syrup/), milk: find('milk', /süt/) };
}

/**
 * POS-KİMLİK: ürün kimliği → Asil yönetim panelinin satış kalemi kimliği (`sale_items.id`, metin). Yalnız panelden
 * gelen ürün (`extSource = 'panel'`) bilir: `extId` panelin kalemidir. Siteden gelen ve kasada açılan ürünün kalemi
 * kasada bilinmez, satırına kimlik yazılmaz (panel bugünkü gibi site kalemi ve ad ile bulur). Kimlik paketin kurulduğu
 * anda (gün kapanışı ya da "Gönder": `buildDayPayload`) ürünün o anki kaydından çözülür ve giden kutusunda saklanır;
 * gönderimde yeniden çözülmez (çevrimdışı bekleyen gün arada panele bağlanırsa kimlik gitmez, panel adla bulur). Adisyon
 * kalemi ürünün kimliğini taşır; ürün silinmişse kimlik yok
 */
export function panelSaleItemIds(): Map<string, string> {
  const rows = db
    .select({ id: schema.products.id, extId: schema.products.extId })
    .from(schema.products)
    .where(and(eq(schema.products.extSource, 'panel'), isNotNull(schema.products.extId)))
    .all();
  const out = new Map<string, string>();
  for (const r of rows) {
    const ext = r.extId?.trim() ?? '';
    if (satisKalemiKimligiMi(ext)) out.set(r.id, ext);
  }
  return out;
}

/**
 * KP-22b (KP-20b'nin kasa payı): ürün kimliği → panelin perakende ürün kimliği (`perakende_urunler.id`). Yalnız panelden
 * gelen mağaza kalemi (`extSource = 'panel'`, `extId` `r<numara>`; shared/urun-kaynagi.ts `urunPerakendeKimligi`) bilir;
 * kafe kalemi (yalnız rakam: `panelSaleItemIds`), siteden gelen ve kasada açılan ürünün kimliği yoktur. Kimlik, satış
 * kalemininki gibi paketin kurulduğu anda çözülür ve giden kutusunda saklanır
 */
export function panelPerakendeIds(): Map<string, number> {
  const rows = db
    .select({ id: schema.products.id, extSource: schema.products.extSource, extId: schema.products.extId })
    .from(schema.products)
    .where(and(eq(schema.products.extSource, 'panel'), isNotNull(schema.products.extId)))
    .all();
  const out = new Map<string, number>();
  for (const r of rows) {
    const n = urunPerakendeKimligi(r);
    if (n !== null) out.set(r.id, n);
  }
  return out;
}

/** Satır parçalarının kimlikleri: eklerin site kalemleri, panelden gelen ürünlerin satış kalemleri ve perakende kimlikleri */
export interface PartIds {
  addon: Record<AddonKey, string | null>;
  panel: ReadonlyMap<string, string>;
  /** Yalnız mağaza kasasında (profilin mağaza ürün eki): kafe kasasında boş, gövde bayt bayt aynı */
  perakende: ReadonlyMap<string, number>;
  /**
   * Günlerin çeşidi satırda ayrı kalemlerinden niteliksiz olan ürünler (`nitelikOzeti` boş metin): aynı günlerde ürünün
   * bu sütundan önce satılmış kalemi (`null`) de aynı satıra girer. Kafede ve bütün kalemleri eski olan günde boş
   */
  niteliksiz: ReadonlySet<string>;
}

export function partIds(dayIds: string[]): PartIds {
  const magaza = kasadaEkAcik('magazaUrun');
  return { addon: addonSiteIds(), panel: panelSaleItemIds(), perakende: magaza ? panelPerakendeIds() : new Map(), niteliksiz: magaza ? niteliksizUrunler(dayIds) : new Set() };
}

function niteliksizUrunler(dayIds: string[]): Set<string> {
  const rows = db
    .selectDistinct({ productId: schema.orderItems.productId })
    .from(schema.orderItems)
    .innerJoin(schema.orders, eq(schema.orders.id, schema.orderItems.orderId))
    .where(and(inArray(schema.orders.dayId, dayIds), eq(schema.orders.source, 'pos'), eq(schema.orderItems.nitelikOzeti, '')))
    .all();
  return new Set(rows.flatMap((r) => r.productId ?? []));
}

/**
 * Kalemin eklerinin reçete maliyeti (KDV hariç, kuruş; Raporlar › Ürünler ve patron panelinin brüt kârı). Gün sonunun
 * kuralıyla: ekler `addonsOf`, kimlik `addonSiteIds`, maliyet ekin M birim maliyeti × kalem adedi × ek adedi. Maliyeti
 * bilinmeyen ek 0 sayılır, `partial` işaretlenir (lafmaliyet reçetesiz ürüne 0 gönderir, AsilPOS saklamaz)
 */
export function addonCostOf(i: { options: SelectedOption[]; qty: number }, costs: Record<string, number>, ids: Record<AddonKey, string | null>): { cost: number; partial: boolean } {
  let cost = 0;
  let partial = false;
  for (const op of addonsOf(i.options)) {
    const id = ids[op.key];
    const unit = id ? costs[`${id}:M`] : undefined;
    if (unit == null) partial = true;
    else cost += unit * i.qty * op.qty;
  }
  return { cost, partial };
}

interface Part {
  posName: string;
  siteMenuId: string | null;
  slot: 'M' | 'L' | null;
  qty: number;
  /** kuruş: satışta net ciro, ikramda menü değeri */
  value: number;
  isService: boolean;
  /** Ekin parçası (kalemin seçeneğinden ayrılan EXTRA SHOT, SYRUP, ALTERNATIF SÜT) */
  isAddon: boolean;
  /** POS-KİMLİK: panelin satış kalemi (`panelSaleItemIds`); ek parçasında ve kimliği bilinmeyen üründe null */
  saleItemId: string | null;
  /** KP-22b: panelin perakende ürün kimliği (`panelPerakendeIds`); ek parçasında, hizmette ve kimliği olmayan üründe null */
  perakendeId: number | null;
  /**
   * Çeşidi satırda ayrı mağaza kalemi (kalemin `nitelikOzeti`'si `null` değil): perakende kimliği satır anahtarına girer.
   * Ürün, çakışan ada yazılacak stok kodu için. Kafede, Türkçe mağazada ve sütundan önceki kalemde yok: satır eski
   * kuralıyla (kapanmış gün yeniden gönderilirse adları değişmez). Kasada açılmış niteliksiz üründe de yok: ada ve
   * anahtara ekleyeceği bir şey yok, eski kalemiyle tek satırda kalır
   */
  cesit?: { ad: string; ozet: string; productId: string | null };
  /**
   * Parçanın dondurulan liste birim fiyatı (kuruş): ana parçada `basePrice`, ekte seçeneğin fiyatı. Hizmette (servis
   * ücreti, platform ücreti, karaoke odası: menü fiyatı değil, süreden ya da orandan hesaplanır) null
   */
  listPrice: number | null;
}

/**
 * Kalemin değerini ana ürün ve ekleri arasında liste fiyatları oranında böler (satışta ve ikramda aynı oran).
 * POS-KİMLİK (lafmaliyet docs/ASILPOS.md): ana parça panelin satış kalemini taşır; iki boylu üründe (kalem M ya da L
 * satıldı) `slot` site bağı olmasa da yazılır, panel boyu bilmeden L satışını M'ye yazmasın. Hizmet satırına ve ek
 * parçasına kimlik yazılmaz
 */
function itemParts(i: Pick<ItemRow, 'options' | 'unitPrice' | 'basePrice' | 'size' | 'posName' | 'name' | 'isService' | 'extProductId' | 'productId' | 'qty' | 'nitelikOzeti'>, value: number, ids: PartIds, kesir = 2): Part[] {
  const addonIds = ids.addon;
  const addons = addonsOf(i.options);
  const weights = [i.unitPrice - addons.reduce((a, op) => a + op.price * op.qty, 0), ...addons.map((op) => op.price * op.qty)];
  // Kesri olmayan birimde (KES) parçalar da tam ana birim (KP-8; gövdede tutar yuvarlanmaz); kesir 2'de bugünkü gibi kuruş kuruş
  const shares = allocate(value, weights, kesir);
  const size = i.size === 'L' ? 'L' : i.size === 'M' ? 'M' : 'TEK';
  const posName = soldPosName(i.posName, i.name, size, getSettings().posSizeSuffix);
  // Platform ücreti hizmettir (mal maliyeti yok, KDV hizmet oranıyla); ürünün işareti oda sayacı için bilerek kapalı
  const isService = i.isService || posNameKey(posName) === posNameKey(PLATFORM_FEE_POS_NAME);
  const saleItemId = !isService && i.productId ? (ids.panel.get(i.productId) ?? null) : null;
  const perakendeId = !isService && i.productId ? (ids.perakende.get(i.productId) ?? null) : null;
  const slot = posSlotOf(i.extProductId, size) ?? (saleItemId && size !== 'TEK' ? size : null);
  // Mağazanın çeşidi satırın adında ("DENEME TABAK · Mavi"): satışta dondurulan özetle, değerler dosyadaki yazımıyla
  const ozet = i.nitelikOzeti != null ? ozetDuz(i.nitelikOzeti) : i.productId && ids.niteliksiz.has(i.productId) ? '' : null;
  const cesit = !isService && ozet !== null && (ozet || perakendeId !== null) ? { ad: posName, ozet, productId: i.productId } : undefined;
  return [
    { posName: cesit ? cesitliAd(cesit.ad, cesit.ozet) : posName, ...(cesit ? { cesit } : {}), siteMenuId: i.extProductId, slot, qty: i.qty, value: shares[0] ?? value, isService, isAddon: false, saleItemId, perakendeId, listPrice: isService ? null : i.basePrice },
    ...addons.map((op, k) => ({
      posName: ADDON_NAMES[op.key],
      siteMenuId: addonIds[op.key],
      slot: addonIds[op.key] ? ('M' as const) : null,
      qty: i.qty * op.qty,
      value: shares[k + 1] ?? 0,
      isService: false,
      isAddon: true,
      saleItemId: null,
      perakendeId: null,
      listPrice: op.price,
    })),
  ];
}

/**
 * Satır anahtarı `posName|siteMenuId|slot`; boy yalnız siteye bağlı parçada anahtara girer (`posSlotOf`). POS-KİMLİK'in
 * bağsız iki boylu üründe yazdığı `slot` anahtara girmez: aynı adı taşıyan bağsız ürünler (panelden gelen ve kasada
 * açılan) bugünkü gibi tek satırda toplanır, satır bölünmez, ad değişmez. Çeşidi satırda ayrı mağaza kaleminde (`cesit`)
 * perakende kimliği de anahtardadır: aynı ad ve renkteki iki ürün (farklı ölçü, farklı fiyat) iki satırdır
 */
const partKey = (p: Pick<Part, 'posName' | 'siteMenuId' | 'slot' | 'cesit' | 'perakendeId'>) =>
  `${posNameKey(p.posName)}|${p.siteMenuId ?? ''}|${p.siteMenuId ? (p.slot ?? '') : ''}${p.cesit ? `|r${p.perakendeId ?? ''}` : ''}`;

/**
 * Günün çakışan çeşit satırlarının kodlu adları: satır anahtarı → ad ("DENEME TABAK · Mavi [DT-01]"). Kural
 * server/services/cesit-adi.ts `cesitKodlari` (kasanın kendi listeleriyle ortak); burada ad, ürünün POS adıdır. Panel bir
 * günde bir ada bir satır ister (`parsePosDay`)
 */
function cakisanCesitler(parts: Part[]): Map<string, string> {
  const adaylar = new Map(parts.flatMap((p) => (p.cesit ? [[partKey(p), { ...p.cesit, perakendeId: p.perakendeId }] as const] : [])));
  const suffix = getSettings().posSizeSuffix;
  const ulke = kasaProfili().ulke;
  return cesitKodlari(
    adaylar,
    parts.map((p) => ({ ad: p.posName, perakendeId: p.perakendeId })),
    katalogUrunleri,
    (u) => posNamesOf(u, suffix, ulke).map((n) => n.name),
  );
}

/** Sıralamada boy: M, L, boysuz (tutarlı karşılaştırma için) */
const slotRank = (s: 'M' | 'L' | null) => (s === 'M' ? 0 : s === 'L' ? 1 : 2);

/**
 * Satırları `posName|siteMenuId|slot` anahtarıyla toplar ve günde bir ada bir satır kuralını (lafmaliyet
 * `parsePosDay`) sağlar: aynı ad iki farklı kaleme / boya düşerse ikinciye boy eki, yine çakışırsa site kimliği
 * eklenir. Siteye bağlı satır kalemiyle eşleştiği için ad yalnız bağsız üründe önemlidir; bağsız satır adını korur.
 * Panelin satış kalemi ve bağsız parçanın boyu anahtara girmez (satır bölünmez, ad değişmez): birleşen parçaların kalemi
 * ya da boyu farklıysa satır kimliksiz ve boysuz gider (panel bugünkü sırayla, adla bulur). Perakende kimliği de (KP-22b)
 * anahtara girmez: aynı adla birleşen parçalar farklı üründense (ya da biri kimliksizse) satır perakende kimliksiz gider.
 * Çeşidi satırda ayrı mağazada (`cesit`; server/lib/profil-kapisi.ts `cesitSatirda`) kimlik anahtardadır, satırlar birleşmez.
 * `satilmayan`: günün ikram ve iptal parçaları; satıra girmez, çeşidin adını (`names`) satılanlarla aynı kuralla alır
 */
function mergeParts(parts: (Part & { gross: number })[], satilmayan: Part[] = []): { lines: SaleLine[]; names: Map<string, string> } {
  const groups = new Map<string, SaleLine>();
  const names = cakisanCesitler([...parts, ...satilmayan]);
  for (const p of parts) {
    const k = partKey(p);
    const cur = groups.get(k);
    const line = cur ?? { posName: names.get(k) ?? p.posName, siteMenuId: p.siteMenuId, slot: p.slot, qty: 0, revenue: 0, gross: 0, isService: p.isService, isAddon: false, saleItemId: p.saleItemId, perakendeId: p.perakendeId, listPrices: new Map<number, number>() };
    if (!cur) groups.set(k, line);
    else {
      if (line.saleItemId !== p.saleItemId) line.saleItemId = null;
      if (line.perakendeId !== p.perakendeId) line.perakendeId = null;
      // Bağsız satırda boy anahtara girmez: boyu farklı parçalar birleşirse satır boysuz ve kimliksiz gider (eski davranış)
      if (line.slot !== p.slot) {
        line.slot = null;
        line.saleItemId = null;
        line.perakendeId = null;
      }
    }
    line.qty += p.qty;
    line.revenue += p.value;
    line.gross += p.gross;
    line.isAddon ||= p.isAddon;
    if (p.listPrice != null && Number.isInteger(p.listPrice) && p.listPrice >= 0) line.listPrices.set(p.listPrice, (line.listPrices.get(p.listPrice) ?? 0) + p.qty);
  }
  const suffix = getSettings().posSizeSuffix;
  const rank = (l: SaleLine) => (l.siteMenuId ? 1 : 0);
  const ordered = [...groups.entries()].sort(
    ([, a], [, b]) => rank(a) - rank(b) || (a.siteMenuId ?? '').localeCompare(b.siteMenuId ?? '') || slotRank(a.slot) - slotRank(b.slot),
  );
  const reserved = new Set(ordered.map(([, l]) => posNameKey(l.posName)));
  const used = new Set<string>();
  const free = (name: string) => !used.has(posNameKey(name)) && !reserved.has(posNameKey(name));
  for (const [k, l] of ordered) {
    if (used.has(posNameKey(l.posName))) {
      const sizeTail = l.slot ? suffix[l.slot].trim() : '';
      const sized = sizeTail && !posNameKey(l.posName).endsWith(` ${posNameKey(sizeTail)}`) ? `${l.posName} ${sizeTail}` : null;
      let name = [sized, `${sized ?? l.posName} (${l.siteMenuId ?? 'yerel'})`].find((c): c is string => !!c && free(c));
      for (let n = 2; !name; n++) if (free(`${l.posName} (${n})`)) name = `${l.posName} (${n})`;
      l.posName = name;
    }
    used.add(posNameKey(l.posName));
    names.set(k, l.posName);
  }
  return { lines: [...groups.values()].sort((a, b) => b.revenue - a.revenue || a.posName.localeCompare(b.posName, 'tr')), names };
}

/** Kapanmış POS adisyonlarının koşulu (online siparişler hariç: tahsil edilmez, sitenin cirosudur) */
const closedPosWhere = (dayIds: string[]) =>
  and(inArray(schema.orders.dayId, dayIds), eq(schema.orders.status, 'kapali'), eq(schema.orders.source, 'pos'));

function closedPosOrders(dayIds: string[]) {
  if (!dayIds.length) return [];
  return db.select().from(schema.orders).where(closedPosWhere(dayIds)).all();
}

function salesOf(dayIds: string[], ids = partIds(dayIds), kesir = paraKesri(), satilmayan: ItemRow[] = []) {
  const ayri = satilmayan.flatMap((i) => itemParts(i, 0, ids, kesir));
  const orders = closedPosOrders(dayIds);
  if (!orders.length) return mergeParts([], ayri);
  // Kalemler alt sorguyla: adisyon kimlikleri bağlanmaz (SQLite bir sorguda en çok 32.766 değişken alır)
  const saleIds = db.select({ id: schema.orders.id }).from(schema.orders).where(closedPosWhere(dayIds));
  const items = db.select().from(schema.orderItems).where(inArray(schema.orderItems.orderId, saleIds)).all();
  const totals = new Map(orders.map((o) => [o.id, o.totals ?? calcOrder({ lines: [] })]));
  const parts: (Part & { gross: number })[] = [];
  for (const i of items) {
    if (i.voided || i.complimentary) continue;
    // Liste değeri aynı oranla bölünür (indirim öncesi): satırın liste − ciro farkı indirim payıdır
    const gross = itemParts(i, i.qty * i.unitPrice, ids, kesir);
    parts.push(...itemParts(i, totals.get(i.orderId)?.lineNet[i.id] ?? 0, ids, kesir).map((p, k) => ({ ...p, gross: gross[k]?.value ?? 0 })));
  }
  // Servis ücreti ayrı hizmet satırı, adedi servis ücretli adisyon sayısı
  for (const t of totals.values()) {
    if (t.service > 0) parts.push({ posName: SERVICE_POS_NAME, siteMenuId: null, slot: null, qty: 1, value: t.service, gross: t.service, isService: true, isAddon: false, saleItemId: null, perakendeId: null, listPrice: null });
  }
  return mergeParts(parts, ayri);
}

/** Kapanmış POS adisyonlarından ürün satış satırları (iptal, ikram ve online siparişler hariç); servis ücreti
 * varsa ayrı hizmet satırı. Satırların toplamı adisyonların toplamına (Z toplamına) eşittir. */
export function salesLines(dayIds: string[]): SaleLine[] {
  return salesOf(dayIds).lines;
}

export function daysInRange(from: string, to: string) {
  return db
    .select()
    .from(schema.businessDays)
    .where(and(gte(schema.businessDays.date, from), lte(schema.businessDays.date, to)))
    .orderBy(asc(schema.businessDays.date))
    .all();
}

/**
 * lafmaliyet Satışlar ekranının okuduğu biçim (noktalı virgül, Türkçe ondalık, KDV dahil tutar). lafmaliyet'in
 * yapıştırma ayrıştırıcısı tırnak bilmez, sekmeyi ayraç sayar: POS adındaki satır sonu ve sekme boşluğa, noktalı
 * virgül virgüle döner (her satır bir ürün, üç hücre). Hücreler server/lib/csv.ts ile yazılır: Excel'de açılınca
 * =, +, -, @ ile başlayan ad formül olarak çalışmaz (başına ' konur, lafmaliyet adın başındaki '’u atar).
 */
export function salesCsv(from: string, to: string): string {
  const lines = salesLines(daysInRange(from, to).map((d) => d.id));
  const name = (s: string) => s.replace(/[\r\n\t]+/g, ' ').replace(/;/g, ',').trim();
  return toCsv([['Ürün', 'Adet', 'Tutar'], ...lines.map((l) => [name(l.posName), l.qty, money(l.revenue)])]);
}


/** Gövdedeki serbest metin (neden) en çok 200 karakter (docs/03-ENTEGRASYON.md §4) */
const cap = (text: string | null | undefined) => (text == null ? null : text.slice(0, 200));
/** `refunds[]` ve `iptal[]` en çok bu kadar satır (gövde büyümesin; lafmaliyet de aynı sınırla okur) */
const LIST_MAX = 2000;
/** `lines[].listPrices` en çok bu kadar fiyat (docs/03-ENTEGRASYON.md §4) */
const LIST_PRICES_MAX = 20;

/**
 * Satırın dondurulan liste fiyatları gövdede (`lines[].listPrices`, şube fiyatı): `[{ price: TL, qty }]`, fiyat sırasıyla.
 * 20'den çok fiyat varsa en çok satılan 20'si (eşitlikte ucuzu) kalır; fiyatsız satırda (hizmet: servis, platform ücreti,
 * oda) alan yok. Ad, kişi yok
 */
function listPricesOf(prices: Map<number, number>, para: GunParasi): { listPrices?: { price: number; qty: number }[] } {
  if (!prices.size) return {};
  const kept = [...prices.entries()].sort((a, b) => b[1] - a[1] || a[0] - b[0]).slice(0, LIST_PRICES_MAX);
  return { listPrices: kept.sort((a, b) => a[0] - b[0]).map(([price, qty]) => ({ price: para.tutar(price, 'lines.listPrices.price'), qty })) };
}

/**
 * POS-KİMLİK (`lines[]`, `ikram[]`, `iptal[]`): panelin satış kalemi kimliği yalnız biliniyorsa yazılır (metin); yoksa
 * alan hiç gitmez (panel yok sayar; gövde büyümez). Eski panel alanı tanımaz, atar
 */
function saleItemField(id: string | null): { saleItemId?: string } {
  return id ? { saleItemId: id } : {};
}

/**
 * KP-22b (`lines[]`): panelin perakende ürün kimliği yalnız biliniyorsa yazılır (sayı); yoksa alan hiç gitmez. Kafe
 * kasasında hiç yazılmaz (gövde bayt bayt aynı). Alanı bilmeyen panel atar (KP-20b'nin panel payı satırı kataloğa bağlar)
 */
function perakendeField(id: number | null): { perakendeId?: number } {
  return id === null ? {} : { perakendeId: id };
}

/** İkram türü: eski kayıtta boş = ikram */
const compKindOf = (k: string | null): 'ikram' | 'odenmez' | 'zayi' => (k === 'odenmez' || k === 'zayi' ? k : 'ikram');

/**
 * Ödenmezin kişi türü (kişinin kendisi, adı ve kimliği gitmez; KVKK): kayıtlı müşteri `musteri`, personelden patron rolü
 * `patron`, öteki personel `personel`. Kişisiz ödenmez ve ikram, zayi null
 */
function personKindOf(i: Pick<ItemRow, 'compKind' | 'compPersonKind' | 'compPersonId'>, roles: Map<string, string>): 'personel' | 'musteri' | 'patron' | null {
  if (i.compKind !== 'odenmez' || !i.compPersonKind) return null;
  if (i.compPersonKind === 'customer') return 'musteri';
  return i.compPersonId && roles.get(i.compPersonId) === 'patron' ? 'patron' : 'personel';
}

/** Bu günün (aynı tarih) lafmaliyet'ten 200 almış gövdeleri */
const sentDayRows = (date: string) =>
  db
    .select({ createdAt: schema.outbox.createdAt })
    .from(schema.outbox)
    .where(and(eq(schema.outbox.target, 'lafmaliyet'), eq(schema.outbox.dedupeKey, `gun:${date}`), isNotNull(schema.outbox.sentAt)))
    .all();

/**
 * Gönderim sırası: bu günün lafmaliyet'ten 200 almış kayıt sayısı + 1. Tarihe ya da saate bağlı değil (altın gövde
 * sabit kalır). Gövde kurulurken önizleme için yazılır, gönderilirken yeniden (`sendDue`, gönderimler sırayla): yanıtı
 * beklenen gönderim sürerken kuyruğa giren gövde aynı sırayı almaz
 */
function revisionOf(date: string): number {
  return sentDayRows(date).length + 1;
}

type DayCorrectionState = Pick<typeof schema.businessDays.$inferSelect, 'date' | 'reopenedAt' | 'reopenReason' | 'recountReason' | 'recountedAt'>;

/**
 * Günün son düzeltmesi ve anı: kapandıktan sonra kaydedilmiş sayımı değiştirmek (`recount`) ya da günü yeniden açmak
 * (`reopen`). Yeniden açılış sayım düzeltmesini siler: ikisi de varsa sayım yeniden açılıştan sonradır
 */
function correctionOf(day: DayCorrectionState) {
  if (day.recountReason) return { kind: 'recount' as const, reason: cap(day.recountReason)!, at: day.recountedAt ?? 0 };
  if (day.reopenedAt != null) return { kind: 'reopen' as const, reason: cap(day.reopenReason) ?? '', at: day.reopenedAt };
  return null;
}

/**
 * `builtAt`'te kurulan gövdenin düzeltmesi. Düzeltme yalnız ondan sonra kurulan ve lafmaliyet'in kabul ettiği (200)
 * İLK gövdeyle gider: sonraki gönderim (Pavo'nun gün sonu sonucu, elle "Gönder", geçmiş günler) yeni sıradır ama düzeltme
 * değildir. Düzeltmeden önce kurulan gövde (yoldayken düzeltme geldi) onu taşımaz: verisi düzeltmeden öncedir
 */
function correctionFor(day: DayCorrectionState, builtAt: number): { kind: 'reopen' | 'recount'; reason: string } | null {
  const c = correctionOf(day);
  if (!c || builtAt < c.at) return null;
  // Düzeltmeden sonra kurulmuş bir gövde 200 aldıysa ulaştı (gönderimler sırayla: ilki onu taşıdı)
  const delivered = sentDayRows(day.date).some((r) => r.createdAt >= c.at);
  return delivered ? null : { kind: c.kind, reason: c.reason };
}

/**
 * Günün iadeleri (iptal edilen ödemeler): kalem iadesinde iptal edilip kalanı yeniden yazılan ödemenin yeniden yazılan
 * kısmı düşer, iade raporundaki gibi (reports.ts `refundReport`). Ad ödeme türünün adıdır, kişi değil. Aynı gün iptal
 * edilen açık hesap tahsilatı (KS33; siparişsiz, müşterili ödeme, `voidCustomerCollection`) `kind: "tahsilat"` taşır
 * (KS38). Satış ödemesinin iptali alansız gider: panel alansız satırı ödeme iptali sayar ve kafenin gövdesi değişmez
 */
function refundsOf(dayId: string, para: GunParasi) {
  const pays = db.select().from(schema.payments).where(eq(schema.payments.dayId, dayId)).orderBy(asc(schema.payments.createdAt), asc(schema.payments.id)).all();
  const channels = new Map(db.select({ id: schema.paymentMethods.id, channel: schema.paymentMethods.channel }).from(schema.paymentMethods).all().map((m) => [m.id, m.channel]));
  const rewritten = new Map<string, number>();
  for (const p of pays) if (p.note?.startsWith(REFUND_REWRITE)) rewritten.set(p.note.slice(REFUND_REWRITE.length), p.amount);
  return pays
    .filter((p) => p.refundedAt != null && p.amount - (rewritten.get(p.id) ?? 0) > 0)
    .sort((a, b) => a.refundedAt! - b.refundedAt! || a.id.localeCompare(b.id))
    .slice(0, LIST_MAX)
    .map((p) => ({
      amount: para.tutar(p.amount - (rewritten.get(p.id) ?? 0), 'refunds.amount'),
      zField: p.zField,
      name: p.methodName,
      channel: channels.get(p.methodId) ?? null,
      reason: cap(p.refundReason),
      ...(p.orderId == null && p.customerId != null ? { kind: 'tahsilat' as const } : {}),
    }));
}

/**
 * Gün kapanınca Pavo'nun banka gün sonu bekleniyorsa ilk gövde en çok bu kadar tutulur (25 Kasım 2026): gün sonu bitince
 * (alındı, alınamadı ya da atlandı; okc/service.ts saveEod) gün sonucuyla hemen gider ve lafmaliyet tek e-posta gönderir.
 * Bitmezse tutulan gövde bu sürenin sonunda `bankPosPending: true` ile gider; lafmaliyet kısa bekler, e-postayı yine
 * gönderir. 24 Kasım'da gün sonu 58 sn sürdü; cihazın üst sınırı 30 + 180 sn (pavoTiming)
 */
export const EOD_FIRST_PUSH_HOLD_MS = 150_000;

/**
 * lafmaliyet'in gün sonu e-postası Pavo'yu beklesin mi (`bankPosPending`; docs/03-ENTEGRASYON.md §4.9): yalnız Pavo
 * seçiliyken gider. Kapanışta (`atClose`) otomatik gün sonu başlayacaksa true; sonra günün kaydına göre: sürüyorsa true,
 * bittiyse ya da atlandıysa (ya da hiç denenmediyse) false
 */
function bankPosPendingOf(dayId: string, atClose?: boolean): boolean | undefined {
  if (getSettings().okcProvider !== 'pavo') return undefined;
  const eod = getSyncState<Pick<PavoEodRecord, 'status'>>(`pavo.eod.${dayId}`);
  if (eod) return eod.status === 'running';
  return atClose === true;
}

/**
 * Sözleşme §4: bir iş gününün paketi (tutarlar TL). `eodAtClose`: gün şimdi kapandı ve Pavo'nun otomatik gün sonu
 * başlayacak (`bankPosPending` için; verilmezse günün kaydından)
 */
export function buildDayPayload(dayId: string, opts: { eodAtClose?: boolean } = {}) {
  const day = db.select().from(schema.businessDays).where(eq(schema.businessDays.id, dayId)).get();
  if (!day) throw notFound('Gün');
  const summary = day.summary ?? computeSummary(db, day);
  // Gövdenin parası şubenin uygulanan profilinden (KP-8): Türk lirasında bugünkü toTL ve `currency` yok; kesri olmayan
  // birimde (KES) tutar tam ana birim, tam olmayan tutar gövdeyi kurdurmaz (server/sync/gun-parasi.ts)
  const para = gunParasi(kasaProfili());
  const z = lafmaliyetZ(day, summary, para.tutar);
  const ids = partIds([day.id]);
  // İkram: Z'nin `offRevenue`'u gibi yalnız kapanmış adisyonlardan (iptal edilen adisyonun ikramı tüketim değil);
  // içeceğin ekleri ayrı kayıt, menü değeri satıştaki oranla bölünür
  const closedIds = closedPosOrders([day.id]).map((o) => o.id);
  const comps = closedIds.length
    ? db.select().from(schema.orderItems).where(and(inArray(schema.orderItems.orderId, closedIds), eq(schema.orderItems.complimentary, true), eq(schema.orderItems.voided, false))).orderBy(asc(schema.orderItems.createdAt), asc(schema.orderItems.id)).all()
    : [];
  // İptaller: günün bütün kasa adisyonlarından (kapanmış, açık, iptal edilmiş; Z'nin iptal toplamı gibi), online hariç
  const posIds = db.select({ id: schema.orders.id }).from(schema.orders).where(and(eq(schema.orders.dayId, day.id), eq(schema.orders.source, 'pos')));
  const voids = db.select().from(schema.orderItems).where(and(inArray(schema.orderItems.orderId, posIds), eq(schema.orderItems.voided, true))).orderBy(asc(schema.orderItems.createdAt), asc(schema.orderItems.id)).all();
  const { lines, names } = salesOf([day.id], ids, para.kesir, [...comps, ...voids]);
  const roles = new Map(db.select({ id: schema.users.id, role: schema.users.role }).from(schema.users).all().map((u) => [u.id, u.role as string]));
  const methods = methodsById();
  const compTotal = (kind: 'ikram' | 'odenmez' | 'zayi') => comps.filter((i) => compKindOf(i.compKind) === kind).reduce((a, i) => a + i.qty * i.unitPrice, 0);
  const ikramTotal = compTotal('ikram');
  const odenmezTotal = compTotal('odenmez');
  // Yazarkasadan geçmeyen: eski Z'de yok, ödemelerden yeniden hesaplanır (kural tek: shared/order-calc.ts)
  const offDevice =
    summary.offDevice ??
    offDeviceTotals(
      db.select().from(schema.payments).where(and(eq(schema.payments.dayId, day.id), isNull(schema.payments.refundedAt))).all(),
      deviceReceipts(db, [day.id]),
    );
  // Yazarkasanın (ÖKC) mali Z'si: günün en son tamamlanan cihaz fişinden; Pavo satış sonucunda Z yok (boş)
  const okc = db
    .select({ zNo: schema.fiscalReceipts.zNo })
    .from(schema.fiscalReceipts)
    .where(
      and(
        inArray(schema.fiscalReceipts.orderId, db.select({ id: schema.orders.id }).from(schema.orders).where(eq(schema.orders.dayId, day.id))),
        eq(schema.fiscalReceipts.status, 'tamamlandi'),
        isNotNull(schema.fiscalReceipts.zNo),
      ),
    )
    .orderBy(desc(schema.fiscalReceipts.completedAt), desc(schema.fiscalReceipts.id))
    .get();
  const correction = correctionFor(day, Date.now());
  // Banka POS'unun gördüğü ama Z'nin kart alanına girmeyen tutarlar (lafmaliyet kart farkını bunlarla açıklar)
  const cardPays = db
    .select({ orderId: schema.payments.orderId, amount: schema.payments.amount, tip: schema.payments.tip })
    .from(schema.payments)
    .where(and(eq(schema.payments.dayId, day.id), eq(schema.payments.zField, 'card'), isNull(schema.payments.refundedAt)))
    .all();
  // Pavo banka gün sonu ve AsilPOS kıyası (gün kapandıktan sonra gelir; gelince gün yeniden gönderilir, okc/service.ts
  // saveEod). Pavo yoksa ya da henüz denenmediyse alan gitmez; eski panel bilmediği alanı yok sayar
  const eod = getSyncState<
    Pick<PavoEodRecord, 'status' | 'batchNo' | 'at' | 'grandTotalKurus' | 'dayCardKurus' | 'message' | 'acquirers'> &
      Partial<Pick<PavoEodRecord, 'errorCode' | 'deviceDateTime' | 'trigger' | 'dayClosed' | 'earlier'>>
  >(`pavo.eod.${day.id}`);
  // 'running' (cihazda gün sonu sürüyor) sözleşmede yok: lafmaliyet bilinmeyen durumu sessizce atardı. Gün sonu bitince
  // gün yeniden gönderilir
  const bankPos =
    eod && eod.status !== 'skipped' && eod.status !== 'running'
      ? {
          status: eod.status,
          batchNo: eod.batchNo,
          at: new Date(eod.at).toISOString(),
          pavoCard: eod.grandTotalKurus != null ? para.tutar(eod.grandTotalKurus, 'bankPos.pavoCard') : null,
          [TEL_KART_ALANI]: eod.dayCardKurus != null ? para.tutar(eod.dayCardKurus, 'bankPos.dayCard') : null,
          diff: eod.grandTotalKurus != null && eod.dayCardKurus != null ? para.tutar(eod.grandTotalKurus - eod.dayCardKurus, 'bankPos.diff') : null,
          acquirers: eod.acquirers.map((a) => ({ name: a.name, count: a.count, total: a.totalKurus != null ? para.tutar(a.totalKurus, 'bankPos.acquirers.total') : null })),
          message: eod.message,
          // Cihazın hata kodu (alınamayan gün sonu, ör. 5085); alındıysa boş
          errorCode: eod.errorCode ?? null,
          // Günün bütün başarılı banka gün sonları (gün içinde elle alınan dahil), eskiden yeniye: yukarıdaki kıyas yalnız
          // son batch'indir, öncekinin tutarı yalnız burada (§4.9)
          batches: batchesOf({ deviceDateTime: null, trigger: 'otomatik', ...eod } as PavoEodRecord)
            .slice(-BATCH_MAX)
            .map((b) => ({
              batchNo: b.batchNo,
              at: new Date(b.at).toISOString(),
              total: b.grandTotalKurus != null ? para.tutar(b.grandTotalKurus, 'bankPos.batches.total') : null,
              trigger: b.trigger === 'elle' ? ('elle' as const) : ('otomatik' as const),
              dayClosed: b.dayClosed !== false,
            })),
          // AsilPOS'ta günün bankaya giden bütün kartı (Z kartı + kart bahşişi + kartla tahsilat − yazarkasadan geçmeyen,
          // bahşişiyle − cihazda fişi iptal edilen); gün açıkken null
          dayCard: dayCardOf(day.id, para),
        }
      : null;
  // Önceki gün iadelerinin belge listesi gövde bütçesine sığdırılır (B-03); bloğu olmayan gövde (kafe) ölçülmez, aynen döner
  return iadeBelgeleriniSigdir({
    version: 1,
    source: TEL_KAYNAK,
    // Bu günün kaçıncı gönderimi (lafmaliyet sürüm geçmişini tutar) ve varsa düzeltmenin türü ve nedeni
    revision: revisionOf(day.date),
    ...(correction ? { correction } : {}),
    ...(bankPos ? { bankPos } : {}),
    // Pavo'nun sonucu birazdan gelecek mi (Pavo seçiliyken, sonuç henüz gövdede yokken): lafmaliyet gün sonu e-postasını
    // yalnız true'da bekletir; sonuç gövdedeyse alan gitmez (beklenecek bir şey yok)
    ...(() => {
      const pending = bankPos ? undefined : bankPosPendingOf(day.id, opts.eodAtClose);
      return pending === undefined ? {} : { bankPosPending: pending };
    })(),
    // Kasanın şubesi (lafmaliyet docs/SUBE.md): panel günü bu şubeye yazar, başka şubenin anahtarıyla gelene 409
    // wrong_branch (docs/03-ENTEGRASYON.md §4, §4c). Gönderirken güncel ayardan yeniden yazılır (sendDue); şube seçilmemiş
    // kasa göndermez (`flushOutbox`)
    sube: kasaSubesi(),
    // Günün para birimi (KP-8; ISO 4217): yalnız şube profilinin para birimi TRY değilken. Türkiye'nin gövdesinde alan
    // yok (panel alansız gövdeyi TRY sayar; altın gövde bayt bayt aynı). Gövde kurulurken yazılır: tutarlar bu birimdedir
    ...(para.currency ? { currency: para.currency } : {}),
    date: day.date,
    z: {
      zNo: z.z_no,
      receipts: z.receipts,
      zTotal: z.z_total,
      cash: z.cash,
      card: z.card,
      mealCard: z.meal_card,
      online: z.online,
      other: z.other,
      offRevenue: z.off_revenue,
      discounts: z.discounts,
      openingCash: z.opening_cash,
      cashOut: z.cash_out,
      countedCash: z.counted_cash,
      handedOver: z.handed_over,
      cashDiff: z.cash_diff,
      // lafmaliyet beklenen nakdi bunlarla AsilPOS'unkine eşitler (docs/03-ENTEGRASYON.md §4)
      cashIn: z.cash_in,
      expectedCash: z.expected_cash,
      // Kartla bahşiş ve kartla cari tahsilatı: banka POS'unda var, Z'nin `card` alanında yok (isteğe bağlı alanlar)
      cardTips: para.tutar(cardPays.reduce((a, p) => a + (p.orderId ? p.tip : 0), 0), 'z.cardTips'),
      cardCollections: para.tutar(cardPays.reduce((a, p) => a + (p.orderId ? 0 : p.amount), 0), 'z.cardCollections'),
      // Hesap sözleşmesi §5 (docs/hesap-sozlesmesi.md): liste değeri = satılan + ikram + ödenmez (servis dahil, zayi
      // hariç); ciro = liste − indirim − ikram − ödenmez; ikram + ödenmez + zayi = offRevenue
      listValue: para.tutar(lines.reduce((a, l) => a + l.gross, 0) + ikramTotal + odenmezTotal, 'z.listValue'),
      ikramTotal: para.tutar(ikramTotal, 'z.ikramTotal'),
      odenmezTotal: para.tutar(odenmezTotal, 'z.odenmezTotal'),
      zayiTotal: para.tutar(compTotal('zayi'), 'z.zayiTotal'),
      // Günün KDV'si AsilPOS'un dökümü (adisyon başına yuvarlanmış, oran başına toplam); lafmaliyet yeniden hesaplamaz.
      // Matrah öteki tutarlar gibi ana birimde, vergi her birimde en çok iki ondalık ve oranın netinden matrahın farkı:
      // her oranda matrah + vergi = net (hesap sözleşmesi §1, §6; server/sync/gun-parasi.ts `kdvSatiri`). Vergi kodlu
      // şubede (KP-6b) satır oran ve kod başınadır, kod `code` alanında; Türkiye'de alan yok (yük bayt bayt aynı)
      vat: (summary.kdv ?? []).map((k) => ({ rate: k.rate, ...(k.code ? { code: k.code } : {}), ...para.kdvSatiri(k.base, k.kdv) })),
      openedAt: new Date(day.openedAt).toISOString(),
      closedAt: day.closedAt != null ? new Date(day.closedAt).toISOString() : null,
      okcZNo: okc?.zNo != null ? String(okc.zNo) : null,
      // Kasa zinciri (§4.6): açılışta beklenen nakit (önceki gerçek günün devri), fark (açılış − beklenen, işaretli) ve
      // en az ₺1,00 farkta yazılan neden. Beklenen bilinmiyorsa üçü de null
      expectedOpening: day.expectedOpening != null ? para.tutar(day.expectedOpening, 'z.expectedOpening') : null,
      openingDiff: day.openingDiff != null ? para.tutar(day.openingDiff, 'z.openingDiff') : null,
      openingReason: cap(day.openingReason),
      // Açılış nakdi düzeltildiyse (KASA-24S, yalnız ekleme; yalnız düzeltilmiş günde): "Açılış ₺1.500,00 yazılmıştı,
      // ₺150,00 olarak düzeltildi". `openingCash` ve fark zaten düzeltilmiş tutarla; bugünkü panel alanı bilmez ve atar
      ...(() => {
        const text = openingCorrectionText(day);
        return text ? { openingCorrection: cap(text) } : {};
      })(),
      // Gün sonu tamlığı (§4.9): nakit satışın bahşişi (cashIn'in içinde kalır), gün sonu ya da föy notu, föyde ödeme
      // türü başına yazılan tutarlar (banka POS slipi, yemek kartı raporu; yazılmadıysa alan yok)
      cashTips: para.tutar(cashTipsOf(day.id), 'z.cashTips'),
      closeNote: cap(day.note?.trim() || null),
      ...methodCountsOf(day.cashCounts, methods, para),
    },
    lines: lines.map((l) => ({ posName: l.posName, siteMenuId: l.siteMenuId, slot: l.slot, qty: l.qty, revenue: para.tutar(l.revenue, 'lines.revenue'), gross: para.tutar(l.gross, 'lines.gross'), isService: l.isService, isAddon: l.isAddon, ...saleItemField(l.saleItemId), ...perakendeField(l.perakendeId), ...listPricesOf(l.listPrices, para) })),
    ikram: comps.flatMap((i) =>
      itemParts(i, i.qty * i.unitPrice, ids, para.kesir).map((p) => ({
        // Satış satırı yeniden adlandırıldıysa (aynı ad iki kaleme düştü) ikram da aynı adı taşır
        posName: names.get(partKey(p)) ?? p.posName,
        siteMenuId: p.siteMenuId,
        slot: p.slot,
        ...saleItemField(p.saleItemId),
        qty: p.qty,
        menuValue: para.tutar(p.value, 'ikram.menuValue'),
        // Ödenmez ve zayi nedenin başında da yazılır (`kind`'ı bilmeyen eski lafmaliyet buradan okur); önekiyle en çok
        // 200 karakter (neden 200'e kadar yazılır, "Ödenmez: " onu aşırırdı)
        reason: cap(compReasonText(i.compKind, i.compReason)),
        kind: compKindOf(i.compKind),
        personKind: personKindOf(i, roles),
      })),
    ),
    // `kind` ödeme türünün türü (açık hesap ile havale ikisi de "Diğer"de; lafmaliyet ada bakmadan ayırır)
    payments: summary.payments.map((p) => ({ name: p.name, zField: p.zField, channel: p.channel ?? null, count: p.count, amount: para.tutar(p.amount, 'payments.amount'), kind: kindOf(methods, p.methodId, p.zField) })),
    // Mali fişi yazarkasada kesilmeyen satış ödemeleri (bahşiş hariç): banka POS'u ve ÖKC kıyasında açıklanır
    // `cardTips`: o kart satışlarının bahşişi (bankanın batch'inde yok; lafmaliyet kart farkını bununla açıklar)
    offDevice: { card: para.tutar(offDevice.card, 'offDevice.card'), cash: para.tutar(offDevice.cash, 'offDevice.cash'), cardTips: para.tutar(offDeviceCardTips(day.id), 'offDevice.cardTips') },
    refunds: refundsOf(day.id, para),
    // İptal edilen kalemler ana ürün ve ek parçalarına bölünür (satır anahtarıyla). Hazırlanmış: bar ya da mutfak
    // başlamıştı (`startedAt`) ya da hazırdı (`readyAt`); "bara gönderildi" hazırlandı demek değil. Kalem iadesi
    // (`İade: `) `refunds[]`'ta da görünür
    iptal: voids
      .flatMap((i) =>
        itemParts(i, i.qty * i.unitPrice, ids, para.kesir).map((p) => ({
          posName: names.get(partKey(p)) ?? p.posName,
          siteMenuId: p.siteMenuId,
          slot: p.slot,
          ...saleItemField(p.saleItemId),
          qty: p.qty,
          listValue: para.tutar(p.value, 'iptal.listValue'),
          prepared: i.startedAt != null || i.readyAt != null,
          reason: cap(i.voidReason),
          refund: !!i.voidReason?.startsWith(REFUND_VOID),
        })),
      )
      .slice(0, LIST_MAX),
    // Kasa hareketleri satır satır (§4.7; lafmaliyet "Kasadan çıkanlar"): hep gider, hareketsiz günde boş dizi (eski
    // AsilPOS'tan ayrılsın). Yazan kişi gitmez; teslimde parayı alan (`recipient`, sahibin kararı) gider; harcamanın
    // kategorisi lafmaliyet'in kimliğiyle. Σharcama = cashOut, Σteslim = handedOver, Σgiriş ≤ cashIn (cashIn nakit
    // tahsilatı ve bahşişi de sayar)
    cashMoves: cashMovesOf(day.id, para),
    // Şirket kartıyla ödenen harcamalar (sahibin isteği, 6 Aralık 2026; §4.7): kasadan çıkmadıkları için `cashMoves`'ta
    // yoklar (Σharcama = cashOut kalır; alanı bilmeyen eski panel onları nakit saymaz, yok sayar). Yalnız böyle harcama
    // varken ya da alan bu gün için panele bir kez gittiyse (boşalınca `[]`): hiç gitmemiş günün gövdesi bayt bayt aynı
    ...companyCardField(day, para),
    // Önceki gün iadeleri (KP-17a; mağaza kasası, docs/kenya/iade-tasarim.md §4): yalnız iadesi olan günde; tutarlar pozitif
    // ve "düşülecek". Ciro alanları (z, lines, payments, vat) iadeden etkilenmez. Olmayan günün gövdesi bayt bayt aynı
    ...iadelerField(summary, para),
    // Gün sonu tamlığı (§4.9): yazarkasanın (ÖKC) kendi belgeleri; cihaz yoksa alan yok
    ...okcField(day.id, para),
    // Siparişsiz ödemeler (açık hesap tahsilatı) ödeme türüne göre, müşterisiz; vardiya sayımları kişisiz; indirimler
    // satır satır nedeniyle (indirimi yapan gitmez). Üçü de hep gider, yoksa boş dizi
    collections: collectionsOf(day.id, methods, para),
    shiftCounts: shiftCountsOf(db, day.id)
      .slice(0, SHIFT_MAX)
      .map((s) => ({ at: new Date(s.createdAt).toISOString(), counted: para.tutar(s.counted, 'shiftCounts.counted'), expected: para.tutar(s.expected, 'shiftCounts.expected'), diff: para.tutar(s.diff, 'shiftCounts.diff'), confirmed: s.confirmed })),
    discountLines: discountLinesOf(day.id, names, ids, para),
    // O gün çalışanların lafmaliyet personel kimlikleri (§4.8): yalnız en az bir kullanıcı bağlıyken; ad gitmez.
    // Gönderirken güncel bağlantıdan yeniden çözülür (finalBody)
    ...workedStaffField(day),
  });
}

type DayRow = typeof schema.businessDays.$inferSelect;

/** En az bir AsilPOS kullanıcısı lafmaliyet personeline bağlı mı (yoksa gövde `workedStaffRefs` taşımaz) */
export function anyStaffLinked(): boolean {
  return !!db.select({ id: schema.users.id }).from(schema.users).where(isNotNull(schema.users.staffRef)).get();
}

/**
 * Gövdenin `workedStaffRefs`'i: çalışanların lafmaliyet personel kimlikleri (`s:<id>`), tekil, sayı sırasıyla. Hiçbir
 * kullanıcı bağlı değilse alan yok (bilinmiyor; eski gövde bayt bayt aynı); bağlı var ama o gün çalışan yoksa boş dizi
 */
function workedStaffField(day: Pick<DayRow, 'id' | 'openedBy' | 'closedBy' | 'workedCorrection'>): { workedStaffRefs?: string[] } {
  const refs = new Map(
    db
      .select({ id: schema.users.id, staffRef: schema.users.staffRef })
      .from(schema.users)
      .where(isNotNull(schema.users.staffRef))
      .all()
      .map((u) => [u.id, u.staffRef!]),
  );
  if (!refs.size) return {};
  const worked = new Set(workedUserIdsOf(db, day).ids.flatMap((id) => refs.get(id) ?? []));
  return { workedStaffRefs: [...worked].sort((a, b) => a.localeCompare(b, 'en', { numeric: true })) };
}

/**
 * Günün kasa hareketleri, yazıldığı sırayla (TL; açıklama en çok 200 karakter). Teslimde paranın kime verildiği
 * (`recipient`, sahibin isteği 25 Kasım 2026) satırın sonunda ve yalnız yazılmışsa: alıcısız eski teslimin satırı ve
 * gövde bayt bayt aynı kalır (§4.7)
 */
function cashMovesOf(dayId: string, para: GunParasi) {
  return movesOf(dayId)
    .filter((m) => !isCompanyCardMove(m))
    .map((m) => ({
      id: m.id,
      kind: m.kind,
      amount: para.tutar(m.amount, 'cashMoves.amount'),
      description: cap(m.description) ?? '',
      at: new Date(m.createdAt).toISOString(),
      categoryId: m.kind === 'harcama' ? m.categoryId : null,
      ...(m.kind === 'teslim' && cleanRecipientName(m.recipientName) ? { recipient: cleanRecipientName(m.recipientName) } : {}),
    }));
}

const movesOf = (dayId: string) =>
  db
    .select()
    .from(schema.cashMovements)
    .where(eq(schema.cashMovements.dayId, dayId))
    .orderBy(asc(schema.cashMovements.createdAt), asc(schema.cashMovements.id))
    .all();

/**
 * Şirket kartıyla ödenen harcamalar (§4.7, 6 Aralık 2026): `cashMoves` satırının alanlarıyla (TL; açıklama en çok 200
 * karakter, kategori lafmaliyet'in kimliği), yazıldığı sırayla. Panel bunları kasanın nakdine katmaz; Aylık
 * harcamalar'a kategorisiyle "Kart" ödemesi olarak yazar. Böyle harcama yoksa alan yok (eski gövde bayt bayt aynı);
 * ancak alan bu gün için panele bir kez gittiyse (`kartAlaniGitti`) boş dizi: panel alansız gövdede günün kart
 * kayıtlarına dokunmaz, `[]`'de kaldırır; günün tek kart harcaması silinince panelde de kalkar
 */
function companyCardField(day: Pick<DayRow, 'id' | 'date'>, para: GunParasi): { companyCardExpenses?: { id: string; amount: number; description: string; at: string; categoryId: number | null }[] } {
  const rows = movesOf(day.id)
    .filter(isCompanyCardMove)
    .map((m) => ({ id: m.id, amount: para.tutar(m.amount, 'companyCardExpenses.amount'), description: cap(m.description) ?? '', at: new Date(m.createdAt).toISOString(), categoryId: m.categoryId }));
  return rows.length || kartAlaniGitti(day.date) ? { companyCardExpenses: rows } : {};
}

/**
 * Şirket kartı alanının gönderim izi (`sync_state`): gövdesi `companyCardExpenses` taşıyıp panelden 200 alan günlerin
 * tarihleri, sıralı, en çok `KART_IZI_MAX`. Kasa yeniden başlasa da kalır. Listeden düşen ya da izden önceki sürümün
 * gönderdiği gün giden kutusunun gönderilmiş kaydından okunur (kayıt gönderilen gövdeyi saklar; gönderilmiş kayıt
 * silinmez)
 */
const KART_IZI = 'lafmaliyet.kartAlani';
const KART_IZI_MAX = 400;

/** Bu günün gövdesi `companyCardExpenses` ile panelden 200 almış mı (iz ya da gönderilmiş kayıt) */
function kartAlaniGitti(date: string): boolean {
  if ((getSyncState<string[]>(KART_IZI) ?? []).includes(date)) return true;
  return db
    .select({ payload: schema.outbox.payload })
    .from(schema.outbox)
    .where(and(eq(schema.outbox.target, 'lafmaliyet'), eq(schema.outbox.dedupeKey, `gun:${date}`), isNotNull(schema.outbox.sentAt)))
    .all()
    .some((r) => !!r.payload && typeof r.payload === 'object' && 'companyCardExpenses' in r.payload);
}

/** 200 alan gövde alanı taşıdıysa günü ize yazar (gönderimin işleminde) */
function kartIziniYaz(t: Tx, date: string, body: Record<string, unknown>) {
  if (!('companyCardExpenses' in body)) return;
  const prev = (t.select({ value: schema.syncState.value }).from(schema.syncState).where(eq(schema.syncState.key, KART_IZI)).get()?.value ?? []) as string[];
  if (prev.includes(date)) return;
  const value = [...prev, date].sort().slice(-KART_IZI_MAX);
  const now = Date.now();
  t.insert(schema.syncState).values({ key: KART_IZI, value, updatedAt: now }).onConflictDoUpdate({ target: schema.syncState.key, set: { value, updatedAt: now } }).run();
}

/**
 * Gönderim anı: kuyruktaki gövde alansız kurulduysa ama o arada aynı günün alanlı gövdesi 200 aldıysa (yoldaydı) boş dizi
 * eklenir, kurulurken olacağı yere (`cashMoves`'un ardına)
 */
function kartAlaniniTamamla(body: Record<string, unknown>, date: string): Record<string, unknown> {
  if ('companyCardExpenses' in body || !kartAlaniGitti(date)) return body;
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(body)) {
    out[k] = v;
    if (k === 'cashMoves') out.companyCardExpenses = [];
  }
  if (!('companyCardExpenses' in out)) out.companyCardExpenses = [];
  return out;
}

/**
 * Gövdenin `iadeler` bloğu (KP-17a; docs/03-ENTEGRASYON.md §4 "iadeler"): günün önceki gün iadeleri, Z'nin bloğundan
 * (`oncekiGunIadeleri`). Belge başına no (R-000001), an, asıl fişin günü ve Z no'su, neden, süre dışı mı, satırlar (ad,
 * adet, tutar, stoğa döndü mü). Kişi ve alıcı gitmez. Panel bloğu bilmiyorsa atar (gün reddedilmez). Belge listesi en çok
 * `LIST_MAX`; gövde bütçesine sığmazsa ayrıca sondan kısalır (`iadeBelgeleriniSigdir`)
 */
function iadelerField(s: ZSummaryRow, para: GunParasi) {
  const b = s.oncekiGunIadeleri;
  if (!b) return {};
  return {
    iadeler: {
      count: b.count,
      total: para.tutar(b.total, 'iadeler.total'),
      cash: para.tutar(b.cash, 'iadeler.cash'),
      payments: b.payments.map((p) => ({ name: p.name, zField: p.zField, kind: p.kind, channel: p.channel, count: p.count, amount: para.tutar(p.amount, 'iadeler.payments.amount') })),
      vat: b.kdv.map((k) => ({ rate: k.rate, ...(k.code ? { code: k.code } : {}), ...para.kdvSatiri(k.base, k.kdv) })),
      docs: b.docs.slice(0, LIST_MAX).map((d) => ({
        no: iadeNo(d.no),
        at: new Date(d.at).toISOString(),
        originalDate: d.originalDate,
        originalZNo: d.originalZNo,
        reason: d.reason,
        late: d.late,
        total: para.tutar(d.total, 'iadeler.docs.total'),
        lines: d.lines.map((l) => ({ name: cap(l.name) ?? '', qty: l.qty, amount: para.tutar(l.amount, 'iadeler.docs.lines.amount'), restock: l.restock })),
      })),
    },
  };
}

/**
 * `iadeler.docs`'un bayt bütçesi (panel B-03): belge listesi uzunsa (yaklaşık 1.200 belgeden sonra) gövde panelin 256 KB
 * sınırını aşar ve gün 413 alır (kalıcı ret). Gövde `butce`'yi (varsayılan `GUN_GOVDE_BAYT`, server/sync/yerel-urunler.ts;
 * gönderimde eklenen alanlara pay kalır) aşıyorsa liste sondan kısalır: en yeni belgeler gider, kalan liste en uzun sığan
 * ön ektir. `count`, toplamlar, yollar ve KDV tam kalır; panel kısa listeyi kabul eder (liste sayıdan kısaysa yalnız
 * Σ belge ≤ toplam). Belgelerden başkası bütçeyi aşıyorsa liste boşalır, blok kalır. Bloğu olmayan gövde (kafe, iadesiz
 * gün) ölçülmez ve aynen döner. Gövdeyi yerinde kısaltır
 */
export function iadeBelgeleriniSigdir<T extends { iadeler?: { docs: unknown[] } }>(govde: T, butce = GUN_GOVDE_BAYT): T {
  const docs = govde.iadeler?.docs;
  if (!docs?.length) return govde;
  // UTF-8 bayt (gövdenin `content-length`'i); TextEncoder tarayıcı demosunda da var (docs/DEMO.md)
  const utf8 = new TextEncoder();
  const bayt = (v: unknown) => utf8.encode(JSON.stringify(v)).length;
  let toplam = bayt(govde);
  while (docs.length && toplam > butce) {
    const son = docs.pop();
    // Dizide kalan belge varsa öncesindeki virgül de gider
    toplam -= bayt(son) + (docs.length ? 1 : 0);
  }
  return govde;
}

type ZSummaryRow = NonNullable<DayRow['summary']>;

// ─── Gün sonu tamlığı (§4.9, 24 Kasım 2026) ──────────────────────────────────

/** `bankPos.batches` en çok bu kadar (yenileri kalır), `shiftCounts` ve `collections` sınırları */
const BATCH_MAX = 20;
const SHIFT_MAX = 50;
const COLLECTIONS_MAX = 200;

type MethodKind = (typeof schema.paymentMethods.$inferSelect)['kind'];
type MethodRow = { name: string; kind: MethodKind; zField: string; channel: string | null; sort: number };

function methodsById(): Map<string, MethodRow> {
  return new Map(
    db
      .select({ id: schema.paymentMethods.id, name: schema.paymentMethods.name, kind: schema.paymentMethods.kind, zField: schema.paymentMethods.zField, channel: schema.paymentMethods.channel, sort: schema.paymentMethods.sort })
      .from(schema.paymentMethods)
      .all()
      .map(({ id, ...m }) => [id, m]),
  );
}

/** Kaydı silinmiş ödeme türünde tür, ödemenin Z alanından */
const KIND_OF_FIELD: Record<string, MethodKind> = { cash: 'nakit', card: 'kart', meal_card: 'yemek', online: 'online' };
const kindOf = (methods: Map<string, MethodRow>, methodId: string | undefined, zField: string): MethodKind =>
  (methodId ? methods.get(methodId)?.kind : undefined) ?? KIND_OF_FIELD[zField] ?? 'diger';

/** AsilPOS'un günün bütün kartıyla kıyas tutarı (okc/card-basis.ts `cardBasis`, önceki batch'siz); gün açıkken null */
function dayCardOf(dayId: string, para: GunParasi): number | null {
  const k = cardBasis(dayId, []).dayCardKurus;
  return k == null ? null : para.tutar(k, 'bankPos.dayCard');
}

/** İade edilmemiş satış ödemeleri (açık hesap tahsilatı hariç) */
const liveSales = (dayId: string) =>
  db
    .select({ id: schema.payments.id, zField: schema.payments.zField, amount: schema.payments.amount, tip: schema.payments.tip })
    .from(schema.payments)
    .where(and(eq(schema.payments.dayId, dayId), isNull(schema.payments.refundedAt), isNotNull(schema.payments.orderId)))
    .all();

/** Nakit satışın bahşişi (kuruş): çekmeceye girer, Z'nin `cashIn`'inde kalır */
const cashTipsOf = (dayId: string) => liveSales(dayId).reduce((a, p) => a + (p.zField === 'cash' ? p.tip : 0), 0);

/** Yazarkasadan geçmeyen kart satışlarının bahşişi (kuruş): `offDevice.card` gibi hiçbir cihaz fişinde olmayan ödemeler */
function offDeviceCardTips(dayId: string): number {
  const viaDevice = new Set(deviceReceipts(db, [dayId]).flatMap((r) => r.paymentIds));
  return liveSales(dayId).reduce((a, p) => a + (p.zField === 'card' && !viaDevice.has(p.id) ? p.tip : 0), 0);
}

/** Föyde (gün sonu ya da sonradan) ödeme türü başına yazılan tutarlar (`m:<tür>`); yazılmadıysa alan yok */
function methodCountsOf(counts: Record<string, number> | null, methods: Map<string, MethodRow>, para: GunParasi): { methodCounts?: { name: string; zField: string; channel: string | null; counted: number }[] } {
  const rows = Object.entries(counts ?? {})
    .filter(([k]) => k.startsWith('m:'))
    .flatMap(([k, v]) => {
      const m = methods.get(k.slice(2));
      return m ? [{ m, v }] : [];
    })
    .sort((a, b) => a.m.sort - b.m.sort || a.m.name.localeCompare(b.m.name, 'tr'));
  return rows.length ? { methodCounts: rows.map(({ m, v }) => ({ name: m.name, zField: m.zField, channel: m.channel ?? null, counted: para.tutar(v, 'z.methodCounts.counted') })) } : {};
}

/** Siparişsiz ödemeler (açık hesap tahsilatı), ödeme türü ve Z alanı başına; müşteri gitmez */
function collectionsOf(dayId: string, methods: Map<string, MethodRow>, para: GunParasi) {
  const p = schema.payments;
  const rows = db
    .select({ methodId: p.methodId, methodName: p.methodName, zField: p.zField, amount: p.amount })
    .from(p)
    .where(and(eq(p.dayId, dayId), isNull(p.refundedAt), isNull(p.orderId)))
    .orderBy(asc(p.createdAt), asc(p.id))
    .all();
  const groups = new Map<string, { name: string; zField: string; channel: string | null; kind: MethodKind; count: number; amount: number }>();
  for (const r of rows) {
    const key = `${r.methodId}|${r.zField}`;
    const g = groups.get(key) ?? { name: r.methodName, zField: r.zField, channel: methods.get(r.methodId)?.channel ?? null, kind: kindOf(methods, r.methodId, r.zField), count: 0, amount: 0 };
    g.count += 1;
    g.amount += r.amount;
    groups.set(key, g);
  }
  return [...groups.values()]
    .sort((a, b) => b.amount - a.amount || a.name.localeCompare(b.name, 'tr'))
    .slice(0, COLLECTIONS_MAX)
    .map((g) => ({ ...g, amount: para.tutar(g.amount, 'collections.amount') }));
}

/**
 * İndirimler satır satır (kapanmış kasa adisyonları; Z'nin `discounts`'uyla aynı kapsam, toplamı ona eşit): adisyon
 * indirimi türüyle (yüzde ya da tutar) ve kalem indirimi (tutar olarak saklanır), nedeniyle. İndirimi yapan gitmez
 */
function discountLinesOf(dayId: string, names: Map<string, string>, ids: PartIds, para: GunParasi) {
  const orders = closedPosOrders([dayId]).sort((a, b) => a.no - b.no || a.id.localeCompare(b.id));
  if (!orders.length) return [];
  const saleIds = db.select({ id: schema.orders.id }).from(schema.orders).where(closedPosWhere([dayId]));
  const discounted = db
    .select()
    .from(schema.orderItems)
    .where(and(inArray(schema.orderItems.orderId, saleIds), gt(schema.orderItems.discount, 0), eq(schema.orderItems.voided, false), eq(schema.orderItems.complimentary, false)))
    .orderBy(asc(schema.orderItems.createdAt), asc(schema.orderItems.id))
    .all();
  const out: { scope: 'order' | 'item'; posName: string | null; type: 'percent' | 'amount'; value: number; amount: number; reason: string | null }[] = [];
  for (const o of orders) {
    const totals = o.totals ?? calcOrder({ lines: [] });
    if (totals.orderDiscount > 0) {
      const percent = o.discountType === 'percent';
      out.push({ scope: 'order', posName: null, type: percent ? 'percent' : 'amount', value: percent ? (o.discountValue ?? 0) : para.tutar(o.discountValue ?? totals.orderDiscount, 'discountLines.value'), amount: para.tutar(totals.orderDiscount, 'discountLines.amount'), reason: cap(o.discountReason) });
    }
    for (const i of discounted) {
      if (i.orderId !== o.id) continue;
      const main = itemParts(i, 0, ids)[0]!;
      out.push({ scope: 'item', posName: names.get(partKey(main)) ?? main.posName, type: 'amount', value: para.tutar(i.discount, 'discountLines.value'), amount: para.tutar(Math.min(i.discount, i.qty * i.unitPrice), 'discountLines.amount'), reason: cap(i.discountReason) });
    }
  }
  return out.slice(0, LIST_MAX);
}

/**
 * Yazarkasanın (ÖKC) belgeleri (§4.9): günün adisyonlarının cihaz fişleri. Gerçek cihazın (eğitim simülatörü değil)
 * belgesi varsa ya da yazarkasa Pavo veya Token'sa gider; yoksa alan yok. Tutarlar cihazdan geçen iade edilmemiş
 * ödemelerin Z alanına göre toplamı; gün kapandıktan sonra cihazda fişi iptal edilen (`fis_iptal`) ayrı. Böylece
 * `cash = z.cash − offDevice.cash − voided.cash`, `card = z.card − offDevice.card − voided.card`. KDV tamamlanan
 * belgelerin sepetlerinden, belge başına yuvarlanmış (cihaz gibi); sepet okunamazsa null
 */
function okcField(dayId: string, para: GunParasi) {
  const r = schema.fiscalReceipts;
  const dayOrders = db.select({ id: schema.orders.id }).from(schema.orders).where(eq(schema.orders.dayId, dayId));
  const paidOrders = db.select({ id: schema.payments.orderId }).from(schema.payments).where(eq(schema.payments.dayId, dayId));
  const receipts = db
    .select({ provider: r.provider, status: r.status, basket: r.basket, paymentIds: r.paymentIds })
    .from(r)
    .where(or(inArray(r.orderId, dayOrders), inArray(r.orderId, paidOrders)))
    .orderBy(asc(r.createdAt), asc(r.id))
    .all();
  const setting = getSettings().okcProvider;
  const real = receipts.filter((x) => x.provider !== 'simulator');
  const provider = (real.at(-1)?.provider as 'pavo' | 'tokenx' | 'tokenkablo' | undefined) ?? (setting === 'pavo' || setting === 'tokenx' || setting === 'tokenkablo' ? setting : null);
  if (!provider) return {};
  const viaDevice = new Set(receipts.flatMap((x) => x.paymentIds));
  const voidedIds = new Set(receipts.filter((x) => x.status === 'fis_iptal').flatMap((x) => x.paymentIds));
  const sums = { cash: 0, card: 0, mealCard: 0, other: 0 };
  const voided = { cash: 0, card: 0 };
  for (const p of liveSales(dayId)) {
    if (!viaDevice.has(p.id)) continue;
    if (voidedIds.has(p.id)) {
      if (p.zField === 'cash' || p.zField === 'card') voided[p.zField] += p.amount;
      continue;
    }
    sums[p.zField === 'cash' ? 'cash' : p.zField === 'card' ? 'card' : p.zField === 'meal_card' ? 'mealCard' : 'other'] += p.amount;
  }
  const completed = receipts.filter((x) => x.status === 'tamamlandi');
  return {
    okc: {
      provider,
      // Token yazarkasası mali Z basar; Pavo (VUK 507, e-Arşiv) basmaz: personelin fotoğrafı yalnız gün sonu fişi
      zReport: provider === 'tokenx' || provider === 'tokenkablo',
      docs: completed.length,
      cash: para.tutar(sums.cash, 'okc.cash'),
      card: para.tutar(sums.card, 'okc.card'),
      mealCard: para.tutar(sums.mealCard, 'okc.mealCard'),
      other: para.tutar(sums.other, 'okc.other'),
      total: para.tutar(sums.cash + sums.card + sums.mealCard + sums.other, 'okc.total'),
      voided: { count: receipts.filter((x) => x.status === 'fis_iptal').length, cash: para.tutar(voided.cash, 'okc.voided.cash'), card: para.tutar(voided.card, 'okc.voided.card') },
      vat: receiptVat(completed.map((x) => x.basket), para),
    },
  };
}

/** Belgelerin KDV dökümü: oran başına KDV dahil toplam ve KDV (belge başına yuvarlanır); okunamayan sepette null */
function receiptVat(baskets: unknown[], para: GunParasi): { rate: number; total: number; vat: number }[] | null {
  const rates = new Map<number, { gross: number; vat: number }>();
  for (const b of baskets) {
    if (!b || typeof b !== 'object' || !Array.isArray((b as { items?: unknown }).items)) return null;
    for (const [key, gross] of Object.entries(basketByRate(b as TokenxBasket).byRate)) {
      const rate = Number(key);
      if (!Number.isFinite(rate) || rate < 0 || !Number.isFinite(gross)) return null;
      if (gross === 0) continue;
      const row = rates.get(rate) ?? { gross: 0, vat: 0 };
      row.gross += gross;
      row.vat += splitKdv(gross, rate).kdv;
      rates.set(rate, row);
    }
  }
  return [...rates.entries()].sort((a, b) => a[0] - b[0]).map(([rate, v]) => ({ rate, total: para.tutar(v.gross, 'okc.vat.total'), vat: para.vergi(v.vat) }));
}


const configured = () => !!env.lafmaliyetUrl && env.lafmaliyetToken.length >= MIN_SECRET_LENGTH;
/** lafmaliyet bağlantısı tanımlı mı (LAFMALIYET_URL ve en az 32 karakterlik LAFMALIYET_SYNC_SECRET) */
export const lafmaliyetConfigured = configured;

export const TRAINING_MESSAGE =
  "Kurulum modunda Asil yönetim paneline gün gönderilmez: örnek PIN'ler açık (Yönetim › Ayarlar › Kurulum modu) ya da yazarkasa eğitim simülatöründe (Yönetim › Yazarkasa POS)";

/**
 * lafmaliyet'e yalnız kurulum modu dışında kapanan gün gider. Kurulum modunda kapanan gün (eğitim günü) kurulum modu
 * sonradan kapansa da gitmez: ne gün sonunda, ne yeniden sayımda, ne "Gönder"le, ne geçmiş günlerle. İşaretten önce
 * kapanan gün (`null`) de gitmez: AsilPOS o zaman canlıda değildi. docs/03-ENTEGRASYON.md §4.3
 */
export const realDay = (d: { trainingDay: boolean | null }) => d.trainingDay === false;

function trainingDayMessage(d: { trainingDay: boolean | null }) {
  return d.trainingDay
    ? "Bu gün kurulum modunda kapandı (eğitim günü); Asil yönetim paneline gönderilmez. Satışlar elle aktarılır (Raporlar › Asil paneline aktarım)"
    : "Bu gün eğitim günü işareti tutulmadan önce kapandı (AsilPOS o zaman canlıda değildi); Asil yönetim paneline gönderilmez";
}

const notConfigured = () => conflict('Asil yönetim paneli bağlantısı tanımlı değil (LAFMALIYET_URL, LAFMALIYET_SYNC_SECRET)', 'not_configured');

/**
 * Günün paketini giden kutusuna koyar (aynı günün bekleyen paketi varsa yerine geçer). Bağlantı yoksa, kurulum
 * modundaysa ya da gün eğitim günüyse hiçbir şey yapmaz ve `null` döner; koyunca günün anahtarını (`gun:<tarih>`).
 * `elle`: kişi gönderdi, kaydın ilk denemesi sıra beklemez
 */
export function enqueueDay(dayId: string, opts: { eodAtClose?: boolean; holdMs?: number; elle?: boolean } = {}): string | null {
  if (!configured() || trainingDayNow()) return null;
  const day = db.select({ trainingDay: schema.businessDays.trainingDay }).from(schema.businessDays).where(eq(schema.businessDays.id, dayId)).get();
  if (day && !realDay(day)) return null;
  let payload: ReturnType<typeof buildDayPayload>;
  try {
    payload = buildDayPayload(dayId, { eodAtClose: opts.eodAtClose });
  } catch (e) {
    // Kesri olmayan birimde tam ana birim olmayan tutar (KP-8): gövde yuvarlanıp gönderilmez; neden günlüğe, denetim
    // kaydına ve patrona (gün kapanışında, "Gönder"de ve geçmiş günlerde aynı). Çağıran hatayı yine alır; bir işlemin
    // içinden çağıran onu yakalamalı, yoksa denetim kaydı ve bildirim işareti işlemle geri alınır (`backfillDays`)
    if (e instanceof GunParaHatasi) dayPrepFailed(dayId, e);
    throw e;
  }
  const key = `gun:${payload.date}`;
  const now = Date.now();
  tx((t) => {
    // Yoldaki (yanıtı beklenen) kayıt silinmez: 200 alırsa gönderilmiş sayılır, sıra ve düzeltme ona göre (sendDue).
    // Tutulan ilk gövde (Pavo bekleniyor) de böyle değişir: gün sonu bitince gelen yeni gövde onun yerine hemen gider
    dropPending(t, 'lafmaliyet', key);
    t.insert(schema.outbox).values({ target: 'lafmaliyet', kind: 'pos.gun', dedupeKey: key, payload, createdAt: now, nextAttemptAt: now + (opts.holdMs ?? 0), ...(opts.elle ? { response: { elle: true } satisfies GunIzi } : {}) }).run();
  });
  return key;
}

/** Süren gönderim. Bu sırada gelen istek onun bitmesini bekleyip yeniden gönderir: kuyruğa yeni giren gün dakikalık
 * işi beklemez, "Gönder" de gerçekten gönderilmeden "gönderildi" demez (inceleme, 26 Eki 2026). */
let running: Promise<{ sent: number; failed: number }> | null = null;

/**
 * Giden kutusunu gönderir; başarısız olan artan beklemeyle tekrar denenir (internet yokken satış durmaz). Şube seçilmemiş
 * kasa göndermez: günler giden kutusunda bekler, şube belli olunca gider (Entegrasyon şubenin seçilmediğini söyler)
 */
export function flushOutbox(): Promise<{ sent: number; failed: number }> {
  if (!configured() || !kasaSubesi()) return Promise.resolve({ sent: 0, failed: 0 });
  if (running) return running.then(() => flushOutbox());
  running = sendDue()
    // Arka planda çağrılır (`void flushOutbox()`): beklenmeyen hata süreci düşürmesin, sonraki tur yine dener
    .catch((e) => {
      console.warn('[lafmaliyet] giden kutusu gönderilemedi:', e instanceof Error ? e.message : e);
      return { sent: 0, failed: 0 };
    })
    .finally(() => {
      running = null;
    });
  return running;
}

/**
 * lafmaliyet'in gün sonu 200 yanıtından okunan alanlar (docs/03-ENTEGRASYON.md §4.2). Eski lafmaliyet bunları
 * göndermez: gelmeyen ya da bozuk alan yazılmaz (`switchDay` yoksa geçiş günü bilinmiyor, `null`sa seçilmedi).
 */
export interface DayAnswer {
  /** Gönderilen iş günü */
  date: string;
  /** Yanıtın geldiği an */
  at: number;
  lines?: number;
  /** Ürüne ya da hizmete bağlanan satır sayısı */
  matched?: number;
  /** lafmaliyet'te ürüne bağlanamayan POS adları (en çok 50) */
  unmatched?: string[];
  /** lafmaliyet bu günü hesaplara sayıyor mu (gün geçiş gününden önce değilse true) */
  counted?: boolean;
  /** lafmaliyet'teki "AsilPOS'a geçiş günü"; null: seçilmedi, kasa ModPOS */
  switchDay?: string | null;
  /**
   * Ertesi günün beklenen açılışı (TL; kasa zinciri §4.6): lafmaliyet'te bu günün kasa raporu varsa sayılan − teslim
   * (`kasa_raporu`), yoksa gövdenin sayımı (`TEL_KAYNAK`, telde eski adla); null: gün sayılmadı
   */
  nextOpening?: { amount: number; source: 'kasa_raporu' | typeof TEL_KAYNAK } | null;
  /**
   * Gövdedeki `workedStaffRefs`'in lafmaliyet'teki karşılığı (§4.8): sayılan, lafmaliyet'te bulunmayan ve başka şubenin
   * kaydı olan kimlikler. Yalnız alan gönderildiyse gelir
   */
  staff?: { counted: string[]; unknown: string[]; otherBranch: string[] };
}

/** lafmaliyet'in devir nesnesi (gün sonu yanıtında ve `GET /api/panel/pos/devir`'de aynı) */
/**
 * Devrin kaynağı: ad değişikliğinden sonraki panel yeni adı da gönderebilir; ikisi de kabul edilir, kasada eski değerle
 * tutulur (okunan iki ad, yazılan eski ad; shared/eski-adlar.ts)
 */
const nextOpeningShape = z.object({
  amount: z.number().finite().min(0).max(10_000_000),
  source: z.enum(['kasa_raporu', TEL_KAYNAK, 'asilpos']).transform((s) => (s === 'asilpos' ? TEL_KAYNAK : s)),
});

const count = z.number().int().min(0).optional().catch(undefined);
/** lafmaliyet personel kimlikleri (`s:<staff.id>`); bozuk liste yanıtın `staff`'ını düşürür, günü değil */
const staffRefs = z.array(z.string().regex(/^s:[1-9]\d{0,8}$/)).max(500);
const answerShape = z.object({
  lines: count,
  matched: count,
  unmatched: z
    .array(z.string())
    .transform((a) => a.slice(0, 50).map((n) => n.slice(0, 120)))
    .optional()
    .catch(undefined),
  counted: z.boolean().optional().catch(undefined),
  switchDay: z.string().refine(isCalendarDate).nullable().optional().catch(undefined),
  nextOpening: nextOpeningShape.nullable().optional().catch(undefined),
  staff: z
    .object({ counted: staffRefs, unknown: staffRefs, otherBranch: staffRefs })
    .optional()
    .catch(undefined),
});

export function readDayAnswer(json: unknown, date: string, at = Date.now()): DayAnswer {
  const parsed = answerShape.safeParse(json && typeof json === 'object' ? json : {});
  const out: DayAnswer = { date, at };
  if (parsed.success) for (const [k, v] of Object.entries(parsed.data)) if (v !== undefined) Object.assign(out, { [k]: v });
  return out;
}

/** Hata gövdesinin kısa hâli: "(z_conflict)", "(invalid: lines.3.qty)" */
function errorDetail(json: unknown): string {
  if (!json || typeof json !== 'object') return '';
  const j = json as { error?: unknown; field?: unknown };
  const parts = [j.error, j.field].filter((x): x is string => typeof x === 'string' && x.length > 0);
  return parts.length ? ` (${parts.join(': ')})` : '';
}

/** Kalıcı ret: veri hatalı, çok büyük ya da o tarihte başka Z (z_conflict); kendiliğinden yeniden denenmez */
const PERMANENT = new Set([400, 409, 413, 422]);
/** Kalıcı retteki kaydın bekleme süresi: kendiliğinden yeniden denenmez (elle "Gönder" yerine geçer) */
const PARKED_MS = 365 * 86400_000;
/**
 * 409 `wrong_branch` alan kayıt günde bir kez yeniden denenir (çok şubeli kasa, §4c): panel şubeyi kasanın anahtarından
 * tanır; şube ladmin'de bu kasaya bağlanınca, kasanın şube kimliği düzeltilince ya da kasa yeni anahtarla açılınca (o an
 * hemen, `retryWrongBranch`; `subeDegisti`, `lafmaliyetBaglantisiDegisti`) bekleyen günler elle "Gönder"e kalmadan gider
 */
export const WRONG_BRANCH_RETRY_MS = 24 * 3600_000;
/** Şube retiyle bekleyen kaydın işareti (gönderilmemiş kaydın `response` alanı; 200 gelince yanıtla ezilir) */
const WRONG_BRANCH_MARK = 'wrong_branch';
const isWrongBranch = (status: number, json: unknown) => status === 409 && (json as { error?: unknown } | null)?.error === 'wrong_branch';
const RESEND = 'Kasa › Geçmiş günler › Z › Gönder';

// ─── Para birimi retleri (KP-8; docs/03-ENTEGRASYON.md §4 "Para birimi") ──────────────────────────────────────────

/**
 * Panelin para birimi retleri günü kaybettirmez. 409 `currency_mismatch` (gövdenin para birimi şubeninkiyle uyuşmuyor)
 * `wrong_branch` gibi işlenir: park edilmez, alarm yok, günde bir; şube değişince ya da panelin şube profili şubenin para
 * birimini gövdeninkine çevirince hemen yeniden denenir (`retryWrongBranch`, `retryCurrencyMismatch`). 503
 * `currency_not_ready` (panel bu para birimini henüz kabul etmiyor) geçicidir: var olan üstel bekleme düzeniyle yeniden
 * denenir, `Retry-After` beklemeye taban olur (üst sınır aynı); internet dönüşü bu beklemeyi kısaltmaz. İkisi de kaydın `response`'unda işaretlenir; Entegrasyon onları "bekliyor" gösterir, hata saymaz
 */
const CURRENCY_MISMATCH_MARK = 'currency_mismatch';
const CURRENCY_NOT_READY_MARK = 'currency_not_ready';
const errorCodeOf = (json: unknown) => (json as { error?: unknown } | null)?.error;
const isCurrencyMismatch = (status: number, json: unknown) => status === 409 && errorCodeOf(json) === 'currency_mismatch';
const isCurrencyNotReady = (status: number, json: unknown) => status === 503 && errorCodeOf(json) === 'currency_not_ready';
const parkMarkOf = (response: unknown) => (response as { parked?: unknown } | null)?.parked;
/** Kayıt para birimi yüzünden mi bekliyor (hata değil, "bekliyor") */
const currencyWaiting = (response: unknown) => parkMarkOf(response) === CURRENCY_MISMATCH_MARK || parkMarkOf(response) === CURRENCY_NOT_READY_MARK;
/**
 * Kayıt panelin para birimi kapısını mı bekliyor (503 `currency_not_ready`): internetin dönmesi kapıyı açmaz, internet
 * dönüşü (server/sync/catch-up.ts) beklemesini kısaltmaz ve onu internet bekleyen kayıt saymaz
 */
export const awaitsPanelCurrency = (response: unknown) => parkMarkOf(response) === CURRENCY_NOT_READY_MARK;

/**
 * Para birimi uyuşmazlığının işareti: panelin beklediği birim (`expected`, şubenin para birimi) ve profil haberiyle öne
 * alınmışsa o haberin birimi (`denendi`; yeniden 409 gelse de korunur: aynı haber günü ikinci kez öne almaz)
 */
type MismatchMark = {
  parked: typeof CURRENCY_MISMATCH_MARK;
  expected: string | null;
  denendi?: string;
};
const asMismatch = (response: unknown): MismatchMark | null => (parkMarkOf(response) === CURRENCY_MISMATCH_MARK ? (response as MismatchMark) : null);
function mismatchMark(json: unknown, prev: unknown): MismatchMark {
  const denendi = asMismatch(prev)?.denendi;
  return { parked: CURRENCY_MISMATCH_MARK, expected: currencyCode((json as { expected?: unknown } | null)?.expected), ...(denendi ? { denendi } : {}) };
}

/** Geçici hatanın bekleme üst sınırı */
export const RETRY_MAX_MS = 6 * 3600_000;
/** Geçici hatanın beklemesi: deneme sayısıyla üstel artar (2 dk, 4 dk, … en çok 6 saat) */
const retryWait = (attempts: number) => Math.min(RETRY_MAX_MS, 60_000 * 2 ** Math.min(attempts, 8));
/** Bir kaydın öne alındığı dönüş sayısı; sonrakilerde ancak panel kaydın en uzun beklemesi kadar sustuysa (`gunlerePanelIyi`) */
const DONUS_HAKKI = 3;

// ─── Gün sırası (docs/03-ENTEGRASYON.md §4.2 "Gün sırası") ────────────────────────────────────────────────────────
//
// 1. Panel, beklemenin başından beri iyi yanıt vermediyse turda yalnız bekleyen en eski gün sorulur; o düşerse öbürleri
//    onun sonraki denemesini bekler.
// 2. Panel yanıt verince günler en eskiden başlayarak aynı turda art arda gider; kuyruğa girdikten sonraki ilk iyi
//    yanıttan yarım saat sonra, panel ayaktayken hâlâ düşen gün geçilir ve bir daha kimseyi tutmaz.
// 3. Elle gönderilen gün hemen ve tek başına gider, ne beklerse beklesin.
//
// Günün izi kendi kaydındadır (gönderilmemiş kaydın `response` alanı): kasa kapanıp açılınca da durur, aynı günün yeni
// kaydına geçmez. Kalıcı ret, başka şube, para birimi ve 429 panelin kendi cevabıdır: sıraya girmez, kimseyi tutmaz

/** İlk iyi yanıttan sonra önceki günün beklendiği süre: bir yayını, yeniden başlayan sunucuyu ve soğuk veritabanını geçirir */
export const SIRA_BEKLEME_MS = 30 * 60_000;
/**
 * Panelin iyi yanıtı hiç görünmese de (bağlantı sorusu da düşüyor) en eski gün bu kadar bekledikten sonra arkasındaki bir gün
 * de sorulur; o kabul edilirse eski günün nedeni kendisidir, geçilir. Uzun kesintide istek artmasın diye en sık `YOKLAMA_ARASI_MS`
 */
const YOKLAMA_MS = 6 * 3600_000;
const YOKLAMA_ARASI_MS = 24 * 3600_000;
/** Yoklama, en eski günün düşmesinden bu kadar sonra ve yine o düştükten sonra: panel o arada döndüyse sıra bozulmaz */
const YOKLAMA_GECIKMESI_MS = 15 * 60_000;
/** Sırasını bekleyen kaydın işareti: önündeki gün düştü, bu gün sorulmadı (`attempts` ve `lastError` değişmez) */
const SIRA_MARK = 'sira';
/** Panel yanıt verirken yarım saatten uzun düşen gün: kendi nedeni var, kimseyi tutmaz; kendi beklemesiyle denenir */
const GECILDI_MARK = 'gecildi';

type GunIzi = {
  parked?: string;
  /** Elle gönderildi ("Gönder", "Geçmiş günleri gönder"); ilk denemesinden sonra kalkar */
  elle?: true;
  /** Son başarısız denemenin anı */
  denendi?: number;
  /** Kaç dönüşte öne alındı */
  donus?: number;
  /** Beklemeye başladıktan sonra panelden gelen ilk iyi yanıt: yarım saat bundan, bir kez sayılır */
  iyi?: number;
  /** Panelden iyi yanıt gelmezse bu anda, en eski günün ardından sorulur (`yoklanacakGun`) */
  yokla?: number;
};
const izi = (response: unknown): GunIzi => (response as GunIzi | null) ?? {};

/** Hız sınırı (429) panelin kendi cevabıdır: kaydın beklemesi kısalmaz, sırayı da tutmaz */
const HIZ_HATASI = /^HTTP 429\b/;
type BekleyenKayit = { lastError: string | null; nextAttemptAt: number; response: unknown };

/** Gün geçici bir hatayla mı bekliyor (yanıt gelmedi, 401, 404, 5xx); kalıcı ret, şube, para birimi ve 429 değil */
function gunDonusuBekler(r: BekleyenKayit, now: number): boolean {
  if (!r.lastError || HIZ_HATASI.test(r.lastError) || r.nextAttemptAt > now + RETRY_MAX_MS + 60_000) return false;
  return parkMarkOf(r.response) !== WRONG_BRANCH_MARK && !currencyWaiting(r.response);
}

/** Panele gidemediği için bekleyen gün: kendisi düştü ya da önündeki gün düştüğü için sırasını bekliyor */
const gunBekliyor = (r: BekleyenKayit, now: number) => parkMarkOf(r.response) === SIRA_MARK || gunDonusuBekler(r, now);

/** Bekleme nedeni panelin yanıt verememesi mi (mal girişi ve stok bildirimlerinin `lastError`'u; metinler aşağıda) */
export const panelYanitsizMetni = (m: string | null): boolean =>
  !!m && /^(?:HTTP (?:40[123]|5\d\d)\b|Asil yönetim paneline ulaşılamadı|Asil yönetim paneli zamanında yanıt vermedi|Adresten Asil yönetim paneli yanıtı gelmedi|Adres yönlendiriyor)/.test(m);

/** `Retry-After` başlığı (saniye ya da HTTP tarihi) milisaniye; yoksa ya da okunamazsa 0 */
export function retryAfterMs(headers: Pick<Headers, 'get'> | undefined, now = Date.now()): number {
  const v = headers?.get('retry-after')?.trim();
  if (!v) return 0;
  if (/^\d+$/.test(v)) return Number(v) * 1000;
  const at = Date.parse(v);
  return Number.isFinite(at) ? Math.max(0, at - now) : 0;
}

/** Yanıttaki ya da gövdedeki para birimi kodu (üç büyük harf); yoksa null */
const currencyCode = (v: unknown) => (typeof v === 'string' && /^[A-Z]{3}$/.test(v) ? v : null);
const sentCurrency = (payload: unknown) => currencyCode((payload as { currency?: unknown } | null)?.currency);

/** 503 `currency_not_ready` metni: gün kaybolmaz, panel hazır olunca kendiliğinden gider */
export function currencyNotReadyText(json: unknown, payload: unknown): string {
  const c = currencyCode((json as { currency?: unknown } | null)?.currency) ?? sentCurrency(payload);
  return `Asil yönetim paneli bu şubenin para birimini${c ? ` (${c})` : ''} henüz kabul etmiyor; gün bekliyor, panel hazır olunca kendiliğinden gidecek`;
}

/** 409 `currency_mismatch` metni: gün bekler, şube profili gelince (ya da günde bir) yeniden gönderilir */
export function currencyMismatchText(json: unknown, payload: unknown): string {
  const b = (json && typeof json === 'object' ? json : {}) as { currency?: unknown; expected?: unknown };
  const c = currencyCode(b.currency) ?? sentCurrency(payload) ?? (payload && typeof payload === 'object' ? 'TRY' : null);
  const e = currencyCode(b.expected);
  return `Kasanın para birimi${c ? ` (${c})` : ''} şubeninkiyle${e ? ` (${e})` : ''} uyuşmuyor; şube profili gelince gün yeniden gönderilecek`;
}

/** Panelin yanıt veremediği metinlerin sonu: gönderimde bekleyen kayıtların akıbeti, okumada (bekleyen kayıt yok) ne yapılacağı */
const PANEL_BEKLER = 'bekleyen kayıtlar kasada durur, panel açılınca kendiliğinden gider';
export const PANEL_DENEYIN = 'birkaç dakika sonra yeniden deneyin';

/**
 * Panel bu kasanın anahtarını daha önce kabul etti mi: bu süreçte iyi yanıt geldi ya da bir gün 200 aldı. Öyleyse
 * `not_configured` büyük olasılıkla panelin kendi arızasıdır (27 Ara 2026: veritabanı kapalıyken de bu kodu verdi); kimse
 * anahtar değiştirmeye yollanmaz
 */
export const panelKasayiTanidi = () => panelIyiGoruldu() || branchLocked();

/** Panelin yanıtı "anahtar tanımlı değil" mi: kasa daha önce kabul edildiyse kesin bilinemez, değilse kurulum eksiktir */
export const anahtarTanimsiz = (status: number, json: unknown) => status === 503 && errorCodeOf(json) === 'not_configured' && !panelKasayiTanidi();

/**
 * HTTP hatasının kısa açıklaması (gün sonu ve maliyet ortak): 401, 503 ve öbür sunucu hatalarında neden ve ne olacağı.
 * Okumalar `sonu` için `PANEL_DENEYIN` verir
 */
export function httpErrorText(status: number, json: unknown, sonu = PANEL_BEKLER): string {
  const detail = errorDetail(json);
  if (status === 401) return `HTTP 401${detail}: imza kabul edilmedi. AsilPOS'taki LAFMALIYET_SYNC_SECRET paneldeki ${PANEL_ANAHTAR_METNI} ile aynı mı, kasa bilgisayarının saati doğru mu (±5 dk)`;
  // 503 yalnız gövdesi not_configured ise "anahtar yok" olabilir; başkası (bakım, barındırma hatası) geçici sayılır
  if (anahtarTanimsiz(status, json)) return `HTTP 503${detail}: Asil yönetim panelinde ${PANEL_ANAHTAR_METNI} tanımlı değil, bağlantı panelde kapalı`;
  if (status === 503 && errorCodeOf(json) === 'not_configured') return `HTTP 503${detail}: Asil yönetim paneli şu an yanıt veremiyor ya da bu kasanın anahtarı panelden kaldırıldı; ${sonu}`;
  if (status >= 500) return `HTTP ${status}${detail}: Asil yönetim paneli şu an yanıt vermiyor; ${sonu}`;
  if (status === 404 || status === 405) return `HTTP ${status}${detail}: adreste Asil yönetim paneli yok. Yönetim › Bağlantı bilgileri’nde Asil yönetim panelinin adresini kontrol edin`;
  return `HTTP ${status}${detail}`;
}

/** Şube retinin (`wrong_branch`) metni: panelin beklediği ve kasanın gönderdiği şube */
export function yanlisSubeMetni(json: unknown): string {
  const b = (json ?? {}) as { sube?: unknown; expected?: unknown };
  return `Asil yönetim paneli bu kasayı "${String(b.expected ?? '?')}" şubesinin sayıyor, kasa "${String(b.sube ?? kasaSubesi() ?? '?')}" şubesine ayarlı: Yönetim › Ayarlar ve yedek › Şube kimliği ya da Asil yönetim panelindeki şube anahtarı düzeltilmeli`;
}

/** Yanıt hiç gelmediyse (internet yok, ad çözülemedi, zaman aşımı) Türkçe neden; değilse hatanın kendi metni */
export function networkErrorText(e: unknown, sonu = PANEL_BEKLER): string {
  if (e instanceof Error && (e.name === 'TimeoutError' || e.name === 'AbortError')) return `Asil yönetim paneli zamanında yanıt vermedi; ${sonu}`;
  if (isNetworkError(e)) {
    const code = String((e as { cause?: { code?: unknown } }).cause?.code ?? (e as { code?: unknown }).code ?? '');
    const why = code === 'ENOTFOUND' || code === 'EAI_AGAIN' ? 'adres bulunamadı (internet ya da adres yazımı)' : 'bağlantı kurulamadı (internet)';
    return `Asil yönetim paneline ulaşılamadı: ${why}${code ? ` [${code}]` : ''}`;
  }
  const m = e instanceof Error ? e.message : String(e);
  return m === 'fetch failed' ? "Asil yönetim paneline ulaşılamadı" : m;
}

/**
 * Gün sonu yanıtına göre kullanıcıya gösterilen hata (giden kutusunun `lastError`'u; Entegrasyon ve Genel bakış da
 * gösterir): neden ve ne yapılacağı. Kalıcı retler kendiliğinden yeniden denenmez, bunu söyler
 */
export function pushErrorText(status: number, json: unknown, payload: unknown): string {
  const detail = errorDetail(json);
  // Para birimi retleri (KP-8): gün bekler, kalıcı ret ya da "yanıt vermiyor" değildir
  if (isCurrencyNotReady(status, json)) return currencyNotReadyText(json, payload);
  if (isCurrencyMismatch(status, json)) return currencyMismatchText(json, payload);
  if (isWrongBranch(status, json)) {
    const b = json as { sube?: unknown; expected?: unknown };
    return `Asil yönetim paneli bu kasanın gün sonunu almıyor: bu kasa "${String(b.sube)}" şubesine ayarlı, Asil yönetim paneli yalnız "${String(b.expected)}" şubesini alıyor. Bu kasa "${String(b.expected)}" şubesininse Yönetim › Ayarlar ve yedek › Şube kimliği'ni düzeltin; "${String(b.sube)}" şubesininse Asil yönetim panelinde bu şubenin kurulum bağlantısıyla kendi anahtarını alın. Gün günde bir kendiliğinden yeniden denenir; şube ya da anahtar düzelince hemen gider`;
  }
  if (status === 409) {
    const body = (json && typeof json === 'object' ? json : {}) as { zNo?: unknown };
    const sent = (payload as { z?: { zNo?: unknown } } | null)?.z?.zNo;
    const known = typeof body.zNo === 'number' ? `Asil yönetim panelinde bu güne Z ${body.zNo} kayıtlı, gönderilen Z ${typeof sent === 'number' ? sent : '?'}. ` : '';
    return `Asil yönetim paneli reddetti: HTTP 409${detail}. ${known}Kendiliğinden yeniden denenmez: Asil yönetim paneli › Ayarlar › AsilPOS (kasa)'da günün kaydı silinince ${RESEND} ile yeniden gönderin`;
  }
  // 400/413/422: gövde sözleşmeye uymadı ya da çok büyük; AsilPOS'un ya da panelin sürüm farkı, kullanıcının düzelteceği bir şey yok
  if (PERMANENT.has(status)) return `Asil yönetim paneli reddetti: HTTP ${status}${detail}. Kendiliğinden yeniden denenmez; AsilPOS'u ve Asil yönetim panelini güncelleyip ${RESEND} ile yeniden gönderin, sürerse destekle görüşün`;
  return httpErrorText(status, json);
}

// ─── Gün gitmediyse patrona (denetim kaydı ve telefon bildirimi) ───────────

/**
 * Gün sonunun lafmaliyet'e gitmediği iki durum sessiz kalmaz (26 Kasım 2026; 25 Kasım teşhisinde bulundu): kapanışta
 * gövde kurulamadı (`dayPrepFailed`) ve lafmaliyet günü kalıcı reddetti (`parkedAlarm`). İkisinde de denetim kaydına
 * alarm yazılır ve patronun telefonuna bildirim gider (tür `lafmaliyet`; Telefon bildirimleri açıkken her zaman, ayrı
 * anahtarı yok). Aynı olay için bir kez: anahtarlar burada (en yeni 50)
 */
const ALARMS = 'lafmaliyet.alarms';
const ALARMS_MAX = 50;

/** Anahtar ilk kez görülüyorsa saklar ve true döner */
function firstAlarm(key: string): boolean {
  const seen = getSyncState<string[]>(ALARMS) ?? [];
  if (seen.includes(key)) return false;
  setSyncState(ALARMS, [...seen, key].slice(-ALARMS_MAX));
  return true;
}

/** Gün lafmaliyet'e ulaştı: o günün ret anahtarları silinir (sonra aynı nedenle yeniden reddedilirse yine haber verilir) */
function forgetAlarms(prefix: string) {
  try {
    const seen = getSyncState<string[]>(ALARMS) ?? [];
    const kept = seen.filter((k) => !k.startsWith(prefix));
    if (kept.length !== seen.length) setSyncState(ALARMS, kept);
  } catch (e) {
    // Gönderim başarılı sayıldı; anahtar kalırsa yalnız aynı nedenin sonraki bildirimi gitmez
    console.warn('[lafmaliyet] bildirim anahtarları', e instanceof Error ? e.message : e);
  }
}

const clip = (s: string, max: number) => (s.length > max ? `${s.slice(0, max - 1)}…` : s);

/** Bildirim gönderimi kasayı hiç bekletmez ve düşürmez */
function alarmNotice(title: string, body: string) {
  void notify({ kind: 'lafmaliyet', title, body }).catch((e) => console.warn('[lafmaliyet] bildirim', e instanceof Error ? e.message : e));
}

/**
 * Kalıcı retin telefon bildirimi: günü, nedenin kısası (`pushErrorText`'in sınıflandırmasıyla) ve yeniden gönderme yolu.
 * Site gövdeyi 240 karakterde keser; `pushErrorText`'in tamamı sığmaz (yol sonda kalırdı), tamamı denetim kaydında
 */
export function pushRejectNotice(status: number, json: unknown, payload: unknown): { title: string; body: string } {
  const date = dateOf(payload);
  const zNo = (payload as { z?: { zNo?: unknown } } | null)?.z?.zNo;
  const day = date ? `${fmtDateShort(date)}: ` : '';
  const title = `Asil yönetim paneli gün sonunu reddetti${typeof zNo === 'number' ? ` (Z ${zNo})` : ''}`;
  const j = (json && typeof json === 'object' ? json : {}) as { error?: unknown; field?: unknown; zNo?: unknown; sube?: unknown; expected?: unknown };
  if (isWrongBranch(status, json)) {
    return { title, body: `${day}kasa "${clip(String(j.sube), 24)}" şubesinde, panel "${clip(String(j.expected), 24)}" bekliyor. Şube kimliğini ya da paneldeki anahtarı düzeltin (günde bir denenir) ya da ${RESEND} ile yeniden gönderin` };
  }
  if (status === 409) {
    const known = typeof j.zNo === 'number' ? `Z ${j.zNo}` : 'başka bir Z';
    return { title, body: `${day}Panelde bu güne ${known} kayıtlı (HTTP 409). Panelde günün kaydı silinince ${RESEND} ile yeniden gönderin` };
  }
  const code = [j.error, j.field].filter((x): x is string => typeof x === 'string' && x.length > 0).join(': ');
  return { title, body: `${day}gövde kabul edilmedi (HTTP ${status}${code ? `, ${clip(code, 48)}` : ''}). AsilPOS'u ve paneli güncelleyip ${RESEND} ile yeniden gönderin` };
}

/**
 * lafmaliyet günü kalıcı reddetti, kayıt park edildi (kendiliğinden yeniden denenmez, yalnız `lastError`'da görünürdü):
 * denetim kaydına alarm ve patrona bildirim, aynı gün ve neden (`pushErrorText`) için bir kez. Hata gönderimi bozmaz
 */
function parkedAlarm(payload: unknown, status: number, json: unknown, text: string) {
  try {
    const date = dateOf(payload);
    if (!firstAlarm(`ret:${date}:${text}`)) return;
    const zNo = (payload as { z?: { zNo?: unknown } } | null)?.z?.zNo;
    const day = date ? db.select({ id: schema.businessDays.id }).from(schema.businessDays).where(eq(schema.businessDays.date, date)).orderBy(desc(schema.businessDays.zNo)).get() : undefined;
    const fx = new Effects();
    fx.audit(db, {
      action: 'sync.lafmaliyet_rejected',
      severity: 'alarm',
      entity: 'day',
      entityId: day?.id ?? null,
      message: `${date ? fmtDateShort(date) : 'Gün'}${typeof zNo === 'number' ? ` (Z ${zNo})` : ''} gün sonu Asil yönetim paneline gitmedi: ${text}`,
      data: { date, zNo: typeof zNo === 'number' ? zNo : null, status, error: (json as { error?: unknown } | null)?.error ?? null },
    });
    fx.flush();
    const n = pushRejectNotice(status, json, payload);
    alarmNotice(n.title, n.body);
  } catch (e) {
    console.error('[lafmaliyet] kalıcı ret bildirilemedi:', e);
  }
}

/**
 * Gün kapandı ama lafmaliyet gövdesi kurulamadı (`buildDayPayload` attı): gün kapalı kalır, giden kutusuna bir şey
 * girmez, lafmaliyet'in gün sonu e-postası gitmez. Denetim kaydına alarm, patrona bildirim (kapanış başına bir kez).
 * Yeniden deneme elle (Kasa › Geçmiş günler › Z › Gönder; Entegrasyon'daki "Geçmiş günleri gönder" de günü gönderilmemiş
 * sayar). Hata kapanışı bozmaz
 */
function dayPrepFailed(dayId: string, err: unknown) {
  const reason = err instanceof Error ? err.message || err.name : String(err);
  console.error("[lafmaliyet] gün sonu gövdesi kurulamadı, gün lafmaliyet'e gitmedi:", err);
  try {
    const day = db.select({ date: schema.businessDays.date, zNo: schema.businessDays.zNo, closedAt: schema.businessDays.closedAt }).from(schema.businessDays).where(eq(schema.businessDays.id, dayId)).get();
    if (!firstAlarm(`hazirlik:${dayId}:${day?.closedAt ?? 0}`)) return;
    const label = day ? `${fmtDateShort(day.date)} (Z ${day.zNo})` : 'Gün';
    const fx = new Effects();
    fx.audit(db, {
      action: 'sync.lafmaliyet_failed',
      severity: 'alarm',
      entity: 'day',
      entityId: dayId,
      message: `${label} gün sonu Asil yönetim paneline gitmedi: gövde kurulamadı (${clip(reason, 300)}). Gün kapandı; ${RESEND} ile yeniden deneyin, sürerse destekle görüşün`,
      data: { date: day?.date ?? null, zNo: day?.zNo ?? null, error: clip(reason, 500) },
    });
    fx.flush();
    alarmNotice(
      `Gün sonu Asil yönetim paneline gitmedi${day ? ` (Z ${day.zNo})` : ''}`,
      `${day ? `${fmtDateShort(day.date)}: ` : ''}gün kapandı ama gövde kurulamadı (${clip(reason, 60)}). ${RESEND} ile yeniden deneyin, sürerse destekle görüşün`,
    );
  } catch (e) {
    console.error('[lafmaliyet] gövde hatası bildirilemedi:', e);
  }
}

/**
 * Uzun süre gidemeyen gün sonu (27 Ara 2026: panel yaklaşık bir gün yanıt vermedi, patron yalnız Genel bakış'a bakarsa
 * görürdü). Denetim kaydına alarm yazılmaz (kayıp yok, kasa denemeyi sürdürür), patronun telefonuna haber gider. Haber
 * kesintinindir, günün değil: 12 saat gidemeyince bir, üç gün sürerse bir kez daha, kesinti boyunca o kadar; aradan bir gün
 * gitse, başka gün kapansa da yenilenmez. Süre yalnız kasa açıkken ve internet varken işler: kapalı kasa hiçbir şey denemedi.
 * Yalnız 10:00 ile 21:00 arasında gider (gece kimse uyandırılmaz). Bekleyen kalmayınca izi silinir
 */
export const GUN_BEKLIYOR_MS = 12 * 3600_000;
export const GUN_BEKLIYOR_TEKRAR_MS = 72 * 3600_000;
const HABER_SAATLERI = [10, 21] as const;
/** Site yanıt vermediyse haber en sık bu arayla yeniden denenir */
const HABER_TEKRAR_MS = 5 * 60_000;
/** İki bakış arası bundan uzunsa kasa o arada kapalıydı (bakış dakikada birdir) */
const KASA_KAPALIYDI_MS = 15 * 60_000;
/** İnternet bundan uzun süredir yoksa o süre sayılmaz (panelin zaman aşımı da interneti en çok bir dakika "yok" gösterir) */
const INTERNET_YOK_MS = 2 * 60_000;

/** Bekleyen gün sonu bildiriminin metni: ne bekliyor, kayıp olmadığı ve ne yapılacağı (240 karakteri aşmaz) */
export function bekleyenGunMetni(date: string, sayi: number, gun: number | null): { title: string; body: string } {
  return {
    title: gun ? `Gün sonu ${gun} gündür Asil yönetim paneline gidemiyor` : 'Gün sonu Asil yönetim paneline gidemiyor',
    body: `${fmtDateShort(date)}: ${sayi > 1 ? `bu günden beri ${sayi} gün sonu` : 'gün sonu'} kasada bekliyor. Hiçbir kayıt kaybolmadı, kasa kendiliğinden yeniden deniyor. Telefonunuzdan paneli açın: açılmıyorsa destekle görüşün, açılıyorsa ${RESEND} ile yeniden gönderin`,
  };
}

/** Panel yanıt vermediği için bekleyenler; panel yanıt verirken kendi nedeniyle dönenler (`GECILDI_MARK`) */
type Bekleyenler = 'kesinti' | 'kendi';
/** Kesinti: ne zaman başladı (kimliği de budur), kasa açıkken ne kadar sürdü, kaç haber gitti */
interface Kesinti {
  beri: number;
  sure: number;
  haber: 0 | 1 | 2;
}
type BekleyisKaydi = { at: number } & Partial<Record<Bekleyenler, Kesinti>>;
const BEKLEYIS = 'lafmaliyet.bekleyis';

/** Bekleyişin süresini işletir; bekleyen gün yoksa izini siler ve null döner */
function bekleyisiSay(now: number) {
  const once = getSyncState<BekleyisKaydi>(BEKLEYIS);
  const O = schema.outbox;
  const gunler = db
    .select({ key: O.dedupeKey, nextAttemptAt: O.nextAttemptAt, lastError: O.lastError, response: O.response })
    .from(O)
    .where(and(eq(O.target, 'lafmaliyet'), isNull(O.sentAt)))
    .all()
    .filter((r) => gunBekliyor(r, now))
    .map((r) => ({ date: r.key?.slice(4) ?? '', vakti: r.nextAttemptAt <= now, neden: (parkMarkOf(r.response) === GECILDI_MARK ? 'kendi' : 'kesinti') as Bekleyenler }));
  if (!gunler.length) {
    if (once) db.delete(schema.syncState).where(eq(schema.syncState.key, BEKLEYIS)).run();
    return null;
  }
  const net = internetState();
  const gecen = once ? now - once.at : 0;
  const isledi = gecen > 0 && gecen <= KASA_KAPALIYDI_MS && !(net.state === 'yok' && now - (net.since ?? now) >= INTERNET_YOK_MS) ? gecen : 0;
  const sonGiden = getSyncState<PushState>('lafmaliyet.push')?.lastSuccessAt ?? 0;
  const kayit: BekleyisKaydi = { at: now };
  for (const neden of ['kesinti', 'kendi'] as const) {
    if (!gunler.some((g) => g.neden === neden)) continue;
    // Gün geçilince ya da geçilmiş gün beklerken yenisi takılınca kesinti aynıdır; aradan bir gün gittiyse yenidir
    const oteki = once?.[neden === 'kendi' ? 'kesinti' : 'kendi'];
    const kesinti = once?.[neden] ?? (oteki && (neden === 'kendi' || sonGiden <= oteki.beri) ? oteki : { beri: now, sure: 0, haber: 0 as const });
    kayit[neden] = { ...kesinti, sure: kesinti.sure + isledi };
  }
  setSyncState(BEKLEYIS, kayit);
  return { kayit, gunler };
}

let haberSuruyor = false;
let haberSonra = 0;

/** Dakikada bir (server/jobs.ts): uzun süredir bekleyen gün varsa patrona haber. Kuyruğa girmez, metni gittiği an yazılır */
export async function bekleyenGunHaberi(now = Date.now()): Promise<boolean> {
  if (!configured() || !notifyReady()) return false;
  const bekleyis = bekleyisiSay(now);
  const saat = istanbulParts(now).hour;
  if (!bekleyis || saat < HABER_SAATLERI[0] || saat >= HABER_SAATLERI[1] || haberSuruyor || now < haberSonra) return false;
  // Yoldaki ya da vakti gelen deneme varsa önce onun sonucu: gün bu dakika gidebilir
  if (running || yoldakiler || internetState().state === 'yok' || bekleyis.gunler.some((g) => g.vakti)) return false;
  for (const kesinti of [bekleyis.kayit.kesinti, bekleyis.kayit.kendi]) {
    if (!kesinti) continue;
    const haber = kesinti.sure >= GUN_BEKLIYOR_TEKRAR_MS ? 2 : kesinti.sure >= GUN_BEKLIYOR_MS ? 1 : 0;
    if (!haber || haber <= kesinti.haber) continue;
    const gunler = bekleyis.gunler.filter((g) => bekleyis.kayit[g.neden]?.beri === kesinti.beri).map((g) => g.date).sort();
    haberSuruyor = true;
    try {
      const gitti = await anlikBildirim({ kind: 'lafmaliyet', ...bekleyenGunMetni(gunler[0]!, gunler.length, haber === 2 ? Math.floor((now - kesinti.beri) / 86400_000) : null) });
      haberSonra = gitti ? 0 : now + HABER_TEKRAR_MS;
      if (gitti) haberVerildi(kesinti.beri, haber);
      return gitti;
    } finally {
      haberSuruyor = false;
    }
  }
  return false;
}

/** Haber giderken gün panele ulaşmış ya da geçilmiş olabilir: iz yeniden okunur, yalnız o kesinti işaretlenir */
function haberVerildi(beri: number, haber: 1 | 2) {
  const kayit = getSyncState<BekleyisKaydi>(BEKLEYIS);
  for (const k of [kayit?.kesinti, kayit?.kendi]) if (k?.beri === beri) k.haber = haber;
  if (kayit) setSyncState(BEKLEYIS, kayit);
}

interface PushState {
  lastRunAt?: number;
  /** En son başarılı gönderim (Genel bakış › Sistem sağlığı) */
  lastSuccessAt?: number;
  sent?: number;
  failed?: number;
  /** En son gönderilen günün yanıtı */
  lastAnswer?: DayAnswer;
  /** lafmaliyet'in en son kabul ettiği (200) gövdenin şubesi: şube kilidi bunu söyler, şu anki ayarı değil */
  acceptedBranch?: string;
}

const dateOf = (payload: unknown) => {
  const d = (payload as { date?: unknown } | null)?.date;
  return typeof d === 'string' ? d : '';
};

/**
 * Kayıttaki gövdenin gönderilen hâli. Sıra ve düzeltme gönderim anında yeniden yazılır (gönderimler sırayla gider):
 * sıra o ana dek 200 almış gövdeler + 1, düzeltme yalnız ondan sonra kurulan ilk kabul edilen gövdede. Şube kasanın
 * ayarıdır, günün değil: kuyruktaki kayıt şube düzeltilmeden önce hazırlandıysa güncelini taşır
 */
function finalBody(row: typeof schema.outbox.$inferSelect): Record<string, unknown> {
  const date = dateOf(row.payload);
  const day = db.select().from(schema.businessDays).where(eq(schema.businessDays.date, date)).orderBy(desc(schema.businessDays.zNo)).get();
  const correction = day ? correctionFor(day, row.createdAt) : null;
  const { revision: _revision, correction: _built, ...rest } = row.payload as Record<string, unknown>;
  const body = kartAlaniniTamamla({ version: rest.version, source: rest.source, revision: revisionOf(date), ...(correction ? { correction } : {}), ...rest }, date);
  body.sube = kasaSubesi();
  // K7: panelde karşılığı olmayan yerel ürünler (§4.13), gönderim anının listesi; yalnız ekleme, gövdeyi büyütüp
  // reddettirmez (okunamazsa alan gitmez)
  delete body.localProducts;
  const yerel = yerelUrunAlani(Buffer.byteLength(JSON.stringify(body), 'utf8') + 2048);
  if (yerel) body.localProducts = yerel;
  // O gün çalışanlar da gönderim anının bağlantısından (gün kapandıktan sonra kurulan bağlantı ve "Bugün çalışanlar"
  // düzeltmesi sonraki gönderimde gider); alan sonda kalır
  if (day) {
    delete body.workedStaffRefs;
    Object.assign(body, workedStaffField(day));
  }
  return body;
}

/**
 * Gidemeyen kayıt, yanıtı beklenirken yerine yenisi kuyruğa girdiyse ya da gün yeniden açıldıysa atılır: sonra yeniden
 * denenip yeni gövdeyi eskisiyle ezmesin, gün açıkken eski Z gitmesin (outbox-flight.ts)
 */
function dropIfStale(row: typeof schema.outbox.$inferSelect): boolean {
  if (!row.dedupeKey) return false;
  const newer = db
    .select({ id: schema.outbox.id })
    .from(schema.outbox)
    .where(and(eq(schema.outbox.target, 'lafmaliyet'), eq(schema.outbox.dedupeKey, row.dedupeKey), isNull(schema.outbox.sentAt), gt(schema.outbox.id, row.id)))
    .get();
  const reopened = db
    .select({ id: schema.businessDays.id })
    .from(schema.businessDays)
    .where(and(eq(schema.businessDays.date, dateOf(row.payload)), isNull(schema.businessDays.closedAt)))
    .get();
  if (newer || reopened) db.delete(schema.outbox).where(eq(schema.outbox.id, row.id)).run();
  return !!(newer || reopened);
}

/** Bir gönderim turunun sonucu */
interface Tur {
  sent: number;
  failed: number;
  lastAnswer: DayAnswer | null;
  acceptedBranch: string | null;
}
const yeniTur = (): Tur => ({ sent: 0, failed: 0, lastAnswer: null, acceptedBranch: null });

let sonIstek: Promise<unknown> = Promise.resolve();
let yoldakiler = 0;
/** Gün sonu istekleri tek tek gider. Elle gönderilen gün süren turun bitmesini değil, yalnız yoldaki isteği bekler */
function tekTek<T>(is: () => Promise<T>): Promise<T> {
  // Yolda istek yoksa hemen başlar, bir an bile ertelenmez: gün sonunun isteği aynı anda çıkan öbür isteklerin önündedir
  const yolBos = yoldakiler++ === 0;
  const p = (yolBos ? is() : sonIstek.then(is)).finally(() => yoldakiler--);
  sonIstek = p.catch(() => {
    /* hata p'yi bekleyene gider; zincir yalnız sırayı tutar */
  });
  return p;
}

/**
 * Kaydı panele gönderir; true: panel kabul etti. `deneme`: listenin alındığı andaki deneme sayısı; kayıt bu arada
 * gittiyse, yenisiyle değiştiyse ya da denendiyse (elle gönderilen gün turun arasına girer) hiçbir şey yapmaz
 */
const gonder = (id: number, deneme: number, tur: Tur): Promise<boolean> => tekTek(() => kaydiGonder(id, deneme, tur));

async function kaydiGonder(id: number, deneme: number, tur: Tur): Promise<boolean> {
  const row = db
    .select()
    .from(schema.outbox)
    .where(and(eq(schema.outbox.id, id), isNull(schema.outbox.sentAt)))
    .get();
  if (!row || row.attempts !== deneme) return false;
  const body = finalBody(row);
  takeOff(row.id);
  try {
    const { status, json, headers } = await signedFetch(env.lafmaliyetToken, 'POST', new URL(GUN_SONU_YOLU, env.lafmaliyetUrl), body, 15_000);
    // 400/413/422 kalıcıdır (veri hatalı ya da büyük), 409 aynı tarihte başka Z (z_conflict): tekrar denenmez,
    // elle düzeltilip yeniden gönderilir (Kasa › Geçmiş günler › Z › Gönder)
    if (PERMANENT.has(status)) {
      const text = pushErrorText(status, json, row.payload);
      // Şube reti ve para birimi uyuşmazlığı günde bir yeniden denenir (işaretle; şube değişince ya da panel şubenin para
      // birimini düzeltince hemen),
      // öbür kalıcı retler park edilir
      const wrongBranch = isWrongBranch(status, json);
      const mismatch = isCurrencyMismatch(status, json);
      const mark = wrongBranch ? WRONG_BRANCH_MARK : mismatch ? CURRENCY_MISMATCH_MARK : null;
      db.update(schema.outbox)
        .set({ attempts: row.attempts + 1, lastError: text, nextAttemptAt: Date.now() + (mark ? WRONG_BRANCH_RETRY_MS : PARKED_MS), response: mismatch ? mismatchMark(json, row.response) : mark ? { parked: mark } : null })
        .where(eq(schema.outbox.id, row.id))
        .run();
      // Park edilen kayıt patrona bildirilir (bir kez); yerine yenisi girdiyse ya da gün yeniden açıldıysa bayattır.
      // Para birimi uyuşmazlığı park değildir, alarm yok (gün bekler; Entegrasyon nedenini söyler)
      if (!dropIfStale(row) && !mismatch) parkedAlarm(row.payload, status, json, text);
      tur.failed++;
      return false;
    }
    // Panel bu para birimini henüz kabul etmiyor (KP-8): geçici; gün kuyrukta bekler (park ve alarm yok), sıradaki
    // günler tıkanmaz. Bekleme bugünkü üstel düzen, `Retry-After` ona taban (üst sınır aynı)
    if (isCurrencyNotReady(status, json)) {
      const attempts = row.attempts + 1;
      const wait = Math.min(RETRY_MAX_MS, Math.max(retryWait(attempts), retryAfterMs(headers)));
      db.update(schema.outbox)
        .set({ attempts, lastError: pushErrorText(status, json, row.payload), nextAttemptAt: Date.now() + wait, response: { parked: CURRENCY_NOT_READY_MARK } })
        .where(eq(schema.outbox.id, row.id))
        .run();
      console.warn(`[lafmaliyet] ${dateOf(row.payload)} bekliyor: panel para birimini henüz kabul etmiyor (503 currency_not_ready)`);
      dropIfStale(row);
      tur.failed++;
      return false;
    }
    if (status !== 200) throw new Error(pushErrorText(status, json, row.payload));
    const date = dateOf(row.payload);
    // 200 yalnız lafmaliyet'in kendi yanıtıysa gönderildi sayılır (`ok` ve aynı gün): araya giren bir sayfa (giriş,
    // bakım, başka site) günü "gitti" diye işaretletmez
    const reply = (json && typeof json === 'object' ? json : {}) as { ok?: unknown; date?: unknown };
    if (reply.ok !== true || reply.date !== date) throw new Error("Adresten Asil yönetim paneli yanıtı gelmedi (HTTP 200, beklenen gövde yok). Yönetim › Bağlantı bilgileri’nde Asil yönetim panelinin adresini kontrol edin");
    const answer = readDayAnswer(json, date);
    const now = Date.now();
    tx((t) => {
      // Kayıt gönderilen hâlini saklar (sıra, düzeltme, şube): sonraki sıra ve düzeltme buna göre. Yerel ürün listesi
      // saklanmaz (her gönderimde yeniden çıkar; giden kutusu büyümesin)
      const { localProducts: _yerel, ...saklanan } = body;
      t.update(schema.outbox).set({ sentAt: now, lastError: null, attempts: row.attempts + 1, response: { ...answer }, payload: saklanan }).where(eq(schema.outbox.id, row.id)).run();
      // Şirket kartı alanı bu gün için panele gitti: liste sonra boşalırsa `[]` gider (kartAlaniGitti)
      kartIziniYaz(t, date, body);
      // Gün gönderildi: paket günün son kapanışından sonra hazırlandıysa (arada yeniden açılmadıysa) işaretlenir.
      // "Geçmiş günleri gönder" bu işareti olmayan kapanmış günleri sayar
      t.update(schema.businessDays)
        .set({ exportedAt: now })
        .where(and(eq(schema.businessDays.date, date), isNotNull(schema.businessDays.closedAt), lte(schema.businessDays.closedAt, row.createdAt)))
        .run();
    });
    forgetAlarms(`ret:${date}:`);
    tur.lastAnswer = answer;
    tur.acceptedBranch = String(body.sube);
    tur.sent++;
    return true;
  } catch (e) {
    denemeDustu(row, networkErrorText(e));
    tur.failed++;
    return false;
  } finally {
    land(row.id);
  }
}

/** Deneme geçici hatayla düştü: sonraki deneme anı ve günün izi */
function denemeDustu(row: typeof schema.outbox.$inferSelect, lastError: string) {
  const O = schema.outbox;
  const now = Date.now();
  const attempts = row.attempts + 1;
  // İstek yoldayken gelen iyi yanıt kayda işlenmiş olabilir (`gunlerePanelIyi`)
  const simdi = db.select({ nextAttemptAt: O.nextAttemptAt, response: O.response }).from(O).where(eq(O.id, row.id)).get();
  const { iyi, donus, parked } = izi(simdi?.response);
  const pay = iyi === undefined ? null : iyi + SIRA_BEKLEME_MS;
  // Yarım saat dolmadan bekleme de yarım saati geçmez: dönüşte tek hata, uzun kesintinin saatlik beklemesine geri atmaz
  let sonraki = now + (pay !== null && now < pay ? Math.min(retryWait(attempts), SIRA_BEKLEME_MS) : retryWait(attempts));
  // Panel bu istek yoldayken döndüyse düşen deneme kesintinindir: dönüşün denemesi durur
  if (simdi && donus !== izi(row.response).donus) sonraki = Math.min(sonraki, Math.max(simdi.nextAttemptAt, now + 60_000));
  const gecildi = parked === GECILDI_MARK || (pay !== null && now >= pay && panelAyakta());
  // Şube ve para birimi uyuşmazlığının işareti kalır (düzelince öne alınır); 429'un izi yoktur
  const kendiIsareti = parked === WRONG_BRANCH_MARK || parked === CURRENCY_MISMATCH_MARK;
  const iz: GunIzi | null = HIZ_HATASI.test(lastError) ? null : { ...(gecildi ? { parked: GECILDI_MARK } : {}), denendi: now, ...(iyi !== undefined ? { iyi } : {}), ...(donus ? { donus } : {}) };
  db.update(O)
    .set({ attempts, lastError, nextAttemptAt: sonraki, ...(kendiIsareti ? {} : { response: iz }) })
    .where(eq(O.id, row.id))
    .run();
  dropIfStale(row);
}

/** Panel döndü, günün yarım saati işliyor: sıra bozulmaz */
const payiIsliyor = (response: unknown, now: number) => now < (izi(response).iyi ?? 0) + SIRA_BEKLEME_MS;

/**
 * Turda sorulan gün düştüyse arkasındaki günler onun sonraki denemesini bekler (yarım saati işliyorsa en çok onun sonunu).
 * false: gün kimseyi tutmuyor (geçildi, panel kendi cevabını verdi ya da kaydı artık yok), sıradaki sorulur
 */
function arkadakileriBeklet(bastaki: number, arkadakiler: number[]): boolean {
  const O = schema.outbox;
  const now = Date.now();
  const bas = db.select().from(O).where(and(eq(O.id, bastaki), isNull(O.sentAt))).get();
  if (!bas || !gunDonusuBekler(bas, now) || parkMarkOf(bas.response) === GECILDI_MARK) return false;
  const pay = (izi(bas.response).iyi ?? 0) + SIRA_BEKLEME_MS;
  const nextAttemptAt = pay > now ? Math.min(bas.nextAttemptAt, pay) : bas.nextAttemptAt;
  for (const id of arkadakiler) {
    const r = db.select({ response: O.response }).from(O).where(and(eq(O.id, id), isNull(O.sentAt))).get();
    if (!r) continue;
    // Panel yanıt verdiyse yoklama gerekmez, günler sırasıyla gider; en eski günün kaydı yenilendiyse altı saat baştan sayılır
    const { yokla: planli, ...iz } = izi(r.response);
    const yokla = payiIsliyor(bas.response, now) || now - bas.createdAt < YOKLAMA_MS ? undefined : planli;
    db.update(O)
      .set({ nextAttemptAt: Math.min(nextAttemptAt, yokla ?? Infinity), response: { ...iz, parked: SIRA_MARK, ...(yokla !== undefined ? { yokla } : {}) } satisfies GunIzi })
      .where(eq(O.id, id))
      .run();
  }
  return true;
}

/**
 * En eski gün uzun süredir düşerken arkasından sorulacak gün: hiç sorulmamış ya da en önce sorulmuş olan, eşitse en yenisi.
 * Vakti geldiyse numarası döner; yoksa anı yazılır (`YOKLAMA_GECIKMESI_MS`)
 */
function yoklanacakGun(bastaki: number, arkadakiler: number[]): number | null {
  const O = schema.outbox;
  const now = Date.now();
  const satir = (id: number) => db.select().from(O).where(and(eq(O.id, id), isNull(O.sentAt))).get();
  const bas = satir(bastaki);
  if (!bas || now - bas.createdAt < YOKLAMA_MS || HIZ_HATASI.test(bas.lastError ?? '') || payiIsliyor(bas.response, now)) return null;
  const arka = arkadakiler.flatMap((id) => satir(id) ?? []).map((r) => ({ id: r.id, nextAttemptAt: r.nextAttemptAt, iz: izi(r.response) }));
  const planli = arka.find((r) => r.iz.yokla !== undefined);
  if (planli) return planli.iz.yokla! <= now ? planli.id : null;
  if (!arka.length || now - Math.max(...arka.map((r) => r.iz.denendi ?? 0)) < YOKLAMA_ARASI_MS) return null;
  const gun = arka.reduce((a, b) => ((b.iz.denendi ?? 0) <= (a.iz.denendi ?? 0) ? b : a));
  const yokla = now + YOKLAMA_GECIKMESI_MS;
  db.update(O).set({ nextAttemptAt: Math.min(gun.nextAttemptAt, yokla), response: { ...gun.iz, yokla } satisfies GunIzi }).where(eq(O.id, gun.id)).run();
  return null;
}

/** Gönderilmemiş kayıt panelin yanıt verememesi yüzünden mi bekliyor (panelin kendi cevabıyla değil) */
function panelBekler(id: number): boolean {
  const r = db.select().from(schema.outbox).where(and(eq(schema.outbox.id, id), isNull(schema.outbox.sentAt))).get();
  return !!r && gunDonusuBekler(r, Date.now());
}

/** Baştaki gün kendi nedeniyle düşüyor: geçilir, bir daha kimseyi tutmaz */
function gunuGec(id: number) {
  const O = schema.outbox;
  const r = db.select({ response: O.response }).from(O).where(and(eq(O.id, id), isNull(O.sentAt))).get();
  if (r) db.update(O).set({ response: { ...izi(r.response), parked: GECILDI_MARK } satisfies GunIzi }).where(eq(O.id, id)).run();
}

/** Sıra dışındaki kayıtlardan bir turda en çok bu kadarı: "Geçmiş günleri gönder" yüzlerce gün koyabilir, kalanı sonraki dakika */
const TURDA_SIRA_DISI = 20;

/** Vakti gelen kayıtları gönderir: giden kutusunun sırasıyla; ilk teslimler (panele hiç gitmemiş günler) iş günü sırasıyla */
async function sendDue(): Promise<{ sent: number; failed: number }> {
  const tur = yeniTur();
  const now = Date.now();
  const O = schema.outbox;
  // Giden kutusunu site de kullanır (Tükendi yazımları, target 'laffogato'): lafmaliyet'e yalnız kendi kayıtları
  const bekleyen = db
    .select({ id: O.id, key: O.dedupeKey, attempts: O.attempts, nextAttemptAt: O.nextAttemptAt, lastError: O.lastError, response: O.response })
    .from(O)
    .where(and(eq(O.target, 'lafmaliyet'), isNull(O.sentAt)))
    .orderBy(asc(O.id))
    .all();
  const vakti = (r: { nextAttemptAt: number }) => r.nextAttemptAt <= now;
  if (!bekleyen.some(vakti)) return { sent: 0, failed: 0 };
  const gitmis = new Set(
    db
      .select({ key: O.dedupeKey })
      .from(O)
      .where(and(eq(O.target, 'lafmaliyet'), isNotNull(O.sentAt), inArray(O.dedupeKey, bekleyen.flatMap((r) => r.key ?? []))))
      .all()
      .map((r) => r.key),
  );
  // Gün sırası: elle gönderilen, geçilen, düzeltmesi giden ve panelin kendi cevabıyla bekleyen gün dışındaki ilk teslimler.
  // Pavo'yu bekleyen gün de vakti gelene dek dışarıda
  const sirada = bekleyen
    .filter((r) => r.key?.startsWith('gun:') && !gitmis.has(r.key) && !izi(r.response).elle && izi(r.response).parked !== GECILDI_MARK && (gunBekliyor(r, now) || (!r.lastError && vakti(r))))
    .sort((a, b) => (a.key! < b.key! ? -1 : a.key! > b.key! ? 1 : a.id - b.id));
  const siradakiler = new Set(sirada.map((r) => r.id));
  const denenen = new Set<number>();
  let siraDisi = 0;
  let kabul = false;
  // Bu turda arkadaki bir gün kabul edildi: panel gün alıyor, düşen gün kimseyi tutmaz
  let gunAliyor = false;
  const dene = async (r: (typeof bekleyen)[number]) => {
    denenen.add(r.id);
    const gitti = await gonder(r.id, r.attempts, tur);
    if (gitti && !izi(r.response).elle) kabul = true;
    return gitti;
  };
  for (const r of bekleyen) {
    if (!vakti(r) || denenen.has(r.id)) continue;
    if (!siradakiler.has(r.id)) {
      if (siraDisi++ < TURDA_SIRA_DISI) await dene(r);
      continue;
    }
    for (const [i, g] of sirada.entries()) {
      if (denenen.has(g.id)) continue;
      await dene(g);
      const arkadakiler = sirada.slice(i + 1).flatMap((x) => (denenen.has(x.id) ? [] : [x.id]));
      if (!arkadakileriBeklet(g.id, arkadakiler)) continue;
      const yokla = gunAliyor ? null : yoklanacakGun(g.id, arkadakiler);
      if (yokla !== null) gunAliyor = await dene(sirada.find((x) => x.id === yokla)!);
      if (gunAliyor) {
        gunuGec(g.id);
        continue;
      }
      // Yoklanan gün panelin kendi cevabını aldıysa (ret, şube, para birimi, 429) kendi beklemesi kalır, sıraya geri konmaz
      if (yokla !== null) arkadakileriBeklet(g.id, arkadakiler.filter((id) => id !== yokla || panelBekler(id)));
      for (const id of arkadakiler) denenen.add(id);
      break;
    }
  }
  // Panel bir günü kabul etti: geçilmiş ve düzeltmesi bekleyen günler de aynı turda bir kez sorulur (az önce düşenler değil)
  if (kabul) for (const r of bekleyen) if (!denenen.has(r.id) && gunDonusuBekler(r, now) && now - (izi(r.response).denendi ?? 0) >= SIRA_BEKLEME_MS) await dene(r);
  turBitti(tur);
  return { sent: tur.sent, failed: tur.failed };
}

function turBitti({ sent, failed, lastAnswer, acceptedBranch }: Tur) {
  if (!sent && !failed) return;
  const prev = getSyncState<PushState>('lafmaliyet.push') ?? {};
  // Yanıtta gelmeyen geçiş günü bilinen eskisini silmez (eski ya da kısa yanıt "bilinmiyor" demek, "seçilmedi" değil)
  const kept = lastAnswer && !('switchDay' in lastAnswer) && prev.lastAnswer && 'switchDay' in prev.lastAnswer ? { ...lastAnswer, switchDay: prev.lastAnswer.switchDay } : lastAnswer;
  setSyncState('lafmaliyet.push', {
    ...prev,
    lastRunAt: Date.now(),
    sent,
    failed,
    ...(sent ? { lastSuccessAt: Date.now() } : {}),
    ...(kept ? { lastAnswer: kept } : {}),
    ...(acceptedBranch ? { acceptedBranch } : {}),
  } satisfies PushState);
  bus.publish({ topic: 'sync', kind: 'lafmaliyet.push' });
}

/**
 * Panelden iyi yanıt geldi (server/sync/catch-up.ts): bekleyen günlere yarım saatlik payın başlangıcı bir kez yazılır,
 * baştaki günün payı dolduysa arkasındakiler artık onu beklemez (sıradaki turda sorulur, yine düşerse geçilir).
 * `an` doluysa panel `sessiz` süredir yanıt vermezken dönmüştür: bekleyen günler o anda, geçilmişler de içinde, yeniden en
 * eskiden başlayarak gider. Bir düşüp bir kalkan panele durmadan sorulmasın diye her gün ilk üç dönüşte, sonrakilerde
 * yalnız panel bir günün en uzun beklemesi kadar sustuysa öne alınır. Dönen: öne alınan gün var mı
 */
export function gunlerePanelIyi(now: number, an: number | null, sessiz: number): boolean {
  const O = schema.outbox;
  const rows = db
    .select({ id: O.id, nextAttemptAt: O.nextAttemptAt, lastError: O.lastError, response: O.response })
    .from(O)
    .where(and(eq(O.target, 'lafmaliyet'), isNull(O.sentAt)))
    .all()
    .filter((r) => gunBekliyor(r, now));
  const payDoldu = rows.some((r) => !parkMarkOf(r.response) && now >= (izi(r.response).iyi ?? now) + SIRA_BEKLEME_MS);
  let oneAlinan = false;
  for (const r of rows) {
    const { parked, ...iz } = izi(r.response);
    const donus = iz.donus ?? 0;
    const one = an !== null && (donus < DONUS_HAKKI || sessiz >= retryWait(8));
    const serbest = payDoldu && parked === SIRA_MARK && r.nextAttemptAt > now;
    if (iz.iyi !== undefined && !one && !serbest) continue;
    const response: GunIzi = { ...iz, ...(parked && !(one && parked === GECILDI_MARK) ? { parked } : {}), iyi: iz.iyi ?? now, ...(one ? { donus: Math.min(donus + 1, DONUS_HAKKI) } : {}) };
    db.update(O)
      .set({ response, nextAttemptAt: Math.min(r.nextAttemptAt, one ? an : serbest ? now : Infinity) })
      .where(eq(O.id, r.id))
      .run();
    oneAlinan ||= one;
  }
  return oneAlinan;
}

/** Günün giden kutusundaki en yeni kaydı */
function dayRow(key: string) {
  return db
    .select()
    .from(schema.outbox)
    .where(and(eq(schema.outbox.target, 'lafmaliyet'), eq(schema.outbox.dedupeKey, key)))
    .orderBy(desc(schema.outbox.id))
    .get();
}

/**
 * Kasa › Geçmiş günler › Z › "Gönder": günü kuyruğa koyup hemen ve tek başına gönderir (bekleyen öbür günlere dokunmaz).
 * Sonuç bu günün kendi kaydından okunur: o gönderilmediyse 502
 */
export async function pushDayNow(dayId: string) {
  if (!configured()) throw notConfigured();
  if (trainingDayNow()) throw conflict(TRAINING_MESSAGE, 'training_mode');
  subeGerekli();
  const day = db.select({ trainingDay: schema.businessDays.trainingDay }).from(schema.businessDays).where(eq(schema.businessDays.id, dayId)).get();
  if (!day) throw notFound('Gün');
  if (!realDay(day)) throw conflict(trainingDayMessage(day), 'training_day');
  const key = enqueueDay(dayId, { elle: true });
  if (!key) throw notConfigured();
  const tur = yeniTur();
  let row = dayRow(key);
  // Aynı güne ikinci kez basıldıysa bu basışın kaydı yenisiyle değişmiştir: günün en yeni kaydı denenene kadar
  for (let i = 0; i < 5 && row && !row.sentAt && row.attempts === 0; i++) {
    await gonder(row.id, 0, tur);
    row = dayRow(key);
  }
  turBitti(tur);
  if (!row?.sentAt) {
    // Para birimi yüzünden bekleyen gün (KP-8): metni zaten bekleyişi ve ne zaman gideceğini söyler
    if (row && currencyWaiting(row.response)) throw new HttpError(502, `Gün gönderilmedi: ${row.lastError ?? 'para birimi bekleniyor'}`, 'lafmaliyet_push');
    // Kalıcı ret (400/409/413/422) yeniden denenmez: metni zaten ne yapılacağını söyler
    const parked = !!row && row.nextAttemptAt - Date.now() > 86400_000;
    throw new HttpError(502, `Asil yönetim paneline gönderilemedi: ${row?.lastError ?? 'sırası gelmedi'}${parked || row?.lastError?.endsWith(PANEL_BEKLER) ? '' : '. Giden kutusunda bekliyor, sonra tekrar denenecek'}`, 'lafmaliyet_push');
  }
  return { sent: tur.sent, failed: tur.failed, answer: (row.response as DayAnswer | null) ?? null };
}

/**
 * Şube kimliği kilitli mi: lafmaliyet bu kasanın bir gününü kabul etti (200). Kimlik bundan sonra değişirse sonraki
 * günler başka şubeye yazılır ya da 409 wrong_branch alır; Yönetim › Ayarlar yalnız patronun ayrıca onayıyla değiştirir
 */
export function branchLocked(): boolean {
  if (getSyncState<PushState>('lafmaliyet.push')?.lastSuccessAt) return true;
  return !!db
    .select({ id: schema.outbox.id })
    .from(schema.outbox)
    .where(and(eq(schema.outbox.target, 'lafmaliyet'), eq(schema.outbox.kind, 'pos.gun'), isNotNull(schema.outbox.sentAt)))
    .get();
}

/** İşaretli (günde bir denenen) bekleyen kayıtları öne alır; kaç kayıt öne alındıysa onu döner */
function retryParked(marks: readonly string[], now: number): number {
  const rows = db
    .select({ id: schema.outbox.id, response: schema.outbox.response })
    .from(schema.outbox)
    .where(and(eq(schema.outbox.target, 'lafmaliyet'), isNull(schema.outbox.sentAt), gt(schema.outbox.nextAttemptAt, now)))
    .all()
    .filter((r) => marks.includes(String(parkMarkOf(r.response))));
  if (!rows.length) return 0;
  db.update(schema.outbox)
    .set({ nextAttemptAt: now })
    .where(inArray(schema.outbox.id, rows.map((r) => r.id)))
    .run();
  return rows.length;
}

/**
 * Şube retiyle (409 `wrong_branch`) bekleyen günler hemen yeniden denensin: kasanın şubesi değişince (Ayarlar, ladmin
 * kurulumu) günlük denemeyi beklemezler. Para birimi uyuşmazlığıyla (409 `currency_mismatch`) bekleyenler de: doğru şubenin
 * para birimi başka olabilir. Kaç kayıt öne alındıysa onu döner; gönderimi çağıran başlatır (`flushOutbox`)
 */
export function retryWrongBranch(now = Date.now()): number {
  return retryParked([WRONG_BRANCH_MARK, CURRENCY_MISMATCH_MARK], now);
}

/**
 * Panelden şube profili geldi (server/sync/panel-profil.ts; alan yoksa şube varsayılanda, TRY): para birimi uyuşmazlığıyla
 * (409 `currency_mismatch`) bekleyen gün, şubenin birimi artık gövdenin birimiyse ve panelin reddederken beklediği birim
 * bu değilse (panel şubenin para birimini düzeltti) hemen yeniden denenir, günlük denemeyi beklemez. Gövdenin birimi ve
 * tutarları kuyruğa girerken donar, kasanın para birimi de gerçek kullanımda kilitlidir: uyuşmazlığı ancak panelin
 * düzeltmesi çözer; profil uygulanıp uygulanmaması (aynı, kilitli, bekliyor) bakılmaz. Aynı haber günü bir kez öne alır
 * (`denendi`): yeniden 409 gelirse günlük denemeye döner, her 10 dakikalık soruda yeniden gitmez. Yeni istek yok: kayıtlar
 * öne alınır, var olan zamanlayıcı (dakikada bir `flushOutbox`) gönderir. Kaç kayıt öne alındıysa onu döner
 */
export function retryCurrencyMismatch(paraBirimi: string, now = Date.now()): number {
  const rows = db
    .select({ id: schema.outbox.id, payload: schema.outbox.payload, response: schema.outbox.response })
    .from(schema.outbox)
    .where(and(eq(schema.outbox.target, 'lafmaliyet'), isNull(schema.outbox.sentAt), gt(schema.outbox.nextAttemptAt, now)))
    .all();
  let n = 0;
  for (const r of rows) {
    const m = asMismatch(r.response);
    if (!m || (sentCurrency(r.payload) ?? 'TRY') !== paraBirimi || m.expected === paraBirimi || m.denendi === paraBirimi) continue;
    db.update(schema.outbox)
      .set({ nextAttemptAt: now, response: { ...m, denendi: paraBirimi } })
      .where(eq(schema.outbox.id, r.id))
      .run();
    n++;
  }
  return n;
}

/** lafmaliyet bağlantısının son açılıştaki özeti (`sync_state`): `{ iz, at }`; anahtarın kendisi tutulmaz */
const BAGLANTI_IZI = 'lafmaliyet.baglantiIzi';

/**
 * Açılışta: lafmaliyet bağlantısı (adres ya da anahtar) son açılıştan beri değiştiyse şube retiyle bekleyen günler hemen
 * yeniden denenir (`retryWrongBranch`), günlük denemeyi beklemez. Ör. ladmin'in yeni kurulum bağlantısı aynı şubeye kendi
 * anahtarını verdi (şube değişmedi, `subeDegisti` çalışmaz) ya da patron anahtarı Bağlantı bilgileri'nden veya ayarlar
 * dosyasından değiştirdi. Anahtar yalnız açılışta okunur (`env`): yazıldığı anda öne almak eski anahtarla yeniden gönderir,
 * gün bir gün daha beklerdi; bu yüzden yeni anahtarla açılan sunucu yapar. Kaç kayıt öne alındıysa onu döner; gönderimi
 * zamanlayıcı başlatır (`flushOutbox`, dakikada bir)
 */
export function lafmaliyetBaglantisiDegisti(now = Date.now()): number {
  if (!configured()) return 0;
  const iz = createHash('sha256').update(`${env.lafmaliyetUrl}\n${env.lafmaliyetToken}`).digest('hex').slice(0, 16);
  if (getSyncState<{ iz?: string }>(BAGLANTI_IZI)?.iz === iz) return 0;
  setSyncState(BAGLANTI_IZI, { iz, at: now });
  return retryWrongBranch(now);
}

/**
 * lafmaliyet'in en son kabul ettiği (200) gövdenin şubesi: şube kilidinin metni ve onaysız dönülebilen kimlik. Bu alan
 * tutulmadan önce gönderilmiş günde son gönderilen gövdeden; hiç gün kabul edilmemişse null
 */
export function acceptedBranch(): string | null {
  const known = getSyncState<PushState>('lafmaliyet.push')?.acceptedBranch;
  if (known) return known;
  const last = db
    .select({ payload: schema.outbox.payload })
    .from(schema.outbox)
    .where(and(eq(schema.outbox.target, 'lafmaliyet'), eq(schema.outbox.kind, 'pos.gun'), isNotNull(schema.outbox.sentAt)))
    .orderBy(desc(schema.outbox.sentAt), desc(schema.outbox.id))
    .get();
  const sube = (last?.payload as { sube?: unknown } | null)?.sube;
  return typeof sube === 'string' && sube ? sube : null;
}

/**
 * Yanıtın kullanıcıya giden hâli: ertesi günün beklenen açılışı (`nextOpening`) yalnız kasa rakamlarını görene (kör
 * kasiyer devri bağlantı durumundan ya da "Gönder"in yanıtından öğrenmesin; docs/03-ENTEGRASYON.md §4.6)
 */
export function answerFor(a: DayAnswer | null, seesCash: boolean, seesStaff = false): DayAnswer | null {
  if (!a) return a;
  // Personel kimlikleri (`staff`) yalnız personel ya da bağlantı yöneticisine (Entegrasyon, Personel)
  const { nextOpening, staff, ...rest } = a;
  return { ...rest, ...(seesCash && 'nextOpening' in a ? { nextOpening } : {}), ...(seesStaff && staff ? { staff } : {}) };
}

/**
 * lafmaliyet'in saymadığı personel kimlikleri, AsilPOS'taki adıyla (Entegrasyon; ad yalnız bu kasada, lafmaliyet'e
 * gitmez): bulunmayan (ladmin'de silinmiş kayıt) ve başka şubenin kaydı. Bu kasada bağlı kullanıcı yoksa ad null
 */
function staffIssuesOf(a: DayAnswer | null) {
  if (!a?.staff) return null;
  const names = new Map(
    db
      .select({ name: schema.users.name, staffRef: schema.users.staffRef })
      .from(schema.users)
      .where(isNotNull(schema.users.staffRef))
      .all()
      .map((u) => [u.staffRef!, u.name]),
  );
  const named = (refs: string[]) => refs.map((ref) => ({ ref, name: names.get(ref) ?? null }));
  return { unknown: named(a.staff.unknown), otherBranch: named(a.staff.otherBranch) };
}

/** Son gönderilen günün yanıtı (geçiş günü ve sayılıp sayılmadığı) */
export function lastDayAnswer(): DayAnswer | null {
  return getSyncState<PushState>('lafmaliyet.push')?.lastAnswer ?? null;
}

/** lafmaliyet'in geçiş günü: son yanıtta yoksa (eski lafmaliyet ya da hiç gönderilmedi) `undefined` */
export function knownSwitchDay(): string | null | undefined {
  const a = lastDayAnswer();
  return a && 'switchDay' in a ? (a.switchDay ?? null) : undefined;
}

/** "Geçmiş günleri gönder"in varsayılan aralığı: lafmaliyet'in geçiş gününden düne */
export function backfillDefaults(now = Date.now()) {
  return { from: knownSwitchDay() ?? null, to: addDays(businessDate(now), -1) };
}

/** Aralıktaki, gün sonu alınmış ve lafmaliyet'e henüz gitmemiş (200 almamış) günler, tarih sırasıyla; eğitim günleri
 * (kurulum modunda ya da işaretten önce kapanan) ayrı sayılır, hiç gitmez */
function closedUnexported(from: string, to: string) {
  return db
    .select({ id: schema.businessDays.id, date: schema.businessDays.date, trainingDay: schema.businessDays.trainingDay })
    .from(schema.businessDays)
    .where(and(gte(schema.businessDays.date, from), lte(schema.businessDays.date, to), isNotNull(schema.businessDays.closedAt), isNull(schema.businessDays.exportedAt)))
    .orderBy(asc(schema.businessDays.date))
    .all();
}

export function unsentClosedDays(from: string, to: string) {
  return closedUnexported(from, to).filter(realDay);
}

/** En uzun geçmiş gün aralığı (raporların dönem sınırıyla aynı) */
export const BACKFILL_MAX_DAYS = 400;

/**
 * Yönetim › Entegrasyon › "Geçmiş günleri gönder": bağlantı sonradan kurulduysa ya da günler gidemediyse aralıktaki
 * gönderilmemiş kapanmış günleri kuyruğa koyar (gün başına tek kayıt; bekleyen kaydın yerine geçer) ve gönderimi
 * başlatır. Daha önce 200 almış gün yeniden gitmez: tek günü yeniden göndermek Kasa › Geçmiş günler › Z › Gönder.
 */
export function backfillDays(input: { from: string; to: string }, actor: { id: string | null; name: string }) {
  if (!configured()) throw notConfigured();
  if (trainingDayNow()) throw conflict(TRAINING_MESSAGE, 'training_mode');
  subeGerekli();
  const today = businessDate(Date.now());
  if (input.from > input.to) throw new HttpError(422, 'Başlangıç günü bitiş gününden sonra olamaz', 'range');
  if (input.to > today) throw new HttpError(422, 'Bitiş günü bugünden sonra olamaz', 'range');
  if (input.from < addDays(input.to, -(BACKFILL_MAX_DAYS - 1))) throw new HttpError(422, `En çok ${BACKFILL_MAX_DAYS} gün seçilebilir; daha kısa bir aralık seçin`, 'range_too_long');
  const fx = new Effects();
  const all = closedUnexported(input.from, input.to);
  const training = all.length - all.filter(realDay).length;
  const failed: string[] = [];
  const queued = tx((t) => {
    const days = all.filter(realDay);
    if (!days.length) return [];
    const ok: string[] = [];
    for (const d of days) {
      // Gövdesi kurulamayan gün (kesri olmayan birimde tam ana birim olmayan tutar, KP-8) atlanır, öbürleri kuyruğa girer.
      // Hata burada yakalanır: işlem geri alınmaz, nedenin denetim kaydı (`dayPrepFailed`) ve tek bildirim işareti kalır
      try {
        enqueueDay(d.id, { elle: true });
        ok.push(d.date);
      } catch (e) {
        if (!(e instanceof GunParaHatasi)) throw e;
        failed.push(d.date);
      }
    }
    if (ok.length) {
      fx.audit(t, {
        userId: actor.id,
        action: 'sync.lafmaliyet_backfill',
        message: `Asil yönetim paneline geçmiş günler kuyruğa alındı: ${ok.length} gün (${input.from} ile ${input.to} arası)${failed.length ? `; ${failed.length} günün gövdesi kurulamadı, gönderilmedi` : ''}`,
        data: { from: input.from, to: input.to, days: ok, ...(failed.length ? { failed } : {}) },
      });
    }
    fx.emit({ topic: 'sync', kind: 'lafmaliyet.backfill' });
    return ok;
  });
  fx.flush();
  if (queued.length) void flushOutbox();
  // Aralıktaki eğitim günleri sayılır, gönderilmez (ekran söyler); gövdesi kurulamayan günler de (nedeni denetim kaydında)
  return { queued: queued.length, days: queued, training, ...(failed.length ? { failed: failed.length, failedDays: failed } : {}) };
}

// ─── Maliyet (lafmaliyet → AsilPOS) ──────────────────────────────────────────

/**
 * lafmaliyet okuma adresi, şube biliniyorsa `?sube=<şube>` ile (§4c; sorgu imzaya girer). Panel şubeyi anahtardan tanır,
 * sorgudaki şube yalnız denetimdir: bugünkü panel onu görmezden gelir. Şube seçilmemiş kasada sorgusuz
 */
function subeli(path: string): URL {
  const url = new URL(path, env.lafmaliyetUrl);
  const sube = kasaSubesi();
  if (sube) url.searchParams.set('sube', sube);
  return url;
}

/** 409 `wrong_branch` metni (devir): lafmaliyet bu kasanın anahtarını başka şubenin sayıyor */
function wrongBranchText(json: unknown, sube: string): string {
  const expected = String((json as { expected?: unknown } | null)?.expected ?? '?');
  return `Asil yönetim paneli bu kasayı "${expected}" şubesinin sayıyor, kasa "${sube}" şubesine ayarlı: Yönetim › Ayarlar ve yedek › Şube kimliği ya da Asil yönetim panelindeki şube anahtarı düzeltilmeli`;
}

/**
 * `GET /api/panel/pos/urunler` gövdesinin dışı (docs/03-ENTEGRASYON.md §4.1); bozuksa önceki maliyetler kalır. Satırlar
 * tek tek okunur (`maliyetSatiri`): bozuk satır yalnız kendi maliyetini kaybeder
 */
const costsBody = z.object({ version: z.literal(1), items: z.array(z.unknown()).max(10_000) });

function costsFailed(message: string): never {
  const prev = maliyetDurumu();
  maliyetDurumunuYaz({ at: prev?.at ?? 0, map: prev?.map ?? {}, ...(prev?.panel ? { panel: prev.panel } : {}), lastError: message, lastErrorAt: Date.now() });
  throw new HttpError(502, message, 'lafmaliyet_costs');
}

/**
 * lafmaliyet'ten boy bazında birim maliyet (kuruş, KDV hariç). Yalnız maliyet yetkisi olanlara gösterilir. 0 =
 * bilinmiyor (reçetesiz ürün): saklanmaz, kâr "maliyet yok" görünür. Haritada olmayan site ürününün maliyeti
 * boşalır (eski rakam kalmasın). Gövde okunamazsa (dışı bozuk ya da satırların hiçbiri okunmuyor: biçim değişmiş) önceki
 * maliyetler olduğu gibi kalır, hata Entegrasyon'da görünür. `v=2`: panel siteye bağlı olmayan ürünlerini de satış kalemi
 * kimliğiyle gönderir (./maliyetler.ts); eski panel `v`'yi okumaz
 */
export async function pullCosts() {
  if (!configured()) throw conflict('Asil yönetim paneli bağlantısı tanımlı değil', 'not_configured');
  const url = subeli('/api/panel/pos/urunler');
  url.searchParams.set('v', String(MALIYET_SEVIYESI));
  let res: { status: number; json: unknown };
  try {
    res = await signedFetch(env.lafmaliyetToken, 'GET', url);
  } catch (e) {
    costsFailed(`Maliyetler alınamadı: ${networkErrorText(e, PANEL_DENEYIN)}`);
  }
  if (res.status !== 200) costsFailed(`Maliyetler alınamadı (${httpErrorText(res.status, res.json, PANEL_DENEYIN)})`);
  const parsed = costsBody.safeParse(res.json);
  const satirlar = parsed.success ? parsed.data.items.map(maliyetSatiri).filter((s) => s !== null) : [];
  if (!parsed.success || (parsed.data.items.length && !satirlar.length)) {
    const where = parsed.error?.issues[0]?.path.join('.') || (parsed.success ? 'items' : 'gövde');
    costsFailed(`Maliyetler okunamadı: Asil yönetim panelinin yanıtı beklenen biçimde değil (${where}); önceki maliyetler kaldı`);
  }
  const atlanan = parsed.data.items.length - satirlar.length;
  // Yalnız sayı: ürün adı, kimlik ve tutar günlüğe girmez
  if (atlanan) console.warn(`[lafmaliyet] maliyet listesinde okunamayan ${atlanan} satır atlandı`);
  const map: Record<string, number> = {};
  const panel: Record<string, number> = {};
  for (const s of satirlar) if (s.kurus > 0) (s.harita === 'map' ? map : panel)[s.anahtar] = s.kurus;
  // Tek istisna: Büyük'ünün maliyeti belli panel ürününün maliyetsiz Orta'sı 0 olarak durur ("satırı var, bilinmiyor");
  // yoksa boysuz satışı yalnız Büyük'ü olan ürün sanılıp Büyük'ün maliyetini alırdı (maliyetler.ts `birimMaliyet`)
  for (const s of satirlar) if (s.harita === 'panel' && !s.kurus && panel[s.anahtar.replace(/M$/, 'L')]) panel[s.anahtar] ??= 0;
  tx((t) => {
    maliyetDurumunuYaz({ at: Date.now(), map, panel, lastError: null, lastErrorAt: null });
    // Tek boy ve M maliyeti ürünün kendi alanına da yazılır (menü ekranında gösterim için); `products.cost` önbellektir.
    // Siteye bağlı olmayan panel ürününe yazılmaz, listede bulunur (maliyetler.ts `urunMaliyetiOkuyucu`)
    const products = t.select({ id: schema.products.id, siteMenuId: schema.products.siteMenuId, cost: schema.products.cost }).from(schema.products).where(isNotNull(schema.products.siteMenuId)).all();
    for (const p of products) {
      const cost = map[`${p.siteMenuId}:M`] ?? null;
      if (cost !== p.cost) t.update(schema.products).set({ cost }).where(eq(schema.products.id, p.id)).run();
    }
  });
  bus.publish({ topic: 'menu', kind: 'costs.pulled' });
  return { count: satirlar.length, known: Object.keys(map).length + Object.values(panel).filter((k) => k > 0).length, ...(atlanan ? { atlanan } : {}) };
}

/**
 * Gün sonunda: maliyetler bu iş gününde (05:00 kuralı) çekilmediyse bir kez çekilir; her gün sonu yeniler, kapanış
 * saati bir öncekinden erken olsa da. Hata gün sonunu bozmaz, Entegrasyon'da görünür; sonraki gün sonu yeniden dener
 */
export async function pullCostsIfStale(now = Date.now()): Promise<boolean> {
  if (!configured()) return false;
  const at = maliyetDurumu()?.at;
  if (at && businessDate(at) >= businessDate(now)) return false;
  try {
    await pullCosts();
    return true;
  } catch (e) {
    console.warn('[lafmaliyet] maliyetler alınamadı:', e instanceof Error ? e.message : e);
    return false;
  }
}

/**
 * Gün sonu alınınca (kasadan ya da otomatik): gün lafmaliyet'e gider, maliyetler günde bir yenilenir. `eodExpected`:
 * Pavo'nun otomatik banka gün sonu şimdi başlayacak (okc/service.ts autoEodExpected); o zaman gövde gün sonu bitene dek
 * en çok EOD_FIRST_PUSH_HOLD_MS tutulur (sonuçla tek gövde, tek e-posta), sonra yine gider. Atmaz: gövde kurulamazsa
 * denetim kaydına alarm yazılır ve patrona bildirim gider, çağıran kapanışın kalanını (Pavo, kasa farkı) sürdürür
 */
export function afterDayClosed(dayId: string, opts: { eodExpected?: boolean } = {}) {
  // Gün zaten kapandı (işlem bitti): gövde kurulamazsa hata buradan çıkmaz. Çıksaydı kasa 500 alır, ardından gelen
  // Pavo'nun banka gün sonu ve kasa farkı bildirimi hiç çağrılmaz, otomatik gün sonunda süreç düşebilirdi; giden
  // kutusuna da bir şey girmediği için kimse bilmezdi. Denetim kaydı ve patrona bildirim (`dayPrepFailed`)
  try {
    if (opts.eodExpected) enqueueDay(dayId, { eodAtClose: true, holdMs: EOD_FIRST_PUSH_HOLD_MS });
    else if (enqueueDay(dayId)) void flushOutbox();
  } catch (e) {
    // Para hatasını enqueueDay zaten bildirdi
    if (!(e instanceof GunParaHatasi)) dayPrepFailed(dayId, e);
  }
  void pullCostsIfStale();
}

/** Siteye bağlı ürünlerin maliyetleri (`<siteMenuId>:<M|L>`); panel ürünleriyle birlikte: maliyetler.ts `maliyetler` */
export function costMap(): Record<string, number> {
  return maliyetDurumu()?.map ?? {};
}

/** Maliyetlerin son başarılı çekimi (yoksa null); yalnız maliyet yetkisi olanlara gider */
export function costsAt(): number | null {
  return maliyetDurumu()?.at || null;
}

// ─── Kasa zinciri: devir ve gider kategorileri (lafmaliyet → AsilPOS) ────────

/**
 * lafmaliyet'e kendiliğinden giden okumaların (devir, gider kategorileri) en kısa arası: istek ancak ekran isteyince
 * gider (tembel), yine de 5 dakikada birden sık değil (AGENTS kural 6'nın ruhu; docs/03-ENTEGRASYON.md §5)
 */
export const LADMIN_LAZY_MIN_MS = 5 * 60_000;

/** Okumanın hatası. Eski lafmaliyet (uç yok) 404 döner: adres yanlış değildir, bu uç henüz yok */
export function lazyErrorText(status: number, json: unknown): string {
  return status === 404 ? "HTTP 404: Asil yönetim paneli bu ucu henüz sunmuyor (eski sürüm)" : httpErrorText(status, json, PANEL_DENEYIN);
}

/**
 * `GET /api/panel/pos/devir?date=&sube=` gövdesi (§4.6, §4c); bozuksa ya da başka günse önceki değer kalır. `sube`: çok
 * şubeli panel yanıtın şubesini söyler (bugünkü panel göndermez); başka şubeninse değer alınmaz
 */
const devirBody = z.object({ version: z.literal(1), date: z.string().refine(isCalendarDate), sube: z.string().max(40).optional().catch(undefined), nextOpening: nextOpeningShape.nullable() });

let devirRunning: Promise<boolean> | null = null;

/**
 * Devri lafmaliyet'ten tembel okur: yalnız bağlantı tanımlıyken, gün kapalıyken (Kasa ekranı "Günü aç"ı gösterirken),
 * son gerçek gün varken, onun gönderilmemiş kaydı yokken (varsa yerel sayım geçer) ve son denemeden 5 dakika geçtiyse.
 * Bugünün günü kapandıysa sorulmaz: yeni gün 05:00'ten önce açılmaz, gece açık kalan Kasa ekranı lafmaliyet'i
 * uyandırmaz (ertesi iş gününde ekran yine sorar). Değer değişince ekranlar yenilenir. Hata öncekini silmez. İstek
 * gittiyse true
 */
export function devirIfStale(now = Date.now()): Promise<boolean> {
  if (!configured() || devirRunning) return Promise.resolve(false);
  // Devir şubenindir: şube seçilmemiş kasa sormaz (yerel sayım geçer)
  const sube = kasaSubesi();
  if (!sube) return Promise.resolve(false);
  if (getOpenDay(db) || closedToday(db)) return Promise.resolve(false);
  const day = lastClosedRealDay(db);
  if (!day || dayPushPending(db, day.date)) return Promise.resolve(false);
  const raw = getSyncState<DevirState>('lafmaliyet.devir');
  // Başka şube için okunan devir (şube kimliği değişti) yoktur: bütçesi de, değeri de yeni şubeye geçmez
  const prev = raw && (raw.sube ?? sube) === sube ? raw : null;
  if (prev && now - prev.attemptAt < LADMIN_LAZY_MIN_MS) return Promise.resolve(false);
  // Deneme anı istekten önce yazılır (aynı anda gelen ikinci ekran ikinci istek açmaz); başka günün değeri atılır
  setSyncState('lafmaliyet.devir', { ...(prev?.date === day.date ? prev : { okAt: null }), date: day.date, attemptAt: now, sube } satisfies DevirState);
  devirRunning = pullDevir(day.date, sube)
    .catch((e) => console.warn('[lafmaliyet] devir alınamadı:', e instanceof Error ? e.message : e))
    .then(() => true)
    .finally(() => {
      devirRunning = null;
    });
  return devirRunning;
}

/**
 * Devir okuması kasanın şubesiyle (`?sube=`, imzaya girer; bugünkü panel görmezden gelir). Yanıt başka şubeninse (çok şubeli
 * panel `sube`'yi geri söyler) ya da istek sürerken kasanın şubesi değiştiyse değer alınmaz, önceki kalır
 */
async function pullDevir(date: string, sube: string) {
  const state = () => getSyncState<DevirState>('lafmaliyet.devir')!;
  // Şube istek sürerken değiştiyse (devir durumu silindi ya da yeni şubenin) hiçbir şey yazılmaz
  const mine = () => {
    const now = getSyncState<DevirState>('lafmaliyet.devir');
    return !!now && now.sube === sube && kasaSubesi() === sube;
  };
  const fail = (message: string) => mine() && setSyncState('lafmaliyet.devir', { ...state(), lastError: message } satisfies DevirState);
  let res: { status: number; json: unknown };
  try {
    const url = new URL('/api/panel/pos/devir', env.lafmaliyetUrl);
    url.searchParams.set('date', date);
    url.searchParams.set('sube', sube);
    res = await signedFetch(env.lafmaliyetToken, 'GET', url);
  } catch (e) {
    return fail(`Devir alınamadı: ${networkErrorText(e, PANEL_DENEYIN)}`);
  }
  if (isWrongBranch(res.status, res.json)) return fail(`Devir alınamadı: ${wrongBranchText(res.json, sube)}`);
  if (res.status !== 200) return fail(`Devir alınamadı (${lazyErrorText(res.status, res.json)})`);
  const parsed = devirBody.safeParse(res.json);
  if (!parsed.success || parsed.data.date !== date) return fail("Devir okunamadı: Asil yönetim panelinin yanıtı beklenen biçimde değil; önceki değer kaldı");
  if (parsed.data.sube !== undefined && parsed.data.sube !== sube) return fail(`Devir alınmadı: Asil yönetim paneli "${parsed.data.sube}" şubesinin devrini gönderdi, bu kasa "${sube}"; önceki değer kaldı`);
  if (!mine()) return;
  const value = parsed.data.nextOpening ? { amount: kurusOf(parsed.data.nextOpening.amount), source: parsed.data.nextOpening.source } : null;
  const before = state();
  setSyncState('lafmaliyet.devir', { ...before, okAt: Date.now(), nextOpening: value, lastError: null } satisfies DevirState);
  if (before.okAt == null || JSON.stringify(before.nextOpening ?? null) !== JSON.stringify(value)) bus.publish({ topic: 'cash', kind: 'devir' });
}

/** lafmaliyet'in personelin seçebildiği gider kategorisi (§4.7) */
export interface ExpenseCategory {
  id: number;
  name: string;
  section: string | null;
}

interface CategoriesState {
  /** Son başarılı çekim; hiç çekilmediyse null */
  at: number | null;
  /** Son deneme (5 dakika bütçesi) */
  attemptAt: number;
  items: ExpenseCategory[];
  lastError?: string | null;
  lastErrorAt?: number | null;
}

/** `GET /api/panel/pos/gider-kategorileri` gövdesi (§4.7); bozuksa son liste kalır */
const categoriesBody = z.object({
  version: z.literal(1),
  items: z.array(z.object({ id: z.number().int().positive(), name: z.string().trim().min(1).max(120), section: z.string().max(40).nullish() })).max(500),
});

const categoriesState = () => getSyncState<CategoriesState>('lafmaliyet.expenseCategories');

/**
 * Son çekilen harcama kategorileri (internet yokken ya da bağlantı sonradan kaldırılsa da son liste); hiç çekilmediyse
 * boş: harcama kategorisiz kaydedilir
 */
export function expenseCategories(): ExpenseCategory[] {
  return categoriesState()?.items ?? [];
}

let categoriesRunning: Promise<boolean> | null = null;

/**
 * Harcama kategorilerini tembel çeker (harcama penceresi açılınca, gün açıkken; Kasa'nın uç kapısı): yalnız bağlantı
 * tanımlıyken ve son denemeden 5 dakika geçtiyse. İnternet yokken ya da yanıt bozukken son liste kalır, hata saklanır.
 * İstek gittiyse true
 */
export function categoriesIfStale(now = Date.now()): Promise<boolean> {
  if (!configured() || categoriesRunning) return Promise.resolve(false);
  const prev = categoriesState();
  if (prev && now - prev.attemptAt < LADMIN_LAZY_MIN_MS) return Promise.resolve(false);
  setSyncState('lafmaliyet.expenseCategories', { at: prev?.at ?? null, items: prev?.items ?? [], lastError: prev?.lastError ?? null, lastErrorAt: prev?.lastErrorAt ?? null, attemptAt: now } satisfies CategoriesState);
  categoriesRunning = pullExpenseCategories()
    .catch((e) => console.warn('[lafmaliyet] gider kategorileri alınamadı:', e instanceof Error ? e.message : e))
    .then(() => true)
    .finally(() => {
      categoriesRunning = null;
    });
  return categoriesRunning;
}

async function pullExpenseCategories() {
  const fail = (message: string) => setSyncState('lafmaliyet.expenseCategories', { ...categoriesState()!, lastError: message, lastErrorAt: Date.now() } satisfies CategoriesState);
  let res: { status: number; json: unknown };
  try {
    res = await signedFetch(env.lafmaliyetToken, 'GET', subeli('/api/panel/pos/gider-kategorileri'));
  } catch (e) {
    return fail(`Gider kategorileri alınamadı: ${networkErrorText(e, PANEL_DENEYIN)}`);
  }
  if (res.status !== 200) return fail(`Gider kategorileri alınamadı (${lazyErrorText(res.status, res.json)})`);
  const parsed = categoriesBody.safeParse(res.json);
  if (!parsed.success) return fail("Gider kategorileri okunamadı: Asil yönetim panelinin yanıtı beklenen biçimde değil; son liste kaldı");
  const items = parsed.data.items.map((i) => ({ id: i.id, name: i.name, section: i.section ?? null }));
  const before = categoriesState()!;
  setSyncState('lafmaliyet.expenseCategories', { ...before, at: Date.now(), items, lastError: null, lastErrorAt: null } satisfies CategoriesState);
  if (JSON.stringify(before.items) !== JSON.stringify(items)) bus.publish({ topic: 'cash', kind: 'expense-categories' });
}

/**
 * Entegrasyon ve Genel bakış durumu. Maliyetin tarihi ve hatası yalnız maliyet yetkisine (`withCost`): personel
 * maliyetin varlığını da görmez (Raporlar ve patron paneliyle aynı kapı). Yanıttaki devir yalnız kasa rakamlarını
 * görene (`withCash`)
 */
export function lafmaliyetStatus(withCost = false, withCash = false, withStaff = false) {
  const pending = db
    .select({ id: schema.outbox.id, lastError: schema.outbox.lastError, attempts: schema.outbox.attempts, dedupeKey: schema.outbox.dedupeKey, response: schema.outbox.response })
    .from(schema.outbox)
    .where(and(eq(schema.outbox.target, 'lafmaliyet'), isNull(schema.outbox.sentAt)))
    .all();
  // Para birimi yüzünden bekleyen günler (KP-8) hata değil, "bekliyor": ayrı sayılır ve nedeniyle. Türkiye'nin kasasında
  // böyle kayıt yok, alanlar hiç gitmez (yanıt bugünkü gibi)
  const waiting = pending.filter((p) => currencyWaiting(p.response));
  const others = pending.filter((p) => !currencyWaiting(p.response));
  const push = getSyncState<PushState>('lafmaliyet.push');
  const costs = maliyetDurumu();
  const range = backfillDefaults();
  return {
    configured: configured(),
    url: env.lafmaliyetUrl || null,
    /** Kasanın şubesi; null: şube seçilmedi, gün sonu giden kutusunda bekler (ekran `SUBE_YOK_METNI`'ni gösterir) */
    branch: kasaSubesi(),
    training: trainingMode(),
    pending: pending.length,
    /** Denenip gidemeyenler (hata ya da kalıcı ret); yeni kuyruğa girip sırasını bekleyen gün hata değildir */
    failing: others.filter((p) => p.attempts > 0 || p.lastError).length,
    pendingDays: pending.map((p) => p.dedupeKey),
    lastError: others.find((p) => p.lastError)?.lastError ?? null,
    ...(waiting.length ? { waiting: waiting.length, waitingDays: waiting.map((p) => p.dedupeKey), waitingReason: waiting.find((p) => p.lastError)?.lastError ?? null } : {}),
    push: push ? { lastRunAt: push.lastRunAt, lastSuccessAt: push.lastSuccessAt, sent: push.sent, failed: push.failed } : null,
    answer: answerFor(push?.lastAnswer ?? null, withCash, withStaff),
    ...(withStaff ? { staffIssues: staffIssuesOf(push?.lastAnswer ?? null) } : {}),
    backfill: { ...range, unsent: range.from && range.from <= range.to ? unsentClosedDays(range.from, range.to).length : null },
    ...(withCost ? { costsAt: costs?.at || null, costsError: costs?.lastError ? { message: costs.lastError, at: costs.lastErrorAt ?? null } : null } : {}),
  };
}
