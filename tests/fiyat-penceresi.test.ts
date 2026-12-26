import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { createElement, type FC, type ReactNode } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { etkinDiliKur } from '@shared/dil';
import { fiyatsizSatir } from '@shared/fiyatsiz-satir';
import { paraAyarla } from '@shared/money';
import type { ProductDTO } from '@shared/types';
import { ApiError } from '../src/lib/api';
import { useApproval, withApproval } from '../src/lib/approvalStore';
import { useDil } from '../src/lib/dil';
import { FIYAT_AYARI, type Karar, OkuyucuAlgilayici, type Okutma } from '../src/lib/okuyucu/algilayici';
import { FIYAT_EN_COK, fiyatIster, fiyatTusu, Vazgecilenler, yazilanFiyat } from '../src/pages/order/perakende/fiyatSorusu';

/**
 * Mağazanın satış ekranında fiyatı girilmemiş ürün: fiyat sorusunun kuralları ve penceresi (src/pages/order/perakende/
 * fiyatSorusu.ts, FiyatPenceresi.tsx), onay penceresine eklenenler (src/lib/approvalStore.ts). Kural sunucuda:
 * tests/fiyatsiz-urun.test.ts; ekranın akışı (kuyruk, okuyucu, iki dil, dar ekran): e2e/perakende.mjs `fiyatsizAkisi`
 */
const root = join(__dirname, '..');
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const load = (p: string): Promise<any> => import(/* @vite-ignore */ join(root, p));

vi.mock('../src/components/ui/Modal', async () => {
  const { CloseButton } = (await import(/* @vite-ignore */ `${__dirname}/../src/components/ui/Button.tsx`)) as { CloseButton: FC<{ onClick: () => void }> };
  return {
    Modal: ({ title, subtitle, footer, children, onClose }: { title?: ReactNode; subtitle?: ReactNode; footer?: ReactNode; children?: ReactNode; onClose: () => void }) =>
      createElement('div', { role: 'dialog' }, createElement('h2', null, title), createElement('div', null, subtitle), createElement(CloseButton, { onClick: onClose }), children, footer),
  };
});

const KES = { paraBirimi: 'KES', yerel: 'en-KE', kesir: 0 } as const;
const dilde = (dil: 'tr' | 'en') => {
  etkinDiliKur(dil);
  useDil.setState({ dil });
};
afterEach(() => {
  dilde('tr');
  paraAyarla(null);
  useApproval.setState({ pending: null });
});
const yazdir = (tuslar: string[]) => tuslar.reduce(fiyatTusu, '');

describe('fiyat sorusu: saf kurallar', () => {
  it('yazılan fiyat kuruşa çevrilir; boş ve 0 fiyat değildir', () => {
    expect(yazilanFiyat(yazdir(['1', '4', '9', ',', '9', '0']))).toBe(14_990);
    for (const tuslar of [[], ['0'], ['0', '0'], ['0', ','], ['0', ',', '0', '0'], ['5', 'back']]) expect(yazilanFiyat(yazdir(tuslar))).toBeNull();
    paraAyarla(KES);
    expect(yazilanFiyat(yazdir(['1', '1', '6', '0']))).toBe(116_000);
    // Tam şilinde kesir yazılmaz
    expect(yazilanFiyat(yazdir(['1', '2', ',', '5']))).toBe(12_500);
  });

  it('sunucunun tutar sınırını aşan tuş yazılmaz', () => {
    for (const para of [null, KES]) {
      paraAyarla(para);
      const metin = yazdir([...'99999999999']);
      expect(yazilanFiyat(metin)).toBeLessThanOrEqual(FIYAT_EN_COK);
      expect(yazilanFiyat(metin)).toBe(999_999_900);
    }
  });

  it('fiyat yalnız sunucunun 409 fiyat_yok yanıtında sorulur', () => {
    expect(fiyatIster(new ApiError(409, 'x', 'fiyat_yok', { urun: 'Vase' }))).toBe(true);
    expect(fiyatIster(new ApiError(409, 'x', 'fiyatsiz_satir', {}))).toBe(false);
    expect(fiyatIster(new ApiError(409, 'x', 'sold_out', {}))).toBe(false);
    expect(fiyatIster(new Error('fiyat_yok'))).toBe(false);
  });

  it('vazgeçilen ürünün kapanmadan önce okutulanları yeniden sorulmaz, sonradan okutulanı sorulur', () => {
    const v = new Vazgecilenler();
    expect(v.atla('vazo', 3, 1)).toBeNull();
    // 3. iş soruldu; pencere kapanınca sırada 6'ya kadar iş vardı
    expect(v.vazgec('vazo', 6, 1)).toBe(1);
    expect(v.atla('kase', 4, 1)).toBeNull();
    expect([v.atla('vazo', 5, 1), v.atla('vazo', 6, 2)]).toEqual([2, 4]);
    expect(v.atla('vazo', 7, 1)).toBeNull();
  });
});

