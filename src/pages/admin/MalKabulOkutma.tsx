import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ScanBarcode } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { STOK_OLAY_ADET_EN_COK, STOK_OLAY_KOD_EN_COK, type StokMalKabulDTO, type StokOkutmaDTO } from '@shared/stok-belgesi';
import { fmtDateTime } from '@shared/time';
import { Badge, EmptyState, QuickLook } from '@/components/admin/ui';
import { Button } from '@/components/ui/Button';
import { Field, Input } from '@/components/ui/Field';
import { ErrorState, ListSkeleton, Notice } from '@/components/ui/misc';
import { errorMessage, get, post } from '@/lib/api';
import { useT } from '@/lib/dil';
import { toast } from '@/lib/toast';

/** Panelin bildirimiyle ve giden kutusunun her gönderimiyle (`sync` konusu) yenilenir */
const anahtar = (belge: number | null) => ['sync', 'stok-mal-kabul', belge] as const;

/** İşaretli adet: artı işaretli, eksi gerçek eksi imiyle */
const adetYaz = (n: number) => (n > 0 ? `+${n}` : `−${-n}`);

/** Odak bir yazı alanında mı (okuyucunun karakteri o alana yazılır) */
function yaziAlaninda(el: EventTarget | null): boolean {
  if (!(el instanceof HTMLElement)) return false;
  return el.isContentEditable || el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement || el instanceof HTMLSelectElement;
}

/**
 * Yönetim › Stok › açık mal kabule kasadan okutma (KP-55a; server/sync/stok-belgesi.ts `malKabulOkut`). Klavye gibi çalışan
 * okuyucu kod alanına yazar ve Enter basar; okutma panelin AYNI belgesine olay olarak gider (telefondan okutulanlarla
 * toplanır). İnternet yokken kasada bekler, gelince bir kez gider. Odak başka yerdeyken okutulan ilk karakter kod alanına
 * yönlenir. Liste bu kasanın okuttuklarıdır (telefonunkiler panelde); yanlış okutma "Geri al" ile eksi olayla düzelir
 */
