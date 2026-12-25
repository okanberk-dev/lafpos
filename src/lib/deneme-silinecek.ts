import type { Dil, DilAnahtari } from '@shared/dil';
import type { SubeProfili } from '@shared/profil';
import { ekAcik, kapiAcik } from '@shared/profil-ekranlari';
import type { DenemeStatusDTO } from '@shared/types';
import { sayi } from './rapor-bicim';

/**
 * Mağazanın stoğu var ama kasanın sunucusu onu koruyarak bitirmeyi bilmiyor (yeni sayfa, eski sunucu): pencerede bitirme
 * düğmesi olmaz. Kafede ve stoğu kapalı mağazada hiçbir zaman
 */
export const bitirilemez = ({ stokKorunur, bitirilemez: ret, counts: c }: DenemeStatusDTO, profil: SubeProfili | null | undefined): boolean =>
  !stokKorunur && (!!ret || (c.stockProducts != null && c.stockMovements != null && (ekAcik('magazaStok', profil) || c.stockProducts > 0 || c.stockMovements > 0)));

/**
 * "Denemeyi bitir" penceresinin "Silinecek deneme kayıtları" satırları (components/admin/DenemeCard.tsx): sözlük anahtarı ve
 * ekranın dilinde biçimlenmiş sayılar. Yazarkasası olan şubede (kafe ve Türkiye mağazası) liste hep aynıdır. Yazarkasası
 * olmayan (Türkiye dışı) şubede yazarkasa fişi, paket platformu ve rezervasyon yalnız ekranı açıksa ya da silinecek kaydı
 * varsa sayılır: olmayan bir şey sorulmaz, silinecek bir kayıt da gizlenmez
 */
export function silinecekSatirlari(c: DenemeStatusDTO['counts'], profil: SubeProfili | null | undefined, dil: Dil): { anahtar: DilAnahtari; degerler: Record<string, string> }[] {
  const n = (v: number) => sayi(v, dil);
  const yazarkasa = kapiAcik('yazarkasa', profil);
  // Mağazada adisyon yok, satış var
  const masa = kapiAcik('masa', profil);
  const satis = { adisyon: n(c.orders), odeme: n(c.payments) };
  return [
    yazarkasa || c.fiscalReceipts > 0
      ? { anahtar: masa ? ('deneme.sil.adisyonlar' as const) : ('deneme.sil.adisyonlarMagaza' as const), degerler: { ...satis, fis: n(c.fiscalReceipts) } }
      : { anahtar: masa ? ('deneme.sil.adisyonlarYalin' as const) : ('deneme.sil.adisyonlarYalinMagaza' as const), degerler: satis },
    { anahtar: 'deneme.sil.gunler' as const, degerler: { gun: n(c.days), hareket: n(c.cashMovements) } },
    ...(yazarkasa || c.platformOrders > 0
      ? [{ anahtar: 'deneme.sil.rezervasyonlar' as const, degerler: { rezervasyon: n(c.reservations), platform: n(c.platformOrders) } }]
      : kapiAcik('rezervasyon', profil) || c.reservations > 0
        ? [{ anahtar: 'deneme.sil.rezervasyonYalin' as const, degerler: { rezervasyon: n(c.reservations) } }]
        : []),
    { anahtar: 'deneme.sil.musteriler' as const, degerler: { sayi: n(c.customers) } },
    { anahtar: 'deneme.sil.denetim' as const, degerler: { sayi: n(c.audit) } },
  ];
}
