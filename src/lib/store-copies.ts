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
 * yeniden verir. Bırakma, liste ya da alma isteği düşse de deneme durmaz; bırakılan nüshayı öbür kasa ekranları da duyar
 * (`okc.store_copy_bekliyor`), bırakan ekran kapansa da biri sorar. Kâğıt yarım çıkmış olabilirse nüsha bu ekranda en çok
 * `EN_COK_DENEME` kez denenir. Onayı ulaşmayan nüsha bu sekmede yeniden basılmaz, onay yeniden gider.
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
  /** Basılamadı: nüsha yeniden bekler. `yarim`: kâğıdın bir kısmı çıkmış olabilir (denetim kaydına yazılır) */
  birak: (receiptId: string, claim: string, yarim: boolean) => Promise<void>;
}

/** Kâğıdın hiç çıkmadığı kesin değilse nüsha bu sekmede en çok bu kadar denenir: her dakika bir yarım kâğıt çıkmasın */
const EN_COK_DENEME = 3;

/** Sunucunun verip geri almadığı nüsha iki dakika kimseye verilmez (`STORE_COPY_LEASE_MS`): o süre aşılana dek sorulur */
const SORMAYA_DEVAM_MS = 3 * 60_000;

export interface StoreCopyQueueOpts {
  ready?: () => boolean;
  /** Nüsha alınamadı ya da basılamadı: ilk seferde ve ekran denemeyi bırakınca (`birakti`), fiş başına birer kez */
  hata?: (receiptId: string, e: unknown, birakti: boolean) => void;
  /** Bu hatada kâğıt hiç çıkmadı (yazıcıya bağlanılamadı): sınırsız yeniden denenir. Verilmezse hiçbir hata sayılmaz */
  kagitKesinCikmadi?: (e: unknown) => boolean;
  /** Kâğıt yarım çıkmış olabilir: bırakırken sunucuya söylenir */
  yarimKaldi?: (e: unknown) => boolean;
  /** Yazıcının kendisi yok (ağda yanıt vermiyor): sıradaki nüshalar da çıkmaz, bu tur biter */
  yaziciYok?: (e: unknown) => boolean;
  /** Basılamayan nüsha bu kadar sonra yeniden sorulur; verilmezse yalnız olayda ve bağlantı kurulunca */
  yenidenMs?: number;
  /** Deneme sayıları (fiş → sayı): ekran kilitlenip açılınca kuyruk yeniden kurulur, sayı sıfırlanmasın diye dışarıdan */
  deneme?: Map<string, number>;
}

export function storeCopyQueue(api: StoreCopyApi, print: (copies: ClaimedStoreCopy[]) => Promise<void>, opts: StoreCopyQueueOpts = {}) {
  const ready = opts.ready ?? (() => true);
  /** Bu sekmede basılan nüshalar: ikinci kez alınmaz */
  const done = new Set<string>();
  /** Basıldı ama onayı sunucuya ulaşmadı: anahtarıyla yeniden denenir */
  const unconfirmed = new Map<string, string>();
  /** Basılamadı ama geri bırakma isteği düştü: anahtarıyla yeniden denenir */
  const birakilacak = new Map<string, { claim: string; yarim: boolean }>();
  /** Kâğıdın hiç çıkmadığı kesin olmayan denemeler (fiş → sayı) */
  const deneme = opts.deneme ?? new Map<string, number>();
  const vazgecildi = (id: string) => (deneme.get(id) ?? 0) >= EN_COK_DENEME;
  /** Basılamadığı söylenen nüshalar: sunucu yeniden verdikçe uyarı yinelenmez */
  const soylenen = new Set<string>();
  const basilamadi = (id: string, e: unknown) => {
    const birakti = vazgecildi(id);
    if (soylenen.has(id) && !birakti) return;
    soylenen.add(id);
    opts.hata?.(id, e, birakti);
  };
  let chain: Promise<void> = Promise.resolve();
  let syncQueued = false;
  let kapandi = false;
  let zaman: ReturnType<typeof setTimeout> | null = null;
  /** Bu ana dek liste boş dönse de sorulur: yanıtı kaybolan ya da önceki ekranda kalan alış süresi dolunca listeye döner */
  let sormayaDevam = 0;

  const confirm = async (id: string, claim: string) => {
    try {
      await api.printed(id, claim);
      unconfirmed.delete(id);
    } catch {
      // Sonraki turda yeniden denenir
    }
  };

  const geriBirak = async (id: string, b: { claim: string; yarim: boolean }) => {
    try {
      await api.birak(id, b.claim, b.yarim);
      birakilacak.delete(id);
    } catch {
      // Sonraki turda yeniden denenir; o da olmazsa sunucu süresi dolunca kendisi yeniden verir
      birakilacak.set(id, b);
    }
  };

  /** Önceki turlardan kalan onay ve bırakmalar */
  const borclar = async () => {
    for (const [id, claim] of [...unconfirmed]) await confirm(id, claim);
    if (birakilacak.size) yenidenDene();
    for (const [id, b] of [...birakilacak]) await geriBirak(id, b);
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
    for (const id of new Set(ids)) {
      // Yazdıramayan (görünmeyen) sekme nüsha almaz: alırsa nüsha süresi dolana dek kimseye verilmezdi
      if (kapandi || !ready()) break;
      if (done.has(id) || vazgecildi(id)) continue;
      const copy = await api.claim(id).catch((e: unknown) => {
        basilamadi(id, e);
        sormayaDevam = Date.now() + SORMAYA_DEVAM_MS;
        yenidenDene();
        return null;
      });
      if (!copy) continue;
      birakilacak.delete(id);
      try {
        await print([copy]);
      } catch (e) {
        // Yazdırılamadı: söylenir, onay gitmez, nüsha geri bırakılır
        if (opts.kagitKesinCikmadi && !opts.kagitKesinCikmadi(e)) deneme.set(id, (deneme.get(id) ?? 0) + 1);
        basilamadi(id, e);
        await geriBirak(id, { claim: copy.claim, yarim: !!opts.yarimKaldi?.(e) });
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
      await borclar();
      let bekleyen: { id: string }[];
      try {
        bekleyen = await api.pending();
      } catch (e) {
        yenidenDene();
        throw e;
      }
      if (Date.now() < sormayaDevam) yenidenDene();
      await take(bekleyen.map((p) => p.id));
    });
  };

  return {
    sync,
    /** Ekran açıldı: önceki ekranın alıp basamadığı nüsha süresi dolunca listeye döner, o süre boyunca da sorulur */
    acilis(): Promise<void> {
      sormayaDevam = Date.now() + SORMAYA_DEVAM_MS;
      return sync();
    },
    /** Ekran kapanıyor: bekleyen yeniden deneme çalışmaz */
    dur() {
      kapandi = true;
      if (zaman) clearTimeout(zaman);
      zaman = null;
    },
    /**
     * Canlı olay: `okc.paid` (fiş kimliği varsa o nüsha, yoksa, eski sürümün olayı, bekleyenler) ve bir ekranın
     * basamayıp bıraktığı nüsha (`okc.store_copy_bekliyor`: bir dakika sonra sorulur)
     */
    onEvent(e: Pick<LiveEvent, 'topic' | 'kind' | 'receiptId'>): Promise<void> | null {
      if (e.topic !== 'okc') return null;
      if (e.kind === 'okc.store_copy_bekliyor') yenidenDene();
      if (e.kind !== 'okc.paid') return null;
      const id = typeof e.receiptId === 'string' && e.receiptId ? e.receiptId : null;
      return id
        ? run(async () => {
            await borclar();
            await take([id]);
          })
        : sync();
    },
  };
}
