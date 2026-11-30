// Kasa bilgisayarı modunun makine bölümü (sunucu bekçisi, SYSTEM; docs/05-KASA-BILGISAYARI.md §10). Sunucu Yönetim'deki
// değişiklikte veri klasörüne bilgisayar-modu\istek.json yazar (server/lib/kasa-bilgisayari.ts; güncelleme isteğinin
// kalıbı). Bekçi 2 sn'de bir bakar, alır, siler ve app\kasa-bilgisayari.ps1'i yalnız SABİT öğe adlarıyla çalıştırır:
// sunucudan komut ya da yol gelmez, istekteki her alan burada yeniden doğrulanır. Alınan istek istenen.json'da kalır: her
// yeni derlemeden sonra (betiğin durum dosyasındaki derleme farklıysa) bir kez yeniden uygulanır.
// Marina güvencesi: mod hiç açılmamışsa (istek yok, betiğin önceki değerleri yok) bekçi betiği hiç çalıştırmaz; mod
// kapalıyken yalnız daha önce uygulananı geri alır. Bağımlılıksız; pakete girer (paket.mjs KASA_SCRIPTS).
import { execFile } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

/** Sabit öğe listesi (shared/kasa-bilgisayari.ts ve kasa-bilgisayari.ps1 ile aynı; tests/kasa-bilgisayari.test.ts) */
export const MAKINE_OGELERI = ['guc', 'ag', 'etkinSaatler', 'kenarKaydirma', 'kilitEkrani'];
export const KULLANICI_OGELERI = ['duvarKagidi', 'ekranKoruyucu', 'baslangicGecikmesi', 'bildirimler', 'dokunmatikKlavye', 'hoparlor'];
export const MODE_DIR = 'bilgisayar-modu';
const BETIK = 'kasa-bilgisayari.ps1';
const errText = (e) => (e instanceof Error ? e.message : String(e));

export const modePaths = (home) => {
  const dir = join(home, MODE_DIR);
  return { dir, istek: join(dir, 'istek.json'), istenen: join(dir, 'istenen.json'), durum: join(dir, 'durum.json'), onceki: join(dir, 'onceki.json') };
};

const readJson = (f) => {
  try {
    return JSON.parse(readFileSync(f, 'utf8').replace(/^\uFEFF/, ''));
  } catch {
    return null;
  }
};

/**
 * İsteği doğrular: yalnız sabit makine öğeleri (tekrarsız), 0-23 arası iki saat (Windows en çok 18 saatlik aralık kabul
 * eder; geçersizse 07:00-01:00), şubenin adı (yalnız harf, rakam ve sade işaretler; en çok 40). Anlaşılmayan istek null:
 * hiçbir şey çalışmaz
 */
