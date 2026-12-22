import { afterEach, describe, expect, it } from 'vitest';
import { COMP_CLOSE_LABEL, COMP_CONFIRM_LABEL, COMP_DONE_TOAST, COMP_HINT, COMP_KINDS, COMP_LABEL, compCloseSubtitle } from '../shared/comp';
import { cevir, type DilAnahtari, en, etkinDiliKur, tr } from '../shared/dil';
import { ORDER_TYPE_LABEL } from '../shared/labels';
import { PHONE_MEAL_TITLE } from '../shared/odeme-onay';
import { COURIER_LABEL, REJECT_REASONS } from '../shared/platforms';
import { POS_YENIDEN_BASLAT, posIletisiBol } from '../shared/pos-yonlendirme';
import { PROFIL_KAPI_ANAHTARLARI, PROFIL_KAPILARI, profilKapaliMetni, profilKapaliNedeni } from '../shared/profil-ekranlari';
import { tableCallReasonText } from '../shared/site-alerts';
import { hataCevirisi } from '../src/lib/api';
import { cagriNedeni, canliMetin, compAdi, compAlt, compBitti, compIpucu, compKapat, compOnay, etiketAdi, hazirAd, turAdi } from '../src/lib/kafe-dil';
import { kaynakTr } from './kaynak-tr';

/**
 * Kafenin satış, ödeme, bar ve gün sonu ekranları ekranı kullanan kişinin dilinde (docs/10-DIL.md). Kişisi dil seçmemiş
 * ya da Türkçe seçmiş kasada ekran eskisinin aynısı: ortak sabitlerden sözlüğe kopyalanan her Türkçe metin kaynağıyla
 * karşılaştırılır. Sunucunun kayda ve olaya yazdığı metin, işletmenin yazdığı ad ve kâğıt değişmez.
 */
const ingilizce = () => etkinDiliKur('en');
afterEach(() => etkinDiliKur('tr'));

const TURKCE = /[çğıöşüÇĞİÖŞÜ]/;
const ONEKLER = ['masalar.', 'oda.', 'siparis.', 'sepet.', 'adisyonGrup.', 'cirodisi.', 'cagri.', 'canli.', 'hazirAd.', 'rezOdeme.', 'urunPaneli.', 'secenek.', 'numarator.', 'onlineSerit.', 'hazirSerit.', 'yeniSatis.', 'masaIslem.', 'odenmez.', 'yazarkasa.', 'odeme.', 'calisanlar.', 'denemeGunu.', 'gunFoto.', 'siteUyari.', 'platformSerit.', 'barEkrani.', 'egitimCihazi.', 'rezervasyon.', 'cagriEkrani.'];
/** Resmi terim İngilizcenin yanında ayraçta özgün adıyla durur */
const RESMI = / \((?:bilgi fişi|mali fiş|yemek kartı|ÖKC)\)/g;

