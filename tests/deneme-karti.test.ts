import { createElement, type FC } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { cevir, type Dil, etkinDiliKur } from '@shared/dil';
import { DENEME_SAYI_OMRU_MS, type DenemeOnizlemesi, type DenemeSayilari, type KontrolGecmisi, type KontrolPaneli } from '@shared/kontrol';
import { useDil } from '../src/lib/dil';
import { tarihSaat } from '../src/lib/rapor-bicim';

/**
 * AsilPOS Uzaktan › Kasa'daki "Denemeyi bitir" kartı iki dilde: kapalı düğmenin nedeni, kasanın eski ve yeni reddi, ürün
 * sayısı. Yazma ve basma gerçek tarayıcıda: e2e/uzaktan.mjs `denemeKarti`
 */
const yukle = async (yol: string) => (await import(/* @vite-ignore */ yol)) as Record<string, FC<Record<string, unknown>>>;
let DenemeKarti: FC<Record<string, unknown>>;
beforeAll(async () => {
  DenemeKarti = (await yukle('../src/pages/kontrol/DenemeKarti')).DenemeKarti!;
}, 60_000);

const SIMDI = Date.parse('2026-12-25T12:00:00Z');
const SAYILAR: DenemeSayilari = {
  iz: 'a'.repeat(32),
  kalan: { sayim: 2, malKabul: 1, cikis: 0, transfer: 0, urun: 3, adet: 150, musteri: 0 },
  silinen: { satis: 3, odeme: 3, iade: 0, gun: 1, kasaHareketi: 0 },
  ek: { musteri: 0, denetim: 0, fis: 0, platform: 0, rezervasyon: 0 },
  degisen: 0,
  // Tek ürün, iki yerde
  liste: [null, 'Arka depo'].map((depo) => ({ ad: 'Örnek ürün', depo, once: 4, sonra: 4, rafaBak: true, belirsiz: true })),
  toplam: 2,
  urun: 1,
  gorulmeli: true,
  panelDisi: 0,
  kapanan: [],
};
const ENGEL = { kod: 'patron_ornek_pin', metin: cevir('tr', 'hata.patron_ornek_pin'), anahtar: 'hata.patron_ornek_pin' };

function kart(dil: Dil, deneme: Omit<DenemeOnizlemesi, 'sube'>, gecmis: Partial<KontrolGecmisi>[] = []) {
  useDil.setState({ dil });
  etkinDiliKur(dil);
  const panel = { gecmis: gecmis.map((x, i) => ({ id: `k${i}`, tur: 'deneme.bitir', ozet: '', kim: '', at: SIMDI, durum: 'reddedildi', mesaj: null, bitti: null, ...x })) } as unknown as KontrolPaneli;
  const html = renderToStaticMarkup(createElement(DenemeKarti, { panel, deneme: { sube: 'Örnek Mağaza', ...deneme }, nedenler: { getir: null, bitir: null }, genel: null, simdi: SIMDI, gonder: async () => {} }));
  return html.replaceAll('&#x27;', "'").replaceAll('&quot;', '"').replaceAll('&amp;', '&');
}
afterEach(() => {
  useDil.setState({ dil: 'tr' });
  etkinDiliKur('tr');
});

describe.each(['tr', 'en'] as const)('%s', (dil) => {
  const y = (k: Parameters<typeof cevir>[1], d?: Record<string, string | number>) => cevir(dil, k, d);

  it('kapalı düğmenin yanında neden yazar: önce liste, sonra şubenin adı', () => {
    const listeli = kart(dil, { at: SIMDI, sayilar: SAYILAR });
    expect(listeli).toContain(y('denemeUzak.onceListe'));
    expect(listeli).not.toContain(y('denemeUzak.onceAd'));
    const listesiz = kart(dil, { at: SIMDI, sayilar: { ...SAYILAR, gorulmeli: false } });
    expect(listesiz).toContain(y('denemeUzak.onceAd'));
    expect(listesiz).not.toContain(y('denemeUzak.adTutmuyor'));
  });

  it('rafta bakılacak ürün, satır değil ürün sayısıyla', () => {
    const html = kart(dil, { at: SIMDI, sayilar: SAYILAR });
    expect(html).toContain(y('deneme.stoklu.bakilacak', { n: 1 }));
    expect(html).not.toContain(y('deneme.stoklu.bakilacak', { n: 2 }));
  });

  it('kasanın engeli anıyla yazar; aynı ret ikinci kez yazılmaz', () => {
    const at = SIMDI - 5 * 60_000;
    const html = kart(dil, { at, engel: ENGEL }, [{ mesaj: ENGEL.metin, bitti: at + 2000 }]);
    expect(html).toContain(y('deneme.stoklu.simdiOlmaz'));
    expect(html).toContain(y('denemeUzak.engelAni', { an: tarihSaat(at, dil) }));
    expect(html).not.toContain(y('denemeUzak.sonRet'));
  });

  it('daha yeni ret, eski engelin arkasında kalmaz', () => {
    const html = kart(dil, { at: SIMDI - 5 * 60_000, engel: ENGEL }, [{ mesaj: cevir('tr', 'sunucu.deneme.uzaktanKapali'), bitti: SIMDI }, { mesaj: ENGEL.metin }]);
    expect(html).toContain(y('denemeUzak.sonRet'));
    expect(html).toContain(y('sunucu.deneme.uzaktanKapali'));
    expect(html).toContain(tarihSaat(SIMDI, dil));
  });

  it('30 dakikadan eski engel şimdiki durum gibi yazılmaz; son istek geçmişteki ret olarak kalır', () => {
    const at = SIMDI - DENEME_SAYI_OMRU_MS - 1;
    const html = kart(dil, { at, engel: ENGEL }, [{ mesaj: ENGEL.metin, bitti: at }]);
    expect(html).not.toContain(y('deneme.stoklu.simdiOlmaz'));
    expect(html).toContain(y('denemeUzak.sonRet'));
    expect(html).toContain(tarihSaat(at, dil));
  });

  it('silinen satışların yeri bulut yedeği olsa da doğru', () => {
    expect(kart(dil, { at: SIMDI, sayilar: SAYILAR })).toContain(y('denemeUzak.geriYok'));
    expect(y('denemeUzak.geriYok')).not.toMatch(/kasadaki|on the till/);
  });
});
