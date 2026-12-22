import type { Context } from 'hono';
import { z } from 'zod';
import { cevir, type DilAnahtari, hataDegerleriniCoz } from '@shared/dil';
import { birimAdimi, paraAyari, paraKesri, tamBirimMi, tamBirimMetni } from '@shared/money';

/**
 * Sözlükteki hata iletisi (KS09; docs/09-KENYA-PERAKENDE.md KP-32/4): anahtar ve yer tutucuların değerleri. Değer metin,
 * sayı ya da iç içe sözlük anahtarı (`{ anahtar, degerler }`, ör. tam birim iletisinde tutarın adı). Tutar ve tarih
 * sunucuda şubenin biçimiyle yazılır; istemci metni kendi dilinde kurar (src/lib/api.ts `hataCevirisi`)
 */
export type HataDegerleri = Record<string, string | number | { anahtar: DilAnahtari; degerler?: Record<string, string | number> }>;
export interface SozluIleti {
  anahtar: DilAnahtari;
  degerler?: HataDegerleri;
}

/** Sözlükteki ileti: `throw conflict(ileti('hata.overpaid', { odenen, toplam }), 'overpaid')` */
export const ileti = (anahtar: DilAnahtari, degerler?: HataDegerleri): SozluIleti => (degerler ? { anahtar, degerler } : { anahtar });

/** İletinin Türkçesi: sözlüğün Türkçesi eski sunucu metninin harfi harfine aynısı (tests/hata-dili.test.ts) */
export const iletiMetni = (s: SozluIleti): string => cevir('tr', s.anahtar, hataDegerleriniCoz('tr', s.degerler));

/**
 * İstemciye Türkçe mesajla dönen iş kuralı hatası. İleti sözlükten verilirse (`ileti(...)`) metin sözlüğün Türkçesidir ve
 * anahtar hatada kalır (`soz`): kişinin ya da şubenin dili Türkçe değilse yanıta `anahtar` ve `degerler` olarak yazılır
 * (server/app.ts), istemci iletiyi ekranın dilinde gösterir. Profilsiz (Türkçe) kasada yanıt gövdesi eskisiyle bayt bayt aynı
 */
export class HttpError extends Error {
  /** İletinin sözlük karşılığı (KS09); metni kendisi kurulan hata `sozlu` ile bağlar */
  soz?: SozluIleti;
  constructor(
    public status: 400 | 401 | 403 | 404 | 409 | 422 | 423 | 429 | 500 | 502 | 503,
    message: string | SozluIleti,
    public code?: string,
    public extra?: Record<string, unknown>,
  ) {
    super(typeof message === 'string' ? message : iletiMetni(message));
    if (typeof message !== 'string') this.soz = message;
  }

  /**
   * Türkçe metni kendisi kurulan iletinin sözlük karşılığı: değerler şubenin dilindeki metne girer (ör. tarih şubenin
   * yereliyle), Türkçe metin eskisi gibi kalır. Sözlüğün Türkçesi yine eski metnin aynısıdır (testte doldurularak)
   */
  sozlu(anahtar: DilAnahtari, degerler?: HataDegerleri): this {
    this.soz = ileti(anahtar, degerler);
    return this;
  }
}

/**
 * Hata yanıtına eklenen sözlük alanları (server/app.ts): ileti sözlükten gelmişse ve kişinin ya da şubenin dili Türkçe
 * değilken. Türkçe kasada Türkçe gören kişide boş: yanıt bugünkü gibi `error`, `code` ve ek alanlar
 */
export function sozluAlanlar(e: HttpError, dil: string): { anahtar?: DilAnahtari; degerler?: HataDegerleri } {
  if (!e.soz || dil === 'tr') return {};
  return e.soz.degerler ? { anahtar: e.soz.anahtar, degerler: e.soz.degerler } : { anahtar: e.soz.anahtar };
}

/** İş günü tarihinin (YYYY-AA-GG) şubenin yereliyle yazılışı: sözlükteki iletinin değeri ("15 December", "15 Dec") */
export function subeTarihi(date: string, ay: 'long' | 'short' = 'long'): string {
  return new Intl.DateTimeFormat(paraAyari().yerel, { timeZone: 'UTC', day: 'numeric', month: ay }).format(new Date(`${date}T12:00:00Z`));
}

