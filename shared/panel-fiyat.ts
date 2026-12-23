/**
 * Uzaktan › Menü'de fiyat (K5; tasarım Asil yönetim panelinin deposunda docs/planlar/k5-p7-tasarim.md, panelin ucu P7-a:
 * oradaki docs/ASILPOS.md › "Uzaktan'ın fiyat ucu"). Sahibin isteği (3 Aralık 2026): "Uzaktan yönetim sitesinden de
 * fiyat değişebilsin, panelle iki yönlü."
 *
 * Fiyatın tek yazanı Asil yönetim panelidir. Siteden ya da panelden gelen üründe Uzaktan kasaya komut göndermez: bulut
 * (api/_panel-fiyat.ts) panelin imzalı ucuna yazar, panel bugünkü yollarından geçirir (siteli kalemde önce siteye), kasa
 * fiyatı bugünkü yollarla alır (menü işareti, fiyat anı, gün açılışı). Kasada açılmış (kaynağı boş) ürün kasanın kendi
 * düzenlemesiyle (`urun.duzenle`) değişir; panelde karşılığı yoktur (panel 404 `item_not_found`).
 *
 * Bu dosya tarayıcıda da çalışır (Node modülü yok): sözleşme, panelin yanıtının doğrulaması, ürünün panel kalemiyle
 * eşleşmesi ve ekranın cümleleri burada. Para kuruştur.
 */
import { type ParaBicimi, VARSAYILAN_PARA } from './money.js';
import { siteMenuIdOf } from './urun-kaynagi.js';
import { cevir, type Degerler, type Dil, type DilAnahtari, VARSAYILAN_DIL } from './dil/index.js';

/** Ekranın cümleleri seçili şubenin dilinde (S-08 2. dilim); verilmezse Türkçe, bugünkü metinlerle aynı */
const ceviri = (dil: Dil) => (anahtar: DilAnahtari, degerler?: Degerler) => cevir(dil, anahtar, degerler);

/** Panelin ucu (Uzaktan'ın bulutu panelin adresine ekler) */
export const PANEL_FIYAT_YOLU = '/api/asilpos/uzaktan/menu';
/** Panelin canlı adresi; Uzaktan'ın Vercel projesinde `ASILPOS_PANEL_URL` ile değişir */
export const PANEL_VARSAYILAN_ADRES = 'https://ladmin.laffogato.net';
export const PANEL_ADRES_ENV = 'ASILPOS_PANEL_URL';
/** E-posta başına saatte en çok bu kadar fiyat yazımı (bulutta Redis sayacı; panelde ayrıca kaba sınır) */
export const FIYAT_SAATLIK_EN_COK = 60;
/** Bulutun uçları */
export const KONTROL_MENU_YOLU = '/kontrol/menu';

export interface PanelFiyat {
  priceMinor: number;
  /** Tek boyda 0 */
  priceMinorL: number;
}

/** Panelde anı gelmemiş satır; `priceMinor: null` "o andan sonra ana şubenin fiyatına dön" */
export interface PanelBekleyen {
  effectiveFrom: string;
  priceMinor: number | null;
  priceMinorL: number;
  kim: string | null;
}

/** Panelin `oku` yanıtındaki kalem (panel: src/lib/asilpos/uzaktan-fiyat.ts `KalemGorunumu`) */
export interface PanelKalem {
  /** Panelin satış kalemi (kasada `extSource = 'panel'` ürünün `extId`'si); sitede olup panelde satırı olmayan kalemde null */
  id: string | null;
  siteMenuId: string | null;
  ad: string;
  kaynak: 'panel' | 'site';
  tekBoy: boolean;
  /** Şu an geçerli fiyat */
  fiyat: PanelFiyat;
  /** Şubenin kendi fiyatı mı (değilse ana şubenin fiyatını izliyor) */
  kendi: boolean;
  bekleyen: PanelBekleyen[];
  /** Kalemin şubedeki fiyat durumunun özeti: yazımda geri gider, tutmazsa panel 409 `stale` */
  surum: string;
  /** Fiyat buradan değişir mi (true) ya da nedeni */
  can: true | string;
  /**
   * Zamanlı fiyat (Yarın 05:00, başka an) seçilir mi ya da nedeni. Tuzla'nın siteli kaleminde panel zamanlı yazımı ayrı
   * alanla duyurur (`anaZamanli: true`; `zamanli` eski kasa için nedeni taşır, notsuz pencere açılmasın): bu kasa Tuzla
   * notlarını bildiği için okurken `zamanli: true` sayar (`panelKalemiOku`)
   */
  zamanli: true | string;
}

export interface PanelKasaRaporu {
  uygulanan: string | null;
  kip: string | null;
  at: string | null;
}

/** `GET /api/kontrol/menu`: panelden şubenin fiyatları */
export interface KontrolMenuPaneli {
  ok: true;
  /** Panelin şube kimliği (kasanın şubesi) ve adı */
  sube: string;
  subeAdi: string;
  /** Ana şube mi (Tuzla): siteden gelen ürünün fiyatı tabandır, zamanlı fiyat yok */
  home: boolean;
  now: string;
  /** Şubenin menü işareti (panelin `n.p`'si) */
  isaret: string | null;
  /** Panelin kayıtlı "kasa son neyi uyguladı" bilgisi (kasanın menü ucuna sorusundan); yoksa null */
  kasa: PanelKasaRaporu | null;
  yarin0500: string;
  yarin0500Etiket: string;
  kalemler: PanelKalem[];
  /**
   * Panelin bildiği `takipci` değerleri (K1; panelin PR-P1'i, eski panel göndermez: alan yok). Ana şubenin yazımında
   * öteki şubeler etkilenirse pencere iki seçeneği yalnız bu alan varken sunar; yoksa bugünkü onaya (`tabanOnay`) düşer
   */
  takipci?: Takipci[];
  /**
   * Panel bekleyen satırın iptalini biliyor (Uzaktan dalga 2; panelin `oku` yanıtındaki `iptal: true`). Eski panelde alan
   * yok: ekran iptal düğmesini göstermez
   */
  iptal?: boolean;
}
/** Panel yolu kapalı: neden ekranda yazılır, siteden ya da panelden gelen üründe düzenleme kapanır */
export interface KontrolMenuKapali {
  ok: false;
  neden: string;
  kod: string;
  /** Nedenin ekranın dilindeki karşılığını seçer (`hata.<kod>.<kural>` ya da `hata.<kod>.<durum>`); Türkçe ekran `neden`i yazar */
  kural?: string;
  durum?: number;
}
export type KontrolMenuYaniti = KontrolMenuPaneli | KontrolMenuKapali;

