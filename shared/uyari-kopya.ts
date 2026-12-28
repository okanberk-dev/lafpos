import { cevir } from './dil/index.js';
import { ROLE_LABELS, type Role } from './permissions.js';
import { fmtDateTime } from './time.js';
import { KOD_BICIMI, kayitNoOf, uyariAnahtari, uyariKoduMu, type UyariKod } from './uyari-kodlari.js';

/**
 * "Kopyala"nın metni (28 Aralık 2026): sahibin geliştiriciye gönderdiği birkaç satır. Ekranın dili ne olursa olsun
 * Türkçedir ve ekrandaki cümle değildir: yalnız sabit başlık ve aşağıdaki alanlar. Serbest metin parametresi yoktur;
 * müşteri adı, telefon, tutar, adres, anahtar ya da hatanın ham iletisi bu yoldan çıkamaz (tests/uyari-kopya.test.ts).
 * Biçimi tutmayan alan yazılmaz, bilinmeyen satır atlanır.
 */
export interface UyariBilgisi {
  kod: UyariKod;
  /** Hata kaydının satırı */
  kayit?: number | null;
  at: number;
  /** Sayfa yolu; bilinen ekran adları dışındaki her parça (kimlik, arama) "…" olur */
  yol?: string | null;
  /** Sekmenin kendi sürümü ve commit'i */
  surum?: string | null;
  commit?: string | null;
  /** Şubenin kısa adı */
  sube?: string | null;
  /** Tarayıcının tanıtımı: yalnız cihaz ve tarayıcı adı çıkar */
  tarayici?: string | null;
  rol?: Role | null;
  adisyonNo?: number | null;
  zNo?: number | null;
  /** YYYY-AA-GG */
  isGunu?: string | null;
  yazarkasa?: 'pavo' | 'tokenx' | 'tokenkablo' | 'simulator' | null;
  /** HTTP durumu */
  durum?: number | null;
  /** Asil yönetim panelinin kodu (`P-101`) */
  panelKodu?: string | null;
  uzaktan?: boolean;
}

/** Ekran yolunda olduğu gibi yazılabilen parçalar: uygulamanın sabit adresleri (tests/uyari-kopya.test.ts rotalarla karşılaştırır) */
const BILINEN_YOL = new Set(
  (
    'masalar satis adisyon siparisler mutfak kasa cihaz iade etiket musteriler rezervasyon raporlar patron yardim giris cagri musteri-ekrani ' +
    'indir merkez uzaktan-yonetim ' +
    'yonetim genel menu secenekler masa-plani mal-girisi stok personel roller odeme yazarkasa entegrasyon platformlar baglanti-bilgileri ag ayarlar denetim hata-kaydi'
  ).split(' '),
);

/** "/adisyon/01MAX…?q=Ayşe" → "/adisyon/…" */
export function ekranYolu(yol: string | null | undefined): string | null {
  if (typeof yol !== 'string') return null;
  const parcalar = yol.split(/[?#]/)[0]!.split('/').filter(Boolean).slice(0, 6);
  return `/${parcalar.map((p) => (BILINEN_YOL.has(p) ? p : '…')).join('/')}`;
}

/** Cihaz ve tarayıcı adı: yalnız bu listelerdeki adlar */
export function cihazAdi(ua: string | null | undefined): string | null {
  if (typeof ua !== 'string' || !ua) return null;
  const cihaz = /iPhone/.test(ua) ? 'iPhone' : /iPad/.test(ua) ? 'iPad' : /Android/.test(ua) ? (/Mobile/.test(ua) ? 'Android telefon' : 'Android tablet') : /Windows/.test(ua) ? 'Windows' : /Macintosh/.test(ua) ? 'Mac' : /Linux|CrOS/.test(ua) ? 'Linux' : null;
  const tarayici = /Edg(?:e|A|iOS)?\//.test(ua) ? 'Edge' : /SamsungBrowser/.test(ua) ? 'Samsung Internet' : /FxiOS|Firefox/.test(ua) ? 'Firefox' : /CriOS|Chrome\//.test(ua) ? 'Chrome' : /Safari\//.test(ua) ? 'Safari' : null;
  return [cihaz, tarayici].filter(Boolean).join(' · ') || null;
}

const YAZARKASA = { pavo: 'Pavo', tokenx: 'Token', tokenkablo: 'Token (kablolu)', simulator: 'Eğitim cihazı' } as const;
/** Üç parça: dört parçalı sayı IP adresi olabilir */
const SURUM = /^\d{1,4}\.\d{1,4}\.\d{1,4}$/;
const COMMIT = /^[0-9a-f]{7,40}$/;

/** Şube adı kısa bir addır: rakam dizisi, adres ya da işaret taşıyan metin yazılmaz */
function subeAdi(v: string | null | undefined): string | null {
  const ad = typeof v === 'string' ? v.trim() : '';
  return ad && ad.length <= 40 && /^[\p{L}\d ()&'’.-]+$/u.test(ad) && !/\d{4}|\w\.\w/.test(ad) ? ad : null;
}
const sayi = (v: number | null | undefined): number | null => (typeof v === 'number' && Number.isSafeInteger(v) && v > 0 && v < 1e9 ? v : null);

export function kopyaMetni(b: UyariBilgisi): string {
  const surum = b.surum && SURUM.test(b.surum) ? b.surum : null;
  const commit = b.commit && COMMIT.test(b.commit) ? b.commit.slice(0, 7) : null;
  const satirlar: [string, string | number | null | undefined][] = [
    ['Kayıt no', kayitNoOf(b.kayit)],
    ['Ekran', ekranYolu(b.yol)],
    ['Saat', Number.isFinite(b.at) ? fmtDateTime(b.at) : null],
    ['Sürüm', surum && (commit ? `${surum} (${commit})` : surum)],
    ['Şube', subeAdi(b.sube)],
    ['Cihaz', cihazAdi(b.tarayici)],
    ['Kişi', b.rol && Object.hasOwn(ROLE_LABELS, b.rol) ? ROLE_LABELS[b.rol] : null],
    ['Adisyon no', sayi(b.adisyonNo)],
    ['Z no', sayi(b.zNo)],
    ['İş günü', b.isGunu && /^\d{4}-\d{2}-\d{2}$/.test(b.isGunu) ? b.isGunu : null],
    ['Yazarkasa', b.yazarkasa && Object.hasOwn(YAZARKASA, b.yazarkasa) ? YAZARKASA[b.yazarkasa] : null],
    ['HTTP', typeof b.durum === 'number' && Number.isInteger(b.durum) && b.durum >= 100 && b.durum <= 599 ? b.durum : null],
    ['Panel', b.panelKodu && KOD_BICIMI.test(b.panelKodu) && b.panelKodu.startsWith('P-') ? b.panelKodu : null],
  ];
  // Kod türle sınırlı; yine de listede yoksa (eski sürümün sakladığı satır) yalnız biçimi tutan kod yazılır
  const kod: string = b.kod;
  const baslik = uyariKoduMu(kod) ? `${kod} · ${cevir('tr', uyariAnahtari(kod, 'baslik'))}` : KOD_BICIMI.test(kod) ? kod : 'K-900';
  return [b.uzaktan ? 'AsilPOS Uzaktan uyarısı' : 'AsilPOS uyarısı', baslik, ...satirlar.filter(([, v]) => v != null && v !== '').map(([ad, v]) => `${ad}: ${v}`)].join('\n');
}
