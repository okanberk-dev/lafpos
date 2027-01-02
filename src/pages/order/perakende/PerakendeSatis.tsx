import { useQueryClient } from '@tanstack/react-query';
import { ArrowLeft, ArrowRightLeft, Ban, CircleDollarSign, CirclePause, Gift, Minus, MonitorSmartphone, MonitorUp, MoreHorizontal, Percent, Plus, Printer, RefreshCw, RotateCcw, ScanBarcode, Tag, Trash2, Undo2, UserRound, Wallet } from 'lucide-react';
import { type RefObject, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useLocation, useNavigate, useParams } from 'react-router';
import { cevir } from '@shared/dil';
import { tl } from '@shared/money';
import { degisimdenGecen } from '@shared/degisim';
import { lineGross } from '@shared/order-calc';
import { fisKoduCoz } from '@shared/fis-kodu';
import { hediyeFisiOlur } from '@shared/hediye-fisi';
import type { ClosedOrderDetailDTO } from '@shared/history';
import { fiyatsizSatir } from '@shared/fiyatsiz-satir';
import { fisDili } from '@shared/profil';
import { fmtTime } from '@shared/time';
import { bulunmaEki } from '@shared/panel-fiyat';
import type { BekleyenSatisDTO, GeriCagirmaDTO, MagazaStokUyarisiDTO, OrderDTO, OrderItemDTO, ProductDTO } from '@shared/types';
import { niteliklerOzeti, satisBirimiAdi } from '@shared/urun-alanlari';
import { Button, buttonClass, IconButton } from '@/components/ui/Button';
import { SearchInput } from '@/components/ui/Field';
import { Modal } from '@/components/ui/Modal';
import { Badge, type BadgeTone, EmptyState, ErrorState, Notice, PageLoading } from '@/components/ui/misc';
import { ApiError, errorMessage, get, post } from '@/lib/api';
import { withApproval } from '@/lib/approval';
import type { OnayEki } from '@/lib/approvalStore';
import { useCan } from '@/lib/auth';
import { useBoot, useProducts } from '@/lib/boot';
import { newBatchId } from '@/lib/cart';
import { cn } from '@/lib/cn';
import { ekrandakiSatisiUnut, ekrandakiSatisiYaz, openCounterSale } from '@/lib/counter';
import { type DegisimTaslagi, degisimTaslaginiSil, useDegisimTaslagi } from '@/lib/degisim-taslagi';
import { useDilDegeri, useT } from '@/lib/dil';
import { yazmaHatasi } from '@/lib/ekran-hatasi';
import { sendDisplay, useCustomerDisplay, useDisplayCode } from '@/lib/display';
import { useMediaQuery } from '@/lib/hooks';
import { menuyuYenile } from '@/lib/menuYenile';
import { hazirAd } from '@/lib/kafe-dil';
import { degisimden, degisimSecimDurumu, iadeDurumu, useSetNavOrigin } from '@/lib/nav';
import { type Okutma } from '@/lib/okuyucu/algilayici';
import { useOkuyucu } from '@/lib/okuyucu/useOkuyucu';
import { uyar } from '@/lib/okuyucu/uyari-sesi';
import { hediyeFisiBas } from '@/lib/hediye-fisi';
import { BillReceipt, printNow, satisGunuIsareti } from '@/lib/print';
import { useEk } from '@/lib/profilKapisi';
import { REMOTE } from '@/lib/remote';
import { newRequestId, newUuid } from '@/lib/requestId';
import { joinMeta } from '@/lib/text';
import { toast } from '@/lib/toast';
import { CustomerModal } from '../CustomerModal';
import { PaymentModal } from '../PaymentModal';
import { OrderDiscountModal, ReasonModal } from '../TableOps';
import { useOrder } from '../useOrder';
import { BekleyenGirisi, BEKLEYENLER_KEY, BekleyenSatislar, BekletPenceresi, ekliListe, useBekleyenSatislar } from './BekleyenSatislar';
import { AramaSonucSatiri, UrunFiyati } from './AramaSonucu';
import { DegisimPenceresi, DegisimSeridi, farkEtiketi } from './Degisim';
import { DepodanPenceresi, type DepoSecimi, type DepoSorusu } from './DepodanPenceresi';
import { FiyatPenceresi, type FiyatSorusu } from './FiyatPenceresi';
import { fiyatIster, Vazgecilenler } from './fiyatSorusu';
import { GrupPenceresi, type GrupSecimi } from './GrupPenceresi';
import { MusteriEkraniPenceresi } from './MusteriEkraniPenceresi';
import { adetOku, aramaBolumleri, bekletmeEngeli, birlesecekSatir, EKLE_EN_COK, enterUrunu, type Eslesen, gorunenSatirlar, SATIR_EN_COK, satirTutari, secilebilirEslesenler, urunAdedi } from './satir';
import { SatirPenceresi, type SatirKipi } from './SatirPenceresi';
import { baglantiHatasi, yanitGelenedek } from './yineleme';

/**
 * Mağaza kasasının satış ekranı (KP-15a; docs/09-KENYA-PERAKENDE.md §4 KP-15). Profil `perakende` iken `/adisyon/:id`
 * bunu çizer (OrderPage), kafe kasası bugünkü adisyon ekranında kalır. Ürün karosu yok: barkod okutulur ya da ürün
 * sunucuda aranır (GET /api/urunler/ara), satır eklenir.
 *
 * - Okuyucu katmanı (src/lib/okuyucu) yalnız burada ve satış açıkken kurulur. Okutulan kod odaktaki kutuya düşmez;
 *   GET /api/urunler/barkod ürünü verir, aynı ürünün uygun satırı varsa adedi artar (POST …/items/:itemId/adet), yoksa
 *   yeni satır (POST …/items). 404: kısa uyarı, ses ve titreşim, kod aramada açılabilir. 409: eşleşenlerden seçim.
 * - Art arda okutmalar sırayla işlenir (kuyruk): her adım sunucunun son yanıtından karar verir, biri kaybolmaz, biri iki
 *   kez eklenmez. Açık pencere varken (ödeme, indirim, onay) ürün eklenmez; ödeme sonucunda (satış kapandı) okutma yeni
 *   satışı açar ve ürünü ona ekler. Yeni satışa geçerken okutulanlar `devir`de birikir (bellekte; adres durumunda değil:
 *   sayfa yenilenince ya da Geri'yle dönülünce yeniden eklenmez) ve yeni satış açılınca sırayla eklenir; okuyucu geçiş
 *   boyunca açık kalır.
 * - Fiyatı girilmemiş ürün (T04): sunucu fiyatsız satmaz (409 `fiyat_yok`), ekran fiyatını sorar (FiyatPenceresi) ve ürünü o
 *   fiyatla, yetkisi olmayan kasiyerde yetkili onayıyla ekler. Kuyruk o ürün sonuçlanana dek bekler: pencere ve onayı açıkken
 *   okutulanlar sıraya girer, pencere kapanınca okutuldukları sırayla eklenir. Vazgeçince ürün eklenmez, satış öbür ürünlerle
 *   sürer; aynı ürünün o âna dek okutulanları yeniden sorulmaz (Vazgecilenler). Aynı satışta yeniden okutulan ürün yazılan
 *   fiyatla satırına eklenir.
 * - Mağaza stoğu (iç deposu olan mağaza; server/services/kasa-transfer.ts): eklenen ya da adedi artan ürün Mağaza'da yetmiyorsa
 *   kuyruk ürünü ekledikten sonra sorar: depoda da yoksa "Stokta yok" uyarısı, varsa "Oradan transfer edilsin mi?" penceresi
 *   (DepodanPenceresi; stok yetkisi olmayanda yetkili PIN'i). Hayır denen ürün bu satışta yeniden sorulmaz, uyarının "Depodan
 *   aktar"ı pencereyi açar. Satış hiçbirinde durmaz. Stoğu ya da deposu olmayan kasada uyarı yok, kafe kasasında istek de yok.
 * - Adet: + ve − ya da yazarak. Azaltmak ve sıfıra inmek kalemin iptalidir (var olan yetki ve onay, denetim kaydı).
 *   Metre ve kilo tam adetle satılır (birimi satırda yazar); kesirli miktar KP-15a'nın dışında.
 * - Okutma, adet ve azaltma istek kimliği taşır (KS05; `kimlikli`): yanıtı yolda kaybolan istek yanıt gelene dek aynı
 *   kimlikle yinelenir, sunucu ilk isteği yazdıysa ikinci kez yazmaz. Kuyrukta ya da yolda istek varken Ödeme (ve sıfır
 *   tutarlı Kapat) kapalı: kaybolan yanıt satışı değiştirmiş olabilir; kuyruk boşalınca açılır.
 * - İndirim, ödeme ve fiş var olan pencerelerle; toplamları yalnız sunucu hesaplar. Ödemeden sonra ekran boş yeni satıştır.
 * - İşlemler › İade (KP-17; `iade` özelliği ve `iade.yap`): önceki günlerin fişinden iade kendi ekranında (IadePage). Satışın
 *   kimliği adres durumunda gider, İade "Satışa dön" ile bu satışa döner; açık satış sunucuda durur, kaybolmaz.
 * - İşlemler › Değişim (docs/kenya/iade-tasarim.md §9): getirilen ürün İade ekranında seçilir, yeni ürünler burada okutulur;
 *   şerit iadeyi, yeni ürünleri ve farkı gösterir, ana eylem "Değişimi bitir" ikisini tek istekte yazar (Degisim.tsx). Seçim
 *   sekmede satışın kimliğiyle durur (src/lib/degisim-taslagi.ts): ekrandan ayrılınca satışla birlikte bulunur, sıradaki satışa geçmez.
 * - İşlemler › Müşteri seç (KS15; KP-15b): kafenin müşteri penceresi (CustomerModal, mağazada damga kartı ve "adisyon" sözü
 *   yok) satışa müşteri bağlar ya da kaldırır (PATCH /api/orders/:id `customerId`; kapanmış ve bekleyen satışta sunucu 409).
 *   Bağlı müşterinin adı başlığın altında ve fişte (dili Türkçe olmayan mağazanın fişinde ayardan bağımsız; print.tsx).
 * - Satır › Öbür renk ve ebatlar (KS16; KP-15b): ürünün grup kodu varsa satır penceresi aynı grubun satışta görünen ürünlerini
 *   açar (GET /api/urunler/grup; nitelik, stok kodu ve fiyatıyla); seçilen ürün aramadan seçilmiş gibi satışa eklenir. Grupsuz
 *   üründe düğme yok.
 * - İşlemler › Müşteri ekranı (KS17; açık E): bu cihazdaki satışlar müşteri ekranına yansısın mı, hangisine (Kasa, Kasa 2);
 *   kafedeki pencerenin mağaza sözüyle aynısı (MusteriEkraniPenceresi). Ekrandaki satışın adı şubenin dilinde; ekranın kendi
 *   metinleri de (CustomerDisplayView, ayarın `dil` alanı). Ekranı yalnız ödeme alan yazar: öğe ona görünür.
 * - İşlemler › Beklet (KP-15b): satış sunucuda açık kalır, "Bekleyen satışlar"a girer, ekran boş yeni satışa geçer. Geri
 *   çağırma satışı bu ekrana alır; ekrandaki satışta ürün varsa aynı işlemde o bekler. İkisinde de geçişte okutulanlar `devir`le
 *   varılan satışa eklenir; tarayıcının geçmişinde satış değişir, yenisi eklenmez (Geri bekletilen satışı açmaz). Bekleyen
 *   satış Siparişler'den ya da adresle açılırsa salt okunur: "Satışa devam et" onu geri çağırır, okutulan ürün uyarıyla düşer.
 *   Ekranın bekliyor gördüğü satışı başka kasa geri çağırırsa (ya da "Satışa devam et" 409 alırsa) ekran salt okunur kalır:
 *   "Bu satış başka kasada sürüyor", ana eylem "Yeni satış"; okutma o satışa gitmez. Geri çağırma istek kimliği taşır:
 *   yanıtı yolda kaybolan istek bir kez yinelenir, yine olmazsa aynı kimlikle elle yinelenir (sunucu ilk sonucu döner).
 * - Yarım kalan satış (bekletilmeden ekrandan ayrılınan, ödemesi yarım kalan) gözden kaybolmaz: "Satış" bu cihazın satışına
 *   döner, öbürleri "Bekleyen satışlar"da "Yarım kaldı" rozetiyle durur ve "Aç" ile açılır.
 * - Ekranda "adisyon" ve "masa" geçmez; metinler sözlükten (`perakende.*`).
 */
