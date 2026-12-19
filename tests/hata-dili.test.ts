import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { cevir, type DilAnahtari, en, etkinDiliKur, hataDegerleriniCoz, tr } from '@shared/dil';
import { paraAyarla, paraBicimi, tamBirimMetni } from '@shared/money';
import type { OrderDTO } from '@shared/types';
import { vergiAyarla } from '@shared/vergi';
import { ApiError, errorMessage } from '../src/lib/api';
import { type Harness, startApp } from './harness';

/**
 * Satış, ödeme, iade ve kasa yollarının hata iletileri şubenin dilinde (KS09; docs/09-KENYA-PERAKENDE.md KP-32/4). Sunucu
 * Türkçe metni sözlükten kurar (`ileti`, server/lib/http.ts) ve yalnız şubenin dili Türkçe değilken yanıta `anahtar` ve
 * `degerler` yazar; istemci iletiyi ekranın dilinde kurar (src/lib/api.ts `hataCevirisi`). Profilsiz (Türkçe) kasada hata
 * gövdeleri bayt bayt eskisi gibi: aşağıdaki gövdeler KS09'dan önceki ağaçta (365a6c92) aynı senaryoyla kaydedildi
 */

/** KS09'dan önceki sunucunun yanıtları: [ad, durum, ham gövde] (Brownie 2 adet, ₺280,00) */
const ESKI_GOVDELER: [string, number, string][] = [
  ['gün açılmamış', 409, '{"error":"Gün açılmamış. Kasa ekranından günü açın","code":"day_closed"}'],
  ['açık gün var', 409, '{"error":"Açık bir gün zaten var","code":"day_open"}'],
  ['zod sınırı', 422, '{"error":"Geçersiz alan: items.0.qty (Too big: expected number to be <=99)","code":"validation"}'],
  ['zod boş liste', 422, '{"error":"Geçersiz alan: items (Too small: expected array to have >=1 items)","code":"validation"}'],
  ['indirim boş satışa', 400, '{"error":"Önce ürün ekleyin; indirim boş adisyona verilmez","code":"empty_order"}'],
  ['indirim sınırı', 403, '{"error":"İndirim sınırınız %10; daha fazlası yetkili onayı ister","code":"approval_required","permission":"siparis.indirim"}'],
  ['onaylayanın sınırı', 403, '{"error":"Kasa en çok %10 indirim onaylayabilir","code":"approval_forbidden"}'],
  ['indirim nedeni', 400, '{"error":"İndirim nedeni seçilmeli","code":"reason_required"}'],
  ['kalem iptal nedeni', 400, '{"error":"İptal nedeni yazılmalı","code":"reason_required"}'],
  ['fazla ödeme', 400, '{"error":"En fazla ₺560,00 alınabilir","code":"overpay"}'],
  ['verilen az', 400, '{"error":"Verilen para tutardan az","code":null}'],
  ['ödeme türü geçersiz', 400, '{"error":"Ödeme türü geçersiz","code":null}'],
  ['ödenecek var', 409, '{"error":"Ödenecek ₺560,00 var","code":"due"}'],
  ['yalnız kapanmış açılır', 409, '{"error":"Yalnız kapanmış adisyon yeniden açılır","code":null}'],
  ['önce ödemeleri iptal', 409, '{"error":"Önce alınan ödemeleri iptal edin","code":"has_payments"}'],
  ['ödeme iptali onayı', 403, '{"error":"Ödeme iptali yetkili onayı gerektirir","code":"approval_required","permission":"odeme.iade"}'],
  ['ödeme iptal nedeni', 400, '{"error":"İptal nedeni yazılmalı","code":"reason_required"}'],
  ['kasa hareketi sıfır', 400, '{"error":"Tutar sıfırdan büyük olmalı","code":null}'],
  ['harcama açıklaması', 400, '{"error":"Harcamanın açıklaması yazılmalı","code":"reason_required"}'],
  ['açık satış var', 409, '{"error":"Açık adisyon var: #1. Gün sonundan önce kapatın ya da iptal edin","code":"open_orders"}'],
];

