import { ekYetkileriniSuz, komutKapisi, profilKapaliMetni } from '@shared/profil-ekranlari';
import { kasadaAcik } from '../lib/profil-kapisi';
import { kasaProfili } from '../lib/profil';
import { tutarIcerir } from '@shared/money';
import { constants, createHmac, generateKeyPairSync, privateDecrypt, timingSafeEqual } from 'node:crypto';
import { asc, eq, inArray } from 'drizzle-orm';
import {
  anahtarImzaMetni,
  type AyarServis,
  durumParmakIzi,
  DENEME_ESKIDI,
  GUN_SONU_OMRU_MS,
  imzaMetni,
  KOMUT_ID_RE,
  KOMUT_OMRU_MS,
  HER_KASADAKI_TURLER,
  komutDogrula,
  komutOzeti,
  type KomutSonucu,
  type KomutTuru,
  type KomutVerisi,
  KONTROL_SURUM,
  type KontrolDurumu,
  KUYRUK_EN_COK,
  type NabizKontrol,
  type OzetAdlari,
  ozetAdi,
  type PersonelDuzenle,
  type PersonelEkle,
  type PersonelPin,
  type RolYetki,
  SAAT_PAYI_MS,
  sahipNedeni,
  type SecenekSatis,
  secenekOzetAdi,
  type SonucDurumu,
  type UrunSatis,
  UYE_ROLLERI,
  type UyeRolu,
  uyeYapabilir,
  type SecenekGrubu,
  type UrunEkle,
  type SecenekDuzenle,
  type GunSonu,
  type UrunGorsel,
  type UrunGorunum,
  type UrunDuzenle,
  type UrunKaldir,
  type SurumDonus,
  type SurumSabit,
  type AyarKapanis,
  type GunAcilis,
  type DenemeBitir,
  type MenuIkiz,
  type MenuPanel,
  type PlatformIkiz,
  KONTROL_DURUM_EN_COK,
  SONUC_MESAJ_EN_COK,
  sonucMetniniKisalt,
} from '@shared/kontrol';
import { IKIZ_OZET_EN_COK_BAYT, type IkizOzeti } from '@shared/menu-ikiz';
import type { GecisKaydi, GecisRaporu } from '@shared/panel-menu';
import type { BulkCloseResultDTO, OpenChecksDTO } from '@shared/types';
import { ayarOzeti } from '@shared/ayar-farki';
import { PANEL_ADI } from '@shared/platform-panel';
import { ALL_PERMISSIONS, type Role, ROLES, rolePermissions } from '@shared/permissions';
import { serviceModeOf } from '@shared/service-mode';
import { db, schema, tx } from '../db/client';
import { kontrolAnahtari } from '../lib/kafe-anahtari';
import { internalActors, isValidPin, remoteActor } from '../lib/auth';
import { Effects } from '../lib/effects';
import { getSettings, getSyncState, setSyncState } from '../lib/settings';
import { MIN_SECRET_LENGTH } from '../lib/signature';
import { getOpenDay } from '../services/orders';
import { ozetParasi } from '../lib/para';
import { etkinKodsuzOranBelirsiz, etkinVergiKodlari, etkinVergiOranlari, etkinVergiYazimi, kdvOranHatasi } from '@shared/vergi';
import { subeParasi } from '@shared/uzaktan-sube';
import { identity } from './merkez';
import { panelMenuUzaktanOzeti } from './panel-menu';
import { ikizUzaktanOzeti } from './menu-ikiz';
import { bitirilenSonuc, denemeOzeti, uzaktanBitirilir } from '../services/deneme-uzaktan';

/**
 * Uzaktan yönetim, kasa tarafı (docs/UZAKTAN-YONETIM.md; sözleşme shared/kontrol.ts). Merkez nabzı (sync/merkez.ts)
 * her istekte kasanın yönetim özetinin parmak izini, gerektiğinde özetin kendisini ve bildirilmemiş sonuçları götürür;
 * yanıtta gelen komutları burası uygular. Ayrı yoklama ve ayrı zamanlayıcı yok.
 *
 * Her komut sırayla: doğrulama (`komutDogrula`, alanlar sabit sırayla yeniden kurulur) → imza (doğrulanmış veriden
 * `imzaMetni`, bu kurulumun kimliği ve üyenin rolüyle, kafenin ortak anahtarıyla HMAC-SHA256, sabit zamanlı
 * karşılaştırma) → daha önce işlendi mi (son 500 kimlik; daha eskisi için alt sınır) → süre (`KOMUT_OMRU_MS`; gün sonu
 * `GUN_SONU_OMRU_MS` ve istekten sonra açılan gün; gelecekten `SAAT_PAYI_MS`) → kasada uzaktan yönetim açık mı → üyenin
 * rolü bu işlemi verebilir mi (hedefin kasadaki gerçek rolüyle: `uyeYapabilir`) → PIN'i özel anahtarla çözer → kasanın
 * yönetim ekranının kullandığı uca süreç içi istek (yönetici patron olmayan kimlikle: remoteActor). Yetki, doğrulama,
 * denetim kaydı ve canlı olaylar o uçtadır; burada ayrı iş kuralı yok. Açık PIN hiçbir günlüğe, sonuca, denetim kaydına
 * ya da sync state'e yazılmaz.
 *
 * Tarayıcı demosunda yüklenmez: modülü yalnız Merkez açıkken nabız tembel yükler, demoda Merkez hiç açılmaz (RSA'nın
 * demo karşılığı yok; demo/shims/crypto.ts adları yalnız derleme için verir).
 */

const ANAHTAR = 'kontrol.anahtar';
const ISLENEN = 'kontrol.islenen';
const SONUCLAR = 'kontrol.sonuclar';
const GONDERILEN = 'kontrol.gonderilen';
/** Listeden düşen en yeni komutun anı: bundan eski ya da aynı anlı, listede olmayan komut uygulanmaz (tekrar) */
const TABAN = 'kontrol.taban';
/** Tekrar oynatmaya karşı hatırlanan son komutlar; listeden düşenler için TABAN */
const ISLENEN_EN_COK = 500;
/** Bildirilmeyi bekleyen en çok sonuç (internet yokken birikir) ve bir nabızda giden en çok sonuç (nabız gövdesi küçük kalsın) */
const SONUC_EN_COK = 200;
const NABIZ_SONUC_EN_COK = 20;
/** Sonuç iletisi bulutun sakladığı boyda (`SONUC_MESAJ_EN_COK`); uzunu sözcük sınırında kısaltılır, önemli kısım başta */
const MESAJ_EN_COK = SONUC_MESAJ_EN_COK;
const SAAT_MS = 3_600_000;

interface Anahtar {
  /** Açık anahtar: SPKI (DER), base64 */
  pub: string;
  /** Özel anahtar: PKCS8 (PEM); yalnız bu veritabanında */
  priv: string;
}

/** İşlenmiş komut: kimliği ve sonucu (aynı komut yeniden gelirse uygulanmaz, sonucu yeniden bildirilir) */
interface Islenen {
  id: string;
  durum: SonucDurumu;
  mesaj: string;
  at: number;
  /** Komutun buluttaki anı (imzalı): listeden düşünce alt sınır olur */
  komutAt: number;
  /** Kasanın kendi adlarıyla özet (yeniden bildirilirken de gider) */
  ozet?: string;
}

const isRecord = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);

// ─── Anahtar ve özet ─────────────────────────────────────────────────────────

/**
 * Kasanın anahtar çifti (RSA-OAEP 2048, SHA-256): ilk gerektiğinde üretilir ve hep aynı kalır. Açık anahtar özetle
 * buluta gider (tarayıcı PIN'i onunla şifreler), özel anahtar yalnız bu veritabanında
 */
