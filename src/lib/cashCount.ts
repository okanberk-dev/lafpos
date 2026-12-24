import type { DilAnahtari } from '@shared/dil';
import { kupurler } from '@shared/money';
import type { PaymentMethodDTO, ZSummary } from '@shared/types';

/**
 * Sayımın banknot ve madeni paraları (alt birim), büyükten küçüğe: şube profilinin para biriminden (shared/money.ts
 * `PARA_SIMGELERI`). Türk lirasında bugünkü liste ve sıra; saklanan `b:<kuruş>` anahtarları değişmez
 */
export const denominations = (): readonly number[] => kupurler();

/** Kasa sayımı: banknot adetleri (kuruş değeri → adet), sayılan nakit, ödeme türü bazında sayılan tutarlar */
export interface CountResult {
  countedCash: number;
  banknotes: Record<string, number>;
  methodCounts: Record<string, number>;
  /**
   * Nakit sayımı başladı: bir adet ya da tutar girildi (sıfır da sayılır) ya da kaydedilmiş sayım açıldı. Başlamamış
   * sayım "Sayılmadı"dır: fark yazılmaz ve ₺0 sayılmış gibi kaydedilmez
   */
  touched?: boolean;
}

export const emptyCount = (): CountResult => ({ countedCash: 0, banknotes: {}, methodCounts: {} });

/** Nakit sayımı başladı mı: ekrandaki "Sayılmadı" ile gün sonuna giden sayım aynı kuralla */
export function countStarted(v: CountResult): boolean {
  return !!v.touched || v.countedCash > 0 || Object.keys(v.banknotes).length > 0;
}

/**
 * Gün sonu isteğinin gövdesi. Nakit yalnız sayım başladıysa ve "Sayımı sonra gireceğim" seçilmediyse gider: dokunulmamış
 * sayaç ₺0 sayılmış gibi kaydedilmez (fark eksi beklenen nakit, alarm, lafmaliyet'e 0), gün sayımsız kapanır ve föy
 * sonra girilir. Banknot adetleri yalnız sayılan nakitle gider (yarım kalıp sonraya bırakılan sayım föye taşınmaz);
 * yazılan slip tutarları her durumda gider.
 */
export function closeDayBody(count: CountResult, later: boolean, note: string) {
  const cash = !later && countStarted(count);
  const banknotes = cash ? Object.entries(count.banknotes).filter(([, n]) => n > 0).map(([k, n]) => [`b:${k}`, n] as const) : [];
  const methods = Object.entries(count.methodCounts).map(([k, v]) => [`m:${k}`, v] as const);
  return { countedCash: cash ? count.countedCash : null, cashCounts: Object.fromEntries([...banknotes, ...methods]), note: note || null };
}

/**
 * Gün sonu akışının "Devredecek nakit" adımı: sayılan bütün nakit iki bağlı alana bölünür, "Teslim edilen nakit" ve
 * "Kasada kalan (yarına devreden)". Hangisi yazılırsa öteki ondan hesaplanır, toplamı hep sayılandır (saf; test:
 * tests/gun-sonu-sade.test.ts). Yazılan tutar sayılandan büyükse öteki 0 olur ve hata söylenir (`splitError`)
 */
export function keepFromHandover(total: number, handover: number): number {
  return Math.max(0, total - Math.max(0, handover));
}
export function handoverFromKeep(total: number, keep: number): number {
  return Math.max(0, total - Math.max(0, keep));
}

/**
 * "Kasada kalan"ın önerisi: sabahki açılış nakdi (yarına aynı kadar kalsın; sahibin sözü, 30 Kasım 2026: akşam bırakılan
 * tutar her gün aynı değil, yalnız öneri). Açılış sayılandan büyükse sayılanın tamamı
 */
export function suggestedKeep(total: number, openingCash: number): number {
  return Math.max(0, Math.min(total, openingCash));
}

