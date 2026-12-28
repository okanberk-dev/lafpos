import { Check, Copy, X } from 'lucide-react';
import { useEffect, useRef } from 'react';
import { useLocation } from 'react-router';
import { KopyaKutusu, useKopyala } from '@/components/ui/Kopyala';
import { kodEki, type UyariKod } from '@shared/uyari-kodlari';
import { cn } from './cn';
import { useDilDegeri, useT } from './dil';
import { useMediaQuery } from './hooks';
import { musteriEkrani } from './ortam';
import { gorunenBildirimler, type Toast, type ToastOptions, type Tone, useToasts } from './toastStore';

export type { ToastAction, ToastOptions } from './toastStore';

/**
 * Kısa geri bildirim. `toast.ok('Ayarlar kaydedildi')`; geri alınabilen eylemde onay penceresi yerine:
 *   toast.ok('3 ürün silindi', { action: { label: 'Geri al', run: () => cart.restore(saved) } })
 * Dönen kimlikle erken kapatılır: `toast.dismiss(id)`.
 */
export const toast = {
  ok: (text: string, opts?: ToastOptions) => useToasts.getState().push({ tone: 'ok', text, ...opts }),
  err: (text: string, opts?: ToastOptions) => useToasts.getState().push({ tone: 'err', text, ...opts }),
  info: (text: string, opts?: ToastOptions) => useToasts.getState().push({ tone: 'info', text, ...opts }),
  warn: (text: string, opts?: ToastOptions) => useToasts.getState().push({ tone: 'warn', text, ...opts }),
  dismiss: (id: number) => useToasts.getState().leave(id),
};

// Mürekkep zeminli bildirimde odak halkası beyaz (açık temada da gece zemininde durur); koyu temada yüzen yüzeyde turuncu
const NIGHT_FOCUS = '[--focus:var(--admin-on-ink)] dark:[--focus:var(--admin-primary)]';
const tones: Record<Tone, string> = {
  // Dört ton da aynı mürekkep zeminli kart; durum rengi (yeşil, kırmızı, sarı) yalnız ikon karosunda: açık karo, koyu
  // işaret (mürekkepte de gecede de karo kartın zemininden belirgin, işaret karoda 4.5:1 üstü). Bilgi renksiz. Koyu
  // temada mürekkep zeminde kaybolur: yüzen yüzey
  ok: `${NIGHT_FOCUS} bg-night text-white [&_.toast-ic]:bg-success-300 [&_.toast-ic]:text-night dark:border dark:border-[var(--admin-border-strong)] dark:bg-[var(--surface-raised)] dark:text-ink dark:[&_.toast-ic]:bg-[var(--admin-success)] dark:[&_.toast-ic]:text-[var(--admin-on-ink)]`,
  err: `${NIGHT_FOCUS} bg-night text-white [&_.toast-ic]:bg-danger-300 [&_.toast-ic]:text-night dark:border dark:border-[var(--admin-border-strong)] dark:bg-[var(--surface-raised)] dark:text-ink dark:[&_.toast-ic]:bg-[var(--admin-danger-ink)] dark:[&_.toast-ic]:text-[var(--admin-on-ink)]`,
  info: `${NIGHT_FOCUS} bg-night text-white [&_.toast-ic]:bg-white/14 [&_.toast-ic]:text-white dark:border dark:border-[var(--admin-border-strong)] dark:bg-[var(--surface-raised)] dark:text-ink dark:[&_.toast-ic]:bg-[var(--admin-panel)] dark:[&_.toast-ic]:text-ink`,
  warn: `${NIGHT_FOCUS} bg-night text-white [&_.toast-ic]:bg-warn-300 [&_.toast-ic]:text-night dark:border dark:border-[var(--admin-border-strong)] dark:bg-[var(--surface-raised)] dark:text-ink dark:[&_.toast-ic]:bg-[var(--admin-warning)] dark:[&_.toast-ic]:text-[var(--admin-on-ink)]`,
};

/**
 * İkon karosunun işareti (rare-ui toast'tan): tik (oldu), çarpı (hata), ünlem (uyarı), i (bilgi). Çizgiler `pathLength`
 * 1 ile çizilerek gelir, noktalar büyüyerek (index.css `.toast-tile`); hareket azaltmada hemen yerinde
 */