/**
 * Seçilmiş retler (satış, indirim, yetkili onayı, ödeme, ödeme iptali, kasa hareketi, gün sonu): [ad, durum, ham gövde].
 * Gün kapalıyken başlar, açık günle ve açık bir satışla biter (satışın 100 kuruşluk/şilinlik ödemesi var)
 */
async function retler(h: Harness, urunId: string, nakitId: string): Promise<[string, number, string][]> {
  const out: [string, number, string][] = [];
  const ret = async (ad: string, who: string, verb: string, path: string, body?: unknown) => {
    const r = await h.call(who, verb, path, body);
    out.push([ad, r.status, JSON.stringify(r.json)]);
  };
  await ret('gün açılmamış', 'kasa', 'POST', '/orders', { type: 'tezgah' });
  await h.ok('kasa', 'POST', '/cash/day/open', { openingCash: 0 });
  await ret('açık gün var', 'kasa', 'POST', '/cash/day/open', { openingCash: 0 });
  let o = await h.ok<OrderDTO>('kasa', 'POST', '/orders', { type: 'tezgah' });
  await ret('zod sınırı', 'kasa', 'POST', `/orders/${o.id}/items`, { items: [{ productId: urunId, qty: 500 }] });
  await ret('zod boş liste', 'kasa', 'POST', `/orders/${o.id}/items`, { items: [] });
  await ret('indirim boş satışa', 'mudur', 'POST', `/orders/${o.id}/discount`, { type: 'percent', value: 10, reason: 'Müdavim' });
  o = await h.ok<OrderDTO>('kasa', 'POST', `/orders/${o.id}/items`, { items: [{ productId: urunId, qty: 2 }] });
  await ret('indirim sınırı', 'kasa', 'POST', `/orders/${o.id}/discount`, { type: 'percent', value: 50, reason: 'Müdavim' });
  await ret('onaylayanın sınırı', 'kasa', 'POST', `/orders/${o.id}/discount`, { type: 'percent', value: 50, reason: 'Müdavim', approverPin: '1111' });
  await ret('indirim nedeni', 'mudur', 'POST', `/orders/${o.id}/discount`, { type: 'percent', value: 5, reason: '' });
  await ret('kalem iptal nedeni', 'mudur', 'POST', `/orders/${o.id}/items/${o.items[0]!.id}/void`, { reason: '' });
  await ret('fazla ödeme', 'kasa', 'POST', `/orders/${o.id}/payments`, { methodId: nakitId, amount: o.total + 100 });
  await ret('verilen az', 'kasa', 'POST', `/orders/${o.id}/payments`, { methodId: nakitId, amount: o.total, given: o.total - 100 });
  await ret('ödeme türü geçersiz', 'kasa', 'POST', `/orders/${o.id}/payments`, { methodId: 'yok', amount: o.total });
  await ret('ödenecek var', 'kasa', 'POST', `/orders/${o.id}/close`, {});
  await ret('yalnız kapanmış açılır', 'mudur', 'POST', `/orders/${o.id}/reopen`, { reason: 'Yanlış' });
  const odeme = await h.ok<{ payment: { id: string } }>('kasa', 'POST', `/orders/${o.id}/payments`, { methodId: nakitId, amount: 100 });
  await ret('önce ödemeleri iptal', 'kasa', 'POST', `/orders/${o.id}/cancel`, { reason: 'Vazgeçti' });
  await ret('ödeme iptali onayı', 'kasa', 'POST', `/orders/${o.id}/payments/${odeme.payment.id}/refund`, { reason: 'Yanlış' });
  await ret('ödeme iptal nedeni', 'mudur', 'POST', `/orders/${o.id}/payments/${odeme.payment.id}/refund`, { reason: ' ' });
  await ret('kasa hareketi sıfır', 'mudur', 'POST', '/cash/movements', { kind: 'giris', amount: 0, description: 'Bozuk' });
  await ret('harcama açıklaması', 'mudur', 'POST', '/cash/movements', { kind: 'harcama', amount: 1000, description: ' ' });
  await ret('açık satış var', 'mudur', 'POST', '/cash/day/close', { countedCash: null });
  return out;
}

