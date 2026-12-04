import { Trash2 } from 'lucide-react';
import { useState } from 'react';
import { fmtDateLong } from '@shared/time';
import { Button } from '@/components/ui/Button';
import { confirmDialog, promptDialog } from '@/components/ui/Confirm';
import { errorMessage, get, post } from '@/lib/api';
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

/** "2026-11-28" → "28.11.2026": onayda yazılan biçim */
const dotted = (date: string) => date.split('-').reverse().join('.');

/**
 * Kasa › Geçmiş günler › gün: "Deneme gününü sil" (GS1, yalnız patron). Önce sunucu silinebilir mi ve ne silineceğini
 * söyler; silinemiyorsa nedeni gösterilir, hiçbir şey sorulmaz. Silinebiliyorsa onay penceresi geri alınamayacağını ve
 * silinecekleri yazar, patron günün tarihini yazarak onaylar. Sunucu önce yedek alır
 */
export function DeleteTrialDay({ dayId, onDeleted }: { dayId: string; onDeleted: () => void }) {
  const [busy, setBusy] = useState(false);
  const start = async () => {
    setBusy(true);
    try {
      const c = await get<DayDeleteCheck>(`/cash/days/${dayId}/delete`);
      if (c.block) {
        await confirmDialog({ title: `Z ${c.zNo} silinemez`, body: c.block, confirmLabel: 'Tamam', cancelLabel: 'Kapat', tone: 'primary' });
        return;
      }
      const want = dotted(c.date);
      const typed = await promptDialog({
        title: `Z ${c.zNo} (${fmtDateLong(c.date)}) deneme günü olarak silinsin mi`,
        body: `Bu günün ${c.orders} adisyonu, ${c.payments} ödemesi ve ${c.cashMovements} kasa hareketi Z raporuyla birlikte kalıcı olarak silinir; raporlardan, Geçmiş günler'den ve AsilPOS Uzaktan'dan kalkar. Geri alınamaz: silmeden önce kasa bir yedek alır, işlem denetim kaydına adınızla yazılır. Yalnız kafede deneme için açılmış günü silin`,
        label: 'Onaylamak için günün tarihini yazın',
        placeholder: want,
        hint: `Ör. ${want}`,
        maxLength: 10,
        required: 'Tarihi yazın',
        validate: (v) => (v.trim() === want ? null : `Tarih tutmuyor: ${want} yazın`),
        confirmLabel: 'Günü kalıcı olarak sil',
        tone: 'danger',
      });
      if (typed == null) return;
      const r = await post<{ zNo: number; backup: string }>(`/cash/days/${dayId}/delete`, { confirmDate: c.date });
      toast.info(`Z ${r.zNo} silindi; yedek alındı`);
      onDeleted();
    } catch (e) {
      toast.err(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Button variant="ghost" icon={<Trash2 className="size-4" />} loading={busy} onClick={() => void start()}>
      Deneme gününü sil
    </Button>
  );
}
