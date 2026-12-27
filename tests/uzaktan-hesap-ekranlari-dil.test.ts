import { readdirSync, readFileSync } from 'node:fs';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createElement, type FC, type ReactNode } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter } from 'react-router';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { cevir, type DilAnahtari, en, tr } from '@shared/dil';
import { DENEME_OZETI, type KontrolPaneli } from '@shared/kontrol';
import { demoPanel } from '../api/_kontrol';
import ozet from '../api/demo-ozet.json';
import type * as yardimci from '../src/pages/kontrol/yardimci';

/**
 * AsilPOS Uzaktan'ın hesap ekranları (Ekip, Roller, Erişim, Geçmiş, Hesabım, Sürüm) ve giriş sayfası İngilizce: hesabı
 * İngilizce olan kişi bu ekranlarda Türkçe söz görmez (veri dışında: adlar, sunucunun yazdığı işlem özeti). Türkçe çizim
 * önceki sürümle bayt bayt aynı: tests/uzaktan-dil-ekranlar.test.ts. Asistan kartı da (K4)
 */
vi.mock('@/components/ui/Modal', () => ({
  Modal: ({ title, subtitle, children, footer }: { title: ReactNode; subtitle?: ReactNode; children: ReactNode; footer?: ReactNode }) => createElement('div', { role: 'dialog' }, createElement('h2', null, title), createElement('p', null, subtitle), children, footer),
}));

const AN = Date.parse('2026-12-14T21:40:00+03:00');
const TR_HARF = /[çğıöşüÇĞİÖŞÜ]/;
/** Türkçe harf taşımayan ama Türkçe olan sözcükler: harf denetiminden kaçmasın */
const TURKCE_ASCII = new Set(['kaydet', 'tamam', 'sil', 'ekle', 'masa', 'kasa', 'kasada', 'kasaya', 'adet', 'tutar', 'fiyat', 'personel', 'rol', 'roller', 'sahip', 'hesap', 'parola', 'parolalı', 'kapat', 'kodu', 'davet', 'bekliyor', 'bekleyen', 'yeni', 'son', 'yok', 'etkin', 'ekip', 'siz', 'ad', 'kendi', 'uygula', 'iptal', 'gonder', 'oturum', 'panele', 'kurulu', 'sabit', 'onay', 'degil', 'neden']);
const yukle = async <T,>(yol: string) => (await import(/* @vite-ignore */ yol)) as T;
type Bilesen = FC<Record<string, unknown>>;

