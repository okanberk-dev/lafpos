import { type Context, Hono } from 'hono';
import { z } from 'zod';
import { COMP_LABEL } from '@shared/comp';
import { fmtDateTime, isCalendarDate } from '@shared/time';
import { cevir } from '@shared/dil';
import { kapiAcik } from '@shared/profil-ekranlari';
import { subeParasi } from '@shared/uzaktan-sube';
import { type AppEnv, can, requirePermission, seesCashNumbers, seesStaffOf } from '../lib/auth';
import { KIYAS_CSV, KIYAS_EN_COK_GUN, KIYAS_MODLARI, KIYAS_RAPORLARI, type KiyasCsv, kiyasUzun } from '@shared/rapor-kiyas';
import { CSV_TYPES, csvBicimi, csvDili, csvRows, kiyasCsvRows, TR_CSV, toCsv } from '@shared/report-csv';
import { HttpError, ileti, query } from '../lib/http';
import { kasaProfili } from '../lib/profil';
import {
  checksReport,
  dayCount,
  hourlyReport,
  itemListReport,
  MAX_RANGE_DAYS,
  patronLive,
  platformReport,
  prepReport,
  productReport,
  refundReport,
  reportToday,
  staffReport,
  summaryReport,
} from '../services/reports';
import { historyFor } from '../services/gecmis';
import { kiyasRaporu } from '../services/rapor-kiyas';

export const reportRoutes = new Hono<AppEnv>();

/** Gerçek takvim günü: 2026-13-01 ya da 2026-02-30 iç hata değil, 422 */
const date = z.string().refine(isCalendarDate);

/**
 * Rapor dönemi: varsayılanı bugün (açık iş günü); ters verilirse çevrilir; en çok MAX_RANGE_DAYS gün. Raporlar ve
 * Raporlar › Aktarım'ın lafmaliyet satış listesi (server/routes/sync.ts) aynı denetimi kullanır.
 */
function range(c: Parameters<typeof query>[0]) {
  const today = reportToday();
  const q = query(c, z.object({ from: date.default(today), to: date.default(today) }));
  const r = q.from <= q.to ? q : { from: q.to, to: q.from };
  if (dayCount(r) > MAX_RANGE_DAYS) throw new HttpError(422, ileti('hata.rapor.enCokGun', { gun: MAX_RANGE_DAYS }), 'range_too_long');
  return r;
}
export { range as reportRange };

reportRoutes.use('*', async (c, next) => {
  if (c.req.path.endsWith('/patron')) requirePermission(c.get('user'), 'patron.panel');
  else requirePermission(c.get('user'), 'rapor.gor');
  return next();
});

/**
 * Gerçek kullanımda yerine geçmiş günü (ModPOS) geçen deneme iş günlerinin tarihleri (server/services/gecmis.ts
 * `historyFor` `replaced`): Ciro, Ürünler ve Saatlik bunları kendisi atlar; öbür sekmeler ve CSV de okumaz (deneme
 * gününün indirimi, ikramı, adisyonu ModPOS gününün notuna eklenip aynı tarihi iki kaynaktan saymasın)
 */
const replacedDays = (r: { from: string; to: string }) => historyFor(r, reportToday())?.replaced ?? [];

// Ciro, Ürünler ve Saatlik AsilPOS öncesi geçmiş günlerini de gösterir (ModPOS; server/services/gecmis.ts): etiketli, Z yok
reportRoutes.get('/summary', (c) => c.json(summaryReport(range(c), Date.now(), { history: true })));
reportRoutes.get('/products', (c) => c.json(productReport(range(c), can(c.get('user'), 'rapor.maliyet'), { history: true })));
reportRoutes.get('/hourly', (c) => c.json(hourlyReport(range(c), { history: true })));
reportRoutes.get('/prep', (c) => {
  const r = range(c);
  return c.json(prepReport(r, replacedDays(r)));
});
reportRoutes.get('/staff', (c) => {
  requirePermission(c.get('user'), 'rapor.maliyet');
  const r = range(c);
  return c.json(staffReport(r, replacedDays(r)));
});
/** Personelin adına yazılan ödenmez personel tutarıdır: maliyet yetkisi olmayana yalnız kendisininki adıyla */
const staffFor = (c: Context<AppEnv>) => (userId: string) => seesStaffOf(c.get('user'), userId);
reportRoutes.get('/items', (c) => {
  const kind = query(c, z.object({ kind: z.enum(['iptal', 'ikram', 'indirim', 'happy']) })).kind;
  const r = range(c);
  return c.json({ ...itemListReport(r, kind, staffFor(c), replacedDays(r), { onaylar: true }), ...historyItems(r, kind) });
});

/**
 * Geçmiş günlerinin (ModPOS) kalem kaydı yoktur, yalnız gün toplamları: kalem listeleri o günleri not olarak söyler.
 * İndirim ve İkram listesi toplamıyla (Ciro dökümüyle çelişmesin; indirimi bilinmeyen föy günü de sayılır), İptal ve
 * Happy hour tutarsız (api/uzaktan.ts `historyItems` ile aynı)
 */
function historyItems(r: { from: string; to: string }, kind: string) {
  const hist = historyFor(r, reportToday());
  if (!hist?.days.length) return {};
  const base = { kaynak: hist.kaynak, days: hist.days.length };
  if (kind !== 'indirim' && kind !== 'ikram') return { history: base };
  const amount = hist.days.reduce((a, d) => a + ((kind === 'indirim' ? d.indirim : d.odenmez) ?? 0), 0);
  const unknown = kind === 'indirim' ? hist.days.filter((d) => d.indirimBilinmiyor).length : 0;
  return { history: { ...base, amount, ...(unknown ? { indirimBilinmiyor: unknown } : {}) } };
}

