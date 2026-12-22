import { createHmac } from 'node:crypto';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { createElement, type FC } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { imzaMetni, komutDogrula, type KomutKaydi, type KomutSonucu, type KomutTuru, type KomutVergisi } from '@shared/kontrol';
import { paraAyarla } from '@shared/money';
import { gerekenProfilSeviyesi, PROFIL_SEVIYESI, profilEngeli, profilOku, type SubeProfili, VARSAYILAN_PROFIL } from '@shared/profil';
import type { BootstrapDTO, OrderDTO, ZSummary } from '@shared/types';
import { etkinVarsayilanVergiOrani, etkinVergiOranlari, kdvOranHatasi, oranlarMetni, oranSecenekleri, TR_KDV_ORANLARI, TR_VARSAYILAN_KDV, varsayilanVergiOrani, vergiAyarla, vergiOranlari } from '@shared/vergi';
import { type Harness, startApp } from './harness';
import { kalem } from './sahte-panel-menu';

/**
 * Vergi oranı listeleri tek kaynaktan ve şube profilinden (KP-6a; shared/vergi.ts, docs/09-KENYA-PERAKENDE.md KP-6).
 * Türkiye'nin listeleri ve metinleri aynı (sabitleyen test: tests/vergi-oranlari-tr.test.ts). Kenya profilinde (B %16,
 * C %0, A muaf %0) ürün ekranı, ürün yazımı, panel menüsü ve kasanın Uzaktan komutu doğrulaması profilin oranlarını
 * kullanır; kalemde oran satış anında donar; Z'de ve fişte %16 ile %0 ayrı satırdır ve matrah + vergi = toplam (tam
 * şilin). Kod saklanmaz: %0'lı C ile muaf A bugün ayırt edilmez (KP-6b).
 */

const KE_VERGI = { varsayilan: 'B', kodlar: [{ kod: 'B', oran: 16 }, { kod: 'C', oran: 0 }, { kod: 'A', oran: 0, muaf: true as const }] };
const KE = { v: 1, ulke: 'KE', isTuru: 'perakende', sektor: 'ev_yasam', paraBirimi: 'KES', yerel: 'en-KE', kesir: 0, dil: 'en', vergi: KE_VERGI, ozellikler: ['barkod'] };
const keProfili = (): SubeProfili => {
  const r = profilOku(KE);
  if (r.durum !== 'gecerli') throw new Error('KE profili okunamadı');
  return r.profil;
};

