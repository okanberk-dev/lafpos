import { and, gte, lte, notInArray } from 'drizzle-orm';
import { farkYuzde, KIYAS_TUM_GUN, type KiyasModu, type KiyasRaporu, type KiyasSatiri, type KiyasYaniti, kiyasAraligi, kiyasKesimi } from '@shared/rapor-kiyas';
import { addDays, businessDayStartMs } from '@shared/time';
import { db, schema } from '../db/client';
import { historyFor } from './gecmis';
import { checksReport, hourlyReport, itemListReport, platformReport, prepReport, productReport, type Range, refundReport, reportToday, staffReport, summaryReport, tekOkumayla } from './reports';

/**
 * Raporlar › Karşılaştır: iki dönem de raporun kendi fonksiyonuyla okunur (./reports.ts), satırlar anahtarıyla eşlenir,
 * fark yüzdesi burada yazılır. Kıyas dönemi bugünün saatine kadar okunur (`Range.kesim`). İki dönem ayrı turlarda okunur:
 * ilki satırlarına indirilir, okunanlar bırakılır, bekleyen istekler (satış) yanıtlanır, sonra ikincisi okunur. Ekran bunu canlı olaylarla
 * değil, ayrı ve seyrek ister (src/pages/reports/ReportsPage.tsx `useKiyas`)
 */

/** Bir dönemin satırı; `deger` null: bu dönemde bilinmiyor */
interface Olcu {
  key: string;
  ad?: string;
  boy?: string;
  grup?: string;
  ertesi?: true;
  birim: KiyasSatiri['birim'];
  deger: number | null;
  adet?: number;
  kar?: number | null;
  karEksik?: boolean;
}
/** `eksik`: dönemin bazı günlerinde bu bölümün ayrıntısı yok (AsilPOS öncesi günler yalnız toplamıyla bilinir) */
type Kesit = Record<string, { satirlar: Olcu[]; toplam?: Olcu; eksik?: boolean }>;

const para = (key: string, deger: number | null, ek: Partial<Olcu> = {}): Olcu => ({ key, birim: 'para', deger, ...ek });
const sayi = (key: string, deger: number | null): Olcu => ({ key, birim: 'sayi', deger });
const sure = (key: string, deger: number | null): Olcu => ({ key, birim: 'sure', deger });
const toplaAdet = (l: { adet?: number }[]) => l.reduce((a, x) => a + (x.adet ?? 0), 0);

