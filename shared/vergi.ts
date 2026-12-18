import type { SubeProfili, VergiKodu } from './profil.js';

/**
 * Vergi (KDV / VAT) oranı listelerinin tek kaynağı (KP-6a; docs/09-KENYA-PERAKENDE.md KP-6, docs/03-ENTEGRASYON.md §4i).
 * Hangi oranın seçilebildiği, hangisinin kabul edildiği ve yeni ürünün varsayılan oranı yalnız buradan okunur; başka bir
 * dosyada oran listesi yazılmaz (tests/vergi-oranlari.test.ts tarar; Türkiye yazarkasasının kısımları ve Pavo oranları
 * shared/okc-kisim.ts'te, bu kuralın dışında).
 *
 * **Türkiye (profil varsayılan ya da profilde vergi bölümü yok):** her yüzeyin bugünkü listesi aynen, bugünkü sırasıyla.
 * Yüzeylerin listeleri bugün farklıdır ve birleştirilmez: kasanın ürün yazımı 0, 10, 20; Asil yönetim panelinin satış
 * kalemi 0, 1, 10, 20; AsilPOS Uzaktan'ın ürün komutları 0, 10, 20 (formunda 10, 20, 0 sırasıyla).
 *
 * **Profilde vergi bölümü varsa (Kenya):** kasanın ürün yazımı, ürün ekranı ve panel menüsünün kabulü profilin
 * oranlarını kullanır (profildeki sırayla, aynı oran bir kez: B %16, C %0, A muaf %0 → 16, 0). Kalemde oran satış anında
 * dondurulur (AGENTS kural 2); ürünün oranı sonra değişse de eski kalem değişmez.
 *
 * **Vergi kodu (KP-6b):** profilde vergi bölümü varsa ürünün ve kalemin kodu da saklanır (`products.tax_code`,
 * `order_items.tax_code`): %0 sıfır oranlı (C) ile muaf (A) ayrı koddur, KDV dökümünde ayrı satırdır. Kod oranı belirler;
 * kodsuz ürünün ya da kalemin kodu orandan çözülür (`vergiKodu`, tek kural). Kalemin kodu oranla birlikte satış anında
 * dondurulur. Profilde vergi bölümü yoksa (Türkiye) kod hiç yazılmaz, hiçbir yanıtta ve yükte alan yoktur.
 *
 * AsilPOS Uzaktan'ın bulut işlevleri (`api/`) ve ürün formları (src/pages/kontrol/) süreçteki listeyi okumaz: tek süreç
 * birçok kasaya bakar. Ürün komutunun oranları ve kodları seçili kasanın Uzaktan özetindeki vergi görüntüsünden
 * (KS23, KP-11/5; shared/kontrol.ts `KontrolDurumu.vergi`, yalnız profilinde vergi bölümü olan kasa yazar); görüntü yoksa
 * (Türkiye kasası, ya da bunu bilmeyen eski kasa) Türkiye'nin Uzaktan listesi, kod yok. Kasa Uzaktan'dan gelen ürün
 * komutunu imzadan sonra ayrıca kendi profilinin oranları ve kodlarıyla doğrular (server/sync/kontrol.ts): Uzaktan'ın
 * görüntüsü eski olsa da profilde olmayan oran ya da kod yazılmaz.
 */

/** Türkiye'nin bugünkü KDV oranı listeleri, yüzey başına (yüzde; sıra yüzeyin bugünkü sırası) */
export const TR_KDV_ORANLARI = Object.freeze({
  /** Kasanın ürün yazımı (Yönetim › Ürünler, `POST`/`PATCH /api/admin/products`) ve ürün ekranının seçenekleri, bu sırayla */
  urun: Object.freeze([0, 10, 20]) as readonly number[],
  /** Asil yönetim panelinin menü ucundan gelen satış kalemi (server/sync/panel-menu.ts) */
  panelMenu: Object.freeze([0, 1, 10, 20]) as readonly number[],
  /** AsilPOS Uzaktan'ın ürün komutları (`urun.ekle`, `urun.duzenle`; shared/kontrol.ts sözleşmesi) */
  uzaktan: Object.freeze([0, 10, 20]) as readonly number[],
  /** AsilPOS Uzaktan'ın ürün formlarındaki seçeneklerin sırası (src/pages/kontrol/MenuDuzeni.tsx) */
  uzaktanSecenek: Object.freeze([10, 20, 0]) as readonly number[],
});

