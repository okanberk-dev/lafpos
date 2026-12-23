import { readFileSync } from 'node:fs';
import { type FC, createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { ilkKarsilama, KAFE_SLOGANI } from '@shared/musteri-ekrani';
import type { CustomerDisplaySettings, DisplayStateDTO } from '@shared/types';
import { MAGAZA_PROFILI } from '../scripts/olcum/katalog';
import { ISIK_ARASI_MS, isikZamanlayicisi } from '../src/components/display/isik-zamani';
import { type Harness, startApp } from './harness';

/**
 * AsilPOS karşılaması (0.97.0): siteye bağlı olmayan kasanın boştaki müşteri ekranı. Metinler ve seçenekler sunucuda çizilen
 * bileşenden, ayarın kaydı gerçek uçtan okunur; ölçüler tarayıcıda denetlenir (e2e)
 */
const read = (f: string) => readFileSync(new URL(`../${f}`, import.meta.url), 'utf8');
// Değişkenle: sunucu tsconfig'i (jsx yok) .tsx'i çözmeye kalkmaz
const EKRAN = '../src/components/display/CustomerDisplayView';
const BOS: DisplayStateDTO = { kind: 'idle', at: 0 };

async function ciz(ayar: Partial<CustomerDisplaySettings> = {}, over: Record<string, unknown> = {}) {
  const { CustomerDisplayView, DISPLAY_DEFAULTS } = (await import(EKRAN)) as { CustomerDisplayView: FC<Record<string, unknown>>; DISPLAY_DEFAULTS: CustomerDisplaySettings };
  const config = { ...DISPLAY_DEFAULTS, theme: 'porselen', welcomeSubtitle: '', ...ayar };
  return renderToStaticMarkup(createElement(CustomerDisplayView, { state: BOS, config, businessName: 'Ornek Magaza', now: 0, logo: false, images: [], ...over }));
}
const nokta = (html: string) => (html.match(/<circle/g) ?? []).length;

describe('siteye bağlı olmayan kasanın boştaki ekranı', () => {
  it('karşılama küçük, mağazanın adı büyük başlık; ikisi de bir kez', async () => {
    const html = await ciz({ welcomeTitle: 'Karibu' });
    expect(html).toContain('data-karsilama="asilpos"');
    expect(html).toMatch(/<p class="d-selam[^>]*>Karibu<\/p><h1 data-isletme-adi=""[^>]*>Ornek Magaza<\/h1>/);
    expect(html.match(/data-isletme-adi/g)).toHaveLength(1);
    // Boyu harf sayısından gelir: ölçüm kodu yok
    expect(html).toContain('<div class="d-obek" style="--n:12;--w:6">');
  });

  it('başlık boşsa şubenin dilinde yazılır, yazılan metin çevrilmez', async () => {
    expect(await ciz({ welcomeTitle: '' }, { dil: 'en' })).toContain('>Welcome</p>');
    expect(await ciz({ welcomeTitle: '' }, { dil: 'tr' })).toContain('>Hoş geldiniz</p>');
    expect(await ciz({ welcomeTitle: 'Hoş geldiniz' }, { dil: 'en' })).toContain('>Hoş geldiniz</p>');
  });

  it('ad bilinmiyorsa karşılama büyük başlıktır, ad öğesi çizilmez', async () => {
    const html = await ciz({ welcomeTitle: 'Welcome' }, { businessName: ' ' });
    expect(html).toMatch(/<h1 class="d-ad[^>]*>Welcome<\/h1>/);
    expect(html).not.toContain('data-isletme-adi');
    expect(html).not.toContain('d-selam');
  });

  it('kafenin eski varsayılan sloganı yazılmaz; mağazanın kendi alt satırı yazılır', async () => {
    expect(await ciz({ welcomeSubtitle: KAFE_SLOGANI })).not.toMatch(/eat the cup/i);
    expect(await ciz({ welcomeSubtitle: 'Bedding and kitchen' })).toContain('>Bedding and kitchen</p>');
  });

  it('ortadaki işaret kapatılınca yalnız o gider: ışık, noktalar ve köşe imzası kalır', async () => {
    const [acik, kapali] = [await ciz(), await ciz({ welcomeMark: false })];
    expect(nokta(acik)).toBe(2 * nokta(kapali));
    for (const html of [acik, kapali]) for (const s of ['class="d-isik"', 'class="d-havuz"', 'data-asilpos-imza']) expect(html).toContain(s);
  });

  it('saat, duyuru ve karekod ayara bağlı; görsel varken karşılama yerini ona bırakır', async () => {
    const dolu = await ciz({ showClock: true, messages: ['Free gift wrap'], qrUrl: 'https://ornek.com', qrLabel: 'Scan me' });
    for (const s of ['class="d-saat', '>Free gift wrap</p>', 'aria-label="Scan me"', '<p>Scan me</p>']) expect(dolu).toContain(s);
    const sade = await ciz({ showClock: false, messages: [], qrUrl: '' });
    for (const s of ['d-saat', 'd-duyuru', 'd-kart']) expect(sade).not.toContain(s);
    expect(await ciz({}, { images: ['/gorsel'] })).not.toContain('data-karsilama');
  });

  it('siteye bağlı kafede karşılama bugünkü: logo, slogan; AsilPOS karşılaması yok', async () => {
    const html = await ciz({ welcomeSubtitle: KAFE_SLOGANI }, { logo: true, businessName: "L'Affogato" });
    expect(html).not.toContain('data-karsilama');
    expect(html).toContain('viewBox="0 0 1035.2 846"');
    expect(html).toContain(`>${KAFE_SLOGANI}</p>`);
  });

  it('büyük harfli adın satır aralığı açılır (Ğ, Ş, İ satırlara değmez)', async () => {
    expect(await ciz({}, { businessName: 'ÖRNEK EV TEKSTİLİ' })).toMatch(/<h1[^>]*data-buyuk=""/);
    expect(await ciz({}, { businessName: 'Örnek Ev Tekstili' })).not.toMatch(/<h1[^>]*data-buyuk/);
    expect(read('src/styles/musteri-ekrani.css')).toMatch(/\.d-ad\[data-buyuk\] \{\n {2}line-height: 1\.2;/);
  });
});

describe('ışığın geçişi', () => {
  afterEach(() => vi.useRealTimers());
  const olay = <T extends object>(alanlar: T) => Object.assign(new EventTarget(), alanlar);

  it('yarım dakikada bir; hareket azaltmada ve sayfa gizliyken zamanlayıcı kurulmaz, kaldırılınca durur', () => {
    vi.useFakeTimers();
    let n = 0;
    const azalt = olay({ matches: false });
    const belge = olay({ hidden: false });
    const kaldir = isikZamanlayicisi(() => void n++, azalt, belge);
    vi.advanceTimersByTime(ISIK_ARASI_MS * 2);
    expect(n).toBe(2);
    belge.hidden = true;
    belge.dispatchEvent(new Event('visibilitychange'));
    expect(vi.getTimerCount()).toBe(0);
    belge.hidden = false;
    belge.dispatchEvent(new Event('visibilitychange'));
    expect(vi.getTimerCount()).toBe(1);
    azalt.matches = true;
    azalt.dispatchEvent(new Event('change'));
    expect(vi.getTimerCount()).toBe(0);
    azalt.matches = false;
    azalt.dispatchEvent(new Event('change'));
    kaldir();
    expect(vi.getTimerCount()).toBe(0);
    belge.dispatchEvent(new Event('visibilitychange'));
    expect(vi.getTimerCount()).toBe(0);
  });

  it('karşılamanın tavanı adın boyudur: en büyük yazı her ekranda mağazanın adı', () => {
    const css = read('src/styles/musteri-ekrani.css');
    expect(css).toContain('font-size: min(var(--selam), calc(var(--ad) * 0.94));');
    // Boylar yalnız değişkenle değişir: ekrana özel kural bu tavanı atlayamaz
    expect(css.match(/\.d-(ad|selam) \{[^}]*font-size: (?!var\(--ad\)|min\(var\(--selam\))/g)).toBeNull();
  });

  it('biçemde sürekli animasyon yok', () => {
    expect(read('src/styles/musteri-ekrani.css')).not.toMatch(/@keyframes|animation|infinite/);
  });
});

describe('ayar', () => {
  let h: Harness;
  type Ekran = { customerDisplay: CustomerDisplaySettings };
  beforeAll(async () => {
    h = await startApp({}, { branch: 'ornek' });
  });
  afterAll(() => h.cleanup());

  it('ilk karşılama şubenin dilinde; İngilizce mağazanın teşekkürü kurulumdakiyle aynı', () => {
    expect(ilkKarsilama(null)).toEqual({ theme: 'porselen', welcomeTitle: 'Hoş geldiniz', welcomeSubtitle: '', thanksTitle: 'Teşekkürler, afiyet olsun' });
    expect(ilkKarsilama(MAGAZA_PROFILI as never)).toEqual({ theme: 'porselen', welcomeTitle: 'Welcome', welcomeSubtitle: '', thanksTitle: 'Thank you for shopping with us' });
    // Mağazada yiyecek sözü yok: Türkçe mağazanın ilk teşekkürü ve boş bırakılanın yazısı; kafeninki yukarıda aynı
    expect(ilkKarsilama({ ...MAGAZA_PROFILI, dil: 'tr' } as never).thanksTitle).toBe('Bizi tercih ettiğiniz için teşekkürler');
  });

  it('işaret alanı yalnız kapalıyken yazılır ve gönderilir; açılınca kayıttan düşer', async () => {
    const oku = async () => (await h.ok<Ekran>('', 'GET', '/public/display-config')) as unknown as CustomerDisplaySettings;
    const ilk = (await h.ok<Ekran>('patron', 'GET', '/admin/settings')).customerDisplay;
    expect(ilk).not.toHaveProperty('welcomeMark');
    expect(await oku()).not.toHaveProperty('welcomeMark');
    await h.ok('patron', 'PUT', '/admin/settings', { customerDisplay: { ...ilk, welcomeMark: false } });
    expect((await oku()).welcomeMark).toBe(false);
    expect((await h.call('patron', 'PUT', '/admin/settings', { customerDisplay: { ...ilk, welcomeMark: true } })).status).toBe(422);
    await h.ok('patron', 'PUT', '/admin/settings', { customerDisplay: ilk });
    expect(await oku()).not.toHaveProperty('welcomeMark');
  });

  it('Yönetim: düğme ve anahtar yalnız siteye bağlı olmayan kasada; düğme taslağa yazar, görsellere dokunmaz', () => {
    const kaynak = read('src/pages/admin/DisplayAdmin.tsx');
    expect(kaynak).toMatch(/\{!siteBagli && \(\s*<div[^>]*>\s*<Button [^\n]*onClick=\{asilposaDon\}>/);
    expect(kaynak).toMatch(/\{!siteBagli && <Toggle [^\n]*musteriEkrani\.asilpos\.isaret'/);
    const don = kaynak.slice(kaynak.indexOf('const asilposaDon'), kaynak.indexOf('};', kaynak.indexOf('const asilposaDon')));
    expect(don).toContain('setDraft((d) => isaretiYaz({ ...d, ...ilkKarsilama(boot.profil) }, true));');
    expect(don).not.toMatch(/gorsel|image|put\(|del\(/i);
  });
});
