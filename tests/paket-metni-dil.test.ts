import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import ts from 'typescript';
import { afterEach, describe, expect, it } from 'vitest';
import { etkinDiliKur } from '../shared/dil';
import { PLATFORM_LABEL } from '../shared/platforms';
import { fromGetirOrder, GETIR_PAYMENT_LABEL, type GetirOrder, paymentOf as getirOdemesi } from '../server/delivery/getir';
import { paymentOf as trendyolOdemesi, TRENDYOL_ONLINE_PAYMENTS } from '../server/delivery/trendyol';
import { type DhOrder, fromDhOrder } from '../server/delivery/yemeksepeti';
import { kalemNotu, nedenGoster, nedenYaz, type NedenYazimi, siparisNotu } from '../src/lib/kafe-dil';
import { paketOdemesi } from '../src/lib/paket-odemesi';
import { sunucuMetni } from '../src/lib/sunucu-metni';

/**
 * Paket siparişinin programca yazılan metni (ödeme etiketi, nottaki ve doğrulama uyarısındaki sabit sözler, ücret satırı)
 * kayıtta Türkçe durur; kart, adisyon ve bar fişi kişinin dilinde gösterir (docs/10-DIL.md §6). Etiketler üç platformun
 * kendi çevirisinden, sabit sözler kaynaktan toplanır: karşılığı olmayan yenisi burada düşer
 */
const kok = join(__dirname, '..');
const kaynak = (yol: string) => readFileSync(join(kok, yol), 'utf8');
const ORNEK = 'Qx1';
const TURKCE = /[çğıöşüÇĞİÖŞÜ]|\b(?:nakit|kart|kod|yok|kurye|kalemler|teslim|test sipari)\b/i;
const ingilizce = () => etkinDiliKur('en');
afterEach(() => etkinDiliKur('tr'));

function getirEtiketleri(): string[] {
  const kodlar = [...Object.keys(GETIR_PAYMENT_LABEL).map(Number), 7, 22, undefined];
  const metinler = [undefined, 'Nakit', 'Kapıda Nakit', 'Yemek kartı', 'Kredi Kartı', 'Banka Kartı', 'Kredi/Banka Kartı', 'Kredi / Banka Kartı', 'Online Kredi/Banka Kartı', 'Online Kredi Kartı', 'Online Ödeme', 'Kapıda Ödeme', 'Kredi Kartı (Online)', 'Kredi Kartı (Kapıda)', 'Kredi/Banka Kartı - Online Ödeme'];
  return kodlar.flatMap((k) => metinler.map((m) => getirOdemesi({ id: 'x', ...(k !== undefined ? { paymentMethod: k } : {}), ...(m ? { paymentMethodText: { tr: m } } : {}) } as unknown as GetirOrder).label));
}

function trendyolEtiketleri(): string[] {
  const kapida = ['', 'CASH', 'NAKIT', 'CARD', 'BASKA', ...['MULTINET', 'PLUXEE', 'EDENRED', 'SETCARD', 'METROPOL', 'TOKENFLEX', 'PAYEKART', 'IWALLET'].flatMap((v) => [v, `${v}_CODE`])];
  const odemeler = [
    { paymentType: '' },
    ...kapida.map((onDelivery) => ({ paymentType: 'PAY_WITH_ON_DELIVERY', onDelivery })),
    ...['PAY_WITH_CASH', 'PAY_AT_DOOR', 'PAY_WITH_MULTINET', 'PAY_WITH_POS', ...TRENDYOL_ONLINE_PAYMENTS].flatMap((paymentType) => [{ paymentType }, { paymentType, cardType: 'Pluxee' }, { paymentType, mealCard: 'MULTINET' }]),
  ];
  return odemeler.map((payment) => trendyolOdemesi({ id: 1, payment } as never).label);
}

const ys = (payment: DhOrder['payment'], price: DhOrder['price'], over: Partial<DhOrder> = {}) =>
  fromDhOrder({ token: 'tok-1', code: 'n0s1', shortCode: '41', delivery: {}, expeditionType: 'delivery', payment, price, products: [{ id: 'P', name: 'Latte', quantity: '1', unitPrice: '190.00', paidPrice: '190.00' }], ...over } as unknown as DhOrder, 'POS_1');
const yemeksepetiEtiketleri = (): string[] =>
  [undefined, 'cash', 'online', 'Nakit', 'Kredi Kartı', 'Yemek Kartı', 'Pluxee'].flatMap((type) => [
    ys({ status: 'paid', type }, { grandTotal: '190.00' }).paymentLabel,
    ys({ status: 'pending', type }, { grandTotal: '190.00' }).paymentLabel,
    ys({ status: 'pending', type }, { grandTotal: '190.00', payRestaurant: '120.00' }).paymentLabel,
  ]);

