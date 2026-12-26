import { eq, like, sql } from 'drizzle-orm';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { cevir } from '@shared/dil';
import { fisDili } from '@shared/profil';
import type { OrderDTO } from '@shared/types';
import { MAGAZA_PROFILI } from '../scripts/olcum/katalog';
import { ApiError, post } from '../src/lib/api';
import { YINELEME_MS, yanitGelenedek } from '../src/pages/order/perakende/yineleme';
import { type Harness, PINS, startApp } from './harness';

/**
 * Satırın adedinde ve iptalinde yineleme anahtarı (KS05; server/services/satir-istegi.ts). Mağazanın satış ekranı her okutma
 * ve azaltma için istek kimliği (`istek`) gönderir; yanıtı yolda kaybolan istek aynı kimlikle yinelenince sunucu yazmaz,
 * satışın güncel hâlini döner. Kimliksiz (eski) istemci bugünkü gibi: her istek yazar. Aynı kimlik başka kişiden, başka
 * satırdan, başka işlemden ya da başka gövdeyle gelirse 409 `istek_kullanildi`, hiçbir şey yazılmaz. Reddedilen (onay
 * isteyen) ilk deneme kimliği harcamaz: PIN'le yinelenen istek aynı kimlikle yazar.
 */

let h: Harness;
let client: typeof import('../server/db/client');
beforeAll(async () => {
  h = await startApp();
  client = await import('../server/db/client');
});
afterAll(() => h.cleanup());

type Hata = { code: string; error: string };
/** Bütün tabloların dökümü: yinelenen ya da reddedilen istek hiçbir satır yazmaz ve değiştirmez */
const dokum = () => {
  const adlar = client.db.all<{ name: string }>(sql.raw("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name"));
  // Oturumun son görülme anı her istekte yenilenir
  return JSON.stringify(adlar.filter((a) => a.name !== 'sessions').map((a) => [a.name, client.db.all(sql.raw(`SELECT * FROM "${a.name}" ORDER BY rowid`))]));
};
const satirlar = (o: OrderDTO) => o.items.filter((i) => !i.voided).map((i) => `${i.qty}× ${i.name}`);
const iptaller = (orderId: string) => client.db.select().from(client.schema.auditLog).all().filter((a) => a.action === 'item.void' && a.orderId === orderId);
const anahtarlar = () => client.db.select({ key: client.schema.syncState.key }).from(client.schema.syncState).all().map((r) => r.key);

describe('kafe kasasında (profil varsayılan)', () => {
  it('adet ucu kimlikle de 403 profil_kapali, hiçbir şey yazılmaz; iptal kimliksiz bugünkü gibi', async () => {
    await h.ok('kasa', 'POST', '/cash/day/open', { openingCash: 0 });
    const latte = h.boot.products.find((p) => p.name.includes('Latte'))!;
    const o = await h.ok<OrderDTO>('kasa', 'POST', '/orders', { type: 'tezgah' });
    const d = await h.ok<OrderDTO>('kasa', 'POST', `/orders/${o.id}/items`, { items: [{ productId: latte.id, size: 'M', qty: 3 }] });
    const satir = d.items[0]!;
    const once = dokum();
    const r = await h.call<Hata>('kasa', 'POST', `/orders/${o.id}/items/${satir.id}/adet`, { ekle: 1, istek: 'kafe-0001-aaaa' });
    expect([r.status, r.json.code]).toEqual([403, 'profil_kapali']);
    expect(dokum()).toBe(once);
    // Kafe ekranı kimlik göndermez: iki iptal iki kez yazar (bugünkü gibi), kayıt tutulmaz
    const anahtarOnce = anahtarlar();
    await h.ok('kasa', 'POST', `/orders/${o.id}/items/${satir.id}/void`, { qty: 1, reason: 'Yanlış' });
    const v = await h.ok<OrderDTO>('kasa', 'POST', `/orders/${o.id}/items/${satir.id}/void`, { qty: 1, reason: 'Yanlış' });
    expect(v.items.find((i) => i.id === satir.id)?.qty).toBe(1);
    expect(iptaller(o.id)).toHaveLength(2);
    expect(anahtarlar()).toEqual(anahtarOnce);
    await h.ok('mudur', 'POST', `/orders/${o.id}/cancel`, { reason: 'Deneme' });
    await h.ok('mudur', 'POST', '/cash/day/close', { countedCash: 0 });
    // Profil gün kapalıyken değişir; mağaza aynı gün yeniden açılabilsin diye kafenin günü geçmişe alınır
    client.db.update(client.schema.businessDays).set({ date: '2026-01-05' }).run();
  });
});

