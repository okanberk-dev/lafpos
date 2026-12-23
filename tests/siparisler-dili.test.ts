import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createElement, type FC, type ReactNode } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cevir, type DilAnahtari, en, etkinDiliKur, tr } from '@shared/dil';
import type { ClosedOrderDetailDTO, ClosedOrderRow, ClosedOrdersDTO } from '@shared/history';
import { tl } from '@shared/money';
import { fmtAgo, fmtElapsed } from '@shared/time';
import type { OrderDTO } from '@shared/types';
import { kapananaGelen, kapananDurumu } from '../src/lib/nav';

/**
 * Siparişler ve bugünün iadesi şubenin dilinde (KS14; KP-32/5, KP-19/3): Siparişler ekranı, Kapanan listesi, kapanan satışın
 * dökümü, kalem iadesi penceresi ve satışın iptali sözlükten; geçen süre ve günün adı dile göre. İade aramasında bugünün fişi
 * Siparişler › Kapanan'a götürür (adres durumu `kapanan`). Türkçe sözlük değerleri eski metnin harfi harfine aynısı; Türkçe
 * çizimde eski metinler yerinde, İngilizce çizimde Türkçe harf ve sözcük yok. Sunucunun bugünün fişi listesi tests/iade.test.ts,
 * tarayıcıdaki akış e2e/perakende.mjs `siparislerIngilizce`
 */
const root = join(__dirname, '..');
const read = (p: string) => readFileSync(join(root, p), 'utf8');
// Bileşen yol değişkeniyle yüklenir: testlerin tsconfig'i JSX ve DOM tiplerini derlemez
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const load = (p: string): Promise<any> => import(/* @vite-ignore */ join(root, p));
const { useDil } = (await load('src/lib/dil.ts')) as { useDil: { setState: (s: { dil: string }) => void } };
const { useAuth } = (await load('src/lib/auth.ts')) as { useAuth: { setState: (s: Record<string, unknown>) => void } };

// Sunucuda çizimde zustand kancası ilk durumu (oturumsuz) verir: yetki bugünkü durumdan okunsun
vi.mock('../src/lib/auth', async (asil) => {
  const m = await asil<typeof import('../src/lib/auth')>();
  return { ...m, useCan: () => (p: string) => !!m.useAuth.getState().me?.permissions.includes(p as never) };
});

vi.mock('../src/components/ui/Modal', () => ({
  // Pencere document.body'ye çizilir: burada yerinde (başlık, alt başlık, gövde, alt şerit)
  Modal: ({ open = true, title, subtitle, footer, children }: { open?: boolean; title?: ReactNode; subtitle?: ReactNode; footer?: ReactNode; children?: ReactNode }) =>
    open ? createElement('div', { role: 'dialog' }, createElement('h2', null, title), subtitle ? createElement('p', null, subtitle) : null, children, footer) : null,
}));

const DOSYALAR = ['src/pages/OrdersPage.tsx', 'src/pages/orders/ClosedOrders.tsx'];
const yorumsuz = (metin: string) => metin.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:'"`\\])\/\/.*$/gm, '$1');
/** İngilizce metinde kalmaması gereken Türkçe: Türkçe harf ya da ekranların Türkçe sözcükleri */
const TURKCE =
  /[çğıöşüÇĞİÖŞÜâ]|(?<![\p{L}\d])(?:adisyon\p{L}*|sipariş\p{L}*|kapanan|kapanış|açılış|ürün|ödendi|iade|iptal|ikram|neden|kalem\p{L}*|toplam|indirim|servis|yazdır|bugün|gün|vazgeç|adet|liste|fiyatı|kasadan|kaldı|hazır|teslim|kurye|paket|tezgâh)(?![\p{L}\d])/iu;

const dilde = (dil: 'tr' | 'en') => {
  etkinDiliKur(dil);
  useDil.setState({ dil });
};
afterEach(() => dilde('tr'));

