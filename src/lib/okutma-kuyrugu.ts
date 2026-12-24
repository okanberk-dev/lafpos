import { useSyncExternalStore } from 'react';
import { STOK_OLAY_GECIKME_EN_COK_MS, type StokAcikBelgeDTO, type StokOkutmaDTO } from '@shared/stok-belgesi';
import { ApiError, errorMessage, post } from './api';
import { newUuid } from './requestId';

/**
 * Stok belgesine kasadan okutmanın gönderimi (src/pages/admin/BelgeOkutma.tsx; sunucuda server/sync/stok-belgesi.ts
 * `belgeyeOkut`). Her okutmanın kimliği okutulduğu anda burada bir kez üretilir ve okutma, sunucu yanıtlayana dek cihazda
 * saklanır. Yanıtı kaybolan okutma (zaman aşımı, kopan ağ, yenilenen sayfa) AYNI kimlikle yeniden gider; sunucu kimliği bir
 * kez yazdığı için iki kez sayılmaz. Aynı ürünü iki kez okutmak iki kimliktir, ikisi de sayılır.
 *
 * - **Durum:** `gidiyor` yanıt bekleniyor (ekranda yazılmaz), `belirsiz` yanıt gelmedi ve sayılıp sayılmadığı belli değil,
 *   `sayilmadi` sunucu okutmayı reddetti (nedeniyle). Sayılan okutma listeden çıkar, belgenin okutmalarında görünür.
 * - **Kesin ret** yalnız okutma ucunun kendi yanıtıdır (400, 409 ve 422, koduyla): sunucu önce kimliğe bakar, yazılmış
 *   okutmaya ret vermez. Öbür her sonuç (ağ, zaman aşımı, 401, 403, 429, 5xx) belirsizdir: önceki deneme yazılmış olabilir.
 * - **Yeniden gönderim** stok ekranı açıkken artan aralıkla, sırayla; ekran açılınca hemen; "Yeniden gönder" ile elle.
 * - **Sekmeler:** okutma başına bir kayıt saklanır, sekmeler birbirinin kaydını ezmez. İki sekme aynı okutmayı gönderirse
 *   kimlik aynıdır; birinde sayılan ya da kaldırılan okutma öbüründe de kalkar.
 *
 * İstek kasanın kendi sunucusuna gider: tarayıcının "çevrimdışı" demesi okutmayı bekletmez
 */
export interface BekleyenOkutma {
  /** Okutmanın kimliği (uuid): her denemede aynı */
  id: string;
  /** Okutulduğu belgenin başlığı: belge panelde kapanıp listeden çıksa da pencere açılabilsin */
  belge: StokAcikBelgeDTO;
  kod: string;
  adet: number;
  /** Okutma anı (cihazın saati; sunucuya yalnız geçen süre gider) */
  an: number;
  durum: 'gidiyor' | 'belirsiz' | 'sayilmadi';
  /** `sayilmadi`'nın nedeni */
  neden?: string;
}

/** Sunucunun yanıtladığı okutma. `gecikti`: ekranda "belirsiz" ya da "sayılmadı" diye görünmüştü */
export type OkutmaSonucu = { okutma: BekleyenOkutma; gecikti: boolean } & ({ sayildi: StokOkutmaDTO } | { hata: unknown });

type Depo = Pick<Storage, 'getItem' | 'setItem' | 'removeItem' | 'key' | 'length'>;

// Demo (/demo) aynı alan adında kasayla yan yana açılır: kayıtları karışmasın (src/lib/api.ts `TOKEN_KEY` gibi)
const ONEK = import.meta.env?.MODE === 'demo' ? 'asilpos.demo.okutma.' : 'asilpos.okutma.';
/** Saklanan okutma bu kadar sonra atılır: kasa da kimliği 90 gün tutar */
const SAKLA_MS = 60 * 86400_000;

export const okutmaZamanlama = {
  /** Yanıt en çok bu kadar beklenir */
  sureMs: 10_000,
  /** Yanıtı bu kadar gecikince "belirsiz" yazılır (hızlı yanıtta satır hiç görünmez) */
  yavasMs: 2_000,
  /** Yeniden gönderim aralıkları (sonuncusu sürer) */
  beklemeMs: [2_000, 5_000, 10_000, 30_000],
};

/** Sunucu okutmayı kesin olarak yazmadı mı */
const kesinRet = (e: unknown): boolean => e instanceof ApiError && e.code !== null && (e.status === 400 || e.status === 409 || e.status === 422);
/** Sıradakileri denemenin anlamı yok: sunucuya ulaşılamıyor ya da oturum kapandı */
const sunucuYok = (e: unknown): boolean => !(e instanceof ApiError) || e.status === 0 || e.status === 401;

