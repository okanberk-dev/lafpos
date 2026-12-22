import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { createElement, type FC } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { type Dil, etkinDiliKur } from '@shared/dil';
import type { MeDTO } from '@shared/types';
import { useAuth } from '../src/lib/auth';
import { girisDiliniSec, initDil, kisiDiliniBirak, useDil } from '../src/lib/dil';
import { useToasts } from '../src/lib/toastStore';

/**
 * Giriş ekranındaki TR | EN o cihazın giriş ekranınındır: yalnız kendi anahtarına yazılır, sonraki kişinin oturumuna ve
 * hesabına geçmez. Düğmeyi bu girişte kullanan ve kendi dili olmayan kişiye bir kez "Hesabınızda da bu dil kullanılsın mı?"
 * sorulur. Cihazın dilini yalnız ayar yetkisi olan kişi, Araçlar'dan yazar
 */
const root = join(import.meta.dirname, '..');
const read = (p: string) => readFileSync(join(root, p), 'utf8');
const GIRIS = 'asilpos.pref.girisDili';
const CIHAZ = 'asilpos.pref.dil';
const TOKEN = 'asilpos.token';

let depo: Map<string, string>;
let kisiler: Record<string, MeDTO>;
let oturum: string;
let yazilanDiller: [string, Dil | null][];
const kisi = (id: string, dil?: Dil): MeDTO => ({ id, name: id, role: 'kasiyer', color: '#245c43', permissions: [], maxDiscountPct: 10, ...(dil ? { dil } : {}) });
beforeEach(() => {
  depo = new Map();
  kisiler = { '1111': kisi('A'), '2222': kisi('B'), '3333': kisi('C', 'tr') };
  yazilanDiller = [];
  vi.stubGlobal('localStorage', { getItem: (k: string) => depo.get(k) ?? null, setItem: (k: string, v: string) => void depo.set(k, v), removeItem: (k: string) => void depo.delete(k) });
  vi.stubGlobal('fetch', async (url: string, init: RequestInit = {}) => {
    const govde = init.body ? (JSON.parse(String(init.body)) as { pin: string; dil: Dil }) : null;
    let veri: unknown = { ok: true };
    if (url.endsWith('/auth/login')) {
      oturum = govde!.pin;
      veri = { token: oturum, me: kisiler[oturum] };
    } else if (url.endsWith('/auth/me/dil')) {
      yazilanDiller.push([kisiler[oturum]!.id, govde!.dil]);
      veri = kisiler[oturum] = { ...kisiler[oturum]!, dil: govde!.dil };
    }
    return new Response(JSON.stringify(veri), { status: 200, headers: { 'content-type': 'application/json' } });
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

const ekran = () => useDil.getState().dil;
const teklifler = () => useToasts.getState().list.filter((x) => !x.leaving);

describe('giriş ekranında seçilen dil', () => {
  it('yalnız giriş ekranının anahtarına yazılır; oturuma geçmez, kilitlenince yine o dilde bekler', async () => {
    girisDiliniSec('en');
    expect(ekran()).toBe('en');
    expect([...depo.entries()]).toEqual([[GIRIS, '"en"']]);
    await useAuth.getState().login('1111');
    expect(ekran()).toBe('tr');
    useAuth.getState().clear();
    expect(ekran()).toBe('en');
    // Sonraki kişi düğmeye dokunmadan girer: cihazın dili, teklif yok
    useToasts.setState({ list: [] });
    await useAuth.getState().login('2222');
    expect(ekran()).toBe('tr');
    expect(teklifler()).toEqual([]);
    expect(depo.has(CIHAZ)).toBe(false);
    // Yeniden açılan sayfa oturum yokken giriş ekranının dilinde
    useAuth.getState().clear();
    depo.delete(TOKEN);
    initDil();
    expect(ekran()).toBe('en');
  });

  it('teklif: düğmeyi kullanan, kendi dili olmayan kişiye bir kez, seçtiği dilde; kabul edince hesabına yazılır', async () => {
    girisDiliniSec('en');
    await useAuth.getState().login('1111');
    expect(teklifler().map((x) => [x.text, x.action?.label])).toEqual([['Use English for your account?', 'Yes, save it']]);
    expect(yazilanDiller).toEqual([]);
    useToasts.getState().act(teklifler()[0]!.id);
    await vi.waitFor(() => expect(useAuth.getState().me?.dil).toBe('en'));
    expect(yazilanDiller).toEqual([['A', 'en']]);
    expect(ekran()).toBe('en');
    // Artık kendi dili var: düğmeyi yine kullansa da sorulmaz
    useAuth.getState().clear();
    girisDiliniSec('tr');
    useToasts.setState({ list: [] });
    await useAuth.getState().login('1111');
    expect(teklifler()).toEqual([]);
    expect(ekran()).toBe('en');
  });

  it('Türkçe seçene Türkçe sorulur (dili İngilizce şubede)', async () => {
    depo.set('asilpos.pref.subeDili', '"en"');
    initDil();
    girisDiliniSec('tr');
    await useAuth.getState().login('1111');
    expect(ekran()).toBe('en');
    expect(teklifler().map((x) => [x.text, x.action?.label])).toEqual([['Hesabınızda da Türkçe kullanılsın mı?', 'Evet, kaydet']]);
  });

  it('sorulmaz: seçilen dil açılan ekranla aynıysa, kişinin kendi dili varsa ya da düğme kullanılmadıysa', async () => {
    girisDiliniSec('en');
    girisDiliniSec('tr');
    await useAuth.getState().login('1111');
    expect(teklifler()).toEqual([]);
    useAuth.getState().clear();
    girisDiliniSec('en');
    await useAuth.getState().login('3333');
    expect(teklifler()).toEqual([]);
    expect(ekran()).toBe('tr');
    useAuth.getState().clear();
    await useAuth.getState().login('2222');
    expect(teklifler()).toEqual([]);
  });

  it('teklif açıkken ekran kilitlenirse kalkar: sonraki kişi görmez, onun yerine basamaz', async () => {
    girisDiliniSec('en');
    await useAuth.getState().login('1111');
    const { id } = teklifler()[0]!;
    useAuth.getState().clear();
    expect(teklifler()).toEqual([]);
    await useAuth.getState().login('2222');
    useToasts.getState().act(id);
    expect(yazilanDiller).toEqual([]);
  });
});

describe('dil düğmelerinin yazdığı yer', () => {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const load = (p: string): Promise<any> => import(/* @vite-ignore */ join(root, p));

  it('düğme: oturum yokken giriş ekranı, varken kişinin hesabı; "Bu cihazın dili" kendi adıyla ve cihazın değeriyle', async () => {
    const { DilSecimi } = (await load('src/components/DilSecimi.tsx')) as { DilSecimi: FC<Record<string, unknown>> };
    const basili = (html: string) => /aria-pressed="true"[^>]*>(TR|EN)/.exec(html)?.[1];
    depo.set(CIHAZ, '"tr"');
    await useAuth.getState().login('1111');
    await useAuth.getState().dilSec('en');
    const kisininki = renderToStaticMarkup(createElement(DilSecimi));
    expect(kisininki).toContain('aria-label="Language"');
    expect(basili(kisininki)).toBe('EN');
    const cihazinki = renderToStaticMarkup(createElement(DilSecimi, { hedef: 'cihaz' }));
    expect(cihazinki).toContain('aria-label="This device’s language"');
    expect(basili(cihazinki)).toBe('TR');
    const kaynak = read('src/components/DilSecimi.tsx');
    expect(kaynak).toContain("verilen ?? (!me ? 'giris' : DEMO && !me.dil ? 'cihaz' : 'kisi')");
    expect(kaynak).toMatch(/if \(hedef === 'giris'\) girisDiliniSec\(d\);\s*else if \(hedef === 'kisi'\) void dilSec\(d\)/);
  });

  it('cihazın dilini yazan tek düğme ayar yetkisiyle Araçlar’da; anahtarı yalnız setDil yazar', () => {
    expect(read('src/components/AppShell.tsx')).toMatch(/\{!DEMO && can\('ayar\.yonet'\) && \([\s\S]{0,400}<DilSecimi hedef="cihaz" \/>/);
    const dil = read('src/lib/dil.ts');
    expect(dil.match(/writeLocalPref\(DIL_PREF/g)).toHaveLength(1);
    expect(dil.match(/writeLocalPref\(GIRIS_DILI_PREF/g)).toHaveLength(1);
    // Giriş ekranının dili yalnız oturum yokken okunur
    expect(dil.match(/kayitliDil\(GIRIS_DILI_PREF\)/g)).toHaveLength(2);
  });
});
