import { useQueryClient } from '@tanstack/react-query';
import { RotateCcw } from 'lucide-react';
import { useState } from 'react';
import { IS_ETIKET_EN_COK } from '@shared/etiket';
import type { AtlananDTO, EtiketEkraniDTO, EtiketIsiDTO } from '@shared/etiket-ekrani';
import { Button } from '@/components/ui/Button';
import { Modal } from '@/components/ui/Modal';
import { Card, Notice } from '@/components/ui/misc';
import { errorMessage, post } from '@/lib/api';
import { useT } from '@/lib/dil';
import { etiketleriEkle } from '@/lib/etiket-listesi';
import { toast } from '@/lib/toast';

/** Ekranın açılış yanıtının sorgusu (GET /etiket) */
export const ETIKET_DURUM_KEY = ['etiket', 'durum'];

/**
 * Yazıcıdaki iş: ilerleme, yazıcının beklediği (kâğıt, şerit, kapak, yanıt), yarıda kalan işin sorusu ve kapanan işin sonucu.
 * "Basıldı" denmez, "yazıcıya gönderildi" denir: kâğıda çıkanı kasa görmez
 */
export function IsKarti({ is, yarim }: { is: EtiketIsiDTO; yarim: boolean }) {
  const t = useT();
  const qc = useQueryClient();
  const [mesgul, setMesgul] = useState(false);
  const [soru, setSoru] = useState(false);
  const { gonderilen: n, toplam } = is;
  const acik = is.asama === 'suruyor' || is.asama === 'bekliyor';

  const istek = async (yol: string, govde?: object) => {
    setMesgul(true);
    try {
      const yeni = await post<EtiketIsiDTO>(`/etiket/is/${is.id}/${yol}`, govde ?? {});
      qc.setQueryData<EtiketEkraniDTO>(ETIKET_DURUM_KEY, (d) => d && { ...d, is: yeni });
    } catch (e) {
      toast.err(t('etiket.is.olmadi') + `. ${errorMessage(e)}`);
    } finally {
      setMesgul(false);
      setSoru(false);
      void qc.invalidateQueries({ queryKey: ETIKET_DURUM_KEY });
    }
  };
  const tekrar = () => {
    const eklenen = etiketleriEkle(is.satirlar.map((s) => ({ ...s, eski: null })));
    if (eklenen === null) toast.err(t('etiket.once.cok', { n: IS_ETIKET_EN_COK }));
    else if (eklenen) toast.ok(t('etiket.is.tekrarEklendi'));
    else toast.info(t('etiket.ekle.hepsiVar'));
  };

  const baslik =
    is.asama === 'yarida' ? t('etiket.is.yarida', { n, toplam }) : is.asama === 'bitti' ? t('etiket.is.bitti', { n }) : is.asama === 'iptal' ? t('etiket.is.iptal', { n, toplam }) : t('etiket.is.gonderilen', { n, toplam });
  return (
    <Card title={t('etiket.is.baslik')}>
      <div className="space-y-3 p-5" data-etiket-is={is.asama}>
        <p role="status" className="tabular text-sm font-medium">
          {baslik}
        </p>
        {acik && (
          <div role="progressbar" aria-label={t('etiket.is.baslik')} aria-valuemin={0} aria-valuemax={toplam} aria-valuenow={n} className="h-2 overflow-hidden rounded-full bg-[var(--k-well-2)]">
            <div className="h-full rounded-full bg-[var(--admin-primary)] transition-[width] duration-300" style={{ width: `${toplam ? (n * 100) / toplam : 0}%` }} />
          </div>
        )}
        {is.neden && !is.iptalEdiliyor && <Notice tone="warn" role="alert">{t(`etiket.is.bekle.${is.neden}`)}</Notice>}
        {is.iptalEdiliyor && <p className="text-sm text-muted">{t('etiket.is.durduruluyor')}</p>}
        <Atlananlar baslik={t('etiket.is.basilmayan')} satirlar={is.atlanan.filter((a) => a.neden !== 'degisti')} />
        <Atlananlar baslik={t('etiket.is.degisen')} satirlar={is.atlanan.filter((a) => a.neden === 'degisti')} />
        <div className="flex flex-wrap gap-2">
          {acik && (
            <Button size="lg" loading={mesgul} disabled={is.iptalEdiliyor} onClick={() => void istek('iptal')}>
              {t('etiket.is.durdur')}
            </Button>
          )}
          {is.asama === 'yarida' && (
            <>
              <Button variant="primary" size="lg" loading={mesgul} disabled={yarim} onClick={() => (is.sonEtiketSorulur ? setSoru(true) : void istek('devam', { sonEtiketCikti: true }))}>
                {t('etiket.is.devam')}
              </Button>
              <Button size="lg" disabled={mesgul} onClick={() => void istek('iptal')}>
                {t('etiket.is.birak')}
              </Button>
            </>
          )}
          {!acik && is.asama !== 'yarida' && is.satirlar.length > 0 && (
            <Button icon={<RotateCcw className="size-4" />} onClick={tekrar}>
              {t('etiket.is.tekrar')}
            </Button>
          )}
        </div>
      </div>
      <Modal
        open={soru}
        onClose={() => setSoru(false)}
        title={t('etiket.is.ciktiMi')}
        size="sm"
        footer={
          <div className="flex flex-wrap justify-end gap-2">
            <Button size="lg" disabled={mesgul} onClick={() => void istek('devam', { sonEtiketCikti: false })}>
              {t('etiket.is.cikmadi')}
            </Button>
            <Button size="lg" disabled={mesgul} onClick={() => void istek('devam', { sonEtiketCikti: true })}>
              {t('etiket.is.cikti')}
            </Button>
          </div>
        }
      >
        <p className="p-5 text-sm">{t('etiket.is.ciktiMetin')}</p>
      </Modal>
    </Card>
  );
}

function Atlananlar({ baslik, satirlar }: { baslik: string; satirlar: AtlananDTO[] }) {
  if (!satirlar.length) return null;
  return (
    <Notice tone="warn" title={baslik}>
      <ul className="max-h-40 overflow-y-auto">
        {satirlar.map((a) => (
          <li key={a.productId}>{a.ad}</li>
        ))}
      </ul>
    </Notice>
  );
}