function anahtar(): Anahtar {
  const kayitli = getSyncState<Anahtar>(ANAHTAR);
  if (kayitli?.pub && kayitli.priv) return kayitli;
  const { publicKey, privateKey } = generateKeyPairSync('rsa', {
    modulusLength: 2048,
    publicKeyEncoding: { type: 'spki', format: 'der' },
    privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
  });
  const yeni: Anahtar = { pub: publicKey.toString('base64'), priv: privateKey };
  setSyncState(ANAHTAR, yeni);
  return yeni;
}

/**
 * Son giriş saat başına yuvarlanır: her PIN girişinde özetin parmak izi değişip nabızla yeniden gitmesin (Redis bütçesi;
 * panel için "bugün 14 sularında" yeter)
 */
const saatBasi = (t: number | null) => (t == null ? null : Math.floor(t / SAAT_MS) * SAAT_MS);

/** Kasanın yönetim özeti: personel (PIN ve PIN özeti yok), rollerin yetkileri, servis modu, açık anahtar */
function yonetimOzeti(now: number): KontrolDurumu {
  const s = getSettings();
  const users = db
    .select({ id: schema.users.id, name: schema.users.name, role: schema.users.role, color: schema.users.color, active: schema.users.active, maxDiscountPct: schema.users.maxDiscountPct, lastLoginAt: schema.users.lastLoginAt })
    .from(schema.users)
    .orderBy(asc(schema.users.name), asc(schema.users.id))
    .all();
  const matrix = s.rolePermissions;
  const pub = anahtar().pub;
  const kafe = kontrolAnahtari();
  const vergi = kasaProfili().vergi;
  const para = subeParasi(kasaProfili());
  return {
    v: KONTROL_SURUM,
    at: now,
    acik: s.remoteControl !== false,
    // Denemeyi bitirmeyi yalnız denemesi süren, stoğu olan mağaza bildirir; öbür kasaların listesi bugünkü gibi
    turler: uzaktanBitirilir() ? [...HER_KASADAKI_TURLER, 'deneme.bitir'] : [...HER_KASADAKI_TURLER],
    anahtar: pub,
    // Bulut anahtarı panele yalnız bu imza tutarsa verir: Redis'e yazabilen biri anahtarı kendininkiyle değiştiremez.
    // İmza uzaktan yönetimin anahtarıyla (bulut kabul ettiyse şube anahtarı, değilse ortak; server/lib/kafe-anahtari.ts
    // kontrolAnahtari); şube anahtarıyla imzalıysa şube de yazılır: bulut bu kasanın komutlarını o şubenin anahtarıyla
    // imzalar, açık anahtarı onunla doğrular
    ...(kafe.key.length >= MIN_SECRET_LENGTH ? { anahtarImza: createHmac('sha256', kafe.key).update(anahtarImzaMetni(identity(now).id, pub)).digest('base64url') } : {}),
    ...(kafe.sube ? { sube: kafe.sube } : {}),
    personel: users.map((u) => ({ id: u.id, ad: u.name, rol: u.role, renk: u.color, aktif: u.active, indirim: u.maxDiscountPct, sonGiris: saatBasi(u.lastLoginAt) })),
    // Yetkiler listedeki sırayla: aynı set her zaman aynı parmak izini verir
    roller: ROLES.map((rol) => {
      // Mağazaya özel ekin yetkileri (iade) ek kapalıyken yok: kafenin rol setleri ve parmak izi bugünkü gibi
      const set = ekYetkileriniSuz(rolePermissions(rol, matrix), kasaProfili());
      return { rol, izinler: ALL_PERMISSIONS.filter((p) => set.includes(p)), ozel: !!matrix[rol], kisi: users.filter((u) => u.active && u.role === rol).length };
    }),
    servisModu: serviceModeOf(s),
    // KASA-24S (yalnız ekleme; parmak izine girer): Uzaktan'daki kapanış saati ve açılış nakdi düzeltmesi bununla
    kapanis: { saat: s.closingTime ?? null, otomatik: !!s.autoDayEnd, otomatikSaat: s.autoDayEndHour },
    gun: acikGun(),
    // GEÇ-OTO (yalnız ekleme): Uzaktan'ın menü kaynağı kartı yalnız geçiş döneminde (`karma`)
    menu: panelMenuUzaktanOzeti(),
    // TUT-1 (yalnız ekleme): Uzaktan "Tümü"de şubelerin ayar farkı; yalnız listedeki ayarlar, sır yok
    ayarlar: ayarOzeti(s as unknown as Record<string, unknown>),
    // UG1 (yalnız ekleme): uzaktan gün sonunda açık adisyonların iptali (`GunSonu.acik`)
    gunSonuIptal: true,
    // K1 (yalnız ekleme): hızlı komut sorusu (sync/komut-sinyali.ts); Uzaktan beklenen süreyi buna göre yazar
    hizliKomut: true,
    // 0.42.0 (yalnız ekleme): `urun.duzenle`'nin `istasyon` alanı (sipariş fişinin yeri; ikiz kartının "Fişin yerini eşitle"si)
    urunIstasyon: true,
    // KS23 (yalnız ekleme): vergi görüntüsü, yalnız profilinde vergi bölümü olan kasada (Türkiye kasasının özeti aynı).
    // Uzaktan ürün komutunun oranları ve kodları bundan; kasa komutu yine kendi profiliyle denetler (komutIsle)
    ...(vergi ? { vergi } : {}),
    // K2-04 (yalnız ekleme): para biçimi, yalnız Türk lirası dışında çalışan kasada: bulut bekleyen işlemin tutarını bununla yazar
    ...(para ? { para } : {}),
  };
}

/**
 * Kasanın Uzaktan özeti: yönetim özeti ve (ikizi olan şubede) yerel ikizler. Bulut 64 KB'tan büyük özeti hiç saklamaz
 * (`KONTROL_DURUM_EN_COK`): ikiz listesi kalan bütçeye sığdırılır, sığmazsa alan düşer; gün ve personel eskide kalmasın
 */
export function kontrolDurumu(now = Date.now()): KontrolDurumu {
  let d = yonetimOzeti(now);
  // Denemeyi bitirmenin son önizlemesi: yalnız türü bildiren kasada, sayılar istendikten sonra. Sığmazsa alan düşer
  const deneme = d.turler.includes('deneme.bitir') ? denemeOzeti() : undefined;
  if (deneme && Buffer.byteLength(JSON.stringify(d)) + Buffer.byteLength(JSON.stringify(deneme)) + 1024 <= KONTROL_DURUM_EN_COK) d = { ...d, deneme };
  // MARINA-İKİZ (yalnız ekleme): ikizi olmayan şubede alan yok (Uzaktan kartı göstermez)
  const ikiz = ikizAlani(now, KONTROL_DURUM_EN_COK - Buffer.byteLength(JSON.stringify(d)) - 1024);
  return ikiz ? { ...d, ikiz } : d;
}

/** Yerel ikizlerin Uzaktan özeti `butce` bayta sığdırılmış; okunamazsa ya da sığmazsa yok (özet bozulmasın) */
function ikizAlani(now: number, butce: number): IkizOzeti | undefined {
  try {
    const ikiz = ikizUzaktanOzeti(now, Math.min(IKIZ_OZET_EN_COK_BAYT, butce));
    return ikiz && Buffer.byteLength(JSON.stringify(ikiz)) <= butce ? ikiz : undefined;
  } catch {
    return undefined;
  }
}

/** Açık gün (Uzaktan'ın açılış nakdi düzeltmesi için): kimlik, Z, açılış nakdi, açanın adı; yoksa null */
function acikGun(): KontrolDurumu['gun'] {
  const day = getOpenDay(db);
  if (!day) return null;
  const acan = day.openedBy ? (db.select({ name: schema.users.name }).from(schema.users).where(eq(schema.users.id, day.openedBy)).get()?.name ?? null) : null;
  return { id: day.id, z: day.zNo, acilis: day.openingCash, acan };
}

const islenenler = () => getSyncState<Islenen[]>(ISLENEN) ?? [];
const bekleyenler = () => getSyncState<KomutSonucu[]>(SONUCLAR) ?? [];

