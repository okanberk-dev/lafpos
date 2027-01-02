/**
 * Kasa içi asistanın araçlarını kasada çalıştırır (KEL-4; docs/ASISTAN-SES.md "Kasa içi asistan"). Her araç kasanın kendi
 * uçlarını oturumdaki kişinin yetkisiyle çağırır; sunucu her uçta yetkiyi, günü ve tutarı kendisi denetler. Para hesabı
 * yoktur: tutar, para üstü ve kalan sunucunun yanıtından okunur.
 *
 * Kurallar:
 * - Ad, boy, seçenek ya da ödeme türü tek kayda oturmazsa HİÇBİR istek gitmez; ajana adaylar döner.
 * - Satış YENİ bir tezgâh satışıdır (ekrandaki tezgâh taslağı yeniden kullanılmaz: onun gönderilmemiş kalemleri yalnız
 *   tarayıcıda durur) ve kalemler ödeme alınınca bara gider (kasadaki "Öde" gibi, `hold`): ödeme alınmazsa bara bir şey
 *   düşmez, adisyon açık kalır. Kalemler eklenemezse satışın açtığı boş adisyon kapatılır (`bosuKapat`).
 * - Adisyonda bu ekranda gönderilmemiş kalem varsa asistan ödeme almaz: kasiyer ekrandan tamamlar.
 * - Satış, ekleme ve ödeme sırayla ve tek tek (`aracKuyrugu`): biri onay beklerken ikincisi yapılmaz. Görüşme bitince o
 *   görüşmeden sırada bekleyen araç çalışmaz (`aracCagrisi`).
 * - Adisyon numarası tahmin edilmez: yalnız sayı masadır, aynı numaralı adisyonlar çözülebilir adaylar döner (`adisyonHedefi`).
 * - Ödeme ödeme penceresinin yolundan geçer: yazarkasaya giden ödeme cihaza gönderilir (`deviceRoute`), penceredeki onay
 *   (telefondan yemek kartı, cihazsız kart) aynı metinle sorulur (`payConfirmFor`), yetkili PIN'i gerekirse sorulur.
 *   Bölünmüş, kısmen ödenmiş, online ya da platform siparişi ve açık hesap asistanla ödenmez: kart adisyonu açtırır.
 * - Satış ve ödeme İKİ kez sorulur (`sor`; src/lib/sesli-onay.ts): onayı ajan değil ekran verir, bir söz en çok bir satış ya da
 *   ödeme yapar, bir dakika içinde aynı adisyon ya da aynı tutar ayrıca sorulur. Onay beklerken hesap değiştiyse ödeme
 *   alınmaz. Ekleme "Dur"lu kısa geri sayımla yapılır, sonra geri alınabilir; Tükendi'de ad kişinin sözünde geçmiyorsa sorulur.
 * - Yanıtı gelmeyen ödeme "alınmadı" sayılmaz (K-303, K-306): istek kimliğiyle ödeme penceresinin deposunda kalır
 *   (src/lib/cihaz-gonderimi.ts). Asistan onu yinelemez, o adisyondan başka türle de ödeme almaz; kişi ödeme penceresinde
 *   "Yeniden dene" ile aynı kimlikle sonucunu öğrenir, ikinci sepet ya da ikinci ödeme yazılmaz.
 *
 * Yan etkiler `AsistanOrtami` ile içeri verilir (testler sahtesini verir); bu dosya DOM'a dokunmaz.
 */
import { type Degerler, type DilAnahtari, etkinDil, magazaAnahtari } from '@shared/dil';
import { ADET_EN_COK, adaGore, type Adli, anahtar, asistanDisi, boyOku, ETIKET_TURLERI, type KalemIstegi, KASA_EKRANLARI, type KasaEkrani, kalemleriOku, kisaMetin, odemeTuruBul, TEK_ISLEM_ARACLARI, verilenOku } from '@shared/kasa-asistan';
import type { EtiketEkraniDTO, EtiketIsiDTO, EtiketOnizlemeDTO, RafSayilariDTO } from '@shared/etiket-ekrani';
import { tl } from '@shared/money';
import { deviceRoute, offDeviceLabel } from '@shared/odeme-fisi';
import { type PayConfirm, payConfirmFor } from '@shared/odeme-onay';
import type { Permission } from '@shared/permissions';
import type { BootstrapDTO, OrderDTO, OrderItemDTO, PaymentMethodDTO, ProductDTO, Size, StokHareketleriDTO } from '@shared/types';
import { cesitliAd } from '@shared/urun-alanlari';
import { type AvailabilityResultDTO, availabilityNotice } from '@shared/tukendi';
import { ekAcik, type ProfilEkAnahtari } from '@shared/profil-ekranlari';
import { satistaGorunur } from '@shared/urun-kaynagi';
import { kodluMetin } from '@shared/uyari-kodlari';
import { tokenOperatorFor } from '@shared/yemek-karti';
import type { AsistanKorumasi, Yineleme } from './sesli-onay';
import { bekleyenOku, denemeEkle, gonderilmedi, gonderimBitti, gonderimKimligi, gonderimYaz, odemeBekliyor, type OdemeIstegi } from './cihaz-gonderimi';
import { basilir, etiketIstegiKabul, sorulur, yanitsizEtiketIstegi } from './etiket-listesi';
import { hazirAd } from './kafe-dil';
import { sonUyariEkle } from './son-uyarilar';
import { etkinMagaza } from './sunucu-metni';
import { defaultPicks, missingChoice, pendingProblem, pickSingle, productGroups, sendableOptions } from './boot';
import { productTap } from '../pages/order/productTap';

export interface OdemeYaniti {
  order: OrderDTO;
  closed: boolean;
  change: number;
  amount: number;
  payment?: { id: string; methodName: string; amount: number; tip: number };
}

/** Satışın ya da ödemenin iki aşamalı sorusu: tutar ve kalemler sunucunun adisyon yanıtından */
export interface ParaSorusu {
  adisyonId: string;
  adisyon: KartMetni;
  /** Alınacak tutar (kuruş); ekranda büyük yazılır, ajana söylenmez */
  tutar: number;
  tur: string;
  /** Nakitte müşterinin verdiği para */
  verilen: number | null;
  satirlar: KartMetni[];
  /** Ödeme penceresinin kendi onayı (telefondan yemek kartı, cihazsız kart): ikinci aşamada onun metni ve düğmesi görünür */
  ask: PayConfirm | null;
  /** Bir dakika içinde aynı adisyon ya da aynı tutar: önce uyarı sorulur */
  tekrar: Yineleme | null;
}

/** Tek dokunuşluk soru ya da geri sayım: ne yapılacağı (`baslik`) ve neden sorulduğu */
export interface IsSorusu {
  adisyon?: KartMetni;
  baslik: KartMetni;
  satirlar: KartMetni[];
  /** Yinelenen eklemede istenen ürünlerin adisyonda şu an duran satırları ("1× Zeytin Latte"); yoksa alan da yoktur */
  simdi?: string[];
  /** Tek dokunuşluk sorunun onay düğmesi; verilmezse "Evet, yap" */
  onayla?: DilAnahtari;
}

/** Asistanın kasadaki yan etkileri: bileşen gerçeklerini verir, testler sahtesini */
export interface AsistanOrtami {
  /** Güncel açılış verisi (ürünler, tükenenler, ödeme türleri, masalar) */
  boot: () => BootstrapDTO;
  can: (p: Permission) => boolean;
  get: <T>(yol: string) => Promise<T>;
  post: <T>(yol: string, govde?: unknown) => Promise<T>;
  /** Sunucu yetkili onayı isterse PIN'i sorup yeniden dener (`withApproval`); vazgeçilirse null */
  yetkiliyle: <T>(fn: (approverPin?: string) => Promise<T>) => Promise<T | null>;
  /** Satış ve ödemenin iki aşamalı onayı (`onayIlerle`); onaylanırsa true */
  sor: (soru: ParaSorusu) => Promise<boolean>;
  /** Eklemeden önceki kısa geri sayım: "Dur" denmezse true */
  geriSayim: (is: IsSorusu) => Promise<boolean>;
  /** Tek dokunuşluk soru (yinelenen ekleme, sözde geçmeyen Tükendi) */
  teyit: (is: IsSorusu) => Promise<boolean>;
  /** Söz başına tek para işi, yineleme ve adın sözde geçmesi */
  koruma: AsistanKorumasi;
  /**
   * Adisyonun bu cihazda gönderilmemiş kalemi var mı (sepet ya da kasaya ulaşamamış gönderim; src/lib/cart.ts): varsa
   * asistan ödeme almaz, kasiyer ekrandan tamamlar
   */
  bekleyenKalem: (orderId: string) => boolean;
  /** Sırada ya da çalışan satış, ekleme ya da ödeme var mı (`aracKuyrugu`) */
  isSirada: () => boolean;
  /**
   * AsilPOS'ta alınan ödemenin müşteri ve işyeri nüshası (`printAfterPayment`). Nakitte verilen para ve para üstü de
   * gelir: kör kasada kapanan satışın dökümü boş gelir, mağaza fişi para üstünü bu ödemeden yazar (ödeme penceresiyle aynı)
   */
  yazdir: (order: OrderDTO, payment: NonNullable<OdemeYaniti['payment']> & { given: number | null; change: number | null }) => void;
  /** Cihaz ödemesinin nüshası bu ekranda mı basılır (`deviceCopyHere`) */
  nushaBurada: () => boolean;
  /** Ekran açar (yalnız kasanın kendi yolları) */
  ac: (yol: string) => void;
  /** Açılış verisini ve adisyonları yeniden okutur */
  tazele: () => void;
  istekKimligi: () => string;
  hataMetni: (e: unknown) => string;
  hataKodu: (e: unknown) => string | null;
  /** Sunucunun HTTP durumu (0: yanıt gelmedi); istek hatası değilse null */
  hataDurumu: (e: unknown) => number | null;
  simdi: () => number;
}

/**
 * Kartın bir metni: sözlük anahtarı ve değerleri (ekran etkin dilde `t()` ile yazar) ya da `ham`: veri (kalem satırı,
 * ürün adı) ya da zaten ekranın dilinde gelen metin (sunucunun hatası, `errorMessage`). Ajana giden metin ayrıdır, Türkçe
 */
export type KartMetni = { anahtar: DilAnahtari; degerler?: Degerler; /** Satırın `{adisyon}` yer tutucusu (adı ekranın dilinde) */ adisyon?: KartMetni } | { ham: string };

/** Ekranda araç sonucunun kartı (ajanın yanıtından ayrı: kişi ne olduğunu kendi gözüyle görür) */
export interface SonucKarti {
  /** `bilgi`: yalnız gösterir (gün özeti, açık adisyonlar), kasada bir şey yapılmadı */
  ton: 'ok' | 'bekliyor' | 'uyari' | 'bilgi';
  /** Kartın adisyonu ("#12 B3", "#14 Tezgâh"); başlıktaki `{adisyon}` yer tutucusu bununla dolar */
  adisyon?: KartMetni;
  baslik: KartMetni;
  satirlar: KartMetni[];
  /** Kartın düğmesi: adisyonu, Etiket bas'ı ya da Stok'u açar; `odeme`: ödeme alınamadı, ödeme adisyondan alınır (adı: `KART_DUGMELERI`) */
  ac?: { yol: string; tur: KartDugmesi };
  /** Kartın "Geri al" düğmesi (`geriAlCalistir`); kısa süre görünür */
  geriAl?: GeriAl;
}

export const KART_DUGMELERI = { adisyon: 'asistan.adisyonuAc', odeme: 'asistan.odemeEkrani', etiket: 'asistan.etiketAc', stok: 'asistan.stokAc' } as const satisfies Record<string, DilAnahtari>;
export type KartDugmesi = keyof typeof KART_DUGMELERI;

/** Hemen yapılan işin geri alınması: eklenen kalemler ya da Tükendi/Satışa aç */
export type GeriAl =
  | { tur: 'ekleme'; adisyonId: string; adisyon: KartMetni; kalemler: { id: string; ad: string; /** Bu eklemenin adedi */ adet: number }[]; /** Masanın adisyonunu bu ekleme açtı: geri alınınca kalem kalmazsa kapanır */ actik: boolean }
  | { tur: 'satista'; ne: 'urun' | 'secenek'; id: string; ad: string; satista: boolean };
/** "Geri al" kartta bu kadar görünür: sunucunun onaysız silme süresinden kısadır (server/services/orders.ts `VOID_GRACE_MS`) */
export const GERI_AL_MS = 60_000;

/** Kartın ekrandaki metinleri: `cevir` etkin dilin `t`'si (testte `cevir('en', …)`) */
export function kartMetinleri(kart: SonucKarti, cevir: (anahtar: DilAnahtari, degerler?: Degerler) => string): { baslik: string; satirlar: string[] } {
  const yaz = (m: KartMetni, ek?: Degerler): string => ('ham' in m ? m.ham : cevir(m.anahtar, { ...m.degerler, ...(m.adisyon ? { adisyon: yaz(m.adisyon) } : {}), ...ek }));
  const adisyon = kart.adisyon ? yaz(kart.adisyon) : null;
  return { baslik: yaz(kart.baslik, adisyon != null ? { adisyon } : undefined), satirlar: kart.satirlar.map((m) => yaz(m)) };
}

/** Soruda görünen en çok kalem satırı: düğmeler küçük telefonda da ekranda kalır */
const SORU_SATIRI = 4;

/** Sorunun kalem satırları; sığmayanlar sayıyla ("ve 2 kalem daha") */
export function soruSatirlari(satirlar: string[], cevir: (anahtar: DilAnahtari, degerler?: Degerler) => string): string[] {
  return satirlar.length > SORU_SATIRI ? [...satirlar.slice(0, SORU_SATIRI), cevir('asistan.soru.dahaKalem', { n: satirlar.length - SORU_SATIRI })] : satirlar;
}

