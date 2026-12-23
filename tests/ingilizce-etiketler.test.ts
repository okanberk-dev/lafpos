import { describe, expect, it } from 'vitest';
import { type DilAnahtari, en, tr } from '@shared/dil';
import { magazaAnahtari } from '../src/lib/sunucu-metni';
import { terimsiz } from './dil-terimleri';

/**
 * İngilizce sözlüğün kendi içinde tutarlılığı (docs/10-DIL.md §5): bir metin ekrandaki düğmenin, alanın ya da sekmenin adını
 * anıyorsa ("Yönetim › Ödeme türleri › Tahsilat yolu", “Kurulumu yap”) o adın sözlükteki İngilizcesiyle anar; kişi okuduğu
 * adı ekranda bulur. Yanında: çift yazılmış sözcük yok, "Yönetim konsolu"nun tek karşılığı var, sayıyı anan metin bir için de doğru
 */
const hepsi = (Object.keys(tr) as DilAnahtari[]).filter((k) => en[k]);
/** Çevrilmeyen ürün adı, panelin kendi ekranı (Asil yönetim paneli › Kasa raporu) ve telefonun kendi menüsü: etiket değil */
const ETIKET_DEGIL = ['Uzaktan', 'Asil yönetim paneli › Kasa raporu', 'Paylaş › Ana Ekrana Ekle'];
const temizle = (s: string) => s.replaceAll('’', "'").toLocaleLowerCase('en');

/** Türkçe etiket → sözlükteki İngilizceleri (aynı ad iki yerde başka çevrilmiş olabilir) */
const etiketler = new Map<string, Set<string>>();
for (const k of hepsi) {
  const ad = tr[k];
  if (/[{}.:;]/.test(ad) || ad.length < 3 || ad.length > 45) continue;
  (etiketler.get(ad) ?? etiketler.set(ad, new Set()).get(ad)!).add(en[k]!);
}
/** Kafenin satış ekranındaki adlar (src/pages/order/OrderPage.tsx: işlemler menüsünün bölümü ve Müşteri ekranı penceresinin anahtarı) */
const SATIS_EKRANI: Record<string, string> = { Adisyon: 'Bill', 'Bu cihazdaki adisyonlar müşteri ekranına yansısın': 'Show bills from this device on the customer display' };
/** Yönetim › Ürünler'in Türkçe metinlerde geçen eski adı */
const ESKI_AD: Record<string, string> = { Menü: en['yonetim.bolum.menu.ad']! };
for (const [ad, karsilik] of [...Object.entries(SATIS_EKRANI), ...Object.entries(ESKI_AD)]) (etiketler.get(ad) ?? etiketler.set(ad, new Set()).get(ad)!).add(karsilik);
const adlar = [...etiketler.keys()].sort((a, b) => b.length - a.length);
/** Türkçe metin mağazada da kafenin adını anar, ekrandaki anahtar mağazanın kendi adıyla */
const MAGAZADA_AYRI_AD: Record<string, DilAnahtari> = { 'Bu cihazdaki adisyonlar müşteri ekranına yansısın': 'perakende.musteriEkraniYansit' };
const MAGAZANIN = /^magaza\.|Magaza$/;
/** AsilPOS Uzaktan'ın Kasa sekmesi kendi düğmesini kafedeki adıyla yazar */
const YALNIZ_KAFE = /^kontrol\./;
const SINIR = /^$|^[^\p{L}\p{N}]/u;

