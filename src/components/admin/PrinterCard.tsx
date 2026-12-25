import { useProfil } from '@/lib/profilKapisi';
import { kapiAcik } from '@shared/profil-ekranlari';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { CheckCircle2, Printer } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useLocation } from 'react-router';
import { Badge, Card } from '@/components/admin/ui';
import { Button } from '@/components/ui/Button';
import { Segmented, Toggle } from '@/components/ui/Field';
import { ErrorState, Skeleton } from '@/components/ui/misc';
import { errorMessage, put } from '@/lib/api';
import { useBoot } from '@/lib/boot';
import { cn } from '@/lib/cn';
import { parcala, useDilDegeri, useT } from '@/lib/dil';
import { tarihSaat } from '@/lib/rapor-bicim';
import { isVirtualPrinter, PRINTER_CARD_ID, printerQuery, type PrinterView, useTestReceipt } from '@/lib/deneme-fisi';
import { toast } from '@/lib/toast';

/** Fişin sağ boşluğunun seçenekleri (mm; ayar `receiptRightMargin`, sunucu 0–12 kabul eder) */
const SAG_BOSLUKLAR = [0, 2, 4, 6];

/**
 * Yönetim › Ayarlar ve yedek › Fiş yazıcısı (Windows kurulumu; server/lib/yazici.ts). Kasa ekranı açılırken kısayol
 * bilgisayardaki yazıcıları bildirir (kasa açıkken Windows'a yazıcı eklenip kaldırılınca bekçi de); burada biri seçilir (ya da tek
 * fiş yazıcısı kendiliğinden seçilir) ve Windows'un varsayılan yazıcısı yapılır. Chrome'un sessiz yazdırması fişi, Z'yi
 * ve X'i ona basar
 */
