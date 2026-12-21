/**
 * Gün sonunun WhatsApp metni, Asil yönetim panelinin Kasa raporu metniyle aynı biçim (TUT-1 PR-3; sahip, 3 Ara 2026:
 * "Marina'daki kasadan gönderilen WhatsApp raporu ve genel rapor Tuzla ile aynı olsun, hatta her yerde aynı olsun").
 * Kasadaki "WhatsApp için kopyala" bunu yazar; panelin "WhatsApp ile gönder"i ve Günden güne bağlantısı aynı biçimi
 * panelde kurar (lafmaliyet src/lib/cash-report.ts `whatsappText`, kör olmayan okur). Bu dosya o işlevin kasaya alınmış
 * kopyasıdır: başlık, bölüm adları, sıra ve satırlar bayt bayt aynı; panelin altın dosyası
 * (lafmaliyet tests/fixtures/whatsapp-metni.golden.json) tests/fixtures/whatsapp-metni.golden.json'da durur ve
 * tests/kasa-raporu-metni.test.ts aynı girdiyle aynı metni bekler. Panelde biçim değişirse bu dosya ve altın kopya
 * birlikte güncellenir.
 *
 * Kasaya alınmayanlar: yöneticinin e-posta metni (`"admin"`) ve kör metin (kasada rakam görmeyen kullanıcıya gün
 * ayrıntısı hiç gelmez; metni yalnız rakam gören kopyalar). Tutarlar TL (panelin birimi), kuruş değil.
 *
 * Saf işlev: tarayıcıda ve sunucuda aynı çalışır, saat dilimine ve ayara bakmaz. Şubeye göre koşul yok (Tuzla ve
 * Marina aynı kuraldan geçer; farkı yalnız şubenin adı ve cihazın rakamları yapar).
 *
 * İngilizce (M-K2): fişinin dili İngilizce olan şubede (Kenya mağazası) aynı bloklar ve sıra sözlükten İngilizce yazılır
 * (`dil`, shared/dil `whatsapp.*`), ödeme satırları Z alanıyla ("Diğer") değil türün kendi adıyla (`meta.odemeler`: M-Pesa,
 * Card). Türkçesi sözlükte bugünkü metnin harfi harfine aynısıdır, altın dosya onu sabitler. Yalnız panelin doldurduğu
 * alanlar (fotoğraf, panelde değişen satırlar, eski kasa) sözlüğe girmedi: kasa onları hiç yazmaz.
 */

// Göreli yol `.js` uzantılı (shared/kontrol.ts'in notu: tarayıcıda ve Node ESM'de aynı)
import { cevir, type Degerler, type Dil, type DilAnahtari } from './dil/index.js';
import { paraAyari, VARSAYILAN_PARA } from './money.js';
import { recipientShown } from './teslim.js';

// ─── Biçim (lafmaliyet src/lib/format.ts, src/lib/reminders.ts) ──────────────

const NBSP = ' ';
const formats = new Map<string, Intl.NumberFormat>();
function num(v: number, digits: number): string {
  const key = String(digits);
  let f = formats.get(key);
  if (!f) {
    f = new Intl.NumberFormat('tr-TR', { minimumFractionDigits: digits, maximumFractionDigits: digits });
    formats.set(key, f);
  }
  const r = Object.is(Math.round(v * 10 ** digits) / 10 ** digits, -0) ? 0 : v;
  return f.format(r);
}

/**
 * Panelin tutar biçimi: küsuratlıysa iki ondalık ("12.500,50 ₺"), değilse tam ("12.500 ₺"); ₺ önünde bölünmez boşluk.
 * Türk lirası dışındaki şube profilinde (KP-5b) kasanın para biçimiyle ("KES 5,260"): panelin bu metni o para birimi
 * için henüz yazmadığından kasa kendi biçimini kullanır; Türk lirasında panelin biçimi bayt bayt aynı
 */
export function money(v: number | null | undefined): string {
  if (v === null || v === undefined || !Number.isFinite(v)) return '–';
  const para = paraAyari();
  if (para.paraBirimi !== VARSAYILAN_PARA.paraBirimi) return para.tl(Math.round(v * 100));
  return `${num(v, Number.isInteger(Math.round(v * 100) / 100) ? 0 : 2)}${NBSP}₺`;
}

const MONTHS_TR = ['Ocak', 'Şubat', 'Mart', 'Nisan', 'Mayıs', 'Haziran', 'Temmuz', 'Ağustos', 'Eylül', 'Ekim', 'Kasım', 'Aralık'];
const WEEKDAYS_TR = ['Pazar', 'Pazartesi', 'Salı', 'Çarşamba', 'Perşembe', 'Cuma', 'Cumartesi'];

/** "2026-11-27" → "27 Kasım Cuma" */
export function longDateTR(date: string): string {
  const [y, m, d] = date.split('-').map(Number);
  return `${d} ${MONTHS_TR[m - 1]} ${WEEKDAYS_TR[new Date(Date.UTC(y, m - 1, d)).getUTCDay()]}`;
}

/** "2026-11-26" → "26 Kasım" (bölünmez boşlukla) */
export function dayMonthTR(date: string): string {
  return `${Number(date.slice(8, 10))}${NBSP}${MONTHS_TR[Number(date.slice(5, 7)) - 1]}`;
}

const MONTHS_EN = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const WEEKDAYS_EN = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

/** Başlığın tarihi: "27 Kasım Cuma"; İngilizcede "Friday 27 November" (Intl'siz: virgülü ICU sürümüne bağlı kalmasın) */
function uzunGun(date: string, dil: Dil): string {
  if (dil === 'tr') return longDateTR(date);
  const [y, m, d] = date.split('-').map(Number);
  return `${WEEKDAYS_EN[new Date(Date.UTC(y, m - 1, d)).getUTCDay()]} ${d} ${MONTHS_EN[m - 1]}`;
}
/** Satır içindeki gün: "26 Kasım"; İngilizcede "26 November" (bölünmez boşlukla) */
const gunAy = (date: string, dil: Dil) => (dil === 'tr' ? dayMonthTR(date) : `${Number(date.slice(8, 10))}${NBSP}${MONTHS_EN[Number(date.slice(5, 7)) - 1]}`);

