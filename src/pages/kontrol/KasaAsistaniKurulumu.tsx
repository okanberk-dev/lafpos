import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import type { KasaAyarDegeri, KasaAyarDegisikligi, KasaAyarKodu, KasaKurulumDurumu, KasaKurulumPlani, KasaKurulumSonucu } from '@shared/asistan';
import { Button } from '@/components/ui/Button';
import { Badge, ErrorState, ListSkeleton, Notice } from '@/components/ui/misc';
import { Modal } from '@/components/ui/Modal';
import { ApiError, errorMessage } from '@/lib/api';
import { cn } from '@/lib/cn';
import { type Ceviri, type Dil, trCeviri, useDilDegeri } from '@/lib/dil';
import { kasaKurulumOnizle, kasaKurulumSorgusu, kasaKurulumYap } from '@/lib/kontrol';
import { useUzaktanT } from '@/lib/magaza-dili';
import { NOT } from './ortak';

/**
 * Asistan kartının "Kasa asistanı" bölümü (yalnız sahip; docs/ASISTAN-SES.md "Kasa asistanının ajanı"): kasanın ayrı
 * ElevenLabs ajanını kurar ya da bu sürümün ayarlarına günceller. İki adım: önce önizleme (bulut hiçbir şey yazmaz: ne
 * oluşacak, hangi ayar neye dönecek, anahtar yazabiliyor mu), sonra onay. Bulut yalnız önizlenen planı yazar; arada bir şey
 * değiştiyse yeni önizleme ister. Ajan kimliği ve anahtar ekrana gelmez
 */
export function KasaAsistaniKurulumu() {
  const t = useUzaktanT();
  const dil = useDilDegeri();
  const q = useQuery(kasaKurulumSorgusu);
  const [acik, setAcik] = useState(false);
  const d = q.data;
  const kapali = !d ? null : d.demo ? t('asistanKurulum.kapali.ornek') : !d.anahtar ? t('asistanKurulum.kapali.anahtar') : d.onizlemeDagitimi ? t('asistanKurulum.kapali.dagitim') : null;
  return (
    <section aria-labelledby="kasa-asistani-kurulum" className="border-t border-[var(--admin-divider)] px-5 py-3">
      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
        <h4 id="kasa-asistani-kurulum" className="text-sm font-semibold leading-5">
          {t('asistanKurulum.baslik')}
        </h4>
        {d && !d.demo && <DurumRozeti d={d} />}
      </div>
      <p className={cn('mt-1', NOT)}>{t('asistanKurulum.not')}</p>
      {d?.etkin && <p className={cn('mt-1', NOT)}>{t(d.ses ? 'asistanKurulum.ses.acik' : 'asistanKurulum.ses.kapali')}</p>}
      {q.isPending ? (
        <ListSkeleton rows={1} className="mt-2" />
      ) : q.isError && !d ? (
        <div className="mt-2">
          <ErrorState compact title={t('asistanKurulum.durumAlinamadi')} error={q.error} onRetry={() => void q.refetch()} retrying={q.isFetching} />
        </div>
      ) : d ? (
        <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1">
          <Button variant={d.etkin && d.guncel ? 'secondary' : 'primary'} disabled={!!kapali} aria-describedby={kapali ? 'kasa-asistani-neden' : undefined} onClick={() => setAcik(true)}>
            {d.yarim ? t('asistanKurulum.surdur') : !d.etkin ? t('asistanKurulum.kur') : d.guncel ? t('asistanKurulum.denetle') : t('asistanKurulum.guncelle')}
          </Button>
          {(kapali || d.at != null) && (
            <p id="kasa-asistani-neden" className={cn('min-w-0 flex-[1_1_14rem]', NOT)}>
              {kapali ?? t('asistanKurulum.sonKurulum', { zaman: zaman(d.at!, dil) })}
            </p>
          )}
        </div>
      ) : null}
      {acik && d && <KurulumPenceresi onClose={() => setAcik(false)} />}
    </section>
  );
}

const zaman = (at: number, dil: Dil) => new Date(at).toLocaleString(dil === 'en' ? 'en-GB' : 'tr-TR', { timeZone: 'Europe/Istanbul', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });

function DurumRozeti({ d }: { d: KasaKurulumDurumu }) {
  const t = useUzaktanT();
  if (d.yarim) return <Badge tone="warning">{t('asistanKurulum.durum.yarim')}</Badge>;
  if (!d.etkin) return <Badge>{t('asistanKurulum.durum.yok')}</Badge>;
  return d.guncel ? <Badge tone="success">{t('asistanKurulum.durum.kurulu')}</Badge> : <Badge tone="warning">{t('asistanKurulum.durum.guncelle')}</Badge>;
}

