import { cevir, type Degerler, type Dil, type DilAnahtari, magazaAnahtari, sozlukteVar, tr } from './dil/index.js';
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
 * kodu ve anahtarı daha kesindir, src/lib/api.ts); denetim kaydının satırında cümleleri de (`uyari.`), satırın içindeki sistem
 * nedeninde yalnız `sunucu.` metinleri ve `SISTEM_SOZU`
 */
type Kume = 'sunucu' | 'ileti' | 'uyari' | 'sistem';
/** Kümenin adı ya da birleşik parçanın öneki (`BIRLESIK`) */
const kaliplar: Record<string, Kalip[]> = {};
/** `hata.` kalıbının sabit metni en az bu kadar harf: kısası ("{urun} tükendi") cihazın ya da kişinin yazdığına da uyar */
const HATA_EN_AZ = 10;
/** Para simgesi ya da koduyla tutar ("50 ₺", "₺1.234,50", "KES 5,260") */
const SIMGE = '₺$€£';
const TUTAR = `(?:[A-Z${SIMGE}][A-Za-z]{0,3}\\s?)?-?\\d[\\d.,]*(?:\\s?[${SIMGE}])?`;
/** Panelin yazdığı an ("7 Aralık 05:00'ten") */
const FIYAT_ANI = /^(\d{1,2}) (\S+)(?: (\d{4}))? (\d{2}:\d{2})/;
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
  [/^uyari\.(?:tahsilat|tahsilatIptal|odemeIptal|odemeIptalAcildi|odemeKalani|fazla|eksik|acilisBeklenen\w*):tutar$/, `((?:[A-ZÇĞİÖŞÜ${SIMGE}][A-Za-z]{0,3}\\s?)?-?\\d[\\d.,]*)`],
  [/^uyari\.parca\.baglanti\.[^:]+:anahtar$/, '([A-Z][A-Z0-9_]*)'],
  // KDV oranı ("20'li"): paket adedi taşıyan ürün adı ("Su Bardağı 6'lı") bu kalıba uymaz
  [/^sunucu\.kisim\.oran\.[^:]+:n$/, '(\\d+(?:[.,]\\d+)?)'],
  // Ek yalnız ayraçlı parçadır: adında "tükendi" geçen ürün kesilmez
  [/^uyari\.(?:tukendi|satisaAcildi):ek$/, '((?: \\(.*\\))?)'],
  // Cümlenin sabit sözü kısa: kişi en çok dört sözcük, iki noktalı başka bir satırın başı kişinin yerine geçmez
  [/^uyari\.(?:tukendi|satisaAcildi):kisi$/, '((?:[^\\s:;(),#]+ ){0,3}[^\\s:;(),#]+|Uzaktan \\([^)]*\\))'],
  [/^uyari\.parca\.cakisma\.satir:neden$/, '((?:barkod|stok kodu) .*)'],
  [/^uyari\.parca\.okutma\.[^:]+:no$/, '(\\d+)'],
  // "Adisyon 12 · Masa 5 · Deniz": başka bir cümlenin başı adisyonun numarası sayılmaz
  [/^uyari\.parca\.bildirimMetni\.adisyon:no$/, '(\\d+)'],
  [/^uyari\.parca\.bildirimMetni\.(?:kapanisa|internet|eskiSurum\w+):n$/, '(\\S+)'],
  [/^uyari\.parca\.bildirimMetni\.adisyon:ek$/, '((?: · .*)?)'],
  // Deponun adında virgül ve sayı olabilir: satır ve adet tek sözcük, ek yalnız kendi cümlesi
  [/^uyari\.transferIslendi(?:Deneme)?:(?:n|adet)$/, '(\\S+)'],
  [/^uyari\.transferIslendi(?:Deneme)?:ek$/, '((?:, \\S+ satır uygulanmadı)?)'],
  // Ürünün adında iki nokta olabilir, kodda (stok kodu boşluk taşır) olmaz: ad son iki noktaya dek uzar
  [/^uyari\.menuKodCakisma:kod$/, '((?:(?!: ).)+?)'],
  [/^uyari\.odemeCinsi:(?:eski|yeni)$/, '(\\w+)'],
  // Bildirimin başındaki gün ("2 Kas Pzt: "), yoksa boş
  [/^uyari\.parca\.bildirimMetni\.[^:]+:gun$/, '((?:\\d{1,2} [^\\s\\d]+ [^\\s\\d]+: )?)'],
  // Uzaktan işlemin özeti: kişinin ve ürünün adında parantez olabilir ("Çanta (Büyük)"); ayrıntı bilinen sözle başlar
  [/^komut\.(?:personelEkle:rol|urunEkle:tutar)$/, '([^()]*)'],
  [/^komut\.personelDuzenle:liste$/, '((?:ad “|rol |hesabı |indirim sınırı ).*)'],
  [/^komut\.urunDuzenle:liste$/, '((?:ad “|kategori |fiyat |tek boy|L \\S*\\s?\\d|KDV |fiş yeri ).*)'],
  [/^(?:komut\.(?:secenek|ikiz)|(?:sunucu\.(?:ikiz|uzaktan|paketEsleme)|uyari\.uzaktanRed)|uyari\.parca\.(?:ikiz|gecildi|kapanan))[^:]*:(?:n|m|gorunen|gizli)$/, '(\\d+)'],
  [/^sunucu\.uzaktanRed\.vergi\w+:(?:oran|gelen|son)$/, '(\\d+(?:[.,]\\d+)?)'],
  [/^sunucu\.uzaktanRed\.vergiOranlari:oranlar$/, '([\\d., ]+)'],
  [/^sunucu\.fiyatSatiri\.\w+:(?:eski|yeni|fiyat)$/, `(${TUTAR}(?: / ${TUTAR})?)`],
  [/^sunucu\.fiyatSatiri\.\w+:an$/, '(\\d{1,2} \\S+(?: \\d{4})? \\d{2}:\\d{2}\\S*)'],
  [/^sunucu\.fiyatSatiri\.\w+:sabit$/, '((?: · .* bugünkü fiyatında kaldı)?)'],
  [/^sunucu\.uzaktanSonuc\.paneleYazildi\w+:site$/, '((?: \\(.*\\))?)'],
  // Göçün adı boşluksuz ("0041_ornek"); kalan göçlerin sayısı kendi ekindedir
  [/^uyari\.parca\.goc\.[^:]+:ad$/, '([^\\s:]+)'],
  [/^uyari\.parca\.goc\.[^:]+:kalan$/, '((?: ve \\d+ değişiklik daha)?)'],
  [/^sunucu\.ikiz\.[^:]+:yedek$/, '((?: \\([^()]*\\))?)'],
  [/^sunucu\.panelFiyat\.[^:]+:simdi$/, '((?: \\(sitede şimdi [^()]*\\))?)'],
  [/^sunucu\.panelFiyat\.siteDegerKod:kod$/, '([A-Za-z][\\w.]*)'],
  [/^sunucu\.panelFiyat\.[^:]+:kod$/, '(\\d+)'],
  // Kalemin kimliği tek sözcüktür ve rakam taşır: adı "kalem"le başlayan ürün çevrilmez
  [/^sunucu\.kayit\.kalemNo:id$/, '((?=\\S*\\d)[\\w-]+)'],
  [/^sunucu\.panelFiyat\.[^:]+:anahtar$/, '([A-Z][A-Z0-9_]*)'],
  [/^sunucu\.panelFiyat\.[^:]+:site$/, '([^\\s()]+)'],
  // Ağ hatasının nedeni ayraçla biter: panelin "Siteye ulaşılamadı (HTTP 500); …" cümlesi bu kalıba uymaz
  [/^sunucu\.siteMenu\.ulasilamadi:why$/, '((?:(?!\\); ).)*)'],
  // Nedenin kendisinde de ayraç olabilir ("(sitede şimdi 135 ₺)"): şubeler sondaki ayraçtadır
  [/^sunucu\.panelFiyat\.[^:]+:adlar$/, '([^()]*)'],
  [/^sunucu\.panelFiyat\.ustSinir:tutar$/, `(${TUTAR})`],
  // Panel erişimi satırı: e-posta tek sözcük, rolün adında ayraç yok
  [/^sunucu\.uyeGecmis\.\w+:kisi$/, '(\\S+)'],
  [/^sunucu\.uyeGecmis\.\w+:(?:rol|eski)$/, '([^()]*)'],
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
  [/^uyari\.(?:tukendi|satisaAcildi):ek$|^uyari\.parca\.satis\.kapaliydi:ek$/, 'uyari.parca.satis.'],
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
  [/^uyari\.etiketBasimi(?:Sayisiz)?:sonuc$/, 'uyari.parca.etiketSonuc.'],
  [/^uyari\.etiketBasimi:ek$/, 'uyari.parca.etiketEk.'],
  [/^uyari\.etiketYazici\.ogrenildi:liste$/, 'uyari.parca.etiketDil.', ', '],
  [/^uyari\.gecmisGunler:ek$/, 'uyari.parca.gecmisGun.'],
  [/^uyari\.menuYenilendi:ek$/, 'uyari.parca.menuYenile.'],
  [/^uyari\.bildirim:neden$/, 'uyari.parca.bildirimNeden.'],
  [/^uyari\.bildirim:metin$/, 'uyari.parca.bildirimMetni.', '. '],
  [/^uyari\.profilKilitli:liste$/, 'uyari.parca.profilAlani.', ', '],
  [/^uyari\.uzaktanRed:ozet$/, 'komut.'],
  [/^sunucu\.uzaktanRed\.elle:liste$/, 'uyari.parca.acikSatis.', '; '],
  [/^sunucu\.uzaktanRed\.kalan:kalan$/, 'uyari.parca.kalanSatis.'],
  [/^uyari\.parca\.kalanSatis\.[^:]+:liste$/, 'uyari.parca.acikSatis.', '; '],
  [/^uyari\.parca\.kalanSatis\.[^:]+:kapanan$/, 'uyari.parca.satisAdi.', ', '],
  [/^komut\.personelDuzenle:liste$/, 'komut.parca.personel.', ', '],
  [/^komut\.urunDuzenle:liste$/, 'komut.parca.urun.', ', '],
  [/^komut\.gunSonuAyari:liste$/, 'komut.parca.gunSonu.', ', '],
  [/^komut\.[^:]+:rol$|^komut\.parca\.[^:]+:rol$/, 'rol.'],
  [/^sunucu\.uyeGecmis\.\w+:(?:rol|eski)$/, 'hesap.uyeRol.'],
  [/^sunucu\.kayitBulunamadi:kayit$/, 'bulunamayan.'],
  [/^hata\.tam_birim(?:\.ondalik)?:alan$/, 'hata.tutarAlani.'],
  [/^hata\.tam_birim:birim$/, 'birimAdi.'],
  [/^sunucu\.uzaktanSonuc\.gunSonuAlindi:kapanan$/, 'uyari.parca.kapananSatis.'],
  [/^sunucu\.uzaktanRed\.kapananla:kapanan$|^uyari\.parca\.kapananSatis\.[^:]+:kapanan$/, 'uyari.parca.satisAdi.', ', '],
  [/^sunucu\.uzaktanSonuc\.rapor\w+:ek$/, 'uyari.parca.menuRaporu.'],
  [/^sunucu\.uzaktanSonuc\.gecildi:yeni$/, 'uyari.parca.gecildi.'],
  [/^sunucu\.uzaktanSonuc\.paneleYazildi\w+:site$/, 'uyari.parca.siteyeDe.'],
  [/^sunucu\.fiyatSatiri\.\w+:sabit$/, 'uyari.parca.fiyatSabit.'],
  [/^sunucu\.panelFiyat\.\w+:simdi$/, 'uyari.parca.sitedeSimdi.'],
  [/^sunucu\.panelFiyat\.siteDeger:alan$/, 'uyari.parca.siteAlani.'],
  [/^sunucu\.surum\.gocGeriAlinamaz:ayrinti$/, 'uyari.parca.goc.'],
  [/^uyari\.parca\.goc\.[^:]+:neden$/, 'uyari.parca.gocNeden.'],
  [/^uyari\.parca\.goc\.[^:]+:kalan$/, 'uyari.parca.gocKalan.'],
  [/^sunucu\.ikiz\.\w+:ozet$/, 'uyari.parca.ikizOzeti.', ', '],
  [/^sunucu\.ikiz\.\w+:atlanan$/, 'uyari.parca.ikizAtlanan.'],
  [/^sunucu\.ikiz\.\w+:buyuk$/, 'uyari.parca.ikizBuyuk.'],
  [/^sunucu\.ikiz\.\w+:ek$/, 'uyari.parca.ikizEk.', '; '],
  [/^sunucu\.ikiz\.\w+:dokum$|^uyari\.parca\.ikizEk\.\w+:dokum$/, 'ikiz.grup.', ', '],
  [/^uyari\.menuKaynagi\.[^:]+:kaynak$/, 'entegre.kaynak.'],
  [/^uyari\.menuKaynagi\.[^:]+:ek$/, 'uyari.parca.menuKaynagi.'],
  [/^uyari\.menuKaynagi\.[^:]+:yedek$/, 'uyari.parca.onceYedek.'],
  [/^uyari\.menuEslendi(?:Fiyat)?:liste$/, 'uyari.parca.menu.', ', '],
  [/^uyari\.menuEslendiFiyat:fiyat$/, 'uyari.parca.menuFiyat.', ', '],
  [/^uyari\.subeKurulumu(?:Profil)?:liste$/, 'uyari.parca.kurulum.', '; '],
  [/^uyari\.parca\.etiketAyar\.[^:]+:alan$/, 'uyari.parca.etiketAlan.'],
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
 * Denetim cümlesinde programın sözünü taşıyabilen parçalar (`anahtar:parça` → aranacak anahtarlar, liste ise ayracı). Parça
 * yalnız kendi anahtarlarıyla aranır, tutmazsa yazıldığı gibi kalır. Burada, `BIRLESIK`'te ve `SISTEM_NEDENI`'nde olmayan
 * parça kişinin yazdığıdır (ürün, kişi, kategori, müşteri, not) ve hiçbir kalıpla aranmaz: "Su Bardağı 6'lı", "2 adet fazla" ve
 * "Diğer" adlı ürün olduğu gibi durur (tests/uyari-dili.test.ts)
 */
