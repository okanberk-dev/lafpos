import { createHmac } from 'node:crypto';
import { createElement, type FC } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { etkinDiliKur } from '@shared/dil';
import { imzaMetni, komutDogrula, type KomutKaydi, type KomutSonucu, type KomutTuru, type KomutVergisi } from '@shared/kontrol';
import { paraAyarla } from '@shared/money';
import { calcOrder, type CalcLine } from '@shared/order-calc';
import { gerekenProfilSeviyesi, PROFIL_SEVIYESI, profilEngeli, profilOku, type SubeProfili } from '@shared/profil';
import type { BootstrapDTO, OrderDTO, ZSummary } from '@shared/types';
import { profilDegisinceVergiKodu, vergiAyarla, vergiDokumuTopla, vergiKodu, vergiYazimi } from '@shared/vergi';
import { vergiEtiketi } from '@shared/vergi-etiketi';
import { type Harness, PINS, startApp } from './harness';
import { kalem } from './sahte-panel-menu';

/**
 * Vergi kodu (KP-6b; docs/09-KENYA-PERAKENDE.md KP-6 (b), shared/vergi.ts): profilinde vergi bölümü olan kasada (Kenya: B %16,
 * C %0 sıfır oranlı, A muaf %0) ürünün ve kalemin kodu saklanır, kalemde satış anında donar, KDV dökümü oran ve kod
 * başınadır (aynı orandaki C ile A ayrı satır). Türkiye'nin çıktısı aynı: tests/vergi-kodu-tr-sabit.test.ts
 */

const KE_VERGI = { varsayilan: 'B', kodlar: [{ kod: 'B', oran: 16 }, { kod: 'C', oran: 0 }, { kod: 'A', oran: 0, muaf: true as const }] };
const KE = { v: 1, ulke: 'KE', isTuru: 'perakende', sektor: 'ev_yasam', paraBirimi: 'KES', yerel: 'en-KE', kesir: 0, dil: 'en', vergi: KE_VERGI, ozellikler: ['barkod'] };
const keProfili = (): SubeProfili => {
  const r = profilOku(KE);
  if (r.durum !== 'gecerli') throw new Error('KE profili okunamadı');
  return r.profil;
};

const satir = (id: string, unitPrice: number, kdvRate: number, taxCode?: string | null, qty = 1): CalcLine => ({ id, qty, unitPrice, kdvRate, taxCode, discount: 0, complimentary: false, voided: false });