// ─── Kaynaktaki sabit sözler ────────────────────────────────────────────────

const oku = (dosya: string) => ts.createSourceFile(dosya, kaynak(dosya), ts.ScriptTarget.Latest, true);
const gez = (n: ts.Node, f: (n: ts.Node) => void): void => {
  f(n);
  ts.forEachChild(n, (c) => gez(c, f));
};
function sabit(ad: ts.Identifier): ts.Expression | null {
  for (let k: ts.Node | undefined = ad.parent; k; k = k.parent) {
    if (!ts.isBlock(k) && !ts.isSourceFile(k)) continue;
    for (const s of k.statements) if (ts.isVariableStatement(s)) for (const d of s.declarationList.declarations) if (ts.isIdentifier(d.name) && d.name.text === ad.text && d.initializer) return d.initializer;
  }
  return null;
}
/** İfadenin alabileceği metinler; tutar gerçek biçimiyle, bilinmeyen parça örnek sözcükle */
function metinler(x: ts.Expression): string[] {
  if (ts.isStringLiteralLike(x)) return [x.text];
  if (x.kind === ts.SyntaxKind.NullKeyword) return [''];
  if (ts.isParenthesizedExpression(x) || ts.isAsExpression(x)) return metinler(x.expression);
  if (ts.isConditionalExpression(x)) return [...metinler(x.whenTrue), ...metinler(x.whenFalse)];
  if (ts.isTemplateExpression(x)) return x.templateSpans.reduce<string[]>((on, s) => on.flatMap((a) => metinler(s.expression).map((b) => a + b + s.literal.text)), [x.head.text]);
  if (ts.isCallExpression(x) && x.expression.getText() === 'tl') return ['₺1.234,50'];
  if (ts.isIdentifier(x)) {
    const d = sabit(x);
    return d && (ts.isTemplateExpression(d) || ts.isStringLiteralLike(d) || ts.isConditionalExpression(d)) ? metinler(d) : [ORNEK];
  }
  return [ORNEK];
}
const sozler = (dosya: string, adlar: RegExp): string[] => {
  const out: string[] = [];
  gez(oku(dosya), (n) => {
    if (ts.isVariableDeclaration(n) && adlar.test(n.name.getText()) && n.initializer) {
      let x: ts.Expression = n.initializer;
      // [...].filter(Boolean)
      if (ts.isCallExpression(x) && ts.isPropertyAccessExpression(x.expression)) x = x.expression.expression;
      if (ts.isArrayLiteralExpression(x)) for (const e of x.elements) out.push(...metinler(e));
      else out.push(...metinler(x));
    }
    if (ts.isBinaryExpression(n) && ts.isIdentifier(n.left) && adlar.test(n.left.text) && /=$/.test(n.operatorToken.getText())) out.push(...metinler(n.right));
  });
  return [...new Set(out)].filter((s) => /\p{L}/u.test(s.replaceAll(ORNEK, '')));
};
const PLATFORM_DOSYALARI = ['getir', 'yemeksepeti', 'trendyol'].map((a) => `server/delivery/${a}.ts`);
const NOTLAR = PLATFORM_DOSYALARI.flatMap((d) => sozler(d, /^(noteParts|gapNote)$/));
const DOGRULA = PLATFORM_DOSYALARI.flatMap((d) => sozler(d, /^(amountReview|gapNote)$/));

