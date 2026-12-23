import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import ts from 'typescript';
import { afterEach, describe, expect, it } from 'vitest';
import { COMP_CLOSE_LABEL, COMP_CONFIRM_LABEL, COMP_DONE_TOAST, COMP_HINT, COMP_KINDS, COMP_LABEL, compCloseSubtitle } from '../shared/comp';
import { cevir, type DilAnahtari, en, etkinDiliKur, tr } from '../shared/dil';
import { ORDER_TYPE_LABEL } from '../shared/labels';
import { PHONE_MEAL_TITLE } from '../shared/odeme-onay';
import { COURIER_LABEL, PLATFORM_LABEL, REJECT_REASONS } from '../shared/platforms';
import { POS_YENIDEN_BASLAT, posIletisiBol } from '../shared/pos-yonlendirme';
import { PROFIL_KAPI_ANAHTARLARI, PROFIL_KAPILARI, profilKapaliMetni, profilKapaliNedeni } from '../shared/profil-ekranlari';
import { callText } from '../shared/service-mode';
import { tableCallReasonText } from '../shared/site-alerts';
import { hataCevirisi } from '../src/lib/api';
import { cagriNedeni, canliMetin, compAdi, compAlt, compBitti, compIpucu, compKapat, compOnay, etiketAdi, hazirAd, kalemNotu, nedenAdi, secenekMetni, turAdi } from '../src/lib/kafe-dil';
import { kaynakTr } from './kaynak-tr';
import { terimsiz } from './dil-terimleri';

/**
 * Kafenin satış, ödeme, bar ve gün sonu ekranları ekranı kullanan kişinin dilinde (docs/10-DIL.md). Kişisi dil seçmemiş
 * ya da Türkçe seçmiş kasada ekran eskisinin aynısı: ortak sabitlerden sözlüğe kopyalanan her Türkçe metin kaynağıyla
 * karşılaştırılır. Sunucunun kayda ve olaya yazdığı metin, işletmenin yazdığı ad ve kâğıt değişmez.
 */
const ingilizce = () => etkinDiliKur('en');
afterEach(() => etkinDiliKur('tr'));

const kaynak = (yol: string) => readFileSync(join(__dirname, '..', yol), 'utf8');
const TURKCE = /[çğıöşüÇĞİÖŞÜ]/;
const ONEKLER = ['masalar.', 'oda.', 'siparis.', 'sepet.', 'adisyonGrup.', 'cirodisi.', 'cagri.', 'canli.', 'hazirAd.', 'rezOdeme.', 'urunPaneli.', 'secenek.', 'numarator.', 'onlineSerit.', 'hazirSerit.', 'yeniSatis.', 'masaIslem.', 'odenmez.', 'yazarkasa.', 'odeme.', 'calisanlar.', 'denemeGunu.', 'gunFoto.', 'siteUyari.', 'platformSerit.', 'barEkrani.', 'egitimCihazi.', 'rezervasyon.', 'cagriEkrani.'];
/** Resmi terim İngilizcenin yanında ayraçta özgün adıyla durur */
const RESMI = / \((?:bilgi fişi|mali fiş|yemek kartı|ÖKC)\)/g;

