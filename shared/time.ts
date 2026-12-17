// Yalnız tür: bu dosya Vercel'in api/ işlevlerine de girer (api/_merkez.ts), sözlük oraya taşınmaz
import type { Dil } from './dil';

/** Saat dilimi her zaman İstanbul (lafmaliyet ve laffogato ile aynı kural). */
export const TZ = 'Europe/Istanbul';
/** İş günü bu saatte döner: 03:00'te kapanan gece önceki günün cirosudur. */
export const DAY_ROLLOVER_HOUR = 5;

const partsFmt = new Intl.DateTimeFormat('en-CA', {
  timeZone: TZ,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
  weekday: 'short',
});

export interface IstanbulParts {
  date: string;
  hour: number;
  minute: number;
  /** 1 = Pazartesi … 7 = Pazar */
  weekday: number;
}

const WEEKDAYS: Record<string, number> = { Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6, Sun: 7 };

export function istanbulParts(ms: number): IstanbulParts {
  const p = Object.fromEntries(partsFmt.formatToParts(new Date(ms)).map((x) => [x.type, x.value]));
  return {
    date: `${p.year}-${p.month}-${p.day}`,
    hour: Number(p.hour),
    minute: Number(p.minute),
    weekday: WEEKDAYS[p.weekday] ?? 1,
  };
}

/** "YYYY-MM-DD" tarihine gün ekler (takvim hesabı, saat diliminden bağımsız) */
export function addDays(date: string, days: number): string {
  const [y, m, d] = date.split('-').map(Number);
  const t = new Date(Date.UTC(y, m - 1, d + days));
  return t.toISOString().slice(0, 10);
}

/** Verilen anın iş günü: 05:00'ten önceyse önceki takvim günü */
export function businessDate(ms: number): string {
  const p = istanbulParts(ms);
  return p.hour < DAY_ROLLOVER_HOUR ? addDays(p.date, -1) : p.date;
}

const dayMonthFmt = new Intl.DateTimeFormat('tr-TR', { timeZone: 'UTC', day: 'numeric', month: 'long' });
const dayMonthFmtEn = new Intl.DateTimeFormat('en-GB', { timeZone: 'UTC', day: 'numeric', month: 'long' });

/**
 * Açık gün bugünün iş gününden eskiyse (gün sonu alınmadan 05:00 geçti) uyarının parçaları, değilse null: dünün günü mü
 * ve günün tarihi ("25 Ekim"; İngilizcede "25 October"). Dili Türkçe olmayan Kasa ekranı şeridi bununla sözlükten kurar
 * (`kasa.eskiGun.*`; Türkçesi `staleDayMessage`'ın aynısı)
 */
export function staleDayParts(day: { date: string }, nowMs = Date.now(), dil: Dil = 'tr'): { dun: boolean; tarih: string } | null {
  const today = businessDate(nowMs);
  if (day.date >= today) return null;
  return { dun: day.date === addDays(today, -1), tarih: (dil === 'en' ? dayMonthFmtEn : dayMonthFmt).format(new Date(`${day.date}T12:00:00Z`)) };
}

/** `staleDayMessage`'ın dünün günü için başı (şeridi sözlükten kuran ekran "dün mü"yü sunucunun metninden okur) */
const STALE_DUN = 'Dünün günü açık';

/**
 * Açık gün bugünün iş gününden eskiyse (gün sonu alınmadan 05:00 geçti) kasanın uyarısı, değilse null. Sunucu yeni
 * satışı bu metinle reddeder (409 `stale_day`), Kasa ekranı aynı metni bant olarak gösterir.
 */
export function staleDayMessage(day: { date: string; zNo: number }, nowMs = Date.now()): string | null {
  const p = staleDayParts(day, nowMs);
  if (!p) return null;
  return p.dun ? `${STALE_DUN} (${p.tarih}, Z ${day.zNo}). Önce gün sonunu alın` : `${p.tarih} günü hâlâ açık (Z ${day.zNo}). Önce gün sonunu alın`;
}

/**
 * Sunucunun eski gün uyarısı (`staleDayMessage`) varken şeridin parçaları: karar sunucunun, istemcinin saati sunucudan
 * geride kalıp 05:00'ın öbür yanında olsa da (staleDayParts null) parça döner. Dün mü sunucunun metninden, tarih günün
 * kendisinden ve dilde. Uyarı yoksa null
 */
export function staleBandParts(serverMessage: string | null | undefined, day: { date: string } | null | undefined, dil: Dil): { dun: boolean; tarih: string } | null {
  if (!serverMessage || !day) return null;
  return { dun: serverMessage.startsWith(STALE_DUN), tarih: (dil === 'en' ? dayMonthFmtEn : dayMonthFmt).format(new Date(`${day.date}T12:00:00Z`)) };
}

