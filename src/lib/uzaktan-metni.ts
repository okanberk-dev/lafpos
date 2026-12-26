import { checkConnValue, connField } from '@shared/baglanti';
import { cevir, cevirisiVar, type Dil, type DilAnahtari, tr } from '@shared/dil';
import type { GuncellemeIstegiSonucu } from '@shared/kontrol';
import { type Permission, PERMISSIONS } from '@shared/permissions';
import { yetkiAdi } from '@shared/profil-ekranlari';
import type { ServiceMode } from '@shared/service-mode';
import { sunucuMetni } from './sunucu-metni';

/**
 * AsilPOS Uzaktan'da bulutun ve kasanın Türkçe kurduğu kısa etiketler ekranın dilinde (K4). `sunucu-metni.ts`'in kuralı:
 * yanıt değişmez, metin sözlüğün Türkçesiyle eşlenir, yer tutucuların değerleri (sürüm, saat, ad) olduğu gibi taşınır;
 * Türkçe ekranda ve tanınmayan metinde metin aynen döner. Farkı: kısa etiketler ("Kuruldu", "yok") yalnız kendi alanında
 * aranır, öteki metinlerle karışmaz
 */
const KACIS = /[.*+?^$()|[\]\\/-]/g;
const desenler = new Map<DilAnahtari, { re: RegExp; adlar: string[] }>();

function desen(anahtar: DilAnahtari) {
  let d = desenler.get(anahtar);
  if (!d) {
    const adlar: string[] = [];
    const parcalar = tr[anahtar].split(/\{(\w+)\}/);
    const kaynak = parcalar.map((p, i) => (i % 2 ? (adlar.push(p), '([\\s\\S]+?)') : p.replace(KACIS, '\\$&'))).join('');
    desenler.set(anahtar, (d = { re: new RegExp(`^${kaynak}$`), adlar }));
  }
  return d;
}

/** Metnin uyduğu ilk anahtar ve yer tutucularının değerleri; uymuyorsa null */
export function metniEsle(metin: string, anahtarlar: readonly DilAnahtari[]): { anahtar: DilAnahtari; degerler: Record<string, string> } | null {
  for (const anahtar of anahtarlar) {
    const { re, adlar } = desen(anahtar);
    const m = re.exec(metin);
    if (m) return { anahtar, degerler: Object.fromEntries(adlar.map((ad, i) => [ad, m[i + 1]!])) };
  }
  return null;
}

/** Sunucunun Türkçe metni bu dilde (`ic`: değerin kendisi de çevrilecekse, ör. "Kasa aldı · indiriliyor") */
export function etiketMetni(metin: string, anahtarlar: readonly DilAnahtari[], dil: Dil, ic?: (deger: string, ad: string) => string): string {
  if (dil === 'tr') return metin;
  const e = metniEsle(metin, anahtarlar);
  if (!e) return metin;
  return cevir(dil, e.anahtar, ic ? Object.fromEntries(Object.entries(e.degerler).map(([ad, v]) => [ad, ic(v, ad)])) : e.degerler);
}

const DURUMLAR = ['merkez.durum.guncel', 'merkez.durum.gunSonunda', 'merkez.durum.simdi', 'merkez.durum.secim', 'merkez.durum.kuruldu', 'merkez.durum.indiriliyor', 'merkez.durum.gunKapaninca', 'merkez.durum.kuruluyor', 'merkez.durum.deneniyor', 'merkez.durum.dondu', 'merkez.durum.hata', 'merkez.durum.kapali', 'merkez.durum.bilinmiyor'] as const;
const ALDI = ['merkez.adim.aldi.indiriliyor', 'merkez.adim.aldi.simdi', 'merkez.adim.aldi.gunSonunda', 'merkez.adim.aldi.secim', 'merkez.adim.aldi.gunKapaninca', 'merkez.adim.aldi.deneniyor', 'merkez.adim.aldi.guncel', 'merkez.adim.aldi.kapali', 'merkez.adim.aldi.bilinmiyor'] as const;
const ADIMLAR = ['merkez.adim.kurulduYalniz', 'merkez.adim.kurulduSurum', 'merkez.adim.kuruldu', 'merkez.adim.kurulamadi', 'merkez.adim.gonderildi', 'merkez.adim.aldi', 'merkez.durum.kuruldu', 'merkez.durum.kuruluyor'] as const;

