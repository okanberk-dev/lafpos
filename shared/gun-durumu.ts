/**
 * Şubenin gün durumu: son sipariş saati, son gün sonu (saat ve Z no) ya da "Gün açık, şu saatten beri" (UZ2, sahibin isteği,
 * 30 Kasım 2026: "Uzaktan yönetimde kasa gün sonu ne zaman alındı görebileyim", "bir yerde son alınan sipariş saatini de
 * göster"). Kasa (server/services/reports.ts `patronLive`), bulut (api/uzaktan.ts) ve arayüz (src/components/GunSatiri.tsx)
 * aynı kuralı kullanır. Tarayıcıda da çalışır: Node'a özgü modül yok.
 *
 * Yeni istek ve yeni düzenli veri yok: üç bilgi kasanın zaten ittiği patron özetindedir (`lastClose` zaten vardı;
 * `lastOrderAt`, `openSince` ve `lastDayClose` yalnız ekleme) ve buluttaki sürüm kaydına (`SnapVersion.g`) o itmede
 * çıkarılır; kaydın yazımı zaten her itmede olur. Eski kasa alanı göndermez, eski Uzaktan alanı atar: alan yoksa ilgili
 * parça yazılmaz (`undefined`), "yok" bilgisi `null`'dır ("bugün sipariş yok", "hiç gün kapanmadı").
 */
// Uzaktan'ın Vercel işlevi bu dosyayı Node ESM olarak yükler: göreli yol uzantılı (tests/kontrol-sozlesme.test.ts)
import { cevir, type Dil } from './dil/index.js';
import { fmtTime, istanbulParts, TZ } from './time.js';

/** Bir kapanmış iş günü: kapanış anı, Z no ve iş günü tarihi */
export interface GunKapanisi {
  at: number;
  z: number | null;
  d: string;
}

/**
 * Şubenin gün durumu (sürüm kaydında `g`, "Tümü" yanıtında `gun`; kısa adlar Redis kaydı küçük kalsın diye).
 * `so`: bugünkü iş gününün son siparişi (ms, dakikaya yuvarlı); `gs`: son kapanan iş günü; `ac`: açık günün açılış anı.
 * `undefined` kasa bilmiyor (eski kasa), `null` bilgi var ve yok
 */
export interface SubeGunu {
  so?: number | null;
  gs?: GunKapanisi | null;
  ac?: number | null;
}

const TARIH_RE = /^\d{4}-\d{2}-\d{2}$/;
const an = (v: unknown): v is number => typeof v === 'number' && Number.isSafeInteger(v) && v > 0;

/** Siparişin kasadaki satırından yalnız bu alanlar gerekir */
export interface SiparisSatiri {
  status: string;
  closedAt: number | null;
  total: number;
  source: string;
  extOutcome?: string | null;
  extTotal?: number | null;
}

/** Sitede iptal ya da iade edilen ve başka şubenin çıkan online sipariş bu şubenin siparişi sayılmaz (`onlineCounted` ile aynı ayrım) */
const SAYILMAYAN_SONUC = new Set(['cancelled', 'refunded', 'other']);

/**
 * Bugünkü iş gününün son siparişinin anı (kapanış anı; dakikaya yuvarlı, ms): kapanmış ve tutarı olan adisyon (Fiş sayısıyla
 * aynı ölçüt). İptal edilen, birleştirilen ve hâlâ açık adisyon sayılmaz. Online ve paket platformu siparişi kapanınca
 * sayılır; sitede iptal ya da iade edilen ya da başka şubenin çıkan online sipariş sayılmaz. Hiç sipariş yoksa null.
 * Dakikaya yuvarlama (aşağı): aynı dakikadaki kapanışlar özeti değiştirmez, görünen saat zaten dakikadır
 */
export function sonSiparisAni(rows: Iterable<SiparisSatiri>): number | null {
  let last: number | null = null;
  for (const o of rows) {
    if (o.status !== 'kapali' || !an(o.closedAt)) continue;
    if (!(o.total > 0 || (o.extTotal ?? 0) > 0)) continue;
    if (o.source === 'laffogato' && o.extOutcome != null && SAYILMAYAN_SONUC.has(o.extOutcome)) continue;
    if (last == null || o.closedAt > last) last = o.closedAt;
  }
  return last == null ? null : Math.floor(last / 60_000) * 60_000;
}

