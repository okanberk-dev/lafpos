import { useQuery, useQueryClient } from '@tanstack/react-query';
import { AlertTriangle, Cable, CheckCircle2, Circle, Loader2, MinusCircle, Printer, RotateCw, Save, Wand2, XCircle } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Link } from 'react-router';
import { kisimYazisi } from '@shared/okc-kisim';
import { type ExternalMealPlan, type MealPosPlan, TOKEN_MEAL_OPERATORS, TOKEN_PAYMENT_APPS, isMealOperator } from '@shared/yemek-karti';
import { Button, buttonClass } from '@/components/ui/Button';
import { Field, Input, Select, Toggle } from '@/components/ui/Field';
import { Notice } from '@/components/ui/misc';
import { Badge, Card, DefRow } from '@/components/admin/ui';
import { errorMessage, post, put } from '@/lib/api';
import { useBoot } from '@/lib/boot';
import { cn } from '@/lib/cn';
import { isVirtualPrinter, PRINTER_CARD_ID, printerQuery, useTestReceipt } from '@/lib/deneme-fisi';
import { REMOTE } from '@/lib/remote';
import { toast } from '@/lib/toast';
import { t, useT, useDilDegeri } from '@/lib/dil';
import { tarihSaat } from '@/lib/rapor-bicim';
import { sunucuMetni } from '@/lib/sunucu-metni';

/**
 * Yazarkasa kurulumunun tek düğmeli parçaları (Yönetim › Yazarkasa POS): Token kablolu kartı (durum, "Kurulumu yap",
 * kablo takılınca kendiliğinden bağlanma), Pavo'yu tek düğmeyle kurma ve yemek kartlarının cihazdaki karşılığı.
 * Ayrıntı: docs/04-YAZARKASA.md §8.6, §9.
 */

/** `uyari`: adım bitti ama dikkat ister (fiş yazıcısı görünmüyor); kurulumu düşürmez */
export type StepStatus = 'bekliyor' | 'suruyor' | 'tamam' | 'atlandi' | 'hata' | 'uyari';
export interface SetupRun {
  device: 'tokenkablo' | 'pavo';
  running: boolean;
  ok: boolean | null;
  startedAt: number;
  finishedAt: number | null;
  steps: { key: string; label: string; status: StepStatus; detail: string | null }[];
}
export type KabloPhase = 'kapali' | 'desteklenmiyor' | 'kurulum' | 'baslatiliyor' | 'bekliyor' | 'baglaniyor' | 'bagli' | 'hata';
export interface TokenKabloStatus {
  phase: KabloPhase;
  message: string | null;
  fiscalId: string | null;
  model: 'X30TR' | '300TR' | null;
  sections: { sectionNo: number; name: string; taxPercent: number }[];
  paymentApps: number[];
  connectedAt: number | null;
  setup: SetupRun | null;
  /** Cihaz bağlandı ama bağlantı kendiliğinden geçmedi: neden (eğitim günü açık, başka cihaz seçili) */
  held?: string | null;
}

/** Kısmın kısa yazısı; İngilizcede yüzde işareti sayıdan sonra gelir ("1 · GIDA 10%") */
const kisimMetni = (dil: 'tr' | 'en', x: TokenKabloStatus['sections'][number]) => {
  const yazi = sunucuMetni(dil, kisimYazisi(x));
  return dil === 'en' ? yazi.replace(/%(\d+)$/, '$1%') : yazi;
};

