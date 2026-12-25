import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { COMP_LABEL } from '@shared/comp';
import { type DilAnahtari, en, tr } from '@shared/dil';
import { HISTORY_DAY_LABEL } from '@shared/gecmis';
import { anMetni, gunSatirlari } from '@shared/gun-durumu';
import { ORDER_TYPE_LABEL } from '@shared/labels';
import { emptyCompareText, untilNowEmptyText } from '../src/lib/compareText';
import { staleCostsText } from '../src/lib/lafmaliyet';
import { fmtShortDate, hourTitle, PERIOD_LABELS, type PeriodKey, periodLabel } from '../src/lib/period';
import { ayAdi, gunAy, gunEtiketi, haftaGunu, kisaGun, sayi, tarihSaat, yuzde } from '../src/lib/rapor-bicim';
import { lossParts, previousLabel, previousShort } from '../src/lib/reportLabels';

/**
 * İngilizce mağazada Raporlar, Genel bakış ve Patron ekranları (KS36). Metinler sözlükte (`rapor.`, `genel.`,
 * `patron.`); Türkçesi eski metnin harfi harfine aynısı (Türkçe çizim önceki sürümle bayt bayt aynı, geçici aynılık
 * koşusu PR'da), İngilizcesinde Türkçe harf yok, yer tutucular aynı. Tarih ve sayı ekranın dilinde (İngilizcede en-GB),
 * para şubenin para biriminde değişmeden. Bilerek Türkçe kalan: sunucunun yazdığı veri (ödeme türlerinin ve satış
 * kanallarının adları, uyarı başlıkları, kurulum adımları), CSV başlıkları ve dışa aktarılan listenin sütun adları
 */
const root = join(__dirname, '..');
const read = (p: string) => readFileSync(join(root, p), 'utf8');
const TURKCE_HARF = /[çğıöşüÇĞİÖŞÜ]/;
const ONEKLER = ['rapor.', 'genel.', 'patron.'];
const anahtarlar = (Object.keys(tr) as DilAnahtari[]).filter((k) => ONEKLER.some((o) => k.startsWith(o)));
/** İngilizcesi bilerek Türkçe harfli: dışa aktarılan listenin sütun adları (CSV başlıkları değişmez) */
const TURKCE_KALAN: DilAnahtari[] = ['rapor.aktarim.sutunlarDeger'];

