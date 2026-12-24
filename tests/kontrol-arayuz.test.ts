import { webcrypto } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  GUN_SONU_OMRU_MS,
  KASA_URUNU_YALNIZ_SAHIP,
  KOMUT_TURLERI,
  komutDogrula,
  komutOzeti,
  KONTROL_SURUM,
  type KomutTuru,
  type KomutVerileri,
  type KontrolDurumu,
  type KontrolGecmisi,
  type KontrolPaneli,
  UYE_ROLLERI,
  type UyeRolu,
  uyeYapabilir,
} from '../shared/kontrol';
import { tr as TR_SOZLUK } from '../shared/dil/tr';
import { ALL_PERMISSIONS, PERMISSION_GROUPS, type Permission, ROLE_DEFAULTS, ROLES } from '../shared/permissions';
import { PROFIL_EK_YETKILERI } from '../shared/profil-ekranlari';
import type { BootstrapDTO } from '../shared/types';
import { tr } from '@shared/dil';
import { KONTROL_HIZLI_MS, KONTROL_YAVAS_MS, komutGonder, kontrolYoklamaMs, pinSifrele, SIFRELEME_YOK } from '../src/lib/kontrol';
import {
  adHatasi,
  bekleyenHaritasi,
  bekleyenNotu,
  donusKasaAdi,
  boyUyarisi,
  fiyatGirdisi,
  gecisMetni,
  genelNeden,
  geriAlKarari,
  gizliUrunIsleri,
  gorulmeMetni,
  gunSonuNedeni,
  kapanisNedenleri,
  acilisNedeni,
  hedefBulucu,
  iptalNedeni,
  islemNedeni,
  kasaCevrimici,
  kasaUrunleri,
  kasaUrunuBekleyen,
  kasaUrunuIsleri,
  kasaUrunuUygulanan,
  kimEtiketi,
  menuPaylasilan,
  niyetKilidi,
  ozetAdi,
  PAYLASILAN_NOTU,
  paylasilanIsler,
  pinGirdisi,
  pinHatasi,
  rolYetkiGorunumu,
  satisGorunumu,
  satisTabani,
  secenekGruplari,
  secenekOzetAdi,
  sekmeler,
  sekmeSec,
  siraMetni,
  sonGirisMetni,
  sonNiyet,
  sonNiyetKomutu,
  urunDuzenlemesi,
  urunSatirlari,
  uygulananHaritasi,
  uzaktanMenuMetinleri,
} from '../src/pages/kontrol/yardimci';

/** Uzaktan yönetim ekranı (src/pages/kontrol, src/lib/kontrol.ts): saf yardımcılar, PIN şifrelemesi ve bağlantılar */
const root = join(__dirname, '..');
const read = (p: string) => readFileSync(join(root, p), 'utf8');

const DURUM: KontrolDurumu = {
  v: KONTROL_SURUM,
  at: 1_000,
  acik: true,
  turler: [...KOMUT_TURLERI],
  anahtar: 'MIIBIjANBgkq',
  personel: [
    { id: 'u1', ad: 'Ayşe', rol: 'garson', renk: '#3f6b8a', aktif: true, indirim: 10, sonGiris: null },
    { id: 'u2', ad: 'Ali', rol: 'kasiyer', renk: '#5e8f45', aktif: true, indirim: 15, sonGiris: 5_000 },
    { id: 'u3', ad: 'Ali Rıza', rol: 'patron', renk: '#1e4031', aktif: true, indirim: 100, sonGiris: 9_000 },
  ],
  roller: [],
  servisModu: 'masa',
};
const panel = (rol: UyeRolu, over: Partial<KontrolPaneli> = {}): Pick<KontrolPaneli, 'ben' | 'durum' | 'demo'> => ({ ben: { eposta: 'uye@ornek.test', rol }, durum: DURUM, demo: false, ...over });

/** Buluttaki özet (shared/kontrol.ts komutOzeti): ürün ve seçenekte istekteki ad, personelde kasanın bildirdiği ad */
const ADLAR = { personel: { u1: 'Ayşe', u2: 'Ali', u3: 'Ali Rıza' }, urun: { p1: 'Latte', p2: 'Mocha' }, secenek: { o1: secenekOzetAdi('Yulaf sütü', 'Süt') } };
let seq = 0;
function islem<T extends KomutTuru>(tur: T, veri: KomutVerileri[T], over: Partial<KontrolGecmisi> = {}): KontrolGecmisi {
  seq += 1;
  return { id: `k_${String(seq).padStart(16, '0')}`, tur, ozet: komutOzeti(tur, veri, ADLAR), kim: 'uye@ornek.test', at: seq, durum: 'bekliyor', mesaj: null, bitti: null, ...over };
}
const bul = hedefBulucu({
  personel: DURUM.personel.map((k) => ({ id: k.id, ad: k.ad })),
  urun: [
    { id: 'p1', ad: 'Latte' },
    { id: 'p2', ad: 'Mocha' },
  ],
  secenek: [{ id: 'o1', ad: secenekOzetAdi('Yulaf sütü', 'Süt') }],
});

describe('sekmeler', () => {
  it('Erişim (panele kim girer) yalnız sahipte; bilinmeyen sekme Ekip', () => {
    expect(sekmeler('sahip')).toEqual(['ekip', 'roller', 'menu', 'kasa', 'erisim', 'gecmis', 'hesap']);
    for (const rol of ['yonetici', 'izleyici', undefined] as const) expect(sekmeler(rol)).not.toContain('erisim');
    expect(sekmeSec('erisim', 'sahip')).toBe('erisim');
    expect(sekmeSec('erisim', 'yonetici')).toBe('ekip');
    expect(sekmeSec('gecmis', 'izleyici')).toBe('gecmis');
    expect(sekmeSec(null, 'sahip')).toBe('ekip');
    expect(sekmeSec('<script>', 'sahip')).toBe('ekip');
  });
});

describe('PIN ve ad denetimi', () => {
  it('PIN 4-6 rakam, tekrarıyla aynı', () => {
    expect(pinHatasi('', '').pin).toMatch(/gerekli/);
    expect(pinHatasi('123', '123').pin).toMatch(/4–6 rakam/);
    expect(pinHatasi('1234567', '1234567').pin).toMatch(/4–6 rakam/);
    expect(pinHatasi('12a4', '12a4').pin).toMatch(/4–6 rakam/);
    expect(pinHatasi('4829', '').tekrar).toMatch(/bir kez daha/);
    expect(pinHatasi('4829', '4828').tekrar).toBe('İki PIN aynı değil');
    expect(pinHatasi('4829', '4829')).toEqual({ pin: null, tekrar: null });
    expect(pinHatasi('482915', '482915')).toEqual({ pin: null, tekrar: null });
  });
  it('alan yalnız rakam alır, en çok 6', () => {
    expect(pinGirdisi('12 3a4-5678')).toBe('123456');
    expect(pinGirdisi('٣')).toBe('');
  });
  it('ad 1-40 karakter, boşluklar teke iner (kasanın kuralı)', () => {
    expect(adHatasi('   ')).toBe('Ad gerekli');
    expect(adHatasi('a'.repeat(41))).toMatch(/40/);
    expect(adHatasi(`  Ayşe   ${'b'.repeat(30)}  `)).toBeNull();
  });
});