describe('sözlük', () => {
  it('her anahtarın İngilizcesi var; resmi terimin ayraçtaki özgün adı dışında Türkçe harf ve düz kesme işareti yok', () => {
    const anahtarlar = (Object.keys(tr) as DilAnahtari[]).filter((k) => ONEKLER.some((o) => k.startsWith(o)));
    expect(anahtarlar.length).toBeGreaterThan(500);
    expect(anahtarlar.filter((k) => !en[k])).toEqual([]);
    expect(anahtarlar.filter((k) => TURKCE.test(terimsiz(en[k]!.replace(RESMI, ''))))).toEqual([]);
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

describe('sözcükler', () => {
  it('ayraç iki dilde aynı yerde: başta ya da sonda duran " · " tek dilde kalmaz', () => {
    const uc = (s: string) => [/^[\s·]*/.exec(s)![0], /[\s·]*$/.exec(s)![0]];
    expect((Object.keys(en) as DilAnahtari[]).filter((k) => `${tr[k]}${en[k]}`.includes('·') && `${uc(tr[k])}` !== `${uc(en[k]!)}`)).toEqual([]);
  });

  it('tekil: bir ürünlük sipariş, son porsiyon, bekleyen tek ürün, bir satışlık deneme günü', () => {
    const bir = { sayi: 1, urun: 'Latte', grup: 'Milk', enAz: 1, adisyon: 1, odeme: 1, hareket: 1 };
    expect(cevir('en', 'siparisler.urunTek', bir)).toBe('1 item');
    expect(cevir('en', 'hata.adisyon.porsiyon', bir)).toBe('Latte: only 1 left');
    expect(cevir('en', 'siparis.bekliyorTek', bir)).toMatch(/1 item waiting, it will be sent on its own/);
    for (const k of ['denemeGunu.kafeMetin', 'denemeGunu.magazaMetin', 'hata.secenek.enCok', 'hata.bolme.enAz'] as const) expect(cevir('en', k, bir), k).not.toMatch(/\b1 [a-z]+( [a-z]+)?s\b/);
    // Sayıyı "ürün" sözcüğüyle yazan ekran tekili de bilir
    for (const f of ['src/pages/FloorPage.tsx', 'src/pages/OrdersPage.tsx', 'src/pages/orders/ClosedOrders.tsx']) expect(kaynak(f), f).toMatch(/=== 1 \? 'siparisler\.urunTek' : 'siparisler\.urun'/);
  });

  it('bir işin tek adı var: ödeme iptali "cancel", mali fiş ve silinen satır "void", rezervasyon "booking"', () => {
    const e = (on: string) => (Object.keys(en) as DilAnahtari[]).filter((k) => k.startsWith(on)).map((k) => en[k]!);
    // Platformun iptalinde kasiyerin yapacağı: ödeme penceresindeki "Cancel payment"
    expect([...e('platformSerit.'), en['hata.paket.odemeVar']!].filter((s) => /refund/i.test(s))).toEqual([]);
    expect(en['odeme.iptalEt']).toBe('Cancel payment');
    for (const k of ['yazarkasa.fisIptal', 'canli.okcFisIptal', 'siparisler.dokum.fisIptal', 'musteriler.not.fisIptali', 'siparisler.iptal.metinYazarkasa'] as const) expect(en[k], k).toMatch(/void/i);
    for (const k of ['sepet.iptalNeden', 'sepet.iptalEdildi', 'sepet.iptalEt', 'sepet.onayIptal', 'adisyonGrup.iptal', 'siparisler.dokum.iptalNeden'] as const) expect(en[k], k).toMatch(/^Void|voided$/);
    // DHCP'nin "reservation"ı ağ terimidir
    expect((Object.keys(en) as DilAnahtari[]).filter((k) => /reservation/i.test(en[k]!) && !/DHCP/.test(en[k]!))).toEqual([]);
    expect(en['rezervasyon.baslik']).toBe(en['nav.rezervasyon.baslik']);
    expect([...e('oda.'), ...e('rezOdeme.')].filter((s) => /kiosk/i.test(s))).toEqual([]);
  });

  it('mağazada da görünen gün metinleri "bill" demez', () => {
    for (const k of ['calisanlar.kayittan', 'sunucu.deneme.capraz'] as const) expect(en[k], k).not.toMatch(/\bbills?\b/i);
  });
});

describe('ekranda gösterilen kayıttaki ad çevrilmeden yazılmaz', () => {
  // Kâğıda giden (`sizeLabel={…}`) ve sunucuya yollanan değer kayıttaki hâlidir; ekrana yazılan `hazirAd`, `nedenAdi` ya da `secenekMetni`'nden geçer
  const EKRANLAR = ['src/pages/FloorPage.tsx', 'src/pages/KitchenPage.tsx', 'src/pages/OrdersPage.tsx', 'src/pages/CustomersPage.tsx', 'src/components/PlatformInbox.tsx', 'src/pages/cash/OpenChecks.tsx', 'src/pages/cash/ZView.tsx', 'src/pages/cash/CashCount.tsx', 'src/pages/orders/ClosedOrders.tsx', ...['CartPanel', 'OdenmezModal', 'OptionsModal', 'OrderPage', 'PaymentModal', 'ProductPanel', 'TableOps'].map((a) => `src/pages/order/${a}.tsx`), 'src/pages/order/perakende/SatirPenceresi.tsx', 'src/pages/order/perakende/PerakendeSatis.tsx'];
  // Kayıttaki neden yalnız `nedenAdi`'ndan geçer: `hazirAd` sunucunun yazdığını ("Getir Yemek kampanyası") tanımaz
  const NEDEN = /\.(voidReason|compReason|discountReason|refundReason)$/;
  // Gönderilmiş satırın ve adisyonun notu; gönderilmemiş satırın (`l`), müşterinin ve rezervasyonun notunu kişi yazar
  const NOT = /^(i|item|order|p)\.note$/;
  const HAM = /\.(methodName|optionsText)$|\.sizeLabels(\.\w+|\[.+\])$/;
  const ceviren = (metin: string) => (NEDEN.test(metin) ? /^nedenAdi$/ : NOT.test(metin) ? /^(kalemNotu|siparisNotu)$/ : HAM.test(metin) ? /^(hazirAd|secenekMetni)$/ : null);

  it.each(EKRANLAR)('%s', (dosya) => {
    const sf = ts.createSourceFile(dosya, kaynak(dosya), ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
    const ham: string[] = [];
    const gez = (n: ts.Node): void => {
      if ((ts.isPropertyAccessExpression(n) || ts.isElementAccessExpression(n)) && yazilir(n, ceviren(n.getText()))) ham.push(n.getText());
      ts.forEachChild(n, gez);
    };
    gez(sf);
    expect(ham).toEqual([]);
    // Hazır neden düğmeleri ve ödeme türü seçenekleri
    for (const m of kaynak(dosya).matchAll(/(?:[rR]easons|nedenler|collectMethods)\.map\(\((\w+)\) => \(([\s\S]*?)\n\s*\)\)/g)) expect(m[2], m[0].slice(0, 60)).not.toMatch(new RegExp(`(^|[^=])\\{${m[1]}(\\.name)?\\}`));
  });

  it('bildirimin kapatma düğmesi, sitenin oda nedeni ve müşteriye giden etiket de sabit Türkçe değil', () => {
    expect(kaynak('src/lib/toast.tsx')).toContain("aria-label={tt('ui.kapat')}");
    // Kasa sunucusunun nedeni yalnız `sunucuMetni`'nden geçerek yazılır
    expect(kaynak('src/pages/order/RoomBox.tsx').match(/karaoke\.data\??\.message/g)).toHaveLength(1);
    expect(kaynak('src/pages/order/RoomBox.tsx')).toContain('sunucuMetni(dil, karaoke.data?.message)');
    // Müşteri ekranının etiketi şubenin dilinde; Türkçesi eskisiyle aynı
    expect(kaynak('src/pages/order/OrderPage.tsx')).toMatch(/displayLabel = order \? \(table\?\.name \?\? \(call \? cevir\(subeDili/);
    expect([cevir('tr', 'fis.masaNo', { no: '12' }), cevir('tr', 'siparisler.no', { no: 34 })]).toEqual([callText({ kind: 'masa', value: '12' }), callText({ kind: 'numara', value: '34' })]);
  });

  /** Değer ekrana mı gidiyor: JSX'in içinde ya da çevirinin değeri; koşulun kendisi, çevrilen ve kâğıda giden sayılmaz */
  function yazilir(n: ts.Node, cevirir: RegExp | null): boolean {
    if (!cevirir) return false;
    for (let c: ts.Node = n, p = n.parent; p; c = p, p = p.parent) {
      if (ts.isCallExpression(p) && ts.isIdentifier(p.expression) && cevirir.test(p.expression.text)) return false;
      if (ts.isConditionalExpression(p) && p.condition === c) return false;
      if (ts.isBinaryExpression(p) && p.left === c && p.operatorToken.kind !== ts.SyntaxKind.QuestionQuestionToken) return false;
      if (ts.isJsxAttribute(p)) return /^(title|subtitle|label|aria-label|l)$/.test(p.name.getText());
      if (ts.isJsxExpression(p) || (ts.isCallExpression(p) && /^tt?$/.test(p.expression.getText()))) return !ts.isJsxExpression(p) || !ts.isJsxAttribute(p.parent) || /^(title|subtitle|label|aria-label|l)$/.test(p.parent.name.getText());
      if (ts.isArrowFunction(p) || ts.isFunctionLike(p)) return false;
    }
    return false;
  }
});

describe('kayıttaki ad ve sunucunun metni', () => {
  it('Türkçede hepsi olduğu gibi döner', () => {
    for (const s of ['Tezgâh #3', 'Masa 12', 'No 34', 'Bahçe 4', 'Tezgâh #3 · 2 ürün hazır']) expect([etiketAdi(s), canliMetin(s)]).toEqual([s, s]);
    expect(hazirAd('odeme', 'Nakit')).toBe('Nakit');
  });

  it('kurulumun yazdığı ad kişinin dilinde; işletmenin yazdığı ad olduğu gibi', async () => {
    const { PUBLIC_DEFAULTS } = await import('../server/lib/settings');
    const nedenler = (['voidReasons', 'compReasons', 'odenmezReasons', 'zayiReasons', 'discountReasons'] as const).flatMap((k) => PUBLIC_DEFAULTS[k]);
    ingilizce();
    for (const n of nedenler) expect(hazirAd('neden', n), n).not.toBe(n);
    for (const b of Object.values(PUBLIC_DEFAULTS.sizeLabels)) expect(hazirAd('boy', b), b).not.toBe(b);
    expect([hazirAd('odeme', 'Nakit'), hazirAd('odeme', 'Kredi kartı')]).toEqual(['Cash', 'Credit card']);
    for (const ad of ['Pluxee', 'Komşu hesabı', '']) expect(hazirAd('odeme', ad)).toBe(ad);
    // Ödeme adı neden listesinde aranmaz
    expect(hazirAd('neden', 'Nakit')).toBe('Nakit');
  });

  it('adisyon etiketi: türü ve masa sözcüğü çevrilir, müşterinin adı ve salondaki masanın adı çevrilmez', () => {
    ingilizce();
    expect(['Tezgâh #3', 'Gel-al · Ayşe', 'Masa 12', 'No 34', 'Bahçe 4'].map((s) => etiketAdi(s))).toEqual(['Counter #3', 'Pickup · Ayşe', 'Table 12', 'No 34', 'Bahçe 4']);
    expect(etiketAdi('Masa 12', true)).toBe('Masa 12');
  });

  it('nedeni sunucu yazdıysa da kişinin dilinde; içindeki neden de çevrilir, yazılan neden olduğu gibi', () => {
    const nedenler = ['Müşteri vazgeçti', 'Kasada ödendi', 'Sitede iptal edildi', 'Adisyon iptali', 'Yazarkasada fiş iptal edildi', 'İade: Yanlış giriş', `${PLATFORM_LABEL.getir} iptal etti`, `${PLATFORM_LABEL.getir} iptal etti: Doğum günü`, `${PLATFORM_LABEL.trendyol} kampanyası`];
    for (const n of nedenler) expect(nedenAdi(n)).toBe(n);
    ingilizce();
    for (const n of nedenler) expect(nedenAdi(n), n).not.toMatch(TURKCE);
    expect(nedenAdi('İade: Yanlış giriş')).toBe('Return: Entered by mistake');
    for (const n of ['Tabak kırıldı', 'Bayram kampanyası', 'İade: tabak kırıldı'.slice(6), '']) expect(nedenAdi(n)).toBe(n);
  });

  it('kaydın seçenek metninde programın sözcükleri çevrilir, seçeneğin adı çevrilmez', () => {
    const metin = '2 şeker · Koyu kavrum · Yulaf sütü · +1 shot';
    expect(secenekMetni(metin)).toBe(metin);
    ingilizce();
    expect(secenekMetni(metin)).toBe('sugar × 2 · Koyu roast · Yulaf sütü · +1 shot');
    expect(secenekMetni('Şekerli · Az şeker')).toBe('Şekerli · Az şeker');
    expect(secenekMetni('')).toBe('');
    // Oda ücretinin satırı: süre ve sitedeki rezervasyonun bloğu
    expect(['2 sa 15 dk', '45 dk', '2 sa', 'aşan 15 dk (2 sa sitede ödendi)', 'aşım yok (2 sa sitede ödendi)', '2 sa rezervasyon + 1 sa 5 dk', '2 sa rezervasyon'].map((s) => secenekMetni(s))).toEqual(['2 h 15 min', '45 min', '2 h', '15 min over (2 h paid on the website)', 'no extra time (2 h paid on the website)', '2 h booking + 1 h 5 min', '2 h booking']);
    expect([kalemNotu('Site rezervasyonu K7QX'), kalemNotu('az şekerli olsun')]).toEqual(['Website booking K7QX', 'az şekerli olsun']);
    // Dil verilirse o dil: müşteri ekranı şubenin dilinde
    expect(secenekMetni(metin, 'tr')).toBe(metin);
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
    expect(hataCevirisi('okc_send', 502, veri('Token köprüsü çalışmıyor'), 'en')).toBe('Couldn’t send to the fiscal device: The Token bridge isn’t running');
    expect(hataCevirisi('okc_send', 502, veri('HATA 0x21'), 'en')).toBe('Couldn’t send to the fiscal device: HATA 0x21');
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
