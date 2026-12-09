import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import ts from 'typescript';
import { describe, expect, it } from 'vitest';
import { HISTORY_DAY_LABEL, HISTORY_SOURCE } from '@shared/gecmis';

/**
 * MK4-a (sahibin 1 Aralık 2026 isteği: "Hâlâ Uzaktan yönetimde ModPOS ile ilgili uyarılar çıkıyor, onları da kaldır; ModPOS
 * ile ilgili verileri al ve tamamını kaldır"): kasada ve AsilPOS Uzaktan'da kullanıcıya giden hiçbir metinde "ModPOS" geçmez.
 * Koruma kodun sözdizimi ağacını okur: yalnız dizgiler (tırnaklı, şablon ve JSX metni) taranır; yorumlar ve iç tanımlayıcılar
 * (`modposTick`, `MODPOS_KEY`, `ModposStatus`) serbesttir. Dizgi olarak kalanların hepsi aşağıdaki açık ve gerekçeli izin
 * listesindedir: veri değeri, depolama anahtarı, uç yolu ya da günlük satırı; hiçbiri ekrana, yanıt iletisine ya da denetim
 * kaydına çıkmaz. Listeye yeni satır eklemek bilerek yapılan bir karardır.
 */
const ROOT = join(__dirname, '..');
const DIRS = ['src', 'api', 'shared', 'server'];

interface Izin {
  dosya: string;
  /** Dizginin tam metni (şablonda yalnız o parça) */
  metin: string;
  neden: string;
}

const IZIN: Izin[] = [
  { dosya: 'shared/gecmis.ts', metin: 'ModPOS', neden: 'HISTORY_SOURCE: lafmaliyet günlerinin veri değeri (`kaynak`); eski kasa ve Uzaktan aynı değeri tanır, hiçbir ekran yazmaz' },
  { dosya: 'shared/gecmis.ts', metin: 'lafmaliyet.modpos', neden: 'MODPOS_KEY: sync_state anahtarı (uyumluluk)' },
  { dosya: 'shared/eski-adlar.ts', metin: 'modpos-uyari.txt', neden: 'eski sürümün kurulum klasöründe bıraktığı dosyanın adı (temizlik listesi)' },
  { dosya: 'server/routes/sync.ts', metin: '/lafmaliyet/modpos/pull', neden: 'eski kasa ve Uzaktan çağırabilir; uç kalır, arayüz çağırmaz' },
  { dosya: 'shared/profil-ekranlari.ts', metin: '/sync/lafmaliyet/modpos/*', neden: 'şube profilinin uç kapısı: yukarıdaki ucun yolu (KP-12; makine okur, ekrana çıkmaz)' },
  { dosya: 'server/sync/modpos.ts', metin: '/api/panel/pos/modpos-gunler', neden: 'Asil yönetim panelinin uç yolu (uyumluluk)' },
  { dosya: 'server/sync/modpos.ts', metin: 'lafmaliyet.modpos.haber', neden: 'sync_state anahtarı' },
  { dosya: 'server/sync/modpos.ts', metin: 'lafmaliyet.modpos.oto', neden: 'sync_state anahtarı' },
  { dosya: 'server/sync/modpos.ts', metin: 'lafmaliyet_modpos', neden: 'HttpError kodu (makine okur, ekrana çıkmaz)' },
  { dosya: 'server/sync/modpos.ts', metin: 'sync.lafmaliyet_modpos', neden: 'denetim kaydının eylem kodu (iletisi sade: "AsilPOS öncesi günler")' },
  { dosya: 'server/sync/modpos.ts', metin: 'lafmaliyet.modpos', neden: 'olay yayınının türü (arayüz dinler, metin değil)' },
];

function dosyalar(dir: string, out: string[] = []): string[] {
  for (const ad of readdirSync(dir)) {
    const p = join(dir, ad);
    if (statSync(p).isDirectory()) dosyalar(p, out);
    else if (/\.(ts|tsx)$/.test(ad)) out.push(p);
  }
  return out;
}

const MODPOS = /mod\s?pos/i;

