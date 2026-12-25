import { describe, expect, it } from 'vitest';
import { type DilAnahtari, en } from '@shared/dil';
import { etiketEn } from '@shared/dil/etiket';
import { ayarFarkiEtiketi } from '../src/lib/uzaktan-metni';

/**
 * İngilizce metnin yol gösterirken andığı ekran, menüde yazan adıyla anılır ("Admin › Fiscal POS"): bölümün adı sözlükte
 * değişince onu anan metinler de düzelir
 */
const bolumler = (Object.keys(en) as DilAnahtari[]).filter((k) => /^yonetim\.(bolum\.\w+\.ad|grup\.\w+)$/.test(k)).map((k) => en[k]!);
// Uzaktan yönetimin sekmesi (kasadaki bölüm değil)
// Mağazanın Stok bölümü menüde ekranının başlığıyla yazar (components/admin/sections.ts)
const STOK = en['stok.baslik']!;
const UZAKTAN_SEKMELERI = [en['hesap.sekme.erisim']!];

describe('metinlerin andığı ekran adları', () => {
  it('"Admin › …" ile anılan her bölüm Yönetim menüsündeki adıyla yazılı', () => {
    expect(bolumler.length).toBeGreaterThan(12);
    const adlar = [...bolumler, STOK, ...UZAKTAN_SEKMELERI];
    const yanlis = Object.entries({ ...en, ...etiketEn }).flatMap(([k, m]) => [...m!.matchAll(/Admin › (?!\{)(.{0,60})/g)].filter((x) => !adlar.some((ad) => x[1]!.startsWith(ad) && !/^\w/.test(x[1]!.slice(ad.length)))).map((x) => `${k}: ${x[1]}`));
    expect(yanlis).toEqual([]);
  });

  it('yazarkasa bölümü ve ayarı aynı adla; "Tümü"nün yol gösteren metni panelin adıyla', () => {
    const yazarkasa = en['yonetim.bolum.yazarkasa.ad']!;
    expect(en['indir.adim4.metin']).toContain(`Admin › ${yazarkasa}`);
    expect(ayarFarkiEtiketi({ key: 'okcProvider', etiket: 'okcProvider' }, 'en')).toBe(yazarkasa);
    expect(en['ayarFarki.neden.yazarkasa']).toContain(yazarkasa.replace('Fiscal', 'fiscal'));
    expect(en['tumu.sec.metin']).toContain(en['nav.patron.baslik']!);
    expect(Object.values(en).filter((m) => /fiscal terminal/i.test(m!))).toEqual([]);
  });
});
