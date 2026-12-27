import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { REDIS_ONEKI, VERCEL_ALANI } from '@shared/eski-adlar';
import { DAVET_OMRU_MS, GECMIS_EN_COK, type KontrolGecmisi, type KontrolPaneli, type UyeRolu, type UzaktanUye } from '../shared/kontrol';
import { islemMetni } from '../shared/sunucu-metni';
import { type UpstashCall, upstashCommand } from './fake-upstash';

/**
 * Panel erişiminin geçmişi (AsilPOS Uzaktan, docs/UZAKTAN-YONETIM.md §3): sahibin davet, yeni davet kodu, rol, şube, iki adım
 * ve kaldırma işlemi birer satır yazar; davet edilen kişinin üyeliğini açması da. Liste kasalarınkinden ayrıdır, yalnız sahip
 * okur. E-postalar uydurmadır
 */
const SECRET = 's'.repeat(40);
const SAHIP = 'sahip@ornek.test';
const ORTAK = 'ortak@ornek.test';
const MUDUR = 'mudur@ornek.test';
const DAVET = 'GECMIS-7K3P-Q92X';
const A = 'a'.repeat(24);
const B = 'b'.repeat(24);
const LISTE = `${REDIS_ONEKI}kontrol:uye-gecmis`;
const uyeAnahtari = (e: string) => `${REDIS_ONEKI}uye:${e}`;
const davetAnahtari = (e: string) => `${REDIS_ONEKI}uye-davet:${e}`;

const store = new Map<string, string>();
const log: UpstashCall[] = [];
/** Redis'e giden komutlar, gönderildiği gibi (betiğin değişkenleri ve süreler) */
const ham: string[][] = [];
/** Bu komut bu anahtara gelince Redis düşer */
let dusen: { cmd?: string; key: string } | null = null;
/** Kayıt değiştirme betiğinden hemen önce araya giren yazım (yarış) */
let araya: (() => void) | null = null;
function redisKomutu(cmd: string[]): unknown {
  ham.push(cmd);
  if (cmd[0] === 'EVAL') araya?.();
  if (dusen && cmd.includes(dusen.key) && (!dusen.cmd || dusen.cmd === cmd[0])) throw new Error('kapalı');
  return upstashCommand(store, cmd, log);
}
/** Bu komutun yanıtı alındıktan sonra araya giren istek (yarış); bir kez çalışır */
let sonra: { cmd: string; is: () => unknown } | null = null;
const redis = async (...cmd: (string | number)[]) => {
  const r = redisKomutu(cmd.map(String));
  if (sonra?.cmd === cmd[0]) {
    const { is } = sonra;
    sonra = null;
    await is();
  }
  return r;
};

type Ben = { eposta: string | null; rol: UyeRolu; kapsam?: string[] } | null;
const BEN: Ben = { eposta: SAHIP, rol: 'sahip' };
interface Yanit<T = any> {
  status: number;
  body: T;
  text: string;
}
async function iste<T = any>(yontem: 'GET' | 'POST', yol: string, body?: unknown, ben: Ben = BEN, ek: { sahipler?: string[]; demo?: boolean } = {}): Promise<Yanit<T>> {
  const { kontrol } = await import('../api/_kontrol');
  const url = new URL(`https://${VERCEL_ALANI}/api/kontrol/${yol}`);
  const res = await kontrol(new Request(url, { method: yontem, body: yontem === 'POST' ? JSON.stringify(body ?? {}) : undefined }), url, `kontrol/${yol}`, {
    redis,
    oturum: async () => ben,
    demo: ek.demo ?? false,
    dukkan: async () => 'default',
    secret: SECRET,
    sahipler: ek.sahipler ?? [SAHIP, ORTAK],
  });
  const text = await res.text();
  return { status: res.status, body: JSON.parse(text) as T, text };
}
const satirlar = () => (JSON.parse(store.get(LISTE) ?? '[]') as string[]).map((s) => JSON.parse(s) as KontrolGecmisi);
const ozetler = () => satirlar().map((s) => s.ozet);
const uyeYaz = (eposta: string, kayit: Record<string, unknown>) => store.set(uyeAnahtari(eposta), JSON.stringify({ h: 's1$ornek', at: 1, ...kayit }));
const davetEt = (eposta: string, ek: Record<string, unknown> = {}) => iste<{ kod: string }>('POST', 'uye', { eposta, rol: 'yonetici', subeler: null, ...ek });

beforeEach(() => {
  store.clear();
  log.length = 0;
  ham.length = 0;
  dusen = null;
  araya = null;
  sonra = null;
});