/** Eski sunucunun aynı değerlerle yazdığı Türkçe metin: sözlüğün Türkçesi harfi harfine bu */
const NB = ' ';
const ESKI_METINLER: [DilAnahtari, Record<string, unknown>, string][] = [
  ['hata.gunAcilmamis', {}, 'Gün açılmamış. Kasa ekranından günü açın'],
  ['hata.stale_day.dun', { tarih: '15 Aralık', z: 7 }, 'Dünün günü açık (15 Aralık, Z 7). Önce gün sonunu alın'],
  ['hata.stale_day.eski', { tarih: '14 Aralık', z: 7 }, '14 Aralık günü hâlâ açık (Z 7). Önce gün sonunu alın'],
  ['hata.overpaid', { odenen: '₺100,00', toplam: '₺80,00' }, 'Ödenen ₺100,00 yeni toplamı (₺80,00) aşıyor; önce fazla ödemeyi iptal edin'],
  ['hata.removed', { urun: 'Latte' }, 'Latte bu şubenin menüsünden kaldırıldı'],
  ['hata.sold_out', { urun: 'Latte' }, 'Latte tükendi'],
  ['hata.onay.kalanIndirim', { oran: 12.5 }, 'Kalan kalemlerde indirim %12.5 olur; yetkili onayı gerektirir'],
  ['hata.onay.indirimSiniri', { oran: 10 }, 'İndirim sınırınız %10; daha fazlası yetkili onayı ister'],
  ['hata.approval_forbidden.indirim', { ad: 'Kasa', oran: 10 }, 'Kasa en çok %10 indirim onaylayabilir'],
  ['hata.onay.indirim', {}, 'İndirim yetkili onayı gerektirir'],
  ['hata.item_free', { urun: 'Su' }, 'Su ücretsiz; ödemeye seçilmez. Ekran yenilendi, yeniden seçin'],
  ['hata.items_changed', { tutar: '₺90,00' }, 'Seçilen kalemlerin tutarı değişti: ₺90,00. Ekran yenilendi, yeniden alın'],
  ['hata.credit_limit', { ad: 'Ayşe', sinir: '₺500,00', bakiye: '₺450,00' }, 'Ayşe açık hesap sınırını aşıyor (sınır ₺500,00, bakiye ₺450,00)'],
  ['hata.refund_qty', { urun: 'Latte', adet: 2 }, 'Latte: en çok 2 adet iade edilir'],
  ['hata.opening_reason_required.fazla', { fark: '₺20,50', beklenen: '₺500,00', tarih: '3 Ara' }, 'Açılış beklenenden ₺20,50 fazla (beklenen ₺500,00, 3 Ara devri); nedenini yazın'],
  ['hata.opening_reason_required.eksik', { fark: '₺79,50', beklenen: '₺500,00', tarih: '3 Ara' }, 'Açılış beklenenden ₺79,50 eksik (beklenen ₺500,00, 3 Ara devri); nedenini yazın'],
  ['hata.opening_reason_required.duzeltmeFazla', { fark: '₺20,50', beklenen: '₺500,00' }, 'Açılış beklenenden ₺20,50 fazla (beklenen ₺500,00); nedenini yazın'],
  ['hata.opening_reason_required.kor', {}, 'Sayımınız beklenenden farklı; nedenini yazın'],
  ['hata.close_reason_required.eksik', { fark: '₺79,50' }, 'Kasa ₺79,50 eksik; nedenini yazın'],
  ['hata.close_reason_required.kor', {}, 'Sayımınız beklenenden farklı; yeniden sayın ya da nedenini yazın'],
  ['hata.clock_behind', {}, 'Kasa bilgisayarının tarihi ya da saati yanlış görünüyor; bilgisayarın saatini düzeltip yeniden deneyin'],
  ['hata.day_closed_today', { z: 12 }, "Bugünün gün sonu alındı (Z 12). Satış gerekiyorsa günü yeniden açın; yeni gün 05:00'ten sonra açılır"],
  ['hata.over_balance', { ad: 'Ayşe', tutar: '₺45,00' }, 'Ayşe açık hesabında ₺45,00 borç var; en çok bu kadar tahsil edilir'],
  ['hata.open_orders', { liste: '#3, #4' }, 'Açık adisyon var: #3, #4. Gün sonundan önce kapatın ya da iptal edin'],
  ['hata.validation.banknot', { notlar: '₺100,00', sayilan: '₺90,00' }, 'Banknotların toplamı (₺100,00) sayılan tutarla (₺90,00) aynı değil'],
  ['hata.iade_sure_disi.gun', { sure: 14, gecen: 20 }, 'Fiş 14 günlük iade süresinin dışında (20 gün): süre dışı iade yetkili onayıyla yapılır'],
  ['hata.note_required.diger', {}, '"Diğer" nedeninde açıklama yazılmalı'],
  ['hata.iade_adet.enCok', { urun: 'Pillow', adet: 1 }, 'Pillow: en çok 1 adet iade edilir'],
  ['hata.iade_hijyen.urun', { urun: 'Pillow' }, 'Pillow iade edilmez (hijyen): yalnız kusurlu ve satılamaz olarak iade edilir'],
  ['hata.iade_yolu_toplam.tutar', { odenen: 'KES 100', toplam: 'KES 200' }, 'İade yollarının toplamı (KES 100) iade tutarına (KES 200) eşit olmalı'],
  ['hata.iade_yolu_siniri.tutar', { yol: 'M-Pesa', tutar: 'KES 100' }, 'M-Pesa ile en çok KES 100 geri verilir'],
  ['hata.reference_required.mobil', { yol: 'M-Pesa' }, 'M-Pesa ödemesinde işlem kodu gerekli: müşterinin onay mesajındaki 10 haneli kodu yazın'],
  ['hata.reference_required.kart', { yol: 'Card' }, 'Card ödemesinde işlem kodu gerekli: cihazın fişindeki onay kodunu yazın'],
  ['hata.reference_required.iade', { yol: 'M-Pesa' }, 'M-Pesa iadesinde geri ödemenin işlem kodu gerekli'],
  ['hata.reference_format.mobil', {}, 'M-Pesa kodu 10 harf ve rakamdan oluşur (ör. SLK4H7Q2XY)'],
  ['hata.reference_format.diger', {}, 'İşlem kodu 4 ile 20 arasında harf, rakam ya da tireden oluşur'],
  ['hata.onay.oncekiFoy', {}, 'Önceki günlerin kasa föyünü yetkili girer; kasadan yalnız son kapanan günün sayımı girilir'],
  ['hata.validation.alan', { alan: 'items.0.qty', neden: 'Too big' }, 'Geçersiz alan: items.0.qty (Too big)'],
  ['hata.validation.alan', { alan: { anahtar: 'hata.validation.govde' }, neden: { anahtar: 'hata.validation.hataliDeger' } }, 'Geçersiz alan: gövde (hatalı değer)'],
];

