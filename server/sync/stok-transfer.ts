import { eq } from 'drizzle-orm';
import { schema, tx } from '../db/client';
import { env } from '../env';
import { Effects } from '../lib/effects';
import { signedFetch } from '../lib/signature';
import { kasaSubesi } from '../lib/sube';
import { siradakiTransferler, transferBildirildi, transferKaydiMi } from '../services/kasa-transfer';
import { EN_UZUN_BEKLEME_MS, vaktiGeldi } from '../services/stok-belge-hesap';
import { httpErrorText, networkErrorText, yanlisSubeMetni } from './lafmaliyet';
import { HIZ_METNI, hizBeklemesi } from './stok-devir';

/**
 * Kasadan depo transferinin bildirimi (`POST /api/panel/pos/stok/transfer`; docs/03-ENTEGRASYON.md §4l). Çağıran stok
 * bildirimlerinin göndericisidir (server/sync/stok-belgesi.ts). Gövde kayıttan, her denemede aynı: yanıtı kaybolan bildirimi
 * panel `islem`'den tanır ve ilk belgenin numarasını döner. Uç panelde yokken (eski panel) saatte bir denenir
 */
export const TRANSFER_YOLU = '/api/panel/pos/stok/transfer';
const SAATLIK_MS = 3600_000;
const TUR_EN_COK = 20;

type Yanit = { ok: true; belge: number; surum: number } | { ok: false; metin: string; bekle: number; red?: boolean };

export function transferYaniti(status: number, json: unknown, headers: Pick<Headers, 'get'> | undefined, bekleme: number): Yanit {
  const g = (json && typeof json === 'object' ? json : {}) as { ok?: unknown; error?: unknown; field?: unknown; belge?: unknown; surum?: unknown };
  const no = (x: unknown): x is number => Number.isInteger(x) && (x as number) > 0;
  if (status === 200) return g.ok === true && no(g.belge) && no(g.surum) ? { ok: true, belge: g.belge, surum: g.surum } : { ok: false, metin: 'Adresten Asil yönetim paneli yanıtı gelmedi (HTTP 200, beklenen gövde yok)', bekle: bekleme };
  if (status === 400) return { ok: false, metin: `Asil yönetim paneli transferi kabul etmedi${typeof g.field === 'string' ? ` (alan: ${g.field.slice(0, 40)})` : ''}`, bekle: EN_UZUN_BEKLEME_MS, red: true };
  if (status === 429) return { ok: false, metin: HIZ_METNI, bekle: hizBeklemesi(headers) };
  if (status === 409 && g.error === 'wrong_branch') return { ok: false, metin: yanlisSubeMetni(json), bekle: SAATLIK_MS };
  return { ok: false, metin: httpErrorText(status, json), bekle: [401, 404, 409, 503].includes(status) ? SAATLIK_MS : bekleme };
}

export async function transferleriGonder(o: { sureMs: number; bekleme: (deneme: number) => number }): Promise<{ sent: number; failed: number }> {
  let sent = 0;
  let failed = 0;
  for (const row of siradakiTransferler(kasaSubesi(), TUR_EN_COK)) {
    if (row.attempts > 0 && !vaktiGeldi(row.nextAttemptAt, Date.now())) continue;
    const deneme = row.attempts + 1;
    const k = row.payload;
    let s: Yanit;
    if (!transferKaydiMi(k)) s = { ok: false, metin: 'Kayıt okunamadı', bekle: EN_UZUN_BEKLEME_MS, red: true };
    else {
      const url = new URL(TRANSFER_YOLU, env.lafmaliyetUrl);
      url.searchParams.set('sube', k.govde.sube);
      try {
        const res = await signedFetch(env.lafmaliyetToken, 'POST', url, k.govde, o.sureMs);
        s = transferYaniti(res.status, res.json, res.headers, o.bekleme(deneme));
      } catch (e) {
        s = { ok: false, metin: networkErrorText(e), bekle: o.bekleme(deneme) };
      }
    }
    const now = Date.now();
    const fx = new Effects();
    tx((t) => {
      if (s.ok && transferKaydiMi(k)) {
        // Deneme bu arada bitmiş olabilir: güncel kayıt okunur, gerçek olduysa panele bir kez de öyle gider
        const simdiki = t.select({ payload: schema.outbox.payload }).from(schema.outbox).where(eq(schema.outbox.id, row.id)).get()?.payload;
        if (transferKaydiMi(simdiki) && simdiki.govde.egitim !== k.govde.egitim) return;
        transferBildirildi(t, row.id, k.govde, s.belge, s.surum, now);
        return;
      }
      if (s.ok) return;
      t.update(schema.outbox).set({ attempts: deneme, lastError: s.metin, nextAttemptAt: now + s.bekle, response: s.red ? { reddedildi: true } : null }).where(eq(schema.outbox.id, row.id)).run();
      if (s.red && row.response?.reddedildi !== true)
        fx.audit(t, { action: 'stok.bildirim_reddedildi', severity: 'uyari', entity: 'stok_transfer', entityId: row.dedupeKey ?? String(row.id), message: `Kasadan depo transferi Asil yönetim paneline gitmedi: ${s.metin}. Stok kasada doğru, panelde eksik görünür` });
    });
    fx.flush();
    console.info(`[stok belgesi] bildirim=transfer kayit=${row.id} sonuc=${s.ok ? `ok belge=${s.belge}` : s.red ? 'ret' : 'bekliyor'}`);
    if (s.ok) sent++;
    else {
      failed++;
      // Bağlantı ya da panel yanıt vermiyorsa sıradakiler de vermez
      if (!s.red) break;
    }
  }
  return { sent, failed };
}