/** Çizimin metni ve ipuçları; TR | EN'in kendi dilinde okunan "Türkçe"si (`lang="tr"`) sayılmaz */
const metinler = (ham: string) => {
  const html = ham.replace(/<span lang="tr"[\s\S]*?<\/span>/g, '');
  const oz = [...html.matchAll(/(?:title|aria-label|placeholder)="([^"]*)"/g)].map((m) => m[1]);
  return `${html.replace(/<[^>]+>/g, ' ')} ${oz.join(' ')}`.replace(/&#x27;/g, "'").replace(/&quot;/g, '"').replace(/&amp;/g, '&');
};
/** Veride geçmeyen Türkçe sözcükler */
function turkce(html: string, veri: string): string[] {
  // Ortam değişkeninin adı ve e-posta adresi veridir
  const sozcukler = metinler(html).replace(/ASILPOS_\w+|\S+@\S+/g, '').split(/[^\p{L}]+/u).filter(Boolean);
  return [...new Set(sozcukler.filter((s) => (TR_HARF.test(s) || TURKCE_ASCII.has(s.toLowerCase())) && !veri.includes(s)))];
}

const SURUM = {
  sabit: { build: 1765000000, surum: '0.78.0', at: AN - 3 * 3_600_000, kim: 'sahip@ornek.example', neden: 'Printer', donus: true },
  donuldu: true,
  hata: null,
  surumler: [
    { build: 1766000000, surum: '0.79.0', tarih: '2026-12-13T10:00:00Z', not: null, ozet: [], goc: null, menuKipleri: null, menuKipSeviyesi: 0, profilSeviyesi: 0, denetimler: [], engel: null, kurulu: false, kalEngel: null },
    { build: 1765000000, surum: '0.78.0', tarih: '2026-12-10T10:00:00Z', not: null, ozet: [], goc: null, menuKipleri: null, menuKipSeviyesi: 0, profilSeviyesi: 0, denetimler: [{ kod: 'gun', ad: 'Gün kapalı', tamam: false, mesaj: 'Kasada gün açık' }], engel: 'Kasada gün açık', kurulu: true, kalEngel: null },
  ],
};
const ornek = demoPanel(AN, '0.79.0');
const panel = { ...ornek, demo: false, kasa: { ...ornek.kasa!, sonGorulme: AN - 60_000 }, surum: SURUM, kurulum: 'kasa-tuzla' } as unknown as KontrolPaneli;
const UYELER = {
  uyeler: [
    { eposta: panel.ben.eposta ?? 'sahip@ornek.example', rol: 'sahip', durum: 'aktif', sabit: true, at: AN, davetBitis: null, ikiAdim: true, ikiAdimSifirlama: { at: AN, kim: 'ortam' } },
    { eposta: 'mudur@ornek.example', rol: 'yonetici', durum: 'aktif', sabit: false, at: AN, davetBitis: null, ikiAdim: true, ikiAdimSifirlama: null },
    { eposta: 'izler@ornek.example', rol: 'izleyici', durum: 'davet', sabit: false, at: AN, davetBitis: AN + 86_400_000, subeler: ['kasa-tuzla'] },
    { eposta: 'bos@ornek.example', rol: 'izleyici', durum: 'aktif', sabit: false, at: AN, davetBitis: null, subeler: [] },
    { eposta: 'ortak@ornek.example', rol: 'sahip', durum: 'aktif', sabit: true, at: AN, davetBitis: null, cikinca: { rol: 'yonetici', subeler: ['kasa-tuzla'] } },
  ],
};
/** Panel erişiminin geçmişi (yalnız sahip görür), yeniden eskiye */
const erisimSatiri = (n: number, ozet: string, subeler?: string[] | null) => ({ id: `k_erisim${n}`, tur: 'uye.islem', ozet, kim: n % 2 ? 'sahip@ornek.example' : 'ortak@ornek.example', at: AN - n * 3_600_000, durum: 'uygulandi', mesaj: null, bitti: null, ...(subeler === undefined ? {} : { subeler }) });
const UYE_GECMISI = [
  erisimSatiri(1, 'Göreceği şubeler değişti: mudur@ornek.example', ['kasa-tuzla']),
  erisimSatiri(2, 'Rol değişti: izler@ornek.example (Yönetici → Yalnız görür)'),
  erisimSatiri(3, 'Panele davet: izler@ornek.example (Yönetici)', null),
  erisimSatiri(4, 'İki adımlı giriş sıfırlandı: mudur@ornek.example'),
  erisimSatiri(5, 'Panelden kaldırıldı: eski@ornek.example'),
];
const veri = JSON.stringify([panel.durum?.personel, panel.bekleyen, panel.gecmis, ornek.durum?.personel, ornek.bekleyen, ornek.gecmis, ozet.bootstrap.settings, 'Uzaktan']);

let KontrolPage: Bilesen;
let RemoteLoginPage: Bilesen;
let SurumBolumu: Bilesen;
let SubeFormu: Bilesen;
let y: typeof yardimci;
let dilMod: typeof import('../src/lib/dil');
let authMod: typeof import('../src/lib/auth');
let sozlukMod: typeof import('@shared/dil');

const ciz = (qc: QueryClient, yol: string, b: Bilesen, props: Record<string, unknown> = {}) => {
  const html = renderToStaticMarkup(createElement(QueryClientProvider, { client: qc }, createElement(MemoryRouter, { initialEntries: [yol] }, createElement(b, props))));
  qc.clear();
  return html;
};
const istemci = () => new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: Infinity, enabled: false } } });
function sayfa(sekme: string, p: KontrolPaneli = panel, uyeGecmisi: object[] | null = UYE_GECMISI) {
  const qc = istemci();
  qc.setQueryData(['bootstrap'], { ...ozet.bootstrap, products: ozet.bootstrap.products.slice(0, 4), serverTime: AN });
  qc.setQueryData(['kontrol', 'durum'], p);
  qc.setQueryData(['kontrol', 'uyeler'], UYELER);
  if (uyeGecmisi) qc.setQueryData(['kontrol', 'uye-gecmis'], { gecmis: uyeGecmisi });
  qc.setQueryData(['uzaktan', 'dukkanlar'], [{ id: 'kasa-tuzla', ad: 'Tuzla', at: AN }]);
  qc.setQueryData(['kontrol', 'iki-adim'], { acik: true, sifirlama: true });
  return ciz(qc, `/uzaktan-yonetim?sekme=${sekme}`, KontrolPage);
}
const giris = (kurulum: Record<string, unknown>) => {
  const qc = istemci();
  qc.setQueryData(['uzaktan', 'kurulum'], { secret: true, password: true, redis: true, snapshotAt: null, demo: false, open: false, ...kurulum });
  return ciz(qc, '/', RemoteLoginPage);
};