/** Eski ekranın düz metinleri (yer tutucusuz): sözlüğün Türkçesi bunların harfi harfine aynısı */
const ESKI: [DilAnahtari, string][] = [
  ['siparisler.baslik', 'Siparişler'],
  ['siparisler.liste', 'Sipariş listesi'],
  ['siparisler.altBaslik.site', 'Tezgâh, gel-al, paket ve sitede verilen online siparişler'],
  ['siparisler.altBaslik', 'Tezgâh, gel-al ve paket siparişleri'],
  ['siparisler.onlineYenile', 'Online siparişleri yenile'],
  ['siparisler.baglantiyiKur', 'Bağlantıyı kur'],
  ['siparisler.anahtarYok', 'Site bağlantı anahtarı tanımlı olmadığı için uygulama ve web siparişleri buraya düşmüyor'],
  ['siparisler.siteYok', 'Site bağlantısı kurulmadığı için uygulama ve web siparişleri buraya düşmüyor'],
  ['siparisler.sekme.acik', 'Açık'],
  ['siparisler.sekme.online', 'Online'],
  ['siparisler.sekme.paket', 'Paket ve gel-al'],
  ['siparisler.sekme.kapanan', 'Kapanan'],
  ['siparisler.yukleniyor', 'Siparişler yükleniyor…'],
  ['siparisler.alinamadi', 'Siparişler alınamadı'],
  ['siparisler.bos.online', 'Açık online sipariş yok'],
  ['siparisler.bos.onlineMetin', 'Uygulama ve web siparişleri hazırlanırken burada görünür'],
  ['siparisler.bos.paket', 'Açık paket ya da gel-al siparişi yok'],
  ['siparisler.bos.paketAcilinca', 'Gel-al ve paket siparişleri açılınca burada görünür'],
  ['siparisler.bos.paketMasalar', 'Masalar ekranından gel-al ya da paket açın'],
  ['siparisler.bos.gelalMasalar', 'Masalar ekranından gel-al açın'],
  ['siparisler.bos.acik', 'Açık sipariş yok'],
  ['siparisler.bos.acikAcilinca', 'Tezgâh, gel-al ve paket siparişleri açılınca burada görünür'],
  ['siparisler.bos.satistan', 'Satış ekranından yeni satış açın'],
  ['siparisler.bos.hepsiMasalar', 'Masalar ekranından tezgâh satışı, gel-al ya da paket açın'],
  ['siparisler.bos.tezgahMasalar', 'Masalar ekranından tezgâh satışı ya da gel-al açın'],
  ['siparisler.bosAdisyon', 'Boş'],
  ['siparisler.odendi', 'Ödendi'],
  ['siparisler.sitedeOdendi', 'Sitede ödendi'],
  ['siparisler.sitedenKalkti', 'Siteden kalktı'],
  ['siparisler.odemeBekliyor', 'Ödeme bekliyor'],
  ['siparisler.teslimEdildi', 'Teslim edildi'],
  ['siparisler.kurye', 'Kurye'],
  ['siparisler.kuryeSec', 'Kurye seç'],
  ['siparisler.asama.hazirlaniyor', 'Hazırlanıyor'],
  ['siparisler.asama.hazir', 'Hazır'],
  ['siparisler.asama.yolda', 'Yolda'],
  ['siparisler.asama.yolaCikti', 'Yola çıktı'],
  ['siparisler.kapanan.ara', 'Kapanan adisyonlarda ara'],
  // Tutar araması ve dönem seçimiyle bilerek değişti (kapanan-gunler-arasi-arama): örnekte tutar var, "Bugüne dön"ün
  // yerini dönem seçimindeki "Bugün" aldı
  ['siparisler.kapanan.araOrnek', 'No, masa, müşteri, ürün ya da tutar'],
  ['siparisler.kapanan.gun', 'Gün'],
  ['siparisler.kapanan.bugun', 'Bugün'],
  ['siparisler.kapanan.yukleniyor', 'Kapanan adisyonlar yükleniyor…'],
  ['siparisler.kapanan.alinamadi', 'Kapanan adisyonlar alınamadı'],
  ['siparisler.kapanan.aramaBos', 'Aramayla eşleşen adisyon yok'],
  ['siparisler.kapanan.bugunBos', 'Bugün kapanan adisyon yok'],
  ['siparisler.kapanan.aramayiTemizle', 'Aramayı temizle'],
  ['siparisler.kapanan.bosMetin', 'Ödemesi alınan adisyonlar gün boyunca burada listelenir'],
  ['siparisler.kapanan.dahaEski', 'Daha eski adisyonlar'],
  ['siparisler.kapanan.yenilenemedi', 'Liste yenilenemedi; bağlantı gelince yeniden denenir'],
  ['siparisler.kapanan.uzunBas', 'Uzun basınca iptal'],
  ['siparisler.dokum.adisyon', 'Adisyon'],
  ['siparisler.dokum.adisyonuAc', 'Adisyonu aç'],
  ['siparisler.dokum.yazdir', 'Hesabı yeniden yazdır'],
  ['siparisler.dokum.yukleniyor', 'Adisyon yükleniyor…'],
  ['siparisler.dokum.alinamadi', 'Adisyon alınamadı'],
  ['siparisler.dokum.kalemler', 'Kalemler'],
  ['siparisler.dokum.iptal', 'İptal'],
  ['siparisler.dokum.ikram', 'İkram'],
  ['siparisler.dokum.indirim', 'İndirim'],
  ['siparisler.dokum.servis', 'Servis'],
  ['siparisler.dokum.toplam', 'Toplam'],
  ['siparisler.dokum.odemeler', 'Ödemeler'],
  ['siparisler.dokum.korKasaTerim', 'kör kasa'],
  ['siparisler.dokum.sitedeOdendi', 'Sitede online ödendi'],
  ['siparisler.dokum.odemeYok', 'Ödeme kaydı yok (ikram ya da ciro dışı kapanış)'],
  ['siparisler.dokum.odemeIptal', 'iptal edildi'],
  ['siparisler.dokum.yazarkasa', 'Yazarkasa fişi'],
  ['siparisler.dokum.fisIptal', 'İptal edildi'],
  ['siparisler.iptal.baslik', 'Siparişi iptal et'],
  ['siparisler.iptal.neden', 'Neden'],
  ['siparisler.iptal.ornek', 'Ör. müşteri vazgeçti'],
  ['siparisler.iptal.nedenYazin', 'İptal nedenini yazın'],
  ['siparisler.iptal.edildi', 'Sipariş iptal edildi'],
  ['siparisler.iade.dugme', 'Kalem iade et'],
  ['siparisler.iade.yazarkasa', 'Yazarkasada kesilen fişin iadesi cihazdan ayrıca yapılır; kart iadesi banka POS’undan'],
  ['siparisler.iade.altBaslik', 'Nakit iade kasadan çıkış sayılır; kart iadesi banka POS’undan yapılır'],
  ['siparisler.iade.vazgec', 'Vazgeç'],
  ['siparisler.iade.iadeEt', 'İade et'],
  ['siparisler.iade.geriVerilecek', 'Geri verilecek'],
  ['siparisler.iade.indirimDustu', 'adisyondaki indirim düşüldü'],
  ['siparisler.iade.servisEklendi', 'servis ücreti eklendi'],
  ['siparisler.iade.neden', 'İade nedeni'],
  ['siparisler.iade.nedenOrnek', 'İade nedeni (ör. müşteri vazgeçti)'],
  ['siparisler.iade.kalemSecin', 'İade edilecek kalemi seçin'],
  ['siparisler.iade.nedenYazin', 'İade nedenini yazın'],
];

