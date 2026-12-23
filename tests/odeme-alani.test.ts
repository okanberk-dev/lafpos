import { describe, expect, it } from 'vitest';
import { cevir } from '@shared/dil';
import type { SubeProfili } from '@shared/profil';
import { cariKartta, turunAlani, ZFIELD_OF } from '../src/lib/odeme-alani';

/** Yönetim › Ödeme türleri: türün Kasa raporundaki alanı (mağazada veresiye kart cirosu sayılmaz; kafede kural bugünkü gibi) */
const TURLER = Object.keys(ZFIELD_OF) as (keyof typeof ZFIELD_OF)[];

describe('tür değişince alan', () => {
  it('mağazada elle seçilmemiş alan yeni türün alanına geçer (bütün türler)', () => {
    for (const eski of TURLER) for (const yeni of TURLER) expect(turunAlani(yeni, { kind: eski, zField: ZFIELD_OF[eski] }, true), `${eski} > ${yeni}`).toBe(ZFIELD_OF[yeni]);
    expect(turunAlani('cari', { kind: 'kart', zField: 'card' }, true)).toBe('other');
  });

  it('elle seçilen alan kalır; nakit ve mobil para kendi alanına zorlanır', () => {
    expect(turunAlani('cari', { kind: 'kart', zField: 'other' }, true)).toBe('other');
    expect(turunAlani('kart', { kind: 'havale', zField: 'card' }, true)).toBe('card');
    expect(turunAlani('havale', { kind: 'diger', zField: 'card' }, true)).toBe('card');
    expect(turunAlani('nakit', { kind: 'havale', zField: 'card' }, true)).toBe('cash');
    expect(turunAlani('mobil', { kind: 'havale', zField: 'card' }, true)).toBe('other');
  });

  it('kafede alan bugünkü gibi kalır', () => {
    expect(turunAlani('cari', { kind: 'kart', zField: 'card' }, false)).toBe('card');
    expect(turunAlani('kart', { kind: 'nakit', zField: 'cash' }, false)).toBe('card');
    expect(turunAlani('nakit', { kind: 'yemek', zField: 'meal_card' }, false)).toBe('cash');
  });

  it('veresiye türü kart alanındaysa yalnız mağazada uyarır', () => {
    expect(cariKartta({ kind: 'cari', zField: 'card' }, true)).toBe(true);
    expect(cariKartta({ kind: 'cari', zField: 'other' }, true)).toBe(false);
    expect(cariKartta({ kind: 'kart', zField: 'card' }, true)).toBe(false);
    expect(cariKartta({ kind: 'cari', zField: 'card' }, false)).toBe(false);
    expect(cevir('en', 'odemeTurleri.cariKart')).toBe('Sales on account would be counted as card sales. Choose Other');
    expect(cevir('en', 'musteriler.cariKapali')).toBe('Selling on account is off. Turn it on in Admin › Payment methods');
  });
});

describe('yeni kurulum', () => {
  it('İngilizce mağazada veresiye türü kapalı ve doğru alanla hazır; Türkçe mağazada ve kafede eklenmez', async () => {
    const { onAyarOdemeTurleri } = await import('../server/sync/sitesiz-kurulum');
    const p = (x: Partial<SubeProfili>) => ({ v: 1, ulke: 'KE', isTuru: 'perakende', dil: 'en', ...x }) as SubeProfili;
    expect(onAyarOdemeTurleri(p({})).at(-1)).toMatchObject({ name: 'On account', kind: 'cari', zField: 'other', active: false, sort: 9 });
    expect(onAyarOdemeTurleri(p({ ulke: 'TR', dil: 'tr' })).some((m) => m.kind === 'cari')).toBe(false);
    expect(onAyarOdemeTurleri(p({ isTuru: 'kafe' })).some((m) => m.kind === 'cari')).toBe(false);
  });
});