/** Metnin dilindeki sözlük (`whatsapp.*`) */
type Soz = (k: DilAnahtari, v?: Degerler) => string;
const sozOf =
  (dil: Dil): Soz =>
  (k, v) =>
    cevir(dil, k, v);

const r2 = (v: number) => Math.round(v * 100) / 100;
const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);

// ─── Girdi (panelin CashReportFields ve CashReportExtras'ının kasada dolanları) ─

export interface KasaRaporuAlanlari {
  /** İş günü (YYYY-MM-DD) */
  date: string;
  zNo: string | null;
  receipts: number | null;
  zTotal: number;
  cash: number;
  card: number;
  mealCard: number;
  online: number;
  other: number;
  openingCash: number;
  cashIn: number;
  cashOut: number;
  cashOutNote: string | null;
  countedCash: number;
  handedOver: number;
  handedToName?: string | null;
  /** Banka gün sonunun toplamı (Pavo); yoksa null */
  bankPos: number | null;
  /** Ödenmez / ikram (ciro dışı); yoksa null */
  offRevenue: number | null;
  discounts?: number | null;
  note: string | null;
  okcZNo?: string | null;
  okcTotal?: number | null;
  okcCash?: number | null;
  okcCard?: number | null;
}

export type KasaAdi = 'Eski kasa' | 'AsilPOS';

export interface KasaDisiOdeme {
  card: number;
  cash: number;
  okcCard?: number | null;
}

export interface KasadanCikan {
  kind: 'harcama' | 'teslim';
  amount: number;
  /** Alışverişte yer, teslimde kime */
  store: string | null;
  description: string | null;
  photo: boolean;
}

/** Açılışın önceki raporun devriyle (ya da ertesi günün açılışının bu devirle) tutmaması */
export interface DevirDenetimi {
  date: string;
  prevDate: string;
  carry: number;
  opening: number;
  diff: number;
}

export interface FotografFarki {
  field: string;
  label: string;
  photo: number | string;
}

export interface AsilposFarki {
  field: string;
  label: string;
  saved: number | string;
  asilpos: number | string;
}

export interface AlanDegisimi {
  key: string;
  label: string;
  from: string;
  to: string;
}

export interface KasaRaporuMeta {
  /** Başlıktaki işletme adı ("L'Affogato") */
  isletme: string;
  /** Raporu yazan (kasada günü kapatan) */
  by: string;
  countedBy?: string | null;
  revision?: number;
  /** Numaranın yanındaki şube ("Marina"); şubesiz kasada boş */
  branchName?: string | null;
  waste?: { zayi: string | null; ikram: string | null } | null;
  photos?: { z: boolean; okc: boolean; pos: boolean } | null;
  photoDiffs?: FotografFarki[] | null;
  cashOuts?: KasadanCikan[] | null;
  kasa?: KasaAdi;
  asilposDiffs?: AsilposFarki[] | null;
  cardExtra?: number | null;
  offDevice?: KasaDisiOdeme | null;
  carry?: DevirDenetimi | null;
  next?: DevirDenetimi | null;
  changes?: AlanDegisimi[] | null;
  /**
   * Kasa sayılmadı (yalnız kasada: föyü girilmemiş gün). Panel sayımsız günün raporunu yazmaz; kasanın metni sayılan,
   * fark ve devir yerine "Sayılan: sayılmadı" yazar
   */
  sayimYok?: boolean;
  /**
   * Şirket kartıyla ödenen harcamalar (kasa, 6 Aralık 2026): kasadan çıkmadıkları için nakit hesabına girmez, metinde
   * Kasa bloğundan sonra ayrı yazılır. Yoksa (ya da eski paket) blok yok
   */
  companyCard?: { amount: number; description: string | null }[] | null;
  /**
   * Önceki gün iadeleri (KP-17a; mağaza kasası): Z bloğundan sonra ayrı blok (belge sayısı, toplam, yol başına, KDV oran ve
   * kodu başına, net ciro). Nakdi Kasa bloğunda "Gün içinde çıkan"ın satırıdır. Yoksa (Türkiye, iadesiz gün) blok yok
   */
  iadeler?: IadeBlogu | null;
  /**
   * Ödeme türleri kendi adıyla (Z'nin dökümünden, ana birimde): Z bloğunda "Diğer" yerine "M-Pesa" yazılır. Yalnız
   * İngilizce metinde verilir ve toplamı Z alanlarınınkiyle tutuyorsa kullanılır; yoksa panelin satırları (Türkçe metin)
   */
  odemeler?: { ad: string; tutar: number }[] | null;
}

/** Gün sonu paketinin `iadeler` bloğunun metnin okuduğu kısmı (tutarlar ana birimde, pozitif) */
export interface IadeBlogu {
  count?: number;
  total?: number;
  cash: number;
  payments?: { name: string; count?: number; amount: number }[];
  vat?: { rate: number; code?: string; base: number; vat: number }[];
}

// ─── Hesap (lafmaliyet src/lib/cash-report.ts computeCash, src/lib/cash-revenue.ts dayRevenue) ─

const CASH_TOLERANCE = 1;

type HesapGirdisi = KasaRaporuAlanlari & { cardExtra?: number | null; offDevice?: KasaDisiOdeme | null; cardBank?: boolean };

function okcFromDevice(okcCard: number | null | undefined, offDevice: { okcCard?: number | null } | null | undefined): boolean {
  const device = offDevice?.okcCard;
  return isNum(okcCard) && isNum(device) && Math.abs(Math.round((okcCard - device) * 100) / 100) < 0.005;
}

function dayRevenue(zTotal: number, offRevenue: number | null, payments: number): { revenue: number; offInZTotal: number } {
  const off = offRevenue === null ? 0 : Math.max(0, offRevenue);
  const none = { revenue: r2(zTotal), offInZTotal: 0 };
  const fits = (target: number) => Math.abs(r2(payments - target)) < CASH_TOLERANCE;
  if (off < CASH_TOLERANCE) return none;
  if (fits(zTotal) || !fits(zTotal - off)) return none;
  return { revenue: r2(zTotal - off), offInZTotal: r2(off) };
}

