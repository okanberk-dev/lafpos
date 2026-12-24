/**
 * Panelden stok belgesinin saf hesabı (KP-16b; sözleşme docs/03-ENTEGRASYON.md §4l "Saat ve sıra"). Veritabanına ve saate
 * bağlı değil: girdi ürünün hareketleri (işaretli adet ve **etkin an**: panelden gelen harekette `effective_at`, satış ve
 * geri alınmasında yazıldığı an `at`), çıktı beklenen, fark ve yazılacak hareket. Sunucu (server/services/stok-belgesi.ts)
 * bununla hesaplar; tests/stok-belge-hesap.test.ts sözleşmenin örnekleriyle sınar.
 *
 * - **Beklenen(t):** etkin anı t ya da öncesi olan hareketlerin toplamı. Sayımda fark = `sayilan − beklenen(t*)`; t*
 *   (ürünün ilk okutma anı) sonrasındaki satış, iade, mal kabul ve çıkış farka girmez.
 * - **Uygulama:** sayım hareketi `fark`'tır (etkin anı t*): yeni bakiye = eski bakiye + fark = sayılan + (t* sonrası
 *   hareketlerin toplamı). Böylece sayım açıkken yapılan satış da, t*'dan sonra tamamlanıp uygulanan mal kabul de kaybolmaz
 *   ve iki kez sayılmaz.
 * - **Sayılmayanları sıfırla:** hareket `−beklenen(bitti)` (etkin anı bitiş): bitişten sonraki mal kabul ve satış korunur.
 * - KP-16a defterinin satış kuralıyla tutarlıdır: satış hareketi kapanış anında yazılır ve geri alınması (iptal, iade)
 *   kendi anında ayrı artı hareket olarak; ikisi de etkin anı yazıldığı an olan harekettir.
 */

/** Hesabın gördüğü hareket: işaretli adet ve etkin an (ms, kasa saati) */
export interface BelgeHareketi {
  qty: number;
  an: number;
}

/** Hareketin etkin anı: panelden gelende `effective_at`, öbürlerinde yazıldığı an */
export const etkinAn = (m: { at: number; effectiveAt: number | null }) => m.effectiveAt ?? m.at;

/** Beklenen(t): etkin anı t ya da öncesi olan hareketlerin toplamı */
export function beklenen(hareketler: readonly BelgeHareketi[], t: number): number {
  let n = 0;
  for (const h of hareketler) if (h.an <= t) n += h.qty;
  return n;
}

/** "Hareket gördü" penceresi: t* ± 2 dakika */
export const HAREKET_PENCERESI_MS = 2 * 60_000;

/** t* ± 2 dakikada ya da ilk ve son okutma arasında etkin anı olan hareket var mı */
export function hareketGordu(hareketler: readonly BelgeHareketi[], ilk: number, son: number): boolean {
  const a = Math.min(ilk - HAREKET_PENCERESI_MS, ilk);
  const b = Math.max(ilk + HAREKET_PENCERESI_MS, son);
  return hareketler.some((h) => h.qty !== 0 && h.an >= a && h.an <= b);
}

/** Sayım satırının sonucu: t* anındaki beklenen ve fark */
export function sayimSatiri(hareketler: readonly BelgeHareketi[], sayilan: number, tYildiz: number): { beklenen: number; fark: number } {
  const b = beklenen(hareketler, tYildiz);
  return { beklenen: b, fark: sayilan - b };
}

/**
 * Aynı kasa ürününe eşlenen sayım satırları (sözleşme §4l "Eşleme"; ör. panelde iki ürün, kasada barkodu birinin, stok kodu
 * öbürünün olan tek ürün). Ürün başına **tek** fark ve tek hareket: t* satırların en erken ilk okutması, fark
 * `Σ sayılan − beklenen(t*)`. Panele giden satır değerleri toplamı bozmayacak biçimde dağıtılır: perakende kimliği en küçük
 * satır (baş) `beklenen = beklenen(t*) − öbürlerinin sayılanı` ve ürünün farkını taşır, öbürleri `beklenen = sayılan`,
 * `fark = 0`. Her satırda `fark = sayılan − beklenen`; satırların farkı toplamı ürünün farkıdır. Sıra panelin satır
 * sırasından bağımsızdır (sonuçta ve onaylı belgede aynı baş). Tek satırlı grupta `sayimSatiri`'nin aynısıdır.
 * Satırlar girişteki sırayla döner
 */
