import { createHash } from 'node:crypto';
import { BAG_RED_KODU, BAGSIZ_KODU, DUKKAN_KANIT_BASLIGI, SUBE_BASLIGI, subeAnahtarAdi, subeEtiketi } from '@shared/baglanti';
import { cevir } from '@shared/dil';
import { fisDili, varsayilanProfilMi } from '@shared/profil';
import { env } from '../env';
import { kasaProfili } from './profil';
import { getSettings, getSyncState, setSyncState } from './settings';
import { MIN_SECRET_LENGTH, signedFetch } from './signature';

/**
 * Şube anahtarı (docs/07-UZAKTAN-ERISIM.md §6). AsilPOS Uzaktan'ın kafe anahtarı (`ASILPOS_CLOUD_SECRET`) bütün
 * şubelerde ortaktır; sahip bir şubeye kendi anahtarını verebilir: Vercel'de `ASILPOS_CLOUD_SECRET_<ŞUBE>`, kasada
 * Yönetim › Bağlantı bilgileri › AsilPOS Uzaktan › Şube anahtarı (`ASILPOS_CLOUD_SUBE_SECRET`). Şube anahtarı olan
 * kasa Uzaktan'a giden her isteği onunla imzalar ve şubesini `x-laf-sube` başlığıyla söyler; bulut o şubenin
 * platform anahtarlarını, restoranının gelen kutusunu ve dükkânını (özet, rapor, yedek) yalnız bu imzayla açar.
 *
 * Geçiş sırası: önce bütün kasalar bu sürüme, sonra kasaya şube anahtarı, en son Vercel (docs/07-UZAKTAN-ERISIM.md §6).
 * Bulut şube anahtarını henüz tanımıyorsa (Vercel'e girilmedi) imza 401 alır, kasa aynı isteği ortak anahtarla yineler
 * ve 10 dakika ortak anahtarla sürer; sonra şube anahtarını yeniden dener. Uzaktan yönetim (komut ve açık anahtar
 * imzası) bu denemeye katılmaz: bulut şube anahtarını kabul edene dek ortak anahtarla sürer (`kontrolAnahtari`), yoksa
 * deneme anlarında bulutla kasa ayrı anahtar kullanırdı. Şube anahtarı boşsa her şey eskisi gibi ortak anahtarla gider.
 * Ortak anahtar ladmin'in dağıttığı satırdır; şube anahtarı ayrı satırda durur. Panel şube anahtarını yalnız yurt dışındaki
 * ya da mağaza şubesinin kasasına, ortak anahtarın yerine gönderir (server/sync/baglanti-dagitim.ts).
 *
 * Yalnız şube anahtarı (M-K1): ortak anahtarı hiç olmayan kasa da Uzaktan'ı kullanır (`uzaktanKurulu`). Onun dönecek
 * anahtarı yoktur: bulut şube anahtarını tanımıyorsa istek yinelenmez, neden ekranda kalır (`uzaktanHatasi`,
 * `subeAnahtariGorunumu`). İki anahtarı da olan kasada bulut "bu kayıt şubenize bağlı değil" derse (403 `BAGSIZ_KODU`:
 * şube anahtarından önceki bilgisayarın yedeği, restoranı ortamda tanımlanmamış gelen kutusu) istek ortak anahtarla
 * yinelenir: kafe kasası şube anahtarına geçince hiçbir şeyi kaybetmez.
 */

/** Bulut şube anahtarını reddedince ortak anahtarla geçen süre */
export const GERI_DONUS_MS = 10 * 60_000;

interface Gecmis {
  /** Bulutun şube anahtarını son reddettiği an ve o anahtar (değişince ret unutulur) */
  red: { at: number; key: string } | null;
  /**
   * Bulutun ortak anahtarı da reddettiği an ve o anahtar (kasadaki değer eski kalmış). Kasa ona dönmez, ekranda "ortak anahtar kullanılıyor" demez; değer değişince ya da
   * ortak anahtarla bir istek geçince unutulur
   */
  ortakRed: { at: number; key: string } | null;
  /** Bulut dükkânı bu şube anahtarıyla şubeye bağlamadı (403 `BAG_RED_KODU`): sahip Merkez'de seçene dek ekranda yazar */
  bagRed: string | null;
}
const BOS: Gecmis = { red: null, ortakRed: null, bagRed: null };
let gecmis: Gecmis = { ...BOS };

