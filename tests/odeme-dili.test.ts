import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { cevir, type DilAnahtari, en, tr } from '@shared/dil';

/**
 * Ödeme penceresinin mağazada görünen metinleri sözlükte (KS08; KP-32/3): tutar ve kalem seçimi, nakit (verilen, para
 * üstü, eksik), kart ve M-Pesa, açık hesap, alınan ödemeler ve ödeme iptali. Türkçesi eski metnin harfi harfine aynısı
 * (değerler doldurulmuş hâliyle karşılaştırılır); İngilizcesi her anahtarda var. Kafe yolları (hesap bölme ve paylar, yemek
 * kartı, bahşiş, yazarkasa, ciro dışı kapanış) da sözlükte (tests/kafe-satis-dil.test.ts). Tarayıcıda
 * e2e/perakende.mjs `odemeIngilizce`
 */
const root = join(__dirname, '..');
/** Kaynağın kodu: blok yorumları (JSX'tekiler dahil) ve yalnız yorum olan satırlar çıkar */
const kod = (p: string) =>
  readFileSync(join(root, p), 'utf8')
    .replace(/\{?\/\*[\s\S]*?\*\/\}?/g, '')
    .replace(/^\s*\/\/.*$/gm, '');
const PENCERE = 'src/pages/order/PaymentModal.tsx';

/** Anahtar, örnek değerler ve eski ekranın (KS08 öncesi PaymentModal.tsx) aynı değerlerle çizdiği metin */
const ESKI: [DilAnahtari, Record<string, string | number> | undefined, string][] = [
  ['odeme.baslik', { ad: '#12' }, 'Ödeme · #12'],
  ['odeme.altBaslik', { toplam: '₺250,00' }, 'Toplam ₺250,00'],
  ['odeme.altBaslikOdenen', { toplam: '₺250,00', odenen: '₺100,00' }, 'Toplam ₺250,00 · ödenen ₺100,00'],
  ['odeme.yol', undefined, 'Ödeme yolu'],
  ['odeme.yol.tutar', undefined, 'Tutar'],
  ['odeme.yol.kalem', undefined, 'Kalem seç'],
  ['odeme.alinacakTutar', undefined, 'Alınacak tutar'],
  ['odeme.alinacakTutarDeger', { deger: '250' }, 'Alınacak tutar: 250'],
  ['odeme.odenecekKalemler', undefined, 'Ödenecek kalemler'],
  ['odeme.kalan', undefined, 'Kalan'],
  ['odeme.kalandanFazla', { tutar: '₺150,00' }, 'Kalandan fazla: en çok ₺150,00 alınır'],
  ['odeme.kalemKalmadi', undefined, 'Ödenecek kalem kalmadı'],
  ['odeme.kalemAdet', { adet: 2, tutar: '₺90,00' }, '2 adet · ₺90,00'],
  ['odeme.kalemAdedi', { ad: 'Latte' }, 'Latte adedi'],
  ['odeme.secilen', undefined, 'Seçilen'],
  ['odeme.tur', undefined, 'Ödeme türü'],
  ['odeme.grup.diger', undefined, 'Diğer'],
  ['odeme.acikHesap.bakiye', { once: '₺0,00', sonra: '₺90,00' }, 'açık hesap ₺0,00 → ₺90,00'],
  ['odeme.acikHesap.sinir', { sinir: '₺500,00' }, 'sınır ₺500,00'],
  ['odeme.acikHesap.asiliyor', undefined, 'aşılıyor, yazılamaz'],
  ['odeme.musteriEkle', undefined, 'Müşteri ekle'],
  ['odeme.verilen', undefined, 'Verilen'],
  ['odeme.verilenDeger', { deger: '0' }, 'Verilen nakit: 0'],
  ['odeme.tam', undefined, 'Tam'],
  ['odeme.tamami', undefined, 'Tamamı'],
  ['odeme.yarisi', undefined, 'Yarısı'],
  ['odeme.adim.sinirAsiliyor', undefined, 'Açık hesap sınırı aşılıyor'],
  ['odeme.adim.kalemSecin', undefined, 'Ödenecek kalemleri seçin'],
  ['odeme.adim.tutarGirin', undefined, 'Tutar girin'],
  ['odeme.adim.turSecin', undefined, 'Ödeme türü seçin'],
  ['odeme.al', { tutar: '₺250,00', tur: 'Nakit' }, '₺250,00 Nakit al'],
  ['odeme.acikHesabaYaz', { tutar: '₺250,00' }, '₺250,00 açık hesaba yaz'],
  ['odeme.eksik', undefined, 'Eksik'],
  ['odeme.alindiBildirim', { tutar: '₺100,00', tur: 'Kredi kartı' }, '₺100,00 alındı · Kredi kartı'],
  ['odeme.acikHesabaYazildi', { tutar: '₺100,00' }, '₺100,00 açık hesaba yazıldı'],
  ['odeme.alinanlar', undefined, 'Alınan ödemeler'],
  ['odeme.iptalEt', undefined, 'Ödemeyi iptal et'],
  ['odeme.iptal.baslik', undefined, 'Ödeme iptali'],
  ['odeme.iptal.govde', { odeme: 'Nakit · ₺100,00' }, 'Nakit · ₺100,00. İptal denetim kaydına yazılır'],
  ['odeme.iptal.neden', undefined, 'Neden'],
  ['odeme.iptal.ornek', undefined, 'Ör. yanlış tutar girildi'],
  ['odeme.iptal.gerekli', undefined, 'İptal nedenini yazın'],
  ['odeme.iptal.bildirim', undefined, 'Ödeme iptal edildi'],
];

