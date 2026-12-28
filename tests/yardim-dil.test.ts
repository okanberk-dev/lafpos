import { describe, expect, it } from 'vitest';
import { cevir, en, tr } from '@shared/dil';
import { ALL_PERMISSIONS, type Permission, ROLE_DEFAULTS } from '@shared/permissions';
import type { SubeProfili } from '@shared/profil';
import { TERIM_BOLUMLERI, TERIMLER, terimlerBolumlu } from '@shared/terimler';
import { answerParts, answerText, FAQ_GROUPS, type FaqContext, faqFor, faqGrupAdi, terimGorunur } from '../src/lib/faq';
import { FAQ_EN, KAFE_ADLARI } from '../src/lib/faq-en';

/** Yardım (sık sorulan sorular ve terimler) kişinin dilinde (K4): aynı kişiye iki dilde aynı sorular görünür */
const TURKCE = /[çğıöşüÇĞİÖŞÜ]/;
const MAGAZA = { v: 1, ulke: 'KE', isTuru: 'perakende', sektor: 'ev_yasam', paraBirimi: 'KES', yerel: 'en-KE', kesir: 2, dil: 'en', ozellikler: ['barkod'] } as unknown as SubeProfili;
/** Etiket basımı açık mağaza: "Etiket nasıl basılır?" yalnız onda */
const ETIKETLI = { ...MAGAZA, ozellikler: ['barkod', 'etiket'] } as unknown as SubeProfili;
const ctx = (perms: Iterable<Permission>, opts: Partial<FaqContext> = {}): FaqContext => {
  const set = new Set(perms);
  return { can: (p) => set.has(p), tips: false, bar: true, ...opts };
};
const SETLER = [...Object.values(ROLE_DEFAULTS), ...ALL_PERMISSIONS.map((p) => [p]), ...ALL_PERMISSIONS.map((p) => ALL_PERMISSIONS.filter((x) => x !== p))];
const BAGLAMLAR = SETLER.flatMap((p) => [ctx(p), ctx(p, { tips: true }), ctx(p, { bar: false }), ctx(p, { bar: false, profil: MAGAZA }), ctx(p, { bar: false, profil: ETIKETLI })]);