const FARK_YONU = /^uyari\.(?:fazla|eksik)$/;
const YOKLUK = /^uyari\.(?:yok|sayilmadi|denk)$/;
const PROFIL_ADI = /^uyari\.profilFarkli\.(?:kafeAdi|magazaAdi)$/;
const KISI_YERINE = /^uyari\.(?:birPersonel|bilinmeyenPersonel|uzaktanParola|uzaktanBilinmeyen|uzaktanPatron)$/;
const BILINEN: readonly [RegExp, RegExp, string?][] = [
  [/^uyari\.[^:]+:(?:kisi|kim)$/, KISI_YERINE],
  [/^komut\.[^:]+:ad$/, /^uyari\.bilinmeyenPersonel$|^sunucu\.kayit\.(?:urun|secenek)$/],
  [/^komut\.servisModu:mod$/, /^ayarlar\.mod\.\w+\.ad$/],
  [/^komut\.parca\.urun\.kategoriDegisim:yeni$/, /^uyari\.degisti$/],
  [/^uyari\.(?:belge|transfer)Islendi(?:Deneme)?:onaylayan$/, /^uyari\.panelAdi$/],
  [/^uyari\.pin\w+:sure$/, /^uyari\.(?:dakika|saniye)(?:Bir)?$/],
  [/^uyari\.islemKoduAyari:(?:eski|yeni)$/, /^uyari\.kod(?:Sorulmaz|Istege|Zorunlu)$/],
  [/^uyari\.(?:ayar|ayarKilitli|ilkZ|barkodCevrildi|parca\.bildirim\.[^:]+):(?:eski|yeni)$/, /^uyari\.(?:acik|kapali|bos)$/],
  [/^uyari\.(?:acilisDenemesi|kapanisDenemesi|acilisDuzeltmeDenemesi|acilisBeklenen\w+):fark$/, FARK_YONU],
  [/^uyari\.acildi:tutar$/, /^uyari\.acilisBeklenen/],
  [/^uyari\.acilisDuzeltildi:yeni$/, /^uyari\.(?:onaylayan|onaylayanUzaktan|uzaktan)$/],
  [/^uyari\.calisanlar:liste$/, /^uyari\.kimse$/],
  [/^uyari\.(?:gunSonu|gunSonuOto|yenidenSayim|foy|fark|vardiyaFarki\w*):(?:fark|tutar|gun)$|^uyari\.(?:menuBaglandi|vergiKodu|yenidenSayim|parca\.(?:tutar|menuFiyat)\.[^:]+):(?:eski|yeni|kodEski|kodYeni)$/, YOKLUK],
  [/^uyari\.(?:devir|vardiyaSayimi):fark$/, /^uyari\.(?:fark|farkYok|vardiyaFarki\w*)$/],
  [/^uyari\.(?:deneme|gecis|stokGeri)\w+:yedek$|^uyari\.ornekHesaplar:liste$|^uyari\.(?:subeDogrulandi|subeDogrulandiKisi|dogrulamaBekliyor):once$/, /^uyari\.(?:ornekHesaplar|subeDogrulandi|subeDogrulandiKisi|dogrulamaBekliyor)$/],
  [/^uyari\.(?:denemeGunuSilindi|gecisSilindi\w*):iade$/, /^uyari\.iadeBelgesi$/],
  [/^uyari\.devir:ek$/, /^uyari\.devirPin$/],
  [/^uyari\.(?:kalemIptal|kalemIade|tamami\w*):ek$/, /^uyari\.yazdirildiktan$/],
  [/^uyari\.transferIslendi\w*:ek$/, /^uyari\.uygulanmayanEk$/],
  [/^uyari\.belgeIslendi\w*:net$/, /^uyari\.uygulanmayanli$/],
  [/^uyari\.(?:belge|transfer)\w+:tur$/, /^uyari\.belge\./],
  [/^uyari\.belgeBekliyor:neden$|^uyari\.bekleme\.[^:]+:neden$/, /^uyari\.bekleme\./],
  [/^uyari\.okutma\w+:belge$/, /^uyari\.parca\.okutma\./],
  [/^uyari\.indirimYayildi:ne$/, /^uyari\.(?:birlestirdi|tasidi)$/],
  [/^uyari\.tamami(?:Adina)?:ne$/, /^uyari\.(?:odenmezOlarak|zayiOlarak)$/],
  [/^uyari\.[^:]+:sifat$/, /^uyari\.(?:personel|musteri)$/],
  [/^uyari\.profil:ozet$/, /^uyari\.profilOzeti$/],
  [/^uyari\.profilOzeti:tur$|^uyari\.parca\.profilAlani\.isTuru:(?:eski|yeni)$/, /^uyari\.(?:perakende|kafe)$/],
  [/^uyari\.(?:profilFarkli|parca\.bildirimMetni\.profilFark):(?:eski|yeni)$|^uyari\.subeKurulumuProfil:profil$/, PROFIL_ADI],
  [/^uyari\.(?:profilFarkli|parca\.bildirimMetni\.profilDegismedi):ne$/, /^uyari\.profilFarkli\.(?:magaza|kafe)$/],
  [/^uyari\.profilFarkli:ek$/, /^uyari\.profilFarkli\.kalan$/],
  [/^uyari\.profilFarkli\.kalan:liste$/, /^uyari\.parca\.kafeKalani\./, ', '],
  [/^uyari\.ornekKaldi:neden$/, /^uyari\.ornekKaldi\./],
  [/^uyari\.(?:stokOzeti|devirGitmedi|devirSube|devirEksik):ne$/, /^uyari\.(?:ozet|devir)\./],
  [/^uyari\.devirEksik:liste$/, /^uyari\.parca\.devir\./, '; '],
  [/^uyari\.menuKodCakismaCok:liste$/, /^uyari\.parca\.cakisma\./, '; '],
  [/^uyari\.parca\.cakisma\.satir:neden$/, /^sunucu\.panelMagaza\.yer\.(?:barkod|stokKodu)$/],
  [/^sunucu\.panelMagaza\.yer\.[^:]+:yer$/, /^sunucu\.panelMagaza\.yer\.(?:gizli|kaldirildi)$/],
  [/^uyari\.(?:gunGitmedi|gunKurulamadi|gunZ):gun$/, /^uyari\.(?:gun|gunZ)$/],
  [/^uyari\.islemKoduTekrar:yer$/, /^islemKodu\.yer\./],
  [/^uyari\.parca\.hesap\.dil:dil$/, /^uyari\.(?:dilTurkce|varsayilan)$/],
  [/^uyari\.parca\.etiketAyar\.yazici:ad$/, /^uyari\.adsizYazici$/],
  [/^uyari\.parca\.tutar\.kategori:ad(?:Eski|Yeni)$/, /^uyari\.bilinmeyenKategori$/],
  [/^uyari\.parca\.tutar\.yer:yer(?:Eski|Yeni)$|^komut\.parca\.urun\.yer\w*:(?:deger|eski|yeni)$/, /^uyari\.(?:kategoriYeri|bilinmeyenIstasyon|degisti)$/],
];
const bilinenler = new Map<string, { ad: string; anahtarlar: RegExp; ayrac?: string } | null>();
function bilinen(anahtar: string, parca: string) {
  const ad = `${anahtar}:${parca}`;
  let b = bilinenler.get(ad);
  if (b === undefined) {
    const x = BILINEN.find(([re]) => re.test(ad));
    bilinenler.set(ad, (b = x ? { ad: `bilinen ${x[1].source}`, anahtarlar: x[1], ayrac: x[2] } : null));
  }
  return b;
}
/** Sunucunun metninin içindeki ad (`sunucu.`, `hata.`): denetim cümlesinde o da olduğu gibi kalır */
const AD_PARCASI = /^(?:sunucu|hata)\.[^:]+:(?:ad|adlar|name\d?|urun|sahip|kisi|musteri|kategori|label|who)$/;

