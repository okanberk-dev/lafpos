import { and, desc, eq, gte, sql } from 'drizzle-orm';
import { db, schema } from '../db/client';

/**
 * Kasaya hata kaydı (HK1): sunucunun beklenmeyen hataları (app.onError'un 500 kolu), sürecin yakalanmamış hataları
 * (`uncaughtExceptionMonitor`: Node'un çökme davranışını değiştirmez) ve kasa ekranlarının bildirdikleri (`POST /api/hata`)
 * `error_log` tablosuna yazılır. Destek ve sahip Yönetim › Hata kaydı'nda görür.
 *
 * Kurallar: kayıt hiçbir zaman hata fırlatmaz (yazılamazsa sessizce geçer: satış ve gün sonu bu yoldan etkilenmez);
 * istek gövdesi, PIN, anahtar ve kişisel veri yazılmaz; ileti, yer ve yığın kırpılır, uzun gizli görünen değerler ve
 * adresteki anahtar türü sorgu değerleri maskelenir. Aynı hata (kaynak + ileti + yer) 10 dakika içinde yeniden gelirse yeni
 * satır açılmaz, sayısı artar. En çok `HATA_KAYDI_EN_COK` satır tutulur.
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

/** Gizli görünen değerleri maskeler: adresteki anahtar türü sorgu değerleri ve 32 karakterden uzun belirteç dizileri */
export function maskele(metin: string): string {
  return metin
    .replace(/([?&](?:token|secret|key|sig|signature|imza|parola|password|pin|anahtar|kod)=)[^&\s#"']*/gi, '$1…')
    .replace(/\b(Bearer)\s+[^\s"']+/gi, '$1 …')
    .replace(/[A-Za-z0-9+/_=-]{32,}/g, '…');
}

const kirp = (v: unknown, n: number): string | null => {
  if (typeof v !== 'string') return null;
  const t = maskele(v.replace(/\s+$/g, '')).trim();
  if (!t) return null;
  return t.length > n ? `${t.slice(0, n - 1)}…` : t;
};

/** Yığının ilk satırları (ilk satır iletiyi tekrarlar: atılır) */
function yiginOf(stack: unknown): string | null {
  if (typeof stack !== 'string') return null;
  const satirlar = stack.split('\n').map((s) => s.trim()).filter(Boolean);
  const govde = satirlar[0] && !satirlar[0].startsWith('at ') ? satirlar.slice(1) : satirlar;
  return kirp(govde.slice(0, AYRINTI_SATIR).join('\n'), AYRINTI_EN_UZUN);
}

export interface HataGirdisi {
  kaynak: HataKaynagi;
  ileti: unknown;
  yer?: unknown;
  yigin?: unknown;
  at?: number;
}

/** Hatayı kaydeder; hiçbir zaman fırlatmaz. Döner: yazıldı mı (birleştirme de yazıldı sayılır) */
export function hataKaydet(g: HataGirdisi): boolean {
  try {
    const ileti = kirp(g.ileti, ILETI_EN_UZUN) ?? 'Bilinmeyen hata';
    const yer = kirp(g.yer, YER_EN_UZUN);
    const ayrinti = yiginOf(g.yigin);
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
      return true;
    }
    const r = db.insert(t).values({ at, kaynak: g.kaynak, ileti, yer, ayrinti, sonAt: at }).returning({ id: t.id }).get();
    if (r && r.id > HATA_KAYDI_EN_COK) db.delete(t).where(sql`${t.id} <= ${r.id - HATA_KAYDI_EN_COK}`).run();
    return true;
  } catch {
    return false;
  }
}

/** Sunucunun beklenmeyen hatası (app.onError'un 500 kolu): yer "YÖNTEM /yol" (sorgu yazılmaz) */
export function sunucuHatasi(method: string, path: string, err: unknown): void {
  const e = err instanceof Error ? err : null;
  hataKaydet({ kaynak: 'sunucu', ileti: e ? `${e.name}: ${e.message}` : String(err), yer: `${method} ${path}`, yigin: e?.stack });
}

/** Ekrandan gelen bildirim (`POST /api/hata`): gövde zaten ayrıştırılmış; alan dışı her şey atılır, süzgeçten geçer */
export function ekranHatasi(raw: unknown, now = Date.now()): 'yazildi' | 'reddedildi' | 'sinir' {
  if (!raw || typeof raw !== 'object') return 'reddedildi';
  const b = raw as { ileti?: unknown; yer?: unknown; yigin?: unknown };
  if (typeof b.ileti !== 'string' || !b.ileti.trim()) return 'reddedildi';
  if (now - ekranPencere.bas > EKRAN_PENCERE_MS) ekranPencere = { bas: now, sayi: 0 };
  if (ekranPencere.sayi >= EKRAN_EN_COK) return 'sinir';
  ekranPencere.sayi++;
  // Yer yalnız sayfa yolu: sorgu ve parça atılır (adreste kimlik ya da arama metni olabilir)
  const yer = typeof b.yer === 'string' ? b.yer.split(/[?#]/)[0] : null;
  return hataKaydet({ kaynak: 'ekran', ileti: b.ileti, yer, yigin: b.yigin, at: now }) ? 'yazildi' : 'reddedildi';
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
