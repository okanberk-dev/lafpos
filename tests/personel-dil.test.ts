import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { cevir, type DilAnahtari, en, tr } from '@shared/dil';
import { ALL_PERMISSIONS, PERMISSION_GROUPS, permissionLabel, ROLE_LABELS, ROLES } from '@shared/permissions';
import { ekranYetkiAdi, profilYetkiAdi, profilYetkiGrubuAdi, yetkiGrubuAdi } from '@shared/profil-ekranlari';
import { type SubeProfili, VARSAYILAN_PROFIL } from '@shared/profil';

/**
 * Yönetim › Personel ve Roller ve yetkiler İngilizce (KS26, KP-33b): ekranların metinleri sözlükten (`personel.*`,
 * `roller.*`, `yetkiGrubu.*`; rolün adı `rol.*`, yetkinin adı `yetki.*`). Türkçesi eski sabit metnin harfi harfine aynısı,
 * İngilizcesinde Türkçe yok; Türkçe yetki ve grup adı bugünkü yardımcılardan aynen. Türkçe kasanın çizimi önceki sürümle
 * bayt bayt aynı (geçici aynılık koşusu, PR'da); İngilizce mağazanın ekranı tarayıcıda (`e2e/perakende.mjs` `yonetimIngilizce`)
 */
const root = join(__dirname, '..');
const read = (p: string) => readFileSync(join(root, p), 'utf8');
const TURKCE_HARF = /[çğıöşüÇĞİÖŞÜ]/;
const KE_VERGI = { varsayilan: 'B', kodlar: [{ kod: 'B', oran: 16 }, { kod: 'C', oran: 0 }, { kod: 'A', oran: 0, muaf: true }] };
const MAGAZA = { v: 1, ulke: 'KE', isTuru: 'perakende', sektor: 'ev_yasam', paraBirimi: 'KES', yerel: 'en-KE', kesir: 0, dil: 'en', vergi: KE_VERGI, ozellikler: ['barkod', 'mobilpara', 'stok', 'iade'] };
const KAFE_KE = { v: 1, ulke: 'KE', isTuru: 'kafe', paraBirimi: 'KES', yerel: 'en-KE', kesir: 0, dil: 'en', vergi: KE_VERGI, ozellikler: ['iade'] };
const PROFILLER = [null, VARSAYILAN_PROFIL, MAGAZA as unknown as SubeProfili, KAFE_KE as unknown as SubeProfili];

