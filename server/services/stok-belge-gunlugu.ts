import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { inArray } from 'drizzle-orm';
import { type DB, db, schema, type Tx } from '../db/client';
import { env } from '../env';

/**
 * Kasada hangi stok belgelerinin birlikte durduğunun günlüğü, veritabanının dışında (veri klasörü,
 * `geri-yukle/stok-belgeleri.json`): veritabanı bir yedeğe dönünce belgelerin ne zaman gittiği içindeki kayıttan okunamaz.
 * Eksik belgeleri geri getirme, malın yeniden yazılıp yazılmadığını buradan anlar (server/services/stok-geri-getir.ts).
 *
 * Bir **dönem** belgelerin eksilmesiyle başlar (stoğu boşaltan bitirme, yedeğe dönüş) ya da geri getirmeyle. Veritabanıyla
 * her belge uygulamasından sonra, geri getirmeden sonra ve açılışta karşılaştırılır; belge uygulanmayan kasada dosya yoktur.
 * Yazılamazsa stok işlemi durmaz: sonraki karşılaştırma aradaki değişikliği yine görür
 */
export interface BelgeDonemi {
  at: number;
  /** Dönem başlarken kasada duran belgeler */
  belgeler: number[];
  /** Dönemde uygulananlar, sırasıyla */
  sonra: number[];
}

/** Günlük başlamadan önceki kayıplar, denetim kaydından: stoğu boşaltan bitirmeler ve geri yüklemeler */
export interface EskiKayiplar {
  bosaltan: number[];
  yuklenen: number[];
}

export interface BelgeGunlugu {
  eski: EskiKayiplar;
  donemler: BelgeDonemi[];
}

const DONEM_EN_COK = 50;
const dosya = () => resolve(env.dataDir, 'geri-yukle', 'stok-belgeleri.json');
const sayilar = (x: unknown): x is number[] => Array.isArray(x) && x.every((n) => typeof n === 'number' && Number.isFinite(n));

/** Denetim kaydındaki kayıplar: bütün stok tablolarını silen "Denemeyi bitir" ve veritabanının yedekten geri yüklenmesi */
export function kayitliKayiplar(t: Tx | DB): EskiKayiplar {
  const A = schema.auditLog;
  const l = t.select({ at: A.at, action: A.action, data: A.data }).from(A).where(inArray(A.action, ['deneme.bitir', 'yedek'])).all();
  return {
    bosaltan: l.filter((r) => r.action === 'deneme.bitir' && r.data?.finalize !== true && r.data?.stokDuzeltildi !== true).map((r) => r.at),
    yuklenen: l.filter((r) => r.action === 'yedek' && r.data?.appliedAt != null && !r.data.hata).map((r) => r.at),
  };
}

/** Günlük; dosya yoksa ya da okunamıyorsa null */
export function belgeGunlugu(): BelgeGunlugu | null {
  try {
    if (!existsSync(dosya())) return null;
    const x = JSON.parse(readFileSync(dosya(), 'utf8')) as Partial<BelgeGunlugu> | null;
    const donemler = Array.isArray(x?.donemler) ? x.donemler.filter((d) => typeof d?.at === 'number' && sayilar(d.belgeler) && sayilar(d.sonra)) : [];
    if (!donemler.length || !sayilar(x?.eski?.bosaltan) || !sayilar(x?.eski?.yuklenen)) return null;
    return { eski: x.eski, donemler };
  } catch {
    return null;
  }
}

/** Günlüğü veritabanındaki belgelerle eşitler; `geriGeldi`: eklenenler yeni uygulanmadı, geri getirildi */
export function belgeGunlugunuEsitle(now = Date.now(), geriGeldi = false): void {
  try {
    const D = schema.stockDocsApplied;
    const kasada = db.select({ id: D.panelDocId }).from(D).orderBy(D.appliedAt, D.panelDocId).all().map((r) => r.id);
    const g = belgeGunlugu();
    const son = g?.donemler.at(-1);
    let donemler: BelgeDonemi[];
    if (!g || !son) donemler = [{ at: now, belgeler: kasada, sonra: [] }];
    else {
      const bilinen = new Set([...son.belgeler, ...son.sonra]);
      const yeni = kasada.filter((id) => !bilinen.has(id));
      const duran = new Set(kasada);
      if (geriGeldi) donemler = [...g.donemler, { at: now, belgeler: kasada, sonra: [] }];
      else if ([...bilinen].some((id) => !duran.has(id))) donemler = [...g.donemler, { at: now, belgeler: kasada.filter((id) => bilinen.has(id)), sonra: yeni }];
      else if (yeni.length) donemler = [...g.donemler.slice(0, -1), { ...son, sonra: [...son.sonra, ...yeni] }];
      else return;
    }
    const kayit: BelgeGunlugu = { eski: g?.eski ?? kayitliKayiplar(db), donemler: donemler.slice(-DONEM_EN_COK) };
    mkdirSync(dirname(dosya()), { recursive: true });
    writeFileSync(`${dosya()}.part`, JSON.stringify(kayit));
    renameSync(`${dosya()}.part`, dosya());
  } catch (e) {
    console.error('[stok belgesi] belge günlüğü yazılamadı', e);
  }
}
