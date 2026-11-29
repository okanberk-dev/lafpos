/**
 * Kasa açılışı (docs/03-ENTEGRASYON.md §4d): yeni kasa "Denemeyi bitir, gerçek kullanıma başla" derken asıl yöneticinin
 * ladmin hesabıyla girer ve şubesini seçer. Sunucu (server/sync/ladmin-acilis.ts) ve pencere
 * (src/components/admin/DenemeCard.tsx) bu sözleri ve biçimleri paylaşır. Metinler adres yazmaz: kişiyi Yönetim
 * konsoluna yönlendirir.
 */

/** Kurulu (başka kasası olan) şubenin satırı: seçilemez, gri */
export const KURULU_NEDEN = 'Kurulu: değiştirmek için Yönetim konsolu';
/** Hiç seçilebilir şube yokken listenin altındaki cümle */
export const SUBE_YOK_ACILIS = 'Yönetim konsolunda Şubeler ve kasalar’dan şube açın ya da kurulu şubenin kasasını serbest bırakın, sonra Yenile’ye basın';
/** Giriş adımının notu */
export const YALNIZ_ASIL_ACAR = 'Yalnız asıl yönetici açar';
/** Kabuktaki şeridin sözü (yalnız doğrulama bekliyorsa) */
export const DOGRULAMA_BEKLIYOR = 'Yönetim konsolu doğrulaması bekliyor';

/** İlk personelin rolleri (ladmin › Şube ekleme › İlk personel): Patron, Müdür, Barista (kasada `kasiyer`) */
export const ILK_PERSONEL_ROLLERI = ['patron', 'mudur', 'kasiyer'] as const;
export type IlkPersonelRolu = (typeof ILK_PERSONEL_ROLLERI)[number];
export const ILK_PERSONEL_ETIKETI: Record<IlkPersonelRolu, string> = { patron: 'Patron', mudur: 'Müdür', kasiyer: 'Barista' };

/** Panelin giriş yanıtındaki şube satırı, kasanın sözleriyle */
export interface AcilisSubeDTO {
  id: string;
  ad: string;
  durum: 'bos' | 'kurulu';
  /** Kurulu şubenin son kabul edilen günü (YYYY-MM-DD) */
  sonGun: string | null;
  /** Bu kasanın kendi şubesi (kayıtlı kimlik ya da şube anahtarıyla imza) */
  buKasa: boolean;
  secilebilir: boolean;
  /** Seçilemiyorsa nedeni */
  neden: string | null;
}

/** İlk personelin kasadaki sonucu: işlenen ve atlanan kişiler (PIN yok) */
export interface IlkPersonelOzetiDTO {
  islenen: { rol: IlkPersonelRolu; ad: string }[];
  atlanan: { rol: IlkPersonelRolu; ad: string; neden: string }[];
}

/**
 * GET /api/admin/acilis (yalnız patron). `gerekli: false`: yeni akış devrede değil (canlı kasa, kilitli şube, gerçek gün,
 * eski kasa, tarayıcı demosu ya da panelin açılış ucu yok); pencere bugünkü gibi
 */
export type AcilisDurumDTO =
  | { gerekli: false }
  | {
      gerekli: true;
      /** giris: e-posta ve parola; sube: şube seçimi; hazir: bağlandı, PIN ve açılış; bekliyor: internet yokken sonraya bırakıldı */
      adim: 'giris' | 'sube' | 'hazir' | 'bekliyor';
      /** Panelin adresi (ekrandan değiştirilebilir) */
      adres: string;
      /** Son deneme ağ hatasıyla bitti: sonraya bırakılabilir */
      ertelenebilir: boolean;
      agHatasi: string | null;
      /** Girişi yapan asıl yöneticinin adı */
      kisi: string | null;
      subeler: AcilisSubeDTO[] | null;
      /** Bağlanılan şube (hazir) */
      sube: { id: string; ad: string } | null;
      /** Bağlantı bilgileri yazıldı, AsilPOS yeniden başlıyor */
      yenidenBasliyor: boolean;
      /** Gerçek kullanım başlamış (doğrulama sonraya bırakılmıştı) */
      canli: boolean;
      /** Bağlanırken gelen ilk personel (PIN yok); "Denemeyi bitir"de işlenir */
      ilkPersonel?: { rol: IlkPersonelRolu; ad: string }[];
      /** Bağlanırken gelen ama kasanın kurallarına uymayan kişiler */
      ilkPersonelAtlanan?: { rol: IlkPersonelRolu; ad: string; neden: string }[];
    };
