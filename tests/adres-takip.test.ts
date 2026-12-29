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
type Kartlar = Record<string, NetworkInterfaceInfo[]>;
const A = '192.168.1.10';
const B = '192.168.1.77';
const C = '192.168.0.5';
/** Tablet: kasayla konuşan ağdaki cihaz */
const TABLET = '192.168.1.200';
const wifi = (...adresler: string[]): Kartlar => ({ 'Wi-Fi': adresler.map((a) => nic(a)) });
// 5 Ocak 2027, 12.00 (İstanbul)
const OGLEN = Date.parse('2027-01-05T12:00:00+03:00');
const DK = 60_000;
let an = OGLEN;
const tur = (kartlar: Kartlar) => takip.adresTuru(kartlar, (an += DK));
/** Aynı ağda değişiklik art arda iki turda görülünce kesinleşir */
const yerles = (kartlar: Kartlar, kez = 2) => {
  let d = null;
  for (let i = 0; i < kez; i++) d = tur(kartlar) ?? d;
  return d;
};
/** Tablet bu adresle bağlanır (kasanın gördüğü: bağlantının kasa tarafındaki adresi) */
const baglan = (adres: string, kartlar: Kartlar = wifi(adres)) => {
  takip.adresTuru(kartlar, an);
  takip.adresKullanildi(adres, TABLET, kartlar, an);
};
const kayitlar = async () => (await h.ok<{ action: string; severity: string; message: string }[]>('patron', 'GET', '/admin/audit?limit=200')).filter((a) => a.action === 'ag.adres');
const durum = (who = 'garson') => h.ok<AgAdresiDTO>(who, 'GET', '/ag/adres');

beforeEach(async () => {
  const { db, schema } = await import('../server/db/client');
  db.delete(schema.syncState).where(eq(schema.syncState.key, 'ag.adres')).run();
  takip.adresTakibiSifirla();
  an = OGLEN;
});

