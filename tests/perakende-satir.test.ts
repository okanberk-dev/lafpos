import { describe, expect, it } from 'vitest';
import type { OrderItemDTO } from '@shared/types';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { adetOku, aramaBolumleri, birlesecekSatir, enterUrunu, gorunenSatirlar, satirTutari, secilebilirEslesenler, urunAdedi } from '../src/pages/order/perakende/satir';

/**
 * Mağazanın satış ekranının satır kuralları (KP-15a): aynı ürünün yeniden okutulmasında adedi artacak satır sunucunun
 * kuralıyla aynı (server/services/orders.ts `increaseItemQty`; uç testi tests/perakende-satis.test.ts)
 */
const kalem = (x: Partial<OrderItemDTO>): OrderItemDTO =>
  ({ id: 'i', productId: 'p', name: 'Pillow', size: 'TEK', options: [], optionsText: '', qty: 1, unitPrice: 100, basePrice: 100, kdvRate: 16, discount: 0, discountReason: null, happyHour: false, complimentary: false, compReason: null, compKind: null, compPerson: null, voided: false, voidReason: null, voidAfterSend: false, note: null, stationId: null, status: 'servis', held: false, batch: 1, sentAt: 0, readyAt: null, paidQty: 0, isService: false, createdBy: null, createdAt: 0, ...x }) as OrderItemDTO;

describe('birleşecek satır', () => {
  it('aynı ürünün sade satırı; birden çoksa en son eklenen', () => {
    const items = [kalem({ id: 'a' }), kalem({ id: 'b', productId: 'q' }), kalem({ id: 'c' })];
    expect(birlesecekSatir({ items }, 'p')?.id).toBe('c');
    expect(birlesecekSatir({ items }, 'q')?.id).toBe('b');
    expect(birlesecekSatir({ items }, 'yok')).toBeNull();
  });
  it('iptal, ikram, ödeme bekleyen, bara gitmiş, ödenmiş, indirimli, notlu, seçenekli ya da 99 adetlik satır birleşmez', () => {
    for (const x of [{ voided: true }, { complimentary: true }, { held: true }, { stationId: 'bar' }, { paidQty: 1 }, { discount: 10 }, { discountReason: 'Öğrenci' }, { note: 'hediye' }, { options: [{ itemId: 'o', name: 'x', price: 0 }] as never }, { qty: 99 }])
      expect(birlesecekSatir({ items: [kalem(x)] }, 'p'), JSON.stringify(x)).toBeNull();
    expect(birlesecekSatir({ items: [kalem({ qty: 98 })] }, 'p')?.qty).toBe(98);
    expect(birlesecekSatir({ items: [kalem({ qty: 90 })] }, 'p', 10)).toBeNull();
  });
  it('görünen satırlar iptali düşer; ürün adedi satırların toplamı', () => {
    const o = { items: [kalem({ id: 'a', qty: 2 }), kalem({ id: 'b', qty: 3, voided: true }), kalem({ id: 'c', qty: 1 })] };
    expect(gorunenSatirlar(o).map((i) => i.id)).toEqual(['a', 'c']);
    expect(urunAdedi(o)).toBe(3);
  });
});

describe('yazılan adet', () => {
  it('0-99 arası tam sayı; başka her şey null', () => {
    expect(adetOku('3')).toBe(3);
    expect(adetOku(' 12 ')).toBe(12);
    expect(adetOku('0')).toBe(0);
    for (const x of ['', '100', '1.5', '1,5', '-1', 'abc', '2a']) expect(adetOku(x), x).toBeNull();
  });
});

describe('satırın tutarı (yalnız gösterim)', () => {
  it('adet × birim fiyat eksi satır indirimi; ikram edilen satır 0 (toplam saymaz)', () => {
    expect(satirTutari(kalem({ qty: 3, unitPrice: 250 }))).toBe(750);
    expect(satirTutari(kalem({ qty: 2, unitPrice: 250, discount: 50 }))).toBe(450);
    expect(satirTutari(kalem({ qty: 2, unitPrice: 250, complimentary: true }))).toBe(0);
  });
  it('satış ekranı satırın tutarını kendisi hesaplamaz: satirTutari (shared/order-calc lineGross)', () => {
    const src = readFileSync(join(__dirname, '../src/pages/order/perakende/PerakendeSatis.tsx'), 'utf8');
    expect(src).toMatch(/const tutar = satirTutari\(it\)/);
    expect(src).not.toMatch(/it\.qty \* it\.unitPrice/);
  });
});

