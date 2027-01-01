import { Hand, TriangleAlert } from 'lucide-react';
import { type ReactNode, useEffect, useRef } from 'react';
import { tl } from '@shared/money';
import { asistanSorusu } from '@/lib/asistan-sorusu';
import { type IsSorusu, kartMetinleri, type ParaSorusu } from '@/lib/kasa-asistan';
import { useMagazaT } from '@/lib/magaza-dili';
import { dugmeAcik, GERI_SAYIM_MS, geriSayimKalan, type OnayDurumu } from '@/lib/sesli-onay';
import { Button } from './ui/Button';
import { Notice } from './ui/misc';

/**
 * Asistan penceresinin altında duran soru (K3; kurallar src/lib/sesli-onay.ts). Satış ve ödeme iki kez sorulur: tutar
 * büyük, sunucunun adisyonundan. İkinci onayın düğmesi başka yerde ve ilk iki saniye kapalıdır: çift dokunuş para almaz,
 * ilk düğmenin yeri ikinci aşamada boştur. Ekleme kısa geri sayımla yapılır ("Dur"); Tükendi'de gerekirse tek dokunuş.
 */

/** Soruda görünen en çok kalem satırı: düğmeler küçük telefonda da ekranda kalır */
const SATIR = 4;

export function AsistanSorusu() {
  const { acik, an } = asistanSorusu.depo();
  const kutu = useRef<HTMLDivElement | null>(null);
  const asama = acik?.tur === 'para' ? acik.durum.asama : acik?.tur;
  // Odak her aşamada Vazgeç'te: Enter'a basılı tutmak ya da yazıp Enter'a basmak ödemeyi onaylamaz
  useEffect(() => {
    if (asama) kutu.current?.querySelector<HTMLElement>('[data-vazgec]')?.focus({ preventScroll: true });
  }, [asama]);
  if (!acik) return null;
  return (
    <div ref={kutu} role="group" aria-labelledby="asistan-sorusu" className="flex flex-col gap-3">
      {acik.tur === 'para' ? (
        <ParaOnayi soru={acik.soru} durum={acik.durum} sesli={acik.sesli} an={an} />
      ) : acik.tur === 'sayim' ? (
        <Sayim is={acik.is} kalan={geriSayimKalan(acik.sayim, an)} />
      ) : (
        <Teyit is={acik.is} />
      )}
    </div>
  );
}

function Vazgec({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <Button data-vazgec size="xl" wrap className={className} onClick={asistanSorusu.vazgec}>
      {children}
    </Button>
  );
}

