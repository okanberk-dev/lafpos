import { randomBytes } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { MAGAZA_PROFILI } from '../scripts/olcum/katalog';
import { adaGore, asistanDisi, boyOku, KASA_ARAC_ADLARI, KASA_ARACLARI, KASA_SISTEM_ISTEMI, kalemleriOku, ONAY_BEKLER, odemeTuruBul, TEK_ISLEM_ARACLARI, verilenOku } from '@shared/kasa-asistan';
import { cevir, type DilAnahtari, en, magazaAnahtari, tr } from '@shared/dil';
import { tl } from '@shared/money';
import { PHONE_MEAL_TITLE, type PayConfirm } from '@shared/odeme-onay';
import type { BootstrapDTO, OrderDTO } from '@shared/types';
import {
  adisyonHedefi,
  type AracCalismasi,
  aracCagrisi,
  type AsistanOrtami,
  aracCalistir,
  aracKuyrugu,
  GORUSME_BITTI,
  gecersizKilmaReddi,
  gorusmeKusagi,
  ISLEM_BEKLIYOR,
  type IsSorusu,
  isSorusuMetni,
  kalemiCoz,
  kapanisNedeni,
  geriAlCalistir,
  kartMetinleri,
  oturumaBagla,
  oturumuAl,
  type ParaSorusu,
  sepetteBekleyen,
  SOZ_BASINA_TEK,
  type SonucKarti,
  soketiKapat,
} from '../src/lib/kasa-asistan';
import { asistanKorumasi, sozDefteri } from '../src/lib/sesli-onay';
import { type Harness, startApp } from './harness';

const trT = (k: DilAnahtari, d?: Record<string, string | number>) => cevir('tr', k, d);
const enT = (k: DilAnahtari, d?: Record<string, string | number>) => cevir('en', k, d);
/** Ekrandaki sorunun başlığı ve "Adisyonda şu an" satırı */
const soruMetni = (x: IsSorusu, t = trT) => ({ baslik: isSorusuMetni(x, t).baslik, simdi: isSorusuMetni(x, t).simdi });

/**
 * Kasa içi asistan (KEL-4; docs/ASISTAN-SES.md "Kasa içi asistan"): araç tanımları ve ad eşleme saf; araçlar gerçek kasa
 * sunucusuyla (geçici veritabanı) çalışır. Asıl söz: "1 latte kredi kartı" tezgâh satışını açar ve ödemeyi alır; ad,
 * boy, seçenek ya da ödeme türü tutmazsa HİÇBİR istek gitmez; ödeme ödeme penceresinin yolundan (onay, yazarkasa).
 */

