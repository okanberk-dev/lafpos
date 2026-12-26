import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { AYAR_FARKI_ALANLARI, ayarDegeriMetni, ayarFarki } from '@shared/ayar-farki';
import { kipEngeliNotu } from '@shared/menu-kipi-uyumu';
import { ROLES } from '@shared/permissions';
import { profilEngeliNotu } from '@shared/profil';
import { hazirAdi } from '@shared/rapor-dili';
import { SERVICE_MODES } from '@shared/service-mode';
import type { Sabitleme } from '@shared/surum-donusu';
import { deliveryStatus, requestUpdateNowFor, updateStatusLabel } from '../api/_merkez';
import { ayarEksikNedeni, ayarFarkiDegeri, ayarFarkiEtiketi, ayarKasitliNedeni, gonderimEtiketi, guncellemeEtiketi, guncellemeNotu, kipEngeliMetni } from '../src/lib/uzaktan-metni';

/**
 * Bulutun Türkçe kurduğu kısa etiketler ekranın dilinde (K4): metinler sunucunun kendi fonksiyonlarından alınır. Yeni bir
 * durum eklenip sözlüğe yazılmazsa İngilizcesi Türkçe kalır ve bu dosya düşer
 */
const TURKCE = /[çğıöşüÇĞİÖŞÜ]/;
const durumlar = ['guncel', 'indiriliyor', 'bekliyor', 'kuruluyor', 'deneniyor', 'geri-dondu', 'hata', 'kapali'];
const G = (ek: object) => ({ durum: 'bekliyor', mesaj: '', yeni: null, secim: null, sonKurulum: null, ...ek }) as unknown as Parameters<typeof updateStatusLabel>[0];

describe('Merkez satırının etiketleri', () => {
  const etiketler = [...durumlar.map((durum) => updateStatusLabel(G({ durum, secim: undefined }))), ...['gunsonu', 'simdi', null].map((secim) => updateStatusLabel(G({ secim })))];

  it('güncelleme durumunun her değeri çevrilir, Türkçede aynen döner', () => {
    for (const e of etiketler) {
      expect(guncellemeEtiketi(e, 'tr')).toBe(e);
      expect(guncellemeEtiketi(e, 'en'), e).not.toBe(e);
      expect(guncellemeEtiketi(e, 'en'), e).not.toMatch(TURKCE);
    }
  });

  it('sürümü sabitleyen kişinin yerine programın yazdığı söz de çevrilir; kişinin adı ve yazdığı neden aynı kalır', async () => {
    const { sabitAciklamasi } = (await import(/* @vite-ignore */ join(__dirname, '..', 'src/components/admin/SurumSecimi.tsx'))) as {
      sabitAciklamasi: (s: Sabitleme, donuldu: boolean | undefined, kuruluBuild: number, dil: 'tr' | 'en') => string;
    };
    const s: Sabitleme = { build: 20, surum: '0.9.0', at: 1_700_000_000_000, donus: false, neden: 'Deneme', kim: 'Uzaktan (parolalı giriş)' };
    expect(sabitAciklamasi(s, undefined, 20, 'tr')).toContain('(Uzaktan (parolalı giriş), ');
    expect(sabitAciklamasi(s, undefined, 20, 'en')).toContain('(Uzaktan (password sign-in), ');
    for (const dil of ['tr', 'en'] as const) expect(sabitAciklamasi({ ...s, kim: 'Uzaktan (sahip@ornek.com)' }, undefined, 20, dil)).toContain('(Uzaktan (sahip@ornek.com), ');
  });

  it('gönderilen güncellemenin her adımı çevrilir; saat ve sürüm aynı kalır', () => {
    const kurulum = { hedef: 20, gonderildi: 1_700_000_000_000, build: 10, surum: '0.9.0' };
    const yeni = { build: 20, surum: '0.9.1' };
    const satirlar = [
      deliveryStatus({ ...kurulum, guncelleme: null } as never),
      deliveryStatus({ ...kurulum, build: 20, guncelleme: null } as never),
      deliveryStatus({ ...kurulum, build: 20, guncelleme: G({ durum: 'guncel', sonKurulum: 1_700_000_100_000 }) } as never),
      deliveryStatus({ ...kurulum, build: 20, surum: null, guncelleme: null } as never),
      ...durumlar.map((durum) => deliveryStatus({ ...kurulum, guncelleme: G({ durum, yeni, secim: undefined }) } as never)),
      ...['gunsonu', 'simdi', null].map((secim) => deliveryStatus({ ...kurulum, guncelleme: G({ yeni, secim }) } as never)),
    ].map((s) => s!.etiket);
    for (const e of satirlar) {
      expect(gonderimEtiketi(e, 'tr')).toBe(e);
      const ing = gonderimEtiketi(e, 'en');
      expect(ing, e).not.toBe(e);
      expect(ing, e).not.toMatch(TURKCE);
      const rakam = (s: string) => s.match(/\d+/g) ?? [];
      expect(rakam(ing), e).toEqual(rakam(e));
    }
    // Kasanın tanınmayan nedeni aynen kalır; tanınanı çevrilir, etikette kısaltılmışsa bütün iletiden
    expect(gonderimEtiketi('Kurulamadı: disk dolu', 'en')).toMatch(/disk dolu$/);
    const neden = 'Kurulum yarıda kaldı (bilgisayar kapanmış olabilir); eski sürüm çalışıyor, yeniden denenecek';
    const kisa = `Kurulamadı: ${neden}`.slice(0, 40);
    expect(gonderimEtiketi(kisa, 'tr', neden)).toBe(kisa);
    expect(gonderimEtiketi(kisa, 'en', neden)).not.toMatch(TURKCE);
  });

  it('sürümün dükkâna gitmeme nedeni', () => {
    for (const e of [kipEngeliNotu('0.9.0', ['panel'], 'merkez'), kipEngeliNotu('0.9.0', ['karma'], 'merkez'), profilEngeliNotu('0.9.0', 'merkez')]) {
      expect(kipEngeliMetni(e, 'tr')).toBe(e);
      expect(kipEngeliMetni(e, 'en'), e).not.toBe(e);
      expect(kipEngeliMetni(e, 'en'), e).not.toMatch(TURKCE);
      expect(kipEngeliMetni(e, 'en')).toContain('0.9.0');
    }
  });
});