/** Ana şubenin fiyatını izleyen şubeler: bugünkü fiyatında kalsın ya da onlarda da değişsin */
export type Takipci = 'sabitle' | 'birlikte';
export const TAKIPCILER: readonly Takipci[] = ['sabitle', 'birlikte'];

/** `POST /api/kontrol/menu` gövdesi */
export interface FiyatIstegi {
  requestId: string;
  item: { id: string } | { siteMenuId: string };
  set: { priceMinor?: number; priceMinorL?: number };
  /** null: Hemen */
  effectiveFrom: string | null;
  surum: string;
  /** Ana şubenin fiyatı başka şubeyi de etkiler; kullanıcı onayladı (eski panelin adı; `takipci: 'birlikte'` ile aynı) */
  tabanOnay?: boolean;
  /**
   * Ana şubenin (Tuzla) fiyatını izleyen şubeler ne olsun (K1; panelin PR-P1'i): `sabitle` onları bugünkü fiyatında tutar
   * (yalnız Tuzla değişir), `birlikte` onlarda da değiştirir (yalnız sahip; bulut denetler). Yoksa panel bugünkü gibi
   * 409 `taban_etkiler` der. Bu alanı bilmeyen eski panel onu yok sayar, yine 409 döner (ekran bugünkü onaya düşer)
   */
  takipci?: Takipci;
  /** Ürünün adı (yalnız Geçmiş'in metni için) */
  ad?: string;
  /** Panelin gösterdiği kasa (KontrolPaneli.kurulum): seçim o arada değiştiyse bulut reddeder */
  hedef?: string;
  /** Eski kasa şubesini özetinde söylemiyorsa açılış verisindeki panel şubesi (bulut yalnız özet yoksa kullanır) */
  sube?: string;
  /**
   * Toplu % değişikliğin bir kalemi (Uzaktan dalga 2): yalnız sahip onaylar, bulut sahip değilse 403 der. Panele gitmez
   * (panel her kalemi tek yazım olarak görür)
   */
  toplu?: true;
}

/**
 * `POST /api/kontrol/menu` gövdesi, bekleyen satırın iptali (Uzaktan dalga 2; panelin `op: "iptal"`'i). Ekran yalnız
 * panelin okuması `iptal: true` diyorsa gönderir
 */
export interface IptalIstegi {
  islem: 'iptal';
  requestId: string;
  item: { id: string } | { siteMenuId: string };
  /** Bekleyen satırın anı (panelin `bekleyen[].effectiveFrom`'u) */
  effectiveFrom: string;
  surum: string;
  ad?: string;
  hedef?: string;
  sube?: string;
}

/** İptalin 200 yanıtı */
export interface IptalYaniti {
  ok: true;
  iptal: true;
  mesaj: string;
  effectiveFrom: string;
  isaret: string | null;
  item: PanelKalem | null;
}

/** Panelin 200 yanıtı (bulut aynen geçirir) */
export interface FiyatYaniti {
  ok: true;
  degisti: boolean;
  mesaj: string;
  onceki: PanelFiyat;
  sonraki: PanelFiyat;
  effectiveFrom: string;
  hemen: boolean;
  siteyeYazildi: boolean;
  isaret: string | null;
  item: PanelKalem | null;
  /** K1 (panelin PR-P1'i; eski panel göndermez): `takipci: 'sabitle'` ile bugünkü fiyatında tutulan şubeler */
  sabitlenen?: { id: string; ad: string }[];
}

// ─── Doğrulama ───────────────────────────────────────────────────────────────

const isRecord = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
const kurus = (v: unknown): v is number => Number.isInteger(v) && (v as number) >= 0 && (v as number) <= 100_000_000;
const str = (v: unknown, max = 200): string | null => (typeof v === 'string' && v.length <= max ? v : null);
const iso = (v: unknown): string | null => (typeof v === 'string' && v.length <= 40 && Number.isFinite(Date.parse(v)) ? v : null);
/** Metin ekranda gösterilir: denetim karakterleri atılır, kısa */
export const temizMetin = (v: unknown, max = 300): string => (typeof v === 'string' ? v.replace(/[\u0000-\u001f\u007f]+/g, ' ').trim().slice(0, max) : '');

const fiyatOku = (v: unknown): PanelFiyat | null => (isRecord(v) && kurus(v.priceMinor) && kurus(v.priceMinorL) ? { priceMinor: v.priceMinor, priceMinorL: v.priceMinorL } : null);

/** Panelin kalemi; biçimi tutmazsa null (yalnız bilinen alanlar geçer) */
export function panelKalemiOku(v: unknown): PanelKalem | null {
  if (!isRecord(v)) return null;
  const fiyat = fiyatOku(v.fiyat);
  const ad = temizMetin(v.ad, 120);
  const surum = typeof v.surum === 'string' && /^[0-9a-f]{12}$/.test(v.surum) ? v.surum : null;
  if (!fiyat || !ad || !surum || (v.kaynak !== 'panel' && v.kaynak !== 'site')) return null;
  const id = v.id == null ? null : typeof v.id === 'string' && /^[1-9]\d{0,9}$/.test(v.id) ? v.id : undefined;
  const siteMenuId = v.siteMenuId == null ? null : str(v.siteMenuId, 64);
  if (id === undefined || siteMenuId === undefined || (!id && !siteMenuId)) return null;
  const bekleyen = (Array.isArray(v.bekleyen) ? v.bekleyen : [])
    .filter(isRecord)
    .slice(0, 20)
    .flatMap((b): PanelBekleyen[] => {
      const an = iso(b.effectiveFrom);
      if (!an || !(b.priceMinor === null || kurus(b.priceMinor)) || !kurus(b.priceMinorL)) return [];
      return [{ effectiveFrom: an, priceMinor: b.priceMinor as number | null, priceMinorL: b.priceMinorL, kim: temizMetin(b.kim, 80) || null }];
    });
  const neden = (x: unknown): true | string => (x === true ? true : temizMetin(x) || 'Bu ürünün fiyatı buradan değişmez');
  return { id, siteMenuId, ad, kaynak: v.kaynak, tekBoy: v.tekBoy === true, fiyat, kendi: v.kendi === true, bekleyen, surum, can: neden(v.can), zamanli: v.anaZamanli === true && v.can === true ? true : neden(v.zamanli) };
}

