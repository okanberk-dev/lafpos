import { useSyncExternalStore } from 'react';
import { STOK_OLAY_GECIKME_EN_COK_MS, type StokAcikBelgeDTO, type StokOkutmaDTO } from '@shared/stok-belgesi';
import { ApiError, post } from './api';
import { newUuid } from './requestId';

/**
 * Stok belgesine kasadan okutmanın gönderimi (src/pages/admin/BelgeOkutma.tsx; sunucuda server/sync/stok-belgesi.ts
 * `belgeyeOkut`). Her okutmanın kimliği okutulduğu anda burada bir kez üretilir ve okutma, sunucu yanıtlayana dek cihazda
 * saklanır. Yanıtı kaybolan okutma (zaman aşımı, kopan ağ, yenilenen sayfa) AYNI kimlikle yeniden gider; sunucu kimliği bir
 * kez yazdığı için iki kez sayılmaz. Aynı ürünü iki kez okutmak iki kimliktir, ikisi de sayılır.
 *
 * - **Durum:** `gidiyor` yanıt bekleniyor (ekranda yazılmaz), `belirsiz` yanıt gelmedi ve sayılıp sayılmadığı belli değil,
 *   `sayilmadi` sunucu okutmayı reddetti (nedeni belgeOkutma.ts `okutmaNedeni`). Sayılan okutma listeden çıkar, belgenin
 *   okutmalarında görünür.
 * - **Kesin ret** yalnız okutma ucunun kendi yanıtıdır (400, 409 ve 422, koduyla): sunucu önce kimliğe bakar, yazılmış
 *   okutmaya ret vermez. Öbür her sonuç (ağ, zaman aşımı, 401, 403, 429, 5xx) belirsizdir: önceki deneme yazılmış olabilir.
 *   Reddedilen okutma yeniden gönderildiği an yine belirsizdir: ret yalnız önceki denemeyi anlatır.
 * - **Panelin yazmadığı:** kasa okutmayı yazdı, ama panel belgeye almadı (200, `yazilmadi`; belge o arada kapandı). Okutma
 *   `sayilmadi` olur ve kaldırılana dek durur; aynı kimlikle yeniden göndermek sonucu değiştirmez.
 * - **Yeniden gönderim** stok ekranı açıkken artan aralıkla, sırayla; ekran açılınca hemen; "Yeniden gönder" ile elle.
 * - **Sekmeler:** okutma başına bir kayıt saklanır, sekmeler birbirinin kaydını ezmez. İki sekme aynı okutmayı gönderirse
 *   kimlik aynıdır; birinde sayılan ya da kaldırılan okutma öbüründe de kalkar, durumu değişen öbüründe de değişir.
 *   Birinde yanıtsız kalan ya da reddedilen okutma stok ekranı açık öbür sekmede de görünür ve oradan da gönderilir: ürün orada
 *   yeniden okutulmasın.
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
  /** `sayilmadi`: sunucunun ret yanıtı. Cümle değil yanıt saklanır: ortak kasada satırı başka dilde çalışan kişi de okur */
  ret?: { durum: number; ileti: string; kod: string | null; veri: Record<string, unknown> };
  /** `sayilmadi`: kasa yazdı, panel belgeye almadı. Yeniden gönderilmez, yalnız kaldırılır */
  panelYazmadi?: true;
}

/** Sunucunun yanıtladığı okutma (`sayilmadi`'da nedeniyle). `gecikti`: ekranda "belirsiz" ya da "sayılmadı" diye görünmüştü */
export type OkutmaSonucu = { okutma: BekleyenOkutma; gecikti: boolean } & ({ sayildi: StokOkutmaDTO } | { sayilmadi: true });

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
const kesinRet = (e: unknown): e is ApiError => e instanceof ApiError && e.code !== null && (e.status === 400 || e.status === 409 || e.status === 422);
/** Sıradakileri denemenin anlamı yok: sunucuya ulaşılamıyor ya da oturum kapandı */
const sunucuYok = (e: unknown): boolean => !(e instanceof ApiError) || e.status === 0 || e.status === 401;

function kayitMi(x: unknown): x is BekleyenOkutma {
  const o = x as Partial<BekleyenOkutma> | null;
  return !!o && typeof o.id === 'string' && typeof o.kod === 'string' && typeof o.adet === 'number' && typeof o.an === 'number' && !!o.belge && typeof o.belge.belge === 'number' && typeof o.belge.tur === 'string';
}

/** Saklanan kayıt; bozuksa null */
function kayitOku(metin: string | null): BekleyenOkutma | null {
  try {
    const o: unknown = JSON.parse(metin ?? 'null');
    return kayitMi(o) ? o : null;
  } catch {
    return null;
  }
}