describe('mağaza kasasında', () => {
  let yastik = '';
  beforeAll(async () => {
    const { profilHaber } = await import('../server/sync/panel-profil');
    expect(['uygulandi', 'ayni']).toContain(profilHaber(MAGAZA_PROFILI));
    for (const [who, pin] of Object.entries(PINS)) await h.login(who, pin).catch(() => undefined);
    const kat = (await h.ok<{ categories: { id: string; extSource: string | null }[] }>('patron', 'GET', '/admin/menu')).categories.find((c) => !c.extSource)!.id;
    yastik = (await h.ok<{ id: string }>('patron', 'POST', '/admin/products', { categoryId: kat, kdvRate: 16, name: 'Cotton Pillow', price: 189_000, barcode: '6001234500012' })).id;
    await h.ok('kasa', 'POST', '/cash/day/open', { openingCash: 0 });
  });

  /** Yeni satış, `n` adetlik tek yastık satırıyla */
  const satis = async (n: number) => {
    const o = await h.ok<OrderDTO>('kasa', 'POST', '/orders', { type: 'tezgah' });
    const d = await h.ok<OrderDTO>('kasa', 'POST', `/orders/${o.id}/items`, { items: [{ productId: yastik, qty: n }] });
    return { id: o.id, satir: d.items[0]!.id };
  };
  const adet = (s: { id: string; satir: string }, govde: Record<string, unknown>, kim = 'kasa') => h.call<OrderDTO & Hata>(kim, 'POST', `/orders/${s.id}/items/${s.satir}/adet`, govde);
  const iptal = (s: { id: string; satir: string }, govde: Record<string, unknown>, kim = 'kasa') => h.call<OrderDTO & Hata>(kim, 'POST', `/orders/${s.id}/items/${s.satir}/void`, govde);

  it('yanıtı kaybolan +1 aynı kimlikle yinelenince adet bir kez artar; yanıt satışın güncel hâli, hiçbir şey yazılmaz', async () => {
    const s = await satis(1);
    const ilk = await adet(s, { ekle: 1, istek: 'okut-0001-aaaa' });
    expect([ilk.status, satirlar(ilk.json)]).toEqual([200, ['2× Cotton Pillow']]);
    const once = dokum();
    const yine = await adet(s, { ekle: 1, istek: 'okut-0001-aaaa' });
    expect(yine.status).toBe(200);
    expect(yine.json).toEqual(ilk.json);
    expect(dokum()).toBe(once);
    // Yeni kimlik yeni okutmadır
    expect(satirlar((await adet(s, { ekle: 1, istek: 'okut-0002-bbbb' })).json)).toEqual(['3× Cotton Pillow']);
  });

  it('kimliksiz eski istemci bugünkü gibi: her istek yazar, kayıt tutulmaz', async () => {
    const s = await satis(1);
    const anahtarOnce = anahtarlar();
    await adet(s, { ekle: 1 });
    const r = await adet(s, { ekle: 1 });
    expect([r.status, satirlar(r.json)]).toEqual([200, ['3× Cotton Pillow']]);
    const v = await iptal(s, { qty: 1, reason: 'Yanlış okutma' });
    expect(satirlar(v.json)).toEqual(['2× Cotton Pillow']);
    expect(satirlar((await iptal(s, { qty: 1, reason: 'Yanlış okutma' })).json)).toEqual(['1× Cotton Pillow']);
    expect(anahtarlar()).toEqual(anahtarOnce);
  });

  it('yanıtı kaybolan azaltma (iptal) aynı kimlikle yinelenince bir kez iptal edilir, tek denetim kaydı', async () => {
    const s = await satis(3);
    const ilk = await iptal(s, { qty: 1, reason: 'Yanlış okutma', istek: 'azalt-0001-aaaa' });
    expect([ilk.status, satirlar(ilk.json)]).toEqual([200, ['2× Cotton Pillow']]);
    const once = dokum();
    const yine = await iptal(s, { qty: 1, reason: 'Yanlış okutma', istek: 'azalt-0001-aaaa' });
    expect(yine.status).toBe(200);
    expect(yine.json).toEqual(ilk.json);
    expect(dokum()).toBe(once);
    expect(iptaller(s.id)).toHaveLength(1);
  });

  it('onay isteyen ilk deneme kimliği harcamaz: PIN’le aynı kimlik yazar, yinelemesi yazmaz', async () => {
    const s = await satis(3);
    // Yanlış okutma süresi (2 dakika) geçmiş satır: kasiyerin azaltması yetkili onayı ister
    client.db.update(client.schema.orderItems).set({ sentAt: Date.now() - 3 * 60_000 }).where(eq(client.schema.orderItems.id, s.satir)).run();
    const once = dokum();
    const onaysiz = await iptal(s, { qty: 1, reason: 'Yanlış okutma', istek: 'azalt-0002-bbbb' });
    expect([onaysiz.status, onaysiz.json.code]).toEqual([403, 'approval_required']);
    expect(dokum()).toBe(once);
    const onayli = await iptal(s, { qty: 1, reason: 'Yanlış okutma', istek: 'azalt-0002-bbbb', approverPin: PINS.mudur });
    expect([onayli.status, satirlar(onayli.json)]).toEqual([200, ['2× Cotton Pillow']]);
    const sonra = dokum();
    const yine = await iptal(s, { qty: 1, reason: 'Yanlış okutma', istek: 'azalt-0002-bbbb', approverPin: PINS.mudur });
    expect([yine.status, satirlar(yine.json)]).toEqual([200, ['2× Cotton Pillow']]);
    expect(dokum()).toBe(sonra);
    expect(iptaller(s.id).map((a) => a.approverId != null)).toEqual([true]);
  });

  it('başarısız ilk deneme kimliği harcamaz: birleşmeyen satıra adet 409, aynı kimlik sonra yazar', async () => {
    const s = await satis(1);
    await h.ok('kasa', 'POST', `/orders/${s.id}/items/${s.satir}/discount`, { type: 'percent', value: 5, reason: 'Sadakat' });
    const r = await adet(s, { ekle: 1, istek: 'okut-0003-cccc' });
    expect([r.status, r.json.code]).toEqual([409, 'line_not_mergeable']);
    expect(anahtarlar()).not.toContain('satir-istek:okut-0003-cccc');
    const t = await satis(1);
    expect(satirlar((await adet(t, { ekle: 1, istek: 'okut-0003-cccc' })).json)).toEqual(['2× Cotton Pillow']);
  });

  it('aynı kimlik başka kişiden, başka satırdan, başka işlemden ya da başka gövdeyle: 409 istek_kullanildi, hiçbir şey yazılmaz', async () => {
    const s = await satis(4);
    const b = await satis(4);
    await adet(s, { ekle: 1, istek: 'okut-0004-dddd' });
    await iptal(s, { qty: 1, reason: 'Yanlış okutma', istek: 'azalt-0004-dddd' });
    const once = dokum();
    for (const [ad, r] of [
      ['başka kişi', () => adet(s, { ekle: 1, istek: 'okut-0004-dddd' }, 'mudur')],
      ['başka adet', () => adet(s, { ekle: 2, istek: 'okut-0004-dddd' })],
      ['başka satış', () => adet(b, { ekle: 1, istek: 'okut-0004-dddd' })],
      ['adetin kimliği iptalde', () => iptal(s, { qty: 1, reason: 'Yanlış okutma', istek: 'okut-0004-dddd' })],
      ['iptalin kimliği adette', () => adet(s, { ekle: 1, istek: 'azalt-0004-dddd' })],
      ['başka iptal adedi', () => iptal(s, { qty: 2, reason: 'Yanlış okutma', istek: 'azalt-0004-dddd' })],
      ['başka neden', () => iptal(s, { qty: 1, reason: 'Müşteri vazgeçti', istek: 'azalt-0004-dddd' })],
      ['iptal başka kişiden', () => iptal(s, { qty: 1, reason: 'Yanlış okutma', istek: 'azalt-0004-dddd' }, 'mudur')],
    ] as const) {
      const x = await r();
      expect([x.status, x.json.code], ad).toEqual([409, 'istek_kullanildi']);
    }
    expect(dokum()).toBe(once);
  });

  it('gövdesi yolda kesilen yanıt (fetch 200, gövde okunurken bağlantı kopar) aynı kimlikle yinelenir; adet bir kez artar', async () => {
    const s = await satis(1);
    const govdeler: string[] = [];
    const asil = globalThis.fetch;
    // Ekranın isteği gerçek sunucuya gider; ilk yanıtın gövdesi okunurken akış kopar (tarayıcıda TypeError)
    globalThis.fetch = (async (url: string, init: RequestInit) => {
      govdeler.push(String(init.body));
      const r = await h.call('kasa', 'POST', url.replace(/^\/api/, ''), JSON.parse(String(init.body)));
      if (govdeler.length > 1) return new Response(JSON.stringify(r.json), { status: r.status, headers: { 'content-type': 'application/json' } });
      return new Response(new ReadableStream({ start: (c) => c.error(new TypeError('network error')) }), { status: 200 });
    }) as typeof fetch;
    try {
      const istek = 'okut-0006-ffff';
      const o = await yanitGelenedek(() => post<OrderDTO>(`/orders/${s.id}/items/${s.satir}/adet`, { ekle: 1, istek }), { bekle: async () => undefined });
      expect(govdeler).toHaveLength(2);
      expect(govdeler[1]).toBe(govdeler[0]);
      expect(satirlar(o)).toEqual(['2× Cotton Pillow']);
    } finally {
      globalThis.fetch = asil;
    }
    expect(satirlar(await h.ok<OrderDTO>('kasa', 'GET', `/orders/${s.id}`))).toEqual(['2× Cotton Pillow']);
  });

  it('biçimi bozuk kimlik reddedilir (422); kayıtlar bir günden eskiyse silinir', async () => {
    const s = await satis(1);
    for (const istek of ['kısa', 'a b c d e f g h', 'x'.repeat(65), 'ğğğğğğğğ']) {
      expect((await adet(s, { ekle: 1, istek })).status, istek).toBe(422);
      expect((await iptal(s, { qty: 1, reason: 'Yanlış okutma', istek })).status, istek).toBe(422);
    }
    client.db.update(client.schema.syncState).set({ updatedAt: Date.now() - 25 * 3600_000 }).where(like(client.schema.syncState.key, 'satir-istek:%')).run();
    await adet(s, { ekle: 1, istek: 'okut-0005-eeee' });
    expect(anahtarlar().filter((k) => k.startsWith('satir-istek:'))).toEqual(['satir-istek:okut-0005-eeee']);
  });
});

