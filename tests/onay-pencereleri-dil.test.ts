import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createElement, type FC, type ReactNode } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cevir, type DilAnahtari, en, etkinDiliKur, tr } from '@shared/dil';
import { ALL_PERMISSIONS, PERMISSIONS, permissionLabel, SITESIZ_ADLAR } from '@shared/permissions';
import type { SubeProfili } from '@shared/profil';
import { PROFIL_YETKI_ADLARI, yetkiAdi } from '@shared/profil-ekranlari';
import { ApiError, errorMessage } from '../src/lib/api';
import { useApproval, withApproval } from '../src/lib/approvalStore';
import { useDil } from '../src/lib/dil';
import { STRENGTH_LABELS } from '../src/components/ui/passwordStrength';
import { bellLabel } from '../src/components/ui/bell';

/**
 * Yetkili onayı, indirim ve neden pencereleri ve ortak parçalar ekranın dilinde (KS07; KP-32/2). Türkçe sözlük değerleri
 * eski metnin harfi harfine aynısı; Türkçe çizimde eski metinler yerinde, İngilizce çizimde Türkçe harf ve sözcük yok.
 * Pencereler document.body'ye çizilir: Modal burada yerinde çizilen eşiyle değişir (başlık, alt başlık, Kapat, gövde,
 * alt şerit). Tarayıcıda e2e/perakende.mjs `bekletAkisi` (İngilizce kasa: satış indirimi, iptal nedeni, yetkili onayı)
 */
const root = join(__dirname, '..');
const read = (p: string) => readFileSync(join(root, p), 'utf8');
// Bileşen yol değişkeniyle yüklenir: testlerin tsconfig'i JSX ve DOM tiplerini derlemez
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const load = (p: string): Promise<any> => import(/* @vite-ignore */ join(root, p));

vi.mock('../src/components/ui/Modal', async () => {
  // Yol değişkeniyle (yukarıdaki `load` gibi): testlerin tsconfig'i JSX derlemez
  const { CloseButton } = (await import(/* @vite-ignore */ `${__dirname}/../src/components/ui/Button.tsx`)) as { CloseButton: FC<{ onClick: () => void }> };
  return {
    Modal: ({ open = true, title, subtitle, footer, children, hideClose, onClose }: { open?: boolean; title?: ReactNode; subtitle?: ReactNode; footer?: ReactNode; children?: ReactNode; hideClose?: boolean; onClose: () => void }) =>
      open ? createElement('div', { role: 'dialog' }, createElement('h2', null, title), subtitle ? createElement('p', null, subtitle) : null, hideClose ? null : createElement(CloseButton, { onClick: onClose }), children, footer) : null,
  };
});

// Sunucuda çizimde zustand kancası ilk durumu verir (src/lib/dil.ts useDilDegeri): pencere bugünkü durumu okusun
vi.mock('../src/lib/approvalStore', async (asil) => {
  const m = await asil<typeof import('../src/lib/approvalStore')>();
  const useApproval = Object.assign(<T>(sec: (s: ReturnType<typeof m.useApproval.getState>) => T) => sec(m.useApproval.getState()), m.useApproval);
  return { ...m, useApproval };
});

/** İngilizce ekranda kalmaması gereken Türkçe: Türkçe harf ya da pencerelerin Türkçe sözcükleri */
const TURKCE = /[çğıöşüÇĞİÖŞÜ]|(?<![\p{L}\d])(?:yetkili|onayla\p{L}*|vazgeç|kapat|neden\p{L}*|indirim\p{L}*|uygula|kaldır|yüzde|tutar|ara toplam|zorunlu|hazır|yazın|adet|azalt|artır|yükleniyor|yeniden dene|kapanış|sonra)(?![\p{L}\d])/iu;

const MAGAZA: SubeProfili = { v: 1, ulke: 'KE', isTuru: 'perakende', paraBirimi: 'KES', yerel: 'en-KE', kesir: 0, dil: 'en', vergi: { varsayilan: 'B', kodlar: [{ kod: 'B', oran: 16 }] }, ozellikler: ['barkod'] };
const SETTINGS = { discountReasons: ['Öğrenci', 'Çalışan'], discountPresetPct: 15, voidReasons: [] };

