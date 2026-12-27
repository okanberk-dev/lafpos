import { Link2, Loader2 } from 'lucide-react';
import type { PavoCihazAramasi } from '@shared/types';
import { Button } from '@/components/ui/Button';
import { Notice } from '@/components/ui/misc';
import { cn } from '@/lib/cn';
import { useDilDegeri, useT } from '@/lib/dil';
import { tarihSaat } from '@/lib/rapor-bicim';
import { sunucuMetni } from '@/lib/sunucu-metni';

/** Yazılan adresin kısa hâli: varsayılan şema ve port gösterilmez (192.168.1.50) */
export const shortAddress = (url: string | null) => (url ?? '').replace(/^https:\/\//, '').replace(/:4567$/, '');

/** "Yeni adresinde buldu" bildirimi bu kadar durur; sonra denetim kaydında */
const BULUNDU_MS = 12 * 3600_000;

/**
 * Kasanın ulaşamadığı cihazı ağda araması (server/okc/pavo-takip.ts): sürüyor, yeni adresinde bulundu, karar yöneticinin
 * ("Bu adresi kullan"), o adresteki cihaz yeniden eşleştirilmeli ya da bulunamadı. Aranmadıysa ve cihaz bilinen adresinde
 * yanıt veriyorsa hiçbir şey çizmez
 */
export function PavoAramaBildirimi({
  arama,
  kullanilan,
  kilitli,
  eslesiyor,
  onKullan,
  onEslestir,
}: {
  arama: PavoCihazAramasi;
  kullanilan: string | null;
  kilitli: boolean;
  eslesiyor: boolean;
  onKullan: (aday: PavoCihazAramasi['adaylar'][number]) => void;
  onEslestir: () => void;
}) {
  const t = useT();
  const dil = useDilDegeri();
  const eski = shortAddress(arama.eski);
  if (arama.suruyor)
    return (
      <Notice tone="info" role="status" icon={<Loader2 className="animate-spin" />} title={t('yazarkasa.pavo.arama.suruyor')} className="text-[13px]">
        {t('yazarkasa.pavo.arama.suruyorNot', { eski })}
      </Notice>
    );
  if (arama.sonuc === 'bulundu' && arama.at && Date.now() - arama.at < BULUNDU_MS)
    return (
      <Notice tone="success" role="status" title={t('yazarkasa.pavo.arama.bulundu', { at: tarihSaat(arama.at, dil) })} className="text-[13px] [overflow-wrap:anywhere]">
        {t('yazarkasa.pavo.arama.bulunduNot', { eski, yeni: shortAddress(arama.yeni) })}
      </Notice>
    );
  if (arama.sonuc === 'yok')
    return (
      <Notice tone="warn" title={t('yazarkasa.pavo.arama.yok')} className="text-[13px] [overflow-wrap:anywhere]">
        {t('yazarkasa.pavo.arama.yokNot', { eski })}
      </Notice>
    );
  if (arama.sonuc === 'sertifika')
    return (
      <Notice tone="warn" title={t('yazarkasa.pavo.arama.sertifika', { eski })} className="text-[13px] [overflow-wrap:anywhere]">
        <p>{t('yazarkasa.pavo.arama.sertifikaNot')}</p>
        <div className="mt-2">
          <Button size="sm" variant="primary" icon={<Link2 className="size-4" />} loading={eslesiyor} disabled={kilitli} onClick={onEslestir}>
            {t('yazarkasa.pavo.yenidenEslestir')}
          </Button>
        </div>
      </Notice>
    );
  if (arama.sonuc !== 'secim') return null;
  return (
    <Notice tone="warn" title={t('yazarkasa.pavo.arama.secim', { eski })} className="text-[13px]">
      <p>{t('yazarkasa.pavo.arama.secimNot')}</p>
      <ul className="mt-1 divide-y divide-[var(--admin-warning-line)]">
        {arama.adaylar.map((a) => (
          <li key={a.url} className="flex flex-wrap items-center gap-2.5 py-2">
            <span className="min-w-0 flex-1 basis-40">
              <span className="tabular block font-medium text-[var(--admin-text)] [overflow-wrap:anywhere]">{shortAddress(a.url)}</span>
              <span className={cn('block text-xs [overflow-wrap:anywhere]', a.ok && 'text-[var(--admin-success)]')}>
                {a.sertifika === 'baska'
                  ? t('yazarkasa.pavo.arama.baskaSertifika')
                  : a.ok
                    ? t(a.sertifika === 'ayni' ? 'yazarkasa.pavo.arama.ayniSertifika' : 'yazarkasa.pavo.seriTutuyor')
                    : t('yazarkasa.pavo.cihazSozu', { ek: a.message ? sunucuMetni(dil, a.message) : t('yazarkasa.pavo.seriTutmuyor') })}
              </span>
            </span>
            <Button size="sm" variant="secondary" loading={kullanilan === a.url} disabled={kilitli} onClick={() => onKullan(a)}>
              {t('yazarkasa.pavo.arama.kullan')}
            </Button>
          </li>
        ))}
      </ul>
    </Notice>
  );
}