export function parseModeRequest(raw) {
  if (!raw || typeof raw !== 'object') return null;
  if (!Number.isSafeInteger(raw.at) || raw.at <= 0 || typeof raw.acik !== 'boolean' || !Array.isArray(raw.ogeler)) return null;
  if (raw.ogeler.some((o) => !MAKINE_OGELERI.includes(o))) return null;
  const ogeler = MAKINE_OGELERI.filter((o) => raw.ogeler.includes(o));
  const saat = (v) => (Number.isInteger(v) && v >= 0 && v <= 23 ? v : null);
  let bas = saat(raw.etkin?.bas);
  let bit = saat(raw.etkin?.bit);
  const aralik = bas == null || bit == null ? 0 : (bit - bas + 24) % 24;
  if (aralik === 0 || aralik > 18) {
    bas = 7;
    bit = 1;
  }
  const sube = typeof raw.sube === 'string' ? raw.sube.replace(/[^\p{L}\p{N} .,'&()-]/gu, '').trim().slice(0, 40) : '';
  return { at: raw.at, acik: raw.acik, ogeler: raw.acik ? ogeler : [], etkin: { bas, bit }, sube };
}

/** Betiğin argümanları (powershell.exe -File); öğe listesi boşsa 'yok' (boş argüman Windows PowerShell'de düşebilir) */
export function scriptArgs({ appDir, home, req, build }) {
  const base = ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', join(appDir, BETIK)];
  const tail = ['-Bolum', 'Makine', '-Veri', home, '-Istek', String(req.at)];
  if (Number.isInteger(build) && build > 0) tail.push('-Derleme', String(build));
  if (!req.acik) return [...base, '-GeriAl', ...tail];
  return [
    ...base,
    '-Uygula',
    ...tail,
    '-Ogeler',
    req.ogeler.length ? req.ogeler.join(',') : 'yok',
    '-EtkinBaslangic',
    String(req.etkin.bas),
    '-EtkinBitis',
    String(req.etkin.bit),
    ...(req.sube ? ['-SubeB64', Buffer.from(req.sube, 'utf8').toString('base64')] : []),
  ];
}

function runPowerShell(args) {
  const ps = join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
  return new Promise((resolve) => {
    execFile(ps, args, { timeout: 5 * 60_000, windowsHide: true }, (err, stdout) => resolve({ code: err ? (typeof err.code === 'number' ? err.code : 1) : 0, out: String(stdout ?? '') }));
  });
}

/**
 * @param {{ home: string, appDir: string, build: number|null, log: (s: string) => void, platform?: string,
 *   run?: (args: string[]) => Promise<{ code: number, out: string }> }} deps
 */
export function createComputerMode(deps) {
  const platform = deps.platform ?? process.platform;
  const run = deps.run ?? runPowerShell;
  const p = modePaths(deps.home);
  const say = (s) => deps.log(`[kasa bilgisayarı] ${s}`);
  let running = null;
  let next = null;

  const usable = () => platform === 'win32' && existsSync(join(deps.appDir, BETIK));

  async function apply(req, why) {
    // Mod kapalı ve hiçbir şey uygulanmamış (Marina): betik çalışmaz, Windows'a dokunulmaz
    if (!req.acik && !existsSync(p.onceki)) {
      say(`${why}: mod kapalı, geri alınacak bir şey yok`);
      return;
    }
    if (!usable()) {
      say(`${why}: bu bilgisayarda çalışmaz (Windows ya da ${BETIK} yok)`);
      return;
    }
    say(`${why}: ${req.acik ? `uygulanıyor (${req.ogeler.join(', ') || 'öğe yok'})` : 'eski hâline döndürülüyor'}`);
    try {
      const r = await run(scriptArgs({ appDir: deps.appDir, home: deps.home, req, build: deps.build }));
      for (const l of r.out.split(/\r?\n/).filter((x) => /^(OGE|TAMAM|HATA|ATLANDI|NOT) /.test(x))) say(l.slice(0, 300));
      if (r.code !== 0) say(`betik ${r.code} koduyla bitti`);
    } catch (e) {
      say(`betik çalıştırılamadı: ${errText(e)}`);
    }
  }

  /** Sıralı: çalışırken gelen yeni istek bitince uygulanır (aradakiler atlanır, en yenisi geçerli) */
  function enqueue(req, why) {
    if (running) {
      next = { req, why };
      return running;
    }
    running = (async () => {
      let job = { req, why };
      while (job) {
        await apply(job.req, job.why);
        job = next;
        next = null;
      }
      running = null;
    })();
    return running;
  }

  /** İstek dosyasını alır (yoksa bir şey yapmaz): siler, doğrular, istenen.json'a yazar, uygular */
  function take() {
    if (!existsSync(p.istek)) return null;
    const raw = readJson(p.istek);
    rmSync(p.istek, { force: true });
    const req = parseModeRequest(raw);
    if (!req) {
      say('istek anlaşılamadı; yok sayıldı');
      return null;
    }
    try {
      mkdirSync(p.dir, { recursive: true });
      writeFileSync(`${p.istenen}.tmp`, JSON.stringify(req));
      renameSync(`${p.istenen}.tmp`, p.istenen);
    } catch (e) {
      say(`istenen saklanamadı: ${errText(e)}`);
    }
    return enqueue(req, 'istek');
  }

  /**
   * Açılış: bekleyen istek varsa o; yoksa yeni derlemede (betiğin durum dosyasındaki derleme bu değilse) son istenen bir
   * kez yeniden uygulanır. Hiç istek gelmemişse ve önceki değer yoksa (Marina) hiçbir şey yapılmaz
   */
  function start() {
    if (existsSync(p.istek)) return take();
    const istenen = parseModeRequest(readJson(p.istenen));
    if (!istenen) return null;
    if (!istenen.acik && !existsSync(p.onceki)) return null;
    const durum = readJson(p.durum);
    if (durum && String(durum.derleme ?? '') === String(deps.build ?? '')) return null;
    return enqueue(istenen, `yeni derleme ${deps.build ?? ''}`.trim());
  }

  return { take, start, paths: p, idle: () => running ?? Promise.resolve() };
}