type Undefault<T> = T extends z.ZodDefault<infer I extends z.ZodType> ? I : T;

/**
 * Düzenleme (PATCH) şeması: bütün alanlar isteğe bağlı ve varsayılansız. Zod 4'te `.partial()` alanın
 * `.default()`'unu yine uygular; gönderilmeyen alan varsayılanla ezilirdi (masanın adı değişince konumu ve türü,
 * rezervasyonun durumu değişince kişi sayısı ve süresi, kişinin adı değişince özel yetkileri).
 */
export function patchOf<S extends z.ZodRawShape>(schema: z.ZodObject<S>) {
  const shape: Record<string, z.ZodType> = {};
  for (const [k, v] of Object.entries(schema.shape)) shape[k] = (v instanceof z.ZodDefault ? (v.unwrap() as z.ZodType) : (v as z.ZodType)).optional();
  return z.object(shape) as unknown as z.ZodObject<{ [K in keyof S]: z.ZodOptional<Extract<Undefault<S[K]>, z.ZodType>> }>;
}

/**
 * Düzenlemenin değiştirdiği alanlar: gönderilmeyen (undefined) alanlar atılır. Hiç alan kalmazsa 422; Drizzle boş
 * `set` ile "No values to set" atar ve uç 500 dönerdi (denetim, 26 Eki 2026).
 */
export function patchFields<T extends object>(patch: T): { [K in keyof T]?: Exclude<T[K], undefined> } {
  const fields = Object.fromEntries(Object.entries(patch).filter(([, v]) => v !== undefined));
  if (!Object.keys(fields).length) throw new HttpError(422, 'Değiştirilecek alan gönderilmedi', 'validation');
  return fields as { [K in keyof T]?: Exclude<T[K], undefined> };
}

export const bad = (msg: string | SozluIleti, code?: string) => new HttpError(400, msg, code);

/**
 * Tam birim koruması (KP-5a): şube profilinin kesri 0 iken (KES, tam şilin) ana birimin katı olmayan tutar yazılamaz:
 * ürün ve seçenek fiyatı, elle fiyat, ödeme (bahşiş, verilen para), sabit indirim, kasa hareketi, tahsilat, açılış ve sayım
 * (400 `tam_birim`, "Ödeme tutarı tam şilin olmalı (ör. KES 5,260)"). Kesir 2'de (Türk lirası) hiçbir şeyi engellemez.
 * Boş (null, undefined) tutar geçer. Tek yardımcı: uçlar gövdeyi doğruladıktan sonra çağırır
 */
export function tamBirim(alan: DilAnahtari, ...tutarlar: (number | null | undefined)[]): void {
  const kesir = paraKesri();
  if (birimAdimi(kesir) === 1) return;
  if (tutarlar.some((k) => k != null && !tamBirimMi(k, kesir))) throw tamBirimHatasi(alan, kesir);
}

/**
 * Tam birim hatası: Türkçe metin bugünkü gibi (`tamBirimMetni`, alanın adı sözlüğün Türkçesi); İngilizce şubede alanın
 * adı (`hata.tutarAlani.*`) ve örnek tutar (şubenin biçimiyle) sözlükteki iletiye girer, para biriminin adı istemcide
 * (src/lib/api.ts `hataDegerleri`, `{birim}`). Kesir 1'de "en çok bir ondalıklı" iletisi
 */
export function tamBirimHatasi(alan: DilAnahtari, kesir = paraKesri()): HttpError {
  const ornek = paraAyari().tl(kesir === 1 ? 526050 : 526000);
  return bad(tamBirimMetni(cevir('tr', alan), kesir), 'tam_birim').sozlu(kesir === 1 ? 'hata.tam_birim.ondalik' : 'hata.tam_birim', { alan: { anahtar: alan }, ornek });
}
export const notFound = (what = 'Kayıt') => new HttpError(404, `${what} bulunamadı`, 'not_found');
export const conflict = (msg: string | SozluIleti, code?: string) => new HttpError(409, msg, code);

