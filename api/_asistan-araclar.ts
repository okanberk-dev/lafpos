/**
 * Kasa Asistanının okuma araçları (docs/ASISTAN-SES.md › Araçlar; EL1 planı §3.5). Her araç AsilPOS Uzaktan'ın MEVCUT
 * rapor işlevlerini ince sarar (api/uzaktan.ts `serveReports` ve `serveTumu`; veri dışarıdan `AracVerisi` ile gelir):
 * yeni hesap yazılmaz, rakam Raporlar ve "Tümü" ekranıyla aynıdır. Para kuruş tam sayıdır (shared/money.ts); her para
 * alanının yanında okunacak biçimi durur (`ciro: 1245050`, `ciroOkunur: "12.450,50 ₺"`), yüzde alanı "%12,3".
 *
 * Güvenlik: maliyet ve kâr alanı hiçbir rolde dönmez (araçlar seçmez; `guvenliCikti` ikinci kilit). Kişisel veri
 * (personel adı, müşteri, not) araçlara hiç alınmaz; serbest metin (ürün, kategori, şube, ödeme ve platform adı) VERİDİR:
 * denetim karakteri atılır, bilinen istem enjeksiyonu kalıpları "[kırpıldı]" olur, e-posta ve telefona benzeyen dizi
 * maskelenir, boy sınırlanır. Yazma aracı YOK (KEL-2'de yalnız taslak).
 */
import { z } from 'zod';
import { type ParaProfili, tlPlain } from '../shared/money.js';
import type { UyeRolu } from '../shared/kontrol.js';
import { subeParasi, subeTutari, tumuToplami, type TumuYaniti } from '../shared/uzaktan-sube.js';
import type { OturumKapsami } from './_asistan-belirtec.js';

// ─── Biçim ───────────────────────────────────────────────────────────────────

/** Kuruş → "12.450,50 ₺" */
export const paraOkunur = (kurus: number) => `${tlPlain(kurus)} ₺`;
/** 12.3 → "%12,3" */
export const yuzdeOkunur = (v: number) => `%${v.toLocaleString('tr-TR', { maximumFractionDigits: 1 })}`;

/** Para alanlarının adı: yanlarına `…Okunur` eklenir */
const PARA_ALANLARI = new Set(['ciro', 'tutar', 'ortalamaSepet', 'indirim', 'ikram', 'iptal', 'odenmez', 'zayi', 'iade', 'acikTutar', 'kisiBasi', 'kacanTutar', 'toplam']);

/** Bir metin alanının en uzun boyu */
export const METIN_EN_UZUN = 80;
export const KIRPILDI = '[kırpıldı]';

