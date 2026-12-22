import { describe, expect, it } from 'vitest';
import { AYAR_FARKI_ALANLARI, ayarFarki } from '@shared/ayar-farki';
import { kipEngeliNotu } from '@shared/menu-kipi-uyumu';
import { ROLES } from '@shared/permissions';
import { profilEngeliNotu } from '@shared/profil';
import { deliveryStatus, updateStatusLabel } from '../api/_merkez';
import { ayarEksikNedeni, ayarFarkiDegeri, ayarFarkiEtiketi, ayarKasitliNedeni, gonderimEtiketi, guncellemeEtiketi, kipEngeliMetni } from '../src/lib/uzaktan-metni';

/**
 * Bulutun Türkçe kurduğu kısa etiketler ekranın dilinde (K4): metinler sunucunun kendi fonksiyonlarından alınır. Yeni bir
 * durum eklenip sözlüğe yazılmazsa İngilizcesi Türkçe kalır ve bu dosya düşer
 */
const TURKCE = /[çğıöşüÇĞİÖŞÜ]/;
const durumlar = ['guncel', 'indiriliyor', 'bekliyor', 'kuruluyor', 'deneniyor', 'geri-dondu', 'hata', 'kapali'];
const G = (ek: object) => ({ durum: 'bekliyor', mesaj: '', yeni: null, secim: null, sonKurulum: null, ...ek }) as unknown as Parameters<typeof updateStatusLabel>[0];

describe('Merkez satırının etiketleri', () => {
  const etiketler = [...durumlar.map((durum) => updateStatusLabel(G({ durum, secim: undefined }))), ...['gunsonu', 'simdi', null].map((secim) => updateStatusLabel(G({ secim })))];

  it('güncelleme durumunun her değeri çevrilir, Türkçede aynen döner', () => {
    for (const e of etiketler) {
      expect(guncellemeEtiketi(e, 'tr')).toBe(e);
      expect(guncellemeEtiketi(e, 'en'), e).not.toBe(e);
      expect(guncellemeEtiketi(e, 'en'), e).not.toMatch(TURKCE);
    }
  });

  it('gönderilen güncellemenin her adımı çevrilir; saat ve sürüm aynı kalır', () => {
    const kurulum = { hedef: 20, gonderildi: 1_700_000_000_000, build: 10, surum: '0.9.0' };
    const yeni = { build: 20, surum: '0.9.1' };
    const satirlar = [
      deliveryStatus({ ...kurulum, guncelleme: null } as never),
      deliveryStatus({ ...kurulum, build: 20, guncelleme: null } as never),
      deliveryStatus({ ...kurulum, build: 20, guncelleme: G({ durum: 'guncel', sonKurulum: 1_700_000_100_000 }) } as never),
      deliveryStatus({ ...kurulum, build: 20, surum: null, guncelleme: null } as never),
      ...durumlar.map((durum) => deliveryStatus({ ...kurulum, guncelleme: G({ durum, yeni, secim: undefined }) } as never)),
      ...['gunsonu', 'simdi', null].map((secim) => deliveryStatus({ ...kurulum, guncelleme: G({ yeni, secim }) } as never)),
    ].map((s) => s!.etiket);
    for (const e of satirlar) {
      expect(gonderimEtiketi(e, 'tr')).toBe(e);
      const ing = gonderimEtiketi(e, 'en');
      expect(ing, e).not.toBe(e);
      expect(ing, e).not.toMatch(TURKCE);
      const rakam = (s: string) => s.match(/\d+/g) ?? [];
      expect(rakam(ing), e).toEqual(rakam(e));
    }
    // Kasanın yazdığı neden veridir, aynen kalır
    expect(gonderimEtiketi('Kurulamadı: disk dolu', 'en')).toMatch(/disk dolu$/);
  });

  it('sürümün dükkâna gitmeme nedeni', () => {
    for (const e of [kipEngeliNotu('0.9.0', ['panel'], 'merkez'), kipEngeliNotu('0.9.0', ['karma'], 'merkez'), profilEngeliNotu('0.9.0', 'merkez')]) {
      expect(kipEngeliMetni(e, 'tr')).toBe(e);
      expect(kipEngeliMetni(e, 'en'), e).not.toBe(e);
      expect(kipEngeliMetni(e, 'en'), e).not.toMatch(TURKCE);
      expect(kipEngeliMetni(e, 'en')).toContain('0.9.0');
    }
  });
});

describe('"Tümü"nün ayar farkı', () => {
  it('ayarların adı, kasıtlı ve eksik nedenleri çevrilir', () => {
    const hepsi = (deger: string) => Object.fromEntries(AYAR_FARKI_ALANLARI.map((a) => [a.key, deger]));
    const f = ayarFarki([
      { id: 'a', ad: 'A', at: 1, ayarlar: hepsi('açık'), roller: ROLES.map((rol) => ({ rol, izinler: ['siparis.al', 'rapor.gor'] })) },
      { id: 'b', ad: 'B', at: 1, ayarlar: hepsi('kapalı'), roller: ROLES.map((rol) => ({ rol, izinler: ['siparis.al'] })) },
      { id: 'c', ad: 'C', at: null },
      { id: 'd', ad: 'D', at: 1 },
    ] as never);
    expect(f.farklar.length).toBe(AYAR_FARKI_ALANLARI.length + ROLES.length);
    for (const s of f.farklar) {
      expect(ayarFarkiEtiketi(s, 'tr')).toBe(s.etiket);
      expect(ayarFarkiEtiketi(s, 'en'), s.key).not.toBe(s.etiket);
      expect(ayarFarkiEtiketi(s, 'en'), s.key).not.toMatch(TURKCE);
      if (s.kasitli) expect(ayarKasitliNedeni(s.kasitli, 'en'), s.kasitli).not.toMatch(TURKCE);
      for (const v of Object.values(s.degerler)) {
        expect(ayarFarkiDegeri(v, 'tr')).toBe(v);
        expect(ayarFarkiDegeri(v, 'en'), v).not.toBe(v);
        expect(ayarFarkiDegeri(v, 'en'), v).not.toMatch(TURKCE);
      }
    }
    expect(f.eksik).toHaveLength(2);
    for (const e of f.eksik) expect(ayarEksikNedeni(e.neden, 'en'), e.neden).not.toMatch(TURKCE);
  });

  it('kişinin yazdığı değer olduğu gibi kalır', () => {
    for (const v of ['Teşekkür ederiz', '10, 20, 50', '23:30']) expect(ayarFarkiDegeri(v, 'en')).toBe(v);
  });
});
