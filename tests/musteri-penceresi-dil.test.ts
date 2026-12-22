import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createElement, type FC, type ReactNode } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cevir, type DilAnahtari, en, etkinDiliKur, tr } from '@shared/dil';
import { paraAyarla, tl } from '@shared/money';
import type { SubeProfili } from '@shared/profil';
import type { BootstrapDTO, OrderDTO } from '@shared/types';
import { useDil } from '../src/lib/dil';

/**
 * Müşteri penceresi ekranın dilinde ve fişte müşteri (KS15; KP-15b). Pencere (src/pages/order/CustomerModal.tsx) kafenin
 * adisyonunda ve mağazanın satış ekranında (İşlemler › Müşteri seç) aynıdır; metinleri sözlükten (`musteri.*`).
 *
 * - Türkçe sözlük değerleri eski metnin harfi harfine aynısı.
 * - Kafenin Türkçe çizimi KS15 öncesiyle aynı: sabit dosya (tests/fixtures/musteri-penceresi-tr.golden.json) KS15 öncesi
 *   ağaçta (patron-gece-tasma, 4ba2e942) bu dosyanın `kafe` bloğuyla üretildi; yeniden üretilmez. React'in sunucu çiziminde
 *   yan yana iki metin düğümü arasına koyduğu `<!-- -->` karşılaştırmada düşer (tarayıcının DOM'unda yoktur).
 * - Mağazada damga kartı yok, ileti "adisyon" demez; İngilizce mağazada Türkçe harf ve sözcük yok.
 * - Fiş: mağaza düzeninde (dili Türkçe olmayan mağaza) satışa bağlı müşteri ayardan bağımsız yazılır; Türkçe fişler
 *   (kafe ve Türkçe mağaza) bugünkü gibi ayara bakar (sabit dosyaları tests/para-sabit.test.ts ve tests/fis-dili.test.ts).
 *
 * Tarayıcıda e2e/perakende.mjs `musteriAkisi` (320 px telefon ve bilgisayar, İngilizce kasa) ve e2e/run.mjs `islem-musteri`.
 */
const root = join(__dirname, '..');
const GOLDEN = join(root, 'tests/fixtures/musteri-penceresi-tr.golden.json');
const URET = process.env.ASILPOS_GOLDEN === '1';
// Bileşen yol değişkeniyle yüklenir: testlerin tsconfig'i JSX ve DOM tiplerini derlemez
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const load = (p: string): Promise<any> => import(/* @vite-ignore */ join(root, p));

vi.mock('../src/components/ui/Modal', async () => {
  const { CloseButton } = (await import(/* @vite-ignore */ `${__dirname}/../src/components/ui/Button.tsx`)) as { CloseButton: FC<{ onClick: () => void }> };
  return {
    Modal: ({ open = true, title, subtitle, footer, children, hideClose, onClose }: { open?: boolean; title?: ReactNode; subtitle?: ReactNode; footer?: ReactNode; children?: ReactNode; hideClose?: boolean; onClose: () => void }) =>
      open ? createElement('div', { role: 'dialog' }, createElement('h2', null, title), subtitle ? createElement('p', null, subtitle) : null, hideClose ? null : createElement(CloseButton, { onClick: onClose }), children, footer) : null,
  };
});

const MAGAZA: SubeProfili = { v: 1, ulke: 'KE', isTuru: 'perakende', paraBirimi: 'KES', yerel: 'en-KE', kesir: 0, dil: 'en', vergi: { varsayilan: 'B', kodlar: [{ kod: 'B', oran: 16 }] }, ozellikler: ['barkod'] };
const TR_MAGAZA: SubeProfili = { v: 1, ulke: 'TR', isTuru: 'perakende', paraBirimi: 'TRY', yerel: 'tr-TR', kesir: 2, dil: 'tr', ozellikler: ['barkod', 'stok', 'iade'] };

const dilde = (dil: 'tr' | 'en') => {
  etkinDiliKur(dil);
  useDil.setState({ dil });
};
afterEach(() => {
  dilde('tr');
  paraAyarla(null);
});

interface Musteri {
  id: string;
  name: string;
  phone: string | null;
  balance: number;
  stamps: number;
  visits: number;
}
const LISTE: Musteri[] = [
  { id: 'C1', name: 'Ayşe Yılmaz', phone: '5321112233', balance: 12_350, stamps: 8, visits: 14 },
  { id: 'C2', name: 'Mehmet Öz', phone: null, balance: -5_000, stamps: 3, visits: 2 },
  { id: 'C3', name: 'Zeynep Kaya', phone: '+90 216 000 00 00', balance: 0, stamps: 0, visits: 0 },
];

