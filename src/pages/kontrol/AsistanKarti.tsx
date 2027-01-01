import { useQuery, useQueryClient } from '@tanstack/react-query';
import { RefreshCw } from 'lucide-react';
import { useState } from 'react';
import { ASISTAN_ORTAM, type AsistanAyarIstegi, type AsistanAyarYaniti, type AsistanGorusmesi, GUNLUK_SINIR_SECENEKLERI } from '@shared/asistan';
import { Button } from '@/components/ui/Button';
import { Select, Toggle } from '@/components/ui/Field';
import { Badge, Card, ErrorState, ListSkeleton } from '@/components/ui/misc';
import { errorMessage } from '@/lib/api';
import { cn } from '@/lib/cn';
import { type Ceviri, type Dil, trCeviri, useDilDegeri } from '@/lib/dil';
import { useUzaktanT } from '@/lib/magaza-dili';
import { asistanAyarSorgusu, asistanAyarYaz, asistanGecmisSorgusu } from '@/lib/kontrol';
import { REMOTE, remoteShopsQuery } from '@/lib/remote';
import { toast } from '@/lib/toast';
import { etiketMetni } from '@/lib/uzaktan-metni';
import { KasaAsistaniKurulumu } from './KasaAsistaniKurulumu';
import { KartNotu, NEDEN, NOT, SATIR } from './ortak';

/**
 * Uzaktan yönetim › Erişim'in "Asistan" kartı (yalnız sahip; docs/ASISTAN-SES.md): Kasa Asistanını aç/kapat, deneme modu
 * (yalnız sahip kullanır, isteğe bağlı tek şube), kişi başı günlük görüşme sınırı ve ortamın hazır olup olmadığı (her
 * değişken için yalnız var/yok; değer asla). Ortam hazır değilse kart "Ortam hazır değil" der ve düğmeler kapalıdır:
 * asistan anahtarlar Vercel'e girilince açılır. Altında kasa asistanının kurulumu (`KasaAsistaniKurulumu`; ayrı ajan, yalnız
 * ElevenLabs anahtarını ister), ortam hazırken son görüşmeler (KEL-3). Kart açılınca bir kez okunur,
 * yoklanmaz. Metinler hesabın dilinde (`HesapDilinde` içinde çizilir); görüşme özeti ve hatası veridir, çevrilmez
 */