describe('kasa bilgisayarının adresi', () => {
  it('tabletin bağlandığı adres sessizce saklanır; hiç cihaz bağlanmayan kasada değişiklik söylenmez', async () => {
    const once = (await kayitlar()).length;
    yerles(wifi(A));
    expect(yerles(wifi(B), 20), 'tableti olmayan kasa').toBeNull();
    baglan(B);
    expect(yerles(wifi(B))).toBeNull();
    // Kasanın kendi penceresi (localhost ya da kendi ağ adresi), Tailscale ve ağda olmayan adres tablet sayılmaz
    takip.adresTakibiSifirla();
    takip.adresKullanildi('127.0.0.1', '127.0.0.1', wifi(A));
    takip.adresKullanildi(A, A, wifi(A));
    takip.adresKullanildi('100.101.7.9', '100.90.1.1', { Tailscale: [nic('100.101.7.9')] });
    takip.adresKullanildi(undefined, undefined);
    expect(yerles(wifi(C))).toMatchObject({ eski: B, yeni: C });
    expect((await kayitlar()).length).toBe(once + 1);
  });

  it('adres değişince ikinci turda kesinleşir: denetim kaydı, ekran ve telefon metni; yeniden söylenmez', async () => {
    baglan(A);
    const once = (await kayitlar()).length;
    expect(tur(wifi(B))).toBeNull();
    const d = tur(wifi(B));
    expect(d).toMatchObject({ eski: A, yeni: B });
    expect(takip.adresBildirimi(d!)).toEqual({
      kind: 'ag',
      title: 'Kasa bilgisayarının ağ adresi değişti',
      body: `Tablet ve telefonlar eski adresle (${A}) kasaya bağlanamaz. Kasa ekranındaki yeni karekodu okutun; yeni adres ${B}`,
    });
    expect(yerles(wifi(B), 20)).toBeNull();
    const yeni = await kayitlar();
    expect(yeni.length).toBe(once + 1);
    expect(yeni[0]).toMatchObject({ severity: 'uyari' });
    expect(yeni[0].message).toContain(`${A} → ${B}`);
    expect(takip.adresDegisimi(an)).toMatchObject({ eski: A, yeni: B });
  });

  it('bir turluk oynama, kopan kablo ve boş liste değişiklik sayılmaz', () => {
    baglan(A);
    tur(wifi(B));
    expect(tur(wifi(A))).toBeNull();
    expect(tur(wifi(B))).toBeNull();
    expect(yerles({}, 20)).toBeNull();
    // Boş liste arada: B'nin sayımı baştan başlar
    expect(tur(wifi(B))).toBeNull();
    expect(yerles(wifi(A))).toBeNull();
    expect(takip.adresDegisimi(an)).toBeNull();
  });

  it('eski adres hâlâ duruyorsa (ikinci kart takıldı) değişiklik değil; sanal kart, Tailscale ve VPN adres sayılmaz', () => {
    baglan(A);
    expect(yerles({ Ethernet: [nic(C)], ...wifi(A) })).toBeNull();
    const oburleri: Kartlar = {
      'vEthernet (WSL)': [nic('172.20.48.1')],
      Tailscale: [nic('100.101.7.9')],
      'Radmin VPN': [nic('26.10.4.7')],
      'ZeroTier One [abcd]': [nic('10.147.20.3')],
      'Yerel Ağ Bağlantısı* 2': [nic('192.168.137.1')],
      Hamachi: [nic('25.3.4.5')],
    };
    // Modem kapandı, yalnız bunlar kaldı: karekodu tablette açılmazdı
    expect(yerles(oburleri, 30)).toBeNull();
    expect(takip.adresDegisimi(an)).toBeNull();
    // Kablo söküldü, Wi-Fi aynı modemde başka adreste: tabletler bağlanamaz
    baglan(A);
    expect(yerles({ Kablosuz: [nic(B)] })).toMatchObject({ eski: A, yeni: B });
  });

  it('yazıcıya giden sabit adresli ikinci kart: modem kısa süre kapanınca söylenmez, Wi-Fi değişince doğru karekod', () => {
    const yazici = { Ethernet: [nic('192.168.123.1')] };
    baglan(A, { ...yazici, ...wifi(A) });
    expect(takip.tabletUrl({ ...yazici, ...wifi(A) }, an)).toContain(`//${A}:`);
    expect(yerles(yazici, 6), 'modem yeniden açılıyor').toBeNull();
    expect(yerles({ ...yazici, ...wifi(A) })).toBeNull();
    expect(yerles({ ...yazici, ...wifi(B) })).toMatchObject({ eski: A, yeni: B });
    expect(takip.tabletUrl({ ...yazici, ...wifi(B) }, an)).toContain(`//${B}:`);
    // Modem uzun süre kapalı: yazıcının ağı tabletlerin ağı değildir, karekodu tablette açılmazdı
    baglan(B, { ...yazici, ...wifi(B) });
    expect(yerles(yazici, 30)).toBeNull();
    expect(yerles({ ...yazici, ...wifi(C) })).toMatchObject({ eski: B, yeni: C });
    expect(takip.tabletUrl({ ...yazici, ...wifi(C) }, an)).toContain(`//${C}:`);
  });

  it('kasa yeni takılan başka karta geçtiyse on turda söylenir; sonra asıl kart dönerse doğrusu söylenir', () => {
    baglan(A);
    expect(yerles({ Ethernet: [nic(C)] }, 9)).toBeNull();
    expect(yerles({ Ethernet: [nic(C)] }, 1)).toMatchObject({ eski: A, yeni: C });
    expect(yerles({ Ethernet: [nic(C)], ...wifi(B) })).toMatchObject({ eski: A, yeni: B });
    expect(yerles({ Ethernet: [nic(C)], ...wifi(B) }, 20)).toBeNull();
  });

  it('tabletler iki kartın adresini de kullanıyorsa biri değişince söylenir, öbürü duruyor olsa da', () => {
    const iki = (kablo: string): Kartlar => ({ ...wifi(A), Ethernet: [nic(kablo)] });
    baglan(A, iki(B));
    baglan(B, iki(B));
    expect(yerles(iki('192.168.1.88'))).toMatchObject({ eski: B, yeni: '192.168.1.88' });
    expect(takip.tabletUrl(iki('192.168.1.88'), an)).toContain('//192.168.1.88:');
  });

  it('oynayan kablo: bir tablet Wi-Fi adresine geçse de kablo dönünce şerit kalkar, yeniden kopunca yeniden söylenir', () => {
    const iki: Kartlar = { ...wifi(A), Ethernet: [nic(B)] };
    baglan(B, iki);
    expect(yerles(wifi(A))).toMatchObject({ eski: B, yeni: A });
    baglan(A);
    yerles(iki);
    expect(takip.adresDegisimi(an)).toBeNull();
    expect(yerles(wifi(A))).toMatchObject({ eski: B, yeni: A });
  });

  it('kapatılmamış uyarı sıradaki değişikliği örtmez, yeni adresi önce bir cihaz bulsa da', () => {
    baglan(A);
    yerles(wifi(B));
    baglan(B);
    baglan(C);
    expect(yerles(wifi(C))).toMatchObject({ eski: B, yeni: C });
  });

  it('uyarının süresi kasa kapalıyken dolduysa ve adres yeniden değiştiyse yenisi söylenir', () => {
    baglan(A);
    expect(yerles(wifi(B))).toMatchObject({ eski: A, yeni: B });
    an += 6 * 86_400_000;
    baglan(B);
    takip.adresTakibiSifirla();
    an += 2 * 86_400_000;
    expect(yerles(wifi(C), 3)).toMatchObject({ eski: B, yeni: C });
  });

  it('modem kapalıyken yazıcının ağı karekod olmaz: şerit dururken de, müşteri ekranında da; yazıcı arada kapansa da', () => {
    const yazici: Kartlar = { Ethernet: [nic('192.168.123.1')] };
    baglan(A, { ...yazici, ...wifi(A) });
    tur({ ...yazici, ...wifi(A) });
    expect(takip.tabletUrl(yazici, an)).toBeNull();
    // Yazıcı gece kapalıydı, sabah açıldı; modem hâlâ kapalı
    expect(yerles(wifi(A))).toBeNull();
    expect(yerles(yazici, 30)).toBeNull();
    expect(takip.tabletUrl(yazici, an)).toBeNull();
    expect(yerles({ ...yazici, ...wifi(B) })).toMatchObject({ eski: A, yeni: B });
    yerles(yazici, 3);
    expect(takip.tabletUrl(yazici, an)).toBeNull();
    // Tablet gerçekten o karttan bağlanırsa adresi verilir
    baglan('192.168.123.1', yazici);
    expect(takip.tabletUrl(yazici, an)).toContain('//192.168.123.1:');
  });

  it('eski adres dönmeden kalkan şerit denetim kaydına "eski adresine döndü" yazmaz', async () => {
    baglan(A);
    an += 5 * 3_600_000;
    expect(yerles(wifi(B))).toMatchObject({ eski: A, yeni: B });
    const once = (await kayitlar()).length;
    // Tabletler B'yi kullanır; A'nın son kullanımı bir haftayı, şeridin süresinden önce geçer
    an = OGLEN + 7 * 86_400_000 + 3_600_000;
    baglan(B);
    expect(yerles(wifi(B))).toBeNull();
    expect(takip.adresDegisimi(an)).toBeNull();
    expect((await kayitlar()).length).toBe(once);
  });

  it('tabletler günler önce bıraktığı adres kaybolunca söylenmez', () => {
    const iki: Kartlar = { ...wifi(A), Ethernet: [nic(B)] };
    baglan(B, iki);
    an += 8 * 86_400_000;
    baglan(A, iki);
    expect(yerles(wifi(A), 20)).toBeNull();
    // Hepsi eskiyse (kafe tatildeydi) söylenir
    an += 30 * 86_400_000;
    expect(yerles(wifi(C))).toMatchObject({ eski: A, yeni: C });
  });

  it('eski adres geri gelirse uyarı kendiliğinden kalkar; iki kez değişirse tabletlerin bildiği adres anılır', () => {
    baglan(A);
    yerles(wifi(B));
    expect(yerles(wifi(C))).toMatchObject({ eski: A, yeni: C });
    yerles(wifi(A));
    expect(takip.adresDegisimi(an)).toBeNull();
    expect(yerles(wifi(B))).toMatchObject({ eski: A, yeni: B });
  });

  it('tabletler yeni adrese geçtiyse ilk adrese dönüş de değişikliktir, "tamam"a basılmamış ve uyarının süresi dolmuş olsa da', () => {
    baglan(A);
    yerles(wifi(B));
    baglan(B);
    expect(takip.adresDegisimi(an), 'bir tablet geçti, öbürleri geçmemiş olabilir').not.toBeNull();
    an += 10 * 86_400_000;
    expect(yerles(wifi(B))).toBeNull();
    expect(yerles(wifi(A))).toMatchObject({ eski: B, yeni: A });
  });

  it('bilgisayar adıyla bağlanan cihaz değişikliği gizlemez', () => {
    baglan(A);
    baglan(B);
    expect(yerles(wifi(B))).toMatchObject({ eski: A, yeni: B });
  });

  it('kapatılınca görünmez; kapatan denetim kaydında; 7 gün sonra kendiliğinden kalkar ve yeniden söylenmez', async () => {
    baglan(A);
    yerles(wifi(B));
    await h.ok('garson', 'POST', '/ag/adres/goruldu', { yeni: B });
    expect(takip.adresDegisimi(an)).toBeNull();
    const [son] = await kayitlar();
    expect(son.severity).toBe('info');
    yerles(wifi(C));
    expect(takip.adresDegisimi(an)).not.toBeNull();
    an += 7 * 86_400_000 + 1;
    expect(takip.adresDegisimi(an)).toBeNull();
    expect(yerles(wifi(C), 20)).toBeNull();
  });

  it('arada yeniden değiştiyse eski ekranın "tamam"ı yeni uyarıyı kapatmaz', async () => {
    baglan(A);
    yerles(wifi(B));
    yerles(wifi(C));
    await h.ok('garson', 'POST', '/ag/adres/goruldu', { yeni: B });
    expect(takip.adresDegisimi(an)).toMatchObject({ yeni: C });
  });

  it('uç: yeni karekodun adresi ve değişiklik oturumu olan herkese; oturumsuz açılmaz', async () => {
    const { networkInfo, gercekAglar } = await import('../server/lib/network');
    const r = await durum();
    expect(r.url).toBe(gercekAglar(networkInfo())[0]?.url ?? null);
    expect(r.degisim).toBeNull();
    expect((await h.call('', 'GET', '/ag/adres')).status).toBe(401);
    expect((await h.call('', 'POST', '/ag/adres/goruldu', { yeni: B })).status).toBe(401);
  });

  it('kasaya gelen istek adresi bildirir: bağlantının iki ucu', async () => {
    const { gercekAglar, networkInfo } = await import('../server/lib/network');
    const kendi = gercekAglar(networkInfo())[0]?.address;
    const { createApp } = await import('../server/app');
    const iste = (localAddress: string, remoteAddress: string) => createApp().request('/api/health', {}, { incoming: { socket: { localAddress, remoteAddress } } });
    await iste('127.0.0.1', '127.0.0.1');
    expect(takip.tabletlerinAdresi()).toBeNull();
    if (!kendi) return;
    await iste(`::ffff:${kendi}`, `::ffff:${TABLET}`);
    expect(takip.tabletlerinAdresi()).toBe(kendi);
  });
});

