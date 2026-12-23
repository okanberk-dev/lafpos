import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createElement, type FC } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter } from 'react-router';
import { afterEach, describe, expect, it } from 'vitest';
import { cevir, etkinDiliKur } from '@shared/dil';
import { ROLE_DEFAULTS } from '@shared/permissions';
import { faqFor } from '../src/lib/faq';
import { degisimden, degisimDurumu, iadeDonusu, navAlias, oncekiEkranVar } from '../src/lib/nav';

/**
 * Satış ekranından İade (KP-17; docs/kenya/iade-tasarim.md §2): mağaza satış ekranının İşlemler menüsündeki "İade" İade
 * ekranına satışın kimliğiyle geçer, İade "Satışa dön" ile o satışa döner; açık satış sunucuda durur. Kasa'dan ya da
 * adresle açılan İade ekranı aynıdır. Kafenin adisyon ekranında İade yok. Tarayıcıdaki akış e2e/perakende.mjs
 */
const kok = join(__dirname, '..');
const src = (f: string) => readFileSync(join(kok, f), 'utf8');
const SATIS = '01JF00000000000000000000SA';

describe('geldiği satış (iadeDonusu)', () => {
  it('satışın kimliği adres durumundaysa o satışın adresi; Kasa\'dan, adresle ya da bozuk durumda yok', () => {
    expect(iadeDonusu({ satis: SATIS })).toBe(`/adisyon/${SATIS}`);
    for (const x of [null, undefined, {}, { satis: '' }, { satis: 12 }, { satis: null }, { from: 'gunsonu' }, 'x']) expect(iadeDonusu(x)).toBeNull();
  });

  it('menüdeki yeri: satıştan gelince Satış, Kasa\'dan ya da adresle gelince Kasa etkin', () => {
    expect(navAlias('/iade', '/satis')).toBe('/satis');
    expect(navAlias('/iade', null)).toBe('/kasa');
    // Eğitim cihazı geldiği yere bakmaz
    expect(navAlias('/cihaz', '/satis')).toBe('/kasa');
  });
});

describe('geçmişte önceki ekran (oncekiEkranVar)', () => {
  it('yönlendiricinin sırası 0\'dan büyükse var; sekmenin ilk ekranında, sırasız ya da bozuk durumda yok', () => {
    expect(oncekiEkranVar({ idx: 1, key: 'a', usr: { satis: SATIS } })).toBe(true);
    for (const x of [null, undefined, {}, { idx: 0 }, { idx: null }, { idx: '3' }, { idx: NaN }, 'x']) expect(oncekiEkranVar(x)).toBe(false);
  });
});

describe('İade ekranı', () => {
  // Bileşen tsx: tests/tsconfig jsx bilmediğinden yolla yüklenir (tests/gun-durumu.test.ts'teki kalıp)
  const ciz = async (state: unknown, day: unknown = { id: 'g', zNo: 2, date: '2026-12-15' }) => {
    const { default: IadePage } = (await import(/* @vite-ignore */ join(kok, 'src/pages/IadePage.tsx'))) as { default: FC };
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    qc.setQueryData(['bootstrap'], { day, settings: {}, integrations: {}, products: [], paymentMethods: [] });
    return renderToStaticMarkup(createElement(QueryClientProvider, { client: qc }, createElement(MemoryRouter, { initialEntries: [{ pathname: '/iade', state }] }, createElement(IadePage))));
  };
  afterEach(() => etkinDiliKur('tr'));
  const DONUS = new RegExp(`<a [^>]*href="/adisyon/${SATIS}"[^>]*>.*?Satışa dön</a>`);

  it('satıştan gelince "Satışa dön" o satışa bağlanır; gün kapalıyken de', async () => {
    expect(await ciz({ satis: SATIS })).toMatch(DONUS);
    expect(await ciz({ satis: SATIS }, null)).toMatch(DONUS);
  });

  it('Kasa\'dan ya da adresle gelince ekran eskisi gibi: dönüş bağlantısı yok', async () => {
    for (const s of [null, { from: 'gunsonu' }]) {
      const html = await ciz(s);
      expect(html).toContain('Fiş no ya da işlem kodu');
      expect(html).not.toContain('Satışa dön');
      expect(html).not.toContain('/adisyon/');
    }
  });

  it('iade bitince dönüş sonuç kartında; dönüş geçmişi bir kez geri sarar, önceki kayıt yoksa İade\'nin yerine geçer', () => {
    const sayfa = src('src/pages/IadePage.tsx');
    expect(sayfa).toMatch(/<Sonuc\s+belge=\{belge\}\s+donus=\{donus\}/);
    const don = sayfa.slice(sayfa.indexOf('function SatisaDon('), sayfa.indexOf('// ─── Fişi bul'));
    expect(don).toMatch(/!oncekiEkranVar\(window\.history\.state\)\) return;\s+e\.preventDefault\(\);/);
    expect(don).toMatch(/if \(donuyor\.current\) return;\s+donuyor\.current = true;\s+navigate\(-1\);/);
    expect(don).toMatch(/<Link to=\{donus\} replace onClick=\{geriSar\} /);
  });

  it('istek yoldayken ekrandan çıkılırsa hata bildirimle söylenir: geri çevrilen iade yapılmadı, gerisinin sonucu bilinmiyor', () => {
    const sayfa = src('src/pages/IadePage.tsx');
    const yakala = sayfa.slice(sayfa.indexOf('if (!ekranda.current) {')).slice(0, 500);
    expect(yakala).toMatch(/err instanceof ApiError && err\.status >= 400 && err\.status < 500;/);
    expect(yakala).toContain("toast.err(reddedildi ? t('iade.yapilmadi', { neden: errorMessage(err) }) : t('iade.sonucBilinmiyor'));");
    expect(cevir('tr', 'iade.yapilmadi', { neden: 'Fiş değişti' })).toBe('İade yapılmadı. Fiş değişti');
    expect(cevir('en', 'iade.yapilmadi', { neden: 'The receipt changed' })).toBe('Return not completed. The receipt changed');
    expect(cevir('tr', 'iade.sonucBilinmiyor')).toContain(`“${cevir('tr', 'iade.bugun.baslik')}”`);
    expect(cevir('en', 'iade.sonucBilinmiyor')).toContain(`“${cevir('en', 'iade.bugun.baslik')}”`);
  });
});

