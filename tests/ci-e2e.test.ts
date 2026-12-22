// CI uçtan uca taramayı paralel parçalara böler (.github/workflows/ci.yml › e2e). Parçalar birlikte bütün bölümleri ve
// bütün ekran boyutlarını birer kez koşmalı: yeni bölüm ya da boyut CI'da sessizce koşulmadan kalmasın.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const oku = (yol: string) => readFileSync(new URL(`../${yol}`, import.meta.url), 'utf8');

/** `const AD = { … };` içindeki anahtarlar (iki boşluk girintili) */
const anahtarlar = (kaynak: string, ad: string) => {
  const govde = new RegExp(`export const ${ad} = \\{\\n([\\s\\S]*?)\\n\\};`).exec(kaynak)?.[1] ?? '';
  return [...govde.matchAll(/^  '?([a-z-]+)'?: \{/gm)].map((m) => m[1]);
};

describe("CI'daki e2e parçaları", () => {
  const ci = oku('.github/workflows/ci.yml');
  const parcalar = [...ci.matchAll(/secenek: --only=(\S+)(?: --viewports=(\S+))?$/gm)].map((m) => ({ bolumler: m[1].split(','), boyutlar: m[2]?.split(',') ?? [] }));
  const kosucu = oku('e2e/run.mjs');
  const bolumler = [...(/const BOLUMLER = \[(.*)\]/.exec(kosucu)?.[1] ?? '').matchAll(/'([a-z]+)'/g)].map((m) => m[1]);

  it('BOLUMLER listesi koşucunun gerçekten koştuğu bölümler', () => {
    expect(bolumler.length).toBeGreaterThan(5);
    expect([...kosucu.matchAll(/kosar\('([a-z]+)'\)/g)].map((m) => m[1]).sort()).toEqual([...bolumler].sort());
  });

  it('tarama dışındaki her bölüm tek parçada', () => {
    const kosan = parcalar.flatMap((p) => p.bolumler).filter((b) => b !== 'tarama');
    expect(kosan.sort()).toEqual(bolumler.filter((b) => b !== 'tarama').sort());
  });

  it('tarama her ekran boyutunu birer kez açar', () => {
    const lib = oku('e2e/lib.mjs');
    const hepsi = [...anahtarlar(lib, 'VIEWPORTS'), ...anahtarlar(lib, 'KASA_VIEWPORTS')];
    expect(hepsi.length).toBeGreaterThan(5);
    expect(lib).toContain('export const SWEEP_VIEWPORTS = { ...VIEWPORTS, ...KASA_VIEWPORTS };');
    for (const p of parcalar) expect(p.boyutlar.length > 0).toBe(p.bolumler.includes('tarama'));
    expect(parcalar.flatMap((p) => p.boyutlar).sort()).toEqual(hepsi.sort());
  });

  it('CI parçanın seçeneklerini koşucuya geçirir', () => {
    expect(ci).toContain('npm run e2e -- ${{ matrix.secenek }}');
  });
});
