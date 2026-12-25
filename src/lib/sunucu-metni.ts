import { cevir, type Degerler, type Dil, type DilAnahtari, tr } from '@shared/dil';
import { PLATFORM_LABEL } from '@shared/platforms';
import { dogrulanacakOdeme, paketOdemesi } from './paket-odemesi';

/**
 * Sunucunun ve kasa bilgisayarındaki betiklerin yazdığı bilinen Türkçe metinlerin ekranın dilindeki hâli (KS37): sürüme
 * dönüşün denetimleri, güncelleyicinin durumu ve son hatası, ilk personelin atlanma nedeni, kasa bilgisayarı öğesinin
 * uygulanamama nedeni. Sözlükteki `sunucu.` anahtarlarının Türkçesi sunucunun metninin harfi harfine aynısıdır; `{ad}`
 * değişken parçadır (sürüm adı, sistemin hata iletisi; ek cümle gibi boş da kalabilir). Metin bir anahtarla baştan sona
 * eşleşirse o anahtarın bu dildeki metni, yakalanan parçalar da (başka bir bilinen metin ya da neden listesiyse) çevrilerek
 * döner. Yazarkasanın kaydına ve paket siparişinin kartına hata iletisi de yazılır ("Ödeme alındı ama AsilPOS'a işlenemedi:
 * …"): `sunucu.` anahtarı tutmayan metin `hata.` anahtarlarıyla aranır. Ödeme etiketinin geniş kalıpları
 * (`sunucu.paket.odeme.`) burada aranmaz (paket-odemesi.ts). Yanıt ve kayıt değişmez; Türkçede metin olduğu gibi döner,
 * eşleşmeyen metin (sistemin kendi iletisi, veri) de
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

/**
 * Aranan anahtarlar: sunucunun metinleri (`sunucu.`, tutmazsa `hata.`); hata yanıtının iletisinde yalnız `sunucu.` (yanıtın
 * kodu ve anahtarı daha kesindir, src/lib/api.ts); Genel bakış'ın uyarılarında denetim kaydının cümleleri de (`uyari.`)
 */
type Kume = 'sunucu' | 'ileti' | 'uyari';
const kaliplar: Partial<Record<Kume, Kalip[]>> = {};
/** `hata.` kalıbının sabit metni en az bu kadar harf: kısası ("{urun} tükendi") cihazın ya da kişinin yazdığına da uyar */
const HATA_EN_AZ = 10;
/**
 * Parçası dar olan kalıplar (`anahtar:parça`): sabit metni kısa bir kalıp başka bir cümleyi yutmasın diye parça yalnız
 * beklenen biçimdedir. Platform notunun tutarı ve kodu tek sözcüktür (₺1.234,50: "Getir toplamı {tutar}" ardından gelen
 * metni yutmaz); "{platform} kapalı" yalnız platformun adıyla, "{host} yanıt vermedi" yalnız ağ adresiyle eşleşir; dosya
 * listesi `; ` ile eklenen sonraki nedene taşmaz
 */
const DAR_PARCALAR: readonly [RegExp, string][] = [
  [/^sunucu\.paket\.(?:not|dogrula)\.[^:]+:(?:tutar|indirimli|kalemler|fark|kod)$/, '(\\S+?)'],
  [/^sunucu\.paketServis\.kapali:/, `(${Object.values(PLATFORM_LABEL).join('|')})`],
  [/^sunucu\.kurulumYenile\.[^:]+:liste$/, '([^;()]*?)'],
  [/^sunucu\.guncelleme\.neden\.[^:]+:(?:host|dosya)$/, '([\\w-]+(?:\\.[\\w-]+)+(?::\\d+)?)'],
];
const parcaKalibi = (anahtar: string, parca: string) => DAR_PARCALAR.find(([re]) => re.test(`${anahtar}:${parca}`))?.[1] ?? '(.*?)';
/** İç içe neden: kartın metni › platformun nedeni › Getir'in kodu › adı */
const EN_DERIN = 4;
const kacir = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

const sabitMetin = (k: DilAnahtari) => tr[k].replace(/\{\w+\}/g, '');
const sabitHarf = (k: DilAnahtari) => sabitMetin(k).replace(/[^\p{L}]/gu, '').length;
const sunucuAnahtari = (k: DilAnahtari) => k.startsWith('sunucu.') && !k.startsWith('sunucu.paket.odeme.');