/** KS09'da eklenen anahtarlar: sözlüğün bu bölümü (tr.ts'te KS09 yorumundan sonra) */
const KS09_ANAHTARLARI = (() => {
  const k = Object.keys(tr);
  return k.slice(k.indexOf('hata.gunAcilmamis'), k.indexOf('hata.validation.parametre') + 1) as DilAnahtari[];
})();

describe('sözlük (KS09)', () => {
  it('Türkçesi eski sunucu metninin harfi harfine aynısı', () => {
    for (const [k, d, eski] of ESKI_METINLER) expect(cevir('tr', k, hataDegerleriniCoz('tr', d)), k).toBe(eski);
  });

  it('tam birim: Türkçe metin eski yardımcıyla aynı (KES ve kesir 1); İngilizcesi şubenin parasıyla', () => {
    const kes = paraBicimi({ paraBirimi: 'KES', yerel: 'en-KE', kesir: 0 });
    paraAyarla({ paraBirimi: 'KES', yerel: 'en-KE', kesir: 0 });
    try {
      const d = { alan: { anahtar: 'hata.tutarAlani.odeme' }, ornek: kes.tl(526000) };
      expect(cevir('tr', 'hata.tam_birim', { ...hataDegerleriniCoz('tr', d), birim: 'şilin' })).toBe(tamBirimMetni('Ödeme tutarı', 0));
      expect(cevir('tr', 'hata.tam_birim.ondalik', hataDegerleriniCoz('tr', { ...d, ornek: kes.tl(526050) }))).toBe(tamBirimMetni('Ödeme tutarı', 1));
      expect(cevir('en', 'hata.tam_birim', { ...hataDegerleriniCoz('en', d), birim: 'shilling' })).toBe(`Payment amount must be a whole shilling amount (e.g. KES${NB}5,260)`);
    } finally {
      paraAyarla(null);
    }
  });

  it('her KS09 anahtarının İngilizcesi var, Türkçe harf yok; mağazada kafe sözü yok', () => {
    expect(KS09_ANAHTARLARI.length).toBeGreaterThan(100);
    for (const k of KS09_ANAHTARLARI) {
      expect(en[k], k).toBeTruthy();
      expect(en[k], k).not.toMatch(/[çğıöşüÇĞİÖŞÜ]|café|cafe|table|waiter/i);
    }
    expect(en['hata.network']).not.toMatch(/café/i);
  });
});

