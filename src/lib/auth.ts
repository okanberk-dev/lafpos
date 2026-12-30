import { create } from 'zustand';
import type { Permission } from '@shared/permissions';
import { type Dil, etkinDil } from '@shared/dil';
import type { MeDTO } from '@shared/types';
import { kodluMetin } from '@shared/uyari-kodlari';
import { ApiError, get, getToken, patch, post, setToken, setUnauthorizedHandler } from './api';
import { musteriEkrani } from './ortam';
import { girisTeklifiniAl, kisiDiliniBirak, kisiDiliniKur } from './dil';
import { dilTeklifEt } from './dilTeklifi';
import { REMOTE } from './remote';
import { endSession } from './sessionEnd';
import { useToasts } from './toastStore';

interface AuthState {
  me: MeDTO | null;
  ready: boolean;
  /** Açılışta kişi okunamadı ama oturumun bittiği de söylenmedi (ağ, sunucu hatası): jeton durur, açılış ekranı hatayı ve Yeniden dene'yi gösterir */
  acilisHatasi: unknown;
  init: () => Promise<void>;
  login: (pin: string) => Promise<MeDTO>;
  logout: () => Promise<void>;
  /** Oturumu sunucuda kapatmadan ekranı kilitler (aynı cihaz, başka kullanıcı) */
  clear: () => void;
  /** Kişinin ekran dili: ekran hemen değişir, hesabına yazılır (bütün cihazlarda geçer). Yazılamazsa eski dile döner ve hatayı atar */
  dilSec: (dil: Dil) => Promise<void>;
}

/** Art arda dil seçiminde yalnız son seçimin yanıtı ekrana uygulanır */
let dilSirasi = 0;

export const useAuth = create<AuthState>((set, al) => ({
  me: null,
  ready: false,
  acilisHatasi: null,
  init: async () => {
    const jeton = getToken();
    if (!jeton) {
      set({ ready: true, acilisHatasi: null });
      return;
    }
    // Yanıt gelene dek ekran kilitlendi ya da başkası girdiyse yanıt da hata da önceki oturumundur, ekrandakini değiştirmez
    const gecKaldi = () => getToken() !== jeton;
    try {
      const me = await get<MeDTO>('/auth/me');
      if (gecKaldi()) return set({ ready: true });
      // Kişinin dili ekran çizilmeden önce
      kisiDiliniKur(me.dil, me.tekSube);
      set({ me, ready: true, acilisHatasi: null });
    } catch (e) {
      if (gecKaldi()) return set({ ready: true });
      // Oturumun bittiğini yalnız 401 söyler (`setUnauthorizedHandler` kişiyi bu noktadan önce çıkarır). Kasa yeniden
      // açılırken ya da ağ koptuğunda oturum düşmez: açık ekran sürer, açılıştaki ekran hatayı gösterir ve yeniden dener
      if (!(e instanceof ApiError && e.status === 401)) {
        if (!al().me) set({ ready: true, acilisHatasi: e });
        return;
      }
      setToken(null);
      kisiDiliniBirak();
      set({ me: null, ready: true, acilisHatasi: null });
    }
  },
  login: async (pin) => {
    const res = await post<{ token: string; me: MeDTO }>('/auth/login', { pin, device: navigator.userAgent.slice(0, 120) });
    setToken(res.token);
    kisiDiliniKur(res.me.dil, res.me.tekSube);
    const teklif = girisTeklifiniAl();
    set({ me: res.me, acilisHatasi: null });
    if (teklif) dilTeklifEt(teklif, () => al().dilSec(teklif));
    return res.me;
  },
  logout: async () => {
    const jeton = getToken();
    try {
      await post('/auth/logout');
    } catch {
      /* oturum zaten kapanmış olabilir */
    }
    // Yanıt beklenirken başkası girdiyse kapanan onun oturumu değil
    if (getToken() && getToken() !== jeton) return;
    setToken(null);
    set({ me: null, acilisHatasi: null });
    endSession();
  },
  clear: () => {
    setToken(null);
    set({ me: null, acilisHatasi: null });
    endSession();
  },
  dilSec: async (dil) => {
    const sira = ++dilSirasi;
    const kisi = al().me?.id;
    // İstek sürerken ekran kilitlendiyse ya da yeni seçim yapıldıysa bu yanıt ekranı değiştirmez
    const gecerli = () => sira === dilSirasi && !!kisi && al().me?.id === kisi;
    kisiDiliniKur(dil, al().me?.tekSube);
    try {
      const me = REMOTE ? await post<MeDTO>('/uzaktan/dil', { dil }) : await patch<MeDTO>('/auth/me/dil', { dil });
      if (gecerli()) {
        kisiDiliniKur(me.dil, me.tekSube);
        set({ me });
      }
    } catch (e) {
      if (gecerli()) kisiDiliniKur(al().me?.dil, al().me?.tekSube);
      throw e;
    }
  },
}));

/** AsilPOS Uzaktan'ın girişinden sonra (kasada `login` sorar): giriş sayfasında dili değiştiren üyeye bir kez */
export function girisTeklifiniGoster(): void {
  const teklif = girisTeklifiniAl();
  if (teklif) dilTeklifEt(teklif, () => useAuth.getState().dilSec(teklif));
}

/**
 * Oturum kendiliğinden bitti (süresi doldu, kişinin PIN'i ya da rolü değişti): giriş ekranına nedeniyle dönülür. Kişinin
 * kendi kilidi ve çıkışı buradan geçmez, bir şey yazmaz. Uzaktan'da yazılmaz: parola sormayan girişte oturum hemen
 * kendiliğinden yeniden açılır
 */
setUnauthorizedHandler(() => {
  useAuth.getState().clear();
  // Müşterinin gördüğü ekranda (müşteri ekranı, çağrı) personelin bildirimi çıkmaz
  if (!REMOTE && !musteriEkrani()) useToasts.getState().push({ tone: 'warn', text: kodluMetin(etkinDil(), 'K-203') });
});

export function useCan() {
  const me = useAuth((s) => s.me);
  return (p: Permission) => !!me?.permissions.includes(p);
}

export function can(p: Permission): boolean {
  return !!useAuth.getState().me?.permissions.includes(p);
}