describe('sahibin her işlemi bir satır', () => {
  it('davet: kime, hangi rol ve şubelerle, kim, ne zaman; kod ve özeti yok', async () => {
    const once = Date.now();
    const r = await davetEt(MUDUR, { subeler: [A] });
    expect(r.status).toBe(200);
    expect(satirlar()).toEqual([{ id: expect.stringMatching(/^k_[\w-]{24}$/), tur: 'uye.islem', ozet: `Panele davet: ${MUDUR} (Yönetici)`, kim: SAHIP, at: expect.any(Number), durum: 'uygulandi', mesaj: null, bitti: null, subeler: [A] }]);
    expect(satirlar()[0]!.at).toBeGreaterThanOrEqual(once);
    const ham = store.get(LISTE)!;
    const ozet = (JSON.parse(store.get(davetAnahtari(MUDUR))!) as { kod: string }).kod;
    for (const gizli of [r.body.kod, r.body.kod.replaceAll('-', ''), ozet]) expect(ham).not.toContain(gizli);
  });

  it('yeni davet kodu ayrı söylenir; süresi dolmuş davetin ardından yeniden davet', async () => {
    await davetEt(MUDUR);
    const r = await davetEt(MUDUR, { rol: 'izleyici' });
    expect(ozetler()).toEqual([`Yeni davet kodu: ${MUDUR} (Yalnız görür)`, `Panele davet: ${MUDUR} (Yönetici)`]);
    expect(satirlar()[0]!.subeler).toBeNull();
    expect(store.get(LISTE)).not.toContain(r.body.kod);
    const eski = JSON.parse(store.get(davetAnahtari(MUDUR))!) as Record<string, unknown>;
    store.set(davetAnahtari(MUDUR), JSON.stringify({ ...eski, at: Date.now() - DAVET_OMRU_MS - 1000 }));
    await davetEt(MUDUR);
    expect(ozetler()[0]).toBe(`Panele davet: ${MUDUR} (Yönetici)`);
  });

  // Sahte Redis betiği çalıştırmaz ve süreye bakmaz: betiğin sırası ve davetin 7 günü burada denetlenir
  it('davet betiğine giden değişkenler: iki anahtar, okunan ham kayıtlar, yeni kayıt, 7 gün', async () => {
    const betik = () => ham.filter((c) => c[0] === 'EVAL' && c[1]!.startsWith('-- asilpos:davet-yaz')).at(-1)!;
    await davetEt(MUDUR);
    const ilk = store.get(davetAnahtari(MUDUR))!;
    expect(betik().slice(2)).toEqual(['2', davetAnahtari(MUDUR), uyeAnahtari(MUDUR), '', '', ilk, '604800']);
    // Yeni kod, rolsüz eski üye kaydıyla
    const rolsuz = JSON.stringify({ h: 's1$ornek', at: 1 });
    store.set(uyeAnahtari(MUDUR), rolsuz);
    await davetEt(MUDUR);
    expect(betik().slice(2)).toEqual(['2', davetAnahtari(MUDUR), uyeAnahtari(MUDUR), ilk, rolsuz, store.get(davetAnahtari(MUDUR)), '604800']);
    expect(betik()[1]!.split('\n').slice(1)).toEqual([
      "if (redis.call('GET', KEYS[1]) or '') ~= ARGV[1] or (redis.call('GET', KEYS[2]) or '') ~= ARGV[2] then return 0 end",
      "redis.call('SET', KEYS[1], ARGV[3], 'EX', tonumber(ARGV[4]))",
      "redis.call('DEL', KEYS[2])",
      'return 1',
    ]);
  });

  it('rol: eskisi ve yenisi; aynı rol yeniden istenirse satır yok, yanıt başarılı', async () => {
    uyeYaz(MUDUR, { rol: 'yonetici' });
    expect((await iste('POST', 'uye-rol', { eposta: MUDUR.toUpperCase(), rol: 'izleyici' })).status).toBe(200);
    expect(satirlar()).toMatchObject([{ ozet: `Rol değişti: ${MUDUR} (Yönetici → Yalnız görür)`, kim: SAHIP, tur: 'uye.islem' }]);
    expect(satirlar()[0]).not.toHaveProperty('subeler');
    const ayni = await iste('POST', 'uye-rol', { eposta: MUDUR, rol: 'izleyici' });
    expect([ayni.status, ayni.body]).toEqual([200, { ok: true }]);
    expect(satirlar()).toHaveLength(1);
    // Bekleyen davetin rolü de
    await davetEt('bekleyen@ornek.test');
    await iste('POST', 'uye-rol', { eposta: 'bekleyen@ornek.test', rol: 'izleyici' });
    expect(ozetler()[0]).toBe('Rol değişti: bekleyen@ornek.test (Yönetici → Yalnız görür)');
  });

  it('şubeler: yeni küme; sırası değişik aynı küme satır değildir', async () => {
    uyeYaz(MUDUR, { rol: 'yonetici' });
    const sube = (subeler: unknown) => iste('POST', 'uye-sube', { eposta: MUDUR, subeler });
    expect((await sube(null)).status).toBe(200);
    expect(satirlar()).toEqual([]);
    await sube([A, B]);
    expect((await sube([B, A])).status).toBe(200);
    await sube([]);
    await sube(null);
    expect(satirlar().map((s) => [s.ozet, s.subeler])).toEqual([null, [], [A, B]].map((x) => [`Göreceği şubeler değişti: ${MUDUR}`, x]));
    // İstek yine de bugünkü gibi yazılır
    await sube([B]);
    await sube([B]);
    expect(satirlar()).toHaveLength(4);
    expect(JSON.parse(store.get(uyeAnahtari(MUDUR))!)).toMatchObject({ subeler: [B], rol: 'yonetici' });
  });

  it('ortamdaki sahibin sahiplikten çıkınca kalacağı: seçim, değişmeyen seçim, kaldırma', async () => {
    uyeYaz(ORTAK, {});
    const sube = (rol: string | null, subeler: string[] | null) => iste('POST', 'uye-sube', { eposta: ORTAK, rol, subeler });
    expect((await sube(null, null)).status).toBe(200);
    expect(satirlar()).toEqual([]);
    await sube('yonetici', [A]);
    await sube('yonetici', [A]);
    await sube('izleyici', [A]);
    await sube(null, null);
    await sube(null, null);
    expect(satirlar().map((s) => [s.ozet, s.subeler])).toEqual([
      [`Sahiplikten çıkınca kalacağı rol kaldırıldı: ${ORTAK}`, undefined],
      [`Sahiplikten çıkınca rolü ve şubeleri: ${ORTAK} (Yalnız görür)`, [A]],
      [`Sahiplikten çıkınca rolü ve şubeleri: ${ORTAK} (Yönetici)`, [A]],
    ]);
  });

  it('iki adım sıfırlama: bir satır, sır yok; zaten kapalıysa 409 ve satır yok', async () => {
    uyeYaz(MUDUR, { rol: 'yonetici', t: 'v1.ornek.sir.metni', ta: 1 });
    expect((await iste('POST', 'uye-iki-adim', { eposta: MUDUR })).status).toBe(200);
    expect(satirlar()).toMatchObject([{ ozet: `İki adımlı giriş sıfırlandı: ${MUDUR}`, kim: SAHIP }]);
    expect(store.get(LISTE)).not.toContain('v1.ornek');
    expect((await iste('POST', 'uye-iki-adim', { eposta: MUDUR })).status).toBe(409);
    expect(satirlar()).toHaveLength(1);
  });

  it('kaldırma: üye ve bekleyen davet; listede olmayanı kaldırma bugünkü gibi başarılı ama satırsız', async () => {
    uyeYaz(MUDUR, { rol: 'yonetici' });
    store.set(`${REDIS_ONEKI}uyeler`, JSON.stringify([MUDUR]));
    expect((await iste('POST', 'uye-sil', { eposta: MUDUR })).status).toBe(200);
    expect((await iste('POST', 'uye-sil', { eposta: MUDUR })).status).toBe(200);
    expect((await iste('POST', 'uye-sil', { eposta: 'yok@ornek.test' })).status).toBe(200);
    expect(ozetler()).toEqual([`Panelden kaldırıldı: ${MUDUR}`]);
    await davetEt('bekleyen@ornek.test');
    await iste('POST', 'uye-sil', { eposta: 'bekleyen@ornek.test' });
    expect(ozetler()[0]).toBe('Panelden kaldırıldı: bekleyen@ornek.test');
  });

  it('parolalı girişte (e-postasız sahip) kim, kayıtlardaki sözle durur', async () => {
    uyeYaz(MUDUR, { rol: 'yonetici' });
    await iste('POST', 'uye-rol', { eposta: MUDUR, rol: 'izleyici' }, { eposta: null, rol: 'sahip' }, { sahipler: [] });
    expect(satirlar()).toMatchObject([{ kim: 'parola' }]);
  });

  it('her yazım iki komut; en çok GECMIS_EN_COK satır, yeniden eskiye', async () => {
    uyeYaz(MUDUR, { rol: 'yonetici' });
    store.set(LISTE, JSON.stringify(Array.from({ length: GECMIS_EN_COK }, (_, i) => JSON.stringify({ id: `k_${i}`, tur: 'uye.islem', ozet: `eski ${i}`, kim: SAHIP, at: 1, durum: 'uygulandi', mesaj: null, bitti: null }))));
    await iste('POST', 'uye-rol', { eposta: MUDUR, rol: 'izleyici' });
    expect(log.filter((c) => c.key === LISTE).map((c) => c.cmd)).toEqual(['LPUSH', 'LTRIM']);
    expect(satirlar()).toHaveLength(GECMIS_EN_COK);
    expect(ozetler().slice(0, 2)).toEqual([`Rol değişti: ${MUDUR} (Yönetici → Yalnız görür)`, 'eski 0']);
  });
});

