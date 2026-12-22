import { useQuery } from '@tanstack/react-query';
import { useEffect } from 'react';
import { kontrolDurumSorgusu } from './kontrol';
import { pushEsitle } from './push';
import { REMOTE, remoteSetupQuery } from './remote';

/**
 * Kabukta bir kez: cihazın bildirim aboneliği oturumdaki kişiyle uzlaştırılır (src/lib/push.ts `pushEsitle`). Örnek ve
 * parolasız görünümde hiç; kişi kabuğun zaten okuduğu panelden bilinir, ek okuma yok
 */
export function usePushEsitle() {
  const setup = useQuery({ ...remoteSetupQuery, enabled: REMOTE, staleTime: Infinity, refetchOnWindowFocus: false });
  const gercek = REMOTE && setup.isSuccess && !setup.data.demo && !setup.data.open;
  const kisi = useQuery({ ...kontrolDurumSorgusu, enabled: gercek, refetchInterval: false, staleTime: 5 * 60_000, retry: false, select: (d) => (d.demo ? null : `${d.ben.rol} ${d.ben.eposta ?? ''}`) }).data;
  useEffect(() => {
    if (gercek && kisi) void pushEsitle(kisi.startsWith('sahip ')).catch(() => undefined);
  }, [gercek, kisi]);
}
