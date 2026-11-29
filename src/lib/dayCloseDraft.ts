import { create } from 'zustand';
import { type CountResult, emptyCount } from './cashCount';
import { onSessionEnd } from './sessionEnd';

/**
 * Gün sonu penceresinin yarım kalan işi (sayım, "Sayımı sonra gireceğim", not): pencereden bir açık adisyona gidilip
 * dönülünce (sahibin isteği, 29 Kasım 2026: listeden adisyon açılır) kaldığı yerden sürer. Yalnız bu sekmenin
 * belleğinde: sayfa yenilenince boşalır, cihazda saklanmaz. Başka bir güne ya da başka bir kişiye ait taslak
 * kullanılmaz (`dayId`, `userId`): oturum kapanınca (çıkış, kilit, 401) boşalır, kişi değişince de (demo gibi çıkışsız
 * geçiş) kullanılmaz. Yoksa sonraki kasiyer öncekinin sayımı ve notuyla gün sonu alabilirdi (inceleme, 29 Kasım 2026).
 *
 * `resumeAt`: pencereden bir adisyona gidildi; Kasa'ya geri (tarayıcının geri tuşuyla da) dönülünce pencere yeniden
 * açılır. Yarım saat sonra ya da pencere kapatılınca düşer
 */
interface DayCloseDraft {
  dayId: string | null;
  /** Taslağı yazan kişi */
  userId: string | null;
  count: CountResult;
  /** Nakit sayımı girilecek ("Sayımı sonra gireceğim" seçili değil) */
  counted: boolean;
  note: string;
  resumeAt: number | null;
}

export const RESUME_MS = 30 * 60_000;

const blank = (dayId: string | null, userId: string | null): DayCloseDraft => ({ dayId, userId, count: emptyCount(), counted: true, note: '', resumeAt: null });

export const useDayCloseDraft = create<DayCloseDraft>(() => blank(null, null));

/** Taslağı boşaltır (gün kapandı, oturum bitti) */
export function resetDayCloseDraft(dayId: string | null = null, userId: string | null = null) {
  useDayCloseDraft.setState(blank(dayId, userId));
}

/**
 * Kasa ekranı açık günü ve oturumdaki kişiyi bildirir: taslak başka güne ya da başka kişiye aitse boşalır (dönüşte
 * pencerenin yeniden açılması da düşer); aynı gün ve aynı kişiyse olduğu gibi kalır
 */
export function keepDayCloseDraftFor(dayId: string | null, userId: string | null) {
  const d = useDayCloseDraft.getState();
  if (d.dayId !== dayId || d.userId !== userId) resetDayCloseDraft(dayId, userId);
}

// Oturum kapanınca (çıkış, otomatik kilit, sunucunun 401'i) taslak ve dönüş işareti silinir
onSessionEnd(() => resetDayCloseDraft());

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
