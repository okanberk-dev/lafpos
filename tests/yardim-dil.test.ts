import { describe, expect, it } from 'vitest';
import { en, tr } from '@shared/dil';
import { ALL_PERMISSIONS, type Permission, ROLE_DEFAULTS } from '@shared/permissions';
import type { SubeProfili } from '@shared/profil';
import { TERIM_BOLUMLERI, terimlerBolumlu } from '@shared/terimler';
import { answerParts, answerText, FAQ_GROUPS, type FaqContext, faqFor, faqGrupAdi } from '../src/lib/faq';
import { FAQ_EN, KAFE_ADLARI } from '../src/lib/faq-en';

/** Yardım (sık sorulan sorular ve terimler) kişinin dilinde (K4): aynı kişiye iki dilde aynı sorular görünür */
const TURKCE = /[çğıöşüÇĞİÖŞÜ]/;
const MAGAZA = { v: 1, ulke: 'KE', isTuru: 'perakende', sektor: 'ev_yasam', paraBirimi: 'KES', yerel: 'en-KE', kesir: 2, dil: 'en', ozellikler: ['barkod'] } as unknown as SubeProfili;
const ctx = (perms: Iterable<Permission>, opts: Partial<FaqContext> = {}): FaqContext => {
  const set = new Set(perms);
  return { can: (p) => set.has(p), tips: false, bar: true, ...opts };
};
const SETLER = [...Object.values(ROLE_DEFAULTS), ...ALL_PERMISSIONS.map((p) => [p]), ...ALL_PERMISSIONS.map((p) => ALL_PERMISSIONS.filter((x) => x !== p))];
const BAGLAMLAR = SETLER.flatMap((p) => [ctx(p), ctx(p, { tips: true }), ctx(p, { bar: false }), ctx(p, { bar: false, profil: MAGAZA })]);

describe('sık sorulan soruların İngilizcesi', () => {
  it('her sorunun İngilizcesi var; aynı kişiye aynı sorular aynı sırayla', () => {
    const hepsi = new Set<string>();
    for (const c of BAGLAMLAR) {
      const ing = faqFor({ ...c, dil: 'en' });
      expect(ing.map((i) => [i.id, i.group])).toEqual(faqFor(c).map((i) => [i.id, i.group]));
      for (const i of ing) hepsi.add(i.id);
    }
    expect([...hepsi].sort()).toEqual(Object.keys(FAQ_EN).sort());
  });

  it('dil verilmezse ve Türkçede yanıt aynı', () => {
    for (const c of BAGLAMLAR) expect(faqFor({ ...c, dil: 'tr' })).toEqual(faqFor(c));
  });

  it('İngilizcede Türkçe harf, tutar ve kapanmamış etiket yok; soru ? ile, yanıt nokta ile biter', () => {
    for (const c of BAGLAMLAR) {
      for (const i of faqFor({ ...c, dil: 'en' })) {
        const metin = `${i.question} ${answerText(i.answer)}`;
        expect(metin, i.id).not.toMatch(TURKCE);
        expect(metin, i.id).not.toMatch(/₺|\[\[|\]\]|undefined| {2}/);
        expect(i.question, i.id).toMatch(/\?$/);
        expect(i.answer, i.id).toMatch(/[.)]$/);
      }
    }
  });

  it('yanıtın andığı her ad İngilizce ekranda var (sözlükte ya da çevirisi başka dilimde olan kafe adlarında)', () => {
    const adlar = new Set<string>([...Object.values(en), ...Object.values(KAFE_ADLARI)]);
    const eksik = new Set<string>();
    for (const c of BAGLAMLAR) for (const i of faqFor({ ...c, dil: 'en' })) for (const p of answerParts(i.answer)) if ('label' in p) for (const l of p.label) if (!adlar.has(l)) eksik.add(`${i.id}: ${l}`);
    expect([...eksik]).toEqual([]);
  });

  it('maliyet, kasa rakamı ve kafe konuları İngilizcede de yalnız görebilene', () => {
    for (const c of BAGLAMLAR) {
      const metin = faqFor({ ...c, dil: 'en' }).map((i) => `${i.question} ${answerText(i.answer)}`).join(' ');
      if (!c.can('rapor.maliyet')) expect(metin).not.toMatch(/\bprofit\b/i);
      if (!c.can('kasa.rakam') && !c.can('rapor.gor')) expect(metin).not.toMatch(/expected|Interim report \(X\)/i);
      if (c.profil) expect(metin).not.toMatch(/\bbar\b|meal card|Pavo|café/i);
    }
  });

  it('grup ve bölüm adları', () => {
    expect(FAQ_GROUPS.map((g) => faqGrupAdi(g, null))).toEqual(FAQ_GROUPS.map((g) => g.label));
    expect(FAQ_GROUPS.map((g) => faqGrupAdi(g, null, 'en'))).toEqual(['Day and till', 'Sales and payments', 'Bar and orders', 'Devices and internet', 'Staff, permissions and reports']);
    expect(faqGrupAdi(FAQ_GROUPS[2], MAGAZA, 'en')).toBe('Orders');
    expect(terimlerBolumlu().map((b) => b.ad)).toEqual([...TERIM_BOLUMLERI]);
    for (const b of terimlerBolumlu('en')) {
      expect(b.ad).not.toMatch(TURKCE);
      for (const x of b.terimler) expect(`${x.tanim.ad} ${x.tanim.aciklama}`, x.id).not.toMatch(TURKCE);
    }
    expect(tr['yardim.baslik']).toBe('Sık sorulan sorular');
  });
});
