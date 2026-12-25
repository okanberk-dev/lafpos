import { cevir, type Degerler, type Dil, type DilAnahtari, magazaAnahtari, tr } from './dil/index.js';
import { dogrulanacakOdeme, paketOdemesi } from './paket-odemesi.js';
import { PLATFORM_LABEL } from './platforms.js';
import { hazirAdi, nedenYazisi, yerYazisi } from './rapor-dili.js';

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

export { magazaAnahtari } from './dil/index.js';

let magazaSozu = false;

/** Etkin şube mağaza mı (masasız): `magaza` bayrağı verilmeyen her çeviri bunu okur; açılış verisi gelmeden kafe */
export const etkinMagaza = (): boolean => magazaSozu;
/** Şubenin sözünü kurar (src/lib/boot.ts `acilisiTamamla`; etkin dil ve para biçimi gibi açılış verisinin profilinden) */
export function magazaSozunuKur(magaza: boolean) {
  magazaSozu = magaza;
}

interface Kalip {
  anahtar: DilAnahtari;
  /** İlk kullanımda kurulur: metinlerin çoğu parçalarından elenir (`parcalarVar`) */
  readonly re: RegExp;
  adlar: string[];
  /** Yer tutucuların arasındaki sabit metinler, sırayla (ilki baştaki, sonuncusu sondaki; boş olabilir) */
  sabitler: string[];
  /** `yalnizIcte`: yalnız cümlenin içinde aranır */
  icte: boolean;
}

/**
 * Kalıp tutabilir mi: sabit metinler sırayla metinde var mı. Denetim kaydının bir sayfası ve CSV'si yüzlerce kalıbın hepsini
 * düzenli ifadeyle denemesin diye önce bu bakılır; tutan metnin sonucu değişmez
 */
function parcalarVar(k: Kalip, metin: string): boolean {
  const s = k.sabitler;
  if (!metin.startsWith(s[0]!) || !metin.endsWith(s[s.length - 1]!)) return false;
  let yer = 0;
  for (const p of s) {
    const i = metin.indexOf(p, yer);
    if (i < 0) return false;
    yer = i + p.length;
  }
  return true;
}
const esles = (k: Kalip, metin: string): RegExpExecArray | null => (parcalarVar(k, metin) ? k.re.exec(metin) : null);

/**
 * Aranan anahtarlar: sunucunun metinleri (`sunucu.`, tutmazsa `hata.`); hata yanıtının iletisinde yalnız `sunucu.` (yanıtın
 * kodu ve anahtarı daha kesindir, src/lib/api.ts); Genel bakış'ın uyarılarında denetim kaydının cümleleri de (`uyari.`)
 */
type Kume = 'sunucu' | 'ileti' | 'uyari';
/** Kümenin adı ya da birleşik parçanın öneki (`BIRLESIK`) */
const kaliplar: Record<string, Kalip[]> = {};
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
  // Tutar ("₺55,00", "KSh 1,000", "yok") ve ayar dosyasındaki ad: önündeki ürün ya da ödeme türü adından ayrılır
  [/^uyari\.parca\.(?:tutar|yol|menuFiyat)\.[^:]+:(?:tutar|eski|yeni)$/, '((?:[A-ZÇĞİÖŞÜ₺$€£][A-Za-z]{0,3}\\s?)?-?\\d[\\d.,]*|yok)'],
  [/^uyari\.(?:tahsilat|tahsilatIptal|odemeIptal|odemeIptalAcildi|odemeKalani):tutar$/, '((?:[A-ZÇĞİÖŞÜ₺$€£][A-Za-z]{0,3}\\s?)?-?\\d[\\d.,]*)'],
  [/^uyari\.parca\.baglanti\.[^:]+:anahtar$/, '([A-Z][A-Z0-9_]*)'],
];
/**
 * Sunucunun birleştirdiği parçalar (`anahtar:parça` → parçanın anahtarlarının öneki, liste ise ayracı): değişen alanlar, ek
 * cümle, neden. Her parça kendi önekinin bir anahtarıyla tutmalı; biri tanınmazsa kalıp hiç tutmaz ve satır yazıldığı gibi
 * kalır (İngilizce cümlenin içinde Türkçe parça olmaz). Boş ek boş kalır. Parçanın kendisi ayracı taşıyabilir (yetki adı)
 */