/** Değeri birimiyle yazılan ayarlar */
const BIRIM = { saklama: 'asistanKurulum.deger.gun', sinir: 'asistanKurulum.deger.gorusme', esZamanli: 'asistanKurulum.deger.gorusme' } as const satisfies Partial<Record<KasaAyarKodu, string>>;
/** Değeri sözlükten yazılan ayarlar (ElevenLabs'in sözcüğü → ekranın dili); model adları olduğu gibi */
const SOZCUK = ['low', 'medium', 'high', 'patient', 'normal', 'eager'] as const;

/** Ayarın değeri ekranda: açık/kapalı, birimli sayı, sözlük sözcüğü ya da model adı */
export function ayarDegeri(kod: KasaAyarKodu, v: KasaAyarDegeri, t: Ceviri = trCeviri): string {
  if (typeof v === 'boolean') return v ? t('asistanKurulum.deger.acik') : t('asistanKurulum.deger.kapali');
  if (typeof v === 'number') return kod === 'sure' ? t('asistanKurulum.deger.dk', { n: Math.round(v / 60) }) : kod in BIRIM ? t(BIRIM[kod as keyof typeof BIRIM], { n: v }) : String(v);
  if (v === null) return t('asistanKurulum.deger.yok');
  const sozcuk = SOZCUK.find((x) => x === v);
  return sozcuk && (kod === 'dusunme' || kod === 'sabir') ? t(`asistanKurulum.deger.${sozcuk}`) : v;
}

/** Önizleme satırı: yeni ajanda yalnız yazılacak değer; var olanda eskisi de. Metni uzun ayarda (istem) değer yazılmaz */
export function ayarMetni(a: KasaAyarDegisikligi, yeniAjan: boolean, t: Ceviri = trCeviri): string {
  if (a.kod === 'ekler') return t('asistanKurulum.deger.kaldirilir');
  if (a.yeni === null) return yeniAjan ? t('asistanKurulum.deger.yazilir') : t('asistanKurulum.deger.yenilenir');
  const yeni = ayarDegeri(a.kod, a.yeni, t);
  return yeniAjan || a.eski === a.yeni ? yeni : t('asistanKurulum.eskiYeni', { eski: ayarDegeri(a.kod, a.eski, t), yeni });
}

function KurulumPenceresi({ onClose }: { onClose: () => void }) {
  const t = useUzaktanT();
  const dil = useDilDegeri();
  const qc = useQueryClient();
  // Önizleme her açılışta yeniden alınır; önbelleğe konmaz (onay o anki plana verilir)
  const onizleme = useQuery({ queryKey: ['asistan', 'kasa-kurulum', 'onizleme'] as const, queryFn: kasaKurulumOnizle, gcTime: 0, staleTime: Infinity, retry: false, refetchOnWindowFocus: false, refetchOnReconnect: false });
  const kur = useMutation({
    mutationFn: kasaKurulumYap,
    onSuccess: (s) => qc.setQueryData<KasaKurulumDurumu>(kasaKurulumSorgusu.queryKey, s),
    // Yarıda kalan ya da planı eskiyen kurulum: kartın durumu ve önizleme yeniden okunur, onay yeni plana verilir
    onError: (e) => {
      void qc.invalidateQueries({ queryKey: kasaKurulumSorgusu.queryKey, exact: true });
      if (e instanceof ApiError) void onizleme.refetch();
    },
  });
  const p = onizleme.isError ? undefined : onizleme.data;
  const bekle = kur.isPending;
  const bitti = kur.data;
  return (
    <Modal
      open
      onClose={() => !bekle && onClose()}
      persistent={bekle}
      size="md"
      title={t('asistanKurulum.baslik')}
      subtitle={bitti ? undefined : t('asistanKurulum.onizleme')}
      footer={
        <div className="flex w-full flex-wrap justify-end gap-2">
          <Button variant={bitti ? 'primary' : 'secondary'} disabled={bekle} onClick={onClose}>
            {bitti || p?.degisiklikVar === false ? t('asistanKurulum.kapat') : t('asistanKurulum.vazgec')}
          </Button>
          {!bitti && p?.izin === 'yok' ? (
            <Button variant="primary" loading={onizleme.isFetching} onClick={() => void onizleme.refetch()}>
              {t('asistanKurulum.yenidenOnizle')}
            </Button>
          ) : !bitti && p?.degisiklikVar !== false ? (
            <Button variant="primary" loading={bekle} disabled={!p || onizleme.isFetching} onClick={() => p && kur.mutate(p.onay)}>
              {p?.ajan === 'var' ? t('asistanKurulum.onayGuncelle') : t('asistanKurulum.onayKur')}
            </Button>
          ) : null}
        </div>
      }
    >
      <div className="flex flex-col gap-3 p-4">
        {bitti ? (
          <Sonuc s={bitti} />
        ) : (
          <>
            {kur.isError && (
              <Notice tone="danger" role="alert">
                {errorMessage(kur.error, dil)}
              </Notice>
            )}
            {bekle && (
              <p role="status" className="text-sm text-muted">
                {t('asistanKurulum.kuruluyor')}
              </p>
            )}
            {onizleme.isPending || (onizleme.isFetching && !p) ? (
              <ListSkeleton rows={4} />
            ) : onizleme.isError ? (
              <ErrorState compact title={t('asistanKurulum.onizlemeAlinamadi')} error={onizleme.error} onRetry={() => void onizleme.refetch()} retrying={onizleme.isFetching} />
            ) : p ? (
              <Plan p={p} />
            ) : null}
          </>
        )}
      </div>
    </Modal>
  );
}

