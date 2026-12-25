import { useQuery, useQueryClient } from '@tanstack/react-query';
import { History, Pin, PinOff, RefreshCw, RotateCw } from 'lucide-react';
import { useRef, useState } from 'react';
import { fmtDateLong } from '@shared/time';
import { Badge, Card, DefRow, type Tone } from '@/components/admin/ui';
import { Button } from '@/components/ui/Button';
import { confirmDialog } from '@/components/ui/Confirm';
import { Terim } from '@/components/ui/Terim';
import { ErrorState, Notice, Skeleton } from '@/components/ui/misc';
import { errorMessage, get, post } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { parcala, useDilDegeri } from '@/lib/dil';
import { tarihSaat } from '@/lib/rapor-bicim';
import { useMagazaT } from '@/lib/magaza-dili';
import { useKapi } from '@/lib/profilKapisi';
import type { Dil, DilAnahtari } from '@shared/dil';
import { surumEtiketi } from '@/lib/text';
import { toast } from '@/lib/toast';
import { licenseQuery } from '@/components/LicenseStrip';
import { sunucuMetni } from '@/lib/sunucu-metni';
import { lisansMetni } from '@/lib/lisans';
import type { Sabitleme } from '@shared/surum-donusu';
import { donusOnayi, kalmaOnayi, sabitAciklamasi, SurumSecimi, type SurumSecenegi } from '@/components/admin/SurumSecimi';

type UpdateState = 'guncel' | 'indiriliyor' | 'bekliyor' | 'kuruluyor' | 'geri-dondu' | 'hata' | 'kapali';
interface UpdateData {
  installed: { version: string; build: number | null; commit?: string | null };
  status: {
    durum: UpdateState;
    mesaj: string;
    yeni: { surum: string; build: number } | null;
    sonKontrol: string | null;
    sonBasariliKontrol: string | null;
    sonHata: { mesaj: string; at: string } | null;
    sonKurulum: string | null;
    sonIstek?: string | null;
    /** Güncelleme kurulumun kök dosyalarını ya da kısayollarını yenileyemedi */
    kurulumUyari?: string | null;
  } | null;
  /** "Şimdi güncelle" yalnız Windows kurulumunda (bekçinin güncelleyicisi) */
  canRequest?: boolean;
  /** Güncelleyicinin henüz almadığı istek */
  request?: { at: number; simdi: boolean } | null;
  dayOpen?: boolean;
  /** Sabitlenen sürüm (önceki sürüme dönüş ya da "Sürümü sabitle"); yoksa null. Eski sunucu göndermez */
  sabit?: Sabitleme | null;
}

/** Önceki sürüme dönüş: kanalın son sürümleri ve bu kasa için denetimler (sync/surum-donusu.ts donusSecenekleri) */
interface SurumlerData {
  surumler: SurumSecenegi[];
  kurulu: { version: string; build: number | null };
  sabit: Sabitleme | null;
  bekleyen: { build: number; surum: string } | null;
  gunAcik: boolean;
}

/** Durumun adı sözlükten (`label`: anahtar) */
const STATE: Record<UpdateState, { label: DilAnahtari; tone: Tone }> = {
  guncel: { label: 'ayarlar.surum.durum.guncel', tone: 'success' },
  indiriliyor: { label: 'ayarlar.surum.durum.indiriliyor', tone: 'info' },
  bekliyor: { label: 'ayarlar.surum.durum.bekliyor', tone: 'info' },
  kuruluyor: { label: 'ayarlar.surum.durum.kuruluyor', tone: 'info' },
  'geri-dondu': { label: 'ayarlar.surum.durum.geriDondu', tone: 'warning' },
  hata: { label: 'ayarlar.surum.durum.hata', tone: 'warning' },
  kapali: { label: 'ayarlar.surum.durum.kapali', tone: 'neutral' },
};

/** Derleme numarası HEAD commit'inin zamanıdır: sahibe tarih olarak okunur */
const buildDate = (build: number | null | undefined, dil: Dil) => (build ? tarihSaat(build * 1000, dil) : null);
const at = (iso: string | null | undefined, dil: Dil) => (iso && !Number.isNaN(Date.parse(iso)) ? tarihSaat(Date.parse(iso), dil) : null);

/** Güncelleyici bir şey yapıyor (istek bekliyor, indiriyor, kuruyor): kart sık yenilenir */
const working = (d: UpdateData | undefined) => !!d && (!!d.request || d.status?.durum === 'indiriliyor' || d.status?.durum === 'kuruluyor');