export default function PerakendeSatis() {
  const { id = '' } = useParams();
  // Her satış kendi örneği: yeni satışa geçince kuyruk, arama ve pencereler sıfırdan
  return <Satis key={id} id={id} />;
}

/** Kuyruğun işi: okutulan kod ya da ürün; `satirId` verilirse o satırın adedi artar (uygun değilse yeni satır), `adet` kadar */
/** Düğmesiz stok uyarısının süresi: telefonda kart son satırın üstüne gelir, kısa kalır */
const STOK_UYARI_MS = 3000;

type Is = { kod: string } | { urunId: string; satirId?: string; adet?: number } | { depodan: string };
/** Basılan "Ödeme al" satır isteklerini en çok bu kadar bekler */
const ODEME_BEKLER_MS = 5000;
type Pencere = null | 'odeme' | 'indirim' | 'menu' | 'iptal' | 'yenidenac' | 'beklet' | 'bekleyenler' | 'musteri' | 'ekran';
interface Secim {
  kod: string;
  matches: { id: string; name: string }[];
}

/**
 * Başka satışa geçiş: ödeme sonucunda (ya da "Yeni satış"la, bekletince) açılan ya da geri çağrılan satışa aktarılacak
 * okutmalar. Modül düzeyinde bir kerelik bellek: eski satışın ekranı da yeni satışınki de buna yazar; varılan satış
 * (`satisId`) açılınca boşaltılır. Sayfa yenilenince silinir; GECIS_MS içinde satış açılmazsa düşer (içinde okutma varsa
 * kasiyer uyarılır)
 */
interface Gecis {
  kaynakId: string;
  satisId: string | null;
  kodlar: string[];
  an: number;
  dustu: (n: number) => void;
}
let devir: Gecis | null = null;
/** Okutma geçişe mi ait: yeni satış henüz açılmadı, ya da okutma eski (kaynak) ya da yeni satışın ekranında */
const gecisin = (d: Gecis, id: string) => d.satisId === null || d.satisId === id || d.kaynakId === id;
const GECIS_MS = 15_000;
/** Süresi dolan geçiş düşer; içinde okutma varsa kasiyer uyarılır (sessiz kayıp yok). Uyarı çizimden sonra */
const devirAcik = () => {
  if (devir && Date.now() - devir.an > GECIS_MS) {
    const { kodlar, dustu } = devir;
    devir = null;
    if (kodlar.length) setTimeout(() => dustu(kodlar.length), 0);
  }
  return devir;
};

/** Yanıtı alınamayan istek bir kez daha gider. Yalnız istek kimliği taşıyan (sunucunun yinelemeyi tanıdığı) istekler için */
async function yinele<T>(fn: () => Promise<T>): Promise<T> {
  try {
    return await fn();
  } catch (e) {
    if (!baglantiHatasi(e)) throw e;
    await new Promise((r) => setTimeout(r, 800));
    return fn();
  }
}

