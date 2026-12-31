import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createElement, type FC, type ReactElement, type ReactNode } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter } from 'react-router';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { etkinDiliKur } from '@shared/dil';
import type { ParaUyarisiDTO } from '@shared/types';
import { ApiError } from '../src/lib/api';
import { useDil } from '../src/lib/dil';
import { baglantiSatirlari, hataKaydiMetni, type HataSatiri, satirKodu, surumSatiri } from '../src/lib/hata-kaydi-metin';
import { useSonUyarilar } from '../src/lib/son-uyarilar';
import { storeCopyQueue } from '../src/lib/store-copies';
import { useToasts } from '../src/lib/toastStore';
import { cevir } from '../shared/dil';
import { type Harness, startApp } from './harness';

/** Uyarının ekrandaki hali (28 Aralık 2026): bildirim, sayfa hatası, para uyarısının kutusu, hata sınırı ve kod araması */
const kok = join(__dirname, '..');
// Bileşenler (.tsx) yol değişkeniyle yüklenir: testlerin tsconfig'i (sunucu) JSX ve DOM tiplerini derlemez, vitest çizer
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const load = (p: string): Promise<any> => import(/* @vite-ignore */ join(kok, p));
const metinOf = (h: string) => h.replace(/<[^>]+>/g, ' ').replace(/&#x27;|&#39;/g, "'").replace(/\s+/g, ' ').trim();
const oku = (p: string) => readFileSync(join(kok, p), 'utf8');

let h: Harness;
let qc: QueryClient;
beforeAll(async () => {
  h = await startApp();
}, 60_000);
afterAll(() => h.cleanup());
beforeEach(() => {
  qc = new QueryClient();
  qc.setQueryData(['bootstrap'], h.boot);
  useToasts.setState({ list: [] });
  vi.stubGlobal('location', { hostname: '10.0.0.5', pathname: '/masalar' });
});
afterEach(() => {
  vi.unstubAllGlobals();
  dil('tr');
});
const dil = (d: 'tr' | 'en') => {
  etkinDiliKur(d);
  useDil.setState({ dil: d });
};
const ciz = (x: ReactElement, yol = '/masalar') => renderToStaticMarkup(createElement(QueryClientProvider, { client: qc }, createElement(MemoryRouter, { initialEntries: [yol] }, x)));

describe('kasa bilgisayarının adresi değişti satırı', () => {
  it('kodunu yazar: arayan kişi K-206 der, Yardım bulur', async () => {
    const { AgAdresiSeridi } = await load('src/components/AgAdresiSeridi.tsx');
    qc.setQueryData(['ag', 'adres'], { url: 'http://198.51.100.31:4000', degisim: { eski: '198.51.100.24', yeni: '198.51.100.31', at: 1 } });
    expect(ciz(createElement(AgAdresiSeridi))).toContain('Kasa bilgisayarının ağ adresi değişti; tablet ve telefonlar bağlanamayabilir. (K-206)');
    qc.setQueryData(['ag', 'adres'], { url: 'http://198.51.100.31:4000', degisim: null });
    expect(ciz(createElement(AgAdresiSeridi))).toBe('');
  });
});

describe('bildirim ve sayfa hatası', () => {
  it('kodlu bildirimde kod metnin içinde ve Kopyala var; kodsuz bildirim önceki gibi', async () => {
    const { ToastItem } = (await load('src/lib/toast.tsx')) as { ToastItem: FC<Record<string, unknown>> };
    const kodlu = ciz(createElement(ToastItem, { t: { id: 1, tone: 'err', text: 'Kasada sorun (K-900, kayıt 4)', duration: 20_000, kod: 'K-900', kayit: 4, at: 1 } }));
    expect(metinOf(kodlu)).toBe('Kasada sorun (K-900, kayıt 4) Kopyala');
    const yalin = ciz(createElement(ToastItem, { t: { id: 1, tone: 'err', text: 'Adisyon kapalı', duration: 10_000 } }));
    expect(yalin).not.toContain('Kopyala');
    expect(metinOf(yalin)).toBe('Adisyon kapalı');
    // Dokunulunca duran sayaç yalnız kodluda; "Geri al" gibi eylemin yanında da Kopyala durur
    expect(oku('src/lib/toast.tsx')).toMatch(/onPointerDown=\{\s*t\.kod\s*\?/);
  });

  it('Kopyala dokunmatikte 44 px; kopyalanamazsa metin aynı yerde kutuda çıkar (düğmeyi çizen her yerde)', async () => {
    const { ToastItem } = (await load('src/lib/toast.tsx')) as { ToastItem: FC<Record<string, unknown>> };
    const { ParaUyarisiKutusu } = (await load('src/components/ParaUyarisi.tsx')) as { ParaUyarisiKutusu: FC<Record<string, unknown>> };
    const { KodSatiri } = (await load('src/components/ui/Kopyala.tsx')) as { KodSatiri: FC<Record<string, unknown>> };
    const cizimler = [
      createElement(ToastItem, { t: { id: 1, tone: 'err', text: 'x (K-900)', duration: 1, kod: 'K-900' } }),
      createElement(KodSatiri, { uyari: { kod: 'K-900' } }),
      createElement(ParaUyarisiKutusu, { uyari: { id: 'F1', orderId: 'S1', no: 47, kod: 'K-301', at: 1, tutar: 25_000, islenecek: 25_000, kapali: false, kayit: 9 } }),
    ];
    for (const x of cizimler) {
      const dugme = [...ciz(x).matchAll(/<button[^>]*>(?:(?!<\/button>).)*Kopyala(?:(?!<\/button>).)*<\/button>/gs)].at(-1)?.[0] ?? '';
      expect(dugme).toMatch(/pointer-coarse:min-h-11|min-h-11|h-11/);
    }
    expect(oku('src/components/ui/Kopyala.tsx')).toMatch(/setDurum\(oldu \? 'alindi' : 'kutu'\)/);
    for (const p of ['src/components/ui/Kopyala.tsx', 'src/lib/toast.tsx', 'src/components/ParaUyarisi.tsx', 'src/pages/order/PaymentModal.tsx'])
      if (/useKopyala\(/.test(oku(p))) expect(oku(p), p).toMatch(/durum === 'kutu' && <KopyaKutusu/);
  });

  it('birden çok uyarıda telefonda bir, geniş ekranda iki kart ve kalanın sayısı; gizli kart kurulu durur', async () => {
    const { Bildirimler } = (await load('src/lib/toast.tsx')) as { Bildirimler: FC<{ list: unknown; sinir: number }> };
    const cizim = (genis: boolean) => ciz(createElement(Bildirimler, { list: useToasts.getState().list, sinir: genis ? 2 : 1 }));
    const acik = (m: string) => [...m.matchAll(/<div (hidden="" )?data-tone="err"/g)].filter((x) => !x[1]).length;
    const hepsi = (m: string) => [...m.matchAll(/data-tone="err"/g)].length;
    for (const n of [1, 2, 3, 4]) useToasts.getState().push({ tone: 'err', text: `Kasada sorun (K-900, kayıt ${n})` });
    expect([acik(cizim(true)), hepsi(cizim(true))]).toEqual([2, 4]);
    expect(metinOf(cizim(true))).toContain('2 uyarı daha');
    expect([acik(cizim(false)), hepsi(cizim(false))]).toEqual([1, 4]);
    expect(metinOf(cizim(false))).toContain('3 uyarı daha');
    dil('en');
    expect(metinOf(cizim(false))).toContain('3 more warnings');
  });

  it('müşterinin gördüğü ekranda (çağrı, müşteri ekranı) hiçbir bildirim çizilmez', async () => {
    const { Toaster } = (await load('src/lib/toast.tsx')) as { Toaster: FC };
    for (const yol of ['/musteri-ekrani', '/musteri-ekrani/kasa', '/cagri']) expect(ciz(createElement(Toaster), yol)).toBe('');
    expect(ciz(createElement(Toaster), '/masalar')).toContain('role="alert"');
  });

  it('ErrorState kodu ve kayıt numarasını küçük satırda yazar; sunucunun açıkladığı hatada kod yoktur', async () => {
    const { ErrorState } = (await load('src/components/ui/misc.tsx')) as { ErrorState: FC<Record<string, unknown>> };
    const kodlu = ciz(createElement(ErrorState, { title: 'Siparişler alınamadı', error: new ApiError(500, 'x', 'internal', { kod: 'K-900', kayit: 12 }) }));
    expect(kodlu).toContain('data-kod="K-900"');
    expect(metinOf(kodlu)).toMatch(/^Siparişler alınamadı .+ K-900 · kayıt 12 Kopyala$/);
    const acik = ciz(createElement(ErrorState, { title: 'Siparişler alınamadı', error: new ApiError(409, 'Gün kapalı', 'day_closed', {}) }));
    expect(metinOf(acik)).toBe('Siparişler alınamadı Gün kapalı');
  });
});

describe('para uyarısının kutusu', () => {
  const uyari = (ek: Partial<ParaUyarisiDTO> = {}): ParaUyarisiDTO => ({ id: 'F1', orderId: 'S1', no: 47, kod: 'K-301', at: 1_798_000_000_000, tutar: 25_000, islenecek: 25_000, kapali: false, kayit: 9, ...ek });
  const kutu = async (props: Record<string, unknown>, yol?: string) => ciz(createElement(((await load('src/components/ParaUyarisi.tsx')) as { ParaUyarisiKutusu: FC<Record<string, unknown>> }).ParaUyarisiKutusu, props), yol);
  it('adisyon numarası, ne olduğu, kod, Kopyala ve Anladım; ekran okuyucuya hemen söylenir', async () => {
    const m = await kutu({ uyari: uyari() });
    expect(m).toContain('role="alert"');
    expect(metinOf(m)).toMatch(/Adisyon #?47: .*(K-301, kayıt 9).*Kopyala Anladım/);
    expect(metinOf(m)).toMatch(/yeniden almayın/i);
  });
  it('adisyon açıkken elle işlemeyi, kapanmışken cihazın fişini geri almayı söyler; yetkisiz kişi yöneticiyi çağırır', async () => {
    const { k301Anahtari } = (await load('src/components/ParaUyarisi.tsx')) as { k301Anahtari: (u: Pick<ParaUyarisiDTO, 'kapali' | 'islenecek' | 'tutar' | 'geri'>, yetkili: boolean) => 'paraUyari.acikYetkili' };
    const soz = (kapali: boolean, yetkili: boolean) => cevir('tr', k301Anahtari({ kapali, tutar: 25_000, islenecek: kapali ? 0 : 25_000 }, yetkili), { tutar: '₺250,00' });
    expect(soz(false, true)).toMatch(/₺250,00.*Yeniden almayın.*Başka yoldan aldım/);
    expect(soz(true, true)).toMatch(/fişini iptal edin ya da parayı geri verin/);
    expect(soz(true, true)).not.toMatch(/Başka yoldan/);
    for (const kapali of [true, false]) expect(soz(kapali, false)).toMatch(/yöneticiyi çağırın/i);
    // Oturumsuz çizim yetkisizdir
    expect(metinOf(await kutu({ uyari: uyari() }))).toMatch(/250.*yöneticiyi çağırın/);
  });
  it('hangi hâlde hangi cümle: bir kısmı sığıyorsa iki tutar da yazar; geri verildi denmişse "Para bizde" ve "Geri verildi" sorulur', async () => {
    const { k301Anahtari } = (await load('src/components/ParaUyarisi.tsx')) as { k301Anahtari: (u: object, yetkili: boolean) => string };
    const hal = (ek: object) => [true, false].map((y) => k301Anahtari({ kapali: false, tutar: 26_000, islenecek: 26_000, ...ek }, y));
    expect(hal({})).toEqual(['paraUyari.acikYetkili', 'paraUyari.acikPersonel']);
    expect(hal({ islenecek: null })).toEqual(['paraUyari.acikYetkili', 'paraUyari.acikPersonel']);
    expect(hal({ islenecek: 23_400 })).toEqual(['paraUyari.kismiYetkili', 'paraUyari.acikPersonel']);
    expect(hal({ islenecek: 0 })).toEqual(['paraUyari.fazlaYetkili', 'paraUyari.fazlaPersonel']);
    expect(hal({ kapali: true, islenecek: 0 })).toEqual(['paraUyari.kapaliYetkili', 'paraUyari.kapaliPersonel']);
    expect(hal({ geri: true })).toEqual(['paraUyari.geriYetkili', 'paraUyari.geriPersonel']);
    for (const dili of ['tr', 'en'] as const)
      for (const a of ['paraUyari.kismiYetkili', 'paraUyari.onay.kismi'] as const) {
        const s = cevir(dili, a, { tutar: '₺260', islenecek: '₺234', geri: '₺26' });
        expect(s).toMatch(/₺260[^₺].*₺234.*₺26\b/);
        expect(s).not.toMatch(/[{}]/);
      }
    const geri = metinOf(await kutu({ uyari: uyari({ geri: true }) }));
    expect(geri).toMatch(/Geri verildi Para bizde/);
    expect(geri).not.toMatch(/Anladım/);
    expect(oku('src/components/ParaUyarisi.tsx')).toMatch(/const gorulen = hal \? \{ tutar: u\.tutar, islenecek: u\.islenecek, kapali: u\.kapali \} : undefined;/);
  });
  it('yazarkasa özelliği kapalı şubede sorulmaz (uç 403 verir); özellik kapanmadan önceki açık uyarı kapatılana dek sorulur', async () => {
    const { paraUyarisiSorulur } = (await load('src/components/ParaUyarisi.tsx')) as { paraUyarisiSorulur: (p: unknown, okc: unknown) => boolean };
    const { VARSAYILAN_PROFIL } = await import('../shared/profil');
    const kapali = { ...VARSAYILAN_PROFIL, ulke: 'KE' };
    expect(paraUyarisiSorulur(null, {})).toBe(true);
    expect(paraUyarisiSorulur(kapali, {})).toBe(false);
    expect(paraUyarisiSorulur(kapali, { paraUyarisi: true })).toBe(true);
  });
  it('olaydan gelen satır kapatılamaz (fişi henüz bilinmiyor); birden çok uyarının sayısı yazar; tutarsız K-302 tutar uydurmaz', async () => {
    const m = await kutu({ uyari: uyari({ id: 'olay:S1', tutar: null }), kalan: 2 });
    expect(m).not.toContain('Anladım');
    expect(metinOf(m)).toMatch(/2/);
    const eksik = metinOf(await kutu({ uyari: uyari({ kod: 'K-302', tutar: null }) }));
    expect(eksik).not.toMatch(/\{|undefined|null|₺/);
    expect(eksik).toMatch(/\(K-302, kayıt 9\)/);
    expect(metinOf(await kutu({ uyari: uyari({ kod: 'K-302' }) }))).toMatch(/250/);
  });
  it('İngilizce ekranda İngilizce', async () => {
    dil('en');
    const m = metinOf(await kutu({ uyari: uyari() }));
    expect(m).toMatch(/\(K-301, record 9\)/);
    expect(m).not.toMatch(/[ğışĞİŞ]/);
  });
  it('şerit kabuğun içinde ve Uzaktan’da yok; canlı olay kutuyu isteksiz açar, müşteri ekranlarında çizilmez', () => {
    const kabuk = oku('src/components/AppShell.tsx');
    expect(kabuk).toMatch(/\{!REMOTE && <ParaUyarisiSeridi \/>\}/);
    const kaynak = oku('src/components/ParaUyarisi.tsx');
    expect(kaynak).not.toMatch(/refetchInterval|setInterval/);
    for (const p of ['src/pages/PickupBoardPage.tsx', 'src/pages/CustomerDisplayPage.tsx']) expect(oku(p)).not.toMatch(/ParaUyarisi|KodSatiri|errorMessage/);
  });
});

describe('hata sınırı', () => {
  type Sinir = { state: unknown; props: Record<string, unknown>; render: () => ReactNode };
  const sinir = async (e: unknown, props: Record<string, unknown> = {}) => {
    const { HataSiniri } = (await load('src/components/HataSiniri.tsx')) as { HataSiniri: { new (p: Record<string, unknown>): Sinir; getDerivedStateFromError: (e: unknown) => Record<string, unknown> } };
    const s = new HataSiniri({ children: 'icerik', ...props });
    s.state = { ...(s.state as object), ...HataSiniri.getDerivedStateFromError(e) };
    return ciz(createElement('div', null, s.render()));
  };
  const cizim = new TypeError("Cannot read properties of undefined (reading 'Ayşe')");
  it('çizimi bozulan ekran ne olduğunu, satışların durduğunu ve K-901’i yazar; ham ileti yok', async () => {
    for (const kokte of [false, true]) {
      const m = await sinir(cizim, { kok: kokte });
      expect(metinOf(m)).toMatch(/Kayıtlı satışlar duruyor/);
      expect(metinOf(m)).toMatch(/K-901/);
      expect(m).not.toMatch(/Cannot read|Ayşe/);
    }
    expect(metinOf(await sinir(new TypeError('Failed to fetch dynamically imported module: /assets/a.js')))).toMatch(/K-105/);
  });
  it('müşterinin gördüğü ekranda ne neden ne kod yazar', async () => {
    for (const pathname of ['/musteri-ekrani', '/cagri']) {
      vi.stubGlobal('location', { hostname: '10.0.0.5', pathname });
      const m = metinOf(await sinir(cizim, { kok: true }));
      expect(m).toBeTruthy();
      expect(m).not.toMatch(/K-\d|kasa|hata|sorun|Kopyala/i);
    }
  });
  it('iki yerde: kökte ve kabuğun içinde (ekran değişince sıfırlanır)', () => {
    expect(oku('src/main.tsx')).toMatch(/<HataSiniri kok>/);
    expect(oku('src/App.tsx')).toMatch(/<HataSiniri resetKey=\{location\.pathname\}>/);
  });
});

describe('Yardım: Son uyarılar ve kod araması', () => {
  it('aranan kod anlatılır; panel kodu panele yönlendirir, bilinmeyen kod bilinmediğini söyler', async () => {
    const { KodKarti } = (await load('src/components/SonUyarilar.tsx')) as { KodKarti: FC<{ kod: string }> };
    expect(metinOf(ciz(createElement(KodKarti, { kod: 'K-301' })))).toMatch(/Ödeme cihazda alındı, adisyona yazılamadı/);
    const panel = metinOf(ciz(createElement(KodKarti, { kod: 'P-101' })));
    expect(panel).toMatch(/Asil yönetim paneli/);
    // Panelin kodu panelde Hata kaydı'nda aranır (panelin Yardım'ı yalnız kodun biçimini anlatır)
    expect(panel).toMatch(/Ayarlar › Hata kaydı/);
    expect(panel).not.toMatch(/Yardım/);
    expect(metinOf(ciz(createElement(KodKarti, { kod: 'K-999' })))).not.toBe(panel);
  });
  it('Yardım’da önce arama; Son uyarılar altında üç satır ve "Tümünü göster", arama yazılınca yerini sonuca bırakır', async () => {
    const { default: HelpPage } = (await load('src/pages/HelpPage.tsx')) as { default: FC };
    const simdi = Date.now();
    useSonUyarilar.setState({ liste: Array.from({ length: 12 }, (_, i) => ({ kod: 'K-201' as const, at: simdi - i * 120_000, yol: '/masalar', kayit: null, surum: null })) });
    expect(ciz(createElement(HelpPage), '/yardim')).toMatch(/placeholder="[^"]*uyarı kodu/);
    const kaynak = oku('src/pages/HelpPage.tsx');
    expect(kaynak.indexOf('<SearchInput')).toBeGreaterThan(0);
    expect(kaynak.indexOf('<SearchInput')).toBeLessThan(kaynak.indexOf('<SonUyarilarKarti'));
    const { SonUyarilarListesi } = (await load('src/components/SonUyarilar.tsx')) as { SonUyarilarListesi: FC<{ liste: unknown[] }> };
    const satir = (n: number) => [...ciz(createElement(SonUyarilarListesi, { liste: useSonUyarilar.getState().liste.slice(0, n) })).matchAll(/data-kod=/g)].length;
    expect([satir(12), satir(3), satir(2)]).toEqual([3, 3, 2]);
    expect(metinOf(ciz(createElement(SonUyarilarListesi, { liste: useSonUyarilar.getState().liste })))).toMatch(/Tümünü göster \(12\)/);
    expect(metinOf(ciz(createElement(SonUyarilarListesi, { liste: useSonUyarilar.getState().liste.slice(0, 3) })))).not.toMatch(/Tümünü göster/);
    expect(kaynak).toMatch(/\{!needle && <SonUyarilarKarti/);
  });
});

describe('yazma işinin sonucu: "olmadı" yalnız kesinse denir', () => {
  const OLMADI = 'Etiketler basılamadı';
  const BELIRSIZ = 'Etiketlerin basılıp basılmadığı belli değil; yazıcıya ve ekrandaki baskı durumuna bakın';
  it.each([
    ['yanıt gelmedi', new ApiError(0, 'Sunucuya ulaşılamadı', 'network', { yazma: true }), `${BELIRSIZ}. (K-201)`],
    ['süre doldu', new ApiError(0, 'Sunucuya ulaşılamadı', 'network', { yazma: true, zamanAsimi: true }), `${BELIRSIZ}. (K-202)`],
    ['sunucu bozuldu', new ApiError(500, 'x', 'internal', { kod: 'K-900', kayit: 8 }), `${BELIRSIZ}. (K-900, kayıt 8)`],
    ['yanıttan sonra ekran bozuldu', new TypeError('gizli Ayşe'), `${BELIRSIZ}. (K-901)`],
    ['sunucu geri çevirdi', new ApiError(409, 'Yazıcı bağlı değil', 'printer', {}), `${OLMADI}. Yazıcı bağlı değil`],
    ['sunucu nedenini söyledi', new ApiError(503, 'Yazıcı meşgul', 'busy', {}), `${OLMADI}. Yazıcı meşgul`],
  ])('%s', async (_ad, hata, beklenen) => {
    const { yazmaHatasi } = (await load('src/lib/ekran-hatasi.ts')) as { yazmaHatasi: (e: unknown, olmadi: string, belirsiz: string, dil?: 'tr' | 'en') => string };
    expect(yazmaHatasi(hata, OLMADI, BELIRSIZ, 'tr')).toBe(beklenen);
  });
  it('sunucu geri aldığını söylediyse ya da yetki yoksa kesin: "olmadı"', async () => {
    const { yazmaHatasi } = (await load('src/lib/ekran-hatasi.ts')) as { yazmaHatasi: (e: unknown, olmadi: string, belirsiz: string, dil?: 'tr' | 'en') => string };
    expect(yazmaHatasi(new ApiError(500, 'x', 'internal', { kod: 'K-101', yazilmadi: true }), OLMADI, BELIRSIZ, 'tr')).toMatch(/^Etiketler basılamadı\. .*\(K-101\)$/);
    expect(yazmaHatasi(new ApiError(403, 'Yetkiniz yok', 'forbidden', {}), OLMADI, BELIRSIZ, 'tr')).toBe('Etiketler basılamadı. Yetkiniz yok');
  });
  it('etiket basma, süren iş, raf listesi ve yeni satış bunu kullanır', () => {
    for (const [dosya, anahtar] of [
      ['src/pages/EtiketPage.tsx', 'etiket.basilamadi'],
      ['src/components/etiket/IsKarti.tsx', 'etiket.is.olmadi'],
      ['src/components/etiket/RafListesi.tsx', 'etiket.raf.kapanamadi'],
      ['src/pages/order/perakende/PerakendeSatis.tsx', 'perakende.yeniSatisAcilamadi'],
    ] as const)
      expect(oku(dosya), dosya).toContain(`yazmaHatasi(e, t('${anahtar}'), t('${anahtar}.belirsiz'))`);
  });
});

describe('bekleyen sipariş ve basılamayan nüsha', () => {
  it('K-205 nedeni söyler: sunucunun cümlesi ya da kodun başlığı; ham ileti yok', async () => {
    const { bekleyenRedMetni } = (await load('src/lib/outbox.ts')) as { bekleyenRedMetni: (e: unknown, dil: 'tr' | 'en') => string };
    expect(bekleyenRedMetni(new ApiError(409, 'Adisyon kapalı.', 'closed', {}), 'tr')).toMatch(/Adisyon kapalı\. .*\(K-205\)$/);
    expect(bekleyenRedMetni(new ApiError(409, 'Adisyon kapalı.', 'closed', {}), 'tr')).not.toMatch(/\.\./);
    expect(bekleyenRedMetni(new ApiError(500, 'x', 'internal', { kod: 'K-900', kayit: 8 }), 'tr')).toMatch(/\(K-205, kayıt 8\)$/);
    expect(bekleyenRedMetni(new TypeError('gizli Ayşe'), 'tr')).not.toMatch(/Ayşe/);
  });
  it('K-205 hangi adisyonlar olduğunu yazar: aynı nedenle geri gelen birkaç masa tek cümlede, hepsinin adıyla', async () => {
    const { bekleyenRedMetni, redGruplari } = (await load('src/lib/outbox.ts')) as {
      bekleyenRedMetni: (e: unknown, dil: 'tr' | 'en', yer?: string) => string;
      redGruplari: (r: { ad?: string; hata: unknown }[]) => { hata: unknown; yer: string }[];
    };
    const redMetinleri = (r: { ad?: string; hata: unknown }[], dil: 'tr' | 'en') => redGruplari(r).map((g) => bekleyenRedMetni(g.hata, dil, g.yer));
    const tukendi = () => new ApiError(409, 'Matcha Affogato tükendi', 'out_of_stock', {});
    const kapali = new ApiError(409, 'Adisyon kapalı.', 'closed', {});
    const redler = [{ ad: 'S4 #12', hata: tukendi() }, { ad: 'S5 #13', hata: kapali }, { ad: 'S6 #14', hata: tukendi() }];
    expect(redMetinleri(redler, 'tr')).toEqual([
      'S4 #12, S6 #14: bekleyen sipariş kabul edilmedi. Matcha Affogato tükendi. Ürünler sepete geri kondu. (K-205)',
      'S5 #13: bekleyen sipariş kabul edilmedi. Adisyon kapalı. Ürünler sepete geri kondu. (K-205)',
    ]);
    expect(redMetinleri(redler, 'en')[0]).toMatch(/^S4 #12, S6 #14: .*basket.*\(K-205\)$/);
    // Adı bilinmeyen (önceki sürümün cihazda bıraktığı kayıt) kaybolmaz: adsız cümleyle, adlılardan ayrı
    const adsiz = redMetinleri([{ ad: 'S4 #12', hata: tukendi() }, { hata: tukendi() }], 'tr');
    expect(adsiz).toHaveLength(2);
    expect(adsiz[1]).toMatch(/^Bekleyen sipariş kabul edilmedi: Matcha Affogato tükendi\./);
  });
  it('aynı turda reddedilen üç masadan üçü de söylenir, sepetine döner; ulaşılamayan bekler', async () => {
    const { bekleyenleriGonder } = (await load('src/lib/outbox.ts')) as { bekleyenleriGonder: (yolla: (id: string) => Promise<unknown>) => Promise<{ giden: string[]; donen: { orderId: string; ad?: string }[] }> };
    const { useCart, queueBatch } = (await load('src/lib/cart.ts')) as typeof import('../src/lib/cart');
    useCart.setState({ byOrder: {}, batches: {} });
    const satir = (key: string) => ({ key, productId: 'latte', size: 'TEK' as const, qty: 1, options: [], note: '' });
    for (const [id, ad] of [['a', 'S4 #12'], ['b', 'S5 #13'], ['c', 'S6 #14'], ['d', 'S7 #15'], ['e', 'Paket #16']]) queueBatch(id, { id: `g-${id}`, ad, lines: [satir(`k-${id}`)], hold: false, at: 1 });
    const sonuc = await bekleyenleriGonder(async (id) => {
      if (id === 'd') throw new ApiError(0, 'yok', 'network', {});
      if (id !== 'e') throw new ApiError(409, 'Matcha Affogato tükendi', 'out_of_stock', {});
    });
    expect(sonuc.giden).toEqual(['e']);
    expect(sonuc.donen.map((x) => x.ad)).toEqual(['S4 #12', 'S5 #13', 'S6 #14']);
    expect(Object.keys(useCart.getState().batches)).toEqual(['d']);
    expect(Object.keys(useCart.getState().byOrder)).toEqual(['a', 'b', 'c']);
    useCart.setState({ byOrder: {}, batches: {} });
  });
  it('alınamayan ya da basılamayan nüsha fiş başına bir kez haber verilir, basılınca verilmez', async () => {
    const soylenen: string[] = [];
    let bozuk = true;
    const api = {
      pending: async () => [{ id: 'F1' }, { id: 'F2' }],
      claim: async (id: string) => {
        if (id === 'F2') throw new Error('ulaşılamadı');
        return { receiptId: id, claim: 'c' } as never;
      },
      printed: async () => undefined,
      birak: async () => undefined,
    };
    const q = storeCopyQueue(api, async () => {
      if (bozuk) throw new Error('kâğıt bitti');
    }, { hata: (id) => void soylenen.push(id) });
    await q.sync();
    await q.sync();
    expect(soylenen.sort()).toEqual(['F1', 'F2']);
    bozuk = false;
    await q.sync();
    expect(soylenen).toHaveLength(2);
  });
});

describe('Hata kaydının Kopyala’sı', () => {
  const satir: HataSatiri = { id: 12, at: 1_798_000_000_000, sonAt: 1_798_000_060_000, sayi: 3, kaynak: 'ekran', ileti: 'TypeError: x', yer: '/masalar', ayrinti: 'K-901 · 0.136.0\nat a (b.js)' };
  it('sürüm ve bağlantılar kayıt yokken de yazar; bağlantının kendi hata metni yazılmaz', () => {
    const durum = { internet: { state: 'yok' }, lafmaliyet: { configured: true, pending: 2, failing: 1 }, menu: { linked: true, state: { lastError: 'http://10.0.0.9 gizli' } }, cloud: { configured: false } };
    const m = hataKaydiMetni({ satirlar: [], kasa: surumSatiri({ surum: '0.136.0', build: 12, commit: 'a1b2c3d4e5' }), ekran: '0.135.1', sube: 'Ornek', durum, now: 1_798_000_000_000 });
    expect(m).toMatch(/^AsilPOS hata kaydı\nSaat: .+\nKasa programı: 0\.136\.0 \(derleme 12, a1b2c3d\)\nEkran: 0\.135\.1\nŞube: Ornek\nİnternet: yok\n/);
    expect(m).toMatch(/Asil yönetim paneli: hata var, 2 gün bekliyor/);
    expect(m).toMatch(/AsilPOS Uzaktan: bağlı değil/);
    expect(m).toMatch(/Kayıtlı hata yok$/);
    expect(m).not.toMatch(/10\.0\.0\.9|gizli/);
    expect(baglantiSatirlari(null)).toEqual([]);
    expect(hataKaydiMetni({ satirlar: [satir], kasa: null, ekran: null, sube: null, durum: null, now: 1 })).toMatch(/\(3 kez, ilki .+\) · kayıt 12 · Ekran · \/masalar\nTypeError: x\nK-901/);
  });
  it('satırın kodu ayrıntının ilk satırından; eski satırda kaynağından', () => {
    expect(satirKodu(satir)).toEqual({ kod: 'K-901', surum: '0.136.0' });
    expect(satirKodu({ kaynak: 'sunucu', ayrinti: 'K-101\nat' })).toEqual({ kod: 'K-101', surum: null });
    expect(satirKodu({ kaynak: 'surec', ayrinti: 'at x' })).toEqual({ kod: 'K-900', surum: null });
    expect(satirKodu({ kaynak: 'sunucu', ayrinti: 'K-101 · 10.0.0.5' })).toEqual({ kod: 'K-900', surum: null });
  });
});
