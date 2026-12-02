import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { createElement, type FC } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { isletmeLogosuVar, siteBagli, urunGorselleriAcik, yerTutucu } from '@shared/urun-karti';

// Bileşen gerçekten çizilir: site bağı useBoot'tan gelir, testte değiştirilir
let siteUrl = '';
vi.mock('../src/lib/boot', () => ({ useBoot: () => ({ integrations: { laffogatoUrl: siteUrl } }) }));

// Bileşen (.tsx) yol değişkeniyle yüklenir: testlerin tsconfig'i (sunucu) JSX derlemez, vitest çizer
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const load = (p: string): Promise<any> => import(/* @vite-ignore */ join(__dirname, '..', p));
const { IsletmeLogosu } = (await load('src/components/IsletmeLogosu.tsx')) as { IsletmeLogosu: FC<Record<string, unknown>> };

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

  describe('IsletmeLogosu çizimi', () => {
    beforeEach(() => {
      siteUrl = '';
    });
    const html = () => renderToStaticMarkup(createElement(IsletmeLogosu, { tone: '#c08040', className: 'h-10', fallback: createElement('b', null, 'BH') }));

    it('site bağlı: süs olan logo çizilir, baş harfler çizilmez', () => {
      siteUrl = 'https://laffogato.net';
      const out = html();
      expect(out).toContain('<svg');
      expect(out).toContain('aria-hidden="true"');
      expect(out).not.toContain('BH');
    });

    it('sitesiz (satılan kasa): logo çizilmez, çağıranın baş harfleri çizilir', () => {
      siteUrl = '';
      const out = html();
      expect(out).not.toContain('<svg');
      expect(out).toContain('<b>BH</b>');
    });

    it('sitesiz ve yedeksiz: hiçbir şey çizilmez', () => {
      expect(renderToStaticMarkup(createElement(IsletmeLogosu, {}))).toBe('');
    });
  });
});
