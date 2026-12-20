import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createElement, type FC } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { SubeProfili } from '@shared/profil';
import type { AcilisYaniti } from '@shared/types';
import { TUMU } from '@shared/uzaktan-sube';

/**
 * AsilPOS Uzaktan'ın ekran dili seçili şubeden (S-08, Uzaktan dil dilimlerinin 1.si: altyapı; docs/07-UZAKTAN-ERISIM.md,
 * docs/09-KENYA-PERAKENDE.md). Tek mağaza şubesi seçiliyken ekran o şubenin profil dilinde (src/lib/dil.ts
 * `uzaktanDiliniKur`, açılış verisi her gelişinde para biçimiyle aynı noktada: src/lib/boot.ts `acilisiTamamla`); "Tümü",
 * kafe şubesi ve profilsiz şube (Tuzla, Marina) Türkçe, çizim bayt bayt aynı. Şube değişince yeni şubenin açılış verisi
 * gelene dek Türkçe; geç dönen önceki şubenin yanıtı yeni şubenin dilini ezmez. Cihazın dil seçimi ve kasanın son bilinen
 * şube dili okunmaz, yerel depoya dil yazılmaz. Kasada (Uzaktan değil) hiçbir şey yapmaz: tests/ekran-dili.test.ts.
 * "Tümü" panelinin çizimi Kenya mağazalı hesapta da dosyayla aynı: tests/uzaktan-tumu-tr-sabit.test.ts. Veri uydurmadır
 */
const root = join(__dirname, '..');
const KENYA = '0a1b2c3d4e5f6a7b8c9d0e1f';
const TUZLA = 'a1b2c3d4e5f6a7b8c9d0e1f2';
const KES = { paraBirimi: 'KES', yerel: 'en-KE', kesir: 0 } as const;
const KE_VERGI = { varsayilan: 'B', kodlar: [{ kod: 'B', oran: 16 }, { kod: 'C', oran: 0 }, { kod: 'A', oran: 0, muaf: true as const }] };
const KE_MAGAZA = { v: 1, ulke: 'KE', isTuru: 'perakende', sektor: 'ev_yasam', ...KES, dil: 'en', vergi: KE_VERGI, ozellikler: ['barkod'] } as unknown as SubeProfili;
const KE_KAFE = { v: 1, ulke: 'KE', isTuru: 'kafe', ...KES, dil: 'en', vergi: KE_VERGI, ozellikler: [] } as unknown as SubeProfili;
const TR_MAGAZA = { v: 1, ulke: 'TR', isTuru: 'perakende', sektor: 'ev_yasam', paraBirimi: 'TRY', yerel: 'tr-TR', kesir: 2, dil: 'tr', ozellikler: [] } as unknown as SubeProfili;

const acilis = (profil?: SubeProfili): AcilisYaniti => ({ products: [], ...(profil ? { profil } : {}) }) as unknown as AcilisYaniti;

type Dil = typeof import('../src/lib/dil');
type Remote = typeof import('../src/lib/remote');
type Boot = typeof import('../src/lib/boot');
type SozlukMod = typeof import('@shared/dil');
type SessionEnd = typeof import('../src/lib/sessionEnd');

let dil: Dil;
let remote: Remote;
let boot: Boot;
let sozluk: SozlukMod;
let oturum: SessionEnd;
let depo: Map<string, string>;
let yazimlar: string[];
let html: { lang: string };
/** Her şubenin açılış yanıtı ve bekletilen yanıtlar (yarış denemesi) */
let yanitlar: Record<string, AcilisYaniti>;
let bekleyen: Map<string, () => void>;
let beklet: Set<string>;

