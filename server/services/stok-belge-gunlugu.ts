import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { eq, inArray } from 'drizzle-orm';
import { type DB, db, schema, type Tx } from '../db/client';
import { env } from '../env';
import { GERI_GETIRME_EYLEMI } from './stok-belgesi';

/**
 * Her stok belgesi uygulanırken kasada hangilerinin durduğunun günlüğü, veritabanının dışında (veri klasörü,
 * `geri-yukle/stok-belgeleri.json`): veritabanı bir yedeğe dönünce belgelerin ne zaman gittiği içindeki kayıttan okunamaz.
 * Eksik belgeleri geri getirme, malın yeniden yazılıp yazılmadığını ve stoğun bilerek silindiğini buradan anlar
 * (server/services/stok-geri-getir.ts).
 *
 * Bir **dönem** belgelerin eksilmesiyle (stoğu boşaltan bitirme, yedeğe dönüş) ya da uygulanmadan gelmesiyle (geri getirme,
 * daha yeni bir yedek), bir de hiçbir belgeyi götürmemiş kayıtlı bir kayıpla başlar: belge eksilen iki dönemin arasında kayıtlı
 * kayıp yoksa onu götüren olay kayıtlı değildir. Veritabanıyla her belge uygulamasından sonra, bağlantı sorusunda, geri
 * getirmeden önce ve sonra ve açılışta karşılaştırılır; belge uygulanmayan kasada dosya yoktur. Yazılamazsa stok işlemi durmaz:
 * sonraki karşılaştırma aradaki değişikliği yine görür
 */
export interface BelgeDonemi {
  at: number;
  /** Dönem başlarken kasada duran belgeler; hangisi öbürünün üstüne uygulandı, buradan okunmaz */
  belgeler: number[];
  /** Dönemde uygulananlar, sırasıyla */
  sonra: number[];
  /** Günlük bu dönemle, hiç geri getirme yapılmamış veritabanında başladı: `belgeler` birbirinin üstüne uygulanmıştır */
  bastan?: true;
}

/** Belgeleri götüren olayların anları: stoğu boşaltan bitirmeler, onlardan stoğu bilerek silen temiz başlangıçlar, geri yüklemeler */
export interface Kayiplar {
  bosaltan: number[];
  silinen: number[];
  yuklenen: number[];
}

export interface BelgeGunlugu {
  /** Bugüne dek görülen bütün kayıplar: denetim kaydı yedekle geri dönse de durur */
  kayiplar: Kayiplar;
  donemler: BelgeDonemi[];
}

const DONEM_EN_COK = 50;
const dosya = () => resolve(env.dataDir, 'geri-yukle', 'stok-belgeleri.json');
/** Bekçinin son geri yükleme sonucu (server/sync/yedek.ts); denetim kaydı silinse de durur */
const sonYukleme = () => resolve(env.dataDir, 'geri-yukle', 'son.json');
const sayilar = (x: unknown): x is number[] => Array.isArray(x) && x.every((n) => typeof n === 'number' && Number.isFinite(n));

/** Son geri yüklemenin anı; dosya yoksa, okunamıyorsa ya da yükleme yapılamadıysa boş */
function sonYuklenen(): number[] {
  try {
    const r = existsSync(sonYukleme()) ? (JSON.parse(readFileSync(sonYukleme(), 'utf8')) as { at?: unknown; hata?: unknown } | null) : null;
    return typeof r?.at === 'number' && !r.hata ? [r.at] : [];
  } catch {
    return [];
  }
}

/**
 * Kayıtlı kayıplar: bütün stok tablolarını silen "Denemeyi bitir" ve veritabanının yedekten geri yüklenmesi. O bitirme denetim
 * kaydını da siler: son geri yükleme bu yüzden bekçinin dosyasından da okunur
 */
