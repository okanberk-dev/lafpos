import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { KOMUT_TURLERI, KONTROL_SURUM, type KontrolDurumu, type KontrolPaneli, type UyeRolu } from '../shared/kontrol';
import { kalmaEngeli, type SurumKaydi, uzaktanSurumBilgisi } from '../shared/surum-donusu';
import { cevir, type Degerler, type DilAnahtari, en, tr } from '../shared/dil';
import { createElement, type FC } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { guncelSatir, kalmaDestekli, surumBolumuGorunur } from '../src/pages/kontrol/yardimci';

/**
 * MERKEZ-SURUM (2 Aralık 2026): Uzaktan › Merkez'in dükkân penceresi (iç pay, alt şerit, hizalı segmentler), pencerede
 * Sürüm bölümü (Uzaktan yönetim › Kasa sekmesiyle ortak bileşen; yalnız sahip, kasa biliyorsa), "Bu sürümde kalsın"
 * (`surum.sabit`; eski kasa etkilenmez) ve Merkez'in "Şimdi güncelle"sinin seçilen sürümü istemesi. Güncelleyicinin kararı
 * tests/geri-donus.test.ts, kasa ve komut uçtan uca tests/geri-donus-kasa.test.ts, bulutun ön denetimi
 * tests/kontrol-bulut.test.ts
 */
const root = join(__dirname, '..');
const read = (p: string) => readFileSync(join(root, p), 'utf8');

const KURULU = 1_796_200_000;
const HEDEF = 1_796_100_000;
const YENI = 1_796_300_000;
const surum = (build: number, over: Partial<SurumKaydi> = {}): SurumKaydi => ({
  build,
  surum: build === HEDEF ? '0.4.1' : build === YENI ? '0.6.0' : '0.5.0',
  tarih: '2026-12-01T10:00:00.000Z',
  not: null,
  ozet: [],
  goc: { son: 1, ad: '0001' },
  menuKipleri: ['site', 'karma', 'panel'],
  menuKipSeviyesi: 1,
  sabitleme: true,
  ...over,
});
const DURUM: KontrolDurumu = { v: KONTROL_SURUM, at: 1_000, acik: true, turler: [...KOMUT_TURLERI], anahtar: 'MIIB', personel: [], roller: [], servisModu: 'masa' };
const panel = (rol: UyeRolu, over: Partial<KontrolPaneli> = {}): KontrolPaneli => ({
  ben: { eposta: 'uye@ornek.test', rol },
  durum: DURUM,
  demo: false,
  bekleyen: [],
  gecmis: [],
  kasa: { sonGorulme: Date.now(), surum: '0.5.0', build: KURULU, gunAcik: false },
  kurulum: 'abcdefghij0123456789abcd',
  surum: uzaktanSurumBilgisi({ surumler: [surum(YENI), surum(KURULU), surum(HEDEF)], gocler: [] }, { build: KURULU, gunAcik: false, gocSon: 1 }),
  ...over,
});

describe('Merkez penceresinde Sürüm bölümü: kim görür', () => {
  it('yalnız panelin sahibi ve kasa önceki sürüme dönüşü biliyorsa; örnek görünümde, eski kasada ve eski bulutta yok', () => {
    expect(surumBolumuGorunur(panel('sahip'))).toBe(true);
    expect(surumBolumuGorunur(panel('yonetici'))).toBe(false);
    expect(surumBolumuGorunur(panel('izleyici'))).toBe(false);
    expect(surumBolumuGorunur(panel('sahip', { demo: true }))).toBe(false);
    expect(surumBolumuGorunur(panel('sahip', { surum: undefined }))).toBe(false);
    expect(surumBolumuGorunur(panel('sahip', { durum: null }))).toBe(false);
    expect(surumBolumuGorunur(panel('sahip', { durum: { ...DURUM, turler: KOMUT_TURLERI.filter((t) => t !== 'surum.donus' && t !== 'surum.sabit') } }))).toBe(false);
    expect(surumBolumuGorunur(undefined)).toBe(false);
  });

  it('"Bu sürümde kalsın" yalnız türü bildiren kasada: bugünkü canlı kasa (dönüşü bilir, sabitlemeyi uzaktan bilmez) yalnız dönüşü görür', () => {
    expect(kalmaDestekli(panel('sahip'))).toBe(true);
    const bugunku = panel('sahip', { durum: { ...DURUM, turler: KOMUT_TURLERI.filter((t) => t !== 'surum.sabit') } });
    expect(surumBolumuGorunur(bugunku)).toBe(true);
    expect(kalmaDestekli(bugunku)).toBe(false);
  });
});