describe('sözlük', () => {
  it('Türkçe değerler eski metnin aynısı', () => {
    for (const [k, v] of ESKI) expect(tr[k], k).toBe(v);
    // Eskiden şablonla kurulan metinler (eski kodun ifadesiyle)
    const t = (k: DilAnahtari, d?: Record<string, string | number>) => cevir('tr', k, d);
    const saat = '14:05';
    expect(t('siparisler.acilis', { saat })).toBe(`Açılış ${saat}`);
    expect(t('siparisler.urun', { sayi: 3 })).toBe(`${3} ürün`);
    expect(t('siparisler.kapanis', { saat })).toBe(`kapanış ${saat}`);
    expect(t('siparisler.kaldi', { tutar: tl(1500) })).toBe(`${tl(1500)} kaldı`);
    expect(t('siparisler.barda', { sayi: 2 })).toBe(`${2} barda`);
    expect(t('siparisler.hazirSayi', { sayi: 2 })).toBe(`${2} hazır`);
    expect(t('siparisler.kapanan.bulundu', { sayi: 4 })).toBe(`${4} adisyon bulundu`);
    expect(t('siparisler.kapanan.sayi', { sayi: 4 })).toBe(`${4} kapanan adisyon`);
    expect(t('siparisler.kapanan.gunBos', { tarih: '22 Kasım 2026' })).toBe(`${'22 Kasım 2026'} günü kapanan adisyon yok`);
    expect(t('siparisler.kapanan.aramaBosMetin', { ara: 'latte' })).toBe(`“${'latte'}” bu günün kapananlarında yok. Adisyon no, masa, müşteri, ürün adı ya da tutarla arayın`);
    expect(t('siparisler.kapanan.fis', { no: 12 })).toBe(`Fiş ${12}`);
    expect(t('siparisler.kapanan.iptalSayi', { sayi: 1 })).toBe(`${1} iptal`);
    expect(t('siparisler.kapanan.ikramSayi', { sayi: 1 })).toBe(`${1} ikram`);
    expect(t('siparisler.dokum.acilis', { saat })).toBe(`açılış ${saat}`);
    expect(t('siparisler.dokum.not', { not: 'Az şekerli' })).toBe('Not: Az şekerli');
    const neden = 'Yanlış giriş';
    expect(t('siparisler.dokum.iptalNeden', { neden })).toBe(`İptal${neden ? `: ${neden}` : ''}`);
    expect(t('siparisler.dokum.ikramNeden', { neden })).toBe(`İkram${neden ? `: ${neden}` : ''}`);
    expect(t('siparisler.dokum.indirimNeden', { neden })).toBe(`İndirim${neden ? ` (${neden})` : ''}`);
    expect(t('siparisler.dokum.alan', { ad: 'Ayşe' })).toBe('alan Ayşe');
    expect(t('siparisler.dokum.odemeIptalNeden', { neden })).toBe(`iptal edildi${neden ? `: ${neden}` : ''}`);
    expect(t('siparisler.dokum.korKasa')).toBe('Ödeme dökümü bu rolde gösterilmiyor ({terim})');
    // Satışın iptali (yazarkasa fişi olmadan ve varken)
    const eskiGovde = (label: string, total: number, fiscal: boolean) => `${label} · ${tl(total)}. Alınan ödemeler ve ürünler iptal edilir; ciroya sayılmaz, denetim kaydına yazılır${fiscal ? '. Yazarkasada kesilen fiş cihazdan ayrıca iptal edilmeli' : ''}`;
    expect(t('siparisler.iptal.metin', { ad: 'No 12', tutar: tl(4500) })).toBe(eskiGovde('No 12', 4500, false));
    expect(t('siparisler.iptal.metinYazarkasa', { ad: 'B3 #7', tutar: tl(4500) })).toBe(eskiGovde('B3 #7', 4500, true));
    // Kalem iadesi
    expect(t('siparisler.iade.tutarIadeEt', { tutar: tl(2000) })).toBe(`${tl(2000)} iade et`);
    expect(t('siparisler.iade.satir', { adet: 2, fiyat: tl(1000) })).toBe(`${2} adet · ${tl(1000)}`);
    expect(t('siparisler.iade.azalt', { ad: 'Latte' })).toBe('Latte bir azalt');
    expect(t('siparisler.iade.artir', { ad: 'Latte' })).toBe('Latte bir artır');
    const nedenler = ['adisyondaki indirim düşüldü', 'servis ücreti eklendi'];
    expect(t('siparisler.iade.liste', { tutar: tl(3000) })).toBe(`Liste fiyatı ${tl(3000)}`);
    expect(t('siparisler.iade.listeNedenli', { tutar: tl(3000), nedenler: nedenler.join(', ') })).toBe(`Liste fiyatı ${tl(3000)}; ${nedenler.join(', ')}`);
    const eskiYol = (m: { name: string; zField: string; amount: number }) => `${m.name} ${tl(m.amount)}${m.zField === 'cash' ? ' kasadan' : m.zField === 'card' ? ' banka POS’undan' : ''}`;
    for (const [k, zField] of [['siparisler.iade.yolKasadan', 'cash'], ['siparisler.iade.yolBanka', 'card'], ['siparisler.iade.yol', 'other']] as const) {
      expect(t(k, { ad: 'Nakit', tutar: tl(500) })).toBe(eskiYol({ name: 'Nakit', zField, amount: 500 }));
    }
    expect(t('siparisler.iade.edildi', { tutar: tl(500) })).toBe(`${tl(500)} iade edildi`);
    expect(t('siparisler.iade.edildiYollar', { tutar: tl(500), yollar: 'Nakit ₺5,00 kasadan' })).toBe(`${tl(500)} iade edildi: Nakit ₺5,00 kasadan`);
  });

  it('bütün anahtarların İngilizcesi var ve Türkçe değil', () => {
    const anahtarlar = Object.keys(tr).filter((k) => k.startsWith('siparisler.')) as DilAnahtari[];
    expect(anahtarlar.length).toBeGreaterThan(100);
    for (const k of anahtarlar) {
      expect(en[k], `${k} en.ts'te yok`).toBeTruthy();
      expect(en[k]!.replace(/\{\w+\}/g, ''), k).not.toMatch(TURKCE);
    }
  });

  it('ekran dosyalarında kullanılan her anahtar sözlükte ve İngilizcesi var', () => {
    const kullanilan = new Set<string>();
    for (const f of [...DOSYALAR, 'src/pages/IadePage.tsx']) for (const m of read(f).matchAll(/\bt\('([\w.]+)'/g)) kullanilan.add(m[1]!);
    // Anahtar değişkenle de verilir (aşama etiketleri, dallı metinler): dosyadaki her 'siparisler.…' dizesi
    for (const f of DOSYALAR) for (const m of read(f).matchAll(/'(siparisler\.[\w.]+)'/g)) kullanilan.add(m[1]!);
    expect(kullanilan.size).toBeGreaterThan(100);
    for (const k of kullanilan) {
      expect(Object.hasOwn(tr, k), `${k} tr.ts'te yok`).toBe(true);
      expect(en[k as DilAnahtari], `${k} en.ts'te yok`).toBeTruthy();
    }
  });

  it('ekran dosyalarında elle yazılmış Türkçe metin kalmadı (yorum dışında)', () => {
    for (const f of DOSYALAR) {
      const kod = yorumsuz(read(f));
      // Türkçe harfli her dize: yalnız terim kimliği (Terim ad="kör kasa"; shared/terimler.ts)
      const harfli = [...kod.matchAll(/(['"`])((?:(?!\1)[^\\\n]|\\.)*[çğıöşüÇĞİÖŞÜ](?:(?!\1)[^\\\n]|\\.)*)\1/g)].map((m) => m[2]).filter((s) => s !== 'kör kasa');
      expect(harfli, f).toEqual([]);
      // JSX metni (etiketler arası düz yazı) ve UI özelliklerine düz dize yazılmaz
      const jsx = [...kod.matchAll(/(?<!=)>\s*([A-Za-zÇĞİÖŞÜçğıöşü][^<>{}=;()]*?)\s*</g)].map((m) => m[1]).filter((s) => !/^[A-Z]\w*$/.test(s!));
      expect(jsx, f).toEqual([]);
      const ozellik = [...kod.matchAll(/\b(title|subtitle|label|hint|placeholder|aria-label|aria-description|leafLabel|confirmLabel|required)="([^"]*\p{L}[^"]*)"/gu)].map((m) => `${m[1]}="${m[2]}"`);
      expect(ozellik, f).toEqual([]);
    }
  });
});

describe('geçen süre dile göre (shared/time.ts)', () => {
  it('Türkçe eski biçim (varsayılan); İngilizcede "just now", "min", "h"', () => {
    const t0 = Date.parse('2026-12-17T10:00:00+03:00');
    expect([fmtAgo(t0, t0 + 30_000), fmtAgo(t0, t0 + 12 * 60_000), fmtAgo(t0, t0 + 65 * 60_000), fmtElapsed(t0, t0 + 120 * 60_000)]).toEqual(['az önce', '12 dk', '1 sa 5 dk', '2 sa']);
    expect([fmtAgo(t0, t0 + 30_000, 'tr'), fmtElapsed(t0, t0, 'tr')]).toEqual(['az önce', '0 dk']);
    expect([fmtAgo(t0, t0 + 30_000, 'en'), fmtAgo(t0, t0 + 12 * 60_000, 'en'), fmtAgo(t0, t0 + 65 * 60_000, 'en'), fmtElapsed(t0, t0 + 120 * 60_000, 'en')]).toEqual(['just now', '12 min', '1 h 5 min', '2 h']);
  });
});

describe('bugünün fişinden Siparişler › Kapanan (adres durumu)', () => {
  it('kimlik ve numara; başka durumda yok', () => {
    expect(kapananaGelen(kapananDurumu('o1', 12))).toEqual({ id: 'o1', no: 12 });
    for (const x of [null, undefined, {}, { kapanan: null }, { kapanan: { id: '', no: 1 } }, { kapanan: { id: 'o1' } }, { kapanan: { id: 'o1', no: '12' } }, { satis: 'x' }, 'x']) expect(kapananaGelen(x)).toBeNull();
  });

  it('İade ekranının bugünkü listesi Siparişler\'e bu durumla bağlanır; "bulunamadı" yalnız ikisi de boşsa', () => {
    const sayfa = read('src/pages/IadePage.tsx');
    expect(sayfa).toMatch(/to="\/siparisler"\s+state=\{kapananDurumu\(r\.orderId, r\.orderNo\)\}/);
    expect(sayfa).toContain('bugunku.length > 0 ? null : (');
    expect(sayfa).toContain("r.rows.length === 1 && metin.trim() && !r.todayRows?.length");
    const siparisler = read('src/pages/OrdersPage.tsx');
    expect(siparisler).toContain('kapananaGelen(location.state)');
    expect(siparisler).toContain("gelen ? 'kapanan' : canHand ? 'acik' : 'paket'");
    // Bir kez: adresin durumu silinir, yenilenince döküm yeniden açılmaz (e2e/perakende.mjs `siparislerIngilizce` de bakar)
    expect(siparisler).toContain('navigate(`${location.pathname}${location.search}`, { replace: true, state: null })');
  });
});

// ─── Çizim ───────────────────────────────────────────────────────────────────

const GUN = '2026-12-17';
const AN = Date.parse('2026-12-17T14:05:00+03:00');
const satir = (x: Partial<ClosedOrderRow> = {}): ClosedOrderRow =>
  ({
    id: 'o1',
    no: 12,
    type: 'tezgah',
    source: 'pos',
    tableName: null,
    numarator: null,
    extLabel: null,
    extNo: null,
    deliveryName: null,
    platform: null,
    platformCode: null,
    customerName: null,
    openedAt: AN - 600_000,
    closedAt: AN,
    total: 289_000,
    extPaid: false,
    itemCount: 3,
    summary: '2 Cotton Pillow, 1 Gift Wrap',
    more: 0,
    voided: 1,
    comped: 1,
    methods: ['Cash'],
    receiptNo: null,
    ...x,
  }) as ClosedOrderRow;
const siparis = (): OrderDTO =>
  ({
    id: 'o1',
    no: 12,
    type: 'tezgah',
    source: 'pos',
    status: 'kapali',
    tableName: null,
    numarator: null,
    extLabel: null,
    extNo: null,
    deliveryName: null,
    platform: null,
    platformCode: null,
    openedAt: AN - 600_000,
    closedAt: AN,
    waiterName: null,
    extPaid: false,
    extTotal: null,
    total: 289_000,
    paid: 289_000,
    discountType: 'percent',
    discountValue: 10,
    discountReason: 'Staff',
    serviceRate: 0,
    totals: { lineDiscounts: 0, orderDiscount: 32_000, service: 0 },
    items: [
      { id: 'i1', name: 'Cotton Pillow', size: 'TEK', qty: 2, unitPrice: 120_000, kdvRate: 16, taxCode: 'B', discount: 0, complimentary: false, voided: false, note: 'Gift', optionsText: null, voidReason: null, compReason: null },
      { id: 'i2', name: 'Gift Wrap', size: 'TEK', qty: 1, unitPrice: 10_000, kdvRate: 0, taxCode: 'C', discount: 0, complimentary: true, voided: false, note: null, optionsText: null, voidReason: null, compReason: 'Promo' },
      { id: 'i3', name: 'Towel', size: 'TEK', qty: 1, unitPrice: 50_000, kdvRate: 16, taxCode: 'B', discount: 0, complimentary: false, voided: true, note: null, optionsText: null, voidReason: 'Wrong item', compReason: null },
    ],
    payments: [
      { id: 'p1', methodId: 'm1', methodName: 'Cash', zField: 'cash', amount: 200_000, tip: 0, createdAt: AN, userName: 'Ayşe', refundedAt: null, refundReason: null },
      { id: 'p2', methodId: 'm2', methodName: 'Card', zField: 'card', amount: 89_000, tip: 0, createdAt: AN, userName: null, refundedAt: AN, refundReason: 'Wrong card' },
    ],
  }) as unknown as OrderDTO;

function istemci(perms: string[]) {
  useAuth.setState({ me: { id: 'u1', name: 'Ayşe', role: 'kasiyer', permissions: perms } });
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity } } });
  qc.setQueryData(['bootstrap'], { day: { id: 'g', zNo: 3, date: GUN }, settings: { serviceMode: 'self', sizeLabels: {}, tipsEnabled: false }, integrations: {}, users: [], profil: null });
  return qc;
}
const ciz = (qc: QueryClient, el: ReactNode, path = '/siparisler', state: unknown = null) =>
  renderToStaticMarkup(createElement(QueryClientProvider, { client: qc }, createElement(MemoryRouter, { initialEntries: [{ pathname: path, state }] }, el)));
/** Görünen metin ve erişilebilir adlar (etiketsiz HTML) */
const yazi = (html: string) =>
  [...html.matchAll(/(?:aria-label|aria-description|title|placeholder)="([^"]*)"/g)]
    .map((m) => m[1]!)
    .concat(html.replace(/<[^>]+>/g, '\n').split('\n'))
    .map((s) => s.trim())
    .filter(Boolean);
/** Veri: kişi, ürün, ödeme türü adları ve kullanıcının yazdığı nedenler */
const VERI = ['Ayşe', 'Cotton Pillow', 'Gift Wrap', 'Towel', 'Staff', 'Promo', 'Wrong item', 'Wrong card', 'Gift', 'Cash', 'Card'];
const turkceKalan = (html: string) =>
  yazi(html)
    .map((s) => VERI.reduce((x, v) => x.split(v).join(' '), s))
    .filter((s) => TURKCE.test(s));

describe('çizim: Türkçe eski metin, İngilizcede Türkçe yok', () => {
  it('İade aramasının bugünkü listesi: Siparişler\'e girebilen rolde bağlantı, giremeyende bağlantısız not (iki dilde)', async () => {
    const { BugununFisleri } = (await load('src/pages/IadePage.tsx')) as { BugununFisleri: FC<Record<string, unknown>> };
    const rows = [{ orderId: 'o1', orderNo: 12, closedAt: AN, total: 289_000, payments: [] }];
    const cizListe = (perms: string[]) => ciz(istemci(perms), createElement(BugununFisleri, { rows, aranan: '12' }), '/iade');
    for (const perms of [['iade.yap', 'siparis.al'], ['iade.yap', 'paket.yonet']]) {
      const html = cizListe(perms);
      expect(html).toContain('href="/siparisler"');
      expect(html).toContain('Siparişler’de aç');
      expect(html).not.toContain('Siparişler’den yetkili yapar');
    }
    // Yalnız iade yetkili özel rol: Siparişler'in koruması onu ana ekrana atardı
    const yetkisiz = cizListe(['iade.yap']);
    expect(yetkisiz).not.toContain('<a ');
    expect(yetkisiz).toContain('Siparişler’den yetkili yapar');
    expect(yetkisiz).not.toContain('Siparişler’de aç');
    for (const s of ['Bugünün fişi', 'Fiş #12', 'bugün 14:05']) expect(yetkisiz, s).toContain(s);
    dilde('en');
    const en1 = cizListe(['iade.yap', 'siparis.al']);
    const en2 = cizListe(['iade.yap']);
    expect(en1).toContain('Open in Orders');
    expect(en2).toContain('A manager does this in Orders');
    for (const s of ['Today’s receipts', 'Receipt #12', 'today 14:05']) expect(en2, s).toContain(s);
    expect([...turkceKalan(en1), ...turkceKalan(en2)]).toEqual([]);
  });

  it('Kapanan listesi ve iade aramasından gelen fişin dökümü (kalem iadesi ve iptal düğmeleriyle)', async () => {
    const { ClosedOrders } = (await load('src/pages/orders/ClosedOrders.tsx')) as { ClosedOrders: FC<Record<string, unknown>> };
    const cizKapanan = () => {
      const qc = istemci(['odeme.al', 'siparis.iptal']);
      const sayfa: ClosedOrdersDTO = { date: GUN, today: GUN, count: 1, rows: [satir({ receiptNo: 7 })], next: null };
      qc.setQueryData(['orders', 'kapanan', '', '12'], { pages: [sayfa], pageParams: [''] });
      const detay: ClosedOrderDetailDTO = { order: siparis(), paymentsHidden: false, receipts: [{ id: 'f1', zNo: 3, receiptNo: 7, at: AN, cancelled: true, amount: 289_000 }], date: GUN };
      qc.setQueryData(['orders', 'kapanan', 'detay', 'o1'], detay);
      return ciz(qc, createElement(ClosedOrders, { gelen: { id: 'o1', no: 12 } }));
    };
    const trHtml = cizKapanan();
    for (const s of ['>Kapanan adisyonlarda ara<', 'placeholder="No, masa, müşteri, ürün ya da tutar"', 'value="12"', '1 adisyon bulundu', '3 ürün', 'kapanış 14:05', 'Fiş 7', '1 iptal', '1 ikram', 'aria-description="Uzun basınca iptal"']) expect(trHtml, s).toContain(s);
    // Döküm (iade aramasından gelen fiş açık): başlık, alt başlık, kalemler, iptal ve ikram nedenleri, indirim, ödemeler, fiş
    for (const s of ['açılış 13:55', 'Adisyonu aç', 'Hesabı yeniden yazdır', 'Kalem iade et', 'Siparişi iptal et', 'Kalemler', 'Not: Gift', 'İptal: Wrong item', 'İkram: Promo', 'İndirim (Staff)', 'Toplam', 'Ödemeler', 'alan Ayşe', 'iptal edildi: Wrong card', 'Yazarkasa fişi', 'İptal edildi']) expect(trHtml, s).toContain(s);
    dilde('en');
    const enHtml = cizKapanan();
    for (const s of ['>Search closed sales<', 'Matching sales: 1', '3 items', 'closed 14:05', 'Receipt 7', '1 voided', '1 complimentary', 'opened 13:55', 'Open sale', 'Reprint receipt', 'Return items', 'Void sale', 'Voided: Wrong item', 'Complimentary: Promo', 'Discount (Staff)', 'taken by Ayşe', 'cancelled: Wrong card', 'Fiscal receipt']) expect(enHtml, s).toContain(s);
    expect(enHtml).toMatch(/17 December 2026/);
    expect(turkceKalan(enHtml)).toEqual([]);
  });

  it('dönem seçimi yalnız rapor yetkisiyle; aralığın satırında adisyonun günü (iki dilde)', async () => {
    const { ClosedOrders } = (await load('src/pages/orders/ClosedOrders.tsx')) as { ClosedOrders: FC<Record<string, unknown>> };
    const cizDonem = (perms: string[], gunlu = true) => {
      const qc = istemci(perms);
      const rows = [satir({ id: 'o1', day: GUN }), satir({ id: 'o2', no: 13, day: '2026-12-16' }), satir({ id: 'o3', no: 14, day: '2026-12-10' })].map((r) => (gunlu ? r : { ...r, day: undefined }));
      qc.setQueryData(['orders', 'kapanan', '', ''], { pages: [{ date: GUN, today: GUN, count: 3, rows, next: null }], pageParams: [''] });
      return ciz(qc, createElement(ClosedOrders));
    };
    const rapor = cizDonem(['rapor.gor']);
    for (const s of ['aria-label="Dönem"', '>Bugün<', '>Son 7 gün<', '>Son 30 gün<', '>Gün seç<', 'Bugün · 3 ürün · kapanış 14:05', 'Dün · 3 ürün · kapanış 14:05', '10 Ara · 3 ürün · kapanış 14:05']) expect(rapor, s).toContain(s);
    // Personel: seçim yok (yalnız bugün); tek günün satırında (gün alanı yok) gün yazmaz
    const personel = cizDonem(['siparis.al']);
    expect(personel).not.toContain('aria-label="Dönem"');
    expect(personel).not.toContain('Son 7 gün');
    expect(cizDonem(['rapor.gor'], false)).toContain('>3 ürün · kapanış 14:05<');
    dilde('en');
    const enHtml = cizDonem(['rapor.gor']);
    for (const s of ['aria-label="Period"', '>Today<', '>Last 7 days<', '>Last 30 days<', '>Pick a day<', 'Today · 3 items · closed 14:05', 'Yesterday · 3 items', '10 Dec · 3 items', 'placeholder="No., customer, product or amount"']) expect(enHtml, s).toContain(s);
    expect(turkceKalan(enHtml)).toEqual([]);
  });

  it('kör kasada ödeme dökümünün notu: terim cümlenin içinde, iki dilde', async () => {
    const { ClosedOrders } = (await load('src/pages/orders/ClosedOrders.tsx')) as { ClosedOrders: FC<Record<string, unknown>> };
    const cizKor = () => {
      const qc = istemci([]);
      qc.setQueryData(['orders', 'kapanan', '', '12'], { pages: [{ date: GUN, today: GUN, count: 0, rows: [], next: null }], pageParams: [''] });
      qc.setQueryData(['orders', 'kapanan', 'detay', 'o1'], { order: { ...siparis(), payments: [] }, paymentsHidden: true, receipts: [], date: GUN });
      return ciz(qc, createElement(ClosedOrders, { gelen: { id: 'o1', no: 12 } }));
    };
    expect(cizKor().replace(/<button[^>]*>/g, '<button>')).toContain('Ödeme dökümü bu rolde gösterilmiyor (<button>kör kasa</button>)');
    dilde('en');
    const enHtml = cizKor();
    expect(enHtml.replace(/<button[^>]*>/g, '<button>')).toContain('Payment details are hidden for this role (<button>blind till</button>)');
    expect(turkceKalan(enHtml)).toEqual([]);
  });

  it('kalem iadesi penceresi', async () => {
    const { IadePenceresi } = (await load('src/pages/orders/ClosedOrders.tsx')) as { IadePenceresi: FC<Record<string, unknown>> };
    const cizIade = (fiscal: boolean) => ciz(istemci(['odeme.al']), createElement(IadePenceresi, { open: true, order: siparis(), fiscal, onClose: () => {}, onDone: () => {} }));
    const trHtml = cizIade(false);
    for (const s of ['Kalem iade et', 'Nakit iade kasadan çıkış sayılır; kart iadesi banka POS’undan yapılır', 'Vazgeç', 'İade et', '2 adet · ', 'aria-label="Cotton Pillow bir azalt"', 'aria-label="Cotton Pillow bir artır"', 'placeholder="İade nedeni (ör. müşteri vazgeçti)"', 'aria-label="İade nedeni"']) expect(trHtml, s).toContain(s);
    expect(cizIade(true)).toContain('Yazarkasada kesilen fişin iadesi cihazdan ayrıca yapılır; kart iadesi banka POS’undan');
    dilde('en');
    const enHtml = cizIade(false);
    for (const s of ['Return items', 'A cash refund is taken out of the till', 'Cancel', '>Return<', '2 pcs · ', 'aria-label="One less Cotton Pillow"', 'aria-label="One more Cotton Pillow"', 'placeholder="Return reason (e.g. customer changed their mind)"']) expect(enHtml, s).toContain(s);
    expect(turkceKalan(enHtml)).toEqual([]);
  });

  it('mağazanın kalem iadesi penceresi: mobil para varken geri ödemenin yolu alt başlıkta, iki dilde', async () => {
    const { IadePenceresi } = (await load('src/pages/orders/ClosedOrders.tsx')) as { IadePenceresi: FC<Record<string, unknown>> };
    const KE = { v: 1, ulke: 'KE', isTuru: 'perakende', sektor: 'ev_yasam', paraBirimi: 'KES', yerel: 'en-KE', kesir: 0, dil: 'en', ozellikler: ['barkod', 'mobilpara'] };
    const cizIade = () => {
      const qc = istemci(['odeme.al']);
      qc.setQueryData(['bootstrap'], (b: object | undefined) => ({ ...b, profil: KE, paymentMethods: [{ id: 'mp', name: 'M-Pesa', kind: 'mobil', zField: 'other', channel: null, color: '', reference: 'zorunlu' }] }));
      return ciz(qc, createElement(IadePenceresi, { open: true, order: siparis(), fiscal: false, onClose: () => {}, onDone: () => {} }));
    };
    expect(cizIade()).toContain('Nakit iade kasadan çıkar; kart iadesi kart cihazından, M-Pesa iadesi M-Pesa’dan yapılır');
    dilde('en');
    expect(cizIade()).toContain('A cash refund comes out of the till; do card refunds on the card terminal and M-Pesa refunds in M-Pesa');
  });

  it('Siparişler ekranı: sekmeler, başlık, kart (geçen süre, kalan, rozetler) ve boş durum', async () => {
    const { default: OrdersPage } = (await load('src/pages/OrdersPage.tsx')) as { default: FC };
    const cizSiparisler = (acik: unknown[]) => {
      const qc = istemci(['siparis.al', 'odeme.al']);
      qc.setQueryData(['orders', 'acik'], acik);
      qc.setQueryData(['orders', 'kapali', 'teslim'], []);
      return ciz(qc, createElement(OrdersPage));
    };
    const simdi = Date.now();
    const kart = { ...siparis(), status: 'acik', closedAt: null, openedAt: simdi - 12 * 60_000, paid: 100_000, payments: [{ ...siparis().payments[0], amount: 100_000 }], items: [{ ...siparis().items[0], held: true, stationId: null, status: 'yeni' }] };
    const trHtml = cizSiparisler([kart]);
    for (const s of ['Siparişler', 'aria-label="Sipariş listesi"', 'Açık', 'Paket ve gel-al', 'Kapanan', 'Tezgâh, gel-al ve paket siparişleri', '2 ürün', '12 dk', 'kaldı', 'Ödeme bekliyor']) expect(trHtml, s).toContain(s);
    expect(cizSiparisler([])).toContain('Açık sipariş yok');
    dilde('en');
    const enHtml = cizSiparisler([kart]);
    for (const s of ['Orders', 'aria-label="Order list"', 'Open', 'Delivery and pickup', 'Closed', 'Counter, pickup and delivery orders', '2 items', '12 min', 'left', 'Awaiting payment']) expect(enHtml, s).toContain(s);
    expect(turkceKalan(enHtml)).toEqual([]);
    const bos = cizSiparisler([]);
    expect(bos).toContain('No open orders');
    expect(bos).toContain('Start a new sale from the Sale screen');
  });

  it('iade aramasından gelince Siparişler Kapanan sekmesinde açılır; adresle açılınca eskisi gibi Açık', async () => {
    const { default: OrdersPage } = (await load('src/pages/OrdersPage.tsx')) as { default: FC };
    const qc = istemci(['siparis.al', 'odeme.al']);
    qc.setQueryData(['orders', 'acik'], []);
    qc.setQueryData(['orders', 'kapali', 'teslim'], []);
    const secili = (html: string) => html.match(/<button[^>]*aria-selected="true"[^>]*>.*?<\/button>/)?.[0] ?? '';
    expect(secili(ciz(qc, createElement(OrdersPage)))).toContain('Açık');
    const gelen = ciz(qc, createElement(OrdersPage), '/siparisler', kapananDurumu('o1', 12));
    expect(secili(gelen)).toContain('Kapanan');
    expect(gelen).toContain('value="12"');
  });
});

describe('kapanan siparişin penceresi', () => {
  it('içeriğin kenar boşluğu pencerenin başlığı ve düğmeleriyle aynı hizada', () => {
    const govde = readFileSync(join(__dirname, '..', 'src/pages/orders/ClosedOrders.tsx'), 'utf8').split('function ClosedDetail(')[1]!;
    expect(govde.match(/className="flex flex-col gap-[24] p-5 sm:px-6"/g)).toHaveLength(2);
  });
});
