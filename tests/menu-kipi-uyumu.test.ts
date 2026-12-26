import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { MENU_KIP_SEVIYESI, MENU_KIPLERI, UYGULANAN_KIPLER } from '@shared/panel-menu';
import { bilinmeyenKipler, gerekenKipler, kipEngeliNotu, kipListesi, kipSeviyesi } from '@shared/menu-kipi-uyumu';
import { type Harness, startApp } from './harness';
import { nsiTurkcesi } from './kurulum-metni';
import { kalem, PANEL_ADRESI, type SahteMenuPaneli, sahteMenuPaneli } from './sahte-panel-menu';

/**
 * MO-51a: menüsü Asil yönetim panelinden gelen kasa (kip `karma` ya da `panel`) o kipi bilmeyen sürüme inmez
 * (shared/menu-kipi-uyumu.ts). Güncelleyicinin akışı tests/guncelleme.test.ts'de ("menünün kaynağı"); burada kuralın iki
 * kopyasının aynılığı, kanalın manifesti, Merkez, kurulum dosyaları, sunucunun yazdığı kayıt ve açılıştaki güvenli kip.
 * Kip `site` iken (bugün her kasa) hiçbir karar değişmez.
 */
/* eslint-disable @typescript-eslint/no-explicit-any */
type Mod = Record<string, any>;
const root = new URL('../', import.meta.url);
const load = (f: string) => import(/* @vite-ignore */ new URL(`scripts/kasa/windows/kurulum/${f}`, root).href) as Promise<Mod>;
const read = (f: string) => readFileSync(new URL(f, root), 'utf8');
const SHA0 = 'a'.repeat(64);
const BUILD_OLD = 1_795_000_000;
const BUILD_NEW = 1_795_100_000;

