import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { tr } from '@shared/dil';
import { gerekenProfilSeviyesi, PROFIL_SEVIYESI, profilEngeli, profilEngeliNotu, profilOku, profilSeviyesi, type SubeProfili, VARSAYILAN_PROFIL } from '@shared/profil';
import { type DonusKasasi, donusDenetimleri, donusEngeli, kalmaEngeli, type SurumKaydi, surumListesiOku, uzaktanSurumBilgisi } from '@shared/surum-donusu';
import { type Harness, startApp } from './harness';
import { nsiTurkcesi } from './kurulum-metni';

/**
 * Profil seviyesi (KP-4 ikinci parça; docs/03-ENTEGRASYON.md §4f "Şube profilini bilmeyen sürüme inilmez"): profili
 * varsayılan olmayan kasa profilini uygulayamayan derlemeye dönmez, onu kurmaz, Merkez'den almaz. "Menü kipini bilmeyen
 * sürüme inilmez"in (tests/menu-kipi-uyumu.test.ts) eşi. Güncelleyicinin akışı tests/guncelleme.test.ts'de ("şube profili"),
 * güncelleyicinin dönüşü tests/geri-donus.test.ts'de; burada kuralın iki kopyası, kanalın manifesti, Merkez, dönüş
 * denetimi, kurulum dosyaları ve sunucunun yazdığı kayıt. Profili varsayılan olan kasada (bugünkü her Türkiye kasası)
 * hiçbir karar değişmez.
 */
/* eslint-disable @typescript-eslint/no-explicit-any */
type Mod = Record<string, any>;
const root = new URL('../', import.meta.url);
const load = (f: string) => import(/* @vite-ignore */ new URL(`scripts/kasa/windows/kurulum/${f}`, root).href) as Promise<Mod>;
const read = (f: string) => readFileSync(new URL(f, root), 'utf8');
const SHA0 = 'a'.repeat(64);
const BUILD_OLD = 1_795_000_000;
const BUILD_NEW = 1_795_100_000;

const KE = { v: 1, ulke: 'KE', isTuru: 'perakende', sektor: 'ev_yasam', paraBirimi: 'KES', yerel: 'en-KE', kesir: 0, dil: 'en', vergi: { varsayilan: 'B', kodlar: [{ kod: 'B', oran: 16 }, { kod: 'C', oran: 0 }] }, ozellikler: ['barkod'] };
/** Profili bir kez düzenlenmiş şube varsayılana dönünce panelin açıkça gönderdiği profil */
const ACIK_VARSAYILAN = { v: 1, ulke: 'TR', isTuru: 'kafe', paraBirimi: 'TRY', yerel: 'tr-TR', kesir: 2, dil: 'tr', ozellikler: ['garson', 'masa'] };
const oku = (ham: unknown): SubeProfili => {
  const r = profilOku(ham);
  if (r.durum !== 'gecerli') throw new Error(r.durum);
  return r.profil;
};
const SEVIYELER: unknown[] = [undefined, null, 0, 1, 2, 3, -1, 1.5, '2', 2_000_000];

