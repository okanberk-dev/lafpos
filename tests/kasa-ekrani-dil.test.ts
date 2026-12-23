import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { createElement, type FC } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it } from 'vitest';
import { cevir, type DilAnahtari, en, tr } from '@shared/dil';
import { paraAyarla, parseTL, tl, tlPlain } from '@shared/money';
import { fmtDateLong, fmtDateShort, staleBandParts, staleDayMessage, staleDayParts } from '@shared/time';
import { openingSourceText } from '../src/lib/lafmaliyet';
import { groupTyped, tusMetni } from '../src/lib/numpad';

/**
 * Kasa ekranı İngilizce (KS11): günü aç, gün yeniden açma, kasa hareketleri (harcama, teslim, giriş), açılış nakdinin
 * düzeltmesi, kasayı devret ve vardiya devirleri, geçmiş günler ve föy penceresi sözlükten; gün ve ay adları dile göre.
 * Türkçe çıktı eski metnin harfi harfine aynısı. Gün sonu akışı, sayım, gün sonu özeti ve Z ekranı bu testin dışında
 */
const root = join(__dirname, '..');
const read = (p: string) => readFileSync(join(root, p), 'utf8');
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const load = (p: string): Promise<any> => import(/* @vite-ignore */ join(root, p));
const { useDil } = (await load('src/lib/dil.ts')) as { useDil: { setState: (s: { dil: string }) => void } };

const DOSYALAR = ['src/pages/cash/CashPage.tsx', 'src/pages/cash/Movements.tsx', 'src/pages/cash/OpeningCorrect.tsx', 'src/pages/cash/ShiftHandover.tsx', 'src/pages/cash/RecipientPicker.tsx'];
const yorumsuz = (metin: string) => metin.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:'"`\\])\/\/.*$/gm, '$1');
/** İngilizce metinde kalmaması gereken Türkçe: Türkçe harf ya da ekranın Türkçe sözcükleri */
const TURKCE = /[çğıöşüÇĞİÖŞÜâ]|(?<![\p{L}\d])(?:kasa|gün|tutar|kaydet|kime|banka|başka|neden|kategori|açıklama|devralan|devret|tuttu|fark|harcama|teslim|giriş|zorunlu|isteğe|vazgeç|adisyon|föy|sayım|açılış)(?![\p{L}\d])/iu;

