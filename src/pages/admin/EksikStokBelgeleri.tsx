import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ChevronRight, FileCheck2 } from 'lucide-react';
import { type ReactNode, useState } from 'react';
import type { StokEksikBelgeDTO, StokGeriListesiDTO, StokGeriOnizlemeDTO, StokGeriSonucuDTO } from '@shared/stok-belgesi';
import { adListesi } from '@/components/admin/StokSonucu';
import { Badge, EmptyState } from '@/components/admin/ui';
import { Button } from '@/components/ui/Button';
import { Field } from '@/components/ui/Field';
import { ErrorState, ListSkeleton, Notice } from '@/components/ui/misc';
import { Modal } from '@/components/ui/Modal';
import { PasswordInput } from '@/components/ui/PasswordInput';
import { ApiError, errorMessage, get, post } from '@/lib/api';
import { useDilDegeri, useT } from '@/lib/dil';
import { tarihSaat } from '@/lib/rapor-bicim';
import { toast } from '@/lib/toast';

const BOLUM_BASLIGI = 'text-sm font-semibold text-[var(--admin-text)]';
const LISTE = 'mt-1 divide-y divide-[var(--admin-divider)]';
const IKINCIL = 'block text-xs text-[var(--admin-text-soft)] [overflow-wrap:anywhere]';
/**
 * "Eksik stok belgelerini geri getir" (server/services/stok-geri-getir.ts; yalnız patron): panelde olup kasada olmayan
 * belgeler ve bilinenleri, işaretlenenler geri gelince her ürünün adedi (şimdi ve sonra), sonra patronun PIN'iyle geri getirme.
 * Pencere öğüt vermez ve hiçbir belgeyi seçmez: kasa nelerin yeniden girildiğini bilemez, patron "Sonra" sütununu raftakiyle
 * karşılaştırdığını işaretler. Ürünü ya da deposu kasada olmayan belge seçilemez. Kasa ya da panel henüz bilmiyorsa pencere
 * bunu söyler, panele istek gitmez
 */
