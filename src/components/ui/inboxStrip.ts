/**
 * Gelen işin şeridi (PlatformInbox, SiteInbox; 29 Kas 2026, sahibin isteği: "onay bekliyor kısmı çirkin, daha estetik
 * yap"). Tam genişlikte renkli hap yerine sakin bir bildirim kartı: kartın yüzeyinde işin renginden çok hafif bir
 * yıkama ve aynı tonda ince çizgi, başında dolu dairede zil, başlık mürekkepte, ek bilgi soluk, sağda süre hapı ve
 * küçük yumuşak eylem hapı ("Gör", "Gördüm"). Telefonda kenarlardan 8 px içeride yuvarlak kart (sahnenin payıyla
 * hizalı), tablet ve bilgisayarda sütunun eninde. En az 48 px: dokunma hedefi şeridin kendisi.
 * `--strip-bg` zilin rozet halkasına da gider (rozet şeritten kesilmiş gibi durur; bell.ts `BELL_RING`).
 */
export type StripTone = 'signal' | 'violet';

const TINT: Record<StripTone, string> = {
  signal: '[--strip-bg:color-mix(in_oklab,var(--admin-signal-soft)_55%,var(--admin-surface))] border-[color-mix(in_oklab,var(--admin-signal-line)_70%,var(--admin-surface))]',
  violet: '[--strip-bg:color-mix(in_oklab,var(--admin-hue-violet-soft)_55%,var(--admin-surface))] border-[color-mix(in_oklab,var(--admin-violet-line)_70%,var(--admin-surface))]',
};

/**
 * Şeridin kabı (düğme ya da bölge). Telefonda üst şeridi olmayan ekranda (adisyon, bar, yönetim) kabuk `--strip-top`
 * verir: şerit ekranın üst kenarına ve çentiğe yapışmaz (AppShell)
 */
export const strip = (tone: StripTone) =>
  `flex min-h-12 shrink-0 items-center gap-2.5 rounded-2xl border bg-[var(--strip-bg)] py-1 pl-2 pr-1.5 text-left text-sm text-ink max-md:mx-2 max-md:mb-1 max-md:mt-[var(--strip-top,0px)] md:rounded-[var(--r-card)] md:pl-2.5 ${TINT[tone]}`;

/** Başlık mürekkepte ve yarı kalın; ek bilgi (platform, kod, tutar) soluk ve dar ekranda gizli */
export const STRIP_TITLE = 'font-semibold text-ink';
export const STRIP_META = 'font-normal text-muted';

/** Sağdaki küçük eylem hapı (32 px; dokunma alanını saran düğme ya da şerit verir): işin yumuşak zemini, koyu yazısı */
const ACTION: Record<StripTone, string> = {
  signal: 'bg-[var(--admin-signal-soft)] text-signal-ink group-hover:bg-[var(--admin-primary-soft-hover)]',
  violet: 'bg-violet-soft text-violet-ink group-hover:bg-[color-mix(in_oklab,var(--admin-hue-violet-soft),var(--admin-hue-violet)_10%)]',
};
export const stripAction = (tone: StripTone) =>
  `inline-flex h-8 shrink-0 items-center gap-1 rounded-[var(--r-btn)] px-3 text-[13px] font-semibold transition-colors duration-150 ${ACTION[tone]}`;
