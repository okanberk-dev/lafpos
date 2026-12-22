import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { imzaMetni, komutDogrula, type KomutTuru } from '@shared/kontrol';
import { type Harness, startApp } from './harness';

/**
 * Uzaktan'ın imzalı personel komutları kişinin dilini taşımaz (docs/07-UZAKTAN-ERISIM.md "Ekran dili"): eski kasa
 * bilmediği alanı düşürür ve imza tutmazdı. Komutun alanları, imza metni ve kasanın personel özeti sabit; dil kasada
 * (Araçlar, Yönetim › Personel) ya da panelden gelir
 */
const PIN = 'A'.repeat(344);
const veri = {
  'personel.ekle': { ad: 'Ayşe', rol: 'garson', renk: '#aabbcc', indirim: 10, pin: PIN },
  'personel.duzenle': { id: 'u1', ad: 'Ayşe', rol: 'kasiyer', aktif: true, indirim: 15 },
  'personel.pin': { id: 'u1', pin: PIN },
} as const;

describe('imzalı personel komutları', () => {
  it('alanları ve sırası sabit; fazladan `dil` düşer, imza metni aynı kalır', () => {
    const alanlar: Record<string, string[]> = {
      'personel.ekle': ['ad', 'rol', 'renk', 'indirim', 'pin'],
      'personel.duzenle': ['id', 'ad', 'rol', 'aktif', 'indirim'],
      'personel.pin': ['id', 'pin'],
    };
    for (const [tur, v] of Object.entries(veri)) {
      const d = komutDogrula(tur, v);
      const dilli = komutDogrula(tur, { dil: 'en', ...v });
      if (!d.ok || !dilli.ok) throw new Error(tur);
      expect(Object.keys(d.veri), tur).toEqual(alanlar[tur]);
      expect(JSON.stringify(dilli.veri), tur).toBe(JSON.stringify(d.veri));
    }
    const k = { id: 'k1', tur: 'personel.duzenle' as KomutTuru, veri: { id: 'u1', aktif: false }, at: 1_800_000_000_000, kim: 'sahip@ornek.test', rol: 'sahip' as const, kurulum: 'a1b2c3d4e5f6a7b8c9d0e1f2' };
    expect(imzaMetni(k).replace(/^[^:]+:v\d+:/, '')).toBe('a1b2c3d4e5f6a7b8c9d0e1f2:k1:personel.duzenle:1800000000000:sahip@ornek.test:sahip:{"id":"u1","aktif":false}');
  });
});

describe('kasanın özeti', () => {
  let h: Harness;
  beforeAll(async () => {
    h = await startApp();
  });
  afterAll(() => h.cleanup());

  it('dil seçen personel de özete dilsiz girer', async () => {
    const { kontrolDurumu } = await import('../server/sync/kontrol');
    const once = JSON.stringify(kontrolDurumu().personel);
    await h.ok('garson', 'PATCH', '/auth/me/dil', { dil: 'en' });
    const sonra = kontrolDurumu().personel;
    expect(JSON.stringify(sonra)).toBe(once);
    for (const p of sonra) expect(Object.keys(p)).toEqual(['id', 'ad', 'rol', 'renk', 'aktif', 'indirim', 'sonGiris']);
  });
});
