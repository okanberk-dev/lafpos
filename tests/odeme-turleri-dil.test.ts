import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { type DilAnahtari, en, tr } from '@shared/dil';

/**
 * Yönetim › Ödeme türleri İngilizce (KS27, KP-33c): ekranın metinleri sözlükten (`odemeTurleri.*`; işlem kodu ayarı
 * KP-18'den `islemKodu.ayar.*`). Türkçesi eski sabit metnin harfi harfine aynısı, İngilizcesinde Türkçe yok; tür ve alan
 * adları yalnız gösterimde (kayıtta `nakit`, `cash`… durur). Türkçe kasanın çizimi önceki sürümle bayt bayt aynı (geçici
 * aynılık koşusu, PR'da); İngilizce mağazanın ekranı ve M-Pesa ile kartın "Required" ayarı tarayıcıda
 * (`e2e/perakende.mjs` `yonetimIngilizce`)
 */
const root = join(__dirname, '..');
const read = (p: string) => readFileSync(join(root, p), 'utf8');
const TURKCE_HARF = /[çğıöşüÇĞİÖŞÜ]/;

/** Eski ekranın metinleri (PaymentsAdmin, KS27 öncesi): sözlüğün Türkçesi bunların aynısı */
const ESKI: [DilAnahtari, string][] = [
  ['odemeTurleri.tur.nakit', 'Nakit'],
  ['odemeTurleri.tur.kart', 'Kredi kartı'],
  ['odemeTurleri.tur.yemek', 'Yemek kartı'],
  ['odemeTurleri.tur.havale', 'Havale / EFT'],
  ['odemeTurleri.tur.cari', 'Açık hesap'],
  ['odemeTurleri.tur.online', 'Yemek platformu'],
  ['odemeTurleri.tur.diger', 'Diğer'],
  ['odemeTurleri.tur.mobil', 'Mobil para'],
  ['odemeTurleri.alan.cash', 'Nakit'],
  ['odemeTurleri.alan.card', 'Kredi kartı'],
  ['odemeTurleri.alan.mealCard', 'Yemek kartı'],
  ['odemeTurleri.alan.online', 'Online'],
  ['odemeTurleri.alan.other', 'Diğer'],
  ['odemeTurleri.yol.onay', 'Kasada onayla alınır (“Ödemeyi aldığınıza emin misiniz?”)'],
  ['odemeTurleri.yol.gonderKapali', 'Kasada onayla alınır; “Ödemeyi alınca cihaza gönder” kapalı: ödeme AsilPOS’a yazılır, fiş yazarkasadan ayrıca kesilir'],
  ['odemeTurleri.yol.bilgiFisi', 'Kasada onayla alınır; yazarkasa yalnız bilgi fişini keser'],
  ['odemeTurleri.yol.ayriFis', 'Kasada onayla alınır; ödeme AsilPOS’a yazılır, fiş yazarkasadan ayrıca kesilir'],
  ['odemeTurleri.yol.hariciNot', 'Para telefondaki üye işyeri uygulamasından alınır. Kasada Öde’ye basınca “Ödemeyi aldığınıza emin misiniz?” sorulur; onaylanınca ödeme alınmış sayılır, vazgeçilirse alınmaz. Yazarkasada kart işlemi başlamaz, cihaz yalnız fişi keser (kesemiyorsa ödeme AsilPOS’a yazılır, fiş cihazdan ayrıca kesilir). Gün sonunda uygulamanın günlük toplamı girilir'],
  ['odemeTurleri.yol.cihazNot', 'Kasada seçilince ödeme yazarkasa POS’a gider, cihaz bu kartın uygulamasını açar (Pavo’da eşlenen ödeme aracı, Token kabloluda kartın operatörü; Yönetim › Yazarkasa POS › Yemek kartları cihazda). Gün sonunda slip toplamı girilir'],
  ['odemeTurleri.adGerekli', 'Ad gerekli'],
  ['odemeTurleri.kaydedildi', '{ad} kaydedildi'],
  ['odemeTurleri.etkinlestirildi', '{ad} etkinleştirildi'],
  ['odemeTurleri.kapatildi', '{ad} kapatıldı'],
  ['odemeTurleri.geriAl', 'Geri al'],
  ['odemeTurleri.telefondanAliniyor', '{ad} telefondan alınıyor: kasada onayla alınır, yazarkasada kart işlemi başlamaz'],
  ['odemeTurleri.postanAliniyor', '{ad} POS’tan alınıyor: ödeme yazarkasa POS’a gider'],
  ['odemeTurleri.sutun.tur', 'Ödeme türü'],
  ['odemeTurleri.sutun.alan', 'Asil paneli alanı'],
  ['odemeTurleri.sutun.kanal', 'Komisyon kanalı'],
  ['odemeTurleri.sutun.yol', 'Tahsilat yolu'],
  ['odemeTurleri.sutun.sira', 'Sıra'],
  ['odemeTurleri.sutun.durum', 'Durum'],
  ['odemeTurleri.yok', 'Yok'],
  ['odemeTurleri.etkin', 'Etkin'],
  ['odemeTurleri.kapali', 'Kapalı'],
  ['odemeTurleri.yolEtiketi', '{ad} tahsilat yolu'],
  ['odemeTurleri.aciklama', 'Her tür, varsa {terim} ve Asil yönetim panelinin Kasa raporunda bir alana bağlanır'],
  ['odemeTurleri.komisyonKanalina', 'komisyon kanalına'],
  ['odemeTurleri.turEkle', 'Tür ekle'],
  ['odemeTurleri.alinamadi', 'Ödeme türleri alınamadı'],
  ['odemeTurleri.meta.alan', 'Asil paneli: {alan}'],
  ['odemeTurleri.meta.kanal', 'Komisyon: {kanal}'],
  ['odemeTurleri.meta.yol', 'Tahsilat: {yol}'],
  ['odemeTurleri.meta.kod', '{ayar}: {deger}'],
  ['odemeTurleri.eylemler', '{ad} eylemleri'],
  ['odemeTurleri.duzenle', 'Düzenle'],
  ['odemeTurleri.postanAl', 'POS’tan al'],
  ['odemeTurleri.telefondanAl', 'Telefondan al'],
  ['odemeTurleri.kapat', 'Kapat'],
  ['odemeTurleri.etkinlestir', 'Etkinleştir'],
  ['odemeTurleri.bos.baslik', 'Ödeme türü yok'],
  ['odemeTurleri.bos.ipucu', 'Kasada her tür bir ödeme düğmesi olur; nakit ve kredi kartıyla başlayın'],
  ['odemeTurleri.tekil', 'Ödeme türü'],
  ['odemeTurleri.yeni', 'Yeni ödeme türü'],
  ['odemeTurleri.altBaslik', 'Kasada ödeme düğmesi, Z’de bir satır, Asil yönetim panelinde bir alan'],
  ['odemeTurleri.kaydet', 'Kaydet'],
  ['odemeTurleri.kasaDugmesi', 'Kasa düğmesi'],
  ['odemeTurleri.form.ad', 'Ad'],
  ['odemeTurleri.form.adOrnek', 'Ör. Multinet'],
  // Yalnız Türkçe dışındaki ekranda, hazır türün adında görünür
  ['odemeTurleri.form.adGorunen', 'İngilizce ekranlarda “{ad}” diye görünür'],
  ['odemeTurleri.form.tur', 'Tür'],
  ['odemeTurleri.form.sira', 'Sıra'],
  ['odemeTurleri.form.siraIpucu', 'küçük olan önce'],
  ['odemeTurleri.form.renk', 'Renk'],
  ['odemeTurleri.form.renkIpucu', 'kasadaki düğme'],
  ['odemeTurleri.tahsilatYolu', 'Tahsilat yolu'],
  ['odemeTurleri.raporBaslik', 'Asil yönetim panelinin Kasa raporu'],
  ['odemeTurleri.form.alan', 'Asil paneli alanı'],
  ['odemeTurleri.form.kanal', 'Komisyon kanalı'],
  // Mağazanın uyarısı (veresiye türü kart alanında)
  ['odemeTurleri.cariKart', 'Cari satış kart satışı sayılır. Diğer seçin'],
];

