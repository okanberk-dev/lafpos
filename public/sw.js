// AsilPOS servis çalışanı. İki iş:
// 1. AsilPOS Uzaktan'da patrona telefon bildirimi (Web Push, api/_bildirim.ts): gösterir, dokununca paneli açar.
// 2. Adı içerik özeti taşıyan derleme dosyalarını (/assets/<ad>-<özet>.<uzantı>) önbellekten verir: Vercel onları
//    `max-age=0, must-revalidate` ile verir, telefon her açılışta her dosyayı siteye sorardı. Özet içerikten gelir: aynı
//    ad hep aynı içeriktir; yeni derleme yeni adlar ister. Yalnız sağlam yanıt saklanır (200, aynı köken, yönlendirmesiz,
//    sayfa değil): 404 saklanmaz, dağıtım sırasında eksik dosya sonra yeniden istenir.
// Başka hiçbir isteğe dokunulmaz: sayfa (index.html), /api/, /guncelleme/, /demo/ ve adı özetsiz dosyalar bugünkü gibi
// siteden gelir (canlı veri ve yeni sürüm her zaman siteden). Önbellek sınırlıdır: en eski girişler düşer.
const VARLIK_ONBELLEGI = 'asilpos-varlik-v1';
const VARLIK_SINIRI = 200;
const VARLIK_YOLU = /^\/assets\/[\w.-]+-[\w-]{8,}\.[a-z0-9]+$/i;

function varlikMi(request) {
  if (request.method !== 'GET' || request.headers.has('range')) return false;
  const url = new URL(request.url);
  return url.origin === self.location.origin && !url.search && VARLIK_YOLU.test(url.pathname);
}

function saklanir(res) {
  const tur = (res && res.headers.get('content-type')) || '';
  return !!res && res.ok && res.status === 200 && res.type === 'basic' && !res.redirected && !tur.includes('text/html');
}

/** Eklenme sırasıyla en eski girişler düşer (yeniden yazılan giriş sona geçer) */
async function sinirla(cache) {
  const keys = await cache.keys();
  await Promise.all(keys.slice(0, Math.max(0, keys.length - VARLIK_SINIRI)).map((k) => cache.delete(k)));
}

async function sakla(cache, url, res) {
  await cache.put(url, res);
  await sinirla(cache);
}

async function varlik(e) {
  // Önbellek yoksa ya da açılamazsa (depolama kapalı) istek her zamanki gibi siteye gider
  const cache = await Promise.resolve()
    .then(() => caches.open(VARLIK_ONBELLEGI))
    .catch(() => null);
  const hit = cache && (await cache.match(e.request.url, { ignoreVary: true }).catch(() => null));
  if (hit) return hit;
  const res = await fetch(e.request);
  if (cache && saklanir(res)) {
    const saklama = sakla(cache, e.request.url, res.clone()).catch(() => undefined);
    try {
      e.waitUntil(saklama);
    } catch {
      // Yanıt sayfaya yine gider; saklama sürerse kendiliğinden biter
    }
  }
  return res;
}

/** Sayfanın çalışan kurulmadan önce yüklediği dosyalar (lib/servis-calisani.ts): ikinci açılış da siteye sormasın */
async function isit(adresler) {
  const cache = await caches.open(VARLIK_ONBELLEGI);
  for (const a of adresler.slice(0, 100)) {
    let request;
    try {
      request = new Request(a);
    } catch {
      continue;
    }
    if (!varlikMi(request) || (await cache.match(request.url, { ignoreVary: true }))) continue;
    const res = await fetch(request).catch(() => null);
    if (saklanir(res)) await cache.put(request.url, res);
  }
  await sinirla(cache);
}

self.addEventListener('install', (e) => {
  self.skipWaiting();
  // Chrome: derleme dosyası dışındaki istekler çalışanı hiç uyandırmadan ağa gider (sayfa açılışı beklemez)
  try {
    if (e.addRoutes) e.waitUntil(e.addRoutes([{ condition: { not: { urlPattern: { pathname: '/assets/*' } } }, source: 'network' }]).catch(() => undefined));
  } catch {
    // Kural biçimini bilmeyen tarayıcı: getirme işleyicisi aynı ayrımı yapar
  }
});

self.addEventListener('activate', (e) =>
  e.waitUntil(
    caches
      .keys()
      .then((adlar) => Promise.all(adlar.filter((a) => a.startsWith('asilpos-varlik-') && a !== VARLIK_ONBELLEGI).map((a) => caches.delete(a))))
      .catch(() => undefined)
      .then(() => self.clients.claim()),
  ),
);

self.addEventListener('fetch', (e) => {
  if (varlikMi(e.request)) e.respondWith(varlik(e));
});

self.addEventListener('message', (e) => {
  const d = e.data;
  if (d && d.tur === 'varliklar' && Array.isArray(d.adresler)) e.waitUntil(isit(d.adresler.filter((a) => typeof a === 'string')).catch(() => undefined));
});

self.addEventListener('push', (e) => {
  let data = {};
  try {
    data = e.data ? e.data.json() : {};
  } catch {
    data = { title: 'AsilPOS', body: e.data ? e.data.text() : '' };
  }
  e.waitUntil(
    self.registration.showNotification(data.title || 'AsilPOS', {
      body: data.body || '',
      tag: data.tag || 'asilpos',
      icon: '/icons/icon-192.png',
      badge: '/icons/icon-192.png',
      data: { url: data.url || '/patron' },
    }),
  );
});

self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  const url = (e.notification.data && e.notification.data.url) || '/patron';
  e.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((list) => {
      for (const c of list) if ('focus' in c) return c.navigate(url).then((w) => (w || c).focus());
      return self.clients.openWindow(url);
    }),
  );
});