/**
 * Bulutun son kabul ettiği şube anahtarının izi (değerin özeti, anahtarın kendisi değil): kabulde yazılır, retle silinir.
 * Kasa yeniden başlayınca da kalır: uzaktan yönetim her açılışta ortak anahtara dönüp bulutla ayrışmaz
 */
const ONAY = 'uzaktan.subeAnahtariOnay';
const izOf = (key: string) => createHash('sha256').update(`asilpos-sube-anahtari:${key}`).digest('hex').slice(0, 32);
let onay: string | null | undefined;
const onayOku = () => (onay === undefined ? (onay = getSyncState<string>(ONAY) || null) : onay);
function onayYaz(v: string | null) {
  if (onayOku() === v) return;
  onay = v;
  // Kayıt boş olamaz (sync_state.value NOT NULL): "kabul yok" boş metin
  setSyncState(ONAY, v ?? '');
}

/** Testler için: geçmişi ve kabul izini siler */
export function kafeAnahtariSifirla() {
  gecmis = { ...BOS };
  onay = undefined;
  onayYaz(null);
}

/**
 * Kasanın şube anahtarı kullanılabilir mi: tanımlı, en az 32 karakter, ortak anahtardan farklı ve kasanın şubesi belli
 * (Vercel adındaki ŞUBE). Değilse null; neden `subeAnahtariGorunumu`'nde
 */
export function subeAnahtari(): { key: string; sube: string } | null {
  const key = env.cloudSubeSecret;
  if (key.length < MIN_SECRET_LENGTH || key === env.cloudSecret) return null;
  const sube = subeEtiketi(getSettings().branchId);
  return sube ? { key, sube } : null;
}

/** Ortak anahtar kasada tanımlı mı (yurt dışındaki ya da mağaza kasasında yalnız şube anahtarı olabilir) */
export const ortakAnahtarVar = (ortak = env.cloudSecret) => ortak.length >= MIN_SECRET_LENGTH;

/** Ortak anahtar işe yarıyor mu: tanımlı ve bulut onu son istekte reddetmedi (`Gecmis.ortakRed`) */
const ortakGecerli = (ortak = env.cloudSecret) => ortakAnahtarVar(ortak) && gecmis.ortakRed?.key !== ortak;

/** Kasanın Uzaktan'a imzalayabileceği bir anahtarı var mı: ortak anahtar ya da (tek başına da yeter) şube anahtarı */
export const kafeAnahtariVar = (ortak = env.cloudSecret) => ortakAnahtarVar(ortak) || !!subeAnahtari();

/** AsilPOS Uzaktan kurulu mu: adres ve kullanılabilir bir anahtar (özet, rapor, bulut yedeği, bildirim, asistan) */
export const uzaktanKurulu = () => !!env.cloudUrl && kafeAnahtariVar();

/**
 * İsteklerin deneyeceği kafe anahtarı (`kafeFetch`): şube anahtarı (bulut son 10 dakikada onu reddetmediyse) ve şubesi,
 * değilse ortak anahtar (`sube` null). Geçerli ortak anahtarı olmayan kasa reddedilse de şube anahtarında kalır
 */
export function kafeAnahtari(now = Date.now()): { key: string; sube: string | null } {
  const s = subeAnahtari();
  const red = gecmis.red;
  if (s && !(ortakGecerli() && red && red.key === s.key && now - red.at < GERI_DONUS_MS)) return s;
  return { key: env.cloudSecret, sube: null };
}

/**
 * Uzaktan yönetimin anahtarı (server/sync/kontrol.ts: komut imzası, açık anahtar imzası ve özetteki `sube`): şube
 * anahtarı yalnız bulut onu kabul ettiyse (son sonuç kabul), değilse ortak anahtar. 10 dakikalık yeniden deneme yalnız
 * `kafeFetch`'te: bulut şube anahtarını tanımıyorken kasa deneme anında ona dönseydi özet şubeyi söyler, bulut ise komutu
 * ortak anahtarla imzalar, kasa reddederdi. Ortak anahtarı olmayan kasada hep şube anahtarı: komut boş anahtarla
 * doğrulanmaz
 */
export function kontrolAnahtari(): { key: string; sube: string | null } {
  const s = subeAnahtari();
  // Bulut kasayı şubeye bağlamadıysa (`bagRed`) özetin şubesini de saymaz: sahip Merkez'de seçene dek ortak anahtarla
  if (s && (!ortakGecerli() || (onayOku() === izOf(s.key) && gecmis.bagRed !== s.key))) return s;
  return { key: env.cloudSecret, sube: null };
}