function istemci(boot: Record<string, unknown> | null) {
  const qc = new QueryClient();
  if (boot) qc.setQueryData(['bootstrap'], boot);
  return qc;
}
function ciz(el: ReactNode, boot: Record<string, unknown> | null = { integrations: { laffogatoUrl: 'https://x' }, settings: SETTINGS }) {
  return renderToStaticMarkup(createElement(QueryClientProvider, { client: istemci(boot) }, el));
}
/** Görünen metin ve erişilebilir adlar (etiketsiz HTML) */
const yazi = (html: string) => [...html.matchAll(/(?:aria-label|title|placeholder)="([^"]*)"/g)].map((m) => m[1]).concat(html.replace(/<[^>]+>/g, '\n').split('\n')).map((s) => s.trim()).filter(Boolean);
const dilde = (dil: 'tr' | 'en') => {
  etkinDiliKur(dil);
  useDil.setState({ dil });
};

afterEach(() => {
  dilde('tr');
  useApproval.setState({ pending: null });
});

describe('sözlük: Türkçesi eski metnin aynısı', () => {
  it('ortak parçalar, onay, indirim, neden ve kapanış hatırlatması', () => {
    const eski: Partial<Record<DilAnahtari, string>> = {
      'ui.kapat': 'Kapat',
      'ui.vazgec': 'Vazgeç',
      'ui.zorunlu': 'zorunlu',
      'ui.bosOlmaz': 'Bu alan boş bırakılamaz',
      'ui.aramayiTemizle': 'Aramayı temizle',
      'ui.adet': 'Adet',
      'ui.kaldir': 'Kaldır',
      'ui.azalt': 'Azalt',
      'ui.artir': 'Artır',
      'ui.sil': 'Sil',
      'ui.yukleniyor': 'Yükleniyor…',
      'ui.yenidenDene': 'Yeniden dene',
      'ui.bildirimler': 'Bildirimler',
      'ui.sifreGucu': 'Şifre gücü',
      'ui.sifreyiGoster': 'Şifreyi göster',
      'ui.sifreyiGizle': 'Şifreyi gizle',
      'onay.baslik': 'Yetkili onayı',
      'onay.pinGirsin': 'Yetkili kişi PIN’ini girsin',
      'onay.demo': 'Demoda PIN sorulmaz: onaylayacak kişiyi seçin',
      'onay.onayla': 'Onayla',
      'indirim.adisyon': 'Adisyon indirimi',
      'indirim.kaldir': 'Kaldır',
      'indirim.uygula': 'Uygula',
      'indirim.tur': 'İndirim türü',
      'indirim.yuzde': 'Yüzde (%)',
      'indirim.yuzdeAd': 'İndirim yüzdesi',
      'indirim.tutarAd': 'İndirim tutarı',
      'indirim.yuzdeSinir': 'Yüzde en çok 100 olur',
      'indirim.kaldirildi': 'İndirim kaldırıldı',
      'indirim.uygulandi': 'İndirim uygulandı',
      'neden.etiket': 'Neden',
      'neden.hazir': 'Hazır nedenler',
      'neden.baskaYaz': 'Ya da başka bir neden yazın',
      'neden.yaz': 'Nedeni yazın',
      'neden.gerekli': 'Bir neden seçin ya da yazın',
      'kapanis.gecti': 'Kapanış saati geçti',
      'kapanis.ad': 'Kapanış hatırlatması',
      'kapanis.sonra': 'Sonra',
      'kapanis.gunSonu': 'Gün sonu al',
    };
    for (const [k, v] of Object.entries(eski)) expect(tr[k as DilAnahtari], k).toBe(v);
    // Yer tutuculu metinler eski şablonun çıktısıyla aynı
    expect(cevir('tr', 'onay.onaylasin', { ad: 'Ayşe' })).toBe('Ayşe onaylasın');
    expect(cevir('tr', 'ui.bildirimlerSayi', { sayi: 3 })).toBe('Bildirimler, 3 okunmamış');
    expect(cevir('tr', 'indirim.araToplam', { tutar: '₺120,00' })).toBe('Ara toplam ₺120,00');
    expect(cevir('tr', 'indirim.tutar', { simge: '₺' })).toBe('Tutar (₺)');
    expect(cevir('tr', 'indirim.tutarSinir', { tutar: '₺120,00' })).toBe('İndirim ara toplamdan (₺120,00) fazla olamaz');
    expect(cevir('tr', 'indirim.hazirYuzde', { neden: 'Öğrenci', yuzde: 15 })).toBe('Öğrenci %15');
    expect(cevir('tr', 'kapanis.kaldi', { dakika: 30 })).toBe('Kapanışa 30 dk kaldı');
    expect(cevir('tr', 'kapanis.unutma', { saat: '23:00' })).toBe('Kapanış 23:00 · gün sonunu almayı unutmayın');
    expect(cevir('tr', 'kapanis.acik', { saat: '23:00', no: 41 })).toBe('Kapanış 23:00 · gün hâlâ açık (Z 41)');
    expect(STRENGTH_LABELS.map((_, i) => tr[`ui.guc.${i + 1}` as DilAnahtari])).toEqual([...STRENGTH_LABELS]);
    // Onay hatalarının Türkçesi sunucunun iletisi (server/lib/auth.ts)
    expect(read('server/lib/auth.ts')).toContain(`'${tr['hata.approval_invalid']}', 'approval_invalid'`);
    expect(read('server/lib/auth.ts')).toContain(`reason ?? '${tr['hata.approval_required']}', 'approval_required'`);
  });

  it('yetki adları shared/permissions.ts ile, mağaza adları PROFIL_YETKI_ADLARI ile, sitesiz ad SITESIZ_ADLAR ile aynı; hepsinin İngilizcesi var', () => {
    for (const p of ALL_PERMISSIONS) {
      expect(tr[`yetki.${p}` as DilAnahtari], p).toBe(PERMISSIONS[p]);
      expect(en[`yetki.${p}` as DilAnahtari], p).toBeTruthy();
    }
    for (const [p, { ad }] of Object.entries(PROFIL_YETKI_ADLARI)) {
      expect(tr[`yetki.magaza.${p}` as DilAnahtari], p).toBe(ad);
      expect(en[`yetki.magaza.${p}` as DilAnahtari], p).toBeTruthy();
    }
    for (const [p, ad] of Object.entries(SITESIZ_ADLAR)) {
      expect(tr[`yetki.sitesiz.${p}` as DilAnahtari], p).toBe(ad);
      expect(en[`yetki.sitesiz.${p}` as DilAnahtari], p).toBeTruthy();
    }
  });

  it('İngilizcede Türkçe harf ve pencere sözcüğü yok', () => {
    const onekler = ['ui.', 'onay.', 'yetki.', 'indirim.', 'neden.', 'kapanis.', 'hata.approval_'];
    const anahtarlar = Object.keys(tr).filter((k) => onekler.some((o) => k.startsWith(o)));
    expect(anahtarlar.length).toBeGreaterThan(80);
    for (const k of anahtarlar) {
      const v = en[k as DilAnahtari];
      expect(v, k).toBeTruthy();
      expect(TURKCE.test(v!.replace(/\{\w+\}/g, '')), `${k}: ${v}`).toBe(false);
    }
    // İptal penceresinin onay düğmesi Vazgeç'in İngilizcesinden ayrılır
    expect(en['perakende.iptalOnay']).not.toBe(en['ui.vazgec']);
  });
});

