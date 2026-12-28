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
 * başlığından; ürünler sepette olduğu için nerede olduğu da yazar. `yer`: adisyonların adı ("S4 #12, S5 #13")
 */
export function bekleyenRedMetni(e: unknown, dil: Dil = etkinDil(), yer = ''): string {
  const h = ekranHatasi(e, dil);
  const neden = (h.baslik ?? h.metin).replace(/[.\s]+$/, '');
  return kodluMetin(dil, 'K-205', { kayit: h.uyari?.kayit, degerler: { neden, yer }, anahtar: yer ? 'uyariKod.K205.yerli' : magazaAnahtari('uyariKod.K205.metin', etkinMagaza()) });
}

/**
 * Bir turda geri dönenler nedene göre: aynı nedenle dönen masalar tek cümlede (`bekleyenRedMetni`), hepsinin adıyla. Ayrı kartlar telefonda sıraya
 * girer, adsız kartlar da aynı cümle olduğu için tek kartta birleşirdi: garson bir masayı düzeltip ötekileri unuturdu
 */
export function redGruplari(donen: readonly { ad?: string; hata: unknown }[]): { hata: unknown; yer: string }[] {
  const gruplar = new Map<string, { hata: unknown; adlar: string[] }>();
  for (const { ad, hata } of donen) {
    const anahtar = `${ad ? 'adli' : ''} ${bekleyenRedMetni(hata)}`;
    const grup = gruplar.get(anahtar) ?? { hata, adlar: [] };
    if (ad) grup.adlar.push(ad);
    gruplar.set(anahtar, grup);
  }
  return [...gruplar.values()].map((g) => ({ hata: g.hata, yer: g.adlar.join(', ') }));
}

/** Bekleyen gönderimlerin bir turu: her adisyonun kaydı kendi kimliğiyle gider; reddedilen sepetine döner, ulaşılamayan bekler */
export async function bekleyenleriGonder(yolla: (orderId: string, batch: SendBatch) => Promise<unknown>): Promise<{ giden: string[]; donen: { orderId: string; ad?: string; hata: unknown }[] }> {
  const giden: string[] = [];
  const donen: { orderId: string; ad?: string; hata: unknown }[] = [];
  for (const [orderId, batch] of Object.entries(useCart.getState().batches ?? {})) {
    let hata: unknown = null;
    const sonuc = await flushBatch(orderId, batch, () =>
      yolla(orderId, batch).catch((e: unknown) => {
        hata = e;
        throw e;
      }),
    );
    if (sonuc === 'sent') giden.push(orderId);
    if (sonuc === 'rejected') donen.push({ orderId, ad: batch.ad, hata });
  }
  return { giden, donen };
}

/**
 * Bekleyen gönderimlerin (kasaya ulaşılamadı) uygulama düzeyindeki döngüsü: 3 sn'de bir sağlık sorusu, kasa dönünce
 * her adisyonun kaydı aynı kimlikle gider. Garson adisyondan çıkıp başka masaya geçse de sipariş bara ulaşır (denetim
 * bulgu 17/27). Kasa reddederse satırlar o adisyonun sepetine döner ve bildirim hangi masa olduğunu yazar. AppShell'de bir kez çalışır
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
        const { giden, donen } = await bekleyenleriGonder((orderId, batch) => post(`/orders/${orderId}/items`, batchBody(boot, batch)));
        giden.forEach(() => toast.ok(t('siteUyari.bekleyenGitti')));
        for (const { hata, yer } of redGruplari(donen)) toast.err(bekleyenRedMetni(hata, etkinDil(), yer));
        const biten = [...giden, ...donen.map((x) => x.orderId)];
        if (!biten.length) return;
        void qc.invalidateQueries({ queryKey: ['kitchen'] });
        void qc.invalidateQueries({ queryKey: ['floor'] });
        for (const orderId of biten) void qc.invalidateQueries({ queryKey: ['order', orderId] });
      } finally {
        busy = false;
      }
    }, 3000);
    return () => clearInterval(timer);
  }, [hasBatches, boot, qc]);
}