describe('"Gün sonu al ve güncelle"de güncellemenin gönderilmeme nedeni', () => {
  const sonuc = async (ek: object, release: object = {}) => {
    const i = { id: 'a'.repeat(24), ad: 'Deneme', mod: 'elle', build: 2000, surum: '0.97.0', ...ek };
    const { REDIS_ONEKI } = await import('@shared/eski-adlar');
    const store = new Map([[`${REDIS_ONEKI}merkez:kurulum:${i.id}`, JSON.stringify(i)]]);
    const redis = (async (...cmd: (string | number)[]) => (cmd[0] === 'MGET' ? cmd.slice(1).map((k) => store.get(String(k)) ?? null) : 'OK')) as never;
    return requestUpdateNowFor(redis, i.id, 1_000, { version: '0.98.0', build: 3000, ...release } as never, null);
  };
  const sabit = (surum: string) => ({ sabit: { surum, build: 2000, neden: null, kim: 'Deneme', at: 1 } });

  it('sürüm sabit: bulutun cümlesi İngilizcede de sürümüyle; Türkçede aynen', async () => {
    const r = await sonuc(sabit('0.97.0'));
    expect(r).toEqual({ sonuc: 'sabit', not: 'Kasanın sürümü sabit (0.97.0 (2000)); güncellemek için önce sabitlemeyi kaldırın' });
    expect(guncellemeNotu(r!, 'tr')).toBe(r!.not);
    expect(guncellemeNotu(r!, 'en')).toBe('The till’s version is pinned (0.97.0 (2000)); to update, remove the pin first');
    expect(guncellemeNotu((await sonuc(sabit('')))!, 'en')).toBe('The till’s version is pinned (version (2000)); to update, remove the pin first');
  });

  it('uyum engeli (menü kaynağı ve şube profili) İngilizcede de nedeniyle', async () => {
    for (const ek of [{ gerekenKipler: ['panel'] }, { gerekenKipler: ['yeni-kip'] }, { profilSeviyesi: 1 }]) {
      const r = await sonuc(ek, { menuKipleri: ['site'] });
      expect(r!.sonuc).toBe('kip');
      expect(guncellemeNotu(r!, 'tr')).toBe(r!.not);
      expect(guncellemeNotu(r!, 'en')).toBe(kipEngeliMetni(r!.not!, 'en'));
      expect(guncellemeNotu(r!, 'en')).toContain('0.98.0');
      expect(guncellemeNotu(r!, 'en')).not.toMatch(TURKCE);
    }
  });

  it('notsuz ya da tanınmayan notta sözlüğün genel cümlesi; gönderilen güncellemede not yok', () => {
    expect(guncellemeNotu({ sonuc: 'sabit', not: null }, 'tr')).toBe('Kasanın sürümü sabit; güncelleme gönderilmedi');
    expect(guncellemeNotu({ sonuc: 'sabit', not: 'Yeni bir cümle: şöyle' }, 'en')).toBe('The till’s version is pinned; no update was sent');
    expect(guncellemeNotu({ sonuc: 'kip', not: null }, 'en')).toBe('The latest version doesn’t know this till’s menu source; no update was sent');
    for (const x of [undefined, { sonuc: 'istendi', not: 'Seçilen sürüm' }, { sonuc: 'guncel', not: null }] as const) expect(guncellemeNotu(x, 'en')).toBeNull();
  });
});

