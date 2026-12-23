import type { Dil, DilAnahtari } from '@shared/dil';
import { cevir, etkinDil, sozlukteVar, t, tr, VARSAYILAN_DIL } from '@shared/dil';
import { ORDER_TYPE_LABEL } from '@shared/labels';
import { PLATFORM_LABEL } from '@shared/platforms';
import type { CallId } from '@shared/service-mode';
import type { CompKind } from '@shared/types';
import { kuryeParasi, paketOdemesi } from './paket-odemesi';
import { paketNotu, sunucuMetni } from './sunucu-metni';

/**
 * Kafe ekranlarının ortak adları kişinin dilinde (docs/10-DIL.md). Ortak kütüphanedeki Türkçe sabitler (shared/comp.ts,
 * labels.ts, service-mode.ts) ve sunucunun yazdığı kısa metinler ("Tezgâh #3", "Bahçe 4 · 2 ürün hazır") sunucunun, fişin ve
 * raporun da metnidir, değişmez; yalnız ekranda gösterilirken çevrilir. Türkçede hepsi geleni olduğu gibi döndürür.
 * Müşterinin gördüğü ekrana ve kâğıda giden ad buradan geçmez: onlar şubenin dilinde
 */

const turkce = () => etkinDil() === VARSAYILAN_DIL;

type Tur = keyof typeof ORDER_TYPE_LABEL;

/** Personelin rolü: "Garson" / "Waiter"; sözlükte olmayan rol kayıttaki adıyla */
export const rolAdi = (rol: string): string => {
  const k = `rol.${rol}`;
  return sozlukteVar(k) ? t(k) : rol;
};

/** Adisyonun türü: "Tezgâh" / "Counter" */
export const turAdi = (tur: Tur): string => t(`acikSatis.tur.${tur}`);

/** Masa no / numaratör: "Masa 12" / "Table 12" */
export const masaNoAdi = (no: string): string => t('fis.masaNo', { no });

/** Çağrı kimliği: "Masa 12" ya da "No 34"; numara iki dilde de böyle yazılır (fişteki "No. 34" kâğıdın kendi anahtarıdır) */
export const cagriAdi = (c: CallId): string => (c.kind === 'masa' ? masaNoAdi(c.value) : t('siparisler.no', { no: c.value }));

// ─── Ciro dışı kapanış (ikram, ödenmez, zayi) ───────────────────────────────

export const compAdi = (k: CompKind): string => t(`cirodisi.ad.${k}`);
export const compKapat = (k: CompKind): string => t(`cirodisi.kapat.${k}`);
export const compIpucu = (k: CompKind): string => t(`cirodisi.ipucu.${k}`);
export const compOnay = (k: CompKind): string => t(`cirodisi.onay.${k}`);
export const compBitti = (k: CompKind): string => t(`cirodisi.bitti.${k}`);
export const compAlt = (k: CompKind, tutar: string): string => t(`cirodisi.alt.${k}`, { tutar });

// ─── Sunucunun yazdığı etiket ve olay metni ─────────────────────────────────

const TURLER = Object.keys(ORDER_TYPE_LABEL) as Tur[];

/**
 * Sunucunun kurduğu adisyon etiketi: "Tezgâh #3", "Gel-al · Ayşe", "Kurye", "Masa 12" (numaratör ya da sitenin masa
 * etiketi). Salondaki masanın adı veridir, çevrilmez: masası bilinen adisyonda `masaAdi` verilir
 */
export function etiketAdi(etiket: string, masaAdi = false): string {
  if (turkce() || masaAdi) return etiket;
  if (etiket === tr['siparisler.kurye']) return t('siparisler.kurye');
  for (const tur of TURLER) {
    const ad = ORDER_TYPE_LABEL[tur];
    if (etiket === ad) return turAdi(tur);
    if (etiket.startsWith(`${ad} · `) || etiket.startsWith(`${ad} #`)) return turAdi(tur) + etiket.slice(ad.length);
  }
  const masa = /^Masa (\S+)$/.exec(etiket);
  if (masa) return masaNoAdi(masa[1]);
  const no = /^No (\d+)$/.exec(etiket);
  return no ? t('siparisler.no', { no: no[1] }) : etiket;
}