/**
 * Sistemin yazdığı neden (kişinin yazdığı değil): bilinen bir metin değilse ve Türkçe harf taşıyorsa satır yarım çevrilmez,
 * yazıldığı gibi kalır. Harfsiz iletiler ("HTTP 400") olduğu gibi geçer
 */
const SISTEM_NEDENI = /^uyari\.(?:gunGitmedi|gunKurulamadi|stokBildirimi|stokOzeti|devirGitmedi|devirSube|okutmaGitmedi|geriYuklemeYok|profilAnlasilmadi|uzaktanRed|surum\.donusYapilmadi|parca\.acikSatis\.[a-z]+|parca\.bildirimMetni\.(?:kurulamadi|pavoNeden)):neden$/;
/** İki cümle yan yana (kasanın reddi ve iptal edilen satışlar, yarım yazım ve nedeni, neden ve sabitlenen şubeler): neden tanınmazsa öbürü de çevrilmez */
const IKI_CUMLE = /^sunucu\.(?:uzaktanRed\.kapananla|uzaktanSonuc\.fiyatYarimNeden|panelFiyat\.sabitlendi(?:Kesik)?):neden$/;
/** Sistemin nedeninde aranan denetim sözleri (`sunucu.` metinlerinin yanında) */
const SISTEM_SOZU = /^uyari\.(?:saatIleri|kurulamadi|satisNeden\.\w+)$/;
/** Telefon bildiriminde nedenin sonu kesilir (server/sync/lafmaliyet.ts `clip`): tanınmaz, tamamı günün kendi satırındadır */
const KESIK_NEDEN = /^uyari\.parca\.bildirimMetni\.kurulamadi:neden$/;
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
  if (kume === 'sistem') return kumeyiKur((k) => SISTEM_SOZU.test(k) || sunucuAnahtari(k));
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
  const aranan = kume === 'uyari' && derinlik > 0 ? 'sistem' : kume;
  return eslesen((kaliplar[aranan] ??= kaliplariKur(aranan)), dil, metin, derinlik, icKume, magaza) ?? (dogrulanacakOdeme(metin) ? paketOdemesi(dil, metin) : null);
}