/** Türkiye'de yeni ürünün varsayılan KDV oranı (bugünkü %10) */
export const TR_VARSAYILAN_KDV = 10;

/** Profile bağlı yüzeyler: Kenya'da ikisi de profilin oranlarını kullanır */
export type VergiYuzeyi = 'urun' | 'panelMenu';

type VergiProfili = Pick<SubeProfili, 'vergi'> | null | undefined;

/**
 * Şubede yüzeyin oranları (saf): profilde vergi bölümü yoksa Türkiye'nin o yüzeydeki bugünkü listesi; varsa profilin
 * oranları, profildeki sırayla ve aynı oran bir kez. Tam sayı olmayan oran düşer (kalemin oranı tam sayı yüzde saklanır)
 */
export function vergiOranlari(profil: VergiProfili, yuzey: VergiYuzeyi): readonly number[] {
  const v = profil?.vergi;
  if (!v) return TR_KDV_ORANLARI[yuzey];
  return [...new Set(v.kodlar.map((k) => k.oran).filter((o) => Number.isInteger(o)))];
}

/** Yeni ürünün varsayılan oranı (saf): Türkiye'de %10; profilde vergi bölümü varsa varsayılan kodun oranı */
export function varsayilanVergiOrani(profil: VergiProfili): number {
  const v = profil?.vergi;
  if (!v) return TR_VARSAYILAN_KDV;
  const oran = v.kodlar.find((k) => k.kod === v.varsayilan)?.oran;
  return oran !== undefined && Number.isInteger(oran) ? oran : (vergiOranlari(profil, 'urun')[0] ?? TR_VARSAYILAN_KDV);
}

/**
 * Ürün ekranının oran seçenekleri (saf): yüzeyin listesi; düzenlenen ürünün kendi oranı listede yoksa (profilden önce
 * açılmış ürün; Türkiye'de kip `site`e dönünce kasada düzenlenen %1'li panel ürünü) o oran da başta ek seçenek olarak,
 * AsilPOS Uzaktan'ın ürün penceresindeki gibi. Listedeki oranlı üründe ve yeni üründe liste aynen
 */
export function oranSecenekleri(oranlar: readonly number[], mevcut?: number | null): readonly number[] {
  return mevcut == null || oranlar.includes(mevcut) ? oranlar : [mevcut, ...oranlar];
}

/**
 * AsilPOS Uzaktan'ın ürün formunda kasanın vergi kodları (KS23, KP-11/5; saf): seçili kasanın vergi görüntüsünden
 * (`KontrolDurumu.vergi`), profildeki sırayla; tam sayı olmayan oranlı kod düşer (`vergiOranlari` gibi). Etiket "%16 · B",
 * muaf kodda "Muaf · A"
 */
export function vergiKoduSecenekleri(vergi: NonNullable<SubeProfili['vergi']>): { kod: string; oran: number; muaf: boolean; etiket: string }[] {
  return vergi.kodlar.filter((k) => Number.isInteger(k.oran)).map((k) => ({ kod: k.kod, oran: k.oran, muaf: !!k.muaf, etiket: `${k.muaf ? 'Muaf' : `%${k.oran}`} · ${k.kod}` }));
}

/** Oran listesinin metni: [0, 10, 20] → "0, 10 ya da 20"; [16, 0] → "16 ya da 0" */
export function oranlarMetni(oranlar: readonly number[]): string {
  if (oranlar.length <= 1) return oranlar.map(String).join('');
  return `${oranlar.slice(0, -1).join(', ')} ya da ${oranlar[oranlar.length - 1]}`;
}