/**
 * İşlenmiş komutun sonucu (son 500 içinde); kasa henüz görmediyse ya da komut hâlâ sürüyorsa null. "Gün sonu al ve
 * güncelle"de Merkez'in güncelleme isteği bu gün sonunun sonucuna bağlıdır (sync/merkez.ts takeRemoteUpdate): sürerken
 * bekler. Yarıda kalan işlem reddedilmiş sayılır.
 * İmzası ya da verisi tutmayan komut işlenmiş listeye yazılmaz, yalnız bildirilecek sonuca (komutIsle): onun reddi de
 * görülür. Yoksa bağlı istek 30 dakika bekleyip "uygulanmadı" diye kapanıyordu (inceleme, 23 Kas 2026)
 */
export const komutDurumu = (id: string): SonucDurumu | null => (surenler.has(id) ? null : ((islenenler().find((x) => x.id === id) ?? bekleyenler().find((x) => x.id === id))?.durum ?? null));

/**
 * Nabız isteğine eklenen kısım: özetin parmak izi her zaman; özetin kendisi yalnız bulut istediyse ya da son iletilenden
 * farklıysa; bildirilmemiş sonuçlar (bir nabızda en çok 20)
 */
export function nabizKontrol(cloudIstedi = false, now = Date.now()): NabizKontrol {
  const durum = kontrolDurumu(now);
  const ozet = durumParmakIzi(durum);
  const out: NabizKontrol = { ozet };
  if (cloudIstedi || getSyncState<string>(GONDERILEN) !== ozet) out.durum = durum;
  const sonuclar = bekleyenler().slice(0, NABIZ_SONUC_EN_COK);
  if (sonuclar.length) out.sonuclar = sonuclar;
  return out;
}

/** Nabız başarıyla gitti: iletilen özet kaydedilir, iletilen sonuçlar silinir */
export function nabizIletildi(giden: NabizKontrol) {
  if (giden.durum) setSyncState(GONDERILEN, giden.ozet);
  if (giden.sonuclar?.length) {
    const gitti = new Set(giden.sonuclar.map((s) => s.id));
    setSyncState(SONUCLAR, bekleyenler().filter((s) => !gitti.has(s.id)));
  }
}

// ─── Komutlar ────────────────────────────────────────────────────────────────

/**
 * İmza: doğrulanmış veriden imza metni, uzaktan yönetimin anahtarıyla (şube anahtarı varsa ve bulut onu kabul ettiyse o,
 * yoksa ortak; server/lib/kafe-anahtari.ts kontrolAnahtari, özetteki `sube` ile aynı) HMAC-SHA256 (base64url), sabit
 * zamanlı karşılaştırma. Şube anahtarı kullanılırken ortak anahtarla imzalı komut tutmaz. Kurulum kasanın kendi kimliği:
 * başka şubenin kuyruğundan kopyalanan komut tutmaz
 */
function imzaTutar(k: { id: string; tur: KomutTuru; veri: KomutVerisi; at: number; kim: string; rol: UyeRolu }, imza: string): boolean {
  const key = kontrolAnahtari().key;
  if (key.length < MIN_SECRET_LENGTH) return false;
  const beklenen = Buffer.from(createHmac('sha256', key).update(imzaMetni({ ...k, kurulum: identity().id })).digest('base64url'));
  const gelen = Buffer.from(imza.replace(/=+$/, ''));
  return gelen.length === beklenen.length && timingSafeEqual(gelen, beklenen);
}

/**
 * Kasanın açık anahtarı (SPKI DER, base64). ladmin'in kasa açılışı ilk personelin PIN'lerini bununla şifreler
 * (server/sync/acilis-kasa.ts); aynı çift, Uzaktan yönetimin PIN'i gibi çözülür
 */
export const kasaAcikAnahtari = (): string => anahtar().pub;

/** Tarayıcının (ya da ladmin'in) kasanın açık anahtarıyla şifrelediği PIN; çözülemezse null. Sonuç hiçbir yere yazılmaz */
export function pinCoz(sifreli: string): string | null {
  try {
    return privateDecrypt({ key: anahtar().priv, padding: constants.RSA_PKCS1_OAEP_PADDING, oaepHash: 'sha256' }, Buffer.from(sifreli, 'base64')).toString('utf8');
  } catch {
    return null;
  }
}

/**
 * Kasanın kendi adlarıyla özet ("PIN değiştir: Ayşe"): bulutun gönderdiği özet metni imzalı değil, kayda girmez. Sonuçla
 * buluta da gider (geçmişe bu yazılır): ürün ve seçenek adı arayüzün eşlediği biçimde (`ozetAdi`, seçenek grubuyla)
 */
function yerelOzet(tur: KomutTuru, veri: KomutVerisi): string {
  const adlar: OzetAdlari = {};
  const id = (veri as { id?: unknown }).id;
  if (typeof id === 'string') {
    if (tur === 'personel.duzenle' || tur === 'personel.pin') {
      const u = db.select({ name: schema.users.name }).from(schema.users).where(eq(schema.users.id, id)).get();
      if (u) adlar.personel = { [id]: u.name };
    } else if (tur === 'urun.satis' || tur === 'urun.gorunum' || tur === 'urun.gorsel' || tur === 'urun.duzenle' || tur === 'urun.kaldir') {
      const p = db.select().from(schema.products).where(eq(schema.products.id, id)).get();
      if (p) adlar.urun = { [id]: ozetAdi(p.name) };
      // Düzenlemenin özeti eski değerle: "fiyat 400 → 450 ₺" (uygulamadan önce okunur)
      if (p && tur === 'urun.duzenle') {
        adlar.urunOnce = { [id]: { fiyat: p.price, fiyatL: p.priceL, kdv: p.kdvRate, kategori: p.categoryId, istasyon: p.stationId, kod: p.taxCode } };
        const yeniYer = (veri as UrunDuzenle).istasyon;
        if (yeniYer !== undefined) {
          const yerler = [p.stationId, yeniYer].filter((x): x is string => !!x);
          const istasyonlar = yerler.length ? db.select({ id: schema.stations.id, name: schema.stations.name }).from(schema.stations).where(inArray(schema.stations.id, yerler)).all() : [];
          adlar.istasyon = Object.fromEntries(istasyonlar.map((s) => [s.id, ozetAdi(s.name)]));
        }
        const yeni = (veri as UrunDuzenle).kategori;
        if (yeni !== undefined) {
          const kategoriler = db.select({ id: schema.categories.id, name: schema.categories.name }).from(schema.categories).where(inArray(schema.categories.id, [p.categoryId, yeni])).all();
          adlar.kategori = Object.fromEntries(kategoriler.map((c) => [c.id, ozetAdi(c.name)]));
        }
      }
    } else if (tur === 'secenek.satis') {
      const o = db
        .select({ name: schema.optionItems.name, grup: schema.optionGroups.name })
        .from(schema.optionItems)
        .innerJoin(schema.optionGroups, eq(schema.optionGroups.id, schema.optionItems.groupId))
        .where(eq(schema.optionItems.id, id))
        .get();
      if (o) adlar.secenek = { [id]: ozetAdi(secenekOzetAdi(o.name, o.grup)) };
    }
  }
  if (tur === 'platform.ikiz') {
    const yerelId = (veri as PlatformIkiz).yerelId;
    const p = db.select({ name: schema.products.name }).from(schema.products).where(eq(schema.products.id, yerelId)).get();
    if (p) adlar.urun = { [yerelId]: ozetAdi(p.name) };
  }
  return komutOzeti(tur, veri, adlar, ozetParasi());
}

const GIZLI_HIZMET = 'Gizli hizmet ürünü (saatlik oda ücreti gibi) uzaktan değiştirilmez ve kaldırılmaz; kasada Yönetim › Ürünler’den düzenlenir';
/** Kasada bilerek gizli tutulan hizmet ürünü (oda sayacının ürünü gibi) */
function gizliHizmet(id: string): boolean {
  const p = db.select({ isService: schema.products.isService, hidden: schema.products.hidden }).from(schema.products).where(eq(schema.products.id, id)).get();
  return !!p && p.isService && p.hidden;
}

