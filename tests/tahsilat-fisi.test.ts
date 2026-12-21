import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { createElement, type FC } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { cevir, type Dil, type DilAnahtari, DILLER, en, etkinDiliKur, tr } from '@shared/dil';
import { paraAyarla, tl, tlFis, tlPlain } from '@shared/money';
import type { SubeProfili } from '@shared/profil';
import type { BootstrapDTO, OrderDTO } from '@shared/types';
import { vergiAyarla } from '@shared/vergi';
import { type Harness, startApp } from './harness';

/**
 * Açık hesap tahsilatının fişi ve müşterinin hesap hareketleri (src/lib/print.tsx `TahsilatFisi`, `HesapHareketleriFisi`;
 * Müşteriler ekranı src/pages/CustomersPage.tsx). Tahsilattan sonra "Fiş yazdır" (kendiliğinden basılmaz), Hesap
 * hareketleri kartında "Yazdır". Tutar, an ve kalan bakiye sunucunun tahsilattan sonra yenilenen kaydından (ekstre satırı ve
 * müşterinin bakiyesi); istemci para hesabı yapmaz, yeni uç yok, `/cash/collect` yanıtı aynı (`{ ok: true }`). Fişin dili
 * ve parası şubenin profilinden (KP-19; ₺ yabancı şubede yok); mali değeri yoktur. İki fişin HTML'i dosyayla
 * (tests/fixtures/tahsilat-fisi.golden.json; Türkçe ve İngilizce, işlem kodlu ve kodsuz, iptal edilmiş tahsilat ters
 * kaydıyla) cihazın iki dilinde de bayt bayt aynı; yalnız bilerek yeniden üretilir: ASILPOS_GOLDEN=1 npx vitest run
 * --project node tests/tahsilat-fisi.test.ts. Var olan fişler bu işle değişmez: sabit dosyaları (fis-tr, fis-dili-tr,
 * fis-kenya, fis-kenya-gun-sonu, islem-kodu-tr, vergi-kodu-tr) yerinde, kilit testleri (para-sabit, fis-dili, fis-kenya,
 * fis-gun-sonu-en, islem-kodu-tr-sabit, vergi-kodu-tr-sabit) aynen geçer
 */

const DOSYA = new URL('./fixtures/tahsilat-fisi.golden.json', import.meta.url);
const URET = process.env.ASILPOS_GOLDEN === '1';
const kok = join(import.meta.dirname, '..');

type Props = Record<string, unknown>;
// Değişkenle: sunucu tsconfig'i (jsx yok) .tsx'i çözmeye kalkmaz
const PRINT = '../src/lib/print';
type Print = Record<'TahsilatFisi' | 'HesapHareketleriFisi', FC<Props>>;
const print = () => import(/* @vite-ignore */ PRINT) as Promise<Print>;

interface Hareket {
  id: string;
  kind: 'borc' | 'tahsilat' | 'duzeltme';
  amount: number;
  note: string | null;
  createdAt: number;
  paymentId: string | null;
  methodId: string | null;
  dayId: string | null;
  userId?: string | null;
}
interface Detay {
  customer: { id: string; name: string; balance: number };
  ledger: Hareket[];
}
type Sayfa = {
  sonTahsilatSatiri: (ledger: readonly Hareket[], onceki: ReadonlySet<string>, istek: { methodId: string; amount: number }) => Hareket | null;
  sonTahsilatFisi: (detay: Detay, satir: Hareket, boot: Pick<BootstrapDTO, 'paymentMethods' | 'users'>, ek: { kod: string | null; ben: string | null }) => Record<string, unknown> & { tutar: number; kalan: number; an: number; odeme: string; alan: string | null; kod: string | null; musteri: string };
  TahsilatSonucu: FC<{ son: Record<string, unknown>; onYazdir: () => void }>;
};
const sayfa = () => import(/* @vite-ignore */ join(kok, 'src/pages/CustomersPage.tsx')) as Promise<Sayfa>;

const AN = Date.parse('2026-12-15T18:30:00+03:00');
const GUN = 86_400_000;
let simdi: ReturnType<typeof vi.spyOn> | null = null;
const saatiDondur = () => {
  simdi = vi.spyOn(Date, 'now').mockReturnValue(AN);
};
const saatiBirak = () => {
  simdi?.mockRestore();
  simdi = null;
};
afterEach(() => {
  saatiBirak();
  etkinDiliKur('tr');
  paraAyarla(null);
  vergiAyarla(null);
});

