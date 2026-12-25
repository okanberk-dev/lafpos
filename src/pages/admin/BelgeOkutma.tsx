import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ScanBarcode } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { STOK_OLAY_ADET_EN_COK, STOK_OLAY_KOD_EN_COK, type StokAcikBelgeDTO, type StokOkutmaDTO } from '@shared/stok-belgesi';
import { fmtDateTime } from '@shared/time';
import { Badge, EmptyState, QuickLook } from '@/components/admin/ui';
import { Button } from '@/components/ui/Button';
import { Field, Input } from '@/components/ui/Field';
import { ErrorState, ListSkeleton, Notice } from '@/components/ui/misc';
import { errorMessage } from '@/lib/api';
import { ADET_AYARI, adetYazimi, geriAlIstegi, okutmaBildirimi, okutmalariYenile, okutmaNedeni, okutmaSorgusu } from '@/lib/belgeOkutma';
import { type Ceviri, useT } from '@/lib/dil';
import { pencereArkasinda } from '@/lib/okuyucu/pencere';
import { useOkuyucu } from '@/lib/okuyucu/useOkuyucu';
import { type BekleyenOkutma, okutmaKuyrugu, useBekleyenOkutmalar } from '@/lib/okutma-kuyrugu';
import { toast } from '@/lib/toast';

const hataSoyle = (e: unknown) => toast.err(errorMessage(e));

/** Belgenin ekrandaki adı: türü, numarası ve (iç depodaysa) yeri: "Sayım #8 · Arka depo" */
export const belgeAdi = (t: Ceviri, b: StokAcikBelgeDTO) => [`${t(`stok.tur.${b.tur}`)} #${b.belge}`, b.yer].filter(Boolean).join(' · ');

/** İşaretli adet: artı işaretli, eksi gerçek eksi imiyle */
const adetYaz = (n: number) => (n > 0 ? `+${n}` : `−${-n}`);

/** Odak bir yazı alanında mı (okuyucunun karakteri o alana yazılır) */
function yaziAlaninda(el: EventTarget | null): boolean {
  if (!(el instanceof HTMLElement)) return false;
  return el.isContentEditable || el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement || el instanceof HTMLSelectElement;
}

/**
 * Yönetim › Stok › açık sayım, mal kabul ya da stok çıkışına kasadan okutma (KP-55; server/sync/stok-belgesi.ts
 * `belgeyeOkut`). Barkod okuyucu pencerenin her yerinde dinlenir, kod hane hane kutuya düşmez; okutma panelin AYNI belgesine olay olarak
 * gider (telefondan okutulanlarla toplanır). İnternet yokken kasada bekler, gelince bir kez gider. Odak başka yerdeyken
 * elle yazılan karakter kod alanına yönlenir; adet kutusundayken okutulan kod yazılı adetle okutulur. Liste bu kasanın okuttuklarıdır (telefonunkiler panelde); yanlış okutma "Geri
 * al" ile eksi olayla düzelir. Kasadan yanıtı gelmeyen okutma üstte "sayıldığı doğrulanmadı" diye kalır ve aynı kimlikle
 * yeniden gönderilir (src/lib/okutma-kuyrugu.ts): iki kez sayılmaz, sayılınca söylenir; reddedilen okutma nedeniyle durur. Kör sayım: beklenen adet ve stok yazılmaz. Belge açıldığı andaki başlığıyla gelir (yeri
 * panelde seçildi, burada değişmez): panelde kapanıp listeden çıksa da pencere adını korur
 */