let notKaliplari: Kalip[] | null = null;
/** Platformun yazdığı sabit söz ("Kapıyı çalmayın", "Teslim kodu 4821"); müşterinin yazdığında null (siparisNotu, kafe-dil.ts) */
export function paketNotu(dil: Dil, parca: string): string | null {
  notKaliplari ??= kumeyiKur((k) => k.startsWith('sunucu.paket.not.'));
  return eslesen(notKaliplari, dil, parca, 0, 'sunucu', false);
}

/**
 * Yalnız cümlenin içinde aranan kısa parçalar ("{neden} ({n})", "kimse", "{label} iptal etti"): sabit metni kısa kalıp denetim
 * satırının tamamına uygulanmaz, tanınmayan satırı yarım çevirirdi. "{kisi}: {urun} tükendi" kısadır ama bütün satırdır
 */
const yalnizIcte = (k: DilAnahtari) => k !== 'uyari.tukendi' && !k.startsWith('uyari.parca.') && sabitHarf(k) < HATA_EN_AZ && (k.startsWith('uyari.') || tr[k].includes('{'));

/** Denetim satırının cümlesi (parçalarına bakmadan) hangi anahtarın: kaynak taraması (tests/uyari-dili.test.ts) bununla sorar */
export function uyariAnahtari(metin: string): { anahtar: DilAnahtari; birlesik: boolean } | null {
  const k = (kaliplar.uyari ??= kaliplariKur('uyari')).find((x) => !x.icte && !!esles(x, metin));
  return k ? { anahtar: k.anahtar, birlesik: k.adlar.some((ad) => !!birlesik(k.anahtar, ad)) } : null;
}
/** Birleşik parçası olan denetim cümleleri: her birinin gerçek satırla denemesi vardır */
export const birlesikAnahtarlar = (): DilAnahtari[] => (kaliplar.uyari ??= kaliplariKur('uyari')).filter((k) => k.adlar.some((ad) => !!birlesik(k.anahtar, ad))).map((k) => k.anahtar);

