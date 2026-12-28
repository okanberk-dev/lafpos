import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { DK, GIRIS_UCU, GUN, GUN_UCU, type KesintiKasasi, kesintiKasasi, type PanelHali, SAAT, SORU } from './sahte-kesinti';

/**
 * Bekleyen gün sonlarının kuralı (docs/03-ENTEGRASYON.md §4.2 "Gün sırası"), küçük benzetim: gerçek kasa kodu, sahte panel
 * ve elle ilerletilen saat. Beklenen istek sayıları bu kuralın olmadığı sürümün (0.134.0) aynı olaylarda attığı
 * isteklerdir: kesinti kasaya ondan çok istek attırmaz.
 */
let k: KesintiKasasi;
/** Her deneme ayrı bir ayda: 22.00'de kapanan ilk gün */
let t = Date.UTC(2027, 0, 4, 19, 0);
const gun = (n: number) => new Date(t + n * GUN).toISOString().slice(0, 10);
const istek = (beri = 0, kadar = Infinity, g?: string) => k.panel.istekler.filter((i) => i.yol === GUN_UCU && i.at >= beri && i.at < kadar && (!g || i.gun === g)).length;
const kabulAni = (g: string) => k.panel.istekler.find((i) => i.yol === GUN_UCU && i.gun === g && i.durum === 200)?.at ?? Infinity;
const sirali = () => expect(k.panel.kabul).toEqual([...k.panel.kabul].sort());

beforeAll(async () => {
  k = await kesintiKasasi(t - GUN, { tik: DK });
}, 60_000);
afterAll(() => k?.kapat());
async function basla() {
  t += 40 * GUN;
  await k.kesit(t);
}
/** `n` gün `ara` arayla kapanır, panel `hal`dedir; sonuncunun üstünden `sonra` geçer */
async function kesinti(hal: PanelHali, n: number, sonra = GUN, ara = GUN) {
  k.panel.hal = hal;
  for (let g = 0; g < n; g++) {
    k.gunKapat(gun(g));
    await k.ilerle(g === n - 1 ? sonra : ara);
  }
}