function computeCash(f: HesapGirdisi) {
  const paymentsTotal = r2(f.cash + f.card + f.mealCard + f.online + f.other);
  const { revenue, offInZTotal } = dayRevenue(f.zTotal, f.offRevenue ?? null, paymentsTotal);
  const expectedCash = r2(f.openingCash + f.cash + (f.cashIn ?? 0) - f.cashOut);
  const cashDiff = r2(f.countedCash - expectedCash);
  const okcCard = f.okcCard ?? null;
  const bankPos = f.bankPos ?? null;
  const useBank = f.cardBank ? bankPos !== null : okcCard === null && bankPos !== null;
  const cardRef = useBank ? bankPos : okcCard;
  const extra = useBank || !(f.cardBank && okcFromDevice(okcCard, f.offDevice)) ? (f.cardExtra ?? 0) : 0;
  const kind = Math.abs(cashDiff) < CASH_TOLERANCE ? ('even' as const) : cashDiff < 0 ? ('short' as const) : ('over' as const);
  return {
    paymentsTotal,
    paymentsDiff: r2(paymentsTotal - revenue),
    revenue,
    offInZTotal,
    expectedCash,
    cashDiff,
    kind,
    carryOver: r2(f.countedCash - f.handedOver),
    cardDiff: cardRef === null ? null : r2(cardRef - (f.card - (f.offDevice?.card ?? 0)) - extra),
  };
}

function withCardExtra(f: KasaRaporuAlanlari, cardExtra: number | null | undefined, offDevice: KasaDisiOdeme | null | undefined, kasa: KasaAdi | undefined): HesapGirdisi {
  const extra = cardExtra && cardExtra > 0 ? { cardExtra } : null;
  const off = offDevice && (offDevice.card > 0 || offDevice.cash > 0 || offDevice.okcCard != null) ? { offDevice } : null;
  const bank = kasa === 'AsilPOS' ? { cardBank: true } : null;
  return extra || off || bank ? { ...f, ...extra, ...off, ...bank } : f;
}

// ─── Satırlar ────────────────────────────────────────────────────────────────

/** Cümle ortasında kasa adı: "Eski kasa" → "eski kasa"; AsilPOS aynen */
const kasaIc = (kasa: string) => (kasa === 'Eski kasa' ? 'eski kasa' : kasa);
/** Kasa adı ayrılma ekiyle: "eski kasadan", "AsilPOS'tan" */
const kasaTan = (kasa: string) => (kasa === 'Eski kasa' ? 'eski kasadan' : `${kasa}'tan`);

const PAYMENTS: { key: 'cash' | 'card' | 'mealCard' | 'online' | 'other'; ad: DilAnahtari }[] = [
  { key: 'cash', ad: 'whatsapp.odeme.nakit' },
  { key: 'card', ad: 'whatsapp.odeme.kart' },
  { key: 'mealCard', ad: 'whatsapp.odeme.yemek' },
  { key: 'online', ad: 'whatsapp.odeme.online' },
  { key: 'other', ad: 'whatsapp.odeme.diger' },
];

/** Z bloğunun ödeme satırları: Z alanları (nakit ve kart hep, ötekiler tutarı varsa) ya da türlerin kendi adı (`odemeler`) */
function odemeSatirlari(f: KasaRaporuAlanlari, odemeler: KasaRaporuMeta['odemeler'], toplam: number, t: Soz): string[] {
  const satir = (ad: string, tutar: number) => `• ${ad}: ${money(tutar)}`;
  if (odemeler?.length) {
    // Online (sitede ödenen) türlerin dökümünde olmayabilir: tutmayan pay kendi satırıyla; yine tutmuyorsa Z alanları
    const online = r2(toplam - odemeler.reduce((a, o) => a + o.tutar, 0));
    if (Math.abs(online) < 0.005 || Math.abs(r2(online - f.online)) < 0.005)
      return [...odemeler.filter((o) => o.tutar !== 0).map((o) => satir(o.ad, o.tutar)), ...(Math.abs(online) < 0.005 ? [] : [satir(t('whatsapp.odeme.online'), online)])];
  }
  return PAYMENTS.filter((p) => p.key === 'cash' || p.key === 'card' || f[p.key] !== 0).map((p) => satir(t(p.ad), f[p.key]));
}

/** Raporun numarası: iş gününden, "KR-20261127" (panelle aynı; iki şubenin aynı günü aynı numara, yanında şube) */
export function reportNo(date: string): string {
  return `KR-${date.replaceAll('-', '')}`;
}

const zSectionTitle = (kasa: KasaAdi | undefined, t: Soz) => (kasa === 'AsilPOS' ? t('whatsapp.z') : 'Eski kasa Z raporu');
/** Yazarkasa bölümü: AsilPOS gününde "Yazarkasa Z raporu" (Marina'da Pavo, Tuzla'da Beko; ikisi de yazarkasa) */
const okcSectionTitle = (kasa: KasaAdi | undefined, t: Soz) => (kasa === 'AsilPOS' ? t('whatsapp.yazarkasa') : 'Banka POS Z raporu');

function photosLine(p: KasaRaporuMeta['photos'], kasa: KasaAdi | undefined): string | null {
  if (!p) return null;
  const asilpos = kasa === 'AsilPOS';
  const names = [p.z ? (asilpos ? 'gün sonu' : 'Eski kasa Z') : null, p.okc ? (asilpos ? 'yazarkasa Z' : 'banka POS Z') : null, p.pos ? 'banka fişi' : null].filter(
    (n): n is string => n !== null,
  );
  if (!names.length) return null;
  const list = names.length === 1 ? names[0] : `${names.slice(0, -1).join(', ')} ve ${names[names.length - 1]}`;
  return `📷 ${list} fotoğrafı panelde`;
}

const cut = (s: string, n: number) => (s.length > n ? `${s.slice(0, n - 1).trimEnd()}…` : s);
const CASH_OUT_LINES_SHOWN = 6;