describe('fiyat yazılırken okuyucu (FIYAT_AYARI)', () => {
  const oynat = (metin: string, dt: number, enter = true) => {
    const alg = new OkuyucuAlgilayici<string>(FIYAT_AYARI);
    const gecen: string[] = [];
    const birakilan: string[] = [];
    const okutmalar: string[] = [];
    let t = 1000;
    const al = (k: Karar<string>) => {
      birakilan.push(...(k.birak ?? []));
      if (k.okutma) okutmalar.push(k.okutma.kod);
    };
    for (const key of [...metin, ...(enter ? ['Enter'] : [])]) {
      if (alg.sessizlikZamani != null && alg.sessizlikZamani <= t + dt) al(alg.sessizlik(alg.sessizlikZamani));
      t += dt;
      const k = alg.tus({ key, zaman: t }, key);
      if (!k.yut) gecen.push(key);
      al(k);
    }
    if (alg.sessizlikZamani != null) al(alg.sessizlik(alg.sessizlikZamani));
    return { gecen, birakilan: birakilan.join(''), okutmalar };
  };

  it('hızlı ve yavaş (45 ms) okuyucunun kodu fiyata düşmez, Enter’ı pencereyi onaylamaz; kısa stok kodu da', () => {
    for (const kod of ['6001234500012', '12345678', '100234', '4021']) {
      for (const dt of [2, 20, 45]) expect([kod, dt, oynat(kod, dt)]).toEqual([kod, dt, { gecen: [], birakilan: '', okutmalar: [kod] }]);
    }
  });

  it('elle yazılan fiyat olduğu gibi geçer, Enter’ı ekler', () => {
    for (const fiyat of ['5', '150', '1500', '12500']) expect(oynat(fiyat, 90)).toEqual({ gecen: ['Enter'], birakilan: fiyat, okutmalar: [] });
  });
});

describe('fiyatın yetkili onayı', () => {
  it('pencere neyin onaylandığını yazar, okutulanı satış alır; yanlış PIN’den sonra da; ek verilmezse alanlar yok', async () => {
    const onayGerek = () => new ApiError(403, 'x', 'approval_required', { permission: 'siparis.fiyat' });
    const sira: string[] = [];
    const ek = { ayrinti: 'Glass Vase · KSh1,160', okutma: (o: Okutma) => void sira.push(o.kod) };
    const denenen: (string | undefined)[] = [];
    const sonuc = withApproval(async (pin) => {
      denenen.push(pin);
      if (!pin) throw onayGerek();
      if (pin === '0000') throw new ApiError(403, 'yanlış', 'approval_invalid', {});
      return 'yazıldı';
    }, ek);
    const bekle = () => new Promise((r) => setTimeout(r, 0));
    await bekle();
    for (const pin of ['0000', '2468']) {
      const p = useApproval.getState().pending!;
      expect(p.ayrinti).toBe('Glass Vase · KSh1,160');
      p.okutma!({ kod: `6001-${pin}`, sonek: 'enter' });
      p.resolve(pin);
      await bekle();
    }
    expect(await sonuc).toBe('yazıldı');
    expect([denenen, sira]).toEqual([[undefined, '0000', '2468'], ['6001-0000', '6001-2468']]);

    const eksiz = withApproval(async () => {
      throw onayGerek();
    });
    await bekle();
    expect(Object.keys(useApproval.getState().pending!).sort()).toEqual(['attempt', 'error', 'konu', 'message', 'permission', 'resolve']);
    useApproval.getState().pending!.resolve(null);
    expect(await eksiz).toBeNull();
  });
});