describe('panel yanıt vermezken: her turda yalnız en eski gün sorulur', () => {
  it.each(['503', '500', '401', '404', 'ulasilmaz'] as PanelHali[])('beş günlük kesinti (%s): istek öncekinden az, dönüşte hepsi sırayla dakikalar içinde', async (hal) => {
    await basla();
    if (hal === 'ulasilmaz') k.uzaktanHali('yok');
    await kesinti(hal, 5);
    const gunluk = [0, 1, 2, 3, 4].map((g) => istek(t + g * GUN, t + (g + 1) * GUN));
    for (const [g, eski] of [12, 18, 23, 29, 35].entries()) expect(gunluk[g]).toBeLessThanOrEqual(eski);
    // İkinci günden sonra sayı büyümez: bekleyen gün sayısı isteği artırmaz
    expect(Math.max(...gunluk.slice(1))).toBeLessThanOrEqual(8);
    const donus = Date.now();
    k.panel.hal = 'iyi';
    k.uzaktanHali(200);
    await k.ilerle(11 * DK);
    expect(k.panel.kabul).toEqual([0, 1, 2, 3, 4].map(gun));
    expect(istek(donus)).toBe(5);
    await k.ilerle(5 * SAAT);
    expect(istek(donus)).toBe(5);
  });

  it('panel zaman aşımına uğratırken internet var: beş dakikada bir yine yalnız en eski gün', async () => {
    await basla();
    await kesinti('sure', 2, 12 * SAAT);
    // Eskiden bekleyen her gün ayrı ayrı: günde 289, 577
    expect(istek(t, t + 12 * SAAT)).toBeLessThanOrEqual(147);
    expect(istek(t + GUN, t + GUN + 12 * SAAT)).toBeLessThanOrEqual(147);
  });

  it.each(['401', '503'] as PanelHali[])('21 ve 30 gün beklerken (%s) istek artmaz, en yeni gün de sırasını bulur, "Gönder" tek istekle gider', async (hal) => {
    await basla();
    k.panel.hal = hal;
    for (let g = 0; g < 21; g++) k.gunKapat(gun(g));
    await k.ilerle(4 * SAAT);
    // Eskiden 21 günün her biri kendi takvimiyle sorulurdu
    expect(istek()).toBeLessThanOrEqual(9 * 21);
    for (let g = 21; g < 30; g++) k.gunKapat(gun(g));
    await k.ilerle(4 * SAAT);
    const once = Date.now();
    await k.ilerle(4 * SAAT);
    // En eski günün kendi denemeleri ve günde bir yoklama (en eski gün bir kez daha, arkadan bir gün)
    expect(istek(once)).toBeLessThanOrEqual(4);
    // Elle gönderilen gün yalnız kendisi denenir
    k.panel.secim = (i) => (i.gun === gun(29) ? 'iyi' : null);
    const once2 = istek();
    const id = k.db.select().from(k.schema.businessDays).all().find((d) => d.date === gun(29))!.id;
    await expect(k.lm.pushDayNow(id)).resolves.toMatchObject({ sent: 1 });
    expect(istek() - once2).toBe(1);
    k.panel.secim = null;
    k.panel.hal = 'iyi';
    await k.ilerle(11 * DK);
    expect(k.panel.kabul).toHaveLength(30);
    expect(k.panel.kabul.slice(1)).toEqual(Array.from({ length: 29 }, (_, g) => gun(g)));
  });

  it('"Geçmiş günleri gönder" kesintide: 30 günün her biri bir kez denenir, sonrası en eski günün takvimi; dönüşte hepsi sırayla', async () => {
    await basla();
    await k.kesit(t + 31 * GUN);
    k.panel.uc.set(GUN_UCU, '503');
    for (let g = 0; g < 30; g++) k.gunKapat(gun(g), { kuyruksuz: true });
    k.lm.backfillDays({ from: gun(0), to: gun(29) }, { id: null, name: 'Deneme' });
    await k.ilerle(10 * DK);
    // Eskiden 90
    expect(istek()).toBeLessThanOrEqual(34);
    expect(new Set(k.panel.istekler.filter((i) => i.yol === GUN_UCU).map((i) => i.gun)).size).toBe(30);
    await k.ilerle(3 * SAAT);
    // Eskiden 210
    expect(istek()).toBeLessThanOrEqual(210);
    k.panel.uc.clear();
    await k.ilerle(4.5 * SAAT);
    expect(k.panel.kabul).toHaveLength(30);
  });

  it('"Geçmiş günleri gönder" panel iyiyken eskisi gibi: dakikada 20 gün, seçilen sırayla, gün başına bir istek', async () => {
    await basla();
    await k.kesit(t + 31 * GUN);
    for (let g = 0; g < 30; g++) k.gunKapat(gun(g), { kuyruksuz: true });
    k.lm.backfillDays({ from: gun(0), to: gun(29) }, { id: null, name: 'Deneme' });
    await k.ilerle(30_000);
    expect(k.panel.kabul).toHaveLength(20);
    await k.ilerle(DK);
    expect(k.panel.kabul).toEqual(Array.from({ length: 30 }, (_, g) => gun(g)));
    expect(istek()).toBe(30);
  });

  it('sırasını bekleyen günler kasa kapanıp açılınca da sırasını ve sayıyı korur', async () => {
    await basla();
    await kesinti('503', 3, 6 * SAAT);
    const once = Date.now();
    for (let i = 0; i < 4; i++) {
      await k.yenidenBaslat();
      await k.ilerle(20 * DK);
    }
    expect(istek(once)).toBeLessThanOrEqual(2);
    k.panel.hal = 'iyi';
    await k.yenidenBaslat();
    await k.ilerle(2 * DK);
    expect(k.panel.kabul).toEqual([gun(0), gun(1), gun(2)]);
  });
});

describe('panel dönünce: en eskiden başlayarak hepsi aynı turda', () => {
  it.each(['503', 'sure', 'ulasilmaz'] as PanelHali[])('ilk teslim bir kez 500 alırsa (%s) sonraki gün öne geçmez, ikisi de en çok 45 dakikada gider', async (hal) => {
    for (const kay of [1, 4, 8]) {
      await basla();
      await kesinti(hal, 2, 2 * SAAT + kay * DK, 4 * SAAT);
      const donus = Date.now();
      let tek = 1;
      k.panel.hal = 'iyi';
      k.panel.secim = (i) => (i.yol === GUN_UCU && tek-- > 0 ? '500' : null);
      await k.ilerle(45 * DK);
      expect(k.panel.kabul).toEqual([gun(0), gun(1)]);
      expect(istek(donus)).toBeLessThanOrEqual(3);
    }
  });

  it('tek gün beklerken ilk teslimi bir kez 500 alırsa saatlerce beklemez', async () => {
    await basla();
    await kesinti('503', 1, 20 * SAAT + 3 * DK);
    let tek = 1;
    k.panel.hal = 'iyi';
    k.panel.secim = (i) => (i.yol === GUN_UCU && tek-- > 0 ? '500' : null);
    await k.ilerle(45 * DK);
    expect(k.panel.kabul).toEqual([gun(0)]);
  });

  it('dönüş, süren bir gönderim sırasında anlaşılırsa unutulmaz', async () => {
    await basla();
    await kesinti('503', 1, 9 * SAAT);
    // Mal girişi 14 saniye asılı kalır; o sırada bağlantı sorusu yanıt alır, gün sonu ise yoldadır ve düşer
    k.panel.hal = 'iyi';
    k.panel.secim = (i) => (i.yol === GUN_UCU && i.at < soru + 14_000 ? '503' : null);
    k.panel.gecikme = (i) => (i.yol === GUN_UCU ? 14_000 : 0);
    // Gün sonu bağlantı sorusundan 2 saniye önce yola çıkar
    const soru = t + 45_000 + Math.ceil((Date.now() - t - 45_000) / (10 * DK)) * 10 * DK;
    await k.ilerle(soru - Date.now() - 2_000);
    k.db.update(k.schema.outbox).set({ nextAttemptAt: Date.now() }).run();
    void k.lm.flushOutbox();
    await k.ilerle(12 * DK);
    expect(k.panel.kabul).toEqual([gun(0)]);
  });
});