describe('sözlük', () => {
  it('üç ekranın her anahtarının İngilizcesi var, Türkçe harf yok, yer tutucular aynı', () => {
    expect(anahtarlar.length).toBeGreaterThan(500);
    const yt = (x: string) => [...x.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();
    for (const k of anahtarlar) {
      expect(en[k], k).toBeTruthy();
      if (!TURKCE_KALAN.includes(k)) expect(en[k]!, k).not.toMatch(TURKCE_HARF);
      expect(yt(en[k]!), k).toEqual(yt(tr[k]));
    }
    // Dışa aktarılan listenin sütunları Türkçe kalır; İngilizcesi bunu söyler
    expect(en['rapor.aktarim.sutunlarDeger']).toContain(tr['rapor.aktarim.sutunlarDeger']);
  });

  it('Türkçesi ortak sabitlerle aynı: dönemler, geçmiş günün adı, satış türleri, ciro dışı türler, gün dilimleri', () => {
    for (const k of Object.keys(PERIOD_LABELS) as PeriodKey[]) {
      expect(periodLabel(k), k).toBe(PERIOD_LABELS[k]);
      expect(periodLabel(k, 'en'), k).toBe(en[`rapor.donem.${k}`]);
    }
    expect(tr['rapor.gecmisGun']).toBe(HISTORY_DAY_LABEL);
    for (const [k, v] of Object.entries(ORDER_TYPE_LABEL)) expect(tr[`acikSatis.tur.${k as keyof typeof ORDER_TYPE_LABEL}`], k).toBe(v);
    expect(tr['rapor.comp.odenmez']).toBe(COMP_LABEL.odenmez);
    expect(tr['rapor.comp.zayi']).toBe(COMP_LABEL.zayi);
    // Sunucunun gün dilimi adları (server/services/reports.ts `PARTS`)
    const sunucu = read('server/services/reports.ts');
    for (const k of ['sabah', 'ogle', 'aksam', 'gece'] as const) expect(sunucu, k).toContain(`{ key: '${k}', label: '${tr[`rapor.dilim.${k}`]}'`);
  });
});

describe('tarih ve sayı ekranın dilinde', () => {
  const ms = Date.UTC(2026, 11, 18, 11, 30); // 18 Aralık 2026 14:30 İstanbul

  it('Türkçede eskisinin aynısı', () => {
    expect(kisaGun('2026-12-18', 'tr')).toBe(fmtShortDate('2026-12-18'));
    expect(gunAy('2026-12-18', 'tr')).toBe('18 Aralık');
    expect(ayAdi('2026-12-01', 'tr')).toBe('Aralık');
    expect(haftaGunu('2026-12-18', 'tr')).toBe('Cuma');
    expect(sayi(1234.5, 'tr')).toBe('1.234,5');
    expect(yuzde(12.5, 'tr')).toBe('%12,5');
  });

  it('İngilizcede en-GB: gün ay sırası, nokta ondalık, yüzde arkada', () => {
    expect(kisaGun('2026-12-18', 'en')).toBe('18 Dec');
    expect(gunAy('2026-12-18', 'en')).toBe('18 December');
    expect(gunEtiketi('2026-12-18', 'en')).toMatch(/^Friday,? 18 December$/);
    expect(ayAdi('2026-12-01', 'en')).toBe('December');
    expect(haftaGunu('2026-12-18', 'en')).toBe('Friday');
    expect(sayi(1234.5, 'en')).toBe('1,234.5');
    expect(yuzde(12.5, 'en')).toBe('12.5%');
    expect(tarihSaat(ms, 'en')).toMatch(/^18\/12\/2026,? 14:30$/);
    expect(anMetni(ms, ms + 60_000, 'en')).not.toMatch(TURKCE_HARF);
  });
});

describe('yardımcılar İngilizcede', () => {
  it('kıyas etiketi, kayıp dökümü, saat ipucu, maliyet uyarısı', () => {
    const tl = (n: number) => `₺${n}`;
    expect(previousShort('geçen haftanın aynı günleri', undefined, 'en')).toBe('1 week ago');
    expect(previousShort('2 hafta önceki aynı günler, aynı saate kadar', undefined, 'en')).toBe('2 weeks ago, up to this time');
    expect(previousShort('önceki ayın aynı günleri', { from: '2026-11-01', to: '2026-11-30' }, 'en')).toBe('Previous month');
    expect(previousLabel('geçen haftanın aynı günleri, aynı saate kadar', 'en')).toBe('the same days last week, up to the same time');
    expect(previousLabel('geçen haftanın aynı günleri', 'tr')).toBe('geçen haftanın aynı günleri');
    expect(lossParts({ discounts: 10, complimentary: 30, odenmez: 5, zayi: 5, voided: 7 }, tl, 'en')).toBe('Discounts ₺10 · complimentary ₺20 · no charge ₺5 · write-off ₺5 · voided ₺7');
    expect(lossParts({ discounts: 10, complimentary: 30, odenmez: 5, zayi: 5, voided: 7 }, tl)).toBe('İndirim ₺10 · ikram ₺20 · ödenmez ₺5 · zayi ₺5 · iptal ₺7');
    expect(hourTitle(1, true, 'en')).toBe('01:00 · next day');
    expect(hourTitle(1, true)).toBe('01:00 · ertesi gün');
    const now = Date.UTC(2026, 11, 18, 12);
    const eski = staleCostsText(now - 30 * 86_400_000, now, 'en');
    expect(eski).toBeTruthy();
    expect(eski!).not.toMatch(TURKCE_HARF);
    expect(staleCostsText(now - 30 * 86_400_000, now)).toMatch(/^Maliyetler \d+ gün önce alındı/);
  });

  it('Patron ekranının kıyas ve gün satırları', () => {
    const now = Date.UTC(2026, 11, 18, 11, 30); // 14:30 İstanbul
    const bos = { netSales: 0, receipts: 0 } as NonNullable<Parameters<typeof emptyCompareText>[0]['value']>;
    const dolu = { netSales: 4250, receipts: 9 } as NonNullable<Parameters<typeof emptyCompareText>[0]['value']>;
    expect(emptyCompareText({ value: bos, full: bos }, 'live', now, 'en')).toBe(en['patron.kiyas.satisYok']);
    expect(emptyCompareText({ value: bos, full: bos }, 'live', now)).toBe('satış yok');
    const en1 = untilNowEmptyText({ value: bos, full: dolu }, 'live', now, 'en')!;
    expect(en1).toMatch(/^Until 14:30/);
    expect(en1).not.toMatch(TURKCE_HARF);
    expect(untilNowEmptyText({ value: bos, full: dolu }, 'live', now)).toMatch(/^14:30'a kadar satış yoktu · gün sonu /);
    const g = gunSatirlari({ so: now - 60_000, ac: now - 3_600_000, gs: { at: now - 86_400_000, z: 3, d: '2026-12-17' } }, { gunAcik: true, now, at: now - 600_000, bag: 'eski', dil: 'en' })!;
    for (const v of [g.ana, g.onceki, g.eski]) {
      expect(v).toBeTruthy();
      expect(v!).not.toMatch(TURKCE_HARF);
    }
    expect(g.ana).toContain('since 13:30');
    expect(gunSatirlari({ so: now - 60_000, ac: now - 3_600_000 }, { gunAcik: true, now, at: now, bag: 'canli' })!.ana).toContain("13:30'dan beri");
  });
});

describe('kaynak', () => {
  /** Yorumlar ve ayıklanan satırlar dışında Türkçe harfli satır */
  const turkceSatirlar = (kod: string, haric: RegExp[] = []) =>
    kod
      .replace(/\{\/\*[\s\S]*?\*\/\}/g, '')
      .replace(/\/\*[\s\S]*?\*\//g, '')
      .split('\n')
      .map((l) => l.replace(/(^|[^:'"`])\/\/.*$/, '$1'))
      .filter((l) => TURKCE_HARF.test(l) && !haric.some((r) => r.test(l)));

  it('çevrilen dosyalarda yorum dışında Türkçe metin kalmadı', () => {
    for (const f of [
      'src/pages/admin/OverviewAdmin.tsx',
      'src/pages/patron/PatronPage.tsx',
      'src/pages/patron/KiyasDokum.tsx',
      'src/pages/patron/KeelPanel.tsx',
      'src/components/admin/SetupCard.tsx',
      'src/components/charts.tsx',
      'src/components/GunSatiri.tsx',
      'src/lib/compareText.ts',
      'src/lib/rapor-bicim.ts',
      'shared/gun-durumu.ts',
    ]) {
      expect(turkceSatirlar(read(f)), f).toEqual([]);
    }
    // Ödeme gruplarının adı sunucunun verisiyle eşleşir (ekranda sözlükten); sunucunun kıyas adı kalıpla okunur
    expect(turkceSatirlar(read('src/pages/patron/TodayStats.tsx'), [/label: '(Yemek kartı|Diğer)'/])).toEqual([]);
    // İade iptalinin sunucunun yazdığı neden öneki (veri) tanınıp ekran dilinde yazılır
    expect(turkceSatirlar(read('src/pages/reports/ReportsPage.tsx'), [/^const REFUND_VOID = 'İade: ';$/])).toEqual([]);
    expect(turkceSatirlar(read('src/lib/reportLabels.ts'), [/aynı saate kadar|önceki ay|geçen hafta/])).toEqual([]);
  });

  it('ekran dili Uzaktan dahil ortak çeviriden; sayı biçimi sabit tr-TR değil', () => {
    for (const f of ['src/pages/reports/ReportsPage.tsx', 'src/pages/admin/OverviewAdmin.tsx', 'src/pages/patron/PatronPage.tsx', 'src/pages/patron/KiyasDokum.tsx', 'src/pages/patron/KeelPanel.tsx']) {
      const kod = read(f);
      expect(kod, f).toMatch(/use(?:Magaza)?T\(\)/);
      expect(kod.match(/toLocaleString\('tr-TR'\)/g) ?? [], f).toEqual([]);
    }
  });
});