function kesit(rapor: KiyasRaporu, range: Range, maliyet: boolean, simdi: number, skip: string[]): Kesit {
  switch (rapor) {
    case 'ciro': {
      const s = summaryReport(range, simdi, { history: true, kiyassiz: true });
      // Geçmiş günün ürün adedi, iptali ve satış türü bilinmez; indirimi bilinmeyen gün de olabilir
      const gecmis = !!s.history;
      return {
        ozet: { satirlar: [para('ciro', s.netSales), sayi('adisyon', s.receipts), para('ortalama', s.avgCheck), sayi('urun', gecmis ? null : s.itemsSold)] },
        dokum: {
          satirlar: [
            para('liste', s.waterfall.list),
            para('ciroDisi', s.waterfall.complimentary),
            para('indirim', s.history?.indirimBilinmiyor ? null : s.waterfall.discounts),
            para('servis', s.waterfall.service),
            para('ciro', s.waterfall.revenue),
            para('kdv', s.waterfall.kdv),
            para('net', s.waterfall.netExKdv),
            para('iptal', gecmis ? null : s.voided),
          ],
        },
        odeme: { satirlar: s.payments.map((p) => para(p.name, p.amount, { ad: p.name, adet: p.count })) },
        tur: { satirlar: s.types.map((t) => para(t.type, t.amount, { adet: t.orders })), eksik: gecmis },
      };
    }
    case 'urunler': {
      const p = productReport(range, maliyet, { history: true });
      const satirlar = p.products
        .filter((r) => r.qty > 0 || r.revenue > 0)
        .map((r) => para(r.key, r.revenue, { ad: r.name, boy: r.size, grup: r.category, adet: r.qty, ...(maliyet ? { kar: r.margin, karEksik: r.costPartial } : {}) }));
      const kategori = p.categories.filter((c) => c.qty > 0 || c.revenue > 0).map((c) => para(c.name, c.revenue, { ad: c.name, adet: c.qty }));
      return { urun: { satirlar, toplam: para('toplam', p.total, { adet: toplaAdet(satirlar) }) }, kategori: { satirlar: kategori, toplam: para('toplam', p.total, { adet: toplaAdet(kategori) }) } };
    }
    case 'saatlik': {
      const s = hourlyReport(range, { history: true });
      const satirlar = s.hours.filter((x) => x.orders > 0 || x.revenue > 0).map((x) => para(String(x.offset), x.revenue, { ad: `${String(x.hour).padStart(2, '0')}:00`, ...(x.nextDay ? { ertesi: true as const } : {}), adet: x.orders }));
      return { saat: { satirlar, toplam: para('toplam', s.total, { adet: toplaAdet(satirlar) }) }, dilim: { satirlar: s.parts.map((p) => para(p.key, p.revenue, { adet: p.orders })) } };
    }
    case 'hazirlama': {
      const { count, avg, median, p90 } = prepReport(range, skip).overall;
      // Kalem yoksa süre sıfır değil, yoktur
      return { ozet: { satirlar: [sayi('kalem', count), ...([['ortalama', avg], ['ortanca', median], ['p90', p90]] as const).map(([k, v]) => sure(k, count ? v : null))] } };
    }
    case 'adisyon': {
      const c = checksReport(range, null, () => false, skip);
      return { ozet: { satirlar: [sayi('liste', c.count), sayi('iptalAdisyon', c.rows.filter((o) => o.status === 'iptal').length)] } };
    }
    case 'platformlar': {
      // Komisyon bir maliyettir: kıyasta hiç yok
      const p = platformReport(range, false, range.kesim ?? simdi, skip);
      return { platform: { satirlar: p.platforms.map((x) => para(x.platform, x.revenue, { ad: x.label, adet: x.orders })), toplam: para('toplam', p.revenue, { adet: p.orders }) } };
    }
    case 'iade': {
      const r = refundReport(range, skip);
      return { ozet: { satirlar: [para('tutar', r.total), sayi('kayit', r.count)] } };
    }
    case 'personel': {
      const satirlar = staffReport(range, skip).staff.map((r) => para(r.userId, r.revenue, { ad: r.name, adet: r.orders }));
      return { kisi: { satirlar, toplam: para('toplam', satirlar.reduce((a, r) => a + r.deger!, 0), { adet: toplaAdet(satirlar) }) } };
    }
    default: {
      const l = itemListReport(range, rapor, () => false, skip);
      const tur = (['ikram', 'odenmez', 'zayi'] as const).map((k) => {
        const rows = l.rows.filter((r) => r.compKind === k);
        return para(k, rows.reduce((a, r) => a + r.value, 0), { adet: rows.reduce((a, r) => a + r.qty, 0) });
      });
      return { ...(rapor === 'ikram' ? { tur: { satirlar: tur, toplam: para('toplam', l.total, { adet: toplaAdet(tur) }) } } : { ozet: { satirlar: [para('tutar', l.total), sayi('kayit', l.count)] } }) };
    }
  }
}

/** Dönemin hangi günleri var: AsilPOS'un iş günleri, geçmiş günler ve kesimde saati bilinmediği için sayılamayan gün */
function gunler(range: Range, today: string) {
  const hist = historyFor(range, today);
  const skip = hist?.replaced ?? [];
  const kendi = db
    .select({ id: schema.businessDays.id })
    .from(schema.businessDays)
    .where(and(gte(schema.businessDays.date, range.from), lte(schema.businessDays.date, range.to), ...(skip.length ? [notInArray(schema.businessDays.date, skip)] : [])))
    .limit(1)
    .all().length;
  const kesim = range.kesim;
  const saatsizGun = kesim == null ? undefined : hist?.days.find((d) => !d.closes.length && businessDayStartMs(addDays(d.date, 1)) > kesim)?.date;
  return { skip, kendi: kendi > 0, gecmis: (hist?.days.length ?? 0) - (saatsizGun ? 1 : 0), saatsizGun };
}