beforeAll(async () => {
  depo = new Map();
  yazimlar = [];
  html = { lang: 'tr' };
  vi.stubGlobal('localStorage', {
    getItem: (k: string) => depo.get(k) ?? null,
    setItem: (k: string, v: string) => {
      yazimlar.push(`yaz ${k}`);
      depo.set(k, v);
    },
    removeItem: (k: string) => {
      yazimlar.push(`sil ${k}`);
      depo.delete(k);
    },
  });
  vi.stubGlobal('document', { documentElement: html, title: 'AsilPOS' });
  vi.stubGlobal('fetch', async (input: string | URL | Request, init?: RequestInit) => {
    const sube = (init?.headers as Record<string, string> | undefined)?.['x-laf-dukkan'] ?? '';
    expect(String(input)).toBe('/api/bootstrap');
    if (beklet.has(sube)) await new Promise<void>((r) => bekleyen.set(sube, r));
    return new Response(JSON.stringify(yanitlar[sube] ?? acilis()), { status: 200 });
  });
  vi.stubEnv('VITE_ASILPOS_UZAKTAN', '1');
  vi.resetModules();
  remote = await import('../src/lib/remote');
  expect(remote.REMOTE).toBe(true);
  dil = await import('../src/lib/dil');
  boot = await import('../src/lib/boot');
  sozluk = await import('@shared/dil');
  oturum = await import('../src/lib/sessionEnd');
});
afterAll(() => {
  remote.chooseShop(null);
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.resetModules();
});
beforeEach(() => {
  remote.chooseShop(null);
  sozluk.etkinDiliKur('tr');
  dil.useDil.setState({ dil: 'tr' });
  html.lang = 'tr';
  depo.clear();
  yazimlar = [];
  yanitlar = { [KENYA]: acilis(KE_MAGAZA), [TUZLA]: acilis(), [TUMU]: acilis(KE_MAGAZA) };
  bekleyen = new Map();
  beklet = new Set();
});

/** Ekranın dili üç yerde: zustand deposu (useT), ortak `t()` ve `<html lang>` */
const ekranDili = () => ({ depo: dil.useDil.getState().dil, t: sozluk.etkinDil(), lang: html.lang });
const TR = { depo: 'tr', t: 'tr', lang: 'tr' };
const EN = { depo: 'en', t: 'en', lang: 'en' };
/** Dil tercihi yazımı (cihazın seçimi ya da kasanın şube dili): Uzaktan'da hiç olmaz; şube seçimi (asilpos.dukkan) ayrı */
const dilYazimi = () => yazimlar.filter((y) => y.includes('asilpos.pref.'));

describe('açılış verisi seçili şubenin dilini kurar (fetchBoot → acilisiTamamla)', () => {
  it('Kenya mağazası seçili: ekran İngilizce; yerel depoya dil yazılmaz', async () => {
    remote.chooseShop(KENYA);
    await boot.fetchBoot();
    expect(ekranDili()).toEqual(EN);
    expect(sozluk.t('giris.hosgeldiniz')).toBe('Welcome');
    expect(dilYazimi()).toEqual([]);
  });

  it('"Tümü": açılış verisinde mağaza profili olsa da Türkçe', async () => {
    remote.chooseShop(TUMU);
    await boot.fetchBoot();
    expect(ekranDili()).toEqual(TR);
  });

  it('profilsiz şube (Tuzla, Marina), Türkiye mağazası ve kafe şubesi (Kenya kafesi dahil) Türkçe', async () => {
    remote.chooseShop(TUZLA);
    await boot.fetchBoot();
    expect(ekranDili()).toEqual(TR);
    for (const p of [TR_MAGAZA, KE_KAFE]) {
      yanitlar[TUZLA] = acilis(p);
      await boot.fetchBoot();
      expect(ekranDili(), p.isTuru).toEqual(TR);
    }
    expect(dilYazimi()).toEqual([]);
  });

  it('tek şubeli hesap (seçim yok): kasanın profili; Kenya mağazasıysa İngilizce', async () => {
    yanitlar[''] = acilis(KE_MAGAZA);
    await boot.fetchBoot();
    expect(ekranDili()).toEqual(EN);
  });

  it('mağaza Türkçeye dönerse (profil dili tr) ekran da döner', async () => {
    remote.chooseShop(KENYA);
    await boot.fetchBoot();
    expect(ekranDili()).toEqual(EN);
    yanitlar[KENYA] = acilis({ ...KE_MAGAZA, dil: 'tr' } as SubeProfili);
    await boot.fetchBoot();
    expect(ekranDili()).toEqual(TR);
  });

  it('cihazın dil seçimi ve kasanın son bilinen şube dili Uzaktan\'da yok sayılır', async () => {
    depo.set(`asilpos.pref.${dil.DIL_PREF}`, '"en"');
    depo.set(`asilpos.pref.${dil.SUBE_DILI_PREF}`, '"en"');
    expect(dil.dilOku()).toBe('tr');
    expect(dil.varsayilanDil()).toBe('tr');
    dil.initDil();
    expect(ekranDili()).toEqual(TR);
    remote.chooseShop(TUZLA);
    await boot.fetchBoot();
    expect(ekranDili()).toEqual(TR);
    // Kasanın şube dili Uzaktan'da yazılmaz da (subeDiliniKur bir şey yapmaz)
    dil.subeDiliniKur('en');
    expect(ekranDili()).toEqual(TR);
    expect(dilYazimi()).toEqual([]);
  });
});