describe('rol kapısı (düğme kapanır, nedeni yazılır)', () => {
  it('örnek görünüm, yalnız görür, kasa güncel değil, kapalı ve yeni sürüm bütün işlemleri kapatır', () => {
    expect(genelNeden(panel('sahip'))).toBeNull();
    expect(islemNedeni(panel('sahip', { demo: true }), 'urun.satis')).toMatch(/^Örnek görünüm/);
    expect(islemNedeni(panel('izleyici'), 'urun.satis')).toBe('Yalnız görme yetkiniz var');
    expect(islemNedeni(panel('sahip', { durum: null }), 'urun.satis')).toBe('Kasa güncel değil');
    // Bozuk ya da eski özetle komut gönderilmez (durumGecerli)
    expect(islemNedeni(panel('sahip', { durum: { ...DURUM, anahtar: undefined } as unknown as KontrolDurumu }), 'urun.satis')).toBe('Kasa güncel değil');
    expect(islemNedeni(panel('sahip', { durum: { ...DURUM, acik: false } }), 'urun.satis')).toBe('Kasada uzaktan yönetim kapalı');
    expect(islemNedeni(panel('sahip', { durum: { ...DURUM, v: KONTROL_SURUM + 1 } }), 'urun.satis')).toMatch(/yenileyin/);
  });
  it('kasa hiç bağlanmadıysa "güncel değil" denmez; güncelleme önerisi yalnız sahibe Merkez’le', () => {
    expect(genelNeden({ ...panel('sahip', { durum: null }), kasa: null })).toBe('Kasa henüz bağlanmadı');
    expect(genelNeden({ ...panel('sahip', { durum: null }), kasa: { sonGorulme: 1, surum: '0.3.0', build: null, gunAcik: true } })).toBe('Kasa güncel değil');
    expect(islemNedeni(panel('sahip', { durum: { ...DURUM, turler: ['urun.satis'] } }), 'ayar.servis')).toMatch(/Merkez/);
    expect(islemNedeni(panel('yonetici', { durum: { ...DURUM, turler: ['urun.satis'] } }), 'ayar.servis')).toMatch(/panelin sahibine/);
  });
  it('kasanın bilmediği işlem ve PIN anahtarı yoksa PIN işlemleri kapalı', () => {
    expect(islemNedeni(panel('sahip', { durum: { ...DURUM, turler: ['urun.satis'] } }), 'ayar.servis')).toMatch(/Merkez/);
    expect(islemNedeni(panel('sahip', { durum: { ...DURUM, anahtar: '' } }), 'personel.pin')).toMatch(/PIN anahtarı/);
    expect(islemNedeni(panel('sahip', { durum: { ...DURUM, anahtar: '' } }), 'personel.duzenle', ['garson'])).toBeNull();
  });
  it('yönetici patron hesabına ve rol yetkilerine dokunamaz; sahip her şeyi yapar', () => {
    expect(islemNedeni(panel('yonetici'), 'rol.yetki')).toBe('Rol yetkilerini yalnız sahip değiştirir');
    expect(islemNedeni(panel('yonetici'), 'personel.duzenle', ['patron'])).toBe('Patron hesabına yalnız sahip dokunur');
    expect(islemNedeni(panel('yonetici'), 'personel.pin', ['patron'])).toBe('Patron hesabına yalnız sahip dokunur');
    expect(islemNedeni(panel('yonetici'), 'personel.duzenle', ['garson', 'patron'])).toBe('Patron hesabına yalnız sahip dokunur');
    expect(islemNedeni(panel('yonetici'), 'personel.duzenle', ['garson', 'kasiyer'])).toBeNull();
    expect(islemNedeni(panel('yonetici'), 'secenek.satis')).toBeNull();
    expect(islemNedeni(panel('sahip'), 'rol.yetki')).toBeNull();
    expect(islemNedeni(panel('sahip'), 'personel.pin', ['patron'])).toBeNull();
    // Gün sonu: bulut ve kasanın nedeniyle aynı ("patron hesabı" değil)
    expect(islemNedeni(panel('yonetici'), 'gun.sonu')).toBe('Gün sonunu uzaktan yalnız sahip alır');
    expect(islemNedeni(panel('sahip'), 'gun.sonu')).toBeNull();
  });
  it('gün sonu yalnız kasa bağlıyken ve sırada gün sonu yokken; işlemin nedeni önce gelir', () => {
    const now = 10 * 86_400_000;
    const kasa = (sonGorulme: number | null) => ({ sonGorulme, surum: '1.0.0', build: null, gunAcik: true });
    const sahip = { ...panel('sahip'), kasa: kasa(now - 2 * 60_000), bekleyen: [] };
    expect(gunSonuNedeni(sahip, now)).toBeNull();
    expect(gunSonuNedeni({ ...sahip, kasa: kasa(now - 11 * 60_000) }, now)).toBe('Kasa çevrimdışı: gün sonu yalnız kasa bağlıyken uzaktan alınır');
    expect(gunSonuNedeni({ ...sahip, kasa: kasa(null) }, now)).toMatch(/^Kasa çevrimdışı/);
    expect(gunSonuNedeni({ ...sahip, bekleyen: [islem('gun.sonu', { not: '' })] }, now)).toMatch(/^Gün sonu isteği sırada/);
    // Başka bekleyen işlem gün sonunu kapatmaz
    expect(gunSonuNedeni({ ...sahip, bekleyen: [islem('ayar.servis', { mod: 'self' })] }, now)).toBeNull();
    expect(gunSonuNedeni({ ...sahip, ...panel('yonetici') }, now)).toBe('Gün sonunu uzaktan yalnız sahip alır');
    expect(gunSonuNedeni({ ...sahip, demo: true }, now)).toMatch(/^Örnek görünüm/);
  });
  it('KASA-24S: kapanış kartı ve açılış kartı yalnız kasa işlemi bildirirse; otomatik gün sonu yalnız sahip; açılış gün açıkken ve kasa bağlıyken', () => {
    const now = 10 * 86_400_000;
    const kasa = (sonGorulme: number | null) => ({ sonGorulme, surum: '1.0.0', build: null, gunAcik: true });
    const YENI: KontrolDurumu = { ...DURUM, kapanis: { saat: '01:00', otomatik: false, otomatikSaat: 6 }, gun: { id: 'g1', z: 5, acilis: 150_000, acan: 'Ali' } };
    const p = (rol: UyeRolu, durum: KontrolDurumu = YENI) => ({ ...panel(rol, { durum }), kasa: kasa(now - 60_000), bekleyen: [] as KontrolGecmisi[] });
    expect(kapanisNedenleri(p('sahip'))).toEqual({ kapanis: null, otomatik: null });
    expect(kapanisNedenleri(p('yonetici'))).toEqual({ kapanis: null, otomatik: 'Otomatik gün sonunu uzaktan yalnız sahip değiştirir' });
    expect(kapanisNedenleri(p('izleyici'))).toEqual({ kapanis: 'Yalnız görme yetkiniz var', otomatik: 'Yalnız görme yetkiniz var' });
    expect(acilisNedeni(p('sahip'), now)).toEqual({ neden: null });
    expect(acilisNedeni(p('yonetici'), now)).toEqual({ neden: null });
    expect(acilisNedeni(p('izleyici'), now)!.neden).toBe('Yalnız görme yetkiniz var');
    expect(acilisNedeni(p('sahip', { ...YENI, gun: null }), now)!.neden).toMatch(/^Kasada gün kapalı/);
    expect(acilisNedeni({ ...p('sahip'), kasa: kasa(now - 11 * 60_000) }, now)!.neden).toMatch(/^Kasa çevrimdışı/);
    expect(acilisNedeni({ ...p('sahip'), bekleyen: [islem('gun.acilis', { gun: 'g1', eski: 150_000, yeni: 15_000, neden: 'x' })] }, now)!.neden).toMatch(/sırada/);
    // Eski kasa: türü bildirmiyor ya da özette alan yok → kart hiç görünmez
    const eski = { ...DURUM, turler: KOMUT_TURLERI.filter((t) => t !== 'ayar.kapanis' && t !== 'gun.acilis') };
    expect(kapanisNedenleri(p('sahip', { ...eski, kapanis: YENI.kapanis }))).toBeNull();
    expect(acilisNedeni(p('sahip', { ...eski, gun: YENI.gun }), now)).toBeNull();
    expect(kapanisNedenleri(p('sahip', DURUM))).toBeNull();
    expect(acilisNedeni(p('sahip', DURUM), now)).toBeNull();
    expect(siraMetni('gun.acilis', false).metin).toContain('30 dakika');
  });
  it('sıraya alındı duyurusu: kasa çevrimdışıyken gün sonunun süresi 30 dakika, öteki işlemlerin 24 saat', () => {
    expect(siraMetni('gun.sonu', true)).toEqual({ ton: 'ok', metin: 'Sıraya alındı; kasa en geç 5 dakikada uygular' });
    expect(siraMetni('gun.sonu', false)).toEqual({ ton: 'warn', metin: `Sıraya alındı. Kasa şu an çevrimdışı: gün sonu ancak kasa ${GUN_SONU_OMRU_MS / 60_000} dakika içinde bağlanırsa alınır` });
    expect(siraMetni('gun.sonu', false).metin).toContain('30 dakika');
    expect(siraMetni('ayar.servis', false)).toEqual({ ton: 'warn', metin: 'Sıraya alındı. Kasa şu an çevrimdışı: açılınca uygulanır; 24 saat içinde ulaşmazsa uygulanmaz' });
  });
  it('önceki sürüme dönüşün onayı şubeyi adıyla söyler (Tuzla ve Marina aynı panelde)', () => {
    expect(donusKasaAdi('Tuzla Marina', '0.5.0')).toBe('Tuzla Marina kasası (0.5.0)');
    expect(donusKasaAdi('Tuzla Köşk', null)).toBe('Tuzla Köşk kasası (sürüm bilinmiyor)');
    expect(donusKasaAdi('  ', '0.5.0')).toBe('Bu şubenin kasası (0.5.0)');
    expect(donusKasaAdi(undefined, undefined, false)).toBe('Bu şubenin kasası');
    // Sekme şubenin adını alır (KontrolPage'in kasa kartındaki etiketi) ve ortak Sürüm bölümüne verir; bölüm onaya verir
    // (Merkez'in dükkân penceresi de aynı bölümü dükkânın adıyla kullanır)
    const sekme = readFileSync(join(__dirname, '../src/pages/kontrol/KasaSekmesi.tsx'), 'utf8');
    expect(sekme).toMatch(/<SurumBolumu kap="kart" .*dukkan=\{dukkan\} \/>/);
    const bolum = readFileSync(join(__dirname, '../src/pages/kontrol/SurumBolumu.tsx'), 'utf8');
    expect(bolum).toMatch(/const kasaAdi = \(\) => donusKasaAdi\(dukkan,/);
    // Sürüm onayları hesabın dilinde, seçilmediyse Türkçe (KS34; tests/uzaktan-hesap-dili.test.ts)
    expect(bolum).toContain('const dil = useHesapDili();');
    expect(bolum).toMatch(/donusOnayi\(s, kasaAdi\(\), dil\)/);
    expect(bolum).toMatch(/kalmaOnayi\(s, kasaAdi\(\), dil\)/);
    expect(readFileSync(join(__dirname, '../src/pages/kontrol/KontrolPage.tsx'), 'utf8')).toMatch(/geriAl, dukkan \}/);
  });
  it('arayüz bulutun kuralından gevşek değil: açık düğme her zaman uyeYapabilir', () => {
    for (const rol of UYE_ROLLERI)
      for (const tur of KOMUT_TURLERI)
        for (const hedef of [undefined, ...ROLES]) {
          if (islemNedeni(panel(rol), tur, [hedef]) === null) expect(uyeYapabilir(rol, tur, [hedef]), `${rol} ${tur} ${hedef}`).toBe(true);
        }
  });
  it('iptal kasanın durumundan bağımsız; örnek görünüm ve yalnız görür iptal edemez, başkasınınkini yalnız sahip', () => {
    expect(iptalNedeni({ ben: { eposta: null, rol: 'sahip' }, demo: false })).toBeNull();
    expect(iptalNedeni({ ben: { eposta: 'a@b.co', rol: 'yonetici' } })).toBeNull();
    expect(iptalNedeni({ ben: { eposta: 'a@b.co', rol: 'izleyici' } })).toBeTruthy();
    expect(iptalNedeni({ ben: { eposta: null, rol: 'sahip' }, demo: true })).toBeTruthy();
    expect(iptalNedeni({ ben: { eposta: 'a@b.co', rol: 'yonetici' } }, { kim: 'a@b.co' })).toBeNull();
    expect(iptalNedeni({ ben: { eposta: 'a@b.co', rol: 'yonetici' } }, { kim: 'sahip@b.co' })).toMatch(/yalnız sahip/);
    expect(iptalNedeni({ ben: { eposta: 'a@b.co', rol: 'yonetici' } }, { kim: 'parola' })).toMatch(/yalnız sahip/);
    expect(iptalNedeni({ ben: { eposta: null, rol: 'sahip' } }, { kim: 'a@b.co' })).toBeNull();
  });
});

