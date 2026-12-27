import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { OrderDTO } from '@shared/types';
import type { FakePavo } from './fake-pavo';
import type { Harness } from './harness';

/**
 * Cihazın adresi değişen mağaza (tests/pavo-adres.test.ts, tests/pavo-takip.test.ts): kendi sertifikasıyla HTTPS sunan sahte
 * cihaz ve kasanın ona satış göndermesi. Cihaz 127.0.0.x adresleri arasında taşınır (hepsi bu bilgisayar)
 */

/** Sertifika üretilemeyen bilgisayarda bu testler atlanır (sertifika sabitleme testi gibi) */
export const openssl = spawnSync('openssl', ['version']).status === 0;

export function sertifikaUret(): { key: string; cert: string } {
  const dir = mkdtempSync(join(tmpdir(), 'pavo-tls-'));
  try {
    const key = join(dir, 'c.key');
    const cert = join(dir, 'c.crt');
    spawnSync('openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-keyout', key, '-out', cert, '-days', '1', '-subj', '/CN=pavo-test'], { stdio: 'ignore' });
    return { key: readFileSync(key, 'utf8'), cert: readFileSync(cert, 'utf8') };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

export interface Bulunan {
  suruyor: boolean;
  at: number | null;
  sonrakiAt: number | null;
  sonuc: 'bulundu' | 'ayni' | 'secim' | 'sertifika' | 'yok' | null;
  eski: string | null;
  yeni: string | null;
  adaylar: { url: string; ok: boolean; message: string | null; sertifika?: 'ayni' | 'baska' }[];
}
export interface PavoDurumu {
  provider: string;
  lastError: { message: string; at: number } | null;
  pavo: { url: string | null; serial: string | null; paired: boolean; certificate: string | null; busy: string | null; arama: Bulunan };
}
export interface Sepet {
  id: string;
  status: string;
  error: string | null;
}

export const uyu = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

/** Koşul sağlanana dek bekler; süre dolarsa son değeri gösteren hata */
export async function bekle<T>(oku: () => Promise<T> | T, tamam: (v: T) => boolean, sureMs = 9000): Promise<T> {
  const son = Date.now() + sureMs;
  for (;;) {
    const v = await oku();
    if (tamam(v)) return v;
    if (Date.now() > son) throw new Error(`Beklenen olmadı: ${JSON.stringify(v)}`);
    await uyu(40);
  }
}

export function magaza(h: Harness, cihaz: () => FakePavo) {
  const durum = () => h.ok<PavoDurumu>('patron', 'GET', '/okc/status');
  return {
    durum,
    /** Tek kahvelik yeni tezgâh adisyonu */
    async adisyon(): Promise<OrderDTO> {
      const product = h.boot.products.find((p) => p.name === 'Türk Kahvesi')!;
      const o = await h.ok<OrderDTO>('kasa', 'POST', '/orders', { type: 'tezgah' });
      return h.ok<OrderDTO>('kasa', 'POST', `/orders/${o.id}/items`, { items: [{ productId: product.id, qty: 1 }] });
    },
    /** Müdürün gözünden: kör kasada kapanmış adisyonun ödemeleri gelmez */
    oku: (id: string) => h.ok<OrderDTO>('mudur', 'GET', `/orders/${id}`),
    sepetler: (orderId: string) => h.ok<Sepet[]>('kasa', 'GET', `/okc/orders/${orderId}/receipts`),
    async sepet(orderId: string): Promise<Sepet> {
      return (await h.ok<Sepet[]>('kasa', 'GET', `/okc/orders/${orderId}/receipts`))[0]!;
    },
    gonder: (orderId: string) => h.call<{ receipt: Sepet; error: string; code: string }>('kasa', 'POST', `/okc/orders/${orderId}/send`, {}),
    /** Cihaza giden satışların sayısı (yanıtı ne olursa olsun) */
    satisSayisi: () => cihaz().requests.filter((r) => r.path === '/CompleteSale').length,
    kaydet: (address: string, serial = cihaz().serial) => h.call<PavoDurumu & { code: string; error: string }>('patron', 'PUT', '/okc/pavo', { address, serial }),
    /** İsteğin sıra no'su */
    sira: (path: string) => cihaz().requests.filter((r) => r.path === path).map((r) => (r.body.TransactionHandle as { TransactionSequence: number }).TransactionSequence),
  };
}
