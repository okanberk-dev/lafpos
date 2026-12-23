import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import ts from 'typescript';
import { tr } from '@shared/dil';

/**
 * Ekranın kaynağı, sözlük çağrıları Türkçe metniyle yazılmış hâlde: `{t('a.b')}` yerine metnin kendisi, yer tutucu yerine
 * verilen ifade, `parcala` yerine parçaların çizimi, `get ad() { return t(…); }` yerine `ad: '…'`, `sunucuMetni(dil, x)` yerine
 * `x`. Metni kaynakta arayan testler çeviriden sonra da Türkçe ekranın ne yazdığını denetler: sözlüğün Türkçesi değişirse
 * düşer (docs/10-DIL.md §7)
 */
export function turkceKaynak(yol: string): string {
  const metin = readFileSync(join(__dirname, '..', yol), 'utf8');
  const kaynak = ts.createSourceFile(yol, metin, ts.ScriptTarget.Latest, true, yol.endsWith('x') ? ts.ScriptKind.TSX : ts.ScriptKind.TS);

  /** `t('anahtar', {…})` ya da `cevir(dil, 'anahtar', {…})`: anahtarın Türkçesi ve değerleri */
  const cagri = (n: ts.Node): { metin: string; degerler: Map<string, ts.Expression> } | null => {
    if (!ts.isCallExpression(n) || !ts.isIdentifier(n.expression)) return null;
    const bas = n.expression.text === 't' ? 0 : n.expression.text === 'cevir' ? 1 : -1;
    const anahtar = bas < 0 ? undefined : n.arguments[bas];
    if (!anahtar || !ts.isStringLiteral(anahtar) || !Object.hasOwn(tr, anahtar.text)) return null;
    const degerler = new Map<string, ts.Expression>();
    const nesne = n.arguments[bas + 1];
    if (nesne && ts.isObjectLiteralExpression(nesne))
      for (const p of nesne.properties) {
        if (ts.isPropertyAssignment(p)) degerler.set(p.name.getText(), p.initializer);
        else if (ts.isShorthandPropertyAssignment(p)) degerler.set(p.name.text, p.name);
      }
    return { metin: tr[anahtar.text as keyof typeof tr], degerler };
  };
  const jsxCocugu = (n: ts.Node) => ts.isJsxExpression(n.parent) && !ts.isJsxAttribute(n.parent.parent);
  const doldur = (s: string, yaz: (ad: string) => string | null) => s.replace(/\{(\w+)\}/g, (tam, ad: string) => yaz(ad) ?? tam);

  const yaz = (n: ts.Node): string => {
    // `{t('…')}`: JSX'in içinde metin, özellikte tırnaklı değer
    if (ts.isJsxExpression(n) && n.expression) {
      const c = cagri(n.expression);
      const p = parcali(n.expression);
      if (!ts.isJsxAttribute(n.parent) && (c || p)) return p ?? doldur(c!.metin, (ad) => (c!.degerler.has(ad) ? `{${yaz(c!.degerler.get(ad)!)}}` : null));
      if (ts.isJsxAttribute(n.parent) && c && !c.degerler.size) return `"${c.metin}"`;
    }
    const p = parcali(n);
    if (p != null) return jsxCocugu(n) ? p : `<>${p}</>`;
    const c = cagri(n);
    if (c) return c.degerler.size ? `\`${doldur(c.metin, (ad) => (c.degerler.has(ad) ? `\${${yaz(c.degerler.get(ad)!)}}` : null))}\`` : `'${c.metin}'`;
    if (ts.isCallExpression(n) && n.expression.getText() === 'sunucuMetni' && n.arguments[1]) return yaz(n.arguments[1]);
    if (ts.isGetAccessorDeclaration(n) && n.body?.statements.length === 1) {
      const donen = n.body.statements[0]!;
      if (ts.isReturnStatement(donen) && donen.expression && cagri(donen.expression)) return `${n.name.getText()}: ${yaz(donen.expression)}`;
    }
    let out = '';
    let at = n.getFullStart();
    ts.forEachChild(n, (alt) => {
      out += metin.slice(at, alt.getStart());
      out += yaz(alt);
      at = alt.getEnd();
    });
    return (out + metin.slice(at, n.getEnd())).slice(n.getStart() - n.getFullStart());
  };
  /** `parcala(t('…'), { ad: <b>…</b> })`: parçaları yerinde JSX */
  function parcali(n: ts.Node): string | null {
    if (!ts.isCallExpression(n) || n.expression.getText() !== 'parcala') return null;
    const c = n.arguments[0] && cagri(n.arguments[0]);
    const nesne = n.arguments[1];
    if (!c || !nesne || !ts.isObjectLiteralExpression(nesne)) return null;
    const parcalar = new Map(nesne.properties.flatMap((p) => (ts.isPropertyAssignment(p) ? [[p.name.getText(), p.initializer] as const] : ts.isShorthandPropertyAssignment(p) ? [[p.name.text, p.name] as const] : [])));
    return doldur(c.metin, (ad) => {
      const x = parcalar.get(ad) ?? c.degerler.get(ad);
      if (!x) return null;
      return ts.isJsxElement(x) || ts.isJsxSelfClosingElement(x) || ts.isJsxFragment(x) ? yaz(x) : `{${yaz(x)}}`;
    });
  }
  return yaz(kaynak);
}
