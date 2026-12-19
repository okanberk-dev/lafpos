import { useQuery, useQueryClient } from '@tanstack/react-query';
import { MoreHorizontal, RotateCcw, Send } from 'lucide-react';
import { type ReactNode, useState } from 'react';
import { useNavigate } from 'react-router';
import { DEMO_CESITLERI, type DemoCesidi } from '@shared/demo';
import type { DilAnahtari } from '@shared/dil';
import { PLATFORM_LABEL, type PlatformId } from '@shared/platforms';
import { SERVICE_MODES, type ServiceMode, serviceModeOf } from '@shared/service-mode';
import { AcilisEkrani } from '@/components/Acilis';
import { Button, IconButton } from '@/components/ui/Button';
import { confirmDialog } from '@/components/ui/Confirm';
import { Field, Select } from '@/components/ui/Field';
import { Modal } from '@/components/ui/Modal';
import { errorMessage } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { fetchBoot } from '@/lib/boot';
import { appUrl, asDemoPatron, enterAs, useDemo } from '@/lib/demo';
import { useT } from '@/lib/dil';
import { toast } from '@/lib/toast';

/**
 * Demo şeridi: rol ve çeşit (kafe ya da mağaza; KP-25a) değiştirme ve sıfırlama; kafede servis modu ve platform siparişi.
 * Metinler sözlükten (`demo.*`): mağaza demosu İngilizce. Uygulama şeridin altında tam yüksekliğini kullanır
 */
export function DemoFrame({ children }: { children: ReactNode }) {
  return (
    <div className="flex h-full flex-col">
      <DemoBar />
      <div className="min-h-0 flex-1">{children}</div>
    </div>
  );
}

const DEMO_PLATFORMS: PlatformId[] = ['yemeksepeti', 'getir', 'trendyol'];

// Şeridin seçimleri kit alanı: genişlik en uzun seçeneğe göre, fareyle 36 px (yönetim açıkken de), dokunmatikte 44 px
const BAR_SELECT = 'h-9 w-auto text-sm pointer-coarse:h-11 [[data-area=admin]_&]:pointer-fine:h-9';

