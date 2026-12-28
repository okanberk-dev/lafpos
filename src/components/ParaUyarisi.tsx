import { type QueryClient, useQuery, useQueryClient } from '@tanstack/react-query';
import { OctagonAlert } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useLocation, useNavigate } from 'react-router';
import { tl } from '@shared/money';
import type { ParaUyarisiDTO } from '@shared/types';
import { kodEki, uyariAnahtari } from '@shared/uyari-kodlari';
import { errorMessage, get, post } from '@/lib/api';
import { withApproval } from '@/lib/approval';
import { useCan } from '@/lib/auth';
import { useBoot } from '@/lib/boot';
import { cn } from '@/lib/cn';
import { useDilDegeri } from '@/lib/dil';
import { onLive } from '@/lib/live';
import { useMagazaT } from '@/lib/magaza-dili';
import { REMOTE } from '@/lib/remote';
import { sonUyariEkle } from '@/lib/son-uyarilar';
import { toast } from '@/lib/toast';
import { confirmLeave } from '@/lib/unsavedGuard';
import { Button } from './ui/Button';
import { KopyaKutusu, useKopyala } from './ui/Kopyala';

/**
 * Yazarkasanın para uyarıları (28 Aralık 2026; server/okc/para-uyarisi.ts): cihaz parayı aldı ama ödeme adisyona yazılamadı
 * (K-301) ya da cihaz fişi eksik ödemeyle kapattı (K-302). Kutu uygulamanın her ekranında durur, kendiliğinden gitmez:
 * yetkili "Anladım" deyince ya da sonuç belli olunca (fiş iptal edildi, kalan alındı) kalkar. Uyarı kasada saklanır; sayfa
 * ve kasa programı yeniden açılınca yine görünür. Müşterinin gördüğü ekranlarda yoktur.
 *
 * Yoklanmaz: ekran açılınca, yazarkasa olayı gelince ve canlı bağlantı yeniden kurulunca okunur (kasanın kendi sunucusu)
 */
const ANAHTAR = ['okc', 'para-uyarilari'] as const;

export function useParaUyarilari(): ParaUyarisiDTO[] {
  const q = useQuery({ queryKey: ANAHTAR, queryFn: () => get<ParaUyarisiDTO[]>('/okc/para-uyarilari'), enabled: !REMOTE, staleTime: Infinity, refetchOnWindowFocus: false });
  return q.data ?? [];
}

/** Olayın kendisi uyarıyı gösterir: liste o anda okunamasa da (kasanın diski dolu, istek düştü) kutu görünür */
function olaydanEkle(qc: QueryClient, e: Parameters<Parameters<typeof onLive>[0]>[0]) {
  if (e.topic !== 'okc' || !e.orderId || (e.kod !== 'K-301' && e.kod !== 'K-302')) return;
  const { orderId, kod } = e;
  qc.setQueryData<ParaUyarisiDTO[]>(ANAHTAR, (eski = []) =>
    eski.some((u) => u.orderId === orderId && u.kod === kod) ? eski : [{ id: `olay:${orderId}`, orderId, no: e.no ?? null, kod, at: Date.now(), tutar: null, kayit: e.kayit ?? null }, ...eski],
  );
  sonUyariEkle({ kod, kayit: e.kayit });
}

/** Kabuğun şeridi: en yeni uyarı, birden çoksa sayısı */
export function ParaUyarisiSeridi() {
  const qc = useQueryClient();
  const liste = useParaUyarilari();
  useEffect(() => onLive((e) => olaydanEkle(qc, e)), [qc]);
  const ilk = liste[0];
  if (REMOTE || !ilk) return null;
  // Kısa ekranda (yatay telefon) uzun kutu sayfayı kapatmasın: kendi içinde kayar
  return (
    <div className="max-h-[45dvh] shrink-0 overflow-y-auto px-2.5 pt-2 md:p-0">
      <ParaUyarisiKutusu key={ilk.id} uyari={ilk} kalan={liste.length - 1} />
    </div>
  );
}

