import { Percent, Shapes, XCircle } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { paraSimgesi, parseTL, tl } from '@shared/money';
import type { OrderDTO, OrderItemDTO } from '@shared/types';
import { cesitliAd } from '@shared/urun-alanlari';
import { NedenGirdisi } from '@/components/NedenGirdisi';
import { Button } from '@/components/ui/Button';
import { Chip, Input, Label, Segmented, Stepper } from '@/components/ui/Field';
import { Modal } from '@/components/ui/Modal';
import { post } from '@/lib/api';
import { useCan } from '@/lib/auth';
import { useBoot } from '@/lib/boot';
import { cn } from '@/lib/cn';
import { useT } from '@/lib/dil';
import { hazirAd, secenekMetni } from '@/lib/kafe-dil';
import { newRequestId } from '@/lib/requestId';

type Act = <T>(fn: (approverPin?: string) => Promise<T>, ok?: string) => Promise<T | null>;
/** Kimlikli isteği yanıt gelene dek yineleyen sarmalayıcı (PerakendeSatis `kimlikli`; KS05) */
type Kimlikli = <T>(fn: () => Promise<T>) => Promise<T>;
export type SatirKipi = 'ana' | 'indirim' | 'sil';

/**
 * Mağaza satışının satır penceresi (KP-15a): satıra indirim ve satırı silme. Var olan uçlar, yetkiler ve denetim kaydı
 * (kalem indirimi `siparis.indirim` ve `maxDiscountPct`; silme kalemin iptali, yetkisizse yetkili PIN'i). İndirim düğmesi
 * yalnız yetkisi olana görünür; sunucu yine denetler. Silme istek kimliği taşır (KS05): yanıtı kaybolan silme aynı kimlikle
 * yinelenir, sunucu ikinci kez yazmaz. `onGrup` verilirse (ürünün grup kodu var; KS16) "Öbür renk ve ebatlar" düğmesi de
 * görünür: pencereyi kapatıp aynı grubun ürünlerini açar (GrupPenceresi). `yer`: ürünün son bilinen yeri, düğmelerin üstünde. Kafe kasasının kalem penceresi (CartPanel) değişmez
 */
