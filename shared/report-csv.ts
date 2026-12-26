/**
 * Raporların CSV'si: kasa (server/routes/reports.ts) ve AsilPOS Uzaktan (api/uzaktan.ts) aynı satırları buradan kurar.
 * Sözlükten başka içe aktarma yok (Vercel işlevi bunu çalışma anında yükler); para ve tarih biçimi shared/money.ts `tlPlain` ve
 * shared/time.ts `fmtDateTime` ile aynı (tests/uzaktan-ek-raporlar.test.ts denetler).
 *
 * Excel'in Türkçe ayarıyla açılır: noktalı virgül ayraç, virgüllü ondalık, UTF-8 BOM, CRLF satır sonu. Personelin
 * yazdığı metin formül olarak çalışmaz: =, +, -, @, sekme ya da CR ile başlayan metnin başına ' konur (OWASP "CSV
 * injection"); ; " CR ya da LF içeren hücre tırnağa alınır. Sayı ve para hücresine dokunulmaz.
 *
 * Profili varsayılan olmayan kasanın kendi listeleri (KP-18 işlem kodları) `csvBicimi(kesir)` ile yazılır: virgül ayraç,
 * noktalı ondalık, binlik ayraçsız, tarih "2026-12-11 19:20"; İngilizce ayarlı Excel sayıyı sayı olarak okur. Türkiye'nin
 * CSV'si varsayılan biçimde kalır.
 *
 * Sütun başlıkları ve sabit değerler indirenin baktığı ekranın dilinde (istekteki `dil`; `csvDili`): durum, tür, yer, ikramın
 * türü, hazır neden, "Bilinmiyor" (shared/rapor-dili.ts, ekranla aynı söz). Kişinin yazdığı metin, sayılar, tutarlar, ayraç,
 * kodlama, satır ve sütun sırası iki dilde de aynı; Türkçe dosya bayt bayt eskisi. Muhasebeye ve başka sisteme giden dosya
 * (satislar.csv) her dilde Türkçe kalır.
 */
import { cevir, type Dil, type DilAnahtari, gecerliDil, magazaAnahtari } from './dil/index.js';
import type { KiyasCsv, KiyasSatiri, KiyasYaniti } from './rapor-kiyas.js';
import { durumYazisi, hazirAdi, kalemYazisi, kisiYazisi, nedenYazisi, turYazisi, yerYazisi } from './rapor-dili.js';

/** İstekteki `dil` (ekranın dili): geçerliyse o, yoksa ya da tanınmıyorsa ucun önceki dili (`yoksa`) */
export const csvDili = (dil: string | null | undefined, yoksa: Dil = 'tr'): Dil => (gecerliDil(dil) ? dil : yoksa);

export type CsvValue = string | number | null | undefined | { kurus: number };

/** Para hücresi: "1234,50" */
export const money = (kurus: number): CsvValue => ({ kurus });