function Plan({ p }: { p: KasaKurulumPlani }) {
  const t = useUzaktanT();
  const ad = { ad: p.ajanAdi };
  // Ajanda fark yok ama onay verilebilir: yalnız kurulum kaydı yenilenir
  const yalnizKayit = p.ajan === 'var' && !p.ayarlar.length && !p.yeniAraclar && !p.degisenAraclar;
  const satirlar = [
    p.oncekiYok ? t('asistanKurulum.oncekiYok') : null,
    p.ajan === 'yeni' ? t('asistanKurulum.ajan.yeni', ad) : p.ajan === 'var' ? t(yalnizKayit ? 'asistanKurulum.ajan.yalnizKayit' : 'asistanKurulum.ajan.var', ad) : p.ajan === 'bulundu' ? t('asistanKurulum.ajan.bulundu', ad) : t('asistanKurulum.ajan.ortam', ad),
    p.yeniAraclar ? t('asistanKurulum.arac.yeni', { n: p.yeniAraclar }) : null,
    p.degisenAraclar ? t('asistanKurulum.arac.degisen', { n: p.degisenAraclar }) : null,
    p.ayniAraclar ? t('asistanKurulum.arac.ayni', { n: p.ayniAraclar }) : null,
    p.ortamAtlandi ? t('asistanKurulum.ortamAtlandi') : null,
  ].filter((x) => x !== null);
  return (
    <>
      {!p.degisiklikVar && (
        <Notice tone="success" role="status">
          {t('asistanKurulum.degisiklikYok')}
        </Notice>
      )}
      {p.degisiklikVar && (
        <ul className="grid list-disc gap-1 pl-5 text-pretty text-sm leading-5">
          {satirlar.map((x) => (
            <li key={x} className="[overflow-wrap:anywhere]">
              {x}
            </li>
          ))}
        </ul>
      )}
      {p.izin === 'var' ? (
        <p className={NOT}>{t('asistanKurulum.izin.var')}</p>
      ) : (
        <Notice tone={p.izin === 'yok' ? 'danger' : 'warn'} role="note">
          {p.izin === 'yok' ? t('asistanKurulum.izin.yok') : t('asistanKurulum.izin.bilinmiyor')}
        </Notice>
      )}
      {p.ayarlar.length > 0 && (
        <section aria-labelledby="kasa-asistani-ayarlar">
          <h5 id="kasa-asistani-ayarlar" className="text-sm font-semibold leading-5">
            {t('asistanKurulum.ayarlar')}
          </h5>
          <dl className="mt-1">
            {p.ayarlar.map((a) => (
              <div key={a.kod} className="flex flex-wrap items-baseline justify-between gap-x-4 border-b border-[var(--admin-divider)] py-1.5 text-[13px] leading-5 last:border-b-0">
                <dt className="min-w-0 text-muted">{t(`asistanKurulum.ayar.${a.kod}`)}</dt>
                <dd className="min-w-0 text-right [overflow-wrap:anywhere]">{ayarMetni(a, p.ajan === 'yeni', t)}</dd>
              </div>
            ))}
          </dl>
        </section>
      )}
      <p className={NOT}>{t('asistanKurulum.ucret')}</p>
    </>
  );
}

function Sonuc({ s }: { s: KasaKurulumSonucu }) {
  const t = useUzaktanT();
  const tutmayan = s.tutmayan.length > 0 && t('asistanKurulum.sonuc.tutmayan', { liste: s.tutmayan.map((k) => t(`asistanKurulum.ayar.${k}`)).join(', ') });
  return s.etkin ? (
    <>
      <Notice tone="success" role="status" title={t('asistanKurulum.sonuc.tamam')}>
        {t('asistanKurulum.sonuc.sonraki')}
      </Notice>
      {tutmayan && (
        <Notice tone="warn" title={tutmayan}>
          {t('asistanKurulum.sonuc.tutmayanNot')}
        </Notice>
      )}
    </>
  ) : (
    <Notice tone="danger" role="alert" title={t('asistanKurulum.sonuc.etkinDegil')}>
      <p>{t('asistanKurulum.sonuc.etkinDegilNot')}</p>
      {tutmayan && <p className="mt-1">{tutmayan}</p>}
    </Notice>
  );
}
