import { and, asc, eq, inArray, isNotNull, isNull, lt, lte, ne, or } from 'drizzle-orm';
import type { Tx } from '../../server/db/client';
import { outbox as O } from '../../server/db/schema';

/**
 * 0.105.0'ın giden kutusu kuralları, olduğu gibi (server/sync/stok-belgesi.ts `gonder` ve `olaylariGonder`'in seçimi ve
 * okunamayan kaydı kapatması, server/services/stok-belgesi.ts `kayitYaz`'ın temizliği, server/sync/catch-up.ts
 * `releaseBackoff`, server/services/deneme.ts'in sildiği kayıtlar). Yeni sürümün yazdığı bir kayıt o sürüme dönülünce ne
 * olur: tests/stok-devir.test.ts. Dosya bugünkü koda uydurulmaz: o sürümün davranışını sabitler
 */
const STOK_BELGE_HEDEF = 'lafmaliyet-stok-belge';
const OLAY_TURU = 'olaylar';
const PARK_MS = 365 * 86400_000;
const SAKLA_MS = 90 * 86400_000;
const BACKOFF_MAX_MS = 6 * 3600_000;

/** `gonder`: gönderilecek bildirimler; okunamayan kayıt bir yıl bekletilir. Dönen: isteğe dönüşen kayıtlar */
export function eskiGonder(t: Tx, now: number): number[] {
  const due = t
    .select()
    .from(O)
    .where(and(eq(O.target, STOK_BELGE_HEDEF), ne(O.kind, OLAY_TURU), isNull(O.sentAt), lte(O.nextAttemptAt, now)))
    .orderBy(asc(O.id))
    .limit(20)
    .all();
  const giden: number[] = [];
  for (const row of due) {
    const k = row.payload as { yol?: string; govde?: unknown } | null;
    if (row.kind !== 'ozet' && (!k || typeof k !== 'object' || !k.govde || !['sonuc', 'durum', 'uygulandi'].includes(k.yol!))) {
      t.update(O).set({ lastError: 'Kayıt okunamadı', nextAttemptAt: now + PARK_MS, response: { reddedildi: true } }).where(eq(O.id, row.id)).run();
      continue;
    }
    giden.push(row.id);
  }
  const olaylar = t
    .select()
    .from(O)
    .where(and(eq(O.target, STOK_BELGE_HEDEF), eq(O.kind, OLAY_TURU), isNull(O.sentAt), isNull(O.response)))
    .orderBy(asc(O.id))
    .limit(1000)
    .all();
  return [...giden, ...olaylar.map((r) => r.id)];
}

/** `kayitYaz`: her yeni kayıtta, saklama süresini geçen kayıtların temizliği */
export function eskiTemizlik(t: Tx, now: number): void {
  t.delete(O)
    .where(and(eq(O.target, STOK_BELGE_HEDEF), or(isNotNull(O.sentAt), and(eq(O.kind, OLAY_TURU), isNotNull(O.response))), lt(O.createdAt, now - SAKLA_MS)))
    .run();
}

/** `releaseBackoff`: internet dönünce, bir hatadan sonra bekleyen kayıtlar beklemeden denenir */
export function eskiInternetDonusu(t: Tx, now: number): void {
  const ids = t
    .select({ id: O.id, target: O.target })
    .from(O)
    .where(and(isNull(O.sentAt), isNotNull(O.lastError), lte(O.nextAttemptAt, now + BACKOFF_MAX_MS + 60_000)))
    .all()
    .map((r) => r.id);
  if (ids.length) t.update(O).set({ nextAttemptAt: now }).where(inArray(O.id, ids)).run();
}

/** `finishDeneme`: deneme bitince silinen giden kutusu kayıtları */
export function eskiDenemeBitisi(t: Tx): void {
  t.delete(O).where(eq(O.target, 'lafmaliyet')).run();
}