const NUMBER = new Intl.NumberFormat('tr-TR', { useGrouping: false, maximumFractionDigits: 2 });
const PLAIN = new Intl.NumberFormat('tr-TR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const DATE_TIME = new Intl.DateTimeFormat('tr-TR', { timeZone: 'Europe/Istanbul', day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });
export const csvDateTime = (ms: number) => DATE_TIME.format(new Date(ms));

/** Hücre biçimi: ayraç, sayı ve para hücresi */
export interface CsvBicim {
  ayrac: ';' | ',';
  sayi: Intl.NumberFormat;
  para: Intl.NumberFormat;
  tarih: (ms: number) => string;
}

/** Excel'in Türkçe ayarı (varsayılan; Türkiye'nin bütün CSV'leri) */
export const TR_CSV: Readonly<CsvBicim> = Object.freeze({ ayrac: ';', sayi: NUMBER, para: PLAIN, tarih: csvDateTime });

const ISO_PARCA = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Istanbul', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
const isoTarihSaat = (ms: number) => {
  const p = Object.fromEntries(ISO_PARCA.formatToParts(new Date(ms)).map((x) => [x.type, x.value]));
  return `${p.year}-${p.month}-${p.day} ${p.hour}:${p.minute}`;
};

/** Profili varsayılan olmayan kasa: virgül ayraç, noktalı ondalık, binlik ayraçsız; para şubenin kesir hanesiyle */
export function csvBicimi(kesir: number): CsvBicim {
  return {
    ayrac: ',',
    sayi: new Intl.NumberFormat('en-US', { useGrouping: false, maximumFractionDigits: 2 }),
    para: new Intl.NumberFormat('en-US', { useGrouping: false, minimumFractionDigits: kesir, maximumFractionDigits: kesir }),
    tarih: isoTarihSaat,
  };
}

export function csvCell(v: CsvValue, b: CsvBicim = TR_CSV): string {
  if (v == null) return '';
  if (typeof v === 'number') return b.sayi.format(v);
  if (typeof v === 'object') return b.para.format(v.kurus / 100);
  const s = /^[=+\-@\t\r]/.test(v) ? `'${v}` : v;
  const tirnak = s.includes(b.ayrac) || /["\r\n]/.test(s);
  return tirnak ? `"${s.replace(/"/g, '""')}"` : s;
}

export function toCsv(rows: CsvValue[][], b: CsvBicim = TR_CSV): string {
  return '﻿' + rows.map((row) => row.map((v) => csvCell(v, b)).join(b.ayrac)).join('\r\n') + '\r\n';
}

export const CSV_TYPES = ['urunler', 'adisyonlar', 'iptal', 'ikram', 'indirim', 'saatlik', 'platformlar'] as const;
export type CsvType = (typeof CSV_TYPES)[number];

const COMP: Record<string, DilAnahtari> = { ikram: 'csv.deger.ikram', odenmez: 'csv.deger.odenmez', zayi: 'csv.deger.zayi' };

interface ProductRep {
  products: { key?: string; name: string; size: string; category: string; qty: number; revenue: number; share: number; complimentary: number; voided: number }[];
}
interface ChecksRep {
  rows: { no: number; status: string; type: string; place: string | null; openedAt: number; closedAt: number | null; waiter: string | null; qty: number; total: number; methods: string[] }[];
}
interface HourlyRep {
  hours: { hour: number; offset?: number; nextDay?: boolean; orders: number; revenue: number }[];
}
interface PlatformRep {
  platforms: {
    platform?: string;
    label: string;
    orders: number;
    revenue: number;
    avgBasket: number;
    share: number;
    discounts: number;
    platformDiscount: number;
    collectedByPlatform: number;
    collectedAtCounter: number;
    open: { orders: number; amount: number };
    missed: { rejected: number; expired: number; cancelled: number; unrecorded: number; amount: number };
    commissionPct?: number;
    commission?: number;
  }[];
}
interface ItemRep {
  rows: { id?: string; at: number; orderNo: number; place: string; name: string; qty: number; value: number; compKind: string | null; person: { kind: string; name: string } | null; reason: string | null; by: string | null; approvedBy: string | null }[];
}

/** Tek boy ürünün boyu programın kodudur (`TEK`): Türkçe dosyada kod, başka dilde ekrandaki gibi boş; boy adı olduğu gibi */
const boyYazisi = (dil: Dil, boy: string) => (dil !== 'tr' && boy === 'TEK' ? '' : boy);

/**
 * Bir CSV türünün satırları; `withCost` platformların komisyon sütunları (yalnız maliyet yetkisi, kasada). Tarih hücreleri
 * `b`'nin biçiminde (varsayılan Türkçe; başka para birimli şubede `csvBicimi`). `dil` başlıkların ve sabit değerlerin;
 * `magaza` masasız şubenin sözü (garson yerine kasiyer)
 */
export function csvRows(type: CsvType, rep: unknown, withCost = false, b: CsvBicim = TR_CSV, dil: Dil = 'tr', magaza = false): CsvValue[][] {
  const basliklar = (...k: DilAnahtari[]) => k.map((x) => cevir(dil, magazaAnahtari(x, magaza)));
  if (type === 'urunler') {
    const r = rep as ProductRep;
    return [basliklar('csv.urunler.urun', 'csv.urunler.boy', 'csv.urunler.kategori', 'csv.adet', 'csv.ciro', 'csv.urunler.pay', 'csv.urunler.ikramAdet', 'csv.urunler.iptalAdet'), ...r.products.map((p) => [p.name, boyYazisi(dil, p.size), p.category, p.qty, money(p.revenue), p.share, p.complimentary, p.voided])];
  }
  if (type === 'adisyonlar') {
    const r = rep as ChecksRep;
    return [basliklar('csv.adisyonlar.no', 'csv.adisyonlar.durum', 'csv.tur', 'csv.yer', 'csv.adisyonlar.acilis', 'csv.adisyonlar.kapanis', 'csv.adisyonlar.garson', 'csv.adet', 'csv.tutar', 'csv.adisyonlar.odeme'), ...r.rows.map((o) => [o.no, durumYazisi(dil, o.status), turYazisi(dil, o.type), o.place ?? '', b.tarih(o.openedAt), o.closedAt ? b.tarih(o.closedAt) : '', o.waiter ?? '', o.qty, money(o.total), o.methods.map((m) => hazirAdi(dil, 'odeme', m)).join(', ')])];
  }
  if (type === 'saatlik') {
    // İş günü sırasıyla: 05:00'ten başlar, gece yarısından sonraki saatler, gün uzadıysa ertesi günün saatleri en sonda
    const r = rep as HourlyRep;
    return [basliklar('csv.saatlik.saat', 'csv.saatlik.adisyon', 'csv.ciro'), ...r.hours.map((h) => {
      const saat = `${String(h.hour).padStart(2, '0')}:00`;
      return [h.nextDay ? cevir(dil, 'csv.deger.ertesiGun', { saat }) : saat, h.orders, money(h.revenue)];
    })];
  }
  if (type === 'platformlar') {
    // Komisyon sütunları yalnız maliyet yetkisine (ekrandaki gibi); kaçan tutar müşterinin ödeyeceği, ciroya girmez
    const r = rep as PlatformRep;
    return [
      basliklar(
        'csv.platformlar.platform', 'csv.platformlar.siparis', 'csv.ciro', 'csv.platformlar.ortSepet', 'csv.platformlar.ciroPayi', 'csv.platformlar.restoranIndirimi',
        'csv.platformlar.platformKampanyasi', 'csv.platformlar.platformdaTahsil', 'csv.platformlar.kasadaTahsil', 'csv.platformlar.acikSiparis', 'csv.platformlar.acikTutar',
        'csv.platformlar.reddedilen', 'csv.platformlar.suresiDolan', 'csv.platformlar.iptal', 'csv.platformlar.alinmadi', 'csv.platformlar.kacanTutar',
        ...(withCost ? (['csv.platformlar.komisyonOrani', 'csv.platformlar.tahminiKomisyon'] as const) : []),
      ),
      ...r.platforms.map((p) => [
        p.label,
        p.orders,
        money(p.revenue),
        money(p.avgBasket),
        p.share,
        money(p.discounts),
        money(p.platformDiscount),
        money(p.collectedByPlatform),
        money(p.collectedAtCounter),
        p.open.orders,
        money(p.open.amount),
        p.missed.rejected,
        p.missed.expired,
        p.missed.cancelled,
        p.missed.unrecorded,
        money(p.missed.amount),
        ...(withCost ? [p.commissionPct ?? 0, money(p.commission ?? 0)] : []),
      ]),
    ];
  }
  // İkram listesinde tür (ikram, ödenmez, zayi) Excel'de süzülebilsin; ödenmezde kimin adına yazıldığı Kişi sütununda
  const r = rep as ItemRep;
  const kind = type === 'ikram';
  return [
    basliklar('csv.kalem.zaman', 'csv.adisyon', 'csv.yer', 'csv.urunler.urun', 'csv.adet', 'csv.tutar', ...(kind ? (['csv.tur', 'csv.kalem.kisi'] as const) : []), 'csv.kalem.neden', 'csv.kalem.yapan', 'csv.kalem.onaylayan'),
    ...r.rows.map((x) => [
      b.tarih(x.at),
      x.orderNo,
      yerYazisi(dil, x.place),
      kalemYazisi(dil, x, magaza),
      x.qty,
      money(x.value),
      ...(kind ? [COMP[x.compKind ?? 'ikram'] ? cevir(dil, COMP[x.compKind ?? 'ikram']!) : undefined, x.person ? cevir(dil, x.person.kind === 'user' ? 'csv.deger.kisiPersonel' : 'csv.deger.kisiMusteri', { ad: kisiYazisi(dil, x.person.name) }) : ''] : []),
      x.reason ? nedenYazisi(dil, x.reason, magaza) : '',
      x.by ?? '',
      x.approvedBy ?? '',
    ]),
  ];
}

const SAAT = new Intl.DateTimeFormat('tr-TR', { timeZone: 'Europe/Istanbul', hour: '2-digit', minute: '2-digit' });

/** Yalnız kıyas döneminde olan satır dönemin raporuna sıfırlarıyla eklenir: eski sütunlar onu da kendi biçimiyle yazar */
function kiyasliRapor(type: KiyasCsv, rep: unknown, satirlar: KiyasSatiri[]): { rep: ProductRep | HourlyRep | PlatformRep; anahtarlar: string[] } {
  if (type === 'urunler') {
    const r = rep as ProductRep;
    const olan = new Set(r.products.map((p) => p.key));
    const products = [...r.products, ...satirlar.filter((s) => !olan.has(s.key)).map((s) => ({ key: s.key, name: s.ad, size: s.boy ?? '', category: s.grup ?? '', qty: 0, revenue: 0, share: 0, complimentary: 0, voided: 0 }))];
    return { rep: { products }, anahtarlar: products.map((p) => p.key ?? '') };
  }
  if (type === 'saatlik') {
    const r = rep as HourlyRep;
    const olan = new Set(r.hours.map((h) => String(h.offset)));
    // Kıyas günü 24 saati aştıysa fazlası sonda, saat sırasıyla (sunucu satırları sıralı gönderir)
    const hours = [...r.hours, ...satirlar.filter((s) => !olan.has(s.key)).map((s) => ({ hour: Number(s.ad.slice(0, 2)), offset: Number(s.key), nextDay: !!s.ertesi, orders: 0, revenue: 0 }))];
    return { rep: { hours }, anahtarlar: hours.map((h) => String(h.offset)) };
  }
  const r = rep as PlatformRep;
  const olan = new Set(r.platforms.map((p) => p.platform));
  const bos = { orders: 0, revenue: 0, avgBasket: 0, share: 0, discounts: 0, platformDiscount: 0, collectedByPlatform: 0, collectedAtCounter: 0, open: { orders: 0, amount: 0 }, missed: { rejected: 0, expired: 0, cancelled: 0, unrecorded: 0, amount: 0 } };
  const platforms = [...r.platforms, ...satirlar.filter((s) => !olan.has(s.key)).map((s) => ({ ...bos, platform: s.key, label: s.ad }))];
  return { rep: { platforms }, anahtarlar: platforms.map((p) => p.platform ?? '') };
}

/**
 * Karşılaştır açıkken inen CSV: raporun kendi sütunları olduğu gibi (`csvRows`), sağında kıyas döneminin adedi ve cirosu ile
 * ciro farkı (sunucunun hazır satırları). Kıyas döneminin tarihi ve "aynı saate kadar" kesimi başlıkta; kıyasta kayıt
 * yoksa sıfır değil "Veri yok", hesaplanamayan fark boş
 */
export function kiyasCsvRows(type: KiyasCsv, rep: unknown, k: KiyasYaniti, withCost = false, b: CsvBicim = TR_CSV, dil: Dil = 'tr', magaza = false): CsvValue[][] {
  const satirlar = k.bolumler[type === 'urunler' ? 'urun' : type === 'saatlik' ? 'saat' : 'platform']?.satirlar ?? [];
  const bul = new Map(satirlar.map((s) => [s.key, s]));
  const { rep: ekli, anahtarlar } = kiyasliRapor(type, rep, satirlar);
  const [baslik, ...rows] = csvRows(type, ekli, withCost, b, dil, magaza);
  const gunler = k.kiyas.from === k.kiyas.to ? k.kiyas.from : `${k.kiyas.from} – ${k.kiyas.to}`;
  const donem = k.kesim == null ? gunler : cevir(dil, 'csv.kiyas.saatli', { donem: gunler, saat: SAAT.format(new Date(k.kesim)) });
  const yok = cevir(dil, 'csv.kiyas.veriYok');
  const adet = type === 'urunler' ? 'csv.kiyas.adet' : type === 'saatlik' ? 'csv.kiyas.adisyon' : 'csv.kiyas.siparis';
  return [
    [...baslik!, cevir(dil, adet, { donem }), cevir(dil, 'csv.kiyas.ciro', { donem }), cevir(dil, 'csv.kiyas.fark')],
    ...rows.map((row, i) => {
      const s = bul.get(anahtarlar[i]!);
      // İki dönemde de satışı olmayan satır (yalnız ikramı olan ürün, boş saat)
      if (!s) return [...row, ...(k.durum === 'var' ? [0, money(0)] : [yok, yok]), null];
      return [...row, s.kiyasAdet ?? yok, s.kiyas == null ? yok : money(s.kiyas), s.yuzde];
    }),
  ];
}

/** Denetim kaydı CSV'sinin en uzun dönemi (gün): sunucu aşanı 422 ile reddeder; ekran "Son kayıtlar"da dosyayı buna kırpar */
export const DENETIM_CSV_GUN = 92;

/**
 * Denetim kaydı ekranının "Son kayıtlar"da indireceği CSV dönemi: yüklenen en eski kayıttan bu ana. Bitiş en yeni kayıttan
 * önce olmaz (tabletin saati kasadan geride olabilir); yüklenenler DENETIM_CSV_GUN'ü aşıyorsa başlangıç son DENETIM_CSV_GUN
 * güne kırpılır (`kirpildi`: ekran söyler). Kayıtlar yeniden eskiye sıralı
 */
export function denetimCsvAraligi(enYeni: number, enEski: number, simdi: number): { from: number; to: number; kirpildi: boolean } {
  const to = Math.max(simdi, enYeni);
  const sinir = to - DENETIM_CSV_GUN * 86_400_000;
  return { from: Math.max(enEski, sinir), to, kirpildi: enEski < sinir };
}