describe('ödeme etiketi', () => {
  it('üç platformun üretebildiği her etiket kişinin dilinde; Türkçede olduğu gibi', () => {
    const liste = [...new Set([...getirEtiketleri(), ...trendyolEtiketleri(), ...yemeksepetiEtiketleri(), 'Online kart', 'Kapıda Multinet'])];
    expect(liste.length).toBeGreaterThan(80);
    for (const s of liste) expect(paketOdemesi('tr', s)).toBe(s);
    expect(liste.filter((s) => TURKCE.test(paketOdemesi('en', s))).map((s) => [s, paketOdemesi('en', s)])).toEqual([]);
    // Yön kaybolmaz: kapıda alınacak ödeme her zaman söylenir
    expect(liste.filter((s) => /^Kapıda /.test(s) && !/ on delivery/.test(paketOdemesi('en', s)))).toEqual([]);
    expect(liste.filter((s) => /^Online /.test(s) && !/^Online /.test(paketOdemesi('en', s)))).toEqual([]);
  });

  it('kimin tahsil ettiği okunur; kart markası olduğu gibi', () => {
    const e = (s: string) => paketOdemesi('en', s);
    expect(e('Kapıda nakit')).toBe('Cash on delivery');
    expect(e('Kapıda Nakit')).toBe('Cash on delivery');
    expect(e('Kapıda ödeme')).toBe('Payment on delivery');
    expect(e('Kapıda Pluxee')).toBe('Pluxee on delivery');
    expect(e('Kapıda iWallet kod')).toBe('iWallet code on delivery');
    expect(e('Kapıda Kredi / Banka Kartı')).toBe('Credit or debit card on delivery');
    expect(e('Online yemek kartı')).toBe('Online meal card');
    expect(e('Online Kredi Kartı')).toBe('Online credit card');
    expect(e('Online kart')).toBe('Online card');
    expect(e('Kredi Kartı (Online)')).toBe('Credit card (online)');
    expect(e('Kapıda Nakit · kurye kasaya ₺120,00 bırakır')).toBe('Cash on delivery · the courier leaves ₺120,00 at the till');
    expect(e("Ödeme türü 7: Getir'den doğrulayın")).toBe('Payment type 7: check it on Getir');
    expect(e("Kapıda Nakit (ödeme türü 1): Getir'den doğrulayın")).toBe('Cash on delivery (payment type 1): check it on Getir');
    expect(e('Online MasterPass')).toBe('Online MasterPass');
  });

  it('kart bu etiketi kullanır; etiket kuran yeni platform listeye girer', () => {
    expect(kaynak('src/components/PlatformInbox.tsx')).toContain('{paketOdemesi(dil, p.paymentLabel)}');
    expect(readdirSync(join(kok, 'server/delivery')).filter((d) => /paymentLabel: pay\.label|^\s+paymentLabel,/m.test(kaynak(`server/delivery/${d}`))).map((d) => `server/delivery/${d}`).sort()).toEqual([...PLATFORM_DOSYALARI].sort());
  });
});

describe('platform siparişinin notu', () => {
  it('kaynaktaki her sabit söz kişinin dilinde; Türkçede olduğu gibi', () => {
    for (const s of ['Kapıyı çalmayın', 'Kapıya bırakın', 'Getir panelinden onaylandı', 'TEST SİPARİŞİ', `Teslim kodu ${ORNEK}`, `Teslim PIN ${ORNEK}`]) expect(NOTLAR).toContain(s);
    expect(NOTLAR.length).toBeGreaterThan(12);
    for (const s of NOTLAR) expect(siparisNotu(s)).toBe(s);
    ingilizce();
    expect(NOTLAR.filter((s) => siparisNotu(s) === s || TURKCE.test(siparisNotu(s))).map((s) => [s, siparisNotu(s)])).toEqual([]);
  });

  it('adisyonun notu: kod, ödeme ve sabit sözler çevrilir, müşterinin yazdığı olduğu gibi', () => {
    const not = `${PLATFORM_LABEL.getir} 0761 · Kapıda Nakit · Şekersiz olsun, kapıda bekliyorum · Kapıyı çalmayın`;
    expect(siparisNotu(not)).toBe(not);
    ingilizce();
    expect(siparisNotu(not)).toBe(`${PLATFORM_LABEL.getir} 0761 · Cash on delivery · Şekersiz olsun, kapıda bekliyorum · Don’t knock or ring`);
    expect(siparisNotu(`${PLATFORM_LABEL.yemeksepeti} TEST 41 · Kapıda cash · kurye kasaya ₺120,00 bırakır · TEST SİPARİŞİ · Teslim kodu 4821`)).toBe(`${PLATFORM_LABEL.yemeksepeti} TEST 41 · Cash on delivery · the courier leaves ₺120,00 at the till · TEST ORDER · Pickup code 4821`);
    // Platformun olmayan adisyonda ve müşterinin sözünde yalnız tam sabit söz tanınır
    for (const s of ['Kapıda nakit ödeyecek', 'Ayşe · Kapıda bekliyor', 'Teslim kodu sorulacak kişi', 'Hazır', 'Online iste', '']) expect(siparisNotu(s)).toBe(s);
  });

  it('gerçek siparişin notu: Getir toplamı kalemlerle tutmuyor', () => {
    const p = fromGetirOrder({ id: 'g1', confirmationId: '0761', deliveryType: 2, paymentMethod: 4, paymentMethodText: { tr: 'Nakit' }, client: {}, products: [{ id: 'a', name: { tr: 'Latte' }, count: 1, totalPriceWithOption: 190, priceWithOption: 190 }], totalPrice: 230, clientNote: 'az buzlu', doNotKnock: true } as unknown as GetirOrder);
    expect(p.note).toContain("farkı Getir'den doğrulayın; müşteri kapıda");
    ingilizce();
    expect(siparisNotu(p.note!)).toBe('Getir total ₺230,00, items ₺190,00: check the ₺40,00 difference on Getir; the customer pays ₺230,00 at the door · az buzlu · Don’t knock or ring');
  });

  it('otomatik kabulü durduran doğrulama uyarısı da kişinin dilinde', () => {
    expect(DOGRULA.length).toBeGreaterThan(10);
    const uyarilar = [...DOGRULA, ...getirEtiketleri().filter((s) => /doğrulayın$/.test(s))].map((s) => `Otomatik kabul edilmedi: ${s}`);
    expect(uyarilar.filter((s) => TURKCE.test(sunucuMetni('en', s))).map((s) => [s, sunucuMetni('en', s)])).toEqual([]);
    for (const s of uyarilar) expect(sunucuMetni('tr', s)).toBe(s);
  });

  it('ücret satırının adı', () => {
    const adlar = [...kaynak('server/delivery/yemeksepeti.ts').matchAll(/return '([^']+ ücreti)'/g)].map((m) => m[1]);
    expect(adlar.length).toBe(4);
    for (const a of adlar) expect(kalemNotu(a)).toBe(a);
    ingilizce();
    for (const a of adlar) expect(kalemNotu(a), a).toMatch(/ fee$/);
    expect(kalemNotu('Kapıyı çalmayın')).toBe('Kapıyı çalmayın');
  });

  it('üç ekran da ortak yardımcıyı kullanır', () => {
    expect(kaynak('src/pages/order/OrderPage.tsx')).toContain("t('siparis.not', { not: siparisNotu(order.note) })");
    expect(kaynak('src/pages/KitchenPage.tsx')).toContain('siparisNotu(');
    expect(kaynak('src/pages/KitchenPage.tsx')).toContain('<NoteChip>{kalemNotu(i.note)}</NoteChip>');
    expect(kaynak('src/components/PlatformInbox.tsx')).toContain('p.note && siparisNotu(p.note)');
  });
});

