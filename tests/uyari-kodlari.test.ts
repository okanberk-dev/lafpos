import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { cevir, type Dil, type DilAnahtari, en, magazaAnahtari, sozlukteVar, tr } from '@shared/dil';
import { aramadakiKodlar, KOD_BICIMI, kodEki, kodluMetin, kodOf, kodOku, metniVar, UYARI_KODLARI, type UyariAlani, uyariAnahtari, type UyariKod, uyariKodu } from '@shared/uyari-kodlari';
import { BELGE, kodunYerleri, uyariBelgesi } from '../scripts/uyari-belge';
import verilmis from './fixtures/uyari-kodlari.json';
import { UYARI_KALAN } from './uyari-kalan';
import { kaynagiTara, taramaSonucu, TURLER } from './uyari-tarama';

/** Uyarı kodları (shared/uyari-kodlari.ts): liste, metinler, belge ve kaynakta kodsuz kalanlar */
const KODLAR = Object.keys(UYARI_KODLARI) as UyariKod[];
const DILLER: Dil[] = ['tr', 'en'];
const ALANLAR: UyariAlani[] = ['baslik', 'neden', 'yap', 'metin'];
/** Uyarı metinlerinin hepsi: kodların, para uyarısının, hata sınırının ve Son uyarılar'ın */
const METINLER = (Object.keys(tr) as DilAnahtari[]).filter((k) => /^(magaza\.)?(uyariKod|paraUyari|hataSiniri|sonUyari)\./.test(k));

describe('liste', () => {
  it('kodun biçimi doğru, dört metni iki dilde de var, başlık en çok 60 harf ve sonunda nokta yok', () => {
    expect(KODLAR.length).toBeGreaterThan(20);
    for (const kod of KODLAR) {
      expect(kod).toMatch(/^[KU]-\d{3}$/);
      expect(KOD_BICIMI.test(kod)).toBe(true);
      for (const alan of ALANLAR) {
        expect(metniVar(kod, alan), `${kod} ${alan}`).toBe(true);
        expect(Object.hasOwn(en, uyariAnahtari(kod, alan)), `${kod} ${alan} İngilizcesi`).toBe(true);
      }
      for (const dil of DILLER) {
        const baslik = cevir(dil, uyariAnahtari(kod, 'baslik'));
        expect(baslik.length, baslik).toBeLessThanOrEqual(60);
        expect(baslik).not.toMatch(/\.$/);
      }
    }
  });

  it('metinlerde yasak söz, adres, anahtar adı ve ortam değişkeni yok', () => {
    expect(METINLER.length).toBeGreaterThan(100);
    for (const k of METINLER)
      for (const metin of [tr[k], (en as Record<string, string>)[k] ?? '']) {
        expect(metin, k).not.toMatch(/lütfen|hata!|beklenmeyen|ters gitti|something went wrong|\bplease\b|unexpected|oops/i);
        expect(metin, k).not.toMatch(/https?:|\b\d{1,3}(\.\d{1,3}){3}\b|\b[A-Z]+_[A-Z_]+\b|localhost|sqlite|\blafmaliyet\b|\bladmin\b|\u2014/i);
      }
    for (const kod of KODLAR) expect(uyariKodu(kod).teknik, kod).not.toMatch(/https?:|\b\d{1,3}(\.\d{1,3}){3}\b|SECRET|TOKEN=|_URL/);
    for (const metin of [...Object.values(tr), ...Object.values(en)]) expect(metin).not.toMatch(/ters gitti|something went wrong/i);
  });

  it('bildirimin cümlesi en çok 160 harf; tam ekran metinleri kısa', () => {
    for (const kod of KODLAR)
      for (const dil of DILLER) {
        const metin = cevir(dil, uyariAnahtari(kod, 'metin'));
        expect(metin.length, `${kod} ${dil}: ${metin}`).toBeLessThanOrEqual(160);
        expect(cevir(dil, uyariAnahtari(kod, 'yap')).split(/[.!?] /).length, `${kod} yap`).toBeLessThanOrEqual(3);
      }
    // Kodun öteki cümleleri de bildirimde ya da kutuda çıkar (`uyariKod.K402.degisim`, mağazanınkiler dahil)
    const cumleler = METINLER.filter((k) => /uyariKod\.[KU]\d{3}\./.test(k) && !/\.(baslik|neden|yap)$/.test(k));
    expect(cumleler.length).toBeGreaterThan(KODLAR.length);
    for (const k of cumleler) for (const metin of [tr[k], (en as Record<string, string>)[k] ?? '']) expect(metin.length, `${k}: ${metin}`).toBeLessThanOrEqual(160);
  });

  it('mağazanın metinleri kafe sözü taşımaz ve aynı kodu anlatır', () => {
    for (const kod of KODLAR)
      for (const alan of ALANLAR) {
        const metin = cevir('en', magazaAnahtari(uyariAnahtari(kod, alan), true));
        expect(metin, `${kod} ${alan}`).not.toMatch(/\b(bill|table|waiter|kitchen|guest)s?\b/i);
      }
  });

  it('verilmiş kod silinmez ve başlığı değişmez: yeni kod tests/fixtures/uyari-kodlari.json’a eklenir', () => {
    expect(Object.fromEntries(KODLAR.map((k) => [k, cevir('tr', uyariAnahtari(k, 'baslik'))]))).toEqual(verilmis);
  });
});