/** Bulut yedeğini şifreleyen anahtar: şube anahtarı varsa o (başka şubenin kasası çözemez), yoksa ortak anahtar */
export const yedekAnahtari = () => subeAnahtari()?.key ?? env.cloudSecret;
/**
 * Yedeği şifreleyen anahtarın izi (değerin özeti, anahtarın kendisi değil): son yüklenen yedeğin hangi anahtarla
 * şifrelendiği (server/sync/yedek.ts). Anahtar değişince yeni anahtarla hemen bir yedek yüklenir
 */
export const yedekAnahtarIzi = (key = yedekAnahtari()) => createHash('sha256').update(`asilpos-yedek-anahtari:${key}`).digest('hex').slice(0, 32);
/**
 * Yedeği çözmeyi denenecek anahtarlar: önce şube anahtarı, sonra ortak (şube anahtarından önce alınmış yedekler), sonra
 * ikisinin bir önceki değeri (anahtar değişiminden önce alınmış yedekler; ayarlar dosyasındaki `_ONCEKI` satırları,
 * server/lib/ayar-dosyasi.ts)
 */
export const yedekCozmeAnahtarlari = () =>
  [...new Set([subeAnahtari()?.key, env.cloudSecret, env.cloudSubeSecretOnceki, env.cloudSecretOnceki].filter((k): k is string => !!k && k.length >= MIN_SECRET_LENGTH))];

const kodOf = (json: unknown) => (json && typeof json === 'object' ? (json as { code?: unknown }).code : undefined);
const imzaReddi = (status: number, json: unknown) => status === 401 && kodOf(json) === 'bad_signature';
const bagsizMi = (status: number, json: unknown) => status === 403 && kodOf(json) === BAGSIZ_KODU;
const bagReddiMi = (status: number, json: unknown) => status === 403 && kodOf(json) === BAG_RED_KODU;

/**
 * Bulutun ret yanıtının ekrandaki nedeni, şubenin dilinde (docs/07-UZAKTAN-ERISIM.md §6): yalnız şube anahtarıyla ilgili
 * retler (dükkân şubeye bağlı değil ya da bağlanamadı, bulut şube anahtarını tanımıyor ve geçerli ortak anahtar yok,
 * dükkân şubenin anahtarını istiyor). Başka yanıtta null: çağıran bugünkü metnini yazar. Son yedeğin ve özetin hatası
 * bununla anlaşılır olur
 */
export function uzaktanHatasi(status: number, json: unknown): string | null {
  const profil = kasaProfili();
  const anahtar = bagReddiMi(status, json)
    ? 'baglanti.bulutHata.bagReddi'
    : bagsizMi(status, json)
      ? 'baglanti.bulutHata.bagsiz'
      : imzaReddi(status, json) && subeAnahtari() && !ortakGecerli()
        ? 'baglanti.bulutHata.taninmadi'
        : // Mağaza ve yurt dışı şubesi yalnız şube anahtarıyla çalışır: neden onu ister. Kafede metin eskisi gibi
          imzaReddi(status, json) && !subeAnahtari() && !varsayilanProfilMi(profil)
          ? 'baglanti.bulutHata.anahtarEski'
          : status === 403 && kodOf(json) === 'branch_key_required'
            ? 'baglanti.bulutHata.subeAnahtariGerekli'
            : null;
  if (!anahtar) return null;
  const sube = subeEtiketi(getSettings().branchId);
  const dil = fisDili(profil);
  return cevir(dil, anahtar, { ad: sube ? subeAnahtarAdi(sube) : cevir(dil, 'baglanti.subeAnahtari.varsayilanAd'), sube: sube ?? '' });
}

/**
 * AsilPOS Uzaktan'a imzalı istek (`signedFetch` ile aynı imza): şube anahtarı geçerliyse onunla ve şube başlığıyla; bulut
 * imzayı reddederse (401 `bad_signature`: Vercel'de bu şubenin anahtarı yok ya da farklı) ya da istenen kayıt şubeye bağlı
 * değilse ya da bağlanamadıysa (403 `BAGSIZ_KODU`, `BAG_RED_KODU`) aynı istek ortak anahtarla ve başlıksız yinelenir.
 * Ortak anahtar yoksa ya da bulut onu da reddettiyse yinelenmez (10 dakikada bir yeniden denenir), bulutun ilk yanıtı
 * döner: nedeni o söyler. `ortak`: ortak anahtar (paket aktarıcılarında yapılandırmadan, öbür yerlerde ayarlardan)
 */