export function EksikStokBelgeleri({ onClose }: { onClose: () => void }) {
  const t = useT();
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ['stok-geri-getir'], queryFn: () => get<StokGeriListesiDTO>('/stock/geri-getir'), gcTime: 0, retry: false, refetchOnWindowFocus: false, refetchOnReconnect: false });
  const [secim, setSecim] = useState<ReadonlySet<number>>(new Set());
  const [onizleme, setOnizleme] = useState<StokGeriOnizlemeDTO | null>(null);
  const [gordum, setGordum] = useState(false);
  const [pin, setPin] = useState('');
  const [denendi, setDenendi] = useState(false);
  const [sonuc, setSonuc] = useState<StokGeriSonucuDTO | null>(null);

  const d = q.data;
  const hazir = d?.belgeler.filter((b) => b.durum === 'hazir') ?? [];
  const bekleyen = d?.belgeler.filter((b) => b.durum !== 'hazir') ?? [];
  const belgeler = hazir.flatMap((b) => (secim.has(b.belge) ? [b.belge] : []));
  const olur = belgeler.length > 0 || !!d?.onarim || !!d?.kararsiz;
  /** Yalnız karar verilemeyen sayım kaldıysa onaylanacak bir şey yoktur, liste okunur */
  const degistirir = belgeler.length > 0 || !!onizleme?.onarim || !!onizleme?.degisen;

  const sec = (b: StokEksikBelgeDTO, secili: boolean) => {
    const yeni = new Set(secim);
    if (secili) yeni.add(b.belge);
    else yeni.delete(b.belge);
    setSecim(yeni);
  };

  /** Adetler ya da belgeler değişti: önizleme bir daha geçmez, liste yenilenir */
  const degistiyse = (e: unknown) => {
    if (!(e instanceof ApiError) || e.code !== 'geri_degisti') return;
    setOnizleme(null);
    void q.refetch();
  };

  const onizle = useMutation({
    mutationFn: () => post<StokGeriOnizlemeDTO>('/stock/geri-getir/onizle', { belgeler }),
    onSuccess: (o) => {
      setOnizleme(o);
      setGordum(false);
      setPin('');
      setDenendi(false);
    },
    onError: (e) => {
      toast.err(errorMessage(e));
      degistiyse(e);
    },
  });
  const getir = useMutation({
    mutationFn: () => post<StokGeriSonucuDTO>('/stock/geri-getir', { pin, belgeler, parmak: onizleme!.parmak, gordum }),
    onSuccess: (r) => {
      void qc.invalidateQueries({ queryKey: ['sync'] });
      void qc.invalidateQueries({ queryKey: ['stok-defteri'] });
      setSonuc(r);
    },
    onError: (e) => {
      toast.err(errorMessage(e));
      setPin('');
      setDenendi(false);
      degistiyse(e);
    },
  });
  const pinHatasi = /^\d{4,6}$/.test(pin) ? null : t('stok.geri.pinYazin');
  const onayla = () => {
    setDenendi(true);
    if (!pinHatasi && gordum) getir.mutate();
  };
  const mesgul = getir.isPending;

  return (
    <Modal
      open
      size="lg"
      persistent={mesgul}
      onClose={() => !mesgul && onClose()}
      title={onizleme && !sonuc ? t('stok.geri.onizlemeBaslik') : t('stok.geri.dugme')}
      subtitle={d?.acik && !sonuc ? (onizleme ? t('stok.geri.secilen', { sayi: belgeler.length }) : t('stok.geri.aciklama')) : undefined}
      footer={
        <div className="flex flex-wrap justify-end gap-2 max-sm:[&>*]:flex-1">
          {sonuc || !d?.acik || (!d.belgeler.length && !d.onarim && !d.kararsiz) ? (
            <Button onClick={onClose}>{t('ui.kapat')}</Button>
          ) : onizleme ? (
            <>
              <Button disabled={mesgul} onClick={() => setOnizleme(null)}>
                {t('stok.geri.geriDon')}
              </Button>
              {degistirir && (
                <Button wrap variant="primary" loading={mesgul} disabled={!gordum} onClick={onayla}>
                  {belgeler.length ? t('stok.geri.onayla') : t('stok.geri.onar')}
                </Button>
              )}
            </>
          ) : (
            <>
              <Button onClick={onClose}>{t('ui.vazgec')}</Button>
              <Button variant="primary" loading={onizle.isPending} disabled={!olur} onClick={() => onizle.mutate()}>
                {t('stok.geri.onizle')}
              </Button>
            </>
          )}
        </div>
      }
    >
      <div className="px-5 py-4 sm:px-6">
        {sonuc ? (
          <Notice
            tone={sonuc.kararsiz ? 'warn' : 'success'}
            role="status"
            title={sonuc.belgeler.length ? t('stok.geri.bitti', { sayi: sonuc.belgeler.length }) : t(sonuc.kararsiz ? 'stok.geri.onarilmadi' : 'stok.geri.onarildi')}
          >
            <p className="[overflow-wrap:anywhere]">{t('stok.geri.sonuc', { urun: sonuc.degisen, onarim: sonuc.onarim, yedek: sonuc.backup })}</p>
            {sonuc.kararsiz > 0 && <p className="mt-1">{t('stok.geri.kalanSayim', { sayi: sonuc.kararsiz })}</p>}
            {sonuc.panelDisi.length > 0 && <p className="mt-1 [overflow-wrap:anywhere]">{t('stok.geri.panelDisi', { liste: adListesi(t, sonuc.panelDisi) })}</p>}
          </Notice>
        ) : q.isPending ? (
          <ListSkeleton rows={4} className="p-0" />
        ) : q.isError ? (
          <ErrorState compact title={t('stok.geri.alinamadi')} error={q.error} onRetry={() => void q.refetch()} retrying={q.isFetching} />
        ) : !d!.acik ? (
          <Notice tone="info">{t('stok.geri.kapali')}</Notice>
        ) : onizleme ? (
          <div className="space-y-4">
            <Notice tone="info">{t('stok.geri.bilinmez')}</Notice>
            <Onizleme o={onizleme} />
            {degistirir && (
              <label className="flex min-h-11 cursor-pointer items-center gap-3 text-sm text-[var(--admin-text)]">
                <input type="checkbox" checked={gordum} onChange={(e) => setGordum(e.target.checked)} className="size-5 shrink-0 accent-[var(--admin-primary)]" />
                {t('stok.geri.gordum')}
              </label>
            )}
            {degistirir && (
              <Field label={t('stok.geri.pin')} hint={t('stok.geri.yedek')} error={denendi && pinHatasi ? pinHatasi : null}>
                <PasswordInput
                  value={pin}
                  onChange={(e) => setPin(e.target.value.replace(/\D/g, '').slice(0, 6))}
                  onKeyDown={(e) => e.key === 'Enter' && !mesgul && onayla()}
                  inputMode="numeric"
                  autoComplete="off"
                  wide
                  showLabel={t('deneme.pin.goster')}
                  hideLabel={t('deneme.pin.gizle')}
                />
              </Field>
            )}
          </div>
        ) : (
          <div className="space-y-4">
            {!d!.belgeler.length && !d!.onarim && !d!.kararsiz && (
              <EmptyState bare icon={<FileCheck2 />} title={t('stok.geri.bos')}>
                {t('stok.geri.bosMetin')}
              </EmptyState>
            )}
            {d!.onarim > 0 && <Notice tone="info">{t('stok.geri.onarim', { sayi: d!.onarim })}</Notice>}
            {d!.kararsiz > 0 && <Notice tone="warn">{t('stok.geri.kararsiz', { sayi: d!.kararsiz })}</Notice>}
            {d!.onarilamayan > 0 && <Notice tone="warn">{t('stok.geri.onarilamayan', { sayi: d!.onarilamayan })}</Notice>}
            {d!.belgeler.length > 0 && <Notice tone="info">{t('stok.geri.bilinmez')}</Notice>}
            {hazir.length > 0 && (
              <section>
                <h3 className={BOLUM_BASLIGI}>{t('stok.geri.geriGelebilir')}</h3>
                <ul className={LISTE}>
                  {hazir.map((b) => (
                    <li key={b.belge} className="py-2.5">
                      <label className="flex min-h-11 cursor-pointer items-start gap-3">
                        <input type="checkbox" checked={secim.has(b.belge)} onChange={(e) => sec(b, e.target.checked)} className="mt-0.5 size-5 shrink-0 accent-[var(--admin-primary)]" />
                        <BelgeBasligi b={b} />
                      </label>
                      <div className="pl-8">
                        <Bilinenler b={b} />
                      </div>
                    </li>
                  ))}
                </ul>
              </section>
            )}
            {bekleyen.length > 0 && (
              <section>
                <h3 className={BOLUM_BASLIGI}>{t('stok.geri.bekleyen')}</h3>
                <p className="text-xs text-[var(--admin-text-soft)]">{t('stok.geri.bekleyenMetin')}</p>
                <ul className={LISTE}>
                  {bekleyen.map((b) => (
                    <li key={b.belge} className="py-2.5">
                      <BelgeBasligi b={b} />
                      <Bilinenler b={b} />
                    </li>
                  ))}
                </ul>
              </section>
            )}
          </div>
        )}
      </div>
    </Modal>
  );
}

