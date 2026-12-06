import {
  KOMUT_SINYALI_YOLU,
  SINYAL_BOSTA_MS,
  SINYAL_EN_AZ_MS,
  SINYAL_EN_COK_MS,
  SINYAL_ESKI_BULUT_MS,
  SINYAL_GUN_ACIK_MS,
  SINYAL_HATA_EN_COK_MS,
  SINYAL_HATA_ILK_MS,
  SINYAL_IZLENIYOR_MS,
} from '@shared/kontrol';
import { db } from '../db/client';
import { env } from '../env';
import { signedFetch } from '../lib/signature';
import { getOpenDay } from '../services/orders';
import { identity, merkezEnabled, merkezHemen } from './merkez';

/**
 * Hızlı komut sorusu (K1; docs/UZAKTAN-YONETIM.md "Hızlı komut sorusu", shared/kontrol.ts KOMUT_SINYALI_YOLU). Uzaktan'dan
 * gönderilen komut (kasada açılmış ürünün fiyatı, Tükendi, servis modu) bugüne dek yalnız Merkez nabzıyla gelirdi (5 dk;
 * komuttan sonra 10 dk dakikada bir). Kasa artık Uzaktan'a küçük bir soru sorar: "bana bekleyen komut var mı". Soru
 * Merkez nabzıyla aynı imzayla (kurulumun kendi anahtarı) gider, gövdesi `{"v":1}`; bulut tek Redis okumasıyla yanıtlar.
 * "Var" derse `merkezHemen` nabzı hemen atar, komut o nabızla gelir (komutun kendisi, imzası ve denetimi değişmez).
 *
 * Aralık bulutun `sonra`sı: bu kasanın Uzaktan yönetimi açıksa ya da komut bekliyorsa 20 sn, değilse 60 sn (SINYAL_EN_AZ_MS
 * ile SINYAL_EN_COK_MS arasına kırpılır); gün açıkken en çok 30 sn (SINYAL_GUN_ACIK_MS: Uzaktan'ı yeni açan sahibin ilk
 * komutu bulutun "izleniyor" işaretini beklemesin). Bulut söylemezse gün açıkken 20, kapalıyken 60 sn. Eski bulut (soruyu bilmez)
 * 404 der: bir saat sorulmaz, sonra bir kez yeniden denenir. Başka her hata (ağ, 401, 5xx) üstel bekler: 30 sn, 1, 2, 4…
 * en çok 15 dk; başarılı yanıt sayacı sıfırlar. 429'da bulutun söylediği kadar (en az 60 sn) beklenir.
 *
 * Merkez kapalıysa (anahtar ya da adres yok) ya da kurulum henüz kaydolmadıysa soru gitmez. Günlüğe yalnız durum kodu
 * yazılır; anahtar, imza ve yanıt gövdesi yazılmaz. Uzaktan bu deponun kendi bulutudur (AGENTS.md kural 6'daki bütçe
 * laffogato'nun imzalı uçları içindir)
 */
const TIK_MS = 5_000;
const ILK_SORU_MS = 15_000;
const ZAMAN_ASIMI_MS = 5_000;
/**
 * Art arda "var" yanıtında nabız en çok dakikada bir: olağan akışta nabız işareti temizler, ikinci soru "yok" alır.
 * Temizlenmeyen işaret (nabzın yönetim kısmı hazırlanamadı) kasayı 20 sn'de bir nabza sokmasın; komuttan sonraki
 * 10 dakika Merkez zaten dakikada bir bakar (server/sync/merkez.ts)
 */
export const SINYAL_TEKRAR_MS = 60_000;

export interface SinyalDurumu {
  /** Sıradaki sorunun anı */
  sonraki: number;
  /** Art arda hata sayısı (üstel bekleme) */
  hatalar: number;
  /** Bulut bu soruyu bilmiyor (404): SINYAL_ESKI_BULUT_MS sorulmaz */
  eskiBulut: boolean;
  sonSoru: number | null;
  sonYanit: number | null;
  /** Son "komut var" yanıtının anı */
  sonKomut: number | null;
  /** "Var" yanıtıyla atılan son nabzın anı (SINYAL_TEKRAR_MS) */
  sonHemen: number | null;
  sonHata: string | null;
}

const ilkDurum = (now: number): SinyalDurumu => ({ sonraki: now + ILK_SORU_MS, hatalar: 0, eskiBulut: false, sonSoru: null, sonYanit: null, sonKomut: null, sonHemen: null, sonHata: null });
let durum: SinyalDurumu = ilkDurum(Date.now());
let soruluyor = false;

export const komutSinyaliDurumu = (): SinyalDurumu => ({ ...durum });

/** Test için (ve açılışta): durum sıfırlanır; ilk soru `sonraki`de */
export function komutSinyaliniSifirla(sonraki = Date.now() + ILK_SORU_MS) {
  durum = { ...ilkDurum(0), sonraki };
  soruluyor = false;
}