describe('şube değişimi (src/components/RemoteShopPicker.tsx useChooseShop)', () => {
  let select: (id: string | null) => void;
  let qc: QueryClient;
  beforeEach(async () => {
    const { useChooseShop } = (await import(/* @vite-ignore */ join(root, 'src/components/RemoteShopPicker.tsx'))) as { useChooseShop: () => (id: string | null) => void };
    qc = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: Infinity } } });
    qc.setQueryDefaults(['bootstrap'], { queryFn: boot.fetchBoot });
    const Prob: FC = () => {
      select = useChooseShop();
      return null;
    };
    renderToStaticMarkup(createElement(QueryClientProvider, { client: qc }, createElement(Prob)));
  });

  const acilisiBekle = () => vi.waitFor(() => expect(qc.isFetching({ queryKey: ['bootstrap'] })).toBe(0));

  it('Kenya → Tuzla: seçimle hemen Türkçe, Tuzla\'nın açılış verisiyle Türkçe kalır; Tuzla → Kenya: açılış verisi gelince İngilizce', async () => {
    remote.chooseShop(TUZLA);
    await qc.fetchQuery({ queryKey: ['bootstrap'] });
    select(KENYA);
    await acilisiBekle();
    expect(ekranDili()).toEqual(EN);

    beklet.add(TUZLA);
    select(TUZLA);
    // Yeni şubenin açılış verisi gelmeden: Türkçe (önceki şubenin dili kalmaz)
    expect(ekranDili()).toEqual(TR);
    await vi.waitFor(() => expect(bekleyen.has(TUZLA)).toBe(true));
    bekleyen.get(TUZLA)!();
    await acilisiBekle();
    expect(ekranDili()).toEqual(TR);

    beklet.clear();
    beklet.add(KENYA);
    select(KENYA);
    expect(ekranDili()).toEqual(TR);
    await vi.waitFor(() => expect(bekleyen.has(KENYA)).toBe(true));
    bekleyen.get(KENYA)!();
    await acilisiBekle();
    expect(ekranDili()).toEqual(EN);
    expect(dilYazimi()).toEqual([]);
  });

  it('geç dönen önceki şubenin yanıtı yeni şubenin dilini ezmez (Kenya isteği sürerken Tuzla seçildi)', async () => {
    remote.chooseShop(KENYA);
    await qc.fetchQuery({ queryKey: ['bootstrap'] });
    beklet.add(KENYA);
    const gec = boot.fetchBoot();
    await vi.waitFor(() => expect(bekleyen.has(KENYA)).toBe(true));
    select(TUZLA);
    await acilisiBekle();
    expect(ekranDili()).toEqual(TR);
    bekleyen.get(KENYA)!();
    await gec;
    expect(ekranDili()).toEqual(TR);
  });

  it('"Tümü"ye geçiş Türkçe; oturum kapanınca da Türkçe (giriş ekranında önceki şubenin dili kalmaz)', async () => {
    remote.chooseShop(KENYA);
    await qc.fetchQuery({ queryKey: ['bootstrap'] });
    expect(ekranDili()).toEqual(EN);
    select(TUMU);
    expect(ekranDili()).toEqual(TR);
    await acilisiBekle();
    expect(ekranDili()).toEqual(TR);

    select(KENYA);
    await acilisiBekle();
    expect(ekranDili()).toEqual(EN);
    oturum.endSession();
    expect(ekranDili()).toEqual(TR);
  });

  it('açılış isteği sürerken oturum kapandı: geç dönen yanıt giriş ekranını İngilizceye çevirmez; yeni oturumun isteği çevirir', async () => {
    remote.chooseShop(KENYA);
    await qc.fetchQuery({ queryKey: ['bootstrap'] });
    expect(ekranDili()).toEqual(EN);
    beklet.add(KENYA);
    const gec = boot.fetchBoot();
    await vi.waitFor(() => expect(bekleyen.has(KENYA)).toBe(true));
    oturum.endSession();
    expect(ekranDili()).toEqual(TR);
    // Seçili şube aynı kaldı (Kenya), yanıt yine 200 döner
    expect(remote.storedShop()).toBe(KENYA);
    bekleyen.get(KENYA)!();
    await gec;
    expect(ekranDili()).toEqual(TR);
    // Yeniden giriş: yeni oturumun açılış verisi şubenin dilini kurar
    beklet.clear();
    await boot.fetchBoot();
    expect(ekranDili()).toEqual(EN);
    expect(dilYazimi()).toEqual([]);
  });
});

