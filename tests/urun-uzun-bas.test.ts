import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { en } from '../shared/dil/en';
import { TUKENDI_KASA } from '../shared/eski-adlar';
import { tr } from '../shared/dil/tr';
import { UZUN_BASIS_MS, uzunBasis } from '../src/lib/uzunBasis';

const root = join(__dirname, '..');
const read = (p: string) => readFileSync(join(root, p), 'utf8');

/** Olay taklidi: denetleyici yalnız bu alanları okur */
const ev = (o: { button?: number; x?: number; y?: number } = {}) => ({ button: o.button ?? 0, clientX: o.x ?? 10, clientY: o.y ?? 10, preventDefault: vi.fn(), stopPropagation: vi.fn() });

describe('Uzun basış denetleyicisi', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('yarım saniyeyi aşan basış bir kez çağırır; ardından gelen tıklama yutulur, bir sonraki tıklama yutulmaz', () => {
    const onLong = vi.fn();
    const u = uzunBasis(onLong);
    u.down(ev());
    vi.advanceTimersByTime(UZUN_BASIS_MS - 1);
    expect(onLong).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(onLong).toHaveBeenCalledTimes(1);
    u.up();
    const click = ev();
    expect(u.click(click)).toBe(true);
    expect(click.preventDefault).toHaveBeenCalled();
    expect(click.stopPropagation).toHaveBeenCalled();
    // Kısa dokunuş: ürün eklenir (tıklama geçer)
    u.down(ev());
    vi.advanceTimersByTime(200);
    u.up();
    expect(u.click(ev())).toBe(false);
    expect(onLong).toHaveBeenCalledTimes(1);
  });

  it('parmak kayarsa (ızgarayı kaydırma), sağ tuşla basışta ya da iptalde çağırmaz', () => {
    const onLong = vi.fn();
    const u = uzunBasis(onLong);
    u.down(ev({ x: 10, y: 10 }));
    u.move(ev({ x: 10, y: 30 }));
    vi.advanceTimersByTime(UZUN_BASIS_MS * 2);
    u.down(ev({ button: 2 }));
    vi.advanceTimersByTime(UZUN_BASIS_MS * 2);
    u.down(ev());
    u.cancel();
    vi.advanceTimersByTime(UZUN_BASIS_MS * 2);
    expect(onLong).not.toHaveBeenCalled();
    // Küçük titreme basışı bozmaz
    u.down(ev({ x: 10, y: 10 }));
    u.move(ev({ x: 13, y: 12 }));
    vi.advanceTimersByTime(UZUN_BASIS_MS);
    expect(onLong).toHaveBeenCalledTimes(1);
  });

  it('bağlam menüsü (farede sağ tık, dokunmatikte basılı tutma) aynı pencereyi açar; uzun basış zaten açtıysa ikinci kez açmaz', () => {
    const onLong = vi.fn();
    const u = uzunBasis(onLong);
    const menu = ev();
    u.contextMenu(menu);
    expect(menu.preventDefault).toHaveBeenCalled();
    expect(onLong).toHaveBeenCalledTimes(1);
    u.down(ev());
    vi.advanceTimersByTime(UZUN_BASIS_MS);
    u.contextMenu(ev());
    expect(onLong).toHaveBeenCalledTimes(2);
  });

  it('sağ tıktan sonra klavyeyle (Enter, boşluk) gelen tıklama yutulmaz: sağ tıkın ardından fare tıklaması gelmez', () => {
    const u = uzunBasis(vi.fn());
    u.contextMenu(ev());
    // Klavyenin tıklamasında `detail` 0; parmağın ya da farenin tıklamasında 1 ve üstü
    expect(u.click({ ...ev(), detail: 0 })).toBe(false);
    // Dokunmatikte basılı tutma: süre dolar, bağlam menüsü de gelir; parmağı kaldırınca gelen tıklama yutulur
    u.down(ev());
    vi.advanceTimersByTime(UZUN_BASIS_MS);
    u.contextMenu(ev());
    u.up();
    expect(u.click({ ...ev(), detail: 1 })).toBe(true);
  });
});

describe('Ürün kartına uzun basınca Tükendi / Satışa aç', () => {
  it('satıştaki ürün tükendi işaretlenir; tükenen satışa açılır; sitenin kapattığını yalnız menü yetkisi olan açar', async () => {
    // .tsx sunucu tsconfig'inde çözülmez (jsx yok): yol çalışma anında
    const { urunDurumEylemi } = (await import(/* @vite-ignore */ join(root, 'src/components/SoldOutDialog.tsx'))) as { urunDurumEylemi: (p: { active: boolean; soldOutBy: string | null }, manager: boolean) => string };
    expect(urunDurumEylemi({ active: true, soldOutBy: null }, false)).toBe('tukendi');
    expect(urunDurumEylemi({ active: false, soldOutBy: TUKENDI_KASA }, false)).toBe('satisaAc');
    expect(urunDurumEylemi({ active: false, soldOutBy: null }, false)).toBe('satisaAc');
    expect(urunDurumEylemi({ active: false, soldOutBy: 'site' }, false)).toBe('yoneticiAcar');
    expect(urunDurumEylemi({ active: false, soldOutBy: 'site' }, true)).toBe('satisaAc');
  });

  it('kart uzun basışı yalnız tükendi yetkisi olana açar; pencere aynı uçla ve aynı bildirimle yazar', () => {
    const panel = read('src/pages/order/ProductPanel.tsx');
    expect(panel).toMatch(/can\('urun\.tukendi'\) \|\| can\('menu\.yonet'\)/);
    expect(panel).toContain('useUzunBasis(');
    // Tükenen kartın düğmeleri kapalı: basış kartın kendisine düşsün (kapalı düğme olay göndermez)
    expect(panel).toContain('[&_button]:pointer-events-none');
    const dialog = read('src/components/SoldOutDialog.tsx');
    expect(dialog).toContain('export function ProductAvailabilityDialog');
    expect(dialog.match(/\/sync\/products\/\$\{id\}\/availability/g)).toHaveLength(1);
  });

  it('pencerenin metinleri sözlükte, iki dilde', () => {
    const keys = Object.keys(tr).filter((k) => k.startsWith('urunDurum.'));
    expect(keys.length).toBeGreaterThanOrEqual(6);
    for (const k of keys) expect(en, k).toHaveProperty(k);
    expect(tr['urunDurum.tukendiIsaretle' as keyof typeof tr]).toBe('Tükendi işaretle');
    expect(tr['urunDurum.satisaAc' as keyof typeof tr]).toBe('Satışa aç');
  });
});