export function MalKabulOkutma({ belge, onClose }: { belge: number | null; onClose: () => void }) {
  const t = useT();
  const qc = useQueryClient();
  const [kod, setKod] = useState('');
  const [adet, setAdet] = useState('1');
  const alan = useRef<HTMLInputElement>(null);
  const acik = belge != null;

  useEffect(() => {
    if (!acik) return;
    setKod('');
    setAdet('1');
  }, [acik, belge]);

  // Okuyucu: odak yazı alanında değilken basılan karakter kod alanına gider
  useEffect(() => {
    if (!acik) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.ctrlKey || e.metaKey || e.altKey || e.key.length !== 1 || yaziAlaninda(e.target)) return;
      alan.current?.focus();
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [acik]);

  const q = useQuery({ queryKey: anahtar(belge), queryFn: () => get<StokMalKabulDTO>(`/stock/mal-kabul/${belge}`), enabled: acik });
  const yenile = () => void qc.invalidateQueries({ queryKey: anahtar(belge) });
  const okut = useMutation({
    mutationFn: (g: { kod: string; adet: number }) => post<StokOkutmaDTO>(`/stock/mal-kabul/${belge}/okut`, g),
    onSuccess: yenile,
    onError: (e) => toast.err(errorMessage(e)),
  });
  const geriAl = useMutation({
    mutationFn: (olay: string) => post<StokOkutmaDTO>(`/stock/mal-kabul/${belge}/geri-al`, { olay }),
    onSuccess: yenile,
    onError: (e) => toast.err(errorMessage(e)),
  });

  const gonder = () => {
    const k = kod.trim();
    if (!k) return;
    const n = Math.min(STOK_OLAY_ADET_EN_COK, Math.max(1, Number.parseInt(adet, 10) || 1));
    okut.mutate({ kod: k, adet: n });
    setKod('');
    setAdet('1');
    alan.current?.focus();
  };

  const d = q.data;
  // Belge panelde kapandı ya da kasa deneme modunda (okutma panelin gerçek belgesine yazılırdı): okutma ve geri alma kapalı
  const kapali = !!d && (!d.acik || d.egitim);
  const ozet = d ? [t('stok.malKabul.toplam', { sayi: d.toplam }), d.bekleyen > 0 && t('stok.malKabul.bekleyen', { sayi: d.bekleyen }), d.yazilmadi > 0 && t('stok.malKabul.yazilmadiSayi', { sayi: d.yazilmadi })].filter(Boolean).join(' · ') : undefined;

  return (
    <QuickLook open={acik} onClose={onClose} label={t('stok.malKabul.etiket')} title={t('stok.malKabul.baslik', { belge: belge ?? 0 })} subtitle={ozet}>
      <div className="space-y-4">
        <p className="text-sm text-[var(--admin-text-soft)]">{t('stok.malKabul.aciklama')}</p>
        {d?.egitim ? <Notice tone="warn">{t('stok.malKabul.egitim')}</Notice> : kapali && <Notice tone="warn">{t('stok.malKabul.kapandi')}</Notice>}
        {!!d?.eksik && <Notice tone="warn">{t('stok.malKabul.eksik', { sayi: d.eksik })}</Notice>}
        <form
          className="flex flex-wrap items-end gap-3"
          onSubmit={(e) => {
            e.preventDefault();
            gonder();
          }}
        >
          <Field label={t('stok.malKabul.kod')} className="min-w-0 flex-1 basis-48">
            <Input
              ref={alan}
              value={kod}
              onChange={(e) => setKod(e.target.value)}
              maxLength={STOK_OLAY_KOD_EN_COK}
              disabled={kapali}
              enterKeyHint="send"
              // Fareli kasada okuyucu hemen yazabilsin; dokunmatikte klavye kendiliğinden açılmasın
              autoFocus={typeof window !== 'undefined' && window.matchMedia?.('(pointer: fine)').matches}
            />
          </Field>
          <Field label={t('stok.malKabul.adet')} className="w-24">
            <Input value={adet} onChange={(e) => setAdet(e.target.value.replace(/[^0-9]/g, '').slice(0, 4))} inputMode="numeric" pattern="[0-9]*" disabled={kapali} />
          </Field>
          <Button type="submit" variant="primary" icon={<ScanBarcode aria-hidden="true" />} disabled={kapali || !kod.trim()}>
            {t('stok.malKabul.ekle')}
          </Button>
        </form>
        {q.isPending ? (
          <ListSkeleton rows={4} className="p-0" />
        ) : q.isError ? (
          <ErrorState compact title={t('stok.malKabul.alinamadi')} error={q.error} onRetry={() => void q.refetch()} retrying={q.isFetching} />
        ) : d!.okutmalar.length === 0 ? (
          <EmptyState bare icon={<ScanBarcode />} title={t('stok.malKabul.bos')}>
            {t('stok.malKabul.bosMetin')}
          </EmptyState>
        ) : (
          <section>
            <h3 className="text-sm font-semibold text-[var(--admin-text)]">{t('stok.malKabul.okutmalar')}</h3>
            <ul className="mt-1 divide-y divide-[var(--admin-divider)]">
              {d!.okutmalar.map((o) => (
                <OkutmaSatiri key={o.id} o={o} kapali={kapali} geriAliniyor={geriAl.isPending && geriAl.variables === o.id} onGeriAl={() => geriAl.mutate(o.id)} />
              ))}
            </ul>
          </section>
        )}
      </div>
    </QuickLook>
  );
}

function OkutmaSatiri({ o, kapali, geriAliniyor, onGeriAl }: { o: StokOkutmaDTO; kapali: boolean; geriAliniyor: boolean; onGeriAl: () => void }) {
  const t = useT();
  const ad = o.geriAlinan ? t('stok.malKabul.geriAlma', { ad: o.ad ?? o.barkod ?? '' }) : (o.ad ?? t('stok.malKabul.bilinmeyen'));
  const alt = [o.barkod, fmtDateTime(o.at)].filter(Boolean).join(' · ');
  const geriAlinabilir = !kapali && !o.geriAlinan && !o.geriAlindi && o.durum !== 'yazilmadi';
  return (
    <li className="flex flex-wrap items-start gap-x-3 gap-y-1 py-2.5">
      <span className="min-w-0 flex-1">
        <span className="block text-sm font-medium text-[var(--admin-text)] [overflow-wrap:anywhere]">{ad}</span>
        <span className="block text-xs text-[var(--admin-text-mute)] tabular-nums [overflow-wrap:anywhere]">{alt}</span>
        <span className="mt-1 flex flex-wrap gap-1.5">
          <Badge tone={o.durum === 'gitti' ? 'success' : o.durum === 'yazilmadi' ? 'danger' : o.durum === 'denetle' ? 'warning' : 'info'}>{t(`stok.malKabul.durum.${o.durum}`)}</Badge>
          {o.geriAlindi && <Badge>{t('stok.malKabul.geriAlindi')}</Badge>}
        </span>
      </span>
      <span className="shrink-0 text-base font-semibold tabular-nums text-[var(--admin-text)]">{adetYaz(o.adet)}</span>
      {geriAlinabilir && (
        <Button size="sm" variant="ghost" loading={geriAliniyor} onClick={onGeriAl} className="shrink-0">
          {t('stok.malKabul.geriAl')}
        </Button>
      )}
    </li>
  );
}
