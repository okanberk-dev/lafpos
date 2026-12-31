import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Ban, CheckCircle2, Loader2, MonitorSmartphone, RefreshCw, XCircle } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Link } from 'react-router';
import { tl, tlShort } from '@shared/money';
import type { OrderDTO, ParaUyariKodu } from '@shared/types';
import { kodEki, uyariAnahtari } from '@shared/uyari-kodlari';
import { Button, IconButton } from '@/components/ui/Button';
import { Badge } from '@/components/ui/misc';
import { deviceCopyHere } from '@/lib/after-payment';
import { ApiError, errorMessage, get, post } from '@/lib/api';
import { useCan } from '@/lib/auth';
import { useBoot } from '@/lib/boot';
import { gonderilmedi } from '@/lib/cihaz-gonderimi';
import { type Ceviri, type Dil, useDilDegeri, useT } from '@/lib/dil';
import { canliMetin } from '@/lib/kafe-dil';
import { onLive } from '@/lib/live';
import { useSepetIptal } from '@/lib/okc-sepet';
import { toast } from '@/lib/toast';

export interface ReceiptDTO {
  id: string;
  orderId: string;
  provider: 'tokenx' | 'simulator';
  mode: 'anlik' | 'liste';
  status: 'gonderildi' | 'kilitli' | 'tamamlandi' | 'iptal' | 'hata' | 'silindi' | 'fis_iptal';
  /** Bekleyen sepetin satışı cihaza henüz gitmedi: cihazda ödeme yok, saniyeler içinde sonuçlanır (eski sunucu göndermez) */
  gonderim?: 'baglaniyor' | 'araniyor' | null;
  amount: number;
  zNo: number | null;
  receiptNo: number | null;
  docKind: 'okc_fis' | 'bilgi_fisi' | 'e_arsiv' | 'e_fatura' | null;
  docId: string | null;
  error: string | null;
  lockedBy: string | null;
  createdAt: number;
  completedAt: number | null;
  /** Fişin AsilPOS'ta oluşturduğu ödemeler (tamamlanınca); eski sunucu göndermez */
  paymentIds?: string[];
  /** Fişin para uyarısı (K-301, K-302): kapatılmış olsa da fişin yanında kodu yazar */
  uyari?: { kod: ParaUyariKodu; acik: boolean; kayit: number | null; /** Kapatılmış K-301: adisyona elle işlenecek tutar */ elle?: number } | null;
  /** Saklanan sepet; `istek`: gönderimin kimliği (`lib/cihaz-gonderimi.ts`) */
  basket?: { istek?: string } | null;
}

const PENDING = ['gonderildi', 'kilitli'];

/** Son sepetin özeti: "ödendi · Z 12 · fiş 34 · e-Arşiv …"; belge adları resmi adıyla kalır */
function sonSepetMetni(t: Ceviri, dil: Dil, r: ReceiptDTO): string {
  // Para uyarısı fişin yanında da yazar, kapatıldıktan sonra da: kod hata kaydındaki satırı bulur
  if (r.uyari) return `${r.uyari.kod === 'K-301' && r.error ? canliMetin(r.error) : t(uyariAnahtari(r.uyari.kod, 'baslik'))} ${kodEki(dil, r.uyari.kod, r.uyari.kayit)}`;
  if (r.status === 'hata') return r.error ? canliMetin(r.error) : t('yazarkasa.hata');
  if (r.status !== 'tamamlandi') return t(r.status === 'fis_iptal' ? 'yazarkasa.fisIptal' : 'yazarkasa.iptal');
  const parcalar = [t('yazarkasa.odendi')];
  if (r.zNo != null) parcalar.push(`Z ${r.zNo}`);
  if (r.receiptNo != null) parcalar.push(t(r.docKind === 'bilgi_fisi' ? 'yazarkasa.bilgiFisi' : 'yazarkasa.fis', { no: r.receiptNo }));
  if (r.docId) parcalar.push(`${r.docKind === 'e_fatura' ? 'e-Fatura' : 'e-Arşiv'} ${r.docId}`);
  return parcalar.join(' · ');
}

