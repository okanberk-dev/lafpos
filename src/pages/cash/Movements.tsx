import { ArrowDownToLine, ArrowUpFromLine, Wallet } from 'lucide-react';
import { tl } from '@shared/money';
import { fmtTime } from '@shared/time';
import { CASH_MOVE_PAYMENT_LABEL, type CashMovePayment, isCompanyCardMove } from '@shared/types';
import { cn } from '@/lib/cn';
import { joinMeta } from '@/lib/text';

/**
 * Kasa hareketlerinin ortak parçaları: Kasa sayfasının listesi (`MovementsCard`), gün sonu akışının "Kasa hareketleri"
 * bölümü (`MovesBlock`) ve Z raporu aynı satırı çizer. Hareketin kaydı tek servis işlevinde (`addCashMovement`): Kasa
 * sayfasının hareket penceresi (`POST /cash/movements`; gün sonu penceresi onu açar) ve gün sonunun teslimi (`POST
 * /cash/day/close` `handover`, kapanışla aynı işlemde, aynı yetki ve denetim). Ayrı bir kayıt yolu yoktur.
 */
export type MoveKind = 'harcama' | 'teslim' | 'giris';
export interface Movement {
  id: string;
  kind: MoveKind;
  amount: number;
  description: string;
  userName: string | null;
  createdAt: number;
  /** Harcamanın lafmaliyet gider kategorisi (yazıldığı andaki adı) */
  categoryName?: string | null;
  /** Teslimde parayı alan (kullanıcıysa kimliği; adı yazıldığı anki hâliyle); eski teslimde ve eski sunucuda yok */
  recipientUserId?: string | null;
  recipientName?: string | null;
  /** Harcamanın ödeme yolu: şirket kartıyla ödenen kasadan çıkmaz. Eski kayıtta ve eski sunucuda yok (nakit) */
  payment?: CashMovePayment | null;
}

export const MOVE_LABEL: Record<MoveKind, string> = { harcama: 'Harcama', teslim: 'Teslim', giris: 'Kasaya giriş' };
export const MOVE_ICON = { harcama: ArrowUpFromLine, teslim: Wallet, giris: ArrowDownToLine } satisfies Record<MoveKind, unknown>;
/** Gün sonu penceresinden açılan hareketler: gün sonunda en çok unutulanlar (giriş Kasa sayfasının şeridinde kalır) */
export type DayCloseMove = Exclude<MoveKind, 'giris'>;
export const MOVE_ADD: Record<DayCloseMove, string> = { harcama: 'Harcama ekle', teslim: 'Teslim ekle' };

/**
 * Hareket satırları: paranın neye gittiği (açıklama) ilk satırda, türü, kime, kategori, kim ve saat altında; yön
 * işarette ve renkte (giriş artı ve yeşil, çıkan eksi). Tür durum değildir: renkli rozet yok, düğmesindeki ikonla
 * yazılır. Tutar hareketin kendisidir (kasiyer zaten girdi); kör kasada da gösterilir, beklenen nakit ve toplam değil.
 */
export function MovementList({ movements, className, rowClassName }: { movements: Movement[]; className?: string; rowClassName?: string }) {
  return (
    <ul className={cn('divide-y divide-[var(--admin-divider)]', className)}>
      {movements.map((m) => {
        const Icon = MOVE_ICON[m.kind];
        // Şirket kartıyla ödenen harcama kasadan çıkmaz: işaretsiz ve soluk yazılır, ödeme yolu satırda
        const card = isCompanyCardMove(m);
        return (
          <li key={m.id} className={cn('flex items-center gap-3 px-4 py-2.5 text-sm', rowClassName)}>
            <span className="min-w-0 flex-1">
              <span className="block truncate font-medium">{m.description || MOVE_LABEL[m.kind]}</span>
              <span className="mt-0.5 flex flex-wrap items-center gap-x-1.5 text-xs text-muted">
                {m.description && (
                  <>
                    <span className="inline-flex items-center gap-1 whitespace-nowrap text-ink-2">
                      <Icon aria-hidden="true" className="size-3.5" />
                      {MOVE_LABEL[m.kind]}
                    </span>
                    <span aria-hidden="true">·</span>
                  </>
                )}
                <span className="min-w-0 max-w-full truncate">
                  {joinMeta([card ? CASH_MOVE_PAYMENT_LABEL.sirket_karti : null, m.kind === 'teslim' && m.recipientName ? `Kime: ${m.recipientName}` : null, m.categoryName, m.userName, fmtTime(m.createdAt)])}
                </span>
              </span>
            </span>
            <span className={cn('tabular shrink-0 text-right font-semibold', m.kind === 'giris' ? 'text-success-ink' : card ? 'text-muted' : 'text-ink')}>
              {m.kind === 'giris' ? '+' : card ? '' : '−'}
              {tl(m.amount)}
            </span>
          </li>
        );
      })}
    </ul>
  );
}