function cashOutShortLine(l: KasadanCikan, t: Soz): string {
  if (l.kind === 'teslim') return `${t('whatsapp.teslim')}${l.store ? ` (${l.store})` : ''} ${money(l.amount)}`;
  const head = l.store ?? (l.description ? cut(l.description, 40) : t('whatsapp.harcama'));
  const tail = l.store && l.description ? ` (${cut(l.description, 30)})` : '';
  return `${head}${tail} ${money(l.amount)}`;
}

function cashOutLines(lines: KasaRaporuMeta['cashOuts'], t: Soz): string[] {
  if (!lines?.length) return [];
  const shown = lines.slice(0, CASH_OUT_LINES_SHOWN).map((l) => `${cashOutShortLine(l, t)}${l.photo ? ' 📷' : ''}`);
  return lines.length > CASH_OUT_LINES_SHOWN ? [...shown, t('whatsapp.kalemDaha', { sayi: lines.length - CASH_OUT_LINES_SHOWN })] : shown;
}

/** Şirket kartıyla ödenen harcamaların bloğu: toplam ve satırlar (kasa satırlarıyla aynı sınır); yoksa boş */
function companyCardBlock(lines: KasaRaporuMeta['companyCard'], t: Soz): string[] {
  if (!lines?.length) return [];
  const total = r2(lines.reduce((a, l) => a + l.amount, 0));
  const rows = cashOutLines(lines.map((l) => ({ kind: 'harcama' as const, amount: l.amount, store: null, description: l.description, photo: false })), t);
  return [`*${t('whatsapp.sirketKarti')}*`, t('whatsapp.sirketKartiToplam', { tutar: money(total) }), ...rows.map((l) => `  · ${l}`)];
}

const carryDiffText = (diff: number, t: Soz) => t(diff < 0 ? 'whatsapp.az' : 'whatsapp.fazla', { tutar: money(Math.abs(diff)) });
const carryWarning = (c: DevirDenetimi, t: Soz, dil: Dil) => t('whatsapp.oncekiDevir', { devir: money(c.carry), gun: gunAy(c.prevDate, dil), fark: carryDiffText(c.diff, t) });
const nextWarning = (c: DevirDenetimi, t: Soz, dil: Dil) => t('whatsapp.ertesiAcilis', { gun: gunAy(c.date, dil), tutar: money(c.opening) });
const byLine = (by: string, countedBy?: string | null) => (countedBy && countedBy !== by ? `${by} · sayan ${countedBy}` : by);

/** Fotoğraf farkında değeri yazılan yazarkasa alanları; ötekiler yalnız adıyla */
const OKC_STAFF_DIFF_VALUES = ['okcZNo', 'okcCash', 'okcCard'];
const ZNO_FIELDS = ['zNo', 'okcZNo'];
const COUNT_FIELDS = ['receipts', 'okcReceipts'];

function diffLine(d: FotografFarki): string {
  if (!d.field.startsWith('okc') || OKC_STAFF_DIFF_VALUES.includes(d.field)) {
    const shown = ZNO_FIELDS.includes(d.field) || COUNT_FIELDS.includes(d.field) ? String(d.photo) : money(Number(d.photo));
    return `${d.label} (fotoğrafta ${shown})`;
  }
  return d.label.startsWith('Yazarkasa') ? d.label : `${d.label} (banka POS Z)`;
}

