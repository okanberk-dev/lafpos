import { createHash } from 'node:crypto';
import { EventEmitter } from 'node:events';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { KURULUM_KLASORU, UYGULAMA_ZIP_ONEKI, VERITABANI_DOSYASI, YEDEK_DOSYA_ONEKI } from '@shared/eski-adlar';
import { type DonusKasasi, donusDenetimleri, donusEngeli, gocEngeli, type GocKaydi, type SurumKaydi, surumListesiOku, uzaktanSurumBilgisi } from '@shared/surum-donusu';

/**
 * Önceki sürüme bilinçli dönüş (GERİ1): denetimlerin her dalı (shared/surum-donusu.ts), kanalın sürüm listesi
 * (surum-gecmisi.mjs: göçlerin ileri uyumu, sürüm notları, önceki derlemelerin canlı kanaldan alınması) ve güncelleyicinin
 * dönüşü ve sabitlemesi (guncelle.mjs). MO-51a'nın kazara inme engeli bozulmadı (son bölüm). Kasa ve Merkez uçtan uca:
 * tests/geri-donus-kasa.test.ts
 */
/* eslint-disable @typescript-eslint/no-explicit-any */
type Mod = Record<string, any>;
const root = new URL('../', import.meta.url);
const load = (f: string) => import(/* @vite-ignore */ new URL(`scripts/kasa/windows/kurulum/${f}`, root).href) as Promise<Mod>;
const sha = (b: Buffer) => createHash('sha256').update(b).digest('hex');

const G1 = 1_793_000_000_000;
const G2 = 1_794_000_000_000;
const G3 = 1_795_000_000_000;
const gocler: GocKaydi[] = [
  { when: G1, ad: '0001_bir', ileriUyumlu: true, neden: null },
  { when: G2, ad: '0002_iki', ileriUyumlu: true, neden: null },
  { when: G3, ad: '0003_uc', ileriUyumlu: false, neden: 'silme' },
];
const hedef = (over: Partial<SurumKaydi> = {}): SurumKaydi => ({
  build: 1_796_000_000,
  surum: '0.4.1',
  tarih: '2026-12-01T11:02:49.000Z',
  not: 'Panel kipindeki kasa eski sürüme inmez',
  ozet: [],
  goc: { son: G2, ad: '0002_iki' },
  menuKipleri: ['site', 'karma', 'panel'],
  menuKipSeviyesi: 1,
  sabitleme: false,
  ...over,
});
const kasa = (over: Partial<DonusKasasi> = {}): DonusKasasi => ({ build: 1_796_200_000, gunAcik: false, gocSon: G2, gerekenKipler: [], menuKipSeviyesi: 1, merkez: true, ...over });
const engel = (h: SurumKaydi, k: DonusKasasi, g = gocler) => donusEngeli(donusDenetimleri(h, k, g));
const kod = (h: SurumKaydi, k: DonusKasasi, g = gocler) => donusDenetimleri(h, k, g).find((d) => !d.tamam)?.kod ?? null;