describe('okutma sessizce düşmez (inceleme düzeltmesi)', () => {
  const src = readFileSync(join(__dirname, '../src/pages/order/perakende/PerakendeSatis.tsx'), 'utf8');
  it('barkodla gelen kasada gizli ürün satıra eklenmez: uyarı sesi ve kendi iletisi', () => {
    const barkod = src.slice(src.indexOf('/urunler/barkod?kod='), src.indexOf('} else urunId = is.urunId;'));
    expect(barkod).toMatch(/if \(r\.product\.hidden\) \{\s*uyar\(\);\s*toast\.warn\(t\('perakende\.gizli'/);
    // Gizli denetimi ürün kimliği alınmadan önce
    expect(barkod.indexOf('r.product.hidden')).toBeLessThan(barkod.indexOf('urunId = r.product.id'));
  });
  it('birden çok ürüne uyan okutmada gizli ürün seçim listesine girmez; hepsi gizliyse gizli ürün uyarısı', () => {
    const a = { id: 'a', name: 'Yastık', hidden: false };
    const g = { id: 'g', name: 'Eski yastık', hidden: true };
    expect(secilebilirEslesenler([a, g])).toEqual({ secilebilir: [a], gizli: null });
    expect(secilebilirEslesenler([g, { ...g, id: 'h' }])).toEqual({ secilebilir: [], gizli: g });
    // Eski sunucunun `hidden` göndermeyen eşleşmesi seçilebilir sayılır
    expect(secilebilirEslesenler([{ id: 'x', name: 'X' }, a]).secilebilir).toHaveLength(2);
    // Ekran listeyi süzülmüş eşleşmeyle kurar, ham listeyle değil
    const barkod = src.slice(src.indexOf('/urunler/barkod?kod='), src.indexOf('} else urunId = is.urunId;'));
    expect(barkod).toMatch(/secilebilirEslesenler\(e\.data\.matches/);
    expect(barkod).toMatch(/if \(gizli\) \{\s*toast\.warn\(t\('perakende\.gizli', \{ ad: gizli\.name \}\)\);\s*return;/);
    expect(barkod).toMatch(/setSecim\(\{ kod: is\.kod, matches: secilebilir\.slice\(0, 20\) \}\)/);
  });
  it('satış açık ya da yüklü değilse, ekran düzenlenemiyorsa ve geçiş süresi dolarsa kasiyer uyarılır', () => {
    expect(src).toMatch(/if \(!o \|\| o\.status !== 'acik'\) \{\s*\/\/[^\n]*\n\s*uyar\(\);\s*toast\.warn\(t\('perakende\.eklenmedi'\)\);/);
    expect(src).toMatch(/if \(!editable\) \{\s*uyar\(\);\s*toast\.warn\(t\('perakende\.eklenmedi'\)\);/);
    expect(src).not.toMatch(/if \(!o \|\| o\.status !== 'acik'\) return;/);
    expect(src).not.toMatch(/if \(!editable\) return;\s*sira\(/);
    // Geçişin süresi dolunca içindeki okutmalar uyarıyla düşer; kimse bakmasa da zamanlayıcı düşürür
    expect(src).toMatch(/if \(kodlar\.length\) setTimeout\(\(\) => dustu\(kodlar\.length\), 0\);/);
    expect(src).toMatch(/toast\.warn\(t\('perakende\.devirDustu', \{ n \}\)\)/);
    expect(src).toMatch(/setTimeout\(devirAcik, GECIS_MS \+ 50\)/);
  });
});

describe('arama kutusunda Enter yalnız kesin sonucu ekler (KS31 incelemesi)', () => {
  const a = { id: 'a', name: 'Bal kavanozu' };
  const b = { id: 'b', name: 'Honey jar' };
  const c = { id: 'c', name: 'Basketball' };
  it('yanıt kesin sonuçlar ve benzerler olarak ayrılır; `similarFrom` yoksa hepsi kesin', () => {
    expect(aramaBolumleri({ products: [a, b, c], similarFrom: 1 })).toEqual({ kesin: [a], benzer: [b, c] });
    expect(aramaBolumleri({ products: [a, b], similarFrom: 2 })).toEqual({ kesin: [a, b], benzer: [] });
    expect(aramaBolumleri({ products: [b, c], similarFrom: 0 })).toEqual({ kesin: [], benzer: [b, c] });
    expect(aramaBolumleri({ products: [a, b] })).toEqual({ kesin: [a, b], benzer: [] });
    expect(aramaBolumleri({ products: [], similarFrom: 0 })).toEqual({ kesin: [], benzer: [] });
    // Sınır dışı değer listeyi bozmaz
    expect(aramaBolumleri({ products: [a], similarFrom: 5 })).toEqual({ kesin: [a], benzer: [] });
    expect(aramaBolumleri({ products: [a], similarFrom: -1 })).toEqual({ kesin: [], benzer: [a] });
  });
  it('kesin sonuç yokken Enter hiçbir şey eklemez; varken seçili kesin sonucu (ilki) ekler', () => {
    const yalnizBenzer = aramaBolumleri({ products: [b, c], similarFrom: 0 });
    expect(enterUrunu(yalnizBenzer.kesin, 0)).toBeNull();
    expect(enterUrunu(yalnizBenzer.kesin, 1)).toBeNull();
    const karisik = aramaBolumleri({ products: [a, b, c], similarFrom: 1 });
    expect(enterUrunu(karisik.kesin, 0)).toBe(a);
    // Seçim kesin sonuçların dışına taşamaz: benzer Enter'la eklenmez
    expect(enterUrunu(karisik.kesin, 1)).toBeNull();
  });
  it('ekran Enter ve ok tuşlarında yalnız kesin sonuçlara bakar; benzerler "Benzer" başlığıyla, dokunarak seçilir', () => {
    const src = readFileSync(join(__dirname, '../src/pages/order/perakende/PerakendeSatis.tsx'), 'utf8');
    const tus = src.slice(src.indexOf('onKeyDown={(e) => {', src.indexOf('ref={aramaRef}')), src.indexOf('{aramaAcik && ('));
    expect(tus).toMatch(/const liste = sonuc && sonuc\.q === ara\.trim\(\) \? aramaBolumleri\(sonuc\)\.kesin : \[\];/);
    expect(tus).toMatch(/const p = enterUrunu\(liste, secili\);\s*if \(p\) sec\(p\);/);
    expect(tus).not.toMatch(/sonuc\.products/);
    expect(src).toMatch(/\{t\('perakende\.benzer'\)\}/);
    expect(src).toMatch(/benzer\.map\(\(p\) => sonucSatiri\(p, false\)\)/);
  });
});