/** Eski ekranın düz metinleri (yer tutucusuz): sözlüğün Türkçesi bunların harfi harfine aynısı */
const ESKI: [DilAnahtari, string][] = [
  ["kasa.gorunum", "Kasa görünümü"],
  ["kasa.sekme.bugun", "Bugün"],
  ["kasa.sekme.gecmis", "Geçmiş günler"],
  ["kasa.bilgiYok", "Kasa bilgisi alınamadı"],
  ["kasa.gunKapali", "Gün kapalı"],
  ["kasa.acilisSaati", "açılış {saat}"],
  ["kasa.yenidenAcilisSaati", "yeniden açılış {saat}"],
  ["kasa.kapanisSaati", "kapanış {saat}"],
  ["kasa.vazgec", "Vazgeç"],
  ["kasa.zorunlu", "zorunlu"],
  ["kasa.istegeBagli", "isteğe bağlı"],
  ["kasa.not", "Not"],
  ["kasa.eskiGun.dun", "Dünün günü açık ({tarih}, Z {z}). Önce gün sonunu alın"],
  ["kasa.eskiGun.eski", "{tarih} günü hâlâ açık (Z {z}). Önce gün sonunu alın"],
  ["kasa.eskiGun.metin", "Bu güne yeni adisyon ve ürün eklenmez; açık adisyonların ödemesi alınır. Gün sonunu aldıktan sonra yeni günü açın"],
  ["kasa.ac.baslik", "Günü aç"],
  ["kasa.ac.metin", "Çekmecedeki açılış nakdini girin. Gece 05:00’e kadarki satışlar bu güne yazılır"],
  ["kasa.ac.beklenen", "Beklenen açılış"],
  ["kasa.ac.tutariYaz", "Bu tutarı yaz"],
  ["kasa.ac.korMetin", "Çekmeceyi sayıp girin; önceki günün devriyle karşılaştırılır"],
  ["kasa.ac.nakit", "Açılış nakdi"],
  ["kasa.ac.dugme", "Günü aç"],
  ["kasa.ac.yetkiYok", "Günü açma yetkiniz yok. Kasiyer, müdür ya da patron açabilir"],
  ["kasa.ac.acildi", "Gün açıldı, satışa hazır"],
  ["kasa.farkNedeni", "Farkın nedeni"],
  ["kasa.farkNedeniGerekli", "Farkın nedeni gerekli"],
  ["kasa.farktaZorunlu", "farkta zorunlu"],
  ["kasa.farkOrnek", "Ör. bozuk para için kasaya para kondu"],
  ["kasa.ac.kaynak.kasa", "{gun} gün sonu sayımı"],
  ["kasa.ac.kaynak.rapor", "{gun} devri, Asil yönetim panelinin kasa raporundan"],
  ["kasa.ac.kaynak.sayim", "{gun} gün sonu sayımı, Asil yönetim panelinden"],
  ["kasa.ac.kaynak.panel", "{gun} devri, Asil yönetim panelinden"],
  ["kasa.kapandi.baslik", "Bugünün gün sonu alındı"],
  ["kasa.kapandi.metin", "Yeni gün 05:00’ten sonra açılır; kapanıştan sonra satış gerekirse günü yeniden açın"],
  ["kasa.kapandi.zGor", "Z raporunu gör"],
  ["kasa.kapandi.foto", "Yazarkasa fişinin fotoğrafını ekle"],
  ["kasa.yenidenAc.neden", "Neden"],
  ["kasa.yenidenAc.nedenIpucu", "zorunlu, Z raporuna yazılır"],
  ["kasa.yenidenAc.ornek", "Ör. kapanıştan sonra gelen müşteri"],
  ["kasa.yenidenAc.dugme", "Günü yeniden aç"],
  ["kasa.yenidenAc.not", "Yetkili onayı gerekir. Gün yeniden kapanınca Z raporu ve Asil yönetim panelindeki kayıt güncellenir"],
  ["kasa.yenidenAc.yetkiYok", "Günü yeniden açma yetkiniz yok. Kasiyer, müdür ya da patron açabilir"],
  ["kasa.yenidenAc.nedenGerekli", "Neden gerekli"],
  ["kasa.yenidenAc.acildi", "Gün yeniden açıldı; kapatınca Z raporu ve Asil yönetim panelindeki kayıt güncellenir"],
  ["kasa.sayimYok.ad", "Sayım girilmedi"],
  ["kasa.sayimYok.bugun", "Gün sayım girilmeden kapandı"],
  ["kasa.sayimYok.gun", "Z {z} ({tarih}) sayım girilmeden kapandı"],
  ["kasa.sayimYok.dugme", "Sayımı şimdi gir"],
  ["kasa.gunSonu", "Gün sonu (Z)"],
  ["kasa.acilisNakdi", "Açılış nakdi"],
  ["kasa.duzelt", "Düzelt"],
  ["kasa.araRapor", "Ara rapor (X)"],
  ["kasa.korKasa", "Kör kasa"],
  ["kasa.korKasaMetin", "Ara rapor ve beklenen nakit bu rolde gizli. Gün sonunda çekmeceyi sayıp girin; farkı yönetici görür"],
  ["kasa.hareket.tur.harcama", "Harcama"],
  ["kasa.hareket.tur.teslim", "Teslim"],
  ["kasa.hareket.tur.giris", "Kasaya giriş"],
  ["kasa.hareket.ekle.harcama", "Harcama ekle"],
  ["kasa.hareket.ekle.teslim", "Teslim ekle"],
  ["kasa.hareket.ipucu.harcama", "Kasadan nakit çıkan masraf"],
  ["kasa.hareket.ipucu.teslim", "Patrona, müdüre ya da bankaya verilen nakit"],
  ["kasa.hareket.ipucu.giris", "Kasaya eklenen nakit (bozuk para gibi)"],
  ["kasa.hareket.ipucu.kart", "Şirket kartıyla ödenen masraf; kasadaki nakitten düşmez"],
  ["kasa.hareket.kaydet.harcama", "Harcamayı kaydet"],
  ["kasa.hareket.kaydet.teslim", "Teslimi kaydet"],
  ["kasa.hareket.kaydet.giris", "Girişi kaydet"],
  ["kasa.hareket.kaydet", "Kaydet"],
  ["kasa.hareket.kaydedildi.kart", "Şirket kartı harcaması kaydedildi"],
  ["kasa.hareket.tutar", "Tutar"],
  ["kasa.hareket.tutarGirin", "Tutarı girin"],
  ["kasa.hareket.odeme", "Ödeme"],
  ["kasa.hareket.odeme.nakit", "Nakit"],
  ["kasa.hareket.odeme.sirket_karti", "Şirket kartı"],
  ["kasa.hareket.kategori", "Kategori"],
  ["kasa.hareket.kategoriSecin", "Şirket kartı harcamasının kategorisini seçin"],
  ["kasa.hareket.aciklama", "Açıklama"],
  ["kasa.hareket.aciklamaGerekli", "Harcamanın açıklaması gerekli"],
  ["kasa.hareket.ornek.harcama", "Ör. süt (market), fiş no"],
  ["kasa.hareket.ornek.teslim", "Ör. akşam teslimi"],
  ["kasa.hareket.ornek.giris", "Ör. bozuk para"],
  ["kasa.hareket.panele", "Gün sonunda Asil yönetim paneline satır satır gider"],
  ["kasa.hareket.paneleKart", "Gün sonunda Asil yönetim panelinin Aylık harcamalar’ına gider"],
  ["kasa.hareket.kart", "Kasa hareketleri"],
  ["kasa.hareket.bugunYok", "Bugün kasa hareketi yok"],
  ["kasa.hareket.gunYok", "Bu gün kasa hareketi yok"],
  ["kasa.hareket.bosMetin", "Harcama, teslim ve kasaya giriş burada listelenir"],
  ["kasa.hareket.kime", "Kime: {ad}"],
  ["kasa.teslim.kime", "Kime"],
  ["kasa.teslim.banka", "Banka"],
  ["kasa.teslim.baska", "Başka"],
  ["kasa.teslim.alanAdi", "Teslim alanın adı"],
  ["kasa.teslim.adYazin", "Teslim alanın adını yazın"],
  ["kasa.teslim.kimeSecin", "Kime teslim edildiğini seçin"],
  ["kasa.teslim.kimeVerdiniz", "Teslimi kime verdiğinizi seçin"],
  ["kasa.acilisDuzelt.baslik", "Açılış nakdini düzelt"],
  ["kasa.acilisDuzelt.alt", "Z {z} · şimdiki açılış {tutar}"],
  ["kasa.acilisDuzelt.metin", "Günü açarken yanlış yazılan tutarı düzeltin. Kim neyi değiştirdi denetim kaydına yazılır; günü açan siz değilseniz ya da kasa devredildiyse yetkili onayı gerekir"],
  ["kasa.acilisDuzelt.tutar", "Doğru açılış nakdi"],
  ["kasa.acilisDuzelt.tutarGirin", "Doğru tutarı girin"],
  ["kasa.acilisDuzelt.ayni", "Yeni tutar şimdikiyle aynı"],
  ["kasa.acilisDuzelt.kaydet", "Düzeltmeyi kaydet"],
  ["kasa.acilisDuzelt.kaydedildi", "Açılış nakdi {tutar} olarak düzeltildi"],
  ["kasa.devir.baslik", "Kasayı devret"],
  ["kasa.devir.alt", "Kasiyer değişirken; gün sonu değil"],
  ["kasa.devir.araSayimKaydet", "Ara sayımı kaydet"],
  ["kasa.devir.devralan", "Devralan"],
  ["kasa.devir.devralanIpucu", "seçilmezse ara sayım"],
  ["kasa.devir.pin", "Devralanın PIN'i"],
  ["kasa.devir.pinDustu", "sayım değişti; devralan PIN'ini yeniden girsin"],
  ["kasa.devir.pinIpucu", "devralan girer; girerse devralma onaylı yazılır"],
  ["kasa.devir.pinGoster", "PIN'i göster"],
  ["kasa.devir.pinGizle", "PIN'i gizle"],
  ["kasa.devir.pinYer", "Devralan girer"],
  ["kasa.devir.notOrnek", "Ör. bozuk para azaldı, 2 rulo istendi"],
  ["kasa.devir.devraldi", "{ad} devraldı"],
  ["kasa.devir.araSayimKaydedildi", "Ara sayım kaydedildi"],
  ["kasa.devir.sonuc.korFark", "{kim}; fark yöneticinin ekranında"],
  ["kasa.devir.sonuc.tuttu", "{kim}; kasa tuttu"],
  ["kasa.devir.sonuc.fark", "{kim}; fark {fark}"],
  ["kasa.devirler.baslik", "Vardiya devirleri"],
  ["kasa.devirler.alt", "Gün içinde kasiyer değişirken yapılan sayımlar"],
  ["kasa.devirler.kimden", "{kimden} → {kime}"],
  ["kasa.devirler.araSayim", "{ad} · ara sayım"],
  ["kasa.devirler.onayli", "Onaylı"],
  ["kasa.devirler.beklenen", "beklenen {tutar}"],
  ["kasa.devirler.toplamFarkYok", "günün toplam farkı yok"],
  ["kasa.devirler.toplamFark", "günün toplam farkı {fark}"],
  ["kasa.devirler.tuttu", "Tuttu"],
  ["kasa.fark", "Fark {fark}"],
  ["kasa.gecmis.alinamadi", "Geçmiş günler alınamadı"],
  ["kasa.gecmis.bos", "Henüz kapanmış gün yok"],
  ["kasa.gecmis.bosMetin", "Gün sonu alınan günler Z raporlarıyla burada listelenir"],
  ["kasa.gecmis.adisyon", "{sayi} adisyon"],
  ["kasa.gecmis.acik", "Açık"],
  ["kasa.gecmis.foyYok", "Föy girilmedi"],
  ["kasa.gecmis.listeyeDon", "Listeye dön"],
  ["kasa.gecmis.raporYok", "Gün raporu alınamadı"],
  ["kasa.foy.gir", "Kasa föyü gir"],
  ["kasa.foy.duzelt", "Kasa föyünü düzelt"],
  ["kasa.foy.sayimAlt", "Çekmecedeki bütün nakdi sayın; sonraki açılış bununla karşılaştırılır"],
  ["kasa.foy.sayimsizAlt", "Sayımsız kapanan günün sayımı"],
  ["kasa.foy.duzeltAlt", "Kaydedilmiş sayımı düzeltmek yetkili onayı ister"],
  ["kasa.foy.sayimKaydet", "Sayımı kaydet"],
  ["kasa.foy.kaydet", "Föyü kaydet"],
  ["kasa.foy.korNot", "yöneticinin ekranında ve Z raporunda"],
  ["kasa.foy.onceSay", "Önce çekmecedeki nakdi girin; çekmece boşsa Toplam tutar’a 0 yazın"],
  ["kasa.foy.kaydedildi", "Kasa föyü kaydedildi"],
  ["kasa.foy.sayimKorFark", "Sayım kaydedildi; fark yöneticinin ekranında"],
  ["kasa.foy.sayimTuttu", "Sayım kaydedildi; kasa tuttu"],
  ["kasa.foy.sayimFark", "Sayım kaydedildi; fark {fark}"],
];