describe('dönüşün denetimleri (shared/surum-donusu.ts)', () => {
  it('hepsi geçince dönülebilir; satırlar sırasıyla', () => {
    const d = donusDenetimleri(hedef(), kasa(), gocler);
    expect(d.map((x) => x.kod)).toEqual(['surum', 'gun', 'goc', 'kip', 'profil', 'sabitleme']);
    expect(d.every((x) => x.tamam)).toBe(true);
    expect(donusEngeli(d)).toBeNull();
  });

  it('yalnız şube anahtarı olan kasa onu tek başına bilmeyen sürüme (0.88.0 öncesi) dönmez: Uzaktan ve bulut yedeği sessizce kapanırdı', () => {
    const k = kasa({ yalnizSubeAnahtari: true });
    for (const surum of ['0.4.1', '0.9.9', '0.87.0', '0.87.12']) {
      expect([surum, kod(hedef({ surum }), k)]).toEqual([surum, 'anahtar']);
      expect(engel(hedef({ surum }), k)).toMatch(/yalnız şube anahtarıyla.*bağlanamaz/);
    }
    for (const surum of ['0.88.0', '0.88.1', '0.100.0', '1.0.0']) expect([surum, kod(hedef({ surum }), k)]).toEqual([surum, null]);
    // Kafe (ortak anahtarı var): satır hiç yok, liste eskisi gibi
    for (const y of [undefined, false]) expect(donusDenetimleri(hedef(), kasa({ yalnizSubeAnahtari: y }), gocler).map((x) => x.kod)).not.toContain('anahtar');
  });

  it('kurulu, daha yeni ya da derlemesi bilinmeyen sürüme dönülmez', () => {
    expect(kod(hedef({ build: 1_796_200_000 }), kasa())).toBe('surum');
    expect(engel(hedef({ build: 1_796_200_000 }), kasa())).toBe('Bu sürüm zaten kurulu');
    expect(engel(hedef({ build: 1_796_300_000 }), kasa())).toMatch(/kurulu sürümden yeni/);
    expect(engel(hedef(), kasa({ build: null }))).toMatch(/derleme numarası bilinmiyor/);
  });

  it('gün açıkken (ya da bilinmiyorken) dönülmez', () => {
    expect(kod(hedef(), kasa({ gunAcik: true }))).toBe('gun');
    expect(engel(hedef(), kasa({ gunAcik: true }))).toBe('Kasada gün açık: dönüş gün sonundan sonra yapılır');
    expect(engel(hedef(), kasa({ gunAcik: null }))).toMatch(/bilinmiyor/);
  });

  it('veritabanı: aradaki göçler ileri uyumluysa izin, geri alınamaz göç varsa nedeniyle ret; bilinmeyen düzey ret', () => {
    // Hedef G1'i biliyor, veritabanı G2'de: G2 ileri uyumlu
    expect(kod(hedef({ goc: { son: G1, ad: '0001_bir' } }), kasa())).toBeNull();
    // Veritabanı G3'te: G3 sütun siliyor
    expect(kod(hedef(), kasa({ gocSon: G3 }))).toBe('goc');
    expect(engel(hedef(), kasa({ gocSon: G3 }))).toBe('Veritabanında bu sürümün geri alamayacağı değişiklik var (0003_uc: silme)');
    expect(gocEngeli({ son: G1, ad: '' }, G3, gocler)).toMatch(/0003_uc: silme\)$/);
    // Veritabanı hedefin düzeyinde ya da gerisinde: sorun yok
    expect(gocEngeli({ son: G3, ad: '' }, G2, gocler)).toBeNull();
    // Veritabanının son göçü listede yok (daha yeni bir sürümden kalmış): denetlenemez, ret
    expect(gocEngeli({ son: G1, ad: '' }, G3 + 1, gocler)).toMatch(/listesinde yok/);
    // Hedefin ya da kasanın düzeyi bilinmiyor
    expect(kod(hedef({ goc: null }), kasa())).toBe('goc');
    expect(kod(hedef(), kasa({ gocSon: null }))).toBe('goc');
  });

  it("menü kipi: kasa menüyü panelden alıyorsa o kipi bilmeyen sürüme dönülmez (kip kendiliğinden 'site'ye alınmaz)", () => {
    const panel = kasa({ gerekenKipler: ['panel'], menuKipSeviyesi: 1 });
    expect(kod(hedef({ menuKipleri: null, menuKipSeviyesi: 0 }), panel)).toBe('kip');
    expect(engel(hedef({ menuKipleri: ['site', 'karma'] }), panel)).toMatch(/Menüyü yine siteden al/);
    // Kip seviyesi kasadakinden düşük (kipi değiştiren PR geri alınmış)
    expect(kod(hedef({ menuKipSeviyesi: 0 }), panel)).toBe('kip');
    // Kip site iken her sürüm
    expect(kod(hedef({ menuKipleri: null, menuKipSeviyesi: 0 }), kasa())).toBeNull();
  });

  it('sabitleme: hedef bilmiyorsa Merkez tutar; Merkez yoksa ret', () => {
    expect(kod(hedef({ sabitleme: false }), kasa({ merkez: false }))).toBe('sabitleme');
    expect(kod(hedef({ sabitleme: true }), kasa({ merkez: false }))).toBeNull();
    expect(kod(hedef({ sabitleme: false }), kasa({ merkez: true }))).toBeNull();
  });

  it('kanalın listesi: bozuk kayıt düşer, en yeni üstte, en çok 10; göçler okunur', () => {
    const m = (build: number, version = '0.4.1') => ({ v: 1, build, version, date: new Date(build * 1000).toISOString(), app: { file: `${UYGULAMA_ZIP_ONEKI}${build}.zip` }, menuKipleri: ['site'], menuKipSeviyesi: 1, goc: { son: G1, ad: 'x' }, sabitleme: 1 });
    const l = surumListesiOku({ v: 1, surumler: [m(1_796_000_001), { build: 'x' }, m(1_796_000_005), m(1_796_000_001), m(1_796_000_002, '1.2')], gocler: [...gocler, { when: 'x' }] })!;
    expect(l.surumler.map((s) => s.build)).toEqual([1_796_000_005, 1_796_000_001]);
    expect(l.surumler[0]).toMatchObject({ surum: '0.4.1', sabitleme: true, goc: { son: G1 }, menuKipleri: ['site'] });
    expect(l.gocler).toHaveLength(3);
    expect(surumListesiOku({ v: 2, surumler: [] })).toBeNull();
    const cok = surumListesiOku({ v: 1, surumler: Array.from({ length: 15 }, (_, i) => m(1_796_000_000 + i)) })!;
    expect(cok.surumler).toHaveLength(10);
  });

  it('Uzaktan kartı: sabitleme kaldırılmışsa yok; kasa sabitlenen derlemedeyse "dönüldü"; liste okunamazsa neden', () => {
    const liste = { surumler: [hedef()], gocler };
    const kayit = { build: 1_796_200_000, gunAcik: false, gocSon: G2, sabit: { build: 1_796_000_000, surum: '0.4.1', at: 5, kim: 'Uzaktan (a@b.co)', neden: 'fiş', donus: true } };
    const b = uzaktanSurumBilgisi(liste, kayit);
    expect(b).toMatchObject({ sabit: { build: 1_796_000_000 }, donuldu: false, hata: null });
    expect(b.surumler[0]).toMatchObject({ engel: null, kurulu: false });
    expect(uzaktanSurumBilgisi(liste, { ...kayit, build: 1_796_000_000 }).donuldu).toBe(true);
    expect(uzaktanSurumBilgisi(liste, { ...kayit, sabitKaldirildi: 5 }).sabit).toBeNull();
    expect(uzaktanSurumBilgisi(liste, { ...kayit, gunAcik: true }).surumler[0]!.engel).toMatch(/gün açık/);
    expect(uzaktanSurumBilgisi(null, kayit)).toMatchObject({ hata: expect.stringMatching(/okunamadı/), surumler: [] });
  });
});