describe('olmayan değişikliğin satırı yok, olan değişiklik başarısız görünmez', () => {
  it('reddedilen istekler', async () => {
    uyeYaz(MUDUR, { rol: 'yonetici' });
    const istekler: [string, unknown, number][] = [
      ['uye', { eposta: 'bozuk', rol: 'yonetici', subeler: null }, 400],
      ['uye', { eposta: 'yeni@ornek.test', rol: 'sahip', subeler: null }, 400],
      ['uye', { eposta: 'yeni@ornek.test', rol: 'yonetici' }, 400],
      ['uye', { eposta: 'yeni@ornek.test', rol: 'yonetici', subeler: null, dil: 'xx' }, 400],
      ['uye', { eposta: MUDUR, rol: 'yonetici', subeler: null }, 409],
      ['uye', { eposta: SAHIP, rol: 'yonetici', subeler: null }, 409],
      ['uye-rol', { eposta: 'yok@ornek.test', rol: 'yonetici' }, 404],
      ['uye-rol', { eposta: ORTAK, rol: 'yonetici' }, 409],
      ['uye-sube', { eposta: 'yok@ornek.test', subeler: null }, 404],
      ['uye-sube', { eposta: MUDUR }, 400],
      ['uye-sube', { eposta: ORTAK, rol: 'yonetici', subeler: null }, 409],
      ['uye-sil', { eposta: SAHIP }, 409],
      ['uye-iki-adim', { eposta: MUDUR }, 409],
      ['uye-iki-adim', { eposta: SAHIP }, 409],
      ['uye-iki-adim', { eposta: 'yok@ornek.test' }, 404],
    ];
    for (const [yol, body, durum] of istekler) expect((await iste('POST', yol, body)).status, `${yol} ${JSON.stringify(body)}`).toBe(durum);
    for (const ben of [{ eposta: MUDUR, rol: 'yonetici' }, { eposta: MUDUR, rol: 'izleyici' }] as Ben[]) expect((await iste('POST', 'uye-sil', { eposta: MUDUR }, ben)).status).toBe(403);
    expect(store.has(LISTE)).toBe(false);
  });

  it('kayıt her denemede değişirse 409: satır yok; bir kez değişirse tek satır ve son kayıttan', async () => {
    uyeYaz(MUDUR, { rol: 'yonetici', t: 'v1.x', ta: 1 });
    let n = 0;
    araya = () => uyeYaz(MUDUR, { rol: 'yonetici', t: 'v1.x', ta: 1, son: ++n });
    for (const [yol, ek] of [['uye-rol', { rol: 'izleyici' }], ['uye-sube', { subeler: [A] }], ['uye-iki-adim', {}]] as const) expect((await iste('POST', yol, { eposta: MUDUR, ...ek })).status, yol).toBe(409);
    expect(store.has(LISTE)).toBe(false);
    araya = () => {
      araya = null;
      uyeYaz(MUDUR, { rol: 'izleyici' });
    };
    expect((await iste('POST', 'uye-rol', { eposta: MUDUR, rol: 'izleyici' })).status).toBe(200);
    // Aradaki istek aynı rolü yazmış: bu istek bir şey değiştirmedi
    expect(store.has(LISTE)).toBe(false);
  });

  it('geçmiş yazılamazsa işlem yine başarılı; e-posta günlüğe düşmez', async () => {
    const uyari = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    try {
      uyeYaz(ORTAK, {});
      for (const cmd of ['LPUSH', 'LTRIM']) {
        dusen = { cmd, key: LISTE };
        uyeYaz(MUDUR, { rol: 'yonetici', t: 'v1.x', ta: 1 });
        const davet = await davetEt('yeni@ornek.test');
        expect([davet.status, typeof davet.body.kod]).toEqual([200, 'string']);
        for (const [yol, body] of [
          ['uye-rol', { eposta: MUDUR, rol: 'izleyici' }],
          ['uye-sube', { eposta: MUDUR, subeler: [cmd === 'LPUSH' ? A : B] }],
          ['uye-sube', { eposta: ORTAK, rol: cmd === 'LPUSH' ? 'yonetici' : 'izleyici', subeler: null }],
          ['uye-iki-adim', { eposta: MUDUR }],
          ['uye-sil', { eposta: MUDUR }],
        ] as const)
          expect([(await iste('POST', yol, body)).status, yol], cmd).toEqual([200, yol]);
        expect(store.has(uyeAnahtari(MUDUR))).toBe(false);
      }
      expect(uyari).toHaveBeenCalledTimes(12);
      expect(JSON.stringify(uyari.mock.calls)).not.toContain('@');
    } finally {
      uyari.mockRestore();
    }
  });

  it('değişiklik yazılamazsa satır da yok', async () => {
    dusen = { key: davetAnahtari(MUDUR), cmd: 'EVAL' };
    await expect(davetEt(MUDUR)).rejects.toThrow();
    dusen = null;
    expect(store.has(LISTE)).toBe(false);
  });

  it('değişiklikten sonraki temizlik komutu düşerse satır yazılmıştır; yeniden denemek ikinciyi yazmaz', async () => {
    const uyeler = `${REDIS_ONEKI}uyeler`;
    const durumlar: { yol: string; body: Record<string, unknown>; dus: { cmd: string; key: string }; tekrar: number; ozet: string[] }[] = [
      { yol: 'uye-iki-adim', body: { eposta: MUDUR }, dus: { cmd: 'DEL', key: `${REDIS_ONEKI}totp-bekleyen:${MUDUR}` }, tekrar: 409, ozet: [`İki adımlı giriş sıfırlandı: ${MUDUR}`] },
      { yol: 'uye-sube', body: { eposta: ORTAK, rol: 'yonetici', subeler: [A] }, dus: { cmd: 'SADD', key: uyeler }, tekrar: 200, ozet: [`Sahiplikten çıkınca rolü ve şubeleri: ${ORTAK} (Yönetici)`] },
      { yol: 'uye-sil', body: { eposta: MUDUR }, dus: { cmd: 'SREM', key: uyeler }, tekrar: 200, ozet: [`Panelden kaldırıldı: ${MUDUR}`] },
      // Yeniden denenen davet yeni bir koddur: ilkinin kodu geçersiz olur
      { yol: 'uye', body: { eposta: 'yeni@ornek.test', rol: 'yonetici', subeler: null }, dus: { cmd: 'SADD', key: uyeler }, tekrar: 200, ozet: ['Yeni davet kodu: yeni@ornek.test (Yönetici)', 'Panele davet: yeni@ornek.test (Yönetici)'] },
    ];
    for (const { yol, body, dus, tekrar, ozet } of durumlar) {
      store.clear();
      uyeYaz(ORTAK, {});
      uyeYaz(MUDUR, { rol: 'yonetici', t: 'v1.x', ta: 1 });
      store.set(uyeler, JSON.stringify([MUDUR]));
      dusen = dus;
      await expect(iste('POST', yol, body), yol).rejects.toThrow('kapalı');
      dusen = null;
      expect((await iste('POST', yol, body)).status, yol).toBe(tekrar);
      expect(ozetler(), yol).toEqual(ozet);
    }
  });
});

