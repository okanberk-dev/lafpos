/**
 * Kasanın güncel sürümün gerisinde kalması (TUT-1, iki şube aynı sürümde): AsilPOS Uzaktan › Tümü satırı ve patrona
 * bildirim. Karar derleme numarasına bakar (`build`, commit zamanı, saniye), sürüm adına değil: güncelleyici de öyle
 * karar verir (AGENTS.md › Sürüm). Sürümü bilerek sabitlenmiş kasa ("Bu sürümde kalsın") geride sayılmaz.
 */

/** Bu kadar süredir yeni bir derleme kurulmamışsa uyarılır: gün her gece kapanır, kasa gün kapalıyken kurar */
export const GERIDE_UYARI_MS = 2 * 86_400_000;

export interface GerideKalma {
  /** Kanalın son sürümü */
  sonSurum: string;
  sonBuild: number;
  /**
   * Kasanın kurmadığı ilk derlemenin zamanı (ms): bu andan beri geride. Kanalın listesi (son 10 derleme) kasanın
   * sürümünü içermiyorsa listenin en eskisi alınır (süre az sayılır, fazla değil); liste yoksa son derleme
   */
  beri: number;
  /** `GERIDE_UYARI_MS`'i geçti: Tümü'de uyarı rozeti, patrona bildirim */
  uyari: boolean;
}

export function gerideKalma(
  kasa: { build: number | null; sabit: boolean },
  son: { version: string; build: number } | null,
  liste: readonly { build: number }[] | null,
  now: number,
): GerideKalma | null {
  if (!son || kasa.build == null || kasa.sabit || kasa.build >= son.build) return null;
  const kurulu = kasa.build;
  const yeniler = (liste ?? []).map((x) => x.build).filter((b) => Number.isInteger(b) && b > kurulu && b <= son.build);
  const ilk = yeniler.length ? Math.min(...yeniler) : son.build;
  const beri = ilk * 1000;
  return { sonSurum: son.version, sonBuild: son.build, beri, uyari: now - beri >= GERIDE_UYARI_MS };
}

/** Kaç gündür geride (tam gün, en az 1): bildirim ve satır metni */
export const gerideGun = (g: Pick<GerideKalma, 'beri'>, now: number) => Math.max(1, Math.floor((now - g.beri) / 86_400_000));