const kirp = (ms: number) => Math.min(SINYAL_EN_COK_MS, Math.max(SINYAL_EN_AZ_MS, ms));
/** n. art arda hatadan sonraki bekleme: 30 sn × 2^(n-1), en çok 15 dk */
export const hataBeklemesi = (n: number) => Math.min(SINYAL_HATA_EN_COK_MS, SINYAL_HATA_ILK_MS * 2 ** Math.max(0, n - 1));
const isRecord = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);

export type SinyalSonucu = 'sorulmadi' | 'yok' | 'var' | 'eski' | 'hata';

/**
 * Beş saniyelik tik: sırası geldiyse bir soru. Kasanın saati geri alındıysa (sıradaki soru en uzun beklemeden de ileride)
 * hemen sorulur. `gunAcik` testte verilir; yoksa veritabanından
 */
export async function komutSinyaliTick(now = Date.now(), gunAcik?: boolean): Promise<SinyalSonucu> {
  if (!merkezEnabled() || soruluyor) return 'sorulmadi';
  if (now < durum.sonraki && durum.sonraki - now <= SINYAL_ESKI_BULUT_MS) return 'sorulmadi';
  const me = identity(now);
  // Kaydolmamış kurulum: nabız önce kaydeder; soru boşa gitmesin
  if (!me.registered) {
    durum.sonraki = now + SINYAL_BOSTA_MS;
    return 'sorulmadi';
  }
  const acik = gunAcik ?? !!getOpenDay(db);
  soruluyor = true;
  durum.sonSoru = now;
  try {
    const res = await signedFetch(me.key, 'POST', new URL(KOMUT_SINYALI_YOLU, env.merkezUrl), { v: 1 }, ZAMAN_ASIMI_MS, { 'x-laf-kurulum': me.id });
    if (res.status === 404) {
      // Eski bulut: soruyu bilmiyor. Bir saat sorulmaz; nabız eskisi gibi komutları getirir
      if (!durum.eskiBulut) console.info('[komut-sinyali] Uzaktan bu soruyu henüz bilmiyor (404): bir saat sorulmayacak');
      durum = { ...durum, eskiBulut: true, hatalar: 0, sonHata: 'HTTP 404', sonraki: now + SINYAL_ESKI_BULUT_MS };
      return 'eski';
    }
    const j = isRecord(res.json) ? res.json : null;
    if (res.status === 429) {
      const sonra = typeof j?.sonra === 'number' && Number.isFinite(j.sonra) ? j.sonra : SINYAL_BOSTA_MS;
      durum = { ...durum, sonHata: 'HTTP 429', sonraki: now + kirp(Math.max(sonra, SINYAL_BOSTA_MS)) };
      return 'hata';
    }
    if (res.status !== 200 || j?.ok !== true) throw new Error(`HTTP ${res.status}`);
    const varsayilan = acik ? SINYAL_IZLENIYOR_MS : SINYAL_BOSTA_MS;
    const sonra = typeof j.sonra === 'number' && Number.isFinite(j.sonra) ? j.sonra : varsayilan;
    // Gün açıkken en çok SINYAL_GUN_ACIK_MS: Uzaktan'ı yeni açan sahibin ilk komutu da yarım dakikada gider
    const aralik = acik ? Math.min(kirp(sonra), SINYAL_GUN_ACIK_MS) : kirp(sonra);
    durum = { ...durum, hatalar: 0, eskiBulut: false, sonYanit: now, sonHata: null, sonraki: now + aralik };
    if (j.komut !== true) return 'yok';
    durum.sonKomut = now;
    const onceki = durum.sonHemen;
    if (onceki == null || now - onceki >= SINYAL_TEKRAR_MS || now < onceki) {
      // Nabız atılmadıysa (biri sürüyordu ya da az önce atıldı: `null`) sayılmaz; bir sonraki "var" yeniden dener. Yoksa
      // komuttan hemen önce atılmış nabız komutu getirmemişken bu soru bir dakika susardı
      if ((await merkezHemen(now)) !== null) durum.sonHemen = now;
    }
    return 'var';
  } catch (e) {
    const hatalar = durum.hatalar + 1;
    // Yalnız kısa ileti (durum kodu ya da ağ hatasının adı): anahtar ve imza hiçbir iletide yok
    durum = { ...durum, hatalar, sonHata: (e instanceof Error ? e.message : 'hata').slice(0, 120), sonraki: now + hataBeklemesi(hatalar) };
    return 'hata';
  } finally {
    soruluyor = false;
  }
}

/** Merkez açıksa beş saniyelik tik; ilk soru açılıştan 15 sn sonra */
export function startKomutSinyali(): NodeJS.Timeout[] {
  if (!merkezEnabled()) return [];
  komutSinyaliniSifirla();
  return [setInterval(() => void komutSinyaliTick(), TIK_MS)];
}
