import { useQuery } from '@tanstack/react-query';
import { Bug, Copy } from 'lucide-react';
import { tr } from '@shared/dil';
import { Badge, Card, CARD, EmptyState, PageHeader } from '@/components/admin/ui';
import { Button } from '@/components/ui/Button';
import { KodSatiri } from '@/components/ui/Kopyala';
import { ErrorState, ListSkeleton } from '@/components/ui/misc';
import { get } from '@/lib/api';
import { copyText } from '@/lib/clipboard';
import { type Ceviri, type DilAnahtari, parcala, useDilDegeri, useT } from '@/lib/dil';
import { type BaglantiDurumu, hataKaydiMetni, type HataSatiri, satirKodu, surumSatiri } from '@/lib/hata-kaydi-metin';
import { tarihSaat } from '@/lib/rapor-bicim';
import { toast } from '@/lib/toast';
import { ekranBilgisi } from '@/lib/uyari-baglami';

/**
 * Kasanın kendi yazdığı sabit sözler (server/index.ts, src/lib/hata-kaydi.ts) ekranın dilinde; hatanın kendi iletisi ve yolu
 * (veri) olduğu gibi. Kopyalanan destek metni değişmez
 */
const SABIT_SOZLER = ['hataKaydi.soz.sozReddi', 'hataKaydi.soz.yakalanmamis', 'hataKaydi.soz.sozReddiEkran', 'hataKaydi.soz.bilinmeyen'] as const satisfies readonly DilAnahtari[];
const sabitSoz = (t: Ceviri, metin: string): string => {
  const anahtar = SABIT_SOZLER.find((k) => tr[k] === metin);
  return anahtar ? t(anahtar) : metin;
};

/**
 * Yönetim › Hata kaydı (HK1; server/lib/hata-kaydi.ts): kasanın beklenmeyen hataları, en yeni üstte, son 100. Destekle
 * paylaşmak için "Kopyala": kayıt yokken de kasanın sürümünü ve bağlantı durumunu verir; satırdaki yalnız o hatanın kodunu.
 * Kayıtta istek gövdesi, PIN ve anahtar yok; uzun gizli görünen değerler maskelenmiş. Ekran ekranın dilinde (KS37; sözlükte
 * `hataKaydi.`); hatanın iletisi ve yığını kaydın kendisi
 */
export default function HataKaydiAdmin() {
  const t = useT();
  const dil = useDilDegeri();
  const q = useQuery({
    queryKey: ['admin', 'hata-kaydi'],
    queryFn: () => get<{ satirlar: HataSatiri[]; son24: number; kasa?: { surum: string | null; build: number | null; commit: string | null } }>('/admin/hata-kaydi'),
    refetchInterval: 60_000,
  });
  // Yönetim kabuğunun okuduğu durumun aynısı (aynı anahtar): kopyalarken istek gitmez
  const durum = useQuery({ queryKey: ['sync', 'status'], queryFn: () => get<BaglantiDurumu>('/sync/status'), staleTime: 60_000 });
  const satirlar = q.data?.satirlar ?? [];
  const kopyala = async () => {
    const { sube, surum, commit } = ekranBilgisi();
    const metin = hataKaydiMetni({ satirlar, kasa: q.data?.kasa ? surumSatiri(q.data.kasa) : null, ekran: surumSatiri({ surum, commit }), sube, durum: durum.data, now: Date.now() });
    if (await copyText(metin, t('ui.kopyalanamadi'))) toast.ok(t('hataKaydi.kopyalandi'));
  };
  return (
    <div className="space-y-4">
      <PageHeader
        title={t('hataKaydi.baslik')}
        description={t('hataKaydi.aciklama')}
        actions={
          <Button icon={<Copy className="size-4" />} onClick={() => void kopyala()}>
            {t('hataKaydi.kopyala')}
          </Button>
        }
      />
      {q.isPending ? (
        <div className={CARD}>
          <ListSkeleton rows={5} className="p-0" />
        </div>
      ) : q.isError ? (
        <ErrorState className={CARD} title={t('hataKaydi.alinamadi')} error={q.error} onRetry={() => void q.refetch()} retrying={q.isFetching} />
      ) : satirlar.length === 0 ? (
        <EmptyState icon={<Bug />} title={t('hataKaydi.bos')}>
          {t('hataKaydi.bosNot')}
        </EmptyState>
      ) : (
        <Card title={t('hataKaydi.sonKayit', { sayi: satirlar.length })} subtitle={t('hataKaydi.son24', { sayi: q.data!.son24 })} flush>
          <ul className="divide-y divide-[var(--admin-divider)]">
            {satirlar.map((s) => (
              <li key={s.id} className="px-5 py-3">
                <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-[var(--admin-text-mute)]">
                  <span className="tabular-nums">{tarihSaat(s.sonAt, dil)}</span>
                  <Badge tone={s.kaynak === 'ekran' ? 'info' : 'warning'}>{t(`hataKaydi.kaynak.${s.kaynak}`)}</Badge>
                  {s.sayi > 1 && <Badge>{parcala(t('hataKaydi.kez'), { sayi: s.sayi })}</Badge>}
                  {s.yer && <span className="min-w-0 [overflow-wrap:anywhere]">{sabitSoz(t, s.yer)}</span>}
                </div>
                <p className="mt-1 text-sm font-medium text-[var(--admin-text)] [overflow-wrap:anywhere]">{sabitSoz(t, s.ileti)}</p>
                {s.ayrinti && (
                  <details className="mt-1">
                    <summary className="flex min-h-11 cursor-pointer items-center text-xs text-[var(--admin-text-soft)]">{t('hataKaydi.ayrinti')}</summary>
                    <pre className="mt-1 overflow-x-auto whitespace-pre-wrap text-[11px] leading-4 text-[var(--admin-text-mute)] [overflow-wrap:anywhere]">{s.ayrinti}</pre>
                  </details>
                )}
                <KodSatiri uyari={{ ...satirKodu(s), kayit: s.id, at: s.sonAt, yol: s.kaynak === 'ekran' ? s.yer : null, gecmis: 'baska' }} className="mt-1" />
              </li>
            ))}
          </ul>
        </Card>
      )}
    </div>
  );
}
