import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { createElement, type FC } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import ts from 'typescript';
import { afterEach, describe, expect, it } from 'vitest';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cevir, type Dil, type DilAnahtari, en, tr } from '@shared/dil';
import { surumEtiketi } from '../src/lib/text';
import { placeLabel, typeLabel } from '../src/lib/reportLabels';
import { sunucuMetni } from '../src/lib/sunucu-metni';
import { dosyalar } from './ileti-metinleri';

/**
 * İngilizce seçiliyken mağazada kasanın hiçbir ekranında, bildiriminde, panosunda ve dosyasında Türkçe söz kalmaz
 * (docs/10-DIL.md). Türkçesi harfi harfine eskisi: yanıt, kayıt ve Türkçe ekran değişmez
 */
const kok = join(__dirname, '..');
const TURKCE = /[çğıöşüÇĞİÖŞÜ]/;
// Değişkenle: sunucunun tsconfig'i (jsx yok) .tsx'i çözmeye kalkmaz
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const yukle = (p: string): Promise<any> => import(/* @vite-ignore */ join(kok, p));
const { useDil } = (await yukle('src/lib/dil.ts')) as { useDil: { setState: (s: { dil: Dil }) => void } };
const enT = (k: DilAnahtari, d?: Record<string, string | number>) => cevir('en', k, d);
const trT = (k: DilAnahtari, d?: Record<string, string | number>) => cevir('tr', k, d);

afterEach(() => useDil.setState({ dil: 'tr' }));

// ─── Dilsiz çizilen metin ───────────────────────────────────────────────────

/** Türkçesi bilerek kaynakta duran dosyalar: sözlükle eşleştirilen listeler, arama sözcükleri, kâğıt ve destek metni */
const BUTUN_DOSYA = [
  'src/lib/faq.ts', // İngilizcesi faq-en.ts
  'src/lib/kasa-asistan.ts', // Tanınan söz kalıpları
  'src/lib/nav.ts', // Adları `navMetni` çevirir
  'src/lib/download.ts', // Adları `navMetni` çevirir
  'src/lib/print.tsx', // Kâğıt: şubenin dilinde
  'src/pages/cash/DayCloseGuide.tsx', // Asılan kâğıt (Türkiye kafesi)
  'src/pages/admin/AuditAdmin.tsx', // Eylem adları `denetim.eylem.` ile eşleşir
];
/** Öteki dosyalarda kalan sabitler: sunucuya giden ya da sunucudan gelen değer, sözlükte karşılığı olan ad */
const SABITLER: Record<string, string[]> = {
  'src/components/PlatformInbox.tsx': ['Ürün tükendi', 'Çok yoğunuz', 'Kapanmak üzereyiz', 'Adres hizmet alanı dışında', 'Diğer'],
  'src/components/display/CustomerDisplayView.tsx': ['Hoş geldiniz', 'Teşekkürler, afiyet olsun', 'Uygulamayı indirin, damga kazanın'],
  'src/components/ui/passwordStrength.ts': ['Zayıf', 'İyi', 'Güçlü'],
  'src/lib/api.ts': ['Sunucuya ulaşılamadı. Kafe ağı bağlantısını kontrol edin'],
  'src/lib/boot.ts': ['Açılış verisi henüz yüklenmedi'],
  'src/lib/demo.ts': ['Tarayıcı demosu', 'Demo şeridi'],
  'src/lib/hata-kaydi.ts': ['Sahipsiz söz reddi'],
  'src/lib/kontrol.ts': ['Bu tarayıcı PIN’i şifreleyemiyor: güncel bir tarayıcıyla ve https adresinden açın', 'Kasanın PIN anahtarı okunamadı: kasa bir sonraki bağlantısında yeniler, birkaç dakika sonra yeniden deneyin'],
  'src/lib/paket-odemesi.ts': [": Getir'den doğrulayın"],
  'src/lib/period.ts': ['Bugün', 'Dün', 'Geçen hafta', 'Geçen ay', 'Tarih seç'],
  'src/lib/pwa-yol.ts': ['AsilPOS bu cihazda adres çubuğu olmadan, kendi penceresinde açılır', 'Safari’de Paylaş düğmesi › Ana Ekrana Ekle', 'Tarayıcı menüsü › Ana ekrana ekle; kısayol adres çubuğuyla açılır'],
  'src/lib/reportLabels.ts': ['önceki ay', 'geçen hafta', 'önceki ay', 'geçen hafta'],
  'src/lib/siteAlerts.ts': ['Kısık', 'Yüksek'],
  'src/lib/text.ts': ['Sürüm bilinmiyor', 'Sürüm', 'Sürüm'],
  'src/pages/admin/PlatformsAdmin.tsx': ['PLATFORM ÜRÜNÜ'],
  'src/pages/kontrol/FiyatPenceresi.tsx': ['bugünkü fiyatında'],
  'src/pages/kontrol/yardimci.ts': ['Aynı adlı başka satır var: bekleyen istek buradan iptal edilmez ({gecmis}’ten edilir); dokunursanız bu satır için yeni istek gider'],
  'src/pages/order/OkcPanel.tsx': ['e-Arşiv'],
  'src/pages/order/OrderPage.tsx': ['Ödeme türü yanlış girildi', 'Ürün eklenecek', 'Hesap yanlış kapandı'],
  'src/pages/order/PaymentModal.tsx': ['kapandı'],
  'src/pages/patron/TodayStats.tsx': ['Yemek kartı', 'Diğer'],
  'src/pages/reports/ReportsPage.tsx': ['İade: '],
};