function DemoBar() {
  const server = useDemo((s) => s.server);
  const me = useAuth((s) => s.me);
  const navigate = useNavigate();
  const qc = useQueryClient();
  // Servis modu ve deneme siparişi oturum açıkken (rol seçimi ekranında şerit yalnız rolü gösterir)
  const boot = useQuery({ queryKey: ['bootstrap'], queryFn: fetchBoot, enabled: !!me, staleTime: 5 * 60_000 });
  const mode = serviceModeOf(boot.data?.settings);
  const [sending, setSending] = useState(false);
  const [busy, setBusy] = useState(false);
  const [more, setMore] = useState(false);
  const t = useT();
  if (!server) return null;
  const kafe = server.cesit === 'kafe';

  const switchTo = async (role: string) => {
    const user = server.users.find((u) => u.role === role);
    if (!user) return;
    try {
      await enterAs(user);
      navigate('/');
    } catch (e) {
      toast.err(errorMessage(e));
    }
  };
  const switchMode = async (next: ServiceMode) => {
    try {
      await asDemoPatron('PUT', '/admin/settings', { serviceMode: next });
      await qc.invalidateQueries({ queryKey: ['bootstrap'] });
      toast.ok(t(`ayarlar.mod.${next}.ad` as DilAnahtari));
      navigate('/');
    } catch (e) {
      toast.err(errorMessage(e));
    }
  };
  // Platformdan gelmiş gibi sipariş: üstteki şeritten kabul edilir (Yemeksepeti, Getir, Trendyol Go sırayla); platformun
  // otomatik kabulü açıksa (Yönetim › Paket platformları) koşulları tutan sipariş kendiliğinden kabul edilir
  const sendOrder = async () => {
    setSending(true);
    const platform = DEMO_PLATFORMS[Math.floor(Date.now() / 1000) % DEMO_PLATFORMS.length];
    try {
      const res = await asDemoPatron<{ autoAccepted?: boolean }>('POST', `/platforms/${platform}/test-order`, {});
      await qc.invalidateQueries({ queryKey: ['platforms'] });
      toast.ok(t(res.autoAccepted ? 'demo.platform.otomatik' : 'demo.platform.geldi', { platform: PLATFORM_LABEL[platform] }));
    } catch (e) {
      toast.err(errorMessage(e));
    } finally {
      setSending(false);
    }
  };
  // Sıfırlama kitin onay penceresiyle (yıkıcı: odak Vazgeç'te); sayfa yeniden yüklenene dek düğme döner
  const reset = async () => {
    const ok = await confirmDialog({ title: t('demo.sifirlaBaslik'), body: kafe ? t('demo.sifirlaNot') : t('demo.sifirlaNotMagaza'), confirmLabel: t('demo.sifirla') });
    if (!ok) return;
    setBusy(true);
    try {
      await server.reset();
      window.location.assign(appUrl('/'));
    } catch (e) {
      setBusy(false);
      toast.err(errorMessage(e));
    }
  };
  // Çeşit değişince sayfa yeniden açılır (iki çeşidin verisi de kalır); sekmeler yeni çeşitle açılır
  const switchCesit = async (next: DemoCesidi) => {
    setBusy(true);
    try {
      await server.cesitSec(next);
      window.location.assign(appUrl('/'));
    } catch (e) {
      setBusy(false);
      toast.err(errorMessage(e));
    }
  };
  const modes = SERVICE_MODES.map((m) => (
    <option key={m} value={m}>
      {t(`ayarlar.mod.${m}.ad` as DilAnahtari)}
    </option>
  ));
  const cesitler = DEMO_CESITLERI.map((c) => (
    <option key={c} value={c}>
      {t(`demo.cesit.${c}` as DilAnahtari)}
    </option>
  ));
  const where = server.persistent ? t('demo.kalici') : t('demo.gecici');

  return (
    // Tek satır: telefonda hap, rol ve "Demo seçenekleri"; tablet ve bilgisayarda açıklama kısalır, araçlar satırda.
    // Uzaktan'ın örnek veri şeridiyle aynı dil (DemoSerit, 29 Kas 2026): kartın yüzeyi, saç teli, yumuşak turuncu "Demo"
    // hapı ve canlı nokta
    <div role="region" aria-label={t('demo.ad')} className="flex min-h-12 shrink-0 items-center gap-2 border-b border-[var(--card-line)] bg-[var(--admin-surface)] py-1 pl-3 pr-2 text-sm">
      <span className="inline-flex h-6 shrink-0 items-center gap-1.5 rounded-full bg-[var(--admin-primary-soft)] px-2.5 text-xs font-semibold text-[var(--admin-primary-ink)]">
        <span aria-hidden="true" className="size-1.5 rounded-full bg-[var(--admin-primary)] shadow-[0_0_0_3px_color-mix(in_oklab,var(--admin-primary)_22%,transparent)]" />
        {t('demo.ad')}
      </span>
      <span className="hidden min-w-0 flex-1 truncate text-[13px] text-[var(--admin-text-mute)] md:block">{where}</span>
      <span className="flex-1 md:hidden" />
      <label className="flex min-w-0 items-center gap-1.5">
        <span className="text-muted max-md:sr-only">{t('demo.rol')}</span>
        <Select value={me?.role ?? ''} aria-label={t('demo.rolEtiketi')} onChange={(e) => void switchTo(e.target.value)} className={BAR_SELECT}>
          {!me && <option value="">{t('demo.rolSecin')}</option>}
          {server.users.map((u) => (
            <option key={u.role} value={u.role}>
              {u.name}
            </option>
          ))}
        </Select>
      </label>
      <Select value={server.cesit} aria-label={t('demo.cesit')} disabled={busy} onChange={(e) => void switchCesit(e.target.value as DemoCesidi)} className={`${BAR_SELECT} max-md:hidden`}>
        {cesitler}
      </Select>
      {kafe && me && boot.data && (
        <>
          <Select value={mode} aria-label={t('demo.servisModu')} onChange={(e) => void switchMode(e.target.value as ServiceMode)} className={`${BAR_SELECT} max-md:hidden`}>
            {modes}
          </Select>
          <Button size="sm" variant="ghost" className="max-md:hidden" icon={<Send className="size-4" />} loading={sending} onClick={() => void sendOrder()} aria-label={t('demo.platformGonder')} title={t('demo.platformGonder')}>
            <span className="max-lg:sr-only">{t('demo.platform')}</span>
          </Button>
        </>
      )}
      <Button size="sm" variant="ghost" className="max-md:hidden" icon={<RotateCcw className="size-4" />} loading={busy} onClick={() => void reset()} aria-label={t('demo.sifirlaBaslik')}>
        {t('demo.sifirla')}
      </Button>
      <IconButton label={t('demo.secenekler')} className="md:hidden" onClick={() => setMore(true)}>
        <MoreHorizontal className="size-5" />
      </IconButton>
      {/* Telefonda şeride sığmayanlar: çeşit, servis modu, platform siparişi, sıfırlama */}
      <Modal open={more} onClose={() => setMore(false)} size="sm" title={t('demo.ad')} subtitle={where}>
        <div className="space-y-3 p-4">
          <Field label={t('demo.cesit')}>
            <Select
              value={server.cesit}
              disabled={busy}
              onChange={(e) => {
                setMore(false);
                void switchCesit(e.target.value as DemoCesidi);
              }}
            >
              {cesitler}
            </Select>
          </Field>
          {kafe && me && boot.data && (
            <>
              <Field label={t('demo.servisModu')}>
                <Select
                  value={mode}
                  onChange={(e) => {
                    setMore(false);
                    void switchMode(e.target.value as ServiceMode);
                  }}
                >
                  {modes}
                </Select>
              </Field>
              <Button
                block
                icon={<Send className="size-4" />}
                loading={sending}
                onClick={() => {
                  setMore(false);
                  void sendOrder();
                }}
              >
                {t('demo.platformGonder')}
              </Button>
            </>
          )}
          <Button
            block
            variant="dangerOutline"
            icon={<RotateCcw className="size-4" />}
            loading={busy}
            onClick={() => {
              setMore(false);
              // Onay bu pencere kapanıp odağı bıraktıktan sonra açılır: odak onayın Vazgeç'inde kalsın
              window.setTimeout(() => void reset(), 0);
            }}
          >
            {t('demo.sifirlaBaslik')}
          </Button>
        </div>
      </Modal>
    </div>
  );
}

/** Demo açılamadı (ör. tarayıcı WebAssembly'yi kapatmış ya da kayıtlı veri bozuk): sıfırlayıp yeniden denenir */
export function DemoFailed({ error }: { error: unknown }) {
  const t = useT();
  const [busy, setBusy] = useState(false);
  const retry = async () => {
    setBusy(true);
    await new Promise<void>((ok) => {
      try {
        const req = indexedDB.deleteDatabase('asilpos-demo');
        req.onsuccess = req.onerror = req.onblocked = () => ok();
      } catch {
        ok();
      }
    });
    window.location.assign(appUrl('/'));
  };
  // Açılış ekranının hata hâli: index.html'in ekranı söner, marka yerinde kalır
  return (
    <AcilisEkrani
      hata={{
        baslik: t('demo.acilamadi'),
        metin: errorMessage(error),
        eylem: (
          <Button variant="primary" size="lg" loading={busy} onClick={() => void retry()}>
            {t('demo.acilamadiDene')}
          </Button>
        ),
      }}
    />
  );
}
