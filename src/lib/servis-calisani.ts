/**
 * Servis çalışanının kaydı (13 Aralık 2026, AsilPOS Uzaktan'ın hız ölçümü). `public/sw.js` adı içerik özeti taşıyan
 * derleme dosyalarını (/assets/) önbellekten verir: Vercel bunları `max-age=0, must-revalidate` ile verdiği için telefon
 * her açılışta her dosyayı siteye soruyordu. Yalnız Uzaktan'da kaydedilir:
 * - kasa bu dosyaları zaten bir yıllık önbellek başlığıyla verir (server/app.ts `arayuzOnbellegi`), kazanç yok;
 * - tarayıcı demosu Uzaktan derlemesi değildir (`REMOTE` kapalı); Uzaktan'ın çalışanı /demo/ isteklerine dokunmaz.
 * Kayıt bildirim izni istemez: izin yalnız Merkez'deki "Bu telefonda aç" ile sorulur (lib/push.ts). Kayıt sayfa
 * yüklendikten sonra yapılır, açılışla yarışmaz; sonra sayfanın yüklediği derleme dosyaları çalışana bildirilir ki ikinci
 * açılış da siteye sormasın
 */
export function servisCalisaniniKaydet(): void {
  // Servis çalışanı yalnız güvenli adreste (https ya da bu bilgisayar) ve destekleyen tarayıcıda
  if (typeof window === 'undefined' || !window.isSecureContext || !('serviceWorker' in navigator)) return;
  const kaydet = () => {
    navigator.serviceWorker
      .register('/sw.js', { scope: '/' })
      .then(() => navigator.serviceWorker.ready)
      .then((reg) => {
        const adresler = performance
          .getEntriesByType('resource')
          .map((e) => e.name)
          .filter((u) => u.startsWith(`${location.origin}/assets/`));
        reg.active?.postMessage({ tur: 'varliklar', adresler });
      })
      .catch(() => undefined);
  };
  if (document.readyState === 'complete') kaydet();
  else window.addEventListener('load', kaydet, { once: true });
}
