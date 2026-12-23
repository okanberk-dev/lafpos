import { useProfil } from '@/lib/profilKapisi';
import { rolAnahtari } from '@shared/profil-ekranlari';
import { useQuery } from '@tanstack/react-query';
import { CircleQuestionMark, Coffee, CornerDownLeft, Lock, LogOut, Moon, Plus, Search, Sun, UserPlus, UserRound } from 'lucide-react';
import { type ReactNode, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useLocation, useNavigate } from 'react-router';
import { tlShort } from '@shared/money';
import { ROLE_LABELS, type Role } from '@shared/permissions';
import { get } from '@/lib/api';
import { useAuth, useCan } from '@/lib/auth';
import { useBoot } from '@/lib/boot';
import { cn } from '@/lib/cn';
import { trapTab } from '@/lib/focus';
import { cevir, cevirisiVar } from '@shared/dil';
import { parcala, useDilDegeri, useHesapDili, useT } from '@/lib/dil';
import { navAllowed, navFor, navMetni } from '@/lib/nav';
import { useBarEnabled, useServiceMode } from '@/lib/serviceMode';
import { fold, useShell } from '@/lib/shell';
import { resolveDark } from '@/lib/bootDark';
import { useUzaktanErisim } from '@/lib/kontrol';
import { REMOTE, remoteNav, useRemoteSignOut } from '@/lib/remote';
import { setBarTheme, useTheme } from '@/lib/theme';
import { confirmLeave } from '@/lib/unsavedGuard';
import { visibleSections } from './admin/sections';
import { Button } from '@/components/ui/Button';

/** Grubun kimliği; adı ekranın dilinde (`palet.grup.<kimlik>`) */
type Grup = 'ekran' | 'yonetim' | 'yardim' | 'eylem' | 'urun' | 'kisi';

interface Entry {
  id: string;
  group: Grup;
  label: string;
  hint?: string;
  icon: ReactNode;
  keywords?: string;
  run: () => void;
}

/**
 * Komut paleti (⌘K / Ctrl K): ekranlara, yönetim bölümlerine, ürünlere ve personele atlar; sık eylemleri
 * çalıştırır. Innex tarifinin önerisi (§1.2 "üst çubukta ⌘K"); Türkçe harfleri katlayarak arar. Metinler ekranın dilinde
 * (KS37; sözlükte `palet.`); ekran adları menüyle aynı (`navMetni`), yönetim bölümleri kenar çubuğuyla aynı
 */
export function CommandPalette() {
  const open = useShell((s) => s.paletteOpen);
  const setOpen = useShell((s) => s.setPalette);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLocaleLowerCase('en') === 'k') {
        e.preventDefault();
        setOpen(!useShell.getState().paletteOpen);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [setOpen]);

  if (!open) return null;
  return createPortal(<Palette onClose={() => setOpen(false)} />, document.body);
}

