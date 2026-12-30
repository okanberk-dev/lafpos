import { type QueryClient, useQuery, useQueryClient } from '@tanstack/react-query';
import { OctagonAlert } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useLocation, useNavigate } from 'react-router';
import { tl } from '@shared/money';
import type { SubeProfili } from '@shared/profil';
import { kapiAcik } from '@shared/profil-ekranlari';
import type { BootstrapDTO, ParaUyarisiDTO } from '@shared/types';
import { kodEki, uyariAnahtari } from '@shared/uyari-kodlari';
import { errorMessage, get, post } from '@/lib/api';
import { withApproval } from '@/lib/approval';
import { useCan } from '@/lib/auth';
import { useBoot, useBootQuery } from '@/lib/boot';
import { cn } from '@/lib/cn';
import { useDilDegeri } from '@/lib/dil';
import { onLive } from '@/lib/live';
import { useProfil } from '@/lib/profilKapisi';
import { useMagazaT } from '@/lib/magaza-dili';
import { REMOTE } from '@/lib/remote';
import { sonUyariEkle } from '@/lib/son-uyarilar';
import { toast } from '@/lib/toast';
import { confirmLeave } from '@/lib/unsavedGuard';
import { Button } from './ui/Button';
import { confirmDialog } from './ui/Confirm';
import { Modal } from './ui/Modal';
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

/**
 * Uyarılar bu kasada sorulur mu: yazarkasa özelliği kapalı şubede uç kapalıdır (403), hiç sorulmaz. Özellik kapanmadan önce
 * açılmış uyarı para demektir, sessizce kaybolmaz: kasa bunu açılış verisinde söyler (`okc.paraUyarisi`), kapatılana dek sorulur
 */
export const paraUyarisiSorulur = (profil: SubeProfili | null, okc: Pick<BootstrapDTO['integrations']['okc'], 'paraUyarisi'> | undefined): boolean => kapiAcik('yazarkasa', profil) || !!okc?.paraUyarisi;

/** Parası cihazda kalan (K-301) hep önde, sonra en yeni */
const sirala = (l: ParaUyarisiDTO[]) => [...l].sort((a, b) => a.kod.localeCompare(b.kod) || b.at - a.at);

export function useParaUyarilari(): ParaUyarisiDTO[] {
  const profil = useProfil();
  const okc = useBootQuery().data?.integrations.okc;
  const q = useQuery({ queryKey: ANAHTAR, queryFn: () => get<ParaUyarisiDTO[]>('/okc/para-uyarilari'), enabled: !REMOTE && !!okc && paraUyarisiSorulur(profil, okc), staleTime: Infinity, refetchOnWindowFocus: false });
  return q.data ?? [];
}

/** Olayın kendisi uyarıyı gösterir: liste o anda okunamasa da (kasanın diski dolu, istek düştü) kutu görünür */
function olaydanEkle(qc: QueryClient, e: Parameters<Parameters<typeof onLive>[0]>[0]) {
  if (e.topic !== 'okc' || !e.orderId || (e.kod !== 'K-301' && e.kod !== 'K-302')) return;
  const { orderId, kod } = e;
  qc.setQueryData<ParaUyarisiDTO[]>(ANAHTAR, (eski = []) =>
    eski.some((u) => u.orderId === orderId && u.kod === kod) ? eski : sirala([{ id: `olay:${orderId}`, orderId, no: e.no ?? null, kod, at: Date.now(), tutar: e.tutar ?? null, islenecek: e.islenecek ?? null, kapali: !!e.kapali, ...(e.geri ? { geri: true } : {}), kayit: e.kayit ?? null }, ...eski]),
  );
  sonUyariEkle({ kod, kayit: e.kayit });
}

/** Kabuğun şeridi: ilk uyarı (K-301 önde); birden çoksa ötekilerin listesi düğmeyle açılır */
export function ParaUyarisiSeridi() {
  const qc = useQueryClient();
  const liste = useParaUyarilari();
  useEffect(() => onLive((e) => olaydanEkle(qc, e)), [qc]);
  const [hepsi, setHepsi] = useState(false);
  const t = useMagazaT();
  const ilk = liste[0];
  if (REMOTE || !ilk) return null;
  // Kısa ekranda (yatay telefon) uzun kutu sayfayı kapatmasın: kendi içinde kayar
  return (
    <div className="max-h-[45dvh] shrink-0 overflow-y-auto px-2.5 pt-2 md:p-0">
      <ParaUyarisiKutusu key={ilk.id} uyari={ilk} kalan={liste.length - 1} onHepsi={() => setHepsi(true)} />
      {hepsi && liste.length > 1 && (
        <Modal open onClose={() => setHepsi(false)} title={t('paraUyari.liste')}>
          <div className="space-y-3 p-5">
            {liste.map((u) => (
              <ParaUyarisiKutusu key={u.id} uyari={u} onGit={() => setHepsi(false)} />
            ))}
          </div>
        </Modal>
      )}
    </div>
  );
}

type K301 = Pick<ParaUyarisiDTO, 'kapali' | 'islenecek' | 'tutar' | 'geri'>;
/**
 * K-301'in hâli: tutar elle işlenecek (`kismi`: bir kısmı, kalanı geri verilir), adisyon kapandı ya da kalemleri başka yoldan
 * ödendi (`kapali`, `fazla`: para geri verilir); `geri`: geri verildi denmişti, adisyonda yeri açıldı, para bizde mi sorulur
 */
