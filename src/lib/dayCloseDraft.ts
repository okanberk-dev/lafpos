import { create } from 'zustand';
import { type CountResult, emptyCount } from './cashCount';

/**
 * Gün sonu penceresinin yarım kalan işi (sayım, "Sayımı sonra gireceğim", not): pencereden bir açık adisyona gidilip
 * dönülünce (sahibin isteği, 29 Kasım 2026: listeden adisyon açılır) kaldığı yerden sürer. Yalnız bu sekmenin
 * belleğinde: sayfa yenilenince boşalır, cihazda saklanmaz. Başka bir güne ait taslak kullanılmaz (`dayId`).
 *
 * `resumeAt`: pencereden bir adisyona gidildi; Kasa'ya geri (tarayıcının geri tuşuyla da) dönülünce pencere yeniden
 * açılır. Yarım saat sonra ya da pencere kapatılınca düşer
 */
interface DayCloseDraft {
  dayId: string | null;
  count: CountResult;
  /** Nakit sayımı girilecek ("Sayımı sonra gireceğim" seçili değil) */
  counted: boolean;
  note: string;
  resumeAt: number | null;
}

export const RESUME_MS = 30 * 60_000;

const blank = (dayId: string | null): DayCloseDraft => ({ dayId, count: emptyCount(), counted: true, note: '', resumeAt: null });

export const useDayCloseDraft = create<DayCloseDraft>(() => blank(null));

/** Taslağı boşaltır (gün kapandı ya da başka güne geçildi) */
export function resetDayCloseDraft(dayId: string | null = null) {
  useDayCloseDraft.setState(blank(dayId));
}

/** Pencereden bir adisyona gidiliyor: dönünce pencere yeniden açılsın */
export function markDayCloseResume() {
  useDayCloseDraft.setState({ resumeAt: Date.now() });
}

/** Dönüşte pencere açılmalı mı (bir kez: okununca düşer) */
export function takeDayCloseResume(now = Date.now()): boolean {
  const at = useDayCloseDraft.getState().resumeAt;
  if (at == null) return false;
  useDayCloseDraft.setState({ resumeAt: null });
  return now - at >= 0 && now - at < RESUME_MS;
}
