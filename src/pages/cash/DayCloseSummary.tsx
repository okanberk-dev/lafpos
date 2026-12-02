import { CircleCheck } from 'lucide-react';
import { type ReactNode, useId } from 'react';
import { tl } from '@shared/money';
import { fmtTime } from '@shared/time';
import type { ZSummary } from '@shared/types';
import { Button } from '@/components/ui/Button';
import { Terim } from '@/components/ui/Terim';
import { cn } from '@/lib/cn';
import { signedTL } from './CashCount';
import { type DayCloseMove, MOVE_ADD, MOVE_ICON, type Movement, MovementList } from './Movements';

/**
 * Gün sonu akışının parçaları (sahibin isteği, 25 Kasım 2026: "detaylı alındığını belli etsin, basit ve anlaşılır olsun";
 * 30 Kasım 2026: üç adım). `MovesBlock` "Kasayı say" adımında günün kasa hareketlerini gösterir ve unutulan harcama ile
 * teslimi pencere kapanmadan ekletir; `DayCloseDone` gün kapanınca sonucun tek ekran özetidir (ayrıntılı Z raporu
 * altında katlı). Kör kasada ciro, beklenen nakit ve fark yok: `summary` null gelir, kasiyer kendi girdiklerini görür.
 */

/** Ekle düğmesi telefonda iki eşit sütuna sığar: dar telefonda ikon düşer, etiket gerekirse iki satıra iner */
const ADD_BTN = 'max-sm:gap-1.5 max-sm:px-2 max-[400px]:[&>svg]:hidden';

/**
 * Günün kasa hareketleri, karoların hemen altında (sahibin isteği, 28 Kasım 2026: gün sonunda unutulan gider için
 * pencereyi kapatıp Kasa'ya dönmek gerekiyordu). "Harcama ekle" ve "Teslim ekle" Kasa sayfasının hareket penceresini bu
 * pencerenin üstünde açar: aynı pencere, aynı kayıt (`POST /cash/movements`, yetki ve denetim sunucuda). Kayıttan sonra
 * gün yeniden çekilir; karolar, beklenen nakit ve sayım farkı yeni hareketle hesaplanır, girilen sayım ve not yerinde
 * kalır. Satırlar Kasa sayfasındakiyle aynı (`MovementList`): kim, ne, kime, saat ve tutar
 */
export function MovesBlock({ movements, onAdd, className }: { movements: Movement[]; onAdd?: (kind: DayCloseMove) => void; className?: string }) {
  const id = useId();
  return (
    <section aria-labelledby={id} className={cn('rounded-[var(--r-tile)] bg-surface', className)}>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2 px-3 py-2">
        <div className="min-w-0 flex-[1_1_12rem]">
          <h4 id={id} className="text-sm font-semibold text-ink">
            Kasa hareketleri
          </h4>
          <p className="text-pretty text-xs text-muted">{onAdd ? 'Kasadan çıkıp girilmemiş harcama ya da teslim varsa sayımdan önce ekleyin' : 'Gün içinde girilen harcama, teslim ve girişler'}</p>
        </div>
        {onAdd && (
          <div className="grid w-full grid-cols-2 gap-2 sm:flex sm:w-auto">
            {(['harcama', 'teslim'] as const).map((k) => {
              const Icon = MOVE_ICON[k];
              return (
                <Button key={k} size="sm" wrap icon={<Icon className="size-4" />} className={ADD_BTN} onClick={() => onAdd(k)}>
                  {MOVE_ADD[k]}
                </Button>
              );
            })}
          </div>
        )}
      </div>
      {movements.length > 0 ? (
        <MovementList movements={movements} className="border-t border-[var(--admin-divider)]" rowClassName="px-3" />
      ) : (
        <p className="border-t border-[var(--admin-divider)] px-3 py-3 text-sm text-muted">Bugün kasa hareketi girilmedi</p>
      )}
    </section>
  );
}

/** Gün sonunun teslimi (gün sonu akışı yazdıysa): tutar ve kime */
export interface CloseHandover {
  amount: number;
  to: string;
}

/**
 * Gün kapandıktan sonra tek ekran özet: rakam gören kullanıcıya net ciro, nakit, kart ve kasa farkı; herkese teslim
 * edilen nakit (kime) ve yarına devreden. Kör kasiyer yalnız kendi sayımını görür; fark yöneticinin ekranında.
 * `counted`: sayılan bütün nakit (null: sayımsız kapandı), `keep`: kasada kalan (yarının açılışı)
 */
