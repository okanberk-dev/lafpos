import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { createElement, type FC } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { compCloseSubtitle } from '@shared/comp';
import { cevir, type DilAnahtari, en, tr } from '@shared/dil';
import { ORDER_TYPE_LABEL } from '@shared/labels';
import { paraAyarla, tl } from '@shared/money';
import { fmtAgo, fmtElapsed } from '@shared/time';
import type { OpenChecksDTO, OrderDTO, ZSummary } from '@shared/types';
import { type Harness, startApp } from './harness';

/**
 * Gün sonu akışı İngilizce (KS12): açık satışlar, Kasayı say, Devredecek nakit, Günü kapat; sayım parçaları (nakit
 * sayımı, banknot satırları, slip tutarları) ve açık adisyonlar listesi sözlükten. Türkçe çıktı eski metnin harfi harfine
 * aynısı. Gün sonu özetinin hareket bloğu ve Z ekranı (DayCloseSummary, ZView) bu testin dışında
 */
// Pencere sunucu çiziminde portal açamaz: içeriği yerinde çizilir
vi.mock('@/components/ui/Modal', async () => {
  const { createElement: h } = await import('react');
  return {
    Modal: ({ title, subtitle, children, footer }: Record<string, unknown>) =>
      h('div', { 'data-modal': '' }, h('h2', null, title as string), subtitle ? h('p', null, subtitle as string) : null, children as never, footer as never),
  };
});
// Gün sonu özetinin hareket bloğu KS13'ün işi (DayCloseSummary.tsx): burada çizilmez
vi.mock('../src/pages/cash/DayCloseSummary', async (asil) => ({ ...(await asil<Record<string, unknown>>()), MovesBlock: () => null }));

const root = join(__dirname, '..');
const read = (p: string) => readFileSync(join(root, p), 'utf8');
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const load = (p: string): Promise<any> => import(/* @vite-ignore */ join(root, p));
const { useDil } = (await load('src/lib/dil.ts')) as { useDil: { setState: (s: { dil: string }) => void } };

const DOSYALAR = ['src/pages/cash/DayCloseFlow.tsx', 'src/pages/cash/CashCount.tsx', 'src/pages/cash/OpenChecks.tsx'];
const ONEKLER = ['gunSonu.', 'sayim.', 'acikSatis.'];
const yorumsuz = (metin: string) => metin.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:'"`\\])\/\/.*$/gm, '$1');
/** İngilizce metinde kalmaması gereken Türkçe: Türkçe harf ya da ekranın Türkçe sözcükleri */
const TURKCE =
  /[çğıöşüÇĞİÖŞÜâ]|(?<![\p{L}\d])(?:kasa|gün|tutar|kaydet|kime|banka|başka|neden|devret|tuttu|fark|harcama|teslim|giriş|zorunlu|isteğe|vazgeç|adisyon|sayım|sayılan|beklenen|eksik|fazla|kalem|açık|tezgâh|masa|paket|devam|geri|kapat|hepsini|sistem|işlem|bahşiş|ödenmez|iptal)(?![\p{L}\d])/iu;

/** Metindeki ilk Türkçe ve çevresi (yoksa null): hata iletisinde neyin kaldığı görünsün */
const turkce = (s: string) => {
  const m = TURKCE.exec(s);
  return m ? `${m[0]} → …${s.slice(Math.max(0, m.index - 40), m.index + 40)}…` : null;
};

