import { BadgePercent, BarChart3, Bike, Boxes, Bug, ClipboardList, Coffee, CreditCard, Gauge, KeyRound, LayoutGrid, MonitorPlay, MonitorSmartphone, PackagePlus, PlugZap, Settings2, ShieldCheck, Tag, Users, Wifi } from 'lucide-react';
import { type DilAnahtari, magazaAnahtari, t as sozluk } from '@shared/dil';
import type { Permission } from '@shared/permissions';
import type { SubeProfili } from '@shared/profil';
import { ekranAcik } from '@shared/profil-ekranlari';
import { etkinMagaza } from '@shared/sunucu-metni';

/** Bölüm adları şubenin sözüyle: mağazada İngilizcesi ürün ve kasadan söz eder, menü ve masa planından değil */
const t = (anahtar: DilAnahtari): string => sozluk(magazaAnahtari(anahtar, etkinMagaza()));

/** Kenar çubuğu grupları (Innex §3 fikir 1: büyük harfli gruplar). Adlar sözlükten, okundukları anda (KS25) */
export const ADMIN_GROUPS = [
  { key: 'genel', get label() { return t('yonetim.grup.genel'); } },
  { key: 'menu', get label() { return t('yonetim.grup.menu'); } },
  { key: 'salon', get label() { return t('yonetim.grup.salon'); } },
  { key: 'ekip', get label() { return t('yonetim.grup.ekip'); } },
  { key: 'baglanti', get label() { return t('yonetim.grup.baglanti'); } },
  { key: 'sistem', get label() { return t('yonetim.grup.sistem'); } },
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

/** Bölümün sözlükteki adı (`yonetim.bolum.<ad>.ad` ve `.aciklama`) */
type BolumMetni = 'genel' | 'raporlar' | 'menu' | 'secenekler' | 'malGirisi' | 'masaPlani' | 'musteriEkrani' | 'odeme' | 'personel' | 'roller' | 'yazarkasa' | 'entegrasyon' | 'platformlar' | 'baglantiBilgileri' | 'ag' | 'ayarlar' | 'denetim' | 'hataKaydi';

/**
 * Adı ve açıklaması sözlükten gelen bölüm (KS25, KP-33a): okundukları anda seçili dilde (dil değişince yenisi). Türkçesi
 * eski sabit metnin aynısı (tests/urunler-dil.test.ts); arama sözcükleri (`keywords`) Türkçe kalır, ad ve açıklama da aranır
 */
const metinli = (ad: BolumMetni, s: Omit<AdminSection, 'label' | 'desc'>): AdminSection => ({
  ...s,
  get label() {
    return t(`yonetim.bolum.${ad}.ad`);
  },
  get desc() {
    return t(`yonetim.bolum.${ad}.aciklama`);
  },
});

export const ADMIN_SECTIONS: AdminSection[] = [
  metinli('genel', { key: 'genel', to: '/yonetim/genel', icon: Gauge, group: 'genel', perm: ['patron.panel', 'rapor.gor'], keywords: 'pano dashboard özet' }),
  metinli('raporlar', { key: 'raporlar', to: '/raporlar', icon: BarChart3, group: 'genel', perm: ['rapor.gor'], keywords: 'ciro satış z' }),
  metinli('menu', { key: 'menu', to: '/yonetim/menu', icon: Coffee, group: 'menu', perm: ['menu.yonet'], keywords: 'menü ürün fiyat tükendi varyant boy' }),
  metinli('secenekler', { key: 'secenekler', to: '/yonetim/secenekler', icon: BadgePercent, group: 'menu', perm: ['menu.yonet'], keywords: 'seçenekler opsiyon varyant kampanya happy hour indirim saati' }),
  metinli('malGirisi', { key: 'mal-girisi', to: '/yonetim/mal-girisi', icon: PackagePlus, group: 'menu', perm: ['stok.yonet'], keywords: 'stok malzeme teslim tedarikçi mal kabul', panel: true }),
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
  // Etiket basımı: yalnız profil mağaza ve etiket özelliği açıkken; ekran satışın İşlemler menüsünden de açılır
  {
    key: 'etiket',
    to: '/etiket',
    get label() {
      return t('etiket.ad');
    },
    get desc() {
      return t('etiket.bolumAciklama');
    },
    icon: Tag,
    group: 'menu',
    perm: ['etiket.bas'],
    get keywords() {
      return t('etiket.anahtarKelimeler');
    },
  },
  metinli('masaPlani', { key: 'masa-plani', to: '/yonetim/masa-plani', icon: LayoutGrid, group: 'salon', perm: ['ayar.yonet'], keywords: 'salon bahçe oda' }),
  metinli('musteriEkrani', { key: 'musteri-ekrani', to: '/yonetim/musteri-ekrani', icon: MonitorPlay, group: 'salon', perm: ['ayar.yonet'], keywords: 'ikinci ekran müşteri ekranı monitör tablet duyuru karekod tema görsel afiş resim logo' }),
  metinli('odeme', { key: 'odeme', to: '/yonetim/odeme', icon: CreditCard, group: 'salon', perm: ['ayar.yonet'], keywords: 'pluxee multinet sodexo' }),
  metinli('personel', { key: 'personel', to: '/yonetim/personel', icon: Users, group: 'ekip', perm: ['personel.yonet'], keywords: 'kullanıcı garson kasiyer pin' }),
  metinli('roller', { key: 'roller', to: '/yonetim/roller', icon: ShieldCheck, group: 'ekip', perm: ['personel.yonet'], keywords: 'pozisyon yetki kasiyer kör kasa' }),
  metinli('yazarkasa', { key: 'yazarkasa', to: '/yonetim/yazarkasa', icon: MonitorSmartphone, group: 'baglanti', perm: ['ayar.yonet'], keywords: 'ökc tokenx pavo eşleştir fiş' }),
  metinli('entegrasyon', { key: 'entegrasyon', to: '/yonetim/entegrasyon', icon: PlugZap, group: 'baglanti', perm: ['senkron.yonet', 'ayar.yonet'], keywords: 'laffogato senkron' }),
  metinli('platformlar', { key: 'platformlar', to: '/yonetim/platformlar', icon: Bike, group: 'baglanti', perm: ['senkron.yonet', 'ayar.yonet'], keywords: 'yemeksepeti getir trendyol uber eats migros paket kurye deneme siparişi' }),
  metinli('baglantiBilgileri', { key: 'baglanti-bilgileri', to: '/yonetim/baglanti-bilgileri', icon: KeyRound, group: 'baglanti', perm: ['ayar.yonet'], keywords: 'anahtar şifre adres env ayarlar dosyası asil paneli lafmaliyet uzaktan bulut token getir trendyol yemeksepeti kurulum bilgileri' }),
  metinli('ag', { key: 'ag', to: '/yonetim/ag', icon: Wifi, group: 'baglanti', perm: ['ayar.yonet', 'patron.panel'], keywords: 'tablet telefon ip adres karekod qr tailscale uzaktan internet vpn' }),
  metinli('ayarlar', { key: 'ayarlar', to: '/yonetim/ayarlar', icon: Settings2, group: 'sistem', perm: ['ayar.yonet'], keywords: 'yedek tema servis modu self servis yarı self numaratör' }),
  metinli('denetim', { key: 'denetim', to: '/yonetim/denetim', icon: ClipboardList, group: 'sistem', perm: ['ayar.yonet', 'patron.panel'], keywords: 'log alarm uyarı' }),
  metinli('hataKaydi', { key: 'hata-kaydi', to: '/yonetim/hata-kaydi', icon: Bug, group: 'sistem', perm: ['ayar.yonet'], keywords: 'hata log çökme destek sorun' }),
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
  menu: {
    get desc() {
      return t('yonetim.sitesiz.menu.aciklama');
    },
  },
  'masa-plani': {
    get desc() {
      return t('yonetim.sitesiz.masaPlani.aciklama');
    },
  },
  entegrasyon: {
    get label() {
      return t('yonetim.sitesiz.entegrasyon.ad');
    },
    get desc() {
      return t('yonetim.sitesiz.entegrasyon.aciklama');
    },
    keywords: 'senkron asil paneli',
  },
  'baglanti-bilgileri': {
    get desc() {
      return t('yonetim.sitesiz.baglantiBilgileri.aciklama');
    },
  },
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