function Palette({ onClose }: { onClose: () => void }) {
  const boot = useBoot();
  const can = useCan();
  const navigate = useNavigate();
  const logout = useAuth((s) => s.logout);
  const { theme, setTheme } = useTheme();
  const barDark = useTheme((s) => s.force === 'dark');
  const onBar = useLocation().pathname === '/mutfak';
  const mode = useServiceMode();
  const bar = useBarEnabled();
  const profil = useProfil();
  const remoteSignOut = useRemoteSignOut();
  const erisim = useUzaktanErisim();
  const t = useT();
  const dil = useDilDegeri();
  const hesapDili = useHesapDili();
  const [q, setQ] = useState('');
  const [active, setActive] = useState(0);
  const input = useRef<HTMLInputElement>(null);
  const list = useRef<HTMLUListElement>(null);
  const dialog = useRef<HTMLDivElement>(null);
  /** Basış karartmada mı başladı: kapanış click'te (Modal gibi), aynı dokunuş alttaki öğeye düşmesin */
  const downOnBackdrop = useRef(false);
  const users = useQuery({ queryKey: ['users', 'admin'], queryFn: () => get<{ id: string; name: string; role: Role; active: boolean }[]>('/admin/users'), enabled: can('personel.yonet'), staleTime: 60_000 });

  // Kapanınca odak açan öğeye döner (⌘K'ya basılan alan, sol menüdeki büyüteç)
  useEffect(() => {
    const opener = document.activeElement as HTMLElement | null;
    input.current?.focus();
    return () => {
      if (opener?.isConnected) opener.focus?.();
    };
  }, []);

  const go = (to: string) => async () => {
    onClose();
    // Ayarlarda kaydedilmemiş değişiklik varsa önce sorulur
    if (await confirmLeave()) navigate(to);
  };

  const entries = useMemo<Entry[]>(() => {
    const out: Entry[] = [];
    // Paletten her ekran bulunur (self serviste kullanılmayan Masalar da); uzaktan görünümde yalnız oradaki ekranlar
    for (const n of remoteNav(navFor(mode, { tablesInUse: true, bar, profil }), REMOTE, erisim)) {
      if (n.to === '/yonetim' || !navAllowed(n, can)) continue;
      out.push({ id: `ekran:${n.to}`, group: 'ekran', label: navMetni(n, dil, hesapDili).title, icon: <n.icon />, keywords: n.keywords, run: go(n.to) });
    }
    // Bölümün açıklaması satırda yazılmaz (dar satırda yarım kalırdı), aramada bulunur ("süt" Seçenekler'i bulur)
    for (const s of REMOTE ? [] : visibleSections(can, !!boot.integrations.laffogatoUrl, !!boot.integrations.lafmaliyetPush, profil)) {
      if (out.some((e) => e.id === `ekran:${s.to}`)) continue;
      out.push({ id: `yonetim:${s.key}`, group: 'yonetim', label: s.label, icon: <s.icon />, keywords: `${s.keywords ?? ''} ${s.desc}`, run: go(s.to) });
    }
    // Sık sorulan sorular (kasada; uzaktan görünümde yok): "yardım", "nasıl" ve sorunun konusu ("iade") da bulur
    if (!REMOTE) out.push({ id: 'yardim', group: 'yardim', label: t('cekmece.sss'), icon: <CircleQuestionMark />, keywords: t('palet.sssAnahtar'), run: go('/yardim') });
    if (can('menu.yonet')) {
      out.push({ id: 'eylem:urun', group: 'eylem', label: t('urunler.yerelUrunEkle'), icon: <Plus />, keywords: t('palet.urunEkleAnahtar'), run: go('/yonetim/menu?urun=yeni') });
      for (const p of boot.products) {
        out.push({ id: `urun:${p.id}`, group: 'urun', label: p.name, hint: `${tlShort(p.price)}${p.active ? '' : ` · ${t('palet.tukendi')}`}`, icon: <Coffee />, run: go(`/yonetim/menu?urun=${p.id}`) });
      }
    }
    if (can('personel.yonet')) {
      out.push({ id: 'eylem:personel', group: 'eylem', label: t('personel.ekle'), icon: <UserPlus />, keywords: t('palet.personelEkleAnahtar'), run: go('/yonetim/personel?kisi=yeni') });
      // Kişi tek kişi ikonuyla ve rolüyle (aynı adlı iki kişi ayrılsın); rolüyle aynı adlı hesapta rol yinelenmez
      for (const u of users.data ?? []) {
        const rolKey = rolAnahtari(u.role, profil);
        const role = cevirisiVar(dil, rolKey) ? cevir(dil, rolKey) : ROLE_LABELS[u.role];
        out.push({ id: `kisi:${u.id}`, group: 'kisi', label: u.name, hint: [role !== u.name && role, !u.active && t('palet.kapali')].filter(Boolean).join(' · '), icon: <UserRound />, run: go(`/yonetim/personel?kisi=${u.id}`) });
      }
    }
    // Bar ekranında eylem bu cihazın bar tercihini değiştirir (kullanıcı menüsündeki satır gibi); başka ekranda genel
    // temayı. Yön `.dark` sınıfından değil (bar zorlaması onu ezer) temanın kendisinden okunur: etiket ve sonuç aynı yönde
    const dark = onBar ? barDark : resolveDark(theme, null, window.matchMedia('(prefers-color-scheme: dark)').matches);
    out.push({
      id: 'eylem:tema',
      group: 'eylem',
      label: onBar ? (dark ? t('palet.barAcik') : t('palet.barKoyu')) : dark ? t('palet.acikTema') : t('palet.koyuTema'),
      icon: dark ? <Sun /> : <Moon />,
      keywords: t('palet.temaAnahtar'),
      run: () => {
        onClose();
        if (onBar) setBarTheme(dark ? 'acik' : 'koyu');
        else setTheme(dark ? 'acik' : 'koyu');
      },
    });
    // Kullanıcı menüsündeki satırla aynı ad. Uzaktan görünümde kilit yok: parolalı girişte çıkış var; giriş ekranı
    // parola sormadan giriyorsa çıkış aynı oturumu yeniden açacağından eylem de yok
    if (!REMOTE || remoteSignOut) {
      out.push({
        id: 'eylem:kilit',
        group: 'eylem',
        label: REMOTE ? t('cekmece.cikis') : t('cekmece.kilitle'),
        icon: REMOTE ? <LogOut /> : <Lock />,
        keywords: REMOTE ? t('palet.cikisAnahtar') : t('palet.kilitAnahtar'),
        run: async () => {
          onClose();
          // Kilitlemek sayfadan çıkmaktır: Ayarlarda kaydedilmemiş değişiklik varsa önce sorulur
          if (!(await confirmLeave())) return;
          await logout();
          navigate('/giris');
        },
      });
    }
    return out;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [boot.products, users.data, theme, mode, bar, profil, onBar, barDark, remoteSignOut, erisim, dil, hesapDili]);

  const results = useMemo(() => {
    const k = fold(q.trim());
    if (!k) return entries.filter((e) => e.group !== 'urun' && e.group !== 'kisi');
    const words = k.split(/\s+/);
    const ranked = entries
      .map((e) => {
        const hay = fold(`${e.label} ${e.keywords ?? ''} ${t(`palet.grup.${e.group}`)}`);
        if (!words.every((w) => hay.includes(w))) return null;
        const score = fold(e.label).startsWith(words[0]) ? 0 : 1;
        return { e, score };
      })
      .filter((x): x is { e: Entry; score: number } => !!x)
      .sort((a, b) => a.score - b.score)
      .slice(0, 40);
    // En iyi 40 eşleşme gruplanır (başlık bir kez, ok tuşu grubun içinde ilerler; kalabalık grup ötekileri dışarıda
    // bırakmaz): en iyi eşleşmesi önde olan grup önce, grubun içinde eşleşme sırası; sıralama kararlı, eşitlerde
    // ekleme sırası kalır
    const order = [...new Set(ranked.map((x) => x.e.group))];
    return ranked.sort((a, b) => order.indexOf(a.e.group) - order.indexOf(b.e.group) || a.score - b.score).map((x) => x.e);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [entries, q, dil]);

  useEffect(() => setActive(0), [q]);
  useEffect(() => {
    list.current?.querySelector<HTMLElement>(`[data-index="${active}"]`)?.scrollIntoView({ block: 'nearest' });
  }, [active]);

  const onKey = (e: React.KeyboardEvent) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setActive((i) => Math.min(results.length - 1, i + 1));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActive((i) => Math.max(0, i - 1));
    } else if (e.key === 'Enter') {
      e.preventDefault();
      results[active]?.run();
    } else if (e.key === 'Escape') {
      onClose();
    }
  };

  let lastGroup: Grup | '' = '';
  return (
    // Telefonda pencere üstte başlar: ekran klavyesi açıkken sonuçların yarısı altında kalmasın
    <div className="animate-fade fixed inset-0 z-[70] flex items-start justify-center bg-[var(--scrim-soft)] p-3 pt-[min(18vh,140px)] max-sm:px-2 max-sm:pt-[max(0.5rem,env(safe-area-inset-top))]" onPointerDown={(e) => {
        downOnBackdrop.current = e.target === e.currentTarget;
      }}
      onClick={(e) => {
        if (downOnBackdrop.current && e.target === e.currentTarget) onClose();
        downOnBackdrop.current = false;
      }}
    >
      <div
        ref={dialog}
        role="dialog"
        aria-modal="true"
        aria-label={t('palet.ad')}
        onKeyDown={(e) => trapTab(e, dialog.current)}
        // Pano: köşe 18, kenarsız beyaz yüzey, derin yumuşak gölge (gecede saç teli kenar)
        className="animate-in flex max-h-[min(560px,80dvh)] w-full max-w-xl flex-col overflow-hidden rounded-3xl border border-transparent bg-surface shadow-[var(--shadow-pop)] dark:border-[var(--admin-border-strong)]"
      >
        <div className="flex items-center gap-3 border-b border-[var(--admin-divider)] px-4">
          <span aria-hidden="true" className="grid size-8 shrink-0 place-items-center rounded-[10px] bg-[var(--k-well)] text-[var(--k-ink)]">
            <Search className="size-4 stroke-2" />
          </span>
          <input
            ref={input}
            value={q}
            onChange={(e) => setQ(e.target.value)}
            onKeyDown={onKey}
            placeholder={t('palet.ara')}
            role="combobox"
            aria-expanded="true"
            aria-controls="palette-list"
            aria-activedescendant={results[active] ? `palette-${results[active].id}` : undefined}
            className="h-14 min-w-0 flex-1 bg-transparent text-[15px] text-ink outline-none placeholder:text-muted"
          />
          {/* Fareyle Esc tuşu (yönetimdeki Ctrl K tuşuyla aynı); dokunmatikte kapatma düğmesi */}
          <kbd className="rounded-md border border-line bg-surface-2 px-1.5 py-px font-sans text-xs text-muted pointer-coarse:hidden">Esc</kbd>
          <Button variant="ghost" size="sm" onClick={onClose} className="-mr-2 hidden pointer-coarse:inline-flex">
            {t('ui.vazgec')}
          </Button>
        </div>
        <ul ref={list} id="palette-list" role="listbox" className="scroll-thin min-h-0 flex-1 overflow-y-auto overscroll-contain p-1.5">
          {results.length === 0 && (
            <li role="presentation" className="px-3 py-8 text-center">
              <p className="text-sm font-medium text-ink">{parcala(t('palet.sonucYok'), { arama: q })}</p>
              <p className="mt-0.5 text-[13px] text-muted">{t('palet.sonucYokNot')}</p>
            </li>
          )}
          {results.map((r, i) => {
            const head = r.group !== lastGroup;
            lastGroup = r.group;
            return (
              <li key={r.id} role="presentation">
                {head && <div className="px-2.5 pb-1.5 pt-3 text-xs font-medium text-muted">{t(`palet.grup.${r.group}`)}</div>}
                <div
                  id={`palette-${r.id}`}
                  role="option"
                  aria-selected={i === active}
                  data-index={i}
                  onPointerMove={() => setActive(i)}
                  onClick={() => r.run()}
                  // Seçili satır panonun seçili sekmesi gibi: mürekkep dolgu, beyaz yazı, turuncu ikon (kutusuz: ikon satırın
                  // zemininde; önceden kutu yüzey, ikon satırın yazı rengindeydi ve iki temada da görünmüyordu)
                  className={cn('flex min-h-11 cursor-pointer items-center gap-3 rounded-xl px-2 text-sm pointer-fine:min-h-10', i === active ? 'bg-[var(--menu-active-bg)] text-[var(--menu-active-ink)]' : 'text-ink-2')}
                >
                  <span className={cn('grid size-7 shrink-0 place-items-center rounded-lg [&>svg]:size-4', i === active ? 'text-[var(--menu-active-icon)]' : 'bg-surface-2 text-muted')} aria-hidden="true">
                    {r.icon}
                  </span>
                  <span className="min-w-0 flex-1 truncate font-medium">{r.label}</span>
                  {r.hint && <span className={cn('hidden max-w-[45%] truncate text-xs sm:block', i === active ? 'opacity-75' : 'text-muted')}>{r.hint}</span>}
                  {i === active && <CornerDownLeft className="size-3.5 shrink-0" aria-hidden="true" />}
                </div>
              </li>
            );
          })}
        </ul>
      </div>
    </div>
  );
}

