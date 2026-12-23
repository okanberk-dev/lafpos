import { CircleCheck } from 'lucide-react';
import { type ReactNode, useId } from 'react';
import { tl } from '@shared/money';
import { recipientShown } from '@shared/teslim';
import { fmtTime } from '@shared/time';
import type { ZSummary } from '@shared/types';
import { Button } from '@/components/ui/Button';
import { Terim } from '@/components/ui/Terim';
import { cn } from '@/lib/cn';
import { useT } from '@/lib/dil';
import { odemeKarolari } from '@/lib/gun-sonu-karolari';
import { signedTL } from './CashCount';
import { type DayCloseMove, MOVE_ICON, type Movement, MovementList } from './Movements';

/**
 * Gün sonu akışının parçaları (sahibin isteği, 25 Kasım 2026: "detaylı alındığını belli etsin, basit ve anlaşılır olsun";
 * 30 Kasım 2026: üç adım). `MovesBlock` "Kasayı say" adımında günün kasa hareketlerini gösterir ve unutulan harcama ile
 * teslimi pencere kapanmadan ekletir; `DayCloseDone` gün kapanınca sonucun tek ekran özetidir (ayrıntılı Z raporu
 * altında katlı). Kör kasada ciro, beklenen nakit ve fark yok: `summary` null gelir, kasiyer kendi girdiklerini görür.
 * Metinler ekranın dilinde (`kasa.ozet.*`, ortak olanlar `kasa.z.*`; Türkçesi eski metnin aynısı). Teslimin alıcısı
 * "Banka" kayıtta Türkçe kalır, ekranda dilin karşılığı (`recipientShown`)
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
  const t = useT();
  return (
    <section aria-labelledby={id} className={cn('rounded-[var(--r-tile)] bg-surface', className)}>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2 px-3 py-2">
        <div className="min-w-0 flex-[1_1_12rem]">
          <h4 id={id} className="text-sm font-semibold text-ink">
            {t('kasa.hareket.kart')}
          </h4>
          <p className="text-pretty text-xs text-muted">{onAdd ? t('kasa.ozet.hareketAlt') : t('kasa.ozet.hareketAltSalt')}</p>
        </div>
        {onAdd && (
          <div className="grid w-full grid-cols-2 gap-2 sm:flex sm:w-auto">
            {(['harcama', 'teslim'] as const).map((k) => {
              const Icon = MOVE_ICON[k];
              return (
                <Button key={k} size="sm" wrap icon={<Icon className="size-4" />} className={ADD_BTN} onClick={() => onAdd(k)}>
                  {t(`kasa.hareket.ekle.${k}`)}
                </Button>
              );
            })}
          </div>
        )}
      </div>
      {movements.length > 0 ? (
        <MovementList movements={movements} className="border-t border-[var(--admin-divider)]" rowClassName="px-3" />
      ) : (
        <p className="border-t border-[var(--admin-divider)] px-3 py-3 text-sm text-muted">{t('kasa.ozet.hareketYok')}</p>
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
  mobilTurler,
}: {
  summary: ZSummary | null;
  closedAt: number | null;
  lafmaliyet: boolean;
  counted: number | null;
  keep: number | null;
  handover: CloseHandover | null;
  /** Mağazada mobil para türleri (kimlik): karolar net satışı tamamlar, önceki gün iadesi ayrı. Kafede verilmez */
  mobilTurler?: string[];
}) {
  const t = useT();
  const karolar = summary && mobilTurler ? odemeKarolari(summary, mobilTurler) : null;
  const iade = karolar ? (summary?.oncekiGunIadeleri?.total ?? 0) : 0;
  const diff = summary?.cashDiff ?? null;
  const uncounted = counted == null;
  return (
    <section aria-label={t('kasa.ozet.baslik')} className="rounded-[var(--r-card)] bg-surface-2 px-4 py-3">
      <div className="flex items-start gap-3">
        <span aria-hidden="true" className="mt-0.5 grid size-9 shrink-0 place-items-center rounded-[var(--r-tile)] bg-[var(--k-mint-soft)] text-[var(--k-mint-ink)]">
          <CircleCheck className="size-4.5" />
        </span>
        <div className="min-w-0">
          <p className="text-sm font-semibold text-ink">
            {t('kasa.ozet.kaydedildi')}
            {closedAt ? ` · ${fmtTime(closedAt)}` : ''}
          </p>
          <p className="text-pretty text-xs leading-5 text-muted">
            {summary ? (
              <>
                {t('kasa.ozet.zMetni')} <Terim ad="z raporu">{t('kasa.ozet.zRaporunda')}</Terim>.{lafmaliyet ? ` ${t('kasa.ozet.panele')}` : ''}
              </>
            ) : uncounted
                ? t('kasa.ozet.sayimYok')
                : t('kasa.ozet.sayimKor')}
          </p>
        </div>
      </div>
      <dl className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-3">
        {summary ? (
          <>
            <Tile label={t('kasa.z.netCiro')} value={tl(summary.netSales)} />
            <Tile label={t('kasa.z.nakit')} value={tl(summary.byZField.cash)} />
            <Tile label={t('kasa.z.kart')} value={tl(summary.byZField.card)} />
            {karolar?.mobil.map((m) => <Tile key={m.id} label={m.ad} value={tl(m.tutar)} />)}
            {!!karolar?.diger && <Tile label={t('kasa.z.diger')} value={tl(karolar.diger)} />}
            {iade > 0 && <Tile label={t('iade.z.baslik')} value={`-${tl(iade)}`} />}
            <Tile label={t('kasa.z.kasaFarki')} value={diff == null ? t('kasa.z.sayilmadi') : diff === 0 ? t('kasa.ozet.tuttu') : signedTL(diff)} tone={diff == null ? undefined : diff === 0 ? 'ok' : 'bad'} />
          </>
        ) : (
          <Tile label={t('kasa.ozet.sayilan')} value={uncounted ? t('kasa.z.sayilmadi') : tl(counted)} />
        )}
        {handover && <Tile label={t('kasa.ozet.teslimNakit')} value={tl(handover.amount)} note={t('kasa.hareket.kime', { ad: recipientShown(handover.to, t) })} />}
        <Tile label={t('kasa.ozet.devreden')} value={keep == null ? t('kasa.z.sayilmadi') : tl(keep)} note={t('kasa.ozet.yarinAcilis')} />
      </dl>
      {summary && (summary.handedOverBy ?? []).length > 0 && <HandoverList rows={summary.handedOverBy ?? []} />}
    </section>
  );
}

/** Teslimin kime gittiği: alıcı başına tek satır (alıcısız eski teslim "Belirtilmemiş") */
function HandoverList({ rows }: { rows: { userId: string | null; name: string; count: number; amount: number }[] }) {
  const t = useT();
  return (
    <div className="mt-2 rounded-[var(--r-tile)] bg-surface px-3 py-2">
      <p className="text-xs font-medium text-muted">{t('kasa.ozet.teslimEdilen')}</p>
      <ul className="mt-1 space-y-1 text-sm">
        {rows.map((r) => (
          <li key={r.userId ?? `ad:${r.name}`} className="flex justify-between gap-3">
            <span className="min-w-0 truncate text-ink-2">
              {t('kasa.teslim.kime')}: <span className="font-medium text-ink">{recipientShown(r.name, t)}</span>
              {r.count > 1 ? <span className="text-muted"> · {t('kasa.z.teslimSayisi', { sayi: r.count })}</span> : null}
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
