import type { DemoCesidi } from '@shared/demo';

/**
 * Demo veritabanının tarayıcıdaki kaydı (IndexedDB). Bağlantı açık tutulur: sayfa kapanırken (`pagehide`) yazma
 * beklemeden başlar. Özel pencere ya da kapalı site verisinde açılamazsa demo yalnız bellekte çalışır; hiçbir yerde
 * hata vermez. Her çeşidin (KP-25a) kaydı ayrı anahtarda: kafeninki eski anahtarında kalır (kayıtlı kafe demosu
 * olduğu gibi açılır), mağazanınki yanında. Çeşit seçimi bu tarayıcıda saklanır (`asilpos.demo.cesit`)
 */
const NAME = 'asilpos-demo';
const STORE = 'veri';
const KEYS: Record<DemoCesidi, string> = { kafe: 'veritabani', magaza: 'veritabani-magaza' };
const CESIT_KEY = 'asilpos.demo.cesit';

/** Bu tarayıcıda seçilen çeşit; seçim yoksa (ya da okunamazsa) kafe */
export function seciliCesit(): DemoCesidi {
  try {
    return localStorage.getItem(CESIT_KEY) === 'magaza' ? 'magaza' : 'kafe';
  } catch {
    return 'kafe';
  }
}

/** Çeşidi saklar (kafe seçilince kayıt silinir: seçimsiz tarayıcı kafeyle açılır); saklanamazsa false */
export function cesidiSakla(cesit: DemoCesidi): boolean {
  try {
    if (cesit === 'kafe') localStorage.removeItem(CESIT_KEY);
    else localStorage.setItem(CESIT_KEY, cesit);
    return true;
  } catch {
    return false;
  }
}

let connection: Promise<IDBDatabase> | null = null;

function open(): Promise<IDBDatabase> {
  connection ??= new Promise<IDBDatabase>((ok, fail) => {
    const req = indexedDB.open(NAME, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(STORE);
    req.onsuccess = () => {
      const db = req.result;
      // Başka sekme veritabanını silerse (açılamadı → sıfırla) bağlantı bırakılır
      db.onversionchange = () => {
        db.close();
        connection = null;
      };
      ok(db);
    };
    req.onerror = () => fail(req.error);
    req.onblocked = () => fail(new Error('IndexedDB meşgul'));
  }).catch((e) => {
    connection = null;
    throw e;
  });
  return connection;
}

async function run<T>(mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await open();
  return new Promise<T>((ok, fail) => {
    const tr = db.transaction(STORE, mode);
    const req = fn(tr.objectStore(STORE));
    tr.oncomplete = () => ok(req.result);
    tr.onerror = () => fail(tr.error);
    tr.onabort = () => fail(tr.error);
  });
}

export async function loadSaved(cesit: DemoCesidi): Promise<Uint8Array | null> {
  try {
    const value = await run('readonly', (s) => s.get(KEYS[cesit]));
    return value instanceof Uint8Array ? value : null;
  } catch {
    return null;
  }
}

/** Kaydeder; kaydedilemezse false (demo bellekte sürer) */
export async function save(bytes: Uint8Array, cesit: DemoCesidi): Promise<boolean> {
  try {
    await run('readwrite', (s) => s.put(bytes, KEYS[cesit]));
    return true;
  } catch {
    return false;
  }
}

export async function clearSaved(cesit: DemoCesidi): Promise<void> {
  try {
    await run('readwrite', (s) => s.delete(KEYS[cesit]));
  } catch {
    /* kayıt yoksa silinecek bir şey de yok */
  }
}