function kayitMi(x: unknown): x is BekleyenOkutma {
  const o = x as Partial<BekleyenOkutma> | null;
  return !!o && typeof o.id === 'string' && typeof o.kod === 'string' && typeof o.adet === 'number' && typeof o.an === 'number' && !!o.belge && typeof o.belge.belge === 'number' && typeof o.belge.tur === 'string';
}

export class OkutmaKuyrugu {
  private okutmalar: readonly BekleyenOkutma[] = [];
  private yolda = new Set<string>();
  private aboneler = new Set<() => void>();
  private sonucDinleyenler = new Set<(s: OkutmaSonucu) => void>();
  private zamanlayici: ReturnType<typeof setTimeout> | null = null;
  private deneme = 0;
  private deniyor = false;

  /** `depo`: cihazın deposu (localStorage); yoksa (özel pencere) okutmalar yalnız sayfa açıkken bekler */
  constructor(private depo: () => Depo | null) {}

  anlik = () => this.okutmalar;

  /** İlk abonede (stok ekranı açıldı) cihazda bekleyenler okunur ve hemen gönderilir; son abone gidince aralıklı deneme durur */
  abone = (fn: () => void) => {
    this.aboneler.add(fn);
    if (this.aboneler.size === 1) {
      this.depodanOku();
      this.deneme = 0;
      void this.dene();
    }
    return () => {
      this.aboneler.delete(fn);
      if (!this.aboneler.size) this.zamanlayiciyiKaldir();
    };
  };

  sonucDinle(fn: (s: OkutmaSonucu) => void): () => void {
    this.sonucDinleyenler.add(fn);
    return () => void this.sonucDinleyenler.delete(fn);
  }

  /** Yeni okutma: kimliği burada bir kez üretilir, istekten önce cihaza yazılır */
  okut(belge: StokAcikBelgeDTO, kod: string, adet: number): void {
    const o: BekleyenOkutma = { id: newUuid(), belge, kod, adet, an: Date.now(), durum: 'gidiyor' };
    this.sakla(o);
    this.kur([...this.okutmalar, o]);
    void this.gonder(o.id);
  }

  /** "Yeniden gönder": bütün bekleyenler (ya da tek okutma) şimdi, aynı kimliklerle */
  yenidenGonder(id?: string): void {
    this.deneme = 0;
    if (id) void this.gonder(id);
    else void this.dene();
  }

  /** Yalnız sayılmadığı kesin okutma kaldırılır; belirsiz olan sonucu öğrenilene dek kalır */
  kaldir(id: string): void {
    if (this.bul(id)?.durum === 'sayilmadi' && !this.yolda.has(id)) this.cikar(id);
  }

  /** Öbür sekmede sayılan ya da kaldırılan okutma (`storage` olayı) */
  depoOlayi(anahtar: string | null, yeni: string | null): void {
    if (!anahtar?.startsWith(ONEK) || yeni !== null) return;
    const id = anahtar.slice(ONEK.length);
    // Yoldaki okutmayı kendi yanıtı çıkarır
    if (this.bul(id) && !this.yolda.has(id)) this.kur(this.okutmalar.filter((o) => o.id !== id));
  }

  private bul = (id: string) => this.okutmalar.find((o) => o.id === id);

  private kur(yeni: readonly BekleyenOkutma[]) {
    this.okutmalar = yeni;
    for (const fn of [...this.aboneler]) fn();
  }

  private degistir(id: string, ek: Partial<BekleyenOkutma>) {
    const o = this.bul(id);
    if (!o) return;
    const yeni = { ...o, ...ek };
    this.kur(this.okutmalar.map((x) => (x === o ? yeni : x)));
    if (yeni.durum !== o.durum) this.sakla(yeni);
  }

  private sakla(o: BekleyenOkutma) {
    try {
      this.depo()?.setItem(ONEK + o.id, JSON.stringify(o));
    } catch {
      /* depo dolu ya da kapalı: okutma yalnız sayfada bekler */
    }
  }

  private cikar(id: string) {
    try {
      this.depo()?.removeItem(ONEK + id);
    } catch {
      /* depo kapalı */
    }
    this.kur(this.okutmalar.filter((o) => o.id !== id));
  }

