import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  asistanKorumasi,
  BIRINCI_ACILIS_MS,
  BIRINCI_GECERLI_MS,
  DOKUM_BEKLE_MS,
  evetMi,
  geriSayimBaslat,
  geriSayimIlerle,
  GERI_SAYIM_MS,
  IKINCI_ACILIS_MS,
  OKUMA_YEDEK_MS,
  type OnayDurumu,
  onayBaslat,
  onayIlerle,
  retMi,
  retSozu,
  SORU_EN_COK_MS,
  SOZ_BITIS_MS,
  SOZ_GECERLI_MS,
  sozDefteri,
  sozDegisti,
  sozuBekle,
  YINELEME_MS,
} from '../src/lib/sesli-onay';

/**
 * Sesli ve yazılı asistanın para koruması (K3; docs/ASISTAN-SES.md "Sesle konuşma"): basış, söz, iki aşamalı onay, söz
 * başına tek para işi ve 60 saniyelik yineleme. Tarayıcı, mikrofon ve ElevenLabs yok: saat sahte, olaylar elle verilir.
 * Asıl söz: onayı MODEL değil bu kod işler; para işi yalnız ekrana dokunuşla biten iki aşamadan sonra yapılır.
 */

const T0 = 1_000_000;
beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(T0);
});
afterEach(() => vi.useRealTimers());
const gec = (ms: number) => vi.advanceTimersByTimeAsync(ms);

describe('onay ve ret sözleri', () => {
  it('onay yalnız TAM eşleşen kısa söz: cümle içindeki, yinelenen ya da soru olan "evet" onay değildir', () => {
    for (const s of ['evet', 'Evet.', ' EVET! ', 'onaylıyorum', 'Yap', 'kesin', 'yes', 'Confirm.']) expect(evetMi(s), s).toBe(true);
    for (const s of ['evet evet', 'evet al', 'evet mi', 'Evet?', 'Yap?', 'Yes?', 'evet ama nakit', 'yapma', 'evet hayır', 'tamam', 'olur', 'hı hı', '', 'yesterday']) expect(evetMi(s), s).toBe(false);
  });

  it('ret geniştir: açık soruda ilk sözcük yeter ("hayır yanlış masa"); tek başına ret ayrıca bilinir ("hayır, iki latte" düzeltmedir)', () => {
    for (const s of ['hayır', 'Hayır, yanlış masa', 'dur dur', 'vazgeç', 'vazgeçtim', 'iptal et', 'yok', 'no', 'No, wrong table', 'cancel', 'stop']) expect(retMi(s), s).toBe(true);
    for (const s of ['evet', 'durum ne', 'notlu latte', 'nohut', '']) expect(retMi(s), s).toBe(false);
    for (const s of ['hayır', 'Dur!', 'yok dur', 'vazgeç', 'no', 'cancel']) expect(retSozu(s), s).toBe(true);
    for (const s of ['hayır iki latte kart', 'no, two lattes']) expect(retSozu(s), s).toBe(false);
  });
});

describe('basış ve söz', () => {
  it('basışsız döküm söz sayılmaz; döküm basılıyken ya da bırakıştan kısa süre sonra o basışa yazılır', async () => {
    const d = sozDefteri();
    expect(d.dokum('bir latte kredi kartı')).toBeNull();
    expect(d.son()).toBeNull();
    d.basti();
    await gec(900);
    d.birakti();
    await gec(400);
    expect(d.dokum('bir latte')).toMatchObject({ metin: 'bir latte', kaynak: 'ses' });
    await gec(200);
    d.dokum('kredi kartı');
    expect(d.son()!.metin).toBe('bir latte kredi kartı');
    // Çok sonra gelen döküm bu basışın değildir (ajanın sesi, ortamdaki konuşma)
    await gec(DOKUM_BEKLE_MS + SOZ_BITIS_MS);
    expect(d.dokum('evet')).toBeNull();
    expect(d.son()!.metin).toBe('bir latte kredi kartı');
  });

  it('söz düğme bırakılıp dökümün ardından sessizlik olunca biter', async () => {
    const d = sozDefteri();
    d.basti();
    await gec(500);
    d.dokum('bir latte');
    await gec(5000);
    expect(d.bitti(d.son()!), 'düğme basılı').toBe(false);
    d.birakti();
    expect(d.bitti(d.son()!)).toBe(false);
    await gec(SOZ_BITIS_MS);
    expect(d.bitti(d.son()!)).toBe(true);
  });

  it('önceki basışın geç gelen dökümü hemen ardından başlayan yeni basışa yazılmaz', async () => {
    const d = sozDefteri();
    const a = d.basti();
    await gec(400);
    d.birakti();
    await gec(300);
    const b = d.basti();
    await gec(200);
    // "evet" önceki basışta söylendi, dökümü şimdi geldi
    expect(d.dokum('evet')!.id).toBe(a);
    expect(d.son()!.id).toBe(b);
    expect(d.son()!.metin).toBe('');
    expect(d.dokum('bir çay')!.id).toBe(b);
  });

  it('yazılan ileti hemen biten sözdür', () => {
    const d = sozDefteri();
    d.yazdi('1 latte kredi kartı');
    expect(d.son()).toMatchObject({ kaynak: 'yazi', metin: '1 latte kredi kartı' });
    expect(d.bitti(d.son()!)).toBe(true);
  });
});