function Glyph({ tone }: { tone: Tone }) {
  const draw = { className: 'draw', pathLength: 1 } as const;
  const dot = { className: 'dot', r: 1.6, fill: 'currentColor', stroke: 'none' } as const;
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={3} strokeLinecap="round" strokeLinejoin="round" className="size-4">
      {tone === 'ok' && <path {...draw} d="M6 12.5l4 4 8-9" />}
      {tone === 'err' && (
        <>
          <path {...draw} d="M7.5 7.5l9 9" />
          <path {...draw} d="M16.5 7.5l-9 9" />
        </>
      )}
      {tone === 'warn' && (
        <>
          <path {...draw} d="M12 6v7" />
          <circle {...dot} cx="12" cy="18" />
        </>
      )}
      {tone === 'info' && (
        <>
          <circle {...dot} cx="12" cy="6.25" />
          <path {...draw} d="M12 11v7" />
        </>
      )}
    </svg>
  );
}

/**
 * Kodlu uyarının metni ve Kopyala'sı: kod satır sonunda bölünmez, düğme metnin altında (telefonda cümle daralmasın).
 * "Geri al" kendi yerinde kalır, bu ikinci düğmedir
 */
function KodluMetin({ t, kod }: { t: Toast; kod: UyariKod }) {
  const tt = useT();
  const dil = useDilDegeri();
  const k = useKopyala({ kod, kayit: t.kayit, at: t.at });
  const ek = kodEki(dil, kod, t.kayit);
  const govde = t.text.endsWith(ek) ? t.text.slice(0, -ek.length).trimEnd() : t.text;
  return (
    <span className="min-w-0 flex-1 pt-1.5">
      {/* Yinelenince yeniden kurulur: ekran okuyucu bir daha söyler, düğme ve kutu yerinde kalır */}
      <span key={t.yineleme ?? 0} className="block leading-snug">
        {govde} <span className="whitespace-nowrap opacity-75">{ek}</span>
      </span>
      <button
        type="button"
        tabIndex={t.leaving ? -1 : undefined}
        aria-disabled={t.leaving || undefined}
        onClick={() => void k.kopyala()}
        className="mb-0.5 mt-1.5 inline-flex min-h-9 items-center gap-1.5 rounded-[10px] bg-white/12 px-3 text-[13px] font-semibold transition-colors hover:bg-white/20 focus-visible:-outline-offset-2 pointer-coarse:min-h-11 dark:bg-[var(--admin-panel)] dark:hover:bg-[var(--admin-border)]"
      >
        {k.durum === 'alindi' ? <Check aria-hidden="true" className="size-4" /> : <Copy aria-hidden="true" className="size-4" />}
        {tt(k.durum === 'alindi' ? 'uyariKod.kopyalandi' : 'uyariKod.kopyala')}
      </button>
      {k.durum === 'kutu' && <KopyaKutusu metin={k.metin} satir={4} className="mt-1 pb-1" />}
    </span>
  );
}

/**
 * Bildirim kartı (dışa açık: testler sunucuda çizer). `gizli`: yer açılana dek çizilmez ama kurulu durur (açık kopya kutusu
 * kaybolmaz). Hata, uyarı ve "Geri al" görünmeden bitmez: süresi gizliyken durur. Kodlu olanın da: Son uyarılar'da yalnız
 * kodu kalır, nedeni ("Latte tükendi") yalnız kartta yazar
 */