function kaliplariKur(kume: Kume): Kalip[] {
  if (kume === 'uyari') return kumeyiKur((k) => k.startsWith('uyari.') || sunucuAnahtari(k));
  if (kume === 'ileti') return kumeyiKur(sunucuAnahtari);
  return [...kumeyiKur(sunucuAnahtari), ...kumeyiKur((k) => k.startsWith('hata.') && sabitHarf(k) >= HATA_EN_AZ)];
}

/**
 * Sözlük anahtarlarından kalıplar: sabit metni uzun olan önce, geneli ("{tutar} eksik") özelin önüne geçmez; yer tutucuyla
 * başlayan en sonda ("{toplam}, kalemler …" önündeki "Otomatik kabul edilmedi: "yi yutmaz)
 */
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
        return parcaKalibi(k, p);
      })
      .join('');
    out.push({ anahtar: k, re: new RegExp(`^${govde}$`, 's'), adlar });
  }
  const acik = (k: Kalip) => Number(tr[k.anahtar].startsWith('{'));
  return out.sort((a, b) => acik(a) - acik(b) || sabitMetin(b.anahtar).length - sabitMetin(a.anahtar).length || a.adlar.length - b.adlar.length);
}

/** Bilinen metnin bu dildeki hâli (`magaza`: mağazanın sözüyle); bilinmeyen metinde null */
export function sunucuCevirisi(dil: Dil, metin: string, derinlik = 0, kume: Kume = 'sunucu', magaza = etkinMagaza()): string | null {
  // İletinin içindeki neden bütün metinlerle aranır
  const icKume = kume === 'ileti' ? 'sunucu' : kume;
  return eslesen((kaliplar[kume] ??= kaliplariKur(kume)), dil, metin, derinlik, icKume, magaza) ?? (dogrulanacakOdeme(metin) ? paketOdemesi(dil, metin) : null);
}

let notKaliplari: Kalip[] | null = null;
/** Platformun yazdığı sabit söz ("Kapıyı çalmayın", "Teslim kodu 4821"); müşterinin yazdığında null (siparisNotu, kafe-dil.ts) */
export function paketNotu(dil: Dil, parca: string): string | null {
  notKaliplari ??= kumeyiKur((k) => k.startsWith('sunucu.paket.not.'));
  return eslesen(notKaliplari, dil, parca, 0, 'sunucu', false);
}

function eslesen(kalipKumesi: Kalip[], dil: Dil, metin: string, derinlik: number, kume: Kume, magaza: boolean): string | null {
  for (const k of kalipKumesi) {
    const m = k.re.exec(metin);
    if (!m) continue;
    const degerler: Degerler = {};
    k.adlar.forEach((ad, i) => {
      const v = m[i + 1]!;
      degerler[ad] = (derinlik < EN_DERIN && (sunucuCevirisi(dil, v, derinlik + 1, kume, magaza) ?? listeCevirisi(dil, v, derinlik + 1, kume, magaza))) || v;
    });
    return cevir(dil, magazaAnahtari(k.anahtar, magaza), degerler);
  }
  return null;
}

/**
 * Satır satır neden listesi (`Latte: fiyatı geçersiz (0); Mocha: …`) ya da nedene eklenmiş sistem iletisi (`kimlik
 * reddedildi: …`): her satırın bilinen parçası çevrilir, adı ve iletisi olduğu gibi. Güncelleyici denediği adresleri ` · `
 * ile ayırır. Bilinen parça yoksa null
 */
function listeCevirisi(dil: Dil, metin: string, derinlik = 0, kume: Kume = 'sunucu', magaza = etkinMagaza()): string | null {
  let bulundu = false;
  const adresler = metin.split(' · ');
  if (adresler.length > 1) {
    const cevrilen = adresler.map((a) => {
      const c = sunucuCevirisi(dil, a, derinlik, kume, magaza) ?? listeCevirisi(dil, a, derinlik, kume, magaza);
      if (c != null) bulundu = true;
      return c ?? a;
    });
    return bulundu ? cevrilen.join(' · ') : null;
  }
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

/** Hata yanıtının iletisi ekranın dilinde (koddan önce), yalnız kendi `sunucu.` anahtarıyla; bilinmeyen iletide null */
export const iletiCevirisi = (dil: Dil, metin: string): string | null => sunucuCevirisi(dil, metin, 0, 'ileti');