export function sayimGrubu<T extends { perakendeId: number; sayilan: number; ilk: number }>(
  hareketler: readonly BelgeHareketi[],
  satirlar: readonly T[],
): { tYildiz: number; beklenen: number; fark: number; satirlar: { satir: T; beklenen: number; fark: number }[] } {
  if (!satirlar.length) throw new Error('boş sayım grubu');
  const tYildiz = Math.min(...satirlar.map((s) => s.ilk));
  const b = beklenen(hareketler, tYildiz);
  const toplam = satirlar.reduce((n, s) => n + s.sayilan, 0);
  const fark = toplam - b;
  const bas = satirlar.reduce((x, s) => (s.perakendeId < x.perakendeId ? s : x));
  return {
    tYildiz,
    beklenen: b,
    fark,
    satirlar: satirlar.map((s) => (s === bas ? { satir: s, beklenen: b - (toplam - s.sayilan), fark } : { satir: s, beklenen: s.sayilan, fark: 0 })),
  };
}

/** Sayılmayanı sıfırlayan hareket: bitiş anındaki beklenenin tersi (beklenen eksiyse artı) */
export function sifirlamaHareketi(hareketler: readonly BelgeHareketi[], bitti: number): number {
  return -beklenen(hareketler, bitti) || 0;
}

/** Hareketlerin toplamı (bakiye) */
export const bakiye = (hareketler: readonly BelgeHareketi[]) => hareketler.reduce((n, h) => n + h.qty, 0);

/**
 * Panelin anını kasa saatine çevirir: `fark = panel − kasa`. Hareket yazıldığı andan sonraya düşmez (`simdi`'ye çekilir)
 */
export function kasaAnina(panelAn: number, fark: number, simdi: number): number {
  return Math.min(panelAn - fark, simdi);
}

/** Saat farkı (panel − kasa): `simdi − (istek anı + yanıt anı) / 2` */
export function saatFarki(panelSimdi: number, istekAni: number, yanitAni: number): number {
  return Math.round(panelSimdi - (istekAni + yanitAni) / 2);
}

/** Panelle stok konuşmasında en uzun bekleme (günde bir); panelin `Retry-After`'ı da bundan uzun beklenmez */
export const EN_UZUN_BEKLEME_MS = 24 * 3600_000;
/** Bundan sonraya yazılmış bekleme olağan değildir (saatin küçük düzeltmesi için pay) */
export const olaganDisiVakit = (now: number): number => now + EN_UZUN_BEKLEME_MS + 5 * 60_000;

/**
 * Yazılmış bekleme doldu mu. En uzun beklemeden de sonraya kalmış an, kasanın saati ileriyken yazılmıştır: saat düzelince
 * o ana dek beklenmez
 */
export const vaktiGeldi = (an: number, now: number): boolean => an <= now || an > olaganDisiVakit(now);

/**
 * İşleme sırası: önce mal kabul ve çıkış (onay anına göre), sonra sayımlar; her grupta panelin sırası korunur. Bekleyen mal
 * kabul sayım sonucundan önce deftere girer
 */
export function islemeSirasi<T extends { tur: string; onaylandi?: number | null }>(belgeler: readonly T[]): T[] {
  const mal = belgeler.map((b, i) => ({ b, i })).filter((x) => x.b.tur !== 'sayim');
  mal.sort((x, y) => (x.b.onaylandi ?? 0) - (y.b.onaylandi ?? 0) || x.i - y.i);
  return [...mal.map((x) => x.b), ...belgeler.filter((b) => b.tur === 'sayim')];
}