describe('kanalın sürüm listesi (surum-gecmisi.mjs)', () => {
  it('göçlerin ileri uyumu: yalnız ekleme uyumlu; silme, ad değiştirme, veri, yeniden kurma ve zorunlu sütun değil', async () => {
    const { gocUyumu } = await load('surum-gecmisi.mjs');
    const ok = (sql: string) => gocUyumu(sql).ileriUyumlu;
    expect(ok('CREATE TABLE `x` (`id` text PRIMARY KEY NOT NULL);--> statement-breakpoint\nCREATE INDEX `x_i` ON `x` (`id`);')).toBe(true);
    expect(ok('ALTER TABLE `orders` ADD `ext` text;')).toBe(true);
    expect(ok('ALTER TABLE `orders` ADD `n` integer DEFAULT 0 NOT NULL;')).toBe(true);
    // Yeni boş sütunu içeren benzersiz dizin: eski sürüm sütunu yazmaz (NULL'lar çakışmaz)
    expect(ok('ALTER TABLE `tables` ADD `qr_code` text;--> statement-breakpoint\nCREATE UNIQUE INDEX `q` ON `tables` (`qr_code`);')).toBe(true);
    expect(gocUyumu('ALTER TABLE `orders` ADD `n` integer NOT NULL;')).toEqual({ ileriUyumlu: false, neden: 'zorunlu yeni sütun (orders.n)' });
    expect(gocUyumu('CREATE UNIQUE INDEX `u` ON `users` (`name`);')).toEqual({ ileriUyumlu: false, neden: 'var olan tabloya benzersizlik kuralı (users)' });
    expect(gocUyumu('DROP TABLE `x`;').neden).toBe('silme');
    expect(gocUyumu('ALTER TABLE `x` DROP COLUMN `y`;').ileriUyumlu).toBe(false);
    expect(gocUyumu('ALTER TABLE `x` RENAME COLUMN `a` TO `b`;').neden).toBe('ad değiştirme');
    expect(gocUyumu('UPDATE `x` SET a = 1;').neden).toBe('veri değiştirme');
    expect(gocUyumu('PRAGMA foreign_keys=OFF;--> statement-breakpoint\nCREATE TABLE `__new_x` (`a` text);').neden).toBe('tablonun yeniden kurulması');
  });

  it("depodaki göçlerin hepsi listede; bugünküler ileri uyumlu (yeni göç yazan bunu bilerek değiştirir)", async () => {
    const { goclerOf, gocDuzeyiOf } = await load('surum-gecmisi.mjs');
    const dir = new URL('drizzle', root).pathname;
    const list = goclerOf(dir);
    const journal = JSON.parse(readFileSync(join(dir, 'meta/_journal.json'), 'utf8')).entries as { when: number; tag: string }[];
    expect(list.map((g: GocKaydi) => g.ad)).toEqual(journal.map((e) => e.tag));
    expect(list.filter((g: GocKaydi) => !g.ileriUyumlu)).toEqual([]);
    expect(gocDuzeyiOf(dir)).toEqual({ son: journal.at(-1)!.when, ad: journal.at(-1)!.tag });
  });

  it('sürüm notları: sürümün maddeleri, satır kırılımları birleşik', async () => {
    const { changelogOzeti } = await load('surum-gecmisi.mjs');
    const md = '# Sürüm notları\n\n## 0.5.0 (2 Aralık 2026)\n\n- Bir\n  devamı\n- **İki**\n\n## 0.4.1 (1 Aralık 2026)\n\n- Eski\n';
    expect(changelogOzeti(md, '0.5.0')).toEqual(['Bir devamı', 'İki']);
    expect(changelogOzeti(md, '0.4.1')).toEqual(['Eski']);
    expect(changelogOzeti(md, '9.9.9')).toEqual([]);
  });

  it('liste: bu derleme üstte, öncekiler yeniden eskiye, tekrar ve bu derlemeden yeni olan düşer, en çok 10', async () => {
    const { listeBirlestir, gecmisKaynagi, CANLI_KANAL } = await load('surum-gecmisi.mjs');
    const m = (build: number) => ({ v: 1, build, version: '0.4.1', app: { file: `${UYGULAMA_ZIP_ONEKI}${build}.zip`, sha256: 'a'.repeat(64), size: 1 } });
    const out = listeBirlestir(m(100_000_000_50), [m(100_000_000_10), m(100_000_000_30), m(100_000_000_30), m(100_000_000_60), { bozuk: true }]);
    expect(out.map((x: { build: number }) => x.build)).toEqual([100_000_000_50, 100_000_000_30, 100_000_000_10]);
    expect(listeBirlestir(m(100_000_001_00), Array.from({ length: 15 }, (_, i) => m(100_000_000_00 + i)))).toHaveLength(10);
    // Canlı kanal yalnız üretim derlemesinde (ya da açıkça verilince); Windows CI ve yerel derleme yalnız kendini listeler
    expect(gecmisKaynagi({ VERCEL_ENV: 'production' })).toBe(CANLI_KANAL);
    expect(gecmisKaynagi({ VERCEL_ENV: 'preview' })).toBeNull();
    expect(gecmisKaynagi({})).toBeNull();
    expect(gecmisKaynagi({ ASILPOS_KANAL_GECMIS: 'https://x.test/k' })).toBe('https://x.test/k/');
    expect(gecmisKaynagi({ VERCEL_ENV: 'production', ASILPOS_KANAL_GECMIS: '0' })).toBeNull();
  });

  it('önceki derlemeler canlı kanaldan: yük özetiyle doğrulanır, tutmayan listeye girmez; eski derlemenin göç düzeyi yükünden', async () => {
    const { oncekiSurumler } = await load('surum-gecmisi.mjs');
    const { zipFiles } = await load('arsiv.mjs');
    const zip = zipFiles([{ name: 'drizzle/meta/_journal.json', data: Buffer.from(JSON.stringify({ entries: [{ when: G1, tag: '0001_bir' }, { when: G2, tag: '0002_iki' }] })) }]);
    const m = (build: number, z = zip) => ({ v: 1, build, version: '0.4.1', date: 'x', app: { file: `${UYGULAMA_ZIP_ONEKI}${build}.zip`, sha256: sha(z), size: z.length } });
    const base = 'https://kanal.test/guncelleme/';
    // Bu işten önceki kanal: liste yok, yalnız surum.json
    let liste: unknown = null;
    const fetchImpl = async (url: string) => {
      if (url === `${base}surumler.json`) return liste ? Response.json(liste) : new Response('yok', { status: 404 });
      if (url === `${base}surum.json`) return Response.json(m(1_796_000_000));
      if (url.endsWith('1796000000.zip') || url.endsWith('1795000000.zip')) return new Response(new Uint8Array(zip));
      if (url.endsWith('1794000000.zip')) return new Response(new Uint8Array(Buffer.from('bozuk')));
      return new Response('yok', { status: 404 });
    };
    const r1 = await oncekiSurumler({ base, currentBuild: 1_796_100_000, fetchImpl });
    expect(r1.kayitlar.map((k: { build: number }) => k.build)).toEqual([1_796_000_000]);
    expect(r1.kayitlar[0].goc).toEqual({ son: G2, ad: '0002_iki' });
    expect([...r1.yukler.keys()]).toEqual([`${UYGULAMA_ZIP_ONEKI}1796000000.zip`]);
    liste = { v: 1, surumler: [m(1_796_000_000), m(1_795_000_000), m(1_794_000_000), m(1_797_000_000)] };
    const r2 = await oncekiSurumler({ base, currentBuild: 1_796_100_000, fetchImpl });
    expect(r2.kayitlar.map((k: { build: number }) => k.build)).toEqual([1_796_000_000, 1_795_000_000]);
    expect(r2.uyarilar.join(' ')).toMatch(/1794000000.*özeti ya da boyu tutmadı/);
    // Canlı kanal hiç okunamazsa boş (kanal yine yayımlanır)
    const r3 = await oncekiSurumler({ base, currentBuild: 1, fetchImpl: async () => new Response('yok', { status: 500 }) });
    expect(r3.kayitlar).toEqual([]);
  });

  it('kanalın manifesti göç düzeyini ve sabitlemeyi söyler; liste dosyası Vercel’de her derlemede yeniden okunur', async () => {
    const { manifestFor } = await load('kanal.mjs');
    const m = manifestFor({ build: 1_796_000_000, commit: 'abc', version: '0.5.0', zip: Buffer.from('z'), sqlite: '12.11.1', goc: { son: G2, ad: '0002_iki' } });
    expect(m).toMatchObject({ goc: { son: G2, ad: '0002_iki' }, sabitleme: 1 });
    const vercel = JSON.parse(readFileSync(new URL('vercel.json', root), 'utf8'));
    expect(vercel.headers.find((h: { source: string }) => h.source === '/guncelleme/surumler.json')?.headers[0]).toEqual({ key: 'cache-control', value: 'public, max-age=0, must-revalidate' });
  });
});

