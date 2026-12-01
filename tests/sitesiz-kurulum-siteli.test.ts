import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { type Harness, startApp } from './harness';

/**
 * Sitesiz kurulumun dokunmadıkları (DS-2): siteli şubenin (Tuzla, Marina; `site: true`) ve eski panelin (alan yok)
 * kurulum yanıtından sonra kasa bugünkü tohumla aynen kalır: ürün, kategori, seçenek grubu, bölüm, masa ve karaoke satır
 * satır aynı, kip `site`, işletme adı L'Affogato.
 */

let h: Harness;
beforeAll(async () => {
  h = await startApp({}, { branch: null });
});
afterAll(() => h.cleanup());

async function anlik() {
  const { db, schema } = await import('../server/db/client');
  const ids = (rows: { id: string }[]) => rows.map((r) => r.id).sort();
  return {
    urunler: ids(db.select().from(schema.products).all()),
    kategoriler: ids(db.select().from(schema.categories).all()),
    gruplar: ids(db.select().from(schema.optionGroups).all()),
    bolumler: ids(db.select().from(schema.sections).all()),
    masalar: ids(db.select().from(schema.tables).all()),
  };
}

describe('siteli ve eski panelin kurulum yanıtı', () => {
  it.each([
    ['siteli şube (site: true, kip site)', { site: true, kip: 'site' }],
    ['siteli şube panel kipinde (site: true, kip panel): geçiş bugünkü yoldan', { site: true, kip: 'panel' }],
    ['eski panel (alan yok)', {}],
    ['tanınmayan değer ("false" metni)', { site: 'false' }],
  ])('%s: tohum aynen kalır', async (_ad, alanlar) => {
    const once = await anlik();
    const { readRedeemAnswer, kurulumuUygula } = await import('../server/sync/kurulum-kodu');
    const answer = readRedeemAnswer({ ok: true, sube: { id: 'tuzla', ad: 'Tuzla' }, baglanti: {}, ...alanlar })!;
    expect(answer.site === false).toBe(false);
    kurulumuUygula(answer, Date.now());
    expect(await anlik()).toEqual(once);
    const { panelMenuKaydiKipi } = await import('../server/sync/panel-menu');
    expect(panelMenuKaydiKipi()).toBe('site');
    const { getSettings } = await import('../server/lib/settings');
    expect(getSettings()).toMatchObject({ branchId: 'tuzla', businessName: "L'Affogato" });
    const { sitesizDurumu } = await import('../server/sync/sitesiz-kurulum');
    expect(sitesizDurumu()).toBeNull();
  });

  it('yanıtın DS-1 alanları okunur; tanınmayan değer düşer', async () => {
    const { readRedeemAnswer } = await import('../server/sync/kurulum-kodu');
    const base = { ok: true, sube: { id: 'moda', ad: 'Moda' }, baglanti: {} };
    expect(readRedeemAnswer({ ...base, site: false, kip: 'panel' })).toMatchObject({ site: false, kip: 'panel' });
    const eski = readRedeemAnswer(base)!;
    expect('site' in eski || 'kip' in eski).toBe(false);
    const bozuk = readRedeemAnswer({ ...base, site: 0, kip: 'bilinmeyen' })!;
    expect('site' in bozuk || 'kip' in bozuk).toBe(false);
  });
});
