import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { ASISTAN_ORTAM, ORTAM_ETIKET } from '../shared/asistan';
import { aracCagrisi, baslangicIletisi, type Taslak, UZAKTAN_SISTEM_ISTEMI } from '../shared/asistan-istemci';
import { cevir, type Degerler, type DilAnahtari, en, tr } from '../shared/dil';
import { KASA_SISTEM_ISTEMI, kasaBaslangicIletisi } from '../shared/kasa-asistan';
import { SISTEM_ISTEMI } from '../api/_asistan-kurulum';

type Ceviri = (k: DilAnahtari, d?: Degerler) => string;
// Değişkenle: testlerin tsconfig'i (jsx yok) .tsx'i çözmeye kalkmaz
const KART = '../src/pages/kontrol/AsistanKarti';
const PANEL = '../src/pages/kontrol/AsistanPaneli';
const { gorusmeKunyesi, sureMetni } = (await import(/* @vite-ignore */ KART)) as { gorusmeKunyesi: (g: unknown, t?: Ceviri, dil?: 'tr' | 'en') => string; sureMetni: (sn: number, t?: Ceviri) => string };
const { taslakMetni } = (await import(/* @vite-ignore */ PANEL)) as { taslakMetni: (x: Taslak, t: Ceviri) => string };

/** Asistanın yanıt dili ve ekranları kişinin dilinde (K4); dili seçilmemiş kişide her ileti bugünküyle bayt bayt aynı */
const enT = (k: DilAnahtari, d?: Degerler) => cevir('en', k, d);
const trT = (k: DilAnahtari, d?: Degerler) => cevir('tr', k, d);
const ozet = (s: string) => createHash('sha256').update(s).digest('hex').slice(0, 16);
const istemi = (ileti: string) => (JSON.parse(ileti) as { conversation_config_override: { agent?: { prompt: { prompt: string } } } }).conversation_config_override.agent?.prompt.prompt;
const D = { isletme: 'Örnek İşletme', kullanici_rolu: 'Kasiyer' };

describe('asistanın yanıt dili', () => {
  it('Türkçede görüşme iletisi ve istemler değişmez', () => {
    expect(baslangicIletisi(D)).toBe(JSON.stringify({ type: 'conversation_initiation_client_data', conversation_config_override: { conversation: { text_only: true } }, dynamic_variables: D }));
    expect(baslangicIletisi(D, 'tr')).toBe(baslangicIletisi(D));
    expect(kasaBaslangicIletisi(D, 'tr')).toBe(kasaBaslangicIletisi(D));
    // Kasa istem göndermez (ajanda durur): yalnız metin ve değişkenler
    expect(kasaBaslangicIletisi(D)).toBe(JSON.stringify({ type: 'conversation_initiation_client_data', conversation_config_override: { conversation: { text_only: true } }, dynamic_variables: { ...D, yanit_dili: 'Türkçe' } }));
    // İki ajanın istemi: metin değişirse bilerek değişir (Uzaktan'ınki betikle, kasanınki karttaki "Güncelle" ile yazılır)
    expect(SISTEM_ISTEMI).toBe(UZAKTAN_SISTEM_ISTEMI);
    expect([ozet(SISTEM_ISTEMI), ozet(KASA_SISTEM_ISTEMI)]).toEqual(['2a7c42814ac8778c', 'b12c896e617f40c9']);
  });

  it('İngilizcede Uzaktan aynı istemi dil kuralıyla gönderir; kasada kural ajanın istemindedir, görüşme yalnız dili söyler', () => {
    const uzak = istemi(baslangicIletisi(D, 'en'))!;
    for (const s of [KASA_SISTEM_ISTEMI, uzak]) expect(s).toMatch(/YALNIZ sade Birleşik Krallık İngilizcesiyle/);
    expect(uzak).toContain('Örnek İşletme');
    expect(uzak).not.toContain('{{');
    expect(istemi(kasaBaslangicIletisi(D, 'en'))).toBeUndefined();
    expect(JSON.parse(kasaBaslangicIletisi(D, 'en')).dynamic_variables.yanit_dili).toBe('İngilizce');
    // İstemin andığı ekran adları sözlüktekilerle aynı
    for (const [anahtar, ad] of [['uzAsistan.uygula', 'Apply'], ['hesap.sekme.gecmis', 'History'], ['hesap.sekme.ekip', 'Staff'], ['kontrol.sekme.kasa', 'Till'], ['kontrol.sekme.menu', 'Menu']] as const) {
      expect(en[anahtar]).toBe(ad);
      expect(uzak).toContain(`"${ad}"`);
    }
  });

  it('kasa ve Uzaktan ekranın dilini gönderir', () => {
    expect(readFileSync('src/components/KasaAsistani.tsx', 'utf8')).toContain('kasaBaslangicIletisi(o.dinamikDegiskenler, guncel.current.dil)');
    expect(readFileSync('src/pages/kontrol/AsistanPaneli.tsx', 'utf8')).toContain('baslangicIletisi(o.dinamikDegiskenler, dil)');
    // Uzaktan'ın asistanı ve kartı hesabın dilinde (şubenin değil)
    expect(readFileSync('src/pages/kontrol/KontrolPage.tsx', 'utf8')).toMatch(/<HesapDilinde>\s*<AsistanPaneli/);
  });
});

