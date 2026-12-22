import { type CSSProperties, type RefObject, useEffect, useRef } from 'react';
import type { CustomerDisplayTheme } from '@shared/types';
import { AsilPosIsaret } from '@/components/AsilPosLogo';
import { QrCode } from '@/components/QrCode';

/**
 * AsilPOS karşılaması (0.97.0): siteye bağlı olmayan kasanın boştaki müşteri ekranı. Yukarıdan inen ince ışık noktalı A'ya
 * düşer, altında nokta nokta yayılır; altında karşılama ve en büyük yazı olarak mağazanın adı. Mağaza ev sahibidir: A ile
 * ad arasında karşılama yazısı ve boşluk durur, A mağazanın logosu sanılmaz. Ölçüler kabın kendisinden (kap sorguları,
 * `cqi`/`cqh`), yazı boyları harf sayısından gelir; ölçüm kodu yoktur (src/styles/musteri-ekrani.css). Köşe imzası burada
 * değil, müşteri ekranının kendisindedir: altındaki şerit ve sağ alt hücre ona ayrılır
 */

/** Işığın yere düşüşü, tek durağan yol: noktanın boyu ışından uzaklaştıkça küçülür. İşaretle aynı ızgara (4 birim adım) */
const HAVUZ = (() => {
  let d = '';
  for (let satir = 0; satir < 6; satir++) {
    for (let sutun = -30; sutun <= 30; sutun++) {
      const r = 1.62 * Math.exp(-((sutun / (15 - satir * 1.1)) ** 2)) * (1 - satir / 6.4) ** 1.15;
      if (r < 0.16) continue;
      const R = r.toFixed(2);
      d += `M${((sutun + 30.5) * 4 - r).toFixed(2)} ${(satir + 0.5) * 4}a${R} ${R} 0 1 0 ${(2 * r).toFixed(2)} 0a${R} ${R} 0 1 0 ${(-2 * r).toFixed(2)} 0`;
    }
  }
  return d;
})();

const uzunluk = (s: string) => Math.max(1, [...s].length);
const enUzunKelime = (s: string) => Math.max(1, ...s.split(/\s+/).map(uzunluk));
/** Yazının harf sayısı ve en uzun kelimesi: boyu CSS bunlardan hesaplar */
const olcu = (s: string) => ({ '--n': uzunluk(s), '--w': enUzunKelime(s) }) as CSSProperties;
/** Tümü büyük harf başlıkta satır aralığı açılır: alt satırın İ ve Ğ'si üst satırın Ş'sine değmez */
const buyukHarfli = (s: string) => (s === s.toLocaleUpperCase('tr-TR') && s !== s.toLocaleLowerCase('tr-TR') ? '' : undefined);

/** Işığın geçişi bu arayla bir kez, bu sürede */
export const ISIK_ARASI_MS = 30_000;
export const ISIK_GECIS_MS = 2_500;

/**
 * Tek hareket: 30 saniyede bir, ışının içinden kısa bir ışık iner (yalnız dönüşüm ve opaklık, tek ince öğe). Sayfa
 * günlerce açık kalır: sürekli animasyon yok. Sayfa gizliyken ve hareket azaltmada zamanlayıcı hiç kurulmaz; ikisi değişince
 * yeniden bakılır. Döndürdüğü işlev hepsini kaldırır
 */
export function isikZamanlayicisi(gecis: () => void, azalt: Pick<MediaQueryList, 'matches' | 'addEventListener' | 'removeEventListener'>, belge: Pick<Document, 'hidden' | 'addEventListener' | 'removeEventListener'>): () => void {
  let zaman: ReturnType<typeof setInterval> | null = null;
  const kaldir = () => {
    if (zaman) clearInterval(zaman);
    zaman = null;
  };
  const kur = () => {
    kaldir();
    if (!azalt.matches && !belge.hidden) zaman = setInterval(gecis, ISIK_ARASI_MS);
  };
  kur();
  belge.addEventListener('visibilitychange', kur);
  azalt.addEventListener('change', kur);
  return () => {
    kaldir();
    belge.removeEventListener('visibilitychange', kur);
    azalt.removeEventListener('change', kur);
  };
}