/** Merkez satırının güncelleme durumu (api/_merkez.ts `updateStatusLabel`) */
export const guncellemeEtiketi = (etiket: string, dil: Dil) => etiketMetni(etiket, DURUMLAR, dil);

/**
 * Gönderilen güncellemenin adımı (api/_merkez.ts `deliveryStatus`). Kurulamama nedeni bilinen bir durumun adı ya da kasanın
 * iletisi; ileti etikette kısaltılmış olabilir, çevirisi bütün iletiden (`mesaj`); tanınmayan neden aynen
 */
export const gonderimEtiketi = (etiket: string, dil: Dil, mesaj?: string | null) =>
  etiketMetni(etiket, ADIMLAR, dil, (v, ad) => {
    if (ad === 'durum') return etiketMetni(v, ALDI, dil);
    if (ad !== 'neden') return v;
    const durum = etiketMetni(v, DURUMLAR, dil);
    return durum === v ? sunucuMetni(dil, mesaj?.startsWith(v) ? mesaj : v) : durum;
  });

/** Son sürümün bu dükkâna gönderilmeme nedeni (shared/menu-kipi-uyumu.ts `kipEngeliNotu`, shared/profil.ts `profilEngeliNotu`) */
export const kipEngeliMetni = (metin: string, dil: Dil) => etiketMetni(metin, ['merkez.engel.panelMenu', 'merkez.engel.kip', 'merkez.engel.profil'], dil);

/**
 * "Gün sonu al ve güncelle"de güncellemenin gönderilmeme nedeni (api/_merkez.ts `requestUpdateNowFor` notu); gönderildiyse
 * ya da kasa güncelse null. Notsuz yanıtta ve İngilizcede tanınmayan notta sözlüğün genel cümlesi
 */
export function guncellemeNotu(g: GuncellemeIstegiSonucu | null | undefined, dil: Dil): string | null {
  if (g?.sonuc !== 'kip' && g?.sonuc !== 'sabit') return null;
  const genel = cevir(dil, g.sonuc === 'kip' ? 'kontrol.guncelleme.kip' : 'kontrol.guncelleme.sabit');
  if (!g.not) return genel;
  if (dil === 'tr') return g.not;
  const metin = g.sonuc === 'kip' ? kipEngeliMetni(g.not, dil) : etiketMetni(g.not, ['kontrol.guncelleme.sabitSurum'], dil, (surum) => etiketMetni(surum, ['kontrol.guncelleme.adsizSurum'], dil));
  return metin === g.not ? genel : metin;
}

// ─── "Tümü"nün ayar farkı (shared/ayar-farki.ts) ─────────────────────────────

/** Satırın adı: ayarın anahtarından, rolün satırı ("rol:kasiyer") rolün adıyla; tanınmayan ayar sunucunun adıyla */
export function ayarFarkiEtiketi(f: { key: string; etiket: string }, dil: Dil): string {
  if (dil === 'tr') return f.etiket;
  const rol = f.key.startsWith('rol:') ? `rol.${f.key.slice(4)}` : null;
  if (rol) return cevirisiVar(dil, rol) ? cevir(dil, 'ayarFarki.yetkiler', { rol: cevir(dil, rol) }) : f.etiket;
  const anahtar = `ayarFarki.alan.${f.key}`;
  return cevirisiVar(dil, anahtar) ? cevir(dil, anahtar) : f.etiket;
}

