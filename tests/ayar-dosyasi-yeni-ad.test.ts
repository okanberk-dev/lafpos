import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { applyEnvEdits, readEnvText, writeEnvEdits } from '../server/lib/ayar-dosyasi';
import { ESKI_ENV_ONEKI as E } from '@shared/eski-adlar';
import { DOLU_OKUNAN_ADLAR, envDegeri, posEnv, posEnvDolu } from '@shared/pos-env';

/**
 * Ayarlar dosyası (ayarlar.env) yeni adla yazılır (13 Aralık 2026). Kurulu kasanın dosyası ad değişikliğinden önceki
 * adlarla durur: kasa dosyaya yazınca eski adlı satır yerinde yeni ada döner (sıra ve yorumlar korunur), iki ad birden
 * kalmaz. Okuma iki adla sürer. Değerler sahte
 */

const A = 'a'.repeat(40);
const B = 'b'.repeat(40);
const C = 'c'.repeat(40);
const lines = (text: string) => text.replace(/^﻿/, '').split(/\r?\n/);
const eskiSatirYok = (text: string) => lines(text).filter((l) => !l.trim().startsWith('#')).every((l) => !l.trim().startsWith(E));

describe('ayarlar dosyası yeni adla yazılır', () => {
  it('eski adlı satır yerinde yeni ada döner; sıra, yorumlar, BOM ve CRLF korunur', () => {
    const before = [
      '﻿# AsilPOS ayarları',
      `${E}PORT=4000`,
      `# ${E}CLOUD_URL=https://ornek.example`,
      `${E}CLOUD_URL=https://u.example`,
      'LAFMALIYET_URL=https://m.example',
      `${E}CLOUD_SECRET=${A}`,
      '# son',
      '',
    ].join('\r\n');
    const out = applyEnvEdits(before, { ASILPOS_CLOUD_SECRET: B });
    expect(out.split('\r\n')).toEqual([
      '﻿# AsilPOS ayarları',
      'ASILPOS_PORT=4000',
      `# ${E}CLOUD_URL=https://ornek.example`,
      'ASILPOS_CLOUD_URL=https://u.example',
      'LAFMALIYET_URL=https://m.example',
      `ASILPOS_CLOUD_SECRET=${B}`,
      '# son',
      '',
    ]);
    expect(eskiSatirYok(out)).toBe(true);
    // İkinci yazım dosyayı değiştirmez
    expect(applyEnvEdits(out, {})).toBe(out);
  });

  it('dosyada hiç olmayan kasa ayarı yeni adla eklenir; eski adla gelen değişiklik de yeni adla yazılır', () => {
    const out = applyEnvEdits('LAFMALIYET_URL=https://m.example\n', { ASILPOS_CLOUD_URL: 'https://u.example', [`${E}CLOUD_SECRET`]: A });
    expect(readEnvText(out)).toEqual({ LAFMALIYET_URL: 'https://m.example', ASILPOS_CLOUD_URL: 'https://u.example', ASILPOS_CLOUD_SECRET: A });
    // Örnek dosyanın eski adlı yorumlu satırının altına
    const ornek = applyEnvEdits(`# ${E}CLOUD_URL=\n# son\n`, { ASILPOS_CLOUD_URL: 'https://u.example' });
    expect(ornek).toBe(`# ${E}CLOUD_URL=\nASILPOS_CLOUD_URL=https://u.example\n# son\n`);
  });

  it('satırın biçimi korunur: baştaki boşluk, tırnak ve eşittir çevresi', () => {
    const out = applyEnvEdits(`  ${E}HOST = "0.0.0.0"\n${E}SESSION_HOURS=14\n`, { LAFMALIYET_URL: 'https://m.example' });
    expect(lines(out).slice(0, 2)).toEqual(['  ASILPOS_HOST = "0.0.0.0"', 'ASILPOS_SESSION_HOURS=14']);
  });

  it('adında $ işareti olan satır da harfi harfine yeni ada döner', () => {
    const out = applyEnvEdits(`${E}A$&B=1\n${E}C$'D=2\n`, {});
    expect(lines(out).slice(0, 2)).toEqual(['ASILPOS_A$&B=1', "ASILPOS_C$'D=2"]);
  });

  it('değişen ayar iki adla duruyorsa tek satır kalır, ilk satırın yerinde', () => {
    const out = applyEnvEdits(`${E}CLOUD_URL=https://a.example\n# arada\nASILPOS_CLOUD_URL=https://b.example\n`, { ASILPOS_CLOUD_URL: 'https://c.example' });
    expect(out).toBe('ASILPOS_CLOUD_URL=https://c.example\n# arada\n');
  });

  it('kaldırma iki adı da kaldırır', () => {
    const out = applyEnvEdits(`${E}CLOUD_URL=https://a.example\nASILPOS_PORT=4000\nASILPOS_CLOUD_URL=https://b.example\n${E}CLOUD_URL=https://c.example\n`, { ASILPOS_CLOUD_URL: null });
    expect(out).toBe('ASILPOS_PORT=4000\n');
    expect(applyEnvEdits(`${E}CLOUD_SECRET=${A}\n`, { [`${E}CLOUD_SECRET`]: null })).toBe('\n');
  });

  it('değişmeyen ayar iki adla duruyorsa bugün geçen değerle tek yeni adlı satır olur', () => {
    const before = [
      `${E}PORT=4100`,
      `${E}SECRET=${A}`,
      'ASILPOS_PORT=4200',
      'ASILPOS_SECRET=',
      `${E}CLOUD_URL=https://eski.example`,
      'ASILPOS_CLOUD_URL=',
      `${E}SESSION_HOURS=9`,
      `${E}SESSION_HOURS=10`,
      `ASILPOS_CLOUD_SUBE_SECRET=${B}`,
      `${E}CLOUD_SUBE_SECRET=${C}`,
      '',
    ].join('\n');
    const out = applyEnvEdits(before, { LAFMALIYET_URL: 'https://m.example' });
    expect(lines(out)).toEqual([
      'ASILPOS_PORT=4200',
      // Sunucu anahtarı boş yeni adla eskisine düşer (posEnvDolu): o değer kalır
      `ASILPOS_SECRET=${A}`,
      // Öbürlerinde tanımlı yeni ad geçer (posEnv), boş olsa da
      'ASILPOS_CLOUD_URL=',
      // Aynı ad iki kez: sonuncusu geçer
      'ASILPOS_SESSION_HOURS=10',
      `ASILPOS_CLOUD_SUBE_SECRET=${B}`,
      '',
      '# Yönetim › Bağlantı bilgileri',
      'LAFMALIYET_URL=https://m.example',
      '',
    ]);
    // Okuyanların gördüğü değer değişmez
    const once = readEnvText(before);
    const sonra = readEnvText(out);
    for (const ad of ['PORT', 'CLOUD_URL', 'SESSION_HOURS', 'CLOUD_SUBE_SECRET']) expect(posEnv(sonra, ad)).toBe(posEnv(once, ad));
    expect(posEnvDolu(sonra, 'SECRET')).toBe(posEnvDolu(once, 'SECRET'));
    expect(envDegeri(sonra, 'ASILPOS_CLOUD_URL')).toBe(envDegeri(once, 'ASILPOS_CLOUD_URL'));
    expect(eskiSatirYok(out)).toBe(true);
  });

  it('okuma iki adla sürer: yalnız eski, yalnız yeni, ikisi birden (yeni geçer)', () => {
    expect(posEnv(readEnvText(`${E}CLOUD_URL=https://e.example\n`), 'CLOUD_URL')).toBe('https://e.example');
    expect(posEnv(readEnvText('ASILPOS_CLOUD_URL=https://y.example\n'), 'CLOUD_URL')).toBe('https://y.example');
    expect(posEnv(readEnvText(`${E}CLOUD_URL=https://e.example\nASILPOS_CLOUD_URL=https://y.example\n`), 'CLOUD_URL')).toBe('https://y.example');
    expect(envDegeri(readEnvText(`${E}CLOUD_URL=https://e.example\n`), 'ASILPOS_CLOUD_URL')).toBe('https://e.example');
  });
});