const PHASE: Record<KabloPhase, { label: string; tone: 'success' | 'warning' | 'danger' | 'neutral' | 'info' }> = {
  kapali: { get label() { return t('yazarkasa.kablo.durum.kapali'); }, tone: 'neutral' },
  desteklenmiyor: { get label() { return t('yazarkasa.kablo.durum.windows'); }, tone: 'neutral' },
  kurulum: { get label() { return t('yazarkasa.kablo.durum.kurulum'); }, tone: 'warning' },
  baslatiliyor: { get label() { return t('yazarkasa.kablo.durum.basliyor'); }, tone: 'info' },
  bekliyor: { get label() { return t('yazarkasa.kablo.durum.bekliyor'); }, tone: 'warning' },
  baglaniyor: { get label() { return t('yazarkasa.kablo.durum.baglaniyor'); }, tone: 'info' },
  bagli: { get label() { return t('yazarkasa.kablo.durum.bagli'); }, tone: 'success' },
  hata: { get label() { return t('yazarkasa.kablo.durum.hata'); }, tone: 'danger' },
};

/**
 * Kurulum adımları: durum simgesi, ad, ayrıntı (hata kırmızı, uyarı sarı simgeli); sıra listeyle söylenir. Fiş
 * yazıcısı adımı bitince altında deneme fişi ve yazıcı seçimi (`PrinterStepActions`)
 */
export function SetupSteps({ run }: { run: SetupRun }) {
  const t = useT();
  const dil = useDilDegeri();
  return (
    <ol className="space-y-2" aria-live="polite">
      {run.steps.map((st) => (
        <li key={st.key} className="flex gap-2.5 text-sm">
          <span className="mt-0.5 shrink-0">
            {st.status === 'tamam' ? (
              <CheckCircle2 aria-label={t('yazarkasa.adim.tamam')} className="size-4 text-[var(--admin-success)]" />
            ) : st.status === 'uyari' ? (
              <AlertTriangle aria-label={t('yazarkasa.adim.uyari')} className="size-4 text-[var(--admin-warning)]" />
            ) : st.status === 'hata' ? (
              <XCircle aria-label={t('yazarkasa.kablo.durum.hata')} className="size-4 text-[var(--admin-danger-ink)]" />
            ) : st.status === 'suruyor' ? (
              <Loader2 aria-label={t('yazarkasa.adim.suruyor')} className="size-4 animate-spin text-[var(--admin-primary)] motion-reduce:animate-none" />
            ) : st.status === 'atlandi' ? (
              <MinusCircle aria-label={t('yazarkasa.adim.gerekmedi')} className="size-4 text-[var(--admin-text-mute)]" />
            ) : (
              <Circle aria-label={t('yazarkasa.adim.bekliyor')} className="size-4 text-[var(--admin-border-field)]" />
            )}
          </span>
          <span className="min-w-0">
            <span className={cn('font-medium', st.status === 'bekliyor' ? 'text-[var(--admin-text-mute)]' : 'text-[var(--admin-text)]')}>{sunucuMetni(dil, st.label)}</span>
            {st.status === 'atlandi' && <span className="text-[var(--admin-text-mute)]">{' '}{t('yazarkasa.adim.gerekmediEk')}</span>}
            {st.detail && <span className={cn('block text-[13px] [overflow-wrap:anywhere]', st.status === 'hata' ? 'text-[var(--admin-danger-ink)]' : 'text-[var(--admin-text-soft)]')}>{sunucuMetni(dil, st.detail)}</span>}
            {st.key === 'yazici' && (st.status === 'tamam' || st.status === 'uyari') && !REMOTE && <PrinterStepActions step={st} />}
          </span>
        </li>
      ))}
    </ol>
  );
}

/**
 * Fiş yazıcısı adımının altı: deneme fişi (Ayarlar ve yedek › Fiş yazıcısı'ndakiyle aynı, `useTestReceipt`), birden
 * çok yazıcı varsa "Yazıcıyı değiştir" (o karta götürür) ve listenin ne zaman yenilendiği. Adım koşu anının sonucudur;
 * yazıcı listesi o andan beri değiştiyse şimdiki durum da yazılır
 */
