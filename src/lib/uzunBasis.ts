import { useEffect, useMemo, useRef } from 'react';

/** Uzun basışın süresi: yarım saniyeyi biraz aşan (Siparişler › Kapanan'daki uzun basışla aynı) */
export const UZUN_BASIS_MS = 550;
/** Parmak bu kadar kayarsa basış kaydırmadır (ızgarayı kaydıran kasiyerin penceresi açılmasın) */
const KAYMA_PX = 10;

interface BasisOlayi {
  button: number;
  clientX: number;
  clientY: number;
}
interface Durdurulabilir {
  preventDefault: () => void;
  stopPropagation?: () => void;
  /** Tıklamada: klavyenin (Enter, boşluk) tıklamasında 0, parmağın ya da farenin tıklamasında 1 ve üstü */
  detail?: number;
}

/**
 * Uzun basış denetleyicisi (React'siz, sınanabilir): dokunmatikte, farede ve kalemde yarım saniyelik basış `onLong`'u bir
 * kez çağırır. Uzun basıştan sonra gelen tıklama yutulur (ürün sepete eklenmez); kısa dokunuş eskisi gibi geçer. Parmak
 * kayarsa, basış iptal olursa (tarayıcı kaydırmayı üstlenince `pointercancel`) ya da sağ tuşla basılırsa çağrılmaz.
 * Bağlam menüsü (farede sağ tık, klavyede menü tuşu, bazı dokunmatik ekranlarda basılı tutma) aynı işi görür; uzun basış
 * zaten açtıysa ikinci kez açmaz. Tarayıcının kendi menüsü çıkmaz
 */
export function uzunBasis(onLong: () => void, ms = UZUN_BASIS_MS) {
  let timer: ReturnType<typeof setTimeout> | null = null;
  let fired = false;
  let start = { x: 0, y: 0 };
  const clear = () => {
    if (timer) clearTimeout(timer);
    timer = null;
  };
  return {
    down(e: BasisOlayi) {
      fired = false;
      clear();
      if (e.button !== 0) return;
      start = { x: e.clientX, y: e.clientY };
      timer = setTimeout(() => {
        timer = null;
        fired = true;
        onLong();
      }, ms);
    },
    move(e: BasisOlayi) {
      if (timer && Math.hypot(e.clientX - start.x, e.clientY - start.y) > KAYMA_PX) clear();
    },
    up: clear,
    cancel: clear,
    /**
     * Tıklama uzun basıştan sonra mı geldi: öyleyse yutulur (`true`). Klavyenin tıklaması yutulmaz: sağ tıkın ardından
     * fare tıklaması gelmez, işaret kalsaydı karta Enter'la basmak bir kez boşa giderdi
     */
    click(e: Durdurulabilir): boolean {
      if (!fired) return false;
      fired = false;
      if (e.detail === 0) return false;
      e.preventDefault();
      e.stopPropagation?.();
      return true;
    },
    contextMenu(e: Durdurulabilir) {
      e.preventDefault();
      clear();
      if (fired) return;
      fired = true;
      onLong();
    },
    dispose: clear,
  };
}

/**
 * Bileşen için: kartın kabına verilecek olay işleyicileri. `onLong` yoksa (yetki yok) işleyici yok, kart eskisi gibi.
 * Tıklama yakalama evresinde yutulur: kartın içindeki düğmeler (boy, seçenekler) de uzun basıştan sonra eklemez
 */
export function useUzunBasis(onLong: (() => void) | undefined) {
  const latest = useRef(onLong);
  useEffect(() => {
    latest.current = onLong;
  });
  const on = !!onLong;
  const u = useMemo(() => uzunBasis(() => latest.current?.()), []);
  useEffect(() => u.dispose, [u]);
  return useMemo(
    () =>
      on
        ? {
            onPointerDown: (e: BasisOlayi) => u.down(e),
            onPointerMove: (e: BasisOlayi) => u.move(e),
            onPointerUp: () => u.up(),
            onPointerLeave: () => u.cancel(),
            onPointerCancel: () => u.cancel(),
            onClickCapture: (e: Durdurulabilir) => void u.click(e),
            onContextMenu: (e: Durdurulabilir) => u.contextMenu(e),
          }
        : {},
    [on, u],
  );
}
