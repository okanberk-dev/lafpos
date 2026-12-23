import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { type DilAnahtari, en, tr } from '@shared/dil';
import { MAGAZA_PROFILI } from '../scripts/olcum/katalog';
import { adimMetni, type KurulumAdimi } from '../src/lib/kurulum-adimlari';
import { type Harness, PINS, startApp } from './harness';

/**
 * Genel bakış'taki Kurulum kartı ekranın dilinde (docs/10-DIL.md): sunucu adımları Türkçe yazar, yanıt değişmez; istemci
 * adın ve ayrıntının karşılığını sözlükten bulur. Mağazada ayrıntılar mağazanın sözüyle (adisyon ve masa sözü yok)
 */
const TURKCE_HARF = /[çğıöşüÇĞİÖŞÜ]/;
const KAFE_SOZU = /\b(bill|table|floor|menu|bar|kitchen)\b/i;

let h: Harness;
beforeAll(async () => {
  h = await startApp();
  await h.login('patron', PINS.patron);
}, 60_000);
afterAll(() => h?.cleanup());

const adimlar = async () => (await h.ok<{ steps: KurulumAdimi[] }>('patron', 'GET', '/admin/kurulum')).steps;

describe('Kurulum kartının dili', () => {
  it('sunucunun yazabileceği her ayrıntı sözlükte: `genel.kurulum.metin.` Türkçesi kaynağın aynısı', () => {
    const kaynak = readFileSync(join(__dirname, '../server/services/kurulum.ts'), 'utf8');
    const govde = kaynak.slice(kaynak.indexOf('const steps: SetupStep[]'), kaynak.indexOf('// Şube profilinin kapısı'));
    // Düz yazılmış her ad ve ayrıntı (kalıplılar sayı ve model taşır, aşağıda gerçek yanıttan)
    const metinler = [...govde.matchAll(/[?:] '([A-ZÇĞİÖŞÜ][^'\n]+)'/g)].map((m) => m[1]!);
    const parcalar = (Object.keys(tr) as DilAnahtari[]).filter((k) => k.startsWith('genel.kurulum.metin.') || k.startsWith('genel.kurulum.ad.')).flatMap((k) => tr[k].split(/\{\w+\}| · /)).map((x) => x.trim()).filter(Boolean);
    for (const p of parcalar) expect(kaynak, p).toContain(p);
    expect(metinler.length).toBeGreaterThan(15);
    for (const m of metinler) expect(parcalar, m).toContain(m);
  });

  it('Türkçe ekranda sunucunun metni olduğu gibi', async () => {
    for (const s of await adimlar()) expect(adimMetni(s, 'tr', true)).toEqual({ title: s.title, detail: s.detail });
  });

  it('kafede İngilizce: her adımın adı ve ayrıntısı çevrilir, sayı korunur', async () => {
    const l = await adimlar();
    expect(l.map((s) => s.key)).toEqual(['menu', 'masa', 'personel', 'fis', 'pavo', 'deneme', 'gercek']);
    for (const s of l) {
      const m = adimMetni(s, 'en', true);
      expect(`${m.title} ${m.detail}`, s.key).not.toMatch(TURKCE_HARF);
      expect([m.title === s.title && s.key !== 'menu', m.detail === s.detail], s.key).toEqual([false, false]);
      expect(m.detail.match(/\d+/g), s.key).toEqual(s.detail.match(/\d+/g));
    }
    expect(adimMetni({ key: 'pavo', title: 'Yazarkasa', detail: 'Token kablolu kuruldu · X30TR', done: true, to: '' }, 'en', true).detail).toBe('Token over cable set up · X30TR');
  });

  it('mağazada: ürünler, personel, fiş, deneme satışı, canlı kullanım; adisyon ve masa sözü geçmez', async () => {
    const { profilHaber } = await import('../server/sync/panel-profil');
    expect(['uygulandi', 'ayni']).toContain(profilHaber(MAGAZA_PROFILI));
    const l = await adimlar();
    expect(l.map((s) => s.key)).toEqual(['menu', 'personel', 'fis', 'deneme', 'gercek']);
    const m = l.map((s) => adimMetni(s, 'en', false));
    expect(m.slice(1).map((x) => x.title)).toEqual(['Staff and PINs', 'Receipt printing', 'Trial sale', 'Start live use']);
    for (const x of m.slice(1)) expect(`${x.title} ${x.detail}`).not.toMatch(TURKCE_HARF);
    for (const x of m.slice(1)) expect(`${x.title} ${x.detail}`).not.toMatch(KAFE_SOZU);
    const yazici = { key: 'fis', title: 'Fiş yazdırma', done: false, to: '/satis' };
    expect(adimMetni({ ...yazici, detail: 'Hesap yazdırıldı' }, 'en', false).detail).toBe('Receipt printed');
    expect(adimMetni({ key: 'menu', title: 'Menü', detail: '12 ürün', done: true, to: '' }, 'en', false)).toEqual({ title: 'Products', detail: 'Products: 12' });
    for (const k of (Object.keys(tr) as DilAnahtari[]).filter((x) => x.startsWith('genel.kurulum.magaza.'))) expect(en[k], k).not.toMatch(KAFE_SOZU);
  });

  it('bilinmeyen adım ve metin olduğu gibi kalır', () => {
    expect(adimMetni({ key: 'yeni', title: 'Yeni adım', detail: 'Yeni metin', done: false, to: '' }, 'en', true)).toEqual({ title: 'Yeni adım', detail: 'Yeni metin' });
  });
});