describe('kendi nedeniyle dönen gün yarım saatten sonra geçilir, bir kez sayılır', () => {
  it('yedi gün bekler, üçü kendi nedeniyle döner: kalanların hepsi yarım saatte gider', async () => {
    await basla();
    await kesinti('503', 7);
    const kotu = [0, 2, 4].map(gun);
    k.panel.hal = 'iyi';
    k.panel.secim = (i) => (i.yol === GUN_UCU && kotu.includes(i.gun!) ? '500' : null);
    await k.ilerle(45 * DK);
    expect(k.panel.kabul).toEqual([1, 3, 5, 6].map(gun));
  });

  it('kararsız panel: sınır yeni baştan sayılmaz, bugünün gün sonu en çok 45 dakika bekler, eski gün durmadan sorulmaz', async () => {
    await basla();
    let n = 0;
    k.panel.secim = (i) => (i.yol === SORU ? (n++ % 2 ? null : '503') : i.gun === gun(0) ? '500' : null);
    k.gunKapat(gun(0));
    await k.ilerle(GUN);
    k.gunKapat(gun(1));
    await k.ilerle(12 * SAAT);
    expect(kabulAni(gun(1)) - (t + GUN)).toBeLessThanOrEqual(45 * DK);
    // Eskiden 15 (36 saatte)
    expect(istek(0, Infinity, gun(0))).toBeLessThanOrEqual(16);
  });

  it('21 eski gün kendi nedeniyle dönerken bugünün gün sonu yarım saatte gider', async () => {
    await basla();
    k.panel.secim = (i) => (i.yol === GUN_UCU && i.gun !== gun(30) ? '500' : null);
    for (let g = 0; g < 21; g++) k.gunKapat(gun(g));
    await k.ilerle(DK);
    const an = Date.now();
    k.gunKapat(gun(30));
    await k.ilerle(6 * SAAT);
    expect(kabulAni(gun(30)) - an).toBeLessThanOrEqual(45 * DK);
    // Eskiden 169
    expect(istek()).toBeLessThanOrEqual(169);
  });

  it('yarım saat kasa kapanıp açılınca yeni baştan sayılmaz', async () => {
    await basla();
    k.panel.secim = (i) => (i.gun === gun(0) ? '500' : null);
    k.gunKapat(gun(0));
    await k.ilerle(20 * DK);
    k.gunKapat(gun(1));
    await k.ilerle(8 * DK);
    await k.yenidenBaslat();
    await k.ilerle(20 * DK);
    expect(k.panel.kabul).toEqual([gun(1)]);
  });

  it('kesintinin ortasındaki bir anlık yanıt günü geçilmiş saymaz: asıl dönüşte yine en eskiden başlanır', async () => {
    await basla();
    k.panel.hal = '503';
    k.gunKapat(gun(0));
    await k.ilerle(5 * SAAT);
    // Yalnız bağlantı sorusu bir kez yanıt alır
    let bir = 1;
    k.panel.secim = (i) => (i.yol === SORU && bir-- > 0 ? 'iyi' : null);
    await k.ilerle(19 * SAAT);
    k.gunKapat(gun(1));
    await k.ilerle(13 * SAAT);
    k.panel.secim = null;
    k.panel.hal = 'iyi';
    await k.ilerle(11 * DK);
    expect(k.panel.kabul).toEqual([gun(0), gun(1)]);
  });

  it('yalnız gün sonu ucu düşerse: ucun ilk kabulüyle öbür bekleyenler de aynı turda gider', async () => {
    await basla();
    k.panel.uc.set(GUN_UCU, '503');
    for (let g = 0; g < 3; g++) {
      k.gunKapat(gun(g));
      await k.ilerle(GUN);
    }
    // Eskiden 53
    expect(istek()).toBeLessThanOrEqual(53);
    k.panel.uc.clear();
    await k.ilerle(4.5 * SAAT);
    expect(k.panel.kabul).toHaveLength(3);
    const anlar = k.panel.istekler.filter((i) => i.yol === GUN_UCU && i.durum === 200).map((i) => i.at);
    expect(Math.max(...anlar) - Math.min(...anlar)).toBeLessThan(DK);
  });

  it.each(['404', '500'] as PanelHali[])('bağlantı sorusu hep düşerken (%s) kendi nedeniyle dönen en eski gün sonrakileri günlerce tutmaz', async (soru) => {
    await basla();
    k.panel.uc.set(SORU, soru);
    k.panel.secim = (i) => (i.gun === gun(0) ? '500' : null);
    for (let g = 0; g < 7; g++) {
      k.gunKapat(gun(g));
      await k.ilerle(GUN);
    }
    expect([...k.panel.kabul].sort()).toEqual([1, 2, 3, 4, 5, 6].map(gun));
    // İlk kabulden sonra eski gün geçilmiştir: sonraki günler kapandığı dakikada gider
    for (const g of [2, 3, 4, 5, 6]) expect(kabulAni(gun(g))).toBeLessThan(t + g * GUN + 5 * DK);
    expect(kabulAni(gun(1))).toBeLessThan(t + GUN + 7 * SAAT);
    // Eskiden 52; arkadaki günün yoklamaları birkaç istek ekler
    expect(istek()).toBeLessThanOrEqual(56);
  });

  it('bağlantı sorusu düşerken eski iki gün kendi nedeniyle dönerse ikisi de geçilir', async () => {
    await basla();
    k.panel.uc.set(SORU, '404');
    k.panel.secim = (i) => (i.gun === gun(0) || i.gun === gun(1) ? '500' : null);
    for (let g = 0; g < 4; g++) {
      k.gunKapat(gun(g));
      await k.ilerle(GUN);
    }
    expect([...k.panel.kabul].sort()).toEqual([gun(2), gun(3)]);
    expect(kabulAni(gun(3))).toBeLessThan(t + 3 * GUN + 5 * DK);
  });

  it('yoklama beklerken en eski gün "Gönder" ile yenilenirse panele dakikada bir sorulmaz', async () => {
    await basla();
    k.panel.uc.set(SORU, '404');
    k.panel.uc.set(GUN_UCU, '503');
    k.gunKapat(gun(0));
    await k.ilerle(3 * SAAT);
    k.gunKapat(gun(1));
    const planli = () => k.db.select().from(k.schema.outbox).all().some((r) => !r.sentAt && (r.response as { yokla?: number } | null)?.yokla !== undefined);
    for (let i = 0; i < 24 * 60 && !planli(); i++) await k.ilerle(DK);
    expect(planli()).toBe(true);
    const id = k.db.select().from(k.schema.businessDays).all().find((d) => d.date === gun(0))!.id;
    await k.lm.pushDayNow(id).catch(() => null);
    const once = Date.now();
    await k.ilerle(4 * SAAT);
    // Yeni kaydın kendi artan beklemesi: 1, 2, 4, 8 … dakika
    expect(istek(once)).toBeLessThanOrEqual(12);
  });

  it('yoklanan gün panelin kendi cevabını alırsa sıraya geri konmaz: bir kez sorulur, aradaki gün gider', async () => {
    await basla();
    k.panel.uc.set(SORU, '404');
    k.panel.secim = (i) => (i.gun === gun(0) ? '500' : null);
    k.panel.gunYaniti.set(gun(2), { status: 409, body: { error: 'z_conflict' } });
    for (let g = 0; g < 3; g++) k.gunKapat(gun(g));
    await k.ilerle(3 * GUN);
    expect(istek(0, Infinity, gun(2))).toBe(1);
    expect(k.panel.kabul).toEqual([gun(1)]);
  });
});

