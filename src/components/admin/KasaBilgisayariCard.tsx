import { useQuery, useQueryClient } from '@tanstack/react-query';
import { MonitorCog, Undo2 } from 'lucide-react';
import { useState } from 'react';
import type { KasaBilgisayariOgesi, KasaBilgisayariOgeView, KasaBilgisayariView, OgeGorunumu } from '@shared/kasa-bilgisayari';
import { fmtDateTime } from '@shared/time';
import { Badge, Card, DefRow, type Tone } from '@/components/admin/ui';
import { Button } from '@/components/ui/Button';
import { confirmDialog } from '@/components/ui/Confirm';
import { Toggle } from '@/components/ui/Field';
import { ErrorState, Notice } from '@/components/ui/misc';
import { errorMessage, get, put } from '@/lib/api';
import { toast } from '@/lib/toast';

const DURUM: Record<OgeGorunumu, { label: string; tone: Tone }> = {
  uygulandi: { label: 'Uygulandı', tone: 'success' },
  bekliyor: { label: 'Bekliyor', tone: 'info' },
  uygulanamadi: { label: 'Uygulanamadı', tone: 'warning' },
  'geri-alinamadi': { label: 'Geri alınamadı', tone: 'warning' },
  kapali: { label: 'Kapalı', tone: 'neutral' },
};

/** Bekçiler bir şey yapıyor (istek henüz uygulanmadı ya da geri alınmadı): kart sık yenilenir */
const working = (d: KasaBilgisayariView | undefined) => !!d?.ogeler.some((o) => o.durum === 'bekliyor');
const sn = (ms: number) => `${(ms / 1000).toLocaleString('tr-TR', { maximumFractionDigits: 1 })} sn`;

