import { and, eq, isNotNull, sql } from 'drizzle-orm';
import { paraKesri, tamBirimMi, tl, tlKesin } from '@shared/money';
import {
  GECIS_SATIR_SINIRI,
  type GecisKaydi,
  type GecisRaporu,
  type GecisSatiri,
  MENU_ISARET_DESENI,
  MENU_KIP_SEVIYESI,
  type MenuKipi,
  menuKaynagiMetni,
  menuKipiOku,
  type PanelMenuDurumu,
  type UygulananKip,
} from '@shared/panel-menu';
import { gerekenKipler } from '@shared/menu-kipi-uyumu';
import { PANEL_ADI } from '@shared/platform-panel';
import { posEnv } from '@shared/pos-env';
import { perakendeKimligiMi } from '@shared/urun-kaynagi';
import { etkinVergiKodlari, etkinVergiKodu, etkinVergiOranlari, etkinVergiYazimi, TR_KDV_ORANLARI } from '@shared/vergi';
import { type DB, db, schema, type Tx, tx } from '../db/client';
import { env } from '../env';
import { Effects } from '../lib/effects';
import { HttpError } from '../lib/http';
import { ulid } from '../lib/ids';
import { kasadaEkAcik } from '../lib/profil-kapisi';
import { getSettings, getSyncState, setSyncState } from '../lib/settings';
import { signedFetch } from '../lib/signature';
import { writeMenuKipi } from '../lib/surum';
import { kasaSubesi } from '../lib/sube';
import { getOpenDay } from '../services/orders';
import { urunuEksikBelgeVar } from '../services/stok-saati';
import { siteLinked, siteSigned } from './laffogato-link';
import { anahtarTanimsiz } from './lafmaliyet';
import { fetchPanelMenu, NON_CUSTOMIZABLE, type PanelMenu, type PanelRead } from './laffogato-menu';
import { boyKapali } from './menu-ikiz';
import { type BaglananUrun, baglandiMetni, barkodlaBaglanacaklar, type BozukAlan, cakismaDenetimi, cakismaIzi, type KodCakismasi, magazaFarki, magazaIziOf, magazaKodlariniDagit, magazaUyarisi, type PanelMagazaAlanlari, panelMagazaOku } from './panel-magaza';
import { ikizCiftleri } from '@shared/menu-ikiz';
import { SITE_GROUP_KEYS, siteGroupsFor } from './option-profile';

/**
 * Menünün Asil yönetim panelinden alınması (docs/03-ENTEGRASYON.md §4e). Kasa şubesinin menüsünü panelin menü ucundan
 * (`GET /api/panel/pos/menu`, şubenin kasa anahtarıyla imzalı, koşullu) çeker ve kaynağı `panel` olan ürünleri yönetir.
 *
 * - **Kip** (şubenin panel ayarı): `site` (varsayılan) iken menü ucuna HİÇ istek gitmez, kasa bugünkü gibi çalışır.
 *   `karma`: site eşitlemesi aynen sürer; panel eşitlemesi yalnız siteye bağlı OLMAYAN kalemleri yönetir (aynı ürün iki
 *   kaynaktan gelmez). Kip yalnız panelin açıkça söylediği değerle değişir: alanı olmayan yanıt (eski panel), tanınmayan
 *   değer ve 404 kipi oynatmaz. `karma`ya geçiş gün kapalıyken ve adlı yedekten sonra; `site`ye dönüş hemen (yalnız
 *   istekler durur, ürün yazılmaz).
 * - **`panel` kipi (geçiş, docs/03-ENTEGRASYON.md §4f):** "Menüyü panelden almayı dene" (`panelGecisiDene`: hiçbir ürün
 *   yazmayan rapor) ve "Menüyü tamamen panelden al" (`paneleGec`: gün kapalıyken, panel istiyorken, engelleyen satır
 *   yokken, yedekten sonra tek işlemde yeniden etiketleme) kasada, AsilPOS Uzaktan'dan (`menu.panel` komutu) ve
 *   GEÇ-OTO'dan beri kendiliğinden de çalışır (`otomatikTur`): geçiş döneminde rapor işaret değişince ve günde en az bir
 *   kez çıkar ve panele gider (aynı rapor 20 saat içinde yeniden gitmez); panel `panel` isteyince kasa gün KAPALIYKEN ve
 *   engel yokken aynı `paneleGec` ile kendisi geçer. Gün açıkken menüye hiçbir şey yazılmaz. Kasada elle "Menüyü yine
 *   siteden al"dan (`menuyuSitedenAl`) sonra kasa kendiliğinden yeniden geçmez (`otoKilit`). Geri dönüş (`panel` →
 *   `karma`) ters etiketlemedir: panel `karma` derse gün kapanınca yedekle, `site` derse hemen; kasada "Menüyü yine
 *   siteden al" hemen. Satır silinmez, ürün kimliği değişmez: adisyon kalemleri ve Z aynı kalır.
 * - **Tetik:** kendi zamanlayıcısı yok. 10 dakikalık bağlantı sorusunun yanıtındaki `menu.isaret` kasanın son
 *   uyguladığından farklıysa (tetik C), sitenin sürüm sinyalindeki `panel` işareti değişince (tetik A) ya da AsilPOS
 *   Uzaktan'a canlı özet itmesinin yanıtındaki `menu` işareti yeni olunca (tetik B; `panelMenuTetik`), gün açılınca, kasa
 *   yeniden başlayınca ve şubenin fiyat anında birer kez; istekler arası en az 60 sn; gün kapalıyken yalnız ürünü kasada
 *   olmayan stok belgesi beklerken ya da biten sayımın sonucu hesaplanmadan önce (`sayimdanOnceUrunler`) ve yalnız tetik C
 *   (AGENTS.md kural 6).
 * - **Yazım** tek veritabanı işlemi: yarıda kesilirse eski menü ve eski işaret kalır. Ürün silinmez: şubenin menüsünden
 *   kaldırılan `ext_removed_at` ile işaretlenir, geri gelince işaret kalkar. Kasanın alanlarına (Tükendi, Gizle, istasyon,
 *   kısa ad, renk, porsiyon, sıra) dokunulmaz. Açık adisyon etkilenmez: kalem fiyatı ve KDV'yi eklendiği anda taşır.
 * - **Mağaza kalemi** (KP-22a): mağaza kasasında panelin perakende kaleminin (`r<numara>`) barkodu, stok kodu, grup kodu,
 *   nitelikleri, satış birimi ve liste fiyatı da panelden gelir (server/sync/panel-magaza.ts). Kafe kasasında hiçbiri okunmaz.
 * - Eşitleme hatası satışı durdurmaz: hiçbir satış yolu bu dosyayı beklemez; hata durum kartına insan diliyle düşer.
 */

const STATE = 'panel.menu';
/** Menü ucuna iki istek arası en az süre (zorunlu eşitlemelerin tabanı, server/jobs.ts `MARKER_SYNC_MIN_MS` ile aynı) */
export const PANEL_MENU_MIN_MS = 60_000;
/** Uç yokken (404: eski panel ya da panel geri alındı) yeniden deneme aralığı */
export const PANEL_MENU_YOK_MS = 60 * 60_000;
/** Hız sınırı (429) `Retry-After` göndermezse beklenen süre: panelin penceresi */
export const PANEL_MENU_HIZ_MS = 60_000;
/** Şubenin fiyat anından bu kadar sonra tek çekim (iki saat arasındaki küçük kayma için pay) */
export const PANEL_MENU_FIYAT_GECIKME_MS = 5_000;
/** Bundan uzak fiyat anı zamanlayıcıya kurulmaz (`setTimeout` 24,8 günden uzunu hemen çalıştırır) */
const FIYAT_UFKU_MS = 24 * 3600_000;
/** İki saat arasındaki fark bundan büyükse yok sayılır (imza 5 dakikadan büyük kaymayı zaten reddeder) */
const SAAT_KAYMASI_MS = 10 * 60_000;
/** Tamamlanmayan listede (2.000 kalemi aşan şube) en çok bu kadar sayfa; hız sınırının (dakikada 12) altında */
const SAYFA_SINIRI = 5;
/** Kuruş üst sınırı: yönetim ekranının `kurus` kuralıyla aynı */
const FIYAT_UST = 1_000_000_000;

const KALEM_KIMLIGI = /^[A-Za-z0-9_-]{1,40}$/;
const KATEGORI_ANAHTARI = /^[a-z0-9][a-z0-9_-]{0,39}$/;
const SITE_KIMLIGI = /^[A-Za-z0-9_-]{1,64}$/;

/** `sync_state` › `panel.menu` */
interface Durum {
  /** Kasanın uyguladığı kip (kayıt yoksa `site`) */
  kip?: UygulananKip;
  kipAt?: number;
  /** Panelin son söylediği kip; tanınmayan değer null */
  istenen?: MenuKipi | null;
  /** Gün kapanınca uygulanacak kip */
  bekleyen?: UygulananKip | null;
  kipHata?: string | null;
  /** Kip değişmeden önce alınan yedeğin dosya adı */
  yedek?: string | null;
  /** Son bağlantı yanıtında `menu` alanı var mıydı (yoksa panel eski: menü ucuna gidilmez) */
  alan?: boolean;
  /** Bağlantı yanıtının söylediği son işaret */
  isaret?: string | null;
  /** Kasanın bütünüyle uyguladığı son işaret (koşullu isteğin `If-None-Match`'i, kasanın raporu) */
  uygulanan?: string | null;
  /** Çekimi sonuçlanan son bağlantı işareti: aynı işaret ikinci kez çekilmez */
  gorulen?: string | null;
  /**
   * `uygulanan` işaretin listesi hangi oranlarla değerlendirildi (KP-6a; panel menüsünün kabul ettiği oranlar, virgülle).
   * Yalnız Türkiye'nin listesinden farklıysa yazılır; yoksa (Türkiye kasası, bu sürümden önceki kayıt) Türkiye'nin listesi
   */
  vergi?: string;
  /**
   * `uygulanan` işaretin listesi mağaza alanlarıyla okundu (KP-22a; `"<okuma sürümü>@<işaret>"`). YALNIZ mağaza kasasında
   * yazılır; kafe kasasının kaydında alan hiç yoktur
   */
  magazaIzi?: string;
  /** Süren barkod ve stok kodu çakışmalarının izleri (KP-22a; yalnız mağazada ve varken): denetim kaydına bir kez yazılır */
  magazaCakisma?: string[];
  lastCheckAt?: number;
  lastSuccessAt?: number;
  lastError?: string | null;
  lastErrorAt?: number;
  lastChanges?: number;
  not?: string | null;
  uyari?: string | null;
  /** Bu andan önce menü ucuna gidilmez (429, 404) */
  retryAt?: number;
  /** Son tam listede olmayan, henüz kaldırılmamış panel ürünleri (kalem kimlikleri): ikinci çekimde de yoksa kaldırılır */
  eksik?: string[];
  /** Şubenin sıradaki fiyat anı, kasanın saatiyle (ms; pay dahil) */
  nextPriceAt?: number | null;
  /** Son "Menüyü panelden almayı dene" raporu */
  rapor?: GecisRaporu | null;
  /** Son geçiş ya da geri dönüş */
  gecis?: GecisKaydi | null;
  /** Geçişte menüden kaldırılmış sayılan eski site ürünleri (kasa kimlikleri): geri dönüşte işaretleri kalkar */
  eskiSite?: string[];
  /** Kendiliğinden rapor ve geçiş (GEÇ-OTO; yalnız ekleme). Hataları kullanıcının ekranına kırmızı hata olarak düşmez */
  oto?: OtoDurum;
  /**
   * Kasada "Menüyü yine siteden al" dendi (yalnız kasadaki düğme; Uzaktan'da geri dönüş komutu yok): panel `panel` demeye
   * devam etse de kasa kendiliğinden yeniden geçmez. Panelin istediği kip `panel`den başka bir şeye dönünce ya da yetkili biri elle (kasada, Uzaktan'dan)
   * geçişi başlatınca kalkar (GEÇ-OTO; yalnız ekleme)
   */
  otoKilit?: boolean;
}

/** `panel.menu` › `oto`: kendiliğinden rapor ve geçişin izi */
interface OtoDurum {
  /** Son kendiliğinden rapor denemesinin anı (denemeler arası en az `OTO_RAPOR_ARALIGI_MS`) */
  denemeAt?: number;
  /** Son başarıyla çıkarılıp panele ulaştırılan (ya da süzgeçte tutulan) kendiliğinden raporun anı ve işareti */
  raporAt?: number;
  isaret?: string | null;
  /** Panele son giden raporun parmak izi, anı ve sonucu (elle giden dahil): aynı rapor 20 saat içinde yeniden gitmez */
  izi?: string | null;
  gonderimAt?: number;
  panele?: 'panel' | 'yalniz-kasa' | null;
  /** Son kendiliğinden geçiş denemesinin anı (gün kapalıyken saatte en çok bir) ve sonucu (`gecti`, hata kodu) */
  gecisAt?: number;
  gecisSonuc?: string | null;
  /** Son kendiliğinden işin hatası; sonraki tetikte yeniden denenir */
  hata?: string | null;
  hataAt?: number;
}

const oku = (): Durum => getSyncState<Durum>(STATE) ?? {};

/**
 * Panel menüsünün bugün kabul ettiği oranların izi (KP-6a; şube profilinden, shared/vergi.ts). Vergi kodlu şubede
 * (KP-6b) kodlar da ize girer (`B=16,C=0,A=0m`): profilin kodları değişince kodu yüzünden atlanan kalem de yeniden
 * değerlendirilir. Türkiye'de oranlar (kayıtta alan yok, aynı)
 */
const vergiIzi = (): string => etkinVergiKodlari()?.map((k) => `${k.kod}=${k.oran}${k.muaf ? 'm' : ''}`).join(',') ?? etkinVergiOranlari('panelMenu').join(',');
const TR_VERGI_IZI = TR_KDV_ORANLARI.panelMenu.join(',');
/** Bütünüyle uygulanan listenin oran izi kayda: Türkiye'nin listesiyse alan yazılmaz (Türkiye kasasının kaydı aynı kalır) */
const vergiKaydi = (): string | undefined => (vergiIzi() === TR_VERGI_IZI ? undefined : vergiIzi());
/**
 * Uygulanan işaret bugünkü oran listesiyle mi değerlendirildi. Değilse (şube profili uygulandı ve panel menüsünün oranları
 * değişti; ya da kasa %16'yı bilmeyen bir derlemeden geldi) eski listede oranı yüzünden atlanan kalem artık geçerli
 * olabilir: sıradaki olağan çekim (gün açılışı, yeniden başlama, fiyat anı, yeni işaret) koşulsuz gider ve liste yeniden
 * değerlendirilir. Yeni istek doğmaz; profil gün kapalıyken uygulandığından gün açılışı çekimi bunu karşılar
 */
const vergiUyar = (d: Durum): boolean => (d.vergi ?? TR_VERGI_IZI) === vergiIzi();

/**
 * Uygulanan işaretin listesi mağaza alanlarıyla mı okundu (KP-22a). Panel bu alanları kasadan önce göndermeye başladı:
 * alanları bilmeyen sürümden geçen mağaza kasası o işareti zaten uygulamıştır, koşullu istek 304 alır ve alanlar panelde
 * ürün değişene dek gelmezdi. İz yoksa sıradaki olağan çekim koşulsuz gider, uygulanınca iz yazılır ve istek yeniden
 * koşullu olur. İz işarete bağlıdır: arada alanları bilmeyen bir sürüm yeni bir işaret uyguladıysa iz tutmaz, liste bir kez
 * daha okunur. Kafe kasasında hep doğru: istek ve kayıt aynı. Yeni istek doğmaz
 */
const magazaUyar = (d: Durum): boolean => !kasadaEkAcik('magazaUrun') || (d.magazaIzi ?? null) === magazaIziOf(d.uygulanan);

/**
 * Kayıttaki kip bu sürümün tanımadığı bir değerse o değer (MO-51a, açılış denetimi): kasa o kipi yazan daha yeni bir
 * sürümden bu sürüme indirilmiş demektir (güncelleyici ve kurulum dosyaları bunu engeller; elle eski kurulumda yine de
 * olabilir). O zaman kasa **güvenli kipte** kalır: menüyü hiçbir kaynaktan değiştirmez (site eşitlemesi `panel`deki gibi
 * dar, panel eşitlemesi ve kip değişiklikleri durur, panelden gelen ürünler kasada kilitli), satış sürer; durum kartı
 * sorunu söyler. Kayıt yoksa, boşsa ya da `site`, `karma`, `panel` ise null
 */
function bilinmeyenKip(d: Durum): string | null {
  const k = d.kip as unknown;
  return typeof k === 'string' && k !== '' && k !== 'site' && k !== 'karma' && k !== 'panel' ? k.slice(0, 40) : null;
}

/** Kayıttaki kip; kayıt yoksa `site`. Tanınmayan değer `panel` gibi davranır (güvenli kip: site eşitlemesi dar, ürünler kilitli) */
const kipOf = (d: Durum): UygulananKip => (d.kip === 'karma' || d.kip === 'panel' ? d.kip : bilinmeyenKip(d) ? 'panel' : 'site');

/** Yalnız değişen durumu yazar: kip `site` iken her bağlantı sorusu veritabanına yazmasın */
function yaz(patch: Partial<Durum>): Durum {
  const prev = oku();
  const next = { ...prev, ...patch };
  // GEÇ-OTO: panelin istediği kip `panel`den başka bir şeye döndü: elle dönüşün kilidi kalkar (yeniden `panel` olunca kasa
  // kendisi geçebilir). Yeni `panel` isteği kendiliğinden geçişi saatlik aralığı beklemeden dener
  if (next.otoKilit && (next.istenen === 'site' || next.istenen === 'karma')) next.otoKilit = false;
  if (patch.istenen === 'panel' && prev.istenen !== 'panel' && next.oto?.gecisAt) next.oto = { ...next.oto, gecisAt: 0 };
  if (JSON.stringify(prev) !== JSON.stringify(next)) {
    setSyncState(STATE, next);
    // Kip ya da bekleyen kip değişti: güncelleyicinin okuduğu dosya da (işlemin içindeysek işlem bittikten sonra; işlem
    // geri alınırsa dosya kayıttaki eski kiple yazılır)
    if (prev.kip !== next.kip || prev.bekleyen !== next.bekleyen) queueMicrotask(menuKipiDosyasi);
  }
  return next;
}

let yazilanKip: string | null = null;
/**
 * Menünün kaynağını veri klasörüne yazar (guncelleme/menu-kipi.json; MO-51a): bekçinin güncelleyicisi ve kurulum
 * dosyaları kasanın kipini bilmeyen ya da kip seviyesi bu sürümünkünden (`MENU_KIP_SEVIYESI`) düşük sürümü kurmaz.
 * Kayıttaki kip (panel bağlantısı kalksa da: site eşitlemesinin daralması gibi), bekleyen kip ve bu sürümün seviyesi.
 * Değişmeyen kayıt yeniden yazılmaz; açılışta bir kez (server/index.ts) ve kip değişince
 */
