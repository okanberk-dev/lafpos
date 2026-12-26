/**
 * Raporun ve denetim kaydının sabit değerleri kişinin dilinde: ekran (src/) ve indirilen CSV (shared/report-csv.ts) aynı sözü
 * buradan alır (docs/10-DIL.md §6). Yanıt ve kayıt değişmez; Türkçede her değer geleni olduğu gibi döner. Kişinin yazdığı
 * (ürün, kişi, masa, not, kendi nedeni) çevrilmez: yalnız sunucunun ve kurulumun yazdığı söz tanınır.
 *
 * Sözlükten ve adlardan başka içe aktarma yok: Vercel işlevi bunu çalışma anında yükler
 */
import { cevir, type Dil, type DilAnahtari, magazaAnahtari, sozlukteVar, tr } from './dil/index.js';
import { ORDER_TYPE_LABEL } from './labels.js';
import { PLATFORM_LABEL } from './platforms.js';

/** `odeme`: ödeme türü · `neden`: iptal, indirim, ikram, ödenmez, zayi nedenleri · `boy`: boy adı */
export type HazirTur = 'odeme' | 'neden' | 'boy';

let hazirlar: Map<string, DilAnahtari> | null = null;

/** Kurulumun yazdığı ad (ödeme türü, neden, boy) hâlâ kurulumdaki gibiyse verilen dilde; işletmenin yazdığı ad olduğu gibi */
export function hazirAdi(dil: Dil, tur: HazirTur, ad: string, magaza = false): string {
  if (dil === 'tr') return ad;
  hazirlar ??= new Map((Object.keys(tr) as DilAnahtari[]).filter((k) => k.startsWith('hazirAd.')).map((k) => [`${k.split('.')[1]}:${tr[k]}`, k]));
  const k = hazirlar.get(`${tur}:${ad}`);
  return k ? cevir(dil, magazaAnahtari(k, magaza)) : ad;
}

const PLATFORMLAR = new Set<string>(Object.values(PLATFORM_LABEL));

/** Nedeni kişi değil sunucu yazdıysa (kalem iadesi, gün sonunda kapanan boş adisyon, platformun ve sitenin iptali); sıra önemli: dar kalıp önce */
const YAZILAN: DilAnahtari[] = [
  'hazirAd.yazilan.sitede',
  'hazirAd.yazilan.kasadaOdendi',
  'hazirAd.yazilan.adisyonIptali',
  'hazirAd.yazilan.bosAdisyon',
  'hazirAd.yazilan.fisIptal',
  'hazirAd.yazilan.iade',
  'hazirAd.yazilan.platformIptalNeden',
  'hazirAd.yazilan.platformIptal',
  'hazirAd.yazilan.kampanya',
];
let yazilanlar: { anahtar: DilAnahtari; re: RegExp; adlar: string[] }[] | null = null;

/** "{platform} iptal etti: {neden}" → /^(.+?) iptal etti: (.+?)$/ */
function kalip(anahtar: DilAnahtari) {
  const adlar: string[] = [];
  const govde = tr[anahtar]
    .split(/\{(\w+)\}/)
    .map((p, i) => {
      if (i % 2 === 0) return p.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      adlar.push(p);
      return '(.+?)';
    })
    .join('');
  return { anahtar, re: new RegExp(`^${govde}$`, 's'), adlar };
}

/** Kayıttaki neden: hazır neden, sunucunun yazdığı neden ("İade: …", "Getir Yemek iptal etti: …") ve içindeki; kişinin yazdığı olduğu gibi */
export function nedenYazisi(dil: Dil, neden: string, magaza = false): string {
  if (dil === 'tr') return neden;
  const hazir = hazirAdi(dil, 'neden', neden, magaza);
  if (hazir !== neden) return hazir;
  yazilanlar ??= YAZILAN.map(kalip);
  for (const { anahtar, re, adlar } of yazilanlar) {
    const m = re.exec(neden);
    if (!m) continue;
    const degerler: Record<string, string> = {};
    adlar.forEach((ad, i) => (degerler[ad] = m[i + 1]!));
    if (degerler.platform !== undefined && !PLATFORMLAR.has(degerler.platform)) continue;
    if (degerler.neden !== undefined) degerler.neden = nedenYazisi(dil, degerler.neden, magaza);
    return cevir(dil, magazaAnahtari(anahtar, magaza), degerler);
  }
  return neden;
}

const KISILER: DilAnahtari[] = ['rapor.sabit.bilinmiyor', 'rapor.sabit.atanmamis', 'rapor.sabit.personel', 'rapor.sabit.musteri', 'rapor.sabit.secilmemis'];

/** Raporun kişi yerine yazdığı söz ("Bilinmiyor", "Atanmamış", "Personel", "Kişi seçilmemiş"); kişinin adı olduğu gibi */
export function kisiYazisi(dil: Dil, ad: string): string {
  const k = dil === 'tr' ? undefined : KISILER.find((x) => tr[x] === ad);
  return k ? cevir(dil, k) : ad;
}

/** Kalemin adı; indirim listesinde adisyonun toplam indirimi kendi satırındadır (kimliği `…-adisyon`), adı sabittir */
export function kalemYazisi(dil: Dil, r: { id?: string; name: string }, magaza = false): string {
  return dil !== 'tr' && r.id?.endsWith('-adisyon') && r.name === tr['rapor.sabit.adisyonIndirimi'] ? cevir(dil, magazaAnahtari('rapor.sabit.adisyonIndirimi', magaza)) : r.name;
}

type SatisTuru = keyof typeof ORDER_TYPE_LABEL;

/** Satışın türü (`tezgah`): başka dilde adıyla ("Counter"), Türkçede kodun kendisi */
export const turYazisi = (dil: Dil, tur: string): string => (dil !== 'tr' && Object.hasOwn(ORDER_TYPE_LABEL, tur) ? cevir(dil, `acikSatis.tur.${tur as SatisTuru}`) : tur);

/** Satışın yeri: masa adı olduğu gibi, türün Türkçe adı ("Tezgâh") verilen dilde */
export function yerYazisi(dil: Dil, yer: string): string {
  if (dil === 'tr') return yer;
  // "Tezgâh · Deniz": ayraçtan sonrası müşterinin adıdır (server/services/acik-adisyon.ts `labelOf`), olduğu gibi kalır
  const i = yer.indexOf(' · ');
  const bas = i < 0 ? yer : yer.slice(0, i);
  const tur = (Object.keys(ORDER_TYPE_LABEL) as SatisTuru[]).find((k) => ORDER_TYPE_LABEL[k] === bas);
  return tur ? `${cevir(dil, `acikSatis.tur.${tur}`)}${yer.slice(bas.length)}` : yer;
}

/** Satışın durumu (`kapali`, `iptal`): Türkçede kodun kendisi */
export function durumYazisi(dil: Dil, durum: string): string {
  const k = `csv.deger.durum.${durum}`;
  return sozlukteVar(k) ? cevir(dil, k) : durum;
}
