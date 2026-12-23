import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createElement, type FC } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it } from 'vitest';
import { cevir, type DilAnahtari, en, etkinDiliKur, tr } from '@shared/dil';
import { paraAyarla } from '@shared/money';
import type { SubeProfili } from '@shared/profil';
import { UNSPECIFIED_RECIPIENT } from '@shared/teslim';
import type { ZSummary } from '@shared/types';
import { pushToast } from '../src/lib/lafmaliyet';

/**
 * Gün sonu özeti ve Z ekranı İngilizce (KS13): Z raporu ve ara rapor (X) gövdesi, gün sonunun sonuç özeti ve "Kasayı
 * say" adımının hareket bölümü sözlükten; gün adı dile göre. Türkçe çıktı eski metnin harfi harfine aynısı (eski ağaçla
 * bayt karşılaştırması PR'da). Mağazada kafe satırları yok: "Yazarkasadan geçmeyen" yazarkasası olmayan şubede (kapı
 * `yazarkasa`), iptaldeki "hazırlandıktan sonra" dili Türkçe olmayan, bar ve mutfak ekranı kapalı şubede (Z fişiyle aynı
 * kapı). Teslimin alıcısı "Banka" kayıtta Türkçe, ekranda dilin karşılığı
 */
const root = join(__dirname, '..');
const read = (p: string) => readFileSync(join(root, p), 'utf8');
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const load = (p: string): Promise<any> => import(/* @vite-ignore */ join(root, p));
const { useDil } = (await load('src/lib/dil.ts')) as { useDil: { setState: (s: { dil: string }) => void } };

const DOSYALAR = ['src/pages/cash/ZView.tsx', 'src/pages/cash/DayCloseSummary.tsx'];
const yorumsuz = (metin: string) => metin.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:'"`\\])\/\/.*$/gm, '$1');
/** İngilizce metinde kalmaması gereken Türkçe: Türkçe harf ya da ekranın Türkçe sözcükleri */
const TURKCE = /[çğıöşüÇĞİÖŞÜâ]|(?<![\p{L}\d])(?:kasa|gün|ciro|tutar|kime|banka|nakit|kart|teslim|harcama|iptal|ikram|zayi|toplam|satış|adisyon|matrah|sayım|sayılan|devreden|tuttu|fark|kopyala|yazdır|gönder|indir|açılış|kapanış|yazarkasa|hazırlandıktan|ort)(?![\p{L}\d])/iu;