function PrinterStepActions({ step }: { step: SetupRun['steps'][number] }) {
  const t = useT();
  const dil = useDilDegeri();
  const q = useQuery(printerQuery);
  const test = useTestReceipt();
  const d = q.data;
  const real = (d?.printers ?? []).filter((p) => !isVirtualPrinter(p));
  const effective = d?.effective ?? null;
  // Koşudan sonra değişti mi: adımda başka yazıcı ya da uyarı varken şimdi yazıcı belli, ya da tersi
  const changed = !!d && (effective ? step.status !== 'tamam' || !step.detail?.startsWith(`${effective} · `) : step.status === 'tamam');
  return (
    <span className="mt-2 block space-y-2">
      {changed && (
        <span className="block text-[13px] text-[var(--admin-text)] [overflow-wrap:anywhere]">
          {effective ? t('yazarkasa.yazici.simdi', { effective }) : t('yazarkasa.yazici.belirsiz')}
        </span>
      )}
      <span className="flex flex-wrap gap-2 max-sm:[&>*]:grow">
        <Button size="sm" icon={<Printer className="size-4" />} loading={test.busy} onClick={() => void test.print(effective)}>
          {t('yazarkasa.yazici.deneme')}
        </Button>
        {real.length > 1 && (
          <Link to={`/yonetim/ayarlar#${PRINTER_CARD_ID}`} className={buttonClass('ghost', 'sm')}>
            {effective ? t('yazarkasa.yazici.degistir') : t('yazarkasa.yazici.sec')}
          </Link>
        )}
      </span>
      <span className="block text-xs text-[var(--admin-text-mute)] [overflow-wrap:anywhere]">
        {t('yazarkasa.yazici.not', { ek: d?.reportedAt ? t('yazarkasa.yazici.sonBildirim', { reportedAt: tarihSaat(d.reportedAt, dil) }) : t('yazarkasa.yazici.bildirimYok') })}
      </span>
    </span>
  );
}

/**
 * Token kablolu (Beko 300TR, X30TR): durum, cihaz, "Kurulumu yap" (Visual C++, Token kütüphanesi, köprü, gerekirse
 * sürücü, kısımlar, yemek kartları, bağlantı) ve "kablo takılınca kendiliğinden bağlan". Kurulum arka planda sürer;
 * kart durum sorgusunu sık yeniler
 */
