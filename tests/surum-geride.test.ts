import { describe, expect, it } from 'vitest';
import { merkez, type MerkezDeps, type Release } from '../api/_merkez';
import { REDIS_ONEKI } from '../shared/eski-adlar';
import { GERIDE_UYARI_MS, gerideGun, gerideKalma } from '../shared/surum-geride';

const GUN = 86_400_000;
const SON: Release = { version: '0.13.0', build: 1_796_300_000, date: '', not: null };
const ESKI = 1_795_900_000;

describe('gerideKalma: kasa güncel sürümün gerisinde mi', () => {
  it('güncel, sabitlenmiş ya da kanalı bilinmeyen kasa geride değil', () => {
    expect(gerideKalma({ build: SON.build, sabit: false }, SON, null, Date.now())).toBeNull();
    expect(gerideKalma({ build: SON.build + 5, sabit: false }, SON, null, Date.now())).toBeNull();
    expect(gerideKalma({ build: ESKI, sabit: true }, SON, null, Date.now())).toBeNull();
    expect(gerideKalma({ build: ESKI, sabit: false }, null, null, Date.now())).toBeNull();
    expect(gerideKalma({ build: null, sabit: false }, SON, null, Date.now())).toBeNull();
  });

  it('kurmadığı ilk derlemeden beri sayılır; iki gün geçince uyarı', () => {
    const ilk = ESKI + 100;
    const liste = [{ build: SON.build }, { build: ilk + 50 }, { build: ilk }, { build: ESKI }, { build: ESKI - 10 }];
    const az = gerideKalma({ build: ESKI, sabit: false }, SON, liste, ilk * 1000 + GERIDE_UYARI_MS - 1)!;
    expect(az).toEqual({ sonSurum: '0.13.0', sonBuild: SON.build, beri: ilk * 1000, uyari: false });
    const cok = gerideKalma({ build: ESKI, sabit: false }, SON, liste, ilk * 1000 + GERIDE_UYARI_MS)!;
    expect(cok.uyari).toBe(true);
    expect(gerideGun(cok, ilk * 1000 + 3 * GUN + 5)).toBe(3);
    expect(gerideGun(cok, ilk * 1000 + 5)).toBe(1);
  });

  it('liste yoksa son derleme sayılır (süre az sayılır, fazla değil)', () => {
    const g = gerideKalma({ build: ESKI, sabit: false }, SON, null, SON.build * 1000 + GUN)!;
    expect(g.beri).toBe(SON.build * 1000);
    expect(g.uyari).toBe(false);
  });
});

describe('Merkez nabzı: geride kalan kasa için patrona günde bir bildirim', () => {
  const ID = 'a'.repeat(24);
  function kur(over: Record<string, unknown> = {}) {
    const store = new Map<string, string>();
    store.set(`${REDIS_ONEKI}merkez:kurulum:${ID}`, JSON.stringify({ id: ID, key: 'k'.repeat(40), ad: 'Marina', createdAt: 1, lastSeen: null, surum: '0.7.0', build: ESKI, guncelleme: null, gunAcik: false, lisans: { durum: 'aktif', bitis: null }, mod: 'elle', hedef: null, gonderildi: null, ...over }));
    const sent: { kind: string; title: string; body: string; shop?: string | null }[] = [];
    let now = (ESKI + 100) * 1000 + 3 * GUN;
    const deps: MerkezDeps = {
      redis: async (...cmd) => {
        const [c, key, ...rest] = cmd.map(String);
        if (c === 'GET') return store.get(key!) ?? null;
        if (c === 'MGET') return [key!, ...rest].map((k) => store.get(k) ?? null);
        if (c === 'SET') {
          if (rest.includes('NX') && store.has(key!)) return null;
          store.set(key!, rest[0]!);
          return 'OK';
        }
        return null;
      },
      verify: () => true,
      signedShared: () => true,
      admin: async () => false,
      demo: false,
      fetchRelease: async () => SON,
      surumListesi: async () => ({ surumler: [SON, { build: ESKI + 100 }, { build: ESKI }].map((x) => ({ build: x.build, surum: '0.0.0', tarih: '', not: null, ozet: [], goc: null, menuKipleri: null, menuKipSeviyesi: 0, sabitleme: true })), gocler: [] }),
      notify: async (n) => void sent.push(n),
      now: () => now,
    };
    const beat = (body: Record<string, unknown> = {}) =>
      merkez(new Request('https://bulut.test/api/merkez/nabiz', { method: 'POST', headers: { 'x-laf-kurulum': ID }, body: JSON.stringify({ surum: '0.7.0', build: ESKI, gunAcik: false, ...body }) }), new URL('https://bulut.test/api/merkez/nabiz'), 'merkez/nabiz', deps);
    return { store, sent, beat, ileri: (ms: number) => (now += ms) };
  }

  it('iki gündür geride: bir kez; ertesi gün yeniden; "ben gönderince" dükkânda nedeni yazar', async () => {
    const k = kur();
    expect((await k.beat()).status).toBe(200);
    expect((await k.beat()).status).toBe(200);
    expect(k.sent).toHaveLength(1);
    expect(k.sent[0]).toMatchObject({ kind: 'guncelleme', title: 'Kasa eski sürümde', shop: 'Marina' });
    expect(k.sent[0]!.body).toBe('3 gündür eski sürümde (0.7.0; son sürüm 0.13.0). Merkez’de güncelleme gönderilmedi');
    // Bekleme anahtarı bir gün tutulur (sahte Redis'te süre yok: anahtar silinince yeniden gider)
    k.store.delete(`${REDIS_ONEKI}merkez:geride:${ID}`);
    k.ileri(GUN);
    await k.beat();
    expect(k.sent).toHaveLength(2);
    expect(k.sent[1]!.body).toMatch(/^4 gündür/);
  });

  it('otomatik dükkânda metin gün kapanışını söyler', async () => {
    const k = kur({ mod: 'otomatik' });
    await k.beat();
    expect(k.sent[0]!.body).toBe('3 gündür eski sürümde (0.7.0; son sürüm 0.13.0). Gün kapalıyken kurulur; olmazsa Merkez’de “Şimdi güncelle”');
  });

  it('güncel, sabitlenmiş, onay bekleyen ya da iki günden az geride olan kasa için bildirim yok', async () => {
    const guncel = kur();
    await guncel.beat({ build: SON.build, surum: '0.13.0' });
    expect(guncel.sent).toHaveLength(0);
    const sabit = kur();
    await sabit.beat({ sabit: { build: ESKI, surum: '0.7.0', at: 5, kim: 'Okan', neden: 'deneme' } });
    expect(sabit.sent).toHaveLength(0);
    const bekleyen = kur({ lisans: { durum: 'bekliyor' } });
    await bekleyen.beat();
    expect(bekleyen.sent).toHaveLength(0);
    const yeni = kur();
    yeni.ileri(-2 * GUN);
    await yeni.beat();
    expect(yeni.sent).toHaveLength(0);
  });
});