describe('kural: iki kopya aynı karar verir', () => {
  const durumlar: [unknown, unknown][] = [
    [undefined, undefined],
    ['site', null],
    ['karma', null],
    ['panel', null],
    ['site', 'karma'],
    ['panel', 'karma'],
    ['panel', 'panel'],
    ['yepyeni-kip', null],
    ['KÖTÜ değer', 'karma'],
    [42, { x: 1 }],
  ];
  const destekler: unknown[] = [undefined, null, [], ['site'], ['site', 'karma'], ['site', 'karma', 'panel'], ['site', 'karma', 'panel', 'yepyeni-kip'], 'panel', [1, 'panel', 'BÜYÜK']];

  const seviyeler: unknown[] = [undefined, null, 0, 1, 2, 3, -1, 1.5, '2', 2_000_000];

  it('gerekenKipler, kipListesi, kipSeviyesi, bilinmeyenKipler ve kasanın notu güncelleyicideki kopyayla aynı', async () => {
    const g = await load('guncelle.mjs');
    for (const v of seviyeler) expect(g.kipSeviyesi(v)).toBe(kipSeviyesi(v));
    for (const [kip, bekleyen] of durumlar) {
      expect(g.gerekenKipler(kip, bekleyen)).toEqual(gerekenKipler(kip, bekleyen));
      for (const d of destekler) {
        expect(g.kipListesi(d)).toEqual(kipListesi(d));
        const gereken = gerekenKipler(kip, bekleyen);
        expect(g.bilinmeyenKipler(gereken, g.kipListesi(d))).toEqual(bilinmeyenKipler(gereken, kipListesi(d)));
        for (const gs of seviyeler) for (const hs of seviyeler) expect(g.bilinmeyenKipler(gereken, g.kipListesi(d), gs, hs)).toEqual(bilinmeyenKipler(gereken, kipListesi(d), gs, hs));
      }
    }
    for (const k of [['panel'], ['karma'], ['karma', 'panel'], ['yepyeni-kip']]) expect(g.kipEngeliNotu('0.4.1 (1)', k)).toBe(kipEngeliNotu('0.4.1 (1)', k));
  });

  it("kip 'site' ya da kayıt yok: gereken kip yok, her sürüm uygun (bugünkü davranış)", () => {
    expect(gerekenKipler(undefined)).toEqual([]);
    expect(gerekenKipler('site', null)).toEqual([]);
    expect(bilinmeyenKipler([], null)).toEqual([]);
    // Alan taşımayan derleme (bu işten önceki) hiçbir kipi bilmez; listede olmayan kip bilinmez
    expect(bilinmeyenKipler(gerekenKipler('panel'), null)).toEqual(['panel']);
    expect(bilinmeyenKipler(gerekenKipler('site', 'karma'), ['site'])).toEqual(['karma']);
    expect(bilinmeyenKipler(gerekenKipler('panel', 'karma'), [...UYGULANAN_KIPLER])).toEqual([]);
    // Kip site iken seviyeye de bakılmaz
    expect(bilinmeyenKipler(gerekenKipler('site'), null, 5, 0)).toEqual([]);
  });

  it('seviye: kip panel iken listeyi taşısa da seviyesi kasadakinden düşük derleme kipi bilmez (yetenek PR\'ı geri alındı)', () => {
    const tam = [...UYGULANAN_KIPLER];
    expect(bilinmeyenKipler(['panel'], tam, 2, 1)).toEqual(['panel']);
    expect(bilinmeyenKipler(['panel', 'karma'], tam, 2, undefined)).toEqual(['panel', 'karma']);
    expect(bilinmeyenKipler(['panel'], tam, 2, 2)).toEqual([]);
    expect(bilinmeyenKipler(['panel'], tam, 2, 3)).toEqual([]);
    // Seviyesiz kayıt (bu sürümden önceki sunucu ya da elle yazılmış) yalnız listeye bakar
    expect(bilinmeyenKipler(['panel'], tam, undefined, 0)).toEqual([]);
  });

  it('güncelleyicinin kip listesi kasanın uyguladığı kiplere, seviyesi kasanın seviyesine bağlı', async () => {
    const g = await load('guncelle.mjs');
    // Panelin isteyebileceği kipler (MENU_KIPLERI) değil, kasanın uyguladıkları (UYGULANAN_KIPLER): K2'de panel sözlükte
    // varken kasa onu `site` okuyordu. Kipi uygulamayı getiren PR geri alınınca liste ve seviye birlikte düşer
    expect(g.MENU_KIPLERI).toEqual([...UYGULANAN_KIPLER]);
    expect(g.MENU_KIP_SEVIYESI).toBe(MENU_KIP_SEVIYESI);
    expect(Number.isInteger(MENU_KIP_SEVIYESI) && MENU_KIP_SEVIYESI >= 1).toBe(true);
    // Kasanın uyguladığı her kip panelin sözlüğünde de var (panelin bilmediği kip uygulanmaz)
    for (const k of UYGULANAN_KIPLER) expect(MENU_KIPLERI).toContain(k);
  });

  it('notlar Türkçe; görünen metinde eski ad yok', () => {
    for (const yer of ['kasa', 'merkez'] as const) {
      const n = kipEngeliNotu('0.4.1', ['panel'], yer);
      expect(n).toMatch(/Asil yönetim panelinden/);
      expect(n).not.toMatch(/lafmaliyet|ladmin/i);
    }
    expect(kipEngeliNotu('0.4.1', ['yepyeni-kip'])).toContain('(yepyeni-kip)');
  });
});