// ─── Güncelleyici: dönüş ve sabitleme ────────────────────────────────────────

const KURULU = 1_796_200_000;
const HEDEF = 1_796_100_000;
const YENI = 1_796_300_000;
/** Kurulu ile kanalın son sürümü arasında bir derleme ("Bu sürümde kalsın" ile seçilen) */
const ARA = 1_796_250_000;
const SHA0 = 'a'.repeat(64);
const dirs: string[] = [];
afterEach(() => {
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
});

function manifest(build: number, zip: Buffer, over: Record<string, any> = {}) {
  return {
    v: 1,
    build,
    version: build === HEDEF ? '0.4.1' : build === ARA ? '0.5.5' : '0.5.0',
    commit: 'abc',
    app: { file: `${UYGULAMA_ZIP_ONEKI}${build}.zip`, sha256: sha(zip), size: zip.length },
    node: { version: '24.22.3', abi: '137', sha256: SHA0 },
    sqlite: { version: '12.11.1', sha256: SHA0 },
    ...over,
  };
}

async function setup(opts: { dayOpen?: boolean; healthy?: boolean; listeYok?: boolean; menuKipi?: string; hedefKipleri?: string[] | null; kanal?: number; araKipleri?: string[] | null; profil?: number; hedefProfil?: number; zipIndirilince?: (home: string) => void } = {}) {
  const { zipFiles } = await load('arsiv.mjs');
  const { createUpdater } = await load('guncelle.mjs');
  const base = mkdtempSync(join(tmpdir(), `${YEDEK_DOSYA_ONEKI}donus-`));
  dirs.push(base);
  const installDir = join(base, 'Program Files', KURULUM_KLASORU);
  const home = join(base, 'ProgramData', KURULUM_KLASORU);
  const app = join(installDir, 'app');
  const pkg = (build: number) => JSON.stringify({ name: 'asilpos', version: '0.5.0', build, node: '24.22.3', nodeAbi: '137', sqlite: '12.11.1' });
  mkdirSync(join(app, 'server'), { recursive: true });
  mkdirSync(join(app, 'node_modules/better-sqlite3/build/Release'), { recursive: true });
  writeFileSync(join(app, 'package.json'), pkg(KURULU));
  writeFileSync(join(app, 'bekci.mjs'), '// kurulu');
  writeFileSync(join(app, 'server/index.mjs'), '// kurulu');
  writeFileSync(join(app, 'node_modules/better-sqlite3/build/Release/better_sqlite3.node'), 'ikili');
  mkdirSync(join(home, 'guncelleme'), { recursive: true });
  writeFileSync(join(home, VERITABANI_DOSYASI), 'veritabanı');
  if (opts.menuKipi) writeFileSync(join(home, 'guncelleme/menu-kipi.json'), JSON.stringify({ kip: opts.menuKipi, bekleyen: null, seviye: 1 }));
  // Şube profili varsayılan olmayan kasa (KP-4): sunucunun yazdığı profil seviyesi
  if (opts.profil !== undefined) writeFileSync(join(home, 'guncelleme/profil.json'), JSON.stringify({ seviye: opts.profil }));
  const zipOf = (build: number) => zipFiles([
    { name: 'package.json', data: Buffer.from(pkg(build)) },
    { name: 'bekci.mjs', data: Buffer.from(`// ${build}`) },
    { name: 'server/index.mjs', data: Buffer.from(`// ${build}`) },
  ]);
  const zips = new Map([HEDEF, ARA, YENI].map((b) => [b, zipOf(b)]));
  const hedefKip = { ...(opts.hedefKipleri === null ? {} : { menuKipleri: opts.hedefKipleri ?? ['site', 'karma', 'panel'], menuKipSeviyesi: 1 }), ...(opts.hedefProfil !== undefined ? { profilSeviyesi: opts.hedefProfil } : {}) };
  const araKip = opts.araKipleri === null ? {} : { menuKipleri: opts.araKipleri ?? ['site', 'karma', 'panel'], menuKipSeviyesi: 1 };
  // Kanalın listesi: kurulu, önceki (HEDEF) ve kurulu ile kanalın sonu arasında bir derleme (ARA; "Bu sürümde kalsın")
  const liste = { v: 1, surumler: [manifest(ARA, zips.get(ARA)!, araKip), manifest(KURULU, Buffer.from('k'), { menuKipleri: ['site', 'karma', 'panel'], menuKipSeviyesi: 1 }), manifest(HEDEF, zips.get(HEDEF)!, hedefKip)] };
  const kanalBuild = opts.kanal ?? KURULU;
  const gun = { acik: opts.dayOpen ?? false };
  const requests: string[] = [];
  let trialRunning = false;
  const fetchImpl = async (url: string) => {
    requests.push(url);
    if (url.endsWith('/api/kasa/guncelleme-durumu')) return Response.json({ dayOpen: gun.acik, merkez: { enabled: false, hedef: null }, mesgul: false, eod: false });
    if (url.endsWith('/api/health')) {
      if (!trialRunning) throw new Error('ECONNREFUSED');
      return Response.json({ ok: true, build: opts.healthy === false ? KURULU : JSON.parse(readFileSync(join(app, 'package.json'), 'utf8')).build });
    }
    if (url === 'https://kanal.test/guncelleme/surum.json') return Response.json(manifest(kanalBuild, zips.get(kanalBuild) ?? Buffer.from('k')));
    if (url === 'https://kanal.test/guncelleme/surumler.json') return opts.listeYok ? new Response('yok', { status: 404 }) : Response.json(liste);
    const m = new RegExp(`${UYGULAMA_ZIP_ONEKI}(\\d+)\\.zip$`).exec(url);
    if (m && zips.has(Number(m[1]))) {
      opts.zipIndirilince?.(home);
      return new Response(new Uint8Array(zips.get(Number(m[1]))!));
    }
    return new Response('yok', { status: 404 });
  };
  const events: string[] = [];
  const exits: number[] = [];
  const spawnTrial = () => {
    const child: any = new EventEmitter();
    child.exitCode = null;
    child.signalCode = null;
    trialRunning = true;
    events.push('deneme');
    child.stdin = Object.assign(new EventEmitter(), {
      write: () => {
        trialRunning = false;
        child.exitCode = 0;
        setTimeout(() => child.emit('exit', 0), 10);
        return true;
      },
    });
    return child;
  };
  const updater = createUpdater({
    installDir,
    home,
    log: () => undefined,
    port: () => 4000,
    mode: () => 'otomatik',
    server: { stop: async () => void events.push('durdur'), start: () => void events.push('başlat') },
    exit: (code: number) => exits.push(code),
    manifestUrls: ['https://kanal.test/guncelleme/surum.json'],
    fetch: fetchImpl,
    timers: { setTimeout: () => 0, clearTimeout: () => undefined },
    platform: 'win32',
    nodeVersion: '24.22.3',
    execPath: process.execPath,
    healthTimeoutMs: 1500,
    verifyBinary: () => undefined,
    spawnTrial,
  });
  const sabitle = (build = HEDEF) => writeFileSync(join(home, 'guncelleme/sabit.json'), JSON.stringify({ build, surum: '0.4.1', at: 1_000, kim: 'Patron', neden: 'fiş', donus: true }));
  const status = () => JSON.parse(readFileSync(join(home, 'guncelleme/durum.json'), 'utf8'));
  const kurulu = () => JSON.parse(readFileSync(join(app, 'package.json'), 'utf8')).build;
  return { updater, installDir, home, app, events, exits, requests, status, kurulu, sabitle, gun, liste, sabitVar: () => existsSync(join(home, 'guncelleme/sabit.json')) };
}

