import type { NetworkInterfaceInfo } from 'node:os';
import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { AgAdresiDTO } from '@shared/types';
import { tabletKoku } from '../src/lib/tablet-koku';
import { type Harness, startApp } from './harness';

/**
 * Kasa bilgisayarının ağ adresi değişince (modem yeni IP verince) kasa bunu kendisi fark eder: tabletler eski adrese
 * sormayı sürdürür, sayfaları açılmaz. Kasa ekranı yeni karekodu gösterir, patronun telefonuna haber gider
 * (docs/05-KASA-BILGISAYARI.md). Adresler uydurma (belgeler için ayrılmış aralık)
 */
let h: Harness;
let takip: typeof import('../server/lib/adres-takip');
beforeAll(async () => {
  h = await startApp();
  takip = await import('../server/lib/adres-takip');
});
afterAll(() => h.cleanup());

const nic = (address: string, extra: Partial<NetworkInterfaceInfo> = {}) =>
  ({ address, family: 'IPv4', internal: false, netmask: '255.255.255.0', mac: '00:00:00:00:00:00', cidr: `${address}/24`, ...extra }) as NetworkInterfaceInfo;
const A = '192.0.2.10';
const B = '192.0.2.77';
const C = '198.51.100.5';
const wifi = (...adresler: string[]) => ({ 'Wi-Fi': adresler.map((a) => nic(a)) });
let an = 1_800_000_000_000;
const tur = (kartlar: Record<string, NetworkInterfaceInfo[]>) => takip.adresTuru(kartlar, (an += 60_000));
/** Değişiklik art arda iki turda görülünce kesinleşir */
const yerles = (kartlar: Record<string, NetworkInterfaceInfo[]>) => {
  tur(kartlar);
  return tur(kartlar);
};
const kayitlar = async () => (await h.ok<{ action: string; severity: string; message: string }[]>('patron', 'GET', '/admin/audit?limit=200')).filter((a) => a.action === 'ag.adres');
const durum = (who = 'garson') => h.ok<AgAdresiDTO>(who, 'GET', '/ag/adres');

beforeEach(async () => {
  const { db, schema } = await import('../server/db/client');
  db.delete(schema.syncState).where(eq(schema.syncState.key, 'ag.adres')).run();
  takip.adresTakibiSifirla();
});