export function TokenKabloCard({ status, active, oto, onOto, savingOto }: { status: TokenKabloStatus; active: boolean; oto: boolean; onOto: (v: boolean) => void; savingOto: boolean }) {
  const t = useT();
  const dil = useDilDegeri();
  const qc = useQueryClient();
  const [busy, setBusy] = useState<'kur' | 'yeniden' | null>(null);
  const run = status.setup;
  const running = !!run?.running;
  // Kurulum sürerken ve cihaz bağlanırken durum 1,5 sn'de bir yenilenir (canlı akış da yeniler)
  useEffect(() => {
    if (!running && status.phase !== 'baslatiliyor' && status.phase !== 'baglaniyor') return;
    const t = setInterval(() => void qc.invalidateQueries({ queryKey: ['okc', 'status'] }), 1500);
    return () => clearInterval(t);
  }, [running, status.phase, qc]);

  const act = async (what: 'kur' | 'yeniden') => {
    if (busy) return;
    setBusy(what);
    try {
      await post(what === 'kur' ? '/okc/token-kablo/kur' : '/okc/token-kablo/yeniden');
      if (what === 'yeniden') toast.ok(t('yazarkasa.kablo.yenidenBasladi'));
    } catch (e) {
      toast.err(errorMessage(e));
    } finally {
      setBusy(null);
      void qc.invalidateQueries({ queryKey: ['okc'] });
      void qc.invalidateQueries({ queryKey: ['bootstrap'] });
    }
  };
  const phase = PHASE[status.phase];
  const apps = status.paymentApps.map((id) => TOKEN_PAYMENT_APPS[id] ?? t('yazarkasa.kablo.uygulama', { id }));
  return (
    <Card
      title={t('yazarkasa.kablo.baslik')}
      subtitle={t('yazarkasa.kablo.aciklama')}
      actions={
        <Badge tone={phase.tone} dot>
          {phase.label}
        </Badge>
      }
      bodyClassName="space-y-4 text-sm"
    >
      {status.phase === 'bagli' ? (
        <div className="max-w-2xl">
          <DefRow label={t('yazarkasa.kablo.cihaz')}>
            <span className="tabular break-all">
              {status.model ?? 'Token'}
              {status.fiscalId ? ` · ${status.fiscalId}` : ''}
            </span>
          </DefRow>
          {status.sections.length > 0 && (
            <DefRow label={t('yazarkasa.kablo.kisimlar')}>
              <span className="[overflow-wrap:anywhere]">{status.sections.map((x) => kisimMetni(dil, x)).join(' · ')}</span>
            </DefRow>
          )}
          {apps.length > 0 && (
            <DefRow label={t('yazarkasa.kablo.uygulamalar')}>
              <span className="[overflow-wrap:anywhere]">{apps.join(', ')}</span>
            </DefRow>
          )}
        </div>
      ) : (
        status.message && <p className="text-[var(--admin-text-soft)] [overflow-wrap:anywhere]">{sunucuMetni(dil, status.message)}</p>
      )}
      {!active && status.phase === 'bagli' && (
        <Notice tone="info">{status.held ? t('yazarkasa.kablo.bekletildi', { neden: sunucuMetni(dil, status.held) }) : t('yazarkasa.kablo.baskaCihaz')}</Notice>
      )}
      {run && (
        <div className="rounded-[var(--r-tile)] bg-[var(--admin-surface-2)] p-4 ring-1 ring-inset ring-[var(--admin-border)]">
          <p className="mb-3 text-xs font-medium text-[var(--admin-text-mute)]">{running ? t('yazarkasa.kablo.kurulumSuruyor') : run.ok ? t('yazarkasa.kablo.kurulumTamam') : t('yazarkasa.kablo.kurulumYarim')}</p>
          <SetupSteps run={run} />
        </div>
      )}
      <Toggle
        block
        className="max-w-2xl"
        checked={oto}
        disabled={savingOto}
        onChange={onOto}
        label={t('yazarkasa.kablo.oto')}
        hint={t('yazarkasa.kablo.otoNot')}
      />
      <div className="flex flex-wrap gap-2 border-t border-[var(--admin-divider)] pt-4 max-sm:[&>*]:grow">
        <Button variant="primary" icon={<Wand2 className="size-4" />} loading={busy === 'kur' || running} disabled={!!busy || running || status.phase === 'desteklenmiyor'} onClick={() => void act('kur')}>
          {t('yazarkasa.kablo.kur')}
        </Button>
        {(status.phase === 'bekliyor' || status.phase === 'hata' || status.phase === 'bagli') && (
          <Button icon={<RotateCw className="size-4" />} loading={busy === 'yeniden'} disabled={!!busy || running} onClick={() => void act('yeniden')}>
            {t('yazarkasa.kablo.yenidenBaslat')}
          </Button>
        )}
      </div>
      <p className="flex gap-2 text-xs text-muted">
        <Cable aria-hidden="true" className="mt-px size-3.5 shrink-0" />
        <span>
          {t('yazarkasa.kablo.ayarNot')}
        </span>
      </p>
    </Card>
  );
}

/**
 * Pavo'yu tek düğmeyle kur: seri no yazılır (cihazdan okunamaz), gerisi kendiliğinden: ağda bul, kaydet, Pavo'ya geç,
 * eşleştir (cihazda onay), dene, yemek kartı ödeme araçlarını eşle
 */