describe('çözüm kuralı (saf)', () => {
  it('kodsuz ürün: o orandaki muaf olmayan ilk kod; yalnız muaf kod varsa o; oran profilde yoksa kod yok (varsayılan B %16 %10\'a yazılmaz). Profilde vergi yoksa kod yok', () => {
    const ke = keProfili();
    expect(vergiKodu(ke, 16)).toBe('B');
    expect(vergiKodu(ke, 0)).toBe('C');
    // İnceleme bulgusu: profilde olmayan oran (%10, %20) varsayılan kodu (B) almıyordu; "B %10" satırı kodla çelişirdi
    expect([vergiKodu(ke, 10), vergiKodu(ke, 20), vergiKodu(ke, 10, 'B')]).toEqual([undefined, undefined, undefined]);
    expect(vergiKodu({ vergi: { varsayilan: 'B', kodlar: [{ kod: 'B', oran: 16 }, { kod: 'A', oran: 0, muaf: true }] } }, 0)).toBe('A');
    // Verilen kod o oranda geçerliyse korunur; oranı tutmuyorsa ya da profilde yoksa orandan çözülür
    expect(vergiKodu(ke, 0, 'A')).toBe('A');
    expect(vergiKodu(ke, 16, 'A')).toBe('B');
    expect(vergiKodu(ke, 0, 'X')).toBe('C');
    expect([vergiKodu(null, 0), vergiKodu({}, 16, 'B'), vergiKodu(undefined, 10)]).toEqual([undefined, undefined, undefined]);
  });

  it('ürün yazımı: kod oranı belirler, çelişen istek reddedilir; yalnız oran gelirse kod orandan (eski kod geçerliyse kalır); Türkiye\'de kod yok sayılır', () => {
    const ke = keProfili();
    expect(vergiYazimi(ke, { kod: 'A' })).toEqual({ ok: true, oran: 0, kod: 'A' });
    expect(vergiYazimi(ke, { kod: 'A', oran: 0 })).toEqual({ ok: true, oran: 0, kod: 'A' });
    expect(vergiYazimi(ke, { kod: 'A', oran: 16 })).toEqual({ ok: false, hata: 'Vergi kodu A %0; %16 ile birlikte yazılamaz' });
    expect(vergiYazimi(ke, { kod: 'D', oran: 0 })).toEqual({ ok: false, hata: 'Vergi kodu D bu şubede yok (B, C, A)' });
    expect(vergiYazimi(ke, { oran: 0 })).toEqual({ ok: true, oran: 0, kod: 'C' });
    expect(vergiYazimi(ke, { oran: 0 }, { oran: 0, kod: 'A' })).toEqual({ ok: true, oran: 0, kod: 'A' });
    expect(vergiYazimi(ke, { oran: 16 }, { oran: 0, kod: 'A' })).toEqual({ ok: true, oran: 16, kod: 'B' });
    expect(vergiYazimi(ke, {}, { oran: 0, kod: 'A' })).toEqual({ ok: true, oran: undefined, kod: undefined });
    expect(vergiYazimi(null, { kod: 'A', oran: 10 })).toEqual({ ok: true, oran: 10, kod: undefined });
  });

  it('adisyon hesabı: kodlu kalemde döküm oran ve kod başına (C ile A ayrı satır, kodla); kodsuz kalemde bugünkü gibi yalnız oran, alan yok', () => {
    const kodlu = calcOrder({ lines: [satir('1', 11600, 16, 'B'), satir('2', 5000, 0, 'C'), satir('3', 3000, 0, 'A'), satir('4', 2000, 0, 'C')], kesir: 0 });
    expect(kodlu.kdv).toEqual([
      { rate: 0, code: 'A', gross: 3000, base: 3000, kdv: 0 },
      { rate: 0, code: 'C', gross: 7000, base: 7000, kdv: 0 },
      { rate: 16, code: 'B', gross: 11600, base: 10000, kdv: 1600 },
    ]);
    const kodsuz = calcOrder({ lines: [satir('1', 11000, 10), satir('2', 5000, 0, null), satir('3', 12000, 20)] });
    expect(kodsuz.kdv).toEqual([
      { rate: 0, gross: 5000, base: 5000, kdv: 0 },
      { rate: 10, gross: 11000, base: 10000, kdv: 1000 },
      { rate: 20, gross: 12000, base: 10000, kdv: 2000 },
    ]);
    expect(kodsuz.kdv.some((r) => 'code' in r)).toBe(false);
  });

  it('dökümlerin toplamı: kodsuz eski satır vergi kodlu şubede orandan çözülen kodla birleşir; Türkiye\'de oran başına, alan yok', () => {
    const satirlar = [
      { rate: 0, code: 'A', gross: 100, base: 100, kdv: 0 },
      { rate: 0, gross: 300, base: 300, kdv: 0 },
      { rate: 0, code: 'C', gross: 200, base: 200, kdv: 0 },
      { rate: 16, gross: 1160, base: 1000, kdv: 160 },
    ];
    expect(vergiDokumuTopla(satirlar, keProfili())).toEqual([
      { rate: 0, code: 'A', exempt: true, gross: 100, base: 100, kdv: 0 },
      { rate: 0, code: 'C', gross: 500, base: 500, kdv: 0 },
      { rate: 16, code: 'B', gross: 1160, base: 1000, kdv: 160 },
    ]);
    expect(vergiDokumuTopla([{ rate: 10, gross: 110, base: 100, kdv: 10 }, { rate: 10, gross: 220, base: 200, kdv: 20 }], null)).toEqual([{ rate: 10, gross: 330, base: 300, kdv: 30 }]);
  });

  it('etiket: kodsuz satır "%10" (Türkiye, aynen); kodlu satır sözlükten "KDV B %16" / "VAT B 16%", muaf "Muaf" / "Exempt"', () => {
    vergiAyarla(keProfili());
    try {
      expect([vergiEtiketi({ rate: 10 }), vergiEtiketi({ rate: 16, code: 'B' }), vergiEtiketi({ rate: 0, code: 'C' }), vergiEtiketi({ rate: 0, code: 'A' })]).toEqual(['%10', 'KDV B %16', 'KDV C %0', 'Muaf']);
      etkinDiliKur('en');
      expect([vergiEtiketi({ rate: 10 }), vergiEtiketi({ rate: 16, code: 'B' }), vergiEtiketi({ rate: 0, code: 'C' }), vergiEtiketi({ rate: 0, code: 'A' })]).toEqual(['%10', 'VAT B 16%', 'VAT C 0%', 'Exempt']);
      // Dil verilince (fiş) cihazın dili sorulmaz
      expect([vergiEtiketi({ rate: 10 }, 'tr'), vergiEtiketi({ rate: 16, code: 'B' }, 'tr'), vergiEtiketi({ rate: 0, code: 'A' }, 'tr')]).toEqual(['%10', 'KDV B %16', 'Muaf']);
    } finally {
      etkinDiliKur('tr');
      vergiAyarla(null);
    }
  });

  it('profil değişince saklı kod: geçerliyse değişmez; profilden düşen muaf kod yeni profilin aynı orandaki muaf koduna, öteki orandan; oran yoksa silinir', () => {
    const ke = keProfili();
    const yeni = { vergi: { varsayilan: 'B', kodlar: [{ kod: 'B', oran: 16 }, { kod: 'E', oran: 8 }, { kod: 'C', oran: 0 }, { kod: 'D', oran: 0, muaf: true as const }] } };
    expect(profilDegisinceVergiKodu(ke, yeni, 0, 'A')).toBe('D');
    expect(profilDegisinceVergiKodu(ke, yeni, 0, 'C')).toBeUndefined();
    expect(profilDegisinceVergiKodu(ke, yeni, 16, 'B')).toBeUndefined();
    expect(profilDegisinceVergiKodu(ke, yeni, 0, null)).toBeUndefined();
    // Muaf kodu olmayan yeni profilde muaf ürün orandan (sıfır oranlı) çözülür; oranı yeni profilde olmayan kodlu ürünün kodu silinir
    const muafsiz = { vergi: { varsayilan: 'B', kodlar: [{ kod: 'B', oran: 16 }, { kod: 'C', oran: 0 }] } };
    expect(profilDegisinceVergiKodu(ke, muafsiz, 0, 'A')).toBe('C');
    expect(profilDegisinceVergiKodu({ vergi: { varsayilan: 'E', kodlar: [{ kod: 'E', oran: 8 }] } }, muafsiz, 8, 'E')).toBeNull();
    // Profilde vergi yoksa (Türkiye) saklı koda dokunulmaz
    expect(profilDegisinceVergiKodu(ke, null, 0, 'A')).toBeUndefined();
  });

  it('gün dökümünde muaf satır işaretli (`exempt`); etiket işaretten: profilden kod düşse de eski Z "Muaf" kalır. Türkiye\'de alan yok', () => {
    const ke = keProfili();
    const dokum = vergiDokumuTopla([{ rate: 0, code: 'A', gross: 100, base: 100, kdv: 0 }, { rate: 0, code: 'C', gross: 50, base: 50, kdv: 0 }], ke);
    expect(dokum).toEqual([
      { rate: 0, code: 'A', exempt: true, gross: 100, base: 100, kdv: 0 },
      { rate: 0, code: 'C', gross: 50, base: 50, kdv: 0 },
    ]);
    expect(vergiDokumuTopla([{ rate: 0, gross: 50, base: 50, kdv: 0 }], null).some((r) => 'exempt' in r)).toBe(false);
    // A'sı olmayan profil uygulanmışken: işaretli satır "Muaf", işaretsiz A satırı kodun etiketi
    vergiAyarla({ vergi: { varsayilan: 'B', kodlar: [{ kod: 'B', oran: 16 }, { kod: 'C', oran: 0 }, { kod: 'D', oran: 0, muaf: true }] } });
    try {
      expect([vergiEtiketi(dokum[0]!), vergiEtiketi({ rate: 0, code: 'A' }), vergiEtiketi({ rate: 10 })]).toEqual(['Muaf', 'KDV A %0', '%10']);
    } finally {
      vergiAyarla(null);
    }
  });

  it('profil seviyesi en az 8: vergi kodunu bilmeyen derlemeye (7) Kenya kasası inmez', () => {
    expect(PROFIL_SEVIYESI).toBeGreaterThanOrEqual(8);
    expect(profilEngeli(gerekenProfilSeviyesi(keProfili()), 7)).toBe(true);
    expect(profilEngeli(gerekenProfilSeviyesi(null), 7)).toBe(false);
  });
});