/** Kabul edilmeyen oranın ret metni: Türkiye'de bugünkü "KDV 0, 10 ya da 20 olmalı", bayt bayt aynı */
export function kdvOranHatasi(oranlar: readonly number[]): string {
  return `KDV ${oranlarMetni(oranlar)} olmalı`;
}

// ─── Vergi kodu (KP-6b) ────────────────────────────────────────────────────────

/**
 * Ürünün ya da kalemin vergi kodu (saf). Profilde vergi bölümü yoksa `undefined` (Türkiye: kod yok). Verilen kod profilde
 * varsa ve oranı `oran` ise o kod; yoksa (kodsuz eski kayıt, panelden kodsuz gelen kalem, oranı değişmiş ürün) orandan
 * çözülür: o orandaki muaf OLMAYAN ilk kod (Kenya %0 → C, sıfır oranlı), o oranda yalnız muaf kod varsa o. Oran profilde
 * hiç yoksa (profilden önce açılmış %10'luk ürün) kod da yok (`undefined`): kod oranı belirler, oranı tutmayan bir kod
 * (varsayılan B %16) %10'luk satıra yazılmaz; satır Türkiye'deki gibi yalnız oran başınadır ("%10")
 */
export function vergiKodu(profil: VergiProfili, oran: number, kod?: string | null): string | undefined {
  const v = profil?.vergi;
  if (!v) return undefined;
  if (kod && v.kodlar.some((k) => k.kod === kod && k.oran === oran)) return kod;
  const oranda = v.kodlar.filter((k) => k.oran === oran);
  return (oranda.find((k) => !k.muaf) ?? oranda[0])?.kod;
}

/**
 * Şube profili değişince ürünün saklı kodu (saf; server/sync/panel-profil.ts): yeni profilde vergi yoksa, ürün kodsuzsa
 * ya da kodu yeni profilde o oranda geçerliyse `undefined` (değişmez). Değilse yeni kod: eski profilde muaf olan kod
 * yeni profilde aynı orandaki muaf koda (yoksa orandan) geçer, öteki orandan çözülür (`vergiKodu`); oran yeni profilde
 * yoksa `null` (kod silinir). Muaf ürün sessizce sıfır oranlıya dönmesin diye
 */
export function profilDegisinceVergiKodu(eski: VergiProfili, yeni: VergiProfili, oran: number, kod: string | null): string | null | undefined {
  const v = yeni?.vergi;
  if (!v || !kod || vergiKodu(yeni, oran, kod) === kod) return undefined;
  const muafti = vergiKoduTanimi(eski, kod)?.muaf;
  const muafKod = muafti ? v.kodlar.find((k) => k.muaf && k.oran === oran)?.kod : undefined;
  return muafKod ?? vergiKodu(yeni, oran) ?? null;
}

/**
 * AsilPOS Uzaktan'ın kodsuz ürün komutu (saf; KS23 inceleme düzeltmesi): profilde o oranı birden çok kod paylaşıyorsa
 * (Kenya %0: sıfır oranlı C ile muaf A) kodsuz oran hangisi olduğunu söylemez; `vergiKodu` muaf olmayanı seçerdi, muaf ürün
 * sessizce sıfır oranlı yazılırdı. Ret metni (sözlükte `hata.vergi_kodu_secilmeli`, iki dilde) ve değerleri; profilde vergi
 * yoksa (Türkiye), oranı tek kod taşıyorsa (Kenya %16 → B) ya da oran profilde hiç yoksa `null` (bugünkü kural)
 */
export function kodsuzOranBelirsiz(profil: VergiProfili, oran: unknown): { hata: string; degerler: { oran: number; kodlar: string } } | null {
  const oranda = profil?.vergi?.kodlar.filter((k) => k.oran === oran) ?? [];
  if (oranda.length < 2) return null;
  const degerler = { oran: oran as number, kodlar: oranda.map((k) => k.kod).join(', ') };
  return { hata: `%${degerler.oran} oranında birden çok vergi kodu var (${degerler.kodlar}); hangi vergi kodu olduğunu seçin`, degerler };
}

