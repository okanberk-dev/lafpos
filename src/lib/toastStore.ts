import { create } from 'zustand';
import { kodOku, type UyariKod } from '@shared/uyari-kodlari';
import { sonUyariEkle } from './son-uyarilar';

/** Bildirimlerin durumu (çizim toast.tsx'te); DOM'a dokunmaz, testler doğrudan çağırır */
export type Tone = 'ok' | 'err' | 'info' | 'warn';

/** Bildirimdeki eylem: "Geri al" gibi; basınca çalışır ve bildirim kapanır */
export interface ToastAction {
  label: string;
  run: () => void;
}

export interface ToastOptions {
  action?: ToastAction;
  /** Ekranda kalma süresi (ms); üzerine gelince ya da odaktayken sayaç durur */
  duration?: number;
  /** Uyarının kodu ve hata kaydının satırı; verilmezse metnin sonundan okunur ("(K-900, kayıt 12)") */
  kod?: UyariKod;
  kayit?: number | null;
}

export interface Toast {
  id: number;
  tone: Tone;
  text: string;
  action?: ToastAction;
  duration: number;
  /** Kodlu uyarı: Kopyala düğmesi çizilir, dokununca sayaç durur, "Son uyarılar"a düşer */
  kod?: UyariKod;
  kayit?: number | null;
  /** Çıktığı an (Kopyala'nın saati) */
  at?: number;
  leaving?: boolean;
}

/** Okuma süresi: başarı ve bilgi kısa, uyarı orta, hata uzun (müşteriyle konuşurken kaçmasın) */
const DURATION: Record<Tone, number> = { ok: 4000, info: 4000, warn: 6000, err: 10_000 };
/** Eylemli bildirim (Geri al) en az bu kadar kalır */
const ACTION_MIN = 6000;
/** Kodlu hata: kod okunup kopyalanabilsin */
const KODLU_HATA = 20_000;
const LEAVE_MS = 150;

export const useToasts = create<{
  list: Toast[];
  push: (t: Omit<Toast, 'id' | 'duration'> & { duration?: number }) => number;
  /** Bildirimin eylemi en çok bir kez çalışır: kapanmakta olan (ya da kapanmış) bildirimde hiçbir şey yapmaz */
  act: (id: number) => void;
  leave: (id: number) => void;
  drop: (id: number) => void;
}>((set, get) => ({
  list: [],
  push: (t) => {
    const id = Date.now() + Math.random();
    const kodlu = t.tone === 'ok' ? null : t.kod ? { kod: t.kod, kayit: t.kayit ?? null } : kodOku(t.text);
    const duration = t.duration ?? Math.max(kodlu && t.tone === 'err' ? KODLU_HATA : DURATION[t.tone], t.action ? ACTION_MIN : 0);
    // Aynı kodlu uyarı ekrandayken yenisi üst üste dizilmez, eskisinin yerine geçer (ağ kopunca birkaç istek birden düşer)
    const ayni = (x: Toast) => !!kodlu && x.kod === kodlu.kod && x.text === t.text;
    set((s) => ({ list: [...s.list.filter((x) => !x.leaving && !ayni(x)).slice(-3), { ...t, ...kodlu, at: Date.now(), id, duration }] }));
    if (kodlu) sonUyariEkle(kodlu);
    return id;
  },
  act: (id) => {
    const t = get().list.find((x) => x.id === id);
    if (!t || t.leaving) return;
    get().leave(id);
    t.action?.run();
  },
  leave: (id) => {
    if (!get().list.some((x) => x.id === id && !x.leaving)) return;
    set((s) => ({ list: s.list.map((x) => (x.id === id ? { ...x, leaving: true } : x)) }));
    setTimeout(() => get().drop(id), LEAVE_MS);
  },
  drop: (id) => set((s) => ({ list: s.list.filter((x) => x.id !== id) })),
}));