describe('aynı anda gelen istekler: satır olanı anlatır', () => {
  const baskaSahip: Ben = { eposta: ORTAK, rol: 'sahip' };
  const davet = (eposta: string) => JSON.parse(store.get(davetAnahtari(eposta)) ?? 'null') as { rol: string; kod: string; kim: string } | null;

  it('iki sahip aynı kişiyi kaldırır: tek satır, kaydı silen sahibin', async () => {
    uyeYaz(MUDUR, { rol: 'yonetici' });
    store.set(`${REDIS_ONEKI}uyeler`, JSON.stringify([MUDUR]));
    sonra = { cmd: 'DEL', is: async () => expect((await iste('POST', 'uye-sil', { eposta: MUDUR }, baskaSahip)).status).toBe(200) };
    expect((await iste('POST', 'uye-sil', { eposta: MUDUR })).status).toBe(200);
    expect(satirlar().map((s) => [s.ozet, s.kim])).toEqual([[`Panelden kaldırıldı: ${MUDUR}`, SAHIP]]);
    // Davetinin süresi dolmuş kişi panelde değildir: kümeden düşer, satır yazılmaz
    store.set(`${REDIS_ONEKI}uyeler`, JSON.stringify(['dolmus@ornek.test']));
    expect((await iste('POST', 'uye-sil', { eposta: 'dolmus@ornek.test' })).status).toBe(200);
    expect(store.has(`${REDIS_ONEKI}uyeler`)).toBe(false);
    expect(satirlar()).toHaveLength(1);
  });

  it('iki sahip aynı kişiyi davet eder: ikinci yazım "Yeni davet kodu"dur, onun kodu geçer', async () => {
    sonra = { cmd: 'MGET', is: async () => expect((await iste('POST', 'uye', { eposta: MUDUR, rol: 'izleyici', subeler: [A] }, baskaSahip)).status).toBe(200) };
    const r = await davetEt(MUDUR);
    expect(r.status).toBe(200);
    expect(satirlar().map((s) => [s.ozet, s.kim])).toEqual([
      [`Yeni davet kodu: ${MUDUR} (Yönetici)`, SAHIP],
      [`Panele davet: ${MUDUR} (Yalnız görür)`, ORTAK],
    ]);
    const { davetOzeti } = await import('../api/_kontrol');
    expect(davet(MUDUR)).toMatchObject({ kod: davetOzeti(r.body.kod), rol: 'yonetici', kim: SAHIP });
  });

  it('kişi o sırada üyeliğini açarsa yeni kod verilmez: 409, satır yok, üyelik durur', async () => {
    await davetEt(MUDUR);
    // Üyelik açıldı (DAVET_BETIGI): kayıt yazıldı, davet silindi
    sonra = { cmd: 'MGET', is: () => (uyeYaz(MUDUR, { rol: 'yonetici' }), store.delete(davetAnahtari(MUDUR))) };
    const r = await davetEt(MUDUR, { rol: 'izleyici' });
    expect([r.status, r.body]).toEqual([409, expect.objectContaining({ code: 'member_exists' })]);
    expect(davet(MUDUR)).toBeNull();
    // Rolsüz eski kayda o sırada rol yazılırsa kayıt silinmez
    uyeYaz('eski@ornek.test', {});
    sonra = { cmd: 'MGET', is: () => uyeYaz('eski@ornek.test', { rol: 'izleyici' }) };
    expect((await davetEt('eski@ornek.test')).status).toBe(409);
    expect(JSON.parse(store.get(uyeAnahtari('eski@ornek.test'))!)).toMatchObject({ rol: 'izleyici' });
    expect(ozetler()).toEqual([`Panele davet: ${MUDUR} (Yönetici)`]);
  });

  it('davet her denemede değişirse 409 "yeniden deneyin": kod verilmez, satır yok', async () => {
    let n = 0;
    araya = () => store.set(davetAnahtari(MUDUR), JSON.stringify({ kod: 'a'.repeat(64), rol: 'izleyici', at: Date.now(), kim: ORTAK, son: ++n }));
    const r = await davetEt(MUDUR);
    expect([r.status, r.body]).toEqual([409, expect.objectContaining({ code: 'cakisti' })]);
    expect(davet(MUDUR)).toMatchObject({ rol: 'izleyici', kim: ORTAK });
    expect(store.has(LISTE)).toBe(false);
  });
});