/**
 * Veritabanı kısıtı ihlali istemcinin gönderdiği kimlikten doğar (kaydı yok ya da aynısı zaten var): 500 değil
 * 422/409 döner. Uçlar kimlikleri kendisi denetler; bu, denetimi unutulan uç için son çare (denetim, 26 Eki 2026).
 */
export function constraintError(err: unknown): HttpError | null {
  for (let e: unknown = err, depth = 0; e && depth < 3; e = (e as { cause?: unknown }).cause, depth++) {
    const code = (e as { code?: unknown }).code;
    if (code === 'SQLITE_CONSTRAINT_FOREIGNKEY') {
      return new HttpError(422, 'Gönderilen kayıtlardan biri bulunamadı (silinmiş olabilir); ekranı yenileyip yeniden deneyin', 'invalid_reference');
    }
    if (code === 'SQLITE_CONSTRAINT_UNIQUE' || code === 'SQLITE_CONSTRAINT_PRIMARYKEY') return new HttpError(409, 'Bu kayıt zaten var', 'duplicate');
  }
  return null;
}

/**
 * Gövdeyi zod şemasıyla doğrular; hata mesajını Türkçe ve alan adlı döndürür. `kuralli` verilir ve doğru dönerse ilk
 * sorunun kuralı (şemada `params: { kural }`) yanıta `kural` alanı olarak yazılır: istemci aynı `validation` kodunun bu
 * çeşidini çevirir (`hata.validation.<kural>`, src/lib/api.ts). İleti aynı kalır; `kuralli` yalnız hata anında çağrılır
 */
export async function body<T extends z.ZodType>(c: Context, schema: T, kuralli?: () => boolean): Promise<z.infer<T>> {
  let raw: unknown;
  try {
    raw = await c.req.json();
  } catch {
    raw = {};
  }
  const parsed = schema.safeParse(raw);
  if (!parsed.success) {
    const first = parsed.error.issues[0];
    const field = first?.path.join('.') || 'gövde';
    const kural = first?.code === 'custom' ? (first.params as { kural?: unknown } | undefined)?.kural : undefined;
    const extra = typeof kural === 'string' && kuralli?.() ? { kural } : undefined;
    const e = new HttpError(422, `Geçersiz alan: ${field} (${first?.message ?? 'hatalı değer'})`, 'validation', extra);
    // Zod'un iletisi İngilizce; alanın yolu ve iletisi şubenin dilindeki cümleye girer. Kuralı olan sorun kendi çevirisiyle
    // (`hata.validation.<kural>`)
    if (!extra) e.sozlu('hata.validation.alan', { alan: first?.path.join('.') || { anahtar: 'hata.validation.govde' }, neden: first?.message ?? { anahtar: 'hata.validation.hataliDeger' } });
    throw e;
  }
  return parsed.data;
}

export function query<T extends z.ZodType>(c: Context, schema: T): z.infer<T> {
  const parsed = schema.safeParse(c.req.query());
  if (!parsed.success) {
    const first = parsed.error.issues[0];
    throw new HttpError(422, `Geçersiz parametre: ${first?.path.join('.')}`, 'validation').sozlu('hata.validation.parametre', { alan: `${first?.path.join('.')}` });
  }
  return parsed.data;
}

/** Kuruş alanları için ortak şema: negatif olmayan tam sayı */
export const kurus = z.number().int().min(0).max(1_000_000_000);

/**
 * Takvimde olan tarih (YYYY-AA-GG): 2026-02-30 ya da 2026-99-99 geçmez. Yalnız biçim denetimi (regex) yetmiyordu,
 * olmayan tarih ve saat kaydediliyordu (denetim, 26 Eki 2026).
 */
export const isoDate = z.iso.date({ error: 'YYYY-AA-GG biçiminde, takvimde olan bir tarih olmalı' });
/** Saat ve dakika (SS:DD, 00:00-23:59) */
export const clockTime = z.iso.time({ precision: -1, error: 'SS:DD biçiminde, 00:00 ile 23:59 arası bir saat olmalı' });
/** Saat dilimli tarih ve saat (ISO 8601, ör. 2026-10-27T19:30:00+03:00); ekranlar `new Date` ile okur */
export const isoDateTime = z.iso.datetime({ offset: true, error: 'Saat dilimli tarih ve saat olmalı (ör. 2026-10-27T19:30:00+03:00)' });
