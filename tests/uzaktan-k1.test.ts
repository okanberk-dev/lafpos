import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { komutOzeti, type KontrolGecmisi } from '../shared/kontrol';
import {
  birlikteEtiketi,
  bulunmaEki,
  degisimOrani,
  enBuyukDegisim,
  fiyatOzeti,
  fiyatSatiri,
  GECIS_GECIKME_ESKI_MS,
  GECIS_GECIKME_MS,
  GECIS_IZLEME_MS,
  gecisDurumu,
  KASA_KAPALI_METNI,
  oranMetni,
  panelKalemiOku,
  saatMetni,
} from '../shared/panel-fiyat';
import {
  fiyatKapaliIpucu,
  gecisMetni,
  hizliKomutVar,
  izlemeSuruyor,
  type KasaUrunu,
  komutSuresi,
  panelIzleriniIlerlet,
  siraMetni,
  yerelFiyatDuzenlemesi,
  yerelGecisDurumu,
} from '../src/pages/kontrol/yardimci';
import { komutSinyali } from '../api/_kontrol';
import { SINYAL_BOSTA_MS, SINYAL_IZLENIYOR_MS } from '../shared/kontrol';

/**
 * K1 (Uzaktan › Menü'de fiyat): değişimin büyüklüğü, özet satırı, kasaya geçişin satır durumu, kasada açılmış ürünün
 * fiyat komutu, hızlı komut sorusunun yanıtı ve süre metinleri. Saf işlevler; bulut uçları tests/uzaktan-panel-fiyat ve
 * tests/komut-sinyali'nde
 */
const T = Date.parse('2026-12-06T09:30:15Z'); // 12:30:15 İstanbul

describe('değişimin büyüklüğü (degisimOrani)', () => {
  it('±25 % uyarı, ±50 % ya da iki katından fazlası tehlike; altı olağan; aynı fiyat yok', () => {
    expect(degisimOrani(12000, 13500)).toEqual({ oran: 0.125, seviye: 'olagan' });
    expect(degisimOrani(10000, 12500).seviye).toBe('uyari');
    expect(degisimOrani(10000, 7500).seviye).toBe('uyari');
    expect(degisimOrani(10000, 12499).seviye).toBe('olagan');
    expect(degisimOrani(10000, 15000).seviye).toBe('tehlike');
    expect(degisimOrani(10000, 5000).seviye).toBe('tehlike');
    expect(degisimOrani(10000, 1000).seviye).toBe('tehlike');
    // Virgül kayması: 75 ₺ yerine 750 ₺
    expect(degisimOrani(7500, 75000)).toMatchObject({ seviye: 'tehlike' });
    expect(degisimOrani(10000, 10000)).toEqual({ oran: 0, seviye: 'yok' });
    // Önceki fiyat yoksa (L boyu yeni açılıyor) oran yok, olağan
    expect(degisimOrani(null, 5000)).toEqual({ oran: null, seviye: 'olagan' });
    expect(degisimOrani(0, 5000)).toEqual({ oran: null, seviye: 'olagan' });
  });
  it('iki boyda en büyüğü; yüzde metni Türkçe (virgül, eksi işareti)', () => {
    expect(enBuyukDegisim([degisimOrani(10000, 11000), degisimOrani(12000, 20000)]).seviye).toBe('tehlike');
    expect(enBuyukDegisim([]).seviye).toBe('yok');
    expect(oranMetni(0.125)).toBe('+12,5 %');
    expect(oranMetni(-0.4)).toBe('−40 %');
    expect(oranMetni(0)).toBe('0 %');
  });
});