/** Eski ekranın düz metinleri (yer tutucusuz): sözlüğün Türkçesi bunların harfi harfine aynısı */
const ESKI: [DilAnahtari, string][] = [
  ['gunSonu.alt', 'Kasayı say, devredecek nakdi seç, günü kapat'],
  ['gunSonu.adimlar', 'Gün sonu adımları'],
  ['gunSonu.adim.say', 'Kasayı say'],
  ['gunSonu.adim.devir', 'Devredecek nakit'],
  ['gunSonu.adim.kapat', 'Günü kapat'],
  ['gunSonu.devam', 'Devam'],
  ['gunSonu.geri', 'Geri'],
  ['gunSonu.kapat', 'Günü kapat'],
  ['gunSonu.sayimsizKapat', 'Sayımsız kapat'],
  ['gunSonu.acikOnce', 'Önce açık adisyonları kapatın: ödemesini alın ya da Hepsini kapat'],
  ['gunSonu.acikVar', 'Açık adisyon var; önce onları kapatın'],
  ['gunSonu.say.alt', 'Çekmecedeki bütün nakdi sayın, toplamı yazın'],
  ['gunSonu.say.bos', 'Çekmecedeki nakdi yazın; çekmece boşsa 0 yazın'],
  ['gunSonu.say.tusTakimi', 'Tuş takımına dön'],
  ['gunSonu.say.banknot', 'Banknot banknot say'],
  ['gunSonu.say.sonra', 'Şimdi sayamıyorum'],
  ['gunSonu.slip.kartYemek', 'Kart ve yemek kartı'],
  ['gunSonu.slip.kartMobil', 'Kart ve mobil para'],
  ['gunSonu.slip.kart', 'Kart'],
  ['gunSonu.devir.alt', 'Yarın açılışta kasada kalacak tutar; kalanı teslim edilir'],
  ['gunSonu.kalan', 'Kasada kalan (yarına devreden)'],
  ['gunSonu.teslim', 'Teslim edilen nakit'],
  ['gunSonu.teslimYok', 'Teslim yok, hepsi kalsın'],
  ['gunSonu.hepsiniTeslim', 'Hepsini teslim et'],
  ['gunSonu.ozet.alt', 'Özeti okuyun; doğruysa günü kapatın'],
  ['gunSonu.yok', 'Yok'],
  ['gunSonu.kalanYarin', 'Kasada kalan (yarın açılış)'],
  ['gunSonu.beklenenTeslimSonra', 'Beklenen (teslimden sonra)'],
  ['gunSonu.sayimsiz.baslik', 'Sayım girilmeden kapanacak'],
  ['gunSonu.sayimsiz.metin', 'Yarın açılışta karşılaştırma olmaz. Sayımı yönetici sonra girer'],
  ['gunSonu.pavoAlacak', 'Banka gün sonunu Pavo alacak'],
  ['gunSonu.notOrnek', 'Ör. kart slipinde 1 işlem eksik'],
  ['gunSonu.yenidenSay', 'Yeniden say'],
  ['gunSonu.beklenenNakit', 'Beklenen nakit'],
  ['gunSonu.ipucu.baslik', 'Farkın olası nedeni'],
  ['gunSonu.ipucu.sayimaDon', 'Sayıma dön'],
  ['gunSonu.sonuc.alt', 'Özet üstte, ayrıntılı Z raporu altında'],
  ['gunSonu.sonuc.kaydedildi', 'Gün sonu kaydedildi'],
  ['gunSonu.sonuc.bitti', 'Bitti'],
  ['gunSonu.sonuc.teslimFisi', 'Teslim fişini yazdır'],
  ['gunSonu.sonuc.zBankayla', 'Z fişi banka gün sonu kâğıdıyla basılacak'],
  ['gunSonu.sonuc.zFisi', 'Z fişini yazdır'],
  ['gunSonu.sonuc.ayrintili', 'Ayrıntılı Z raporu'],
  ['gunSonu.beko.z', 'Beko yazarkasadan gün sonu (Z) raporunu alın'],
  ['gunSonu.beko.panel', 've fotoğrafını Asil yönetim paneli › Kasa raporu’na yükleyin'],
  ['gunSonu.beko.kart', 've fotoğrafını aşağıdaki karttan ekleyin (ya da telefondan Asil yönetim panelinden)'],
  ['gunSonu.beko.metin', 'Yazarkasanın mali Z raporu AsilPOS’tan alınmaz; gün sonunda cihazdan alınır'],
  ['sayim.nakit', 'Nakit sayımı'],
  ['sayim.bicim', 'Sayım biçimi'],
  ['sayim.adetAdet', 'Adet adet'],
  ['sayim.toplam', 'Toplam tutar'],
  ['sayim.cekmece', 'Çekmecedeki nakit'],
  ['sayim.beklenen', 'Beklenen'],
  ['sayim.buVardiya', 'Bu vardiya'],
  ['sayim.sayilan', 'Sayılan'],
  ['sayim.fark', 'Fark'],
  ['sayim.sayilmadi', 'Sayılmadı'],
  ['sayim.fazla', 'Kasada fazla'],
  ['sayim.eksik', 'Kasada eksik'],
  ['sayim.tuttu', 'Kasa tuttu'],
  ['sayim.onceki.on', 'Önceki'],
  ['sayim.onceki.terim', 'vardiya devrindeki'],
  ['sayim.kayittanSonra', 'Beklenen tutar ve fark kayıttan sonra gösterilir'],
  ['sayim.korSayim', 'Kör sayım'],
  ['sayim.korNotDevir', 'yöneticinin ekranında, vardiya devirlerinde'],
  ['sayim.pavo.kart', 'Kart: Pavo banka gün sonunu kapanınca kendisi alır'],
  ['sayim.pavo.elle', 'Pavo gün sonunu bu gün kendiliğinden almayacak; cihazdan elle alın ve slibi yazın'],
  ['sayim.slip.digerOdeme', 'Diğer ödeme türleri'],
  ['sayim.slip.yemek', 'Yemek kartı raporlarındaki tutarları yazın'],
  ['sayim.slip.beko', 'Beko banka gün sonu slibindeki kart toplamını ve yemek kartı raporlarındaki tutarları yazın'],
  ['sayim.slip.bankaYemek', 'Banka POS gün sonu slipindeki ve yemek kartı raporlarındaki tutarları yazın'],
  ['sayim.slip.oteki', 'Öteki ödeme türlerinin günlük tutarlarını yazın'],
  ['sayim.slip.bekoOteki', 'Beko banka gün sonu slibindeki kart toplamını ve öteki ödeme türlerinin tutarlarını yazın'],
  ['sayim.slip.bankaOteki', 'Banka POS gün sonu slibindeki ve öteki ödeme türlerinin günlük tutarlarını yazın'],
  ['sayim.slip.telefon', '(telefondan alınan yemek kartında uygulamanın günlük toplamı)'],
  ['sayim.slip.telefonToplam', 'Telefondaki uygulamanın toplamı'],
  ['sayim.slip.defter', 'Defter'],
  ['sayim.slip.uygulama', 'Uygulama'],
  ['sayim.slip.slip', 'Slip'],
  ['acikSatis.satis', 'Satış'],
  ['acikSatis.tur.masa', 'Masa'],
  ['acikSatis.tur.tezgah', 'Tezgâh'],
  ['acikSatis.tur.gelal', 'Gel-al'],
  ['acikSatis.tur.paket', 'Paket'],
  ['acikSatis.tur.online', 'Online'],
  ['acikSatis.alinamadi', 'Açık adisyonlar alınamadı'],
  ['acikSatis.kalmadi', 'Açık adisyon kalmadı'],
  ['acikSatis.kalmadiMetin', 'Aşağıdakiler kapanmadı ama artık açık değil'],
  ['acikSatis.metin', 'Gün sonundan önce kapanmalı. Dokunup adisyonu açın ya da hepsini onayla kapatın'],
  ['acikSatis.metinElle', 'Gün sonundan önce kapanmalı. Hiçbiri toplu kapatılamıyor; dokunup tek tek kapatın'],
  ['acikSatis.hepsiniKapat', 'Hepsini kapat'],
  ['acikSatis.yetkiYok', 'Adisyon kapatma yetkiniz yok; kasiyer, müdür ya da patron kapatır'],
  ['acikSatis.birKapandi', 'Açık adisyon kapandı'],
  ['acikSatis.odenmez.baslik', 'Ödenmez kapat · kimin adına?'],
  ['acikSatis.bosMetin', 'Ürünü olmayan adisyon: iz bırakmaz, neden ve onay istemez'],
  ['acikSatis.urunYok', 'Ürün yok'],
  ['acikSatis.nedenGerekli', 'Bir neden seçin ya da yazın'],
  ['acikSatis.kiminAdina', 'Kimin adına'],
  ['acikSatis.onayAlt', 'Her adisyon tek tek kapanır ve denetim kaydına yazılır'],
  ['acikSatis.mod.iptal', 'İptal et'],
  ['acikSatis.mod.odenmez', 'Ödenmez yap'],
  ['acikSatis.ipucu.iptal', 'Satış sayılmaz; kalemler iptal edilir, iptal raporunda, Z’de ve patron panelinde görünür'],
  ['acikSatis.ipucu.odenmez', 'Ciro dışı kapanır; seçeceğiniz kişinin adına (personel yemeği, patron hesabı) raporda ve Z’de ayrı görünür'],
  ['acikSatis.onerilen', 'önerilen'],
  ['acikSatis.pinSorulur', 'Yetkiniz yok: yetkili PIN’i sorulur'],
  ['acikSatis.iptalNedeni', 'İptal nedeni'],
  ['acikSatis.iptalNedeniIpucu', 'zorunlu, her adisyonun iptaline yazılır'],
  ['acikSatis.hazirNedenler', 'Hazır nedenler'],
  ['acikSatis.nedenOrnek', 'Ör. deneme adisyonu, müşteri gitti'],
];

