import { cevir, type Dil, type DilAnahtari, tr } from '@shared/dil';

/**
 * Yerel ikiz listesinin satır notları ekranın dilinde (K4). Notu kasa Türkçe kurar ve özetiyle gönderir
 * (shared/menu-ikiz.ts `ikizPlani`): metin değişmez, bilinen cümleler sözlüğün Türkçesiyle (`ikizNot.*`) tanınıp ekranın
 * diline çevrilir. Ürün, seçenek ve kategori adları, fiyatlar olduğu gibi kalır; tanınmayan cümle (yeni kasa sürümü, 300
 * karakterde kesilen metin) aynen yazılır
 */
type Not = Extract<DilAnahtari, `ikizNot.${string}`>;
type Kisim = (deger: string, dil: Dil) => string;

const n = (k: string) => `ikizNot.${k}` as Not;
const CUMLELER: Not[] = ['coklu', 'ikisiGizli', 'zatenGizli', 'fiyatFarkli', 'kdvFarkli', 'vergiKoduFarkli', 'once', 'elle', 'uygulanirEk', 'uygulanir', 'kaldir.gizli', 'kaldir', 'temiz.gizli', 'temiz', 'istasyon', 'tukendi', 'porsiyon', 'secenek.para', 'secenek.gorunum', 'secenek.kimlik', 'platform', 'kategori', 'fazlaSecenek'].map(n);
/** Seçenek farkının maddeleri (`secenekFarki`); özel olan önce, adı herhangi bir metin olan sonda */
const FARKLAR: Not[] = ['kasadaGrup', 'disGrup', 'kasadaSecenek', 'disSecenek', 'varsayilanUcret', 'zorunluUcretli', 'fazlaZorunlu', 'fazla', 'eksikUcretsiz', 'eksik', 'kural', 'zorunlu', 'istege', 'enCok', 'varsayilan', 'ekFiyat'].map((k) => n(`fark.${k}`));

const KACIS = /[.*+?^$()|[\]\\/]/g;
const KAYNAK = '(siteli|panelli|yerel)';
const DESEN: Record<string, string> = { kaynak: KAYNAK, baska: KAYNAK, n: '(\\d+)', m: '(\\d+)' };
const desenler = new Map<Not, { re: RegExp; adlar: string[] }>();
/** Sözlükteki Türkçe cümlenin deseni; cümle başında büyük harf olabildiğinden harf büyüklüğüne bakılmaz */
function desen(k: Not) {
  let d = desenler.get(k);
  if (!d) {
    const adlar: string[] = [];
    const kaynak = tr[k]
      .split(/\{(\w+)\}/)
      .map((p, i) => (i % 2 ? (adlar.push(p), DESEN[p] ?? '([\\s\\S]+?)') : p.replace(KACIS, '\\$&')))
      .join('');
    desenler.set(k, (d = { re: new RegExp(`^${kaynak}$`, 'iu'), adlar }));
  }
  return d;
}

function bul(metin: string, anahtarlar: readonly Not[], dil: Dil): string | null {
  for (const k of anahtarlar) {
    const { re, adlar } = desen(k);
    const m = re.exec(metin);
    if (m) return cevir(dil, k, Object.fromEntries(adlar.map((ad, i) => [ad, KISIMLAR[ad]?.(m[i + 1]!, dil) ?? m[i + 1]!])));
  }
  return null;
}

/** Ayraçla eklenmiş parçalar: önce en kısa tanınan sol parça (adın içinde ayraç geçebilir), kalan aynı yolla; tanınmayan parça varsa null */
function parcalar(metin: string, ayrac: string, tek: (p: string) => string | null): string | null {
  for (let i = metin.indexOf(ayrac); i > 0; i = metin.indexOf(ayrac, i + 1)) {
    const sol = tek(metin.slice(0, i));
    const kalan = sol === null ? null : parcalar(metin.slice(i + ayrac.length), ayrac, tek);
    if (kalan !== null) return sol + ayrac + kalan;
  }
  return tek(metin);
}

/** Seçenek listesi: "Süt grubunda Yulaf (+10 ₺), Badem ve 2 seçenek daha" */
function liste(metin: string, dil: Dil): string {
  let out = metin;
  for (const k of ['ve.secenekDaha', 've.secenek', 've.grupDaha'].map(n)) {
    const [bas, son] = tr[k].split('{n}') as [string, string];
    out = out.replace(new RegExp(`${bas}(\\d+)${son}(?=$|,| ve )`, 'gu'), (_, sayi: string) => cevir(dil, k, { n: sayi }));
  }
  return out.replaceAll(tr['ikizNot.grupta'].replace('{ad}', ''), cevir(dil, 'ikizNot.grupta', { ad: '' }));
}

const kaynakAdi: Kisim = (d, dil) => cevir(dil, n(`kaynak.${d.toLocaleLowerCase('tr-TR')}`));
const yer: Kisim = (d, dil) => (d === tr['ikizNot.yerYok'] ? cevir(dil, 'ikizNot.yerYok') : d);
const KISIMLAR: Record<string, Kisim> = {
  kaynak: kaynakAdi,
  baska: kaynakAdi,
  yer,
  baskaYer: yer,
  liste,
  fiyat: (d) => d.replace(/, KDV %(\d+)$/, ', VAT $1%'),
  yap: (d, dil) =>
    d
      .split(' ve ')
      .map((p) => bul(p, [n('yap.fiyat'), n('yap.kdv'), n('yap.vergiKodu')], dil) ?? p)
      .join(cevir(dil, 'ikiz.oto.ve')),
  engel: (d, dil) => bul(d, [n('engel.satistaDegil'), n('engel.happyYerel'), n('engel.happyDis')], dil) ?? d,
  ek: (d, dil) => parcalar(d, '; ', (p) => bul(p, [n('ek.buyuk'), n('ek.ad')], dil)) ?? d,
  kosul: (d, dil) => parcalar(d, '; ', (p) => bul(p, [n('kosul.ucretli'), n('kosul.ucretsiz'), n('kosul.zorunlu')], dil)) ?? d,
};

const buyukBasla = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/** Satırın `not`, `uyari` ve `bilgi`si ekranın dilinde */
export function ikizNotu(metin: string, dil: Dil): string {
  if (dil === 'tr') return metin;
  const farklar = (p: string): string | null => {
    // Farkların özeti: ilk iki madde, kalanların sayısı ("… (+2)")
    const son = / \(\+\d+\)$/.exec(p)?.[0] ?? '';
    const govde = son ? p.slice(0, -son.length) : p;
    const out = parcalar(govde, '; ', (x) => bul(x, FARKLAR, dil));
    return out === null ? null : buyukBasla(out) + son;
  };
  const cumle = (p: string) => bul(p, CUMLELER, dil) ?? farklar(p);
  // Sonu tanınmasa da baştaki tanınan cümleler çevrilir
  const cumleler = metin.split('. ');
  for (let i = cumleler.length; i > 0; i--) {
    const bas = parcalar(cumleler.slice(0, i).join('. '), '. ', cumle);
    if (bas !== null) return [bas, ...cumleler.slice(i)].join('. ');
  }
  return metin;
}