export function BelgeOkutma({ acikBelge, onClose }: { acikBelge: StokAcikBelgeDTO | null; onClose: () => void }) {
  const t = useT();
  const qc = useQueryClient();
  const [kod, setKod] = useState('');
  const [adet, setAdet] = useState('1');
  const [adetOdakta, setAdetOdakta] = useState(false);
  /** Adet kutusuna adetten uzun rakam yazıldı: içindeki, barkodun rakamları olabilir */
  const adetTasti = useRef(false);
  const alan = useRef<HTMLInputElement>(null);
  const belge = acikBelge?.belge ?? null;
  const acik = belge != null;

  const adetiYaz = (metin: string) => {
    const y = adetYazimi(metin);
    adetTasti.current = y.tasti;
    setAdet(y.adet);
  };

  useEffect(() => {
    // Pencere adet kutusundayken kapanırsa odağın gittiği bildirilmez
    setAdetOdakta(false);
    if (!acik) return;
    setKod('');
    adetiYaz('1');
  }, [acik, belge]);

  // Odak yazı alanında değilken basılan ve okuyucu katmanının tutmadığı tuş (boşluk) kod alanına gider
  useEffect(() => {
    if (!acik) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.ctrlKey || e.metaKey || e.altKey || e.key.length !== 1 || yaziAlaninda(e.target)) return;
      alan.current?.focus();
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [acik]);

  const q = useQuery(okutmaSorgusu(belge));
  const bekleyenler = useBekleyenOkutmalar().filter((o) => o.belge.belge === belge && o.durum !== 'gidiyor');
  // Pencere kapalıyken de (stok ekranı açık): geciken okutma hangi belgede sayıldıysa söylenir
  useEffect(
    () =>
      okutmaKuyrugu.sonucDinle((s) => {
        okutmalariYenile(qc, s.okutma.belge.belge);
        const b = okutmaBildirimi(t, s);
        if (b) toast[b.tur](b.metin);
      }),
    [qc, t],
  );
  const geriAl = useMutation(geriAlIstegi(qc, hataSoyle));

  const d = q.data;
  // Belge panelde kapandı ya da kasa deneme modunda (okutma panelin gerçek belgesine yazılırdı): okutma ve geri alma kapalı
  const kapali = !!d && (!d.acik || d.egitim);

  const gonder = (okunan: string) => {
    const k = okunan.trim();
    if (!k || !acikBelge || kapali) return;
    const n = Math.min(STOK_OLAY_ADET_EN_COK, Math.max(1, Number.parseInt(adet, 10) || 1));
    okutmaKuyrugu.okut(acikBelge, k, n);
    setKod('');
    adetiYaz('1');
    alan.current?.focus();
  };
  // Pencere açılırken okutulan da bütün gelir. Önce adet yazılıp sonra okutulur: odak adet kutusundayken barkodun rakamları
  // adede eklenmesin (12 yerine 1260), orada ölçü uzunluktur
  useOkuyucu(acik && !kapali, (o) => pencereArkasinda(alan.current, t('perakende.pencereAcik')) || gonder(o.kod), adetOdakta ? ADET_AYARI : undefined, false, alan);

  const ozet = d ? [acikBelge?.kapsam && t(`stok.kapsam.${acikBelge.kapsam}`), t('stok.okutma.toplam', { sayi: d.toplam }), d.bekleyen > 0 && t('stok.okutma.bekleyen', { sayi: d.bekleyen }), d.yazilmadi > 0 && t('stok.okutma.yazilmadiSayi', { sayi: d.yazilmadi })].filter(Boolean).join(' · ') : undefined;

  if (!acikBelge) return null;
  return (
    <QuickLook open onClose={onClose} label={t(`stok.okutma.etiket.${acikBelge.tur}`)} title={belgeAdi(t, acikBelge)} subtitle={ozet}>
      <div className="space-y-4">
        <p className="text-sm text-[var(--admin-text-soft)]">{t(`stok.okutma.aciklama.${acikBelge.tur}`)}</p>
        {d?.egitim ? <Notice tone="warn">{t('stok.okutma.egitim')}</Notice> : kapali && <Notice tone="warn">{t('stok.okutma.kapandi')}</Notice>}
        {!!d?.eksik && <Notice tone="warn">{t('stok.okutma.eksik', { sayi: d.eksik })}</Notice>}
        <form
          className="flex flex-wrap items-end gap-3"
          onSubmit={(e) => {
            e.preventDefault();
            gonder(kod);
          }}
        >
          <Field label={t('stok.okutma.kod')} className="min-w-0 flex-1 basis-48">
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
          <Field label={t('stok.okutma.adet')} className="w-24">
            <Input
              value={adet}
              onChange={(e) => adetiYaz(e.target.value)}
              onFocus={() => setAdetOdakta(true)}
              onBlur={() => {
                setAdetOdakta(false);
                // Yavaş okuyucunun barkodu kutuya düştü: kalan rakamlar adet değildir
                if (adetTasti.current) adetiYaz('1');
              }}
              // Kod boşken (ya da adet taşmışken) Enter göndermez: odak kod alanına geçer, sıradaki okutma oraya düşer
              onKeyDown={(e) => {
                if (e.key !== 'Enter' || (kod.trim() && !adetTasti.current)) return;
                e.preventDefault();
                alan.current?.focus();
              }}
              inputMode="numeric"
              pattern="[0-9]*"
              disabled={kapali}
            />
          </Field>
          <Button type="submit" variant="primary" icon={<ScanBarcode aria-hidden="true" />} disabled={kapali || !kod.trim()}>
            {t('stok.okutma.ekle')}
          </Button>
        </form>
        {bekleyenler.length > 0 && <Bekleyenler okutmalar={bekleyenler} />}
        {q.isPending ? (
          <ListSkeleton rows={4} className="p-0" />
        ) : q.isError ? (
          <ErrorState compact title={t('stok.okutma.alinamadi')} error={q.error} onRetry={() => void q.refetch()} retrying={q.isFetching} />
        ) : d!.okutmalar.length === 0 ? (
          <EmptyState bare icon={<ScanBarcode />} title={t('stok.okutma.bos')}>
            {t('stok.okutma.bosMetin')}
          </EmptyState>
        ) : (
          <section>
            <h3 className="text-sm font-semibold text-[var(--admin-text)]">{t('stok.okutma.okutmalar')}</h3>
            <ul className="mt-1 divide-y divide-[var(--admin-divider)]">
              {d!.okutmalar.map((o) => (
                <OkutmaSatiri key={o.id} o={o} kapali={kapali} geriAliniyor={geriAl.isPending && geriAl.variables.olay === o.id} onGeriAl={() => belge != null && geriAl.mutate({ belge, olay: o.id })} />
              ))}
            </ul>
          </section>
        )}
      </div>
    </QuickLook>
  );
}