/** İşlemin dokunduğu personelin kasadaki rolü ve (eklemede, rol değişiminde) yeni rolü: rol kapısı bunlarla */
function hedefRolleri(tur: KomutTuru, veri: KomutVerisi): (Role | undefined)[] {
  if (tur === 'personel.ekle') return [(veri as PersonelEkle).rol];
  if (tur !== 'personel.duzenle' && tur !== 'personel.pin') return [];
  const id = (veri as PersonelDuzenle | PersonelPin).id;
  const u = db.select({ role: schema.users.role }).from(schema.users).where(eq(schema.users.id, id)).get();
  return [u?.role, tur === 'personel.duzenle' ? (veri as PersonelDuzenle).rol : undefined];
}

interface Istek {
  method: 'POST' | 'PATCH' | 'PUT' | 'DELETE';
  yol: string;
  govde: Record<string, unknown>;
}

/** Komutun karşılığı olan uç: kasadaki yönetim ekranının kullandığı uç ve gövde (docs/UZAKTAN-YONETIM.md tablosu) */
function istekOf(tur: KomutTuru, veri: KomutVerisi, pin: string | null, komut: string): Istek {
  const id = (v: { id: string }) => encodeURIComponent(v.id);
  switch (tur) {
    case 'personel.ekle': {
      const v = veri as PersonelEkle;
      return {
        method: 'POST',
        yol: '/api/admin/users',
        govde: { name: v.ad, role: v.rol, ...(v.renk !== undefined ? { color: v.renk } : {}), ...(v.indirim !== undefined ? { maxDiscountPct: v.indirim } : {}), pin },
      };
    }
    case 'personel.duzenle': {
      const v = veri as PersonelDuzenle;
      const govde: Record<string, unknown> = {};
      if (v.ad !== undefined) govde.name = v.ad;
      if (v.rol !== undefined) govde.role = v.rol;
      if (v.aktif !== undefined) govde.active = v.aktif;
      if (v.indirim !== undefined) govde.maxDiscountPct = v.indirim;
      return { method: 'PATCH', yol: `/api/admin/users/${id(v)}`, govde };
    }
    case 'personel.pin':
      return { method: 'PATCH', yol: `/api/admin/users/${id(veri as PersonelPin)}`, govde: { pin } };
    case 'rol.yetki': {
      const v = veri as RolYetki;
      return { method: 'PUT', yol: `/api/admin/roles/${encodeURIComponent(v.rol)}`, govde: { permissions: v.izinler } };
    }
    case 'urun.satis': {
      const v = veri as UrunSatis;
      return { method: 'POST', yol: `/api/sync/products/${id(v)}/availability`, govde: { active: v.satista } };
    }
    case 'secenek.satis': {
      const v = veri as SecenekSatis;
      return { method: 'POST', yol: `/api/option-items/${id(v)}/sold-out`, govde: { soldOut: !v.satista } };
    }
    case 'ayar.servis':
      return { method: 'PUT', yol: '/api/admin/settings', govde: { serviceMode: (veri as AyarServis).mod } };
    case 'urun.gorunum': {
      const v = veri as UrunGorunum;
      return { method: 'PATCH', yol: `/api/admin/products/${id(v)}`, govde: { hidden: !v.gorunur } };
    }
    case 'urun.gorsel': {
      const v = veri as UrunGorsel;
      return { method: 'PATCH', yol: `/api/admin/products/${id(v)}`, govde: { image: v.gorsel } };
    }
    case 'gun.sonu':
      // Kasanın kendi gün sonu ucu: Pavo banka gün sonu, lafmaliyet gönderimi ve bildirimler aynı (sayımsız kapanış)
      return { method: 'POST', yol: '/api/cash/day/close', govde: { countedCash: null, note: `Uzaktan gün sonu${(veri as GunSonu).not ? `: ${(veri as GunSonu).not}` : ''}` } };
    case 'secenek.duzenle': {
      // Yalnız ekleme: grubun bugünkü hali ve bağları kasadan okunur, yenileri eklenir (PUT tam listeyi ister)
      const v = veri as SecenekDuzenle;
      const g = db.select().from(schema.optionGroups).where(eq(schema.optionGroups.id, v.grup)).get();
      if (!g) return { method: 'PUT', yol: `/api/admin/option-groups/${encodeURIComponent(v.grup)}`, govde: {} };
      const items = db.select().from(schema.optionItems).where(eq(schema.optionItems.groupId, g.id)).orderBy(asc(schema.optionItems.sort)).all().filter((i) => i.active);
      const linked = db.select({ id: schema.productOptionGroups.productId }).from(schema.productOptionGroups).where(eq(schema.productOptionGroups.groupId, g.id)).all().map((r) => r.id);
      const have = new Set(items.map((i) => i.name.toLocaleLowerCase('tr')));
      return {
        method: 'PUT',
        yol: `/api/admin/option-groups/${encodeURIComponent(g.id)}`,
        govde: {
          name: g.name,
          kind: g.kind,
          required: g.required,
          maxSelect: g.maxSelect,
          sort: g.sort,
          active: g.active,
          items: [
            ...items.map((i) => ({ id: i.id, name: i.name, price: i.price, isDefault: i.isDefault, maxQty: i.maxQty, active: i.active })),
            ...v.ogeler.filter((o) => !have.has(o.ad.toLocaleLowerCase('tr'))).map((o) => ({ name: o.ad, price: o.fiyat })),
          ],
          productIds: [...new Set([...linked, ...v.urunler])],
        },
      };
    }
    case 'urun.ekle': {
      const v = veri as UrunEkle;
      // Vergi kodu (KS23) yalnız kodlu komutta: kodsuz komutun gövdesi bugünkü gibi
      return { method: 'POST', yol: '/api/admin/products', govde: { categoryId: v.kategori, name: v.ad, price: v.fiyat, kdvRate: v.kdv, groupIds: v.gruplar, ...(v.kod ? { taxCode: v.kod } : {}) } };
    }
    case 'secenek.grubu': {
      const v = veri as SecenekGrubu;
      return {
        method: 'POST',
        yol: '/api/admin/option-groups',
        govde: { name: v.ad, kind: 'single', required: v.zorunlu, maxSelect: 1, items: v.ogeler.map((o) => ({ name: o.ad, price: o.fiyat, isDefault: o.varsayilan })), productIds: v.urunler },
      };
    }
    case 'urun.duzenle': {
      // Yönetim › Ürünler'in düzenleme ucu: siteden gelen üründe ad, fiyat, KDV ve kategori 409 `synced_field`; fiyat
      // değişikliğinin denetim kaydı yazımla aynı işlemde, eski → yeni
      const v = veri as UrunDuzenle;
      const govde: Record<string, unknown> = {};
      if (v.ad !== undefined) govde.name = v.ad;
      if (v.kategori !== undefined) govde.categoryId = v.kategori;
      if (v.fiyat !== undefined) govde.price = v.fiyat;
      if (v.fiyatL !== undefined) govde.priceL = v.fiyatL;
      if (v.kdv !== undefined) govde.kdvRate = v.kdv;
      // Vergi kodu (KS23): kodu oranla birlikte uç denetler (profilde yoksa ya da çelişirse 400 `vergi_kodu`)
      if (v.kod !== undefined) govde.taxCode = v.kod;
      // Sipariş fişinin yeri (0.42.0): kasa alanı, siteden gelen üründe de yazılır; değişikliği uç denetim kaydına yazar
      if (v.istasyon !== undefined) govde.stationId = v.istasyon;
      return { method: 'PATCH', yol: `/api/admin/products/${id(v)}`, govde };
    }
    case 'urun.kaldir':
      // Yönetim › Ürünler'in Kaldır ucu; uzaktan kimlikle hiç silmez, gizler ve satışa kapatır (admin.ts)
      return { method: 'DELETE', yol: `/api/admin/products/${id(veri as UrunKaldir)}`, govde: {} };
    case 'surum.donus': {
      // Yönetim › Ayarlar ve yedek › "Önceki sürüme dön"ün ucu: denetimler, yedek, sabitleme ve güncelleyiciye istek orada
      const v = veri as SurumDonus;
      return { method: 'POST', yol: '/api/admin/guncelleme/donus', govde: { build: v.build, neden: v.neden } };
    }
    case 'surum.sabit': {
      // "Bu sürümde kalsın": Yönetim › Ayarlar ve yedek › Sürüm seç'in ucu; denetim (liste, menünün kaynağı) ve kayıt orada
      const v = veri as SurumSabit;
      return { method: 'POST', yol: '/api/admin/guncelleme/sabit', govde: { sabit: true, build: v.build, neden: v.neden } };
    }
    case 'ayar.kapanis': {
      // Yönetim › Ayarlar ve yedek › Gün sonu ve Z'nin ucu: otomatik gün sonu kasada da patron ayarı (PATRON_SETTINGS)
      const v = veri as AyarKapanis;
      const govde: Record<string, unknown> = {};
      if (v.kapanis !== undefined) govde.closingTime = v.kapanis;
      if (v.otomatik !== undefined) {
        govde.autoDayEnd = v.otomatik.acik;
        govde.autoDayEndHour = v.otomatik.saat;
      }
      return { method: 'PUT', yol: '/api/admin/settings', govde };
    }
    case 'menu.ikiz':
      // Yerel ikizler (server/sync/menu-ikiz.ts): kuru çalıştırma, gün kapalıyken yedekli uygulama ve geri alma; önkoşullar
      // ve denetim kaydı uçta
      // `iz`: Uzaktan'da görülen listenin parmak izi; kasa son kuru çalıştırmayla karşılaştırır
      // Onayda (`oto`) seçilen satırlar ve hariç tutulanlar da gider; kasa listeyi yeniden çıkarıp denetler
      {
        const { islem, ...govde } = veri as MenuIkiz;
        return { method: 'POST', yol: `/api/sync/menu-ikiz/${islem}`, govde };
      }
    case 'menu.panel':
      // Yönetim › Site ve Asil paneli › "Menüyü panelden almayı dene" ve "Menüyü tamamen panelden al"ın uçları: önkoşullar (geçiş dönemi, panel
      // istiyor, gün kapalı, engel yok, yedek) ve denetim kaydı orada; uzaktan kimlik elle başlatmış sayılır
      return { method: 'POST', yol: (veri as MenuPanel).islem === 'gec' ? '/api/sync/panel-menu/gecis' : '/api/sync/panel-menu/gecis/dene', govde: {} };
    case 'deneme.bitir': {
      // Mağazanın denemesini stoğu koruyarak bitirme: kasanın aynı önizlemesi ve aynı bitirmesi, yalnız bu kimliğe açık uçtan
      const { islem, ...govde } = veri as DenemeBitir;
      return { method: 'POST', yol: `/api/admin/deneme/uzaktan/${islem}`, govde: islem === 'bitir' ? { ...govde, komut } : govde };
    }
    case 'platform.ikiz': {
      // Yerel ikizin paket eşlemeleri siteli kopyaya (Yönetim › Paket platformları › Ürün eşleme'nin yetkisiyle): tek işlem,
      // denetim kaydı uçta
      const v = veri as PlatformIkiz;
      return { method: 'POST', yol: '/api/platforms/products/ikiz', govde: { yerelId: v.yerelId, ikizId: v.ikizId } };
    }
    case 'gun.acilis': {
      // Kasa › Kasa'nın "Açılış nakdi · Düzelt"i: gün ve eski tutar kasada yeniden denetlenir (day_changed, opening_changed)
      const v = veri as GunAcilis;
      return { method: 'POST', yol: '/api/cash/day/opening', govde: { dayId: v.gun, from: v.eski, openingCash: v.yeni, reason: v.neden || null } };
    }
  }
}

