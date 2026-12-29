/** Yalnız bu bilgisayarda açılan (localhost) ya da yalnız patronun cihazlarında açılan (Tailscale) adres */
const BASKA_CIHAZDA_ACILMAZ = /^(?:localhost|127\.\d+\.\d+\.\d+|\[?::1\]?|100\.(?:6[4-9]|[7-9]\d|1[01]\d|12[0-7])\.\d+\.\d+|.*\.ts\.net)$/i;

/**
 * Müşteriye dönük tablete yazılacak adresin başı. Kasa penceresi `localhost` ile açılır: o adres tablette tabletin kendisi
 * demektir, hiç açılmazdı; yerine kasanın ağdaki adresi. Kendi adresi ağda açılan cihaz (garson tableti) onu gösterir.
 * Kasa ağda görünmüyorsa null: yazılacak adres yok
 */
export function tabletKoku(yer: { hostname: string; origin: string }, agUrl: string | null): string | null {
  return BASKA_CIHAZDA_ACILMAZ.test(yer.hostname) ? agUrl : yer.origin;
}