describe('yetkinin adı ekranın dilinde', () => {
  it('Türkçede permissionLabel aynen (mağazada da); İngilizcede sözlükten, mağazada kafe sözü geçmeden', () => {
    for (const p of ALL_PERMISSIONS) {
      for (const site of [true, false]) {
        expect(yetkiAdi(p, 'tr', site, null)).toBe(permissionLabel(p, site));
        expect(yetkiAdi(p, 'tr', site, MAGAZA)).toBe(permissionLabel(p, site));
      }
    }
    expect(yetkiAdi('odeme.iade', 'en', true, null)).toBe('Voiding payments, reopening closed sales');
    expect(yetkiAdi('siparis.al', 'en', true, null)).toBe(en['yetki.siparis.al']);
    expect(yetkiAdi('siparis.al', 'en', true, MAGAZA)).toBe('Opening sales and adding items');
    expect(yetkiAdi('senkron.yonet', 'en', false, null)).toBe('Asil admin panel connection');
    expect(yetkiAdi('senkron.yonet', 'en', true, null)).toBe('Website and Asil admin panel connection');
  });
});

describe('onay hataları', () => {
  it('Türkçede sunucunun iletisi aynen; İngilizcede koddan (pencerede sunucunun Türkçe cümlesi kalmaz)', () => {
    const iste = new ApiError(403, 'Adisyon iptali yetkili onayı gerektirir', 'approval_required', { permission: 'siparis.iptal' });
    const yanlis = new ApiError(403, 'Yetkili PIN hatalı ya da bu işlemi onaylayamaz', 'approval_invalid', {});
    const sinir = new ApiError(403, 'Ayşe en çok %10 indirim onaylayabilir', 'approval_forbidden', {});
    expect([iste, yanlis, sinir].map((e) => errorMessage(e))).toEqual(['Adisyon iptali yetkili onayı gerektirir', 'Yetkili PIN hatalı ya da bu işlemi onaylayamaz', 'Ayşe en çok %10 indirim onaylayabilir']);
    etkinDiliKur('en');
    expect([iste, yanlis, sinir].map((e) => errorMessage(e))).toEqual([en['hata.approval_required'], en['hata.approval_invalid'], en['hata.approval_forbidden']]);
  });

  it('pencerenin iletisi ve önceki denemenin hatası ekranın dilinde (Türkçede sunucunun cümlesi)', async () => {
    for (const dil of ['tr', 'en'] as const) {
      dilde(dil);
      let deneme = 0;
      const is = withApproval(async (pin) => {
        deneme++;
        if (!pin) throw new ApiError(403, 'Adisyon iptali yetkili onayı gerektirir', 'approval_required', { permission: 'siparis.iptal' });
        throw new ApiError(403, 'Yetkili PIN hatalı ya da bu işlemi onaylayamaz', 'approval_invalid', {});
      });
      await vi.waitFor(() => expect(useApproval.getState().pending?.attempt).toBe(1));
      const ilk = useApproval.getState().pending!;
      expect(ilk.message).toBe(dil === 'tr' ? 'Adisyon iptali yetkili onayı gerektirir' : en['hata.approval_required']);
      ilk.resolve('1111');
      await vi.waitFor(() => expect(useApproval.getState().pending?.attempt).toBe(2));
      const ikinci = useApproval.getState().pending!;
      expect(ikinci.error).toBe(dil === 'tr' ? 'Yetkili PIN hatalı ya da bu işlemi onaylayamaz' : en['hata.approval_invalid']);
      ikinci.resolve(null);
      expect(await is).toBeNull();
      expect(deneme).toBe(2);
      // Vazgeçmeyi pencere kapatır (approval.tsx cancel)
      useApproval.getState().close();
    }
  });

  it('yalnız patronun PIN\'i geçen onay (yetki adı ve konu yok) İngilizcede "manager" demez, sahibi ister; Türkçede sunucunun cümlesi', async () => {
    // Sunucuda yetkisiz `approval_required` yalnız patronOnayi'ndan çıkar (counterpartFor yalnız PIN gelmişken çağrılır)
    const auth = read('server/lib/auth.ts');
    const yetkisiz = [...auth.matchAll(/throw new HttpError\(403, [^\n]*'approval_required'\);/g)].map((m) => m[0]);
    expect(yetkisiz).toEqual([
      "throw new HttpError(403, `${neden} için patron PIN'i gerekir`, 'approval_required');",
      "throw new HttpError(403, 'Bu işlem karşı tarafın PIN onayını gerektirir', 'approval_required');",
    ]);
    expect(read('server/services/days.ts')).toMatch(/if \(actor\.approver\) toUserId = counterpartFor\(actor, toUserId\);/);
    expect(tr['onay.patronGerekir']).toBeTruthy();
    for (const dil of ['tr', 'en'] as const) {
      dilde(dil);
      const is = withApproval(async (pin) => {
        if (!pin) throw new ApiError(403, "Menünün kaynağını değiştirmek için patron PIN'i gerekir", 'approval_required', {});
        return 'tamam';
      });
      await vi.waitFor(() => expect(useApproval.getState().pending?.attempt).toBe(1));
      const p = useApproval.getState().pending!;
      expect(p.message).toBe(dil === 'tr' ? "Menünün kaynağını değiştirmek için patron PIN'i gerekir" : en['onay.patronGerekir']);
      if (dil === 'en') expect(p.message).not.toMatch(/manager/i);
      p.resolve('1111');
      expect(await is).toBe('tamam');
    }
  });
});