/** Olay metinlerinin sözlükteki kalıpları; sıra önemli: dar kalıp önce */
const CANLI: DilAnahtari[] = [
  'canli.hazir',
  'canli.onlineKasada',
  'canli.onlineKalkti',
  'canli.onlineAsama',
  'canli.onlineYeni',
  'canli.platformOtomatik',
  'canli.platformYeni',
  'canli.karaokeBaskaGun',
  'canli.karaokeOnceKisi',
  'canli.karaokeOnce',
  'canli.karaokeKisi',
  'canli.karaoke',
  'canli.garson',
  'canli.su',
  'canli.pecete',
  'canli.cagiriyor',
  'canli.okcOdendiKapandi',
  'canli.okcOdendi',
  'canli.okcFisIptal',
  'canli.okcVazgecildi',
  'canli.okcOdemesiz',
];

let kaliplar: { anahtar: DilAnahtari; re: RegExp; adlar: string[] }[] | null = null;

/** "{yer} · {sayi} ürün hazır" → /^(.+) · (.+) ürün hazır$/ */
function kalip(metin: string) {
  const adlar: string[] = [];
  const govde = metin
    .split(/(\{\w+\})/)
    .map((p) => {
      const ad = /^\{(\w+)\}$/.exec(p)?.[1];
      if (!ad) return p.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      adlar.push(ad);
      return '(.+?)';
    })
    .join('');
  return { re: new RegExp(`^${govde}$`, 's'), adlar };
}

/**
 * Sunucunun canlı olay metni ekranın dilinde. Olay bütün cihazlara aynı metinle gider, kişinin dilini bilmez; metin
 * sözlükteki Türkçe kalıbıyla (`canli.*`) tanınır. Tanınmayan metin olduğu gibi
 */
export function canliMetin(metin: string): string {
  if (turkce()) return metin;
  kaliplar ??= CANLI.map((anahtar) => ({ anahtar, ...kalip(tr[anahtar]) }));
  for (const { anahtar, re, adlar } of kaliplar) {
    const m = re.exec(metin);
    if (!m) continue;
    const degerler: Record<string, string> = {};
    adlar.forEach((ad, i) => (degerler[ad] = ad === 'yer' ? etiketAdi(m[i + 1]) : ad === 'asama' ? asamaAdi(m[i + 1]) : m[i + 1]));
    const tek = `${anahtar}Tek`;
    return t(degerler.sayi === '1' && sozlukteVar(tek) ? tek : anahtar, degerler);
  }
  // Yazarkasanın ve sitenin nedeni ("Token köprüsü çalışmıyor") sunucunun bilinen metinleriyle (`sunucu.*`)
  return sunucuMetni(etkinDil(), metin);
}

const ASAMALAR: DilAnahtari[] = ['siparisler.asama.hazirlaniyor', 'siparisler.asama.hazir', 'siparisler.teslimEdildi'];
const asamaAdi = (ad: string): string => {
  const k = ASAMALAR.find((a) => tr[a] === ad);
  return k ? t(k) : ad;
};

/** Masa çağrısının nedeni: "Su istiyor" / "wants water" */
export const cagriNedeni = (neden: string): string => t(neden === 'waiter' ? 'cagri.garson' : neden === 'water' ? 'cagri.su' : neden === 'napkin' ? 'cagri.pecete' : 'cagri.diger');

// ─── Hazır adlar ────────────────────────────────────────────────────────────

/** `odeme`: ödeme türü · `neden`: iptal, indirim, ikram, ödenmez, zayi nedenleri · `boy`: boy adı */
export type HazirTur = 'odeme' | 'neden' | 'boy';

let hazirlar: Map<string, DilAnahtari> | null = null;

