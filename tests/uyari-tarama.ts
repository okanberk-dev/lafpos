import { readdirSync, readFileSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import ts from 'typescript';

/**
 * Kaynağı kodsuz ve sessiz uyarı için tarar (tests/uyari-kodlari.test.ts; sayımlar tests/uyari-kalan.ts):
 * - `bildirim`: nedeni (`errorMessage`…) de kodu da olmayan hata ya da uyarı bildirimi: `toast.err`, `toast.warn` ve
 *   doğrudan `push({ tone: 'err' | 'warn' })`. Koşullu metnin her dalına ayrı bakılır; değişkenin değeri dosyada aranır,
 *   nereden geldiği görülmüyorsa sayılır
 * - `ekran`: `ErrorState`in hatası verilmemiş çizimi (kodu ve Kopyala'sı olmaz)
 * - `yanit`: `kod`u olmayan 500 yanıtı (`json({ error }, 500)`, `new HttpError(500, …)`): kişi yalnız "sorun oldu" görür
 * - `sessiz`: içi bomboş `catch` ve sonucu atılan `.catch(() => undefined)`
 * - `yutulan`: hatayı bilerek yutan yer: yalnız yorum taşıyan `catch { /* … *\/ }` ve `.catch(() => null)` gibi sabit değer
 *   dönen yakalama. Nedeni yazılı olduğu için yanlış sayılmaz; yenisi gözden kaçmasın diye listededir
 * - `muaf`: `// uyari-kodsuz: form` ile bilerek ayrılmış bildirim (kişinin düzelteceği form hatası)
 */
export interface Bulgu {
  bildirim: number;
  ekran: number;
  yanit: number;
  sessiz: number;
  yutulan: number;
  muaf: number;
}
export const TURLER = ['bildirim', 'ekran', 'yanit', 'sessiz', 'yutulan', 'muaf'] as const satisfies readonly (keyof Bulgu)[];

/** Nedeni ya da kodu taşıyan metin kurucular */
const NEDENLI = /^(errorMessage|kodluMetin|sinifMetni|ekranHatasi|yazmaHatasi|bekleyenRedMetni|hataMetni)$/;
const MUAF = /\/\/\s*uyari-kodsuz: form\b/;

export function kaynagiTara(dosya: string, metin: string): Bulgu {
  const b: Bulgu = { bildirim: 0, ekran: 0, yanit: 0, sessiz: 0, yutulan: 0, muaf: 0 };
  const sf = ts.createSourceFile(dosya, metin, ts.ScriptTarget.Latest, true, dosya.endsWith('x') ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
  const satirlar = metin.split('\n');
  const satir = (n: ts.Node) => sf.getLineAndCharacterOfPosition(n.getStart()).line;
  const yorumlu = (n: ts.Node) => /\/[/*]/.test(n.getText());

  /** Dosyadaki değişkenlerin ilk değerleri (aynı adın birkaç tanımı olabilir) */
  const degerler = new Map<string, ts.Expression[]>();
  const tanimlar = (n: ts.Node) => {
    if (ts.isVariableDeclaration(n) && ts.isIdentifier(n.name) && n.initializer) degerler.set(n.name.text, [...(degerler.get(n.name.text) ?? []), n.initializer]);
    ts.forEachChild(n, tanimlar);
  };
  tanimlar(sf);
  const nedenVar = (n: ts.Node): boolean =>
    (ts.isCallExpression(n) && NEDENLI.test(ts.isPropertyAccessExpression(n.expression) ? n.expression.name.text : n.expression.getText())) || !!ts.forEachChild(n, (c) => nedenVar(c) || undefined);
  /** Metnin her yolu nedeni ya da kodu taşıyor mu */
  const nedenli = (n: ts.Expression, gorulen: readonly string[] = []): boolean => {
    if (ts.isParenthesizedExpression(n) || ts.isNonNullExpression(n) || ts.isAsExpression(n)) return nedenli(n.expression, gorulen);
    if (ts.isConditionalExpression(n)) return nedenli(n.whenTrue, gorulen) && nedenli(n.whenFalse, gorulen);
    if (ts.isBinaryExpression(n) && [ts.SyntaxKind.BarBarToken, ts.SyntaxKind.QuestionQuestionToken].includes(n.operatorToken.kind)) return nedenli(n.left, gorulen) && nedenli(n.right, gorulen);
    if (ts.isIdentifier(n)) {
      if (gorulen.includes(n.text)) return false;
      const d = degerler.get(n.text) ?? [];
      return d.length > 0 && d.every((x) => nedenli(x, [...gorulen, n.text]));
    }
    return nedenVar(n);
  };
  const ozellik = (n: ts.ObjectLiteralExpression, ad: string) => n.properties.find((p): p is ts.PropertyAssignment => ts.isPropertyAssignment(p) && p.name.getText() === ad);
  const acik = (n: ts.ObjectLiteralExpression) => n.properties.some((p) => ts.isSpreadAssignment(p) || p.name?.getText() === 'kod');
  const bildir = (n: ts.Node, metni: ts.Expression) => {
    if (nedenli(metni)) return;
    const s = satir(n);
    if (MUAF.test(satirlar[s] ?? '') || MUAF.test(satirlar[s - 1] ?? '')) b.muaf++;
    else b.bildirim++;
  };
  const yakalama = (f: ts.Expression | undefined) => {
    if (!f || !ts.isArrowFunction(f)) return;
    const g = f.body;
    if (ts.isBlock(g)) {
      if (g.statements.length === 0) b[yorumlu(g) ? 'yutulan' : 'sessiz']++;
      return;
    }
    const deger = ts.isParenthesizedExpression(g) ? g.expression : g;
    if (['undefined', 'void 0'].includes(deger.getText())) b.sessiz++;
    else if (
      f.parameters.length === 0 &&
      (['null', 'true', 'false'].includes(deger.getText()) || ts.isLiteralExpression(deger) || (ts.isArrayLiteralExpression(deger) && deger.elements.length === 0) || (ts.isObjectLiteralExpression(deger) && deger.properties.length === 0))
    )
      b.yutulan++;
  };
  const gez = (n: ts.Node) => {
    if (ts.isCallExpression(n) && ts.isPropertyAccessExpression(n.expression)) {
      const { expression: sol, name } = n.expression;
      const [ilk] = n.arguments;
      if ((name.text === 'err' || name.text === 'warn') && sol.getText() === 'toast' && ilk) bildir(n, ilk);
      if (name.text === 'catch') yakalama(ilk);
    }
    // `useToasts.getState().push({ tone: 'err', text })`; `push` ayrılmış da olabilir
    if (ts.isCallExpression(n) && /(^|\.)push$/.test(n.expression.getText()) && n.arguments[0] && ts.isObjectLiteralExpression(n.arguments[0])) {
      const ton = ozellik(n.arguments[0], 'tone')?.initializer;
      const yazi = ozellik(n.arguments[0], 'text')?.initializer;
      if (yazi && ton && /['"](err|warn)['"]/.test(ton.getText())) bildir(n, yazi);
    }
    // `c.json({ error }, 500)`, `json({ error }, 500)`
    if (ts.isCallExpression(n) && /(^|\.)json$/.test(n.expression.getText()) && n.arguments[1]?.getText() === '500' && ts.isObjectLiteralExpression(n.arguments[0]!) && !acik(n.arguments[0])) b.yanit++;
    if (ts.isNewExpression(n) && /HttpError$/.test(n.expression.getText()) && n.arguments?.[0]?.getText() === '500') {
      const ek = n.arguments[3];
      if (!ek || (ts.isObjectLiteralExpression(ek) && !acik(ek))) b.yanit++;
    }
    if (ts.isCatchClause(n) && n.block.statements.length === 0) b[yorumlu(n.block) ? 'yutulan' : 'sessiz']++;
    if ((ts.isJsxOpeningElement(n) || ts.isJsxSelfClosingElement(n)) && n.tagName.getText() === 'ErrorState') {
      const adlar = n.attributes.properties.map((p) => (ts.isJsxAttribute(p) ? p.name.getText() : '...'));
      if (!adlar.some((x) => x === 'error' || x === 'uyari' || x === '...')) b.ekran++;
    }
    ts.forEachChild(n, gez);
  };
  gez(sf);
  return b;
}

const KOK = process.cwd();
export function taramaSonucu(): Record<string, Bulgu> {
  const sonuc: Record<string, Bulgu> = {};
  for (const klasor of ['src', 'server', 'shared', 'api'])
    for (const d of readdirSync(join(KOK, klasor), { withFileTypes: true, recursive: true })) {
      if (!d.isFile() || !/\.tsx?$/.test(d.name)) continue;
      const tam = join(d.parentPath, d.name);
      const b = kaynagiTara(d.name, readFileSync(tam, 'utf8'));
      if (TURLER.some((t) => b[t])) sonuc[relative(KOK, tam).split(sep).join('/')] = b;
    }
  return Object.fromEntries(Object.entries(sonuc).sort(([a], [c]) => a.localeCompare(c)));
}