const BIRLESIK: readonly [RegExp, string, string?][] = [
  [/^uyari\.ayarlar(?:Uzun)?:liste$/, 'ayarFarki.alan.', ', '],
  [/^uyari\.ayar(?:Kilitli)?:ayar$/, 'ayarFarki.alan.'],
  [/^uyari\.kasaPc\.[^:]+:ogeler$|^uyari\.parca\.kasaPc\.[^:]+:(?:ogeler|kapatilan)$/, 'kasaBilgisayari.oge.', ', '],
  [/^uyari\.kasaPc\.degisti:ek$|^uyari\.kasaPc\.donduruldu:ek$/, 'uyari.parca.kasaPc.'],
  [/^uyari\.rolYetki:rol$/, 'rol.'],
  [/^uyari\.rolYetki:liste$/, 'uyari.parca.rolYetki.', '; '],
  [/^uyari\.parca\.rolYetki\.[^:]+:yetkiler$/, 'yetki.', ', '],
  [/^uyari\.(?:urunGruplari|grupUrunleri):liste$/, 'uyari.parca.bag.', '; '],
  [/^uyari\.urun(?:Liste|Fiyat|Kdv|Vergi|Duzenle):liste$/, 'uyari.parca.tutar.', '; '],
  [/^uyari\.porsiyon:ek$/, 'uyari.parca.porsiyon.'],
  [/^uyari\.hesapGuncellendiAyrinti:liste$/, 'uyari.parca.hesap.', ', '],
  [/^uyari\.personelEklendi:rol$/, 'uyari.parca.rolKodu.'],
  [/^uyari\.baglantiBilgileri:liste$/, 'uyari.parca.baglanti.', ', '],
  [/^uyari\.bildirimAyari:liste$/, 'uyari.parca.bildirim.', ', '],
  [/^uyari\.degisim(?:Iadeli)?:fark$/, 'uyari.parca.fark.'],
  [/^uyari\.iadeYapildi(?:Notlu)?:neden$/, 'iade.neden.'],
  [/^uyari\.iadeYapildi(?:Notlu)?:yol$|^uyari\.parca\.iadeYol\.[^:]+:liste$/, 'uyari.parca.yol.', ', '],
  [/^uyari\.iade:ek$/, 'uyari.parca.iadeYol.'],
  [/^uyari\.ilkPersonel(?:Atlanan)?:(?:liste|atlanan)$/, 'uyari.parca.ilk.', ', '],
  [/^uyari\.(?:ikram|odenmez|zayi)Geri:ek$/, 'uyari.parca.adina.'],
  [/^uyari\.bolundu:bicim$/, 'uyari.parca.bolme.'],
  [/^uyari\.bolundu:ek$/, 'uyari.parca.bolmeEk.'],
  [/^uyari\.etiketBasimi:sonuc$/, 'uyari.parca.etiketSonuc.'],
  [/^uyari\.etiketBasimi:ek$/, 'uyari.parca.etiketEk.'],
  [/^uyari\.etiketYazici\.ogrenildi:liste$/, 'uyari.parca.etiketDil.', ', '],
  [/^uyari\.gecmisGunler:ek$/, 'uyari.parca.gecmisGun.'],
  [/^uyari\.menuYenilendi:ek$/, 'uyari.parca.menuYenile.'],
  [/^uyari\.uzaktanRed:ozet$/, 'komut.'],
  [/^sunucu\.uzaktanRed\.elle:liste$/, 'uyari.parca.acikSatis.', '; '],
  [/^sunucu\.uzaktanRed\.kalan:kalan$/, 'uyari.parca.kalanSatis.'],
  [/^uyari\.parca\.kalanSatis\.[^:]+:liste$/, 'uyari.parca.acikSatis.', '; '],
  [/^uyari\.parca\.kalanSatis\.[^:]+:kapanan$/, 'uyari.parca.satisAdi.', ', '],
  [/^komut\.personelDuzenle:liste$/, 'komut.parca.personel.', ', '],
  [/^komut\.urunDuzenle:liste$/, 'komut.parca.urun.', ', '],
  [/^komut\.gunSonuAyari:liste$/, 'komut.parca.gunSonu.', ', '],
  [/^komut\.[^:]+:rol$|^komut\.parca\.[^:]+:rol$/, 'rol.'],
  [/^uyari\.menuKaynagi\.[^:]+:kaynak$/, 'entegre.kaynak.'],
  [/^uyari\.menuKaynagi\.[^:]+:ek$/, 'uyari.parca.menuKaynagi.'],
  [/^uyari\.menuKaynagi\.[^:]+:yedek$/, 'uyari.parca.onceYedek.'],
  [/^uyari\.menuEslendi(?:Fiyat)?:liste$/, 'uyari.parca.menu.', ', '],
  [/^uyari\.menuEslendiFiyat:fiyat$/, 'uyari.parca.menuFiyat.', ', '],
  [/^uyari\.subeKurulumu(?:Profil)?:liste$/, 'uyari.parca.kurulum.', '; '],
];
const birlesikler = new Map<string, { onek: string; ayrac?: string } | null>();
function birlesik(anahtar: string, parca: string) {
  const ad = `${anahtar}:${parca}`;
  let b = birlesikler.get(ad);
  if (b === undefined) {
    const x = BIRLESIK.find(([re]) => re.test(ad));
    birlesikler.set(ad, (b = x ? { onek: x[1], ayrac: x[2] } : null));
  }
  return b;
}
/**
 * Sistemin yazdığı neden (kişinin yazdığı değil): bilinen bir metin değilse ve Türkçe harf taşıyorsa satır yarım çevrilmez,
 * yazıldığı gibi kalır. Harfsiz iletiler ("HTTP 400") olduğu gibi geçer
 */
