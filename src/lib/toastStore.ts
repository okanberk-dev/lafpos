import { create } from 'zustand';
import { kodOku, type UyariDuzeyi, type UyariKod, uyariKodu } from '@shared/uyari-kodlari';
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
  /** Çıktığı an (Kopyala'nın saati); yinelenince yenilenir */
  at?: number;
  leaving?: boolean;
  /** Aynı uyarı ekrandayken kaç kez yinelendi: kart yerinde kalır, sayacı baştan başlar */
  yineleme?: number;
  /** Kişi dokundu (okuyor, kopyalıyor): yeni uyarı onu ekrandan itmez */
  tutulan?: boolean;
}

/** Okuma süresi: başarı ve bilgi kısa, uyarı orta, hata uzun (müşteriyle konuşurken kaçmasın) */
const DURATION: Record<Tone, number> = { ok: 4000, info: 4000, warn: 6000, err: 10_000 };
/** Eylemli bildirim (Geri al) en az bu kadar kalır */
const ACTION_MIN = 6000;
/**
 * Kodun düzeyi bildirimin en az süresini verir (`shared/uyari-kodlari.ts` `duzey`): hata ve "dur" 20 sn, kod okunup
 * kopyalanabilsin; uyarı ve bilgi kendi tonunun süresinde kalkar. "Dur"un kapatılana dek duran yeri kırmızı kutudur
 */
const DUZEY_SURESI: Record<UyariDuzeyi, number> = { bilgi: 0, uyari: 0, hata: 20_000, dur: 20_000 };
const LEAVE_MS = 150;
/** Sırada en çok bu kadar bildirim durur (ekranda görünen daha az: `gorunenBildirimler`) */
const SIRA = 6;

/**
 * Ekranda aynı anda görünenler: en çok `sinir` kadar; önce kişinin dokunduğu, sonra en yenisi. Birkaç kodlu uyarı üst üste
 * gelince telefonda ekranı kaplıyordu. Kalanı "n uyarı daha" diye sayılır, yer açılınca görünür; kodlu olan Yardım › Son
 * uyarılar'da da durur. Kapanmakta olan çizilir, yer tutmaz
 */
export function gorunenBildirimler(list: readonly Toast[], sinir: number): { gorunen: Set<number>; kalan: number } {
  const duran = list.filter((x) => !x.leaving);
  const secilen = [...duran].sort((a, b) => Number(!!b.tutulan) - Number(!!a.tutulan) || (b.at ?? 0) - (a.at ?? 0) || b.id - a.id).slice(0, sinir);
  return { gorunen: new Set([...secilen, ...list.filter((x) => x.leaving)].map((x) => x.id)), kalan: duran.length - secilen.length };
}

export const useToasts = create<{
  list: Toast[];
  push: (t: Omit<Toast, 'id' | 'duration'> & { duration?: number }) => number;
  /** Bildirimin eylemi en çok bir kez çalışır: kapanmakta olan (ya da kapanmış) bildirimde hiçbir şey yapmaz */
  act: (id: number) => void;
  leave: (id: number) => void;
  drop: (id: number) => void;
  /** Kişi bildirime dokundu */
  tut: (id: number) => void;
}>((set, get) => ({
  list: [],
  push: (t) => {
    const kodlu = t.tone === 'ok' ? null : t.kod ? { kod: t.kod, kayit: t.kayit ?? null } : kodOku(t.text);
    const duration = t.duration ?? Math.max(DURATION[t.tone], kodlu ? DUZEY_SURESI[uyariKodu(kodlu.kod).duzey] : 0, t.action ? ACTION_MIN : 0);
    if (kodlu) sonUyariEkle(kodlu);
    // Aynı uyarı ekrandayken yenisi üst üste dizilmez (ağ kopunca birkaç istek birden düşer, okuyucu art arda okutur): kart
    // kimliğiyle yerinde kalır, açık kopya kutusu ve odak kaybolmaz. Başarı ve bilgi ayrı ayrı görünür ("2 ürün eklendi")
    const acil = t.tone === 'err' || t.tone === 'warn';
    const ayni = (kodlu || acil) && get().list.find((x) => !x.leaving && x.tone === t.tone && x.kod === kodlu?.kod && x.text === t.text);
    if (ayni) {
      set((s) => ({ list: s.list.map((x) => (x.id === ayni.id ? { ...x, ...t, ...kodlu, action: t.action, at: Date.now(), duration, yineleme: (x.yineleme ?? 0) + 1 } : x)) }));
      return ayni.id;
    }
    const id = Date.now() + Math.random();
    set((s) => {
      const duran = s.list.filter((x) => !x.leaving);
      const dusecek = new Set(duran.filter((x) => !x.tutulan).slice(0, Math.max(0, duran.length - SIRA + 1)).map((x) => x.id));
      return { list: [...duran.filter((x) => !dusecek.has(x.id)), { ...t, ...kodlu, at: Date.now(), id, duration }] };
    });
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
  tut: (id) => set((s) => ({ list: s.list.map((x) => (x.id === id && !x.tutulan ? { ...x, tutulan: true } : x)) })),
}));