export function PavoQuickSetup({ serial: initial, className }: { serial?: string | null; className?: string }) {
  const t = useT();
  const qc = useQueryClient();
  const [serial, setSerial] = useState(initial ?? '');
  const [address, setAddress] = useState('');
  const [busy, setBusy] = useState(false);
  const [run, setRun] = useState<SetupRun | null>(null);
  const [error, setError] = useState<string | null>(null);
  const go = async () => {
    if (busy) return;
    if (serial.trim().length < 3) return setError(t('yazarkasa.pavo.seriGerekli'));
    setBusy(true);
    setError(null);
    setRun(null);
    try {
      const r = await post<{ run: SetupRun }>('/okc/pavo/kur', { serial: serial.trim(), address: address.trim() || null });
      setRun(r.run);
      if (r.run.ok) toast.ok(t('yazarkasa.pavo.kuruldu'));
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
      void qc.invalidateQueries({ queryKey: ['okc'] });
      void qc.invalidateQueries({ queryKey: ['bootstrap'] });
    }
  };
  return (
    <form
      className={cn('max-w-2xl space-y-4', className)}
      onSubmit={(e) => {
        e.preventDefault();
        void go();
      }}
    >
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label={t('yazarkasa.pavo.seri')} hint={t('yazarkasa.pavo.seriNot')} error={error === t('yazarkasa.pavo.seriGerekli') ? error : null}>
          <Input value={serial} onChange={(e) => setSerial(e.target.value.toUpperCase())} placeholder="PAV860…" autoCapitalize="characters" spellCheck={false} className="tabular" />
        </Field>
        <Field label={t('yazarkasa.pavo.ip')} hint={t('yazarkasa.pavo.ipNot')}>
          <Input value={address} onChange={(e) => setAddress(e.target.value)} placeholder="192.168.1.50" inputMode="url" autoCapitalize="none" spellCheck={false} className="tabular" />
        </Field>
      </div>
      {error && error !== t('yazarkasa.pavo.seriGerekli') && (
        <Notice tone="danger" className="text-[13px] [overflow-wrap:anywhere]">
          {error}
        </Notice>
      )}
      {run && (
        <div className="rounded-[var(--r-tile)] bg-[var(--admin-surface-2)] p-4 ring-1 ring-inset ring-[var(--admin-border)]">
          <SetupSteps run={run} />
        </div>
      )}
      <div className="flex flex-wrap gap-2 max-sm:[&>*]:grow">
        <Button type="submit" variant="primary" icon={<Wand2 className="size-4" />} loading={busy}>
          {t('yazarkasa.pavo.kur')}
        </Button>
      </div>
      {busy && <p className="text-xs text-muted">{t('yazarkasa.pavo.araniyor')}</p>}
    </form>
  );
}

/**
 * Yemek kartları cihazda: her yemek kartı ödeme türünün cihazdaki karşılığı. Token'da yemek kartı uygulaması (operatör;
 * kanalı bilinen kart kendiliğinden), Pavo'da cihazın ödeme aracı (cihazın listesinden; eşlenmeyen kart cihaza gitmez).
 * Cihaz dışında (telefondan) alınan kartın eşlemesi kullanılmaz ama silinmez: satırı yolu ve fişin nasıl kesileceğini
 * söyler; tür POS'a geri alınınca eşleme hemen geçerli olur (docs/04-YAZARKASA.md §10)
 */
