import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { FC } from 'react';
import { describe, expect, it } from 'vitest';
import { anMetni, cikmaEki, gunSatirlari, gunuOku, type SiparisSatiri, type SubeGunu, sonSiparisAni, subeGunu } from '../shared/gun-durumu';
import { subeDurumu, type TumuSube, tumuToplami } from '../shared/uzaktan-sube';

/**
 * Şubenin gün durumu (UZ2, shared/gun-durumu.ts): son sipariş saati, son gün sonu (saat ve Z no) ya da "Gün açık, şu
 * saatten beri". Türetme (iptal sayılmaz, online ve platform siparişi kapanınca sayılır), kasanın özetinden çıkarma (eski
 * kasa alanları göndermez), görünen metin (İstanbul saati, bugünse yalnız saat, çıkma eki, eski veri uyarısı) ve iki şube
 * ayrı. Veri uydurmadır.
 */
const at = (iso: string) => Date.parse(`${iso}+03:00`);

const siparis = (o: Partial<SiparisSatiri> & { closedAt: number | null }): SiparisSatiri => ({ status: 'kapali', total: 5_000, source: 'pos', ...o });

describe('son sipariş anı: sonSiparisAni', () => {
  it('en son kapanan adisyonun anı, dakikaya yuvarlı (aşağı)', () => {
    expect(sonSiparisAni([siparis({ closedAt: at('2026-11-30T20:10:30') }), siparis({ closedAt: at('2026-11-30T22:41:59') })])).toBe(at('2026-11-30T22:41:00'));
    expect(sonSiparisAni([])).toBeNull();
  });

  it('iptal edilen, birleştirilen ve hâlâ açık adisyon sayılmaz', () => {
    const rows = [
      siparis({ closedAt: at('2026-11-30T20:00:00') }),
      siparis({ closedAt: at('2026-11-30T22:50:00'), status: 'iptal' }),
      siparis({ closedAt: at('2026-11-30T22:55:00'), status: 'birlesti' }),
      siparis({ closedAt: null, status: 'acik' }),
    ];
    expect(sonSiparisAni(rows)).toBe(at('2026-11-30T20:00:00'));
    // Yalnız iptal edilen varsa bugün sipariş yok
    expect(sonSiparisAni([siparis({ closedAt: at('2026-11-30T22:50:00'), status: 'iptal' })])).toBeNull();
  });

  it('tutarı olmayan kapanış (boş adisyon) sayılmaz; online siparişin tutarı sitenin tutarından da gelir', () => {
    expect(sonSiparisAni([siparis({ closedAt: at('2026-11-30T21:00:00'), total: 0 })])).toBeNull();
    expect(sonSiparisAni([siparis({ closedAt: at('2026-11-30T21:00:00'), total: 0, source: 'laffogato', extTotal: 4_500 })])).toBe(at('2026-11-30T21:00:00'));
  });

  it('online (site) sipariş kapanınca sayılır; sitede iptal, iade ya da başka şubenin çıkan sayılmaz', () => {
    const online = (closedAt: string, extOutcome: string | null) => siparis({ closedAt: at(closedAt), source: 'laffogato', extOutcome });
    const base = siparis({ closedAt: at('2026-11-30T20:00:00') });
    expect(sonSiparisAni([base, online('2026-11-30T21:15:00', 'completed')])).toBe(at('2026-11-30T21:15:00'));
    // Sonucu bilinmeyen (eski site) ve kasada ödenen de sayılır
    expect(sonSiparisAni([base, online('2026-11-30T21:20:00', null)])).toBe(at('2026-11-30T21:20:00'));
    expect(sonSiparisAni([base, online('2026-11-30T21:25:00', 'till')])).toBe(at('2026-11-30T21:25:00'));
    for (const out of ['cancelled', 'refunded', 'other']) expect(sonSiparisAni([base, online('2026-11-30T22:00:00', out)]), out).toBe(at('2026-11-30T20:00:00'));
  });

  it('paket platformu siparişi (Yemeksepeti, Trendyol) kasada kapanınca sayılır; platform tarafında iptal edilen adisyon iptal sayılır', () => {
    const platform = siparis({ closedAt: at('2026-11-30T22:30:00'), source: 'pos' });
    expect(sonSiparisAni([siparis({ closedAt: at('2026-11-30T20:00:00') }), platform])).toBe(at('2026-11-30T22:30:00'));
    expect(sonSiparisAni([siparis({ closedAt: at('2026-11-30T20:00:00') }), { ...platform, status: 'iptal' }])).toBe(at('2026-11-30T20:00:00'));
  });
});