describe('kural: iki kopya aynı karar verir', () => {
  it('profilSeviyesi, profilEngeli ve kasanın notu güncelleyicideki kopyayla aynı; sabit aynı', async () => {
    const g = await load('guncelle.mjs');
    expect(g.PROFIL_SEVIYESI).toBe(PROFIL_SEVIYESI);
    expect(Number.isInteger(PROFIL_SEVIYESI) && PROFIL_SEVIYESI >= 1).toBe(true);
    for (const v of SEVIYELER) expect(g.profilSeviyesi(v)).toBe(profilSeviyesi(v));
    for (const gs of SEVIYELER) for (const hs of SEVIYELER) expect(g.profilEngeli(gs, hs)).toBe(profilEngeli(gs, hs));
    expect(g.profilEngeliNotu('0.4.1 (1)')).toBe(profilEngeliNotu('0.4.1 (1)'));
  });

  it('profili varsayılan (ya da hiç gelmemiş) kasada gereken seviye 0: hiçbir hedef engellenmez', () => {
    expect(gerekenProfilSeviyesi(null)).toBe(0);
    expect(gerekenProfilSeviyesi(undefined, null)).toBe(0);
    expect(gerekenProfilSeviyesi(VARSAYILAN_PROFIL, VARSAYILAN_PROFIL)).toBe(0);
    // Panelin açıkça gönderdiği varsayılan (kafenin özellik kümesiyle) de varsayılandır
    expect(gerekenProfilSeviyesi(oku(ACIK_VARSAYILAN))).toBe(0);
    for (const hs of SEVIYELER) expect(profilEngeli(0, hs)).toBe(false);
    for (const hs of SEVIYELER) expect(profilEngeli(undefined, hs)).toBe(false);
  });

  it('profilli kasa: uygulanan ya da bekleyen profil varsayılan değilse bu sürümün seviyesi; alansız ve düşük seviyeli hedef engellenir', () => {
    expect(gerekenProfilSeviyesi(oku(KE))).toBe(PROFIL_SEVIYESI);
    expect(gerekenProfilSeviyesi(null, oku(KE))).toBe(PROFIL_SEVIYESI);
    expect(gerekenProfilSeviyesi(oku(KE), VARSAYILAN_PROFIL)).toBe(PROFIL_SEVIYESI);
    expect(profilEngeli(1, undefined)).toBe(true);
    expect(profilEngeli(1, 0)).toBe(true);
    expect(profilEngeli(2, 1)).toBe(true);
    expect(profilEngeli(1, 1)).toBe(false);
    expect(profilEngeli(1, 2)).toBe(false);
  });

  it('notlar Türkçe; eski ad ya da iç alan adı geçmez', () => {
    for (const yer of ['kasa', 'merkez'] as const) {
      const n = profilEngeliNotu('0.4.1', yer);
      expect(n).toMatch(/şube profilini \(ülke, para birimi, vergi\) bilmiyor/);
      expect(n).not.toMatch(/lafmaliyet|ladmin|profilSeviyesi|PROFIL/);
    }
  });
});