/** Devir adımının hatasının sözlük anahtarı: yazılan tutar eksiyse ya da sayılandan büyükse (kalan ya da teslim), yoksa null */
export function splitError(total: number, keep: number, handover: number): DilAnahtari | null {
  // Eksi tutar özette eksi kalan gösterir, gövde ise sıfıra sıkıştırırdı: onaylanan ile yazılan ayrışmasın
  if (keep < 0 || handover < 0) return 'gunSonu.devirHata.eksi';
  if (keep > total) return 'gunSonu.devirHata.kalan';
  if (handover > total) return 'gunSonu.devirHata.teslim';
  return null;
}

/** Gün sonu teslim alıcısı: hesap (kimliği), Banka ya da elle yazılan ad */
export type CloseRecipient = { recipientUserId: string } | { recipientName: string };

/**
 * Gün sonu akışının isteği (`POST /cash/day/close`). `total`: çekmecede sayılan bütün nakit (null: "Şimdi sayamıyorum",
 * gün sayımsız kapanır). `keep`: yarına kasada kalan; `countedCash` budur (yarının devri, panele `counted_cash`), aradaki
 * fark `handover` olarak kapanışla aynı işlemde teslim yazılır. Banknot adedi yalnız teslim yokken ve banknot sayımı
 * açıkken gider: teslimde döküm kalanla tutmaz (sunucu 422 verirdi). Slip tutarları her durumda. `askReason`: büyük
 * farkta neden sunucuda zorunlu
 */
export function closeFlowBody(o: { total: number | null; keep: number; count: CountResult; banknotes: boolean; recipient: CloseRecipient | null; note: string }) {
  const counted = o.total != null;
  const keep = counted ? Math.min(Math.max(0, o.keep), o.total!) : 0;
  const handover = counted ? o.total! - keep : 0;
  const notes = counted && handover === 0 && o.banknotes ? Object.entries(o.count.banknotes).filter(([, n]) => n > 0).map(([k, n]) => [`b:${k}`, n] as const) : [];
  const methods = Object.entries(o.count.methodCounts).map(([k, v]) => [`m:${k}`, v] as const);
  return {
    countedCash: counted ? keep : null,
    cashCounts: Object.fromEntries([...notes, ...methods]),
    note: o.note.trim() || null,
    ...(handover > 0 ? { handover: { amount: handover, ...(o.recipient ?? {}) } } : {}),
    askReason: true as const,
  };
}

/**
 * Kaydedilmiş sayım (`b:` banknot adedi, `m:` ödeme türünün sayılan tutarı) föy penceresinin sayımına: düzeltme boş
 * föyle değil, girilenle açılır. Sayımsız kapanan günün banknotları gelmez (sayaç boş, "Sayılmadı"); toplamı tutmayan
 * banknotlar da gelmez, sayım toplam tutarla açılır: Sayılan ile adetler hep birbirini tutar.
 */
export function savedCount(countedCash: number | null, cashCounts: Record<string, number> | null | undefined): CountResult {
  const of = (prefix: string) =>
    Object.fromEntries(
      Object.entries(cashCounts ?? {})
        .filter(([k]) => k.startsWith(prefix))
        .map(([k, n]) => [k.slice(prefix.length), n]),
    );
  const methodCounts = of('m:');
  if (countedCash == null) return { countedCash: 0, banknotes: {}, methodCounts };
  const saved = of('b:');
  const notes: Record<string, number> = {};
  // Bu para biriminin küpürü olmayan anahtar (bozuk ya da başka birimin kaydı) alınmaz: sayım toplamla açılır
  const list = denominations();
  for (const d of list) if ((saved[String(d)] ?? 0) > 0) notes[String(d)] = saved[String(d)];
  const fromNotes = list.reduce((a, d) => a + d * (notes[String(d)] ?? 0), 0);
  return { countedCash, banknotes: fromNotes === countedCash ? notes : {}, methodCounts, touched: true };
}

