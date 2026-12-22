import { existsSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { CLOUD_KEYS, CONN_FIELDS, CONN_GROUPS } from '@shared/baglanti';
import { env } from '../env';
import { subeAnahtariGorunumu, uzaktanKurulu } from './kafe-anahtari';
import { MIN_SECRET_LENGTH } from './signature';
import { activeCloudEntries, cloudKeys, currentSube, pullState } from './platform-anahtar';
import { DOLU_OKUNAN_ADLAR, ENV_ONEKI, envDegeri, eskiEnvAdi, posEnv, yeniAdlarla, yeniEnvAdi } from '@shared/pos-env';

/**
 * Ayarlar dosyası (Windows kurulumunda veri klasöründeki ayarlar.env; klasör eski adla, shared/eski-adlar.ts): dış sistemlerin adresleri ve anahtarları
 * burada durur, veritabanında değil (veritabanı buluta yedeklenir; yedeğin şifresi de bu dosyadaki anahtardan). Yönetim
 * › Bağlantı bilgileri bu dosyaya yazar; bekçi (scripts/kasa/windows/kurulum/bekci.mjs) dosyanın değiştiğini 5 sn'de
 * görür ve sunucuyu yeni ayarlarla yeniden başlatır. Dosyanın öbür satırları ve yorumları korunur, BOM ve satır sonu
 * (CRLF) da: sahip dosyayı Not Defteri'nde açınca aynı düzeni görür.
 *
 * Yalnız Windows kurulumunda (bekçi altında) ya da ASILPOS_AYAR_DOSYASI verilince yazılır; git ile çalışan sunucuda
 * ve tarayıcı demosunda `.env` elle düzenlenir.
 */

export interface SettingsFile {
  path: string;
  /** Bekçi dosyanın değiştiğini görüp sunucuyu yeniden başlatır; değilse yeni değerler elle yeniden başlatınca geçer */
  restart: 'otomatik' | 'elle';
}

export function settingsFile(): SettingsFile | null {
  const bekci = posEnv(process.env, 'STDIN_CONTROL') === '1';
  const explicit = posEnv(process.env, 'AYAR_DOSYASI')?.trim();
  if (explicit) return { path: resolve(explicit), restart: bekci ? 'otomatik' : 'elle' };
  // Eski bekçi dosyanın yolunu söylemez: veri klasörü kurulumun klasörüdür (ASILPOS_DATA_DIR, ProgramData altındaki kurulum klasörü)
  if (bekci) return { path: resolve(env.dataDir, 'ayarlar.env'), restart: 'otomatik' };
  return null;
}

/** Etkin (yorum olmayan) satırın anahtarı ve değeri (`readEnvText`'in kurallarıyla); değilse null */
function parseLine(line: string): { key: string; value: string } | null {
  const t = line.trim();
  const eq = t.indexOf('=');
  if (t.startsWith('#') || eq < 1) return null;
  let value = t.slice(eq + 1).trim();
  if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) value = value.slice(1, -1);
  return { key: t.slice(0, eq).trim(), value };
}

/** Dosyanın satırları → anahtarlar (bekçinin okuyucusuyla aynı kurallar: # yorum, tırnak soyulur, son yazılan geçer) */
export function readEnvText(text: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const raw of text.replace(/^\uFEFF/, '').split('\n')) {
    const p = parseLine(raw);
    if (p) out[p.key] = p.value;
  }
  return out;
}

const HEADER = '# Yönetim › Bağlantı bilgileri';
/** Nesnenin kendi anahtarı mı (`in` gibi kalıtılanı saymaz: dosyada `constructor=` satırı olabilir) */
const has = (o: object, k: string) => Object.prototype.hasOwnProperty.call(o, k);

/**
 * Dosyada eski adla (`<eski önek>X`) duran ve değişmeyen ayarlar → yerine yazılacak tek yeni adlı satır. Hangi değer
 * kalır: bugün okuyanların gördüğü. Yeni ad tanımlıysa o (`posEnv`), yalnız `DOLU_OKUNAN_ADLAR`'da yeni ad boşken dolu
 * eski ad (`posEnvDolu`); aynı ad birden çok satırdaysa sonuncusu (`readEnvText`). Satır biçimiyle (boşluk, tırnak)
 * yalnız anahtarı değişerek kalır
 */