describe('bekleyen işlemin satırı (özetten)', () => {
  it('her tür kendi satırına bağlanır', () => {
    expect(bul(islem('urun.satis', { id: 'p1', satista: false }))).toEqual([{ anahtar: 'urun:p1', satista: false }]);
    expect(bul(islem('urun.satis', { id: 'p2', satista: true }))).toEqual([{ anahtar: 'urun:p2', satista: true }]);
    expect(bul(islem('secenek.satis', { id: 'o1', satista: false }))).toEqual([{ anahtar: 'secenek:o1', satista: false }]);
    expect(bul(islem('personel.pin', { id: 'u1', pin: 'x' }))).toEqual([{ anahtar: 'personel:u1' }]);
    expect(bul(islem('personel.duzenle', { id: 'u2', rol: 'garson', aktif: false }))).toEqual([{ anahtar: 'personel:u2' }]);
    expect(bul(islem('personel.duzenle', { id: 'u3', ad: 'Ali R.' }))).toEqual([{ anahtar: 'personel:u3' }]);
    expect(bul(islem('rol.yetki', { rol: 'kasiyer', izinler: ['siparis.al'] }))).toEqual([{ anahtar: 'rol:kasiyer' }]);
    expect(bul(islem('ayar.servis', { mod: 'self' }))).toEqual([{ anahtar: 'servis', mod: 'self' }]);
    // Yeni personel henüz satır değil (Ekip'te bekleyen ekleme olarak listelenir)
    expect(bul(islem('personel.ekle', { ad: 'Can', rol: 'garson', pin: 'x' }))).toEqual([]);
  });
  it('uzun ürün adı bulutun kısalttığı adla eşleşir (boşluklar teke, en çok 60 karakter)', () => {
    const uzun = `Ev   yapımı ${'çok '.repeat(20)}limonata`;
    const bul2 = hedefBulucu({ personel: [], urun: [{ id: 'p9', ad: uzun }], secenek: [] });
    const bulutAdi = uzun.trim().replace(/\s+/g, ' ').slice(0, 60);
    expect(ozetAdi(uzun)).toBe(bulutAdi);
    expect(bul2({ tur: 'urun.satis', ozet: komutOzeti('urun.satis', { id: 'p9', satista: false }, { urun: { p9: bulutAdi } }) })).toEqual([{ anahtar: 'urun:p9', satista: false }]);
  });
  it('bilinmeyen ad ve başka bir özet eşleşmez', () => {
    expect(bul({ tur: 'urun.satis', ozet: 'Tükendi: Filtre kahve' })).toEqual([]);
    expect(bul({ tur: 'urun.satis', ozet: komutOzeti('secenek.satis', { id: 'o1', satista: false }, ADLAR) })).toEqual([]);
    expect(bul({ tur: 'personel.pin', ozet: 'PIN değiştir: Veli' })).toEqual([]);
  });
  it('kuyruk sırasıyla: aynı satırın son isteği geçerli', () => {
    const h = bekleyenHaritasi([islem('urun.satis', { id: 'p1', satista: true }, { at: 50 }), islem('urun.satis', { id: 'p1', satista: false }, { at: 10 })], bul);
    expect(h.get('urun:p1')?.map((x) => x.hedef.satista)).toEqual([false, true]);
    expect(satisGorunumu('urun:p1', false, h, new Map())).toEqual({ satista: true, bekliyor: true });
  });
  it('kasada uygulanıp menü özetine yansımamış işlem görünür; yeni özet gelince düşer, reddedilen sayılmaz', () => {
    const gecmis = [
      islem('urun.satis', { id: 'p2', satista: false }, { durum: 'uygulandi', bitti: 200 }),
      islem('urun.satis', { id: 'p1', satista: false }, { durum: 'reddedildi', mesaj: 'Ürün bulunamadı', bitti: 210 }),
      islem('secenek.satis', { id: 'o1', satista: false }, { durum: 'uygulandi', bitti: 90 }),
    ];
    const once = uygulananHaritasi(gecmis, 100, bul);
    expect(satisGorunumu('urun:p2', true, new Map(), once)).toEqual({ satista: false, bekliyor: false });
    expect(satisGorunumu('urun:p1', true, new Map(), once)).toEqual({ satista: true, bekliyor: false });
    expect(satisGorunumu('secenek:o1', true, new Map(), once)).toEqual({ satista: true, bekliyor: false });
    expect(satisGorunumu('urun:p2', true, new Map(), uygulananHaritasi(gecmis, 300, bul))).toEqual({ satista: true, bekliyor: false });
  });
});

describe('son niyet: bekleyen işlem aynı düğmeyle geri alınır (UZ3)', () => {
  // Sahibin bildirdiği hata (1 Ara 2026): Matcha Latte Tükendi yapıldı, kasa kapalıydı; satır "Bekliyor"da kilitlendi
  const tukendi = islem('urun.satis', { id: 'p1', satista: false });
  const h = bekleyenHaritasi([tukendi], bul);
  const isler = h.get('urun:p1');
  const herkes = () => true;

  it('bekleyen yok: yeni istek; aynı yönde tekrar: hiçbir şey', () => {
    expect(sonNiyet(false, true, undefined)).toEqual({ iptal: [], komut: true });
    expect(sonNiyet(true, true, undefined)).toEqual({ iptal: [], komut: false });
    // Bekleyen Tükendi varken yeniden Tükendi: hiçbir şey (görünen zaten Tükendi)
    expect(sonNiyet(false, true, isler)).toEqual({ iptal: [], komut: false });
  });
  it('bekleyen ters yönde: kasaya gitmemiş istek iptal edilir, yeni istek gitmez (satır asıl durumuna döner)', () => {
    expect(satisGorunumu('urun:p1', true, h, new Map())).toEqual({ satista: false, bekliyor: true });
    const karar = sonNiyet(true, satisTabani('urun:p1', true, new Map()), isler, herkes);
    expect(karar).toEqual({ iptal: [tukendi], komut: false });
  });
  it('iptal 409 (kasa almış ya da teslim payında) ya da 404: ters istek kuyruğa girer, son niyet kazanır', () => {
    // İptal edilemeyen Tükendi kuyrukta kalır: kasa onu uygular, ardından Satışa aç
    expect(sonNiyetKomutu(true, true, isler!)).toBe(true);
    // Hepsi iptal edildi: yeni istek yok
    expect(sonNiyetKomutu(true, true, [])).toBe(false);
  });
  it('birbirini götüren istekler birikmez: hepsi çekilir, gerekiyorsa tek istek gider', () => {
    const ac = islem('urun.satis', { id: 'p1', satista: true });
    const iki = bekleyenHaritasi([tukendi, ac], bul).get('urun:p1');
    // Görünen Satışta (son istek); Tükendi istenince ikisi de çekilir, taban Satışta olduğundan tek Tükendi gider
    expect(sonNiyet(false, true, iki, herkes)).toEqual({ iptal: [tukendi, ac], komut: true });
    // Taban Tükendi ise (kasada uygulanmış): ikisi çekilir, istek gerekmez
    expect(sonNiyet(false, false, iki, herkes)).toEqual({ iptal: [tukendi, ac], komut: false });
  });
  it('başkasının isteği (yalnız sahip iptal eder) kuyrukta kalır: yönetici ters istek gönderir', () => {
    const baska = islem('urun.satis', { id: 'p2', satista: false }, { kim: 'baska@ornek.test' });
    const b = bekleyenHaritasi([baska], bul).get('urun:p2');
    const yon = { ben: { eposta: 'uye@ornek.test', rol: 'yonetici' as const }, demo: false };
    const sah = { ben: { eposta: 'sahip@ornek.test', rol: 'sahip' as const }, demo: false };
    expect(sonNiyet(true, true, b, (k) => !iptalNedeni(yon, k))).toEqual({ iptal: [], komut: true });
    expect(sonNiyet(true, true, b, (k) => !iptalNedeni(sah, k))).toEqual({ iptal: [baska], komut: false });
  });
  it('seçenekte ve servis modunda aynı kural', () => {
    const sec = islem('secenek.satis', { id: 'o1', satista: false });
    expect(sonNiyet(true, true, bekleyenHaritasi([sec], bul).get('secenek:o1'), herkes)).toEqual({ iptal: [sec], komut: false });
    const servis = islem('ayar.servis', { mod: 'self' });
    const s = bekleyenHaritasi([servis], bul).get('servis');
    expect(sonNiyet('masa', 'masa', s, herkes)).toEqual({ iptal: [servis], komut: false });
    expect(sonNiyet('self', 'masa', s, herkes)).toEqual({ iptal: [], komut: false });
  });
  it('kilit: işlem kapalıyken yalnız iptal gereken geri alma açık; nedeni döner', () => {
    expect(niyetKilidi(null, { iptal: [], komut: true })).toBeNull();
    expect(niyetKilidi('Kasada uzaktan yönetim kapalı', { iptal: [tukendi], komut: false })).toBeNull();
    expect(niyetKilidi('Kasada uzaktan yönetim kapalı', { iptal: [], komut: true })).toBe('Kasada uzaktan yönetim kapalı');
    expect(niyetKilidi('Örnek görünüm: işlem gönderilmez', { iptal: [], komut: false })).toBe('Örnek görünüm: işlem gönderilmez');
  });
  it('satırın notu: geri alma; kasa çevrimdışıysa 24 saatlik süre ve son anı', () => {
    expect(bekleyenNotu(0, true)).toBe('Dokunarak geri alabilirsiniz');
    const n = bekleyenNotu(Date.UTC(2026, 10, 30, 22, 22), false);
    expect(n).toMatch(/^Dokunarak geri alabilirsiniz\. Kasa çevrimdışı: açılınca uygulanır; .+ sonrasına kalırsa uygulanmaz$/);
    // İstanbul saatiyle bir gün sonra (2 Aralık 01:22)
    expect(n).toContain('02.12.2026');
    expect(n).toContain('01:22');
  });
  it('kasa ürününün ve gizli ürünün bekleyen istekleri satırına bağlanır (Geri al)', () => {
    const liste = [{ id: 'k1', ad: 'Karaoke saati' }];
    const kaldir = { tur: 'urun.kaldir' as const, ozet: komutOzeti('urun.kaldir', { id: 'k1' }, { urun: { k1: 'Karaoke saati' } }) };
    expect([...kasaUrunuIsleri([kaldir], liste)]).toEqual([['k1', [kaldir]]]);
    const goster = { tur: 'urun.gorunum' as const, ozet: komutOzeti('urun.gorunum', { id: 'k1', gorunur: true }, { urun: { k1: 'Karaoke saati' } }) };
    const ac = { tur: 'urun.satis' as const, ozet: komutOzeti('urun.satis', { id: 'k1', satista: true }, { urun: { k1: 'Karaoke saati' } }) };
    const gizle = { tur: 'urun.gorunum' as const, ozet: komutOzeti('urun.gorunum', { id: 'k1', gorunur: false }, { urun: { k1: 'Karaoke saati' } }) };
    expect(gizliUrunIsleri([goster, ac, gizle], liste).get('k1')).toEqual([goster, ac]);
    expect(gizliUrunIsleri([gizle], liste).size).toBe(0);
  });
});

