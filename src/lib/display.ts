import { useEffect } from 'react';
import type { BootstrapDTO, DisplayStateDTO, OrderDTO } from '@shared/types';
import { put } from './api';
import type { PendingLine } from './cart';
import { displayOrder } from './estimate';
import { readLocalPref, useLocalPref, writeLocalPref } from './hooks';

type Outgoing = { kind: 'idle' } | Omit<Extract<DisplayStateDTO, { kind: 'order' }>, 'at'> | Omit<Extract<DisplayStateDTO, { kind: 'thanks' }>, 'at'>;

/**
 * Seçilebilen müşteri ekranları (sahibin onayı, 14 Aralık 2026): ikinci kasa kendi ekranına yansıtsın diye "Kasa 2".
 * Sunucu her geçerli adı kabul eder (server/routes/display.ts `codeOf`); ekran adresi `?ekran=<ad>`
 */
export const EKRAN_ADLARI = ['kasa', 'kasa-2'] as const;
export type EkranAdi = (typeof EKRAN_ADLARI)[number];
/** Müşteri ekranının yolu: seçilen adla, yoksa kasa */
export const musteriEkraniYolu = (code: string) => `/musteri-ekrani?ekran=${code || 'kasa'}`;
/** Ekranı açan pencerenin adı: her ekranın kendi penceresi (aynı cihazda Kasa 2 açık duran Kasa penceresini çevirmez) */
export const musteriPencereAdi = (code: string) => (code && code !== 'kasa' ? `asilpos-musteri-${code}` : 'asilpos-musteri');
/** Son seçilen ekranın adı: yansıtma kapatılıp yeniden açılınca geri gelir (ikinci kasa her seferinde seçmez) */
export function hatirlananEkranAdi(): EkranAdi {
  const ad = readLocalPref<string>('display.lastName', 'kasa');
  return (EKRAN_ADLARI as readonly string[]).includes(ad) ? (ad as EkranAdi) : 'kasa';
}
export const ekranAdiniHatirla = (ad: EkranAdi) => writeLocalPref('display.lastName', ad);

/** Bu cihazın yansıttığı müşteri ekranının adı; boşsa yansıtmaz (cihaz başına, Adisyon › İşlemler'den) */
export function useDisplayCode(): [string, (v: string) => void] {
  const [code, setCode] = useLocalPref<string>('display.code', KASA_PC ? 'kasa' : '');
  // Kasa bilgisayarı her zaman kendi müşteri ekranına yansıtır (sahibin isteği, 22 Kas 2026): eskiden kapatılmış
  // ("") tercih yansıtmayı sessizce durduruyordu
  return [KASA_PC && !code ? 'kasa' : code, setCode];
}

/**
 * Kasa bilgisayarının kendisi (Windows'ta sunucunun çalıştığı bilgisayardaki kasa penceresi): ikinci ekranda açılan
 * müşteri ekranına (`/musteri-ekrani?ekran=kasa`; kasa-yazici.ps1 açar) kendiliğinden yansıtır ve kapatılamaz
 * (`useDisplayCode`; Adisyon › İşlemler'deki düğme orada hep açık). Başka cihazlar (tablet, telefon) eskisi gibi
 * oradan açıp kapatır
 */
export const KASA_PC = typeof window !== 'undefined' && /^(localhost|127\.0\.0\.1|\[::1\])$/.test(window.location.hostname) && /Windows/i.test(window.navigator.userAgent) && import.meta.env.MODE !== 'demo';

/** Son gönderilen durum: adisyondan çıkınca yalnız adisyon gösteriliyorsa "hoş geldiniz"e dönülür */
let lastKind: Outgoing['kind'] = 'idle';
/**
 * Gönderilmeyi bekleyen adisyon görüntüsü (300 ms toplanır). Teşekkür ya da hoş geldiniz gidince iptal olur: ödemeden
 * hemen önce kurulan zamanlayıcı teşekkürün ardından ateşlenip ekranı ödenmemiş adisyona döndürüyordu (e2e, 28 Eki 2026)
 */