// ─── Kenya kasası ─────────────────────────────────────────────────────────────────────────────────

const SECRET = 'k'.repeat(40);
const KIM = 'sahip@laffogato.test';
let h: Harness;
let kurulum = '';
let categoryId = '';

beforeAll(async () => {
  h = await startApp();
  const { env } = await import('../server/env');
  Object.assign(env, { merkezUrl: 'https://merkez-vergi-kodu.test', cloudSecret: SECRET });
  kurulum = (await import('../server/sync/merkez')).identity().id;
  const { updateSettings } = await import('../server/lib/settings');
  updateSettings({ demoMode: false, okcProvider: 'kapali' });
  categoryId = h.boot.categories[0]!.id;
}, 60_000);

afterAll(() => {
  paraAyarla(null);
  vergiAyarla(null);
  h?.cleanup();
});

let seq = 0;
function komut(tur: KomutTuru, veri: unknown, vergi: KomutVergisi = null): KomutKaydi {
  const d = komutDogrula(tur, veri, vergi);
  if (!d.ok) throw new Error(d.hata);
  const base = { id: `k_kod${String(++seq).padStart(4, '0')}abcdefghijklmn`, tur: d.tur, veri: d.veri, at: Date.now(), kim: KIM, kurulum, rol: 'sahip' as const };
  return { ...base, ozet: 'Bulutun özeti', imza: createHmac('sha256', SECRET).update(imzaMetni(base)).digest('base64url') };
}

async function uygula(k: KomutKaydi): Promise<KomutSonucu> {
  const { kontrolYaniti } = await import('../server/sync/kontrol');
  await kontrolYaniti({ durumIste: false, komutlar: [k] });
  const { getSyncState } = await import('../server/lib/settings');
  return (getSyncState<KomutSonucu[]>('kontrol.sonuclar') ?? []).find((s) => s.id === k.id)!;
}

async function urunSatiri(id: string) {
  const { db, schema } = await import('../server/db/client');
  const { eq } = await import('drizzle-orm');
  return db.select().from(schema.products).where(eq(schema.products.id, id)).get()!;
}

const urunEkle = (name: string, price: number, govde: Record<string, unknown>) => h.call<{ id: string; error: string; code: string }>('patron', 'POST', '/admin/products', { categoryId, name, price, ...govde });