/** Eski ekranların metinleri (UsersAdmin, RolesAdmin, StaffLink, PERMISSION_GROUPS; KS26 öncesi): sözlüğün Türkçesi bunların aynısı */
const ESKI: [DilAnahtari, string][] = [
  ['yetkiGrubu.satis', 'Satış işlemleri'],
  ['yetkiGrubu.odeme', 'Ödeme ve kasa'],
  ['yetkiGrubu.bar', 'Bar ve mutfak'],
  ['yetkiGrubu.urunDurumu', 'Ürün durumu'],
  ['yetkiGrubu.rapor', 'Raporlar'],
  ['yetkiGrubu.yonetim', 'Yönetim'],
  ['personel.baslik', 'Personel'],
  ['personel.aciklama', 'Her kişi kendi PIN’iyle girer; yetkisi olmayan işlemi yetkili PIN’iyle onaylatır'],
  ['personel.ekle', 'Personel ekle'],
  ['personel.alinamadi', 'Personel listesi alınamadı'],
  ['personel.durumEtiketi', 'Personel durumu'],
  ['personel.etkin', 'Etkin'],
  ['personel.kapali', 'Kapalı'],
  ['personel.tumu', 'Tümü'],
  ['personel.araYerTutucu', 'Ad ya da rol'],
  ['personel.ara', 'Personel ara'],
  ['personel.rol', 'Rol'],
  ['personel.sutun.ozel', 'Kişiye özel'],
  ['personel.sutun.indirim', 'İndirim sınırı'],
  ['personel.sutun.durum', 'Durum'],
  ['personel.ek', '+{sayi} ek'],
  ['personel.kaldirildi', '−{sayi} kaldırıldı'],
  ['personel.rolunYetkileri', 'Rolün yetkileri'],
  ['personel.oran', '%{oran}'],
  ['personel.siz', 'Siz'],
  ['personel.hicGirmedi', 'Hiç girmedi'],
  ['personel.azOnce', 'Az önce'],
  ['personel.dkOnce', '{sayi} dk önce'],
  ['personel.saOnce', '{sayi} sa önce'],
  ['personel.sonGiris', 'Son giriş {ne}'],
  ['personel.eylemler', '{ad} eylemleri'],
  ['personel.duzenle', 'Düzenle ve yetkiler'],
  ['personel.pinDegistir', 'PIN değiştir'],
  ['personel.hesabiKapat', 'Hesabı kapat'],
  ['personel.etkinlestir', 'Etkinleştir'],
  ['personel.etkinlestirildi', '{ad} etkinleştirildi'],
  ['personel.kapatildi', '{ad} kapatıldı'],
  ['personel.geriAl', 'Geri al'],
  ['personel.bos.arama', '“{q}” ile eşleşen kişi yok'],
  ['personel.bos.kapali', 'Kapatılmış personel yok'],
  ['personel.bos.suzgec', 'Bu süzgeçte kişi yok'],
  ['personel.etkinleriGoster', 'Etkin personeli göster'],
  ['personel.bos.aramaIpucu', 'Adın ya da rolün bir bölümünü yazın'],
  ['personel.bos.kapaliIpucu', 'Kapatılan kişi burada listelenir; geçmiş adisyonlarında adı kalır'],
  // 0.104.0: mağazada adisyon yerine satış
  ['personel.bos.kapaliIpucuMagaza', 'Kapatılan kişi burada listelenir; geçmiş satışlarında adı kalır'],
  ['personel.adGerekli', 'Ad gerekli'],
  ['personel.pinGerekli', 'PIN gerekli (4–6 hane)'],
  ['personel.pinHaneRakam', '4–6 hane rakam'],
  ['personel.kaydedildi', '{ad} kaydedildi'],
  ['personel.ayrinti', '{ad} ayrıntısı'],
  ['personel.yeni', 'Yeni personel'],
  ['personel.altBaslik', '{rol} · {son}'],
  ['personel.yeniAltBaslik', 'PIN 4–6 hane; kişi bu PIN ile girer'],
  ['personel.kaydet', 'Kaydet'],
  ['personel.kendiNotu', 'Rolünüzü, yetkilerinizi ve indirim sınırınızı başka bir yetkili değiştirir; burada adınızı, renginizi ve PIN’inizi değiştirebilirsiniz'],
  ['personel.kisi', 'Kişi'],
  ['personel.form.ad', 'Ad'],
  ['personel.form.yeniPin', 'Yeni PIN'],
  ['personel.form.pin', 'PIN'],
  ['personel.form.pinIpucu', 'boşsa değişmez'],
  ['personel.form.pinHane', '4–6 hane'],
  ['personel.form.indirim', 'İndirim sınırı (%)'],
  ['personel.form.indirimIpucu', 'üstü onay ister'],
  ['personel.form.renk', 'Renk'],
  ['personel.form.renkNo', 'Renk {sayi}'],
  ['personel.yetkiler', 'Yetkiler'],
  ['personel.yetkiAcikEki', ' yetki açık'],
  ['personel.yetkiNotu', 'İşaretliler rolden gelir; burada değiştirilen yalnız bu kişiye uygulanır (rol setleri: {yer})'],
  ['personel.acikEki', ' açık'],
  ['personel.kisidenKaldirildi', 'Kişiden kaldırıldı'],
  ['personel.kisiyeEk', 'Kişiye ek'],
  ['personel.asil.eslesme.yuksek', 'Ad uyuyor'],
  ['personel.asil.eslesme.orta', 'Ad kısmen uyuyor'],
  ['personel.asil.eslesme.dusuk', 'Ad benzemiyor'],
  ['personel.asil.hesap', 'hesap: {hesap}'],
  ['personel.asil.hesapYok', 'giriş hesabı yok'],
  ['personel.asil.hesapSube', '{hesap} · {sube}'],
  ['personel.asil.baglandi', '{ad} Asil panelindeki personele bağlandı'],
  ['personel.asil.kaldirildi', '{ad} için Asil paneli personel bağlantısı kaldırıldı'],
  ['personel.asil.baslik', 'Asil panelindeki personel'],
  ['personel.asil.aciklama', 'Yemek kartı ve çalıştığı günler için Asil yönetim panelindeki personel kaydı. Asil yönetim paneline yalnız kayıt numarası gider, ad gitmez'],
  ['personel.asil.kayit', 'Kayıt {ref}'],
  ['personel.asil.bulunamadi', 'Asil yönetim panelinde bulunamadı'],
  ['personel.asil.pasif', 'Asil yönetim panelinde pasif'],
  ['personel.asil.degistir', 'Değiştir'],
  ['personel.asil.baglantiyiKaldir', 'Bağlantıyı kaldır'],
  ['personel.asil.kayitYok', 'Kayıt Asil yönetim panelinde silinmiş ya da başka şubeye taşınmış olabilir: Asil yönetim paneli bu kişinin günlerini saymaz. Bağlantıyı kaldırıp doğru kayda yeniden bağlayın'],
  ['personel.asil.tanimliDegil', 'Asil yönetim paneli bağlantısı tanımlı değil ({yer}): kişi bağlantı kurulunca bağlanır'],
  ['personel.asil.hangisi', '{sube} personeli: {ad} hangisi?'],
  ['personel.asil.listeyiYenile', 'Listeyi yenile'],
  ['personel.asil.aliniyor', 'Asil panelinin personel listesi alınıyor…'],
  ['personel.asil.alinamadi', 'Asil panelinin personel listesi alınamadı'],
  ['personel.asil.personelYok', 'Asil yönetim panelinde bu şubenin personeli yok. Kayıtlar Asil yönetim panelinin Maaşlar ekranında şubesiyle eklenince burada görünür'],
  ['personel.asil.secim', '{ad} için Asil panelindeki personel'],
  ['personel.asil.baskasi', 'başka bir kişi'],
  ['personel.asil.suAnBagli', 'Şu an bağlı'],
  ['personel.asil.bagli', 'Bağlı: {ad}'],
  ['personel.asil.baglaUc', 'Bağla…'],
  ['personel.asil.kisiSecin', 'Kişi seçin'],
  ['personel.asil.birdenCok', 'Bu ada uyan birden çok kayıt var: soyadına ve hesabına bakın'],
  ['personel.asil.onayBaslik', 'Bu iki kayıt aynı kişi mi?'],
  ['personel.asil.onayAltBaslik', 'Yemek kartı ve çalıştığı günler bu kayda yazılır'],
  ['personel.asil.bagla', 'Bağla'],
  ['personel.asil.panelKaydi', 'Asil paneli ({ref})'],
  ['personel.asil.yanlisKisi', '{neden}. Yanlış kişiye bağlanırsa yemek kartı ve günler başkasına yazılır'],
  ['personel.asil.eminim', 'Eminim: bu kişi Asil yönetim panelindeki {ad}'],
  ['roller.aciklama', 'Rolün yetkisi o roldeki herkese uygulanır; kişiye özel ek {yer}’de'],
  ['roller.kaydet', 'Kaydet'],
  ['roller.alinamadi', 'Roller alınamadı'],
  ['roller.tabloAdi', 'Rollere göre yetkiler'],
  ['roller.yetki', 'Yetki'],
  ['roller.kilitli', 'kilitli'],
  ['roller.kisi', '{sayi} kişi'],
  ['roller.varsayilanaDon', 'Varsayılana dön'],
  ['roller.varsayilanaDonRol', '{rol}: varsayılana dön'],
  ['roller.rol', 'Rol'],
  ['roller.degisti', 'değişti'],
  ['roller.patronKilitli', 'Patron rolü her yetkiye sahiptir ve değiştirilemez'],
  ['roller.yetkiAcik', 'yetki açık'],
  ['roller.acikEki', ' açık'],
  ['roller.eklendi', 'Eklendi'],
  ['roller.kaldirildi', 'Kaldırıldı'],
  ['roller.kaydedilmemis', 'Kaydedilmemiş değişiklik'],
  ['roller.kaydedilmemisRol', '{rol} rolünde kaydedilmemiş değişiklik'],
  ['roller.kaydedilmemisSayi', '{sayi} rolde kaydedilmemiş değişiklik'],
  ['roller.hata', '{rol}: {hata}'],
  ['roller.hataKaydedilenler', '{rol}: {hata} ({kaydedilenler} kaydedildi)'],
  ['roller.kaydedildi', '{rol} rolünün yetkileri kaydedildi'],
  ['roller.kaydedildiSayi', '{sayi} rolün yetkileri kaydedildi'],
  ['roller.hucre', '{rol}: {yetki}'],
];