describe('kanal ve güncelleyici: derleme profil seviyesini söyler', () => {
  it('manifest `profilSeviyesi` taşır; güncelleyici okur, alan yoksa 0', async () => {
    const { manifestFor } = await load('kanal.mjs');
    const { parseManifest } = await load('guncelle.mjs');
    const m = manifestFor({ build: BUILD_NEW, commit: 'abc', version: '0.4.1', zip: Buffer.from('yük'), sqlite: '12.11.1' });
    expect(m.profilSeviyesi).toBe(PROFIL_SEVIYESI);
    const url = 'https://a.test/guncelleme/surum.json';
    expect(parseManifest(m, url).profilSeviyesi).toBe(PROFIL_SEVIYESI);
    const { profilSeviyesi: _yok, ...eski } = m;
    expect(parseManifest(eski, url).profilSeviyesi).toBe(0);
    // Biçimsiz alan manifesti düşürmez (yalnız seviye 0 sayılır)
    expect(parseManifest({ ...m, profilSeviyesi: 'bir' }, url).profilSeviyesi).toBe(0);
    // Kanalın sürüm listesi de (önceki sürüme dönüş, Uzaktan)
    const liste = surumListesiOku({ v: 1, surumler: [{ ...m }, { ...eski, build: BUILD_OLD }] });
    expect(liste!.surumler.map((s) => s.profilSeviyesi)).toEqual([PROFIL_SEVIYESI, 0]);
  });

  it('planUpdate: profilsiz kasada alan olsun olmasın kurulur; profilli kasada alansız ve düşük seviyeli reddedilir, eşit ve yüksek kurulur', async () => {
    const { planUpdate } = await load('guncelle.mjs');
    const base = { build: BUILD_NEW, version: '0.4.1', menuKipleri: ['site', 'karma', 'panel'], menuKipSeviyesi: 1, node: { version: '24.22.3', abi: '137' }, sqlite: { version: '12.11.1' } };
    const inst = { build: BUILD_OLD, sqlite: '12.11.1', nodeAbi: '137' };
    const plan = (profil: number | undefined, profilSeviyesi?: number) =>
      planUpdate({ installed: inst, nodeVersion: '24.22.3', manifest: { ...base, ...(profilSeviyesi !== undefined ? { profilSeviyesi } : {}) }, gereken: { kipler: [], seviye: 1 }, ...(profil !== undefined ? { profil } : {}) });
    for (const profil of [undefined, 0]) for (const s of [undefined, 0, 1, 2]) expect(plan(profil, s)).toMatchObject({ build: BUILD_NEW });
    expect(plan(1)).toBeNull();
    expect(plan(1, 0)).toBeNull();
    expect(plan(2, 1)).toBeNull();
    expect(plan(1, 1)).toMatchObject({ build: BUILD_NEW });
    expect(plan(1, 2)).toMatchObject({ build: BUILD_NEW });
  });

  it('readProfil: dosya yoksa, bozuksa ya da seviye 0 ise 0; varsa seviyesi', async () => {
    const { mkdtempSync, mkdirSync, writeFileSync, rmSync } = await import('node:fs');
    const { tmpdir } = await import('node:os');
    const { readProfil } = await load('guncelle.mjs');
    const home = mkdtempSync(join(tmpdir(), 'asilpos-profil-'));
    try {
      expect(readProfil(home)).toBe(0);
      mkdirSync(join(home, 'guncelleme'));
      const yaz = (t: string) => writeFileSync(join(home, 'guncelleme', 'profil.json'), t);
      yaz('{bozuk');
      expect(readProfil(home)).toBe(0);
      yaz(JSON.stringify({ seviye: 0 }));
      expect(readProfil(home)).toBe(0);
      yaz(JSON.stringify({ seviye: 3, at: 'x' }));
      expect(readProfil(home)).toBe(3);
      // Şubenin dili (docs/10-DIL.md) aynı dosyada: seviye kuralı onu görmez, tanımadığı dilde de durmaz
      yaz(JSON.stringify({ seviye: 3, dil: 'en', at: 'x' }));
      expect(readProfil(home)).toBe(3);
      yaz(JSON.stringify({ seviye: 3, dil: { x: 1 } }));
      expect(readProfil(home)).toBe(3);
      yaz(JSON.stringify({ dil: 'en' }));
      expect(readProfil(home)).toBe(0);
    } finally {
      rmSync(home, { recursive: true, force: true });
    }
  });
});