/** Kasa föyünde nakit dışı ödeme türü satırı; kör sayımda sistem tarafı (beklenen, bahşiş, işlem) null */
export interface SlipRow {
  methodId: string;
  name: string;
  /** Slipin net toplamında görünmesi beklenen tutar; geri verilen alınandan fazlaysa eksi */
  expected: number | null;
  /** Beklenen tutara dahil bahşiş */
  tips: number | null;
  /** Bugün cihazdan geçen işlem sayısı: önceki günün fişinden geçen sayılmaz, değişimle bölünen ödeme bir sayılır */
  count: number | null;
  /** Önceki günün fişinden değişimle geçen, slipte beklenmeyen tutar (yalnız varsa) */
  oncekiGunden?: number;
  /** Önceki günlerin fişlerine bugün bu türle geri verilen, beklenenden düşülen tutar (yalnız varsa) */
  iade?: number;
  /**
   * Telefondaki uygulamadan alınan yemek kartı (tahsilat yolu `harici`): satır slip değil uygulamanın günlük toplamını
   * sorar. Kapatılmış türde bilinmez (açılış verisinde yok): slip
   */
  phoneApp?: boolean;
}

/**
 * Kasa föyünde nakit dışı ödeme türlerinin satırları (banka POS gün sonu slipi, yemek kartı raporları). Bahşiş
 * ödemenin türüyle alınır: kartla verilen bahşiş karttan çekilir, slip tutar + bahşişi gösterir (nakit bahşiş de
 * beklenen nakde böyle girer). Bu yüzden beklenen = ödeme tutarı + bahşiş. Açık hesap (cari) böyle değil: müşterinin
 * hesabına yalnız ödeme tutarı borç yazılır, bahşiş yazılmaz; satırı müşterilere yazılan borçla karşılaştırılır,
 * beklenen = ödeme tutarı. Önceki günlerin fişlerine bugün aynı türle yapılan iade (`oncekiGunIadeleri`) beklenenden
 * düşülür, beklenen nakitteki gibi: slip net toplamı gösterir. Değişimle yeni satışa geçen para iadenin de satışın da
 * içindedir, böylece beklenmez. Bugün satışı olmayan ama iadesi olan türün de satırı vardır. Özet yoksa kör sayım: satırlar
 * açılış verisinin ödeme türlerinden (açık hesap hariç), sistem tarafı boş.
 */
export function slipRows(summary: ZSummary | null, methods: PaymentMethodDTO[]): SlipRow[] {
  const phone = new Set(methods.filter((m) => m.kind === 'yemek' && m.collectVia === 'harici').map((m) => m.id));
  const via = (id: string) => (phone.has(id) ? { phoneApp: true } : {});
  if (!summary) return methods.filter((m) => m.zField !== 'cash' && m.kind !== 'cari').map((m) => ({ methodId: m.id, name: m.name, expected: null, tips: null, count: null, ...via(m.id) }));
  const cari = new Set(methods.filter((m) => m.kind === 'cari').map((m) => m.id));
  const satis = summary.payments.filter((p) => p.zField !== 'cash');
  const iadeler = (summary.oncekiGunIadeleri?.payments ?? []).filter((r) => r.zField !== 'cash');
  const satissiz = iadeler.filter((r) => !satis.some((p) => p.methodId === r.methodId)).map((r) => ({ methodId: r.methodId, name: r.name, count: 0, amount: 0, tips: 0 }));
  return [...satis, ...satissiz].map((p: Pick<ZSummary['payments'][number], 'methodId' | 'name' | 'count' | 'amount' | 'tips' | 'oncekiGunden' | 'oncekiGundenAdet' | 'ayniCekimAdet'>) => {
    const tips = cari.has(p.methodId) ? 0 : p.tips;
    const iade = iadeler.find((r) => r.methodId === p.methodId)?.amount ?? 0;
    const gecen = p.oncekiGunden ?? 0;
    return {
      methodId: p.methodId,
      name: p.name,
      expected: p.amount + tips - iade,
      tips,
      count: p.count - (p.oncekiGundenAdet ?? 0) - (p.ayniCekimAdet ?? 0),
      ...(gecen ? { oncekiGunden: gecen } : {}),
      ...(iade > gecen ? { iade: iade - gecen } : {}),
      ...via(p.methodId),
    };
  });
}

