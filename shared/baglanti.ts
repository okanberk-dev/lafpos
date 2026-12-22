import { cevir, cevirisiVar, type Dil } from './dil/index.js';
import { ALAN_ADI, ESKI_ENV_ONEKI, SITE_ANAHTAR_ENV } from './eski-adlar.js';
import { ENV_ONEKI, PANEL_ANAHTAR_METNI, yeniEnvAdi } from './pos-env.js';
/**
 * Yönetim › Bağlantı bilgileri: kasa bilgisayarının ayarlar dosyasındaki (Windows kurulumunda
 * veri klasöründeki ayarlar.env) dış sistem adresleri ve anahtarları, panelden girilir. Sunucu yalnız bu listedeki
 * anahtarları yazar (server/lib/ayar-dosyasi.ts); gizli değerler arayüze hiç dönmez, yalnız "tanımlı" bilgisi.
 * Kaydedince bekçi dosyanın değiştiğini görüp sunucuyu yeni ayarlarla yeniden başlatır (birkaç saniye).
 * Pavo'nun adresi ve seri no'su burada değil: Yönetim › Yazarkasa POS'tan girilir, yeniden başlatma gerekmez.
 */

export type ConnFieldKind = 'url' | 'text' | 'secret';

// ─── Şube anahtarı (docs/07-UZAKTAN-ERISIM.md §6) ───────────────────────────

/**
 * Kasanın şube anahtarı: ayarlar dosyasında ayrı satır, ladmin'in dağıttığı ortak `ASILPOS_CLOUD_SECRET`'e dokunmaz.
 * Kafede elle girilir; yurt dışındaki ya da mağaza şubesine panel ortak anahtar yerine bunu gönderebilir
 * (server/sync/baglanti-dagitim.ts, kurulum-kodu.ts). Tek başına da yeter. Tanımlıysa kasa AsilPOS Uzaktan'a giden her isteği bu
 * anahtarla imzalar ve şubesini `SUBE_BASLIGI` ile söyler (server/lib/kafe-anahtari.ts)
 */
export const SUBE_ANAHTARI_ENV = 'ASILPOS_CLOUD_SUBE_SECRET';
/** Uzaktan'ın ortak anahtarının ayarlar dosyasındaki adı */
export const ORTAK_ANAHTAR_ENV = 'ASILPOS_CLOUD_SECRET';
/**
 * Kasanın imzalı isteğindeki şube başlığı (şube etiketi, `subeEtiketi`): bulut imzayı o şubenin kendi anahtarıyla
 * doğrular. Başlık imzaya girmez; yanlış şubeyi söyleyen istek o şubenin anahtarını bilmeden imzayı tutturamaz
 */
export const SUBE_BASLIGI = 'x-laf-sube';
/** Şubenin kendi anahtarının Vercel'deki adı: `ASILPOS_CLOUD_SECRET_<ŞUBE>` ('marina' → ASILPOS_CLOUD_SECRET_MARINA) */
export const subeAnahtarAdi = (sube: string) => `ASILPOS_CLOUD_SECRET_${sube}`;
/**
 * Anahtar değişiminde önceki değerin adı (docs/07-UZAKTAN-ERISIM.md §7): `<ad>_ONCEKI`. Bulut birkaç gün yeni değerle
 * birlikte bunu da kabul eder; kasalar yeni değere gece geçer. Ortak anahtarınki `ASILPOS_CLOUD_SECRET_ONCEKI` ya da
 * eski önekli adı (ikisi birden tanımlıysa ikisi de), şubeninki `ASILPOS_CLOUD_SECRET_<ŞUBE>_ONCEKI`
 */
export const ONCEKI_EKI = '_ONCEKI';
/**
 * Kasa imzalı isteğe 2xx yanıtında bulutun imzayı hangi değerle doğruladığı (api/_kafe.ts `anahtarBasligi`):
 * `simdiki` ya da `onceki` (yalnız `_ONCEKI` ile tuttu). Sır taşımaz; ladmin'in anahtar sınaması kendi değerinin yalnız
 * önceki değer olarak kabul edildiğini bundan anlar (docs/03-ENTEGRASYON.md §4b)
 */
