/**
 * "Yerel ikizi gizle, siteli ikizi göster" (MARINA-İKİZ, shared/menu-ikiz.ts): ModPOS döneminden kasada açılmış yerel
 * ürünün yerine aynı adlı siteli/panelli kopyası satılsın. Üç adım, kasada ve AsilPOS Uzaktan'dan (`menu.ikiz`):
 *
 * 1. `dene` (kuru çalıştırma): hiçbir şey yazmaz; liste durum kaydına (`sync_state` › `menu.ikiz`) ve Uzaktan özetine.
 * 2. `uygula`: yalnız gün kapalıyken, kendiliğinden uygulama onayı beklemiyorken, kuru çalıştırmanın listesi
 *    değişmemişken ve adlı yedekten sonra, tek işlemde; yalnız notsuz kesin satırlar (`elleSecimi`), Uzaktan'dan
 *    gelende yalnız onay penceresinde görülenler (`secilen`).
 *    Yerel kopya gizlenir, siteli kopya görünür; yerelde Büyük boy yoksa siteli kopyanın Büyük boyu bu şubede kapalı
 *    kalır (`boyKapali`: site ve panel eşitlemesi bu ürünlere L yazmaz). Fiyatı farklı ikiz uygulanmaz.
 * 3. `geri`: adlı yedekten sonra, tek işlemde bütün uygulamaların önceki hâli (gizlilik, Büyük boy) geri yazılır.
 *
 * Satırlar, adisyonlar, satış geçmişi ve Z değişmez; ürün silinmez. docs/03-ENTEGRASYON.md §4h
 */
