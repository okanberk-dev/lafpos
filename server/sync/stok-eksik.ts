import { schema, type Tx, tx } from '../db/client';
import { getSyncState, setSyncState } from '../lib/settings';
import { installedVersion } from '../lib/surum';
import { kayitliKayiplar } from '../services/stok-belge-gunlugu';
import { bekleyenTransfer } from '../services/kasa-transfer';
import { vaktiGeldi } from '../services/stok-belge-hesap';
import { arsivHizBeklemesi, arsiviOku, baglantisi, type DevirBaglami, HIZ_METNI } from './stok-devir';

/**
 * Panelin belge arşivi ile kasanın karşılaştırılması (sözleşme docs/03-ENTEGRASYON.md §4l "Eksik belgeleri geri getirme"):
 * panelde bu kasanın uyguladığı görünen, kasada olmayan belgeler. Geri getirme server/services/stok-geri-getir.ts'te.
 *
 * - **Yalnız konuşulan seviye 4'te** (çağıran bakar). Kendiliğinden üç durumda bir kez: veritabanı yedekten geri yüklendikten,
 *   kasanın derlemesi (ya da panel, şube, kasa kimliği) değiştikten sonra ve "Panelden belgeleri al"da. Başarısızsa sonraki
 *   bağlantı sorusunda, beklemesi dolunca yeniden.
 * - **Uyarı** (`eksik`) panelde gerçek stok olan her eksik belge ve kaybolan deneme belgesi içindir. Uygulandıktan sonra stoğu
 *   boşaltan bir bitirme olduysa eksik deneme belgesi uyarı vermez: temiz başlangıçtan sonra beklenen budur.
 */

const EKSIK_KEY = 'stok.eksik';
/** Pencere açıkken okunan arşiv önizlemelerde yeniden kullanılır; geri getirme her zaman yeniden okur */
const ARSIV_SAKLA_MS = 10 * 60_000;

interface EksikDurumu {
  /** Son başarılı karşılaştırmanın bağlantısı ve derlemesi */
  baglanti?: string;
  build?: number | null;
  /** Veritabanı geri yüklendi: karşılaştırma bekliyor */
  gerek?: boolean;
  /** Uyarı verilen eksik belgeler (`kaybolanlar`) */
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

/**
 * Panelde bu kasanın uyguladığı, kasada olmayan belgeler. Kasadan depo transferinin bildirimi yoldayken transferler sayılmaz:
 * panel belgeyi yazmış, numarası kasaya dönmemiş olabilir; stoğu defterdedir, geri getirmek iki kez taşırdı
 */
export function eksikler(t: Tx, belgeler: readonly ArsivBelgesi[]): ArsivBelgesi[] {
  const D = schema.stockDocsApplied;
  const uygulanan = new Set(t.select({ id: D.panelDocId }).from(D).all().map((r) => r.id));
  const yolda = bekleyenTransfer(t);
  const out = new Map(belgeler.filter((b) => b.durum === 'uygulandi' && !uygulanan.has(b.id) && !(yolda && b.tur === 'transfer')).map((b) => [b.id, b]));
  return [...out.values()];
}

/**
 * Eksik belgelerden uyarı verilenler: gerçek stok ya da stoğu boşaltan bir bitirmenin götürmediği deneme belgesi. Yalnız bu
 * veritabanının kendi kaydındaki bitirme sayılır: ondan önceki bir yedeğe dönüldüyse stok boşaltılmamıştır
 */
function kaybolanlar(t: Tx, belgeler: readonly ArsivBelgesi[], fark: number): number[] {
  const l = eksikler(t, belgeler);
  if (!l.length) return [];
  const bosaltma = Math.max(0, ...kayitliKayiplar(t).bosaltan);
  const bosaltildi = (b: ArsivBelgesi) => typeof b.uygulandi === 'string' && Date.parse(b.uygulandi) - fark <= bosaltma;
  return l
    .filter((b) => b.egitim === false || !bosaltildi(b))
    .map((b) => b.id)
    .sort((x, y) => x - y);
}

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
    const yeni: EksikDurumu = { baglanti, build: buildNow(), eksik: kaybolanlar(t, belgeler, fark ?? 0) };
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

/**
 * Deneme biterken stok boşaltıldı: silinen belgeler artık eksik sayılmaz, çağıranın işleminde. Uyarıda gerçek stok olan bir
 * belge de olabileceğinden sonraki bağlantı sorusunda yeniden karşılaştırılır
 */
export function eksikUyarisiniBosalt(): void {
  const d = oku();
  if (d.eksik?.length) setSyncState(EKSIK_KEY, { ...d, eksik: [], gerek: true } satisfies EksikDurumu);
}

/** Yönetim › Stok'un kırmızı uyarısı: eksik yoksa null */
export function eksikUyarisi(): number[] | null {
  const { eksik } = oku();
  return eksik?.length ? eksik : null;
}