export const ANAHTAR_BASLIGI = 'x-laf-anahtar';
/** Şube anahtarının önceki değerinin Vercel'deki adı ('MARINA' → ASILPOS_CLOUD_SECRET_MARINA_ONCEKI) */
export const subeOncekiAdi = (sube: string) => `${subeAnahtarAdi(sube)}${ONCEKI_EKI}`;
/**
 * Vercel ortamında şube anahtarı adının kalıbı; 1. grup şube etiketi. `ONCEKI` şube adı değil: ortak anahtarın önceki
 * değeri (`ASILPOS_CLOUD_SECRET_ONCEKI`); o adla bir şube kendi anahtarını alamaz, ortak anahtarla çalışır
 */
export const SUBE_ANAHTARI_RE = /^ASILPOS_CLOUD_SECRET_(?!ONCEKI$)([A-Z0-9]{1,32})$/;
/** Şube anahtarının önceki değerinin adının kalıbı; 1. grup şube etiketi */
export const SUBE_ONCEKI_RE = /^ASILPOS_CLOUD_SECRET_([A-Z0-9]{1,32})_ONCEKI$/;
/**
 * Dükkânın şubeye bağlanma kanıtı (api/_kafe.ts `dukkanKanitiTutar`): kasa şube anahtarıyla imzalı özet ve rapor
 * itmesine ekler. Değer HMAC-SHA256(kurulumun kendi anahtarı, `dukkanKanitMetni`), base64url: "bu dükkân (Merkez kurulum
 * kimliği) bu şubenin". Kurulumun anahtarı yalnız o kasada ve Merkez kaydında olduğu için başka şubenin kasası
 * başkasının dükkânını kendine bağlayamaz
 */
export const DUKKAN_KANIT_BASLIGI = 'x-laf-dukkan-kanit';
/**
 * Bulutun 403 kodu: istek şube anahtarıyla imzalı ama istenen dükkân ya da restoran o şubeye bağlı değil (api/_kafe.ts
 * `subeErisimi`). Ortak anahtarı da olan kasa aynı isteği ortak anahtarla yineler (server/lib/kafe-anahtari.ts `kafeFetch`)
 */
export const BAGSIZ_KODU = 'branch_not_bound';
/**
 * Bulutun 403 kodu: kasa dükkânın kendisi olduğunu kanıtladı ama bağ kanıtla kurulamaz (api/uzaktan.ts `kanitlaBagla`):
 * dükkân kendi anahtarı olan başka bir şubeye bağlı ya da Merkez kaydı başka bir şube kodu taşıyor. Yalnız sahip AsilPOS
 * Uzaktan › Merkez'den seçer; kasa bunu Bağlantı bilgileri'nde ve gönderimin hatasında söyler
 */
export const BAG_RED_KODU = 'branch_bind_refused';
/**
 * Merkez'deki şube kodu bu şubenin mi: kurulumun yazdığı kod etiketin ilk 12 karakteridir (server/sync/merkez.ts
 * `kayitSube`; Merkez'in kod sınırı), sahibin yazdığı kodda tire ve küçük harf önemsiz. Kısaltma ("TZL") şubenin sayılmaz
 */
export const subeKoduMu = (kod: unknown, sube: string): boolean => subeEtiketi(kod)?.slice(0, 12) === sube.slice(0, 12);
export const dukkanKanitMetni = (dukkan: string, sube: string) => `asilpos-dukkan-sube\n${dukkan}\n${sube}`;

/**
 * Panelin (ladmin) yerleşik adresi: kasada LAFMALIYET_URL ve kurulum kodu dosyası yokken kasa açılışı bu adrese gider
 * (server/sync/ladmin-acilis.ts; pencerede değiştirilebilir). Bağlantı bilgileri'ndeki adres alanının örneği de bu
 */
export const VARSAYILAN_PANEL_ADRESI = 'https://ladmin.laffogato.net';

export interface ConnField {
  key: string;
  label: string;
  kind: ConnFieldKind;
  placeholder?: string;
  hint?: string;
  /** Gizli anahtarın en kısa boyu (karşı sistem bundan kısasını reddeder) */
  minLength?: number;
  /** Boş kalabilir: bağlantı onsuz da çalışır (kartın "Tanımlı" rozeti onu beklemez) */
  optional?: boolean;
  /**
   * Yalnız site kökü (imzalı uçların yolu adrese eklenir, imza yolu da kapsar): https şart (yerel ağda http olur),
   * yol, sorgu ve kullanıcı bilgisi yazılmaz
   */
  originOnly?: boolean;
}

export interface ConnGroup {
  id: string;
  title: string;
  desc: string;
  fields: ConnField[];
}