const k301Hali = (u: K301) => (u.geri ? 'geri' : u.kapali ? 'kapali' : u.islenecek === 0 ? 'fazla' : u.islenecek != null && u.tutar != null && u.islenecek < u.tutar ? 'kismi' : 'acik');
/** K-301'in cümlesi: uyarıyı kapatabilen kişiye ne yapacağı, öteki kişiye yöneticiyi çağırması söylenir */
export const k301Anahtari = (u: K301, yetkili: boolean) => {
  const hal = k301Hali(u);
  if (yetkili) return `paraUyari.${hal}Yetkili` as const;
  return `paraUyari.${hal === 'kismi' ? 'acik' : hal}Personel` as const;
};

/** Tek uyarı: ne oldu, ne yapılacak, kod; Adisyona git, Anladım, Kopyala. `yerinde`: adisyonun kendi penceresinde (gitme düğmesi yok) */
export function ParaUyarisiKutusu({ uyari: u, kalan = 0, onHepsi, onGit, yerinde = false, className }: { uyari: ParaUyarisiDTO; kalan?: number; onHepsi?: () => void; onGit?: () => void; yerinde?: boolean; className?: string }) {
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

  const tutar = u.tutar == null ? null : tl(u.tutar);
  // Yapılacak iş kişiye ve adisyonun hâline göre: açık adisyonda tutar elle işlenir, yeri kalmadıysa para geri verilir
  const hal = u.kod === 'K-301' ? k301Hali(u) : null;
  const tutarlar = { tutar: tutar ?? '', islenecek: tl(u.islenecek ?? u.tutar ?? 0), geri: tl((u.tutar ?? 0) - (u.islenecek ?? 0)) };
  const metin =
    u.kod === 'K-301'
      ? tutar == null
        ? t('uyariKod.K301.metin')
        : t(k301Anahtari(u, can('odeme.iade')), tutarlar)
      : tutar == null
        ? `${t('uyariKod.K302.baslik')}. ${t('uyariKod.K302.yap')}`
        : t(uyariAnahtari(u.kod, 'metin'), { tutar });

  /** `geri`: geri verildi denmiş paranın cevabı (döndü mü, bizde mi) */
  const kapat = async (geri?: boolean) => {
    // Para elle işlenecek mi, müşteriye mi dönüyor
    const elleIslenir = hal === 'geri' ? geri === false : hal === 'acik' || hal === 'kismi';
    if (hal && tutar != null) {
      const durum = hal === 'kismi' ? 'kismi' : elleIslenir ? 'acik' : 'kapali';
      if (!(await confirmDialog({ title: t('paraUyari.onay.baslik'), body: t(`paraUyari.onay.${durum}`, tutarlar), confirmLabel: t(elleIslenir ? 'paraUyari.onay.acikDugme' : 'paraUyari.onay.kapaliDugme'), tone: 'primary', focus: 'cancel' }))) return;
    }
    setBekle(true);
    try {
      // Kutuda yazan durum da gider: adisyon bu arada değiştiyse kasa uyarıyı kapatmaz, yeni yazı okunur
      const gorulen = hal ? { tutar: u.tutar, islenecek: u.islenecek, kapali: u.kapali } : undefined;
      const kalanlar = await withApproval((pin) => post<ParaUyarisiDTO[]>(`/okc/para-uyarilari/${u.id}/onay`, { approverPin: pin, gorulen, geri }));
      if (!kalanlar) return;
      qc.setQueryData(ANAHTAR, kalanlar);
      void qc.invalidateQueries({ queryKey: ['okc', u.orderId] });
      // Geri verilen paranın cevabı verildi, işlenecek başka tutar var: kutu onun için durur
      if (kalanlar.some((x) => x.id === u.id)) return;
      toast.info(elleIslenir && u.tutar != null ? t('paraUyari.kapandi', { tutar: tl(u.islenecek ?? u.tutar) }) : t('paraUyari.kapandiSade'));
    } catch (e) {
      void qc.invalidateQueries({ queryKey: ANAHTAR });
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
            {metin}{' '}
            <span className="whitespace-nowrap text-ink-2">{kodEki(dil, u.kod, u.kayit)}</span>
          </p>
          <div className="flex shrink-0 flex-wrap items-center gap-2 max-sm:-ml-9">
            {kalan > 0 && (
              <Button size="sm" variant="secondary" className="tabular" onClick={onHepsi}>
                {t('paraUyari.dahaVar', { n: kalan })}
              </Button>
            )}
            {gidilir && (
              <Button size="sm" variant="secondary" onClick={() => void confirmLeave().then((ok) => {
                  if (!ok) return;
                  onGit?.();
                  void navigate(adres);
                })}>
                {t('paraUyari.git')}
              </Button>
            )}
            <Button size="sm" variant="secondary" onClick={() => void kopya.kopyala()}>
              {t(kopya.durum === 'alindi' ? 'uyariKod.kopyalandi' : 'uyariKod.kopyala')}
            </Button>
            {kapatilir &&
              (hal === 'geri' ? (
                // Cevabı yalnız yetkili bilir: öteki kişiye "yöneticiyi çağırın" yazar, düğmeler yetkili PIN'i ister
                <>
                  <Button size="sm" variant="secondary" disabled={bekle} onClick={() => void kapat(true)}>
                    {t('paraUyari.geriVerildi')}
                  </Button>
                  <Button size="sm" variant="secondary" disabled={bekle} onClick={() => void kapat(false)}>
                    {t('paraUyari.paraBizde')}
                  </Button>
                </>
              ) : (
                <Button size="sm" variant="secondary" loading={bekle} onClick={() => void kapat()}>
                  {t('paraUyari.anladim')}
                </Button>
              ))}
          </div>
        </div>
      </div>
      {kopya.durum === 'kutu' && <KopyaKutusu metin={kopya.metin} satir={5} className="mt-2" />}
    </div>
  );
}