afterEach(() => {
  useDil.setState({ dil: 'tr' });
  paraAyarla(null);
});

describe('sözlük', () => {
  it('Türkçe değerler eski metnin aynısı', () => {
    for (const [k, v] of ESKI) expect(tr[k], k).toBe(v);
    const t = (k: DilAnahtari, d?: Record<string, string | number>) => cevir('tr', k, d);
    // Eskiden şablonla kurulan metinler
    expect(t('gunSonu.baslik', { z: 4 })).toBe('Gün sonu · Z 4');
    expect(t('gunSonu.ozet.baslik', { z: 4 })).toBe('Günü kapat · Z 4');
    expect(t('gunSonu.sabahkiKadar', { tutar: tl(50000) })).toBe(`Sabahki kadar (${tl(50000)})`);
    expect(t('gunSonu.sonuc.baslik', { z: 4, saat: '23:10' })).toBe('Gün kapandı · Z 4 · 23:10');
    expect(t('gunSonu.hareket.harcama', { sayi: 2, tutar: tl(3000) })).toBe(`2 harcama ${tl(3000)}`);
    expect(t('sayim.onceki.son', { fark: '−₺3,00' })).toBe('−₺3,00 fark beklenene eklendi');
    expect(t('sayim.korMetin', { yer: 'yöneticinin ekranında ve Z raporunda' })).toBe('beklenen tutar ve fark bu rolde görünmez; yöneticinin ekranında ve Z raporunda');
    expect(`${t('sayim.slip.telefon')}; ${t('sayim.slip.bosKaydedilmez')}`).toBe(`(telefondan alınan yemek kartında uygulamanın günlük toplamı); boş bırakılan ${'kaydedilmez'}`);
    expect(t('sayim.slip.bosKarsilastirilmaz')).toBe(`boş bırakılan ${'karşılaştırılmaz'}`);
    expect(t('sayim.slip.bahsisDahil', { tutar: tl(1500) })).toBe(`(${tl(1500)} bahşiş dahil)`);
    expect(t('sayim.slip.islem', { sayi: 3 })).toBe('3 işlem');
    expect(t('acikSatis.baslik', { sayi: 3 })).toBe('Açık adisyonlar · 3');
    expect(t('acikSatis.kismen', { kapanan: 2, kalan: 1 })).toBe('2 adisyon kapandı, 1 adisyon kapanmadı; nedeni listede');
    expect(t('acikSatis.kapandi', { sayi: 2 })).toBe('2 açık adisyon kapandı');
    expect(t('acikSatis.kapananlarKalir', { sayi: 2 })).toBe('Kapananlar (2) kapalı kalır');
    expect(t('acikSatis.onayBaslik', { sayi: 2 })).toBe('2 açık adisyonu kapatmak istediğinize emin misiniz?');
    expect(t('acikSatis.nasil', { sayi: 2, tutar: ` (${tl(3900)})` })).toBe(`Ürünü olan 2 adisyon (${tl(3900)}) nasıl kapansın`);
    expect(t('acikSatis.sureAcik', { sure: fmtAgo(0, 3 * 60_000) })).toBe('3 dk açık');
    expect(t('acikSatis.ac', { ad: 'Masa 3 (#4)' })).toBe('Masa 3 (#4) adisyonunu aç');
    expect(t('acikSatis.dahasi', { sayi: 2 })).toBe('ve 2 adisyon daha');
    // Mağazanın açıklaması yalnız örneğiyle ayrılır
    expect(t('acikSatis.ipucu.odenmezMagaza')).toBe(t('acikSatis.ipucu.odenmez').replace('personel yemeği', 'personel kullanımı'));
    // Eskiden kesme işaretiyle kaçılan metin
    expect(t('gunSonu.ipucu.yol')).toBe("Kapanan adisyonlarda bu tutardaki ödemenin türüne bakın; yanlışsa yetkiliyle düzeltin: adisyonu Yeniden aç (Ödeme türü yanlış girildi), Alınan ödemeler'den ödemeyi iptal edip doğru türle yeniden alın");
    // Ödenmez penceresinin alt satırı ödeme ekranınınkiyle aynı (shared/comp.ts)
    expect(t('acikSatis.odenmez.tutarli', { sayi: 2, tutar: tl(3900) })).toBe(`2 adisyon: ${compCloseSubtitle('odenmez', tl(3900))}`);
    // Tür adları sunucunun adıyla aynı (shared/labels.ts): Türkçede eşleşme bunlarla kurulur
    for (const [tur, ad] of Object.entries(ORDER_TYPE_LABEL)) expect(tr[`acikSatis.tur.${tur}` as DilAnahtari]).toBe(ad);
  });

  it('bütün gün sonu, sayım ve açık satış anahtarlarının İngilizcesi var ve Türkçe değil', () => {
    const anahtarlar = Object.keys(tr).filter((k) => ONEKLER.some((o) => k.startsWith(o))) as DilAnahtari[];
    expect(anahtarlar.length).toBeGreaterThan(150);
    for (const k of anahtarlar) {
      expect(en[k], `${k} en.ts'te yok`).toBeTruthy();
      // Yer tutucunun adı ({tutar}) metin değil; Pavo ve Beko cihaz adı
      expect(turkce(en[k]!.replace(/\{\w+\}/g, '')), k).toBeNull();
      // Yer tutucular iki dilde aynı
      expect([...en[k]!.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort(), k).toEqual([...tr[k].matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort());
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
      // Türkçe harfli her dize: yalnız terim kimliği (Terim ad="kör sayım"; shared/terimler.ts)
      const harfli = [...kod.matchAll(/(['"`])((?:(?!\1)[^\\\n]|\\.)*[çğıöşüÇĞİÖŞÜ](?:(?!\1)[^\\\n]|\\.)*)\1/g)].map((m) => m[2]).filter((s) => s !== 'kör sayım');
      expect(harfli, f).toEqual([]);
      // JSX metni (etiketler arası düz yazı) ve UI özelliklerine düz dize yazılmaz
      const jsx = [...kod.matchAll(/(?<!=)>\s*([A-Za-zÇĞİÖŞÜçğıöşü][^<>{}=;()]*?)\s*</g)].map((m) => m[1]).filter((s) => !/^[A-Z]\w*$/.test(s));
      expect(jsx, f).toEqual([]);
      const ozellik = [...kod.matchAll(/\b(title|subtitle|label|hint|placeholder|aria-label|confirmLabel|blindNote)="([^"]*\p{L}[^"]*)"/gu)].map((m) => `${m[1]}="${m[2]}"`);
      expect(ozellik, f).toEqual([]);
    }
  });
});

describe('süreler ve saf metinler', () => {
  it('süre: Türkçe eski biçim ("3 sa 5 dk", "az önce"); İngilizcede "3 h 5 min", "just now"', () => {
    const h = 3600_000;
    expect(fmtElapsed(0, 3 * h + 5 * 60_000)).toBe('3 sa 5 dk');
    expect(fmtAgo(0, 30_000)).toBe('az önce');
    expect(fmtAgo(0, 7 * 60_000)).toBe('7 dk');
    expect(fmtElapsed(0, 3 * h + 5 * 60_000, 'en')).toBe('3 h 5 min');
    expect(fmtAgo(0, 30_000, 'en')).toBe('just now');
    expect(fmtAgo(0, 7 * 60_000, 'en')).toBe('7 min');
  });

  it('hareket satırı: Türkçe eski metin ("Banka"), İngilizcede tür ve alıcı İngilizce ("Bank")', async () => {
    const { movesLine } = await load('src/pages/cash/DayCloseFlow.tsx');
    const m = [
      { kind: 'harcama', amount: 3000, recipientName: null },
      { kind: 'harcama', amount: 125000, recipientName: null, payment: 'sirket_karti' },
      { kind: 'teslim', amount: 2000, recipientName: 'Banka' },
      { kind: 'giris', amount: 500, recipientName: null },
    ];
    expect(movesLine(m)).toBe(`1 harcama ${tl(3000)} · 1 şirket kartı harcaması ${tl(125000)} · 1 teslim ${tl(2000)} (Banka) · 1 giriş ${tl(500)}`);
    const enMetin = movesLine(m, (k: DilAnahtari, d?: Record<string, string | number>) => cevir('en', k, d));
    expect(enMetin).toBe(`1× expense ${tl(3000)} · 1× company card expense ${tl(125000)} · 1× cash drop ${tl(2000)} (Bank) · 1× cash in ${tl(500)}`);
    expect(turkce(enMetin)).toBeNull();
  });

  it('farkın olası nedeni: Türkçe eski metin, İngilizce Türkçe içermiyor', async () => {
    const { farkIpucuMetni } = await load('src/pages/cash/DayCloseFlow.tsx');
    const ipuclari = [
      { kind: 'kart-bahsis', amount: 1500 },
      { kind: 'nakit-bahsis', amount: 1500 },
      { kind: 'kart-nakit', amount: 3000, method: 'Card', methodId: 'c' },
      { kind: 'nakit-kart', amount: 3000, method: 'Card', methodId: 'c' },
    ];
    expect(farkIpucuMetni(ipuclari[0], true)).toContain('kasadan çıkan olarak girin ("Teslim ekle", Kime: Başka, bahşiş)');
    expect(farkIpucuMetni(ipuclari[2], false)).toContain('Yeniden aç (Ödeme türü yanlış girildi), Alınan ödemeler');
    const enT = (k: DilAnahtari, d?: Record<string, string | number>) => cevir('en', k, d);
    for (const i of ipuclari) for (const yk of [true, false]) expect(turkce(farkIpucuMetni(i, yk, enT)), i.kind).toBeNull();
  });

  it('Beko uyarısının başlığı: Türkçe eski metin, İngilizcede İngilizce', async () => {
    const { bekoNoticeTitle } = await load('src/pages/cash/DayCloseFlow.tsx');
    expect(bekoNoticeTitle({ panel: true })).toContain('Beko yazarkasadan gün sonu (Z) raporunu alın');
    const enT = (k: DilAnahtari, d?: Record<string, string | number>) => cevir('en', k, d);
    for (const o of [{ panel: true, kart: true }, { panel: true }, { panel: false }]) expect(turkce(bekoNoticeTitle(o, enT))).toBeNull();
  });

  it('önerilen tutar tuş takımına tuş takımının biçimiyle yazılır (tam şilinde "5000", gösterimi "5,000")', () => {
    const kod = yorumsuz(read('src/pages/cash/DayCloseFlow.tsx'));
    expect(kod).toMatch(/const typedOf = \(k: number\) => tusMetni\(k\)/);
    expect(kod).not.toMatch(/tlPlain/);
  });
});

describe('açık adisyon adı ve elle kapatma nedeni', () => {
  it('Türkçede sunucunun adı ve nedeni olduğu gibi; İngilizcede tür ve neden İngilizce, veri olduğu gibi', async () => {
    const { acikSatisEtiketi } = await load('src/lib/acik-satis.ts');
    const { elleNedeni } = await load('src/pages/cash/OpenChecks.tsx');
    const o = (type: string, label: string) => ({ type, label });
    for (const [type, label] of [['masa', 'Masa 12'], ['tezgah', 'Tezgâh'], ['paket', 'Paket · Ayşe'], ['masa', 'Bahçe 3']]) {
      expect(acikSatisEtiketi(o(type, label), 'tr', false)).toBe(label);
      expect(acikSatisEtiketi(o(type, label), 'tr', true)).toBe(label);
    }
    expect(acikSatisEtiketi(o('tezgah', 'Tezgâh'), 'en', false)).toBe('Counter');
    expect(acikSatisEtiketi(o('tezgah', 'Tezgâh'), 'en', true)).toBe('Sale');
    expect(acikSatisEtiketi(o('masa', 'Masa 12'), 'en', false)).toBe('Table 12');
    expect(acikSatisEtiketi(o('paket', 'Paket · Ayşe'), 'en', false)).toBe('Delivery · Ayşe');
    expect(acikSatisEtiketi(o('gelal', 'Gel-al'), 'en', false)).toBe('Pickup');
    // Masa adı veridir
    expect(acikSatisEtiketi(o('masa', 'Bahçe 3'), 'en', false)).toBe('Bahçe 3');
    const m = { code: 'editing', reason: 'Kasa az önce açtı; başka bir cihazda açık olabilir' };
    expect(elleNedeni(m, 'tr')).toBe(m.reason);
    expect(elleNedeni(m, 'en')).toBe(en['acikSatis.elle.editing']);
    for (const code of ['online', 'platform', 'okc', 'paid', 'room', 'editing']) expect(turkce(elleNedeni({ code, reason: 'x' }, 'en')), code).toBeNull();
    // Bilinmeyen kod (yeni sunucu): sunucunun metni
    expect(elleNedeni({ code: 'yeni', reason: 'Yeni neden' }, 'en')).toBe('Yeni neden');
  });

  it('toplu kapatmada kapanmayanın nedeni: Türkçede sunucunun metni, İngilizcede kodundan; mağazada "sale"', async () => {
    const { atlamaNedeni } = await load('src/pages/cash/OpenChecks.tsx');
    const s = (code: string, reason = 'Sunucunun metni') => ({ code, reason });
    for (const kod of ['changed', 'order_closed', 'paid', 'baska']) for (const magaza of [true, false]) expect(atlamaNedeni(s(kod), 'tr', magaza)).toBe(kod === 'changed' && magaza ? 'Siz listeye baktıktan sonra değişti; satışı açıp bakın ya da yeniden deneyin' : 'Sunucunun metni');
    expect(atlamaNedeni(s('changed'), 'en', true)).toBe('It changed after you opened the list; open the sale and check, or try again');
    expect(atlamaNedeni(s('changed'), 'en', false)).toBe('It changed after you opened the list; open the bill and check, or try again');
    expect(atlamaNedeni(s('order_closed'), 'en', true)).toBe('It was closed in the meantime');
    for (const kod of ['online', 'platform', 'okc', 'paid', 'room', 'editing']) {
      expect(atlamaNedeni(s(kod), 'en', true), kod).not.toMatch(/[çğışöüİ]|\bbill\b/);
      expect(atlamaNedeni(s(kod), 'en', true), kod).not.toBe('Sunucunun metni');
    }
    expect(atlamaNedeni(s('baska'), 'en', true)).toBe('Sunucunun metni');
  });

  it('ödenmez penceresinin alt satırı: Türkçe ödeme ekranınınkiyle aynı, İngilizcede İngilizce', async () => {
    const { odenmezSubtitle } = await load('src/pages/cash/OpenChecks.tsx');
    const k = (total: number, empty = false) => ({ total, empty, items: empty ? 0 : 1 });
    const trT = (a: DilAnahtari, d?: Record<string, string | number>) => cevir('tr', a, d);
    const enT = (a: DilAnahtari, d?: Record<string, string | number>) => cevir('en', a, d);
    expect(odenmezSubtitle([k(1000), k(2900), k(0, true)], false, trT)).toBe(`2 adisyon: ${compCloseSubtitle('odenmez', tl(3900))}. 1 boş adisyon silinir`);
    expect(odenmezSubtitle([k(1000)], true, trT)).toBe("1 adisyon ciro dışı kapanır; seçilen kişinin adına ödenmez olarak raporda ve Z'de ayrı görünür");
    for (const blind of [true, false]) expect(turkce(odenmezSubtitle([k(1000), k(0, true)], blind, enT))).toBeNull();
  });

  it('Türkçe mağazada "satış": adisyon diyen her metnin mağazadaki hâli var, kafede ve İngilizcede metin aynı', async () => {
    const { satisAnahtari } = await load('src/lib/magaza-dili.ts');
    const adisyonlu = (Object.keys(tr) as DilAnahtari[]).filter((a) => a.startsWith('acikSatis.') && /adisyon/i.test(tr[a]));
    expect(adisyonlu.length).toBeGreaterThan(20);
    for (const a of [...adisyonlu, 'gunSonu.acikOnce', 'gunSonu.acikVar'] as DilAnahtari[]) {
      const m = satisAnahtari(a, true) as DilAnahtari;
      expect(m, a).toBe(`${a}Magaza`);
      expect(tr[m], m).toMatch(/satış/i);
      expect(tr[m], m).not.toMatch(/adisyon/i);
      expect(en[m], m).toBe(en[a]);
      expect(satisAnahtari(a, false)).toBe(a);
    }
    // Mağazadaki hâli olmayan anahtar kendisi
    expect(satisAnahtari('acikSatis.hepsiniKapat', true)).toBe('acikSatis.hepsiniKapat');
  });
});

describe('ekranlar İngilizce (sunucu çizimi)', () => {
  let h: Harness;
  let boot: Record<string, unknown>;
  let summary: ZSummary;
  let day: Record<string, unknown>;
  let movements: unknown[];
  let acik: OpenChecksDTO;
  /** Ekranda görünen veri: kullanıcı adları, hareket açıklamaları; denetimin dışında */
  const VERI = /Müdür|Patron|Kasa(?= )|Kasa$|Buz \(market\)|Akşam|Bozuk|Pluxee|Multinet|Edenred|Setcard|Metropol|Havale \/ EFT/g;
  const metin = (html: string) => html.replace(/<[^>]+>/g, ' ').replace(/&#x27;/g, '’').replace(/\s+/g, ' ').trim();
  const temiz = (html: string) => metin(html).replace(VERI, '');

  beforeAll(async () => {
    h = await startApp();
    const { updateSettings } = await import('../server/lib/settings');
    updateSettings({ demoMode: false });
    updateSettings({ okcProvider: 'kapali', tipsEnabled: true });
    day = await h.ok('mudur', 'POST', '/cash/day/open', { openingCash: 50000 });
    const latte = h.boot.products.find((p) => p.name === 'Latte')!.id;
    const sale = async (methodId: string, tip = 0) => {
      let o = await h.ok<OrderDTO>('kasa', 'POST', '/orders', { type: 'tezgah' });
      o = await h.ok<OrderDTO>('kasa', 'POST', `/orders/${o.id}/items`, { items: [{ productId: latte, size: 'M', qty: 2 }] });
      await h.ok('kasa', 'POST', `/orders/${o.id}/payments`, { methodId, amount: o.total, ...(tip ? { tip } : { given: o.total }) });
    };
    await sale(h.boot.paymentMethods.find((m) => m.zField === 'cash')!.id);
    await sale(h.boot.paymentMethods.find((m) => m.zField === 'card')!.id, 1500);
    await h.ok('kasa', 'POST', '/cash/movements', { kind: 'harcama', amount: 12550, description: 'Buz (market)' });
    await h.ok('patron', 'POST', '/cash/movements', { kind: 'teslim', amount: 20000, description: 'Akşam', recipientName: 'Banka' });
    await h.ok('kasa', 'POST', '/cash/movements', { kind: 'giris', amount: 5000, description: 'Bozuk' });
    await h.ok('kasa', 'POST', '/orders', { type: 'tezgah' });
    let o3 = await h.ok<OrderDTO>('kasa', 'POST', '/orders', { type: 'tezgah' });
    o3 = await h.ok<OrderDTO>('kasa', 'POST', `/orders/${o3.id}/items`, { items: [{ productId: latte, size: 'M', qty: 3 }] });
    await h.ok('kasa', 'POST', `/orders/${o3.id}/payments`, { methodId: h.boot.paymentMethods.find((m) => m.zField === 'cash')!.id, amount: 1000, given: 1000 });
    const cash = await h.ok<{ summary: ZSummary; movements: unknown[] }>('mudur', 'GET', '/cash/day');
    summary = cash.summary;
    movements = cash.movements;
    acik = await h.ok<OpenChecksDTO>('mudur', 'GET', '/cash/open-orders');
    // Ödeme türlerinin adı veridir (şubenin kendi adları): İngilizce adlı şube gibi
    const ad: Record<string, string> = { Nakit: 'Cash', 'Kredi kartı': 'Card' };
    const b = await h.ok<Record<string, unknown> & { paymentMethods: { name: string }[] }>('mudur', 'GET', '/bootstrap');
    boot = { ...b, paymentMethods: b.paymentMethods.map((m) => ({ ...m, name: ad[m.name] ?? m.name })) };
    summary = { ...summary, payments: summary.payments.map((p) => ({ ...p, name: ad[p.name] ?? p.name })) };
  });
  afterAll(() => h.cleanup());

  /** Sunucu çiziminde zustand ilk durumu okur (useSyncExternalStore'un sunucu görüntüsü): ilk durum yerinde değişir */
  async function ciz(el: (m: Record<string, FC<Record<string, unknown>>>) => ReturnType<typeof createElement>, o: { acik?: OpenChecksDTO; boot?: Record<string, unknown>; perms?: string[] } = {}) {
    const { QueryClient, QueryClientProvider } = await import('@tanstack/react-query');
    const { MemoryRouter } = await import('react-router');
    const { useAuth } = await load('src/lib/auth.ts');
    Object.assign(useAuth.getInitialState(), { me: { id: 'u', name: 'Müdür', role: 'mudur', permissions: o.perms ?? ['kasa.gun', 'kasa.rakam', 'kasa.hareket', 'siparis.al', 'odeme.al', 'siparis.iptal', 'siparis.odenmez'] } });
    const qc = new QueryClient();
    qc.setQueryData(['bootstrap'], o.boot ?? boot);
    qc.setQueryData(['orders', 'gun-sonu', (day as { id: string }).id], o.acik ?? acik);
    const m = { ...(await load('src/pages/cash/DayCloseFlow.tsx')), ...(await load('src/pages/cash/CashCount.tsx')), ...(await load('src/pages/cash/OpenChecks.tsx')) };
    return renderToStaticMarkup(createElement(QueryClientProvider, { client: qc }, createElement(MemoryRouter, null, el(m))));
  }
  async function adim(draft: Record<string, unknown>, props: Record<string, unknown> = {}, o: Parameters<typeof ciz>[1] = {}) {
    const { useDayCloseDraft } = await load('src/lib/dayCloseDraft.ts');
    const ilk = useDayCloseDraft.getInitialState();
    const once = { ...ilk };
    Object.assign(ilk, { dayId: day.id, ...draft });
    try {
      return await ciz((m) => createElement(m.DayCloseFlow, { open: true, onClose: () => {}, day, summary, blind: false, movements, ladminPush: true, onAdd: () => {}, result: null, onResult: () => {}, onDone: () => {}, ...props }), o);
    } finally {
      for (const k of Object.keys(ilk)) delete ilk[k];
      Object.assign(ilk, once);
    }
  }

  it('gün sonu adımları: Türkçede eski metin, İngilizcede Türkçe yok', async () => {
    const trHtml = await adim({ step: 0 });
    for (const s of ['Gün sonu · Z', 'Kasayı say, devredecek nakdi seç, günü kapat', 'Açık adisyonlar · 2', 'Elle kapatılacaklar']) expect(trHtml).toContain(s);
    useDil.setState({ dil: 'en' });
    const senaryolar: [string, Record<string, unknown>, Record<string, unknown>?, Parameters<typeof ciz>[1]?][] = [
      ['açık satışlar', { step: 0 }],
      ['açık satışlar (kör)', { step: 0 }, { summary: null, blind: true }, { perms: ['kasa.gun', 'siparis.al', 'odeme.al'] }],
      ['sayım boş', { step: 1 }],
      ['sayım yazılı, eksik', { step: 1, totalText: '1000', counted: true }],
      ['sayım kör', { step: 1, totalText: '500' }, { summary: null, blind: true }, { perms: ['kasa.gun', 'siparis.al', 'odeme.al'] }],
      ['banknot sayacı', { step: 1 }, {}, { boot: { ...boot, settings: { ...(boot.settings as object), banknoteCount: true } } }],
      ['devir', { step: 2, totalText: '1000', keepText: '500', lastEdited: 'keep' }],
      ['devir, Banka', { step: 2, totalText: '1000', keepText: '0', lastEdited: 'keep', recipient: { kind: 'bank' } }],
      ['kapat, Banka', { step: 3, totalText: '1000', keepText: '500', lastEdited: 'keep', recipient: { kind: 'bank' }, counted: true }],
      ['kapat, sayımsız', { step: 3, counted: false }],
    ];
    for (const [ad, d, p, o] of senaryolar) {
      const html = await adim(d, p, o);
      expect(turkce(temiz(html)), ad).toBeNull();
    }
    const ilk = metin(await adim({ step: 0 }));
    for (const s of ['End of day · Z', 'Open sales · 2', 'Counter', 'just now', 'Close one by one · 2', 'Part of the payment is taken']) expect(ilk, s).toContain(s);
    expect(metin(await adim({ step: 3, totalText: '1000', keepText: '500', lastEdited: 'keep', recipient: { kind: 'bank' }, counted: true }))).toContain('To: Bank');
    expect(metin(await adim({ step: 3, counted: false }))).toContain('(Bank)');
  });

  it('sayım parçaları ve açık adisyon listesi İngilizce', async () => {
    useDil.setState({ dil: 'en' });
    const v = (n: number) => ({ countedCash: n, banknotes: {}, methodCounts: {}, touched: true });
    const htmls = [
      await ciz((m) => createElement(m.CashCount, { summary, value: v(summary.expectedCash - 500), onChange: () => {} })),
      await ciz((m) => createElement(m.CashCount, { summary, value: v(summary.expectedCash - 500), onChange: () => {}, cashOnly: true, baseDiff: -300 })),
      await ciz((m) => createElement(m.CashCount, { summary: null, value: v(1000), onChange: () => {} })),
      await ciz((m) => createElement(m.CashCount, { summary, value: v(summary.expectedCash), onChange: () => {} }), { boot: { ...boot, settings: { ...(boot.settings as object), banknoteCount: true } } }),
      await ciz((m) => createElement(m.SlipCounts, { summary, value: v(0), onChange: () => {} })),
      await ciz((m) => createElement(m.BanknoteRows, { banknotes: { '20000': 3 }, onSet: () => {} })),
      await ciz((m) => createElement(m.OpenChecks, { dayId: day.id })),
    ];
    for (const html of htmls) expect(turkce(temiz(html))).toBeNull();
    expect(metin(htmls[0])).toContain('Short in the till');
    expect(metin(htmls[2])).toContain('Blind count');
    expect(htmls[5]).toContain('aria-label="One more ₺200"');
  });
});