export function menuKipiDosyasi(): void {
  const d = oku();
  const kayit = { kip: typeof d.kip === 'string' && d.kip ? d.kip.slice(0, 40) : 'site', bekleyen: typeof d.bekleyen === 'string' && d.bekleyen ? d.bekleyen : null, seviye: MENU_KIP_SEVIYESI };
  const json = JSON.stringify(kayit);
  if (json === yazilanKip) return;
  if (writeMenuKipi(kayit)) yazilanKip = json;
}

/** Hedef sürümün bilmesi gereken menü kipleri (Merkez nabzı; MO-51a): kayıttaki ve bekleyen kip, `site` hariç */
export function panelMenuGerekenKipler(): string[] {
  const d = oku();
  return gerekenKipler(d.kip, d.bekleyen);
}

/** Testler: bellekteki "yazılan kayıt" unutulur (sonraki çağrı dosyayı yeniden yazar) */
export function resetMenuKipiDosyasi() {
  yazilanKip = null;
}

/** Kasa panele bağlı mı: panel adresi ve anahtarı tanımlı, şube seçili (bağlantı sorusunun ön koşulları) */
export const panelMenuBagli = () => !!env.lafmaliyetUrl && env.lafmaliyetToken.length >= 32 && !!kasaSubesi();

/** Kasanın uyguladığı kip. Panel bağlantısı olmayan kasa `site` gibi davranır */
export function panelMenuKipi(): UygulananKip {
  return panelMenuBagli() ? kipOf(oku()) : 'site';
}

/**
 * Kayıttaki kip, panel bağlantısına bakmadan. Site eşitlemesinin daralma kararı bundan (server/sync/menu-sync.ts): kasa
 * `panel`deyken panel bağlantısı kalksa da (şube seçimi boşaldı, anahtar silindi) site eşitlemesi dar kalır; yoksa panel
 * listesinde olmayan site kalemleri yeniden `laffogato` ürün olarak açılır, eski site ürünlerinin adı ve fiyatı yazılırdı
 */
export function panelMenuKaydiKipi(): UygulananKip {
  return kipOf(oku());
}

/**
 * Sitesiz kurulumda menünün kaynağı (DS-2; server/sync/sitesiz-kurulum.ts): kurulum yanıtı şubenin siteye bağlı
 * olmadığını ve kipin `panel` olduğunu söyledi, tohumun site ürünleri kaldırıldı. Kasada siteden gelen ürün yokken
 * yeniden etiketlenecek satır ve rapor yoktur: kip doğrudan `panel` yazılır (denetim kaydıyla). Kayıt zaten `site`
 * dışındaysa, tanınmayan kipteyse ya da kasada site ürünü varsa hiçbir şey yapılmaz (bugünkü geçiş yolu). Döner: yazıldı mı
 */
export function kurulumdaPaneleAl(now = Date.now()): boolean {
  const d = oku();
  if (bilinmeyenKip(d) || kipOf(d) !== 'site') return false;
  const site = db.select({ n: sql<number>`count(*)` }).from(schema.products).where(eq(schema.products.extSource, 'laffogato')).get();
  if (Number(site?.n ?? 0) > 0) return false;
  const fx = new Effects();
  tx((t) => {
    yaz({ kip: 'panel', kipAt: now, istenen: 'panel', bekleyen: null, kipHata: null, eksik: [] });
    fx.audit(t, {
      action: 'menu.kaynak',
      entity: 'settings',
      entityId: 'menu-kaynagi',
      message: `Menünün kaynağı kurulumda ${PANEL_ADI} oldu: menü panelden gelir`,
      data: { kip: 'panel', once: 'site', kurulum: true },
    });
  });
  fx.emit({ topic: 'sync', kind: 'panel.menu.kip' });
  fx.flush();
  return true;
}

/**
 * Asil yönetim panelinden gelmiş ürünlerin alanları kasada açık mı: kasa menüyü panelden almıyorsa (kip `site`: panel
 * şubeyi siteye aldı ya da bağlantı kalktı) evet, artık hiçbir eşitleme onları yazmaz, kilit kalsaydı kimse
 * değiştiremezdi (K2 notu b). Kayıttaki kip `panel` iken bağlantı kopsa da (şube seçimi boşaldı, anahtar silindi) hayır
 * (K4b): bağlantı dönünce panel eşitlemesi kasadaki değişikliği ezerdi, kasada silinen ürünü yeniden açardı; site
 * eşitlemesinin daralması da aynı kayda bakar (`panelMenuKaydiKipi`)
 */
export function panelUrunleriKasada(): boolean {
  return panelMenuKipi() === 'site' && panelMenuKaydiKipi() !== 'panel';
}

/**
 * Ürünün sahibinin alanları (ad, fiyat, boy, KDV, kategori, görsel, hizmet, kaldırma) kasada değişir mi: kaynağı boşsa
 * (kasada açılmış) evet. Asil yönetim panelinden gelen ürün `panelUrunleriKasada` iken evet. Siteden gelen ürün hayır
 */
export function kasadaDuzenlenir(p: { extSource: string | null }): boolean {
  if (!p.extSource) return true;
  return p.extSource === 'panel' && panelUrunleriKasada();
}

// ─── Yanıtın doğrulanması (saf) ─────────────────────────────────────────────

export interface PanelKategorisi {
  key: string;
  name: string;
  sort: number;
  /** Siteye bağlı kategoride sitenin kategori anahtarı: kasadaki site kategorisi yeniden kullanılır */
  siteKey: string | null;
}

export interface PanelKalemi {
  id: string;
  rev: number;
  name: string;
  category: string;
  kdv: number;
  /**
   * Vergi kodu (KP-6b; panel mağaza kaleminde gönderir, KP-22): yalnız vergi kodlu şubede okunur, profilin kodlarından olmalı ve
   * oranı `kdv` olmalı. Yoksa kod orandan çözülür (shared/vergi.ts `vergiKodu`); Türkiye'de alan yok sayılır
   */
  taxCode?: string;
  priceMinor: number;
  /** 0 = tek boy */
  priceMinorL: number;
  onMenu: boolean;
  sort: number;
  siteMenuId: string | null;
  service: boolean;
  /**
   * Ürün kartının görseli (https, yanıtın `imageBase` kökünde) ya da null. `undefined`: panel görsel duyurmadı
   * (`imageBase` yok; 0.61.0'dan eski panel): kasadaki görsele dokunulmaz
   */
  image?: string | null;
  /**
   * Mağaza alanları (KP-22a), saklanacak haliyle; panelde boş alan null. `undefined`: kafe kasası ya da panelin perakende
   * kalemi değil (sayısal kimlik), sütunlara dokunulmaz
   */
  magaza?: PanelMagazaAlanlari;
}

/** Görsel adresinin en uzun hâli (Yönetim'in ve Uzaktan'ın `image` alanıyla aynı) */
const GORSEL_UST = 300;

export interface AtlananKalem {
  id: string | null;
  ad: string | null;
  neden: string;
}

export interface PanelMenuListesi {
  kaynak: MenuKipi;
  isaret: string;
  complete: boolean;
  nextAfter: string | null;
  now: string | null;
  nextPriceAt: string | null;
  categories: Map<string, PanelKategorisi>;
  items: PanelKalemi[];
  /** Listede kimliği okunan her kalem (bozuk olanlar dahil): bozuk gelen kalemin ürünü "listeden düştü" sayılmaz */
  gorulenler: string[];
  /** Kimliği okunamayan kalem sayısı: varsa bu listeyle hiçbir ürün kaldırılmaz */
  kimliksiz: number;
  atlanan: AtlananKalem[];
  /** Liste mağaza alanlarıyla okundu (yalnız mağaza kasasında; KP-22a) ve bozuk olduğu için yazılmayan alanlar */
  magaza?: { bozuk: BozukAlan[] };
}

const nesne = (v: unknown): Record<string, unknown> | null => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : null);
const tamSayi = (v: unknown): v is number => typeof v === 'number' && Number.isInteger(v);
const kisa = (v: unknown) => String(v).replace(/\s+/g, ' ').slice(0, 24);

function kategoriOku(raw: unknown): PanelKategorisi | null {
  const o = nesne(raw);
  if (!o || typeof o.key !== 'string' || !KATEGORI_ANAHTARI.test(o.key)) return null;
  const name = typeof o.name === 'string' ? o.name.trim() : '';
  if (!name || name.length > 60) return null;
  if (o.sort !== undefined && !tamSayi(o.sort)) return null;
  if (o.siteKey !== undefined && o.siteKey !== null && (typeof o.siteKey !== 'string' || !KATEGORI_ANAHTARI.test(o.siteKey))) return null;
  return { key: o.key, name, sort: tamSayi(o.sort) ? o.sort : 0, siteKey: typeof o.siteKey === 'string' ? o.siteKey : null };
}

/**
 * Tek kalem: eksik ya da bozuk alanı olan kalem bütünüyle atlanır (yarım, sıfır fiyatla ya da geçersiz KDV ile yazılmaz).
 * Bilinmeyen alanlar okunmaz. `siteMenuId` alanı zorunludur (boşsa `null`): alan hiç yoksa kalemin siteye bağlı olup
 * olmadığı bilinemez, siteden gelen bir ürünün ikizi açılabilirdi
 */
/**
 * Yanıtın `imageBase`'i: görsellerin kabul edilen kökü (`https://laffogato.net/`). Yalnız https, kullanıcı adı ve sorgu
 * olmadan, `/` ile biten kök; değilse null (görseller okunmaz, kasadakine dokunulmaz)
 */
export function gorselKokuOku(v: unknown): string | null {
  if (typeof v !== 'string' || v.length > 200 || !v.endsWith('/')) return null;
  try {
    const u = new URL(v);
    if (u.protocol !== 'https:' || u.username || u.password || u.search || u.hash) return null;
    return u.href === v ? v : null;
  } catch {
    return null;
  }
}

/**
 * Kalemin görseli: `imageBase` yoksa `undefined` (okunmaz); varsa kökte bir https adresi ya da null. Bozuk ya da kök
 * dışındaki adres kalemi atlatmaz, görselsiz sayılır (küçük kopya zaten yalnız sitenin adresinden iner: media.ts)
 */
function gorselOku(v: unknown, kok: string | null): string | null | undefined {
  if (kok === null) return undefined;
  if (typeof v !== 'string' || v.length > GORSEL_UST || !v.startsWith(kok)) return null;
  try {
    return new URL(v).href === v ? v : null;
  } catch {
    return null;
  }
}

function kalemOku(
  raw: unknown,
  categories: Map<string, PanelKategorisi>,
  seen: Set<string>,
  gorselKoku: string | null = null,
  magazaBozuk: BozukAlan[] | null = null,
): { ok: true; item: PanelKalemi } | { ok: false; id: string | null; ad: string | null; neden: string } {
  const o = nesne(raw);
  if (!o) return { ok: false, id: null, ad: null, neden: 'kalem okunamadı' };
  const id = typeof o.id === 'string' && KALEM_KIMLIGI.test(o.id) ? o.id : null;
  const ad = typeof o.name === 'string' && o.name.trim() ? o.name.trim().slice(0, 60) : null;
  const red = (neden: string) => ({ ok: false as const, id, ad, neden });
  if (!id) return red('kimliği yok ya da bozuk');
  if (seen.has(id)) return red('aynı kimlik listede iki kez');
  if (!tamSayi(o.rev) || o.rev < 0) return red('sürümü (rev) geçersiz');
  const name = typeof o.name === 'string' ? o.name.trim() : '';
  if (!name || name.length > 120) return red('adı boş ya da çok uzun');
  if (typeof o.category !== 'string' || !categories.has(o.category)) return red('kategorisi listede yok');
  // Kabul edilen oranlar şube profilinden (KP-6a; shared/vergi.ts): Türkiye'de panelin satış kalemi gibi 0, 1, 10, 20;
  // profilde vergi bölümü varsa (Kenya) yalnız profilin oranları. Listede olmayan oranlı kalem nedeniyle atlanır
  if (!tamSayi(o.kdv) || !etkinVergiOranlari('panelMenu').includes(o.kdv)) return red(`KDV oranı geçersiz (${kisa(o.kdv)})`);
  // Vergi kodu (KP-6b): yalnız vergi kodlu şubede; bilinmeyen ya da oranla çelişen kodlu kalem atlanır (geçersiz oran gibi)
  let taxCode: string | undefined;
  if (o.taxCode != null && etkinVergiKodlari()) {
    const v = typeof o.taxCode === 'string' ? etkinVergiYazimi({ oran: o.kdv, kod: o.taxCode }) : null;
    if (!v?.ok) return red(`vergi kodu geçersiz (${kisa(o.taxCode)})`);
    taxCode = v.kod;
  }
  if (!tamSayi(o.priceMinor) || o.priceMinor <= 0 || o.priceMinor > FIYAT_UST) return red(`fiyatı geçersiz (${kisa(o.priceMinor)})`);
  if (!tamSayi(o.priceMinorL) || o.priceMinorL < 0 || o.priceMinorL > FIYAT_UST) return red(`L fiyatı geçersiz (${kisa(o.priceMinorL)})`);
  // Kesir 0'da (tam şilin) ana birimin katı olmayan fiyat kasaya yazılmaz: elle girilen fiyat da yazılamaz (400 `tam_birim`);
  // kesir 2'de denetim hiçbir şeyi engellemez
  const kesir = paraKesri();
  if (!tamBirimMi(o.priceMinor, kesir)) return red(`fiyatı tam birim değil (${tlKesin(o.priceMinor)})`);
  if (!tamBirimMi(o.priceMinorL, kesir)) return red(`L fiyatı tam birim değil (${tlKesin(o.priceMinorL)})`);
  if (typeof o.onMenu !== 'boolean') return red('menüde olup olmadığı belirtilmemiş');
  if (o.sort !== undefined && o.sort !== null && !tamSayi(o.sort)) return red('sırası geçersiz');
  const siteMenuId = o.siteMenuId === null ? null : typeof o.siteMenuId === 'string' && SITE_KIMLIGI.test(o.siteMenuId) ? o.siteMenuId : undefined;
  if (siteMenuId === undefined) return red('site kimliği alanı yok ya da bozuk');
  if (o.service !== undefined && typeof o.service !== 'boolean') return red('hizmet bilgisi bozuk');
  // Mağaza alanları (KP-22a): yalnız mağaza kasasında ve panelin perakende kaleminde; bozuk alan kalemi düşürmez
  const magaza = magazaBozuk && perakendeKimligiMi(id) ? panelMagazaOku(o, o.priceMinor) : null;
  if (magaza) magazaBozuk!.push(...magaza.bozuk.map((neden) => ({ id, ad: name, neden })));
  return {
    ok: true,
    item: {
      id,
      rev: o.rev,
      name,
      category: o.category,
      kdv: o.kdv,
      ...(taxCode ? { taxCode } : {}),
      priceMinor: o.priceMinor,
      priceMinorL: o.priceMinorL,
      onMenu: o.onMenu,
      sort: tamSayi(o.sort) ? o.sort : 0,
      siteMenuId,
      service: o.service === true,
      ...(gorselKoku !== null ? { image: gorselOku(o.image, gorselKoku) } : {}),
      ...(magaza ? { magaza: magaza.alanlar } : {}),
    },
  };
}

const isoAn = (v: unknown): string | null => (typeof v === 'string' && Number.isFinite(Date.parse(v)) ? v : null);

/**
 * Menü ucunun 200 yanıtı (panel `src/server/asilpos/menu.ts` › `servePosMenu`): `{ version: 1, now, sube, kaynak,
 * isaret, nextPriceAt, complete, nextAfter?, imageBase, categories, items }`. Zarf tanınmıyorsa (sürüm, şube, kip,
 * işaret, listeler) hiçbir şey uygulanmaz; kalemler tek tek doğrulanır, bozuk kalem atlanır, kalanlar uygulanır.
 * Görsel (`image`) yalnız `imageBase` doluyken ve o kökte okunur (panel 0.61.0); `imageBase` yoksa görsel okunmaz,
 * kasadaki görsele dokunulmaz
 */
export function panelMenuOku(json: unknown, sube: string): { ok: true; liste: PanelMenuListesi } | { ok: false; hata: string } {
  const o = nesne(json);
  const bicim = `${PANEL_ADI}nin menü yanıtı beklenen biçimde değil; menü uygulanmadı, kasa son menüyle sürüyor`;
  if (!o) return { ok: false, hata: bicim };
  if (o.version !== 1) return { ok: false, hata: `${PANEL_ADI}nin menü yanıtı tanınmayan biçimde (sürüm ${kisa(o.version)}); menü uygulanmadı. AsilPOS güncellenince alınır` };
  if (typeof o.sube === 'string' && o.sube !== sube) return { ok: false, hata: `${PANEL_ADI} başka şubenin menüsünü gönderdi (${kisa(o.sube)}); bu kasanın şubesi ${sube}. Menü uygulanmadı` };
  const kaynak = menuKipiOku(o.kaynak);
  if (!kaynak) return { ok: false, hata: `${PANEL_ADI} menünün kaynağı için tanınmayan bir değer gönderdi (${kisa(o.kaynak)}); menü uygulanmadı, kasa bugünkü gibi sürüyor` };
  if (typeof o.isaret !== 'string' || !MENU_ISARET_DESENI.test(o.isaret)) return { ok: false, hata: bicim };
  if (!Array.isArray(o.categories) || !Array.isArray(o.items)) return { ok: false, hata: bicim };
  const categories = new Map<string, PanelKategorisi>();
  for (const raw of o.categories) {
    const c = kategoriOku(raw);
    if (c && !categories.has(c.key)) categories.set(c.key, c);
  }
  const seen = new Set<string>();
  const items: PanelKalemi[] = [];
  const atlanan: AtlananKalem[] = [];
  let kimliksiz = 0;
  const gorselKoku = gorselKokuOku(o.imageBase);
  // Kafe kasasında null: mağaza alanları okunmaz, liste bugünkü gibi
  const magazaBozuk: BozukAlan[] | null = kasadaEkAcik('magazaUrun') ? [] : null;
  for (const raw of o.items) {
    const r = kalemOku(raw, categories, seen, gorselKoku, magazaBozuk);
    if (r.ok) {
      seen.add(r.item.id);
      items.push(r.item);
      continue;
    }
    if (r.id) seen.add(r.id);
    else kimliksiz++;
    atlanan.push({ id: r.id, ad: r.ad, neden: r.neden });
  }
  const complete = o.complete === true;
  return {
    ok: true,
    liste: {
      kaynak,
      isaret: o.isaret,
      complete,
      nextAfter: !complete && typeof o.nextAfter === 'string' && /^[1-9]\d{0,9}$/.test(o.nextAfter) ? o.nextAfter : null,
      now: isoAn(o.now),
      nextPriceAt: isoAn(o.nextPriceAt),
      categories,
      items,
      gorulenler: [...seen],
      kimliksiz,
      atlanan,
      ...(magazaBozuk ? { magaza: { bozuk: magazaBozuk } } : {}),
    },
  };
}

// ─── Uygulama (tek işlem) ───────────────────────────────────────────────────

export interface PanelMenuChange {
  /** `liste`: liste fiyatı (fiyat gibi sayılır); `magaza`: barkod, stok kodu, grup kodu, nitelik, satış birimi (KP-22a) */
  kind: 'yeni' | 'fiyat' | 'boy' | 'ad' | 'kdv' | 'kategori' | 'kaldirildi' | 'geri' | 'baglandi' | 'liste' | 'magaza';
  productId: string | null;
  extId: string;
  name: string;
  detail: string;
}

