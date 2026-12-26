import { desc } from 'drizzle-orm';
import initSqlJs from 'sql.js';
import wasmUrl from 'sql.js/dist/sql-wasm.wasm?url';
import type { DemoCesidi, DemoServer } from '@shared/demo';
import { businessDate } from '@shared/time';
import { DEMO_USERS } from '../server/db/seed';
import { MAGAZA_GUN_SURUMU, magazaKullanicilari } from './magaza-senaryosu';
import { exportDatabase, openDatabase, setSqlJs } from './sqljs';
import { cesidiSakla, clearSaved, loadSaved, save, seciliCesit } from './store';
import { acquireLead, follow, lead, resetAll, route } from './tabs';

/**
 * Tarayıcı demosunun çalışma zamanı: gerçek AsilPOS sunucusu (Hono, aynı uçlar ve iş kuralları) sayfanın içinde
 * çalışır. Arayüzün `/api/*` istekleri ağa çıkmadan `app.fetch`'e gider; canlı olaylar da aynı yoldan (SSE).
 * Veritabanı sql.js (bellekte SQLite); her yazmadan sonra IndexedDB'ye kaydedilir. Dış sistemlere (laffogato,
 * lafmaliyet, AsilPOS Uzaktan) istek gitmez. Birden çok sekmede sunucuyu biri çalıştırır (demo/tabs.ts). İki çeşit
 * (KP-25a): kafe (demo/scenario.ts) ve mağaza (demo/magaza-senaryosu.ts); her birinin veritabanı ayrı saklanır.
 */
/**
 * Demonun ilk gününün sürümü (demo/scenario.ts). İlk gün değişince (ör. self servise geçiş) kayıtlı demo yeni ilk
 * günle açılır: eski kayıt eski kurguyu (masalı gün) göstermeye devam etmesin. 3: ad değişikliği (26 Kasım 2026; demonun
 * deposu ve PIN anahtarı yeni adla)
 */
const DEMO_DAY_VERSION = 3;
const VERSION_KEY = 'demo.ilk-gun-surumu';

/** Bu sekmenin açtığı çeşit (açılışta seçimden okunur; sayfa yeniden yüklenmeden değişmez) */
const cesit: DemoCesidi = seciliCesit();

let persistent = true;
let resetting = false;
let saving: Promise<void> | null = null;
let dirty = false;
/** Yanıtı beklenen istek sayısı: onların yazması isteğin kendi kaydına girer */
let inRequest = 0;

/**
 * Veritabanını kaydeder. Yazan istek yanıtını kayıt bittikten sonra alır: onaylanan ödeme sekme hemen kapansa da
 * kaybolmaz. Kayıt sürerken gelen yazmalar bir sonraki turda birlikte kaydedilir.
 */
function persist(): Promise<void> {
  dirty = true;
  saving ??= (async () => {
    try {
      while (dirty && !resetting) {
        dirty = false;
        persistent = await save(exportDatabase(), cesit);
      }
    } finally {
      saving = null;
    }
  })();
  return saving;
}

function aborted(): DOMException {
  return new DOMException('İstek iptal edildi', 'AbortError');
}

/**
 * Yanıt gövdesini isteğin iptal sinyaline bağlar (gerçek `fetch` gibi): canlı akış kapatılınca sunucu tarafındaki
 * döngü de biter.
 */
function bindAbort(res: Response, signal: AbortSignal | null | undefined): Response {
  if (!res.body || !signal) return res;
  const reader = res.body.getReader();
  let controller: ReadableStreamDefaultController<Uint8Array>;
  const body = new ReadableStream<Uint8Array>({
    start(c) {
      controller = c;
    },
    async pull(c) {
      try {
        const { done, value } = await reader.read();
        if (done) c.close();
        else c.enqueue(value);
      } catch (e) {
        c.error(e);
      }
    },
    cancel(reason) {
      return reader.cancel(reason);
    },
  });
  signal.addEventListener(
    'abort',
    () => {
      void reader.cancel(aborted()).catch(() => null);
      try {
        controller.error(aborted());
      } catch {
        /* akış zaten kapandı */
      }
    },
    { once: true },
  );
  return new Response(body, { status: res.status, statusText: res.statusText, headers: res.headers });
}

