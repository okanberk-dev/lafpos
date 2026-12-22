import { describe, expect, it } from 'vitest';
import { kontrol, type KontrolDeps } from '../api/_kontrol';
import { AYAR_FARKI_ALANLARI, ayarDegeriMetni, ayarFarki, ayarOzeti, ayarOzetiTemiz } from '../shared/ayar-farki';
import { REDIS_ONEKI } from '../shared/eski-adlar';
import { ALL_PERMISSIONS, ROLE_DEFAULTS } from '../shared/permissions';

/**
 * Şubelerin ayar farkı (TUT-1 PR-5): kasanın Uzaktan özetine koyduğu ayar özeti ve AsilPOS Uzaktan "Tümü"nün salt
 * okunur fark listesi. Sır, anahtar ve PIN listeye girmez; şubeye özgü ayarın farkı "kasıtlı" yazılır.
 */
describe('ayar özeti (kasa)', () => {
  it('okunur metin: açık/kapalı, TL, liste, nesne, satır sonu; yalnız listedeki alanlar', () => {
    expect(ayarDegeriMetni('keepAwake', true)).toBe('açık');
    expect(ayarDegeriMetni('quickCash', [10000, 20050])).toBe('100 ₺, 200,5 ₺');
    expect(ayarDegeriMetni('alertCashDiffKurus', 5000)).toBe('50 ₺');
    expect(ayarDegeriMetni('sizeLabels', { M: 'Orta', L: 'Büyük' })).toBe('L: Büyük, M: Orta');
    expect(ayarDegeriMetni('receiptFooter', 'Teşekkürler\nlaffogato.net')).toBe('Teşekkürler / laffogato.net');
    expect(ayarDegeriMetni('closingTime', null)).toBe('yok');
    expect(ayarDegeriMetni('okcProvider', 'tokenkablo')).toBe('Token kablolu (Beko)');
    const ozet = ayarOzeti({ businessName: "L'Affogato", keepAwake: true, lafmaliyetToken: 'gizli', pinHash: 'x', cloudSecret: 'y' });
    expect(ozet).toEqual({ businessName: "L'Affogato", keepAwake: 'açık' });
  });

  it('listede sır, anahtar ya da PIN adında alan yok', () => {
    for (const a of AYAR_FARKI_ALANLARI) expect(a.key).not.toMatch(/secret|token|pin|key|anahtar|sifre|parola|password/i);
  });

  it('bulut yalnız listedeki anahtarları ve sınırlı metni saklar', () => {
    expect(ayarOzetiTemiz(null)).toBeUndefined();
    expect(ayarOzetiTemiz([])).toBeUndefined();
    expect(ayarOzetiTemiz({ businessName: 'A\u0007B', lafmaliyetToken: 'gizli', keepAwake: 1, serviceRate: 'x'.repeat(900) })).toEqual({ businessName: 'A B', serviceRate: 'x'.repeat(300) });
  });
});

