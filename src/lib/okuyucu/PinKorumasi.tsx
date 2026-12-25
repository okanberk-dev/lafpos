import { type ComponentType, lazy, Suspense } from 'react';

type Okutma = import('./algilayici').Okutma;

/**
 * PIN istenirken okutulan barkod PIN denemesi sayılmasın: okuyucu klavye gibi yazar, 13 haneli kodun ilk altı hanesi giriş
 * ekranında PIN olarak gidiyor, birkaç okutmada giriş kilitleniyor ve "PIN taranıyor" alarmı düşüyordu (mağazada kilitli
 * ekranda okutma olağandır). Korumanın altında okuyucunun yazdığı tuş takımına hiç düşmez, `onOkutma` çağrılır; çağıran PIN'i
 * boşaltıp kişiyi uyarır ya da okutulanı satışın sırasına koyar (../approvalStore.ts `okutma`). Düzenlenebilir satış ekranının üstünde açılan onayda da okutmayı bu korumanın kuralı ayırır
 * (./algilayici.ts `PIN_AYARI`): dinleyicisi öncelikli, satış ekranınınki o sürede tuşa dokunmaz (./useOkuyucu.ts).
 *
 * Gönderim ayrıca ertelenmez, klavyenin tuşları tutulur: hane son tuştan en çok KOPMA_MS (50 ms) sonra tuş takımına
 * bırakılır; altıncı hanede kendiliğinden giden PIN de o kadar gecikir, Enter beklemeden bırakır. Okuyucunun yedinci hanesi
 * bu sürede gelir (satış ekranının kopma süresiyle aynı ölçü), kişi 50 ms'yi fark etmez (anlık sayılan sınır 100 ms).
 * Ekrandaki tuşlara dokunarak girişte gecikme yoktur: yalnız klavye dinlenir.
 *
 * Yalnız mağaza kasasında `etkin`; kafede hiçbir şey çizilmez, dinleyici kurulmaz ve okuyucunun kodu inmez (ayrı parça). Parça
 * inmezse ekran korumasız, bugünkü gibi çalışır: giriş ekranı bunun için düşmez
 */
const Yok: ComponentType<{ onOkutma: (o: Okutma) => void }> = () => null;
const PinDinleyici = lazy(() =>
  import('./PinDinleyici').then(
    (m) => ({ default: m?.default ?? Yok }),
    () => ({ default: Yok }),
  ),
);

export function PinKorumasi({ etkin, onOkutma }: { etkin: boolean; onOkutma: (o: Okutma) => void }) {
  if (!etkin) return null;
  return (
    <Suspense fallback={null}>
      <PinDinleyici onOkutma={onOkutma} />
    </Suspense>
  );
}