/** Panelin `oku` yanıtı → ekranın verisi; biçimi tutmazsa null */
export function panelOkumasi(v: unknown): KontrolMenuPaneli | null {
  if (!isRecord(v) || v.ok !== true || !Array.isArray(v.items)) return null;
  const sube = typeof v.branch === 'string' && /^[a-z0-9-]{1,24}$/.test(v.branch) ? v.branch : null;
  const yarin = iso(v.yarin0500);
  if (!sube || !yarin) return null;
  const k = isRecord(v.kasa) ? v.kasa : null;
  return {
    ok: true,
    sube,
    subeAdi: temizMetin(v.branchName, 60) || sube,
    home: v.home === true,
    now: iso(v.now) ?? new Date().toISOString(),
    isaret: str(v.isaret, 64),
    kasa: k ? { uygulanan: str(k.uygulanan, 64), kip: str(k.kip, 16), at: iso(k.at) } : null,
    yarin0500: yarin,
    yarin0500Etiket: temizMetin(v.yarin0500Etiket, 40) || 'Yarın 05:00',
    kalemler: v.items.slice(0, 2000).map(panelKalemiOku).filter((x): x is PanelKalem => !!x),
    // K1: yetenek alanı yalnız dizi gelirse ve yalnız bilinen değerlerle (eski panelde alan yok)
    ...(Array.isArray(v.takipci) ? { takipci: TAKIPCILER.filter((t) => (v.takipci as unknown[]).includes(t)) } : {}),
    // Dalga 2: bekleyen satırın iptali (eski panelde alan yok)
    ...(v.iptal === true ? { iptal: true } : {}),
  };
}

/** Panel öteki şubeler için iki seçeneği biliyor mu (`oku`'nun `takipci` alanı; PR-P1): yoksa bugünkü onay akışı */
export const takipciBilinir = (m: Pick<KontrolMenuPaneli, 'takipci'> | null | undefined, t: Takipci = 'sabitle') => !!m?.takipci?.includes(t);

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Telefonun gönderdiği fiyat isteği (bulut doğrular; panel yeniden doğrular) */
export function fiyatIstegiDogrula(v: unknown): { ok: true; istek: FiyatIstegi } | { ok: false; hata: string } {
  if (!isRecord(v)) return { ok: false, hata: 'İstek okunamadı' };
  if (typeof v.requestId !== 'string' || !UUID_RE.test(v.requestId)) return { ok: false, hata: 'İstek kimliği anlaşılamadı' };
  const it = isRecord(v.item) ? v.item : null;
  const item =
    it && typeof it.siteMenuId === 'string' && /^[a-z0-9][a-z0-9-]{1,63}$/.test(it.siteMenuId)
      ? { siteMenuId: it.siteMenuId }
      : it && typeof it.id === 'string' && /^[1-9]\d{0,9}$/.test(it.id)
        ? { id: it.id }
        : null;
  if (!item) return { ok: false, hata: 'Ürün anlaşılamadı' };
  const s = isRecord(v.set) ? v.set : {};
  const set: FiyatIstegi['set'] = {};
  for (const k of ['priceMinor', 'priceMinorL'] as const) {
    if (s[k] === undefined) continue;
    if (!Number.isInteger(s[k]) || (s[k] as number) < 1 || (s[k] as number) > 100_000_000) return { ok: false, hata: 'Fiyatı sayı olarak yazın (ör. 75)' };
    set[k] = s[k] as number;
  }
  if (set.priceMinor === undefined && set.priceMinorL === undefined) return { ok: false, hata: 'Yeni fiyatı girin' };
  const effectiveFrom = v.effectiveFrom == null ? null : iso(v.effectiveFrom);
  if (v.effectiveFrom != null && !effectiveFrom) return { ok: false, hata: 'Geçerlilik anlaşılamadı' };
  if (typeof v.surum !== 'string' || !/^[0-9a-f]{12}$/.test(v.surum)) return { ok: false, hata: 'Ürünün panel bilgisi eski; ekranı yenileyin' };
  const ad = temizMetin(v.ad, 80);
  const hedef = typeof v.hedef === 'string' && v.hedef ? v.hedef : undefined;
  const sube = typeof v.sube === 'string' && /^[a-z0-9-]{1,24}$/.test(v.sube) ? v.sube : undefined;
  if (v.takipci !== undefined && !(TAKIPCILER as readonly unknown[]).includes(v.takipci)) return { ok: false, hata: 'Öteki şubeler için seçim anlaşılamadı' };
  // Sözleşme (panelin docs/ASILPOS.md › Öteki şubeler): ikisi birlikte gitmez; panel geri alınırsa `takipci` düşer,
  // `tabanOnay` "birlikte" sayılır ve öteki şube sessizce değişirdi
  if (v.takipci !== undefined && v.tabanOnay !== undefined) return { ok: false, hata: 'Öteki şubeler için iki seçim birden gönderildi; sayfayı yenileyip yeniden deneyin' };
  const takipci = v.takipci as Takipci | undefined;
  return {
    ok: true,
    istek: { requestId: v.requestId.toLowerCase(), item, set, effectiveFrom, surum: v.surum, ...(v.tabanOnay === true ? { tabanOnay: true } : {}), ...(takipci ? { takipci } : {}), ...(ad ? { ad } : {}), ...(hedef ? { hedef } : {}), ...(sube ? { sube } : {}), ...(v.toplu === true ? { toplu: true as const } : {}) },
  };
}

/** Kalem kimliği: siteli kalemde site kimliği, değilse panelin kalem kimliği */
function kalemKimligi(v: unknown): FiyatIstegi['item'] | null {
  const it = isRecord(v) ? v : null;
  if (it && typeof it.siteMenuId === 'string' && /^[a-z0-9][a-z0-9-]{1,63}$/.test(it.siteMenuId)) return { siteMenuId: it.siteMenuId };
  if (it && typeof it.id === 'string' && /^[1-9]\d{0,9}$/.test(it.id)) return { id: it.id };
  return null;
}