describe('fark listesi (saf)', () => {
  const roller = (ek: string[] = []) => [{ rol: 'kasiyer' as const, izinler: [...ROLE_DEFAULTS.kasiyer, ...ek].filter((p, i, a) => a.indexOf(p) === i) as never }];

  it('yalnız farklı alanlar; önce ortak olmalı, sonra kasıtlı; aynı değer fark değil', () => {
    const f = ayarFarki([
      { id: 'a', ad: 'Marina', at: 1, ayarlar: { businessName: "L'Affogato", businessAddress: 'Marina', banknoteCount: 'açık', keepAwake: 'açık' }, roller: roller() },
      { id: 'b', ad: 'Tuzla', at: 2, ayarlar: { businessName: "L'Affogato", businessAddress: 'Köşk', banknoteCount: 'kapalı', keepAwake: 'açık' }, roller: roller() },
    ]);
    expect(f.subeler.map((s) => s.ad)).toEqual(['Marina', 'Tuzla']);
    expect(f.farklar.map((x) => x.key)).toEqual(['banknoteCount', 'businessAddress']);
    expect(f.farklar[0]).toMatchObject({ etiket: 'Banknot banknot sayım', kasitli: null, degerler: { a: 'açık', b: 'kapalı' } });
    expect(f.farklar[1]).toMatchObject({ etiket: 'Adres', kasitli: 'şubenin adresi' });
  });

  it('alanı göndermeyen kasa (önceki sürüm ya da varsayılanda) yeni ayarda varsayılan sayılır: fark yok; değişmişse gerçek değerler', () => {
    const eski = { keepAwake: 'açık' };
    // 0.86.0'daki Marina ile güncellenmiş, ayarı değişmemiş Tuzla
    const tuzla = ayarOzeti({ keepAwake: true, receiptVat: true, receiptRightMargin: 0 });
    expect(tuzla).toEqual(eski);
    const fark = (a: Record<string, string>, b: Record<string, string>) =>
      ayarFarki([{ id: 'a', ad: 'Marina', at: 1, ayarlar: a }, { id: 'b', ad: 'Tuzla', at: 1, ayarlar: b }]).farklar.map((x) => [x.key, x.kasitli, x.degerler]);
    expect(fark(eski, tuzla)).toEqual([]);
    // Alanı varsayılanıyla da gönderen kasa fark sayılmaz
    expect(fark(eski, { ...eski, receiptVat: 'açık', receiptRightMargin: '0' })).toEqual([]);
    const degismis = ayarOzeti({ keepAwake: true, receiptVat: false, receiptRightMargin: 4 });
    expect(degismis).toEqual({ keepAwake: 'açık', receiptVat: 'kapalı', receiptRightMargin: '4' });
    expect(fark(eski, degismis)).toEqual([
      ['receiptVat', null, { a: 'açık', b: 'kapalı' }],
      ['receiptRightMargin', 'şubenin fiş yazıcısı', { a: '0', b: '4' }],
    ]);
    // Varsayılanı yazılmamış alanda bugünkü gibi
    expect(fark({}, eski)).toEqual([['keepAwake', null, { a: 'bilinmiyor', b: 'açık' }]]);
  });

  it('yetkiler rol rol: her şubede yalnız ötekinde olmayan yetkiler yazar', () => {
    const fazla = ALL_PERMISSIONS.find((p) => !ROLE_DEFAULTS.kasiyer.includes(p))!;
    const f = ayarFarki([
      { id: 'a', ad: 'Marina', at: 1, ayarlar: {}, roller: roller([fazla]) },
      { id: 'b', ad: 'Tuzla', at: 1, ayarlar: {}, roller: roller() },
    ]);
    expect(f.farklar).toHaveLength(1);
    expect(f.farklar[0]!.key).toBe('rol:kasiyer');
    expect(f.farklar[0]!.degerler.a).toMatch(/^yalnız burada: /);
    expect(f.farklar[0]!.degerler.b).toBe('öteki şubede fazlası var');
  });

  it('özeti gelmeyen ya da eski kasa eksik sayılır; tek şubede fark yok', () => {
    const f = ayarFarki([
      { id: 'a', ad: 'Marina', at: 1, ayarlar: { keepAwake: 'açık' } },
      { id: 'b', ad: 'Tuzla', at: 1 },
      { id: 'c', ad: 'Üçüncü', at: null },
    ]);
    expect(f.subeler).toHaveLength(1);
    expect(f.farklar).toEqual([]);
    expect(f.eksik.map((e) => e.neden)).toEqual(['kasa sürümü ayar özetini göndermiyor (güncellenince gelir)', 'kasadan özet gelmedi']);
  });

  it('karşılaştırma dışı tutulan şube (başka para birimi) fark doğurmaz; nedeniyle eksikte, özeti gelmese de', () => {
    const kafeler = [
      { id: 'a', ad: 'Marina', at: 1, ayarlar: { quickCash: '50, 100', keepAwake: 'açık' } },
      { id: 'b', ad: 'Tuzla', at: 1, ayarlar: { quickCash: '50, 100', keepAwake: 'açık' } },
    ];
    const neden = 'başka para biriminde, karşılaştırılmaz';
    for (const nairobi of [{ id: 'c', ad: 'Nairobi', at: 1, ayarlar: { quickCash: '1000', keepAwake: 'kapalı' }, disarida: neden }, { id: 'c', ad: 'Nairobi', at: null, disarida: neden }]) {
      const f = ayarFarki([nairobi, ...kafeler]);
      expect(f).toEqual({ ...ayarFarki(kafeler), eksik: [{ id: 'c', ad: 'Nairobi', neden }] });
      expect(f.farklar).toEqual([]);
    }
  });
});

