import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { CONN_GROUPS } from '@shared/baglanti';
import { PROFIL_BAGLANTILARI } from '@shared/profil-ekranlari';
import { type Harness, startApp } from './harness';

/**
 * Yönetim › Bağlantı bilgileri ve site eşitlemesi ayarı şube profilinin kapısından geçer (KP-12; inceleme bulgusu): yurt
 * dışında Token yazarkasası, mağazada ve yurt dışında paket platformları ve site kartı görünümde yok, anahtarı yazılmaz
 * (403 `profil_kapali`); PUT /sync/settings site eşitlemesini PUT /admin/settings gibi reddeder. Varsayılan profilde görünüm
 * ve yazım bugünkü gibi (tests/baglanti.test.ts)
 */

const KE_VERGI = { varsayilan: 'B', kodlar: [{ kod: 'B', oran: 16 }, { kod: 'C', oran: 0 }] };
const BIRLESIMLER = {
  perakendeTR: { v: 1, ulke: 'TR', isTuru: 'perakende', sektor: 'ev_yasam', paraBirimi: 'TRY', yerel: 'tr-TR', kesir: 2, dil: 'tr', ozellikler: ['barkod'] },
  kafeKE: { v: 1, ulke: 'KE', isTuru: 'kafe', paraBirimi: 'KES', yerel: 'en-KE', kesir: 0, dil: 'en', vergi: KE_VERGI, ozellikler: [] },
  perakendeKE: { v: 1, ulke: 'KE', isTuru: 'perakende', sektor: 'ev_yasam', paraBirimi: 'KES', yerel: 'en-KE', kesir: 0, dil: 'en', vergi: KE_VERGI, ozellikler: ['barkod', 'mobilpara'] },
} as const;
/** Kapalı kartlar (site kartı her birleşimde kapalı: site Türkiye kafesinin) */
const KAPALI_KARTLAR: Record<keyof typeof BIRLESIMLER, string[]> = {
  perakendeTR: ['site', 'yemeksepeti', 'getir', 'trendyol'],
  kafeKE: ['site', 'tokenx', 'yemeksepeti', 'getir', 'trendyol'],
  perakendeKE: ['site', 'tokenx', 'yemeksepeti', 'getir', 'trendyol'],
};
/** Kartın ilk anahtarı ve geçerli bir değeri */
const ORNEK: Record<string, [string, string]> = {
  site: ['LAFFOGATO_URL', 'https://laffogato.net'],
  tokenx: ['TOKENX_CLIENT_ID', 'istemci'],
  yemeksepeti: ['YEMEKSEPETI_REMOTE_ID', 'rid-1'],
  getir: ['GETIR_APP_SECRET_KEY', 'getir-anahtari'],
  trendyol: ['TRENDYOL_SUPPLIER_ID', '12345'],
};

type View = { groups: { id: string }[] };

let h: Harness;
let dir: string;
let file: string;

beforeAll(async () => {
  dir = mkdtempSync(join(tmpdir(), 'asilpos-ayar-'));
  file = join(dir, 'ayarlar.env');
  writeFileSync(file, '# AsilPOS ayarları\n');
  h = await startApp({ ASILPOS_AYAR_DOSYASI: file, LAFFOGATO_URL: 'https://laffogato.net' });
}, 60_000);
afterAll(() => {
  delete process.env.ASILPOS_AYAR_DOSYASI;
  h?.cleanup();
  rmSync(dir, { recursive: true, force: true });
});

describe('varsayılan profil', () => {
  it('bütün kartlar görünür; tablo yalnız var olan kartları anar', async () => {
    const v = await h.ok<View>('patron', 'GET', '/admin/baglanti');
    expect(v.groups.map((g) => g.id)).toEqual(CONN_GROUPS.map((g) => g.id));
    for (const k of Object.keys(PROFIL_BAGLANTILARI)) expect(CONN_GROUPS.map((g) => g.id)).toContain(k);
    expect(Object.keys(ORNEK).sort()).toEqual(Object.keys(PROFIL_BAGLANTILARI).sort());
  });
});

describe.each(Object.keys(BIRLESIMLER) as (keyof typeof BIRLESIMLER)[])('profil: %s', (b) => {
  beforeAll(async () => {
    const { profilHaber } = await import('../server/sync/panel-profil');
    expect(['uygulandi', 'ayni']).toContain(profilHaber(BIRLESIMLER[b]));
  });

  it('kapalı kart görünümde yok, anahtarı dosyaya yazılmaz; açık kartınki yazılır', async () => {
    const v = await h.ok<View>('patron', 'GET', '/admin/baglanti');
    expect(v.groups.map((g) => g.id)).toEqual(CONN_GROUPS.map((g) => g.id).filter((id) => !KAPALI_KARTLAR[b].includes(id)));
    for (const [grup, [key, value]] of Object.entries(ORNEK)) {
      const r = await h.call<{ code: string; kapi: string }>('patron', 'PUT', '/admin/baglanti', { values: { [key]: value } });
      if (KAPALI_KARTLAR[b].includes(grup)) {
        expect([grup, r.status, r.json.code, r.json.kapi]).toEqual([grup, 403, 'profil_kapali', PROFIL_BAGLANTILARI[grup]]);
      } else {
        expect([grup, r.status]).toEqual([grup, 200]);
        await h.ok('patron', 'PUT', '/admin/baglanti', { values: { [key]: null } });
      }
    }
    const dosya = readFileSync(file, 'utf8');
    for (const grup of KAPALI_KARTLAR[b]) expect([grup, dosya.includes(ORNEK[grup]![0])]).toEqual([grup, false]);
  });

  it('PUT /sync/settings: site eşitlemesinin etkin değerinden farklısı 403, aynısı yazılmaz', async () => {
    const { getLocalSettings, getSettings } = await import('../server/lib/settings');
    const once = getLocalSettings();
    for (const k of ['menuAutoSync', 'onlineOrdersSync'] as const) {
      const r = await h.call<{ code: string }>('patron', 'PUT', '/sync/settings', { [k]: true });
      expect([k, r.status, r.json.code]).toEqual([k, 403, 'profil_kapali']);
    }
    await h.ok('patron', 'PUT', '/sync/settings', { menuAutoSync: false, onlineOrdersSync: false });
    expect([getLocalSettings().menuAutoSync, getLocalSettings().onlineOrdersSync]).toEqual([once.menuAutoSync, once.onlineOrdersSync]);
    expect([getSettings().menuAutoSync, getSettings().onlineOrdersSync]).toEqual([false, false]);
  });
});
