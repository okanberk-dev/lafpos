import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { createElement, type FC } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';

/**
 * Türkiye kilidi, ekranlar (KP-5b; docs/09-KENYA-PERAKENDE.md §3.3 kural 1): elle yazılmış "₺" biçimleyiciye ve tabloya
 * geçerken para yazan ekran parçalarının HTML'i profili varsayılan kasada değişmez. Beklenen dosya
 * (tests/fixtures/para-ekran-tr.golden.json) değişiklikten ÖNCEKİ kodla üretildi; yalnız bilerek yeniden üretilir:
 * ASILPOS_GOLDEN=1 npx vitest run --project node tests/para-ekran-tr.test.ts
 */

const DOSYA = new URL('./fixtures/para-ekran-tr.golden.json', import.meta.url);
const URET = process.env.ASILPOS_GOLDEN === '1';

type Props = Record<string, unknown>;
const yukle = async <T,>(yol: string) => (await import(/* @vite-ignore */ yol)) as T;
const noop = () => undefined;

describe('Türkiye ekranlarının para yazan parçaları değişmez', () => {
  it('tuş takımı, yazılan tutar, sayım satırları, patron karosu ve dev rakam dosyayla aynı', async () => {
    const { TypedAmount } = await yukle<{ TypedAmount: FC<Props> }>('../src/pages/order/TypedAmount');
    const { Numpad } = await yukle<{ Numpad: FC<Props> }>('../src/components/ui/Numpad');
    const { BanknoteRows } = await yukle<{ BanknoteRows: FC<Props> }>('../src/pages/cash/CashCount');
    const { KpiTile, HeroNumber } = await yukle<{ KpiTile: FC<Props>; HeroNumber: FC<Props> }>('../src/pages/patron/KeelPanel');
    const { groupTyped } = await yukle<{ groupTyped: (s: string) => string }>('../src/lib/numpad');
    const html = (c: FC<Props>, props: Props) => renderToStaticMarkup(createElement(c, props));
    const cikti = {
      yazilan: ['', '0', '1250', '1250,5', '45.9', '1234567', '12,05'].map((text) => html(TypedAmount, { text })),
      gruplu: ['', '1250', '1250,5', '45.9', '1234567'].map(groupTyped),
      tusTakimi: [html(Numpad, { onKey: noop, decimal: true }), html(Numpad, { onKey: noop, doubleZero: true }), html(Numpad, { onKey: noop }), html(Numpad, { onKey: noop, decimal: true, size: 'md' })],
      sayim: [html(BanknoteRows, { banknotes: {}, onSet: noop }), html(BanknoteRows, { banknotes: { '20000': 3, '50': 2, '5': 1 }, onSet: noop })],
      karo: [html(KpiTile, { value: '₺1.240.660', label: 'Açık hesap', fit: '₺1.240.660' }), html(KpiTile, { value: '—', label: 'Ortalama sepet' })],
      devRakam: [123450, 0, 35700, 1245050, 100000000].map((k) => html(HeroNumber, { k, label: 'Bugünkü ciro' })),
    };
    const metin = `${JSON.stringify(cikti, null, 2)}\n`;
    if (URET || !existsSync(DOSYA)) writeFileSync(DOSYA, metin);
    expect(metin).toBe(readFileSync(DOSYA, 'utf8'));
  });
});