export const CONN_GROUPS: ConnGroup[] = [
  {
    id: 'lafmaliyet',
    title: 'Asil yönetim paneli',
    desc: 'Gün sonu, ürün satış listesi ve maliyetler maliyet paneline gider',
    fields: [
      { key: 'LAFMALIYET_URL', label: 'Adres', kind: 'url', placeholder: VARSAYILAN_PANEL_ADRESI, originOnly: true },
      { key: 'LAFMALIYET_SYNC_SECRET', label: 'Anahtar', kind: 'secret', minLength: 32, hint: `Paneldeki ${PANEL_ANAHTAR_METNI} ile aynı, en az 32 karakter` },
    ],
  },
  {
    id: 'uzaktan',
    title: 'AsilPOS Uzaktan',
    desc: 'Uzaktan raporlar, bulut yedeği, lisans, güncelleme seçimi ve telefon bildirimleri',
    fields: [
      { key: 'ASILPOS_CLOUD_URL', label: 'Adres', kind: 'url', placeholder: `https://${ALAN_ADI}` },
      { key: 'ASILPOS_CLOUD_SECRET', label: 'Anahtar', kind: 'secret', minLength: 32, hint: 'Vercel’deki ASILPOS_CLOUD_SECRET ile aynı, en az 32 karakter' },
      {
        key: SUBE_ANAHTARI_ENV,
        label: 'Şube anahtarı',
        kind: 'secret',
        minLength: 32,
        optional: true,
        hint: 'Bu şubenin kendi anahtarı varsa: Vercel’deki ASILPOS_CLOUD_SECRET_<ŞUBE> ile aynı. Boşsa ortak anahtar kullanılır',
      },
    ],
  },
  {
    id: 'site',
    title: 'Site',
    desc: 'Menü ve fiyatlar, online siparişler, Tükendi, karaoke rezervasyonları. Deneme bittikten sonra açın; adres boşken siteye hiç bağlanılmaz',
    fields: [
      { key: 'LAFFOGATO_URL', label: 'Adres', kind: 'url', placeholder: 'https://laffogato.net', originOnly: true },
      { key: 'LAFFOGATO_SYNC_SECRET', label: 'Anahtar', kind: 'secret', minLength: 32, hint: `Sitedeki ${SITE_ANAHTAR_ENV} ile aynı, en az 32 karakter` },
    ],
  },
  {
    id: 'tokenx',
    title: 'Token yazarkasa (TokenX Connect)',
    desc: 'Token · Beko cihazı bulut üzerinden; değerleri Token verir',
    fields: [
      { key: 'TOKENX_AUTH_URL', label: 'Kimlik adresi', kind: 'url' },
      { key: 'TOKENX_BASKET_URL', label: 'Sepet adresi', kind: 'url' },
      { key: 'TOKENX_SETTINGS_URL', label: 'Ayar adresi', kind: 'url', hint: 'Boşsa sepet adresi kullanılır', optional: true },
      { key: 'TOKENX_CLIENT_ID', label: 'Uygulama kimliği', kind: 'text' },
      { key: 'TOKENX_CLIENT_SECRET', label: 'Uygulama anahtarı', kind: 'secret' },
      { key: 'TOKENX_TERMINAL_ID', label: 'Terminal', kind: 'text', hint: 'Cihazdaki karekodda, AV ya da AT ile başlar' },
      { key: 'TOKENX_BRANCH_ID', label: 'Şube', kind: 'text', hint: 'Masada ödeme için', optional: true },
      { key: 'TOKENX_APP_RESOURCE', label: 'Uygulama kaynağı', kind: 'text', hint: 'Token isterse', optional: true },
      { key: 'ASILPOS_PUBLIC_URL', label: 'AsilPOS’un internet adresi', kind: 'url', hint: 'Webhook için; boşsa durum sorulur', optional: true },
      { key: 'TOKENX_WEBHOOK_SECRET', label: 'Webhook anahtarı', kind: 'secret', minLength: 16, optional: true },
    ],
  },
  {
    id: 'yemeksepeti',
    title: 'Yemeksepeti',
    desc: 'Restoranın POS kimliği Asil yönetim panelinde üretilir; entegratörün bilgileri AsilPOS Uzaktan’da (merkezde) durur',
    fields: [
      { key: 'YEMEKSEPETI_REMOTE_ID', label: 'POS kimliği (remoteId)', kind: 'text' },
      { key: 'YEMEKSEPETI_RESTORAN_KODU', label: 'Yemeksepeti restoran kodu', kind: 'text', hint: 'Ör. a83x; bilgi için', optional: true },
    ],
  },
  {
    id: 'getir',
    title: 'Getir Yemek',
    desc: 'Getir’in verdiği anahtarlar; AsilPOS Uzaktan da tanımlı olmalı',
    fields: [
      { key: 'GETIR_APP_SECRET_KEY', label: 'Uygulama anahtarı', kind: 'secret' },
      { key: 'GETIR_RESTAURANT_SECRET_KEY', label: 'Restoran anahtarı', kind: 'secret' },
      { key: 'GETIR_API_URL', label: 'API adresi', kind: 'url', hint: 'Boşsa canlı; test için Getir’in verdiği adres', optional: true },
    ],
  },
  {
    id: 'trendyol',
    title: 'Trendyol Go',
    desc: 'Satıcı panelinden; Uber Eats Türkiye siparişleri de buradan',
    fields: [
      { key: 'TRENDYOL_SUPPLIER_ID', label: 'Satıcı no', kind: 'text' },
      { key: 'TRENDYOL_API_KEY', label: 'API anahtarı', kind: 'secret' },
      { key: 'TRENDYOL_API_SECRET', label: 'Gizli anahtar', kind: 'secret' },
      { key: 'TRENDYOL_EXECUTOR_EMAIL', label: 'İşlemi yapan e-posta', kind: 'text', hint: 'Satıcı panelindeki kullanıcı', optional: true },
      { key: 'TRENDYOL_API_URL', label: 'API adresi', kind: 'url', hint: 'Boşsa canlı', optional: true },
    ],
  },
];

