/**
 * "Yerel ikizi gizle, siteli ikizi göster" (MARINA-İKİZ, shared/menu-ikiz.ts): ModPOS döneminden kasada açılmış yerel
 * ürünün yerine aynı adlı siteli/panelli kopyası satılsın. Üç adım, kasada ve AsilPOS Uzaktan'dan (`menu.ikiz`):
 *
 * 1. `dene` (kuru çalıştırma): hiçbir şey yazmaz; liste durum kaydına (`sync_state` › `menu.ikiz`) ve Uzaktan özetine.
 * 2. `uygula`: yalnız gün kapalıyken, kuru çalıştırmanın listesi değişmemişken ve adlı yedekten sonra, tek işlemde.
 *    Yerel kopya gizlenir, siteli kopya görünür; yerelde Büyük boy yoksa siteli kopyanın Büyük boyu bu şubede kapalı
 *    kalır (`boyKapali`: site ve panel eşitlemesi bu ürünlere L yazmaz). Fiyatı farklı ikiz uygulanmaz.
 * 3. `geri`: adlı yedekten sonra, tek işlemde bütün uygulamaların önceki hâli (gizlilik, Büyük boy) geri yazılır.
 *
 * Satırlar, adisyonlar, satış geçmişi ve Z değişmez; ürün silinmez. docs/03-ENTEGRASYON.md §4h
 */
import { eq, inArray } from 'drizzle-orm';
import { IKIZ_OZET_EN_COK_BAYT, type IkizOzeti, ikizOzetiniSigdir, ikizPlani, type IkizPlani, type IkizUrunu, type IkizUygulamasi } from '@shared/menu-ikiz';
import { db, schema, type DB, type Tx, tx } from '../db/client';
import { Effects } from '../lib/effects';
import { HttpError } from '../lib/http';
import { getSyncState, setSyncState } from '../lib/settings';
import { getOpenDay } from '../services/orders';

/** Durum kaydının anahtarı */
export const IKIZ_DURUM = 'menu.ikiz';
/** Büyük boyu bu şubede kapalı ürünlerin kimlikleri (site ve panel eşitlemesi okur) */
export const BOY_KAPALI = 'menu.boy-kapali';

interface UygulamaKaydi extends IkizUygulamasi {
  /** Değişen ürünlerin ilk uygulamadan önceki hâli: geri alma bunu yazar */
  once: Record<string, { hidden: boolean; priceL: number | null }>;
  /** Bu işin Büyük boyunu kapattığı ürünler */
  kapatilanL: string[];
}

interface IkizKaydi {
  plan: IkizPlani | null;
  uygulama: UygulamaKaydi | null;
  geri: { at: number; kim: string; yedek: string | null } | null;
}

const oku = (): IkizKaydi => ({ plan: null, uygulama: null, geri: null, ...(getSyncState<Partial<IkizKaydi>>(IKIZ_DURUM) ?? {}) });

/** Büyük boyu bu şubede kapalı ürünler (yoksa boş): eşitleme bu ürünlerin L fiyatını yazmaz, ürün tek boy satılır */
export function boyKapali(t: Tx | DB = db): Set<string> {
  const row = t.select().from(schema.syncState).where(eq(schema.syncState.key, BOY_KAPALI)).get();
  return new Set(Array.isArray(row?.value) ? (row.value as unknown[]).filter((v): v is string => typeof v === 'string') : []);
}

/**
 * Planın okuduğu ürünler: fiyat ve KDV, satışta olup olmadığı, siparişin düştüğü hazırlık yeri (ürünün ya da kategorisinin
 * istasyonu, server/services/menu.ts `stationFor`), kategori, onu kapsayan etkin happy hour kuralları ve paket
 * platformunun ürün eşlemesi
 */
