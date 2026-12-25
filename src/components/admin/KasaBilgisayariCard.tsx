import { useQuery, useQueryClient } from '@tanstack/react-query';
import { MonitorCog, Undo2 } from 'lucide-react';
import { useState } from 'react';
import type { KasaBilgisayariOgesi, KasaBilgisayariOgeView, KasaBilgisayariView, OgeGorunumu } from '@shared/kasa-bilgisayari';
import { Badge, Card, DefRow, type Tone } from '@/components/admin/ui';
import { Button } from '@/components/ui/Button';
import { confirmDialog } from '@/components/ui/Confirm';
import { Toggle } from '@/components/ui/Field';
import { ErrorState, Notice } from '@/components/ui/misc';
import { errorMessage, get, put } from '@/lib/api';
import { type DilAnahtari, useDilDegeri, useT } from '@/lib/dil';
import { tarihSaat } from '@/lib/rapor-bicim';
import { sunucuMetni } from '@/lib/sunucu-metni';
import { toast } from '@/lib/toast';

/** Öğenin durumu; ad sözlükten (KS34; Türkçesi eski metin) */
const DURUM: Record<OgeGorunumu, { label: DilAnahtari; tone: Tone }> = {
  uygulandi: { label: 'kasaBilgisayari.durum.uygulandi', tone: 'success' },
  bekliyor: { label: 'kasaBilgisayari.durum.bekliyor', tone: 'info' },
  uygulanamadi: { label: 'kasaBilgisayari.durum.uygulanamadi', tone: 'warning' },
  'geri-alinamadi': { label: 'kasaBilgisayari.durum.geriAlinamadi', tone: 'warning' },
  kapali: { label: 'kasaBilgisayari.durum.kapali', tone: 'neutral' },
};

/** Bekçiler bir şey yapıyor (istek henüz uygulanmadı ya da geri alınmadı): kart sık yenilenir */
const working = (d: KasaBilgisayariView | undefined) => !!d?.ogeler.some((o) => o.durum === 'bekliyor');
const sn = (ms: number, dil: string) => (ms / 1000).toLocaleString(dil === 'en' ? 'en-GB' : 'tr-TR', { maximumFractionDigits: 1 });

function OgeSatiri({ o, acik, kayit, onChange }: { o: KasaBilgisayariOgeView; acik: boolean; kayit: boolean; onChange: (id: KasaBilgisayariOgesi, v: boolean) => void }) {
  const t = useT();
  const dil = useDilDegeri();
  const d = DURUM[o.durum];
  // Öğenin adı ve açıklaması yanıtta Türkçe (shared/kasa-bilgisayari.ts): başka dilde sözlükten, öğenin kimliğiyle
  const ad = dil === 'tr' ? o.ad : t(`kasaBilgisayari.oge.${o.id}.ad`);
  const aciklama = dil === 'tr' ? o.aciklama : t(`kasaBilgisayari.oge.${o.id}.aciklama`);
  return (
    <li className="flex flex-wrap items-start gap-x-3 gap-y-1.5 py-2.5">
      <Toggle block className="min-w-0 flex-[1_1_16rem]" checked={o.istenen} disabled={!acik || kayit} onChange={(v) => onChange(o.id, v)} label={ad} hint={aciklama} />
      {/* Durum sütunu sabit genişlikte: anahtarlar satırdan satıra aynı hizada kalır; telefonda alta iner */}
      <span className="flex min-w-0 flex-col items-end gap-1 sm:w-44 sm:shrink-0 max-sm:w-full max-sm:items-start max-sm:pl-[58px]">
        <Badge tone={d.tone} dot>
          {t(d.label)}
        </Badge>
        {/* Uygulanamama nedeni betiğin metni: bilineni ekranın dilinde (KS37), Windows'un kendi iletisi olduğu gibi */}
        {o.neden && <span className="text-right text-xs leading-4 text-[var(--admin-text-mute)] [overflow-wrap:anywhere] max-sm:text-left">{sunucuMetni(dil, o.neden)}</span>}
      </span>
    </li>
  );
}

/**
 * Yönetim › Ayarlar ve yedek › Kasa bilgisayarı modu (Windows kurulumu; server/lib/kasa-bilgisayari.ts). Tek anahtar bu
 * Windows bilgisayarını kasa bilgisayarı gibi gösterir ve davrandırır: güç planı, ağ kartı, Windows Update saatleri,
 * kenar kaydırma, kilit ekranı (bilgisayar) ve duvar kâğıdı, ekran koruyucu, başlangıç gecikmesi, bildirimler,
 * dokunmatik klavye, uyarı sesleri hoparlörde (kasa ekranını açan Windows kullanıcısı). Her öğe ayrı açılıp kapanır;
 * "Eski hâline döndür" önceki değerleri geri koyar. Yeni kurulumda açık, var olan kurulumda kapalı başlar (güncelleme
 * Windows ayarına dokunmaz); uyarı sesleri öğesi her zaman kapalı başlar, açıkken ses çıkışı dakikada bir denetlenir ve
 * uygulanamazsa nedeni satırında görünür. Windows kurulumu değilse kart görünmez
 */
