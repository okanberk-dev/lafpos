import { Trash2 } from 'lucide-react';
import { useState } from 'react';
import { Button } from '@/components/ui/Button';
import { confirmDialog, promptDialog } from '@/components/ui/Confirm';
import { errorMessage, get, post } from '@/lib/api';
import { useDilDegeri, useT, uzunTarih } from '@/lib/dil';
import { useProfil } from '@/lib/profilKapisi';
import { sunucuMetni } from '@/lib/sunucu-metni';
import { toast } from '@/lib/toast';

/** `GET /api/cash/days/:id/delete` (server/services/deneme.ts `DayDeleteCheck`) */
interface DayDeleteCheck {
  dayId: string;
  date: string;
  zNo: number;
  block: string | null;
  orders: number;
  payments: number;
  cashMovements: number;
}

/** Rafta sayılacak ürünlerden pencerede adı yazılanların sayısı; hepsi denetim kaydındadır */
const LISTE_EN_COK = 20;

/** "2026-11-28" → "28.11.2026": onayda yazılan biçim */
const dotted = (date: string) => date.split('-').reverse().join('.');

/**
 * Kasa › Geçmiş günler › gün: "Deneme gününü sil" (GS1, yalnız patron). Önce sunucu silinebilir mi ve ne silineceğini
 * söyler; silinemiyorsa nedeni gösterilir, hiçbir şey sorulmaz. Silinebiliyorsa onay penceresi geri alınamayacağını ve
 * silinecekleri yazar, patron günün tarihini yazarak onaylar. Sunucu önce yedek alır
 */
export function DeleteTrialDay({ dayId, onDeleted }: { dayId: string; onDeleted: () => void }) {
  const t = useT();
  const dil = useDilDegeri();
  const kafe = (useProfil()?.isTuru ?? 'kafe') === 'kafe';
  const [busy, setBusy] = useState(false);
  const start = async () => {
    setBusy(true);
    try {
      const c = await get<DayDeleteCheck>(`/cash/days/${dayId}/delete`);
      if (c.block) {
        await confirmDialog({ title: t('denemeGunu.silinemez', { no: c.zNo }), body: sunucuMetni(dil, c.block), confirmLabel: t('odemeSonuc.tamam'), cancelLabel: t('ui.kapat'), tone: 'primary' });
        return;
      }
      const want = dotted(c.date);
      const typed = await promptDialog({
        title: t('denemeGunu.baslik', { no: c.zNo, gun: uzunTarih(c.date, dil) }),
        body: t(kafe ? 'denemeGunu.kafeMetin' : 'denemeGunu.magazaMetin', { adisyon: c.orders, odeme: c.payments, hareket: c.cashMovements }),
        label: t('denemeGunu.onay'),
        placeholder: want,
        hint: t('denemeGunu.ornek', { tarih: want }),
        maxLength: 10,
        required: t('denemeGunu.tarihYazin'),
        validate: (v) => (v.trim() === want ? null : t('denemeGunu.tutmuyor', { tarih: want })),
        confirmLabel: t('denemeGunu.sil'),
        tone: 'danger',
      });
      if (typed == null) return;
      const r = await post<{ zNo: number; backup: string; stok?: { degisen: number; kontrol: string[] } }>(`/cash/days/${dayId}/delete`, { confirmDate: c.date });
      toast.info(t('denemeGunu.silindi', { no: r.zNo }));
      onDeleted();
      const kontrol = r.stok?.kontrol ?? [];
      if (kontrol.length) {
        const ilkler = kontrol.slice(0, LISTE_EN_COK).join(', ');
        const liste = kontrol.length > LISTE_EN_COK ? t('denemeGunu.stok.fazlasi', { liste: ilkler, n: kontrol.length - LISTE_EN_COK }) : ilkler;
        await confirmDialog({ title: t('denemeGunu.stok.baslik', { no: r.zNo }), body: t('denemeGunu.stok.metin', { sayi: r.stok!.degisen, liste }), confirmLabel: t('odemeSonuc.tamam'), cancelLabel: t('ui.kapat'), tone: 'primary' });
      }
    } catch (e) {
      toast.err(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Button variant="ghost" icon={<Trash2 className="size-4" />} loading={busy} onClick={() => void start()}>
      {t('denemeGunu.dugme')}
    </Button>
  );
}