describe('tek kaynak (saf)', () => {
  it('Türkiye: her yüzeyin bugünkü listesi ve sırası, birleştirilmeden; varsayılan %10; ret metni bayt bayt aynı', () => {
    expect(vergiOranlari(VARSAYILAN_PROFIL, 'urun')).toEqual([0, 10, 20]);
    expect(vergiOranlari(VARSAYILAN_PROFIL, 'panelMenu')).toEqual([0, 1, 10, 20]);
    expect(vergiOranlari(null, 'urun')).toEqual([0, 10, 20]);
    expect(vergiOranlari(undefined, 'panelMenu')).toEqual([0, 1, 10, 20]);
    expect(TR_KDV_ORANLARI.uzaktan).toEqual([0, 10, 20]);
    expect(TR_KDV_ORANLARI.uzaktanSecenek).toEqual([10, 20, 0]);
    expect(varsayilanVergiOrani(VARSAYILAN_PROFIL)).toBe(10);
    expect(TR_VARSAYILAN_KDV).toBe(10);
    expect(kdvOranHatasi(TR_KDV_ORANLARI.urun)).toBe('KDV 0, 10 ya da 20 olmalı');
    expect(kdvOranHatasi(TR_KDV_ORANLARI.uzaktan)).toBe('KDV 0, 10 ya da 20 olmalı');
    expect(Object.isFrozen(TR_KDV_ORANLARI) && Object.isFrozen(TR_KDV_ORANLARI.urun)).toBe(true);
  });

  it('Kenya: profilin oranları, profildeki sırayla, aynı oran bir kez (muaf %0 ayrı kod değil); varsayılan kodun oranı', () => {
    const ke = keProfili();
    expect(vergiOranlari(ke, 'urun')).toEqual([16, 0]);
    expect(vergiOranlari(ke, 'panelMenu')).toEqual([16, 0]);
    expect(varsayilanVergiOrani(ke)).toBe(16);
    expect(varsayilanVergiOrani({ vergi: { varsayilan: 'C', kodlar: KE_VERGI.kodlar } })).toBe(0);
    expect(kdvOranHatasi(vergiOranlari(ke, 'urun'))).toBe('KDV 16 ya da 0 olmalı');
    // Tam sayı olmayan oran düşer (kalemin oranı tam sayı yüzde saklanır)
    expect(vergiOranlari({ vergi: { varsayilan: 'X', kodlar: [{ kod: 'X', oran: 7.5 }, { kod: 'E', oran: 8 }] } }, 'urun')).toEqual([8]);
    expect(varsayilanVergiOrani({ vergi: { varsayilan: 'X', kodlar: [{ kod: 'X', oran: 7.5 }, { kod: 'E', oran: 8 }] } })).toBe(8);
    expect([oranlarMetni([16]), oranlarMetni([16, 8, 0]), oranlarMetni([])]).toEqual(['16', '16, 8 ya da 0', '']);
  });

  it('ürün ekranının seçenekleri: yeni üründe ve listedeki oranlı üründe liste aynen; liste dışı oranlı ürünün oranı başta ek seçenek', () => {
    // Türkiye: bugünkü liste ve sırası (yeni ürün; %0, %10, %20'li ürün)
    for (const mevcut of [undefined, null, 0, 10, 20]) expect(oranSecenekleri(TR_KDV_ORANLARI.urun, mevcut)).toEqual([0, 10, 20]);
    expect(oranSecenekleri(TR_KDV_ORANLARI.urun, 10)).toBe(TR_KDV_ORANLARI.urun);
    // Kip `site`e dönünce kasada düzenlenen %1'li panel ürünü kendi oranını görür (Uzaktan'ın penceresindeki gibi)
    expect(oranSecenekleri(TR_KDV_ORANLARI.urun, 1)).toEqual([1, 0, 10, 20]);
    // Kenya: profilden önce açılmış %20'li ürün
    const ke = vergiOranlari(keProfili(), 'urun');
    expect([oranSecenekleri(ke, 16), oranSecenekleri(ke, 20), oranSecenekleri(ke, undefined)]).toEqual([[16, 0], [20, 16, 0], [16, 0]]);
  });

  it('ürün çekmecesi: seçenekler ürünün oranıyla kurulur; KDV yalnız değiştiyse (ya da yeni üründe) gönderilir', () => {
    const sayfa = readFileSync(join(__dirname, '../src/pages/admin/MenuAdmin.tsx'), 'utf8');
    expect(sayfa).toContain("oranSecenekleri(etkinVergiOranlari('urun'), product?.kdvRate).map(");
    expect(sayfa).toContain('const kdv = !product || f.kdvRate !== product.kdvRate ? { kdvRate: f.kdvRate } : {};');
    expect(sayfa).not.toMatch(/kdvRate: f\.kdvRate, isService/);
  });

  it('süreçteki profil: vergi bölümü yoksa Türkiye, varsa profil; sıfırlanınca Türkiye', () => {
    expect([etkinVergiOranlari('urun'), etkinVarsayilanVergiOrani()]).toEqual([[0, 10, 20], 10]);
    vergiAyarla(keProfili());
    expect([etkinVergiOranlari('urun'), etkinVergiOranlari('panelMenu'), etkinVarsayilanVergiOrani()]).toEqual([[16, 0], [16, 0], 16]);
    vergiAyarla(VARSAYILAN_PROFIL);
    expect([etkinVergiOranlari('urun'), etkinVergiOranlari('panelMenu')]).toEqual([[0, 10, 20], [0, 1, 10, 20]]);
    vergiAyarla(keProfili());
    vergiAyarla(null);
    expect(etkinVergiOranlari('urun')).toEqual([0, 10, 20]);
  });
});