/**
 * Kurulumun yazdığı ad (ödeme türü, neden, boy) hâlâ kurulumdaki gibiyse kişinin dilinde gösterilir: "Nakit" → "Cash".
 * İşletmenin değiştirdiği ya da eklediği ad veridir, olduğu gibi kalır. Yalnız gösterim: sunucuya, fişe ve rapora hep
 * kayıttaki ad gider
 */
export function hazirAd(tur: HazirTur, ad: string): string {
  if (turkce()) return ad;
  hazirlar ??= new Map((Object.keys(tr) as DilAnahtari[]).filter((k) => k.startsWith('hazirAd.')).map((k) => [`${k.split('.')[1]}:${tr[k]}`, k]));
  const k = hazirlar.get(`${tur}:${ad}`);
  return k ? t(k) : ad;
}

const PLATFORMLAR = new Set<string>(Object.values(PLATFORM_LABEL));

/** Nedeni kişi değil sunucu yazdıysa (kalem iadesi, platformun ve sitenin iptali); sıra önemli: dar kalıp önce */
const YAZILAN: DilAnahtari[] = [
  'hazirAd.yazilan.sitede',
  'hazirAd.yazilan.kasadaOdendi',
  'hazirAd.yazilan.adisyonIptali',
  'hazirAd.yazilan.fisIptal',
  'hazirAd.yazilan.iade',
  'hazirAd.yazilan.platformIptalNeden',
  'hazirAd.yazilan.platformIptal',
  'hazirAd.yazilan.kampanya',
];
let yazilanlar: { anahtar: DilAnahtari; re: RegExp; adlar: string[] }[] | null = null;

/**
 * Kayıttaki neden ekranda: hazır neden (`hazirAd`), sunucunun yazdığı neden ("İade: …", "Getir Yemek iptal etti: …") ve
 * içindeki neden kişinin dilinde; kişinin yazdığı neden olduğu gibi. Yalnız gösterim, `hazirAd` gibi
 */
export function nedenAdi(neden: string): string {
  if (turkce()) return neden;
  const hazir = hazirAd('neden', neden);
  if (hazir !== neden) return hazir;
  yazilanlar ??= YAZILAN.map((anahtar) => ({ anahtar, ...kalip(tr[anahtar]) }));
  for (const { anahtar, re, adlar } of yazilanlar) {
    const m = re.exec(neden);
    if (!m) continue;
    const degerler: Record<string, string> = {};
    adlar.forEach((ad, i) => (degerler[ad] = m[i + 1]));
    if (degerler.platform !== undefined && !PLATFORMLAR.has(degerler.platform)) continue;
    if (degerler.neden !== undefined) degerler.neden = nedenAdi(degerler.neden);
    return t(anahtar, degerler);
  }
  return neden;
}

/** Neden alanında kişinin yazdığı metin ve düzeltmeye başlamadan önceki neden */
export interface NedenYazimi {
  metin: string;
  onceki: string;
}

/**
 * Neden alanında görünen: düğmeyle seçilen ya da kayıttan gelen neden kişinin dilinde, kişinin yazdığı yazdığı gibi
 * (hazır nedenle aynı harfler olsa da yazarken değişmez)
 */
export const nedenGoster = (neden: string, yazim: NedenYazimi | null): string => (yazim?.metin === neden ? neden : nedenAdi(neden));

/**
 * Alana yazılınca kayda gidecek neden: görünen metnin kendisi. Seçilen nedenin görünen adına geri dönülürse yine seçilen
 * neden kalır (rapor onu şubenin adıyla sayar)
 */
export function nedenYaz(metin: string, neden: string, yazim: NedenYazimi | null): { neden: string; yazim: NedenYazimi | null } {
  const onceki = yazim?.metin === neden ? yazim.onceki : neden;
  return metin === nedenAdi(onceki) ? { neden: onceki, yazim: null } : { neden: metin, yazim: { metin, onceki } };
}

// ─── Kaydın seçenek metni ───────────────────────────────────────────────────

