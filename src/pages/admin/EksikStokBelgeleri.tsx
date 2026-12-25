import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { FileCheck2 } from 'lucide-react';
import { useState } from 'react';
import type { StokEksikBelgeDTO, StokGeriListesiDTO, StokGeriOnizlemeDTO, StokGeriSatiriDTO, StokGeriSonucuDTO, StokGeriUyarisi } from '@shared/stok-belgesi';
import { fmtDateTime } from '@shared/time';
import { Badge, EmptyState } from '@/components/admin/ui';
import { Button } from '@/components/ui/Button';
import { Field } from '@/components/ui/Field';
import { ErrorState, ListSkeleton, Notice } from '@/components/ui/misc';
import { Modal } from '@/components/ui/Modal';
import { PasswordInput } from '@/components/ui/PasswordInput';
import { ApiError, errorMessage, get, post } from '@/lib/api';
import { useT } from '@/lib/dil';
import { toast } from '@/lib/toast';

const BOLUM_BASLIGI = 'text-sm font-semibold text-[var(--admin-text)]';
const LISTE = 'mt-1 divide-y divide-[var(--admin-divider)]';
const IKINCIL = 'block text-xs text-[var(--admin-text-soft)] [overflow-wrap:anywhere]';
/** Bir uyarıda numarası yazan en çok belge */
const UYARI_BELGESI = 12;

