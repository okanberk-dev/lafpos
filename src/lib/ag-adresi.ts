import { useQuery } from '@tanstack/react-query';
import type { AgAdresiDTO } from '@shared/types';
import { get } from './api';
import { DEMO } from './demo';
import { REMOTE } from './remote';

export const agAdresiSorgusu = { queryKey: ['ag', 'adres'], queryFn: () => get<AgAdresiDTO>('/ag/adres'), staleTime: 60_000 };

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

/** Tablete yazılacak adresin başı; bilinene dek `undefined` */
export function useTabletKoku(): string | null | undefined {
  const sabit = DEMO || REMOTE;
  const q = useQuery({ ...agAdresiSorgusu, enabled: !sabit });
  if (typeof window === 'undefined') return null;
  if (sabit) return window.location.origin;
  const koku = tabletKoku(window.location, q.data?.url ?? null);
  return koku ?? (q.isPending ? undefined : null);
}