export function ToastItem({ t, gizli = false }: { t: Toast; gizli?: boolean }) {
  const tt = useT();
  const leave = useToasts((s) => s.leave);
  const act = useToasts((s) => s.act);
  const tut = useToasts((s) => s.tut);
  // Sayaç üzerine gelince ve odaktayken durur, ayrılınca kalan süreyle sürer
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const remaining = useRef(t.duration);
  const startedAt = useRef(0);
  // `touch`: kodlu uyarıya dokunuldu, kişi okuyor ya da kopyalıyor; kapatana dek durur
  const holds = useRef({ hover: false, focus: false, touch: false, sira: false });
  const run = () => {
    if (timer.current || Object.values(holds.current).some(Boolean)) return;
    startedAt.current = Date.now();
    timer.current = setTimeout(() => leave(t.id), Math.max(800, remaining.current));
  };
  const pause = () => {
    if (!timer.current) return;
    clearTimeout(timer.current);
    timer.current = null;
    remaining.current -= Date.now() - startedAt.current;
  };
  const hold = (k: 'hover' | 'focus' | 'touch' | 'sira', on: boolean) => {
    holds.current[k] = on;
    if (on) pause();
    else run();
  };
  useEffect(() => {
    run();
    return () => {
      // Söküm sonrası yeniden kurulumda (StrictMode) run() yeni sayaç kurabilsin
      if (timer.current) clearTimeout(timer.current);
      timer.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  // Aynı uyarı yinelendi: süre baştan (dokunulmuş kart yine durur)
  useEffect(() => {
    if (!t.yineleme) return;
    pause();
    remaining.current = t.duration;
    run();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [t.yineleme]);
  const siradaBekler = gizli && (t.tone === 'err' || t.tone === 'warn' || !!t.action);
  useEffect(() => {
    hold('sira', siradaBekler);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [siradaBekler]);

  return (
    <div
      hidden={gizli}
      onPointerEnter={() => hold('hover', true)}
      onPointerLeave={() => hold('hover', false)}
      onPointerDown={
        t.kod
          ? () => {
              hold('touch', true);
              tut(t.id);
            }
          : undefined
      }
      onFocus={() => hold('focus', true)}
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) hold('focus', false);
      }}
      // Kapanırken (150 ms) dokunuşu yine bildirim alır, hiçbir şey olmaz: act() ve leave() kapanmakta olanı yok sayar
      // ("Geri al"a çift dokunuş eylemi iki kez çalıştırmaz). inert ya da pointer-events-none dokunuşu alttaki ürüne,
      // pencerenin arka planına geçirirdi
      // Kart köşesi = karonun köşesi (10) + iç pay (8): köşeler eş merkezli (rare-ui kartının oranı, Keel'in 18'i)
      data-tone={t.tone}
      className={cn('pointer-events-auto max-w-md items-start gap-3 rounded-[var(--r-card)] p-2 text-sm font-medium shadow-[var(--shadow-pop)] md:max-w-sm', gizli ? 'hidden' : 'flex', tones[t.tone], t.leaving ? 'toast-out' : 'toast-in')}
    >
      {/* İkon karosu: durum rengi yalnız burada; işaret çizilerek gelir, uyarı yinelenince yeniden çizilir */}
      <span key={`im-${t.yineleme ?? 0}`} aria-hidden="true" className="toast-ic toast-tile grid size-8 shrink-0 place-items-center rounded-[10px]">
        <Glyph tone={t.tone} />
      </span>
      {t.kod ? <KodluMetin t={t} kod={t.kod} /> : <span className="flex min-h-8 flex-1 items-center py-1 leading-snug">{t.text}</span>}
      {t.action && (
        <button
          type="button"
          tabIndex={t.leaving ? -1 : undefined}
          aria-disabled={t.leaving || undefined}
          onClick={() => act(t.id)}
          className="-my-0.5 min-h-9 shrink-0 rounded-[10px] bg-white/12 px-3 text-[13px] font-semibold transition-colors hover:bg-white/20 focus-visible:-outline-offset-2 pointer-coarse:-my-1.5 pointer-coarse:min-h-11 pointer-coarse:min-w-11 dark:bg-[var(--admin-panel)] dark:hover:bg-[var(--admin-border)]"
        >
          {t.action.label}
        </button>
      )}
      <button
        type="button"
        tabIndex={t.leaving ? -1 : undefined}
        onClick={() => leave(t.id)}
        aria-label={tt('ui.kapat')}
        className="-my-0.5 -mr-0.5 grid size-9 shrink-0 place-items-center rounded-[10px] opacity-70 transition-opacity hover:opacity-100 focus-visible:-outline-offset-2 pointer-coarse:-my-1.5 pointer-coarse:-mr-1.5 pointer-coarse:size-11"
      >
        <X aria-hidden="true" className="size-4" />
      </button>
    </div>
  );
}

/** Yan yana iki uyarının sığdığı ekran; telefonda (yatay telefon dahil) bir uyarı ve kalanın sayısı */
const GENIS = '(min-width: 768px) and (min-height: 500px)';

export function Toaster() {
  const list = useToasts((s) => s.list);
  const sinir = useMediaQuery(GENIS) ? 2 : 1;
  const { pathname } = useLocation();
  // Müşterinin gördüğü ekranda personelin bildirimi çizilmez (çağrı, müşteri ekranı)
  return musteriEkrani(pathname) ? null : <Bildirimler list={list} sinir={sinir} />;
}

/** Bildirimlerin yeri ve sırası (dışa açık: testler sunucuda çizer) */
export function Bildirimler({ list, sinir }: { list: Toast[]; sinir: number }) {
  const tt = useT();
  const calm = list.filter((t) => t.tone === 'ok' || t.tone === 'info');
  const urgent = list.filter((t) => t.tone === 'err' || t.tone === 'warn');
  const sakin = gorunenBildirimler(calm, sinir);
  const acil = gorunenBildirimler(urgent, sinir);
  return (
    // Telefonda alt sekmenin üstü (başparmak): sekme çubuğu 57 px artı ev çubuğu payı, bildirim 72 px artı aynı pay
    // (ev çubuklu iPhone'da da sekme ikonlarının hapına binmez). Ekranın altında `data-action-bar` işaretli eylem
    // şeridi varsa bildirim o şeridin de üstünde durur: şeridin boyunu bilen ekran onu html'de `--action-bar-h` yazar
    // (adisyon: hızlı işlemler ve bir ya da iki satırlık eylem şeridi, telefonda sepet çubuğu; ölçülür), bilmeyen için
    // 6rem (Roller ve yetkiler'in kaydetme şeridi). Hesap yazdır, Gönder ve Öde örtülmez. Kapanış hatırlatması varken
    // (dokun üstünde, akışta) onun boyu da eklenir (`--closing-card-h`, components/ClosingReminder.tsx). Tablet ve bilgisayarda
    // üst orta (`data-toast-ust` işaretli ekranda telefonda da, Etiket bas: alttaki soru ve liste örtülmez): başlık solda, eylemler sağda, orta boş (sağ üst arama kutusunu, sayfa düğmelerini ve tam ekran
    // pencerenin Kapat'ını örtmesin). İki canlı bölge: başarı ve bilgi sırayı bekler, hata ve uyarı hemen okunur
    <div className="pointer-events-none fixed inset-x-0 bottom-[calc(4.5rem+var(--closing-card-h,0px)+env(safe-area-inset-bottom))] max-md:[html:has([data-action-bar])_&]:bottom-[calc(4.5rem+var(--closing-card-h,0px)+var(--action-bar-h,6rem)+env(safe-area-inset-bottom))] max-md:[html:has([data-toast-ust])_&]:!bottom-auto max-md:[html:has([data-toast-ust])_&]:top-[max(0.75rem,env(safe-area-inset-top))] z-[60] flex flex-col items-center gap-2 px-4 md:bottom-auto md:top-3">
      <div role="alert" aria-live="assertive" className="flex w-full flex-col items-center gap-2">
        {urgent.map((t) => (
          <ToastItem key={t.id} t={t} gizli={!acil.gorunen.has(t.id)} />
        ))}
      </div>
      {acil.kalan > 0 && (
        <p data-uyari-daha className="rounded-full bg-night px-3 py-1 text-[13px] font-semibold text-white shadow-[var(--shadow-pop)] dark:border dark:border-[var(--admin-border-strong)] dark:bg-[var(--surface-raised)] dark:text-ink">
          {tt(acil.kalan === 1 ? 'uyariKod.dahaBir' : 'uyariKod.daha', { n: acil.kalan })}
        </p>
      )}
      <div role="status" aria-live="polite" className="flex w-full flex-col items-center gap-2">
        {calm.map((t) => (
          <ToastItem key={t.id} t={t} gizli={!sakin.gorunen.has(t.id)} />
        ))}
      </div>
    </div>
  );
}