describe('yazma aracı sözün bitmesini bekler', () => {
  const sonuc = (p: Promise<unknown>) => {
    const s = { v: undefined as unknown };
    void p.then((v) => (s.v = v));
    return s;
  };

  it('döküm araçtan SONRA gelirse o ana dek hiçbir şey yapılmaz; döküm gelip söz bitince iş başlar', async () => {
    const d = sozDefteri();
    d.basti();
    await gec(800);
    d.birakti();
    const s = sonuc(sozuBekle(d, () => true));
    await gec(900);
    expect(s.v).toBeUndefined();
    d.dokum('bir latte kredi kartı');
    await gec(SOZ_BITIS_MS - 200);
    expect(s.v).toBeUndefined();
    await gec(400);
    expect(s.v).toMatchObject({ soz: { metin: 'bir latte kredi kartı' } });
  });

  it('döküm hiç gelmezse (model uydurdu ya da ses anlaşılmadı) iş yapılmaz', async () => {
    const d = sozDefteri();
    expect(await sozuBekle(d, () => true)).toEqual({ neden: 'dokum_yok' });
    d.basti();
    await gec(300);
    d.birakti();
    const s = sonuc(sozuBekle(d, () => true));
    await gec(DOKUM_BEKLE_MS + 200);
    expect(s.v).toEqual({ neden: 'dokum_yok' });
  });

  it('araç çağrısından sonra söz uzarsa çağrı bayattır: "bir latte … yok iki latte"', async () => {
    const d = sozDefteri();
    d.basti();
    await gec(500);
    d.dokum('bir latte kredi kartı');
    const s = sonuc(sozuBekle(d, () => true));
    await gec(600);
    d.dokum('yok iki latte');
    d.birakti();
    await gec(SOZ_BITIS_MS + 200);
    expect(s.v).toEqual({ neden: 'soz_uzadi' });
  });

  it('araç beklerken ya da gelmeden önce kişi yeniden konuşmaya başladıysa çağrı bayattır', async () => {
    const d = sozDefteri();
    d.basti();
    await gec(500);
    d.dokum('bir latte kredi kartı');
    d.birakti();
    const s = sonuc(sozuBekle(d, () => true));
    await gec(200);
    d.basti();
    await gec(200);
    expect(s.v).toEqual({ neden: 'soz_uzadi' });
    // Basılı ve henüz dökümü yok: bu çağrı önceki sözün
    expect(await sozuBekle(d, () => true)).toEqual({ neden: 'soz_uzadi' });
  });

  it('sıra beklerken söz değiştiyse ya da eskidiyse çağrı bayattır: çalıştırmadan hemen önce bir daha bakılır', async () => {
    const d = sozDefteri();
    d.yazdi('kahve bitti, B2 masasına bir latte');
    const soz = { ...d.son()! };
    expect(sozDegisti(d, soz)).toBeNull();
    d.basti();
    expect(sozDegisti(d, soz), 'kişi yeniden konuşmaya başladı').toBe('soz_uzadi');
    d.birakti();
    d.dokum('latte');
    const ses = { ...d.son()! };
    expect(sozDegisti(d, ses)).toBeNull();
    await gec(200);
    d.dokum('iki olsun');
    expect(sozDegisti(d, ses), 'aynı basışta uzadı').toBe('soz_uzadi');
    const uzun = { ...d.son()! };
    await gec(SOZ_GECERLI_MS + 1000);
    expect(sozDegisti(d, uzun)).toBe('eski');
    d.sil();
    expect(sozDegisti(d, uzun)).toBe('soz_uzadi');
  });

  it('söz tek başına ret ise, söz eskidiyse ya da görüşme bittiyse iş yapılmaz; yazılı söz hemen geçer', async () => {
    const d = sozDefteri();
    d.yazdi('1 latte kredi kartı');
    expect(await sozuBekle(d, () => true)).toMatchObject({ soz: { kaynak: 'yazi' } });
    d.basti();
    await gec(300);
    d.dokum('yok dur');
    d.birakti();
    await gec(SOZ_BITIS_MS);
    expect(await sozuBekle(d, () => true)).toEqual({ neden: 'ret' });
    d.basti();
    await gec(300);
    d.dokum('bir latte kart');
    d.birakti();
    await gec(SOZ_GECERLI_MS + SOZ_BITIS_MS + 1);
    expect(await sozuBekle(d, () => true)).toEqual({ neden: 'eski' });
    d.basti();
    await gec(300);
    d.birakti();
    let gecerli = true;
    const s = sonuc(sozuBekle(d, () => gecerli));
    await gec(200);
    gecerli = false;
    await gec(200);
    expect(s.v).toEqual({ neden: 'bitti' });
  });
});

