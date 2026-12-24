import Database from 'better-sqlite3';
import { drizzle } from 'drizzle-orm/better-sqlite3';
import { migrate } from 'drizzle-orm/better-sqlite3/migrator';
import { resolve } from 'node:path';
import { env, ROOT } from '../env';
import * as schema from './schema';

export const sqlite = new Database(env.dbFile);
sqlite.pragma('journal_mode = WAL');
sqlite.pragma('synchronous = NORMAL');
sqlite.pragma('foreign_keys = ON');
sqlite.pragma('busy_timeout = 5000');
// Denetim noktasından sonra -wal dosyası 64 MB'tan büyük kalmaz (yoğun bir gün onu şişirse de disk geri döner)
sqlite.pragma('journal_size_limit = 67108864');

export const db = drizzle(sqlite, { schema });
export type DB = typeof db;
export type Tx = Parameters<Parameters<DB['transaction']>[0]>[0];

export function runMigrations() {
  migrate(db, { migrationsFolder: resolve(ROOT, 'drizzle') });
}

/**
 * Yazılan yedek dosyası açılıyor, sağlam ve kasanın şimdiki satırlarını taşıyor mu; değilse atar. Deneme satışlarını silen
 * işlem yalnız bundan geçen yedekle başlar (server/jobs.ts `dogrulanmisYedek`)
 */
export function yedegiDenetle(file: string): void {
  const y = new Database(file, { fileMustExist: true });
  try {
    if (y.pragma('quick_check', { simple: true }) !== 'ok') throw new Error('yedek dosyası bozuk');
    for (const tablo of ['products', 'customers', 'orders', 'payments', 'stock_moves', 'stock_docs_applied']) {
      const say = (d: Database.Database) => d.prepare(`select count(*) from ${tablo}`).pluck().get();
      if (say(y) !== say(sqlite)) throw new Error(`yedekte eksik kayıt var (${tablo})`);
    }
  } finally {
    y.close();
  }
}

/** Tek işlemde çalıştırır (better-sqlite3 eşzamanlıdır; iç içe çağrı kayıt noktası açar). */
export function tx<T>(fn: (t: Tx) => T): T {
  return db.transaction(fn);
}

export { schema };