describe('güncelleyici: önceki sürüme dönüş (guncelle.mjs)', () => {
  it('gün kapalıyken: listeden indirilir, yedek, klasör değişimi, deneme; başarıda 75 ve sabitleme kalır', async () => {
    const t = await setup();
    t.updater.start();
    t.sabitle();
    await t.updater.requestNow({ donus: { build: HEDEF, surum: '0.4.1' } });
    expect(t.kurulu()).toBe(HEDEF);
    expect(readFileSync(join(t.installDir, 'app.eski/bekci.mjs'), 'utf8')).toBe('// kurulu');
    expect(readdirSync(join(t.home, 'backups'))).toEqual([expect.stringMatching(new RegExp(`^${YEDEK_DOSYA_ONEKI}guncelleme-${HEDEF}-.*\\.db$`))]);
    expect(t.requests).toContain('https://kanal.test/guncelleme/surumler.json');
    expect(t.events).toEqual(['durdur', 'deneme']);
    expect(t.exits).toEqual([75]);
    expect(t.status()).toMatchObject({ durum: 'guncel', kurulu: { build: HEDEF }, mesaj: expect.stringMatching(/^Önceki sürüme dönüldü/), donus: { build: HEDEF, durum: 'tamam' } });
    expect(t.sabitVar()).toBe(true);
  });

  it('gün açıksa dönülmez: indirilmez, kurulmaz, sabitleme kalkar, neden durumda', async () => {
    const t = await setup({ dayOpen: true });
    t.updater.start();
    t.sabitle();
    await t.updater.requestNow({ donus: { build: HEDEF, surum: '0.4.1' } });
    expect(t.kurulu()).toBe(KURULU);
    expect(t.requests.some((u) => u.endsWith('.zip'))).toBe(false);
    expect(t.events).toEqual([]);
    expect(t.sabitVar()).toBe(false);
    expect(t.status()).toMatchObject({ durum: 'guncel', mesaj: 'Önceki sürüme dönülmedi: Gün açık: önceki sürüme dönüş gün sonundan sonra yapılır', donus: { durum: 'reddedildi' } });
  });

  it('menü kipi panel ve hedef panel kipini bilmiyorsa (MO-51a) bilinçli dönüş de yapılmaz', async () => {
    const t = await setup({ menuKipi: 'panel', hedefKipleri: null });
    t.updater.start();
    t.sabitle();
    await t.updater.requestNow({ donus: { build: HEDEF, surum: '0.4.1' } });
    expect(t.kurulu()).toBe(KURULU);
    expect(t.sabitVar()).toBe(false);
    expect(t.status().mesaj).toMatch(/Asil yönetim panelinden alınmasını bilmiyor/);
  });

  it('şube profili (KP-4): profilli kasa profili bilmeyen (alansız ya da düşük seviyeli) sürüme dönmez; bilen sürüme döner', async () => {
    for (const hedefProfil of [undefined, 0]) {
      const t = await setup({ profil: 1, ...(hedefProfil !== undefined ? { hedefProfil } : {}) });
      t.updater.start();
      t.sabitle();
      await t.updater.requestNow({ donus: { build: HEDEF, surum: '0.4.1' } });
      expect(t.kurulu()).toBe(KURULU);
      expect(t.requests.some((u) => u.endsWith('.zip'))).toBe(false);
      expect(t.sabitVar()).toBe(false);
      expect(t.status().mesaj).toMatch(/şube profilini \(ülke, para birimi, vergi\) bilmiyor; tutarlar ve vergi yanlış görünmesin diye dönülmez/);
    }
    const ok = await setup({ profil: 1, hedefProfil: 1 });
    ok.updater.start();
    ok.sabitle();
    await ok.updater.requestNow({ donus: { build: HEDEF, surum: '0.4.1' } });
    expect(ok.kurulu()).toBe(HEDEF);
    // Profilsiz kasa (dosya yok ya da seviye 0): alansız sürüme de dönülür (bugünkü her Türkiye kasası)
    for (const profil of [undefined, 0]) {
      const tr = await setup(profil !== undefined ? { profil } : {});
      tr.updater.start();
      tr.sabitle();
      await tr.updater.requestNow({ donus: { build: HEDEF, surum: '0.4.1' } });
      expect(tr.kurulu()).toBe(HEDEF);
    }
  });

  it('indirme sürerken (gün kapalı) gelen şube profili ya da menü kipi uygulanırsa kurmadan hemen önce yeniden bakılır: dönülmez', async () => {
    const p = await setup({ zipIndirilince: (home) => writeFileSync(join(home, 'guncelleme/profil.json'), JSON.stringify({ seviye: 1 })) });
    p.updater.start();
    p.sabitle();
    await p.updater.requestNow({ donus: { build: HEDEF, surum: '0.4.1' } });
    expect(p.requests.some((u) => u.endsWith('.zip'))).toBe(true);
    expect(p.kurulu()).toBe(KURULU);
    expect(p.events).toEqual([]);
    expect(p.exits).toEqual([]);
    expect(p.sabitVar()).toBe(false);
    expect(existsSync(join(p.installDir, 'app.yeni'))).toBe(false);
    expect(p.status()).toMatchObject({ durum: 'guncel', mesaj: expect.stringMatching(/şube profilini \(ülke, para birimi, vergi\) bilmiyor; tutarlar ve vergi yanlış görünmesin diye dönülmez/), donus: { durum: 'reddedildi' } });
    const k = await setup({ hedefKipleri: null, zipIndirilince: (home) => writeFileSync(join(home, 'guncelleme/menu-kipi.json'), JSON.stringify({ kip: 'panel', bekleyen: null, seviye: 1 })) });
    k.updater.start();
    k.sabitle();
    await k.updater.requestNow({ donus: { build: HEDEF, surum: '0.4.1' } });
    expect(k.kurulu()).toBe(KURULU);
    expect(k.events).toEqual([]);
    expect(k.sabitVar()).toBe(false);
    expect(k.status().mesaj).toMatch(/Asil yönetim panelinden alınmasını bilmiyor/);
  });

  it('liste okunamazsa ya da hedef listede yoksa ya da kurulu sürümden eski değilse dönülmez', async () => {
    const a = await setup({ listeYok: true });
    a.updater.start();
    await a.updater.requestNow({ donus: { build: HEDEF, surum: '0.4.1' } });
    expect(a.status().mesaj).toMatch(/Sürüm listesi okunamadı/);
    const b = await setup();
    b.updater.start();
    await b.updater.requestNow({ donus: { build: HEDEF - 1, surum: '0.3.0' } });
    expect(b.status().mesaj).toMatch(/listesinde artık yok/);
    await b.updater.requestNow({ donus: { build: YENI, surum: '0.6.0' } });
    expect(b.status().mesaj).toMatch(/kurulu sürümden eski değil/);
    expect(b.kurulu()).toBe(KURULU);
  });

  it('dönülen sürüm açılmazsa kurulu sürüme geri dönülür, sabitleme kalkar, eski derleme "başarısız"a yazılmaz', async () => {
    const t = await setup({ healthy: false });
    t.updater.start();
    t.sabitle();
    await t.updater.requestNow({ donus: { build: HEDEF, surum: '0.4.1' } });
    expect(t.kurulu()).toBe(KURULU);
    expect(t.events).toEqual(['durdur', 'deneme', 'başlat']);
    expect(t.exits).toEqual([]);
    expect(t.sabitVar()).toBe(false);
    expect(t.status()).toMatchObject({ durum: 'geri-dondu', basarisiz: [], donus: { durum: 'basarisiz' } });
  });

  it('sabitleme: kanaldaki yeni sürüm kendiliğinden ve "Şimdi güncelle"yle kurulmaz; kaldırılınca kurulur', async () => {
    const t = await setup({ kanal: YENI });
    t.updater.start();
    t.sabitle(KURULU);
    await t.updater.check();
    expect(t.kurulu()).toBe(KURULU);
    expect(t.requests.some((u) => u.endsWith('.zip'))).toBe(false);
    expect(t.status().mesaj).toMatch(/^Sabit sürüm: 0\.4\.1; yeni sürüm 0\.5\.0 \(1796300000\) sabitleme kaldırılınca kurulur$/);
    await t.updater.requestNow({ force: true });
    expect(t.kurulu()).toBe(KURULU);
    rmSync(join(t.home, 'guncelleme/sabit.json'));
    await t.updater.check();
    expect(t.kurulu()).toBe(YENI);
  });
});