/**
 * Sürüm ve otomatik güncelleme (Yönetim › Ayarlar ve yedek). Güncellemeyi kafedeki bilgisayarın bekçisi yapar
 * (scripts/kasa/windows/kurulum/guncelle.mjs): yeni sürümü gün kapalıyken kendiliğinden kurar. "Şimdi güncelle" hemen
 * denetletir: gün kapalıysa varsa hemen kurulur; gün açıkken patron onaylarsa hemen (AsilPOS bir dakika kadar kapanır),
 * değilse gün sonunda. Kurulum bitince bu sayfa yeni sürümü görür ve yenilemeyi önerir. Git ile çalışan sunucuda durum
 * dosyası yoktur; kart yalnız sürümü söyler
 */
export function UpdateCard() {
  const t = useMagazaT();
  const masali = useKapi('masa');
  const dil = useDilDegeri();
  const qc = useQueryClient();
  const me = useAuth((s) => s.me);
  const q = useQuery({
    queryKey: ['admin', 'guncelleme'],
    queryFn: () => get<UpdateData>('/admin/guncelleme'),
    refetchInterval: (query) => (working(query.state.data) ? 3000 : 60_000),
    retry: 6,
  });
  const d = q.data;
  const st = d?.status;
  const state = st ? STATE[st.durum] : null;
  const [sending, setSending] = useState(false);
  // Sayfa açıldığında kurulu derleme: değişirse (güncelleme kuruldu) ekran eski koddadır, yenilenmeli
  const firstBuild = useRef<number | null | undefined>(undefined);
  if (firstBuild.current === undefined && d) firstBuild.current = d.installed.build;
  const updated = d && firstBuild.current != null && d.installed.build != null && d.installed.build !== firstBuild.current;
  // Merkez (dükkânlar, lisans): kapalıysa satır yok
  const lic = useQuery(licenseQuery).data;
  // Önceki sürüme dönüş ve sabitleme yalnız patron ve yöneticide; liste yalnız açılınca okunur (düzenli istek yok)
  const yonetir = me?.role === 'patron' || me?.role === 'mudur';
  const [listeAcik, setListeAcik] = useState(false);
  const liste = useQuery({ queryKey: ['admin', 'guncelleme', 'surumler'], queryFn: () => get<SurumlerData>('/admin/guncelleme/surumler'), enabled: listeAcik, retry: 1 });
  const [donuluyor, setDonuluyor] = useState(false);

  const don = async (s: SurumSecenegi) => {
    if (donuluyor) return;
    const neden = await donusOnayi(s, t('ayarlar.surum.buKasa'));
    if (!neden) return;
    setDonuluyor(true);
    try {
      const next = await post<UpdateData & { mesaj: string }>('/admin/guncelleme/donus', { build: s.build, neden });
      qc.setQueryData(['admin', 'guncelleme'], next);
      void liste.refetch();
      // Sunucunun iletisi ekranın dilinde (KS37)
      toast.ok(sunucuMetni(dil, next.mesaj));
    } catch (e) {
      toast.err(errorMessage(e));
      void liste.refetch();
    } finally {
      setDonuluyor(false);
    }
  };

  // "Bu sürümde kalsın" (listeden kurulu ya da daha yeni sürüm): sabitlenir; daha yenisine gün kapalıyken geçilir
  const kal = async (s: SurumSecenegi) => {
    if (donuluyor || !(await kalmaOnayi(s, t('ayarlar.surum.buKasa')))) return;
    setDonuluyor(true);
    try {
      qc.setQueryData(['admin', 'guncelleme'], await post<UpdateData>('/admin/guncelleme/sabit', { sabit: true, build: s.build }));
      toast.ok(s.kurulu ? t('ayarlar.surum.sabitlendi') : t('ayarlar.surum.secildi', { surum: s.surum }));
      void liste.refetch();
    } catch (e) {
      toast.err(errorMessage(e));
    } finally {
      setDonuluyor(false);
    }
  };

  const sabitle = async (sabit: boolean) => {
    if (sending) return;
    if (!sabit) {
      const ok = await confirmDialog({
        title: t('ayarlar.surum.kaldirOnay'),
        body: t('ayarlar.surum.kaldirOnayNot'),
        confirmLabel: t('ayarlar.surum.kaldir'),
        tone: 'primary',
      });
      if (!ok) return;
    } else {
      const ok = await confirmDialog({
        title: t('ayarlar.surum.sabitleOnay'),
        body: t('ayarlar.surum.sabitleOnayNot'),
        confirmLabel: t('ayarlar.surum.sabitle'),
        tone: 'primary',
      });
      if (!ok) return;
    }
    setSending(true);
    try {
      qc.setQueryData(['admin', 'guncelleme'], await post<UpdateData>('/admin/guncelleme/sabit', { sabit }));
      toast.ok(sabit ? t('ayarlar.surum.sabitlendi') : t('ayarlar.surum.kaldirildi'));
      if (listeAcik) void liste.refetch();
    } catch (e) {
      toast.err(errorMessage(e));
    } finally {
      setSending(false);
    }
  };

  // Seçilen sürüm kurulu sürümden yeni ("Bu sürümde kalsın"): "Şimdi güncelle" o sürümü kurar (son sürümü değil), gün
  // açıkken asla (gün sonunda)
  const sabitIleri = !!d?.sabit && d.installed.build != null && d.sabit.build > d.installed.build;
  const request = async () => {
    if (!d || sending) return;
    let simdi = false;
    if (d.dayOpen && me?.role === 'patron' && !sabitIleri) {
      simdi = await confirmDialog({
        title: t('ayarlar.surum.gunAcikOnay'),
        body: t(masali ? 'ayarlar.surum.gunAcikOnayNot' : 'ayarlar.surum.gunAcikOnayNotMagaza'),
        confirmLabel: t('ayarlar.surum.simdi'),
        tone: 'primary',
      });
      if (!simdi) return;
    }
    setSending(true);
    try {
      const next = await post<UpdateData>('/admin/guncelleme', { simdi });
      qc.setQueryData(['admin', 'guncelleme'], next);
      toast.ok(
        sabitIleri
          ? t(next.dayOpen ? 'ayarlar.surum.seciliGunSonu' : 'ayarlar.surum.seciliKuruluyor', { surum: String(d.sabit?.surum || d.sabit?.build) })
          : next.dayOpen && !simdi
            ? t('ayarlar.surum.denetleniyorGunSonu')
            : t('ayarlar.surum.denetleniyorHemen'),
      );
    } catch (e) {
      toast.err(errorMessage(e));
    } finally {
      setSending(false);
    }
  };

  return (
    <Card
      title={t('ayarlar.surum.baslik')}
      subtitle={t('ayarlar.surum.altBaslik')}
      actions={state ? <Badge tone={state.tone} dot>{t(state.label)}</Badge> : undefined}
    >
      {q.isPending ? (
        <Skeleton className="h-24" />
      ) : q.isError && !d ? (
        <ErrorState compact title={t('ayarlar.surum.alinamadi')} error={q.error} onRetry={() => void q.refetch()} retrying={q.isFetching} />
      ) : d ? (
        <div className="text-sm">
          {updated && (
            <Notice
              tone="success"
              title={t('ayarlar.surum.kuruldu')}
              className="mb-3"
              action={
                <Button size="sm" variant="soft" icon={<RotateCw className="size-4" />} onClick={() => window.location.reload()}>
                  {t('ayarlar.surum.yenile')}
                </Button>
              }
            >
              {t('ayarlar.surum.yenileNot')}
            </Notice>
          )}
          <DefRow label={t('ayarlar.surum.kurulu')}>
            {surumEtiketi(d.installed.version, d.installed.commit, dil)}
            {buildDate(d.installed.build, dil) && <span className="font-normal text-[var(--admin-text-mute)]"> · {buildDate(d.installed.build, dil)}</span>}
          </DefRow>
          {st ? (
            <>
              <DefRow label={t('ayarlar.surum.durumEtiketi')}>{d.request ? t('ayarlar.surum.istek') : sunucuMetni(dil, st.mesaj) || (state && t(state.label))}</DefRow>
              {st.yeni && (
                <DefRow label={t('ayarlar.surum.yeni')}>
                  {st.yeni.surum} <span className="font-normal text-[var(--admin-text-mute)]">· {buildDate(st.yeni.build, dil)}</span>
                </DefRow>
              )}
              <DefRow label={t('ayarlar.surum.sonDenetim')}>{at(st.sonBasariliKontrol, dil) ?? t('ayarlar.henuzYok')}</DefRow>
              {d.sabit && <DefRow label={sabitIleri ? t('ayarlar.surum.secilen') : t('ayarlar.surum.sabit')}>{sabitAciklamasi(d.sabit, d.installed.build === d.sabit.build, d.installed.build)}</DefRow>}
              {st.sonKurulum && <DefRow label={t('ayarlar.surum.sonGuncelleme')}>{at(st.sonKurulum, dil)}</DefRow>}
              {st.kurulumUyari && <Notice tone="warn">{sunucuMetni(dil, st.kurulumUyari)}</Notice>}
              {st.sonHata && (
                <p className="mt-2 text-[13px] leading-5 text-[var(--admin-text-mute)] [overflow-wrap:anywhere]">
                  {at(st.sonHata.at, dil) ? `${at(st.sonHata.at, dil)} · ` : ''}
                  {sunucuMetni(dil, st.sonHata.mesaj)}
                </p>
              )}
            </>
          ) : (
            <p className="mt-2 text-[13px] leading-5 text-[var(--admin-text-mute)]">
              {d.canRequest ? t('ayarlar.surum.ilkDenetim') : t('ayarlar.surum.elle')}
            </p>
          )}
          {lic?.enabled && (
            <>
              <DefRow label={t('ayarlar.lisans.ad')}>{lisansMetni(lic, dil)}</DefRow>
              {lic.bitis && <DefRow label={t('ayarlar.lisans.sonGun')}>{fmtDateLong(lic.bitis, dil)}</DefRow>}
              {lic.kod && <DefRow label={t('ayarlar.lisans.kod')}>{lic.kod}</DefRow>}
              <DefRow label={t('ayarlar.lisans.merkez')}>
                {lic.ad ? `${lic.ad} · ` : ''}
                {lic.sonGorusme ? t('ayarlar.lisans.sonBaglanti', { zaman: tarihSaat(lic.sonGorusme, dil) }) : t('ayarlar.lisans.baglanmadi')}
              </DefRow>
            </>
          )}
          {d.canRequest && (
            <div className="mt-4 flex flex-wrap items-center gap-x-3 gap-y-2 border-t border-[var(--admin-divider)] pt-4 max-sm:[&>button]:grow">
              <Button
                variant="primary"
                icon={<RefreshCw className="size-4" />}
                loading={sending}
                disabled={working(d) || st?.durum === 'kuruluyor' || (!!d.sabit && !sabitIleri)}
                title={d.sabit && !sabitIleri ? t('ayarlar.surum.sabitIpucu') : undefined}
                onClick={() => void request()}
              >
                {t('ayarlar.surum.simdi')}
              </Button>
              {/* Sürüm seç: kanalın son 10 sürümü; eskisine dön ya da kurulu ya da yeni bir sürümde kal (GERİ1) */}
              {yonetir && (
                <Button variant="secondary" icon={<History className="size-4" />} aria-expanded={listeAcik} aria-controls="surum-secimi" disabled={st?.durum === 'kuruluyor'} onClick={() => setListeAcik((v) => !v)}>
                  {t('ayarlar.surum.sec')}
                </Button>
              )}
              {yonetir &&
                (d.sabit ? (
                  <Button variant="ghost" icon={<PinOff className="size-4" />} loading={sending} onClick={() => void sabitle(false)}>
                    {t('ayarlar.surum.kaldir')}
                  </Button>
                ) : (
                  <Button variant="ghost" icon={<Pin className="size-4" />} loading={sending} onClick={() => void sabitle(true)}>
                    {t('ayarlar.surum.sabitle')}
                  </Button>
                ))}
              {working(d) && <span className="text-xs text-muted">{st?.durum === 'kuruluyor' ? t('ayarlar.surum.kuruluyorNot') : t('ayarlar.surum.denetleniyor')}</span>}
            </div>
          )}
          {d.canRequest && yonetir && listeAcik && (
            <div id="surum-secimi" className="mt-4 border-t border-[var(--admin-divider)] pt-4">
              <p className="mb-3 text-pretty text-[13px] leading-5 text-muted">
                {/* Terimlerin balonu Türkçe sözlükten: başka dilde düz metin */}
                {parcala(t('ayarlar.surum.listeNot'), {
                  kanal: dil === 'tr' ? <Terim ad="güncelleme kanalı">{t('ayarlar.surum.listeKanal')}</Terim> : t('ayarlar.surum.listeKanal'),
                  sabit: dil === 'tr' ? <Terim ad="sürüm sabitleme">{t('ayarlar.surum.listeSabit')}</Terim> : t('ayarlar.surum.listeSabit'),
                })}
              </p>
              {liste.isPending ? (
                <Skeleton className="h-24" />
              ) : liste.isError ? (
                <ErrorState compact title={t('ayarlar.surum.listeAlinamadi')} error={liste.error} onRetry={() => void liste.refetch()} retrying={liste.isFetching} />
              ) : liste.data ? (
                <SurumSecimi
                  surumler={liste.data.surumler}
                  onDon={(s) => void don(s)}
                  kapali={donuluyor ? t('ayarlar.surum.gonderiliyor') : null}
                  bekleyen={liste.data.bekleyen?.build ?? null}
                  onKal={(s) => void kal(s)}
                  kalKapali={donuluyor ? t('ayarlar.surum.gonderiliyor') : null}
                  sabitBuild={liste.data.sabit?.build ?? null}
                />
              ) : null}
            </div>
          )}
        </div>
      ) : null}
    </Card>
  );
}
