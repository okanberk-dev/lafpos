import { useMutation, useQuery } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import type { AgAdresiDTO } from '@shared/types';
import { kodluMetin } from '@shared/uyari-kodlari';
import { agAdresiSorgusu } from '@/lib/ag-adresi';
import { errorMessage, post } from '@/lib/api';
import { DEMO } from '@/lib/demo';
import { useDilDegeri, useT } from '@/lib/dil';
import { REMOTE } from '@/lib/remote';
import { toast } from '@/lib/toast';
import { QrCode } from './QrCode';
import { Button } from './ui/Button';
import { Modal } from './ui/Modal';

/**
 * Kasa bilgisayarının ağ adresi değişince (server/lib/adres-takip.ts) kabuğun üstünde sarı satır: dokununca yeni karekod.
 * Oturumu olan herkes görür (tabletleri açılışta personel bağlar); "Tabletleri bağladım" bütün ekranlarda kaldırır, eski
 * adres geri gelirse kendiliğinden kalkar. Boyu ve rengi lisans satırıyla aynı (LicenseStrip)
 */
export function AgAdresiSeridi() {
  const t = useT();
  const dil = useDilDegeri();
  const [acik, setAcik] = useState(false);
  const q = useQuery({ ...agAdresiSorgusu, enabled: !REMOTE && !DEMO });
  const degisim = q.data?.degisim;
  const tamam = useMutation({
    mutationFn: (yeni: string) => post<{ ok: true }>('/ag/adres/goruldu', { yeni }),
    onSuccess: async () => {
      setAcik(false);
      await q.refetch();
    },
    onError: (e) => toast.err(errorMessage(e)),
  });
  const yok = !degisim;
  // Uyarı başka yoldan kalktı (eski adres döndü, başka ekran kapattı): pencere bir sonraki değişiklikte kendiliğinden açılmaz
  useEffect(() => {
    if (yok) setAcik(false);
  }, [yok]);
  if (!degisim) return null;
  return (
    <>
      <button
        type="button"
        data-ag-adresi=""
        onClick={() => setAcik(true)}
        className="min-h-11 w-full shrink-0 border-b border-[var(--admin-warning-line)] bg-[var(--admin-warning-soft)] px-4 py-1.5 text-center text-[13px] font-medium leading-5 text-ink md:rounded-xl md:border"
      >
        {kodluMetin(dil, 'K-206')} <span className="whitespace-nowrap font-semibold underline underline-offset-2">{t('ag.degisti.goster')}</span>
      </button>
      <Modal
        open={acik}
        onClose={() => setAcik(false)}
        title={t('ag.degisti.baslik')}
        size="sm"
        footer={
          <Button block variant="primary" loading={tamam.isPending} onClick={() => tamam.mutate(degisim.yeni)}>
            {t('ag.degisti.tamam')}
          </Button>
        }
      >
        <AgAdresiGovdesi url={q.data?.url ?? null} degisim={degisim} />
      </Modal>
    </>
  );
}

function AgAdresiGovdesi({ url, degisim }: { url: string | null; degisim: NonNullable<AgAdresiDTO['degisim']> }) {
  const t = useT();
  return (
    <div className="space-y-4 p-5 text-sm text-ink-2">
      <p className="text-pretty">{t('ag.degisti.neden', { eski: degisim.eski, yeni: degisim.yeni })}</p>
      {url ? (
        <div className="flex flex-col items-center gap-2">
          <QrCode value={url} label={t('ag.karekod', { adres: url })} className="size-48" />
          <p className="tabular break-all text-center text-base font-semibold text-ink">{url}</p>
        </div>
      ) : (
        <p className="text-pretty font-medium text-ink">{t('ag.yerel.yokNot')}</p>
      )}
      <p className="text-pretty">{t('ag.degisti.okut')}</p>
      <p className="text-pretty text-xs text-muted">{t('ag.yerel.sabitIp')}</p>
    </div>
  );
}
