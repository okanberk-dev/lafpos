import type { SubeProfili } from '@shared/profil';
import { ekAcik, kapiAcik, type ProfilKapiAnahtari } from '@shared/profil-ekranlari';
import type { Permission } from '@shared/permissions';
import { TERIM_KAPILARI, type TerimAdi } from '@shared/terimler';
import type { Dil } from '@shared/dil';
import { ALAN_ADI } from '@shared/eski-adlar';
import { FAQ_EN, FAQ_GRUPLARI_EN, FAQ_SIPARIS_GRUBU_EN } from './faq-en';

/**
 * Sık sorulan sorular (`/yardim`): kasadaki kişinin ve yöneticinin gerçekten sorduğu sorular. Yanıtlar yalnız kodun ve
 * `docs/`'un anlattığını söyler (02-PLAN, 03-ENTEGRASYON, 04-YAZARKASA, 05-KASA-BILGISAYARI, 07-UZAKTAN-ERISIM;
 * yapılmamışlar KALANLAR.md'de): olmayan özellik yazılmaz.
 *
 * Ekrandaki düğme ve menü adları `[[…]]` içinde, yol `›` ile (`[[Yönetim › Personel]]`); sayfa onları etiket gibi çizer.
 * `tests/sss.test.ts` her adın arayüzde gerçekten yazdığını denetler: düğmenin adı değişirse test düşer, yanıt düzeltilir.
 *
 * Rol gözetilir: her soru yalnız işi o kişiye düşene görünür (`show`), maliyet ve kâr yalnız `rapor.maliyet`, kasa
 * rakamları yalnız onları gören (`seesCash`: sunucuyla aynı kural, kasa.rakam ya da rapor.gor) olana anlatılır; gerisi
 * kör kasadır. Yanıtta hiçbir zaman verinin kendisi (tutar) yazmaz.
 * İngilizcesi `faq-en.ts`'te (`FaqContext.dil`): hangi sorunun kime görüneceği burada, iki dilde aynı.
 * Saf modül: React ve tarayıcı yok, testler doğrudan okur.
 */

export interface FaqContext {
  can: (p: Permission) => boolean;
  /** Ödeme ekranında bahşiş alanı açık mı (ayarlarda `tipsEnabled`) */
  tips: boolean;
  /** Bar ekranı ve "Bara gönder" açık mı (ayarlarda `barEnabled`) */
  bar: boolean;
  /** Şube profili (KP-12): kapısı kapalı konunun sorusu (mağazada hesap bölme ve bar, yurt dışında yazarkasa) yok */
  profil?: SubeProfili | null;
  /** Ekranın dili (K4); yoksa Türkçe */
  dil?: Dil;
}

/** İnternetsiz sürenler: Türkiye kafesinde "satış, masa, ödeme ve Pavo"; mağazada masa, yurt dışında Pavo yok (KP-12) */
function internetsizSurenler(p: SubeProfili | null | undefined): string {
  const list = ['satış', ...(kapiAcik('masa', p) ? ['masa'] : []), 'ödeme', ...(kapiAcik('yazarkasa', p) ? ['Pavo'] : [])];
  return `${list.slice(0, -1).join(', ')} ve ${list.at(-1)}`;
}

/** Grubun adı: mağaza şubesinde bar yok, "Bar ve siparişler" "Siparişler" olur (KP-12) */
export function faqGrupAdi(g: (typeof FAQ_GROUPS)[number], p: SubeProfili | null | undefined, dil: Dil = 'tr'): string {
  if (dil === 'en') return g.key === 'siparis' && !kapiAcik('mutfak', p) ? FAQ_SIPARIS_GRUBU_EN : FAQ_GRUPLARI_EN[g.key];
  return g.key === 'siparis' && !kapiAcik('mutfak', p) ? 'Siparişler' : g.label;
}

/** Sorunun bağlı olduğu profil kapısı (shared/profil-ekranlari.ts); listede olmayan soru her profilde */
const SORU_KAPILARI: Readonly<Record<string, ProfilKapiAnahtari>> = {
  'hesap-bol': 'masa',
  // Mağazanın ödeme penceresinde ciro dışı kapatma yok
  ikram: 'masa',
  bahsis: 'bahsis',
  'bara-gonder': 'mutfak',
  'bar-ekrani': 'mutfak',
  online: 'site',
  platform: 'paketPlatform',
  'pavo-gun-sonu': 'yazarkasa',
  yazarkasa: 'yazarkasa',
};

export const FAQ_GROUPS = [
  { key: 'gun', label: 'Gün ve kasa' },
  { key: 'satis', label: 'Satış ve ödeme' },
  { key: 'siparis', label: 'Bar ve siparişler' },
  { key: 'cihaz', label: 'Cihaz ve internet' },
  { key: 'ekip', label: 'Ekip, yetki ve raporlar' },
] as const;