export function kayitliKayiplar(t: Tx | DB): Kayiplar {
  const A = schema.auditLog;
  const l = t.select({ at: A.at, action: A.action, data: A.data }).from(A).where(inArray(A.action, ['deneme.bitir', 'yedek'])).all();
  const bosaltan = l.filter((r) => r.action === 'deneme.bitir' && r.data?.finalize !== true && r.data?.stokDuzeltildi !== true);
  return {
    bosaltan: bosaltan.map((r) => r.at),
    silinen: bosaltan.filter((r) => r.data?.stokSilindi).map((r) => r.at),
    yuklenen: l.filter((r) => r.action === 'yedek' && r.data?.appliedAt != null && !r.data.hata).map((r) => r.at).concat(sonYuklenen()),
  };
}

/** Denetim kaydındaki ve günlükteki kayıplar */
export function bilinenKayiplar(t: Tx | DB, g: BelgeGunlugu | null): Kayiplar {
  const k = kayitliKayiplar(t);
  const birlikte = (ad: keyof Kayiplar) => [...new Set([...(g?.kayiplar[ad] ?? []), ...k[ad]])];
  return { bosaltan: birlikte('bosaltan'), silinen: birlikte('silinen'), yuklenen: birlikte('yuklenen') };
}

/** Günlük; dosya yoksa ya da okunamıyorsa null */
export function belgeGunlugu(): BelgeGunlugu | null {
  try {
    if (!existsSync(dosya())) return null;
    const x = JSON.parse(readFileSync(dosya(), 'utf8')) as Partial<BelgeGunlugu> | null;
    const donemler = Array.isArray(x?.donemler) ? x.donemler.filter((d) => typeof d?.at === 'number' && sayilar(d.belgeler) && sayilar(d.sonra)) : [];
    if (!donemler.length || !sayilar(x?.kayiplar?.bosaltan) || !sayilar(x.kayiplar.silinen) || !sayilar(x.kayiplar.yuklenen)) return null;
    return { kayiplar: x.kayiplar, donemler };
  } catch {
    return null;
  }
}

/** Günlüğü veritabanındaki belgelerle eşitler. `uygulanan`: çağıranın az önce uyguladıkları; öbür yeni belgeler uygulanmadan gelmiştir */
export function belgeGunlugunuEsitle(uygulanan: readonly number[] = [], now = Date.now()): void {
  try {
    const D = schema.stockDocsApplied;
    const A = schema.auditLog;
    const kasada = db.select({ id: D.panelDocId }).from(D).orderBy(D.appliedAt, D.panelDocId).all().map((r) => r.id);
    const g = belgeGunlugu();
    if (!g && !kasada.length) return;
    const kayiplar = bilinenKayiplar(db, g);
    const son = g?.donemler.at(-1);
    let donemler: BelgeDonemi[];
    if (!g || !son) {
      const getirildi = db.select({ id: A.id }).from(A).where(eq(A.action, GERI_GETIRME_EYLEMI)).limit(1).get();
      donemler = [{ at: now, belgeler: kasada, sonra: [], ...(getirildi ? {} : { bastan: true as const }) }];
    } else {
      const bilinen = new Set([...son.belgeler, ...son.sonra]);
      const duran = new Set(kasada);
      const yeni = kasada.filter((id) => !bilinen.has(id));
      const sonra = yeni.filter((id) => uygulanan.includes(id));
      const yeniKayip = JSON.stringify(kayiplar) !== JSON.stringify(g.kayiplar);
      if (yeniKayip || yeni.length > sonra.length || [...bilinen].some((id) => !duran.has(id))) donemler = [...g.donemler, { at: now, belgeler: kasada.filter((id) => !sonra.includes(id)), sonra }];
      else if (sonra.length) donemler = [...g.donemler.slice(0, -1), { ...son, sonra: [...son.sonra, ...sonra] }];
      else return;
    }
    const kayit: BelgeGunlugu = { kayiplar, donemler: donemler.slice(-DONEM_EN_COK) };
    mkdirSync(dirname(dosya()), { recursive: true });
    writeFileSync(`${dosya()}.part`, JSON.stringify(kayit));
    renameSync(`${dosya()}.part`, dosya());
  } catch (e) {
    console.error('[stok belgesi] belge günlüğü yazılamadı', e);
  }
}