/** Geri sayımın ve tek dokunuşluk sorunun ekrandaki metinleri; "Adisyonda şu an" kalemlerle kırpılmasın diye ayrı satırdır */
export function isSorusuMetni(is: IsSorusu, cevir: (anahtar: DilAnahtari, degerler?: Degerler) => string): { baslik: string; satirlar: string; simdi: string | null } {
  const { baslik, satirlar } = kartMetinleri({ ton: 'bilgi', adisyon: is.adisyon, baslik: is.baslik, satirlar: is.satirlar }, cevir);
  return {
    baslik,
    satirlar: soruSatirlari(satirlar, cevir).join(' · '),
    simdi: is.simdi?.length ? cevir('asistan.soru.adisyonda', { liste: soruSatirlari(is.simdi, cevir).join(' · ') }) : null,
  };
}

const ham = (metin: string): KartMetni => ({ ham: metin });
const sozluk = (anahtar: DilAnahtari, degerler?: Degerler): KartMetni => (degerler ? { anahtar, degerler } : { anahtar });

export interface AracCalismasi {
  /** Ajana dönen JSON (ElevenLabs `client_tool_result`); tutarlar okunur metin */
  ajana: Record<string, unknown>;
  kart?: SonucKarti;
}

const red = (hata: string, ek: Record<string, unknown> = {}): AracCalismasi => ({ ajana: { tamam: false, hata, ...ek } });
/** Bir söz en çok bir satış ya da ödeme yapar (`AsistanKorumasi.paraHakki`) */
export const SOZ_BASINA_TEK =
  'Kişinin bu sözüyle bir satış ya da ödeme zaten istendi; bu istek yapılmadı. Sıradakini ayrıca söylemesini iste, kendiliğinden yeniden çağırma';
const aday = (hata: string, adaylar: string[]): AracCalismasi => red(hata, adaylar.length ? { adaylar } : {});

/**
 * Satışta görünen ürün (gizli, sitede kaldırılmış ve servis ücreti dışı); adları: kasadaki ad, kısa ad, POS adı. Mağazada
 * barkodu ve stok kodu da. Orada aynı adı birden çok çeşit taşıyabilir (renk, ebat): görünen adına nitelikleri, yine ayrılmıyorsa
 * kodu eklenir ("Nevresim · Beyaz"). Yoksa adaylar tek ada iner, kişi seçemezdi
 */
function urunler(boot: BootstrapDTO): (ProductDTO & Adli)[] {
  const liste = boot.products.filter((p) => satistaGorunur(p) && !p.isService).map((p) => ({ ...p, adlar: [p.name, p.shortName ?? '', p.posName ?? ''].filter((a) => a.trim()) }));
  if (!ekAcik('magazaUrun', boot.profil)) return liste;
  const say = (adlar: string[]) => {
    const n = new Map<string, number>();
    for (const a of adlar) n.set(anahtar(a), (n.get(anahtar(a)) ?? 0) + 1);
    return (a: string) => n.get(anahtar(a))! > 1;
  };
  const ayniAd = say(liste.map((p) => p.name));
  const kod = (p: ProductDTO) => p.sku ?? p.barcode;
  // Niteliği olmayan eş adlı ürün yalın adıyla kalsaydı o ad ötekilere de uyar, aday seçilemezdi: kodunu taşır
  const nitelikli = liste.map((p) => (ayniAd(p.name) ? [p.name, ...(p.attributes?.length ? p.attributes.map((x) => x.value) : [kod(p)])].filter(Boolean).join(' · ') : p.name));
  const ayniNitelik = say(nitelikli);
  return liste.map((p, i) => {
    const gorunen = ayniNitelik(nitelikli[i]!) ? [nitelikli[i], kod(p)].filter(Boolean).join(' · ') : nitelikli[i]!;
    return { ...p, adlar: [...new Set([gorunen, ...p.adlar])], kodlar: [p.barcode ?? '', p.sku ?? ''].filter((a) => a.trim()) };
  });
}

const boyAdi = (boot: BootstrapDTO, size: Size) => (size === 'TEK' ? '' : boot.settings.sizeLabels[size]);
const satirAdi = (boot: BootstrapDTO, ad: string, size: Size, secenek: string) => [ad, boyAdi(boot, size) && `(${boyAdi(boot, size)})`, secenek && `· ${secenek}`].filter(Boolean).join(' ');

/** Adisyon satırının adı; mağazada çeşidin nitelikleriyle ("Nevresim · Beyaz"): onayda hangi çeşidin satıldığı görünür */
const kalemAdi = (boot: BootstrapDTO, i: OrderItemDTO) => satirAdi(boot, cesitliAd(i.name, i.nitelikOzeti), i.size, i.optionsText);

/** Kasaya giden satır (`POST /orders/:id/items`'in kalemi) ve ekrandaki adı */
export interface CozulenKalem {
  productId: string;
  size: Size;
  qty: number;
  options: { itemId: string; qty: number }[];
  note: string | null;
  ad: string;
}

/**
 * Ajanın satırı → kasanın kalemi. Kasadaki dokunuşun kuralı (`productTap`): iki boylu ürün boy söylenmezse Orta; fiyatı
 * girilen ürün (fiyatı sıfır) ekrandan satılır. Seçenekler ürünün açık gruplarında aranır; isteğe bağlı tek seçimlik
 * grubun varsayılanı (Normal süt) kendiliğinden gelir; zorunlu grupta seçim yoksa sorulur (kasada da pencere açılır)
 */
export function kalemiCoz(boot: BootstrapDTO, k: KalemIstegi): { kalem: CozulenKalem } | { hata: string; adaylar: string[] } {
  const liste = urunler(boot);
  const bul = adaGore(liste, k.urun);
  if (!bul.tek) return { hata: bul.adaylar.length ? `"${k.urun}" birden çok ürüne uyuyor` : `"${k.urun}" menüde yok`, adaylar: bul.adaylar };
  const p = bul.tek;
  if (!p.active) return { hata: `${p.adlar[0]} tükendi`, adaylar: [] };
  const tap = productTap(boot, p);
  if (!tap.twoSizes && p.price <= 0) return { hata: `${p.name}: fiyatı ekrandan girilir`, adaylar: [] };
  let size: Size = tap.size;
  if (k.boy) {
    if (!tap.twoSizes) {
      // Tek boylu üründe "büyük" söylendiyse sessizce tek boy satılmaz: kişi bilsin
      if (boyOku(k.boy, boot.settings.sizeLabels) === 'L') return { hata: `${p.name} tek boy`, adaylar: [] };
    } else {
      const b = boyOku(k.boy, boot.settings.sizeLabels);
      if (!b) return { hata: `${p.name}: "${k.boy}" boyu anlaşılmadı`, adaylar: [boot.settings.sizeLabels.M, boot.settings.sizeLabels.L] };
      size = b;
    }
  }
  const gruplar = productGroups(boot, p);
  let picks = defaultPicks(gruplar);
  for (const s of k.secenekler) {
    const secenekler = gruplar.flatMap((g) => g.items.map((i) => ({ id: i.id, adlar: [i.name, `${g.name} ${i.name}`], g, i })));
    const r = adaGore(secenekler, s);
    if (!r.tek) return { hata: r.adaylar.length ? `${p.name}: "${s}" birden çok seçeneğe uyuyor` : `${p.name} için "${s}" seçeneği yok`, adaylar: r.adaylar.length ? r.adaylar : secenekler.filter((x) => !x.i.soldOut).map((x) => x.i.name).slice(0, 6) };
    const { g, i } = r.tek;
    if (i.soldOut) return { hata: `${i.name} tükendi`, adaylar: g.items.filter((x) => !x.soldOut && x.id !== i.id).map((x) => x.name).slice(0, 6) };
    if (g.kind === 'single') picks = pickSingle(g, picks, i.id);
    else if (g.kind === 'counter') picks = { ...picks, [i.id]: Math.min((picks[i.id] ?? 0) + 1, i.maxQty || 9, 9) };
    else {
      const secili = g.items.filter((x) => (picks[x.id] ?? 0) > 0).length;
      if (!picks[i.id] && g.maxSelect > 0 && secili >= g.maxSelect) return { hata: `${p.name}: ${g.name} için en çok ${g.maxSelect} seçim`, adaylar: [] };
      picks = { ...picks, [i.id]: 1 };
    }
  }
  const eksik = missingChoice(gruplar, picks);
  if (eksik) return { hata: `${p.name}: ${eksik.name} seçilmeli`, adaylar: eksik.items.filter((i) => !i.soldOut).map((i) => i.name).slice(0, 6) };
  const options = Object.entries(picks)
    .filter(([, q]) => q > 0)
    .map(([itemId, qty]) => ({ itemId, qty }));
  const sorun = pendingProblem(boot, p, options);
  if (sorun) return { hata: `${p.name}: ${sorun}`, adaylar: [] };
  const gonderilen = sendableOptions(boot, p.id, options);
  // Ekrandaki ad: seçilen (varsayılan olmayan) seçenekler
  const varsayilan = new Set(Object.keys(defaultPicks(gruplar)));
  const secenekMetni = gonderilen
    .filter((o) => !varsayilan.has(o.itemId))
    .map((o) => {
      const ad = gruplar.flatMap((g) => g.items).find((i) => i.id === o.itemId)?.name ?? '';
      return o.qty > 1 ? `${o.qty}× ${ad}` : ad;
    })
    .join(', ');
  return { kalem: { productId: p.id, size, qty: k.adet, options: gonderilen, note: k.not, ad: satirAdi(boot, p.adlar[0]!, size, secenekMetni) } };
}

/** Bütün satırlar çözülmeden hiçbir istek gitmez: ilk sorunlu satırın hatası ve adayları */
function kalemleriCoz(boot: BootstrapDTO, v: unknown): { kalemler: CozulenKalem[] } | AracCalismasi {
  const ok = kalemleriOku(v);
  if ('hata' in ok) return red(ok.hata);
  const out: CozulenKalem[] = [];
  for (const k of ok.kalemler) {
    const r = kalemiCoz(boot, k);
    if ('hata' in r) return aday(r.hata, r.adaylar);
    out.push(r.kalem);
  }
  return { kalemler: out };
}

const kalemGovdesi = (kalemler: CozulenKalem[]) => kalemler.map(({ productId, size, qty, options, note }) => ({ productId, size, qty, ...(options.length ? { options } : {}), ...(note ? { note } : {}) }));
const satirMetni = (k: CozulenKalem) => `${k.qty}× ${k.ad}`;
/** Kalem satırları kartta veri olarak (ürün adı ve boy adı kasanın kaydı) */
const kalemSatirlari = (satirlar: string[]) => satirlar.map(ham);

/** Ödeme türü sözü → kasanın türü (asistanla alınabilenler) */
function odemeTuru(boot: BootstrapDTO, soz: unknown): { tur: PaymentMethodDTO } | AracCalismasi {
  const s = kisaMetin(soz, 40);
  if (!s) return red('Ödeme türü söylenmedi: kişiye sor');
  const r = odemeTuruBul(s, boot.paymentMethods);
  if (r.tek) return { tur: boot.paymentMethods.find((m) => m.id === r.tek!.id)! };
  if (r.neden) return red(r.neden);
  return aday(`"${s}" ödeme türü anlaşılmadı`, r.adaylar);
}

// ─── Adisyon bulma ───────────────────────────────────────────────────────────

const TUR_ADI: Record<OrderDTO['type'], string> = { masa: 'Masa', tezgah: 'Tezgâh', gelal: 'Gel-al', paket: 'Paket', online: 'Online' };
/** Ajana giden adisyon adı (Türkçe): "#12 B3", "#14 Tezgâh" */
export const adisyonAdi = (o: Pick<OrderDTO, 'no' | 'type' | 'tableName'>) => `#${o.no} ${o.tableName ?? TUR_ADI[o.type]}`;
const TUR_ANAHTARI = {
  masa: 'asistan.kart.tur.masa',
  tezgah: 'asistan.kart.tur.tezgah',
  gelal: 'asistan.kart.tur.gelal',
  paket: 'asistan.kart.tur.paket',
  online: 'asistan.kart.tur.online',
} as const satisfies Record<OrderDTO['type'], DilAnahtari>;
/** Kartın adisyon adı: masa adı veri, tür sözlükten */
export const kartAdisyonu = (o: Pick<OrderDTO, 'no' | 'type' | 'tableName'>): KartMetni =>
  o.tableName ? sozluk('asistan.kart.adisyonMasa', { no: o.no, masa: o.tableName }) : sozluk(TUR_ANAHTARI[o.type], { no: o.no });

/**
 * Aynı numaralı adisyonların adayı: masalı online sipariş (sitenin QR siparişi) aynı masadaki kasa adisyonundan ayrılsın
 * diye türüyle ("#12 B3 Online"). Ajan seçilen adayı aynen geri gönderir, `adisyonHedefi` onu çözer
 */
export const adayAdi = (o: Pick<OrderDTO, 'no' | 'type' | 'tableName'>) => (o.type === 'online' && o.tableName ? `${adisyonAdi(o)} ${TUR_ADI.online}` : adisyonAdi(o));

type Masa = BootstrapDTO['tables'][number];

/** Numaranın yanındaki tür sözü ("12 tezgah", "tezgah 12"): masa dışındaki türler, anahtar biçiminde */
const TUR_SOZLERI = 'tezgah|gel al|gelal|paket|online';
const TUR_SOZU = new RegExp(`^(?:${TUR_SOZLERI})$`);
const TURLU_NUMARA = new RegExp(`^(${TUR_SOZLERI})\\s+(\\d{1,6})$`);
/** Numaranın ardındaki masa sözü, ekiyle ("5 nolu masa", "5 numaralı masaya", "5. masadaki"): anahtar biçiminde */
const MASA_SOZU = /^(?:masa|oda)[a-z]{0,4}$/;
/** Numaradan önce adisyonu açıkça söyleyen sözler ("adisyon 12", "fiş 12", "sipariş 12") */
const ADISYON_SOZU = new Set(['adisyon', 'fis', 'siparis']);
/**
 * Sayıya kesmesiz gelen hâl eki, anahtar biçiminde ("3 ü", "9 a", "1 i", "5 te", "3 ün"): sözcük sayılmaz. Sayılsaydı
 * masa adının öbür sözcüğünün başına uyardı ("u" Üst 3'e, "a" Alt 9'a) ve yalın sayının sorusu atlanırdı
 */
