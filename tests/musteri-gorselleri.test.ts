import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { MUSTERI_GORSEL_MAX, MUSTERI_GORSEL_MAX_BAYT } from '@shared/musteri-gorselleri';
import type { DisplayConfigDTO } from '@shared/types';
import { type Harness, startApp } from './harness';

/**
 * Müşteri ekranının görselleri (sahibin isteği, 7 Aralık 2026: "biz hangi ekranı eklersek o gözüksün ama sağ altta Asil
 * Pos yazsın, yazı filigranı olsun"): Yönetim › Müşteri ekranı'ndan en çok 5 görsel; ekran boştayken tam ekran ve sırayla
 * gösterir. Görsel ayarların dışında saklanır, ekran kimliğiyle oturumsuz ister. Yalnız ayar yetkisi yazar; türü
 * içerikten denetlenir.
 */
let h: Harness;
beforeAll(async () => {
  h = await startApp();
});
afterAll(() => h.cleanup());

/** Geçerli küçük görseller: başı doğru sihirli baytlar (sunucu türü içerikten okur, çözmez) */
const jpeg = (n: number) => Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(64, n), Buffer.from([0xff, 0xd9])]).toString('base64');
const png = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(40, 7)]).toString('base64');
const webp = Buffer.concat([Buffer.from('RIFF'), Buffer.alloc(4), Buffer.from('WEBP'), Buffer.alloc(40, 3)]).toString('base64');

describe('müşteri ekranı görselleri', () => {
  it('başta görsel yok: ekran karşılamayı çizer', async () => {
    expect((await h.ok<DisplayConfigDTO>('', 'GET', '/public/display-config')).images).toEqual([]);
  });

  it('patron ekler; ekran kimlikleri ayarla, görseli oturumsuz ve kalıcı önbellekle alır', async () => {
    const r = await h.ok<{ images: string[] }>('patron', 'PUT', '/admin/display-images', { gorseller: [jpeg(1), png, webp] });
    expect(r.images).toHaveLength(3);
    for (const id of r.images) expect(id).toMatch(/^[a-f0-9]{16}$/);
    const c = await h.ok<DisplayConfigDTO>('', 'GET', '/public/display-config');
    expect(c.images).toEqual(r.images);
    const img = await h.call('', 'GET', `/public/display-image/${r.images[0]}`);
    expect(img.status).toBe(200);
    // /api'nin no-store'u görselin kalıcı önbelleğini ezmez (ekran her yenilemede yeniden indirmesin); 404 önbelleğe girmez
    expect(img.headers.get('cache-control')).toContain('immutable');
    expect(img.headers.get('content-type')).toBe('image/jpeg');
    expect((await h.call('', 'GET', '/public/display-image/0123456789abcdef')).headers.get('cache-control')).toBe('no-store');
    // Açılış verisi ve ekranın ayarı görselin baytlarını taşımaz (her cihazda ve yarım dakikada bir gider)
    const boot = await h.ok('kasa', 'GET', '/bootstrap');
    expect(JSON.stringify(boot)).not.toContain(png.slice(0, 24));
    expect(JSON.stringify(c)).not.toContain(png.slice(0, 24));
    const audit = await h.ok<{ action: string; message: string }[]>('patron', 'GET', '/admin/audit?limit=20');
    expect(audit.some((a) => a.action === 'settings.display_images' && a.message.includes('3 görsel'))).toBe(true);
  });

  it('sıra değişir, kaldırılan silinir, aynı görsel iki kez eklenmez', async () => {
    const before = (await h.ok<DisplayConfigDTO>('', 'GET', '/public/display-config')).images!;
    const r = await h.ok<{ images: string[] }>('patron', 'PUT', '/admin/display-images', { gorseller: [before[2], before[0], jpeg(1)] });
    // jpeg(1) zaten var: kimliği aynı, tek kez
    expect(r.images).toEqual([before[2], before[0]]);
    expect((await h.call('', 'GET', `/public/display-image/${before[1]}`)).status).toBe(404);
    await h.ok('patron', 'PUT', '/admin/display-images', { gorseller: [] });
    expect((await h.ok<DisplayConfigDTO>('', 'GET', '/public/display-config')).images).toEqual([]);
  });

  it('yalnız ayar yetkisi yazar; tür, boyut, sayı ve bilinmeyen kimlik denetlenir', async () => {
    expect((await h.call('kasa', 'PUT', '/admin/display-images', { gorseller: [png] })).status).toBe(403);
    expect((await h.call('garson', 'PUT', '/admin/display-images', { gorseller: [png] })).status).toBe(403);
    expect((await h.call('', 'PUT', '/admin/display-images', { gorseller: [png] })).status).toBe(401);
    const bad = async (gorseller: string[]) => (await h.call('patron', 'PUT', '/admin/display-images', { gorseller })).status;
    // Görsel olmayan içerik (SVG, HTML, metin) adıyla değil içeriğiyle reddedilir
    expect(await bad([Buffer.from('<svg onload="alert(1)"/>').toString('base64')])).toBe(422);
    expect(await bad(['bu base64 değil!'])).toBe(422);
    expect(await bad(['0123456789abcdef'])).toBe(422);
    expect(await bad(Array.from({ length: MUSTERI_GORSEL_MAX + 1 }, (_, i) => jpeg(i + 10)))).toBe(422);
    const big = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff]), Buffer.alloc(MUSTERI_GORSEL_MAX_BAYT)]).toString('base64');
    expect(await bad([big])).toBe(422);
    expect((await h.ok<DisplayConfigDTO>('', 'GET', '/public/display-config')).images).toEqual([]);
  });

  it('görsel adresi yalnız kimlik biçiminde: başka yol okunmaz', async () => {
    expect((await h.call('', 'GET', '/public/display-image/..%2F..%2Fetc')).status).toBe(404);
    expect((await h.call('', 'GET', '/public/display-image/ABCDEF0123456789')).status).toBe(404);
  });
});

describe('müşteri ekranının görsel ekranı ve filigranı', () => {
  const src = (path: string) => readFileSync(join(__dirname, '..', path), 'utf8');

  it('boştayken görsel varsa karşılama yerine görsel; sipariş ve teşekkür değişmez', () => {
    const view = src('src/components/display/CustomerDisplayView.tsx');
    expect(view).toContain(") : state.kind === 'idle' && images.length > 0 ? (\n        <ImageScreen images={images} />");
    // Görsel kesilmeden sığar, kenarı bulanık kopyası doldurur; aynı anda tek görsel
    expect(view).toContain('className="absolute inset-0 size-full object-contain"');
    expect(view).toContain('useRotation(images.length, MUSTERI_GORSEL_DONME_MS)');
  });

  it('ekran ve önizleme görselleri fetch ile alır (demoda da)', () => {
    expect(src('src/lib/musteriGorselleri.ts')).toContain('await fetch(`/api${musteriGorselYolu(id)}`)');
    expect(src('src/pages/CustomerDisplayPage.tsx')).toContain('images={images}');
    expect(src('src/pages/admin/DisplayAdmin.tsx')).toContain("images={images.map((g) => g.url)}");
  });

  it('yönetim listeyi kayıtlı kimliklerden kurar: inmemiş küçük resim kayıtlı görseli silmez', () => {
    const admin = src('src/pages/admin/DisplayAdmin.tsx');
    expect(admin).toContain('await write([...saved, ...prepared]');
    expect(admin).toContain('write(saved.filter((x) => x !== id)');
    expect(admin).toContain('disabled={full || loading}');
  });
});
