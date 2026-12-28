import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Bike, ChevronRight, PackageSearch, Send } from 'lucide-react';
import { type ReactNode, useState } from 'react';
import { Link } from 'react-router';
import type { Dil } from '@shared/dil';
import { paraSimgesi, tl } from '@shared/money';
import {
  AUTO_ACCEPT_MAX_DEFAULT,
  AUTO_ACCEPT_MAX_LIMIT,
  AUTO_SKIP_PREFIX,
  PLATFORM_COLOR,
  PLATFORM_LABEL,
  PLATFORM_STATUS_LABEL,
  PLATFORMS,
  type PlatformId,
  type PlatformLiveStatus,
  type PlatformMode,
  type PlatformOrderStatus,
  type PlatformProductDTO,
  type PlatformSettings,
  type PlatformStoreOpen,
} from '@shared/platforms';
import { PANEL_ADI, PANEL_PLATFORMLARI, type PanelGorunumu, type PanelPlatform, panelDurumMetni } from '@shared/platform-panel';
import { addDays, fmtTime, istanbulParts } from '@shared/time';
import { Badge, Card, CARD, CODE, EmptyState, PageHeader, Segmented, type Tone } from '@/components/admin/ui';
import { PlatformBadge } from '@/components/PlatformBadge';
import { type PlatformsData, usePlatforms } from '@/components/PlatformInbox';
import { AsamaDene, useAsamaDenenir } from '@/components/PlatformStageRetry';
import { Button } from '@/components/ui/Button';
import { Field, NumberInput, Select, Toggle } from '@/components/ui/Field';
import { ErrorState, ListSkeleton, Skeleton } from '@/components/ui/misc';
import { errorMessage, get, post, put } from '@/lib/api';
import { useCan } from '@/lib/auth';
import { useBoot } from '@/lib/boot';
import { cn } from '@/lib/cn';
import { parcala, useDilDegeri, useT, t } from '@/lib/dil';
import { tarihSaat } from '@/lib/rapor-bicim';
import { sunucuMetni } from '@/lib/sunucu-metni';
import { toast } from '@/lib/toast';

/** Sınama sonucunun rengi (Bağlantı bilgileri'ndeki satırla aynı): düzeltilmesi gereken kırmızı, yeniden denenen sarı */
const PANEL_TON = { iyi: '', bilgi: '', uyari: 'text-[var(--admin-warning)]', hata: 'text-[var(--admin-danger-ink)]' } as const;

/** Anahtarların girildiği yer: Yönetim › Bağlantı bilgileri (ayarlar dosyasına yazılır, AsilPOS kendiliğinden yeniden başlar) */
function KeysLink() {
  const t = useT();
  return (
    <Link to="/yonetim/baglanti-bilgileri" className="font-semibold text-[var(--admin-primary-ink)] underline underline-offset-2">
      {t('paketPlatform.anahtarYeri')}
    </Link>
  );
}

/** Vercel'deki ayar adı kitin eş genişlikli koduyla (cümledeki yeri `{ayar}`) */
const ENV_NAME: Partial<Record<PlatformId, string>> = { yemeksepeti: 'YEMEKSEPETI_PLUGIN_SECRET', getir: 'GETIR_WEBHOOK_SECRET' };

/**
 * Gerçek bağlantı için gerekenler (calisma/arastirma/paket-platformlari, 27 Ekim 2026; docs/PAKET-PLATFORMLARI.md).
 * Kartın ana akışında değil, "Gerçek bağlantı için ne gerekir" açılırında; anahtarı tamam canlı platformda gösterilmez.
 * Anahtar panelden girilince kasa en geç 10 dakikada alır, bağlantıyı sınar, platformu kendiliğinden açar
 */
function LiveNeeds({ platform }: { platform: PlatformId }): ReactNode {
  const t = useT();
  return parcala(t(`paketPlatform.gereken.${platform}`), { ayar: <code className={CODE}>{ENV_NAME[platform]}</code>, bag: <KeysLink /> });
}

