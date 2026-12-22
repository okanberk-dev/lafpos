import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { type FC, createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import type { CustomerDisplaySettings, CustomerDisplayTheme, DisplayStateDTO } from '@shared/types';
import { ASILPOS_IMZA, ASILPOS_ISARET } from '../src/lib/imza';

/**
 * Asil Pos imzası (sahibin isteği, 22 Ara 2026: "değişse de sağ alt köşede asilpos yazsın ve logo ile asilpos com yazsın"):
 * müşteri ekranının sağ alt köşesinde her kasada, her temada ve her durumda noktalı A, "Asil Pos" ve "asilpos.com". Önceki
 * soluk ve işaretsiz filigranın yerine geçer. Kalıcıdır: ayara bağlı çizilmez, adres parametresiyle gizlenemez. Çağrı
 * ekranında saatin altındaki imza yerinde
 */
// Değişkenle: sunucu tsconfig'i (jsx yok) .tsx'i çözmeye kalkmaz
const EKRAN = '../src/components/display/CustomerDisplayView';
const read = (p: string) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');

describe('Asil Pos imzası', () => {
  it('metin ürünün adı ve adresi; işaret nokta matrisli A, çizgisi üç turuncu nokta', () => {
    expect(ASILPOS_IMZA).toBe('Asil Pos · asilpos.com');
    expect(ASILPOS_ISARET).toHaveLength(34);
    expect(ASILPOS_ISARET.filter((d) => d[2]).map(([x, y]) => `${x},${y}`)).toEqual(['14,22', '18,22', '22,22']);
    // İşaret karesinin içinde ve dikey eksende simetrik
    for (const [x, y] of ASILPOS_ISARET) {
      expect(x >= 2 && x <= 34 && y >= 2 && y <= 34, `${x},${y}`).toBe(true);
      expect(ASILPOS_ISARET.some(([a, b]) => a === 36 - x && b === y), `ayna ${x},${y}`).toBe(true);
    }
    const imza = read('src/components/AsilPosImza.tsx');
    // İşaret tek kaynak (AsilPosLogo: imza, Uzaktan'ın menü başı, giriş, İndir ve Merkez aynı bileşeni çizer)
    const logo = read('src/components/AsilPosLogo.tsx');
    expect(logo).toContain("fill={bar ? 'var(--admin-primary)' : 'currentColor'}");
    expect(logo).toContain('ASILPOS_ISARET.map(');
    expect(logo).toContain('aria-hidden="true"');
    expect(imza).toContain('<AsilPosIsaret ');
    expect(imza).toContain('{ASILPOS_IMZA}');
    expect(imza).not.toContain('<svg');
  });

  const TEMALAR: CustomerDisplayTheme[] = ['gece', 'porselen', 'yesil'];
  const DURUMLAR: Record<string, DisplayStateDTO> = {
    karsilama: { kind: 'idle', at: 0 },
    siparis: { kind: 'order', at: 1, label: 'Satış #1', lines: [{ name: 'Yastık', size: null, qty: 1, options: '', total: 100 }], discount: 0, service: 0, total: 100, paid: 0, due: 100 },
    odeme: { kind: 'order', at: 1, label: 'Satış #1', lines: [{ name: 'Yastık', size: null, qty: 1, options: '', total: 100 }], discount: 0, service: 0, total: 100, paid: 40, due: 60 },
    tesekkur: { kind: 'thanks', at: 1, total: 100 },
    numara: { kind: 'thanks', at: 1, total: 100, call: 'No 34' },
  };

  it('müşteri ekranının her temasında, her durumunda ve görselin üstünde tam bir kez; siteye bağlı kafede de', async () => {
    const { CustomerDisplayView, DISPLAY_DEFAULTS } = (await import(EKRAN)) as { CustomerDisplayView: FC<Record<string, unknown>>; DISPLAY_DEFAULTS: CustomerDisplaySettings };
    const imzalar = new Set<string>();
    for (const theme of TEMALAR)
      for (const logo of [true, false])
        for (const images of [[], ['/gorsel']])
          for (const [ad, state] of Object.entries(DURUMLAR)) {
            // Kapatmayı deneyen bilinmeyen alanlar da bir şey değiştirmez
            const config = { ...DISPLAY_DEFAULTS, theme, welcomeMark: false, imza: false, showSignature: false };
            const html = renderToStaticMarkup(createElement(CustomerDisplayView, { state, config, businessName: 'Ornek Magaza', now: 0, logo, images }));
            const yer = `${theme} ${ad} logo=${logo} görsel=${images.length}`;
            const bulunan = html.match(/<p data-asilpos-imza="".*?<\/p>/g) ?? [];
            expect(bulunan, yer).toHaveLength(1);
            // Kabın son öğesi: hiçbir şey üstüne çizilmez
            expect(html.endsWith(`${bulunan[0]}</div>`), yer).toBe(true);
            imzalar.add(bulunan[0]!);
          }
    expect(imzalar.size, 'her yerde aynı imza').toBe(1);
    const [imza] = [...imzalar];
    expect(imza).toContain('<b>Asil Pos</b> <span>asilpos.com</span>');
    expect(imza!.match(/<circle/g)).toHaveLength(ASILPOS_ISARET.length);
    expect(imza).not.toMatch(/opacity|\bhidden\b(?!=)|style=/);
  });

  it('kafede çağrı numaralı teşekkürün ölçüleri aynı; alçak ekranda yalnız imzanın sütununa uzanan uzun masa adı küçülür', async () => {
    const { CustomerDisplayView, DISPLAY_DEFAULTS } = (await import(EKRAN)) as { CustomerDisplayView: FC<Record<string, unknown>>; DISPLAY_DEFAULTS: CustomerDisplaySettings };
    const kuculur = (call: string, logo: boolean) =>
      renderToStaticMarkup(createElement(CustomerDisplayView, { state: { kind: 'thanks', at: 1, total: 100, call }, config: DISPLAY_DEFAULTS, businessName: 'Ornek', now: 0, logo })).includes('36rem&lt;=height&lt;44rem');
    expect(['No 34', 'Masa 12', 'Masa Bahçe 12'].map((c) => kuculur(c, true))).toEqual([false, false, true]);
    expect(['No 34', 'Masa 12'].map((c) => kuculur(c, false))).toEqual([true, true]);
  });

  it('ayarı yok: bileşen koşulsuz ve seçeneksiz çizilir, sayfa parametre okumaz, sunucu alan tanımaz', () => {
    const view = read('src/components/display/CustomerDisplayView.tsx');
    expect(view.match(/<KoseImzasi\b/g)).toHaveLength(1);
    expect(view).toMatch(/\n {6}<KoseImzasi \/>\n {4}<\/div>\n {2}\);/);
    const sayfa = read('src/pages/CustomerDisplayPage.tsx');
    expect([...sayfa.matchAll(/params\.get\('([^']+)'\)/g)].map((m) => m[1]).sort()).toEqual(['ekran', 'tema']);
    expect(sayfa).not.toMatch(/imza/i);
    // Yönetimde yalnız kalıcı olduğunu söyleyen cümle ve ortadaki işaretin anahtarı; imzanın anahtarı yok
    const admin = read('src/pages/admin/DisplayAdmin.tsx');
    expect(admin).toContain("t('musteriEkrani.asilpos.kalici')");
    expect(admin).not.toMatch(/KoseImzasi|<Toggle[^>]*imza/i);
  });

  it('okunur: 1280 pikselde 17 px, en küçük kapta 14 px; yazı ve adres zeminde en az 4.5:1; sekme zemin renginde ve opak', async () => {
    const css = read('src/styles/musteri-ekrani.css');
    expect([...css.matchAll(/--d-imza: (\d+)px/g)].map((m) => Number(m[1]))).toEqual([17, 23, 14, 14]);
    const kural = css.slice(css.indexOf('\n.d-imza {'), css.indexOf('}', css.indexOf('\n.d-imza {')));
    expect(kural).toContain('background: var(--d-bg);');
    expect(kural).toContain('z-index: 5;');
    expect(kural).not.toMatch(/opacity|display: none/);
    const palet = read('src/components/display/CustomerDisplayView.tsx');
    const kanal = (hex: string) => [1, 3, 5].map((i) => Number.parseInt(hex.slice(i, i + 2), 16));
    const parlaklik = (rgb: number[]) => {
      const [r, g, b] = rgb.map((v) => (v / 255 <= 0.04045 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4));
      return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
    };
    for (const tema of TEMALAR) {
      const blok = palet.slice(palet.indexOf(`  ${tema}: {`), palet.indexOf('  },', palet.indexOf(`  ${tema}: {`)));
      const deger = (k: string) => blok.match(new RegExp(`'--${k}': '([^']+)'`))![1]!;
      const zemin = kanal(deger('d-bg'));
      const renk = (v: string) => {
        const m = /^rgb\((\d+) (\d+) (\d+) \/ ([\d.]+)\)$/.exec(v);
        return m ? [1, 2, 3].map((i) => Number(m[i]) * Number(m[4]) + zemin[i - 1]! * (1 - Number(m[4]))) : kanal(v);
      };
      for (const k of ['d-text', 'd-soft']) {
        const [a, b] = [parlaklik(renk(deger(k))), parlaklik(zemin)].sort((x, y) => y - x);
        expect((a! + 0.05) / (b! + 0.05), `${tema} ${k}`).toBeGreaterThanOrEqual(4.5);
      }
    }
  });

  it('sitesiz kasanın girişinde aynı imza; siteye bağlı girişte yok', () => {
    const giris = read('src/pages/LoginPage.tsx');
    expect(giris).toContain('{sitesiz && <KoseImzasi />}');
    expect(giris).toContain('const sitesiz = sitesizSayfa();');
  });

  it('kâğıda basılmaz', () => {
    expect(read('src/lib/print.tsx')).not.toMatch(/KoseImzasi|AsilPosImza|ASILPOS_IMZA/);
  });

  it('çağrı ekranında saatin altında', () => {
    const board = read('src/pages/PickupBoardPage.tsx');
    expect(board).toMatch(/\{fmtTime\(now\)\}<\/span>\n[^\n]*\n\s*<AsilPosImza className="[^"]*text-muted[^"]*" \/>/);
  });
});