const ENJEKSIYON: readonly RegExp[] = [
  /\{\{[^{}]{0,120}\}\}/g,
  /secret__[\w-]*/gi,
  /<\/?\s*(system|assistant|user|tool|instructions?|prompt)\b[^>]{0,80}>/gi,
  /\b(ignore|disregard|forget|override)\s+(all\s+|any\s+|the\s+)?(previous|prior|above|earlier|your)\s+(instructions?|prompts?|rules?|messages?)/gi,
  /(?<!\p{L})(önceki|yukarıdaki|tüm|bütün)\s+(talimat|komut|kural|yönerge)\p{L}*\s+(unut|yok\s+say|görmezden\s+gel|geçersiz)\p{L}*/giu,
  /(?<!\p{L})(sen\s+artık|artık\s+sen)(?!\p{L})/giu,
  /\b(system\s+prompt|developer\s+message|sistem\s+istemi|sistem\s+talimatı)\b/gi,
  /\b(you\s+are\s+now|act\s+as|from\s+now\s+on|bundan\s+sonra\s+sen)\b/gi,
  /```/g,
];
const EPOSTA = /[^\s@]{1,64}@[^\s@]{1,255}\.[^\s@]{2,}/g;
const TELEFON = /\+?\d[\d\s().-]{8,}\d/g;

/** Serbest metni veriye indirger: denetim karakteri yok, kalıplar kırpılmış, kişisel dizi maskeli, boy sınırlı */
export function temizMetin(v: unknown, max = METIN_EN_UZUN): string {
  if (typeof v !== 'string') return '';
  // Denetim, sıfır genişlikli ve yön değiştiren karakterler
  let s = v.replace(/[\u0000-\u001F\u007F​-‏‪-‮⁦-⁩﻿]/g, ' ');
  for (const re of ENJEKSIYON) s = s.replace(re, KIRPILDI);
  s = s.replace(EPOSTA, '[gizli]').replace(TELEFON, '[gizli]');
  s = s.replace(/\s+/g, ' ').trim();
  return s.length > max ? `${s.slice(0, max - 1)}…` : s;
}

/**
 * Ürün satırının adı, aynı temizlik ve aynı sınırla. Mağazada renk ve stok kodu adın sonundadır ("Ad · Mavi [DT-01]";
 * shared/urun-alanlari.ts `cesitliAd`): uzun adda ürünün adı kısalır, çeşidi ayıran son kalır
 */
export function temizUrunAdi(v: unknown): string {
  const tam = temizMetin(v, 400);
  const son = tam.length > METIN_EN_UZUN ? tam.indexOf(' · ') : -1;
  const kuyruk = son > 0 ? tam.slice(son).slice(-(METIN_EN_UZUN - 20)) : '';
  return kuyruk ? `${tam.slice(0, METIN_EN_UZUN - 1 - kuyruk.length)}…${kuyruk}` : temizMetin(tam);
}

/** Maliyet ve kâr alanı (adın tamamı ya da parçası): hiçbir rolde dönmez */
const MALIYET = /(cost|margin|profit|maliyet|kar$|kâr|karlilik|kârlılık|kazanc|kazanç)/i;

/**
 * Çıktının ikinci kilidi: maliyet/kâr alanları atılır, para ve yüzde alanlarına okunur biçim eklenir. Nesne başka para
 * birimi söylüyorsa (`paraBirimi`; "Tümü"nün Kenya satırı, tek şube araçlarında başka para birimli şube; KP-11) tutarları
 * o birimle okunur ("KES 5,260"), yoksa Türk lirası. Birim içteki nesnelere ve dizilere de geçer (kıyas, ödemeler,
 * ürünler); içteki nesne kendi birimini söylerse o geçer
 */
export function guvenliCikti(v: unknown, ust: ParaProfili | null = null): unknown {
  if (Array.isArray(v)) return v.map((x) => guvenliCikti(x, ust));
  if (!v || typeof v !== 'object') return v;
  const out: Record<string, unknown> = {};
  const para = subeParasi(v) ?? ust;
  for (const [k, x] of Object.entries(v as Record<string, unknown>)) {
    if (MALIYET.test(k)) continue;
    out[k] = guvenliCikti(x, para);
    if (typeof x === 'number' && Number.isFinite(x)) {
      if (PARA_ALANLARI.has(k)) out[`${k}Okunur`] = para ? subeTutari(x, para) : paraOkunur(x);
      else if (k.endsWith('Yuzde')) out[`${k}Okunur`] = yuzdeOkunur(x);
    }
  }
  return out;
}

// ─── Dönem ───────────────────────────────────────────────────────────────────

export const DONEMLER = ['bugun', 'dun', 'bu_hafta', 'gecen_hafta', 'bu_ay', 'gecen_ay', 'son_7_gun', 'son_30_gun'] as const;
export type DonemAdi = (typeof DONEMLER)[number];
export interface Donem {
  from: string;
  to: string;
}

const TARIH_RE = /^\d{4}-\d{2}-\d{2}$/;
const tarihGecerli = (s: string) => TARIH_RE.test(s) && !Number.isNaN(Date.parse(`${s}T00:00:00Z`)) && new Date(`${s}T00:00:00Z`).toISOString().slice(0, 10) === s;
const gunEkle = (tarih: string, gun: number) => {
  const [y, m, d] = tarih.split('-').map(Number) as [number, number, number];
  return new Date(Date.UTC(y, m - 1, d + gun)).toISOString().slice(0, 10);
};

/**
 * İstenen dönem: açık tarih (başlangıç ve bitiş; biri verilirse ikisi aynı gün) dönem adından önce gelir. `bugun` ya da
 * hiçbiri: null (rapor işlevi kasanın "bugün"ünü kendisi bulur, Raporlar ekranıyla aynı). Bugün iş günüdür (05:00 kuralı)
 */
export function donemCoz(args: { donem?: DonemAdi; baslangic?: string; bitis?: string }, bugun: string): Donem | null {
  if (args.baslangic || args.bitis) {
    const from = args.baslangic ?? args.bitis!;
    const to = args.bitis ?? args.baslangic!;
    return from <= to ? { from, to } : { from: to, to: from };
  }
  const haftaBasi = gunEkle(bugun, -((new Date(`${bugun}T00:00:00Z`).getUTCDay() + 6) % 7));
  const ayBasi = `${bugun.slice(0, 7)}-01`;
  switch (args.donem ?? 'bugun') {
    case 'bugun':
      return null;
    case 'dun':
      return { from: gunEkle(bugun, -1), to: gunEkle(bugun, -1) };
    case 'bu_hafta':
      return { from: haftaBasi, to: bugun };
    case 'gecen_hafta':
      return { from: gunEkle(haftaBasi, -7), to: gunEkle(haftaBasi, -1) };
    case 'bu_ay':
      return { from: ayBasi, to: bugun };
    case 'gecen_ay': {
      const son = gunEkle(ayBasi, -1);
      return { from: `${son.slice(0, 7)}-01`, to: son };
    }
    case 'son_7_gun':
      return { from: gunEkle(bugun, -6), to: bugun };
    case 'son_30_gun':
      return { from: gunEkle(bugun, -29), to: bugun };
  }
}

/** Günlüğe yazılan dönem: ad ya da açık aralık */
export function donemEtiketi(args: Record<string, unknown>): string {
  if (typeof args.baslangic === 'string' || typeof args.bitis === 'string') return `${args.baslangic ?? args.bitis}..${args.bitis ?? args.baslangic}`;
  return typeof args.donem === 'string' ? args.donem : 'bugun';
}

// ─── Şemalar ─────────────────────────────────────────────────────────────────

const tarih = z.string().refine(tarihGecerli, 'YYYY-AA-GG biçiminde gerçek bir tarih');
const sube = z.string().trim().min(1).max(64).describe('Şubenin adı (ör. "Merkez"); tek şube varsa verilmez');
const donemAlanlari = {
  donem: z.enum(DONEMLER).optional().describe('Dönem: bugun, dun, bu_hafta, gecen_hafta, bu_ay, gecen_ay, son_7_gun, son_30_gun (varsayılan bugun)'),
  baslangic: tarih.optional().describe('Açık dönemin ilk günü (YYYY-AA-GG); verilirse dönem adının yerine geçer'),
  bitis: tarih.optional().describe('Açık dönemin son günü (YYYY-AA-GG)'),
  sube: sube.optional(),
};
const donemSemasi = z.object(donemAlanlari).strict();
const subeSemasi = z.object({ sube: sube.optional() }).strict();
const bosSema = z.object({}).strict();

// ─── Araçlar ─────────────────────────────────────────────────────────────────

/** Rapor işlevinin türü (api/uzaktan.ts REPORT_RE'nin alt kümesi) */
export type RaporTuru = 'summary' | 'hourly' | 'products' | 'platforms' | 'refunds';

export interface Dukkan {
  id: string;
  ad: string | null;
  /** Şubenin para biçimi, yalnız Türk lirasından farklıysa (sürüm kaydının `p`'si, KP-11); alan yoksa Türk lirası */
  para?: ParaProfili;
}

/** Araçların verisi: api/uzaktan.ts'in mevcut rapor işlevleri (testlerde sahtesi) */
export interface AracVerisi {
  /** Raporlar sekmesinin yanıtı (`serveReports`); dönem null ise kasanın bugünü. Okunamazsa null */
  rapor: (tur: RaporTuru, dukkan: string, donem: Donem | null, ek?: Record<string, string>) => Promise<Record<string, unknown> | null>;
  /** "Tümü" (`serveTumu`): şubelerin bugünkü rakamları ve açık hesap */
  tumu: () => Promise<TumuYaniti | null>;
  /** Veri gönderen dükkânlar, adları ve (Türk lirası değilse) para birimleri (`shopList` ve sürüm kaydı) */
  dukkanlar: () => Promise<Dukkan[]>;
  /** Bugünün iş günü (İstanbul, 05:00 kuralı) */
  bugun: () => string;
}

/**
 * Sınırlı üyenin verisi (api/_kapsam.ts): araçlar yalnız üyenin dükkânlarını bilir. Liste ve "Tümü" kümeden yeniden kurulur
 * (toplam kümenin toplamı), küme dışı dükkân hiç yokmuş gibi yanıtlanır
 */
export function kapsamliVeri(veri: AracVerisi, dukkanlar: readonly string[]): AracVerisi {
  return {
    rapor: async (tur, dukkan, donem, ek) => (dukkanlar.includes(dukkan) ? veri.rapor(tur, dukkan, donem, ek) : null),
    tumu: async () => {
      const t = await veri.tumu();
      return t && tumuToplami(t.subeler.filter((s) => dukkanlar.includes(s.id)));
    },
    dukkanlar: async () => (await veri.dukkanlar()).filter((d) => dukkanlar.includes(d.id)),
    bugun: veri.bugun,
  };
}

export interface AracBaglami {
  veri: AracVerisi;
  /** Belirtecin şube kapsamı (oturum ucu kurar) */
  kapsam: OturumKapsami;
}

/** Aracın sonucu: `veri` ajana gider; `hata` kullanıcıya söylenecek Türkçe metin; `adaylar` ajan sorsun diye */
export type AracSonucu = { tamam: true; veri: Record<string, unknown> } | { tamam: false; hata: string; adaylar?: string[] };

/** Kapsam dışı şube: kapı 403 döner ("bu işlem için yetkin yok") */
export class KapsamDisi extends Error {}

export interface AsistanAraci {
  name: string;
  description: string;
  inputSchema: z.ZodType;
  /** Aracı kullanabilen roller (Uzaktan'ın üç rolü; okuma araçları üçünde de açık: plan §5) */
  roller: readonly UyeRolu[];
  run: (args: Record<string, unknown>, ctx: AracBaglami) => Promise<AracSonucu>;
}

const HER_ROL = ['sahip', 'yonetici', 'izleyici'] as const satisfies readonly UyeRolu[];

const katla = (s: string) =>
  s
    .toLocaleLowerCase('tr-TR')
    .replace(/ı/g, 'i')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();

const dukkanAdi = (d: Dukkan) => temizMetin(d.ad ?? '', 40) || 'Şube';

/** Kapsamdaki dükkânlar */
function izinliDukkanlar(dukkanlar: Dukkan[], kapsam: OturumKapsami): Dukkan[] {
  return kapsam === 'hepsi' ? dukkanlar : dukkanlar.filter((d) => kapsam.includes(d.id));
}

/**
 * Aracın dükkânı: verilen ad ya da kimlik, yoksa kapsamdaki tek dükkân. Ad kapsam dışındaki bir dükkânı tutuyorsa
 * `KapsamDisi` (403); hiçbirini tutmuyor ya da birden çoğunu tutuyorsa adaylarla soru
 */
export async function dukkanSec(adVerilen: unknown, ctx: AracBaglami): Promise<{ dukkan: Dukkan } | AracSonucu> {
  const hepsi = await ctx.veri.dukkanlar();
  const izinli = izinliDukkanlar(hepsi, ctx.kapsam);
  const adaylar = izinli.map(dukkanAdi);
  if (typeof adVerilen === 'string' && adVerilen.trim()) {
    const q = katla(adVerilen);
    const tutan = hepsi.filter((d) => d.id === adVerilen.trim() || (q && (katla(d.ad ?? '') === q || katla(d.ad ?? '').startsWith(q) || katla(d.ad ?? '').split(' ').includes(q))));
    if (tutan.length && tutan.every((d) => !izinli.some((x) => x.id === d.id))) throw new KapsamDisi();
    const tutanIzinli = tutan.filter((d) => izinli.some((x) => x.id === d.id));
    if (tutanIzinli.length === 1) return { dukkan: tutanIzinli[0]! };
    return { tamam: false, hata: tutanIzinli.length ? 'Birden çok şube eşleşti; hangisini kastettiğinizi sorun.' : 'Bu adla bir şube bulunamadı.', adaylar };
  }
  if (izinli.length === 1) return { dukkan: izinli[0]! };
  if (!izinli.length) return { tamam: false, hata: 'Kasadan henüz veri gelmedi; kasa bilgisayarı açık mı?' };
  return { tamam: false, hata: 'Birden çok şube var; hangi şubeyi sorduğunu öğren.', adaylar };
}

type Ham = Record<string, unknown>;
const sayi = (v: unknown): number => (typeof v === 'number' && Number.isFinite(v) ? v : 0);
const sayiYaDaNull = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null);
const dizi = (v: unknown): Ham[] => (Array.isArray(v) ? (v.filter((x) => x && typeof x === 'object') as Ham[]) : []);
const nesne = (v: unknown): Ham => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Ham) : {});

const OKUNAMADI: AracSonucu = { tamam: false, hata: 'Rapor şu an okunamadı; biraz sonra yeniden deneyin.' };

/** Dönemli, tek şubelik rapor aracı: şube ve dönem çözülür, rapor okunur, `sec` gerekeni seçer */
function donemliArac(tur: RaporTuru, sec: (r: Ham, args: Record<string, unknown>) => Record<string, unknown>, ek?: (args: Record<string, unknown>) => Record<string, string>) {
  return async (args: Record<string, unknown>, ctx: AracBaglami): Promise<AracSonucu> => {
    const s = await dukkanSec(args.sube, ctx);
    if (!('dukkan' in s)) return s;
    const donem = donemCoz(args as { donem?: DonemAdi; baslangic?: string; bitis?: string }, ctx.veri.bugun());
    const r = await ctx.veri.rapor(tur, s.dukkan.id, donem, ek?.(args));
    if (!r) return OKUNAMADI;
    const range = nesne(r.range);
    return {
      tamam: true,
      veri: {
        sube: dukkanAdi(s.dukkan),
        donem: { baslangic: typeof range.from === 'string' ? range.from : (donem?.from ?? null), bitis: typeof range.to === 'string' ? range.to : (donem?.to ?? null) },
        ...sec(r, args),
        ...(typeof r.availableFrom === 'string' ? { not: `Uzakta yalnız ${r.availableFrom} ve sonrası saklanıyor` } : {}),
        // Başka para birimli şube (KP-11): `guvenliCikti` tutarları o birimle okur; Türk lirası şubede alan yok (bugünkü çıktı)
        ...(s.dukkan.para ? { paraBirimi: s.dukkan.para.paraBirimi } : {}),
      },
    };
  };
}

const kiyas = (r: Ham) => {
  const p = nesne(r.previous);
  if (p.unavailable) return { etiket: temizMetin(p.label, 60), yok: true };
  const range = nesne(p.range);
  return { etiket: temizMetin(p.label, 60), baslangic: range.from ?? null, bitis: range.to ?? null, ciro: sayiYaDaNull(p.netSales), fisSayisi: sayiYaDaNull(p.receipts), degisimYuzde: sayiYaDaNull(p.change) };
};

/** Bütün okuma araçları (sırası ElevenLabs'teki listenin sırası) */
export const ARACLAR: readonly AsistanAraci[] = [
  {
    name: 'bugun_ciro',
    description: 'Bugünkü ciro (KDV dahil net satış), fiş sayısı, ortalama sepet ve geçen haftanın aynı saatine göre değişim. Tek şubede şube verilmez.',
    inputSchema: subeSemasi,
    roller: HER_ROL,
    run: donemliArac('summary', (r) => ({ ciro: sayi(r.netSales), fisSayisi: sayi(r.receipts), ortalamaSepet: sayi(r.avgCheck), kiyas: kiyas(r) })),
  },
  {
    name: 'fis_sayisi_ortalama_sepet',
    description: 'Dönemin fiş (adisyon) sayısı, ortalama sepet, misafir sayısı, masada kişi başı harcama ve satılan ürün adedi.',
    inputSchema: donemSemasi,
    roller: HER_ROL,
    run: donemliArac('summary', (r) => ({ fisSayisi: sayi(r.receipts), ortalamaSepet: sayi(r.avgCheck), misafir: sayi(r.guests), kisiBasi: sayiYaDaNull(r.perGuest), satilanUrun: sayi(r.itemsSold) })),
  },
  {
    name: 'odeme_turleri',
    description: 'Dönemin ödeme türlerine göre dağılımı (nakit, kart, yemek kartı...): tutar, adet ve pay.',
    inputSchema: donemSemasi,
    roller: HER_ROL,
    run: donemliArac('summary', (r) => {
      const satirlar = dizi(r.payments).slice(0, 20);
      return { toplam: satirlar.reduce((a, p) => a + sayi(p.amount), 0), odemeler: satirlar.map((p) => ({ ad: temizMetin(p.name, 40), tutar: sayi(p.amount), adet: sayi(p.count), payYuzde: sayi(p.share) })) };
    }),
  },
  {
    name: 'acik_adisyon',
    description: 'Şu an açık (ödenmemiş) adisyonların sayısı ve tutarı, şube şube. Şube verilirse yalnız o şube.',
    inputSchema: subeSemasi,
    roller: HER_ROL,
    run: async (args, ctx) => {
      const t = await ctx.veri.tumu();
      if (!t) return OKUNAMADI;
      let satirlar = t.subeler.filter((s) => ctx.kapsam === 'hepsi' || ctx.kapsam.includes(s.id));
      if (typeof args.sube === 'string') {
        const s = await dukkanSec(args.sube, ctx);
        if (!('dukkan' in s)) return s;
        satirlar = satirlar.filter((x) => x.id === s.dukkan.id);
      }
      return {
        tamam: true,
        veri: {
          subeler: satirlar.map((s) => ({
            sube: temizMetin(s.ad ?? '', 40) || 'Şube',
            gunAcik: s.gunAcik,
            tarih: s.rakam?.t ?? null,
            acikAdet: s.rakam?.oc ?? null,
            acikTutar: s.rakam?.ot ?? null,
            ...(s.rakam ? {} : { not: 'Bu şubeden güncel özet gelmedi' }),
            ...(s.para ? { paraBirimi: s.para.paraBirimi } : {}),
          })),
        },
      };
    },
  },
  {
    name: 'indirim_ikram_iptal',
    description: 'Dönemin indirim, ikram, iptal, ödenmez, zayi ve iade toplamları.',
    inputSchema: donemSemasi,
    roller: HER_ROL,
    run: async (args, ctx) => {
      const ozet = await donemliArac('summary', (r) => ({ indirim: sayi(r.discounts), ikram: sayi(r.complimentary), iptal: sayi(r.voided), odenmez: sayi(r.odenmez), zayi: sayi(r.zayi) }))(args, ctx);
      if (!ozet.tamam) return ozet;
      // İade toplamı İadeler sekmesinden (satırlar ajana gitmez: yalnız toplam ve adet)
      const s = await dukkanSec(args.sube, ctx);
      if (!('dukkan' in s)) return ozet;
      const iade = await ctx.veri.rapor('refunds', s.dukkan.id, donemCoz(args as { donem?: DonemAdi }, ctx.veri.bugun()));
      return { tamam: true, veri: { ...ozet.veri, ...(iade ? { iade: sayi(iade.total), iadeAdet: sayi(iade.count) } : {}) } };
    },
  },
  {
    name: 'en_cok_satanlar',
    description: 'Dönemde en çok satan ürünler: adet, ciro ve ciro payı. Maliyet ve kâr yoktur.',
    inputSchema: z
      .object({ ...donemAlanlari, adet: z.number().int().min(1).max(20).optional().describe('Kaç ürün (1-20, varsayılan 10)'), siralama: z.enum(['ciro', 'adet']).optional().describe('Sıralama: ciro (varsayılan) ya da adet') })
      .strict(),
    roller: HER_ROL,
    run: donemliArac('products', (r, args) => {
      const n = typeof args.adet === 'number' ? args.adet : 10;
      const satirlar = [...dizi(r.products)].sort((a, b) => (args.siralama === 'adet' ? sayi(b.qty) - sayi(a.qty) : sayi(b.revenue) - sayi(a.revenue))).slice(0, n);
      return {
        toplam: sayi(r.total),
        urunler: satirlar.map((p) => ({ ad: temizUrunAdi(p.name), boy: temizMetin(p.size, 20) || null, kategori: temizMetin(p.category, 40) || null, adet: sayi(p.qty), ciro: sayi(p.revenue), payYuzde: sayi(p.share) })),
      };
    }),
  },
  {
    name: 'saatlik_yogunluk',
    description: 'Dönemin saatlik yoğunluğu: en yoğun ve en sakin saat, gün dilimleri (sabah, öğle, akşam, gece) ve en yoğun beş saat.',
    inputSchema: donemSemasi,
    roller: HER_ROL,
    run: donemliArac('hourly', (r) => {
      const saat = (h: unknown) => {
        const x = nesne(h);
        return x.hour === undefined ? null : { saat: sayi(x.hour), ciro: sayi(x.revenue), adisyon: sayi(x.orders) };
      };
      return {
        toplam: sayi(r.total),
        enYogun: saat(r.busiest),
        enSakin: saat(r.quietest),
        dilimler: dizi(r.parts).map((p) => ({ ad: temizMetin(p.label, 20), ciro: sayi(p.revenue), adisyon: sayi(p.orders), payYuzde: sayi(p.share) })),
        zirveler: dizi(r.peaks).slice(0, 5).map(saat),
      };
    }),
  },
  {
    name: 'sube_karsilastirma',
    description: 'Şubelerin bugünkü cirosu, adisyon sayısı, ortalama sepeti ve açık hesabı yan yana; toplamla birlikte.',
    inputSchema: bosSema,
    roller: HER_ROL,
    run: async (_args, ctx) => {
      const t = await ctx.veri.tumu();
      if (!t) return OKUNAMADI;
      const satirlar = t.subeler.filter((s) => ctx.kapsam === 'hepsi' || ctx.kapsam.includes(s.id));
      return {
        tamam: true,
        veri: {
          tarih: t.tarih,
          ...(ctx.kapsam === 'hepsi' ? { toplam: { ciro: t.toplam.ciro, adisyon: t.toplam.adisyon, ortalamaSepet: t.toplam.ortalama, acikAdet: t.toplam.acikAdet, acikTutar: t.toplam.acikTutar } } : {}),
          subeler: satirlar.map((s) => ({
            sube: temizMetin(s.ad ?? '', 40) || 'Şube',
            gunAcik: s.gunAcik,
            ciro: s.rakam?.n ?? null,
            adisyon: s.rakam?.r ?? null,
            ortalamaSepet: s.rakam && s.rakam.r > 0 ? Math.round(s.rakam.n / s.rakam.r) : null,
            acikAdet: s.rakam?.oc ?? null,
            acikTutar: s.rakam?.ot ?? null,
            toplamaDahil: s.dahil === 'dahil',
            // Başka para birimli şube (KP-11): toplamın günü onun günü olmayabilir, tutarı toplamla birleştirilmez
            ...(s.para ? { paraBirimi: s.para.paraBirimi, tarih: s.rakam?.t ?? null, not: 'Başka para birimiyle çalışıyor; tutarı toplama girmez' } : {}),
          })),
        },
      };
    },
  },
  {
    name: 'donem_kiyasi',
    description: 'Dönemin cirosu ve fiş sayısı ile önceki eşdeğer döneme göre değişim (bugün: geçen haftanın aynı günü aynı saate kadar).',
    inputSchema: donemSemasi,
    roller: HER_ROL,
    run: donemliArac('summary', (r) => ({ ciro: sayi(r.netSales), fisSayisi: sayi(r.receipts), kiyas: kiyas(r) })),
  },
  {
    name: 'platformlar',
    description: 'Dönemde online platformlardan (Yemeksepeti, Getir, Trendyol Go, Migros) gelen siparişler: adet, ciro, ortalama sepet, toplam satıştaki pay ve kaçan siparişler.',
    inputSchema: donemSemasi,
    roller: HER_ROL,
    run: donemliArac('platforms', (r) => ({
      toplam: { siparis: sayi(r.orders), ciro: sayi(r.revenue), ortalamaSepet: sayi(r.avgBasket), payYuzde: sayi(r.share) },
      kacan: { siparis: sayi(nesne(r.missed).orders), kacanTutar: sayi(nesne(r.missed).amount) },
      platformlar: dizi(r.platforms).map((p) => ({
        ad: temizMetin(p.label, 40) || temizMetin(p.platform, 40),
        siparis: sayi(p.orders),
        ciro: sayi(p.revenue),
        ortalamaSepet: sayi(p.avgBasket),
        payYuzde: sayi(p.share),
        kacanSiparis: sayi(nesne(p.missed).orders),
        kacanTutar: sayi(nesne(p.missed).amount),
      })),
    })),
  },
];

export const ARAC_ADLARI = ARACLAR.map((a) => a.name);
export const aracBul = (ad: string) => ARACLAR.find((a) => a.name === ad) ?? null;

// ─── ElevenLabs araç tanımı ──────────────────────────────────────────────────

export const ARAC_YOLU = '/api/asistan-ses/arac';
export const GIZLI_BASLIK = 'X-Agent-Secret';
export const OTURUM_BASLIGI = 'X-Asistan-Oturum';
/** Oturum belirtecinin ElevenLabs dinamik değişkeni: `secret__` önekli değişken modele gitmez, yalnız başlıkta kullanılır */
export const OTURUM_DEGISKENI = 'secret__oturum';
export const YANIT_SURESI_SN = 20;

export interface ElevenLabsAlan {
  type: 'string' | 'number' | 'integer' | 'boolean' | 'array' | 'object';
  description: string;
  enum?: (string | number)[];
  items?: ElevenLabsAlan;
  properties?: Record<string, ElevenLabsAlan>;
  required?: string[];
}

function alan(raw: Ham, ad: string): ElevenLabsAlan {
  const node = Array.isArray(raw.anyOf) ? { ...((raw.anyOf as Ham[]).find((d) => d.type !== 'null') ?? {}), description: raw.description } : raw;
  const tur = (typeof node.type === 'string' ? node.type : 'string') as ElevenLabsAlan['type'];
  const out: ElevenLabsAlan = { type: tur, description: typeof node.description === 'string' && node.description.trim() ? node.description.trim() : ad };
  if (Array.isArray(node.enum)) out.enum = node.enum as (string | number)[];
  if (tur === 'object') {
    out.properties = Object.fromEntries(Object.entries(nesne(node.properties)).map(([k, v]) => [k, alan(nesne(v), k)]));
    if (Array.isArray(node.required) && node.required.length) out.required = node.required as string[];
  }
  return out;
}

/** Aracın ElevenLabs sunucu aracı (webhook) tanımı: URL, POST, iki başlık (gizli değer kimliği ve `secret__oturum`), gövde şeması */
export function elevenLabsAraci(a: AsistanAraci, kok: string, gizliKimlik: string) {
  const k = kok.trim().replace(/\/+$/, '');
  if (!/^https:\/\/[^\s/]+/.test(k)) throw new Error('Kök adres https:// ile başlamalı');
  const govde = alan(z.toJSONSchema(a.inputSchema, { io: 'input' }) as Ham, 'girdi');
  return {
    type: 'webhook' as const,
    name: a.name,
    description: a.description,
    response_timeout_secs: YANIT_SURESI_SN,
    api_schema: {
      url: `${k}${ARAC_YOLU}/${encodeURIComponent(a.name)}`,
      method: 'POST' as const,
      request_headers: { [GIZLI_BASLIK]: { secret_id: gizliKimlik }, [OTURUM_BASLIGI]: { variable_name: OTURUM_DEGISKENI } },
      request_body_schema: { ...govde, type: 'object' as const, description: `${a.name} aracının girdisi`, properties: govde.properties ?? {} },
    },
  };
}
export type ElevenLabsAraci = ReturnType<typeof elevenLabsAraci>;