describe('güncelleyici: seçilen (sabitlenen) yeni sürüm (MERKEZ-SURUM)', () => {
  const secimeSabitle = (t: Awaited<ReturnType<typeof setup>>, build = ARA) => writeFileSync(join(t.home, 'guncelleme/sabit.json'), JSON.stringify({ build, surum: '0.5.5', at: 2_000, kim: 'Patron', neden: '', donus: false }));

  it('saf karar (sabitHedefi): sabit yoksa kanalın sonu; sabit kurulandan yeniyse o derleme (listeden); kurulu ya da eskiyse yerinde', async () => {
    const { sabitHedefi } = await load('guncelle.mjs');
    expect(sabitHedefi({ sabit: null, installedBuild: KURULU, manifestBuild: YENI })).toEqual({ build: YENI, liste: false });
    expect(sabitHedefi({ sabit: { build: ARA }, installedBuild: KURULU, manifestBuild: YENI })).toEqual({ build: ARA, liste: true });
    expect(sabitHedefi({ sabit: { build: YENI }, installedBuild: KURULU, manifestBuild: YENI })).toEqual({ build: YENI, liste: false });
    expect(sabitHedefi({ sabit: { build: KURULU }, installedBuild: KURULU, manifestBuild: YENI })).toBeNull();
    expect(sabitHedefi({ sabit: { build: HEDEF }, installedBuild: KURULU, manifestBuild: YENI })).toBeNull();
  });

  it('gün kapalıyken seçilen sürüm kurulur, kanalın son sürümü değil; sabitleme kalır', async () => {
    const t = await setup({ kanal: YENI });
    t.updater.start();
    secimeSabitle(t);
    await t.updater.check();
    expect(t.kurulu()).toBe(ARA);
    expect(t.requests).toContain('https://kanal.test/guncelleme/surumler.json');
    expect(t.requests.some((u) => u.endsWith(`${YENI}.zip`))).toBe(false);
    expect(t.events).toEqual(['durdur', 'deneme']);
    expect(t.sabitVar()).toBe(true);
  });

  it('"Şimdi güncelle" seçilen sürümü kurar ama gün açıkken asla (force yok sayılır); gün kapanınca kurulur', async () => {
    const t = await setup({ kanal: YENI, dayOpen: true });
    t.updater.start();
    secimeSabitle(t);
    await t.updater.requestNow({ force: true });
    expect(t.kurulu()).toBe(KURULU);
    expect(t.events).toEqual([]);
    expect(t.status()).toMatchObject({ durum: 'bekliyor', yeni: { build: ARA } });
    t.gun.acik = false;
    await t.updater.tryInstall();
    expect(t.kurulu()).toBe(ARA);
  });

  it('sabit yoksa "Şimdi güncelle" bugünkü gibi kanalın son sürümünü kurar (gün açıkken onaylı force da)', async () => {
    const t = await setup({ kanal: YENI, dayOpen: true });
    t.updater.start();
    await t.updater.requestNow({ force: true });
    expect(t.kurulu()).toBe(YENI);
  });

  it('MO-51a: kasanın menü kipini bilmeyen seçilen sürüm kurulmaz; listede olmayan seçilen sürüm de (nedeni durumda)', async () => {
    const a = await setup({ kanal: YENI, menuKipi: 'panel', araKipleri: null });
    a.updater.start();
    secimeSabitle(a);
    await a.updater.requestNow();
    expect(a.kurulu()).toBe(KURULU);
    expect(a.requests.some((u) => u.endsWith('.zip'))).toBe(false);
    expect(a.status().mesaj).toMatch(/Asil yönetim panelinden alınmasını bilmiyor/);
    const b = await setup({ kanal: YENI });
    b.updater.start();
    secimeSabitle(b, ARA + 1);
    await b.updater.check();
    expect(b.kurulu()).toBe(KURULU);
    expect(b.status().mesaj).toMatch(/listesinde artık yok/);
  });
});