describe('kasanın özetinden gün durumu: subeGunu', () => {
  const kart = { date: '2026-11-30', zNo: 3, closedAt: at('2026-11-30T23:12:00'), netSales: 1 };

  it('yeni kasa: son sipariş, açılış ve gün sonu (lastDayClose önce)', () => {
    expect(subeGunu({ lastOrderAt: at('2026-11-30T22:41:00'), openSince: null, lastDayClose: { at: at('2026-11-30T23:12:00'), zNo: 3, date: '2026-11-30' }, lastClose: { ...kart, zNo: 99 } })).toEqual({
      so: at('2026-11-30T22:41:00'),
      ac: null,
      gs: { at: at('2026-11-30T23:12:00'), z: 3, d: '2026-11-30' },
    });
    expect(subeGunu({ lastOrderAt: null, openSince: at('2026-12-01T19:05:00'), lastDayClose: null })).toEqual({ so: null, ac: at('2026-12-01T19:05:00'), gs: null });
  });

  it('eski kasa yalnız gün sonu kartını (lastClose) gönderir: o parça gelir, öbürleri yok (undefined)', () => {
    const g = subeGunu({ dayOpen: false, lastClose: kart })!;
    expect(g).toEqual({ gs: { at: at('2026-11-30T23:12:00'), z: 3, d: '2026-11-30' } });
    expect('so' in g).toBe(false);
    expect('ac' in g).toBe(false);
    expect(subeGunu({ dayOpen: true })).toBeNull();
    expect(subeGunu({ dayOpen: true, lastClose: null })).toEqual({ gs: null });
  });

  it('bozuk alan yok sayılır, özet bozulmaz', () => {
    expect(subeGunu(null)).toBeNull();
    expect(subeGunu('x')).toBeNull();
    expect(subeGunu({ lastOrderAt: 'dün', openSince: 12.5, lastDayClose: { at: 1, zNo: 1, date: 'dün' } })).toBeNull();
    expect(gunuOku({ so: 'x', gs: { at: 5, d: 'bozuk' }, ac: -1 })).toBeNull();
    expect(gunuOku('x')).toBeNull();
    expect(gunuOku({ so: null, gs: { at: at('2026-11-30T23:12:00'), z: 3, d: '2026-11-30' }, ac: null })).toEqual({ so: null, gs: { at: at('2026-11-30T23:12:00'), z: 3, d: '2026-11-30' }, ac: null });
  });
});