const SISTEM_NEDENI = /^uyari\.(?:gunGitmedi|gunKurulamadi|bildirim|stokBildirimi|stokOzeti|devirGitmedi|devirSube|okutmaGitmedi|geriYuklemeYok|profilAnlasilmadi|uzaktanRed|surum\.donusYapilmadi|parca\.acikSatis\.[a-z]+):neden$/;
const TURKCE_HARF = /[çğıöşüÇĞİÖŞÜ]/;
const parcaKalibi = (anahtar: string, parca: string) => DAR_PARCALAR.find(([re]) => re.test(`${anahtar}:${parca}`))?.[1] ?? '(.*?)';
/** İç içe neden: kartın metni › platformun nedeni › Getir'in kodu › adı */
const EN_DERIN = 4;
const kacir = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

const sabitMetin = (k: DilAnahtari) => tr[k].replace(/\{\w+\}/g, '');
const sabitHarf = (k: DilAnahtari) => sabitMetin(k).replace(/[^\p{L}]/gu, '').length;
const sunucuAnahtari = (k: DilAnahtari) => k.startsWith('sunucu.') && !k.startsWith('sunucu.paket.odeme.');

function kaliplariKur(kume: Kume): Kalip[] {
  if (kume === 'uyari') return kumeyiKur((k) => (k.startsWith('uyari.') && !k.startsWith('uyari.parca.')) || sunucuAnahtari(k));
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
    const sabitler: string[] = [];
    const govde = tr[k]
      .split(/\{(\w+)\}/)
      .map((p, i) => {
        if (i % 2 === 0) {
          sabitler.push(p);
          return kacir(p);
        }
        adlar.push(p);
        return parcaKalibi(k, p);
      })
      .join('');
    let re: RegExp | undefined;
    out.push({
      anahtar: k,
      adlar,
      sabitler,
      icte: yalnizIcte(k),
      get re() {
        return (re ??= new RegExp(`^${govde}$`, 's'));
      },
    });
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

/**
 * Yalnız cümlenin içinde aranan kısa parçalar ("{neden} ({n})", "kimse", "{label} iptal etti"): sabit metni kısa kalıp denetim
 * satırının tamamına uygulanmaz, tanınmayan satırı yarım çevirirdi
 */
const yalnizIcte = (k: DilAnahtari) => !k.startsWith('uyari.parca.') && sabitHarf(k) < HATA_EN_AZ && (k.startsWith('uyari.') || tr[k].includes('{'));

/** Denetim satırının cümlesi (parçalarına bakmadan) hangi anahtarın: kaynak taraması (tests/uyari-dili.test.ts) bununla sorar */
export function uyariAnahtari(metin: string): { anahtar: DilAnahtari; birlesik: boolean } | null {
  const k = (kaliplar.uyari ??= kaliplariKur('uyari')).find((x) => !x.icte && !!esles(x, metin));
  return k ? { anahtar: k.anahtar, birlesik: k.adlar.some((ad) => !!birlesik(k.anahtar, ad)) } : null;
}
/** Birleşik parçası olan denetim cümleleri: her birinin gerçek satırla denemesi vardır */
export const birlesikAnahtarlar = (): DilAnahtari[] => (kaliplar.uyari ??= kaliplariKur('uyari')).filter((k) => k.adlar.some((ad) => !!birlesik(k.anahtar, ad))).map((k) => k.anahtar);

function eslesen(kalipKumesi: Kalip[], dil: Dil, metin: string, derinlik: number, kume: Kume, magaza: boolean): string | null {
  for (const k of kalipKumesi) {
    if (derinlik === 0 && k.icte && kume === 'uyari') continue;
    const m = esles(k, metin);
    if (!m) continue;
    const degerler: Degerler = {};
    const tam = k.adlar.every((ad, i) => {
      const v = m[i + 1]!;
      const b = birlesik(k.anahtar, ad);
      const c = b ? birlesikCevirisi(b, dil, v, derinlik, kume, magaza) : parcaCevirisi(k.anahtar, ad, dil, v, derinlik, kume, magaza);
      if (c != null) degerler[ad] = c;
      return c != null;
    });
    if (tam) return cevir(dil, magazaAnahtari(k.anahtar, magaza), degerler);
  }
  return null;
}

/** Yalnız sayı ya da tutar ("12", "KSh 1,890", "-₺4,50"): hiçbir metin değildir, kalıplarda aranmaz */
const SAYI = /^(?:[A-Za-z]{0,3}\s?)?[-₺$€£]*\d[\d.,]*$/;
/** Denetim kaydında aynı kişi, ürün ve neden yüzlerce satırda geçer: parçanın çevirisi bir kez aranır */
const parcalar = new Map<string, string | null>();
const PARCA_EN_COK = 5000;

function parcaCevirisi(anahtar: string, ad: string, dil: Dil, v: string, derinlik: number, kume: Kume, magaza: boolean): string | null {
  if (SAYI.test(v)) return v;
  // Depo transferinin yeri: satış alanının adı programındır, depolarınki kişinin yazdığı
  if (/^uyari\.transferIslendi.*:(?:kaynak|hedef)$/.test(`${anahtar}:${ad}`)) return v === tr['stok.yer.magaza'] ? cevir(dil, 'stok.yer.magaza') : v;
  const imza = [anahtar, ad, dil, derinlik, kume, magaza, v].join('\n');
  let c = parcalar.get(imza);
  if (c === undefined) {
    if (parcalar.size >= PARCA_EN_COK) parcalar.clear();
    parcalar.set(imza, (c = parcayiCevir(anahtar, ad, dil, v, derinlik, kume, magaza)));
  }
  return c;
}

/** Yalın parça: bilinen metinse, hazır nedense ya da hazır ödeme türüyse bu dilde; değilse (ad, tutar, not) olduğu gibi. Tanınmayan sistem nedeninde null */
function parcayiCevir(anahtar: string, ad: string, dil: Dil, v: string, derinlik: number, kume: Kume, magaza: boolean): string | null {
  const sistem = SISTEM_NEDENI.test(`${anahtar}:${ad}`);
  // Sistemin nedeni hata iletisi de olabilir (`hata.`)
  const c = derinlik < EN_DERIN && (sunucuCevirisi(dil, v, derinlik + 1, kume, magaza) ?? (sistem ? sunucuCevirisi(dil, v, derinlik + 1, 'sunucu', magaza) : null) ?? listeCevirisi(dil, v, derinlik + 1, kume, magaza));
  if (c) return c;
  if (sistem) return TURKCE_HARF.test(v) ? null : v;
  if (kume !== 'uyari') return v;
  if (anahtar === 'komut.parca.urun.kdv') return v.replace(/%(\d+)/g, '$1%');
  if (ad === 'ad' && /^uyari\.parca\.(?:acikSatis|satisAdi)\./.test(anahtar)) return yerYazisi(dil, v);
  return ad === 'neden' ? nedenYazisi(dil, v, magaza) : ad === 'tur' ? hazirAdi(dil, 'odeme', v, magaza) : v;
}

/** Birleşik parça: bütün bölümleri tanınırsa çevirisi, biri tanınmazsa null; boş ek boş */
function birlesikCevirisi(b: { onek: string; ayrac?: string }, dil: Dil, v: string, derinlik: number, kume: Kume, magaza: boolean): string | null {
  if (!v) return v;
  if (derinlik >= EN_DERIN) return null;
  const kalip = (kaliplar[b.onek] ??= kumeyiKur((k) => k.startsWith(b.onek)));
  const cevrilen = (s: string) => eslesen(kalip, dil, s, derinlik + 1, kume, magaza);
  if (!b.ayrac) return cevrilen(v);
  const bolumler = v.split(b.ayrac);
  const out: string[] = [];
  for (let i = 0; i < bolumler.length; ) {
    let son = i + 1;
    let c = cevrilen(bolumler[i]!);
    while (c == null && son < bolumler.length) c = cevrilen(bolumler.slice(i, ++son).join(b.ayrac));
    if (c == null) return null;
    out.push(c);
    i = son;
  }
  return out.join(b.ayrac);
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

/** Denetim kaydının cümlesi ekranın dilinde (Genel bakış'ın listesi, Denetim kaydı ve CSV'si); bilinmeyen cümlede null */
export const uyariCevirisi = (dil: Dil, metin: string, magaza = etkinMagaza()): string | null =>
  sunucuCevirisi(dil, metin, 0, 'uyari', magaza) ?? (metin ? birlesikCevirisi(ETIKET_AYARI, dil, metin, 0, 'uyari', magaza) : null);
/** Etiket yazıcısının ayar satırı baştan sona alan listesidir ("Etiket boyu 40x30 mm, ters baskı açık") */
const ETIKET_AYARI = { onek: 'uyari.parca.etiketAyar.', ayrac: ', ' };

/** Hata yanıtının iletisi ekranın dilinde (koddan önce), yalnız kendi `sunucu.` anahtarıyla; bilinmeyen iletide null */
export const iletiCevirisi = (dil: Dil, metin: string): string | null => sunucuCevirisi(dil, metin, 0, 'ileti');