/**
 * Kartın ve alanın seçili dildeki metni (KS37): Türkçede tablodaki metnin kendisi (Türkçe ekran ve sunucunun iletileri
 * değişmez), başka dilde sözlükten (`baglanti.grup.<kimlik>.ad` / `.aciklama`, `baglanti.alan.<ANAHTAR>.ad` / `.ipucu`;
 * ortak "Adres" ve "Anahtar" `baglanti.alan.adres` / `.anahtar`). Sözlükte olmayan metin Türkçe kalır
 */
const sozluk = (dil: Dil, anahtar: string, turkce: string, degerler?: Record<string, string>) => (dil !== 'tr' && cevirisiVar(dil, anahtar) ? cevir(dil, anahtar, degerler) : turkce);
export const grupAdi = (g: ConnGroup, dil: Dil = 'tr') => sozluk(dil, `baglanti.grup.${g.id}.ad`, g.title);
export const grupAciklamasi = (g: ConnGroup, dil: Dil = 'tr') => sozluk(dil, `baglanti.grup.${g.id}.aciklama`, g.desc);
const ORTAK_ALAN_ADI: Record<string, string> = { Adres: 'baglanti.alan.adres', Anahtar: 'baglanti.alan.anahtar' };
export function alanAdi(f: ConnField, dil: Dil = 'tr'): string {
  const ozel = `baglanti.alan.${f.key}.ad`;
  return sozluk(dil, cevirisiVar(dil, ozel) ? ozel : (ORTAK_ALAN_ADI[f.label] ?? ozel), f.label);
}
/** İpucunun yer tutucusu (`{ad}`): panelin anahtarının adı (yeni ve eski adıyla) ya da sitenin anahtarının adı */
export function alanIpucu(f: ConnField, dil: Dil = 'tr'): string | undefined {
  if (!f.hint) return undefined;
  const ad = f.key === 'LAFMALIYET_SYNC_SECRET' ? cevir(dil, 'baglanti.eskiAdiyla', { yeni: `${ENV_ONEKI}SYNC_SECRET`, eski: `${ESKI_ENV_ONEKI}SYNC_SECRET` }) : SITE_ANAHTAR_ENV;
  return sozluk(dil, `baglanti.alan.${f.key}.ipucu`, f.hint, { ad });
}

export const CONN_FIELDS: ConnField[] = CONN_GROUPS.flatMap((g) => g.fields);
const BY_KEY = new Map(CONN_FIELDS.map((f) => [f.key, f]));
export const connField = (key: string): ConnField | undefined => BY_KEY.get(key);

/**
 * Buluttan gelen platform anahtarları (#75 İş 2): sahip bunları bir kez Vercel'deki AsilPOS Uzaktan projesine girer, kasa
 * imzalı uçtan (`GET /api/uzaktan/anahtarlar`) açılışta ve 10 dakikada bir çeker (server/sync/platform-anahtar.ts).
 * Bulutta dolu olan yerel değeri ezer, bulutta boşsa yerel kalır. Ad listesi sabit: uç yalnız bunları verir
 */
