import { type CSSProperties, type ReactNode, useEffect, useState } from 'react';
import { Button } from '@/components/ui/Button';
import { type AcilisAsamasi, ASAMA_ORANI, acilisAcik, asamaMetni, kapatmayiPlanla, useAcilisTut, YAVAS_MS, YENIDEN_DENE_MS } from '@/lib/acilis';
import { cn } from '@/lib/cn';
import { useT } from '@/lib/dil';
import { ASILPOS_ISARET, ASILPOS_KARO } from '@/lib/imza';
import { REMOTE } from '@/lib/remote';
import { SITESIZ_KIMLIK_ISARETI } from '@shared/kimlik';
import { BEAN, LETTERS } from './LafMark';

/**
 * Açılış ekranının React'teki eşi (DESIGN.md §3 "Açılış ekranı"): index.html'deki `#acilis` ile aynı yapı ve sınıflar
 * (biçemi index.html'de, satır içi). İki yerde çizilir:
 * - Açılışın hatası (sunucuya bağlanılamadı, demo açılamadı): index.html'in ekranı açıkken çizildiyse giriş hareketi
 *   olmadan onun yerini alır; ekran söner, marka yerinde kalır, ilerleme çizgisinin yerinde ne olduğu ve eylemler.
 * - Açılış ekranı kalktıktan sonra açılış verisi yeniden beklenirken (girişten sonra, Uzaktan'da çıkıp girince):
 *   aynı ekran, hızlı yanıtta hiç belirmeden (`acilis--gec`).
 * Uygulamanın temasını izler (`html.dark`); index.html'in ekranı ilk karenin kararını (`data-acilis`).
 */

const ISARET_KARESI = `0 0 ${ASILPOS_KARO.kare} ${ASILPOS_KARO.kare}`;
const noktalar = (cizgi: boolean) => ASILPOS_ISARET.filter((n) => !!n[2] === cizgi).map(([x, y]) => <circle key={`${x}-${y}`} cx={x} cy={y} r={ASILPOS_KARO.r} />);

/** AsilPOS karosu: gövde noktaları harflerin, turuncu çizgi çekirdeğin katmanında (vite.config.ts `isaretKatmani`) */
function AsilPosKarosu() {
  return (
    <div className="acilis-marka" aria-hidden="true">
      <svg className="acilis-harf" viewBox={ISARET_KARESI} fill={ASILPOS_KARO.nokta} focusable="false">
        {noktalar(false)}
      </svg>
      <svg className="acilis-cekirdek" viewBox={ISARET_KARESI} fill={ASILPOS_KARO.cizgi} focusable="false">
        {noktalar(true)}
      </svg>
    </div>
  );
}

/**
 * Sayfa sitesiz kasanın AsilPOS kimliğiyle mi verildi (KS32): kasa sunucusu siteye bağlı olmayan şubede açılış sayfasını
 * `<html data-kimlik>` işaretiyle verir (server/app.ts, vite.config.ts `sitesizAcilisi`)
 */
const asilposSayfasi = () => typeof document !== 'undefined' && document.documentElement.dataset.kimlik === SITESIZ_KIMLIK_ISARETI;

/**
 * Karo, harfler ve ayrı çizilen çekirdek (açılışta yerine düşer): uygulama ikonunun kendisi. AsilPOS Uzaktan'da ve
 * sitesiz kasada ürünün kendi işareti: index.html'in Uzaktan ve sitesiz kasa çıktısıyla aynı katmanlar (gövde noktaları
 * harflerin, turuncu çizgi çekirdeğin yerinde; vite.config.ts `uzaktanAcilisi`, `sitesizAcilisi`), kare işaretin biçemi
 * de o çıktılarda
 */
function AcilisMarka() {
  if (REMOTE) {
    return <AsilPosKarosu />;
  }
  if (asilposSayfasi()) return <AsilPosKarosu />;
  return (
    <div className="acilis-marka" aria-hidden="true">
      <svg className="acilis-harf" viewBox="0 0 1035.2 846" focusable="false">
        <path fillRule="evenodd" fill="#fbf6f1" d={LETTERS} />
      </svg>
      <svg className="acilis-cekirdek" viewBox="0 0 1035.2 846" focusable="false">
        <path fillRule="evenodd" fill="#ff5a1f" d={BEAN} />
      </svg>
    </div>
  );
}