describe('son niyet: aynı adlı satırlar birbirinin isteğini iptal etmez (UZ3 incelemesi)', () => {
  // Geçmiş satırı ürün kimliği taşımaz, istek adla eşlenir: aynı özet adlı iki satır aynı isteği paylaşır
  const boot = {
    categories: [
      { id: 'c1', name: 'Soğuk', sort: 1 },
      { id: 'c2', name: 'Kampanya', sort: 2 },
    ],
    products: [
      { id: 'a', categoryId: 'c1', name: 'Limonata', price: 9000, priceL: null, kdvRate: 10, sort: 0, active: true, hidden: false, isService: false, extSource: null, posName: null },
      { id: 'b', categoryId: 'c2', name: 'Limonata', price: 8000, priceL: null, kdvRate: 10, sort: 0, active: true, hidden: false, isService: false, extSource: null, posName: null },
      { id: 'c', categoryId: 'c1', name: 'Ayran', price: 5000, priceL: null, kdvRate: 10, sort: 1, active: true, hidden: false, isService: false, extSource: null, posName: null },
      { id: 'g', categoryId: 'c1', name: 'Ayran', price: 5000, priceL: null, kdvRate: 10, sort: 2, active: false, hidden: true, isService: false, extSource: null, posName: null },
    ],
  } as unknown as BootstrapDTO;
  const adlar = { urun: { a: 'Limonata', b: 'Limonata', c: 'Ayran', g: 'Ayran' } };
  const iki = hedefBulucu({ personel: [], urun: urunSatirlari(boot).map((u) => ({ id: u.id, ad: u.ad })), secenek: [] });
  const tukendiA: KontrolGecmisi = { id: 'k_a', tur: 'urun.satis', ozet: komutOzeti('urun.satis', { id: 'a', satista: false }, adlar), kim: 'uye@ornek.test', at: 1, durum: 'bekliyor', mesaj: null, bitti: null };
  const sahip = { ben: { eposta: 'uye@ornek.test', rol: 'sahip' as const }, demo: false };

  it('A için Tükendi bekliyorken B\'nin anahtarı A\'nın isteğini iptal etmez; yalnız B için istek gider', () => {
    const h = bekleyenHaritasi([tukendiA], iki);
    // İkisi de "Bekliyor" (temkinli eşleşme), ama istek paylaşılan sayılır
    expect(satisGorunumu('urun:b', true, h, new Map())).toEqual({ satista: false, bekliyor: true });
    const paylasilan = menuPaylasilan(h, [tukendiA], boot);
    expect([...paylasilan]).toEqual(['k_a']);
    const iptalEdilir = (k: KontrolGecmisi) => !iptalNedeni(sahip, k) && !paylasilan.has(k.id);
    // Eski hata: iptal [tukendiA], komut false (A'nın Tükendi'si sessizce iptal olurdu)
    expect(sonNiyet(true, satisTabani('urun:b', true, new Map()), h.get('urun:b'), iptalEdilir)).toEqual({ iptal: [], komut: true });
    // Paylaşılmayan istek eskisi gibi iptal edilir
    const tekil = { ...tukendiA, id: 'k_c', ozet: komutOzeti('urun.satis', { id: 'c', satista: false }, adlar) };
    const h2 = bekleyenHaritasi([tekil], iki);
    expect(menuPaylasilan(h2, [tekil], boot).size).toBe(0);
    expect(sonNiyet(true, true, h2.get('urun:c'), (k) => !menuPaylasilan(h2, [tekil], boot).has(k.id))).toEqual({ iptal: [tekil], komut: false });
    expect(PAYLASILAN_NOTU).toContain('iptal edilmez');
  });
  it('iki ayrı grupta aynı adlı seçenek ("Büyük (Boy)") ve aynı adlı gizli ürünün Geri koy\'u da paylaşılır', () => {
    const ozet = secenekOzetAdi('Büyük', 'Boy');
    const sec = hedefBulucu({ personel: [], urun: [], secenek: [{ id: 'o1', ad: ozet }, { id: 'o2', ad: ozet }] });
    const k: KontrolGecmisi = { ...tukendiA, id: 'k_o', tur: 'secenek.satis', ozet: komutOzeti('secenek.satis', { id: 'o1', satista: false }, { secenek: { o1: ozet } }) };
    expect([...paylasilanIsler([...bekleyenHaritasi([k], sec)].map(([a, isler]) => [a, isler.map((i) => i.komut)] as const))]).toEqual(['k_o']);
    // Gizli "Ayran"ın Geri koy'undaki Satışa aç, görünür "Ayran"ın satırına da düşer
    const ac: KontrolGecmisi = { ...tukendiA, id: 'k_g', ozet: komutOzeti('urun.satis', { id: 'g', satista: true }, adlar) };
    expect([...menuPaylasilan(bekleyenHaritasi([ac], iki), [ac], boot)]).toEqual(['k_g']);
  });
  it('Menüyü düzenle › Geri al: paylaşılan kaldırma iptal edilmez, bu ürün için tersi gider', () => {
    const kaldirA: KontrolGecmisi = { ...tukendiA, id: 'k_k', tur: 'urun.kaldir', ozet: komutOzeti('urun.kaldir', { id: 'a' }, adlar) };
    const isler = kasaUrunuIsleri([kaldirA], kasaUrunleri(boot));
    expect([...isler.keys()].sort()).toEqual(['a', 'b']);
    const paylasilan = menuPaylasilan(new Map(), [kaldirA], boot);
    const tersVar = (k: KontrolGecmisi) => k.tur === 'urun.kaldir';
    expect(geriAlKarari(sahip, isler.get('b')!, { paylasilan, tersVar })).toEqual({ iptal: [], ters: [kaldirA], kilit: null });
    // Paylaşılan düzenlemenin tersi yok: düğme kapanır, nedeni yazılı
    const duzenle: KontrolGecmisi = { ...tukendiA, id: 'k_d', tur: 'urun.duzenle', ozet: komutOzeti('urun.duzenle', { id: 'a', fiyat: 9500 }, adlar) };
    const p2 = menuPaylasilan(new Map(), [duzenle], boot);
    expect(geriAlKarari(sahip, [duzenle], { paylasilan: p2, tersVar }).kilit).toBe('Aynı adlı başka ürünün isteği olabilir: Geçmiş’ten iptal edin');
    // Paylaşılmayan kendi isteği iptal edilir
    expect(geriAlKarari(sahip, [kaldirA], { tersVar })).toEqual({ iptal: [kaldirA], ters: [], kilit: null });
  });
});

describe('Menüyü düzenle › Geri al: kim basar, ne olur (UZ3 incelemesi)', () => {
  const goster: KontrolGecmisi = { id: 'k_1', tur: 'urun.gorunum', ozet: komutOzeti('urun.gorunum', { id: 'g', gorunur: true }, { urun: { g: 'Ayran' } }), kim: 'sahip@ornek.test', at: 1, durum: 'bekliyor', mesaj: null, bitti: null };
  const duzenle: KontrolGecmisi = { ...goster, id: 'k_2', tur: 'urun.duzenle', ozet: komutOzeti('urun.duzenle', { id: 'k', fiyat: 100 }, { urun: { k: 'Karaoke' } }) };
  const kim = (rol: 'sahip' | 'yonetici' | 'izleyici', demo = false) => ({ ben: { eposta: 'uye@ornek.test', rol }, demo });
  const herTers = () => true;

  it('yönetici sahibin Göster isteğine basınca iptal değil ters istek gider (Satışta anahtarıyla tutarlı)', () => {
    expect(geriAlKarari(kim('yonetici'), [goster], { tersVar: herTers })).toEqual({ iptal: [], ters: [goster], kilit: null });
    expect(geriAlKarari(kim('sahip'), [goster], { tersVar: herTers })).toEqual({ iptal: [goster], ters: [], kilit: null });
  });
  it('örnek görünümde ve izleyicide düğme kapalı, nedeni yazılı ("Geri al ile vazgeçebilirsiniz" demez)', () => {
    expect(geriAlKarari(kim('sahip', true), [goster], { tersVar: herTers }).kilit).toBe('Örnek görünüm: işlem gönderilmez');
    expect(geriAlKarari(kim('izleyici'), [goster], { tersVar: herTers }).kilit).toBe('Yalnız görme yetkiniz var');
  });
  it('başkasının düzenlemesinin tersi yok: kapalı ve nedeni; ters istek gitmişse ikincisi birikmez', () => {
    expect(geriAlKarari(kim('yonetici'), [duzenle], { tersVar: (k) => k.tur === 'urun.kaldir' }).kilit).toBe('Başkasının gönderdiği işlemi yalnız sahip iptal eder');
    expect(geriAlKarari(kim('sahip'), [goster], { tersVar: herTers, tersGitti: true })).toEqual({ iptal: [], ters: [], kilit: 'Geri alma isteği gönderildi; kasa ikisini sırayla uygular' });
    // Ters istek gönderilemiyorsa (kasa sürümü) nedeni; iptal gereken geri alma kasanın durumuna bakmaz
    expect(geriAlKarari(kim('yonetici'), [goster], { tersVar: herTers, tersNeden: 'Kasanın sürümü bu işlemi bilmiyor' }).kilit).toBe('Kasanın sürümü bu işlemi bilmiyor');
    expect(geriAlKarari(kim('sahip'), [goster], { tersVar: herTers, tersNeden: 'Kasanın sürümü bu işlemi bilmiyor' }).kilit).toBeNull();
  });
  it('kasa kaldırmayı almışsa Geri al ürünü kaldırmadan önceki satış durumuna döndürür (Tükendi\'yken satışa açmaz)', () => {
    const duzen = read('src/pages/kontrol/MenuDuzeni.tsx');
    expect(duzen).toContain('if (satista) await gonder({ tur: \'urun.satis\'');
    expect(duzen).toContain('kaldirmaTersi({ id: u.id, name: u.ad }, g, u.satista)');
  });
});

