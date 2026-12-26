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
  /** Arayüzün varsayılan dili, fişin dili (`fisDili`) */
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

/**
 * Ürün adının büyük harfi şubenin ülkesinin kuralıyla (sahip, 15 Aralık 2026: Türkiye ve Kenya ayrı; ayrım ülkeden, arayüz
 * dilinden değil). Türkiye'de "i" → "İ" (bugünkü `tr-TR`), Kenya'da İngilizce kural "i" → "I" ("Pillow" → "PILLOW", "pide"
 * → "PIDE"). Ülke verilmezse (profili gelmemiş kasa, eski çağrı) Türkiye: çıktı bayt bayt aynı. Yerel ülkenin olağanından
 * (`ULKE_YEREL`); profilin `yerel` alanına bakılmaz (sayı ve tarih biçimidir)
 */
export function ulkeBuyukHarf(s: string, ulke: Ulke = VARSAYILAN_PROFIL.ulke): string {
  return s.toLocaleUpperCase(ULKE_YEREL[ulke] ?? ULKE_YEREL.TR);
}

/** Okuma sonucu: `yok` alan gelmedi (değişiklik yok); `gecersiz` profil bütünüyle uygulanmaz, eldeki korunur */
export type ProfilOkuma = { durum: 'yok' } | { durum: 'gecersiz'; neden: string } | { durum: 'gecerli'; profil: SubeProfili };

const tanir = <T extends string>(liste: readonly T[], v: unknown): v is T => typeof v === 'string' && (liste as readonly string[]).includes(v);
const nesne = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
const KIMLIK_RE = /^[a-z0-9_]{1,40}$/;
const VERGI_KOD_RE = /^[A-Z0-9]{1,4}$/;
const YEREL_RE = /^[a-z]{2,3}(-[A-Z]{2})?$/;

/**
 * Vergi bölümü: kod, oran (0–100) ve varsayılan kod listede olmalı; bozuksa null. Kasanın Uzaktan özetindeki vergi
 * görüntüsü de bununla okunur (KS23; shared/kontrol.ts `kontrolVergisiOku`)
 */
