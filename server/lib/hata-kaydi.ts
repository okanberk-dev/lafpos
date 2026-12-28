import { and, desc, eq, gte, sql } from 'drizzle-orm';
import { type UyariKod, uyariKoduMu } from '@shared/uyari-kodlari';
import { db, schema } from '../db/client';
import { installedVersion } from './surum';
import { sunucuSinifi, type SunucuUyarisi } from './uyari-sinifi';

/**
 * Kasaya hata kaydı (HK1): sunucunun beklenmeyen hataları (app.onError'un 500 kolu), sürecin yakalanmamış hataları
 * (`uncaughtExceptionMonitor`: Node'un çökme davranışını değiştirmez) ve kasa ekranlarının bildirdikleri (`POST /api/hata`)
 * `error_log` tablosuna yazılır. Destek ve sahip Yönetim › Hata kaydı'nda görür.
 *
 * Kurallar: kayıt hiçbir zaman hata fırlatmaz (yazılamazsa sessizce geçer: satış ve gün sonu bu yoldan etkilenmez);
 * istek gövdesi, PIN, anahtar ve kişisel veri yazılmaz; ileti, yer ve yığın kırpılır, uzun gizli görünen değerler,
 * adresteki anahtar türü sorgu değerleri, veritabanı hatasının parametreleri, e-posta, telefon ve kart numarasına
 * benzeyen diziler maskelenir (`maskele`). Aynı hata (kaynak + ileti + yer) 10 dakika içinde yeniden gelirse yeni
 * satır açılmaz, sayısı artar. En çok `HATA_KAYDI_EN_COK` satır tutulur.
 *
 * Ayrıntının ilk satırı uyarının kodu ve sürüm ("K-101 · 0.136.0"; shared/uyari-kodlari.ts), ayrı sütun değil: önceki
 * sürüme dönüş açık kalır. Satırın numarası uyarıda "kayıt 12" diye yazar.
 */

export type HataKaynagi = 'sunucu' | 'surec' | 'ekran';

export const HATA_KAYDI_EN_COK = 500;
const ILETI_EN_UZUN = 500;
const YER_EN_UZUN = 200;
const AYRINTI_EN_UZUN = 2000;
const AYRINTI_SATIR = 8;
const BIRLESTIR_MS = 10 * 60_000;

/** Ekrandan gelen bildirimin süzgeci: 10 dakikada en çok 30 kayıt (bozuk bir döngü tabloyu doldurmasın) */
const EKRAN_PENCERE_MS = 10 * 60_000;
const EKRAN_EN_COK = 30;
let ekranPencere = { bas: 0, sayi: 0 };

/** E-posta (yığındaki "işlev@http://…" satırı tutulmaz: alan adında nokta ister) */
const EPOSTA = /[A-Za-z0-9._%+-]{1,64}@[A-Za-z0-9-]{1,63}(?:\.[A-Za-z0-9-]{1,63}){1,8}/g;
/**
 * Telefon ve kart numarasına benzeyen dizi: 10-19 rakam, aralarında boşluk, tire ya da parantez olabilir (0532 123 45 67,
 * +90 (532) 123-45-67, 4111 1111 1111 1111). Sürüm, IP, tarih ve yığındaki satır:sütun tutulmaz (nokta ve iki nokta böler)
 */