describe('kanal ve güncelleyici: derleme bildiği kipleri söyler', () => {
  it("manifest `menuKipleri` taşır; güncelleyici okur, alan yoksa null (hiçbirini bilmez)", async () => {
    const { manifestFor } = await load('kanal.mjs');
    const { parseManifest, MENU_KIPLERI: kipler } = await load('guncelle.mjs');
    const zip = Buffer.from('yük');
    const m = manifestFor({ build: BUILD_NEW, commit: 'abc', version: '0.4.1', zip, sqlite: '12.11.1' });
    expect(m.menuKipleri).toEqual(kipler);
    expect(m.menuKipSeviyesi).toBe(MENU_KIP_SEVIYESI);
    const url = 'https://a.test/guncelleme/surum.json';
    expect(parseManifest(m, url)).toMatchObject({ menuKipleri: ['site', 'karma', 'panel'], menuKipSeviyesi: MENU_KIP_SEVIYESI });
    const { menuKipleri: _yok, menuKipSeviyesi: _yok2, ...eski } = m;
    expect(parseManifest(eski, url)).toMatchObject({ menuKipleri: null, menuKipSeviyesi: 0 });
    // Biçimsiz alan manifesti düşürmez (yalnız kip bilinmez sayılır)
    expect(parseManifest({ ...m, menuKipleri: 'panel' }, url).menuKipleri).toBeNull();
  });

  it('planUpdate: kip site iken bugünkü kurallar; kip panel iken kipi bilmeyen yeni derleme reddedilir, bilen kurulur', async () => {
    const { planUpdate } = await load('guncelle.mjs');
    const base = { build: BUILD_NEW, version: '0.4.1', menuKipSeviyesi: MENU_KIP_SEVIYESI, node: { version: '24.22.3', abi: '137' }, sqlite: { version: '12.11.1' } };
    const inst = { build: BUILD_OLD, sqlite: '12.11.1', nodeAbi: '137' };
    const nv = '24.22.3';
    // site: alan olsun olmasın yeni derleme kurulur, eski ve aynı derleme kurulmaz (bugünkü kural)
    for (const menuKipleri of [null, ['site']]) {
      expect(planUpdate({ installed: inst, nodeVersion: nv, manifest: { ...base, menuKipleri }, gereken: { kipler: [], seviye: MENU_KIP_SEVIYESI } })).toMatchObject({ build: BUILD_NEW });
      expect(planUpdate({ installed: { ...inst, build: BUILD_NEW }, nodeVersion: nv, manifest: { ...base, menuKipleri }, gereken: { kipler: [], seviye: MENU_KIP_SEVIYESI } })).toBeNull();
    }
    // panel: alanı olmayan (eski kod) ya da panel'i saymayan derleme reddedilir; bilen kurulur
    expect(planUpdate({ installed: inst, nodeVersion: nv, manifest: { ...base, menuKipleri: null }, gereken: { kipler: ['panel'], seviye: MENU_KIP_SEVIYESI } })).toBeNull();
    expect(planUpdate({ installed: inst, nodeVersion: nv, manifest: { ...base, menuKipleri: ['site', 'karma'] }, gereken: { kipler: ['panel'], seviye: MENU_KIP_SEVIYESI } })).toBeNull();
    expect(planUpdate({ installed: inst, nodeVersion: nv, manifest: { ...base, menuKipleri: ['site', 'karma', 'panel'] }, gereken: { kipler: ['panel'], seviye: MENU_KIP_SEVIYESI } })).toMatchObject({ build: BUILD_NEW });
    // Daha yeni numaralı ama kipin uygulanışını değiştiren PR'ı geri alınmış derleme (liste aynı, seviye düşük) reddedilir
    const geriAlinmis = { ...base, menuKipleri: ['site', 'karma', 'panel'], menuKipSeviyesi: 1 };
    expect(planUpdate({ installed: inst, nodeVersion: nv, manifest: geriAlinmis, gereken: { kipler: ['panel'], seviye: 2 } })).toBeNull();
    expect(planUpdate({ installed: inst, nodeVersion: nv, manifest: geriAlinmis, gereken: { kipler: [], seviye: 2 } })).toMatchObject({ build: BUILD_NEW });
    // Eski derleme kip bilse de kurulmaz (inme yok: bugünkü kural)
    expect(planUpdate({ installed: { ...inst, build: BUILD_NEW + 1 }, nodeVersion: nv, manifest: { ...base, menuKipleri: ['site', 'karma', 'panel'] }, gereken: { kipler: ['panel'], seviye: MENU_KIP_SEVIYESI } })).toBeNull();
  });
});

