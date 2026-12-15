import { BadgePercent, BarChart3, Bike, Boxes, Bug, ClipboardList, Coffee, CreditCard, Gauge, KeyRound, LayoutGrid, MonitorPlay, MonitorSmartphone, PackagePlus, PlugZap, Settings2, ShieldCheck, Users, Wifi } from 'lucide-react';
import { t } from '@shared/dil';
import type { Permission } from '@shared/permissions';
import type { SubeProfili } from '@shared/profil';
import { ekranAcik } from '@shared/profil-ekranlari';

/** Kenar çubuğu grupları (Innex §3 fikir 1: büyük harfli gruplar) */
export const ADMIN_GROUPS = [
  { key: 'genel', label: 'Genel' },
  { key: 'menu', label: 'Menü' },
  { key: 'salon', label: 'Salon ve kasa' },
  { key: 'ekip', label: 'Ekip' },
  { key: 'baglanti', label: 'Bağlantılar' },
  { key: 'sistem', label: 'Sistem' },
] as const;

export interface AdminSection {
  key: string;
  to: string;
  label: string;
  /** Telefondaki yönetim listesinde ve komut paletinde görünen tek satır */
  desc: string;
  icon: typeof Coffee;
  group: (typeof ADMIN_GROUPS)[number]['key'];
  perm: Permission[];
  /** Komut paletinde bu kelimelerle de bulunur */
  keywords?: string;
  /** Yalnız Asil yönetim paneline bağlı kasada (açılış verisinin `lafmaliyetPush`'u); bağlı değilse görünmez */
  panel?: boolean;
}

export const ADMIN_SECTIONS: AdminSection[] = [
  { key: 'genel', to: '/yonetim/genel', label: 'Genel bakış', desc: 'Bugünün rakamları, dikkat isteyenler, sistem sağlığı', icon: Gauge, group: 'genel', perm: ['patron.panel', 'rapor.gor'], keywords: 'pano dashboard özet' },
  { key: 'raporlar', to: '/raporlar', label: 'Raporlar', desc: 'Ciro, ürün, saat, personel ve Asil paneline aktarım', icon: BarChart3, group: 'genel', perm: ['rapor.gor'], keywords: 'ciro satış z' },
  { key: 'menu', to: '/yonetim/menu', label: 'Ürünler', desc: 'Satışta, tükendi, istasyon, kısa ad, site eşitlemesi', icon: Coffee, group: 'menu', perm: ['menu.yonet'], keywords: 'menü ürün fiyat tükendi varyant boy' },
  { key: 'secenekler', to: '/yonetim/secenekler', label: 'Seçenek ve happy hour', desc: 'Süt, şurup, shot grupları ve indirim saatleri', icon: BadgePercent, group: 'menu', perm: ['menu.yonet'], keywords: 'seçenekler opsiyon varyant kampanya happy hour indirim saati' },
  { key: 'mal-girisi', to: '/yonetim/mal-girisi', label: 'Mal girişi', desc: 'Faturasız gelen malı Asil paneline yazma', icon: PackagePlus, group: 'menu', perm: ['stok.yonet'], keywords: 'stok malzeme teslim tedarikçi mal kabul', panel: true },
  // Mağaza kasasının stok defteri (KP-16a): yalnız profil mağaza ve stok özelliği açıkken (kafede hiç). Ad ve açıklama
  // sözlükten, okundukları anda (dil değişince yenisi)
  {
    key: 'stok',
    to: '/yonetim/stok',
    get label() {
      return t('stok.baslik');
    },
    get desc() {
      return t('stok.bolumAciklama');
    },
    icon: Boxes,
    group: 'menu',
    perm: ['stok.yonet'],
    get keywords() {
      return t('stok.anahtarKelimeler');
    },
  },
  { key: 'masa-plani', to: '/yonetim/masa-plani', label: 'Masa planı', desc: 'Bölümler, masalar, karaoke odası', icon: LayoutGrid, group: 'salon', perm: ['ayar.yonet'], keywords: 'salon bahçe oda' },
  { key: 'musteri-ekrani', to: '/yonetim/musteri-ekrani', label: 'Müşteri ekranı', desc: 'Tema, görseller, karşılama ve teşekkür metni, duyurular, karekod', icon: MonitorPlay, group: 'salon', perm: ['ayar.yonet'], keywords: 'ikinci ekran müşteri ekranı monitör tablet duyuru karekod tema görsel afiş resim' },
  { key: 'odeme', to: '/yonetim/odeme', label: 'Ödeme türleri', desc: 'Nakit, kart, yemek kartları, açık hesap', icon: CreditCard, group: 'salon', perm: ['ayar.yonet'], keywords: 'pluxee multinet sodexo' },
  { key: 'personel', to: '/yonetim/personel', label: 'Personel', desc: 'PIN, rol, kişiye özel yetki, indirim sınırı', icon: Users, group: 'ekip', perm: ['personel.yonet'], keywords: 'kullanıcı garson kasiyer pin' },
  { key: 'roller', to: '/yonetim/roller', label: 'Roller ve yetkiler', desc: 'Rol başına yetki seti, kör kasa, kasadan tükendi', icon: ShieldCheck, group: 'ekip', perm: ['personel.yonet'], keywords: 'pozisyon yetki kasiyer kör kasa' },
  { key: 'yazarkasa', to: '/yonetim/yazarkasa', label: 'Yazarkasa POS', desc: 'Pavo eşleştirme, Token, eğitim cihazı, kısım eşlemesi', icon: MonitorSmartphone, group: 'baglanti', perm: ['ayar.yonet'], keywords: 'ökc tokenx pavo eşleştir fiş' },
  { key: 'entegrasyon', to: '/yonetim/entegrasyon', label: 'Site ve Asil paneli', desc: 'Menü eşitleme, online siparişler, gün sonu gönderimi', icon: PlugZap, group: 'baglanti', perm: ['senkron.yonet', 'ayar.yonet'], keywords: 'laffogato senkron' },
  { key: 'platformlar', to: '/yonetim/platformlar', label: 'Paket platformları', desc: 'Yemeksepeti, Getir, Trendyol Go, Migros ve hazırlık süresi', icon: Bike, group: 'baglanti', perm: ['senkron.yonet', 'ayar.yonet'], keywords: 'yemeksepeti getir trendyol uber eats migros paket kurye deneme siparişi' },
  { key: 'baglanti-bilgileri', to: '/yonetim/baglanti-bilgileri', label: 'Bağlantı bilgileri', desc: 'Asil paneli, Uzaktan, site, Token ve platform adresleri, anahtarları', icon: KeyRound, group: 'baglanti', perm: ['ayar.yonet'], keywords: 'anahtar şifre adres env ayarlar dosyası asil paneli lafmaliyet uzaktan bulut token getir trendyol yemeksepeti kurulum bilgileri' },
  { key: 'ag', to: '/yonetim/ag', label: 'Ağ ve uzaktan erişim', desc: 'Tablet ve telefon adresi, karekod, Tailscale ile dışarıdan canlı erişim', icon: Wifi, group: 'baglanti', perm: ['ayar.yonet', 'patron.panel'], keywords: 'tablet telefon ip adres karekod qr tailscale uzaktan internet vpn' },
  { key: 'ayarlar', to: '/yonetim/ayarlar', label: 'Ayarlar ve yedek', desc: 'Servis modu, işletme, kilit, gün sonu, yedekler', icon: Settings2, group: 'sistem', perm: ['ayar.yonet'], keywords: 'yedek tema servis modu self servis yarı self numaratör' },
  { key: 'denetim', to: '/yonetim/denetim', label: 'Denetim kaydı', desc: 'İptal, ikram, indirim, kasa ve gün sonu izi', icon: ClipboardList, group: 'sistem', perm: ['ayar.yonet', 'patron.panel'], keywords: 'log alarm uyarı' },
  { key: 'hata-kaydi', to: '/yonetim/hata-kaydi', label: 'Hata kaydı', desc: 'Kasanın beklenmeyen hataları, destek için', icon: Bug, group: 'sistem', perm: ['ayar.yonet'], keywords: 'hata log çökme destek sorun' },
];