describe('profil seviyesi en az 5 (vergi oranları profile bağlandı; KP-12 6)', () => {
  it('iki kopya aynı ve en az 5; Kenya kasası %16\'yı atlayan seviye 4 derlemeye inmez; profilsiz kasa engellenmez', () => {
    expect(PROFIL_SEVIYESI).toBeGreaterThanOrEqual(5);
    expect(readFileSync(join(__dirname, '..', 'scripts/kasa/windows/kurulum/guncelle.mjs'), 'utf8')).toContain(`export const PROFIL_SEVIYESI = ${PROFIL_SEVIYESI};`);
    expect(profilEngeli(gerekenProfilSeviyesi(keProfili()), 4)).toBe(true);
    expect(profilEngeli(gerekenProfilSeviyesi(keProfili()), PROFIL_SEVIYESI)).toBe(false);
    expect(profilEngeli(gerekenProfilSeviyesi(null), 4)).toBe(false);
    expect(profilEngeli(gerekenProfilSeviyesi(VARSAYILAN_PROFIL), 0)).toBe(false);
  });
});

// ─── Tarama: oran listesi tek kaynak dışında yazılmaz ────────────────────────────────────────────

const ROOT = join(__dirname, '..');
const KAYNAK_KOKLERI = ['server', 'shared', 'src', 'api', 'demo', 'scripts', 'e2e'];
/** Tek kaynak ve Türkiye yazarkasasının kısımları (Pavo oranları; KP-6 kapsamı dışında) */
const MUAF = new Set(['shared/vergi.ts', 'shared/okc-kisim.ts']);
const ORAN = '(?:0|1|5|8|10|16|18|20)';
/** İki ya da daha çok KDV oranından oluşan dizi yazımı ([0, 10, 20], [0, 1, 10, 20], [10, 20, 0], [16, 0, 8], [16, 0] …) */
const LISTE_RE = new RegExp(`\\[\\s*${ORAN}(?:\\s*,\\s*${ORAN})+\\s*,?\\s*\\]`, 'g');
/** İki elemanlı dizide oran listesi sayılan çiftler (Türkiye'nin oranlarından); 16'lı her çift de (Kenya: [16, 0]) */
const ORAN_CIFTLERI = new Set(['0,10', '0,20', '10,20']);
/**
 * Dizi bir oran listesi mi: en az iki farklı sayı (sıfır dizisi değil). Üç ve daha çok elemanda biri 10, 16 ya da 20;
 * iki elemanda 16'lı ya da Türkiye'nin oran çiftlerinden biri. Koordinat ve boyut çiftleri ([14, 10], [18, 10], [10, 18];
 * src/lib/imza.ts) bu kurala girmez: 14'lü ve 18'li çift oran listesi sayılmaz
 */
function oranListesiMi(dizi: string): boolean {
  const sayilar = dizi.match(/\d+/g)!.map(Number);
  const farkli = [...new Set(sayilar)].sort((a, b) => a - b);
  if (farkli.length < 2) return false;
  if (sayilar.length === 2) return farkli.includes(16) || ORAN_CIFTLERI.has(farkli.join(','));
  return sayilar.some((n) => n === 10 || n === 16 || n === 20);
}
/** Ret metni elle yazılmaz, listeden kurulur (kdvOranHatasi): Türkiye'nin de Kenya'nın da biçimi ("KDV 16 ya da 0 olmalı") */
const RET_METNI_RE = /KDV \d+(?:, \d+)* ya da \d+ olmalı/;
/** Yorum satırı (belgeleme) taranmaz: metin orada yalnız anılır */
const yorumMu = (satir: string) => /^\s*(?:\/\/|\*|\/\*)/.test(satir);
/** Satırlardaki ret metinleri (yorum satırları hariç) */
const retMetinleri = (metin: string) => metin.split('\n').filter((l) => !yorumMu(l) && RET_METNI_RE.test(l)).map((l) => l.match(RET_METNI_RE)![0]);

function dosyalar(dir: string): string[] {
  const out: string[] = [];
  for (const ad of readdirSync(dir)) {
    if (ad === 'node_modules' || ad === 'out' || ad.startsWith('.')) continue;
    const p = join(dir, ad);
    if (statSync(p).isDirectory()) out.push(...dosyalar(p));
    else if (/\.(ts|tsx|mjs|js)$/.test(ad)) out.push(p);
  }
  return out;
}

