import { type ComponentType, lazy, type LazyExoticComponent } from 'react';

/**
 * Önden yüklenebilen ekran (10 Aralık 2026, kasa hız ölçümü): `React.lazy` ekranın parçasını ancak ekran çizilirken
 * ister. Girişten sonra ana ekranın parçası açılış verisi geldikten, kabuk çizildikten ve yönlendirme bittikten sonra
 * isteniyordu; ilk adisyonun büyük parçası da masaya basınca. `onYukle()` aynı içe aktarımı önceden başlatır: ekran
 * çizilince parça hazırdır. İçe aktarım bir kez yapılır (ekran da önden yükleme de aynı sözü kullanır).
 *
 * Güncellemeden sonra eski sayfanın istediği parça yoksa davranış değişmez: içe aktarımın hatası main.tsx'teki
 * `vite:preloadError` dinleyicisine düşer, sayfa bir kez yenilenir (ekrana basınca da aynısı olurdu). Önden yüklemenin
 * hatası sahipsiz söz reddi olarak hata kaydına düşmez
 */
export type YuklenebilirEkran<P> = LazyExoticComponent<ComponentType<P>> & { onYukle: () => void };

export function yuklenebilir<P>(yukle: () => Promise<{ default: ComponentType<P> }>): YuklenebilirEkran<P> {
  let soz: Promise<{ default: ComponentType<P> }> | undefined;
  const bir = () => (soz ??= yukle());
  return Object.assign(lazy(bir), {
    onYukle: () => {
      bir().catch(() => {
        /* ekran çizilince aynı hata görünür; burada sessiz */
      });
    },
  });
}

/** Tarayıcı boştayken (en geç `enGec` ms sonra) çalıştırır; iptal işlevi döner */
export function bostaCalistir(is: () => void, enGec = 2000): () => void {
  const w = globalThis as typeof globalThis & { requestIdleCallback?: (cb: () => void, o?: { timeout: number }) => number; cancelIdleCallback?: (id: number) => void };
  if (w.requestIdleCallback && w.cancelIdleCallback) {
    const id = w.requestIdleCallback(is, { timeout: enGec });
    return () => w.cancelIdleCallback!(id);
  }
  const id = setTimeout(is, 200);
  return () => clearTimeout(id);
}
