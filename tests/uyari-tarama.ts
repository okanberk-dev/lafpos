import { readdirSync, readFileSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import ts from 'typescript';

/**
 * Kaynağı kodsuz ve sessiz uyarı için tarar (tests/uyari-kodlari.test.ts; sayımlar tests/uyari-kalan.ts):
 * - `bildirim`: sabit metinli `toast.err` (nedeni `errorMessage`den gelmeyen, kod da taşımayan)
 * - `ekran`: `ErrorState`in hatası verilmemiş çizimi (kodu ve Kopyala'sı olmaz)
 * - `sessiz`: içi bomboş `catch` ve sonucu atılan `.catch(() => undefined)`; nedeni yazılmış (`catch { /* … *\/ }`) sayılmaz
 * - `muaf`: `// uyari-kodsuz: form` ile bilerek ayrılmış bildirim (kişinin düzelteceği form hatası)
 */
export interface Bulgu {
  bildirim: number;
  ekran: number;
  sessiz: number;
  muaf: number;
}

/** Nedeni ya da kodu taşıyan metin kurucular */
const NEDENLI = /\b(errorMessage|kodluMetin|sinifMetni|ekranHatasi|bekleyenRedMetni|hataMetni)\s*\(/;
const MUAF = /\/\/\s*uyari-kodsuz: form\b/;

export function kaynagiTara(dosya: string, metin: string): Bulgu {
  const b: Bulgu = { bildirim: 0, ekran: 0, sessiz: 0, muaf: 0 };
  const sf = ts.createSourceFile(dosya, metin, ts.ScriptTarget.Latest, true, dosya.endsWith('x') ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
  const satirlar = metin.split('\n');
  const satir = (n: ts.Node) => sf.getLineAndCharacterOfPosition(n.getStart()).line;
  const bosDeger = (f: ts.Expression | undefined): boolean =>
    !!f && ts.isArrowFunction(f) && (ts.isBlock(f.body) ? f.body.statements.length === 0 && !/\/[/*]/.test(f.body.getText()) : ['undefined', 'void 0'].includes(f.body.getText()));
  const sabitMetin = (n: ts.Node): boolean => ts.isStringLiteralLike(n) || ts.isTemplateExpression(n) || !!ts.forEachChild(n, (c) => sabitMetin(c) || undefined);
  const gez = (n: ts.Node) => {
    if (ts.isCallExpression(n) && ts.isPropertyAccessExpression(n.expression)) {
      const { expression: sol, name } = n.expression;
      if (name.text === 'err' && sol.getText() === 'toast' && n.arguments[0]) {
        const a = n.arguments[0];
        if (sabitMetin(a) && !NEDENLI.test(a.getText())) {
          const s = satir(n);
          if (MUAF.test(satirlar[s] ?? '') || MUAF.test(satirlar[s - 1] ?? '')) b.muaf++;
          else b.bildirim++;
        }
      }
      if (name.text === 'catch' && bosDeger(n.arguments[0])) b.sessiz++;
    }
    if (ts.isCatchClause(n) && n.block.statements.length === 0 && !/\/[/*]/.test(n.block.getText())) b.sessiz++;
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
  for (const klasor of ['src', 'server'])
    for (const d of readdirSync(join(KOK, klasor), { withFileTypes: true, recursive: true })) {
      if (!d.isFile() || !/\.tsx?$/.test(d.name)) continue;
      const tam = join(d.parentPath, d.name);
      const b = kaynagiTara(d.name, readFileSync(tam, 'utf8'));
      if (b.bildirim || b.ekran || b.sessiz || b.muaf) sonuc[relative(KOK, tam).split(sep).join('/')] = b;
    }
  return Object.fromEntries(Object.entries(sonuc).sort(([a], [c]) => a.localeCompare(c)));
}