describe('özet satırı ve şube adı', () => {
  it('"Marina · Latte: 120 ₺ → 135 ₺ (+12,5 %) · Hemen"; iki boyda yalnız değişen boy', () => {
    expect(fiyatOzeti({ sube: 'Marina', ad: 'Latte', onceki: { priceMinor: 12000, priceMinorL: null }, yeni: { m: 13500, l: null }, tek: true, gecerlilik: 'Hemen' })).toBe('Marina · Latte: 120 ₺ → 135 ₺ (+12,5 %) · Hemen');
    expect(fiyatOzeti({ sube: 'Tuzla', ad: 'Tea', onceki: { priceMinor: 5000, priceMinorL: 7500 }, yeni: { m: 5000, l: 8000 }, tek: false, gecerlilik: 'Yarın 05:00' })).toBe('Tuzla · Tea: L 75 ₺ → 80 ₺ (+6,7 %) · Yarın 05:00');
    expect(fiyatOzeti({ sube: 'Marina', ad: 'Tea', onceki: { priceMinor: 5000, priceMinorL: 7500 }, yeni: { m: 5000, l: 7500 }, tek: false, gecerlilik: 'Hemen' })).toBe('Marina · Tea: değişiklik yok · Hemen');
  });
  it('bulunma eki ünlü uyumu ve sert ünsüzle', () => {
    expect(bulunmaEki('Marina')).toBe('Marina’da');
    expect(bulunmaEki('Tuzla')).toBe('Tuzla’da');
    expect(bulunmaEki('Köşk')).toBe('Köşk’te');
    expect(bulunmaEki('Kadıköy')).toBe('Kadıköy’de');
  });
  it('öteki şubelerde de değiştirme seçeneği: tek şube, birden çok şube, panel şube listesi göndermediyse', () => {
    expect(birlikteEtiketi(['Marina'])).toBe('Marina’da da değişsin');
    expect(birlikteEtiketi(['Marina', 'Köşk'])).toBe('Marina, Köşk şubelerinde de değişsin');
    // Eskiden "Öteki şubeler şubelerinde de değişsin" yazıyordu
    expect(birlikteEtiketi([])).toBe('Öteki şubelerde de değişsin');
  });
  it('saat İstanbul saatiyle', () => {
    expect(saatMetni(T)).toBe('12:30:15');
  });
});

describe('kasaya geçişin satır durumu (gecisDurumu)', () => {
  const panel = (o: Partial<Parameters<typeof gecisDurumu>[0]>) => gecisDurumu({ yol: 'panel', kaydedildi: T, gecti: null, kasaAcik: true, now: T + 10_000, ...o });
  it('panel yolu: geçiyor → geçti hh:mm:ss; 2 dk sonra Menüyü yenile; kasa kapalıysa açılınca', () => {
    expect(panel({})).toEqual({ tur: 'geciyor', metin: 'Kasaya geçiyor (genelde 1 dk içinde)' });
    expect(panel({ gecti: T + 40_000 })).toEqual({ tur: 'gecti', metin: 'Kasaya geçti 12:30:55' });
    expect(panel({ now: T + GECIS_GECIKME_MS + 1 })).toEqual({ tur: 'almadi', metin: 'Kasa henüz almadı: kasada Menüyü yenile’ye basın' });
    expect(panel({ kasaAcik: false, now: T + GECIS_GECIKME_MS + 1 })).toEqual({ tur: 'kapali', metin: KASA_KAPALI_METNI });
    expect(KASA_KAPALI_METNI).toBe('Kasa kapalı: açılınca uygulanır');
  });
  it('komut yolu: süre kasanın sürümüne göre; eski kasada eşik 6 dk; ret nedeniyle', () => {
    const komut = (o: Partial<Parameters<typeof gecisDurumu>[0]>) => gecisDurumu({ yol: 'komut', kaydedildi: T, gecti: null, kasaAcik: true, now: T + 10_000, ...o });
    expect(komut({ hizli: true }).metin).toBe('Kasaya geçiyor (genelde 1 dk içinde)');
    expect(komut({ hizli: false }).metin).toBe('Kasaya geçiyor (1–5 dk içinde)');
    expect(komut({ hizli: true, now: T + GECIS_GECIKME_MS + 1 }).tur).toBe('almadi');
    expect(komut({ hizli: false, now: T + GECIS_GECIKME_MS + 1 }).tur).toBe('geciyor');
    expect(komut({ hizli: false, now: T + GECIS_GECIKME_ESKI_MS + 1 }).metin).toBe('Kasa henüz almadı: kasanın internetine bakın, bağlanınca uygulanır');
    expect(komut({ ret: 'Fiyat geçersiz' })).toEqual({ tur: 'reddedildi', metin: 'Kasa reddetti: Fiyat geçersiz' });
  });
  it('panelin satır cümlesi süreyi söyler', () => {
    const k = panelKalemiOku({ id: '1', siteMenuId: null, ad: 'Tea', kaynak: 'panel', tekBoy: true, fiyat: { priceMinor: 5000, priceMinorL: 0 }, kendi: true, bekleyen: [], surum: '0123456789ab', can: true, zamanli: true })!;
    expect(fiyatSatiri({ fiyat: 4000, fiyatL: null }, k, true, T).durum).toBe('Kasaya geçiyor (genelde 1 dk içinde)');
  });
});

