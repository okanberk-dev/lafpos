import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { cevir, type Degerler, type DilAnahtari, en, tr } from '../shared/dil';
import { IKIZ_DUZELTME_YALNIZ_SAHIP, IKIZ_OTO_YALNIZ_SAHIP, ISTASYON_KASA_ESKI, KONTROL_SURUM } from '../shared/kontrol';
import { disaridaDokumu, elleSecimi, IKIZ_ELLE_KASA_ESKI, IKIZ_ONAY_BEKLIYOR, type IkizSatiri, otoSecimi } from '../shared/menu-ikiz';
import { SERVICE_MODE_HINT, SERVICE_MODE_LABEL, SERVICE_MODES } from '../shared/service-mode';
import { bekleyenNotu, gorulmeMetni, ikizDisaridaNedeni, ikizDokumu, ikizDuzeltmeNedeni, ikizNedeni, istasyonNedeni, sonGirisMetni } from '../src/pages/kontrol/yardimci';

/**
 * AsilPOS Uzaktan'ın kişi dilinde kalan ekranları (K4): Merkez, İndir, "Tümü", ayar farkı, yerel ikizler, paket servis
 * anahtarları, Asistan, Yardım. Türkçesi bugünkü metnin aynısı, İngilizcesinde Türkçe kalmaz
 */
const enT = (k: DilAnahtari, d?: Degerler) => cevir('en', k, d);
const TURKCE = /[çğıöşüÇĞİÖŞÜ]/;

const satir = (x: Partial<IkizSatiri>): IkizSatiri => ({ tur: 'kesin', durum: 'uygulanir', yerel: 'CORTADO', yerelId: 'y1', ikiz: 'Cortado', ikizId: 's1', yerelFiyat: '100 ₺', ikizFiyat: '100 ₺', lKapanir: false, not: '', ...x }) as IkizSatiri;
const SATIRLAR = [
  satir({}),
  satir({ yerelId: 'y2', tur: 'elle' }),
  satir({ yerelId: 'y3', tur: 'elle', lKapanir: true }),
  satir({ yerelId: 'y4', tur: 'kaldir', ikiz: null }),
  satir({ yerelId: 'y5', tur: 'temizlik' as IkizSatiri['tur'], ikiz: null }),
  satir({ yerelId: 'y6', uyari: 'Sipariş fişi başka yere düşer', lKapanir: true }),
  satir({ yerelId: 'y7', not: 'Happy hour kuralları farklı' }),
  satir({ yerelId: 'y8', yerel: 'Limon Melisa' }),
];