export interface PanelMenuUygulama {
  changes: PanelMenuChange[];
  /** Veritabanına yazılan satır sayısı (ürün ve kategori); 0 ise hiçbir şey yazılmadı */
  writes: number;
  created: number;
  updated: number;
  removed: number;
  restored: number;
  /** Siteye bağlı olduğu için panel eşitlemesinin açmadığı kalem sayısı (o ürünler siteden gelir) */
  siteBagli: number;
  /** Listede olmayan, bu çekimde kaldırılmayan panel ürünleri (sonraki çekimde de yoksa kaldırılır) */
  eksik: string[];
  /** Başka üründe olduğu için yazılmayan barkod ve stok kodları (KP-22a; kafede hep boş) */
  cakismalar: KodCakismasi[];
  /** Barkodundan panelin ürününe bağlanan, kasada açılmış ürünler (yalnız mağazada ve `panel` kipinde) */
  baglananlar: BaglananUrun[];
}

const boyMetni = (k: number | null) => (k ? tl(k) : 'yok');

/**
 * Listeyi kasaya uygular (çağıran tek işlemde çalıştırır). Yalnız kaynağı `panel` olan ürünleri ve kategorileri yazar;
 * siteden gelen ve kasada açılan ürünlere dokunmaz.
 *
 * İki kaynak kuralı (`karma`): siteye bağlı kalem (`siteMenuId` dolu) için ürün AÇILMAZ, o ürün siteden gelir. Kasada
 * zaten `panel` kaynaklı duran ürünün kalemi sonradan siteye bağlanırsa ürün panelden yönetilmeye devam eder ve site
 * kimliği sütununa yazılır: site eşitlemesi kimliği taşıyan ürün varken ikizini açmaz (server/sync/laffogato-menu.ts).
 * Kimliği o sırada başka bir ürün taşıyorsa (site eşitlemesi daha önce açmış) panel ürünü yerini ona bırakır: menüden
 * kaldırılmış sayılır. Ürünler adla birleştirilmez: aynı adda iki ayrı kalem iki ayrı üründür.
 *
 * Yalnız değişen satır yazılır (ad, kategori, fiyat, L, KDV, hizmet, site kimliği, görsel, `ext_rev`, menüde mi). Görsel
 * yalnız panel duyurduysa (`imageBase`) yazılır; yoksa kasadaki görsel olduğu gibi kalır. `onMenu: false`
 * `ext_removed_at` yazar, `true` boşaltır; `active` (Tükendi), `hidden` ve öteki kasa alanları değişmez. Listede hiç
 * olmayan ürün yalnız tam listede ve art arda iki çekimde yoksa kaldırılır; satır silinmez.
 *
 * `panel` kipinde (geçişten sonra) siteye bağlı kalem de panelden yönetilir: kasada o site kimliğini taşıyan siteden
 * kalmış ürün varsa yeni ürün açılmaz, o ürün panele bağlanır (yeniden etiketleme; satır ve kimlik aynı); yoksa ürün site
 * kimliğiyle açılır ve kategorisi siteninse site seçenek grupları (süt, şurup, shot) ilk gelişte bağlanır
 *
 * Mağaza kaleminin (`i.magaza`; KP-22a) barkodu, stok kodu, grup kodu, nitelikleri, satış birimi ve liste fiyatı da alan
 * alan karşılaştırılıp yazılır (az kalan eşiği de, sessizce); kod başka üründeyse ürün o kod olmadan yazılır (`magazaKodlariniDagit`, `cakismalar`).
 * Menü yalnız panelden geliyorsa (`panel`) kasada açılmış ürün aynı barkodlu yeni kaleme bağlanır (`barkodlaBaglanacaklar`)
 */
export function applyPanelMenu(
  t: Tx,
  liste: PanelMenuListesi,
  opts: { now: number; oncekiEksik: readonly string[]; barStationId: string | null; kip?: UygulananKip },
): PanelMenuUygulama {
  const P = schema.products;
  const C = schema.categories;
  const now = opts.now;
  const panelKipi = opts.kip === 'panel';
  const out: PanelMenuUygulama = { changes: [], writes: 0, created: 0, updated: 0, removed: 0, restored: 0, siteBagli: 0, eksik: [], cakismalar: [], baglananlar: [] };
  const yerel = t.select().from(P).where(eq(P.extSource, 'panel')).all();
  const byExt = new Map(yerel.map((p) => [p.extId ?? '', p]));
  // Site kimliğini taşıyan ürünler, kaynak ne olursa olsun: aynı site kalemi iki üründe olamaz (`products_site_menu_idx`)
  const siteSahibi = new Map(
    t
      .select({ id: P.id, site: P.siteMenuId })
      .from(P)
      .where(isNotNull(P.siteMenuId))
      .all()
      .map((r) => [r.site!, r.id]),
  );
  const kategoriAdi = new Map<string, string>();
  const kategoriKimligi = new Map<string, string>();
  /**
   * Panel kategorisinin kasadaki karşılığı, açmadan: var olan site kategorisi (`siteKey`) ya da `panel` kaynaklı kategori;
   * yoksa null. `guncelle`: bulunan panel kategorisinin adı ve sırası panelinkine yazılır
   */
  const kategoriBul = (key: string, guncelle: boolean): string | null => {
    const hit = kategoriKimligi.get(key);
    if (hit) return hit;
    const c = liste.categories.get(key)!;
    let id = c.siteKey ? (t.select({ id: C.id }).from(C).where(and(eq(C.extSource, 'laffogato'), eq(C.extKey, c.siteKey))).get()?.id ?? null) : null;
    if (!id) {
      const mine = t.select().from(C).where(and(eq(C.extSource, 'panel'), eq(C.extKey, c.key))).get();
      if (!mine) return null;
      if (!guncelle) return mine.id;
      if (mine.name !== c.name || mine.sort !== c.sort) {
        t.update(C).set({ name: c.name, sort: c.sort }).where(eq(C.id, mine.id)).run();
        out.writes++;
      }
      id = mine.id;
    }
    kategoriKimligi.set(key, id);
    kategoriAdi.set(id, c.name);
    return id;
  };
  /** Kategorinin karşılığı; yoksa açılır (yalnız menüde olan, yeni ya da panelde değişen ürün için) */
  const kategori = (key: string): string => {
    const found = kategoriBul(key, true);
    if (found) return found;
    const c = liste.categories.get(key)!;
    const id = ulid();
    // Yeni kategori bara gider (site eşitlemesinin varsayılanı); istasyon, renk ve görünürlük sonra kasanındır
    t.insert(C).values({ id, name: c.name, sort: c.sort, stationId: opts.barStationId, customizable: false, extSource: 'panel', extKey: c.key }).run();
    out.writes++;
    kategoriKimligi.set(key, id);
    kategoriAdi.set(id, c.name);
    return id;
  };
  const adOf = (categoryId: string) => kategoriAdi.get(categoryId) ?? t.select({ name: C.name }).from(C).where(eq(C.id, categoryId)).get()?.name ?? 'bilinmeyen kategori';
  const kaldir = (p: (typeof yerel)[number], detail: string) => {
    t.update(P).set({ extRemovedAt: now, updatedAt: now }).where(eq(P.id, p.id)).run();
    out.writes++;
    out.removed++;
    out.changes.push({ kind: 'kaldirildi', productId: p.id, extId: p.extId ?? '', name: p.name, detail });
  };

  // Büyük boyu bu şubede kapalı ürünler (MARINA-İKİZ): panelin L fiyatı yazılmaz, ürün tek boy kalır
  const kapaliL = boyKapali(t);
  // Kasada açılmış ürün panelin aynı barkodlu yeni kalemine bağlanır; ad, fiyat ve öteki alanlar aşağıda olağan yoldan yazılır
  if (panelKipi && liste.magaza) {
    for (const [extId, id] of barkodlaBaglanacaklar(t, liste.items, (x) => byExt.has(x))) {
      const i = liste.items.find((x) => x.id === extId)!;
      const eski = t.select().from(P).where(eq(P.id, id)).get()!;
      t.update(P).set({ extSource: 'panel', extId, extRev: null, updatedAt: now }).where(eq(P.id, id)).run();
      out.writes++;
      const b: BaglananUrun = { productId: id, extId, ad: i.name, kod: i.magaza!.barcode!, eski: eski.price, yeni: i.priceMinor };
      out.baglananlar.push(b);
      out.changes.push({ kind: 'baglandi', productId: id, extId, name: i.name, detail: baglandiMetni(b) });
      byExt.set(extId, { ...eski, extSource: 'panel', extId, extRev: null });
    }
  }
  // Mağaza kalemlerinin barkodu ve stok kodu (KP-22a), çakışmalar çözülmüş; mağaza kalemi yoksa hiçbir sorgu ve yazım yok
  const dagitim = magazaKodlariniDagit(t, liste, (extId) => byExt.has(extId));
  out.cakismalar = dagitim.cakismalar;
  for (const b of dagitim.birakilan) {
    t.update(P).set({ ...b.degisen, updatedAt: now }).where(eq(P.id, b.id)).run();
    out.writes++;
    out.changes.push({ kind: 'magaza', productId: b.id, extId: b.extId, name: b.ad, detail: `${b.ayrinti} (listeden düştü, kod başka üründe)` });
  }
  for (const i of liste.items) {
    const magaza = i.magaza ? { ...i.magaza, ...dagitim.kodlar.get(i.id) } : null;
    let p = byExt.get(i.id);
    if (i.siteMenuId) {
      const sahip = siteSahibi.get(i.siteMenuId);
      if (!p) {
        if (!panelKipi) {
          // Siteye bağlı kalem: ürünü site eşitlemesi açar ve yönetir
          out.siteBagli++;
          continue;
        }
        if (sahip) {
          const eski = t.select().from(P).where(eq(P.id, sahip)).get();
          // Kimliği kasada açılmış ya da başka panel kalemine bağlı bir ürün taşıyor: dokunulmaz (rapor bunu "çakışan" der)
          if (!eski || eski.extSource !== 'laffogato') {
            out.siteBagli++;
            continue;
          }
          // Siteden kalmış ürün panele bağlanır: yeni ürün açılmaz, satır ve kimlik aynı; alanları aşağıda yazılır
          t.update(P).set({ extSource: 'panel', extId: i.id, extRev: null, updatedAt: now }).where(eq(P.id, eski.id)).run();
          out.writes++;
          out.changes.push({ kind: 'baglandi', productId: eski.id, extId: i.id, name: i.name, detail: `Siteden gelen ürün ${PANEL_ADI}ne bağlandı` });
          p = { ...eski, extSource: 'panel', extId: i.id, extRev: null };
        }
      } else if (sahip && sahip !== p.id) {
        if (p.extRemovedAt == null) kaldir(p, 'laffogato.net’e bağlandı: ürün artık siteden geliyor');
        continue;
      }
    }
    const priceL = i.priceMinorL > 0 && !(p && kapaliL.has(p.id)) ? i.priceMinorL : null;
    if (!p) {
      // Hiç gelmemiş ve şubenin menüsünden kaldırılmış kalem için ürün açılmaz
      if (!i.onMenu) continue;
      const id = ulid();
      const categoryId = kategori(i.category);
      t.insert(P)
        .values({
          id,
          categoryId,
          name: i.name,
          price: i.priceMinor,
          priceL,
          kdvRate: i.kdv,
          // Vergi kodu (KP-6b): panelin kodu, yoksa orandan; Türkiye'de boş
          taxCode: etkinVergiKodu(i.kdv, i.taxCode) ?? null,
          isService: i.service,
          // Sıra yalnız ürün ilk gelirken panelin; sonra kasanın
          sort: i.sort,
          active: true,
          extSource: 'panel',
          extId: i.id,
          extRev: i.rev,
          // `karma`da buraya yalnız siteye bağlı olmayan kalem gelir; `panel`de bağlı kalem site kimliğiyle açılır
          siteMenuId: i.siteMenuId,
          image: i.image ?? null,
          ...(magaza ?? {}),
          syncedAt: now,
          createdAt: now,
          updatedAt: now,
        })
        .run();
      if (i.siteMenuId) siteSahibi.set(i.siteMenuId, id);
      // Site seçenekleri (süt, şurup, shot) yalnız site kategorisindeki bağlı kalemde ve yalnız ilk gelişte (site
      // eşitlemesinin kuralı, option-profile.ts); sonra yöneticinin seçimi korunur
      const siteKey = liste.categories.get(i.category)?.siteKey ?? null;
      if (panelKipi && i.siteMenuId && siteKey && !NON_CUSTOMIZABLE.includes(siteKey)) {
        const wanted = new Set(siteGroupsFor(siteKey, i.siteMenuId));
        SITE_GROUP_KEYS.forEach((key, gi) => {
          if (!wanted.has(key)) return;
          const g = t
            .select({ id: schema.optionGroups.id })
            .from(schema.optionGroups)
            .where(and(eq(schema.optionGroups.extSource, 'laffogato'), eq(schema.optionGroups.extKey, key)))
            .get();
          if (g) t.insert(schema.productOptionGroups).values({ productId: id, groupId: g.id, sort: gi }).onConflictDoNothing().run();
        });
      }
      out.writes++;
      out.created++;
      out.changes.push({ kind: 'yeni', productId: id, extId: i.id, name: i.name, detail: `${tl(i.priceMinor)}${priceL ? ` / ${tl(priceL)}` : ''}` });
      continue;
    }
    // K2 notu (c): şubenin menüsünden kalkan ürün kategorisinde kalır (kategori açılmaz, adı ve sırası yazılmaz); panelde
    // değişmeyen (`rev` aynı) ürün için de kategori açılmaz: kasada karşılığı bulunursa ona geçer, yoksa kendi kategorisinde
    // kalır. Kategori yalnız menüde olan, yeni ya da panelde değişen ürün için açılır
    const categoryId = !i.onMenu ? p.categoryId : p.extRev === i.rev ? (kategoriBul(i.category, true) ?? p.categoryId) : kategori(i.category);
    const extRemovedAt = i.onMenu ? null : (p.extRemovedAt ?? now);
    const degisen: PanelMenuChange[] = [];
    const kayit = (kind: PanelMenuChange['kind'], detail: string) => degisen.push({ kind, productId: p.id, extId: i.id, name: i.name, detail });
    if (p.price !== i.priceMinor) kayit('fiyat', `${tl(p.price)} → ${tl(i.priceMinor)}`);
    if ((p.priceL ?? null) !== priceL) kayit('boy', `L: ${boyMetni(p.priceL)} → ${boyMetni(priceL)}`);
    if (p.name !== i.name) kayit('ad', `“${p.name}” → “${i.name}”`);
    if (p.kdvRate !== i.kdv) kayit('kdv', `%${p.kdvRate} → %${i.kdv}`);
    // Vergi kodu (KP-6b): panel kod göndermezse ürünün kodu o oranda geçerliyse kalır, değilse orandan çözülür. Kodsuz eski
    // ürüne kodun ilk yazılışı sessiz; bir koddan ötekine geçiş değişiklik listesinde. Türkiye'de ikisi de boş
    const taxCode = etkinVergiKodu(i.kdv, i.taxCode ?? p.taxCode) ?? null;
    const kodDegisti = (p.taxCode ?? null) !== taxCode;
    if (kodDegisti && p.taxCode != null && p.kdvRate === i.kdv) kayit('kdv', `vergi kodu ${p.taxCode} → ${taxCode ?? 'yok'}`);
    // Mağaza alanları (KP-22a): kafede ve sayısal kimlikli kalemde `magaza` yok, sütunlar okunmaz ve yazılmaz
    const magazaFark = magaza ? magazaFarki(p, magaza) : null;
    if (magazaFark?.liste) kayit('liste', magazaFark.liste);
    if (magazaFark?.bilgi) kayit('magaza', magazaFark.bilgi);
    if (p.categoryId !== categoryId) kayit('kategori', `${adOf(p.categoryId)} → ${adOf(categoryId)}`);
    if (p.extRemovedAt == null && extRemovedAt != null) kayit('kaldirildi', 'Şubenin menüsünden kaldırıldı');
    if (p.extRemovedAt != null && extRemovedAt == null) kayit('geri', 'Yeniden şubenin menüsünde');
    // Görsel sessiz yazılır (değişiklik listesine girmez): panel görseli duyurmadıysa (`undefined`) kasadakine dokunulmaz
    const gorselDegisti = i.image !== undefined && (p.image ?? null) !== i.image;
    // Az kalan eşiği ve son bilinen yer de sessiz; panel yalnız onlar değişince `rev`'i artırmaz, bu yüzden değer karşılaştırılır
    const esikDegisti = magaza != null && p.lowStockLimit !== magaza.lowStockLimit;
    const yerDegisti = magaza != null && p.shelfText !== magaza.shelfText;
    const sessiz = p.isService !== i.service || (p.siteMenuId ?? null) !== i.siteMenuId || p.extRev !== i.rev || gorselDegisti || kodDegisti || esikDegisti || yerDegisti;
    if (!degisen.length && !sessiz) continue;
    t.update(P)
      .set({
        categoryId,
        name: i.name,
        price: i.priceMinor,
        priceL,
        kdvRate: i.kdv,
        taxCode,
        isService: i.service,
        siteMenuId: i.siteMenuId,
        ...(i.image !== undefined ? { image: i.image } : {}),
        ...(magaza ?? {}),
        extRev: i.rev,
        extRemovedAt,
        syncedAt: now,
        updatedAt: now,
      })
      .where(eq(P.id, p.id))
      .run();
    if (p.siteMenuId && p.siteMenuId !== i.siteMenuId) siteSahibi.delete(p.siteMenuId);
    if (i.siteMenuId) siteSahibi.set(i.siteMenuId, p.id);
    out.writes++;
    out.updated++;
    if (degisen.some((c) => c.kind === 'kaldirildi')) out.removed++;
    if (degisen.some((c) => c.kind === 'geri')) out.restored++;
    out.changes.push(...degisen);
  }

  // Listede hiç olmayan panel ürünleri: yalnız tam ve kimliği okunamayan kalemi olmayan listede; ilk çekimde aday olur,
  // sonraki çekimde de yoksa kaldırılır (panelde kalem silinmiş). Tamamlanmayan liste adayları olduğu gibi bırakır
  if (liste.complete && liste.kimliksiz === 0) {
    const listede = new Set(liste.gorulenler);
    const once = new Set(opts.oncekiEksik);
    for (const p of yerel) {
      if (!p.extId || listede.has(p.extId) || p.extRemovedAt != null) continue;
      if (once.has(p.extId)) kaldir(p, `${PANEL_ADI}nin listesinde artık yok`);
      else out.eksik.push(p.extId);
    }
  } else out.eksik = [...opts.oncekiEksik];
  return out;
}

// ─── Kip ────────────────────────────────────────────────────────────────────

/** Ters etiketlemenin sonucu */
interface TersEtiket {
  /** Yeniden siteden eşitlenecek ürünler */
  urun: number;
  /** Geçişte menüden kaldırılmış sayılıp işareti kalkan eski site ürünleri */
  eskiSite: number;
}