/** Slip farkı: sayılan − beklenen; yazılmadıysa ya da kör sayımda null */
export function slipDiff(row: SlipRow, counted: number | undefined): number | null {
  return counted == null || row.expected == null ? null : counted - row.expected;
}

/** Farkın olası nedeni: tutarlar bu kadar (₺1) yakınsa aynı sayılır */
export const FARK_IPUCU_ESIK = 100;

/**
 * Sayım farkının olası nedeni (sahibin isteği, 7 Aralık 2026: "kasayı kapatırken açık az çıksın"). Fark hesabı değişmez;
 * fark, günün bilinen bir tutarıyla aynıysa kasiyere nedenini ve düzeltme yolunu söyler, sayım kapanmadan düzeltilir:
 * - kart bahşişi (`kart-bahsis`): eksik, kartla alınan bahşişle aynı (bahşiş çekmeceden nakit verilmiş, girilmemiş)
 * - nakit bahşiş (`nakit-bahsis`): eksik, nakit bahşişle aynı (bahşiş beklenen nakde girer, çekmeceden alınmış)
 * - ödeme türü (`nakit-kart`): nakit eksik, bir kart ya da yemek kartı slipi aynı tutarda fazla (Nakit girilmiş, kartla
 *   alınmış); `kart-nakit` tersi (nakit fazla, slip aynı tutarda eksik)
 * Saf; yalnız fark görene çizilir (kör sayımda `summary` yok). Test: tests/kasa-fark-ipucu.test.ts
 */
export type FarkIpucu =
  | { kind: 'kart-bahsis' | 'nakit-bahsis'; amount: number }
  | { kind: 'nakit-kart' | 'kart-nakit'; amount: number; method: string; methodId: string };

export function farkIpuclari(diff: number | null, summary: ZSummary | null, methods: PaymentMethodDTO[], slips: Record<string, number>, hidden: ReadonlySet<string> = new Set()): FarkIpucu[] {
  if (diff == null || !summary || Math.abs(diff) < FARK_IPUCU_ESIK) return [];
  const near = (a: number, b: number) => Math.abs(a - b) <= FARK_IPUCU_ESIK;
  const cari = new Set(methods.filter((m) => m.kind === 'cari').map((m) => m.id));
  const out: FarkIpucu[] = [];
  if (diff < 0) {
    const cardTips = summary.payments.filter((p) => p.zField !== 'cash' && !cari.has(p.methodId)).reduce((a, p) => a + p.tips, 0);
    const cashTips = summary.payments.filter((p) => p.zField === 'cash').reduce((a, p) => a + p.tips, 0);
    if (cardTips > 0 && near(-diff, cardTips)) out.push({ kind: 'kart-bahsis', amount: cardTips });
    if (cashTips > 0 && near(-diff, cashTips)) out.push({ kind: 'nakit-bahsis', amount: cashTips });
  }
  for (const row of slipRows(summary, methods)) {
    // Açık hesap slipe değil deftere bakar; ekranda gizli satır (Pavo banka gün sonunu kendisi alırken kart) kıyaslanmaz
    if (cari.has(row.methodId) || hidden.has(row.methodId)) continue;
    const d = slipDiff(row, slips[row.methodId]);
    if (d == null || Math.abs(d) < FARK_IPUCU_ESIK) continue;
    if (diff < 0 && d > 0 && near(d, -diff)) out.push({ kind: 'nakit-kart', amount: d, method: row.name, methodId: row.methodId });
    if (diff > 0 && d < 0 && near(-d, diff)) out.push({ kind: 'kart-nakit', amount: -d, method: row.name, methodId: row.methodId });
  }
  return out;
}
