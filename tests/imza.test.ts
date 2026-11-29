import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { ASILPOS_IMZA, ASILPOS_ISARET } from '../src/lib/imza';

/**
 * Asil Pos imzası (sahibin isteği, 29 Kas 2026): müşteriye görünen ekranlarda küçük işaret ve soluk "Asil Pos ·
 * asilpos.com". Kalıcıdır: bir ayara bağlı çizilmez, yönetimde seçeneği yoktur
 */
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

  it('müşteri ekranında her temada ve her görünümde, ayara bağlı olmadan çizilir', () => {
    const view = read('src/components/display/CustomerDisplayView.tsx');
    // Ekranın kendi bileşeninde (alt bileşenlerde değil): kök kabın son çocuğu, koşulsuz; soluk yazı temanın tonunda
    const govde = view.slice(view.indexOf('export function CustomerDisplayView('), view.indexOf('\nfunction PanelRow('));
    expect(view.match(/<AsilPosImza\b/g)?.length, 'tek yerde').toBe(1);
    expect(govde).toMatch(/<p className="[^"]*text-\[var\(--d-mute\)\][^"]*">\n {8}<AsilPosImza \/>\n {6}<\/p>\n {4}<\/div>\n {2}\);\n\}\s*$/);
    // Ayar değil: müşteri ekranının yönetimdeki formunda alanı yok
    expect(read('src/pages/admin/DisplayAdmin.tsx')).not.toMatch(/imza/i);
  });

  it('çağrı ekranında saatin altında', () => {
    const board = read('src/pages/PickupBoardPage.tsx');
    expect(board).toMatch(/\{fmtTime\(now\)\}<\/span>\n[^\n]*\n\s*<AsilPosImza className="[^"]*text-muted[^"]*" \/>/);
  });
});