/**
 * "Eksik stok belgelerini geri getir" (server/services/stok-geri-getir.ts; yalnız patron): panelde olup kasada olmayan
 * belgeler, geri getirilince değişecek adetler, sonra patronun PIN'iyle geri getirme. Hiçbir belge seçili gelmez; kasanın
 * belge hakkında bildikleri satırında ve önizlemede yazar, uyarılı belge "Gördüm" denmeden geri gelmez. "Uyarısı
 * olmayanları seç" uyarılı belgeyi seçmez. Ürünü ya da deposu kasada olmayan belge seçilemez. Kasa ya da panel henüz
 * bilmiyorsa pencere bunu söyler, panele istek gitmez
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
  const secilen = hazir.filter((b) => secim.has(b.belge));
  const uyarisiz = hazir.filter((b) => !b.uyarilar.length);
  const belgeler = secilen.map((b) => b.belge);
  const ilk = Math.min(...secilen.map((b) => b.at));
  const sonrakiSayim = (b: StokEksikBelgeDTO) => b.tur === 'sayim' && b.at > ilk;
  const olur = belgeler.length > 0 || !!d?.onarim || !!d?.kararsiz;
  /** Yalnız karar verilemeyen sayım kaldıysa onaylanacak bir şey yoktur, liste okunur */
  const degistirir = belgeler.length > 0 || !!onizleme?.onarim || !!onizleme?.degisen;

  const sec = (b: StokEksikBelgeDTO, secili: boolean) => {
    const yeni = new Set(secim);
    if (secili) yeni.add(b.belge);
    else yeni.delete(b.belge);
    setSecim(yeni);
  };

  /** Liste ya da önizleme bir daha geçmez: güncel listeden yeniden seçilir */
  const degistiyse = (e: unknown) => {
    if (!(e instanceof ApiError) || e.code !== 'geri_degisti') return;
    setOnizleme(null);
    setSecim(new Set());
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
  const gorulmeli = !!onizleme?.listeGorulmeli && !gordum;
  const onayla = () => {
    setDenendi(true);
    if (!pinHatasi && !gorulmeli) getir.mutate();
  };
  const mesgul = getir.isPending;
  /** Kasanın göremediği tek açık belge: depo transferi */
  const transferNotu = d?.depoVar && (onizleme ? belgeler : hazir).length > 0 && <Notice tone="info">{t('stok.geri.acikTransfer')}</Notice>;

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
                <Button wrap variant="primary" loading={mesgul} disabled={gorulmeli} onClick={onayla}>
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
            {sonuc.satisEksik && <p className="mt-1">{t('stok.geri.satisEksik')}</p>}
            {sonuc.kontrol.length > 0 && <p className="mt-1 [overflow-wrap:anywhere]">{t('stok.geri.kontrol', { liste: sonuc.kontrol.join(', ') })}</p>}
            {sonuc.panelDisi.length > 0 && <p className="mt-1 [overflow-wrap:anywhere]">{t('stok.geri.panelDisi', { liste: sonuc.panelDisi.join(', ') })}</p>}
          </Notice>
        ) : q.isPending ? (
          <ListSkeleton rows={4} className="p-0" />
        ) : q.isError ? (
          <ErrorState compact title={t('stok.geri.alinamadi')} error={q.error} onRetry={() => void q.refetch()} retrying={q.isFetching} />
        ) : !d!.acik ? (
          <Notice tone="info">{t('stok.geri.kapali')}</Notice>
        ) : onizleme ? (
          <div className="space-y-4">
            {transferNotu}
            <Onizleme o={onizleme} />
            {onizleme.liste.some((x) => x.belirsiz) && (
              <Notice tone="warn" title={t('stok.geri.belirsizBaslik')}>
                {t('stok.geri.belirsizMetin')}
              </Notice>
            )}
            {onizleme.uyarilar.length > 0 && (
              <Notice tone="warn" title={t('stok.geri.uyariliBaslik')}>
                <ul className="max-h-64 space-y-2 overflow-y-auto" tabIndex={0} aria-label={t('stok.geri.uyariliBaslik')}>
                  {onizleme.uyarilar.map((b) => (
                    <li key={b.belge}>
                      <BelgeAdi b={b} />
                      <Uyarilar uyarilar={b.uyarilar} />
                    </li>
                  ))}
                </ul>
              </Notice>
            )}
            {onizleme.listeGorulmeli && degistirir && (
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
            {transferNotu}
            {hazir.length > 0 && (
              <section>
                <h3 className={BOLUM_BASLIGI}>{t('stok.geri.geriGelebilir')}</h3>
                <p className="text-xs text-[var(--admin-text-soft)]">{t('stok.geri.secin')}</p>
                {uyarisiz.length > 1 && (
                  <Button wrap className="mt-2" onClick={() => setSecim(new Set([...secim, ...uyarisiz.map((b) => b.belge)]))}>
                    {t('stok.geri.uyarisizlariSec', { sayi: uyarisiz.length })}
                  </Button>
                )}
                <ul className={LISTE}>
                  {hazir.map((b) => (
                    <li key={b.belge}>
                      <label className="flex min-h-14 cursor-pointer items-start gap-3 py-2.5">
                        <input type="checkbox" checked={secim.has(b.belge)} onChange={(e) => sec(b, e.target.checked)} className="mt-0.5 size-5 shrink-0 accent-[var(--admin-primary)]" />
                        <BelgeMetni b={b} />
                      </label>
                    </li>
                  ))}
                </ul>
              </section>
            )}
            {hazir.some((b) => !secim.has(b.belge) && sonrakiSayim(b)) && <Notice tone="warn">{t('stok.geri.sayimEksik')}</Notice>}
            {bekleyen.length > 0 && (
              <section>
                <h3 className={BOLUM_BASLIGI}>{t('stok.geri.bekleyen')}</h3>
                <p className="text-xs text-[var(--admin-text-soft)]">{t('stok.geri.bekleyenMetin')}</p>
                <ul className={LISTE}>
                  {bekleyen.map((b) => (
                    <li key={b.belge} className="py-2.5">
                      <BelgeMetni b={b} />
                    </li>
                  ))}
                </ul>
              </section>
            )}
            {bekleyen.some(sonrakiSayim) && <Notice tone="warn">{t('stok.geri.sayimBekler')}</Notice>}
          </div>
        )}
      </div>
    </Modal>
  );
}

function BelgeMetni({ b }: { b: StokEksikBelgeDTO }) {
  const t = useT();
  return (
    <span className="min-w-0 flex-1">
      <span className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm font-medium text-[var(--admin-text)]">
        <BelgeAdi b={b} />
        {b.egitim && <Badge>{t('stok.belgeler.deneme')}</Badge>}
      </span>
      <span className="block text-xs text-[var(--admin-text-mute)] tabular-nums">
        {[t('stok.geri.kasada', { an: fmtDateTime(b.at) }), b.satir > 0 && t('stok.geri.satir', { sayi: b.satir })].filter(Boolean).join(' · ')}
      </span>
      {b.durum !== 'hazir' && (
        <span className={IKINCIL}>
          {t(`stok.geri.durum.${b.durum}`, { sayi: b.eksikUrun, urunler: b.eksikUrunler.join(', ') + (b.eksikUrun > b.eksikUrunler.length ? '…' : '') })}
        </span>
      )}
      {b.durum === 'hazir' && <Uyarilar uyarilar={b.uyarilar} />}
    </span>
  );
}