describe('önceki sürüme dönüş ve "Bu sürümde kalsın": şube profili denetimi', () => {
  const GOC = 1_764_000_000_000;
  const hedef = (over: Partial<SurumKaydi> = {}): SurumKaydi => ({ build: 1_796_000_000, surum: '0.4.1', tarih: '', not: null, ozet: [], goc: { son: GOC, ad: 'x' }, menuKipleri: ['site', 'karma', 'panel'], menuKipSeviyesi: 1, sabitleme: true, ...over });
  const kasa = (over: Partial<DonusKasasi> = {}): DonusKasasi => ({ build: 1_796_200_000, gunAcik: false, gocSon: GOC, gerekenKipler: [], menuKipSeviyesi: 1, merkez: true, ...over });
  const profilSatiri = (h: SurumKaydi, k: DonusKasasi) => donusDenetimleri(h, k, [])!.find((d) => d.kod === 'profil')!;

  it('satır menünün kaynağından sonra, sabitlemeden önce; profilsiz kasada hep geçer', () => {
    const d = donusDenetimleri(hedef(), kasa(), []);
    expect(d.map((x) => x.kod)).toEqual(['surum', 'gun', 'goc', 'kip', 'profil', 'sabitleme']);
    for (const profilSeviyesi of [undefined, 0]) {
      for (const h of [hedef(), hedef({ profilSeviyesi: 0 }), hedef({ profilSeviyesi: 1 })]) {
        const s = profilSatiri(h, kasa(profilSeviyesi !== undefined ? { profilSeviyesi } : {}));
        expect(s).toMatchObject({ ad: 'Şube profili', tamam: true, mesaj: 'Kasa olağan şube profilinde (Türkiye, TL); her sürüm uygun' });
      }
    }
    expect(donusEngeli(donusDenetimleri(hedef(), kasa(), []))).toBeNull();
  });

  it('profilli kasa: alansız ya da düşük seviyeli hedefe dönülmez; eşit ya da yüksek seviyeliye dönülür', () => {
    const k = kasa({ profilSeviyesi: 1 });
    for (const h of [hedef(), hedef({ profilSeviyesi: 0 })]) {
      const s = profilSatiri(h, k);
      expect(s.tamam).toBe(false);
      expect(donusEngeli(donusDenetimleri(h, k, []))).toBe('Bu sürüm şube profilini (ülke, para birimi, vergi) bilmiyor; tutarlar ve vergi yanlış görünmesin diye dönülmez');
    }
    expect(profilSatiri(hedef({ profilSeviyesi: 1 }), kasa({ profilSeviyesi: 2 })).tamam).toBe(false);
    for (const p of [1, 2]) expect(profilSatiri(hedef({ profilSeviyesi: p }), k)).toMatchObject({ tamam: true, mesaj: 'Bu sürüm şube profilini (ülke, para birimi, vergi) biliyor' });
    expect(donusEngeli(donusDenetimleri(hedef({ profilSeviyesi: 1 }), k, []))).toBeNull();
  });

  it('"Bu sürümde kalsın": profilli kasa profili uygulayamayan daha yeni sürümü sabitlemez; profilsiz kasa sabitler', () => {
    const yeni = hedef({ build: 1_796_300_000 });
    expect(kalmaEngeli(yeni, kasa({ profilSeviyesi: 1 }))).toBe('Bu sürüm şube profilini (ülke, para birimi, vergi) bilmiyor; tutarlar ve vergi yanlış görünmesin diye bu sürüme geçilmez');
    expect(kalmaEngeli({ ...yeni, profilSeviyesi: 1 }, kasa({ profilSeviyesi: 1 }))).toBeNull();
    expect(kalmaEngeli(yeni, kasa())).toBeNull();
    expect(kalmaEngeli(yeni, kasa({ profilSeviyesi: 0 }))).toBeNull();
  });

  it("Uzaktan'ın sürüm kartı Merkez kaydındaki `profilSeviyesi`'yle denetler (eski kasa alanı göndermez: engel yok)", () => {
    const liste = { surumler: [hedef()], gocler: [] };
    const kayit = { build: 1_796_200_000, gunAcik: false, gocSon: GOC, gerekenKipler: [], menuKipSeviyesi: 1 };
    expect(uzaktanSurumBilgisi(liste, kayit).surumler[0]!.engel).toBeNull();
    expect(uzaktanSurumBilgisi(liste, { ...kayit, profilSeviyesi: 1 }).surumler[0]!.engel).toMatch(/şube profilini/);
    expect(uzaktanSurumBilgisi({ surumler: [hedef({ profilSeviyesi: 1 })], gocler: [] }, { ...kayit, profilSeviyesi: 1 }).surumler[0]!.engel).toBeNull();
  });
});