function BelgeBasligi({ b }: { b: StokEksikBelgeDTO }) {
  const t = useT();
  const dil = useDilDegeri();
  return (
    <span className="min-w-0 flex-1">
      <span className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm font-medium text-[var(--admin-text)]">
        <BelgeAdi b={b} />
        {b.egitim && <Badge>{t('stok.belgeler.deneme')}</Badge>}
      </span>
      <span className={`${IKINCIL} tabular-nums`}>{[t('stok.geri.uygulandi', { an: tarihSaat(b.at, dil) }), b.yerler.map((y) => y ?? t('stok.yer.magaza')).join(' → ')].filter(Boolean).join(' · ')}</span>
    </span>
  );
}

function BelgeAdi({ b }: { b: Pick<StokEksikBelgeDTO, 'belge' | 'tur'> }) {
  const t = useT();
  return (
    <span>
      {b.tur ? t(`stok.tur.${b.tur}`) : t('stok.belgeler.belge')} <span className="font-normal text-[var(--admin-text-mute)] tabular-nums">#{b.belge}</span>
    </span>
  );
}

/** Belgenin ürünleri ve kasanın onun hakkında bildikleri; hangi belgenin geri geleceğini söylemez */
function Bilinenler({ b }: { b: StokEksikBelgeDTO }) {
  const t = useT();
  const dil = useDilDegeri();
  const yok = b.satirlar.flatMap((x) => (x.yok ? [x.name] : []));
  return (
    <>
      {b.durum !== 'hazir' && <span className={IKINCIL}>{t(`stok.geri.durum.${b.durum}`, { sayi: yok.length, urunler: adListesi(t, yok) })}</span>}
      {b.silindi && <span className={IKINCIL}>{t('stok.geri.silindi')}</span>}
      {b.satisEksik && <span className={IKINCIL}>{t('stok.geri.satisEksik')}</span>}
      <Acilir baslik={t('stok.geri.satir', { sayi: b.satirlar.length })}>
        {b.satirlar.map((x, i) => (
          <li key={i} className="flex justify-between gap-3">
            <span className="min-w-0 [overflow-wrap:anywhere]">{x.name}</span>
            <span>{x.adet}</span>
          </li>
        ))}
      </Acilir>
      <Acilir baslik={t('stok.geri.ayni', { sayi: b.ayni.length })}>
        {b.ayni.map((x) => (
          <li key={x.belge}>
            <BelgeAdi b={x} /> · {tarihSaat(x.at, dil)} · {t(x.eksik ? 'stok.geri.kasadaYok' : 'stok.geri.kasada')}
          </li>
        ))}
      </Acilir>
    </>
  );
}