export function vergiBolumuOku(v: unknown): SubeProfili['vergi'] | null {
  if (!nesne(v) || !Array.isArray(v.kodlar) || !v.kodlar.length || v.kodlar.length > 20) return null;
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
    const v = vergiBolumuOku(ham.vergi);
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

/**
 * Ödeme türünün "mobil para" niteliği (KP-8; M-Pesa gibi) seçilebilir mi: yalnız profili varsayılan olmayan şubede. Türkiye'nin
 * kasasında ödeme ayarları ekranı ve gün sonu gövdesi bugünkü gibi kalır. Mobil para yeni Z alanı açmaz: tür `zField: other`
 * ile Diğer'e gider, gün sonu gövdesinde ödeme satırı `kind: "mobil"` taşır (docs/hesap-sozlesmesi.md §5). KP-12 perakende
 * tohumunda M-Pesa türünü bu nitelikle (`kind: 'mobil'`, `zField: 'other'`) açar
 */
export function mobilParaAcik(p: SubeProfili | null | undefined): boolean {
  return !!p && !varsayilanProfilMi(p);
}

/**
 * Ödemede işlem kodu (KP-18; shared/islem-kodu.ts) tutulur mu: mobil parayla aynı kapı, yalnız profili varsayılan olmayan
 * şubede. Türkiye'nin kasasında ödeme türü ayarında alan yok, ödemede gelen kod yok sayılır, hiçbir yanıtta anahtar yok
 */
export function islemKoduAcik(p: SubeProfili | null | undefined): boolean {
  return mobilParaAcik(p);
}

/**
 * Fişin dili (KP-19): şubenin profilinin dili, cihazın arayüz dili değil (sahip, 15 Aralık 2026: Türkiye ve Kenya ayrımı
 * şubenin profilinden). Kasiyer cihazında başka dil seçse de kâğıt şubenin dilinde basılır. Profili gelmemiş kasada
 * (varsayılan Türkiye kafesi) Türkçe. Ülkeye bakılmaz: panel dili ülkeden ayrı seçtirir, dili İngilizce seçilmiş Türkiye
 * şubesinin fişi İngilizcedir
 */
export function fisDili(p: Pick<SubeProfili, 'dil'> | null | undefined): Dil {
  return p?.dil ?? VARSAYILAN_PROFIL.dil;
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

// ─── Profil seviyesi (KP-4; docs/03-ENTEGRASYON.md §4f "Şube profilini bilmeyen sürüme inilmez") ─

/**
 * Bu derlemenin profil yetenek seviyesi: "Menü kipini bilmeyen sürüme inilmez"in (shared/panel-menu.ts MENU_KIP_SEVIYESI)
 * eşi. Para, vergi, vergi bildirimi ya da stok davranışını profile bağlayan her PR bunu **bir artırır**; böyle bir PR geri
 * alınınca (revert) seviye de kendiliğinden düşer. 1: profil okunur ve saklanır (KP-4). 2: para biçimi ve tutarların
 * yuvarlaması profilden (KP-5a; kesir 0'da tam şilin). 3: elle yazılan simge, fişin son eki, sayımın küpürleri, nakit
 * önerisi ve tuş takımı profilden (KP-5b). 4: gün sonu gövdesi profilden: `currency`, tutarlar şubenin para biriminin ana
 * biriminde, mobil para (KP-8). 5: vergi oranı listeleri profilden (KP-6a; shared/vergi.ts): ürün ekranı, ürün yazımı,
 * panel menüsünün kabulü ve kasanın Uzaktan ürün komutu doğrulaması profilin oranlarıyla (Kenya %16, %0). 6: mağaza ve
 * yurt dışı ön ayarı (KP-12; shared/profil-ekranlari.ts): servis ücreti (Türkiye KDV'siyle Z satırı) ve yazarkasa (Türkiye'nin
 * mali cihazı, vergi bildirimi) Türkiye kafesine, ekranlar ve uçlar profilin kapılarına bağlı; bunu bilmeyen derleme Kenya
 * kasasının Z'sine %10'luk servis satırı yazabilir, mağaza kasasında masa ve bar ekranını açar. 7: mağaza kasasının stok
 * defteri (KP-16a; server/services/stok.ts): profil `perakende` ve `stok` özelliği varsa satış kapanınca stok düşer, iptal
 * ve iadede geri gelir; bunu bilmeyen derlemeye inen mağaza kasası stoğu düşmeden satar ve defter sessizce kayar. 8: vergi
 * kodu (KP-6b; shared/vergi.ts `vergiKodu`): profilde vergi bölümü varsa ürünün ve kalemin kodu saklanır, kalemde satışta
 * donar, KDV dökümü (Z, gün sonu, panele gün yükü) oran ve kod başınadır; bunu bilmeyen derleme Kenya kasasında %0 sıfır
 * oranlı ile muafı yeniden tek satırda birleştirir ve kodsuz kalem yazar. 9: ödemede işlem kodu (KP-18; shared/islem-kodu.ts
 * `islemKoduAcik`): profili varsayılan olmayan kasada ödeme türünün kod ayarı (`zorunlu`, `istege`) ödemeyi kabul eder ya da
 * reddeder, kod tür içinde tekildir (ikinci kullanım yetkili onayıyla), gün sonunda işlem listesi; bunu bilmeyen derleme
 * Kenya kasasında M-Pesa ve kart ödemesini kodsuz alır, aynı kodu ikinci kez yazar. 10: panelden stok belgesi (KP-16b;
 * server/sync/stok-belgesi.ts): mağaza kasası panelde onaylanan sayım, mal kabul ve stok çıkışını stoğa işler, sayımın
 * sonucunu ve uygulandı bildirimini panele gönderir, uyguladığı belgeyi `stock_docs_applied`'da tutar; bunu bilmeyen
 * derlemeye inen kasa belgeleri almaz, panelde onaylanan sayım ve mal kabul defterde yer almaz, sayım kasada asılı kalır.
 * 11: günler arası iade (KP-17a; server/services/iade.ts): profil `perakende` ve `iade` özelliği varsa önceki günlerin
 * fişinden iade belgesi yazılır, nakit iade beklenen nakdi düşürür, Z'de ve gün yükünde `iadeler` bloğu, iade stoğa döner;
 * bunu bilmeyen derlemeye inen kasa iade tablolarını okumaz: beklenen nakit iade kadar şaşar, gün yükünden iadeler düşer.
 * 7'den 11'e beşi ana dala birlikte, tek sürümle girdi (kasa 0.58.0, 14 Aralık 2026): profili mağaza olan kasa 0.58.0'dan
 * eski derlemeye inmez; ana dalda 7–10'u taşıyan ayrı bir derleme yoktur. 12: AsilPOS Uzaktan'ın ürün komutunda vergi
 * profilden (KS23, KP-11/5; shared/kontrol.ts `KontrolDurumu.vergi`, `komutDogrula`): profilinde vergi bölümü olan kasa
 * Uzaktan özetine vergi görüntüsünü yazar, Uzaktan ürün komutunu o görüntünün oranları ve kodlarıyla (%16, muaf) kurar,
 * kasa komutu imzadan sonra kendi profiliyle yeniden doğrular ve kodu ürüne yazar; bunu bilmeyen derlemeye inen kasa
 * kuyruktaki kodlu komutun alanını düşürür (imza tutmaz, "imza tutmadı" uyarısı yanlış nedenle düşer), %16'lı komutu
 * Türkiye listesiyle reddeder. 13: iç depolar ve depo transferi (stok sözleşmesi seviye 3; server/services/stok.ts,
 * server/services/stok-belgesi.ts): stok hareketi yer taşır (boş: Mağaza), sayımın beklenen miktarı ve "Sıfırla" yere göre
 * hesaplanır, depo transferi toplamı değiştirmeden iki hareket yazar; bunu bilmeyen derlemeye inen kasa sayımda depodaki
 * malı Mağaza'da sayar, depo bakiyelerini güncellemez, panelin depolu belgeleri kasaya hiç gelmez. 14: deneme bitirilirken
 * mağazanın sayımı ve stoğu korunur (server/services/deneme.ts; 409 `stok_korunuyor`): bu kuralı taşımayan derlemeye
 * inilmez. 15: fiyatı girilmemiş ürün mağazada fiyatsız satılmaz (server/services/orders.ts; 409 `fiyat_yok`): fiyatı yetkili
 * ya da onayıyla kasiyer yazar; bu kuralı taşımayan derlemeye inilmez.
 *
 * Profili varsayılan olmayan kasa kendi seviyesini veri klasörüne (guncelleme/profil.json; server/lib/surum.ts
 * writeProfilSeviyesi) ve Merkez nabzına (`profilSeviyesi`) yazar, derleme kanala (surum.json `profilSeviyesi`; alan yoksa
 * 0). Seviyesi kasanınkinden düşük derleme o kasaya kurulmaz, dönülmez, Merkez'den gönderilmez. Profili varsayılan olan
 * (ya da hiç profil almamış) kasada gereken seviye 0'dır: bu denetim hiçbir şeyi engellemez (bugünkü her Türkiye kasası).
 * Güncelleyicinin kopyası scripts/kasa/windows/kurulum/guncelle.mjs `PROFIL_SEVIYESI` (tests/profil-seviyesi.test.ts
 * eşitliğini denetler)
 */
export const PROFIL_SEVIYESI = 15;

/** Profil seviyesi (manifestin ve nabzın `profilSeviyesi`, kaydın `seviye`si): pozitif tam sayı değilse 0 */
export function profilSeviyesi(v: unknown): number {
  return Number.isInteger(v) && (v as number) > 0 && (v as number) <= 1_000_000 ? (v as number) : 0;
}

/**
 * Kasanın gerektirdiği profil seviyesi: uygulanan ya da gün kapanınca uygulanacak profil varsayılan değilse bu derlemenin
 * seviyesi, yoksa 0 (hiçbir şey engellenmez). `null`: profil yok (varsayılan)
 */
export function gerekenProfilSeviyesi(uygulanan: SubeProfili | null | undefined, bekleyen?: SubeProfili | null): number {
  return [uygulanan, bekleyen].some((p) => p && !varsayilanProfilMi(p)) ? PROFIL_SEVIYESI : 0;
}

/**
 * Hedef derleme kasanın profilini uygulayamaz mı: seviyesi (`hedef`; alan yoksa 0) kasanın gerektirdiğinden (`gereken`)
 * düşükse. Gereken 0 iken (profilsiz kasa) hiçbir zaman
 */
export function profilEngeli(gereken: unknown, hedef: unknown): boolean {
  return profilSeviyesi(hedef) < profilSeviyesi(gereken);
}

/** Profil yüzünden reddedilen inmenin notu (`kasa`: güncelleme durumu; `merkez`: Merkez'de dükkânın satırı) */
export function profilEngeliNotu(surum: string, yer: 'kasa' | 'merkez' = 'kasa'): string {
  return yer === 'merkez'
    ? `Son sürüm ${surum} bu dükkânın şube profilini (ülke, para birimi, vergi) bilmiyor; tutarlar ve vergi yanlış görünmesin diye o sürüm gönderilmez. Daha yeni bir sürüm çıkınca gönderilebilir`
    : `Yeni sürüm ${surum} kurulmadı: şube profilini (ülke, para birimi, vergi) bilmiyor, tutarlar ve vergi yanlış görünmesin diye bu kasaya kurulmaz. Daha yeni bir sürüm çıkınca kurulur`;
}
