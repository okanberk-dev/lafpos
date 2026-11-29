import { describe, expect, it } from 'vitest';
import { ALL_PERMISSIONS, PERMISSIONS } from '@shared/permissions';
import { SETTING_LABEL } from '@shared/settings-labels';
import { type FaqContext, faqFor } from '../src/lib/faq';

/**
 * Panelin adı (plan M-A2, 30 Kas 2026): görünen metinde "Asil yönetim paneli", dar yerde "Asil paneli". "lafmaliyet" ve
 * "ladmin" kod adı, ortam değişkeni (LAFMALIYET_URL) ve kayıt değeri olarak kalır, ekranda yazmaz; program başka
 * işletmelere de satılır. Ekranların bütününü e2e taraması denetler (e2e/lib.mjs `oldNameTexts`); burada yetki ve ayar
 * adları ile SSS
 */
const ESKI = /(?<![\w./@-])(lafmaliyet|ladmin)(?![\w-]|\.\w)/i;

describe('Asil yönetim paneli adı', () => {
  it('yetki ve ayar adlarında eski ad yok', () => {
    for (const [k, v] of Object.entries(PERMISSIONS)) expect(v, k).not.toMatch(ESKI);
    for (const [k, v] of Object.entries(SETTING_LABEL)) expect(v, k).not.toMatch(ESKI);
    expect(PERMISSIONS['senkron.yonet']).toBe('Site ve Asil yönetim paneli bağlantısı');
  });

  it('SSS soru ve yanıtlarında eski ad yok (her yetkiyle)', () => {
    const all = new Set(ALL_PERMISSIONS);
    const ctxs: FaqContext[] = [true, false].map((full) => ({ can: (p) => full && all.has(p), tips: true, bar: true }));
    const items = ctxs.flatMap(faqFor);
    expect(items.length).toBeGreaterThan(10);
    for (const it of items) {
      expect(it.question, it.id).not.toMatch(ESKI);
      expect(it.answer, it.id).not.toMatch(ESKI);
    }
    expect(items.find((i) => i.id === 'lafmaliyet')?.question).toBe('Asil yönetim paneline ne gider?');
  });
});