/** Profildeki kodun tanımı (saf): profilde vergi yoksa ya da kod tanınmıyorsa `undefined` */
export function vergiKoduTanimi(profil: VergiProfili, kod: string | null | undefined): VergiKodu | undefined {
  return kod ? profil?.vergi?.kodlar.find((k) => k.kod === kod) : undefined;
}

/**
 * Ürün yazımında gelen kod ve oran (saf). Profilde vergi yoksa kod yazılmaz (`kod: undefined`, gelen kod yok sayılır) ve
 * oran aynen. Kod gelirse profilde olmalı ve oranı belirler; oran da gelirse kodun oranıyla aynı olmalı (çelişen istek
 * reddedilir: kasanın ürün yazımı ve panel menüsünün kabulü bugün de geçersiz oranı reddeder, sessizce düzeltmez). Yalnız
 * oran gelirse kod orandan çözülür (`onceki` kod o oranda geçerliyse korunur); ikisi de gelmezse ikisi de değişmez
 */
export function vergiYazimi(
  profil: VergiProfili,
  girdi: { oran?: number; kod?: string | null },
  onceki?: { oran: number; kod: string | null },
): { ok: true; oran: number | undefined; kod: string | undefined } | { ok: false; hata: string } {
  const v = profil?.vergi;
  if (!v) return { ok: true, oran: girdi.oran, kod: undefined };
  if (girdi.kod) {
    const tanim = vergiKoduTanimi(profil, girdi.kod);
    if (!tanim) return { ok: false, hata: `Vergi kodu ${girdi.kod} bu şubede yok (${v.kodlar.map((k) => k.kod).join(', ')})` };
    if (girdi.oran !== undefined && girdi.oran !== tanim.oran) return { ok: false, hata: `Vergi kodu ${tanim.kod} %${tanim.oran}; %${girdi.oran} ile birlikte yazılamaz` };
    return { ok: true, oran: tanim.oran, kod: tanim.kod };
  }
  if (girdi.oran === undefined) return { ok: true, oran: undefined, kod: undefined };
  return { ok: true, oran: girdi.oran, kod: vergiKodu(profil, girdi.oran, onceki?.kod) };
}

/** KDV dökümünün satırı: oran ve (vergi kodlu şubede) kod */
export interface VergiSatiri {
  rate: number;
  code?: string;
  /**
   * Muaf kod (yalnız gün dökümünde, `vergiDokumuTopla`: Z'yle birlikte saklanır). Etiket bununla "Muaf" kalır; şube
   * profilinden kod sonradan düşse de eski Z'nin satırı kaymaz. Türkiye'de ve muaf olmayan satırda alan yok
   */
  exempt?: true;
}

/**
 * KDV dökümünün anahtarı (saf): kodsuz satırda yalnız oran (Türkiye, bugünkü gibi), kodlu satırda oran ve kod. Aynı
 * orandaki iki kod (Kenya'da %0 sıfır oranlı ile muaf) ayrı anahtardır
 */
export const vergiAnahtari = (r: VergiSatiri): string => (r.code ? `${r.rate}|${r.code}` : String(r.rate));

/** Döküm sırası: oran, sonra kod (kodsuz önce). Türkiye'de yalnız oran: bugünkü sıra */
export function vergiSirasi(a: VergiSatiri, b: VergiSatiri): number {
  return a.rate - b.rate || (a.code ?? '').localeCompare(b.code ?? '');
}

/**
 * Dökümleri toplar (gün sonu, raporlar): satırlar oran ve kod başına birleşir. Kodsuz satır (KP-6b'den önce kapanmış
 * adisyon) vergi kodlu şubede orandan çözülen kodla birleşir; profilde vergi yoksa satırlar bugünkü gibi yalnız oran
 * başına ve `code` alanı hiç yoktur. Muaf kodun satırı `exempt: true` taşır (o anki profilden; Z'yle saklanır, etiketi
 * profil değişse de "Muaf" kalır). Gün yükü ve Uzaktan raporu alanları tek tek seçer: `exempt` onlara gitmez
 */