describe('menü satırları ve kişiler', () => {
  const boot = {
    categories: [
      { id: 'c2', name: 'Tatlılar', sort: 2 },
      { id: 'c1', name: 'Kahveler', sort: 1 },
    ],
    products: [
      { id: 'p3', categoryId: 'c2', name: 'Tiramisu', shortName: null, sort: 1, active: true, soldOutBy: null, hidden: false, isService: false, optionGroupIds: [] },
      { id: 'p1', categoryId: 'c1', name: 'Latte', shortName: 'Latte', price: 19500, priceL: 21000, sort: 2, active: false, soldOutBy: 'site', hidden: false, isService: false, optionGroupIds: ['g1'] },
      { id: 'p2', categoryId: 'c1', name: 'Americano', shortName: null, sort: 1, active: true, soldOutBy: null, hidden: false, isService: false, optionGroupIds: [] },
      { id: 'p4', categoryId: 'c1', name: 'Gizli', shortName: null, sort: 0, active: true, soldOutBy: null, hidden: true, isService: false, optionGroupIds: ['g2'] },
      { id: 'p5', categoryId: 'c1', name: 'Servis', shortName: null, sort: 0, active: true, soldOutBy: null, hidden: false, isService: true, optionGroupIds: [] },
    ],
    optionGroups: [
      {
        id: 'g1',
        name: 'Süt',
        items: [
          { id: 'o1', name: 'Yulaf sütü', code: null, soldOut: true },
          { id: 'o0', name: 'Hiçbiri', code: 'none', soldOut: false },
        ],
      },
      { id: 'g2', name: 'Yalnız gizli üründe', items: [{ id: 'o9', name: 'X', code: null, soldOut: false }] },
    ],
  } as unknown as BootstrapDTO;
  it('gizli ve hizmet kalemi yok; kategori ve ürün sırasıyla; sitenin kapattığı ayrı', () => {
    expect(urunSatirlari(boot).map((u) => u.id)).toEqual(['p2', 'p1', 'p3']);
    expect(urunSatirlari(boot).find((u) => u.id === 'p1')).toMatchObject({ satista: false, site: true, kategori: 'Kahveler' });
    // Fiyat satırda görünür (uzaktan yönetimde ürünün fiyatı; iki boylu üründe ikisi de)
    expect(urunSatirlari(boot).find((u) => u.id === 'p1')).toMatchObject({ fiyat: 19500, fiyatL: 21000 });
  });
  it('seçenekler satılan ürüne bağlı gruplarda; "hiçbiri" listelenmez; özetteki ad grubun adıyla', () => {
    const g = secenekGruplari(boot);
    expect(g.map((x) => x.id)).toEqual(['g1']);
    expect(g[0].secenekler).toEqual([{ id: 'o1', ad: 'Yulaf sütü', ozetAdi: 'Yulaf sütü (Süt)', satista: false }]);
    expect(g[0].kullanan).toEqual(['Latte']);
  });
  it('kim, son görülme ve çevrimiçi', () => {
    expect(kimEtiketi('parola', null)).toBe('Siz');
    expect(kimEtiketi('parola', 'uye@ornek.test')).toBe('Parolalı giriş');
    expect(kimEtiketi('Uye@Ornek.test', 'uye@ornek.test')).toBe('Siz');
    expect(kimEtiketi('INFO@ornek.test', 'info@ornek.test')).toBe('Siz');
    expect(kimEtiketi('baska@ornek.test', 'uye@ornek.test')).toBe('baska@ornek.test');
    const now = 10 * 86_400_000;
    expect(gorulmeMetni(null, now)).toBe('hiç bağlanmadı');
    expect(gorulmeMetni(now - 20_000, now)).toBe('az önce');
    expect(gorulmeMetni(now - 12 * 60_000, now)).toBe('12 dk önce');
    expect(gorulmeMetni(now - 3 * 3600_000, now)).toBe('3 sa önce');
    expect(gorulmeMetni(now - 3 * 86_400_000, now)).toMatch(/\d{2}\.\d{2}\.\d{4}/);
    expect(kasaCevrimici(now - 6 * 60_000, now)).toBe(true);
    expect(kasaCevrimici(now - 11 * 60_000, now)).toBe(false);
    expect(kasaCevrimici(null, now)).toBe(false);
    // Son giriş saat başına yuvarlı gelir: dakika gösterilmez
    expect(sonGirisMetni(null, now)).toBe('Hiç girmedi');
    expect(sonGirisMetni(now - 46 * 60_000, now)).toBe('Son giriş son bir saat içinde');
    expect(sonGirisMetni(now - 3 * 3600_000 - 10 * 60_000, now)).toBe('Son giriş yaklaşık 3 sa önce');
    expect(sonGirisMetni(now - 3 * 86_400_000, now)).toMatch(/^Son giriş \d{2}\.\d{2}\.\d{4}.* sularında$/);
  });
});