/**
 * Son 12 saatteki kararın rozeti: kabul yeşil, platformun iptali kırmızı (kayıp), ret ve süresi dolan sarı (elimizden
 * çıkan sipariş, dikkat), bekleyen bilgi
 */
const STATUS_TONE: Record<PlatformOrderStatus, Tone> = { bekliyor: 'info', kabul: 'success', ret: 'warning', iptal: 'danger', suresi_doldu: 'warning' };

/** Satırdaki zaman: bugünse yalnız saat, dünse "dün 18:50", daha eskiyse tarihiyle (eski kalem bugünmüş gibi okunmasın) */
function seenAt(ms: number, dil: Dil) {
  const today = istanbulParts(Date.now()).date;
  const day = istanbulParts(ms).date;
  return day === today ? fmtTime(ms) : day === addDays(today, -1) ? t('paketPlatform.dun', { ms: fmtTime(ms) }) : tarihSaat(ms, dil);
}

/** Kabulün hazırlık süresi: kayıttaki `reason` sunucunun sabit biçimidir (`20 dk`, otomatikse `20 dk, otomatik`) */
function hazirlikMetni(reason: string): string {
  const m = /^(\d+) dk(, otomatik)?$/.exec(reason);
  if (m) return m[2] ? t('paketPlatform.hazirlikOto', { dk: m[1]! }) : t('paketPlatform.hazirlik', { dk: m[1]! });
  return t('paketPlatform.hazirlikDiger', { reason });
}

export default function PlatformsAdmin() {
  const t = useT();
  const data = usePlatforms();
  const dil = useDilDegeri();
  const can = useCan();
  const asamaDenenir = useAsamaDenenir();
  const header = <PageHeader title={t('yonetim.bolum.platformlar.ad')} description={t('paketPlatform.aciklama')} />;
  if (!data.data)
    return (
      <>
        {header}
        {data.isError ? (
          <ErrorState className={CARD} title={t('paketPlatform.alinamadi')} error={data.error} onRetry={() => void data.refetch()} retrying={data.isFetching} />
        ) : (
          <div role="status" aria-label={t('ui.yukleniyor')} className="grid items-start gap-4 lg:grid-cols-2">
            {[0, 1, 2, 3].map((i) => (
              <Skeleton key={i} className="h-52 rounded-[var(--r-card)]" />
            ))}
          </div>
        )}
      </>
    );
  // Son 20 karar; platformun reddettiği aşaması yeniden denenebilen sipariş yoğun günde de listeden düşmez
  const recent = data.data.orders.filter((o) => o.status !== 'bekliyor').filter((o, i) => i < 20 || o.stage);
  return (
    <>
      {header}
      <div className="grid items-start gap-4 lg:grid-cols-2">
        {PLATFORMS.map((p) => (
          <PlatformCard
            key={p}
            platform={p}
            settings={data.data!.settings[p]}
            live={data.data!.live?.[p]}
            panel={data.data!.panel}
            acceptors={data.data!.acceptors ?? []}
            canEdit={can('senkron.yonet') || can('ayar.yonet')}
            canTest={can('paket.yonet')}
          />
        ))}
      </div>
      <ProductMapping canEdit={can('menu.yonet') || can('senkron.yonet')} />
      <Card title={t('paketPlatform.son12')} subtitle={t('paketPlatform.son12Alt')} className="mt-4" flush>
        {recent.length === 0 ? (
          <EmptyState bare icon={<Bike />} title={t('paketPlatform.son12Yok')}>
            {t('paketPlatform.son12YokNot')}
          </EmptyState>
        ) : (
          <ul className="divide-y divide-[var(--admin-divider)]">
            {recent.map((o) => {
              // Kabulde `reason` platforma bildirilen hazırlık süresidir ("20 dk", otomatikse "20 dk, otomatik")
              const why = o.reason ? (o.status === 'kabul' ? hazirlikMetni(o.reason) : sunucuMetni(dil, o.reason)) : null;
              const detail = [why, o.decidedBy].filter(Boolean).join(' · ');
              return (
                // Her genişlikte iki sabit satır: kim, ne zaman, ne kadar; altında karar, nedeni ve kişi
                <li key={o.id} className="space-y-1 px-4 py-2.5 text-sm sm:px-5">
                  <div className="flex items-center gap-2">
                    <PlatformBadge platform={o.platform} code={o.payload.code} />
                    <span className="tabular text-[var(--admin-text-mute)]">{fmtTime(o.receivedAt)}</span>
                    <span className="tabular ml-auto font-medium">{tl(o.payload.customerTotal)}</span>
                  </div>
                  <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-[var(--admin-text-mute)]">
                    <Badge tone={STATUS_TONE[o.status]}>{sunucuMetni(dil, PLATFORM_STATUS_LABEL[o.status])}</Badge>
                    {detail && <span>{detail}</span>}
                  </div>
                  {/* Otomatik kabul edilmedi notu hata değil (nedeni): gri; gerçek hata kırmızı */}
                  {o.lastError && <p className={cn('text-xs', o.lastError.startsWith(AUTO_SKIP_PREFIX) ? 'text-[var(--admin-text-mute)]' : 'text-[var(--admin-danger-ink)]')}>{sunucuMetni(dil, o.lastError)}</p>}
                  {/* Platformun reddettiği aşama: paketi ilerletebilen kişi buradan da yeniden dener */}
                  {o.stage?.auto && <p className="text-xs text-[var(--admin-text-mute)]">{t('platformAsama.kendiliginden')}</p>}
                  {o.stage && !o.stage.auto && asamaDenenir && <AsamaDene order={o} className="mt-1" />}
                </li>
              );
            })}
          </ul>
        )}
      </Card>
    </>
  );
}