function urunler(t: Tx | DB): IkizUrunu[] {
  const P = schema.products;
  const kategoriler = new Map(t.select({ id: schema.categories.id, name: schema.categories.name, stationId: schema.categories.stationId }).from(schema.categories).all().map((c) => [c.id, c]));
  const istasyonlar = new Map(t.select({ id: schema.stations.id, name: schema.stations.name }).from(schema.stations).all().map((s) => [s.id, s.name]));
  const hh = t.select().from(schema.happyHours).where(eq(schema.happyHours.active, true)).all();
  const platformda = new Set(
    t
      .select({ productId: schema.platformProducts.productId })
      .from(schema.platformProducts)
      .all()
      .map((m) => m.productId)
      .filter((id): id is string => !!id),
  );
  return t
    .select({
      id: P.id,
      name: P.name,
      extSource: P.extSource,
      extRemovedAt: P.extRemovedAt,
      hidden: P.hidden,
      price: P.price,
      priceL: P.priceL,
      kdvRate: P.kdvRate,
      active: P.active,
      categoryId: P.categoryId,
      stationId: P.stationId,
    })
    .from(P)
    .all()
    .map((p) => {
      const k = kategoriler.get(p.categoryId);
      const istasyon = p.stationId ?? k?.stationId ?? null;
      return {
        id: p.id,
        name: p.name,
        extSource: p.extSource ?? null,
        extRemovedAt: p.extRemovedAt ?? null,
        hidden: p.hidden,
        price: p.price,
        priceL: p.priceL ?? null,
        kdvRate: p.kdvRate,
        satista: p.active,
        istasyon: istasyon ? (istasyonlar.get(istasyon) ?? null) : null,
        kategori: k?.name ?? null,
        happyHour: hh
          .filter((h) => (h.productIds ?? []).includes(p.id) || (h.categoryIds ?? []).includes(p.categoryId))
          .map((h) => h.id)
          .sort()
          .join(','),
        platform: platformda.has(p.id),
      };
    });
}

/** Şimdiki plan (yazmaz) */
export function ikizPlaniniCikar(now = Date.now(), t: Tx | DB = db) {
  return ikizPlani(urunler(t), now, boyKapali(t));
}

const ozetMetni = (p: IkizPlani) =>
  `${p.sayilar.uygulanir} satır uygulanır${p.sayilar.fiyatFarki ? `, ${p.sayilar.fiyatFarki} satır fiyat farkı yüzünden bekler (önce şube fiyatı)` : ''}${p.sayilar.belirsiz ? `, ${p.sayilar.belirsiz} satır elle bakılmalı` : ''}${p.sayilar.zaten ? `, ${p.sayilar.zaten} satır zaten tamam` : ''}`;

/** Kuru çalıştırma: hiçbir ürün yazılmaz; liste durum kaydına (uygulama bu listeyle karşılaştırır) */
export function ikizDene(now = Date.now()): { plan: IkizPlani; mesaj: string } {
  const { plan } = ikizPlaniniCikar(now);
  setSyncState(IKIZ_DURUM, { ...oku(), plan });
  return { plan, mesaj: `Kuru çalıştırma: ${ozetMetni(plan)}; hiçbir şey değişmedi` };
}

const yedekAdi = (dosya: string) => dosya.split(/[\\/]/).pop() ?? null;
const adliYedek = (label: string) => async () => (await import('../jobs')).backupNamed(label);

interface Secenek {
  kim: string;
  /**
   * Uygulamayı isteyenin gördüğü listenin parmak izi (AsilPOS Uzaktan'daki kart). Verildiyse kasanın son kuru
   * çalıştırmasıyla aynı olmalı: kart eski listeyi gösterirken yeni liste uygulanmasın
   */
  iz?: string;
  now?: number;
  backup?: () => Promise<string>;
}

async function yedekAl(o: Secenek, label: string): Promise<string | null> {
  try {
    return yedekAdi(await (o.backup ?? adliYedek(label))());
  } catch {
    throw new HttpError(500, 'Önce alınması gereken yedek yazılamadı (disk dolu olabilir); hiçbir şey değişmedi', 'backup_failed');
  }
}

/**
 * Uygulama: gün kapalı, kuru çalıştırma var ve listesi değişmemiş, yedek alındı. Önceki uygulama varsa üstüne biner
 * (önceki hâl ilk değerleriyle saklanır; geri alma hepsini döndürür)
 */
