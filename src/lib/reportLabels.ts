import { cevir, type Dil } from '@shared/dil';
import { ORDER_TYPE_LABEL } from '@shared/labels';
import type { Ceviri } from './dil';

type SatisTuru = keyof typeof ORDER_TYPE_LABEL;

/** Satış türünün adı (masa, paket…) ekranın dilinde; bilinmeyen tür olduğu gibi */
export const typeLabel = (t: Ceviri, type: string): string => (Object.hasOwn(ORDER_TYPE_LABEL, type) ? t(`acikSatis.tur.${type as SatisTuru}`) : type);

/** Sunucunun yazdığı yer (Raporlar, Patron): masa adı olduğu gibi, satış türünün Türkçe adı ("Tezgâh") ekranın dilinde */
export const placeLabel = (t: Ceviri, place: string): string => {
  const type = (Object.keys(ORDER_TYPE_LABEL) as SatisTuru[]).find((k) => ORDER_TYPE_LABEL[k] === place);
  return type ? t(`acikSatis.tur.${type}`) : place;
};

/** Dönem bir takvim ayının tamamı mı: ayın 1'inden aynı ayın son gününe ("2026-02-01" – "2026-02-28") */
function wholeMonth(range: { from: string; to: string }): boolean {
  const [y, m, d] = range.from.split('-').map(Number);
  if (!y || !m || d !== 1 || range.to.slice(0, 7) !== range.from.slice(0, 7)) return false;
  return Number(range.to.slice(8, 10)) === new Date(Date.UTC(y, m, 0)).getUTCDate();
}

/**
 * Raporlar KPI şeridinin kıyas etiketi. Sunucunun uzun adı (server/services/reports.ts `comparison`) kısaltılırken
 * neyle kıyaslandığı kaybolmaz: "Geçen hafta" demez (dönem seçicideki "Geçen hafta" toplamıyla karışır), ayın ilk
 * günlerini ve "aynı saate kadar" kesimini söyler. Kıyas dönemi (`range`) önceki ayın tamamıysa yalnız "Önceki ay"
 * (Ekim'in tamamı Eylül'ün tamamıyla: "Önceki ayın ilk 30 günü" değil).
 */
export function previousShort(label: string, range?: { from: string; to: string }, dil: Dil = 'tr'): string {
  const partial = /aynı saate kadar/.test(label);
  let base: string;
  if (label.startsWith('önceki ay')) {
    const days = range ? Math.round((Date.parse(`${range.to}T00:00:00Z`) - Date.parse(`${range.from}T00:00:00Z`)) / 86_400_000) + 1 : null;
    base = range && wholeMonth(range) ? cevir(dil, 'rapor.onceki.ay') : days && days > 0 ? cevir(dil, 'rapor.onceki.ayIlk', { gun: days }) : cevir(dil, 'rapor.onceki.ayAyni');
  } else if (label.startsWith('geçen hafta')) {
    base = cevir(dil, 'rapor.onceki.birHafta');
  } else {
    const weeks = label.match(/^(\d+) hafta/)?.[1];
    base = weeks ? cevir(dil, 'rapor.onceki.hafta', { sayi: weeks }) : cevir(dil, 'rapor.onceki.donem');
  }
  return partial ? cevir(dil, 'rapor.onceki.buSaate', { ne: base }) : base;
}

/**
 * "İndirim ve ikram" KPI'sinin dökümü: değer `discounts + complimentary`, complimentary ödenmez ve zayiyi de içerir.
 * İndirim hep yazılır; ikram (ödenmez ve zayi dışı), ödenmez ve zayi sıfırsa düşer; iptal ciroya girmez, sonda.
 */
export function lossParts(s: { discounts: number; complimentary: number; odenmez: number; zayi: number; voided: number }, fmt: (k: number) => string, dil: Dil = 'tr'): string {
  const ikram = Math.max(0, s.complimentary - s.odenmez - s.zayi);
  return [cevir(dil, 'rapor.kayip.indirim', { tutar: fmt(s.discounts) }), ikram > 0 && cevir(dil, 'rapor.kayip.ikram', { tutar: fmt(ikram) }), s.odenmez > 0 && cevir(dil, 'rapor.kayip.odenmez', { tutar: fmt(s.odenmez) }), s.zayi > 0 && cevir(dil, 'rapor.kayip.zayi', { tutar: fmt(s.zayi) }), s.voided > 0 && cevir(dil, 'rapor.kayip.iptal', { tutar: fmt(s.voided) })].filter(Boolean).join(' · ');
}

/**
 * Sunucunun kıyas dönemi adı (server/services/reports.ts `comparison`; Türkçe veri) ekranın dilinde. Türkçede olduğu
 * gibi; başka dilde bilinen kalıplar sözlükten, tanınmayan ad olduğu gibi
 */
export function previousLabel(label: string, dil: Dil = 'tr'): string {
  if (dil === 'tr') return label;
  const partial = /aynı saate kadar/.test(label);
  const weeks = label.match(/^(\d+) hafta/)?.[1];
  const base = label.startsWith('önceki ay') ? cevir(dil, 'rapor.kiyasDonemi.ay') : label.startsWith('geçen hafta') ? cevir(dil, 'rapor.kiyasDonemi.hafta') : weeks ? cevir(dil, 'rapor.kiyasDonemi.haftalar', { sayi: weeks }) : label.replace(/, aynı saate kadar$/, '');
  return partial ? cevir(dil, 'rapor.kiyasDonemi.ayniSaate', { ne: base }) : base;
}
