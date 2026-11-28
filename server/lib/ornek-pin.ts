import { DEMO_USERS } from '../db/seed';
import { hashPin } from './auth';

/**
 * Deneme modunun örnek PIN'leri (server/db/seed.ts `DEMO_USERS`): giriş ekranında herkese görünür, gerçek kullanımda
 * verilmez. "Denemeyi bitir" (services/deneme.ts) ve ladmin'den gelen ilk personel (services/ilk-personel.ts) aynı
 * denetimi kullanır. Özetler anahtar (`env.secret`) belli olduktan sonra, ilk sorulduğunda hesaplanır
 */
let sampleHashes: Set<string> | null = null;

export function isSamplePinHash(pinHash: string): boolean {
  sampleHashes ??= new Set(DEMO_USERS.map((u) => hashPin(u.pin)));
  return sampleHashes.has(pinHash);
}

export const isSamplePin = (pin: string) => isSamplePinHash(hashPin(pin));