/**
 * Ters etiketleme (`panel` → `karma` ya da `site`; tasarım §5.2 "Geri dönüş"), çağıranın işleminde: site kimliği dolu
 * `panel` kaynaklı her ürün yeniden `laffogato` olur (`extId = site_menu_id`), site eşitlemesi onu yeniden yönetir. Site
 * kimliği olmayan panel ürünü `panel` kalır (`karma`da panel eşitlemesi yönetir). Geçişte menüden kaldırılmış sayılan
 * eski site ürünlerinin işareti kalkar. Satır silinmez, açılmaz; ürünün kimliği değişmez: adisyon kalemleri, Z ve
 * raporlar aynı. Aynı site kimliğiyle zaten bir site ürünü varsa (olmamalı) o ürün `panel` kalır
 */
function tersEtiketle(t: Tx, d: Durum, now: number): TersEtiket {
  const P = schema.products;
  let urun = 0;
  for (const p of t.select().from(P).where(and(eq(P.extSource, 'panel'), isNotNull(P.siteMenuId))).all()) {
    const sid = p.siteMenuId!;
    if (t.select({ id: P.id }).from(P).where(and(eq(P.extSource, 'laffogato'), eq(P.extId, sid))).get()) continue;
    t.update(P).set({ extSource: 'laffogato', extId: sid, extRev: null, extRemovedAt: null, updatedAt: now }).where(eq(P.id, p.id)).run();
    urun++;
  }
  let eskiSite = 0;
  for (const id of d.eskiSite ?? []) {
    const p = t.select({ src: P.extSource, removed: P.extRemovedAt }).from(P).where(eq(P.id, id)).get();
    if (!p || p.src !== 'laffogato' || p.removed == null) continue;
    t.update(P).set({ extRemovedAt: null, updatedAt: now }).where(eq(P.id, id)).run();
    eskiSite++;
  }
  return { urun, eskiSite };
}

interface KipYazimi {
  /** Önceden alınan yedeğin dosya adı */
  yedek?: string | null;
  /** Geri dönüşü kim yaptı (kasada elle: kişinin adı; yoksa panel) */
  kim?: string;
}

const geriDonusMetni = (r: TersEtiket) =>
  `${r.urun} ürün yeniden siteden eşitlenecek${r.eskiSite ? `, ${r.eskiSite} eski site ürününün işareti kalktı` : ''}; satırlar ve geçmiş satışlar aynı`;

/**
 * Kipi yazar (tek işlem, denetim kaydıyla). Kasa `panel`deyse önce aynı işlemde ters etiketleme yapılır: kip ve ürünlerin
 * kaynağı birlikte değişir ya da hiçbiri. Geri dönüşün kaydı (`gecis`) durum kartına düşer. Geri dönüşün ürün sayısını döner
 */
function kipYaz(kip: UygulananKip, now: number, o: KipYazimi = {}): TersEtiket | null {
  const fx = new Effects();
  const yedek = o.yedek ?? null;
  const d = oku();
  // Güvenli kip (bu sürümün tanımadığı kayıt): kip değişmez, ürün etiketlenmez
  if (bilinmeyenKip(d)) {
    console.warn(`[panel menü] kip değiştirilmedi: kayıttaki kip (${bilinmeyenKip(d)}) bu sürümde tanınmıyor`);
    return null;
  }
  const once = kipOf(d);
  const sonuc = tx((t) => {
    const r = once === 'panel' && kip !== 'panel' ? tersEtiketle(t, d, now) : null;
    const gecis: GecisKaydi | null = r ? { yon: 'geri', at: now, urun: r.urun, yeni: 0, eskiSite: r.eskiSite, yedek, kim: o.kim ?? PANEL_ADI } : null;
    yaz({ kip, kipAt: now, bekleyen: null, kipHata: null, eksik: [], ...(yedek ? { yedek } : {}), ...(gecis ? { gecis, eskiSite: [] } : {}) });
    const metin = r
      ? `Menünün kaynağı değişti: ${menuKaynagiMetni(kip, siteLinked())} (${PANEL_ADI}nden geri dönüş, ${o.kim ?? PANEL_ADI}). ${geriDonusMetni(r)}${yedek ? ` (önce yedek alındı: ${yedek})` : ''}`
      : kip === 'karma'
        ? `Menünün kaynağı değişti: ${menuKaynagiMetni('karma', siteLinked())}. ${PANEL_ADI}nde bu şubeye eklenen ürünler kasaya gelir; siteden gelen ürünler bugünkü gibi${yedek ? ` (önce yedek alındı: ${yedek})` : ''}`
        : `Menünün kaynağı değişti: ${menuKaynagiMetni('site', siteLinked())}. ${PANEL_ADI}nden ürün alınmaz; panelden gelmiş ürünler kasada olduğu gibi kalır`;
    fx.audit(t, { action: 'menu.kaynak', entity: 'settings', entityId: 'menu-kaynagi', message: metin, data: { kip, once, yedek, ...(r ? { geriDonus: r } : {}) } });
    return r;
  });
  fx.emit({ topic: 'sync', kind: 'panel.menu.kip' });
  if (sonuc) fx.emit({ topic: 'menu', kind: 'menu.synced' });
  fx.flush();
  // Siteden yeniden eşitlenecek ürünler 15 dakikalık yoklamayı beklemesin: site menüsü bir kez (hata atmaz)
  if (sonuc?.urun) void siteyiYenidenAl(now);
  return sonuc;
}

/**
 * Ters etiketlemeden sonra site menüsünün bir kez eşitlenmesi (site bağlıysa). Gün açıkken hemen (zamanlayıcılar
 * kapalıyken değil). Gün kapalıyken (gece; panelin istediği `karma`ya dönüş hep gece uygulanır) siteye istek GİTMEZ
 * (AGENTS.md kural 6, herkese açık menü gece hiç): gün açılınca bir kez ETag'siz eşitlenir (server/jobs.ts
 * `onSiteMenuChanged` › `menuDirty`, işaret eşitlemesinin gece kalıbı). Dönen: ne yapıldığı
 */
export async function siteyiYenidenAl(now: number): Promise<'yok' | 'gun-acilinca' | 'hemen'> {
  if (!siteLinked()) return 'yok';
  try {
    if (!getOpenDay(db)) {
      (await import('../jobs')).onSiteMenuChanged(now);
      return 'gun-acilinca';
    }
    if (posEnv(process.env, 'NO_JOBS') === '1') return 'yok';
    await (await import('./menu-sync')).runMenuSync({ apply: true, force: true, fresh: String(now) });
    return 'hemen';
  } catch (e) {
    console.warn('[panel menü] geri dönüşten sonra site menüsü alınamadı:', e instanceof Error ? e.message : e);
    return 'yok';
  }
}

/**
 * Panelin söylediği kipten kasanın yapacağı: `site` hemen (kasa `panel`deyse ters etiketlemeyle), `karma` gün kapanınca
 * (bekletilir; `panel`den dönüş ters etiketlemedir). `panel` burada UYGULANMAZ: geçiş `paneleGec`le olur (gün kapalıyken,
 * engel ve elle dönüşün kilidi yokken kasa kendisi, `otomatikTur`; ya da yetkili kullanıcı "Menüyü tamamen panelden al"la);
 * kasa zaten `panel`deyken panel yeniden `panel` derse bekleyen dönüş düşer
 */
function kipKarari(d: Durum, istenen: MenuKipi | null, now: number): Partial<Durum> {
  // Güvenli kip: panelin söylediği yalnız `istenen` olarak kaydedilir, uygulanmaz
  if (bilinmeyenKip(d)) return {};
  const kip = kipOf(d);
  if (istenen === 'site') {
    if (kip !== 'site') kipYaz('site', now);
    return { bekleyen: null, kipHata: null };
  }
  if (istenen === 'karma' && kip !== 'karma' && d.bekleyen !== 'karma') return { bekleyen: 'karma' };
  if (istenen === 'panel' && kip === 'panel' && d.bekleyen) return { bekleyen: null, kipHata: null };
  return {};
}

/**
 * Bağlantı sorusunun yanıtındaki `menu: { isaret, kaynak }` (panel `GET /api/panel/pos/baglanti`): şubenin menü işareti
 * ve kipi. Alan yoksa (eski ya da geri alınmış panel) kip değişmez ve menü ucuna gidilmez. İstek atmaz
 */
export function panelMenuHaber(json: unknown, now = Date.now()): void {
  const o = nesne(json);
  if (!o || o.ok !== true || !panelMenuBagli()) return;
  const d = oku();
  const menu = nesne(o.menu);
  if (!menu) {
    if (d.alan) yaz({ alan: false });
    return;
  }
  const istenen = menuKipiOku(menu.kaynak);
  const isaret = typeof menu.isaret === 'string' && MENU_ISARET_DESENI.test(menu.isaret) ? menu.isaret : null;
  const karar = kipKarari(d, istenen, now);
  yaz({ alan: true, istenen, ...(isaret ? { isaret } : {}), ...karar });
}

const yedekAdi = (dosya: string) => dosya.split(/[\\/]/).pop() ?? null;
const adliYedek = (label: string) => async () => (await import('../jobs')).backupNamed(label);

/**
 * Bekleyen kipi uygular: yalnız gün kapalıyken ve adlı yedek alındıktan sonra (`<önek>menu-kaynagi-oncesi-<an>.db`);
 * yedek alınamazsa geçiş yapılmaz, gün kapalıyken sonraki bağlantı sorusunda yeniden denenir. Kasa `panel`deyse bu
 * panelin istediği geri dönüştür: ters etiketleme kiple aynı işlemde
 */
export async function panelKipUygula(opts: { backup?: () => Promise<string>; now?: number } = {}): Promise<boolean> {
  if (oku().bekleyen !== 'karma' || !panelMenuBagli() || getOpenDay(db) || bilinmeyenKip(oku())) return false;
  let dosya: string;
  try {
    dosya = await (opts.backup ?? adliYedek('menu-kaynagi-oncesi'))();
  } catch (e) {
    console.warn('[panel menü] kip uygulanamadı, yedek alınamadı:', e instanceof Error ? e.message : e);
    yaz({ kipHata: 'Geçiş başlamadı: önce alınması gereken yedek yazılamadı (disk dolu olabilir). Gün kapalıyken yeniden denenecek' });
    return false;
  }
  // Yedek sürerken gün açıldıysa ya da panel vazgeçtiyse uygulanmaz
  if (oku().bekleyen !== 'karma' || getOpenDay(db)) return false;
  kipYaz('karma', opts.now ?? Date.now(), { yedek: yedekAdi(dosya) });
  return true;
}

// ─── Çekim ──────────────────────────────────────────────────────────────────

export interface PanelMenuSecenekleri {
  fetchImpl?: typeof signedFetch;
  backup?: () => Promise<string>;
  now?: number;
  /** Geçiş raporu için sitenin imzalı menü okuması (testler; varsayılan `fetchPanelMenu`) */
  siteOku?: () => Promise<PanelRead | null>;
}

export interface PanelMenuSonucu {
  durum: 'atlandi' | 'degismedi' | 'uygulandi' | 'kip' | 'hata';
  /** HTTP durumu (yanıt geldiyse) */
  status?: number;
  changes?: PanelMenuChange[];
  atlanan?: AtlananKalem[];
}

/** Bu süreçte bir çekim sonuçlandı mı (kasa yeniden başlayınca bir kez çekilir) */
let surecEsitlendi = false;
/** Gün açıldı, açılış çekimi henüz sonuçlanmadı */
let gunBekliyor = false;
let sonIstekAt = 0;
/** Panelin son hız sınırı (429): geldiği an ve `Retry-After`'ı (ms) */
let hizSiniri = { at: 0, ms: 0 };
let fiyatSayaci: NodeJS.Timeout | null = null;
let calisan: Promise<PanelMenuSonucu> | null = null;
/**
 * Tetik A: sitenin sürüm sinyalindeki son `panel` işareti ve son görüldüğü an (sitenin belirteci; panelin işaretiyle
 * karşılaştırılamaz)
 */
let siteIsareti: { deger: string; at: number } | null = null;
/**
 * Tetik B: Uzaktan itmesinin yanıtındaki son `menu` işareti (panelin işareti) ve ilk görüldüğü an. `cekti`: bu işareti
 * B'nin kendi tetiği çekti ve kasa onu bütünüyle uyguladı (yalnız o zaman A'nın aynı yazımdan gelen değişikliğini
 * açıklar; A'nın zaten çektiği işaretin itme yanıtındaki yankısı açıklamaz)
 */
let bulutIsareti: { deger: string; at: number; cekti: boolean } | null = null;
/**
 * A ya da B yeni bir işaret gördü, çekim henüz başlamadı (60 sn'lik aralık dolunca sonraki gözlemde çekilir). A'da `once`
 * değişmeden önceki son gözlem, `at` değişikliğin görüldüğü an (B'nin aynı değişikliği getirip getirmediğini anlamak için)
 */
interface Tetik {
  kaynak: 'site' | 'uzaktan';
  once: number;
  at: number;
}
let tetikBekliyor: Tetik | null = null;
/**
 * Son bütünüyle uygulanan tam liste (GEÇ-OTO): kendiliğinden rapor aynı işaretin listesini menü ucundan yeniden istemez
 * (yeni istek yok; yalnız sitenin imzalı menüsü bir kez ve raporun özeti)
 */
let sonListe: PanelMenuListesi | null = null;
/** B'nin A'yı açıklayabileceği en uzun ara: sinyalin 20 sn'lik turu ve payı */
const TETIK_ESI_MS = 25_000;

/** Testler ve kapanış için: bellekteki tetik durumu ve fiyat anı zamanlayıcısı sıfırlanır */
export function resetPanelMenu() {
  if (fiyatSayaci) clearTimeout(fiyatSayaci);
  fiyatSayaci = null;
  surecEsitlendi = false;
  gunBekliyor = false;
  sonIstekAt = 0;
  hizSiniri = { at: 0, ms: 0 };
  siteIsareti = null;
  bulutIsareti = null;
  tetikBekliyor = null;
  sonListe = null;
}

function hata(now: number, mesaj: string, status?: number, extra: Partial<Durum> = {}): PanelMenuSonucu {
  yaz({ lastCheckAt: now, lastError: mesaj, lastErrorAt: now, not: null, ...extra });
  return { durum: 'hata', ...(status ? { status } : {}) };
}

/** Çekim sonuçlandı (uygulandı, değişmedi ya da yeniden denenmeyecek): yeniden başlama ve gün açılışı çekimleri tamam */
function sonuclandi() {
  surecEsitlendi = true;
  gunBekliyor = false;
}

/** Panel yanıt veremeyince menünün akıbeti */
const MENU_BEKLER = 'kasa son menüyle sürüyor, panel açılınca menü yeniden alınacak';

function durumHatasi(res: { status: number; json: unknown; headers?: Headers }, now: number, sube: string, hedef: string | null): PanelMenuSonucu {
  const body = nesne(res.json) ?? {};
  const s = res.status;
  if (s === 404) {
    // Uç yok: eski panel ya da panel geri alındı. Kip değişmez, hata sayılmaz; seyrek yeniden denenir
    yaz({ lastCheckAt: now, lastError: null, retryAt: now + PANEL_MENU_YOK_MS, not: `${PANEL_ADI} menü göndermiyor (panel eski sürümde ya da menü ucu kapalı); kasa son menüyle sürüyor` });
    return { durum: 'hata', status: s };
  }
  if (s === 429) {
    const sn = Number(res.headers?.get('retry-after'));
    const bekle = Number.isFinite(sn) && sn > 0 ? Math.min(Math.max(sn * 1000, 10_000), 3600_000) : PANEL_MENU_HIZ_MS;
    hizSiniri = { at: now, ms: bekle };
    return hata(now, `${PANEL_ADI} çok sık soruldu; menü ${Math.ceil(bekle / 1000)} saniye sonra yeniden istenecek, kasa son menüyle sürüyor`, s, { retryAt: now + bekle });
  }
  if (s === 401) return hata(now, `${PANEL_ADI} kasanın anahtarını kabul etmedi; menü alınamadı. Yönetim › Bağlantı bilgileri’nde panel anahtarını ve kasa bilgisayarının saatini denetleyin`, s);
  if (s === 409) {
    const beklenen = typeof body.expected === 'string' && /^[\w-]{1,24}$/.test(body.expected) ? body.expected : null;
    return hata(now, `${PANEL_ADI} bu kasayı başka şubenin kasası olarak tanıyor (kasa: ${sube}${beklenen ? `, panel: ${beklenen}` : ''}); menü uygulanmadı. Bağlantı bilgileri’ndeki panel anahtarı bu şubenin olmalı`, s);
  }
  if (s >= 500) {
    // "Anahtar tanımlı değil" yalnız panel bu kasayı hiç kabul etmediyse söylenir; tanıdığı kasaya bu kodu kendi arızasında da
    // verir (server/sync/lafmaliyet.ts `panelKasayiTanidi`)
    if (anahtarTanimsiz(s, res.json)) return hata(now, `${PANEL_ADI}nde bu şubenin kasa anahtarı tanımlı değil; menü alınamadı, kasa son menüyle sürüyor`, s);
    if (body.error === 'not_configured') return hata(now, `${PANEL_ADI} şu an yanıt veremiyor ya da bu kasanın anahtarı panelden kaldırıldı; ${MENU_BEKLER}`, s);
    return hata(now, `${PANEL_ADI} şu an yanıt vermiyor (HTTP ${s}); ${MENU_BEKLER}`, s);
  }
  if (s === 400) {
    // İstek biçimi kabul edilmedi: aynı işaret için yeniden denenmez
    sonuclandi();
    const alan = typeof body.field === 'string' && /^[\w-]{1,40}$/.test(body.field) ? ` (alan: ${body.field})` : '';
    return hata(now, `${PANEL_ADI} menü isteğini kabul etmedi${alan}; kasa son menüyle sürüyor. AsilPOS güncel değilse güncelleyin`, s, hedef ? { gorulen: hedef } : {});
  }
  return hata(now, `${PANEL_ADI} menüyü veremedi (HTTP ${s}); kasa son menüyle sürüyor, sonraki soruda yeniden denenecek`, s);
}

/** Şubenin sıradaki fiyat anı kasanın saatiyle (panelin `now`'ıyla aradaki kayma kadar kaydırılır) ve payıyla; yoksa null */
function fiyatAni(liste: PanelMenuListesi, now: number): number | null {
  const at = Date.parse(liste.nextPriceAt ?? '');
  if (!Number.isFinite(at)) return null;
  const panelNow = Date.parse(liste.now ?? '');
  const kayma = Number.isFinite(panelNow) && Math.abs(now - panelNow) <= SAAT_KAYMASI_MS ? now - panelNow : 0;
  return at + kayma + PANEL_MENU_FIYAT_GECIKME_MS;
}

function uyariMetni(atlanan: AtlananKalem[]): string {
  const ornek = atlanan.slice(0, 3).map((a) => `${a.ad ?? (a.id ? `kalem ${a.id}` : 'adsız kalem')}: ${a.neden}`);
  return `${atlanan.length} kalem eksik ya da bozuk geldi, atlandı (${ornek.join('; ')}${atlanan.length > ornek.length ? '; …' : ''}). Öteki ürünler eşitlendi; ${PANEL_ADI}nde ürünü denetleyin`;
}