describe('satırın sözü', () => {
  it('her işlemin satırı İngilizce ekranda çevrilir, Türkçede yazıldığı gibi durur', async () => {
    uyeYaz(ORTAK, {});
    uyeYaz(MUDUR, { rol: 'yonetici', t: 'v1.x', ta: 1 });
    await davetEt('yeni@ornek.test');
    await davetEt('yeni@ornek.test', { rol: 'izleyici' });
    await iste('POST', 'uye-rol', { eposta: MUDUR, rol: 'izleyici' });
    await iste('POST', 'uye-sube', { eposta: MUDUR, subeler: [A] });
    await iste('POST', 'uye-sube', { eposta: ORTAK, rol: 'yonetici', subeler: [A] });
    await iste('POST', 'uye-sube', { eposta: ORTAK, rol: null, subeler: null });
    await iste('POST', 'uye-iki-adim', { eposta: MUDUR });
    await iste('POST', 'uye-sil', { eposta: MUDUR });
    expect(satirlar()).toHaveLength(8);
    for (const { ozet } of satirlar()) {
      expect(islemMetni('tr', ozet)).toBe(ozet);
      const en = islemMetni('en', ozet);
      expect(en, ozet).not.toBe(ozet);
      expect(en, ozet).not.toMatch(/[çğıöşüÇĞİÖŞÜ]|Sahip|davet/);
      expect(en).toContain(/\S+@\S+/.exec(ozet)![0]);
    }
  });
});

