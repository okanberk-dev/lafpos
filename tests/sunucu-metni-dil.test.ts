import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import ts from 'typescript';
import { afterEach, describe, expect, it } from 'vitest';
import { cevir, etkinDiliKur } from '../shared/dil';
import { GETIR_ERROR_TEXT } from '../server/delivery/getir';
import { bodyReadError, networkError } from '../server/delivery/adapter';
import { canliMetin } from '../src/lib/kafe-dil';
import { sunucuMetni } from '../src/lib/sunucu-metni';

/**
 * Sunucunun kayda ve canlı olaya yazdığı nedenler (yazarkasanın sepeti, paket siparişi, sitedeki oda listesi) Türkçe
 * saklanır; ekran kişinin dilinde gösterir (docs/10-DIL.md §6). Metinler sunucunun kaynağından toplanır: yeni bir neden
 * sözlükteki karşılığı olmadan gelirse burada düşer. Değişken parçaların yerine örnek bir sözcük konur
 */
const kok = join(__dirname, '..');
const ORNEK = 'Qx1';
const TURKCE = /[çğıöşüÇĞİÖŞÜ]/;
afterEach(() => etkinDiliKur('tr'));

const oku = (dosya: string) => ts.createSourceFile(dosya, readFileSync(join(kok, dosya), 'utf8'), ts.ScriptTarget.Latest, true);
const gez = (n: ts.Node, f: (n: ts.Node) => void): void => {
  f(n);
  ts.forEachChild(n, (c) => gez(c, f));
};

/** Adın en yakın kapsamdaki `const` değeri */
function sabit(ad: ts.Identifier): ts.Expression | null {
  for (let k: ts.Node | undefined = ad.parent; k; k = k.parent) {
    if (!ts.isBlock(k) && !ts.isSourceFile(k)) continue;
    for (const s of k.statements) if (ts.isVariableStatement(s)) for (const d of s.declarationList.declarations) if (ts.isIdentifier(d.name) && d.name.text === ad.text && d.initializer) return d.initializer;
  }
  return null;
}

/** İfadenin alabileceği metinler: koşulun iki kolu da, bilinmeyen parça örnek sözcükle */
function metinler(x: ts.Expression): string[] {
  if (ts.isStringLiteralLike(x)) return [x.text];
  if (ts.isParenthesizedExpression(x) || ts.isAsExpression(x)) return metinler(x.expression);
  if (ts.isConditionalExpression(x)) return [...metinler(x.whenTrue), ...metinler(x.whenFalse)];
  if (ts.isBinaryExpression(x) && [ts.SyntaxKind.QuestionQuestionToken, ts.SyntaxKind.BarBarToken].includes(x.operatorToken.kind)) return [...metinler(x.left), ...metinler(x.right)];
  if (ts.isTemplateExpression(x)) return x.templateSpans.reduce<string[]>((on, s) => on.flatMap((a) => metinler(s.expression).map((b) => a + b + s.literal.text)), [x.head.text]);
  if (ts.isIdentifier(x)) {
    const d = sabit(x);
    return d && (ts.isTemplateExpression(d) || ts.isStringLiteralLike(d)) ? metinler(d) : [ORNEK];
  }
  // posYonlendirmesi('…', neden): iletinin kendisi
  if (ts.isCallExpression(x) && x.expression.getText() === 'posYonlendirmesi' && x.arguments[0]) return metinler(x.arguments[0]);
  return [ORNEK];
}

const ozellik = (o: ts.ObjectLiteralExpression, ad: string) => o.properties.find((p): p is ts.PropertyAssignment => ts.isPropertyAssignment(p) && p.name.getText() === ad)?.initializer;
const icinde = (n: ts.Node, cagri: RegExp) => {
  for (let k: ts.Node | undefined = n.parent; k; k = k.parent) if (ts.isCallExpression(k)) return cagri.test(k.expression.getText());
  return false;
};
const kayitli = (out: string[]) => [...new Set(out)].filter((s) => /\p{L}/u.test(s.replaceAll(ORNEK, '')));

/** Yazarkasa: kaydın nedeni (`fiscalReceipts.error`) ve canlı olayın iletisi */
function yazarkasa(): string[] {
  const out: string[] = [];
  for (const ad of readdirSync(join(kok, 'server/okc')).filter((d) => d.endsWith('.ts')))
    gez(oku(`server/okc/${ad}`), (n) => {
      if (ts.isObjectLiteralExpression(n)) {
        const error = ozellik(n, 'error');
        if (error && icinde(n, /\.set$/)) out.push(...metinler(error));
        const konu = ozellik(n, 'topic');
        const message = ozellik(n, 'message');
        if (message && konu?.getText() === "'okc'") out.push(...metinler(message));
      }
      if (ts.isCallExpression(n) && n.expression.getText() === 'publish' && n.arguments[2]) out.push(...metinler(n.arguments[2]));
    });
  return kayitli(out);
}

/** Paket siparişi: kartta duran neden (`platform_orders.lastError`) */
function paket(): string[] {
  const out: string[] = [];
  gez(oku('server/delivery/live.ts'), (n) => {
    if (!ts.isObjectLiteralExpression(n) || !icinde(n, /^patchRow$/)) return;
    const neden = ozellik(n, 'lastError');
    if (neden) out.push(...metinler(neden));
  });
  return kayitli(out);
}