beforeAll(async () => {
  vi.useFakeTimers({ toFake: ['Date'], now: AN });
  vi.stubEnv('VITE_ASILPOS_UZAKTAN', '1');
  vi.resetModules();
  dilMod = await yukle('../src/lib/dil');
  authMod = await yukle('../src/lib/auth');
  sozlukMod = await yukle('../shared/dil/index');
  ({ default: KontrolPage } = await yukle<{ default: Bilesen }>('../src/pages/kontrol/KontrolPage'));
  ({ RemoteLoginPage } = await yukle<{ RemoteLoginPage: Bilesen }>('../src/pages/RemoteLoginPage'));
  ({ SurumBolumu } = await yukle<{ SurumBolumu: Bilesen }>('../src/pages/kontrol/SurumBolumu'));
  ({ SubeFormu } = await yukle<{ SubeFormu: Bilesen }>('../src/pages/kontrol/SubeSecimi'));
  y = await yukle('../src/pages/kontrol/yardimci');
}, 120_000);
afterAll(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
  vi.resetModules();
});

/** Oturumdaki üye; sunucuda çizimde zustand kancası ilk durumu verdiği için oraya da yazılır */
function uye(me: unknown) {
  authMod.useAuth.setState({ me: me as never });
  Object.assign(authMod.useAuth.getInitialState(), { me });
}
/** Üyenin dili (`me.dil`) uygulanmış oturum */
function oturum(dil: 'tr' | 'en' | undefined) {
  uye({ id: 'uzaktan', name: 'x', role: 'patron', color: '#000', permissions: [], maxDiscountPct: 0, ...(dil ? { dil } : {}) });
  dilMod.kisiDiliniKur(dil);
}

describe('hesabı İngilizce olan kişi', () => {
  it('Ekip, Roller, Erişim, Geçmiş ve Hesabım Türkçe söz bırakmaz; sekme adları da İngilizce', () => {
    oturum('en');
    for (const sekme of ['ekip', 'roller', 'erisim', 'gecmis', 'hesap'])
      for (const p of [panel, { ...panel, ben: { eposta: 'izler@ornek.example', rol: 'izleyici' } } as KontrolPaneli, ornek]) {
        const html = sayfa(sekme, p);
        expect(turkce(html, veri), `${sekme} ${p.ben.rol}`).toEqual([]);
        for (const ad of ['Staff', 'Roles', 'Menu', 'Till', 'History', 'My account']) expect(metinler(html), sekme).toContain(ad);
      }
    expect(metinler(sayfa('hesap'))).toMatch(/Screen language[\s\S]*Saved to your account/);
    // Dil seçmemiş üyede kart Türkçe ve TR işaretli; oturum yoksa (parolasız görünüm) kart yok
    oturum(undefined);
    const bos = sayfa('hesap');
    expect(metinler(bos)).toMatch(/Ekran dili[\s\S]*Seçilmedi: /);
    expect(bos).toMatch(/aria-pressed="true"[^>]*>TR</);
    uye(null);
    expect(metinler(sayfa('hesap'))).not.toContain('Ekran dili');
  });

  it('göreceği şubeler: satır, davetteki soru ve pencere İngilizce; Türkçede bugünkü metin', () => {
    oturum('en');
    for (const s of ['All branches', 'Branches: ', 'No branches to see', 'After ownership: Admin · Branches: ']) expect(metinler(sayfa('erisim'))).toContain(s);
    const pencere = (i: number) => ciz(istemci(), '/', SubeFormu, { uye: UYELER.uyeler[i], onClose: () => {}, onKayit: () => {} });
    // Veri göndermeyen şube kimliğinin başıyla yazılır ("kasa-t")
    for (const i of [1, 2, 4]) expect(turkce(pencere(i), 'kasa-t'), UYELER.uyeler[i]!.eposta).toEqual([]);
    expect(metinler(pencere(4))).toMatch(/Admin[\s\S]*View only/);
    oturum(undefined);
    expect(metinler(sayfa('erisim'))).toContain('Sahiplikten çıkınca: Yönetici · Şubeler: ');
    expect(metinler(pencere(4))).toMatch(/Yönetici[\s\S]*Yalnız görür/);
  });

  it('Sürüm bölümü İngilizce: nedenler, sabitleme, liste ve onayın kasası', () => {
    oturum('en');
    const cevrimdisi = { ...panel, kasa: { ...panel.kasa!, sonGorulme: AN - 3_600_000 } } as KontrolPaneli;
    for (const p of [panel, cevrimdisi, { ...panel, ben: { eposta: 'm@ornek.example', rol: 'yonetici' } } as KontrolPaneli])
      for (const kap of ['kart', 'bolum']) {
        const html = ciz(istemci(), '/', SurumBolumu, { kap, panel: p, neden: (tur: string) => y.islemNedeni(p, tur as never), genel: null, gonder: async () => ({}) });
        expect(turkce(html, 'Merkez'), `${kap} ${p.ben.rol}`).toEqual([]);
      }
    const enT: yardimci.Ceviri = (k, d) => cevir('en', k, d);
    expect(y.donusKasaAdi('Tuzla', '0.79.0', true, enT)).toBe('Tuzla till (0.79.0)');
    expect(y.donusKasaAdi(null, null, true, enT)).toBe('This branch’s till (version not known)');
  });

  it('hesap ekranının işlemi hesabın dilinde duyurulur, mağazanınki ekranın dilinde', () => {
    const enT: yardimci.Ceviri = (k, d) => cevir('en', k, d);
    const trT: yardimci.Ceviri = (k, d) => cevir('tr', k, d);
    const g = (tur: string) => ({ tur, durum: 'uygulandi', ozet: 'x', mesaj: null }) as Parameters<typeof y.sonucDuyurusu>[0];
    const ingilizceHesap = y.hesapDuyurulari(enT);
    expect(ingilizceHesap.sonucDuyurusu(g('personel.pin'), trT)?.duyuru).toBe('Applied: x');
    expect(ingilizceHesap.sonucDuyurusu(g('urun.satis'), trT)?.duyuru).toBe('Uygulandı: x');
    // Dil seçmemiş üye: bugünkü gibi Türkçe
    expect(y.hesapDuyurulari(trT).sonucDuyurusu(g('personel.pin'), enT)?.duyuru).toBe('Uygulandı: x');
  });
});