/** Telefonun gönderdiği iptal isteği (bulut doğrular; panel yeniden doğrular): `islem: 'iptal'` ve bekleyen satırın anı */
export function iptalIstegiDogrula(v: unknown): { ok: true; istek: IptalIstegi } | { ok: false; hata: string } {
  if (!isRecord(v) || v.islem !== 'iptal') return { ok: false, hata: 'İstek okunamadı' };
  if (typeof v.requestId !== 'string' || !UUID_RE.test(v.requestId)) return { ok: false, hata: 'İstek kimliği anlaşılamadı' };
  const item = kalemKimligi(v.item);
  if (!item) return { ok: false, hata: 'Ürün anlaşılamadı' };
  const effectiveFrom = iso(v.effectiveFrom);
  if (!effectiveFrom) return { ok: false, hata: 'Bekleyen fiyatın anı anlaşılamadı' };
  if (typeof v.surum !== 'string' || !/^[0-9a-f]{12}$/.test(v.surum)) return { ok: false, hata: 'Ürünün panel bilgisi eski; ekranı yenileyin' };
  const ad = temizMetin(v.ad, 80);
  const hedef = typeof v.hedef === 'string' && v.hedef ? v.hedef : undefined;
  const sube = typeof v.sube === 'string' && /^[a-z0-9-]{1,24}$/.test(v.sube) ? v.sube : undefined;
  return { ok: true, istek: { islem: 'iptal', requestId: v.requestId.toLowerCase(), item, effectiveFrom, surum: v.surum, ...(ad ? { ad } : {}), ...(hedef ? { hedef } : {}), ...(sube ? { sube } : {}) } };
}

// ─── Ürün ↔ panel kalemi ─────────────────────────────────────────────────────

/** Ürünün fiyatını kim yazar: siteye bağlı (`site`), panelden gelen (`panel`) ya da kasada açılmış (`kasa`) */
export type Duzenleyici = 'site' | 'panel' | 'kasa';

type UrunKaynagi = { extSource: string | null; extId: string | null; siteMenuId?: string | null };

/** Karar ürünün kaynağına göre (tasarım §2): şubeye değil. Tuzla ve Marina aynı kural */
export function duzenleyiciOf(p: UrunKaynagi): Duzenleyici {
  if (siteMenuIdOf(p)) return 'site';
  if (p.extSource === 'panel' && p.extId) return 'panel';
  return 'kasa';
}

/** Ürünün paneldeki kalemi: siteli üründe site kimliğiyle, panelden gelende kalem kimliğiyle; yoksa null */
export function panelKalemiBul(p: UrunKaynagi, kalemler: readonly PanelKalem[]): PanelKalem | null {
  const site = siteMenuIdOf(p);
  if (site) return kalemler.find((k) => k.siteMenuId === site) ?? null;
  if (p.extSource === 'panel' && p.extId) return kalemler.find((k) => k.id === p.extId) ?? null;
  return null;
}

/** Yazımda ürünün kimliği: siteli kalemde site kimliği, değilse panelin kalem kimliği */
export const kalemRef = (k: Pick<PanelKalem, 'id' | 'siteMenuId'>): FiyatIstegi['item'] => (k.siteMenuId ? { siteMenuId: k.siteMenuId } : { id: k.id! });

/** Satırın kaynak etiketi */
export function kaynakEtiketi(d: Duzenleyici, siteBagli = true, dil: Dil = VARSAYILAN_DIL): string {
  const t = ceviri(dil);
  if (d === 'kasa') return t('kontrol.fiyat.yalnizKasada');
  return d === 'site' && siteBagli ? t('kontrol.fiyat.kaynakSite') : t('kontrol.fiyat.kaynakPanel');
}
export const KAYNAK_IPUCU = 'Fiyat Asil yönetim panelinde değişir; buradan yazdığınız da oraya gider';
/** Kasada açılmış ürünün panelde karşılığı yok (karma ya da panel kipinde söylenir) */
export const PANELDE_KARSILIGI_YOK = 'Panelde karşılığı yok';

// ─── Ekranın cümleleri ───────────────────────────────────────────────────────

/** İstanbul saatiyle "4 Ara 05:00" (Türkiye yaz saati uygulamaz: UTC+3); ay adı şubenin dilinde ("4 Dec 05:00") */
export function anMetni(an: string | number, dil: Dil = VARSAYILAN_DIL): string {
  const t = typeof an === 'number' ? an : Date.parse(an);
  const d = new Date(t + 3 * 3_600_000);
  const aylar = cevir(dil, 'kontrol.fiyat.aylar').split(',');
  return `${d.getUTCDate()} ${aylar[d.getUTCMonth()]} ${String(d.getUTCHours()).padStart(2, '0')}:${String(d.getUTCMinutes()).padStart(2, '0')}`;
}

/**
 * Tutarın yazımı: Türk lirasında (ya da `para` verilmezse) bugünkü "50 ₺"; başka para birimli şubede o şubenin biçimi
 * ("KES 5,260"; AsilPOS Uzaktan'da seçili ya da sütundaki kasanın parası, KP-11/2)
 */
const lira = (k: number, para?: ParaBicimi) => {
  if (para && para.paraBirimi !== VARSAYILAN_PARA.paraBirimi) return para.tlShort(k);
  const s = (k / 100).toLocaleString('tr-TR', { minimumFractionDigits: k % 100 ? 2 : 0, maximumFractionDigits: 2 });
  return `${s} ₺`;
};
/** "M 50 ₺ · L 75 ₺" (tek boyda "50 ₺") */
export function fiyatMetni(f: { priceMinor: number; priceMinorL: number | null }, para?: ParaBicimi): string {
  return f.priceMinorL ? `M ${lira(f.priceMinor, para)} · L ${lira(f.priceMinorL, para)}` : lira(f.priceMinor, para);
}

/**
 * Ürün bu şubede tek boy mu: panelde tek boy ya da kasada Büyük boyu kapalı (L'si boş: Marina'nın ikiz uygulamasında
 * `menu.boy-kapali`, kasa o ürüne L yazmaz). Kapalı boyda L ne karşılaştırılır ne gösterilir ne gönderilir; yoksa satır
 * kalıcı "Kasaya geçiyor" der ve pencere sitenin L'sini bu şubeye yazardı
 */