export type FaqGroup = (typeof FAQ_GROUPS)[number]['key'];

export interface FaqItem {
  id: string;
  group: FaqGroup;
  question: string;
  /** Düz metin; ekrandaki adlar `[[…]]` içinde */
  answer: string;
}

interface Entry {
  id: string;
  group: FaqGroup;
  question: string | ((c: FaqContext) => string);
  answer: (c: FaqContext) => string;
  show: (c: FaqContext) => boolean;
}

const any =
  (...perms: Permission[]) =>
  (c: FaqContext) =>
    perms.some((p) => c.can(p));
const all = () => true;
/** Mağaza şubesi: satış ekranı perakende (`perakende.*` düğmeleri), adisyon yerine satış denir */
const magazaMi = (c: FaqContext) => !kapiAcik('masa', c.profil);
/** Önceki günlerin fişinden iade ekranı bu kişide açık mı */
const gunlerArasiIade = (c: FaqContext) => ekAcik('magazaIade', c.profil) && c.can('iade.yap');
/** Yardım'daki Terimler listesinde bu terim görünür mü: sorular gibi şubenin profiline göre; kafede hepsi */
export const terimGorunur = (id: TerimAdi, profil: SubeProfili | null | undefined): boolean => kapiAcik(TERIM_KAPILARI[id], profil);
/** Şubenin laffogato sitesi olabilir mi: mağazada yok, yanıt siteyi ve online siparişi anmaz */
const siteVar = (c: FaqContext) => kapiAcik('site', c.profil);
/** Kasa rakamlarını (ara rapor, beklenen nakit, Z özeti) görür mü: sunucunun `seesCashNumbers` kuralı (server/lib/auth.ts) */
const seesCash = (c: FaqContext) => c.can('kasa.rakam') || c.can('rapor.gor');