function denetimMetni(r: PanelMenuUygulama): string {
  const say = (kind: PanelMenuChange['kind']) => r.changes.filter((c) => c.kind === kind).length;
  const parcalar = [
    r.created && `${r.created} yeni`,
    say('fiyat') + say('boy') + say('liste') && `${say('fiyat') + say('boy') + say('liste')} fiyat`,
    say('ad') && `${say('ad')} ad`,
    say('kdv') && `${say('kdv')} KDV`,
    say('magaza') && `${say('magaza')} mağaza bilgisi`,
    say('kategori') && `${say('kategori')} kategori`,
    r.baglananlar.length && `${r.baglananlar.length} ürün panele bağlandı`,
    r.removed && `${r.removed} menüden kaldırıldı`,
    r.restored && `${r.restored} yeniden menüde`,
  ].filter(Boolean);
  // Fiyat değişikliği eski → yeni tutarla (AGENTS.md kural 4); uzun listede ilk beşi, tamamı kaydın ayrıntısında
  const fiyatlar = r.changes.filter((c) => c.kind === 'fiyat' || c.kind === 'boy' || c.kind === 'liste');
  const ornek = fiyatlar.slice(0, 5).map((c) => `${c.name} ${c.detail}`);
  return `Menü ${PANEL_ADI}nden eşitlendi: ${r.changes.length} değişiklik (${parcalar.join(', ')})${ornek.length ? `; fiyat: ${ornek.join(', ')}${fiyatlar.length > ornek.length ? ' …' : ''}` : ''}`;
}

/** Durum kartının uyarısı: atlanan kalemler ve mağaza kasasında yazılamayan mağaza bilgileri (KP-22a); yoksa null */
function uyariOf(liste: PanelMenuListesi, r: PanelMenuUygulama): string | null {
  const parcalar = [liste.atlanan.length ? uyariMetni(liste.atlanan) : null, magazaUyarisi(liste.magaza?.bozuk ?? [], r.cakismalar)].filter((x): x is string => !!x);
  return parcalar.length ? parcalar.join('. ') : null;
}

/**
 * Uygulamanın mağaza kaydı (KP-22a), ürünlerle aynı işlemde: bütünüyle uygulanan işaretin izi ve süren çakışmalar; yeni
 * çıkan çakışma denetim kaydına uyarı olarak yazılır. Çakışma sürerken iz yazılmaz: kodu tutan ürün kasada değişince panelin
 * işareti değişmez, koşullu istek 304 alırdı; koşulsuz çekim kodu o zaman yazar. Kafe kasasında iki alan da kayda girmez
 */
function magazaKaydi(t: Tx, fx: Effects, d: Durum, liste: PanelMenuListesi, r: PanelMenuUygulama, tamam: boolean): Pick<Durum, 'magazaIzi' | 'magazaCakisma'> {
  if (!liste.magaza) return { magazaIzi: undefined, magazaCakisma: undefined };
  for (const b of r.baglananlar) fx.audit(t, { action: 'menu.baglandi', entity: 'product', entityId: b.productId, severity: 'uyari', message: baglandiMetni(b), data: { kaynak: 'panel', extId: b.extId, kod: b.kod, eski: b.eski, yeni: b.yeni } });
  const bilinen = new Set(d.magazaCakisma ?? []);
  const yeni = r.cakismalar.filter((c) => !bilinen.has(cakismaIzi(c)));
  if (yeni.length) fx.audit(t, { action: 'menu.sync', severity: 'uyari', message: cakismaDenetimi(yeni), data: { kaynak: 'panel', isaret: liste.isaret, cakismalar: yeni.slice(0, 100) } });
  return {
    magazaIzi: r.cakismalar.length ? undefined : tamam ? (magazaIziOf(liste.isaret) ?? undefined) : d.magazaIzi,
    magazaCakisma: r.cakismalar.length ? r.cakismalar.map(cakismaIzi) : undefined,
  };
}

function istek(d: Durum, sube: string, after: string | null, opts: PanelMenuSecenekleri, kosullu = true) {
  const url = new URL('/api/panel/pos/menu', env.lafmaliyetUrl);
  url.searchParams.set('sube', sube);
  if (after) url.searchParams.set('after', after);
  // Kasanın raporu: son bütünüyle uyguladığı işaret ve kipi (panel şubenin satırına yazar)
  if (d.uygulanan) url.searchParams.set('uygulanan', d.uygulanan);
  url.searchParams.set('kip', kipOf(d));
  // Koşullu istek: işaret aynıysa 304 (sayfanın devamı koşulsuz istenir). Geçiş raporu listenin tamamını ister
  const headers: Record<string, string> = kosullu && !after && d.uygulanan ? { 'if-none-match': `"${d.uygulanan}"` } : {};
  return (opts.fetchImpl ?? signedFetch)(env.lafmaliyetToken, 'GET', url, undefined, 10_000, headers);
}

type Yanit = Awaited<ReturnType<typeof signedFetch>>;
/** Menü ucundan listenin tamamı (sayfalarıyla) ya da neden alınamadığı. Durum yazmaz */
type Alinan = { tur: 'liste'; liste: PanelMenuListesi } | { tur: '304' } | { tur: 'durum'; res: Yanit } | { tur: 'ag'; sure: boolean } | { tur: 'hata'; hata: string };
/** Yanıt süresi doldu: internet var, panel yanıt vermiyor */
const sureDoldu = (e: unknown) => e instanceof Error && (e.name === 'TimeoutError' || e.name === 'AbortError');

async function listeyiAl(d: Durum, sube: string, opts: PanelMenuSecenekleri, kosullu: boolean): Promise<Alinan> {
  let res: Yanit;
  try {
    res = await istek(d, sube, null, opts, kosullu);
  } catch (e) {
    // Hata nesnesi iletiye girmez (adres taşıyabilir)
    return { tur: 'ag', sure: sureDoldu(e) };
  }
  if (res.status === 304) return { tur: '304' };
  if (res.status !== 200) return { tur: 'durum', res };
  const ilk = panelMenuOku(res.json, sube);
  if (!ilk.ok) return { tur: 'hata', hata: ilk.hata };
  let liste = ilk.liste;
  // Emniyet sınırını (2.000 kalem) aşan şube: liste `after` ile sürdürülür; tamamlanmadan hiçbir ürün kaldırılmaz
  for (let sayfa = 1; !liste.complete && liste.nextAfter && liste.kaynak !== 'site' && sayfa < SAYFA_SINIRI; sayfa++) {
    let r: Yanit;
    try {
      r = await istek(d, sube, liste.nextAfter, opts, kosullu);
    } catch (e) {
      return { tur: 'ag', sure: sureDoldu(e) };
    }
    if (r.status !== 200) return { tur: 'durum', res: r };
    const s = panelMenuOku(r.json, sube);
    if (!s.ok) return { tur: 'hata', hata: s.hata };
    if (s.liste.isaret !== liste.isaret || s.liste.kaynak !== liste.kaynak) return { tur: 'hata', hata: `Menü alınırken ${PANEL_ADI}nde değişti; sonraki soruda yeniden alınacak` };
    liste = {
      ...s.liste,
      categories: new Map([...liste.categories, ...s.liste.categories]),
      items: [...liste.items, ...s.liste.items.filter((i) => !liste.gorulenler.includes(i.id))],
      gorulenler: [...new Set([...liste.gorulenler, ...s.liste.gorulenler])],
      kimliksiz: liste.kimliksiz + s.liste.kimliksiz,
      atlanan: [...liste.atlanan, ...s.liste.atlanan],
      ...(liste.magaza && s.liste.magaza ? { magaza: { bozuk: [...liste.magaza.bozuk, ...s.liste.magaza.bozuk] } } : {}),
    };
  }
  return { tur: 'liste', liste };
}

const barIstasyonu = () => db.select().from(schema.stations).where(eq(schema.stations.active, true)).all().find((s) => s.kind === 'bar')?.id ?? null;

async function cek(opts: PanelMenuSecenekleri): Promise<PanelMenuSonucu> {
  const now = opts.now ?? Date.now();
  const sube = kasaSubesi();
  const d = oku();
  const kip = kipOf(d);
  // A ya da B'nin bekleyen tetiği bu çekimle karşılanır; sonuç ne olursa olsun yeniden denenmez (başarısız çekimde
  // yeniden deneme bugünkü kuralla: bağlantı sorusunun işareti, tetik C). Çekim sürerken gelen yeni tetik ayrıca kalır
  const tuketilen = tetikBekliyor;
  tetikBekliyor = null;
  if (!panelMenuBagli() || !sube || kip === 'site' || bilinmeyenKip(d)) return { durum: 'atlandi' };
  sonIstekAt = now;
  // Bağlantı yanıtının işareti: çekim sonuçlanınca bu işaret görülmüş sayılır (aynı işaret ikinci kez çekilmez)
  const hedef = d.isaret ?? null;
  // Oran listesi uygulanan işaretinkinden farklıysa (KP-6a) ya da mağaza kasasında o liste mağaza alanlarıyla okunmadıysa
  // (KP-22a) koşulsuz: işaret aynı olsa da liste yeniden değerlendirilir
  const alinan = await listeyiAl(d, sube, opts, vergiUyar(d) && magazaUyar(d));
  if (alinan.tur === 'ag' && alinan.sure) return hata(now, `${PANEL_ADI} şu an yanıt vermiyor; ${MENU_BEKLER}`);
  if (alinan.tur === 'ag') return hata(now, `${PANEL_ADI}ne ulaşılamadı; kasa son menüyle sürüyor, internet gelince yeniden alınacak`);
  if (alinan.tur === 'hata') return hata(now, alinan.hata, 200);
  if (alinan.tur === 'durum') return durumHatasi(alinan.res, now, sube, hedef);
  if (alinan.tur === '304') {
    sonuclandi();
    // Kaçan fiyat anı bir kez denendi: yeni an bir sonraki 200 yanıtında okunur
    yaz({ gorulen: hedef, lastCheckAt: now, lastSuccessAt: now, lastError: null, not: null, retryAt: 0, ...(d.nextPriceAt && d.nextPriceAt <= now ? { nextPriceAt: null } : {}) });
    return { durum: 'degismedi', status: 304 };
  }
  const liste = alinan.liste;
  // Çekim sürerken kip değiştiyse (bağlantı sorusu şubenin siteye alındığını söyledi, geçiş ya da geri dönüş oldu)
  // liste uygulanmaz
  if (kipOf(oku()) !== kip) return { durum: 'atlandi' };
  if (liste.kaynak === 'site') {
    // Panel şubeyi siteye aldı: hiçbir ürün yazılmaz, kaldırılmaz; kasa yalnız kipi öğrenir ve istekleri keser (kasa
    // `panel`deyse önce ters etiketleme: ürünler yeniden siteden eşitlenir)
    sonuclandi();
    kipYaz('site', now);
    yaz({ istenen: 'site', lastCheckAt: now, lastSuccessAt: now, lastError: null, not: null, retryAt: 0 });
    return { durum: 'kip', status: 200 };
  }
  for (const a of liste.atlanan.slice(0, 20)) console.warn(`[panel menü] kalem atlandı: kimlik=${a.id ?? '-'} neden=${a.neden}`);
  for (const b of liste.magaza?.bozuk.slice(0, 20) ?? []) console.warn(`[panel menü] mağaza bilgisi yazılmadı: kimlik=${b.id} neden=${b.neden}`);
  const barStationId = barIstasyonu();
  // `panel`deki kasaya panel `karma` derse dönüş gün kapanınca (bekletilir); `karma`daki kasa `panel`e burada geçmez (gün kapalıyken `otomatikTur` › `paneleGec`)
  const karar = kipKarari(oku(), liste.kaynak, now);
  const fx = new Effects();
  let r: PanelMenuUygulama;
  try {
    r = tx((t) => {
      const u = applyPanelMenu(t, liste, { now, oncekiEksik: d.eksik ?? [], barStationId, kip });
      if (u.changes.length) fx.audit(t, { action: 'menu.sync', message: denetimMetni(u), data: { kaynak: 'panel', isaret: liste.isaret, changes: u.changes.slice(0, 100) } });
      // Kaldırma adayı ya da tamamlanmamış liste varken işaret uygulanmış sayılmaz: sonraki soruda bir kez daha çekilir
      const tamam = liste.complete && u.eksik.length === 0;
      // Durum ürünlerle aynı işlemde: yazım yarıda kesilirse işaret de ilerlemez
      yaz({
        istenen: liste.kaynak,
        uygulanan: tamam ? liste.isaret : (d.uygulanan ?? null),
        gorulen: tamam ? hedef : (d.gorulen ?? null),
        ...(tamam ? { vergi: vergiKaydi() } : {}),
        ...magazaKaydi(t, fx, d, liste, u, tamam),
        eksik: u.eksik,
        lastCheckAt: now,
        lastSuccessAt: now,
        lastError: null,
        lastChanges: u.changes.length,
        not: null,
        uyari: uyariOf(liste, u),
        retryAt: 0,
        nextPriceAt: fiyatAni(liste, now),
        ...karar,
      });
      return u;
    });
  } catch (e) {
    console.error('[panel menü] menü yazılamadı:', e instanceof Error ? e.message : e);
    return hata(now, 'Menü kasaya yazılamadı; eski menü olduğu gibi duruyor, sonraki soruda yeniden denenecek', 200);
  }
  sonuclandi();
  bulutUygulandi(tuketilen);
  sonListe = liste.complete && r.eksik.length === 0 ? liste : null;
  if (r.writes) {
    console.log(`[senkron] ${PANEL_ADI} menüsü uygulandı: ${r.changes.length} değişiklik`);
    fx.emit({ topic: 'menu', kind: 'menu.synced' });
  }
  fx.flush();
  // Mağaza stok belgesi (KP-16b): ürünü kasada olmayan belge bekliyorsa liste bir kez yeniden (yoksa hiçbir şey)
  if (r.writes) void import('./stok-belgesi').then((m) => m.stokBelgeTetik('menu')).catch(() => undefined);
  return { durum: r.writes ? 'uygulandi' : 'degismedi', status: 200, changes: r.changes, atlanan: liste.atlanan };
}

/**
 * Menü ucuna yeniden gidilebilmesine kalan süre (ms): istekler arası 60 sn ve panelin `Retry-After`'ı. Kasanın saati geri
 * alındıysa eski istek ileride kalır, beklenmez
 */
export const panelMenuKalan = (now: number) => Math.max(0, PANEL_MENU_MIN_MS - Math.abs(now - sonIstekAt), hizSiniri.ms - Math.abs(now - hizSiniri.at));

/** Menüyü panelden çeker ve uygular (aynı anda tek çekim). Kip `site` ise ya da panel bağlı değilse istek gitmez */
export function panelMenuEsitle(opts: PanelMenuSecenekleri = {}): Promise<PanelMenuSonucu> {
  if (calisan) return calisan;
  const job = cek(opts).finally(() => {
    calisan = null;
  });
  calisan = job;
  return job;
}

/**
 * Şimdi çekim gerekiyor mu; gerekiyorsa nedeni. Hiçbir istek atmaz. Sırasıyla: panel bağlı, kip `karma` ya da `panel`, son bağlantı
 * yanıtında `menu` alanı var (yoksa panel eski), gün açık, geri çekilme süresi doldu, son istekten 60 sn geçti; sonra
 * kasa yeniden başladı, gün açıldı, şubenin fiyat anı geldi ya da bağlantı yanıtının işareti uygulanandan farklı. Gün
 * kapalıyken yalnız ürünü kasada olmayan stok belgesi beklerken (`eksikSayim`: biten sayımda öyle ürün var) ve yalnız işaret için
 */
export function panelMenuGerekli(now = Date.now(), eksikSayim = false): 'yeniden-baslama' | 'gun-acilisi' | 'fiyat-ani' | 'isaret' | 'tetik' | null {
  if (!panelMenuBagli()) return null;
  const d = oku();
  if (kipOf(d) === 'site' || !d.alan || bilinmeyenKip(d)) return null;
  const isaretDegisti = !!d.isaret && d.isaret !== d.uygulanan && d.isaret !== d.gorulen;
  const gunAcik = !!getOpenDay(db);
  if (!gunAcik && !(isaretDegisti && (eksikSayim || urunuEksikBelgeVar()))) return null;
  if (now < (d.retryAt ?? 0) || now - sonIstekAt < PANEL_MENU_MIN_MS) return null;
  if (!gunAcik) return 'isaret';
  if (!surecEsitlendi) return 'yeniden-baslama';
  if (gunBekliyor) return 'gun-acilisi';
  if (d.nextPriceAt && now >= d.nextPriceAt) return 'fiyat-ani';
  if (isaretDegisti) return 'isaret';
  if (tetikBekliyor && tetikKarsilandi(d, tetikBekliyor)) tetikBekliyor = null;
  if (tetikBekliyor) return 'tetik';
  return null;
}

/**
 * Çekim işareti bütünüyle uyguladı: B'nin işareti buysa (1) çekimi B'nin kendi tetiği başlattıysa işaret "B'nin çektiği"
 * sayılır (A'nın aynı yazımdan gelen değişikliğini açıklayabilir); (2) çekim sürerken B'nin aynı işaretle kurduğu tetik
 * düşer (önce A çekti, B aynı işareti getirdi: ikinci, 304'lük istek gitmez)
 */
function bulutUygulandi(tuketilen: Tetik | null) {
  if (!bulutIsareti || bulutIsareti.deger !== oku().uygulanan) return;
  if (tuketilen?.kaynak === 'uzaktan') bulutIsareti.cekti = true;
  if (tetikBekliyor?.kaynak === 'uzaktan') tetikBekliyor = null;
}

/** Bekleyen tetiğin değişikliği zaten uygulandı mı: B'nin işareti uygulanmış ya da A'nınkini B'nin çekimi getirmiş */
function tetikKarsilandi(d: Durum, t: Tetik): boolean {
  if (t.kaynak === 'uzaktan') return !!bulutIsareti && bulutIsareti.deger === d.uygulanan;
  return bulutAciklar(d, t);
}

/**
 * A'nın değişikliğini B zaten getirdi mi: B yeni bir işareti A'nın önceki gözleminden sonra ve değişikliği görmesinden en
 * çok 25 sn önce getirdi, o işareti B'nin kendi tetiği çekti ve kasa onu bütünüyle uyguladı (`cekti`). A'nın zaten çektiği
 * işaretin itme yanıtındaki yankısı A'nın sonraki değişikliğini açıklamaz: o yeni bir yazımdır, çekilir. Panel menüyü yazınca siteye ve Uzaktan'a birlikte haber verir;
 * B'nin çekimi o yazımı almışsa A'nın aynı yazımdan gelen değişikliği ikinci (304) bir çekime dönüşmez. O kısa arada ikinci
 * bir yazım olduysa B onu sonraki itmede (en geç 5 dk), olmazsa bağlantı sorusu (C, en geç 10 dk) getirir
 */
function bulutAciklar(d: Durum, t: Tetik): boolean {
  if (t.kaynak !== 'site' || !bulutIsareti?.cekti || bulutIsareti.deger !== d.uygulanan) return false;
  return bulutIsareti.at >= t.once && bulutIsareti.at <= t.at && t.at - bulutIsareti.at <= TETIK_ESI_MS;
}

/**
 * Uzaktan itmesinde söylenecek şube (tetik B): kasa menüyü panelden alıyorsa (`karma`, `panel`) kasanın şubesi, değilse
 * null (alan gönderilmez, bulut işaret okumaz)
 */
export function panelMenuItmeSubesi(): string | null {
  return panelMenuKipi() === 'site' ? null : kasaSubesi();
}