describe('dosyaya yazım: _ONCEKI satırları da yeni adla, yazım bütün', () => {
  const dir = mkdtempSync(join(tmpdir(), 'asilpos-ayar-yeni-ad-'));
  afterAll(() => rmSync(dir, { recursive: true, force: true }));

  it('eski adlı dosyada anahtar değişince önceki değer yeni adlı _ONCEKI satırına; eski adlı _ONCEKI yerinde yeni ada döner', () => {
    const file = join(dir, 'ayarlar.env');
    writeFileSync(file, `# kasa\n${E}CLOUD_URL=https://u.example\n${E}CLOUD_SECRET_ONCEKI=${C}\n${E}CLOUD_SECRET=${A}\n# son\n`);
    writeEnvEdits({ path: file, restart: 'elle' }, { ASILPOS_CLOUD_SECRET: B });
    const text = readFileSync(file, 'utf8');
    expect(lines(text)).toEqual(['# kasa', 'ASILPOS_CLOUD_URL=https://u.example', `ASILPOS_CLOUD_SECRET_ONCEKI=${A}`, `ASILPOS_CLOUD_SECRET=${B}`, '# son', '']);
    // Geçici dosya kalmaz (önce geçici dosya, sonra yerine)
    expect(readdirSync(dir)).toEqual(['ayarlar.env']);
  });

  it('_ONCEKI yoksa yeni adla eklenir, eski adlı dosyada da', () => {
    const file = join(dir, 'ikinci.env');
    writeFileSync(file, `${E}CLOUD_SUBE_SECRET=${A}\n`);
    writeEnvEdits({ path: file, restart: 'elle' }, { [`${E}CLOUD_SUBE_SECRET`]: B });
    expect(readEnvText(readFileSync(file, 'utf8'))).toEqual({ ASILPOS_CLOUD_SUBE_SECRET: B, ASILPOS_CLOUD_SUBE_SECRET_ONCEKI: A });
    expect(eskiSatirYok(readFileSync(file, 'utf8'))).toBe(true);
  });
});

describe('boş yeni adı eskisine düşen ayarlar', () => {
  it('sunucunun posEnvDolu ile okuduğu adlar tam DOLU_OKUNAN_ADLAR (ayarlar dosyası iki adı aynı kuralla birleştirir)', () => {
    const root = resolve(__dirname, '..');
    const files = (d: string): string[] =>
      readdirSync(join(root, d), { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? files(join(d, e.name)) : /\.tsx?$/.test(e.name) ? [join(d, e.name)] : []));
    const adlar = new Set<string>();
    for (const f of ['server', 'shared'].flatMap(files)) {
      for (const m of readFileSync(join(root, f), 'utf8').matchAll(/posEnvDolu\([^,]+,\s*'([A-Z0-9_]+)'\)/g)) adlar.add(m[1]!);
    }
    expect([...adlar].sort()).toEqual([...DOLU_OKUNAN_ADLAR].sort());
  });
});
