import { useQueryClient } from '@tanstack/react-query';
import { useEffect } from 'react';
import { type Dil, etkinDil, magazaAnahtari } from '@shared/dil';
import type { BootstrapDTO } from '@shared/types';
import { kodluMetin } from '@shared/uyari-kodlari';
import { post } from './api';
import { sendableOptions } from './boot';
import { flushBatch, type SendBatch, useCart } from './cart';
import { ekranHatasi } from './ekran-hatasi';
import { REMOTE } from './remote';
import { etkinMagaza } from './sunucu-metni';
import { toast } from './toast';
import { t } from './dil';

/** Gönderimin gövdesi (adisyon ekranının "Gönder"i ve arka plan döngüsü aynı kimlikle aynı gövdeyi yollar) */
export function batchBody(boot: BootstrapDTO, batch: SendBatch, approverPin?: string | null) {
  return {
    items: batch.lines.map((l) => ({ productId: l.productId, size: l.size, qty: l.qty, options: sendableOptions(boot, l.productId, l.options), note: l.note || null, ...(l.priceOverride != null ? { priceOverride: l.priceOverride } : {}) })),
    ...(batch.hold ? { hold: true } : {}),
    clientBatchId: batch.id,
    ...(approverPin ? { approverPin } : {}),
  };
}

/**
 * Kasanın kabul etmediği bekleyen sipariş (K-205): nedeni sunucunun cümlesinden ("Adisyon kapalı"), kodlu hatada kodun
 * başlığından; ürünler sepette olduğu için nerede olduğu da yazar
 */
export function bekleyenRedMetni(e: unknown, dil: Dil = etkinDil()): string {
  const h = ekranHatasi(e, dil);
  return kodluMetin(dil, 'K-205', { kayit: h.uyari?.kayit, degerler: { neden: (h.baslik ?? h.metin).replace(/[.\s]+$/, '') }, anahtar: magazaAnahtari('uyariKod.K205.metin', etkinMagaza()) });
}

/**
 * Bekleyen gönderimlerin (kasaya ulaşılamadı) uygulama düzeyindeki döngüsü: 3 sn'de bir sağlık sorusu, kasa dönünce
 * her adisyonun kaydı aynı kimlikle gider. Garson adisyondan çıkıp başka masaya geçse de sipariş bara ulaşır (denetim
 * bulgu 17/27). Kasa reddederse satırlar o adisyonun sepetine döner ve bildirim çıkar. AppShell'de bir kez çalışır
 */
export function useOutbox(boot: BootstrapDTO) {
  const qc = useQueryClient();
  const hasBatches = useCart((s) => Object.keys(s.batches ?? {}).length > 0);
  useEffect(() => {
    if (!hasBatches || REMOTE) return;
    let busy = false;
    const timer = setInterval(async () => {
      if (busy) return;
      busy = true;
      try {
        const up = await fetch('/api/health', { cache: 'no-store' }).then((r) => r.ok, () => false);
        if (!up) return;
        for (const [orderId, batch] of Object.entries(useCart.getState().batches ?? {})) {
          let red: unknown = null;
          const result = await flushBatch(orderId, batch, () =>
            post(`/orders/${orderId}/items`, batchBody(boot, batch)).catch((e: unknown) => {
              red = e;
              throw e;
            }),
          );
          if (result === 'sent') toast.ok(t('siteUyari.bekleyenGitti'));
          if (result === 'rejected') toast.err(bekleyenRedMetni(red));
          if (result === 'sent' || result === 'rejected') {
            void qc.invalidateQueries({ queryKey: ['kitchen'] });
            void qc.invalidateQueries({ queryKey: ['floor'] });
            void qc.invalidateQueries({ queryKey: ['order', orderId] });
          }
        }
      } finally {
        busy = false;
      }
    }, 3000);
    return () => clearInterval(timer);
  }, [hasBatches, boot, qc]);
}
