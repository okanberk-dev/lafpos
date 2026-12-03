import { useQuery, useQueryClient } from '@tanstack/react-query';
import { AlertTriangle, Cable, CheckCircle2, Circle, Loader2, MinusCircle, Printer, RotateCw, Save, Wand2, XCircle } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Link } from 'react-router';
import { kisimYazisi } from '@shared/okc-kisim';
import { fmtDateTime } from '@shared/time';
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

const PHASE: Record<KabloPhase, { label: string; tone: 'success' | 'warning' | 'danger' | 'neutral' | 'info' }> = {
  kapali: { label: 'Kapalı', tone: 'neutral' },
  desteklenmiyor: { label: 'Windows gerekli', tone: 'neutral' },
  kurulum: { label: 'Kurulum gerekli', tone: 'warning' },
  baslatiliyor: { label: 'Başlıyor', tone: 'info' },
  bekliyor: { label: 'Kablo bekleniyor', tone: 'warning' },
  baglaniyor: { label: 'Bağlanıyor', tone: 'info' },
  bagli: { label: 'Bağlı', tone: 'success' },
  hata: { label: 'Hata', tone: 'danger' },
};

/**
 * Kurulum adımları: durum simgesi, ad, ayrıntı (hata kırmızı, uyarı sarı simgeli); sıra listeyle söylenir. Fiş
 * yazıcısı adımı bitince altında deneme fişi ve yazıcı seçimi (`PrinterStepActions`)
 */
