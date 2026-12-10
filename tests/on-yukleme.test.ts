import { createElement } from 'react';
import { prerenderToNodeStream } from 'react-dom/static';
import { describe, expect, it } from 'vitest';
import { bostaCalistir, yuklenebilir } from '../src/lib/onYukleme';

/** Ekranın önden yüklenmesi (src/App.tsx): girişten sonra ana ekranın ve adisyonun parçası çizimden önce istenir */
describe('yuklenebilir: önden yüklenen ekran', () => {
  const metin = async (el: ReturnType<typeof createElement>) => {
    const { prelude } = await prerenderToNodeStream(el);
    let s = '';
    for await (const c of prelude) s += String(c);
    return s;
  };

  it('önden yükleme ve çizim aynı içe aktarımı kullanır: parça bir kez istenir', async () => {
    let istek = 0;
    const Ekran = yuklenebilir<{ ad: string }>(async () => {
      istek++;
      return { default: ({ ad }: { ad: string }) => createElement('p', null, `merhaba ${ad}`) };
    });
    Ekran.onYukle();
    Ekran.onYukle();
    expect(istek).toBe(1);
    expect(await metin(createElement(Ekran, { ad: 'kasa' }))).toContain('merhaba kasa');
    expect(istek).toBe(1);
  });

  it('çizilmeden önden yüklenmeyen ekran ilk çizimde istenir (eski davranış)', async () => {
    let istek = 0;
    const Ekran = yuklenebilir(async () => {
      istek++;
      return { default: () => createElement('p', null, 'salon') };
    });
    expect(istek).toBe(0);
    expect(await metin(createElement(Ekran))).toContain('salon');
    expect(istek).toBe(1);
  });

  it('parçası bulunamayan önden yükleme sahipsiz söz reddi bırakmaz (hata kaydına düşmez)', async () => {
    const reddedilen: unknown[] = [];
    const dinle = (e: unknown) => reddedilen.push(e);
    process.on('unhandledRejection', dinle);
    try {
      const Ekran = yuklenebilir<object>(() => Promise.reject(new Error('Failed to fetch dynamically imported module')));
      Ekran.onYukle();
      await new Promise((r) => setTimeout(r, 20));
      expect(reddedilen).toEqual([]);
    } finally {
      process.off('unhandledRejection', dinle);
    }
  });

  it('bostaCalistir boşta (ya da kısa bir gecikmeyle) bir kez çalıştırır, iptal edilince hiç', async () => {
    let n = 0;
    bostaCalistir(() => n++);
    const iptal = bostaCalistir(() => (n += 10));
    iptal();
    await new Promise((r) => setTimeout(r, 300));
    expect(n).toBe(1);
  });
});