describe('saat metni', () => {
  const now = at('2026-11-30T23:20:00');

  it('İstanbul saatiyle; bugünse yalnız saat, değilse tarihle', () => {
    expect(anMetni(at('2026-11-30T22:41:00'), now)).toBe('22:41');
    expect(anMetni(at('2026-11-29T23:12:00'), now)).toBe('29 Kas 23:12');
    // Takvim günü İstanbul'a göre: UTC'de hâlâ 30 Kas olan 00:30 ertesi günün saati
    expect(anMetni(at('2026-12-01T00:30:00'), at('2026-12-01T09:00:00'))).toBe('00:30');
    expect(anMetni(at('2026-11-30T23:12:00'), at('2026-12-01T09:00:00'))).toBe('30 Kas 23:12');
  });

  it("çıkma eki saatin okunuşuna göre: 19:05'ten, 22:41'den, 23:12'den, 21:30'dan", () => {
    const ek = (hm: string) => cikmaEki(at(`2026-11-30T${hm}:00`));
    expect([ek('19:05'), ek('22:41'), ek('23:12'), ek('21:30')]).toEqual(['ten', 'den', 'den', 'dan']);
    // Birler: sıfır dan, bir den, iki den, üç ten, dört ten, beş ten, altı dan, yedi den, sekiz den, dokuz dan
    expect([1, 2, 3, 4, 5, 6, 7, 8, 9].map((m) => ek(`12:0${m}`))).toEqual(['den', 'den', 'ten', 'ten', 'ten', 'dan', 'den', 'den', 'dan']);
    // Onlar: on dan, yirmi den, otuz dan, kırk tan, elli den
    expect([10, 20, 30, 40, 50].map((m) => ek(`12:${m}`))).toEqual(['dan', 'den', 'dan', 'tan', 'den']);
    // Dakika sıfırsa saat okunur: on dokuz dan, yirmi den, sıfır dan
    expect([ek('19:00'), ek('20:00'), ek('00:00')]).toEqual(['dan', 'den', 'dan']);
  });
});