let h: Harness;
beforeAll(async () => {
  h = await startApp();
}, 60_000);
afterAll(() => {
  etkinDiliKur('tr');
  paraAyarla(null);
  vergiAyarla(null);
  h?.cleanup();
});

/** Kapanan günü geçmişe alır: aynı takvim gününde yeni gün açılabilsin */
async function gunuGeriAt(date: string) {
  const { db, schema } = await import('../server/db/client');
  const { eq, isNotNull } = await import('drizzle-orm');
  for (const g of db.select().from(schema.businessDays).where(isNotNull(schema.businessDays.closedAt)).all()) db.update(schema.businessDays).set({ date }).where(eq(schema.businessDays.id, g.id)).run();
}

/** Senaryonun açık bıraktığı satışı ve günü kapatır */
async function kapat() {
  const acik = await h.ok<{ orders: { id: string }[] }>('mudur', 'GET', '/cash/open-orders');
  for (const { id } of acik.orders) {
    const o = await h.ok<OrderDTO>('mudur', 'GET', `/orders/${id}`);
    for (const p of o.payments.filter((p) => !p.refundedAt)) await h.ok('mudur', 'POST', `/orders/${id}/payments/${p.id}/refund`, { reason: 'Test' });
    await h.ok('mudur', 'POST', `/orders/${id}/cancel`, { reason: 'Test sonu' });
  }
  await h.ok('mudur', 'POST', '/cash/day/close', { countedCash: null });
}

const KE = { v: 1, ulke: 'KE', isTuru: 'perakende', sektor: 'ev_yasam', paraBirimi: 'KES', yerel: 'en-KE', kesir: 0, dil: 'en', vergi: { varsayilan: 'B', kodlar: [{ kod: 'B', oran: 16 }] }, ozellikler: ['barkod'] };