describe('ödeme penceresinin metinleri (KS08)', () => {
  it('Türkçesi eski metnin harfi harfine aynısı', () => {
    for (const [k, d, eski] of ESKI) expect(cevir('tr', k, d), k).toBe(eski);
  });

  it('bütün odeme.* anahtarları denetlenir ve İngilizcesi var; İngilizcede Türkçe harf yok', () => {
    const anahtarlar = Object.keys(tr).filter((k) => k.startsWith('odeme.'));
    expect(anahtarlar).toEqual(expect.arrayContaining(ESKI.map(([k]) => k)));
    for (const k of anahtarlar) {
      const v = en[k as DilAnahtari];
      expect(v, k).toBeTruthy();
      // Resmi terim ayraçta özgün adıyla kalır: "information slip (bilgi fişi)"
      expect(v!.replace(/ \((?:bilgi|mali) fişi?\)/g, ''), k).not.toMatch(/[çğıöşüÇĞİÖŞÜ]/);
    }
  });

  it('pencerenin kullandığı her anahtar sözlükte ve İngilizcesi var', () => {
    const kullanilan = new Set([...kod(PENCERE).matchAll(/\btt\('([\w.]+)'/g)].map((m) => m[1]));
    for (const k of ESKI.map(([a]) => a)) expect(kullanilan.has(k), `${k} pencerede kullanılmıyor`).toBe(true);
    for (const k of kullanilan) {
      expect(Object.hasOwn(tr, k), `${k} tr.ts'te yok`).toBe(true);
      expect(en[k as DilAnahtari], `${k} en.ts'te yok`).toBeTruthy();
    }
  });

  it('kalem satırında kısalan adın ipucu yalnız mağazada; kafenin çizimi bayt bayt aynı (inceleme)', () => {
    const k = kod(PENCERE);
    expect(k).toMatch(/<span className="block truncate text-sm font-medium text-ink" title=\{magaza \? cesitliAd\(i\.name, i\.nitelikOzeti\) : undefined\}>/);
    expect(k).not.toMatch(/title=\{(i\.name|cesitliAd\()/);
  });

  it('Türkçe metin pencerenin kaynağında kalmadı, kafe yollarında da', () => {
    const k = kod(PENCERE);
    for (const s of [
      '`Ödeme · ',
      '`Toplam ',
      "label=\"Ödeme yolu\"",
      "label: 'Tutar'",
      "label: 'Kalem seç'",
      "'Alınacak tutar'",
      'Alınacak tutar: ',
      "'Ödenecek kalemler'",
      'Kalandan fazla',
      'Ödenecek kalem kalmadı',
      ' adet · ',
      ' adedi`',
      '<span>Seçilen</span>',
      "label: 'Diğer'",
      'açık hesap {tl',
      '>Müşteri ekle<',
      'Verilen nakit',
      "'Açık hesap sınırı aşılıyor'",
      "'Ödenecek kalemleri seçin'",
      "'Tutar girin'",
      "'Ödeme türü seçin'",
      '} al`',
      'açık hesaba yaz`',
      'Alınan ödemeler',
      'Ödemeyi iptal et',
      "'Ödeme iptali'",
      'İptal denetim kaydına yazılır',
      "'Ör. yanlış tutar girildi'",
      "'İptal nedenini yazın'",
      "'Ödeme iptal edildi'",
    ])
      expect(k, s).not.toContain(s);
    for (const s of ['Ödeme türü', 'Verilen', 'Tamamı', 'Yarısı', 'Eksik']) expect(k, s).not.toMatch(new RegExp(`>\\s*${s}\\s*<`));
    // Kafe yolları da: hesap bölme, yemek kartı grubu, ciro dışı kapanış, yazarkasa
    for (const s of ['Kaç kişiye bölünsün?', "label: 'Yemek kartı'", 'Ciro dışı kapat', 'Başka yoldan aldım']) expect(k, s).not.toContain(s);
  });
});
