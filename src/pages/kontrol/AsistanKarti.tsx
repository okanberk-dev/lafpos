import { useQuery, useQueryClient } from '@tanstack/react-query';
import { RefreshCw } from 'lucide-react';
import { useState } from 'react';
import { ASISTAN_ORTAM, type AsistanAyarIstegi, type AsistanAyarYaniti, type AsistanGorusmesi, GUNLUK_SINIR_SECENEKLERI, ORTAM_ETIKET } from '@shared/asistan';
import { Button } from '@/components/ui/Button';
import { Select, Toggle } from '@/components/ui/Field';
import { Badge, Card, ErrorState, ListSkeleton } from '@/components/ui/misc';
import { errorMessage } from '@/lib/api';
import { cn } from '@/lib/cn';
import { asistanAyarSorgusu, asistanAyarYaz, asistanGecmisSorgusu } from '@/lib/kontrol';
import { REMOTE, remoteShopsQuery } from '@/lib/remote';
import { toast } from '@/lib/toast';
import { KartNotu, NEDEN, NOT, SATIR } from './ortak';

/**
 * Uzaktan yönetim › Erişim'in "Asistan" kartı (yalnız sahip; docs/ASISTAN-SES.md): Kasa Asistanını aç/kapat, deneme modu
 * (yalnız sahip kullanır, isteğe bağlı tek şube), kişi başı günlük görüşme sınırı ve ortamın hazır olup olmadığı (her
 * değişken için yalnız var/yok; değer asla). Ortam hazır değilse kart "Ortam hazır değil" der ve düğmeler kapalıdır:
 * asistan anahtarlar Vercel'e girilince açılır. Ortam hazırken altta son görüşmeler (KEL-3). Kart açılınca bir kez okunur,
 * yoklanmaz
 */
