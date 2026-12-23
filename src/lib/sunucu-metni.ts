import { cevir, type Degerler, type Dil, type DilAnahtari, tr } from '@shared/dil';

/**
 * Sunucunun ve kasa bilgisayarındaki betiklerin yazdığı bilinen Türkçe metinlerin ekranın dilindeki hâli (KS37): sürüme
 * dönüşün denetimleri, güncelleyicinin durumu ve son hatası, ilk personelin atlanma nedeni, kasa bilgisayarı öğesinin
 * uygulanamama nedeni. Sözlükteki `sunucu.` anahtarlarının Türkçesi sunucunun metninin harfi harfine aynısıdır; `{ad}`
 * değişken parçadır (sürüm adı, sistemin hata iletisi; ek cümle gibi boş da kalabilir). Metin bir anahtarla baştan sona
 * eşleşirse o anahtarın bu dildeki metni, yakalanan parçalar da (başka bir bilinen metin ya da neden listesiyse) çevrilerek
 * döner. Yanıt ve kayıt değişmez; Türkçede metin olduğu gibi döner, eşleşmeyen metin (sistemin kendi iletisi, veri) de
 */

/**
 * Mağazanın sözü (docs/10-DIL.md §5): masasız şubede menü ve adisyon yerine ürün ve satış denir. Anahtarın mağazadaki hâli
 * `magaza.<anahtar>` adıyla sözlüktedir; Türkçesi anahtarınkinin aynısıdır (Türkçe mağazada hiçbir şey değişmez), yoksa
 * anahtarın kendisi geçerlidir
 */
export const magazaAnahtari = (anahtar: DilAnahtari, magaza: boolean): DilAnahtari => (magaza && Object.hasOwn(tr, `magaza.${anahtar}`) ? (`magaza.${anahtar}` as DilAnahtari) : anahtar);

let magazaSozu = false;

/** Etkin şube mağaza mı (masasız): `magaza` bayrağı verilmeyen her çeviri bunu okur; açılış verisi gelmeden kafe */
export const etkinMagaza = (): boolean => magazaSozu;
/** Şubenin sözünü kurar (src/lib/boot.ts `acilisiTamamla`; etkin dil ve para biçimi gibi açılış verisinin profilinden) */
export function magazaSozunuKur(magaza: boolean) {
  magazaSozu = magaza;
}

interface Kalip {
  anahtar: DilAnahtari;
  re: RegExp;
  adlar: string[];
}

/** Aranan anahtarlar: sunucunun metinleri; Genel bakış'ın uyarılarında denetim kaydının cümleleri de (`uyari.`) */
type Kume = 'sunucu' | 'uyari';
const ONEKLER: Record<Kume, readonly string[]> = { sunucu: ['sunucu.'], uyari: ['uyari.', 'sunucu.'] };
const kaliplar: Partial<Record<Kume, Kalip[]>> = {};
const kacir = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** Sözlük anahtarlarından kalıplar: sabit metni uzun olan önce, geneli ("{tutar} eksik") özelin önüne geçmez */
function kaliplariKur(kume: Kume): Kalip[] {
  const out: Kalip[] = [];
  for (const k of Object.keys(tr) as DilAnahtari[]) {
    if (!ONEKLER[kume].some((o) => k.startsWith(o))) continue;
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
  const sabit = (k: Kalip) => tr[k.anahtar].replace(/\{\w+\}/g, '').length;
  return out.sort((a, b) => sabit(b) - sabit(a) || a.adlar.length - b.adlar.length);
}

/** Bilinen metnin bu dildeki hâli (`magaza`: mağazanın sözüyle); bilinmeyen metinde null */
export function sunucuCevirisi(dil: Dil, metin: string, derinlik = 0, kume: Kume = 'sunucu', magaza = etkinMagaza()): string | null {
  for (const k of (kaliplar[kume] ??= kaliplariKur(kume))) {
    const m = k.re.exec(metin);
    if (!m) continue;
    const degerler: Degerler = {};
    k.adlar.forEach((ad, i) => {
      const v = m[i + 1]!;
      degerler[ad] = (derinlik < 2 && (sunucuCevirisi(dil, v, derinlik + 1, kume, magaza) ?? listeCevirisi(dil, v, derinlik + 1, kume, magaza))) || v;
    });
    return cevir(dil, magazaAnahtari(k.anahtar, magaza), degerler);
  }
  return null;
}

/**
 * Satır satır neden listesi (`Latte: fiyatı geçersiz (0); Mocha: …`) ya da nedene eklenmiş sistem iletisi (`kimlik
 * reddedildi: …`): her satırın bilinen parçası çevrilir, adı ve iletisi olduğu gibi. Bilinen parça yoksa null
 */
function listeCevirisi(dil: Dil, metin: string, derinlik = 0, kume: Kume = 'sunucu', magaza = etkinMagaza()): string | null {
  let bulundu = false;
  const satirlar = metin.split('; ').map((s) => {
    const i = s.indexOf(': ');
    const tam = sunucuCevirisi(dil, s, derinlik, kume, magaza);
    const [bas, son] = [s.slice(0, Math.max(i, 0)), s.slice(i + 2)];
    const [ceviriBas, ceviriSon] = tam == null && i > 0 ? [sunucuCevirisi(dil, bas, derinlik, kume, magaza), sunucuCevirisi(dil, son, derinlik, kume, magaza)] : [null, null];
    if (tam == null && ceviriBas == null && ceviriSon == null) return s;
    bulundu = true;
    return tam ?? `${ceviriBas ?? bas}: ${ceviriSon ?? son}`;
  });
  return bulundu ? satirlar.join('; ') : null;
}

/** Sunucunun metni ekranın dilinde (`magaza` verilmezse etkin şubenin sözüyle): Türkçede ve bilinmeyen metinde olduğu gibi */
export function sunucuMetni(dil: Dil, metin: string, magaza?: boolean): string;
export function sunucuMetni(dil: Dil, metin: string | null | undefined, magaza?: boolean): string | null | undefined;
export function sunucuMetni(dil: Dil, metin: string | null | undefined, magaza = etkinMagaza()): string | null | undefined {
  if (dil === 'tr' || !metin) return metin;
  return sunucuCevirisi(dil, metin, 0, 'sunucu', magaza) ?? listeCevirisi(dil, metin, 0, 'sunucu', magaza) ?? metin;
}

/** Denetim kaydının uyarısı ekranın dilinde (Genel bakış'ın listesi); bilinmeyen cümlede null */
export const uyariCevirisi = (dil: Dil, metin: string): string | null => sunucuCevirisi(dil, metin, 0, 'uyari');