export function SetupSteps({ run }: { run: SetupRun }) {
  return (
    <ol className="space-y-2" aria-live="polite">
      {run.steps.map((st) => (
        <li key={st.key} className="flex gap-2.5 text-sm">
          <span className="mt-0.5 shrink-0">
            {st.status === 'tamam' ? (
              <CheckCircle2 aria-label="Tamam" className="size-4 text-[var(--admin-success)]" />
            ) : st.status === 'uyari' ? (
              <AlertTriangle aria-label="Uyarı" className="size-4 text-[var(--admin-warning)]" />
            ) : st.status === 'hata' ? (
              <XCircle aria-label="Hata" className="size-4 text-[var(--admin-danger-ink)]" />
            ) : st.status === 'suruyor' ? (
              <Loader2 aria-label="Sürüyor" className="size-4 animate-spin text-[var(--admin-primary)] motion-reduce:animate-none" />
            ) : st.status === 'atlandi' ? (
              <MinusCircle aria-label="Gerekmedi" className="size-4 text-[var(--admin-text-mute)]" />
            ) : (
              <Circle aria-label="Bekliyor" className="size-4 text-[var(--admin-border-field)]" />
            )}
          </span>
          <span className="min-w-0">
            <span className={cn('font-medium', st.status === 'bekliyor' ? 'text-[var(--admin-text-mute)]' : 'text-[var(--admin-text)]')}>{st.label}</span>
            {st.status === 'atlandi' && <span className="text-[var(--admin-text-mute)]"> · gerekmedi</span>}
            {st.detail && <span className={cn('block text-[13px] [overflow-wrap:anywhere]', st.status === 'hata' ? 'text-[var(--admin-danger-ink)]' : 'text-[var(--admin-text-soft)]')}>{st.detail}</span>}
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
          {effective ? `Şu an fiş ${effective} yazıcısından çıkar` : 'Şu an fişin çıkacağı yazıcı belli değil'}
        </span>
      )}
      <span className="flex flex-wrap gap-2 max-sm:[&>*]:grow">
        <Button size="sm" icon={<Printer className="size-4" />} loading={test.busy} onClick={() => void test.print(effective)}>
          Deneme fişi yazdır
        </Button>
        {real.length > 1 && (
          <Link to={`/yonetim/ayarlar#${PRINTER_CARD_ID}`} className={buttonClass('ghost', 'sm')}>
            {effective ? 'Yazıcıyı değiştir' : 'Yazıcıyı seç'}
          </Link>
        )}
      </span>
      <span className="block text-xs text-[var(--admin-text-mute)] [overflow-wrap:anywhere]">
        {d?.reportedAt ? `Yazıcı listesi kasa bilgisayarından gelir, son bildirim ${fmtDateTime(d.reportedAt)}. ` : 'Kasa bilgisayarı henüz yazıcı bildirmedi. '}
        Liste AsilPOS Kasa açılırken, kasa açıkken de bilgisayara yeni yazıcı kurulunca yarım dakika içinde yenilenir. Az önce takılan yazıcı görünmüyorsa AsilPOS Kasa’yı kapatıp açın,
        sonra yeniden “Kurulumu yap”a basın. Deneme fişini kasa bilgisayarında basın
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
      if (what === 'yeniden') toast.ok('Token köprüsü yeniden başlatıldı');
    } catch (e) {
      toast.err(errorMessage(e));
    } finally {
      setBusy(null);
      void qc.invalidateQueries({ queryKey: ['okc'] });
      void qc.invalidateQueries({ queryKey: ['bootstrap'] });
    }
  };
  const phase = PHASE[status.phase];
  const apps = status.paymentApps.map((id) => TOKEN_PAYMENT_APPS[id] ?? `Uygulama ${id}`);
  return (
    <Card
      title="Token kablolu (Beko 300TR, X30TR)"
      subtitle="Cihaz kasa bilgisayarına kabloyla bağlanır; internet ve Token hesabı gerekmez"
      actions={
        <Badge tone={phase.tone} dot>
          {phase.label}
        </Badge>
      }
      bodyClassName="space-y-4 text-sm"
    >
      {status.phase === 'bagli' ? (
        <div className="max-w-2xl">
          <DefRow label="Cihaz">
            <span className="tabular break-all">
              {status.model ?? 'Token'}
              {status.fiscalId ? ` · ${status.fiscalId}` : ''}
            </span>
          </DefRow>
          {status.sections.length > 0 && (
            <DefRow label="Kısımlar">
              <span className="[overflow-wrap:anywhere]">{status.sections.map((x) => kisimYazisi(x)).join(' · ')}</span>
            </DefRow>
          )}
          {apps.length > 0 && (
            <DefRow label="Ödeme uygulamaları">
              <span className="[overflow-wrap:anywhere]">{apps.join(', ')}</span>
            </DefRow>
          )}
        </div>
      ) : (
        status.message && <p className="text-[var(--admin-text-soft)] [overflow-wrap:anywhere]">{status.message}</p>
      )}
      {!active && status.phase === 'bagli' && (
        <Notice tone="info">{status.held ? `${status.held}. “Kurulumu yap” bağlantıyı hemen Token kabloluya geçirir` : 'Cihaz bağlı ama bağlantı başka cihazda: “Kurulumu yap” bağlantıyı Token kabloluya geçirir'}</Notice>
      )}
      {run && (
        <div className="rounded-[var(--r-tile)] bg-[var(--admin-surface-2)] p-4 ring-1 ring-inset ring-[var(--admin-border)]">
          <p className="mb-3 text-xs font-medium text-[var(--admin-text-mute)]">{running ? 'Kurulum sürüyor' : run.ok ? 'Kurulum tamamlandı' : 'Kurulum yarım kaldı'}</p>
          <SetupSteps run={run} />
        </div>
      )}
      <Toggle
        block
        className="max-w-2xl"
        checked={oto}
        disabled={savingOto}
        onChange={onOto}
        label="Kablo takılınca kendiliğinden bağlan"
        hint="Cihaz takılınca kısımlar ve yemek kartları eşlenir; yazarkasa kapalıysa ya da eğitim cihazındaysa (gün açık değilken) bağlantı Token kabloluya geçer"
      />
      <div className="flex flex-wrap gap-2 border-t border-[var(--admin-divider)] pt-4 max-sm:[&>*]:grow">
        <Button variant="primary" icon={<Wand2 className="size-4" />} loading={busy === 'kur' || running} disabled={!!busy || running || status.phase === 'desteklenmiyor'} onClick={() => void act('kur')}>
          Kurulumu yap
        </Button>
        {(status.phase === 'bekliyor' || status.phase === 'hata' || status.phase === 'bagli') && (
          <Button icon={<RotateCw className="size-4" />} loading={busy === 'yeniden'} disabled={!!busy || running} onClick={() => void act('yeniden')}>
            Köprüyü yeniden başlat
          </Button>
        )}
      </div>
      <p className="flex gap-2 text-xs text-muted">
        <Cable aria-hidden="true" className="mt-px size-3.5 shrink-0" />
        <span>
          300TR: Menü › Ayarlar › Harici Cihaz Modu › GMP3 › TOKENX CONNECT, kablo beşikte RS232’de, cihaz satış ekranında. X30TR: kablo soldaki Type-C’de, Satış Uygulamaları’ndan
          “TokenX Connect Uygulaması (Kablolu)” açık; cihazdaki izin sorusunu onaylayın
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
  const qc = useQueryClient();
  const [serial, setSerial] = useState(initial ?? '');
  const [address, setAddress] = useState('');
  const [busy, setBusy] = useState(false);
  const [run, setRun] = useState<SetupRun | null>(null);
  const [error, setError] = useState<string | null>(null);
  const go = async () => {
    if (busy) return;
    if (serial.trim().length < 3) return setError('Seri numarasını yazın');
    setBusy(true);
    setError(null);
    setRun(null);
    try {
      const r = await post<{ run: SetupRun }>('/okc/pavo/kur', { serial: serial.trim(), address: address.trim() || null });
      setRun(r.run);
      if (r.run.ok) toast.ok('Pavo kuruldu ve eşleştirildi');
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
        <Field label="Seri numarası" hint="Cihazda Terminal Ayarları › Seri Numarası (PAV ile başlar)" error={error === 'Seri numarasını yazın' ? error : null}>
          <Input value={serial} onChange={(e) => setSerial(e.target.value.toUpperCase())} placeholder="PAV860…" autoCapitalize="characters" spellCheck={false} className="tabular" />
        </Field>
        <Field label="IP adresi (isteğe bağlı)" hint="Boşsa cihaz ağda aranır">
          <Input value={address} onChange={(e) => setAddress(e.target.value)} placeholder="192.168.1.50" inputMode="url" autoCapitalize="none" spellCheck={false} className="tabular" />
        </Field>
      </div>
      {error && error !== 'Seri numarasını yazın' && (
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
          Pavo’yu kur
        </Button>
      </div>
      {busy && <p className="text-xs text-muted">Cihaz aranıyor ve eşleştiriliyor; cihazdaki onay ekranını onaylayın (en çok 2 dakika)</p>}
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
  const boot = useBoot();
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
    ? mediators.filter((x) => x.id != null && x.id !== 1 && x.id !== 2).map((x) => ({ value: String(x.id), label: `${x.id} · ${x.name ?? 'Adsız'}` }))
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
    if (Object.keys(next).length !== kept + Object.entries(sel).filter(([id, no]) => no && !offDevice.has(id)).length) return toast.err('Aynı cihaz karşılığı iki yemek kartına verilemez');
    setSaving(true);
    try {
      const out = await put('/okc/settings', pavo ? { pavoMediatorMethods: next } : { operatorMethods: { ...Object.fromEntries(Object.entries(operatorMethods).filter(([, id]) => !meal.some((m) => m.id === id))), ...next } });
      qc.setQueryData(['okc', 'status'], out);
      setDirty(false);
      toast.ok('Yemek kartı eşlemesi kaydedildi');
      void qc.invalidateQueries({ queryKey: ['bootstrap'] });
    } catch (e) {
      toast.err(errorMessage(e));
    } finally {
      setSaving(false);
    }
  };
  return (
    <Card
      title="Yemek kartları cihazda"
      subtitle={
        pavo
          ? 'Eşlenen yemek kartı kasada seçilince cihaza o ödeme aracıyla gider; eşlenmeyen kart AsilPOS’a yazılır. Liste cihazdan gelir (“Bağlantıyı dene”)'
          : 'Kasada seçilen yemek kartı cihazda o uygulamayla açılır ve bilgi fişi kesilir; eşlenmezse kasiyer cihazda seçer'
      }
      bodyClassName="space-y-4"
    >
      {pavo && !options.length && onDevice.length > 0 && <p className="text-sm text-muted">Cihazın ödeme araçları henüz okunmadı: Pavo kartında “Bağlantıyı dene”ye basın</p>}
      <div className="grid max-w-2xl gap-3 sm:grid-cols-2">
        {meal.map((m) => {
          if (offDevice.has(m.id)) {
            const saved = Object.entries(current).find(([, id]) => id === m.id)?.[0] ?? null;
            const savedLabel = saved == null ? null : pavo ? (options.find((o) => o.value === saved)?.label ?? `Araç ${saved}`) : (TOKEN_PAYMENT_APPS[Number(saved)] ?? saved);
            // Token'da eşlemesiz kart POS'ta kanalından gider (Multinet 1002...)
            const op = !pavo && m.channel ? TOKEN_MEAL_OPERATORS[m.channel] : undefined;
            const fallback = op != null && TOKEN_PAYMENT_APPS[op] ? `${TOKEN_PAYMENT_APPS[op]} (komisyon kanalından)` : null;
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
                  <option value="">{pavo ? 'Cihaza gitmez' : 'Cihazda seçilir'}</option>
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
                  {pos[m.id]!.note}
                </p>
              )}
            </div>
          );
        })}
      </div>
      {(!pavo || options.length > 0) && onDevice.length > 0 && (
        <div className="flex border-t border-[var(--admin-divider)] pt-4 max-sm:[&>*]:flex-1">
          <Button variant="primary" icon={<Save className="size-4" />} loading={saving} disabled={saving || !dirty} onClick={() => void save()}>
            Eşlemeyi kaydet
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
  return (
    <div className="rounded-xl border border-[var(--admin-border)] px-3 py-2.5 text-sm">
      <p className="font-medium text-[var(--admin-text)]">{name}</p>
      <p className="mt-0.5 text-[13px] font-medium text-ink-2">Cihaz dışında alınıyor: eşleme kullanılmıyor</p>
      {plan && <p className="mt-1 text-pretty text-xs leading-5 text-muted">{plan.send ? 'Kasada seçilince fiş yazarkasadan yemek kartı bilgi fişi olarak çıkar; cihazda kart işlemi başlamaz' : plan.reason}</p>}
      <p className="mt-1 text-xs leading-5 text-muted">
        {saved ? `Saklı eşleme: ${saved} (POS’a geri alınınca geçerli)` : 'Saklı eşleme yok'} ·{' '}
        <Link to="/yonetim/odeme" className="font-semibold text-[var(--admin-primary-ink)] underline underline-offset-2">
          Ödeme türlerinden değiştirin
        </Link>
      </p>
    </div>
  );
}
