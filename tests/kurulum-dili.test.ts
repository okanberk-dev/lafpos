import { spawn } from 'node:child_process';
import { execFileSync } from 'node:child_process';
import { once } from 'node:events';
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { ESKI_BEKCI_STDIN_ENV, ESKI_GUNCELLEME_DENEME_ENV, ESKI_URUN_ADI, KURULUM_KLASORU } from '@shared/eski-adlar';
import { metinCiftleri, nsiDizeleri, nsiOnInitCiftleri, nsiTurkcesi, turkcesi } from './kurulum-metni';

/**
 * Kasa bilgisayarının kendi metinleri şubenin dilinde (docs/10-DIL.md §3 "Kişiden önce çizilenler"): Başlat menüsünün adları
 * ve açıklamaları, açılış penceresi, kasa hazırlığı. Dil sunucunun yazdığı guncelleme\profil.json'dan okunur
 * (kurulum-yenile.mjs `kasaDili`); veri klasörünü yalnız yöneticiler okuduğu için oturumdaki kullanıcının betiklerine
 * app\dil.txt söyler. Dosya yoksa, boşsa, bozuksa ya da eskiyse her şey bugünkü gibi Türkçe ve sürer
 */
/* eslint-disable @typescript-eslint/no-explicit-any */
type Mod = Record<string, any>;
const root = new URL('../', import.meta.url);
const K = 'scripts/kasa/windows/kurulum/';
const load = (f: string) => import(/* @vite-ignore */ new URL(`${K}${f}`, root).href) as Promise<Mod>;
const read = (p: string, enc: BufferEncoding = 'utf8') => readFileSync(new URL(p, root), enc);
const kod = (ps: string) => ps.replace(/\r\n/g, '\n').replace(/^\s*#.*$/gm, '');
const TURKCE = /[çğıöşüÇĞİÖŞÜ]/;
const KUR = `C:\\Program Files\\${KURULUM_KLASORU}`;

const dirs: string[] = [];
function tmp() {
  const d = mkdtempSync(join(tmpdir(), 'asilpos kurulum dili ş-'));
  dirs.push(d);
  return d;
}
afterEach(() => {
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
});
const profil = (home: string, icerik: string | null) => {
  mkdirSync(join(home, 'guncelleme'), { recursive: true });
  const f = join(home, 'guncelleme', 'profil.json');
  if (icerik === null) rmSync(f, { force: true });
  else writeFileSync(f, icerik);
};
const EN = JSON.stringify({ seviye: 15, dil: 'en', at: '2026-12-26T08:00:00.000Z' });
/** Türkçe sayılan profil kayıtları: yok, boş, bozuk, eski (dil alanı yok), başka dil, beklenmeyen biçim */
const TURKCE_SAYILAN: (string | null)[] = [null, '', '{"seviye":15,"dil":"e', '{"seviye":15,"at":"2026-12-01T08:00:00.000Z"}', '{"seviye":15,"dil":"tr"}', '{"seviye":15,"dil":"sw"}', '{"dil":["en"]}', 'null', '[]', '"en"'];

/** Dil okuma satırı: dosya yoksa ya da okunamazsa Türkçe, betik sürer */
const OKU = `$Dil = 'tr'\ntry {\n  $dilDosyasi = Join-Path $PSScriptRoot 'dil.txt'\n  if ([System.IO.File]::Exists($dilDosyasi) -and [System.IO.File]::ReadAllText($dilDosyasi).Trim() -eq 'en') { $Dil = 'en' }\n} catch { $Dil = 'tr' }`;

describe('kasanın dili (kurulum-yenile.mjs)', () => {
  it('yalnız profil.json "en" derse İngilizce; dosya yoksa, boşsa, bozuksa ya da eskiyse Türkçe', async () => {
    const { kasaDili } = await load('kurulum-yenile.mjs');
    const home = tmp();
    expect(kasaDili(join(home, 'yok'))).toBe('tr');
    for (const x of TURKCE_SAYILAN) {
      profil(home, x);
      expect(kasaDili(home), String(x)).toBe('tr');
    }
    profil(home, EN);
    expect(kasaDili(home)).toBe('en');
    // Dizin adı dosyanın yerinde: fırlatmaz
    profil(home, null);
    mkdirSync(join(home, 'guncelleme', 'profil.json'));
    expect(kasaDili(home)).toBe('tr');
  });

  it('kayıt duruyor ama o an okunamıyorsa son yazılan dil kalır: İngilizce adlar bir anlık hatayla silinmez', async () => {
    const { kasaDili, dilDosyasiniYaz } = await load('kurulum-yenile.mjs');
    const [home, app] = [tmp(), tmp()];
    mkdirSync(join(home, 'guncelleme', 'profil.json'), { recursive: true }); // okunamayan dosya: yerinde dizin (EISDIR)
    expect(kasaDili(home, app)).toBe('tr');
    dilDosyasiniYaz(app, 'en');
    expect(kasaDili(home, app)).toBe('en');
    // Kaydı hiç olmayan ya da Türkçe diyen kasada eski dil dosyası sayılmaz
    expect(kasaDili(join(home, 'yok'), app)).toBe('tr');
    rmSync(join(home, 'guncelleme', 'profil.json'), { recursive: true });
    for (const x of TURKCE_SAYILAN) {
      profil(home, x);
      expect(kasaDili(home, app), String(x)).toBe('tr');
    }
    expect(read(`${K}bekci.mjs`).match(/kasaDili\(HOME, APP\)/g)).toHaveLength(2);
  });

  it('kısayolların varsayılan listesi eskisiyle aynı; İngilizcede adlar ve açıklamalar İngilizce, Türkçe adlar silinir', async () => {
    const { shortcutSpec, WATCHER_LINK } = await load('kurulum-yenile.mjs');
    const tr = shortcutSpec(KUR, 'C:\\Windows');
    expect(JSON.stringify(shortcutSpec(KUR, 'C:\\Windows', { dil: 'tr' }))).toBe(JSON.stringify(tr));
    expect(tr.map((k: any) => k.ad)).toEqual([
      'AsilPOS\\AsilPOS Kasa.lnk',
      'AsilPOS\\AsilPOS ayarları.lnk',
      'AsilPOS\\Sunucuyu yeniden başlat.lnk',
      'AsilPOS\\Sunucu günlüğü.lnk',
      'AsilPOS\\Kasa hazırlığı.lnk',
      'AsilPOS\\Kurulum notları.lnk',
      'AsilPOS\\AsilPOS (tarayıcıda).url',
      'AsilPOS Kasa.lnk',
      'AsilPOS Kasa.lnk',
      WATCHER_LINK,
    ]);
    expect(tr.filter((k: any) => k.klasor === 'CommonPrograms').some((k: any) => 'eski' in k)).toBe(false);

    const en = shortcutSpec(KUR, 'C:\\Windows', { dil: 'en' });
    expect(en.map((k: any) => k.ad)).toEqual([
      'AsilPOS\\AsilPOS Kasa.lnk',
      'AsilPOS\\AsilPOS settings.lnk',
      'AsilPOS\\Restart server.lnk',
      'AsilPOS\\Server log.lnk',
      'AsilPOS\\Till preparation.lnk',
      'AsilPOS\\Setup notes.lnk',
      'AsilPOS\\AsilPOS (in browser).url',
      'AsilPOS Kasa.lnk',
      'AsilPOS Kasa.lnk',
      WATCHER_LINK,
    ]);
    for (const k of en) {
      expect(`${k.ad} ${k.aciklama ?? ''}`, k.ad).not.toMatch(TURKCE);
      expect(k.aciklama ?? '', k.ad).not.toMatch(/\.$|kasa|yazarkasa|sunucu/i);
    }
    // Aynı hedefler ve argümanlar: yalnız ad, açıklama ve notların dosyası değişir
    en.forEach((k: any, i: number) => {
      const { ad, aciklama, eski, hedef, ...gerisi } = k;
      const { ad: adTr, aciklama: aTr, eski: eskiTr, hedef: hedefTr, ...gerisiTr } = tr[i];
      expect(gerisi, ad).toEqual(gerisiTr);
      expect(hedef, ad).toBe(ad.endsWith('Setup notes.lnk') ? `${KUR}\\app\\README-EN.txt` : hedefTr);
      // Adı değişen her kısayolun Türkçe adı silinir; kasanın ve bekçinin adı ve silinen eskileri aynı kalır
      expect(eski, ad).toEqual(ad === adTr ? eskiTr : [adTr]);
      expect(typeof aciklama, ad).toBe(typeof aTr);
    });
    // Türkçeye dönen şubede İngilizce adlar silinir; gerisi varsayılan listeyle aynı
    const geri = shortcutSpec(KUR, 'C:\\Windows', { dil: 'tr', onceIngilizce: true });
    geri.forEach((k: any, i: number) => {
      if (en[i].ad === tr[i].ad) expect(k).toEqual(tr[i]);
      else expect(k).toEqual({ ...tr[i], eski: [en[i].ad] });
    });
    expect(en.some((k: any) => JSON.stringify(k).includes(`${ESKI_URUN_ADI} settings`))).toBe(false);
  });

  it('kısayol betiği eski adı İnternet kısayolunda da siler', () => {
    const ps = kod(read(`${K}kisayollar.ps1`));
    const dongu = ps.slice(ps.indexOf('foreach ($k in $items)'), ps.indexOf('if ($hata -eq 0 -and $EskiMenu'));
    const url = dongu.slice(dongu.indexOf('if ($k.url) {'), dongu.indexOf("throw ('hedef yok: '"));
    const SIL = 'if ($eskiYol -ne $yol) { Invoke-MesgulseBekle -Silme { if (Test-Path -LiteralPath $eskiYol) { Remove-Item -LiteralPath $eskiYol -Force } } $eskiYol }';
    expect(url.indexOf('foreach ($onceki in @($k.eski)) {')).toBeGreaterThan(url.indexOf('Set-Content -LiteralPath $yol'));
    expect(url.indexOf('foreach ($onceki in @($k.eski)) {')).toBeLessThan(url.lastIndexOf('continue'));
    expect(url).toContain(SIL);
    expect(dongu.split(SIL)).toHaveLength(3);
  });

  it('komut satırı (iki kurulum da çağırır) dili veri klasöründen okur; okunamazsa Türkçe liste', async () => {
    const { shortcutSpec } = await load('kurulum-yenile.mjs');
    const dir = tmp();
    const cli = join(dir, 'kurulum-yenile.mjs');
    copyFileSync(new URL(`${K}kurulum-yenile.mjs`, root), cli);
    const home = join(dir, 'veri');
    const env: NodeJS.ProcessEnv = { ...process.env, SystemRoot: 'C:\\Windows', ProgramData: join(dir, 'ProgramData') };
    delete env.ASILPOS_HOME;
    delete env[`${ESKI_URUN_ADI.toUpperCase()}_HOME`];
    const liste = (ek: NodeJS.ProcessEnv) => JSON.parse(execFileSync(process.execPath, [cli, 'kisayollar', '--gruplar', 'masaustu,baslangic', '--yalniz-liste', '--kurulum', KUR], { encoding: 'utf8', env: { ...env, ...ek } }));
    const tr = shortcutSpec(KUR, 'C:\\Windows');
    expect(liste({ ASILPOS_HOME: home })).toEqual(tr);
    profil(home, '{bozuk');
    expect(liste({ ASILPOS_HOME: home })).toEqual(tr);
    profil(home, EN);
    expect(liste({ ASILPOS_HOME: home })).toEqual(shortcutSpec(KUR, 'C:\\Windows', { dil: 'en' }));
    // Kurulum dosyası değişken vermez: varsayılan veri klasörü
    expect(liste({})).toEqual(tr);
    profil(join(dir, 'ProgramData', ESKI_URUN_ADI), EN);
    expect(liste({})[1].ad).toBe('AsilPOS\\AsilPOS settings.lnk');
  });
});

describe('güncelleme ve dil değişikliği (refreshInstall)', () => {
  function kurulum() {
    const dir = tmp();
    const app = join(dir, 'app');
    mkdirSync(join(app, 'kok'), { recursive: true });
    writeFileSync(join(app, 'package.json'), JSON.stringify({ build: 1_795_100_000 }));
    writeFileSync(join(app, 'kisayollar.ps1'), '# deneme');
    writeFileSync(join(app, 'kok', 'BENIOKU.txt'), 'not');
    const home = join(dir, 'veri');
    const listeler: any[] = [];
    const uyarilar: (string | null)[] = [];
    const durum = { hata: null as string | null };
    const deps = {
      appDir: app,
      installDir: dir,
      home,
      build: 1_795_100_000,
      log: () => {},
      platform: 'win32',
      setWarning: (w: string | null) => uyarilar.push(w),
      runShortcuts: async (o: any) => {
        listeler.push(JSON.parse(readFileSync(o.listFile, 'utf8')));
        return durum.hata;
      },
    };
    return { dir, home, deps, listeler, uyarilar, durum, dilDosyasi: join(app, 'dil.txt'), menuDili: join(home, 'guncelleme', 'menu-dili.txt'), kayit: () => JSON.parse(readFileSync(join(home, 'guncelleme', 'kurulum-yenileme.json'), 'utf8')) };
  }
  const adlar = (l: any[]) => l.map((k) => k.ad);

  it('Türkçe kasada hiçbir şey değişmez: dil dosyası yok, kayıt eski biçimde, kısayollar derleme başına bir kez', async () => {
    const { refreshInstall, shortcutSpec } = await load('kurulum-yenile.mjs');
    const t = kurulum();
    for (const x of TURKCE_SAYILAN) {
      profil(t.home, x);
      await refreshInstall(t.deps);
    }
    expect(t.listeler).toHaveLength(1);
    expect(t.listeler[0]).toEqual(JSON.parse(JSON.stringify(shortcutSpec(t.dir, process.env.SystemRoot ?? 'C:\\Windows'))));
    for (const f of [t.dilDosyasi, t.menuDili]) expect(existsSync(f), f).toBe(false);
    expect(Object.keys(t.kayit())).toEqual(['build', 'ok', 'at']);
    expect(t.uyarilar.every((w) => w === null)).toBe(true);
  });

  it('dil gelince aynı derlemede bir kez İngilizce yazılır; Türkçeye dönünce İngilizce adlar silinir', async () => {
    const { refreshInstall } = await load('kurulum-yenile.mjs');
    const t = kurulum();
    await refreshInstall(t.deps);
    profil(t.home, EN);
    await refreshInstall(t.deps);
    await refreshInstall(t.deps);
    expect(t.listeler).toHaveLength(2);
    expect(adlar(t.listeler[1])).toContain('AsilPOS\\Setup notes.lnk');
    expect(readFileSync(t.dilDosyasi, 'latin1')).toBe('en\r\n');
    expect(Object.keys(t.kayit())).toEqual(['build', 'ok', 'at']);
    // Yeni derleme: yine bir kez, yine İngilizce
    await refreshInstall({ ...t.deps, build: 1_795_200_000 });
    expect(t.listeler).toHaveLength(3);
    // Profil bozuldu ya da şube Türkçe oldu; ilk deneme başarısız: İngilizce adlar sonraki denemede yine silinir
    profil(t.home, '{bozuk');
    t.durum.hata = 'HATA 2: Erişim engellendi';
    await refreshInstall({ ...t.deps, build: 1_795_200_000 });
    t.durum.hata = null;
    await refreshInstall({ ...t.deps, build: 1_795_200_000 });
    await refreshInstall({ ...t.deps, build: 1_795_200_000 });
    expect(t.listeler).toHaveLength(5);
    for (const l of t.listeler.slice(3)) expect(l[1]).toMatchObject({ ad: 'AsilPOS\\AsilPOS ayarları.lnk', eski: ['AsilPOS\\AsilPOS settings.lnk'] });
    for (const f of [t.dilDosyasi, t.menuDili]) expect(existsSync(f), f).toBe(false);
    // Sonraki derlemede liste yine varsayılan
    await refreshInstall({ ...t.deps, build: 1_795_300_000 });
    expect(t.listeler.at(-1)[1]).not.toHaveProperty('eski');
  });

  it('eski sürüme dönüp yeniden gelen kasa: eski sürümün yazdığı Türkçe adlar silinir', async () => {
    const { refreshInstall } = await load('kurulum-yenile.mjs');
    const t = kurulum();
    profil(t.home, EN);
    await refreshInstall(t.deps);
    // Eski sürüm dili bilmez: kaydı kendi derlemesiyle yazar; app\ onunkiyle değiştiği için dil.txt yok
    rmSync(t.dilDosyasi);
    writeFileSync(join(t.home, 'guncelleme', 'kurulum-yenileme.json'), JSON.stringify({ build: 1_795_000_000, ok: true, at: 'x' }));
    await refreshInstall(t.deps);
    expect(t.listeler.at(-1)[1]).toMatchObject({ ad: 'AsilPOS\\AsilPOS settings.lnk', eski: ['AsilPOS\\AsilPOS ayarları.lnk'] });
    // Eski sürümdeyken şube Türkçe olduysa da İngilizce adlar silinir
    rmSync(t.dilDosyasi);
    writeFileSync(join(t.home, 'guncelleme', 'kurulum-yenileme.json'), JSON.stringify({ build: 1_795_000_000, ok: true, at: 'x' }));
    profil(t.home, null);
    await refreshInstall(t.deps);
    expect(t.listeler.at(-1)[1]).toMatchObject({ ad: 'AsilPOS\\AsilPOS ayarları.lnk', eski: ['AsilPOS\\AsilPOS settings.lnk'] });
  });

  it('dil dosyası yazılamazsa kurulum yenilemesi sürer, uyarı çıkmaz', async () => {
    const { refreshInstall } = await load('kurulum-yenile.mjs');
    const t = kurulum();
    mkdirSync(t.dilDosyasi);
    writeFileSync(join(t.dilDosyasi, 'x'), '');
    profil(t.home, EN);
    await refreshInstall(t.deps);
    expect(t.listeler).toHaveLength(1);
    expect(t.uyarilar).toEqual([null]);
  });

  it('kurulu bekçi: dil sonradan gelince (ilk açılışta kurulum kodu) yeniden başlamadan alır; sunucu durmaz', async () => {
    const t = kurulum();
    for (const f of ['bekci.mjs', 'ayarlar.mjs', 'guncelle.mjs', 'arsiv.mjs', 'geri-yukle.mjs', 'kurulum-yenile.mjs', 'bilgisayar-modu.mjs']) copyFileSync(new URL(`${K}${f}`, root), join(t.dir, 'app', f));
    mkdirSync(join(t.dir, 'app', 'server'));
    writeFileSync(join(t.dir, 'app', 'server', 'index.mjs'), "console.log('sunucu acildi');\nfor (const e of ['data', 'end']) process.stdin.on(e, () => process.exit(0));\n");
    const env: NodeJS.ProcessEnv = { ...process.env, ASILPOS_HOME: t.home };
    for (const k of [ESKI_GUNCELLEME_DENEME_ENV, 'ASILPOS_PAKET_DENEME', ESKI_BEKCI_STDIN_ENV, 'ASILPOS_MAX_HEAP_MB']) delete env[k];
    const child = spawn(process.execPath, [join(t.dir, 'app', 'bekci.mjs')], { env, stdio: 'ignore' });
    const logFile = join(t.home, 'logs', 'sunucu.log');
    const log = () => (existsSync(logFile) ? readFileSync(logFile, 'utf8') : '');
    const bekle = async (ne: string, f: () => boolean) => {
      for (let i = 0; !f(); i++) {
        if (i > 280 || child.exitCode != null) throw new Error(`${ne} olmadı:\n${log()}`);
        await new Promise((r) => setTimeout(r, 50));
      }
    };
    try {
      await bekle('sunucu', () => log().includes('sunucu acildi'));
      expect(existsSync(t.dilDosyasi)).toBe(false);
      profil(t.home, EN);
      await bekle('dil dosyası', () => existsSync(t.dilDosyasi) && readFileSync(t.dilDosyasi, 'utf8').startsWith('en'));
      expect(log().match(/sunucu acildi/g)).toHaveLength(1);
    } finally {
      if (child.exitCode == null && child.signalCode == null) {
        const exited = once(child, 'exit');
        child.kill();
        await exited;
      }
    }
  }, 40_000);
});

describe('oturumdaki kullanıcının betikleri dili app\\dil.txt\'den okur', () => {
  it('açılış penceresi ve tarayıcı uyarısı (kasa-yazici.ps1): Türkçe satırlar aynen, İngilizcesi yalnız dil "en" iken', () => {
    const ham = read(`${K}kasa-yazici.ps1`, 'latin1');
    expect(/^[\x00-\x7f]*$/.test(ham)).toBe(true);
    const ps = ham.replace(/\r\n/g, '\n');
    expect(ps).toContain(OKU);
    const splash = ps.slice(ps.indexOf('function Start-Splash'), ps.indexOf('$ps = [powershell]::Create()'));
    const sirayla = [
      "$rs.SessionStateProxy.SetVariable('baslikMetni', (Tr 'AsilPOS a{c}{i}l{i}yor'))",
      "$rs.SessionStateProxy.SetVariable('altMetin', (Tr 'Kasa ekran{i} haz{i}rlan{i}yor'))",
      "$rs.SessionStateProxy.SetVariable('bekleMetni', 'Sunucu bekleniyor...')",
      "$rs.SessionStateProxy.SetVariable('kapatMetni', (Tr 'Kapatmak i{c}in Esc''ye bas{i}n ya da ekrana dokunun'))",
      "if ($Dil -eq 'en') {",
      "$rs.SessionStateProxy.SetVariable('baslikMetni', 'AsilPOS is starting')",
      "$rs.SessionStateProxy.SetVariable('altMetin', 'Preparing the till screen')",
      "$rs.SessionStateProxy.SetVariable('bekleMetni', 'Waiting for the server...')",
      "$rs.SessionStateProxy.SetVariable('kapatMetni', 'Press Esc or touch the screen to close')",
    ].map((x) => [splash.indexOf(x), x] as const);
    for (const [i, x] of sirayla) expect(i, x).toBeGreaterThan(0);
    expect(sirayla.map(([i]) => i)).toEqual([...sirayla.map(([i]) => i)].sort((a, b) => a - b));
    expect(ps).toContain("Show-Message 'Chrome or Edge wasn''t found. For the till screen install Chrome from https://www.google.com/chrome'");
    expect(ps).toContain("Show-Message (Tr 'Chrome ya da Edge bulunamad{i}. Kasa ekran{i} i{c}in https://www.google.com/chrome adresinden Chrome''u kurun.')");
    // Kullanıcıya görünen her ileti iki dilde: tek uyarı kutusu, iki dalı
    expect(kod(ps).match(/Show-Message /g)).toHaveLength(2);
  });

  it('kasa hazırlığı (kasa-hazirla.ps1): her soru ve sonuç iki dilde, aynı ayar; soru sayısı değişmedi', () => {
    const ham = read(`${K}kasa-hazirla.ps1`, 'latin1');
    expect(/^[\x00-\x7f]*$/.test(ham)).toBe(true);
    const ps = ham.replace(/\r\n/g, '\n');
    expect(ps).toContain(OKU);
    const govde = kod(ps);
    expect(govde.match(/if \(Sor "/g)).toHaveLength(4);
    // Soru ve sonuç: `Sor "Türkçe" "English"`, `Metin 'Turkce' 'English'`
    const cift = [...govde.matchAll(/(?:Sor|Metin) (?:"([^"]*)"|'((?:[^']|'')*)') (?:"([^"]*)"|'((?:[^']|'')*)')/g)].map((m) => [m[1] ?? m[2]!, (m[3] ?? m[4]!).replaceAll("''", "'")]);
    // Türkçe metinler bugünkünün harfi harfine aynısı
    expect(cift.map(([t]) => t)).toEqual([
      'AsilPOS kasa hazirligi',
      'Ekran ve bilgisayar hic kapanmasin / uykuya gecmesin mi? (Kasa ve musteri ekrani gun boyu acik kalir)',
      'Ekran ve uyku: hicbir zaman kapanmaz',
      'Windows Update kafenin calisma saatlerinde (07:00 - 01:00) yeniden baslatmasin mi? (Guncellemeler gece kurulur)',
      'Windows Update etkin saatleri: 07:00 - 01:00',
      'Windows Update etkin saatleri ayarlanamadi',
      'Ag karti guc tasarrufu kapatilsin mi? (Windows ag kartini kapatip Pavo ve tabletlerle baglantiyi koparmasin)',
      'Ag karti guc tasarrufu: kapali',
      'Ag karti guc tasarrufu ayarlanamadi',
      "Bilgisayar acilinca otomatik oturum acilsin mi? Windows'un kendi 'Kullanici hesaplari' ekrani acilir: 'Kullanicilar bu bilgisayari kullanmak icin...' kutusunun isaretini kaldirip parolanizi orada girin. AsilPOS parolanizi saklamaz.",
      'Otomatik oturum: Windows ekrani acildi',
    ]);
    expect(govde).toContain("Bilgi (\"Tamamlandi.`n`n\" + ($(if ($yapilan.Count) { $yapilan -join \"`n\" } else { 'Hicbir ayar degismedi.' })) + \"`n`nAsilPOS sunucusu, kasa ekrani ve musteri ekrani bilgisayar acilinca kendiliginden baslar.\")");
    const son = govde.slice(govde.indexOf("if ($Dil -eq 'en') {\n  Bilgi"), govde.indexOf('Bilgi ("Tamamlandi.'));
    expect(son).toMatch(/\n {2}exit\n\}/);
    const en = `${cift.map(([, e]) => e).join('\n')}\n${son}`;
    for (const m of ['Keep the screen and computer always on?', "Don't let Windows Update restart the computer during opening hours (07:00 - 01:00)?", 'Turn off power saving on the network card?', 'Sign in to Windows automatically when the computer starts?', 'Done.', 'No setting was changed.']) expect(en, m).toContain(m);
    // Mağazada yazarkasa markası, kafe ve masa sözü geçmez
    expect(en).not.toMatch(/pavo|caf[eé]|table\b|kasa|sunucu/i);
    // Dil, yönetici izninden sonra yeniden açılan süreçte de okunur: betiğin başında, izin sorulmadan önce
    expect(ps.indexOf("$Dil = 'tr'")).toBeLessThan(ps.indexOf('Start-Process powershell.exe -Verb RunAs'));
  });
});

describe('kurulum notlarının İngilizcesi (README-EN.txt)', () => {
  const en = read(`${K}README-EN.txt`);
  const tr = read(`${K}BENIOKU.txt`);
  const bolumler = (s: string) => s.split('\n').filter((l) => /^[^a-zçğıöşü\s-][^a-zçğıöşü]*$/.test(l.replace(/\([^)]*\)/g, '')) && !l.startsWith('=')).length;

  it('Türkçesinin bütün bölümleri var, Türkçe söz yok; pakete app\\ içinde girer, kök dosya değil', async () => {
    expect(bolumler(tr)).toBe(12);
    expect(bolumler(en)).toBe(12);
    expect(en).not.toMatch(TURKCE);
    // Kısayolların İngilizce adları listedekiyle aynı
    for (const ad of ['AsilPOS settings', 'Server log']) expect(en).toContain(`Start › AsilPOS › ${ad}`);
    // Aynı adresler, yollar ve ayar satırı
    for (const m of ['http://<', 'https://tailscale.com/download', `C:\\ProgramData\\${ESKI_URUN_ADI}`, 'ASILPOS_GUNCELLEME=kapali', 'ayarlar.env']) {
      expect(tr, m).toContain(m);
      expect(en, m).toContain(m);
    }
    expect(read(`${K}paket.mjs`)).toContain("writeFileSync(join(appDir, 'README-EN.txt')");
    const { shellFiles } = await load('web-kurucu.mjs');
    expect(Object.keys(shellFiles())).not.toContain('README-EN.txt');
  });
});

describe('siteden kurulum ve kaldırıcısı (web-kurucu.ps1, web-kaldir.ps1)', () => {
  const kurucu = read(`${K}web-kurucu.ps1`).replace(/\r\n/g, '\n');
  const kaldirici = read(`${K}web-kaldir.ps1`).replace(/\r\n/g, '\n');
  /** Türkçe kalan dizeler: Windows görevlerinin açıklaması, kaldırma kısayolunun adı */
  const TURKCE_KALAN = /<Description>|AsilPOS''u kaldır\.lnk|\$veri = Join-Path/;

  it.each([
    ['web-kurucu.ps1', kurucu, 67],
    ['web-kaldir.ps1', kaldirici, 4],
  ] as const)('%s: ekrana yazılan her ileti iki dilde', (_ad, ps, enAz) => {
    const cift = metinCiftleri(ps);
    expect(cift.length).toBeGreaterThanOrEqual(enAz);
    for (const [tr, en] of cift) {
      expect(en, tr).not.toMatch(TURKCE);
      // PowerShell kıvrık kesmeyi dizenin sonu sayar: İngilizcede düz kesme
      expect(en, tr).not.toMatch(/[‘’“”]/);
      expect(en, tr).not.toMatch(/\b(pavo|caf[eé]|kafe|kasada|yazarkasa)\b/i);
      // Baştaki ve sondaki boşluk (değerle birleşen parçalar) iki dilde aynı
      expect(/^\s*/.exec(en)![0], tr).toBe(tr.trim() && en ? /^\s*/.exec(tr)![0] : '');
      expect(en === '' || / $/.test(en) === / $/.test(tr), tr).toBe(true);
    }
    // İki dilli olmayan Türkçe satır kalmadı (yorumlar ve bilerek Türkçe kalanlar dışında)
    const kalan = ps.split('\n').filter((l) => TURKCE.test(l.replace(/^\s*#.*|\s#\s.*$/g, '')) && !l.includes('(Metin ') && !TURKCE_KALAN.test(l));
    expect(kalan).toEqual([]);
  });

  it('kurulum kasanın dilini bilir: kurulu kasada dil.txt ya da profil.json, yoksa Türkçe; boş bilgisayarda Windows', () => {
    const f = kurucu.slice(kurucu.indexOf('function KasaDili {'), kurucu.indexOf('$Dil = KasaDili'));
    const sira = ['  try {', "(Test-Path -LiteralPath (Join-Path $Kur 'app')) -or (Test-Path -LiteralPath $Veri)", "'app\\dil.txt'", "'guncelleme\\profil.json'", "      return 'tr'", 'CurrentUICulture.TwoLetterISOLanguageName', '  } catch { }', "  return 'tr'\n}"].map((x) => f.indexOf(x));
    expect(sira.every((i) => i >= 0), JSON.stringify(sira)).toBe(true);
    expect(sira).toEqual([...sira].sort((a, b) => a - b));
    // Dil ilk iletiden önce, klasörler bilinince; ağ isteği ve yeni soru yok
    expect(kurucu.indexOf('$Dil = KasaDili')).toBeGreaterThan(kurucu.indexOf('$Veri = Join-Path'));
    expect(kurucu.indexOf('$Dil = KasaDili')).toBeLessThan(kurucu.indexOf('(Metin '));
    expect(kod(kurucu).match(/Read-Host/g)).toHaveLength(2);
    expect(kod(kurucu).match(/Invoke-RestMethod|Invoke-WebRequest/g)).toHaveLength(4);
    // İngilizcede Y/N: aynı denetim iki harfi de alır
    expect(kurucu).toContain("(Metin 'Yine de şimdi kurulsun mu? (E/H)' 'Install now anyway? (Y/N)')");
    expect(turkcesi(kurucu)).toContain("if ($cevap -notmatch '^\\s*[eEyY]') {");
  });

  it('kaldırıcı: dil app\\ silinmeden okunur, soru iki dilde, sessiz kip sormaz', () => {
    expect(kaldirici).toContain(OKU.replace("'dil.txt'", "'app\\dil.txt'"));
    expect(kaldirici.indexOf("$Dil = 'tr'")).toBeLessThan(kaldirici.indexOf("foreach ($ad in @('app'"));
    expect(kaldirici).toContain("'Remove AsilPOS from this computer? The data isn''t deleted. (Y/N)'");
    expect(kaldirici).toContain("if ($cevap -notmatch '^\\s*[eEyY]') { exit }");
    expect(kod(kaldirici).match(/Read-Host/g)).toHaveLength(2);
  });
});

describe('kurulum dosyası (asilpos.nsi)', () => {
  const nsi = read(`${K}asilpos.nsi`);
  const arasi = (a: string, b: string) => nsi.slice(nsi.indexOf(a), nsi.indexOf(b, nsi.indexOf(a)));

  it('iki dil, Türkçe ilk; her ileti iki dilde, kullanılan her dize tanımlı', () => {
    expect([...nsi.matchAll(/^!insertmacro MUI_LANGUAGE "(\w+)"$/gm)].map((m) => m[1])).toEqual(['Turkish', 'English']);
    // Dil penceresi yok
    expect(nsi).not.toMatch(/MUI_LANGDLL|LangDLL::/);
    const { tr, en } = nsiDizeleri(nsi);
    expect([...en.keys()]).toEqual([...tr.keys()]);
    const kullanilan = new Set([...nsi.replace(/^LangString .*$/gm, '').matchAll(/\$\((\w+)\)/g)].map((m) => m[1]!));
    expect([...kullanilan].sort()).toEqual([...tr.keys()].sort());
    const degerler = (s: string) => (s.match(/\$\{\w+\}|\$[0-9A-Z]\w*|\$\\r\$\\n/g) ?? []).sort();
    for (const [ad, x] of en) {
      expect(x, ad).not.toMatch(TURKCE);
      expect(x, ad).not.toMatch(/'|\b(pavo|caf[eé]|kafe|kasada|yazarkasa)\b/i);
      // Aynı değerler (kod, dosya, sürüm) ve satır başları
      expect(degerler(x), ad).toEqual(degerler(tr.get(ad)!));
    }
    // .onInit dil tablosu yeniden seçilmeden çalışır: beş iletisi $DIL'e bakar, aynı simge ve sessiz yanıt
    const cift = nsiOnInitCiftleri(arasi('Function .onInit', 'FunctionEnd'));
    expect(cift).toHaveLength(5);
    for (const [t, e] of cift) {
      expect(e).not.toMatch(TURKCE);
      expect(e.replace(/"[^"]*"/, '""')).toBe(t.replace(/"[^"]*"/, '""'));
      expect(degerler(e.replace('/SD IDOK', ''))).toEqual(degerler(t.replace('/SD IDOK', '')));
    }
    expect(arasi('Function .onInit', 'FunctionEnd')).not.toMatch(/\$\(\w+\)/);
  });

  it('Türkçe hâli harfi harfine: sayı ve sıra aynı; ekranda görünen Türkçe söz yalnız tabloda', () => {
    const duz = nsiTurkcesi(nsi);
    expect(duz.match(/MessageBox /g)).toHaveLength(11);
    expect(duz.match(/DetailPrint "/g)).toHaveLength(13);
    expect(duz.match(/^\s*Abort "/gm)).toHaveLength(3);
    expect(nsi.match(/(MessageBox [A-Z_|]+|DetailPrint|^\s*Abort) "\$\(\w+\)"/gm)).toHaveLength(6 + 13 + 3);
  });

  it('dil .onInit\'in başında seçilir: önce kasanın kaydı, boş bilgisayarda Windows; yeni soru, bekleme ve çıkış kodu yok', () => {
    expect(arasi('Function .onInit', 'FunctionEnd')).toMatch(/^Function \.onInit\n {2}Call DilSec\n/);
    const f = arasi('Function DilSec', 'FunctionEnd');
    for (const t of ['MessageBox', 'Sleep', 'nsExec', 'Abort', 'SetErrorLevel', 'Quit']) expect(f, t).not.toContain(t);
    const sira = ['StrCpy $DIL "tr"', 'app\\dil.txt" r', 'guncelleme\\profil.json" r', `'"dil":"en"'`, '${IfNot} ${FileExists} "$PROGRAMFILES64', '\\app\\*.*"', '${AndIfNot} ${FileExists} "$APPDATA', 'GetUserDefaultUILanguage', 'StrCpy $LANGUAGE ${LANG_ENGLISH}', 'StrCpy $LANGUAGE ${LANG_TURKISH}'].map((x) => f.indexOf(x));
    expect(sira.every((i) => i >= 0), JSON.stringify(sira)).toBe(true);
    expect(sira).toEqual([...sira].sort((a, b) => a - b));
    // Aranan metin sunucunun yazdığı biçim ve uzunluk
    expect(EN).toContain('"dil":"en"');
    expect('"dil":"en"').toHaveLength(10);
    expect(f).toContain('StrCpy $3 $1 10 $2');
    const kaldir = arasi('Function un.onInit', 'FunctionEnd');
    expect(kaldir.indexOf('StrCpy $LANGUAGE ${LANG_TURKISH}')).toBeLessThan(kaldir.indexOf('StrCpy $LANGUAGE ${LANG_ENGLISH}'));
    expect(kaldir).toContain('FileOpen $9 "$INSTDIR\\app\\dil.txt" r');
  });
});
