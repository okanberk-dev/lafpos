import { useQuery } from '@tanstack/react-query';
import type { AgAdresiDTO } from '@shared/types';
import { get } from './api';
import { DEMO } from './demo';
import { REMOTE } from './remote';
import { tabletKoku } from './tablet-koku';

export const agAdresiSorgusu = { queryKey: ['ag', 'adres'], queryFn: () => get<AgAdresiDTO>('/ag/adres'), staleTime: 60_000 };

/** Tablete yazılacak adresin başı; bilinene dek `undefined` */
export function useTabletKoku(): string | null | undefined {
  const sabit = DEMO || REMOTE;
  const q = useQuery({ ...agAdresiSorgusu, enabled: !sabit });
  if (typeof window === 'undefined') return null;
  if (sabit) return window.location.origin;
  const koku = tabletKoku(window.location, q.data?.url ?? null);
  return koku ?? (q.isPending ? undefined : null);
}