/** Kaynaktaki Türkçe harfli sabitler (yorum, `Terim`in sözlük adı ve arama sözcüğü sayılmaz) */
function turkceSabitler(dosya: string): string[] {
  const k = ts.createSourceFile(dosya, readFileSync(join(kok, dosya), 'utf8'), ts.ScriptTarget.Latest, true, dosya.endsWith('x') ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
  const out: string[] = [];
  const terim = (n: ts.Node) => {
    const ust = ts.isAsExpression(n.parent) ? n.parent.parent : n.parent;
    return (ts.isJsxAttribute(ust) && /^(ad|terim)$/.test(ust.name.getText()) && ust.parent.parent.tagName.getText() === 'Terim') || (ts.isPropertyAssignment(ust) && /^(terim|keywords)$/.test(ust.name.getText()));
  };
  const gez = (n: ts.Node): void => {
    const metin = ts.isStringLiteralLike(n) || ts.isJsxText(n) || n.kind === ts.SyntaxKind.TemplateHead || n.kind === ts.SyntaxKind.TemplateMiddle || n.kind === ts.SyntaxKind.TemplateTail ? (n as unknown as { text: string }).text : '';
    if (TURKCE.test(metin) && !terim(n)) out.push(metin);
    ts.forEachChild(n, gez);
  };
  gez(k);
  return out;
}

describe('ekranda dilsiz metin', () => {
  const hepsi = dosyalar('src', /\.tsx?$/).filter((f) => !f.endsWith('faq-en.ts'));

  it('kaynakta Türkçe sabit metin yok; kalanlar bilinen listede ve listede fazlası yok', () => {
    const cikan: Record<string, string[]> = {};
    for (const f of hepsi) {
      const m = turkceSabitler(f).map((x) => x.trim());
      if (m.length && !BUTUN_DOSYA.includes(f)) cikan[f] = m;
    }
    expect(cikan).toEqual(Object.fromEntries(Object.entries(SABITLER).map(([f, l]) => [f, l.map((x) => x.trim())])));
    for (const f of BUTUN_DOSYA) expect(turkceSabitler(f).length, f).toBeGreaterThan(0);
  });

  it('sürüm kuruldu bildirimi, panoya kopyalama, bilinmeyen sürüm ve satış yeri', () => {
    expect(enT('guncelleme.kurulduDevam')).toBe('The new version is installed. You can carry on where you left off');
    expect(trT('guncelleme.kurulduDevam')).toBe('Yeni sürüm kuruldu. Kaldığınız yerden devam edebilirsiniz');
    expect(trT('ui.kopyalanamadi')).toBe('Panoya kopyalanamadı');
    expect([surumEtiketi(null), surumEtiketi(null, null, 'en'), surumEtiketi('0.4.0', '2ae0a9e', 'en')]).toEqual(['Sürüm bilinmiyor', 'Version unknown', 'AsilPOS 0.4.0 (2ae0a9e)']);
    expect(['Tezgâh', 'Gel-al', 'Paket', 'Masa', 'Online', 'Bahçe 4'].map((x) => placeLabel(enT, x))).toEqual(['Counter', 'Pickup', 'Delivery', 'Table', 'Online', 'Bahçe 4']);
    expect(['Tezgâh', 'Bahçe 4'].map((x) => placeLabel(trT, x))).toEqual(['Tezgâh', 'Bahçe 4']);
    expect([typeLabel(enT, 'tezgah'), typeLabel(enT, 'baska')]).toEqual(['Counter', 'baska']);
    // Yer çizilen iki ekran da ortak yardımcıdan okur
    for (const f of ['src/pages/patron/PatronPage.tsx', 'src/pages/reports/ReportsPage.tsx']) expect(readFileSync(join(kok, f), 'utf8')).toContain('placeLabel(t, ');
    expect(readFileSync(join(kok, 'src/pages/patron/PatronPage.tsx'), 'utf8')).not.toMatch(/\{o\.place\}/);
  });

  it('kopyalama hatasının metni zorunlu: çağıran ekranın dilinde verir', () => {
    expect(readFileSync(join(kok, 'src/lib/clipboard.ts'), 'utf8')).toContain('copyText(text: string, failMessage: string)');
  });

  it('kasa açılışında seçilemeyen şubenin nedeni', () => {
    expect(sunucuMetni('en', 'Şube kapalı')).toBe(en['sunucu.acilis.kapali']);
    const s = readFileSync(join(kok, 'src/components/admin/AcilisAdimlari.tsx'), 'utf8');
    expect(s).toContain('sunucuMetni(dil, s.neden)');
    expect(s).not.toMatch(/toast\.\w+\(e\.message\)|set\w+\([^)]*\be\.message/);
  });

  it('Hata kaydı: kasanın sabit sözleri ekranın dilinde, hatanın iletisi olduğu gibi; kopyalanan metin Türkçe', async () => {
    const { default: HataKaydiAdmin } = (await yukle('src/pages/admin/HataKaydiAdmin.tsx')) as { default: FC };
    const satir = (id: number, ileti: string, yer: string | null) => ({ id, at: 0, sonAt: 0, sayi: 1, kaynak: 'surec', ileti, yer, ayrinti: null });
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity } } });
    const satirlar = [satir(1, 'TypeError: x', 'sahipsiz söz reddi'), satir(2, 'Error: disk dolu', 'yakalanmamış hata'), satir(3, 'Bilinmeyen hata', '/satis'), satir(4, 'Sahipsiz söz reddi', null)];
    qc.setQueryData(['admin', 'hata-kaydi'], { satirlar, son24: 4 });
    const ciz = () => renderToStaticMarkup(createElement(QueryClientProvider, { client: qc }, createElement(HataKaydiAdmin)));
    const turkce = ciz();
    for (const s of ['sahipsiz söz reddi', 'yakalanmamış hata', 'Bilinmeyen hata', 'Sahipsiz söz reddi']) expect(turkce).toContain(`>${s}<`);
    useDil.setState({ dil: 'en' });
    const ingilizce = ciz();
    for (const s of ['unhandled promise rejection', 'uncaught error', 'Unknown error', 'Unhandled promise rejection', 'TypeError: x', 'Error: disk dolu']) expect(ingilizce).toContain(`>${s}<`);
    expect(ingilizce).not.toMatch(TURKCE);
    // Sözler sunucunun ve ekranın yazdığının aynısı
    const kaynak = readFileSync(join(kok, 'server/index.ts'), 'utf8') + readFileSync(join(kok, 'src/lib/hata-kaydi.ts'), 'utf8');
    for (const k of (Object.keys(tr) as DilAnahtari[]).filter((x) => x.startsWith('hataKaydi.soz.'))) expect(kaynak).toContain(`'${tr[k]}'`);
  });
});