describe('Merkez: profili uygulayamayan son sürüm dükkâna gönderilmez', () => {
  const rel = (profilSeviyesi?: number) => ({ version: '0.4.1', build: 3000, date: '', not: null, menuKipleri: ['site', 'karma', 'panel'], menuKipSeviyesi: 1, ...(profilSeviyesi !== undefined ? { profilSeviyesi } : {}) });
  const base = { id: 'c'.repeat(24), key: '', ad: 'Nairobi', createdAt: 0, lastSeen: null, surum: '0.4.0', build: 2000, gunAcik: null, lisans: { durum: 'aktif' as const }, hedef: null, gonderildi: null, guncelleme: null, kesinHedef: true, gerekenKipler: [] as string[], menuKipSeviyesi: 1 };

  it('profilsiz dükkân (seviye 0 ya da eski kasa: alan yok): bugünkü gibi istenir, hedef kanalın sonu', async () => {
    const { updateAskFor, targetFor, installView, profilEngeliFor } = await import('../api/_merkez');
    for (const profilSeviyesi of [undefined, 0]) {
      const i = { ...base, mod: 'elle' as const, ...(profilSeviyesi !== undefined ? { profilSeviyesi } : {}) };
      for (const r of [rel(), rel(0), rel(1)]) {
        expect(profilEngeliFor(i, r)).toBe(false);
        expect(updateAskFor(i, r)).toBe('istendi');
        expect(targetFor({ ...i, mod: 'otomatik' }, r)).toBe(3000);
        expect(installView(i, r, 0)).toMatchObject({ bekleyen: true, kipEngeli: null });
      }
    }
  });

  it('profilli dükkân: alansız ya da düşük seviyeli son sürüm istenmez, hedef olmaz, satırda Türkçe not; bilen sürüm bugünkü gibi', async () => {
    const { updateAskFor, targetFor, installView, requestUpdateNowFor } = await import('../api/_merkez');
    const i = { ...base, mod: 'elle' as const, profilSeviyesi: 1 };
    for (const r of [rel(), rel(0)]) {
      expect(updateAskFor(i, r)).toBe('kip');
      expect(targetFor({ ...i, mod: 'otomatik' }, r)).toBe(2000);
      expect(targetFor({ ...i, hedef: 3000 }, r)).toBe(2000);
      expect(targetFor({ ...i, hedef: 2500 }, r)).toBe(2500);
      const v = installView(i, r, 0);
      expect(v.bekleyen).toBe(false);
      expect(v.kipEngeli).toBe(profilEngeliNotu('0.4.1', 'merkez'));
      // Gönderimden sonra çıkan engel: "Gönderildi" adımı gösterilmez
      expect(installView({ ...i, hedef: 3000, gonderildi: 1_000 }, r, 2_000).gonderim).toBeNull();
    }
    // Menü kipi engeli de varsa önce o söylenir
    expect(installView({ ...i, gerekenKipler: ['panel'] }, { ...rel(), menuKipleri: ['site'] }, 0).kipEngeli).toMatch(/menünün Asil yönetim panelinden/);
    const ok = rel(1);
    expect(updateAskFor(i, ok)).toBe('istendi');
    expect(targetFor({ ...i, mod: 'otomatik' }, ok)).toBe(3000);
    expect(installView(i, ok, 0)).toMatchObject({ bekleyen: true, kipEngeli: null });
    // "Gün sonu al ve güncelle"nin notu (Uzaktan)
    const store = new Map<string, string>();
    const redis = async (...cmd: (string | number)[]) => {
      const [c, k, ...rest] = cmd.map(String);
      if (c === 'MGET') return [k!, ...rest].map((x) => store.get(x) ?? null);
      if (c === 'SET') store.set(k!, rest[0]!);
      return 'OK';
    };
    const { REDIS_ONEKI } = await import('@shared/eski-adlar');
    store.set(`${REDIS_ONEKI}merkez:kurulum:${i.id}`, JSON.stringify(i));
    expect(await requestUpdateNowFor(redis, i.id, 1_000, rel(), null)).toEqual({ sonuc: 'kip', not: profilEngeliNotu('0.4.1', 'merkez') });
  });

  it('nabız `profilSeviyesi` saklar (biçimsiz değer 0); gönderim profili uygulayamayan sürümü yazmaz', async () => {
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
    let release = rel();
    const deps = { redis, verify: () => true, signedShared: () => true, admin: async () => true, demo: false, fetchRelease: async () => release, now: () => 1_000 };
    const nabiz = async (body: unknown) => {
      const req = new Request('https://m.test/api/merkez/nabiz', { method: 'POST', headers: { 'x-laf-kurulum': id }, body: JSON.stringify(body) });
      return (await (await merkez(req, new URL(req.url), 'merkez/nabiz', deps)).json()) as Record<string, unknown>;
    };
    const panelden = async (path: string) => {
      const req = new Request(`https://m.test/api/uzaktan?yol=${path}`, { method: 'POST', body: JSON.stringify({ ids: [id] }) });
      return (await (await merkez(req, new URL(req.url), path, deps)).json()) as Record<string, unknown>;
    };
    const durum = () => JSON.parse(store.get(`${REDIS_ONEKI}merkez:durum:${id}`)!);
    await nabiz({ surum: '0.4.0', build: 2000, kesinHedef: true, profilSeviyesi: 'bir' });
    expect(durum().profilSeviyesi).toBe(0);
    expect(await nabiz({ surum: '0.4.0', build: 2000, kesinHedef: true, profilSeviyesi: PROFIL_SEVIYESI })).toMatchObject({ ok: true, hedef: 2000 });
    expect(durum().profilSeviyesi).toBe(PROFIL_SEVIYESI);
    expect(await panelden('merkez/simdi-guncelle')).toMatchObject({ istenen: 0, kipEngeli: 1 });
    expect(await panelden('merkez/gonder')).toMatchObject({ gonderilen: 0, kipEngeli: 1 });
    release = rel(PROFIL_SEVIYESI);
    expect(await panelden('merkez/gonder')).toMatchObject({ gonderilen: 1, kipEngeli: 0 });
    expect(await nabiz({ surum: '0.4.0', build: 2000, kesinHedef: true, profilSeviyesi: PROFIL_SEVIYESI })).toMatchObject({ hedef: 3000 });
    // Profil varsayılana döndü (seviye 0): alansız sürüm de gider
    release = rel();
    expect(await nabiz({ surum: '0.4.0', build: 2000, kesinHedef: true, profilSeviyesi: 0 })).toMatchObject({ hedef: 3000 });
  });

  it("gönderimin bildirimi `kipEngeli` sayısının iki nedenini de söyler (profil engeli de o sayıya girer)", () => {
    const merkezSayfasi = read('src/pages/MerkezPage.tsx');
    const sentText = merkezSayfasi.slice(merkezSayfasi.indexOf('function sentText'), merkezSayfasi.indexOf('function sentText') + 600);
    // Metin sözlükte (K4)
    expect(sentText).toContain("'merkez.sonuc.kip'");
    expect(tr['merkez.sonuc.kip']).toContain('dükkâna gönderilmedi: son sürüm bu dükkânın menü kaynağını ya da şube profilini bilmiyor');
    expect(`${sentText} ${tr['merkez.sonuc.kip']}`).not.toContain('menünün Asil yönetim panelinden alınmasını bilmiyor');
  });
});

