import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { IKIZ_DUZELTME_YALNIZ_SAHIP, KASA_URUNU_YALNIZ_SAHIP, KOMUT_TURLERI, KONTROL_SURUM, type KontrolDurumu, type KontrolPaneli, type UyeRolu } from '../shared/kontrol';
import { IKIZ_ISTASYON_NOTU, IKIZ_PLATFORM_NOTU, type IkizSatiri } from '../shared/menu-ikiz';
import type { BootstrapDTO } from '../shared/types';
import { ikizDuzeltmeNedeni, ikizIstasyonDuzeltmesi, ikizPlatformDuzeltmesi, urunDuzenlemesi } from '../src/pages/kontrol/yardimci';

/**
 * Uzaktan'ın ikiz kartındaki satır düzeltmeleri ve ürün düzenleme penceresinin fiş yeri (0.42.0): eski kasada düğme yok
 * (bulut da reddeder), yalnız sahip, düzeltmenin hedefi yerel kopyanın fişinin bugün düştüğü yer
 */
const YENI: KontrolDurumu = { v: KONTROL_SURUM, at: 1, acik: true, turler: [...KOMUT_TURLERI], anahtar: 'x', personel: [], roller: [], servisModu: 'masa', urunIstasyon: true };
const ESKI: KontrolDurumu = { ...YENI, turler: KOMUT_TURLERI.filter((t) => t !== 'platform.ikiz'), urunIstasyon: undefined };
const panel = (rol: UyeRolu, durum: KontrolDurumu, over: Partial<KontrolPaneli> = {}) => ({ ben: { eposta: 'uye@ornek.test', rol }, durum, demo: false, ...over });

const boot = (o: { yYer?: string | null; yKat?: string | null; dYer?: string | null; dKat?: string | null }): Pick<BootstrapDTO, 'products' | 'categories' | 'stations'> =>
  ({
    stations: [
      { id: 'bar', name: 'Bar', kind: 'bar', color: '#000000' },
      { id: 'mutfak', name: 'Mutfak', kind: 'mutfak', color: '#000000' },
    ],
    categories: [
      { id: 'cy', stationId: o.yKat ?? null },
      { id: 'cd', stationId: o.dKat ?? null },
    ],
    products: [
      { id: 'y1', categoryId: 'cy', stationId: o.yYer ?? null },
      { id: 's1', categoryId: 'cd', stationId: o.dYer ?? null },
    ],
  }) as unknown as Pick<BootstrapDTO, 'products' | 'categories' | 'stations'>;
const satir = (uyari?: string): Pick<IkizSatiri, 'yerelId' | 'ikizId' | 'uyari'> => ({ yerelId: 'y1', ikizId: 's1', ...(uyari ? { uyari } : {}) });
const ISTASYON = `${IKIZ_ISTASYON_NOTU}: kasada “Mutfak”, siteli kopyada “Bar”`;
const PLATFORM = `${IKIZ_PLATFORM_NOTU}: platform siparişi gizli yerel kopyaya düşer`;

