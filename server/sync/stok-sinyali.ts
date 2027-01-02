import { db } from '../db/client';
import { env } from '../env';
import { signedFetch } from '../lib/signature';
import { getOpenDay } from '../services/orders';
import { pullConnections } from './baglanti-dagitim';
import { hataBeklemesi } from './komut-sinyali';
import { stokBelgeTuru, stokHaber, stokIsaretiOku, stokSinyalKosulu } from './stok-belgesi';
import { hizBeklemesi } from './stok-devir';

/**
 * Kısa stok sorusu (docs/03-ENTEGRASYON.md §4l "Kısa stok sorusu", bütçe §5 ve AGENTS.md kural 6). Telefonda biten sayım ve
 * panelde onaylanan belge kasaya yalnız 10 dakikalık bağlantı sorusuyla haber olurdu. Mağaza kasası artık panele küçük bir
 * soru sorar: "yeni belge var mı". Yanıt belge vermez, bağlantı yanıtındaki `stok` alanının aynısını taşır; `stokHaber` onu
 * aynı yerde saklar, işaret kasanın son işlediğinden farklıysa belge turu (`neden: 'sinyal'`) listeyi hemen çeker. Sayımın
 * sonucu ve `uygulandi` bildirimi turun sonunda zaten hemen gider.
 *
 * Aralığı panel söyler (`sonra`: iş sürerken 3, açık iş durmuşken 15, yokken 60 sn; 3 ile 300 sn arasına kırpılır). Yalnız
 * profili `perakende`, stoğu açık, panele bağlı ve şubesi seçili kasa sorar; kafe kasası hiç (tests/stok-belgesi-kafe-sabit).
 * Gün kapalıyken son yanıt "süren iş yok" (`suren: false`) dediyse soru durur, listede açık belge dursa da: unutulan taslak
 * panelin veritabanını gece uyanık tutmasın. Gün açılınca, kasa yeniden başlayınca ya da bağlantı sorusu yeni işaret getirince
 * kendiliğinden sürer.
 *
 * 404 (eski panel), 401, 409 ve 503: bir saat; 429: `Retry-After`; ağ hatası, 5xx ve beklenmeyen gövde: 30 sn'den iki
 * katına, en çok 15 dk. En sık giden soru olduğundan ağ hatası kasanın internet durumunu "yok"a çevirmez. Tikin tamamı
 * `try` içindedir: ayar okunamasa da süreç düşmez
 */
export const STOK_ISARET_YOLU = '/api/panel/pos/stok/isaret';
const TIK_MS = 1_000;
const ILK_SORU_MS = 10_000;
const ZAMAN_ASIMI_MS = 8_000;
const EN_AZ_MS = 3_000;
const EN_COK_MS = 300_000;
const BOSTA_MS = 60_000;
const SAATLIK_MS = 3600_000;

export interface StokSinyaliDurumu {
  /** Sıradaki sorunun anı */
  sonraki: number;
  /** Art arda hata sayısı (üstel bekleme) */
  hatalar: number;
  /** Son yanıtta sürmekte olan iş var mıydı; yanıt yokken null */
  suren: boolean | null;
  /** Son yanıtın işareti */
  isaret: string | null;
  sonHata: string | null;
}

let durum: StokSinyaliDurumu;
let soruluyor = false;

/** Açılışta ve testte: durum sıfırlanır, ilk soru `sonraki`de */
export function stokSinyaliniSifirla(sonraki = Date.now() + ILK_SORU_MS) {
  durum = { sonraki, hatalar: 0, suren: null, isaret: null, sonHata: null };
  soruluyor = false;
}
stokSinyaliniSifirla();

export const stokSinyaliDurumu = (): StokSinyaliDurumu => ({ ...durum });

/** Panelin söylediği aralık (saniye) → bekleme; sayı değilse 60 sn */
export const stokSonraMs = (v: unknown): number => (typeof v === 'number' && Number.isFinite(v) ? Math.min(EN_COK_MS, Math.max(EN_AZ_MS, v * 1000)) : BOSTA_MS);

/** 200 dışındaki yanıttan sonraki bekleme; `hatalar`: bununla birlikte art arda hata sayısı */
export function stokYanitBeklemesi(status: number, headers: Pick<Headers, 'get'> | undefined, hatalar: number): number {
  if (status === 404 || status === 401 || status === 409 || status === 503) return SAATLIK_MS;
  if (status === 429) return Math.min(SAATLIK_MS, Math.max(EN_AZ_MS, hizBeklemesi(headers)));
  return hataBeklemesi(hatalar);
}