export function AsistanKarti() {
  const t = useUzaktanT();
  const dil = useDilDegeri();
  const qc = useQueryClient();
  const q = useQuery(asistanAyarSorgusu);
  const shops = useQuery({ ...remoteShopsQuery, enabled: REMOTE });
  const [mesgul, setMesgul] = useState(false);
  const d = q.data;
  const kapali = !d ? t('asistanKarti.yukleniyor') : d.demo ? t('asistanKarti.ornekKapali') : !d.hazir ? t('asistanKarti.ortamYok') : null;
  const subeler = shops.data ?? [];

  const yaz = async (istek: AsistanAyarIstegi, ileti: string) => {
    setMesgul(true);
    try {
      const yeni = await asistanAyarYaz(istek);
      qc.setQueryData<AsistanAyarYaniti>(asistanAyarSorgusu.queryKey, yeni);
      toast.ok(ileti);
    } catch (e) {
      toast.err(errorMessage(e, dil));
    } finally {
      setMesgul(false);
    }
  };

  return (
    <Card
      title={t('uzAsistan.baslik')}
      subtitle={t('asistanKarti.alt')}
      actions={d && (d.demo ? <Badge>{t('asistanKarti.ornek')}</Badge> : d.hazir ? <Badge tone={d.ayar.acik ? 'success' : 'neutral'} dot>{d.ayar.acik ? t('asistanKarti.acik') : t('asistanKarti.kapali')}</Badge> : <Badge tone="warning">{t('asistanKarti.ortamYok')}</Badge>)}
    >
      {q.isPending ? (
        <ListSkeleton rows={3} />
      ) : q.isError && !d ? (
        <ErrorState compact title={t('asistanKarti.alinamadi')} error={q.error} onRetry={() => void q.refetch()} retrying={q.isFetching} />
      ) : d ? (
        <>
          <KartNotu>
            {d.hazir
              ? t('asistanKarti.not')
              : t('asistanKarti.notKurulum')}
          </KartNotu>
          <ul>
            <li className={SATIR}>
              <Toggle block checked={d.ayar.acik} disabled={!!kapali || mesgul} onChange={(v) => void yaz({ acik: v }, v ? t('asistanKarti.acildi') : t('asistanKarti.kapatildi'))} label={t('asistanKarti.ac')} hint={kapali ?? t('asistanKarti.acIpucu')} />
            </li>
            <li className={SATIR}>
              <Toggle
                block
                checked={d.ayar.deneme}
                disabled={!!kapali || mesgul}
                onChange={(v) => void yaz({ deneme: v }, v ? t('asistanKarti.denemeAcildi') : t('asistanKarti.denemeKapandi'))}
                label={t('asistanKarti.deneme')}
                hint={t('asistanKarti.denemeIpucu')}
              />
            </li>
            {d.ayar.deneme && subeler.length > 1 && (
              <li className={cn(SATIR, 'flex flex-wrap items-center gap-x-4 gap-y-2')}>
                <label htmlFor="asistan-deneme-subesi" className="min-w-0 flex-[1_1_12rem] text-sm leading-5">
                  {t('asistanKarti.sube')}
                  <span className={cn('mt-0.5 block', NEDEN)}>{t('asistanKarti.subeIpucu')}</span>
                </label>
                <Select
                  id="asistan-deneme-subesi"
                  value={d.ayar.denemeSubesi ?? ''}
                  disabled={!!kapali || mesgul}
                  onChange={(e) => void yaz({ denemeSubesi: e.target.value || null }, t('asistanKarti.subeKaydedildi'))}
                  className="min-w-40 max-sm:w-full"
                >
                  <option value="">{t('asistanKarti.butunSubeler')}</option>
                  {subeler.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.ad ?? s.id}
                    </option>
                  ))}
                </Select>
              </li>
            )}
            <li className={cn(SATIR, 'flex flex-wrap items-center gap-x-4 gap-y-2')}>
              <label htmlFor="asistan-gunluk-sinir" className="min-w-0 flex-[1_1_12rem] text-sm leading-5">
                {t('asistanKarti.gunluk')}
                <span className={cn('mt-0.5 block', NEDEN)}>{t('asistanKarti.gunlukIpucu')}</span>
              </label>
              <Select
                id="asistan-gunluk-sinir"
                value={String(d.ayar.gunlukSinir)}
                disabled={!!kapali || mesgul}
                onChange={(e) => void yaz({ gunlukSinir: Number(e.target.value) }, t('asistanKarti.gunlukKaydedildi'))}
                className="min-w-28 max-sm:w-full"
              >
                {[...new Set([...GUNLUK_SINIR_SECENEKLERI, d.ayar.gunlukSinir])]
                  .sort((a, b) => a - b)
                  .map((n) => (
                    <option key={n} value={n}>
                      {t('asistanKarti.gunlukSecenek', { n })}
                    </option>
                  ))}
              </Select>
            </li>
          </ul>
          <section aria-label={t('asistanKarti.ortam')} className="border-t border-[var(--admin-divider)] px-5 py-3">
            <h4 className="text-sm font-semibold leading-5">{d.hazir ? t('asistanKarti.ortamVar') : t('asistanKarti.ortamYok')}</h4>
            <ul className="mt-2 grid gap-1.5">
              {ASISTAN_ORTAM.map((ad) => (
                <li key={ad} className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 text-[13px] leading-5">
                  <span className="min-w-0">
                    {t(`asistanKarti.ortam.${ad}`)} <code className="text-muted [overflow-wrap:anywhere]">{ad}</code>
                  </span>
                  <Badge tone={d.ortam[ad] ? 'success' : 'neutral'}>{d.ortam[ad] ? t('asistanKarti.var') : t('asistanKarti.yok')}</Badge>
                </li>
              ))}
            </ul>
            {!d.hazir && ASISTAN_ORTAM.every((ad) => d.ortam[ad]) && <p className={cn('mt-2', NOT)}>{t('asistanKarti.uyumsuz')}</p>}
          </section>
          <KasaAsistaniKurulumu />
          {d.hazir && !d.demo && <SonGorusmeler />}
        </>
      ) : null}
    </Card>
  );
}

