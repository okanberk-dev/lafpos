import { cevir, type Degerler, type Dil, type DilAnahtari, tr } from '@shared/dil';

/**
 * Sunucunun ve kasa bilgisayarındaki betiklerin yazdığı bilinen Türkçe metinlerin ekranın dilindeki hâli (KS37): sürüme
 * dönüşün denetimleri, güncelleyicinin durumu ve son hatası, ilk personelin atlanma nedeni, kasa bilgisayarı öğesinin
 * uygulanamama nedeni. Sözlükteki `sunucu.` anahtarlarının Türkçesi sunucunun metninin harfi harfine aynısıdır; `{ad}`
 * değişken parçadır (sürüm adı, sistemin hata iletisi; ek cümle gibi boş da kalabilir). Metin bir anahtarla baştan sona
 * eşleşirse o anahtarın bu dildeki metni, yakalanan parçalar da (başka bir bilinen metin ya da neden listesiyse) çevrilerek
 * döner. Yanıt ve kayıt değişmez; Türkçede metin olduğu gibi döner, eşleşmeyen metin (sistemin kendi iletisi, veri) de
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
        return '(.*?)';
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
      degerler[ad] = (derinlik < 2 && (sunucuCevirisi(dil, v, derinlik + 1) ?? listeCevirisi(dil, v, derinlik + 1))) || v;
    });
    return cevir(dil, k.anahtar, degerler);
  }
  return null;
}

/**
 * Satır satır neden listesi (`Latte: fiyatı geçersiz (0); Mocha: …`) ya da nedene eklenmiş sistem iletisi (`kimlik
 * reddedildi: …`): her satırın bilinen parçası çevrilir, adı ve iletisi olduğu gibi. Bilinen parça yoksa null
 */
function listeCevirisi(dil: Dil, metin: string, derinlik = 0): string | null {
  let bulundu = false;
  const satirlar = metin.split('; ').map((s) => {
    const i = s.indexOf(': ');
    const tam = sunucuCevirisi(dil, s, derinlik);
    const [bas, son] = [s.slice(0, Math.max(i, 0)), s.slice(i + 2)];
    const [ceviriBas, ceviriSon] = tam == null && i > 0 ? [sunucuCevirisi(dil, bas, derinlik), sunucuCevirisi(dil, son, derinlik)] : [null, null];
    if (tam == null && ceviriBas == null && ceviriSon == null) return s;
    bulundu = true;
    return tam ?? `${ceviriBas ?? bas}: ${ceviriSon ?? son}`;
  });
  return bulundu ? satirlar.join('; ') : null;
}

/** Sunucunun metni ekranın dilinde: Türkçede ve bilinmeyen metinde olduğu gibi */
export function sunucuMetni(dil: Dil, metin: string): string;
export function sunucuMetni(dil: Dil, metin: string | null | undefined): string | null | undefined;
export function sunucuMetni(dil: Dil, metin: string | null | undefined): string | null | undefined {
  if (dil === 'tr' || !metin) return metin;
  return sunucuCevirisi(dil, metin) ?? listeCevirisi(dil, metin) ?? metin;
}