function renamedLines(lines: string[], edits: Record<string, string | null>): Map<string, string> {
  const groups = new Map<string, { line: string; key: string; value: string }[]>();
  for (const line of lines) {
    const p = parseLine(line);
    if (!p) continue;
    const yeni = yeniEnvAdi(p.key);
    if (has(edits, yeni)) continue;
    const g = groups.get(yeni) ?? [];
    g.push({ line, ...p });
    groups.set(yeni, g);
  }
  const out = new Map<string, string>();
  for (const [yeni, g] of groups) {
    const eski = g.filter((e) => e.key !== yeni);
    if (!eski.length) continue;
    const sonYeni = g.filter((e) => e.key === yeni).at(-1);
    const sonEski = eski.at(-1)!;
    const bosaDuser = DOLU_OKUNAN_ADLAR.has(yeni.slice(ENV_ONEKI.length)) && sonYeni?.value === '' && sonEski.value !== '';
    if (sonYeni && !bosaDuser) out.set(yeni, sonYeni.line);
    else out.set(yeni, sonEski.line.replace(sonEski.key, () => yeni));
  }
  return out;
}

/**
 * Değişiklikleri dosyanın metnine işler (saf). Değer: yeni değer; null: satır kaldırılır (iki adla da). Ayarlar yeni adla
 * (`ASILPOS_X`) yazılır, eski adla gelen değişiklik de. Etkin satır yerinde değişir (aynı anahtarın sonraki tekrarları,
 * öbür adla duranlar da düşer); etkin satır yoksa örnek dosyadaki yorumlu satırın (`# ANAHTAR=`, eski ya da yeni adla)
 * altına, o da yoksa dosyanın sonuna, başlık satırının altına eklenir. Değişmeyen eski adlı satırlar da yerinde yeni ada
 * döner (`renamedLines`): dosyada aynı ayar iki adla kalmaz; Not Defteri'nde düzenlenen satır geçen satırdır. Yorumlar,
 * sıra, BOM ve satır sonu korunur
 */
export function applyEnvEdits(text: string, requested: Record<string, string | null>): string {
  const bom = text.startsWith('\uFEFF');
  const body = bom ? text.slice(1) : text;
  const eol = body.includes('\r\n') ? '\r\n' : '\n';
  const lines = body.length ? body.split(/\r?\n/) : [];
  if (lines.length && lines[lines.length - 1] === '') lines.pop();
  // Eski adla gelen (`<eski önek>X`) `ASILPOS_X` olur; ikisi birden gelirse yenisi geçer
  const edits = yeniAdlarla(requested);
  const renamed = renamedLines(lines, edits);
  const done = new Set<string>();
  const out: string[] = [];
  for (const line of lines) {
    const p = parseLine(line);
    const key = p ? yeniEnvAdi(p.key) : null;
    if (key && (has(edits, key) || renamed.has(key))) {
      if (done.has(key)) continue;
      done.add(key);
      if (renamed.has(key)) out.push(renamed.get(key)!);
      else if (edits[key] != null) out.push(`${key}=${edits[key]}`);
      continue;
    }
    out.push(line);
  }
  for (const [key, v] of Object.entries(edits)) {
    if (done.has(key) || v == null) continue;
    // Örnek dosyanın yorumlu satırı yeni adla (`# ASILPOS_X=`), kurulu kasanınki eski adla durur: ikisi de yer gösterir
    const names = [...new Set([key, eskiEnvAdi(key)])].filter((n): n is string => !!n).join('|');
    const template = out.findIndex((l) => new RegExp(`^#\\s*(${names})=`).test(l.trim()));
    if (template >= 0) {
      out.splice(template + 1, 0, `${key}=${v}`);
    } else {
      if (!out.includes(HEADER)) {
        if (out.length && out[out.length - 1]!.trim() !== '') out.push('');
        out.push(HEADER);
      }
      out.push(`${key}=${v}`);
    }
  }
  return `${bom ? '\uFEFF' : ''}${out.join(eol)}${eol}`;
}

function readFile(path: string): string {
  try {
    return existsSync(path) ? readFileSync(path, 'utf8') : '';
  } catch {
    return '';
  }
}

/**
 * Değeri değişince eskisi `<ad>_ONCEKI` satırında tutulan kafe anahtarları (Uzaktan'ın ortak anahtarı ve şube anahtarı).
 * Kasa bulut yedeğini bu anahtarla şifreler (server/sync/yedek.ts): anahtar değişince (ladmin'in dağıtımı gün sonunda,
 * Bağlantı bilgileri, kurulum kodu) değişimden önce alınmış yedekler eski değerle şifreli kalır, geri yükleme onu da
 * dener (server/lib/kafe-anahtari.ts `yedekCozmeAnahtarlari`). Yalnız bir önceki değer tutulur
 */
export const ONCEKISI_TUTULAN = ['ASILPOS_CLOUD_SECRET', 'ASILPOS_CLOUD_SUBE_SECRET'] as const;

/**
 * Değişikliklerle birlikte yazılacak `_ONCEKI` satırları (saf): `ONCEKISI_TUTULAN`'dan biri dosyadaki dolu, en az 32
 * karakterlik değerinden başka bir değere (ya da boşa) geçiyorsa eski değer `<ad>_ONCEKI` olur. Ad yeni ya da eski önekle
 * gelebilir, dosyadaki değer de; `_ONCEKI` yeni adla yazılır (dosyada eski adla duran `_ONCEKI` satırı yerinde yeni ada
 * döner, `applyEnvEdits`)
 */