let pendingOrder: ReturnType<typeof setTimeout> | null = null;
/** Gönderimler sırayla: önce çıkan istek sonra çıkanı (teşekkürü) ezmesin */
let queue: Promise<unknown> = Promise.resolve();

/** Ekranda durması gereken son adisyon görüntüsü: tazeleme bununla yeniden gönderir */
let lastSent: { code: string; state: Outgoing } | null = null;
let refresher: ReturnType<typeof setInterval> | null = null;
/** Adisyon görüntüsü bu aralıkla yeniden gönderilir: bir gönderim düştüyse (ağ, sunucu yeniden açıldı) ekran düzelir */
const REFRESH_MS = 10_000;

export function sendDisplay(code: string, state: Outgoing) {
  if (pendingOrder) {
    clearTimeout(pendingOrder);
    pendingOrder = null;
  }
  if (!code) return;
  lastKind = state.kind;
  lastSent = { code, state };
  queue = queue.then(() => put(`/display/${code}`, state)).catch(() => null);
  if (!refresher && typeof window !== 'undefined') {
    refresher = setInterval(() => {
      // Yalnız adisyon görüntüsü tazelenir: teşekkür ve karşılama tek seferlik (teşekkür uzamasın)
      if (lastSent?.state.kind !== 'order' || lastKind !== 'order') return;
      const { code: c, state: s } = lastSent;
      queue = queue.then(() => put(`/display/${c}`, s)).catch(() => null);
    }, REFRESH_MS);
  }
}

/**
 * Açık adisyonu müşteri ekranına yansıtır: kalemler (gönderilmemişler dahil), indirim, servis ve tutar
 * (`displayOrder`). Adisyondan çıkınca ekran "hoş geldiniz"e döner. Gönderim 300 ms toplanır; ekran yalnız ad,
 * adet ve tutarı görür. `kod` verilirse (mağaza satış ekranı ve kafe adisyonu) yansıtılan ekran odur: ekranı açıp kapatan
 * pencere aynı durumu değiştirir, açılan ekran o satışta ya da adisyonda yansımaya başlar. Verilmezse cihazın tercihi.
 */
export function useCustomerDisplay(boot: BootstrapDTO, order: OrderDTO | undefined, pending: PendingLine[], label: string, kod?: string) {
  const [tercih] = useDisplayCode();
  const code = kod ?? tercih;
  useEffect(() => {
    if (!code || !order) return;
    // Adisyon bu ekrandayken kapandı (ödeme cihazdan geldi, başka ekran kapattı): ekranda sipariş duruyorsa teşekkür
    // (ödeme penceresi ayrıca gönderdiyse aynı teşekkür; ekran zaten teşekkürdeyse dokunulmaz)
    if (order.status === 'kapali' && lastKind === 'order') {
      if (pendingOrder) clearTimeout(pendingOrder);
      pendingOrder = null;
      sendDisplay(code, { kind: 'thanks', total: order.total });
      return;
    }
    if (order.status !== 'acik') return;
    const state = displayOrder(boot, order, pending, label);
    // Boş adisyon (satış sonrası yeni satış) ekrandaki "teşekkürler"i ezmesin; ama ekranda sipariş duruyorsa (son kalem
    // silindi) karşılamaya döner (saha, 22 Kas 2026)
    if (!state) {
      if (lastKind === 'order') {
        if (pendingOrder) clearTimeout(pendingOrder);
        pendingOrder = null;
        sendDisplay(code, { kind: 'idle' });
      }
      return;
    }
    if (pendingOrder) clearTimeout(pendingOrder);
    pendingOrder = setTimeout(() => sendDisplay(code, state), 300);
  }, [code, order, pending, boot, label]);
  // Adisyondan çıkınca ekran "hoş geldiniz"e döner (kapandıysa "teşekkürler"i ödeme penceresi göndermiştir)
  useEffect(
    () => () => {
      if (pendingOrder) {
        clearTimeout(pendingOrder);
        pendingOrder = null;
      }
      if (code && lastKind === 'order') sendDisplay(code, { kind: 'idle' });
    },
    [code],
  );
}