describe('"Bu sürümde kalsın" denetimi (shared/surum-donusu.ts kalmaEngeli)', () => {
  const kasa = { build: KURULU, gerekenKipler: [] as string[], menuKipSeviyesi: 1 };
  it('kurulu ve yeni sürüm seçilir; eski sürüme yalnız dönüş iner; derlemesi bilinmeyen kasada seçilmez', () => {
    expect(kalmaEngeli(surum(KURULU), kasa)).toBeNull();
    expect(kalmaEngeli(surum(YENI), kasa)).toBeNull();
    expect(kalmaEngeli(surum(HEDEF), kasa)).toMatch(/kurulu sürümden eski: eski sürüme “Bu sürüme dön” ile dönülür/);
    expect(kalmaEngeli(surum(YENI), { ...kasa, build: null })).toMatch(/derleme numarası bilinmiyor/);
  });
  it('MO-51a: menüsü panelden gelen kasa kipini bilmeyen yeni sürümde kalmaz; kurulu sürümün kendisi engellenmez', () => {
    const panelKasasi = { ...kasa, gerekenKipler: ['panel'] };
    expect(kalmaEngeli(surum(YENI, { menuKipleri: null, menuKipSeviyesi: 0 }), panelKasasi)).toMatch(/menünün Asil yönetim panelinden alınmasını bilmiyor/);
    expect(kalmaEngeli(surum(YENI, { menuKipleri: ['site', 'karma', 'panel'], menuKipSeviyesi: 0 }), panelKasasi)).toMatch(/menünün/);
    expect(kalmaEngeli(surum(KURULU, { menuKipleri: null }), panelKasasi)).toBeNull();
  });
  it('Uzaktan kartının satırları nedeni taşır (dönüş denetimleri değişmedi)', () => {
    const p = panel('sahip');
    expect(p.surum!.surumler.map((s) => [s.build, s.kalEngel, s.engel === null])).toEqual([
      [YENI, null, false],
      [KURULU, null, false],
      [HEDEF, expect.stringMatching(/kurulu sürümden eski/), true],
    ]);
  });
});

describe('Merkez "Şimdi güncelle" seçilen sürümü ister (api/_merkez.ts)', () => {
  const rel = { version: '0.6.0', build: YENI, date: '2026-12-01', not: null, menuKipleri: ['site', 'karma', 'panel'], menuKipSeviyesi: 1 };
  const sabit = (build: number) => ({ build, surum: '0.5.5', at: 5, kim: 'Patron', neden: '', donus: false });
  it('sabit yeni derlemede: Şimdi güncelle istenir (hedef o derleme), Güncelleme gönder gitmez; sabit kurulu ya da eskiyse ikisi de gitmez', async () => {
    const { updateAskFor, targetFor } = await import('../api/_merkez');
    const ara = { build: KURULU, sabit: sabit(KURULU + 10) };
    expect(updateAskFor(ara, rel, true)).toBe('istendi');
    expect(updateAskFor(ara, rel)).toBe('sabit');
    expect(targetFor({ ...ara, mod: 'otomatik', hedef: YENI }, rel)).toBe(KURULU + 10);
    expect(updateAskFor({ build: KURULU, sabit: sabit(KURULU) }, rel, true)).toBe('sabit');
    expect(updateAskFor({ build: KURULU, sabit: { ...sabit(HEDEF), donus: true } }, rel, true)).toBe('sabit');
    // Uzaktan'dan kaldırılmış sabitleme yok sayılır (kanalın sonu)
    expect(updateAskFor({ build: KURULU, sabit: sabit(KURULU), sabitKaldirildi: 5 }, rel, true)).toBe('istendi');
    // Sabit yoksa bugünkü gibi
    expect(updateAskFor({ build: KURULU }, rel, true)).toBe('istendi');
    expect(updateAskFor({ build: YENI }, rel, true)).toBe('guncel');
  });
  it('istek hedefi seçilen derlemeye yazar (kanalın son sürümüne değil)', () => {
    const src = read('api/_merkez.ts');
    expect(src).toMatch(/const ask = updateAskFor\(inst, release, true\);/);
    expect(src).toMatch(/const hedef = sabit \? sabit\.build : release\?\.build;/);
  });
});

