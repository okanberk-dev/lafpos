import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { UYGULAMA_ZIP_ONEKI } from '@shared/eski-adlar';
import { parseInstalled } from '../server/lib/surum';
import { surumEtiketi } from '../src/lib/text';

/**
 * Sürüm numarası (SÜR1): package.json'daki "version" yalnız görünür ve etikettir; güncelleme kararı derleme
 * numarasına (`build`, HEAD commit'inin zamanı) bakar. Bu dosya o ayrımı kanıtlar: sürüm adı değişse de ya da geriye
 * gitse de güncelleme, kurulum, hedef ve "kuruldu" kararı aynı kalır. Ayrıca sürüm etiketi ve CI'ın sürüm uyarısı.
 */
/* eslint-disable @typescript-eslint/no-explicit-any */
type Mod = Record<string, any>;
const root = new URL('../', import.meta.url);
const load = (f: string) => import(/* @vite-ignore */ new URL(f, root).href) as Promise<Mod>;
const BUILD_OLD = 1_795_000_000;
const BUILD_NEW = 1_795_100_000;
const SHA0 = 'a'.repeat(64);
const manifest = (version: string, build: number) => ({
  v: 1,
  build,
  version,
  commit: 'abc',
  app: { file: `${UYGULAMA_ZIP_ONEKI}${build}.zip`, sha256: SHA0, size: 1000 },
  node: { version: '24.22.3', abi: '137', sha256: SHA0 },
  sqlite: { version: '12.11.1', sha256: SHA0 },
});
const kurulu = (build: number) => ({ version: '', build, sqlite: '12.11.1', nodeAbi: '137' });
const pkg = JSON.parse(readFileSync(new URL('package.json', root), 'utf8')) as { version: string };
const sayilar = (v: string) => v.split('.').map(Number) as [number, number, number];