describe('kurulum dosyaları da sorar', () => {
  it('asilpos.nsi: derleme profil seviyesini alır, veri klasöründeki kaydı okur, düşük seviyede kurmadan çıkar (menü kipinden sonra)', () => {
    const nsi = nsiTurkcesi(read('scripts/kasa/windows/kurulum/asilpos.nsi'));
    expect(nsi).toContain('!ifndef PROFIL_SEVIYESI');
    expect(nsi).toContain('!define KOD_PROFIL 8');
    expect(nsi).toContain('${If} ${FileExists} "$DATA\\guncelleme\\profil.json"');
    expect(nsi).toContain("if ([string]$$p.seviye -match '^[1-9][0-9]{0,5}$$' -and [int]$$p.seviye -gt ${PROFIL_SEVIYESI}) { exit ${KOD_PROFIL} }");
    expect(nsi).toMatch(/MessageBox MB_ICONEXCLAMATION "Bu kasanın şube profili \(ülke, para birimi, vergi\) var;[^"]*" \/SD IDOK\s+SetErrorLevel \$\{KOD_PROFIL\}\s+Abort/);
    expect(nsi.indexOf('SetErrorLevel ${KOD_PROFIL}')).toBeGreaterThan(nsi.indexOf('SetErrorLevel ${KOD_MENU_KIPI}'));
    // Çıkış kodları ayrı
    const kodlar = [...nsi.matchAll(/!define (KOD_\w+) (\d+)/g)].map((m) => Number(m[2]));
    expect(new Set(kodlar).size).toBe(kodlar.length);
    expect(read('scripts/kasa/windows/kurulum/derle.mjs')).toContain('`-DMENU_KIP_SEVIYESI=${MENU_KIP_SEVIYESI}`, `-DPROFIL_SEVIYESI=${PROFIL_SEVIYESI}`');
  });

  it('siteden kurulum: gömülü ve kanaldan okunan sürüm profil seviyesini taşır, kayıt menü kipinden sonra okunur', async () => {
    const { webInstaller } = await load('web-kurucu.mjs');
    const { manifestFor } = await load('kanal.mjs');
    const m = manifestFor({ build: BUILD_NEW, commit: 'abc', version: '0.4.1', zip: Buffer.from('y'), sqlite: '12.11.1' });
    const files = { 'a.txt': Buffer.from('x') };
    const template = read('scripts/kasa/windows/kurulum/web-kurucu.ps1');
    expect(webInstaller({ manifest: m, files, template })).toContain(`profilSeviyesi = [int]${PROFIL_SEVIYESI}`);
    const { profilSeviyesi: _yok, ...eski } = m;
    expect(webInstaller({ manifest: { ...eski, node: { ...m.node, sha256: SHA0 } }, files, template })).toContain('profilSeviyesi = [int]0');
    expect(template).toContain("profilSeviyesi = $(if ([string]$m.profilSeviyesi -match '^[1-9][0-9]{0,5}$') { [int]$m.profilSeviyesi } else { 0 })");
    expect(template).toContain("(Join-Path $Veri 'guncelleme\\profil.json')");
    expect(template).toContain("if ([string]$p.seviye -match '^[1-9][0-9]{0,5}$' -and [int]$p.seviye -gt [int]$Surum.profilSeviyesi) { return $true }");
    expect(template.indexOf('if (ProfilEngeli)')).toBeGreaterThan(template.indexOf('if (MenuKipiEngeli)'));
    expect(template.indexOf('if (ProfilEngeli)')).toBeLessThan(template.indexOf('# ─── İndir ve doğrula'));
  });
});

