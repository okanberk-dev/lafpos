import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { asistanSorulari } from '../src/lib/asistan-sorusu';
import type { ParaSorusu } from '../src/lib/kasa-asistan';
import { endSession } from '../src/lib/sessionEnd';
import { GERI_SAYIM_MS, IKINCI_ACILIS_MS, OKUMA_YEDEK_MS, SORU_EN_COK_MS, SOZ_BITIS_MS, sozDefteri } from '../src/lib/sesli-onay';

/**
 * Ekrandaki sorunun deposu (src/lib/asistan-sorusu.ts): kişinin sözleri ve dokunuşları olay sırasıyla gelir, sonuç araca
 * tek bir evet/hayır olarak döner. Tarayıcı ve ElevenLabs yok. Her "para yazılmaz" testi sonucun `true` OLMADIĞINA bakar.
 */
const SORU: ParaSorusu = { adisyonId: 'a1', adisyon: { ham: '#12' }, tutar: 9000, tur: 'Kredi kartı', verilen: null, satirlar: [], ask: null, tekrar: null };

beforeEach(() => void vi.useFakeTimers());
afterEach(() => vi.useRealTimers());
const gec = (ms: number) => vi.advanceTimersByTimeAsync(ms);

function kur() {
  const defter = sozDefteri();
  const s = asistanSorulari(defter);
  /** Düğmeye bas, söyle, bırak; döküm `gecikme` sonra gelir ve söz biter */
  const soyle = async (metin: string, gecikme = 300) => {
    defter.basti();
    s.basti();
    await gec(500);
    defter.birakti();
    await gec(gecikme);
    s.dokum(metin);
    await gec(SOZ_BITIS_MS + 300);
  };
  const izle = (p: Promise<boolean>) => {
    const k = { v: undefined as boolean | undefined };
    void p.then((v) => (k.v = v));
    return k;
  };
  const para = () => {
    const a = s.depo.getState().acik;
    return a?.tur === 'para' ? a.durum : null;
  };
  return { defter, s, soyle, izle, para };
}