describe('Merkez: kipi bilmeyen son sürüm dükkâna gönderilmez', () => {
  const rel = (menuKipleri?: string[] | null, menuKipSeviyesi?: number) => ({ version: '0.4.1', build: 3000, date: '', not: null, ...(menuKipleri !== undefined ? { menuKipleri } : {}), ...(menuKipSeviyesi !== undefined ? { menuKipSeviyesi } : {}) });
  const base = { id: 'c'.repeat(24), key: '', ad: 'Marina', createdAt: 0, lastSeen: null, surum: '0.4.0', build: 2000, gunAcik: null, lisans: { durum: 'aktif' as const }, hedef: null, gonderildi: null, guncelleme: null, kesinHedef: true };

  it("kip site (ya da eski kasa: alan yok): bugünkü gibi istenir, hedef kanalın sonu, satır 'gönderilmedi' der", async () => {
    const { updateAskFor, targetFor, installView } = await import('../api/_merkez');
    for (const gerekenKipler of [undefined, []]) {
      const i = { ...base, mod: 'elle' as const, gerekenKipler };
      for (const r of [rel(), rel(null), rel(['site', 'karma', 'panel'])]) {
        expect(updateAskFor(i, r)).toBe('istendi');
        expect(targetFor({ ...i, mod: 'otomatik' }, r)).toBe(3000);
        expect(installView(i, r, 0)).toMatchObject({ bekleyen: true, kipEngeli: null });
      }
    }
    expect(updateAskFor({ ...base, build: 3000 }, rel())).toBe('guncel');
  });

  it("kip panel: kipi bilmeyen son sürüm istenmez, hedef olmaz, satırda Türkçe not; bilen sürüm bugünkü gibi", async () => {
    const { updateAskFor, targetFor, installView } = await import('../api/_merkez');
    const i = { ...base, mod: 'elle' as const, gerekenKipler: ['panel'] };
    for (const r of [rel(), rel(null), rel(['site', 'karma'])]) {
      expect(updateAskFor(i, r)).toBe('kip');
      // Otomatik dükkân kurulu derlemesinde kalır; elle dükkâna gönderilmiş son sürüm de hedef olmaz
      expect(targetFor({ ...i, mod: 'otomatik' }, r)).toBe(2000);
      expect(targetFor({ ...i, hedef: 3000 }, r)).toBe(2000);
      // Başka bir gönderilmiş derleme kalır (kasa kendisi de denetler)
      expect(targetFor({ ...i, hedef: 2500 }, r)).toBe(2500);
      const v = installView(i, r, 0);
      expect(v.bekleyen).toBe(false);
      expect(v.kipEngeli).toBe('Son sürüm 0.4.1 menünün Asil yönetim panelinden alınmasını bilmiyor; bu dükkânın menüsü bozulmasın diye o sürüm gönderilmez. Daha yeni bir sürüm çıkınca gönderilebilir');
    }
    const ok = rel(['site', 'karma', 'panel']);
    expect(updateAskFor(i, ok)).toBe('istendi');
    expect(targetFor({ ...i, mod: 'otomatik' }, ok)).toBe(3000);
    expect(installView(i, ok, 0)).toMatchObject({ bekleyen: true, kipEngeli: null });
    // Kurulu derleme kanalın sonuysa not yok (güncel)
    expect(installView({ ...i, build: 3000 }, rel(null), 0).kipEngeli).toBeNull();
  });

  it('kip panel: listeyi taşıyan ama seviyesi kasadakinden düşük son sürüm (yetenek PR\'ı geri alınmış) gönderilmez', async () => {
    const { updateAskFor, targetFor, installView, kipEngeliFor } = await import('../api/_merkez');
    const tam = ['site', 'karma', 'panel'];
    const i = { ...base, mod: 'elle' as const, gerekenKipler: ['panel'], menuKipSeviyesi: 2 };
    for (const r of [rel(tam, 1), rel(tam)]) {
      expect(kipEngeliFor(i, r)).toEqual(['panel']);
      expect(updateAskFor(i, r)).toBe('kip');
      expect(targetFor({ ...i, mod: 'otomatik' }, r)).toBe(2000);
      expect(installView(i, r, 0).kipEngeli).toMatch(/gönderilmez/);
    }
    expect(updateAskFor(i, rel(tam, 2))).toBe('istendi');
    // Kip site: seviye fark etmez
    expect(updateAskFor({ ...i, gerekenKipler: [] }, rel(tam, 1))).toBe('istendi');
  });

  it('gönderimden sonra ortaya çıkan kip engeli: satır "Gönderildi" demez (kasa o sürümü kurmaz)', async () => {
    const { installView } = await import('../api/_merkez');
    const gonderilmis = { ...base, mod: 'elle' as const, hedef: 3000, gonderildi: 1_000, guncelleme: { durum: 'guncel', mesaj: '', yeni: null } };
    // Kip site iken gönderimin adımı görünür (bugünkü)
    expect(installView({ ...gonderilmis, gerekenKipler: [] }, rel(null), 2_000).gonderim).toMatchObject({ etiket: expect.stringMatching(/^Gönderildi /) });
    // Panel gönderimden sonra geçiş dönemini açtı: adım yok, neden kipEngeli'de
    const v = installView({ ...gonderilmis, gerekenKipler: ['karma'] }, rel(null), 2_000);
    expect(v.gonderim).toBeNull();
    expect(v.kipEngeli).toMatch(/gönderilmez/);
    // Başka (kasanın kurabileceği) bir derleme gönderilmişse onun adımı kalır
    expect(installView({ ...gonderilmis, hedef: 2500, gerekenKipler: ['karma'] }, rel(null), 2_000).gonderim).toMatchObject({ etiket: expect.stringMatching(/^Gönderildi /) });
  });

  it('nabız gerekenKipler saklar; "Şimdi güncelle" ve gönderim kipi bilmeyen sürümü yazmaz, sayısını döner', async () => {
    const { merkez, installIdFor } = await import('../api/_merkez');
    const store = new Map<string, string>();
    const sets = new Map<string, Set<string>>();
    const redis = async (...cmd: (string | number)[]) => {
      const [c, k, ...rest] = cmd.map(String);
      if (c === 'GET') return store.get(k!) ?? null;
      if (c === 'MGET') return [k!, ...rest].map((x) => store.get(x) ?? null);
      if (c === 'SET') {
        if (rest.includes('NX') && store.has(k!)) return null;
        store.set(k!, rest[0]!);
        return 'OK';
      }
      if (c === 'SMEMBERS') return [...(sets.get(k!) ?? [])];
      if (c === 'SADD') sets.set(k!, new Set([...(sets.get(k!) ?? []), ...rest]));
      return 1;
    };
    const key = 'k'.repeat(40);
    const id = installIdFor(key);
    const { REDIS_ONEKI } = await import('@shared/eski-adlar');
    store.set(`${REDIS_ONEKI}merkez:kurulum:${id}`, JSON.stringify({ ...base, id, key, mod: 'elle' }));
    sets.set(`${REDIS_ONEKI}merkez:kurulumlar`, new Set([id]));
    let release: ReturnType<typeof rel> = rel(null);
    const deps = { redis, verify: () => true, signedShared: () => true, admin: async () => true, demo: false, fetchRelease: async () => release, now: () => 1_000 };
    const nabiz = async (body: unknown) => {
      const raw = JSON.stringify(body);
      const req = new Request('https://m.test/api/merkez/nabiz', { method: 'POST', headers: { 'x-laf-kurulum': id }, body: raw });
      return (await (await merkez(req, new URL(req.url), 'merkez/nabiz', deps)).json()) as Record<string, unknown>;
    };
    const panelden = async (path: string) => {
      const req = new Request(`https://m.test/api/uzaktan?yol=${path}`, { method: 'POST', body: JSON.stringify({ ids: [id] }) });
      return (await (await merkez(req, new URL(req.url), path, deps)).json()) as Record<string, unknown>;
    };
    expect(await nabiz({ surum: '0.4.0', build: 2000, kesinHedef: true, gerekenKipler: ['panel', 'KÖTÜ'], menuKipSeviyesi: MENU_KIP_SEVIYESI })).toMatchObject({ ok: true, hedef: 2000 });
    expect(JSON.parse(store.get(`${REDIS_ONEKI}merkez:durum:${id}`)!)).toMatchObject({ gerekenKipler: ['panel'], menuKipSeviyesi: MENU_KIP_SEVIYESI });
    expect(await panelden('merkez/simdi-guncelle')).toMatchObject({ istenen: 0, guncel: 0, kipEngeli: 1 });
    expect(await panelden('merkez/gonder')).toMatchObject({ gonderilen: 0, kipEngeli: 1 });
    expect(JSON.parse(store.get(`${REDIS_ONEKI}merkez:kurulum:${id}`)!)).toMatchObject({ hedef: null });
    // Kanala kipi bilen sürüm gelince bugünkü gibi
    // Listeyi taşıyan ama seviyesi kasadakinden düşük (alan yok) sürüm de gönderilmez
    release = rel(['site', 'karma', 'panel']);
    expect(await panelden('merkez/gonder')).toMatchObject({ gonderilen: 0, kipEngeli: 1 });
    release = rel(['site', 'karma', 'panel'], MENU_KIP_SEVIYESI);
    expect(await panelden('merkez/gonder')).toMatchObject({ gonderilen: 1, kipEngeli: 0 });
    expect(await nabiz({ surum: '0.4.0', build: 2000, kesinHedef: true, gerekenKipler: ['panel'], menuKipSeviyesi: MENU_KIP_SEVIYESI })).toMatchObject({ hedef: 3000 });
    // Eski kasa alanı göndermez: kısıt yok
    release = rel(null);
    expect(await nabiz({ surum: '0.4.0', build: 2000, kesinHedef: true })).toMatchObject({ hedef: 3000 });
  });
});