describe('okuma yalnız sahibe', () => {
  const oku = (ben: Ben = BEN) => iste<{ gecmis: KontrolGecmisi[] }>('GET', 'uye-gecmis', undefined, ben);

  it('sahip satırları tek komutla alır; yönetici, izleyici ve sınırlı üye 403, oturumsuz 401; yanıtta iz yok', async () => {
    await davetEt(MUDUR);
    log.length = 0;
    const r = await oku();
    expect(r.status).toBe(200);
    expect(r.body.gecmis).toEqual(satirlar());
    expect(log.map((c) => [c.cmd, c.key])).toEqual([['LRANGE', LISTE]]);
    log.length = 0;
    for (const ben of [{ eposta: MUDUR, rol: 'yonetici' }, { eposta: MUDUR, rol: 'izleyici' }, { eposta: MUDUR, rol: 'yonetici', kapsam: [A] }] as Ben[]) {
      const x = await oku(ben);
      expect([x.status, x.body]).toEqual([403, expect.objectContaining({ code: 'not_allowed' })]);
      expect(x.text).not.toContain('@');
    }
    expect((await oku(null)).status).toBe(401);
    expect(log).toEqual([]);
  });

  it('liste yoksa boş; bozuk satır ve bozuk şube alanı ekranı düşürmez', async () => {
    expect((await oku()).body).toEqual({ gecmis: [] });
    const tam = { id: 'k_1', tur: 'uye.islem', ozet: `Panelden kaldırıldı: ${MUDUR}`, kim: SAHIP, at: 5, durum: 'uygulandi', mesaj: null, bitti: null };
    store.set(LISTE, JSON.stringify(['bozuk{', '7', JSON.stringify({ ...tam, ozet: 7 }), JSON.stringify({ ...tam, at: 'dün' }), JSON.stringify({ ...tam, kim: null }), JSON.stringify({ ...tam, tur: 'gun.sonu' }), JSON.stringify({ ...tam, subeler: 'hepsi' }), JSON.stringify({ ...tam, subeler: [A, 7] }), JSON.stringify({ ...tam, subeler: null })]));
    expect((await oku()).body.gecmis).toEqual([tam, tam, { ...tam, subeler: null }]);
  });

  it('kasanın geçmişi ve panelin yoklaması değişmez: üye satırı orada yok, ek komut yok', async () => {
    const kasaSatiri = JSON.stringify({ id: 'k_kasa', tur: 'kasa.panel', ozet: 'Şimdi güncelle', kim: 'Asil yönetim paneli', at: 3, durum: 'uygulandi', mesaj: null, bitti: 3 });
    const kasaListesi = `${REDIS_ONEKI}kontrol:gecmis:default`;
    store.set(kasaListesi, JSON.stringify([kasaSatiri]));
    log.length = 0;
    const once = await iste<KontrolPaneli>('GET', 'durum');
    const komutlar = log.map((c) => `${c.cmd} ${c.key}`);
    await davetEt(MUDUR);
    await iste('POST', 'uye-rol', { eposta: MUDUR, rol: 'izleyici' });
    log.length = 0;
    const sonra = await iste<KontrolPaneli>('GET', 'durum');
    expect(log.map((c) => `${c.cmd} ${c.key}`)).toEqual(komutlar);
    expect(komutlar.some((k) => k.includes('uye-gecmis'))).toBe(false);
    expect(store.get(kasaListesi)).toBe(JSON.stringify([kasaSatiri]));
    expect(sonra.body.gecmis).toEqual(once.body.gecmis);
    for (const ben of [{ eposta: 'izler@ornek.test', rol: 'izleyici' }, BEN] as Ben[]) expect((await iste('GET', 'durum', undefined, ben)).text).not.toContain(MUDUR);
  });

  it('örnek görünümde satırlar örnek üyelerle tutarlı ve Redis’e gidilmez', async () => {
    const uyeler = (await iste<{ uyeler: UzaktanUye[] }>('GET', 'uyeler', undefined, null, { demo: true })).body.uyeler;
    const { gecmis } = (await iste<{ gecmis: KontrolGecmisi[] }>('GET', 'uye-gecmis', undefined, null, { demo: true })).body;
    expect(gecmis.length).toBeGreaterThan(1);
    expect(gecmis.map((g) => g.at)).toEqual(gecmis.map((g) => g.at).sort((a, b) => b - a));
    expect(new Set(gecmis.map((g) => g.id)).size).toBe(gecmis.length);
    for (const g of gecmis) {
      expect(g).toMatchObject({ tur: 'uye.islem', durum: 'uygulandi', mesaj: null });
      expect(uyeler.some((u) => g.ozet.includes(`: ${u.eposta}`))).toBe(true);
      expect(uyeler.some((u) => u.eposta === g.kim)).toBe(true);
    }
    // Bekleyen davetin anı Erişim'deki satırla aynı
    const bekleyen = uyeler.find((u) => u.durum === 'davet')!;
    expect(gecmis.find((g) => g.ozet.startsWith('Panele davet') && g.ozet.includes(bekleyen.eposta))!.at).toBeCloseTo(bekleyen.at!, -4);
    expect(log).toEqual([]);
  });
});