export async function ikizUygula(o: Secenek): Promise<{ mesaj: string; uygulama: IkizUygulamasi }> {
  if (getOpenDay(db)) throw new HttpError(409, 'Kasada gün açık: ikizler yalnız gün kapalıyken değiştirilir; hiçbir şey değişmedi', 'day_open');
  const kayit = oku();
  if (!kayit.plan) throw new HttpError(409, 'Önce kuru çalıştırın: liste görülmeden uygulanmaz', 'no_plan');
  if (o.iz != null && o.iz !== kayit.plan.iz) {
    throw new HttpError(409, 'Görülen liste kasadaki son kuru çalıştırmanın listesi değil (liste değişti ya da başka biri yeniden kuru çalıştırdı). Yeni listeye bakıp yeniden uygulayın; hiçbir şey değişmedi', 'plan_changed');
  }
  const simdi = ikizPlaniniCikar(o.now ?? Date.now());
  if (simdi.plan.iz !== kayit.plan.iz) {
    setSyncState(IKIZ_DURUM, { ...kayit, plan: simdi.plan });
    throw new HttpError(409, 'Kuru çalıştırmadan beri ürünler değişti; yeni liste çıkarıldı, ona bakıp yeniden uygulayın. Hiçbir şey değişmedi', 'plan_changed');
  }
  if (!simdi.degisiklikler.length) throw new HttpError(409, `Uygulanacak satır yok (${ozetMetni(simdi.plan)})`, 'nothing');
  const yedek = await yedekAl(o, 'ikiz-oncesi');
  // Yedek sürerken gün açıldıysa uygulanmaz
  if (getOpenDay(db)) throw new HttpError(409, 'Yedek alınırken kasada gün açıldı; hiçbir şey değişmedi', 'day_open');
  const now = o.now ?? Date.now();
  const fx = new Effects();
  const sonuc = tx((t) => {
    // İşlemin içinde yeniden: yedek sürerken değişen ürün yazılmasın
    const p = ikizPlani(urunler(t), now, boyKapali(t));
    if (p.plan.iz !== kayit.plan!.iz) throw new HttpError(409, 'Yedek alınırken ürünler değişti; hiçbir şey değişmedi. Yeniden kuru çalıştırın', 'plan_changed');
    const once = { ...(kayit.uygulama?.once ?? {}) };
    const kapatilanL = new Set(kayit.uygulama?.kapatilanL ?? []);
    const kapali = boyKapali(t);
    const P = schema.products;
    const satirlar = t.select().from(P).where(inArray(P.id, p.degisiklikler.map((d) => d.urunId))).all();
    const byId = new Map(satirlar.map((r) => [r.id, r]));
    let gosterilen = 0;
    let gizlenen = 0;
    for (const d of p.degisiklikler) {
      const r = byId.get(d.urunId);
      if (!r) continue;
      once[r.id] ??= { hidden: r.hidden, priceL: r.priceL ?? null };
      // Büyük boyu kapanan üründe sitenin son özeti (L'li) silinir: sonraki önizleme sahte "diğer" değişikliği göstermesin
      if (d.lKapat) {
        kapali.add(r.id);
        kapatilanL.add(r.id);
      }
      if (d.hidden && !r.hidden) gizlenen++;
      if (!d.hidden && r.hidden) gosterilen++;
      t.update(P)
        .set({ hidden: d.hidden, ...(d.lKapat ? { priceL: null, extHash: null } : {}), updatedAt: now })
        .where(eq(P.id, r.id))
        .run();
    }
    t.insert(schema.syncState)
      .values({ key: BOY_KAPALI, value: [...kapali].sort(), updatedAt: now })
      .onConflictDoUpdate({ target: schema.syncState.key, set: { value: [...kapali].sort(), updatedAt: now } })
      .run();
    const uygulama: UygulamaKaydi = { at: now, kim: o.kim, yedek, urun: Object.keys(once).length, lKapali: kapatilanL.size, once, kapatilanL: [...kapatilanL].sort() };
    t.insert(schema.syncState)
      .values({ key: IKIZ_DURUM, value: { plan: null, uygulama, geri: kayit.geri }, updatedAt: now })
      .onConflictDoUpdate({ target: schema.syncState.key, set: { value: { plan: null, uygulama, geri: kayit.geri }, updatedAt: now } })
      .run();
    const lYeni = p.degisiklikler.filter((d) => d.lKapat).length;
    const mesaj = `Uygulandı: ${gosterilen} siteli ürün görünür, ${gizlenen} ürün gizlendi${lYeni ? `, ${lYeni} üründe Büyük boy bu şubede kapalı` : ''}${p.plan.sayilar.fiyatFarki ? `; ${p.plan.sayilar.fiyatFarki} ürün fiyat farkı yüzünden bekliyor` : ''}. Önce yedek alındı${yedek ? ` (${yedek})` : ''}; geri almak için “Geri al”`;
    fx.audit(t, { action: 'menu.ikiz', entity: 'products', entityId: 'menu-ikiz', message: `Yerel ikizler: ${mesaj} (${o.kim})`, data: { islem: 'uygula', iz: p.plan.iz, degisiklikler: p.degisiklikler, yedek } });
    return { mesaj, uygulama };
  });
  fx.emit({ topic: 'menu', kind: 'menu.synced' });
  fx.flush();
  const { once: _o, kapatilanL: _k, ...ozet } = sonuc.uygulama;
  return { mesaj: sonuc.mesaj, uygulama: ozet };
}