describe('yerel ikizler kartı ekranın dilinde', () => {
  it('dışarıda kalan satırın nedeni ve dökümü: Türkçesi kasanınkiyle aynı, İngilizcesinde Türkçe yok', () => {
    for (const [secim, oto] of [[elleSecimi(SATIRLAR), false], [otoSecimi(SATIRLAR), true]] as const) {
      expect(secim.disarida.length).toBe(7);
      for (const d of secim.disarida) {
        expect(ikizDisaridaNedeni(d, undefined, oto)).toBe(d.neden);
        expect(ikizDisaridaNedeni(d, enT, oto)).not.toMatch(TURKCE);
      }
      expect(ikizDokumu(secim.disarida)).toBe(disaridaDokumu(secim.disarida));
      expect(ikizDokumu(secim.disarida, enT)).toBe('2 with a warning note, 2 matched by hand, 1 removed by the owner, 1 to clean up, 1 excluded');
    }
    expect(ikizDokumu([], enT)).toBe('');
  });

  it('kapalı düğmenin nedeni: bulut ve kasayla ortak metinlerin Türkçesi değişmez', () => {
    expect(tr['ikiz.neden.onayBekliyor']).toBe(IKIZ_ONAY_BEKLIYOR);
    expect(tr['ikiz.neden.kasaEski']).toBe(IKIZ_ELLE_KASA_ESKI);
    expect(tr['ikiz.neden.otoSahip']).toBe(IKIZ_OTO_YALNIZ_SAHIP);
    expect(tr['ikiz.neden.platformSahip']).toBe(IKIZ_DUZELTME_YALNIZ_SAHIP);
    expect(istasyonNedeni(null)).toBe(ISTASYON_KASA_ESKI);
    const plan = { at: 1, iz: 'a', satirlar: SATIRLAR.slice(1), sayilar: { uygulanir: 7, fiyatFarki: 0, belirsiz: 0, zaten: 0 }, kesilen: 0 };
    const p = { ben: { eposta: 's@ornek.com', rol: 'sahip' }, demo: false, kasa: { sonGorulme: 1000 }, bekleyen: [], durum: { v: KONTROL_SURUM, at: 1, acik: true, turler: ['menu.ikiz', 'platform.ikiz', 'urun.duzenle'], anahtar: 'x', personel: [], roller: [], servisModu: 'masa', gun: null, urunIstasyon: true, ikiz: { aday: 1, plan, uygulama: null, geri: null, elleNotsuz: true, oto: { onay: null, sonuc: null } } } } as never;
    const ing = ikizNedeni(p, 2000, enT)!;
    expect(ing.dene).toBeNull();
    expect(ing.uygula).toMatch(/^No rows without a note to apply in bulk: 7 rows are left out \(2 with a warning note/);
    expect(ing.geri).toBe('There is nothing to undo');
    expect(ing.oto).toBe('No exact rows to apply automatically');
    expect(ikizNedeni(p, 2000)!.uygula).toMatch(/^Toplu uygulanacak notsuz satır yok: 7 satır dışarıda \(2 dikkat notlu/);
    expect(ikizDuzeltmeNedeni({ ...(p as object), ben: { eposta: 'y@ornek.com', rol: 'yonetici' } } as never, enT)).toEqual({ istasyon: en['kontrol.neden.kasaUrunuSahip'], platform: en['ikiz.neden.platformSahip'] });
  });

  it('servis modu kartı Ayarlar ile aynı adları yazar', () => {
    for (const m of SERVICE_MODES) {
      expect(tr[`ayarlar.mod.${m}.ad`]).toBe(SERVICE_MODE_LABEL[m]);
      expect(tr[`ayarlar.mod.${m}.ipucu`]).toBe(SERVICE_MODE_HINT[m]);
    }
  });
});

describe("Uzaktan yönetim'de tarih ve saat ekranın dilinde", () => {
  it('son görülme, son giriş ve bekleyen isteğin süresi: Türkçesi aynı, İngilizcesi gün/ay/yıl', () => {
    const at = Date.parse('2026-12-14T18:30:00+03:00');
    const simdi = at + 3 * 86_400_000;
    expect([gorulmeMetni(at, simdi), gorulmeMetni(at, simdi, enT, 'en')]).toEqual(['14.12.2026 18:30', '14/12/2026, 18:30']);
    expect(sonGirisMetni(at, simdi)).toContain('14.12.2026 18:30');
    expect(sonGirisMetni(at, simdi, enT, 'en')).toContain('14/12/2026, 18:30');
    expect(bekleyenNotu(at, false)).toContain('15.12.2026 18:30');
    expect(bekleyenNotu(at, false, undefined, enT, 'en')).toContain('15/12/2026, 18:30');
  });
});

describe('kişi dilinde kalan ekranların sözlüğü', () => {
  const ONEKLER = ['merkez.', 'indir.', 'tumu.', 'ayarFarki.', 'ikiz.', 'servisModu.', 'paketAnahtar.', 'nav.merkez', 'nav.indir'];
  it('İngilizcede Türkçe harf, başlıkta nokta ve boş çeviri yok', () => {
    const anahtarlar = (Object.keys(tr) as DilAnahtari[]).filter((k) => ONEKLER.some((o) => k.startsWith(o)));
    expect(anahtarlar.length).toBeGreaterThan(400);
    for (const k of anahtarlar) {
      expect(en[k], k).toBeTruthy();
      expect(en[k], k).not.toMatch(TURKCE);
      if (/\.(baslik|soru|ad)$/.test(k)) expect(en[k], k).not.toMatch(/\.$/);
    }
  });

  it('kartlar metni dosyada değil sözlükte tutar', () => {
    for (const f of ['src/pages/kontrol/IkizKarti.tsx', 'src/pages/kontrol/PaketAnahtarKarti.tsx', 'src/pages/kontrol/KasaSekmesi.tsx', 'src/pages/DownloadPage.tsx', 'src/pages/patron/TumuPaneli.tsx', 'src/pages/patron/AyarFarki.tsx']) {
      const kod = readFileSync(f, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|\s)\/\/.*$/gm, '');
      const kalan = [...kod.matchAll(/>[^<>{}=;]*[çğışÇĞİŞ][^<>{}=;]*</g)].map((m) => m[0]);
      expect(kalan, f).toEqual([]);
    }
  });
});
