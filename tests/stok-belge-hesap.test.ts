import { describe, expect, it } from 'vitest';
import {
  bakiye,
  type BelgeHareketi,
  beklenen,
  donemsizOlcum,
  donemsizSon,
  etkinAn,
  HAREKET_PENCERESI_MS,
  hareketGordu,
  islemeSirasi,
  kasaAnina,
  panelAnina,
  type SaatDonemi,
  saatFarki,
  saatOlcumu,
  sayimGrubu,
  sayimSatiri,
  sifirlamaHareketi,
} from '../server/services/stok-belge-hesap';

/**
 * Panelden stok belgesinin saf hesabı (KP-16b; server/services/stok-belge-hesap.ts, sözleşme docs/03-ENTEGRASYON.md §4l
 * "Saat ve sıra"): beklenen(t), sayım farkı ilk okutma anındaki (t*) bakiyeye göre, t* sonrası hareketler farka girmez
 * ama bakiyede korunur; bekleyen mal kabul önce uygulanır; sıfırlama bitiş anındaki beklenene göre; etkin an sırası.
 */

const DK = 60_000;
/** Etkin anı dakika olarak verilen hareketler */
const h = (...x: [number, number][]): BelgeHareketi[] => x.map(([qty, dk]) => ({ qty, an: dk * DK }));
/** Sayımı uygular: hareket fark, etkin anı t* (sözleşmenin uygulaması) */
const uygula = (hs: BelgeHareketi[], sayilan: number, tY: number) => [...hs, { qty: sayimSatiri(hs, sayilan, tY).fark, an: tY }];

describe('beklenen(t) ve sayım farkı', () => {
  it('etkin anı t ya da öncesi olan hareketlerin toplamı; t* sonrası satış, iade, mal kabul ve çıkış farka girmez', () => {
    // 10: mal kabul +20, 20: satış −3, 30: t* (12 sayıldı), 35: satış −2, 40: iade +1, 45: mal kabul +10, 50: çıkış −1
    const hs = h([20, 10], [-3, 20], [-2, 35], [1, 40], [10, 45], [-1, 50]);
    expect(beklenen(hs, 30 * DK)).toBe(17);
    expect(beklenen(hs, 20 * DK)).toBe(17);
    expect(beklenen(hs, 19 * DK)).toBe(20);
    expect(sayimSatiri(hs, 12, 30 * DK)).toEqual({ beklenen: 17, fark: -5 });
    // Uygulama: yeni bakiye = sayılan + t* sonrası hareketlerin toplamı (−2 + 1 + 10 − 1 = 8)
    expect(bakiye(uygula(hs, 12, 30 * DK))).toBe(12 + 8);
    expect(bakiye(hs)).toBe(25);
  });

  it('sayım açıkken yapılan satış kaybolmaz ve iki kez düşmez', () => {
    // t*=10: 5 sayıldı (bakiye 5, fark 0); 12'de 2 satıldı; sonuç 15'te hesaplandı, onay 20'de
    const hs = h([5, 0], [-2, 12]);
    const s = sayimSatiri(hs, 5, 10 * DK);
    expect(s).toEqual({ beklenen: 5, fark: 0 });
    // Onaydan önce bir satış daha: yeniden hesap aynı farkı verir (t*'dan sonra), uygulama ikisini de korur
    const sonra = [...hs, { qty: -1, an: 18 * DK }];
    expect(sayimSatiri(sonra, 5, 10 * DK).fark).toBe(0);
    expect(bakiye(uygula(sonra, 5, 10 * DK))).toBe(2);
  });

  it('sayım açıkken tamamlanıp ilk okutmadan SONRA uygulanan mal kabul farka girmez, bakiyede bir kez', () => {
    // t*=10: 4 sayıldı. Mal kabul +6 panelde 15'te tamamlandı (etkin an 15), kasaya 25'te geldi ve sonuçtan ÖNCE uygulandı
    const once = h([4, 0]);
    const malKabulle = [...once, { qty: 6, an: 15 * DK }];
    expect(sayimSatiri(malKabulle, 4, 10 * DK)).toEqual({ beklenen: 4, fark: 0 });
    expect(bakiye(uygula(malKabulle, 4, 10 * DK))).toBe(10);
    // Mal kabul okutmadan ÖNCE tamamlanmışsa (etkin an 5) sayılanın içindedir: fark 0, bakiye sayılan
    const onceTamam = [...once, { qty: 6, an: 5 * DK }];
    expect(sayimSatiri(onceTamam, 10, 10 * DK)).toEqual({ beklenen: 10, fark: 0 });
    expect(bakiye(uygula(onceTamam, 10, 10 * DK))).toBe(10);
  });

  it('etkin an sırası: panelden geç gelen hareket yazıldığı ana değil etkin anına göre', () => {
    // Mal kabul 40'ta yazıldı ama etkin anı 5: t*=10'daki beklenen onu içerir
    expect(etkinAn({ at: 40 * DK, effectiveAt: 5 * DK })).toBe(5 * DK);
    expect(etkinAn({ at: 40 * DK, effectiveAt: null })).toBe(40 * DK);
    const hs = [{ qty: 3, an: etkinAn({ at: 0, effectiveAt: null }) }, { qty: 7, an: etkinAn({ at: 40 * DK, effectiveAt: 5 * DK }) }];
    expect(beklenen(hs, 10 * DK)).toBe(10);
  });
});

