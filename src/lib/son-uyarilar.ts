import { create } from 'zustand';
import { ekranYolu } from '@shared/uyari-kopya';
import { kayitNoOf, uyariKoduMu, type UyariKod } from '@shared/uyari-kodlari';
import { musteriEkrani, sayfaYolu, UZAKTAN } from './ortam';
import { SEKME_SURUMU } from './uyari-baglami';

/**
 * "Son uyarılar" (28 Aralık 2026): bu cihazda son 24 saatte çıkan son 20 kodlu uyarı, `/yardim`ın üstünde. Bildirim
 * kapandıktan sonra da kodu bulunabilsin diye. Yalnız kod, saat, ekran, sürüm ve kayıt no; metin, tutar ve ad saklanmaz. Cihazda
 * (localStorage) durur, sunucuya gitmez
 */
export interface SonUyari {
  kod: UyariKod;
  at: number;
  yol: string | null;
  kayit: number | null;
  /** Uyarı çıktığında sekmenin sürümü */
  surum: string | null;
}

export const SON_UYARI_EN_COK = 20;
export const SON_UYARI_SURE_MS = 24 * 3600_000;
/** Aynı uyarı bu süre içinde yinelenirse yeni satır açılmaz, saati yenilenir */
const AYNI_MS = 60_000;
const ANAHTAR = import.meta.env.MODE === 'demo' ? 'asilpos.demo.son-uyarilar' : 'asilpos.son-uyarilar';

/** Saklanan metin (başka sürümün ya da elle bozulmuş) → geçerli satırlar, en yeni üstte */
export function sonUyarilariOku(ham: string | null, now = Date.now()): SonUyari[] {
  try {
    const v: unknown = JSON.parse(ham ?? '[]');
    if (!Array.isArray(v)) return [];
    return v
      .filter((x): x is SonUyari => !!x && typeof x === 'object' && uyariKoduMu((x as SonUyari).kod) && Number.isFinite((x as SonUyari).at) && (x as SonUyari).at <= now + 60_000 && now - (x as SonUyari).at < SON_UYARI_SURE_MS)
      .map((x) => ({ kod: x.kod, at: x.at, yol: ekranYolu(x.yol), kayit: kayitNoOf(x.kayit), surum: typeof x.surum === 'string' && /^\d{1,4}(\.\d{1,4}){2}$/.test(x.surum) ? x.surum : null }))
      .sort((a, b) => b.at - a.at)
      .slice(0, SON_UYARI_EN_COK);
  } catch {
    return [];
  }
}

const depo = (): Storage | null => {
  try {
    return typeof localStorage === 'undefined' ? null : localStorage;
  } catch {
    return null;
  }
};
const yaz = (liste: SonUyari[]) => {
  try {
    depo()?.setItem(ANAHTAR, JSON.stringify(liste));
  } catch {
    /* depolama kapalı ya da dolu: liste yalnız bellekte */
  }
};
const okuDepodan = (now = Date.now()) => {
  try {
    return sonUyarilariOku(depo()?.getItem(ANAHTAR) ?? null, now);
  } catch {
    return [];
  }
};

export const useSonUyarilar = create<{ liste: SonUyari[]; yenile: () => void; temizle: () => void }>((set) => ({
  liste: okuDepodan(),
  /** Süresi dolanlar düşer, başka sekmede çıkanlar gelir */
  yenile: () => set({ liste: okuDepodan() }),
  temizle: () => {
    yaz([]);
    set({ liste: [] });
  },
}));

export function sonUyariEkle(u: { kod: UyariKod; kayit?: number | null }, now = Date.now()): void {
  const yol = sayfaYolu();
  // Müşterinin gördüğü ekranda çıkan hata personelin listesine girmez
  if (UZAKTAN || musteriEkrani(yol)) return;
  const yeni: SonUyari = { kod: u.kod, at: now, yol: ekranYolu(yol), kayit: kayitNoOf(u.kayit), surum: SEKME_SURUMU || null };
  // Depo okunamıyorsa bellektekiler kalır
  const eski = depo() ? okuDepodan(now) : useSonUyarilar.getState().liste;
  const kalan = eski.filter((x) => !(x.kod === yeni.kod && x.kayit === yeni.kayit && x.yol === yeni.yol && now - x.at < AYNI_MS));
  const liste = [yeni, ...kalan].filter((x) => now - x.at < SON_UYARI_SURE_MS).slice(0, SON_UYARI_EN_COK);
  yaz(liste);
  useSonUyarilar.setState({ liste });
}
