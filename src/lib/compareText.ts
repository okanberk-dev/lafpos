import { cevir, type Dil } from '@shared/dil';
import { tlShort } from '@shared/money';
import { fmtTime } from '@shared/time';
import type { Compare, StatsMode } from '@shared/today-stats';

/**
 * Saatin yönelme eki, okunuşuna göre ("14:00'e", "14:30'a", "09:15'e", "18:40'a"): dakika 00 ise saatin, değilse
 * dakikanın son sözcüğü belirler (sıfır, bir, iki … dokuz; on, yirmi … elli)
 */
export function saateKadar(hhmm: string): string {
  const [h = 0, m = 0] = hhmm.split(':').map(Number);
  const n = m === 0 ? h : m;
  const ONES = ['a', 'e', 'ye', 'e', 'e', 'e', 'ya', 'ye', 'e', 'a'];
  const TENS: Record<number, string> = { 0: 'a', 10: 'a', 20: 'ye', 30: 'a', 40: 'a', 50: 'ye' };
  const ek = n % 10 !== 0 ? ONES[n % 10] : (TENS[n % 60] ?? 'e');
  return `${hhmm}'${ek} kadar`;
}

/** Kıyas günü: tutar, gün sonu ve verinin inceliği (alanı vermeyen çağıran dakika dakika sayılır) */
type KiyasGunu = Pick<Compare, 'value' | 'full'> & Partial<Pick<Compare, 'grain'>>;

/**
 * Kıyas satırında tutar yerine yazılan not (patron paneli, Marina 30 Kas 2026: "Dün: satış yok" yanıltıcıydı). Gün
 * sürerken kıyas günü o saate kadar boş ama gün sonunda satışı varsa "14:30'a kadar satış yoktu · gün sonu ₺4.250";
 * "satış yok" yalnız gün sonu da boşken. Satışı olan kıyasta null (tutar yazılır). Hesap shared/today-stats.ts'in;
 * bu yalnız gösterim
 */
export function emptyCompareText(c: KiyasGunu, mode: StatsMode, now: number, dil: Dil = 'tr'): string | null {
  const v = c.value;
  if (!v || v.netSales !== 0 || v.receipts !== 0) return null;
  return untilNowEmptyText(c, mode, now, dil) ?? cevir(dil, 'patron.kiyas.satisYok');
}

/**
 * Yalnız gün sürerken, o saate kadar boş ama gün sonunda satışı olan kıyas günü için not (döküm penceresi de yazar).
 * Saat saat bilinen günde (`grain: 'saat'`: eski kasa, Uzaktan'ın rapor kaynağı; saatin satışı saatin sonuna yazılır)
 * tutar yalnız biten saatleri sayar: not da şimdiki saatin başını yazar ("14:30" değil "14:00'e kadar")
 */
export function untilNowEmptyText(c: KiyasGunu, mode: StatsMode, now: number, dil: Dil = 'tr'): string | null {
  const v = c.value;
  if (mode !== 'live' || !v || v.netSales !== 0 || v.receipts !== 0 || !c.full || c.full.netSales <= 0) return null;
  const hhmm = fmtTime(now);
  const until = c.grain === 'saat' ? `${hhmm.split(':')[0]}:00` : hhmm;
  // Türkçede saatin eki sesine göre (saateKadar); başka dilde sözlüğün kalıbı
  const kadar = dil === 'tr' ? saateKadar(until) : cevir(dil, 'patron.kiyas.kadar', { saat: until });
  return cevir(dil, 'patron.kiyas.saateKadarYok', { kadar, tutar: tlShort(c.full.netSales) });
}