describe('panel yolunda izleme (satırın "geçti"si)', () => {
  const iz = { kaydedildi: T, hedef: { m: 13500, l: null }, gecti: null };
  it('kasadaki fiyat yazılana gelince geçti (kasanın anıyla; anı tutarsızsa ekranın anı); gelmeyen sürer', () => {
    const urunler = [{ id: 'u1', fiyat: 12000, fiyatL: null }];
    const ayni = { u1: iz };
    expect(panelIzleriniIlerlet(ayni, urunler, T + 5_000, T + 6_000)).toBe(ayni);
    const gecti = panelIzleriniIlerlet(ayni, [{ id: 'u1', fiyat: 13500, fiyatL: null }], T + 30_000, T + 31_000);
    expect(gecti.u1!.gecti).toBe(T + 30_000);
    // Kasanın anı yazımdan önce (eski özet) ya da ileride: ekranın anı
    expect(panelIzleriniIlerlet(ayni, [{ id: 'u1', fiyat: 13500, fiyatL: null }], T - 1, T + 31_000).u1!.gecti).toBe(T + 31_000);
    // İki boyda L de tutmalı
    const iki = { u1: { ...iz, hedef: { m: 13500, l: 16000 } } };
    expect(panelIzleriniIlerlet(iki, [{ id: 'u1', fiyat: 13500, fiyatL: 15000 }], T + 30_000, T + 31_000).u1!.gecti).toBeNull();
  });
  it('izleme en çok 3 dk, geçen satır izlenmez', () => {
    expect(izlemeSuruyor({ u1: iz }, T + 10_000)).toBe(true);
    expect(izlemeSuruyor({ u1: iz }, T + GECIS_IZLEME_MS + 1)).toBe(false);
    expect(izlemeSuruyor({ u1: { ...iz, gecti: T + 1 } }, T + 10_000)).toBe(false);
    expect(izlemeSuruyor({}, T)).toBe(false);
  });
});