/** Kısa liste açık gelir; boşsa çizilmez */
function Acilir({ baslik, children }: { baslik: string; children: ReactNode[] }) {
  if (!children.length) return null;
  return (
    <details open={children.length <= 5} className="group">
      <summary className="flex min-h-11 cursor-pointer list-none items-center gap-1 text-xs font-medium text-[var(--admin-text)] [&::-webkit-details-marker]:hidden">
        <ChevronRight aria-hidden="true" className="size-4 shrink-0 transition-transform duration-150 group-open:rotate-90 motion-reduce:transition-none" />
        {baslik}
      </summary>
      <ul className="space-y-1 pb-1 text-xs text-[var(--admin-text-soft)] tabular-nums">{children}</ul>
    </details>
  );
}

/** Adedi değişen ve bir sayımın sıfırladığı bütün ürünler, yeriyle; hiçbiri gizlenmez */
function Onizleme({ o }: { o: StokGeriOnizlemeDTO }) {
  const t = useT();
  return (
    <>
      <p className="text-sm font-medium text-[var(--admin-text)]">{o.degisen ? t('stok.geri.degisen', { sayi: o.degisen }) : t('stok.geri.degismez')}</p>
      {o.panelDisi.length > 0 && <Notice tone="info">{t('stok.geri.panelDisi', { liste: adListesi(t, o.panelDisi) })}</Notice>}
      {o.liste.length > 0 && (
        <table className="w-full text-sm text-[var(--admin-text)]">
          <thead className="text-xs text-[var(--admin-text-soft)]">
            <tr>
              <th className="py-2 text-left font-medium">{t('stok.geri.urun')}</th>
              <th className="w-20 py-2 text-right font-medium">{t('stok.geri.simdi')}</th>
              <th className="w-20 py-2 text-right font-medium">{t('stok.geri.sonra')}</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[var(--admin-divider)] border-t border-[var(--admin-divider)] align-top tabular-nums">
            {o.liste.map((x) => (
              <tr key={`${x.productId}:${x.depo?.id ?? ''}`}>
                <td className="py-2.5">
                  <span className="block font-medium [overflow-wrap:anywhere]">{x.name}</span>
                  <span className={IKINCIL}>{[x.barcode ?? x.sku, x.depo?.name ?? t('stok.yer.magaza')].filter(Boolean).join(' · ')}</span>
                  {x.sifirlandi && <span className={IKINCIL}>{t('stok.geri.sifirlandi')}</span>}
                  {x.belirsiz && <span className={IKINCIL}>{t('stok.geri.belirsiz')}</span>}
                </td>
                <td className="py-2.5 text-right">{x.once}</td>
                <td className="py-2.5 text-right font-semibold">{x.sonra}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </>
  );
}