describe('sözlük', () => {
  it('Türkçe değerler eski metnin aynısı; anahtarların hepsi listede', () => {
    for (const [k, v] of ESKI) expect(tr[k], k).toBe(v);
    expect(Object.keys(tr).filter((k) => k.startsWith('odemeTurleri.')).sort()).toEqual(ESKI.map(([k]) => k).sort());
  });

  it('her anahtarın İngilizcesi var, Türkçe harf yok, yer tutucular aynı', () => {
    const yt = (x: string) => [...x.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();
    for (const [k] of ESKI) {
      expect(en[k], k).toBeTruthy();
      expect(en[k]!, k).not.toMatch(TURKCE_HARF);
      expect(yt(en[k]!), k).toEqual(yt(tr[k]));
    }
    // İşlem kodu ayarının seçenekleri (KP-18) İngilizcede de: M-Pesa ve kartın "Zorunlu"su "Required"
    expect(en['islemKodu.ayar.zorunlu']).toBe('Required');
  });
});

describe('ekran', () => {
  const kod = read('src/pages/admin/PaymentsAdmin.tsx');

  it('kayıtta anahtar durur: tür ve alan adları yalnız seçeneğin metninde', () => {
    expect(kod).toContain('<option key={k} value={k}>\n                        {kindName(tt, k)}');
    expect(kod).toContain('{zFieldName(tt, k)}');
    expect(kod).not.toMatch(/const (KIND|ZFIELD): /);
  });

  it('açıklamanın terimi Türkçede Terim, başka dilde düz metin', () => {
    expect(kod).toMatch(/dil === VARSAYILAN_DIL \? <Terim ad="komisyon kanalı">\{tt\('odemeTurleri\.komisyonKanalina'\)\}<\/Terim> : tt\('odemeTurleri\.komisyonKanalina'\)/);
    const [bas, son] = tr['odemeTurleri.aciklama'].split('{terim}');
    expect(`${bas}${tr['odemeTurleri.komisyonKanalina']}${son}`).toBe('Her tür, varsa komisyon kanalına ve Asil yönetim panelinin Kasa raporunda bir alana bağlanır');
    expect(en['odemeTurleri.aciklama']!.split('{terim}')).toHaveLength(2);
  });

  it('kaynakta yorum dışında Türkçe metin kalmadı (terimin sözlük adı dışında)', () => {
    const satirlar = kod
      .replace(/\{\/\*[\s\S]*?\*\/\}/g, '')
      .replace(/\/\*[\s\S]*?\*\//g, '')
      .split('\n')
      .map((l) => l.replace(/(^|[^:'"`])\/\/.*$/, '$1').replace('ad="komisyon kanalı"', ''))
      .filter((l) => TURKCE_HARF.test(l));
    expect(satirlar).toEqual([]);
  });
});