/** Sitenin belirteci (sitenin `newChangeMarker`'ı: zaman ve rastgele, base36); başka biçim yok sayılır */
const SITE_ISARETI = /^[A-Za-z0-9._:-]{1,120}$/;

/**
 * Tetik A ve B (tasarım §3.5; docs/03-ENTEGRASYON.md §4e "İstek ve tetik"). İstek atmaz; çekim gerekiyorsa menü turunu
 * başlatır (`panelMenuTuru`: 60 sn aralığı, gün açık, tek uçuş, koşullu istek).
 *
 * - `site`: sitenin sürüm sinyalindeki `panel` (laffogato `GET /api/pos/orders/version`; panel menüyü yazınca siteye
 *   `POST /api/panel/menu/mark` atar). Sitenin kendi belirtecidir: ilk görülen değer yalnız kaydedilir (kasa yeniden
 *   başlayınca zaten bir kez çeker), sonra değişince tetik.
 * - `uzaktan`: AsilPOS Uzaktan'a canlı özet itmesinin yanıtındaki `menu` (panelin işareti, `"<n>.<p>"`). Kasanın bütünüyle
 *   uyguladığı işaretse bir şey yapılmaz; değilse ve bu değer daha önce görülmediyse tetik (işaret başına bir kez).
 *
 * Alan yoksa (eski site, eski bulut, panel işaret göndermiyor) ya da biçimi tanınmıyorsa hiçbir şey olmaz: kasa bugünkü
 * gibi bağlantı sorusundan (tetik C) öğrenir. Aynı değişikliği A ve B birlikte getirse de tek çekim: tur tek uçuştur ve
 * istekler arası 60 sn; B'nin işareti o çekimle uygulanmışsa yok sayılır. Aralık dolmadan gelen tetik bekler, sonraki
 * gözlemde (sinyal 20 sn, itme en geç 5 dk) çekilir: art arda değişiklikler sonda tek çekimde toplanır
 */
export function panelMenuTetik(kaynak: 'site' | 'uzaktan', deger: unknown, opts: PanelMenuSecenekleri = {}): Promise<PanelMenuSonucu | null> {
  try {
    const now = opts.now ?? Date.now();
    if (kaynak === 'site') {
      if (typeof deger === 'string' && SITE_ISARETI.test(deger)) {
        // İlk görülen değer yalnız kaydedilir. B'nin bekleyen tetiği koşulsuzdur, A onu ezmez; A zaten bekliyorsa ilk
        // değişikliğin önceki gözlemi kalır (B ancak ondan sonra geldiyse ikisini de açıklar)
        if (siteIsareti && deger !== siteIsareti.deger && tetikBekliyor?.kaynak !== 'uzaktan') tetikBekliyor = { kaynak: 'site', once: tetikBekliyor?.once ?? siteIsareti.at, at: now };
        siteIsareti = { deger, at: now };
      }
    } else if (typeof deger === 'string' && MENU_ISARET_DESENI.test(deger) && deger !== bulutIsareti?.deger) {
      bulutIsareti = { deger, at: now, cekti: false };
      if (deger !== oku().uygulanan) tetikBekliyor = { kaynak: 'uzaktan', once: 0, at: now };
    }
    // Kip `site` iken ya da panel bağlı değilken yalnız kaydedilir, tetik bekletilmez (menü ucuna istek gitmez). B'nin
    // zaten getirdiği değişiklik de beklemez
    if (!panelMenuBagli() || panelMenuKipi() === 'site' || (tetikBekliyor && tetikKarsilandi(oku(), tetikBekliyor))) tetikBekliyor = null;
  } catch (e) {
    console.warn('[panel menü] tetik okunamadı:', e instanceof Error ? e.message : e);
    return Promise.resolve(null);
  }
  return tetikBekliyor ? tetikTuru(opts) : Promise.resolve(null);
}

/**
 * Tetiğin turu: `panelMenuTuru`'nun çekim kısmı. Bekleyen kipi uygulamaz (yedek ve kip yalnız bağlantı sorusunun ve gün
 * kapanışının işi); hiçbir hata dışarı çıkmaz
 */
async function tetikTuru(opts: PanelMenuSecenekleri): Promise<PanelMenuSonucu | null> {
  try {
    const now = opts.now ?? Date.now();
    if (!panelMenuGerekli(now)) return null;
    const r = await panelMenuEsitle(opts);
    fiyatSayaciKur(now);
    // GEÇ-OTO: başarılı çekimden sonra panelin işareti son kendiliğinden raporunkinden farklıysa rapor
    if (r.durum === 'uygulandi' || r.durum === 'degismedi') await otomatikTur(opts);
    return r;
  } catch (e) {
    console.error('[panel menü] tetik turu tamamlanamadı:', e instanceof Error ? e.message : e);
    return null;
  }
}

/** Menü ucuna şimdi gidilebilir mi: panel menü veriyor, kip onu alıyor, aralık ve bekleme dolmuş */
function cekilebilir(now: number): boolean {
  const d = oku();
  return panelMenuBagli() && kipOf(d) !== 'site' && !!d.alan && !bilinmeyenKip(d) && now >= (d.retryAt ?? 0) && panelMenuKalan(now) === 0;
}

/**
 * Biten sayımda kasada olmayan ürün var, sonucu birazdan hesaplanacak (server/sync/stok-belgesi.ts): süren çekim beklenir;
 * yoksa ve panelin işareti uygulanandan farklıysa liste bir kez çekilir, gün kapalıyken de. Çekim gerekmiyorsa, aralık ya da
 * bekleme dolmadıysa hemen döner. `kullanici`: turu kullanıcı başlattı (Yönetim › Stok açıldı ya da "Panelden belgeleri
 * al"); kasa işareti on dakikada bir duyduğundan yeni işaret beklenmez, değişmemiş liste 304'tür. Hata dışarı çıkmaz:
 * sayım ürünsüz de sonuçlanır
 */
export async function sayimdanOnceUrunler(kullanici: boolean, opts: PanelMenuSecenekleri = {}): Promise<void> {
  try {
    const now = opts.now ?? Date.now();
    if (!calisan && !panelMenuGerekli(now, true) && !(kullanici && cekilebilir(now))) return;
    await panelMenuEsitle(opts);
    fiyatSayaciKur(now);
  } catch (e) {
    console.error('[panel menü] sayımdan önce ürünler alınamadı:', e instanceof Error ? e.message : e);
  }
}

/** Şubenin sıradaki fiyat anına tek çekim (gün açıkken, 24 saat içindeyse); zamanlayıcılar kapalıyken kurulmaz */
function fiyatSayaciKur(now: number) {
  if (fiyatSayaci) clearTimeout(fiyatSayaci);
  fiyatSayaci = null;
  if (posEnv(process.env, 'NO_JOBS') === '1') return;
  const d = oku();
  if (panelMenuKipi() === 'site' || !d.nextPriceAt || !getOpenDay(db)) return;
  const bekle = d.nextPriceAt - now;
  if (bekle > FIYAT_UFKU_MS) return;
  fiyatSayaci = setTimeout(
    () => {
      fiyatSayaci = null;
      void panelMenuTuru();
    },
    Math.max(0, bekle) + 250,
  );
}

/**
 * Tetik turu: bağlantı sorusundan sonra, gün açılınca ve fiyat anında çağrılır. Bekleyen kipi (gün kapalıysa) uygular,
 * çekim gerekiyorsa bir kez çeker. Hiçbir hata dışarı çıkmaz: kasa ve satış bu turu beklemez
 */
export function panelMenuTuru(opts: PanelMenuSecenekleri = {}): Promise<PanelMenuSonucu | null> {
  const tur = panelMenuTuruIc(opts);
  surenTurlar.add(tur);
  void tur.finally(() => surenTurlar.delete(tur));
  return tur;
}

/** Arka planda başlamış (`void panelMenuTuru()`) turlar */
const surenTurlar = new Set<Promise<unknown>>();

/** Süren turların hepsi bitince (testler: önceki denemenin arka plan turu sonrakinin kilidini tutmasın) */
export async function panelMenuTurlariBitti(): Promise<void> {
  while (surenTurlar.size) await Promise.allSettled([...surenTurlar]);
}

async function panelMenuTuruIc(opts: PanelMenuSecenekleri): Promise<PanelMenuSonucu | null> {
  try {
    if (!panelMenuBagli()) return null;
    await panelKipUygula(opts);
    const now = opts.now ?? Date.now();
    let r: PanelMenuSonucu | null = null;
    if (panelMenuGerekli(now)) {
      r = await panelMenuEsitle(opts);
      fiyatSayaciKur(now);
    }
    // GEÇ-OTO: geçiş döneminde rapor ve (gün kapalıyken) geçiş; kip `site` iken hiçbir şey yapmaz, istek atmaz
    await otomatikTur(opts);
    return r;
  } catch (e) {
    console.error('[panel menü] tur tamamlanamadı:', e instanceof Error ? e.message : e);
    return null;
  }
}

/**
 * Gün kapandı (server/jobs.ts `onJobEvent`): önce panelin istediği bekleyen kip (`panelKipUygula`), SONRA kendiliğinden
 * geçiş (panel `panel` istiyorsa, engel yoksa; saatlik aralığı beklemez). Hata dışarı çıkmaz
 */
export async function onPanelMenuDayClosed(opts: PanelMenuSecenekleri = {}): Promise<void> {
  try {
    await panelKipUygula(opts);
  } catch (e) {
    console.error('[panel menü] kip uygulanamadı', e instanceof Error ? e.message : e);
  }
  await otomatikTur(opts, { gunKapandi: true });
}

/** Gün açıldı: gece çekilmeyen menü bir kez (koşullu) */
export function onPanelMenuDayOpened(opts: PanelMenuSecenekleri = {}): Promise<PanelMenuSonucu | null> {
  gunBekliyor = true;
  return panelMenuTuru(opts);
}

// ─── Geçiş: kuru çalıştırma, yeniden etiketleme, geri dönüş ─────────────────

/** Raporun planı: hangi site ürünü hangi panel kalemine bağlanır, hangi eski site ürünü menüden kaldırılmış sayılır */
interface GecisPlani {
  rapor: GecisRaporu;
  eslesme: { urunId: string; kalem: PanelKalemi }[];
  eskiSite: string[];
}

const TUR_SIRASI: GecisSatiri['tur'][] = ['cakisan', 'ikiz', 'kasada-var', 'alan-farki', 'panelde-var', 'eski-site', 'yerel', 'eslesen'];
const boy = (k: number | null) => (k ? tl(k) : 'yok');

/**
 * Sitenin imzalı menü okuması (`GET /api/panel/menu`; sitedeki her kalem, Tükendi olanlar dahil): kasada kapalı duran
 * site ürününün sitede hâlâ durup durmadığını söyler. `items` null ise okunamadı (`neden` insan diliyle)
 */
export interface SiteListesi {
  items: PanelMenu | null;
  neden: string;
}

/**
 * Kuru çalıştırma ve geçiş için sitenin imzalı menüsü, bir kez (düğmeyle; otomatik istek değil, AGENTS.md kural 6).
 * Hata atmaz: okunamazsa kasada kapalı duran site ürünleri "eski" sayılmaz, geçişi engeller
 */
async function siteListesi(opts: PanelMenuSecenekleri): Promise<SiteListesi> {
  if (!siteSigned()) return { items: null, neden: 'sitenin menüsü okunamıyor (site bağlantısı ya da anahtarı kurulmamış)' };
  try {
    const r = await (opts.siteOku ?? fetchPanelMenu)();
    if (!r) return { items: null, neden: 'sitenin menüsü okunamıyor (site anahtarı kurulmamış)' };
    // Boş ya da kısmen bozuk okuma (kimliği ya da Satışta bilgisi okunamayan kalem; `tam` false) okunamadı sayılır (K4b):
    // listede görünmeyen kapalı ürün "eski site ürünü" sayılıp menüden kaldırılmasın, geçişi engellesin
    if (!r.tam) return { items: null, neden: r.items.size ? 'sitenin menüsü eksik okundu (okunamayan kalem var)' : 'sitenin menüsü boş geldi' };
    return { items: r.items, neden: '' };
  } catch (e) {
    return { items: null, neden: `sitenin menüsü okunamadı (${e instanceof Error ? e.message : String(e)})` };
  }
}

/**
 * Kasanın ürünlerini panelin listesiyle karşılaştırır (tasarım §5.3); HİÇBİR ŞEY YAZMAZ. Eşleşme site kimliğiyle:
 * kasadaki site ürününün `site_menu_id`'si ↔ panel kaleminin `siteMenuId`'si. Ürünler adla birleştirilmez.
 *
 * Engelleyenler: aynı site kalemi iki panel kaleminde ya da iki üründe (çakışan); eşleşen üründe fiyat, L ya da KDV farkı;
 * panelin bu şubeye listesinde olmayan (ya da panelde menüden kaldırılmış) site ürünü: kasada satışta olan, ya da kasada
 * kapalı (Tükendi, porsiyonu bitmiş) ama sitenin menüsünde hâlâ duran ya da durup durmadığı bilinmeyen (site okunamadı);
 * panelin kipi `site`; tam gelmeyen liste; bozuk kalem. Uyarı: ad ve kategori farkı. Bilgi: panelde olup kasada olmayan
 * (geçişte açılır), eski site ürünü (kasada kapalı VE sitenin listesinden düşmüş: imzalı okumada yok ya da `onMenu:
 * false`; yeniden etiketlenmez, menüden kaldırılmış sayılır), yerel ürünler. Kasanın Tükendi'si gün kapanınca
 * sıfırlanmadığı için "kasada kapalı" tek başına eski ürün demek değildir
 */
