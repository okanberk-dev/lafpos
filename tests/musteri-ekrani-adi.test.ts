import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { en } from '../shared/dil/en';
import { tr } from '../shared/dil/tr';

const root = join(__dirname, '..');
const read = (p: string) => readFileSync(join(root, p), 'utf8');
// İstemci modülü sunucu tsconfig'inde çözülmez (DOM yok): yol çalışma anında
const display = () =>
  import(/* @vite-ignore */ join(root, 'src/lib/display.ts')) as Promise<{
    EKRAN_ADLARI: readonly string[];
    musteriEkraniYolu: (code: string) => string;
    musteriPencereAdi: (code: string) => string;
    hatirlananEkranAdi: () => string;
  }>;

/**
 * Müşteri ekranına ad seçimi (sahibin onayı, 14 Aralık 2026): her cihaz `kasa` adlı tek ekrana yansıyordu; ikinci kasa
 * aynı ekranı eziyordu. Tablet ve telefon "Kasa" ya da "Kasa 2"yi seçer; kasa bilgisayarı ikinci monitörüne (`?ekran=kasa`)
 * yansıtmaya devam eder, seçici orada yok
 */
describe('Müşteri ekranı adı', () => {
  it('iki ad: kasa ve kasa-2; sunucunun ad kuralına uyar', async () => {
    const { EKRAN_ADLARI } = await display();
    expect([...EKRAN_ADLARI]).toEqual(['kasa', 'kasa-2']);
    for (const ad of EKRAN_ADLARI) expect(ad).toMatch(/^[a-z0-9-]{1,24}$/);
  });

  it('ekranın adresi seçilen adla; varsayılan kasa', async () => {
    const { musteriEkraniYolu } = await display();
    expect(musteriEkraniYolu('kasa')).toBe('/musteri-ekrani?ekran=kasa');
    expect(musteriEkraniYolu('kasa-2')).toBe('/musteri-ekrani?ekran=kasa-2');
    expect(musteriEkraniYolu('')).toBe('/musteri-ekrani?ekran=kasa');
  });

  it('pencere seçiciyi yalnız yansıtma açıkken ve kasa bilgisayarı dışında gösterir; adres seçilen adla açılır', () => {
    const page = read('src/pages/order/OrderPage.tsx');
    expect(page).toContain('<Segmented<EkranAdi>');
    // Her ekranın kendi penceresi: aynı cihazda Kasa 2'yi açmak açık duran Kasa penceresini Kasa 2'ye çevirmez
    expect(page).toContain('window.open(appUrl(musteriEkraniYolu(displayCode)), musteriPencereAdi(displayCode))');
    // Yansıtma kapatılıp açılınca son seçilen ad geri gelir (ikinci kasa her seferinde yeniden seçmez)
    expect(page).toContain("setDisplayCode(v ? hatirlananEkranAdi() : '')");
    expect(read('src/lib/display.ts')).toMatch(/export const KASA_PC\b/);
  });

  it('pencere adı ekranın adıyla; hatırlanan ad yoksa kasa', async () => {
    const { musteriPencereAdi, hatirlananEkranAdi } = await display();
    expect(musteriPencereAdi('kasa')).toBe('asilpos-musteri');
    expect(musteriPencereAdi('')).toBe('asilpos-musteri');
    expect(musteriPencereAdi('kasa-2')).toBe('asilpos-musteri-kasa-2');
    expect(hatirlananEkranAdi()).toBe('kasa');
  });

  it('yönetimdeki müşteri ekranı yönergesi ikinci kasanın ekranını anlatır', () => {
    const admin = read('src/pages/admin/DisplayAdmin.tsx');
    expect(admin).not.toContain('Şimdilik bir kasa bir müşteri ekranına yansır');
    expect(admin).toContain("t('musteriEkrani.adminIkinci')");
    expect(admin).toContain("musteriEkraniYolu('kasa-2')");
  });

  it('metinler sözlükte, iki dilde', () => {
    const keys = Object.keys(tr).filter((k) => k.startsWith('musteriEkrani.'));
    expect(keys.length).toBeGreaterThanOrEqual(4);
    for (const k of keys) expect(en, k).toHaveProperty(k);
  });
});
