import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { yaziLisansi } from '../vite.config';

/**
 * Etiketin harfleri Inter'in ana hatlarıdır (shared/etiket-yazi.ts). SIL Open Font License yazı tipiyle birlikte lisansın da
 * verilmesini ister; derleme kaynaktaki bildirimi sildiği için metin kasa paketinde ve arayüzde ayrı dosyadır
 */
const kok = join(__dirname, '..');
const lisans = readFileSync(join(kok, 'shared/etiket-yazi.OFL.txt'), 'utf8');
const gecici = mkdtempSync(join(tmpdir(), 'asilpos-lisans-'));
afterAll(() => rmSync(gecici, { recursive: true, force: true }));

describe('yazı tipinin lisansı', () => {
  it('metin telif satırıyla eksiksiz', () => {
    expect(lisans).toMatch(/Copyright .*Inter Project Authors/);
    expect(lisans).toContain('SIL OPEN FONT LICENSE Version 1.1');
  });

  it('kasa paketinin içinde', async () => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const { stageApp } = (await import(/* @vite-ignore */ join(kok, 'scripts/kasa/windows/kurulum/paket.mjs'))) as any;
    const webDir = join(gecici, 'web');
    mkdirSync(webDir);
    writeFileSync(join(webDir, 'index.html'), '');
    await stageApp({ appDir: join(gecici, 'app'), webDir, build: 1, commit: 'x' });
    expect(readFileSync(join(gecici, 'app/lisanslar/Inter-OFL.txt'), 'utf8')).toBe(lisans);
  }, 30_000);

  it('arayüzün derlemesinde', () => {
    const p = yaziLisansi();
    const cikan: unknown[] = [];
    (p.configResolved as (c: unknown) => void)({ root: kok });
    (p.generateBundle as unknown as (this: unknown) => void).call({ emitFile: (f: unknown) => cikan.push(f) });
    expect(cikan).toEqual([{ type: 'asset', fileName: 'lisanslar/Inter-OFL.txt', source: lisans }]);
  });
});