/** Adisyonlar: geçmiş günlerinin fişi listede yok, sayısı notta (api/uzaktan.ts `historyChecks` ile aynı) */
function historyChecks(r: { from: string; to: string }) {
  const hist = historyFor(r, reportToday());
  return hist?.days.length ? { history: { kaynak: hist.kaynak, days: hist.days.length, receipts: hist.days.reduce((a, d) => a + d.adisyon, 0) } } : {};
}
reportRoutes.get('/refunds', (c) => {
  const r = range(c);
  return c.json(refundReport(r, replacedDays(r)));
});
/** Paket platformları: tahmini komisyon bir maliyettir, yalnız maliyet yetkisine gider */
reportRoutes.get('/platforms', (c) => {
  const r = range(c);
  return c.json(platformReport(r, can(c.get('user'), 'rapor.maliyet'), Date.now(), replacedDays(r)));
});
/** Garsona göre toplanan adisyon listesi personel tutarıdır: maliyet yetkisi olmayana yalnız kendi adisyonlarının garsonu */
const waiterFor = (c: Context<AppEnv>) => (waiterId: string | null) => seesStaffOf(c.get('user'), waiterId);
reportRoutes.get('/checks', (c) => {
  const r = range(c);
  return c.json({ ...checksReport(r, 300, waiterFor(c), replacedDays(r)), ...historyChecks(r) });
});
/** Yazarkasadan geçmeyen tutar kasa rakamıdır: kör kasada (patron paneli verilmiş olsa da) gitmez */
reportRoutes.get('/patron', (c) => c.json(patronLive(can(c.get('user'), 'rapor.maliyet'), seesCashNumbers(c.get('user')))));

/** Kıyas en çok KIYAS_EN_COK_GUN günlük dönemde (ekran seçimi kapatır): iki dönem de okunur, okuma sürerken kasa bekler */
function kiyasSiniri(r: { from: string; to: string }) {
  if (kiyasUzun(r)) throw new HttpError(422, ileti('hata.rapor.kiyasEnCokGun', { gun: KIYAS_EN_COK_GUN }), 'compare_too_long');
  return r;
}

/**
 * Karşılaştır: raporun rakamları seçilen dönem, kıyas dönemi ve fark yüzdesiyle (../services/rapor-kiyas.ts). Raporu gören
 * kıyasını da görür; Personel ve kâr maliyet yetkisi ister, raporun kendi ucu gibi
 */
reportRoutes.get('/kiyas', async (c) => {
  const q = query(c, z.object({ rapor: z.enum(KIYAS_RAPORLARI), kiyas: z.enum(KIYAS_MODLARI) }));
  if (q.rapor === 'personel') requirePermission(c.get('user'), 'rapor.maliyet');
  return c.json(await kiyasRaporu(q.rapor, kiyasSiniri(range(c)), q.kiyas, can(c.get('user'), 'rapor.maliyet')));
});

/** Raporun CSV'si (server/lib/csv.ts: formül korumalı); başlıklar, sabit değerler ve dosya adı indirenin ekranının dilinde (`dil`, yoksa Türkçe) */
reportRoutes.get('/export.csv', async (c) => {
  const r = range(c);
  const { type, kiyas } = query(c, z.object({ type: z.enum(CSV_TYPES), kiyas: z.enum(KIYAS_MODLARI).optional() }));
  const withCost = can(c.get('user'), 'rapor.maliyet');
  // Satırlar AsilPOS Uzaktan'la ortak (shared/report-csv.ts); adisyonlarda dönemin hepsi (ekrandaki liste en yenilerle sınırlı).
  // Yerine ModPOS günü geçen deneme günü ekrandaki gibi okunmaz
  const skip = replacedDays(r);
  const oku = () =>
    type === 'urunler'
      ? productReport(r, withCost, { skip })
      : type === 'adisyonlar'
        ? checksReport(r, null, waiterFor(c), skip)
        : type === 'saatlik'
          ? hourlyReport(r, { skip })
          : type === 'platformlar'
            ? platformReport(r, withCost, Date.now(), skip)
            : itemListReport(r, type, staffFor(c), skip);
  // Karşılaştır açıkken sağa kıyas ve fark sütunları eklenir; kayıt listelerinin (adisyon, iptal, ikram, indirim) kıyası yoktur
  let rep: ReturnType<typeof oku> | undefined;
  const kiyasli = kiyas && (KIYAS_CSV as readonly string[]).includes(type) ? await kiyasRaporu(type as KiyasCsv, kiyasSiniri(r), kiyas, false, Date.now(), () => (rep = oku())) : null;
  rep ??= oku();
  // Biçim şubenin (stok ve denetim listeleri gibi): başka para birimli şubede virgül ayraç, noktalı ondalık, şubenin kesri
  const profil = kasaProfili();
  const para = subeParasi(profil);
  const bicim = para ? csvBicimi(para.kesir) : TR_CSV;
  const dil = csvDili(c.req.query('dil'));
  const rows = kiyasli ? kiyasCsvRows(type as KiyasCsv, rep, kiyasli, withCost, bicim, dil, !kapiAcik('masa', profil)) : csvRows(type, rep, withCost, bicim, dil, !kapiAcik('masa', profil));
  c.header('content-type', 'text/csv; charset=utf-8');
  c.header('content-disposition', `attachment; filename="asilpos-${cevir(dil, `rapor.csv.dosya.${type}`)}-${r.from}_${r.to}${kiyasli ? `-${cevir(dil, 'rapor.csv.dosya.kiyas')}` : ''}.csv"`);
  return c.body(toCsv(rows, bicim));
});