const asilposShown = (d: AsilposFarki, x: number | string) => (d.field === 'zNo' || d.field === 'receipts' ? String(x) : money(Number(x)));
function asilposDiffsLine(diffs: readonly AsilposFarki[]): string | null {
  return diffs.length ? `AsilPOS'tan farklı yazılan: ${diffs.map((d) => `${d.label} ${asilposShown(d, d.saved)} (AsilPOS'ta ${asilposShown(d, d.asilpos)})`).join('; ')}` : null;
}

/** "Değişen" satırında değeri yazılmayan alanlar: metinler, KDV dökümü ve bloğa girmeyen yazarkasa rakamları */
const QUIET_FIELDS = ['cashOutNote', 'note', 'okcVat'];
const OKC_STAFF_CHANGE_NAME_ONLY = ['okcTotal', 'okcVatTotal', 'okcVat', 'okcReceipts', 'okcMealCard', 'okcOther'];
function changesLine(changes: AlanDegisimi[]): string {
  return changes.map((c) => (OKC_STAFF_CHANGE_NAME_ONLY.includes(c.key) || QUIET_FIELDS.includes(c.key) ? `${c.label} değişti` : `${c.label} ${c.from} → ${c.to}`)).join('; ');
}

function cardExtraSuffix(extra: number | null | undefined, offDeviceCard: number | null | undefined, t: Soz): string {
  const tips = extra && extra > 0 ? extra : 0;
  const off = offDeviceCard && offDeviceCard > 0 ? offDeviceCard : 0;
  if (!tips && !off) return '';
  return ` ${t(tips && off ? 'whatsapp.dusuldu.ikisi' : tips ? 'whatsapp.dusuldu.bahsis' : 'whatsapp.dusuldu.kart')}`;
}

const moreLess = (d: number, t: Soz) => t(d > 0 ? 'whatsapp.fazla' : 'whatsapp.az', { tutar: money(Math.abs(d)) });

/** Kart ya da yazarkasa bloğu (panelin okcTextBlock'u, WhatsApp okuru): Z no, nakit, kredi kartı, kart satırı, banka gün sonu */
function okcTextBlock(f: HesapGirdisi, kasa: KasaAdi | undefined, t: Soz, dil: Dil): string[] {
  const k = kasa ?? 'Eski kasa';
  const kasadan = dil === 'tr' ? kasaTan(k) : k;
  const c = computeCash(f);
  const same = (d: number) => Math.abs(d) < CASH_TOLERANCE;
  const extra = cardExtraSuffix(f.cardExtra, f.offDevice?.card, t);
  if (!(isNum(f.okcTotal) || isNum(f.okcCard))) {
    if (c.cardDiff === null) return [];
    return [`*${t('whatsapp.kart')}*`, `${t('whatsapp.bankaPos', { tutar: money(f.bankPos) })} ${same(c.cardDiff) ? `✅ ${t('whatsapp.ayni', { kasa: kasaIc(k) })}` : `⚠️ ${t('whatsapp.kasadan', { kasa: kasadan, fark: moreLess(c.cardDiff, t) })}`}${extra}`];
  }
  const out = [`*${okcSectionTitle(kasa, t)}*`];
  if (f.okcZNo) out.push(t('whatsapp.zNo', { no: f.okcZNo }));
  if (f.okcCash != null) out.push(`• ${t('whatsapp.odeme.nakit')}: ${money(f.okcCash)}`);
  if (f.okcCard != null) out.push(`• ${t('whatsapp.krediKarti')}: ${money(f.okcCard)}`);
  if (c.cardDiff !== null) {
    const useBank = f.cardBank ? f.bankPos !== null : (f.okcCard ?? null) === null && f.bankPos !== null;
    out.push(`${same(c.cardDiff) ? `✅ ${t('whatsapp.kart')} ${t('whatsapp.ayni', { kasa: kasaIc(k) })}` : `⚠️ ${t(useBank ? 'whatsapp.bankaGunSonu' : 'whatsapp.yazarkasaKarti')} ${t('whatsapp.kasadan', { kasa: kasadan, fark: moreLess(c.cardDiff, t) })}`}${extra}`);
  }
  if (f.bankPos !== null) out.push(`${t('whatsapp.bankaGunSonu')}: ${money(f.bankPos)}`);
  return out;
}

/**
 * Önceki gün iadeleri bloğu (KP-17a): ciroya girmez, ayrı yazılır. Belge sayısı ve toplam, ödeme yolu başına, KDV oran (ve
 * vergi kodu) başına matrah ve KDV, net ciro (Z toplamı − iade). Blok yoksa boş: Türkiye'nin metni aynı
 */
function iadeBlock(b: KasaRaporuMeta['iadeler'], zTotal: number, t: Soz): string[] {
  if (!b?.count || !b.total) return [];
  const out = [`*${t('whatsapp.iade')}*`, t('whatsapp.iadeBelgesi', { sayi: b.count, tutar: money(b.total) })];
  for (const p of b.payments ?? []) out.push(`• ${p.name}: ${money(p.amount)}`);
  for (const v of b.vat ?? []) out.push(`• ${t('whatsapp.kdv', { kod: v.code ? `${v.code} ` : '', oran: v.rate, matrah: money(v.base), kdv: money(v.vat) })}`);
  out.push(t('whatsapp.netCiro', { tutar: money(r2(zTotal - b.total)) }));
  return out;
}

/** Teslimin satırı: "4.321 ₺ · Kime: Ali" */
const handedOverLine = (amount: number, to: string | null, t: Soz) => `${money(amount)}${to ? ` · ${t('whatsapp.kime', { ad: to })}` : ''}`;

/**
 * WhatsApp'a yapıştırılacak gün sonu kasa raporu (WhatsApp *kalın* yazar): panelin `whatsappText`'i (kör olmayan okur)
 * ile aynı bloklar ve satırlar. `dil`: şubenin fiş dili (Kenya mağazasında İngilizce); verilmezse Türkçe
 */
export function kasaRaporuMetni(rapor: KasaRaporuAlanlari, meta: KasaRaporuMeta, dil: Dil = 'tr'): string {
  const t = sozOf(dil);
  const f = withCardExtra(rapor, meta.cardExtra, meta.offDevice, meta.kasa);
  const c = computeCash(f);
  const head = [
    `*${meta.isletme} · ${t('whatsapp.baslik')} ${reportNo(f.date)}${meta.branchName ? ` · ${meta.branchName}` : ''}*${meta.revision && meta.revision > 1 ? ' (güncellendi)' : ''}`,
    `${uzunGun(f.date, dil)} · ${byLine(meta.by, meta.countedBy)}`,
  ];
  const zMeta = [f.zNo ? t('whatsapp.zNo', { no: f.zNo }) : null, f.receipts ? t('whatsapp.fis', { sayi: f.receipts }) : null].filter(Boolean).join(' · ');
  if (zMeta) head.push(zMeta);
  const photos = photosLine(meta.photos, meta.kasa);
  if (photos) head.push(photos);
  if (meta.photoDiffs?.length) head.push(`⚠️ Fotoğraftan farklı yazılan: ${meta.photoDiffs.map(diffLine).join('; ')}`);
  const asilposLine = asilposDiffsLine(meta.asilposDiffs ?? []);
  if (asilposLine) head.push(`⚠️ ${asilposLine}`);
  if (meta.revision && meta.revision > 1 && meta.changes?.length) head.push(`*Değişen:* ${changesLine(meta.changes)}`);
  const outs = cashOutLines(meta.cashOuts, t);
  const z = [`*${zSectionTitle(meta.kasa, t)}*`, t('whatsapp.toplamSatis', { tutar: money(f.zTotal) }), ...odemeSatirlari(f, meta.odemeler, c.paymentsTotal, t)];
  if (f.discounts) z.push(`• ${t('whatsapp.indirim')}: ${money(f.discounts)}`);
  if (f.offRevenue) z.push(`• ${t('whatsapp.ciroDisi')}: ${money(f.offRevenue)}`);
  if (c.offInZTotal) z.push(t('whatsapp.ciro', { tutar: money(c.revenue) }));
  if (Math.abs(c.paymentsDiff) >= CASH_TOLERANCE)
    z.push(`⚠️ ${t(c.offInZTotal ? 'whatsapp.odemeFarki.ciro' : 'whatsapp.odemeFarki.z', { toplam: money(c.paymentsTotal), fark: moreLess(c.paymentsDiff, t) })}`);
  const mark = c.kind === 'short' ? '🔴' : c.kind === 'over' ? '🟠' : '✅';
  const diffText = t(c.kind === 'short' ? 'whatsapp.kasaEksik' : 'whatsapp.kasaFazla', { tutar: money(Math.abs(c.cashDiff)) });
  const devir = t('whatsapp.devir', { tutar: money(c.carryOver) });
  const kasa = [
    `*${t('whatsapp.kasa')}*`,
    t('whatsapp.acilis', { tutar: money(f.openingCash) }),
    ...(meta.carry ? [`⚠️ ${carryWarning(meta.carry, t, dil)}`] : []),
    `+ ${t('whatsapp.nakitSatis', { tutar: money(f.cash) })}`,
    ...(f.cashIn ? [`+ ${t('whatsapp.giren', { tutar: money(f.cashIn) })}`] : []),
    ...(f.cashOut || outs.length ? [`− ${t('whatsapp.cikan', { tutar: money(f.cashOut) })}${f.cashOutNote ? ` (${f.cashOutNote})` : ''}`, ...outs.map((l) => `  · ${l}`)] : []),
    `= ${t('whatsapp.beklenen', { tutar: money(c.expectedCash) })}`,
    ...(meta.sayimYok
      ? [t('whatsapp.sayilmadi')]
      : [
          t('whatsapp.sayilan', { tutar: money(f.countedCash) }),
          `${mark} *${c.kind === 'even' ? t('whatsapp.kasaTutuyor') : diffText.toLocaleUpperCase(dil)}*`,
          f.handedOver ? `${t('whatsapp.teslimEdilen', { satir: handedOverLine(f.handedOver, f.handedToName ?? null, t) })} · ${devir}` : devir,
          ...(meta.next ? [`⚠️ ${nextWarning(meta.next, t, dil)}`] : []),
        ]),
  ];
  const kart = okcTextBlock(f, meta.kasa, t, dil);
  const w = meta.waste;
  const waste = w?.ikram || w?.zayi ? [`*${t('whatsapp.zayiIkram')}*`, ...(w.ikram ? [`${t('whatsapp.ikram')}: ${w.ikram}`] : []), ...(w.zayi ? [`${t('whatsapp.zayi')}: ${w.zayi}`] : [])] : [];
  const blocks = [head, z, iadeBlock(meta.iadeler, f.zTotal, t), kasa, companyCardBlock(meta.companyCard, t), kart, waste, f.note ? [t('whatsapp.not', { metin: f.note })] : []].filter((b) => b.length);
  return blocks.map((b) => b.join('\n')).join('\n\n');
}

// ─── Kasanın gün sonu paketinden girdi (panelin AsilPOS otomatik raporuyla aynı eşleme) ─

/**
 * Kasanın Asil yönetim paneline gönderdiği gün sonu paketinin bu metnin okuduğu kısmı (server/sync/lafmaliyet.ts
 * `buildDayPayload`; tutarlar TL). Panel aynı paketten otomatik kasa raporunu yazar (lafmaliyet
 * src/lib/asilpos/gun-sonu.ts `autoValuesOf`); burada aynı eşleme yapılır, iki metin aynı rakamları yazsın.
 */
export interface GunSonuPaketi {
  date: string;
  bankPos?: {
    status: string;
    pavoCard: number | null;
    batches?: { total: number | null; dayClosed: boolean }[];
  } | null;
  z: {
    zNo: number;
    receipts: number;
    zTotal: number;
    cash: number;
    card: number;
    mealCard: number;
    online: number;
    other: number;
    offRevenue: number;
    discounts: number;
    openingCash: number;
    cashOut: number;
    countedCash: number | null;
    handedOver: number;
    cashIn: number;
    cardTips?: number;
    cardCollections?: number;
    okcZNo?: string | null;
    expectedOpening?: number | null;
    openingDiff?: number | null;
    openingReason?: string | null;
    closeNote?: string | null;
  };
  offDevice?: { card: number; cash: number; cardTips?: number };
  ikram?: IkramSatiri[];
  /** İptal edilen kalemler; hazırlanmış olanlar zayidir (panelin iptalWasteLines'ı) */
  iptal?: { posName: string; qty: number; prepared: boolean }[];
  cashMoves?: { kind: string; amount: number; description: string; recipient?: string }[];
  /** Şirket kartıyla ödenen harcamalar (`cashMoves`'ta yoklar; kasadan çıkmaz); eski pakette ve olmayan günde yok */
  companyCardExpenses?: { amount: number; description: string }[];
  /** Yazarkasanın belgeleri; `voided` gün kapandıktan sonra cihazda iptal edilen fişler (eski gövdede yok) */
  okc?: { cash: number; card: number; total: number; voided?: { cash: number; card: number } } | null;
  /**
   * Önceki gün iadeleri (KP-17a; mağaza kasası): nakit iade çekmeceden çıkmıştır (`cashIn` onu geri ekler). Yalnız iadesi
   * olan günde; Türkiye'nin paketinde yok
   */
  iadeler?: IadeBlogu | null;
}

/** Gövdenin ikram satırı: tür yoksa (eski kasa) nedenin ön eki ("Zayi: …") */
export interface IkramSatiri {
  posName: string;
  qty: number;
  kind?: 'ikram' | 'odenmez' | 'zayi';
  reason?: string | null;
}

/** Banka gün sonunun tutarı (panelin bankPosAuto'su): başarılı ve günü kapatan batch'lerin toplamı; yoksa null */
function bankPosOf(b: GunSonuPaketi['bankPos']): number | null {
  if (!b || b.status !== 'ok') return null;
  if (b.batches && b.batches.length) {
    if (b.batches.some((x) => x.total === null) || !b.batches.some((x) => x.dayClosed)) return null;
    return r2(b.batches.reduce((a, x) => a + (x.total ?? 0), 0));
  }
  return b.pavoCard;
}

/**
 * Açılışın notu (panelin asilposOpeningNote'u): önceki devirle tutmama ayrıca yazıldıysa (`carryNoted`) yalnız neden;
 * değilse AsilPOS'un beklenenden farkı ve neden
 */
function openingNote(z: GunSonuPaketi['z'], carryNoted: boolean, t: Soz): string | null {
  const reason = z.openingReason ?? null;
  if (carryNoted) return reason ? t('whatsapp.not.neden', { neden: reason }) : null;
  const diff = z.openingDiff ?? null;
  if (diff !== null && z.expectedOpening != null && Math.abs(diff) >= 0.01) {
    const v = { fark: carryDiffText(diff, t), beklenen: money(z.expectedOpening) };
    return reason ? t('whatsapp.not.acilisFarkiNeden', { ...v, neden: reason }) : t('whatsapp.not.acilisFarki', v);
  }
  return reason ? t('whatsapp.not.acilis', { neden: reason }) : null;
}

/** Satırın zayi mi ikram mı olduğu (panelin asilposLineKind'i): tür önce, yoksa nedenin "Zayi:" ön eki; ödenmez ikramdır */
function satirTuru(l: IkramSatiri): 'ikram' | 'zayi' {
  if (l.kind) return l.kind === 'zayi' ? 'zayi' : 'ikram';
  return /^zayi\s*:/i.test(l.reason ?? '') ? 'zayi' : 'ikram';
}

/**
 * Günün zayi ve ikram satırları, panelin sırasıyla (loadAsilposIkram): önce ikram listesi, ardından hazırlanmış iptaller
 * zayi olarak (malzemesi harcandı, satılmadı; panelin iptalWasteLines'ı). Hazırlanmamış iptal tüketim değildir
 */
export function zayiIkramSatirlari(p: Pick<GunSonuPaketi, 'ikram' | 'iptal'>): IkramSatiri[] {
  return [...(p.ikram ?? []), ...(p.iptal ?? []).filter((l) => l.prepared).map((l) => ({ posName: l.posName, qty: l.qty, kind: 'zayi' as const }))];
}

/** Günün zayi ve ikram özeti (panelin waste.ts summarize'ı): "2× Latte, 1× Cookie"; en çok 6 kalem, kalanı "+3" */
export function zayiIkramOzeti(lines: readonly IkramSatiri[] | undefined, kind: 'ikram' | 'zayi', max = 6, dil: Dil = 'tr'): string | null {
  const merged = new Map<string, { name: string; qty: number }>();
  for (const l of lines ?? []) {
    if (satirTuru(l) !== kind) continue;
    const cur = merged.get(l.posName) ?? { name: l.posName, qty: 0 };
    cur.qty += l.qty;
    merged.set(l.posName, cur);
  }
  if (!merged.size) return null;
  const qty = (n: number) => new Intl.NumberFormat(dil === 'tr' ? 'tr-TR' : 'en-GB', { maximumFractionDigits: 3 }).format(n);
  const parts = [...merged.values()].map((m) => `${qty(m.qty)}× ${m.name}`);
  return parts.length > max ? `${parts.slice(0, max).join(', ')} +${parts.length - max}` : parts.join(', ');
}

/** Teslimin "Kime"si (panelin asilposRecipient'i): boşluklar teke iner, en çok 60 karakter; boşsa null */
const ALICI_EN_COK = 60;
function aliciOf(recipient: string | undefined): string | null {
  return typeof recipient === 'string' ? recipient.replace(/\s+/g, ' ').trim().slice(0, ALICI_EN_COK) || null : null;
}

/**
 * Akşam raporunun "Neye çıktı" notu (panelin cash-outs.ts cashOutNoteOf'u): harcamada yer, yoksa açıklama, yoksa
 * "harcama"; teslimde "teslim (Kime)"; virgülle, en çok 200 karakter. Satır yoksa null
 */
export function cikanNotu(lines: readonly KasadanCikan[], dil: Dil = 'tr'): string | null {
  if (!lines.length) return null;
  const t = sozOf(dil);
  const teslim = t('whatsapp.teslim').toLocaleLowerCase(dil);
  const word = (l: KasadanCikan) => (l.kind === 'teslim' ? (l.store ? `${teslim} (${l.store})` : teslim) : (l.store ?? l.description ?? t('whatsapp.harcama').toLocaleLowerCase(dil)));
  return cut(lines.map(word).join(', '), 200);
}

/**
 * Açılışın önceki günün devriyle karşılaştırması (panelin carryCheck'i): AsilPOS'un beklediği açılış önceki günün
 * devridir (panelin raporunun devri, yoksa kasanın sayımı; server/services/devir.ts). 1 ₺ altı tutar sayılır; önceki gün
 * ya da beklenen bilinmiyorsa null
 */
export function devirDenetimi(date: string, opening: number, prev: { date: string; amount: number } | null | undefined): DevirDenetimi | null {
  if (!prev) return null;
  const diff = r2(opening - prev.amount);
  if (Math.abs(diff) < CASH_TOLERANCE) return null;
  return { date, prevDate: prev.date, carry: prev.amount, opening, diff };
}

/**
 * Gün sonu paketinden metnin girdisi. Panelin otomatik raporundaki gibi (autoValuesOf): kasadan çıkan harcama ve teslimin
 * toplamıdır (satır satır altında, "Neye çıktı" notu parantezde), teslim edilen 0, devir sayılan nakit; yazarkasa
 * rakamları cihaz belgelerinden; kart karşılaştırması Pavo'nun banka gün sonuyla, kartla bahşiş ve cari tahsilatı,
 * yazarkasadan geçmeyen ve kapanıştan sonra cihazda iptal edilen kart düşülerek (asilposDayOf). Açılış önceki günün
 * devriyle tutmuyorsa Kasa bloğunda uyarı ve notta panelin cümlesi; ertesi günün açılışı bu devirle tutmuyorsa uyarı.
 * Zayi: ikram listesindeki zayi ve hazırlanmış iptaller. Sayım yoksa `sayimYok` (panel o günün raporunu yazmaz; kasanın
 * metni sayım satırlarını yazmaz).
 *
 * `onceki`: devrin geldiği gün (açılışta beklenen nakdin günü; kasada bir önceki kapanmış gerçek gün). `sonraki`: ertesi
 * sayılmış günün tarihi ve açılışı (varsa). `dil`: metnin dili (notlar ve kasadan çıkan satırları o dilde kurulur);
 * `odemeler`: türlerin kendi adı (yalnız İngilizce metinde; `KasaRaporuMeta.odemeler`)
 */
export function kasaRaporuGirdisi(
  p: GunSonuPaketi,
  o: { isletme: string; by: string; branchName?: string | null; onceki?: string | null; sonraki?: { date: string; opening: number } | null; dil?: Dil; odemeler?: KasaRaporuMeta['odemeler'] },
): { rapor: KasaRaporuAlanlari; meta: KasaRaporuMeta } {
  const z = p.z;
  const dil = o.dil ?? 'tr';
  const t = sozOf(dil);
  // Banka'ya teslim kayıtta Türkçe durur; İngilizce metinde "Bank" (shared/teslim.ts)
  const alici = (ad: string | null) => (ad ? recipientShown(ad, t) : null);
  const moves = (p.cashMoves ?? []).filter((m) => m.kind === 'harcama' || m.kind === 'teslim');
  // Panelin Kasadan çıkanlar satırı (src/server/asilpos/cash-moves.ts): teslimde Kime alıcıdır, harcamada yer yok;
  // açıklama olduğu gibi
  const cashOuts: KasadanCikan[] = moves.map((m) => ({
    kind: m.kind as 'harcama' | 'teslim',
    amount: m.amount,
    store: m.kind === 'teslim' ? alici(aliciOf(m.recipient)) : null,
    description: m.description || null,
    photo: false,
  }));
  // Önceki gün nakit iadesi (KP-17a) kasadan çıkanların bir satırıdır: olması gereken kasanın beklenen nakdiyle tutar.
  // Yalnız iadesi olan mağaza gününde; Türkiye'nin metni aynı
  const iadeNakdi = p.iadeler?.cash ?? 0;
  if (iadeNakdi > 0) cashOuts.push({ kind: 'harcama', amount: iadeNakdi, store: null, description: t('whatsapp.iadeNakdi'), photo: false });
  const cashOut = r2((moves.length ? r2(moves.reduce((a, m) => a + m.amount, 0)) : r2(z.cashOut + z.handedOver)) + iadeNakdi);
  const carry = o.onceki && z.expectedOpening != null ? devirDenetimi(p.date, z.openingCash, { date: o.onceki, amount: z.expectedOpening }) : null;
  const note =
    [
      carry ? t('whatsapp.not.devir', { fark: carryDiffText(carry.diff, t) }) : null,
      openingNote(z, carry !== null, t),
      z.closeNote ? t('whatsapp.not.kapanis', { metin: z.closeNote }) : null,
    ]
      .filter(Boolean)
      .join(' ') || null;
  const rapor: KasaRaporuAlanlari = {
    date: p.date,
    zNo: String(z.zNo),
    receipts: z.receipts,
    zTotal: z.zTotal,
    cash: z.cash,
    card: z.card,
    mealCard: z.mealCard,
    online: z.online,
    other: z.other,
    openingCash: z.openingCash,
    cashIn: z.cashIn ?? 0,
    cashOut,
    cashOutNote: cikanNotu(cashOuts, dil),
    countedCash: z.countedCash ?? 0,
    handedOver: 0,
    bankPos: bankPosOf(p.bankPos),
    offRevenue: z.offRevenue,
    discounts: z.discounts,
    note,
    okcZNo: z.okcZNo ?? null,
    okcTotal: p.okc ? p.okc.total : null,
    okcCash: p.okc ? p.okc.cash : null,
    okcCard: p.okc ? p.okc.card : null,
  };
  const cardExtra = r2(Math.max(0, (z.cardTips ?? 0) + (z.cardCollections ?? 0) - (p.offDevice?.cardTips ?? 0)));
  // Panelin asilposDayOf'u: cihazda iptal edilen belgenin ödemesi Z'de kalır, yazarkasanın ve Pavo'nun toplamında yoktur
  const offCard = r2((p.offDevice?.card ?? 0) + (p.okc?.voided?.card ?? 0));
  const offCash = r2((p.offDevice?.cash ?? 0) + (p.okc?.voided?.cash ?? 0));
  const okcCard = p.okc ? p.okc.card : null;
  const zayiIkram = zayiIkramSatirlari(p);
  const counted = z.countedCash != null;
  const meta: KasaRaporuMeta = {
    isletme: o.isletme,
    by: o.by,
    branchName: o.branchName ?? null,
    kasa: 'AsilPOS',
    waste: { ikram: zayiIkramOzeti(zayiIkram, 'ikram', 6, dil), zayi: zayiIkramOzeti(zayiIkram, 'zayi', 6, dil) },
    cashOuts,
    cardExtra: cardExtra || null,
    offDevice: offCard > 0 || offCash > 0 || okcCard != null ? { card: offCard, cash: offCash, ...(okcCard != null ? { okcCard } : {}) } : null,
    carry,
    next: counted && o.sonraki ? devirDenetimi(o.sonraki.date, o.sonraki.opening, { date: p.date, amount: z.countedCash! }) : null,
    ...(counted ? {} : { sayimYok: true }),
    ...(p.companyCardExpenses?.length ? { companyCard: p.companyCardExpenses.map((m) => ({ amount: m.amount, description: m.description || null })) } : {}),
    ...(p.iadeler?.count ? { iadeler: p.iadeler } : {}),
    ...(o.odemeler?.length ? { odemeler: o.odemeler } : {}),
  };
  return { rapor, meta };
}

/** Panelin başlığı işletmeyi sabit yazar (lafmaliyet cash-report.ts whatsappText) */
const PANEL_ISLETME = "L'Affogato";

/**
 * Başlığın işletme adı. L'Affogato kasasında (ad "L'Affogato" ile başlıyorsa: büyük harf, kıvrık kesme ya da ek kelime
 * olsa da) panelin yazdığı "L'Affogato"; başka işletmede kasanın işletme adından şube adı çıkarılır ("Kafe Moda" +
 * "Moda" → "Kafe"). Şube numaranın yanında ayrıca yazılır. Ad boşsa şube adı, o da yoksa "Gün sonu"nun önü boş kalmasın
 * diye "Kasa"
 */
export function basliktakiIsletme(isletme: string, sube: string | null | undefined): string {
  const name = isletme.trim();
  const fold = (s: string) => s.replace(/[’‘`´]/g, "'").toLocaleLowerCase('tr-TR');
  const base = fold(PANEL_ISLETME);
  if (fold(name) === base || fold(name).startsWith(`${base} `)) return PANEL_ISLETME;
  const branch = sube?.trim() ?? '';
  if (branch && fold(name).endsWith(` ${fold(branch)}`)) return name.slice(0, name.length - branch.length).trim();
  return name || branch || 'Kasa';
}