type Kasa = { fetch: (req: Request) => Response | Promise<Response> };
let kasaApp: Promise<Kasa> | null = null;

/** Kasanın kendi uygulaması, tek örnek; tembel yüklenir (app.ts → merkez.ts → burası döngüsü olmasın) */
function kasa(): Promise<Kasa> {
  kasaApp ??= import('../app')
    .then((m) => m.createApp())
    .catch((e: unknown) => {
      // Yükleme düştüyse bir sonraki komut yeniden dener
      kasaApp = null;
      throw e;
    });
  return kasaApp;
}

/**
 * Süreç içi istek: istek nesnesi uzaktan kimliğiyle `internalActors`'a kaydedilir (ağdan gelen istek bu kimliği
 * taşıyamaz). 2xx uygulandı; değilse ucun Türkçe hata iletisi
 */
/**
 * Başarılı yanıtın sade Türkçe sonucu (Uzaktan Geçmiş'te görünür); yalnız sonucu söylenecek işlemlerde, yoksa null
 * ("Uygulandı"). `menu.panel`: raporun engel sayısı ve panele gidişi ya da geçişin ürün sayıları
 */
function basariMesaji(tur: KomutTuru, veri: KomutVerisi, text: string): string | null {
  if (tur !== 'menu.panel' && tur !== 'menu.ikiz' && tur !== 'platform.ikiz' && tur !== 'deneme.bitir') return null;
  let json: unknown = null;
  try {
    json = JSON.parse(text);
  } catch {
    return null;
  }
  if (!isRecord(json)) return null;
  // Yerel ikizler ve denemeyi bitirme: ucun kendi sade Türkçe sonucu (önizlemenin sayıları, yapılanın özeti)
  if (tur === 'menu.ikiz' || tur === 'platform.ikiz' || tur === 'deneme.bitir') return typeof json.mesaj === 'string' && json.mesaj.trim() ? json.mesaj.trim() : null;
  if ((veri as MenuPanel).islem === 'gec') {
    const g = json.gecis as GecisKaydi | undefined;
    if (!isRecord(g)) return null;
    return `Geçildi: menü artık ${PANEL_ADI}nden geliyor (${g.urun} ürün eşlendi${g.yeni ? `, ${g.yeni} yeni ürün açıldı` : ''}); önce yedek alındı`;
  }
  const r = json as unknown as GecisRaporu;
  if (typeof r.engelleyen !== 'number') return null;
  const panele = r.panele === 'panel' ? `; rapor ${PANEL_ADI}ne gitti` : r.panele === 'yalniz-kasa' ? `; ${PANEL_ADI} raporu henüz almıyor, kasada duruyor` : r.panele === 'hata' ? `; rapor ${PANEL_ADI}ne gönderilemedi` : '';
  return `Rapor çıktı: ${r.engelleyen ? `${r.engelleyen} engel var, menü tamamen panelden alınamaz` : 'engel yok, menü tamamen panelden alınabilir'}${panele}`;
}

async function uygula(kim: string, rol: 'sahip' | 'yonetici', istek: Istek, basari: (text: string) => string | null = () => null): Promise<{ ok: boolean; mesaj: string }> {
  const app = await kasa();
  const req = new Request(`http://kasa.local${istek.yol}`, { method: istek.method, headers: { 'content-type': 'application/json' }, body: istek.method === 'DELETE' ? undefined : JSON.stringify(istek.govde) });
  internalActors.set(req, remoteActor(kim, rol));
  try {
    const res = await app.fetch(req);
    const text = await res.text().catch(() => '');
    if (res.ok) return { ok: true, mesaj: basari(text) ?? 'Uygulandı' };
    let hata: unknown = null;
    try {
      hata = (JSON.parse(text) as { error?: unknown }).error;
    } catch {
      hata = null;
    }
    return { ok: false, mesaj: typeof hata === 'string' && hata.trim() ? hata.trim() : `İşlem uygulanamadı (${res.status})` };
  } finally {
    internalActors.delete(req);
  }
}

