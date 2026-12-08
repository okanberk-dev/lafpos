/**
 * Şube profili (KP-4; docs/03-ENTEGRASYON.md §4i): şubenin ülkesi, iş türü, para birimi, dili, vergi kodları ve açık
 * özellikleri Asil yönetim panelinde durur ve kasaya `profil` nesnesiyle gelir. Bu dosya kasa ile ekranın paylaştığı saf
 * kurallardır: tanınan değerler, varsayılan profil ve okuyucu. Saklama ve uygulama server/sync/panel-profil.ts'te.
 *
 * Panel profili yalnız şube varsayılanın dışındaysa gönderir (ülke `TR`, para birimi `TRY`, iş türü `kafe`, dil `tr`):
 * alanı hiç gelmeyen kasa bugünkü gibi çalışır.
 */

/** Okuyucunun bildiği en yüksek profil sürümü; `v` bundan büyükse bilinen alanlar okunur */
export const PROFIL_SURUMU = 1;

export const ULKELER = ['TR', 'KE'] as const;
export type Ulke = (typeof ULKELER)[number];
export const IS_TURLERI = ['kafe', 'perakende'] as const;
export type IsTuru = (typeof IS_TURLERI)[number];
export const PARA_BIRIMLERI = ['TRY', 'KES'] as const;
export type ParaBirimi = (typeof PARA_BIRIMLERI)[number];
export const DILLER = ['tr', 'en'] as const;
export type Dil = (typeof DILLER)[number];

export interface VergiKodu {
  kod: string;
  /** Yüzde (16 = %16) */
  oran: number;
  muaf?: true;
}

export interface SubeProfili {
  v: number;
  ulke: Ulke;
  isTuru: IsTuru;
  /** Yalnız perakendede; kafede alan yok */
  sektor?: string;
  paraBirimi: ParaBirimi;
  /** Sayı ve tarih biçimi (BCP 47) */
  yerel: string;
  /** Gösterimdeki ondalık hane; saklanan tutar hep alt birim tam sayıdır */
  kesir: number;
  /** Arayüzün ve fişin varsayılan dili */
  dil: Dil;
  /** Bugün yalnız `KE`'de dolu; yoksa kasanın KDV listeleri geçerlidir */
  vergi?: { varsayilan: string; kodlar: VergiKodu[] };
  /** Şubede açık özellik kimlikleri; kasa bilmediğini yok sayar */
  ozellikler: string[];
}

/** Profili gelmeyen kasanın profili: bugünkü Türkiye kafesi */
export const VARSAYILAN_PROFIL: SubeProfili = Object.freeze({ v: PROFIL_SURUMU, ulke: 'TR', isTuru: 'kafe', paraBirimi: 'TRY', yerel: 'tr-TR', kesir: 2, dil: 'tr', ozellikler: [] }) as SubeProfili;

/** Panel `yerel` ya da `kesir` göndermezse (ya da bozuksa) ülkenin ve para biriminin olağanı */
const ULKE_YEREL: Record<Ulke, string> = { TR: 'tr-TR', KE: 'en-KE' };
const PARA_KESIR: Record<ParaBirimi, number> = { TRY: 2, KES: 0 };

/** Okuma sonucu: `yok` alan gelmedi (değişiklik yok); `gecersiz` profil bütünüyle uygulanmaz, eldeki korunur */
export type ProfilOkuma = { durum: 'yok' } | { durum: 'gecersiz'; neden: string } | { durum: 'gecerli'; profil: SubeProfili };

const tanir = <T extends string>(liste: readonly T[], v: unknown): v is T => typeof v === 'string' && (liste as readonly string[]).includes(v);
const nesne = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
const KIMLIK_RE = /^[a-z0-9_]{1,40}$/;
const VERGI_KOD_RE = /^[A-Z0-9]{1,4}$/;
const YEREL_RE = /^[a-z]{2,3}(-[A-Z]{2})?$/;

/** Vergi bölümü: kod, oran (0–100) ve varsayılan kod listede olmalı; bozuksa null */
function vergiOku(v: Record<string, unknown>): SubeProfili['vergi'] | null {
  if (!Array.isArray(v.kodlar) || !v.kodlar.length || v.kodlar.length > 20) return null;
  const kodlar: VergiKodu[] = [];
  for (const k of v.kodlar) {
    if (!nesne(k) || typeof k.kod !== 'string' || !VERGI_KOD_RE.test(k.kod)) return null;
    if (typeof k.oran !== 'number' || !Number.isFinite(k.oran) || k.oran < 0 || k.oran > 100) return null;
    if (k.muaf !== undefined && typeof k.muaf !== 'boolean') return null;
    if (kodlar.some((x) => x.kod === k.kod)) return null;
    kodlar.push({ kod: k.kod, oran: k.oran, ...(k.muaf === true ? { muaf: true as const } : {}) });
  }
  if (typeof v.varsayilan !== 'string' || !kodlar.some((k) => k.kod === v.varsayilan)) return null;
  return { varsayilan: v.varsayilan, kodlar };
}