/** Farkın şubeye özgü sayılma nedeni */
export const ayarKasitliNedeni = (neden: string, dil: Dil) =>
  etiketMetni(neden, ['ayarFarki.neden.adres', 'ayarFarki.neden.telefon', 'ayarFarki.neden.yazici', 'ayarFarki.neden.saat', 'ayarFarki.neden.karaoke', 'ayarFarki.neden.yazarkasa'], dil);

/** Bulutun adsız şubeye yazdığı ad ("Şube 3f2a", kimliğin başı) bu dilde; kendi adı olan şube aynen */
export const adsizSubeAdi = (s: { id: string; ad: string }, dil: Dil) => (s.ad === cevir('tr', 'tumu.subeAdsiz', { kimlik: s.id.slice(0, 4) }) ? cevir(dil, 'tumu.subeAdsiz', { kimlik: s.id.slice(0, 4) }) : s.ad);

/** Şubenin karşılaştırmaya girmeme nedeni */
export const ayarEksikNedeni = (neden: string, dil: Dil) => etiketMetni(neden, ['ayarFarki.eksik.ozetYok', 'ayarFarki.eksik.eskiSurum', 'ayarFarki.eksik.para'], dil);

const izinler = new Map((Object.entries(PERMISSIONS) as [Permission, string][]).map(([izin, ad]) => [ad, izin]));

/** Kodla saklanan ayarların değerleri, ayar ekranındaki adlarıyla */
const AYAR_KODLARI: Readonly<Record<string, Readonly<Record<string, DilAnahtari>>>> = {
  serviceMode: { masa: 'ayarlar.mod.masa.ad', yari_self: 'ayarlar.mod.yari_self.ad', self: 'ayarlar.mod.self.ad', qr_self: 'ayarlar.mod.qr_self.ad' } satisfies Record<ServiceMode, DilAnahtari>,
  askOptions: { zorunlu: 'ayarlar.secenek.zorunlu', hep: 'ayarlar.secenek.hep' },
};

/**
 * Ayarın değeri (`key`: satırın ayarı): açık, kapalı, yok, yetki adları ve kodla saklanan değerler çevrilir; kişinin
 * yazdığı değer (ad, neden listesi, saat) olduğu gibi
 */
export function ayarFarkiDegeri(deger: string, dil: Dil, key?: string): string {
  const kod = dil !== 'tr' && key ? AYAR_KODLARI[key]?.[deger] : undefined;
  if (kod) return cevir(dil, kod);
  return etiketMetni(
    deger,
    ['ayarFarki.deger.yok', 'ayarFarki.deger.acik', 'ayarFarki.deger.kapali', 'ayarFarki.deger.bilinmiyor', 'ayarFarki.deger.okcYok', 'ayarFarki.deger.okcKablolu', 'ayarFarki.deger.okcEgitim', 'ayarFarki.deger.fazla', 'ayarFarki.deger.yalniz'],
    dil,
    (liste) =>
      liste
        .split('; ')
        .map((ad) => (izinler.has(ad) ? yetkiAdi(izinler.get(ad)!, dil, true, null) : ad))
        .join('; '),
  );
}

/**
 * Bulutun reddettiği değerin nedeni (400 `bad_value`) ekranın dilinde: alan kuralı istemcide de var (`checkConnValue`),
 * gönderilen değerler yeniden denetlenir. Türkçede ve istemcinin bulamadığı nedende null (sunucunun iletisi kalır)
 */
export function paketDegerHatasi(degerler: Record<string, string | null>, dil: Dil): string | null {
  if (dil === 'tr') return null;
  const hatalar = Object.entries(degerler).flatMap(([key, deger]) => {
    const f = deger === null ? undefined : connField(key);
    const r = f && checkConnValue(f, deger!, dil);
    return r && 'error' in r ? [r.error] : [];
  });
  return hatalar.join(' · ') || null;
}