describe('görünen satır: gunSatirlari', () => {
  const now = at('2026-11-30T23:20:00');
  const gs = { at: at('2026-11-30T23:12:00'), z: 3, d: '2026-11-30' };
  const canli = { now, at: now - 60_000, bag: 'canli' as const };

  it('gün kapalı: "Son sipariş 22:41 · Gün sonu: 23:12 · Z 3"; başka günse tarihle', () => {
    expect(gunSatirlari({ so: at('2026-11-30T22:41:00'), gs, ac: null }, { ...canli, gunAcik: false })).toEqual({ ana: 'Son sipariş 22:41 · Gün sonu: 23:12 · Z 3', onceki: null, eski: null });
    const sabah = at('2026-12-01T12:00:00');
    expect(gunSatirlari({ so: at('2026-11-30T22:41:00'), gs }, { now: sabah, at: sabah - 60_000, bag: 'canli', gunAcik: false })?.ana).toBe('Son sipariş 30 Kas 22:41 · Gün sonu: 30 Kas 23:12 · Z 3');
  });

  it('bugün sipariş yok; gün sonu hiç alınmadı', () => {
    expect(gunSatirlari({ so: null, gs }, { ...canli, gunAcik: false })?.ana).toBe('Bugün sipariş yok · Gün sonu: 23:12 · Z 3');
    expect(gunSatirlari({ so: null, gs: null }, { ...canli, gunAcik: false })?.ana).toBe('Bugün sipariş yok · Gün sonu alınmadı');
  });

  it("gün açık: \"Gün açık · 19:05'ten beri\"; önceki gün sonu küçük satırda (tarihli)", () => {
    const simdi = at('2026-12-01T21:00:00');
    const g: SubeGunu = { so: at('2026-12-01T20:44:00'), ac: at('2026-12-01T19:05:00'), gs };
    expect(gunSatirlari(g, { now: simdi, at: simdi - 30_000, bag: 'canli', gunAcik: true })).toEqual({
      ana: "Son sipariş 20:44 · Gün açık · 19:05'ten beri",
      onceki: 'Önceki gün sonu: 30 Kas 23:12 · Z 3',
      eski: null,
    });
    // Açılış anı bilinmiyorsa (eski kasa) yalnız "Gün açık"
    expect(gunSatirlari({ gs }, { now: simdi, at: simdi, bag: 'canli', gunAcik: true })).toEqual({ ana: 'Gün açık', onceki: 'Önceki gün sonu: 30 Kas 23:12 · Z 3', eski: null });
  });

  it('kasa uzun süredir veri göndermediyse bilginin anı yazılır', () => {
    const son = at('2026-11-30T22:50:00');
    for (const bag of ['eski', 'cevrimdisi'] as const) {
      const s = gunSatirlari({ so: at('2026-11-30T22:41:00'), gs: null, ac: at('2026-11-30T19:05:00') }, { now, at: son, bag, gunAcik: true })!;
      expect(s.eski, bag).toBe('Kafeden son veri 22:50 · bilgi eski olabilir');
      expect(s.ana).toBe("Son sipariş 22:41 · Gün açık · 19:05'ten beri");
    }
    // Ekranın saatiyle: 31 dakikadır sessiz kasa çevrimdışı, 11 dakika eski
    expect(subeDurumu({ at: son, gunAcik: true }, son + 31 * 60_000)).toBe('cevrimdisi');
    expect(subeDurumu({ at: son, gunAcik: true }, son + 11 * 60_000)).toBe('eski');
    // Başka günün verisi: tarihli
    expect(gunSatirlari({ so: null, gs }, { now: at('2026-12-01T12:00:00'), at: son, bag: 'cevrimdisi', gunAcik: false })?.eski).toBe('Kafeden son veri 30 Kas 22:50 · bilgi eski olabilir');
  });

  it('eski kasa ve eski Uzaktan: bilgi yoksa satır yok; yalnız gün sonunu bilen kasada o parça', () => {
    expect(gunSatirlari(null, { ...canli, gunAcik: false })).toBeNull();
    expect(gunSatirlari(undefined, { ...canli, gunAcik: true })).toBeNull();
    // Yalnız açılış bilinmiyor ve kapalı gün: söyleyecek bir şey yok
    expect(gunSatirlari({ ac: null }, { ...canli, gunAcik: false })).toBeNull();
    // Eski kasa: yalnız gün sonu
    expect(gunSatirlari({ gs }, { ...canli, gunAcik: false })).toEqual({ ana: 'Gün sonu: 23:12 · Z 3', onceki: null, eski: null });
    // Z no bilinmiyorsa yalnız saat
    expect(gunSatirlari({ gs: { ...gs, z: null } }, { ...canli, gunAcik: false })?.ana).toBe('Gün sonu: 23:12');
  });

  it('Tuzla ve Marina ayrı: iki şubenin satırı birbirinin saatini taşımaz', () => {
    const sube = (id: string, ad: string, gunAcik: boolean, gun: SubeGunu): TumuSube => ({ id, ad, at: now - 60_000, gunAcik, rakam: null, gun, sonGorulme: null, surum: null, build: null });
    const t = tumuToplami([
      sube('3979b1e8', 'Tuzla Köşk', false, { so: at('2026-11-30T22:41:00'), gs, ac: null }),
      sube('3b37a133', 'Marina', true, { so: at('2026-11-30T23:05:00'), gs: { at: at('2026-11-29T23:58:00'), z: 41, d: '2026-11-29' }, ac: at('2026-11-30T09:30:00') }),
    ]);
    const satir = (id: string) => {
      const s = t.subeler.find((x) => x.id === id)!;
      return gunSatirlari(s.gun, { gunAcik: s.gunAcik, now, at: s.at, bag: subeDurumu(s, now) })!;
    };
    expect(satir('3979b1e8').ana).toBe('Son sipariş 22:41 · Gün sonu: 23:12 · Z 3');
    expect(satir('3b37a133')).toEqual({ ana: "Son sipariş 23:05 · Gün açık · 09:30'dan beri", onceki: 'Önceki gün sonu: 29 Kas 23:58 · Z 41', eski: null });
  });
});