const TR_MAGAZA: SubeProfili = { v: 1, ulke: 'TR', isTuru: 'perakende', sektor: 'ev_yasam', paraBirimi: 'TRY', yerel: 'tr-TR', kesir: 2, dil: 'tr', ozellikler: ['barkod', 'stok', 'iade'] };
const KE: SubeProfili = {
  v: 1,
  ulke: 'KE',
  isTuru: 'perakende',
  sektor: 'ev_yasam',
  paraBirimi: 'KES',
  yerel: 'en-KE',
  kesir: 0,
  dil: 'en',
  vergi: { varsayilan: 'B', kodlar: [{ kod: 'B', oran: 16 }, { kod: 'C', oran: 0 }, { kod: 'A', oran: 0, muaf: true }] },
  ozellikler: ['barkod', 'mobilpara', 'stok', 'iade'],
};

/** Türkiye kafesinin (profil yok) ve Kenya mağazasının açılış verisi: fişin okuduğu alanlar */
const KAFE = {
  branch: { name: 'Tuzla', code: 'TZL' },
  settings: { businessName: "L'Affogato Coffee & Dessert", receiptHeader: 'Kahve · Tatlı · Karaoke', businessAddress: 'Örnek Mah. Sahil Cad. No: 12/B Tuzla / İstanbul', businessPhone: '0216 000 00 00', receiptFooter: 'Afiyet olsun' },
} as unknown as BootstrapDTO;
const MAGAZA_TR = { ...KAFE, branch: { name: 'Marina', code: 'MRN' }, profil: TR_MAGAZA } as unknown as BootstrapDTO;
const MAGAZA_KE = {
  branch: { name: 'Village Market', code: 'VMK' },
  settings: { businessName: 'Casa Linen & Home', receiptHeader: 'Bedding · Kitchen · Fragrance', businessAddress: 'Limuru Road, Gigiri, Nairobi', businessPhone: '+254 700 000 000', receiptFooter: 'Thank you for shopping with us' },
  profil: KE,
} as unknown as BootstrapDTO;
/** Eğitim kipindeki Kenya kasası (gün şimdi kapansa eğitim günü olur) */
const MAGAZA_KE_EGITIM = { ...MAGAZA_KE, integrations: { trainingDay: true } } as unknown as BootstrapDTO;

const h_ = (id: string, kind: Hareket['kind'], amount: number, gunOnce: number, ek: Partial<Hareket> = {}): Hareket => ({ id, kind, amount, note: null, createdAt: AN - gunOnce * GUN, paymentId: null, methodId: null, dayId: null, ...ek });

/** Kafenin hareketleri (en yeni önce): açık hesaba satışlar, tahsilat, satışın ödeme iptali (düzeltme; tahsilat iptali değil) */
const KAFE_HAREKETLERI = [
  h_('L4', 'duzeltme', -4_500, 0.5, { note: 'Ödeme iptali: Yanlış masaya yazıldı', paymentId: 'P57' }),
  h_('L3', 'borc', 4_500, 1, { note: '#57 adisyon (yazarkasa)', paymentId: 'P57' }),
  h_('L2', 'tahsilat', -10_000, 2, { paymentId: 'P2', methodId: 'nakit' }),
  h_('L1', 'borc', 25_000, 3, { note: '#41 adisyon', paymentId: 'P41' }),
];
/** Mağazanın hareketleri: iptal edilen tahsilat ve ters kaydı (KS33; not şubenin dilinde yazılır), kodlu tahsilat, satış */
const magazaHareketleri = (iptalNotu: string) => [
  h_('M4', 'duzeltme', 50_000, 0.2, { note: iptalNotu, paymentId: 'Q2', methodId: 'nakit' }),
  h_('M3', 'tahsilat', -50_000, 0.3, { paymentId: 'Q2', methodId: 'nakit' }),
  h_('M2', 'tahsilat', -20_000, 1, { paymentId: 'Q1', methodId: 'mpesa' }),
  h_('M1', 'borc', 120_000, 2, { note: '#41 adisyon', paymentId: 'Q0' }),
];