afterEach(() => {
  useDil.setState({ dil: 'tr' });
  paraAyarla(null);
});

describe('sözlük', () => {
  it('Türkçe değerler eski metnin aynısı', () => {
    for (const [k, v] of ESKI) expect(tr[k], k).toBe(v);
    // Eskiden şablonla kurulan metinler
    const t = (k: DilAnahtari, d?: Record<string, string | number>) => cevir('tr', k, d);
    expect(t('kasa.ac.fazla', { tutar: tl(15000) })).toBe(`Açılış beklenenden ${tl(15000)} fazla; neden zorunlu`);
    expect(t('kasa.ac.eksik', { tutar: tl(15000) })).toBe(`Açılış beklenenden ${tl(15000)} eksik; neden zorunlu`);
    expect(t('kasa.acilisDuzelt.fazla', { tutar: tl(200) })).toBe(`Beklenenden ${tl(200)} fazla; neden zorunlu`);
    expect(t('kasa.acilisDuzelt.eksik', { tutar: tl(200) })).toBe(`Beklenenden ${tl(200)} eksik; neden zorunlu`);
    expect(t('kasa.acilisDuzelt.alt', { z: 7, tutar: tl(50000) })).toBe(`Z 7 · şimdiki açılış ${tl(50000)}`);
    expect(t('kasa.acilisDuzelt.kaydedildi', { tutar: tl(50000) })).toBe(`Açılış nakdi ${tl(50000)} olarak düzeltildi`);
    expect([t('kasa.hareket.kaydedildi.harcama'), t('kasa.hareket.kaydedildi.teslim'), t('kasa.hareket.kaydedildi.giris')]).toEqual(['Harcama kaydedildi', 'Teslim kaydedildi', 'Kasaya giriş kaydedildi']);
    expect(t('kasa.sayimYok.yarin')).toBe(`Çekmecedeki nakdi sayıp girin; ${'yarın açılışta'} bununla karşılaştırılır`);
    expect(t('kasa.sayimYok.acarken')).toBe(`Çekmecedeki nakdi sayıp girin; ${'günü açarken'} bununla karşılaştırılır`);
    expect(t('kasa.sayimYok.gun', { z: 3, tarih: fmtDateShort('2026-12-09') })).toBe('Z 3 (9 Ara Çar) sayım girilmeden kapandı');
    expect(t('kasa.devir.devraldi', { ad: 'Ayşe' })).toBe('Ayşe devraldı');
    expect(t('kasa.devir.devraldiOnaysiz', { ad: 'Ayşe' })).toBe('Ayşe devraldı (PIN onayı yok)');
    expect(t('kasa.devir.sonuc.fark', { kim: 'Ayşe devraldı', fark: '+₺5,00' })).toBe('Ayşe devraldı; fark +₺5,00');
    expect(t('kasa.devirler.kimden', { kimden: 'Ali', kime: 'Ayşe' })).toBe('Ali → Ayşe');
    expect(t('kasa.foy.baslik', { z: 4 })).toBe('Kasa föyü · Z 4');
    expect(t('kasa.foy.sayimBaslik', { z: 4 })).toBe('Sayımı gir · Z 4');
    expect(t('kasa.gecmis.adisyon', { sayi: 12 })).toBe('12 adisyon');
    expect(t('kasa.hareket.kime', { ad: 'Banka' })).toBe('Kime: Banka');
  });

  it('bütün kasa anahtarlarının İngilizcesi var ve Türkçe değil', () => {
    const anahtarlar = Object.keys(tr).filter((k) => k.startsWith('kasa.')) as DilAnahtari[];
    expect(anahtarlar.length).toBeGreaterThan(150);
    for (const k of anahtarlar) {
      expect(en[k], `${k} en.ts'te yok`).toBeTruthy();
      // Yer tutucunun adı ({tutar}) metin değil
      expect(en[k]!.replace(/\{\w+\}/g, ''), k).not.toMatch(TURKCE);
    }
  });

  it('ekran dosyalarında kullanılan her anahtar sözlükte ve İngilizcesi var', () => {
    const kullanilan = new Set<string>();
    for (const f of DOSYALAR) for (const m of read(f).matchAll(/\bt\('([\w.]+)'/g)) kullanilan.add(m[1]);
    expect(kullanilan.size).toBeGreaterThan(120);
    for (const k of kullanilan) {
      expect(Object.hasOwn(tr, k), `${k} tr.ts'te yok`).toBe(true);
      expect(en[k as DilAnahtari], `${k} en.ts'te yok`).toBeTruthy();
    }
  });

  it('ekran dosyalarında elle yazılmış Türkçe metin kalmadı (yorum dışında)', () => {
    for (const f of DOSYALAR) {
      const kod = yorumsuz(read(f));
      // Türkçe harfli her dize: yalnız terim kimliği (Terim ad="kör kasa"; shared/terimler.ts)
      const harfli = [...kod.matchAll(/(['"`])((?:(?!\1)[^\\\n]|\\.)*[çğıöşüÇĞİÖŞÜ](?:(?!\1)[^\\\n]|\\.)*)\1/g)].map((m) => m[2]).filter((s) => s !== 'kör kasa');
      expect(harfli, f).toEqual([]);
      // JSX metni (etiketler arası düz yazı) ve UI özelliklerine düz dize yazılmaz
      const jsx = [...kod.matchAll(/(?<!=)>\s*([A-Za-zÇĞİÖŞÜçğıöşü][^<>{}=;()]*?)\s*</g)].map((m) => m[1]).filter((s) => !/^[A-Z]\w*$/.test(s));
      expect(jsx, f).toEqual([]);
      const ozellik = [...kod.matchAll(/\b(title|subtitle|label|hint|placeholder|aria-label|showLabel|hideLabel|leafLabel|blindNote)="([^"]*\p{L}[^"]*)"/gu)].map((m) => `${m[1]}="${m[2]}"`);
      expect(ozellik, f).toEqual([]);
    }
  });
});

describe('gün ve ay adları dile göre (shared/time.ts)', () => {
  it('Türkçe eski biçim; İngilizcede İngilizce ad, Türkçe harf yok', () => {
    expect(fmtDateLong('2026-10-26')).toBe('26 Ekim 2026 Pazartesi');
    expect(fmtDateLong('2026-10-26', 'tr')).toBe('26 Ekim 2026 Pazartesi');
    expect(fmtDateShort('2026-10-26')).toBe('26 Eki Pzt');
    // Virgül ICU sürümüne göre değişir (Node 22'nin ICU'su "Monday 26 October 2026" yazar)
    expect(fmtDateLong('2026-10-26', 'en')).toMatch(/^Monday,? 26 October 2026$/);
    expect(fmtDateShort('2026-10-26', 'en')).toMatch(/^Mon,? 26 Oct$/);
  });

  it('açık günün eskime uyarısı: sözlüğün Türkçesi sunucunun iletisiyle aynı, İngilizcede tarih ve metin İngilizce', () => {
    const now = Date.parse('2026-10-26T10:00:00+03:00');
    const uyari = (date: string, z: number, dil: 'tr' | 'en') => {
      const p = staleDayParts({ date }, now, dil);
      return p && cevir(dil, p.dun ? 'kasa.eskiGun.dun' : 'kasa.eskiGun.eski', { tarih: p.tarih, z });
    };
    expect(staleDayMessage({ date: '2026-10-25', zNo: 14 }, now)).toBe('Dünün günü açık (25 Ekim, Z 14). Önce gün sonunu alın');
    expect(uyari('2026-10-25', 14, 'tr')).toBe(staleDayMessage({ date: '2026-10-25', zNo: 14 }, now));
    expect(uyari('2026-10-23', 12, 'tr')).toBe(staleDayMessage({ date: '2026-10-23', zNo: 12 }, now));
    expect(uyari('2026-10-25', 14, 'en')).toBe('Yesterday’s day is still open (25 October, Z 14). Run end of day first');
    expect(uyari('2026-10-23', 12, 'en')).toBe('The day of 23 October is still open (Z 12). Run end of day first');
    expect(uyari('2026-10-26', 15, 'en')).toBeNull();
  });

  it('açılış önerisinin kaynağı: Türkçe aynı, İngilizcede tarih ve metin İngilizce', () => {
    const o = { source: 'lafmaliyet' as const, ladminSource: 'kasa_raporu' as const, fromDate: '2026-11-22' };
    expect(openingSourceText(o)).toBe('22 Kasım 2026 Pazar devri, Asil yönetim panelinin kasa raporundan');
    const enMetin = openingSourceText(o, 'en');
    expect(enMetin).toMatch(/^Sunday,? 22 November 2026 carry-over, from the Asil admin panel’s cash report$/);
    expect(enMetin).not.toMatch(TURKCE);
  });
});

describe('ekran parçaları', () => {
  const hareketler = [
    { id: 'a', kind: 'harcama', amount: 1500, description: '', userName: 'Ali', createdAt: Date.parse('2026-12-16T10:05:00+03:00'), payment: 'sirket_karti', categoryName: null },
    { id: 'b', kind: 'teslim', amount: 20000, description: 'Akşam', userName: 'Ali', createdAt: Date.parse('2026-12-16T18:00:00+03:00'), recipientName: 'Banka' },
    { id: 'c', kind: 'giris', amount: 5000, description: '', userName: null, createdAt: Date.parse('2026-12-16T09:00:00+03:00') },
  ];

  it('hareket listesi: Türkçede eski metin, İngilizcede tür, ödeme yolu ve alıcı İngilizce ("Banka" kaydı değişmez)', async () => {
    const { MovementList } = (await load('src/pages/cash/Movements.tsx')) as { MovementList: FC<Record<string, unknown>> };
    const ciz = () => renderToStaticMarkup(createElement(MovementList, { movements: hareketler }));
    const trHtml = ciz();
    for (const s of ['Harcama', 'Şirket kartı', 'Kime: Banka', 'Teslim', 'Kasaya giriş']) expect(trHtml).toContain(s);
    useDil.setState({ dil: 'en' });
    const enHtml = ciz();
    for (const s of ['Expense', 'Company card', 'To: Bank', 'Cash drop', 'Cash in']) expect(enHtml).toContain(s);
    // Kullanıcının yazdığı açıklama veridir ("Akşam"), denetimin dışında
    expect(enHtml.replace(/<[^>]+>/g, ' ').replace('Akşam', '')).not.toMatch(TURKCE);
  });

  it('gün sonunun yazdığı teslimin açıklaması ekranın dilinde; kayıt ve kişinin yazdığı metin değişmez', async () => {
    const { MovementList } = (await load('src/pages/cash/Movements.tsx')) as { MovementList: FC<Record<string, unknown>> };
    const satir = (description: string) => renderToStaticMarkup(createElement(MovementList, { movements: [{ ...hareketler[1], description }] }));
    expect(satir('Gün sonu teslimi')).toContain('>Gün sonu teslimi<');
    useDil.setState({ dil: 'en' });
    expect(satir('Gün sonu teslimi')).toContain('>End-of-day handover<');
    expect(satir('Gün sonu teslimi 2')).toContain('>Gün sonu teslimi 2<');
  });

  it('teslimin alıcı seçicisi İngilizce; Banka seçeneği "Bank" yazar', async () => {
    const { RecipientPicker } = (await load('src/pages/cash/RecipientPicker.tsx')) as { RecipientPicker: FC<Record<string, unknown>> };
    const ciz = () => renderToStaticMarkup(createElement(RecipientPicker, { users: [], value: { kind: 'other' }, text: '', onPick: () => {}, onText: () => {} }));
    const trHtml = ciz();
    for (const s of ['>Kime<', '>Banka<', '>Başka<', 'aria-label="Teslim alanın adı"', 'placeholder="Teslim alanın adı"', 'zorunlu']) expect(trHtml).toContain(s);
    useDil.setState({ dil: 'en' });
    const enHtml = ciz();
    for (const s of ['>To<', '>Bank<', '>Other<', 'aria-label="Recipient’s name"', 'required']) expect(enHtml).toContain(s);
    expect(enHtml.replace(/<[^>]+>/g, ' ')).not.toMatch(TURKCE);
  });

  it('vardiya devirleri kartı ve devret düğmesi: Türkçe aynı, İngilizcede İngilizce', async () => {
    const m = (await load('src/pages/cash/ShiftHandover.tsx')) as { ShiftCountsCard: FC<Record<string, unknown>>; handoverSaveLabel: (id: string, t?: (k: DilAnahtari) => string) => string };
    const counts = [
      { id: 's1', userName: 'Ali', toUserName: 'Ayşe', confirmed: true, createdAt: Date.parse('2026-12-16T14:00:00+03:00'), counted: 100000, shiftDiff: 0, diff: -500, note: null },
      { id: 's2', userName: 'Ayşe', toUserName: null, confirmed: false, createdAt: Date.parse('2026-12-16T16:00:00+03:00'), counted: 90000, shiftDiff: -500, diff: -1000, note: null },
    ];
    const ciz = () => renderToStaticMarkup(createElement(m.ShiftCountsCard, { counts }));
    const trHtml = ciz();
    for (const s of ['Vardiya devirleri', 'Gün içinde kasiyer değişirken yapılan sayımlar', 'Ali → Ayşe', 'Ayşe · ara sayım', 'Onaylı', 'Tuttu', 'günün toplam farkı', 'beklenen']) expect(trHtml).toContain(s);
    expect(m.handoverSaveLabel('')).toBe('Ara sayımı kaydet');
    useDil.setState({ dil: 'en' });
    const enHtml = ciz();
    for (const s of ['Shift handovers', 'Ali → Ayşe', 'Ayşe · interim count', 'Confirmed', 'Balanced', 'expected']) expect(enHtml).toContain(s);
    expect(enHtml.replace(/<[^>]+>/g, ' ').replace(/Ayşe/g, '')).not.toMatch(TURKCE);
    expect(m.handoverSaveLabel('', (k) => cevir('en', k))).toBe('Save interim count');
    expect(m.handoverSaveLabel('u1', (k) => cevir('en', k))).toBe('Hand over till');
  });

  it('devralanın PIN alanının düğme adları sözlükten', () => {
    const src = read('src/pages/cash/ShiftHandover.tsx');
    expect(src).toContain("showLabel={t('kasa.devir.pinGoster')}");
    expect(src).toContain("hideLabel={t('kasa.devir.pinGizle')}");
    expect([tr['kasa.devir.pinGoster'], tr['kasa.devir.pinGizle']]).toEqual(["PIN'i göster", "PIN'i gizle"]);
  });
});

describe('beklenen açılışı yaz: tuş takımının metni şubenin parasıyla', () => {
  it('Türk lirasında eski metin ("5000,00"); tam şilinde ayraçsız ("5000"), gösterim binlik ayraçlı', () => {
    expect(tusMetni(500000)).toBe('5000,00');
    expect(tusMetni(123456)).toBe('1234,56');
    paraAyarla({ paraBirimi: 'KES', yerel: 'en-KE', kesir: 0 });
    expect(tusMetni(500000)).toBe('5000');
    expect(groupTyped(tusMetni(500000))).toBe('5,000');
    expect(tusMetni(1234500)).toBe('12345');
  });
});

describe('inceleme: tuş takımının metni her yerel ve kesirde', () => {
  // Tuş takımı ondalığı hep "," yazar (applyNumpadKey); metin yerelin ayraçlarından değil, bu biçimden kurulur ve
  // parseTL ile aynı tutara döner
  const dene = (profil: { paraBirimi: string; yerel: string; kesir: number }, k: number, metin: string, geri = k) => {
    paraAyarla(profil);
    expect(tusMetni(k), `${profil.yerel} kesir ${profil.kesir}: ${k}`).toBe(metin);
    expect(parseTL(tusMetni(k)), `${profil.yerel} kesir ${profil.kesir}: ${metin} geri`).toBe(geri);
  };
  afterEach(() => paraAyarla(null));
  it('Türk lirası (tr-TR) eskisiyle aynı', () => {
    for (const k of [0, 5, 500000, 123456, 123456789]) {
      paraAyarla(null);
      const eski = tlPlain(k).replace(/\./g, '');
      dene({ paraBirimi: 'TRY', yerel: 'tr-TR', kesir: 2 }, k, eski);
    }
  });
  it('en-KE kesir 2, en-GB Türk lirası, kesir 1 ve kesir 0', () => {
    dene({ paraBirimi: 'KES', yerel: 'en-KE', kesir: 2 }, 500000, '5000,00');
    dene({ paraBirimi: 'KES', yerel: 'en-KE', kesir: 2 }, 123456789, '1234567,89');
    dene({ paraBirimi: 'TRY', yerel: 'en-GB', kesir: 2 }, 500000, '5000,00');
    dene({ paraBirimi: 'TRY', yerel: 'en-GB', kesir: 2 }, 123456, '1234,56');
    dene({ paraBirimi: 'KES', yerel: 'en-KE', kesir: 1 }, 123450, '1234,5');
    dene({ paraBirimi: 'KES', yerel: 'en-KE', kesir: 1 }, 500000, '5000,0');
    dene({ paraBirimi: 'KES', yerel: 'en-KE', kesir: 0 }, 1234500, '12345');
  });
});

describe('inceleme: eski gün şeridi ve geçmiş günün tarihi', () => {
  it('sunucu günü eski sayınca şerit istemcinin saatinden bağımsız sözlükten; dün mü sunucunun metninden', () => {
    const gun = { date: '2026-10-25', zNo: 14 };
    // İstemcinin saati sunucudan geride, 05:00'ın öbür yanında: istemci günü eski saymıyor
    const geride = Date.UTC(2026, 9, 26, 1, 0);
    expect(staleDayParts(gun, geride, 'en')).toBeNull();
    const dun = staleDayMessage(gun, Date.UTC(2026, 9, 26, 9, 0));
    expect(staleBandParts(dun, gun, 'en')).toEqual({ dun: true, tarih: '25 October' });
    const eski = staleDayMessage(gun, Date.UTC(2026, 9, 28, 9, 0));
    expect(staleBandParts(eski, gun, 'en')).toEqual({ dun: false, tarih: '25 October' });
    expect(staleBandParts(null, gun, 'en')).toBeNull();
    // Kasa ekranı Türkçede sunucunun metnini, öbür dillerde bu parçaları gösterir
    const kod = yorumsuz(read('src/pages/cash/CashPage.tsx'));
    expect(kod).toMatch(/staleBandParts\(staleServer, day, dil\)/);
    expect(kod).not.toMatch(/staleDayParts\(/);
  });

  it('geçmiş günün tarihi: Türkçede başlık yok (kafe HTML aynı), öbür dillerde kısalırsa tamamı başlıkta', async () => {
    const { GecmisGunTarihi } = (await load('src/pages/cash/CashPage.tsx')) as { GecmisGunTarihi: FC<{ date: string }> };
    const tr1 = renderToStaticMarkup(createElement(GecmisGunTarihi, { date: '2026-12-16' }));
    expect(tr1).toBe('<span class="block truncate text-sm font-medium">16 Aralık 2026 Çarşamba</span>');
    useDil.setState({ dil: 'en' });
    const en1 = renderToStaticMarkup(createElement(GecmisGunTarihi, { date: '2026-12-16' }));
    expect(en1).toMatch(/^<span class="block truncate text-sm font-medium" title="Wednesday,? 16 December 2026">Wednesday,? 16 December 2026<\/span>$/);
  });
});