function useIsikGecisi(ref: RefObject<HTMLElement | null>) {
  useEffect(
    () =>
      isikZamanlayicisi(
        () =>
          ref.current?.animate(
            [
              { transform: 'translateY(-290%)', opacity: 0 },
              { opacity: 1, offset: 0.18 },
              { transform: 'none', opacity: 1, offset: 0.72 },
              { transform: 'none', opacity: 0 },
            ],
            { duration: ISIK_GECIS_MS, easing: 'cubic-bezier(0.45, 0, 0.3, 1)' },
          ),
        window.matchMedia('(prefers-reduced-motion: reduce)'),
        document,
      ),
    [ref],
  );
}

export function AsilPosKarsilama({
  tema,
  karsilama,
  ad,
  altYazi,
  saat,
  duyuru,
  duyuruSirasi,
  qr,
  isaret = true,
}: {
  tema: CustomerDisplayTheme;
  karsilama: string;
  /** Mağazanın adı; boşsa karşılama adın boyunu alır */
  ad: string;
  altYazi: string;
  /** Yazılacak saat; ayar kapalıysa null */
  saat: string | null;
  duyuru: string | null;
  /** Dönen duyurunun sırası: değişince yeni duyuru belirir */
  duyuruSirasi: number;
  qr: { adres: string; yazi: string; etiket: string } | null;
  /** Ortadaki noktalı A (Yönetim › Müşteri ekranı › "Karşılamada Asil Pos işareti"); kapalıyken ışık ve noktalar kalır */
  isaret?: boolean;
}) {
  const isikRef = useRef<HTMLElement>(null);
  useIsikGecisi(isikRef);
  return (
    <div className="d-olcu d-karsilama" data-karsilama="asilpos" data-tema={tema} data-isaret={isaret ? undefined : 'yok'} data-kart={qr ? '' : undefined}>
      <div className="d-ust">{saat && <span className="d-saat tabular font-headline">{saat}</span>}</div>
      <div className="d-sahne">
        <div className="d-obek">
          <div aria-hidden="true" className="d-resim">
            <div className="d-isaret">
              <div className="d-izgara" />
              <div className="d-isik">
                <i ref={isikRef} />
              </div>
              {isaret && <AsilPosIsaret className="d-a" />}
            </div>
            <div className="d-havuz">
              <svg viewBox="0 0 244 24">
                <path d={HAVUZ} />
              </svg>
            </div>
          </div>
          {ad ? (
            <>
              <p className="d-selam font-headline" style={olcu(karsilama)} data-buyuk={buyukHarfli(karsilama)}>
                {karsilama}
              </p>
              <h1 data-isletme-adi="" className="d-ad font-headline" style={olcu(ad)} data-buyuk={buyukHarfli(ad)}>
                {ad}
              </h1>
            </>
          ) : (
            <h1 className="d-ad font-headline" style={olcu(karsilama)} data-buyuk={buyukHarfli(karsilama)}>
              {karsilama}
            </h1>
          )}
          {altYazi && <p className="d-alt">{altYazi}</p>}
        </div>
      </div>
      <div className="d-dip">
        {duyuru && (
          <p key={duyuruSirasi} className="d-duyuru animate-fade">
            {duyuru}
          </p>
        )}
        {qr && (
          <div className="d-kart">
            <QrCode value={qr.adres} label={qr.etiket} className="d-kare border-0" />
            {qr.yazi && <p>{qr.yazi}</p>}
          </div>
        )}
        {/* Köşe imzasının hücresi: duyuru ve karekod buraya giremez */}
        <span aria-hidden="true" className="d-yer" />
      </div>
    </div>
  );
}
