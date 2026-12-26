import { readFileSync, renameSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { createElement, type FC } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { DOGRULAMA_BEKLIYOR } from '@shared/acilis';
import { cevir, type DilAnahtari, en, etkinDil, etkinDiliKur, t, tr } from '@shared/dil';
import { MAGAZA_PROFILI } from '../scripts/olcum/katalog';
import { DIL_PREF, dilOku, initDil, SUBE_DILI_PREF, subeDiliniKur, useDil, varsayilanDil } from '../src/lib/dil';
import { INTERNET_STRIP_TEXT } from '../src/lib/internetStrip';
import { EXTRA_TITLE_KEYS, EXTRA_TITLES } from '../src/lib/nav';
import { type Harness, startApp } from './harness';

/**
 * Ekranın varsayılan dili şube profilinden (KS04; KP-32/1, KP-32/9): cihazda dil seçimi yoksa ekran şubenin dilinde açılır.
 * Giriş ekranı oturumsuzdur, dili GET /auth/users yanıtının `dil` alanından öğrenir (alan yalnız şubenin dili Türkçe
 * değilse gider); girişten sonra açılış verisinin profilinden. Son bilinen şube dili cihazda ayrı anahtarda durur (seçim
 * sayılmaz): sunucuya ulaşılamayan açılış da o dilde. Cihazın kendi seçimi hep üstündür; AsilPOS Uzaktan Türkçe açılır,
 * dili seçili mağaza şubesinin açılış verisinden gelir (tests/uzaktan-dil.test.ts).
 * Profilsiz kasada (Tuzla, Marina) yanıt ve yerel depo bayt bayt aynı.
 *
 * Kabuğun metinleri (açılış ekranı, sunucuya bağlanılamadı, internet rozeti ve şeridi, güncelleme teklifi, kabuğun
 * şeritleri) sözlükte; Türkçesi eski metnin harfi harfine aynısı. Tarayıcıda e2e/perakende.mjs `ekranDili`
 */
const root = join(__dirname, '..');
const read = (p: string) => readFileSync(join(root, p), 'utf8');
/** Kaynağın kodu: blok yorumları (JSX'tekiler dahil) ve yalnız yorum olan satırlar çıkar */
const kod = (p: string) => read(p).replace(/\{?\/\*[\s\S]*?\*\/\}?/g, '').replace(/^\s*\/\/.*$/gm, '');
// Bileşen yol değişkeniyle yüklenir: testlerin tsconfig'i JSX ve DOM tiplerini derlemez
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const load = (p: string): Promise<any> => import(/* @vite-ignore */ join(root, p));

describe('ekranın varsayılan dili şubeden; cihazın seçimi üstün', () => {
  let depo: Map<string, string>;
  let yazimlar: string[];
  let html: { lang: string };
  const SECIM = `asilpos.pref.${DIL_PREF}`;
  const SUBE = 'asilpos.pref.subeDili';
  beforeEach(() => {
    depo = new Map();
    yazimlar = [];
    html = { lang: 'tr' };
    vi.stubGlobal('localStorage', {
      getItem: (k: string) => depo.get(k) ?? null,
      setItem: (k: string, v: string) => {
        yazimlar.push(`yaz ${k}`);
        depo.set(k, v);
      },
      removeItem: (k: string) => {
        yazimlar.push(`sil ${k}`);
        depo.delete(k);
      },
    });
    vi.stubGlobal('document', { documentElement: html });
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    etkinDiliKur('tr');
    useDil.setState({ dil: 'tr' });
  });

  it('şube dilinin anahtarı seçimden ayrı (asilpos.pref.subeDili); demoda ayrı anahtar', () => {
    expect(SUBE_DILI_PREF).toBe('subeDili');
    expect(read('src/lib/dil.ts')).toContain("export const SUBE_DILI_PREF = import.meta.env.MODE === 'demo' ? 'demo.subeDili' : 'subeDili';");
  });

  it('profilsiz kasa: dil gelmez; yerel depoya hiçbir şey yazılmaz ve silinmez, Türkçe kalır', () => {
    initDil();
    subeDiliniKur(undefined);
    subeDiliniKur('tr');
    expect(yazimlar).toEqual([]);
    expect(depo.size).toBe(0);
    expect(useDil.getState().dil).toBe('tr');
    expect(etkinDil()).toBe('tr');
    expect(html.lang).toBe('tr');
    expect(t('giris.hosgeldiniz')).toBe('Hoş geldiniz');
  });

  it('dili İngilizce şube: seçimsiz cihaz hemen İngilizceye geçer; seçim yazılmaz, şube dili ayrı anahtarda', () => {
    initDil();
    subeDiliniKur('en');
    expect(useDil.getState().dil).toBe('en');
    expect(etkinDil()).toBe('en');
    expect(html.lang).toBe('en');
    expect(t('giris.hosgeldiniz')).toBe('Welcome');
    expect(depo.get(SUBE)).toBe('"en"');
    expect(depo.has(SECIM)).toBe(false);
    // Aynı dil yeniden gelince yeniden yazılmaz
    subeDiliniKur('en');
    expect(yazimlar).toEqual([`yaz ${SUBE}`]);
  });

  it('sunucuya ulaşılamayan açılış (yanıt yok) son bilinen şube dilinde', () => {
    depo.set(SUBE, '"en"');
    expect(varsayilanDil()).toBe('en');
    expect(dilOku()).toBe('en');
    initDil();
    expect(useDil.getState().dil).toBe('en');
    expect(html.lang).toBe('en');
    expect(t('giris.sunucuYok')).toMatch(/^Can’t reach the till server/);
    expect(yazimlar).toEqual([]);
  });

  it('cihazda Türkçe seçili: şube İngilizce olsa da Türkçe kalır, seçim silinmez; İngilizce seçili cihaz Türkçe şubede İngilizce', () => {
    depo.set(SECIM, '"tr"');
    initDil();
    subeDiliniKur('en');
    expect(useDil.getState().dil).toBe('tr');
    expect(etkinDil()).toBe('tr');
    expect(html.lang).toBe('tr');
    expect(depo.get(SECIM)).toBe('"tr"');
    // Son bilinen şube dili yine saklanır (seçim kaldırılırsa o dilde açılır)
    expect(depo.get(SUBE)).toBe('"en"');
    depo.set(SECIM, '"en"');
    subeDiliniKur(undefined);
    expect(useDil.getState().dil).toBe('tr');
    initDil();
    expect(useDil.getState().dil).toBe('en');
    expect(depo.has(SUBE)).toBe(false);
  });

  it('şube Türkçeye dönünce saklanan dil silinir, seçimsiz cihaz Türkçeye döner', () => {
    depo.set(SUBE, '"en"');
    initDil();
    expect(useDil.getState().dil).toBe('en');
    subeDiliniKur(undefined);
    expect(depo.has(SUBE)).toBe(false);
    expect(useDil.getState().dil).toBe('tr');
    expect(html.lang).toBe('tr');
    expect(t('giris.hosgeldiniz')).toBe('Hoş geldiniz');
  });

  it('bozuk ya da bilinmeyen şube dili sayılmaz: Türkçe; bilinmeyen dil gelince kayıt silinir', () => {
    depo.set(SUBE, '"de"');
    expect(varsayilanDil()).toBe('tr');
    expect(dilOku()).toBe('tr');
    subeDiliniKur('de' as never);
    expect(depo.has(SUBE)).toBe(false);
    expect(useDil.getState().dil).toBe('tr');
    depo.set(SUBE, '{bozuk');
    expect(varsayilanDil()).toBe('tr');
    expect(dilOku()).toBe('tr');
  });

  it('AsilPOS Uzaktan Türkçe açılır: cihazın seçimi ve kasanın şube dili okunmaz ve yazılmaz (dili uzaktanDiliniKur kurar)', () => {
    const kaynak = read('src/lib/dil.ts');
    expect(kaynak).toMatch(/export function dilOku\(\): Dil \{\n  if \(REMOTE\) return VARSAYILAN_DIL;/);
    expect(kaynak).toMatch(/export function varsayilanDil\(\): Dil \{\n  if \(REMOTE\) return VARSAYILAN_DIL;/);
    expect(kaynak).toMatch(/export function subeDiliniKur\([^)]*\): void \{\n  if \(REMOTE\) return;/);
    // Uzaktan'ın dili yerel depoya yazmaz (tests/uzaktan-dil.test.ts davranışı sınar)
    const uz = kaynak.slice(kaynak.indexOf('export function uzaktanDiliniKur'));
    expect(uz.slice(0, uz.indexOf('\n}\n'))).not.toMatch(/writeLocalPref|removeLocalPref|setDil\(/);
    // Şube dili seçimi yazan setDil'i kullanmaz (seçim sayılmaz)
    const govde = kaynak.slice(kaynak.indexOf('export function subeDiliniKur'));
    expect(govde.slice(0, govde.indexOf('\n}\n'))).not.toMatch(/setDil\(|writeLocalPref\(DIL_PREF/);
  });

  it('yerel depo yazılamıyorsa (özel pencere, dolu depo) seçim bellekte kalır: şubenin dili oturum boyunca ezmez', () => {
    vi.stubGlobal('localStorage', {
      getItem: (k: string) => depo.get(k) ?? null,
      setItem: () => {
        throw new Error('QuotaExceededError');
      },
      removeItem: (k: string) => void depo.delete(k),
    });
    // Dili İngilizce şube: seçimsiz cihaz İngilizceye geçer, kasiyer Türkçeyi seçer; sonraki yanıtlar seçimi geri almaz
    initDil();
    subeDiliniKur('en');
    expect(useDil.getState().dil).toBe('en');
    useDil.getState().setDil('tr');
    subeDiliniKur('en');
    subeDiliniKur('en');
    expect(useDil.getState().dil).toBe('tr');
    expect(etkinDil()).toBe('tr');
    expect(html.lang).toBe('tr');
    // Profilsiz kasa: İngilizce seçen kasiyerin ekranı giriş ve açılış yanıtlarıyla Türkçeye dönmez (KS04'ten önceki gibi)
    initDil();
    expect(useDil.getState().dil).toBe('tr');
    useDil.getState().setDil('en');
    subeDiliniKur(undefined);
    subeDiliniKur('tr');
    expect(useDil.getState().dil).toBe('en');
    expect(etkinDil()).toBe('en');
    expect(html.lang).toBe('en');
    expect(depo.size).toBe(0);
    // Yeniden açılışta (seçim saklanamadı) yine şubenin dili
    initDil();
    expect(useDil.getState().dil).toBe('tr');
  });
});

describe('giriş ekranı ve açılış verisi şubenin dilini kurar', () => {
  it('giriş ekranı GET /auth/users yanıtının `dil` alanından, yanıt ekrana verilmeden önce', () => {
    const giris = read('src/pages/LoginPage.tsx');
    expect(giris).toMatch(/queryFn: \(\) =>\s*get<LoginInfo>\('\/auth\/users'\)\.then\(\(r\) => \{\s*subeDiliniKur\(r\.dil\);\s*return r;\s*\}\)/);
    expect(giris).toMatch(/dil\?: Dil;/);
  });

  it('açılış verisi profilin dilinden: para profiliyle aynı yerde, ürün listesinden önce', () => {
    const boot = read('src/lib/boot.ts');
    expect(boot).toMatch(/paraProfiliniKur\(boot, sube\);\n  subeDiliniKur\(boot\.profil\?\.dil\);\n  uzaktanDiliniKur\(boot\.profil, sube, oturum\);\n  if \(boot\.products\)/);
  });
});

describe('GET /auth/users `dil` alanı', () => {
  let h: Harness;
  beforeAll(async () => {
    h = await startApp();
  });
  afterAll(() => h.cleanup());
  const KAFE_KE = { v: 1, ulke: 'KE', isTuru: 'kafe', paraBirimi: 'KES', yerel: 'en-KE', kesir: 0, dil: 'en', vergi: { varsayilan: 'B', kodlar: [{ kod: 'B', oran: 16 }, { kod: 'C', oran: 0 }, { kod: 'A', oran: 0, muaf: true }] }, ozellikler: [] };
  const uygula = async (profil: unknown) => {
    const { profilHaber } = await import('../server/sync/panel-profil');
    expect(['uygulandi', 'ayni']).toContain(profilHaber(profil));
  };
  const giris = () => h.ok<Record<string, unknown>>('', 'GET', '/auth/users');

  it('profilsiz kasada alan yok (yanıt bayt bayt eskisi: tests/giris-okutma.test.ts)', async () => {
    expect(Object.keys(await giris())).toEqual(['users', 'businessName', 'demoPins']);
  });

  it('dili İngilizce şubede sonda `dil: "en"` (kafe ve mağaza); dili Türkçe yabancı şubede alan yok', async () => {
    await uygula(KAFE_KE);
    const kafe = await giris();
    expect(Object.keys(kafe)).toEqual(['users', 'businessName', 'demoPins', 'dil']);
    expect(kafe.dil).toBe('en');
    await uygula(MAGAZA_PROFILI);
    const magaza = await giris();
    expect(Object.keys(magaza)).toEqual(['users', 'businessName', 'demoPins', 'okuyucu', 'dil']);
    expect(magaza.dil).toBe('en');
    // Ülkeye bakılmaz: Kenya şubesinin dili Türkçe seçildiyse alan gitmez
    await uygula({ ...MAGAZA_PROFILI, dil: 'tr' });
    expect(Object.keys(await giris())).toEqual(['users', 'businessName', 'demoPins', 'okuyucu']);
  });

  it('kurulum kodu panele verilmeyi beklerken `kodBekliyor`: kasanın dili o yanıtla gelir; kod kalkınca alan yok', async () => {
    const kod = join(process.env.ASILPOS_DATA_DIR!, 'kurulum-kodu.json');
    const once = JSON.stringify(await giris());
    writeFileSync(kod, '{}');
    const bekleyen = await giris();
    expect(bekleyen.kodBekliyor).toBe(true);
    expect(Object.keys(bekleyen).at(-1)).toBe('kodBekliyor');
    renameSync(kod, `${kod}.kullanildi`);
    expect(JSON.stringify(await giris())).toBe(once);
  });
});

describe('kabuğun metinleri sözlükte', () => {
  afterEach(() => {
    etkinDiliKur('tr');
    useDil.setState({ dil: 'tr' });
  });

  /** Anahtar → eski ekranın metni (kaynaktan taşındı; Türkçe ekran aynı kalır) */
  const ESKI: [DilAnahtari, string][] = [
    ['acilis.yukleniyor', 'Uygulama yükleniyor'],
    ['acilis.yavas', 'Bağlantı yavaş, bekleniyor'],
    ['acilis.yenidenDene', 'Yeniden dene'],
    ['acilis.aciliyor', 'AsilPOS açılıyor'],
    ['acilis.asama.demo', 'Demo kasa hazırlanıyor'],
    ['acilis.asama.oturum', 'Oturum açılıyor'],
    ['acilis.asama.veri', 'Menü ve masalar alınıyor'],
    ['acilis.asama.ekran', 'Ekran hazırlanıyor'],
    ['acilis.sunucuYok', 'Sunucuya bağlanılamadı'],
    ['acilis.sunucuYokMetin', 'Kafedeki AsilPOS bilgisayarının açık ve aynı ağda olduğundan emin olun'],
    ['kabuk.deneme', 'Deneme modu: yapılan satışlar gerçek sayılmaz'],
    ['kabuk.denemeyiBitir', 'Denemeyi bitir'],
    ['kabuk.gecisYarim', 'Gerçek kullanıma geçiş tamamlanmadı'],
    ['kabuk.gecisiTamamla', 'Geçişi tamamla'],
    ['kabuk.dogrulamaBekliyor', `${DOGRULAMA_BEKLIYOR}: kasa şubesine bağlanmadı`],
    ['kabuk.bagla', 'Bağla'],
    ['kabuk.baslik.cihaz', 'Eğitim cihazı'],
    ['kabuk.internetSeridi', INTERNET_STRIP_TEXT],
    ['kabuk.gonderildi', 'Bekleyenler gönderildi'],
    ['guncelleme.yeniSurum', 'Yeni sürüm hazır'],
    ['guncelleme.gunSonunda', 'Gün sonunda güncelle'],
    ['guncelleme.simdi', 'Şimdi güncelle'],
    ['guncelleme.simdiEtiket', 'Şimdi güncelle:'],
    ['guncelleme.simdiMetin', 'AsilPOS bir dakika kadar kapanıp kendiliğinden açılır. Açık masalar, sepetler ve oturum korunur. Satış ya da ödeme sürerken kurulmaz'],
    ['guncelleme.gunSonundaEtiket', 'Gün sonunda güncelle:'],
    ['guncelleme.gunSonundaMetin', 'gün kapatılınca (Z raporundan sonra) kurulur'],
    ['guncelleme.elle', 'Bu kurulumda otomatik güncelleyici yok; sürüm elle kurulur'],
    ['guncelleme.kuruluyor', 'Güncelleme kuruluyor'],
    ['guncelleme.kuruluyorMetin', 'AsilPOS kısa süre kapanıp kendiliğinden yeniden açılır. Açık masalar, gönderilmemiş sepetler ve oturumunuz korunur; kaldığınız ekrandan devam edersiniz'],
    ['guncelleme.gunSonundaKurulacak', 'Güncelleme gün sonunda kurulacak'],
    ['guncelleme.kurulamadi', 'Güncelleme kurulamadı; eski sürüm çalışıyor'],
  ];

  it('Türkçe değerler eski metnin harfi harfine aynısı; yer tutuculu metinler eskisi gibi dolar', () => {
    for (const [k, eski] of ESKI) expect(tr[k], k).toBe(eski);
    expect(INTERNET_STRIP_TEXT).toBe('İnternet yok: online ve paket siparişleri gelmiyor, satış sürüyor');
    // InternetBadge: `İnternet yok · ${n} kayıt bekliyor`, ipucu `${text}; satış sürer, internet gelince gönderilir`
    const metin = cevir('tr', 'kabuk.internetYok', { sayi: 3 });
    expect(metin).toBe('İnternet yok · 3 kayıt bekliyor');
    expect(cevir('tr', 'kabuk.internetYokIpucu', { metin })).toBe('İnternet yok · 3 kayıt bekliyor; satış sürer, internet gelince gönderilir');
    expect(cevir('tr', 'kabuk.gonderildiSayi', { sayi: 2 })).toBe('Bekleyenler gönderildi (2 kayıt)');
    // UpdateOffer: `AsilPOS ${surum} indirildi. Ne zaman kurulsun?` ve kuruluyor metninin başı ('… kurulacak. ' + metin)
    expect(cevir('tr', 'guncelleme.indirildi', { surum: '0.67.0' })).toBe('AsilPOS 0.67.0 indirildi. Ne zaman kurulsun?');
    expect(tr['guncelleme.mesgul']).toBe('Satış ya da ödeme bitince kurulacak.');
    // Başlık (menüde olmayan ekran): Türkçesi kabuğun eski başlığı
    for (const [yol, ad] of Object.entries(EXTRA_TITLES)) expect(tr[EXTRA_TITLE_KEYS[yol]!], yol).toBe(ad);
  });

  it('her yeni anahtarın İngilizcesi var, Türkçe harf yok', () => {
    const anahtarlar = [...ESKI.map(([k]) => k), 'kabuk.internetYok', 'kabuk.internetYokIpucu', 'kabuk.gonderildiSayi', 'guncelleme.indirildi', 'guncelleme.mesgul'] as DilAnahtari[];
    for (const k of anahtarlar) {
      expect(en[k], k).toBeTruthy();
      expect(en[k], k).not.toMatch(/[çğıöşüÇĞİÖŞÜ]/);
    }
    expect(cevir('en', 'kabuk.internetYok', { sayi: 3 })).toBe('No internet · 3 pending');
  });

  it('kaynaklarda (yorumlar dışında) eski Türkçe metin kalmadı; Uzaktan’ın aşamaları da sözlükte', () => {
    const app = kod('src/App.tsx');
    for (const s of ["'Sunucuya bağlanılamadı'", 'Kafedeki AsilPOS', '                Yeniden dene']) expect(app).not.toContain(s);
    const acilis = kod('src/components/Acilis.tsx');
    for (const s of ["'Uygulama yükleniyor'", 'Bağlantı yavaş, bekleniyor', "'AsilPOS açılıyor'", '                    Yeniden dene']) expect(acilis).not.toContain(s);
    const asama = kod('src/lib/acilis.ts');
    for (const s of ["'Demo kasa hazırlanıyor'", "'Oturum açılıyor'", "'Menü ve masalar alınıyor'", "'Ekran hazırlanıyor'"]) expect(asama).not.toContain(s);
    // Uzaktan'ın aşamaları da sözlükte (S-08 2. dilim: seçili mağazanın dili); Türkçesi bugünkü metin
    expect(asama).toContain("t('uzaktan.acilis.kurulum')");
    expect(asama).toContain("t('uzaktan.acilis.veri')");
    for (const s of ["'Kafeye bağlanılıyor'", "'Kafenin son durumu alınıyor'"]) expect(asama).not.toContain(s);
    const rozet = kod('src/components/InternetBadge.tsx');
    for (const s of ['kayıt bekliyor', 'Bekleyenler gönderildi', 'INTERNET_STRIP_TEXT']) expect(rozet).not.toContain(s);
    const teklif = kod('src/components/UpdateOffer.tsx');
    for (const s of ['Yeni sürüm hazır', 'Gün sonunda güncelle', 'Şimdi güncelle', 'Güncelleme kuruluyor', 'Güncelleme kurulamadı', 'Güncelleme gün sonunda', 'otomatik güncelleyici', 'kendiliğinden']) expect(teklif).not.toContain(s);
    const kabuk = kod('src/components/AppShell.tsx');
    for (const s of ['Deneme modu: yapılan', 'Denemeyi bitir', 'Gerçek kullanıma geçiş', 'Geçişi tamamla', 'kasa şubesine bağlanmadı', '                Bağla\n']) expect(kabuk).not.toContain(s);
  });

  it('güncelleyicinin iletisi Türkçedir: Türkçede eskisi gibi o, başka dilde bilinen iletinin çevirisi, bilinmeyende genel metin (KS37)', () => {
    expect(read('src/components/UpdateOffer.tsx')).toContain("toast.err((d.mesaj && (dil === 'tr' ? d.mesaj : sunucuCevirisi(dil, d.mesaj))) || cevir(dil, 'guncelleme.kurulamadi'))");
  });

  it('açılış ekranı İngilizcede: aşama, yavaş bağlantı, yeniden dene ve durum; Türkçede eski metin', async () => {
    const { AcilisEkrani } = (await load('src/components/Acilis.tsx')) as { AcilisEkrani: FC<Record<string, unknown>> };
    const cizim = (asama?: string) => renderToStaticMarkup(createElement(AcilisEkrani, { asama }));
    const trHtml = cizim('oturum');
    expect(trHtml).toContain('Oturum açılıyor');
    expect(trHtml).toContain('Bağlantı yavaş, bekleniyor');
    expect(trHtml).toContain('AsilPOS açılıyor');
    expect(cizim()).toContain('Uygulama yükleniyor');
    etkinDiliKur('en');
    useDil.setState({ dil: 'en' });
    const enHtml = cizim('oturum');
    expect(enHtml).toContain(en['acilis.asama.oturum']);
    expect(enHtml).toContain(en['acilis.yavas']);
    expect(enHtml).toContain(en['acilis.aciliyor']);
    expect(cizim()).toContain(en['acilis.yukleniyor']);
    expect(enHtml).not.toMatch(/[çğıöşüÇĞİÖŞÜ]/);
  });
});