/** Metnin andığı etiketler: tırnak içindekiler ve "A › B" yolunun adımları (ek almış son adım da: "Ürünler’de") */
function anilanlar(ham: string): string[] {
  const metin = ETIKET_DEGIL.reduce((s, x) => s.replaceAll(x, ''), terimsiz(ham));
  const out = new Set<string>();
  for (const [, ad] of metin.matchAll(/[“"]([^”"“]+)[”"]/g)) if (etiketler.has(ad!)) out.add(ad!);
  for (const m of metin.matchAll(/ › /g)) {
    const once = metin.slice(0, m.index);
    const sonra = metin.slice(m.index + 3);
    const bas = adlar.find((a) => once.endsWith(a) && SINIR.test([...once.slice(0, -a.length)].at(-1) ?? ''));
    const son = adlar.find((a) => sonra.startsWith(a) && SINIR.test(sonra.slice(a.length, a.length + 1)));
    if (bas) out.add(bas);
    if (son) out.add(son);
  }
  return [...out];
}

describe('İngilizce metinler ekrandaki adı anar', () => {
  it('tırnak içindeki ad ve "A › B" yolunun her adımı sözlükteki İngilizcesiyle', () => {
    let sayi = 0;
    const eksik = hepsi.flatMap((k) =>
      anilanlar(tr[k]).flatMap((ad) => {
        sayi++;
        const metin = temizle(en[k]!);
        const karsiliklar = MAGAZADA_AYRI_AD[ad] && MAGAZANIN.test(k) ? [en[MAGAZADA_AYRI_AD[ad]!]!] : [...etiketler.get(ad)!];
        return karsiliklar.some((x) => metin.includes(temizle(x))) ? [] : [`${k}: ${ad} → ${karsiliklar.join(' | ')}: ${en[k]}`];
      }),
    );
    expect(sayi).toBeGreaterThan(200);
    expect(eksik).toEqual([]);
  });

  it('mağazada okunan metin adın mağazadaki hâlini anar (“Take the products from the website again”)', () => {
    const magazaAdlari = new Map<string, string[]>();
    for (const k of hepsi) if (k.startsWith('magaza.') && etiketler.has(tr[k])) magazaAdlari.set(tr[k], [...(magazaAdlari.get(tr[k]) ?? []), en[k]!]);
    expect(magazaAdlari.get(tr['kontrol.menuAdi.geri'])).toEqual([en['magaza.kontrol.menuAdi.geri']]);
    let sayi = 0;
    const eksik = hepsi.filter((k) => !YALNIZ_KAFE.test(k)).flatMap((k) =>
      anilanlar(tr[k]).flatMap((ad) => {
        const karsiliklar = magazaAdlari.get(ad);
        if (!karsiliklar) return [];
        sayi++;
        const metin = en[magazaAnahtari(k, true)]!;
        return karsiliklar.some((x) => temizle(metin).includes(temizle(x))) ? [] : [`${k}: ${ad} → ${karsiliklar.join(' | ')}: ${metin}`];
      }),
    );
    expect(sayi).toBeGreaterThan(3);
    expect(eksik).toEqual([]);
  });

  it('art arda iki kez yazılmış sözcük yok', () => {
    expect(hepsi.filter((k) => /(?<![\p{L}-])(\p{L}+) \1(?![\p{L}-])/iu.test(en[k]!)).map((k) => `${k}: ${en[k]}`)).toEqual([]);
  });

  it('"Yönetim konsolu" her yerde "management console"', () => {
    expect(hepsi.filter((k) => /admin console/i.test(en[k]!)).map((k) => `${k}: ${en[k]}`)).toEqual([]);
    expect(hepsi.filter((k) => /[Yy]önetim konsolu/.test(tr[k]) && !/management console/i.test(en[k]!)).map((k) => `${k}: ${en[k]}`)).toEqual([]);
  });

  it('yönetimin metinleri bir için de doğru: sayı çoğul addan önce gelmez ("1 products")', () => {
    const ONEKLER = ['entegre.', 'musteriEkraniAyar.', 'masaPlani.', 'secenek.', 'malGirisi.', 'paketPlatform.', 'yazarkasa.', 'genel.kurulum.', 'sunucu.', 'uyari.', 'magaza.'];
    // Değeri hep birden çok olanlar (sınırlar, alarmın eşiği, iki üründe duran kalem, birden çok yazıcı) ve sayı olmayanlar
    const COK = /\{(MUSTERI_GORSEL_\w+|BACKFILL_MAX_DAYS|enCok|kalem|late|kalemler|real|gun|gecen|dk|kisi|hedef)\}|^uyari\.(dakika|saniye|pinAg)$/;
    const ADLAR = 'products|items|names|days|lines|orders|bookings|images|seats|bills|sales|payments|changes|minutes|seconds|scans|codes|receipts|people|staff|devices|printers|apps|branches|tills|records|departments|tables|options|ingredients';
    const cogul = new RegExp(`\\{(\\w+)\\} (?:[a-z-]+ ){0,2}(?:${ADLAR})\\b`);
    const eksik = hepsi.filter((k) => ONEKLER.some((o) => k.startsWith(o)) && cogul.test(en[k]!) && !COK.test(k) && !COK.test(cogul.exec(en[k]!)![0]));
    expect(eksik.map((k) => `${k}: ${en[k]}`)).toEqual([]);
    expect(en['uyari.dakikaBir']).toBe('1 minute');
  });
});