export function vergiDokumuTopla<T extends VergiSatiri & { gross: number; base: number; kdv: number }>(
  satirlar: Iterable<T>,
  profil: VergiProfili = etkin,
): { rate: number; code?: string; exempt?: true; gross: number; base: number; kdv: number }[] {
  const m = new Map<string, { rate: number; code?: string; exempt?: true; gross: number; base: number; kdv: number }>();
  for (const r of satirlar) {
    const code = r.code ?? vergiKodu(profil, r.rate);
    const key = vergiAnahtari({ rate: r.rate, code });
    const muaf = r.exempt || (code && vergiKoduTanimi(profil, code)?.muaf);
    const row = m.get(key) ?? { rate: r.rate, ...(code ? { code } : {}), ...(muaf ? { exempt: true as const } : {}), gross: 0, base: 0, kdv: 0 };
    row.gross += r.gross;
    row.base += r.base;
    row.kdv += r.kdv;
    m.set(key, row);
  }
  return [...m.values()].sort(vergiSirasi);
}

// ─── Süreçteki profil (shared/money.ts `paraAyarla`'nın eşi) ─────────────────

let etkin: Pick<SubeProfili, 'vergi'> | null = null;

/**
 * Kasa sunucusunun ve kasa ekranının vergi listesi uygulanan şube profilinden: sunucuda server/lib/para.ts
 * `paraProfiliniKur` (açılışta ve profil uygulanınca), ekranda src/lib/para.ts `paraProfiliniKur` (açılış verisi her
 * gelişinde; AsilPOS Uzaktan'ın ekranında seçili kasanın profiliyle, "Tümü"de profilsiz). Profil yoksa ya da vergi bölümü
 * yoksa Türkiye'nin listeleri. Bulut işlevleri (`api/`) ve Merkez çağırmaz
 */
export function vergiAyarla(profil: VergiProfili): void {
  etkin = profil?.vergi ? { vergi: profil.vergi } : null;
}

/** Uygulanan profilde yüzeyin oranları */
export function etkinVergiOranlari(yuzey: VergiYuzeyi): readonly number[] {
  return vergiOranlari(etkin, yuzey);
}

/** Uygulanan profilde yeni ürünün varsayılan oranı */
export function etkinVarsayilanVergiOrani(): number {
  return varsayilanVergiOrani(etkin);
}

/** Uygulanan profilde ürünün ya da kalemin vergi kodu (Türkiye'de `undefined`) */
export function etkinVergiKodu(oran: number, kod?: string | null): string | undefined {
  return vergiKodu(etkin, oran, kod);
}

/**
 * Kaydın vergi kodu alanı (açılış verisi, gün sonunun yerel ürün listesi, ikiz planı): kod yoksa (Türkiye; oranı profilde
 * olmayan ürün) boş nesne, alan hiç yazılmaz (null olarak da; KP-13'ün `urunMagazaAlanlari` kalıbı)
 */
export function etkinVergiKoduAlani(oran: number, kod: string | null | undefined): { taxCode?: string } {
  const k = vergiKodu(etkin, oran, kod);
  return k ? { taxCode: k } : {};
}

/** Uygulanan profilin vergi kodları; profilde vergi bölümü yoksa `null` (Türkiye) */
export function etkinVergiKodlari(): readonly VergiKodu[] | null {
  return etkin?.vergi?.kodlar ?? null;
}

/** Uygulanan profilde kodun tanımı (muaf mı, oranı) */
export function etkinVergiKoduTanimi(kod: string | null | undefined): VergiKodu | undefined {
  return vergiKoduTanimi(etkin, kod);
}

/** Uygulanan profilde kodsuz oranın kodu belirsiz mi (`kodsuzOranBelirsiz`; Türkiye'de hep `null`) */
export function etkinKodsuzOranBelirsiz(oran: unknown) {
  return kodsuzOranBelirsiz(etkin, oran);
}

/** Uygulanan profilde ürün yazımının kodu ve oranı (`vergiYazimi`) */
export function etkinVergiYazimi(girdi: { oran?: number; kod?: string | null }, onceki?: { oran: number; kod: string | null }) {
  return vergiYazimi(etkin, girdi, onceki);
}