describe('ortak sürüm bileşeni iki yerde aynı (Kasa sekmesi ve Merkez penceresi)', () => {
  it('Kasa sekmesi ve Merkez penceresi aynı SurumBolumu bileşenini kullanır; liste ve onaylar kasanın ekranıyla da ortak', () => {
    const sekme = read('src/pages/kontrol/KasaSekmesi.tsx');
    const merkez = read('src/pages/MerkezPage.tsx');
    const bolum = read('src/pages/kontrol/SurumBolumu.tsx');
    expect(sekme).toMatch(/import \{ SurumBolumu \} from '\.\/SurumBolumu';/);
    // Sürüm kartı Uzaktan'da da Türkçe (KS34, S-08 2. dilim): sekme nedenleri sözlüğün Türkçesiyle verir
    expect(sekme).toMatch(/<SurumBolumu kap="kart" panel=\{panel\} neden=\{\(tur\) => islemNedeni\(panel, tur\)\} genel=\{genelNeden\(panel\)\} gonder=\{gonder\} dukkan=\{dukkan\} \/>/);
    expect(merkez).toMatch(/import \{ SurumBolumu \} from '@\/pages\/kontrol\/SurumBolumu';/);
    expect(merkez).toMatch(/<SurumBolumu kap="bolum" panel=\{panel\} neden=\{\(tur\) => islemNedeni\(panel, tur\)\}/);
    // Merkez: yalnız sahipte ve kasa biliyorsa; komut bu dükkânın kasasına (seçili şube başka olsa da)
    expect(merkez).toMatch(/panel && surumGorunur && <SurumBolumu/);
    expect(merkez).toMatch(/komutGonder\(\{ \.\.\.istek, hedef: row\.id \}, row\.id\)/);
    // Kart ve pencere sürüm metnini ve düğmesini kendileri yazmaz: tek yerde
    for (const src of [sekme, merkez]) {
      expect(src).not.toMatch(/donusOnayi\(|kalmaOnayi\(|<SurumSecimi/);
      expect(src).not.toMatch(/tur: 'surum\.(donus|sabit)'/);
    }
    expect(bolum).toMatch(/<SurumSecimi/);
    expect(bolum).toMatch(/tur: 'surum\.donus'/);
    expect(bolum).toMatch(/tur: 'surum\.sabit'/);
    expect(bolum).toMatch(/onKal=\{kalVar \?/);
    // Kasanın kendi ekranı (Yönetim › Ayarlar ve yedek › Sürüm ve güncelleme) aynı listeyi ve onayları kullanır
    const kart = read('src/components/admin/UpdateCard.tsx');
    expect(kart).toMatch(/<SurumSecimi/);
    expect(kart).toMatch(/onKal=\{\(s\) => void kal\(s\)\}/);
    expect(kart).toMatch(/\{t\('ayarlar\.surum\.sec'\)\}/);
    expect(tr['ayarlar.surum.sec']).toBe('Sürüm seç');
    expect(kart).toMatch(/kalmaOnayi\(s, t\('ayarlar\.surum\.buKasa'\)\)/);
    expect(kart).toMatch(/donusOnayi\(s, t\('ayarlar\.surum\.buKasa'\)\)/);
    expect(tr['ayarlar.surum.buKasa']).toBe('Bu kasa');
  });

  it('Şimdi güncelle: seçilen yeni sürümde kasada açık, gün açıkken onay sorulmaz (gün sonunda kurulur)', () => {
    const kart = read('src/components/admin/UpdateCard.tsx');
    expect(kart).toMatch(/disabled=\{working\(d\) \|\| st\?\.durum === 'kuruluyor' \|\| \(!!d\.sabit && !sabitIleri\)\}/);
    expect(kart).toMatch(/if \(d\.dayOpen && me\?\.role === 'patron' && !sabitIleri\)/);
    const admin = read('server/routes/admin.ts');
    expect(admin).toMatch(/const simdi = input\.simdi === true && dayOpen && !sabitYeni;/);
  });
});

describe('Merkez penceresi satırın güncel hâlini okur (inceleme: Sürüm bölümü ile Şimdi güncelle çelişmez)', () => {
  it('pencere açıkken sabitleme değişirse düğme ve metin yeni sabitlemeyi görür; dükkân listeden düştüyse açılan satır kalır', () => {
    const acilan = { id: 'd1', build: KURULU, sabit: { build: KURULU } as { build: number } | null };
    const sonra = [{ id: 'd0', build: 1, sabit: null }, { ...acilan, sabit: { build: YENI } }];
    expect(guncelSatir(sonra, acilan).sabit).toEqual({ build: YENI });
    expect(guncelSatir([{ ...acilan, sabit: null }], acilan).sabit).toBeNull();
    expect(guncelSatir([], acilan)).toBe(acilan);
    expect(guncelSatir(undefined, acilan)).toBe(acilan);
    // Pencereye açılırken alınan kopya değil listenin güncel satırı verilir
    const merkez = read('src/pages/MerkezPage.tsx');
    expect(merkez).toMatch(/<EditDialog row=\{guncelSatir\(rows, editing\)\}/);
    expect(merkez).not.toMatch(/<EditDialog row=\{editing\}/);
  });
});

describe('Merkez dükkân penceresinin düzeni (DESIGN.md: pencere kalıbı)', () => {
  const merkez = read('src/pages/MerkezPage.tsx');
  const dialog = merkez.slice(merkez.indexOf('function EditDialog('), merkez.indexOf('const SEGMENT_TAM'));
  it('gövdenin kendi iç payı var (başlıkla aynı yan pay, alt şeridin üstünde alt pay); alt şerit kitin kalıbı', () => {
    expect(dialog).toMatch(/<div className="grid gap-5 px-5 pb-6 pt-4 sm:px-6">/);
    // Başlığın yan payı (Modal: px-5 sm:px-6) gövdeyle aynı
    expect(read('src/components/ui/Modal.tsx')).toMatch(/px-5 pb-3\.5 pt-4 sm:px-6/);
    expect(dialog).toMatch(/footer=\{\s*<div className="grid grid-cols-2 gap-2 sm:flex sm:justify-end">/);
  });
  it('Lisans ve Güncelleme seçicileri alanlarla aynı genişlikte; etiketleri alanların etiketiyle aynı', () => {
    // Seçenekler yazısından dar olmaz (kitin seçeneği shrink-0, nowrap): telefonda kırpılmaz, kalan yeri paylaşır
    expect(merkez).toMatch(/const SEGMENT_TAM = 'flex w-full \[&>button\]:grow';/);
    expect(dialog.match(/className=\{SEGMENT_TAM\}/g)).toHaveLength(2);
    expect(dialog).toContain(`<Label className="mb-0">{t('merkez.lisans')}</Label>`);
    expect(dialog).toContain(`<Label className="mb-0">{t('merkez.guncelleme')}</Label>`);
    // Eski, payı olmayan etiket kalıbı kalmadı
    expect(dialog).not.toMatch(/mb-1\.5 text-\[13px\] font-medium text-ink-2/);
  });
});

describe("Merkez'den gönderilen güncellemenin sonucu yazısı", () => {
  // Gönderilen sürüm kasada sorulmaz (tests/merkez.test.ts "Merkez'den gönderilen sürüm kasiyere sorulmaz")
  it.each([
    ['tr', '2 dükkâna gönderildi; gün kapalıysa hemen, açıksa gün sonunda kurulur. Beklemeden kurmak için kasada: Yönetim › Ayarlar ve yedek › Şimdi güncelle'],
    ['en', 'Sent to 2 of the shops; it installs right away if the day is closed, otherwise after the end of day. To install without waiting, at the till: Admin › Settings and backup › Update now'],
  ] as const)('ne zaman kurulacağını ve hemen kurmanın yolunu söyler, kasada sorulacağını söylemez (%s)', async (dil, metin) => {
    const { sentText } = (await import(/* @vite-ignore */ join(root, 'src/pages/MerkezPage.tsx'))) as { sentText: (r: { istenen: number }, t: (a: DilAnahtari, d?: Degerler) => string) => string };
    expect(sentText({ istenen: 2 }, (a, d) => cevir(dil, a, d))).toBe(metin);
  });
  it('yazının andığı ekran adları sözlüktekilerle aynı', () => {
    for (const [sozluk, yonetim] of [[tr, 'Yönetim'], [en, 'Admin']] as const) {
      expect(sozluk['merkez.sonuc.gonderildi']).toContain(`${yonetim} › ${sozluk['yonetim.bolum.ayarlar.ad']} › ${sozluk['ayarlar.surum.simdi']}`);
    }
  });
});

describe('dükkânın Uzaktan bağı (Merkez; docs/07 §6)', () => {
  it('bağlı olduğu şubeyi gösterir, yalnız anahtarı olan şubeleri ve bağı kaldırmayı seçtirir; bağsızsa kasanın kendi bağlanacağını söyler', async () => {
    // Sayfa yolu değişkenle: testlerin tür denetiminde JSX yok (öbür testlerdeki gibi)
    const { UzaktanBagi } = (await import(/* @vite-ignore */ join(root, 'src/pages/MerkezPage.tsx'))) as { UzaktanBagi: FC<{ row: { id: string; ad: string | null; bag?: string | null }; subeler: string[] }> };
    const ciz = (bag: string | null, subeler = ['MARINA', 'TUZLA']) =>
      renderToStaticMarkup(createElement(QueryClientProvider, { client: new QueryClient() }, createElement(UzaktanBagi, { row: { id: 'x'.repeat(24), ad: 'Tuzla', bag }, subeler })));
    const secenekler = (html: string) => [...html.matchAll(/<option[^>]*value="([^"]*)"[^>]*>([^<]*)</g)].map((m) => [m[1], m[2]]);
    const bagli = ciz('TUZLA');
    expect(secenekler(bagli)).toEqual([['', 'Bağı kaldır'], ['MARINA', 'MARINA'], ['TUZLA', 'TUZLA']]);
    expect(bagli).toContain('bulut yedeği TUZLA şubesinin');
    // Bağlı şubenin anahtarı kalmadıysa da seçenekte durur: seçim boşa düşüp "bağlı değil" görünmez
    expect(secenekler(ciz('ESKI')).at(-1)).toEqual(['ESKI', 'ESKI']);
    const bagsiz = ciz(null);
    expect(secenekler(bagsiz)[0]).toEqual(['', 'Bağlı değil']);
    expect(bagsiz).toContain('ilk gönderiminde kendi bağlanır');
  });
});