/**
 * Adisyonun yazarkasa sepetleri ve bekleyeni (cihazda ödeme sürüyor). Ödeme penceresi ve yazarkasa kutusu aynı
 * sorguyu paylaşır: sepet beklerken pencere ödemeyi, ciro dışı kapanışı ve ödeme iptalini kapatır (sunucu okc_pending
 * der). Yazarkasa kapalıysa ya da `enabled` değilse sorulmaz; bekleyen sepet varken 4 sn'de bir yenilenir.
 */
export function useOkcReceipts(order: OrderDTO, enabled = true) {
  const boot = useBoot();
  const provider = boot.integrations.okc.provider;
  const receipts = useQuery({
    queryKey: ['okc', order.id],
    queryFn: () => get<ReceiptDTO[]>(`/okc/orders/${order.id}/receipts`),
    enabled: enabled && provider !== 'kapali',
    refetchInterval: (q) => (q.state.data?.some((r) => PENDING.includes(r.status)) ? 4000 : false),
  });
  return { data: receipts.data, pending: receipts.data?.find((r) => PENDING.includes(r.status)) };
}

/**
 * Adisyonda AsilPOS'ta tutar olarak alınmış (kalem taşımayan, iptal edilmemiş, tamamlanmış bir cihaz fişinden gelmeyen)
 * ödeme var mı: hesabın bütünü cihaza gidemez (sunucunun `okc_partial` kuralı birebir)
 */
export function amountPaidHereOf(order: OrderDTO, receipts: ReceiptDTO[] | undefined): boolean {
  if (!receipts) return false;
  const deviceIds = new Set(receipts.filter((r) => r.status === 'tamamlandi').flatMap((r) => r.paymentIds ?? []));
  return order.payments.some((p) => !p.refundedAt && !p.items?.length && !deviceIds.has(p.id));
}

/**
 * Ödeme penceresindeki "Yazarkasa POS'a gönder" bölümü. `auto`: "Ödemeyi al" sepeti kendiliğinden cihaza yollar
 * (Yönetim › Yazarkasa POS); ayrı gönder düğmesi yok, kutu yalnız bekleyen sepeti ve son sonucu gösterir. Adisyon (ya da seçilen kalemler) cihaza sepet olarak
 * gider; ödeme ve mali fiş cihazda alınır, sonuç gelince adisyon kendiliğinden kapanır. "Ödendi" sonucunu ödeme
 * penceresi karşılar (pencere Kapat'la kapatılmış olsa da); `onSend` sepetin bu cihazdan gittiğini ona bildirir.
 */