export async function kafeFetch(
  ortak: string,
  method: 'GET' | 'POST' | 'PUT',
  url: URL,
  body?: unknown,
  timeoutMs?: number,
  extraHeaders: Record<string, string> = {},
): ReturnType<typeof signedFetch> {
  const k = kafeAnahtari();
  const ortakRed = gecmis.ortakRed;
  const ortakDenenir = ortakAnahtarVar(ortak) && !(ortakRed && ortakRed.key === ortak && Date.now() - ortakRed.at < GERI_DONUS_MS);
  /** Ortak anahtarla; bulut onu da reddettiyse not edilir (yalnız şube anahtarı olan kasada: kafede davranış aynı) */
  const ortakla = async () => {
    const res = await signedFetch(ortak, method, url, body, timeoutMs, extraHeaders);
    if (imzaReddi(res.status, res.json)) {
      if (subeAnahtari()) gecmis.ortakRed = { at: Date.now(), key: ortak };
    } else if (gecmis.ortakRed?.key === ortak) gecmis.ortakRed = null;
    return res;
  };
  if (!k.sube) return ortakla();
  const res = await signedFetch(k.key, method, url, body, timeoutMs, { ...extraHeaders, [SUBE_BASLIGI]: k.sube });
  if (!imzaReddi(res.status, res.json)) {
    if (res.status < 400) {
      onayYaz(izOf(k.key));
      gecmis.red = null;
      // Dükkânın kanıtını taşıyan istek geçti: dükkân şubeye bağlı
      if (DUKKAN_KANIT_BASLIGI in extraHeaders) gecmis.bagRed = null;
    }
    const bagReddi = bagReddiMi(res.status, res.json);
    if (bagReddi) gecmis.bagRed = k.key;
    if (!(bagReddi || bagsizMi(res.status, res.json)) || !ortakDenenir) return res;
    // Ortak anahtar da açmıyorsa (değiştirilmiş ya da dükkân başka şubeye bağlı) asıl nedeni ilk yanıt söyler
    const ikinci = await ortakla();
    return ikinci.status === 401 || ikinci.status === 403 ? res : ikinci;
  }
  gecmis.red = { at: Date.now(), key: k.key };
  gecmis.bagRed = null;
  onayYaz(null);
  const neden = `[uzaktan] şube anahtarı reddedildi (Vercel'de ${subeAnahtarAdi(k.sube)} yok ya da farklı)`;
  if (!ortakDenenir) {
    console.warn(`${neden}; bu kasada geçerli ortak anahtar yok, Uzaktan'a hiçbir şey gitmiyor`);
    return res;
  }
  console.warn(`${neden}; ${GERI_DONUS_MS / 60_000} dakika ortak anahtarla`);
  return ortakla();
}

/**
 * Yönetim › Bağlantı bilgileri'nde şube anahtarının durumu: `yok` (boş), `subesiz` (kasanın şubesi belli değil),
 * `kisa`, `ortakla-ayni`, `kullaniliyor` (bulutun son yanıtı kabul), `bulutta-yok` (son yanıt ret; ortak anahtar
 * kullanılıyor), `bulutta-yok-ortaksiz` (son yanıt ret ve ortak anahtar yok ya da o da geçersiz: Uzaktan'a hiçbir şey
 * gitmiyor), `bag-reddi` (anahtar kabul ama dükkân şubeye bağlanamadı: sahip Merkez'de seçer) ya da `denenmedi` (henüz istek gitmedi). `ad`: Vercel'deki adı (değer değil)
 */
export function subeAnahtariGorunumu(): { durum: 'yok' | 'subesiz' | 'kisa' | 'ortakla-ayni' | 'bulutta-yok' | 'bulutta-yok-ortaksiz' | 'bag-reddi' | 'kullaniliyor' | 'denenmedi'; ad: string | null } {
  const key = env.cloudSubeSecret;
  const sube = subeEtiketi(getSettings().branchId);
  const ad = sube ? subeAnahtarAdi(sube) : null;
  if (!key) return { durum: 'yok', ad };
  if (!sube) return { durum: 'subesiz', ad };
  if (key.length < MIN_SECRET_LENGTH) return { durum: 'kisa', ad };
  if (key === env.cloudSecret) return { durum: 'ortakla-ayni', ad };
  if (gecmis.bagRed === key) return { durum: 'bag-reddi', ad };
  if (onayOku() === izOf(key)) return { durum: 'kullaniliyor', ad };
  if (gecmis.red?.key === key) return { durum: ortakGecerli() ? 'bulutta-yok' : 'bulutta-yok-ortaksiz', ad };
  return { durum: 'denenmedi', ad };
}
