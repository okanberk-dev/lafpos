import { useState } from 'react';
import { bulunmaEki } from '@shared/panel-fiyat';
import type { MagazaStokUyarisiDTO } from '@shared/types';
import { Button } from '@/components/ui/Button';
import { Chip, Stepper } from '@/components/ui/Field';
import { Modal } from '@/components/ui/Modal';
import { useDilDegeri, useT } from '@/lib/dil';
import { FIYAT_AYARI, type Okutma } from '@/lib/okuyucu/algilayici';
import { useOkuyucu } from '@/lib/okuyucu/useOkuyucu';

/** Mağaza stoğu yetmeyen ürün: adı, eksik adet ve bulunduğu depolar (çok olan önce) */
export interface DepoSorusu {
  ad: string;
  eksik: number;
  magaza: number;
  depolar: MagazaStokUyarisiDTO['depolar'];
}
export interface DepoSecimi {
  depo: { id: number; name: string };
  adet: number;
}

/**
 * "Mağazada yok, Main stok'ta N adet var. Oradan transfer edilsin mi?" (mağaza satış ekranı; server/services/kasa-transfer.ts).
 * Adet eksik kalan kadar gelir, deponun miktarına kadar artar; birden çok depoda varsa çok olan seçili gelir. Hayır, Kapat ve
 * Escape aktarmaz, ürün satışta kalır. Stok yetkisi olmayana (`onay`) yetkili PIN'inin isteneceği baştan söylenir.
 *
 * Pencere açıkken okutulan kod düğmeye basmaz: öncelikli dinleyici onu ayırır, `onOkutma` satışın sırasına koyar (`sirada`)
 */
export function DepodanPenceresi({ soru, sirada, onay, onOkutma, onKapat, onEvet }: { soru: DepoSorusu; sirada: number; onay: boolean; onOkutma: (o: Okutma) => void; onKapat: () => void; onEvet: (s: DepoSecimi) => void }) {
  const t = useT();
  const dil = useDilDegeri();
  const [depo, setDepo] = useState(soru.depolar[0]!);
  const varsayilan = (d: { qty: number }) => Math.min(soru.eksik, d.qty);
  const [adet, setAdet] = useState(varsayilan(depo));
  useOkuyucu(true, onOkutma, FIYAT_AYARI, true);
  return (
    <Modal
      open
      onClose={onKapat}
      size="sm"
      title={t('perakende.depodanBaslik')}
      subtitle={<span className="block font-medium text-ink [overflow-wrap:anywhere]">{soru.ad}</span>}
      footer={
        <div className="grid grid-cols-2 gap-2">
          <Button onClick={onKapat}>{t('perakende.depodanHayir')}</Button>
          <Button variant="primary" onClick={() => onEvet({ depo, adet })}>
            {t('perakende.depodanEvet', { sayi: adet })}
          </Button>
        </div>
      }
    >
      <div className="space-y-4 p-4">
        <p className="text-[15px] leading-6 text-ink">
          {soru.magaza > 0 ? t('perakende.magazadaAz', { sayi: soru.magaza }) : t('perakende.magazadaYok')} {t('perakende.depodaVar', { depo: dil === 'tr' ? bulunmaEki(depo.name) : depo.name, sayi: depo.qty })}
        </p>
        {soru.depolar.length > 1 && (
          <div role="group" aria-label={t('perakende.depodanYer')} className="flex flex-wrap gap-2">
            {soru.depolar.map((d) => (
              <Chip
                key={d.id}
                on={d.id === depo.id}
                onClick={() => {
                  setDepo(d);
                  setAdet(varsayilan(d));
                }}
              >
                {d.name} ({d.qty})
              </Chip>
            ))}
          </div>
        )}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <span aria-hidden="true" className="text-sm font-medium text-ink-2">
            {t('perakende.depodanAdet')}
          </span>
          <Stepper label={t('perakende.depodanAdet')} value={adet} min={1} max={depo.qty} onChange={setAdet} />
        </div>
        {onay && <p className="text-[13px] leading-5 text-ink-2">{t('perakende.depodanOnay')}</p>}
        <p role="status" className="text-xs font-semibold text-ink empty:hidden">
          {sirada > 0 && t(sirada === 1 ? 'perakende.siradaTek' : 'perakende.sirada', { sayi: sirada })}
        </p>
      </div>
    </Modal>
  );
}
