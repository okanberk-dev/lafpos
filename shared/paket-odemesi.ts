import { cevir, type Dil, type DilAnahtari, tr } from './dil/index.js';

/**
 * Platform siparişinin ödeme etiketi ("Kapıda Pluxee", "Online kart") ekranın dilinde (docs/10-DIL.md). Etiketi sunucu
 * üç platformun alanlarından kurar (server/delivery/getir.ts, trendyol.ts, yemeksepeti.ts): kapıda mı online mı, ne ile,
 * kurye kasaya ne bırakır, platformdan doğrulanacak mı. Kasiyer parayı kimin alacağını buradan okur. Yön ve ödeme türünün
 * adı çevrilir, kart markası ve platformun tanınmayan adı olduğu gibi kalır. `sunucu.paket.odeme.` anahtarları geniştir
 * ("Kapıda {ad}"): yalnız ödeme etiketi olduğu bilinen metne uygulanır, müşterinin notuna uygulanmaz
 */

let adlar: Map<string, DilAnahtari> | null = null;
/** "Kredi/Banka Kartı" ile "Kredi / Banka Kartı" aynı ad */
const sade = (s: string) => s.replace(/\s*\/\s*/g, '/').toLocaleLowerCase('tr-TR');

const DOGRULA = ": Getir'den doğrulayın";
/** Doğrulanacak ödeme etiketi mi: kartın uyarısına da yazılır ("Otomatik kabul edilmedi: Ödeme türü 7: Getir'den …") */
export const dogrulanacakOdeme = (metin: string): boolean => metin.endsWith(DOGRULA);

function odemeAdi(dil: Dil, ad: string): string {
  adlar ??= new Map((Object.keys(tr) as DilAnahtari[]).filter((k) => k.startsWith('platformSerit.odemeAdi.')).map((k) => [sade(tr[k]), k]));
  const k = adlar.get(sade(ad));
  if (k) return cevir(dil, k);
  const alt = (s: string) => odemeAdi(dil, s);
  if (dogrulanacakOdeme(ad)) return cevir(dil, 'sunucu.paket.odeme.dogrula', { etiket: alt(ad.slice(0, -DOGRULA.length)) });
  let m = /^(.+) \(ödeme türü (\S+)\)$/.exec(ad);
  if (m) return cevir(dil, 'sunucu.paket.odeme.turlu', { etiket: alt(m[1]), tur: alt(m[2]) });
  if (ad === tr['sunucu.paket.odeme.turYok']) return cevir(dil, 'sunucu.paket.odeme.turYok');
  m = /^Ödeme türü (\S+)$/.exec(ad);
  if (m) return cevir(dil, 'sunucu.paket.odeme.tur', { tur: m[1] });
  m = /^kap[ıi]da (.+)$/i.exec(ad);
  if (m) return cevir(dil, 'sunucu.paket.odeme.kapida', { ad: alt(m[1]) });
  m = /^online (.+)$/i.exec(ad);
  if (m) return cevir(dil, 'sunucu.paket.odeme.online', { ad: alt(m[1]) });
  // Platformun kendi yazışı: "Kredi Kartı (Online)", "Kredi/Banka Kartı - Online Ödeme"
  m = /^(.+) \(([^()]+)\)$/.exec(ad);
  if (m) return `${alt(m[1])} (${alt(m[2])})`;
  if (ad.includes(' - ')) return ad.split(' - ').map(alt).join(' - ');
  m = /^(.+) kod$/.exec(ad);
  if (m) return cevir(dil, 'sunucu.paket.odeme.kod', { ad: alt(m[1]) });
  return ad;
}

/** "cash on delivery" → "Cash on delivery"; "iWallet" gibi marka olduğu gibi */
const basHarf = (s: string) => (/^[a-z][A-Z]/.test(s) ? s : s.charAt(0).toUpperCase() + s.slice(1));

/** Kuryenin kasaya bıraktığı tutar, etiketin ikinci parçası: "kurye kasaya ₺120,00 bırakır" */
export function kuryeParasi(dil: Dil, parca: string): string | null {
  const m = /^kurye kasaya (\S+) bırakır$/.exec(parca);
  return m && cevir(dil, 'sunucu.paket.odeme.kurye', { tutar: m[1] });
}

export const paketOdemesi = (dil: Dil, etiket: string): string =>
  dil === 'tr'
    ? etiket
    : etiket
        .split(' · ')
        .map((p) => kuryeParasi(dil, p) ?? basHarf(odemeAdi(dil, p)))
        .join(' · ');