function Satis({ id }: { id: string }) {
  const t = useT();
  const dil = useDilDegeri();
  const boot = useBoot();
  const can = useCan();
  const iadeVar = useEk('magazaIade') && can('iade.yap');
  const etiketVar = useEk('magazaEtiket') && can('etiket.bas');
  const stokVar = useEk('magazaStok');
  const navigate = useNavigate();
  const konum = useLocation();
  const qc = useQueryClient();
  const urunListesi = useProducts();
  const wide = useMediaQuery('(min-width: 768px)');
  const { order, isLoading, isError, error, refetch, isFetching, act, setOrder } = useOrder(id);
  const [pencere, setPencere] = useState<Pencere>(null);
  const [satir, setSatir] = useState<{ id: string; kip: SatirKipi; adet?: number } | null>(null);
  const [secim, setSecim] = useState<Secim | null>(null);
  /** Açık "öbür renk ve ebatlar" penceresi (KS16): satırdaki ürünün grubu */
  const [grup, setGrup] = useState<GrupSecimi | null>(null);
  const [ara, setAra] = useState('');
  const [sonuc, setSonuc] = useState<{ q: string; products: ProductDTO[]; more: boolean; similarFrom?: number; stock?: Record<string, number>; hata?: boolean } | null>(null);
  const [secili, setSecili] = useState(0);
  const [bekleyen, setBekleyen] = useState(0);
  const [sonEklenen, setSonEklenen] = useState<string | null>(null);
  const [mesgul, setMesgul] = useState(false);
  /** Yanıtı beklenen kimlikli satır istekleri (okutma, adet, azaltma; `kimlikli`) */
  const [yolda, setYolda] = useState(0);
  const canli = useRef(true);
  useEffect(() => {
    canli.current = true;
    return () => {
      canli.current = false;
    };
  }, []);
  const aramaRef = useRef<HTMLInputElement>(null);
  const satirlarRef = useRef<HTMLDivElement>(null);
  /** Okutma ve aramada gelen ürünler: ürün listesi henüz yoksa satırın niteliği bunlardan */
  const onbellek = useRef(new Map<string, ProductDTO>());
  const kuyruk = useRef<Promise<void>>(Promise.resolve());
  /** Sıraya giren son işin numarası */
  const isNo = useRef(0);
  /** Fiyatı sorulan ürün (fiyatı girilmemiş); `coz` pencereyi kapatır: yazılan fiyat ya da vazgeçildiyse null */
  const [fiyatSorusu, setFiyatSorusu] = useState<(FiyatSorusu & { no: number; coz: (fiyat: number | null) => void }) | null>(null);
  /** Fiyat sorusu ya da onun yetkili onayı sürüyor: okutulan ürün sıraya girer */
  const fiyatSuruyor = useRef(false);
  const acikSoru = useRef<((fiyat: number | null) => void) | null>(null);
  const vazgecilenler = useRef(new Vazgecilenler());
  /** Mağaza stoğu yetmeyen ürünün sorusu (depodan aktarma); `coz` pencereyi kapatır: seçim ya da Hayır'da null */
  const [depoSorusu, setDepoSorusu] = useState<(DepoSorusu & { no: number; coz: (secim: DepoSecimi | null) => void }) | null>(null);
  const acikDepoSorusu = useRef<((secim: DepoSecimi | null) => void) | null>(null);
  /** Bu satışta "Hayır" denen ürünler: yeniden sorulmaz, uyarıdan açılır */
  const depodanHayir = useRef(new Set<string>());
  const stokBildirimi = useRef<number | null>(null);
  const siraRef = useRef<(is: Is) => void>(() => {});
  const vazgecBildirimi = useRef<number | null>(null);
  // Ekrandan ayrılınca soru yanıtsız kalmaz: kuyruk o ürünü eklemeden sürer
  useEffect(
    () => () => {
      acikSoru.current?.(null);
      acikDepoSorusu.current?.(null);
    },
    [],
  );
  // Pencere kapanınca odak açıldığı yere döner (Modal); açan öğe artık yoksa satırlara, okuyucu ve klavye satışta kalır
  useEffect(() => {
    if (!fiyatSorusu && !depoSorusu) return;
    return () => {
      setTimeout(() => {
        if (canli.current && (!document.activeElement || document.activeElement === document.body)) satirlarRef.current?.focus({ preventScroll: true });
      }, 0);
    };
  }, [fiyatSorusu, depoSorusu]);
  const [displayCode, setDisplayCode] = useDisplayCode();
  const acik = order?.status === 'acik';
  // Yarım değişim (yalnız iade yetkisi olan mağaza kasasında): ödemesi alınmamış açık satışta
  const saklanan = useDegisimTaslagi(id);
  const taslak = iadeVar && acik && order.paid === 0 ? saklanan : null;
  /** "Değişimi bitir" penceresinin seçimi: değişim yazılınca taslak silinir, sonuç penceresi bununla durur */
  const [bitirilecek, setBitirilen] = useState<DegisimTaslagi | null>(null);
  // Yalnız ekrandaki satışın: ekran başka satışa geçince önceki değişimin penceresi açılmaz
  const bitirilen = bitirilecek?.saleId === id ? bitirilecek : null;
  const bekliyor = acik && !!order.bekletme;
  /**
   * Bekletmenin izi: ekranın bekliyor gördüğü bekletmenin anı ve bu ekranın "Satışa devam et"le sürdürdüğü. Bekletme bu
   * ekran sürdürmeden kalktıysa satışı başka kasa geri çağırmıştır (`bekletmeKalkti`): ekran o satışa ürün eklemez, ödeme
   * almaz. Satış yeniden bekletilirse iz yenilenir; kapanınca silinir (yeniden açılan satış bu ekranın işidir)
   */
  const [gorulenBekletme, setGorulenBekletme] = useState<number | null>(null);
  const [surdurulen, setSurdurulen] = useState<number | null>(null);
  if (acik && order.bekletme && gorulenBekletme !== order.bekletme.parkedAt) setGorulenBekletme(order.bekletme.parkedAt);
  if (order && !acik && gorulenBekletme !== null) setGorulenBekletme(null);
  /**
   * Yanıtı beklenen ya da alınamayan geri çağırma (`id`: çağrılan satış). Yanıt alınamadıysa aynı istek kimliğiyle yinelenir,
   * sunucu işlediyse ilk sonucu döner; çağrılan satış (`satis`) sunucunun listesinde yoksa da listede durur (işlenip yanıtı
   * kaybolduysa ancak böyle alınır). Yanıt beklenirken canlı olay önce gelirse ekran kendi sürdürdüğü satışa "başka kasada" demez
   */
  const [yarim, setYarim] = useState<{ id: string; istek: string; satis: BekleyenSatisDTO | null } | null>(null);
  const bekletmeKalkti = acik && !order.bekletme && gorulenBekletme !== null && gorulenBekletme !== surdurulen;
  // Kendi "Satışa devam et"inin yanıtı gelmedi ya da alınamadı: sonuç bilinmiyor, ekran "Satışa devam et"te kalır
  const devamYarim = bekletmeKalkti && yarim?.id === order?.id;
  const baskaKasada = bekletmeKalkti && !devamYarim;
  const kilitli = bekliyor || bekletmeKalkti;
  // Bekleyen ya da başka kasadaki satış müşteri ekranında durmaz (ekran karşılamaya döner). Satışın müşteri ekranındaki adı
  // şubenin dilinde (KS17; kasiyerin cihazında seçtiği dilde değil); ekran bu ekranın durumundaki adla yansır: İşlemler ›
  // Müşteri ekranı açınca ya da ekranı değiştirince o satışta yansımaya başlar
  // Değişimde müşteri ekranı iade düşüldükten sonra ödeneceği gösterir (iade ödenmiş sayılır)
  const yansiyan = useMemo(() => (order && taslak ? { ...order, paid: Math.min(taslak.returnTotal, order.total) } : order), [order, taslak]);
  useCustomerDisplay(boot, kilitli ? undefined : yansiyan, [], order ? cevir(fisDili(boot.profil), 'perakende.no', { no: order.no }) : '', displayCode);
  useEffect(() => {
    if (kilitli) sendDisplay(displayCode, { kind: 'idle' });
  }, [kilitli, displayCode]);
  const bekletmeVar = !REMOTE && can('siparis.al');
  const bekleyenler = useBekleyenSatislar(bekletmeVar);
  const bekleyenListesi = useMemo(() => ekliListe(bekleyenler.data, yarim?.satis, id), [bekleyenler.data, id, yarim]);
  useSetNavOrigin(order ? (order.type === 'tezgah' ? '/satis' : '/siparisler') : null);

  // Kuyrukta ya da yolda satır isteği: ödeme ve sıfır kapanış beklemede (yanıtı kaybolan istek satışı değiştirmiş olabilir)
  const istekYolda = bekleyen > 0 || yolda > 0;
  /**
   * "Ödeme al"a basıldı: ödeme penceresi satır istekleri bitince açılır, dokunuş yutulmaz. En çok 5 sn beklenir; istek
   * başarısız olursa ya da arada başka pencere açılırsa (silme onayı) dokunuş düşer, kasiyer iletiyi görür
   */
  const [odemeBekliyor, setOdemeBekliyor] = useState(false);
  const odemeVazgec = () => setOdemeBekliyor(false);
  const odemeAcilir = !!order && acik && !kilitli && order.total > order.paid && !satir && pencere === null;
  useEffect(() => {
    if (!odemeBekliyor || istekYolda) return;
    setOdemeBekliyor(false);
    if (!odemeAcilir) return;
    // Bu kuraldan önce eklenmiş fiyatsız satır: sunucu ödemeyi reddeder, para istenmeden söylenir
    const fiyatsiz = order && fiyatsizSatir(order);
    if (fiyatsiz) {
      uyar();
      toast.err(t('hata.fiyatsiz_satir', { urun: fiyatsiz.name }));
      return;
    }
    setPencere('odeme');
    // Yarım değişimi olan satışta ödeme penceresinin yerine "Değişimi bitir"
    setBitirilen(taslak);
  }, [odemeBekliyor, istekYolda, odemeAcilir, taslak, order, t]);
  useEffect(() => {
    if (!odemeBekliyor) return;
    const zaman = setTimeout(() => setOdemeBekliyor(false), ODEME_BEKLER_MS);
    return () => clearTimeout(zaman);
  }, [odemeBekliyor]);
  /** Yazılmakta olan adet (AdetAlani): okutma ve "Ödeme al" önce onu uygular, yazılan sayı toplamda kalır */
  const adetTaslagi = useRef<(() => void) | null>(null);

  const urunler = useMemo(() => new Map(urunListesi.map((p) => [p.id, p])), [urunListesi]);
  const urunu = (pid: string | null) => (pid ? (urunler.get(pid) ?? onbellek.current.get(pid)) : undefined);
  const guncel = () => qc.getQueryData<OrderDTO>(['order', id]);

  const editable = !REMOTE && !!order && acik && !kilitli && order.source !== 'laffogato' && can('siparis.al');
  // Ekrandan ayrılan kasiyer "Satış"a basınca (tarayıcı kapanıp açılsa da) bu satışa döner (src/lib/counter.ts `surenSatis`).
  // Bekletilen ya da başka kasanın aldığı satışa dönmez; burada "Satışa devam et"le sürerse yeniden yazılır
  const donulecek = editable && order.type === 'tezgah' && order.source === 'pos';
  useEffect(() => {
    if (donulecek) ekrandakiSatisiYaz(id);
    else if (kilitli) ekrandakiSatisiUnut(id);
  }, [donulecek, kilitli, id]);
  // Satış düzenlenemez olduysa (başka kasada bekletildi, kapandı) açık "öbür renk ve ebatlar" penceresi kapanır: satış yeniden
  // açılınca bayat pencere geri gelmez
  if (grup && !editable) setGrup(null);
  // Fiyat sorusu da: satış kapandı ya da bekletildi, ürün eklenmeyecek
  useEffect(() => {
    if (fiyatSorusu && !editable) fiyatSorusu.coz(null);
  }, [fiyatSorusu, editable]);
  useEffect(() => {
    if (depoSorusu && !editable) depoSorusu.coz(null);
  }, [depoSorusu, editable]);
  // Okuyucu satış açıkken; ödeme sonucunda (satış kapandı, pencere açık) da: okutma yeni satışı açar. Yeni satışa geçerken
  // (eski satışta `geciyor`, yeni satış yüklenirken `devir` onu bekler) açık kalır: okutma kaybolmaz. Bekleyen ya da başka
  // kasadaki satışta da dinler: ürün eklenmez, kasiyer uyarılır
  const [geciyor, setGeciyor] = useState(false);
  const bekleyenDevir = devirAcik()?.satisId === id;
  const okuyucuAcik = !REMOTE && can('siparis.al') && (geciyor || bekleyenDevir || (!!order && (editable || kilitli || pencere === 'odeme')));

  /** Geçiş başlar: bundan sonra okutulanlar varılacak satışındır. `bildir`: satış açılmazsa düşen okutmaların uyarısı */
  const gecisBaslat = useCallback(
    (bildir: (n: number) => void, kodlar: string[] = []): Gecis => {
      const d: Gecis = {
        kaynakId: id,
        satisId: null,
        kodlar,
        an: Date.now(),
        dustu: (n) => {
          uyar();
          bildir(n);
        },
      };
      devir = d;
      // Satış süresinde açılmazsa (kimse geçişe bakmasa da) bekleyen okutmalar uyarıyla düşer
      setTimeout(devirAcik, GECIS_MS + 50);
      setGeciyor(true);
      return d;
    },
    [id],
  );
  const devirDustu = useCallback((n: number) => void toast.warn(t('perakende.devirDustu', { n })), [t]);
  /** Geçiş olmadı, ekran bu satışta kalır: arada okutulanlar bu satışa eklenmez, uyarıyla düşer */
  const gecisBitir = useCallback((d: Gecis) => {
    // Süresi dolan geçiş uyarısını zaten verdi
    if (devir === d) {
      devir = null;
      if (d.kodlar.length) d.dustu(d.kodlar.length);
    }
    setGeciyor(false);
  }, []);
  const yeniSatisaGec = useCallback(
    async (d: Gecis) => {
      try {
        const next = await openCounterSale();
        d.satisId = next.id;
        navigate(`/adisyon/${next.id}`, { replace: true });
      } catch (e) {
        gecisBitir(d);
        toast.err(yazmaHatasi(e, t('perakende.yeniSatisAcilamadi'), t('perakende.yeniSatisAcilamadi.belirsiz')));
      }
    },
    [gecisBitir, navigate, t],
  );

  const yeniSatis = useCallback(
    async (kod?: string) => {
      // Yeni satış zaten açılıyor (okutma ve "Yeni satış" art arda): ikincisi açmaz, kodu sıraya ekler
      const d = devirAcik();
      if (d && gecisin(d, id)) {
        if (kod) d.kodlar.push(kod);
        return;
      }
      await yeniSatisaGec(gecisBaslat(devirDustu, kod ? [kod] : []));
    },
    [devirDustu, gecisBaslat, id, yeniSatisaGec],
  );

  const isaretle = (itemId: string) => setSonEklenen(itemId);
  useEffect(() => {
    if (!sonEklenen) return;
    satirlarRef.current?.querySelector(`[data-satir="${CSS.escape(sonEklenen)}"]`)?.scrollIntoView({ block: 'nearest' });
  }, [sonEklenen, order]);

  // Panelde az önce kaydedilen ürün ve fiyat (İşlemler › Ürünleri yenile): menüsü panelden ya da siteden gelen kasada
  const yenilenir = !REMOTE && !!boot.integrations.menuYenile;
  const bulunamadi = (kod: string) => {
    uyar();
    // Ürün olmayan kod satış fişinin iade koduysa (KS21; KP-19/5): iade yetkisi olan kasiyere "İadeye git" (İade bu kodla
    // aranmış açılır, "Satışa dön" bu satışa döner). Yetkisiz kasiyerde ve bozuk kodda bulunamayan ürün uyarısı
    if (iadeVar && fisKoduCoz(kod).durum === 'gecerli') {
      toast.warn(t('perakende.fisKodu'), { action: { label: t('perakende.iadeyeGit'), run: () => navigate('/iade', { state: iadeDurumu(id, kod) }) } });
      return;
    }
    toast.warn(t('perakende.bulunamadi', { kod }) + (yenilenir ? `. ${t('perakende.bulunamadiYeni')}` : ''), {
      action: {
        label: t('perakende.aramadaAc'),
        run: () => {
          setAra(kod);
          aramaRef.current?.focus();
        },
      },
    });
  };

  /**
   * Kimlikli satır isteği (KS05): sunucunun yanıtı gelene dek aynı kimlikle yinelenir (bağlantı koparsa kasiyer bir kez
   * uyarılır); yoldayken ödeme kapalı (`istekYolda`)
   */
  const kimlikli = async <T,>(fn: () => Promise<T>): Promise<T> => {
    setYolda((n) => n + 1);
    try {
      return await yanitGelenedek(fn, { surer: () => canli.current, koptu: () => void toast.warn(t('perakende.yenidenDeneniyor')) });
    } finally {
      setYolda((n) => n - 1);
    }
  };

  /**
   * Eklenmeyen ürün adıyla söylenir (okuyucu ötse de satıra girmedi): kasiyer hangisini yeniden okutacağını bilir. Düşen
   * okutma başına tek ses ve tek kart, nedeni aynı kartta (dar ekranda üst üste kartlar satırları örtmesin)
   */
  const eklenmediAd = (ad: string, neden?: string) => {
    uyar();
    toast.err(t('perakende.eklenmediAd', { ad }) + (neden ? `. ${neden}` : ''));
  };
  const isAdi = (is: Is) => ('kod' in is ? is.kod : (urunu('depodan' in is ? is.depodan : is.urunId)?.name ?? ''));

  /** Ürünün fiyatını sorar; vazgeçilirse (ya da ekrandan ayrılınca) null */
  const fiyatSor = (soru: FiyatSorusu, no: number) =>
    new Promise<number | null>((resolve) => {
      if (!canli.current) return resolve(null);
      const coz = (fiyat: number | null) => {
        acikSoru.current = null;
        setFiyatSorusu(null);
        resolve(fiyat);
      };
      acikSoru.current = coz;
      setFiyatSorusu({ ...soru, no, coz });
    });
  /** Fiyatı yazılmayan ürün: aynı ürünün art arda düşen okutmaları tek bildirimde, adediyle */
  const fiyatsizKaldi = (ad: string, adet: number) => {
    if (vazgecBildirimi.current != null && adet > 1) toast.dismiss(vazgecBildirimi.current);
    vazgecBildirimi.current = toast.info(t('perakende.fiyatsizEklenmedi', { ad: adet > 1 ? `${ad} × ${adet}` : ad }));
  };
  /**
   * Fiyatı girilmemiş ürün: fiyatı sorulur, `yaz` onu o fiyatla gönderir (yetkisi olmayan kasiyerde yetkili PIN'iyle). Fiyat
   * yazılmazsa ya da onaydan vazgeçilirse null. İkisi sürerken okutulan ürünler sıraya girer
   */
  const fiyatiylaEkle = async (soru: FiyatSorusu, no: number, yaz: (fiyat: number, onayEki: OnayEki) => Promise<OrderDTO | null>): Promise<OrderDTO | null> => {
    odemeVazgec();
    uyar();
    // Bir önceki vazgeçişin bildirimi telefonda tuşların üstünde durmasın
    if (vazgecBildirimi.current != null) toast.dismiss(vazgecBildirimi.current);
    fiyatSuruyor.current = true;
    try {
      const fiyat = await fiyatSor(soru, no);
      return fiyat == null ? null : await yaz(fiyat, { ayrinti: joinMeta([soru.ad, tl(fiyat)]), okutma: (okutma) => fiyatOkutmasi(okutma) });
    } finally {
      fiyatSuruyor.current = false;
    }
  };

  /** Mağaza stoğu uyarısı: tek kart (art arda okutmada yenisi eskisinin yerine). Satış sürer, ses yok: ürün satırda */
  const stokUyar = (metin: string, urunId?: string) => {
    if (stokBildirimi.current != null) toast.dismiss(stokBildirimi.current);
    // Hata değil, kişinin göreceği bilgi: satış sürer, kodu yok
    // uyari-kodsuz: form
    stokBildirimi.current = toast.warn(metin, urunId ? { action: { label: t('perakende.depodanAktar'), run: () => siraRef.current({ depodan: urunId }) } } : { duration: STOK_UYARI_MS });
  };
  /**
   * Satışa giren ürünün Mağaza stoğu yetiyor mu: yetmiyorsa uyarır ya da depodan aktarmayı sorar. Soru ve onayı sürerken
   * okutulanlar sıraya girer. Denetimin kendi hatası satışı etkilemez, sessiz geçilir. `sor`: uyarının düğmesinden
   */
  const stokBak = async (urunId: string, no: number, sor = false): Promise<void> => {
    const o = guncel();
    if (!stokVar || !o) return;
    let r: MagazaStokUyarisiDTO;
    try {
      r = await get<MagazaStokUyarisiDTO>(`/orders/${o.id}/stok-uyarisi?urun=${encodeURIComponent(urunId)}`);
    } catch {
      return;
    }
    if (r.durum === 'yeter' || !canli.current) return;
    const ad = urunu(urunId)?.name ?? o.items.find((i) => i.productId === urunId)?.name ?? '';
    const ilk = r.depolar[0];
    if (!ilk) return stokUyar(t('perakende.stokYok', { ad }));
    const depoda = t('perakende.stokDepoda', { ad, depo: dil === 'tr' ? bulunmaEki(ilk.name) : ilk.name, sayi: ilk.qty });
    if (!r.aktarilir) return stokUyar(depoda);
    if (!sor && depodanHayir.current.has(urunId)) return stokUyar(depoda, urunId);
    odemeVazgec();
    uyar();
    if (stokBildirimi.current != null) toast.dismiss(stokBildirimi.current);
    fiyatSuruyor.current = true;
    try {
      const secim = await new Promise<DepoSecimi | null>((resolve) => {
        const coz = (x: DepoSecimi | null) => {
          acikDepoSorusu.current = null;
          setDepoSorusu(null);
          resolve(x);
        };
        acikDepoSorusu.current = coz;
        setDepoSorusu({ ad, eksik: r.eksik, magaza: r.magaza, depolar: r.depolar, no, coz });
      });
      if (secim) {
        const islem = newUuid();
        const govde = { urun: urunId, depo: secim.depo.id, adet: secim.adet, islem };
        const ayrinti = joinMeta([ad, t('perakende.depodanOzet', { depo: secim.depo.name, sayi: secim.adet })]);
        // Vazgeçilen onayda null; yanıtı kaybolan istek aynı işlem numarasıyla yinelenir, sunucu bir kez taşır
        const oldu = await withApproval((pin) => kimlikli(() => post<{ ok: true }>(`/orders/${o.id}/depodan-aktar`, { ...govde, ...(pin ? { approverPin: pin } : {}) })), { ayrinti, okutma: (okutma) => fiyatOkutmasi(okutma) });
        if (oldu) {
          depodanHayir.current.delete(urunId);
          toast.ok(t('perakende.depodanOldu', { ad, sayi: secim.adet }));
          return;
        }
      }
      if (!canli.current) return;
      depodanHayir.current.add(urunId);
      stokUyar(depoda, urunId);
    } catch (e) {
      toast.err(errorMessage(e));
    } finally {
      fiyatSuruyor.current = false;
    }
  };

  /**
   * Kuyruğun bir adımı: ürünü bulur, satırın adedini artırır ya da yeni satır ekler. Fiyatı girilmemiş ürünün fiyatını sorar,
   * yanıt gelene dek kuyruk bekler. Hata bildirilir, kuyruk sürer; ürün satıra girdiyse true döner
   */
  const isle = async (is: Is, no: number): Promise<boolean | void> => {
    if ('depodan' in is) {
      if (editable) await stokBak(is.depodan, no, true);
      return true;
    }
    let urunId: string;
    const ekle = 'adet' in is && is.adet ? is.adet : 1;
    if ('kod' in is) {
      try {
        const r = await get<{ product: ProductDTO }>(`/urunler/barkod?kod=${encodeURIComponent(is.kod)}`);
        // Kasada gizli ürün (uç durumunu söyler, aramada çıkmaz) satılmaz: bulunamayan gibi uyarı, satır eklenmez
        if (r.product.hidden) {
          uyar();
          toast.warn(t('perakende.gizli', { ad: r.product.name }));
          return;
        }
        onbellek.current.set(r.product.id, r.product);
        urunId = r.product.id;
      } catch (e) {
        if (e instanceof ApiError && e.status === 404) return bulunamadi(is.kod);
        if (e instanceof ApiError && e.status === 409 && Array.isArray(e.data.matches)) {
          uyar();
          // Kasada gizli ürün seçim listesinde de çıkmaz; hepsi gizliyse tek eşleşmedeki uyarı
          const { secilebilir, gizli } = secilebilirEslesenler(e.data.matches as Eslesen[]);
          if (gizli) {
            toast.warn(t('perakende.gizli', { ad: gizli.name }));
            return;
          }
          setSecim({ kod: is.kod, matches: secilebilir.slice(0, 20) });
          return;
        }
        eklenmediAd(is.kod, errorMessage(e));
        return;
      }
    } else urunId = is.urunId;
    const ad = urunu(urunId)?.name ?? isAdi(is);
    const o = guncel();
    if (!o || o.status !== 'acik') {
      // Kuyrukta beklerken satış kapandı ya da yüklü değil: okutma sessizce düşmez
      eklenmediAd(ad, t('perakende.acikDegil'));
      return;
    }
    if (o.bekletme || kilitli) {
      // Bu arada bekletildi ya da bekletme bu ekran sürdürmeden kalktı (satış başka kasanın)
      eklenmediAd(ad, t(o.bekletme || devamYarim ? 'perakende.bekliyorBaslik' : 'perakende.baskaKasadaBaslik'));
      return;
    }
    const istenen = 'satirId' in is && is.satirId ? o.items.find((i) => i.id === is.satirId) : undefined;
    const hedef = istenen ? (birlesecekSatir({ items: [istenen] }, urunId, ekle) ?? null) : birlesecekSatir(o, urunId, ekle);
    if (hedef) {
      try {
        const istek = newRequestId();
        const res = await kimlikli(() => post<OrderDTO>(`/orders/${o.id}/items/${hedef.id}/adet`, { ekle, istek }));
        setOrder(res);
        isaretle(hedef.id);
        await stokBak(urunId, no);
        return true;
      } catch (e) {
        // Fiyatı ya da vergisi değişmiş satır: ürün yeni satır olur (aşağıda). Başka hata bildirilir
        if (!(e instanceof ApiError && e.code === 'line_not_mergeable')) {
          eklenmediAd(ad, errorMessage(e));
          if (e instanceof ApiError && e.status === 409) void qc.invalidateQueries({ queryKey: ['order', o.id] });
          return;
        }
      }
    }
    // Hatayı `act` ayrıca bildirmez: ürünün adıyla aynı kartta söylenir
    let hata: unknown;
    // Gönderim kimliği onayla ve fiyatla yinelenen istekte de aynı: reddedilen ilk deneme sunucuda kimliği harcamaz
    const gonderim = newBatchId();
    const yaz = (fiyat?: number, onayEki?: OnayEki) => {
      hata = undefined;
      const items = [{ productId: urunId, qty: ekle, ...(fiyat ? { priceOverride: fiyat } : {}) }];
      return act((pin) => kimlikli(() => post<OrderDTO>(`/orders/${o.id}/items`, { items, clientBatchId: gonderim, ...(pin ? { approverPin: pin } : {}) })), undefined, (e) => void (hata = e), onayEki);
    };
    let res = await yaz();
    if (!res && fiyatIster(hata)) {
      const atlanan = vazgecilenler.current.atla(urunId, no, ekle);
      if (atlanan != null) return fiyatsizKaldi(ad, atlanan);
      hata = undefined;
      const p = urunu(urunId);
      res = await fiyatiylaEkle({ ad, ozet: joinMeta([niteliklerOzeti(p?.attributes) || null, p?.sku]) || null, adet: ekle, birim: p?.saleUnit }, no, yaz);
      // Vazgeçildi: o âna dek okutulan aynı ürün de yeniden sorulmaz
      if (!res && !hata) return fiyatsizKaldi(ad, vazgecilenler.current.vazgec(urunId, isNo.current, ekle));
    }
    if (!res) {
      eklenmediAd(ad, hata ? errorMessage(hata) : undefined);
      return;
    }
    if (istenen) toast.info(t('perakende.yeniSatira'));
    const yeni = [...res.items].reverse().find((i) => i.productId === urunId && !i.voided);
    if (yeni) isaretle(yeni.id);
    await stokBak(urunId, no);
    return true;
  };
  const adim = async (is: Is, no: number) => {
    try {
      if (await isle(is, no)) return;
    } catch (e) {
      eklenmediAd(isAdi(is), errorMessage(e));
    }
    // Eklenmeyen ürün varken ödeme penceresi kendiliğinden açılmaz
    odemeVazgec();
  };
  const isleRef = useRef(adim);
  isleRef.current = adim;
  const sira = useCallback((is: Is) => {
    const no = ++isNo.current;
    setBekleyen((n) => n + 1);
    kuyruk.current = kuyruk.current
      .then(() => isleRef.current(is, no))
      .then(() => setBekleyen((n) => n - 1));
  }, []);
  siraRef.current = sira;

  const onOkutma = (okutma: Okutma) => {
    const kod = okutma.kod.trim();
    if (!kod) return;
    // Yeni satışa geçiliyor: kod yeni satışa aktarılır (sırası korunur)
    const d = devirAcik();
    if (d && gecisin(d, id)) {
      d.kodlar.push(kod);
      return;
    }
    // Ürünün fiyatı yazılırken (ve yetkili onayında) sıradaki ürünler beklemeye alınır, fiyattan sonra sırayla eklenir
    if (fiyatSuruyor.current) return sira({ kod });
    if (document.querySelector('[role="dialog"]')) {
      // Ödeme alındı ve satış kapandı: sıradaki müşterinin ürünü yeni satışa eklenir. Sonuç penceresi geçiş bitene dek
      // açık kalır (okuyucu sökülmez, art arda okutmalar kaybolmaz)
      if (pencere === 'odeme' && guncel()?.status === 'kapali') {
        void yeniSatis(kod);
        return;
      }
      uyar();
      toast.warn(t('perakende.pencereAcik'));
      return;
    }
    if (bekliyor) {
      uyar();
      toast.warn(t('perakende.bekliyorOkutma'));
      return;
    }
    if (kilitli) {
      uyar();
      toast.warn(t(devamYarim ? 'perakende.bekliyorOkutma' : 'perakende.baskaKasadaOkutma'));
      return;
    }
    if (!editable) {
      uyar();
      toast.warn(t('perakende.eklenmedi'));
      return;
    }
    adetTaslagi.current?.();
    sira({ kod });
  };
  useOkuyucu(okuyucuAcik, onOkutma);
  /** Fiyat penceresi ve yetkili onayı açıkken okutulan: sıraya girer; tam okunmayan kodda pencere kalır, ürün yeniden okutulur */
  const fiyatOkutmasi = (okutma: Okutma) => {
    if (!okutma.eksik) return onOkutma(okutma);
    uyar();
    toast.warn(t('okuyucu.eksik'));
  };

  // Yeni satış açılınca: geçişte okutulanlar bir kez ve sırayla eklenir (devir boşaltılır); odak satırlarda (okuyucu belge
  // düzeyinde dinler)
  const ilkAcilis = useRef(false);
  useEffect(() => {
    if (!editable || ilkAcilis.current) return;
    ilkAcilis.current = true;
    satirlarRef.current?.focus({ preventScroll: true });
    const d = devirAcik();
    if (d?.satisId !== id) return;
    devir = null;
    for (const kod of d.kodlar) sira({ kod });
  }, [editable, id, sira]);

  // Sunucuda arama: yazım durunca (150 ms), bayat yanıt düşer
  const aramaNo = useRef(0);
  useEffect(() => {
    const q = ara.trim();
    const no = ++aramaNo.current;
    if (!q) {
      setSonuc(null);
      return;
    }
    const zaman = setTimeout(() => {
      get<{ products: ProductDTO[]; more: boolean; similarFrom?: number; stock?: Record<string, number> }>(`/urunler/ara?q=${encodeURIComponent(q)}&limit=20`).then(
        (r) => {
          if (no !== aramaNo.current) return;
          for (const p of r.products) onbellek.current.set(p.id, p);
          setSonuc({ q, products: r.products, more: r.more, similarFrom: r.similarFrom, stock: r.stock });
          setSecili(0);
        },
        () => {
          if (no === aramaNo.current) setSonuc({ q, products: [], more: false, hata: true });
        },
      );
    }, 150);
    return () => clearTimeout(zaman);
  }, [ara]);

  const sec = (p: ProductDTO) => {
    sira({ urunId: p.id });
    setAra('');
    aramaRef.current?.focus();
  };

  // Telefonda bildirim alttaki eylem bloğunun üstünde durur (lib/toast.tsx `--action-bar-h`)
  const eylemBlogu = useCallback((el: HTMLDivElement | null) => {
    if (!el || typeof ResizeObserver === 'undefined') return;
    const root = document.documentElement;
    const ro = new ResizeObserver(() => root.style.setProperty('--action-bar-h', `${Math.ceil(el.getBoundingClientRect().height)}px`));
    ro.observe(el);
    return () => {
      ro.disconnect();
      root.style.removeProperty('--action-bar-h');
    };
  }, []);

  if (isLoading) return <PageLoading />;
  if (!order) {
    const home = (
      <Link to="/" className={buttonClass('secondary', 'sm')}>
        {t('perakende.anaEkran')}
      </Link>
    );
    return (
      <div className="grid h-full place-items-center p-6">
        {isError && !(error && 'status' in error && error.status === 404) ? (
          <ErrorState title={t('perakende.alinamadi')} error={error} retrying={isFetching} onRetry={() => void refetch()} action={home} />
        ) : (
          <EmptyState title={t('perakende.yok')} action={home}>
            {t('perakende.yokMetin')}
          </EmptyState>
        )}
      </div>
    );
  }

  const satirlar = gorunenSatirlar(order);
  const adet = urunAdedi(order);
  const kalan = order.total - order.paid;
  const kalemVar = satirlar.length > 0;
  const odemeAlir = can('odeme.al');
  const indirimYetkisi = can('siparis.indirim');
  const sifirKapanis = editable && kalemVar && kalan <= 0 && !order.room && !taslak;
  const odemeGirisi = acik && !REMOTE && (can('odeme.iade') || odemeAlir) && kalan <= 0 && order.payments.some((p) => !p.refundedAt);

  // Açık kalan değişim satışı (farkın ödemesi iptal edildi ya da satış yeniden açıldı): geçen ödeme tek başına iptal edilmez,
  // satışla birlikte iptal edilir. Başka ödeme duruyorsa önce o
  const alinan = order.payments.filter((p) => !p.refundedAt);
  const gecenler = acik && alinan.every((p) => degisimdenGecen(p, order.payments)) ? alinan : [];

  const once = async (fn: () => Promise<void>) => {
    if (mesgul) return;
    setMesgul(true);
    try {
      await fn();
    } finally {
      setMesgul(false);
    }
  };
  const fisYazdir = async () => {
    let res = acik ? await act(() => post<OrderDTO>(`/orders/${order.id}/bill`)) : order;
    if (!res) return;
    // Başka günün satışı (Siparişler'den açılan kapanmış satış): o günün eğitim işareti, fişin damgası (`satisGunuIsareti`)
    let trainingDay: boolean | undefined;
    try {
      trainingDay = await satisGunuIsareti(boot, res);
      if (fisDili(boot.profil) !== 'tr' && res.status === 'kapali' && res.dayId === boot.day?.id && res.total > 0 && !res.payments.length) {
        // Kör kasada kapanan satışın ödemeleri satışla gelmez: bugünün satışının fişine dökümden, yalnız kâğıda
        const { fisOdemeleri } = await get<ClosedOrderDetailDTO>(`/history/orders/${res.id}`);
        if (fisOdemeleri) res = { ...res, payments: fisOdemeleri as OrderDTO['payments'] };
      }
    } catch (e) {
      toast.err(errorMessage(e));
      return;
    }
    printNow(<BillReceipt order={res} boot={boot} sizeLabel={(s) => boot.settings.sizeLabels[s as 'M' | 'L'] ?? s} trainingDay={trainingDay} />);
  };
  /**
   * Kapanmış satışın fiyatsız nüshası (KP-36): sunucu kaydeder, satış değişmez. `once` ile değil: fiş yazıcıyı beklerken
   * bekleyen satış geri çağrılabilir (yinelenen dokunuşu `hediyeFisiBas` tek fişe indirir)
   */
  const hediyeFisi = () => void hediyeFisiBas(boot, order.id).catch((e: unknown) => toast.err(errorMessage(e)));
  /**
   * Yanıtı hata olan bekletme ve geri çağırma: ileti, ekrandaki satış ve liste güncel hâline döner (yanıt alınamadıysa da:
   * istek işlenmiş olabilir; bağlantı gelince yenilenir)
   */
  const bekletmeHatasi = (e: unknown) => {
    toast.err(errorMessage(e));
    if (!(e instanceof ApiError && (e.status === 409 || e.status === 0))) return;
    void qc.invalidateQueries({ queryKey: ['order', order.id] });
    void qc.invalidateQueries({ queryKey: BEKLEYENLER_KEY });
  };
  const beklet = (ad: string) =>
    void once(async () => {
      // Okutulmuş ama sırada duran ürünler bu satışındır: önce eklenir. Bundan sonra okutulanlar yeni satışın
      await kuyruk.current;
      const d = gecisBaslat(devirDustu);
      let bekleyenSatis: OrderDTO;
      try {
        bekleyenSatis = await post<OrderDTO>(`/orders/${order.id}/beklet`, { ad: ad.trim() || null });
      } catch (e) {
        gecisBitir(d);
        bekletmeHatasi(e);
        return;
      }
      void qc.invalidateQueries({ queryKey: BEKLEYENLER_KEY });
      toast.ok(t('perakende.bekletildi', { no: order.no }));
      // Yeni satış açılamazsa ekran bekleyen satışta kalır ("Satışa devam et")
      await yeniSatisaGec(d);
      setOrder(bekleyenSatis);
      setPencere(null);
    });
  /** Aynı satışın yanıtı alınamamış geri çağırması varsa onun istek kimliği (yineleme), yoksa yenisi */
  const istekKimligi = (satisId: string) => (yarim?.id === satisId ? yarim.istek : newBatchId());
  /**
   * Ekrandaki bekleyen satış sürdürülür: aynı ekran, geçiş yok. Satış bu arada başka kasaya geçtiyse (409) ekran salt okunur
   * kalır ("Bu satış başka kasada sürüyor", `bekletmeKalkti`): satış bu ekranda düzenlenebilir olmaz
   */
  const devamEt = async () => {
    const istek = istekKimligi(order.id);
    const iz = order.bekletme?.parkedAt ?? gorulenBekletme;
    setYarim({ id: order.id, istek, satis: null });
    let r: GeriCagirmaDTO;
    try {
      r = await yinele(() => post<GeriCagirmaDTO>(`/orders/${order.id}/geri-cagir`, { istek }));
    } catch (e) {
      setYarim(baglantiHatasi(e) ? { id: order.id, istek, satis: null } : null);
      bekletmeHatasi(e);
      return;
    }
    // İz yanıtla birlikte: satış bekletmesiz gelince ekran onu kendi sürdürdüğü satış bilir
    setSurdurulen(iz);
    setYarim(null);
    setOrder(r.order);
    setPencere(null);
    void qc.invalidateQueries({ queryKey: BEKLEYENLER_KEY });
  };
  const geriCagir = (x: BekleyenSatisDTO) =>
    void once(async () => {
      if (x.id === order.id) return devamEt();
      await kuyruk.current;
      const istek = istekKimligi(x.id);
      const d = gecisBaslat((n) => void toast.warn(t('perakende.geriCagirDustu', { n })));
      setYarim({ id: x.id, istek, satis: x });
      let r: GeriCagirmaDTO;
      try {
        // Bekletmesi bu ekran sürdürmeden kalkan satış bu ekranın değil: geri çağırma ona dokunmaz (başka kasanın satışını bekletmez)
        r = await yinele(() => post<GeriCagirmaDTO>(`/orders/${x.id}/geri-cagir`, { ekrandaki: bekletmeKalkti ? null : order.id, istek }));
      } catch (e) {
        gecisBitir(d);
        setYarim(baglantiHatasi(e) ? { id: x.id, istek, satis: x } : null);
        bekletmeHatasi(e);
        return;
      }
      setYarim(null);
      setOrder(r.order);
      // Boş kalan ekrandaki satış (`bos`) bu sekmenin taslağı yapılmaz: bu sekmenin taslağıysa zaten odur, değilse (başka
      // kasanın, Siparişler'den açılmış) onun taslağı kalır; iki kasa aynı "Yeni satış"ı almaz
      if (r.ekrandaki === 'bekletildi') toast.info(t('perakende.bekletildi', { no: order.no }));
      if (r.ekrandaki) void qc.invalidateQueries({ queryKey: ['order', order.id] });
      void qc.invalidateQueries({ queryKey: BEKLEYENLER_KEY });
      setPencere(null);
      d.satisId = x.id;
      navigate(`/adisyon/${x.id}`, { replace: true });
    });
  /** Yarım kalan satışa gidiş: yalnız ekran değişir. Ekrandaki satış bekletilmez (ödemesi alınmış olsa da), o da yarım kalanlarda durur */
  const yarimaGit = (x: BekleyenSatisDTO) =>
    void once(async () => {
      await kuyruk.current;
      setPencere(null);
      navigate(`/adisyon/${x.id}`, { replace: true });
    });
  const sifirKapat = () =>
    void once(async () => {
      if (istekYolda) return;
      const res = await act(() => post<OrderDTO>(`/orders/${order.id}/close`), t('perakende.kapandiBildirim'));
      if (!res) return;
      sendDisplay(displayCode, { kind: 'idle' });
      await yeniSatis();
    });

  /** Adet isteği bitene dek (yetkili onayı dahil) ödeme bekler; olmazsa basılmış "Ödeme al" düşer. Hatayı `act` bildirir */
  const adetIstegi = async (istek: Promise<OrderDTO | null>) => {
    setYolda((n) => n + 1);
    try {
      if (!(await istek)) odemeVazgec();
    } finally {
      setYolda((n) => n - 1);
    }
  };
  const degisimKapat = () => {
    setPencere(null);
    setBitirilen(null);
  };
  const odemeyeGec = () => {
    adetTaslagi.current?.();
    setOdemeBekliyor(true);
  };
  /**
   * Yazılan adet: artış satırın adet ucuyla (kuyruktan; indirimli ya da fiyatı değişmiş satırda eksik adet yeni satır olur,
   * + düğmesiyle aynı), azalış kalemin iptaliyle (onay ve kayıt), sıfır satırı silme penceresiyle
   */
  const adetYaz = (it: OrderItemDTO, n: number) => {
    if (n === it.qty) return;
    if (n === 0) return setSatir({ id: it.id, kip: 'sil', adet: it.qty - it.paidQty });
    if (n > it.qty) {
      const ekle = n - it.qty;
      if (ekle > EKLE_EN_COK) return;
      if (it.productId) sira({ urunId: it.productId, satirId: it.id, adet: ekle });
      else {
        const istek = newRequestId();
        void adetIstegi(act(() => kimlikli(() => post<OrderDTO>(`/orders/${order.id}/items/${it.id}/adet`, { ekle, istek }))));
      }
      return;
    }
    azaltIstegi(it, it.qty - n);
  };
  /**
   * Azaltma kalemin iptalidir; kimlik onayla yinelenen istekte de aynı (onay isteyen ilk deneme kimliği harcamaz). Kayda
   * geçen neden şubenin dilinde (raporlarda görünür), kasiyerin seçtiği ekran dilinde değil
   */
  const azaltIstegi = (it: OrderItemDTO, qty: number) => {
    const istek = newRequestId();
    void adetIstegi(act((pin) => kimlikli(() => post<OrderDTO>(`/orders/${order.id}/items/${it.id}/void`, { qty, reason: cevir(fisDili(boot.profil), 'perakende.azaltNedeni'), istek, approverPin: pin }))));
  };
  const azalt = (it: OrderItemDTO) => {
    if (it.qty - it.paidQty <= 1) return setSatir({ id: it.id, kip: 'sil', adet: 1 });
    azaltIstegi(it, 1);
  };

  const durum: { tone: BadgeTone; label: string } | null =
    order.status === 'kapali' || order.status === 'birlesti'
      ? { tone: 'green', label: t('perakende.durum.kapandi') }
      : order.status === 'iptal'
        ? { tone: 'red', label: t('perakende.durum.iptal') }
        : bekliyor || devamYarim
          ? { tone: 'warn', label: t('perakende.durum.bekliyor') }
          : order.paid > 0 && kalan > 0
            ? { tone: 'pink', label: t('perakende.durum.kismen') }
            : null;

  const baslik = (
    <div className="flex items-start gap-1.5 border-b border-[var(--admin-divider)] bg-surface px-2 pb-3 pt-[max(0.5rem,env(safe-area-inset-top))] md:px-3 md:pt-3">
      <IconButton label={t('perakende.geri')} onClick={() => navigate('/siparisler')}>
        <ArrowLeft className="size-5" />
      </IconButton>
      <div className="min-w-0 flex-1 pt-1">
        {/* Dar sütunda (telefon, dikey tablet) durum rozeti alt satıra iner: başlık kırpılmaz, rozet okuyucu yazısına binmez */}
        <div className="flex min-w-0 flex-wrap items-baseline gap-x-2 gap-y-0.5">
          <h1 className="min-w-0 truncate font-headline text-2xl font-bold leading-tight tracking-[-0.035em] lg:text-[28px]">{t('perakende.baslik')}</h1>
          <span className="tabular shrink-0 text-[13px] text-muted">#{order.no}</span>
          {durum && (
            <Badge tone={durum.tone} className="self-center">
              {durum.label}
            </Badge>
          )}
        </div>
        <div className="mt-0.5 truncate text-xs text-muted">{joinMeta([order.waiterName, fmtTime(order.openedAt), adet > 0 && t(adet === 1 ? 'perakende.urunSayisiTek' : 'perakende.urunSayisi', { sayi: adet })])}</div>
        {/* Satışa bağlı müşteri (KS15): adı kendi satırında, dar sütunda kırpılır; ekran okuyucuya "Müşteri: ad" */}
        {order.customer && (
          <div className="mt-0.5 flex min-w-0 items-center gap-1 text-xs font-medium text-ink-2">
            <UserRound aria-hidden="true" className="size-3.5 shrink-0" />
            <span className="sr-only">{t('perakende.musteriAdi', { ad: order.customer.name })}</span>
            <span aria-hidden="true" className="min-w-0 truncate">
              {order.customer.name}
            </span>
          </div>
        )}
      </div>
      {editable && (
        // Geniş ekranda simge ve yazı; dikey tablette yalnız simge (yazı ekran okuyucuya), telefonda yalnız ekran okuyucuya
        <span role="status" className="mt-2.5 inline-flex shrink-0 items-center gap-1.5 text-xs font-medium text-ink-2 max-sm:sr-only">
          <ScanBarcode aria-hidden="true" className="size-4 text-[var(--admin-success)]" />
          <span className="max-lg:sr-only">{bekleyen > 1 ? t('perakende.isleniyor', { sayi: bekleyen }) : t('perakende.okuyucu')}</span>
        </span>
      )}
      {bekletmeVar && <BekleyenGirisi sayi={bekleyenListesi.length} onClick={() => setPencere('bekleyenler')} />}
    </div>
  );
  /** Bekleyen ya da başka kasadaki satışta aramanın yerinde: neden değişmediği ve ne yapılacağı */
  const bekliyorNotu = kilitli && (
    <div className="border-b border-[var(--admin-divider)] bg-surface px-3 py-2">
      {baskaKasada ? (
        <Notice tone="info" icon={<MonitorSmartphone />} role="status" title={t('perakende.baskaKasadaBaslik')}>
          <p>{t('perakende.baskaKasadaMetin')}</p>
        </Notice>
      ) : (
        <Notice tone="warn" icon={<CirclePause />} role="status" title={t('perakende.bekliyorBaslik')}>
          {order.bekletme && <p>{joinMeta([order.bekletme.label, fmtTime(order.bekletme.parkedAt), order.bekletme.parkedBy])}</p>}
          <p>{t('perakende.bekliyorMetin')}</p>
        </Notice>
      )}
    </div>
  );

  // Biten iadeden açılan satış: neyin geri verildiği ve yeni ürünün tam fiyatının alınacağı, satış bitene dek
  const degisim = editable ? degisimden(konum.state) : null;
  const degisimNotu = taslak && editable ? (
    <DegisimSeridi taslak={taslak} yeni={order.total} />
  ) : degisim && (
    <div className="border-b border-[var(--admin-divider)] bg-surface px-3 py-2" data-degisim="">
      <Notice tone="info" icon={<ArrowRightLeft />} role="status">
        {t('degisim.satisNotu', { tutar: tl(degisim.tutar), yol: degisim.yollar.map((y) => hazirAd('odeme', y)).join(', ') })}
      </Notice>
    </div>
  );

  const aramaAcik = editable && ara.trim() !== '';
  const aramaBlogu = editable && (
    <div className="relative border-b border-[var(--admin-divider)] bg-surface px-3 py-2">
      <SearchInput
        ref={aramaRef}
        value={ara}
        onChange={setAra}
        label={t('perakende.ara')}
        placeholder={t('perakende.araIpucu')}
        onKeyDown={(e) => {
          // Ok tuşları ve Enter yalnız kesin sonuçlarda: kesin sonuç yokken Enter hiçbir şey eklemez, benzer dokunarak seçilir
          const liste = sonuc && sonuc.q === ara.trim() ? aramaBolumleri(sonuc).kesin : [];
          if (e.key === 'ArrowDown' && liste.length) {
            e.preventDefault();
            setSecili((i) => Math.min(liste.length - 1, i + 1));
          } else if (e.key === 'ArrowUp' && liste.length) {
            e.preventDefault();
            setSecili((i) => Math.max(0, i - 1));
          } else if (e.key === 'Enter' && !e.repeat) {
            e.preventDefault();
            const p = enterUrunu(liste, secili);
            if (p) sec(p);
          }
        }}
      />
      {aramaAcik && (
        <div className="absolute inset-x-3 top-full z-20 mt-1 max-h-[min(60vh,28rem)] overflow-y-auto rounded-[var(--r-card)] border border-[var(--card-line)] bg-[var(--surface-raised)] p-1 shadow-[var(--shadow-pop)]">
          {!sonuc || sonuc.q !== ara.trim() ? (
            <p className="px-3 py-3 text-sm text-muted">{t('perakende.araniyor')}</p>
          ) : sonuc.hata ? (
            <p role="alert" className="px-3 py-3 text-sm text-[var(--admin-danger-ink)]">
              {t('perakende.aramaHata')}
            </p>
          ) : (
            (() => {
              // Kesin sonuçlar önde; Türkçe ↔ İngilizce karşılıklar ve yazım hatası benzerleri "Benzer" başlığının altında
              const { kesin, benzer } = aramaBolumleri(sonuc);
              // Stok adedi (KS35): sunucu yalnız gösterilecekken verir (ayar açık, kör sayım yok, ürün stoklu)
              const sonucSatiri = (p: ProductDTO, secik: boolean) => <AramaSonucSatiri key={p.id} p={p} secik={secik} adet={sonuc.stock?.[p.id]} onSec={sec} />;
              return (
                <>
                  {kesin.length === 0 && <p className="px-3 py-3 text-sm text-muted">{t('perakende.aramaYok', { ara: sonuc.q })}</p>}
                  {kesin.length > 0 && (
                    <ul aria-label={t('perakende.sonuclar')} className="grid grid-cols-[minmax(0,1fr)] gap-0.5">
                      {kesin.map((p, i) => sonucSatiri(p, i === secili))}
                    </ul>
                  )}
                  {benzer.length > 0 && (
                    <section aria-labelledby="perakende-benzer">
                      <h3 id="perakende-benzer" className="px-3 pt-2 pb-1 text-xs font-semibold text-muted">
                        {t('perakende.benzer')}
                      </h3>
                      <ul aria-labelledby="perakende-benzer" className="grid grid-cols-[minmax(0,1fr)] gap-0.5">
                        {benzer.map((p) => sonucSatiri(p, false))}
                      </ul>
                    </section>
                  )}
                  {sonuc.more && <p className="px-3 py-2 text-xs text-muted">{t('perakende.dahaFazla')}</p>}
                </>
              );
            })()
          )}
        </div>
      )}
    </div>
  );

  // Satırın düzeni listenin kendi genişliğinden (`@container`), ekranınkinden değil: dikey tablette iki bölmeli ekranın satış
  // sütunu ~310 px'tir, ekran genişliğine bakılsaydı adet düğmeleri ve tutar yanında ürün adı 30 px'e inerdi. Dar listede ad
  // kendi satırında, adet ve tutar altında; üçünün yan yana sığdığı genişlikte (28rem) tek satır
  const satirListesi = (
    <div ref={satirlarRef} tabIndex={-1} aria-label={t('perakende.satirlar')} className="scroll-thin @container min-h-0 flex-1 overflow-y-auto bg-surface outline-none">
      {!kalemVar ? (
        <div className="grid h-full min-h-48 place-items-center p-6">
          <EmptyState title={t('perakende.bosBaslik')}>{editable ? t('perakende.bosMetin') : null}</EmptyState>
        </div>
      ) : (
        <ul className="divide-y divide-[var(--admin-divider)]">
          {satirlar.map((it) => {
            const p = urunu(it.productId);
            const birim = p?.saleUnit && p.saleUnit !== 'adet' ? satisBirimiAdi(p.saleUnit, dil) : null;
            const nitelik = niteliklerOzeti(p?.attributes) || null;
            const degisir = editable && !it.complimentary && it.qty - it.paidQty > 0;
            const tutar = satirTutari(it);
            // Dar ekranda ad ve özet kısalır; tamamı imleç üstüne gelince görünür (e2e kırpılan etiket denetimi)
            const satirOzeti = joinMeta([nitelik, p?.sku, birim ? t('perakende.birimFiyat', { fiyat: tl(it.unitPrice), birim }) : tl(it.unitPrice), it.discount > 0 && t('perakende.indirimli', { tutar: tl(it.discount) })]);
            return (
              <li
                key={it.id}
                data-satir={it.id}
                data-adet={it.qty}
                className={cn(
                  'grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-2 px-3 py-2.5 transition-colors duration-300 @md:grid-cols-[minmax(0,1fr)_auto_minmax(5.5rem,auto)]',
                  sonEklenen === it.id && 'bg-[var(--admin-primary-soft)]',
                )}
              >
                <button
                  type="button"
                  disabled={!degisir}
                  onClick={() => setSatir({ id: it.id, kip: 'ana' })}
                  className="col-span-2 min-h-11 min-w-0 rounded-lg text-left disabled:cursor-default @md:col-span-1"
                >
                  <span className="block truncate text-[15px] font-medium" title={it.name}>
                    {it.name}
                  </span>
                  <span className="block truncate text-xs text-muted" title={satirOzeti}>
                    {satirOzeti}
                  </span>
                </button>
                {degisir ? (
                  <div role="group" aria-label={t('perakende.adetAdi', { ad: it.name })} className="flex items-center gap-1">
                    <IconButton variant="secondary" label={it.qty - it.paidQty <= 1 ? t('perakende.satiriSil', { ad: it.name }) : t('perakende.azalt', { ad: it.name })} onClick={() => azalt(it)}>
                      {it.qty - it.paidQty <= 1 ? <Trash2 className="size-4" /> : <Minus className="size-4" />}
                    </IconButton>
                    <AdetAlani it={it} ad={t('perakende.adetAdi', { ad: it.name })} birim={birim} taslak={adetTaslagi} onYaz={(n) => adetYaz(it, n)} />
                    <IconButton variant="secondary" label={t('perakende.artir', { ad: it.name })} disabled={!it.productId || it.qty >= SATIR_EN_COK} onClick={() => it.productId && sira({ urunId: it.productId, satirId: it.id })}>
                      <Plus className="size-4" />
                    </IconButton>
                  </div>
                ) : (
                  <span className="tabular text-sm text-ink-2">
                    {it.qty}
                    {birim ? ` ${birim}` : '×'}
                  </span>
                )}
                <span className="tabular text-right text-[15px] font-semibold">
                  {it.complimentary && <s className="mr-1.5 font-normal text-muted">{tl(lineGross(it))}</s>}
                  {tl(tutar)}
                </span>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );

  const satirToplam = (l: string, r: string, key: string) => (
    <div key={key} className="flex items-baseline justify-between gap-3 text-sm text-ink-2">
      <span>{l}</span>
      <span className="tabular">{r}</span>
    </div>
  );
  const ozet = (
    <div className="grid gap-1">
      {(order.totals.lineDiscounts > 0 || order.totals.orderDiscount > 0 || order.paid > 0) && satirToplam(t('perakende.araToplam'), tl(order.totals.gross), 'ara')}
      {order.totals.lineDiscounts > 0 && satirToplam(t('perakende.satirIndirimleri'), `−${tl(order.totals.lineDiscounts)}`, 'satir')}
      {order.totals.orderDiscount > 0 && satirToplam(t('perakende.satisIndirimi'), `−${tl(order.totals.orderDiscount)}`, 'satis')}
      {order.paid > 0 && satirToplam(t('perakende.odenen'), tl(order.paid), 'odenen')}
      <div className="flex items-baseline justify-between gap-3">
        <span className="text-sm font-medium">{taslak ? t(farkEtiketi(order.total - taslak.returnTotal)) : order.paid > 0 && acik ? t('perakende.kalan') : t('perakende.toplam')}</span>
        <span className="tabular font-headline text-3xl font-bold tracking-tight">{tl(taslak ? Math.abs(order.total - taslak.returnTotal) : order.paid > 0 && acik ? Math.max(0, kalan) : order.total)}</span>
      </div>
    </div>
  );

  const anaEylem = !acik ? (
    <Button size="lg" variant="ink" block onClick={() => void yeniSatis()}>
      {t('perakende.yeniSatis')}
    </Button>
  ) : bekliyor || devamYarim ? (
    <Button size="lg" variant="ink" block loading={mesgul} disabled={!bekletmeVar} onClick={() => void once(devamEt)}>
      {t('perakende.devamEt')}
    </Button>
  ) : baskaKasada ? (
    <Button size="lg" variant="ink" block onClick={() => void yeniSatis()}>
      {t('perakende.yeniSatis')}
    </Button>
  ) : sifirKapanis ? (
    <Button size="lg" variant="ink" block loading={mesgul} disabled={istekYolda} onClick={sifirKapat}>
      {t('perakende.kapat')}
    </Button>
  ) : (
    <Button size="lg" variant="ink" block loading={odemeBekliyor && istekYolda} disabled={REMOTE || !odemeAlir || kalan <= 0} onClick={odemeyeGec}>
      {t(taslak ? 'degisim.bitir' : 'perakende.odemeAl')}
    </Button>
  );
  const yanEylemler = !REMOTE && (
    <>
      {editable && indirimYetkisi && kalemVar && (
        <IconButton variant="secondary" size="lg" label={t('perakende.indirim')} onClick={() => setPencere('indirim')}>
          <Percent className="size-5" />
        </IconButton>
      )}
      <IconButton variant="secondary" size="lg" label={t('perakende.islemler')} onClick={() => setPencere('menu')}>
        <MoreHorizontal className="size-5" />
      </IconButton>
    </>
  );
  const eylemler = (
    <div className="flex items-stretch gap-2">
      {yanEylemler}
      <div className="min-w-0 flex-1">{anaEylem}</div>
    </div>
  );

  const menu: { key: string; icon: React.ReactNode; label: string; hint?: string; run: () => void; show: boolean; danger?: boolean }[] = [
    { key: 'indirim', icon: <Percent />, label: order.discountType ? t('perakende.satisIndiriminiDegistir') : t('perakende.satisIndirimi'), run: () => setPencere('indirim'), show: editable && indirimYetkisi && kalemVar },
    {
      key: 'musteri',
      icon: <UserRound />,
      label: order.customer ? t('perakende.musteriDegistir') : t('perakende.musteriSec'),
      hint: order.customer ? order.customer.name : t('perakende.musteriIpucu'),
      run: () => setPencere('musteri'),
      show: editable,
    },
    { key: 'beklet', icon: <CirclePause />, label: t('perakende.beklet'), hint: t('perakende.bekletIpucu'), run: () => setPencere('beklet'), show: editable && kalemVar && bekletmeEngeli(order) === null },
    { key: 'yeni', icon: <Plus />, label: t('perakende.yeniSatis'), run: () => void yeniSatis(), show: (bekliyor || devamYarim) && bekletmeVar },
    { key: 'fis', icon: <Printer />, label: t('perakende.fisYazdir'), run: () => void fisYazdir(), show: kalemVar && !kilitli },
    { key: 'hediye', icon: <Gift />, label: t('hediyeFisi.yazdir'), hint: t('hediyeFisi.ipucu'), run: hediyeFisi, show: !REMOTE && hediyeFisiOlur(order) },
    { key: 'kapat', icon: <CircleDollarSign />, label: t('perakende.kapat'), hint: t('perakende.kapatIpucu'), run: sifirKapat, show: sifirKapanis },
    { key: 'odemeler', icon: <Wallet />, label: t('perakende.alinanOdemeler'), hint: t('perakende.alinanOdemelerIpucu'), run: () => setPencere('odeme'), show: odemeGirisi },
    { key: 'yenidenac', icon: <RotateCcw />, label: t('perakende.yenidenAc'), hint: t('perakende.yenidenAcIpucu'), run: () => setPencere('yenidenac'), show: order.status === 'kapali' },
    { key: 'iade', icon: <Undo2 />, label: t('perakende.iade'), hint: t('perakende.iadeIpucu'), run: () => navigate('/iade', { state: iadeDurumu(order.id) }), show: iadeVar },
    {
      key: 'degisim',
      icon: <ArrowRightLeft />,
      label: t('degisim.baslik'),
      hint: t(taslak ? 'degisim.menuYeniden' : 'degisim.menuIpucu'),
      run: () => navigate('/iade', { state: degisimSecimDurumu(order.id) }),
      show: iadeVar && odemeAlir && editable && order.type === 'tezgah' && order.source === 'pos' && order.paid === 0 && !order.payments.some((p) => !p.refundedAt),
    },
    { key: 'etiket', icon: <Tag />, label: t('etiket.baslik'), hint: t('etiket.menuIpucu'), run: () => navigate('/etiket', { state: iadeDurumu(order.id) }), show: !REMOTE && etiketVar },
    // Müşteri ekranı (KS17): cihazın ayarı, satışın durumuna bakmaz. Ekranı yalnız ödeme alan yazabildiğinden (sunucu) ona görünür
    {
      key: 'ekran',
      icon: <MonitorUp />,
      label: displayCode ? t('perakende.musteriEkraniAcik') : t('perakende.musteriEkrani'),
      hint: t('perakende.musteriEkraniIpucu'),
      run: () => setPencere('ekran'),
      show: !REMOTE && odemeAlir,
    },
    { key: 'yenile', icon: <RefreshCw />, label: t('perakende.yenile'), hint: t('perakende.yenileIpucu'), run: () => void menuyuYenile(qc), show: yenilenir },
    { key: 'iptal', icon: <Ban />, label: t('perakende.iptalEt'), hint: t('perakende.iptalIpucu'), run: () => setPencere('iptal'), show: editable && (order.paid === 0 || gecenler.length > 0), danger: true },
  ];
  const seciliSatir = satir ? (order.items.find((i) => i.id === satir.id && !i.voided) ?? null) : null;
  const seciliUrun = seciliSatir ? urunu(seciliSatir.productId) : undefined;
  // Pencereyi açan düğme (satır penceresinde) sökülmüştür, odak geri verilemez: klavyeyle gezen satırlardaki yerini yitirmesin
  const grupKapat = () => {
    setGrup(null);
    setTimeout(() => satirlarRef.current?.focus({ preventScroll: true }), 0);
  };

  return (
    <div className="flex h-full flex-col">
      {wide ? (
        <div className="lp-stage min-h-0 flex-1 md:flex-row md:gap-[var(--grid-gap)]">
          <section aria-label={t('perakende.baslik')} className="lp-leaf flex min-w-0 flex-1 flex-col overflow-hidden">
            {baslik}
            {aramaBlogu || bekliyorNotu}
            {degisimNotu}
            {satirListesi}
          </section>
          <aside aria-label={t('perakende.toplam')} className="lp-leaf flex w-[var(--cart-w)] flex-none flex-col justify-end gap-4 overflow-y-auto bg-surface p-4">
            {!editable && acik === false && <p className="text-sm text-muted">{t('perakende.salt')}</p>}
            {ozet}
            {eylemler}
          </aside>
        </div>
      ) : (
        <>
          {baslik}
          {aramaBlogu || bekliyorNotu}
          {degisimNotu}
          {satirListesi}
          <div ref={eylemBlogu} data-action-bar="" className="grid gap-2 border-t border-[var(--admin-divider)] bg-surface px-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] pt-2">
            {ozet}
            {eylemler}
          </div>
        </>
      )}

      <PaymentModal
        order={order}
        open={pencere === 'odeme' && !bitirilen}
        onClose={() => setPencere(null)}
        act={act}
        onDone={(closed) => {
          setPencere(null);
          if (!closed) return;
          sendDisplay(displayCode, { kind: 'thanks', total: order.total });
          void yeniSatis();
        }}
      />
      {pencere === 'odeme' && bitirilen && <DegisimPenceresi key={bitirilen.requestId} order={order} taslak={bitirilen} act={act} onClose={degisimKapat} onYeniSatis={() => void yeniSatis()} />}
      <OrderDiscountModal order={order} open={pencere === 'indirim'} onClose={() => setPencere(null)} act={act} title={t('perakende.satisIndirimi')} oneri="bosa" />
      <Modal open={pencere === 'menu'} onClose={() => setPencere(null)} title={t('perakende.islemler')} size="sm">
        <div className="grid gap-1 p-3">
          {menu
            .filter((m) => m.show)
            .map((m) => (
              <button
                key={m.key}
                type="button"
                onClick={() => {
                  setPencere(null);
                  m.run();
                }}
                className={cn(
                  'flex min-h-12 items-center gap-3 rounded-xl px-3 py-2 text-left transition-colors duration-150 hover:bg-hover active:bg-press',
                  m.danger && 'mt-1 border-t border-[var(--admin-divider)] text-[var(--admin-danger-ink)]',
                )}
              >
                <span aria-hidden="true" className={cn('grid size-9 shrink-0 place-items-center rounded-lg [&>svg]:size-[18px]', m.danger ? 'bg-[var(--admin-danger-soft)]' : 'bg-surface-3 text-ink-2')}>
                  {m.icon}
                </span>
                <span className="min-w-0">
                  <span className="block text-sm font-medium">{m.label}</span>
                  {m.hint && <span className="block text-xs text-muted [overflow-wrap:anywhere]">{m.hint}</span>}
                </span>
              </button>
            ))}
        </div>
      </Modal>
      <ReasonModal
        open={pencere === 'iptal'}
        title={t('perakende.iptalEt')}
        subtitle={gecenler.length ? t('degisim.iptalAlt', { yollar: gecenler.map((p) => `${hazirAd('odeme', p.methodName)} ${tl(p.amount)}`).join(', ') }) : t('perakende.iptalAlt')}
        reasons={boot.settings.voidReasons}
        confirmLabel={t('perakende.iptalOnay')}
        danger
        onClose={() => setPencere(null)}
        onConfirm={async (reason) => {
          const res = await act((pin) => post(`/orders/${order.id}/cancel`, { reason, approverPin: pin }), t('perakende.iptalEdildi'));
          if (!res) return;
          degisimTaslaginiSil(order.id);
          setPencere(null);
          await yeniSatis();
        }}
      />
      <ReasonModal
        open={pencere === 'yenidenac'}
        title={t('perakende.yenidenAcBaslik')}
        subtitle={t('perakende.yenidenAcAlt')}
        reasons={[t('perakende.neden.odemeTuru'), t('perakende.neden.urunEklenecek'), t('perakende.neden.yanlisKapandi')]}
        confirmLabel={t('perakende.yenidenAc')}
        onClose={() => setPencere(null)}
        onConfirm={async (reason) => {
          await act((pin) => post(`/orders/${order.id}/reopen`, { reason, approverPin: pin }), t('perakende.yenidenAcildi'));
          setPencere(null);
        }}
      />
      {/* Her açılışta baştan (arama ve yeni müşteri formu eski değerleriyle açılmaz): pencere kapanınca sökülür */}
      {pencere === 'musteri' && <CustomerModal order={order} open onClose={() => setPencere(null)} act={act} />}
      <MusteriEkraniPenceresi open={pencere === 'ekran'} onClose={() => setPencere(null)} code={displayCode} onCode={setDisplayCode} />
      <BekletPenceresi open={pencere === 'beklet'} onClose={() => setPencere(null)} mesgul={mesgul} onBeklet={beklet} />
      <BekleyenSatislar
        open={pencere === 'bekleyenler'}
        onClose={() => setPencere(null)}
        sorgu={bekleyenler}
        ek={yarim?.satis}
        ekrandaki={order.id}
        engel={kilitli ? null : bekletmeEngeli(order)}
        bekletir={editable && kalemVar}
        mesgul={mesgul}
        onGeriCagir={geriCagir}
        onAc={yarimaGit}
      />
      <SatirPenceresi
        order={order}
        item={seciliSatir}
        kip={satir?.kip ?? 'ana'}
        silAdet={satir?.adet}
        onClose={() => setSatir(null)}
        act={act}
        kimlikli={kimlikli}
        yer={seciliUrun?.shelf}
        onGrup={
          seciliUrun?.groupCode
            ? () => {
                setSatir(null);
                setGrup({ kod: seciliUrun.groupCode!, urunId: seciliUrun.id, ad: seciliSatir?.name ?? seciliUrun.name });
              }
            : undefined
        }
      />
      <GrupPenceresi
        grup={grup}
        onClose={() => grupKapat()}
        onSec={(p) => {
          onbellek.current.set(p.id, p);
          grupKapat();
          sira({ urunId: p.id });
        }}
      />
      {fiyatSorusu && (
        <FiyatPenceresi
          key={fiyatSorusu.no}
          soru={fiyatSorusu}
          sirada={bekleyen - 1}
          onay={!can('siparis.fiyat')}
          onOkutma={fiyatOkutmasi}
          onKapat={() => fiyatSorusu.coz(null)}
          onYaz={fiyatSorusu.coz}
        />
      )}
      {depoSorusu && (
        <DepodanPenceresi key={depoSorusu.no} soru={depoSorusu} sirada={bekleyen - 1} onay={!can('stok.yonet')} onOkutma={fiyatOkutmasi} onKapat={() => depoSorusu.coz(null)} onEvet={depoSorusu.coz} />
      )}
      <Modal open={!!secim} onClose={() => setSecim(null)} title={t('perakende.secBaslik')} subtitle={secim ? t('perakende.secAlt', { kod: secim.kod }) : undefined} size="sm">
        <ul className="grid gap-1 p-3">
          {secim?.matches.map((m) => {
            const p = urunu(m.id);
            return (
              <li key={m.id}>
                <button
                  type="button"
                  onClick={() => {
                    setSecim(null);
                    sira({ urunId: m.id });
                  }}
                  className="flex min-h-12 w-full items-center gap-3 rounded-xl px-3 py-2 text-left transition-colors duration-150 hover:bg-hover active:bg-press"
                >
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-medium">{m.name}</span>
                    {p && <span className="block truncate text-xs text-muted">{joinMeta([niteliklerOzeti(p.attributes) || null, p.sku])}</span>}
                  </span>
                  {p && <UrunFiyati p={p} />}
                </button>
              </li>
            );
          })}
        </ul>
      </Modal>
    </div>
  );
}

/**
 * Satırın adedi yazılarak: kişi yazınca taslak olur, Enter ya da alandan çıkınca uygulanır; Escape vazgeçer. Yazılmamış
 * kutu satırın güncel adedini gösterir ve çıkışta hiçbir şey yapmaz: kutu odaktayken okutulan aynı ürünün adedi (sunucu)
 * eski taslakla geri alınmaz. Yazılmakta olan sayı `taslak`ta durur: okutma ya da "Ödeme al" kutudan çıkılmadan da onu uygular
 */
function AdetAlani({ it, ad, birim, taslak, onYaz }: { it: OrderItemDTO; ad: string; birim: string | null; taslak: RefObject<(() => void) | null>; onYaz: (n: number) => void }) {
  const [metin, setMetin] = useState<string | null>(null);
  const vazgecildi = useRef(false);
  const bitir = () => {
    const yazilan = metin;
    setMetin(null);
    if (yazilan == null || vazgecildi.current) {
      vazgecildi.current = false;
      return;
    }
    const n = adetOku(yazilan);
    if (n != null && n >= it.paidQty) onYaz(n);
  };
  useEffect(() => {
    if (metin == null) return;
    taslak.current = bitir;
    return () => {
      if (taslak.current === bitir) taslak.current = null;
    };
  });
  return (
    <label className="relative block">
      <span className="sr-only">{ad}</span>
      <input
        type="text"
        inputMode="numeric"
        autoComplete="off"
        enterKeyHint="done"
        value={metin ?? String(it.qty)}
        onFocus={(e) => e.currentTarget.select()}
        onChange={(e) => setMetin(e.target.value.replace(/\D/g, '').slice(0, 2))}
        onBlur={bitir}
        onKeyDown={(e) => {
          if (e.key === 'Enter') {
            e.preventDefault();
            e.currentTarget.blur();
          } else if (e.key === 'Escape') {
            e.preventDefault();
            vazgecildi.current = true;
            e.currentTarget.blur();
          }
        }}
        className={cn('tabular h-11 w-12 rounded-[var(--r-btn)] border border-line-strong bg-surface text-center text-[15px] font-semibold outline-none focus-visible:ring-2 focus-visible:ring-[var(--focus)]', birim && 'w-14')}
      />
    </label>
  );
}