const tahsilat = (ek: Props = {}) => ({ musteri: 'Ayşe Yılmaz', tutar: 10_000, odeme: 'Nakit', kod: null, an: AN, kalan: 15_000, alan: 'Zeynep', ...ek });

async function fisler(cihaz: Dil): Promise<Record<string, string>> {
  const p = await print();
  etkinDiliKur(cihaz);
  const ciz = (boot: BootstrapDTO, profil: SubeProfili | null, c: keyof Print, props: Props) => {
    paraAyarla(profil);
    vergiAyarla(profil);
    return renderToStaticMarkup(createElement(p[c], { boot, ...props }));
  };
  saatiDondur();
  return {
    'kafe-tahsilat': ciz(KAFE, null, 'TahsilatFisi', tahsilat()),
    'kafe-tahsilat-borc-kapandi': ciz(KAFE, null, 'TahsilatFisi', tahsilat({ tutar: 15_000, odeme: 'Kredi kartı', kalan: 0, alan: null })),
    'kafe-hareketler': ciz(KAFE, null, 'HesapHareketleriFisi', { musteri: 'Ayşe Yılmaz', hareketler: KAFE_HAREKETLERI, bakiye: 15_000 }),
    'kafe-hareketler-tek': ciz(KAFE, null, 'HesapHareketleriFisi', { musteri: 'Ayşe Yılmaz', hareketler: KAFE_HAREKETLERI.slice(3), bakiye: 25_000 }),
    'magaza-tr-hareketler-iptalli': ciz(MAGAZA_TR, TR_MAGAZA, 'HesapHareketleriFisi', { musteri: 'Mehmet Kaya', hareketler: magazaHareketleri('Tahsilat iptali: Yanlış müşteri'), bakiye: 100_000 }),
    'ke-tahsilat-kodlu': ciz(MAGAZA_KE, KE, 'TahsilatFisi', tahsilat({ musteri: 'Amina Otieno', tutar: 20_000, odeme: 'M-Pesa', kod: 'SLK4H7Q2XY', kalan: 100_000, alan: 'Brian Otieno' })),
    'ke-tahsilat-kodsuz': ciz(MAGAZA_KE, KE, 'TahsilatFisi', tahsilat({ musteri: 'Amina Otieno', tutar: 1_234_500, odeme: 'Cash', kalan: 0, alan: 'Christabel Nyambura Wairimu' })),
    'ke-tahsilat-egitim': ciz(MAGAZA_KE_EGITIM, KE, 'TahsilatFisi', tahsilat({ musteri: 'Amina Otieno', tutar: 20_000, odeme: 'M-Pesa', kod: 'SLK4H7Q2XY', kalan: 100_000, alan: 'Brian Otieno' })),
    'ke-hareketler-iptalli': ciz(MAGAZA_KE, KE, 'HesapHareketleriFisi', { musteri: 'Amina Otieno', hareketler: magazaHareketleri('Account payment cancelled: Wrong customer'), bakiye: 100_000 }),
    'ke-hareketler-tek': ciz(MAGAZA_KE, KE, 'HesapHareketleriFisi', { musteri: 'Amina Otieno', hareketler: magazaHareketleri('').slice(3), bakiye: 120_000 }),
  };
}

/** Kâğıttaki metin: etiketler arası " | "; şilinin simgesinden sonraki bölünmez boşluk düz boşluk */
const metni = (html: string) => html.replace(/<[^>]+>/g, '|').replace(/\|+/g, ' | ').replaceAll('&amp;', '&').replaceAll('&#x27;', "'").replaceAll('\u00a0', ' ');
const satir = (l: string, r: string) => `<span class="rc-l">${l}</span><span class="rc-r">${r}</span>`;

describe('fişler: HTML dosyayla bayt bayt aynı', () => {
  it.each(DILLER)('iki fiş, Türkçe ve İngilizce şube, kodlu ve kodsuz, iptalli hareketler (cihazın dili: %s)', async (cihaz) => {
    const metin = `${JSON.stringify(await fisler(cihaz), null, 2)}\n`;
    if ((URET && cihaz === 'tr') || !existsSync(DOSYA)) writeFileSync(DOSYA, metin);
    expect(metin).toBe(readFileSync(DOSYA, 'utf8'));
  });
});

