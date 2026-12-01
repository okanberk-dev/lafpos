/**
 * Menünün kaynağı ile sürüm uyumu (MO-51a; docs/03-ENTEGRASYON.md §4f "Sürüm uyumu"). Kasa menüyü Asil yönetim
 * panelinden alıyorsa (kip `karma` ya da `panel`), o kipi bilmeyen bir sürüme inmez: eski sürüm panelden gelen ürünleri
 * yerel ürün sanar, site eşitlemesi ikizlerini açar ya da fiyatlarını siteyle ezer.
 *
 * Soru her yerde aynı: kasanın gerektirdiği kiplerin hepsini hedef sürüm biliyor mu, ve onları kasadaki sürüm kadar
 * yeni biçimiyle mi uyguluyor.
 * - Sürümün bildiği kipler kanalın `surum.json`'ında `menuKipleri` (kanal.mjs; güncelleyicinin `MENU_KIPLERI`'nden,
 *   o da kasanın uyguladığı kipler `UYGULANAN_KIPLER`'e bağlı). Bu işten önceki derlemelerde alan yoktur: o derleme
 *   hiçbir kipi bilmez sayılır (yalnız `site` kasaya kurulur).
 * - Sürümün kip yetenek seviyesi `surum.json` `menuKipSeviyesi` (shared/panel-menu.ts `MENU_KIP_SEVIYESI`; kipin
 *   uygulanışını değiştiren her PR artırır, geri alınınca düşer). Liste aynı kalsa da (kip adı değişmedi, anlamı değişti
 *   ya da onu getiren PR geri alındı) seviyesi kasadakinden düşük derleme kurulmaz. Alan yoksa 0.
 * - Kasanın gerektirdiği kipler: kayıttaki kip ve gün kapanınca uygulanacak kip, `site` hariç (`gerekenKipler`); ve
 *   kasada çalışan sürümün seviyesi. Sunucu onları veri klasöründe `guncelleme/menu-kipi.json`'a yazar (bekçinin
 *   güncelleyicisi ve kurulum dosyaları okur) ve Merkez'e nabızda `gerekenKipler` ve `menuKipSeviyesi` olarak söyler.
 * - Soranlar: güncelleyici (scripts/kasa/windows/kurulum/guncelle.mjs: bağımlılıksızdır, bu kuralın kopyasını taşır;
 *   tests/menu-kipi-uyumu.test.ts ikisinin aynı karar verdiğini denetler), Merkez (api/_merkez.ts), kurulum dosyası
 *   (asilpos.nsi) ve siteden kurulum (web-kurucu.ps1).
 *
 * Kip `site` iken (bugün her kasa) hiçbir şey değişmez: gereken kip yoktur, her sürüm kurulur.
 */

/** Kip adının biçimi: bugün `site`, `karma`, `panel`; ileride eklenecek kip de bu biçimde olur */
export const MENU_KIPI_DESENI = /^[a-z][a-z0-9-]{0,19}$/;
const KIP_SINIRI = 10;

/** Kasanın kayıtlı kipinden ve bekleyen kipinden, hedef sürümün bilmesi gereken kipler (`site` hariç, tekrarsız) */
export function gerekenKipler(kip: unknown, bekleyen?: unknown): string[] {
  const out: string[] = [];
  for (const k of [kip, bekleyen]) if (typeof k === 'string' && MENU_KIPI_DESENI.test(k) && k !== 'site' && !out.includes(k)) out.push(k);
  return out;
}

/** Kip listesi (manifestin `menuKipleri`, nabzın `gerekenKipler`): dizi değilse null; biçimsiz öğe düşer */
export function kipListesi(v: unknown): string[] | null {
  if (!Array.isArray(v)) return null;
  const out: string[] = [];
  for (const k of v.slice(0, KIP_SINIRI)) if (typeof k === 'string' && MENU_KIPI_DESENI.test(k) && !out.includes(k)) out.push(k);
  return out;
}

/** Kip yetenek seviyesi (manifestin `menuKipSeviyesi`, kaydın `seviye`si, nabzın `menuKipSeviyesi`): pozitif tam sayı değilse 0 */
export function kipSeviyesi(v: unknown): number {
  return Number.isInteger(v) && (v as number) > 0 && (v as number) <= 1_000_000 ? (v as number) : 0;
}

/**
 * Hedef sürümün bilmediği gereken kipler. `destek` null: sürüm alanı taşımıyor (bu işten önceki derleme), hiçbirini
 * bilmez. Gereken kip varken hedefin seviyesi (`hedefSeviye`) kasadakinden (`gerekenSeviye`) düşükse hedef o kiplerin
 * hiçbirini kasadaki biçimiyle bilmez: hepsi döner. Gereken kip yoksa (kip `site`) seviyeye bakılmaz
 */
export function bilinmeyenKipler(
  gereken: readonly string[] | null | undefined,
  destek: readonly string[] | null | undefined,
  gerekenSeviye: unknown = 0,
  hedefSeviye: unknown = 0,
): string[] {
  const g = gereken ?? [];
  if (g.length && kipSeviyesi(hedefSeviye) < kipSeviyesi(gerekenSeviye)) return [...g];
  return g.filter((k) => !(destek ?? []).includes(k));
}

const panelKipleri = (kipler: readonly string[]) => kipler.every((k) => k === 'karma' || k === 'panel');

/**
 * Reddedilen inmenin notu. `kasa`: kasanın güncelleme durumu (Yönetim › Ayarlar ve yedek, Merkez'deki satırın ayrıntısı);
 * `merkez`: Merkez'de dükkânın satırı. Kullanıcıya görünür: yalnız "Asil yönetim paneli" adı geçer
 */
export function kipEngeliNotu(surum: string, kipler: readonly string[], yer: 'kasa' | 'merkez' = 'kasa'): string {
  const neyi = panelKipleri(kipler) ? 'menünün Asil yönetim panelinden alınmasını' : `bu kasanın menü kaynağını (${kipler.join(', ')})`;
  return yer === 'merkez'
    ? `Kanalın son sürümü ${surum} ${neyi} bilmiyor; bu dükkânın menüsü bozulmasın diye o sürüm gönderilmez. Daha yeni bir sürüm çıkınca gönderilebilir`
    : `Yeni sürüm ${surum} kurulmadı: ${neyi} bilmiyor, menü bozulmasın diye bu kasaya kurulmaz. Daha yeni bir sürüm çıkınca kurulur`;
}
