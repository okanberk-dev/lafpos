import { create } from 'zustand';
import { type CountResult, emptyCount } from './cashCount';
import { onSessionEnd } from './sessionEnd';

/**
 * Gün sonu penceresinin yarım kalan işi (adım, sayım, devredecek nakit, teslimin alıcısı, "Şimdi sayamıyorum", not): pencereden bir açık adisyona gidilip
 * dönülünce (sahibin isteği, 29 Kasım 2026: listeden adisyon açılır) kaldığı yerden sürer. Yalnız bu sekmenin
 * belleğinde: sayfa yenilenince boşalır, cihazda saklanmaz. Başka bir güne ya da başka bir kişiye ait taslak
 * kullanılmaz (`dayId`, `userId`): oturum kapanınca (çıkış, kilit, 401) boşalır, kişi değişince de (demo gibi çıkışsız
 * geçiş) kullanılmaz. Yoksa sonraki kasiyer öncekinin sayımı ve notuyla gün sonu alabilirdi (inceleme, 29 Kasım 2026).
 *
 * `resumeAt`: pencereden bir adisyona gidildi; Kasa'ya geri (tarayıcının geri tuşuyla da) dönülünce pencere yeniden
 * açılır. Yarım saat sonra ya da pencere kapatılınca düşer
 */
/** Gün sonu akışının adımı: 0 açık adisyonlar (yalnız varsa), 1 Kasayı say, 2 Devredecek nakit, 3 Günü kapat */
export type DayCloseStep = 0 | 1 | 2 | 3;

/** Teslimin alıcısı: patron ya da müdür hesabı, Banka ya da elle yazılan ad ("Başka"); null: seçilmedi */
export type RecipientPick = { kind: 'user'; userId: string } | { kind: 'bank' } | { kind: 'other' } | null;

interface DayCloseDraft {
  dayId: string | null;
  /** Taslağı yazan kişi */
  userId: string | null;
  /** Sayım: `countedCash` çekmecedeki bütün nakit (Kasayı say), banknot adetleri (ayar açıksa) ve slip tutarları */
  count: CountResult;
  /** Nakit sayıldı ("Şimdi sayamıyorum" seçilmedi): false ise gün sayımsız kapanır */
  counted: boolean;
  note: string;
  resumeAt: number | null;
  step: DayCloseStep;
  /** Kasayı say'ın tuş takımı yazısı (₺ olmadan, "1234,50") */
  totalText: string;
  /** Kasada kalanın yazısı; null: Devredecek nakit adımı henüz açılmadı (öneri sabahki açılışla dolacak) */
  keepText: string | null;
  /** Teslim edilen nakdin yazısı (kasada kalanla bağlı) */
  handoverText: string;
  /** Son yazılan alan: öteki sayılandan hesaplanır */
  lastEdited: 'keep' | 'handover';
  recipient: RecipientPick;
  /** "Başka" seçildiyse yazılan ad */
  recipientText: string;
}

export const RESUME_MS = 30 * 60_000;

const blank = (dayId: string | null, userId: string | null): DayCloseDraft => ({
  dayId,
  userId,
  count: emptyCount(),
  counted: true,
  note: '',
  resumeAt: null,
  step: 0,
  totalText: '',
  keepText: null,
  handoverText: '',
  lastEdited: 'keep',
  recipient: null,
  recipientText: '',
});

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
