import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { tr } from '@shared/dil';

/**
 * İlk personelin sonuç penceresi (docs/03-ENTEGRASYON.md §4d "Sonuç penceresi"). Gerçek kullanım başlayınca deneme durumu
 * yenilenir, "Deneme modu" kartı ve şeridi kalkar; pencere onlarla birlikte kapanmamalı ve şeritten açıldıysa "Gerçek
 * kullanım zaten başlamış" uyarısı çıkmamalı (12 Aralık 2026'ya dek ikisi de oluyordu: pencere bir an görünüp
 * kayboluyordu). Depoda DOM test kitaplığı yok: davranışı e2e/acilis.mjs gerçek tarayıcıda, iki yoldan dener; burada
 * yapının koşulları kaynakta sabitlenir.
 */
const root = join(__dirname, '..');
const read = (p: string) => readFileSync(join(root, p), 'utf8');
const src = read('src/components/admin/DenemeCard.tsx');

function between(from: string, to: string): string {
  const i = src.indexOf(from);
  const j = src.indexOf(to, i + from.length);
  expect(i, from).toBeGreaterThan(-1);
  expect(j, to).toBeGreaterThan(i);
  return src.slice(i, j);
}

describe('ilk personelin sonuç penceresi Tamam’a basılana dek durur', () => {
  it('sonuç pencerenin kendisinde: adım, kapının durumu ya da yenilenen deneme durumu onu sökmez', () => {
    const dialog = between('function FinishDialog(', '\nfunction PinAdimi(');
    expect(dialog).toContain('const [sonuc, setSonuc] = useState<IlkPersonelOzetiDTO | null>(null);');
    // Sonuç her adımdan önce çizilir; başlık da sonuçtan
    expect(dialog).toMatch(/\{sonuc \? \(\s*<IlkPersonelSonucu sonuc=\{sonuc\} footerEl=\{footerEl\} onClose=\{onClose\} \/>\s*\) : adim === 'yukleniyor' \?/);
    // Başlık ekranın dilinde sözlükten (KS34); Türkçesi eski metin
    expect(dialog).toMatch(/const baslik = sonuc\s*\? \{ title: t\('deneme\.basladi'\), subtitle: t\('deneme\.ilkPersonel'\) \}/);
    expect([tr['deneme.basladi'], tr['deneme.ilkPersonel']]).toEqual(['Gerçek kullanım başladı', 'Yönetim konsolundan gelen ilk personel']);
    // Sonuç gösterilirken kapı yeniden sorulmaz; pencereyi açana haber verilir
    // Korunan stok penceresi de sonucun yerine geçmez
    expect(dialog).toContain('const korunuyor = !sonuc && !!status.bitirilemez;');
    expect(dialog).toContain('const acilis = useAcilis(!status.finalizeOnly && !sonuc && !korunuyor);');
    expect(dialog).toMatch(/onSonuc=\{\(s\) => \{\s*setSonuc\(s\);\s*onBitti\(\);\s*\}\}/);
    // 3. adım sonucu kendinde tutmaz: pencereye verir, yoksa bugünkü gibi kapatır
    const pin = between('\nfunction PinAdimi(', '\n/** Bitince ilk personelin sonucu');
    expect(pin).toContain('if (r.ilkPersonel) onSonuc(r.ilkPersonel);\n      else onClose();');
    expect(pin).not.toContain('setSonuc(');
    expect(pin).not.toContain('<IlkPersonelSonucu');
  });

  it('şeridin penceresi: denemeyi kendisi bitirdiyse "zaten başlamış" uyarısıyla kapanmaz', () => {
    const launcher = between('export function DenemeFinishLauncher(', '\n/**\n * "Denemeyi bitir" penceresi');
    expect(launcher).toContain('const [bitti, setBitti] = useState(false);');
    expect(launcher).toContain("const blocked = !d || bitti ? null : d.liveSince != null ? t('deneme.zatenBasladi') : d.dayOpen && !d.bitirilemez ? dayOpenText : null;");
    expect(tr['deneme.zatenBasladi']).toBe('Gerçek kullanım zaten başlamış');
    expect(launcher).toContain('return d && !blocked ? <FinishDialog status={d} onClose={onClose} onBitti={() => setBitti(true)} /> : null;');
  });

  it('Ayarlar’daki kart: gerçek kullanım başlayınca kart kalkar, pencere aynı yerde çizilmeye devam eder', () => {
    const card = between('export function DenemeCard()', '\n/**\n * Yarım kalmış geçiş');
    expect(card).toContain('if (!d || (d.liveSince != null && !bitti)) return null;');
    // Pencere kartların dışında, tek yerde: kart (ya da yarım geçiş kartı) kalkınca pencere yeniden kurulmaz
    expect(card).toMatch(/\{d\.liveSince != null \? null : d\.finalizeOnly \? \(\s*<FinalizeCard status=\{d\} onOpen=\{\(\) => setOpen\(true\)\} \/>\s*\) : \(/);
    expect(card).toMatch(/<\/Card>\s*\)\}\s*\{open && <FinishDialog status=\{d\} onClose=\{close\} onBitti=\{\(\) => setBitti\(true\)\} \/>\}\s*<\/>/);
    expect(card.match(/<FinishDialog/g)?.length).toBe(1);
    // Yarım geçiş kartı kendi penceresini açmaz (açsaydı kartla birlikte sökülürdü)
    const finalize = between('\nfunction FinalizeCard(', '\n/**\n * Üstteki "Deneme modu" şeridinin');
    expect(finalize).not.toContain('<FinishDialog');
    expect(finalize).toContain('onClick={onOpen}');
  });

  it('uçtan uca akış koşucuya bağlı ve üç senaryonun altı adımını bekler', () => {
    const run = read('e2e/run.mjs');
    expect(run).toContain("import { runAcilis } from './acilis.mjs';");
    expect(run).toMatch(/kosar\('acilis'\)\) \{\s*const results = await runAcilis\(browser\);/);
    expect(run).toMatch(/Kasa açılışı: \$\{results\.length - failed\}\/\$\{results\.length\} geçti`\);\s*if \(failed \|\| results\.length < 6\) exitCode = 1;/);
    const akis = read('e2e/acilis.mjs');
    // Sahte panel sunucu testlerininkiyle aynı dosya; iki yolda da sonuç penceresinin durduğu denetlenir
    expect(akis).toContain("tsImport(join(ROOT, 'tests/sahte-ladmin.ts'), import.meta.url)");
    expect(akis.match(/await sonucDurur\(page, sonuc\);/g)?.length).toBe(2);
    expect(akis.match(/await step\(/g)?.length).toBe(6);
  });
});