/** Eski ekranın düz metinleri: sözlüğün Türkçesi bunların harfi harfine aynısı */
const ESKI: [DilAnahtari, string][] = [
  ['kasa.z.kopyalandi', 'Kopyalandı'],
  ['kasa.z.whatsapp', 'WhatsApp için kopyala'],
  ['kasa.z.yazdir', 'Yazdır'],
  ['kasa.z.metinAlinamadi', 'Gün sonu metni alınamadı; biraz sonra yeniden deneyin'],
  ['kasa.z.panoyaKopyalanamadi', 'Panoya kopyalanamadı; değerleri tablodan okuyun'],
  ['kasa.z.netCiro', 'Net ciro'],
  ['kasa.z.adisyon', 'Adisyon'],
  ['kasa.z.ortalama', 'ort. {tutar}'],
  ['kasa.z.beklenenNakit', 'Beklenen nakit'],
  ['kasa.z.kasaFarki', 'Kasa farkı'],
  ['kasa.z.sayilmadi', 'Sayılmadı'],
  ['kasa.z.fazla', 'Kasada fazla'],
  ['kasa.z.eksik', 'Kasada eksik'],
  ['kasa.z.tuttu', 'Kasa tuttu'],
  ['kasa.z.acilisNotu', 'Beklenen nakde dahil'],
  ['kasa.z.odemeTurleri', 'Ödeme türleri'],
  ['kasa.z.odemeYokGun', 'Bu gün ödeme alınmadı'],
  ['kasa.z.odemeYok', 'Henüz ödeme alınmadı'],
  ['kasa.z.toplam', 'Toplam'],
  ['kasa.z.bahsis', 'Bahşiş (ciro dışı)'],
  ['kasa.z.yazarkasaDisi', 'Yazarkasadan geçmeyen'],
  ['kasa.z.kart', 'Kart'],
  ['kasa.z.nakit', 'Nakit'],
  ['kasa.z.yazarkasaDisiNot', 'Cihaza gitmeden AsilPOS’a yazılan ödemeler, bahşiş hariç; mali fişi yazarkasada ayrıca kesilir'],
  ['kasa.z.dokum', 'Satış ve kasa dökümü'],
  ['kasa.z.satis', 'Satış'],
  ['kasa.z.brut', 'Brüt satış'],
  ['kasa.z.indirim', 'İndirim'],
  ['kasa.z.ikram', 'İkram (ciro dışı)'],
  ['kasa.z.odenmez', 'Ödenmez (ciro dışı)'],
  ['kasa.z.adina', '{ad} adına · {adet} adet'],
  ['kasa.z.zayi', 'Zayi (ciro dışı)'],
  ['kasa.z.iptal', 'İptal'],
  ['kasa.z.iptalHazir', 'İptal · {sayi} kalem hazırlandıktan sonra'],
  ['kasa.z.online', 'Online (sitede ödendi, {sayi})'],
  ['kasa.z.kasa', 'Kasa'],
  ['kasa.z.kasaGirisi', 'Kasa girişi'],
  ['kasa.z.harcama', 'Harcama'],
  ['kasa.z.teslim', 'Teslim'],
  ['kasa.z.teslimSayisi', '{sayi} teslim'],
  ['kasa.z.belirtilmemis', 'Belirtilmemiş'],
  ['kasa.z.sirketKarti', 'Şirket kartıyla harcama (kasadan çıkmaz)'],
  ['kasa.z.cari', 'Açık hesap tahsilatı (tüm ödeme türleri)'],
  ['kasa.z.kdv', 'KDV'],
  ['kasa.z.matrah', 'matrah {tutar}'],
  ['kasa.z.panelRaporu', 'Asil yönetim paneli raporu'],
  ['kasa.z.kopyala', 'Kopyala'],
  ['kasa.z.jsonIndir', 'JSON indir'],
  ['kasa.z.gonder', 'Gönder'],
  ['kasa.z.panelNotu', 'Alanlar Asil yönetim panelindeki Kasa raporu formuyla aynı sırada. “Kopyala” ile alıp forma yapıştırabilirsiniz;'],
  ['kasa.z.panelNotu.egitim', 'bu gün kurulum modunda kapandı (eğitim günü), Asil yönetim paneline kendiliğinden gitmez'],
  ['kasa.z.panelNotu.isaretOncesi', 'bu gün eğitim işareti tutulmadan önce kapandı, Asil yönetim paneline kendiliğinden gitmez'],
  ['kasa.z.panelNotu.gider', 'bağlantı kurulunca kendiliğinden gider'],
  ['kasa.z.enCokSatanlar', 'En çok satanlar'],
  ['kasa.z.alan.z_no', 'Z no'],
  ['kasa.z.alan.receipts', 'Fiş sayısı'],
  ['kasa.z.alan.z_total', 'Z toplam'],
  ['kasa.z.alan.cash', 'Nakit'],
  ['kasa.z.alan.card', 'Kredi kartı'],
  ['kasa.z.alan.meal_card', 'Yemek kartı'],
  ['kasa.z.alan.online', 'Online'],
  ['kasa.z.alan.other', 'Diğer'],
  ['kasa.z.alan.off_revenue', 'Ödenmez / ikram / zayi'],
  ['kasa.z.alan.discounts', 'İndirimler'],
  ['kasa.z.alan.opening_cash', 'Açılış kasası'],
  ['kasa.z.alan.cash_out', 'Kasadan çıkan'],
  ['kasa.z.alan.counted_cash', 'Sayılan nakit'],
  ['kasa.z.alan.handed_over', 'Teslim edilen'],
  ['kasa.z.alan.cash_diff', 'Kasa farkı'],
  ['kasa.z.gonderildi', 'Gün Asil yönetim paneline gönderildi'],
  ['kasa.z.gonderildiDeneme', 'Gün Asil yönetim paneline gönderildi; deneme olarak saklandı ({gecis})'],
  ['kasa.z.gecisGunu', 'geçiş günü {tarih}'],
  ['kasa.z.gecisYok', 'geçiş günü seçilmedi'],
  ['kasa.z.dagilim', 'Ödeme dağılımı: {liste}'],
  ['kasa.z.dagilimPay', '{ad} yüzde {pay}'],
  ['kasa.z.dagilimBaslik', '{ad} %{pay}'],
  ['kasa.z.diger', 'Diğer'],
  ['kasa.z.grup.nakit', 'Nakit'],
  ['kasa.z.grup.kart', 'Kart'],
  ['kasa.z.grup.yemek', 'Yemek kartı'],
  ['kasa.z.grup.diger', 'Diğer'],
  ['kasa.ozet.hareketAlt', 'Kasadan çıkıp girilmemiş harcama ya da teslim varsa sayımdan önce ekleyin'],
  ['kasa.ozet.hareketAltSalt', 'Gün içinde girilen harcama, teslim ve girişler'],
  ['kasa.ozet.hareketYok', 'Bugün kasa hareketi girilmedi'],
  ['kasa.ozet.baslik', 'Gün sonu özeti'],
  ['kasa.ozet.kaydedildi', 'Ayrıntılı gün sonu kaydedildi'],
  ['kasa.ozet.zMetni', 'Satışlar, ödeme türleri, KDV, kasa hareketleri ve sayım'],
  ['kasa.ozet.zRaporunda', 'Z raporunda'],
  ['kasa.ozet.panele', 'Asil yönetim paneline gönderiliyor.'],
  ['kasa.ozet.sayimYok', 'Sayım girilmedi; kasa föyünü yönetici girer.'],
  ['kasa.ozet.sayimKor', 'Sayımınız kaydedildi; fark yöneticinin ekranında.'],
  ['kasa.ozet.tuttu', 'Tuttu'],
  ['kasa.ozet.sayilan', 'Sayılan'],
  ['kasa.ozet.teslimNakit', 'Teslim edilen nakit'],
  ['kasa.ozet.devreden', 'Devreden'],
  ['kasa.ozet.yarinAcilis', 'yarın açılış'],
  ['kasa.ozet.teslimEdilen', 'Teslim edilen'],
];

