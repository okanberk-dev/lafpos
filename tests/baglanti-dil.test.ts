import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { alanAdi, alanIpucu, checkConnValue, CONN_FIELDS, CONN_GROUPS, connField, grupAciklamasi, grupAdi } from '@shared/baglanti';
import { cevir, cevirisiVar, type DilAnahtari, en, tr } from '@shared/dil';
import { ESKI_ENV_ONEKI, SITE_ANAHTAR_ENV } from '@shared/eski-adlar';
import { PANEL_ADI } from '@shared/platform-panel';
import { ENV_ONEKI, PANEL_ANAHTAR_METNI } from '@shared/pos-env';
import { SUBE_YOK_METNI } from '@shared/sube';
import { fmtTime } from '@shared/time';

/**
 * Bağlantı bilgileri ve Telefon bildirimleri kartı şubenin dilinde (KS37'nin ikinci parçası; ilk parça Denetim kaydı, Ağ,
 * Hata kaydı ve komut paleti, tests/yonetim-dil-ks37.test.ts): kartların ve alanların adı, açıklaması ve ipucu, değer
 * denetiminin iletileri, kurulum ve yapıştırma kartları, kaynak ve şube anahtarı satırları, bildirim kartı. Türkçesi eski
 * metnin harfi harfine aynısı (bu liste, kartların tablosu ve eski işlevlerin kopyası; Türkçe çizim önceki sürümle bayt
 * bayt aynı), İngilizcesinde Türkçe harf yok, yer tutucular aynı; kaynakta yorum dışında Türkçe metin kalmadı.
 *
 * Bilerek Türkçe: sunucunun yazdığı veri (kurulumun ve buluttan çekimin hatası, Merkez uyarısı), sunucunun değer denetimi
 * iletisi (dil verilmez), paket platformu sınamasının cümlesi (platformlar mağazada kapalı)
 */