export interface AcilisHatasi {
  /** Ne oldu (başlık, sonda nokta yok) */
  baslik: string;
  /** Neden ve ne yapılacağı */
  metin: ReactNode;
  /** Yeniden dene (ana eylem) ve varsa ikinci eylem */
  eylem: ReactNode;
}

export function AcilisEkrani({ asama, hata }: { asama?: AcilisAsamasi; hata?: AcilisHatasi }) {
  // Ekranın dili (seçim yoksa son bilinen şube dili; src/lib/dil.ts): sunucuya ulaşılamayan açılış da o dilde
  const t = useT();
  const [devral] = useState(acilisAcik);
  const [yavas, setYavas] = useState<0 | 1 | 2>(0);
  useEffect(() => {
    if (hata) return;
    const a = setTimeout(() => setYavas(1), YAVAS_MS);
    const b = setTimeout(() => setYavas(2), YENIDEN_DENE_MS);
    return () => {
      clearTimeout(a);
      clearTimeout(b);
    };
  }, [hata]);
  // Bu ekran bekleyen değil: index.html'in ekranı açıksa söner, bu ekran yerinde görünür
  useEffect(() => kapatmayiPlanla(), []);
  return (
    <div
      className={cn('acilis acilis--sayfa', devral ? 'acilis--hemen' : 'acilis--gec')}
      data-durum={hata ? 'hata' : 'yukleniyor'}
      data-asama={asama}
      data-yavas={yavas || undefined}
      style={{ '--acilis-oran': asama ? ASAMA_ORANI[asama] : 0.3 } as CSSProperties}
    >
      <div className="acilis-govde">
        <AcilisMarka />
        <p className="acilis-ad">AsilPOS</p>
        <div className="acilis-alt">
          {hata ? (
            <div className="acilis-sorun">
              <div className="acilis-uyari" role="alert">
                <p className="acilis-baslik">{hata.baslik}</p>
                <div className="acilis-metin">{hata.metin}</div>
              </div>
              <div className="acilis-eylem">{hata.eylem}</div>
            </div>
          ) : (
            <>
              <div className="acilis-cizgi" aria-hidden="true">
                <span />
              </div>
              <p className="acilis-asama" aria-hidden="true">
                {asama ? asamaMetni(asama) : t('acilis.yukleniyor')}
              </p>
              <p className="acilis-yavas" aria-hidden="true">
                {t('acilis.yavas')}
              </p>
              {yavas === 2 && (
                <div className="acilis-sorun">
                  <Button variant="secondary" size="lg" onClick={() => window.location.reload()}>
                    {t('acilis.yenidenDene')}
                  </Button>
                </div>
              )}
              <p className="acilis-sr" role="status">
                {yavas ? t('acilis.yavas') : t('acilis.aciliyor')}
              </p>
            </>
          )}
        </div>
      </div>
    </div>
  );
}

/**
 * Açılışı bekleten yer (oturum, açılış verisi, Uzaktan'ın kurulumu): index.html'in açılış ekranı duruyorsa onu tutar ve
 * aşamasını yazar, kendisi bir şey çizmez; ekran çoktan kalktıysa (girişten sonra) aynı ekranı çizer
 */
export function AcilisBekle({ asama }: { asama: AcilisAsamasi }) {
  if (useAcilisTut(asama)) return null;
  return <AcilisEkrani asama={asama} />;
}

/**
 * Yönlendirme karesinde açılış ekranını tutar (`<Navigate>` yanında; App.tsx `Yonlendir`): yönlendirme bir kare boş
 * çizer, o karede tutan kalmazsa ekran kalkıp yeni ekranın yüklenişiyle yeniden belirir gibi titrerdi. Ekran açıksa yeni
 * ekran takılana dek tutar; ekran çoktan kalktıysa hiçbir şey yapmaz ve çizmez (`AcilisBekle`'nin aksine ekranı yeniden
 * göstermez: oturum kapanınca girişe dönüşte açılış ekranı bir kare parlamaz). Aşama yazısını değiştirmez
 */
export function AcilisYonlendirme() {
  useAcilisTut();
  return null;
}

/**
 * Uygulamanın kökünde: ilk çizimde açılışı bekleten yoksa (müşteri ve çağrı ekranı hemen çizilir) açılış ekranı kalkar.
 * Bekleyen varsa sonuncusu kalkınca kendiliğinden kalkar (src/lib/acilis.ts)
 */
export function AcilisGozcu() {
  useEffect(() => kapatmayiPlanla(), []);
  return null;
}