/** Dosyadaki dizgilerden "ModPOS" geçenler (günlük çağrıları ve modül yolları hariç) */
function bulKod(dosya: string, kod: string): string[] {
  const sf = ts.createSourceFile(dosya, kod, ts.ScriptTarget.Latest, true, dosya.endsWith('x') ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
  const bulunan: string[] = [];
  const gunluk = (n: ts.Node) => {
    for (let p: ts.Node | undefined = n.parent; p; p = p.parent) if (ts.isCallExpression(p) && /^console\./.test(p.expression.getText(sf))) return true;
    return false;
  };
  const yol = (n: ts.Node) => {
    const p = n.parent;
    return p && (ts.isImportDeclaration(p) || ts.isExportDeclaration(p) || ts.isLiteralTypeNode(p) || (ts.isCallExpression(p) && p.expression.kind === ts.SyntaxKind.ImportKeyword));
  };
  const gez = (n: ts.Node) => {
    const metin =
      ts.isStringLiteral(n) || ts.isNoSubstitutionTemplateLiteral(n) || ts.isTemplateHead(n) || ts.isTemplateMiddle(n) || ts.isTemplateTail(n) || ts.isJsxText(n) ? n.text : null;
    if (metin !== null && MODPOS.test(metin) && !gunluk(n) && !yol(n)) bulunan.push(metin);
    n.forEachChild(gez);
  };
  gez(sf);
  return bulunan;
}
const bul = (dosya: string) => bulKod(dosya, readFileSync(dosya, 'utf8'));

describe('"ModPOS" kullanıcıya giden hiçbir metinde geçmez (MK4-a)', () => {
  const hepsi = DIRS.flatMap((d) => dosyalar(join(ROOT, d))).map((f) => ({ dosya: relative(ROOT, f), metinler: bul(f) }));

  it('src, api, shared ve server dizgilerinde yalnız izin listesindeki iç adlar kalır', () => {
    const fazla: string[] = [];
    for (const { dosya, metinler } of hepsi) for (const m of metinler) if (!IZIN.some((i) => i.dosya === dosya && i.metin === m)) fazla.push(`${dosya}: ${m}`);
    expect(fazla).toEqual([]);
  });

  it('izin listesi şişmez: her satır gerekçeli ve gerçekten kullanılıyor', () => {
    for (const i of IZIN) {
      expect(i.neden.length, `${i.dosya} ${i.metin}`).toBeGreaterThan(10);
      expect(hepsi.find((h) => h.dosya === i.dosya)?.metinler, `${i.dosya} ${i.metin} artık yok: listeden çıkarın`).toContain(i.metin);
    }
  });

  it('tarayıcı kendini sınar: JSX metni, tırnaklı ve şablon dizgi yakalanır; yorum, tanımlayıcı, günlük ve modül yolu yakalanmaz', () => {
    const kod = [
      'import { modposTick } from "./sync/modpos";',
      '// ModPOS yorumu',
      'const MODPOS_KEY = 1; const modposStatus = 2;',
      'console.warn("ModPOS günlüğü");',
      'const a = <p>ModPOS günleri</p>;',
      'const b = `ModPOS ${1} ve ModPOS`;',
      'const c = "modpos";',
    ].join('\n');
    expect(bulKod('ornek.tsx', kod)).toEqual(['ModPOS günleri', 'ModPOS ', ' ve ModPOS', 'modpos']);
  });

  it('geçmiş günün ekrandaki adı sade; veri değeri ve eski uçlar aynen kalır (uyumluluk)', () => {
    expect(HISTORY_DAY_LABEL).toBe('AsilPOS öncesi');
    expect(HISTORY_DAY_LABEL).not.toMatch(MODPOS);
    // Eski kasanın ittiği ve lafmaliyet'in verdiği kaynak değeri değişmez; yalnız görüntüleme katmanı onu yazmaz
    expect(HISTORY_SOURCE).toBe('ModPOS');
    const rapor = readFileSync(join(ROOT, 'src/pages/reports/ReportsPage.tsx'), 'utf8');
    expect(rapor).not.toMatch(/\{[^{}]*\.kaynak[^{}]*\}/);
    expect(rapor).not.toMatch(/\.zText/);
    const sunucu = readFileSync(join(ROOT, 'server/routes/sync.ts'), 'utf8');
    expect(sunucu).toContain("'/lafmaliyet/modpos/pull'");
  });
});