function kapanis(v: unknown): GunKapanisi | null {
  if (!v || typeof v !== 'object') return null;
  const c = v as { at?: unknown; closedAt?: unknown; z?: unknown; zNo?: unknown; d?: unknown; date?: unknown };
  const at = c.closedAt ?? c.at;
  const d = c.date ?? c.d;
  const z = c.zNo ?? c.z;
  if (!an(at) || typeof d !== 'string' || !TARIH_RE.test(d)) return null;
  return { at, z: typeof z === 'number' && Number.isSafeInteger(z) ? z : null, d };
}

/**
 * Kasanın patron özetinden şubenin gün durumu (bulut itmede, arayüz tek şubede). `lastOrderAt`, `openSince`,
 * `lastDayClose` yeni kasanın alanları; `lastClose` eski kasanın da gönderdiği gün sonu kartı (yeni kasada ikisi aynı
 * günü gösterir, `lastDayClose` önce). Biçim tutmayan alan yok sayılır. Hiçbiri yoksa null
 */
export function subeGunu(patron: unknown): SubeGunu | null {
  if (!patron || typeof patron !== 'object') return null;
  const p = patron as { lastOrderAt?: unknown; openSince?: unknown; lastDayClose?: unknown; lastClose?: unknown };
  const out: SubeGunu = {};
  if (p.lastOrderAt === null || an(p.lastOrderAt)) out.so = p.lastOrderAt;
  const gs = kapanis(p.lastDayClose) ?? kapanis(p.lastClose);
  if (gs) out.gs = gs;
  else if (p.lastDayClose === null || p.lastClose === null) out.gs = null;
  if (p.openSince === null || an(p.openSince)) out.ac = p.openSince;
  return Object.keys(out).length ? out : null;
}

/** Bulutun sürüm kaydından ya da yanıttan gelen değeri doğrular (bozuk kayıt satırı bozmaz); biçim tutmazsa null */
export function gunuOku(raw: unknown): SubeGunu | null {
  if (!raw || typeof raw !== 'object') return null;
  const g = raw as { so?: unknown; gs?: unknown; ac?: unknown };
  const out: SubeGunu = {};
  if (g.so === null || an(g.so)) out.so = g.so;
  if (g.gs === null) out.gs = null;
  else if (g.gs !== undefined) {
    const k = kapanis(g.gs);
    if (k) out.gs = k;
  }
  if (g.ac === null || an(g.ac)) out.ac = g.ac;
  return Object.keys(out).length ? out : null;
}

// ─── Görünen metin ───────────────────────────────────────────────────────────

const gunAyFmt = new Intl.DateTimeFormat('tr-TR', { timeZone: TZ, day: 'numeric', month: 'short' });
const gunAyFmtEn = new Intl.DateTimeFormat('en-GB', { timeZone: TZ, day: 'numeric', month: 'short' });

/** İstanbul saatiyle: aynı takvim günündeyse yalnız saat ("22:41"), değilse tarihle ("30 Kas 23:12") */
export function anMetni(ms: number, now: number, dil: Dil = 'tr'): string {
  return istanbulParts(ms).date === istanbulParts(now).date ? fmtTime(ms) : `${(dil === 'en' ? gunAyFmtEn : gunAyFmt).format(new Date(ms))} ${fmtTime(ms)}`;
}

/** Sayının son söylenen sözcüğüne göre -dan/-den/-tan/-ten (sıfır, bir, iki, üç, dört, beş, altı, yedi, sekiz, dokuz) */
const BIR_EKI = ['dan', 'den', 'den', 'ten', 'ten', 'ten', 'dan', 'den', 'den', 'dan'] as const;
/** On, yirmi, otuz, kırk, elli */
const ON_EKI: Record<number, string> = { 10: 'dan', 20: 'den', 30: 'dan', 40: 'tan', 50: 'den' };
const sayiEki = (n: number) => (n % 10 !== 0 ? BIR_EKI[n % 10]! : n === 0 ? BIR_EKI[0] : (ON_EKI[n] ?? 'dan'));