export const tekBoyMu = (kasa: { fiyatL: number | null }, k: Pick<PanelKalem, 'tekBoy'>): boolean => k.tekBoy || kasa.fiyatL == null;

/** Kasanın fiyatı panelin şimdiki fiyatıyla aynı mı (tek boyda L yok sayılır) */
export function ayniFiyat(kasa: { fiyat: number; fiyatL: number | null }, panel: PanelFiyat, tekBoy: boolean): boolean {
  return kasa.fiyat === panel.priceMinor && (tekBoy || (kasa.fiyatL ?? 0) === panel.priceMinorL);
}

/** Panelin fiyatı boya göre: tek boyda yalnız M */
export const boyluFiyatMetni = (f: PanelFiyat, tek: boolean, para?: ParaBicimi): string => fiyatMetni({ priceMinor: f.priceMinor, priceMinorL: tek ? 0 : f.priceMinorL }, para);

/**
 * Panelde bekleyen satırın fiyatı: `priceMinor: null` ana şubenin fiyatına dönüş; iki boylu üründe L'si 0 olan satır
 * "L ana şubenin fiyatı" (o satır L'ye dokunmaz, L ana şubeyi izler)
 */
export function bekleyenMetni(b: Pick<PanelBekleyen, 'priceMinor' | 'priceMinorL'>, tek: boolean, para?: ParaBicimi, dil: Dil = VARSAYILAN_DIL): string {
  const t = ceviri(dil);
  if (b.priceMinor === null) return t('kontrol.fiyat.anaSube');
  if (tek) return lira(b.priceMinor, para);
  return b.priceMinorL > 0 ? fiyatMetni({ priceMinor: b.priceMinor, priceMinorL: b.priceMinorL }, para) : t('kontrol.fiyat.mAnaSube', { m: lira(b.priceMinor, para) });
}

/**
 * Pencerenin göndereceği `set` (tasarım §9; panelin kendi şube fiyatı penceresiyle aynı kural): iki boylu üründe yalnız
 * pencerenin açılışta (ya da panelin son okumasında) gördüğü değerden farklı olan boy gider. Dokunulmayan boy panelde
 * olduğu gibi kalır (şubenin kendi L'si korunur, yoksa ana şubenin L'sini izlemeye devam eder); bayat bir değer geri
 * yazılmaz. Hiçbir boy değişmediyse yalnız M gider (panel "değişmedi" der, L'ye dokunmaz). Tek boyda yalnız fiyat
 */
export function gonderilecekFiyat(yeni: { m: number; l: number | null }, gorulen: PanelFiyat, tek: boolean): FiyatIstegi['set'] {
  if (tek) return { priceMinor: yeni.m };
  const set: FiyatIstegi['set'] = {};
  if (yeni.m !== gorulen.priceMinor) set.priceMinor = yeni.m;
  if (yeni.l != null && yeni.l !== gorulen.priceMinorL) set.priceMinorL = yeni.l;
  return set.priceMinor === undefined && set.priceMinorL === undefined ? { priceMinor: yeni.m } : set;
}

export interface FiyatSatiri {
  /** "Kasada şu an M 50 ₺ · L 75 ₺" */
  kasada: string;
  /** Panelde şu an geçerli fiyat kasadakinden farklıysa: "Panelde şu an M 75 ₺ · L 100 ₺" */
  paneldeSimdi: string | null;
  /** Anı gelmemiş ilk satır: "Panelde bekleyen M 75 ₺ · L 100 ₺ (4 Ara 05:00 itibarıyla)" */
  bekleyen: string | null;
  /** Durum cümlesi: kasaya geçiyor, kasa açılınca uygulanır, o saatte kendiliğinden geçer; yoksa null */
  durum: string | null;
}

/**
 * Satırın fiyat cümleleri (tasarım §6). `kasaAcik`: kasa çevrimiçi ve günü açık (kapalıysa "kasa açılınca uygulanır").
 * Hemen yazılmış ama kasaya henüz geçmemiş fiyat "Kasaya geçiyor"; zamanlı fiyat anında kendiliğinden geçer. Kasada
 * Büyük boyu kapalı ürün tek boy sayılır (`tekBoyMu`). `para`: şubenin para biçimi (verilmezse Türk lirasının bugünkü yazımı)
 */
export function fiyatSatiri(kasa: { fiyat: number; fiyatL: number | null }, k: PanelKalem, kasaAcik: boolean, nowMs: number, para?: ParaBicimi, dil: Dil = VARSAYILAN_DIL): FiyatSatiri {
  const t = ceviri(dil);
  const tek = tekBoyMu(kasa, k);
  const kasada = t('kontrol.fiyat.kasadaSimdi', { fiyat: fiyatMetni({ priceMinor: kasa.fiyat, priceMinorL: tek ? 0 : kasa.fiyatL }, para) });
  const farkli = !ayniFiyat(kasa, k.fiyat, tek);
  const ilk = k.bekleyen.find((b) => Date.parse(b.effectiveFrom) > nowMs) ?? null;
  const bekleyen = ilk ? t('kontrol.fiyat.paneldeBekleyen', { fiyat: bekleyenMetni(ilk, tek, para, dil), an: anMetni(ilk.effectiveFrom, dil) }) : null;
  const kapali = t('kontrol.fiyat.kasaKapali');
  let durum: string | null = null;
  if (farkli) durum = kasaAcik ? t('kontrol.fiyat.kasayaGeciyor', { sure: t('kontrol.fiyat.panelSuresi') }) : kapali;
  else if (ilk) durum = kasaAcik ? t('kontrol.fiyat.kasaAcikGecer') : kapali;
  return { kasada, paneldeSimdi: farkli ? t('kontrol.fiyat.paneldeSimdi', { fiyat: boyluFiyatMetni(k.fiyat, tek, para) }) : null, bekleyen, durum };
}

/** Panelin yanıtındaki 409 `taban_etkiler`'in şubeleri */
export function etkilenenSubeler(v: unknown): { id: string; ad: string }[] {
  return (Array.isArray(v) ? v : [])
    .filter(isRecord)
    .slice(0, 20)
    .map((s) => ({ id: temizMetin(s.id, 24), ad: temizMetin(s.ad, 60) || temizMetin(s.id, 24) }))
    .filter((s) => s.id);
}

// ─── K1: değişimin büyüklüğü, özet, kasaya geçişin kanıtı ────────────────────