describe('elle gönderilen gün', () => {
  it('işaret kaydındır: aynı günün yoldaki otomatik denemesi düşse de "Gönder" sıraya takılmaz', async () => {
    await basla();
    k.panel.secim = (i) => (i.gun === gun(0) ? '500' : null);
    k.gunKapat(gun(0));
    await k.ilerle(1000);
    k.panel.secim = (i) => (i.gun === gun(0) || (i.gun === gun(1) && ilk) ? '503' : null);
    let ilk = true;
    k.panel.gecikme = (i) => (i.yol === GUN_UCU ? 5_000 : 0);
    // Yeni günün otomatik denemesi yola çıksın diye eski gün önce geçilsin
    await k.ilerle(40 * DK);
    const id = k.gunKapat(gun(1));
    await k.ilerle(1000);
    expect(k.panel.istekler.at(-1)!.gun).toBe(gun(1));
    ilk = false;
    const sonuc = k.lm.pushDayNow(id).then((r) => r.sent, (e: Error) => e.message);
    await k.ilerle(15_000);
    await expect(sonuc).resolves.toBe(1);
    expect(k.panel.kabul).toEqual([gun(1)]);
  });

  it('elle gönderilmiş günün sonraki gövdesi ve ikinci denemesi yine sırasını bekler', async () => {
    await basla();
    await k.ilerle(DK);
    k.panel.hal = '503';
    k.gunKapat(gun(0));
    const id = k.gunKapat(gun(1), { kuyruksuz: true });
    await k.ilerle(DK);
    const gitti = k.lm.pushDayNow(id).then(() => true, () => false);
    await k.ilerle(1_000);
    expect(await gitti).toBe(false);
    expect(istek(0, Infinity, gun(1))).toBe(1);
    await k.ilerle(2 * SAAT);
    // Aynı günün yeni gövdesi (yeniden sayım gibi) de elle gönderilmiş sayılmaz
    k.lm.enqueueDay(id);
    await k.ilerle(3 * SAAT);
    expect(istek(0, Infinity, gun(1))).toBe(1);
    k.panel.hal = 'iyi';
    await k.ilerle(11 * DK);
    expect(k.panel.kabul).toEqual([gun(0), gun(1)]);
  });

  it('uzun süren turun bitmesini beklemez: en çok yoldaki isteği', async () => {
    await basla();
    await kesinti('503', 6);
    k.panel.gecikme = (i) => (i.yol === GUN_UCU ? 14_000 : 0);
    k.panel.hal = 'iyi';
    // Tur başlayınca beşinci gün elle gönderilir
    while (!istek(t + 6 * GUN - 1) && Date.now() < t + 7 * GUN) await k.ilerle(5_000);
    const an = Date.now();
    const id = k.db.select().from(k.schema.businessDays).all().find((d) => d.date === gun(5))!.id;
    void k.lm.pushDayNow(id);
    await k.ilerle(5 * DK);
    expect(kabulAni(gun(5)) - an).toBeLessThanOrEqual(30_000);
    expect([...k.panel.kabul].sort()).toEqual([0, 1, 2, 3, 4, 5].map(gun));
  });

  it('kendi başına gider: bekleyen öbür günleri peşine takmaz', async () => {
    await basla();
    await kesinti('503', 3, 3 * SAAT + 2 * DK);
    k.panel.secim = (i) => (i.gun === gun(2) ? 'iyi' : null);
    const once = istek();
    const id = k.db.select().from(k.schema.businessDays).all().find((d) => d.date === gun(2))!.id;
    await k.lm.pushDayNow(id);
    await k.ilerle(DK);
    expect(istek() - once).toBe(1);
  });
});