describe('pencereler: Türkçe çizim eski metinle, İngilizce çizimde Türkçe yok', () => {
  const onayIste = (over: Record<string, unknown> = {}) =>
    useApproval.setState({ pending: { message: 'Bu işlem yetkili onayı gerektirir', permission: 'odeme.iade', konu: null, error: null, attempt: 1, resolve: () => undefined, ...over } as never });

  it('yetkili onayı', async () => {
    const { ApprovalHost } = (await load('src/lib/approval.tsx')) as { ApprovalHost: FC };
    onayIste();
    const trHtml = ciz(createElement(ApprovalHost));
    for (const s of ['<h2>Yetkili onayı</h2>', '<p>Ödeme iptali, kapanmış adisyonu yeniden açma</p>', 'Bu işlem yetkili onayı gerektirir. Yetkili kişi PIN’ini girsin', '>Onayla<', '>Vazgeç<', 'aria-label="Kapat"', 'aria-label="0 hane girildi"'])
      expect(trHtml).toContain(s);
    dilde('en');
    onayIste({ message: en['hata.approval_required'] });
    const enHtml = ciz(createElement(ApprovalHost), { integrations: { laffogatoUrl: '' }, settings: SETTINGS, profil: MAGAZA });
    for (const s of ['<h2>Manager approval</h2>', '<p>Voiding payments, reopening closed sales</p>', `${en['hata.approval_required']}. Ask a manager to enter their PIN`, '>Approve<', '>Cancel<', 'aria-label="Close"'])
      expect(enHtml).toContain(s);
    expect(yazi(enHtml).filter((x) => TURKCE.test(x))).toEqual([]);
    // Sunucunun konusu (sözlük anahtarı) iki dilde de sözlükten; mağazada yetkinin kafe sözü geçmeyen adı
    onayIste({ message: en['hata.approval_required'], permission: 'siparis.al' });
    expect(ciz(createElement(ApprovalHost), { integrations: {}, settings: SETTINGS, profil: MAGAZA })).toContain('<p>Opening sales and adding items</p>');
    onayIste({ message: en['hata.approval_required'], konu: 'iade.onayKonusu' });
    expect(ciz(createElement(ApprovalHost))).toContain(`<p>${en['iade.onayKonusu']}</p>`);
    // Yalnız patronun PIN'i geçen onay (yetki adı ve konu yok): İngilizcede sahibi ister, "manager" demez; Türkçede eskisi gibi
    onayIste({ message: en['onay.patronGerekir'], permission: null });
    const patronEn = ciz(createElement(ApprovalHost));
    expect(patronEn).toContain('This needs the owner’s PIN. Ask the owner to enter it');
    expect(patronEn).not.toContain('Ask a manager');
    dilde('tr');
    onayIste({ message: "Menünün kaynağını değiştirmek için patron PIN'i gerekir", permission: null });
    expect(ciz(createElement(ApprovalHost))).toContain('Menünün kaynağını değiştirmek için patron PIN&#x27;i gerekir. Yetkili kişi PIN’ini girsin');
  });

  it('neden penceresi', async () => {
    const { ReasonModal } = (await load('src/pages/order/TableOps.tsx')) as { ReasonModal: FC<Record<string, unknown>> };
    const pencere = (reasons: string[]) => createElement(ReasonModal, { open: true, title: 'Başlık', reasons, confirmLabel: 'İptal et', danger: true, onClose: () => undefined, onConfirm: () => undefined });
    const trHtml = ciz(pencere(['Yanlış ürün']));
    for (const s of ['>Neden<', '>zorunlu<', 'aria-label="Hazır nedenler"', 'placeholder="Ya da başka bir neden yazın"', 'aria-label="Neden"', '>Vazgeç<', 'aria-label="Kapat"']) expect(trHtml).toContain(s);
    expect(ciz(pencere([]))).toContain('placeholder="Nedeni yazın"');
    dilde('en');
    const enHtml = ciz(pencere(['Wrong item']));
    for (const s of ['>Reason<', '>required<', 'aria-label="Preset reasons"', 'placeholder="Or type another reason"', 'aria-label="Reason"', '>Cancel<', 'aria-label="Close"']) expect(enHtml).toContain(s);
    expect(ciz(pencere([]))).toContain('placeholder="Type the reason"');
    // Başlık ve düğmenin metni çağıranın (mağazada sözlükten); hazır nedenler şubenin ayarından, çevrilmez
    expect(yazi(enHtml).filter((x) => TURKCE.test(x) && !['Başlık', 'İptal et'].includes(x))).toEqual([]);
  });

  it('indirim penceresi', async () => {
    const { OrderDiscountModal } = (await load('src/pages/order/TableOps.tsx')) as { OrderDiscountModal: FC<Record<string, unknown>> };
    const order = { id: 'o1', discountType: null, discountValue: 0, discountReason: null, totals: { gross: 12000, lineDiscounts: 0 } };
    const pencere = (title?: string) => createElement(OrderDiscountModal, { order, open: true, onClose: () => undefined, act: async () => null, title });
    const trHtml = ciz(pencere());
    for (const s of ['<h2>Adisyon indirimi</h2>', '<p>Ara toplam ₺120,00</p>', 'İndirim türü', '>Yüzde (%)<', '>Tutar (₺)<', 'aria-label="İndirim yüzdesi"', '>Neden<', '>zorunlu<', '>Öğrenci %15<', 'placeholder="Ya da başka bir neden yazın"', '>Vazgeç<', '>Uygula<'])
      expect(trHtml).toContain(s);
    dilde('en');
    const enHtml = ciz(pencere('Sale discount'));
    for (const s of ['<h2>Sale discount</h2>', '<p>Subtotal ₺120,00</p>', 'Discount type', '>Percent (%)<', '>Amount (₺)<', 'aria-label="Discount percent"', '>Reason<', '>required<', '>Student 15%<', 'placeholder="Or type another reason"', '>Cancel<', '>Apply<'])
      expect(enHtml).toContain(s);
    expect(yazi(enHtml).filter((x) => TURKCE.test(x) && !/^(Öğrenci|Çalışan) /.test(x))).toEqual([]);
  });

  it('mağazanın indirim penceresi: hazır nedenin yüzdesi yalnız boş değere; İngilizcede yüzde işareti rakamın ardında', async () => {
    const { hazirYuzdeYazilir } = await import('../src/lib/hazir-neden');
    // %5 yazılıyken nedene dokunmak %5'i bozmaz; tutar da kalır; boş değerde ayardaki yüzde yazılır
    expect(hazirYuzdeYazilir({ yuzde: 15, deger: 5, oneri: 'bosa' })).toBe(false);
    expect(hazirYuzdeYazilir({ yuzde: 15, deger: 20000, oneri: 'bosa' })).toBe(false);
    expect(hazirYuzdeYazilir({ yuzde: 15, deger: 0, oneri: 'bosa' })).toBe(true);
    expect(hazirYuzdeYazilir({ yuzde: 0, deger: 0, oneri: 'bosa' })).toBe(false);
    // Kafede bugünkü gibi
    expect(hazirYuzdeYazilir({ yuzde: 15, deger: 5 })).toBe(true);
    const { OrderDiscountModal } = (await load('src/pages/order/TableOps.tsx')) as { OrderDiscountModal: FC<Record<string, unknown>> };
    const order = { id: 'o1', discountType: null, discountValue: 0, discountReason: null, totals: { gross: 12000, lineDiscounts: 0 } };
    const isaret = (oneri?: 'bosa') => ciz(createElement(OrderDiscountModal, { order, open: true, onClose: () => undefined, act: async () => null, oneri }));
    expect(isaret('bosa')).toContain('<span class="mr-0.5 ');
    dilde('en');
    expect(isaret('bosa')).toContain('<span class="ml-0.5 ');
    expect(isaret()).toContain('<span class="mr-0.5 ');
  });

  it('ortak parçalar: alan, arama, adet seçici, hata ve yükleniyor durumu, Kapat, zil', async () => {
    const { Field, Input, SearchInput, Stepper } = (await load('src/components/ui/Field.tsx')) as Record<string, FC<Record<string, unknown>>>;
    const { ErrorState, ListSkeleton } = (await load('src/components/ui/misc.tsx')) as Record<string, FC<Record<string, unknown>>>;
    const { CloseButton } = (await load('src/components/ui/Button.tsx')) as Record<string, FC<Record<string, unknown>>>;
    const parcalar = () =>
      ciz(
        createElement(
          'div',
          null,
          createElement(Field, { label: 'Ad', required: true }, createElement(Input)),
          createElement(SearchInput, { value: 'x', onChange: () => undefined, label: 'Ara' }),
          createElement(Stepper, { value: 2, onChange: () => undefined }),
          createElement(Stepper, { value: 1, min: 1, onChange: () => undefined, onRemove: () => undefined }),
          createElement(ErrorState, { title: 'Alınamadı', onRetry: () => undefined }),
          createElement(ListSkeleton),
          createElement(CloseButton, { onClick: () => undefined }),
        ),
      );
    const trHtml = parcalar();
    for (const s of ['>zorunlu<', 'aria-label="Aramayı temizle"', 'aria-label="Adet"', 'aria-label="Azalt"', 'aria-label="Artır"', 'aria-label="Kaldır"', 'Yeniden dene', 'aria-label="Yükleniyor…"', 'aria-label="Kapat"']) expect(trHtml).toContain(s);
    expect(bellLabel(3)).toBe('Bildirimler, 3 okunmamış');
    dilde('en');
    const enHtml = parcalar();
    for (const s of ['>required<', 'aria-label="Clear search"', 'aria-label="Quantity"', 'aria-label="Decrease"', 'aria-label="Increase"', 'aria-label="Remove"', 'Try again', 'aria-label="Loading…"', 'aria-label="Close"']) expect(enHtml).toContain(s);
    expect(yazi(enHtml).filter((x) => TURKCE.test(x) && !['Ad', 'Ara', 'Alınamadı'].includes(x))).toEqual([]);
    expect(bellLabel(3)).toBe('Notifications, 3 unread');
    expect(bellLabel(0)).toBe('Notifications');
  });

  it('şifre kutusu: Türkçede eski adlar, İngilizcede sözlükten', async () => {
    const { PasswordInput } = (await load('src/components/ui/PasswordInput.tsx')) as Record<string, FC<Record<string, unknown>>>;
    const kutu = () => renderToStaticMarkup(createElement(PasswordInput, { value: 'Abc12345!x', onChange: () => undefined, strength: true }));
    const trHtml = kutu();
    for (const s of ['aria-label="Şifreyi göster"', 'Şifre gücü', '>Güçlü<']) expect(trHtml).toContain(s);
    dilde('en');
    const enHtml = kutu();
    for (const s of ['aria-label="Show password"', 'Password strength', '>Strong<']) expect(enHtml).toContain(s);
  });
});