/** Ürün eşleme: platformdan gelen her kalem (kimliğiyle) burada; eşlenmeyen ada göre eşlenir, kasada yoksa "Platform ürünü" olur */
function ProductMapping({ canEdit }: { canEdit: boolean }) {
  const t = useT();
  const dil = useDilDegeri();
  const boot = useBoot();
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ['platforms', 'products'], queryFn: () => get<{ products: PlatformProductDTO[] }>('/platforms/products') });
  const rows = q.data?.products ?? [];
  // Menüde gizli ürün de seçilebilir (eşleme onu açar); kasada karşılığı olmayan kalemin gizli satırı hariç
  const products = [...boot.products].filter((p) => p.posName !== 'PLATFORM ÜRÜNÜ').sort((a, b) => Number(a.hidden) - Number(b.hidden) || a.name.localeCompare(b.name, 'tr'));
  const save = async (row: PlatformProductDTO, productId: string | null) => {
    try {
      await put(`/platforms/products/${row.id}`, { productId });
      qc.invalidateQueries({ queryKey: ['platforms'] });
      toast.ok(productId ? t('paketPlatform.esleme.eslendi', { name: row.name }) : t('paketPlatform.esleme.kaldirildi', { name: row.name }));
    } catch (e) {
      toast.err(errorMessage(e));
    }
  };
  const unmatched = rows.filter((r) => !r.productId).length;
  return (
    <Card title={t('paketPlatform.esleme.baslik')} subtitle={t('paketPlatform.esleme.aciklama')} className="mt-4" flush actions={unmatched > 0 ? <Badge tone="warning">{t('paketPlatform.esleme.sayac', { unmatched })}</Badge> : undefined}>
      {q.isPending ? (
        <ListSkeleton rows={3} />
      ) : q.isError && !q.data ? (
        <ErrorState compact title={t('paketPlatform.esleme.alinamadi')} error={q.error} onRetry={() => void q.refetch()} retrying={q.isFetching} />
      ) : rows.length === 0 ? (
        <EmptyState bare icon={<PackageSearch />} title={t('paketPlatform.esleme.yok')}>
          {t('paketPlatform.esleme.yokNot')}
        </EmptyState>
      ) : (
        <ul className="divide-y divide-[var(--admin-divider)]">
          {rows.map((r) => (
            // Genişte rozet sabit genişlikte sütunda: farklı uzunluktaki platform adları ürün adlarını kaydırmaz, adlar alt
            // alta hizalı okunur. Telefonda rozet ve ad bir satırda, seçim altta tam genişlikte
            <li key={r.id} className="flex flex-wrap items-center gap-x-3 gap-y-2 px-4 py-2.5 text-sm sm:px-5">
              <span className="shrink-0 sm:w-32">
                <PlatformBadge platform={r.platform} />
              </span>
              <span className="min-w-0 flex-1">
                <span className="block truncate font-medium text-[var(--admin-text)]">{r.name}</span>
                {/* Platformun kimliği yalnız ipucunda: sahibe bir şey söylemez, telefonda satırı kesiyordu */}
                <span className="block truncate text-xs text-[var(--admin-text-mute)]" title={`#${r.externalId}`}>
                  {t('paketPlatform.esleme.sonSiparis', { lastSeenAt: seenAt(r.lastSeenAt, dil) })}
                </span>
              </span>
              <label className="w-full sm:w-64">
                <span className="sr-only">{t('paketPlatform.esleme.urunSec', { name: r.name })}</span>
                <Select value={r.productId ?? ''} disabled={!canEdit} onChange={(e) => void save(r, e.target.value || null)} className="[[data-area=admin]_&]:pointer-fine:h-9">
                  <option value="">{t('paketPlatform.esleme.adaGore')}</option>
                  {products.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.hidden ? t('paketPlatform.esleme.gizli', { name: p.name }) : p.name}
                    </option>
                  ))}
                </Select>
              </label>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}

/**
 * Gün açılınca restoranı açmanın bugünkü sonucu (sunucu: server/delivery/store-open.ts). Açılamadıysa ne yapılacağı
 * yazar: restoran platform uygulamasından her zaman elle açılabilir
 */
function storeOpenLine(s: PlatformStoreOpen, dil: Dil): { text: string; tone: string } {
  if (s.state === 'acildi') return { text: t('paketPlatform.restoran.acildi', { at: fmtTime(s.at) }), tone: '' };
  if (s.state === 'acikti') return { text: t('paketPlatform.restoran.acikti', { at: fmtTime(s.at) }), tone: '' };
  if (s.state === 'bekliyor') return s.error ? { text: t('paketPlatform.restoran.bekliyor', { hata: sunucuMetni(dil, s.error) }), tone: 'text-[var(--admin-warning)]' } : { text: t('paketPlatform.restoran.aciliyor'), tone: '' };
  return { text: t('paketPlatform.restoran.acilamadi', { ek: s.error ? sunucuMetni(dil, s.error) : t('paketPlatform.restoran.nedenYok') }), tone: 'text-[var(--admin-danger-ink)]' };
}

function PlatformCard({
  platform,
  settings,
  live,
  panel,
  acceptors,
  canEdit,
  canTest,
}: {
  platform: PlatformId;
  settings: PlatformsData['settings'][PlatformId];
  live?: PlatformLiveStatus;
  /** Anahtarı Asil yönetim panelinden gelen platformların bağlantı sınaması (eski sunucu göndermez) */
  panel?: PanelGorunumu;
  acceptors: { id: string; name: string }[];
  canEdit: boolean;
  canTest: boolean;
}) {
  const t = useT();
  const qc = useQueryClient();
  const boot = useBoot();
  const dil = useDilDegeri();
  const [testing, setTesting] = useState(false);
  // Seçilen kişi sonradan kapatıldıysa ya da yetkisi alındıysa listede adıyla durur: otomatik kabul onun adına çalışmaz
  const acceptorId = settings.autoAcceptUserId ?? '';
  const staleAcceptor = acceptorId && !acceptors.some((a) => a.id === acceptorId) ? (boot.users.find((u) => u.id === acceptorId)?.name ?? t('paketPlatform.silinmisKisi')) : null;
  const save = async (patch: Partial<PlatformSettings>) => {
    try {
      await put(`/platforms/${platform}`, patch);
      qc.invalidateQueries({ queryKey: ['platforms'] });
      qc.invalidateQueries({ queryKey: ['bootstrap'] });
      toast.ok(t('paketPlatform.kaydedildi', { PLATFORM_LABEL: PLATFORM_LABEL[platform] }));
    } catch (e) {
      toast.err(errorMessage(e));
    }
  };
  const test = async () => {
    setTesting(true);
    try {
      const res = await post<{ id: string; autoAccepted?: boolean }>(`/platforms/${platform}/test-order`);
      qc.invalidateQueries({ queryKey: ['platforms'] });
      toast.ok(res.autoAccepted ? t('paketPlatform.denemeKabul') : t('paketPlatform.denemeGeldi'));
    } catch (e) {
      toast.err(errorMessage(e));
    } finally {
      setTesting(false);
    }
  };
  // Yalnız sunucunun kabul edeceği modlar (seçili olan hep kalır): Deneme kurulum modunda (siparişi ciroya girer),
  // Canlı bağdaştırıcısı olan ve anahtarı bu kasada tanımlı platformda
  const modes: { value: PlatformMode; label: string }[] = [
    { value: 'kapali', label: t('paketPlatform.mod.kapali') },
    ...(boot.settings.demoMode || settings.mode === 'deneme' ? [{ value: 'deneme' as const, label: t('paketPlatform.mod.deneme') }] : []),
    ...(live?.supported && (live.configured || settings.mode === 'canli') ? [{ value: 'canli' as const, label: t('paketPlatform.mod.canli') }] : []),
  ];
  const off = settings.mode === 'kapali';
  const keysMissing = !!live?.supported && !live.configured;
  // Anahtar Asil yönetim panelinden geldiyse bağlantı sınamasının sonucu: platform neden açılmadıysa burada yazar
  const panelDurumu = (PANEL_PLATFORMLARI as readonly string[]).includes(platform) ? panel?.platformlar[platform as PanelPlatform] : undefined;
  const panelMetni = panelDurumu ? panelDurumMetni(platform as PanelPlatform, settings.mode, panelDurumu.sonuc, panel!.otomatik) : null;
  // Gün açılınca restoranı açma: yalnız restoranı açabilen platformda (Trendyol Go) ve Canlı'da; bugünün sonucu altında
  const storeOpen = settings.mode === 'canli' && live?.canOpenStore ? { on: settings.openWithDay ?? true, line: live.storeOpen ? storeOpenLine(live.storeOpen, dil) : null } : null;
  // Otomatik kabul kişisiz açılamaz (sunucu reddeder): önce paket yetkili, etkin bir kabul eden seçilir
  const needsAcceptor = !settings.autoAccept && (!acceptorId || !!staleAcceptor);
  // Başlıkta rozet yalnız canlı bağlantının durumu (mod segmentte yazıyor); yeşil ancak yoklama yanıt verince
  const liveBadge =
    settings.mode === 'canli' && live ? (
      keysMissing ? (
        <Badge tone="danger" dot>
          {t('paketPlatform.baglanti.anahtarEksik')}
        </Badge>
      ) : live.lastError ? (
        <Badge tone="danger" dot>
          {t('paketPlatform.baglanti.hata')}
        </Badge>
      ) : live.lastPollAt ? (
        <Badge tone="success" dot>
          {t('paketPlatform.baglanti.bagli')}
        </Badge>
      ) : (
        <Badge tone="info" dot>
          {t('paketPlatform.baglanti.bekliyor')}
        </Badge>
      )
    ) : undefined;
  return (
    <Card
      title={
        // Platformun adı kartın başlığı (15/600); rengi yalnız noktada (marka rengi durum renkleriyle karışmasın)
        <span className="inline-flex items-center gap-2">
          <span aria-hidden="true" className="size-2.5 shrink-0 rounded-full" style={{ background: PLATFORM_COLOR[platform] }} />
          {PLATFORM_LABEL[platform]}
        </span>
      }
      actions={liveBadge}
    >
      <div className="space-y-3">
        {modes.length > 1 ? (
          <Segmented
            label={t('paketPlatform.mod.ad', { PLATFORM_LABEL: PLATFORM_LABEL[platform] })}
            value={settings.mode}
            onChange={(mode) => {
              if (canEdit) void save({ mode });
            }}
            options={modes}
          />
        ) : (
          <p className="text-sm text-[var(--admin-text-mute)]">{keysMissing ? t('paketPlatform.mod.anahtarsiz') : t('paketPlatform.mod.desteksiz')}</p>
        )}
        {/* Modun notları tek blokta, sıkı aralıkla. Eksik anahtar yalnız Canlı seçiliyken engeldir (kırmızı), öteki
            modlarda bilgi */}
        {((modes.length > 1 && keysMissing) || (settings.mode === 'canli' && live) || (off && modes.length > 1) || panelMetni) && (
          <div className="space-y-1 text-xs text-[var(--admin-text-mute)]">
            {modes.length > 1 && keysMissing && <p className={cn(settings.mode === 'canli' && 'text-[var(--admin-danger-ink)]')}>{t('paketPlatform.mod.canliAnahtar')}</p>}
            {panelMetni && (
              <p data-panel-durum className={cn(PANEL_TON[panelMetni.ton])}>
                {sunucuMetni(dil, PANEL_ADI)}: {sunucuMetni(dil, panelMetni.metin)}
                {panelDurumu?.at ? ` · ${tarihSaat(panelDurumu.at, dil)}` : ''}
              </p>
            )}
            {settings.mode === 'canli' && live && (
              <p className={cn(live.lastError && 'text-[var(--admin-danger-ink)]')}>
                {(live.lastError ? sunucuMetni(dil, live.lastError) : null) ?? (live.lastPollAt ? t('paketPlatform.sonYoklama', { lastPollAt: tarihSaat(live.lastPollAt, dil) }) : t('paketPlatform.yoklanmadi'))}
                {live.openOrders > 0 && t('paketPlatform.acikSiparis', { openOrders: live.openOrders })}
              </p>
            )}
            {off && modes.length > 1 && <p>{t('paketPlatform.acincaNot')}</p>}
          </div>
        )}
        {/* Kapalı platformda sipariş gelmez: yalnız komisyon kalır (raporlar geçmiş siparişe bugünkü oranı uygular) */}
        {(!off || settings.commissionPct != null) && (
          // Alanlar tabandan hizalı: dar ekranda bir etiketin ipucu alta inse de iki kutu aynı satırda durur
          <div className="grid grid-cols-2 items-end gap-3">
            {!off && (
              <Field label={t('paketPlatform.hazirlikSuresi')} hint="5–120">
                <NumberInput value={settings.prepMinutes} min={5} max={120} fallback={20} disabled={!canEdit} onCommit={(prepMinutes) => void save({ prepMinutes })} />
              </Field>
            )}
            {/* Oran maliyettir: yalnız ayarı yöneten ya da maliyeti gören alır (sunucu ötekilere göndermez) */}
            {settings.commissionPct != null && (
              <Field label={t('paketPlatform.komisyon')} hint="0–60">
                <NumberInput decimals={2} value={settings.commissionPct} min={0} max={60} fallback={0} disabled={!canEdit} onCommit={(commissionPct) => void save({ commissionPct })} />
              </Field>
            )}
          </div>
        )}
        {!off && (
          // Önce kişi ve sınır, sonra anahtar: kişisiz açmaya çalışmak hata bildirimiyle bitiyordu
          <div className="space-y-3 border-t border-[var(--admin-divider)] pt-3">
            <div className="grid grid-cols-2 items-end gap-3">
              <Field label={t('paketPlatform.kabulEden')}>
                <Select value={acceptorId} disabled={!canEdit} onChange={(e) => void save({ autoAcceptUserId: e.target.value || null })}>
                  {/* Otomatik kabul açıkken kişi boşaltılamaz (sunucu reddeder): önce anahtar kapatılır */}
                  <option value="" disabled={settings.autoAccept}>
                    {t('paketPlatform.secilmedi')}
                  </option>
                  {acceptors.map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.name}
                    </option>
                  ))}
                  {staleAcceptor && <option value={acceptorId}>{t('paketPlatform.kabulEdenGecersiz', { staleAcceptor })}</option>}
                </Select>
              </Field>
              <Field label={t('paketPlatform.enYuksek', { paraSimgesi: paraSimgesi() })}>
                <NumberInput
                  value={Math.round(settings.autoAcceptMaxKurus / 100)}
                  min={1}
                  max={AUTO_ACCEPT_MAX_LIMIT / 100}
                  fallback={AUTO_ACCEPT_MAX_DEFAULT / 100}
                  disabled={!canEdit}
                  onCommit={(lira) => void save({ autoAcceptMaxKurus: lira * 100 })}
                />
              </Field>
            </div>
            <Toggle
              block
              checked={settings.autoAccept}
              disabled={!canEdit || needsAcceptor}
              onChange={(autoAccept) => void save({ autoAccept })}
              label={t('paketPlatform.otomatik')}
              hint={
                needsAcceptor
                  ? staleAcceptor
                    ? t('paketPlatform.otomatikKisi')
                    : t('paketPlatform.otomatikOnce')
                  : t('paketPlatform.otomatikNot')
              }
            />
            {settings.autoAccept && staleAcceptor && <p className="text-xs text-[var(--admin-warning)]">{t('paketPlatform.otomatikDurdu')}</p>}
          </div>
        )}
        {storeOpen && (
          <div className="space-y-1.5 border-t border-[var(--admin-divider)] pt-3">
            <Toggle
              block
              checked={storeOpen.on}
              disabled={!canEdit}
              onChange={(openWithDay) => void save({ openWithDay })}
              label={t('paketPlatform.gunAcilinca')}
              hint={t('paketPlatform.gunAcilincaNot', { PLATFORM_LABEL: PLATFORM_LABEL[platform] })}
            />
            {storeOpen.on && storeOpen.line && (
              <p data-store-open className={cn('text-xs', storeOpen.line.tone || 'text-[var(--admin-text-mute)]')}>
                {storeOpen.line.text}
              </p>
            )}
          </div>
        )}
        {/* Deneme siparişi ve kurulum notu kartın dibinde, ayarlardan satır ayracıyla ayrı */}
        {((settings.mode === 'deneme' && canTest) || settings.mode !== 'canli' || keysMissing) && (
          <div className="space-y-2 border-t border-[var(--admin-divider)] pt-3">
            {settings.mode === 'deneme' && canTest && (
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                <Button variant="soft" icon={<Send className="size-4" />} loading={testing} onClick={() => void test()}>
                  {t('paketPlatform.denemeGonder')}
                </Button>
                <span className="text-xs text-[var(--admin-text-mute)]">{t('paketPlatform.denemeNot')}</span>
              </div>
            )}
            {/* Kurulum metni yalnız henüz canlı olmayan (ya da canlıda anahtarı eksik) platformda; açılınca saç telli karoda (zemin
                beyaz kalır: içindeki ayar adlarının gri kutusu seçilir) */}
            {(settings.mode !== 'canli' || keysMissing) && (
              <details className="group text-xs">
                <summary className="inline-flex min-h-11 cursor-pointer list-none items-center gap-1 rounded-[var(--r-chip)] text-[13px] font-medium text-[var(--admin-primary-ink)] hover:underline hover:underline-offset-2 pointer-fine:min-h-8 [&::-webkit-details-marker]:hidden">
                  <ChevronRight className="size-3.5 transition-transform group-open:rotate-90 motion-reduce:transition-none" aria-hidden="true" />
                  {t('paketPlatform.gerekenler')}
                </summary>
                <p className="mt-1.5 rounded-[var(--r-tile)] p-3 leading-5 text-[var(--admin-text-soft)] ring-1 ring-inset ring-[var(--admin-border)]"><LiveNeeds platform={platform} /></p>
              </details>
            )}
          </div>
        )}
      </div>
    </Card>
  );
}