export function PrinterCard() {
  const t = useT();
  const dil = useDilDegeri();
  const qc = useQueryClient();
  const boot = useBoot();
  // Mağaza ve yurt dışı şubede masa kartı, bar ve yazarkasa yok (KP-12): ipuçları onları anmaz
  const profil = useProfil();
  const q = useQuery(printerQuery);
  const test = useTestReceipt();
  const { hash } = useLocation();
  const loaded = !!q.data;
  // "Yazıcıyı değiştir"le gelince kart görünür olur (sayfa ayarların başında açılır)
  useEffect(() => {
    if (!loaded || hash !== `#${PRINTER_CARD_ID}`) return;
    document.getElementById(PRINTER_CARD_ID)?.scrollIntoView({ block: 'start', behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
  }, [loaded, hash]);
  const [saving, setSaving] = useState<string | null>(null);
  const [savingOpt, setSavingOpt] = useState(false);
  const d = q.data;
  /** Ödeme sonrası fişler (ayar, herkese giden: kasa ekranı ödemeden sonra ona bakar) */
  const setOpt = async (patch: { receiptStoreCopy?: boolean; receiptInfoSlip?: boolean; receiptDirect?: boolean; receiptRightMargin?: number }, done: string) => {
    if (savingOpt) return;
    setSavingOpt(true);
    try {
      await put('/admin/settings', patch);
      await qc.invalidateQueries({ queryKey: ['bootstrap'] });
      void qc.invalidateQueries({ queryKey: ['admin', 'settings'] });
      toast.ok(done);
    } catch (e) {
      toast.err(errorMessage(e));
    } finally {
      setSavingOpt(false);
    }
  };

  const choose = async (name: string | null) => {
    if (saving) return;
    setSaving(name ?? '');
    try {
      const next = await put<PrinterView>('/admin/yazici', { name });
      qc.setQueryData(['admin', 'yazici'], next);
      toast.ok(name ? t('ayarlar.yazici.secildiBildirim', { ad: name }) : t('ayarlar.yazici.otomatikBildirim'));
    } catch (e) {
      toast.err(errorMessage(e));
    } finally {
      setSaving(null);
    }
  };
  const real = (d?.printers ?? []).filter((p) => !isVirtualPrinter(p));
  const others = (d?.printers ?? []).filter((p) => !real.includes(p));
  const etiket = new Set(d?.labelPrinters);
  const sagBosluk = boot.settings.receiptRightMargin ?? 0;

  return (
    <Card
      id={PRINTER_CARD_ID}
      className="scroll-mt-24"
      title={t('ayarlar.yazici.baslik')}
      subtitle={t('ayarlar.yazici.altBaslik')}
      actions={d ? <Badge tone={d.effective ? 'success' : 'warning'} dot>{d.effective ? (d.auto ? t('ayarlar.yazici.otomatik') : t('ayarlar.yazici.secildi')) : t('ayarlar.yazici.secilmedi')}</Badge> : undefined}
    >
      {q.isPending ? (
        <Skeleton className="h-24" />
      ) : q.isError && !d ? (
        <ErrorState compact title={t('ayarlar.yazici.alinamadi')} error={q.error} onRetry={() => void q.refetch()} retrying={q.isFetching} />
      ) : d ? (
        <div className="space-y-3 text-sm">
          {!d.reportedAt ? (
            <p className="text-[13px] leading-5 text-[var(--admin-text-mute)]">
              {t('ayarlar.yazici.bildirimYok')}
            </p>
          ) : (
            <>
              <ul className="divide-y divide-[var(--admin-divider)] rounded-[var(--r-tile)] ring-1 ring-inset ring-[var(--admin-border)]">
                {[...real, ...others].map((p) => {
                  const on = d.effective === p.name;
                  const virtual = !real.includes(p);
                  return (
                    <li key={p.name} className="flex flex-wrap items-center gap-x-3 gap-y-1.5 px-3 py-2">
                      <Printer aria-hidden="true" className={cn('size-4 shrink-0', virtual ? 'text-[var(--admin-text-mute)]' : 'text-[var(--admin-text-soft)]')} />
                      <span className="min-w-0 flex-1">
                        <span className={cn('block font-medium [overflow-wrap:anywhere]', virtual ? 'text-[var(--admin-text-mute)]' : 'text-[var(--admin-text)]')}>{p.name}</span>
                        <span className="block text-xs text-[var(--admin-text-mute)] [overflow-wrap:anywhere]">
                          {[p.port, p.offline ? t('ayarlar.yazici.cevrimDisi') : null, virtual ? t('ayarlar.yazici.kagitsiz') : null, etiket.has(p.name) ? t('ayarlar.yazici.etiketYazicisi') : null].filter(Boolean).join(' · ')}
                        </span>
                      </span>
                      {on ? (
                        <span className="inline-flex items-center gap-1 text-[13px] font-medium text-[var(--admin-success)]">
                          <CheckCircle2 aria-hidden="true" className="size-4" />{` ${t('ayarlar.yazici.buradan')}`}
                        </span>
                      ) : (
                        !virtual && (
                          <Button size="sm" variant="soft" loading={saving === p.name} disabled={!!saving} onClick={() => void choose(p.name)}>
                            {t('ayarlar.yazici.kullan')}
                          </Button>
                        )
                      )}
                    </li>
                  );
                })}
              </ul>
              <p className="text-xs text-[var(--admin-text-mute)]">
                {parcala(t('ayarlar.yazici.sonBildirim'), { zaman: tarihSaat(d.reportedAt, dil) })}{' '}
                {d.effective
                  ? t('ayarlar.yazici.varsayilan')
                  : real.some((p) => !etiket.has(p.name))
                    ? t('ayarlar.yazici.birdenCok')
                    : real.length
                      ? t('ayarlar.yazici.yalnizEtiket')
                      : t('ayarlar.yazici.yok')}
              </p>
              {d.reopen && (
                <p role="status" className="text-[13px] font-medium leading-5 text-[var(--admin-warning)]">
                  {t('ayarlar.yazici.yenidenAc')}
                </p>
              )}
            </>
          )}
          <div className="flex flex-wrap gap-2 border-t border-[var(--admin-divider)] pt-3 max-sm:[&>*]:grow">
            <Button icon={<Printer className="size-4" />} loading={test.busy} onClick={() => void test.print(d.effective)}>
              {t('ayarlar.yazici.deneme')}
            </Button>
            {d.chosen && (
              <Button variant="ghost" disabled={!!saving} onClick={() => void choose(null)}>
                {t('ayarlar.yazici.otomatikSec')}
              </Button>
            )}
          </div>
          <p className="text-xs text-[var(--admin-text-mute)]">
            {boot.settings.receiptDirect
              ? t('ayarlar.yazici.dogrudanNot')
              : t('ayarlar.yazici.denemeNot')}
          </p>
          {/* Ödemeden sonra kendiliğinden çıkanlar: yalnız kasa bilgisayarında ve yazıcı bulunmuşken (yoksa sessizce atlanır) */}
          <div className="space-y-2 border-t border-[var(--admin-divider)] pt-3">
            <Toggle
              block
              checked={boot.settings.receiptDirect}
              disabled={savingOpt}
              onChange={(v) => void setOpt({ receiptDirect: v }, v ? t('ayarlar.yazici.dogrudanAcildi') : t('ayarlar.yazici.dogrudanKapandi'))}
              label={t('ayarlar.yazici.dogrudan')}
              hint={t('ayarlar.yazici.dogrudanIpucu', { masa: kapiAcik('masa', profil) ? t('ayarlar.yazici.dogrudanMasa') : '' })}
            />
            <Toggle
              block
              checked={boot.settings.receiptStoreCopy}
              disabled={savingOpt}
              onChange={(v) => void setOpt({ receiptStoreCopy: v }, v ? t('ayarlar.yazici.isyeriAcildi') : t('ayarlar.yazici.isyeriKapandi'))}
              label={t('ayarlar.yazici.isyeri')}
              hint={t('ayarlar.yazici.isyeriIpucu', { dokum: kapiAcik('mutfak', profil) ? t('ayarlar.yazici.isyeriMutfak') : t('ayarlar.yazici.isyeriKalem'), fisNo: kapiAcik('yazarkasa', profil) ? t('ayarlar.yazici.isyeriFisNo') : '' })}
            />
            <Toggle
              block
              checked={boot.settings.receiptInfoSlip}
              disabled={savingOpt}
              onChange={(v) => void setOpt({ receiptInfoSlip: v }, v ? t('ayarlar.yazici.musteriAcildi') : t('ayarlar.yazici.musteriKapandi'))}
              label={t('ayarlar.yazici.musteri')}
              hint={t(kapiAcik('masa', profil) ? 'ayarlar.yazici.musteriIpucu' : 'ayarlar.yazici.musteriIpucuMagaza')}
            />
            {/* Yazıcı kâğıdın sağını kesiyorsa: gövde sağdan daralır (print.tsx `sagPay`); sonucu yukarıdaki deneme fişi gösterir */}
            <div className="pt-1">
              <div className="mb-1.5 text-[13px] font-medium text-ink-2">{t('ayarlar.yazici.sagBosluk')}</div>
              <Segmented
                label={t('ayarlar.yazici.sagBosluk')}
                value={String(sagBosluk)}
                onChange={(v) => {
                  if (Number(v) !== sagBosluk) void setOpt({ receiptRightMargin: Number(v) }, t('ayarlar.yazici.sagBoslukKaydedildi', { mm: v }));
                }}
                // Başka yoldan yazılmış değer (ör. 3 mm) de seçili görünsün
                options={[...new Set([...SAG_BOSLUKLAR, sagBosluk])].sort((a, b) => a - b).map((mm) => ({ value: String(mm), label: t('ayarlar.yazici.sagBoslukMm', { mm }) }))}
              />
              <p className="mt-1.5 text-xs text-[var(--admin-text-mute)]">{t('ayarlar.yazici.sagBoslukIpucu')}</p>
            </div>
          </div>
        </div>
      ) : null}
    </Card>
  );
}