describe('sık sorulan soruların İngilizcesi', () => {
  it('her sorunun İngilizcesi var; aynı kişiye aynı sorular aynı sırayla', () => {
    const hepsi = new Set<string>();
    for (const c of BAGLAMLAR) {
      const ing = faqFor({ ...c, dil: 'en' });
      expect(ing.map((i) => [i.id, i.group])).toEqual(faqFor(c).map((i) => [i.id, i.group]));
      for (const i of ing) hepsi.add(i.id);
    }
    expect([...hepsi].sort()).toEqual(Object.keys(FAQ_EN).sort());
  });

  it('etiket sorusu yalnız etiket basımı açık mağazada ve etiket yetkisiyle', () => {
    const var_ = (c: FaqContext) => faqFor(c).some((i) => i.id === 'etiket');
    expect(var_(ctx(['etiket.bas'], { bar: false, profil: ETIKETLI }))).toBe(true);
    expect(var_(ctx(ALL_PERMISSIONS.filter((x) => x !== 'etiket.bas'), { bar: false, profil: ETIKETLI }))).toBe(false);
    expect(var_(ctx(ALL_PERMISSIONS, { bar: false, profil: MAGAZA }))).toBe(false);
    expect(var_(ctx(ALL_PERMISSIONS))).toBe(false);
  });

  it('dil verilmezse ve Türkçede yanıt aynı', () => {
    for (const c of BAGLAMLAR) expect(faqFor({ ...c, dil: 'tr' })).toEqual(faqFor(c));
  });

  it('etiket yanıtı eski fiyatın iki yerini de söyler: panelden gelen ürün panelde, kasada açılan ürün Yönetim › Ürünler’de', () => {
    const yanit = (dil: 'tr' | 'en') => faqFor(ctx(['etiket.bas'], { bar: false, profil: ETIKETLI, dil })).find((i) => i.id === 'etiket')!.answer;
    expect(yanit('tr')).toMatch(/panelden gelen üründe Asil yönetim panelinde, kasada açılan üründe \[\[Yönetim › Ürünler\]\]/);
    expect(yanit('en')).toMatch(/items from the panel it is changed in the Asil panel, for items created on the till in \[\[Admin › Products\]\]/);
  });

  it('İngilizcede Türkçe harf, tutar ve kapanmamış etiket yok; soru ? ile, yanıt nokta ile biter', () => {
    for (const c of BAGLAMLAR) {
      for (const i of faqFor({ ...c, dil: 'en' })) {
        const metin = `${i.question} ${answerText(i.answer)}`;
        expect(metin, i.id).not.toMatch(TURKCE);
        expect(metin, i.id).not.toMatch(/₺|\[\[|\]\]|undefined| {2}/);
        expect(i.question, i.id).toMatch(/\?$/);
        expect(i.answer, i.id).toMatch(/[.)]$/);
      }
    }
  });

  it('yanıtın andığı her ad İngilizce ekranda var', () => {
    const adlar = new Set<string>(Object.values(en));
    const eksik = new Set<string>();
    for (const c of BAGLAMLAR) for (const i of faqFor({ ...c, dil: 'en' })) for (const p of answerParts(i.answer)) if ('label' in p) for (const l of p.label) if (!adlar.has(l)) eksik.add(`${i.id}: ${l}`);
    expect([...eksik]).toEqual([]);
  });

  it('indirim: mağazada hazır neden yalnız boş alana yüzde yazar, kafede her zaman', () => {
    const yanit = (dil: 'tr' | 'en', magaza: boolean) => answerText(faqFor({ ...ctx(ALL_PERMISSIONS, magaza ? { bar: false, profil: MAGAZA } : {}), dil }).find((i) => i.id === 'indirim')!.answer);
    expect(yanit('tr', true)).toContain('hazır bir neden, alan boşsa yüzdesini kendiliğinden yazar; yazdığınız indirimi değiştirmez');
    expect(yanit('en', true)).toContain('a ready-made reason fills in its percentage only when the field is empty; it does not change what you typed');
    expect(yanit('tr', false)).toContain('hazır bir neden seçerseniz yüzdesi kendiliğinden yazılır');
    expect(yanit('en', false)).toContain('if you choose a ready-made reason, its percentage fills in by itself');
  });

  it('mağaza şubesinde yanıtın andığı düğmeler perakende ekranınındır, "bill" değil "sale" denir', () => {
    const c = ctx(ALL_PERMISSIONS, { bar: false, profil: MAGAZA });
    const adlar = (d: 'tr' | 'en', id: string) => answerParts(faqFor({ ...c, dil: d }).find((i) => i.id === id)?.answer ?? '').flatMap((p) => ('label' in p ? p.label : []));
    for (const [d, soz] of [['en', en], ['tr', tr]] as const) {
      expect(adlar(d, 'iptal')).toEqual([soz['perakende.satirSil']]);
      expect(adlar(d, 'indirim')).toEqual([soz['perakende.islemler'], soz['perakende.satisIndirimi'], soz['perakende.satiraIndirim']]);
      expect(adlar(d, 'acik-hesap')).toEqual([soz['perakende.islemler'], soz['perakende.musteriSec'], soz['perakende.odemeAl'], soz['nav.musteriler.ad']]);
      expect(adlar(d, 'tukendi')).toEqual([soz['nav.yonetim.ad'], soz['yonetim.bolum.menu.ad'], soz['urunDurum.tukendiIsaretle'], soz['urunDurum.satisaAc']]);
    }
    // Kafenin satış ekranındaki adlar mağazada hiç geçmez (perakendede de olan "Cancel" gibi ortak adlar dışında)
    const KAFE_ONEKLERI = /^(siparis|sepet|barEkrani|platformSerit|siteUyari|egitimCihazi|odeme|yazarkasa)\./;
    const ortak = new Set<string>(Object.entries(en).filter(([k]) => !KAFE_ONEKLERI.test(k)).map(([, v]) => v));
    const kafe = new Set<string>(Object.values(KAFE_ADLARI).filter((a) => !ortak.has(a)));
    expect(kafe.size).toBeGreaterThan(8);
    for (const p of [ALL_PERMISSIONS, ...Object.values(ROLE_DEFAULTS)]) {
      for (const i of faqFor(ctx(p, { bar: false, profil: MAGAZA, dil: 'en' }))) {
        expect(`${i.question} ${answerText(i.answer)}`, i.id).not.toMatch(/\bbills?\b|press and hold/i);
        for (const x of answerParts(i.answer)) if ('label' in x) for (const l of x.label) expect(kafe.has(l), `${i.id}: ${l}`).toBe(false);
      }
      for (const i of faqFor(ctx(p, { bar: false, profil: MAGAZA }))) expect(`${i.question} ${answerText(i.answer)}`, i.id).not.toMatch(/adisyon|basılı tut/i);
    }
  });

  it('siteye bağlı olmayan mağazada hiçbir yanıt siteyi, online siparişi ya da kafeyi anmaz; kafede anılır', () => {
    const metin = (dil: 'tr' | 'en', profil?: SubeProfili) => faqFor(ctx(ALL_PERMISSIONS, { bar: false, profil, dil })).map((i) => `${i.id}: ${i.question} ${answerText(i.answer)}`);
    // Yönetim bölümünün adı ("Site ve Asil paneli") mağazada da böyledir
    const adsiz = (s: string) => s.replaceAll(cevir('tr', 'yonetim.bolum.entegrasyon.ad'), '').replaceAll(cevir('en', 'yonetim.bolum.entegrasyon.ad'), '');
    expect(metin('tr', MAGAZA).filter((s) => /\bsite|online|kafe/i.test(adsiz(s)))).toEqual([]);
    expect(metin('en', MAGAZA).filter((s) => /website|online|caf[eé]/i.test(adsiz(s)))).toEqual([]);
    const yanit = (dil: 'tr' | 'en', id: string, profil?: SubeProfili) => faqFor(ctx(ALL_PERMISSIONS, { profil, dil })).find((i) => i.id === id)!.answer;
    expect(yanit('tr', 'internet')).toContain('(Asil yönetim paneline gün sonu ve mal girişi, sitenin Tükendi bilgisi, Uzaktan özeti)');
    expect(yanit('tr', 'internet', MAGAZA)).toContain('(Asil yönetim paneline gün sonu, Uzaktan özeti)');
    expect(yanit('en', 'internet')).toContain('(the end of day and goods received entries to the Asil admin panel, Sold out for the website, the summary for Uzaktan)');
    expect(yanit('en', 'internet', MAGAZA)).toContain('(the end of day to the Asil admin panel, the summary for Uzaktan)');
    expect(yanit('tr', 'lafmaliyet')).toContain('çalışanlar gider. Sitede ödenmiş online siparişler satış listesine girmez. İnternet yoksa');
    expect(yanit('tr', 'lafmaliyet', MAGAZA)).toContain('çalışanlar gider. İnternet yoksa');
    expect(yanit('en', 'lafmaliyet')).toContain('Online orders paid on the website don’t go into the sales list.');
  });

  it('mağazada ciro dışı kapatma yok; tükendi ürünleri yönetene anlatılır', () => {
    const ids = (p: Iterable<Permission>, profil?: SubeProfili) => faqFor(ctx(p, { bar: false, profil })).map((i) => i.id);
    expect(ids(ALL_PERMISSIONS)).toContain('ikram');
    expect(ids(ALL_PERMISSIONS, MAGAZA)).not.toContain('ikram');
    expect(ids(['urun.tukendi'])).toContain('tukendi');
    expect(ids(['urun.tukendi'], MAGAZA)).not.toContain('tukendi');
    expect(ids(['menu.yonet'], MAGAZA)).toContain('tukendi');
  });

  it('hesap bölmede iki ayrı "Split" karışmaz: adisyonunki yoluyla yazılır', () => {
    const yanit = faqFor(ctx(ALL_PERMISSIONS, { dil: 'en' })).find((i) => i.id === 'hesap-bol')!.answer;
    expect(yanit).toMatch(/use \[\[Actions › Split\]\] on the bill/);
    expect(yanit.match(/\[\[Split\]\]/g)).toHaveLength(1);
  });

  it('maliyet, kasa rakamı ve kafe konuları İngilizcede de yalnız görebilene', () => {
    for (const c of BAGLAMLAR) {
      const metin = faqFor({ ...c, dil: 'en' }).map((i) => `${i.question} ${answerText(i.answer)}`).join(' ');
      if (!c.can('rapor.maliyet')) expect(metin).not.toMatch(/\bprofit\b/i);
      if (!c.can('kasa.rakam') && !c.can('rapor.gor')) expect(metin).not.toMatch(/expected|Interim report \(X\)/i);
      if (c.profil) expect(metin).not.toMatch(/\bbar\b|meal card|Pavo|café/i);
    }
  });

  it('grup ve bölüm adları', () => {
    expect(FAQ_GROUPS.map((g) => faqGrupAdi(g, null))).toEqual(FAQ_GROUPS.map((g) => g.label));
    expect(FAQ_GROUPS.map((g) => faqGrupAdi(g, null, 'en'))).toEqual(['Day and till', 'Sales and payments', 'Bar and orders', 'Devices and internet', 'Staff, permissions and reports']);
    expect(faqGrupAdi(FAQ_GROUPS[2], MAGAZA, 'en')).toBe('Orders');
    expect(terimlerBolumlu().map((b) => b.ad)).toEqual([...TERIM_BOLUMLERI]);
    for (const b of terimlerBolumlu('en')) {
      expect(b.ad).not.toMatch(TURKCE);
      for (const x of b.terimler) expect(`${x.tanim.ad} ${x.tanim.aciklama}`, x.id).not.toMatch(TURKCE);
    }
    expect(tr['yardim.baslik']).toBe('Sık sorulan sorular');
  });

  it('terimler şubenin profiline göre: kafede hepsi, mağazada siteyi, menü geçişini ve yurt dışında yazarkasayı anan yok', () => {
    const adlar = (dil: 'tr' | 'en', profil?: SubeProfili) => terimlerBolumlu(dil).flatMap((b) => b.terimler).filter((x) => terimGorunur(x.id, profil));
    expect(adlar('tr')).toHaveLength(Object.keys(TERIMLER).length);
    const magaza = adlar('en', MAGAZA);
    expect(magaza.map((x) => x.id)).toEqual(expect.arrayContaining(['kör sayım', 'devir', 'z raporu', 'anahtar', 'sürüm sabitleme']));
    for (const x of magaza) expect(`${x.tanim.ad} ${x.tanim.aciklama}`, x.id).not.toMatch(/website|caf[eé]|training device|transition/i);
    for (const x of adlar('tr', MAGAZA)) expect(`${x.tanim.ad} ${x.tanim.aciklama}`, x.id).not.toMatch(/\bsite|kafe|ÖKC/i);
    // Türkiye'deki mağaza yazarkasa kullanır
    const trMagaza = { ...MAGAZA, ulke: 'TR', paraBirimi: 'TRY', dil: 'tr' } as SubeProfili;
    expect(adlar('tr', trMagaza).map((x) => x.id)).toContain('ÖKC');
    expect(adlar('tr', trMagaza).map((x) => x.id)).not.toContain('geçiş raporu');
  });
});