const ENTRIES: Entry[] = [
  // ——— Gün ve kasa
  {
    id: 'gun-ac',
    group: 'gun',
    show: any('kasa.gun'),
    question: 'Günü nasıl açarım?',
    answer: (c) =>
      seesCash(c)
        ? '[[Kasa]] ekranında çekmecedeki açılış nakdini sayıp yazın ve [[Günü aç]]’a basın. Önceki günün devri (kapanış nakdinin ertesi güne aktarılması) [[Beklenen açılış]] olarak görünür; tutuyorsa [[Bu tutarı yaz]] yeter. Sayım devirden farklıysa [[Farkın nedeni]] istenir. Açılış nakdi yanlış yazıldıysa [[Kasa]] ekranında [[Düzelt]]’e basıp doğru tutarı yazın; günü siz açmadıysanız ya da kasayı devrettiyseniz yetkili onayı istenir.'
        : '[[Kasa]] ekranında çekmecedeki açılış nakdini sayıp yazın ve [[Günü aç]]’a basın. Tutar önceki günün devriyle karşılaştırılır; fark varsa [[Farkın nedeni]] istenir. Açılış nakdi yanlış yazıldıysa [[Kasa]] ekranında [[Düzelt]]’e basıp doğru tutarı yazın; günü siz açmadıysanız ya da kasayı devrettiyseniz yetkili onayı istenir.',
  },
  {
    id: 'gun-sonu',
    group: 'gun',
    show: any('kasa.gun'),
    question: 'Gün sonunu (Z) nasıl alırım?',
    // Kör kasada sunucu Z özetini göndermez (server/routes/cash.ts): kasa yalnız "Gün kapandı" bildirimini gösterir
    answer: (c) =>
      `[[Kasa]] ekranında [[Gün sonu (Z)]]’ye basın; gün sonu üç adımdır. ${magazaMi(c) ? 'Açık satış' : 'Açık adisyon'} varsa önce o listelenir: dokunup açın ya da ${c.can('siparis.al') ? '[[Hepsini kapat]] ile onaylayıp topluca kapatın (boşlar silinir, ürünlüler iptal ya da ödenmez olur)' : 'yetkili birine kapattırın'}. [[Kasayı say]]: çekmecedeki bütün nakdi (akşam teslim edilecek para da dahil) sayıp toplamı yazın, ${kapiAcik('yemekKarti', c.profil) ? 'kart slibi ve yemek kartı toplamlarını girin' : 'kart slibinin ve öteki ödeme türlerinin toplamlarını girin'}${c.can('kasa.hareket') ? '; unutulan harcama ya da teslimi [[Harcama ekle]] ve [[Teslim ekle]] ile girin' : ''}. Şimdi sayılamıyorsa [[Şimdi sayamıyorum]]; sayımı sonra [[Kasa]] ekranında [[Sayımı şimdi gir]] ile girersiniz (gün Uzaktan ya da kendiliğinden kapandıysa da). [[Devredecek nakit]]: yarına kasada kalacak tutarı ya da [[Teslim edilen nakit]]’i yazın, öteki kendiliğinden dolar; teslim varsa [[Kime]]’yi seçin, teslim gün sonuyla birlikte kaydedilir. Sonra özeti okuyup [[Günü kapat]]; fark büyükse nedeni sorulur. Teslim varsa [[Teslim fişini yazdır]] ile imzalı fiş basılır. Kapanış saati ayarlıysa kapanışa 30 dakika kala sağ altta [[Gün sonu al]] bildirimi çıkar ve bu cihazda bir kez kısa bir uyarı sesi çalar; AsilPOS Uzaktan kuruluysa patronun telefonuna da bildirim gider. ${
        seesCash(c)
          ? 'Gün kapanınca özet ve katlı ayrıntılı Z raporu ekranda açılır; [[Z fişini yazdır]] ile basılır.'
          : 'Rolünüzde kör kasa açık (kasa rakamlarını görmeden sayarsınız): gün kapanınca kendi sayımınız ve teslim görünür, Z raporu ve sayım farkı yöneticinin ekranında.'
      } Bilgisayarı sonra en az 10 dakika açık ve internete bağlı bırakın: güncellemeler gün sonundan sonra kendiliğinden kurulur.`,
  },
  {
    id: 'gun-yeniden',
    group: 'gun',
    show: any('kasa.gun'),
    question: 'Gün sonundan sonra müşteri geldi, ne yapmalıyım?',
    answer: () =>
      'Gece 05:00’e kadarki satışlar aynı güne yazılır. Z raporu alındıysa [[Kasa]] ekranında nedenini yazıp [[Günü yeniden aç]]’a basın; yetkili onayı ister, Z numarası değişmez. Gün yeniden kapanınca Z raporu ve Asil yönetim panelindeki kayıt güncellenir.',
  },
  {
    id: 'pavo-gun-sonu',
    group: 'gun',
    show: any('kasa.gun'),
    question: 'Pavo’nun banka gün sonunu ayrıca almam gerekir mi?',
    answer: (c) =>
      `Hayır. Pavo bağlıysa AsilPOS’ta günü kapatınca cihaz bankaların gün sonunu kendiliğinden alır ve slibini basar ([[Gün kapanınca cihazda gün sonu al]] açıkken; varsayılan açık). Cihaz yanıt vermese de AsilPOS’un günü kapanır. ${
        c.can('ayar.yonet')
          ? 'Gerekirse [[Yönetim › Yazarkasa POS › Gün sonu (banka)]]’dan [[Cihazda gün sonu al]] ile elle alınır, kâğıt çıkmadıysa [[Kâğıdı yeniden bas]].'
          : 'Gerekirse yönetici cihazın gün sonunu yönetimden elle alır.'
      }`,
  },
  {
    id: 'vardiya',
    group: 'gun',
    show: any('kasa.gun'),
    question: 'Vardiya değişirken ne yapmalıyım?',
    answer: () =>
      '[[Kasa]] ekranında [[Kasayı devret]]’e basın (vardiya devri: çekmecedeki para sayılıp yeni kasiyere bırakılır), çekmecedeki bütün nakdi yazın, [[Devralan]]’ı seçip PIN’ini girdirin. Devralan seçilmezse [[Ara sayımı kaydet]] olur. Bu gün sonu değildir: gün açık kalır. Dünden açık kalan günde (05:00’ten sonra) önce gün sonu alınır.',
  },
  {
    id: 'kasa-rakam',
    group: 'gun',
    show: any('kasa.gun', 'kasa.hareket', 'odeme.al'),
    question: (c) => (seesCash(c) ? 'Gün içinde kasada ne kadar olmalı?' : 'Kasa ekranında rakamları neden göremiyorum?'),
    answer: (c) =>
      seesCash(c)
        ? '[[Kasa]] ekranındaki [[Ara rapor (X)]] günün o anki satışını, ödeme türlerini ve beklenen nakdi gösterir. Çekmece yalnız [[Kasayı devret]]’te ve gün sonunda sayılır.'
        : 'Rolünüzde kör kasa açık: ara rapor ve kasa rakamları gizlidir. Gün sonunda ve kasayı devrederken çekmeceyi sayıp girersiniz; farkı yönetici görür.',
  },
  {
    id: 'kasa-hareketi',
    group: 'gun',
    show: any('kasa.hareket'),
    question: 'Kasadan para çıkınca ya da kasaya para girince ne yapmalıyım?',
    answer: (c) =>
      `[[Kasa]] ekranında masraf için [[Harcama]], patrona ya da bankaya verilen nakit için [[Teslim]], bozuk para gibi eklenen nakit için [[Kasaya giriş]]’e basın; tutarı ve açıklamayı yazın. Teslimde paranın kime verildiğini [[Kime]]’den seçin (Banka ya da Başka da olur); Z raporu teslimi kişi kişi döker. Gün sonunda unutulan harcama ve teslim, pencere kapanmadan gün sonunun [[Kasayı say]] adımındaki [[Harcama ekle]] ve [[Teslim ekle]] ile de girilir; akşam teslimi [[Devredecek nakit]] adımında gün sonuyla birlikte yazılır. Her hareket denetim kaydına yazılır${seesCash(c) ? ', beklenen nakde işlenir' : ''} ve gün sonunda Asil yönetim paneline satır satır gider.`,
  },

  // ——— Satış ve ödeme
  {
    id: 'hesap-bol',
    group: 'satis',
    show: any('odeme.al'),
    question: 'Hesabı nasıl bölerim?',
    answer: (c) =>
      `[[Öde]]’ye basın: [[Tutar]] ile istediğiniz kadarını, [[Kalem seç]] ile kişinin kalemlerini, [[Paylaş]] ile eşit ya da kişi kişi payları alın. Her parçayı ayrı türle (biraz nakit, biraz kart) alabilirsiniz; kalan ekranda yazar, nakitte [[Verilen]]’i yazınca [[Para üstü]] görünür.${c.can('masa.islem') ? ' Kalemleri ayrı bir adisyona almak için [[Böl]].' : ''}`,
  },
  {
    id: 'bahsis',
    group: 'satis',
    show: any('odeme.al'),
    question: 'Bahşişi nasıl girerim?',
    answer: (c) =>
      c.tips
        ? '[[Öde]] ekranında “Bahşiş ekle”ye dokunup tutarı yazın. Bahşiş ciroya girmez, ayrı raporlanır; açık hesaba bahşiş yazılmaz.'
        : 'Bu kasada bahşiş kapalı (varsayılan): ödeme ekranında bahşiş alanı yoktur. Açıldığında bahşiş ciroya girmez, ayrı raporlanır.',
  },
  {
    id: 'ikram',
    group: 'satis',
    show: any('siparis.al', 'odeme.al'),
    question: 'İkram, ödenmez ve zayi arasındaki fark ne?',
    answer: () =>
      'Üçü de ücret almadan kapatır ve denetim kaydına yazılır. [[İkram]] müşteriye ikramdır; [[Ödenmez]] personel yemeği ya da patron hesabı gibi kayıtlı bir kişinin adına yazılır; [[Zayi]] dökülen, yanlış hazırlanan ya da bozulan üründür. Tek kalem için satıra dokunun, bütün adisyon için [[Öde › Ciro dışı kapat]]. Yetkiniz yoksa yetkili onayı istenir.',
  },
  {
    id: 'iptal',
    group: 'satis',
    show: any('siparis.al'),
    question: 'Yanlış girilen ürünü nasıl silerim?',
    answer: (c) =>
      magazaMi(c)
        ? 'Satırdaki eksiyle adedini azaltın ya da satıra dokunup [[Satırı sil]]’e basın ve nedenini yazın. İkisi de denetim kaydına girer; yetkiniz yoksa yetkili onayı istenir.'
        : `${c.bar ? 'Bara gönderilmemiş' : 'Kaydedilmemiş'} kalemi adisyonda adetten azaltın ya da silin. ${c.bar ? 'Bara gitmiş' : 'Kaydedilmiş'} kalemde satıra dokunup [[İptal et]]’e basın ve nedenini yazın; iptal denetim kaydına girer, yetkiniz yoksa yetkili onayı istenir.`,
  },
  {
    id: 'iade',
    group: 'satis',
    show: any('odeme.al'),
    question: (c) => (magazaMi(c) ? 'Kapanmış satışta iade nasıl yapılır?' : 'Kapanmış adisyonda iade nasıl yapılır?'),
    answer: (c) =>
      magazaMi(c)
        ? '[[Siparişler › Kapanan]]’da satışı açıp [[Kalem iade et]]’e basın, iade edilecek kalemi seçip nedenini yazın; [[Geri verilecek]] tutar ekranda yazar. Satışı baştan düzeltmek gerekirse [[İşlemler › Yeniden aç]]; ikisi de yetkili onayı isteyebilir.'
        : '[[Siparişler › Kapanan]]’da adisyonu açıp [[Kalem iade et]]’e basın, iade edilecek kalemi seçip nedenini yazın; [[Geri verilecek]] tutar ekranda yazar. Adisyonu baştan düzeltmek gerekirse [[İşlemler › Yeniden aç]]; ikisi de yetkili onayı isteyebilir.',
  },
  {
    // Yalnız mağaza: önce iade, sonra tam fiyatlı yeni satış (iki ayrı kayıt)
    id: 'degisim',
    group: 'satis',
    show: (c) => magazaMi(c) && c.can('odeme.al') && c.can('siparis.al'),
    question: 'Ürün değişimi nasıl yapılır?',
    answer: (c) =>
      gunlerArasiIade(c)
        ? `Yeni satışta [[İşlemler › Değişim]]’e basın. Getirilen ürünün fişini okutun ya da arayın (bugünün fişi de olur), ürünü, adedi, nedeni ve satılabilir mi hasarlı mı olduğunu seçip [[Yeni ürünü okut]]’a basın. Satış ekranında yeni ürünü okutun: şerit iadeyi, yeni ürünü ve farkı gösterir. [[Değişimi bitir]]’e basınca fark alınır ya da geri verilir, iadeyi yetkili onaylar ve tek fiş çıkar. Bitirmeden çıkarsanız hiçbir şey yazılmaz. Müşteri şimdi yeni ürün almıyorsa [[İşlemler › İade]] yeterlidir; sonradan seçerse [[Değişim için yeni satış]]’la tam fiyatını alın.`
        : `Önce ürünü iade alın: bugünün satışında [[Siparişler › Kapanan]]’da satışı açıp [[Kalem iade et]]’e basın; yetkili onaylar. Para müşterinin ödediği yoldan geri verilir. Sonra [[Değişim için yeni satış]]’a basın, yeni ürünü okutun ve tam fiyatını alın.`,
  },
  {
    // Yalnız etiket basımı açık mağaza
    id: 'etiket',
    group: 'satis',
    show: (c) => ekAcik('magazaEtiket', c.profil) && c.can('etiket.bas'),
    question: 'Etiket nasıl basılır?',
    answer: () =>
      '[[İşlemler › Etiket bas]]’ta ürünü okutun ya da arayın, kaç etiket istediğinizi yazıp basın. [[Ürün etiketi]] kasanın aldığı fiyatı yazar. [[İndirim etiketi]] yalnız indirimdeki ürüne basılır: eski fiyat üstü çizili, indirim yüzdesi ve büyük yazıyla indirimli fiyat. Listede indirimli ürün varsa hangisinin basılacağı bir kez sorulur; birden çoksa her satırda ayrıca değiştirebilirsiniz. [[İndirimdekiler]] indirimdeki bütün ürünleri listeye ekler. Eski fiyat ürünün liste fiyatıdır, etikete elle yazılmaz: panelden gelen üründe Asil yönetim panelinde, kasada açılan üründe [[Yönetim › Ürünler]]’de değişir. Liste fiyatı yoksa eski fiyat, kasadan basılmış ve en az bir gündür raftaki son etiketin daha yüksek fiyatıdır; o ürüne ürün etiketi basılır, indirim etiketini isterseniz satırından seçersiniz. Panelde fiyat değiştiyse önce [[Ürünleri yenile]]’ye basın. [[Fiyatı değişenler]] rafındaki etiket eski fiyatı gösteren ürünleri açar, seçtiklerinizi listeye ekler. İndirim bitince ürün [[İndirimi bitenler]]’e düşer: [[Ürün etiketi bas]]’a basın ya da ürün etiketi indirim etiketinin altındaysa üsttekini söküp [[Alttaki etiket duruyor]]’a basın. Yeni yazıcıda ve etiketin boyu değişince ayar yetkisi olan biri [[Etiketi hizala]]’ya bir kez basar. Etiketinizin boyu düğmelerde yoksa yine o kişi [[Başka boy]]’a basıp genişliğini ve yüksekliğini yazar, [[Kaydet]]’e basar. Ekran etiketin nasıl çıktığını sorarsa gördüğünüzü seçin: program yazıcının çözünürlüğünü böyle öğrenir. Renk ve ebadın, barkodun, stok kodunun, indirim yüzdesinin, indirim tutarının ve mağaza adının etikette yazıp yazmayacağını da ayar yetkisi olan biri [[Etiketin içeriği]]’nde seçer. Etiket biterse ruloyu takın, baskı sürer. Stok yetkisi olan kişi, stok kasada açıksa, bütün listeye [[Satış alanındaki adet kadar]] etiket seçebilir; seçmezse her üründen 1 etiket basılır. Stokta kaydı olmayan, adedi sıfır ya da eksi olan ve metre ya da kiloyla satılan üründen yine 1 etiket çıkar, üründen en çok 100. Yeni gelen malın etiketi için [[Yönetim › Stok]]’ta uygulanan mal kabulün ya da mağazaya gelen transferin yanındaki [[Etiketleri bas]]’a basın. Stok yetkisi olmayan kişi bu sayıları görmez: etiketi böyle basılmış ürünün fiyatı değişince ya da indirimi bitince raftaki etiketleri sayar, sayısını yazar, sonra basar.',
  },
  {
    id: 'odeme-duzelt',
    group: 'satis',
    show: any('odeme.al'),
    question: 'Ödemeyi yanlış türden aldım, nasıl düzeltirim?',
    answer: () => '[[İşlemler › Alınan ödemeler]]’de ödemenin yanındaki [[Ödemeyi iptal et]]’e basıp nedenini yazın, sonra doğru türle yeniden alın. Ödeme iptali denetim kaydına girer.',
  },
  {
    id: 'indirim',
    group: 'satis',
    show: any('siparis.al'),
    question: 'İndirim nasıl yapılır?',
    answer: (c) =>
      magazaMi(c)
        ? 'Bütün satışa [[İşlemler › Satış indirimi]], tek ürüne satıra dokunup [[Satıra indirim]]. Yüzde ya da tutar yazıp nedeni seçin. Satış indiriminde hazır bir neden, alan boşsa yüzdesini kendiliğinden yazar; yazdığınız indirimi değiştirmez. Kişinin indirim sınırını aşan indirim yetkili onayı ister.'
        : 'Bütün adisyona [[İndirim]], tek kaleme satıra dokunup [[Kaleme indirim]]. Yüzde ya da tutar yazıp nedeni seçin; hazır bir neden seçerseniz yüzdesi kendiliğinden yazılır. Kişinin indirim sınırını aşan indirim yetkili onayı ister.',
  },
  {
    id: 'acik-hesap',
    group: 'satis',
    show: any('cari.yonet'),
    question: 'Veresiye (açık hesap) nasıl yazılır?',
    answer: (c) =>
      magazaMi(c)
        ? 'Satışta [[İşlemler › Müşteri seç]] ile müşteriyi seçin, [[Ödeme al]]’da açık hesap türüyle kapatın; tutar müşterinin hesabına borç yazılır. Müşterinin sınırı aşılıyorsa uyarı çıkar. Bakiye ve tahsilat [[Müşteriler]] ekranında.'
        : 'Adisyonda [[Müşteri ekle]] ile müşteriyi seçin, [[Öde]]’de açık hesap türüyle kapatın; tutar müşterinin hesabına borç yazılır. Müşterinin sınırı aşılıyorsa uyarı çıkar. Bakiye ve tahsilat [[Müşteriler]] ekranında.',
  },
  {
    id: 'yetkili-onay',
    group: 'satis',
    show: any('siparis.al', 'odeme.al'),
    question: 'Yetkim olmayan bir işlemde ne olur?',
    answer: (c) =>
      `[[Yetkili onayı]] penceresi açılır: yetkisi olan kişi (müdür ya da patron) PIN’ini girer, işlem o an yapılır ve iki kişi de denetim kaydına yazılır.${c.can('ayar.yonet') || c.can('patron.panel') ? ' Kim neyi iptal etti, ikram etti ya da indirdi: [[Yönetim › Denetim kaydı]].' : ''}`,
  },

  // ——— Bar ve siparişler
  {
    id: 'bara-gonder',
    group: 'siparis',
    show: any('siparis.al'),
    question: (c) => (c.bar ? 'Sipariş bara nasıl gider?' : 'Sipariş neden bara gitmiyor?'),
    answer: (c) =>
      c.bar
        ? 'Ürünleri ekleyip [[Bara gönder]]’e basın; bar ekranına fiş düşer. Bar hazırlayınca adisyonda hazır kalem yeşil görünür.'
        : 'Bu kasada bar ekranı kapalı: adisyonda [[Bara gönder]] yerine [[Kaydet]] çıkar ve sipariş bara gitmez. Açılıp kapanması yönetimin ayarıdır.',
  },
  {
    id: 'bar-ekrani',
    group: 'siparis',
    show: (c) => c.bar && c.can('mutfak.ekran'),
    question: 'Bar ekranında fiş nasıl biter?',
    answer: () => 'Fişte [[Başla]] ile hazırlamaya geçin, bitince [[Hepsi hazır]]’a basın; fiş [[Hazır]] sekmesine geçer. Süresi uzayan fiş önce sarıya, sonra kırmızıya döner.',
  },
  {
    id: 'online',
    group: 'siparis',
    show: any('siparis.al', 'paket.yonet'),
    question: 'Siteden gelen online siparişte ödeme alınır mı?',
    answer: () =>
      'Hayır. Sitedeki sipariş sitede ödenmiştir: [[Sitede ödendi]] yazar, kasada tahsil edilmez ve Asil yönetim panelinin satış listesine girmez. Gelince zil çalar ve üstte şerit çıkar; [[Gördüm]] bu cihazdaki zili susturur, sipariş [[Siparişler › Online]]’da durur.',
  },
  {
    id: 'platform',
    group: 'siparis',
    show: any('paket.yonet', 'siparis.al'),
    question: 'Yemeksepeti, Getir ya da Trendyol Go siparişi gelince ne yapmalıyım?',
    answer: () =>
      'Üstte [[Platform siparişi onay bekliyor]] şeridi çıkar. [[Gör]]’e basın, [[Hazırlık]] süresini seçip kabul edin ya da nedenini seçip [[Reddet]]’e basın. Kabul edilen sipariş adisyon olarak açılır.',
  },
  {
    id: 'tukendi',
    group: 'siparis',
    // Mağazanın satış ekranında tükendi düğmesi yok: iş, ürünleri yönetenin
    show: (c) => c.can(magazaMi(c) ? 'menu.yonet' : 'urun.tukendi'),
    question: 'Biten ürünü nasıl tükendi yaparım?',
    answer: (c) =>
      kapiAcik('mutfak', c.profil)
        ? 'Satışta ürünün kartına yarım saniye basılı tutun ve [[Tükendi işaretle]]’ye basın; gelince aynı karttan [[Satışa aç]]. Yulaf sütü gibi bir seçenek için bar ekranında [[Tükendi]]’ye ya da adisyonda [[İşlemler › Tükenen ürünler]]’e basın. İnternet yokken de kasada hemen geçerlidir, site internet gelince güncellenir.'
        : // Mağaza şubesi (KP-12): bar ekranı ve seçenek yok, site yok
          '[[Yönetim › Ürünler]]’de ürünün işlemlerinden [[Tükendi işaretle]]’ye basın; ürün satışta kapanır. Gelince aynı yerden [[Satışa aç]]. İnternet yokken de kasada hemen geçerlidir.',
  },

  // ——— Cihaz ve internet
  {
    id: 'internet',
    group: 'cihaz',
    show: all,
    question: 'İnternet giderse satış durur mu?',
    answer: (c) =>
      `Hayır. Kasa kendi bilgisayarında çalışır: ${internetsizSurenler(c.profil)} internetsiz sürer.` +
      ` Dışarı gidecek kayıtlar (Asil yönetim paneline gün sonu,${siteVar(c) ? ' sitenin Tükendi bilgisi,' : ''} Uzaktan özeti) bekler; üstte “İnternet yok · N kayıt bekliyor” yazar. İnternet gelince kendiliğinden gönderilir ve [[Bekleyenler gönderildi]] görünür. Tablet kasaya ulaşamazsa da sipariş bekletilir, bağlantı gelince bir kez gönderilir.`,
  },
  {
    id: 'yazarkasa',
    group: 'cihaz',
    show: any('odeme.al'),
    question: 'Ödemede yazarkasa ne yapar?',
    answer: () =>
      'Pavo bağlıysa ödeme yazarkasaya gider: ödemeyi cihazdan alırsınız, mali fişi cihaz keser. Müşteri cihazda vazgeçerse ya da cihaz ödemeyi almazsa AsilPOS ödemeyi kaydetmez; [[Yeniden dene]] ya da başka yoldan alın.',
  },
  {
    id: 'yazici',
    group: 'cihaz',
    show: any('ayar.yonet'),
    question: 'Fiş yazıcısını nasıl tanıtırım?',
    answer: () =>
      'Yazıcıyı USB ile takıp sürücüsünü kurun, kasa ekranını kapatıp açın. Yazıcı [[Yönetim › Ayarlar ve yedek › Fiş yazıcısı]]’nda görünür; [[Deneme fişi yazdır]] ile deneyin.',
  },
  {
    id: 'kilit',
    group: 'cihaz',
    show: all,
    question: 'Kasadan ayrılırken ne yapmalıyım?',
    answer: (c) =>
      `[[Araçlar › Ekranı kilitle]]: oturum kapanır, sıradaki kişi PIN’iyle girer.${c.can('ayar.yonet') ? ' Kasa dokunulmadan beklerse kendiliğinden kilitlenmesi için [[Yönetim › Ayarlar ve yedek]]’te [[Otomatik kilit (dk)]] süresini yazın.' : ''}`,
  },

  // ——— Ekip, yetki ve raporlar
  {
    id: 'pin',
    group: 'ekip',
    show: all,
    question: 'PIN’imi unuttum, ne yapmalıyım?',
    answer: (c) =>
      c.can('personel.yonet')
        ? '[[Yönetim › Personel]]’de kişiyi açıp yeni PIN verin; kişi o PIN’le girer.'
        : 'PIN’i personel yönetimi yetkisi olan kişi (patron) [[Yönetim › Personel]]’den yeniler; ondan yeni PIN isteyin.',
  },
  {
    id: 'roller',
    group: 'ekip',
    show: any('personel.yonet'),
    question: 'Kimin neyi yapabileceğini nereden ayarlarım?',
    answer: (c) =>
      `[[Yönetim › Roller ve yetkiler]]’de rol başına yetki seti (kör kasa ve kasadan tükendi dahil), [[Yönetim › Personel]]’de kişiye özel yetki ve indirim sınırı. Patron rolü kilitlidir, her şeyi yapar.${c.can('rapor.maliyet') ? ' Personel varsayılan olarak maliyet ve kârı görmez.' : ''}`,
  },
  {
    id: 'maliyet',
    group: 'ekip',
    show: any('rapor.maliyet'),
    question: 'Ürünlerin maliyeti ve kârı nerede?',
    answer: () =>
      '[[Raporlar › Ürünler]]’deki [[Brüt kâr]] sütununda ve patron panelinin en çok satanlarında. Maliyetler Asil yönetim panelindeki reçetelerden gelir; reçetesi girilmemiş üründe kâr yazmaz. Bu rakamları yalnız maliyet yetkisi olanlar görür.',
  },
  {
    id: 'karsilastir',
    group: 'ekip',
    show: any('rapor.gor'),
    question: 'Bugünü geçen haftayla ya da geçen yılla nasıl karşılaştırırım?',
    answer: () =>
      '[[Raporlar]]’ın üstündeki [[Karşılaştırma yok]] listesinden [[Geçen haftanın aynı günü]], [[Önceki dönem]] ya da [[Geçen yıl]] seçin: tablolar seçtiğiniz dönemi, kıyas dönemini ve farkı yan yana yazar. Bugün bitmediyse kıyas günü de aynı saate kadar sayılır; yalnız ikram, ödenmez, zayi ve indirim listelerinde günün tamamı sayılır. Kıyas döneminde kayıt yoksa “Veri yok” yazar. En çok 92 günlük dönem karşılaştırılır.',
  },
  {
    id: 'lafmaliyet',
    group: 'ekip',
    show: any('rapor.gor', 'senkron.yonet'),
    question: 'Asil yönetim paneline ne gider?',
    answer: (c) =>
      `Gün sonunda günün Z özeti, ürün satış listesi, kasa hareketleri ve o gün çalışanlar gider.${siteVar(c) ? ' Sitede ödenmiş online siparişler satış listesine girmez.' : ''} İnternet yoksa kayıt bekler, gelince gider; gün yeniden açılıp kapanırsa ya da yeniden sayılırsa aynı gün yeniden gönderilir. ${
        c.can('senkron.yonet') || c.can('ayar.yonet') ? 'Gönderimin durumu [[Yönetim › Site ve Asil paneli]]’nde.' : 'Satış listesi [[Raporlar › Asil paneline aktarım]]’da.'
      }`,
  },
  {
    id: 'uzaktan',
    group: 'ekip',
    show: any('patron.panel'),
    question: (c) => (kapiAcik('masa', c.profil) ? 'Kafede değilken rakamlara nasıl bakarım?' : 'Mağazada değilken rakamlara nasıl bakarım?'),
    answer: (c) =>
      `AsilPOS Uzaktan’dan (${ALAN_ADI}): telefonun tarayıcısından girersiniz; ${kapiAcik('masa', c.profil) ? 'patron paneli, masalar, bar kuyruğu ve raporlar' : 'patron paneli ve raporlar'} kasadan gelen özetle görünür, işlem yapılmaz.${c.can('rapor.maliyet') ? ' Maliyet ve kâr, PIN’ler ve müşteri telefonları buluta gitmez.' : ' PIN’ler ve müşteri telefonları buluta gitmez.'}`,
  },
];