export function SatirPenceresi({
  order,
  item,
  kip: ilkKip,
  silAdet,
  onClose,
  act,
  kimlikli,
  onGrup,
  yer,
}: {
  order: OrderDTO;
  item: OrderItemDTO | null;
  kip: SatirKipi;
  silAdet?: number;
  onClose: () => void;
  act: Act;
  kimlikli: Kimlikli;
  onGrup?: () => void;
  yer?: string;
}) {
  const t = useT();
  const boot = useBoot();
  const can = useCan();
  const [kip, setKip] = useState<SatirKipi>(ilkKip);
  const [adet, setAdet] = useState(1);
  const [neden, setNeden] = useState('');
  const [tur, setTur] = useState<'percent' | 'amount'>('percent');
  const [deger, setDeger] = useState('');
  const [hata, setHata] = useState<string | null>(null);
  const [mesgul, setMesgul] = useState(false);
  const mesgulRef = useRef(false);
  const acik = !!item;
  useEffect(() => {
    if (!item) return;
    setKip(ilkKip);
    setAdet(Math.max(1, Math.min(silAdet ?? 1, item.qty - item.paidQty)));
    setNeden('');
    setTur('percent');
    setDeger('');
    setHata(null);
    // Yalnız pencere açılınca (satır yenilense de yazılan silinmez)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [acik, item?.id]);
  if (!item) return null;

  const odenmemis = item.qty - item.paidQty;
  const nedenler = kip === 'sil' ? boot.settings.voidReasons : boot.settings.discountReasons;
  const sayi = tur === 'percent' ? Number(deger.replace(',', '.') || 0) : (parseTL(deger || '0') ?? 0);
  const kaldirma = kip === 'indirim' && (deger === '' || deger === '0') && item.discount > 0;
  const fazla = kip === 'indirim' && (tur === 'percent' ? sayi > 100 : sayi > item.qty * item.unitPrice);
  const hazir = kip === 'sil' ? !!neden.trim() : kip === 'indirim' ? kaldirma || (sayi > 0 && !fazla && Number.isFinite(sayi)) : false;
  const indirimYetkisi = can('siparis.indirim');

  const gonder = async () => {
    if (mesgulRef.current || !hazir) return;
    if (!kaldirma && !neden.trim()) return setHata(t('perakende.nedenGerekli'));
    mesgulRef.current = true;
    setMesgul(true);
    const yol = `/orders/${order.id}/items/${item.id}`;
    const istek = newRequestId();
    try {
      const sonuc =
        kip === 'sil'
          ? await act((pin) => kimlikli(() => post(`${yol}/void`, { qty: adet, reason: neden.trim(), istek, approverPin: pin })), t('perakende.silindi'))
          : await act((pin) => post(`${yol}/discount`, { type: tur, value: kaldirma ? 0 : sayi, reason: neden.trim(), approverPin: pin }), kaldirma ? t('perakende.indirimKaldirildi') : t('perakende.indirimUygulandi'));
      if (sonuc) onClose();
    } finally {
      mesgulRef.current = false;
      setMesgul(false);
    }
  };

  const altBilgi = [secenekMetni(item.optionsText), tl(item.qty * item.unitPrice)].filter(Boolean).join(' · ');
  return (
    <Modal
      open
      onClose={() => !mesgulRef.current && onClose()}
      persistent={mesgul}
      size="sm"
      title={`${item.qty}× ${cesitliAd(item.name, item.nitelikOzeti)}`}
      subtitle={altBilgi}
      footer={
        kip === 'ana' ? undefined : (
          <div className="grid grid-cols-2 gap-2">
            <Button disabled={mesgul} onClick={() => (ilkKip === 'ana' ? setKip('ana') : onClose())}>
              {ilkKip === 'ana' ? t('perakende.geriDon') : t('perakende.vazgec')}
            </Button>
            <Button variant={kip === 'sil' ? 'danger' : 'primary'} disabled={!hazir} loading={mesgul} onClick={() => void gonder()}>
              {kip === 'sil' ? t('perakende.silOnay', { adet }) : kaldirma ? t('perakende.kaldir') : t('perakende.uygula')}
            </Button>
          </div>
        )
      }
    >
      {kip === 'ana' ? (
        <div className="grid gap-2 p-4">
          {yer && <p className="px-1 text-sm text-muted [overflow-wrap:anywhere]">{t('perakende.sonYeri', { yer })}</p>}
          {indirimYetkisi && (
            <SatirDugmesi
              icon={<Percent />}
              title={item.discount > 0 ? t('perakende.indirimiDegistir', { tutar: tl(item.discount) }) : t('perakende.satiraIndirim')}
              disabled={item.complimentary || item.paidQty > 0}
              onClick={() => setKip('indirim')}
            />
          )}
          {onGrup && <SatirDugmesi icon={<Shapes />} title={t('perakende.grupAc')} hint={t('perakende.grupAcIpucu')} onClick={onGrup} />}
          <SatirDugmesi danger icon={<XCircle />} title={t('perakende.satirSil')} hint={t('perakende.satirSilIpucu')} disabled={odenmemis < 1} onClick={() => setKip('sil')} />
          {item.paidQty > 0 && <p className="px-1 text-xs text-muted">{t('perakende.odenmisAdet', { adet: item.paidQty })}</p>}
        </div>
      ) : (
        <div className="space-y-4 p-4">
          {kip === 'sil' && odenmemis > 1 && (
            <div className="flex items-center justify-between gap-3">
              <Label className="mb-0">{t('perakende.silAdet')}</Label>
              <Stepper value={adet} onChange={setAdet} min={1} max={odenmemis} label={t('perakende.silAdet')} />
            </div>
          )}
          {kip === 'indirim' && (
            <div className="space-y-2">
              <Segmented
                label={t('perakende.indirimTuru')}
                className="flex w-full [&>button]:flex-1"
                value={tur}
                onChange={setTur}
                options={[
                  { value: 'percent', label: t('perakende.yuzde') },
                  { value: 'amount', label: t('perakende.tutar', { simge: paraSimgesi() }) },
                ]}
              />
              <Input
                value={deger}
                inputMode="decimal"
                autoFocus
                aria-label={t('perakende.indirimDegeri')}
                aria-invalid={fazla || undefined}
                className={cn('tabular text-right text-2xl font-semibold', fazla && 'border-[var(--admin-danger)]')}
                onChange={(e) => setDeger(e.target.value.replace(/[^\d.,]/g, '').slice(0, 10))}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !e.repeat) void gonder();
                }}
              />
              {fazla && <p className="text-xs text-[var(--admin-danger-ink)]">{tur === 'percent' ? t('perakende.yuzdeFazla') : t('perakende.tutarFazla')}</p>}
            </div>
          )}
          <div>
            <Label>{t('perakende.neden')}</Label>
            <div className="flex flex-wrap gap-1.5">
              {nedenler.map((r) => (
                <Chip
                  key={r}
                  tone="ink"
                  on={neden === r}
                  onClick={() => {
                    setNeden(r);
                    setHata(null);
                  }}
                >
                  {hazirAd('neden', r)}
                </Chip>
              ))}
            </div>
            <NedenGirdisi
              value={neden}
              onChange={(metin) => {
                setNeden(metin);
                setHata(null);
              }}
              placeholder={t('perakende.nedenYaz')}
              aria-label={t('perakende.neden')}
              className="mt-2"
            />
            {hata && (
              <p role="alert" className="mt-1.5 text-xs text-[var(--admin-danger-ink)]">
                {hata}
              </p>
            )}
          </div>
        </div>
      )}
    </Modal>
  );
}

function SatirDugmesi({ icon, title, hint, onClick, disabled, danger }: { icon: React.ReactNode; title: string; hint?: string; onClick: () => void; disabled?: boolean; danger?: boolean }) {
  return (
    <button
      type="button"
      disabled={disabled}
      onClick={onClick}
      className={cn(
        'flex min-h-12 items-center gap-3 rounded-xl px-3 py-2 text-left transition-colors duration-150 hover:bg-hover active:bg-press disabled:pointer-events-none disabled:opacity-50',
        danger && 'text-[var(--admin-danger-ink)]',
      )}
    >
      <span aria-hidden="true" className={cn('grid size-9 shrink-0 place-items-center rounded-lg [&>svg]:size-[18px]', danger ? 'bg-[var(--admin-danger-soft)]' : 'bg-surface-3 text-ink-2')}>
        {icon}
      </span>
      <span>
        <span className="block text-sm font-medium">{title}</span>
        {hint && <span className="block text-xs text-muted">{hint}</span>}
      </span>
    </button>
  );
}
