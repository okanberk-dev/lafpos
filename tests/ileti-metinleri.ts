import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import ts from 'typescript';

/** Sunucunun iletilerini kaynaktan okuyan ortak yardımcı (hata kodları ve Genel bakış'ın uyarıları) */
const root = join(__dirname, '..');

export function dosyalar(dizin: string, uzanti: RegExp): string[] {
  return readdirSync(join(root, dizin)).flatMap((ad) => {
    const yol = join(dizin, ad);
    return statSync(join(root, yol)).isDirectory() ? dosyalar(yol, uzanti) : uzanti.test(ad) ? [yol] : [];
  });
}
export const tsDosyalari = (dizin: string): string[] => dosyalar(dizin, /\.ts$/);

export const kaynakOku = (dosya: string) => ts.createSourceFile(dosya, readFileSync(join(root, dosya), 'utf8'), ts.ScriptTarget.Latest, true);

/** Bütün kaynaktaki adlı sabit metinler (`const X = '…'`, `const X = { ad: '…' }`): iletisi sabitten gelen satırlar da okunur */
const sabitler = new Map<string, string>();

/** İşlevin içindeki `const ad = …`: ileti parçasını bir değişkenden alıyorsa değerleri oradan okunur */
function yerelDeger(x: ts.Identifier): ts.Expression | undefined {
  for (let p: ts.Node | undefined = x.parent; p; p = p.parent)
    if (ts.isBlock(p))
      for (const s of p.statements)
        if (ts.isVariableStatement(s)) for (const d of s.declarationList.declarations) if (d.name.getText() === x.text && d.initializer && d.end < x.pos) return d.initializer;
  return undefined;
}

/** İletinin alabileceği metinler: koşulun iki kolu, birleştirilen parçalar; kaynaktan bilinmeyen parça örnek değerdir. `yerel`: işlevin değişkenleri ve adlı listelerin (`TUR_ADI[tur]`) değerleri de açılır; 'yedek': `a || 'yedek metin'` ve işlevde kurulan nesnenin alanı da */
export function metinler(x: ts.Expression | undefined, parca = false, yerel: boolean | 'yedek' = false): (string | null)[] {
  if (!x) return [];
  if (ts.isStringLiteralLike(x)) return [x.text];
  if (ts.isParenthesizedExpression(x) || ts.isAsExpression(x) || ts.isNonNullExpression(x)) return metinler(x.expression, parca, yerel);
  if (ts.isConditionalExpression(x)) return [...metinler(x.whenTrue, parca, yerel), ...metinler(x.whenFalse, parca, yerel)];
  if ((ts.isIdentifier(x) || ts.isPropertyAccessExpression(x)) && sabitler.has(x.getText())) return [sabitler.get(x.getText())!];
  const birlestir = (sol: (string | null)[], sag: (string | null)[]) => sol.flatMap((a) => sag.map((b) => (a == null || b == null ? null : a + b))).slice(0, yerel ? 4096 : 64);
  if (ts.isTemplateExpression(x)) return x.templateSpans.reduce<(string | null)[]>((a, y) => birlestir(birlestir(a, metinler(y.expression, true, yerel)), [y.literal.text]), [x.head.text]);
  if (ts.isBinaryExpression(x) && x.operatorToken.kind === ts.SyntaxKind.PlusToken) return birlestir(metinler(x.left, parca, yerel), metinler(x.right, parca, yerel));
  if (yerel && ts.isIdentifier(x)) {
    const d = yerelDeger(x);
    const m = d ? metinler(d, false, yerel) : [];
    if (m.length && m.every((v) => v != null)) return m;
  }
  if (yerel === 'yedek' && ts.isBinaryExpression(x) && (x.operatorToken.kind === ts.SyntaxKind.BarBarToken || x.operatorToken.kind === ts.SyntaxKind.QuestionQuestionToken))
    return [...metinler(x.left, parca, yerel), ...metinler(x.right, parca, yerel)];
  if (yerel === 'yedek' && ts.isPropertyAccessExpression(x) && ts.isIdentifier(x.expression)) {
    const nesne = yerelDeger(x.expression);
    const alan = nesne && ts.isObjectLiteralExpression(nesne) ? nesne.properties.find((p) => ts.isPropertyAssignment(p) && p.name.getText() === x.name.text) : undefined;
    if (alan && ts.isPropertyAssignment(alan)) return metinler(alan.initializer, parca, yerel);
  }
  if (yerel && ts.isElementAccessExpression(x)) {
    const liste = x.expression;
    if (ts.isObjectLiteralExpression(liste)) return liste.properties.flatMap((p) => (ts.isPropertyAssignment(p) ? metinler(p.initializer, true, true) : []));
    const adli = [...sabitler].filter(([ad]) => ad.startsWith(`${liste.getText()}.`)).map(([, v]) => v);
    if (adli.length) return adli;
  }
  return [parca ? 'ORNEK' : null];
}

/** Kaynakların adlı sabitlerini tanıtır; `metinler` bunları değeriyle okur */
export function sabitleriOku(kaynaklar: ts.SourceFile[]): void {
  for (const k of kaynaklar)
    for (const s of k.statements)
      if (ts.isVariableStatement(s))
        for (const d of s.declarationList.declarations) {
          const deger = d.initializer && ts.isAsExpression(d.initializer) ? d.initializer.expression : d.initializer;
          if (deger && ts.isStringLiteralLike(deger)) sabitler.set(d.name.getText(), deger.text);
          else if (deger && ts.isObjectLiteralExpression(deger))
            for (const p of deger.properties) if (ts.isPropertyAssignment(p) && metinler(p.initializer)[0] != null) sabitler.set(`${d.name.getText()}.${p.name.getText()}`, metinler(p.initializer)[0]!);
        }
}