describe('sayılmayanları sıfırla', () => {
  it('bitiş anındaki beklenenin tersi; bitişten sonra gelen mal kabul ve satış korunur', () => {
    // Bitti=30: beklenen 8. 35'te mal kabul +12, 40'ta satış −1
    const hs = h([10, 0], [-2, 20], [12, 35], [-1, 40]);
    expect(sifirlamaHareketi(hs, 30 * DK)).toBe(-8);
    const sonra = [...hs, { qty: sifirlamaHareketi(hs, 30 * DK), an: 30 * DK }];
    expect(bakiye(sonra)).toBe(11);
    expect(beklenen(sonra, 30 * DK)).toBe(0);
  });

  it('beklenen eksiyse artı hareket; sıfırsa hareket yok', () => {
    expect(sifirlamaHareketi(h([-3, 10]), 30 * DK)).toBe(3);
    expect(sifirlamaHareketi(h([2, 10], [-2, 20]), 30 * DK)).toBe(0);
    expect(Object.is(sifirlamaHareketi([], 30 * DK), 0)).toBe(true);
  });
});

describe('hareket gördü', () => {
  it('t* ± 2 dakikada ya da ilk ve son okutma arasında etkin anı olan hareket', () => {
    const t = 100 * DK;
    expect(hareketGordu(h([-1, 99]), t, t)).toBe(true);
    expect(hareketGordu([{ qty: -1, an: t - HAREKET_PENCERESI_MS }], t, t)).toBe(true);
    expect(hareketGordu([{ qty: -1, an: t - HAREKET_PENCERESI_MS - 1 }], t, t)).toBe(false);
    expect(hareketGordu(h([-1, 110]), t, t)).toBe(false);
    expect(hareketGordu(h([-1, 110]), t, 115 * DK)).toBe(true);
    expect(hareketGordu(h([0, 100]), t, t)).toBe(false);
  });
});

describe('aynı kasa ürününe düşen sayım satırları', () => {
  it('ürün başına tek fark: t* en erken ilk okutma, fark toplam sayılan − beklenen(t*); satır farkları toplamı ürünün farkı', () => {
    // İnceleme senaryosu: panelde X (barkod) ve Y (stok kodu), kasada ikisi de K; K'nın bakiyesi mal kabulden 4. X×3, Y×1
    const hs = h([4, 10]);
    const g = sayimGrubu(hs, [
      { perakendeId: 702, sayilan: 1, ilk: 31 * DK },
      { perakendeId: 701, sayilan: 3, ilk: 30 * DK },
    ]);
    expect(g).toMatchObject({ tYildiz: 30 * DK, beklenen: 4, fark: 0 });
    // Baş perakende kimliği en küçük satır (701): beklenen 4 − 1 = 3, fark 0; öbürü beklenen = sayılan, fark 0. Giriş sırası korunur
    expect(g.satirlar.map((r) => [r.satir.perakendeId, r.beklenen, r.fark])).toEqual([
      [702, 1, 0],
      [701, 3, 0],
    ]);
    // Uygulama tek hareket: bakiye 4 kalır (satır başına ayrı fark yazılsaydı −1 ve −3 ile 0 olurdu)
    expect(bakiye([...hs, { qty: g.fark, an: g.tYildiz }])).toBe(4);
    for (const r of g.satirlar) expect(r.fark).toBe(r.satir.sayilan - r.beklenen);
  });

  it('eksik sayımda fark başta; t* sonrası satış farka girmez; tek satırlı grup sayimSatiri ile aynı', () => {
    const hs = h([10, 10], [-2, 40]);
    const g = sayimGrubu(hs, [
      { perakendeId: 5, sayilan: 2, ilk: 35 * DK },
      { perakendeId: 3, sayilan: 5, ilk: 30 * DK },
    ]);
    expect(g).toMatchObject({ beklenen: 10, fark: -3 });
    expect(g.satirlar.map((r) => [r.satir.perakendeId, r.beklenen, r.fark])).toEqual([
      [5, 2, 0],
      [3, 8, -3],
    ]);
    expect(bakiye([...hs, { qty: g.fark, an: g.tYildiz }])).toBe(7 - 2);
    const tek = sayimGrubu(hs, [{ perakendeId: 9, sayilan: 6, ilk: 30 * DK }]);
    expect(tek.satirlar[0]).toMatchObject({ beklenen: 10, fark: -4 });
    expect(sayimSatiri(hs, 6, 30 * DK)).toEqual({ beklenen: 10, fark: -4 });
  });
});