/** Sitedeki oda listesi: `fail(durum, neden)`, `failureMessage` ve bağlantı kurulmadığında dönen neden */
function oda(): string[] {
  const out: string[] = [];
  gez(oku('server/sync/laffogato-karaoke.ts'), (n) => {
    if (ts.isCallExpression(n) && n.expression.getText() === 'fail' && n.arguments[1]) out.push(...metinler(n.arguments[1]));
    if (ts.isObjectLiteralExpression(n) && ozellik(n, 'state')) {
      const message = ozellik(n, 'message');
      if (message) out.push(...metinler(message));
    }
    if (ts.isReturnStatement(n) && n.expression) {
      let f: ts.Node | undefined = n.parent;
      while (f && !ts.isFunctionDeclaration(f)) f = f.parent;
      if (f && (f as ts.FunctionDeclaration).name?.text === 'failureMessage') out.push(...metinler(n.expression));
    }
  });
  return kayitli(out);
}

describe('kaynaktaki nedenlerin İngilizcesi', () => {
  const cevrilmeyen = (liste: string[], f: (s: string) => string) => {
    etkinDiliKur('en');
    return liste.filter((s) => f(s) === s || TURKCE.test(f(s)));
  };

  it('yazarkasanın kaydı ve canlı iletisi', () => {
    const liste = yazarkasa();
    expect(liste.length).toBeGreaterThan(12);
    expect(liste).toContain(`Ödeme alındı ama AsilPOS'a işlenemedi: ${ORNEK}`);
    expect(liste).toContain('Sepet cihaza ulaşmadı');
    expect(cevrilmeyen(liste, canliMetin)).toEqual([]);
  });

  it('paket siparişinin kartı', () => {
    const liste = paket();
    expect(liste.length).toBeGreaterThan(6);
    expect(liste).toContain(`${ORNEK}: kabul bildirilemedi (${ORNEK})`);
    expect(liste).toContain(`${ORNEK}: yeniden onay gönderilemedi (${ORNEK})`);
    expect(cevrilmeyen(liste, (s) => sunucuMetni('en', s))).toEqual([]);
  });

  it('sitedeki oda listesi', () => {
    const liste = oda();
    expect(liste).toContain('Site bağlantısı kurulmadı');
    expect(liste).toContain(`Siteye ulaşılamadı: ${ORNEK}`);
    expect(cevrilmeyen(liste, (s) => sunucuMetni('en', s))).toEqual([]);
  });

  it('platformun yanıtının nedeni: ağ, kimlik ve Getir kodları', () => {
    const nedenler = [
      networkError(Object.assign(new Error('x'), { name: 'TimeoutError' }), 8000).message,
      networkError(new TypeError('fetch failed'), 8000).message,
      networkError(new TypeError('Invalid URL'), 8000).message,
      networkError(new Error('redirect'), 8000).message,
      bodyReadError(new Error('terminated'), 8000).message,
      ...Object.entries(GETIR_ERROR_TEXT).map(([kod, ad]) => `${ad} (Getir ${kod})`),
      ...['kimlik reddedildi', 'anahtar reddedildi', 'istek sınırı aşıldı', 'sipariş bulunamadı', 'paket bulunamadı', 'sipariş bu durumda değil'].flatMap((s) => [s, `${s}: invalid`]),
    ];
    expect(cevrilmeyen(nedenler, (s) => sunucuMetni('en', s))).toEqual([]);
  });
});

describe('nedenin içindeki neden de çevrilir', () => {
  it('para alındı ama kayda geçmedi: kasiyer nedeniyle birlikte kendi dilinde okur', () => {
    etkinDiliKur('en');
    const fazla = cevir('tr', 'hata.yazarkasa.fazlaOdeme', { odenen: '₺120,00', kalan: '₺90,00' });
    expect(canliMetin(fazla)).toBe(cevir('en', 'hata.yazarkasa.fazlaOdeme', { odenen: '₺120,00', kalan: '₺90,00' }));
    expect(canliMetin(`Ödeme alındı ama AsilPOS'a işlenemedi: ${fazla}`)).toBe(`The payment was taken on the device but couldn’t be recorded in AsilPOS: ${canliMetin(fazla)}`);
    expect(canliMetin(cevir('tr', 'hata.adisyon.artikAcikDegil'))).toBe(cevir('en', 'hata.adisyon.artikAcikDegil'));
    expect(canliMetin("Sepet cihaza ulaşmadı (Gönderimin yanıtı alınamadı: Token'a ulaşılamadı: fetch failed)")).not.toMatch(TURKCE);
    expect(sunucuMetni('en', `Platformda kabul edildi ama adisyon açılamadı: ${cevir('tr', 'hata.adisyon.porsiyon', { urun: 'Latte', sayi: 1 })}. Sorunu giderip yeniden deneyin`)).toBe(
      'Accepted on the platform but the bill couldn’t be opened: Latte: only 1 left. Fix the problem and try again',
    );
  });

  it('cihazın ve kişinin yazdığı metin, yalnız adla sayıdan oluşan kısa kalıba benzese de değişmez; Türkçede hiçbiri değişmez', () => {
    etkinDiliKur('en');
    for (const s of ['HATA 0x21', 'Kağıt bitti', 'Çay tükendi', 'Kart okunamadı 05']) expect(canliMetin(s)).toBe(s);
    etkinDiliKur('tr');
    for (const s of [...yazarkasa(), ...paket(), ...oda()]) expect([canliMetin(s), sunucuMetni('tr', s)]).toEqual([s, s]);
  });
});