describe('Türkiye kasası: vergi kodu yazılmaz, gelen kod yok sayılır', () => {
  it('ürün yazımında taxCode yok sayılır; sütun boş, açılış verisinde alan yok', async () => {
    const r = await urunEkle('TR kodlu istek', 10000, { kdvRate: 10, taxCode: 'B' });
    expect(r.status).toBe(200);
    expect((await urunSatiri(r.json.id)).taxCode).toBeNull();
    expect((await h.call('patron', 'PATCH', `/admin/products/${r.json.id}`, { taxCode: 'A' })).status).toBe(200);
    const p = await urunSatiri(r.json.id);
    expect([p.taxCode, p.kdvRate]).toEqual([null, 10]);
    const boot = await h.acilis<BootstrapDTO>('kasa');
    expect(boot.products.some((x) => 'taxCode' in x)).toBe(false);
  });

  it('biçimsiz taxCode da yok sayılır (bilinmeyen alan gibi; 422 değil): uzun metin, sayı, nesne', async () => {
    const r = await urunEkle('TR biçimsiz kod', 10000, { kdvRate: 10, taxCode: { x: 1 } });
    expect(r.status).toBe(200);
    for (const taxCode of ['ABCDEF', 5, ['A']]) {
      const p = await h.call<{ ok: boolean }>('patron', 'PATCH', `/admin/products/${r.json.id}`, { taxCode });
      expect([p.status, p.json]).toEqual([200, { ok: true }]);
    }
    expect((await urunSatiri(r.json.id)).taxCode).toBeNull();
  });

  it('gün sonunun yerel ürün listesinde ve ikiz planında kod alanı yok', async () => {
    const { yerelUrunler } = await import('../server/sync/yerel-urunler');
    const liste = yerelUrunler();
    expect(liste.length).toBeGreaterThan(0);
    expect(liste.some((u) => 'taxCode' in u)).toBe(false);
  });
});