export function KasaBilgisayariCard() {
  const t = useT();
  const dil = useDilDegeri();
  const qc = useQueryClient();
  const q = useQuery({
    queryKey: ['admin', 'kasa-bilgisayari'],
    queryFn: () => get<KasaBilgisayariView>('/admin/kasa-bilgisayari'),
    refetchInterval: (query) => (working(query.state.data) ? 3000 : 60_000),
  });
  const [saving, setSaving] = useState(false);
  const d = q.data;
  // Yüklenirken ve Windows kurulumu değilken (Mac, git ile, tarayıcı demosu) kart hiç görünmez
  if (q.isPending) return null;
  if (q.isError && !d) return <ErrorState compact title={t('kasaBilgisayari.alinamadi')} error={q.error} onRetry={() => void q.refetch()} retrying={q.isFetching} />;
  if (!d?.destek) return null;

  const send = async (body: { acik: boolean; ogeler?: Partial<Record<KasaBilgisayariOgesi, boolean>> }, done: string) => {
    if (saving) return;
    setSaving(true);
    try {
      const next = await put<KasaBilgisayariView>('/admin/kasa-bilgisayari', body);
      qc.setQueryData(['admin', 'kasa-bilgisayari'], next);
      toast.ok(done);
    } catch (e) {
      toast.err(errorMessage(e));
    } finally {
      setSaving(false);
    }
  };

  const setMain = async (on: boolean) => {
    const ok = await confirmDialog(
      on
        ? {
            title: t('kasaBilgisayari.acOnay'),
            body: t('kasaBilgisayari.acOnayNot'),
            confirmLabel: t('kasaBilgisayari.ac'),
            tone: 'primary',
          }
        : {
            title: t('kasaBilgisayari.geriOnay'),
            body: t('kasaBilgisayari.geriOnayNot'),
            confirmLabel: t('kasaBilgisayari.geri'),
          },
    );
    if (!ok) return;
    await send({ acik: on }, on ? t('kasaBilgisayari.acildi') : t('kasaBilgisayari.geriDonuyor'));
  };

  const setItem = (id: KasaBilgisayariOgesi, v: boolean) => void send({ acik: d.acik, ogeler: { [id]: v } }, v ? t('kasaBilgisayari.ogeAcildi') : t('kasaBilgisayari.ogeKapandi'));
  const makine = d.ogeler.filter((o) => o.bolum === 'makine');
  const kullanici = d.ogeler.filter((o) => o.bolum === 'kullanici');
  const geriAlinacak = d.acik || d.ogeler.some((o) => o.durum !== 'kapali');

  return (
    <Card
      title={t('kasaBilgisayari.baslik')}
      subtitle={t('kasaBilgisayari.altBaslik')}
      actions={
        <Badge tone={d.acik ? 'success' : 'neutral'} dot>
          {d.acik ? t('kasaBilgisayari.acik') : t('kasaBilgisayari.kapali')}
        </Badge>
      }
    >
      <div className="space-y-3 text-sm">
        <p className="text-[13px] leading-5 text-[var(--admin-text-mute)]">
          {d.yeniKurulum
            ? t('kasaBilgisayari.yeniKurulum', { zaman: tarihSaat(d.yeniKurulum, dil) })
            : d.degisti
              ? t('kasaBilgisayari.sonDegisiklik', { zaman: tarihSaat(d.degisti, dil) })
              : t('kasaBilgisayari.varOlan')}
        </p>
        <Toggle block checked={d.acik} disabled={saving} onChange={(v) => void setMain(v)} label={t('kasaBilgisayari.baslik')} hint={t('kasaBilgisayari.anahtarIpucu')} />
        <div>
          <h3 className="mt-1 text-[13px] font-semibold text-[var(--admin-text-soft)]">{t('kasaBilgisayari.bilgisayar')}</h3>
          <ul className="divide-y divide-[var(--admin-divider)]">
            {makine.map((o) => (
              <OgeSatiri key={o.id} o={o} acik={d.acik} kayit={saving} onChange={setItem} />
            ))}
          </ul>
        </div>
        <div>
          <h3 className="mt-1 text-[13px] font-semibold text-[var(--admin-text-soft)]">{t('kasaBilgisayari.kullanici')}</h3>
          <ul className="divide-y divide-[var(--admin-divider)]">
            {kullanici.map((o) => (
              <OgeSatiri key={o.id} o={o} acik={d.acik} kayit={saving} onChange={setItem} />
            ))}
          </ul>
        </div>
        {working(d) && (
          <Notice tone="info" role="status">
            {t('kasaBilgisayari.uygulaniyor')}
          </Notice>
        )}
        {d.sonAcilis && (
          <DefRow label={t('kasaBilgisayari.sonAcilis')}>
            {t('kasaBilgisayari.saniye', { sure: sn(d.sonAcilis.ms, dil) })} <span className="font-normal text-[var(--admin-text-mute)]">· {tarihSaat(d.sonAcilis.at, dil)}</span>
          </DefRow>
        )}
        <div className="rounded-[var(--r-tile)] bg-[var(--admin-surface-2)] px-3 py-2.5 text-[13px] leading-5 text-[var(--admin-text-soft)]">
          <p className="flex items-center gap-1.5 font-semibold text-[var(--admin-text)]">
            <MonitorCog aria-hidden="true" className="size-4 shrink-0" /> {t('kasaBilgisayari.otomatikOturum')}
          </p>
          <p className="mt-1">{t('kasaBilgisayari.otomatikOturumNot')}</p>
        </div>
        {geriAlinacak && (
          <div className="flex flex-wrap gap-2 border-t border-[var(--admin-divider)] pt-3 max-sm:[&>*]:grow">
            <Button variant="dangerOutline" icon={<Undo2 className="size-4" />} loading={saving} onClick={() => void setMain(false)}>
              {t('kasaBilgisayari.geri')}
            </Button>
          </div>
        )}
      </div>
    </Card>
  );
}