const SAYI_EKI = /^(?:y?[aeiu]|[dt][ae](?:n|ki)?|n?[iu]n(?:ki)?|y?l[ae])$/;
/**
 * Kesmeyle yazılan ek atılır ("3'ü", "9'a", "Masa 5'e", "masa'ya", "tezgah'ı", "no'lu" → "3", "9", "Masa 5", "masa",
 * "tezgah", "no"); "no.lu" "nolu"dur. Yoksa `anahtar` kesmeyi boşluğa çevirir ve ek ayrı bir sözcük olurdu
 */
const kesmeyiAc = (s: string) => s.replace(/([\p{L}\d])['’‘ʼ´`]\p{L}+/gu, '$1').replace(/\b(no)\.\s?(?=lu\b)/giu, '$1');
const sayiMi = (sozcuk: string, no: number) => /^\d{1,6}$/.test(sozcuk) && Number(sozcuk) === no;
/** Adın sonu o sayı olan sözcük ("S5", "B05", "Ü5"; harf ve sayı bitişik) */
const sonuSayiMi = (sozcuk: string, no: number) => {
  const m = /^[a-z]+(\d{1,6})$/.exec(sozcuk);
  return !!m && Number(m[1]) === no;
};

/**
 * Adisyon sözü → masa ya da adisyon numarası. Numara yalnız açıkça söylenince: "#12", "adisyon 12", "fiş 12", "sipariş
 * 12"; yanında masa ya da tür olabilir ("#12 Tezgâh", "#41 Masa 5": aynı numaralı adisyonların adayı, `ek`). Yalnız sayı
 * ("5") masadır: adı o sayı olan masa, yoksa adında o sayı ayrı sözcük olarak geçen masalar ("Masa 5", "Masa 05"; "Masa
 * 15" ve "B5" değil); tek masa tutarsa o, birden çoksa adaylar (ajan sorar). Böyle masa yoksa adının sonu o sayı olan
 * masalar ("S5", "B5") yalnız aday olur: kişi seçer, numara tahmin edilmez. "Masa 5", "B3" adıyla. "5 numara", "5 nolu",
 * "no 5" Türkçede çoğunlukla masanın numarasıdır: yalnız sayı gibi masa (adisyon #5 başka masada açık olabilir;
 * tahsil edilirdi); ardından masa gelince de ("5 nolu masa", "12 numaralı masa", "5. masa"). Ardından başka bir söz
 * gelince ("5 nolu tezgah") "5 tezgah" gibi: önce o adlı masa ("Tezgah 5"), yoksa türüyle numara. Sayının eki ("3'ü",
 * "9'a", "5 nolu masa'ya") masa ya da numara sözü değildir. "#5 masa" ve "adisyon 5 masa" açıkça adisyondur
 */
export function adisyonHedefi(boot: BootstrapDTO, soz: string): { masa: Masa } | { no: number; ek?: string } | { hata: string; adaylar: string[] } {
  const s = kisaMetin(soz, 40);
  const duz = kesmeyiAc(s);
  const k = anahtar(duz);
  if (!k) return { hata: 'Masa ya da adisyon söylenmedi', adaylar: [] };
  // Kesmeli masa adı ("Ali'nin") kesmesi açılmış sözle de birebir tutsun
  const masalar = boot.tables.map((t) => ({ ...t, adlar: [t.name, kesmeyiAc(t.name), `masa ${t.name}`, `oda ${t.name}`] }));
  const adlari = (l: Masa[]) => l.map((t) => t.name).slice(0, 6);
  // Numara sözü ekiyle de ("5 numarayı", "5 numaralı", "5 nolu")
  const n = /^(?:(adisyon|fis|siparis|no|numara)\s+)?(\d{1,6})(?:\s+(numara[a-z]{0,5}|nolu[a-z]{0,3}|no))?(?:\s+(.+))?$/.exec(k);
  const numara = (no: string, ek: string | undefined) => (ek ? { no: Number(no), ek } : { no: Number(no) });
  const ek = n?.[4] && !SAYI_EKI.test(n[4]) ? n[4] : undefined;
  if (n && (s.trim().startsWith('#') || (!!n[1] && ADISYON_SOZU.has(n[1])))) return numara(n[2]!, ek);
  if (n && (!ek || MASA_SOZU.test(ek))) {
    const no = Number(n[2]);
    const birebir = masalar.filter((t) => anahtar(t.name) === n[2] || sayiMi(anahtar(t.name), no));
    const sozcuk = birebir.length ? birebir : masalar.filter((t) => anahtar(t.name).split(' ').some((w) => sayiMi(w, no)));
    if (sozcuk.length === 1) return { masa: sozcuk[0]! };
    if (sozcuk.length > 1) return { hata: `"${s}" birden çok masaya uyuyor; hangisi olduğunu kişiye sor`, adaylar: adlari(sozcuk) };
    const sonu = masalar.filter((t) => anahtar(t.name).split(' ').some((w) => sonuSayiMi(w, no)));
    if (sonu.length) return { hata: `"${s}" adında masa yok; bu masalardan biri mi, yoksa adisyon numarası mı, kişiye sor (tahmin etme)`, adaylar: adlari(sonu) };
    return { hata: `"${s}" adında masa yok; hangi masa ya da adisyon olduğunu kişiye sor (tahmin etme)`, adaylar: [] };
  }
  // Masa adı önce: "5 tezgah" ve "5 nolu tezgah" "Tezgah 5" adlı masa gibi aranır
  const r = adaGore(masalar, n && ek ? `${ek} ${n[2]}` : duz);
  if (r.tek) return { masa: r.tek };
  // Türüyle numara ("12 tezgah", "12 nolu tezgah", "tezgah 12"): adı böyle bir masa yoksa
  if (!r.adaylar.length) {
    if (n && ek && TUR_SOZU.test(ek)) return numara(n[2]!, ek);
    const t = TURLU_NUMARA.exec(k);
    if (t) return numara(t[2]!, t[1]);
  }
  return { hata: r.adaylar.length ? `"${s}" birden çok masaya uyuyor` : `"${s}" adında masa yok`, adaylar: r.adaylar };
}

async function acikAdisyonlar(o: AsistanOrtami): Promise<OrderDTO[]> {
  return o.get<OrderDTO[]>('/orders?status=acik&limit=200');
}

/**
 * Masanın kasa adisyonu: sitede ödenmiş QR siparişi masada dursa da garsonun adisyonu değildir (sunucunun `openCheckOn`'u
 * gibi; kalem eklenmez, tahsil edilmez)
 */
const masaninAdisyonu = (x: OrderDTO, masa: Masa) => x.tableId === masa.id && x.source === 'pos' && !x.extPaid;

const bitisik = (s: string) => anahtar(s).replace(/ /g, '');

/**
 * Aynı numaralı adisyonlardan sözün yanındakine (`ek`) uyanlar: önce adayın adı birebir ("#12 B3" kasanınki, "#12 B3
 * Online" sitenin), yoksa masa adı ya da tür ("#12 Online", "12 tezgah")
 */
function ekeUyan(ayni: OrderDTO[], no: number, ek: string): OrderDTO[] {
  const tam = ayni.filter((x) => bitisik(adayAdi(x)) === bitisik(`${no} ${ek}`));
  if (tam.length) return tam;
  return ayni.filter((x) => [x.tableName, x.tableName && `masa ${x.tableName}`, TUR_ADI[x.type]].some((a) => !!a && bitisik(a) === bitisik(ek)));
}

const ADAY_SEC = 'hangisi olduğunu kişiye sor; seçtiğini adaylarda yazıldığı gibi gönder';

/**
 * Bu cihazın sepetinde (src/lib/cart.ts) adisyonun bekleyen kalemi: gönderilmemiş satır ya da kasaya ulaşamamış gönderim
 * (`AsistanOrtami.bekleyenKalem`)
 */
export function sepetteBekleyen(sepet: { byOrder: Record<string, readonly unknown[] | undefined>; batches?: Record<string, unknown> }, orderId: string): boolean {
  return (sepet.byOrder[orderId]?.length ?? 0) > 0 || !!sepet.batches?.[orderId];
}

/** Söylenen masanın ya da numaranın açık adisyonu; masada açık adisyon yoksa `bos` */
async function adisyonBul(o: AsistanOrtami, soz: unknown): Promise<{ adisyon: OrderDTO } | { bos: Masa } | AracCalismasi> {
  const h = adisyonHedefi(o.boot(), kisaMetin(soz, 40));
  if ('hata' in h) return aday(h.hata, h.adaylar);
  const acik = await acikAdisyonlar(o);
  if ('no' in h) {
    // Sitenin siparişi sitenin numarasını taşır, kasanın günlük numarasıyla çakışabilir: tahmin edilmez, adaylar döner.
    // Adaylar çözülebilir biçimdedir ("#12 Tezgâh", "#12 Online"): ajan seçileni gönderince tek adisyona iner
    const ayni = acik.filter((x) => x.no === h.no);
    if (!ayni.length) return red(`#${h.no} numaralı açık adisyon yok`);
    const secilen = h.ek ? ekeUyan(ayni, h.no, h.ek) : ayni;
    if (secilen.length === 1) return { adisyon: secilen[0]! };
    const adlar = [...new Set(secilen.map(adayAdi))];
    if (!secilen.length) return aday(`"${kisaMetin(soz, 40)}" açık değil; #${h.no} numaralı açık adisyonlar bunlar, ${ADAY_SEC}`, [...new Set(ayni.map(adayAdi))].slice(0, 6));
    // Aynı adla birden çok adisyon: aday onları ayıramaz, sorulmaz (döngü olmasın), iş ekrandan
    if (adlar.length === 1) return red(`#${h.no} numaralı aynı adla ${secilen.length} açık adisyon var; ekrandan yapın`);
    return aday(`#${h.no} numaralı ${secilen.length} açık adisyon var; ${ADAY_SEC}`, adlar.slice(0, 6));
  }
  const masada = acik.filter((x) => masaninAdisyonu(x, h.masa));
  if (masada.length === 1) return { adisyon: masada[0]! };
  if (masada.length > 1) return aday(`${h.masa.name}'da ${masada.length} açık adisyon var; ${ADAY_SEC}`, [...new Set(masada.map(adayAdi))].slice(0, 6));
  return { bos: h.masa };
}

// ─── Ödeme ───────────────────────────────────────────────────────────────────

/** `neden` ajana (Türkçe), `kart` ekrana (sözlükten ya da ekranın dilinde gelen hata) */
type Odeme =
  | { durum: 'kapandi' | 'acik' | 'yazarkasada'; tutar: number; paraUstu: number | null }
  | { durum: 'vazgecildi' }
  | { durum: 'ekrandan' | 'hata' | 'belirsiz'; neden: string; kart: KartMetni };

const ekrandan = (neden: string, kart: KartMetni): Odeme => ({ durum: 'ekrandan', neden, kart });
const odemeHatasi = (neden: string, kart: KartMetni = ham(neden)): Odeme => ({ durum: 'hata', neden, kart });
/** Ödemenin alınıp alınmadığı bilinmiyor: ne "alındı" ne "alınmadı" denir, asistan yinelemez */
const belirsiz = (neden: string, kart: KartMetni = ham(neden)): Odeme => ({ durum: 'belirsiz', neden, kart });
const ODEME_YETKISI = 'Bu kişinin ödeme alma yetkisi yok';
const oncekiBelirsiz = (): Odeme => belirsiz('Bu adisyonun önceki ödemesinin sonucu belli değil; asistan bir şey göndermedi', sozluk('asistan.kart.oncekiBelirsiz'));

/**
 * Adisyonun kalanını ödeme penceresinin kuralıyla alır. Yalnız hiç ödeme alınmamış, bölünmemiş, kasada açılmış adisyon:
 * başkası ödeme ekranından (`ekrandan`)
 */
export async function odemeAl(o: AsistanOrtami, order: OrderDTO, method: PaymentMethodDTO, verilen: number | null): Promise<Odeme> {
  const r = await odemeyiYurut(o, order, method, verilen);
  // Alınan, cihaza giden ve sonucu bilinmeyen ödeme: bir dakika içinde aynısı istenirse ayrıca sorulur
  if (r.durum === 'kapandi' || r.durum === 'acik' || r.durum === 'yazarkasada' || r.durum === 'belirsiz') o.koruma.odemeOldu({ adisyonId: order.id, tutar: order.total - order.paid });
  return r;
}

async function odemeyiYurut(o: AsistanOrtami, order: OrderDTO, method: PaymentMethodDTO, verilen: number | null): Promise<Odeme> {
  const boot = o.boot();
  // Sunucu zaten reddeder: iki kez onaylatılıp sonra "yetkiniz yok" denmesin
  if (!o.can('odeme.al')) return odemeHatasi(ODEME_YETKISI, sozluk('asistan.kart.odemeYetkisi'));
  if (order.status !== 'acik') return odemeHatasi(`${adisyonAdi(order)} açık değil`, sozluk('asistan.kart.acikDegil'));
  if (order.extPaid || order.type === 'online' || order.platform) return ekrandan('Online ya da platform siparişi asistanla tahsil edilmez', sozluk('asistan.kart.online'));
  // Kasiyerin ekranda gönderilmemiş kalemi: ödeme onları atlayıp adisyonu kapatırdı (kalemler yalnız tarayıcıda)
  if (o.bekleyenKalem(order.id)) return ekrandan('Adisyonda ekranda gönderilmemiş kalem var: kasiyer ekrandan tamamlasın', sozluk('asistan.kart.bekleyenKalem'));
  if (asistanDisi(method)) return ekrandan(`${method.name} ödeme ekranından alınır`, sozluk('asistan.kart.turEkrandan', { tur: method.name }));
  if (order.split && order.split.shares.length > 0) return ekrandan('Hesap bölünmüş: ödeme ekranından alın', sozluk('asistan.kart.bolunmus'));
  // Cihazda alınıp elle işlenmeyi bekleyen para (K-301) da alınmış ödemedir: hangisi olduğunu kasiyer ekranda seçer
  if (order.paid > 0 || order.elle) return ekrandan('Adisyonda alınmış ödeme var: kalanı ödeme ekranından alın', sozluk('asistan.kart.kismen'));
  if (order.room) return ekrandan('Oda sayacı olan adisyon ödeme ekranından kapanır', sozluk('asistan.kart.oda'));
  const kalan = order.total - order.paid;
  if (kalan <= 0) return odemeHatasi('Ödenecek tutar yok', sozluk('asistan.kart.tutarYok'));
  const given = method.kind === 'nakit' ? verilen : null;
  if (given != null && given < kalan) return odemeHatasi(`Verilen ${tl(given)} hesaptan (${tl(kalan)}) az`, sozluk('asistan.kart.verilenAz', { verilen: tl(given), kalan: tl(kalan) }));
  // Yanıtı gelmeyen ödeme isteği (K-306; ekrandan ya da asistanla): kasa yazmış olabilir, yenisi alınmaz
  if (bekleyenOku(order.id).odeme) return oncekiBelirsiz();
  const okc = boot.integrations.okc;
  // Yazarkasada bu adisyonun bekleyen sepeti (ödeme ekranından gönderilmiş): sunucu ödemeyi de ikinci sepeti de reddeder
  // (okc_pending). Ödeme penceresi gibi (`useOkcReceipts`) onaydan ÖNCE bakılır: "Ödemeyi aldınız mı?" sorulup kişi
  // parayı telefondaki uygulamadan çektikten sonra reddedilmez
  if (okc.provider !== 'kapali') {
    let bekleyen: boolean;
    try {
      const fisler = await o.get<{ status: string; basket?: { istek?: string } | null; uyari?: unknown }[]>(`/okc/orders/${order.id}/receipts`);
      bekleyen = fisler.some((r) => r.status === 'gonderildi' || r.status === 'kilitli');
      // Süren gönderimin fişi ödenmeden kapanmış: sonucu belli, yeni gönderim yeni kimlikle gider
      const suren = bekleyenOku(order.id).gonderim;
      const fis = suren && fisler.find((r) => r.basket?.istek === suren.id);
      if (fis && ['iptal', 'silindi', 'hata'].includes(fis.status) && !fis.uyari) gonderimBitti(order.id);
    } catch (e) {
      return odemeHatasi(o.hataMetni(e));
    }
    if (bekleyen)
      return ekrandan('Adisyonun yazarkasada bekleyen sepeti var; asistan ödeme almadı, cihaza bir şey göndermedi: ödeme ekranından bakın', sozluk('asistan.kart.cihazdaBekliyor'));
  }
  // Sonucu öğrenilmemiş cihaz gönderimi (K-303): cihaz parayı almış olabilir; hangi tür seçilirse seçilsin yeniden alınmaz
  if (bekleyenOku(order.id).gonderim) return oncekiBelirsiz();
  const route = deviceRoute({
    provider: okc.provider,
    mode: okc.mode,
    auto: !!okc.auto,
    canSend: o.can('odeme.al'),
    methodKind: method.kind,
    tip: 0,
    payMode: 'tutar',
    splitActive: false,
    amount: kalan,
    remaining: kalan,
    pickedCount: 0,
    amountPaidHere: false,
    nothingPaid: true,
    mealOnDevice: method.kind === 'yemek' && okc.mealMethods ? okc.mealMethods.includes(method.id) : undefined,
    mealExternal: method.kind === 'yemek' && method.collectVia === 'harici',
  });
  if (route.block) return ekrandan(route.reason ?? 'Ödeme ekranından alın', sozluk('asistan.kart.ekrandan'));
  // Token kablolu'da şirketi bilinmeyen POS yemek kartı: pencere uyarı gösterir; asistan ekranı açar
  if (okc.provider === 'tokenkablo' && route.send && method.kind === 'yemek' && method.collectVia !== 'harici' && tokenOperatorFor(method.id, method.channel, {}) == null)
    return ekrandan(`${method.name} ödeme ekranından alınır`, sozluk('asistan.kart.turEkrandan', { tur: method.name }));
  const off = offDeviceLabel(route, method, kalan);
  const ask = payConfirmFor({ method: { ...method, name: hazirAd('odeme', method.name) }, amount: kalan, tip: 0, withoutDevice: false, offDeviceConfirm: !!off?.confirm, toDevice: route.send }, etkinDil());
  const onay = await o.sor({
    adisyonId: order.id,
    adisyon: kartAdisyonu(order),
    tutar: kalan,
    tur: hazirAd('odeme', method.name),
    verilen: given,
    satirlar: order.items.filter((i) => !i.voided).map((i) => ham(`${i.qty}× ${kalemAdi(boot, i)}`)),
    ask,
    tekrar: o.koruma.odemeTekrari({ adisyonId: order.id, tutar: kalan }),
  });
  if (!onay) return { durum: 'vazgecildi' };
  // Kişi ekrandaki tutarı onayladı: soru beklerken hesap değiştiyse (başka cihaz kalem ekledi, ödeme aldı) o onay geçmez.
  // Cihaza sepetin tamamı gider: onaylanandan başka tutar tahsil edilirdi
  let guncel: OrderDTO;
  try {
    guncel = await o.get<OrderDTO>(`/orders/${order.id}`);
  } catch (e) {
    return odemeHatasi(o.hataMetni(e));
  }
  if (guncel.status !== 'acik' || guncel.total !== order.total || guncel.paid !== order.paid || o.bekleyenKalem(order.id))
    return ekrandan('Hesap onay beklerken değişti; ödeme alınmadı', sozluk('asistan.kart.hesapDegisti'));
  /** İsteğin hatası; kasadan gelmeyen hata (program) yarıda kalmış sayılır */
  const hataOf = (e: unknown) => ({ status: o.hataDurumu(e) ?? 500, code: o.hataKodu(e) });
  /** Asistanın isteği yineleme değildir: kasa reddettiyse (4xx) bu istekten ödeme yoktur */
  const kesinRet = (h: { status: number }) => h.status >= 400 && h.status < 500;
  if (route.send) {
    // Kimlik ödeme penceresinin deposunda: yanıt kaybolursa pencere aynı kimlikle sürdürür (K-303). Onay beklenirken pencereden
    // gönderim başladıysa asistan onun üstüne göndermez
    const { id: requestId, yineleme } = gonderimKimligi(order.id, o.istekKimligi);
    if (yineleme) return oncekiBelirsiz();
    denemeEkle(order.id, requestId, { kind: method.kind, methodName: method.name, amount: kalan, given });
    try {
      await o.post(`/okc/orders/${order.id}/send`, { items: null, storeCopy: o.nushaBurada(), requestId, ...(method.kind === 'nakit' || method.kind === 'kart' || method.kind === 'yemek' ? { odeme: method.kind, methodId: method.id } : {}) });
      // Kasa sepeti biliyor: sonucu ondan gelir, ikinci sepeti sunucu reddeder (okc_pending)
      gonderimBitti(order.id);
    } catch (e) {
      const hata = hataOf(e);
      if (gonderilmedi(hata) || kesinRet(hata)) {
        gonderimBitti(order.id);
        // Cihazda bu adisyonun başka bir sepeti bekliyor (ödeme ekranından gönderilmiş, belki kalem seçilerek): asistan bir
        // şey göndermedi, tutarı da bilinmez. Ödeme penceresi bekleyen sepeti gösterir; asistan "gönderildi" demez
        if (hata.code === 'okc_pending') return ekrandan('Adisyonun yazarkasada bekleyen sepeti var; asistan cihaza bir şey göndermedi: ödeme ekranından bakın', sozluk('asistan.kart.cihazdaBekliyor'));
        return odemeHatasi(o.hataMetni(e));
      }
      // Kasadan yanıt gelmediyse cihaz ödemeyi almış olabilir (K-303): önce cihazın ekranına baktırır
      if (hata.code === 'network') {
        const at = o.simdi();
        gonderimYaz(order.id, requestId, { belirsizAt: at });
        sonUyariEkle({ kod: 'K-303' }, at);
        return belirsiz(kodluMetin(etkinDil(), 'K-303'));
      }
      // Cihazın yanıtı alınamadı (okc_unknown): sepet bekliyor, sonuç cihazdan gelir (ödeme penceresiyle aynı). Kalanında (kasa
      // programı yarıda kaldı) sepet cihaza gitmiş olabilir: kimlik durur
      if (hata.code !== 'okc_unknown') return belirsiz(o.hataMetni(e));
    }
    return { durum: 'yazarkasada', tutar: kalan, paraUstu: null };
  }
  const istek: OdemeIstegi = {
    method,
    tip: 0,
    given,
    refGovdesi: () => ({}),
    asma: { current: false },
    govde: { methodId: method.id, amount: kalan, tip: 0, given, items: null, requestId: o.istekKimligi() },
  };
  let res: OdemeYaniti | null;
  try {
    res = await o.yetkiliyle((pin) => o.post<OdemeYaniti>(`/orders/${order.id}/payments`, { ...istek.govde, approverPin: pin }));
  } catch (e) {
    const hata = hataOf(e);
    if (kesinRet(hata)) return odemeHatasi(o.hataMetni(e));
    if (hata.code !== 'network') return belirsiz(o.hataMetni(e));
    // Yanıt gelmedi: kasa ödemeyi yazmış olabilir (K-306); istek pencerede kimliğiyle kalır
    const at = o.simdi();
    odemeBekliyor(order.id, { at, istek });
    sonUyariEkle({ kod: 'K-306' }, at);
    return belirsiz(kodluMetin(etkinDil(), 'K-306', { anahtar: magazaAnahtari('uyariKod.K306.asistan', etkinMagaza()) }));
  }
  if (!res) return { durum: 'vazgecildi' };
  const paraUstu = method.kind === 'nakit' && given != null ? res.change : null;
  if (res.payment) o.yazdir(res.order, { ...res.payment, given, change: paraUstu });
  return { durum: res.closed ? 'kapandi' : 'acik', tutar: res.amount, paraUstu };
}

/** Ödemenin ajana yanıtı ve kartı. `acik`: ödeme alınmazsa adisyonun durumu (ajana Türkçe, karta sözlükten) */
function odemeSonucu(order: OrderDTO, method: PaymentMethodDTO, r: Odeme, satirlar: string[], acik: { ajana: string; kart: KartMetni }): AracCalismasi {
  const yol = `/adisyon/${order.id}`;
  const ad = adisyonAdi(order);
  const adisyon = kartAdisyonu(order);
  if (r.durum === 'kapandi' || r.durum === 'acik' || r.durum === 'yazarkasada') {
    const tutar = tl(r.tutar);
    const ustu = r.paraUstu != null ? tl(r.paraUstu) : null;
    const durum = r.durum === 'yazarkasada' ? 'yazarkasaya gönderildi: müşteri cihazda ödeyince kapanır' : r.durum === 'kapandi' ? 'ödendi, adisyon kapandı' : 'ödeme alındı, adisyon açık';
    return {
      ajana: { tamam: true, adisyon: ad, kalemler: satirlar, tutar, odemeTuru: method.name, durum, ...(ustu ? { paraUstu: ustu } : {}) },
      kart: {
        ton: r.durum === 'yazarkasada' ? 'bekliyor' : 'ok',
        adisyon,
        baslik: sozluk('asistan.kart.odeme', { tutar, tur: method.name }),
        satirlar: [
          ...kalemSatirlari(satirlar),
          sozluk(r.durum === 'yazarkasada' ? 'asistan.kart.yazarkasada' : r.durum === 'kapandi' ? 'asistan.kart.kapandi' : 'asistan.kart.odemeAlindi'),
          ...(ustu ? [sozluk('asistan.kart.paraUstu', { tutar: ustu })] : []),
        ],
        ac: { yol, tur: 'adisyon' },
      },
    };
  }
  if (r.durum === 'belirsiz') {
    return {
      ajana: { tamam: false, belirsiz: true, hata: `${r.neden}. Kişiye ödemenin sonucunun belli olmadığını söyle, yeniden deneme: ödeme ekranından baksın`, adisyon: ad, kalemler: satirlar },
      kart: { ton: 'bekliyor', adisyon, baslik: sozluk('asistan.kart.odemeBelirsiz'), satirlar: [...kalemSatirlari(satirlar), r.kart], ac: { yol, tur: 'odeme' } },
    };
  }
  const neden = 'neden' in r ? r.neden : 'Ödeme alınmadı (vazgeçildi)';
  const kartNedeni = 'kart' in r ? r.kart : sozluk('asistan.kart.vazgecildi');
  return {
    ajana: { tamam: false, hata: `${neden}. ${acik.ajana}`, adisyon: ad, kalemler: satirlar },
    kart: { ton: 'uyari', adisyon, baslik: sozluk('asistan.kart.odemeYok'), satirlar: [...kalemSatirlari(satirlar), kartNedeni, acik.kart], ac: { yol, tur: 'odeme' } },
  };
}

// ─── Araçlar ─────────────────────────────────────────────────────────────────

type Arac = (o: AsistanOrtami, p: Record<string, unknown>) => Promise<AracCalismasi>;

const urunAra: Arac = async (o, p) => {
  const boot = o.boot();
  const sorgu = kisaMetin(p.sorgu);
  if (!sorgu) return red('Aranacak ad söylenmedi');
  const k = anahtar(sorgu).split(' ');
  const liste = urunler(boot).filter((x) => [...x.adlar, ...(x.kodlar ?? [])].some((a) => k.every((s) => ` ${anahtar(a)}`.includes(` ${s}`))));
  const bulunan = (liste.length ? liste : urunler(boot).filter((x) => x.adlar.some((a) => anahtar(a).includes(anahtar(sorgu))))).slice(0, 8);
  if (!bulunan.length) return red(`"${sorgu}" menüde yok`);
  return {
    ajana: {
      tamam: true,
      urunler: bulunan.map((x) => ({
        ad: x.adlar[0],
        fiyat: tl(x.price),
        ...(x.priceL != null ? { boylar: { [boot.settings.sizeLabels.M]: tl(x.price), [boot.settings.sizeLabels.L]: tl(x.priceL) } } : {}),
        satista: x.active,
        ...(productGroups(boot, x).length
          ? { secenekler: productGroups(boot, x).map((g) => ({ grup: g.name, zorunlu: g.required, secenekler: g.items.map((i) => `${i.name}${i.price ? ` (+${tl(i.price)})` : ''}${i.soldOut ? ' (tükendi)' : ''}`) })) }
          : {}),
      })),
    },
  };
};

/**
 * Gün özetinin ve açık adisyon LİSTESİNİN tutarları ajana (ElevenLabs'e) gitmez: yalnız ekrandaki kartta görünür. Sesli
 * asistanda da ciro tezgâhta yüksek sesle okunmaz. Tek adisyonun tutarı gider (`adisyonDetay`: "masa 5 ne kadar")
 */
const EKRANDA_NOTU = 'Rakamlar kişinin ekranındaki kartta. Yalnız ekranda olduğunu söyle; tutar söyleme, tahmin etme';
/** Kartta en çok adisyon satırı */
const KARTTA_ADISYON = 15;

const acikListesi: Arac = async (o) => {
  const acik = await acikAdisyonlar(o);
  const simdi = o.simdi();
  const dakika = (x: OrderDTO) => Math.max(0, Math.round((simdi - x.openedAt) / 60_000));
  const ajana = { tamam: true, sayi: acik.length, adisyonlar: acik.slice(0, 30).map((x) => ({ adisyon: adisyonAdi(x), dakika: dakika(x), kalem: x.items.filter((i) => !i.voided).length })) };
  if (!acik.length) return { ajana };
  return {
    ajana: { ...ajana, not: EKRANDA_NOTU },
    kart: {
      ton: 'bilgi',
      baslik: sozluk('asistan.kart.acikAdisyonlar', { n: acik.length }),
      satirlar: [
        ...acik.slice(0, KARTTA_ADISYON).map((x): KartMetni => ({ ...(x.paid ? { anahtar: 'asistan.kart.acikKalan', degerler: { tutar: tl(x.total), kalan: tl(x.total - x.paid), dk: dakika(x) } } : { anahtar: 'asistan.kart.acikSatir', degerler: { tutar: tl(x.total), dk: dakika(x) } }), adisyon: kartAdisyonu(x) })),
        ...(acik.length > KARTTA_ADISYON ? [sozluk('asistan.kart.dahaAdisyon', { n: acik.length - KARTTA_ADISYON })] : []),
        sozluk('asistan.kart.acikToplam', { tutar: tl(acik.reduce((a, x) => a + x.total - x.paid, 0)) }),
      ],
    },
  };
};

const kalemOzeti = (i: OrderItemDTO, boot: BootstrapDTO) => `${i.qty}× ${kalemAdi(boot, i)}${i.voided ? ' (iptal)' : i.complimentary ? ' (ikram)' : i.held ? ' (ödeme bekliyor)' : ''}`;

const adisyonDetay: Arac = async (o, p) => {
  const b = await adisyonBul(o, p.adisyon);
  if ('ajana' in b) return b;
  if ('bos' in b) return red(`${b.bos.name}'da açık adisyon yok`);
  const a = await o.get<OrderDTO>(`/orders/${b.adisyon.id}`);
  const boot = o.boot();
  return { ajana: { tamam: true, adisyon: adisyonAdi(a), kalemler: a.items.map((i) => kalemOzeti(i, boot)).slice(0, 40), tutar: tl(a.total), odenen: tl(a.paid), kalan: tl(a.total - a.paid) } };
};

const odemeTurleri: Arac = async (o) => {
  const boot = o.boot();
  return { ajana: { tamam: true, turler: boot.paymentMethods.filter((m) => !asistanDisi(m)).map((m) => m.name) } };
};

const gunOzeti: Arac = async (o) => {
  if (!o.can('rapor.gor')) return red('Bu kişinin rapor görme yetkisi yok');
  const [ozet, urun] = await Promise.all([
    o.get<{ netSales: number; receipts: number; avgCheck: number; payments: { name: string; amount: number; count: number }[] }>('/reports/summary'),
    o.get<{ products: { name: string; size: string; qty: number; revenue: number }[] }>('/reports/products'),
  ]);
  const acik = await acikAdisyonlar(o);
  const enCok = urun.products.slice(0, 5).map((x) => `${x.qty}× ${[x.name, x.size].filter(Boolean).join(' ')}`);
  // Maliyet ve kâr alanları hiç okunmaz (rapor.maliyet olsa da asistan göstermez)
  return {
    ajana: { tamam: true, ekranda: true, not: EKRANDA_NOTU },
    kart: {
      ton: 'bilgi',
      baslik: sozluk('asistan.kart.gunOzeti'),
      satirlar: [
        sozluk('asistan.kart.ciro', { tutar: tl(ozet.netSales) }),
        sozluk('asistan.kart.fis', { n: ozet.receipts, tutar: tl(ozet.avgCheck) }),
        ...ozet.payments.slice(0, 8).map((x) => ham(`${hazirAd('odeme', x.name)}: ${tl(x.amount)} (${x.count})`)),
        ...(enCok.length ? [sozluk('asistan.kart.enCok', { liste: enCok.join(', ') })] : []),
        sozluk('asistan.kart.acikOzet', { n: acik.length, tutar: tl(acik.reduce((a, x) => a + x.total - x.paid, 0)) }),
      ],
    },
  };
};

/**
 * Asistanın az önce açtığı adisyona kalem girmediyse onu kapatır (kasadaki "Masayı boşalt" gibi: `POST /orders/:id/cancel`,
 * neden boş; denetimde "boş adisyon kapatıldı"). Sunucu nedensiz yalnız boş adisyonu kapatır: kalem girdiyse (yanıtı
 * alınamayan ekleme) adisyon açık kalır, ekranda görünür. Kapatılamazsa false: gün sonu boş adisyonu kendisi kapatır
 */
async function bosuKapat(o: AsistanOrtami, adisyonId: string): Promise<boolean> {
  try {
    await o.post(`/orders/${adisyonId}/cancel`, { reason: '' });
    return true;
  } catch {
    return false;
  }
}

const satisYap: Arac = async (o, p) => {
  const boot = o.boot();
  if (!o.can('siparis.al')) return red('Bu kişinin satış yetkisi yok');
  if (!o.can('odeme.al')) return red(ODEME_YETKISI);
  // Önce her şey çözülür: ödeme türü, sonra satırlar. Tutmayan bir şey varsa hiçbir istek gitmez
  const t = odemeTuru(boot, p.odeme_turu);
  if ('ajana' in t) return t;
  if (asistanDisi(t.tur)) return red(`${t.tur.name} asistanla alınmaz; ödeme ekranından alın`);
  const verilen = verilenOku(p.verilen);
  const k = kalemleriCoz(boot, p.kalemler);
  if ('ajana' in k) return k;
  if (!o.koruma.paraHakki()) return red(SOZ_BASINA_TEK);
  let acilan: OrderDTO;
  try {
    // Her satış YENİ tezgâh adisyonu: bu sekmenin tezgâh taslağı (`openCounterSale`'in `reuse`'u) kasiyerindir, onun
    // gönderilmemiş kalemleri yalnız tarayıcıda durur; asistan onu alıp kapatsaydı o kalemler kaybolurdu. `reuse`
    // verilmeyen tezgâh isteği her zaman yeni adisyon açar: kalem girmezse kapatılan (`bosuKapat`) yalnız bu adisyondur
    acilan = await o.post<OrderDTO>('/orders', { type: 'tezgah' });
  } catch (e) {
    return red(o.hataMetni(e));
  }
  let eklenen: OrderDTO | null;
  try {
    eklenen = await o.yetkiliyle((pin) => o.post<OrderDTO>(`/orders/${acilan.id}/items`, { items: kalemGovdesi(k.kalemler), hold: true, clientBatchId: o.istekKimligi(), approverPin: pin }));
  } catch (e) {
    await bosuKapat(o, acilan.id);
    return red(o.hataMetni(e));
  }
  // Yetkili PIN'inden vazgeçildi ya da kalem girmedi: az önce açılan boş adisyon açık kalmaz
  if (!eklenen || !eklenen.items.some((i) => !i.voided)) {
    await bosuKapat(o, acilan.id);
    return red(eklenen ? 'Kalemler eklenemedi' : 'Satış yapılmadı (yetkili onayından vazgeçildi)');
  }
  const order = eklenen;
  const satirlar = k.kalemler.map(satirMetni);
  const r = await odemeAl(o, order, t.tur, verilen);
  o.tazele();
  return odemeSonucu(order, t.tur, r, satirlar, { ajana: 'Satış açık kaldı, kalemler ödeme alınınca bara gider', kart: sozluk('asistan.kart.satisAcik') });
};

/**
 * Yeni eklenen kalemi bu kişi PIN'siz silebilir mi: sunucunun `voidItem` kuralı (server/services/orders.ts). İstasyonsuz
 * ürün (bar ekranı kapalı kasada hepsi) kafede hemen "servis" yazılır ve yetkili ister; mağazada kişinin az önce eklediği
 * satır yetkisiz silinir (`yanlisOkutma`)
 */
function geriAlinir(o: AsistanOrtami, order: OrderDTO, i: OrderItemDTO): boolean {
  const boot = o.boot();
  if (o.can('siparis.iptal')) return true;
  if (i.createdBy !== boot.me.id) return false;
  return i.held || i.status === 'yeni' || (ekAcik('magazaSatis', boot.profil) && !i.stationId && !order.billPrintedAt && !order.payments.length);
}

/** Adisyonda iptal edilmeden duran bu ürünler, aynı satırlar toplanarak: "yeniden eklensin mi" sorusunda görünür */
function adisyondakiler(boot: BootstrapDTO, order: OrderDTO, kalemler: CozulenKalem[]): string[] {
  const istenen = new Set(kalemler.map((k) => k.productId));
  const adet = new Map<string, number>();
  for (const i of order.items) {
    if (i.voided || !i.productId || !istenen.has(i.productId)) continue;
    const ad = kalemAdi(boot, i);
    adet.set(ad, (adet.get(ad) ?? 0) + i.qty);
  }
  return [...adet].map(([ad, n]) => `${n}× ${ad}`);
}

const adisyonaEkle: Arac = async (o, p) => {
  const boot = o.boot();
  if (!o.can('siparis.al')) return red('Bu kişinin sipariş alma yetkisi yok');
  const k = kalemleriCoz(boot, p.kalemler);
  if ('ajana' in k) return k;
  const b = await adisyonBul(o, p.adisyon);
  if ('ajana' in b) return b;
  const disarida = (x: OrderDTO) => x.extPaid || x.type === 'online' || !!x.platform;
  const DISARIDA = 'Online ya da platform siparişine asistanla ekleme yapılmaz';
  if ('bos' in b && b.bos.kind !== 'masa') return red(`${b.bos.name}'da açık adisyon yok; oda ekrandan açılır`);
  if ('adisyon' in b && disarida(b.adisyon)) return red(DISARIDA);
  const satirlar = k.kalemler.map(satirMetni);
  // Hedef masaysa masa (ilk ekleme adisyonu açar, yinelenen ekleme onu açık bulur), değilse adisyon
  const hedefi = 'bos' in b ? b.bos.id : (b.adisyon.tableId ?? b.adisyon.id);
  const imza = JSON.stringify(kalemGovdesi(k.kalemler));
  const hedefAdi = 'bos' in b ? ham(b.bos.name) : kartAdisyonu(b.adisyon);
  // Aynı eklemenin önceki denemesi yanıtsız kaldıysa bir dakika içinde aynı kimlikle yinelenir: kasa ikinci kez yazmaz,
  // ayrıca sorulmaz. Sonrasında yeni istek olabilir: dokunuşla sorulur, yeni kimlikle gider
  const belirsiz = 'adisyon' in b ? o.koruma.belirsizEkleme(hedefi, imza, b.adisyon.id) : null;
  const yarim = belirsiz?.kimlik ?? null;
  const tekrar = !yarim && (!!belirsiz || o.koruma.eklemeTekrari(hedefi, imza));
  const simdi = tekrar && 'adisyon' in b ? adisyondakiler(boot, b.adisyon, k.kalemler) : [];
  const soru: IsSorusu = {
    adisyon: hedefAdi,
    baslik: sozluk(!tekrar ? 'asistan.soru.ekle' : belirsiz ? 'asistan.soru.ekleBelirsiz' : 'asistan.soru.ekleTekrar'),
    satirlar: kalemSatirlari(satirlar),
    ...(simdi.length ? { simdi } : {}),
    ...(tekrar ? { onayla: 'asistan.soru.ekleOnayla' as const } : {}),
  };
  if (!(await (tekrar ? o.teyit(soru) : o.geriSayim(soru))))
    return { ajana: { tamam: false, hata: 'Eklenmedi (kişi durdurdu)' }, kart: { ton: 'uyari', adisyon: hedefAdi, baslik: sozluk('asistan.kart.eklenmedi'), satirlar: kalemSatirlari(satirlar) } };
  let hedef: OrderDTO;
  try {
    // Masanın adisyonu bu arada başka cihazda açıldıysa sunucu onu döner (`createOrder`): kalem girmese de kapatılmaz,
    // o cihazın gönderilmemiş kalemleri olabilir (tezgâh satışının `bosuKapat`'ı burada yok)
    hedef = 'bos' in b ? await o.post<OrderDTO>('/orders', { type: 'masa', tableId: b.bos.id }) : b.adisyon;
  } catch (e) {
    return red(o.hataMetni(e));
  }
  if (disarida(hedef)) return red(DISARIDA);
  const ac = { yol: `/adisyon/${hedef.id}`, tur: 'adisyon' as const };
  const kimlik = yarim ?? o.istekKimligi();
  let eklenen: OrderDTO | null;
  try {
    eklenen = await o.yetkiliyle((pin) => o.post<OrderDTO>(`/orders/${hedef.id}/items`, { items: kalemGovdesi(k.kalemler), clientBatchId: kimlik, approverPin: pin }));
  } catch (e) {
    const durum = o.hataDurumu(e) ?? 500;
    if (durum >= 400 && durum < 500) return red(o.hataMetni(e));
    // Yanıt gelmedi ya da kasa yarıda kaldı: kalemler bara düşmüş olabilir
    o.koruma.eklemeBelirsiz(hedefi, imza, { adisyonId: hedef.id, kimlik });
    o.tazele();
    return {
      ajana: { tamam: false, belirsiz: true, hata: 'Kasadan yanıt gelmedi; eklenmiş olabilir. Kişiye adisyona bakmasını söyle, kendiliğinden yeniden çağırma', adisyon: adisyonAdi(hedef) },
      kart: { ton: 'bekliyor', adisyon: kartAdisyonu(hedef), baslik: sozluk('asistan.kart.ekleBelirsizBaslik'), satirlar: [...kalemSatirlari(satirlar), sozluk('asistan.kart.ekleBelirsiz')], ac },
    };
  }
  // Yetkili PIN'inden vazgeçildi: eklenmedi (eskiden "bara gönderildi" dönüyordu)
  if (!eklenen) return red('Eklenmedi (yetkili onayından vazgeçildi)');
  const order = eklenen;
  o.koruma.eklendi(hedefi, imza);
  o.tazele();
  const onceki = new Set(hedef.items.map((i) => i.id));
  // Bu gönderimin kalemleri: yanıt gönderimle aynı anda okunur, yeni kalemlerin en büyük partisi bu gönderimindir
  const yeni = order.items.filter((i) => !i.voided && !i.isService && !onceki.has(i.id));
  const parti = Math.max(0, ...yeni.map((i) => i.batch));
  const kalemler = yeni.filter((i) => i.batch === parti);
  // Yinelenen gönderimde yeni kalem yoksa ilk deneme yazılmıştı; varsa da kimin olduğu bilinmez: "Geri al" verilmez
  const zatenVardi = !!yarim && !yeni.length;
  const geriAl: GeriAl | null =
    !yarim && kalemler.length && kalemler.every((i) => geriAlinir(o, order, i))
      ? {
          tur: 'ekleme',
          adisyonId: order.id,
          adisyon: kartAdisyonu(order),
          kalemler: kalemler.map((i) => ({ id: i.id, adet: i.qty, ad: `${i.qty}× ${kalemAdi(boot, i)}` })),
          // Masada adisyon yoktu, dönen adisyon boş ve bu kişinin: bu ekleme açtı
          actik: 'bos' in b && !hedef.items.length && hedef.waiterId === boot.me.id,
        }
      : null;
  return {
    ajana: { tamam: true, adisyon: adisyonAdi(order), eklenen: satirlar, durum: zatenVardi ? 'önceki deneme zaten eklenmişti, yeniden eklenmedi' : 'bara gönderildi', toplam: tl(order.total), kalan: tl(order.total - order.paid) },
    kart: {
      ton: 'ok',
      adisyon: kartAdisyonu(order),
      baslik: sozluk('asistan.kart.eklendi'),
      satirlar: [...kalemSatirlari(satirlar), ...(zatenVardi ? [sozluk('asistan.kart.zatenEklenmis')] : []), sozluk('asistan.kart.toplam', { tutar: tl(order.total) })],
      ac,
      ...(geriAl ? { geriAl } : {}),
    },
  };
};

const adisyonuOde: Arac = async (o, p) => {
  const boot = o.boot();
  const t = odemeTuru(boot, p.odeme_turu);
  if ('ajana' in t) return t;
  const b = await adisyonBul(o, p.adisyon);
  if ('ajana' in b) return b;
  if ('bos' in b) return red(`${b.bos.name}'da açık adisyon yok`);
  const order = await o.get<OrderDTO>(`/orders/${b.adisyon.id}`);
  if (!o.koruma.paraHakki()) return red(SOZ_BASINA_TEK);
  const r = await odemeAl(o, order, t.tur, verilenOku(p.verilen));
  o.tazele();
  return odemeSonucu(order, t.tur, r, [], { ajana: 'Adisyon açık', kart: sozluk('asistan.kart.adisyonAcik') });
};

/**
 * Tükendi penceresinin seçenekleri (src/components/SoldOutDialog.tsx): satışta görünen bir ürüne bağlı gruplar; sitenin
 * "hiçbiri" seçeneği (`code: 'none'`, Şurup yok) tükenmez
 */
function tukenebilirSecenekler(boot: BootstrapDTO) {
  const satilan = urunler(boot);
  return boot.optionGroups
    .filter((g) => satilan.some((p) => p.optionGroupIds.includes(g.id)))
    .flatMap((g) => g.items.filter((i) => i.code !== 'none').map((i) => ({ id: i.id, adlar: [i.name, `${g.name} ${i.name}`], ad: i.name, tukendi: !!i.soldOut })));
}

/** Tükendi kartının site satırı (`availabilityNotice`'in durumları, sözlükten) */
function tukendiSiteSatiri(satista: boolean, sonuc: AvailabilityResultDTO, boot: BootstrapDTO): KartMetni | null {
  if (sonuc.site === 'kuyrukta') return sozluk(sonuc.neden === 'site' ? 'asistan.kart.siteYanitsiz' : 'asistan.kart.internetYok');
  if (sonuc.site !== 'guncellendi') return null;
  if (!satista && boot.integrations.anaSube === true) return sozluk('asistan.kart.heryerde');
  if (!satista && boot.integrations.anaSube === false && boot.branchName) return sozluk('asistan.kart.yalnizSube', { sube: boot.branchName });
  return sozluk('asistan.kart.siteGuncellendi');
}

const tukendi: Arac = async (o, p) => {
  const boot = o.boot();
  // Kasadaki Tükenen ürünler penceresi gibi: menü yöneticisi de işaretler (sunucu da ikisinden birini ister)
  if (!o.can('urun.tukendi') && !o.can('menu.yonet')) return red('Bu kişinin tükendi işaretleme yetkisi yok');
  const ad = kisaMetin(p.ad);
  const satista = p.satista === true;
  if (p.satista !== true && p.satista !== false) return red('Tükendi mi satışa açma mı anlaşılmadı');
  const baslik = (isim: string) => sozluk(satista ? 'asistan.kart.satisaAcildi' : 'asistan.kart.tukendi', { ad: isim });
  /** Ad kişinin son sözünde geçmiyorsa (ajan adı kendisi tamamladı) bir dokunuşla sorulur */
  // Aynı adı birden çok çeşit taşıyorsa yalın ad yetmez: "nevresim tükendi" sözü Beyaz'ı seçmiş sayılmaz
  const sozdekiAdlar = (x: Adli & { name?: string }) => [...(x.name !== undefined && x.adlar[0] !== x.name ? [x.adlar[0]!] : x.adlar), ...(x.kodlar ?? [])];
  const izinli = async (x: Adli & { name?: string }) => o.koruma.sozdeGecer(sozdekiAdlar(x)) || o.teyit({ baslik: sozluk(satista ? 'asistan.soru.satisaAc' : 'asistan.soru.tukendi', { ad: x.adlar[0]! }), satirlar: [] });
  const vazgecti = () => red('Yapılmadı (kişi vazgeçti)');
  /** Zaten o durumdaysa geri alınacak bir şey yok: düğme önceki hâlin tersini yapardı */
  const geri = (oncekiSatista: boolean, g: { ne: 'urun' | 'secenek'; id: string; ad: string }): { geriAl?: GeriAl } => (oncekiSatista === satista ? {} : { geriAl: { tur: 'satista', ...g, satista: oncekiSatista } });
  if (p.tur === 'secenek') {
    const r = adaGore(tukenebilirSecenekler(boot), ad);
    if (!r.tek) return aday(r.adaylar.length ? `"${ad}" birden çok seçeneğe uyuyor` : `"${ad}" seçeneği yok`, r.adaylar);
    if (!(await izinli(r.tek))) return vazgecti();
    try {
      await o.post(`/option-items/${r.tek.id}/sold-out`, { soldOut: !satista });
    } catch (e) {
      return red(o.hataMetni(e));
    }
    o.tazele();
    const metin = `${r.tek.ad} ${satista ? 'satışa açıldı' : 'tükendi'}`;
    return { ajana: { tamam: true, durum: metin }, kart: { ton: 'ok', baslik: baslik(r.tek.ad), satirlar: [], ...geri(!r.tek.tukendi, { ne: 'secenek', id: r.tek.id, ad: r.tek.ad }) } };
  }
  const r = adaGore(urunler(boot), ad);
  if (!r.tek) return aday(r.adaylar.length ? `"${ad}" birden çok ürüne uyuyor` : `"${ad}" menüde yok`, r.adaylar);
  if (!(await izinli(r.tek))) return vazgecti();
  let bildirim: ReturnType<typeof availabilityNotice>;
  let site: KartMetni | null;
  try {
    // Kasadaki Tükendi penceresinin yolu ve bildirimi (site ve şube notu dahil); ajana bildirimin metni
    const sonuc = await o.post<AvailabilityResultDTO>(`/sync/products/${r.tek.id}/availability`, { active: satista });
    bildirim = availabilityNotice(r.tek.adlar[0]!, satista, sonuc, { anaSube: boot.integrations.anaSube, subeAdi: boot.branchName });
    site = tukendiSiteSatiri(satista, sonuc, boot);
  } catch (e) {
    return red(o.hataMetni(e));
  }
  o.tazele();
  return { ajana: { tamam: true, durum: bildirim.text }, kart: { ton: bildirim.tone === 'ok' ? 'ok' : 'bekliyor', baslik: baslik(r.tek.adlar[0]!), satirlar: site ? [site] : [], ...geri(r.tek.active, { ne: 'urun', id: r.tek.id, ad: r.tek.adlar[0]! }) } };
};

/**
 * Kartın "Geri al"ı: eklenen kalemler silinir (kasadaki "az önce eklenen kalem" yolu: onaysız) ya da Tükendi çevrilir.
 * Sunucu onay isterse (bar hazırlamaya başladı) PIN sorulmaz: iptal ekrandan yapılır. Ajan çağıramaz, yalnız düğme
 */
export async function geriAlCalistir(o: AsistanOrtami, g: GeriAl): Promise<SonucKarti> {
  try {
    if (g.tur === 'ekleme') return await eklemeyiGeriAl(o, g);
    if (g.ne === 'secenek') await o.post(`/option-items/${g.id}/sold-out`, { soldOut: !g.satista });
    else await o.post(`/sync/products/${g.id}/availability`, { active: g.satista });
    return { ton: 'bilgi', baslik: sozluk(g.satista ? 'asistan.kart.satisaAcildi' : 'asistan.kart.tukendi', { ad: g.ad }), satirlar: [sozluk('asistan.kart.geriAlindi')] };
  } catch (e) {
    return { ton: 'uyari', baslik: sozluk('asistan.kart.geriAlinamadi'), satirlar: [o.hataKodu(e) === 'approval_required' ? sozluk('asistan.kart.ekrandanIptal') : ham(o.hataMetni(e))] };
  } finally {
    o.tazele();
  }
}

/**
 * Eklenen kalemleri birer birer siler. Adedi eklenenden farklı satıra dokunulmaz: mağazada yeniden okutulan ürün aynı satırın
 * adedini artırır, hangi adedin kimin olduğu bilinmez. Bir kalem onay isterse öbürleri yine silinir; başka hatada durulur ve
 * adisyon yeniden okunur (yanıtı kaybolan silme yapılmış olabilir). Yarım kalırsa kart ne silindiğini ve kalanı yazar.
 * Masanın adisyonunu bu ekleme açtıysa ve kalem kalmadıysa adisyon kapanır
 */
async function eklemeyiGeriAl(o: AsistanOrtami, g: Extract<GeriAl, { tur: 'ekleme' }>): Promise<SonucKarti> {
  const ac = { yol: `/adisyon/${g.adisyonId}`, tur: 'adisyon' as const };
  const oku = () => o.get<OrderDTO>(`/orders/${g.adisyonId}`);
  const satiri = (order: OrderDTO, k: { id: string }) => order.items.find((i) => i.id === k.id);
  let neden: KartMetni | null = null;
  let son = await oku();
  const silindi = new Set(g.kalemler.filter((k) => satiri(son, k)?.voided).map((k) => k.id));
  for (const k of g.kalemler) {
    if (silindi.has(k.id)) continue;
    if (satiri(son, k)?.qty !== k.adet) {
      neden ??= sozluk('asistan.kart.sonradanDegisti');
      continue;
    }
    try {
      // Adet yazılır: okuma ile silme arasında satır arttıysa yalnız eklenen adet silinir
      son = await o.post<OrderDTO>(`/orders/${g.adisyonId}/items/${k.id}/void`, { qty: k.adet, reason: 'Asistanın eklemesi geri alındı' });
      silindi.add(k.id);
    } catch (e) {
      if (o.hataKodu(e) === 'approval_required') {
        neden ??= sozluk('asistan.kart.ekrandanIptal');
        continue;
      }
      neden = ham(o.hataMetni(e));
      son = await oku().catch(() => son);
      if (satiri(son, k)?.voided) silindi.add(k.id);
      break;
    }
  }
  const silinen = g.kalemler.filter((k) => silindi.has(k.id));
  const kalan = g.kalemler.filter((k) => !silindi.has(k.id));
  if (kalan.length) {
    const liste = (l: { ad: string }[]) => ({ liste: l.map((k) => k.ad).join(', ') });
    return {
      ton: 'uyari',
      adisyon: g.adisyon,
      baslik: sozluk(silinen.length ? 'asistan.kart.eklemeYarimGeriAlindi' : 'asistan.kart.eklemeGeriAlinamadi'),
      satirlar: [...(silinen.length ? [sozluk('asistan.kart.silinen', liste(silinen)), sozluk('asistan.kart.duran', liste(kalan))] : []), ...(neden ? [neden] : [])],
      ac,
    };
  }
  const bosKaldi = !son.items.some((i) => !i.voided);
  // Bu cihazın sepetinde o adisyonun bekleyen kalemi varsa ya da sırada asistanın işi varsa (aynı masaya ikinci ekleme)
  // adisyon açık kalır
  const kapandi = bosKaldi && g.actik && !o.bekleyenKalem(g.adisyonId) && !o.isSirada() && (await bosuKapat(o, g.adisyonId));
  const bosAcik = bosKaldi && !kapandi && son.status === 'acik';
  return {
    ton: 'bilgi',
    adisyon: g.adisyon,
    baslik: sozluk('asistan.kart.eklemeGeriAlindi'),
    satirlar: kapandi ? [sozluk('asistan.kart.bosKapandi')] : bosAcik ? [sozluk('asistan.kart.bosAcik')] : [],
    ...(kapandi ? {} : { ac }),
  };
}

/** Aracı başlatan kişinin oturumu kapandı (kilit, çıkış): araçtan kalan hiçbir yazma isteği gitmez */
class OturumDegisti extends Error {}

/** Ortamı aracı başlatan oturuma bağlar: onay ya da PIN beklerken kişi değiştiyse iş onun yetkisiyle sürmez */
export function oturumaBagla(o: AsistanOrtami, gecerli: () => boolean): AsistanOrtami {
  return {
    ...o,
    post: (yol, govde) => (gecerli() ? o.post(yol, govde) : Promise.reject(new OturumDegisti('Kasadaki kişi değişti; iş yapılmadı'))),
    hataMetni: (e) => (e instanceof OturumDegisti ? e.message : o.hataMetni(e)),
    hataKodu: (e) => (e instanceof OturumDegisti ? 'oturum_degisti' : o.hataKodu(e)),
    // İstek hiç gitmedi: reddedilmiş sayılır, sonucu belirsiz değildir
    hataDurumu: (e) => (e instanceof OturumDegisti ? 409 : o.hataDurumu(e)),
  };
}

// ─── Mağaza işleri (K5): stok sorusu ve etiket ───────────────────────────────

/** Kafede yok; mağazada ilgili özellik (stok, etiket) açılmamış olabilir */
const ekKapali = (boot: BootstrapDTO): AracCalismasi => red(ekAcik('magazaUrun', boot.profil) ? 'Bu özellik bu mağazada açılmamış' : 'Bu iş yalnız mağaza şubesinde var; bu şubede kapalı');
/** Kartta en çok stok satırı */
const KARTTA_STOK = 8;

/**
 * Stok adedi satış ekranının "Ürün bul"undan okunur: sunucu kör sayımda, ayar kapalıyken ve stoğu tutulmayan üründe adedi
 * göndermez, asistan da söylemez. Yerlere dağılım yalnız stoğu yönetenin kartında
 */
const stokSor: Arac = async (o, p) => {
  const boot = o.boot();
  if (!ekAcik('magazaStok', boot.profil)) return ekKapali(boot);
  const sorgu = kisaMetin(p.urun);
  if (!sorgu) return red('Ürün söylenmedi');
  const r = await o.get<{ products: ProductDTO[]; more: boolean; similarFrom: number; stock?: Record<string, number> }>(`/urunler/ara?limit=20&q=${encodeURIComponent(sorgu.replace(/·/g, ' ').replace(/\s+/g, ' '))}`);
  const bulunan = new Set(r.products.map((x) => x.id));
  // Sunucunun sırası: kesin sonuçlar önce
  const sira = new Map(r.products.map((x, i) => [x.id, i]));
  const liste = urunler(boot)
    .filter((x) => bulunan.has(x.id))
    .sort((a, b) => sira.get(a.id)! - sira.get(b.id)!);
  if (!liste.length) return red(`"${sorgu}" ürünlerde yok`);
  const adet = (id: string) => (r.stock && Object.hasOwn(r.stock, id) ? r.stock[id]! : null);
  // Yazım yanlışına ya da eş anlamlıya bakılarak bulunan benzer ürün sorulan ürün sayılmaz: ancak aday olur
  const uyan = liste.filter((x) => sira.get(x.id)! < r.similarFrom);
  const tek = uyan.length === 1 && !r.more ? uyan[0]! : adaGore(uyan, sorgu).tek;
  if (!tek) {
    const satirlar = liste.slice(0, KARTTA_STOK).map((x) => {
      const n = adet(x.id);
      return n === null ? sozluk('asistan.kart.stokSatiriYok', { ad: x.adlar[0]! }) : sozluk('asistan.kart.stokSatiri', { ad: x.adlar[0]!, n });
    });
    return {
      ajana: { tamam: true, ekranda: true, urunler: liste.slice(0, 6).map((x) => x.adlar[0]!), not: `${uyan.length ? 'Birden çok ürün uyuyor' : 'Tam bu adla ürün yok, benzerleri bulundu'}; adetleri ekrandaki kartta. Ekranda olduğunu söyle; biri soruluyorsa adıyla yeniden çağır` },
      kart: { ton: 'bilgi', baslik: sozluk('asistan.kart.stokListesi', { sorgu }), satirlar: [...satirlar, ...(r.more ? [sozluk('asistan.kart.dahaUrunVar')] : liste.length > KARTTA_STOK ? [sozluk('asistan.kart.dahaUrun', { n: liste.length - KARTTA_STOK })] : [])] },
    };
  }
  const ad = tek.adlar[0]!;
  const n = adet(tek.id);
  const yer = tek.shelf ? { yer: tek.shelf } : {};
  const yerSatiri = tek.shelf ? [sozluk('asistan.kart.stokYeri', { yer: tek.shelf })] : [];
  if (n === null)
    return {
      ajana: { tamam: true, urun: ad, stok: null, ...yer, not: 'Adet şu an gösterilmiyor: sayım sürüyor, adet gösterme ayarı kapalı ya da bu ürünün stoğu tutulmuyor. Adet söyleme' },
      kart: { ton: 'bilgi', baslik: sozluk('asistan.kart.stokYok', { ad }), satirlar: yerSatiri },
    };
  const yonetir = o.can('stok.yonet');
  let dagilim: StokHareketleriDTO['dagilim'];
  let dagilimHatasi: KartMetni | null = null;
  if (yonetir) {
    try {
      dagilim = (await o.get<StokHareketleriDTO>(`/stock/${tek.id}/moves`)).dagilim;
    } catch (e) {
      // Toplam adet doğrudur; yalnız mağaza ve depo ayrımı eksik kalır, nedeniyle yazılır
      dagilimHatasi = sozluk('asistan.kart.stokAyrimYok', { neden: o.hataMetni(e) });
    }
  }
  return {
    ajana: { tamam: true, urun: ad, stok: n, ...yer, ...(n < 0 ? { not: 'Kayıt eksi: gerçek adet belli değil, sayım gerekir' } : {}) },
    kart: {
      ton: 'bilgi',
      baslik: sozluk('asistan.kart.stok', { ad, n }),
      satirlar: [
        ...(dagilim ? [sozluk('asistan.kart.stokMagaza', { n: dagilim.magaza }), ...dagilim.depolar.map((d) => ham(`${d.name}: ${d.qty}`))] : []),
        ...(dagilimHatasi ? [dagilimHatasi] : []),
        ...yerSatiri,
        ...(n < 0 ? [sozluk('asistan.kart.stokEksi')] : []),
      ],
      ...(yonetir ? { ac: { yol: KASA_EKRANLARI.stok, tur: 'stok' as const } } : {}),
    },
  };
};

const ETIKETE_GIT = { yol: KASA_EKRANLARI.etiket, tur: 'etiket' as const };
/** Yinelenen etiket isteğinin korumadaki hedefi (`AsistanKorumasi`; adisyon eklemesinin yolu) */
const ETIKET_HEDEFI = 'etiket';

/** Etiketin gönderilmeme nedeni: ajana söylenecek cümle ve kartın satırı */
type EtiketEngeli = [ajana: string, kart: KartMetni];

/** Yazıcı ya da süren iş baskıya engelse nedeni (Etiket bas ekranının engelleriyle aynı) */
function etiketEngeli({ yazici: y, is }: EtiketEkraniDTO): EtiketEngeli | null {
  if (is?.asama === 'suruyor' || is?.asama === 'bekliyor') return ['Yazıcıda süren bir etiket işi var; önce o bitmeli', sozluk('asistan.kart.etiketNeden.suruyor')];
  if (y.yarim) return ['Yazıcıda yarım etiket kaldı; yazıcı kapatılıp açılmalı', sozluk('asistan.kart.etiketNeden.yarim')];
  if (is?.asama === 'yarida') return ['Önceki etiket işi yarıda kaldı; Etiket bas ekranında tamamlanmalı ya da bitirilmeli', sozluk('asistan.kart.etiketNeden.yarida')];
  if (!y.bagli) return ['Etiket yazıcısı bağlı değil', sozluk('asistan.kart.etiketNeden.bagliDegil')];
  if (y.deneme) return ['Yazıcıda deneme etiketi sürüyor', sozluk('asistan.kart.etiketNeden.deneme')];
  if (!y.dil || !y.dpi) return ['Etiket yazıcısı daha ayarlanmamış; önce deneme etiketi basılmalı', sozluk('asistan.kart.etiketNeden.ayar')];
  return null;
}

/** Asistanın yanıtı gelmeyen son etiket işinin kimliği (görüşmenin korumasıyla yaşar) */
const yanitsizIsler = new WeakMap<AsistanOrtami['koruma'], string>();

/**
 * Yanıtı gelmemiş önceki iş (Etiket bas ekranının ya da asistanın): başladıysa yenisi aynı etiketleri iki kez basabilirdi, bir kez
 * söylenir ve kişi isterse yeniden ister. Kasada yoksa hiç başlamamıştır, yenisine engel değil; sorulamıyorsa gönderilmez
 */
async function oncekiEtiketIsi(o: AsistanOrtami): Promise<EtiketEngeli | null> {
  for (const [id, birak] of [
    [yanitsizEtiketIstegi(), etiketIstegiKabul],
    [yanitsizIsler.get(o.koruma) ?? null, () => yanitsizIsler.delete(o.koruma)],
  ] as const) {
    if (!id) continue;
    try {
      await o.get<EtiketIsiDTO>(`/etiket/is/${id}`);
      birak(id);
      return ['Yanıtı gelmeyen önceki etiketler yazıcıya gitmiş; bu istek gönderilmedi. Kişi yine de isterse yeniden çağır', sozluk('asistan.kart.etiketNeden.oncekiGitti')];
    } catch (e) {
      if (o.hataDurumu(e) !== 404) return ['Önceki etiketlerin gidip gitmediği kasadan öğrenilemedi; kişi yazıcıya bakmalı', sozluk('asistan.kart.etiketBelirsiz')];
    }
  }
  return null;
}

/**
 * Etiket bas ekranının yolu: ürünün fiyatı önizlemeden okunur ve işle birlikte gönderilir, sunucu kendi kaydıyla karşılaştırıp
 * kendi kaydından basar. İndirimdeki üründe etiketin türü sorulmadan basılmaz. Sayısı kişiye gizli ürün ekrandan basılır.
 * Yanıtı gelmeyen iş kimliğiyle sorulur; bir dakika içinde yinelenirse aynı kimlikle gider, iki kez basılmaz
 */
const etiketBas: Arac = async (o, p) => {
  const boot = o.boot();
  if (!ekAcik('magazaEtiket', boot.profil)) return ekKapali(boot);
  if (!o.can('etiket.bas')) return red('Bu kişinin etiket basma yetkisi yok');
  const k = kalemleriOku(p.urunler);
  if ('hata' in k) return red(k.hata);
  const tur = ETIKET_TURLERI.find((x) => x === p.etiket_turu) ?? null;
  const katalog = urunler(boot);
  const kopya = new Map<string, number>();
  for (const x of k.kalemler) {
    const r = adaGore(katalog, x.urun);
    if (!r.tek) return aday(r.adaylar.length ? `"${x.urun}" birden çok ürüne uyuyor` : `"${x.urun}" ürünlerde yok`, r.adaylar);
    kopya.set(r.tek.id, (kopya.get(r.tek.id) ?? 0) + x.adet);
  }
  const adi = (id: string) => katalog.find((x) => x.id === id)!.adlar[0]!;
  const cok = [...kopya].find(([, n]) => n > ADET_EN_COK);
  if (cok) return red(`${adi(cok[0])}: bir seferde en çok ${ADET_EN_COK} etiket; fazlası Etiket bas ekranından`);
  const ekrandan = ([hata, neden]: EtiketEngeli): AracCalismasi => ({ ajana: { tamam: false, hata }, kart: { ton: 'uyari', baslik: sozluk('asistan.kart.etiketGonderilmedi'), satirlar: [neden, ...[...kopya].map(([id, n]) => ham(`${n}× ${adi(id)}`))], ac: ETIKETE_GIT } });
  const onceki = await oncekiEtiketIsi(o);
  if (onceki) return ekrandan(onceki);
  const ekran = await o.get<EtiketEkraniDTO>('/etiket');
  const engel = etiketEngeli(ekran);
  if (engel) return ekrandan(engel);
  const bilgi = new Map((await o.post<EtiketOnizlemeDTO>('/etiket/onizleme', { productIds: [...kopya.keys()] })).etiketler.map((e) => [e.productId, e.urun]));
  const satirlar: { productId: string; kopya: number; fiyat: number; eski: NonNullable<ReturnType<typeof bilgi.get>>['eski'] }[] = [];
  const indirimde: string[] = [];
  for (const [productId, n] of kopya) {
    const u = bilgi.get(productId);
    if (!basilir(u)) return red(`${adi(productId)} satışta değil ya da fiyatı yok; etiketi basılmaz`);
    if (u.sayiGizli) return ekrandan([`${adi(productId)}: raftaki etiketler sayılıp ekranda yazılmalı`, sozluk('asistan.kart.etiketNeden.sayi')]);
    if (tur === 'indirim' && !u.eski) return red(`${adi(productId)} indirimde değil; yalnız ürün etiketi basılır`);
    // Eski fiyatı yalnız son etiketinden bilinen ürün indirimde olmayabilir: toplu "indirim" yanıtı onu kapsamaz (ekranda da)
    if (tur === 'indirim' && !sorulur(u) && kopya.size > 1) return red(`${adi(productId)}: indirimde olduğu kesin değil; kişi istiyorsa onu tek başına iste`);
    if (sorulur(u)) indirimde.push(adi(productId));
    satirlar.push({ productId, kopya: n, fiyat: u.fiyat, eski: tur === 'indirim' ? u.eski : null });
  }
  if (!tur && indirimde.length) return red(`${indirimde.join(', ')} indirimde: ürün etiketi mi, indirim etiketi mi, kişiye sor; yanıtı etiket_turu ile gönder`, { eksik: 'etiket_turu' });
  const toplam = satirlar.reduce((x, s) => x + s.kopya, 0);
  const yazilan = satirlar.map((s) => sozluk(s.eski ? 'asistan.kart.etiketIndirimSatiri' : 'asistan.kart.etiketSatiri', { n: s.kopya, ad: adi(s.productId), fiyat: tl(s.fiyat) }));
  const govde = { ruloSurumu: ekran.ayar.surum, satirlar };
  const imza = JSON.stringify(govde);
  const belirsiz = o.koruma.belirsizEkleme(ETIKET_HEDEFI, imza, ETIKET_HEDEFI);
  const tekrar = !belirsiz?.kimlik && (!!belirsiz || o.koruma.eklemeTekrari(ETIKET_HEDEFI, imza));
  const soru: IsSorusu = { baslik: sozluk(tekrar ? 'asistan.soru.etiketTekrar' : 'asistan.soru.etiket', { n: toplam }), satirlar: yazilan, ...(tekrar ? { onayla: 'asistan.soru.etiketOnayla' as const } : {}) };
  if (!(await (tekrar ? o.teyit(soru) : o.geriSayim(soru)))) return { ajana: { tamam: false, hata: 'Gönderilmedi (kişi durdurdu)' }, kart: { ton: 'uyari', baslik: sozluk('asistan.kart.etiketGonderilmedi'), satirlar: yazilan } };
  const kimlik = belirsiz?.kimlik ?? o.istekKimligi();
  try {
    await o.post<EtiketIsiDTO>('/etiket/is', { id: kimlik, ...govde });
  } catch (e) {
    const durum = o.hataDurumu(e) ?? 500;
    // Kasanın gerekçesi yalnız kartta: içinde stoktan gelen sayı olabilir
    if (durum >= 400 && durum < 500) return ekrandan(['Kasa etiketleri kabul etmedi; nedeni ekrandaki kartta', ham(o.hataMetni(e))]);
    o.koruma.eklemeBelirsiz(ETIKET_HEDEFI, imza, { adisyonId: ETIKET_HEDEFI, kimlik });
    // Yanıt kayboldu: iş başladıysa kimliğiyle bulunur
    const basladi = await o.get<EtiketIsiDTO>(`/etiket/is/${kimlik}`).then(
      () => true,
      () => false,
    );
    if (!basladi) {
      yanitsizIsler.set(o.koruma, kimlik);
      return {
        ajana: { tamam: false, belirsiz: true, hata: 'Kasadan yanıt gelmedi; etiketler yazıcıya gitmiş olabilir. Kişiye yazıcıya bakmasını söyle, kendiliğinden yeniden çağırma' },
        kart: { ton: 'bekliyor', baslik: sozluk('asistan.kart.etiketBelirsiz'), satirlar: yazilan, ac: ETIKETE_GIT },
      };
    }
  }
  yanitsizIsler.delete(o.koruma);
  o.koruma.eklendi(ETIKET_HEDEFI, imza);
  return {
    ajana: { tamam: true, etiket: toplam, urunler: satirlar.map((s) => `${s.kopya}× ${adi(s.productId)}`), durum: 'yazıcıya gönderildi' },
    kart: { ton: 'ok', baslik: sozluk('asistan.kart.etiketGonderildi', { n: toplam }), satirlar: yazilan, ac: ETIKETE_GIT },
  };
};

const rafEtiketleri: Arac = async (o) => {
  if (!ekAcik('magazaEtiket', o.boot().profil)) return ekKapali(o.boot());
  if (!o.can('etiket.bas')) return red('Bu kişinin etiket basma yetkisi yok');
  const s = await o.get<RafSayilariDTO>('/etiket/raf');
  const is = s.degisen + s.biten;
  return {
    ajana: { tamam: true, fiyatiDegisen: s.degisen, indirimiBiten: s.biten, raftaIndirimEtiketi: s.rafta, ...(is ? { not: 'Listeler Etiket bas ekranında; karttaki düğme açar' } : { durum: 'yenilenecek etiket yok' }) },
    kart: {
      ton: 'bilgi',
      baslik: sozluk(is ? 'asistan.kart.raf' : 'asistan.kart.rafTamam'),
      satirlar: [
        ...(s.degisen ? [sozluk('asistan.kart.rafDegisen', { n: s.degisen })] : []),
        ...(s.biten ? [sozluk('asistan.kart.rafBiten', { n: s.biten })] : []),
        ...(s.rafta ? [sozluk('asistan.kart.rafIndirimli', { n: s.rafta })] : []),
      ],
      ac: ETIKETE_GIT,
    },
  };
};

/** Yalnız mağazada olan ekranlar: eki kapalı şubede ve yetkisi olmayana açılmaz */
const MAGAZA_EKRANLARI: Partial<Record<KasaEkrani, { ek: ProfilEkAnahtari; yetki: Permission }>> = { etiket: { ek: 'magazaEtiket', yetki: 'etiket.bas' }, stok: { ek: 'magazaStok', yetki: 'stok.yonet' } };

const ekranAc: Arac = async (o, p) => {
  const e = typeof p.ekran === 'string' && Object.hasOwn(KASA_EKRANLARI, p.ekran) ? (p.ekran as KasaEkrani) : null;
  if (!e) return red(`Bu ekran açılamaz; açılabilenler: ${Object.keys(KASA_EKRANLARI).join(', ')}`);
  const kosul = MAGAZA_EKRANLARI[e];
  if (kosul && !ekAcik(kosul.ek, o.boot().profil)) return ekKapali(o.boot());
  if (kosul && !o.can(kosul.yetki)) return red('Bu kişinin bu ekrana yetkisi yok');
  o.ac(KASA_EKRANLARI[e]);
  return { ajana: { tamam: true, durum: 'ekran açıldı' } };
};

export const KASA_ARAC_ISLEVLERI: Record<string, Arac> = {
  kasa_urun_ara: urunAra,
  kasa_acik_adisyonlar: acikListesi,
  kasa_adisyon_detay: adisyonDetay,
  kasa_odeme_turleri: odemeTurleri,
  kasa_gun_ozeti: gunOzeti,
  kasa_satis_yap: satisYap,
  kasa_adisyona_ekle: adisyonaEkle,
  kasa_adisyonu_ode: adisyonuOde,
  kasa_tukendi: tukendi,
  kasa_stok_sor: stokSor,
  kasa_etiket_bas: etiketBas,
  kasa_raf_etiketleri: rafEtiketleri,
  kasa_ekran_ac: ekranAc,
};

/** Aracı çalıştırır; bilinmeyen araç ya da beklenmeyen hata ajana hata olarak döner (görüşme sürer) */
export async function aracCalistir(o: AsistanOrtami, ad: string, p: Record<string, unknown>): Promise<AracCalismasi> {
  const f = Object.hasOwn(KASA_ARAC_ISLEVLERI, ad) ? KASA_ARAC_ISLEVLERI[ad]! : null;
  if (!f) return red('Bu araç kasada yok');
  try {
    return await f(o, p && typeof p === 'object' ? p : {});
  } catch (e) {
    return red(o.hataMetni(e));
  }
}

/** Satış, ekleme ya da ödeme sürerken gelen ikinci işlemin ajana yanıtı (yapılmadı) */
export const ISLEM_BEKLIYOR =
  'Kasada başka bir satış, ödeme ya da etiket işi sürüyor (onay bekliyor olabilir); bu istek yapılmadı. Kişiden ekrana bakmasını iste; aynı işlemi kendiliğinden yeniden çağırma';

/**
 * Araçların sırası: hepsi sırayla çalışır (onay penceresi tek, iki ödeme aynı anda gitmez). Satış, ekleme, ödeme ve
 * etiket (`TEK_ISLEM_ARACLARI`) biri çalışırken ya da sıradayken gelirse sıraya girmez, hemen `ISLEM_BEKLIYOR` döner: kişi onay
 * penceresinde yavaş kalırken ajan aynı satışı yeniden isterse ikinci satış açılmaz. `calistir` atarsa ajana hata döner,
 * sıra sürer
 */
export function aracKuyrugu() {
  let zincir: Promise<unknown> = Promise.resolve();
  let tekIslem = 0;
  return {
    /** Sırada ya da çalışan satış, ekleme ve ödeme sayısı */
    bekleyen: () => tekIslem,
    ekle(ad: string, calistir: () => Promise<AracCalismasi>, hataMetni: (e: unknown) => string): { reddedildi: boolean; sonuc: Promise<AracCalismasi> } {
      const tek = TEK_ISLEM_ARACLARI.includes(ad);
      if (tek && tekIslem > 0) return { reddedildi: true, sonuc: Promise.resolve(red(ISLEM_BEKLIYOR, { bekleyenIslem: true })) };
      if (tek) tekIslem++;
      const sonuc = zincir
        .then(calistir)
        .catch((e: unknown) => red(hataMetni(e)))
        .finally(() => {
          if (tek) tekIslem--;
        });
      zincir = sonuc;
      return { reddedildi: false, sonuc };
    },
  };
}
export type AracKuyrugu = ReturnType<typeof aracKuyrugu>;

// ─── Görüşme (src/components/KasaAsistani.tsx) ───────────────────────────────

/**
 * Görüşmenin kuşağı: her `baslat` ve her bitiş (düğme, kilit, çıkış, boşta, bağlantının kapanması) yeni kuşak açar.
 * Önceki kuşağın bekleyen işi (bağlanırken istenen adres; düğmeyle, kilitte, çıkışta ya da bağlantı kapanınca süren araç)
 * sonuçlanınca yeni görüşmeye dokunmaz. Boşta bitiş araç sürerken olmaz: o görüşmenin aracı çalışırken ya da sıradayken
 * boşta sayacı yeniden kurulur (src/components/KasaAsistani.tsx). Oturumun kuşağı da aynı sayaçtır (yalnız kilit ve
 * çıkış yeniler; `aracCagrisi`'nin kartı)
 */
export function gorusmeKusagi() {
  let n = 0;
  return { yeni: () => ++n, gecerli: (k: number) => k === n, simdi: () => n };
}
export type GorusmeKusagi = ReturnType<typeof gorusmeKusagi>;

/**
 * Görüşmenin imzalı adresini alır. Beklerken görüşme bitirildiyse ya da yenisi başladıysa `eski`: soket açılmaz, hata da
 * gösterilmez (bitmiş görüşmenin sonucu)
 */
export async function oturumuAl<T>(kusak: GorusmeKusagi, benim: number, al: () => Promise<T>): Promise<{ oturum: T } | { hata: unknown } | 'eski'> {
  try {
    const oturum = await al();
    return kusak.gecerli(benim) ? { oturum } : 'eski';
  } catch (e) {
    return kusak.gecerli(benim) ? { hata: e } : 'eski';
  }
}

/**
 * ElevenLabs'in geçersiz kılma reddi: görüşme başında izni açılmamış alan (`error` olayı, `error_type: override_error`;
 * bağlantı 1008 ile kapanır). Kasanın istemi reddedildiyse kurulum betiği bu sürümle çalıştırılmamıştır
 */
export function gecersizKilmaReddi(ham: string): boolean {
  try {
    const m = JSON.parse(ham) as { type?: unknown; error_event?: { error_type?: unknown } } | null;
    return m?.type === 'error' && m.error_event?.error_type === 'override_error';
  } catch {
    return false;
  }
}

/**
 * Soket kapanınca gösterilen neden: ElevenLabs görüşmeyi kabul ettiyse (`conversation_initiation_metadata` geldi) yok,
 * görüşme bitti. Hiç açılmadıysa bağlantı. Açılıp kabul gelmeden kapandıysa: geçersiz kılma reddiyse (`error` olayı ya da
 * kapanışın nedeninde "override") ajan bu sürümün ayarlarıyla kurulmamış: sahibi Uzaktan'daki Asistan kartından günceller; başka bir nedense
 * (kota, ElevenLabs'in hatası, kopan ağ) kurulum söylenmez, yeniden denenir
 */
export function kapanisNedeni(k: { acildi: boolean; basladi: boolean; reddedildi: boolean; neden?: string }): DilAnahtari | null {
  if (k.basladi) return null;
  if (!k.acildi) return 'asistan.koptu';
  return k.reddedildi || /override/i.test(k.neden ?? '') ? 'asistan.kurulumYenile' : 'asistan.baslamadi';
}

/** Yeni soketten önce eskisi kapanır; kapanış olayı yeni görüşmeyi bitirmesin diye önce susturulur */
export function soketiKapat(s: { onclose: unknown; close: () => void } | null) {
  if (!s) return;
  s.onclose = null;
  s.close();
}

/** Görüşme bittikten sonra sırası gelen aracın sonucu: hiç çalışmadı (kimseye gitmez; kayıt için) */
export const GORUSME_BITTI = 'Görüşme bitti; bu istek yapılmadı';

/**
 * Ajanın araç çağrısı: sıraya konur (`aracKuyrugu`). Sırası gelince görüşme (kuşak) bittiyse araç HİÇ çalışmaz: kişi
 * "Görüşmeyi bitir"e basınca, kilitte, çıkışta ya da bağlantı kapanınca sıradaki satış ya da ödeme kendiliğinden yapılmaz
 * (boşta kalma araç çalışırken ya da sıradayken görüşmeyi bitirmez). Sonuç ajana yalnız görüşme hâlâ geçerliyse gider
 * (yeni görüşmenin soketine düşmez). Kart ise işin kanıtıdır: görüşme araç çalışırken bittiyse de (düğme, bağlantının
 * kapanması; ekrandaki kişi aynı) eklenir, yoksa kişi onayladığı satışın yapılmadığını sanıp yineler. Yalnız oturum
 * kapandıysa (`oturum`: kilit, çıkış) düşer: sonraki kasiyerin listesine girmez
 */
export function aracCagrisi(
  g: { kuyruk: AracKuyrugu; kusak: GorusmeKusagi; benim: number; oturum: { kusak: GorusmeKusagi; benim: number } },
  olay: { ad: string; cagriId: string },
  calistir: () => Promise<AracCalismasi>,
  cikis: { calisiyor: (fark: 1 | -1) => void; kart: (k: SonucKarti) => void; gonder: (cagriId: string, ajana: Record<string, unknown>) => void; hataMetni: (e: unknown) => string },
): Promise<void> {
  if (!g.kusak.gecerli(g.benim)) return Promise.resolve();
  const is = g.kuyruk.ekle(olay.ad, () => (g.kusak.gecerli(g.benim) ? calistir() : Promise.resolve(red(GORUSME_BITTI))), cikis.hataMetni);
  if (!is.reddedildi) cikis.calisiyor(1);
  return is.sonuc.then((r) => {
    const gorusme = g.kusak.gecerli(g.benim);
    // Görüşme bittiyse sayaç bitişte sıfırlandı (yeni görüşmenin aracı sayılıyor olabilir)
    if (gorusme && !is.reddedildi) cikis.calisiyor(-1);
    if (r.kart && g.oturum.kusak.gecerli(g.oturum.benim)) cikis.kart(r.kart);
    if (gorusme) cikis.gonder(olay.cagriId, r.ajana);
  });
}