describe('kasada açılmış ürünün fiyatı (urun.duzenle)', () => {
  const u: KasaUrunu = { id: 'k1', ad: 'Karaoke saati', kategoriId: 'c1', kategori: 'Hizmet', fiyat: 40000, fiyatL: null, kdv: 20, satista: true, hizmet: true, posName: null };
  const iki: KasaUrunu = { ...u, id: 'k2', ad: 'Ev limonatası', fiyat: 7500, fiyatL: 10000, hizmet: false };
  it('yalnız kimlik ve değişen fiyat gider (kuruş); ad, kategori, KDV gitmez', () => {
    expect(yerelFiyatDuzenlemesi(u, { fiyat: '450', fiyatL: '' })).toEqual({ hata: null, veri: { id: 'k1', fiyat: 45000 } });
    expect(yerelFiyatDuzenlemesi(iki, { fiyat: '75', fiyatL: '110,50' })).toEqual({ hata: null, veri: { id: 'k2', fiyatL: 11050 } });
    expect(yerelFiyatDuzenlemesi(iki, { fiyat: '80', fiyatL: '110' }).veri).toEqual({ id: 'k2', fiyat: 8000, fiyatL: 11000 });
    // Değişmeyen fiyat: komut yok
    expect(yerelFiyatDuzenlemesi(u, { fiyat: '400', fiyatL: '' })).toEqual({ hata: null, veri: null });
  });
  it('Menüyü düzenle’nin denetimi: boş, bozuk, 1 ₺ altı ve iki boyda boş L kabul edilmez', () => {
    expect(yerelFiyatDuzenlemesi(u, { fiyat: '', fiyatL: '' }).hata?.alan).toBe('fiyat');
    expect(yerelFiyatDuzenlemesi(u, { fiyat: 'abc', fiyatL: '' }).hata?.alan).toBe('fiyat');
    expect(yerelFiyatDuzenlemesi(u, { fiyat: '0,50', fiyatL: '' }).hata).toEqual({ alan: 'fiyat', metin: expect.stringMatching(/1 ₺/) });
    expect(yerelFiyatDuzenlemesi(iki, { fiyat: '75', fiyatL: '' }).hata).toEqual({ alan: 'fiyatL', metin: 'L fiyatını yazın (ör. 100)' });
    expect(yerelFiyatDuzenlemesi(iki, { fiyat: '75', fiyatL: '0,9' }).hata?.alan).toBe('fiyatL');
  });
  it('satır durumu bekleyen komuttan ve sonucundan: geçiyor, geçti hh:mm:ss, reddetti; 10 dk sonra yazılmaz', () => {
    const ozet = komutOzeti('urun.duzenle', { id: 'k1', fiyat: 45000 }, { urun: { k1: 'Karaoke saati' } });
    const bekleyen = [{ tur: 'urun.duzenle' as const, ozet, at: T }];
    const o = { cevrimici: true, now: T + 5_000, hizli: true };
    expect(yerelGecisDurumu(u, bekleyen, [], o)).toEqual({ tur: 'geciyor', metin: 'Kasaya geçiyor (genelde 1 dk içinde)' });
    // Yalnız çevrimdışı kasada "açılınca uygulanır"
    expect(yerelGecisDurumu(u, bekleyen, [], { ...o, cevrimici: false })?.tur).toBe('kapali');
    const gecmis: Pick<KontrolGecmisi, 'tur' | 'ozet' | 'durum' | 'bitti' | 'mesaj'>[] = [{ tur: 'urun.duzenle', ozet, durum: 'uygulandi', bitti: T + 20_000, mesaj: null }];
    expect(yerelGecisDurumu(u, [], gecmis, { ...o, now: T + 30_000 })).toEqual({ tur: 'gecti', metin: 'Kasaya geçti 12:30:35' });
    expect(yerelGecisDurumu(u, [], [{ ...gecmis[0]!, durum: 'reddedildi', mesaj: 'Ürün bulunamadı' }], { ...o, now: T + 30_000 })).toEqual({ tur: 'reddedildi', metin: 'Kasa reddetti: Ürün bulunamadı' });
    expect(yerelGecisDurumu(u, [], gecmis, { ...o, now: T + 11 * 60_000 })).toBeNull();
    // Başka ürünün komutu bu satırı etkilemez; Tükendi komutu da
    expect(yerelGecisDurumu(iki, bekleyen, gecmis, o)).toBeNull();
    expect(yerelGecisDurumu(u, [{ tur: 'urun.satis' as const, ozet: 'Tükendi: Karaoke saati', at: T }], [], o)).toBeNull();
  });
});

describe('süre metinleri ve kasanın yeteneği', () => {
  it('hızlı soruyu bilen kasada "genelde 1 dk", eskisinde bugünkü metin', () => {
    expect(hizliKomutVar({ hizliKomut: true })).toBe(true);
    expect(hizliKomutVar({})).toBe(false);
    expect(hizliKomutVar(null)).toBe(false);
    expect(komutSuresi(true)).toBe('genelde 1 dk içinde');
    expect(komutSuresi(false)).toBe('1–5 dk içinde');
    expect(siraMetni('urun.duzenle', true, true).metin).toBe('Sıraya alındı; kasa genelde 1 dk içinde uygular');
    expect(siraMetni('urun.duzenle', true).metin).toBe('Sıraya alındı; kasa en geç 5 dakikada uygular');
    expect(gecisMetni(true, true)).toBe('Kasa çevrimiçi: değişiklik kasaya genelde 1 dk içinde geçer');
    expect(gecisMetni(true)).toBe('Kasa çevrimiçi: değişiklik en geç 5 dakikada kasaya geçer');
    // Çevrimdışıyken hızlı soru bir şey değiştirmez
    expect(gecisMetni(false, true)).toBe(gecisMetni(false));
    expect(siraMetni('urun.duzenle', false, true)).toEqual(siraMetni('urun.duzenle', false));
  });
  it('panel yolu kapalıyken nedenin yanına ipucu; geçici sorunda Yeniden dene', () => {
    expect(fiyatKapaliIpucu('panel_ulasilamadi')).toMatchObject({ yeniden: true });
    expect(fiyatKapaliIpucu('sube_uyusmuyor')).toEqual({ metin: 'Sayfayı yenileyin', yeniden: false });
    expect(fiyatKapaliIpucu('not_configured')?.yeniden).toBe(false);
    expect(fiyatKapaliIpucu('remote_readonly')).toBeNull();
    for (const kod of ['panel_ulasilamadi', 'sube_yok', 'not_configured', 'panel_eski']) expect(fiyatKapaliIpucu(kod)!.metin).not.toMatch(/lafmaliyet|ladmin|ModPOS/i);
  });
});