describe('güncelleyici: seçilen sürüm bellekteki listede yoksa (MERKEZ-SURUM inceleme)', () => {
  it('saf karar (surumlerBellektenMi): derleme listedeyse bellek; yoksa elle istekte ve listeden sonra yazılan sabitlemede hemen, yoksa 5 dakikada bir yeniden okunur', async () => {
    const { surumlerBellektenMi, SURUMLER_BELLEK_MS, SURUMLER_EKSIK_MS } = await load('guncelle.mjs');
    const bellek = { at: 10_000, liste: new Map([[ARA, {}]]) };
    expect(surumlerBellektenMi({ bellek: null, build: ARA, simdi: 10_000 })).toBe(false);
    expect(surumlerBellektenMi({ bellek, build: ARA, simdi: 10_000 + 60_000, elle: true })).toBe(true);
    expect(surumlerBellektenMi({ bellek, build: ARA, simdi: 10_000 + SURUMLER_BELLEK_MS })).toBe(false);
    // Listede olmayan derleme: liste sabitlemeden önce okunduysa ya da elle istekte yeniden; değilse kısa süre bellek
    expect(surumlerBellektenMi({ bellek, build: YENI, simdi: 11_000, sabitAt: 5_000 })).toBe(true);
    expect(surumlerBellektenMi({ bellek, build: YENI, simdi: 11_000, sabitAt: 10_500 })).toBe(false);
    expect(surumlerBellektenMi({ bellek, build: YENI, simdi: 11_000, elle: true, sabitAt: 5_000 })).toBe(false);
    expect(surumlerBellektenMi({ bellek, build: YENI, simdi: 10_000 + SURUMLER_EKSIK_MS, sabitAt: 5_000 })).toBe(false);
  });

  it('liste seçilen sürüm yayımlanmadan okunduysa "Şimdi güncelle" listeyi yeniden okur ve o sürümü kurar', async () => {
    const t = await setup({ kanal: YENI });
    t.updater.start();
    const ara = t.liste.surumler.shift()!;
    writeFileSync(join(t.home, 'guncelleme/sabit.json'), JSON.stringify({ build: ARA, surum: '0.5.5', at: 2_000, kim: 'Patron', neden: '', donus: false }));
    await t.updater.check();
    expect(t.kurulu()).toBe(KURULU);
    expect(t.status().mesaj).toMatch(/listesinde artık yok/);
    const okuma = () => t.requests.filter((u) => u.endsWith('/surumler.json')).length;
    expect(okuma()).toBe(1);
    // Olağan denetim kısa sürede listeyi yeniden indirmez
    await t.updater.check();
    expect(okuma()).toBe(1);
    t.liste.surumler.unshift(ara);
    await t.updater.requestNow();
    expect(okuma()).toBe(2);
    expect(t.kurulu()).toBe(ARA);
  });
});

