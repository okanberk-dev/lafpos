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

export interface SayimGrubu<T> {
  tYildiz: number;
  beklenen: number;
  fark: number;
  satirlar: { satir: T; beklenen: number; fark: number }[];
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
export function sayimGrubu<T extends { perakendeId: number; sayilan: number; ilk: number }>(hareketler: readonly BelgeHareketi[], satirlar: readonly T[]): SayimGrubu<T> {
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

/**
 * Defterdeki yer: satış kendi numarasıyla (`belge` null), belge `stock_docs_applied.sira` ve uygulandığı anla (`belge`; aynı
 * sıradaki belgeleri bu an ayırır)
 */
export interface DefterSirasi {
  sira: number;
  belge: number | null;
}

/** Defterin bir andaki sonu: son numara ve o sıradaki son belgenin uygulandığı an (yoksa 0) */
export interface SaatOlcumuYeri {
  sira: number;
  belge: number;
}

/** Saat ölçümü: panelin saati ve o an defterin sonu */
export interface SaatOlcumu extends SaatOlcumuYeri {
  an: number;
}

/** Kasanın saatinin değişmediği dönem: panelle farkı (panel − kasa), farkın yanılma payı, dönemin ilk ve son ölçümü */
export interface SaatDonemi {
  fark: number;
  pay: number;
  ilk: SaatOlcumu;
  son: SaatOlcumu;
}

/** Yanılma payının üstünde bu kadar ayrılan ölçüm, kasanın saati değişmiş demektir */
export const SAAT_OYNAMASI_MS = 1_000;
const DONEM_EN_COK = 200;

/**
 * Yeni ölçüm: fark son döneminkiyle aynıysa dönem uzar (daha kesin ölçüm farkı düzeltir), değilse kasanın saati değişmiştir
 * ve yeni dönem başlar. Deneme satışları silinince defterin sonu geri gelir: silinen numaralar dönemlerden de düşer
 */
export function saatOlcumu(donemler: readonly SaatDonemi[], o: { fark: number; pay: number }, olcum: SaatOlcumu): SaatDonemi[] {
  const kirp = (x: SaatOlcumu) => (x.sira > olcum.sira ? { ...olcum, an: x.an } : x);
  const eski = donemler.map((d): SaatDonemi => ({ ...d, ilk: kirp(d.ilk), son: kirp(d.son) }));
  const son = eski.at(-1);
  if (son && Math.abs(o.fark - son.fark) <= SAAT_OYNAMASI_MS + o.pay + son.pay) return [...eski.slice(0, -1), { ...son, ...(o.pay < son.pay ? { fark: o.fark, pay: o.pay } : {}), son: olcum }];
  return [...eski, { fark: o.fark, pay: o.pay, ilk: olcum, son: olcum }].slice(-DONEM_EN_COK);
}

/**
 * Dönemleri yazmayan sürümün (0.139.0 ve öncesi; o sürüme dönülüp yeniden ilerlenen kasada da) son ölçtüğü fark: defterin,
 * bilinen son ölçümden sonra yazılan bölümünün hepsi o farkladır
 */
export function donemsizOlcum(donemler: readonly SaatDonemi[], fark: number): SaatDonemi[] {
  const son = donemler.at(-1);
  const ucu = (o: SaatOlcumu) => ({ ...o, sira: Number.MAX_SAFE_INTEGER });
  if (son && Math.abs(fark - son.fark) <= SAAT_OYNAMASI_MS + son.pay) return [...donemler.slice(0, -1), { ...son, son: ucu(son.son) }];
  const ilk = son?.son ?? { sira: 0, belge: 0, an: 0 };
  return [...donemler, { fark, pay: SAAT_OYNAMASI_MS, ilk, son: ucu(ilk) }];
}

/**
 * Dönemleri yazmayan sürümden sonraki ilk ölçüm başka bir fark bulduysa saat, o sürümün son listesinden sonra değişmiştir:
 * eski dönem o listede biter, sonrası iki ölçümün arasıdır (`panelAnina`). Liste defterdeki yerini yazmamıştır:
 * - uygulanmış her belge ve ondan önceki her hareket o listeden öncedir (belge listeyle gelir);
 * - sonraki satış, anı listenin anını geçmiyorsa ve yeni farkla listeden sonraya düşemiyorsa ondan öncedir.
 * İki yere de düşebilen satış listeden sonra sayılır: önceki sürüm de onu yeni farkla çevirirdi
 */
export function donemsizSon(d: SaatDonemi, yeni: { fark: number; pay: number }, x: { liste: number; simdi: number; belge: SaatOlcumuYeri; satislar: readonly { id: number; at: number }[] }): SaatDonemi {
  const an = Math.max(x.liste, x.belge.belge) + d.fark;
  const oynama = SAAT_OYNAMASI_MS + yeni.pay;
  const sonraOlabilir = (at: number) => at + yeni.fark >= an - oynama && at <= x.simdi + oynama;
  const sira = x.satislar.reduce((n, s) => (s.at <= x.liste && !sonraOlabilir(s.at) ? Math.max(n, s.id) : n), 0);
  return { ...d, son: { ...(sira > x.belge.sira ? { sira, belge: 0 } : x.belge), an } };
}

/** Kayıt ölçüm yapılırken defterde miydi */
const olcumdenOnce = (y: DefterSirasi, o: SaatOlcumu) => y.sira < o.sira || (y.sira === o.sira && (y.belge === null || y.belge <= o.belge));

/**
 * Defterde yazan anın panel saatindeki karşılığı. Hangi farkla çevrileceğini saat değil defterdeki yer söyler: kayıt, yerinin
 * düştüğü dönemde yazılmıştır. İki dönemin arasına düşen **belge** öncekindedir: farkın ölçüldüğü listeyle gelir ve hemen
 * yazılır. Araya düşen **satışta** saatin tam ne zaman değiştiği bilinmez: yeni fark, onunla an iki ölçümün arasına düşmüyorsa
 * eskisi; satış iki ölçümün arasında tutulur. Aranın içindeki yeri, saat aranın süresinden az değiştiyse yanlış olabilir;
 * saat arada değiştirilip geri getirildiyse ölçüm bunu hiç görmez
 */
export function panelAnina(donemler: readonly SaatDonemi[], yer: DefterSirasi, an: number): number {
  const i = donemler.findIndex((d, n) => n === donemler.length - 1 || olcumdenOnce(yer, d.son));
  const d = donemler[i];
  if (!d) return an;
  const onceki = donemler[i - 1];
  if (!onceki || !olcumdenOnce(yer, d.ilk)) return an + d.fark;
  if (yer.belge !== null) return an + onceki.fark;
  const [alt, ust] = [onceki.son.an, d.ilk.an];
  const arada = [d, onceki].find((x) => an + x.fark >= alt - SAAT_OYNAMASI_MS - x.pay && an + x.fark <= ust + SAAT_OYNAMASI_MS + x.pay);
  return Math.min(Math.max(an + (arada ?? d).fark, alt), ust);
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