/** Soru gerekli mi: gün kapalıyken yalnız iş sürerken (ya da henüz yanıt yokken) ve bağlantı sorusu yeni işaret getirdiyse */
export const stokSorulurMu = (o: { gunAcik: boolean; suren: boolean | null; yeniIsaret: boolean }): boolean => o.gunAcik || o.suren !== false || o.yeniIsaret;

export type StokSinyalSonucu = 'sorulmadi' | 'soruldu' | 'bekle' | 'hata';

/** Saniyelik tik: sırası geldiyse bir soru. Hiçbir yol atmaz */
export async function stokSinyaliTick(now = Date.now()): Promise<StokSinyalSonucu> {
  if (soruluyor) return 'sorulmadi';
  soruluyor = true;
  try {
    return await sor(now);
  } catch (e) {
    // Yalnız kısa ileti: anahtar, imza ve yanıt gövdesi hiçbir iletide yok
    const hatalar = durum.hatalar + 1;
    durum = { ...durum, hatalar, sonHata: (e instanceof Error ? e.message : 'hata').slice(0, 120), sonraki: now + hataBeklemesi(hatalar) };
    return 'hata';
  } finally {
    soruluyor = false;
  }
}

async function sor(now: number): Promise<StokSinyalSonucu> {
  // Kasanın saati geri alındıysa (sıradaki soru en uzun beklemeden de ileride) hemen sorulur
  if (now < durum.sonraki && durum.sonraki - now <= SAATLIK_MS) return 'sorulmadi';
  const k = stokSinyalKosulu();
  if (!k) {
    durum.sonraki = now + BOSTA_MS;
    return 'sorulmadi';
  }
  if (!stokSorulurMu({ gunAcik: !!getOpenDay(db), suren: durum.suren, yeniIsaret: k.isaret !== durum.isaret })) return 'sorulmadi';
  const url = new URL(STOK_ISARET_YOLU, env.lafmaliyetUrl);
  url.searchParams.set('sube', k.sube);
  const res = await signedFetch(env.lafmaliyetToken, 'GET', url, undefined, ZAMAN_ASIMI_MS, {}, { agHatasiniYazma: true });
  if (res.status !== 200) {
    const sonHata = `HTTP ${res.status}`;
    const hatalar = res.status >= 500 && res.status !== 503 ? durum.hatalar + 1 : durum.hatalar;
    const bekle = stokYanitBeklemesi(res.status, res.headers, hatalar);
    if (bekle === SAATLIK_MS && durum.sonHata !== sonHata) console.info(`[stok sinyali] panel kısa stok sorusunu yanıtlamadı (${sonHata}): bir saat sorulmayacak, belgeler bağlantı sorusuyla gelir`);
    durum = { ...durum, hatalar, sonHata, sonraki: now + bekle };
    return bekle === SAATLIK_MS || res.status === 429 ? 'bekle' : 'hata';
  }
  const stok = stokIsaretiOku(res.json);
  if (!stok) throw new Error('yanıt beklenen biçimde değil');
  stokHaber(res.json, now);
  const o = res.json as { sonra?: unknown; suren?: unknown };
  durum = { sonraki: now + stokSonraMs(o.sonra), hatalar: 0, suren: o.suren !== false, isaret: stok.isaret, sonHata: null };
  // Gerekli mi, tur kendisi bakar (işaret, bekleme kuralları). Beklenmez: uzun süren liste sıradaki soruyu tutmaz
  void stokBelgeTuru({ neden: 'sinyal', now, menuIsaretiniAl });
  return 'soruldu';
}

/**
 * Kısa soru menünün işaretini taşımaz. Biten sayımda kasada olmayan ürün varsa (panelde az önce açılmış olabilir) tur, sonucu
 * hesaplamadan önce bağlantı sorusunu bir kez sorar: menü işareti öğrenilir, ürün listesi gerekiyorsa çekilir
 */
async function menuIsaretiniAl(): Promise<void> {
  await pullConnections().catch((e) => console.warn('[stok sinyali] menü işareti sorulamadı:', e instanceof Error ? e.message : e));
}

/** Saniyelik tik; ilk soru açılıştan 10 sn sonra. Sormayacak kasada (kafe) dakikada bir yalnız ayara bakılır */
export function startStokSinyali(): NodeJS.Timeout[] {
  stokSinyaliniSifirla();
  // `catch`: tik zaten atmaz; yine de sahipsiz ret süreci düşürmesin
  return [setInterval(() => void stokSinyaliTick().catch(() => {}), TIK_MS)];
}