/**
 * Şubenin sözü: rolün mağazadaki adı `rol.magaza.` (shared/profil-ekranlari.ts `rolAnahtari`), yetkinin mağazadaki adı `yetki.magaza.` ve (mağaza siteye bağlanmaz) `yetki.sitesiz.` altındadır; Roller ekranıyla
 * aynı ad (shared/profil-ekranlari.ts `yetkiAdi`)
 */
function sozAnahtari(k: DilAnahtari, magaza: boolean): DilAnahtari {
  if (magaza && k.startsWith('rol.')) return [`rol.magaza.${k.slice('rol.'.length)}`].find(sozlukteVar) ?? k;
  if (!magaza || !k.startsWith('yetki.')) return magazaAnahtari(k, magaza);
  const ad = k.slice('yetki.'.length);
  return [`yetki.magaza.${ad}`, `yetki.sitesiz.${ad}`].find(sozlukteVar) ?? k;
}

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
    if (tam) return cevir(dil, sozAnahtari(k.anahtar, magaza), degerler);
  }
  return null;
}

const AYLAR = { Oca: 'Jan', Şub: 'Feb', Mar: 'Mar', Nis: 'Apr', May: 'May', Haz: 'Jun', Tem: 'Jul', Ağu: 'Aug', Eyl: 'Sep', Eki: 'Oct', Kas: 'Nov', Ara: 'Dec' } as const;
const GUNLER = { Pzt: 'Mon', Sal: 'Tue', Çar: 'Wed', Per: 'Thu', Cum: 'Fri', Cmt: 'Sat', Paz: 'Sun' } as const;
const AY_ADLARI = Object.values(AYLAR);
const KISA_TARIH = new RegExp(`\\b(\\d{1,2}) (${Object.keys(AYLAR).join('|')}) (${Object.keys(GUNLER).join('|')})(?![\\p{L}\\d])`, 'gu');
/** "2 Kas Pzt" → "Mon, 2 Nov" */
export const kisaTarihYaz = (metin: string) => metin.replace(KISA_TARIH, (_, gun: string, ay: string, hafta: string) => `${GUNLER[hafta as keyof typeof GUNLER]}, ${gun} ${AYLAR[ay as keyof typeof AYLAR]}`);
/** Kısa tarih ve "02.11.2026" → "2 Nov 2026" */
const tarihYaz = (metin: string) => kisaTarihYaz(metin).replace(/\b(\d{2})\.(\d{2})\.(\d{4})\b/g, (x, g: string, a: string, y: string) => (AY_ADLARI[Number(a) - 1] ? `${Number(g)} ${AY_ADLARI[Number(a) - 1]} ${y}` : x));

