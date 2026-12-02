import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { isletmeLogosuVar, siteBagli, urunGorselleriAcik, yerTutucu } from '@shared/urun-karti';

const src = (p: string) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');

describe('ürün kartı: görsel alanı ve yer tutucu', () => {
  it('görsel alanı yalnız ayar açık ve site bağlıyken; listeye bağlı değil', () => {
    expect(urunGorselleriAcik(true, 'https://laffogato.net')).toBe(true);
    // Ayar kapalı ya da site bağı yok: kısa karo (bugünkü davranış)
    expect(urunGorselleriAcik(false, 'https://laffogato.net')).toBe(false);
    expect(urunGorselleriAcik(true, '')).toBe(false);
    expect(urunGorselleriAcik(true, '  ')).toBe(false);
    expect(urunGorselleriAcik(true, null)).toBe(false);
    expect(urunGorselleriAcik(true, undefined)).toBe(false);
    expect(siteBagli('https://laffogato.net')).toBe(true);
  });

  it('yer tutucu: site bağlı → logo, sitesiz → baş harf', () => {
    expect(yerTutucu('https://laffogato.net')).toBe('logo');
    expect(isletmeLogosuVar('https://laffogato.net')).toBe(true);
    expect(yerTutucu('')).toBe('bas-harf');
    expect(isletmeLogosuVar('')).toBe(false);
    expect(yerTutucu(null)).toBe('bas-harf');
  });

  it('ürün paneli: görsel alanı listede görselli ürün aramaz, logo tek bileşenden gelir', () => {
    const panel = src('src/pages/order/ProductPanel.tsx');
    // Kategori ya da arama değişince kart boyu değişmesin: görselli ürün araması kalktı
    expect(panel).not.toMatch(/list\.some\(/);
    expect(panel).toContain('urunGorselleriAcik(boot.settings.productImages, boot.integrations.laffogatoUrl)');
    expect(panel.match(/withImage=\{imagesOn\}/g)).toHaveLength(2);
    // Karo ve en çok satanlar aynı marka noktasını kullanır; L'Af'a özel ad panelde yok
    expect(panel.match(/<IsletmeLogosu/g)).toHaveLength(2);
    expect(panel).not.toMatch(/LafMark|LafTile/);
    // En çok satanlar'da logo yalnız görseller açıkken; kapalıyken baş harfler
    expect(panel).toContain('image ? <IsletmeLogosu');
  });

  it('logo bileşeni süstür ve site bağı yoksa yer tutucuya düşer', () => {
    const logo = src('src/components/IsletmeLogosu.tsx');
    expect(logo).toContain('aria-hidden="true"');
    expect(logo).toContain('isletmeLogosuVar(boot.integrations.laffogatoUrl)');
    expect(logo).toContain('<>{fallback}</>');
  });
});