describe('package.json sürümü', () => {
  it('x.y.z biçiminde, 0.4.0 ya da sonrası; kurucunun ve kasanın kabul ettiği biçim', () => {
    expect(pkg.version).toMatch(/^\d{1,5}\.\d{1,5}\.\d{1,5}$/); // derle.mjs, guncelle.mjs SEMVER_RE, kurulum-yenile displayVersion
    expect(pkg.version).toMatch(/^[\w.+-]{1,40}$/); // kasanın panele söylediği sürüm (acilis-kasa.ts SURUM_RE)
    const [a, b] = sayilar(pkg.version);
    expect(a > 0 || b >= 4).toBe(true);
  });

  it('package-lock.json aynı sürümü taşır (npm ci ile uyumlu)', () => {
    const lock = JSON.parse(readFileSync(new URL('package-lock.json', root), 'utf8')) as { version: string; packages: { '': { version: string } } };
    expect(lock.version).toBe(pkg.version);
    expect(lock.packages[''].version).toBe(pkg.version);
  });

  it('CHANGELOG.md güncel sürümün başlığıyla başlar ve Türkçe sürüm notları taşır', () => {
    const log = readFileSync(new URL('CHANGELOG.md', root), 'utf8');
    expect(log).toMatch(/^# Sürüm notları/);
    const baslik = log.split('\n').find((l) => l.startsWith(`## ${pkg.version} (`));
    expect(baslik).toMatch(/^## \d+\.\d+\.\d+ \(\d{1,2} [A-ZÇĞİÖŞÜa-zçğıöşü]+ 20\d\d\)$/);
    expect(log).not.toMatch(/lafmaliyet|ladmin/i); // kullanıcıya görünen metin: "Asil yönetim paneli"
  });
});

describe('güncelleme kararı sürüm adına bakmaz, yalnız derlemeye', () => {
  it('kasa (guncelle.mjs): sürüm adı ne olursa olsun yeni derleme kurulur, aynı ya da eski derleme kurulmaz', async () => {
    const { planUpdate, parseManifest } = await load('scripts/kasa/windows/kurulum/guncelle.mjs');
    const url = 'https://a.test/guncelleme/surum.json';
    const nv = { nodeVersion: '24.22.3' };
    // 0.3.0 → 0.4.0: yeni derleme kurulur
    expect(planUpdate({ installed: kurulu(BUILD_OLD), ...nv, manifest: parseManifest(manifest('0.4.0', BUILD_NEW), url) })).toMatchObject({ build: BUILD_NEW, version: '0.4.0' });
    // Aynı sürüm adı, yeni derleme: yine kurulur (sürüm adı derlemeler arasında değişmez)
    expect(planUpdate({ installed: kurulu(BUILD_OLD), ...nv, manifest: parseManifest(manifest('0.3.0', BUILD_NEW), url) })).toMatchObject({ build: BUILD_NEW });
    // Sürüm adı DAHA KÜÇÜK ama derleme yeni: yine kurulur (geri düşmüş sayılmaz)
    expect(planUpdate({ installed: kurulu(BUILD_OLD), ...nv, manifest: parseManifest(manifest('0.1.0', BUILD_NEW), url) })).toMatchObject({ build: BUILD_NEW });
    // Aynı derleme, sürüm adı daha büyük: "aynı sürüm" sayılır, yeniden kurulmaz
    expect(planUpdate({ installed: kurulu(BUILD_NEW), ...nv, manifest: parseManifest(manifest('9.9.9', BUILD_NEW), url) })).toBeNull();
    // Daha eski derleme, sürüm adı daha büyük: inmez
    expect(planUpdate({ installed: kurulu(BUILD_NEW), ...nv, manifest: parseManifest(manifest('9.9.9', BUILD_OLD), url) })).toBeNull();
    // Kurulu sürüm adı kararı etkilemez (readInstalled sürümü okur ama planUpdate yalnız `build` kullanır)
    expect(planUpdate({ installed: { ...kurulu(BUILD_OLD), version: '0.4.0' }, ...nv, manifest: parseManifest(manifest('0.4.0', BUILD_NEW), url) })).toMatchObject({ build: BUILD_NEW });
    expect(planUpdate({ installed: { ...kurulu(BUILD_NEW), version: '0.1.0' }, ...nv, manifest: parseManifest(manifest('0.4.0', BUILD_NEW), url) })).toBeNull();
  });

  it('Merkez sınırı derlemeyle verilir; sürüm adı yoktur', async () => {
    const { merkezCap } = await load('scripts/kasa/windows/kurulum/guncelle.mjs');
    expect(merkezCap({ server: { merkez: { enabled: true, hedef: BUILD_NEW } }, last: null, installedBuild: BUILD_OLD }).cap).toBe(BUILD_NEW);
    expect(merkezCap({ server: { merkez: { enabled: true, hedef: BUILD_OLD } }, last: null, installedBuild: BUILD_NEW }).cap).toBe(BUILD_NEW);
  });

  it('Merkez (api/_merkez.ts): "gönderilsin mi", hedef ve "kuruldu" derlemeye bakar; sürüm adı etiketten ibaret', async () => {
    const { updateAskFor, targetFor, deliveryStatus } = await import('../api/_merkez');
    const release = (version: string) => ({ v: 1 as const, version, build: BUILD_NEW, date: '2026-12-01T10:00:00.000Z', not: null });
    for (const [kurulu0, kanal] of [['0.3.0', '0.4.0'], ['0.4.0', '0.3.0'], ['0.4.0', '0.4.0']] as const) {
      // Kurulu derleme kanalınkine yetişmedi: sürüm adları ne olursa olsun istenir
      expect(updateAskFor({ build: BUILD_OLD }, release(kanal)), `${kurulu0} → ${kanal}`).toBe('istendi');
      // Derleme yetişti: sürüm adı farklı olsa da güncel
      expect(updateAskFor({ build: BUILD_NEW }, release(kanal))).toBe('guncel');
    }
    expect(targetFor({ mod: 'otomatik', hedef: null, build: BUILD_OLD }, release('0.4.0'))).toBe(BUILD_NEW);
    const base = { hedef: BUILD_NEW, gonderildi: Date.now(), build: BUILD_NEW, guncelleme: null };
    // "Kuruldu": derleme hedefe vardı; sürüm adı yalnız etikete girer ("· sürüm 0.4.0")
    expect(deliveryStatus({ ...base, surum: '0.3.0' })!.etiket).toBe('Kuruldu · sürüm 0.3.0');
    expect(deliveryStatus({ ...base, surum: '0.4.0' })!.etiket).toBe('Kuruldu · sürüm 0.4.0');
    expect(deliveryStatus({ ...base, surum: '0.4.0', build: BUILD_OLD })!.ton).not.toBe('success');
  });

  it('kurulum dosyası (NSIS) sürüm geri düşmesini derlemeye bakarak engeller, sürüm adına değil', () => {
    const nsi = readFileSync(new URL('scripts/kasa/windows/kurulum/asilpos.nsi', root), 'utf8');
    expect(nsi).toContain('[long]$$p.build -gt ${BUILD}');
    expect(nsi).not.toMatch(/\$\$p\.version\s*-(gt|lt|ge|le)/i);
  });
});

describe('sürüm kasada görünür', () => {
  it('kurulu sürüm package.json\'dan okunur: sürüm, derleme ve kısa commit; beklenmeyen değer düşer', () => {
    const full = 'f'.repeat(40);
    expect(parseInstalled({ version: '0.4.0', build: BUILD_NEW, commit: '2AE0A9E1234567890123456789012345678901234'.slice(0, 40) })).toEqual({ version: '0.4.0', build: BUILD_NEW, commit: '2ae0a9e' });
    expect(parseInstalled({ version: '0.4.0', build: BUILD_NEW, commit: full }).commit).toBe('fffffff');
    // git ile çalışan sunucuda yalnız sürüm vardır
    expect(parseInstalled({ version: '0.4.0' })).toEqual({ version: '0.4.0', build: null, commit: null });
    for (const commit of ['', 'abc', 'xyz1234', 123, null, '2ae0a9e; rm -rf']) expect(parseInstalled({ version: '0.4.0', commit }).commit, String(commit)).toBeNull();
    expect(parseInstalled(null)).toEqual({ version: '', build: null, commit: null });
  });

  it('etiket: "AsilPOS 0.4.0 (2ae0a9e)"; commit yoksa yalnız sürüm; sürüm yoksa bilinmiyor', () => {
    expect(surumEtiketi('0.4.0', '2ae0a9e')).toBe('AsilPOS 0.4.0 (2ae0a9e)');
    expect(surumEtiketi('0.4.0', null)).toBe('AsilPOS 0.4.0');
    expect(surumEtiketi('0.4.0')).toBe('AsilPOS 0.4.0');
    expect(surumEtiketi('', '2ae0a9e')).toBe('Sürüm bilinmiyor');
    expect(surumEtiketi(null)).toBe('Sürüm bilinmiyor');
  });

  it('Yönetim › Sürüm ve güncelleme kartı kurulu sürümü bu etiketle yazar', () => {
    const kart = readFileSync(new URL('src/components/admin/UpdateCard.tsx', root), 'utf8');
    expect(kart).toContain('surumEtiketi(d.installed.version, d.installed.commit, dil)');
  });

  it('Merkez nabzı sürümü eskisi gibi gönderir; yeni alan ve yeni Upstash komutu yok (commit nabza girmez)', () => {
    const merkez = readFileSync(new URL('server/sync/merkez.ts', root), 'utf8');
    expect(merkez).toContain('surum: inst.version,');
    expect(merkez).toContain('build: inst.build,');
    expect(merkez).not.toMatch(/commit: inst\.commit/);
  });
});

describe('CI sürüm uyarısı (scripts/ci/surum-uyarisi.mjs)', () => {
  it('sürüm sayısal karşılaştırılır; anlaşılmayan sürüm büyük sayılmaz', async () => {
    const { surumBuyuk, surumAyir } = await load('scripts/ci/surum-uyarisi.mjs');
    expect(surumAyir('0.4.0')).toEqual([0, 4, 0]);
    expect(surumAyir('0.4')).toBeNull();
    expect(surumAyir('v0.4.0')).toBeNull();
    expect(surumBuyuk('0.4.0', '0.3.0')).toBe(true);
    expect(surumBuyuk('0.10.0', '0.9.9')).toBe(true); // metin sırasıyla 0.10 < 0.9 olurdu
    expect(surumBuyuk('0.4.1', '0.4.0')).toBe(true);
    expect(surumBuyuk('0.4.0', '0.4.0')).toBe(false);
    expect(surumBuyuk('0.3.9', '0.4.0')).toBe(false);
    expect(surumBuyuk('bozuk', '0.4.0')).toBe(false);
  });

  it('kullanıcıya dönük dosya değişip sürüm artmadıysa uyarır; artmışsa ya da yalnız belge/test/betik değiştiyse susar', async () => {
    const { surumKarari } = await load('scripts/ci/surum-uyarisi.mjs');
    const kod = ['src/pages/MerkezPage.tsx', 'docs/KALANLAR.md'];
    const artmadi = surumKarari({ dosyalar: kod, ana: '0.4.0', dal: '0.4.0' });
    expect(artmadi).toHaveLength(1);
    expect(artmadi[0]).toContain('src/pages/MerkezPage.tsx');
    expect(artmadi[0]).toContain('0.4.0');
    expect(surumKarari({ dosyalar: kod, ana: '0.4.0', dal: '0.3.9' })).toHaveLength(1); // ana dal ilerlemiş
    expect(surumKarari({ dosyalar: kod, ana: '0.4.0', dal: '0.4.1' })).toEqual([]);
    expect(surumKarari({ dosyalar: ['server/app.ts'], ana: '0.4.0', dal: '0.5.0' })).toEqual([]);
    for (const dir of ['src/a.ts', 'server/a.ts', 'shared/a.ts', 'api/a.ts']) expect(surumKarari({ dosyalar: [dir], ana: '1.0.0', dal: '1.0.0' }), dir).toHaveLength(1);
    for (const f of ['docs/a.md', 'tests/a.test.ts', 'scripts/a.mjs', '.github/workflows/ci.yml', 'README.md', 'public/a.png', 'srcx/a.ts']) expect(surumKarari({ dosyalar: [f], ana: '1.0.0', dal: '1.0.0' }), f).toEqual([]);
    expect(surumKarari({ dosyalar: [], ana: '0.4.0', dal: '0.4.0' })).toEqual([]);
  });

  it('CHANGELOG.md değişmediyse ayrıca uyarır; sürüm okunamazsa uyarır', async () => {
    const { surumKarari } = await load('scripts/ci/surum-uyarisi.mjs');
    expect(surumKarari({ dosyalar: ['api/uzaktan.ts'], ana: '0.4.0', dal: '0.5.0', changelog: false })).toHaveLength(1);
    expect(surumKarari({ dosyalar: ['api/uzaktan.ts'], ana: '0.4.0', dal: '0.4.0', changelog: false })).toHaveLength(2);
    expect(surumKarari({ dosyalar: ['api/uzaktan.ts'], ana: '0.4.0', dal: 'bozuk' })[0]).toContain('okunamadı');
    // Kod değişmediyse CHANGELOG da aranmaz
    expect(surumKarari({ dosyalar: ['docs/a.md'], ana: '0.4.0', dal: '0.4.0', changelog: false })).toEqual([]);
  });

  it('betik gerçek git geçmişinde çalışır: uyarıyı GitHub biçiminde yazar ve her durumda 0 ile çıkar', () => {
    const run = (env: Record<string, string>) => execFileSync(process.execPath, [new URL('scripts/ci/surum-uyarisi.mjs', root).pathname], { cwd: new URL('./', root).pathname, env: { ...process.env, ...env }, encoding: 'utf8' });
    // Var olmayan ana dal: git okunamaz; yine de çıkış 0 ve bir uyarı satırı
    const out = run({ BASE_REF: 'yok-boyle-bir-dal', HEAD_SHA: 'HEAD' });
    expect(out).toContain('::warning title=Sürüm uyarısı::');
  });
});

describe('workflow ve kural', () => {
  it('CI işi yalnız PR\'da koşar, düşmez (continue-on-error) ve betiği çağırır; zorunlu işler değişmedi', () => {
    const ci = readFileSync(new URL('.github/workflows/ci.yml', root), 'utf8');
    const is = ci.slice(ci.indexOf('  surum-uyarisi:'));
    expect(is).toContain("name: sürüm uyarısı");
    expect(is).toContain("if: github.event_name == 'pull_request'");
    expect(is).toContain('continue-on-error: true');
    expect(is).toContain('fetch-depth: 0');
    expect(is).toContain('node scripts/ci/surum-uyarisi.mjs');
    expect(ci).toMatch(/^  denetim:$/m);
    expect(ci).toMatch(/^    name: iz denetimi$/m);
  });

  it('kurulum dosyasının sürümü package.json\'dan türer (tek kaynak)', () => {
    const win = readFileSync(new URL('.github/workflows/windows.yml', root), 'utf8');
    expect(win).toContain('(Get-Content package.json -Raw | ConvertFrom-Json).version.Split(\'.\')');
    const derle = readFileSync(new URL('scripts/kasa/windows/kurulum/derle.mjs', root), 'utf8');
    expect(derle).toContain("process.env.ASILPOS_SURUM || pkg.version");
  });

  it('AGENTS.md sürüm kuralını yazar: özellik ikinci hane, düzeltme üçüncü hane, CHANGELOG satırı', () => {
    const agents = readFileSync(new URL('AGENTS.md', root), 'utf8');
    expect(agents).toMatch(/Sürüm ve sürüm notları/);
    expect(agents).toMatch(/özellik.*ikinci hane/i);
    expect(agents).toMatch(/düzeltme.*üçüncü hane/i);
    expect(agents).toContain('CHANGELOG.md');
  });
});