export function MealCardMap({
  provider,
  operatorMethods,
  pavoMediatorMethods,
  mediators,
  external = {},
  pos = {},
}: {
  provider: 'tokenkablo' | 'tokenx' | 'pavo';
  operatorMethods: Record<string, string>;
  pavoMediatorMethods: Record<string, string>;
  mediators: { id: number | null; name: string | null }[];
  /** Sunucunun kararı (`okcStatus` › `mealExternal`): cihaz dışı tür → fiş cihazdan işlem başlatmadan mı kesilir */
  external?: Record<string, ExternalMealPlan>;
  /** Sunucunun kararı (`okcStatus` › `mealPos`): POS'tan alınan tür → yazarkasaya yolu; eksik olan uyarı rengiyle */
  pos?: Record<string, MealPosPlan>;
}) {
  const t = useT();
  const boot = useBoot();
  const dil = useDilDegeri();
  const qc = useQueryClient();
  const meal = boot.paymentMethods.filter((m) => m.kind === 'yemek');
  const offDevice = new Set(meal.filter((m) => m.collectVia === 'harici').map((m) => m.id));
  const onDevice = meal.filter((m) => !offDevice.has(m.id));
  const pavo = provider === 'pavo';
  const current = pavo ? pavoMediatorMethods : operatorMethods;
  // Ödeme türü → cihazdaki no (elle eşleme; Token'da yoksa kanalından)
  const initial = () =>
    Object.fromEntries(
      meal.map((m) => {
        const hit = Object.entries(current).find(([, id]) => id === m.id)?.[0];
        const byChannel = !pavo && m.channel && TOKEN_MEAL_OPERATORS[m.channel] != null ? String(TOKEN_MEAL_OPERATORS[m.channel]) : '';
        return [m.id, hit ?? byChannel];
      }),
    );
  const [sel, setSel] = useState<Record<string, string>>(initial);
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);
  useEffect(() => {
    if (!dirty) setSel(initial());
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [current, dirty, boot.paymentMethods]);
  if (!meal.length) return null;
  const options: { value: string; label: string }[] = pavo
    ? mediators.filter((x) => x.id != null && x.id !== 1 && x.id !== 2).map((x) => ({ value: String(x.id), label: `${x.id} · ${x.name ?? t('yazarkasa.yemek.adsiz')}` }))
    : Object.entries(TOKEN_PAYMENT_APPS)
        .filter(([id]) => isMealOperator(Number(id)))
        .map(([id, name]) => ({ value: id, label: name }));
  const save = async () => {
    if (saving) return;
    const next: Record<string, string> = {};
    // Cihaz dışı türün saklı eşlemesi olduğu gibi kalır (ekranda seçilmez; kanaldan varsayılan da eklenmez)
    for (const [no, methodId] of Object.entries(current)) if (offDevice.has(methodId)) next[no] = methodId;
    const kept = Object.keys(next).length;
    for (const [methodId, no] of Object.entries(sel)) if (no && !offDevice.has(methodId)) next[no] = methodId;
    // Aynı cihaz no'su iki karta verilmez
    // uyari-kodsuz: form
    if (Object.keys(next).length !== kept + Object.entries(sel).filter(([id, no]) => no && !offDevice.has(id)).length) return toast.err(t('yazarkasa.yemek.ayniCihaz'));
    setSaving(true);
    try {
      const out = await put('/okc/settings', pavo ? { pavoMediatorMethods: next } : { operatorMethods: { ...Object.fromEntries(Object.entries(operatorMethods).filter(([, id]) => !meal.some((m) => m.id === id))), ...next } });
      qc.setQueryData(['okc', 'status'], out);
      setDirty(false);
      toast.ok(t('yazarkasa.yemek.kaydedildi'));
      void qc.invalidateQueries({ queryKey: ['bootstrap'] });
    } catch (e) {
      toast.err(errorMessage(e));
    } finally {
      setSaving(false);
    }
  };
  return (
    <Card
      title={t('yazarkasa.yemek.baslik')}
      subtitle={
        pavo
          ? t('yazarkasa.yemek.pavoAlt')
          : t('yazarkasa.yemek.tokenAlt')
      }
      bodyClassName="space-y-4"
    >
      {pavo && !options.length && onDevice.length > 0 && <p className="text-sm text-muted">{t('yazarkasa.yemek.okunmadi')}</p>}
      <div className="grid max-w-2xl gap-3 sm:grid-cols-2">
        {meal.map((m) => {
          if (offDevice.has(m.id)) {
            const saved = Object.entries(current).find(([, id]) => id === m.id)?.[0] ?? null;
            const savedLabel = saved == null ? null : pavo ? (options.find((o) => o.value === saved)?.label ?? t('yazarkasa.yemek.arac', { saved })) : (TOKEN_PAYMENT_APPS[Number(saved)] ?? saved);
            // Token'da eşlemesiz kart POS'ta kanalından gider (Multinet 1002...)
            const op = !pavo && m.channel ? TOKEN_MEAL_OPERATORS[m.channel] : undefined;
            const fallback = op != null && TOKEN_PAYMENT_APPS[op] ? t('yazarkasa.yemek.kanaldan', { TOKEN_PAYMENT_APPS: TOKEN_PAYMENT_APPS[op] }) : null;
            return <OffDeviceMeal key={m.id} name={m.name} plan={external[m.id]} saved={savedLabel ?? fallback} />;
          }
          if (pavo && !options.length) return null;
          return (
            <div key={m.id}>
              <Field label={m.name}>
                <Select
                  value={sel[m.id] ?? ''}
                  onChange={(e) => {
                    setSel({ ...sel, [m.id]: e.target.value });
                    setDirty(true);
                  }}
                >
                  <option value="">{pavo ? t('yazarkasa.yemek.gitmez') : t('yazarkasa.yemek.cihazda')}</option>
                  {options.map((o) => (
                    <option key={o.value} value={o.value}>
                      {o.label}
                    </option>
                  ))}
                </Select>
              </Field>
              {/* Kayıtlı eşlemenin yolu (Ödeme türleri satırıyla aynı karar); seçim değişip kaydedilmediyse eskimiş olur, gizlenir */}
              {!dirty && pos[m.id] && (
                <p role={pos[m.id]!.warn ? 'status' : undefined} className={cn('mt-1 text-pretty text-xs leading-4', pos[m.id]!.warn ? 'font-medium text-[var(--admin-danger-ink)]' : 'text-muted')}>
                  {sunucuMetni(dil, pos[m.id]!.note)}
                </p>
              )}
            </div>
          );
        })}
      </div>
      {(!pavo || options.length > 0) && onDevice.length > 0 && (
        <div className="flex border-t border-[var(--admin-divider)] pt-4 max-sm:[&>*]:flex-1">
          <Button variant="primary" icon={<Save className="size-4" />} loading={saving} disabled={saving || !dirty} onClick={() => void save()}>
            {t('yazarkasa.yemek.kaydet')}
          </Button>
        </div>
      )}
    </Card>
  );
}