interface Durum {
  /** Açılış verisinin profili (yoksa kafe) */
  profil?: SubeProfili;
  stamps: boolean;
  /** Adisyondaki müşteri (listeden) */
  musteri?: Musteri;
  /** Aramanın yanıtı; verilmezse yükleniyor */
  liste?: Musteri[];
}
/** Çizilen durumlar: damgalı ve damgasız kafe, borçlu ve alacaklı müşteri, boş liste ve yükleniyor */
const DURUMLAR: Record<string, Durum> = {
  damgali: { stamps: true, musteri: LISTE[0], liste: LISTE },
  damgasiz: { stamps: false, musteri: LISTE[1], liste: LISTE },
  musterisiz: { stamps: true, liste: LISTE },
  bos: { stamps: false, liste: [] },
  yukleniyor: { stamps: true },
};

/** Pencerenin sunucu çizimi; `<!-- -->` (iki metin düğümünün arası, yalnız sunucu çiziminde) düşer */
async function ciz({ profil, stamps, musteri, liste }: Durum): Promise<string> {
  const { CustomerModal } = await load('src/pages/order/CustomerModal.tsx');
  const qc = new QueryClient();
  qc.setQueryData(['bootstrap'], { ...(profil ? { profil } : {}), settings: { stampGoal: 8 }, integrations: { localStamps: stamps } });
  if (liste) qc.setQueryData(['customers', 'search', ''], liste);
  const order = { id: 'O1', customer: musteri ? { id: musteri.id, name: musteri.name, phone: musteri.phone, balance: musteri.balance, stamps: musteri.stamps, creditLimit: null } : null } as unknown as OrderDTO;
  const html = renderToStaticMarkup(createElement(QueryClientProvider, { client: qc }, createElement(CustomerModal, { order, open: true, onClose: () => undefined, act: async () => null })));
  return html.replaceAll('<!-- -->', '');
}
/** Görünen metin ve erişilebilir adlar */
const yazi = (html: string) => [...html.matchAll(/(?:aria-label|title|placeholder)="([^"]*)"/g)].map((m) => m[1]!).concat(html.replace(/<[^>]+>/g, '\n').split('\n')).map((s) => s.trim()).filter(Boolean);

describe('kafe: Türkçe çizim KS15 öncesiyle aynı', () => {
  it.runIf(URET)('sabit dosyayı üretir (yalnız KS15 öncesi ağaçta koşuldu)', async () => {
    const out: Record<string, string> = {};
    for (const [ad, d] of Object.entries(DURUMLAR)) out[ad] = await ciz(d);
    writeFileSync(GOLDEN, `${JSON.stringify(out, null, 2)}\n`);
  });

  it.skipIf(URET)('her durumun HTML\'i sabit dosyayla bayt bayt aynı', async () => {
    expect(existsSync(GOLDEN)).toBe(true);
    const sabit = JSON.parse(readFileSync(GOLDEN, 'utf8')) as Record<string, string>;
    expect(Object.keys(sabit).sort()).toEqual(Object.keys(DURUMLAR).sort());
    // Bilinen tek fark (0.87.0): listede kısalan müşteri adının tam hâli title'da; onun dışında bayt bayt aynı
    const AD_IPUCU = /(<span class="block truncate font-medium") title="([^"]*)">\2</g;
    for (const [ad, d] of Object.entries(DURUMLAR)) {
      const html = await ciz(d);
      expect(html.replace(AD_IPUCU, '$1>$2<'), ad).toBe(sabit[ad]);
      expect([...html.matchAll(AD_IPUCU)].map((m) => m[2]), ad).toEqual((d.liste ?? []).map((c) => c.name));
    }
    // Sabit dosya boş değil: damga, borç ve alacak, ziyaret, boş liste ve kaldır düğmesi içinde
    expect(sabit.damgali).toContain('Hediye içecek');
    expect(sabit.damgali).toContain('borç ₺123,50');
    expect(sabit.damgasiz).toContain('alacak ₺50,00');
    expect(sabit.musterisiz).toContain('14 ziyaret');
    expect(sabit.bos).toContain('Henüz müşteri yok');
  });
});