describe('satış ekranı (src/pages/order/perakende)', () => {
  const src = (p: string) => readFileSync(join(__dirname, '..', p), 'utf8');
  const ekran = src('src/pages/order/perakende/PerakendeSatis.tsx');
  const kopma = () => new ApiError(0, 'Sunucuya ulaşılamadı', 'network', {});

  it('yanıt alınamayan istek yanıt gelene dek aynı işlevle yinelenir; sunucunun yanıtı (hata da) yinelemeyi bitirir', async () => {
    const beklemeler: number[] = [];
    let koptu = 0;
    let n = 0;
    const sonuc = await yanitGelenedek(
      async () => {
        if (++n < 6) throw kopma();
        return 'tamam';
      },
      { bekle: async (ms) => void beklemeler.push(ms), koptu: () => koptu++ },
    );
    expect([sonuc, n, koptu, beklemeler]).toEqual(['tamam', 6, 1, [...YINELEME_MS, 5000]]);
    // Gövdesi yolda kesilen yanıt (ApiError olmayan hata) da yinelenir
    n = 0;
    expect(
      await yanitGelenedek(
        async () => {
          if (++n === 1) throw new TypeError('network error');
          return 'tamam';
        },
        { bekle: async () => undefined },
      ),
    ).toBe('tamam');
    expect(n).toBe(2);
    // Sunucunun hatası yinelenmez
    n = 0;
    const hata = new ApiError(409, 'x', 'line_not_mergeable', {});
    await expect(
      yanitGelenedek(
        async () => {
          n++;
          throw hata;
        },
        { bekle: async () => undefined },
      ),
    ).rejects.toBe(hata);
    expect(n).toBe(1);
    // Ekran kapanınca yineleme durur, bağlantı hatası atılır
    n = 0;
    let acik = true;
    await expect(
      yanitGelenedek(
        async () => {
          if (++n === 2) acik = false;
          throw kopma();
        },
        { surer: () => acik, bekle: async () => undefined },
      ),
    ).rejects.toMatchObject({ status: 0 });
    expect(n).toBe(2);
  });

  it('okutma, adet ve azaltma istek kimliği taşır; kimlik onayla yinelenen istekte de aynı (işlevin dışında üretilir)', () => {
    // Satırın adedi (okutma ve yazılan adet) ve azaltma: kimlik `kimlikli`nin dışında, yeni okutma yeni kimlik
    expect(ekran.match(/const istek = newRequestId\(\);\s*(?:const res = await |void adetIstegi\(act\(\(\) => )kimlikli\(\(\) => post<OrderDTO>\(`\/orders\/\$\{[^}]+\}\/items\/\$\{[^}]+\}\/adet`, \{ ekle, istek \}\)\)/g)).toHaveLength(2);
    expect(ekran).toMatch(/const istek = newRequestId\(\);\s*void adetIstegi\(act\(\(pin\) => kimlikli\(\(\) => post<OrderDTO>\(`\/orders\/\$\{order\.id\}\/items\/\$\{it\.id\}\/void`, \{ qty, reason: cevir\(fisDili\(boot\.profil\), 'perakende\.azaltNedeni'\), istek, approverPin: pin \}\)\)\)\);/);
    // Kayda geçen neden şubenin dilinde, ekranın dilinde değil: profilsiz (Türkiye) kasada eski metin harfi harfine
    expect(cevir(fisDili(null), 'perakende.azaltNedeni')).toBe('Adet azaltıldı');
    expect(cevir(fisDili(MAGAZA_PROFILI), 'perakende.azaltNedeni')).toBe('Quantity reduced');
    // Yeni satır: gönderim kimliği de işlevin dışında
    expect(ekran).toMatch(/const gonderim = newBatchId\(\);\s*const yaz = \([^)]*\) => \{\s*hata = undefined;\s*const items = \[\{ productId: urunId, qty: ekle, \.\.\.\(fiyat \? \{ priceOverride: fiyat \} : \{\}\) \}\];\s*return act\(\(pin\) => kimlikli\(\(\) => post<OrderDTO>\(`\/orders\/\$\{o\.id\}\/items`, \{ items, clientBatchId: gonderim,/);
    // Kimliksiz adet ya da iptal isteği kalmadı
    expect(ekran.match(/\/(adet|void)`, \{[^}]*\}/g)?.map((x) => /\bistek\b/.test(x))).toEqual([true, true, true]);
    expect(ekran).not.toMatch(/clientBatchId: newBatchId\(\)/);
    const pencere = src('src/pages/order/perakende/SatirPenceresi.tsx');
    expect(pencere).toMatch(/const istek = newRequestId\(\);/);
    expect(pencere).toContain("act((pin) => kimlikli(() => post(`${yol}/void`, { qty: adet, reason: neden.trim(), istek, approverPin: pin })), t('perakende.silindi'))");
  });

  it('eklenmeyen ürün sesle ve adıyla söylenir: barkod araması, adet, yeni satır, kuyrukta düşenler', () => {
    expect(ekran).toMatch(/const eklenmediAd = \(ad: string, neden\?: string\) => \{\s*uyar\(\);\s*toast\.err\(t\('perakende\.eklenmediAd', \{ ad \}\)/);
    const isle = ekran.slice(ekran.indexOf('const isle = async'), ekran.indexOf('const isleRef = useRef'));
    expect(isle).not.toContain('toast.err(');
    expect(isle.match(/eklenmediAd\(/g)).toHaveLength(6);
    expect(isle).toMatch(/if \(!o \|\| o\.status !== 'acik'\) \{\s*\/\/[^\n]*\n\s*eklenmediAd\(ad, t\('perakende\.acikDegil'\)\);\s*return;/);
    // Düşen okutma başına tek kart ve tek ses: neden ürünün adıyla aynı kartta, ayrı uyarı yok
    const eklerken = isle.slice(isle.indexOf('const o = guncel();'));
    expect(eklerken).not.toMatch(/uyar\(\)|toast\.(warn|err)\(/);
    expect(eklerken).toMatch(/\(e\) => void \(hata = e\), onayEki\);/);
    expect(eklerken).toMatch(/if \(!res\) \{\s*eklenmediAd\(ad, hata \? errorMessage\(hata\) : undefined\);/);
    expect(src('src/pages/order/useOrder.ts')).toContain('if (bildir) bildir(e);\n        else toast.err(errorMessage(e));');
    expect([cevir('tr', 'perakende.acikDegil'), cevir('en', 'perakende.acikDegil')]).toEqual(['Satış açık değil', 'The sale isn’t open']);
    expect(cevir('en', 'perakende.eklenmediAd', { ad: 'Towel' })).toBe('Not added: Towel. Scan it again');
    expect(cevir('tr', 'perakende.eklenmediAd', { ad: 'Havlu' })).toBe('Eklenmedi: Havlu. Yeniden okutun');
  });

  it('kuyrukta ya da yolda istek varken sıfır kapanış kapalı; basılan Ödeme istek bitince açılır, istek olmazsa düşer', () => {
    expect(ekran).toContain('const istekYolda = bekleyen > 0 || yolda > 0;');
    expect(ekran).toContain('<Button size="lg" variant="ink" block loading={odemeBekliyor && istekYolda} disabled={REMOTE || !odemeAlir || kalan <= 0} onClick={odemeyeGec}>');
    // Pencere yalnız istekler bitince; başka pencere açıksa ya da satış kilitlendiyse açılmaz; en çok 5 sn beklenir
    // İstekler bitince, o anki satışın satırlarına bakılır: fiyatsız satır yoksa pencere açılır, varsa söylenir ve açılmaz (0.122.0)
    expect(ekran).toMatch(/if \(!odemeBekliyor \|\| istekYolda\) return;\s*setOdemeBekliyor\(false\);\s*if \(!odemeAcilir\) return;\s*(?:\/\/[^\n]*\s*)?const fiyatsiz = order && fiyatsizSatir\(order\);\s*if \(fiyatsiz\) \{[^}]*\{[^}]*\}[^}]*return;\s*\}\s*setPencere\('odeme'\);/);
    expect(ekran).toContain('}, [odemeBekliyor, istekYolda, odemeAcilir, taslak, order, t]);');
    // Pencereyi başka yerden yalnız alınmış ödemeleri gösteren menü satırı açar
    expect(ekran.match(/setPencere\('odeme'\)/g)).toHaveLength(2);
    expect(ekran).toMatch(/\{ key: 'odemeler', [^\n]*run: \(\) => setPencere\('odeme'\), show: odemeGirisi \}/);
    expect(ekran).toContain('const odemeAcilir = !!order && acik && !kilitli && order.total > order.paid && !satir && pencere === null;');
    expect(ekran).toContain('const ODEME_BEKLER_MS = 5000;');
    expect(ekran).toMatch(/if \(!\(await istek\)\) odemeVazgec\(\);/);
    // Yazılmakta olan adet okutmadan ve ödemeden önce uygulanır
    expect(ekran).toMatch(/adetTaslagi\.current\?\.\(\);\s*sira\(\{ kod \}\);/);
    expect(ekran).toMatch(/const odemeyeGec = \(\) => \{\s*adetTaslagi\.current\?\.\(\);\s*setOdemeBekliyor\(true\);/);
    expect(ekran).toMatch(/<Button size="lg" variant="ink" block loading=\{mesgul\} disabled=\{istekYolda\} onClick=\{sifirKapat\}>/);
    expect(ekran).toMatch(/const sifirKapat = \(\) =>\s*void once\(async \(\) => \{\s*if \(istekYolda\) return;/);
    // Sayaç her kimlikli istekte artar ve yanıtla (hata da) düşer
    expect(ekran).toMatch(/setYolda\(\(n\) => n \+ 1\);\s*try \{\s*return await yanitGelenedek\(fn, [^\n]*\);\s*\} finally \{\s*setYolda\(\(n\) => n - 1\);/);
  });
});