describe('kaynak: pencerelerde sözlüğe taşınan Türkçe kalmadı', () => {
  /** Kaynağın kodu: blok yorumları (JSX'tekiler dahil) ve yalnız yorum olan satırlar çıkar */
  const kod = (p: string) => read(p).replace(/\{?\/\*[\s\S]*?\*\/\}?/g, '').replace(/^\s*\/\/.*$/gm, '').replace(/^\s*\*.*$/gm, '');
  it('onay penceresi, neden ve indirim pencereleri, ortak parçalar, kapanış hatırlatması', () => {
    const onay = kod('src/lib/approval.tsx');
    for (const s of ['Yetkili onayı', 'Yetkili kişi', 'Demoda', 'onaylasın', "'Onayla'", 'Vazgeç', 'permissionLabel(']) expect(onay, s).not.toContain(s);
    const ops = kod('src/pages/order/TableOps.tsx');
    const pencereler = ops.slice(ops.indexOf('export function OrderDiscountModal'), ops.indexOf('export function GuestsModal')) + ops.slice(ops.indexOf('export function ReasonModal'));
    expect(pencereler.length).toBeGreaterThan(3000);
    // Tek satırlık JSX metni (">Uygula<") ve kendi satırındaki metin ("Vazgeç", "Uygula"); tırnaklı Türkçe
    expect(pencereler.match(/'[^'\n]*[çğıöşüÇĞİÖŞÜ][^'\n]*'|"[^"\n]*[çğıöşüÇĞİÖŞÜ][^"\n]*"|>\s*\p{L}[^<>{}\n]*<|^\s*(?:\p{Lu}|\p{L}*[çğıöşüÇĞİÖŞÜ])[\p{L} ]*$/gmu) ?? []).toEqual([]);
    for (const f of ['src/components/ui/Confirm.tsx', 'src/components/ui/Field.tsx', 'src/components/ui/misc.tsx', 'src/components/ui/Button.tsx', 'src/components/ui/PasswordInput.tsx', 'src/components/ui/SwipeRow.tsx', 'src/components/ui/bell.ts', 'src/components/ClosingReminder.tsx'])
      for (const s of ["'Kapat'", "'Vazgeç'", "'zorunlu'", 'Bu alan boş', 'Aramayı temizle', "'Adet'", "'Kaldır'", "'Azalt'", '"Artır"', 'Yükleniyor…', 'Yeniden dene', 'Bildirimler', 'Şifre', '>Sil<', 'Kapanış', 'Sonra', 'Gün sonu al'])
        expect(kod(f), `${f}: ${s}`).not.toContain(s);
  });
});
