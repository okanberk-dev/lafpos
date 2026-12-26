import { Check, History, Pin, X } from 'lucide-react';
import type { DonusDenetimi, Sabitleme, SurumKaydi } from '@shared/surum-donusu';
import { Button } from '@/components/ui/Button';
import { confirmDialog, promptDialog } from '@/components/ui/Confirm';
import { Terim } from '@/components/ui/Terim';
import { cn } from '@/lib/cn';
import { cevir, type Degerler, type Dil, type DilAnahtari, etkinDil } from '@shared/dil';
import { parcala, useDilDegeri, useT } from '@/lib/dil';
import { tarihSaat } from '@/lib/rapor-bicim';
import { kisiSozu, sunucuMetni } from '@/lib/sunucu-metni';

/**
 * Listedeki sürüm ve bu kasa için denetimleri (kasada /admin/guncelleme/surumler, Uzaktan'da KontrolPaneli.surum).
 * `kalEngel`: "Bu sürümde kalsın"ın nedeni (shared/surum-donusu.ts kalmaEngeli); eski sunucu göndermez
 */
export type SurumSecenegi = SurumKaydi & { denetimler: DonusDenetimi[]; engel: string | null; kurulu: boolean; kalEngel?: string | null };

const tarih = (iso: string, dil: Dil) => (Number.isNaN(Date.parse(iso)) ? '' : tarihSaat(Date.parse(iso), dil));

/** Denetimlerin satırları: geçti (onay) ya da geçmedi (çarpı ve nedeni); sunucunun adı ve iletisi ekranın dilinde (KS37) */
export function DenetimListesi({ denetimler }: { denetimler: DonusDenetimi[] }) {
  const tt = useT();
  const dil = useDilDegeri();
  return (
    <ul className="grid gap-1.5">
      {denetimler.map((d) => (
        <li key={d.kod} className="flex items-start gap-2 text-[13px] leading-5">
          {d.tamam ? <Check aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-[var(--admin-success)]" /> : <X aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-[var(--admin-danger)]" />}
          <span className="min-w-0">
            <span className="font-medium text-ink">{sunucuMetni(dil, d.ad)}</span>
            <span className="sr-only">{d.tamam ? tt('surumSecimi.gecti') : tt('surumSecimi.gecmedi')}</span>
            <span className="text-muted"> · {sunucuMetni(dil, d.mesaj)}</span>
          </span>
        </li>
      ))}
    </ul>
  );
}

/**
 * Önceki sürüme dönüşün onayı: hangi kasa, hangi sürüm, denetimler; neden zorunlu. Vazgeçilirse null. Metinler `dil`de
 * (KS34; verilmezse ekranın dili; AsilPOS Uzaktan Türkçe verir: S-08). Denetimlerin adı ve iletisi sunucunun; bilinenler
 * o dilde (KS37)
 */
export function donusOnayi(s: SurumSecenegi, kasa: string, dil: Dil = etkinDil()): Promise<string | null> {
  const t = (k: DilAnahtari, d?: Degerler) => cevir(dil, k, d);
  return promptDialog({
    title: t('surumSecimi.donusBaslik', { surum: s.surum }),
    body: (
      <div className="grid gap-3">
        <p className="text-pretty">{t('surumSecimi.donusNot', { kasa, surum: s.surum, tarih: tarih(s.tarih, dil) })}</p>
        <DenetimListesi denetimler={s.denetimler} />
      </div>
    ),
    label: t('surumSecimi.neden'),
    placeholder: t('surumSecimi.nedenOrnek'),
    required: t('surumSecimi.nedenGerekli'),
    maxLength: 200,
    confirmLabel: t('surumSecimi.donusOnay'),
    tone: 'danger',
    ...(dil !== etkinDil() ? { dil } : {}),
  });
}

/**
 * "Bu sürümde kalsın"ın onayı (kurulu ya da daha yeni sürüm): sürüm sabitlenir; daha yenisine kasa gün kapalıyken geçer
 * (beklemek istemezseniz "Şimdi güncelle"; gün açıkken asla). Vazgeçilirse false
 */
export function kalmaOnayi(s: SurumSecenegi, kasa: string, dil: Dil = etkinDil()): Promise<boolean> {
  const t = (k: DilAnahtari, d?: Degerler) => cevir(dil, k, d);
  return confirmDialog({
    title: t('surumSecimi.kalBaslik', { surum: s.surum }),
    body: s.kurulu ? t('surumSecimi.kalKuruluNot', { kasa, surum: s.surum }) : t('surumSecimi.kalYeniNot', { kasa, surum: s.surum, tarih: tarih(s.tarih, dil) }),
    confirmLabel: t('surumSecimi.kal'),
    tone: 'primary',
    ...(dil !== etkinDil() ? { dil } : {}),
  });
}

/**
 * Kanalın son sürümleri (en çok 10; en yenisi üstte, "son sürüm"): eski sürümde "Bu sürüme dön" (dönüş: denetimler, yedek,
 * sabitleme), kurulu ve daha yeni sürümde "Bu sürümde kalsın" (`onKal` verildiyse: sabitleme; yenisine gün kapalıyken
 * geçilir). Kapalı düğmenin nedeni yazıyla (dokunmatikte ipucu görünmez). Kasanın ekranı, AsilPOS Uzaktan'ın Kasa sekmesi
 * ve Merkez'in dükkân penceresi aynı listeyi kullanır
 */