/** İş gününün başladığı an (o tarihin 05:00'i, İstanbul = UTC+3, yaz saati yok) */
export function businessDayStartMs(date: string): number {
  const [y, m, d] = date.split('-').map(Number);
  return Date.UTC(y, m - 1, d, DAY_ROLLOVER_HOUR - 3, 0, 0);
}

/**
 * Raporların ve patron panelinin "bugün"ü: açık iş günü varsa onun tarihi (gün 05:00'te kapanmadıysa satış hâlâ
 * ona yazılır), yoksa şu anın iş günü. Sunucu ve istemci aynı kuralı kullanır.
 */
export function currentBusinessDate(openDayDate: string | null | undefined, now = Date.now()): string {
  return openDayDate ?? businessDate(now);
}

/** "YYYY-MM-DD" gerçek bir takvim günü mü (2026-02-30, 2026-13-01 değil; yıl 1000'den küçük değil) */
export function isCalendarDate(s: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const [y, m, d] = s.split('-').map(Number);
  const t = new Date(Date.UTC(y, m - 1, d));
  return y >= 1000 && t.getUTCFullYear() === y && t.getUTCMonth() === m - 1 && t.getUTCDate() === d;
}

/** Saatin iş günündeki sırası: 05 → 0, 23 → 18, gece yarısından sonrası en sonda (04 → 23) */
export const businessHourIndex = (hour: number) => (hour - DAY_ROLLOVER_HOUR + 24) % 24;

/** İş gününün saatleri sırayla: 05, 06, …, 23, 00, …, 04 (saatlik grafik ve döküm bu sırayla) */
export const BUSINESS_HOURS: readonly number[] = Array.from({ length: 24 }, (_, i) => (i + DAY_ROLLOVER_HOUR) % 24);

const timeFmt = new Intl.DateTimeFormat('tr-TR', { timeZone: TZ, hour: '2-digit', minute: '2-digit' });
const dateTimeFmt = new Intl.DateTimeFormat('tr-TR', {
  timeZone: TZ,
  day: '2-digit',
  month: '2-digit',
  year: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
});
const dateLongFmt = new Intl.DateTimeFormat('tr-TR', { timeZone: 'UTC', day: 'numeric', month: 'long', year: 'numeric', weekday: 'long' });
const dateShortFmt = new Intl.DateTimeFormat('tr-TR', { timeZone: 'UTC', day: 'numeric', month: 'short', weekday: 'short' });
// İngilizce gün ve ay adları (ekranın dili İngilizceyken; src/lib/dil.ts uzunTarih ve kisaTarih de bunlarla)
const dateLongFmtEn = new Intl.DateTimeFormat('en-GB', { timeZone: 'UTC', day: 'numeric', month: 'long', year: 'numeric', weekday: 'long' });
const dateShortFmtEn = new Intl.DateTimeFormat('en-GB', { timeZone: 'UTC', day: 'numeric', month: 'short', weekday: 'short' });

export const fmtTime = (ms: number) => timeFmt.format(new Date(ms));
export const fmtDateTime = (ms: number) => dateTimeFmt.format(new Date(ms));

const yerelDateTimeFmt = new Map<string, Intl.DateTimeFormat>();
/**
 * Tarih ve saat şube profilinin yereliyle ("15/12/2026, 18:30", en-KE): dili Türkçe olmayan şubenin satış ve iade fişi.
 * Yalnız rakam (ay adı yok: yerel Türkçe kalsa da İngilizce fişe Türkçe sözcük girmez) ve hep 24 saat; saat dilimi `TZ`
 */
export function fmtDateTimeYerel(ms: number, yerel: string): string {
  let fmt = yerelDateTimeFmt.get(yerel);
  if (!fmt) yerelDateTimeFmt.set(yerel, (fmt = new Intl.DateTimeFormat(yerel, { timeZone: TZ, day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })));
  return fmt.format(new Date(ms));
}
/** "2026-10-26" -> "26 Ekim 2026 Pazartesi"; İngilizcede "Monday, 26 October 2026" (virgülü ICU sürümü belirler) */
export const fmtDateLong = (date: string, dil: Dil = 'tr') => (dil === 'en' ? dateLongFmtEn : dateLongFmt).format(new Date(`${date}T12:00:00Z`));
/** "2026-10-26" -> "26 Eki Pzt" (tarih adımlayıcı gibi dar yerler); İngilizcede "Mon 26 Oct" */
export const fmtDateShort = (date: string, dil: Dil = 'tr') => (dil === 'en' ? dateShortFmtEn : dateShortFmt).format(new Date(`${date}T12:00:00Z`));

