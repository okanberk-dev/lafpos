import { ChevronRight, Loader2 } from 'lucide-react';
import { useState } from 'react';
import { LafTile } from '@/components/LafMark';
import { Avatar } from '@/components/ui/misc';
import { errorMessage } from '@/lib/api';
import { enterAs, useDemo } from '@/lib/demo';
import { useT } from '@/lib/dil';
import type { DilAnahtari } from '@shared/dil';
import { toast } from '@/lib/toast';

/** Rolün demodaki ipucu (sözlükte; mağaza demosu İngilizce) */
const ROLE_HINTS: Record<string, DilAnahtari> = {
  patron: 'demo.rolIpucu.patron',
  mudur: 'demo.rolIpucu.mudur',
  kasiyer: 'demo.rolIpucu.kasiyer',
  garson: 'demo.rolIpucu.garson',
  mutfak: 'demo.rolIpucu.mutfak',
};

/** Demoda giriş ekranı yerine: PIN sorulmaz, rol seçilir */
export function DemoRolePicker() {
  const users = useDemo((s) => s.server?.users ?? []);
  const t = useT();
  const [busy, setBusy] = useState<string | null>(null);
  const enter = async (role: string) => {
    const user = users.find((u) => u.role === role);
    if (!user) return;
    setBusy(role);
    try {
      await enterAs(user);
    } catch (e) {
      toast.err(errorMessage(e));
    } finally {
      setBusy(null);
    }
  };

  return (
    <div className="flex min-h-full items-center justify-center bg-bg p-3 sm:p-6">
      {/* Giriş ekranlarıyla aynı kart (köşe 18): demoda PIN ekranının yerine geçer */}
      <section className="w-full max-w-md rounded-3xl border border-line bg-surface p-5 shadow-[var(--shadow-card)] sm:p-6">
        <div className="mb-5 flex items-center gap-3">
          <LafTile />
          <span>
            <h1 className="text-xl font-bold sm:text-[22px]">{t('demo.kimle')}</h1>
            <span className="block text-[13px] text-muted">{t('demo.kimleNot')}</span>
          </span>
        </div>
        <div className="space-y-2">
          {users.map((u) => (
            <button
              key={u.role}
              type="button"
              disabled={!!busy}
              onClick={() => void enter(u.role)}
              aria-busy={busy === u.role || undefined}
              className="flex min-h-14 w-full items-center gap-3 rounded-xl border border-line px-3 py-2.5 text-left transition-colors duration-150 enabled:hover:border-[var(--admin-border-field)] enabled:hover:bg-hover enabled:active:bg-press disabled:cursor-not-allowed disabled:opacity-60 aria-busy:opacity-100"
            >
              {/* Kitin avatarı: kişinin rengi koyu kartta kaybolmasın diye ince iç halka, açık renkte koyu harf */}
              <Avatar name={u.name} color={u.color} className="size-9 text-xs" />
              <span className="min-w-0 flex-1">
                <span className="block text-sm font-medium">{u.name}</span>
                <span className="block text-xs text-muted">{ROLE_HINTS[u.role] ? t(ROLE_HINTS[u.role]) : null}</span>
              </span>
              {busy === u.role ? <Loader2 aria-hidden="true" className="size-4 animate-spin text-muted" /> : <ChevronRight aria-hidden="true" className="size-4 text-muted" />}
            </button>
          ))}
        </div>
      </section>
    </div>
  );
}