describe.skipIf(URET)('sözlük (KS15)', () => {
  it('Türkçesi eski metnin harfi harfine aynısı', () => {
    const eski: Partial<Record<DilAnahtari, string>> = {
      'musteri.baslik': 'Müşteri',
      'musteri.yeni': 'Yeni müşteri',
      'musteri.alt': 'Telefon ya da adla bulun; açık hesap ve sipariş geçmişi için',
      'musteri.altDamga': 'Telefon ya da adla bulun; damga kartı ve açık hesap için',
      'musteri.eklendi': 'Müşteri eklendi',
      'musteri.kaldirildi': 'Müşteri kaldırıldı',
      'musteri.kaydedildiAdisyona': 'Müşteri kaydedildi ve adisyona eklendi',
      'musteri.adGerekli': 'Ad soyad gerekli',
      'musteri.hediye': 'Hediye içecek',
      'musteri.kaldir': 'Müşteriyi kaldır',
      'musteri.ara': 'Müşteri ara',
      'musteri.araIpucu': 'Telefon ya da ad',
      'musteri.alinamadi': 'Müşteriler alınamadı',
      'musteri.bulunamadi': 'Müşteri bulunamadı',
      'musteri.bulunamadiMetin': 'Telefonun ya da adın bir bölümünü yazın ya da yeni müşteri ekleyin',
      'musteri.yok': 'Henüz müşteri yok',
      'musteri.yokMetin': 'Yeni müşteri ile ilk kaydı açın',
      'musteri.geri': 'Geri',
      'musteri.kaydetEkle': 'Kaydet ve ekle',
      'musteri.ad': 'Ad soyad',
      'musteri.telefon': 'Telefon',
      'musteri.telefonIpucu': 'sonraki ziyarette bununla bulunur',
      'musteri.telefonOrnek': 'Ör. 0532 123 45 67',
      'hata.bekleyen_satis': 'Bu satış bekliyor: ürün eklemek ya da ödeme almak için önce “Satışa devam et”e basın',
    };
    for (const [k, v] of Object.entries(eski)) expect(tr[k as DilAnahtari], k).toBe(v);
    // Yer tutuculu metinler eski kurulumla (CustomerModal ve server/services/customers.ts)
    const goal = 8;
    expect(cevir('tr', 'musteri.hediyeVerildi', { hedef: goal })).toBe(`${goal} damga kullanıldı; bir içeceği ikram edin`);
    expect(cevir('tr', 'musteri.damga', { sayi: 3, hedef: goal })).toBe(`${3}/${goal} damga`);
    expect(cevir('tr', 'musteri.ziyaret', { sayi: 14 })).toBe(`${14} ziyaret`);
    expect(cevir('tr', 'hata.duplicate_phone', { ad: 'Ayşe' })).toBe(`Bu telefon ${'Ayşe'} adına kayıtlı`);
    for (const b of [12_350, -5_000, 1, -100_000_000]) {
      const eskiMetin = b > 0 ? `Borç ${tl(b)}` : `Alacak ${tl(-b)}`;
      expect(cevir('tr', b > 0 ? 'musteri.borc' : 'musteri.alacak', { tutar: tl(Math.abs(b)) })).toBe(eskiMetin);
      expect(cevir('tr', b > 0 ? 'musteri.borcKucuk' : 'musteri.alacakKucuk', { tutar: tl(Math.abs(b)) })).toBe(eskiMetin.toLocaleLowerCase('tr'));
    }
  });

  it('her KS15 anahtarının İngilizcesi var, Türkçe harf yok; mağazanın anahtarlarında kafe sözü yok', () => {
    const k = Object.keys(tr) as DilAnahtari[];
    const blok = k.slice(k.indexOf('perakende.musteriSec'), k.indexOf('hata.bekleyen_satis.musteri') + 1);
    expect(blok).toHaveLength(37);
    // Yalnız kafede görünenler: damga kartı ve adisyonun iletisi
    const kafede = new Set<DilAnahtari>(['musteri.altDamga', 'musteri.kaydedildiAdisyona', 'musteri.hediyeVerildi', 'musteri.hediye', 'musteri.damga']);
    for (const a of blok) {
      expect(en[a], a).toBeTruthy();
      expect(en[a], a).not.toMatch(/[çğıöşüÇĞİÖŞÜ]/);
      if (!kafede.has(a)) {
        expect(en[a], a).not.toMatch(/café|cafe|table|waiter|bill|stamp|drink/i);
        expect(tr[a], a).not.toMatch(/adisyon|masa|garson|damga|içecek/i);
      }
    }
  });
});