/** Mağaza sekmelerinin metinleri Geçmiş sekmesini kişinin ekranındaki adıyla söyler (`{gecmis}`) */
describe('Menü ve Kasa sekmelerinde Geçmiş’in adı', () => {
  const GECMISLI = (Object.keys(tr) as DilAnahtari[]).filter((k) => tr[k].includes('{gecmis}'));

  it('İngilizce gören kişide “History”, dil seçmemiş kişinin İngilizce mağazasında sekmenin Türkçe adı; Türkçede bugünkü metin', () => {
    const enT: yardimci.Ceviri = (k, d) => cevir('en', k, d);
    const trT: yardimci.Ceviri = (k, d) => cevir('tr', k, d);
    const kuyrukta = { ...panel, bekleyen: [{ tur: 'gun.sonu' }] } as unknown as KontrolPaneli;
    const simdi = panel.kasa!.sonGorulme!;
    expect(y.gunSonuNedeni(kuyrukta, simdi, y.gecmisAdiyla(enT, enT))).toBe('An end-of-day request is queued: the result shows in History once the till takes it; to cancel, use Undo');
    expect(y.gunSonuNedeni(kuyrukta, simdi, y.gecmisAdiyla(enT, trT))).toContain('shows in Geçmiş once');
    expect(y.gunSonuNedeni(kuyrukta, simdi)).toBe('Gün sonu isteği sırada: kasa alınca sonucu Geçmiş’te görünür; vazgeçmek için Geri al');
    expect(y.paylasilanNotu()).toBe('Aynı adlı başka satır var: bekleyen istek buradan iptal edilmez (Geçmiş’ten edilir); dokunursanız bu satır için yeni istek gider');
    // 16 metin ve ikisinin mağaza sözü (`magaza.`)
    expect(GECMISLI.length).toBe(18);
    for (const k of GECMISLI) {
      expect(y.gecmisAdiyla(enT, enT)(k), k).toContain('History');
      expect(y.gecmisAdiyla(enT, enT)(k), k).not.toMatch(/\{gecmis\}|Geçmiş/);
      expect(y.TR(k), k).toContain('Geçmiş’');
    }
  });

  it('sekmede çizilen metin sekmenin adıyla aynı', () => {
    const kuyrukta = { ...panel, bekleyen: [...(panel.bekleyen ?? []), { ...ornek.gecmis![0]!, id: 'k-gs', tur: 'gun.sonu', durum: 'bekliyor', ozet: 'x' }] } as unknown as KontrolPaneli;
    oturum('en');
    expect(metinler(sayfa('kasa', kuyrukta))).toContain('the result shows in History once');
    // Dil seçmemiş üye, İngilizce mağaza: sekmenin adı Türkçe, cümle onu söyler
    oturum(undefined);
    sozlukMod.etkinDiliKur('en');
    dilMod.useDil.setState({ dil: 'en' });
    const magaza = metinler(sayfa('kasa', kuyrukta));
    sozlukMod.etkinDiliKur('tr');
    dilMod.useDil.setState({ dil: 'tr' });
    expect(magaza).toContain('the result shows in Geçmiş once');
  });

  it('`{gecmis}` geçen metni kullanan bileşen çeviriyi `useYonetimT` ile alır', () => {
    const dizin = new URL('../src/pages/', import.meta.url);
    const yardimcilar = ['gunSonuNedeni(', 'acilisNedeni(', 'menuPanelNedeni(', 'geriAlKarari(', 'paylasilanNotu('];
    let bulunan = 0;
    for (const ad of readdirSync(dizin, { recursive: true }) as string[]) {
      if (!ad.endsWith('.tsx')) continue;
      for (const parca of readFileSync(new URL(ad, dizin), 'utf8').split(/\n(?=(?:export )?(?:default )?function )/)) {
        if (!GECMISLI.some((k) => parca.includes(`t('${k}'`)) && !yardimcilar.some((f) => parca.includes(f))) continue;
        bulunan++;
        expect(parca, `${ad}: ${parca.slice(0, 60)}`).toContain('const t = useYonetimT();');
      }
    }
    expect(bulunan).toBeGreaterThanOrEqual(6);
  });
});