export function oncekiSatirlari(dosya: Readonly<Record<string, string>>, edits: Readonly<Record<string, string | null>>): Record<string, string> {
  const out: Record<string, string> = {};
  for (const ad of ONCEKISI_TUTULAN) {
    const eskiAd = eskiEnvAdi(ad)!;
    if (!(ad in edits) && !(eskiAd in edits)) continue;
    const simdiki = ((dosya[ad] ?? '').trim() || (dosya[eskiAd] ?? '').trim());
    const yeni = ((ad in edits ? edits[ad] : edits[eskiAd]) ?? '').trim();
    if (simdiki.length >= MIN_SECRET_LENGTH && simdiki !== yeni) out[`${ad}_ONCEKI`] = simdiki;
  }
  return out;
}

/**
 * Dosyaya yazar: önce geçici dosya, sonra yerine (bekçi yarım dosya okumasın). Değişen kafe anahtarının eski değeri
 * `_ONCEKI` satırına (`oncekiSatirlari`)
 */
export function writeEnvEdits(file: SettingsFile, edits: Record<string, string | null>) {
  const before = readFile(file.path);
  // Yeni dosya Not Defteri'nde Türkçe karakterleri doğru göstersin (Windows): BOM ve CRLF
  const base = before || (process.platform === 'win32' ? '\uFEFF\r\n' : '');
  const next = applyEnvEdits(base, { ...oncekiSatirlari(readEnvText(before), edits), ...edits });
  writeFileSync(`${file.path}.yeni`, next, { mode: 0o600 });
  renameSync(`${file.path}.yeni`, file.path);
}

/**
 * Bağlantı bilgilerinin görünümü: düz alanların değeri, gizli alanların yalnız tanımlı olup olmadığı. `pending`: dosya
 * çalışan sunucunun ayarlarından farklı (yeniden başlama bekleniyor ya da elle başlatılmalı)
 */
export function connectionView() {
  const file = settingsFile();
  const vars = file ? readEnvText(readFile(file.path)) : {};
  // Yeni ya da eski adla (kurulu kasanın dosyası eski adla durur)
  const running = (key: string) => (envDegeri(process.env, key) ?? '').trim();
  const pendingKeys = file ? CONN_FIELDS.filter((f) => (envDegeri(vars, f.key) ?? '').trim() !== running(f.key)).map((f) => f.key) : [];
  // Buluttan gelen platform anahtarları (#75 İş 2): bulutta dolu olan yereli ezer; değeri hiç dönmez, yalnız kaynak.
  // Yalnız bu şube için çekilmiş olanlar sayılır (şube değişince eskisininkiler kullanılmaz)
  // Asil yönetim panelinden gelenler platform başına önce gelir (`activeCloudEntries`); kaynak 'panel'
  const cloud = cloudKeys();
  const pull = pullState();
  const sube = currentSube();
  const forThis = !!sube && cloud.sube === sube;
  const entries = activeCloudEntries();
  const panelAt = sube && cloud.panel?.sube === sube ? cloud.panel.at : null;
  return {
    available: !!file,
    restart: file?.restart ?? null,
    pending: pendingKeys.length > 0,
    groups: CONN_GROUPS.map((g) => ({
      id: g.id,
      fields: g.fields.map((f) => {
        const e = entries[f.key];
        if (e) return { key: f.key, set: true, value: null, source: e.kaynak };
        const v = envDegeri(file ? vars : process.env, f.key)?.trim() ?? '';
        return { key: f.key, set: v !== '', value: f.kind === 'secret' || !v ? null : v, ...(CLOUD_KEYS.includes(f.key) && v ? { source: 'yerel' as const } : {}) };
      }),
    })),
    /**
     * Son çekim: bu şube için son başarılı çekimin anı (yerel kopyadan; başka şube için çekildiyse null), son denemenin
     * sonucu. `sube`: kasanın şube etiketi, Vercel adındaki ŞUBE (yalnız ad, değer değil; geçersizse null). `uzaktan`:
     * AsilPOS Uzaktan kurulu mu (adres ve ortak ya da şube anahtarı; değilse buluttan hiçbir şey gelmez). `subeAnahtari`: şube anahtarının durumu ve
     * Vercel'deki adı (değer değil; server/lib/kafe-anahtari.ts). `panelAt`: Asil yönetim panelinden bu şube için son
     * alımın anı (panel hiç göndermediyse null)
     */
    bulut: { at: forThis ? cloud.at : null, ok: pull.ok, error: pull.error, sube, uzaktan: uzaktanKurulu(), subeAnahtari: subeAnahtariGorunumu(), panelAt },
  };
}