describe.skipIf(URET)('mağazada', () => {
  /** İngilizce ekranda kalmaması gereken Türkçe: Türkçe harf ya da pencerenin Türkçe sözcükleri */
  const TURKCE = /[çğıöşüÇĞİÖŞÜ]|(?<![\p{L}\d])(?:müşteri\p{L}*|telefon|ad|soyad|ziyaret|borç|alacak|damga|hediye|kaydet|ekle|geri|ara|henüz|yok)(?![\p{L}\d])/iu;
  const ingilizceMusteriler: Musteri[] = [
    { id: 'K1', name: 'Amina Otieno', phone: '0712345678', balance: 150_000, stamps: 9, visits: 3 },
    { id: 'K2', name: 'Brian Kamau', phone: null, balance: -20_000, stamps: 0, visits: 1 },
  ];

  it('İngilizce mağaza: Türkçe yok, damga kartı yok (yerel damga açık olsa da), bakiye şubenin parasıyla', async () => {
    paraAyarla(MAGAZA);
    dilde('en');
    for (const [ad, d] of Object.entries({
      musterili: { profil: MAGAZA, stamps: true, musteri: ingilizceMusteriler[0], liste: ingilizceMusteriler },
      bos: { profil: MAGAZA, stamps: true, liste: [] },
    } satisfies Record<string, Durum>)) {
      const html = await ciz(d);
      const turkce = yazi(html).filter((x) => !['Amina Otieno', 'Brian Kamau'].includes(x) && TURKCE.test(x));
      expect(turkce, ad).toEqual([]);
      expect(html, ad).not.toMatch(/stamp|drink|bill/i);
      expect(html, ad).toContain('<h2>Customer</h2><p>Find by phone or name; for account payments and purchase history</p>');
      expect(html, ad).toContain('New customer');
    }
    const html = await ciz({ profil: MAGAZA, stamps: true, musteri: ingilizceMusteriler[0], liste: ingilizceMusteriler });
    expect(html).toContain('aria-label="Remove customer"');
    expect(html).toContain('placeholder="Phone or name"');
    expect(html).toContain(`0712345678 · owes ${tl(150_000)}`);
    expect(html).toContain('Visits: 3');
    expect(html).toContain(`In credit ${tl(20_000)}`);
    expect(tl(150_000)).toMatch(/^KES\s1,500$/);
  });

  it('Türkçe mağaza: metin kafeninki, damga kartı yok', async () => {
    const html = await ciz({ profil: TR_MAGAZA, stamps: true, musteri: LISTE[0], liste: LISTE });
    expect(html).toContain('<h2>Müşteri</h2><p>Telefon ya da adla bulun; açık hesap ve sipariş geçmişi için</p>');
    expect(html).not.toMatch(/damga|Hediye içecek/);
    expect(html).toContain('borç ₺123,50');
  });
});

describe.skipIf(URET)('fişte müşteri', () => {
  const PRINT = '../src/lib/print';
  const girdi = JSON.parse(readFileSync(join(root, 'tests/fixtures/fis-girdileri.json'), 'utf8')) as { boot: Pick<BootstrapDTO, 'settings' | 'branch'>; b: OrderDTO };
  async function fis(profil: SubeProfili | undefined, ayar: boolean, musteri: string | null) {
    const p = (await import(/* @vite-ignore */ PRINT)) as { BillReceipt: FC<Record<string, unknown>> };
    paraAyarla(profil ?? null);
    const boot = { ...girdi.boot, ...(profil ? { profil } : {}), settings: { ...girdi.boot.settings, receiptCustomerName: ayar } } as BootstrapDTO;
    const order = { ...girdi.b, customer: musteri ? { id: 'C1', name: musteri, phone: null, balance: 0, stamps: 0, creditLimit: null } : null } as OrderDTO;
    return [false, true].map((copy) => renderToStaticMarkup(createElement(p.BillReceipt, { order, boot, sizeLabel: (s: string) => s, copy })));
  }

  it('dili Türkçe olmayan mağaza: satışa bağlı müşteri ayar kapalıyken de fişte, şubenin dilinde', async () => {
    for (const h of await fis(MAGAZA, false, 'Amina Otieno')) expect(h).toContain('<div class="rc-row"><span class="rc-l">Customer: Amina Otieno</span></div>');
    for (const h of await fis(MAGAZA, true, 'Amina Otieno')) expect(h.match(/Customer: /g)).toHaveLength(1);
    for (const h of await fis(MAGAZA, false, null)) expect(h).not.toContain('Customer');
  });

  it('Türkçe fiş (kafe ve Türkçe mağaza) bugünkü gibi: ayar kapalıyken müşteri yazılmaz, açıkken "Müşteri {ad}"', async () => {
    for (const profil of [undefined, TR_MAGAZA]) {
      const [kapali, acik] = [await fis(profil, false, 'Ayşe Yılmaz'), await fis(profil, true, 'Ayşe Yılmaz')];
      for (const h of kapali) expect(h, profil?.isTuru ?? 'kafe').not.toContain('Ayşe Yılmaz');
      for (const h of acik) expect(h, profil?.isTuru ?? 'kafe').toContain('<span class="rc-l">Müşteri Ayşe Yılmaz</span>');
      // Müşteri satırı dışında fiş aynı
      for (const [n, h] of kapali.entries()) expect(acik[n]!.replace('<div class="rc-row"><span class="rc-l">Müşteri Ayşe Yılmaz</span></div>', '')).toBe(h);
    }
  });
});