/** Kişiye görünen sorular, grup sırasıyla */
export function faqFor(c: FaqContext): FaqItem[] {
  const order = FAQ_GROUPS.map((g) => g.key);
  return ENTRIES.filter((e) => e.show(c) && kapiAcik(SORU_KAPILARI[e.id], c.profil))
    .map((e) => {
      const { question, answer } = (c.dil === 'en' && FAQ_EN[e.id]) || e;
      return { id: e.id, group: e.group, question: typeof question === 'function' ? question(c) : question, answer: answer(c) };
    })
    .sort((a, b) => order.indexOf(a.group) - order.indexOf(b.group));
}

/** Yanıtı düz metin ve ekran adı parçalarına böler: `[[Kasa › Günü aç]]` → { label: ['Kasa', 'Günü aç'] } */
export type AnswerPart = { text: string } | { label: string[] };
export function answerParts(answer: string): AnswerPart[] {
  const out: AnswerPart[] = [];
  let at = 0;
  for (const m of answer.matchAll(/\[\[(.+?)\]\]/g)) {
    if (m.index > at) out.push({ text: answer.slice(at, m.index) });
    out.push({ label: m[1]!.split('›').map((s) => s.trim()) });
    at = m.index + m[0].length;
  }
  if (at < answer.length) out.push({ text: answer.slice(at) });
  return out;
}

/** Yanıtın düz yazısı (arama ve ekran okuyucu): etiketler `›` ile */
export const answerText = (answer: string) => answer.replace(/\[\[(.+?)\]\]/g, (_, l: string) => l);