/**
 * Cihaz dışında (telefondan) alınan yemek kartının satırı: eşleme seçilmez. Fiş cihazdan işlem başlatmadan
 * kesilebiliyorsa onu, kesilemiyorsa nedenini söyler; saklı eşleme (POS'a geri alınınca geçerli) görünür
 */
function OffDeviceMeal({ name, plan, saved }: { name: string; plan: ExternalMealPlan | undefined; saved: string | null }) {
  const t = useT();
  const dil = useDilDegeri();
  return (
    <div className="rounded-xl border border-[var(--admin-border)] px-3 py-2.5 text-sm">
      <p className="font-medium text-[var(--admin-text)]">{name}</p>
      <p className="mt-0.5 text-[13px] font-medium text-ink-2">{t('yazarkasa.yemek.disarida')}</p>
      {plan && <p className="mt-1 text-pretty text-xs leading-5 text-muted">{plan.send ? t('yazarkasa.yemek.disaridaNot') : sunucuMetni(dil, plan.reason)}</p>}
      <p className="mt-1 text-xs leading-5 text-muted">
        {saved ? t('yazarkasa.yemek.sakli', { saved }) : t('yazarkasa.yemek.sakliYok')} ·{' '}
        <Link to="/yonetim/odeme" className="font-semibold text-[var(--admin-primary-ink)] underline underline-offset-2">
          {t('yazarkasa.yemek.degistir')}
        </Link>
      </p>
    </div>
  );
}