/** Geçen süre: "4 dk", "1 sa 12 dk"; İngilizcede "4 min", "1 h 12 min" */
export function fmtElapsed(fromMs: number, toMs = Date.now(), dil: Dil = 'tr'): string {
  const min = Math.max(0, Math.floor((toMs - fromMs) / 60000));
  const [dk, sa] = dil === 'en' ? ['min', 'h'] : ['dk', 'sa'];
  if (min < 60) return `${min} ${dk}`;
  const h = Math.floor(min / 60);
  const m = min % 60;
  return m ? `${h} ${sa} ${m} ${dk}` : `${h} ${sa}`;
}

/**
 * Meta satırı için geçen süre ("az önce", "12 dk", "1 sa 5 dk"; İngilizcede "just now", "12 min"): bir dakikadan kısa
 * süre "0 dk" yazılmaz. Bar sayaçları ve gecikme rozeti fmtElapsed'de kalır (orada 0 dk da bilgidir)
 */
export function fmtAgo(fromMs: number, toMs = Date.now(), dil: Dil = 'tr'): string {
  return toMs - fromMs < 60_000 ? (dil === 'en' ? 'just now' : 'az önce') : fmtElapsed(fromMs, toMs, dil);
}

/** "HH:MM" metnini dakikaya çevirir */
export function hmToMinutes(hm: string): number {
  const [h, m] = hm.split(':').map(Number);
  return h * 60 + (m || 0);
}

/**
 * İş gününün kapanış anı (ms): Ayarlar'daki kapanış saati ("SS:DD", İstanbul) o iş gününe yerleşir. Gün 05:00'te
 * döndüğü için 05:00'e kadarki saat ertesi takvim gününe düşer (01:00'de kapanan dükkân: 26 Kasım'ın günü 27 Kasım
 * 01:00'de kapanır); 05:00 günün sonudur, başı değil
 */
export function closingAtMs(date: string, hm: string): number {
  return businessDayStartMs(date) + (((hmToMinutes(hm) - DAY_ROLLOVER_HOUR * 60 - 1 + 1440) % 1440) + 1) * 60_000;
}

/** Kapanış hatırlatması kapanıştan bu kadar önce çıkar (sahibin isteği: 30 dakika) */
export const CLOSING_REMINDER_MS = 30 * 60_000;

/** Kapanış ve otomatik gün sonu listesinin satırı: gün içindeki dakika (0–1439), "SS:DD" ve ekrandaki etiket */
export interface IsGunuSaati {
  dakika: number;
  deger: string;
  /** Gece yarısından sonra (05:00 dahil): "01:00 (gece)" */
  gece: boolean;
  etiket: string;
}

/** Dakikanın iş günündeki sırası: 05:01 → 1, 23:30 → 1110, 04:30 → 1410, 05:00 → 1440 (günün sonu, `closingAtMs` ile aynı) */
const isGunuSirasi = (dakika: number) => ((dakika - DAY_ROLLOVER_HOUR * 60 - 1 + 1440) % 1440) + 1;
const ss = (n: number) => String(n).padStart(2, '0');

function isGunuSaati(dakika: number): IsGunuSaati {
  const deger = `${ss(Math.floor(dakika / 60))}:${ss(dakika % 60)}`;
  const gece = dakika <= DAY_ROLLOVER_HOUR * 60;
  return { dakika, deger, gece, etiket: gece ? `${deger} (gece)` : deger };
}

/**
 * Kapanış saati ve otomatik gün sonu saatinin seçenekleri, iş günü sırasıyla (KASA-24S, sahibin isteği 2 Ara 2026):
 * 05:30, 06:00 … 23:30, 00:00 (gece) … 04:30 (gece), 05:00 (gece); 48 yarım saat. Gün 05:00'te döner: gece yarısından
 * sonraki saat o gecenin kapanışıdır (01:00: günün kapanışı ertesi gece 01:00). Kayıtlı değer ızgarada değilse (ör.
 * 23:45) listeye kendi yerinde eklenir, kaybolmaz. `kayitli`: gün içindeki dakika (0–1439); kayıt biçimi değişmez
 * (`closingTime` "SS:DD", `autoDayEndHour` sayı), liste yalnız seçimi kolaylaştırır
 */
export function isGunuSaatleri(kayitli?: number | null): IsGunuSaati[] {
  const out = Array.from({ length: 48 }, (_, i) => isGunuSaati((DAY_ROLLOVER_HOUR * 60 + (i + 1) * 30) % 1440));
  if (kayitli != null && Number.isInteger(kayitli) && kayitli >= 0 && kayitli < 1440 && !out.some((s) => s.dakika === kayitli)) {
    out.push(isGunuSaati(kayitli));
    out.sort((a, b) => isGunuSirasi(a.dakika) - isGunuSirasi(b.dakika));
  }
  return out;
}