export function gecisPlani(t: Tx | DB, liste: PanelMenuListesi, kip: UygulananKip, now: number, site: SiteListesi): GecisPlani {
  const P = schema.products;
  const C = schema.categories;
  const urunler = t.select().from(P).all();
  const kategoriler = t.select().from(C).all();
  const kategoriAdi = new Map(kategoriler.map((c) => [c.id, c.name]));
  const siteKategorisi = new Map(kategoriler.filter((c) => c.extSource === 'laffogato' && c.extKey).map((c) => [c.extKey!, c]));
  const panelKategorisi = new Map(kategoriler.filter((c) => c.extSource === 'panel' && c.extKey).map((c) => [c.extKey!, c]));
  const satirlar: GecisSatiri[] = [];
  const sayilar: GecisRaporu['sayilar'] = { eslesen: 0, alanFarki: 0, kasadaVar: 0, eskiSite: 0, paneldeVar: 0, cakisan: 0, yerel: 0, zatenPanel: 0 };
  const kapaliL = boyKapali(t);
  // Görünen yerel ürünün siteli/panelli ikizi (MARINA-İKİZ, shared/menu-ikiz.ts): kasa yerel kopyayı satmayı sürdürür,
  // panelin fiyatı ona hiç gelmez. Geçişi engeller; yerel kopya gizlenince (Uzaktan › "Yerel ikizler") engel kalkar
  const ikizi = new Map(
    ikizCiftleri(urunler.map((p) => ({ id: p.id, name: p.name, extSource: p.extSource ?? null, extRemovedAt: p.extRemovedAt ?? null, hidden: p.hidden, price: p.price, priceL: p.priceL ?? null })))
      .filter((c) => !c.yerel.hidden)
      .map((c) => [c.yerel.id, c]),
  );
  const satir = (s: GecisSatiri) => satirlar.push(s);
  const genel: string[] = [];
  if (liste.kaynak === 'site') genel.push(`${PANEL_ADI} bu şubenin menüsünü göndermiyor (menünün kaynağı orada laffogato.net)`);
  if (!liste.complete) genel.push(`${PANEL_ADI}nin listesi tam gelmedi; eksik liste ile geçilmez`);
  if (liste.atlanan.length) {
    const ornek = liste.atlanan.slice(0, 3).map((a) => `${a.ad ?? (a.id ? `kalem ${a.id}` : 'adsız kalem')}: ${a.neden}`);
    genel.push(`${liste.atlanan.length} kalem eksik ya da bozuk geldi (${ornek.join('; ')}${liste.atlanan.length > ornek.length ? '; …' : ''}); ${PANEL_ADI}nde düzeltilmeden geçilmez`);
  }

  // Panelin kalemleri: kimlikle ve site kimliğiyle
  const siteKalemleri = new Map<string, PanelKalemi[]>();
  for (const i of liste.items) if (i.siteMenuId) siteKalemleri.set(i.siteMenuId, [...(siteKalemleri.get(i.siteMenuId) ?? []), i]);
  const panelUrunu = new Map(urunler.filter((p) => p.extSource === 'panel' && p.extId).map((p) => [p.extId!, p]));
  const siteSahibi = new Map(urunler.filter((p) => p.siteMenuId).map((p) => [p.siteMenuId!, p]));
  const siteKimligi = (p: (typeof urunler)[number]) => p.siteMenuId ?? (p.extSource === 'laffogato' ? p.extId : null);

  const eslesme: GecisPlani['eslesme'] = [];
  const eslesen = new Set<string>();
  const cakisanSite = new Set<string>();
  for (const [sid, kalemler] of siteKalemleri) {
    if (kalemler.length < 2) continue;
    cakisanSite.add(sid);
    sayilar.cakisan++;
    satir({ tur: 'cakisan', ad: kalemler[0]!.name, urunId: siteSahibi.get(sid)?.id ?? null, panelId: kalemler.map((k) => k.id).join(', '), siteMenuId: sid, detay: `Aynı site kalemi ${PANEL_ADI}nde ${kalemler.length} kalemde (${kalemler.map((k) => `${k.name} #${k.id}`).join(', ')}); birine indirilmeli`, engeller: true });
  }
  /** Panel kategorisinin kasadaki karşılığı (yazmadan): site kategorisi, panel kategorisi ya da açılacak yeni kategori */
  const kategoriKarsiligi = (key: string): { id: string | null; ad: string } => {
    const c = liste.categories.get(key)!;
    const site = c.siteKey ? siteKategorisi.get(c.siteKey) : undefined;
    if (site) return { id: site.id, ad: site.name };
    const mine = panelKategorisi.get(c.key);
    return mine ? { id: mine.id, ad: c.name } : { id: null, ad: `${c.name} (yeni kategori)` };
  };

  for (const i of liste.items) {
    if (i.siteMenuId && cakisanSite.has(i.siteMenuId)) continue;
    const pp = panelUrunu.get(i.id);
    const sp = i.siteMenuId ? siteSahibi.get(i.siteMenuId) : undefined;
    if (pp && sp && pp.id !== sp.id) {
      sayilar.cakisan++;
      satir({ tur: 'cakisan', ad: i.name, urunId: sp.id, panelId: i.id, siteMenuId: i.siteMenuId, detay: `Kasada iki ürün aynı kaleme bağlanırdı: “${pp.name}” (${PANEL_ADI}nden) ve “${sp.name}” (${sp.extSource === 'laffogato' ? 'siteden' : 'kasada açılmış'})`, engeller: true });
      continue;
    }
    if (pp) {
      // Geçiş döneminde panelden açılmış ürün: zaten panelden yönetiliyor
      sayilar.zatenPanel++;
      continue;
    }
    if (sp) {
      if (sp.extSource !== 'laffogato') {
        sayilar.cakisan++;
        satir({ tur: 'cakisan', ad: i.name, urunId: sp.id, panelId: i.id, siteMenuId: i.siteMenuId, detay: `Bu site kalemi kasada ${sp.extSource === 'panel' ? `${PANEL_ADI}nin başka bir kalemine (#${sp.extId})` : 'kasada açılmış bir ürüne'} bağlı: “${sp.name}”`, engeller: true });
        continue;
      }
      eslesen.add(sp.id);
      const farklar: string[] = [];
      const uyarilar: string[] = [];
      const priceL = i.priceMinorL > 0 && !kapaliL.has(sp.id) ? i.priceMinorL : null;
      if (sp.price !== i.priceMinor) farklar.push(`fiyat kasada ${tl(sp.price)}, panelde ${tl(i.priceMinor)}`);
      if ((sp.priceL ?? null) !== priceL) farklar.push(`L kasada ${boy(sp.priceL ?? null)}, panelde ${boy(priceL)}`);
      if (sp.kdvRate !== i.kdv) farklar.push(`KDV kasada %${sp.kdvRate}, panelde %${i.kdv}`);
      if (sp.name !== i.name) uyarilar.push(`ad kasada “${sp.name}”, panelde “${i.name}”`);
      const k = kategoriKarsiligi(i.category);
      if (k.id !== sp.categoryId) uyarilar.push(`kategori kasada ${kategoriAdi.get(sp.categoryId) ?? 'bilinmeyen'}, panelde ${k.ad}`);
      if (!i.onMenu && sp.active) {
        sayilar.kasadaVar++;
        satir({ tur: 'kasada-var', ad: sp.name, urunId: sp.id, panelId: i.id, siteMenuId: i.siteMenuId, detay: `Kasada satışta, ${PANEL_ADI}nde bu şubenin menüsünden kaldırılmış`, engeller: true });
        continue;
      }
      eslesme.push({ urunId: sp.id, kalem: i });
      sayilar.eslesen++;
      if (farklar.length || uyarilar.length) {
        sayilar.alanFarki++;
        satir({ tur: 'alan-farki', ad: sp.name, urunId: sp.id, panelId: i.id, siteMenuId: i.siteMenuId, detay: [...farklar, ...uyarilar].join('; '), engeller: farklar.length > 0 });
      }
      continue;
    }
    if (!i.onMenu) continue;
    sayilar.paneldeVar++;
    satir({ tur: 'panelde-var', ad: i.name, urunId: null, panelId: i.id, siteMenuId: i.siteMenuId, detay: `Geçişte kasada açılır: ${tl(i.priceMinor)}${i.priceMinorL > 0 ? ` / ${tl(i.priceMinorL)}` : ''}, ${kategoriKarsiligi(i.category).ad}`, engeller: false });
  }

  const eskiSite: string[] = [];
  for (const p of urunler) {
    if (p.extSource === 'laffogato') {
      if (eslesen.has(p.id)) continue;
      const sid = siteKimligi(p);
      if (sid && cakisanSite.has(sid)) continue;
      const sitede = sid && site.items ? site.items.get(sid) : undefined;
      // Sitenin listesinden düşmüş: imzalı okumada hiç yok ya da site menüden kaldırmış. Okuma yoksa bilinmez
      const dustu = site.items !== null && (!sitede || sitede.onMenu === false);
      const cozum = `${PANEL_ADI}nin bu şubeye listesinde yok: önce panelde açılıp bağlanmalı ya da şubesi düzeltilmeli`;
      if (p.active) {
        sayilar.kasadaVar++;
        satir({ tur: 'kasada-var', ad: p.name, urunId: p.id, panelId: null, siteMenuId: sid, detay: `Kasada satışta, ${cozum}`, engeller: true });
      } else if (!dustu) {
        sayilar.kasadaVar++;
        const neden = site.items ? 'Kasada kapalı (Tükendi ya da porsiyonu bitmiş) ama sitenin menüsünde duruyor' : `Kasada kapalı; ${site.neden}, sitede durup durmadığı bilinmiyor`;
        satir({ tur: 'kasada-var', ad: p.name, urunId: p.id, panelId: null, siteMenuId: sid, detay: `${neden}. ${cozum}`, engeller: true });
      } else {
        sayilar.eskiSite++;
        if (p.extRemovedAt == null) eskiSite.push(p.id);
        satir({ tur: 'eski-site', ad: p.name, urunId: p.id, panelId: null, siteMenuId: sid, detay: 'Kasada kapalı, sitenin menüsünden de düşmüş eski site ürünü: yeniden etiketlenmez, menüden kaldırılmış sayılır', engeller: false });
      }
    } else if (!p.extSource) {
      const c = ikizi.get(p.id);
      if (c) {
        sayilar.ikiz = (sayilar.ikiz ?? 0) + 1;
        const adlar = c.disler.map((d) => `“${d.name}” (${d.extSource === 'panel' ? `${PANEL_ADI}nden` : 'siteden'}${d.hidden ? ', gizli' : ''})`).join(', ');
        satir({ tur: 'ikiz', ad: p.name, urunId: p.id, panelId: null, siteMenuId: (c.dis && urunler.find((u) => u.id === c.dis!.id)?.siteMenuId) || null, detay: `Kasada açılmış bu ürünün ikizi var: ${adlar}. Kasa yerel kopyayı satar, ${PANEL_ADI}nin fiyatı ona gelmez; önce yerel kopya gizlenmeli (AsilPOS Uzaktan › Yerel ikizler)`, engeller: true });
        continue;
      }
      sayilar.yerel++;
      satir({ tur: 'yerel', ad: p.name, urunId: p.id, panelId: null, siteMenuId: null, detay: 'Kasada açılmış ürün: yerel kalır', engeller: false });
    }
  }

  satirlar.sort((a, b) => Number(b.engeller) - Number(a.engeller) || TUR_SIRASI.indexOf(a.tur) - TUR_SIRASI.indexOf(b.tur) || a.ad.localeCompare(b.ad, 'tr'));
  const engelleyen = genel.length + satirlar.filter((s) => s.engeller).length;
  return {
    rapor: {
      at: now,
      isaret: liste.isaret,
      kaynak: liste.kaynak,
      kip,
      sayilar,
      engelleyen,
      genel,
      satirlar: satirlar.slice(0, GECIS_SATIR_SINIRI),
      kesilen: Math.max(0, satirlar.length - GECIS_SATIR_SINIRI),
      panele: null,
    },
    eslesme,
    eskiSite,
  };
}

/** Menü ucunun alınamama nedeni, geçiş düğmelerinin iletisi için (durum yazmaz) */
function alinamadi(a: Exclude<Alinan, { tur: 'liste' } | { tur: '304' }>, sube: string): HttpError {
  if (a.tur === 'ag' && a.sure) return new HttpError(502, `${PANEL_ADI} şu an yanıt vermiyor; hiçbir şey değişmedi, birkaç dakika sonra yeniden deneyin`, 'panel_yanit');
  if (a.tur === 'ag') return new HttpError(502, `${PANEL_ADI}ne ulaşılamadı; rapor çıkarılamadı, hiçbir şey değişmedi`, 'panel_ulasilamadi');
  if (a.tur === 'hata') return new HttpError(502, `${a.hata}; hiçbir şey değişmedi`, 'panel_yanit');
  const s = a.res.status;
  if (s === 404) return new HttpError(502, `${PANEL_ADI} menü göndermiyor (panel eski sürümde ya da menü ucu kapalı); hiçbir şey değişmedi`, 'panel_uc_yok');
  if (s === 429) return new HttpError(429, `${PANEL_ADI} çok sık soruldu; bir dakika sonra yeniden deneyin`, 'panel_hiz');
  if (s === 401) return new HttpError(502, `${PANEL_ADI} kasanın anahtarını kabul etmedi; Yönetim › Bağlantı bilgileri’ni denetleyin`, 'panel_anahtar');
  if (s === 409) return new HttpError(502, `${PANEL_ADI} bu kasayı başka şubenin kasası olarak tanıyor (kasa: ${sube})`, 'panel_sube');
  if (s >= 500 && !anahtarTanimsiz(s, a.res.json)) return new HttpError(502, `${PANEL_ADI} şu an yanıt vermiyor (HTTP ${s}); hiçbir şey değişmedi, birkaç dakika sonra yeniden deneyin`, 'panel_yanit');
  return new HttpError(502, `${PANEL_ADI} menüyü veremedi (HTTP ${s}); hiçbir şey değişmedi`, 'panel_yanit');
}

/** Panelin listesinin tamamı (koşulsuz); alınamazsa insan diliyle hata */
async function tamListe(d: Durum, sube: string, opts: PanelMenuSecenekleri, now: number): Promise<PanelMenuListesi> {
  sonIstekAt = now;
  const a = await listeyiAl(d, sube, opts, false);
  if (a.tur === 'liste') return a.liste;
  if (a.tur === '304') throw new HttpError(502, `${PANEL_ADI} listeyi göndermedi; yeniden deneyin`, 'panel_yanit');
  throw alinamadi(a, sube);
}

/**
 * Raporun özeti panele (`POST /api/panel/pos/menu/rapor`, panel P6'da açılır; tasarım §5.3): sayılar, genel nedenler ve
 * en çok 50 engelleyen ya da farklı satır. Uç yokken (404) rapor yalnız kasada kalır; hiçbir hata raporu bozmaz
 */
async function raporuGonder(rapor: GecisRaporu, sube: string, opts: PanelMenuSecenekleri): Promise<NonNullable<GecisRaporu['panele']>> {
  const url = new URL('/api/panel/pos/menu/rapor', env.lafmaliyetUrl);
  const govde = {
    version: 1,
    sube,
    isaret: rapor.isaret,
    kaynak: rapor.kaynak,
    kip: rapor.kip,
    at: new Date(rapor.at).toISOString(),
    engelleyen: rapor.engelleyen,
    genel: rapor.genel,
    sayilar: rapor.sayilar,
    satirlar: rapor.satirlar
      .filter((s) => s.engeller || s.tur === 'alan-farki' || s.tur === 'panelde-var')
      .slice(0, 50)
      .map((s) => ({ tur: s.tur, ad: s.ad, panelId: s.panelId, siteMenuId: s.siteMenuId, detay: s.detay, engeller: s.engeller })),
  };
  try {
    const res = await (opts.fetchImpl ?? signedFetch)(env.lafmaliyetToken, 'POST', url, govde, 8_000);
    if (res.status >= 200 && res.status < 300) return 'panel';
    if (res.status === 404) return 'yalniz-kasa';
    console.warn(`[panel menü] geçiş raporu panele gitmedi (HTTP ${res.status})`);
    return 'hata';
  } catch {
    console.warn('[panel menü] geçiş raporu panele gitmedi (ulaşılamadı)');
    return 'hata';
  }
}

/** Kendiliğinden raporlar arası en az süre */
export const OTO_RAPOR_ARALIGI_MS = 15 * 60_000;
/**
 * Rapor bundan eskiyse yeniden çıkarılır (gün kapalıyken de); aynı rapor bundan önce panele yeniden gitmez. Panel raporu
 * aldığı andan 24 saat sonra "çok eski" sayar ve kipi `panel` yaptırmaz: yenileme 4 saat önce gelir ki panelin elindeki
 * rapor hiç bayatlamasın (inceleme, 3 Ara 2026)
 */
export const RAPOR_TAZELIK_MS = 20 * 3600_000;
/** Gün kapalıyken kendiliğinden geçişin yeniden denenmesi en sık bu aralıkla */
export const OTO_GECIS_ARALIGI_MS = 60 * 60_000;
/** Kendiliğinden geçişin denetim kaydındaki ve geçiş kaydındaki adı */
export const OTOMATIK_KIM = 'Otomatik, gün kapalıyken';

/**
 * Raporun özünün parmak izi (değişiklik tespiti; güvenlik için değil): işaret, panelin ve kasanın kipi, sayılar,
 * engelleyen sayısı ve genel nedenler. Satırlar ve an girmez: aynı menüyle çıkan iki rapor aynı izi verir. 53 bitlik
 * cyrb53, onaltılık (tarayıcı demosunda da Node'un kripto modülü gerekmez)
 */
export function raporParmakIzi(r: Pick<GecisRaporu, 'isaret' | 'kaynak' | 'kip' | 'sayilar' | 'engelleyen' | 'genel'>): string {
  const s = JSON.stringify([r.isaret, r.kaynak, r.kip, Object.entries(r.sayilar).sort(([a], [b]) => a.localeCompare(b)), r.engelleyen, r.genel]);
  let h1 = 0xdeadbeef;
  let h2 = 0x41c6ce57;
  for (let i = 0; i < s.length; i++) {
    const ch = s.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return (4294967296 * (2097151 & h2) + (h1 >>> 0)).toString(16).padStart(14, '0');
}

const otoYaz = (patch: Partial<OtoDurum>) => yaz({ oto: { ...(oku().oto ?? {}), ...patch } });

/**
 * Raporun özeti panele. `suzgec` (kendiliğinden yollar ve "Menüyü tamamen panelden al"ın engeli): aynı rapor (parmak izi) son gönderimden
 * 20 saat geçmeden yeniden gitmez; o zaman son gönderimin sonucu döner. Elle "Menüyü panelden almayı dene" bugünkü gibi her
 * zaman gönderir. Panele ulaşan (ya da panelde uç yokken kasada kalan) raporun izi ve anı kaydedilir
 */
async function raporuPaneleVer(rapor: GecisRaporu, sube: string, opts: PanelMenuSecenekleri, now: number, suzgec: boolean): Promise<NonNullable<GecisRaporu['panele']>> {
  const izi = raporParmakIzi(rapor);
  const o = oku().oto ?? {};
  if (suzgec && o.izi === izi && o.gonderimAt && now - o.gonderimAt < RAPOR_TAZELIK_MS) return o.panele ?? 'panel';
  const sonuc = await raporuGonder(rapor, sube, opts);
  if (sonuc !== 'hata') otoYaz({ izi, gonderimAt: now, panele: sonuc });
  return sonuc;
}

/**
 * Raporun ortak iç işlevi ("Menüyü panelden almayı dene", kendiliğinden rapor): panelin listesinin tamamı, sitenin imzalı menüsü,
 * karşılaştırma (HİÇBİR ÜRÜN YAZMAZ), özet panele (`suzgec` ile ya da her zaman) ve son rapor durum kaydına. Çağıran
 * `tekGecis` içinde
 */
async function raporuCikar(d: Durum, sube: string, opts: PanelMenuSecenekleri, now: number, suzgec: boolean, hazir: PanelMenuListesi | null = null): Promise<GecisRaporu> {
  const liste = hazir ?? (await tamListe(d, sube, opts, now));
  const site = await siteListesi(opts);
  const { rapor } = gecisPlani(db, liste, kipOf(d), now, site);
  rapor.panele = await raporuPaneleVer(rapor, sube, opts, now, suzgec);
  yaz({ rapor });
  return rapor;
}

let gecisSuruyor = false;

async function tekGecis<T>(fn: () => Promise<T>): Promise<T> {
  if (gecisSuruyor) throw new HttpError(409, 'Geçiş ya da rapor zaten sürüyor; birkaç saniye sonra yeniden deneyin', 'gecis_suruyor');
  gecisSuruyor = true;
  try {
    return await fn();
  } finally {
    gecisSuruyor = false;
  }
}

function gecisOnkosulu(d: Durum): string {
  const sube = kasaSubesi();
  if (!panelMenuBagli() || !sube) throw new HttpError(409, `Kasa ${PANEL_ADI}ne bağlı değil; Yönetim › Bağlantı bilgileri’nde panel adresi, anahtarı ve şube tanımlı olmalı`, 'panel_bagli_degil');
  const kip = kipOf(d);
  if (kip === 'panel') throw new HttpError(409, `Menünün kaynağı zaten ${PANEL_ADI}`, 'zaten_panel');
  if (kip !== 'karma') throw new HttpError(409, `Önce ${PANEL_ADI}nde bu şubenin menü kaynağı geçiş dönemine alınmalı (kasa geçiş dönemindeyken denenir)`, 'karma_degil');
  return sube;
}

/**
 * "Menüyü panelden almayı dene" (kuru çalıştırma, tasarım §5.3): panelin listesinin tamamını çeker, kasanın ürünleriyle
 * karşılaştırır ve raporu döner. HİÇBİR ÜRÜNÜ, KATEGORİYİ YA DA KİPİ YAZMAZ; yalnız son rapor durum kaydına girer
 * (kart göstersin) ve özeti panele gider (uç yokken yalnız kasada). Kasa geçiş dönemindeyken (`karma`) çalışır
 */
export function panelGecisiDene(opts: PanelMenuSecenekleri = {}): Promise<GecisRaporu> {
  return tekGecis(async () => {
    const now = opts.now ?? Date.now();
    const d = oku();
    const sube = gecisOnkosulu(d);
    return raporuCikar(d, sube, opts, now, false);
  });
}

export interface GecisSecenekleri extends PanelMenuSecenekleri {
  /** Düğmeye basan kişi */
  kim: string;
  /** Kendiliğinden geçiş (GEÇ-OTO): elle dönüşün kilidini kaldırmaz; engelde raporun kendiliğinden rapor sayılır */
  otomatik?: boolean;
}

/**
 * "Menüyü tamamen panelden al" (tasarım §5.1–5.2): yetkili kullanıcının düğmesiyle (kasada ya da Uzaktan'dan) ya da GEÇ-OTO'dan beri
 * gün kapalıyken kasanın kendisi (`otomatikTur`, `otomatik`; elle dönüşün kilidi yokken). Önkoşullar ikisinde aynı: kasa
 * geçiş döneminde (`karma`), panel bu şubede `panel` kipini istiyor, gün kapalı. Panelin listesinin tamamı çekilir ve
 * rapor yeniden çıkarılır; engelleyen satır varsa hiçbir şey yazılmaz (409, rapor yanıtta). Sonra adlı yedek
 * (`<önek>panele-gecis-oncesi-<an>.db`; alınamazsa geçiş yok) ve TEK İŞLEMDE: rapor ürünlerin son hâliyle yeniden
 * denetlenir, eşleşen site ürünleri panele bağlanır (`extSource = 'panel'`, `extId = panelin kimliği`; satır, kimlik, site
 * kimliği, kasa alanları aynı), eski site ürünleri menüden kaldırılmış sayılır, olağan panel eşitlemesi (yeni ürünler,
 * ad ve kategori) uygulanır, kip `panel` olur, denetim kaydı yazılır. Adisyon kalemleri ve Z'ye dokunulmaz
 */
export function paneleGec(opts: GecisSecenekleri): Promise<{ rapor: GecisRaporu; gecis: GecisKaydi }> {
  return tekGecis(async () => {
    const now = opts.now ?? Date.now();
    const d = oku();
    const sube = gecisOnkosulu(d);
    if (d.istenen !== 'panel') throw new HttpError(409, `${PANEL_ADI}nde bu şubenin menü kaynağı “${menuKaynagiMetni('panel', false)}” yapılmadan geçilmez`, 'panel_istemiyor');
    // Yetkili biri elle (kasada ya da Uzaktan'dan) geçişi başlattı: elle dönüşün kilidi kalkar (gün açıksa kasa gün kapanınca
    // kendisi geçer, engel yoksa)
    if (!opts.otomatik && d.otoKilit) yaz({ otoKilit: false });
    if (getOpenDay(db)) throw new HttpError(409, 'Gün açıkken panele geçilmez: önce günü kapatın', 'gun_acik');
    const liste = await tamListe(d, sube, opts, now);
    if (liste.kaynak !== 'panel') {
      yaz({ istenen: liste.kaynak });
      throw new HttpError(409, `${PANEL_ADI} bu şubede artık menünün tamamını göndermek istemiyor; geçilmedi`, 'panel_istemiyor');
    }
    // Kasada kapalı duran site ürünü yalnız sitenin listesinden de düşmüşse eski sayılır (Tükendi gün kapanınca sıfırlanmaz)
    const site = await siteListesi(opts);
    const ilk = gecisPlani(db, liste, 'karma', now, site);
    if (ilk.rapor.engelleyen) {
      // GEÇ-OTO: engelde rapor panele de gider (aynı rapor 20 saat içinde yeniden gitmez)
      ilk.rapor.panele = await raporuPaneleVer(ilk.rapor, sube, opts, now, true);
      yaz({ rapor: ilk.rapor, ...(opts.otomatik && ilk.rapor.panele !== 'hata' ? { oto: { ...(oku().oto ?? {}), raporAt: now, isaret: ilk.rapor.isaret, denemeAt: now } } : {}) });
      throw new HttpError(409, `Geçiş yapılmadı: raporda ${ilk.rapor.engelleyen} engelleyen satır var`, 'gecis_engelli', { rapor: ilk.rapor });
    }
    let dosya: string;
    try {
      dosya = await (opts.backup ?? adliYedek('panele-gecis-oncesi'))();
    } catch (e) {
      console.warn('[panel menü] panele geçilmedi, yedek alınamadı:', e instanceof Error ? e.message : e);
      throw new HttpError(500, 'Geçiş yapılmadı: önce alınması gereken yedek yazılamadı (disk dolu olabilir)', 'yedek_yok');
    }
    const yedek = yedekAdi(dosya);
    // Yedek sürerken gün açıldıysa ya da kip değiştiyse geçilmez
    if (getOpenDay(db)) throw new HttpError(409, 'Gün açıldı; geçiş yapılmadı', 'gun_acik');
    if (kipOf(oku()) !== 'karma') throw new HttpError(409, 'Menünün kaynağı bu arada değişti; geçiş yapılmadı', 'kip_degisti');
    const barStationId = barIstasyonu();
    const P = schema.products;
    const fx = new Effects();
    const sonuc = tx((t) => {
      // Ürünlerin son hâliyle yeniden: yedek sürerken site eşitlemesi bir şey yazmış olabilir
      const plan = gecisPlani(t, liste, 'karma', now, site);
      if (plan.rapor.engelleyen) throw new HttpError(409, `Geçiş yapılmadı: raporda ${plan.rapor.engelleyen} engelleyen satır var`, 'gecis_engelli', { rapor: plan.rapor });
      for (const e of plan.eslesme) {
        t.update(P).set({ extSource: 'panel', extId: e.kalem.id, extRev: null, updatedAt: now }).where(eq(P.id, e.urunId)).run();
      }
      for (const id of plan.eskiSite) t.update(P).set({ extRemovedAt: now, updatedAt: now }).where(eq(P.id, id)).run();
      const u = applyPanelMenu(t, liste, { now, oncekiEksik: [], barStationId, kip: 'panel' });
      const gecis: GecisKaydi = { yon: 'panel', at: now, urun: plan.eslesme.length, yeni: u.created, eskiSite: plan.eskiSite.length, yedek, kim: opts.kim };
      const tamam = liste.complete && u.eksik.length === 0;
      yaz({
        kip: 'panel',
        kipAt: now,
        istenen: 'panel',
        bekleyen: null,
        kipHata: null,
        yedek,
        gecis,
        eskiSite: plan.eskiSite,
        rapor: plan.rapor,
        eksik: u.eksik,
        uygulanan: tamam ? liste.isaret : (d.uygulanan ?? null),
        gorulen: tamam ? (d.isaret ?? null) : (d.gorulen ?? null),
        ...(tamam ? { vergi: vergiKaydi() } : {}),
        ...magazaKaydi(t, fx, d, liste, u, tamam),
        lastCheckAt: now,
        lastSuccessAt: now,
        lastError: null,
        lastChanges: u.changes.length,
        not: null,
        uyari: magazaUyarisi(liste.magaza?.bozuk ?? [], u.cakismalar),
        retryAt: 0,
        nextPriceAt: fiyatAni(liste, now),
      });
      fx.audit(t, {
        action: 'menu.kaynak',
        entity: 'settings',
        entityId: 'menu-kaynagi',
        message: `Menünün kaynağı ${PANEL_ADI} oldu (${opts.kim}): ${plan.eslesme.length} ürün eşlendi${u.created ? `, ${u.created} yeni ürün açıldı` : ''}${plan.eskiSite.length ? `, ${plan.eskiSite.length} eski site ürünü menüden kaldırılmış sayıldı` : ''}; satırlar, adisyon kalemleri ve Z aynı (önce yedek alındı: ${yedek})`,
        data: { kip: 'panel', once: 'karma', yedek, isaret: liste.isaret, gecis, changes: u.changes.slice(0, 100) },
      });
      return { rapor: plan.rapor, gecis };
    });
    fx.emit({ topic: 'sync', kind: 'panel.menu.kip' });
    fx.emit({ topic: 'menu', kind: 'menu.synced' });
    fx.flush();
    sonuclandi();
    return sonuc;
  });
}

/**
 * "Menüyü yine siteden al" (kasada acil geri dönüş, tasarım §5.2): kasa `panel`deyken hemen (gün açıkken de; etiket
 * değişikliği açık adisyonu etkilemez) ters etiketleme ve kip `karma`. Önce adlı yedek denenir; alınamazsa da dönülür
 * (geri dönüş güvenli yöndür, satır silmez). Panel `panel` demeye devam etse de kasa kendiliğinden yeniden geçmez
 */
export async function menuyuSitedenAl(opts: GecisSecenekleri): Promise<GecisKaydi> {
  return tekGecis(async () => {
    const now = opts.now ?? Date.now();
    // Panel bağlantısı gerekmez: ters etiketleme yalnız kasada (bağlantı kalkmışken de dönülebilsin)
    const bilinmeyen = bilinmeyenKip(oku());
    if (bilinmeyen) throw new HttpError(409, `Menünün kaynağı bu sürümün tanımadığı bir değerde (${bilinmeyen}); AsilPOS'u güncelleyin`, 'bilinmeyen_kip');
    if (kipOf(oku()) !== 'panel') throw new HttpError(409, `Menünün kaynağı ${PANEL_ADI} değil; geri dönülecek bir şey yok`, 'panel_degil');
    let yedek: string | null = null;
    try {
      yedek = yedekAdi(await (opts.backup ?? adliYedek('siteye-donus-oncesi'))());
    } catch (e) {
      console.warn('[panel menü] geri dönüşten önce yedek alınamadı (dönüş yine yapılır):', e instanceof Error ? e.message : e);
    }
    if (kipOf(oku()) !== 'panel') throw new HttpError(409, 'Menünün kaynağı bu arada değişti', 'kip_degisti');
    kipYaz('karma', now, { yedek, kim: opts.kim });
    // GEÇ-OTO: panel `panel` demeye devam etse de kasa kendiliğinden yeniden geçmez (bugünkü sözleşme)
    yaz({ otoKilit: true });
    return oku().gecis!;
  });
}

// ─── Kendiliğinden rapor ve geçiş (GEÇ-OTO) ────────────────────────────────

/**
 * Kendiliğinden işlerin ortak koşulu: kasa panele bağlı, şube seçili, kip `karma` (geçiş dönemi), son bağlantı yanıtında
 * `menu` alanı var (panel eski değil), kip tanınıyor ve menü ucunun geri çekilme süresi (429, 404) dolmuş. Kip `site`
 * (bugün Tuzla) ya da `panel` iken hiçbir şey yapılmaz, istek gitmez
 */
function otoKipte(d: Durum, now: number): boolean {
  return panelMenuBagli() && !!kasaSubesi() && !bilinmeyenKip(d) && kipOf(d) === 'karma' && !!d.alan && now >= (d.retryAt ?? 0);
}

/** Kendiliğinden geçiş gerekli mi: panel `panel` istiyor, elle dönüşün kilidi yok, gün kapalı; saatte en çok bir (`zorla` beklemez) */
function otoGecisGerekli(d: Durum, now: number, zorla: boolean): boolean {
  if (!otoKipte(d, now) || d.istenen !== 'panel' || d.otoKilit || getOpenDay(db)) return false;
  return zorla || now - (d.oto?.gecisAt ?? 0) >= OTO_GECIS_ARALIGI_MS;
}

/**
 * Kendiliğinden rapor gerekli mi: son denemeden 15 dakika geçti ve gün açıkken hiç rapor yok, ya da panele son gidenin
 * üzerinden 20 saat geçti (gün kapalıyken de: panelin 24 saatlik tazelik süresi dolmadan), ya da gün açıkken kasanın
 * bütünüyle uyguladığı işaret son raporunkinden farklı. Başarısız deneme (panele ulaşamadı, gönderilemedi) son raporu ilerletmez: sonraki tetikte yeniden denenir
 */
function otoRaporGerekli(d: Durum, now: number): boolean {
  if (!otoKipte(d, now)) return false;
  const o = d.oto ?? {};
  if (now - (o.denemeAt ?? 0) < OTO_RAPOR_ARALIGI_MS) return false;
  const acik = !!getOpenDay(db);
  // İlk rapor gün açıkken çıkar; gün kapalıyken yalnız panelde duran rapor tazelenir (menü çekilmez, kural 6)
  if (!o.raporAt) return acik;
  // Panelin elindeki raporun yaşı son gönderimden ölçülür (süzgeçte tutulan rapor `raporAt`'ı ilerletir, gönderimi değil)
  if (now - Math.min(o.raporAt, o.gonderimAt ?? 0) >= RAPOR_TAZELIK_MS) return true;
  return acik && !!d.uygulanan && d.uygulanan !== (o.isaret ?? null);
}

const hataMetni = (e: unknown) => (e instanceof Error ? e.message : String(e)).slice(0, 300);

export type OtoSonuc = 'rapor' | 'gecti' | 'gecilmedi' | null;

/**
 * Kendiliğinden tur (GEÇ-OTO; docs/03-ENTEGRASYON.md §4f "Kendiliğinden rapor ve geçiş"). Kendi zamanlayıcısı yok:
 * 10 dakikalık bağlantı sorusunun menü turundan (`panelMenuTuru`), başarılı menü çekiminden (`tetikTuru`) ve gün
 * kapanışından (`onPanelMenuDayClosed`, `gunKapandi`) çağrılır. Sırasıyla:
 *
 * 1. **Geçiş:** kip `karma`, panel `panel` istiyor, gün kapalı, elle dönüşün kilidi yok: `paneleGec` adla ("Otomatik, gün
 *    kapalıyken"; rapor o an yeniden çıkarılır, engel varsa yazmaz ve raporu panele verir, adlı yedek alınamazsa geçmez,
 *    tek işlem, aynı denetim kaydı). Gün kapanınca ve panelin isteği `panel`e yeni döndüğünde hemen; sonra gün kapalıyken
 *    saatte en çok bir.
 * 2. **Rapor:** kip `karma`: son rapor 20 saatten eskiyse (gün kapalıyken de; panel raporu 24 saatte eski sayar) ya da gün
 *    açıkken kasanın uyguladığı işaret son raporunkinden farklıysa (raporlar arası en az 15 dk) `panelGecisiDene`'nin iç
 *    işleviyle; aynı rapor 20 saat içinde panele yeniden gitmez. Gece menü ucu yalnız geçiş denemesi ve günde bir tazeleme
 *    için okunur (az önce uygulanan listenin işaretiyse hiç).
 *
 * Rapor ya da geçiş sürüyorsa (`tekGecis` meşgul) sessizce sonraki tetiğe kalır. Hata dışarı çıkmaz, kartın kırmızı
 * hatasına (`lastError`, `kipHata`) yazılmaz: `oto.hata`'ya
 */
export async function otomatikTur(opts: PanelMenuSecenekleri = {}, o: { gunKapandi?: boolean } = {}): Promise<OtoSonuc> {
  try {
    const now = opts.now ?? Date.now();
    const d = oku();
    if (!otoKipte(d, now) || gecisSuruyor) return null;
    if (otoGecisGerekli(d, now, !!o.gunKapandi)) {
      otoYaz({ gecisAt: now });
      try {
        await paneleGec({ ...opts, now, kim: OTOMATIK_KIM, otomatik: true });
        otoYaz({ gecisSonuc: 'gecti', hata: null });
        console.log(`[panel menü] kasa ${PANEL_ADI}ne kendiliğinden geçti (gün kapalıyken)`);
        return 'gecti';
      } catch (e) {
        const kod = e instanceof HttpError ? (e.code ?? 'hata') : 'hata';
        // Başka bir rapor ya da geçiş sürüyordu: deneme sayılmaz, sonraki tetikte
        if (kod === 'gecis_suruyor') {
          otoYaz({ gecisAt: d.oto?.gecisAt ?? 0 });
          return null;
        }
        otoYaz({ gecisSonuc: kod, hata: hataMetni(e), hataAt: now });
        console.warn(`[panel menü] kendiliğinden geçilmedi (${kod})`);
        return 'gecilmedi';
      }
    }
    if (!otoRaporGerekli(d, now)) return null;
    const rapor = await tekGecis(async () => {
      const simdi = oku();
      if (!otoRaporGerekli(simdi, now)) return null;
      otoYaz({ denemeAt: now });
      try {
        // Kasanın az önce bütünüyle uyguladığı listenin işareti buysa liste yeniden istenmez (oran listesi o listeden beri
        // değişmediyse; KP-6a)
        const hazir = sonListe && simdi.uygulanan && sonListe.isaret === simdi.uygulanan && vergiUyar(simdi) ? sonListe : null;
        const r = await raporuCikar(simdi, kasaSubesi()!, opts, now, true, hazir);
        if (r.panele === 'hata') otoYaz({ hata: `Geçiş raporu ${PANEL_ADI}ne gönderilemedi; sonraki tetikte yeniden denenecek`, hataAt: now });
        else otoYaz({ raporAt: now, isaret: r.isaret, hata: null });
        return r;
      } catch (e) {
        otoYaz({ hata: hataMetni(e), hataAt: now });
        return null;
      }
    });
    return rapor ? 'rapor' : null;
  } catch (e) {
    // `tekGecis` arada meşgul oldu ya da beklenmeyen hata: sessizce sonraki tetiğe
    if (!(e instanceof HttpError && e.code === 'gecis_suruyor')) console.error('[panel menü] kendiliğinden tur tamamlanamadı:', hataMetni(e));
    return null;
  }
}

/** Uzaktan yönetim özeti (`KontrolDurumu.menu`): kasanın kipi, panelin istediği ve elle dönüşün kilidi. İstek atmaz */
export function panelMenuUzaktanOzeti(): { kip: UygulananKip; istenen: MenuKipi | null; kilit: boolean; sube: string | null; uygulanan: string | null } {
  const d = oku();
  // K5-a (yalnız ekleme): Uzaktan › Menü'nün fiyatı paneldeki bu şubeye yazılır; uygulanan işaret yalnız panel menüsünde
  return { kip: panelMenuKipi(), istenen: d.istenen ?? null, kilit: !!d.otoKilit, sube: kasaSubesi(), uygulanan: d.uygulanan ?? null };
}

// ─── Durum kartı ────────────────────────────────────────────────────────────

/** Yönetim › Site ve Asil paneli'ndeki kartın verisi. Yalnız yerel veritabanı; istek atmaz */
export function panelMenuDurumu(): PanelMenuDurumu {
  const d = oku();
  const bagli = panelMenuBagli();
  const P = schema.products;
  const say = db
    .select({ hepsi: sql<number>`count(*)`, kaldirilan: sql<number>`coalesce(sum(case when ${P.extRemovedAt} is not null then 1 else 0 end), 0)` })
    .from(P)
    .where(eq(P.extSource, 'panel'))
    .get();
  const kaldirilan = Number(say?.kaldirilan ?? 0);
  // `panel`deki kasada bağlantı kalktı: kip kayıtta `panel` kalır (site eşitlemesi dar), kart sorunu söyler
  const kopuk = !bagli && kipOf(d) === 'panel';
  const bilinmeyen = bilinmeyenKip(d);
  return {
    bagli,
    site: siteLinked(),
    kip: bagli || kopuk ? kipOf(d) : 'site',
    istenen: d.istenen ?? null,
    bekleyen: d.bekleyen === 'karma' ? 'karma' : null,
    kipHata: bilinmeyen
      ? `Menünün kaynağı bu sürümün tanımadığı bir değerde (${bilinmeyen}): kasa daha yeni bir sürümden bu sürüme indirilmiş. Menü güvenli kipte, hiçbir kaynaktan değiştirilmiyor; satış sürüyor. AsilPOS'u güncelleyin (Yönetim › Ayarlar ve yedek › Şimdi güncelle)`
      : kopuk
      ? `Menünün kaynağı ${PANEL_ADI} ama panel bağlantısı eksik (Yönetim › Bağlantı bilgileri’nde panel adresi, anahtarı ve şube): menü güncellenmiyor, siteden de yalnız Satışta bilgisi alınıyor. Bağlantıyı düzeltin ya da “Menüyü yine siteden al”`
      : (d.kipHata ?? null),
    urun: Number(say?.hepsi ?? 0) - kaldirilan,
    kaldirilan,
    lastSuccessAt: d.lastSuccessAt ?? null,
    lastError: d.lastError ?? null,
    lastErrorAt: d.lastErrorAt ?? null,
    not: d.not ?? null,
    uyari: d.uyari ?? null,
    rapor: d.rapor ?? null,
    gecis: d.gecis ?? null,
    gunAcik: !!getOpenDay(db),
    siteOnerisi: siteOnerisi(d),
    kilit: !!d.otoKilit,
  };
}

/** Geri dönüşten sonra elle site eşitlemesi önerisinin metni (K4b) */
export const SITE_ONERISI =
  'Menü yine siteden alınıyor ama otomatik menü eşitleme kapalı: siteden gelen ürünlerin adı ve fiyatı panel dönemindeki gibi kaldı. Site · menü kartında “Şimdi eşitle”ye basın';

/**
 * Geri dönüşte (ters etiketleme) ürünler yeniden site ürünü olur; adları ve fiyatları siteden bir sonraki eşitlemede
 * yazılır. Gece dönüldüyse o eşitleme gün açılınca otomatik menü eşitlemesiyle gelir (`siteyiYenidenAl`); otomatik
 * eşitleme kapalı kasada gelmez. O zaman, son geri dönüşten sonra başarılı bir site eşitlemesi olana dek kart elle
 * eşitlemeyi önerir. Siteye istek atmaz
 */
function siteOnerisi(d: Durum): string | null {
  if (d.gecis?.yon !== 'geri' || !siteLinked() || getSettings().menuAutoSync) return null;
  const son = getSyncState<{ lastSuccessAt?: unknown }>('laffogato.menu')?.lastSuccessAt;
  return typeof son === 'number' && son >= d.gecis.at ? null : SITE_ONERISI;
}