/** Yalnız sayı ya da tutar ("12", "KSh 1,890", "-₺4,50"): hiçbir metin değildir, kalıplarda aranmaz */
const SAYI = /^(?:[A-Za-z]{0,3}\s?)?[-₺$€£]*\d[\d.,]*$/;
/** Denetim kaydında aynı kişi, ürün ve neden yüzlerce satırda geçer: parçanın çevirisi bir kez aranır */
const parcalar = new Map<string, string | null>();
const PARCA_EN_COK = 5000;

/** Tarih ve ondalıklı sayı taşıyan parçalar: biçimi yalnız burada değişir, adın ve notun içindeki tarih değişmez */
const TAM_TARIH = /^\d{2}\.\d{2}\.\d{4}/;
const TARIH_PARCASI = /^uyari\.[^:]+:(?:tarih|gun|bas|son|an)$/;
const ONDALIK_PARCASI = /^(?:uyari|komut)\.[^:]+:(?:oran\w*|toplam|mm)$/;

function parcaCevirisi(anahtar: string, ad: string, dil: Dil, v: string, derinlik: number, kume: Kume, magaza: boolean): string | null {
  if (kume === 'uyari' && ONDALIK_PARCASI.test(`${anahtar}:${ad}`)) return v.replace(/^(\d+),(\d+)$/, '$1.$2');
  if (kume === 'uyari' && TAM_TARIH.test(v) && TARIH_PARCASI.test(`${anahtar}:${ad}`)) return tarihYaz(v);
  if (SAYI.test(v)) return v;
  const an = /^sunucu\.fiyatSatiri\.\w+:an$/.test(`${anahtar}:${ad}`) ? FIYAT_ANI.exec(v) : null;
  if (an) return [an[1], AYLAR[an[2]!.slice(0, 3) as keyof typeof AYLAR] ?? an[2], an[3], an[4]].filter(Boolean).join(' ');
  // Depo transferinin yeri: satış alanının adı programındır, depolarınki kişinin yazdığı
  if (/^uyari\.transferIslendi.*:(?:kaynak|hedef)$/.test(`${anahtar}:${ad}`)) return v === tr['stok.yer.magaza'] ? cevir(dil, 'stok.yer.magaza') : v;
  // Ödeme türünün cinsi kayıtta koduyla durur ("mobil"): Ödeme türleri ekranındaki adıyla yazılır
  if (anahtar === 'uyari.odemeCinsi' && (ad === 'eski' || ad === 'yeni')) return sozlukteVar(`odemeTurleri.tur.${v}`) ? cevir(dil, `odemeTurleri.tur.${v}` as DilAnahtari) : v;
  if (ad === 'kesik') return '…';
  const imza = [anahtar, ad, dil, derinlik, kume, magaza, v].join('\n');
  let c = parcalar.get(imza);
  if (c === undefined) {
    if (parcalar.size >= PARCA_EN_COK) parcalar.clear();
    parcalar.set(imza, (c = parcayiCevir(anahtar, ad, dil, v, derinlik, kume, magaza)));
  }
  return c;
}

