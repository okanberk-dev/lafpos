import type { LiveEvent } from '@shared/events';
import type { OrderDTO } from '@shared/types';

/**
 * Cihaz ödemesinin işyeri nüshası kasa ekranında (docs/04-YAZARKASA.md §4.1; sunucu `server/okc/store-copy.ts`).
 * Basılmamış nüshayı sunucu bilir; ekran nüshayı sunucudan alır (atomik: iki sekme ya da iki cihazdan yalnız biri),
 * basar ve "basıldı" der. Ne zaman sorar:
 *
 * - `okc.paid` olayında: olaydaki fiş (`receiptId`) doğrudan alınır. Fiş kimliği taşımayan eski olayda bekleyenler sorulur.
 * - Açılışta ve canlı bağlantı yeniden kurulunca (`sync`): olay kaçtıysa (ekran kapalı, yenileniyor, kilitli, bağlantı
 *   kopuk) nüsha o zaman basılır.
 *
 * İşler sırayla yürür (aynı sekmede iki alma ya da iki yazdırma üst üste binmez). Basılamayan nüshanın onayı gitmez:
 * ekran onu geri bırakır ve bir dakika sonra yeniden dener (`yenidenMs`); bırakamadan kapandıysa sunucu süresi dolunca
 * yeniden verir. Onayı ulaşmayan nüsha bu sekmede yeniden basılmaz, onay yeniden gider.
 * `ready` yanlışken (sekme görünmüyor: tarayıcı arka plandaki sekmede yazdırmayı bekletir) nüsha alınmaz; görünür bir
 * sekme alır, yoksa nüsha sunucuda bekler ve sekme görünür olunca sorulur.
 */

/** Sunucunun bu ekrana verdiği nüsha (`POST /okc/store-copies/:id/claim`) */
export interface ClaimedStoreCopy {
  receiptId: string;
  /** Alışın anahtarı: "basıldı" onayıyla geri gider */
  claim: string;
  order: OrderDTO;
  /** Bu fişin ödemeleri */
  payments: { id: string; methodName: string; amount: number; tip: number; userName: string | null }[];
  device: { receiptNo: number | null; zNo: number | null; docKind: string | null; docId: string | null };
  /** Ödemenin anı */
  at: number;
}

export interface StoreCopyApi {
  /** Basılmayı bekleyen nüshalar */
  pending: () => Promise<{ id: string }[]>;
  /** Nüshayı bu ekrana al; başka ekran aldıysa ya da artık basılmayacaksa null */
  claim: (receiptId: string) => Promise<ClaimedStoreCopy | null>;
  /** "Basıldı" onayı; nüsha başka ekrana verildiyse de sessizce biter. Hata atarsa (ağ) onay sonra yeniden denenir */
  printed: (receiptId: string, claim: string) => Promise<void>;
  /** Basılamadı: nüsha yeniden bekler */
  birak: (receiptId: string, claim: string) => Promise<void>;
}

export interface StoreCopyQueueOpts {
  ready?: () => boolean;
  /** Nüsha alınamadı ya da basılamadı; fiş başına bir kez */
  hata?: (receiptId: string, e: unknown) => void;
  /** Yazıcının kendisi yok (ağda yanıt vermiyor): sıradaki nüshalar da çıkmaz, bu tur biter */
  yaziciYok?: (e: unknown) => boolean;
  /** Basılamayan nüsha bu kadar sonra yeniden sorulur; verilmezse yalnız olayda ve bağlantı kurulunca */
  yenidenMs?: number;
}

export function storeCopyQueue(api: StoreCopyApi, print: (copies: ClaimedStoreCopy[]) => Promise<void>, opts: StoreCopyQueueOpts = {}) {
  const ready = opts.ready ?? (() => true);
  /** Bu sekmede basılan nüshalar: ikinci kez alınmaz */
  const done = new Set<string>();
  /** Basıldı ama onayı sunucuya ulaşmadı: anahtarıyla yeniden denenir */
  const unconfirmed = new Map<string, string>();
  /** Basılamadığı söylenen nüshalar: sunucu yeniden verdikçe uyarı yinelenmez */
  const soylenen = new Set<string>();
  const basilamadi = (id: string, e: unknown) => {
    if (soylenen.has(id)) return;
    soylenen.add(id);
    opts.hata?.(id, e);
  };
  let chain: Promise<void> = Promise.resolve();
  let syncQueued = false;
  let kapandi = false;
  let zaman: ReturnType<typeof setTimeout> | null = null;

  const confirm = async (id: string, claim: string) => {
    try {
      await api.printed(id, claim);
      unconfirmed.delete(id);
    } catch {
      // Sonraki turda yeniden denenir
    }
  };

  const yenidenDene = () => {
    if (zaman || kapandi || !opts.yenidenMs) return;
    zaman = setTimeout(() => {
      zaman = null;
      void sync();
    }, opts.yenidenMs);
  };

  /** Nüshalar teker teker alınır, basılır ve onaylanır: yazıcı arada susarsa basılanlar ikinci kez çıkmaz */
  const take = async (ids: string[]) => {
    for (const [id, claim] of [...unconfirmed]) await confirm(id, claim);
    for (const id of new Set(ids)) {
      // Yazdıramayan (görünmeyen) sekme nüsha almaz: alırsa nüsha süresi dolana dek kimseye verilmezdi
      if (kapandi || !ready()) break;
      if (done.has(id)) continue;
      const copy = await api.claim(id).catch((e: unknown) => {
        basilamadi(id, e);
        return null;
      });
      if (!copy) continue;
      try {
        await print([copy]);
      } catch (e) {
        // Yazdırılamadı: söylenir, onay gitmez, nüsha geri bırakılır
        basilamadi(id, e);
        try {
          await api.birak(id, copy.claim);
        } catch {
          // Bırakılamadı: sunucu süresi dolunca kendisi yeniden verir
        }
        yenidenDene();
        if (opts.yaziciYok?.(e)) break;
        continue;
      }
      done.add(id);
      unconfirmed.set(id, copy.claim);
      await confirm(id, copy.claim);
    }
  };

  const run = (job: () => Promise<void>): Promise<void> => {
    chain = chain.then(job).catch(() => undefined);
    return chain;
  };

  /** Bekleyen nüshaları sorar, alabildiklerini basar. Sırada bekleyen bir sorgu varsa ikincisi eklenmez */
  const sync = (): Promise<void> => {
    if (syncQueued) return chain;
    syncQueued = true;
    return run(async () => {
      syncQueued = false;
      await take((await api.pending()).map((p) => p.id));
    });
  };

  return {
    sync,
    /** Ekran kapanıyor: bekleyen yeniden deneme çalışmaz */
    dur() {
      kapandi = true;
      if (zaman) clearTimeout(zaman);
      zaman = null;
    },
    /** Canlı olay: yalnız `okc.paid`; fiş kimliği varsa o nüsha, yoksa (eski sürümün olayı) bekleyenler */
    onEvent(e: Pick<LiveEvent, 'topic' | 'kind' | 'receiptId'>): Promise<void> | null {
      if (e.topic !== 'okc' || e.kind !== 'okc.paid') return null;
      const id = typeof e.receiptId === 'string' && e.receiptId ? e.receiptId : null;
      return id ? run(() => take([id])) : sync();
    },
  };
}