export function AsistanKarti() {
  const qc = useQueryClient();
  const q = useQuery(asistanAyarSorgusu);
  const shops = useQuery({ ...remoteShopsQuery, enabled: REMOTE });
  const [mesgul, setMesgul] = useState(false);
  const d = q.data;
  const kapali = !d ? 'Yükleniyor' : d.demo ? 'Örnek görünüm: ayar değişmez' : !d.hazir ? 'Ortam hazır değil' : null;
  const subeler = shops.data ?? [];

  const yaz = async (istek: AsistanAyarIstegi, ileti: string) => {
    setMesgul(true);
    try {
      const yeni = await asistanAyarYaz(istek);
      qc.setQueryData<AsistanAyarYaniti>(asistanAyarSorgusu.queryKey, yeni);
      toast.ok(ileti);
    } catch (e) {
      toast.err(errorMessage(e, 'tr'));
    } finally {
      setMesgul(false);
    }
  };

  return (
    <Card
      title="Asistan"
      subtitle="Raporları sesli ya da yazılı soran asistan"
      actions={d && (d.demo ? <Badge>Örnek görünüm</Badge> : d.hazir ? <Badge tone={d.ayar.acik ? 'success' : 'neutral'} dot>{d.ayar.acik ? 'Açık' : 'Kapalı'}</Badge> : <Badge tone="warning">Ortam hazır değil</Badge>)}
    >
      {q.isPending ? (
        <ListSkeleton rows={3} />
      ) : q.isError && !d ? (
        <ErrorState compact title="Asistan ayarı alınamadı" error={q.error} onRetry={() => void q.refetch()} retrying={q.isFetching} />
      ) : d ? (
        <>
          <KartNotu>
            {d.hazir
              ? 'Asistan yalnız okur: ciro, fiş, ödeme, en çok satanlar ve şube karşılaştırması. Maliyet ve kâr hiçbir rolde söylenmez'
              : 'Asistan anahtarlar girilince açılır: aşağıdaki değerler AsilPOS Uzaktan’ın sunucu ayarına (Vercel) girilince buradan açabilirsiniz'}
          </KartNotu>
          <ul>
            <li className={SATIR}>
              <Toggle block checked={d.ayar.acik} disabled={!!kapali || mesgul} onChange={(v) => void yaz({ acik: v }, v ? 'Asistan açıldı' : 'Asistan kapatıldı')} label="Asistan açık" hint={kapali ?? 'Kapalıyken kimse asistanı başlatamaz'} />
            </li>
            <li className={SATIR}>
              <Toggle
                block
                checked={d.ayar.deneme}
                disabled={!!kapali || mesgul}
                onChange={(v) => void yaz({ deneme: v }, v ? 'Deneme modu açıldı' : 'Deneme modu kapatıldı')}
                label="Deneme modu"
                hint="Açıkken asistanı yalnız siz kullanırsınız; kapalıyken panele eklenen herkes kendi rolüyle kullanır"
              />
            </li>
            {d.ayar.deneme && subeler.length > 1 && (
              <li className={cn(SATIR, 'flex flex-wrap items-center gap-x-4 gap-y-2')}>
                <label htmlFor="asistan-deneme-subesi" className="min-w-0 flex-[1_1_12rem] text-sm leading-5">
                  Deneme şubesi
                  <span className={cn('mt-0.5 block', NEDEN)}>Deneme modunda asistan yalnız bu şubeyi okur</span>
                </label>
                <Select
                  id="asistan-deneme-subesi"
                  value={d.ayar.denemeSubesi ?? ''}
                  disabled={!!kapali || mesgul}
                  onChange={(e) => void yaz({ denemeSubesi: e.target.value || null }, 'Deneme şubesi kaydedildi')}
                  className="min-w-40 max-sm:w-full"
                >
                  <option value="">Bütün şubeler</option>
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
                Kişi başı günlük görüşme
                <span className={cn('mt-0.5 block', NEDEN)}>Sınır dolunca asistan ertesi güne dek başlamaz</span>
              </label>
              <Select
                id="asistan-gunluk-sinir"
                value={String(d.ayar.gunlukSinir)}
                disabled={!!kapali || mesgul}
                onChange={(e) => void yaz({ gunlukSinir: Number(e.target.value) }, 'Günlük sınır kaydedildi')}
                className="min-w-28 max-sm:w-full"
              >
                {[...new Set([...GUNLUK_SINIR_SECENEKLERI, d.ayar.gunlukSinir])]
                  .sort((a, b) => a - b)
                  .map((n) => (
                    <option key={n} value={n}>
                      {n} görüşme
                    </option>
                  ))}
              </Select>
            </li>
          </ul>
          <section aria-label="Ortam" className="border-t border-[var(--admin-divider)] px-5 py-3">
            <h4 className="text-sm font-semibold leading-5">{d.hazir ? 'Ortam hazır' : 'Ortam hazır değil'}</h4>
            <ul className="mt-2 grid gap-1.5">
              {ASISTAN_ORTAM.map((ad) => (
                <li key={ad} className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 text-[13px] leading-5">
                  <span className="min-w-0">
                    {ORTAM_ETIKET[ad]} <code className="text-muted [overflow-wrap:anywhere]">{ad}</code>
                  </span>
                  <Badge tone={d.ortam[ad] ? 'success' : 'neutral'}>{d.ortam[ad] ? 'Var' : 'Yok'}</Badge>
                </li>
              ))}
            </ul>
            {!d.hazir && ASISTAN_ORTAM.every((ad) => d.ortam[ad]) && <p className={cn('mt-2', NOT)}>Değerler var ama birlikte kullanılamıyor: ajan kimliğini ve iki gizli değerin farklı olduğunu denetleyin</p>}
          </section>
          {d.hazir && !d.demo && <SonGorusmeler />}
        </>
      ) : null}
    </Card>
  );
}

const anFmt = new Intl.DateTimeFormat('tr-TR', { timeZone: 'Europe/Istanbul', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
/** "42 sn", "3 dk 5 sn", "12 dk" */
export function sureMetni(sn: number): string {
  const s = Math.max(0, Math.round(sn));
  if (s < 60) return `${s} sn`;
  const dk = Math.floor(s / 60);
  return s % 60 ? `${dk} dk ${s % 60} sn` : `${dk} dk`;
}

/** Görüşmenin tek satırlık künyesi: ne zaman, ne kadar, nasıl, kaç rapor */
export function gorusmeKunyesi(g: AsistanGorusmesi): string {
  return [
    anFmt.format(new Date(g.baslangic ?? g.at)),
    g.sureSn != null ? sureMetni(g.sureSn) : null,
    g.kanal === 'sesli' ? 'Sesli' : g.kanal === 'yazili' ? 'Yazılı' : null,
    g.aracSayisi ? `${g.aracSayisi} rapor okundu` : 'Rapor okunmadı',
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
  const q = useQuery(asistanGecmisSorgusu);
  const liste = q.data?.gorusmeler ?? [];
  return (
    <section aria-labelledby="asistan-son-gorusmeler" className="border-t border-[var(--admin-divider)]">
      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2 px-5 pt-3">
        <h4 id="asistan-son-gorusmeler" className="text-sm font-semibold leading-5">
          Son görüşmeler
        </h4>
        <Button size="sm" icon={<RefreshCw className="size-4" />} loading={q.isFetching} onClick={() => void q.refetch()}>
          Yenile
        </Button>
      </div>
      {q.isPending ? (
        <div className="px-5 py-3">
          <ListSkeleton rows={2} />
        </div>
      ) : q.isError && !q.data ? (
        <div className="px-5 py-3">
          <ErrorState compact title="Görüşmeler alınamadı" error={q.error} onRetry={() => void q.refetch()} retrying={q.isFetching} />
        </div>
      ) : liste.length === 0 ? (
        <p className={cn('px-5 pb-4 pt-2', NOT)}>Henüz görüşme yok. Görüşme bittikten birkaç dakika sonra burada görünür ve 30 gün durur</p>
      ) : (
        <>
          <ul aria-label="Son görüşmeler" className="mt-1">
            {liste.map((g, i) => (
              <li key={`${g.at}-${i}`} className={SATIR}>
                <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
                  <span className="tabular min-w-0 text-[13px] leading-5 text-ink-2">{gorusmeKunyesi(g)}</span>
                  {g.hata && <Badge tone="danger">Yarıda kaldı</Badge>}
                </div>
                <p className="mt-1 line-clamp-4 text-pretty text-sm leading-5 [overflow-wrap:anywhere]">{g.ozet ?? 'Özet yok'}</p>
                {g.hata && <p className={cn('mt-1 [overflow-wrap:anywhere]', NEDEN)}>{g.hata}</p>}
              </li>
            ))}
          </ul>
          <p className={cn('border-t border-[var(--admin-divider)] px-5 py-3', NOT)}>
            Son {liste.length} görüşme. AsilPOS döküm ve ses saklamaz; döküm ElevenLabs hesabınızın görüşme geçmişinde kalır. Kimin sorduğu bu listede gösterilmez
          </p>
        </>
      )}
    </section>
  );
}