export function DayCloseDone({
  summary,
  closedAt,
  lafmaliyet,
  counted,
  keep,
  handover,
}: {
  summary: ZSummary | null;
  closedAt: number | null;
  lafmaliyet: boolean;
  counted: number | null;
  keep: number | null;
  handover: CloseHandover | null;
}) {
  const diff = summary?.cashDiff ?? null;
  const uncounted = counted == null;
  return (
    <section aria-label="Gün sonu özeti" className="rounded-[var(--r-card)] bg-surface-2 px-4 py-3">
      <div className="flex items-start gap-3">
        <span aria-hidden="true" className="mt-0.5 grid size-9 shrink-0 place-items-center rounded-[var(--r-tile)] bg-[var(--k-mint-soft)] text-[var(--k-mint-ink)]">
          <CircleCheck className="size-4.5" />
        </span>
        <div className="min-w-0">
          <p className="text-sm font-semibold text-ink">Ayrıntılı gün sonu kaydedildi{closedAt ? ` · ${fmtTime(closedAt)}` : ''}</p>
          <p className="text-pretty text-xs leading-5 text-muted">
            {summary ? (
              <>
                Satışlar, ödeme türleri, KDV, kasa hareketleri ve sayım <Terim ad="z raporu">Z raporunda</Terim>.{lafmaliyet ? ' Asil yönetim paneline gönderiliyor.' : ''}
              </>
            ) : uncounted
                ? 'Sayım girilmedi; kasa föyünü yönetici girer.'
                : 'Sayımınız kaydedildi; fark yöneticinin ekranında.'}
          </p>
        </div>
      </div>
      <dl className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-3">
        {summary ? (
          <>
            <Tile label="Net ciro" value={tl(summary.netSales)} />
            <Tile label="Nakit" value={tl(summary.byZField.cash)} />
            <Tile label="Kart" value={tl(summary.byZField.card)} />
            <Tile label="Kasa farkı" value={diff == null ? 'Sayılmadı' : diff === 0 ? 'Tuttu' : signedTL(diff)} tone={diff == null ? undefined : diff === 0 ? 'ok' : 'bad'} />
          </>
        ) : (
          <Tile label="Sayılan" value={uncounted ? 'Sayılmadı' : tl(counted)} />
        )}
        {handover && <Tile label="Teslim edilen nakit" value={tl(handover.amount)} note={`Kime: ${handover.to}`} />}
        <Tile label="Devreden" value={keep == null ? 'Sayılmadı' : tl(keep)} note="yarın açılış" />
      </dl>
      {summary && (summary.handedOverBy ?? []).length > 0 && <HandoverList rows={summary.handedOverBy ?? []} />}
    </section>
  );
}

/** Teslimin kime gittiği: alıcı başına tek satır (alıcısız eski teslim "Belirtilmemiş") */
function HandoverList({ rows }: { rows: { userId: string | null; name: string; count: number; amount: number }[] }) {
  return (
    <div className="mt-2 rounded-[var(--r-tile)] bg-surface px-3 py-2">
      <p className="text-xs font-medium text-muted">Teslim edilen</p>
      <ul className="mt-1 space-y-1 text-sm">
        {rows.map((r) => (
          <li key={r.userId ?? `ad:${r.name}`} className="flex justify-between gap-3">
            <span className="min-w-0 truncate text-ink-2">
              Kime: <span className="font-medium text-ink">{r.name}</span>
              {r.count > 1 ? <span className="text-muted"> · {r.count} teslim</span> : null}
            </span>
            <span className="tabular whitespace-nowrap font-semibold">{tl(r.amount)}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

function Tile({ label, value, note, tone }: { label: string; value: ReactNode; note?: string; tone?: 'ok' | 'bad' }) {
  return (
    <div className="min-w-0 rounded-[var(--r-tile)] bg-surface px-3 py-2">
      <dt className="truncate text-xs text-muted">{label}</dt>
      <dd className={cn('tabular truncate text-base font-semibold', tone === 'ok' && 'text-success-ink', tone === 'bad' && 'text-danger-ink')}>{value}</dd>
      {note && <dd className="truncate text-xs text-muted">{note}</dd>}
    </div>
  );
}