export const CLOUD_KEY_GROUPS = [
  { id: 'trendyol', label: 'Trendyol', keys: ['TRENDYOL_SUPPLIER_ID', 'TRENDYOL_API_KEY', 'TRENDYOL_API_SECRET', 'TRENDYOL_EXECUTOR_EMAIL'] },
  { id: 'yemeksepeti', label: 'Yemeksepeti', keys: ['YEMEKSEPETI_REMOTE_ID', 'YEMEKSEPETI_RESTORAN_KODU'] },
  // PS2-Getir (4 Aralık 2026): uygulama ve restoran anahtarı. API adresi (GETIR_API_URL) bilerek yok: sırlar kasanın
  // `.env`'indeki ya da Getir'in canlı adresinden başka bir yere gönderilmesin (Trendyol'da da adres yok)
  { id: 'getir', label: 'Getir Yemek', keys: ['GETIR_APP_SECRET_KEY', 'GETIR_RESTAURANT_SECRET_KEY'] },
] as const;
export const CLOUD_KEYS: readonly string[] = CLOUD_KEY_GROUPS.flatMap((g) => g.keys);

const TR_ASCII: Record<string, string> = { ç: 'c', Ç: 'C', ğ: 'g', Ğ: 'G', ı: 'i', İ: 'I', ö: 'o', Ö: 'O', ş: 's', Ş: 'S', ü: 'u', Ü: 'U' };

/** Şube kimliği yazımı (Yönetim › Ayarlar): Türkçe harf ASCII'ye (MARINA, Marına → marina); büyük I silinmez */
export function branchSlug(v: string): string {
  return v
    .replace(/[çÇğĞıİöÖşŞüÜ]/g, (c) => TR_ASCII[c] ?? c)
    .toLowerCase()
    .replace(/[^a-z0-9-]/g, '')
    .slice(0, 24);
}

/**
 * Şubenin Vercel ortamındaki adı: büyük harf, Türkçe karaktersiz, yalnız harf ve rakam ('marina' → 'MARINA',
 * 'tuzla-2' → 'TUZLA2', 'Kadıköy' → 'KADIKOY'). Boş ya da geçersizse null: şubesi bilinmeyen kasa hiçbir platform
 * anahtarı almaz
 */
export function subeEtiketi(branchId: unknown): string | null {
  if (typeof branchId !== 'string') return null;
  const s = branchId
    .trim()
    .replace(/[çÇğĞıİöÖşŞüÜ]/g, (c) => TR_ASCII[c] ?? c)
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '');
  return /^[A-Z0-9]{1,32}$/.test(s) ? s : null;
}

/**
 * Platform anahtarları şubeye göre (#75): bulutta her değer `<PLATFORM>_<ŞUBE>_<ALAN>` adıyla durur
 * (TRENDYOL_API_KEY + TUZLA → TRENDYOL_TUZLA_API_KEY, YEMEKSEPETI_REMOTE_ID + MARINA → YEMEKSEPETI_MARINA_REMOTE_ID).
 * Öneksiz eski adlar hiçbir kasaya verilmez: bir şubenin anahtarı yanlışlıkla öbürüne gitmesin
 */
export function subeKeyName(key: string, sube: string): string {
  const group = CLOUD_KEY_GROUPS.find((g) => (g.keys as readonly string[]).includes(key));
  if (!group) throw new Error(`Bulut anahtarı değil: ${key}`);
  const prefix = `${group.id.toUpperCase()}_`;
  return `${prefix}${sube}_${key.slice(prefix.length)}`;
}

/** Buluttan gelen değerlerin süzgeci: yalnız listedeki anahtarlar, dolu ve alanın kuralına uyanlar */
export function cleanCloudKeys(raw: unknown): Record<string, string> {
  const out: Record<string, string> = {};
  if (!raw || typeof raw !== 'object') return out;
  for (const key of CLOUD_KEYS) {
    const v = (raw as Record<string, unknown>)[key];
    const field = connField(key);
    if (typeof v !== 'string' || !field) continue;
    const r = checkConnValue(field, v);
    if ('value' in r && r.value) out[key] = r.value;
  }
  return out;
}

/** Yerel ağ adı ya da adresi: bu adreslere düz http olur (deneme sunucusu, kafedeki başka bilgisayar) */
function localHost(host: string): boolean {
  const h = host.replace(/^\[|\]$/g, '').toLowerCase();
  if (h === 'localhost' || h.endsWith('.local') || h === '::1') return true;
  const m = /^(\d+)\.(\d+)\.\d+\.\d+$/.exec(h);
  if (!m) return false;
  const [a, b] = [Number(m[1]), Number(m[2])];
  return a === 127 || a === 10 || (a === 192 && b === 168) || (a === 172 && b >= 16 && b <= 31);
}