describe('neden alanı', () => {
  /** Harf harf yazar; alanda görünen ve kayda gidecek neden */
  const yaz = (metin: string, bas = '') => {
    let neden = bas;
    let yazim: NedenYazimi | null = null;
    const gorunen: string[] = [];
    const vur = (m: string) => {
      const r = nedenYaz(m, neden, yazim);
      neden = r.neden;
      yazim = r.yazim;
      gorunen.push(nedenGoster(neden, yazim));
    };
    for (const h of metin) vur((gorunen.at(-1) ?? nedenGoster(neden, null)) + h);
    return { neden, gorunen, vur, son: () => ({ neden, gorunen: gorunen.at(-1) }) };
  };

  it('yazılan metin yazıldığı gibi görünür ve kaydedilir; hazır nedene denk gelse de değişmez', () => {
    ingilizce();
    const { neden, gorunen } = yaz('Personel yemeği alındı');
    expect(neden).toBe('Personel yemeği alındı');
    expect(gorunen).toEqual([...'Personel yemeği alındı'].map((_, i) => 'Personel yemeği alındı'.slice(0, i + 1)));
    expect(yaz('Deneme').son()).toEqual({ neden: 'Deneme', gorunen: 'Deneme' });
  });

  it('düğmeyle seçilen neden kişinin dilinde görünür, kayda şubenin nedeni gider; düzeltilince görünen metin kişinindir', () => {
    ingilizce();
    expect(nedenGoster('Personel', null)).toBe('Staff');
    const a = yaz(' x', 'Personel');
    expect(a.gorunen).toEqual(['Staff ', 'Staff x']);
    expect(a.neden).toBe('Staff x');
    // Ek silinip seçilen nedenin görünen adına dönülürse yine o neden
    a.vur('Staff ');
    a.vur('Staff');
    expect(a.son()).toEqual({ neden: 'Personel', gorunen: 'Staff' });
    // Sunucunun yazdığı neden (platformun kampanyası) pencerede de tanınır
    expect(nedenGoster(`${PLATFORM_LABEL.getir} kampanyası`, null)).toBe(`${PLATFORM_LABEL.getir} campaign`);
  });

  it('Türkçede alan eskisi gibi: görünen, yazılan ve kaydedilen aynı', () => {
    expect(yaz('Personel yemeği').son()).toEqual({ neden: 'Personel yemeği', gorunen: 'Personel yemeği' });
    expect(yaz(' x', 'Personel').son()).toEqual({ neden: 'Personel x', gorunen: 'Personel x' });
  });

  it('nedenin yazıldığı her pencere ortak alanı kullanır', () => {
    const dosyalar = (d: string): string[] => readdirSync(join(kok, d), { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? dosyalar(`${d}/${e.name}`) : /\.tsx$/.test(e.name) ? [`${d}/${e.name}`] : []));
    expect(dosyalar('src').filter((f) => /value=\{(?:hazirAd|nedenAdi|kalemNotu|siparisNotu)\(/.test(kaynak(f)))).toEqual([]);
    for (const f of ['order/CartPanel', 'order/TableOps', 'order/OdenmezModal', 'order/perakende/SatirPenceresi', 'cash/OpenChecks']) expect(kaynak(`src/pages/${f}.tsx`), f).toContain('<NedenGirdisi');
  });
});
