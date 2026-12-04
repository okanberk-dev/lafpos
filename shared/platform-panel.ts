import { PLATFORM_LABEL, type PlatformMode } from './platforms';

/**
 * Paket servis anahtarları Asil yönetim panelinden (docs/03-ENTEGRASYON.md §4b "Paket servis bağlantıları",
 * docs/PAKET-PLATFORMLARI.md): sunucu ve arayüzün ortak sözlüğü. Sahip Trendyol Go, Yemeksepeti ve Getir değerlerini panelde
 * Şube ayarları › Paket servis bağlantıları'na girer; kasa onları 10 dakikalık bağlantı sorusunun yanıtından alır,
 * bağlantıyı sınar ve platformu kendiliğinden açar. Buradaki her şey değersizdir: yalnız platformun adı, modu ve sabit
 * sonuç kodu (anahtar, parola ya da platformun hata metni hiçbir yerde geçmez).
 */

/** Panelin kasadaki görünen adı */
export const PANEL_ADI = 'Asil yönetim paneli';

/** Anahtarı panelden gelebilen platformlar (shared/baglanti.ts `CLOUD_KEY_GROUPS` ile aynı kimlikler) */
export const PANEL_PLATFORMLARI = ['trendyol', 'yemeksepeti', 'getir'] as const;
export type PanelPlatform = (typeof PANEL_PLATFORMLARI)[number];

/**
 * Bağlantı sınamasının sonucu (kasada saklanan): `ok` platform bilgileri kabul etti; `bekliyor` henüz sınanmadı; `yetki`
 * platform bilgileri reddetti (401/403); `ag` platforma ulaşılamadı (ağ, zaman aşımı, 5xx; sonraki bağlantı sorusunda
 * yeniden denenir); `eksik` zorunlu alan eksik (bağdaştırıcı yapılandırılmış değil, istek atılmaz); `hata` başka hata;
 * `merkez` (Yemeksepeti) entegratörün bilgileri AsilPOS Uzaktan'da tanımlı değil (sahibin değil, sistemi kuranın işi);
 * `kayit` (Yemeksepeti) restoranın POS kimliği başka şubeye kayıtlı
 */
export const SINAMA_SONUCLARI = ['ok', 'bekliyor', 'yetki', 'ag', 'eksik', 'hata', 'merkez', 'kayit'] as const;
export type SinamaSonucu = (typeof SINAMA_SONUCLARI)[number];

/** Panele giden ve kasada gösterilen sonuç: sınamanınkiler ve `elle` (sınama geçmişti, platform kasada elle kapatıldı) */
export type PanelSonuc = SinamaSonucu | 'elle';

export interface PanelPlatformDurumu {
  /** Platformun kasadaki modu (rapordaki ve cümledeki mod) */
  mod: PlatformMode;
  sonuc: PanelSonuc;
  /** Son sınamanın anı; henüz sınanmadıysa null */
  at: number | null;
}

/** Kasadaki görünüm (Yönetim › Paket platformları ve Bağlantı bilgileri); eski sunucu göndermez */
export interface PanelGorunumu {
  /** Kasa panele bağlı mı (lafmaliyet adresi ve anahtarı tanımlı, şube seçili): değilse "Panelden şimdi al" çalışmaz */
  bagli: boolean;
  /** Panelin "Anahtar gelince platformu kendiliğinden aç" işareti (son yanıttaki; eski panelde false) */
  otomatik: boolean;
  /** Yalnız değerleri panelden gelen platformlar */
  platformlar: Partial<Record<PanelPlatform, PanelPlatformDurumu>>;
}

/** Panele giden raporun bir öğesi: `<platform>:<mod>:<sonuc>` (yalnız sabit kodlar) */
export const pdurumOgesi = (platform: PanelPlatform, mod: PlatformMode, sonuc: PanelSonuc) => `${platform}:${mod}:${sonuc}`;
/** Panelin öğeyi doğruladığı desen (iki taraf aynı deseni kullanır) */
export const PDURUM_OGESI = /^(trendyol|yemeksepeti|getir):(kapali|deneme|canli):(ok|bekliyor|yetki|ag|eksik|hata|merkez|kayit|elle)$/;
/** Panelin değer özeti (`platform.surum`, sorguda `psurum`) */
export const PANEL_SURUMU = /^[0-9a-f]{16}$/;