/** Kör kasada olduğu gibi: uzaktan sonuç metninde tutar yok (ret iletisinde para birimi simgesi ya da kodu geçiyorsa genel metne iner) */
const tutarsiz = (m: string) => (tutarIcerir(m) ? 'kapatılamadı; adisyonu kasada açıp bakın' : m);

/**
 * UG1 (sahibin kararı, 29 Kasım 2026: isteyenin adıyla, varsayılan iptal): uzaktan gün sonundan önce açık adisyonlar.
 * İkinci bir kapatma yolu değildir: gün sonu penceresinin uçları (`GET /api/cash/open-orders`, `POST
 * /api/cash/open-orders/close`, servis `closeOpenCheck`) uzaktan kimlikle çağrılır; denetim kaydı "Uzaktan (e-posta)"
 * adıyla, her adisyon tek tek, büyük iptal bildirimi tek tek. Elle kapatılacak adisyon varsa hiçbirine dokunulmaz.
 * `mesaj`: sonuç metninin adisyon kısmı (ad ve numara; tutar yok). Açık adisyon yoksa `mesaj` boş
 */
async function acikAdisyonlariIptal(kim: string, rol: 'sahip' | 'yonetici', not: string): Promise<{ ok: boolean; mesaj: string }> {
  const liste = await ic<OpenChecksDTO>(kim, rol, 'GET', '/api/cash/open-orders');
  if (!liste.ok) return { ok: false, mesaj: liste.mesaj };
  const ad = (o: { label: string; no: number }) => `${o.label} #${o.no}`;
  const elle = liste.json.orders.filter((o) => o.manual);
  if (elle.length) {
    return { ok: false, mesaj: `Elle kapatılacak açık adisyon var, hiçbiri iptal edilmedi: ${elle.map((o) => `${ad(o)} (${tutarsiz(o.manual!.reason)})`).join('; ')}` };
  }
  if (!liste.json.orders.length) return { ok: true, mesaj: '' };
  const reason = `Uzaktan gün sonu${not ? `: ${not}` : ''}`.slice(0, 200);
  const r = await ic<BulkCloseResultDTO>(kim, rol, 'POST', '/api/cash/open-orders/close', { mode: 'iptal', reason, orders: liste.json.orders.map((o) => ({ id: o.id, updatedAt: o.updatedAt })) });
  if (!r.ok) return { ok: false, mesaj: r.mesaj };
  const kapanan = r.json.closed.length ? `${r.json.closed.length} açık adisyon iptal edildi (${r.json.closed.map(ad).join(', ')})` : '';
  if (r.json.skipped.length) {
    const kalan = `${r.json.skipped.length} adisyon kapatılamadı: ${r.json.skipped.map((o) => `${ad(o)} (${tutarsiz(o.reason)})`).join('; ')}`;
    return { ok: false, mesaj: `Gün sonu alınmadı. ${[kalan, kapanan].filter(Boolean).join('. ')}` };
  }
  return { ok: true, mesaj: kapanan };
}

/** Uzaktan kimlikle süreç içi istek; JSON yanıtı ya da ucun ret iletisi */
async function ic<T>(kim: string, rol: 'sahip' | 'yonetici', method: string, yol: string, govde?: unknown): Promise<{ ok: true; json: T } | { ok: false; mesaj: string }> {
  const app = await kasa();
  const req = new Request(`http://kasa.local${yol}`, { method, headers: { 'content-type': 'application/json' }, body: govde === undefined ? undefined : JSON.stringify(govde) });
  internalActors.set(req, remoteActor(kim, rol));
  try {
    const res = await app.fetch(req);
    const json = (await res.json().catch(() => null)) as unknown;
    if (res.ok && isRecord(json)) return { ok: true, json: json as T };
    const hata = isRecord(json) ? json.error : null;
    return { ok: false, mesaj: typeof hata === 'string' && hata.trim() ? hata.trim() : `İşlem uygulanamadı (${res.status})` };
  } finally {
    internalActors.delete(req);
  }
}

/** Sonuç metni kısa ve tek satır; PIN geçiyorsa gizlenir (uçların iletileri PIN içermez, yine de) */
function temizle(mesaj: string, pin: string | null): string {
  let m = mesaj.replace(/[\u0000-\u001f\u007f]+/g, ' ').trim();
  if (pin) m = m.split(pin).join('••••');
  return sonucMetniniKisalt(m, MESAJ_EN_COK) || 'Reddedildi';
}

/** Listeden düşmüş komutların alt sınırı: bundan eski ya da aynı anlı, listede olmayan komut tekrar sayılır */
const taban = () => getSyncState<number>(TABAN) ?? 0;

/**
 * İşlenmiş komutlar listesine yazar (aynı kimlik varsa yerini alır; en çok 500). Düşen kayıtların en yeni anı alt sınır
 * olur: liste dolsa da eski bir komut (24 saat içinde) yeniden uygulanmaz. Kuyruk komutun anına göre sıralı gelir, liste
 * de işlenme sırasıyla dolar: düşen kayıt bekleyen her komuttan eskidir
 */
function islenenYaz(kayit: Islenen) {
  const list = islenenler().filter((x) => x.id !== kayit.id);
  list.push(kayit);
  const dusen = list.slice(0, Math.max(0, list.length - ISLENEN_EN_COK));
  if (dusen.length) setSyncState(TABAN, Math.max(taban(), ...dusen.map((x) => (Number.isFinite(x.komutAt) ? x.komutAt : x.at))));
  setSyncState(ISLENEN, list.slice(-ISLENEN_EN_COK));
}

/** Bildirilecek sonuç (aynı kimlik varsa yerini alır; en çok 200, eskiler düşer) */
function sonucYaz(sonuc: KomutSonucu) {
  const list = bekleyenler().filter((x) => x.id !== sonuc.id);
  list.push(sonuc);
  setSyncState(SONUCLAR, list.slice(-SONUC_EN_COK));
}

/** Komutun son sonucu: işlenmiş listeye ve bildirilecekler listesine birlikte; özet kasanın kendi adlarıyla */
function bitir(id: string, durum: SonucDurumu, mesaj: string, at: number, komutAt: number, ozet: string) {
  const m = sonucMetniniKisalt(mesaj, MESAJ_EN_COK);
  tx(() => {
    islenenYaz({ id, durum, mesaj: m, at, komutAt, ozet });
    sonucYaz({ id, durum, mesaj: m, at, ozet });
  });
}

/** Reddedilen uzaktan işlem kasanın denetim kaydına (uygulanan işlemi ucun kendisi "Uzaktan (e-posta)" adıyla yazar) */
function redKaydi(id: string, kim: string, ozet: string, mesaj: string) {
  const fx = new Effects();
  fx.audit(db, { userId: 'uzaktan', action: 'uzaktan.red', entity: 'kontrol', entityId: id, message: `${remoteActor(kim).name} isteği reddedildi: ${ozet}. Neden: ${mesaj}` });
  fx.flush();
}

/** İmzası tutmayan komutlar: işlem başına değil, yanıt başına tek önemli kayıt */
function imzaAlarmi(n: number) {
  const fx = new Effects();
  fx.audit(db, {
    action: 'uzaktan.imza',
    severity: 'alarm',
    entity: 'kontrol',
    message: `Uzaktan yönetim: ${n} işlem imzası tutmadığı için reddedildi. İşlem AsilPOS Uzaktan’dan ya da bu kasa için gelmiyor olabilir (başka şubenin işlemi) ya da kasadaki ve Vercel’deki ASILPOS_CLOUD_SECRET farklı`,
    data: { sayi: n },
  });
  fx.flush();
}

type Islem = 'yeni' | 'imza' | null;

/** Uygulanırken kapanan kasanın komutu */
const YARIDA = 'İşlem yarıda kaldı (kasa yeniden başladı); sonucu kasada denetleyin';
/** Aynı durumda `deneme.bitir`: silme ve denetim satırı tek işlemde yazıldığından satır yoksa hiçbir şey silinmemiştir */
const DENEME_YARIDA = {
  onizle: 'Kasa sayıları çıkarmadan yeniden başladı: hiçbir şey silinmedi. Sayıları yeniden getirin',
  bitir: 'Kasa denemeyi bitirmeden yeniden başladı: bu istek hiçbir şey silmedi. Sayıları yeniden getirin',
} as const satisfies Record<DenemeBitir['islem'], string>;