describe('asistanın ekranları', () => {
  it('taslak kartı: Türkçesi taslağın özetiyle aynı, ürünün adı çevrilmez, komut dil taşımaz', () => {
    const menu = { urunler: [{ id: 'u1', ad: 'Çay', satista: true }, { id: 'u2', ad: 'Latte', satista: false }], secenekler: [] };
    const taslak = (ad: string, p: Record<string, unknown>): Taslak => {
      const r = aracCagrisi(ad, p, menu, true);
      if (r.tur !== 'taslak') throw new Error('taslak bekleniyordu');
      return r.taslak;
    };
    const hepsi = [taslak('tukendi_taslagi', { ad: 'çay', tur: 'urun', satista: false }), taslak('tukendi_taslagi', { ad: 'Latte', tur: 'urun', satista: true }), taslak('servis_modu_taslagi', { mod: 'self' })];
    for (const x of hepsi) {
      expect(taslakMetni(x, trT)).toBe(x.ozet);
      expect(JSON.stringify(x.veri)).not.toMatch(/"dil"/);
    }
    expect(hepsi.map((x) => taslakMetni(x, enT))).toEqual(['Sold out: Çay', 'Put back on sale: Latte', `Service mode: ${en['ayarlar.mod.self.ad']}`]);
  });

  it('kartın ortam adları ve görüşme künyesi', () => {
    for (const ad of ASISTAN_ORTAM) expect(tr[`asistanKarti.ortam.${ad}`]).toBe(ORTAM_ETIKET[ad]);
    expect([sureMetni(42), sureMetni(185), sureMetni(720)]).toEqual(['42 sn', '3 dk 5 sn', '12 dk']);
    expect([sureMetni(42, enT), sureMetni(185, enT), sureMetni(720, enT)]).toEqual(['42 sec', '3 min 5 sec', '12 min']);
    const g = { at: Date.UTC(2026, 11, 18, 9), baslangic: null, sureSn: 60, aracSayisi: 2, aracAdlari: [], hata: null, kanal: 'yazili' as const, ozet: null };
    expect(gorusmeKunyesi(g)).toBe('18 Ara 12:00 · 1 dk · Yazılı · 2 rapor okundu');
    expect(gorusmeKunyesi(g, enT, 'en')).toMatch(/^18 Dec,? 12:00 · 1 min · Written · 2 reports read$/);
  });

  it('İngilizcede Türkçe harf kalmaz', () => {
    const anahtarlar = (Object.keys(tr) as DilAnahtari[]).filter((k) => /^(uzAsistan|asistanKarti|asistanKurulum|asistan)\./.test(k));
    expect(anahtarlar.length).toBeGreaterThan(100);
    for (const k of anahtarlar) {
      expect(en[k], k).toBeTruthy();
      expect(en[k], k).not.toMatch(/[çğıöşüÇĞİÖŞÜ]/);
    }
  });
});
