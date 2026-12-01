// Güncelleme kanalının sürüm listesi (GERİ1: önceki sürüme bilinçli dönüş; docs/03-ENTEGRASYON.md §4g). kanal.mjs her
// main derlemesinde dist/web/guncelleme/surumler.json'u yazar: bu derlemenin manifesti ve canlı kanalda duran önceki
// derlemeler (en çok 10, GitHub Releases'teki son 10 kuralıyla aynı). Önceki derlemelerin yükü (lafpos-app-<build>.zip,
// ~2 MB) canlı kanaldan indirilip özetiyle doğrulanır ve yeni derlemenin yanına yeniden konur: kasa önceki sürümün
// yükünü her zamanki kanaldan, her zamanki doğrulamayla alır (GitHub'a ya da deponun görünürlüğüne bağlı kalmaz).
// Canlı kanala yalnız Vercel'in üretim derlemesinde (VERCEL_ENV=production) ya da ASILPOS_KANAL_GECMIS verilince
// sorulur; Windows CI'daki ve yereldeki kanal derlemesi yalnız kendi derlemesini listeler. Canlı kanal okunamazsa liste
// yalnız bu derlemeyle yazılır (derleme düşmez).
// Listenin yanında `gocler`: depodaki bütün göçler ve eski bir sürümün onları yok sayıp sayamayacağı (ileri uyumlu: yalnız
// yeni tablo, boş bırakılabilir yeni sütun, dizin). Kasa ve Uzaktan dönüşü buna göre denetler (shared/surum-donusu.ts).
// Bağımlılıksız; saf yardımcıların testi tests/geri-donus.test.ts.
import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { entryData, readZip } from './arsiv.mjs';

export const SURUM_LISTESI_EN_COK = 10;
export const LISTE_DOSYASI = 'surumler.json';
/** Canlı kanal (üretim derlemesinde önceki sürümler buradan alınır) */
export const CANLI_KANAL = 'https://lafpos.laffogato.net/guncelleme/';
const MAX_ZIP = 200 * 2 ** 20;
const sha256 = (buf) => createHash('sha256').update(buf).digest('hex');

// ─── Göçlerin ileri uyumu ────────────────────────────────────────────────────

/**
 * Bir göçün SQL'i eski sürümce yok sayılabilir mi (saf). Yalnız ekleme: CREATE TABLE, CREATE INDEX, boş bırakılabilir
 * (ya da varsayılanlı) ADD sütun, yeni sütuna ya da yeni tabloya koşullu benzersiz dizin. Başka her şey (silme, ad
 * değiştirme, veri değiştirme, tabloyu yeniden kurma, zorunlu sütun) eski sürümü bozabilir: uyumsuz sayılır.
 * @returns {{ ileriUyumlu: boolean, neden: string | null }}
 */