describe('üyeliğin açılması (POST uzaktan/uye)', () => {
  const ENV = ['ASILPOS_CLOUD_SECRET', 'ASILPOS_UYE_EPOSTA', 'ASILPOS_UYE_DAVET', 'KV_REST_API_URL', 'KV_REST_API_TOKEN', 'ASILPOS_UZAKTAN_DEMO', 'ASILPOS_UZAKTAN_PAROLA', 'ASILPOS_UZAKTAN_PAROLA_GEREKLI'];
  const saved: Record<string, string | undefined> = {};
  const PAROLA = 'uydurma-parola-2026';
  beforeAll(() => {
    for (const k of ENV) {
      saved[k] = process.env[k];
      delete process.env[k];
    }
    Object.assign(process.env, { ASILPOS_CLOUD_SECRET: SECRET, ASILPOS_UYE_EPOSTA: `${SAHIP},${ORTAK}`, ASILPOS_UYE_DAVET: DAVET, KV_REST_API_URL: 'https://redis.test', KV_REST_API_TOKEN: 't', ASILPOS_UZAKTAN_DEMO: '0' });
    vi.stubGlobal('fetch', async (_: unknown, init?: RequestInit) => {
      try {
        return Response.json({ result: redisKomutu(JSON.parse(String(init!.body)) as string[]) });
      } catch {
        return Response.json({ error: 'kapalı' }, { status: 500 });
      }
    });
  });
  afterAll(() => {
    vi.unstubAllGlobals();
    for (const k of ENV) saved[k] === undefined ? delete process.env[k] : (process.env[k] = saved[k]);
  });
  const uyelikAc = async (eposta: string, davet: string, parola = PAROLA) => {
    const { POST } = await import('../api/uzaktan');
    const res = await POST(new Request(`https://${VERCEL_ALANI}/api/uzaktan?yol=uzaktan/uye`, { method: 'POST', headers: { 'x-forwarded-for': '10.0.0.7' }, body: JSON.stringify({ eposta, parola, davet }) }));
    return { status: res.status, body: (await res.json()) as { token?: string } };
  };

  it('davet edilen kişi: rolü ve şubeleriyle bir satır, kim kendisi; parola, özet, kod ve oturum yok', async () => {
    const { kod } = (await davetEt(MUDUR, { subeler: [A] })).body;
    expect((await uyelikAc(MUDUR, 'YANL-ISKO-DDUR')).status).toBe(403);
    expect((await uyelikAc(MUDUR, kod, 'kisa')).status).toBe(400);
    expect(satirlar()).toHaveLength(1);
    const r = await uyelikAc(MUDUR, kod);
    expect(r.status).toBe(200);
    expect(satirlar()).toMatchObject([{ ozet: `Üyelik açıldı: ${MUDUR} (Yönetici)`, kim: MUDUR, tur: 'uye.islem', durum: 'uygulandi', bitti: null, subeler: [A] }, { kim: SAHIP }]);
    const kayit = JSON.parse(store.get(uyeAnahtari(MUDUR))!) as { h: string };
    for (const gizli of [PAROLA, kayit.h, kod, r.body.token!]) expect(store.get(LISTE)).not.toContain(gizli);
    // Kod bir kez geçer: ikinci deneme satır yazmaz
    expect((await uyelikAc(MUDUR, kod)).status).toBe(403);
    expect(satirlar()).toHaveLength(2);
  }, 60_000);

  it('ortamdaki sahip: sahip rolüyle; açılmış üyelik yeniden istenince satır yok', async () => {
    expect((await uyelikAc(ORTAK, DAVET)).status).toBe(200);
    expect((await uyelikAc(ORTAK, DAVET)).status).toBe(409);
    expect(satirlar()).toMatchObject([{ ozet: `Üyelik açıldı: ${ORTAK} (Sahip)`, kim: ORTAK }]);
    expect(satirlar()[0]).not.toHaveProperty('subeler');
  }, 60_000);

  it('üyelik açıldıktan sonra deneme sayacı silinemezse satır yine yazılmıştır; yeniden deneme ikinciyi yazmaz', async () => {
    const { kod } = (await davetEt(MUDUR)).body;
    dusen = { cmd: 'DEL', key: `${REDIS_ONEKI}giris:10.0.0.7` };
    expect((await uyelikAc(MUDUR, kod)).status).toBe(503);
    dusen = null;
    expect((await uyelikAc(MUDUR, kod)).status).toBe(403);
    expect(ozetler()).toEqual([`Üyelik açıldı: ${MUDUR} (Yönetici)`, `Panele davet: ${MUDUR} (Yönetici)`]);
  }, 60_000);

  it('satır yazılamazsa üyelik yine açılır ve oturum verilir', async () => {
    const uyari = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    dusen = { key: LISTE };
    const r = await uyelikAc(ORTAK, DAVET);
    expect([r.status, typeof r.body.token]).toEqual([200, 'string']);
    expect(JSON.stringify(uyari.mock.calls)).not.toContain('@');
    uyari.mockRestore();
  }, 60_000);
});