describe('tahsilat fişi', () => {
  it('Türkiye kafesi: başlık, tarih, müşteri, tahsil eden, alınan tutar ve tür, kalan bakiye, "mali değeri yoktur"; işlem kodu satırı yok', async () => {
    const f = await fisler('tr');
    const k = f['kafe-tahsilat']!;
    expect(metni(k)).toBe(
      " | L'Affogato Coffee & Dessert | Kahve · Tatlı · Karaoke | Örnek Mah. Sahil Cad. No: 12/B Tuzla / İstanbul | Tel 0216 000 00 00 | Şube Tuzla · TZL | TAHSİLAT FİŞİ | Tarih | 15.12.2026 18:30 | Müşteri Ayşe Yılmaz | Tahsil eden Zeynep | ALINAN | 100,00 TL | Nakit | 100,00 | Kalan bakiye | 150,00 TL | BİLGİ FİŞİDİR · MALİ DEĞERİ YOKTUR | ",
    );
    expect(k).toContain(satir('Tarih', '15.12.2026 18:30'));
    expect(k).toContain('<div class="rc-total"><span>ALINAN</span><span class="rc-r">100,00 TL</span></div>');
    expect(k).toContain(`<div class="rc-row rc-strong">${satir('Kalan bakiye', '150,00 TL')}</div>`);
    expect(k).not.toMatch(/ref |₺|Afiyet/);
    // Tahsil eden bilinmiyorsa satır yok; borç kapandıysa kalan sıfır yazılır
    expect(metni(f['kafe-tahsilat-borc-kapandi']!)).toContain('| Müşteri Ayşe Yılmaz | ALINAN | 150,00 TL | Kredi kartı | 150,00 | Kalan bakiye | 0,00 TL |');
  });

  it('Kenya mağazası: İngilizce, şilin; M-Pesa kodu ödemenin altında; kodsuz türde satır yok; eğitim gününde damga', async () => {
    const f = await fisler('tr');
    const kodlu = f['ke-tahsilat-kodlu']!;
    expect(metni(kodlu)).toBe(
      ' | Casa Linen & Home | Bedding · Kitchen · Fragrance | Limuru Road, Gigiri, Nairobi | Tel +254 700 000 000 | Branch: Village Market · VMK | PAYMENT RECEIPT | Date | 15/12/2026, 18:30 | Customer: Amina Otieno | Received by: Brian Otieno | RECEIVED | KES 200 | M-Pesa | 200 | M-Pesa ref SLK4H7Q2XY | Balance remaining | KES 1,000 | THIS IS NOT A TAX INVOICE | ',
    );
    const kodsuz = metni(f['ke-tahsilat-kodsuz']!);
    expect(kodsuz).toContain('| RECEIVED | KES 12,345 | Cash | 12,345 | Balance remaining | KES 0 |');
    expect(kodsuz).not.toContain(' ref ');
    const egitim = f['ke-tahsilat-egitim']!;
    expect(egitim.match(/<div class="rc-stamp">THIS IS NOT AN OFFICIAL RECEIPT<\/div>/g)).toHaveLength(2);
    // Türkiye'nin fişine eğitimde de damga basılmaz (öteki fişler gibi)
    for (const [ad, html] of Object.entries(f)) if (ad !== 'ke-tahsilat-egitim') expect(html, ad).not.toContain('rc-stamp');
  });
});