/**
 * Yanıttaki `profil` alanı (saf). `undefined`: alan yok, değişiklik yok. Nesne değilse, `v` pozitif tam sayı değilse ya da
 * `ulke`, `isTuru`, `paraBirimi`, `dil` tanınmayan bir değerse (eksikse de) geçersiz; vergi bölümü varsa ve bozuksa da
 * geçersiz (vergi kodu kaleme dondurulur). `v` bilinenden büyükse bilinen alanlar okunur, bilinmeyenler düşer. Sektör
 * yalnız perakendede kalır; bozuk `yerel` ve `kesir` ülkenin ve para biriminin olağanına döner; özelliklerden kimlik
 * biçiminde olmayan düşer
 */
export function profilOku(ham: unknown): ProfilOkuma {
  if (ham === undefined) return { durum: 'yok' };
  if (!nesne(ham)) return { durum: 'gecersiz', neden: 'profil nesne değil' };
  if (typeof ham.v !== 'number' || !Number.isInteger(ham.v) || ham.v < 1) return { durum: 'gecersiz', neden: 'sürüm (v) geçersiz' };
  if (!tanir(ULKELER, ham.ulke)) return { durum: 'gecersiz', neden: 'ülke tanınmıyor' };
  if (!tanir(IS_TURLERI, ham.isTuru)) return { durum: 'gecersiz', neden: 'iş türü tanınmıyor' };
  if (!tanir(PARA_BIRIMLERI, ham.paraBirimi)) return { durum: 'gecersiz', neden: 'para birimi tanınmıyor' };
  if (!tanir(DILLER, ham.dil)) return { durum: 'gecersiz', neden: 'dil tanınmıyor' };
  let vergi: SubeProfili['vergi'] | undefined;
  if (ham.vergi !== undefined) {
    const v = nesne(ham.vergi) ? vergiOku(ham.vergi) : null;
    if (!v) return { durum: 'gecersiz', neden: 'vergi kodları geçersiz' };
    vergi = v;
  }
  const kesir = typeof ham.kesir === 'number' && Number.isInteger(ham.kesir) && ham.kesir >= 0 && ham.kesir <= 3 ? ham.kesir : PARA_KESIR[ham.paraBirimi];
  const yerel = typeof ham.yerel === 'string' && YEREL_RE.test(ham.yerel) ? ham.yerel : ULKE_YEREL[ham.ulke];
  const sektor = ham.isTuru === 'perakende' && typeof ham.sektor === 'string' && KIMLIK_RE.test(ham.sektor) ? ham.sektor : undefined;
  const ozellikler = Array.isArray(ham.ozellikler) ? [...new Set(ham.ozellikler.filter((o): o is string => typeof o === 'string' && KIMLIK_RE.test(o)))].slice(0, 100) : [];
  const profil: SubeProfili = {
    v: Math.min(ham.v, PROFIL_SURUMU),
    ulke: ham.ulke,
    isTuru: ham.isTuru,
    ...(sektor ? { sektor } : {}),
    paraBirimi: ham.paraBirimi,
    yerel,
    kesir,
    dil: ham.dil,
    ...(vergi ? { vergi } : {}),
    ozellikler,
  };
  // Varsayılana dönen şubenin açık profili (kafenin özellik kümesiyle) alanı hiç gelmeyen kasanın profilidir
  return { durum: 'gecerli', profil: varsayilanProfilMi(profil) ? { ...VARSAYILAN_PROFIL, ozellikler: [] } : profil };
}

/**
 * Profil varsayılan mı (alanı hiç gelmeyen kasanınkiyle aynı): öyleyse açılış verisi `profil` taşımaz. Panelin varsayılanı
 * ülke `TR`, iş türü `kafe`, para birimi `TRY` ve dil `tr`'dir (olağan yerel ve kesirle, vergisiz); özellik dizisine
 * bakılmaz: panel böyle şubede alanı ya hiç göndermez ya da bir kez düzenlenmiş şube varsayılana dönünce kafenin özellik
 * kümesiyle açıkça gönderir, ikisi de bugünkü kasadır
 */
export function varsayilanProfilMi(p: SubeProfili): boolean {
  const v = VARSAYILAN_PROFIL;
  return p.ulke === v.ulke && p.isTuru === v.isTuru && p.paraBirimi === v.paraBirimi && p.dil === v.dil && p.yerel === v.yerel && p.kesir === v.kesir && !p.sektor && !p.vergi;
}

/** Karşılaştırma için sabit sıralı metin */
export function profilImzasi(p: SubeProfili): string {
  return JSON.stringify([p.ulke, p.isTuru, p.sektor ?? null, p.paraBirimi, p.yerel, p.kesir, p.dil, p.vergi ?? null, p.ozellikler]);
}

/** İlk satıştan sonra değişmeyen alanlar: gerçek kullanım başladıysa bunlardan birini değiştiren profil reddedilir */
export const KILITLI_ALANLAR = ['ulke', 'paraBirimi', 'isTuru'] as const;

/** İki profil arasında değişen kilitli alanlar */
export function kilitliFark(eski: SubeProfili, yeni: SubeProfili): (typeof KILITLI_ALANLAR)[number][] {
  return KILITLI_ALANLAR.filter((k) => eski[k] !== yeni[k]);
}