describe('denemeyi bitirme isteği beklerken', () => {
  const SAYILAR = { iz: 'a'.repeat(32), kalan: { sayim: 2, malKabul: 1, cikis: 0, transfer: 0, urun: 3, adet: 150, musteri: 0 }, silinen: { satis: 3, odeme: 3, iade: 0, gun: 1, kasaHareketi: 0 }, ek: { musteri: 0, denetim: 0, fis: 0, platform: 0, rezervasyon: 0 }, degisen: 0, liste: [], toplam: 0, urun: 0, gorulmeli: false, panelDisi: 0, kapanan: [] };
  const satir = (ek: object) => ({ ...ornek.gecmis![0]!, id: 'k-deneme', tur: 'deneme.bitir', ozet: DENEME_OZETI.bitir, kim: 'sahip@ornek.example', at: AN - 5 * 60_000, durum: 'bekliyor', mesaj: null, bitti: null, ...ek });
  const bekleyen = (sonGorulme: number, gecmis: object[] = []) =>
    ({ ...panel, kasa: { ...panel.kasa!, sonGorulme, gunAcik: false }, bekleyen: [satir({})], gecmis, durum: { ...panel.durum!, gun: null, turler: [...panel.durum!.turler, 'deneme.bitir'], deneme: { at: AN - 6 * 60_000, sube: 'Example Shop', sayilar: SAYILAR } } }) as unknown as KontrolPaneli;
  const dk = { dk: 30 };

  it.each([['tr', AN - 60_000], ['en', AN - 60_000], ['tr', AN - 15 * 60_000], ['en', AN - 15 * 60_000]] as const)('%s, son görülme %d: kart, üst kart, uyarı ve Geçmiş 30 dakikayı ve geri almayı söyler', (dil, sonGorulme) => {
    oturum(dil);
    sozlukMod.etkinDiliKur(dil);
    dilMod.useDil.setState({ dil });
    try {
      const cevrimici = AN - sonGorulme < 10 * 60_000;
      const y2 = (k: DilAnahtari, d?: Record<string, string | number>) => cevir(dil, k, d);
      const kasa = metinler(sayfa('kasa', bekleyen(sonGorulme)));
      expect(kasa).toContain(y2('kontrol.kart.notDeneme', dk));
      expect(kasa).not.toContain(y2('kontrol.kart.notCevrimici'));
      expect(kasa).not.toContain(y2('kontrol.kart.notCevrimdisi'));
      expect(kasa).not.toContain(y2('kontrol.uyari.cevrimdisiMetin'));
      expect(kasa.includes(y2('kontrol.uyari.cevrimdisiDeneme', dk))).toBe(!cevrimici);
      expect(kasa).toContain(y2('denemeUzak.bekliyor'));
      const gecmis = metinler(sayfa('gecmis', bekleyen(sonGorulme)));
      expect(gecmis).toContain(y2('hesap.gecmis.bekleyenNotDeneme', dk));
      expect(gecmis).not.toContain(y2('hesap.gecmis.bekleyenNot'));
      expect(gecmis).toContain(y2('sunucu.deneme.ozetBitir'));
      // Sayı isteği beklerken de 30 dakika yazar, "bitirme isteği" denmez
      const sayi = (ek: object = {}) => ({ ...bekleyen(sonGorulme), bekleyen: [satir({ ozet: DENEME_OZETI.onizle, ...ek })] }) as unknown as KontrolPaneli;
      const sayiGecmis = metinler(sayfa('gecmis', sayi()));
      expect(sayiGecmis).toContain(y2('hesap.gecmis.bekleyenNotSayi', dk));
      expect(sayiGecmis).not.toContain(y2('hesap.gecmis.bekleyenNot'));
      const sayiKasa = metinler(sayfa('kasa', sayi()));
      expect(sayiKasa).toContain(y2('kontrol.kart.notSayi', dk));
      expect(sayiKasa.includes(y2('kontrol.uyari.cevrimdisiSayi', dk))).toBe(!cevrimici);
      const sayiAlindi = metinler(sayfa('kasa', sayi({ teslim: true })));
      expect(sayiAlindi).toContain(y2('kontrol.kart.notSayiAlindi'));
      expect(sayiAlindi.includes(y2('kontrol.uyari.cevrimdisiSayiAlindi'))).toBe(!cevrimici);
      for (const html of [sayiKasa, sayiAlindi]) for (const k of ['kontrol.kart.notDeneme', 'kontrol.kart.notDenemeAlindi', 'kontrol.kart.notCevrimdisi', 'kontrol.uyari.cevrimdisiMetin', 'kontrol.uyari.cevrimdisiDeneme', 'kontrol.uyari.cevrimdisiDenemeAlindi'] as const) expect(html).not.toContain(y2(k, dk));
    } finally {
      sozlukMod.etkinDiliKur('tr');
      dilMod.useDil.setState({ dil: 'tr' });
    }
  });

  it.each(['tr', 'en'] as const)('%s: Geri al yalnız kartı olan sahibe söylenir; öbür üyeler süreyi okur', (dil) => {
    oturum(dil);
    sozlukMod.etkinDiliKur(dil);
    dilMod.useDil.setState({ dil });
    try {
      const y2 = (k: DilAnahtari, d?: Record<string, string | number>) => cevir(dil, k, d);
      for (const rol of ['sahip', 'yonetici', 'izleyici'] as const) {
        const p = bekleyen(AN - 60_000);
        const html = metinler(sayfa('kasa', { ...p, ben: { ...p.ben, rol } }));
        expect(html, rol).toContain(y2('kontrol.kart.notDeneme', dk));
        expect(html.includes(y2('kontrol.kart.notDenemeGeriAl')), rol).toBe(rol === 'sahip');
      }
    } finally {
      sozlukMod.etkinDiliKur('tr');
      dilMod.useDil.setState({ dil: 'tr' });
    }
  });

  it.each([['tr', AN - 60_000], ['en', AN - 60_000], ['tr', AN - 15 * 60_000], ['en', AN - 15 * 60_000]] as const)('%s, son görülme %d: kasanın aldığı istek için ulaşma süresi ve geri alma yazılmaz', (dil, sonGorulme) => {
    oturum(dil);
    sozlukMod.etkinDiliKur(dil);
    dilMod.useDil.setState({ dil });
    try {
      const y2 = (k: DilAnahtari, d?: Record<string, string | number>) => cevir(dil, k, d);
      const p = { ...bekleyen(sonGorulme), bekleyen: [satir({ teslim: true })] } as unknown as KontrolPaneli;
      const kasa = metinler(sayfa('kasa', p));
      expect(kasa).toContain(y2('kontrol.kart.notDenemeAlindi'));
      for (const k of ['kontrol.kart.notDeneme', 'kontrol.uyari.cevrimdisiDeneme'] as const) expect(kasa).not.toContain(y2(k, dk));
      expect(kasa).not.toContain(y2('kontrol.kart.notDenemeGeriAl'));
      expect(kasa.includes(y2('kontrol.uyari.cevrimdisiDenemeAlindi'))).toBe(AN - sonGorulme >= 10 * 60_000);
      const gecmis = metinler(sayfa('gecmis', p));
      expect(gecmis).toContain(y2('kontrol.neden.kasaAldi'));
    } finally {
      sozlukMod.etkinDiliKur('tr');
      dilMod.useDil.setState({ dil: 'tr' });
    }
  });

  it.each(['tr', 'en'] as const)('%s: sonuç sayfa kapalıyken geldiyse de kartın yerinde durur', (dil) => {
    oturum(dil);
    sozlukMod.etkinDiliKur(dil);
    dilMod.useDil.setState({ dil });
    try {
      const saat = 3_600_000;
      const mesaj = 'Deneme bitti, gerçek kullanım başladı: 3 satış ve 1 gün silindi, 2 sayım kaldı. Yedek kasada ve bulutta';
      const bitis = (once: number, ek: object = {}) => satir({ durum: 'uygulandi', mesaj, at: AN - once - 60_000, bitti: AN - once, ...ek });
      const ciz2 = (gecmis: object[], turler = panel.durum!.turler) => {
        const p = bekleyen(AN - 60_000, gecmis);
        return metinler(sayfa('kasa', { ...p, bekleyen: [], durum: { ...p.durum!, turler, deneme: undefined } }));
      };
      const bitti = cevir(dil, 'denemeUzak.bitti');
      const ret = satir({ id: 'k2', durum: 'reddedildi', mesaj: tr['hata.deneme.zatenBasladi'], bitti: AN });
      for (const g of [[bitis(saat)], [bitis(48 * saat)], [ret, bitis(saat)]]) expect(ciz2(g)).toContain(bitti);
      // Eski sonuç, sayı isteğinin sonucu ve denemesi yeniden süren kasa: "bitti" yazmaz
      expect(ciz2([bitis(8 * 24 * saat)])).not.toContain(bitti);
      expect(ciz2([bitis(saat, { ozet: DENEME_OZETI.onizle })])).not.toContain(bitti);
      expect(ciz2([bitis(saat)], [...panel.durum!.turler, 'deneme.bitir'])).not.toContain(bitti);
    } finally {
      sozlukMod.etkinDiliKur('tr');
      dilMod.useDil.setState({ dil: 'tr' });
    }
  });

  it('Geçmiş’in satırları İngilizce: ad, ret, iptal', () => {
    oturum('en');
    const gecmis = [
      satir({ id: 'k1', durum: 'reddedildi', mesaj: tr['sunucu.deneme.yarida'], bitti: AN }),
      satir({ id: 'k2', durum: 'iptal', mesaj: 'İptal eden: sahip@ornek.example', bitti: AN }),
      satir({ id: 'k3', durum: 'reddedildi', mesaj: tr['hata.day_open.deneme'], bitti: AN, ozet: DENEME_OZETI.onizle }),
    ];
    const html = sayfa('gecmis', bekleyen(AN - 60_000, gecmis));
    expect(turkce(html, 'Uzaktan')).toEqual([]);
    for (const k of ['sunucu.deneme.yarida', 'hata.day_open.deneme', 'sunucu.deneme.ozetGetir'] as const) expect(metinler(html)).toContain(cevir('en', k));
  });

  it('şeritteki düğme yalnız denemeyi oradan bitirebilen sahibe çizilir', async () => {
    const { denemeyiUzaktanBitirir } = await yukle<typeof import('../src/lib/kontrol')>('../src/lib/kontrol');
    const p = bekleyen(AN);
    expect(denemeyiUzaktanBitirir(p)).toBe(true);
    for (const rol of ['yonetici', 'izleyici'] as const) expect(denemeyiUzaktanBitirir({ ...p, ben: { ...p.ben, rol } }), rol).toBe(false);
    expect(denemeyiUzaktanBitirir({ ...p, demo: true })).toBe(false);
    expect(denemeyiUzaktanBitirir(panel)).toBe(false);
    expect(denemeyiUzaktanBitirir({ ...p, durum: null } as unknown as KontrolPaneli)).toBe(false);
  });
});