describe('iki aşamalı onay', () => {
  /** Sesle söylenmiş ve bitmiş söz */
  const soz = (id: number, basladi: number, metin: string) => ({ id, kaynak: 'ses' as const, basladi, birakildi: basladi + 400, metin, sonDokum: basladi + 600 });
  const dokun = (asama: 'uyari' | 'birinci' | 'ikinci') => ({ tur: 'dokun' as const, asama });

  it('iki dokunuş: ikinci düğme 2 saniye kapalı, çift dokunuş ikinciye geçmez', () => {
    let d = onayBaslat({ yineleme: false, simdi: T0 });
    expect(d).toMatchObject({ asama: 'birinci', sonuc: null });
    // Pencere parmağın altında açıldı
    d = onayIlerle(d, dokun('birinci'), T0 + BIRINCI_ACILIS_MS - 1);
    expect(d.asama).toBe('birinci');
    const t1 = T0 + 1000;
    d = onayIlerle(d, dokun('birinci'), t1);
    expect(d.asama).toBe('ikinci');
    // Aynı düğmeye çift dokunuş; ikinci düğme henüz kapalı
    expect(onayIlerle(d, dokun('birinci'), t1 + 50)).toBe(d);
    expect(onayIlerle(d, dokun('ikinci'), t1 + IKINCI_ACILIS_MS - 1)).toBe(d);
    d = onayIlerle(d, dokun('ikinci'), t1 + IKINCI_ACILIS_MS);
    expect(d.sonuc).toBe('onay');
  });

  it('birinci onay sesle: soru okunduktan SONRA başlayan yeni basışta tam "evet"; ikinci onay hiçbir sözle verilmez', () => {
    let d = onayBaslat({ yineleme: false, simdi: T0 });
    d = onayIlerle(d, { tur: 'okuma' }, T0 + 300);
    // Soru okunurken başlayan basış
    d = onayIlerle(d, { tur: 'soz', soz: soz(2, T0 + 500, 'evet'), bitti: true }, T0 + 1500);
    expect(d.asama).toBe('birinci');
    d = onayIlerle(d, { tur: 'okundu' }, T0 + 2000);
    d = onayIlerle(d, { tur: 'soz', soz: soz(2, T0 + 500, 'evet'), bitti: true }, T0 + 2100);
    expect(d.asama, 'sorudan önce başlayan basış').toBe('birinci');
    d = onayIlerle(d, { tur: 'soz', soz: soz(3, T0 + 2500, 'evet'), bitti: false }, T0 + 2900);
    expect(d.asama, 'söz bitmedi').toBe('birinci');
    d = onayIlerle(d, { tur: 'soz', soz: soz(3, T0 + 2500, 'evet'), bitti: true }, T0 + 3600);
    expect(d).toMatchObject({ asama: 'ikinci', sonuc: null });
    // İkinci "evet" (yeni basış da olsa) para işini başlatmaz
    for (const [id, t] of [[3, 2500], [4, 6000], [5, 9000]] as const) {
      d = onayIlerle(d, { tur: 'soz', soz: soz(id, T0 + t, 'evet'), bitti: true }, T0 + t + 1200);
      expect(d.sonuc).toBeNull();
      expect(d.asama).toBe('ikinci');
    }
    d = onayIlerle(d, dokun('ikinci'), T0 + 12_000);
    expect(d.sonuc).toBe('onay');
  });

  it('aynı basışta iki evet onay değildir; birinci onaydan sonra söz uzarsa onay geri alınır', () => {
    let d = onayIlerle(onayBaslat({ yineleme: false, simdi: T0 }), { tur: 'okundu' }, T0 + 1000);
    d = onayIlerle(d, { tur: 'soz', soz: soz(2, T0 + 1500, 'evet evet'), bitti: true }, T0 + 2600);
    expect(d.asama).toBe('birinci');
    d = onayIlerle(d, { tur: 'soz', soz: soz(3, T0 + 3000, 'evet'), bitti: true }, T0 + 4000);
    expect(d.asama).toBe('ikinci');
    // "evet … ama nakit": dökümün sonu onaydan sonra geldi
    d = onayIlerle(d, { tur: 'soz', soz: soz(3, T0 + 3000, 'evet ama nakit'), bitti: false }, T0 + 4300);
    expect(d).toMatchObject({ asama: 'birinci', sonuc: null });
    // İkinci aşamada başka bir şey söylendi: yeniden birinci aşama
    d = onayIlerle(d, dokun('birinci'), T0 + 5000);
    d = onayIlerle(d, { tur: 'soz', soz: soz(6, T0 + 5500, 'bir de çay ekle'), bitti: true }, T0 + 6500);
    expect(d.asama).toBe('birinci');
  });

  it('ret her aşamada, bitmeden ve yazıyla da geçerli; yazılan "evet" onay değildir', () => {
    const yazi = (metin: string) => ({ tur: 'soz' as const, soz: { id: 9, kaynak: 'yazi' as const, basladi: T0 + 3000, birakildi: T0 + 3000, metin, sonDokum: T0 + 3000 }, bitti: true });
    const acik = onayIlerle(onayBaslat({ yineleme: false, simdi: T0 }), { tur: 'okundu' }, T0 + 1000);
    expect(onayIlerle(acik, yazi('evet'), T0 + 3000).asama).toBe('birinci');
    expect(onayIlerle(acik, yazi('vazgeç'), T0 + 3000).sonuc).toBe('vazgecildi');
    expect(onayIlerle(acik, { tur: 'soz', soz: soz(2, T0 + 1500, 'hayır yanlış masa'), bitti: false }, T0 + 2000).sonuc).toBe('vazgecildi');
    const ikinci = onayIlerle(acik, dokun('birinci'), T0 + 2000);
    expect(onayIlerle(ikinci, { tur: 'soz', soz: soz(3, T0 + 2500, 'dur'), bitti: false }, T0 + 2800).sonuc).toBe('vazgecildi');
    expect(onayIlerle(ikinci, { tur: 'vazgec' }, T0 + 2100).sonuc).toBe('vazgecildi');
  });

  it('ajan soruyu hiç okumazsa bir süre sonra okunmuş sayılır; okumaya başladıysa bitmesi beklenir', () => {
    const d0 = onayBaslat({ yineleme: false, simdi: T0 });
    const evet = (t: number) => ({ tur: 'soz' as const, soz: soz(2, T0 + t, 'evet'), bitti: true });
    const sessiz = onayIlerle(d0, { tur: 'tik' }, T0 + OKUMA_YEDEK_MS);
    expect(onayIlerle(sessiz, evet(OKUMA_YEDEK_MS - 500), T0 + OKUMA_YEDEK_MS + 800).asama).toBe('birinci');
    expect(onayIlerle(sessiz, evet(OKUMA_YEDEK_MS + 500), T0 + OKUMA_YEDEK_MS + 1800).asama).toBe('ikinci');
    const okuyor = onayIlerle(onayIlerle(d0, { tur: 'okuma' }, T0 + 1000), { tur: 'tik' }, T0 + OKUMA_YEDEK_MS + 1000);
    expect(onayIlerle(okuyor, evet(OKUMA_YEDEK_MS + 1500), T0 + OKUMA_YEDEK_MS + 2500).asama).toBe('birinci');
  });

  it('birinci onay 2 dakikada düşer (yeniden birinci aşama); hiç yanıtlanmayan soru kapanır, iş yapılmaz', () => {
    let d = onayIlerle(onayBaslat({ yineleme: false, simdi: T0 }), dokun('birinci'), T0 + 1000);
    d = onayIlerle(d, dokun('ikinci'), T0 + 1000 + BIRINCI_GECERLI_MS + 1);
    expect(d).toMatchObject({ asama: 'birinci', sonuc: null });
    // Düşmeden önce başlamış basış yeni birinci onayı vermez
    expect(onayIlerle(d, { tur: 'soz', soz: soz(8, T0 + 2000, 'evet'), bitti: true }, T0 + 1000 + BIRINCI_GECERLI_MS + 2).asama).toBe('birinci');
    expect(onayIlerle(d, { tur: 'tik' }, T0 + SORU_EN_COK_MS + 1).sonuc).toBe('sure');
  });

  it('yineleme uyarısı önce ve yalnız dokunarak geçilir: "evet" geçirmez', () => {
    let d: OnayDurumu = onayIlerle(onayBaslat({ yineleme: true, simdi: T0 }), { tur: 'okundu' }, T0 + 800);
    expect(d.asama).toBe('uyari');
    d = onayIlerle(d, { tur: 'soz', soz: soz(2, T0 + 1000, 'evet'), bitti: true }, T0 + 2000);
    expect(d.asama).toBe('uyari');
    d = onayIlerle(d, dokun('uyari'), T0 + 2500);
    expect(d.asama).toBe('birinci');
    // Uyarıdan önceki söz birinci onay olmaz
    expect(onayIlerle(d, { tur: 'soz', soz: soz(2, T0 + 1000, 'evet'), bitti: true }, T0 + 2600).asama).toBe('birinci');
  });

  it('sonuçlanan soru bir daha değişmez', () => {
    const d = onayIlerle(onayBaslat({ yineleme: false, simdi: T0 }), { tur: 'vazgec' }, T0 + 10);
    expect(onayIlerle(d, dokun('birinci'), T0 + 5000)).toBe(d);
    expect(onayIlerle(d, { tur: 'tik' }, T0 + SORU_EN_COK_MS * 2)).toBe(d);
  });
});