describe('asistanın ekrandaki sorusu', () => {
  it('sesle birinci, dokunarak ikinci onay: iş ancak o zaman yapılır ve soru kapanır', async () => {
    const { s, soyle, izle, para } = kur();
    await soyle('bir latte kredi kartı');
    const k = izle(s.para(SORU, true));
    s.okuma();
    await gec(1500);
    s.okundu();
    await gec(300);
    await soyle('evet');
    expect(para()?.asama).toBe('ikinci');
    await gec(IKINCI_ACILIS_MS);
    await soyle('evet');
    await soyle('onaylıyorum');
    expect(k.v, 'sesle para işi yapılmaz').toBeUndefined();
    s.dokun('ikinci');
    await gec(0);
    expect(k.v).toBe(true);
    expect(s.depo.getState().acik).toBeNull();
  });

  it('model ne derse desin: kişi konuşmadan ve dokunmadan hiçbir şey onaylanmaz, soru süre sonunda kapanır', async () => {
    const { s, izle } = kur();
    const k = izle(s.para(SORU, true));
    // Basışsız döküm: ajanın kendi sesi ya da uydurduğu "evet"
    await gec(OKUMA_YEDEK_MS);
    for (const m of ['evet', 'Evet.', 'onaylıyorum']) s.dokum(m);
    await gec(10_000);
    expect(k.v).toBeUndefined();
    await gec(SORU_EN_COK_MS);
    expect(k.v).toBe(false);
  });

  it('satışı isteyen söz ne olursa olsun onay ya da ret sayılmaz; sonradan uzarsa ret sayılabilir', async () => {
    const { s, soyle, izle, para, defter } = kur();
    await soyle('hayır iki latte kredi kartı');
    const k = izle(s.para(SORU, true));
    await gec(1000);
    expect(k.v).toBeUndefined();
    expect(para()?.asama).toBe('birinci');
    s.vazgec();
    await gec(0);
    expect(k.v).toBe(false);
    await soyle('evet');
    const k2 = izle(s.para(SORU, true));
    await gec(OKUMA_YEDEK_MS + 500);
    expect(para()?.asama, 'sorudan önceki "evet"').toBe('birinci');
    expect(k2.v).toBeUndefined();
    expect(defter.son()!.metin).toBe('evet');
  });

  it('soruya söylenen "evet" onaydır, yeni satışa hak vermez (geç gelen döküm dahil); ret ve düzeltme yeni sözdür', async () => {
    const { s, soyle, izle, defter } = kur();
    await soyle('bir latte kredi kartı');
    expect(s.koruma.paraHakki()).toBe(true);
    const k = izle(s.para(SORU, true));
    await gec(OKUMA_YEDEK_MS + 500);
    await soyle('evet');
    await gec(IKINCI_ACILIS_MS);
    s.dokun('ikinci');
    await gec(0);
    expect(k.v).toBe(true);
    expect(s.koruma.paraHakki(), 'satış bitti, kişi yeni bir şey istemedi').toBe(false);
    // Soru dokunarak bitti, açıkken söylenen "evet"in dökümü sonra geldi
    await soyle('bir latte daha kredi kartı');
    expect(s.koruma.paraHakki()).toBe(true);
    void s.para(SORU, true);
    await gec(OKUMA_YEDEK_MS + 500);
    defter.basti();
    await gec(400);
    defter.birakti();
    s.vazgec();
    await gec(300);
    s.dokum('evet');
    await gec(SOZ_BITIS_MS + 300);
    expect(s.koruma.paraHakki(), 'geç gelen evet').toBe(false);
    void s.para(SORU, true);
    await gec(OKUMA_YEDEK_MS + 500);
    await soyle('hayır iki latte kredi kartı');
    expect(s.koruma.paraHakki(), 'düzeltme').toBe(true);
    // Soru yokken söylenen "evet" ajanın sorusunun yanıtıdır: hak verir
    await soyle('evet');
    expect(s.koruma.paraHakki()).toBe(true);
  });

  it('soruya söylenen "tamam", "olur", "al", "evet al", "evet evet" onay adımını ilerletmez ama yeni satışa da hak vermez; düzeltme verir', async () => {
    for (const soz of ['tamam', 'olur', 'al', 'evet al', 'evet evet', 'Evet, lütfen.', 'evet?', 'ok', 'yes please']) {
      const { s, soyle, izle } = kur();
      await soyle('bir latte kredi kartı');
      expect(s.koruma.paraHakki(), soz).toBe(true);
      const k = izle(s.para(SORU, true));
      await gec(OKUMA_YEDEK_MS + 500);
      await soyle(soz);
      expect(s.depo.getState().acik, soz).toMatchObject({ durum: { asama: 'birinci' } });
      s.dokun('birinci');
      await gec(IKINCI_ACILIS_MS);
      s.dokun('ikinci');
      await gec(0);
      expect(k.v, soz).toBe(true);
      expect(s.koruma.paraHakki(), soz).toBe(false);
    }
    for (const soz of ['iki olsun', 'evet ama iki latte', 'tamam bir de su al']) {
      const { s, soyle } = kur();
      await soyle('bir latte kredi kartı');
      void s.para(SORU, true);
      await gec(OKUMA_YEDEK_MS + 500);
      await soyle(soz);
      s.vazgec();
      expect(s.koruma.paraHakki(), soz).toBe(true);
    }
  });

  it('kişi değişince (kilit, çıkış) soru vazgeçilmiş olur ve önceki kişinin sözü silinir', async () => {
    const { s, soyle, izle, defter } = kur();
    await soyle('bir latte kredi kartı');
    const k = izle(s.para(SORU, true));
    await gec(OKUMA_YEDEK_MS + 200);
    s.dokun('birinci');
    endSession();
    await gec(0);
    expect(k.v).toBe(false);
    expect(defter.son()).toBeNull();
    expect(s.koruma.paraHakki(), 'sonraki kişi bir şey istemedi').toBe(false);
  });

  it('bir soru açıkken ikincisi açılmaz: ikincisi yapılmamış sayılır, ilki durur', async () => {
    const { s, izle } = kur();
    const k = izle(s.para(SORU, false));
    const k2 = izle(s.para({ ...SORU, adisyonId: 'a2' }, false));
    await gec(0);
    expect(k2.v).toBe(false);
    expect(k.v).toBeUndefined();
    expect(s.depo.getState().acik).toMatchObject({ tur: 'para', soru: { adisyonId: 'a1' } });
  });

  it('ekleme: sayım bitince yapılır; "dur" denince yapılmaz; konuşurken sayım durur, söz çıkmazsa sürer', async () => {
    const { s, soyle, izle, defter } = kur();
    const is = { baslik: { ham: 'x' }, satirlar: [] };
    await soyle('hayır masa beşe latte ekle');
    const k = izle(s.geriSayim(is));
    await gec(GERI_SAYIM_MS - 300);
    expect(k.v).toBeUndefined();
    await gec(600);
    expect(k.v).toBe(true);
    const k2 = izle(s.geriSayim(is));
    await gec(1000);
    defter.basti();
    s.basti();
    await gec(8000);
    expect(k2.v).toBeUndefined();
    defter.birakti();
    await gec(300);
    s.dokum('dur');
    await gec(0);
    expect(k2.v).toBe(false);
    await gec(1000);
    const k3 = izle(s.geriSayim(is));
    await gec(1000);
    defter.basti();
    s.basti();
    await gec(300);
    defter.birakti();
    await gec(3000);
    expect(k3.v).toBeUndefined();
    await gec(GERI_SAYIM_MS);
    expect(k3.v).toBe(true);
  });

  it('sayım düğme zaten basılıyken açılırsa beklemede başlar: kişi konuşurken ekleme yapılmaz', async () => {
    const { s, izle, defter } = kur();
    defter.basti();
    s.basti();
    await gec(100);
    const k = izle(s.geriSayim({ baslik: { ham: 'x' }, satirlar: [] }));
    await gec(GERI_SAYIM_MS * 2);
    expect(k.v).toBeUndefined();
    defter.birakti();
    await gec(300);
    s.dokum('dur');
    await gec(0);
    expect(k.v).toBe(false);
  });

  it('tek dokunuşluk soru: dokunuş yapar, ret sözü ve vazgeç kapatır, "evet" sözü yapmaz', async () => {
    const { s, soyle, izle } = kur();
    const is = { baslik: { ham: 'x' }, satirlar: [] };
    const k = izle(s.teyit(is));
    s.dokun('birinci');
    await gec(100);
    expect(k.v, 'açılır açılmaz gelen dokunuş').toBeUndefined();
    await soyle('evet');
    expect(k.v).toBeUndefined();
    s.dokun('birinci');
    await gec(0);
    expect(k.v).toBe(true);
    const k2 = izle(s.teyit(is));
    await soyle('vazgeç');
    expect(k2.v).toBe(false);
  });
});