describe('hesap hareketleri fişi', () => {
  it('Türkiye kafesi: "Son N hareket", ekrandaki sırayla açıklama, tutar (borç artı, tahsilat eksi), tarih ve tür; en altta bakiye', async () => {
    const f = await fisler('tr');
    expect(metni(f['kafe-hareketler']!)).toBe(
      " | L'Affogato Coffee & Dessert | Kahve · Tatlı · Karaoke | Örnek Mah. Sahil Cad. No: 12/B Tuzla / İstanbul | Tel 0216 000 00 00 | Şube Tuzla · TZL | HESAP HAREKETLERİ | Müşteri Ayşe Yılmaz | Yazdırma | 15.12.2026 18:30 | Son 4 hareket | Ödeme iptali: Yanlış masaya yazıldı | -45,00 | 15.12.2026 06:30 · Düzeltme | #57 adisyon (yazarkasa) | +45,00 | 14.12.2026 18:30 · Borç | Tahsilat | -100,00 | 13.12.2026 18:30 | #41 adisyon | +250,00 | 12.12.2026 18:30 · Borç | BAKİYE | 150,00 TL | BİLGİ FİŞİDİR · MALİ DEĞERİ YOKTUR | ",
    );
    expect(f['kafe-hareketler']).toContain('<div class="rc-caption">Son 4 hareket</div>');
    expect(f['kafe-hareketler']).toContain('<div class="rc-total"><span>BAKİYE</span><span class="rc-r">150,00 TL</span></div>');
    // Satışın ödeme iptali (aynı ödemenin borcu) "iptal edildi" sayılmaz: yalnız tahsilatın iptali işaretlenir
    expect(f['kafe-hareketler']).not.toContain('İptal edildi');
    expect(metni(f['kafe-hareketler-tek']!)).toContain('| Son 1 hareket | #41 adisyon | +250,00 | 12.12.2026 18:30 · Borç | BAKİYE | 250,00 TL |');
  });

  it('iptal edilen tahsilat "İptal edildi" diye işaretli, ters kaydı (düzeltme) kendi satırında; Türkçe mağaza ve Kenya', async () => {
    const f = await fisler('tr');
    expect(metni(f['magaza-tr-hareketler-iptalli']!)).toContain(
      '| Son 4 hareket | Tahsilat iptali: Yanlış müşteri | +500,00 | 15.12.2026 13:42 · Düzeltme | Tahsilat | -500,00 | 15.12.2026 11:18 · İptal edildi | Tahsilat | -200,00 | 14.12.2026 18:30 | #41 adisyon | +1.200,00 | 13.12.2026 18:30 · Borç | BAKİYE | 1.000,00 TL |',
    );
    expect(metni(f['ke-hareketler-iptalli']!)).toBe(
      ' | Casa Linen & Home | Bedding · Kitchen · Fragrance | Limuru Road, Gigiri, Nairobi | Tel +254 700 000 000 | Branch: Village Market · VMK | ACCOUNT STATEMENT | Customer: Amina Otieno | Printed | 15/12/2026, 18:30 | Last 4 entries | Account payment cancelled: Wrong customer | +500 | 15/12/2026, 13:42 · Adjustment | Payment | -500 | 15/12/2026, 11:18 · Cancelled | Payment | -200 | 14/12/2026, 18:30 | Sale #41 | +1,200 | 13/12/2026, 18:30 · Charged to account | BALANCE | KES 1,000 | THIS IS NOT A TAX INVOICE | ',
    );
    expect(metni(f['ke-hareketler-tek']!)).toContain('| Last 1 entry | Sale #41 | +1,200 |');
  });

  it('İngilizce fişlerde Türkçe harf, ₺ ve TL yok; Türkçe fişlerde para Türk lirası', async () => {
    const f = await fisler('en');
    for (const [ad, html] of Object.entries(f)) {
      if (ad.startsWith('ke-')) {
        expect([ad, metni(html).match(/[çğıöşüÇĞİÖŞÜ₺]|\bTL\b|TAHS|HESAP|BAKİYE|Kalan|Müşteri/)]).toEqual([ad, null]);
        expect(html, ad).toContain('KES\u00a0');
      } else {
        expect(html, ad).toMatch(/\d TL</);
        expect(html, ad).not.toContain('KES');
      }
    }
  });
});

