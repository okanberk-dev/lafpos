import { readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import ts from 'typescript';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { type Dil, etkinDil, etkinDiliKur, t } from '@shared/dil';
import type { MeDTO } from '@shared/types';
import { get } from '../src/lib/api';
import { useAuth } from '../src/lib/auth';
import { DIL_PREF, dilOku, GIRIS_DILI_PREF, girisDiliniSec, initDil, kisiDiliniBirak, kisiDiliniKur, SUBE_DILI_PREF, subeDiliniKur, useDil } from '../src/lib/dil';
import { onSessionEnd } from '../src/lib/sessionEnd';
import { useToasts } from '../src/lib/toastStore';

/**
 * Kasada ekranın dili kişinin: `me.dil`, yoksa cihazın seçimi, yoksa şubenin dili, yoksa Türkçe. Ortak tablette her kişi
 * kendi dilini görür, kilitlenen ekran cihazın giriş diline döner; dil seçmemiş kişinin ekranı bugünkü gibi. Giriş
 * ekranının düğmesi ve teklif: tests/giris-dili.test.ts. Uzaktan'ın dili ayrı kuralla: tests/uzaktan-dil.test.ts
 */
let depo: Map<string, string>;
let html: { lang: string };
const yaz = (anahtar: string, dil: Dil | null) => (dil ? void depo.set(`asilpos.pref.${anahtar}`, JSON.stringify(dil)) : void depo.delete(`asilpos.pref.${anahtar}`));
const ekran = () => {
  const dil = useDil.getState().dil;
  // Üç yer hep birlikte: bileşenler, ortak `t()` ve sayfanın dili
  expect([etkinDil(), html.lang]).toEqual([dil, dil]);
  return dil;
};

/** Sunucunun yanıtları: PIN → kişi; `PATCH /auth/me/dil` kişinin dilini yazar */
let kisiler: Record<string, MeDTO>;
let oturum: string | null;
let bekletilen: (() => void)[] | null;
let hataVer: boolean;
const kisi = (id: string, dil?: Dil): MeDTO => ({ id, name: id, role: 'kasiyer', color: '#245c43', permissions: [], maxDiscountPct: 10, ...(dil ? { dil } : {}) });
const yanit = (govde: unknown, durum = 200) => new Response(JSON.stringify(govde), { status: durum, headers: { 'content-type': 'application/json' } });

beforeEach(() => {
  depo = new Map();
  html = { lang: 'tr' };
  kisiler = { '1111': kisi('A', 'en'), '2222': kisi('B'), '3333': kisi('C', 'tr') };
  oturum = null;
  bekletilen = null;
  hataVer = false;
  vi.stubGlobal('localStorage', { getItem: (k: string) => depo.get(k) ?? null, setItem: (k: string, v: string) => void depo.set(k, v), removeItem: (k: string) => void depo.delete(k) });
  vi.stubGlobal('document', { documentElement: html });
  vi.stubGlobal('fetch', async (url: string, init: RequestInit = {}) => {
    const govde = init.body ? (JSON.parse(String(init.body)) as { pin?: string; dil?: Dil | null }) : {};
    if (url.endsWith('/auth/login')) {
      const me = kisiler[govde.pin!];
      if (!me) return yanit({ error: 'PIN hatalı', code: 'bad_pin' }, 401);
      oturum = govde.pin!;
      return yanit({ token: `j-${govde.pin}`, me });
    }
    if (url.endsWith('/auth/me')) return oturum ? yanit(kisiler[oturum]) : yanit({ error: 'Oturum yok', code: 'unauthorized' }, 401);
    if (url.endsWith('/auth/me/dil')) {
      const pin = oturum!;
      if (bekletilen) await new Promise<void>((r) => bekletilen!.push(r));
      if (hataVer) return yanit({ error: 'Beklenmeyen bir hata oluştu', code: 'internal' }, 500);
      const { dil: _, ...eski } = kisiler[pin]!;
      kisiler[pin] = govde.dil ? { ...eski, dil: govde.dil } : eski;
      return yanit(kisiler[pin]);
    }
    return yanit({ ok: true });
  });
  initDil();
});
afterEach(() => {
  useAuth.setState({ me: null });
  kisiDiliniBirak();
  useToasts.setState({ list: [] });
  vi.unstubAllGlobals();
  etkinDiliKur('tr');
  useDil.setState({ dil: 'tr' });
});

describe('öncelik: kişi, cihaz, şube, Türkçe', () => {
  // [kişinin dili, cihazın seçimi, şubenin dili, giriş ekranında seçilen] → oturumda ekran, oturum yokken ekran
  const TABLO: [Dil | null, Dil | null, Dil | null, Dil | null, Dil, Dil][] = [
    [null, null, null, null, 'tr', 'tr'], // Tuzla, seçim yok: bugünkü gibi
    ['en', null, null, null, 'en', 'tr'], // Tuzla'da İngilizce gören kişi
    [null, 'en', null, null, 'en', 'en'],
    [null, null, null, 'en', 'tr', 'en'], // birinin giriş ekranında seçtiği dil oturuma geçmez
    ['tr', null, 'en', null, 'tr', 'en'], // Kenya'da Türkçe gören kasiyer
    [null, null, 'en', null, 'en', 'en'],
    [null, 'tr', 'en', null, 'tr', 'tr'],
    ['en', 'tr', null, null, 'en', 'tr'],
    ['tr', 'en', 'en', 'en', 'tr', 'en'],
    [null, 'tr', 'en', 'en', 'tr', 'en'],
  ];
  it.each(TABLO)('kişi %s, cihaz %s, şube %s, giriş ekranı %s → oturumda %s, girişte %s', (kisininki, cihaz, sube, giris, oturumda, giriste) => {
    yaz(DIL_PREF, cihaz);
    yaz(SUBE_DILI_PREF, sube);
    yaz(GIRIS_DILI_PREF, giris);
    const once = new Map(depo);
    initDil();
    expect(ekran()).toBe(giriste);
    kisiDiliniKur(kisininki);
    expect(ekran()).toBe(oturumda);
    // Açılış verisi şubenin dilini yeniden bildirir: kişinin dilini ezmez
    subeDiliniKur(sube);
    expect(ekran()).toBe(oturumda);
    kisiDiliniBirak();
    expect(ekran()).toBe(giriste);
    subeDiliniKur(sube);
    expect(ekran()).toBe(giriste);
    // Kişinin dili cihaza yazılmaz
    expect(depo).toEqual(once);
  });

  it('bilinmeyen kişi dili sayılmaz', () => {
    kisiDiliniKur('de' as never);
    expect(ekran()).toBe('tr');
    subeDiliniKur('en');
    expect(ekran()).toBe('en');
  });

  it('şubenin dili oturum sürerken değişir: kendi dili olan etkilenmez, son bilinen şube dili yine saklanır', () => {
    kisiDiliniKur('tr');
    subeDiliniKur('en');
    expect(ekran()).toBe('tr');
    expect(depo.get(`asilpos.pref.${SUBE_DILI_PREF}`)).toBe('"en"');
    kisiDiliniKur(null);
    expect(ekran()).toBe('en');
  });

  it('açık oturumla açılan sayfa: /auth/me gelene dek giriş ekranının değil cihazın dili', async () => {
    yaz(GIRIS_DILI_PREF, 'en');
    depo.set('asilpos.token', 'j-2222');
    oturum = '2222';
    initDil();
    expect(ekran()).toBe('tr');
    await useAuth.getState().init();
    expect(ekran()).toBe('tr');
    oturum = '1111';
    await useAuth.getState().init();
    expect(ekran()).toBe('en');
    // Süresi dolmuş oturum: giriş ekranı kendi dilinde, kişinin dili kalmaz
    yaz(GIRIS_DILI_PREF, null);
    oturum = null;
    await useAuth.getState().init();
    expect(useAuth.getState().me).toBeNull();
    expect(ekran()).toBe('tr');
  });
});

describe('birinin dili değişince açık ekranlar kişisini yeniden okur', () => {
  // Olay (`users`) bütün açık ekranlara gider, her biri /auth/me'yi yeniden okur (src/App.tsx)
  it('okuma yarıda kalırsa oturum açık kalır; oturum gerçekten bittiyse kapanır', async () => {
    await useAuth.getState().login('1111');
    const sunucu = globalThis.fetch;
    vi.stubGlobal('fetch', async () => {
      throw new TypeError('Failed to fetch');
    });
    await useAuth.getState().init();
    expect([useAuth.getState().me?.id, depo.get('asilpos.token'), ekran()]).toEqual(['A', 'j-1111', 'en']);
    vi.stubGlobal('fetch', async () => yanit({ error: 'Beklenmeyen bir hata oluştu', code: 'internal' }, 500));
    await useAuth.getState().init();
    expect([useAuth.getState().me?.id, depo.get('asilpos.token')]).toEqual(['A', 'j-1111']);
    vi.stubGlobal('fetch', sunucu);
    oturum = null;
    await useAuth.getState().init();
    expect([useAuth.getState().me, depo.has('asilpos.token'), ekran()]).toEqual([null, false, 'tr']);
  });
});

describe('önceki oturumun geç kalan yanıtı sonraki kişiyi etkilemez', () => {
  /** `/auth/me` ve `/auth/logout` bekletilir; `yanitla` bekleyeni verilen yanıtla bitirir, öteki istekler sunucuya */
  const beklet = () => {
    const sunucu = globalThis.fetch;
    const bekleyen: ((r: Response) => void)[] = [];
    vi.stubGlobal('fetch', (url: string, init?: RequestInit) => (/\/auth\/(me|logout)$|\/orders$/.test(url) ? new Promise<Response>((r) => bekleyen.push(r)) : sunucu(url, init)));
    return bekleyen;
  };
  const sonraki = () => [useAuth.getState().me?.id, depo.get('asilpos.token'), ekran()];

  it('kişi yeniden okunurken ekran kilitlenip başkası girdi: geç yanıt adı ve dili değiştirmez, geç 401 oturumu kapatmaz', async () => {
    for (const gec of [() => yanit(kisiler['1111']), () => yanit({ error: 'Oturum yok', code: 'unauthorized' }, 401), () => yanit({ error: 'Beklenmeyen bir hata oluştu', code: 'internal' }, 500)]) {
      const asil = globalThis.fetch;
      await useAuth.getState().login('1111');
      const bekleyen = beklet();
      const okuma = useAuth.getState().init();
      expect(bekleyen).toHaveLength(1);
      useAuth.getState().clear();
      await useAuth.getState().login('3333');
      bekleyen[0]!(gec());
      await okuma;
      expect(sonraki()).toEqual(['C', 'j-3333', 'tr']);
      useAuth.getState().clear();
      vi.stubGlobal('fetch', asil);
    }
  });

  it('kilitlenen ekrana geç gelen yanıt kişiyi geri getirmez; açılış ekranı yine biter', async () => {
    depo.set('asilpos.token', 'j-1111');
    useAuth.setState({ ready: false });
    const bekleyen = beklet();
    const okuma = useAuth.getState().init();
    useAuth.getState().clear();
    bekleyen[0]!(yanit(kisiler['1111']));
    await okuma;
    expect([useAuth.getState().me, useAuth.getState().ready, depo.has('asilpos.token'), ekran()]).toEqual([null, true, false, 'tr']);
  });

  it('önceki kişinin herhangi bir isteği geç 401 alırsa sonraki kişinin oturumu açık kalır; kendi 401’i kapatır', async () => {
    await useAuth.getState().login('1111');
    const bekleyen = beklet();
    const istek = get('/orders').catch(() => null);
    useAuth.getState().clear();
    await useAuth.getState().login('3333');
    bekleyen[0]!(yanit({ error: 'Oturum yok', code: 'unauthorized' }, 401));
    await istek;
    expect(sonraki()).toEqual(['C', 'j-3333', 'tr']);
    const kendi = get('/orders').catch(() => null);
    bekleyen[1]!(yanit({ error: 'Oturum yok', code: 'unauthorized' }, 401));
    await kendi;
    expect([useAuth.getState().me, depo.has('asilpos.token')]).toEqual([null, false]);
  });

  it('canlı akışın geç 401’i sonraki kişinin oturumunu kapatmaz', async () => {
    const { startLive, stopLive } = await import('../src/lib/live');
    await useAuth.getState().login('1111');
    const sunucu = globalThis.fetch;
    const bekleyen: ((r: Response) => void)[] = [];
    vi.stubGlobal('fetch', (url: string, init?: RequestInit) => (url.endsWith('/events') ? new Promise<Response>((r) => bekleyen.push(r)) : sunucu(url, init)));
    startLive({ invalidateQueries: async () => undefined } as never);
    useAuth.getState().clear();
    await useAuth.getState().login('3333');
    bekleyen[0]!(yanit({ error: 'Oturum yok', code: 'unauthorized' }, 401));
    await new Promise((r) => setTimeout(r, 0));
    stopLive();
    expect(sonraki()).toEqual(['C', 'j-3333', 'tr']);
  });

  it('çıkışın yanıtı beklenirken oturum kapanıp başkası girdiyse geç yanıt onu çıkarmaz', async () => {
    await useAuth.getState().login('1111');
    const bekleyen = beklet();
    const cikis = useAuth.getState().logout();
    useAuth.getState().clear();
    await useAuth.getState().login('3333');
    bekleyen[0]!(yanit({ ok: true }));
    await cikis;
    expect(sonraki()).toEqual(['C', 'j-3333', 'tr']);
  });
});

describe('ortak tablet: giriş, kilit, sonraki kişi', () => {
  it('her kişi kendi dilini görür; kilitlenince giriş ekranı cihazın dilinde, önceki kişinin dili kalmaz', async () => {
    const { login, clear, logout } = useAuth.getState();
    await login('1111');
    expect(ekran()).toBe('en');
    expect(t('giris.hosgeldiniz')).toBe('Welcome');
    clear();
    expect(ekran()).toBe('tr');
    await login('2222');
    expect(ekran()).toBe('tr');
    await logout();
    await login('3333');
    expect(ekran()).toBe('tr');
    clear();
    await login('1111');
    expect(ekran()).toBe('en');
    expect(depo.has(`asilpos.pref.${DIL_PREF}`)).toBe(false);
  });

  it('dil kişi ekrana verilmeden önce kurulur, oturum kapanınca giriş ekranı çizilmeden önce bırakılır', async () => {
    const gorulen: string[] = [];
    const birak = useAuth.subscribe((s, once) => {
      if (s.me && !once.me) gorulen.push(`giriş ${useDil.getState().dil}`);
    });
    const dinleyici = onSessionEnd(() => gorulen.push(`kapanış ${useDil.getState().dil}`));
    await useAuth.getState().login('1111');
    useAuth.getState().clear();
    birak();
    dinleyici();
    // Bu dinleyici dil.ts'inkinden sonra kayıtlı: sıra geldiğinde dil bırakılmış
    expect(gorulen).toEqual(['giriş en', 'kapanış tr']);
  });

  it('hatalı PIN ekranın dilini değiştirmez', async () => {
    girisDiliniSec('en');
    await expect(useAuth.getState().login('9999')).rejects.toThrow();
    expect(ekran()).toBe('en');
    expect(useAuth.getState().me).toBeNull();
  });
});

describe('kişi dilini seçer (Araçlar)', () => {
  it('ekran yanıtı beklemeden değişir; hesabına yazılır, cihaza yazılmaz', async () => {
    await useAuth.getState().login('2222');
    const istek = useAuth.getState().dilSec('en');
    expect(ekran()).toBe('en');
    await istek;
    expect(useAuth.getState().me?.dil).toBe('en');
    expect([...depo.keys()]).toEqual(['asilpos.token']);
    useAuth.getState().clear();
    await useAuth.getState().login('2222');
    expect(ekran()).toBe('en');
  });

  it('yazılamazsa eski dile döner ve hatayı bildirir', async () => {
    await useAuth.getState().login('2222');
    hataVer = true;
    await expect(useAuth.getState().dilSec('en')).rejects.toThrow();
    expect(ekran()).toBe('tr');
    expect(useAuth.getState().me?.dil).toBeUndefined();
  });

  it('istek sürerken ekran kilitlenip başkası girdiyse yanıt onun ekranını değiştirmez', async () => {
    await useAuth.getState().login('2222');
    bekletilen = [];
    const istek = useAuth.getState().dilSec('en');
    await vi.waitFor(() => expect(bekletilen).toHaveLength(1));
    useAuth.getState().clear();
    await useAuth.getState().login('3333');
    bekletilen!.forEach((r) => r());
    await istek;
    expect(useAuth.getState().me?.id).toBe('C');
    expect(ekran()).toBe('tr');
  });

  it('art arda iki seçimde son seçim kalır, yanıtlar ters sırada gelse de', async () => {
    await useAuth.getState().login('2222');
    bekletilen = [];
    const ilk = useAuth.getState().dilSec('en');
    const son = useAuth.getState().dilSec('tr');
    await vi.waitFor(() => expect(bekletilen).toHaveLength(2));
    bekletilen![1]!();
    await son;
    bekletilen![0]!();
    await ilk;
    expect(ekran()).toBe('tr');
    expect(useAuth.getState().me?.dil).toBe('tr');
  });

  it('kendi dili olan yetkili cihazın dilini değiştirince kendi ekranı değişmez; dilini seçmemiş kişi onu görür', async () => {
    await useAuth.getState().login('1111');
    useDil.getState().setDil('tr');
    expect(ekran()).toBe('en');
    expect(dilOku()).toBe('tr');
    yaz(SUBE_DILI_PREF, 'en');
    useAuth.getState().clear();
    expect(ekran()).toBe('tr');
    await useAuth.getState().login('2222');
    expect(ekran()).toBe('tr');
    // Kendi dili olmayan yetkilinin ekranı bugünkü gibi hemen değişir
    useDil.getState().setDil('en');
    expect(ekran()).toBe('en');
  });
});

describe('modül yüklenirken çeviri yapılmaz', () => {
  const kok = join(import.meta.dirname, '..');
  const dosyalar = (dir: string): string[] => readdirSync(dir, { withFileTypes: true }).flatMap((d) => (d.isDirectory() ? dosyalar(join(dir, d.name)) : /\.tsx?$/.test(d.name) ? [join(dir, d.name)] : []));

  /** İşlevin dışında kalan `t(...)` çağrıları: metin modül yüklendiğinde donar, sonraki kişinin ekranında önceki dil kalır */
  function donanlar(kaynak: string, ad: string): string[] {
    const out: string[] = [];
    const sf = ts.createSourceFile(ad, kaynak, ts.ScriptTarget.Latest, true, ad.endsWith('x') ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
    const gez = (n: ts.Node) => {
      // İşlevin gövdesi çağrılınca çalışır; sınıf alanı ve modül gövdesi hemen
      if (ts.isFunctionLike(n)) return;
      if (ts.isCallExpression(n) && ts.isIdentifier(n.expression) && n.expression.text === 't') out.push(`${ad}:${sf.getLineAndCharacterOfPosition(n.getStart()).line + 1}`);
      ts.forEachChild(n, gez);
    };
    gez(sf);
    return out;
  }

  it('denetim gerçekten yakalar', () => {
    expect(donanlar("const A = t('ui.vazgec');\nconst B = { ad: t('ui.vazgec') };\nconst f = () => t('ui.vazgec');\nfunction C() { return <p>{t('ui.vazgec')}</p>; }", 'x.tsx')).toEqual(['x.tsx:1', 'x.tsx:2']);
  });

  it('src altında modül gövdesinde `t(` yok', () => {
    const bulunan = [...dosyalar(join(kok, 'src')), ...dosyalar(join(kok, 'shared'))].flatMap((f) => donanlar(readFileSync(f, 'utf8'), relative(kok, f)));
    expect(bulunan).toEqual([]);
  });
});
