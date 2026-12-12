/**
 * Günler arası iade (KP-17a; docs/kenya/iade-tasarim.md): kasa ile ekranın paylaştığı sabitler ve saf kurallar. Kapı
 * (yalnız mağaza şubesinde ve `iade` özelliği açıkken) shared/profil-ekranlari.ts `PROFIL_EKLERI.magazaIade`; tutar hesabı
 * shared/order-calc.ts (`iadeSatirTutari`, `iadeKdvDokumu`, `iadeYoluSiniri`); yazma sunucuda (server/services/iade.ts).
 */

/** Neden kodları (sabit liste; ekranda sözlükten `iade.neden.<kod>`). `diger` not ister */
export const IADE_NEDENLERI = ['kusurlu', 'beden', 'vazgecti', 'yanlis', 'diger'] as const;
export type IadeNedeni = (typeof IADE_NEDENLERI)[number];

export const iadeNedeniMi = (v: unknown): v is IadeNedeni => typeof v === 'string' && (IADE_NEDENLERI as readonly string[]).includes(v);

/** Sunucunun denetim kaydındaki Türkçe adları */
export const IADE_NEDEN_ADLARI: Record<IadeNedeni, string> = {
  kusurlu: 'Kusurlu',
  beden: 'Beden, ebat ya da renk uymadı',
  vazgecti: 'Müşteri vazgeçti',
  yanlis: 'Yanlış ürün',
  diger: 'Diğer',
};

/** Satırın stok durumu: satılabilir (stoğa döner) ya da hasarlı (satılamaz; döner sayılmaz). Kusurlu nedeninde hasarlı */
export const varsayilanStokaDoner = (neden: IadeNedeni): boolean => neden !== 'kusurlu';

/** İade süresi (gün): asıl satışın iş günü ile iadenin iş günü arasındaki fark bunu aşarsa süre dışı */
export const IADE_SURESI_VARSAYILAN = 14;
export const IADE_SURESI_EN_AZ = 1;
export const IADE_SURESI_EN_COK = 365;

export function iadeSuresi(v: unknown): number {
  return Number.isInteger(v) && (v as number) >= IADE_SURESI_EN_AZ && (v as number) <= IADE_SURESI_EN_COK ? (v as number) : IADE_SURESI_VARSAYILAN;
}

/** İki iş günü tarihi ("YYYY-MM-DD") arasındaki gün farkı (saat diliminden bağımsız) */
export function gunFarki(once: string, sonra: string): number {
  const g = (d: string) => Date.UTC(Number(d.slice(0, 4)), Number(d.slice(5, 7)) - 1, Number(d.slice(8, 10)));
  return Math.round((g(sonra) - g(once)) / 86_400_000);
}

/** Süre dışı mı: fark süreyi aşıyorsa */
export const sureDisiMi = (satisGunu: string, iadeGunu: string, sureGun: number): boolean => gunFarki(satisGunu, iadeGunu) > sureGun;

/** Fişteki iade no: R-000001 */
export const iadeNo = (no: number): string => `R-${String(no).padStart(6, '0')}`;

/** Hijyen ürünü yalnız kusurlu nedeniyle ve satılamaz (hasarlı) olarak iade edilir */
export const hijyenUygun = (neden: IadeNedeni, stokaDoner: boolean): boolean => neden === 'kusurlu' && !stokaDoner;

/** İade yolu olamayan ödeme türü cinsleri: açık hesap (para alınmadı) ve yemek platformu (online ödenmiş) */
export const IADE_YOLU_OLMAYAN_CINSLER: readonly string[] = ['cari', 'online'];
