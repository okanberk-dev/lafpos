import { cevir, type Dil, type DilAnahtari, etkinDil, magazaAnahtari } from '@shared/dil';
import { KOD_BICIMI, kayitNoOf, kodEki, uyariAnahtari, uyariKoduMu, type UyariKod } from '@shared/uyari-kodlari';
import { kasaBilgisayari, UZAKTAN } from './ortam';
import { etkinMagaza } from './sunucu-metni';

/**
 * Hatanın sınıfı (28 Aralık 2026): kişinin düzeltemediği ya da sonucu belirsiz hata bir kod alır, sunucunun açıkladığı hata
 * (adisyon kapalı, tutar fazla) almaz. Karar durum, `code`, yanıttaki `kod` ve hatanın adıyla verilir; ham ileti ekrana
 * çıkmaz. Yalnız metin içindir: yeniden deneme, kuyruk ve oturum kararı buna bakmaz. İstek atmaz.
 */
export interface UyariSinifi {
  kod: UyariKod;
  kayit: number | null;
  /** HTTP durumu (Kopyala'ya gider); yanıt gelmediyse null */
  durum: number | null;
  /** Hata veren işlem kesin geri alındı (yanıtın `yazilmadi`sı): "Kaydedilmedi" denebilir */
  yazilmadi: boolean;
  /** Yanıtı gelmeyen yazma: kasa işi yapmış olabilir; cümle yeniden denemeden önce kayda baktırır */
  yapilmisOlabilir?: boolean;
}

/** Kişiye söylenecek cümlesi olan hata: metni olduğu gibi gösterilir. Başka `Error`un iletisi ekrana çıkmaz */
export class KullaniciHatasi extends Error {
  override name = 'KullaniciHatasi';
}

/** src/lib/api.ts `ApiError` (biçiminden tanınır: o dosya bunu içe aktarır) */
interface ApiHatasi extends Error {
  status: number;
  code: string | null;
  data: Record<string, unknown>;
}
const apiMi = (e: unknown): e is ApiHatasi => e instanceof Error && typeof (e as Partial<ApiHatasi>).status === 'number' && typeof (e as Partial<ApiHatasi>).data === 'object';

/** Güncellemeden sonra artık olmayan parça dosyası (Chromium, Firefox, Safari) */
const PARCA = /dynamically imported module|Importing a module script failed|Unable to preload CSS/i;
/** `fetch`in ağ hatası (Chromium, Firefox, Safari) */
const AG = /^(Failed to fetch|NetworkError when attempting to fetch resource\.?|Load failed|The network connection was lost\.?)$/i;

const agKodu = (): UyariKod => (UZAKTAN ? 'U-105' : kasaBilgisayari() ? 'K-104' : 'K-201');
const taninmayan = (): UyariKod => (UZAKTAN ? 'U-900' : 'K-901');

/**
 * Bağlantı şu an kopuk mu (main.tsx kurar; canlı bağlantının durumu): bağlantı yokken inmeyen parça dosyası "sürüm farklı"
 * değildir, kasaya ulaşılamıyordur. Kurulmadıysa bilinmiyor sayılır
 */
let kopukMu: () => boolean = () => false;
export function kopuklukKur(fn: () => boolean) {
  kopukMu = fn;
}

/** Hatanın sınıfı; kodsuz (sunucunun ya da ekranın açıkladığı) hatada null */
export function uyariSinifi(e: unknown): UyariSinifi | null {
  const yalin = (kod: UyariKod): UyariSinifi => ({ kod, kayit: null, durum: null, yazilmadi: false });
  if (e instanceof KullaniciHatasi) return null;
  if (apiMi(e)) {
    if (e.status === 0) return e.code !== 'network' ? null : { ...yalin(e.data.zamanAsimi === true && !UZAKTAN ? 'K-202' : agKodu()), ...(e.data.yazma === true ? { yapilmisOlabilir: true } : {}) };
    const sinif = (kod: UyariKod): UyariSinifi => ({ kod, kayit: kayitNoOf(e.data.kayit), durum: e.status, yazilmadi: e.data.yazilmadi === true });
    if (uyariKoduMu(e.data.kod)) return sinif(e.data.kod);
    // Kodu göndermeyen sunucu (önceki sürüm, Uzaktan'ın sitesi): durum ve `code`dan
    if (e.status === 401 && e.code === 'unauthorized') return sinif('K-203');
    if (e.status === 403 && e.code === 'forbidden') return sinif('K-204');
    if (e.status === 404 && e.code === 'not_found' && e.message === 'Böyle bir uç yok') return sinif('K-105');
    if (e.status >= 500 && (e.code === 'internal' || e.code == null)) return sinif(UZAKTAN ? 'U-900' : 'K-900');
    return null;
  }
  const ad = (e as { name?: unknown } | null | undefined)?.name;
  const ileti = e instanceof Error ? e.message : '';
  if (ad === 'ChunkLoadError' || PARCA.test(ileti)) return yalin(kopukMu() ? agKodu() : UZAKTAN ? 'U-900' : 'K-105');
  if (ad === 'TimeoutError' || ad === 'AbortError') return yalin(UZAKTAN ? 'U-105' : 'K-202');
  if (AG.test(ileti)) return yalin(agKodu());
  return yalin(taninmayan());
}

/** Asil yönetim panelinin yanıttaki kodu (`P-101`): biçimi tutuyorsa olduğu gibi, tutmuyorsa yok sayılır */
export const panelKodu = (e: unknown): string | null => (apiMi(e) && typeof e.data.kod === 'string' && e.data.kod.startsWith('P-') && KOD_BICIMI.test(e.data.kod) ? e.data.kod : null);

/** Yanıtı gelmeyen yazmanın cümlesi (K-202'ninki bunu zaten söyler) */
const YAZMA: Partial<Record<UyariKod, DilAnahtari>> = { 'K-104': 'uyariKod.K104.yazma', 'K-201': 'uyariKod.K201.yazma', 'U-105': 'uyariKod.U105.yazma' };

/** Sınıfın cümlesi ve sonunda kodu, mağaza kasasında mağazanın sözüyle */
export function sinifMetni(s: Pick<UyariSinifi, 'kod' | 'kayit' | 'yazilmadi' | 'yapilmisOlabilir'>, dil: Dil = etkinDil()): string {
  // Disk doldu ama hata veren iş veritabanı işlemi değildi: "Kaydedilmedi" denmez
  const anahtar = s.kod === 'K-101' && !s.yazilmadi ? 'uyariKod.K101.belirsiz' : ((s.yapilmisOlabilir && YAZMA[s.kod]) || uyariAnahtari(s.kod, 'metin'));
  return `${cevir(dil, magazaAnahtari(anahtar, etkinMagaza()))} ${kodEki(dil, s.kod, s.kayit)}`;
}