describe('Kenya profili (B %16, C %0, A muaf)', () => {
  const id: Record<string, string> = {};

  beforeAll(async () => {
    const { profilHaber } = await import('../server/sync/panel-profil');
    expect(profilHaber(KE)).toBe('uygulandi');
  });

  it('ürün yazımı: kod gelirse oranı koddan; çelişen ve bilinmeyen kod 400 `vergi_kodu`; yalnız oranla kod çözülür', async () => {
    const b = await urunEkle('Kikoy Throw', 526000, { kdvRate: 16 });
    const c = await urunEkle('Unga', 21700, { kdvRate: 0 });
    const a = await urunEkle('Maize Seed', 30000, { kdvRate: 0, taxCode: 'A' });
    for (const r of [b, c, a]) expect(r.status).toBe(200);
    Object.assign(id, { b: b.json.id, c: c.json.id, a: a.json.id });
    expect([(await urunSatiri(id.b!)).taxCode, (await urunSatiri(id.c!)).taxCode, (await urunSatiri(id.a!)).taxCode]).toEqual(['B', 'C', 'A']);
    const celisen = await urunEkle('Çelişen', 10000, { kdvRate: 16, taxCode: 'A' });
    expect([celisen.status, celisen.json.code, celisen.json.error]).toEqual([400, 'vergi_kodu', 'Vergi kodu A %0; %16 ile birlikte yazılamaz']);
    const bilinmeyen = await urunEkle('Bilinmeyen', 10000, { kdvRate: 0, taxCode: 'D' });
    expect([bilinmeyen.status, bilinmeyen.json.code]).toEqual([400, 'vergi_kodu']);
    // Açılış verisi ürünün kodunu taşır
    const boot = await h.acilis<BootstrapDTO>('kasa');
    expect(boot.products.filter((p) => [id.b, id.c, id.a].includes(p.id)).map((p) => [p.name, p.kdvRate, p.taxCode])).toEqual(
      expect.arrayContaining([
        ['Kikoy Throw', 16, 'B'],
        ['Unga', 0, 'C'],
        ['Maize Seed', 0, 'A'],
      ]),
    );
  });

  it('kodsuz ürün (eski kayıt): açılış verisinde ve satışta kod orandan çözülür', async () => {
    const { db, schema } = await import('../server/db/client');
    const kodsuz = 'KODSUZ0000000000000000000A';
    db.insert(schema.products).values({ id: kodsuz, categoryId, name: 'Eski Sabun', price: 5000, kdvRate: 0, active: true }).run();
    id.eski = kodsuz;
    expect((await urunSatiri(kodsuz)).taxCode).toBeNull();
    const boot = await h.acilis<BootstrapDTO>('kasa');
    expect(boot.products.find((p) => p.id === kodsuz)?.taxCode).toBe('C');
  });

  it('satış: kalemin kodu donar, ürünün kodu değişse de eski kalem değişmez; döküm %16, %0 ve muaf ayrı satır; iade ve iptal dökümü doğru', async () => {
    let boot = await h.acilis<BootstrapDTO>('kasa');
    const nakit = boot.paymentMethods.find((m) => m.kind === 'nakit')!;
    await h.ok('kasa', 'POST', '/cash/day/open', { openingCash: 500000 });
    let o = await h.ok<OrderDTO>('mudur', 'POST', '/orders', { type: 'tezgah' });
    o = await h.ok<OrderDTO>('mudur', 'POST', `/orders/${o.id}/items`, {
      items: [
        { productId: id.b, qty: 2 },
        { productId: id.c, qty: 3 },
        { productId: id.a, qty: 2 },
        { productId: id.eski, qty: 1 },
      ],
    });
    const kod = (productId: string) => o.items.filter((i) => i.productId === productId).map((i) => i.taxCode);
    expect([kod(id.b!), kod(id.c!), kod(id.a!), kod(id.eski!)]).toEqual([['B'], ['C'], ['A'], ['C']]);
    // Ürünün kodu A → C (aynı oran) ve oranı değişir: eklenmiş kalem A'da kalır, yeni kalem yeni kodla gelir
    expect((await h.call('patron', 'PATCH', `/admin/products/${id.a}`, { taxCode: 'C' })).status).toBe(200);
    expect((await urunSatiri(id.a!)).taxCode).toBe('C');
    o = await h.ok<OrderDTO>('mudur', 'GET', `/orders/${o.id}`);
    expect(kod(id.a!)).toEqual(['A']);
    expect(o.totals.kdv.map((r) => [r.rate, r.code])).toEqual([
      [0, 'A'],
      [0, 'C'],
      [16, 'B'],
    ]);
    for (const r of o.totals.kdv) expect([r.code, r.base + r.kdv]).toEqual([r.code, r.gross]);
    expect(o.totals.kdv.find((r) => r.code === 'A')!.gross).toBe(60000);
    expect(o.totals.kdv.find((r) => r.code === 'C')!.gross).toBe(3 * 21700 + 5000);
    // Kalem iptali: muaf kalemin biri iptal (bölünen kalem kodunu taşır)
    const aKalem = o.items.find((i) => i.productId === id.a)!;
    o = await h.ok<OrderDTO>('mudur', 'POST', `/orders/${o.id}/items/${aKalem.id}/void`, { qty: 1, reason: 'Yanlış giriş' });
    expect(o.items.filter((i) => i.productId === id.a).map((i) => [i.qty, i.voided, i.taxCode])).toEqual(
      expect.arrayContaining([
        [1, false, 'A'],
        [1, true, 'A'],
      ]),
    );
    expect(o.totals.kdv.find((r) => r.code === 'A')!.gross).toBe(30000);
    // Fiş şubenin dilinde (Kenya: İngilizce; KP-19): muaf "Exempt", %0 "VAT C 0%", %16 "VAT B 16%". Testte cihazın dili Türkçe
    // Ekran sunucuyla aynı süreçte: profilin kodları sunucunun uyguladığı (src/lib/para.ts da açılış verisinden kurar)
    boot = await h.acilis<BootstrapDTO>('mudur');
    const PRINT = '../src/lib/print';
    const { BillReceipt, ZReceipt } = (await import(/* @vite-ignore */ PRINT)) as { BillReceipt: FC<Record<string, unknown>>; ZReceipt: FC<Record<string, unknown>> };
    // Mağazanın hazır fişinde KDV dökümü kapalıdır (0.87.0; tests/magaza-fisi-ayari.test.ts): etiketler ayar açıkken denenir
    expect(boot.settings.receiptVat).toBe(false);
    const fis = renderToStaticMarkup(createElement(BillReceipt, { order: o, boot: { ...boot, settings: { ...boot.settings, receiptVat: true } }, sizeLabel: (s: string) => s }));
    expect(fis).toMatch(/Exempt \/ [\d,]+\.\d\d/);
    expect(fis).toMatch(/VAT C 0% \/ [\d,]+\.\d\d/);
    expect(fis).toMatch(/VAT B 16% \/ [\d,]+\.\d\d/);

    await h.ok('mudur', 'POST', `/orders/${o.id}/payments`, { methodId: nakit.id, amount: o.total });
    // Kısmi iade: %16'lı kalemin biri; iade edilen parça kodunu taşır, döküm küçülür
    const bKalem = o.items.find((i) => i.productId === id.b)!;
    o = (await h.ok<{ order: OrderDTO }>('mudur', 'POST', `/orders/${o.id}/refund-items`, { items: [{ itemId: bKalem.id, qty: 1 }], reason: 'Kusurlu', approverPin: PINS.mudur })).order;
    expect(o.items.filter((i) => i.productId === id.b).every((i) => i.taxCode === 'B')).toBe(true);
    expect(o.totals.kdv.find((r) => r.code === 'B')!.gross).toBe(526000);
    expect(o.totals.kdv.reduce((a, r) => a + r.gross, 0)).toBe(o.total);

    // Gün sonu: Z, gün sonu ekranı verisi, panele gün yükü ve Uzaktan raporu kod başına
    const { db, schema } = await import('../server/db/client');
    const { isNull } = await import('drizzle-orm');
    const gun = db.select().from(schema.businessDays).where(isNull(schema.businessDays.closedAt)).get()!;
    id.gun = gun.id;
    await h.ok('mudur', 'POST', '/cash/day/close', { countedCash: null });
    const z = await h.ok<{ day: { date: string; zNo: number; closedAt: number | null }; summary: ZSummary }>('patron', 'GET', `/cash/days/${gun.id}`);
    expect(z.summary.kdv.map((r) => [r.rate, r.code, r.gross])).toEqual([
      [0, 'A', 30000],
      [0, 'C', 3 * 21700 + 5000],
      [16, 'B', 526000],
    ]);
    expect(z.summary.kdv.reduce((a, r) => a + r.gross, 0)).toBe(z.summary.netSales);
    const zFis = renderToStaticMarkup(createElement(ZReceipt, { boot, date: z.day.date, zNo: z.day.zNo, s: z.summary, closedAt: z.day.closedAt }));
    expect([...zFis.matchAll(/<span class="rc-l">([^<]+) \/ [\d,.]+<\/span>/g)].map((m) => m[1])).toEqual(['Exempt', 'VAT C 0%', 'VAT B 16%']);
    const yuk = await h.ok<{ currency?: string; z: { vat: { rate: number; code?: string; base: number; vat: number }[] } }>('patron', 'GET', `/sync/lafmaliyet/gun/${gun.id}`);
    expect(yuk.z.vat.map((v) => [v.rate, v.code])).toEqual([
      [0, 'A'],
      [0, 'C'],
      [16, 'B'],
    ]);
    const { buildDayReport } = await import('../server/sync/cloud-reports');
    expect(buildDayReport(gun.date)!.kdv.map((k) => [k[0], k[4]])).toEqual([
      [0, 'A'],
      [0, 'C'],
      [16, 'B'],
    ]);
    const rapor = await h.ok<{ kdv: { rate: number; code?: string }[] }>('patron', 'GET', `/reports/summary?from=${gun.date}&to=${gun.date}`);
    expect(rapor.kdv.map((r) => [r.rate, r.code])).toEqual([
      [0, 'A'],
      [0, 'C'],
      [16, 'B'],
    ]);
    // Ürünün kodu değişince kapanmış adisyonun dökümü değişmez (A kalemi A'da)
    expect((await h.call('patron', 'PATCH', `/admin/products/${id.c}`, { taxCode: 'B' })).status).toBe(200);
    expect((await urunSatiri(id.c!)).kdvRate).toBe(16);
    const z2 = await h.ok<{ summary: ZSummary }>('patron', 'GET', `/cash/days/${gun.id}`);
    expect(z2.summary.kdv).toEqual(z.summary.kdv);
  });

  it('ürünün kod değişikliği denetim kaydında (eski → yeni, fiyat değişikliği gibi)', async () => {
    const { db, schema } = await import('../server/db/client');
    const kayit = db.select().from(schema.auditLog).all().filter((a) => a.entityId === id.a && a.action === 'menu.price');
    expect(kayit.at(-1)?.message).toMatch(/vergi kodunu değiştirdi: vergi kodu A → C/);
  });

  it('panel menüsü: kod gelirse kullanılır; gelmezse orandan çözülür; çelişen ya da bilinmeyen kodlu kalem atlanır; kod sonra gelirse yazılır', async () => {
    const pm = await import('../server/sync/panel-menu');
    const client = await import('../server/db/client');
    const { and, eq } = await import('drizzle-orm');
    const liste = (rev: number, items: object[]) => {
      const r = pm.panelMenuOku({ version: 1, sube: 'marina', kaynak: 'panel', isaret: `${rev}.0`, complete: true, categories: [{ key: 'pc-14', name: 'Textiles' }], items }, 'marina');
      if (!r.ok) throw new Error(r.hata);
      return r.liste;
    };
    const l = liste(1, [
      kalem('701', 'Muaf Mısır', 40000, { kdv: 0, taxCode: 'A' } as never),
      kalem('702', 'Kodsuz Sıfır', 40000, { kdv: 0 }),
      kalem('703', 'Kodsuz Onaltı', 40000, { kdv: 16 }),
      kalem('704', 'Çelişen', 40000, { kdv: 16, taxCode: 'A' } as never),
      kalem('705', 'Bilinmeyen', 40000, { kdv: 0, taxCode: 'D' } as never),
    ]);
    expect(l.items.map((i) => [i.id, i.kdv, i.taxCode])).toEqual([
      ['701', 0, 'A'],
      ['702', 0, undefined],
      ['703', 16, undefined],
    ]);
    expect(l.atlanan).toEqual([
      { id: '704', ad: 'Çelişen', neden: 'vergi kodu geçersiz (A)' },
      { id: '705', ad: 'Bilinmeyen', neden: 'vergi kodu geçersiz (D)' },
    ]);
    client.tx((t) => pm.applyPanelMenu(t, l, { now: Date.now(), oncekiEksik: [], barStationId: null }));
    const P = client.schema.products;
    const kodu = (ext: string) => client.db.select().from(P).where(and(eq(P.extSource, 'panel'), eq(P.extId, ext))).get()?.taxCode;
    expect([kodu('701'), kodu('702'), kodu('703')]).toEqual(['A', 'C', 'B']);
    // Panel sonra kod gönderir (KP-22): 702 muaf olur; kod göndermeyen 701 kodunu korur
    const u = client.tx((t) =>
      pm.applyPanelMenu(t, liste(2, [kalem('701', 'Muaf Mısır', 40000, { kdv: 0, rev: 2 }), kalem('702', 'Kodsuz Sıfır', 40000, { kdv: 0, rev: 2, taxCode: 'A' } as never), kalem('703', 'Kodsuz Onaltı', 40000, { kdv: 16 })]), {
        now: Date.now(),
        oncekiEksik: [],
        barStationId: null,
      }),
    );
    expect([kodu('701'), kodu('702'), kodu('703')]).toEqual(['A', 'A', 'B']);
    expect(u.changes.filter((c) => c.kind === 'kdv').map((c) => [c.extId, c.detail])).toEqual([['702', 'vergi kodu C → A']]);
  });

  it('Uzaktan ürün komutu: kodsuz %0 (C mi A mı belli değil) reddedilir, ürün değişmez; kodla gelen %0 o kodla yazılır, muaf ürün muaf kalır (KS23 inceleme düzeltmesi)', async () => {
    const BELIRSIZ = '%0 oranında birden çok vergi kodu var (C, A); hangi vergi kodu olduğunu seçin';
    expect(await uygula(komut('urun.ekle', { ad: 'Sukuma', kategori: categoryId, fiyat: 15000, kdv: 0, gruplar: [] }))).toMatchObject({ durum: 'reddedildi', mesaj: BELIRSIZ });
    const ekle = await uygula(komut('urun.ekle', { ad: 'Sukuma', kategori: categoryId, fiyat: 15000, kdv: 0, gruplar: [], kod: 'C' }, 'kasa'));
    expect(ekle.durum).toBe('uygulandi');
    const boot = await h.acilis<BootstrapDTO>('kasa');
    expect(boot.products.filter((p) => p.name === 'Sukuma').map((p) => [p.kdvRate, p.taxCode])).toEqual([[0, 'C']]);
    const muaf = await urunEkle('Muaf Tohum', 20000, { kdvRate: 0, taxCode: 'A' });
    id.tohum = muaf.json.id;
    expect(await uygula(komut('urun.duzenle', { id: muaf.json.id, kdv: 0, fiyat: 21000 }))).toMatchObject({ durum: 'reddedildi', mesaj: BELIRSIZ });
    expect(await urunSatiri(muaf.json.id)).toMatchObject({ kdvRate: 0, taxCode: 'A', price: 20000 });
    expect((await uygula(komut('urun.duzenle', { id: muaf.json.id, kdv: 0, fiyat: 21000, kod: 'A' }, 'kasa'))).durum).toBe('uygulandi');
    expect(await urunSatiri(muaf.json.id)).toMatchObject({ kdvRate: 0, taxCode: 'A', price: 21000 });
    expect(await uygula(komut('urun.duzenle', { id: id.b, kdv: 0 }))).toMatchObject({ durum: 'reddedildi', mesaj: BELIRSIZ });
    expect(await urunSatiri(id.b!)).toMatchObject({ kdvRate: 16, taxCode: 'B' });
    expect((await uygula(komut('urun.duzenle', { id: id.b, kdv: 0, kod: 'C' }, 'kasa'))).durum).toBe('uygulandi');
    expect(await urunSatiri(id.b!)).toMatchObject({ kdvRate: 0, taxCode: 'C' });
  });

  it('biçimsiz taxCode vergi kodlu şubede 400 `vergi_kodu` (Türkiye\'de yok sayılır)', async () => {
    for (const taxCode of ['ABCDEF', 5, { x: 1 }]) {
      const r = await h.call<{ code: string }>('patron', 'PATCH', `/admin/products/${id.tohum}`, { taxCode });
      expect([r.status, r.json.code]).toEqual([400, 'vergi_kodu']);
    }
    expect(await urunSatiri(id.tohum!)).toMatchObject({ kdvRate: 0, taxCode: 'A' });
  });

  it('oranı profilde olmayan ürün (%10, profilden önce açılmış): kodsuz satılır, döküm satırı yalnız oran ("%10"), gün yükünde kod yok', async () => {
    const { db, schema } = await import('../server/db/client');
    const { isNull } = await import('drizzle-orm');
    const onluk = 'ONLUK00000000000000000000A';
    db.insert(schema.products).values({ id: onluk, categoryId, name: 'Onluk Çay', price: 11000, kdvRate: 10, active: true }).run();
    id.onluk = onluk;
    let boot = await h.acilis<BootstrapDTO>('kasa');
    expect(boot.products.find((p) => p.id === onluk)).not.toHaveProperty('taxCode');
    const nakit = boot.paymentMethods.find((m) => m.kind === 'nakit')!;
    // Bugünün Z'si alındı: gün yeniden açılır (aynı Z'ye eklenir)
    await h.ok('patron', 'POST', `/cash/days/${id.gun}/reopen`, { reason: 'Vergi kodu denemesi' });
    let o = await h.ok<OrderDTO>('mudur', 'POST', '/orders', { type: 'tezgah' });
    o = await h.ok<OrderDTO>('mudur', 'POST', `/orders/${o.id}/items`, { items: [{ productId: onluk, qty: 1 }, { productId: id.tohum, qty: 1 }] });
    expect(o.items.find((i) => i.productId === onluk)).not.toHaveProperty('taxCode');
    expect(o.totals.kdv).toEqual([
      { rate: 0, code: 'A', gross: 21000, base: 21000, kdv: 0 },
      { rate: 10, gross: 11000, base: 10000, kdv: 1000 },
    ]);
    expect(o.totals.kdv.map((r) => vergiEtiketi(r))).toEqual(['Muaf', '%10']);
    await h.ok('mudur', 'POST', `/orders/${o.id}/payments`, { methodId: nakit.id, amount: o.total });
    expect(db.select().from(schema.businessDays).where(isNull(schema.businessDays.closedAt)).get()?.id).toBe(id.gun);
    await h.ok('mudur', 'POST', '/cash/day/close', { countedCash: null });
    // Z: muaf satır işaretli; %10 satırı kodsuz (B %10 değil), yalnız oran
    const z = await h.ok<{ summary: ZSummary }>('patron', 'GET', `/cash/days/${id.gun}`);
    expect(z.summary.kdv.find((r) => r.code === 'A')).toEqual({ rate: 0, code: 'A', exempt: true, gross: 30000 + 21000, base: 30000 + 21000, kdv: 0 });
    expect(z.summary.kdv.filter((r) => r.rate === 10)).toEqual([{ rate: 10, gross: 11000, base: 10000, kdv: 1000 }]);
    expect(z.summary.kdv.filter((r) => r.code === 'B').map((r) => r.rate)).toEqual([16]);
    const yuk = await h.ok<{ z: { vat: object[] } }>('patron', 'GET', `/sync/lafmaliyet/gun/${id.gun}`);
    expect(yuk.z.vat.filter((v) => (v as { rate: number }).rate === 10)).toEqual([{ rate: 10, base: 100, vat: 10 }]);
    // `exempt` gün yüküne gitmez
    expect(yuk.z.vat.some((v) => 'exempt' in v)).toBe(false);
    boot = await h.acilis<BootstrapDTO>('kasa');
    expect(boot.products.find((p) => p.id === onluk)).not.toHaveProperty('taxCode');
  });

  it('gün sonunun yerel ürün listesi kodu taşır (muaf A ile sıfır oranlı C ayrılır); ikiz planı kodu farklı kopyayı uygulamaz', async () => {
    const { yerelUrunler } = await import('../server/sync/yerel-urunler');
    const l = yerelUrunler();
    const bul = (ad: string) => l.find((u) => u.name === ad)!;
    expect([bul('Muaf Tohum').kdv, bul('Muaf Tohum').taxCode, bul('Sukuma').kdv, bul('Sukuma').taxCode]).toEqual([0, 'A', 0, 'C']);
    expect(bul('Onluk Çay')).not.toHaveProperty('taxCode');
    // Panel aynı adlı ürünü kodsuz gönderir: kasada %0 sıfır oranlı (C) açılır; ikiz planı muaf yerel kopyayı gizlemez
    const pm = await import('../server/sync/panel-menu');
    const client = await import('../server/db/client');
    const { ikizPlaniniCikar } = await import('../server/sync/menu-ikiz');
    const uygulaListe = (rev: number, tohum: object) => {
      const r = pm.panelMenuOku({ version: 1, sube: 'marina', kaynak: 'panel', isaret: `${rev}.0`, complete: true, categories: [{ key: 'pc-14', name: 'Textiles' }], items: [kalem('706', 'Muaf Tohum', 21000, tohum as never)] }, 'marina');
      if (!r.ok) throw new Error(r.hata);
      client.tx((t) => pm.applyPanelMenu(t, r.liste, { now: Date.now(), oncekiEksik: [], barStationId: null }));
    };
    uygulaListe(3, { kdv: 0 });
    let satir = ikizPlaniniCikar().plan.satirlar.find((x) => x.yerelId === id.tohum);
    expect(satir?.durum).toBe('fiyat-farki');
    expect(satir?.not).toBe('Vergi kodu farklı: kasada A, panelli kopyada C (fişteki ve Z\'deki vergi satırı değişirdi). Önce iki kopyanın vergi kodu eşitlenmeli; o zamana dek dokunulmaz');
    // Panel kodu gönderince (KP-22) iki kopya aynı: ikiz uygulanır
    uygulaListe(4, { kdv: 0, rev: 2, taxCode: 'A' });
    satir = ikizPlaniniCikar().plan.satirlar.find((x) => x.yerelId === id.tohum);
    expect(satir?.durum).toBe('uygulanir');
  });

  it('profil değişince (A kalkar, muaf D gelir): muaf ürün D olur ve denetim kaydına yazılır; eski Z\'nin A satırı "Muaf" kalır', async () => {
    const { profilHaber } = await import('../server/sync/panel-profil');
    const yeni = { ...KE, vergi: { varsayilan: 'B', kodlar: [{ kod: 'B', oran: 16 }, { kod: 'E', oran: 8 }, { kod: 'C', oran: 0 }, { kod: 'D', oran: 0, muaf: true }] } };
    expect(profilHaber(yeni)).toBe('uygulandi');
    expect([(await urunSatiri(id.tohum!)).taxCode, (await urunSatiri(id.c!)).taxCode]).toEqual(['D', 'B']);
    const { db, schema } = await import('../server/db/client');
    const kayit = db.select().from(schema.auditLog).all().filter((a) => a.entityId === id.tohum && a.action === 'menu.price');
    expect(kayit.at(-1)?.message).toBe('Şube profilinin vergi kodları değişti: Muaf Tohum vergi kodu A → D (KDV %0)');
    const boot = await h.acilis<BootstrapDTO>('patron');
    expect(boot.products.find((p) => p.id === id.tohum)?.taxCode).toBe('D');
    // Eski Z (A satırı, profil değişmeden önce kapandı): yeniden basılan Z'de etiketi "Exempt" (muaf; fiş şubenin dilinde)
    const z = await h.ok<{ day: { date: string; zNo: number; closedAt: number | null }; summary: ZSummary }>('patron', 'GET', `/cash/days/${id.gun}`);
    const PRINT = '../src/lib/print';
    const { ZReceipt } = (await import(/* @vite-ignore */ PRINT)) as { ZReceipt: FC<Record<string, unknown>> };
    const zFis = renderToStaticMarkup(createElement(ZReceipt, { boot, date: z.day.date, zNo: z.day.zNo, s: z.summary, closedAt: z.day.closedAt }));
    expect([...zFis.matchAll(/<span class="rc-l">([^<]+) \/ [\d,.]+<\/span>/g)].map((m) => m[1])).toEqual(['Exempt', 'VAT C 0%', '10%', 'VAT B 16%']);
  });
});