describe('Uzaktan ucu: kontrol/ayar-farki', () => {
  const A = 'a'.repeat(24);
  const B = 'b'.repeat(24);
  const durum = (ayarlar: Record<string, unknown>) =>
    JSON.stringify({ v: 1, at: 5, acik: true, turler: [], anahtar: '', personel: [], roller: [{ rol: 'kasiyer', izinler: ROLE_DEFAULTS.kasiyer, ozel: false, kisi: 1 }], servisModu: 'masa', ayarlar });
  function deps(over: Partial<KontrolDeps> = {}): KontrolDeps {
    const store = new Map([
      [`${REDIS_ONEKI}kontrol:durum:${A}`, durum({ banknoteCount: 'açık' })],
      [`${REDIS_ONEKI}kontrol:durum:${B}`, durum({ banknoteCount: 'kapalı', lafmaliyetToken: 'gizli' })],
    ]);
    return {
      redis: (async (...cmd: (string | number)[]) => (cmd[0] === 'MGET' ? cmd.slice(1).map((k) => store.get(String(k)) ?? null) : null)) as KontrolDeps['redis'],
      oturum: async () => ({ eposta: 'yonetici@ornek.test', rol: 'yonetici' }),
      demo: false,
      dukkan: async () => A,
      dukkanlar: async () => [A, B],
      dukkanAdlari: async () => new Map([[A, 'Marina'], [B, 'Tuzla']]),
      secret: 's'.repeat(40),
      sahipler: [],
      ...over,
    };
  }
  const iste = (d: KontrolDeps) => kontrol(new Request('https://bulut.test/api/uzaktan?yol=kontrol/ayar-farki'), new URL('https://bulut.test'), 'kontrol/ayar-farki', d);

  it('üye görür; farklar adlarla, sır yok', async () => {
    const res = await iste(deps());
    expect(res.status).toBe(200);
    const body = (await res.json()) as ReturnType<typeof ayarFarki>;
    expect(body.subeler.map((s) => s.ad)).toEqual(['Marina', 'Tuzla']);
    expect(body.farklar).toEqual([{ key: 'banknoteCount', etiket: 'Banknot banknot sayım', kasitli: null, degerler: { [A]: 'açık', [B]: 'kapalı' } }]);
    expect(JSON.stringify(body)).not.toContain('gizli');
  });

  it('başka para birimiyle çalışan dükkân karşılaştırılmaz; ek Redis komutu yok (tek MGET)', async () => {
    const komutlar: unknown[] = [];
    const d = deps({ baskaParali: async () => new Set([B]) });
    const redis = d.redis;
    const body = (await (await iste({ ...d, redis: (async (...cmd: (string | number)[]) => (komutlar.push(cmd[0]), redis(...cmd))) as KontrolDeps['redis'] })).json()) as ReturnType<typeof ayarFarki>;
    expect([body.subeler.map((x) => x.ad), body.farklar, body.eksik]).toEqual([['Marina'], [], [{ id: B, ad: 'Tuzla', neden: 'başka para biriminde, karşılaştırılmaz' }]]);
    expect(komutlar).toEqual(['MGET']);
  });

  it('oturumsuz 401; örnek görünümde boş liste', async () => {
    expect((await iste(deps({ oturum: async () => null }))).status).toBe(401);
    const demo = await iste(deps({ demo: true }));
    expect(await demo.json()).toEqual({ subeler: [], eksik: [], farklar: [] });
  });
});