describe('kodun yazılışı', () => {
  it('"k301", "K 301" ve "K-301" aynı kod; kod gibi durmayan yazı kod değil', () => {
    for (const y of ['K-301', 'k301', 'K 301', ' k-301 ']) expect(kodOf(y)).toBe('K-301');
    expect(kodOf('p101')).toBe('P-101');
    for (const y of ['K-30', 'K-3011', 'kasa', 'X-301', '301', 'K-301 nedir']) expect(kodOf(y)).toBeNull();
  });

  it('Yardım’daki aramada kod metnin neresinde olursa olsun bulunur; yalnız rakam da yeter, sıradan arama kod sayılmaz', () => {
    for (const [y, k] of [
      ['K-301', ['K-301']],
      ['k301', ['K-301']],
      ['K-301 nedir', ['K-301']],
      ['K-401)', ['K-401']],
      ['(K-900, kayıt 12)', ['K-900']],
      ['Kasa programında bir sorun oldu. (K-900, record 512)', ['K-900']],
      ['301', ['K-301']],
      [' (301) ', ['K-301']],
      // Aynı numara iki yerde varsa ikisi de
      ['900', ['K-900', 'U-900']],
      ['105', ['K-105', 'U-105']],
      ['P-101 ve K-201', ['P-101', 'K-201']],
      ['K-201 k201', ['K-201']],
      // Listede olmayan kod da koddur (kart bilinmediğini söyler); listede olmayan yalın sayı sıradan aramadır
      ['K-999', ['K-999']],
      ['999', []],
      ['yazıcı', []],
      ['58 mm', []],
      ['tek 301', []],
      ['masak 301', []],
      ['K-3011', []],
      ['', []],
    ] as const)
      expect(aramadakiKodlar(y), y).toEqual(k);
  });

  it('cümlenin sonundaki kod iki dilde de geri okunur; ortadaki ve listede olmayan okunmaz', () => {
    for (const dil of DILLER)
      for (const kod of KODLAR) {
        expect(kodOku(kodluMetin(dil, kod))).toEqual({ kod, kayit: null });
        expect(kodOku(kodluMetin(dil, kod, { kayit: 4839 }))).toEqual({ kod, kayit: 4839 });
      }
    expect(kodEki('tr', 'K-900', 12)).toBe('(K-900, kayıt 12)');
    expect(kodEki('en', 'K-900', 12)).toBe('(K-900, record 12)');
    for (const kayit of [0, -1, 1.5, Number.NaN, null, undefined]) expect(kodEki('tr', 'K-900', kayit)).toBe('(K-900)');
    expect(kodOku('Kod (K-900) ortada')).toBeNull();
    expect(kodOku('Panel yanıt vermedi (P-101)')).toBeNull();
    expect(kodOku('Yok (K-999)')).toBeNull();
  });
});