/**
 * Saatin okunuşuna göre çıkma eki ("19:05'ten", "22:41'den", "23:12'den", "21:30'dan"): son söylenen sözcük dakikadır,
 * dakika sıfırsa saat ("19:00" → "on dokuz" → "dan")
 */
export function cikmaEki(ms: number): string {
  const p = istanbulParts(ms);
  return sayiEki(p.minute === 0 ? p.hour : p.minute);
}

export type GunBaglantisi = 'canli' | 'eski' | 'cevrimdisi';

export interface GunSatirlari {
  /** Ana satır: "Son sipariş 22:41 · Gün sonu: 30 Kas 23:12 · Z 3" ya da "… · Gün açık · 19:05'ten beri" */
  ana: string;
  /** Gün açıkken önceki gün sonu (küçük satır): "Önceki gün sonu: 30 Kas 23:12 · Z 3" */
  onceki: string | null;
  /** Kasa uzun süredir veri göndermediyse: "Kafeden son veri 22:50 · bilgi eski olabilir" */
  eski: string | null;
}

const kapanisMetni = (k: GunKapanisi, now: number, dil: Dil) => `${anMetni(k.at, now, dil)}${k.z != null ? ` · Z ${k.z}` : ''}`;

/**
 * Şubenin satırında görünen metin. `gunAcik` ve `at` (kasanın son itmesi) kasanın özetinden; `bag` ekranın kendi saatiyle
 * (`subeDurumu`): canlı değilse bilginin hangi andan olduğu açıkça yazılır. Hiçbir bilgi yoksa null (satır gösterilmez):
 * eski kasa ve eski Uzaktan'da satır yok ya da yalnız bildiği parça
 */
export function gunSatirlari(g: SubeGunu | null | undefined, o: { gunAcik: boolean; now: number; at: number; bag: GunBaglantisi; dil?: Dil }): GunSatirlari | null {
  const dil = o.dil ?? 'tr';
  if (!g) return null;
  const parcalar: string[] = [];
  if (g.so === null) parcalar.push(cevir(dil, 'patron.gun.siparisYok'));
  else if (g.so !== undefined) parcalar.push(cevir(dil, 'patron.gun.sonSiparis', { an: anMetni(g.so, o.now, dil) }));
  let onceki: string | null = null;
  if (o.gunAcik) {
    // Türkçede saatin çıkma eki sesine göre (cikmaEki); başka dilde sözlüğün kalıbı
    parcalar.push(typeof g.ac === 'number' ? cevir(dil, 'patron.gun.acikBeri', { beri: dil === 'tr' ? `${anMetni(g.ac, o.now)}'${cikmaEki(g.ac)} beri` : cevir(dil, 'patron.gun.beri', { an: anMetni(g.ac, o.now, dil) }) }) : cevir(dil, 'patron.gun.acik'));
    if (g.gs) onceki = cevir(dil, 'patron.gun.oncekiGunSonu', { kapanis: kapanisMetni(g.gs, o.now, dil) });
  } else if (g.gs) parcalar.push(cevir(dil, 'patron.gun.gunSonu', { kapanis: kapanisMetni(g.gs, o.now, dil) }));
  else if (g.gs === null) parcalar.push(cevir(dil, 'patron.gun.gunSonuYok'));
  else parcalar.push(cevir(dil, 'patron.gun.kapali'));
  // Eski kasa yalnız gün sonunu bilir; "Gün kapalı" tek başına satır olmaz (şube satırı zaten söyler)
  if (g.so === undefined && !o.gunAcik && g.gs === undefined) return null;
  const eski = o.bag === 'canli' ? null : cevir(dil, 'patron.gun.eski', { an: anMetni(o.at, o.now, dil) });
  return { ana: parcalar.join(' · '), onceki, eski };
}
