import { spawnSync } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { ESKI_ENV_ONEKI } from '@shared/eski-adlar';
import { ENV_ONEKI } from '@shared/pos-env';

/**
 * Bağlantı kurma betiği (scripts/vercel/baglanti-kur.sh) `--yenile` ile çalışan kasaları koparır: hiçbir komut çalışmadan
 * ne olacağını yazar ve operatörden onay sözcüğünü ister. Betik gerçekten çalıştırılır; `npx` (Vercel CLI) ve `openssl`
 * PATH'teki taklitlerdir, ağ ve gerçek Vercel yok, değerler uydurmadır
 */
/** Betiğin baktığı ortak değişkenler, iki adla */
const TANIMLI = [...['SYNC_SECRET', 'CLOUD_SECRET', 'UZAKTAN_PAROLA'].flatMap((ad) => [ENV_ONEKI + ad, ESKI_ENV_ONEKI + ad]), 'KV_REST_API_URL'];
const BETIK = fileURLToPath(new URL('../scripts/vercel/baglanti-kur.sh', import.meta.url));
let dizin = '';
let kayit = '';

const yaz = (yol: string, metin: string) => {
  writeFileSync(yol, metin);
  chmodSync(yol, 0o755);
};
beforeEach(() => {
  dizin = mkdtempSync(join(tmpdir(), 'asilpos-baglanti-kur-'));
  kayit = join(dizin, 'komutlar.txt');
  for (const d of ['bin', 'ev/Downloads', 'gecici']) mkdirSync(join(dizin, d), { recursive: true });
  // Vercel CLI: bütün değişkenler tanımlı görünür, ekleme girdisini okur; projenin main'den gelen üretim dağıtımı var
  yaz(
    join(dizin, 'bin/npx'),
    `#!/bin/sh
echo "npx $*" >> "${kayit}"
case "$*" in
  *" env ls "*) printf '%s\\n' ${TANIMLI.join(' ')} ;;
  *" env add "*) cat > /dev/null ;;
  *" ls "*" --prod "*) echo "https://$4-ornek1-okans-projects-fcf7250e.vercel.app" ;;
  *" inspect "*) echo "ornek-git-main-ornek.vercel.app" ;;
esac
`,
  );
  yaz(join(dizin, 'bin/openssl'), `#!/bin/sh\necho "openssl $*" >> "${kayit}"\necho uydurma-deger-0123456789\n`);
});
afterEach(() => rmSync(dizin, { recursive: true, force: true }));

const ortam = () => ({ PATH: `${join(dizin, 'bin')}:/usr/bin:/bin`, HOME: join(dizin, 'ev'), TMPDIR: join(dizin, 'gecici'), LC_ALL: 'C.UTF-8', TERM: 'dumb' });
/** Terminalsiz (girdi borudan) */
const borudan = (args: string[], input = '') => spawnSync('bash', [BETIK, ...args], { env: ortam(), input, encoding: 'utf8', timeout: 20_000 });
/** Gerçek bir terminalde (pty): `script` girdiyi terminalden yazılmış gibi verir, betiğin çıkış kodunu döner */
const terminalde = (args: string[], input: string) =>
  process.platform === 'darwin'
    ? spawnSync('script', ['-q', '/dev/null', 'bash', BETIK, ...args], { env: ortam(), input, encoding: 'utf8', timeout: 20_000 })
    : spawnSync('script', ['-qec', ['bash', BETIK, ...args].map((x) => `'${x}'`).join(' '), '/dev/null'], { env: { ...ortam(), SHELL: '/bin/sh' }, input, encoding: 'utf8', timeout: 20_000 });
const komutlar = () => (existsSync(kayit) ? readFileSync(kayit, 'utf8').split('\n').filter(Boolean) : []);
const metin = (r: { stdout: string; stderr: string }) => `${r.stdout}\n${r.stderr}`;

/** Hiçbir şey olmadı: tek komut çalışmadı, dosya yazılmadı, geçici klasör açılmadı */
function dokunulmadi(r: { status: number | null; stdout: string; stderr: string }) {
  expect(r.status).not.toBe(0);
  expect(r.status).not.toBeNull();
  expect(komutlar()).toEqual([]);
  expect(readdirSync(join(dizin, 'ev/Downloads'))).toEqual([]);
  expect(readdirSync(join(dizin, 'gecici'))).toEqual([]);
  expect(metin(r)).toContain('hiçbir şey değiştirilmedi');
}

describe.skipIf(process.platform === 'win32')('baglanti-kur.sh --yenile onayı', () => {
  it('terminal yoksa ne olacağını yazar ve durur (boruyla gelen onay sözcüğü de sayılmaz)', () => {
    for (const girdi of ['', 'yenile\n']) {
      const r = borudan(['--yenile'], girdi);
      dokunulmadi(r);
      const m = metin(r);
      expect(m).toMatch(/çalışan kasalar/i);
      expect(m).toContain('elle');
      expect(m).toContain('docs/07-UZAKTAN-ERISIM.md §7');
      expect(m).toContain('terminal');
    }
  });

  it('başka yanıt, boş yanıt ve girdinin bitmesi durdurur', () => {
    for (const girdi of ['evet\n', '\n', 'yenile olmasın\n', '']) dokunulmadi(terminalde(['--yenile'], girdi));
  });

  it('onay sözcüğü yazılınca bugünkü gibi yeniler; uyarı ilk komuttan önce', () => {
    const r = terminalde(['--yenile'], 'yenile\n\n');
    expect(metin(r)).toContain('elle');
    expect(r.status, metin(r)).toBe(0);
    const k = komutlar();
    expect(k[0]).toBe('npx -y vercel@50 whoami --scope okans-projects-fcf7250e');
    for (const ad of [`${ENV_ONEKI}SYNC_SECRET`, `${ESKI_ENV_ONEKI}SYNC_SECRET`, `${ENV_ONEKI}CLOUD_SECRET`, `${ESKI_ENV_ONEKI}CLOUD_SECRET`, `${ENV_ONEKI}UZAKTAN_PAROLA`]) {
      const rm = k.findIndex((x) => x.includes(` env rm ${ad} `));
      expect(rm, ad).toBeGreaterThan(0);
      expect(k.findIndex((x, i) => i > rm && x.includes(` env add ${ad} `))).toBeGreaterThan(rm);
    }
    expect(readFileSync(join(dizin, 'ev/Downloads/asilpos-kasa-ayarlari.env'), 'utf8')).toContain('ASILPOS_CLOUD_SECRET=uydurma-deger-0123456789');
    // Değerler ekrana basılmaz
    expect(metin(r)).not.toContain('uydurma-deger');
  });

  it('--yenile yokken onay sorulmaz ve tanımlı değişkene dokunulmaz', () => {
    const r = borudan([]);
    expect(r.status, metin(r)).toBe(0);
    expect(metin(r)).not.toMatch(/çalışan kasalar/i);
    expect(komutlar().some((x) => / env (?:rm|add) /.test(x))).toBe(false);
    expect(komutlar()[0]).toContain('whoami');
  });
});