describe('giriş sayfası', () => {
  const CESITLER = [{ member: 'ready' }, { member: 'new' }, { member: 'ready', demo: true, snapshotAt: AN }, { member: undefined }, { member: 'ready', redis: false }];
  it('İngilizce seçiliyken Türkçe söz yok; TR | EN sayfada', () => {
    uye(null);
    dilMod.kisiDiliniBirak();
    dilMod.girisDiliniSec('en');
    try {
      for (const k of CESITLER) {
        const html = giris(k);
        expect(turkce(html, 'Uzaktan'), JSON.stringify(k)).toEqual([]);
        expect(html).toMatch(/role="group" aria-label="Language"/);
      }
    } finally {
      dilMod.kisiDiliniBirak();
      dilMod.girisDiliniSec('tr');
    }
  });
  it('seçim yokken bugünkü Türkçe metinler', () => {
    const metin = metinler(giris({ member: 'ready' }));
    for (const s of ['Üye girişi', 'Kafeniz, bulunduğunuz yerden', 'Canlı ciro, masalar ve bar', 'E-posta', 'Parola', 'Davet kodum var', 'Kafe henüz bağlanmadı; girişten sonra programı indirip kurabilirsiniz']) expect(metin).toContain(s);
    expect(sozlukMod.etkinDil()).toBe('tr');
  });
});