function esle(a: Olcu | undefined, b: Olcu | undefined, k: { var: boolean; fark: boolean }): KiyasSatiri {
  const x = (a ?? b)!;
  // Satırı olmayan dönemde rakam sıfırdır; dönemin kendisi yoksa ya da rakam bilinmiyorsa null
  const donem = a ? a.deger : 0;
  const kiyas = !k.var ? null : b ? b.deger : 0;
  const yuzde = (p: number | null, q: number | null) => (k.fark && p != null && q != null ? farkYuzde(p, q) : null);
  const kar = a?.kar !== undefined || b?.kar !== undefined ? { donem: a ? (a.kar ?? null) : 0, kiyas: !k.var ? null : b ? (b.kar ?? null) : 0 } : null;
  return {
    key: x.key,
    ad: x.ad ?? '',
    ...(x.boy !== undefined ? { boy: x.boy } : {}),
    ...(x.grup !== undefined ? { grup: x.grup } : {}),
    ...(x.ertesi ? { ertesi: true as const } : {}),
    birim: x.birim,
    donem,
    kiyas,
    yuzde: yuzde(donem, kiyas),
    ...(x.adet !== undefined ? { donemAdet: a?.adet ?? 0, kiyasAdet: k.var ? (b?.adet ?? 0) : null } : {}),
    ...(kar ? { kar: { ...kar, yuzde: yuzde(kar.donem, kar.kiyas), ...(a?.karEksik || b?.karEksik ? { eksik: true as const } : {}) } } : {}),
  };
}

/**
 * `maliyet`: kâr satırları yalnız maliyet yetkisine; Personel'i uç denetler (server/routes/reports.ts). `ayniOkumada`:
 * dönemin raporunu aynı okumadan isteyen (CSV) burada üretir; dönem ikinci kez okunmaz, rakamlar kıyasla tutar
 */
export async function kiyasRaporu(rapor: KiyasRaporu, range: Range, mod: KiyasModu, maliyet: boolean, nowMs = Date.now(), ayniOkumada?: () => void): Promise<KiyasYaniti> {
  const today = reportToday(nowMs);
  const ayniSaat = kiyasKesimi(range, mod, today, nowMs);
  const tumGun = ayniSaat != null && KIYAS_TUM_GUN.includes(rapor);
  const kesim = tumGun ? null : ayniSaat;
  const kiyas = kiyasAraligi(range, mod, today);
  const onceki: Range = { ...kiyas, kesim };
  const [g, og] = [gunler(range, today), gunler(onceki, today)];
  const ciro = rapor === 'ciro';
  // Ciro geçmiş günü toplamıyla bilir; öbür raporların ayrıntısı yalnız AsilPOS'un günlerinde
  const durum = !(og.kendi || (ciro && og.gecmis > 0)) ? 'yok' : !ciro && (og.gecmis > 0 || og.saatsizGun || g.gecmis > 0) ? 'eksik' : 'var';
  const simdiki = tekOkumayla(() => {
    ayniOkumada?.();
    return kesit(rapor, range, maliyet, nowMs, g.skip);
  });
  let eski: Kesit | null = null;
  if (durum === 'var') {
    // Tarayıcı demosunda `setImmediate` yok (server/routes/admin.ts'deki gibi)
    await new Promise((r) => setTimeout(r, 0));
    eski = tekOkumayla(() => kesit(rapor, onceki, maliyet, nowMs, og.skip));
  }
  const bolumler: KiyasYaniti['bolumler'] = {};
  for (const [ad, b] of Object.entries(simdiki)) {
    const o = eski?.[ad];
    const k = { var: !!o && !o.eksik, fark: !b.eksik && !og.saatsizGun };
    const eskiler = new Map((k.var ? o!.satirlar : []).map((x) => [x.key, x]));
    const satirlar = b.satirlar.map((x) => esle(x, eskiler.get(x.key), k));
    const gorulen = new Set(b.satirlar.map((x) => x.key));
    // Yalnız kıyas döneminde olan satır da yazılır: toplamlar tutsun
    for (const x of eskiler.values()) if (!gorulen.has(x.key)) satirlar.push(esle(undefined, x, k));
    if (ad === 'saat') satirlar.sort((x, y) => Number(x.key) - Number(y.key));
    bolumler[ad] = { satirlar, ...(b.toplam ? { toplam: esle(b.toplam, k.var ? o!.toplam : undefined, k) } : {}) };
  }
  return { rapor, mod, donem: { from: range.from, to: range.to }, kiyas, saat: nowMs, kesim, ...(tumGun ? { tumGun: true as const } : {}), durum, ...(og.saatsizGun ? { saatsizGun: og.saatsizGun } : {}), bolumler };
}