export function OkcPanel({ order, items, onSend, gonderimKimligi, onReddedildi, onBelirsiz, onYinelendi, auto = false, elle = 0 }: {
  order: OrderDTO;
  amount: number;
  items: { itemId: string; qty: number }[] | null;
  onSend?: () => void;
  /** Gönderimin kimliği ödeme penceresinindir: elle ve otomatik gönderim aynı sepeti iki kez yollamaz */
  gonderimKimligi: () => { id: string; yineleme: boolean };
  /** Sepet cihaza gitmedi (kesin ret) */
  onReddedildi: () => void;
  onBelirsiz: (id: string) => void;
  /** Yinelenen gönderimin yanıtı: ilk sepetin bugünkü hâli */
  onYinelendi: (r: ReceiptDTO, son: OrderDTO) => void;
  auto?: boolean;
  /** Cihazda alınmış, adisyona elle işlenecek tutar: önce o işlenir */
  elle?: number;
}) {
  const t = useT();
  const dil = useDilDegeri();
  const boot = useBoot();
  const can = useCan();
  const qc = useQueryClient();
  const provider = boot.integrations.okc.provider;
  const [busy, setBusy] = useState(false);
  const { iptal, iptalEdilen } = useSepetIptal();
  const receipts = useOkcReceipts(order);
  const pending = receipts.pending;

  useEffect(() => {
    return onLive((e) => {
      if (e.topic !== 'okc' || e.orderId !== order.id) return;
      qc.invalidateQueries({ queryKey: ['okc', order.id] });
      qc.invalidateQueries({ queryKey: ['order', order.id] });
      // Kodlu para uyarısı (K-301, K-302) bildirim değil: kendi kutusunda, kapatılana kadar durur (components/ParaUyarisi.tsx)
      if (e.kod) return;
      if (e.kind === 'okc.cancelled' || e.kind === 'okc.error' || e.kind === 'okc.void') toast.warn(e.message ? canliMetin(e.message) : t('yazarkasa.cihazIptal'));
    });
  }, [order.id, qc]);

  if (provider === 'kapali' || !can('odeme.al')) return null;

  const send = async () => {
    setBusy(true);
    const { id: requestId, yineleme } = gonderimKimligi();
    // İstek gitmeden: yanıtı kaybolan sepet de cihaza ulaşmış olabilir (okc_unknown), ödenirse sonuç bu cihazda karşılanır
    onSend?.();
    try {
      // Nüsha basan kasa ekranıysa cihaz ödeyince nüsha sunucuda bekler (useDeviceCopies müşteri ve işyeri nüshasını kendi ayarıyla basar)
      const res = await post<{ receipt: ReceiptDTO; order: OrderDTO }>(`/okc/orders/${order.id}/send`, { items, storeCopy: deviceCopyHere(boot), requestId });
      await qc.invalidateQueries({ queryKey: ['okc', order.id] });
      if (yineleme && !PENDING.includes(res.receipt.status)) return onYinelendi(res.receipt, res.order);
      toast.info(provider === 'simulator' ? t('yazarkasa.egitimeGitti') : boot.integrations.okc.mode === 'anlik' ? t('yazarkasa.gonderildi') : t('yazarkasa.listeyeEklendi'));
    } catch (e) {
      // Yanıt gelmedi: sepet cihaza ulaşmış, ödeme alınmış olabilir (K-303); uyarı pencerenin altında, sonuç belli olana dek durur
      if (e instanceof ApiError && gonderilmedi(e)) onReddedildi();
      if (e instanceof ApiError && e.code === 'network') onBelirsiz(requestId);
      else toast.err(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };
  const refresh = async (id: string) => {
    try {
      await post(`/okc/receipts/${id}/refresh`);
      await qc.invalidateQueries({ queryKey: ['okc', order.id] });
      await qc.invalidateQueries({ queryKey: ['order', order.id] });
    } catch (e) {
      toast.err(errorMessage(e));
    }
  };
  const last = receipts.data?.[0];
  // Sunucunun gönderim kuralı (okc_partial, split_active): gidemeyecek sepet için düğme yerine ne yapılacağı yazılır.
  // okc_partial'ın kendisi: kalem taşımayan, iptal edilmemiş ve tamamlanmış bir cihaz fişinden gelmeyen ödeme (cihazın
  // ödemesi de kalem taşımayabilir; hangisinin cihazdan geldiğini fişin paymentIds'i söyler)
  const splitOpen = !!order.split?.shares.length;
  const amountPaidHere = amountPaidHereOf(order, receipts.data);
  // Parası cihazda alınmış, adisyona yazılamamış fiş: uyarısı kapatılmadan yeni sepet gitmez (sunucu okc_alindi)
  const alinmis = !!receipts.data?.some((r) => r.uyari?.acik && r.uyari.kod === 'K-301');
  const blocked = alinmis
    ? t('odeme.adim.cihazdaAlindi')
    : elle > 0
      ? t('odeme.elleBildirim', { tutar: tl(elle) })
    : items?.length
      ? splitOpen
        ? t('yazarkasa.bolunmus')
        : null
      : amountPaidHere
        ? splitOpen
          ? t('yazarkasa.payAlindi')
          : t('yazarkasa.tutarAlindi')
        : null;

  return (
    <div className="rounded-xl border border-line p-3">
      <div className="mb-2 flex items-center gap-2 text-sm font-semibold">
        <span className="grid size-7 place-items-center rounded-lg bg-surface-3 text-ink-2">
          <MonitorSmartphone className="size-4" />
        </span>
        {t('yazarkasa.baslik')} {provider === 'simulator' && <Badge tone="warning">{t('yazarkasa.egitimCihazi')}</Badge>}
      </div>
      {pending ? (
        // Dar ekranda eylemler durumun altına iner (durum yazısı iki kelimelik sütuna ezilmez)
        <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
          <Loader2 aria-hidden="true" className="size-5 shrink-0 animate-spin text-muted" />
          <div role="status" className="min-w-0 flex-1 basis-44 text-sm">
            <div className="font-medium">
              {pending.gonderim ? t(pending.gonderim === 'araniyor' ? 'yazarkasa.araniyor' : 'yazarkasa.baglaniyor') : pending.status === 'kilitli' ? t('yazarkasa.kilitli') : t('yazarkasa.bekleniyor')}
            </div>
            <div className="text-xs text-muted">
              {tl(pending.amount)}
              {provider === 'simulator' && (
                <>
                  {' · '}
                  <Link to="/cihaz" className="font-semibold text-primary-ink underline">
                    {t('yazarkasa.egitimiAc')}
                  </Link>
                </>
              )}
            </div>
          </div>
          <div className="ml-auto flex items-center gap-1">
            {provider === 'tokenx' && (
              <IconButton size="sm" label={t('yazarkasa.sorgula')} onClick={() => refresh(pending.id)}>
                <RefreshCw className="size-4" />
              </IconButton>
            )}
            {/* Satış cihaza gitmediyse iptal edilecek bir şey yok: gönderim kendisi sonuçlanır */}
            {!pending.gonderim && (
              <Button size="sm" variant="dangerGhost" loading={!!iptalEdilen} onClick={() => void iptal(pending.id, order.id)}>
                {t('yazarkasa.sepetiIptal')}
              </Button>
            )}
          </div>
        </div>
      ) : auto && elle <= 0 ? (
        <p className="text-[13px] text-ink-2">{t('yazarkasa.otomatik')}</p>
      ) : blocked ? (
        <p className="text-[13px] text-ink-2">{blocked}</p>
      ) : (
        <>
          {/* Dar ekranda uzun yazı ("Seçilen kalemleri…") kapsülün kenarına dayanmaz, iki satıra iner */}
          <Button
            block
            variant="secondary"
            icon={<MonitorSmartphone className="size-4" />}
            loading={busy}
            onClick={send}
            disabled={order.total - order.paid <= 0}
            wrap
          >
            {t(items?.length ? 'yazarkasa.secilenGonder' : 'yazarkasa.hesabiGonder')}
          </Button>
          {/* Paylaşımlı hesap cihazda tek mali fiştir: paylar cihazda ayrı ayrı ödeme olarak alınır. AsilPOS'ta pay
              alındıysa hesap artık bütün olarak gitmez (sunucu okc_partial der); ipucu yalnız hiç ödeme yokken */}
          {!items?.length && order.paid === 0 && order.split && order.split.shares.length > 1 ? (
            <p className="tabular mt-1.5 text-xs text-ink-2">
              {t('yazarkasa.paylasimli', { sayi: order.split.shares.length, paylar: order.split.shares.map((s) => tlShort(s)).join(' · ') })}
            </p>
          ) : (
            <p className="mt-1.5 text-xs text-muted">{t('yazarkasa.elle')}</p>
          )}
        </>
      )}
      {last && !pending && last.status !== 'gonderildi' && (
        <div className="mt-2 flex items-center gap-1.5 text-xs">
          {/* Kasiyerin iptal ettiği sepet hata değil: gri yasak işareti; kırmızı yalnız cihaz hatası */}
          {last.status === 'tamamlandi' ? (
            <CheckCircle2 className="size-3.5 shrink-0 text-[var(--admin-success)]" />
          ) : last.status === 'hata' ? (
            <XCircle className="size-3.5 shrink-0 text-[var(--admin-danger-ink)]" />
          ) : (
            <Ban className="size-3.5 shrink-0 text-muted" />
          )}
          <span className="text-muted">
            {t('yazarkasa.sonSepet', { durum: sonSepetMetni(t, dil, last) })}
          </span>
        </div>
      )}
    </div>
  );
}