/** "2 sa 15 dk" → "2 h 15 min"; süre değilse null */
function sureMetni(metin: string, dil: Dil): string | null {
  const m = /^(?:(\d+) sa)? ?(?:(\d+) dk)?$/.exec(metin);
  if (!m || (!m[1] && !m[2])) return null;
  return [m[1] && cevir(dil, 'oda.saat', { sayi: m[1] }), m[2] && cevir(dil, 'oda.dakika', { sayi: m[2] })].filter(Boolean).join(' ');
}

function secenekParcasi(p: string, dil: Dil): string {
  const seker = /^(\d+) şeker$/.exec(p);
  if (seker) return cevir(dil, 'secenek.seker', { sayi: seker[1] });
  const kavrum = /^(.+) kavrum$/.exec(p);
  if (kavrum) return cevir(dil, 'secenek.kavrum', { ad: kavrum[1] });
  // Oda ücretinin satırı (server/services/rooms.ts)
  const asan = /^aşan (.+) \((\d+) sa sitede ödendi\)$/.exec(p);
  if (asan) return cevir(dil, 'oda.satir.asan', { sure: sureMetni(asan[1], dil) ?? asan[1], saat: asan[2] });
  const asimYok = /^aşım yok \((\d+) sa sitede ödendi\)$/.exec(p);
  if (asimYok) return cevir(dil, 'oda.satir.asimYok', { saat: asimYok[1] });
  const rez = /^(\d+) sa rezervasyon(?: \+ (.+))?$/.exec(p);
  if (rez) return rez[2] ? cevir(dil, 'oda.satir.rezervasyonArti', { saat: rez[1], sure: sureMetni(rez[2], dil) ?? rez[2] }) : cevir(dil, 'oda.satir.rezervasyon', { saat: rez[1] });
  return sureMetni(p, dil) ?? p;
}

/**
 * Gönderilmiş satırın seçenek metni (`optionsText`) ekranda: programın yazdığı sözcükler ("2 şeker", "Koyu kavrum", oda
 * ücretinin süresi) bu dilde, seçeneğin adı olduğu gibi. Kayıt, bar ve mutfak fişi kayıttaki metinle basılır. Müşteri
 * ekranı şubenin dilini verir
 */
export const secenekMetni = (metin: string, dil: Dil = etkinDil()): string =>
  dil === VARSAYILAN_DIL
    ? metin
    : metin
        .split(' · ')
        .map((p) => secenekParcasi(p, dil))
        .join(' · ');

const UCRETLER: DilAnahtari[] = ['sunucu.paket.ucret.teslimat', 'sunucu.paket.ucret.ambalaj', 'sunucu.paket.ucret.hizmet', 'sunucu.paket.ucret.kucuk'];

/**
 * Satırın notu ekranda: sunucunun oda satırına yazdığı "Site rezervasyonu ABC" ve platformun ücret satırının adı
 * ("Teslimat ücreti") kişinin dilinde, yazılan not olduğu gibi
 */
export function kalemNotu(not: string): string {
  if (turkce()) return not;
  const m = /^Site rezervasyonu (\S+)$/.exec(not);
  if (m) return t('oda.satir.not', { kod: m[1] });
  const ucret = UCRETLER.find((k) => tr[k] === not);
  return ucret ? t(ucret) : not;
}

const PLATFORM_KODU = new RegExp(`^(?:${Object.values(PLATFORM_LABEL).join('|')}) \\S`);

/**
 * Adisyonun ve paket kartının notu ekranda. Platform siparişinin notunu sunucu kurar: "Getir Yemek 0761 · Kapıda nakit ·
 * müşterinin notu · Kapıyı çalmayın". Koddan sonraki parça ödeme etiketidir; programın sabit sözleri her yerde tanınır;
 * kişinin ve müşterinin yazdığı olduğu gibi. Kayıt ve fiş değişmez
 */
export function siparisNotu(not: string): string {
  if (turkce()) return not;
  const dil = etkinDil();
  const parcalar = not.split(' · ');
  const platform = PLATFORM_KODU.test(parcalar[0]);
  return parcalar.map((p, i) => kuryeParasi(dil, p) ?? paketNotu(dil, p) ?? (platform && i === 1 ? paketOdemesi(dil, p) : p)).join(' · ');
}