describe('kurulum dosyaları da sorar', () => {
  it('asilpos.nsi: derleme kip listesini alır, veri klasöründeki kaydı okur, bilinmeyen kipte kurmadan çıkar', () => {
    const nsi = nsiTurkcesi(read('scripts/kasa/windows/kurulum/asilpos.nsi'));
    expect(nsi).toContain('!ifndef MENU_KIPLERI');
    expect(nsi).toContain('!define KOD_MENU_KIPI 7');
    expect(nsi).toContain(`$DATA\\guncelleme\\menu-kipi.json`);
    expect(nsi).toContain('!ifndef MENU_KIP_SEVIYESI');
    expect(nsi).toContain("if ([string]$$k.seviye -match '^[1-9][0-9]{0,5}$$') { $$v = [int]$$k.seviye }");
    expect(nsi).toContain("((',${MENU_KIPLERI},').IndexOf(',' + $$s + ',') -lt 0 -or $$v -gt ${MENU_KIP_SEVIYESI})) { exit ${KOD_MENU_KIPI} }");
    expect(nsi).toMatch(/MessageBox MB_ICONEXCLAMATION "Bu kasa menüyü Asil yönetim panelinden alıyor;[^"]*" \/SD IDOK\s+SetErrorLevel \$\{KOD_MENU_KIPI\}\s+Abort/);
    // "Daha yeni kurulu" denetiminden sonra
    expect(nsi.indexOf('KOD_MENU_KIPI}')).toBeGreaterThan(nsi.indexOf('SetErrorLevel ${KOD_YENISI_KURULU}'));
    expect(read('scripts/kasa/windows/kurulum/derle.mjs')).toContain("`-DMENU_KIPLERI=${MENU_KIPLERI.join(',')}`, `-DMENU_KIP_SEVIYESI=${MENU_KIP_SEVIYESI}`");
  });

  it('siteden kurulum: gömülü ve kanaldan okunan sürüm kip listesini taşır, kayıt okunur', async () => {
    const { webInstaller } = await load('web-kurucu.mjs');
    const { manifestFor } = await load('kanal.mjs');
    const m = manifestFor({ build: BUILD_NEW, commit: 'abc', version: '0.4.1', zip: Buffer.from('y'), sqlite: '12.11.1' });
    const files = { 'a.txt': Buffer.from('x') };
    const template = read('scripts/kasa/windows/kurulum/web-kurucu.ps1');
    const gomulu = webInstaller({ manifest: m, files, template });
    expect(gomulu).toContain("menuKipleri = ',site,karma,panel,'");
    expect(gomulu).toContain(`menuKipSeviyesi = [int]${MENU_KIP_SEVIYESI}`);
    const { menuKipleri: _yok, menuKipSeviyesi: _yok2, ...eski } = m;
    const eskiGomulu = webInstaller({ manifest: { ...eski, node: { ...m.node, sha256: SHA0 } }, files, template });
    expect(eskiGomulu).toContain("menuKipleri = ',,'");
    expect(eskiGomulu).toContain('menuKipSeviyesi = [int]0');
    expect(template).toContain("menuKipSeviyesi = $(if ([string]$m.menuKipSeviyesi -match '^[1-9][0-9]{0,5}$') { [int]$m.menuKipSeviyesi } else { 0 })");
    expect(template).toContain("-or $v -gt [int]$Surum.menuKipSeviyesi)) { return $s }");
    expect(template).toContain("menuKipleri = (',' + ((@($m.menuKipleri) | Where-Object { $_ -is [string] }) -join ',') + ',')");
    expect(template).toContain("(Join-Path $Veri 'guncelleme\\menu-kipi.json')");
    expect(template.indexOf('if (MenuKipiEngeli)')).toBeGreaterThan(template.indexOf('$kuruluDerleme -gt [long]$Surum.build'));
    expect(template.indexOf('if (MenuKipiEngeli)')).toBeLessThan(template.indexOf('# ─── İndir ve doğrula'));
  });
});

