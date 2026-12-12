/**
 * Okuyucunun yuttuğu tuşlar (src/lib/okuyucu/useOkuyucu.ts) başka dinleyiciye gitmez; kişinin etkin olduğu bu olayla
 * bildirilir. AppShell'in otomatik kilidi bunu da dinler: sürekli okutan kasiyer satışın ortasında kilitlenmez. Ayrı
 * dosya: ana paket okuyucu kodunu taşımaz
 */
export const ETKINLIK_OLAYI = 'asilpos:etkinlik';

/** Otomatik kilidin etkinlik saydığı pencere olayları */
export const KILIT_ETKINLIKLERI = ['pointerdown', 'keydown', 'wheel', ETKINLIK_OLAYI] as const;
