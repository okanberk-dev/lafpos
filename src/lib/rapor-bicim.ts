import type { Dil } from '@shared/dil';
import { fmtDateTime, fmtDateTimeYerel } from '@shared/time';
import { dayLabel, monthName } from '@shared/today-stats';
import { fmtShortDate } from './period';

/**
 * Raporlar, Genel bakış ve Patron panelinde sayı ve tarihin ekran diliyle biçimi. Türkçede eskisinin aynısı (tr-TR,
 * shared/today-stats.ts ve src/lib/period.ts biçimleri); İngilizcede en-GB (src/lib/dil.ts uzunTarih ve kisaTarih de
 * en-GB). Para burada yok: tutar şubenin para birimiyle `tl` ve `tlShort`ta kalır
 */
export const sayiYereli = (dil: Dil) => (dil === 'en' ? 'en-GB' : 'tr-TR');

export const sayi = (n: number, dil: Dil, o?: Intl.NumberFormatOptions) => n.toLocaleString(sayiYereli(dil), o);

/** Yüzde: Türkçede işaret önde ("%12,5"), İngilizcede arkada ("12.5%") */
export const yuzde = (n: number, dil: Dil, o?: Intl.NumberFormatOptions) => (dil === 'en' ? `${sayi(n, dil, o)}%` : `%${sayi(n, dil, o)}`);

const kisaEn = new Intl.DateTimeFormat('en-GB', { timeZone: 'UTC', day: 'numeric', month: 'short' });
const gunAyEn = new Intl.DateTimeFormat('en-GB', { timeZone: 'UTC', day: 'numeric', month: 'long' });
const gunAyHaftaEn = new Intl.DateTimeFormat('en-GB', { timeZone: 'UTC', day: 'numeric', month: 'long', weekday: 'long' });
const ayEn = new Intl.DateTimeFormat('en-GB', { timeZone: 'UTC', month: 'long' });
const ogle = (date: string) => new Date(`${date}T12:00:00Z`);

/** "2026-12-18" → Türkçede "18 Ara", İngilizcede "18 Dec" */
export const kisaGun = (date: string, dil: Dil) => (dil === 'en' ? kisaEn.format(ogle(date)) : fmtShortDate(date));

/** "2026-12-18" → Türkçede "18 Aralık", İngilizcede "18 December" */
export const gunAy = (date: string, dil: Dil) => (dil === 'en' ? gunAyEn.format(ogle(date)) : `${Number(date.slice(8, 10))} ${monthName(date)}`);

/** "2026-12-18" → Türkçede "18 Aralık Cuma" (dayLabel), İngilizcede "Friday 18 December" */
export const gunEtiketi = (date: string, dil: Dil) => (dil === 'en' ? gunAyHaftaEn.format(ogle(date)) : dayLabel(date));

/** "2026-12-18" → Türkçede "Aralık", İngilizcede "December" */
export const ayAdi = (date: string, dil: Dil) => (dil === 'en' ? ayEn.format(ogle(`${date.slice(0, 7)}-15`)) : monthName(date));

/** Tarih ve saat: Türkçede "18.12.2026 14:30" (fmtDateTime), İngilizcede "18/12/2026, 14:30" */
export const tarihSaat = (ms: number, dil: Dil) => (dil === 'en' ? fmtDateTimeYerel(ms, 'en-GB') : fmtDateTime(ms));

const haftaGunuFmt = { tr: new Intl.DateTimeFormat('tr-TR', { timeZone: 'UTC', weekday: 'long' }), en: new Intl.DateTimeFormat('en-GB', { timeZone: 'UTC', weekday: 'long' }) };
/** "2026-12-18" → Türkçede "Cuma", İngilizcede "Friday" */
export const haftaGunu = (date: string, dil: Dil) => haftaGunuFmt[dil === 'en' ? 'en' : 'tr'].format(ogle(date));