/** Ekranda kabul edilen en düşük yeni fiyat (kuruş): 1 ₺ altı yazım hatasıdır (sözleşme 1 kuruşu kabul eder) */
export const FIYAT_EN_AZ = 100;
/** Bu orandan büyük değişimde pencere uyarı satırı yazar (±25 %) */
export const DEGISIM_UYARI = 0.25;
/** Bu orandan büyük değişimde (±50 % ya da 2 kattan fazla) gönderimden önce kırmızı onay istenir */
export const DEGISIM_TEHLIKE = 0.5;

export interface Degisim {
  /** (yeni − eski) / eski; eski fiyat 0 ise null */
  oran: number | null;
  seviye: 'yok' | 'olagan' | 'uyari' | 'tehlike';
}

/**
 * Fiyat değişiminin büyüklüğü (tasarım §3 "Validation"): ±25 % ve üstü uyarı, ±50 % ve üstü (2 katı aşan artış da) tehlike.
 * Eski fiyat 0 ya da bilinmiyorsa oran hesaplanmaz (`olagan`); aynı fiyat `yok`
 */
export function degisimOrani(eski: number | null | undefined, yeni: number): Degisim {
  if (eski == null || !Number.isFinite(eski) || eski <= 0) return { oran: null, seviye: yeni === eski ? 'yok' : 'olagan' };
  if (yeni === eski) return { oran: 0, seviye: 'yok' };
  const oran = (yeni - eski) / eski;
  const m = Math.abs(oran);
  // Kayan noktayla 0,5'in hemen altı (ör. 0,49999…) eşik sayılır: kuruşta eşit değişim aynı seviyeyi alsın
  const seviye = m >= DEGISIM_TEHLIKE - 1e-9 || yeni > 2 * eski ? 'tehlike' : m >= DEGISIM_UYARI - 1e-9 ? 'uyari' : 'olagan';
  return { oran, seviye };
}

/** Birden çok boyun değişiminden en büyüğü (pencere tek uyarı yazar) */
export function enBuyukDegisim(d: Degisim[]): Degisim {
  const sira = { yok: 0, olagan: 1, uyari: 2, tehlike: 3 } as const;
  return d.reduce<Degisim>((a, b) => (sira[b.seviye] > sira[a.seviye] || (sira[b.seviye] === sira[a.seviye] && Math.abs(b.oran ?? 0) > Math.abs(a.oran ?? 0)) ? b : a), { oran: 0, seviye: 'yok' });
}

/** "+12,5 %", "−40 %" (en çok bir ondalık). `para`: ondalık ayracı şubenin sayı biçiminden (verilmezse Türk lirasınınki) */
export function oranMetni(oran: number, para?: ParaBicimi): string {
  const yuzde = Math.round(oran * 1000) / 10;
  const s = Math.abs(yuzde).toLocaleString(para?.yerel ?? VARSAYILAN_PARA.yerel, { maximumFractionDigits: 1 });
  return `${yuzde > 0 ? '+' : yuzde < 0 ? '−' : ''}${s} %`;
}

/**
 * Pencerenin özet satırı (tasarım §3): "Marina · Latte: 120 ₺ → 135 ₺ (+12,5 %) · Hemen". İki boylu üründe değişen boylar
 * ayrı ayrı ("M 120 ₺ → 135 ₺ (+12,5 %), L 150 ₺ → 160 ₺ (+6,7 %)"); hiçbiri değişmediyse "değişiklik yok". `para`: şubenin
 * para biçimi (verilmezse Türk lirasının bugünkü yazımı)
 */
export function fiyatOzeti(o: { sube: string; ad: string; onceki: { priceMinor: number; priceMinorL: number | null }; yeni: { m: number; l: number | null }; tek: boolean; gecerlilik: string; para?: ParaBicimi; dil?: Dil }): string {
  const parca = (etiket: string, eski: number | null, yeni: number) => {
    const d = degisimOrani(eski, yeni);
    return `${etiket}${eski ? lira(eski, o.para) : '—'} → ${lira(yeni, o.para)}${d.oran != null ? ` (${oranMetni(d.oran, o.para)})` : ''}`;
  };
  const degisen: string[] = [];
  if (o.tek) {
    if (o.yeni.m !== o.onceki.priceMinor) degisen.push(parca('', o.onceki.priceMinor, o.yeni.m));
  } else {
    if (o.yeni.m !== o.onceki.priceMinor) degisen.push(parca('M ', o.onceki.priceMinor, o.yeni.m));
    if (o.yeni.l != null && o.yeni.l !== (o.onceki.priceMinorL ?? 0)) degisen.push(parca('L ', o.onceki.priceMinorL || null, o.yeni.l));
  }
  return `${o.sube} · ${o.ad}: ${degisen.length ? degisen.join(', ') : cevir(o.dil ?? VARSAYILAN_DIL, 'kontrol.fiyat.degisiklikYok')} · ${o.gecerlilik}`;
}

export const KASA_KAPALI_METNI = 'Kasa kapalı: açılınca uygulanır';
/** Panel yolunun (site ya da panel işareti) olağan süresi: işaret 20 sn'de bir sorulur, iki çekim arası en az 60 sn */
export const PANEL_GECIS_SURESI = 'genelde 1 dk içinde';
/** Uzaktan komutunun süresi: hızlı soruyu bilen kasa (K1) ve bilmeyen eski kasa */
/** Hızlı soru Uzaktan açıkken 20 sn'de, değilken 60 sn'de bir sorulur (en kötü ~75 sn): söz "1 dk" */
export const KOMUT_GECIS_HIZLI = 'genelde 1 dk içinde';
export const KOMUT_GECIS_ESKI = '1–5 dk içinde';
/** Kaydedilen fiyat bu kadar sürede kasaya geçmediyse (kasa açıkken) satır "Kasa henüz almadı" der */
export const GECIS_GECIKME_MS = 2 * 60_000;
/** Eski kasada komut 5 dakikalık nabızla gider: gecikme sözü bundan sonra */
export const GECIS_GECIKME_ESKI_MS = 6 * 60_000;
/** Kayıttan sonra açılış verisi bu sürede 15 sn'de bir yeniden sorulur (kanıt gelene dek) */
export const GECIS_IZLEME_MS = 3 * 60_000;
export const GECIS_YOKLAMA_MS = 15_000;