/**
 * Yalın parça. Denetim cümlesinde: `BILINEN` parça kendi anahtarlarıyla, sistemin nedeni bilinen metinlerle, kişinin seçtiği
 * neden ve ödeme türü hazır adsa sözlükten; öbürü (ad, tutar, not) olduğu gibi. Tanınmayan sistem nedeninde null. Öbür
 * metinlerde parça bilinen bir metinse çevrilir
 */
function parcayiCevir(anahtar: string, ad: string, dil: Dil, v: string, derinlik: number, kume: Kume, magaza: boolean): string | null {
  const yer = `${anahtar}:${ad}`;
  const genel = (k: Kume) => (derinlik < EN_DERIN ? (sunucuCevirisi(dil, v, derinlik + 1, k, magaza) ?? listeCevirisi(dil, v, derinlik + 1, k, magaza)) : null);
  if (IKI_CUMLE.test(yer)) return genel(kume) ?? sunucuCevirisi(dil, v, derinlik + 1, 'sunucu', magaza);
  if (kume !== 'uyari') return genel(kume) || v;
  const b = bilinen(anahtar, ad);
  if (b) {
    const kalip = (kaliplar[b.ad] ??= kumeyiKur((k) => b.anahtarlar.test(k)));
    const c = derinlik < EN_DERIN ? (b.ayrac ? bolumCevirisi(kalip, b.ayrac, dil, v, derinlik, kume, magaza) : eslesen(kalip, dil, v, derinlik + 1, kume, magaza)) : null;
    return c ?? (TARIH_PARCASI.test(yer) ? tarihYaz(v) : v);
  }
  if (TARIH_PARCASI.test(yer)) return tarihYaz(v);
  if (KESIK_NEDEN.test(yer) && v.endsWith('…') && TURKCE_HARF.test(v)) return cevir(dil, 'uyari.parca.kesikNeden');
  if (SISTEM_NEDENI.test(yer)) {
    const tam = (m: string) => sunucuCevirisi(dil, m, derinlik + 1, kume, magaza) ?? sunucuCevirisi(dil, m, derinlik + 1, 'sunucu', magaza);
    const c = genel(kume) ?? sunucuCevirisi(dil, v, derinlik + 1, 'sunucu', magaza);
    // Uzaktan işlemin reddi kayda da kesilmiş hâliyle yazılır (server/sync/kontrol.ts `redKaydi`)
    return (yer === 'uyari.uzaktanRed:neden' ? (tam(v) ?? kesikCevirisi(v, tam) ?? c) : c) || (TURKCE_HARF.test(v) ? null : v);
  }
  if (/^(?:sunucu|hata)\./.test(anahtar) || anahtar === 'uyari.saatIleri') return AD_PARCASI.test(yer) ? v : genel(kume) || tarihYaz(v);
  if (anahtar === 'komut.parca.urun.kdv') return v.replace(/%(\d+)(?:,(\d+))?/g, (_, tam: string, kesir?: string) => `${tam}${kesir ? `.${kesir}` : ''}%`);
  if (ad === 'ad' && /^uyari\.parca\.(?:acikSatis|satisAdi)\./.test(anahtar)) return yerYazisi(dil, v);
  return ad === 'neden' ? nedenYazisi(dil, v, magaza) : ad === 'tur' ? hazirAdi(dil, 'odeme', v, magaza) : v;
}

/** Birleşik parça: bütün bölümleri tanınırsa çevirisi, biri tanınmazsa null; boş ek boş */
function birlesikCevirisi(b: { onek: string; ayrac?: string }, dil: Dil, v: string, derinlik: number, kume: Kume, magaza: boolean): string | null {
  if (!v) return v;
  if (derinlik >= EN_DERIN) return null;
  const kalip = (kaliplar[b.onek] ??= kumeyiKur((k) => k.startsWith(b.onek)));
  return b.ayrac ? bolumCevirisi(kalip, b.ayrac, dil, v, derinlik, kume, magaza) : eslesen(kalip, dil, v, derinlik + 1, kume, magaza);
}