describe('kasa ürünü: düzenle ve kaldır', () => {
  const boot = {
    categories: [
      { id: 'c2', name: 'Etkinlik', sort: 2 },
      { id: 'c1', name: 'Hizmet', sort: 1 },
    ],
    products: [
      { id: 's1', categoryId: 'c1', name: 'Latte', price: 19000, priceL: 21000, kdvRate: 10, sort: 0, active: true, hidden: false, isService: false, extSource: 'laffogato', posName: null },
      { id: 'k2', categoryId: 'c2', name: 'Etkinlik ücreti', price: 0, priceL: null, kdvRate: 20, sort: 1, active: false, hidden: false, isService: true, extSource: null, posName: null },
      { id: 'k1', categoryId: 'c1', name: 'Karaoke saati', price: 40000, priceL: null, kdvRate: 20, sort: 3, active: true, hidden: false, isService: true, extSource: null, posName: null },
      { id: 'k3', categoryId: 'c1', name: 'Yenilebilir bardak', price: 8050, priceL: 9000, kdvRate: 10, sort: 2, active: true, hidden: false, isService: false, extSource: null, posName: 'BARDAK' },
      { id: 'k4', categoryId: 'c1', name: 'Karaoke odası', price: 100000, priceL: null, kdvRate: 20, sort: 0, active: true, hidden: true, isService: true, extSource: null, posName: 'KARAOKE ODASI' },
    ],
  } as unknown as BootstrapDTO;
  const liste = kasaUrunleri(boot);

  it('yalnız sitede olmayan ve kasada görünen ürünler (hizmet dahil); siteden gelen ve gizli yok; kategori ve ürün sırasıyla', () => {
    expect(liste.map((u) => u.id)).toEqual(['k3', 'k1', 'k2']);
    expect(liste[0]).toEqual({ id: 'k3', ad: 'Yenilebilir bardak', kategoriId: 'c1', kategori: 'Hizmet', fiyat: 8050, fiyatL: 9000, kdv: 10, satista: true, hizmet: false, posName: 'BARDAK', istasyonId: null });
    expect(liste.find((u) => u.id === 'k2')).toMatchObject({ satista: false, hizmet: true, kategori: 'Etkinlik' });
  });

  it('bekleyen düzenleme ve kaldırma ürünün satırına (adla) bağlanır; Tükendi isteği ve başka ürün bağlanmaz', () => {
    const adlar = { urun: { k1: 'Karaoke saati', k3: 'Yenilebilir bardak' } };
    const bekleyen = [
      { tur: 'urun.duzenle' as const, ozet: komutOzeti('urun.duzenle', { id: 'k1', fiyat: 45000 }, adlar) },
      { tur: 'urun.kaldir' as const, ozet: komutOzeti('urun.kaldir', { id: 'k3' }, adlar) },
      { tur: 'urun.satis' as const, ozet: komutOzeti('urun.satis', { id: 'k2', satista: true }, { urun: { k2: 'Etkinlik ücreti' } }) },
    ];
    expect([...kasaUrunuBekleyen(bekleyen, liste)].sort()).toEqual(['k1', 'k3']);
    // Ad önekiyle karışmaz ("Karaoke saati" ile "Karaoke saati 2")
    expect([...kasaUrunuBekleyen([{ tur: 'urun.duzenle', ozet: komutOzeti('urun.duzenle', { id: 'x', fiyat: 1 }, { urun: { x: 'Karaoke saati 2' } }) }], liste)]).toEqual([]);
    expect([...kasaUrunuBekleyen([{ tur: 'urun.kaldir', ozet: 'Satıştan kaldır: Karaoke saati 2' }], liste)]).toEqual([]);
  });

  it('form: yalnız değişen alanlar kuruş olarak gider; L boşsa tek boy; hatalar alanın altında', () => {
    const u = liste[0]!;
    const form = { ad: u.ad, kategori: u.kategoriId, fiyat: fiyatGirdisi(u.fiyat), fiyatL: fiyatGirdisi(u.fiyatL), kdv: u.kdv };
    expect([form.fiyat, form.fiyatL, fiyatGirdisi(40000), fiyatGirdisi(null)]).toEqual(['80,5', '90', '400', '']);
    expect(urunDuzenlemesi(u, form)).toEqual({ hata: null, veri: null });
    expect(urunDuzenlemesi(u, { ...form, fiyat: '85', fiyatL: '' })).toEqual({ hata: null, veri: { id: 'k3', fiyat: 8500, fiyatL: null } });
    expect(urunDuzenlemesi(u, { ...form, ad: '  Yenilebilir   kâse ', kategori: 'c2', kdv: 20, fiyat: '1.250,50' })).toEqual({ hata: null, veri: { id: 'k3', ad: 'Yenilebilir kâse', kategori: 'c2', fiyat: 125050, kdv: 20 } });
    expect(urunDuzenlemesi(u, { ...form, ad: ' ' }).hata).toEqual({ alan: 'ad', metin: 'Ürün adını yazın' });
    // ₺0 sözleşmede geçerli (bulut ve kasayla aynı kural)
    expect(urunDuzenlemesi(u, { ...form, fiyat: '0' })).toEqual({ hata: null, veri: { id: 'k3', fiyat: 0 } });
    expect(urunDuzenlemesi(u, { ...form, fiyat: 'abc' }).hata?.alan).toBe('fiyat');
    expect(urunDuzenlemesi(u, { ...form, fiyat: '-5' }).hata?.alan).toBe('fiyat');
    // Değişmeyen alan denetlenmez: fiyatı ₺0 olan hizmet ürününün adı fiyata dokunmadan düzelir
    const ucretsiz = liste.find((x) => x.id === 'k2')!;
    const f2 = { ad: 'Etkinlik ücreti (kapı)', kategori: ucretsiz.kategoriId, fiyat: fiyatGirdisi(ucretsiz.fiyat), fiyatL: '', kdv: ucretsiz.kdv };
    expect(urunDuzenlemesi(ucretsiz, f2)).toEqual({ hata: null, veri: { id: 'k2', ad: 'Etkinlik ücreti (kapı)' } });
    expect(urunDuzenlemesi(u, { ...form, fiyat: '100001' }).hata).toEqual({ alan: 'fiyat', metin: 'Fiyat en çok 100.000 ₺' });
    expect(urunDuzenlemesi(u, { ...form, fiyatL: 'x' }).hata?.alan).toBe('fiyatL');
    // Gönderilen veri sözleşmenin doğrulamasından geçer
    const { veri } = urunDuzenlemesi(u, { ...form, fiyat: '99,99' });
    expect(komutDogrula('urun.duzenle', veri)).toMatchObject({ ok: true, veri: { id: 'k3', fiyat: 9999 } });
  });

  it('eski kasada düğme kapalı ve nedeni yazılı; izleyiciye kapalı, yöneticiye açık; geçiş süresi kasanın durumuna göre', () => {
    const eski = { ...DURUM, turler: KOMUT_TURLERI.filter((t) => t !== 'urun.duzenle' && t !== 'urun.kaldir') };
    expect(islemNedeni(panel('sahip', { durum: eski }), 'urun.duzenle')).toBe('Kasanın sürümü bu işlemi bilmiyor: Merkez’den güncelleme gönderin');
    expect(islemNedeni(panel('yonetici', { durum: eski }), 'urun.kaldir')).toBe('Kasanın sürümü bu işlemi bilmiyor: güncelleme için panelin sahibine haber verin');
    expect(islemNedeni(panel('izleyici'), 'urun.duzenle')).toBe('Yalnız görme yetkiniz var');
    // Yalnız sahip (fiyat hassas işlem): yöneticide düğme kapalı, nedeni bulut ve kasayla aynı
    expect(islemNedeni(panel('yonetici'), 'urun.duzenle')).toBe(KASA_URUNU_YALNIZ_SAHIP);
    expect(islemNedeni(panel('yonetici'), 'urun.kaldir')).toBe(KASA_URUNU_YALNIZ_SAHIP);
    expect(islemNedeni(panel('sahip'), 'urun.duzenle')).toBeNull();
    expect(islemNedeni(panel('sahip'), 'urun.kaldir')).toBeNull();
    expect(gecisMetni(true)).toBe('Kasa çevrimiçi: değişiklik en geç 5 dakikada kasaya geçer');
    expect(gecisMetni(false)).toBe('Kasa şu an çevrimdışı: değişiklik kasa açılınca geçer; 24 saat içinde ulaşmazsa uygulanmaz');
  });

  it('büyük boy eklenip kaldırılınca paneldeki satış adının değişeceği söylenir; yalnız ad ya da fiyat değişiminde uyarı yok', () => {
    const karaoke = liste.find((x) => x.id === 'k1')!;
    expect(boyUyarisi(karaoke, { fiyatL: 50000 })).toBe('Büyük boy eklenince Asil yönetim panelinde satış adı “KARAOKE SAATİ MEDIUM” / “KARAOKE SAATİ LARGE” olur (şimdi “KARAOKE SAATİ”); reçeteyi panelde yeniden bağlayın');
    // Adla birlikte: kasa satış adını eski adla sabitler, yeni satırlar eski adla
    expect(boyUyarisi(karaoke, { fiyatL: 50000, ad: 'Karaoke 1 saat' })).toMatch(/satış adı “KARAOKE SAATİ MEDIUM” \/ “KARAOKE SAATİ LARGE” olur/);
    const bardak = liste.find((x) => x.id === 'k3')!;
    expect(boyUyarisi(bardak, { fiyatL: null })).toBe('Büyük boy kaldırılınca Asil yönetim panelinde satış adı “BARDAK” olur (şimdi “BARDAK MEDIUM” / “BARDAK LARGE”); reçeteyi panelde yeniden bağlayın');
    expect(boyUyarisi(bardak, { fiyatL: 9500 })).toBeNull();
    expect(boyUyarisi(karaoke, { ad: 'Karaoke 1 saat' })).toBeNull();
    expect(boyUyarisi(karaoke, { fiyatL: null })).toBeNull();
  });

  it('kasada uygulanan düzenleme ve kaldırma, açılış verisi yenilenene dek satırda "Uygulandı"; reddedilen ve eski sayılmaz', () => {
    const adlar = { urun: { k1: 'Karaoke saati', k3: 'Yenilebilir bardak', k2: 'Etkinlik ücreti' } };
    const gecmis = [
      { tur: 'urun.duzenle' as const, ozet: komutOzeti('urun.duzenle', { id: 'k1', fiyat: 45000 }, adlar), durum: 'uygulandi' as const, bitti: 200 },
      { tur: 'urun.kaldir' as const, ozet: komutOzeti('urun.kaldir', { id: 'k3' }, adlar), durum: 'reddedildi' as const, bitti: 210 },
      { tur: 'urun.kaldir' as const, ozet: komutOzeti('urun.kaldir', { id: 'k2' }, adlar), durum: 'uygulandi' as const, bitti: 90 },
    ];
    expect([...kasaUrunuUygulanan(gecmis, 100, liste)]).toEqual(['k1']);
    expect([...kasaUrunuUygulanan(gecmis, 300, liste)]).toEqual([]);
  });

  it('ekranda düğmeler yalnız kasa ürünü listesinde; siteden gelen ürüne düğme yok, nedeni yazılı', () => {
    const ekran = read('src/pages/kontrol/MenuDuzeni.tsx');
    expect(ekran).toContain('const kasaUrunu = useMemo(() => kasaUrunleri(boot), [boot]);');
    // Metinler kasanın site bağına göre (DS-2, U-4): src/pages/kontrol/yardimci.ts uzaktanMenuMetinleri
    expect(ekran).toContain('const metin = uzaktanMenuMetinleri(boot.integrations, t);');
    expect(uzaktanMenuMetinleri({ laffogatoUrl: 'https://laffogato.net', menuKipi: undefined }).liste).toContain('Siteden gelen ürünün fiyatı yukarıdaki listede satırındaki Düzenle düğmesiyle değişir');
    // Gizli hizmet ürünü (saatlik oda ücreti) Kasada gizli'de görünmez, geri konmaz
    expect(ekran).toContain('const gizli = boot.products.filter((p) => p.hidden && !p.isService);');
    expect(ekran).toMatch(/const kaldirildiMi = .*!p\.isService;/);
    // Büyük boy değişince gönderilmeden önce onay istenir (satış adı seçili kasanın ülkesinin büyük harfiyle, KP-11/4)
    expect(ekran).toMatch(/const uyari = boyUyarisi\(urun, r\.veri, ulke, t\);\s+if \(uyari && !\(await confirmDialog\(/);
    expect(ekran).toContain("gonder({ tur: 'urun.duzenle', veri, ad })");
    expect(ekran).toContain("gonder({ tur: 'urun.kaldir', veri: { id: u.id }, ad: u.ad })");
    // Kaldırılan ürünün geri dönüşü tek düğme: görünür yap, sonra satışa aç (kasa sırayla uygular)
    expect(ekran).toMatch(/gonder\(\{ tur: 'urun\.gorunum', veri: \{ id: p\.id, gorunur: true \}, ad: p\.name \}\);\s+await gonder\(\{ tur: 'urun\.satis', veri: \{ id: p\.id, satista: true \}, ad: p\.name \}\)/);
    // Satış listesinin satırında (K1) yalnız fiyat: kasada açılmış ürüne fiyatlık pencereden `urun.duzenle` (aynı rol
    // kapısı); kaldırma yok. Siteden ya da panelden gelen ürün fiyat penceresini açar (Asil yönetim paneline yazılır)
    const satis = read('src/pages/kontrol/MenuSekmesi.tsx');
    expect(satis).not.toMatch(/urun\.kaldir/);
    // Üçüncüsü dalga 2'nin toplu %'si: kasada açılmış ürün aynı kapıdan (engeli `yerelNeden`), sonuç pencerede (sessiz)
    expect(satis.match(/'urun\.duzenle'/g)).toHaveLength(3);
    expect(satis).toContain("await gonder({ tur: 'urun.duzenle', veri, ad }, { sessiz: true });");
    expect(satis).toMatch(/engel: yerel && !kasaUrunu\.has\(u\.id\) \? t\('kontrol\.menu\.buradaDegismez'\) : f\.neden/);
    expect(TR_SOZLUK['kontrol.menu.buradaDegismez']).toBe('Bu ürünün fiyatı burada değişmez');
    expect(satis).toContain("const yerelNeden = neden('urun.duzenle');");
    expect(satis).toContain("await gonder({ tur: 'urun.duzenle', veri, ad });");
    expect(read('src/pages/kontrol/YerelFiyatPenceresi.tsx')).toContain('const r = yerelFiyatDuzenlemesi(urun, { fiyat: m, fiyatL: l }, t);');
  });
});

describe('yoklama', () => {
  it('bekleyen varken ve kasa çevrimiçiyken 15 sn; yokken ya da kasa kapalıyken 60 sn (Redis bütçesi)', () => {
    const now = 10 * 86_400_000;
    const kasa = (sonGorulme: number | null) => ({ sonGorulme, surum: '1.0.0', build: null, gunAcik: true });
    const bekleyen = [islem('ayar.servis', { mod: 'masa' })];
    expect(kontrolYoklamaMs({ bekleyen, kasa: kasa(now - 2 * 60_000) }, now)).toBe(KONTROL_HIZLI_MS);
    expect(kontrolYoklamaMs({ bekleyen, kasa: kasa(now - 6 * 3_600_000) }, now)).toBe(KONTROL_YAVAS_MS);
    expect(kontrolYoklamaMs({ bekleyen, kasa: null }, now)).toBe(KONTROL_YAVAS_MS);
    expect(kontrolYoklamaMs({ bekleyen: [], kasa: kasa(now) }, now)).toBe(KONTROL_YAVAS_MS);
    expect(kontrolYoklamaMs(undefined)).toBe(KONTROL_YAVAS_MS);
    expect([KONTROL_HIZLI_MS, KONTROL_YAVAS_MS]).toEqual([15_000, 60_000]);
  });
});

describe('PIN şifrelemesi (Web Crypto, RSA-OAEP SHA-256)', () => {
  const subtle = webcrypto.subtle;
  afterEach(() => vi.unstubAllGlobals());
  async function anahtarlar() {
    const kp = await webcrypto.subtle.generateKey({ name: 'RSA-OAEP', modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: 'SHA-256' }, true, ['encrypt', 'decrypt']);
    const spki = Buffer.from(await webcrypto.subtle.exportKey('spki', kp.publicKey)).toString('base64');
    return { spki, ozel: kp.privateKey };
  }
  it('kasanın açık anahtarıyla şifrelenir, yalnız özel anahtar çözer; sözleşmenin biçimine uyar', async () => {
    const { spki, ozel } = await anahtarlar();
    const sifreli = await pinSifrele('482915', spki, subtle);
    expect(sifreli).not.toContain('482915');
    expect(sifreli).toHaveLength(344);
    expect(komutDogrula('personel.pin', { id: 'u1', pin: sifreli }).ok).toBe(true);
    const acik = await webcrypto.subtle.decrypt({ name: 'RSA-OAEP' }, ozel, Buffer.from(sifreli, 'base64'));
    expect(new TextDecoder().decode(acik)).toBe('482915');
    // OAEP rastgele: aynı PIN her seferinde başka metin
    expect(await pinSifrele('482915', spki, subtle)).not.toBe(sifreli);
    // base64url ve dolgusuz anahtar da okunur
    const url = spki.replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
    const ikinci = await pinSifrele('4829', url, subtle);
    expect(new TextDecoder().decode(await webcrypto.subtle.decrypt({ name: 'RSA-OAEP' }, ozel, Buffer.from(ikinci, 'base64')))).toBe('4829');
  });
  it('Web Crypto yoksa ya da anahtar bozuksa açıklayıcı ileti; ileti PIN içermez', async () => {
    await expect(pinSifrele('482915', 'MIIB', null)).rejects.toThrow(SIFRELEME_YOK);
    const e = await pinSifrele('482915', 'bozuk-anahtar', subtle).catch((x: Error) => x);
    expect(e).toBeInstanceOf(Error);
    expect((e as Error).message).toMatch(/anahtarı okunamadı/);
    expect((e as Error).message).not.toContain('482915');
  });
  it('açık PIN gönderilemez: komut istek gitmeden reddedilir', async () => {
    const fetch = vi.fn();
    vi.stubGlobal('fetch', fetch);
    await expect(komutGonder({ tur: 'personel.pin', veri: { id: 'u1', pin: '4829' } })).rejects.toThrow(/şifrelenmemiş/);
    await expect(komutGonder({ tur: 'personel.ekle', veri: { ad: 'Can', rol: 'garson', pin: '482915' } })).rejects.toThrow(/şifrelenmemiş/);
    expect(fetch).not.toHaveBeenCalled();
  });
});

describe('komut gönderimi', () => {
  afterEach(() => vi.unstubAllGlobals());
  it('"Gün sonu al ve güncelle" güncelleme isteğini de taşır (düşüyordu); başka işlemde gitmez', async () => {
    const giden: unknown[] = [];
    vi.stubGlobal(
      'fetch',
      vi.fn(async (_url: string, init?: RequestInit) => {
        giden.push(JSON.parse(String(init?.body)));
        return new Response(JSON.stringify({ ok: true, komut: islem('gun.sonu', { not: '' }) }), { status: 200 });
      }),
    );
    await komutGonder({ tur: 'gun.sonu', veri: { not: '' }, guncelle: true });
    await komutGonder({ tur: 'gun.sonu', veri: { not: '' } });
    await komutGonder({ tur: 'ayar.servis', veri: { mod: 'self' }, guncelle: true });
    expect(giden).toEqual([{ tur: 'gun.sonu', veri: { not: '' }, guncelle: true }, { tur: 'gun.sonu', veri: { not: '' } }, { tur: 'ayar.servis', veri: { mod: 'self' } }]);
  });
  it('gün sonu sekmesi sıraya alındığını ikinci kez duyurmaz (gonder duyurur)', () => {
    const kasa = read('src/pages/kontrol/KasaSekmesi.tsx');
    expect(kasa).toContain('gunSonuNedeni(panel, now, t)');
    expect(kasa).not.toMatch(/toast\.ok\(/);
  });
});

describe('ekran bağlantıları', () => {
  const files = (dir: string): string[] => readdirSync(join(root, dir), { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? files(join(dir, e.name)) : [join(dir, e.name)]));
  const kaynaklar = [...files('src/pages/kontrol'), 'src/lib/kontrol.ts'].map((f) => ({ f, text: read(f) }));

  it('yalnız Uzaktan’da: rota, menüde Merkez’in yanında, patron panelinde kart', async () => {
    const { KONTROL_NAV, KONTROL_PATH, MERKEZ_NAV, DOWNLOAD_NAV } = await import('../src/lib/download');
    const { REMOTE_PATHS, remoteNav } = await import('../src/lib/remote');
    expect(KONTROL_PATH).toBe('/uzaktan-yonetim');
    expect(REMOTE_PATHS).toContain(KONTROL_PATH);
    expect(remoteNav([], true)).toEqual([MERKEZ_NAV, KONTROL_NAV, DOWNLOAD_NAV]);
    expect(remoteNav([], false)).toEqual([]);
    // Merkez yalnız sahibe; parolasız görünümde ikisi de yok (uçları 403 der)
    expect(remoteNav([], true, { merkez: false, kontrol: true })).toEqual([KONTROL_NAV, DOWNLOAD_NAV]);
    expect(remoteNav([], true, { merkez: false, kontrol: false })).toEqual([DOWNLOAD_NAV]);
    expect(KONTROL_NAV.title).toBe('Uzaktan yönetim');
    const app = read('src/App.tsx');
    expect(app).toMatch(/const KontrolPage = lazy\(\(\) => import\('\.\/pages\/kontrol\/KontrolPage'\)\);/);
    expect(app).toContain('{REMOTE && <Route path={KONTROL_PATH} element={<KontrolPage />} />}');
    expect(read('src/pages/patron/PatronPage.tsx')).toMatch(/\{REMOTE && <UzaktanYonetimKarti /);
  });
  it('davet edilen kişi giriş ekranında kodla ilk girişi açar; Erişim’in notu aynı düğmeyi anar', () => {
    const giris = read('src/pages/RemoteLoginPage.tsx');
    expect(giris).toContain("t('uzakGiris.davetKodumVar')");
    expect(tr['uzakGiris.davetKodumVar']).toBe('Davet kodum var');
    expect(tr['hesap.erisim.davetNotu']).toContain('Üye girişi › Davet kodum var');
    // Üyelik açıkken ('ready') de ilk giriş formu açılır: davet kodu, parola ve tekrarı /uzaktan/uye'ye
    expect(giris).toContain("const creating = member === 'new' || (!!member && davetKodum);");
    expect(read('src/pages/kontrol/ErisimSekmesi.tsx')).toContain('Üye girişi › Davet kodum var');
  });
  it('uzaktan e2e taramasında (telefon, tablet, bilgisayar, koyu; sekmeleriyle)', () => {
    const e2e = read('e2e/uzaktan.mjs');
    for (const s of ['', '?sekme=roller', '?sekme=menu', '?sekme=kasa', '?sekme=erisim', '?sekme=gecmis', '?sekme=hesap']) expect(e2e).toContain(`'/uzaktan-yonetim${s}'`);
    // Kasa ürününün pencereleri (bağlı kasa gibi açılır; örnek görünümde düğmeler kapalı)
    for (const s of ['kasa-urunu-duzenle', 'kasa-urunu-kaldir']) expect(e2e).toContain(`name: '${s}'`);
  });
  it('asistanın son görüşmeleri: döküm AsilPOS\'ta saklanmaz ama ElevenLabs hesabının görüşme geçmişinde kalır (kart bunu söyler)', () => {
    const kart = read('src/pages/kontrol/AsistanKarti.tsx');
    expect(kart).toContain("t('asistanKarti.gorusmeNotu'");
    expect(TR_SOZLUK['asistanKarti.gorusmeNotu']).toContain('AsilPOS döküm ve ses saklamaz; döküm ElevenLabs hesabınızın görüşme geçmişinde kalır');
    // Dökümün hiçbir yerde tutulmadığı izlenimi yok (kurulum betiği ElevenLabs'te yalnız ses kaydını kapatır)
    expect(TR_SOZLUK['asistanKarti.gorusmeNotu']).not.toMatch(/döküm(,| ve) ses(| ve kimin sorduğu) saklanmaz/);
  });
  it('bekleyen işlem düğmeyi kilitlemez; kapalı düğmenin nedeni telefonda da görünen metindir (UZ3)', () => {
    // Kilit yalnız nedenle (rol, kasa durumu) ya da istek sürerken; "Bekliyor" düğmeyi kapatmaz. Tek istisna kasa
    // ürününün Düzenle'si: yanında Geri al var ve nedeni satırda yazılı (DUZENLE_BEKLIYOR)
    const bekleyenKilidi: string[] = [];
    for (const { f, text } of kaynaklar) {
      for (const satir of text.split('\n')) {
        const m = satir.match(/disabled=\{([^}]*)\}/);
        if (m && /\bbekliyor\b/.test(m[1]!)) bekleyenKilidi.push(`${f}: ${(([, a, b]) => a ?? b)(satir.match(/aria-label=\{(?:`([^:`]+)|t\('([^']+)')/) ?? []) ?? satir.trim()}`);
      }
      for (const m of text.matchAll(/disabled=\{([^}]*)\}/g)) expect(m[1], f).not.toMatch(/d\.bekliyor/);
      expect(text, f).not.toContain('iptal Geçmiş’te');
    }
    // Uzaktan yönetim şubenin dilinde (S-08 2. dilim): düğmenin adı sözlükte, Türkçesi bugünkü "Düzenle: {ad}"
    expect(bekleyenKilidi).toEqual(['src/pages/kontrol/MenuDuzeni.tsx: kontrol.duzen.duzenleAria']);
    expect(TR_SOZLUK['kontrol.duzen.duzenleAria']).toBe('Düzenle: {ad}');
    const menu = read('src/pages/kontrol/MenuSekmesi.tsx');
    expect(menu).toContain('niyetKilidi(urunNeden');
    expect(menu).toContain('niyetKilidi(secenekNeden');
    const duzen = read('src/pages/kontrol/MenuDuzeni.tsx');
    expect(duzen).toContain('Geri al');
    expect(duzen).toContain("t('kontrol.duzen.vazgecBekliyor', { bekliyor: DUZENLE_BEKLIYOR })");
    expect(TR_SOZLUK['kontrol.duzen.vazgecBekliyor']).toBe('Geri al ile vazgeçebilirsiniz. {bekliyor}');
    expect(duzen).toContain("t('kontrol.duzen.onceGrup')");
    expect(TR_SOZLUK['kontrol.duzen.onceGrup']).toBe('Gruba seçenek eklemek için önce seçenek grubu ekleyin');
    const kasa = read('src/pages/kontrol/KasaSekmesi.tsx');
    expect(kasa).toContain("t('kontrol.gunSonu.yok')");
    expect(TR_SOZLUK['kontrol.gunSonu.yok']).toContain('Kasada gün kapalı: alınacak gün sonu yok');
    expect(kasa).toContain("t('servisModu.ipucuSec')");
    expect(TR_SOZLUK['servisModu.ipucuSec']).toBe('Değiştirmek için aşağıdan başka bir mod seçin');
    // Bozuk cümle düzeldi (kasa bir işlem aldıktan sonra 10 dakika boyunca her dakika bakar: server/sync/merkez.ts)
    const sayfa = read('src/pages/kontrol/KontrolPage.tsx');
    expect(sayfa).toContain("t('kontrol.kart.notCevrimici')");
    expect(TR_SOZLUK['kontrol.kart.notCevrimici']).not.toContain('dakika dakikada');
    expect(TR_SOZLUK['kontrol.kart.notCevrimici']).toContain('kasa bir işlem aldıktan sonraki 10 dakika boyunca her dakika yeniden bakar');
  });
  it('PIN ve gizli değer günlüğe ve tarayıcı depolamasına yazılmaz; renk yalnız belirteçten', () => {
    for (const { f, text } of kaynaklar) {
      expect(text, f).not.toMatch(/console\.(log|info|warn|error|debug)/);
      expect(text, f).not.toMatch(/localStorage|sessionStorage|indexedDB/);
      expect(text, f).not.toMatch(/(?:bg|text|border|ring|fill|stroke)-\[#[0-9a-fA-F]{3,8}\]|['"]#[0-9a-fA-F]{6}['"]/);
    }
  });
  it('PIN alanı gizli yazılır, rakam klavyesi açar, tarayıcı saklamaz; gönderimden sonra boşalır', () => {
    const ekip = read('src/pages/kontrol/EkipSekmesi.tsx');
    // Şifre kutusu (PasswordInput): kapalıyken type="password", rakamlar sayfaya yazılmaz
    expect(ekip).toMatch(/const ortak = \{ inputMode: 'numeric'[^}]*autoComplete: 'off'/);
    expect(ekip.match(/<PasswordInput \{\.\.\.ortak\}/g)).toHaveLength(2);
    // Her PIN gönderiminin finally bloğu alanı boşaltır
    const gonderim = ekip.match(/finally \{[^}]*\}/g) ?? [];
    expect(gonderim.filter((b) => b.includes("setPin('')") && b.includes("setTekrar('')"))).toHaveLength(2);
  });
});

describe('Uzaktan menü metinleri kasanın site bağına göre (DS-2, tasarım U-4)', () => {
  const YASAK = /(^|[^\p{L}])(site|uygulama|web|laffogato)/iu;
  it('siteye bağlı olmayan kasada site, uygulama, web sözü yok; menü panelden geliyorsa panelin yeri yazılır', () => {
    for (const menuKipi of ['panel', 'karma', undefined] as const) {
      const m = uzaktanMenuMetinleri({ laffogatoUrl: '', menuKipi });
      expect(m.site).toBe(false);
      for (const t of [m.kaynak, m.liste, m.bos, m.ekle]) expect(t).not.toMatch(YASAK);
    }
    expect(uzaktanMenuMetinleri({ laffogatoUrl: '', menuKipi: 'panel' }).kaynak).toContain('Asil yönetim panelinde');
    expect(uzaktanMenuMetinleri({ laffogatoUrl: '', menuKipi: undefined }).kaynak).toBe('');
  });

  it('siteli kasada (Tuzla, Marina; eski kasa da laffogatoUrl gönderir) metinler bugünkü gibi', () => {
    const m = uzaktanMenuMetinleri({ laffogatoUrl: 'https://laffogato.net', menuKipi: undefined });
    expect(m.kaynak).toBe("Siteden gelen ürünün adı, fiyatı, boyu, KDV’si ve kategorisi laffogato.net'in panelinde düzenlenir");
    expect(m.ekle).toBe('Yalnız bu kasada satılır; uygulamada ve webde görünmez. Stoktan düşmesi için Asil yönetim panelinde aynı adla reçete gerekir');
    expect(m.bos).toContain('Kasada yalnız siteden gelen ürünler var');
  });
});

describe('Roller sekmesi: kasanın bildirmediği mağaza yetkisi görünmez', () => {
  const EK = Object.keys(PROFIL_EK_YETKILERI) as Permission[];
  const suz = (l: readonly Permission[]) => l.filter((p) => !EK.includes(p));
  /** Kafe kasasının özeti (profil varsayılan): rol setleri ek yetkisiz, patron satırı kasanın görünür setinin tamamı */
  const kafe = ROLES.map((rol) => ({ rol, izinler: suz(rol === 'patron' ? ALL_PERMISSIONS : ROLE_DEFAULTS[rol]), ozel: false, kisi: 1 }));

  it('kafe kasası: iade ve etiket yetkilerinin satırı yok, toplam ve varsayılan onlarsız (Varsayılana dön görünmez)', () => {
    expect(EK).toEqual(['iade.yap', 'iade.onay', 'etiket.bas']);
    const g = rolYetkiGorunumu(kafe);
    expect(g.toplam).toBe(ALL_PERMISSIONS.length - EK.length);
    const satirlar = g.gruplar.flatMap((x) => x.permissions);
    for (const p of EK) expect(satirlar).not.toContain(p);
    expect(satirlar).toHaveLength(g.toplam);
    // Varsayılan rol seti kasanın bildirdiğiyle aynı: değiştirilmemiş rolde "Varsayılana dön" çıkmaz
    for (const x of kafe) if (x.rol !== 'patron') expect([...g.varsayilan(x.rol)].sort()).toEqual([...x.izinler].sort());
    // Grupların sırası ve öbür satırları ana daldaki gibi
    expect(g.gruplar.map((x) => x.key)).toEqual(PERMISSION_GROUPS.map((x) => x.key));
  });

  it('mağaza kasası (iade açık) ve özet yokken bütün yetkiler', () => {
    const magaza = ROLES.map((rol) => ({ rol, izinler: rol === 'patron' ? ALL_PERMISSIONS : ROLE_DEFAULTS[rol], ozel: false, kisi: 1 }));
    for (const g of [rolYetkiGorunumu(magaza), rolYetkiGorunumu([])]) {
      expect(g.toplam).toBe(ALL_PERMISSIONS.length);
      expect(g.gruplar.flatMap((x) => x.permissions)).toEqual(expect.arrayContaining(EK));
      expect(g.varsayilan('mudur')).toEqual(ROLE_DEFAULTS.mudur);
    }
  });

  it('ekran yardımcıyı kullanır: gruplar, toplam ve varsayılan süzülmüş', () => {
    const kaynak = read('src/pages/kontrol/RollerSekmesi.tsx');
    expect(kaynak).toContain('rolYetkiGorunumu(roller)');
    expect(kaynak).not.toMatch(/PERMISSION_GROUPS\.map|ALL_PERMISSIONS\.length|ayni\(liste, ROLE_DEFAULTS/);
  });
});