const KES = { paraBirimi: 'KES', yerel: 'en-KE', kesir: 0 } as const;
const KE_MAGAZA = { v: 1, ulke: 'KE', isTuru: 'perakende', sektor: 'ev_yasam', ...KES, dil: 'en', vergi: { varsayilan: 'B', kodlar: [{ kod: 'B', oran: 16 }] }, ozellikler: ['barkod'] } as unknown as SubeProfili;
const TR_MAGAZA = { v: 1, ulke: 'TR', isTuru: 'perakende', sektor: 'ev_yasam', paraBirimi: 'TRY', yerel: 'tr-TR', kesir: 2, dil: 'tr', ozellikler: [] } as unknown as SubeProfili;
const T0 = Date.parse('2026-12-16T09:00:00+03:00');
const gun = (o: Record<string, unknown> = {}) => ({ id: 'd1', date: '2026-12-16', zNo: 42, openedAt: T0, openedByName: 'Ali', openingCash: 50000, closedAt: Date.parse('2026-12-16T23:40:00+03:00'), trainingDay: false, ...o });
const ozet = (o: Record<string, unknown> = {}) => ({
  orders: 30, receipts: 28, guests: 41, gross: 1250000, discounts: 15000, complimentary: 9000, odenmez: 4000, zayi: 1500,
  odenmezPeople: [{ kind: 'user', id: 'u1', name: 'Wanjiru', qty: 2, amount: 2500 }],
  voided: 7000, voidAfterSendCount: 3, service: 0, netSales: 1226000,
  payments: [
    { methodId: 'm1', name: 'Cash', zField: 'cash', channel: null, count: 12, amount: 500000, tips: 0 },
    { methodId: 'm2', name: 'M-Pesa', zField: 'other', channel: null, count: 14, amount: 726000, tips: 2000 },
  ],
  byZField: { cash: 500000, card: 0, meal_card: 0, online: 0, other: 726000 },
  offDevice: { card: 12000, cash: 3000 },
  kdv: [{ rate: 16, code: 'B', gross: 1226000, base: 1056897, kdv: 169103 }],
  tips: 2000, cariSales: 0, cariCollections: 25000, cashIn: 10000, cashOut: 18000, handedOver: 300000,
  handedOverBy: [{ userId: null, name: 'Banka', count: 2, amount: 200000 }, { userId: 'u9', name: 'Otieno', count: 1, amount: 100000 }],
  companyCard: 4500, openingCash: 50000, expectedCash: 242000, countedCash: 241000, cashDiff: -1000,
  onlineOrders: 3, onlineTotal: 45000,
  topProducts: [{ name: 'Cotton Pillow', qty: 40, amount: 400000 }],
  byUser: [], openOrdersAtClose: 0, ...o,
});
const LAF = { z_no: 42, receipts: 28, z_total: 12260, cash: 5000, card: 0, meal_card: 0, online: 0, other: 7260, off_revenue: 90, discounts: 150, opening_cash: 500, cash_out: 180, counted_cash: 2410, handed_over: 3000, cash_diff: -10 };
/** Veri (kişi, ürün ve ödeme türü adları) denetimin dışında */
const VERI = ['Wanjiru', 'Otieno', 'Cotton Pillow', 'M-Pesa', 'Cash'];