function BelgeAdi({ b }: { b: Pick<StokEksikBelgeDTO, 'belge' | 'tur'> }) {
  const t = useT();
  return (
    <span className="text-sm font-medium text-[var(--admin-text)]">
      {b.tur ? t(`stok.tur.${b.tur}`) : t('stok.belgeler.belge')} <span className="font-normal text-[var(--admin-text-mute)] tabular-nums">#{b.belge}</span>
    </span>
  );
}

function Uyarilar({ uyarilar }: { uyarilar: readonly StokGeriUyarisi[] }) {
  const t = useT();
  return (
    <>
      {uyarilar.map((u) => {
        const belgeler = u.belgeler.slice(0, UYARI_BELGESI).map((id) => `#${id}`).join(', ') + (u.belgeler.length > UYARI_BELGESI ? '…' : '');
        return (
          <span key={`${u.tur}:${u.oneri ?? ''}`} className={`${IKINCIL} mt-0.5`}>
            {t(`stok.geri.uyarisi.${u.tur}`, { belgeler })}
            {u.oneri && `. ${t(`stok.geri.oneri.${u.oneri}`, { belgeler })}`}
          </span>
        );
      })}
    </>
  );
}

function Onizleme({ o }: { o: StokGeriOnizlemeDTO }) {
  const t = useT();
  const yer = (x: StokGeriSatiriDTO) => x.depo?.name ?? t('stok.yer.magaza');
  return (
    <>
      <p className="text-sm font-medium text-[var(--admin-text)]">{o.degisen ? t('stok.geri.degisen', { sayi: o.degisen }) : t('stok.geri.degismez')}</p>
      <Sifirlananlar baslik={t('stok.geri.sifirBaslik')} metin={t('stok.geri.sifirMetin')} liste={o.sifirlanan.filter((x) => x.geri)} />
      <Sifirlananlar baslik={t('stok.geri.sayimSifirBaslik')} metin={t('stok.geri.sayimSifirMetin')} liste={o.sifirlanan.filter((x) => !x.geri)} />
      {o.panelDisi.length > 0 && <Notice tone="info">{t('stok.geri.panelDisi', { liste: o.panelDisi.join(', ') })}</Notice>}
      {o.liste.length > 0 && (
        <ul className={`${LISTE} max-h-96 overflow-y-auto`} tabIndex={0} aria-label={t('stok.geri.onizlemeBaslik')}>
          {o.liste.map((x) => (
            <li key={`${x.productId}:${x.depo?.id ?? ''}`} className="flex flex-wrap items-start gap-x-3 gap-y-1 py-2.5">
              <span className="min-w-0 flex-1">
                <span className="block text-sm font-medium text-[var(--admin-text)] [overflow-wrap:anywhere]">{x.name}</span>
                <span className={IKINCIL}>{[x.barcode ?? x.sku, yer(x), t(`stok.geri.neden.${x.neden}`)].filter(Boolean).join(' · ')}</span>
                {(x.belirsiz || x.rafaBak) && <Badge tone="warning">{t(x.belirsiz ? 'stok.geri.belirsiz' : 'stok.geri.rafaBak')}</Badge>}
              </span>
              <span className="text-sm font-semibold tabular-nums text-[var(--admin-text)]">{x.once} → {x.sonra}</span>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}

function Sifirlananlar({ baslik, metin, liste }: { baslik: string; metin: string; liste: StokGeriOnizlemeDTO['sifirlanan'] }) {
  const t = useT();
  if (!liste.length) return null;
  return (
    <Notice tone="warn" title={baslik}>
      <p>{metin}</p>
      <ul className="mt-1 max-h-48 list-disc overflow-y-auto pl-5 tabular-nums [overflow-wrap:anywhere]">
        {liste.map((x, i) => (
          <li key={i}>{t('stok.geri.sifirSatiri', { urun: x.depo ? `${x.name} (${x.depo})` : x.name, adet: x.adet, belge: x.belge })}</li>
        ))}
      </ul>
    </Notice>
  );
}