/** Kasanın yanıtlamadığı ya da reddettiği okutmalar: sayılıp sayılmadığı burada yazar */
function Bekleyenler({ okutmalar }: { okutmalar: BekleyenOkutma[] }) {
  const t = useT();
  const belirsiz = okutmalar.some((o) => o.durum === 'belirsiz');
  return (
    <section>
      {belirsiz && (
        <Notice tone="warn" role="status" title={t('stok.okutma.belirsizBaslik')}>
          <p>{t('stok.okutma.belirsizMetin')}</p>
          <Button size="sm" className="mt-2" onClick={() => okutmaKuyrugu.yenidenGonder()}>
            {t('stok.okutma.yenidenGonder')}
          </Button>
        </Notice>
      )}
      <ul className="mt-1 divide-y divide-[var(--admin-divider)]">
        {okutmalar.map((o) => (
          <li key={o.id} className="flex flex-wrap items-start gap-x-3 gap-y-1 py-2.5">
            <span className="min-w-0 flex-1 basis-40">
              <span className="block text-sm font-medium text-[var(--admin-text)] [overflow-wrap:anywhere]">{o.kod}</span>
              <span className="block text-xs text-[var(--admin-text-mute)] tabular-nums">{fmtDateTime(o.an)}</span>
              {o.durum === 'sayilmadi' && <span className="block text-xs text-[var(--admin-text-soft)] [overflow-wrap:anywhere]">{okutmaNedeni(o)}</span>}
              <span className="mt-1 flex">
                <Badge tone={o.durum === 'sayilmadi' ? 'danger' : 'warning'}>{t(o.durum === 'sayilmadi' ? 'stok.okutma.sayilmadi' : 'stok.okutma.belirsiz')}</Badge>
              </span>
            </span>
            <span className="shrink-0 text-base font-semibold tabular-nums text-[var(--admin-text)]">{adetYaz(o.adet)}</span>
            {o.durum === 'sayilmadi' && (
              <span className="flex shrink-0 gap-1">
                {!o.panelYazmadi && (
                  <Button size="sm" variant="ghost" onClick={() => okutmaKuyrugu.yenidenGonder(o.id)}>
                    {t('stok.okutma.yenidenGonder')}
                  </Button>
                )}
                <Button size="sm" variant="ghost" onClick={() => okutmaKuyrugu.kaldir(o.id)}>
                  {t('stok.okutma.kaldir')}
                </Button>
              </span>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}

function OkutmaSatiri({ o, kapali, geriAliniyor, onGeriAl }: { o: StokOkutmaDTO; kapali: boolean; geriAliniyor: boolean; onGeriAl: () => void }) {
  const t = useT();
  const ad = o.geriAlinan ? t('stok.okutma.geriAlma', { ad: o.ad ?? o.barkod ?? '' }) : (o.ad ?? t('stok.okutma.bilinmeyen'));
  const alt = [o.barkod, fmtDateTime(o.at)].filter(Boolean).join(' · ');
  const geriAlinabilir = !kapali && !o.geriAlinan && !o.geriAlindi && o.durum !== 'yazilmadi';
  return (
    <li className="flex flex-wrap items-start gap-x-3 gap-y-1 py-2.5">
      <span className="min-w-0 flex-1">
        <span className="block text-sm font-medium text-[var(--admin-text)] [overflow-wrap:anywhere]">{ad}</span>
        <span className="block text-xs text-[var(--admin-text-mute)] tabular-nums [overflow-wrap:anywhere]">{alt}</span>
        <span className="mt-1 flex flex-wrap gap-1.5">
          <Badge tone={o.durum === 'gitti' ? 'success' : o.durum === 'yazilmadi' ? 'danger' : o.durum === 'denetle' ? 'warning' : 'info'}>{t(`stok.okutma.durum.${o.durum}`)}</Badge>
          {o.geriAlindi && <Badge>{t('stok.okutma.geriAlindi')}</Badge>}
        </span>
      </span>
      <span className="shrink-0 text-base font-semibold tabular-nums text-[var(--admin-text)]">{adetYaz(o.adet)}</span>
      {geriAlinabilir && (
        <Button size="sm" variant="ghost" loading={geriAliniyor} onClick={onGeriAl} className="shrink-0">
          {t('stok.okutma.geriAl')}
        </Button>
      )}
    </li>
  );
}