import { asc, eq, inArray } from 'drizzle-orm';
import {
  disaridaDokumu,
  elleSecimi,
  IKIZ_ONAY_BEKLIYOR,
  IKIZ_OZET_EN_COK_BAYT,
  type IkizDegisikligi,
  type IkizGrubu,
  type IkizOtoDurumu,
  type IkizOtoOnayi,
  type IkizOtoSonucu,
  type IkizOzeti,
  ikizOzetiniSigdir,
  ikizPlani,
  type IkizPlani,
  type IkizSecenekGrubu,
  type IkizUrunu,
  type IkizUygulamasi,
  OTO_HARIC,
  OTO_ONAY_OMRU_MS,
  OTO_SATIR_EN_COK,
  otoSecimi,
} from '@shared/menu-ikiz';
import { etkinVergiKoduAlani } from '@shared/vergi';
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
  const secenekler = new Map<string, string[]>();
  for (const g of t.select({ productId: schema.productOptionGroups.productId, groupId: schema.productOptionGroups.groupId }).from(schema.productOptionGroups).all()) {
    secenekler.set(g.productId, [...(secenekler.get(g.productId) ?? []), g.groupId]);
  }
  // Grupların içeriği (İKİZ-SEÇENEK): etkin gruplar ve etkin seçenekler, kimliksiz; iki kopya içerikle karşılaştırılır
  const ogeler = new Map<string, IkizSecenekGrubu['ogeler']>();
  // Satıştaki sırayla (services/menu.ts loadSaleProduct): iki varsayılan varsa satışın yazdığı ilk olan sayılır
  for (const i of t.select().from(schema.optionItems).where(eq(schema.optionItems.active, true)).orderBy(asc(schema.optionItems.sort)).all()) {
    const l = ogeler.get(i.groupId) ?? [];
    l.push({ ad: i.name, fiyat: i.price, varsayilan: i.isDefault, enCok: i.maxQty, tukendi: i.soldOut });
    ogeler.set(i.groupId, l);
  }
  const grupIcerigi = new Map<string, IkizSecenekGrubu>(
    t
      .select()
      .from(schema.optionGroups)
      .where(eq(schema.optionGroups.active, true))
      .all()
      .map((g) => [g.id, { ad: g.name, tur: g.kind, zorunlu: g.required, enCok: g.maxSelect, ogeler: ogeler.get(g.id) ?? [] }]),
  );
  return t
    .select({
      id: P.id,
      portionsLeft: P.portionsLeft,
      name: P.name,
      extSource: P.extSource,
      extRemovedAt: P.extRemovedAt,
      hidden: P.hidden,
      price: P.price,
      priceL: P.priceL,
      kdvRate: P.kdvRate,
      taxCode: P.taxCode,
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
        // Vergi kodu (KP-6b): yalnız vergi kodlu şubede, kodsuz ürünün kodu orandan; Türkiye'de alan yok (plan aynı)
        ...etkinVergiKoduAlani(p.kdvRate, p.taxCode),
        satista: p.active,
        istasyon: istasyon ? (istasyonlar.get(istasyon) ?? null) : null,
        kategori: k?.name ?? null,
        happyHour: hh
          .filter((h) => (h.productIds ?? []).includes(p.id) || (h.categoryIds ?? []).includes(p.categoryId))
          .map((h) => h.id)
          .sort()
          .join(','),
        platform: platformda.has(p.id),
        porsiyon: p.portionsLeft != null,
        secenekler: (secenekler.get(p.id) ?? []).sort().join(','),
        secenekIcerik: (secenekler.get(p.id) ?? []).map((id) => grupIcerigi.get(id)).filter((g): g is IkizSecenekGrubu => !!g),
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
  /**
   * Elle uygulamada (0.33.1, yalnız ekleme): isteyenin onay penceresinde gördüğü notsuz kesin satırların yerel ürün
   * kimlikleri. Verildiyse yalnız bunların o an hâlâ notsuz kesin olanları yazılır; listede olmayan satıra dokunulmaz.
   * Yoksa (eski bulut, kasa ekranı) o anki notsuz kesin satırların hepsi
   */
  secilen?: readonly string[];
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
 * Elle uygulamanın yazacağı gruplar: yalnız notsuz kesin satırlar (`elleSecimi`). `secilen` verildiyse (Uzaktan) yalnız
 * onların o an hâlâ notsuz kesin olanları; `gorulen` isteyenin gördüğü liste (son kuru çalıştırmanın satırları).
 * `atlanan`: seçilip o an notsuz kesin olmadığı için yazılmayan satırlar; `artikUygun`: görülen listede notlu olup artık
 * notsuz kesin olan, seçilmediği için yazılmayan satırlar (ayrı sayılır: kullanıcı onları seçmedi); `secilmeyen`: görülen
 * listede de notsuz kesin olup komutta olmayan (Uzaktan'ın arayüzü hepsini gönderir); `disarida`: komutta olmayan ve notsuz
 * kesin olmayan satırlar, nedene göre dökümüyle
 */
function elleGruplari(gruplar: readonly IkizGrubu[], secilen?: readonly string[], gorulen: IkizPlani['satirlar'] = []) {
  const secim = elleSecimi(gruplar.map((g) => g.satir));
  const canli = new Set(secim.secilen);
  const notsuz = gruplar.filter((g) => canli.has(g.satir));
  if (!secilen) return { gruplar: notsuz, atlanan: 0, artikUygun: 0, secilmeyen: 0, disarida: secim.disarida.length, dokum: disaridaDokumu(secim.disarida) };
  const istenen = new Set(secilen);
  const canliId = new Set(notsuz.map((g) => g.satir.yerelId));
  const onceNotsuz = new Set(elleSecimi(gorulen).secilen.map((s) => s.yerelId));
  const komutDisi = notsuz.filter((g) => !istenen.has(g.satir.yerelId));
  const disarida = secim.disarida.filter((d) => !istenen.has(d.satir.yerelId));
  return {
    gruplar: notsuz.filter((g) => istenen.has(g.satir.yerelId)),
    atlanan: [...istenen].filter((id) => !canliId.has(id)).length,
    artikUygun: komutDisi.filter((g) => !onceNotsuz.has(g.satir.yerelId)).length,
    secilmeyen: komutDisi.filter((g) => onceNotsuz.has(g.satir.yerelId)).length,
    disarida: disarida.length,
    dokum: disaridaDokumu(disarida),
  };
}

/** Görülen listede notlu olup artık uygun olan, seçilmediği için yazılmayan satırlar */
const artikUygunMetni = (n: number) => `${n} satır artık uygulanabilir ama seçili değildi, dokunulmadı`;

/**
 * Elle uygulamanın sonuç iletisi. Uzaktan'da 300 karaktere kısaltılır (`SONUC_MESAJ_EN_COK`): önemli kısım başta (yazılan
 * ve seçilip atlanan satır, geri alma), ayrıntı sonda (seçilmeyip artık uygun olan satır da orada, ayrı cümleyle)
 */
export function elleUygulamaMesaji(o: {
  satir: number;
  atlanan: number;
  artikUygun: number;
  secilmeyen: number;
  gosterilen: number;
  gizlenen: number;
  lYeni: number;
  disarida: number;
  dokum: string;
  fiyatFarki: number;
  yedek: string | null;
}): string {
  return [
    `Uygulandı: ${o.satir} satır${o.atlanan ? `; ${o.atlanan} seçili satır o an değiştiği için atlandı` : ''}. Geri almak için “Geri al”`,
    `. ${o.gosterilen} siteli ürün görünür, ${o.gizlenen} ürün gizlendi${o.lYeni ? `, ${o.lYeni} üründe Büyük boy bu şubede kapalı` : ''}`,
    o.secilmeyen ? `; ${o.secilmeyen} satır seçilmediği için dokunulmadı` : '',
    o.artikUygun ? `; ${artikUygunMetni(o.artikUygun)} (listeye yeniden bakın)` : '',
    o.disarida ? `; ${o.disarida} satır dışarıda kaldı (${o.dokum})` : '',
    o.fiyatFarki ? `; ${o.fiyatFarki} ürün fiyat farkı yüzünden bekliyor` : '',
    `. Önce yedek alındı${o.yedek ? ` (${o.yedek})` : ''}`,
  ].join('');
}

const onayBekliyor = () => new HttpError(409, `${IKIZ_ONAY_BEKLIYOR}; hiçbir şey değişmedi`, 'oto_bekliyor');

/**
 * Elle uygulama: gün kapalı, kendiliğinden uygulama onayı beklemiyor (onay varken reddedilir, onay silinmez), kuru
 * çalıştırma var ve listesi değişmemiş, yedek alındı. Yalnız notsuz kesin satırlar yazılır (`elleSecimi`; dikkat notlu,
 * elle eşlenen, kaldırma ve temizlik dışarıda kalır); `secilen` verildiyse (Uzaktan, 0.33.1) yalnız onların o an hâlâ
 * notsuz kesin olanları; seçilip arada durumu değişen satır atlanır ve sonuçta sayılır (arada uygun hâle gelen seçilmemiş
 * satır yazılmaz, ayrı söylenir). Önceki uygulama varsa üstüne biner (önceki hâl ilk değerleriyle saklanır; geri alma
 * hepsini döndürür)
 */
export async function ikizUygula(o: Secenek): Promise<{ mesaj: string; uygulama: IkizUygulamasi }> {
  if (getOpenDay(db)) throw new HttpError(409, 'Kasada gün açık: ikizler yalnız gün kapalıyken değiştirilir; hiçbir şey değişmedi', 'day_open');
  if (otoOku().onay) throw onayBekliyor();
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
  const ilk = elleGruplari(simdi.gruplar, o.secilen, kayit.plan.satirlar);
  if (!ilk.gruplar.length) {
    if (o.secilen) {
      const artik = ilk.artikUygun ? `; ${artikUygunMetni(ilk.artikUygun)}` : '';
      throw new HttpError(409, `Elle uygulanacak seçili satır yok: ${ilk.atlanan} seçili satır o an değiştiği için atlandı${artik}. Yeniden kuru çalıştırıp listeye bakın; hiçbir şey değişmedi`, 'nothing');
    }
    const neden = ilk.disarida ? `: ${ilk.disarida} satır dışarıda (${ilk.dokum}; nedeni listede)` : ` (${ozetMetni(simdi.plan)})`;
    throw new HttpError(409, `Elle uygulanacak notsuz satır yok${neden}; hiçbir şey değişmedi`, 'nothing');
  }
  const yedek = await yedekAl(o, 'ikiz-oncesi');
  // Yedek sürerken gün açıldıysa uygulanmaz
  if (getOpenDay(db)) throw new HttpError(409, 'Yedek alınırken kasada gün açıldı; hiçbir şey değişmedi', 'day_open');
  const now = o.now ?? Date.now();
  const fx = new Effects();
  const sonuc = tx((t) => {
    // Yedek sürerken verilen onay da korunur: onay varken elle uygulanmaz
    if (otoOku(t).onay) throw onayBekliyor();
    // İşlemin içinde yeniden: yedek sürerken değişen ürün yazılmasın
    const p = ikizPlani(urunler(t), now, boyKapali(t));
    if (p.plan.iz !== kayit.plan!.iz) throw new HttpError(409, 'Yedek alınırken ürünler değişti; hiçbir şey değişmedi. Yeniden kuru çalıştırın', 'plan_changed');
    const { gruplar, atlanan, artikUygun, secilmeyen, disarida, dokum } = elleGruplari(p.gruplar, o.secilen, kayit.plan!.satirlar);
    // Yedek sürerken seçilenlerin hepsi değiştiyse boş uygulama yazılmaz
    if (!gruplar.length) throw new HttpError(409, `Yedek alınırken seçilen satırlar değişti (${atlanan} seçili satır atlandı); hiçbir şey değişmedi. Yeniden kuru çalıştırıp listeye bakın`, 'nothing');
    const degisiklikler = gruplar.flatMap((g) => g.degisiklikler);
    const y = yaz(t, degisiklikler, kayit, o.kim, yedek, now);
    const mesaj = elleUygulamaMesaji({ satir: gruplar.length, atlanan, artikUygun, secilmeyen, gosterilen: y.gosterilen, gizlenen: y.gizlenen, lYeni: y.lYeni, disarida, dokum, fiyatFarki: p.plan.sayilar.fiyatFarki, yedek });
    fx.audit(t, { action: 'menu.ikiz', entity: 'products', entityId: 'menu-ikiz', message: `Yerel ikizler: ${mesaj} (${o.kim})`, data: { islem: 'uygula', iz: p.plan.iz, degisiklikler, disarida, atlanan, artikUygun, ...(o.secilen ? { secilen: [...o.secilen] } : {}), yedek } });
    return { mesaj, uygulama: y.uygulama };
  });
  fx.emit({ topic: 'menu', kind: 'menu.synced' });
  fx.flush();
  const { once: _o, kapatilanL: _k, ...ozet } = sonuc.uygulama;
  return { mesaj: sonuc.mesaj, uygulama: ozet };
}

/**
 * Değişikliklerin yazımı (elle ve kendiliğinden uygulama aynı yoldan): ürünlerin gizliliği ve Büyük boyu, Büyük boyu
 * kapalı ürünler ve durum kaydı. Önceki uygulama varsa üstüne biner: değişen ürünün ilk hâli saklanır, geri alma hepsini
 * döndürür. İşlemin içinde çağrılır
 */
function yaz(t: Tx, degisiklikler: readonly IkizDegisikligi[], kayit: IkizKaydi, kim: string, yedek: string | null, now: number) {
  const once = { ...(kayit.uygulama?.once ?? {}) };
  const kapatilanL = new Set(kayit.uygulama?.kapatilanL ?? []);
  const kapali = boyKapali(t);
  const P = schema.products;
  const satirlar = degisiklikler.length ? t.select().from(P).where(inArray(P.id, degisiklikler.map((d) => d.urunId))).all() : [];
  const byId = new Map(satirlar.map((r) => [r.id, r]));
  let gosterilen = 0;
  let gizlenen = 0;
  let lYeni = 0;
  for (const d of degisiklikler) {
    const r = byId.get(d.urunId);
    if (!r) continue;
    once[r.id] ??= { hidden: r.hidden, priceL: r.priceL ?? null };
    // Büyük boyu kapanan üründe sitenin son özeti (L'li) silinir: sonraki önizleme sahte "diğer" değişikliği göstermesin
    if (d.lKapat) {
      kapali.add(r.id);
      kapatilanL.add(r.id);
      lYeni++;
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
  const uygulama: UygulamaKaydi = { at: now, kim, yedek, urun: Object.keys(once).length, lKapali: kapatilanL.size, once, kapatilanL: [...kapatilanL].sort() };
  t.insert(schema.syncState)
    .values({ key: IKIZ_DURUM, value: { plan: null, uygulama, geri: kayit.geri }, updatedAt: now })
    .onConflictDoUpdate({ target: schema.syncState.key, set: { value: { plan: null, uygulama, geri: kayit.geri }, updatedAt: now } })
    .run();
  return { gosterilen, gizlenen, lYeni, uygulama };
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
  const oto = otoOku();
  if (!aday && !k.plan && !k.uygulama && !k.geri && !oto.onay && !oto.sonuc) return undefined;
  const u = k.uygulama;
  // Bulutun özet sınırı aşılmasın: liste sonundan kısalır (sayılar ve parmak izi aynı kalır)
  return ikizOzetiniSigdir(
    {
      aday,
      plan: k.plan,
      uygulama: u ? { at: u.at, kim: u.kim, yedek: u.yedek, urun: u.urun, lKapali: u.lKapali } : null,
      geri: k.geri ? { at: k.geri.at, kim: k.geri.kim } : null,
      // İKİZ-OTO (yalnız ekleme): alan her zaman gider; Uzaktan onay düğmesini yalnız onu gönderen kasada gösterir
      oto: otoOzeti(oto),
      // 0.33.1 (yalnız ekleme): elle "Uygula" yalnız notsuz kesin satırları yazar; bulut elle uygulamayı yalnız bunu
      // bildiren kasaya gönderir, Uzaktan "Uygula"yı yalnız onda açar
      elleNotsuz: true,
    },
    enCokBayt,
  );
}

// ─── Gün kapalıyken kendiliğinden uygulama (İKİZ-OTO) ────────────────────────
//
// Marina kasası gün sonundan birkaç dakika sonra kapatılıyor: elle "Uygula" için gün kapalı ve kasa açık bir an hiç
// yakalanmıyordu. Sahip AsilPOS Uzaktan'dan bir kez onay verir (`menu.ikiz` › `oto`, yalnız sahip); kasa onu saklar ve
// gün kapalı olduğu ilk anda (açılışta gün açılmadan önce ya da gün sonundan hemen sonra) kuru çalıştırmayı yeniden
// yapar: liste onaydakiyle aynıysa yalnız onaydaki kesin satırları adlı yedekten sonra tek işlemde uygular. Onay tek
// seferliktir: uygulanınca, liste değiştiği için uygulanmayınca ya da süresi dolunca düşer; sonuç Uzaktan özetinde.
// "Geri al" aynı kayıtla çalışır. docs/03-ENTEGRASYON.md §4h

/** Kendiliğinden uygulamanın durum kaydı */
export const IKIZ_OTO = 'menu.ikiz.oto';

interface OtoKaydi {
  onay: (IkizOtoOnayi & { secilen: string[] }) | null;
  sonuc: IkizOtoSonucu | null;
}

function otoOku(t: Tx | DB = db): OtoKaydi {
  const row = t.select().from(schema.syncState).where(eq(schema.syncState.key, IKIZ_OTO)).get();
  const v = (row?.value ?? {}) as Partial<OtoKaydi>;
  return { onay: v.onay ?? null, sonuc: v.sonuc ?? null };
}

function otoYaz(t: Tx | DB, value: OtoKaydi, now: number) {
  t.insert(schema.syncState)
    .values({ key: IKIZ_OTO, value, updatedAt: now })
    .onConflictDoUpdate({ target: schema.syncState.key, set: { value, updatedAt: now } })
    .run();
}

function otoOzeti(o: OtoKaydi): IkizOtoDurumu {
  const a = o.onay;
  return { onay: a ? { at: a.at, kim: a.kim, iz: a.iz, satir: a.satir, haric: a.haric } : null, sonuc: o.sonuc };
}

/** "AMERICANO → Americano" (adı aynıysa tek ad) */
const satirAdi = (s: { yerel: string; ikiz: string | null }) => (s.ikiz && s.ikiz !== s.yerel ? `${s.yerel} → ${s.ikiz}` : s.yerel);

/**
 * Sahibin onayı (`menu.ikiz` › `oto`): kuru çalıştırma yeniden yapılır (liste Uzaktan'a gider); görülen liste ve seçilen
 * satırlar şimdiki listeyle tutmazsa kaydedilmez. Gün açıkken de verilir (amaç bu); önceki onayın yerine geçer
 */
export function ikizOtoOnayla(o: { kim: string; iz: string; secilen: readonly string[]; haric?: readonly string[]; now?: number }): { mesaj: string; onay: IkizOtoOnayi } {
  const now = o.now ?? Date.now();
  const { plan, gruplar } = ikizPlaniniCikar(now);
  setSyncState(IKIZ_DURUM, { ...oku(), plan });
  if (plan.iz !== o.iz) throw new HttpError(409, 'Kasadaki ikiz listesi değişti; yeni liste çıkarıldı, ona bakıp yeniden onay verin. Onay kaydedilmedi', 'plan_changed');
  const haric = [...new Set([...OTO_HARIC, ...(o.haric ?? [])])];
  const uygun = new Map(otoSecimi(gruplar.map((g) => g.satir), haric).secilen.map((s) => [s.yerelId, s]));
  const secilen = [...new Set(o.secilen)].sort();
  if (!secilen.length || secilen.length > OTO_SATIR_EN_COK) throw new HttpError(400, 'Kendiliğinden uygulanacak satır seçilmedi', 'nothing');
  const yok = secilen.filter((id) => !uygun.has(id));
  if (yok.length) throw new HttpError(409, `Onaydaki ${yok.length} satır kendiliğinden uygulanamaz (liste değişti ya da satır dikkat istiyor); yeni listeye bakıp yeniden onay verin. Onay kaydedilmedi`, 'plan_changed');
  const onay = { at: now, kim: o.kim, iz: plan.iz, satir: secilen.length, haric, secilen };
  const fx = new Effects();
  tx((t) => {
    otoYaz(t, { onay, sonuc: null }, now);
    fx.audit(t, { action: 'menu.ikiz', entity: 'products', entityId: 'menu-ikiz', message: `Yerel ikizler: gün kapalıyken kendiliğinden uygulama onaylandı, ${secilen.length} satır (${o.kim})`, data: { islem: 'oto', iz: plan.iz, secilen, haric } });
  });
  fx.flush();
  const gun = getOpenDay(db) ? 'Kasada gün kapandıktan hemen sonra (ya da kasa açılınca gün açılmadan önce)' : 'Kasada gün şu an kapalı: bir dakika içinde';
  return {
    mesaj: `Onay kasaya kaydedildi. ${gun} ${secilen.length} satır kendiliğinden uygulanır (önce yedek alınır); liste o ana dek değişirse uygulanmaz, sonucu burada görünür`,
    onay: otoOzeti({ onay, sonuc: null }).onay!,
  };
}

/** Bekleyen onayı geri çeker (`menu.ikiz` › `oto-iptal`) */
export function ikizOtoIptal(o: { kim: string; now?: number }): { mesaj: string } {
  const now = o.now ?? Date.now();
  const fx = new Effects();
  tx((t) => {
    const k = otoOku(t);
    if (!k.onay) throw new HttpError(409, 'Bekleyen bir kendiliğinden uygulama onayı yok', 'nothing');
    otoYaz(t, { onay: null, sonuc: { at: now, durum: 'uygulanmadi', mesaj: `Onay geri çekildi (${o.kim}); hiçbir şey değişmedi`, adlar: [], kim: k.onay.kim } }, now);
    fx.audit(t, { action: 'menu.ikiz', entity: 'products', entityId: 'menu-ikiz', message: `Yerel ikizler: kendiliğinden uygulama onayı geri çekildi (${o.kim})`, data: { islem: 'oto-iptal' } });
  });
  fx.flush();
  return { mesaj: 'Kendiliğinden uygulama onayı geri çekildi; hiçbir şey değişmedi' };
}

let otoSuruyor = false;
/** Gün sonundaki panel menü işi (server/jobs.ts): kendiliğinden uygulama onu bekler, ikisi aynı anda ürün yazmasın */
let onceBitsin: Promise<unknown> = Promise.resolve();
export function ikizOtoOncesi(is: Promise<unknown>) {
  onceBitsin = is.catch(() => undefined);
}

/**
 * Gün kapalıyken kendiliğinden uygulama: onay yoksa ya da gün açıksa hiçbir şey yapmaz (onay bekler). Gün sonundan hemen
 * sonra, kasa açılınca ve dakikada bir çağrılır (server/jobs.ts); yalnız yerel veritabanı, ağ isteği yok. Dönen değer
 * yazılan sonuç (yoksa null)
 */
export async function ikizOtoTiki(o: { now?: number; backup?: () => Promise<string> } = {}): Promise<IkizOtoSonucu | null> {
  if (otoSuruyor) return null;
  otoSuruyor = true;
  try {
    await onceBitsin;
    return await otoCalistir(o);
  } finally {
    otoSuruyor = false;
  }
}

async function otoCalistir(o: { now?: number; backup?: () => Promise<string> }): Promise<IkizOtoSonucu | null> {
  const onay = otoOku().onay;
  if (!onay || getOpenDay(db)) return null;
  const now = o.now ?? Date.now();
  const bitir = (mesaj: string): IkizOtoSonucu => {
    const sonuc: IkizOtoSonucu = { at: now, durum: 'uygulanmadi', mesaj, adlar: [], kim: onay.kim };
    const fx = new Effects();
    tx((t) => {
      // Bu arada geri çekilen ya da yenilenen onayın sonucu ezilmesin
      if (otoOku(t).onay?.at !== onay.at) return;
      otoYaz(t, { onay: null, sonuc }, now);
      fx.audit(t, { action: 'menu.ikiz', entity: 'products', entityId: 'menu-ikiz', message: `Yerel ikizler kendiliğinden uygulanmadı: ${mesaj}`, data: { islem: 'oto-sonuc', iz: onay.iz } });
    });
    fx.flush();
    return sonuc;
  };
  if (now - onay.at > OTO_ONAY_OMRU_MS) return bitir(`Onayın süresi doldu: ${OTO_ONAY_OMRU_MS / 86_400_000} gün içinde kasada gün kapalı bir an olmadı; hiçbir şey değişmedi. Yeniden onay verin`);
  // Kuru çalıştırma yeniden: liste Uzaktan'a da gider
  const { plan, gruplar } = ikizPlaniniCikar(now);
  setSyncState(IKIZ_DURUM, { ...oku(), plan });
  if (plan.iz !== onay.iz) return bitir('Liste onaydan sonra değişti; hiçbir şey değişmedi. Yeni listeye bakıp yeniden onay verin');
  const secim = (g: typeof gruplar) => {
    const uygun = new Set(otoSecimi(g.map((x) => x.satir), onay.haric).secilen.map((s) => s.yerelId));
    const secilen = g.filter((x) => uygun.has(x.satir.yerelId) && onay.secilen.includes(x.satir.yerelId));
    return { secilen, atlanan: onay.secilen.filter((id) => !uygun.has(id)).length };
  };
  if (!secim(gruplar).secilen.length) return bitir('Onaydaki satırların hiçbiri artık kendiliğinden uygulanamıyor; hiçbir şey değişmedi');
  let yedek: string | null;
  try {
    yedek = await yedekAl({ kim: onay.kim, ...(o.backup ? { backup: o.backup } : {}) }, 'ikiz-oto-oncesi');
  } catch {
    return bitir('Önce alınması gereken yedek yazılamadı (disk dolu olabilir); hiçbir şey değişmedi. Yer açılınca yeniden onay verin');
  }
  // Yedek sürerken gün açıldıysa onay bir sonraki gün kapalı ana kalır
  if (getOpenDay(db)) return null;
  const fx = new Effects();
  let sonuc: IkizOtoSonucu | null = null;
  try {
    sonuc = tx((t) => {
      const k = otoOku(t);
      if (k.onay?.at !== onay.at) return null;
      // İşlemin içinde yeniden: yedek sürerken değişen ürün yazılmasın
      const p = ikizPlani(urunler(t), now, boyKapali(t));
      if (p.plan.iz !== onay.iz) throw new HttpError(409, 'Yedek alınırken ürünler değişti', 'plan_changed');
      const { secilen, atlanan } = secim(p.gruplar);
      const y = yaz(t, secilen.flatMap((g) => g.degisiklikler), oku(), `${onay.kim}, gün kapalıyken kendiliğinden`, yedek, now);
      const adlar = secilen.map((g) => satirAdi(g.satir).slice(0, 170));
      const mesaj = `Kendiliğinden uygulandı (gün kapalıyken): ${secilen.length} satır; ${y.gosterilen} siteli ürün görünür, ${y.gizlenen} ürün gizlendi${y.lYeni ? `, ${y.lYeni} üründe Büyük boy bu şubede kapalı` : ''}${atlanan ? `. Onaydaki ${atlanan} satır artık dikkat istediği için atlandı` : ''}. Önce yedek alındı${yedek ? ` (${yedek})` : ''}; geri almak için “Geri al”`;
      const s: IkizOtoSonucu = { at: now, durum: 'uygulandi', mesaj, adlar, kim: onay.kim };
      otoYaz(t, { onay: null, sonuc: s }, now);
      fx.audit(t, { action: 'menu.ikiz', entity: 'products', entityId: 'menu-ikiz', message: `Yerel ikizler: ${mesaj} (${onay.kim} onayıyla)`, data: { islem: 'oto-uygula', iz: onay.iz, degisiklikler: secilen.flatMap((g) => g.degisiklikler), yedek } });
      return s;
    });
  } catch (e) {
    if (e instanceof HttpError && e.code === 'plan_changed') return bitir('Yedek alınırken ürünler değişti; hiçbir şey değişmedi. Yeni listeye bakıp yeniden onay verin');
    // Yedekten sonraki beklenmeyen hata: onay düşer (yoksa her dakika yeni bir yedek alınırdı), işlem geri alındı
    console.error('[ikiz] kendiliğinden uygulama yazılamadı', e instanceof Error ? e.message : e);
    try {
      return bitir('Uygulama sırasında beklenmeyen bir hata oldu; hiçbir şey değişmedi. Yeniden onay verin');
    } catch {
      return null;
    }
  }
  if (!sonuc) return null;
  fx.emit({ topic: 'menu', kind: 'menu.synced' });
  fx.flush();
  return sonuc;
}