/**
 * Bu süreçte şu an uygulanan komutlar. `YARIDA` uygulamadan önce yazılır: komut sürerken (bitirmenin bulut yedeği dakikalar
 * alabilir) kasadan başka bir nabız giderse bulut komutu yeniden verir. O komut yarıda kalmamıştır, sonucunu uygulayan yazar;
 * "yarıda kaldı" ancak kasa yeniden başlayınca (küme boşken) söylenir
 */
const surenler = new Set<string>();

/** Tek komut; dönüş: yeni sonuç yazıldı mı (`imza`: imzası tutmadı), null: bildirilecek bir şey yok (sürmekte olan komut dahil) */
async function komutIsle(raw: unknown, now: number): Promise<Islem> {
  const id = isRecord(raw) && typeof raw.id === 'string' ? raw.id : '';
  if (surenler.has(id)) return null;
  surenler.add(id);
  try {
    return await komutUygula(raw, now);
  } finally {
    surenler.delete(id);
  }
}

async function komutUygula(raw: unknown, now: number): Promise<Islem> {
  if (!isRecord(raw)) return null;
  const id = raw.id;
  // Kimliksiz komutun sonucu bildirilemez: hiç işlenmez
  if (typeof id !== 'string' || !KOMUT_ID_RE.test(id)) return null;
  const bilinen = islenenler().find((x) => x.id === id);
  const bekliyor = bekleyenler().some((s) => s.id === id);
  // Vergi kodlu kasa (KS23) ürün komutunun oranını ve kodunu yalnız biçimce okur: imza doğrulanmış veriden kurulur, oran ve
  // kod imzadan sonra kendi profiliyle denetlenir (ret denetim kaydına). Profilinde vergi olmayan kasa (Türkiye) bugünkü
  // Türkiye listesiyle doğrular, kodlu komutu reddeder
  const d = komutDogrula(raw.tur, raw.veri, etkinVergiKodlari() ? 'kasa' : null);
  const { at, kim, rol, imza } = raw;
  const imzali =
    d.ok &&
    typeof at === 'number' &&
    Number.isSafeInteger(at) &&
    typeof kim === 'string' &&
    kim.length > 0 &&
    kim.length <= 254 &&
    typeof rol === 'string' &&
    (UYE_ROLLERI as readonly string[]).includes(rol) &&
    typeof imza === 'string' &&
    imzaTutar({ id, tur: d.tur, veri: d.veri, at, kim, rol: rol as UyeRolu }, imza);
  if (!d.ok || !imzali) {
    // Doğrulanamayan ya da imzasız komut uygulanmaz; bilinen bir komutun sonucunu da ezemez
    if (bilinen || bekliyor) return null;
    // Başka kurulumun komutu (bulut kuyruğu kurulum başına tutar, nabız yalnız kendi kuyruğunu verir: ancak Redis'e yazan biri
    // taşıyabilir). İmza zaten tutmaz; ileti nedenini açık söyler (iki şube, 29 Kasım 2026)
    const baskasi = typeof raw.kurulum === 'string' && raw.kurulum !== identity().id;
    const imzaMesaji = baskasi ? 'İmza tutmadı: işlem başka bir şubenin kasası için gönderilmiş; bu kasada uygulanmadı' : 'İmza tutmadı: işlem bu kasa için AsilPOS Uzaktan’dan gelmiyor ya da kasanın anahtarı farklı';
    sonucYaz({ id, durum: 'reddedildi', mesaj: d.ok ? imzaMesaji : d.hata, at: now });
    return d.ok ? 'imza' : 'yeni';
  }
  const by = kim as string;
  const when = at as number;
  const uye = rol as UyeRolu;
  // Aynı komut ikinci kez uygulanmaz: sonucu bildirilmediyse bekler, bildirildiyse yeniden bildirilir (bulut kapatsın)
  if (bilinen) {
    if (bekliyor) return null;
    // Denemeyi bitirip sonucunu yazamadan kapanan kasa: silme işlenmiştir, reddedildi denmez. Bitirmeden kapandıysa sahip
    // kasaya gönderilmez, neyin olmadığı söylenir
    if (bilinen.mesaj === YARIDA && d.tur === 'deneme.bitir') {
      const bitti = bitirilenSonuc(id);
      bitir(id, bitti ? 'uygulandi' : 'reddedildi', bitti?.mesaj ?? DENEME_YARIDA[(d.veri as DenemeBitir).islem], bitti?.at ?? bilinen.at, when, bilinen.ozet ?? yerelOzet(d.tur, d.veri));
      return 'yeni';
    }
    sonucYaz({ id, durum: bilinen.durum, mesaj: bilinen.mesaj, at: bilinen.at, ...(bilinen.ozet ? { ozet: bilinen.ozet } : {}) });
    return 'yeni';
  }
  const ozet = yerelOzet(d.tur, d.veri);
  const red = (mesaj: string): Islem => {
    bitir(id, 'reddedildi', mesaj, now, when, ozet);
    redKaydi(id, by, ozet, mesaj);
    return 'yeni';
  };
  // Listeden düşmüş (500'den eski) komut yeniden gelirse: tekrar sayılır
  if (when <= taban()) return red('Bu işlem daha önce işlendi ya da çok eski');
  // Denemeyi bitirme de yalnız taze gelirse: saatler sonra ulaşan istek o arada yapılmış satışları silmesin. Genel sürenin
  // önünde: ret her zaman bu isteğin kendi süresini söyler
  if (d.tur === 'deneme.bitir' && now - when > GUN_SONU_OMRU_MS) return red(DENEME_ESKIDI[(d.veri as DenemeBitir).islem]);
  if (now - when > KOMUT_OMRU_MS) return red('Süresi doldu: 24 saat içinde kasaya ulaşmadı');
  // Gün sonu yalnız taze gelirse ve istendiği gün hâlâ açıksa: çevrimdışı kasaya gece verilen istek ertesi sabah ulaşıp
  // o arada açılan (ya da yeniden açılan) günü sayımsız kapatıyordu (inceleme, 23 Kas 2026). Açılış anı kasanın,
  // isteğin anı bulutun saatinden: iki saat arasındaki fark kadar (birkaç dakika) belirsizlik kalır
  if (d.tur === 'gun.sonu') {
    const gun = getOpenDay(db);
    if (now - when > GUN_SONU_OMRU_MS || (gun && Math.max(gun.openedAt, gun.reopenedAt ?? 0) > when)) return red('Gün sonu isteği eskidi: istekten sonra gün değişti ya da kasaya geç ulaştı');
  }
  // Önceki sürüme dönüş de yalnız taze gelirse (GERİ1): çevrimdışı kasaya verilen istek saatler sonra ulaşıp sürümü
  // değiştirmesin; gün açıksa uç zaten reddeder
  if (d.tur === 'surum.donus' && now - when > GUN_SONU_OMRU_MS) return red('Önceki sürüme dönüş isteği eskidi: 30 dakika içinde kasaya ulaşmadı');
  if (d.tur === 'surum.sabit' && now - when > GUN_SONU_OMRU_MS) return red('Sürüm seçimi eskidi: 30 dakika içinde kasaya ulaşmadı');
  // Açılış nakdi düzeltmesi de yalnız taze gelirse (KASA-24S): gün ve eski tutar kasada ayrıca denetlenir
  if (d.tur === 'gun.acilis' && now - when > GUN_SONU_OMRU_MS) return red('Açılış nakdi düzeltmesi eskidi: 30 dakika içinde kasaya ulaşmadı');
  // Menünün panelden alınması da yalnız taze gelirse (GEÇ-OTO): saatler sonra ulaşan geçiş isteği beklenmedik bir anda geçmesin
  if (d.tur === 'menu.panel' && now - when > GUN_SONU_OMRU_MS) return red('Menü isteği eskidi: 30 dakika içinde kasaya ulaşmadı');
  // Yerel ikizler de yalnız taze gelirse: saatler sonra ulaşan uygulama beklenmedik bir anda menüyü değiştirmesin
  if (d.tur === 'menu.ikiz' && now - when > GUN_SONU_OMRU_MS) return red('İkiz isteği eskidi: 30 dakika içinde kasaya ulaşmadı');
  if (when - now > SAAT_PAYI_MS) return red('İşlemin zamanı ileride: kasanın saati yanlış olabilir');
  if (getSettings().remoteControl === false) return red('Kasada uzaktan yönetim kapalı');
  // Rol kapısı kasada da: bulutun gördüğü özet eski olabilir (kuyrukta bekleyen rol değişikliği, yeni patron). Hedefin
  // rolü şimdiki kayıttan; önceki komutlar sırayla uygulandığından aynı yanıttaki değişiklik de görülür
  if (uye === 'izleyici') return red('Yalnız görme yetkisi olan üye değişiklik yapamaz');
  if (!uyeYapabilir(uye, d.tur, hedefRolleri(d.tur, d.veri), d.veri)) return red(sahipNedeni(d.tur));
  // Şube profilinin kapısı (KP-12; shared/profil-ekranlari.ts PROFIL_KOMUTLARI): mağaza kasası servis modu ve seçenek
  // komutunu, Türkiye dışındaki kasa paket ve ikiz komutunu uygulamaz; ret denetim kaydına yazılır. Komutun çağırdığı uç
  // da aynı kapıdan geçer (`uygula`). Profil varsayılansa hiçbir komut reddedilmez
  const kapi = komutKapisi(d.tur);
  if (kapi && !kasadaAcik(kapi)) return red(profilKapaliMetni(kapi, kasaProfili()));
  // Bilerek gizli hizmet ürünü (saatlik oda ücreti) uzaktan düzenlenmez ve kaldırılmaz: oda sayacı onu kullanır, kapanırsa
  // ücret başka bir hizmet ürününe düşerdi. Kasanın kendi Yönetim › Ürünler'i (aynı uç) bu sınırı taşımaz
  if ((d.tur === 'urun.duzenle' || d.tur === 'urun.kaldir') && gizliHizmet((d.veri as UrunDuzenle | UrunKaldir).id)) return red(GIZLI_HIZMET);
  // KDV oranı ve vergi kodu kasanın şube profiliyle de (KP-6a, KS23; shared/vergi.ts): Uzaktan seçili kasanın vergi
  // görüntüsüyle (yoksa Türkiye listesiyle) doğrular, görüntü eski olabilir; Kenya kasasına %10'luk ürün ya da profilde
  // olmayan kod yazılmasın. Kodsuz oranı profilde birden çok kod paylaşıyorsa (%0: sıfır oranlı ve muaf) reddedilir: kasa
  // orandan muaf olmayanı seçerdi, muaf ürün sessizce sıfır oranlı yazılırdı (bulut da reddeder; görüntüsü eski ya da
  // yoksa buraya ulaşır). Tek kodlu oran kodsuz da o koda çözülür. Türkiye'de kasanın listesi Uzaktan'ınkiyle aynı
  // (0, 10, 20) ve kod gelmez: bu denetim hiçbir komutu reddetmez
  if (d.tur === 'urun.ekle' || d.tur === 'urun.duzenle') {
    const { kdv, kod } = d.veri as UrunEkle | UrunDuzenle;
    const oranlar = etkinVergiOranlari('urun');
    if (kdv !== undefined && !oranlar.includes(kdv)) return red(kdvOranHatasi(oranlar));
    const belirsiz = kdv !== undefined && kod === undefined ? etkinKodsuzOranBelirsiz(kdv) : null;
    if (belirsiz) return red(belirsiz.hata);
    if (kod !== undefined) {
      const v = etkinVergiYazimi({ oran: kdv, kod });
      if (!v.ok) return red(v.hata);
    }
  }
  let pin: string | null = null;
  if (d.tur === 'personel.ekle' || d.tur === 'personel.pin') {
    pin = pinCoz((d.veri as PersonelEkle | PersonelPin).pin);
    if (pin === null) return red('PIN çözülemedi: kasanın anahtarı değişmiş olabilir; Uzaktan’da sayfayı yenileyip yeniden deneyin');
    if (!isValidPin(pin)) return red('PIN 4-6 haneli rakam olmalı');
  }
  // Önce "işlendi" yazılır: kasa uygulama sırasında kapanırsa komut ikinci kez uygulanmaz (en çok bir kez)
  islenenYaz({ id, durum: 'reddedildi', mesaj: YARIDA, at: now, komutAt: when, ozet });
  let sonuc: { ok: boolean; mesaj: string };
  try {
    const kimlik = uye === 'sahip' ? 'sahip' : 'yonetici';
    // UG1: açık adisyonlar önce iptal edilir (aynı uç ve servis, isteyenin adıyla); biri kalırsa gün sonu alınmaz
    const once = d.tur === 'gun.sonu' && (d.veri as GunSonu).acik === 'iptal' ? await acikAdisyonlariIptal(by, kimlik, (d.veri as GunSonu).not) : null;
    if (once && !once.ok) sonuc = once;
    else {
      sonuc = await uygula(by, kimlik, istekOf(d.tur, d.veri, pin, id), (text) => basariMesaji(d.tur, d.veri, text));
      if (once?.mesaj) sonuc = sonuc.ok ? { ok: true, mesaj: `Gün sonu alındı; ${once.mesaj}` } : { ok: false, mesaj: `${sonuc.mesaj}. ${once.mesaj}` };
    }
  } catch {
    sonuc = { ok: false, mesaj: 'Kasada beklenmeyen bir hata oluştu' };
  }
  // Silme işlendikten sonra çıkan hata da ret değildir
  const bitti = !sonuc.ok && d.tur === 'deneme.bitir' ? bitirilenSonuc(id) : null;
  if (bitti) sonuc = { ok: true, mesaj: bitti.mesaj };
  const mesaj = temizle(sonuc.mesaj, pin);
  bitir(id, sonuc.ok ? 'uygulandi' : 'reddedildi', mesaj, Date.now(), when, ozet);
  if (!sonuc.ok) redKaydi(id, by, ozet, mesaj);
  return 'yeni';
}