describe('çizim: Türkçe kalan şubede bayt bayt aynı, Kenya mağazasında İngilizce', () => {
  it('profilsiz şube seçiliyken açılış verisinden sonra çizim öncekinin aynısı; Kenya mağazasında İngilizce', async () => {
    const { Numpad } = (await import(/* @vite-ignore */ join(root, 'src/components/ui/Numpad.tsx'))) as { Numpad: FC<Record<string, unknown>> };
    const ciz = () => renderToStaticMarkup(createElement(Numpad, { onKey: () => {}, size: 'md' }));
    const once = ciz();
    expect(once).toContain('Temizle');
    for (const [sube, profil] of [[TUZLA, undefined], [TUZLA, TR_MAGAZA], [TUZLA, KE_KAFE], [TUMU, KE_MAGAZA]] as const) {
      remote.chooseShop(sube);
      yanitlar[sube] = acilis(profil);
      await boot.fetchBoot();
      expect(ciz(), `${sube} ${profil?.isTuru ?? 'profilsiz'}`).toBe(once);
    }
    remote.chooseShop(KENYA);
    await boot.fetchBoot();
    const en = ciz();
    expect(en).toContain('Clear');
    expect(en).not.toContain('Temizle');
  });
});

describe('kaynak', () => {
  const read = (p: string) => readFileSync(join(root, p), 'utf8');
  it('kabuğun dil satırı Uzaktan\'da gizli kalır (cihazın seçimi yok)', () => {
    expect(read('src/components/AppShell.tsx')).toContain('{!REMOTE && dilRow}');
  });
  it('şube seçici seçimden hemen sonra dili Türkçeye alır, sorguları sonra sıfırlar', () => {
    expect(read('src/components/RemoteShopPicker.tsx')).toMatch(/chooseShop\(id\);\n\s*\/\/[^\n]*\n\s*uzaktanDiliniKur\(null, id\);/);
  });
});
