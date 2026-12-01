import { Check, History, X } from 'lucide-react';
import type { DonusDenetimi, Sabitleme, SurumKaydi } from '@shared/surum-donusu';
import { fmtDateTime } from '@shared/time';
import { Button } from '@/components/ui/Button';
import { promptDialog } from '@/components/ui/Confirm';
import { cn } from '@/lib/cn';

/** Listedeki sürüm ve bu kasa için denetimleri (kasada /admin/guncelleme/surumler, Uzaktan'da KontrolPaneli.surum) */
export type SurumSecenegi = SurumKaydi & { denetimler: DonusDenetimi[]; engel: string | null; kurulu: boolean };

const tarih = (iso: string) => (Number.isNaN(Date.parse(iso)) ? '' : fmtDateTime(Date.parse(iso)));

/** Denetimlerin satırları: geçti (onay) ya da geçmedi (çarpı ve nedeni) */
export function DenetimListesi({ denetimler }: { denetimler: DonusDenetimi[] }) {
  return (
    <ul className="grid gap-1.5">
      {denetimler.map((d) => (
        <li key={d.kod} className="flex items-start gap-2 text-[13px] leading-5">
          {d.tamam ? <Check aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-[var(--admin-success)]" /> : <X aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-[var(--admin-danger)]" />}
          <span className="min-w-0">
            <span className="font-medium text-ink">{d.ad}</span>
            <span className="sr-only">{d.tamam ? ': geçti' : ': geçmedi'}</span>
            <span className="text-muted"> · {d.mesaj}</span>
          </span>
        </li>
      ))}
    </ul>
  );
}

/**
 * Önceki sürüme dönüşün onayı: hangi kasa, hangi sürüm, denetimler; neden zorunlu. Vazgeçilirse null
 */
export function donusOnayi(s: SurumSecenegi, kasa: string): Promise<string | null> {
  return promptDialog({
    title: `${s.surum} sürümüne dönülsün mü`,
    body: (
      <div className="grid gap-3">
        <p className="text-pretty">
          {kasa}: {s.surum} ({tarih(s.tarih)}) kurulur. Önce veritabanının yedeği alınır; AsilPOS bir dakika kadar kapanıp bu sürümle açılır ve sürüm sabitlenir
          (otomatik güncelleme bu sürümde kalır, “Sabitlemeyi kaldır” ile açılır).
        </p>
        <DenetimListesi denetimler={s.denetimler} />
      </div>
    ),
    label: 'Neden',
    placeholder: 'Ör. yeni sürümde fiş yazdırma sorunu',
    required: 'Dönüşün nedenini yazın',
    maxLength: 200,
    confirmLabel: 'Önceki sürüme dön',
    tone: 'danger',
  });
}

/**
 * Kanalın son sürümleri: kurulu olan ve yeniler düğmesiz; dönülebilen "Bu sürüme dön", dönülemeyen nedeniyle (dokunmatikte
 * ipucu görünmez: neden yazıyla)
 */
export function SurumSecimi({ surumler, onDon, kapali, bekleyen }: { surumler: SurumSecenegi[]; onDon: (s: SurumSecenegi) => void; kapali?: string | null; bekleyen?: number | null }) {
  if (!surumler.length) return <p className="text-[13px] leading-5 text-muted">Güncelleme kanalında listelenen sürüm yok</p>;
  return (
    <ul className="divide-y divide-[var(--admin-divider)]">
      {surumler.map((s) => {
        const neden = kapali ?? s.engel;
        const eski = s.denetimler.find((d) => d.kod === 'surum')?.tamam ?? false;
        return (
          <li key={s.build} className="grid gap-1.5 py-3 first:pt-0 last:pb-0">
            <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
              <span className="min-w-0 flex-[1_1_12rem]">
                <span className="font-semibold text-ink">{s.surum}</span>
                <span className="text-[13px] text-muted"> · {tarih(s.tarih)}</span>
                {s.kurulu && <span className="text-[13px] font-medium text-[var(--admin-success)]"> · kurulu</span>}
                {bekleyen === s.build && <span className="text-[13px] font-medium text-[var(--admin-info)]"> · dönülüyor</span>}
              </span>
              {eski && (
                <Button size="sm" variant="secondary" icon={<History className="size-4" />} disabled={!!neden || bekleyen != null} title={neden ?? undefined} onClick={() => onDon(s)}>
                  Bu sürüme dön
                </Button>
              )}
            </div>
            {s.not && <p className="text-pretty text-[13px] leading-5 text-ink-2">{s.not}</p>}
            {s.ozet.length > 0 && (
              <ul className="list-disc pl-5 text-[13px] leading-5 text-muted">
                {s.ozet.slice(0, 3).map((m) => (
                  <li key={m} className="text-pretty">
                    {m}
                  </li>
                ))}
              </ul>
            )}
            {eski && neden && <p className={cn('text-pretty text-xs leading-4 text-muted')}>Dönülemez: {neden}</p>}
          </li>
        );
      })}
    </ul>
  );
}

/** Sabitlemenin açıklaması (kasa ve Uzaktan): ne, kim, ne zaman, neden */
export function sabitAciklamasi(s: Sabitleme, donuldu?: boolean): string {
  const ne = s.donus ? (donuldu === false ? `${s.surum || s.build} sürümüne dönülüyor` : `${s.surum || s.build} sürümüne dönüldü`) : `Sabit sürüm: ${s.surum || s.build}`;
  return `${ne} (${[s.kim, fmtDateTime(s.at)].filter(Boolean).join(', ')})${s.neden ? `. Neden: ${s.neden}` : ''}. Otomatik güncelleme bu sürümde kalır`;
}