  private depodanOku() {
    const eklenen: BekleyenOkutma[] = [];
    try {
      const d = this.depo();
      if (!d) return;
      const anahtarlar = Array.from({ length: d.length }, (_, i) => d.key(i)).filter((k): k is string => !!k?.startsWith(ONEK));
      for (const k of anahtarlar) {
        let o: unknown = null;
        try {
          o = JSON.parse(d.getItem(k) ?? 'null');
        } catch {
          /* bozuk kayıt */
        }
        if (!kayitMi(o) || Date.now() - o.an > SAKLA_MS) d.removeItem(k);
        // Sayfa yanıt gelmeden kapandı: yazılıp yazılmadığı belli değil
        else if (!this.bul(o.id)) eklenen.push(o.durum === 'sayilmadi' ? o : { ...o, durum: 'belirsiz' });
      }
    } catch {
      return;
    }
    if (eklenen.length) this.kur([...this.okutmalar, ...eklenen].sort((a, b) => a.an - b.an));
  }

  /** Tek okutmayı gönderir. `false`: sunucuya ulaşılamadı, sıradakiler de beklesin */
  private async gonder(id: string): Promise<boolean> {
    const o = this.bul(id);
    if (!o || this.yolda.has(id)) return true;
    const gecikti = () => this.bul(id)?.durum !== 'gidiyor';
    this.yolda.add(id);
    const yavas = setTimeout(() => {
      if (!gecikti()) this.degistir(id, { durum: 'belirsiz' });
    }, okutmaZamanlama.yavasMs);
    try {
      const gecikme = Math.min(STOK_OLAY_GECIKME_EN_COK_MS, Math.max(0, Date.now() - o.an));
      const sayildi = await post<StokOkutmaDTO>(`/stock/belge/${o.belge.belge}/okut`, { kod: o.kod, adet: o.adet, id, gecikme }, { sureMs: okutmaZamanlama.sureMs });
      const g = gecikti();
      this.cikar(id);
      this.bildir({ okutma: o, gecikti: g, sayildi });
      return true;
    } catch (e) {
      if (kesinRet(e)) {
        const g = gecikti();
        this.degistir(id, { durum: 'sayilmadi', neden: errorMessage(e) });
        this.bildir({ okutma: o, gecikti: g, hata: e });
        return true;
      }
      this.degistir(id, { durum: 'belirsiz', neden: undefined });
      return !sunucuYok(e);
    } finally {
      clearTimeout(yavas);
      this.yolda.delete(id);
      this.zamanla();
    }
  }

  /** Belirsiz okutmaları eskisi önce, sırayla yeniden gönderir */
  private async dene() {
    if (this.deniyor) return;
    this.deniyor = true;
    this.zamanlayiciyiKaldir();
    try {
      for (const o of this.okutmalar.filter((x) => x.durum === 'belirsiz')) if (!(await this.gonder(o.id))) break;
    } finally {
      this.deniyor = false;
      this.zamanla();
    }
  }

  /** Belirsiz okutma varken ve ekran açıkken sıradaki denemeyi kurar */
  private zamanla() {
    if (this.deniyor || this.zamanlayici || !this.aboneler.size) return;
    if (!this.okutmalar.some((o) => o.durum === 'belirsiz' && !this.yolda.has(o.id))) {
      if (!this.yolda.size) this.deneme = 0;
      return;
    }
    const bekle = okutmaZamanlama.beklemeMs[Math.min(this.deneme++, okutmaZamanlama.beklemeMs.length - 1)]!;
    this.zamanlayici = setTimeout(() => {
      this.zamanlayici = null;
      void this.dene();
    }, bekle);
  }

  private zamanlayiciyiKaldir() {
    if (this.zamanlayici) clearTimeout(this.zamanlayici);
    this.zamanlayici = null;
  }

  private bildir(s: OkutmaSonucu) {
    for (const fn of [...this.sonucDinleyenler]) fn(s);
  }
}

/** Cihazın okutma kuyruğu */
export const okutmaKuyrugu = new OkutmaKuyrugu(() => {
  try {
    return globalThis.localStorage ?? null;
  } catch {
    return null;
  }
});
// Öbür sekme kuyruğu değiştirince. DOM türü olmadan: sunucunun tsconfig'iyle denetlenen test bu modülü içe aktarır
const pencere = globalThis as unknown as { addEventListener?: (tur: 'storage', fn: (e: { key: string | null; newValue: string | null }) => void) => void };
pencere.addEventListener?.('storage', (e) => okutmaKuyrugu.depoOlayi(e.key, e.newValue));

/** Sunucunun yanıtını bekleyen ve sayılmayan okutmalar (eskisi önce); çağıran ekran açıkken aralıklı yeniden gönderim sürer */
export const useBekleyenOkutmalar = () => useSyncExternalStore(okutmaKuyrugu.abone, okutmaKuyrugu.anlik, okutmaKuyrugu.anlik);