describe('sözlük', () => {
  it('yeni metinlerin İngilizcesi var ve Türkçe harf taşımaz; yer tutucular aynı; fiş adları sözlükten', () => {
    const anahtarlar = (Object.keys(tr) as DilAnahtari[]).filter((k) => /^fis\.(tahsilat|hesap)\./.test(k) || /^musteriler\.(tahsilat\.(sonuc|fisYazdir)|hareketler\.)/.test(k));
    expect(anahtarlar.sort()).toEqual(
      [
        'fis.hesap.bakiye',
        'fis.hesap.baslik',
        'fis.hesap.son',
        'fis.hesap.sonTek',
        'fis.tahsilat.alan',
        'fis.tahsilat.baslik',
        'fis.tahsilat.kalan',
        'musteriler.hareketler.yazdir',
        'musteriler.hareketler.yazdirAdi',
        'musteriler.tahsilat.fisYazdir',
        'musteriler.tahsilat.sonuc',
      ].sort(),
    );
    for (const k of anahtarlar) {
      expect(en[k], k).toBeTruthy();
      expect(en[k]!.replace(/\{\w+\}/g, ''), k).not.toMatch(/[çğıöşüÇĞİÖŞÜ]/);
      expect([...(en[k]!.match(/\{\w+\}/g) ?? [])].sort(), k).toEqual([...(tr[k].match(/\{\w+\}/g) ?? [])].sort());
    }
    // Erişilebilir ad görünen yazıyı içerir (ekran okuyucuda sesle komut)
    for (const d of [tr, en]) expect(d['musteriler.hareketler.yazdirAdi']!.toLowerCase()).toContain(d['musteriler.hareketler.yazdir']!.toLowerCase());
  });
});