describe('saat ve sıra', () => {
  it('saat farkı simdi − (istek + yanıt) / 2; panel anı kasa saatine, yazıldığı andan sonraya düşmez', () => {
    expect(saatFarki(10_500, 9_000, 10_000)).toBe(1_000);
    expect(kasaAnina(50_000, 1_000, 100_000)).toBe(49_000);
    expect(kasaAnina(150_000, 1_000, 100_000)).toBe(100_000);
  });

  it('önce mal kabul ve çıkış (onay anına göre), sonra sayımlar; her grupta panelin sırası', () => {
    const l = [
      { id: 1, tur: 'sayim', onaylandi: 1 },
      { id: 2, tur: 'cikis', onaylandi: 30 },
      { id: 3, tur: 'mal_kabul', onaylandi: 10 },
      { id: 4, tur: 'sayim', onaylandi: null },
      { id: 5, tur: 'mal_kabul', onaylandi: 30 },
    ];
    expect(islemeSirasi(l).map((b) => b.id)).toEqual([3, 2, 5, 1, 4]);
  });
});

describe('kasanın saati: dönem ve defterdeki anın panel saatindeki karşılığı', () => {
  const S = 3600_000;
  const fark = (n: number, pay = 0) => ({ fark: n, pay });
  const olcum = (sira: number, an: number, belge = 0) => ({ sira, belge, an });
  const donem = (n: number, ilk: [number, number], son: [number, number]): SaatDonemi => ({ fark: n, pay: 0, ilk: olcum(...ilk), son: olcum(...son) });
  const satis = (sira: number) => ({ sira, belge: null });
  const belge = (sira: number, at = 0) => ({ sira, belge: at });

  it('aynı farkın ölçümü dönemi uzatır, daha kesin ölçüm farkı düzeltir; değişen fark yeni dönemdir', () => {
    let d = saatOlcumu([], fark(1_500, 600), olcum(5, 1_000));
    d = saatOlcumu(d, fark(100, 50), olcum(9, 2_000));
    expect(d).toEqual([{ fark: 100, pay: 50, ilk: olcum(5, 1_000), son: olcum(9, 2_000) }]);
    d = saatOlcumu(d, fark(700, 500), olcum(10, 2_500));
    expect(d).toEqual([{ fark: 100, pay: 50, ilk: olcum(5, 1_000), son: olcum(10, 2_500) }]);
    d = saatOlcumu(d, fark(-S), olcum(12, 3_000));
    expect(d).toEqual([
      { fark: 100, pay: 50, ilk: olcum(5, 1_000), son: olcum(10, 2_500) },
      { fark: -S, pay: 0, ilk: olcum(12, 3_000), son: olcum(12, 3_000) },
    ]);
  });

  it('yavaş yanıtın ölçümü yanılma payı kadar ayrılabilir; payı aşan küçük değişiklik de yeni dönemdir', () => {
    const d = saatOlcumu([], fark(0), olcum(1, 0));
    expect(saatOlcumu(d, fark(4_000, 4_000), olcum(2, 1))).toHaveLength(1);
    expect(saatOlcumu(d, fark(1_600, 500), olcum(2, 1))).toHaveLength(2);
  });

  it('dönemler birikmez: en yeni iki yüz dönem kalır', () => {
    let d: SaatDonemi[] = [];
    for (let i = 1; i <= 210; i++) d = saatOlcumu(d, fark(i * S), olcum(i, i));
    expect([d.length, d[0]!.fark, d.at(-1)!.fark]).toEqual([200, 11 * S, 210 * S]);
  });

  it('satışlar silinince defterin sonu geri gelir: sonraki belge silinen numaraların dönemine düşmez', () => {
    let d = saatOlcumu([], fark(0), olcum(10, 1 * S));
    d = saatOlcumu(d, fark(0), olcum(100, 2 * S));
    // Defterin sonunda kalan belge 39. sırada, hareketi 40; ardından hareketsiz bir belge 40. sırada
    d = saatOlcumu(d, fark(-S), olcum(40, 3 * S, 1.8 * S));
    expect(panelAnina(d, belge(39, 1.5 * S), 1.4 * S)).toBe(1.4 * S);
    expect(panelAnina(d, belge(40, 1.8 * S), 1.7 * S)).toBe(1.7 * S);
    expect(panelAnina(d, belge(40, 4.1 * S), 4 * S)).toBe(3 * S);
  });

  it('dönemleri yazmayan sürümün son ölçümü: bilinen son ölçümden sonra yazılanların hepsi o farkla', () => {
    // İlk geçiş: bütün defter
    let d = donemsizOlcum([], -S);
    expect([panelAnina(d, satis(7), 5 * S), panelAnina(d, belge(90, 1), 5 * S)]).toEqual([4 * S, 4 * S]);
    d = saatOlcumu(d, fark(0), olcum(50, 9 * S));
    expect([panelAnina(d, satis(50), 5 * S), panelAnina(d, belge(30, 1), 5 * S), panelAnina(d, satis(51), 9.5 * S)]).toEqual([4 * S, 4 * S, 9.5 * S]);
    // Geri dönüp ilerleme: yalnız arada yazılanlar
    const e = donemsizOlcum([donem(0, [1, S], [10, 2 * S])], -S);
    expect([panelAnina(e, satis(10), 1.5 * S), panelAnina(e, satis(11), 5 * S), panelAnina(e, belge(12, 1), 5 * S)]).toEqual([1.5 * S, 4 * S, 4 * S]);
    // Saat değişmediyse dönem de değişmez
    expect(donemsizOlcum(e, -S + 500)).toEqual(e);
    expect(donemsizOlcum([donem(0, [1, S], [10, 2 * S])], 500)).toEqual([donem(0, [1, S], [Number.MAX_SAFE_INTEGER, 2 * S])]);
  });

  it('dönemleri yazmayan sürümün son listesinin yeri: belgeden önceki her satış, sonra da anı listeyi geçmeyen satış ondan öncedir', () => {
    const eski = donemsizOlcum([], 0)[0]!;
    const DK = 60_000;
    // Son belge 10. sırada, 1S'de; son liste 5S'de; ölçüm 6S'de
    const son = (yeni: number, ...satislar: [number, number][]) => donemsizSon(eski, fark(yeni), { liste: 5 * S, simdi: 6 * S - yeni, belge: { sira: 10, belge: S }, satislar: satislar.map(([id, at]) => ({ id, at })) }).son;
    expect(son(-S)).toEqual(olcum(10, 5 * S, S));
    // Saat ileri alındı: anı listeden sonraki satış listeden sonradır
    expect(son(-S, [12, 4.5 * S], [13, 5.5 * S], [14, 6.5 * S])).toEqual(olcum(12, 5 * S));
    // Saat geri alındı: yeni farkla listeden sonraya düşebilen satış sonra sayılır, düşemeyen öncedir
    expect(son(S, [12, 3 * S], [13, 4 * S + 20 * DK])).toEqual(olcum(12, 5 * S));
    // Numarası küçük olan, sonraki kesin satıştan da öncedir
    expect(son(S, [12, 4.5 * S], [13, 3 * S])).toEqual(olcum(13, 5 * S));
  });

  it('ölçüm yokken an olduğu gibi; kayıt yazıldığı dönemin farkıyla çevrilir', () => {
    expect(panelAnina([], satis(1), 500)).toBe(500);
    // Kasa önce panelle aynı, 10S'den sonra bir saat ileri: fark −S
    const d = [donem(0, [10, 5 * S], [20, 10 * S]), donem(-S, [30, 12 * S], [40, 15 * S])];
    expect(panelAnina(d, satis(3), 2 * S)).toBe(2 * S);
    expect(panelAnina(d, satis(20), 9 * S)).toBe(9 * S);
    expect(panelAnina(d, satis(35), 14 * S)).toBe(13 * S);
    expect(panelAnina(d, satis(99), 20 * S)).toBe(19 * S);
  });

  it('iki dönemin arasında: belge önceki dönemindir; satış iki ölçümün arasına düşen farkla, düşmüyorsa araya çekilir', () => {
    const d = [donem(0, [10, 5 * S], [20, 10 * S]), donem(-3 * S, [30, 12 * S], [30, 12 * S])];
    expect(panelAnina(d, belge(21), 4 * S)).toBe(4 * S);
    expect(panelAnina(d, satis(22), 11 * S)).toBe(11 * S);
    expect(panelAnina(d, satis(23), 14.5 * S)).toBe(11.5 * S);
    expect(panelAnina(d, satis(24), 30 * S)).toBe(12 * S);
    expect(panelAnina(d, satis(25), 2 * S)).toBe(10 * S);
    // Oynama payı içinde de sıra geçerli: ölçümden sonraki satış ölçümden önceye düşmez
    expect(panelAnina(d, satis(26), 13 * S - 500)).toBe(10 * S);
  });
});