/**
 * Yönetim rotasına (`/yonetim/*`) girebilen yetkiler: bölümlerin izinlerinin birleşimi. Genel bakış raporcuya, Ağ ve
 * Denetim kaydı patron paneline de açık; rota onları geri çevirirse kenar çubuğundaki ve patron panelindeki bağlantılar
 * kişiyi ana ekranına atar. Hangi bölümün açılacağına AdminPage (SectionRoute) bakar, asıl denetim sunucuda
 */
export const ADMIN_ROUTE_PERMS: Permission[] = [...new Set(ADMIN_SECTIONS.filter((s) => s.to.startsWith('/yonetim/')).flatMap((s) => s.perm))];

/**
 * Site bağı olmayan kasada (DS-2, Ş-E9) site sözü geçen bölüm adları ve açıklamaları: ekran aynı, söz kasanın gerçeğine
 * göre (Online sipariş, site eşitlemesi ve masa QR'ı orada yok)
 */
const SITESIZ: Partial<Record<string, Pick<AdminSection, 'desc'> & Partial<Pick<AdminSection, 'label' | 'keywords'>>>> = {
  menu: { desc: 'Satışta, tükendi, istasyon, kısa ad' },
  'masa-plani': { desc: 'Bölümler, masalar, kişi ve şekil' },
  entegrasyon: { label: 'Asil paneli', desc: 'Menü, gün sonu gönderimi', keywords: 'senkron asil paneli' },
  'baglanti-bilgileri': { desc: 'Asil paneli, Uzaktan, Token ve platform adresleri, anahtarları' },
};

/**
 * Kişinin görebildiği bölümler; `site: false` (kasa siteye bağlı değil) bölüm adları site sözü geçmeden, `panel: false`
 * (Asil yönetim paneline bağlı değil) panelin bölümleri (Mal girişi) yok; `profil` (KP-12) kapısı kapalı bölüm yok
 */
export function visibleSections(can: (p: Permission) => boolean, site = true, panel = true, profil?: SubeProfili | null): AdminSection[] {
  // Şube profilinin kapısı kapalı bölüm (mağazada masa planı, seçenekler, Mal girişi; yurt dışında yazarkasa, platformlar)
  // yok; mağazaya özel bölüm (Stok) profilsiz kasada da yok (`ekranAcik` profil yokken yalnız ek ekranını kapatır)
  const list = ADMIN_SECTIONS.filter((s) => s.perm.some((p) => can(p)) && (panel || !s.panel) && ekranAcik(s.to, profil));
  return site ? list : list.map((s) => (SITESIZ[s.key] ? { ...s, ...SITESIZ[s.key] } : s));
}