describe('sözlük', () => {
  it('her anahtarın İngilizcesi var; resmi terimin ayraçtaki özgün adı dışında Türkçe harf ve düz kesme işareti yok', () => {
    const anahtarlar = (Object.keys(tr) as DilAnahtari[]).filter((k) => ONEKLER.some((o) => k.startsWith(o)));
    expect(anahtarlar.length).toBeGreaterThan(500);
    expect(anahtarlar.filter((k) => !en[k])).toEqual([]);
    expect(anahtarlar.filter((k) => TURKCE.test(en[k]!.replace(RESMI, '')))).toEqual([]);
    expect(anahtarlar.filter((k) => /\w'\w/.test(en[k]!))).toEqual([]);
  });

  it('ortak sabitlerin Türkçesi sözlükteki ile aynı', () => {
    for (const k of COMP_KINDS) {
      expect([compAdi(k), compKapat(k), compIpucu(k), compOnay(k), compBitti(k)]).toEqual([COMP_LABEL[k], COMP_CLOSE_LABEL[k], COMP_HINT[k], COMP_CONFIRM_LABEL[k], COMP_DONE_TOAST[k]]);
      expect(compAlt(k, '₺90,00')).toBe(compCloseSubtitle(k, '₺90,00'));
    }
    for (const [tur, ad] of Object.entries(ORDER_TYPE_LABEL)) expect(turAdi(tur as keyof typeof ORDER_TYPE_LABEL)).toBe(ad);
    for (const r of ['waiter', 'water', 'napkin', 'baska']) expect(cagriNedeni(r)).toBe(tableCallReasonText(r));
    expect(tr['odeme.posYenidenBaslat']).toBe(POS_YENIDEN_BASLAT);
    expect(tr['odeme.onay.telefonBaslik']).toBe(PHONE_MEAL_TITLE);
    const platform = Object.entries(tr).filter(([k]) => k.startsWith('platformSerit.')).map(([, v]) => v);
    for (const ad of [...REJECT_REASONS, ...Object.values(COURIER_LABEL)]) expect(platform, ad).toContain(ad);
  });

  it('kapalı özelliğin iletisi: Türkçesi sunucununkiyle aynı, İngilizcesi özelliğin adıyla', () => {
    const magaza = { isTuru: 'perakende', ulke: 'TR', paraBirimi: 'TRY', dil: 'tr' } as never;
    const kenya = { isTuru: 'kafe', ulke: 'KE', paraBirimi: 'KES', dil: 'en' } as never;
    for (const kapi of PROFIL_KAPI_ANAHTARLARI) {
      const ad = `hata.profil_kapali.kapi.${kapi}` as DilAnahtari;
      expect(tr[ad], kapi).toBe(PROFIL_KAPILARI[kapi].ad);
      expect(en[ad], kapi).toBeTruthy();
      for (const p of [magaza, kenya]) {
        const neden = profilKapaliNedeni(kapi, p) === 'isTuru' ? 'hata.profil_kapali.magazada' : 'hata.profil_kapali.ulkede';
        expect(cevir('tr', neden, { ozellik: tr[ad] })).toBe(profilKapaliMetni(kapi, p));
      }
    }
  });
});

describe('kayıttaki ad ve sunucunun metni', () => {
  it('Türkçede hepsi olduğu gibi döner', () => {
    for (const s of ['Tezgâh #3', 'Masa 12', 'No 34', 'Bahçe 4', 'Tezgâh #3 · 2 ürün hazır']) expect([etiketAdi(s), canliMetin(s)]).toEqual([s, s]);
    expect(hazirAd('odeme', 'Nakit')).toBe('Nakit');
  });

  it('kurulumun yazdığı ad kişinin dilinde; işletmenin yazdığı ad olduğu gibi', async () => {
    const { PUBLIC_DEFAULTS } = (await import('../server/lib/settings')) as { PUBLIC_DEFAULTS: Record<string, unknown> };
    const nedenler = ['voidReasons', 'compReasons', 'odenmezReasons', 'zayiReasons', 'discountReasons'].flatMap((k) => PUBLIC_DEFAULTS[k] as string[]);
    ingilizce();
    for (const n of nedenler) expect(hazirAd('neden', n), n).not.toBe(n);
    for (const b of Object.values(PUBLIC_DEFAULTS.sizeLabels as Record<string, string>)) expect(hazirAd('boy', b), b).not.toBe(b);
    expect([hazirAd('odeme', 'Nakit'), hazirAd('odeme', 'Kredi kartı')]).toEqual(['Cash', 'Credit card']);
    for (const ad of ['Pluxee', 'Komşu hesabı', '']) expect(hazirAd('odeme', ad)).toBe(ad);
    // Ödeme adı neden listesinde aranmaz
    expect(hazirAd('neden', 'Nakit')).toBe('Nakit');
  });

  it('adisyon etiketi: türü ve masa sözcüğü çevrilir, müşterinin adı ve salondaki masanın adı çevrilmez', () => {
    ingilizce();
    expect(['Tezgâh #3', 'Gel-al · Ayşe', 'Masa 12', 'No 34', 'Bahçe 4'].map((s) => etiketAdi(s))).toEqual(['Counter #3', 'Pickup · Ayşe', 'Table 12', 'No. 34', 'Bahçe 4']);
    expect(etiketAdi('Masa 12', true)).toBe('Masa 12');
  });

  it('canlı olayın metni kalıbından tanınır; tanınmayan metin olduğu gibi', () => {
    ingilizce();
    expect(canliMetin('Tezgâh #3 · 1 ürün hazır')).toBe('Counter #3 · 1 item ready');
    expect(canliMetin('Tezgâh #3 · 2 ürün hazır')).toBe('Counter #3 · 2 items ready');
    expect(canliMetin('Yazarkasada ödendi')).not.toMatch(TURKCE);
    expect(canliMetin('Cihazdan yanıt alınamadı')).toBe('No reply from the device');
    expect(canliMetin('Bilinmeyen bir metin')).toBe('Bilinmeyen bir metin');
  });
});

describe('sunucunun hatası', () => {
  it('cihazın nedeni kişinin dilinde, cihazın kendi yazdığı metin olduğu gibi', () => {
    const veri = (neden: string) => ({ error: `Yazarkasaya gönderilemedi: ${neden}`, code: 'okc_send', anahtar: 'hata.yazarkasa.gonderilemedi', degerler: { neden } });
    expect(hataCevirisi('okc_send', 502, veri('Token köprüsü çalışmıyor'), 'en')).toBe('Couldn’t send to the fiscal register: The Token bridge isn’t running');
    expect(hataCevirisi('okc_send', 502, veri('HATA 0x21'), 'en')).toBe('Couldn’t send to the fiscal register: HATA 0x21');
  });

  it('POS cihazını yeniden başlatma satırı iki dilde de iletiden ayrılır', () => {
    const metin = `Cihazdan yanıt alınamadı. ${POS_YENIDEN_BASLAT}`;
    expect(posIletisiBol(metin)).toEqual({ ileti: 'Cihazdan yanıt alınamadı', yonlendirme: POS_YENIDEN_BASLAT });
    const ing = en['odeme.posYenidenBaslat']!;
    expect(posIletisiBol(cevir('en', 'sunucu.okc.yenidenBaslat', { neden: 'No reply from the device' }), ing)).toEqual({ ileti: 'No reply from the device', yonlendirme: ing });
    // Canlı olay Türkçe gelir: İngilizce görende de ayrılır, kalanını ekran çevirir
    expect(posIletisiBol(metin, ing)).toEqual({ ileti: 'Cihazdan yanıt alınamadı', yonlendirme: ing });
  });
});

describe('mağazada kafe sözü yok', () => {
  it('çalışanlar notu ve deneme gününün silinmesi şubenin profiline göre', () => {
    for (const s of [tr, en]) {
      expect(s['calisanlar.magazaNot']).not.toMatch(/yemek kartı|meal card/);
      expect(s['calisanlar.kafeNot']).toMatch(/yemek kartı|meal card/);
      expect(s['denemeGunu.magazaMetin']!.replace(/\{\w+\}/g, '')).not.toMatch(/kafe|café|adisyon|\bbills?\b/);
      expect(s['denemeGunu.kafeMetin']).toMatch(/kafede|café/);
    }
  });
});

describe('kaynakTr (kaynağı denetleyen testlerin yardımcısı)', () => {
  it('sözlükten gelen metni Türkçe yazılmış gibi gösterir', () => {
    expect(kaynakTr(`<b title={t('numpad.temizle')}>{tt('numpad.geriSil')}</b>`)).toBe('<b title="Temizle">Geri sil</b>');
    expect(kaynakTr(`x ? t('numpad.temizle') : t('numpad.hane', { sayi: f(a, { b: 1 }) })`)).toBe("x ? 'Temizle' : `${f(a, { b: 1 })} hane girildi`");
    expect(kaynakTr("t('yok.boyle.anahtar')")).toBe("t('yok.boyle.anahtar')");
  });
});