export function SurumSecimi({
  surumler,
  onDon,
  kapali,
  bekleyen,
  onKal,
  kalKapali,
  sabitBuild,
}: {
  surumler: SurumSecenegi[];
  onDon: (s: SurumSecenegi) => void;
  kapali?: string | null;
  bekleyen?: number | null;
  /** "Bu sürümde kalsın"; verilmezse (kasa bu işlemi bilmiyor) düğme yok */
  onKal?: (s: SurumSecenegi) => void;
  kalKapali?: string | null;
  /** Sabitlenen derleme: o satırda düğme yerine "seçili" */
  sabitBuild?: number | null;
}) {
  const tt = useT();
  const dil = useDilDegeri();
  // Sürümün notu ve özeti CHANGELOG'dan Türkçe gelir, çevrilmez: başka dilde satırda yalnız sürüm ve tarih durur
  const turkce = dil === 'tr';
  // Terimin balonu Türkçe sözlükten: başka dilde düz metin
  if (!surumler.length)
    return (
      <p className="text-[13px] leading-5 text-muted">
        {parcala(tt('surumSecimi.yok'), { kanal: turkce ? <Terim ad="güncelleme kanalı">{tt('surumSecimi.yokKanal')}</Terim> : tt('surumSecimi.yokKanal') })}
      </p>
    );
  return (
    <ul className="divide-y divide-[var(--admin-divider)]">
      {surumler.map((s, i) => {
        // Sunucunun nedeni ekranın dilinde (KS37; src/lib/sunucu-metni.ts)
        const neden = kapali ?? sunucuMetni(dil, s.engel);
        const eski = s.denetimler.find((d) => d.kod === 'surum')?.tamam ?? false;
        const secili = sabitBuild != null && sabitBuild === s.build;
        const kal = !!onKal && !eski && !secili;
        const kalEngel = sunucuMetni(dil, s.kalEngel) ?? null;
        const kalNeden = kalKapali ?? kalEngel;
        return (
          <li key={s.build} className="grid gap-1.5 py-3 first:pt-0 last:pb-0">
            <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
              <span className="min-w-0 flex-[1_1_12rem]">
                <span className="font-semibold text-ink">{s.surum}</span>
                <span className="text-[13px] text-muted"> · {tarih(s.tarih, dil)}</span>
                {i === 0 && <span className="text-[13px] text-muted">{tt('surumSecimi.sonSurum')}</span>}
                {s.kurulu && <span className="text-[13px] font-medium text-[var(--admin-success)]">{tt('surumSecimi.kurulu')}</span>}
                {secili && <span className="text-[13px] font-medium text-[var(--admin-warning)]">{tt('surumSecimi.secili')}</span>}
                {bekleyen === s.build && <span className="text-[13px] font-medium text-[var(--admin-info)]">{tt('surumSecimi.donuluyor')}</span>}
              </span>
              {eski && (
                <Button size="sm" variant="secondary" icon={<History className="size-4" />} disabled={!!neden || bekleyen != null} title={neden ?? undefined} onClick={() => onDon(s)}>
                  {tt('surumSecimi.don')}
                </Button>
              )}
              {kal && (
                <Button size="sm" variant="secondary" icon={<Pin className="size-4" />} disabled={!!kalNeden || bekleyen != null} title={kalNeden ?? undefined} onClick={() => onKal(s)}>
                  {tt('surumSecimi.kal')}
                </Button>
              )}
            </div>
            {turkce && s.not && <p className="text-pretty text-[13px] leading-5 text-ink-2">{s.not}</p>}
            {turkce && s.ozet.length > 0 && (
              <ul className="list-disc pl-5 text-[13px] leading-5 text-muted">
                {s.ozet.slice(0, 3).map((m) => (
                  <li key={m} className="text-pretty">
                    {m}
                  </li>
                ))}
              </ul>
            )}
            {eski && neden && <p className={cn('text-pretty text-xs leading-4 text-muted')}>{parcala(tt('surumSecimi.donulemez'), { neden })}</p>}
            {kal && kalEngel && <p className="text-pretty text-xs leading-4 text-muted">{parcala(tt('surumSecimi.secilemez'), { neden: kalEngel })}</p>}
          </li>
        );
      })}
    </ul>
  );
}

/**
 * Sabitlemenin açıklaması (kasa ve Uzaktan): ne, kim, ne zaman, neden. `kuruluBuild` sabitlenen derlemeden eskiyse
 * ("Bu sürümde kalsın" daha yeni bir sürümü seçti) kasanın o sürüme gün kapalıyken geçeceği yazılır
 */
export function sabitAciklamasi(s: Sabitleme, donuldu?: boolean, kuruluBuild?: number | null, dil: Dil = etkinDil()): string {
  const t = (k: DilAnahtari, d?: Degerler) => cevir(dil, k, d);
  const ileri = !s.donus && kuruluBuild != null && s.build > kuruluBuild;
  const surum = s.surum || s.build;
  const ne = s.donus ? (donuldu === false ? t('surumSecimi.sabit.donuluyor', { surum }) : t('surumSecimi.sabit.donuldu', { surum })) : ileri ? t('surumSecimi.sabit.secilen', { surum }) : t('surumSecimi.sabit.sabit', { surum });
  const sonu = ileri ? t('surumSecimi.sabit.ileriSonu') : t('surumSecimi.sabit.sonu');
  return `${ne} (${[kisiSozu(dil, s.kim) ?? s.kim, tarihSaat(s.at, dil)].filter(Boolean).join(', ')})${s.neden ? t('surumSecimi.sabit.neden', { neden: s.neden }) : ''}. ${sonu}`;
}