describe('güncelleyici: meşgulken reddedilen dönüşün izi', () => {
  it('iz bu dönüşün hedefini taşır (öncekinin derlemesi değil); olağan denetimin durumu ve iletisi değişmez', async () => {
    const { nextStatus } = await load('guncelle.mjs');
    const now = Date.parse('2026-12-01T22:00:00.000Z');
    const acik = nextStatus(null, { type: 'acilis', kurulu: { surum: '0.5.0', build: KURULU }, mode: 'otomatik', now: now - 60_000 });
    // Önceki bir dönüşün izi duruyor; olağan denetim yeni sürümü indirmiş, gün sonunu bekliyor
    const p = { ...acik, durum: 'bekliyor', yeni: { surum: '0.6.0', build: YENI }, mesaj: 'Yeni sürüm indirildi; gün kapalıyken kurulacak', donus: { build: 1_795_000_000, surum: '0.3.0', at: '2026-11-20T22:00:00.000Z', durum: 'tamam', mesaj: '' } };
    const s = nextStatus(p, { type: 'donus-red', mesaj: 'Güncelleyici şu an başka bir işte; birkaç dakika sonra yeniden deneyin', now, hedef: { build: HEDEF, surum: '0.4.1' }, mesgul: true });
    expect(s).toMatchObject({
      durum: 'bekliyor',
      yeni: { build: YENI },
      mesaj: 'Yeni sürüm indirildi; gün kapalıyken kurulacak',
      sonHata: { mesaj: expect.stringMatching(/başka bir işte/) },
      donus: { build: HEDEF, surum: '0.4.1', at: new Date(now).toISOString(), durum: 'reddedildi', mesaj: expect.stringMatching(/başka bir işte/) },
    });
  });
});

describe('güncelleyici: indirilmiş sürüm ve sabitleme', () => {
  it('gün açıkken indirilip bekleyen sürüm, bu arada sürüm sabitlenirse gün kapanınca kurulmaz', async () => {
    const t = await setup({ kanal: YENI, dayOpen: true });
    t.updater.start();
    await t.updater.check();
    expect(t.status().durum).toBe('bekliyor');
    t.sabitle(KURULU);
    t.gun.acik = false;
    await t.updater.tryInstall();
    expect(t.kurulu()).toBe(KURULU);
    expect(t.events).toEqual([]);
    expect(t.status().mesaj).toMatch(/^Sabit sürüm: /);
  });
});

describe('MO-51a kazara inme engeli bozulmadı', () => {
  it('bayraksız hiçbir yol eski derlemeyi kurmaz: planUpdate, denetim ve "Şimdi güncelle"', async () => {
    const { planUpdate, parseManifest } = await load('guncelle.mjs');
    const eski = parseManifest(manifest(HEDEF, Buffer.from('z')), 'https://kanal.test/guncelleme/surum.json');
    const installed = { build: KURULU, version: '0.5.0', sqlite: '12.11.1', nodeAbi: '137' };
    expect(planUpdate({ installed, nodeVersion: '24.22.3', manifest: eski })).toBeNull();
    expect(planUpdate({ installed, nodeVersion: '24.22.3', manifest: eski, cap: Infinity, gereken: { kipler: [], seviye: 0 } })).toBeNull();
    // Kanal eski bir derlemeyi gösterse de (yeniden yayımlanmış eski commit) kurulmaz
    const t = await setup({ kanal: HEDEF });
    t.updater.start();
    await t.updater.check();
    await t.updater.requestNow({ force: true });
    expect(t.kurulu()).toBe(KURULU);
    expect(t.requests.some((u) => u.endsWith('.zip'))).toBe(false);
  });

  it('kip panel iken kipi bilmeyen daha yeni derleme yine kurulmaz (sabitleme ve dönüş bu engeli değiştirmez)', async () => {
    const { planUpdate, parseManifest } = await load('guncelle.mjs');
    const yeni = parseManifest(manifest(YENI, Buffer.from('z')), 'https://kanal.test/guncelleme/surum.json');
    const installed = { build: KURULU, version: '0.5.0', sqlite: '12.11.1', nodeAbi: '137' };
    expect(planUpdate({ installed, nodeVersion: '24.22.3', manifest: yeni, gereken: { kipler: ['panel'], seviye: 1 } })).toBeNull();
    expect(planUpdate({ installed, nodeVersion: '24.22.3', manifest: { ...yeni, menuKipleri: ['site', 'karma', 'panel'], menuKipSeviyesi: 1 }, gereken: { kipler: ['panel'], seviye: 1 } })).toMatchObject({ build: YENI });
  });
});