describe('hızlı sorunun yanıtı (komutSinyali)', () => {
  it('işaret son teslimden yeniyse var; teslim yoksa eski "1" işareti de var; izleniyorsa 20 sn', () => {
    expect(komutSinyali([null, null, null], T)).toEqual({ komut: false, sonra: SINYAL_BOSTA_MS });
    expect(komutSinyali([String(T), null, null], T)).toEqual({ komut: true, sonra: SINYAL_IZLENIYOR_MS });
    expect(komutSinyali([String(T), String(T + 2_000), null], T)).toEqual({ komut: false, sonra: SINYAL_BOSTA_MS });
    expect(komutSinyali(['1', null, null], T).komut).toBe(true);
    expect(komutSinyali(['1', String(T), null], T).komut).toBe(false);
    expect(komutSinyali([null, null, '1'], T)).toEqual({ komut: false, sonra: SINYAL_IZLENIYOR_MS });
    expect(komutSinyali(['bozuk', null, null], T).komut).toBe(false);
  });
});

describe('ekranın akışı (kaynak)', () => {
  const read = (p: string) => readFileSync(join(__dirname, '..', p), 'utf8');
  it('kasada açılmış ürünün satırı günün açıklığına değil kasanın çevrimiçi olmasına bakar (komut gece de uygulanır)', () => {
    const menu = read('src/pages/kontrol/MenuSekmesi.tsx');
    expect(menu).toContain('yerelGecisDurumu(u, panel.bekleyen, panel.gecmis, { cevrimici, now, hizli, dil })');
    expect(menu).not.toMatch(/yerelGecisDurumu\([^)]*kasaAcik/);
  });
  it('Tuzla: büyük değişim onayı verilen yazım, öteki şubeler seçimiyle yeniden gönderilince ikinci kez sorulmaz', () => {
    const p = read('src/pages/kontrol/FiyatPenceresi.tsx');
    expect(p).toContain('if (!onaylandi && onayli.current !== onayAnahtari && d.seviye === \'tehlike\' && d.oran != null) {');
    expect(p).toContain('onayli.current = onayAnahtari;');
    // Anahtar fiyatlardan, geçerlilikten ve paneldeki önceki fiyattan: biri değişince yeniden sorulur
    expect(p).toContain('const onayAnahtari = JSON.stringify([pm, pl, effectiveFrom, k.fiyat.priceMinor, k.fiyat.priceMinorL]);');
    expect(p).toContain('{birlikteEtiketi(secim.subeler, dil)}');
  });
  it('Geçmiş’ten açılan pencere panelin okumasını bekler, şubeyi ve satırın kapısını denetler; hızlı tik yalnız izleme süresinde', () => {
    const menu = read('src/pages/kontrol/MenuSekmesi.tsx');
    expect(menu).toContain('if (!dolguBekle || (REMOTE && !menu && !fiyatlar.isError)) return;');
    expect(menu).toContain('const kapali = urunFiyati(u).neden;');
    expect(menu).toContain('const izAcik = izlemeSuruyor(izler, Date.now());');
  });
  it('Geçmiş: "Önceki fiyata dön" yalnız Hemen yazılan fiyatta (zamanlı yazımda bekleyen fiyat iptal edilmezdi)', () => {
    const g = read('src/pages/kontrol/GecmisSekmesi.tsx');
    expect(g).toContain('const iz = izi?.hemen ? izi : null;');
  });
});