// ─── Sunucu: kayıt dosyası ve açılıştaki güvenli kip ─────────────────────────

const ANAHTAR = 'u'.repeat(44);
let h: Harness;
let panel: SahteMenuPaneli;
let client: typeof import('../server/db/client');
let pm: typeof import('../server/sync/panel-menu');
let settings: typeof import('../server/lib/settings');
let dataDir = '';
let saatMs = Date.now();
const saat = () => (saatMs += 61_000);
const yedek = async () => '/yedekler/asilpos-menu-kaynagi-oncesi-20261201-0900.db';
const dosya = () => JSON.parse(readFileSync(join(dataDir, 'guncelleme', 'menu-kipi.json'), 'utf8')) as { kip: string; bekleyen: string | null; seviye: number };
const bekle = () => new Promise((r) => setTimeout(r, 10));

describe('sunucu: menünün kaynağı veri klasörüne yazılır, tanınmayan kipte menü değişmez', () => {
  beforeAll(async () => {
    panel = sahteMenuPaneli({ anahtar: ANAHTAR, hiz: 100_000 });
    vi.stubGlobal('fetch', panel.fetch);
    h = await startApp();
    client = await import('../server/db/client');
    const { env } = await import('../server/env');
    Object.assign(env, { lafmaliyetUrl: PANEL_ADRESI, lafmaliyetToken: ANAHTAR });
    dataDir = env.dataDir;
    pm = await import('../server/sync/panel-menu');
    settings = await import('../server/lib/settings');
  }, 60_000);
  afterAll(() => {
    vi.unstubAllGlobals();
    h?.cleanup();
  });
  beforeEach(() => {
    client.db.delete(client.schema.syncState).where(eq(client.schema.syncState.key, 'panel.menu')).run();
    pm.resetPanelMenu();
    pm.resetMenuKipiDosyasi();
    Object.assign(panel, { kaynak: 'site', menuAlani: true, menuUcu: true, zorla: null, ag: false, anahtar: ANAHTAR, sube: 'marina' });
    panel.items = [kalem('184', 'Etkinlik bileti', 25000)];
    panel.istekler.length = 0;
  });

  it("açılışta kayıt yazılır (kip site); bekleyen ve uygulanan kip değişince yeniden", async () => {
    pm.menuKipiDosyasi();
    // Bu sürümün kip seviyesi de yazılır: kip site değilken seviyesi düşük sürüm kurulmaz
    expect(dosya()).toEqual(expect.objectContaining({ kip: 'site', bekleyen: null, seviye: MENU_KIP_SEVIYESI }));
    expect(pm.panelMenuGerekenKipler()).toEqual([]);
    // Panel geçiş dönemini açtı, gün açık: bekler (bekleyen yazılır)
    const { pullConnections } = await import('../server/sync/baglanti-dagitim');
    await h.ok('kasa', 'POST', '/cash/day/open', { openingCash: 0 }).catch(() => undefined);
    panel.kaynak = 'karma';
    await pullConnections();
    await bekle();
    expect(dosya()).toMatchObject({ kip: 'site', bekleyen: 'karma' });
    expect(pm.panelMenuGerekenKipler()).toEqual(['karma']);
    // Gün kapanınca uygulanır
    client.db.update(client.schema.businessDays).set({ closedAt: Date.now() }).run();
    expect(await pm.panelKipUygula({ backup: yedek, now: saat() })).toBe(true);
    await bekle();
    expect(dosya()).toMatchObject({ kip: 'karma', bekleyen: null });
    expect(pm.panelMenuGerekenKipler()).toEqual(['karma']);
  });

  it('tanınmayan kayıt (daha yeni sürümden inilmiş): güvenli kip, istek yok, kip değişmez, kart söyler', async () => {
    settings.setSyncState('panel.menu', { kip: 'yepyeni-kip', alan: true, isaret: '9.0', bekleyen: 'karma' });
    expect(pm.panelMenuKaydiKipi()).toBe('panel'); // site eşitlemesi dar kalır
    expect(pm.panelUrunleriKasada()).toBe(false); // panelden gelen ürünler kasada kilitli
    expect(pm.panelMenuGerekli(saat())).toBeNull();
    expect(await pm.panelMenuEsitle({ now: saat() })).toEqual({ durum: 'atlandi' });
    // Gün kapalıyken bekleyen kip uygulanmaz; panel site dese de kayıt değişmez
    client.db.update(client.schema.businessDays).set({ closedAt: Date.now() }).run();
    expect(await pm.panelKipUygula({ backup: yedek, now: saat() })).toBe(false);
    pm.panelMenuHaber({ ok: true, menu: { isaret: '9.1', kaynak: 'site' } }, saat());
    expect(settings.getSyncState<Record<string, unknown>>('panel.menu')).toMatchObject({ kip: 'yepyeni-kip', istenen: 'site' });
    await expect(pm.menuyuSitedenAl({ kim: 'Patron', backup: yedek })).rejects.toMatchObject({ code: 'bilinmeyen_kip' });
    expect(panel.menuIstekleri()).toHaveLength(0);
    const kart = pm.panelMenuDurumu();
    expect(kart.kipHata).toMatch(/bu sürümün tanımadığı bir değerde \(yepyeni-kip\).*güvenli kipte/);
    // Güncelleyici için kayıt: yeni sürüm de bu kipi bilmeli
    expect(pm.panelMenuGerekenKipler()).toEqual(['yepyeni-kip', 'karma']);
    pm.menuKipiDosyasi();
    expect(dosya()).toMatchObject({ kip: 'yepyeni-kip', bekleyen: 'karma' });
  });

  it('kayıt yazılamazsa (disk) sunucu durmaz', async () => {
    const { writeMenuKipi } = await import('../server/lib/surum');
    expect(writeMenuKipi({ kip: 'panel', bekleyen: null, seviye: MENU_KIP_SEVIYESI }, join(dataDir, 'guncelleme', 'menu-kipi.json', 'olmaz'))).toBe(false);
    expect(existsSync(join(dataDir, 'guncelleme', 'menu-kipi.json'))).toBe(true);
  });
});