const root = join(__dirname, '..');
const read = (p: string) => readFileSync(join(root, p), 'utf8');
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const load = (p: string): Promise<any> => import(/* @vite-ignore */ join(root, p));
const TURKCE_HARF = /[çğıöşüÇĞİÖŞÜ]/;
const ONEKLER = ['baglanti.', 'ag.bildirim.'];
const yerTutucular = (s: string) => [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();

/** Eski ekranların metinleri (KS37 öncesi; kartların ve alanların adı aşağıda tablodan): sözlüğün Türkçesi bunların aynısı */
const ESKI: [DilAnahtari, string][] = [
  ['baglanti.baslik', 'Bağlantı bilgileri'],
  ['baglanti.aciklama', '{liste} adresleri ve gizli kodları'],
  ['baglanti.ikili', '{liste} ve {son}'],
  ['baglanti.parca.panel', 'Asil yönetim paneli'],
  ['baglanti.parca.panelIlgi', 'Asil yönetim panelinin'],
  ['baglanti.parca.uzaktan', 'AsilPOS Uzaktan'],
  ['baglanti.parca.uzaktanIlgi', 'AsilPOS Uzaktan’ın'],
  ['baglanti.parca.site', 'site'],
  ['baglanti.parca.siteIlgi', 'sitenin'],
  ['baglanti.parca.token', 'Token'],
  ['baglanti.parca.tokenIlgi', 'Token’ın'],
  ['baglanti.parca.platform', 'paket platformları'],
  ['baglanti.parca.platformIlgi', 'paket platformlarının'],
  ['baglanti.alinamadi', 'Bağlantı bilgileri alınamadı'],
  ['baglanti.yukleniyor', 'Yükleniyor…'],
  ['baglanti.kaydedildiOto', 'Kaydedildi; AsilPOS yeni bilgilerle yeniden başlıyor'],
  ['baglanti.kaydedildiElle', 'Kaydedildi; sunucu yeniden başlatılınca geçerli olur'],
  ['baglanti.acildi', 'AsilPOS yeni bilgilerle açıldı'],
  ['baglanti.dosyadanBaslik', 'Bu kurulumda bilgiler ayarlar dosyasından girilir'],
  ['baglanti.dosyadanMetin', 'Panelden yazma Windows kurulumunda açıktır. Bu sunucuda bilgiler {dosya} dosyasına yazılır, sunucu yeniden başlatılır'],
  ['baglanti.yenidenBasliyor', 'AsilPOS yeni bilgilerle yeniden başlıyor'],
  ['baglanti.henuzGecerliDegil', 'Yeni bilgiler henüz geçerli değil'],
  ['baglanti.birkacSaniye', 'Birkaç saniye sürer; tabletler bu sırada bekler, siparişler kaybolmaz'],
  ['baglanti.yenidenBaslatinca', 'Sunucu yeniden başlatılınca geçerli olur'],
  ['baglanti.yalnizPatron', 'Bilgileri yalnız patron değiştirir; burada tanımlı olup olmadıkları görünür'],
  ['baglanti.pavoNotu', 'Pavo cihazının adresi ve seri numarası {baglanti}’tan girilir.'],
  ['baglanti.yazarkasaPos', 'Yazarkasa POS'],
  ['baglanti.gizliNotu', 'Gizli anahtarlar burada hiç gösterilmez; yalnız tanımlı olup olmadıkları'],
  ['baglanti.tanimli', 'Tanımlı'],
  ['baglanti.eksik', 'Eksik'],
  ['baglanti.bos', 'Boş'],
  ['baglanti.kaydet', 'Kaydet'],
  ['baglanti.kaldir', 'Bağlantıyı kaldır'],
  ['baglanti.kaldirildi', '{ad} bağlantısı kaldırıldı'],
  ['baglanti.kaldirSoru', '{ad} bağlantısı kaldırılsın mı'],
  ['baglanti.kaldirMetin', 'Adres ve anahtarlar ayarlar dosyasından silinir; AsilPOS bu sisteme bağlanmaz. Bilgileri yeniden yazarak geri açarsınız'],
  ['baglanti.paneldenTanimli', 'Panelden · tanımlı'],
  ['baglanti.buluttanTanimli', 'Buluttan · tanımlı'],
  ['baglanti.tanimliDegistir', 'Tanımlı · değiştirmek için yazın'],
  ['baglanti.tanimliDegil', 'Tanımlı değil'],
  ['baglanti.parolayiGoster', 'Parolayı göster'],
  ['baglanti.parolayiGizle', 'Parolayı gizle'],
  ['baglanti.anahtariGoster', 'Anahtarı göster'],
  ['baglanti.anahtariGizle', 'Anahtarı gizle'],
  ['baglanti.paneldenAl', 'Panelden şimdi al'],
  ['baglanti.yarimDakika', 'Yarım dakikada bir alınır'],
  ['baglanti.paneldenAlIpucu', 'Asil yönetim panelinde girilen anahtarları beklemeden alır ve bağlantıyı sınar'],
  ['baglanti.paneldenAlindi', 'Panelden alındı. {liste}'],
  ['baglanti.paneldenAlindiYok', 'Panelden alındı; Asil yönetim panelinde bu şube için paket servis anahtarı yok'],
  ['baglanti.subeAnahtari.varsayilanAd', 'ASILPOS_CLOUD_SECRET_<ŞUBE>'],
  ['baglanti.subeAnahtari.subesiz', 'Şube anahtarı kullanılmıyor: kasanın şubesi belli değil (Ayarlar ve yedek › Şube kimliği)'],
  ['baglanti.subeAnahtari.kisa', 'Şube anahtarı kullanılmıyor: en az 32 karakter olmalı'],
  ['baglanti.subeAnahtari.ortaklaAyni', 'Şube anahtarı ortak anahtarla aynı, kullanılmıyor: Vercel\'deki {ad} değerini yazın'],
  ['baglanti.subeAnahtari.buluttaYok', 'Şube anahtarı bulutta yok ya da farklı (Vercel\'de {ad}): şimdilik ortak anahtar kullanılıyor'],
  ['baglanti.subeAnahtari.kullaniliyor', 'Şube anahtarı kullanılıyor (Vercel\'de {ad})'],
  ['baglanti.subeAnahtari.denenmedi', 'Şube anahtarı tanımlı (Vercel\'de {ad}); ilk gönderimde denenir'],
  ['baglanti.subeGecersiz', 'Şube kimliği geçersiz: buluttan anahtar gelmez (Ayarlar ve yedek › Şube kimliği)'],
  ['baglanti.subeSatiri', 'Şube: {sube} · Vercel\'de {onek}_{sube}_… adıyla'],
  ['baglanti.kaynak.panel', 'Kaynak: Asil yönetim paneli'],
  ['baglanti.kaynak.panelYerel', 'Kaynak: Asil yönetim paneli ve yerel'],
  ['baglanti.kaynak.bulutYerel', 'Kaynak: bulut ve yerel'],
  ['baglanti.kaynak.bulut', 'Kaynak: bulut'],
  ['baglanti.kaynak.yerel', 'Kaynak: yerel'],
  ['baglanti.sonAlim', 'son alım {saat}'],
  ['baglanti.sonCekim', 'son çekim {saat}'],
  ['baglanti.sonBasariliCekim', 'son başarılı çekim {saat}'],
  ['baglanti.uzaktanKuruluDegil', 'AsilPOS Uzaktan kurulu değil'],
  ['baglanti.henuzCekilmediKucuk', 'buluttan henüz çekilmedi'],
  ['baglanti.tanimsizUzaktanYok', 'Tanımlı değil · AsilPOS Uzaktan kurulu değil, buluttan anahtar gelmez'],
  ['baglanti.tanimsizSubeGecersiz', 'Tanımlı değil · şube kimliği geçersiz'],
  ['baglanti.buluttanCekilemedi', 'Buluttan çekilemedi'],
  ['baglanti.buluttanHenuzCekilmedi', 'Buluttan henüz çekilmedi'],
  ['baglanti.sonCekimOlmadi', 'Son çekim olmadı'],
  ['baglanti.buSubedeYok', 'Bu şubede tanımlı değil · son çekim {saat}'],
  ['baglanti.kurulum.baslik', 'Şube kurulumu'],
  ['baglanti.kurulum.altBaslik', 'Asil yönetim panelinin şubeye özel kurulum bağlantısı: şube ve bağlantılar kendiliğinden gelir'],
  ['baglanti.kurulum.kuruldu', 'Kuruldu'],
  ['baglanti.kurulum.kurulamadi', 'Kurulamadı'],
  ['baglanti.kurulum.yenidenDenenecek', 'Yeniden denenecek'],
  ['baglanti.kurulum.bekliyor', 'Bekliyor'],
  ['baglanti.kurulum.elle', 'Elle kuruldu'],
  ['baglanti.kurulum.subeYok', 'Şube yok'],
  ['baglanti.kurulum.sube', 'Şube: {ad} ({sube})'],
  ['baglanti.kurulum.paneldenKuruldu', 'Asil yönetim panelinden kuruldu: {ad} ({sube}) · {zaman}'],
  ['baglanti.kurulum.yapilamadi', 'Kurulum yapılamadı'],
  ['baglanti.kurulum.henuzYapilamadi', 'Kurulum henüz yapılamadı'],
  ['baglanti.kurulum.bilinmeyenHata', 'Bilinmeyen hata'],
  ['baglanti.kurulum.hataSatiri', '{hata} · son deneme {zaman}'],
  ['baglanti.kurulum.yenidenDenenir', '; kod durdukça 5 dakikada bir yeniden denenir'],
  ['baglanti.kurulum.kodBekliyor', 'Kurulum kodu Asil yönetim paneline verilmeyi bekliyor: AsilPOS açılınca ve 5 dakikada bir denenir'],
  ['baglanti.kurulum.elleKurulan', 'Bu kasa Asil yönetim panelinin kurulum bağlantısıyla kurulmadı; şube Ayarlar ve yedek › Şube kimliği’nden'],
  ['baglanti.kurulum.merkezKapali', 'Merkez kapalı'],
  ['baglanti.yapistir.baslik', 'Hazır satırları yapıştır'],
  ['baglanti.yapistir.altBaslik', 'Size verilen ayar satırlarını (LAFMALIYET_URL=… gibi) olduğu gibi yapıştırın; hepsi tek seferde kaydedilir'],
  ['baglanti.yapistir.etiket', 'Ayar satırları'],
  ['baglanti.yapistir.kaydet', 'Satırları kaydet'],
  ['baglanti.yapistir.sonraGirilecek', 'Yalnız deneme bittikten sonra girilecek satırlar var ({liste}); şimdi yazılmadı'],
  ['baglanti.yapistir.taninanYok', 'Tanınan bir satır yok; satırlar ANAHTAR=değer biçiminde olmalı'],
  ['baglanti.yapistir.pavo', 'Pavo cihazı'],
  ['baglanti.yapistir.bilgi', '{sayi} bilgi'],
  ['baglanti.yapistir.kaydedildi', '{liste} kaydedildi'],
  ['baglanti.yapistir.sonraYazilmadi', 'Deneme bittikten sonra girilecekler şimdi yazılmadı: {liste}'],
  ['baglanti.yapistir.taninmayan', 'Tanınmayan satırlar yazılmadı: {liste}'],
  ['baglanti.alan.adres', 'Adres'],
  ['baglanti.alan.anahtar', 'Anahtar'],
  ['baglanti.eskiAdiyla', '{yeni} (eski adıyla {eski})'],
  ['baglanti.hata.tekSatir', '{alan}: tek satır, en çok 500 karakter'],
  ['baglanti.hata.bosluk', '{alan}: boşluk ve tırnak olmadan yazın'],
  ['baglanti.hata.https', '{alan}: adres https:// ile başlamalı'],
  ['baglanti.hata.httpYerel', '{alan}: adres https:// ile başlamalı (http yalnız yerel ağda)'],
  ['baglanti.hata.yalnizSite', '{alan}: yalnız site adresi yazın, sonunda yol olmadan (örnek {ornek})'],
  ['baglanti.hata.konsol', '{alan}: bu yönetim konsolunun adresi; panelin adresini yazın (örnek {ornek})'],
  ['baglanti.hata.enAz', '{alan}: en az {sayi} karakter'],
  ['ag.bildirim.baslik', 'Telefon bildirimleri'],
  ['ag.bildirim.altBaslik', 'Önemli olaylar patronun telefonuna; telefonda AsilPOS Uzaktan › Merkez\'den açılır'],
  ['ag.bildirim.uzaktanYok', 'Uzaktan kurulu değil'],
  ['ag.bildirim.alinamadi', 'Bildirim ayarları alınamadı'],
  ['ag.bildirim.gonder', 'Bildirim gönder'],
  ['ag.bildirim.iptal', 'İptal en az ({simge})'],
  ['ag.bildirim.ikram', 'İkram en az ({simge})'],
  ['ag.bildirim.kasaFarki', 'Kasa farkı en az ({simge})'],
  ['ag.bildirim.internet', 'İnternet kesintisi en az (dakika)'],
  ['ag.bildirim.pavo', 'Pavo gün sonu alınamazsa'],
  ['ag.bildirim.kapanis', 'Kapanış saati yaklaşınca'],
  ['ag.bildirim.kapanisIpucu', 'kapanışa 30 dakika kala gün hâlâ açıksa (kapanış {saat}); gün başına bir kez'],
  ['ag.bildirim.kapanisYok', 'Ayarlar ve yedek › Gün sonu ve Z\'de kapanış saati girilince çalışır'],
  ['ag.bildirim.panel', 'Gün sonu Asil yönetim paneline gitmezse (gövde kurulamadı, reddedildi ya da 12 saattir gidemiyor) her zaman bildirilir'],
  ['ag.bildirim.dene', 'Deneme bildirimi gönder'],
  ['ag.bildirim.bekliyor', '{sayi} bildirim internet bekliyor'],
  ['ag.bildirim.denemeGitti', 'Deneme bildirimi gönderildi'],
  ['ag.bildirim.denemeBekliyor', 'İnternet yok; deneme bildirimi internet gelince gidecek'],
];

type Bulut = { at: number | null; ok: boolean | null; error: string | null; sube: string | null; uzaktan: boolean; panelAt?: number | null };
type Durum = { key: string; set: boolean; value: string | null; source?: 'bulut' | 'panel' | 'yerel' };

/** Eski kaynak satırı (KS37 öncesi ConnectionsAdmin `cloudLine`, harfi harfine) */
function eskiCloudLine(state: Durum[], bulut: Bulut | undefined): string {
  const fromPanel = state.some((s) => s.source === 'panel');
  const fromCloud = state.some((s) => s.source === 'bulut');
  const fromLocal = state.some((s) => s.source === 'yerel');
  const error = bulut?.ok === false && bulut.error ? bulut.error : null;
  const line = (...parts: (string | null)[]) => parts.filter(Boolean).join(' · ');
  if (fromPanel) return line(fromLocal ? `Kaynak: ${PANEL_ADI} ve yerel` : `Kaynak: ${PANEL_ADI}`, bulut?.panelAt ? `son alım ${fmtTime(bulut.panelAt)}` : null);
  if (fromCloud || fromLocal) {
    const source = fromCloud && fromLocal ? 'Kaynak: bulut ve yerel' : fromCloud ? 'Kaynak: bulut' : 'Kaynak: yerel';
    const at = !bulut?.uzaktan ? 'AsilPOS Uzaktan kurulu değil' : bulut.at ? `son çekim ${fmtTime(bulut.at)}` : 'buluttan henüz çekilmedi';
    return line(source, at, error);
  }
  if (!bulut?.uzaktan) return 'Tanımlı değil · AsilPOS Uzaktan kurulu değil, buluttan anahtar gelmez';
  if (!bulut.sube) return 'Tanımlı değil · şube kimliği geçersiz';
  if (!bulut.at) return line(bulut.ok === false ? 'Buluttan çekilemedi' : 'Buluttan henüz çekilmedi', error);
  if (bulut.ok === false) return line('Son çekim olmadı', `son başarılı çekim ${fmtTime(bulut.at)}`, error);
  return `Bu şubede tanımlı değil · son çekim ${fmtTime(bulut.at)}`;
}

type SubeAnahtari = { durum: 'yok' | 'subesiz' | 'kisa' | 'ortakla-ayni' | 'bulutta-yok' | 'kullaniliyor' | 'denenmedi'; ad: string | null };
/** Eski şube anahtarı satırı (KS37 öncesi `subeAnahtariLine`) */
function eskiSubeAnahtari(s: SubeAnahtari | undefined): string | null {
  if (!s || s.durum === 'yok') return null;
  const ad = s.ad ?? 'ASILPOS_CLOUD_SECRET_<ŞUBE>';
  switch (s.durum) {
    case 'subesiz':
      return 'Şube anahtarı kullanılmıyor: kasanın şubesi belli değil (Ayarlar ve yedek › Şube kimliği)';
    case 'kisa':
      return 'Şube anahtarı kullanılmıyor: en az 32 karakter olmalı';
    case 'ortakla-ayni':
      return `Şube anahtarı ortak anahtarla aynı, kullanılmıyor: Vercel'deki ${ad} değerini yazın`;
    case 'bulutta-yok':
      return `Şube anahtarı bulutta yok ya da farklı (Vercel'de ${ad}): şimdilik ortak anahtar kullanılıyor`;
    case 'kullaniliyor':
      return `Şube anahtarı kullanılıyor (Vercel'de ${ad})`;
    default:
      return `Şube anahtarı tanımlı (Vercel'de ${ad}); ilk gönderimde denenir`;
  }
}

/** Eski başlık açıklaması (KS37 öncesi `adresMetni`; her öğe [ad, ilgi ekli ad]) */
function eskiAdresMetni(parcalar: ([string, string] | false)[]): string {
  const p = parcalar.filter((x): x is [string, string] => !!x);
  const son = p[p.length - 1]![1];
  return `${p.length < 2 ? son : `${p.slice(0, -1).map((x) => x[0]).join(', ')} ve ${son}`} adresleri ve gizli kodları`;
}
const ESKI_PARCA: Record<string, [string, string]> = {
  panel: ['Asil yönetim paneli', 'Asil yönetim panelinin'],
  uzaktan: ['AsilPOS Uzaktan', 'AsilPOS Uzaktan’ın'],
  site: ['site', 'sitenin'],
  token: ['Token', 'Token’ın'],
  platform: ['paket platformları', 'paket platformlarının'],
};


describe('Türkçe eskisinin aynısı', () => {
  it('ekranların metinleri', () => {
    expect(ESKI.length).toBeGreaterThan(100);
    for (const [k, v] of ESKI) expect(tr[k], k).toBe(v);
    // Başka sabitlerden kurulan metinler: panelin adı, şube yokken satır, panel anahtarının adı
    expect(tr['baglanti.paneldenAlIpucu']).toBe(`${PANEL_ADI}nde girilen anahtarları beklemeden alır ve bağlantıyı sınar`);
    expect(tr['baglanti.paneldenAlindiYok']).toBe(`Panelden alındı; ${PANEL_ADI}nde bu şube için paket servis anahtarı yok`);
    expect(cevir('tr', 'baglanti.eskiAdiyla', { yeni: `${ENV_ONEKI}SYNC_SECRET`, eski: `${ESKI_ENV_ONEKI}SYNC_SECRET` })).toBe(PANEL_ANAHTAR_METNI);
    expect(tr['ayarlar.sube.yok']).toBe(SUBE_YOK_METNI);
    expect(['parolayi', 'anahtari'].flatMap((s) => [tr[`baglanti.${s}Goster` as DilAnahtari], tr[`baglanti.${s}Gizle` as DilAnahtari]])).toEqual(['Parolayı göster', 'Parolayı gizle', 'Anahtarı göster', 'Anahtarı gizle']);
  });
  it('Bağlantı bilgileri: kartın ve alanın adı, açıklaması, ipucu ve denetim iletisi', () => {
    for (const g of CONN_GROUPS) {
      expect(cevir('tr', `baglanti.grup.${g.id}.ad` as DilAnahtari), g.id).toBe(g.title);
      expect(cevir('tr', `baglanti.grup.${g.id}.aciklama` as DilAnahtari), g.id).toBe(g.desc);
      expect([grupAdi(g), grupAciklamasi(g)]).toEqual([g.title, g.desc]);
      for (const dil of ['en'] as const) for (const m of [grupAdi(g, dil), grupAciklamasi(g, dil)]) expect(m, g.id).not.toMatch(TURKCE_HARF);
    }
    for (const f of CONN_FIELDS) {
      expect(alanAdi(f), f.key).toBe(f.label);
      expect(alanIpucu(f), f.key).toBe(f.hint);
      // Sözlükteki Türkçe tablonun aynısı (yer tutucu: panelin anahtarının ya da sitenin anahtarının adı)
      const ad = f.key === 'LAFMALIYET_SYNC_SECRET' ? cevir('tr', 'baglanti.eskiAdiyla', { yeni: `${ENV_ONEKI}SYNC_SECRET`, eski: `${ESKI_ENV_ONEKI}SYNC_SECRET` }) : SITE_ANAHTAR_ENV;
      if (f.hint) expect(cevir('tr', `baglanti.alan.${f.key}.ipucu` as DilAnahtari, { ad }), f.key).toBe(f.hint);
      expect(alanAdi(f, 'en'), f.key).not.toMatch(TURKCE_HARF);
      if (TURKCE_HARF.test(f.label) || f.label === 'Adres') expect(alanAdi(f, 'en'), f.key).not.toBe(f.label);
      if (f.hint) expect(alanIpucu(f, 'en'), f.key).not.toMatch(TURKCE_HARF);
      if (f.hint) expect(cevirisiVar('en', `baglanti.alan.${f.key}.ipucu`), f.key).toBe(true);
    }
    // Denetim iletileri: sunucu Türkçesini yazar (dil verilmez), ekran dilinde
    const panel = connField('LAFMALIYET_URL')!;
    const anahtar = connField('LAFMALIYET_SYNC_SECRET')!;
    const durumlar: [Parameters<typeof checkConnValue>[0], string, string][] = [
      [panel, 'a\nb', `${panel.label}: tek satır, en çok 500 karakter`],
      [panel, 'a b', `${panel.label}: boşluk ve tırnak olmadan yazın`],
      [panel, 'ftp://x.com', `${panel.label}: adres https:// ile başlamalı`],
      [panel, 'yok', `${panel.label}: adres https:// ile başlamalı`],
      [panel, 'http://ornek.com', `${panel.label}: adres https:// ile başlamalı (http yalnız yerel ağda)`],
      [panel, 'https://ornek.com/yol', `${panel.label}: yalnız site adresi yazın, sonunda yol olmadan (örnek ${panel.placeholder ?? 'https://site.com'})`],
      [panel, 'https://yonetim.laffogato.net', `${panel.label}: bu yönetim konsolunun adresi; panelin adresini yazın (örnek ${panel.placeholder ?? 'https://ladmin.laffogato.net'})`],
      [anahtar, 'kisa', `${anahtar.label}: en az ${anahtar.minLength} karakter`],
    ];
    for (const [f, deger, eski] of durumlar) {
      expect(checkConnValue(f, deger), deger).toEqual({ error: eski });
      const en = checkConnValue(f, deger, 'en') as { error: string };
      expect(en.error, deger).not.toMatch(TURKCE_HARF);
      expect(en.error.startsWith(`${alanAdi(f, 'en')}: `), deger).toBe(true);
    }
    expect(checkConnValue(panel, 'https://ornek.com/')).toEqual({ value: 'https://ornek.com' });
  });

  it('Bağlantı bilgileri: başlığın açıklaması, kaynak satırı ve şube anahtarı satırı eski işlevlerin aynısı', async () => {
    const { adresMetni, cloudLine, subeAnahtariLine } = await load('src/pages/admin/ConnectionsAdmin.tsx');
    const secimler: (keyof typeof ESKI_PARCA | false)[][] = [
      ['panel'],
      ['panel', 'uzaktan'],
      ['panel', 'uzaktan', false, false, false],
      ['panel', 'uzaktan', 'site', 'token', 'platform'],
      ['panel', 'uzaktan', 'site', false, 'platform'],
    ];
    for (const s of secimler) {
      expect(adresMetni(s)).toBe(eskiAdresMetni(s.map((x) => (x ? ESKI_PARCA[x]! : false))));
      expect(adresMetni(s, 'en')).not.toMatch(TURKCE_HARF);
    }
    expect(adresMetni(['panel', 'uzaktan'], 'en')).toBe('Addresses and secret codes for the Asil admin panel and AsilPOS Uzaktan');

    const an = Date.UTC(2026, 11, 19, 9, 5);
    const bulutlar: (Bulut | undefined)[] = [undefined];
    for (const uzaktan of [false, true])
      for (const sube of [null, 'marina'])
        for (const at of [null, an])
          for (const ok of [null, false, true]) for (const error of [null, 'bağlantı kurulamadı']) for (const panelAt of [null, an + 60_000]) bulutlar.push({ at, ok, error, sube, uzaktan, panelAt });
    const kaynaklar: Durum[][] = [[], [{ key: 'A', set: true, value: null, source: 'panel' }], [{ key: 'A', set: true, value: null, source: 'panel' }, { key: 'B', set: true, value: null, source: 'yerel' }], [{ key: 'A', set: true, value: null, source: 'bulut' }], [{ key: 'A', set: true, value: null, source: 'yerel' }], [{ key: 'A', set: true, value: null, source: 'bulut' }, { key: 'B', set: true, value: null, source: 'yerel' }]];
    let n = 0;
    for (const b of bulutlar)
      for (const k of kaynaklar) {
        expect(cloudLine(k, b)).toBe(eskiCloudLine(k, b));
        expect(cloudLine(k, b, 'en').replace('bağlantı kurulamadı', '')).not.toMatch(TURKCE_HARF);
        n++;
      }
    expect(n).toBeGreaterThan(300);

    for (const durum of ['yok', 'subesiz', 'kisa', 'ortakla-ayni', 'bulutta-yok', 'kullaniliyor', 'denenmedi'] as const)
      for (const ad of [null, 'ASILPOS_CLOUD_SECRET_MARINA']) {
        expect(subeAnahtariLine({ durum, ad }), durum).toBe(eskiSubeAnahtari({ durum, ad }));
        expect(subeAnahtariLine({ durum, ad }, 'en') ?? '', durum).not.toMatch(TURKCE_HARF);
      }
    expect(subeAnahtariLine(undefined)).toBeNull();
  });
});

describe('İngilizcesi', () => {
  const yeni = Object.keys(tr).filter((k) => ONEKLER.some((o) => k.startsWith(o))) as DilAnahtari[];

  it('her anahtarın İngilizcesi var, Türkçe harf yok, yer tutucular aynı', () => {
    expect(yeni.length).toBeGreaterThan(170);
    for (const k of yeni) {
      expect(en[k], k).toBeTruthy();
      expect(en[k], k).not.toMatch(TURKCE_HARF);
      expect(yerTutucular(en[k]!), k).toEqual(yerTutucular(tr[k]));
    }
  });

  it('ürün adları korunur; "lafmaliyet" ve "ladmin" yazmaz (ayar dosyasındaki ad LAFMALIYET_URL olduğu gibi)', () => {
    const metin = yeni.map((k) => en[k]).join('\n');
    expect(metin).not.toMatch(/lafmaliyet|ladmin/);
    expect(en['baglanti.grup.uzaktan.ad']).toMatch(/AsilPOS Uzaktan/);
    expect(en['baglanti.grup.lafmaliyet.ad']).toMatch(/Asil admin panel/);
  });
});

describe('kaynak', () => {
  const turkceSatirlar = (kod: string, haric: RegExp[] = []) =>
    kod
      .replace(/\{\/\*[\s\S]*?\*\/\}/g, '')
      .replace(/\/\*[\s\S]*?\*\//g, '')
      .split('\n')
      .map((l) => l.replace(/(^|[^:'"`])\/\/.*$/, '$1'))
      .filter((l) => TURKCE_HARF.test(l) && !haric.some((r) => r.test(l)));

  it('çevrilen dosyalarda yorum dışında Türkçe metin kalmadı; ekranlar ortak çeviriden, tarih ekranın dilinde', () => {
    for (const f of ['src/pages/admin/ConnectionsAdmin.tsx', 'src/components/admin/NotifyCard.tsx']) {
      const kod = read(f);
      expect(turkceSatirlar(kod), f).toEqual([]);
      expect(kod, f).toMatch(/useT\(\)/);
      expect(kod.match(/fmtDateTime\(/g) ?? [], f).toEqual([]);
    }
  });
});
