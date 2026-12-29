import { and, desc, eq, gt, isNull } from 'drizzle-orm';
import { type DB, db, schema, type Tx } from '../db/client';
import { getSyncState, setSyncState } from '../lib/settings';
import { donemsizOlcum, donemsizSon, type SaatDonemi, saatOlcumu } from './stok-belge-hesap';
import { stokAcik } from './stok';
import { defterSonu } from './stok-belgesi';

/**
 * Kasanın saat dönemleri (docs/03-ENTEGRASYON.md §4l "Kasanın saati değişirse"): panelle saat farkının ölçümleri, defterdeki
 * yerleriyle. Belgenin ve satışın sayımdan önce mi sonra mı olduğu bunlardan çıkar (`panelAnina`).
 */

/** Panel belgelerinin durumu (`sync_state`; öbür alanları server/sync/stok-belgesi.ts yazar) */
export const STOK_BELGE_DURUMU = 'stok.belgeler';

interface SaatKaydi {
  /** Son listeden ölçülen fark: panel − kasa. Panele giden anlar bununla çevrilir */
  saatFarki?: number | null;
  /** Dönemlerin bildiği son `saatFarki`: ikisi ayrıysa arada dönemleri yazmayan bir sürüm ölçmüştür */
  saatlerFarki?: number | null;
  saatler?: SaatDonemi[];
  /** Son başarılı listenin kasa saatindeki anı */
  sonBasari?: number | null;
}

const kayit = (t: Tx | DB): SaatKaydi => (t.select({ value: schema.syncState.value }).from(schema.syncState).where(eq(schema.syncState.key, STOK_BELGE_DURUMU)).get()?.value ?? {}) as SaatKaydi;

/** Ürünü kasada olmadığı için (`urun_yok`) bekleyen panel belgesi var mı; stok tutmayan kasada (kafe) hep yok */
export function urunuEksikBelgeVar(): boolean {
  const d = getSyncState<{ bekleyenler?: { neden: string }[] }>(STOK_BELGE_DURUMU);
  return !!d?.bekleyenler?.some((b) => b.neden === 'urun_yok') && stokAcik(db);
}

const donemsiz = (d: SaatKaydi) => d.saatFarki != null && d.saatFarki !== d.saatlerFarki;

/** Kasanın saatinin değişmediği dönemler, eskiden yeniye */
export function saatDonemleri(t: Tx | DB): SaatDonemi[] {
  const d = kayit(t);
  return donemsiz(d) ? donemsizOlcum(d.saatler ?? [], d.saatFarki!) : (d.saatler ?? []);
}

/** Uygulanmış son belge: defterdeki yeri */
function sonBelge(t: Tx | DB): { sira: number; belge: number } {
  const D = schema.stockDocsApplied;
  const b = t.select({ sira: D.sira, belge: D.appliedAt }).from(D).orderBy(desc(D.sira), desc(D.appliedAt)).limit(1).get();
  return { sira: b?.sira ?? 0, belge: b?.belge ?? 0 };
}

/**
 * Ölçülen farkı dönemlere işler ve saklar. `listeden` false: `saatFarki` değişmez (bağlantı sorusunun kaba ölçümü, belge
 * arşivi)
 */
export function saatOlcumuYaz(o: { fark: number; pay: number }, listeden: boolean): SaatDonemi[] {
  const d = kayit(db);
  const simdi = Date.now();
  let donemler = saatDonemleri(db);
  const son = donemler.at(-1);
  if (donemsiz(d) && son && d.sonBasari != null) {
    const M = schema.stockMoves;
    const yer = [sonBelge(db), son.ilk].reduce((x, y) => (y.sira > x.sira || (y.sira === x.sira && y.belge > x.belge) ? { sira: y.sira, belge: y.belge } : x));
    const satislar = db.select({ id: M.id, at: M.at }).from(M).where(and(gt(M.id, yer.sira), isNull(M.effectiveAt))).all();
    donemler = [...donemler.slice(0, -1), donemsizSon(son, o, { liste: d.sonBasari, simdi, belge: yer, satislar })];
  }
  const saatler = saatOlcumu(donemler, o, { ...defterSonu(db), an: simdi + o.fark });
  const saatFarki = listeden ? o.fark : (d.saatFarki ?? null);
  setSyncState(STOK_BELGE_DURUMU, { ...kayit(db), saatFarki, saatlerFarki: saatFarki, saatler });
  return saatler;
}
