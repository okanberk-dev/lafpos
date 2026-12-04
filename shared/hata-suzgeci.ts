/**
 * Ekran hata bildiriminin süzgeci (HK1; src/lib/hata-kaydi.ts kullanır): DOM'suz, testte doğrudan sınanır. Aynı ileti
 * dakikada bir, bir sayfa açılışında en çok 10 bildirim; tarayıcının zararsız uyarıları ve başka kökenden (eklenti) gelen
 * hata gönderilmez
 */
export const EKRAN_BILDIRIM_EN_COK = 10;
export const EKRAN_TEKRAR_MS = 60_000;

/** Gönderilmeyecek hata: zararsız tarayıcı uyarısı ya da başka kökenden (eklenti) gelen */
export function gormezden(ileti: string, dosya: string | null | undefined, origin: string): boolean {
  if (/ResizeObserver loop/i.test(ileti)) return true;
  if (/^Script error\.?$/i.test(ileti.trim())) return true;
  if (dosya && origin && !dosya.startsWith(origin) && !dosya.startsWith('/')) return true;
  return false;
}

/** Bildirim sayacı: `gec(ileti, an)` gönderilecekse kırpılmış iletiyi, değilse null döner */
export function bildirimSuzgeci(enCok = EKRAN_BILDIRIM_EN_COK, tekrarMs = EKRAN_TEKRAR_MS) {
  const son = new Map<string, number>();
  let gonderilen = 0;
  return (ileti: string, now: number): string | null => {
    const metin = ileti.trim().slice(0, 500);
    if (!metin || gonderilen >= enCok) return null;
    const onceki = son.get(metin);
    if (onceki != null && now - onceki < tekrarMs) return null;
    son.set(metin, now);
    gonderilen++;
    return metin;
  };
}