const anBicimi = { timeZone: 'Europe/Istanbul', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' } as const;
const anFmt = { tr: new Intl.DateTimeFormat('tr-TR', anBicimi), en: new Intl.DateTimeFormat('en-GB', anBicimi) };
/** "42 sn", "3 dk 5 sn", "12 dk" */
export function sureMetni(sn: number, t: Ceviri = trCeviri): string {
  const s = Math.max(0, Math.round(sn));
  if (s < 60) return t('asistanKarti.sure.sn', { sn: s });
  const dk = Math.floor(s / 60);
  return s % 60 ? t('asistanKarti.sure.dkSn', { dk, sn: s % 60 }) : t('asistanKarti.sure.dk', { dk });
}

/** Görüşmenin tek satırlık künyesi: ne zaman, ne kadar, nasıl, kaç rapor */
export function gorusmeKunyesi(g: AsistanGorusmesi, t: Ceviri = trCeviri, dil: Dil = 'tr'): string {
  return [
    anFmt[dil].format(new Date(g.baslangic ?? g.at)),
    g.sureSn != null ? sureMetni(g.sureSn, t) : null,
    g.kanal === 'sesli' ? t('asistanKarti.sesli') : g.kanal === 'yazili' ? t('asistanKarti.yazili') : null,
    g.aracSayisi ? t('asistanKarti.raporOkundu', { n: g.aracSayisi }) : t('asistanKarti.raporOkunmadi'),
  ]
    .filter(Boolean)
    .join(' · ');
}

/**
 * Son görüşmeler (yalnız sahip; ortam hazırken): ElevenLabs'in görüşme sonu bildiriminden saklanan özet. Görüşme bittikten
 * birkaç dakika sonra gelir; 30 gün durur. AsilPOS döküm ve ses saklamaz (döküm ElevenLabs'in görüşme geçmişinde kalır);
 * kimin sorduğu bu listede gösterilmez (görüşme özeti üyeyi yazmaz; nerede durduğu `AsistanGorusmesi`'nin notunda)
 */
function SonGorusmeler() {
  const t = useUzaktanT();
  const dil = useDilDegeri();
  const q = useQuery(asistanGecmisSorgusu);
  const liste = q.data?.gorusmeler ?? [];
  return (
    <section aria-labelledby="asistan-son-gorusmeler" className="border-t border-[var(--admin-divider)]">
      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2 px-5 pt-3">
        <h4 id="asistan-son-gorusmeler" className="text-sm font-semibold leading-5">
          {t('asistanKarti.gorusmeler')}
        </h4>
        <Button size="sm" icon={<RefreshCw className="size-4" />} loading={q.isFetching} onClick={() => void q.refetch()}>
          {t('asistanKarti.yenile')}
        </Button>
      </div>
      {q.isPending ? (
        <div className="px-5 py-3">
          <ListSkeleton rows={2} />
        </div>
      ) : q.isError && !q.data ? (
        <div className="px-5 py-3">
          <ErrorState compact title={t('asistanKarti.gorusmelerAlinamadi')} error={q.error} onRetry={() => void q.refetch()} retrying={q.isFetching} />
        </div>
      ) : liste.length === 0 ? (
        <p className={cn('px-5 pb-4 pt-2', NOT)}>{t('asistanKarti.gorusmeYok')}</p>
      ) : (
        <>
          <ul aria-label={t('asistanKarti.gorusmeler')} className="mt-1">
            {liste.map((g, i) => (
              <li key={`${g.at}-${i}`} className={SATIR}>
                <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
                  <span className="tabular min-w-0 text-[13px] leading-5 text-ink-2">{gorusmeKunyesi(g, t, dil)}</span>
                  {g.hata && <Badge tone="danger">{t('asistanKarti.yarida')}</Badge>}
                </div>
                <p className="mt-1 line-clamp-4 text-pretty text-sm leading-5 [overflow-wrap:anywhere]">{g.ozet ?? t('asistanKarti.ozetYok')}</p>
                {g.hata && <p className={cn('mt-1 [overflow-wrap:anywhere]', NEDEN)}>{etiketMetni(g.hata, ['asistanKarti.hataAdi'], dil)}</p>}
              </li>
            ))}
          </ul>
          <p className={cn('border-t border-[var(--admin-divider)] px-5 py-3', NOT)}>
            {t('asistanKarti.gorusmeNotu', { n: liste.length })}
          </p>
        </>
      )}
    </section>
  );
}
