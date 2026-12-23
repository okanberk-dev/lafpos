import { cevir, type Degerler, type Dil, type DilAnahtari, tr } from '@shared/dil';
import { dogrulanacakOdeme, paketOdemesi } from './paket-odemesi';

/**
 * Sunucunun ve kasa bilgisayarındaki betiklerin yazdığı bilinen Türkçe metinlerin ekranın dilindeki hâli (KS37): sürüme
 * dönüşün denetimleri, güncelleyicinin durumu ve son hatası, ilk personelin atlanma nedeni, kasa bilgisayarı öğesinin
 * uygulanamama nedeni. Sözlükteki `sunucu.` anahtarlarının Türkçesi sunucunun metninin harfi harfine aynısıdır; `{ad}`
 * değişken parçadır (sürüm adı, sistemin hata iletisi). Metin bir anahtarla baştan sona eşleşirse o anahtarın bu dildeki
 * metni, yakalanan parçalar da (başka bir bilinen metinse) çevrilerek döner. Yazarkasanın kaydına ve paket siparişinin
 * kartına hata iletisi de yazılır ("Ödeme alındı ama AsilPOS'a işlenemedi: …"): `sunucu.` anahtarı tutmayan metin `hata.`
 * anahtarlarıyla aranır. Ödeme etiketinin geniş kalıpları (`sunucu.paket.odeme.`) burada aranmaz (paket-odemesi.ts). Yanıt ve kayıt değişmez; Türkçede metin olduğu gibi döner, eşleşmeyen metin (sistemin kendi
 * iletisi, veri) de
 */

interface Kalip {
  anahtar: DilAnahtari;
  re: RegExp;
  adlar: string[];
}

let kaliplar: Kalip[] | null = null;
/** `hata.` kalıbının sabit metni en az bu kadar harf: kısası ("{urun} tükendi") cihazın ya da kişinin yazdığına da uyar */
const HATA_EN_AZ = 10;
/** Platform notunun tutar ve kod parçaları tek sözcüktür (₺1.234,50): "Getir toplamı {tutar}" ardından gelen metni yutmaz */
const TEK_SOZCUK = /^sunucu\.paket\.(?:not|dogrula)\.[^:]+:(?:tutar|indirimli|kalemler|fark|kod)$/;
/** İç içe neden: kartın metni › platformun nedeni › Getir'in kodu › adı */
const EN_DERIN = 4;
const kacir = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

const sabitHarf = (s: string) => s.replace(/\{\w+\}/g, '').replace(/[^\p{L}]/gu, '').length;

/** Sözlüğün `sunucu.` ve `hata.` anahtarlarından kalıplar: önce `sunucu.`; her kümede yer tutucusuz olanlar önce (tam eşleşme), sonra uzundan kısaya */
function kaliplariKur(): Kalip[] {
  return [...kumeyiKur((k) => k.startsWith('sunucu.') && !k.startsWith('sunucu.paket.odeme.')), ...kumeyiKur((k) => k.startsWith('hata.') && sabitHarf(tr[k]) >= HATA_EN_AZ)];
}

function kumeyiKur(secilir: (k: DilAnahtari) => boolean): Kalip[] {
  const out: Kalip[] = [];
  for (const k of Object.keys(tr) as DilAnahtari[]) {
    if (!secilir(k)) continue;
    const adlar: string[] = [];
    const govde = tr[k]
      .split(/\{(\w+)\}/)
      .map((p, i) => {
        if (i % 2 === 0) return kacir(p);
        adlar.push(p);
        return TEK_SOZCUK.test(`${k}:${p}`) ? '(\\S+?)' : '(.+?)';
      })
      .join('');
    out.push({ anahtar: k, re: new RegExp(`^${govde}$`, 's'), adlar });
  }
  return out.sort((a, b) => a.adlar.length - b.adlar.length || tr[b.anahtar].length - tr[a.anahtar].length);
}

/** Bilinen metnin bu dildeki hâli; bilinmeyen metinde null */
export function sunucuCevirisi(dil: Dil, metin: string, derinlik = 0): string | null {
  kaliplar ??= kaliplariKur();
  return eslesen(kaliplar, dil, metin, derinlik) ?? (dogrulanacakOdeme(metin) ? paketOdemesi(dil, metin) : null);
}

let notKaliplari: Kalip[] | null = null;
/** Platformun yazdığı sabit söz ("Kapıyı çalmayın", "Teslim kodu 4821"); müşterinin yazdığında null (siparisNotu, kafe-dil.ts) */
export function paketNotu(dil: Dil, parca: string): string | null {
  notKaliplari ??= kumeyiKur((k) => k.startsWith('sunucu.paket.not.'));
  return eslesen(notKaliplari, dil, parca, 0);
}

function eslesen(kume: Kalip[], dil: Dil, metin: string, derinlik: number): string | null {
  for (const k of kume) {
    const m = k.re.exec(metin);
    if (!m) continue;
    const degerler: Degerler = {};
    k.adlar.forEach((ad, i) => {
      const v = m[i + 1]!;
      degerler[ad] = (derinlik < EN_DERIN && sunucuCevirisi(dil, v, derinlik + 1)) || v;
    });
    return cevir(dil, k.anahtar, degerler);
  }
  return null;
}

/** Sunucunun metni ekranın dilinde: Türkçede ve bilinmeyen metinde olduğu gibi */
export function sunucuMetni(dil: Dil, metin: string): string;
export function sunucuMetni(dil: Dil, metin: string | null | undefined): string | null | undefined;
export function sunucuMetni(dil: Dil, metin: string | null | undefined): string | null | undefined {
  if (dil === 'tr' || !metin) return metin;
  return sunucuCevirisi(dil, metin) ?? metin;
}