export interface GecisDurumu {
  tur: 'geciyor' | 'gecti' | 'almadi' | 'kapali' | 'reddedildi';
  metin: string;
}

/** İstanbul saatiyle "21:04:37" */
export function saatMetni(t: number): string {
  const d = new Date(t + 3 * 3_600_000);
  return [d.getUTCHours(), d.getUTCMinutes(), d.getUTCSeconds()].map((x) => String(x).padStart(2, '0')).join(':');
}

/**
 * Kaydedilen fiyatın kasaya geçişi (tasarım §3 "Proof it reached the kasa"; K1). `yol`: `panel` (panel yazımı: kasa menü
 * işaretiyle alır) ya da `komut` (kasada açılmış ürün: `urun.duzenle` Uzaktan komutuyla). `gecti`: kasanın yeni fiyatı
 * açılış verisinde görüldüğü (ya da komutun uygulandığı) an. Kasa kapalıysa (çevrimdışı ya da günü kapalı) "açılınca
 * uygulanır"; açıkken gecikme süresini aşınca kasada yapılacak iş söylenir. `hizli`: kasa Uzaktan'ın hızlı sorusunu biliyor
 */
export function gecisDurumu(o: { yol: 'panel' | 'komut'; kaydedildi: number; gecti: number | null; kasaAcik: boolean; now: number; hizli?: boolean; ret?: string | null; dil?: Dil }): GecisDurumu {
  const t = ceviri(o.dil ?? VARSAYILAN_DIL);
  if (o.ret != null) return { tur: 'reddedildi', metin: o.ret ? t('kontrol.fiyat.kasaReddettiNeden', { neden: o.ret }) : t('kontrol.fiyat.kasaReddetti') };
  if (o.gecti != null) return { tur: 'gecti', metin: t('kontrol.fiyat.kasayaGecti', { saat: saatMetni(o.gecti) }) };
  if (!o.kasaAcik) return { tur: 'kapali', metin: t('kontrol.fiyat.kasaKapali') };
  const sure = o.yol === 'panel' ? t('kontrol.fiyat.panelSuresi') : o.hizli ? t('kontrol.sure.hizli') : t('kontrol.sure.eski');
  const esik = o.yol === 'komut' && !o.hizli ? GECIS_GECIKME_ESKI_MS : GECIS_GECIKME_MS;
  if (o.now - o.kaydedildi > esik) {
    return { tur: 'almadi', metin: o.yol === 'panel' ? t('kontrol.fiyat.almadiPanel') : t('kontrol.fiyat.almadiKomut') };
  }
  return { tur: 'geciyor', metin: t('kontrol.fiyat.kasayaGeciyor', { sure }) };
}

/**
 * Türkçe bulunma eki kesme işaretiyle: "Marina’da", "Köşk’te", "Kadıköy’de". Şube adı kullanıcıdan gelir; son ünlüye ve
 * son sese göre (sert ünsüzden sonra t). Ünlü yoksa "da"
 */
export function bulunmaEki(ad: string): string {
  const s = ad.trim();
  const kucuk = s.toLocaleLowerCase('tr-TR');
  const unluler = [...kucuk].filter((c) => 'aıoueiöü'.includes(c));
  const son = unluler.at(-1);
  const ince = !!son && 'eiöü'.includes(son);
  const sert = 'çfhkpsşt'.includes(kucuk.at(-1) ?? '');
  return `${s}’${sert ? 't' : 'd'}${ince ? 'e' : 'a'}`;
}

/**
 * Öteki şubeler seçiminin "onlarda da değişsin" seçeneği (K1): tek şube "Marina’da da değişsin", birden çok "Marina, Köşk
 * şubelerinde de değişsin"; panel şube listesi göndermediyse "Öteki şubelerde de değişsin"
 */
export function birlikteEtiketi(subeler: readonly string[], dil: Dil = VARSAYILAN_DIL): string {
  const t = ceviri(dil);
  if (!subeler.length) return t('kontrol.fiyat.birlikteOteki');
  if (subeler.length === 1) return t('kontrol.fiyat.birlikteTek', { bulunma: dil === 'tr' ? bulunmaEki(subeler[0]!) : subeler[0]! });
  return t('kontrol.fiyat.birlikteCok', { subeler: subeler.join(', ') });
}

// ─── Dalga 2: Tuzla'nın zamanlı fiyatı, toplu % değişiklik ───────────────────

/**
 * Ana şubenin (Tuzla) ileri anlı satırı yalnız L'yi değiştirse de M'yi o andaki değeriyle taşır (sitenin Tuzla satırı:
 * M'si boş olamaz; panelin `homePinnedNote`'u). Arada M Hemen ile değişirse satırın anında eski M geri gelir: pencere
 * söyler. Ana şube değilse, Hemen'se ya da M de değişiyorsa null. `para`: şubenin para biçimi (KP-11/4; verilmezse Türk lirası)
 */
export function tuzlaMNotu(o: { home: boolean; siteli: boolean; hemen: boolean; set: FiyatIstegi['set']; m: number; an: string }, para?: ParaBicimi, dil: Dil = VARSAYILAN_DIL): string | null {
  if (!o.home || !o.siteli || o.hemen || o.set.priceMinor !== undefined || o.set.priceMinorL === undefined) return null;
  return cevir(dil, 'kontrol.fiyat.mNotu', { fiyat: lira(o.m, para), an: o.an });
}

/**
 * Ana şubede Hemen yazılırken anı gelmemiş fiyat varsa: anı gelince bu fiyatın yerine geçer (panelin `homePlannedNote`'u).
 * `para`: şubenin para biçimi (verilmezse Türk lirası)
 */
export function bekleyenYerineGecerNotu(bekleyen: readonly Pick<PanelBekleyen, 'effectiveFrom' | 'priceMinor'>[], now: number, para?: ParaBicimi, dil: Dil = VARSAYILAN_DIL): string | null {
  const ilk = bekleyen.filter((b) => Date.parse(b.effectiveFrom) > now && b.priceMinor !== null).sort((a, b) => Date.parse(a.effectiveFrom) - Date.parse(b.effectiveFrom))[0];
  return ilk ? cevir(dil, 'kontrol.fiyat.yerineGecer', { an: anMetni(ilk.effectiveFrom, dil), fiyat: lira(ilk.priceMinor!, para) }) : null;
}