export function gocUyumu(sql) {
  const parts = String(sql)
    .split('--> statement-breakpoint')
    .map((s) =>
      s
        .replace(/--[^\n]*\n?/g, '\n')
        .replace(/\s+/g, ' ')
        .trim()
        .replace(/;$/, '')
        .trim(),
    )
    .filter(Boolean);
  const yeniTablolar = new Set();
  const yeniSutunlar = new Set();
  const ad = (s) => s.replace(/[`"[\]]/g, '');
  for (const st of parts) {
    let m;
    if ((m = /^CREATE TABLE (?:IF NOT EXISTS )?([`"\w[\]]+)/i.exec(st))) {
      yeniTablolar.add(ad(m[1]));
      continue;
    }
    if (/^CREATE INDEX /i.test(st)) continue;
    if ((m = /^ALTER TABLE ([`"\w[\]]+) ADD (?:COLUMN )?([`"\w[\]]+)(.*)$/i.exec(st))) {
      const rest = m[3];
      if (/\bNOT NULL\b/i.test(rest) && !/\bDEFAULT\b/i.test(rest)) return { ileriUyumlu: false, neden: `zorunlu yeni sütun (${ad(m[1])}.${ad(m[2])})` };
      if (/\b(PRIMARY KEY|UNIQUE)\b/i.test(rest)) return { ileriUyumlu: false, neden: `benzersiz yeni sütun (${ad(m[1])}.${ad(m[2])})` };
      yeniSutunlar.add(`${ad(m[1])}.${ad(m[2])}`);
      continue;
    }
    if ((m = /^CREATE UNIQUE INDEX (?:IF NOT EXISTS )?[`"\w[\]]+ ON ([`"\w[\]]+) ?\(([^)]*)\)(.*)$/i.exec(st))) {
      const tablo = ad(m[1]);
      const sutunlar = m[2].split(',').map((c) => ad(c.trim()));
      // Yeni tabloya ya da bu göçte eklenen boş bırakılabilir bir sütunu içeren dizin: eski sürüm o sütunu yazmaz, boş
      // (NULL) değerler SQLite'ta benzersizliğe takılmaz
      if (yeniTablolar.has(tablo)) continue;
      if (sutunlar.some((c) => yeniSutunlar.has(`${tablo}.${c}`))) continue;
      return { ileriUyumlu: false, neden: `var olan tabloya benzersizlik kuralı (${tablo})` };
    }
    const k = /^(\w+)(?: (\w+))?/.exec(st);
    const kelime = `${k?.[1] ?? ''} ${k?.[2] ?? ''}`.trim().toUpperCase();
    const neden = /^DROP/.test(kelime)
      ? 'silme'
      : /RENAME/i.test(st)
        ? 'ad değiştirme'
        : /^(UPDATE|DELETE|INSERT)/.test(kelime)
          ? 'veri değiştirme'
          : /^PRAGMA/.test(kelime)
            ? 'tablonun yeniden kurulması'
            : `beklenmeyen değişiklik (${kelime.toLowerCase() || 'boş'})`;
    return { ileriUyumlu: false, neden };
  }
  return { ileriUyumlu: true, neden: null };
}

/** Bir drizzle klasörünün göç günlüğü (meta/_journal.json) → [{ when, tag }]; okunamazsa [] */
export function gunlukOf(journalText) {
  try {
    const j = JSON.parse(journalText);
    return Array.isArray(j?.entries) ? j.entries.filter((e) => Number.isSafeInteger(e?.when) && typeof e?.tag === 'string').map((e) => ({ when: e.when, tag: e.tag })) : [];
  } catch {
    return [];
  }
}

/** Depodaki bütün göçler ve ileri uyumu (kanalın `gocler`'i) */
export function goclerOf(drizzleDir) {
  const entries = gunlukOf(readFileSync(join(drizzleDir, 'meta/_journal.json'), 'utf8'));
  return entries.map((e) => {
    const file = join(drizzleDir, `${e.tag}.sql`);
    const u = existsSync(file) ? gocUyumu(readFileSync(file, 'utf8')) : { ileriUyumlu: false, neden: 'göç dosyası yok' };
    return { when: e.when, ad: e.tag, ileriUyumlu: u.ileriUyumlu, neden: u.neden };
  });
}

/** Derlemenin bildiği son göç (manifestin `goc`'u): drizzle klasöründen */
export function gocDuzeyiOf(drizzleDir) {
  try {
    const entries = gunlukOf(readFileSync(join(drizzleDir, 'meta/_journal.json'), 'utf8'));
    const son = entries.at(-1);
    return son ? { son: son.when, ad: son.tag } : null;
  } catch {
    return null;
  }
}

/** Uygulama yükünden (zip) derlemenin bildiği son göç: 0.5.0'dan önceki derlemenin manifestinde alan yok */
export function zipGocDuzeyi(zip) {
  try {
    const e = readZip(zip).find((x) => x.name === 'drizzle/meta/_journal.json');
    const son = e ? gunlukOf(entryData(zip, e).toString('utf8')).at(-1) : null;
    return son ? { son: son.when, ad: son.tag } : null;
  } catch {
    return null;
  }
}

// ─── Sürüm notları ───────────────────────────────────────────────────────────

/** CHANGELOG.md'de bir sürümün maddeleri (en çok 6; satır kırılımları birleşir) */
export function changelogOzeti(md, version) {
  const lines = String(md).split(/\r?\n/);
  const baslik = `## ${version}`;
  const start = lines.findIndex((l) => l === baslik || l.startsWith(`${baslik} `));
  if (start < 0) return [];
  const out = [];
  for (const l of lines.slice(start + 1)) {
    if (/^## /.test(l)) break;
    if (/^- /.test(l)) out.push(l.slice(2).trim());
    else if (/^\s+\S/.test(l) && out.length) out[out.length - 1] += ` ${l.trim()}`;
  }
  return out.slice(0, 6).map((s) => s.replace(/\*\*/g, '').slice(0, 300));
}

// ─── Liste ───────────────────────────────────────────────────────────────────

/** Yükün adı: eski güncelleyicilerin beklediği ad ya da ileride yenisi (guncelle.mjs appZipName) */
const YUK_ADI = /^(lafpos|asilpos)-app-\d+\.zip$/; // eski-ad: yükün adı (shared/eski-adlar.ts UYGULAMA_ZIP_ONEKI)

/** Liste kaydı mı: manifestin kanalın okuduğu alanları (yük adı derlemeye bağlı) */
function kayitMi(m) {
  return !!m && typeof m === 'object' && m.v === 1 && Number.isInteger(m.build) && typeof m.version === 'string' && typeof m.app?.file === 'string' && YUK_ADI.test(m.app.file) && m.app.file.includes(String(m.build)) && /^[0-9a-f]{64}$/.test(String(m.app.sha256));
}

/**
 * Yeni liste (saf): bu derlemenin kaydı üstte, öncekiler derleme numarasına göre yeniden eskiye; aynı derleme bir kez
 * (yeniden yayımda yenisi), bu derlemeden yeni kayıt düşer (Vercel'de eski bir derleme yeniden yayımlandıysa), en çok 10
 */
export function listeBirlestir(current, onceki = [], max = SURUM_LISTESI_EN_COK) {
  const eski = onceki.filter((m) => kayitMi(m) && m.build < current.build);
  const seen = new Set([current.build]);
  const out = [current];
  for (const m of eski.sort((a, b) => b.build - a.build)) {
    if (seen.has(m.build)) continue;
    seen.add(m.build);
    out.push(m);
  }
  return out.slice(0, max);
}

/** Canlı kanalın adresi: ASILPOS_KANAL_GECMIS (deneme), yoksa yalnız üretim derlemesinde sitenin kanalı */
export function gecmisKaynagi(env = process.env) {
  const own = String(env.ASILPOS_KANAL_GECMIS ?? '').trim();
  if (own === '0') return null;
  if (own) return own.endsWith('/') ? own : `${own}/`;
  return env.VERCEL_ENV === 'production' ? CANLI_KANAL : null;
}

/**
 * Canlı kanaldaki önceki derlemeler: listesi (yoksa yalnız surum.json'u, bu işten önceki kanal) okunur, her derlemenin
 * yükü indirilip özetiyle ve boyuyla doğrulanır. Doğrulanamayan derleme listeye girmez. Göç düzeyi alanı olmayan eski
 * derlemenin düzeyi yükündeki drizzle günlüğünden okunur.
 * @returns {Promise<{ kayitlar: object[], yukler: Map<string, Buffer>, uyarilar: string[] }>}
 */
export async function oncekiSurumler({ base, currentBuild, fetchImpl = globalThis.fetch, max = SURUM_LISTESI_EN_COK - 1, timeoutMs = 60_000 }) {
  const uyarilar = [];
  const yukler = new Map();
  const kayitlar = [];
  const getJson = async (name) => {
    const res = await fetchImpl(new URL(name, base).href, { signal: AbortSignal.timeout(15_000), headers: { 'cache-control': 'no-cache' } });
    if (!res.ok) throw new Error(`${name} ${res.status}`);
    return res.json();
  };
  let aday = [];
  try {
    const liste = await getJson(LISTE_DOSYASI);
    aday = Array.isArray(liste?.surumler) ? liste.surumler : [];
  } catch (e) {
    uyarilar.push(`önceki liste okunamadı (${e instanceof Error ? e.message : e}); canlı surum.json'dan başlanıyor`);
    try {
      aday = [await getJson('surum.json')];
    } catch (e2) {
      uyarilar.push(`canlı surum.json okunamadı (${e2 instanceof Error ? e2.message : e2})`);
      return { kayitlar, yukler, uyarilar };
    }
  }
  for (const m of aday.filter(kayitMi).filter((x) => x.build < currentBuild).sort((a, b) => b.build - a.build)) {
    if (kayitlar.length >= max) break;
    if (kayitlar.some((k) => k.build === m.build)) continue;
    try {
      const res = await fetchImpl(new URL(m.app.file, base).href, { signal: AbortSignal.timeout(timeoutMs) });
      if (!res.ok) throw new Error(`yük ${res.status}`);
      const zip = Buffer.from(await res.arrayBuffer());
      if (zip.length > MAX_ZIP || zip.length !== m.app.size || sha256(zip) !== m.app.sha256) throw new Error('yükün özeti ya da boyu tutmadı');
      const kayit = { ...m };
      if (!kayit.goc) {
        const goc = zipGocDuzeyi(zip);
        if (goc) kayit.goc = goc;
      }
      yukler.set(m.app.file, zip);
      kayitlar.push(kayit);
    } catch (e) {
      uyarilar.push(`${m.version} (${m.build}) listeye alınmadı: ${e instanceof Error ? e.message : e}`);
    }
  }
  return { kayitlar, yukler, uyarilar };
}
