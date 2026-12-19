import { cevir, type Degerler, type Dil, type DilAnahtari, tr } from '@shared/dil';

/**
 * Sunucunun ve kasa bilgisayarındaki betiklerin yazdığı bilinen Türkçe metinlerin ekranın dilindeki hâli (KS37): sürüme
 * dönüşün denetimleri, güncelleyicinin durumu ve son hatası, ilk personelin atlanma nedeni, kasa bilgisayarı öğesinin
 * uygulanamama nedeni. Sözlükteki `sunucu.` anahtarlarının Türkçesi sunucunun metninin harfi harfine aynısıdır; `{ad}`
 * değişken parçadır (sürüm adı, sistemin hata iletisi). Metin bir anahtarla baştan sona eşleşirse o anahtarın bu dildeki
 * metni, yakalanan parçalar da (başka bir bilinen metinse) çevrilerek döner. Yanıt ve kayıt değişmez; Türkçede metin
 * olduğu gibi döner, eşleşmeyen metin (sistemin kendi iletisi, veri) de
 */

interface Kalip {
  anahtar: DilAnahtari;
  re: RegExp;
  adlar: string[];
}

let kaliplar: Kalip[] | null = null;
const kacir = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** Sözlüğün `sunucu.` anahtarlarından kalıplar: yer tutucusuz olanlar önce (tam eşleşme), sonra uzundan kısaya */
function kaliplariKur(): Kalip[] {
  const out: Kalip[] = [];
  for (const k of Object.keys(tr) as DilAnahtari[]) {
    if (!k.startsWith('sunucu.')) continue;
    const adlar: string[] = [];
    const govde = tr[k]
      .split(/\{(\w+)\}/)
      .map((p, i) => {
        if (i % 2 === 0) return kacir(p);
        adlar.push(p);
        return '(.+?)';
      })
      .join('');
    out.push({ anahtar: k, re: new RegExp(`^${govde}$`, 's'), adlar });
  }
  return out.sort((a, b) => a.adlar.length - b.adlar.length || tr[b.anahtar].length - tr[a.anahtar].length);
}

/** Bilinen metnin bu dildeki hâli; bilinmeyen metinde null */
export function sunucuCevirisi(dil: Dil, metin: string, derinlik = 0): string | null {
  kaliplar ??= kaliplariKur();
  for (const k of kaliplar) {
    const m = k.re.exec(metin);
    if (!m) continue;
    const degerler: Degerler = {};
    k.adlar.forEach((ad, i) => {
      const v = m[i + 1]!;
      degerler[ad] = (derinlik < 2 && sunucuCevirisi(dil, v, derinlik + 1)) || v;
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