describe('sunucunun kaydından fiş (Türkiye kafesi)', () => {
  let h: Harness;
  let musteriId: string;
  let nakit: string;
  let kart: string;
  let borc: number;

  beforeAll(async () => {
    h = await startApp();
    await h.ok('kasa', 'POST', '/cash/day/open', { openingCash: 0 });
    const hesap = h.boot.paymentMethods.find((m) => m.kind === 'cari')!;
    nakit = h.boot.paymentMethods.find((m) => m.kind === 'nakit')!.id;
    kart = h.boot.paymentMethods.find((m) => m.kind === 'kart')!.id;
    musteriId = (await h.ok<{ id: string }>('mudur', 'POST', '/customers', { name: 'Ayşe Yılmaz', phone: '0530 000 11 22' })).id;
    const latte = h.boot.products.find((p) => p.name === 'Latte')!;
    const o = await h.ok<OrderDTO>('kasa', 'POST', '/orders', { type: 'tezgah' });
    const dolu = await h.ok<OrderDTO>('kasa', 'POST', `/orders/${o.id}/items`, { items: [{ productId: latte.id, size: 'M', qty: 2 }] });
    await h.ok('kasa', 'POST', `/orders/${o.id}/payments`, { methodId: hesap.id, amount: dolu.total, customerId: musteriId });
    borc = dolu.total;
  }, 60_000);
  afterAll(() => h?.cleanup());

  const kart_ = () => h.ok<Detay>('kasa', 'GET', `/customers/${musteriId}`);

  it('`/cash/collect` yanıtı aynı (`{"ok":true}`); fiş yenilenen kartın satırından ve bakiyesinden, tahsil eden ekstreyi yazan kullanıcı', async () => {
    const { sonTahsilatSatiri, sonTahsilatFisi } = await sayfa();
    const once = await kart_();
    expect(once.customer.balance).toBe(borc);
    const onceki = new Set(once.ledger.map((l) => l.id));
    // Henüz tahsilat yok: fiş düğmesi çıkmaz
    expect(sonTahsilatSatiri(once.ledger, new Set(), { methodId: nakit, amount: 1_000 })).toBeNull();
    const r = await h.call('kasa', 'POST', '/cash/collect', { customerId: musteriId, methodId: nakit, amount: 1_000, requestId: 'tahsilat-fisi-1' });
    expect(r.status).toBe(200);
    expect(JSON.stringify(r.json)).toBe('{"ok":true}');

    const sonra = await kart_();
    const s = sonTahsilatSatiri(sonra.ledger, onceki, { methodId: nakit, amount: 1_000 })!;
    expect(s).toMatchObject({ kind: 'tahsilat', amount: -1_000, methodId: nakit });
    const boot = await h.ok<BootstrapDTO>('kasa', 'GET', '/bootstrap');
    const kasiyer = boot.users.find((u) => u.id === s.userId)!;
    expect(kasiyer.role).toBe('kasiyer');
    const fis = sonTahsilatFisi(sonra, s, boot, { kod: null, ben: 'Başka Biri' });
    expect(fis).toEqual({ musteriId, musteri: 'Ayşe Yılmaz', hareketId: s.id, paymentId: s.paymentId, tutar: 1_000, odeme: 'Nakit', kod: null, an: s.createdAt, kalan: sonra.customer.balance, alan: kasiyer.name });
    expect(fis.kalan).toBe(borc - 1_000);
    // Tahsil eden açılış verisinde yoksa ekrandaki kişi
    expect(sonTahsilatFisi(sonra, { ...s, userId: 'yok' }, boot, { kod: null, ben: 'Başka Biri' }).alan).toBe('Başka Biri');

    const p = await print();
    const html = renderToStaticMarkup(createElement(p.TahsilatFisi, { boot, ...fis }));
    expect(metni(html)).toContain(`| TAHSİLAT FİŞİ | Tarih |`);
    expect(metni(html)).toContain(`| Müşteri Ayşe Yılmaz | Tahsil eden ${kasiyer.name} | ALINAN | ${tlFis(1_000)} | Nakit | ${tlPlain(1_000)} | Kalan bakiye | ${tlFis(borc - 1_000)} | BİLGİ FİŞİDİR · MALİ DEĞERİ YOKTUR |`);

    // Hesap hareketleri: kartın satırları ve bakiyesi olduğu gibi
    const dokum = metni(renderToStaticMarkup(createElement(p.HesapHareketleriFisi, { boot, musteri: sonra.customer.name, hareketler: sonra.ledger, bakiye: sonra.customer.balance })));
    expect(dokum).toMatch(new RegExp(`\\| Son 2 hareket \\| Tahsilat \\| -${tlPlain(1_000).replace('.', '\\.')} \\| [\\d.]+ [\\d:]+ \\| #\\d+ adisyon \\| \\+${tlPlain(borc).replace('.', '\\.')} \\| [\\d.]+ [\\d:]+ · Borç \\| BAKİYE \\| ${tlFis(borc - 1_000).replace('.', '\\.')} \\|`));
  });

  it('aynı tür ve tutarla ikinci tahsilat: fiş yeni satırdan (öncekinden değil); yinelenen istek yeni satır yazmaz, fiş düğmesi çıkmaz', async () => {
    const { sonTahsilatSatiri } = await sayfa();
    const once = await kart_();
    const onceki = new Set(once.ledger.map((l) => l.id));
    // Aynı istek kimliği (yanıtı kaybolan deneme): sunucu ikinci kez yazmaz
    expect((await h.call('kasa', 'POST', '/cash/collect', { customerId: musteriId, methodId: nakit, amount: 1_000, requestId: 'tahsilat-fisi-1' })).json).toEqual({ ok: true });
    const yine = await kart_();
    expect(yine.ledger.length).toBe(once.ledger.length);
    expect(sonTahsilatSatiri(yine.ledger, onceki, { methodId: nakit, amount: 1_000 })).toBeNull();

    await h.ok('kasa', 'POST', '/cash/collect', { customerId: musteriId, methodId: nakit, amount: 1_000, requestId: 'tahsilat-fisi-2' });
    const sonra = await kart_();
    const s = sonTahsilatSatiri(sonra.ledger, onceki, { methodId: nakit, amount: 1_000 })!;
    expect(onceki.has(s.id)).toBe(false);
    expect(sonra.ledger.filter((l) => l.kind === 'tahsilat' && l.amount === -1_000)).toHaveLength(2);
    // Başka tür ya da tutar eşleşmez
    expect(sonTahsilatSatiri(sonra.ledger, onceki, { methodId: kart, amount: 1_000 })).toBeNull();
    expect(sonTahsilatSatiri(sonra.ledger, onceki, { methodId: nakit, amount: 999 })).toBeNull();
  });
});