/** Sunucuyu bu sekmede açar: kayıtlı veritabanı (yoksa kurulum ve örnek gün), sonra istekleri karşılar */
async function startServer() {
  setSqlJs(await initSqlJs({ locateFile: () => wasmUrl }));
  const saved = await loadSaved(cesit);
  openDatabase(saved ?? undefined);

  // Sunucu modülleri veritabanı açıldıktan sonra yüklenir
  const [{ db, runMigrations, schema }, { seedIfEmpty }, { createApp }, { bus }, { seedDemoDay }, { magazayiKur, seedMagazaGunu }] = await Promise.all([
    import('../server/db/client'),
    import('../server/db/seed'),
    import('../server/app'),
    import('../server/lib/events'),
    import('./scenario'),
    import('./magaza-senaryosu'),
  ]);
  const gunSurumu = cesit === 'magaza' ? MAGAZA_GUN_SURUMU : DEMO_DAY_VERSION;
  runMigrations();
  // Kayıt önceki bir iş gününden kaldıysa demo yeni günle açılır: dünden açık gün yeni satışı durdururdu
  // (stale_day), kapanmış günün ertesinde de kasa boş açılırdı
  const { getSyncState, setSyncState, upgradeRoleSets, upgradeStoredSettings } = await import('../server/lib/settings');
  const last = saved && db.select({ date: schema.businessDays.date }).from(schema.businessDays).orderBy(desc(schema.businessDays.date)).limit(1).get();
  if ((last && last.date < businessDate(Date.now())) || (saved && getSyncState<number>(VERSION_KEY) !== gunSurumu)) {
    openDatabase();
    runMigrations();
  }
  // Kayıtlı demo veritabanı site kimliği sütunundan önceyse ürünlerin kimliği kopyalanır (server/index.ts gibi)
  (await import('../server/db/site-kimligi')).fillSiteMenuIds();
  // Kayıtlı demo veritabanı çok şubeli sürümden önceyse Marina'nın kasası olarak sürer (server/index.ts gibi)
  (await import('../server/lib/sube')).eskiKasaSubesiniYaz();
  // Etiket yazıcısı deneme yazıcısıdır: baskı kendiliğinden "gönderilir", kâğıda bir şey çıkmaz. Kafede kapısı kapalı, başlamaz
  const { etiketKoprusunuKur, etiketKoprusuAyarla } = await import('../server/services/etiket-yazici');
  etiketKoprusunuKur(new (await import('../server/lib/etiket-kopru')).SanalYazici());
  // Mağaza: örnek kampanya yok (kafenin happy hour'u); kurulum panelden kurulan mağazanınki gibi, rol ve para
  // yükseltmelerinden önce (profil onlara girer)
  const fresh = seedIfEmpty({ demo: cesit === 'kafe' });
  if (fresh && cesit === 'magaza') await magazayiKur();
  upgradeRoleSets();
  upgradeStoredSettings();
  (await import('../server/sync/option-profile')).upgradeOptionProfiles();
  // Para biçimi şube profilinden (server/index.ts gibi; kafe demosunun profili yoktur, Türk lirası; mağazanınki şilin)
  (await import('../server/lib/para')).paraProfiliniKur();
  // Kayıtlı mağaza demosu bu sürümden önceyse raftaki etiketlerin temeli (server/index.ts gibi)
  (await import('../server/services/etiket-raf')).etiketTemeli();
  etiketKoprusuAyarla();
  const app = createApp();
  if (fresh) {
    await (cesit === 'magaza' ? seedMagazaGunu : seedDemoDay)((req) => app.fetch(req));
    setSyncState(VERSION_KEY, gunSurumu);
  }
  // Zamanlayıcıyla yazan işler de (yazarkasa simülatörü gibi) olay yayar: onlar da kaydedilir. Dışa aktarma hiçbir
  // zaman olayın içinde yapılmaz (sql.js bağlantıyı kapatıp açar); istek sürüyorsa onun kaydı alır
  bus.on('event', () => {
    if (inRequest) dirty = true;
    else setTimeout(() => void persist(), 0);
  });
  window.addEventListener('pagehide', () => void persist());
  if (fresh) await persist();

  lead(
    async (req) => {
      if (resetting) throw new TypeError('Demo sıfırlanıyor');
      if (req.signal?.aborted) throw aborted();
      inRequest++;
      let res: Response;
      try {
        res = await app.fetch(req);
      } finally {
        inRequest--;
      }
      if (req.method !== 'GET' || dirty) await persist();
      return bindAbort(res, req.signal);
    },
    // Sıfırlama bu çeşidin verisini siler. Çeşit değiştiyse (`cesitSec`, bu ya da başka sekmede) silinmez: son
    // yazmalar kaydedilir, sekmeler yeni çeşitle açılır
    async () => {
      if (seciliCesit() !== cesit) {
        await persist();
        resetting = true;
        await saving;
        return;
      }
      resetting = true;
      await saving;
      await clearSaved(cesit);
    },
  );
}

export async function startDemoServer(): Promise<DemoServer> {
  const nativeFetch = globalThis.fetch.bind(globalThis);
  globalThis.fetch = async (input: RequestInfo | URL, init?: RequestInit) => {
    const req = new Request(input, init);
    const url = new URL(req.url);
    if (url.origin === location.origin && url.pathname.startsWith('/api/')) return route(req);
    // Demo dış sistemlere bağlanmaz (laffogato, lafmaliyet): senkron bütçesi ve gizlilik
    if (url.origin !== location.origin) throw new TypeError('Demoda dış sistemlere bağlanılmaz');
    return nativeFetch(input, init);
  };

  const release = await acquireLead(false);
  if (release) {
    try {
      await startServer();
    } catch (e) {
      release();
      throw e;
    }
  } else {
    // Sunucu başka sekmede: istekler ona gider; o sekme kapanınca sıra bu sekmeye gelebilir. Burada açılamazsa
    // (ör. yeni sürüm yayınlandı, eski parçalar yok) kilit bırakılır, sıradaki sekme dener
    follow();
    void acquireLead(true).then(async (won) => {
      if (!won) return;
      try {
        await startServer();
      } catch (e) {
        won();
        console.error('[demo] sunucu bu sekmede açılamadı', e);
      }
    });
  }

  return {
    cesit,
    users: cesit === 'magaza' ? magazaKullanicilari() : DEMO_USERS.map((u) => ({ role: u.role, name: u.name, color: u.color, pin: u.pin })),
    get persistent() {
      return persistent;
    },
    reset: resetAll,
    async cesitSec(yeni) {
      if (yeni === cesit) return;
      if (!cesidiSakla(yeni)) throw new Error('Demo çeşidi bu tarayıcıda saklanamadı');
      // Sunucu sekmesi kaydı bitirip bırakır, öbür sekmeler yeniden yüklenir (sıfırlamanın yolu, veri silinmeden)
      await resetAll();
    },
  };
}