describe('kasa sunucusu', () => {
  const nakit = () => h.boot.paymentMethods.find((m) => m.name === 'Nakit')!.id;

  it('profilsiz kasa: seçilmiş retlerin gövdeleri (durum, error, code, ek alanlar) KS09 öncesiyle bayt bayt aynı', async () => {
    const brownie = h.boot.products.find((p) => p.name === 'Brownie')!.id;
    expect(await retler(h, brownie, nakit())).toEqual(ESKI_GOVDELER);
    await kapat();
    await gunuGeriAt('2026-01-01');
  });

  it('İngilizce mağaza: aynı retler anahtarıyla gelir, Türkçe metin aynı kalır; ileti İngilizce ve Türkçesiz', async () => {
    const { profilHaber } = await import('../server/sync/panel-profil');
    expect(profilHaber(KE)).toBe('uygulandi');
    const urun = (await h.ok<{ id: string }>('patron', 'POST', '/admin/products', { categoryId: h.boot.categories[0]!.id, name: 'Kikoy Throw', price: 28000, kdvRate: 16 })).id;
    const yeni = await retler(h, urun, nakit());
    expect(yeni.map(([ad, durum]) => [ad, durum])).toEqual(ESKI_GOVDELER.map(([ad, durum]) => [ad, durum]));
    etkinDiliKur('en');
    const ingilizce: Record<string, string> = {};
    for (const [[ad, , govde], [, , eski]] of yeni.map((r, i) => [r, ESKI_GOVDELER[i]!] as const)) {
      const j = JSON.parse(govde) as Record<string, unknown>;
      const e = JSON.parse(eski) as Record<string, unknown>;
      // Türkçe metin ve kod aynı (para şubenin biçiminde); sözlük alanları eklenir
      expect(j.code, ad).toBe(e.code);
      expect(String(j.error).replace(/KES 560/, '₺560,00'), ad).toBe(e.error);
      expect(typeof j.anahtar, ad).toBe('string');
      const metin = errorMessage(new ApiError(0, String(j.error), (j.code as string) ?? null, j));
      expect(metin, ad).not.toMatch(/[çğıöşüÇĞİÖŞÜ]/);
      ingilizce[ad] = metin;
    }
    expect(ingilizce).toMatchObject({
      'gün açılmamış': 'The day isn’t open. Open the day from the Till screen',
      'açık gün var': 'A day is already open',
      'zod sınırı': 'Invalid field: items.0.qty (Too big: expected number to be <=99)',
      'indirim sınırı': 'Your discount limit is 10%; more needs a manager’s approval',
      'onaylayanın sınırı': 'Kasa can approve a discount of up to 10%',
      'fazla ödeme': `At most KES${NB}560 can be taken`,
      'verilen az': 'The cash given is less than the amount',
      'ödenecek var': `KES${NB}560 is still to be paid`,
      'ödeme iptali onayı': 'Cancelling a payment needs a manager’s approval',
      'açık satış var': 'There are open sales: #1. Close or cancel them before the end of day',
    });
    etkinDiliKur('tr');
    // Türkçe seçili cihazda sunucunun Türkçe iletisi aynen
    const [, , govde] = yeni.find(([ad]) => ad === 'indirim sınırı')!;
    const j = JSON.parse(govde) as Record<string, unknown>;
    expect(errorMessage(new ApiError(403, String(j.error), 'approval_required', j))).toBe('İndirim sınırınız %10; daha fazlası yetkili onayı ister');
  });

  it('İngilizce mağaza: kuruşlu tutar 400 tam_birim, Türkçe metin aynı; İngilizcesi alanın adı ve şilinle', async () => {
    const o = (await h.ok<{ orders: { id: string }[] }>('mudur', 'GET', '/cash/open-orders')).orders[0]!;
    const r = await h.call<Record<string, unknown>>('kasa', 'POST', `/orders/${o.id}/payments`, { methodId: nakit(), amount: 1050 });
    expect([r.status, r.json.code, r.json.error]).toEqual([400, 'tam_birim', `Ödeme tutarı tam şilin olmalı (ör. KES${NB}5,260)`]);
    expect(r.json).toMatchObject({ anahtar: 'hata.tam_birim', degerler: { alan: { anahtar: 'hata.tutarAlani.odeme' }, ornek: `KES${NB}5,260` } });
    etkinDiliKur('en');
    try {
      expect(errorMessage(new ApiError(400, String(r.json.error), 'tam_birim', r.json))).toBe(`Payment amount must be a whole shilling amount (e.g. KES${NB}5,260)`);
      const k = await h.call<Record<string, unknown>>('mudur', 'POST', '/cash/movements', { kind: 'giris', amount: 1050, description: 'Bozuk' });
      expect(errorMessage(new ApiError(400, String(k.json.error), 'tam_birim', k.json))).toBe(`Cash movement amount must be a whole shilling amount (e.g. KES${NB}5,260)`);
    } finally {
      etkinDiliKur('tr');
    }
  });
});