describe('mağaza satış ekranının İşlemler menüsü', () => {
  const satis = src('src/pages/order/perakende/PerakendeSatis.tsx');

  it('İade yalnız mağazada, iade özelliği ve iade.yap yetkisiyle (Kasa\'daki düğmenin kapısı); kasiyerde açık', () => {
    const kapi = /const iadeVar = useEk\('magazaIade'\) && can\('iade\.yap'\);/;
    expect(satis).toMatch(kapi);
    expect(src('src/pages/cash/CashPage.tsx')).toMatch(kapi);
    expect(satis).toMatch(/\{ key: 'iade', icon: <Undo2 \/>, label: t\('perakende\.iade'\), hint: t\('perakende\.iadeIpucu'\), run: \(\) => navigate\('\/iade', \{ state: iadeDurumu\(order\.id\) \}\), show: iadeVar \}/);
    expect(ROLE_DEFAULTS.kasiyer).toContain('iade.yap');
    expect(ROLE_DEFAULTS.garson).not.toContain('iade.yap');
  });

  it('metinleri iki dilde', () => {
    expect([cevir('tr', 'perakende.iade'), cevir('tr', 'perakende.iadeIpucu'), cevir('tr', 'iade.satisaDon')]).toEqual(['İade', 'Önceki günlerin fişinden', 'Satışa dön']);
    expect([cevir('en', 'perakende.iade'), cevir('en', 'perakende.iadeIpucu'), cevir('en', 'iade.satisaDon')]).toEqual(['Return', "From an earlier day's receipt", 'Back to sale']);
  });

  it('kafenin adisyon ekranında ve tezgâh satışında İade girişi yok', () => {
    for (const f of ['src/pages/order/OrderPage.tsx', 'src/pages/CounterSalePage.tsx', 'src/pages/order/TableOps.tsx']) expect(src(f), f).not.toMatch(/\/iade|magazaIade|iade\.yap/);
  });
});

describe('değişim için yeni satış', () => {
  it('geri verilen tutar ve yolları yalnız adres durumunda; bozuk durumda satır yok', () => {
    expect(degisimden(degisimDurumu(200_000, ['M-Pesa']))).toEqual({ tutar: 200_000, yollar: ['M-Pesa'] });
    for (const x of [null, undefined, {}, { satis: SATIS }, { degisim: null }, { degisim: { tutar: '5', yollar: [] } }, { degisim: { tutar: 0, yollar: [] } }, { degisim: { tutar: 5 } }]) expect(degisimden(x)).toBeNull();
  });

  it('biten iadenin iki yerinde de; satıştan gelinen ve ürünü olan satışta ana eylem "Satışa dön" kalır', () => {
    expect(src('src/pages/orders/ClosedOrders.tsx')).toContain('<DegisimDugmesi className="basis-full" tutar={bitti.total}');
    const sonuc = src('src/pages/IadePage.tsx').split('function Sonuc(')[1]!;
    expect(sonuc).toMatch(/\{doluSatis && <SatisaDon donus=\{donus\} ana \/>\}\s+<DegisimDugmesi [\s\S]*?ikincil=\{doluSatis\} yerine \/>/);
    // Düğme yalnız mağazada, açık günde ve satış açabilene; satış her zamanki uçla açılır
    const dugme = src('src/components/DegisimDugmesi.tsx');
    expect(dugme).toContain("if (REMOTE || !magaza || !gunAcik || !can('siparis.al')) return null;");
    expect(dugme).toContain('await openCounterSale()');
  });

  it('metinleri iki dilde; Yardım konusu yalnız mağazada', () => {
    expect(cevir('en', 'degisim.satisNotu', { tutar: 'KES 2,000', yol: 'M-Pesa' })).toBe('Exchange: KES 2,000 was refunded (M-Pesa). Scan the new item and take its full price');
    expect(cevir('tr', 'degisim.satisNotu', { tutar: '₺2.000', yol: 'Nakit' })).toBe('Değişim: ₺2.000 geri verildi (Nakit). Yeni ürünü okutun, tam fiyatını alın');
    const magaza = (ozellikler: string[]) => ({ v: 1, ulke: 'KE', isTuru: 'perakende', sektor: 'ev_yasam', paraBirimi: 'KES', yerel: 'en-KE', kesir: 0, dil: 'en', ozellikler }) as never;
    const konu = (profil: unknown, dil: 'tr' | 'en') => faqFor({ can: () => true, tips: false, bar: false, profil: profil as never, dil }).find((i) => i.id === 'degisim');
    expect(konu(null, 'tr')).toBeUndefined();
    expect(konu(magaza(['iade']), 'en')!.answer).toContain('[[Actions › Return]]');
    expect(konu(magaza([]), 'en')!.answer).not.toContain('[[Actions › Return]]');
    expect(konu(magaza(['iade']), 'tr')!.answer).toContain('[[Değişim için yeni satış]]');
  });
});