describe('sözlük', () => {
  it('hesap ekranlarının İngilizcesi eksiksiz, Türkçe harfsiz ve Türkçe sözcüksüz', () => {
    const anahtarlar = (Object.keys(tr) as DilAnahtari[]).filter((k) => /^(hesap|erisim|uzakGiris|ikiAdim|kontrol|uzaktan)\./.test(k));
    expect(anahtarlar.length).toBeGreaterThan(500);
    for (const k of anahtarlar) {
      expect(en[k], k).toBeTruthy();
      expect(en[k], k).not.toMatch(TR_HARF);
      const sozcukler = en[k]!.replace(/\{\w+\}|ASILPOS_\w+|Uzaktan/g, '').toLowerCase().split(/[^\p{L}]+/u);
      expect(sozcukler.filter((s) => TURKCE_ASCII.has(s)), k).toEqual([]);
    }
  });
  it('panelin İngilizce adı tek: “Asil admin panel”', () => {
    for (const [k, v] of Object.entries(en)) expect(v, k).not.toMatch(/Asil management panel/);
  });
});

describe('Geçmiş: panel erişimi kartı', () => {
  /** Kartın içi: başlığından sonraki kapanışa kadar */
  const kart = (html: string, baslik: string) => (html.match(/<section[\s\S]*?<\/section>/g) ?? []).find((s) => s.includes(`>${baslik}<`)) ?? '';

  it('yalnız sahipte; satırın kimi, zamanı ve şubeleri yazar, sonuç rozeti yok', () => {
    oturum('tr');
    const html = kart(sayfa('gecmis'), 'Panel erişimi');
    const metin = metinler(html);
    expect(metin).toContain('Bütün şubelerin ortak listesi; yalnız sahip görür');
    expect(metin).toMatch(/Göreceği şubeler değişti: mudur@ornek\.example\s+Siz · [^<]*\s+Şubeler: Tuzla/);
    expect(metin).toMatch(/Rol değişti: izler@ornek\.example \(Yönetici → Yalnız görür\)\s+ortak@ornek\.example · /);
    expect(metin).toMatch(/Panele davet: izler@ornek\.example \(Yönetici\)[\s\S]*Bütün şubeler/);
    expect(metin).not.toMatch(/Uygulandı|→ \d\d:\d\d/);
    for (const rol of ['yonetici', 'izleyici'] as const) {
      const baska = metinler(sayfa('gecmis', { ...panel, ben: { eposta: 'izler@ornek.example', rol } } as KontrolPaneli));
      expect(baska).toContain('Bitenler');
      expect(baska).not.toMatch(/Panel erişimi|Göreceği şubeler değişti|eski@ornek/);
    }
  });

  it('son üç satır, ötekiler düğmeyle; boş, yükleniyor ve hata durumları', () => {
    oturum('tr');
    const html = kart(sayfa('gecmis'), 'Panel erişimi');
    expect(html.match(/<li/g)).toHaveLength(3);
    expect(html).toMatch(/<button[^>]*aria-expanded="false"[^>]*>[\s\S]*Tümünü göster \(5\)/);
    const uc = kart(sayfa('gecmis', panel, UYE_GECMISI.slice(0, 3)), 'Panel erişimi');
    expect(uc.match(/<li/g)).toHaveLength(3);
    expect(uc).not.toContain('Tümünü göster');
    expect(metinler(kart(sayfa('gecmis', panel, []), 'Panel erişimi'))).toMatch(/Henüz kayıt yok\s+Davet, rol, şube, iki adım sıfırlama ve kaldırma işlemleri burada görünür/);
    const bekle = kart(sayfa('gecmis', panel, null), 'Panel erişimi');
    expect(bekle).not.toContain('Henüz kayıt yok');
    expect(bekle).not.toContain('<li');
  });

  it('İngilizcede satır ve kart çevrilir', () => {
    oturum('en');
    const metin = metinler(kart(sayfa('gecmis'), 'Panel access'));
    expect(metin).toMatch(/Branches they can see changed: mudur@ornek\.example\s+You · [\s\S]*Branches: Tuzla/);
    expect(metin).toContain('Role changed: izler@ornek.example (Admin → View only)');
    expect(metin).toContain('Show all (5)');
  });

  it('liste yoklanmaz: ekran açılınca okunur, Erişim’deki işlem tazeler', async () => {
    const k = await yukle<typeof import('../src/lib/kontrol')>('../src/lib/kontrol');
    expect(k.KONTROL_UCLARI.uyeGecmis).toBe('/kontrol/uye-gecmis');
    const s = k.uyeGecmisiSorgusu as unknown as Record<string, unknown>;
    expect(s.queryKey).toEqual(['kontrol', 'uye-gecmis']);
    expect(s.refetchInterval).toBeUndefined();
    expect(s.refetchOnWindowFocus).toBe(false);
    expect(k.kontrolDurumSorgusu.queryKey).toEqual(['kontrol', 'durum']);
    const erisim = readFileSync(new URL('../src/pages/kontrol/ErisimSekmesi.tsx', import.meta.url), 'utf8');
    expect(erisim).toMatch(/const yenile = \(\) => \{[^}]*kontrolAnahtari\.uyeler[^}]*\}\);[^}]*kontrolAnahtari\.uyeGecmis/);
  });
});