it('mal girişi de dönüşte gider ve kararsız panelde her dönüşte yeniden sorulmaz', async () => {
  await basla();
  k.db.insert(k.schema.outbox).values({ target: 'lafmaliyet-stok', kind: 'stok.giris', dedupeKey: 'stok:gdeneme0123456789', payload: { govde: { sube: 'marina', gun: gun(0), anahtar: 'gdeneme0123456789', kalemler: [{ malzeme: 12, miktar: 1, birim: 'LT', carpan: 1000 }] }, adlar: ['Süt'] }, createdAt: Date.now(), nextAttemptAt: Date.now() }).run();
  // Soru on dakikada bir düşüp kalkıyor, giriş ucu hep düşük
  let n = 0;
  k.panel.secim = (i) => (i.yol === SORU ? (n++ % 2 ? null : '503') : i.yol === GIRIS_UCU ? '401' : null);
  await k.ilerle(12 * SAAT);
  // Eskiden saatte bir: 12
  expect(k.panel.giden(GIRIS_UCU).length).toBeLessThanOrEqual(14);
  k.panel.hal = '503';
  k.panel.secim = null;
  await k.ilerle(3 * SAAT + 5 * DK);
  k.panel.hal = 'iyi';
  await k.ilerle(11 * DK);
  expect(k.panel.girisler).toEqual(['gdeneme0123456789']);
});