describe('fiyat penceresi', () => {
  const yazi = (html: string) => html.replaceAll('<!-- -->', '').replace(/<[^>]+>/g, '\n').split('\n').map((s) => s.trim()).filter(Boolean).join(' ');
  const ciz = async (dil: 'tr' | 'en', over: Record<string, unknown> = {}) => {
    dilde(dil);
    paraAyarla(KES);
    const { FiyatPenceresi } = await load('src/pages/order/perakende/FiyatPenceresi.tsx');
    const bos = () => undefined;
    return renderToStaticMarkup(createElement(FiyatPenceresi, { soru: { ad: 'Glass Vase', ozet: 'Clear · VAS-01', adet: 1 }, sirada: 0, onay: true, onOkutma: bos, onKapat: bos, onYaz: bos, ...over }));
  };

  it('ürünü, ne yapılacağını ve onayı söyler; fiyat yazılmadan eklenmez; yazı kutusu yok', async () => {
    const tr = await ciz('tr');
    expect(yazi(tr)).toContain('Fiyatını yazın Glass Vase Clear · VAS-01');
    expect(yazi(tr)).toContain('Fiyatı girilmemiş. Yazdığınız fiyat yalnız bu satışta geçerli. Sonra yetkili PIN’i istenir; yetkili yoksa Vazgeç’e basın.');
    expect(tr).toMatch(/<button[^>]*disabled=""[^>]*>(?:<[^>]+>)*Satışa ekle/);
    expect(tr).not.toContain('<input');
    // Yetkisi olana PIN'den söz edilmez
    expect(yazi(await ciz('tr', { onay: false }))).not.toContain('PIN');
  });

  it('İngilizcede Türkçe yok; adet, birim ve bekleyen okutmalar yazar', async () => {
    const en = yazi(await ciz('en', { soru: { ad: 'Cotton Fabric', ozet: null, adet: 3, birim: 'metre' }, sirada: 7 }));
    expect(en).toContain('Enter the price 3 × Cotton Fabric');
    expect(en).toContain('Unit price (Metre), tax included 7 scans waiting');
    expect(yazi(await ciz('en', { sirada: 1 }))).toContain('1 scan waiting');
    expect(en).toMatch(/Cancel.*Add to sale/);
    expect(en).not.toMatch(/[çğıöşüÇĞİÖŞÜ]|vazgeç|fiyat|ekle/i);
  });

  it('aramada fiyatı girilmemiş ürün 0 değil "Fiyat girilmemiş" yazar; fiyatlı ürünün satırı aynı', async () => {
    const { AramaSonucSatiri } = await load('src/pages/order/perakende/AramaSonucu.tsx');
    const satir = (price: number, adet?: number) => renderToStaticMarkup(createElement(AramaSonucSatiri, { p: { id: 'P', name: 'Glass Vase', price, active: true, sku: null, barcode: null, attributes: null } as unknown as ProductDTO, secik: false, adet, onSec: () => undefined }));
    expect(yazi(satir(0))).toBe('Glass Vase Fiyat girilmemiş');
    expect(yazi(satir(0, 4))).toBe('Glass Vase Fiyat girilmemiş Stok: 4');
    dilde('en');
    expect(yazi(satir(0))).toBe('Glass Vase No price yet');
    // Fiyatı yazılacak ürünün adı kısalmaz, fiyatlı ürünün adı bugünkü gibi tek satır
    expect(satir(0)).not.toContain('truncate');
    expect(satir(5000)).toContain('<span class="block truncate text-sm font-medium">Glass Vase</span>');
    expect(satir(5000)).toContain('<span class="tabular shrink-0 text-sm font-semibold">');
    expect(satir(5000, 4)).toContain('<span class="tabular block text-sm font-semibold">');
  });

  it('satış ekranı: fiyat sorusu ve onayı sürerken okutma pencere uyarısına düşmez, sıraya girer', () => {
    const src = readFileSync(join(root, 'src/pages/order/perakende/PerakendeSatis.tsx'), 'utf8');
    expect(src).toMatch(/if \(fiyatSuruyor\.current\) return sira\(\{ kod \}\);\n\s+if \(document\.querySelector\('\[role="dialog"\]'\)\)/);
  });

  it('satış ekranı: "Ödeme al" fiyatsız satırda pencereyi açmaz, sunucunun cümlesini söyler (ödeme alındıktan sonra ret olmaz)', () => {
    const src = readFileSync(join(root, 'src/pages/order/perakende/PerakendeSatis.tsx'), 'utf8');
    const acilis = /if \(!odemeBekliyor \|\| istekYolda\) return;[\s\S]*?\n {2}\}, \[/.exec(src)![0];
    expect(acilis).toMatch(/const fiyatsiz = order && fiyatsizSatir\(order\);\n\s+if \(fiyatsiz\) \{\n\s+uyar\(\);\n\s+toast\.err\(t\('hata\.fiyatsiz_satir', \{ urun: fiyatsiz\.name \}\)\);\n\s+return;/);
    expect(acilis.indexOf('fiyatsizSatir(order)')).toBeLessThan(acilis.indexOf("setPencere('odeme')"));
  });

  it('onay penceresi: tam okunmayan barkodda PIN kalır ve "yeniden okutun" denir (fiyat penceresindeki gibi); başka onayda uyarı bugünkü', () => {
    const onay = readFileSync(join(root, 'src/lib/approval.tsx'), 'utf8');
    // Okutmayı isteyen çağıran varsa tam okunmayanı da o alır: PIN boşalmaz, "önce pencereyi kapatın" denmez
    expect(onay).toMatch(/if \(pending\.okutma\) return pending\.okutma\(o\);\n\s+setPin\(''\);\n\s+toast\.warn\(t\('perakende\.pencereAcik'\)\);/);
    const src = readFileSync(join(root, 'src/pages/order/perakende/PerakendeSatis.tsx'), 'utf8');
    expect(src).toMatch(/const fiyatOkutmasi = \(okutma: Okutma\) => \{\n\s+if \(!okutma\.eksik\) return onOkutma\(okutma\);\n\s+uyar\(\);\n\s+toast\.warn\(t\('okuyucu\.eksik'\)\);/);
    expect(src).toMatch(/okutma: \(okutma\) => fiyatOkutmasi\(okutma\)/);
    expect(src).toMatch(/onOkutma=\{fiyatOkutmasi\}/);
  });
});

describe('ödemeyi tutan fiyatsız satır (shared/fiyatsiz-satir.ts)', () => {
  type Satir = { id: string; voided: boolean; complimentary: boolean; unitPrice: number; basePrice: number };
  const satir = (over: Partial<Satir> = {}): Satir => ({ id: 'a', voided: false, complimentary: false, unitPrice: 0, basePrice: 0, ...over });
  const satis = (items: Satir[], over: { source?: string; platform?: string; payments?: unknown[] } = {}) => ({ source: 'pos', items, payments: [], ...over });
  it('0 tutarlı ve ürününün fiyatı olmayan ilk canlı satır; iptal, ikram ve elle sıfırlanmış satır değil', () => {
    expect(fiyatsizSatir(satis([satir({ id: 'dolu', unitPrice: 100, basePrice: 100 }), satir({ id: 'bos' })]))?.id).toBe('bos');
    for (const over of [{ voided: true }, { complimentary: true }, { basePrice: 100 }, { unitPrice: 100 }]) expect(fiyatsizSatir(satis([satir(over)])), JSON.stringify(over)).toBeUndefined();
  });
  it('platformun ve sitenin siparişinde, ödeme kaydı olan (iptal edilmiş ödeme dahil) satışta sorulmaz', () => {
    for (const over of [{ platform: 'yemeksepeti' }, { source: 'laffogato' }, { payments: [{ refundedAt: null }] }, { payments: [{ refundedAt: 1 }] }]) expect(fiyatsizSatir(satis([satir()], over)), JSON.stringify(over)).toBeUndefined();
  });
});