describe('kasa bilgisayarının adresi', () => {
  it('ilk görülen adres sessizce saklanır; aynı adres hiçbir şey yazmaz', async () => {
    const once = (await kayitlar()).length;
    expect(yerles(wifi(A))).toBeNull();
    expect(yerles(wifi(A))).toBeNull();
    expect(takip.adresDegisimi(an)).toBeNull();
    expect((await kayitlar()).length).toBe(once);
  });

  it('adres değişince ikinci turda kesinleşir: denetim kaydı, ekran ve telefon metni; yeniden söylenmez', async () => {
    yerles(wifi(A));
    const once = (await kayitlar()).length;
    expect(tur(wifi(B))).toBeNull();
    const d = tur(wifi(B));
    expect(d).toMatchObject({ eski: A, yeni: B });
    expect(takip.adresBildirimi(d!)).toEqual({
      kind: 'ag',
      title: 'Kasa bilgisayarının ağ adresi değişti',
      body: `Tablet ve telefonlar eski adresle (${A}) kasaya bağlanamaz. Kasa ekranındaki yeni karekodu okutun; yeni adres ${B}`,
    });
    expect(yerles(wifi(B))).toBeNull();
    const yeni = await kayitlar();
    expect(yeni.length).toBe(once + 1);
    expect(yeni[0]).toMatchObject({ severity: 'uyari' });
    expect(yeni[0].message).toContain(`${A} → ${B}`);
    expect(await durum()).toMatchObject({ degisim: { eski: A, yeni: B } });
  });

  it('bir turluk oynama, kopan kablo ve boş liste değişiklik sayılmaz', () => {
    yerles(wifi(A));
    tur(wifi(B));
    expect(tur(wifi(A))).toBeNull();
    expect(tur(wifi(B))).toBeNull();
    expect(yerles({})).toBeNull();
    // Boş liste arada: B'nin sayımı baştan başlar
    expect(tur(wifi(B))).toBeNull();
    expect(yerles(wifi(A))).toBeNull();
    expect(takip.adresDegisimi(an)).toBeNull();
  });

  it('eski adres hâlâ duruyorsa (ikinci kart takıldı) değişiklik değil; sanal kart ve Tailscale adres sayılmaz', () => {
    yerles(wifi(A));
    expect(yerles({ Ethernet: [nic(C)], ...wifi(A) })).toBeNull();
    expect(yerles({ 'vEthernet (WSL)': [nic('172.20.48.1')], Tailscale: [nic('100.101.7.9')] })).toBeNull();
    expect(takip.adresDegisimi(an)).toBeNull();
    // Kablo söküldü, Wi-Fi başka adreste: tabletler yine bağlanamaz
    expect(yerles({ Ethernet: [nic(C)] })).toMatchObject({ eski: A, yeni: C });
  });

  it('eski adres geri gelirse uyarı kendiliğinden kalkar; iki kez değişirse ilk eski adres anılır', () => {
    yerles(wifi(A));
    yerles(wifi(B));
    expect(yerles(wifi(C))).toMatchObject({ eski: A, yeni: C });
    yerles(wifi(A));
    expect(takip.adresDegisimi(an)).toBeNull();
    // Yeni bilinen adres A: B'ye geçiş yeniden söylenir
    expect(yerles(wifi(B))).toMatchObject({ eski: A, yeni: B });
  });

  it('kapatılınca görünmez; kapatan denetim kaydında; 7 gün sonra kendiliğinden kalkar', async () => {
    yerles(wifi(A));
    yerles(wifi(B));
    await h.ok('garson', 'POST', '/ag/adres/goruldu', { yeni: B });
    expect((await durum()).degisim).toBeNull();
    const [son] = await kayitlar();
    expect(son.severity).toBe('info');
    yerles(wifi(C));
    expect(takip.adresDegisimi(an)).not.toBeNull();
    expect(takip.adresDegisimi(an + 7 * 86_400_000 + 1)).toBeNull();
  });

  it('arada yeniden değiştiyse eski ekranın "tamam"ı yeni uyarıyı kapatmaz', async () => {
    yerles(wifi(A));
    yerles(wifi(B));
    yerles(wifi(C));
    await h.ok('garson', 'POST', '/ag/adres/goruldu', { yeni: B });
    expect((await durum()).degisim).toMatchObject({ yeni: C });
  });

  it('uçlar oturumsuz açılmaz', async () => {
    expect((await h.call('', 'GET', '/ag/adres')).status).toBe(401);
    expect((await h.call('', 'POST', '/ag/adres/goruldu', { yeni: B })).status).toBe(401);
  });
});

describe('müşteri ekranının tablete yazılacak adresi', () => {
  const yer = (origin: string) => ({ origin, hostname: new URL(origin).hostname });
  it('kasa bilgisayarında localhost yerine ağdaki adres; ağ yoksa boş', () => {
    for (const o of ['http://localhost:4000', 'http://127.0.0.1:4000', 'http://[::1]:4000']) {
      expect(tabletKoku(yer(o), `http://${A}:4000`)).toBe(`http://${A}:4000`);
      expect(tabletKoku(yer(o), null)).toBeNull();
    }
  });
  it('tablet kendi adresini, Tailscale ile bağlanan telefon ağdaki adresi gösterir', () => {
    expect(tabletKoku(yer(`http://${C}:4000`), `http://${A}:4000`)).toBe(`http://${C}:4000`);
    for (const o of ['http://100.101.7.9:4000', 'https://kasa.ornek.ts.net']) expect(tabletKoku(yer(o), `http://${A}:4000`)).toBe(`http://${A}:4000`);
  });
});