describe('sözlük', () => {
  it('Türkçe değerler eski metnin aynısı; anahtarların hepsi listede', () => {
    for (const [k, v] of ESKI) expect(tr[k], k).toBe(v);
    const anahtarlar = Object.keys(tr).filter((k) => k.startsWith('personel.') || k.startsWith('roller.') || k.startsWith('yetkiGrubu.'));
    expect(anahtarlar.sort()).toEqual(ESKI.map(([k]) => k).sort());
  });

  it('her anahtarın İngilizcesi var, Türkçe harf yok, yer tutucular aynı', () => {
    const yt = (x: string) => [...x.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();
    for (const [k] of ESKI) {
      expect(en[k], k).toBeTruthy();
      expect(en[k]!, k).not.toMatch(TURKCE_HARF);
      expect(yt(en[k]!), k).toEqual(yt(tr[k]));
    }
  });

  it('rol ve yetki grubu adlarının Türkçesi shared/permissions.ts ile aynı', () => {
    for (const r of ROLES) expect(tr[`rol.${r}`], r).toBe(ROLE_LABELS[r]);
    for (const g of PERMISSION_GROUPS) expect(tr[`yetkiGrubu.${g.key}` as DilAnahtari], g.key).toBe(g.label);
    expect(tr['yetkiGrubu.urunDurumu']).toBe(profilYetkiGrubuAdi('bar', 'Bar ve mutfak', MAGAZA as unknown as SubeProfili));
  });
});

describe('ekranın dilinde yetki ve grup adı', () => {
  it('Türkçede bugünkü ad aynen (profilYetkiAdi, profilYetkiGrubuAdi); İngilizcede sözlükten, Türkçesiz', () => {
    for (const p of PROFILLER)
      for (const site of [true, false]) {
        for (const perm of ALL_PERMISSIONS) {
          expect(ekranYetkiAdi(perm, 'tr', site, p), perm).toBe(profilYetkiAdi(perm, permissionLabel(perm, site), p));
          expect(ekranYetkiAdi(perm, 'en', site, p), perm).not.toMatch(TURKCE_HARF);
        }
        for (const g of PERMISSION_GROUPS) {
          expect(yetkiGrubuAdi(g.key, g.label, 'tr', p)).toBe(profilYetkiGrubuAdi(g.key, g.label, p));
          expect(yetkiGrubuAdi(g.key, g.label, 'en', p)).not.toMatch(TURKCE_HARF);
        }
      }
    expect(yetkiGrubuAdi('bar', 'Bar ve mutfak', 'en', MAGAZA as unknown as SubeProfili)).toBe('Product status');
    expect(yetkiGrubuAdi('bar', 'Bar ve mutfak', 'en', null)).toBe('Bar and kitchen');
    expect(ekranYetkiAdi('menu.yonet', 'en', true, MAGAZA as unknown as SubeProfili)).toBe(cevir('en', 'yetki.magaza.menu.yonet'));
    // Sözlükte olmayan grup (sonraki sürümün) verilen adla
    expect(yetkiGrubuAdi('yeni', 'Yeni grup', 'en', null)).toBe('Yeni grup');
  });

  it('ekranların kaynağında yorum dışında Türkçe metin kalmadı', () => {
    for (const f of ['src/pages/admin/UsersAdmin.tsx', 'src/pages/admin/RolesAdmin.tsx', 'src/pages/admin/StaffLink.tsx']) {
      const satirlar = read(f)
        .replace(/\{\/\*[\s\S]*?\*\/\}/g, '')
        .replace(/\/\*[\s\S]*?\*\//g, '')
        .split('\n')
        .map((l) => l.replace(/(^|[^:'"`])\/\/.*$/, '$1'))
        .filter((l) => TURKCE_HARF.test(l));
      expect(satirlar, f).toEqual([]);
    }
  });
});