function ciz(node: ReturnType<typeof createElement>, profil: SubeProfili | null): string {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: Infinity, enabled: false } } });
  qc.setQueryData(['bootstrap'], { profil, integrations: { lafmaliyetPush: true, okc: {} }, paymentMethods: [], users: [] });
  const html = renderToStaticMarkup(createElement(QueryClientProvider, { client: qc }, node));
  qc.clear();
  return html;
}
/** Görünen metin, erişilebilir ad ve başlık; veri silinmiş */
const metin = (html: string) =>
  VERI.reduce((s, v) => s.split(v).join(' '), [...html.matchAll(/(?:aria-label|title)="([^"]*)"/g)].map((m) => m[1]).join(' | ') + ' | ' + html.replace(/<[^>]+>/g, ' | '));

afterEach(() => {
  useDil.setState({ dil: 'tr' });
  etkinDiliKur('tr');
  paraAyarla(null);
});

describe('sözlük', () => {
  it('Türkçe değerler eski metnin aynısı', () => {
    for (const [k, v] of ESKI) expect(tr[k], k).toBe(v);
    // Eskiden şablonla kurulan metinler
    const t = (k: DilAnahtari, d?: Record<string, string | number>) => cevir('tr', k, d);
    expect(t('kasa.z.ortalama', { tutar: '₺43,79' })).toBe(`ort. ${'₺43,79'}`);
    expect(t('kasa.z.adina', { ad: 'Garson', adet: 3 })).toBe('Garson adına · 3 adet');
    expect(t('kasa.z.iptalHazir', { sayi: 2 })).toBe(`İptal · ${2} kalem hazırlandıktan sonra`);
    expect(t('kasa.z.online', { sayi: 4 })).toBe(`Online (sitede ödendi, ${4})`);
    expect(t('kasa.z.matrah', { tutar: '₺9,09' })).toBe(`matrah ${'₺9,09'}`);
    expect(` · ${t('kasa.z.teslimSayisi', { sayi: 2 })}`).toBe(` · ${2} teslim`);
  });

  it('bütün Z ve özet anahtarlarının İngilizcesi var ve Türkçe değil', () => {
    const anahtarlar = Object.keys(tr).filter((k) => k.startsWith('kasa.z.') || k.startsWith('kasa.ozet.')) as DilAnahtari[];
    expect(anahtarlar.length).toBe(ESKI.length);
    for (const k of anahtarlar) {
      expect(en[k], `${k} en.ts'te yok`).toBeTruthy();
      expect(en[k]!.replace(/\{\w+\}/g, ''), k).not.toMatch(TURKCE);
    }
  });

  it('ekran dosyalarında kullanılan her anahtar sözlükte ve İngilizcesi var', () => {
    const kullanilan = new Set<string>();
    for (const f of [...DOSYALAR, 'src/pages/patron/TodayStats.tsx']) for (const m of read(f).matchAll(/\bt\('([\w.]+)'/g)) kullanilan.add(m[1]);
    expect(kullanilan.size).toBeGreaterThan(70);
    for (const k of kullanilan) {
      expect(Object.hasOwn(tr, k), `${k} tr.ts'te yok`).toBe(true);
      expect(en[k as DilAnahtari], `${k} en.ts'te yok`).toBeTruthy();
    }
  });

  it('ekran dosyalarında elle yazılmış Türkçe metin kalmadı (yorum dışında)', () => {
    for (const f of DOSYALAR) {
      const kod = yorumsuz(read(f));
      // Türkçe harfli her dize: yalnız terim kimlikleri (Terim ad="z raporu"; shared/terimler.ts)
      const harfli = [...kod.matchAll(/(['"`])((?:(?!\1)[^\\\n]|\\.)*[çğıöşüÇĞİÖŞÜ](?:(?!\1)[^\\\n]|\\.)*)\1/g)].map((m) => m[2]);
      expect(harfli, f).toEqual([]);
      const jsx = [...kod.matchAll(/(?<!=)>\s*([A-Za-zÇĞİÖŞÜçğıöşü][^<>{}=;()]*?)\s*</g)].map((m) => m[1]).filter((s) => !/^[A-Z]\w*$/.test(s));
      expect(jsx, f).toEqual([]);
      const ozellik = [...kod.matchAll(/\b(title|subtitle|label|hint|placeholder|aria-label|note)="([^"]*\p{L}[^"]*)"/gu)].map((m) => `${m[1]}="${m[2]}"`);
      expect(ozellik, f).toEqual([]);
    }
  });
});

describe('Z ekranı', () => {
  const zCiz = async (profil: SubeProfili | null, props: Record<string, unknown> = {}) => {
    const { ZView } = (await load('src/pages/cash/ZView.tsx')) as { ZView: FC<Record<string, unknown>> };
    return ciz(createElement(ZView, { day: gun(), summary: ozet(), lafmaliyet: LAF, ...props }), profil);
  };

  it('kafe ve Türkiye mağazası: yazarkasa dışı ve "hazırlandıktan sonra" satırı yerinde', async () => {
    for (const profil of [null, TR_MAGAZA]) {
      const html = await zCiz(profil);
      for (const s of ['Yazarkasadan geçmeyen', 'İptal · 3 kalem hazırlandıktan sonra', 'Satış ve kasa dökümü', 'Asil yönetim paneli raporu', 'Kime: Banka · 2 teslim']) expect(html.replace(/<!-- -->/g, ''), s).toContain(s);
    }
  });

  it('İngilizce mağaza: tam İngilizce; yazarkasa dışı bloğu ve "after preparation" yok; Banka "Bank"', async () => {
    paraAyarla(KES);
    useDil.setState({ dil: 'en' });
    etkinDiliKur('en');
    for (const props of [{}, { day: gun({ trainingDay: true }) }, { day: gun({ trainingDay: null }), summary: ozet({ cashDiff: 0 }) }, { day: gun({ closedAt: null, trainingDay: null }), lafmaliyet: null, title: 'Interim report (X)', summary: ozet({ cashDiff: null }) }, { summary: ozet({ payments: [], receipts: 0 }) }]) {
      const html = (await zCiz(KE_MAGAZA, props)).replace(/<!-- -->/g, '');
      expect(metin(html), JSON.stringify(props)).not.toMatch(TURKCE);
      expect(html).not.toMatch(/fiscal device|after preparation/);
    }
    const html = (await zCiz(KE_MAGAZA, { summary: ozet({ handedOverBy: [...ozet().handedOverBy, { userId: null, name: UNSPECIFIED_RECIPIENT, count: 1, amount: 100 }] }) })).replace(/<!-- -->/g, '');
    expect(html).toContain('To: Not specified');
    for (const s of ['Net sales', 'Receipts', 'Expected cash', 'Cash difference', 'Payment types', 'Sales and cash breakdown', '>Voided<', 'To: Bank · 2 cash drops', 'To: Otieno', 'Asil admin panel report', 'Best sellers', 'Copy for WhatsApp', 'aria-label="Payment mix: ']) expect(html, s).toContain(s);
    // Tarih ve saat dilde
    expect(html).toMatch(/Wednesday,? 16 December 2026 · opened 09:00 · closed 23:40/);
  });

  it('İngilizce kafe (mağaza değil): yazarkasa dışı ve hazırlama satırı İngilizce kalır', async () => {
    useDil.setState({ dil: 'en' });
    etkinDiliKur('en');
    const html = (await zCiz(null)).replace(/<!-- -->/g, '');
    expect(html).toContain('Not through the fiscal device');
    expect(html).toContain('Voided · 3 items after preparation');
    expect(metin(html)).not.toMatch(TURKCE);
  });

  it('panele kopyalanan metin Türkçe etiketlerle kalır (panelin formu); ekranda etiket dilde', () => {
    const kod = yorumsuz(read('src/pages/cash/ZView.tsx'));
    expect(kod).toMatch(/cevir\('tr', `kasa\.z\.alan\.\$\{k\}`\)/);
  });

  it('"Gönder" bildirimi: Türkçe eski metin, İngilizcede İngilizce', () => {
    expect(pushToast({ date: '2026-11-10', counted: true } as never)).toBe('Gün Asil yönetim paneline gönderildi');
    expect(pushToast({ date: '2026-11-10', counted: false, switchDay: '2026-11-12' } as never)).toBe('Gün Asil yönetim paneline gönderildi; deneme olarak saklandı (geçiş günü 12 Kasım)');
    expect(pushToast({ date: '2026-11-10', counted: false } as never)).toBe('Gün Asil yönetim paneline gönderildi; deneme olarak saklandı (geçiş günü seçilmedi)');
    expect(pushToast({ date: '2026-11-10', counted: true } as never, 'en')).toBe('Day sent to the Asil admin panel');
    expect(pushToast({ date: '2026-11-10', counted: false, switchDay: '2026-11-12' } as never, 'en')).toBe('Day sent to the Asil admin panel; kept as a trial (switch-over day 12 November)');
  });
});

describe('gün sonu özeti', () => {
  const ozetCiz = async (props: Record<string, unknown>) => {
    const { DayCloseDone } = (await load('src/pages/cash/DayCloseSummary.tsx')) as { DayCloseDone: FC<Record<string, unknown>> };
    return ciz(createElement(DayCloseDone, { closedAt: Date.parse('2026-12-16T23:41:00+03:00'), lafmaliyet: true, ...props }), KE_MAGAZA).replace(/<!-- -->/g, '');
  };
  const hareketCiz = async (props: Record<string, unknown>) => {
    const { MovesBlock } = (await load('src/pages/cash/DayCloseSummary.tsx')) as { MovesBlock: FC<Record<string, unknown>> };
    return ciz(createElement(MovesBlock, props), KE_MAGAZA).replace(/<!-- -->/g, '');
  };

  it('Türkçe: teslimin alıcısı "Banka" aynen', async () => {
    const html = await ozetCiz({ summary: ozet(), counted: 241000, keep: 50000, handover: { amount: 191000, to: 'Banka' } });
    for (const s of ['aria-label="Gün sonu özeti"', 'Ayrıntılı gün sonu kaydedildi · 23:41', 'Kime: Banka', 'Kime: <span class="font-medium text-ink">Banka</span>', 'Devreden', 'yarın açılış']) expect(html, s).toContain(s);
  });

  it('İngilizce: rakam gören, kör kasiyer ve sayımsız; Türkçe yok, Banka "Bank"', async () => {
    paraAyarla(KES);
    useDil.setState({ dil: 'en' });
    const tam = await ozetCiz({ summary: ozet(), counted: 241000, keep: 50000, handover: { amount: 191000, to: 'Banka' } });
    for (const s of ['aria-label="End of day summary"', 'Detailed end of day saved · 23:41', 'Z report', 'Being sent to the Asil admin panel.', 'Net sales', 'Cash difference', 'To: Bank', 'To: <span class="font-medium text-ink">Bank</span>', 'Carried over', 'for tomorrow', '2 cash drops']) expect(tam, s).toContain(s);
    const kor = await ozetCiz({ summary: null, counted: 50000, keep: 20000, handover: { amount: 30000, to: 'Banka' } });
    expect(kor).toContain('Your count was saved; the difference is on the manager’s screen.');
    const sayimsiz = await ozetCiz({ summary: null, counted: null, keep: null, handover: null });
    expect(sayimsiz).toContain('No count entered; the manager enters the count sheet.');
    const tuttu = await ozetCiz({ summary: ozet({ cashDiff: 0 }), counted: 1, keep: 1, handover: null, lafmaliyet: false });
    expect(tuttu).toContain('Balanced');
    for (const html of [tam, kor, sayimsiz, tuttu]) expect(metin(html)).not.toMatch(TURKCE);
  });

  it('mağazada karolar net satışı tamamlar: M-Pesa adıyla, veresiye "Other", önceki gün iadesi ayrı; kafede yalnız nakit ve kart', async () => {
    paraAyarla(KES);
    useDil.setState({ dil: 'en' });
    const s = ozet({
      netSales: 100000,
      byZField: { cash: 30000, card: 20000, meal_card: 0, online: 0, other: 50000 },
      payments: [
        { methodId: 'n', name: 'Cash', zField: 'cash', channel: null, count: 1, amount: 30000, tips: 0 },
        { methodId: 'k', name: 'Card', zField: 'card', channel: null, count: 1, amount: 20000, tips: 0 },
        { methodId: 'm', name: 'M-Pesa', zField: 'other', channel: null, count: 2, amount: 35000, tips: 0 },
        { methodId: 'c', name: 'On account', zField: 'other', channel: null, count: 1, amount: 15000, tips: 0 },
      ],
      oncekiGunIadeleri: { count: 1, total: 5000, cash: 5000, payments: [], kdv: [], docs: [] },
    }) as unknown as ZSummary;
    const { odemeKarolari } = await import('../src/lib/gun-sonu-karolari');
    const k = odemeKarolari(s, ['m']);
    expect(k).toEqual({ mobil: [{ id: 'm', ad: 'M-Pesa', tutar: 35000 }], diger: 15000 });
    expect(s.byZField.cash + s.byZField.card + k.mobil[0]!.tutar + k.diger).toBe(s.netSales);
    // Tür dökümü olmayan eski özet: hepsi tek karoda
    expect(odemeKarolari({ byZField: s.byZField }, ['m'])).toEqual({ mobil: [], diger: 50000 });
    const magaza = metin(await ozetCiz({ summary: s, counted: 1, keep: 1, handover: null, mobilTurler: ['m'] }));
    for (const x of ['M-Pesa', 'Other', 'Returns from earlier days']) expect(magaza).toContain(x);
    const eski = metin(await ozetCiz({ summary: s, counted: 1, keep: 1, handover: null }));
    for (const x of ['M-Pesa', 'Other', 'Returns from earlier days']) expect(eski).not.toContain(x);
  });

  it('İngilizce "Kasayı say" adımının hareket bölümü', async () => {
    useDil.setState({ dil: 'en' });
    const moves = [{ id: 'b', kind: 'teslim', amount: 20000, description: '', userName: 'Otieno', createdAt: T0, recipientName: 'Banka' }];
    const ekle = await hareketCiz({ movements: moves, onAdd: () => {} });
    for (const s of ['Cash movements', 'Add expense', 'Add cash drop', 'To: Bank']) expect(ekle, s).toContain(s);
    const bos = await hareketCiz({ movements: [] });
    expect(bos).toContain('No cash movements entered today');
    for (const html of [ekle, bos]) expect(metin(html)).not.toMatch(TURKCE);
  });
});