describe('belge ve kaynak', () => {
  it('docs/UYARILAR.md güncel (npm run uyari:belge)', () => {
    expect(readFileSync(BELGE, 'utf8').replace(/\r\n/g, '\n')).toBe(uyariBelgesi());
  });

  it('listedeki her kod kaynakta kullanılır, kaynaktaki her kod listededir', () => {
    const yerler = kodunYerleri();
    for (const kod of KODLAR) expect(yerler.has(kod) || !!uyariKodu(kod).emekli, `${kod} kaynakta yok: kullanılmıyorsa emekli edin`).toBe(true);
    for (const [kod, dosyalar] of yerler) expect(KODLAR as string[], `${kod} listede yok: ${dosyalar.join(', ')}`).toContain(kod);
    // Metinlerde de listede olmayan kod yazmaz
    for (const [k, metin] of [...Object.entries(tr), ...Object.entries(en)]) for (const m of metin.matchAll(/\b[KU]-\d{3}\b/g)) expect(KODLAR as string[], k).toContain(m[0]);
  });

  it('tarayıcı kodsuz bildirimi, hatasız ErrorState’i ve sessiz catch’i bulur; nedenini söyleyeni ve muafı saymaz', () => {
    const say = (metin: string) => kaynagiTara('x.tsx', metin);
    // Uyarı tonu, doğrudan `push`, değişken ve koşulun kodsuz dalı da sayılır
    expect(say(`toast.warn('Olmadı'); useToasts.getState().push({ tone: 'err', text: 'Olmadı' }); push({ tone: 'warn', text: t('a.b') });`).bildirim).toBe(3);
    expect(say(`toast.err(ileti); toast.err(x ? 'Olmadı' : errorMessage(e)); const m = t('a.b'); toast.err(m);`).bildirim).toBe(3);
    expect(say(`const m = errorMessage(e); toast.err(m); toast.err(x ? kodluMetin(dil, 'K-303') : errorMessage(e)); push({ tone: 'ok', text: 'Oldu' }); liste.push({ a: 1 });`).bildirim).toBe(0);
    // Kodu olmayan 500
    expect(say(`return c.json({ error: 'x', code: 'internal' }, 500); throw new HttpError(500, 'x', 'y');`).yanit).toBe(2);
    expect(say(`return c.json({ error: 'x', ...uyari }, 500); throw new HttpError(500, 'x', 'y', { kod: 'K-900' }); c.json({ error: 'x' }, 502);`).yanit).toBe(0);
    // Yorumlu boş catch ve sabit dönen yakalama ayrı sayılır: nedeni yazılı ama yenisi gözden kaçmaz
    expect(say(`try { a(); } catch { /* depolama kapalı */ }\nb().catch(() => null); d().catch(() => []); f().catch(() => { /* bekleyen yok */ });`)).toMatchObject({ sessiz: 0, yutulan: 4 });
    expect(say(`b().catch((e) => null); c().catch((e) => yaz(e)); d().catch(() => geriDon());`)).toMatchObject({ sessiz: 0, yutulan: 0 });
    expect(say(`toast.err('Olmadı'); toast.err(t('a.b')); toast.err(\`\${x} olmadı\`);`).bildirim).toBe(3);
    expect(say(`toast.err(errorMessage(e)); toast.err(kodluMetin(dil, 'K-303'));`).bildirim).toBe(0);
    expect(say(`// uyari-kodsuz: form\ntoast.err('Ad boş');`)).toMatchObject({ bildirim: 0, muaf: 1 });
    expect(say(`const a = <><ErrorState title="x" /><ErrorState title="x" error={e} /></>;`).ekran).toBe(1);
    expect(say(`try { a(); } catch {}\nb().catch(() => undefined); c().catch(() => {});`).sessiz).toBe(3);
    expect(say(`try { a(); } catch { /* depolama kapalı */ }\nb().catch(() => null); c().catch((e) => yaz(e));`).sessiz).toBe(0);
  });

  it('kodsuz ve sessiz kalanların listesi yalnız kısalır', () => {
    const bulunan = taramaSonucu();
    for (const dosya of new Set([...Object.keys(bulunan), ...Object.keys(UYARI_KALAN)]))
      for (const tur of TURLER) {
        const [simdi, izinli] = [bulunan[dosya]?.[tur] ?? 0, UYARI_KALAN[dosya]?.[tur] ?? 0];
        expect(simdi, `${dosya} (${tur}): ${simdi > izinli ? 'yeni uyarıya kod verin' : 'listeyi küçültün (tests/uyari-kalan.ts)'}`).toBe(izinli);
      }
  });

  it('sözlükte her uyarı anahtarının İngilizcesi var', () => {
    for (const k of METINLER) if (!k.startsWith('magaza.')) expect(sozlukteVar(k) && Object.hasOwn(en, k), k).toBe(true);
  });
});