// ─── Sunucu: kayıt dosyası, dönüş girdisi ve nabız ─────────────────────────────

const CLOUD = 'https://merkez.test';
let h: Harness;
let dataDir = '';
let nabizlar: Record<string, unknown>[] = [];
const dosya = () => join(dataDir, 'guncelleme', 'profil.json');
const bekle = () => new Promise((r) => setTimeout(r, 10));

describe('sunucu: profil seviyesi veri klasörüne yazılır, profil varsayılana dönünce silinir', () => {
  beforeAll(async () => {
    h = await startApp();
    const { env } = await import('../server/env');
    Object.assign(env, { merkezUrl: CLOUD, cloudSecret: 's'.repeat(40) });
    dataDir = env.dataDir;
    const realFetch = globalThis.fetch;
    vi.stubGlobal('fetch', async (input: string | URL | Request, init?: RequestInit) => {
      const url = String(input instanceof Request ? input.url : input);
      if (url === `${CLOUD}/api/merkez/kayit`) return Response.json({ ok: true });
      if (url === `${CLOUD}/api/merkez/nabiz`) {
        nabizlar.push(JSON.parse(String(init!.body)) as Record<string, unknown>);
        return Response.json({ ok: true, lisans: { durum: 'aktif' }, mod: 'elle', hedef: null });
      }
      return realFetch(input, init);
    });
  }, 60_000);
  afterAll(() => {
    vi.unstubAllGlobals();
    h?.cleanup();
  });
  beforeEach(async () => {
    const client = await import('../server/db/client');
    client.db.delete(client.schema.syncState).where(eq(client.schema.syncState.key, 'panel.profil')).run();
    (await import('../server/sync/panel-profil')).resetProfilSeviyesiDosyasi();
    nabizlar = [];
  });

  it('profilsiz kasa (bugünkü her Türkiye kasası): dosya yok, dönüş girdisi ve nabız 0', async () => {
    const pp = await import('../server/sync/panel-profil');
    pp.profilSeviyesiDosyasi();
    expect(existsSync(dosya())).toBe(false);
    const { donusKasasi } = await import('../server/sync/surum-donusu');
    expect(donusKasasi(true).profilSeviyesi).toBe(0);
    const { merkezBeat } = await import('../server/sync/merkez');
    expect(await merkezBeat()).toBe(true);
    expect(nabizlar.at(-1)).toMatchObject({ profilSeviyesi: 0 });
  });

  it('profil gelince (gün kapalı) dosya bu sürümün seviyesiyle yazılır; dönüş girdisi ve nabız da söyler', async () => {
    const pp = await import('../server/sync/panel-profil');
    expect(pp.profilHaber(KE)).toBe('uygulandi');
    await bekle();
    expect(JSON.parse(readFileSync(dosya(), 'utf8'))).toMatchObject({ seviye: PROFIL_SEVIYESI });
    const { donusKasasi } = await import('../server/sync/surum-donusu');
    expect(donusKasasi(true).profilSeviyesi).toBe(PROFIL_SEVIYESI);
    const { merkezBeat } = await import('../server/sync/merkez');
    expect(await merkezBeat()).toBe(true);
    expect(nabizlar.at(-1)).toMatchObject({ profilSeviyesi: PROFIL_SEVIYESI });
    // Güncelleyici aynı dosyayı okur
    const { readProfil } = await load('guncelle.mjs');
    expect(readProfil(dataDir)).toBe(PROFIL_SEVIYESI);
  });

  it('panel varsayılana dönünce (açık varsayılan) kayıt boşalır, dosya silinir: hiçbir şey engellenmez', async () => {
    const pp = await import('../server/sync/panel-profil');
    pp.profilHaber(KE);
    await bekle();
    expect(existsSync(dosya())).toBe(true);
    expect(pp.profilHaber(ACIK_VARSAYILAN)).toBe('uygulandi');
    await bekle();
    expect(existsSync(dosya())).toBe(false);
    const { readProfil } = await load('guncelle.mjs');
    expect(readProfil(dataDir)).toBe(0);
  });

  it('gün açıkken gelen (bekleyen) varsayılan dışı profil de seviyeyi gerektirir (gün kapanınca uygulanacak)', async () => {
    const pp = await import('../server/sync/panel-profil');
    const client = await import('../server/db/client');
    await h.ok('kasa', 'POST', '/cash/day/open', { openingCash: 0 }).catch(() => undefined);
    try {
      expect(pp.profilHaber(KE)).toBe('bekliyor');
      await bekle();
      const ham = readFileSync(dosya(), 'utf8');
      expect(JSON.parse(ham)).toMatchObject({ seviye: PROFIL_SEVIYESI });
      // Bekleyen profilin dili uygulanınca yazılır; değişmeyen kayıt yeniden yazılmaz
      expect(JSON.parse(ham)).not.toHaveProperty('dil');
      await bekle();
      pp.profilSeviyesiDosyasi();
      expect(readFileSync(dosya(), 'utf8')).toBe(ham);
    } finally {
      client.db.update(client.schema.businessDays).set({ closedAt: Date.now() }).run();
    }
  });

  it('uygulanan profilin dili Türkçe değilse dosyada `dil` var; Türkçe dilli profilde alan hiç yok', async () => {
    const pp = await import('../server/sync/panel-profil');
    pp.profilHaber(KE);
    await bekle();
    const ham = readFileSync(dosya(), 'utf8');
    expect(ham).toMatch(new RegExp(`^\\{"seviye":${PROFIL_SEVIYESI},"dil":"en","at":"[^"]+"\\}\\n$`));
    // Yalnız dil değişince de yeniden yazılır (seviye aynı); alan kalkar, dosyanın eski biçimi
    expect(pp.profilHaber({ ...KE, dil: 'tr' })).toBe('uygulandi');
    await bekle();
    expect(readFileSync(dosya(), 'utf8')).toMatch(new RegExp(`^\\{"seviye":${PROFIL_SEVIYESI},"at":"[^"]+"\\}\\n$`));
    expect(pp.profilHaber(KE)).toBe('uygulandi');
    await bekle();
    expect(JSON.parse(readFileSync(dosya(), 'utf8'))).toMatchObject({ seviye: PROFIL_SEVIYESI, dil: 'en' });
  });

  it('kayıt yazılamazsa (disk) sunucu durmaz', async () => {
    const { writeProfilSeviyesi } = await import('../server/lib/surum');
    const { writeFileSync } = await import('node:fs');
    writeFileSync(join(dataDir, 'klasor-degil'), 'x');
    expect(writeProfilSeviyesi(1, join(dataDir, 'klasor-degil'))).toBe(false);
  });
});