/** Depodan alınan okutma: yanıtı beklenirken saklananın (sayfası kapandı) yazılıp yazılmadığı belli değildir */
const alinan = (o: BekleyenOkutma): BekleyenOkutma => (o.durum === 'sayilmadi' ? o : { ...o, durum: 'belirsiz' });
const suresiGecti = (o: BekleyenOkutma): boolean => Date.now() - o.an > SAKLA_MS;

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
    if (id) {
      if (!this.bul(id)?.panelYazmadi) void this.gonder(id);
    } else void this.dene();
  }

  /** Yalnız sayılmadığı kesin okutma kaldırılır; belirsiz olan sonucu öğrenilene dek kalır */
  kaldir(id: string): void {
    if (this.bul(id)?.durum === 'sayilmadi' && !this.yolda.has(id)) this.cikar(id);
  }

  /** Öbür sekmede okutulan, sayılan, kaldırılan ya da durumu değişen okutma (`storage` olayı) */
  depoOlayi(anahtar: string | null, yeni: string | null): void {
    if (!anahtar?.startsWith(ONEK)) return;
    const id = anahtar.slice(ONEK.length);
    // Yoldaki okutmanın durumunu kendi yanıtı belirler
    if (this.yolda.has(id)) return;
    if (!this.bul(id)) return this.sekmedenAl(id, yeni);
    if (yeni === null) return this.kur(this.okutmalar.filter((o) => o.id !== id));
    const o = kayitOku(yeni);
    if (!o || o.id !== id) return;
    this.kur(this.okutmalar.map((x) => (x.id === id ? alinan(o) : x)));
    this.zamanla();
  }

  /**
   * Öbür sekmenin bu sekmede bilinmeyen okutması, stok ekranı açıksa. Yanıtı beklenen hemen alınmaz: çoğu o anda sayılır.
   * `yavasMs` sonra hâlâ depodaysa (yanıtı gecikti ya da sekmesi kapandı) alınır
   */
  private sekmedenAl(id: string, metin: string | null, bekle = true): void {
    const o = kayitOku(metin);
    if (o?.id !== id || !this.aboneler.size || suresiGecti(o)) return;
    if (bekle && o.durum === 'gidiyor') {
      setTimeout(() => {
        if (!this.bul(id)) this.sekmedenAl(id, this.saklanan(id), false);
      }, okutmaZamanlama.yavasMs);
      return;
    }
    this.ekle([alinan(o)]);
    this.zamanla();
  }

  private saklanan(id: string): string | null {
    try {
      return this.depo()?.getItem(ONEK + id) ?? null;
    } catch {
      return null;
    }
  }

  /** Depodan gelenler okutulma sırasına girer */
  private ekle(yeni: BekleyenOkutma[]) {
    this.kur([...this.okutmalar, ...yeni].sort((a, b) => a.an - b.an));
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
    // Durum aynı kalsa da: öbür sekme kaydı bu arada değiştirmiş olabilir
    this.sakla(yeni);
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
        const o = kayitOku(d.getItem(k));
        if (!o || suresiGecti(o)) d.removeItem(k);
        else if (!this.bul(o.id)) eklenen.push(alinan(o));
      }
    } catch {
      return;
    }
    if (eklenen.length) this.ekle(eklenen);
  }

  /** Tek okutmayı gönderir. `false`: sunucuya ulaşılamadı, sıradakiler de beklesin */
  private async gonder(id: string): Promise<boolean> {
    const o = this.bul(id);
    if (!o || this.yolda.has(id)) return true;
    const gecikti = () => this.bul(id)?.durum !== 'gidiyor';
    this.yolda.add(id);
    // Önceki ret bu denemeyi anlatmaz: yanıtı gelmezse yazılmış olabilir, "sayılmadı" diye kaldırılıp yeniden okutulmasın
    if (o.durum === 'sayilmadi') this.degistir(id, { durum: 'belirsiz', ret: undefined });
    const yavas = setTimeout(() => {
      if (!gecikti()) this.degistir(id, { durum: 'belirsiz' });
    }, okutmaZamanlama.yavasMs);
    try {
      const gecikme = Math.min(STOK_OLAY_GECIKME_EN_COK_MS, Math.max(0, Date.now() - o.an));
      const sayildi = await post<StokOkutmaDTO>(`/stock/belge/${o.belge.belge}/okut`, { kod: o.kod, adet: o.adet, id, gecikme }, { sureMs: okutmaZamanlama.sureMs });
      const g = gecikti();
      // Geri alınmış okutmanın toplamda payı yoktur: yazılmadıysa da söylenecek bir şey kalmaz
      if (sayildi.durum === 'yazilmadi' && !sayildi.geriAlindi) {
        this.degistir(id, { durum: 'sayilmadi', panelYazmadi: true });
        this.bildir({ okutma: this.bul(id) ?? o, gecikti: g, sayilmadi: true });
        return true;
      }
      this.cikar(id);
      this.bildir({ okutma: o, gecikti: g, sayildi });
      return true;
    } catch (e) {
      if (kesinRet(e)) {
        const g = gecikti();
        this.degistir(id, { durum: 'sayilmadi', ret: { durum: e.status, ileti: e.message, kod: e.code, veri: e.data } });
        this.bildir({ okutma: this.bul(id) ?? o, gecikti: g, sayilmadi: true });
        return true;
      }
      this.degistir(id, { durum: 'belirsiz', ret: undefined });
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
      for (const { id } of this.okutmalar.filter((x) => x.durum === 'belirsiz')) {
        // Sıra gelene dek öbür sekme sonucu öğrenmiş olabilir
        if (this.bul(id)?.durum === 'belirsiz' && !(await this.gonder(id))) break;
      }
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