describe('ekleme geri sayımı', () => {
  it('dokunulmazsa süre sonunda yapılır; "Dur", ret sözü ve oturum sonu durdurur; konuşurken sayım durur', () => {
    const s0 = geriSayimBaslat(T0);
    expect(geriSayimIlerle(s0, { tur: 'tik' }, T0 + GERI_SAYIM_MS - 1)).toMatchObject({ sonuc: null });
    expect(geriSayimIlerle(s0, { tur: 'tik' }, T0 + GERI_SAYIM_MS)).toMatchObject({ sonuc: 'yap' });
    expect(geriSayimIlerle(s0, { tur: 'dur' }, T0 + 100).sonuc).toBe('dur');
    // Düğmeye basıldı: kişi "dur" diyebilir, sayım bekler; söz bitince kaldığı yerden sürer
    let s = geriSayimIlerle(s0, { tur: 'basti' }, T0 + 1000);
    s = geriSayimIlerle(s, { tur: 'tik' }, T0 + 20_000);
    expect(s.sonuc).toBeNull();
    expect(geriSayimIlerle(s, { tur: 'soz', metin: 'dur', bitti: false }, T0 + 20_500).sonuc).toBe('dur');
    const surer = geriSayimIlerle(s, { tur: 'soz', metin: 'bir de çay', bitti: true }, T0 + 21_000);
    expect(geriSayimIlerle(surer, { tur: 'tik' }, T0 + 21_000 + GERI_SAYIM_MS - 1001).sonuc).toBeNull();
    expect(geriSayimIlerle(surer, { tur: 'tik' }, T0 + 21_000 + GERI_SAYIM_MS - 1000).sonuc).toBe('yap');
  });
});