describe('ikiz kartının satır düzeltmeleri', () => {
  it('eski kasada düğmeler yok; yeni kasada sahip için açık, yönetici ve örnek görünümde nedenle kapalı', () => {
    expect(ikizDuzeltmeNedeni(panel('sahip', ESKI))).toEqual({});
    expect(ikizDuzeltmeNedeni(panel('sahip', YENI))).toEqual({ istasyon: null, platform: null });
    expect(ikizDuzeltmeNedeni(panel('yonetici', YENI))).toEqual({ istasyon: KASA_URUNU_YALNIZ_SAHIP, platform: IKIZ_DUZELTME_YALNIZ_SAHIP });
    expect(ikizDuzeltmeNedeni(panel('sahip', YENI, { demo: true })).platform).toBe('Örnek görünüm: işlem gönderilmez');
    // Bekleyen ikiz isteği varken (kuru çalıştırma sırada) düzeltme beklenir
    expect(ikizDuzeltmeNedeni({ ...panel('sahip', YENI), bekleyen: [{ tur: 'menu.ikiz' }] }).istasyon).toContain('Bir ikiz isteği sırada');
    // Yalnız istasyonu bilmeyen kasa: eşleme var, fiş yeri yok
    expect(ikizDuzeltmeNedeni(panel('sahip', { ...YENI, urunIstasyon: undefined }))).toEqual({ platform: null });
  });

  it('fiş yeri: siteli kopyaya yerel kopyanın yeri; kategoriyle aynıysa kategorinin yeri (null); eşitlenemiyorsa nedeni', () => {
    // Notsuz satır: düğme yok
    expect(ikizIstasyonDuzeltmesi(satir(), boot({ yYer: 'mutfak', dKat: 'bar' }))).toBeNull();
    expect(ikizIstasyonDuzeltmesi(satir(PLATFORM), boot({ yYer: 'mutfak', dKat: 'bar' }))).toBeNull();
    // Yerel kopyanın kendi istasyonu
    expect(ikizIstasyonDuzeltmesi(satir(ISTASYON), boot({ yYer: 'mutfak', dKat: 'bar' }))).toEqual({ veri: { id: 's1', istasyon: 'mutfak' }, yer: '“Mutfak”' });
    // Yerel kopyanın kategorisinin yeri, siteli kopyanın kategorisiyle aynı: siteli kopyanın kendi istasyonu kalkar
    expect(ikizIstasyonDuzeltmesi(satir(ISTASYON), boot({ yKat: 'bar', dKat: 'bar', dYer: 'mutfak' }))).toEqual({ veri: { id: 's1', istasyon: null }, yer: '“Bar”' });
    // Yerel kopyanın fişi hiçbir yere düşmüyor, siteli kopyanın kategorisi gönderiyor: istasyonla eşitlenemez
    expect(ikizIstasyonDuzeltmesi(satir(ISTASYON), boot({ dKat: 'bar' }))).toEqual({ neden: expect.stringContaining('Yerel kopyanın fişi hiçbir yere düşmüyor') });
    // İkisi de kategorisiz ve yalnız siteli kopyada istasyon: kaldırılır
    expect(ikizIstasyonDuzeltmesi(satir(ISTASYON), boot({ dYer: 'bar' }))).toEqual({ veri: { id: 's1', istasyon: null }, yer: 'hazırlık yeri yok' });
    // Açılış verisi düzeltmeden sonraki hâlde, liste eski: yeniden kuru çalıştırma
    expect(ikizIstasyonDuzeltmesi(satir(ISTASYON), boot({ yYer: 'mutfak', dYer: 'mutfak', dKat: 'bar' }))).toEqual({ neden: expect.stringContaining('yeniden kuru çalıştırın') });
    expect(ikizIstasyonDuzeltmesi({ yerelId: 'yok', ikizId: 's1', uyari: ISTASYON }, boot({}))).toEqual({ neden: expect.stringContaining('özet yenilenince') });
  });

  it('paket eşlemesi: yalnız eşleme notlu ve ikizi belli satırda', () => {
    expect(ikizPlatformDuzeltmesi(satir(`${ISTASYON}. ${PLATFORM}`))).toEqual({ yerelId: 'y1', ikizId: 's1' });
    expect(ikizPlatformDuzeltmesi(satir(ISTASYON))).toBeNull();
    expect(ikizPlatformDuzeltmesi({ yerelId: 'y1', ikizId: null, uyari: PLATFORM })).toBeNull();
  });

  it('kart düğmeleri onay penceresinden sonra komutu gönderir; kasa sekmesi nedenleri verir', () => {
    const kart = readFileSync('src/pages/kontrol/IkizKarti.tsx', 'utf8');
    expect(kart).toContain("await gonder({ tur: 'urun.duzenle', veri: r.veri, ad: s.ikiz ?? undefined });");
    expect(kart).toContain("await gonder({ tur: 'platform.ikiz', veri, ad: s.yerel });");
    expect(kart).toContain('Fişin yerini eşitle');
    expect(kart).toContain('Paket eşlemesini siteli kopyaya taşı');
    expect(kart.match(/await confirmDialog\(/g)!.length).toBeGreaterThanOrEqual(4);
    expect(readFileSync('src/pages/kontrol/KasaSekmesi.tsx', 'utf8')).toContain('duzeltme={ikizDuzeltmeNedeni(panel)}');
  });
});

describe('ürün düzenleme penceresinin fiş yeri', () => {
  const u = { id: 'k1', ad: 'Karaoke', kategoriId: 'c1', fiyat: 100, fiyatL: null, kdv: 10, istasyonId: null };
  const f = { ad: 'Karaoke', kategori: 'c1', fiyat: '1', fiyatL: '', kdv: 10 };
  it('alanı bilmeyen kasada gönderilmez; değişince kimlik ya da kategorinin yeri (null) gider', () => {
    expect(urunDuzenlemesi(u, f)).toEqual({ hata: null, veri: null });
    expect(urunDuzenlemesi(u, { ...f, istasyon: '' })).toEqual({ hata: null, veri: null });
    expect(urunDuzenlemesi(u, { ...f, istasyon: 'bar' })).toEqual({ hata: null, veri: { id: 'k1', istasyon: 'bar' } });
    expect(urunDuzenlemesi({ ...u, istasyonId: 'bar' }, { ...f, istasyon: '' })).toEqual({ hata: null, veri: { id: 'k1', istasyon: null } });
    expect(urunDuzenlemesi({ ...u, istasyonId: 'bar' }, { ...f, istasyon: 'bar' })).toEqual({ hata: null, veri: null });
    const pencere = readFileSync('src/pages/kontrol/MenuDuzeni.tsx', 'utf8');
    expect(pencere).toContain('istasyonlar={istasyonlu ? boot.stations : null}');
    expect(readFileSync('src/pages/kontrol/MenuSekmesi.tsx', 'utf8')).toContain('istasyonlu={durum?.urunIstasyon === true}');
  });
});