/** Tek uyarı: ne oldu, ne yapılacak, kod; Adisyona git, Anladım, Kopyala. `yerinde`: adisyonun kendi penceresinde (gitme düğmesi yok) */
export function ParaUyarisiKutusu({ uyari: u, kalan = 0, yerinde = false, className }: { uyari: ParaUyarisiDTO; kalan?: number; yerinde?: boolean; className?: string }) {
  const t = useMagazaT();
  const dil = useDilDegeri();
  const qc = useQueryClient();
  const boot = useBoot();
  const can = useCan();
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const [bekle, setBekle] = useState(false);
  const saglayici = boot.integrations.okc.provider;
  const kopya = useKopyala({ kod: u.kod, kayit: u.kayit, at: u.at, adisyonNo: u.no, zNo: boot.day?.zNo, yazarkasa: saglayici === 'kapali' ? null : saglayici });
  const adres = `/adisyon/${u.orderId}`;
  const gidilir = !yerinde && pathname !== adres && (can('siparis.al') || can('odeme.al'));
  // Olaydan gelen satırın fişi henüz bilinmiyor: liste okununca kapatılabilir
  const kapatilir = !u.id.startsWith('olay:');

  const kapat = async () => {
    setBekle(true);
    try {
      const kalanlar = await withApproval((pin) => post<ParaUyarisiDTO[]>(`/okc/para-uyarilari/${u.id}/onay`, { approverPin: pin }));
      if (!kalanlar) return;
      qc.setQueryData(ANAHTAR, kalanlar);
      void qc.invalidateQueries({ queryKey: ['okc', u.orderId] });
      if (u.kod === 'K-301') toast.info(t('paraUyari.kapandi'));
    } catch (e) {
      toast.err(errorMessage(e));
    } finally {
      setBekle(false);
    }
  };

  return (
    <div role="alert" data-para-uyarisi={u.kod} className={cn('rounded-2xl border border-[var(--admin-danger)] bg-[var(--admin-danger-soft)] px-4 py-3 text-ink', className)}>
      <div className="flex items-start gap-3">
        <span aria-hidden="true" className="-ml-1 grid size-7 shrink-0 place-items-center rounded-full bg-surface text-[var(--admin-danger-ink)] shadow-[var(--shadow-control)]">
          <OctagonAlert className="size-4" />
        </span>
        <div className="flex min-w-0 flex-1 flex-col gap-x-4 gap-y-2 lg:flex-row lg:items-center">
          <p className="min-w-0 flex-1 text-sm font-medium leading-snug">
            {u.no != null && <span className="tabular font-bold">{t('paraUyari.adisyon', { no: u.no })}: </span>}
            {u.kod === 'K-302' && u.tutar == null ? `${t('uyariKod.K302.baslik')}. ${t('uyariKod.K302.yap')}` : t(uyariAnahtari(u.kod, 'metin'), u.tutar == null ? undefined : { tutar: tl(u.tutar) })}{' '}
            <span className="whitespace-nowrap text-ink-2">{kodEki(dil, u.kod, u.kayit)}</span>
            {kalan > 0 && <span className="tabular mt-0.5 block text-[13px] text-ink-2">{t('paraUyari.dahaVar', { n: kalan })}</span>}
          </p>
          <div className="flex shrink-0 flex-wrap items-center gap-2 max-sm:-ml-9">
            {gidilir && (
              <Button size="sm" variant="secondary" onClick={() => void confirmLeave().then((ok) => ok && navigate(adres))}>
                {t('paraUyari.git')}
              </Button>
            )}
            <Button size="sm" variant="secondary" onClick={() => void kopya.kopyala()}>
              {t(kopya.durum === 'alindi' ? 'uyariKod.kopyalandi' : 'uyariKod.kopyala')}
            </Button>
            {kapatilir && (
              <Button size="sm" variant="secondary" loading={bekle} onClick={() => void kapat()}>
                {t('paraUyari.anladim')}
              </Button>
            )}
          </div>
        </div>
      </div>
      {kopya.durum === 'kutu' && <KopyaKutusu metin={kopya.metin} satir={5} className="mt-2" />}
    </div>
  );
}