function OgeSatiri({ o, acik, kayit, onChange }: { o: KasaBilgisayariOgeView; acik: boolean; kayit: boolean; onChange: (id: KasaBilgisayariOgesi, v: boolean) => void }) {
  const d = DURUM[o.durum];
  return (
    <li className="flex flex-wrap items-start gap-x-3 gap-y-1.5 py-2.5">
      <Toggle block className="min-w-0 flex-[1_1_16rem]" checked={o.istenen} disabled={!acik || kayit} onChange={(v) => onChange(o.id, v)} label={o.ad} hint={o.aciklama} />
      {/* Durum sütunu sabit genişlikte: anahtarlar satırdan satıra aynı hizada kalır; telefonda alta iner */}
      <span className="flex min-w-0 flex-col items-end gap-1 sm:w-44 sm:shrink-0 max-sm:w-full max-sm:items-start max-sm:pl-[58px]">
        <Badge tone={d.tone} dot>
          {d.label}
        </Badge>
        {o.neden && <span className="text-right text-xs leading-4 text-[var(--admin-text-mute)] [overflow-wrap:anywhere] max-sm:text-left">{o.neden}</span>}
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
  if (q.isError && !d) return <ErrorState compact title="Kasa bilgisayarı modu alınamadı" error={q.error} onRetry={() => void q.refetch()} retrying={q.isFetching} />;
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
            title: 'Kasa bilgisayarı modu açılsın mı',
            body: 'Seçili ayarlar bu bilgisayara uygulanır: AsilPOS duvar kâğıdı, güç planı, bildirimler. Önceki değerler saklanır; Eski hâline döndür ile geri gelir',
            confirmLabel: 'Modu aç',
            tone: 'primary',
          }
        : {
            title: 'Eski hâline döndürülsün mü',
            body: 'Windows ayarları moddan önceki değerlerine döner: duvar kâğıdı, güç planı, bildirimler ve öteki öğeler. Dosyalarınıza ve programlara dokunulmaz',
            confirmLabel: 'Eski hâline döndür',
          },
    );
    if (!ok) return;
    await send({ acik: on }, on ? 'Kasa bilgisayarı modu açıldı; ayarlar birkaç saniyede uygulanır' : 'Eski hâline döndürülüyor');
  };

  const setItem = (id: KasaBilgisayariOgesi, v: boolean) => void send({ acik: d.acik, ogeler: { [id]: v } }, v ? 'Öğe açıldı; birkaç saniyede uygulanır' : 'Öğe kapandı; önceki hâline döner');
  const makine = d.ogeler.filter((o) => o.bolum === 'makine');
  const kullanici = d.ogeler.filter((o) => o.bolum === 'kullanici');
  const geriAlinacak = d.acik || d.ogeler.some((o) => o.durum !== 'kapali');

  return (
    <Card
      title="Kasa bilgisayarı modu"
      subtitle="Bu Windows bilgisayarı kasa bilgisayarı gibi görünür ve davranır; her ayar geri alınabilir"
      actions={
        <Badge tone={d.acik ? 'success' : 'neutral'} dot>
          {d.acik ? 'Açık' : 'Kapalı'}
        </Badge>
      }
    >
      <div className="space-y-3 text-sm">
        <p className="text-[13px] leading-5 text-[var(--admin-text-mute)]">
          {d.yeniKurulum
            ? `Yeni kurulumda açık başladı (${fmtDateTime(d.yeniKurulum)}). Kapatırsanız Windows ayarları önceki hâline döner.`
            : d.degisti
              ? `Son değişiklik ${fmtDateTime(d.degisti)}.`
              : 'Var olan kurulumda kapalı başlar: güncelleme Windows ayarlarına dokunmaz. Açınca seçili ayarlar uygulanır.'}
        </p>
        <Toggle block checked={d.acik} disabled={saving} onChange={(v) => void setMain(v)} label="Kasa bilgisayarı modu" hint="açınca aşağıdaki seçili ayarlar uygulanır, kapatınca önceki hâline döner" />
        <div>
          <h3 className="mt-1 text-[13px] font-semibold text-[var(--admin-text-soft)]">Bilgisayar</h3>
          <ul className="divide-y divide-[var(--admin-divider)]">
            {makine.map((o) => (
              <OgeSatiri key={o.id} o={o} acik={d.acik} kayit={saving} onChange={setItem} />
            ))}
          </ul>
        </div>
        <div>
          <h3 className="mt-1 text-[13px] font-semibold text-[var(--admin-text-soft)]">Kasa ekranını açan Windows kullanıcısı</h3>
          <ul className="divide-y divide-[var(--admin-divider)]">
            {kullanici.map((o) => (
              <OgeSatiri key={o.id} o={o} acik={d.acik} kayit={saving} onChange={setItem} />
            ))}
          </ul>
        </div>
        {working(d) && (
          <Notice tone="info" role="status">
            Bilgisayar ayarları birkaç saniyede, kullanıcı ayarları kasa ekranı açıkken bir dakika içinde uygulanır
          </Notice>
        )}
        {d.sonAcilis && (
          <DefRow label="Son açılış süresi">
            {sn(d.sonAcilis.ms)} <span className="font-normal text-[var(--admin-text-mute)]">· {fmtDateTime(d.sonAcilis.at)}</span>
          </DefRow>
        )}
        <div className="rounded-[var(--r-tile)] bg-[var(--admin-surface-2)] px-3 py-2.5 text-[13px] leading-5 text-[var(--admin-text-soft)]">
          <p className="flex items-center gap-1.5 font-semibold text-[var(--admin-text)]">
            <MonitorCog aria-hidden="true" className="size-4 shrink-0" /> Otomatik oturum (isteğe bağlı, elle)
          </p>
          <p className="mt-1">
            Bilgisayar açılınca kasa ekranının parola beklemeden gelmesi için: Windows’ta Başlat › netplwiz yazın, “Kullanıcılar bu bilgisayarı kullanmak için…”
            kutusunun işaretini kaldırın ve parolayı Windows’un kendi penceresine girin. Kutu görünmüyorsa Ayarlar › Hesaplar › Oturum açma seçenekleri’nde Windows
            Hello ile oturum açma zorunluluğunu kapatın. AsilPOS parolanızı görmez ve saklamaz.
          </p>
        </div>
        {geriAlinacak && (
          <div className="flex flex-wrap gap-2 border-t border-[var(--admin-divider)] pt-3 max-sm:[&>*]:grow">
            <Button variant="dangerOutline" icon={<Undo2 className="size-4" />} loading={saving} onClick={() => void setMain(false)}>
              Eski hâline döndür
            </Button>
          </div>
        )}
      </div>
    </Card>
  );
}