describe('"Tümü"nün ayar farkı', () => {
  it('ayarların adı, kasıtlı ve eksik nedenleri çevrilir', () => {
    const hepsi = (deger: string) => Object.fromEntries(AYAR_FARKI_ALANLARI.map((a) => [a.key, deger]));
    const f = ayarFarki([
      { id: 'a', ad: 'A', at: 1, ayarlar: hepsi('açık'), roller: ROLES.map((rol) => ({ rol, izinler: ['siparis.al', 'rapor.gor'] })) },
      { id: 'b', ad: 'B', at: 1, ayarlar: hepsi('kapalı'), roller: ROLES.map((rol) => ({ rol, izinler: ['siparis.al'] })) },
      { id: 'c', ad: 'C', at: null },
      { id: 'd', ad: 'D', at: 1 },
    ] as never);
    expect(f.farklar.length).toBe(AYAR_FARKI_ALANLARI.length + ROLES.length);
    for (const s of f.farklar) {
      expect(ayarFarkiEtiketi(s, 'tr')).toBe(s.etiket);
      expect(ayarFarkiEtiketi(s, 'en'), s.key).not.toBe(s.etiket);
      expect(ayarFarkiEtiketi(s, 'en'), s.key).not.toMatch(TURKCE);
      if (s.kasitli) expect(ayarKasitliNedeni(s.kasitli, 'en'), s.kasitli).not.toMatch(TURKCE);
      for (const v of Object.values(s.degerler)) {
        expect(ayarFarkiDegeri(v, 'tr')).toBe(v);
        expect(ayarFarkiDegeri(v, 'en'), v).not.toBe(v);
        expect(ayarFarkiDegeri(v, 'en'), v).not.toMatch(TURKCE);
      }
    }
    expect(f.eksik).toHaveLength(2);
    for (const e of f.eksik) expect(ayarEksikNedeni(e.neden, 'en'), e.neden).not.toMatch(TURKCE);
  });

  it('kişinin yazdığı değer olduğu gibi kalır', () => {
    for (const v of ['Teşekkür ederiz', '10, 20, 50', '23:30']) expect(ayarFarkiDegeri(v, 'en')).toBe(v);
    // Fişin alt yazısına "self" yazan şubenin metni ayar kodu sayılmaz
    expect(ayarFarkiDegeri('self', 'en', 'receiptFooter')).toBe('self');
  });

  it('kodla saklanan ayar (servis modu, seçenek sorma) İngilizcede ayar ekranındaki adıyla; Türkçede bugünkü', () => {
    const ad = (key: string, v: string) => ayarFarkiDegeri(ayarDegeriMetni(key, v), 'en', key);
    expect(SERVICE_MODES.map((m) => ad('serviceMode', m))).toEqual(['Table service', 'Semi self-service', 'Self-service', 'QR + self-service']);
    expect(['zorunlu', 'hep'].map((v) => ad('askOptions', v))).toEqual(['When a choice is required', 'For every product with options']);
    for (const m of SERVICE_MODES) expect(ayarFarkiDegeri(m, 'tr', 'serviceMode')).toBe(m);
    expect(ayarFarkiDegeri('bilinmiyor', 'en', 'serviceMode')).toBe(ayarFarkiDegeri('bilinmiyor', 'en'));
    expect(ayarFarkiDegeri('yeni_mod', 'en', 'serviceMode')).toBe('yeni_mod');
  });
});

/** Kurulumun yazdığı boy adı ("Büyük") İngilizce ekranda çevrilir; işletmenin yazdığı ad ve fiş olduğu gibi (hazirAd) */
it('ekrandaki boy etiketi hazır adıyla çevrilir: patron paneli, genel bakış ve raporlar', () => {
  for (const dosya of ['src/pages/patron/PatronPage.tsx', 'src/pages/admin/OverviewAdmin.tsx', 'src/pages/reports/ReportsPage.tsx']) {
    const satirlar = readFileSync(dosya, 'utf8').split('\n').filter((l) => /(?:sizeLabels|\blabels)(?:\?\.)?\[/.test(l));
    expect(satirlar.length, dosya).toBeGreaterThan(0);
    for (const l of satirlar) expect(l, dosya).toContain("hazirAd('boy', ");
  }
  expect(hazirAdi('en', 'boy', 'Büyük')).toBe('Large');
  expect(hazirAdi('tr', 'boy', 'Büyük')).toBe('Büyük');
  expect(hazirAdi('en', 'boy', 'Kova')).toBe('Kova');
});