describe('ekran', () => {
  const dil = async (d: Dil) => {
    const { useDil } = (await import(/* @vite-ignore */ join(kok, 'src/lib/dil.ts'))) as { useDil: { setState: (s: { dil: string }) => void } };
    etkinDiliKur(d);
    useDil.setState({ dil: d });
  };
  afterEach(async () => {
    await dil('tr');
  });
  const yazi = (html: string) => html.replace(/<[^>]+>/g, '\n').split('\n').map((s) => s.trim()).filter(Boolean);
  const son = { musteriId: 'C1', musteri: 'Ayşe Yılmaz', hareketId: 'L1', paymentId: 'P1', tutar: 10_000, odeme: 'Nakit', kod: null, an: AN, kalan: 15_000, alan: 'Zeynep' };

  it('tahsilattan sonra: alınan tutar, tür ve kalan bakiye; "Fiş yazdır" dokunmatikte 44 px', async () => {
    const { TahsilatSonucu } = await sayfa();
    const html = renderToStaticMarkup(createElement(TahsilatSonucu, { son, onYazdir: () => undefined }));
    expect(yazi(html)).toEqual(['Tahsilat alındı', '₺100,00 · Nakit · kalan bakiye ₺150,00', 'Fiş yazdır']);
    expect(html).toContain('role="status"');
    expect(html).toContain('pointer-coarse:h-11');
  });

  it('İngilizce, şilinli şube: sözlükten, şubenin parasıyla; ₺ ve Türkçe harf yok', async () => {
    const { TahsilatSonucu } = await sayfa();
    await dil('en');
    paraAyarla({ paraBirimi: 'KES', yerel: 'en-KE', kesir: 0 });
    const html = renderToStaticMarkup(createElement(TahsilatSonucu, { son: { ...son, tutar: 20_000, odeme: 'M-Pesa', kalan: 100_000 }, onYazdir: () => undefined }));
    expect(yazi(html)).toEqual([en['musteriler.tahsilat.alindi'], `${tl(20_000)} · M-Pesa · balance remaining ${tl(100_000)}`, en['musteriler.tahsilat.fisYazdir']]);
    expect(tl(20_000)).toMatch(/^KES\s?200$/);
    expect(yazi(html).join(' ')).not.toMatch(/[çğıöşüÇĞİÖŞÜ₺]/);
  });

  it('sayfa: fiş kendiliğinden basılmaz (yalnız iki düğmeden); tahsilat isteği ve onayları aynı; yeni uç yok', () => {
    const src = readFileSync(join(kok, 'src/pages/CustomersPage.tsx'), 'utf8');
    // Yazdırma yalnız iki işlevde, onlar da yalnız düğmelerden çağrılır
    expect(src.match(/printNow\(/g)).toHaveLength(2);
    expect(src.match(/tahsilatFisiYazdir\(/g)).toHaveLength(1);
    expect(src).toContain('onYazdir={() => tahsilatFisiYazdir(sonFis)}');
    expect(src.match(/hareketleriYazdir\(/g)).toHaveLength(1);
    expect(src).toContain('onClick={() => hareketleriYazdir(detail.data!)}');
    const tahsil = src.slice(src.indexOf('const doCollect = async'), src.indexOf('const sonTahsilatiAl = async'));
    expect(tahsil).not.toMatch(/printNow|Yazdir/);
    expect(tahsil).toContain(
      "post('/cash/collect', { customerId: selected, methodId: collect.methodId, amount, ...islemKoduGovdesi(ref, refOverride.current), requestId, approverPin: pin })",
    );
    expect(tahsil).toContain('const ask = collectConfirmFor({');
    // İstemci kalan bakiyeyi hesaplamaz: kartın bakiyesi
    expect(src).toContain('kalan: detay.customer.balance,');
    // Yalnız var olan uçlar okunur
    expect([...src.matchAll(/(?:get|post|patch)(?:<[^>]+>)?\(\s*[`'](\/[^`'$?]*)/g)].map((m) => m[1]).sort()).toEqual(['/cash/collect', '/cash/collections/', '/customers', '/customers', '/customers/', '/customers/', '/customers/', '/customers/'].sort());
  });

  it('İngilizce Kenya kasası: ekrandaki ve fişteki "kalan bakiye" aynı sözcük; Türkçe fişin metni değişmeden sözlükte', () => {
    expect(cevir('tr', 'fis.alt')).toBe('BİLGİ FİŞİDİR · MALİ DEĞERİ YOKTUR');
    expect(cevir('en', 'fis.alt')).toBe('THIS IS NOT A TAX INVOICE');
    expect(en['musteriler.tahsilat.sonuc']).toContain(en['fis.tahsilat.kalan']!.toLowerCase());
    expect(tr['musteriler.tahsilat.sonuc']).toContain(tr['fis.tahsilat.kalan'].toLowerCase());
  });
});