/** Panelin adresini taşıyan ayar ve yönetim konsolunun alan adı (panel adresi olarak kabul edilmez) */
const PANEL_ADRESI = 'LAFMALIYET_URL';
const KONSOL_ADRESI = /^yonetim\./i;

/**
 * Yazılacak değerin denetimi: boş değer "kaldır" demektir (null). Satır sonu, boşluk ve tırnak kabul edilmez (dosyada tek
 * satır kalmalı, sunucunun okuyucusu tırnağı soyar). Adres http(s) olmalı. Hata ekranın dilinde ileti (sunucu Türkçesini
 * yazar; varsayılan), yoksa temiz değer
 */
export function checkConnValue(field: ConnField, raw: string, dil: Dil = 'tr'): { value: string | null } | { error: string } {
  const hata = (anahtar: Parameters<typeof cevir>[1], degerler: Record<string, string | number> = {}) => ({ error: cevir(dil, anahtar, { alan: alanAdi(field, dil), ...degerler }) });
  const value = raw.trim();
  if (!value) return { value: null };
  if (/[\r\n]/.test(value) || value.length > 500) return hata('baglanti.hata.tekSatir');
  if (/\s/.test(value) || /^["']|["']$/.test(value)) return hata('baglanti.hata.bosluk');
  if (field.kind === 'url') {
    let u: URL;
    try {
      u = new URL(value);
    } catch {
      return hata('baglanti.hata.https');
    }
    if (u.protocol !== 'https:' && u.protocol !== 'http:') return hata('baglanti.hata.https');
    if (field.originOnly) {
      if (u.protocol === 'http:' && !localHost(u.hostname)) return hata('baglanti.hata.httpYerel');
      if (u.pathname.replace(/\/+$/, '') || u.search || u.hash || u.username || u.password)
        return hata('baglanti.hata.yalnizSite', { ornek: field.placeholder ?? 'https://site.com' });
      // Panelin adresi yerine yönetim konsolunun adresi yazılmasın (28 Kas 2026): konsol kasaya hiçbir uç sunmaz, gün sonu
      // ve bağlantı sorgusu 404 alırdı. Konsol panelle aynı alan adında "yonetim." ile başlar
      if (field.key === PANEL_ADRESI && KONSOL_ADRESI.test(u.hostname))
        return hata('baglanti.hata.konsol', { ornek: field.placeholder ?? 'https://ladmin.laffogato.net' });
      return { value: u.origin };
    }
    return { value: value.replace(/\/+$/, '') };
  }
  if (field.minLength && value.length < field.minLength) return hata('baglanti.hata.enAz', { sayi: field.minLength });
  return { value };
}

/**
 * Yapıştırılan ayar satırları (ANAHTAR=değer; # yorum) → anahtarlar. Sahibe verilen kurulum dosyası
 * (asilpos-kasa-ayarlari.env) olduğu gibi yapıştırılabilir; bilinmeyen anahtarlar ayrı listelenir. Satır sonundaki not
 * değer değildir; notu "(deneme bittikten sonra)" olan satır şimdi yazılmaz (`later`: site bağlantısı deneme bitince
 * açılır, docs/03-ENTEGRASYON.md §8). Eski adla yazılmış satır (ad değişikliğinden önceki dosya) yeni adla okunur
 */
export function parseEnvLines(text: string): { values: Record<string, string>; unknown: string[]; later: string[] } {
  const values: Record<string, string> = {};
  const unknown: string[] = [];
  const later: string[] = [];
  for (const raw of text.replace(/^\uFEFF/, '').split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith('#')) continue;
    const eq = line.indexOf('=');
    if (eq < 1) continue;
    const key = yeniEnvAdi(line.slice(0, eq).trim());
    let value = line.slice(eq + 1).trim();
    const note = /\s+\(([^()]*)\)$/.exec(value);
    if (note) value = value.slice(0, note.index).trim();
    if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) value = value.slice(1, -1);
    if (!/^[A-Z][A-Z0-9_]*$/.test(key)) continue;
    if (!key.startsWith('PAVO_') && !BY_KEY.has(key)) unknown.push(key);
    else if (note && /deneme/i.test(note[1]!)) later.push(key);
    else values[key] = value;
  }
  return { values, unknown, later };
}
