import { cevir, type Degerler, type Dil, type DilAnahtari, tr } from '@shared/dil';

/**
 * Karşılama sihirbazının adımları ekranın dilinde (server/services/kurulum.ts adları ve ayrıntıları Türkçe yazar; yanıt
 * değişmez). Türkçede sunucunun metni olduğu gibi. Başka dilde adımın adı anahtarından, ayrıntısı metninden bulunur:
 * `genel.kurulum.metin.*` anahtarlarının Türkçesi sunucunun metninin aynısıdır (tests/kurulum-dil.test.ts)
 */
export interface KurulumAdimi {
  key: string;
  title: string;
  detail: string;
  done: boolean;
  to: string;
}

const AD: Record<string, DilAnahtari> = {
  menu: 'genel.kurulum.ad.menu',
  masa: 'genel.kurulum.ad.masa',
  personel: 'genel.kurulum.ad.personel',
  fis: 'genel.kurulum.ad.fis',
  pavo: 'genel.kurulum.ad.yazarkasa',
  deneme: 'genel.kurulum.ad.deneme',
  gercek: 'genel.kurulum.ad.gercek',
};
const SITEDEN: DilAnahtari = 'genel.kurulum.ad.menuSiteden';

/** Masasız kasada (mağaza) başka yazılan ayrıntı: adisyon ve masa sözü geçmez */
const MAGAZADA: Partial<Record<DilAnahtari, DilAnahtari>> = {
  'genel.kurulum.metin.hesapYazdirildi': 'genel.kurulum.magaza.hesapYazdirildi',
  'genel.kurulum.metin.fisNasil': 'genel.kurulum.magaza.fisNasil',
};

const METINLER = (Object.keys(tr) as DilAnahtari[]).filter((k) => k.startsWith('genel.kurulum.metin.'));

/** Ayrıntının anahtarı ve değeri: yer tutucusuz metin birebir, `{sayi}` rakam, `{model}` metnin sonu */
function bul(metin: string): { anahtar: DilAnahtari; degerler?: Degerler } | null {
  for (const anahtar of METINLER) {
    const [bas, ad, son] = tr[anahtar].split(/\{(\w+)\}/);
    if (ad === undefined) {
      if (metin === bas) return { anahtar };
      continue;
    }
    if (metin.length <= bas!.length + son!.length || !metin.startsWith(bas!) || !metin.endsWith(son!)) continue;
    const deger = metin.slice(bas!.length, metin.length - son!.length);
    if (ad === 'sayi' && !/^\d+$/.test(deger)) continue;
    return { anahtar, degerler: { [ad]: deger } };
  }
  return null;
}

/** `masali`: şubede masa var mı (kafe); mağazada fişin ve menünün sözü başka */
export function adimMetni(s: KurulumAdimi, dil: Dil, masali: boolean): { title: string; detail: string } {
  if (dil === 'tr') return { title: s.title, detail: s.detail };
  const ad = s.title === tr[SITEDEN] ? SITEDEN : s.key === 'menu' && !masali ? 'genel.kurulum.magaza.menu' : AD[s.key];
  const m = bul(s.detail);
  return {
    title: ad ? cevir(dil, ad) : s.title,
    detail: m ? cevir(dil, (!masali && MAGAZADA[m.anahtar]) || m.anahtar, m.degerler) : s.detail,
  };
}