export type PanelTonu = 'iyi' | 'bilgi' | 'uyari' | 'hata';

/** Platformun adı yönelme hâlinde ("… ulaşılamadı") */
const YONELME: Record<PanelPlatform, string> = { trendyol: `${PLATFORM_LABEL.trendyol}’ya`, yemeksepeti: `${PLATFORM_LABEL.yemeksepeti}’ne`, getir: `${PLATFORM_LABEL.getir}’e` };

/**
 * Sonucun kasadaki sade Türkçesi (iki ekranda aynı cümle). `otomatik`: panelin işareti kapalıysa sınaması geçen kapalı
 * platformun neden kendiliğinden açılmadığı söylenir
 */
export function panelDurumMetni(platform: PanelPlatform, mod: PlatformMode, sonuc: PanelSonuc, otomatik = true): { metin: string; ton: PanelTonu } {
  switch (sonuc) {
    case 'ok':
      if (mod === 'canli') return { metin: 'Bağlantı sınandı, platform açık', ton: 'iyi' };
      if (mod === 'deneme') return { metin: 'Bağlantı sınandı; platform Deneme modunda, kendiliğinden açılmaz', ton: 'bilgi' };
      return {
        metin: otomatik
          ? 'Bağlantı sınandı; platform kapalı, Paket platformları’ndan açılır'
          : `Bağlantı sınandı; kendiliğinden açma ${PANEL_ADI}nde kapalı, platform Paket platformları’ndan açılır`,
        ton: 'bilgi',
      };
    case 'elle':
      return { metin: 'Bağlantı sınandı; platform kasada kapatıldı, kendiliğinden yeniden açılmaz', ton: 'bilgi' };
    case 'bekliyor':
      return { metin: 'Bağlantı sınanıyor', ton: 'bilgi' };
    case 'yetki':
      return platform === 'yemeksepeti'
        ? { metin: "Delivery Hero entegratör bilgilerini kabul etmedi: AsilPOS Uzaktan'daki Yemeksepeti bilgileri kontrol edilmeli (sistemi kuranın işi)", ton: 'hata' }
        : { metin: `${PLATFORM_LABEL[platform]} bu bilgileri kabul etmedi: ${PANEL_ADI}ndeki değerleri kontrol edin`, ton: 'hata' };
    case 'merkez':
      return { metin: "Yemeksepeti entegratör bilgileri AsilPOS Uzaktan'da henüz tanımlı değil (sistemi kuranın işi); tanımlanınca kendiliğinden sınanır", ton: 'uyari' };
    case 'kayit':
      return { metin: `Bu POS kimliği başka bir şubeye kayıtlı: ${PANEL_ADI}nde bu şube için yeni kimlik üretin`, ton: 'hata' };
    case 'ag':
      return { metin: `${YONELME[platform]} ulaşılamadı; 10 dakikada bir yeniden denenir`, ton: 'uyari' };
    case 'eksik':
      return {
        metin:
          platform === 'yemeksepeti'
            ? `POS kimliği eksik: ${PANEL_ADI}nde Yemeksepeti için POS kimliği üretin (AsilPOS Uzaktan da kurulu olmalı)`
            : platform === 'getir'
              ? `Zorunlu bilgi eksik: ${PANEL_ADI}nde iki Getir anahtarını da girin (AsilPOS Uzaktan da kurulu olmalı)`
              : `Zorunlu bilgi eksik: ${PANEL_ADI}nde bütün alanları doldurun`,
        ton: 'hata',
      };
    default:
      return { metin: `Bağlantı sınanamadı: ${PLATFORM_LABEL[platform]} beklenmeyen bir yanıt verdi. ${PANEL_ADI}nde değerleri kontrol edip “Panelden şimdi al”a basın`, ton: 'hata' };
  }
}