describe('söz başına tek para işi ve yineleme', () => {
  it('bir söz en çok bir para işi: ikincisi reddedilir; yeni söz yeni hak; söz yoksa hak yok', async () => {
    const d = sozDefteri();
    const k = asistanKorumasi(d);
    expect(k.paraHakki(), 'kişi hiçbir şey istemedi').toBe(false);
    d.yazdi('masa 3 ve 5i kartla kapat');
    expect(k.paraHakki()).toBe(true);
    expect(k.paraHakki()).toBe(false);
    d.basti();
    await gec(300);
    d.dokum('masa beşi kartla kapat');
    d.birakti();
    await gec(SOZ_BITIS_MS);
    expect(k.paraHakki()).toBe(true);
    expect(k.paraHakki()).toBe(false);
  });

  it('60 saniye içinde aynı adisyon ya da aynı tutar yinelemedir; sonra değildir', async () => {
    const k = asistanKorumasi(sozDefteri());
    expect(k.odemeTekrari({ adisyonId: 'a', tutar: 9000 })).toBeNull();
    k.odemeOldu({ adisyonId: 'a', tutar: 9000 });
    await gec(12_000);
    expect(k.odemeTekrari({ adisyonId: 'b', tutar: 9000 })).toEqual({ ayni: 'tutar', sn: 12 });
    expect(k.odemeTekrari({ adisyonId: 'a', tutar: 500 })).toEqual({ ayni: 'adisyon', sn: 12 });
    expect(k.odemeTekrari({ adisyonId: 'b', tutar: 9500 })).toBeNull();
    await gec(YINELEME_MS);
    expect(k.odemeTekrari({ adisyonId: 'b', tutar: 9000 })).toBeNull();
  });

  it('aynı hedefe aynı ekleme 60 saniye içinde yinelemedir', async () => {
    const k = asistanKorumasi(sozDefteri());
    k.eklendi('masa-5', 'latte×1');
    expect(k.eklemeTekrari('masa-5', 'latte×1')).toBe(true);
    expect(k.eklemeTekrari('masa-6', 'latte×1')).toBe(false);
    expect(k.eklemeTekrari('masa-5', 'latte×2')).toBe(false);
    await gec(YINELEME_MS + 1);
    expect(k.eklemeTekrari('masa-5', 'latte×1')).toBe(false);
  });

  it('sonucu bilinmeyen ekleme: aynı adisyona aynı içerik aynı kimlikle yinelenir; sonuç öğrenilince ya da adisyon değişince değil', async () => {
    const k = asistanKorumasi(sozDefteri());
    expect(k.belirsizEkleme('masa', 'x', 'a1')).toBeNull();
    k.eklemeBelirsiz('masa', 'x', { adisyonId: 'a1', kimlik: 'kimlik-1' });
    expect(k.belirsizEkleme('masa', 'x', 'a1')).toEqual({ kimlik: 'kimlik-1' });
    expect(k.belirsizEkleme('masa', 'y', 'a1'), 'başka içerik').toBeNull();
    // Masada artık başka adisyon var: eski kimlik orada yazılmamış eklemeyi yazılmış gösterirdi; dokunuşla sorulur
    expect(k.belirsizEkleme('masa', 'x', 'a2')).toBeNull();
    expect(k.eklemeTekrari('masa', 'x')).toBe(true);
    k.eklendi('masa', 'x');
    expect(k.belirsizEkleme('masa', 'x', 'a1')).toBeNull();
    expect(k.eklemeTekrari('masa', 'x')).toBe(true);
    // Dakikalar sonra aynısı istenirse yineleme değil yeni istek olabilir: eski kimlik gitmez, kişiye sorulur
    k.eklemeBelirsiz('masa', 'x', { adisyonId: 'a1', kimlik: 'kimlik-2' });
    await gec(YINELEME_MS);
    expect(k.belirsizEkleme('masa', 'x', 'a1')).toEqual({ kimlik: 'kimlik-2' });
    await gec(1);
    expect(k.belirsizEkleme('masa', 'x', 'a1')).toEqual({ kimlik: null });
  });

  it('ad kişinin son sözünde geçiyor mu: ek alır ("latteyi"), sözcüklerin hepsi aranır, model uydurduysa geçmez', () => {
    const d = sozDefteri();
    const k = asistanKorumasi(d);
    expect(k.sozdeGecer(['Latte'])).toBe(false);
    d.yazdi('latteyi tükendi yap');
    expect(k.sozdeGecer(['Latte'])).toBe(true);
    expect(k.sozdeGecer(['Zeytin Latte'])).toBe(false);
    expect(k.sozdeGecer(['Türk Kahvesi', 'Latte'])).toBe(true);
    expect(k.sozdeGecer(['Cheesecake'])).toBe(false);
  });
});