/** Toplu % değişiklikte bir seferde en çok bu kadar ürün (saatlik fiyat yazım sınırı FIYAT_SAATLIK_EN_COK'un yarısı) */
export const TOPLU_EN_COK = 30;
/** Yüzdenin sınırı: −90 % ile +300 % arası (yazım hatası: 1000 % gibi) */
export const TOPLU_YUZDE_EN_AZ = -90;
export const TOPLU_YUZDE_EN_COK = 300;
/** Yuvarlama adımı (kuruş): tam lira, 5 lira ya da yuvarlamasız (kuruş) */
export type TopluAdim = 100 | 500 | 1;

/**
 * Toplu değişikliğin yeni fiyatı (kuruş): eski × (1 + yüzde / 100), adıma en yakın değere yuvarlanır (yarım yukarı), en
 * az 1 ₺. Eski fiyat yoksa ya da 0 ise null
 */
export function topluYeniFiyat(eski: number, yuzde: number, adim: TopluAdim): number | null {
  if (!Number.isInteger(eski) || eski <= 0 || !Number.isFinite(yuzde)) return null;
  // Kuruşta tam sayı hesap: eski × (100 + yüzde) / 100, yüzde en çok bir ondalık (×10)
  const carpan = Math.round((100 + yuzde) * 10);
  const ham = (eski * carpan) / 1000;
  const yeni = Math.round(ham / adim) * adim;
  return Math.max(FIYAT_EN_AZ, Math.min(100_000_000, yeni));
}

/** Yüzde metni: "+10", "-7,5", "%10" → sayı (en çok bir ondalık); anlaşılmazsa null */
export function yuzdeOku(v: string): number | null {
  const t = v.replace(/[%\s]/g, '').replace('−', '-').replace(',', '.');
  if (!/^[+-]?\d{1,3}(\.\d)?$/.test(t)) return null;
  const n = Number(t);
  return Number.isFinite(n) ? n : null;
}

export interface TopluSatir {
  /** Kasadaki ürün kimliği */
  urun: string;
  ad: string;
  /** Yazım yolu: panel (siteden ya da panelden gelen) ya da kasa komutu (kasada açılmış) */
  yol: 'panel' | 'kasa';
  onceki: { m: number; l: number | null };
  yeni: { m: number; l: number | null } | null;
  degisim: Degisim | null;
  /** Yazılamaz: neden (önizlemede gösterilir, gönderilmez) */
  engel: string | null;
  /** Yazılır ama bilinmesi gereken: bekleyen fiyat (önizlemede satırın altında, onayda sayılır) */
  not: string | null;
}

/**
 * Toplu değişikliğin önizleme satırı: iki boyda iki boy da aynı yüzdeyle, tek boyda yalnız M. Değişim seviyesi tek
 * pencereyle aynı kural (`degisimOrani`, iki boyda büyük olan). Hiçbir boy değişmiyorsa (yuvarlama) engel
 */
export function topluSatiri(o: { urun: string; ad: string; yol: 'panel' | 'kasa'; onceki: { m: number; l: number | null }; yuzde: number; adim: TopluAdim; engel?: string | null; not?: string | null; dil?: Dil }): TopluSatir {
  const m = topluYeniFiyat(o.onceki.m, o.yuzde, o.adim);
  const l = o.onceki.l != null && o.onceki.l > 0 ? topluYeniFiyat(o.onceki.l, o.yuzde, o.adim) : null;
  const yeni = m == null ? null : { m, l };
  const degisim = yeni ? enBuyukDegisim([degisimOrani(o.onceki.m, yeni.m), ...(yeni.l != null ? [degisimOrani(o.onceki.l, yeni.l)] : [])]) : null;
  const t = ceviri(o.dil ?? VARSAYILAN_DIL);
  const engel = o.engel ?? (!yeni ? t('kontrol.toplu.okunamadi') : degisim?.seviye === 'yok' ? t('kontrol.toplu.degismiyor') : null);
  return { urun: o.urun, ad: o.ad, yol: o.yol, onceki: o.onceki, yeni, degisim, engel, not: engel ? null : (o.not ?? null) };
}

/**
 * Toplu değişiklikte ürünün panelde bekleyen (anı gelmemiş) fiyatı. Önizlemenin "eski"si bugünkü fiyattır; bekleyen satır
 * o hesabı bozar:
 * - Hemen: yazılır, ama bekleyen fiyat anı gelince yenisinin yerine geçer (not; tek penceredeki uyarının aynısı).
 * - Zamanlı (an T): T'den önce ya da T'de bekleyen satır varsa T'deki fiyat önizlemedekinden farklıdır: yazılmaz (engel;
 *   ürün kendi penceresinden). Yalnız T'den sonra bekleyen satır varsa yazılır, o satır anı gelince yerine geçer (not)
 * `para`: şubenin para biçimi (KP-11/4; verilmezse Türk lirası)
 */
export function topluBekleyen(bekleyen: readonly Pick<PanelBekleyen, 'effectiveFrom' | 'priceMinor'>[], effectiveFrom: string | null, now: number, para?: ParaBicimi, dil: Dil = VARSAYILAN_DIL): { engel: string | null; not: string | null } {
  const c = ceviri(dil);
  const ileri = bekleyen.filter((b) => Date.parse(b.effectiveFrom) > now).sort((a, b) => Date.parse(a.effectiveFrom) - Date.parse(b.effectiveFrom));
  const metin = (b: Pick<PanelBekleyen, 'effectiveFrom' | 'priceMinor'>) => `${anMetni(b.effectiveFrom, dil)}: ${b.priceMinor === null ? c('kontrol.toplu.anaSubeDonus') : lira(b.priceMinor, para)}`;
  if (!ileri.length) return { engel: null, not: null };
  if (effectiveFrom === null) return { engel: null, not: c('kontrol.toplu.bekleyenHemen', { metin: metin(ileri[0]!) }) };
  const t = Date.parse(effectiveFrom);
  const once = ileri.filter((b) => Date.parse(b.effectiveFrom) <= t);
  if (once.length) return { engel: c('kontrol.toplu.bekleyenOnce', { metin: metin(once[0]!) }), not: null };
  return { engel: null, not: c('kontrol.toplu.bekleyenSonra', { metin: metin(ileri[0]!) }) };
}
