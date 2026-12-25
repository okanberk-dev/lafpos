import { schema, type Tx, tx } from '../db/client';
import { getSyncState, setSyncState } from '../lib/settings';
import { installedVersion } from '../lib/surum';
import { vaktiGeldi } from '../services/stok-belge-hesap';
import { arsivHizBeklemesi, arsiviOku, baglantisi, type DevirBaglami, HIZ_METNI } from './stok-devir';

/**
 * Panelin belge arşivi ile kasanın karşılaştırılması (sözleşme docs/03-ENTEGRASYON.md §4l "Eksik belgeleri geri getirme"):
 * panelde bu kasanın uyguladığı görünen, kasada olmayan belgeler. Geri getirme server/services/stok-geri-getir.ts'te.
 *
 * - **Yalnız konuşulan seviye 4'te** (çağıran bakar). Kendiliğinden üç durumda bir kez: veritabanı yedekten geri yüklendikten,
 *   kasanın derlemesi (ya da panel, şube, kasa kimliği) değiştikten sonra ve "Panelden belgeleri al"da. Başarısızsa sonraki
 *   bağlantı sorusunda, beklemesi dolunca yeniden.
 * - **Uyarı yalnız panelde gerçek stok olan eksik belge içindir** (`eksik`). Eksik deneme belgesi uyarı vermez: temiz
 *   başlangıçtan sonra beklenen budur.
 */

const EKSIK_KEY = 'stok.eksik';
/** Pencere açıkken okunan arşiv önizlemelerde yeniden kullanılır; geri getirme her zaman yeniden okur */
const ARSIV_SAKLA_MS = 10 * 60_000;

interface EksikDurumu {
  /** Son başarılı karşılaştırmanın bağlantısı ve derlemesi */
  baglanti?: string;
  build?: string | null;
  /** Veritabanı geri yüklendi: karşılaştırma bekliyor */
  gerek?: boolean;
  /** Panelde gerçek stok olan, kasada olmayan belgeler */
  eksik?: number[];
  sonraki?: number;
  /** `sonraki` panelin `Retry-After`'ından: elle istek de bekler */
  hiz?: boolean;
  hata?: string;
}

/** Arşivdeki belge, geldiği gibi */
export type ArsivBelgesi = Record<string, unknown> & { id: number };
export interface PanelArsivi {
  baglanti: string;
  okundu: number;
  /** Panel − kasa saat farkı; arşivin bütün sayfaları için tek */
  fark: number;
  belgeler: ArsivBelgesi[];
}
export type ArsivYaniti = { ok: true; arsiv: PanelArsivi } | { ok: false; metin: string; bekle: number };

const oku = (): EksikDurumu => getSyncState<EksikDurumu>(EKSIK_KEY) ?? {};
const buildNow = () => installedVersion().build ?? null;
let son: PanelArsivi | null = null;

const arsivBelgesiMi = (x: unknown): x is ArsivBelgesi => !!x && typeof x === 'object' && !Array.isArray(x) && Number.isInteger((x as { id?: unknown }).id) && (x as { id: number }).id > 0;

/** Panelde bu kasanın uyguladığı, kasada olmayan belgeler */
export function eksikler(t: Tx, belgeler: readonly ArsivBelgesi[]): ArsivBelgesi[] {
  const D = schema.stockDocsApplied;
  const uygulanan = new Set(t.select({ id: D.panelDocId }).from(D).all().map((r) => r.id));
  const out = new Map(belgeler.filter((b) => b.durum === 'uygulandi' && !uygulanan.has(b.id)).map((b) => [b.id, b]));
  return [...out.values()];
}

const gercekEksikler = (t: Tx, belgeler: readonly ArsivBelgesi[]) =>
  eksikler(t, belgeler)
    .filter((b) => b.egitim === false)
    .map((b) => b.id)
    .sort((x, y) => x - y);

/**
 * Bu kasanın panelde uygulanmış görünen bütün belgeleri; her başarılı okuma karşılaştırmayı da yeniler. `taze` false iken
 * son 10 dakikada okunan arşiv yeniden kullanılır. Panelin `Retry-After`'ı sürerken istek atmaz
 */
export async function paneldenArsiv(b: DevirBaglami, o: { taze: boolean; now?: number }): Promise<ArsivYaniti> {
  const now = o.now ?? Date.now();
  const baglanti = baglantisi(b);
  if (!o.taze && son && son.baglanti === baglanti && Math.abs(now - son.okundu) < ARSIV_SAKLA_MS) return { ok: true, arsiv: son };
  const d = oku();
  // Aynı uca giden ayrıntı isteğinin beklemesi de geçerlidir
  const bekle = Math.max(arsivHizBeklemesi(now), d.hiz && !vaktiGeldi(d.sonraki ?? 0, now) ? d.sonraki! - now : 0);
  if (bekle > 0) return { ok: false, metin: HIZ_METNI, bekle };
  const belgeler: ArsivBelgesi[] = [];
  let fark: number | null = null;
  const r = await arsiviOku(b, null, (l, f) => {
    belgeler.push(...l.filter(arsivBelgesiMi));
    fark ??= f;
  });
  console.info(`[stok belgesi] karsilastirma arsiv=${belgeler.length}${r.ok ? '' : ` sonuc=${r.metin.slice(0, 160)}`}`);
  if (!r.ok) {
    // Son bilinen sonuç kalır: panele ulaşılamadı diye uyarı kalkmaz
    setSyncState(EKSIK_KEY, { ...oku(), sonraki: now + r.bekle, hata: r.metin, hiz: r.hiz === true } satisfies EksikDurumu);
    return { ok: false, metin: r.metin, bekle: r.bekle };
  }
  son = { baglanti, okundu: now, fark: fark ?? 0, belgeler };
  tx((t) => {
    const yeni: EksikDurumu = { baglanti, build: buildNow(), eksik: gercekEksikler(t, belgeler) };
    if (JSON.stringify(oku()) !== JSON.stringify(yeni)) setSyncState(EKSIK_KEY, yeni);
  });
  return { ok: true, arsiv: son };
}

/** Kendiliğinden karşılaştırma: gereken bir şey yoksa istek yok. `elle`: "Panelden belgeleri al" */
export async function eksikleriKarsilastir(b: DevirBaglami, elle: boolean, now: number): Promise<void> {
  const d = oku();
  const gerek = elle || d.gerek === true || d.baglanti !== baglantisi(b) || d.build !== buildNow();
  if (!gerek || (!elle && !vaktiGeldi(d.sonraki ?? 0, now))) return;
  await paneldenArsiv(b, { taze: true, now });
}

/** Veritabanı yedekten geri yüklendi: yedekten sonra uygulanan belgeler kasada olmayabilir */
export const karsilastirmaGerek = () => setSyncState(EKSIK_KEY, { ...oku(), gerek: true } satisfies EksikDurumu);

/** Belgeler geri kondu: uyarıdan düşer, çağıranın işleminde */
export function eksiktenDus(ids: ReadonlySet<number>): void {
  const d = oku();
  if (d.eksik?.length) setSyncState(EKSIK_KEY, { ...d, eksik: d.eksik.filter((id) => !ids.has(id)) } satisfies EksikDurumu);
}

/** Yönetim › Stok'un kırmızı uyarısı: eksik yoksa null */
export function eksikUyarisi(): number[] | null {
  const { eksik } = oku();
  return eksik?.length ? eksik : null;
}