/** Ayraçlı listenin her bölümü kalıplardan biriyle; bölümün kendisi ayracı taşıyabilir. Biri tanınmazsa null */
function bolumCevirisi(kalip: Kalip[], ayrac: string, dil: Dil, v: string, derinlik: number, kume: Kume, magaza: boolean): string | null {
  const cevrilen = (s: string) => eslesen(kalip, dil, s, derinlik + 1, kume, magaza);
  const bolumler = v.split(ayrac);
  const out: string[] = [];
  for (let i = 0; i < bolumler.length; ) {
    let son = i + 1;
    let c = cevrilen(bolumler[i]!);
    while (c == null && son < bolumler.length) c = cevrilen(bolumler.slice(i, ++son).join(ayrac));
    if (c == null) return null;
    out.push(c);
    i = son;
  }
  return out.join(ayrac);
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

/** Kişinin adı yerine programın yazdığı söz ("Bir personel", "Uzaktan (parolalı giriş)"); kişinin adında null */
export const kisiSozu = (dil: Dil, ad: string): string | null => eslesen((kaliplar.kisi ??= kumeyiKur((k) => KISI_YERINE.test(k))), dil, ad, 1, 'uyari', false);

/** Hata yanıtının iletisi ekranın dilinde (koddan önce), yalnız kendi `sunucu.` anahtarıyla; bilinmeyen iletide null */
export const iletiCevirisi = (dil: Dil, metin: string): string | null => sunucuCevirisi(dil, metin, 0, 'ileti');

/** Telefon bildirimleri: başlık ya da metnin tamamı bir anahtar, değilse cümle cümle */
const BILDIRIM_METNI = { onek: 'uyari.parca.bildirimMetni.', ayrac: '. ' };
/**
 * Telefon bildiriminin başlığı ya da metni abonenin dilinde (api/_bildirim.ts; kasa ve Merkez Türkçe yazar): Türkçede ve
 * tanınmayan metinde olduğu gibi. `magaza`: bildirimi yazan kasa mağazanın ("Sale 12", kafede "Bill 12")
 */
export function bildirimMetni(dil: Dil, metin: string, magaza = false): string {
  if (dil === 'tr' || !metin) return metin;
  return birlesikCevirisi({ onek: BILDIRIM_METNI.onek }, dil, metin, 0, 'uyari', magaza) ?? birlesikCevirisi(BILDIRIM_METNI, dil, metin, 0, 'uyari', magaza) ?? metin;
}

/** Uzaktan işlemin özeti (shared/kontrol.ts `komutOzeti`) ekranın dilinde; tanınmayan özette null. Yalnız çizerken: karşılaştırma saklanan metinle */
export const komutCevirisi = (dil: Dil, ozet: string, magaza = etkinMagaza()): string | null =>
  eslesen((kaliplar['komut.satir'] ??= kumeyiKur((k) => k.startsWith('komut.') && !k.startsWith('komut.parca.'))), dil, ozet, 1, 'uyari', magaza);

/** Saklarken düz kesilen boylar: sonuç (shared/kontrol.ts `SONUC_MESAJ_EN_COK`) ve özet; sözcük sınırında kesilen sonuç "…" ile biter */
const KESIM_BOYLARI = [300, 200];
/** Kesiğin gerisinde aranan bölüm sonları (liste, cümle, not) */
const BOLUM_SONU = /; |, |\. | · |: /g;
/** Düşecek parçada biten bir bölüm var ("… #12 (…); "): yarım değildir, tanınmadığı için düşürülmez */
const BITEN_BOLUM = /\)(?:; |, |\. )/;

/**
 * Uzun olduğu için kesilmiş metnin çevirisi: `tam` kesiğin gerisindeki en uzun bölümde tutunca o bölüme dek çevrilir (açık
 * kalan ayraç kapatılıp bakılır), kesikte kalan yarım bölüm düşer, sonunda "…" durur. Kesik olmayan ya da başı tanınmayan
 * metinde null
 */
function kesikCevirisi(metin: string, tam: (m: string) => string | null): string | null {
  const isaretli = metin.endsWith('…');
  if (!isaretli && !KESIM_BOYLARI.includes(metin.length)) return null;
  const govde = isaretli ? metin.slice(0, -1) : metin;
  const dene = (bas: string, kapanislar: readonly string[]): string | null => {
    for (const k of kapanislar) {
      const c = tam(bas + k);
      if (c != null) return `${k === ')' && c.endsWith(')') ? c.slice(0, -1) : c}…`;
    }
    return null;
  };
  const butun = dene(govde, ['']);
  if (butun != null) return butun;
  // Ayracın hemen ardından kesilen metnin son bölümü tamdır: sondaki boşluk o ayracı da buldurur
  for (const m of [...`${govde} `.matchAll(BOLUM_SONU)].reverse()) {
    if (BITEN_BOLUM.test(govde.slice(m.index + m[0].length))) return null;
    const c = m[0] === ': ' ? dene(`${govde.slice(0, m.index)}: `, ['']) : dene(govde.slice(0, m.index), ['', ')', '.']);
    if (c != null) return c;
  }
  // Tek ayrıntının ortasında kesilmiş özet: ad ve kategori kişinin yazdığıdır, kesik hâliyle durur
  return dene(govde, [')']);
}

/**
 * Uzaktan'ın bekleyen ve geçmiş satırının metni (özet, kasanın sonucu ve reddi, bulutun iletisi) ekranın dilinde: Türkçede ve
 * tanınmayan metinde olduğu gibi. Satışın ve kişinin adı denetim cümlesindeki gibi korunur ("Satış #12" → "Sale #12").
 * Uzun olduğu için kesilen metin de İngilizce (`kesikCevirisi`)
 */
export function islemMetni(dil: Dil, metin: string, magaza = etkinMagaza()): string {
  if (dil === 'tr' || !metin) return metin;
  const tam = (m: string) => komutCevirisi(dil, m, magaza) ?? sunucuCevirisi(dil, m, 0, 'uyari', magaza) ?? sunucuCevirisi(dil, m, 0, 'sunucu', magaza);
  return tam(metin) ?? kesikCevirisi(metin, tam) ?? sunucuMetni(dil, metin, magaza);
}