describe('araç tanımları ve ad eşleme (saf)', () => {
  it('araç adları tekil, zorunlu alanlar tanımlı, dizi parametrelerin öğesi var; istemde işletme adı gömülü değil', () => {
    expect(new Set(KASA_ARAC_ADLARI).size).toBe(KASA_ARACLARI.length);
    for (const a of KASA_ARACLARI) {
      expect(a.type).toBe('client');
      expect(a.expects_response).toBe(true);
      for (const r of a.parameters.required) expect(Object.keys(a.parameters.properties)).toContain(r);
      for (const p of Object.values(a.parameters.properties)) if (p.type === 'array') expect(p.items).toBeTruthy();
    }
    expect(KASA_ARAC_ADLARI).toEqual(expect.arrayContaining(['kasa_satis_yap', 'kasa_adisyonu_ode', 'kasa_adisyona_ekle', 'kasa_urun_ara', 'kasa_tukendi']));
    expect(KASA_SISTEM_ISTEMI).not.toMatch(/affogato|tuzla|marina|\{\{isletme\}\}/i);
    // Satış ve ödeme ödeme türü olmadan çağrılmaz (ajan sorar)
    for (const ad of ['kasa_satis_yap', 'kasa_adisyonu_ode']) expect(KASA_ARACLARI.find((a) => a.name === ad)!.parameters.required).toContain('odeme_turu');
  });

  it('onay penceresi bekleyebilen araçlar süresiz (-1, yalnız yanıt beklerken); okuma araçları 1-120 sn', () => {
    const bekleyen = ['kasa_satis_yap', 'kasa_adisyona_ekle', 'kasa_adisyonu_ode', 'kasa_tukendi', 'kasa_etiket_bas'];
    for (const a of KASA_ARACLARI) {
      // ElevenLabs: istemci aracında 1-120 ya da -1; -1 yalnız expects_response ile
      if (a.response_timeout_secs === ONAY_BEKLER) expect(a.expects_response, a.name).toBe(true);
      else expect(a.response_timeout_secs, a.name).toBeGreaterThanOrEqual(1);
      expect(a.response_timeout_secs, a.name).toBeLessThanOrEqual(120);
      expect(a.response_timeout_secs === ONAY_BEKLER, a.name).toBe(bekleyen.includes(a.name));
    }
    // Tek tek çalışan işlemler süresiz araçların içinde
    for (const ad of TEK_ISLEM_ARACLARI) expect(bekleyen).toContain(ad);
    // Ajan zaman aşımında ya da hatada satışı ve ödemeyi kendiliğinden yinelemez; numara "#12" biçiminde
    expect(KASA_SISTEM_ISTEMI).toMatch(/zaman aşımı.*KENDİLİĞİNDEN YENİDEN ÇAĞIRMA/);
    expect(KASA_SISTEM_ISTEMI).toContain('"#12"');
  });

  it('ad: birebir önce, sonra sözcük başı; birden çoksa adaylar', () => {
    const l = [
      { id: '1', adlar: ['Latte'] },
      { id: '2', adlar: ['Buzlu Latte'] },
      { id: '3', adlar: ['Türk Kahvesi', 'Türk kahvesi'] },
    ];
    expect(adaGore(l, 'LATTE').tek?.id).toBe('1');
    expect(adaGore(l, 'buzlu lat').tek?.id).toBe('2');
    expect(adaGore(l, 'turk').tek?.id).toBe('3');
    expect(adaGore(l, 'lat').adaylar).toEqual(['Latte', 'Buzlu Latte']);
    // Sözcüğün ortası tutmaz
    expect(adaGore(l, 'atte')).toEqual({ tek: null, adaylar: [] });
    expect(adaGore(l, '  ')).toEqual({ tek: null, adaylar: [] });
  });

  it('satırlar: adet 1-20, en çok 10 satır, boş ad yok; denetim karakterleri atılır', () => {
    expect(kalemleriOku([{ urun: 'latte' }])).toEqual({ kalemler: [{ urun: 'latte', adet: 1, boy: null, secenekler: [], not: null }] });
    expect(kalemleriOku([{ urun: 'la\u0007tte', adet: 2, boy: 'büyük', secenekler: ['yulaf', 3], not: 'sıcak' }])).toEqual({
      kalemler: [{ urun: 'la tte', adet: 2, boy: 'büyük', secenekler: ['yulaf'], not: 'sıcak' }],
    });
    expect(kalemleriOku([])).toEqual({ hata: 'Ürün söylenmedi' });
    expect(kalemleriOku('latte')).toEqual({ hata: 'Ürün söylenmedi' });
    expect(kalemleriOku([{ urun: 'latte', adet: 21 }])).toHaveProperty('hata');
    expect(kalemleriOku([{ urun: 'latte', adet: 1.5 }])).toHaveProperty('hata');
    expect(kalemleriOku([{ urun: 'latte', adet: 0 }])).toHaveProperty('hata');
    expect(kalemleriOku(Array.from({ length: 11 }, () => ({ urun: 'latte', adet: 1 })))).toHaveProperty('hata');
    expect(kalemleriOku([{ adet: 1 }])).toEqual({ hata: 'Ürün adı boş' });
  });

  it('boy: küçük/orta → M, büyük → L, kasanın boy adları da; anlaşılmayan null', () => {
    const ad = { M: 'Medium', L: 'Large' };
    expect(boyOku('Küçük', ad)).toBe('M');
    expect(boyOku('orta', ad)).toBe('M');
    expect(boyOku('BÜYÜK', ad)).toBe('L');
    expect(boyOku('large', ad)).toBe('L');
    expect(boyOku('dev', ad)).toBeNull();
  });

  it('ödeme türü: "kredi kartı" tek kart türüne; yemek kartı birden çoksa adaylar; online, açık hesap ve mobil para alınmaz', () => {
    const turler = [
      { id: 'n', name: 'Nakit', kind: 'nakit' },
      { id: 'k', name: 'Kredi kartı', kind: 'kart' },
      { id: 'p', name: 'Pluxee', kind: 'yemek' },
      { id: 'm', name: 'Multinet', kind: 'yemek' },
      { id: 'o', name: 'Online', kind: 'online' },
      { id: 'c', name: 'Veresiye', kind: 'cari' },
    ];
    expect(odemeTuruBul('kredi kartı', turler).tek?.id).toBe('k');
    expect(odemeTuruBul('kartla', turler).tek?.id).toBe('k');
    expect(odemeTuruBul('nakit', turler).tek?.id).toBe('n');
    expect(odemeTuruBul('peşin', turler).tek?.id).toBe('n');
    expect(odemeTuruBul('multinet', turler).tek?.id).toBe('m');
    expect(odemeTuruBul('yemek kartı', turler)).toEqual({ tek: null, adaylar: ['Pluxee', 'Multinet'] });
    expect(odemeTuruBul('Veresiye', turler)).toMatchObject({ tek: null, neden: expect.stringContaining('ödeme ekranından') });
    expect(odemeTuruBul('online', turler).tek).toBeNull();
    // Kasada iki kart türü varsa adı söze uyan
    const iki = [...turler, { id: 'b', name: 'Banka kartı', kind: 'kart' }];
    expect(odemeTuruBul('kredi kartı', iki).tek?.id).toBe('k');
    expect(odemeTuruBul('kart', iki).adaylar).toEqual(['Kredi kartı', 'Banka kartı']);
  });

  it('işlem kodu soran tür (mağaza kasası, KP-18) asistanla alınmaz: kasiyer ödeme ekranına gönderilir; kodsuz türde değişen yok', () => {
    const magaza = [
      { id: 'n', name: 'Cash', kind: 'nakit' },
      { id: 'k', name: 'Card', kind: 'kart', reference: 'zorunlu' },
      { id: 'i', name: 'Bank card', kind: 'kart', reference: 'istege' },
      { id: 'mp', name: 'M-Pesa', kind: 'mobil', reference: 'zorunlu' },
    ];
    expect(asistanDisi({ kind: 'kart', reference: 'zorunlu' })).toBe(true);
    expect(asistanDisi({ kind: 'kart', reference: 'istege' })).toBe(true);
    expect(asistanDisi({ kind: 'kart' })).toBe(false);
    expect(asistanDisi({ kind: 'kart', reference: null })).toBe(false);
    expect(asistanDisi({ kind: 'nakit' })).toBe(false);
    for (const kind of ['online', 'cari', 'mobil']) expect(asistanDisi({ kind }), kind).toBe(true);
    expect(odemeTuruBul('Card', magaza)).toMatchObject({ tek: null, neden: expect.stringContaining('ödeme ekranından') });
    expect(odemeTuruBul('Bank card', magaza)).toMatchObject({ tek: null, neden: expect.stringContaining('ödeme ekranından') });
    expect(odemeTuruBul('kart', magaza).tek).toBeNull();
    expect(odemeTuruBul('cash', magaza).tek?.id).toBe('n');
    // Kafe kasası: türlerde kod ayarı yok, kart eskisi gibi asistanla alınır
    expect(odemeTuruBul('kart', [{ id: 'n', name: 'Nakit', kind: 'nakit' }, { id: 'k', name: 'Kredi kartı', kind: 'kart' }]).tek?.id).toBe('k');
    // İstemci ödeme ve satış araçları aynı kuralı kullanır
    const istemci = readFileSync(join(__dirname, '../src/lib/kasa-asistan.ts'), 'utf8');
    expect(istemci).not.toContain('ASISTAN_DISI_TURLER');
    expect(istemci.match(/asistanDisi\(/g)?.length).toBe(3);
  });

  it('verilen para kuruşa: "200" → 20000, 150.5 → 15050; boş ya da sıfır null', () => {
    expect(verilenOku('200')).toBe(20000);
    expect(verilenOku(150.5)).toBe(15050);
    expect(verilenOku('1.234,50')).toBe(123450);
    expect(verilenOku('')).toBeNull();
    expect(verilenOku(0)).toBeNull();
    expect(verilenOku('yüz')).toBeNull();
  });

  it('asistan metinlerinin İngilizcesi var, yer tutucular aynı', () => {
    const anahtarlar = Object.keys(tr).filter((k) => k.startsWith('asistan.'));
    expect(anahtarlar.length).toBeGreaterThan(20);
    for (const k of anahtarlar) expect(en[k as keyof typeof en], k).toBeTruthy();
  });

  it('sonuç kartı sözlükten yazılır: araçların kullandığı her anahtar iki dilde var; veri (ürün adı) çevrilmez', () => {
    const kaynak = readFileSync(join(__dirname, '../src/lib/kasa-asistan.ts'), 'utf8');
    const kullanilan = new Set([...kaynak.matchAll(/'(asistan\.kart\.[\w.]+)'/g)].map((m) => m[1]!));
    expect(kullanilan.size).toBeGreaterThan(25);
    for (const k of kullanilan) {
      expect(Object.hasOwn(tr, k), `${k} tr.ts'te yok`).toBe(true);
      expect(en[k as DilAnahtari], `${k} en.ts'te yok`).toBeTruthy();
    }
    // Kartta Türkçe metin gömülü değil: başlık ve satırlar ya anahtar ya veri
    expect(kaynak).not.toMatch(/baslik: `/);
    const kart: SonucKarti = {
      ton: 'ok',
      adisyon: { anahtar: 'asistan.kart.tur.tezgah', degerler: { no: 14 } },
      baslik: { anahtar: 'asistan.kart.odeme', degerler: { tutar: tl(9000), tur: 'Kredi kartı' } },
      satirlar: [{ ham: '1× Latte' }, { anahtar: 'asistan.kart.kapandi' }, { anahtar: 'asistan.kart.paraUstu', degerler: { tutar: tl(1000) } }],
    };
    expect(kartMetinleri(kart, (k, d) => cevir('tr', k, d))).toEqual({ baslik: `#14 Tezgâh · ${tl(9000)} · Kredi kartı`, satirlar: ['1× Latte', 'Ödendi, kapandı', `Para üstü ${tl(1000)}`] });
    expect(kartMetinleri(kart, (k, d) => cevir('en', k, d))).toEqual({ baslik: `#14 Counter · ${tl(9000)} · Kredi kartı`, satirlar: ['1× Latte', 'Paid and closed', `Change ${tl(1000)}`] });
    expect(kartMetinleri({ ...kart, adisyon: { anahtar: 'asistan.kart.adisyonMasa', degerler: { no: 3, masa: 'B3' } }, baslik: { anahtar: 'asistan.kart.eklendi' } }, (k, d) => cevir('en', k, d)).baslik).toBe('#3 B3 · added');
  });

  it('araç sırası: satış, ekleme ya da ödeme sürerken gelen ikincisi yapılmaz; okuma sıraya girer; biten işlemden sonra yenisi çalışır', async () => {
    const k = aracKuyrugu();
    const sira: string[] = [];
    let birak!: () => void;
    const onay = new Promise<void>((r) => (birak = r));
    const ok = (ad: string): AracCalismasi => ({ ajana: { tamam: true, ad } });
    const satis = k.ekle('kasa_satis_yap', async () => (await onay, sira.push('satis'), ok('satis')), String);
    expect(satis.reddedildi).toBe(false);
    expect(k.bekleyen()).toBe(1);
    // Kişi onay penceresindeyken ajan ödemeyi ya da satışı yeniden ister: hiçbir şey çalışmaz, hemen yanıt
    let calisti = false;
    for (const ad of ['kasa_satis_yap', 'kasa_adisyonu_ode', 'kasa_adisyona_ekle', 'kasa_etiket_bas']) {
      const r = k.ekle(ad, async () => ((calisti = true), ok(ad)), String);
      expect(r.reddedildi, ad).toBe(true);
      expect((await r.sonuc).ajana).toEqual({ tamam: false, hata: ISLEM_BEKLIYOR, bekleyenIslem: true });
    }
    // Okuma aracı reddedilmez, satıştan sonra çalışır
    const okuma = k.ekle('kasa_urun_ara', async () => (sira.push('okuma'), ok('okuma')), String);
    expect(okuma.reddedildi).toBe(false);
    birak();
    expect((await satis.sonuc).ajana).toEqual({ tamam: true, ad: 'satis' });
    await okuma.sonuc;
    expect(sira).toEqual(['satis', 'okuma']);
    expect(calisti).toBe(false);
    expect(k.bekleyen()).toBe(0);
    // Biten satıştan sonra yenisi çalışır; atan araç ajana hata döner, sıra sürer
    const hata = k.ekle('kasa_satis_yap', async () => {
      throw new Error('kopuk');
    }, (e) => (e instanceof Error ? e.message : 'x'));
    expect(hata.reddedildi).toBe(false);
    expect((await hata.sonuc).ajana).toEqual({ tamam: false, hata: 'kopuk' });
    expect((await k.ekle('kasa_adisyonu_ode', async () => ok('ode'), String).sonuc).ajana).toEqual({ tamam: true, ad: 'ode' });
  });
});

describe('görüşmenin kuşağı (bitmiş görüşmenin işi yenisine dokunmaz)', () => {
  const ertelenmis = <T,>() => {
    let coz!: (v: T) => void;
    let reddet!: (e: unknown) => void;
    const p = new Promise<T>((a, b) => ((coz = a), (reddet = b)));
    return { p, coz, reddet };
  };

  it('bağlanırken görüşme bitirilirse adres gelince soket açılmaz, hata da gösterilmez; yenisi başladıysa eskisi düşer', async () => {
    const k = gorusmeKusagi();
    const d = ertelenmis<string>();
    const benim = k.yeni();
    const bekle = oturumuAl(k, benim, () => d.p);
    k.yeni(); // bitir (düğme, kilit, çıkış)
    d.coz('wss://adres');
    expect(await bekle).toBe('eski');
    // Hata da eski görüşmenin: ekranda gösterilmez
    const h2 = ertelenmis<string>();
    const ikinci = k.yeni();
    const bekle2 = oturumuAl(k, ikinci, () => h2.p);
    const ucuncu = k.yeni(); // yeni baslat
    h2.reddet(new Error('ağ'));
    expect(await bekle2).toBe('eski');
    // Güncel görüşme adresini de hatasını da alır
    expect(await oturumuAl(k, ucuncu, async () => 'wss://yeni')).toEqual({ oturum: 'wss://yeni' });
    const hata = new Error('sınır');
    expect(await oturumuAl(k, ucuncu, async () => Promise.reject(hata))).toEqual({ hata });
  });

  it('yeni soketten önce eskisi susturulup kapanır', () => {
    let kapandi = 0;
    const eski = { onclose: (() => {}) as unknown, close: () => void kapandi++ };
    soketiKapat(eski);
    expect(eski.onclose).toBeNull();
    expect(kapandi).toBe(1);
    expect(() => soketiKapat(null)).not.toThrow();
  });

  it('araç sürerken görüşme biterse sonucu yeni sokete düşmez; kart aynı oturumda görünür, oturum kapandıysa düşer', async () => {
    const k = gorusmeKusagi();
    const ot = gorusmeKusagi();
    const oturum = { kusak: ot, benim: ot.simdi() };
    const kuyruk = aracKuyrugu();
    const kayit = { kart: [] as SonucKarti[], gonder: [] as string[], calisiyor: 0 };
    const cikis = {
      calisiyor: (f: 1 | -1) => void (kayit.calisiyor += f),
      kart: (x: SonucKarti) => void kayit.kart.push(x),
      gonder: (id: string) => void kayit.gonder.push(id),
      hataMetni: String,
    };
    const kart: SonucKarti = { ton: 'ok', baslik: { anahtar: 'asistan.kart.kapandi' }, satirlar: [] };
    const d = ertelenmis<AracCalismasi>();
    const eski = k.yeni();
    let basladi = false;
    const is = aracCagrisi({ kuyruk, kusak: k, benim: eski, oturum }, { ad: 'kasa_satis_yap', cagriId: 'c1' }, () => ((basladi = true), d.p), cikis);
    expect(kayit.calisiyor).toBe(1);
    await new Promise((r) => setTimeout(r, 0));
    expect(basladi).toBe(true);
    // Onay penceresi açıkken görüşme bitti (düğme ya da ElevenLabs bağlantıyı kapattı; boşta kalma araç sürerken bitirmez),
    // sonra yeni görüşme açıldı;
    // kasiyer aynı: onayladığı satış kasada yapıldı, kartı görür (yoksa yapılmadı sanıp yineler). Sonuç yeni sokete gitmez
    k.yeni();
    const yeni = k.yeni();
    d.coz({ ajana: { tamam: true }, kart });
    await is;
    expect(kayit.kart).toEqual([kart]);
    expect(kayit.gonder).toEqual([]);
    // Bitişte sıfırlanan sayaç yeniden düşmez (yeni görüşmenin aracı sayılıyor olabilir)
    expect(kayit.calisiyor).toBe(1);
    // Yeni görüşmenin aracı normal: kart ve sonuç
    await aracCagrisi({ kuyruk, kusak: k, benim: yeni, oturum }, { ad: 'kasa_urun_ara', cagriId: 'c2' }, async () => ({ ajana: { tamam: true }, kart }), cikis);
    expect(kayit.kart).toEqual([kart, kart]);
    expect(kayit.gonder).toEqual(['c2']);
    // Bitmiş görüşmenin soketinden gelen çağrı hiç çalışmaz
    let calisti = false;
    await aracCagrisi({ kuyruk, kusak: k, benim: eski, oturum }, { ad: 'kasa_satis_yap', cagriId: 'c3' }, async () => ((calisti = true), { ajana: {} }), cikis);
    expect(calisti).toBe(false);
    expect(kayit.gonder).toEqual(['c2']);
    // Oturum kapandı (kilit, çıkış) ve görüşme bitti: onaylanan satışın kartı sonraki kasiyerin listesine düşmez
    const d2 = ertelenmis<AracCalismasi>();
    const son = aracCagrisi({ kuyruk, kusak: k, benim: yeni, oturum }, { ad: 'kasa_satis_yap', cagriId: 'c4' }, () => d2.p, cikis);
    await new Promise((r) => setTimeout(r, 0));
    ot.yeni();
    k.yeni();
    d2.coz({ ajana: { tamam: true }, kart });
    await son;
    expect(kayit.kart).toEqual([kart, kart]);
    expect(kayit.gonder).toEqual(['c2']);
  });

  it('görüşme bitince sırada bekleyen araç hiç çalışmaz: satış ve ödeme kendiliğinden yapılmaz', async () => {
    const k = gorusmeKusagi();
    const ot = gorusmeKusagi();
    const oturum = { kusak: ot, benim: ot.simdi() };
    const kuyruk = aracKuyrugu();
    const sira: string[] = [];
    const kayit = { kart: [] as SonucKarti[], gonder: [] as string[] };
    const cikis = { calisiyor: () => {}, kart: (x: SonucKarti) => void kayit.kart.push(x), gonder: (id: string) => void kayit.gonder.push(id), hataMetni: String };
    const kart: SonucKarti = { ton: 'ok', baslik: { anahtar: 'asistan.kart.kapandi' }, satirlar: [] };
    const d = ertelenmis<AracCalismasi>();
    const benim = k.yeni();
    // Ajan aynı turda tükendi ve satış ister; tükendi sitenin yanıtını beklerken kişi "Görüşmeyi bitir"e basar (ya da
    // ElevenLabs bağlantıyı kapatır; boşta kalma araç sürerken bitirmez)
    const tukendi = aracCagrisi({ kuyruk, kusak: k, benim, oturum }, { ad: 'kasa_tukendi', cagriId: 't1' }, () => (sira.push('tukendi'), d.p), cikis);
    await new Promise((r) => setTimeout(r, 0));
    expect(sira).toEqual(['tukendi']);
    const satis = aracCagrisi({ kuyruk, kusak: k, benim, oturum }, { ad: 'kasa_satis_yap', cagriId: 's1' }, async () => (sira.push('SATIS'), { ajana: { tamam: true }, kart }), cikis);
    const okuma = aracCagrisi({ kuyruk, kusak: k, benim, oturum }, { ad: 'kasa_urun_ara', cagriId: 'u1' }, async () => (sira.push('URUN'), { ajana: { tamam: true } }), cikis);
    // Sıranın kendisi sürer (sonraki görüşmenin işi için): kuşağa bağlı olmayan iş çalışır
    const sonraki = kuyruk.ekle('kasa_urun_ara', async () => (sira.push('sonraki'), { ajana: { tamam: true } }), String);
    k.yeni();
    d.coz({ ajana: { tamam: true }, kart });
    await Promise.all([tukendi, satis, okuma, sonraki.sonuc]);
    // Başlamış tükendi biter (sonucu düşer, kartı aynı kasiyere görünür); o görüşmeden sıradaki satış ve okuma hiç
    // çalışmaz, kartı ve sonucu da yok
    expect(sira).toEqual(['tukendi', 'sonraki']);
    expect(kayit.kart).toEqual([kart]);
    expect(kayit.gonder).toEqual([]);
    // Sıra tıkanmaz: bekleyen işlem sayacı boşaldı, yeni görüşmenin satışı çalışır
    expect(kuyruk.bekleyen()).toBe(0);
    const yeni = k.yeni();
    await aracCagrisi({ kuyruk, kusak: k, benim: yeni, oturum }, { ad: 'kasa_satis_yap', cagriId: 's2' }, async () => (sira.push('SATIS2'), { ajana: { tamam: true }, kart }), cikis);
    expect(sira).toEqual(['tukendi', 'sonraki', 'SATIS2']);
    expect(kayit.gonder).toEqual(['s2']);
    expect(kayit.kart).toEqual([kart, kart]);
    expect(GORUSME_BITTI).toMatch(/yapılmadı/);
  });

  it('sırada satış varken gelen ödeme reddi hemen ajana gider, çalışıyor sayacı artmaz', async () => {
    const k = gorusmeKusagi();
    const benim = k.yeni();
    const ot = gorusmeKusagi();
    const oturum = { kusak: ot, benim: ot.simdi() };
    const kuyruk = aracKuyrugu();
    const gonder: [string, Record<string, unknown>][] = [];
    let calisiyor = 0;
    const cikis = { calisiyor: (f: 1 | -1) => void (calisiyor += f), kart: () => {}, gonder: (id: string, a: Record<string, unknown>) => void gonder.push([id, a]), hataMetni: String };
    const d = ertelenmis<AracCalismasi>();
    const satis = aracCagrisi({ kuyruk, kusak: k, benim, oturum }, { ad: 'kasa_satis_yap', cagriId: 's1' }, () => d.p, cikis);
    await aracCagrisi({ kuyruk, kusak: k, benim, oturum }, { ad: 'kasa_adisyonu_ode', cagriId: 'o1' }, async () => ({ ajana: { tamam: true } }), cikis);
    expect(gonder).toEqual([['o1', { tamam: false, hata: ISLEM_BEKLIYOR, bekleyenIslem: true }]]);
    expect(calisiyor).toBe(1);
    d.coz({ ajana: { tamam: true } });
    await satis;
    expect(gonder.map(([id]) => id)).toEqual(['o1', 's1']);
    expect(calisiyor).toBe(0);
  });
});

// ─── Kasanın uçlarıyla ───────────────────────────────────────────────────────

let h: Harness;
const P2 = 'p-asistan-latte';
const P1 = 'p-asistan-kahve';
const SUT = 'g-asistan-sut';
const TAT = 'g-asistan-tat';
const [NORMAL, YULAF, SADE, TATLI] = ['i-asistan-normal', 'i-asistan-yulaf', 'i-asistan-sade', 'i-asistan-tatli'];

class HataYaniti extends Error {
  constructor(
    readonly code: string | null,
    m: string,
    readonly status = 409,
  ) {
    super(m);
  }
}

beforeAll(async () => {
  h = await startApp();
  await h.ok('kasa', 'POST', '/cash/day/open', { openingCash: 0 });
  const { db, schema } = await import('../server/db/client');
  const category = db.select().from(schema.categories).all()[0]!;
  db.insert(schema.products)
    .values([
      { id: P2, categoryId: category.id, name: 'Zeytin Latte', price: 9000, priceL: 10500, kdvRate: 10, sort: 998 },
      { id: P1, categoryId: category.id, name: 'Zeytin Kahve', price: 7000, kdvRate: 10, sort: 999 },
    ])
    .run();
  db.insert(schema.optionGroups)
    .values([
      { id: SUT, name: 'Süt', kind: 'single', required: false, maxSelect: 1, sort: 1 },
      { id: TAT, name: 'Tatlılık', kind: 'single', required: true, maxSelect: 1, sort: 2 },
    ])
    .run();
  db.insert(schema.optionItems)
    .values([
      { id: NORMAL, groupId: SUT, name: 'Normal süt', price: 0, isDefault: true, sort: 0 },
      { id: YULAF, groupId: SUT, name: 'Yulaf sütü', price: 1500, sort: 1 },
      { id: SADE, groupId: TAT, name: 'Sade', price: 0, sort: 0 },
      { id: TATLI, groupId: TAT, name: 'Tatlı', price: 0, sort: 1 },
    ])
    .run();
  db.insert(schema.productOptionGroups)
    .values([
      { productId: P2, groupId: SUT, sort: 0 },
      { productId: P1, groupId: TAT, sort: 0 },
    ])
    .run();
});
afterAll(() => h.cleanup());

function ortamOf(who: string, degis?: (b: BootstrapDTO) => BootstrapDTO, ek: Partial<AsistanOrtami> = {}) {
  let boot: BootstrapDTO;
  const kayit = { yazdir: [] as string[], sor: [] as PayConfirm[], sorular: [] as ParaSorusu[], sayim: 0, teyit: 0, ac: [] as string[], postlar: [] as string[], govdeler: [] as [string, unknown][] };
  const req = async <T,>(method: string, yol: string, govde?: unknown): Promise<T> => {
    const r = await h.call<T & { error?: string; code?: string }>(who, method, yol, govde);
    if (r.status !== 200) {
      const j = r.json as { error?: string; code?: string };
      throw new HataYaniti(j?.code ?? null, j?.error ?? `HTTP ${r.status}`, r.status);
    }
    return r.json as T;
  };
  const o: AsistanOrtami = {
    boot: () => boot,
    can: (p) => boot.me.permissions.includes(p),
    get: (y) => req('GET', y),
    post: (y, g) => {
      kayit.postlar.push(y);
      kayit.govdeler.push([y, g]);
      return req('POST', y, g ?? {});
    },
    yetkiliyle: async (fn) => fn(),
    // Her satış ve ödeme sorulur (`sorular`); `sor`: ödeme penceresinin kendi onayı da varsa
    sor: async (soru) => {
      kayit.sorular.push(soru);
      if (soru.ask) kayit.sor.push(soru.ask);
      return true;
    },
    geriSayim: async () => (kayit.sayim++, true),
    teyit: async () => (kayit.teyit++, true),
    koruma: { ...asistanKorumasi(sozDefteri()), paraHakki: () => true, sozdeGecer: () => true },
    bekleyenKalem: () => false,
    isSirada: () => false,
    yazdir: (_order, p) => void kayit.yazdir.push(p.id),
    nushaBurada: () => false,
    ac: (y) => void kayit.ac.push(y),
    tazele: () => {},
    istekKimligi: () => randomBytes(16).toString('hex'),
    hataMetni: (e) => (e instanceof Error ? e.message : String(e)),
    hataKodu: (e) => (e instanceof HataYaniti ? e.code : null),
    hataDurumu: (e) => (e instanceof HataYaniti ? e.status : null),
    simdi: Date.now,
    ...ek,
  };
  const tazele = async () => {
    const b = await req<BootstrapDTO>('GET', '/bootstrap');
    boot = degis ? degis(b) : b;
  };
  return { o, kayit, tazele };
}

const acikSayisi = async () => (await h.ok<OrderDTO[]>('patron', 'GET', '/orders?status=acik&limit=500')).length;
const adisyon = (id: string) => h.ok<OrderDTO>('patron', 'GET', `/orders/${id}`);
const sonAdisyon = async () => (await h.ok<OrderDTO[]>('patron', 'GET', '/orders?status=tum&limit=1'))[0]!;

describe('satış ve ödeme (kasanın uçlarıyla)', () => {
  it('"1 zeytin latte kredi kartı": tezgâh satışı Orta boyla açılır, ödeme alınır, adisyon kapanır, fiş basılır', async () => {
    const { o, kayit, tazele } = ortamOf('kasa');
    await tazele();
    const r = await aracCalistir(o, 'kasa_satis_yap', { kalemler: [{ urun: 'zeytin latte', adet: 1 }], odeme_turu: 'kredi kartı' });
    expect(r.ajana).toMatchObject({ tamam: true, tutar: tl(9000), odemeTuru: 'Kredi kartı', durum: 'ödendi, adisyon kapandı' });
    expect(r.kart?.ton).toBe('ok');
    const a = await adisyon(String(r.kart!.ac!.yol.split('/').pop()));
    // Kart sözlükten: Türkçede ekrandaki metin, İngilizcede çevirisi; kalem satırı veri
    const kartTr = kartMetinleri(r.kart!, (k, d) => cevir('tr', k, d));
    expect(kartTr).toEqual({ baslik: `#${a.no} Tezgâh · ${tl(9000)} · Kredi kartı`, satirlar: ['1× Zeytin Latte (Orta)', 'Ödendi, kapandı'] });
    expect(kartMetinleri(r.kart!, (k, d) => cevir('en', k, d)).satirlar).toEqual(['1× Zeytin Latte (Orta)', 'Paid and closed']);
    expect(a.status).toBe('kapali');
    expect(a.type).toBe('tezgah');
    expect(a.items).toHaveLength(1);
    expect(a.items[0]).toMatchObject({ productId: P2, size: 'M', qty: 1, held: false });
    // İsteğe bağlı grubun varsayılanı (Normal süt) gönderilir; ücretsiz, tutar değişmez
    expect(a.items[0]!.options.map((x) => x.itemId)).toEqual([NORMAL]);
    expect(a.payments.map((p) => [p.methodName, p.amount])).toEqual([['Kredi kartı', 9000]]);
    expect(kayit.yazdir).toHaveLength(1);
    // Yazarkasa kapalı, kart: ödeme penceresinin kendi onayı yok; asistanın iki aşamalı sorusu hep sorulur, tutar ve
    // kalemler sunucunun adisyonundan
    expect(kayit.sor).toEqual([]);
    expect(kayit.sorular).toEqual([{ adisyonId: a.id, adisyon: { anahtar: 'asistan.kart.tur.tezgah', degerler: { no: a.no } }, tutar: 9000, tur: 'Kredi kartı', verilen: null, satirlar: [{ ham: '1× Zeytin Latte (Orta)' }], ask: null, tekrar: null }]);
  });

  it('satış her seferinde YENİ tezgâh adisyonu açar: kasiyerin ekrandaki tezgâh taslağına dokunmaz', async () => {
    const { o, kayit, tazele } = ortamOf('kasa');
    await tazele();
    // Bu sekmenin tezgâh taslağı (kasiyer ekranda; gönderilmemiş kalemleri yalnız tarayıcıda)
    const taslak = await h.ok<OrderDTO>('kasa', 'POST', '/orders', { type: 'tezgah' });
    const r = await aracCalistir(o, 'kasa_satis_yap', { kalemler: [{ urun: 'zeytin latte', adet: 1 }], odeme_turu: 'kredi kartı' });
    expect(r.ajana).toMatchObject({ tamam: true });
    const satilan = String(r.kart!.ac!.yol.split('/').pop());
    expect(satilan).not.toBe(taslak.id);
    // İstek taslağı yeniden kullanmayı istemez (`reuse` yok)
    expect(kayit.govdeler.find(([y]) => y === '/orders')).toEqual(['/orders', { type: 'tezgah' }]);
    const t = await adisyon(taslak.id);
    expect(t.status).toBe('acik');
    expect(t.items).toEqual([]);
    expect(t.payments).toEqual([]);
  });

  it('adisyonda ekranda gönderilmemiş kalem varsa asistan ödeme almaz: kasiyer ekrandan tamamlar', async () => {
    const { o, kayit, tazele } = ortamOf('kasa');
    await tazele();
    await aracCalistir(o, 'kasa_adisyona_ekle', { adisyon: 'B4', kalemler: [{ urun: 'zeytin latte', adet: 1 }] });
    const a = (await h.ok<OrderDTO[]>('patron', 'GET', '/orders?status=acik&limit=500')).find((x) => x.tableName === 'B4')!;
    const bekleyen: string[] = [];
    o.bekleyenKalem = (id) => (bekleyen.push(id), id === a.id);
    const r = await aracCalistir(o, 'kasa_adisyonu_ode', { adisyon: 'B4', odeme_turu: 'kredi kartı' });
    expect(bekleyen).toContain(a.id);
    expect(r.ajana).toMatchObject({ tamam: false, hata: expect.stringContaining('gönderilmemiş kalem') });
    expect(r.kart).toMatchObject({ ton: 'uyari', ac: { tur: 'odeme' } });
    expect(r.kart!.satirlar).toContainEqual({ anahtar: 'asistan.kart.bekleyenKalem' });
    expect(kayit.postlar.some((y) => y.endsWith('/payments'))).toBe(false);
    expect((await adisyon(a.id)).status).toBe('acik');
    // Sepet boşalınca (kasiyer gönderdi) ödeme alınır
    o.bekleyenKalem = () => false;
    expect((await aracCalistir(o, 'kasa_adisyonu_ode', { adisyon: 'B4', odeme_turu: 'kredi kartı' })).ajana).toMatchObject({ tamam: true, durum: 'ödendi, adisyon kapandı' });
  });

  it('onay penceresi açıkken gelen ikinci satış yapılmaz: tek adisyon açılır, ödeme bir kez alınır', async () => {
    const harici = (b: BootstrapDTO): BootstrapDTO => ({ ...b, paymentMethods: b.paymentMethods.map((m) => (m.name === 'Multinet' ? { ...m, collectVia: 'harici' } : m)) });
    let birak!: (v: boolean) => void;
    const onayda = new Promise<boolean>((r) => (birak = r));
    let pencereAcildi!: () => void;
    const soruldu = new Promise<void>((r) => (pencereAcildi = r));
    const { o, kayit, tazele } = ortamOf('kasa', harici, {
      sor: async ({ ask }) => {
        kayit.sor.push(ask!);
        pencereAcildi();
        return onayda;
      },
    });
    await tazele();
    const once = (await h.ok<OrderDTO[]>('patron', 'GET', '/orders?status=tum&limit=500')).length;
    const k = aracKuyrugu();
    const p = { kalemler: [{ urun: 'zeytin latte', adet: 1 }], odeme_turu: 'multinet' };
    const ilk = k.ekle('kasa_satis_yap', () => aracCalistir(o, 'kasa_satis_yap', p), String);
    await soruldu;
    // Ajan zaman aşımından sonra aynı satışı yeniden ister
    const ikinci = k.ekle('kasa_satis_yap', () => aracCalistir(o, 'kasa_satis_yap', p), String);
    expect(ikinci.reddedildi).toBe(true);
    expect((await ikinci.sonuc).ajana).toMatchObject({ tamam: false, bekleyenIslem: true });
    birak(true);
    expect((await ilk.sonuc).ajana).toMatchObject({ tamam: true });
    expect(kayit.sor).toHaveLength(1);
    expect(kayit.postlar.filter((y) => y === '/orders')).toHaveLength(1);
    expect(kayit.postlar.filter((y) => y.endsWith('/payments'))).toHaveLength(1);
    expect((await h.ok<OrderDTO[]>('patron', 'GET', '/orders?status=tum&limit=500')).length).toBe(once + 1);
  });

  it('kalemler eklenemezse ya da yetkili onayından vazgeçilirse satışın açtığı boş tezgâh adisyonu kapanır (açık listede birikmez)', async () => {
    const once = await acikSayisi();
    const satis = { kalemler: [{ urun: 'zeytin latte', adet: 1 }], odeme_turu: 'kredi kartı' };
    // Yetkili PIN'inden vazgeçildi
    const vazgec = ortamOf('kasa', undefined, { yetkiliyle: async () => null });
    await vazgec.tazele();
    expect((await aracCalistir(vazgec.o, 'kasa_satis_yap', satis)).ajana).toMatchObject({ tamam: false, hata: expect.stringContaining('vazgeçildi') });
    const iptal = vazgec.kayit.postlar.filter((y) => y.endsWith('/cancel'));
    expect(iptal).toHaveLength(1);
    expect((await adisyon(iptal[0]!.split('/')[2]!)).status).toBe('iptal');
    expect(vazgec.kayit.postlar.some((y) => y.endsWith('/payments'))).toBe(false);
    expect(await acikSayisi()).toBe(once);
    // Vazgeçilen masa eklemesi "eklendi" demez. Masaya açılan adisyon kapatılmaz: başka cihazda açılmış olabilir (sunucu
    // masanın açık adisyonunu döner)
    const masa = await aracCalistir(vazgec.o, 'kasa_adisyona_ekle', { adisyon: 'B10', kalemler: satis.kalemler });
    expect(masa.ajana).toMatchObject({ tamam: false, hata: expect.stringContaining('vazgeçildi') });
    expect(masa.kart).toBeUndefined();
    expect(vazgec.kayit.postlar.filter((y) => y.endsWith('/cancel'))).toHaveLength(1);
    const b10 = (await h.ok<OrderDTO[]>('patron', 'GET', '/orders?status=acik&limit=500')).find((x) => x.tableName === 'B10')!;
    expect(b10.items).toEqual([]);
    await h.ok('kasa', 'POST', `/orders/${b10.id}/cancel`, { reason: '' });
    expect(await acikSayisi()).toBe(once);
    // Ürün menü okunduktan sonra tükendi: kasa 409 döner, açılan tezgâh adisyonu kapanır
    const { o, kayit, tazele } = ortamOf('kasa');
    await tazele();
    const patron = ortamOf('patron');
    await patron.tazele();
    expect((await aracCalistir(patron.o, 'kasa_tukendi', { ad: 'zeytin latte', tur: 'urun', satista: false })).ajana).toMatchObject({ tamam: true });
    try {
      expect((await aracCalistir(o, 'kasa_satis_yap', satis)).ajana).toEqual({ tamam: false, hata: 'Zeytin Latte tükendi' });
      expect(kayit.postlar.filter((y) => y.endsWith('/cancel'))).toHaveLength(1);
      expect(await acikSayisi()).toBe(once);
    } finally {
      await aracCalistir(patron.o, 'kasa_tukendi', { ad: 'zeytin latte', tur: 'urun', satista: true });
    }
  });

  it('sitenin siparişi kasanın adisyonuyla aynı numarada: seçilen aday kasa adisyonunu öder, sitenin siparişine dokunulmaz', async () => {
    const { o, kayit, tazele } = ortamOf('kasa');
    await tazele();
    expect((await aracCalistir(o, 'kasa_adisyona_ekle', { adisyon: 'B6', kalemler: [{ urun: 'zeytin latte', adet: 1 }] })).ajana).toMatchObject({ tamam: true });
    const kasa = (await h.ok<OrderDTO[]>('patron', 'GET', '/orders?status=acik&limit=500')).find((x) => x.tableName === 'B6')!;
    // Sitenin siparişi sitenin numarasını taşır (server/sync/laffogato-orders.ts `no: o.orderNo`)
    const { db, schema } = await import('../server/db/client');
    const { eq } = await import('drizzle-orm');
    const site = 'o-asistan-site';
    const an = Date.now();
    db.insert(schema.orders).values({ id: site, dayId: kasa.dayId, no: kasa.no, type: 'online', status: 'acik', openedAt: an, source: 'laffogato', extId: 'site-asistan', extNo: kasa.no, extPaid: true, updatedAt: an }).run();
    try {
      const r = await aracCalistir(o, 'kasa_adisyonu_ode', { adisyon: `#${kasa.no}`, odeme_turu: 'kredi kartı' });
      const adaylar = r.ajana.adaylar as string[];
      expect(r.ajana).toMatchObject({ tamam: false });
      expect([...adaylar].sort()).toEqual([`#${kasa.no} B6`, `#${kasa.no} Online`]);
      expect(kayit.postlar.some((y) => y.endsWith('/payments'))).toBe(false);
      // Kişi "B6'daki" der: ajan adayı aynen gönderir, kasanın adisyonu ödenir
      const ode = await aracCalistir(o, 'kasa_adisyonu_ode', { adisyon: adaylar.find((a) => a.endsWith('B6')), odeme_turu: 'kredi kartı' });
      expect(ode.ajana).toMatchObject({ tamam: true, adisyon: `#${kasa.no} B6`, durum: 'ödendi, adisyon kapandı' });
      expect((await adisyon(kasa.id)).status).toBe('kapali');
      // Sitenin siparişi seçilirse tahsil edilmez
      expect((await aracCalistir(o, 'kasa_adisyonu_ode', { adisyon: `#${kasa.no} Online`, odeme_turu: 'kredi kartı' })).ajana).toMatchObject({ tamam: false, hata: expect.stringContaining('Online') });
      expect((await adisyon(site)).status).toBe('acik');
      expect(kayit.postlar.filter((y) => y.endsWith('/payments'))).toHaveLength(1);
    } finally {
      db.delete(schema.orders).where(eq(schema.orders.id, site)).run();
    }
  });

  it('büyük boy, yulaf sütü ve adet: fiyat sunucunun; nakitte verilen para üstü döner', async () => {
    // Fişe giden ödeme verilen nakdi ve para üstünü taşır: kör kasada kapanan satışın dökümü boş gelir, mağaza fişi
    // (src/lib/print.tsx) para üstünü bu ödemeden yazar
    const basilan: Parameters<AsistanOrtami['yazdir']>[1][] = [];
    const { o, tazele } = ortamOf('kasa', undefined, { yazdir: (_order, p) => void basilan.push(p) });
    await tazele();
    const r = await aracCalistir(o, 'kasa_satis_yap', { kalemler: [{ urun: 'Zeytin latte', adet: 2, boy: 'büyük', secenekler: ['yulaf'] }], odeme_turu: 'nakit', verilen: '300' });
    const tutar = 2 * (10500 + 1500);
    expect(r.ajana).toMatchObject({ tamam: true, tutar: tl(tutar), odemeTuru: 'Nakit', paraUstu: tl(30000 - tutar) });
    expect(basilan).toEqual([expect.objectContaining({ methodName: 'Nakit', amount: tutar, given: 30000, change: 30000 - tutar })]);
    const a = await sonAdisyon();
    expect(a.items[0]).toMatchObject({ size: 'L', qty: 2 });
    expect(a.items[0]!.options.map((x) => x.itemId)).toEqual([YULAF]);
  });

  it('belirsiz ad, olmayan ürün, belirsiz ödeme türü: adaylar döner ve HİÇBİR adisyon açılmaz', async () => {
    const { o, kayit, tazele } = ortamOf('kasa');
    await tazele();
    const once = await acikSayisi();
    const belirsiz = await aracCalistir(o, 'kasa_satis_yap', { kalemler: [{ urun: 'zeytin', adet: 1 }], odeme_turu: 'nakit' });
    expect(belirsiz.ajana).toMatchObject({ tamam: false, adaylar: ['Zeytin Latte', 'Zeytin Kahve'] });
    const yok = await aracCalistir(o, 'kasa_satis_yap', { kalemler: [{ urun: 'mars kahvesi', adet: 1 }], odeme_turu: 'nakit' });
    expect(yok.ajana).toMatchObject({ tamam: false, hata: expect.stringContaining('menüde yok') });
    const yemek = await aracCalistir(o, 'kasa_satis_yap', { kalemler: [{ urun: 'zeytin latte', adet: 1 }], odeme_turu: 'yemek kartı' });
    expect(yemek.ajana).toMatchObject({ tamam: false, adaylar: expect.arrayContaining(['Pluxee', 'Multinet']) });
    const boy = await aracCalistir(o, 'kasa_satis_yap', { kalemler: [{ urun: 'zeytin latte', adet: 1, boy: 'dev' }], odeme_turu: 'nakit' });
    expect(boy.ajana).toMatchObject({ tamam: false, adaylar: expect.any(Array) });
    const turYok = await aracCalistir(o, 'kasa_satis_yap', { kalemler: [{ urun: 'zeytin latte', adet: 1 }] });
    expect(turYok.ajana).toMatchObject({ tamam: false, hata: expect.stringContaining('Ödeme türü') });
    expect(kayit.postlar).toEqual([]);
    expect(await acikSayisi()).toBe(once);
  });

  it('zorunlu grupta seçim yoksa sorulur (kasada pencere açılır gibi); söylenince satılır', async () => {
    const { o, kayit, tazele } = ortamOf('kasa');
    await tazele();
    const sor = await aracCalistir(o, 'kasa_satis_yap', { kalemler: [{ urun: 'zeytin kahve', adet: 1 }], odeme_turu: 'nakit' });
    expect(sor.ajana).toMatchObject({ tamam: false, hata: 'Zeytin Kahve: Tatlılık seçilmeli', adaylar: ['Sade', 'Tatlı'] });
    expect(kayit.postlar).toEqual([]);
    const yap = await aracCalistir(o, 'kasa_satis_yap', { kalemler: [{ urun: 'zeytin kahve', adet: 1, secenekler: ['sade'] }], odeme_turu: 'nakit' });
    expect(yap.ajana).toMatchObject({ tamam: true, tutar: tl(7000) });
    expect((await sonAdisyon()).items[0]!.options.map((x) => x.itemId)).toEqual([SADE]);
    // Tek boylu üründe "büyük" sessizce tek boy satılmaz
    const tekBoy = await aracCalistir(o, 'kasa_satis_yap', { kalemler: [{ urun: 'zeytin kahve', adet: 1, boy: 'büyük', secenekler: ['sade'] }], odeme_turu: 'nakit' });
    expect(tekBoy.ajana).toMatchObject({ tamam: false, hata: 'Zeytin Kahve tek boy' });
  });

  it('tükenen ürün ve seçenek satılmaz; tukendi aracı kasadaki yoldan işaretler ve açar', async () => {
    const { o, tazele } = ortamOf('kasa');
    await tazele();
    // Kurulum menüsünde "Yulaf" adlı başka seçenek de var: birebir ad önce gelir, bu yüzden tam adıyla
    const kapat = await aracCalistir(o, 'kasa_tukendi', { ad: 'yulaf sütü', tur: 'secenek', satista: false });
    expect(kapat.ajana).toMatchObject({ tamam: true, durum: 'Yulaf sütü tükendi' });
    await tazele();
    const satma = await aracCalistir(o, 'kasa_satis_yap', { kalemler: [{ urun: 'zeytin latte', adet: 1, secenekler: ['yulaf'] }], odeme_turu: 'nakit' });
    expect(satma.ajana).toMatchObject({ tamam: false, hata: 'Yulaf sütü tükendi' });
    await aracCalistir(o, 'kasa_tukendi', { ad: 'yulaf sütü', tur: 'secenek', satista: true });
    const urun = await aracCalistir(o, 'kasa_tukendi', { ad: 'zeytin kahve', tur: 'urun', satista: false });
    expect(urun.ajana).toMatchObject({ tamam: true, durum: expect.stringContaining('Zeytin Kahve tükendi') });
    await tazele();
    expect(kalemiCoz(o.boot(), { urun: 'zeytin kahve', adet: 1, boy: null, secenekler: ['sade'], not: null })).toEqual({ hata: 'Zeytin Kahve tükendi', adaylar: [] });
    await aracCalistir(o, 'kasa_tukendi', { ad: 'zeytin kahve', tur: 'urun', satista: true });
    // Kart sözlükten; ürün adı veri
    expect(kapat.kart?.baslik).toEqual({ anahtar: 'asistan.kart.tukendi', degerler: { ad: 'Yulaf sütü' } });
    expect(kartMetinleri(urun.kart!, (k, d) => cevir('en', k, d)).baslik).toBe('Zeytin Kahve sold out');
  });

  it('tükendi: menü yöneticisi de işaretler (Tükenen ürünler penceresi gibi); ikisi de yoksa yetki yok', async () => {
    const yonetici = ortamOf('patron', undefined, { can: (p) => p === 'siparis.al' || p === 'menu.yonet' });
    await yonetici.tazele();
    expect((await aracCalistir(yonetici.o, 'kasa_tukendi', { ad: 'yulaf sütü', tur: 'secenek', satista: false })).ajana).toMatchObject({ tamam: true });
    expect((await aracCalistir(yonetici.o, 'kasa_tukendi', { ad: 'yulaf sütü', tur: 'secenek', satista: true })).ajana).toMatchObject({ tamam: true });
    const garson = ortamOf('patron', undefined, { can: (p) => p === 'siparis.al' });
    await garson.tazele();
    expect((await aracCalistir(garson.o, 'kasa_tukendi', { ad: 'yulaf sütü', tur: 'secenek', satista: false })).ajana).toMatchObject({ tamam: false, hata: expect.stringContaining('yetkisi yok') });
    expect(garson.kayit.postlar).toEqual([]);
  });

  it('tükendi: satışta bir ürüne bağlı olmayan grubun ve sitenin "hiçbiri" seçeneği bulunmaz (pencerede de yok)', async () => {
    const ekle = (b: BootstrapDTO): BootstrapDTO => ({
      ...b,
      optionGroups: [
        ...b.optionGroups.map((g) => (g.id === SUT ? { ...g, items: [...g.items, { id: 'i-asistan-hicbiri', name: 'Sütsüz', code: 'none', price: 0, isDefault: false, maxQty: 1, allergens: [], soldOut: false }] } : g)),
        { id: 'g-asistan-bos', name: 'Şurup', kind: 'single', required: false, maxSelect: 1, extKey: null, items: [{ id: 'i-asistan-findik', name: 'Fındık şurubu', code: null, price: 0, isDefault: false, maxQty: 1, allergens: [], soldOut: false }] },
      ],
    });
    const { o, kayit, tazele } = ortamOf('kasa', ekle);
    await tazele();
    expect((await aracCalistir(o, 'kasa_tukendi', { ad: 'sütsüz', tur: 'secenek', satista: false })).ajana).toMatchObject({ tamam: false, hata: expect.stringContaining('seçeneği yok') });
    expect((await aracCalistir(o, 'kasa_tukendi', { ad: 'fındık şurubu', tur: 'secenek', satista: false })).ajana).toMatchObject({ tamam: false, hata: expect.stringContaining('seçeneği yok') });
    expect(kayit.postlar).toEqual([]);
  });

  it('masaya ekler (açık adisyon yoksa açar, bara gider), sonra adisyonu öder', async () => {
    const { o, tazele } = ortamOf('kasa');
    await tazele();
    const bir = await aracCalistir(o, 'kasa_adisyona_ekle', { adisyon: 'B1', kalemler: [{ urun: 'zeytin latte', adet: 1 }] });
    expect(bir.ajana).toMatchObject({ tamam: true, durum: 'bara gönderildi', toplam: tl(9000) });
    const iki = await aracCalistir(o, 'kasa_adisyona_ekle', { adisyon: 'masa b1', kalemler: [{ urun: 'zeytin kahve', adet: 2, secenekler: ['tatlı'] }] });
    expect(iki.ajana).toMatchObject({ tamam: true, toplam: tl(9000 + 2 * 7000) });
    const acik = (await h.ok<OrderDTO[]>('patron', 'GET', '/orders?status=acik&limit=500')).filter((x) => x.tableName === 'B1');
    expect(acik).toHaveLength(1);
    expect(acik[0]!.items.every((i) => !i.held)).toBe(true);
    const ode = await aracCalistir(o, 'kasa_adisyonu_ode', { adisyon: 'B1', odeme_turu: 'kredi kartı' });
    expect(ode.ajana).toMatchObject({ tamam: true, tutar: tl(23000), durum: 'ödendi, adisyon kapandı' });
    expect((await adisyon(acik[0]!.id)).status).toBe('kapali');
    const bos = await aracCalistir(o, 'kasa_adisyonu_ode', { adisyon: 'B1', odeme_turu: 'nakit' });
    expect(bos.ajana).toMatchObject({ tamam: false, hata: expect.stringContaining('açık adisyon yok') });
  });

  it('ödeme yetkisi olmayan (garson): soru açılmadan söylenir, satış adisyonu da açılmaz', async () => {
    const { o, kayit, tazele } = ortamOf('garson');
    await tazele();
    const r = await aracCalistir(o, 'kasa_satis_yap', { kalemler: [{ urun: 'zeytin latte', adet: 1 }], odeme_turu: 'nakit' });
    expect(r.ajana).toMatchObject({ tamam: false, hata: expect.stringContaining('ödeme alma yetkisi yok') });
    expect(kayit.postlar).toEqual([]);
    // Açık masaya ürün ekler ama hesabını alamaz: iki kez onaylatılıp reddedilmez
    await aracCalistir(o, 'kasa_adisyona_ekle', { adisyon: 'S5', kalemler: [{ urun: 'zeytin latte', adet: 1 }] });
    const ode = await aracCalistir(o, 'kasa_adisyonu_ode', { adisyon: 'S5', odeme_turu: 'nakit' });
    expect(ode.ajana).toMatchObject({ tamam: false, hata: expect.stringContaining('ödeme alma yetkisi yok') });
    expect(ode.kart!.satirlar).toContainEqual({ anahtar: 'asistan.kart.odemeYetkisi' });
    expect(kayit.sorular).toEqual([]);
    expect(kayit.postlar.some((y) => y.endsWith('/payments'))).toBe(false);
  });

  it('telefondan yemek kartı: ödeme penceresinin onayı aynı metinle sorulur; vazgeçilince ödeme isteği gitmez', async () => {
    const harici = (b: BootstrapDTO): BootstrapDTO => ({ ...b, paymentMethods: b.paymentMethods.map((m) => (m.name === 'Multinet' ? { ...m, collectVia: 'harici' } : m)) });
    const { o, kayit, tazele } = ortamOf('kasa', harici, { sor: async ({ ask }) => (kayit.sor.push(ask!), false) });
    await tazele();
    const r = await aracCalistir(o, 'kasa_satis_yap', { kalemler: [{ urun: 'zeytin latte', adet: 1 }], odeme_turu: 'multinet' });
    expect(kayit.sor.map((x) => x.title)).toEqual([PHONE_MEAL_TITLE]);
    expect(r.ajana).toMatchObject({ tamam: false, hata: expect.stringContaining('vazgeçildi') });
    expect(kayit.postlar.some((y) => y.endsWith('/payments'))).toBe(false);
  });

  it('yazarkasa otomatik gönderimde kart cihaza gider (ödeme penceresinin yolu); sonuç "yazarkasaya gönderildi"', async () => {
    const okc = (b: BootstrapDTO): BootstrapDTO => ({ ...b, integrations: { ...b.integrations, okc: { ...b.integrations.okc, provider: 'simulator', mode: 'anlik', auto: true } } });
    const gonderilen: unknown[] = [];
    const t = ortamOf('kasa', okc);
    const asil = t.o.post;
    t.o.post = async <T,>(y: string, g?: unknown): Promise<T> => {
      if (y.startsWith('/okc/')) {
        gonderilen.push([y, g]);
        return {} as T;
      }
      return asil<T>(y, g);
    };
    await t.tazele();
    const r = await aracCalistir(t.o, 'kasa_satis_yap', { kalemler: [{ urun: 'zeytin latte', adet: 1 }], odeme_turu: 'kredi kartı' });
    expect(r.ajana).toMatchObject({ tamam: true, durum: expect.stringContaining('yazarkasaya gönderildi') });
    expect(gonderilen).toHaveLength(1);
    expect(gonderilen[0]).toEqual([expect.stringMatching(/^\/okc\/orders\/.+\/send$/), { items: null, storeCopy: false, requestId: expect.stringMatching(/^[0-9a-f]{32}$/), odeme: 'kart', methodId: expect.any(String) }]);
    expect(t.kayit.postlar.some((y) => y.endsWith('/payments'))).toBe(false);
  });

  it('yazarkasada adisyonun bekleyen sepeti varsa (ödeme ekranından gönderilmiş) asistan "gönderildi" demez: ödeme ekranı', async () => {
    const okc = (b: BootstrapDTO): BootstrapDTO => ({ ...b, integrations: { ...b.integrations, okc: { ...b.integrations.okc, provider: 'simulator', mode: 'anlik', auto: true } } });
    const t = ortamOf('kasa', okc);
    const asil = t.o.post;
    let kod = 'okc_pending';
    t.o.post = async <T,>(y: string, g?: unknown): Promise<T> => {
      if (y.startsWith('/okc/')) throw new HataYaniti(kod, 'Bu adisyonun cihazda bekleyen sepeti var; önce onu tamamlayın ya da iptal edin', kod === 'okc_unknown' ? 502 : 409);
      return asil<T>(y, g);
    };
    await t.tazele();
    await aracCalistir(t.o, 'kasa_adisyona_ekle', { adisyon: 'B11', kalemler: [{ urun: 'zeytin latte', adet: 2 }] });
    // Cihazda başka bir sepet (ör. kalem seçilerek 1 latte) bekliyor: asistan bir şey göndermedi, tam tutarı söylemez
    const r = await aracCalistir(t.o, 'kasa_adisyonu_ode', { adisyon: 'B11', odeme_turu: 'kredi kartı' });
    expect(r.ajana).toMatchObject({ tamam: false, hata: expect.stringContaining('bekleyen sepeti') });
    expect(JSON.stringify(r.ajana)).not.toContain('gönderildi');
    expect(r.kart).toMatchObject({ ton: 'uyari', ac: { tur: 'odeme' } });
    expect(r.kart!.satirlar).toContainEqual({ anahtar: 'asistan.kart.cihazdaBekliyor' });
    // Yanıtı alınamayan gönderim (okc_unknown): bu sepet cihaza ulaşmış olabilir, sonuç cihazdan gelir
    kod = 'okc_unknown';
    expect((await aracCalistir(t.o, 'kasa_adisyonu_ode', { adisyon: 'B11', odeme_turu: 'kredi kartı' })).ajana).toMatchObject({ tamam: true, durum: expect.stringContaining('yazarkasaya gönderildi') });
  });

  it('yazarkasada bekleyen sepet varken onay sorulmaz, ödeme alınmaz, cihaza gönderilmez (ödeme penceresi gibi baştan bakılır)', async () => {
    // B9'un sepeti ödeme ekranından cihaza gitmiş, bekliyor. Müşteri Multinet'le (telefondaki uygulamadan) ödemek isterse
    // "Ödemeyi aldınız mı?" sorulsaydı kişi parayı çeker, sunucu sonra okc_pending ile reddederdi
    const ayar = (b: BootstrapDTO): BootstrapDTO => ({
      ...b,
      integrations: { ...b.integrations, okc: { ...b.integrations.okc, provider: 'simulator', mode: 'anlik', auto: true } },
      paymentMethods: b.paymentMethods.map((m) => (m.name === 'Multinet' ? { ...m, collectVia: 'harici' } : m)),
    });
    const { o, kayit, tazele } = ortamOf('kasa', ayar);
    await tazele();
    await aracCalistir(o, 'kasa_adisyona_ekle', { adisyon: 'B9', kalemler: [{ urun: 'zeytin latte', adet: 1 }] });
    const a = (await h.ok<OrderDTO[]>('patron', 'GET', '/orders?status=acik&limit=500')).find((x) => x.tableName === 'B9')!;
    const { db, schema } = await import('../server/db/client');
    const { eq } = await import('drizzle-orm');
    const simdi = Date.now();
    db.insert(schema.fiscalReceipts).values({ id: 'fr-asistan-b9', orderId: a.id, provider: 'simulator', mode: 'anlik', status: 'gonderildi', amount: a.total, items: [], basket: {}, createdAt: simdi, updatedAt: simdi }).run();
    try {
      for (const tur of ['multinet', 'kredi kartı', 'nakit']) {
        kayit.sor.length = 0;
        kayit.postlar.length = 0;
        const r = await aracCalistir(o, 'kasa_adisyonu_ode', { adisyon: 'B9', odeme_turu: tur });
        expect(kayit.sor, tur).toEqual([]);
        expect(kayit.postlar, tur).toEqual([]);
        expect(r.ajana, tur).toMatchObject({ tamam: false, hata: expect.stringContaining('bekleyen sepeti') });
        expect(r.kart, tur).toMatchObject({ ton: 'uyari', ac: { tur: 'odeme' } });
        expect(r.kart!.satirlar, tur).toContainEqual({ anahtar: 'asistan.kart.cihazdaBekliyor' });
      }
      expect((await adisyon(a.id)).paid).toBe(0);
    } finally {
      db.delete(schema.fiscalReceipts).where(eq(schema.fiscalReceipts.id, 'fr-asistan-b9')).run();
    }
    // Sepet yokken telefondan yemek kartının onayı sorulur (yol açık)
    kayit.sor.length = 0;
    await aracCalistir({ ...o, sor: async ({ ask }) => (kayit.sor.push(ask!), false) }, 'kasa_adisyonu_ode', { adisyon: 'B9', odeme_turu: 'multinet' });
    expect(kayit.sor.map((x) => x.title)).toEqual([PHONE_MEAL_TITLE]);
  });

  it('kısmen ödenmiş ya da bölünmüş adisyon asistanla ödenmez: ödeme ekranı', async () => {
    const { o, tazele } = ortamOf('kasa');
    await tazele();
    await aracCalistir(o, 'kasa_adisyona_ekle', { adisyon: 'B2', kalemler: [{ urun: 'zeytin latte', adet: 2 }] });
    const a = (await h.ok<OrderDTO[]>('patron', 'GET', '/orders?status=acik&limit=500')).find((x) => x.tableName === 'B2')!;
    const nakit = o.boot().paymentMethods.find((m) => m.kind === 'nakit')!;
    await h.ok('kasa', 'POST', `/orders/${a.id}/payments`, { methodId: nakit.id, amount: 9000, tip: 0, requestId: randomBytes(16).toString('hex') });
    const r = await aracCalistir(o, 'kasa_adisyonu_ode', { adisyon: 'B2', odeme_turu: 'kredi kartı' });
    expect(r.ajana).toMatchObject({ tamam: false, hata: expect.stringContaining('ödeme ekranından') });
    expect(r.kart?.ac?.tur).toBe('odeme');
  });
});

describe('iki aşamalı onay, söz ve geri alma (kasanın uçlarıyla)', () => {
  const satis = { kalemler: [{ urun: 'zeytin latte', adet: 1 }], odeme_turu: 'kredi kartı' };
  const paraYazildi = (postlar: string[]) => postlar.filter((y) => y.endsWith('/payments') || y.endsWith('/send'));

  it('soru onaylanmadan hiçbir ödeme isteği gitmez; vazgeçilince satış açık kalır', async () => {
    const t = ortamOf('kasa');
    await t.tazele();
    let yanitla!: (v: boolean) => void;
    t.o.sor = (soru) => (t.kayit.sorular.push(soru), new Promise((r) => (yanitla = r)));
    const is = aracCalistir(t.o, 'kasa_satis_yap', satis);
    await expect.poll(() => t.kayit.sorular.length).toBe(1);
    await new Promise((r) => setTimeout(r, 50));
    expect(paraYazildi(t.kayit.postlar)).toEqual([]);
    yanitla(false);
    expect((await is).ajana).toMatchObject({ tamam: false, hata: expect.stringContaining('vazgeçildi') });
    expect(paraYazildi(t.kayit.postlar)).toEqual([]);
    expect((await adisyon(t.kayit.sorular[0]!.adisyonId)).payments).toEqual([]);
  });

  it('bir söz bir para işi: model aynı sözde ikinci satışı ya da ödemeyi isterse adisyon bile açılmaz; yeni söz yeni hak', async () => {
    const defter = sozDefteri();
    const t = ortamOf('kasa', undefined, { koruma: asistanKorumasi(defter) });
    await t.tazele();
    expect((await aracCalistir(t.o, 'kasa_satis_yap', satis)).ajana).toEqual({ tamam: false, hata: SOZ_BASINA_TEK });
    expect(t.kayit.postlar).toEqual([]);
    defter.yazdi('1 zeytin latte kredi kartı');
    expect((await aracCalistir(t.o, 'kasa_satis_yap', satis)).ajana).toMatchObject({ tamam: true });
    const once = t.kayit.postlar.length;
    expect((await aracCalistir(t.o, 'kasa_satis_yap', satis)).ajana).toEqual({ tamam: false, hata: SOZ_BASINA_TEK });
    await aracCalistir(t.o, 'kasa_adisyona_ekle', { adisyon: 'B12', kalemler: satis.kalemler });
    const arada = t.kayit.postlar.length;
    expect((await aracCalistir(t.o, 'kasa_adisyonu_ode', { adisyon: 'B12', odeme_turu: 'nakit' })).ajana).toEqual({ tamam: false, hata: SOZ_BASINA_TEK });
    expect(arada).toBeGreaterThan(once);
    expect(t.kayit.postlar).toHaveLength(arada);
    defter.yazdi('B12 nakit');
    expect((await aracCalistir(t.o, 'kasa_adisyonu_ode', { adisyon: 'B12', odeme_turu: 'nakit' })).ajana).toMatchObject({ tamam: true });
    // Ad tutmayan istek hakkı harcamaz: kişi seçince aynı sözün işi sürer
    defter.yazdi('1 zeytin nakit');
    expect((await aracCalistir(t.o, 'kasa_satis_yap', { kalemler: [{ urun: 'zeytin', adet: 1 }], odeme_turu: 'nakit' })).ajana).toHaveProperty('adaylar');
    expect((await aracCalistir(t.o, 'kasa_satis_yap', satis)).ajana).toMatchObject({ tamam: true });
  });

  it('bir dakika içinde aynı tutar ikinci kez istenirse soru bunu taşır (ekran önce uyarır)', async () => {
    const t = ortamOf('kasa');
    await t.tazele();
    await aracCalistir(t.o, 'kasa_satis_yap', satis);
    await aracCalistir(t.o, 'kasa_satis_yap', satis);
    await aracCalistir(t.o, 'kasa_satis_yap', { ...satis, kalemler: [{ urun: 'zeytin latte', adet: 2 }] });
    expect(t.kayit.sorular.map((s) => s.tekrar?.ayni ?? null)).toEqual([null, 'tutar', null]);
  });

  it('soru beklerken hesap değişirse (başka cihaz kalem ekledi) ödeme alınmaz: onay eski tutar içindi', async () => {
    const t = ortamOf('kasa');
    await t.tazele();
    await aracCalistir(t.o, 'kasa_adisyona_ekle', { adisyon: 'S7', kalemler: satis.kalemler });
    const baska = ortamOf('patron');
    await baska.tazele();
    t.o.sor = async () => (await aracCalistir(baska.o, 'kasa_adisyona_ekle', { adisyon: 'S7', kalemler: satis.kalemler }), true);
    const r = await aracCalistir(t.o, 'kasa_adisyonu_ode', { adisyon: 'S7', odeme_turu: 'kredi kartı' });
    expect(r.ajana).toMatchObject({ tamam: false, hata: expect.stringContaining('değişti') });
    expect(r.kart!.satirlar).toContainEqual({ anahtar: 'asistan.kart.hesapDegisti' });
    expect(paraYazildi(t.kayit.postlar)).toEqual([]);
  });

  it('onay beklerken kişi değişirse (kilit, çıkış) onaylansa bile para işi yapılmaz; belirsiz de denmez', async () => {
    const t = ortamOf('kasa');
    await t.tazele();
    let ayniKisi = true;
    t.o.sor = async () => ((ayniKisi = false), true);
    const r = await aracCalistir(oturumaBagla(t.o, () => ayniKisi), 'kasa_satis_yap', satis);
    expect(paraYazildi(t.kayit.postlar)).toEqual([]);
    expect(r.ajana).toMatchObject({ tamam: false, hata: expect.stringContaining('kişi değişti') });
    expect(r.ajana).not.toHaveProperty('belirsiz');
    // Ekleme geri sayarken kişi değiştiyse kalem de gitmez
    ayniKisi = true;
    t.kayit.postlar.length = 0;
    t.o.geriSayim = async () => ((ayniKisi = false), true);
    expect((await aracCalistir(oturumaBagla(t.o, () => ayniKisi), 'kasa_adisyona_ekle', { adisyon: 'S6', kalemler: satis.kalemler })).ajana).toMatchObject({ tamam: false, hata: expect.stringContaining('kişi değişti') });
    expect(t.kayit.postlar).toEqual([]);
  });

  it('ekleme geri sayımla yapılır; "Dur" denirse hiçbir istek gitmez; aynı ekleme bir dakika içinde dokunuşla sorulur', async () => {
    const t = ortamOf('kasa');
    await t.tazele();
    t.o.geriSayim = async () => false;
    const ekle = { adisyon: 'S8', kalemler: satis.kalemler };
    const dur = await aracCalistir(t.o, 'kasa_adisyona_ekle', ekle);
    expect(dur.ajana).toMatchObject({ tamam: false, hata: expect.stringContaining('durdurdu') });
    expect(kartMetinleri(dur.kart!, trT)).toEqual({ baslik: 'S8: eklenmedi', satirlar: ['1× Zeytin Latte (Orta)'] });
    expect(t.kayit.postlar).toEqual([]);
    t.o.geriSayim = async () => (t.kayit.sayim++, true);
    expect((await aracCalistir(t.o, 'kasa_adisyona_ekle', ekle)).ajana).toMatchObject({ tamam: true });
    expect([t.kayit.sayim, t.kayit.teyit]).toEqual([1, 0]);
    // Model aynı eklemeyi yeniden ister: kendiliğinden eklenmez
    t.o.teyit = async () => (t.kayit.teyit++, false);
    const once = t.kayit.postlar.length;
    expect((await aracCalistir(t.o, 'kasa_adisyona_ekle', ekle)).ajana).toMatchObject({ tamam: false });
    expect([t.kayit.sayim, t.kayit.teyit]).toEqual([1, 1]);
    expect(t.kayit.postlar).toHaveLength(once);
  });

  it('"Geri al" yalnız bu eklemenin kalemlerini onaysız siler; bar başladıysa PIN sormaz, ekrana gönderir', async () => {
    const t = ortamOf('kasa');
    await t.tazele();
    await aracCalistir(t.o, 'kasa_adisyona_ekle', { adisyon: 'Ü2', kalemler: satis.kalemler });
    // Adisyon okunduktan sonra, asistanın kalemleri gitmeden başka cihaz da kalem ekledi: o kalem bu eklemenin değildir
    const baska = ortamOf('patron');
    await baska.tazele();
    const asil = t.o.post;
    t.o.post = async (y, g) => {
      if (y.endsWith('/items')) await aracCalistir(baska.o, 'kasa_adisyona_ekle', { adisyon: 'Ü2', kalemler: [{ urun: 'zeytin latte', adet: 3 }] });
      return asil(y, g);
    };
    const r = await aracCalistir(t.o, 'kasa_adisyona_ekle', { adisyon: 'Ü2', kalemler: [{ urun: 'zeytin latte', adet: 2 }, { urun: 'zeytin kahve', adet: 1, secenekler: ['sade'] }] });
    t.o.post = asil;
    const g = r.kart!.geriAl!;
    expect(g).toMatchObject({ tur: 'ekleme' });
    if (g.tur !== 'ekleme') throw new Error('tür');
    expect(g.kalemler).toHaveLength(2);
    expect(kartMetinleri(await geriAlCalistir(t.o, g), trT).baslik).toMatch(/Ü2 · ekleme geri alındı$/);
    const a = await adisyon(g.adisyonId);
    expect(a.items.filter((i) => !i.voided).map((i) => [i.name, i.qty])).toEqual([['Zeytin Latte', 1], ['Zeytin Latte', 3]]);
    // Bar hazırlamaya başladı: sunucu yetkili ister, asistan PIN penceresi açmaz
    const ilk = a.items.find((i) => !i.voided)!;
    const { db, schema } = await import('../server/db/client');
    const { eq } = await import('drizzle-orm');
    db.update(schema.orderItems).set({ status: 'hazirlaniyor', startedAt: Date.now() }).where(eq(schema.orderItems.id, ilk.id)).run();
    let pin = 0;
    t.o.yetkiliyle = async () => (pin++, null);
    const kart = await geriAlCalistir(t.o, { ...g, kalemler: [{ id: ilk.id, ad: '1× Zeytin Latte', adet: ilk.qty }] });
    expect(kart.ton).toBe('uyari');
    expect(kart.satirlar).toEqual([{ anahtar: 'asistan.kart.ekrandanIptal' }]);
    expect(pin).toBe(0);
    expect((await adisyon(g.adisyonId)).items.find((i) => i.id === ilk.id)!.voided).toBe(false);
  });

  it('"Geri al" yalnız kişi gerçekten geri alabiliyorsa görünür: istasyonsuz ürün kasiyerde yetkili ister', async () => {
    const { db, schema } = await import('../server/db/client');
    db.insert(schema.categories).values({ id: 'kat-asistan-sise', name: 'Şişe', color: '#000000', sort: 99, customizable: false, active: true, stationId: null }).run();
    db.insert(schema.products).values([{ id: 'p-asistan-su', categoryId: 'kat-asistan-sise', name: 'Zeytin Su', price: 2000, kdvRate: 10, sort: 1000 }]).run();
    const karisik = { adisyon: 'B2', kalemler: [{ urun: 'zeytin latte', adet: 1 }, { urun: 'zeytin su', adet: 1 }] };
    const kasiyer = ortamOf('kasa');
    await kasiyer.tazele();
    const r = await aracCalistir(kasiyer.o, 'kasa_adisyona_ekle', karisik);
    expect(r.ajana).toMatchObject({ tamam: true });
    expect(r.kart!.geriAl).toBeUndefined();
    expect(r.kart!.ac).toMatchObject({ tur: 'adisyon' });
    // İptal yetkisi olan geri alır: ikisi de silinir
    const mudur = ortamOf('mudur');
    await mudur.tazele();
    const m = await aracCalistir(mudur.o, 'kasa_adisyona_ekle', karisik);
    const g = m.kart!.geriAl!;
    expect(kartMetinleri(await geriAlCalistir(mudur.o, g), trT).baslik).toMatch(/B2 · ekleme geri alındı$/);
    // Bar ekranı kapalı kasada her ürün istasyonsuzdur: kasiyerde düğme yok
    const { updateSettings } = await import('../server/lib/settings');
    updateSettings({ barEnabled: false });
    try {
      expect((await aracCalistir(kasiyer.o, 'kasa_adisyona_ekle', { adisyon: 'B8', kalemler: satis.kalemler })).kart!.geriAl).toBeUndefined();
    } finally {
      updateSettings({ barEnabled: true });
    }
  });

  it('"Geri al" yarım kalırsa kart ne silindiğini ve kalanı yazar', async () => {
    const t = ortamOf('kasa');
    await t.tazele();
    const r = await aracCalistir(t.o, 'kasa_adisyona_ekle', { adisyon: 'B6', kalemler: [{ urun: 'zeytin kahve', adet: 1, secenekler: ['sade'] }, { urun: 'zeytin latte', adet: 2 }] });
    const g = r.kart!.geriAl!;
    if (g.tur !== 'ekleme') throw new Error('tür');
    // Arada bar ilk kalemi hazırlamaya başladı: öbürü yine silinir
    const { db, schema } = await import('../server/db/client');
    const { eq } = await import('drizzle-orm');
    db.update(schema.orderItems).set({ status: 'hazirlaniyor', startedAt: Date.now() }).where(eq(schema.orderItems.id, g.kalemler[0]!.id)).run();
    const kart = await geriAlCalistir(t.o, g);
    expect(kart.ton).toBe('uyari');
    expect(kart.ac).toMatchObject({ tur: 'adisyon' });
    const metin = kartMetinleri(kart, trT);
    expect(metin.baslik).toMatch(/B6: eklemenin bir kısmı geri alındı$/);
    expect(metin.satirlar).toEqual(['Silindi: 2× Zeytin Latte (Orta)', 'Duruyor: 1× Zeytin Kahve · Sade', expect.stringContaining('ekrandan iptal edin')]);
    expect((await adisyon(g.adisyonId)).items.filter((i) => !i.voided).map((i) => i.name)).toEqual(['Zeytin Kahve']);
    expect(kartMetinleri(kart, enT).satirlar.join(' ')).not.toMatch(/Silindi|Duruyor/);
  });

  it('boş masaya eklenen geri alınınca masa yeniden boşalır; adisyonu ekleme açmadıysa ya da bu cihazda bekleyen kalem varsa kapanmaz', async () => {
    const t = ortamOf('kasa');
    await t.tazele();
    const geriAlinan = async (masa: string) => {
      const r = await aracCalistir(t.o, 'kasa_adisyona_ekle', { adisyon: masa, kalemler: satis.kalemler });
      const g = r.kart!.geriAl!;
      if (g.tur !== 'ekleme') throw new Error('tür');
      const kart = await geriAlCalistir(t.o, g);
      return { a: await adisyon(g.adisyonId), kart };
    };
    const bos = await geriAlinan('B7');
    expect(bos.a.status).toBe('iptal');
    expect(kartMetinleri(bos.kart, trT).satirlar).toEqual(['Boş adisyon kapatıldı']);
    expect(bos.kart.ac).toBeUndefined();
    // Masada kişinin açtığı boş adisyon vardı: o açık kalır, kart adisyonu açtırır
    await h.ok<OrderDTO>('kasa', 'POST', '/orders', { type: 'masa', tableId: h.boot.tables.find((x) => x.name === 'B9')!.id });
    const acik = await geriAlinan('B9');
    expect(acik.a.status).toBe('acik');
    expect(acik.kart).toMatchObject({ ton: 'bilgi', ac: { tur: 'adisyon' } });
    t.o.bekleyenKalem = () => true;
    expect((await geriAlinan('B11')).a.status).toBe('acik');
  });

  it('"yeniden eklensin mi" sorusu aynı ürünün adisyonda duranını yazar; iptal edilen ve başka ürün yazılmaz, hiç yoksa satır yok', async () => {
    const t = ortamOf('kasa');
    await t.tazele();
    const sorular: IsSorusu[] = [];
    t.o.teyit = async (x) => (sorular.push(x), true);
    const ekle = { adisyon: 'B3', kalemler: satis.kalemler };
    await aracCalistir(t.o, 'kasa_adisyona_ekle', { adisyon: 'B3', kalemler: [{ urun: 'zeytin kahve', adet: 1, secenekler: ['sade'] }] });
    const ilk = (await aracCalistir(t.o, 'kasa_adisyona_ekle', ekle)).kart!.geriAl!;
    expect(sorular, 'ilk ekleme yineleme değil').toEqual([]);
    const iki = (await aracCalistir(t.o, 'kasa_adisyona_ekle', ekle)).kart!.geriAl!;
    expect(soruMetni(sorular[0]!).simdi).toBe('Adisyonda şu an: 1× Zeytin Latte (Orta)');
    // Aynı satırlar toplanır
    await aracCalistir(t.o, 'kasa_adisyona_ekle', ekle);
    expect(soruMetni(sorular[1]!).simdi).toBe('Adisyonda şu an: 2× Zeytin Latte (Orta)');
    expect(soruMetni(sorular[1]!, enT).simdi).toBe('On the check now: 2× Zeytin Latte (Orta)');
    expect(soruMetni(sorular[1]!, (k, d) => enT(magazaAnahtari(k, true), d)).simdi).toBe('In the sale now: 2× Zeytin Latte (Orta)');
    for (const g of [ilk, iki]) await geriAlCalistir(t.o, g);
    const a = (await h.ok<OrderDTO[]>('patron', 'GET', '/orders?status=acik&limit=500')).find((x) => x.tableName === 'B3')!;
    for (const i of a.items.filter((x) => !x.voided && x.name === 'Zeytin Latte')) await h.ok('patron', 'POST', `/orders/${a.id}/items/${i.id}/void`, { reason: 'deneme' });
    await aracCalistir(t.o, 'kasa_adisyona_ekle', ekle);
    expect(sorular).toHaveLength(3);
    expect(sorular[2]!.simdi).toBeUndefined();
    await h.ok('patron', 'POST', `/orders/${a.id}/cancel`, { reason: 'deneme' });
  });

  it('sorudaki "Adisyonda şu an" satırı çok kalemli eklemede kırpılmaz, kendisi de dört satırda kesilir', () => {
    const satirlar = ['a', 'b', 'c', 'd', 'e', 'f'].map((ham) => ({ ham }));
    const soru: IsSorusu = { baslik: { ham: 'Soru' }, satirlar, simdi: ['1× a', '1× b', '1× c', '1× d', '1× e'] };
    expect(isSorusuMetni(soru, trT)).toEqual({ baslik: 'Soru', satirlar: 'a · b · c · d · ve 2 kalem daha', simdi: 'Adisyonda şu an: 1× a · 1× b · 1× c · 1× d · ve 1 kalem daha' });
    expect(isSorusuMetni({ ...soru, satirlar: [], simdi: [] }, trT)).toEqual({ baslik: 'Soru', satirlar: '', simdi: null });
  });

  it('geri almadan sonra boş kalan adisyon kapanmadıysa kart söyler: ikinci ekleme durdurulunca ya da o da geri alınınca', async () => {
    const t = ortamOf('kasa');
    await t.tazele();
    const acikKaldi = 'Boş adisyon açık kaldı';
    const ekle = async (adet: number) => {
      const r = await aracCalistir(t.o, 'kasa_adisyona_ekle', { adisyon: 'B4', kalemler: [{ urun: 'zeytin latte', adet }] });
      return r.kart!.geriAl!;
    };
    const ilk = await ekle(1);
    if (ilk.tur !== 'ekleme') throw new Error('tür');
    t.o.isSirada = () => true;
    const kart = await geriAlCalistir(t.o, ilk);
    expect(kartMetinleri(kart, trT).satirlar).toEqual([acikKaldi]);
    expect(kartMetinleri(kart, enT).satirlar).toEqual(['The empty check is still open']);
    expect(kart.ac).toMatchObject({ tur: 'adisyon' });
    t.o.isSirada = () => false;
    // Adisyonu ikinci ekleme açmadı: o da geri alınınca kapanmaz
    const iki = await ekle(2);
    expect(kartMetinleri(await geriAlCalistir(t.o, iki), trT).satirlar).toEqual([acikKaldi]);
    expect((await adisyon(ilk.adisyonId)).status).toBe('acik');
    // Adisyonda başka kalem duruyorsa boş değildir
    const uc = await ekle(3);
    await ekle(1);
    expect(kartMetinleri(await geriAlCalistir(t.o, uc), trT).satirlar).toEqual([]);
    // Kişi adisyonu ekrandan iptal ettiyse açık kalan yok
    const dort = await ekle(4);
    await h.ok('patron', 'POST', `/orders/${ilk.adisyonId}/cancel`, { reason: 'deneme' });
    expect(kartMetinleri(await geriAlCalistir(t.o, dort), trT).satirlar).not.toContain(acikKaldi);
  });

  it('aynı masaya ikinci ekleme sıradayken ilki geri alınırsa adisyon kapanmaz: ikinci ekleme yapılır', async () => {
    const kuyruk = aracKuyrugu();
    const t = ortamOf('kasa', undefined, { isSirada: () => kuyruk.bekleyen() > 0 });
    await t.tazele();
    const ekle = (adet: number) => kuyruk.ekle('kasa_adisyona_ekle', () => aracCalistir(t.o, 'kasa_adisyona_ekle', { adisyon: 'B10', kalemler: [{ urun: 'zeytin latte', adet }] }), String).sonuc;
    const g = (await ekle(1)).kart!.geriAl!;
    if (g.tur !== 'ekleme') throw new Error('tür');
    const kartlar: SonucKarti[] = [];
    t.o.geriSayim = async () => (kartlar.push(await geriAlCalistir(t.o, g)), true);
    expect((await ekle(2)).ajana).toMatchObject({ tamam: true });
    expect(kartlar[0]).toMatchObject({ ton: 'bilgi', satirlar: [{ anahtar: 'asistan.kart.bosAcik' }], ac: { tur: 'adisyon' } });
    const a = await adisyon(g.adisyonId);
    expect([a.status, a.items.filter((i) => !i.voided).map((i) => i.qty)]).toEqual(['acik', [2]]);
  });

  it('eklenen satırın adedi sonradan değiştiyse "Geri al" ona dokunmaz: mağazada kasiyerin okuttuğu adet silinmez', async () => {
    const { setSyncState } = await import('../server/lib/settings');
    const { db, schema } = await import('../server/db/client');
    db.insert(schema.categories).values({ id: 'kat-asistan-ev', name: 'Ev', color: '#000000', sort: 99, customizable: false, active: true, stationId: null }).run();
    db.insert(schema.products)
      .values([
        { id: 'p-asistan-koku', categoryId: 'kat-asistan-ev', name: 'Zeytin Kokusu', price: 150000, kdvRate: 16, sort: 1001 },
        { id: 'p-asistan-mum', categoryId: 'kat-asistan-ev', name: 'Zeytin Mumu', price: 50000, kdvRate: 16, sort: 1002 },
      ])
      .run();
    setSyncState('panel.profil', { uygulanan: MAGAZA_PROFILI, bekleyen: null, at: Date.now() });
    try {
      // Mağazanın açılış verisi ürünleri ayrı uçtan alır
      const urunler = await h.ok<BootstrapDTO['products'] | { products: BootstrapDTO['products'] }>('kasa', 'GET', '/urunler');
      const t = ortamOf('kasa', (b) => ({ ...b, products: Array.isArray(urunler) ? urunler : urunler.products }));
      await t.tazele();
      const satisAc = async () => {
        const a = await h.ok<OrderDTO>('kasa', 'POST', '/orders', { type: 'tezgah' });
        const r = await aracCalistir(t.o, 'kasa_adisyona_ekle', { adisyon: `#${a.no}`, kalemler: [{ urun: 'zeytin kokusu', adet: 1 }, { urun: 'zeytin mumu', adet: 2 }] });
        const g = r.kart!.geriAl!;
        if (g.tur !== 'ekleme') throw new Error('tür');
        return g;
      };
      const kalan = async (id: string) => (await adisyon(id)).items.filter((i) => !i.voided).map((i) => `${i.qty}× ${i.name}`);
      // Kasiyer aynı ürünü okuttu: satırın adedi 2 oldu, hangisinin asistanın olduğu bilinmez
      const g = await satisAc();
      await h.ok('kasa', 'POST', `/orders/${g.adisyonId}/items/${g.kalemler[0]!.id}/adet`, { ekle: 1 });
      const kart = await geriAlCalistir(t.o, g);
      expect(kart).toMatchObject({ ton: 'uyari', ac: { tur: 'adisyon' } });
      expect(kartMetinleri(kart, trT).satirlar).toEqual(['Silindi: 2× Zeytin Mumu', 'Duruyor: 1× Zeytin Kokusu', 'Bu ürün sonradan değişti; ekrandan iptal edin']);
      expect(kartMetinleri(kart, enT).satirlar.at(-1)).toBe('This item changed afterwards: remove it on the screen');
      expect(await kalan(g.adisyonId)).toEqual(['2× Zeytin Kokusu']);
      // Kasiyer adedi azalttıysa kalan adet de silinmez
      const az = await satisAc();
      await h.ok('kasa', 'POST', `/orders/${az.adisyonId}/items/${az.kalemler[1]!.id}/void`, { qty: 1, reason: 'yanlış' });
      await geriAlCalistir(t.o, az);
      expect(await kalan(az.adisyonId)).toEqual(['1× Zeytin Mumu']);
      // Okutma tam geri alma sırasında geldiyse yalnız asistanın eklediği adet silinir
      const ara = await satisAc();
      const asil = t.o.post;
      t.o.post = async (y, v) => {
        t.o.post = asil;
        await h.ok('kasa', 'POST', `/orders/${ara.adisyonId}/items/${ara.kalemler[0]!.id}/adet`, { ekle: 1 });
        return asil(y, v);
      };
      expect(kartMetinleri(await geriAlCalistir(t.o, ara), trT).baslik).toMatch(/ekleme geri alındı$/);
      expect(await kalan(ara.adisyonId)).toEqual(['1× Zeytin Kokusu']);
    } finally {
      setSyncState('panel.profil', { uygulanan: null, bekleyen: null, at: Date.now() });
    }
  });

  it('yanıtı kaybolan ekleme yeniden söylenince aynı kimlikle gider: bara iki kez düşmez, kart belli olmadığını söyler', async () => {
    const t = ortamOf('kasa');
    await t.tazele();
    const asil = t.o.post;
    /** `yazildi`: kasa kalemi yazdı, yanıtı düştü; `gitmedi`: istek hiç ulaşmadı */
    let kopma: 'yazildi' | 'gitmedi' | null = 'yazildi';
    t.o.post = async (y, g) => {
      if (!kopma || !y.endsWith('/items')) return asil(y, g);
      const k = kopma;
      kopma = null;
      if (k === 'yazildi') await asil(y, g);
      else t.kayit.govdeler.push([y, g]);
      throw new HataYaniti('network', 'Kasaya ulaşılamadı', 0);
    };
    const kimlikler = () => t.kayit.govdeler.filter(([y]) => y.endsWith('/items')).map(([, g]) => (g as { clientBatchId: string }).clientBatchId);
    const kalemler = async (masa: string) => (await h.ok<OrderDTO[]>('patron', 'GET', '/orders?status=acik&limit=500')).find((x) => x.tableName === masa)!.items.map((i) => i.qty);
    const ekle = { adisyon: 'B5', kalemler: satis.kalemler };
    const ilk = await aracCalistir(t.o, 'kasa_adisyona_ekle', ekle);
    expect(ilk.ajana).toMatchObject({ tamam: false, belirsiz: true });
    expect(ilk.kart).toMatchObject({ ton: 'bekliyor', ac: { tur: 'adisyon' } });
    expect(kartMetinleri(ilk.kart!, trT).satirlar.at(-1)).toContain('eklenmiş olabilir');
    const iki = await aracCalistir(t.o, 'kasa_adisyona_ekle', ekle);
    expect(iki.ajana).toMatchObject({ tamam: true });
    expect(kimlikler()).toHaveLength(2);
    expect(new Set(kimlikler()).size).toBe(1);
    expect(await kalemler('B5')).toEqual([1]);
    // İlk deneme yazılmıştı: yeni bir ekleme sanılmasın, geri alma başkasının kalemine dokunmasın
    expect(kartMetinleri(iki.kart!, trT).satirlar).toContain('Önceki deneme zaten eklenmişti, yeniden eklenmedi');
    expect(iki.kart!.geriAl).toBeUndefined();
    expect([t.kayit.sayim, t.kayit.teyit]).toEqual([2, 0]);
    // Sonuç öğrenildi: aynısı yeniden istenirse dokunuşla sorulur, yeni kimlikle gider
    expect((await aracCalistir(t.o, 'kasa_adisyona_ekle', ekle)).ajana).toMatchObject({ tamam: true });
    expect(t.kayit.teyit).toBe(1);
    expect(new Set(kimlikler()).size).toBe(2);
    expect(await kalemler('B5')).toEqual([1, 1]);
    // İstek kasaya hiç ulaşmadıysa yineleme bir kez ekler
    t.kayit.govdeler.length = 0;
    kopma = 'gitmedi';
    const s4 = { adisyon: 'S4', kalemler: satis.kalemler };
    expect((await aracCalistir(t.o, 'kasa_adisyona_ekle', s4)).ajana).toMatchObject({ belirsiz: true });
    expect((await aracCalistir(t.o, 'kasa_adisyona_ekle', s4)).ajana).toMatchObject({ tamam: true });
    expect(new Set(kimlikler()).size).toBe(1);
    expect(await kalemler('S4')).toEqual([1]);
    // İlk deneme yazılmıştı; 10 dakika sonra müşteri gerçekten bir tane daha istedi: dokunuşla sorulur, yeni kimlikle eklenir
    t.kayit.govdeler.length = 0;
    const s3 = { adisyon: 'S3', kalemler: satis.kalemler };
    kopma = 'yazildi';
    await aracCalistir(t.o, 'kasa_adisyona_ekle', s3);
    const simdi = Date.now;
    const saat = vi.spyOn(Date, 'now').mockImplementation(() => simdi() + 10 * 60_000);
    try {
      let soru: IsSorusu | null = null;
      t.o.teyit = async (x) => ((soru = x), true);
      const r = await aracCalistir(t.o, 'kasa_adisyona_ekle', s3);
      expect(soruMetni(soru!).baslik).toMatch(/S3: önceki eklemenin yazıldığı belli değil, yeniden eklensin mi$/);
      // Öncekinin yazıldığı adisyonda görünüyor: kişi kararı ona bakarak verir
      expect(soruMetni(soru!).simdi).toBe('Adisyonda şu an: 1× Zeytin Latte (Orta)');
      expect(r.ajana).toMatchObject({ tamam: true, durum: 'bara gönderildi' });
      expect(kartMetinleri(r.kart!, trT).satirlar).not.toContain('Önceki deneme zaten eklenmişti, yeniden eklenmedi');
    } finally {
      saat.mockRestore();
    }
    expect(new Set(kimlikler()).size).toBe(2);
    expect(await kalemler('S3')).toEqual([1, 1]);
  });

  it('Tükendi: ad kişinin sözünde geçiyorsa hemen, model tamamladıysa dokunuşla; "Geri al" çevirir', async () => {
    const defter = sozDefteri();
    const t = ortamOf('patron', undefined, { koruma: asistanKorumasi(defter), teyit: async () => (t.kayit.teyit++, false) });
    await t.tazele();
    defter.yazdi('lattenin sütü bitti');
    const p = { ad: 'zeytin latte', tur: 'urun', satista: false };
    expect((await aracCalistir(t.o, 'kasa_tukendi', p)).ajana).toMatchObject({ tamam: false });
    expect(t.kayit.teyit).toBe(1);
    expect(t.kayit.postlar).toEqual([]);
    defter.yazdi('zeytin latteyi tükendi yap');
    const r = await aracCalistir(t.o, 'kasa_tukendi', p);
    expect(r.ajana).toMatchObject({ tamam: true });
    expect(t.kayit.teyit).toBe(1);
    expect(kartMetinleri(await geriAlCalistir(t.o, r.kart!.geriAl!), trT)).toEqual({ baslik: 'Zeytin Latte satışa açıldı', satirlar: ['Geri alındı'] });
    await t.tazele();
    expect(t.o.boot().products.find((x) => x.id === P2)!.active).toBe(true);
  });

  it('zaten o durumdaki üründe ve seçenekte "Geri al" yok: geri almak önceki hâli bozardı', async () => {
    const t = ortamOf('patron');
    await t.tazele();
    for (const [p, n] of [[{ ad: 'zeytin latte', tur: 'urun' }, 'ürün'], [{ ad: 'yulaf sütü', tur: 'secenek' }, 'seçenek']] as const) {
      const yap = async (satista: boolean) => {
        const r = await aracCalistir(t.o, 'kasa_tukendi', { ...p, satista });
        expect(r.ajana, n).toMatchObject({ tamam: true });
        await t.tazele();
        return r.kart!.geriAl;
      };
      expect(await yap(true), `${n} zaten satışta`).toBeUndefined();
      expect(await yap(false), n).toMatchObject({ tur: 'satista', satista: true });
      expect(await yap(false), `${n} zaten tükenmiş`).toBeUndefined();
      expect(await yap(true), n).toMatchObject({ tur: 'satista', satista: false });
    }
  });

  it('mağazada kafenin sözü çıkmaz (İngilizcede bar ve check denmez; Türkçesi aynı)', () => {
    for (const k of ['asistan.kart.ekrandanIptal', 'asistan.kart.hesapDegisti', 'asistan.soru.tekrarAdisyon', 'asistan.kart.satisAcik', 'asistan.kart.ekleBelirsiz', 'asistan.kart.bosKapandi', 'asistan.kart.bosAcik', 'asistan.soru.adisyonda'] as const) {
      const m = magazaAnahtari(k, true);
      expect(m, k).toBe(`magaza.${k}`);
      expect(enT(m), k).not.toMatch(/\b(bar|check|table)\b/i);
    }
  });
});

describe('okuma araçları', () => {
  it('ürün arama boyları ve seçenekleri verir; açık adisyonlar ve detay', async () => {
    const { o, tazele } = ortamOf('kasa');
    await tazele();
    const ara = await aracCalistir(o, 'kasa_urun_ara', { sorgu: 'zeytin' });
    expect(ara.ajana).toMatchObject({ tamam: true });
    const latte = (ara.ajana.urunler as { ad: string; boylar?: Record<string, string>; secenekler?: unknown[] }[]).find((x) => x.ad === 'Zeytin Latte')!;
    expect(Object.values(latte.boylar!)).toEqual([tl(9000), tl(10500)]);
    expect(latte.secenekler).toHaveLength(1);
    await aracCalistir(o, 'kasa_adisyona_ekle', { adisyon: 'B3', kalemler: [{ urun: 'zeytin latte', adet: 1, not: 'az köpük' }] });
    const liste = await aracCalistir(o, 'kasa_acik_adisyonlar', {});
    expect((liste.ajana.adisyonlar as { adisyon: string }[]).some((x) => x.adisyon.endsWith('B3'))).toBe(true);
    // G19: listenin tutarları ajana gitmez, kartta görünür; tek adisyonunki (detay, aşağıda) gider
    expect(JSON.stringify(liste.ajana)).not.toMatch(/₺|tutar"|kalan"/);
    expect(liste.ajana.not).toContain('ekran');
    const acikKart = kartMetinleri(liste.kart!, trT);
    expect(liste.kart).toMatchObject({ ton: 'bilgi' });
    expect(acikKart.satirlar.some((x) => /^#\d+ B3 · /.test(x) && x.includes(tl(9000)))).toBe(true);
    expect(kartMetinleri(liste.kart!, enT).satirlar.join(' ')).not.toMatch(/dk|adisyon|açık/);
    const detay = await aracCalistir(o, 'kasa_adisyon_detay', { adisyon: 'B3' });
    expect(detay.ajana).toMatchObject({ tamam: true, tutar: tl(9000), kalan: tl(9000) });
    expect(String((detay.ajana.kalemler as string[])[0])).toContain('Zeytin Latte');
  });

  it('gün özeti rapor yetkisi ister; maliyet ve kâr hiç gitmez', async () => {
    const kasa = ortamOf('kasa');
    await kasa.tazele();
    expect((await aracCalistir(kasa.o, 'kasa_gun_ozeti', {})).ajana).toMatchObject({ tamam: false });
    const patron = ortamOf('patron');
    await patron.tazele();
    const r = await aracCalistir(patron.o, 'kasa_gun_ozeti', {});
    // G19: rakam ajana (ve ElevenLabs'e) hiç gitmez, yalnız ekrandaki karta
    expect(r.ajana).toEqual({ tamam: true, ekranda: true, not: expect.stringContaining('ekran') });
    expect(JSON.stringify(r.ajana)).not.toMatch(/₺|\d/);
    expect(r.kart).toMatchObject({ ton: 'bilgi' });
    const kart = kartMetinleri(r.kart!, trT);
    const ozet = await h.ok<{ netSales: number; receipts: number }>('patron', 'GET', '/reports/summary');
    expect(kart.satirlar).toContain(`Ciro ${tl(ozet.netSales)}`);
    expect(kart.satirlar.some((x) => x.startsWith(`${ozet.receipts} fiş`))).toBe(true);
    expect(JSON.stringify([r.ajana, r.kart])).not.toMatch(/cost|margin|maliyet|kâr/i);
    expect(kartMetinleri(r.kart!, enT).baslik).toBe('Today so far');
  });

  it('çok sayıda açık adisyonda kart kısalır; açık adisyon yoksa kart yok', async () => {
    const { o, tazele } = ortamOf('kasa');
    await tazele();
    const bir = (await h.ok<OrderDTO[]>('patron', 'GET', '/orders?status=acik&limit=500'))[0]!;
    const sahte = (n: number) => ({ ...o, get: async () => Array.from({ length: n }, (_, i) => ({ ...bir, id: `x${i}`, no: 100 + i })) }) as unknown as typeof o;
    const cok = await aracCalistir(sahte(40), 'kasa_acik_adisyonlar', {});
    expect(cok.ajana.sayi).toBe(40);
    const satirlar = kartMetinleri(cok.kart!, trT).satirlar;
    expect(satirlar.length).toBeLessThanOrEqual(17);
    expect(satirlar.at(-2)).toContain('25 adisyon daha');
    expect(satirlar.at(-1)).toBe(`Kalan toplam ${tl(40 * (bir.total - bir.paid))}`);
    const yok = await aracCalistir(sahte(0), 'kasa_acik_adisyonlar', {});
    expect(yok.kart).toBeUndefined();
    expect(yok.ajana).toMatchObject({ tamam: true, sayi: 0 });
  });

  it('ekran açma yalnız bilinen ekranlar; bilinmeyen araç hata, görüşme sürer', async () => {
    const { o, kayit, tazele } = ortamOf('kasa');
    await tazele();
    expect((await aracCalistir(o, 'kasa_ekran_ac', { ekran: 'kasa' })).ajana).toMatchObject({ tamam: true });
    expect(kayit.ac).toEqual(['/kasa']);
    expect((await aracCalistir(o, 'kasa_ekran_ac', { ekran: 'constructor' })).ajana).toMatchObject({ tamam: false });
    expect((await aracCalistir(o, 'sil_her_seyi', {})).ajana).toEqual({ tamam: false, hata: 'Bu araç kasada yok' });
    expect(kayit.ac).toEqual(['/kasa']);
  });

  it('adisyon sözü: masa adı, "masa B1", "#12", "adisyon 7"; "12 numara" masa numarasıdır', async () => {
    const boot = h.boot;
    expect(adisyonHedefi(boot, 'B1')).toMatchObject({ masa: { name: 'B1' } });
    expect(adisyonHedefi(boot, 'Masa b1')).toMatchObject({ masa: { name: 'B1' } });
    expect(adisyonHedefi(boot, '#12')).toEqual({ no: 12 });
    // "12 numara" Türkçede çoğunlukla masanın numarasıdır: "12" adlı masa yok, B12 yalnız aday (numara tahmin edilmez)
    expect(adisyonHedefi(boot, '12 numara')).toEqual({ hata: expect.stringContaining('kişiye sor'), adaylar: ['B12'] });
    expect(adisyonHedefi(boot, 'adisyon 7')).toEqual({ no: 7 });
    expect(adisyonHedefi(boot, 'Z99')).toMatchObject({ hata: expect.stringContaining('masa yok') });
  });

  it('yalnız sayı masadır ("5" → Masa 5; "Masa 15" ve "B5" değil); birden çok masa adaylar; numara yalnız açıkça', () => {
    const masa = (id: string, name: string) => ({ ...h.boot.tables[0]!, id, name });
    const boot: BootstrapDTO = { ...h.boot, tables: [masa('m5', 'Masa 5'), masa('m15', 'Masa 15'), masa('b5', 'B5'), masa('b7', 'Bahçe 7'), masa('t7', 'Teras 7'), masa('n9', '9'), masa('m9', 'Masa 9')] };
    expect(adisyonHedefi(boot, '5')).toMatchObject({ masa: { id: 'm5' } });
    expect(adisyonHedefi(boot, '15')).toMatchObject({ masa: { id: 'm15' } });
    // Adı yalnız o sayı olan masa önce
    expect(adisyonHedefi(boot, '9')).toMatchObject({ masa: { id: 'n9' } });
    expect(adisyonHedefi(boot, '7')).toEqual({ hata: expect.stringContaining('birden çok masaya'), adaylar: ['Bahçe 7', 'Teras 7'] });
    // Masası olmayan sayı adisyon numarası sayılmaz, "#12" de önerilmez: kişiye sorulur
    const yok = adisyonHedefi(boot, '12');
    expect(yok).toEqual({ hata: expect.stringContaining('kişiye sor'), adaylar: [] });
    expect(JSON.stringify(yok)).not.toContain('#12');
    for (const soz of ['#5', 'adisyon 5', 'fiş 5', 'sipariş 5', '#5\'e']) expect(adisyonHedefi(boot, soz), soz).toEqual({ no: 5 });
    // "5 numara", "5 nolu", "no 5": masanın numarası (yalnız sayı gibi), adisyon #5 değil
    for (const soz of ['5 numara', '5 numaralı', '5 nolu', '5 no', 'no 5', 'numara 5', '5 numarayı']) expect(adisyonHedefi(boot, soz), soz).toMatchObject({ masa: { id: 'm5' } });
    expect(adisyonHedefi(boot, '7 numara')).toEqual({ hata: expect.stringContaining('birden çok masaya'), adaylar: ['Bahçe 7', 'Teras 7'] });
    expect(adisyonHedefi(boot, 'b5')).toMatchObject({ masa: { id: 'b5' } });
    expect(adisyonHedefi(boot, 'masa 5')).toMatchObject({ masa: { id: 'm5' } });
  });

  it('yalnız sayıya masa yoksa adı o sayıyla biten masalar yalnız aday ("5" → S5, B5; "#5" önerilmez); "Masa 05" "5"tir', () => {
    // Kurulumun masaları: S1-S8, B1-B12, Ü1-Ü4 ("5'i kartla öde" S5 ya da B5 demektir; #5 başka bir adisyon olabilir)
    const bes = adisyonHedefi(h.boot, '5');
    expect(bes).toEqual({ hata: expect.stringContaining('kişiye sor'), adaylar: ['S5', 'B5'] });
    expect(JSON.stringify(bes)).not.toContain('#5');
    expect(adisyonHedefi(h.boot, '3')).toMatchObject({ adaylar: ['S3', 'B3', 'Ü3'] });
    // Tek masa da olsa sorulur (ödeme hemen alınır, tahmin yok)
    expect(adisyonHedefi(h.boot, '10')).toMatchObject({ adaylar: ['B10'] });
    const masa = (id: string, name: string) => ({ ...h.boot.tables[0]!, id, name });
    // Sayı sayıca karşılaştırılır: "Masa 05" ve "05" adlı masa "5"tir; ayrı sözcük olan masa harfe bitişiğinden önce
    expect(adisyonHedefi({ ...h.boot, tables: [masa('m05', 'Masa 05'), masa('s5', 'S5')] }, '5')).toMatchObject({ masa: { id: 'm05' } });
    expect(adisyonHedefi({ ...h.boot, tables: [masa('n05', '05'), masa('m5', 'Masa 5')] }, '5')).toMatchObject({ masa: { id: 'n05' } });
    expect(adisyonHedefi({ ...h.boot, tables: [masa('s15', 'S15')] }, '5')).toEqual({ hata: expect.stringContaining('masa yok'), adaylar: [] });
  });

  it('numaranın yanında masa ya da tür: aynı numaralı adisyonların adayları çözülür ("#12 Tezgâh", "12 tezgah", "tezgah 12")', () => {
    const boot = h.boot;
    expect(adisyonHedefi(boot, '#12 Tezgâh')).toEqual({ no: 12, ek: 'tezgah' });
    expect(adisyonHedefi(boot, '12 tezgah')).toEqual({ no: 12, ek: 'tezgah' });
    expect(adisyonHedefi(boot, 'Tezgâh 12')).toEqual({ no: 12, ek: 'tezgah' });
    expect(adisyonHedefi(boot, '#12 Gel-al')).toEqual({ no: 12, ek: 'gel al' });
    expect(adisyonHedefi(boot, '#12 Online')).toEqual({ no: 12, ek: 'online' });
    expect(adisyonHedefi(boot, '#41 Masa 5')).toEqual({ no: 41, ek: 'masa 5' });
    expect(adisyonHedefi(boot, '#12 B3 Online')).toEqual({ no: 12, ek: 'b3 online' });
    expect(adisyonHedefi(boot, 'adisyon 12 b3')).toEqual({ no: 12, ek: 'b3' });
    // Tür sözü olmayan ek numara sayılmaz; masa adı önce ("Tezgah 1" adlı masa varsa o)
    expect(adisyonHedefi(boot, '12 bahçe')).toMatchObject({ hata: expect.stringContaining('masa yok') });
    const masa = (id: string, name: string) => ({ ...h.boot.tables[0]!, id, name });
    expect(adisyonHedefi({ ...h.boot, tables: [masa('t1', 'Tezgah 1')] }, 'tezgah 1')).toMatchObject({ masa: { id: 't1' } });
  });

  it('masa adındaki sayı birebir: "masa 1" "Masa 10"u, "tezgah 5" "Tezgah 50"yi bulmaz; "masa 01" "Masa 1"i bulur', () => {
    const masa = (id: string, name: string) => ({ ...h.boot.tables[0]!, id, name });
    const boot: BootstrapDTO = { ...h.boot, tables: [masa('m10', 'Masa 10'), masa('m11', 'Masa 11'), masa('t50', 'Tezgah 50')] };
    expect(adisyonHedefi(boot, 'masa 1')).toEqual({ hata: expect.stringContaining('masa yok'), adaylar: [] });
    expect(adisyonHedefi(boot, 'tezgah 5')).not.toHaveProperty('masa');
    expect(adisyonHedefi(boot, '5 nolu tezgah')).not.toHaveProperty('masa');
    expect(adisyonHedefi(boot, 'masa 10')).toMatchObject({ masa: { id: 'm10' } });
    expect(adisyonHedefi(boot, 'tezgah 50')).toMatchObject({ masa: { id: 't50' } });
    expect(adisyonHedefi({ ...boot, tables: [masa('m1', 'Masa 1'), ...boot.tables] }, 'masa 01')).toMatchObject({ masa: { id: 'm1' } });
    // Ürün adında da: "kola 33" "Kola 330 ml"yi bulmaz, "su 1" "Su 1,5 lt"yi bulur
    const l = [
      { id: 'k', adlar: ['Kola 330 ml'] },
      { id: 's', adlar: ['Su 1,5 lt'] },
    ];
    expect(adaGore(l, 'kola 33')).toEqual({ tek: null, adaylar: [] });
    expect(adaGore(l, 'su 1').tek?.id).toBe('s');
    expect(adaGore(l, 'kola 330').tek?.id).toBe('k');
  });

  it('"5 nolu masa", "12 numaralı masa", "5 no masa": masanın numarası (masa), adisyon numarası değil; "#5 masa" adisyon', () => {
    const masa = (id: string, name: string) => ({ ...h.boot.tables[0]!, id, name });
    const boot: BootstrapDTO = { ...h.boot, tables: [masa('m1', 'Masa 1'), masa('m5', 'Masa 5'), masa('m12', 'Masa 12'), masa('b7', 'B7')] };
    for (const soz of ['5 nolu masa', '5 numaralı masa', '5 no masa', '5 numara masa', 'no 5 masa', '5 nolu masaya', '5 numaralı masadaki', '5. masa'])
      expect(adisyonHedefi(boot, soz), soz).toMatchObject({ masa: { id: 'm5' } });
    expect(adisyonHedefi(boot, '12 numaralı masa')).toMatchObject({ masa: { id: 'm12' } });
    // Öyle masa yoksa numara tahmin edilmez: adı o sayıyla biten masa aday, yoksa kişiye sorulur
    expect(adisyonHedefi(boot, '7 nolu masa')).toEqual({ hata: expect.stringContaining('kişiye sor'), adaylar: ['B7'] });
    expect(adisyonHedefi(boot, '9 nolu masa')).toEqual({ hata: expect.stringContaining('kişiye sor'), adaylar: [] });
    expect(adisyonHedefi(h.boot, '3 nolu masa')).toMatchObject({ adaylar: ['S3', 'B3', 'Ü3'] });
    // Açıkça adisyon: "#" ya da "adisyon" sözüyle numara kalır
    expect(adisyonHedefi(boot, '#5 masa')).toEqual({ no: 5, ek: 'masa' });
    expect(adisyonHedefi(boot, 'adisyon 5 masa')).toEqual({ no: 5, ek: 'masa' });
    expect(adisyonHedefi(boot, '5 nolu')).toMatchObject({ masa: { id: 'm5' } });
    // Kesmeli ek: "no'lu", TDK'nın "no.lu"su ve "masa'ya" bitişik yazılmış gibi
    for (const soz of ["5 no'lu masa", '5 no.lu masa', "5 nolu masa'ya", "5 numaralı masa'nın", "5 No'lu Masa", '5 no’lu masa’ya', "Masa 5'e"])
      expect(adisyonHedefi(boot, soz), soz).toMatchObject({ masa: { id: 'm5' } });
    expect(adisyonHedefi(boot, "7 no'lu masa")).toEqual({ hata: expect.stringContaining('kişiye sor'), adaylar: ['B7'] });
    // Kesmeli masa adı yine birebir tutar
    expect(adisyonHedefi({ ...h.boot, tables: [masa('a', "Ali'nin Masası"), masa('a2', 'Ali Bey')] }, "Ali'nin masası")).toMatchObject({ masa: { id: 'a' } });
  });

  it('sayının eki ("3\'ü", "9\'a", "3 ü") söz sayılmaz: masa adının öbür sözcüğüne uymaz, yalın sayı gibi sorulur', () => {
    const masa = (id: string, name: string) => ({ ...h.boot.tables[0]!, id, name });
    const boot: BootstrapDTO = { ...h.boot, tables: ['Bahçe 3', 'Üst 3', 'Alt 3', 'İç 1', 'Bahçe 1', 'Teras 1', 'Üst 9', 'Alt 9', 'Teras 4'].map((ad) => masa(ad, ad)) };
    for (const [soz, adaylar] of [
      ["3'ü", ['Bahçe 3', 'Üst 3', 'Alt 3']],
      ["3'e", ['Bahçe 3', 'Üst 3', 'Alt 3']],
      ['3 ü', ['Bahçe 3', 'Üst 3', 'Alt 3']],
      ["1'i", ['İç 1', 'Bahçe 1', 'Teras 1']],
      ["9'a", ['Üst 9', 'Alt 9']],
      ["9'u", ['Üst 9', 'Alt 9']],
      ["9'daki", ['Üst 9', 'Alt 9']],
      ['9 a', ['Üst 9', 'Alt 9']],
      ["3'ü masa", ['Bahçe 3', 'Üst 3', 'Alt 3']],
    ] as const)
      expect(adisyonHedefi(boot, soz), soz).toEqual({ hata: expect.stringContaining('birden çok masaya'), adaylar });
    // Tek masa tutarsa o; masa adı da ekiyle olur
    expect(adisyonHedefi(boot, "4'ü")).toMatchObject({ masa: { id: 'Teras 4' } });
    expect(adisyonHedefi(boot, "Üst 3'ü")).toMatchObject({ masa: { id: 'Üst 3' } });
    expect(adisyonHedefi(boot, "Alt 9'a")).toMatchObject({ masa: { id: 'Alt 9' } });
  });

  it('"5 nolu tezgah" "5 tezgah" gibi: önce "Tezgah 5" adlı masa, yoksa türüyle numara (#5 tezgâh satışı)', () => {
    const masa = (id: string, name: string) => ({ ...h.boot.tables[0]!, id, name });
    const boot: BootstrapDTO = { ...h.boot, tables: [...[1, 2, 3, 4, 5, 6].map((i) => masa(`t${i}`, `Tezgah ${i}`)), masa('m5', 'Masa 5')] };
    for (const soz of ['tezgah 5', '5 tezgah', '5 nolu tezgah', '5 numaralı tezgah', 'no 5 tezgah', "5 no'lu tezgah", "5 nolu tezgah'ı"])
      expect(adisyonHedefi(boot, soz), soz).toMatchObject({ masa: { id: 't5' } });
    // Öyle masa yoksa türüyle numara; "#" ya da "adisyon" ile açıkça numara
    for (const soz of ['5 nolu tezgah', '5 numaralı tezgah', 'no 5 tezgah', '5 tezgah']) expect(adisyonHedefi(h.boot, soz), soz).toEqual({ no: 5, ek: 'tezgah' });
    expect(adisyonHedefi(boot, '#5 tezgah')).toEqual({ no: 5, ek: 'tezgah' });
    expect(adisyonHedefi(boot, 'adisyon 5 tezgah')).toEqual({ no: 5, ek: 'tezgah' });
    // Tür sözü olmayan ek numara sayılmaz
    expect(adisyonHedefi(h.boot, '12 nolu bahçe')).toMatchObject({ hata: expect.stringContaining('masa yok') });
  });

  it('kapanışın nedeni: geçersiz kılma reddiyse kurulum yenilenmeli; kabulden önce başka kapanış kurulum demez; hiç açılmadıysa bağlantı', () => {
    // ElevenLabs'in reddi: error olayı (override_error) ya da kapanışın nedeni
    const ret = JSON.stringify({ type: 'error', error_event: { code: 1008, error_type: 'override_error', message: "Override for field 'prompt' is not allowed by config." } });
    expect(gecersizKilmaReddi(ret)).toBe(true);
    for (const ham of [JSON.stringify({ type: 'error', error_event: { code: 1002, error_type: 'llm_error' } }), JSON.stringify({ type: 'ping' }), 'null', '{bozuk']) expect(gecersizKilmaReddi(ham), ham).toBe(false);
    expect(kapanisNedeni({ acildi: true, basladi: false, reddedildi: true })).toBe('asistan.kurulumYenile');
    expect(kapanisNedeni({ acildi: true, basladi: false, reddedildi: false, neden: "Override for field 'prompt' is not allowed by config." })).toBe('asistan.kurulumYenile');
    // Kota, ElevenLabs'in hatası, kopan ağ: kurulum söylenmez (sahip boşuna güncellemez), yeniden denenir
    for (const neden of ['', 'Quota exceeded', 'Internal server error', undefined])
      expect(kapanisNedeni({ acildi: true, basladi: false, reddedildi: false, neden }), String(neden)).toBe('asistan.baslamadi');
    expect(kapanisNedeni({ acildi: false, basladi: false, reddedildi: false })).toBe('asistan.koptu');
    expect(kapanisNedeni({ acildi: true, basladi: true, reddedildi: false, neden: 'override' })).toBeNull();
    // Kurulum Uzaktan'daki karttan yenilenir; genel ileti kurulum demez
    expect(cevir('tr', 'asistan.kurulumYenile')).toMatch(/Asistan kartından günceller/);
    expect(cevir('en', 'asistan.kurulumYenile')).toMatch(/on the Assistant card/);
    expect(cevir('tr', 'asistan.baslamadi')).not.toMatch(/kurulum/);
  });

  it('sepette bekleyen kalem: gönderilmemiş satır ya da kasaya ulaşamamış gönderim', () => {
    expect(sepetteBekleyen({ byOrder: {}, batches: {} }, 'a')).toBe(false);
    expect(sepetteBekleyen({ byOrder: { a: [] }, batches: {} }, 'a')).toBe(false);
    expect(sepetteBekleyen({ byOrder: { a: [{ key: 'x' }] }, batches: {} }, 'a')).toBe(true);
    expect(sepetteBekleyen({ byOrder: { b: [{ key: 'x' }] }, batches: { a: { id: 'g1' } } }, 'a')).toBe(true);
    expect(sepetteBekleyen({ byOrder: { b: [{ key: 'x' }] } }, 'a')).toBe(false);
  });

  describe('açık adisyonun bulunması (sahte liste)', () => {
    const masa = (id: string, name: string) => ({ ...h.boot.tables[0]!, id, name });
    const adisyonOf = (x: Partial<OrderDTO>): OrderDTO =>
      ({ id: `o-${x.no}-${x.source ?? 'pos'}-${x.tableId ?? 'x'}`, status: 'acik', type: 'masa', tableId: null, tableName: null, source: 'pos', extPaid: false, total: 5000, paid: 0, items: [], payments: [], split: null, room: null, platform: null, openedAt: 0, ...x }) as OrderDTO;
    const sahte = (acik: OrderDTO[], masalar = [masa('m5', 'Masa 5'), masa('m6', 'Masa 6')]) => {
      const boot: BootstrapDTO = { ...h.boot, tables: masalar };
      const o = {
        boot: () => boot,
        can: () => true,
        get: async <T,>(y: string): Promise<T> => (y.startsWith('/orders?') ? acik : acik.find((x) => y === `/orders/${x.id}`)) as T,
        post: async () => {
          throw new Error('istek gitmemeli');
        },
        hataMetni: (e: unknown) => String(e),
      } as unknown as AsistanOrtami;
      return o;
    };

    it('aynı numaralı birden çok açık adisyon (sitenin siparişi): tahmin edilmez, adaylar; seçilen aday tek adisyona iner', async () => {
      const o = sahte([adisyonOf({ no: 12, type: 'tezgah' }), adisyonOf({ no: 12, type: 'online', source: 'laffogato', extPaid: true, total: 7000 }), adisyonOf({ no: 13, type: 'masa', tableId: 'm5', tableName: 'Masa 5' })]);
      const r = await aracCalistir(o, 'kasa_adisyon_detay', { adisyon: '#12' });
      expect(r.ajana).toMatchObject({ tamam: false, hata: expect.stringContaining('kişiye sor'), adaylar: ['#12 Tezgâh', '#12 Online'] });
      expect((await aracCalistir(o, 'kasa_adisyon_detay', { adisyon: '#13' })).ajana).toMatchObject({ tamam: true, adisyon: '#13 Masa 5' });
      // Ajan kişinin seçtiği adayı aynen gönderir; doğal biçimler de olur
      for (const [soz, ad, tutar] of [
        ['#12 Tezgâh', '#12 Tezgâh', 5000],
        ['12 tezgah', '#12 Tezgâh', 5000],
        ['tezgah 12', '#12 Tezgâh', 5000],
        ['#12 Online', '#12 Online', 7000],
        ['12 online', '#12 Online', 7000],
      ] as const)
        expect((await aracCalistir(o, 'kasa_adisyon_detay', { adisyon: soz })).ajana, soz).toMatchObject({ tamam: true, adisyon: ad, tutar: tl(tutar) });
      // Söylenen tür o numarada yoksa tahmin yok: o numaradakiler aday
      expect((await aracCalistir(o, 'kasa_adisyon_detay', { adisyon: '#12 Paket' })).ajana).toMatchObject({ tamam: false, adaylar: ['#12 Tezgâh', '#12 Online'] });
    });

    it('sitenin QR siparişi aynı masada aynı numarayla: aday türüyle ayrılır ("#12 B3" ve "#12 B3 Online")', async () => {
      const kasa = adisyonOf({ id: 'k12', no: 12, tableId: 'b3', tableName: 'B3' });
      const qr = adisyonOf({ id: 's12', no: 12, type: 'online', tableId: 'b3', tableName: 'B3', source: 'laffogato', extPaid: true, total: 7000 });
      const o = sahte([kasa, qr]);
      const r = await aracCalistir(o, 'kasa_adisyon_detay', { adisyon: '#12' });
      expect(r.ajana).toMatchObject({ tamam: false, adaylar: ['#12 B3', '#12 B3 Online'] });
      expect((await aracCalistir(o, 'kasa_adisyon_detay', { adisyon: '#12 B3' })).ajana).toMatchObject({ tamam: true, tutar: tl(5000) });
      expect((await aracCalistir(o, 'kasa_adisyon_detay', { adisyon: '#12 B3 Online' })).ajana).toMatchObject({ tamam: true, tutar: tl(7000) });
      expect((await aracCalistir(o, 'kasa_adisyon_detay', { adisyon: '#12 Online' })).ajana).toMatchObject({ tamam: true, tutar: tl(7000) });
    });

    it('masada iki adisyon: adaylar numara ve masayla; numara sitenin siparişiyle çakışsa da döngü yok', async () => {
      const m41 = adisyonOf({ id: 'k41', no: 41, tableId: 'm5', tableName: 'Masa 5' });
      const m42 = adisyonOf({ id: 'k42', no: 42, tableId: 'm5', tableName: 'Masa 5', total: 6000 });
      const s41 = adisyonOf({ id: 's41', no: 41, type: 'online', source: 'laffogato', extPaid: true, total: 7000 });
      const o = sahte([m41, m42, s41]);
      const masa = await aracCalistir(o, 'kasa_adisyon_detay', { adisyon: 'Masa 5' });
      expect(masa.ajana).toMatchObject({ tamam: false, adaylar: ['#41 Masa 5', '#42 Masa 5'] });
      // Her aday aynen gönderilince tek adisyona iner
      for (const [aday, tutar] of [['#41 Masa 5', 5000], ['#42 Masa 5', 6000]] as const)
        expect((await aracCalistir(o, 'kasa_adisyon_detay', { adisyon: aday })).ajana, aday).toMatchObject({ tamam: true, adisyon: aday, tutar: tl(tutar) });
      expect((await aracCalistir(o, 'kasa_adisyon_detay', { adisyon: '#41' })).ajana).toMatchObject({ tamam: false, adaylar: ['#41 Masa 5', '#41 Online'] });
      // Aynı adla iki adisyon: aday onları ayıramaz, sorulmaz (döngü yok), iş ekrandan
      const ikiz = sahte([adisyonOf({ id: 'a7', no: 7, type: 'tezgah' }), adisyonOf({ id: 'b7', no: 7, type: 'tezgah' })]);
      for (const soz of ['#7', '#7 Tezgâh']) expect((await aracCalistir(ikiz, 'kasa_adisyon_detay', { adisyon: soz })).ajana, soz).toEqual({ tamam: false, hata: expect.stringContaining('ekrandan') });
    });

    it('"5 nolu masa" masanın adisyonudur: başka masada açık #5 adisyonu alınmaz', async () => {
      // #5 Masa 6'da, #6 Masa 5'te açık: "5 nolu masa" Masa 5'in hesabıdır (#6)
      const o = sahte([adisyonOf({ id: 'k5', no: 5, tableId: 'm6', tableName: 'Masa 6', total: 64500 }), adisyonOf({ id: 'k6', no: 6, tableId: 'm5', tableName: 'Masa 5' })]);
      for (const soz of ['5 nolu masa', '5 numaralı masa', '5 no masa'])
        expect((await aracCalistir(o, 'kasa_adisyon_detay', { adisyon: soz })).ajana, soz).toMatchObject({ tamam: true, adisyon: '#6 Masa 5', tutar: tl(5000) });
      // Açıkça numara söylenince #5
      expect((await aracCalistir(o, 'kasa_adisyon_detay', { adisyon: '#5' })).ajana).toMatchObject({ tamam: true, adisyon: '#5 Masa 6' });
    });

    it('"5 numara", "5 nolu", "5 no\'lu masa\'ya": Masa 5\'in hesabı; başka masadaki #5 tahsil edilmez', async () => {
      // Masa 1-30; Masa 5'in hesabı #9, #5 Masa 17'de
      const masalar = Array.from({ length: 30 }, (_, i) => masa(`m${i + 1}`, `Masa ${i + 1}`));
      const acik = [adisyonOf({ id: 'k5', no: 5, tableId: 'm17', tableName: 'Masa 17', total: 64500 }), adisyonOf({ id: 'k9', no: 9, tableId: 'm5', tableName: 'Masa 5' })];
      const o = sahte(acik, masalar);
      for (const soz of ['5', '5 numara', '5 numaralı', '5 nolu', '5 no', 'no 5', "5 no'lu masa", '5 no.lu masa', "5 nolu masa'ya", "5 numaralı masa'nın"])
        expect((await aracCalistir(o, 'kasa_adisyon_detay', { adisyon: soz })).ajana, soz).toMatchObject({ tamam: true, adisyon: '#9 Masa 5', tutar: tl(5000) });
      expect((await aracCalistir(o, 'kasa_adisyon_detay', { adisyon: '#5' })).ajana).toMatchObject({ tamam: true, adisyon: '#5 Masa 17' });
    });

    it('"5 nolu tezgah": "Tezgah 5" adlı oturağın hesabı; aynı numaralı tezgâh satışı tahsil edilmez', async () => {
      // Bar oturakları "Tezgah 1".."Tezgah 6" adlı masa; Tezgah 5'in hesabı #20, #5 masasız bir tezgâh satışı
      const masalar = [1, 2, 3, 4, 5, 6].map((i) => masa(`t${i}`, `Tezgah ${i}`));
      const acik = [adisyonOf({ id: 'k20', no: 20, tableId: 't5', tableName: 'Tezgah 5' }), adisyonOf({ id: 'k5', no: 5, type: 'tezgah', total: 12000 })];
      const o = sahte(acik, masalar);
      for (const soz of ['tezgah 5', '5 tezgah', '5 nolu tezgah', '5 numaralı tezgah', 'no 5 tezgah'])
        expect((await aracCalistir(o, 'kasa_adisyon_detay', { adisyon: soz })).ajana, soz).toMatchObject({ tamam: true, adisyon: '#20 Tezgah 5' });
      // Tezgâh satışı #5 adayıyla ("#5 Tezgâh") ya da açıkça numarayla
      for (const soz of ['#5 Tezgâh', '#5', 'adisyon 5 tezgah']) expect((await aracCalistir(o, 'kasa_adisyon_detay', { adisyon: soz })).ajana, soz).toMatchObject({ tamam: true, adisyon: '#5 Tezgâh', tutar: tl(12000) });
    });

    it('sayının eki ("3\'ü", "9\'a") tek masaya inmez: yalın sayı gibi adaylar sorulur, ödeme alınmaz', async () => {
      const adlar = ['Bahçe 3', 'Üst 3', 'Alt 3', 'İç 1', 'Bahçe 1', 'Teras 1', 'Üst 9', 'Alt 9'];
      const acik = adlar.map((ad, i) => adisyonOf({ id: `k${i}`, no: 11 + i, tableId: ad, tableName: ad }));
      const o = sahte(acik, adlar.map((ad) => masa(ad, ad)));
      for (const [soz, adaylar] of [
        ["3'ü", ['Bahçe 3', 'Üst 3', 'Alt 3']],
        ["1'i", ['İç 1', 'Bahçe 1', 'Teras 1']],
        ["9'a", ['Üst 9', 'Alt 9']],
        ["9'u", ['Üst 9', 'Alt 9']],
        ['3 ü', ['Bahçe 3', 'Üst 3', 'Alt 3']],
      ] as const)
        // sahte `post` atar: ödeme denenseydi hata "istek gitmemeli" olurdu
        expect((await aracCalistir(o, 'kasa_adisyonu_ode', { adisyon: soz, odeme_turu: 'nakit' })).ajana, soz).toEqual({ tamam: false, hata: expect.stringContaining('kişiye sor'), adaylar });
    });

    it('masanın adisyonu kasanınkidir: sitede ödenmiş QR siparişi sayılmaz', async () => {
      const qr = adisyonOf({ no: 40, tableId: 'm5', tableName: 'Masa 5', source: 'laffogato', extPaid: true });
      const kasa = adisyonOf({ no: 41, tableId: 'm5', tableName: 'Masa 5' });
      expect((await aracCalistir(sahte([qr, kasa]), 'kasa_adisyon_detay', { adisyon: '5' })).ajana).toMatchObject({ tamam: true, adisyon: '#41 Masa 5' });
      // Masada yalnız ödenmiş QR siparişi varsa masada açık adisyon yok
      expect((await aracCalistir(sahte([qr]), 'kasa_adisyon_detay', { adisyon: 'Masa 5' })).ajana).toMatchObject({ tamam: false, hata: expect.stringContaining('açık adisyon yok') });
      expect((await aracCalistir(sahte([qr]), 'kasa_adisyonu_ode', { adisyon: 'Masa 5', odeme_turu: 'nakit' })).ajana).toMatchObject({ tamam: false, hata: expect.stringContaining('açık adisyon yok') });
    });
  });
});