const RAKAM_DIZISI = /(?<!\w|\d[.:])\+?\(?\d(?:[ ()-]{0,2}\d){9,18}(?!\w|[.:]\d)/g;

/**
 * Gizli ve kişisel görünen değerleri maskeler (kayıt destekle paylaşılır): veritabanı hatasının parametreleri (Drizzle
 * "Failed query: … params: …": müşteri adı, telefon, adres, not taşıyabilir), adresteki anahtar türü sorgu değerleri ve
 * kullanıcı:parola, `Bearer`/`Basic` belirteci, e-posta, telefon ve kart numarasına benzeyen rakam dizileri ve 32
 * karakterden uzun belirteç dizileri
 */
export function maskele(metin: string): string {
  return metin
    .replace(/\bparams:[\s\S]*/gi, 'params: …')
    .replace(/([?&][\w.-]{0,40}(?:token|secret|key|sig|signature|imza|parola|password|pass|pin|anahtar|kod|auth)[\w.-]{0,40}=)[^&\s#"']*/gi, '$1…')
    .replace(/\b([a-z][a-z0-9+.-]{0,20}:\/\/)[^\s/@:]{1,256}:[^\s/@]{1,256}@/gi, '$1…@')
    .replace(/\b(Bearer|Basic)\s+[^\s"']+/gi, '$1 …')
    .replace(EPOSTA, '…@…')
    .replace(RAKAM_DIZISI, '…')
    .replace(/[A-Za-z0-9+/_=-]{32,}/g, '…');
}

const kirp = (v: unknown, n: number): string | null => {
  if (typeof v !== 'string') return null;
  const t = maskele(v.replace(/\s+$/g, '')).trim();
  if (!t) return null;
  return t.length > n ? `${t.slice(0, n - 1)}…` : t;
};

/**
 * Yığının ilk satırları. Node ve Chromium yığınında yalnız "at …" satırları: baştaki ileti (çok satırlı olabilir, ör.
 * veritabanı hatasının parametre satırı) atılır, ileti zaten ayrı alanda. Safari ve Firefox yığını yalnız satırlardan oluşur
 */
function yiginOf(stack: unknown): string | null {
  if (typeof stack !== 'string') return null;
  const satirlar = stack.split('\n').map((s) => s.trim()).filter(Boolean);
  const v8 = satirlar.filter((s) => s.startsWith('at '));
  return kirp((v8.length ? v8 : satirlar).slice(0, AYRINTI_SATIR).join('\n'), AYRINTI_EN_UZUN);
}

export interface HataGirdisi {
  kaynak: HataKaynagi;
  ileti: unknown;
  yer?: unknown;
  yigin?: unknown;
  at?: number;
  /** Uyarının kodu ve hatanın çıktığı sürüm: ayrıntının ilk satırı */
  kod?: UyariKod;
  surum?: string | null;
}

/** Sürüm adı biçimi (sekmenin bildirdiği de buradan geçer) */
const SURUM = /^\d{1,4}(?:\.\d{1,4}){1,3}(?:-[\w.]{1,16})?$/;
const surumOf = (v: unknown): string | null => (typeof v === 'string' && SURUM.test(v) ? v : null);

/** Hatayı kaydeder; hiçbir zaman fırlatmaz. Döner: satırın numarası (birleştirildiyse var olan satırınki), yazılamadıysa null */
export function hataKaydet(g: HataGirdisi): number | null {
  try {
    const ileti = kirp(g.ileti, ILETI_EN_UZUN) ?? 'Bilinmeyen hata';
    const yer = kirp(g.yer, YER_EN_UZUN);
    const surum = surumOf(g.surum);
    const ayrinti = [g.kod ? [g.kod, surum].filter(Boolean).join(' · ') : null, yiginOf(g.yigin)].filter(Boolean).join('\n') || null;
    const at = g.at ?? Date.now();
    const t = schema.errorLog;
    const ayni = db
      .select({ id: t.id })
      .from(t)
      .where(and(eq(t.kaynak, g.kaynak), eq(t.ileti, ileti), yer == null ? sql`${t.yer} is null` : eq(t.yer, yer), gte(t.sonAt, at - BIRLESTIR_MS)))
      .orderBy(desc(t.id))
      .limit(1)
      .get();
    if (ayni) {
      db.update(t).set({ sayi: sql`${t.sayi} + 1`, sonAt: at }).where(eq(t.id, ayni.id)).run();
      return ayni.id;
    }
    const r = db.insert(t).values({ at, kaynak: g.kaynak, ileti, yer, ayrinti, sonAt: at }).returning({ id: t.id }).get();
    if (r && r.id > HATA_KAYDI_EN_COK) db.delete(t).where(sql`${t.id} <= ${r.id - HATA_KAYDI_EN_COK}`).run();
    return r?.id ?? null;
  } catch {
    return null;
  }
}

/** Uyarının ekrana giden parçaları: neden kodu ve hata kaydının satırı (yazılamadıysa yok) */
export interface KayitliUyari extends SunucuUyarisi {
  kayit?: number;
}

/**
 * Sunucunun tanınmayan hatası (app.onError'un 500 kolu): yer "YÖNTEM /yol" (sorgu yazılmaz). Döner: yanıta eklenecek kod
 * (server/lib/uyari-sinifi.ts) ve kayıt numarası. `kod` verilirse kayda o yazılır (yazarkasanın K-301'i)
 */
export function sunucuHatasi(method: string, path: string, err: unknown, kod?: UyariKod): KayitliUyari {
  const e = err instanceof Error ? err : null;
  const sinif: SunucuUyarisi = kod ? { kod } : sunucuSinifi(err);
  const kayit = hataKaydet({ kaynak: 'sunucu', ileti: e ? `${e.name}: ${e.message}` : String(err), yer: `${method} ${path}`, yigin: e?.stack, kod: sinif.kod, surum: installedVersion().version });
  return { ...sinif, ...(kayit == null ? {} : { kayit }) };
}

/**
 * Ekrandan gelen bildirim (`POST /api/hata`): gövde zaten ayrıştırılmış; alan dışı her şey atılır, süzgeçten geçer. Kod
 * yalnız listedeyse, sürüm yalnız sürüm biçimindeyse yazılır. Döner: durum ve satırın numarası
 */
export function ekranHatasi(raw: unknown, now = Date.now()): { durum: 'yazildi' | 'reddedildi' | 'sinir'; kayit?: number } {
  if (!raw || typeof raw !== 'object') return { durum: 'reddedildi' };
  const b = raw as { ileti?: unknown; yer?: unknown; yigin?: unknown; kod?: unknown; surum?: unknown };
  if (typeof b.ileti !== 'string' || !b.ileti.trim()) return { durum: 'reddedildi' };
  if (now - ekranPencere.bas > EKRAN_PENCERE_MS) ekranPencere = { bas: now, sayi: 0 };
  if (ekranPencere.sayi >= EKRAN_EN_COK) return { durum: 'sinir' };
  ekranPencere.sayi++;
  // Yer yalnız sayfa yolu: sorgu ve parça atılır (adreste kimlik ya da arama metni olabilir)
  const yer = typeof b.yer === 'string' ? b.yer.split(/[?#]/)[0] : null;
  const kayit = hataKaydet({ kaynak: 'ekran', ileti: b.ileti, yer, yigin: b.yigin, at: now, kod: uyariKoduMu(b.kod) ? b.kod : 'K-901', surum: surumOf(b.surum) });
  return kayit == null ? { durum: 'reddedildi' } : { durum: 'yazildi', kayit };
}

/** Testler için: ekran süzgecini sıfırlar */
export function ekranSuzgeciniSifirla(): void {
  ekranPencere = { bas: 0, sayi: 0 };
}

export interface HataSatiri {
  id: number;
  at: number;
  sonAt: number;
  sayi: number;
  kaynak: HataKaynagi;
  ileti: string;
  yer: string | null;
  ayrinti: string | null;
}

/** Son kayıtlar (en yeni üstte) ve son 24 saatteki sayı */
export function hataListesi(limit = 100, now = Date.now()): { satirlar: HataSatiri[]; son24: number } {
  const t = schema.errorLog;
  const satirlar = db.select().from(t).orderBy(desc(t.sonAt), desc(t.id)).limit(Math.max(1, Math.min(limit, HATA_KAYDI_EN_COK))).all() as HataSatiri[];
  const son24 = db
    .select({ n: sql<number>`coalesce(sum(${t.sayi}), 0)` })
    .from(t)
    .where(gte(t.sonAt, now - 86_400_000))
    .get();
  return { satirlar, son24: Number(son24?.n ?? 0) };
}