export interface KontrolIslemi {
  /** Bulut özeti istedi: sonraki nabız özeti göndersin */
  durumIste: boolean;
  /** Yanıttaki komut sayısı (hızlı nabız bundan başlar) */
  komut: number;
  /** Yazılan yeni sonuç sayısı (beklemesin: hemen bir nabız daha) */
  sonuc: number;
}

/**
 * Bulutun nabız yanıtındaki `kontrol` (NabizKontrolYaniti): komutlar sırayla işlenir. Eski bulut alanı göndermez
 * (`undefined`): hiçbir şey yapılmaz
 */
export async function kontrolYaniti(yanit: unknown, now = Date.now()): Promise<KontrolIslemi> {
  if (!isRecord(yanit)) return { durumIste: false, komut: 0, sonuc: 0 };
  const komutlar = Array.isArray(yanit.komutlar) ? yanit.komutlar.slice(0, KUYRUK_EN_COK) : [];
  let sonuc = 0;
  let imzasiz = 0;
  for (const raw of komutlar) {
    let r: Islem = null;
    try {
      r = await komutIsle(raw, now);
    } catch {
      // Beklenmeyen hata (veritabanı): ayrıntı günlüğe yazılmaz (komutta şifreli PIN var); sonraki komut sürer
      console.error('[uzaktan] bir işlem işlenemedi');
    }
    if (r) sonuc++;
    if (r === 'imza') imzasiz++;
  }
  if (imzasiz) imzaAlarmi(imzasiz);
  return { durumIste: yanit.durumIste === true, komut: komutlar.length, sonuc };
}
