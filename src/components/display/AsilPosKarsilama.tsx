import { type CSSProperties, type RefObject, useEffect, useRef } from 'react';
import { LOGO_ZEMINLERI } from '@shared/isletme-logosu';
import type { CustomerDisplayTheme } from '@shared/types';
import { AsilPosIsaret } from '@/components/AsilPosLogo';
import { QrCode } from '@/components/QrCode';
import type { LogoDurumu } from '@/lib/isletmeLogosu';
import { ISIK_GECIS_MS, isikZamanlayicisi } from './isik-zamani';
import { YuklenenLogo } from './YuklenenLogo';

/**
 * AsilPOS karşılaması (0.97.0): siteye bağlı olmayan kasanın boştaki müşteri ekranı. Yukarıdan inen ince ışık noktalı A'ya
 * düşer, altında nokta nokta yayılır; altında karşılama ve en büyük yazı olarak mağazanın adı. Mağaza ev sahibidir: A ile
 * ad arasında karşılama yazısı ve boşluk durur, A mağazanın logosu sanılmaz. Ölçüler kabın kendisinden (kap sorguları,
 * `cqi`/`cqh`), yazı boyları harf sayısından gelir; ölçüm kodu yoktur (src/styles/musteri-ekrani.css). Mağaza logosunu
 * yüklediyse A'nın yerinde o durur, ışık logonun üstünde biter (`.d-isaret[data-logo]`). Köşe imzası burada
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
  logo = null,
}: {
  tema: CustomerDisplayTheme;
  karsilama: string;
  /** Mağazanın adı; boşsa karşılama adın boyunu alır. İkisi de boşsa (ayar daha gelmedi) yalnız işaret ve ışık */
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
  /** Mağazanın yüklediği logo: A'nın yerine geçer, `isaret` kapalıyken de görünür. Daha inmediyse orası boş kalır */
  logo?: LogoDurumu;
}) {
  const isikRef = useRef<HTMLElement>(null);
  useIsikGecisi(isikRef);
  const yuklu = logo === 'bekliyor' ? null : logo;
  const aGorunur = isaret && !logo;
  return (
    <div className="d-olcu d-karsilama" data-karsilama="asilpos" data-tema={tema} data-isaret={aGorunur || yuklu ? undefined : 'yok'} data-kart={qr ? '' : undefined}>
      <div className="d-ust">{saat && <span className="d-saat tabular font-headline">{saat}</span>}</div>
      <div className="d-sahne">
        <div className="d-obek" style={olcu(ad || karsilama)}>
          <div aria-hidden="true" className="d-resim">
            <div className="d-isaret" data-logo={yuklu ? '' : undefined}>
              <div className="d-izgara" />
              <div className="d-isik">
                <i ref={isikRef} />
              </div>
              {aGorunur && <AsilPosIsaret className="d-a" />}
              {yuklu && <YuklenenLogo logo={yuklu} yer="orta" zeminler={LOGO_ZEMINLERI[tema]} />}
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
              <h1 data-isletme-adi="" className="d-ad font-headline" data-buyuk={buyukHarfli(ad)}>
                {ad}
              </h1>
            </>
          ) : (
            karsilama && (
              <h1 className="d-ad font-headline" data-buyuk={buyukHarfli(karsilama)}>
                {karsilama}
              </h1>
            )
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