function ParaOnayi({ soru, durum, sesli, an }: { soru: ParaSorusu; durum: OnayDurumu; sesli: boolean; an: number }) {
  const t = useMagazaT();
  const { asama } = durum;
  const { baslik: adisyon, satirlar } = kartMetinleri({ ton: 'bilgi', baslik: soru.adisyon, satirlar: soru.satirlar }, t);
  const tutar = tl(soru.tutar);
  const acik = dugmeAcik(durum, an);
  const dokun = () => asistanSorusu.dokun(asama);
  return (
    <>
      <div>
        <h3 id="asistan-sorusu" className="text-[13px] font-semibold text-ink-2">
          {t('asistan.soru.odeme')}
        </h3>
        <p className="tabular font-headline text-4xl font-bold leading-tight tracking-[-0.03em] text-ink">{tutar}</p>
        <p className="text-sm font-medium text-ink">{t('asistan.soru.odemeAdisyon', { adisyon, tur: soru.tur })}</p>
        <p className="text-pretty text-[13px] text-muted">
          {[...satirlar.slice(0, SATIR), ...(satirlar.length > SATIR ? [t('asistan.soru.dahaKalem', { n: satirlar.length - SATIR })] : []), ...(soru.verilen != null ? [t('asistan.soru.verilen', { tutar: tl(soru.verilen) })] : [])].join(' · ')}
        </p>
      </div>
      {asama === 'uyari' && soru.tekrar && (
        <Notice tone="warn" role="alert">
          {t(soru.tekrar.ayni === 'adisyon' ? 'asistan.soru.tekrarAdisyon' : 'asistan.soru.tekrarTutar', { sn: soru.tekrar.sn })}
        </Notice>
      )}
      {asama === 'ikinci' && soru.ask && (
        <Notice tone="warn" role="alert" title={soru.ask.title}>
          {soru.ask.body}
        </Notice>
      )}
      {asama === 'birinci' && sesli && <p className="text-pretty text-[13px] text-ink-2">{t('asistan.soru.sesliIpucu')}</p>}
      {asama === 'ikinci' ? (
        <>
          <Button size="xl" wrap block variant={soru.ask?.tone === 'danger' ? 'danger' : 'ink'} ring={false} disabled={!acik} onClick={dokun}>
            {soru.ask?.confirmLabel ?? t('asistan.soru.ikinci', { tutar })}
          </Button>
          <div className="grid grid-cols-2 items-center gap-2">
            <Vazgec>{soru.ask?.cancelLabel ?? t('asistan.soru.vazgec')}</Vazgec>
            <p role="status" className="text-pretty text-[13px] text-ink-2">
              {t('asistan.soru.ikinciBilgi')}
            </p>
          </div>
        </>
      ) : (
        <div className="grid grid-cols-2 gap-2">
          <Vazgec>{t('asistan.soru.vazgec')}</Vazgec>
          <Button size="xl" wrap variant={asama === 'uyari' ? 'warn' : 'ink'} ring={false} icon={asama === 'uyari' ? <TriangleAlert className="size-4" /> : undefined} onClick={dokun}>
            {t(asama === 'uyari' ? 'asistan.soru.tekrarDevam' : 'asistan.soru.birinci')}
          </Button>
        </div>
      )}
    </>
  );
}

function Baslik({ is }: { is: IsSorusu }) {
  const t = useMagazaT();
  const { baslik, satirlar } = kartMetinleri({ ton: 'bilgi', ...is }, t);
  return (
    <div>
      <h3 id="asistan-sorusu" className="text-base font-semibold leading-6 text-ink">
        {baslik}
      </h3>
      {satirlar.length > 0 && <p className="text-pretty text-sm text-ink-2">{[...satirlar.slice(0, SATIR), ...(satirlar.length > SATIR ? [t('asistan.soru.dahaKalem', { n: satirlar.length - SATIR })] : [])].join(' · ')}</p>}
    </div>
  );
}

function Sayim({ is, kalan }: { is: IsSorusu; kalan: number }) {
  const t = useMagazaT();
  return (
    <>
      <div className="flex items-start gap-3">
        <div className="min-w-0 flex-1">
          <Baslik is={is} />
        </div>
        <span className="tabular shrink-0 text-sm font-semibold text-ink-2">{t('asistan.soru.saniye', { n: Math.ceil(kalan / 1000) })}</span>
      </div>
      <span aria-hidden="true" className="h-1 overflow-hidden rounded-full bg-[var(--k-well-2)]">
        <span className="block h-full origin-left rounded-full bg-[var(--band-accent)] transition-transform duration-200 ease-linear motion-reduce:transition-none" style={{ transform: `scaleX(${kalan / GERI_SAYIM_MS})` }} />
      </span>
      <Button data-vazgec size="xl" block variant="dangerOutline" icon={<Hand className="size-5" />} onClick={asistanSorusu.vazgec}>
        {t('asistan.soru.dur')}
      </Button>
    </>
  );
}

function Teyit({ is }: { is: IsSorusu }) {
  const t = useMagazaT();
  return (
    <>
      <Baslik is={is} />
      <div className="grid grid-cols-2 gap-2">
        <Vazgec>{t('asistan.soru.vazgec')}</Vazgec>
        <Button size="xl" wrap variant="ink" ring={false} onClick={() => asistanSorusu.dokun('birinci')}>
          {t(is.onayla ?? 'asistan.soru.yap')}
        </Button>
      </div>
    </>
  );
}
