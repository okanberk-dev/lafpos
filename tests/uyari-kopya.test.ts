import { readFileSync } from 'node:fs';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cihazAdi, ekranYolu, kopyaMetni, type UyariBilgisi } from '@shared/uyari-kopya';
import { uyariBaglaminiKur, uyariKopyasi } from '../src/lib/uyari-baglami';

/**
 * Uyarının Kopyala'sı (shared/uyari-kopya.ts): sahibin geliştiriciye gönderdiği satırlar. Yalnız sabit başlıklar ve izinli
 * alanlar; ad, tutar, adres, anahtar ve hatanın ham iletisi hiçbir alandan geçemez
 */
const AN = Date.parse('2026-12-28T11:32:00Z');
const TAM: UyariBilgisi = {
  kod: 'K-301', kayit: 4839, at: AN, yol: '/adisyon/01MAXKIMLIK?q=Ayse', surum: '0.136.0', commit: 'a1b2c3d4e5f6', sube: 'Ornek Sube', tarayici: 'Mozilla/5.0 (Linux; Android 14; SM-X200) AppleWebKit/537.36 Chrome/130.0 Safari/537.36',
  rol: 'kasiyer', adisyonNo: 47, zNo: 12, isGunu: '2026-12-28', yazarkasa: 'pavo', durum: 500, panelKodu: 'P-101',
};
afterEach(() => {
  vi.unstubAllGlobals();
  uyariBaglaminiKur(() => ({ rol: null, sube: null }));
});

describe('metin', () => {
  it('altın metin: alanlar bu sırada ve bu başlıklarla', () => {
    expect(kopyaMetni(TAM)).toBe(
      [
        'AsilPOS uyarısı',
        'K-301 · Ödeme cihazda alındı, adisyona yazılamadı',
        'Kayıt no: 4839',
        'Ekran: /adisyon/…',
        `Saat: ${kopyaMetni({ kod: 'K-301', at: AN }).split('Saat: ')[1]}`,
        'Sürüm: 0.136.0 (a1b2c3d)',
        'Şube: Ornek Sube',
        'Cihaz: Android tablet · Chrome',
        'Kişi: Kasiyer / Barista',
        'Adisyon no: 47',
        'Z no: 12',
        'İş günü: 2026-12-28',
        'Yazarkasa: Pavo',
        'HTTP: 500',
        'Panel: P-101',
      ].join('\n'),
    );
    expect(kopyaMetni({ kod: 'U-105', at: AN, uzaktan: true })).toMatch(/^AsilPOS Uzaktan uyarısı\nU-105 · .+\nSaat: \S.+$/);
    // Bilinmeyen satır boş başlık olarak kalmaz
    expect(kopyaMetni({ kod: 'K-201', at: AN }).split('\n')).toHaveLength(3);
  });

  it('hiçbir alandan serbest metin, adres ya da anahtar geçmez', () => {
    const kotu = ['Ayşe Yılmaz 0532 000 00 00', 'http://10.0.0.5:4100', '10.0.0.5', 'Bearer abc.def', "TypeError: x is not a function", '250,00 ₺', '<b>x</b>', 'a\nKayıt no: 1', 'C:\\veri\\kasa.db', '01MAXKIMLIK'];
    const temiz = kopyaMetni({ kod: 'K-900', at: AN });
    for (const k of kotu) {
      const v = k as never;
      const metin = kopyaMetni({ kod: 'K-900', at: AN, kayit: v, surum: v, commit: v, tarayici: k, rol: v, adisyonNo: v, zNo: v, isGunu: v, yazarkasa: v, durum: v, panelKodu: k });
      expect(metin, k).toBe(temiz);
      expect(kopyaMetni({ kod: 'K-900', at: AN, yol: `/adisyon/${k}` })).toBe(kopyaMetni({ kod: 'K-900', at: AN, yol: '/adisyon/x/y/z' }).replace('/…/…/…', '/…'.repeat(k.split(/[?#]/)[0]!.split('/').filter(Boolean).length)));
    }
    for (const sube of ['Ayşe 0532 000', 'ornek.example.com', 'http://ornek', 'x'.repeat(41), 'Şube\nPIN: 1']) expect(kopyaMetni({ kod: 'K-900', at: AN, sube })).toBe(temiz);
    // Yabancı ad `Object.prototype`tan okunmaz
    expect(kopyaMetni({ kod: 'K-900', at: AN, rol: 'constructor' as never, yazarkasa: 'toString' as never })).toBe(temiz);
    expect(kopyaMetni({ kod: 'bilinmeyen' as never, at: AN }).split('\n')[1]).toBe('K-900');
  });

  it('ekranın bağlamı: bildirimin metni gibi fazla alan geçmez; geçmiş uyarıda kişi, başka cihazınkinde cihaz yazmaz', () => {
    vi.stubGlobal('location', { hostname: '10.0.0.5', pathname: '/kasa/Ayse' });
    vi.stubGlobal('navigator', { userAgent: TAM.tarayici });
    uyariBaglaminiKur(() => ({ rol: 'patron', sube: 'Ornek Sube' }));
    const canli = uyariKopyasi({ kod: 'K-900', kayit: 3, text: 'Ayşe 250 ₺' } as never);
    expect(canli).not.toMatch(/Ayşe|Ayse|250/);
    expect(canli).toMatch(/Ekran: \/kasa\/…/);
    expect(canli).toMatch(/Kişi: /);
    const eski = uyariKopyasi({ kod: 'K-900', at: AN, yol: null, gecmis: 'bu-cihaz', surum: '0.135.0' });
    expect(eski).toMatch(/Sürüm: 0\.135\.0\n/);
    expect(eski).toMatch(/Cihaz: Android tablet/);
    expect(eski).not.toMatch(/Kişi: |Ekran: /);
    expect(uyariKopyasi({ kod: 'K-900', at: AN, yol: null, gecmis: 'baska' })).not.toMatch(/Cihaz: |Kişi: |Sürüm: /);
  });

  it('cihaz adı yalnız bilinen adlardan kurulur', () => {
    expect(cihazAdi('Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) Version/18.0 Mobile Safari/604.1')).toBe('iPhone · Safari');
    expect(cihazAdi('Mozilla/5.0 (Windows NT 10.0) Chrome/130 Safari/537 Edg/130')).toBe('Windows · Edge');
    expect(cihazAdi('gizli-istemci 1.0')).toBeNull();
  });
});

describe('bilinen ekran adları', () => {
  it('App.tsx’in bütün yolları ve yönetim bölümleri tanınır; yeni ekran shared/uyari-kopya.ts’e eklenir', () => {
    const app = readFileSync(new URL('../src/App.tsx', import.meta.url), 'utf8');
    const yollar = [...app.matchAll(/<Route path="([^"*:]+)/g), ...app.matchAll(/pathname(?:\.startsWith\(| === )'(\/[a-z-]+)'/g)].map((m) => m[1]!.replace(/\/$/, '')).filter(Boolean);
    expect(yollar.length).toBeGreaterThan(12);
    const bolumler = readFileSync(new URL('../src/components/admin/sections.ts', import.meta.url), 'utf8');
    const adlar = [...bolumler.matchAll(/ to: '(\/[^'#?]+)/g)].map((m) => m[1]!);
    expect(adlar.length).toBeGreaterThan(12);
    for (const yol of [...yollar, ...adlar]) expect(ekranYolu(yol), yol).toBe(yol);
    expect(ekranYolu('/yonetim/menu/01MAX')).toBe('/yonetim/menu/…');
    expect(ekranYolu(null)).toBeNull();
  });
});
