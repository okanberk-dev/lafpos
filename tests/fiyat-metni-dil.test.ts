import { describe, expect, it } from 'vitest';
import { cevir } from '../shared/dil';
import type { KontrolMenuKapali } from '../shared/panel-fiyat';
import { ApiError } from '../src/lib/api';
import { fiyatHatasi, kalemNedeni, kapaliNedeni, yarinEtiketi, yazilmisOlabilirDedi, yazimMesaji } from '../src/lib/fiyat-metni';
import { paketDegerHatasi } from '../src/pages/kontrol/PaketAnahtarKarti';

/**
 * Uzaktan › Menü'de panel fiyatının nedenleri, hataları ve sonuçları ekranın dilinde; paket servis anahtarının reddedilen
 * değeri de öyle (K4). Türkçede bulutun ve panelin metni aynen kalır
 */
const TURKCE = /[çğıöşüÇĞİÖŞÜ]/;
const kapali = (x: Partial<KontrolMenuKapali>): KontrolMenuKapali => ({ ok: false, neden: 'Türkçe neden', kod: 'demo', kural: 'fiyat', ...x });
const hata = (status: number, code: string, data: Record<string, unknown> = {}, ileti = 'Türkçe ileti') => new ApiError(status, ileti, code, { kural: 'fiyat', ...data });

describe('panel yolunun kapalı olma nedeni', () => {
  it.each(['panel_ulasilamadi', 'panel_yanit', 'panel_eski', 'panel_baglanti', 'panel_key_invalid', 'panel_hata', 'not_configured', 'sube_yok', 'demo'])('%s İngilizce; Türkçede aynen', (kod) => {
    const m = kapali({ kod });
    expect(kapaliNedeni(m, 'tr')).toBe('Türkçe neden');
    expect(kapaliNedeni(m, 'en')).not.toMatch(TURKCE);
  });

  it('tanınmayan kod aynen; seçilen şubesi olmayan kasanın nedeni durumuyla bulunur', () => {
    expect(kapaliNedeni(kapali({ kod: 'yeni_kod' }), 'en')).toBe('Türkçe neden');
    expect(kapaliNedeni(kapali({ kod: 'sube_yok', kural: undefined, durum: 404 }), 'en')).toBe(cevir('en', 'hata.sube_yok.404'));
  });

  it('kalemin nedenleri panelin cümlesinden', () => {
    const neden = cevir('tr', 'kontrol.fiyatNedeni.kasayaUlasmaz');
    expect(kalemNedeni(neden, 'tr')).toBe(neden);
    expect(kalemNedeni(neden, 'en')).toBe(cevir('en', 'kontrol.fiyatNedeni.kasayaUlasmaz'));
    expect(kalemNedeni('Bilinmeyen neden', 'en')).toBe('Bilinmeyen neden');
  });
});

describe('fiyat yazımının hatası', () => {
  it.each(['stale', 'site', 'rule', 'taban_etkiler', 'panel_hata', 'not_owner', 'invalid', 'duplicate'])('%s İngilizce; Türkçede panelin iletisi', (kod) => {
    expect(fiyatHatasi(hata(409, kod), 'tr')).toBe('Türkçe ileti');
    expect(fiyatHatasi(hata(409, kod), 'en')).not.toMatch(TURKCE);
  });

  it('yarım yazım ve bugünkü fiyatında tutulan şubeler İngilizcede de söylenir', () => {
    expect(fiyatHatasi(hata(409, 'stale', { kismi: true, sabitlenen: [{ ad: 'Westlands' }] }), 'en')).toBe('The M price was written but the L price wasn’t; check the current price and try L again. Westlands kept today’s price');
    expect(fiyatHatasi(hata(409, 'stale', { kismi: true }), 'tr')).toBe('Türkçe ileti');
  });

  it('kuralın bilinen cümlesi genel iletiden önce gelir', () => {
    expect(fiyatHatasi(hata(422, 'rule', {}, cevir('tr', 'kontrol.fiyatNedeni.iptalYok')), 'en')).toBe(cevir('en', 'kontrol.fiyatNedeni.iptalYok'));
  });

  it('zaman aşımı yazılmış olabileceğini kendisi söyler', () => {
    const e = hata(502, 'panel_ulasilamadi', { kural: 'fiyatZaman' });
    expect(fiyatHatasi(e, 'en')).toContain('may have been written');
    expect(yazilmisOlabilirDedi(e)).toBe(true);
    expect(yazilmisOlabilirDedi(hata(502, 'panel_ulasilamadi'))).toBe(false);
  });
});

it('başarılı yazım ve "yarın 05:00" ekranın dilinde', () => {
  expect(yazimMesaji({ mesaj: 'Fiyat yazıldı', degisti: true }, 'tr')).toBe('Fiyat yazıldı');
  expect(yazimMesaji({ mesaj: 'Fiyat yazıldı', degisti: true }, 'en')).toBe('Price written');
  const menu = { yarin0500: '2026-12-04T02:00:00.000Z', yarin0500Etiket: 'Yarın 05:00 (4 Ara)' };
  expect(yarinEtiketi(menu, 'tr')).toBe('Yarın 05:00 (4 Ara)');
  expect(yarinEtiketi(menu, 'en')).toBe('Tomorrow 05:00 (4 Dec)');
  expect(yarinEtiketi({ ...menu, yarin0500Etiket: 'Bugün 05:00 (4 Ara)' }, 'en')).toBe('Today 05:00 (4 Dec)');
});

it('paket servis anahtarının reddedilen değeri: neden alan kuralından, ekranın dilinde', () => {
  const degerler = { GETIR_API_URL: 'adres değil', GETIR_APP_SECRET_KEY: null };
  expect(paketDegerHatasi(degerler, 'tr')).toBeNull();
  const en = paketDegerHatasi(degerler, 'en');
  expect(en).toBeTruthy();
  expect(en).not.toMatch(TURKCE);
  expect(paketDegerHatasi({ GETIR_API_URL: 'https://ornek.com' }, 'en')).toBeNull();
});