/**
 * Geri alma: bütün uygulamaların önceki hâli tek işlemde (gizlilik ve Büyük boy fiyatı); Büyük boyu kapatılan ürünler
 * listeden çıkar (sonraki eşitleme L'yi yeniden yazar). Gün açıkken de (acil dönüş); önce adlı yedek
 */
export async function ikizGeriAl(o: Secenek): Promise<{ mesaj: string }> {
  const kayit = oku();
  if (!kayit.uygulama) throw new HttpError(409, 'Geri alınacak bir uygulama yok', 'nothing');
  const yedek = await yedekAl(o, 'ikiz-geri-oncesi');
  const now = o.now ?? Date.now();
  const fx = new Effects();
  const mesaj = tx((t) => {
    const u = oku().uygulama;
    if (!u) throw new HttpError(409, 'Geri alınacak bir uygulama yok', 'nothing');
    const P = schema.products;
    let n = 0;
    for (const [id, eski] of Object.entries(u.once)) {
      const r = t.select({ id: P.id }).from(P).where(eq(P.id, id)).get();
      if (!r) continue;
      // Büyük boyu açılan üründe sitenin son özeti silinir: sonraki önizleme sahte "diğer" değişikliği göstermesin
      t.update(P).set({ hidden: eski.hidden, priceL: eski.priceL, ...(u.kapatilanL.includes(id) ? { extHash: null } : {}), updatedAt: now }).where(eq(P.id, id)).run();
      n++;
    }
    const kapali = boyKapali(t);
    for (const id of u.kapatilanL) kapali.delete(id);
    t.insert(schema.syncState)
      .values({ key: BOY_KAPALI, value: [...kapali].sort(), updatedAt: now })
      .onConflictDoUpdate({ target: schema.syncState.key, set: { value: [...kapali].sort(), updatedAt: now } })
      .run();
    const geri = { at: now, kim: o.kim, yedek };
    t.insert(schema.syncState)
      .values({ key: IKIZ_DURUM, value: { plan: null, uygulama: null, geri }, updatedAt: now })
      .onConflictDoUpdate({ target: schema.syncState.key, set: { value: { plan: null, uygulama: null, geri }, updatedAt: now } })
      .run();
    const m = `Geri alındı: ${n} ürün önceki hâline döndü${u.kapatilanL.length ? `, ${u.kapatilanL.length} üründe Büyük boy yeniden açık` : ''}. Önce yedek alındı${yedek ? ` (${yedek})` : ''}`;
    fx.audit(t, { action: 'menu.ikiz', entity: 'products', entityId: 'menu-ikiz', message: `Yerel ikizler: ${m} (${o.kim})`, data: { islem: 'geri', urun: n, yedek } });
    return m;
  });
  fx.emit({ topic: 'menu', kind: 'menu.synced' });
  fx.flush();
  return { mesaj };
}

/**
 * Uzaktan özeti (`KontrolDurumu.ikiz`): ikizi olmayan, hiç kuru çalıştırılmamış ve uygulanmamış şubede yok (Uzaktan
 * kartı göstermez). `aday` canlı: uygulanacak ya da fiyat farkı yüzünden bekleyen ikiz satırları
 */
export function ikizUzaktanOzeti(now = Date.now(), enCokBayt = IKIZ_OZET_EN_COK_BAYT): IkizOzeti | undefined {
  const k = oku();
  const { plan } = ikizPlaniniCikar(now);
  const aday = plan.satirlar.filter((s) => (s.tur === 'kesin' || s.tur === 'elle') && (s.durum === 'uygulanir' || s.durum === 'fiyat-farki')).length;
  if (!aday && !k.plan && !k.uygulama && !k.geri) return undefined;
  const u = k.uygulama;
  // Bulutun özet sınırı aşılmasın: liste sonundan kısalır (sayılar ve parmak izi aynı kalır)
  return ikizOzetiniSigdir(
    {
      aday,
      plan: k.plan,
      uygulama: u ? { at: u.at, kim: u.kim, yedek: u.yedek, urun: u.urun, lKapali: u.lKapali } : null,
      geri: k.geri ? { at: k.geri.at, kim: k.geri.kim } : null,
    },
    enCokBayt,
  );
}