describe('patronun telefonuna haber (jobs.ts her dakika `adresTiki`)', () => {
  const giden: string[] = [];
  let ulasir = true;
  const tik = async (kartlar: Kartlar, dk = 1) => {
    for (let i = 0; i < dk; i++)
      await takip.adresTiki({
        kartlar,
        now: (an += DK),
        gonder: async (n) => {
          giden.push(n.body);
          return ulasir;
        },
      });
  };
  beforeEach(() => {
    giden.length = 0;
    ulasir = true;
    baglan(A);
  });

  it('değişiklik başına bir kez; gidemezse on dakikada bir yeniden, eski adres dönerse hiç', async () => {
    await tik(wifi(B), 60);
    expect(giden).toEqual([expect.stringContaining(`yeni adres ${B}`)]);
    giden.length = 0;
    ulasir = false;
    an += 7 * 3_600_000 - 60 * DK;
    await tik(wifi(C), 25);
    expect(giden.length, 'internet yok').toBe(3);
    await tik(wifi(A), 30);
    ulasir = true;
    await tik(wifi(A), 60);
    expect(giden.length).toBe(3);
  });

  it('oynayan kablo telefonu doldurmaz: haberler arası en az 6 saat', async () => {
    for (let i = 0; i < 10; i++) {
      await tik(wifi(B), 2);
      await tik(wifi(A), 1);
    }
    expect(giden).toHaveLength(1);
  });

  it('gece bekler: modem 03.00’te adres verdiyse haber sabah 08.00’de', async () => {
    an = Date.parse('2027-01-06T03:00:00+03:00');
    await tik(wifi(B), 4 * 60 + 55);
    expect(giden).toEqual([]);
    await tik(wifi(B), 10);
    expect(giden).toHaveLength(1);
    const { readFileSync } = await import('node:fs');
    expect(readFileSync('server/jobs.ts', 'utf8')).toMatch(/setInterval\(\(\) => void adresTiki\(\{ gonder: anlikBildirim \}\)/);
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