describe('görünen metin: GunSatiri bileşeni', () => {
  const render = async (props: { gun: SubeGunu | null | undefined; gunAcik: boolean; at: number }) => {
    const { createElement } = await import('react');
    const { renderToStaticMarkup } = await import('react-dom/server');
    // Bileşen tsx: tests/tsconfig jsx bilmediğinden yolla yüklenir (tests/gun-sonu-sade.test.ts'teki kalıp)
    const { GunSatiri } = (await import(/* @vite-ignore */ join(__dirname, '..', 'src/components/GunSatiri.tsx'))) as { GunSatiri: FC<{ gun: SubeGunu | null | undefined; gunAcik: boolean; at: number }> };
    return renderToStaticMarkup(createElement(GunSatiri, props));
  };
  const gs = { at: at('2026-11-30T23:12:00'), z: 3, d: '2026-11-30' };

  it('satırlar yazılır: ana satır, gün açıkken önceki gün sonu; bilgi yoksa hiçbir şey çizilmez', async () => {
    const simdi = Date.now();
    const kapali = await render({ gun: { so: at('2026-11-30T22:41:00'), gs, ac: null }, gunAcik: false, at: simdi });
    // Metin güne göre (bugünse yalnız saat): iki biçimden biri
    expect(kapali).toMatch(/Son sipariş (30 Kas )?22:41 · Gün sonu: (30 Kas )?23:12 · Z 3/);
    expect(kapali).toContain('data-gun-satiri');
    const acik = await render({ gun: { so: null, gs, ac: at('2026-12-01T19:05:00') }, gunAcik: true, at: simdi });
    // Gün açık satırı (HTML'de kesme işareti kaçışlı); açılış bugünse yalnız saat, değilse tarihle
    expect(acik).toMatch(/Bugün sipariş yok · Gün açık · (1 Ara )?19:05&#x27;ten beri/);
    expect(acik).toContain('Önceki gün sonu: ');
    expect(await render({ gun: null, gunAcik: true, at: simdi })).toBe('');
    expect(await render({ gun: undefined, gunAcik: false, at: simdi })).toBe('');
  });

  it('kasanın kendi ekranında (Uzaktan değil) eski veri satırı yok', async () => {
    // Kasa ekranı kendi bilgisayarıdır: bağlantı sorusu yok (REMOTE kapalı)
    const eski = await render({ gun: { so: null, gs }, gunAcik: true, at: Date.now() - 3 * 3_600_000 });
    expect(eski).not.toContain('Kafeden son veri');
  });
});

describe('ekranlar satırı yerleştirir (şubenin satırının altında; yeni sayfa yok)', () => {
  const read = (p: string) => readFileSync(join(__dirname, '..', p), 'utf8');

  it('Patron paneli, "Tümü" şube satırı, Uzaktan yönetim kartı ve Tümü\'nün şube seçtirdiği ekran', () => {
    expect(read('src/pages/patron/PatronPage.tsx')).toContain('<GunSatiri gun={subeGunu(d)} gunAcik={d.dayOpen} at={d.now}');
    expect(read('src/pages/patron/TumuPaneli.tsx')).toContain('<GunSatiri gun={s.gun} gunAcik={s.gunAcik} at={s.at}');
    expect(read('src/pages/kontrol/KontrolPage.tsx')).toContain('<GunSatiri gun={gun.gun} gunAcik={gun.gunAcik} at={gun.at}');
    expect(read('src/components/TumuGate.tsx')).toContain('<GunSatiri gun={x.gun} gunAcik={x.gunAcik} at={x.at}');
  });

  it('Uzaktan yönetim ve şube seçtirme ekranı satır için düzenli yoklama kurmaz', () => {
    expect(read('src/pages/kontrol/KontrolPage.tsx')).toContain('...tumuQuery, enabled: REMOTE, staleTime: 5 * 60_000, refetchInterval: false, refetchOnWindowFocus: false');
    expect(read('src/components/TumuGate.tsx')).toContain('...tumuQuery, enabled: yonetim, staleTime: 5 * 60_000, refetchInterval: false, refetchOnWindowFocus: false');
  });
});
