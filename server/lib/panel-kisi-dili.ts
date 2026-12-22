import { eq } from 'drizzle-orm';
import { type Dil, gecerliDil } from '@shared/dil';
import { db, schema } from '../db/client';
import { getSyncState, setSyncState } from './settings';

/**
 * Panel hesabının dili (docs/03-ENTEGRASYON.md §4.8 "Kişi dilleri"). Kasadaki kişi Asil yönetim panelinin personel
 * kaydına bağlıysa ve o kaydın panel hesabında dil seçiliyse, dil bağlantı sorusunun yanıtındaki `kisiDilleri:
 * { "s:<id>": "tr"|"en" }` alanıyla gelir (yeni istek yok; server/sync/baglanti-dagitim.ts) ve `sync_state`'te
 * (`panel.kisiDilleri`) durur. Kişinin kasadaki kendi seçimi (`users.dil`) hep önce gelir. Ad gelmez, yalnız kimlik.
 *
 * Kişi her istekte kaydından kurulduğu için (`toAuthUser`) harita bellektedir: istek başına sorgu yok. Yeni değer
 * kişinin sonraki açılışında ya da girişinde görünür; açık ekranın dili iş ortasında değişmez, olay yayılmaz.
 */

const KEY = 'panel.kisiDilleri';
/** Panelin personel kimliği (server/sync/lafmaliyet-personel.ts `STAFF_REF`; o modül bu katmandan çağrılmaz) */
const KIMLIK = /^s:[1-9]\d{0,8}$/;
export const KISI_DILLERI_MAX = 500;

/**
 * Yanıtın `kisiDilleri` alanı (saf). Yanıt geçerli değilse ya da alan yoksa (göndermeyen panel) null: eldeki değer
 * kalır. Boş nesne "kimsenin dili yok" demektir; geçersiz satır atlanır
 */
export function kisiDilleriniOku(json: unknown): Record<string, Dil> | null {
  if (!json || typeof json !== 'object' || (json as { ok?: unknown }).ok !== true) return null;
  const alan = (json as { kisiDilleri?: unknown }).kisiDilleri;
  if (!alan || typeof alan !== 'object' || Array.isArray(alan)) return null;
  const out: Record<string, Dil> = {};
  let n = 0;
  for (const [ref, dil] of Object.entries(alan)) {
    if (n >= KISI_DILLERI_MAX) break;
    if (!KIMLIK.test(ref) || !gecerliDil(dil)) continue;
    out[ref] = dil;
    n++;
  }
  return out;
}

let bellek: Map<string, Dil> | null = null;

function harita(): Map<string, Dil> {
  if (!bellek) {
    const kayit = getSyncState<{ diller?: unknown }>(KEY);
    bellek = new Map(Object.entries(kisiDilleriniOku({ ok: true, kisiDilleri: kayit?.diller }) ?? {}));
  }
  return bellek;
}

/** Bellekteki haritayı bırakır: sonraki okuma saklanandan (testler; kasa açılışı gibi) */
export function panelKisiDilleriniBirak(): void {
  bellek = null;
}

/** Bağlı personelin panel hesabındaki dil; bağlı değilse ya da panelde seçilmemişse yok */
export function panelKisiDili(staffRef: string | null | undefined): Dil | undefined {
  return staffRef ? harita().get(staffRef) : undefined;
}

/** Kasada kaç kişinin panel dili duruyor: bağlantı sorusundaki `kdil` (0 iken alan gitmez, soru bayt bayt aynı) */
export const panelKisiDiliSayisi = (): number => harita().size;

/** Bağlantı yanıtından saklar; aynıysa yazılmaz, boşaldıysa kayıt silinir */
export function kisiDilleriHaber(json: unknown, now = Date.now()): void {
  const yeni = kisiDilleriniOku(json);
  if (!yeni) return;
  const eski = harita();
  const girisler = Object.entries(yeni);
  if (girisler.length === eski.size && girisler.every(([ref, dil]) => eski.get(ref) === dil)) return;
  if (girisler.length) setSyncState(KEY, { diller: yeni, at: now });
  else db.delete(schema.syncState).where(eq(schema.syncState.key, KEY)).run();
  bellek = new Map(girisler);
}