describe('tarama: KDV oranı listesi tek kaynak dışında yazılmaz', () => {
  it('kaynakta oran listesi yalnız shared/vergi.ts\'te (okc-kisim.ts hariç); eski sabit adları yok', () => {
    const bulunan: string[] = [];
    for (const kok of KAYNAK_KOKLERI) {
      for (const p of dosyalar(join(ROOT, kok))) {
        const rel = relative(ROOT, p).split('\\').join('/');
        if (MUAF.has(rel)) continue;
        const metin = readFileSync(p, 'utf8');
        for (const m of metin.matchAll(LISTE_RE)) if (oranListesiMi(m[0])) bulunan.push(`${rel}: ${m[0]}`);
        if (/\bPANEL_KDV\b/.test(metin)) bulunan.push(`${rel}: PANEL_KDV`);
        if (/KDV_ORANLARI\s*(?::[^=]+)?=\s*\[/.test(metin)) bulunan.push(`${rel}: KDV_ORANLARI = [...]`);
        for (const r of retMetinleri(metin)) bulunan.push(`${rel}: '${r}'`);
      }
    }
    expect(bulunan).toEqual([]);
  });

  it('taramanın kendisi: bilinen biçimleri yakalar (Kenya\'nın iki elemanlı listesi ve ret metni dahil), sıfır dizisini ve koordinatı yakalamaz', () => {
    const yakalar = (s: string) => [...s.matchAll(LISTE_RE)].some((m) => oranListesiMi(m[0]));
    expect(['[0, 10, 20]', '[0, 1, 10, 20]', '[10,20,0]', '[16, 0, 8]', '[0, 10, 20,]', '[16, 0]', '[0, 16]', '[16, 8]', '[10, 20]', '[0, 10]', '[20, 0]'].map(yakalar)).toEqual(
      Array(11).fill(true),
    );
    // Sıfır dizisi, imzanın koordinatları (src/lib/imza.ts), oran olmayan sayılar, tek oran
    expect(['[0, 0, 0, 0, 0, 0]', '[14, 10]', '[18, 10]', '[10, 18]', '[22, 10]', '[0, 100, 200]', '[0, 1]', '[8, 18]', '[10]', '[10, 10]'].map(yakalar)).toEqual(Array(10).fill(false));
    expect(retMetinleri(["  const a = 'KDV 0, 10 ya da 20 olmalı';", "x('KDV 16 ya da 0 olmalı')", '`KDV 16, 8 ya da 0 olmalı`', '  // örnek: "KDV 0, 10 ya da 20 olmalı"', '   * KDV 16 ya da 0 olmalı', 'kdvOranHatasi(oranlar)'].join('\n'))).toEqual([
      'KDV 0, 10 ya da 20 olmalı',
      'KDV 16 ya da 0 olmalı',
      'KDV 16, 8 ya da 0 olmalı',
    ]);
  });

  it('vergi listesi yalnız kasa sunucusunda ve kasa ekranında kurulur: vergiAyarla iki dosyada; api/ ve src/pages/kontrol/ süreçteki listeyi anmaz', () => {
    const cagiranlar = KAYNAK_KOKLERI.flatMap((k) => dosyalar(join(ROOT, k)))
      .filter((f) => /\bvergiAyarla\s*\(/.test(readFileSync(f, 'utf8').replace(/export function vergiAyarla\(/, '')))
      .map((f) => relative(ROOT, f).split('\\').join('/'))
      .sort();
    expect(cagiranlar).toEqual(['server/lib/para.ts', 'src/lib/para.ts']);
    // Bulut işlevleri (tek süreç, çok kasa) ve Uzaktan yönetimin ürün formları süreçteki listeyi okumaz: Türkiye listesiyle
    // doğrular (TR_KDV_ORANLARI; Uzaktan'ın ürün komutunda kasa başına liste KP-11'in sonraki dilimi)
    for (const f of [...dosyalar(join(ROOT, 'api')), ...dosyalar(join(ROOT, 'src/pages/kontrol'))]) {
      const metin = readFileSync(f, 'utf8');
      expect([relative(ROOT, f), /\b(?:vergiAyarla|etkinVergiOranlari|etkinVarsayilanVergiOrani|paraProfiliniKur)\b/.test(metin)]).toEqual([relative(ROOT, f), false]);
    }
    // Kasa ekranı para ayarıyla birlikte kurar; Uzaktan derlemesinde (REMOTE) seçili kasanın profiliyle, "Tümü"de profilsiz
    // (src/lib/remote.ts ekranProfili; davranışı tests/para-bicimi.test.ts "kasa geçişi")
    expect(readFileSync(join(ROOT, 'src/lib/para.ts'), 'utf8')).toMatch(/if \(REMOTE && sube !== storedShop\(\)\) return;\s*const profil = ekranProfili\(boot\.profil, sube\);\s*paraAyarla\(profil\);\s*vergiAyarla\(profil\);/);
    // Sunucu para ayarıyla aynı anda kurar (açılışta ve profil uygulanınca)
    expect(readFileSync(join(ROOT, 'server/lib/para.ts'), 'utf8')).toMatch(/paraAyarla\(profil\);\s*vergiAyarla\(profil\);/);
  });
});

// ─── Kenya kasası ─────────────────────────────────────────────────────────────────────────────────

const SECRET = 'v'.repeat(40);
const KIM = 'sahip@laffogato.test';
let h: Harness;
let kurulum = '';
let categoryId = '';

beforeAll(async () => {
  h = await startApp();
  const { env } = await import('../server/env');
  Object.assign(env, { merkezUrl: 'https://merkez-vergi.test', cloudSecret: SECRET });
  kurulum = (await import('../server/sync/merkez')).identity().id;
  const { updateSettings } = await import('../server/lib/settings');
  updateSettings({ demoMode: false, okcProvider: 'kapali' });
  categoryId = h.boot.categories[0]!.id;
}, 60_000);

afterAll(() => {
  paraAyarla(null);
  vergiAyarla(null);
  h?.cleanup();
});

let seq = 0;
function komut(tur: KomutTuru, veri: unknown, vergi: KomutVergisi = null): KomutKaydi {
  const d = komutDogrula(tur, veri, vergi);
  if (!d.ok) throw new Error(d.hata);
  const base = { id: `k_vergi${String(++seq).padStart(4, '0')}abcdefghijk`, tur: d.tur, veri: d.veri, at: Date.now(), kim: KIM, kurulum, rol: 'sahip' as const };
  return { ...base, ozet: 'Bulutun özeti', imza: createHmac('sha256', SECRET).update(imzaMetni(base)).digest('base64url') };
}

async function uygula(k: KomutKaydi): Promise<KomutSonucu> {
  const { kontrolYaniti } = await import('../server/sync/kontrol');
  await kontrolYaniti({ durumIste: false, komutlar: [k] });
  const { getSyncState } = await import('../server/lib/settings');
  return (getSyncState<KomutSonucu[]>('kontrol.sonuclar') ?? []).find((s) => s.id === k.id)!;
}

async function urunSatiri(id: string) {
  const { db, schema } = await import('../server/db/client');
  const { eq } = await import('drizzle-orm');
  return db.select().from(schema.products).where(eq(schema.products.id, id)).get();
}

const urunEkle = (name: string, price: number, kdvRate: number) => h.call<{ id: string; error: string; code: string }>('patron', 'POST', '/admin/products', { categoryId, name, price, kdvRate });

let eskiUrunId = '';

describe('Türkiye kasası (profil varsayılan): Uzaktan komutunu kasa da aynı listeyle kabul eder', () => {
  it('Türkiye\'de %20\'li yerel ürün açılır (Kenya profilinden önce; aşağıda çekmeceden düzenlenir)', async () => {
    const r = await urunEkle('Etkinlik ücreti', 30000, 20);
    expect(r.status).toBe(200);
    eskiUrunId = r.json.id;
  });


  it('%20 ve %0 ürün Uzaktan\'dan yazılır; kasanın profil denetimi hiçbir komutu reddetmez', async () => {
    const r = await uygula(komut('urun.ekle', { ad: 'Uzaktan TR', kategori: categoryId, fiyat: 25000, kdv: 20, gruplar: [] }));
    expect(r.durum).toBe('uygulandi');
    const boot = await h.acilis<BootstrapDTO>('kasa');
    const p = boot.products.find((x) => x.name === 'Uzaktan TR')!;
    expect(p.kdvRate).toBe(20);
    expect((await uygula(komut('urun.duzenle', { id: p.id, kdv: 0 }))).durum).toBe('uygulandi');
    expect((await urunSatiri(p.id))!.kdvRate).toBe(0);
  });
});

describe('Kenya profili (B %16, C %0, A muaf)', () => {
  beforeAll(async () => {
    const { profilHaber } = await import('../server/sync/panel-profil');
    expect(profilHaber(KE)).toBe('uygulandi');
  });

  it('açılış verisi profilin vergi bölümünü taşır: kasa ekranı sunucuyla aynı listeyi kurar (%16, %0; yeni ürün %16)', async () => {
    const boot = await h.acilis<BootstrapDTO>('kasa');
    expect(boot.profil?.vergi).toEqual(KE_VERGI);
    // Ekranın kurduğu liste (src/lib/para.ts paraProfiliniKur → vergiAyarla(boot.profil)); sunucu sürecinde de aynı
    expect(vergiOranlari(boot.profil, 'urun')).toEqual([16, 0]);
    expect(varsayilanVergiOrani(boot.profil)).toBe(16);
    expect([etkinVergiOranlari('urun'), etkinVarsayilanVergiOrani()]).toEqual([[16, 0], 16]);
  });

  it('ürün yazımı: %16 ve %0 kabul; %10, %20, %1 "KDV 16 ya da 0 olmalı" ile reddedilir (ekleme ve düzenleme)', async () => {
    const a = await urunEkle('Kikoy Throw', 526000, 16);
    expect(a.status).toBe(200);
    expect((await urunEkle('Unga', 21700, 0)).status).toBe(200);
    for (const kdvRate of [10, 20, 1, 8]) {
      const r = await urunEkle(`Ret ${kdvRate}`, 5000, kdvRate);
      expect([kdvRate, r.status, r.json.error]).toEqual([kdvRate, 422, 'Geçersiz alan: kdvRate (KDV 16 ya da 0 olmalı)']);
    }
    const p = await h.call<{ error: string }>('patron', 'PATCH', `/admin/products/${a.json.id}`, { kdvRate: 10 });
    expect([p.status, p.json.error]).toEqual([422, 'Geçersiz alan: kdvRate (KDV 16 ya da 0 olmalı)']);
    expect((await urunSatiri(a.json.id))!.kdvRate).toBe(16);
  });

  it('profilden önce açılmış %20\'li yerel ürün: çekmecenin gövdesiyle (KDV değişmedi, gönderilmez) yalnız rengi değişir; %10\'a çevirmek reddedilir', async () => {
    const eski = await urunSatiri(eskiUrunId);
    expect(eski!.kdvRate).toBe(20);
    const r = await h.call('patron', 'PATCH', `/admin/products/${eskiUrunId}`, { categoryId: eski!.categoryId, name: eski!.name, price: eski!.price, priceL: null, isService: false, color: '#123456' });
    expect(r.status).toBe(200);
    expect(await urunSatiri(eskiUrunId)).toMatchObject({ color: '#123456', kdvRate: 20 });
    const red = await h.call<{ error: string }>('patron', 'PATCH', `/admin/products/${eskiUrunId}`, { kdvRate: 10, color: '#654321' });
    expect([red.status, red.json.error]).toEqual([422, 'Geçersiz alan: kdvRate (KDV 16 ya da 0 olmalı)']);
    expect(await urunSatiri(eskiUrunId)).toMatchObject({ color: '#123456', kdvRate: 20 });
    // %16'ya çevirmek geçer
    expect((await h.call('patron', 'PATCH', `/admin/products/${eskiUrunId}`, { kdvRate: 16 })).status).toBe(200);
    expect((await urunSatiri(eskiUrunId))!.kdvRate).toBe(16);
  });

  it('panel menüsü: %16 ve %0 kalem kabul; %10, %1, %20 kalem "KDV oranı geçersiz (oran)" nedeniyle atlanır', async () => {
    const { panelMenuOku } = await import('../server/sync/panel-menu');
    const oranlar = [16, 0, 10, 1, 20];
    const r = panelMenuOku(
      { version: 1, sube: 'marina', kaynak: 'panel', isaret: '2.1', complete: true, categories: [{ key: 'pc-14', name: 'Textiles' }], items: oranlar.map((kdv, i) => kalem(String(500 + i), `Rate ${kdv}`, 526000, { kdv })) },
      'marina',
    );
    if (!r.ok) throw new Error(r.hata);
    expect(r.liste.items.map((i) => [i.id, i.kdv])).toEqual([
      ['500', 16],
      ['501', 0],
    ]);
    expect(r.liste.atlanan).toEqual([
      { id: '502', ad: 'Rate 10', neden: 'KDV oranı geçersiz (10)' },
      { id: '503', ad: 'Rate 1', neden: 'KDV oranı geçersiz (1)' },
      { id: '504', ad: 'Rate 20', neden: 'KDV oranı geçersiz (20)' },
    ]);
  });

  it('Uzaktan komutu: Türkiye listesiyle gelen %10 kasada profille reddedilir, ürün yazılmaz; %0 kodla uygulanır', async () => {
    const boot = await h.acilis<BootstrapDTO>('kasa');
    const kikoy = boot.products.find((p) => p.name === 'Kikoy Throw')!;
    const ekle = await uygula(komut('urun.ekle', { ad: 'Kanga', kategori: categoryId, fiyat: 150000, kdv: 10, gruplar: [] }));
    expect([ekle.durum, ekle.mesaj]).toEqual(['reddedildi', 'KDV 16 ya da 0 olmalı']);
    expect((await h.acilis<BootstrapDTO>('kasa')).products.some((p) => p.name === 'Kanga')).toBe(false);
    const duzenle = await uygula(komut('urun.duzenle', { id: kikoy.id, kdv: 20 }));
    expect([duzenle.durum, duzenle.mesaj]).toEqual(['reddedildi', 'KDV 16 ya da 0 olmalı']);
    expect((await urunSatiri(kikoy.id))!.kdvRate).toBe(16);
    // Ret denetim kaydına düşer
    const { db, schema } = await import('../server/db/client');
    const red = db.select().from(schema.auditLog).all().filter((a) => a.action === 'uzaktan.red' && a.entityId === duzenle.id);
    expect(red.at(-1)?.message).toMatch(/Neden: KDV 16 ya da 0 olmalı/);
    // Uzaktan'ın listesinde de olan %0 kasada da geçer; profilde %0'ı iki kod (C, A) paylaştığından kodla (KS23 inceleme
    // düzeltmesi: kodsuz %0 reddedilir, muaf ürün sessizce sıfır oranlı yazılmaz)
    const kodsuz = await uygula(komut('urun.ekle', { ad: 'Sukuma', kategori: categoryId, fiyat: 15000, kdv: 0, gruplar: [] }));
    expect([kodsuz.durum, kodsuz.mesaj]).toEqual(['reddedildi', '%0 oranında birden çok vergi kodu var (C, A); hangi vergi kodu olduğunu seçin']);
    const sifir = await uygula(komut('urun.ekle', { ad: 'Sukuma', kategori: categoryId, fiyat: 15000, kdv: 0, gruplar: [], kod: 'C' }, 'kasa'));
    expect(sifir.durum).toBe('uygulandi');
    expect((await h.acilis<BootstrapDTO>('kasa')).products.find((p) => p.name === 'Sukuma')?.kdvRate).toBe(0);
  });

  it('kalemde oran satışta donar; Z\'de ve fişte %16 ile %0 ayrı satır, matrah + vergi = toplam (tam şilin)', async () => {
    let boot = await h.acilis<BootstrapDTO>('kasa');
    const urun = (ad: string) => boot.products.find((p) => p.name === ad)!;
    const { db, schema } = await import('../server/db/client');
    const { isNull } = await import('drizzle-orm');
    await h.ok('kasa', 'POST', '/cash/day/open', { openingCash: 500000 });
    const gun = db.select().from(schema.businessDays).where(isNull(schema.businessDays.closedAt)).get()!;
    let o = await h.ok<OrderDTO>('mudur', 'POST', '/orders', { type: 'tezgah' });
    o = await h.ok<OrderDTO>('mudur', 'POST', `/orders/${o.id}/items`, {
      items: [
        { productId: urun('Kikoy Throw').id, qty: 3 },
        { productId: urun('Unga').id, qty: 7 },
      ],
    });
    // Ürünün oranı sonra değişir: eklenmiş kalem %16'da kalır, sonra eklenen yeni oranla gelir
    await h.ok('patron', 'PATCH', `/admin/products/${urun('Kikoy Throw').id}`, { kdvRate: 0 });
    o = await h.ok<OrderDTO>('mudur', 'POST', `/orders/${o.id}/items`, { items: [{ productId: urun('Kikoy Throw').id, qty: 1 }] });
    expect(o.items.filter((i) => i.productId === urun('Kikoy Throw').id).map((i) => [i.qty, i.kdvRate])).toEqual([
      [3, 16],
      [1, 0],
    ]);
    await h.ok('patron', 'PATCH', `/admin/products/${urun('Kikoy Throw').id}`, { kdvRate: 16 });
    o = await h.ok<OrderDTO>('mudur', 'GET', `/orders/${o.id}`);
    expect(o.items.find((i) => i.qty === 1 && i.productId === urun('Kikoy Throw').id)?.kdvRate).toBe(0);
    // Yüzde indirim tam şiline yuvarlanır; adisyonun KDV dökümü oran başına
    o = await h.ok<OrderDTO>('mudur', 'POST', `/orders/${o.id}/discount`, { type: 'percent', value: 7, reason: 'Müdavim' });
    expect(o.total % 100).toBe(0);
    expect(o.totals.kdv.map((r) => r.rate)).toEqual([0, 16]);
    for (const r of o.totals.kdv) expect([r.rate, r.base + r.kdv]).toEqual([r.rate, r.gross]);
    expect(o.totals.kdv.reduce((a, r) => a + r.gross, 0)).toBe(o.total);
    expect(o.totals.kdv.find((r) => r.rate === 0)!.kdv).toBe(0);

    // Fiş: oran başına satır, etiket şubenin dilinde (Kenya: İngilizce; KP-19)
    boot = await h.acilis<BootstrapDTO>('mudur');
    const PRINT = '../src/lib/print';
    const { BillReceipt, ZReceipt } = (await import(/* @vite-ignore */ PRINT)) as { BillReceipt: FC<Record<string, unknown>>; ZReceipt: FC<Record<string, unknown>> };
    // Mağazanın hazır fişinde KDV dökümü kapalıdır (0.87.0; tests/magaza-fisi-ayari.test.ts): satırlar ayar açıkken denenir
    const fis = renderToStaticMarkup(createElement(BillReceipt, { order: o, boot: { ...boot, settings: { ...boot.settings, receiptVat: true } }, sizeLabel: (s: string) => s }));
    expect(fis).toMatch(/VAT B 16% \/ [\d,]+\.\d\d/);
    expect(fis).toMatch(/VAT C 0% \/ [\d,]+\.\d\d/);

    await h.ok('mudur', 'POST', `/orders/${o.id}/payments`, { methodId: boot.paymentMethods.find((m) => m.name === 'Nakit')!.id, amount: o.total });
    await h.ok('mudur', 'POST', '/cash/day/close', { countedCash: null });
    const z = await h.ok<{ day: { date: string; zNo: number; closedAt: number | null }; summary: ZSummary }>('patron', 'GET', `/cash/days/${gun.id}`);
    expect(z.summary.kdv.map((r) => r.rate)).toEqual([0, 16]);
    for (const r of z.summary.kdv) {
      expect([r.rate, r.base + r.kdv]).toEqual([r.rate, r.gross]);
      expect(r.gross % 100).toBe(0);
    }
    expect(z.summary.kdv.reduce((a, r) => a + r.gross, 0)).toBe(z.summary.netSales);
    expect(z.summary.netSales).toBe(o.total);
    const zFis = renderToStaticMarkup(createElement(ZReceipt, { boot, date: z.day.date, zNo: z.day.zNo, s: z.summary, closedAt: z.day.closedAt }));
    expect(zFis).toMatch(/VAT B 16% \/ [\d,]+\.\d\d/);
    expect(zFis).toMatch(/VAT C 0% \/ [\d,]+\.\d\d/);
  });
});
