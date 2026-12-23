import { and, eq, inArray, isNotNull, notInArray, or, sql } from 'drizzle-orm';
import { menuKipiOku, type MenuKipi } from '@shared/panel-menu';
import { ilkKarsilama, MAGAZA_TESEKKURU } from '@shared/musteri-ekrani';
import { type SubeProfili, VARSAYILAN_PROFIL } from '@shared/profil';
import { kapiAcik, PROFIL_ROLLERI, profilKafedenFarkli } from '@shared/profil-ekranlari';
import type { PublicSettings } from '@shared/types';
import { vergiOranlari } from '@shared/vergi';
import { type DB, db, schema, tx, type Tx } from '../db/client';
import { DEMO_USERS, ORNEK_HESAP_EN, salonMasalari, TOHUM_KEY, TOHUM_ODEME_TURLERI, type TohumKaydi } from '../db/seed';
import { Effects } from '../lib/effects';
import { ulid } from '../lib/ids';
import { kasaProfili } from '../lib/profil';
import { getLocalSettings, getSettings, getSyncState, panelKimligi, PUBLIC_DEFAULTS, setSyncState, updateSettings } from '../lib/settings';
import { notify } from './bildirim';
import { kurulumdaPaneleAl } from './panel-menu';

/**
 * Sitesiz kurulum (DS-2, Ş-E9 kasa payı; docs/03-ENTEGRASYON.md "Şube kurulumu"). İlk açılışta tohum (server/db/seed.ts)
 * kurulum kodu panele verilmeden ÖNCE koşar ve her yeni kasaya L'Affogato'nun menüsünü, köşkün masa planını ve karaokeyi
 * yazar; şubenin siteye bağlı olup olmadığını ancak kurulum yanıtı söyler. Yanıt (kurulum kodu ya da Yönetim konsolu
 * hesabıyla bağlama) üst düzeyde `site: false` derse, kasa hiç satış yapmamışken tohumun yazdığı satırlar kaldırılır: menü
 * boş, tek "Salon" bölümü ve 8 masa, karaoke yok. Yanıtta `kip: 'panel'` varsa menünün kaynağı kurulumda Asil yönetim
 * paneli olur (kasada siteden gelen ürün kalmadığı için rapor ve yeniden etiketleme gerekmez). Fiş altındaki site adresi
 * ve köşkün adresi (varsayılandaysa) kalkar. İşletme adı ve fiş başlığı yalnız yanıt `isletme` verirse değişir: panelde
 * sitesiz şube franchise'tır, marka L'Affogato'dur (tasarım K-5, P-15); satılan işletmenin adı DS-8'in işletme profiliyle
 * gelir.
 *
 * Bilinçli karar: sitenin seçenek grupları (süt, şurup, shot; `extSource = 'laffogato'`) da tohumla kalkar. Sitesiz
 * kasada o gruplar sitenin sabit listesidir ve kasada düzenlenmez; panel kipinde siteye bağlı kalem bunları bulamazsa
 * seçeneksiz açılır, grup kasada (Seçenek ve happy hour) açılıp bağlanır (docs/KALANLAR.md DS-2).
 *
 * Değişmeyenler: `site` alanı yoksa (eski panel) ya da `true` ise (Tuzla, Marina) ve şube profili varsayılansa hiçbir şey
 * yapılmaz; tohum kaydı yoksa (bu sürümden önce kurulmuş kasa), deneme modu bitmişse ya da kasada bir adisyon, gün, oda
 * oturumu veya rezervasyon varsa temizlik yapılmaz, neden kayda yazılır (DS-3'ün yolu). Temizlik bir kez yapılır.
 *
 * **Mağaza ve yurt dışı ön ayarı (KP-12; docs/03-ENTEGRASYON.md §4i):** temizlik kurulum ve bağlama yanıtıyla uygulanan
 * şube profilini okur. Profil varsayılan değilse (mağaza ya da Türkiye dışı; laffogato sitesine bağlanamaz) yanıt `site`
 * demese de temizlik yapılır ve AYNI işlemde: mağazada (`isTuru: perakende`) masa ve bölüm yazılmaz (masasız kip), garson
 * ve bar ekranı örnek hesapları kapatılır; tohumun ödeme türleri şubenin diliyle Nakit ve Kart (en: Cash, Card), Kenya'da
 * ayrıca M-Pesa (cinsi `mobil`, Z alanı Diğer) olur; kasada kalan ürünlerden oranı profilin listesinde olmayan (Türkiye'nin
 * %10'u Kenya'da) satılmamışsa kaldırılır, satılmışsa satıştan kalkar. Tohumun kafeye özgü yerel ürünleri (karaoke saati
 * ve kişi başı, etkinlik ücreti, yenilebilir bardak) tohumla zaten kalkar. Tohumun kendisi değişmez: kafe ve Türkiye
 * kurulumu bayt bayt aynı (tests/profil-kapilari-sabit.test.ts). Dili İngilizce mağazada fişe ve müşteriye görünen hazır
 * metinler (fiş altı, nedenler, boy adları, müşteri ekranı, açık kalan örnek hesapların adı) İngilizce yazılır (KP-19;
 * `onAyarMetinleri`).
 *
 * Temizlik bir kez yapılır; sonradan gelen ya da değişen profil (bağlantı sorusu, gün kapanınca bekleyen, gerçek
 * kullanımdan önce de) masalara, ödeme türlerine, ürünlere ve hesaplara dokunmaz. Profil kasanın kurulduğu iş türünden ya da
 * ülkeden başkaysa yöneticiye uyarı düşer (`kurulumUyumu`: denetim kaydı, uyarı önemiyle, ve telefon bildirimi; aynı durum
 * için bir kez). Ekranlar profilin kapılarıyla zaten kapanır (shared/profil-ekranlari.ts); ödeme türleri Yönetim › Ödeme
 * türleri'nde elle düzenlenir.
 */

export const SITESIZ_KEY = 'kurulum.sitesiz';

/** Kurulum yanıtının DS-1 alanları (panel `kurulumKipi`; yalnız ekleme). Tanınmayan değer yok sayılır */
export interface KurulumKipi {
  /** Şube siteye bağlı mı; alan yoksa (eski panel) bilinmez */
  site?: boolean;
  /** Şubenin menü kaynağı */
  kip?: MenuKipi;
  /** İşletmenin adı (panel bugün göndermez; gelirse fiş ve giriş ekranı onu yazar) */
  isletme?: string;
}

export function kurulumKipiOku(json: unknown): KurulumKipi {
  if (!json || typeof json !== 'object') return {};
  const o = json as Record<string, unknown>;
  const kip = menuKipiOku(o.kip);
  const isletme = typeof o.isletme === 'string' ? o.isletme.replace(/\s+/g, ' ').trim().slice(0, 60) : '';
  return { ...(typeof o.site === 'boolean' ? { site: o.site } : {}), ...(kip ? { kip } : {}), ...(isletme ? { isletme } : {}) };
}

export interface SitesizDurum {
  at: number;
  /** Tohum kaldırıldı mı (bir kez) */
  temizlendi: boolean;
  /** Kaldırılmadıysa neden */
  neden: string | null;
  /** Menünün kaynağı kurulumda panel oldu mu */
  panel: boolean;
  /** Temizliğin uygulandığı profil (KP-12; yalnız varsayılan değilse): mağaza ve yurt dışı ön ayarı yapıldı */
  profil?: { isTuru: SubeProfili['isTuru']; ulke: SubeProfili['ulke'] };
}

/** Profil varsayılan dışı mı (mağaza ya da Türkiye dışı): kurulum temizliği ön ayarla yapılır (KP-12) */
export const profilOnAyariGerekir = (p: SubeProfili): boolean => profilKafedenFarkli(p);

/**
 * Mağaza ve yurt dışı kurulumunun ödeme türleri: şubenin diliyle Nakit ve Kart; Kenya'da M-Pesa (mobil para, Z'de Diğer).
 * Kenya'da M-Pesa ve Kart işlem kodu ister (KP-18, `reference: 'zorunlu'`; yönetici Yönetim › Ödeme türleri'nden gevşetir);
 * öbür ülkelerde kod sorulmaz. İngilizce mağazada veresiye türü de hazır durur ama kapalı: yönetici Ödeme türleri'nden açar,
 * alanı doğru (Diğer) gelir. Kurulmuş kasada veri göçü yok: ayar ekrandan açılır
 */
export function onAyarOdemeTurleri(p: SubeProfili): Omit<typeof schema.paymentMethods.$inferInsert, 'id'>[] {
  const en = p.dil === 'en';
  const ke = p.ulke === 'KE';
  return [
    { name: en ? 'Cash' : 'Nakit', kind: 'nakit', zField: 'cash', color: '#2f7354', sort: 0 },
    { name: en ? 'Card' : 'Kart', kind: 'kart', zField: 'card', color: '#1e4031', sort: 1, ...(ke ? { reference: 'zorunlu' as const } : {}) },
    ...(ke ? [{ name: 'M-Pesa', kind: 'mobil' as const, zField: 'other' as const, color: '#3f8f3a', sort: 2, reference: 'zorunlu' as const }] : []),
    ...(en && p.isTuru === 'perakende' ? [{ name: 'On account', kind: 'cari' as const, zField: 'other' as const, color: '#6b6257', sort: 9, active: false }] : []),
  ];
}

/** Fişe, müşteri ekranına ve nedenlere giden hazır metinlerden kurulumun dile göre yazdıkları */
type OnAyarMetinleri = Pick<PublicSettings, 'receiptFooter' | 'voidReasons' | 'discountReasons' | 'compReasons' | 'odenmezReasons' | 'zayiReasons' | 'sizeLabels' | 'customerDisplay'>;

/**
 * Dili İngilizce mağazanın hazır metinleri (KP-19), ödeme türleri gibi şube profilinin dilinden (cihazın dilinden değil).
 * Türkçe şubede ve kafede null: varsayılanlar (server/lib/settings.ts) olduğu gibi kalır. Nedenler mağazaya göre ("Geç kaldı"
 * ve "Hatalı hazırlandı" kafenindir); indirim nedenleri çevrilir, sahibin kararı (öğrenci ve çalışan, hazır yüzde) aynıdır.
 * Ödenmez listesi shared/comp.ts `odenmezSuggestion`'ın İngilizce önerilerini içerir
 */
export function onAyarMetinleri(p: SubeProfili): OnAyarMetinleri | null {
  if (p.dil !== 'en' || p.isTuru !== 'perakende') return null;
  return {
    receiptFooter: MAGAZA_TESEKKURU.en,
    voidReasons: ['Entered by mistake', 'Customer changed their mind', 'Exchange / size', 'Out of stock', 'Damaged item'],
    discountReasons: ['Student', 'Staff'],
    compReasons: ['Regular customer', 'Birthday', 'Goodwill gesture', 'Staff', 'Sample'],
    odenmezReasons: ['Staff use', "Owner's account", 'Customer complaint', 'Test sale'],
    zayiReasons: ['Broken', 'Damaged packaging', 'Faulty item', 'Returned by customer'],
    sizeLabels: { M: 'Medium', L: 'Large' },
    // Alt yazı L'Affogato'nun tescilli sloganıdır: mağazada boş (M-K3). Yönetim'deki "AsilPOS karşılamasına dön" de bunları yazar
    customerDisplay: { ...PUBLIC_DEFAULTS.customerDisplay, ...ilkKarsilama(p), qrLabel: 'Scan with your phone' },
  };
}

export const sitesizDurumu = () => getSyncState<SitesizDurum>(SITESIZ_KEY);

const say = (rows: { n: number } | undefined) => Number(rows?.n ?? 0);

/** Temizliği engelleyen durum; yoksa null */
function engel(tohum: TohumKaydi | null): string | null {
  if (!tohum) return 'kasa bu sürümden önce kurulmuş (tohum kaydı yok)';
  if (!getSettings().demoMode) return 'deneme modu bitmiş, kasa gerçek kullanımda';
  const n = (table: typeof schema.orders | typeof schema.businessDays | typeof schema.roomSessions | typeof schema.reservations) => say(db.select({ n: sql<number>`count(*)` }).from(table).get());
  if (n(schema.orders)) return 'kasada adisyon var';
  if (n(schema.businessDays)) return 'kasada açılmış gün var';
  if (n(schema.roomSessions)) return 'kasada oda oturumu var';
  if (n(schema.reservations)) return 'kasada rezervasyon var';
  return null;
}

/**
 * Varsayılanında duran fiş ve işletme alanları: fiş altındaki site adresi ve köşkün adresi kalkar; işletme adı ve fiş
 * başlığı yalnız panel işletmenin adını verdiyse (`isletme`) yazılır; yoksa kayıt değişmez: franchise kafede marka kalır,
 * mağaza adını okurken şubesinden alır (server/lib/settings.ts `adsizMagazaAyarlari`). Dili
 * İngilizce mağazada fiş altı ve öbür hazır metinler İngilizce (`onAyarMetinleri`); kasada değiştirilmiş metne dokunulmaz
 */
function adlariYaz(t: Parameters<typeof updateSettings>[1], isletme: string | undefined, profil: SubeProfili) {
  // Kayıtlı değerler (mağazada okunan ad ve fiş alanları türetilmiş olabilir), üstünde panelin kimliği
  const s = { ...getLocalSettings(), ...panelKimligi() };
  const patch: Partial<PublicSettings> = {};
  if (isletme && s.businessName === PUBLIC_DEFAULTS.businessName) patch.businessName = isletme;
  if (s.businessAddress === PUBLIC_DEFAULTS.businessAddress) patch.businessAddress = '';
  if (isletme && s.receiptHeader === PUBLIC_DEFAULTS.receiptHeader) patch.receiptHeader = isletme;
  const ingilizce = onAyarMetinleri(profil);
  if (ingilizce) {
    for (const k of Object.keys(ingilizce) as (keyof OnAyarMetinleri)[]) {
      if (JSON.stringify(s[k]) === JSON.stringify(PUBLIC_DEFAULTS[k])) Object.assign(patch, { [k]: ingilizce[k] });
    }
  } else if (s.receiptFooter === PUBLIC_DEFAULTS.receiptFooter) patch.receiptFooter = MAGAZA_TESEKKURU.tr;
  if (Object.keys(patch).length) updateSettings(patch, t);
  return Object.keys(patch);
}

/** Temizlik yapılmadı: denetime uyarı (Genel bakış'ta dikkat isteyenlerde görünür) */
function yapilmadi(fx: Effects, sube: { id: string; ad: string }, neden: string) {
  fx.audit(db, {
    action: 'kurulum.sitesiz',
    severity: 'uyari',
    entity: 'settings',
    entityId: 'kurulum',
    message: `Şube kurulumu (${sube.ad}): ilk kurulumun örnek menüsü ve masa planı kaldırılmadı: ${neden}`,
    data: { sube: sube.id, site: false, neden },
  });
  fx.flush();
}

/**
 * Kurulum yanıtı `site: false` dediğinde (kurulum-kodu.ts `apply`). Hata fırlatmaz: kurulum her durumda sürer, sonuç
 * `kurulum.sitesiz` kaydına ve denetim kaydına yazılır
 */
export function sitesizKurulum(input: { sube: { id: string; ad: string }; kip?: MenuKipi; isletme?: string }, now = Date.now()): SitesizDurum {
  const once = sitesizDurumu();
  if (once?.temizlendi) {
    const panel = input.kip === 'panel' && !once.panel ? kurulumdaPaneleAl(now) : once.panel;
    return kaydet({ ...once, panel });
  }
  const profil = kasaProfili();
  const onAyar = profilOnAyariGerekir(profil);
  const tohum = getSyncState<TohumKaydi>(TOHUM_KEY);
  const neden = engel(tohum);
  const fx = new Effects();
  if (neden || !tohum) {
    yapilmadi(fx, input.sube, neden ?? 'tohum kaydı yok');
    return kaydet({ at: now, temizlendi: false, neden, panel: false });
  }
  let sonuc: { urun: number; masa: number; adlar: string[] };
  try {
    sonuc = tx((t) => {
      const P = schema.products;
      const POG = schema.productOptionGroups;
      const urunler = tohum.urunler.length ? tohum.urunler : ['-'];
      const gruplar = tohum.gruplar.length ? tohum.gruplar : ['-'];
      t.delete(POG).where(or(inArray(POG.productId, urunler), inArray(POG.groupId, gruplar))).run();
      t.delete(schema.optionItems).where(inArray(schema.optionItems.groupId, gruplar)).run();
      t.delete(schema.optionGroups).where(inArray(schema.optionGroups.id, gruplar)).run();
      const urun = t.delete(P).where(inArray(P.id, urunler)).run().changes;
      // Kasada sonradan açılmış ürünün kategorisi kalır
      const dolu = t.select({ id: P.categoryId }).from(P).all().map((r) => r.id);
      const kategoriler = tohum.kategoriler.filter((id) => !dolu.includes(id));
      if (kategoriler.length) t.delete(schema.categories).where(inArray(schema.categories.id, kategoriler)).run();
      const masalar = tohum.masalar.length ? tohum.masalar : ['-'];
      const masa = t.delete(schema.tables).where(inArray(schema.tables.id, masalar)).run().changes;
      const dolubolum = t.select({ id: schema.tables.sectionId }).from(schema.tables).all().map((r) => r.id);
      const bolumler = tohum.bolumler.filter((id) => !dolubolum.includes(id));
      if (bolumler.length) t.delete(schema.sections).where(and(inArray(schema.sections.id, bolumler), notInArray(schema.sections.id, dolubolum.length ? dolubolum : ['-']))).run();
      // Tek bölüm: Salon ve 8 masa (kasada sonradan bölüm açılmadıysa); mağazada masa yok (KP-12)
      if (kapiAcik('masa', profil) && !t.select({ id: schema.sections.id }).from(schema.sections).get()) {
        const salon = ulid();
        t.insert(schema.sections).values({ id: salon, name: 'Salon', sort: 0 }).run();
        t.insert(schema.tables).values(salonMasalari(salon)).run();
      }
      const ayar = onAyar ? onAyarUygula(t, profil) : null;
      const adlar = adlariYaz(t, input.isletme, profil);
      // Bilgi kaydı (uyarı değil): beklenen kurulum adımı, Genel bakış'ın dikkat isteyenlerine düşmez
      const isletmeNotu = input.isletme && adlar.includes('businessName') ? `; işletme adı ${input.isletme}` : '';
      fx.audit(t, {
        action: 'kurulum.sitesiz',
        entity: 'settings',
        entityId: 'kurulum',
        message: ayar
          ? `Şube kurulumu (${input.sube.ad}, ${ayar.ad}): ilk kurulumun örnek menüsü (${urun} ürün), masa planı ve karaoke kaldırıldı; ${kapiAcik('masa', profil) ? 'tek bölüm Salon' : 'masa yok'}; ödeme türleri ${ayar.odeme.join(', ')}${ayar.urun ? `; şubenin vergi oranlarında olmayan ${ayar.urun} ürün kaldırıldı` : ''}${ayar.hesap.length ? `; örnek hesaplar kapatıldı: ${ayar.hesap.join(', ')}` : ''}${isletmeNotu}`
          : `Şube kurulumu (${input.sube.ad}): ilk kurulumun örnek menüsü (${urun} ürün), masa planı ve karaoke kaldırıldı; tek bölüm Salon${isletmeNotu}`,
        data: { sube: input.sube.id, site: false, urun, masa, adlar, ...(ayar ? { profil: { isTuru: profil.isTuru, ulke: profil.ulke }, odeme: ayar.odeme, oranDisi: ayar.urun, hesap: ayar.hesap } : {}) },
      });
      return { urun, masa, adlar };
    });
  } catch (e) {
    // Yabancı anahtar (tohum ürününe bağlanmış bir kayıt) ya da disk: hiçbir şey silinmedi, kasa tohumuyla sürer
    const neden = `kaldırılamadı (${e instanceof Error ? e.message.slice(0, 120) : String(e)})`;
    console.warn('[kurulum] sitesiz kurulum: tohum', neden);
    try {
      yapilmadi(new Effects(), input.sube, neden);
    } catch {
      // Denetim de yazılamadıysa (disk) kayıt yine denenir; kurulum sürer
    }
    return kaydet({ at: now, temizlendi: false, neden, panel: false });
  }
  fx.emit({ topic: 'menu', kind: 'menu.synced' });
  fx.emit({ topic: 'tables', kind: 'floor.updated' });
  fx.emit({ topic: 'settings', kind: 'settings.updated' });
  fx.flush();
  console.log(`[kurulum] şube siteye bağlı değil: ilk kurulumun menüsü (${sonuc.urun} ürün) ve masa planı kaldırıldı`);
  const panel = input.kip === 'panel' ? kurulumdaPaneleAl(now) : false;
  return kaydet({ at: now, temizlendi: true, neden: null, panel, ...(onAyar ? { profil: { isTuru: profil.isTuru, ulke: profil.ulke } } : {}) });
}

const ISTURU_ADI: Record<SubeProfili['isTuru'], string> = { kafe: 'kafe', perakende: 'mağaza' };
const profilAdi = (p: Pick<SubeProfili, 'isTuru' | 'ulke'>) => `${ISTURU_ADI[p.isTuru]}, ${p.ulke}`;

/**
 * Mağaza ve yurt dışı ön ayarı, temizliğin işleminde (KP-12): ödeme türleri, şubenin oranlarında olmayan ürünler, kafe
 * rollerinin örnek hesapları (kapanır), dili İngilizce mağazada kalan örnek hesapların adı. Hata fırlatırsa bütün temizlik
 * geri alınır
 */
function onAyarUygula(t: Tx, profil: SubeProfili): { ad: string; odeme: string[]; urun: number; hesap: string[] } {
  // Tohumun ödeme türleri (adı, cinsi ve kanalıyla eşleşen); kasada sonradan açılan tür kalır. Kasada hiç adisyon yok
  // (engel), ödemeye bağlı kayıt yok
  const tohum = new Set(TOHUM_ODEME_TURLERI.map((m) => `${m.name}|${m.kind}|${m.channel ?? ''}`));
  const eski = t.select().from(schema.paymentMethods).all().filter((m) => tohum.has(`${m.name}|${m.kind}|${m.channel ?? ''}`));
  if (eski.length) t.delete(schema.paymentMethods).where(inArray(schema.paymentMethods.id, eski.map((m) => m.id))).run();
  const yeni = onAyarOdemeTurleri(profil);
  t.insert(schema.paymentMethods).values(yeni.map((m) => ({ id: ulid(), ...m }))).run();
  // Oranı profilin listesinde olmayan ürün (tohumdan sonra kasada açılmış ya da panelden gelmiş): satışı yoksa kaldırılır,
  // varsa satıştan kalkar. Bağlı seçenek bağları önce
  const oranlar = vergiOranlari(profil, 'urun');
  const disi = t.select({ id: schema.products.id, kdvRate: schema.products.kdvRate }).from(schema.products).all().filter((p) => !oranlar.includes(p.kdvRate));
  let urun = 0;
  for (const p of disi) {
    const satildi = t.select({ id: schema.orderItems.id }).from(schema.orderItems).where(eq(schema.orderItems.productId, p.id)).get();
    if (satildi) {
      t.update(schema.products).set({ active: false }).where(eq(schema.products.id, p.id)).run();
    } else {
      t.delete(schema.productOptionGroups).where(eq(schema.productOptionGroups.productId, p.id)).run();
      t.delete(schema.products).where(eq(schema.products.id, p.id)).run();
    }
    urun++;
  }
  // İşi kapalı ekranda olan rollerin örnek hesapları (garson, bar ekranı): giriş ekranında görünmesin. Kayıt kalır
  const hesap: string[] = [];
  for (const u of DEMO_USERS) {
    const kapi = PROFIL_ROLLERI[u.role];
    if (!kapi || kapiAcik(kapi, profil)) continue;
    const r = t.update(schema.users).set({ active: false }).where(and(eq(schema.users.name, u.name), eq(schema.users.role, u.role), eq(schema.users.active, true))).run();
    if (r.changes) hesap.push(u.name);
  }
  // Açık kalan örnek hesapların adı fişte ("Garson Müdür") ve giriş ekranında görünür: dili İngilizce mağazada İngilizce.
  // Kasada adı değiştirilmiş hesap kalır
  if (onAyarMetinleri(profil)) {
    for (const u of DEMO_USERS) {
      const ad = ORNEK_HESAP_EN[u.role];
      if (ad) t.update(schema.users).set({ name: ad }).where(and(eq(schema.users.name, u.name), eq(schema.users.role, u.role), eq(schema.users.active, true))).run();
    }
  }
  return { ad: profilAdi(profil), odeme: yeni.map((m) => m.name), urun, hesap };
}

export const KURULUM_UYUMU_KEY = 'kurulum.profil-uyari';

/**
 * Kasanın kurulduğu iş türü ve ülke: ön ayarlı temizlik yapıldıysa onun profili, yoksa kafe ve Türkiye (tohum kafe
 * kurulumudur)
 */
export function kurulumProfili(): { isTuru: SubeProfili['isTuru']; ulke: SubeProfili['ulke'] } {
  const d = sitesizDurumu();
  return d?.temizlendi && d.profil ? d.profil : { isTuru: VARSAYILAN_PROFIL.isTuru, ulke: VARSAYILAN_PROFIL.ulke };
}

/**
 * Sonradan gelen ya da değişen profil kurulumu değiştirmez (KP-12): uygulanan profilin iş türü ya da ülkesi kasanın
 * kurulduğundan başkaysa yöneticiye uyarı düşer (denetim kaydı, uyarı önemiyle; telefon bildirimi). Aynı durum için bir
 * kez; uyumlu olunca kayıt temizlenir. Profil uygulandıktan sonra çağrılır (bağlantı sorusu, gün kapanınca bekleyen,
 * kurulum ve bağlama yanıtı). Döner: uyarı yazıldı mı
 */
export function kurulumUyumu(t: DB = db, now = Date.now()): boolean {
  const p = kasaProfili(t);
  const kurulus = kurulumProfili();
  const imza = `${p.isTuru}|${p.ulke}`;
  const once = getSyncState<{ imza: string }>(KURULUM_UYUMU_KEY);
  if (p.isTuru === kurulus.isTuru && p.ulke === kurulus.ulke) {
    if (once) t.delete(schema.syncState).where(eq(schema.syncState.key, KURULUM_UYUMU_KEY)).run();
    return false;
  }
  if (once?.imza === imza) return false;
  const yapilacak = p.isTuru === 'perakende' ? 'masa planı ve bar ekranı mağazada kullanılmıyor, ' : kurulus.isTuru === 'perakende' ? 'masa planı Yönetim › Masa planı’ndan kurulur, ' : '';
  // Kafe iken açılmış happy hour ve porsiyon sayacı mağazada uygulanmaz (kayıtları yerinde; services/menu.ts, orders.ts)
  const kafeKalanlari: string[] = [];
  if (!kapiAcik('secenek', p)) {
    const hh = say(t.select({ n: sql<number>`count(*)` }).from(schema.happyHours).where(eq(schema.happyHours.active, true)).get());
    if (hh) kafeKalanlari.push(`${hh} etkin happy hour fiyata binmez`);
  }
  if (!kapiAcik('porsiyon', p)) {
    const pr = say(t.select({ n: sql<number>`count(*)` }).from(schema.products).where(isNotNull(schema.products.portionsLeft)).get());
    if (pr) kafeKalanlari.push(`${pr} üründeki porsiyon sayacı satışta sayılmaz`);
  }
  const kalan = kafeKalanlari.length ? `. Kafeden kalanlar mağazada uygulanmaz, kayıtları yerinde: ${kafeKalanlari.join(', ')}` : '';
  const message = `Şube profili kasanın kurulumundan farklı (kurulum: ${profilAdi(kurulus)}; şimdi: ${profilAdi(p)}). Masalar, ödeme türleri ve ürünler değişmedi: ${yapilacak}ödeme türleri Yönetim › Ödeme türleri’nde düzenlenir${kalan}`;
  const fx = new Effects();
  fx.audit(t, { action: 'kurulum.profil', severity: 'uyari', entity: 'settings', entityId: 'profil', message, data: { kurulum: kurulus, profil: { isTuru: p.isTuru, ulke: p.ulke } } });
  fx.flush();
  setSyncState(KURULUM_UYUMU_KEY, { imza, at: now });
  void notify({ kind: 'lafmaliyet', title: 'Şube profili kurulumdan farklı', body: message.slice(0, 240) }).catch(() => undefined);
  return true;
}

function kaydet(d: SitesizDurum): SitesizDurum {
  setSyncState(SITESIZ_KEY, d);
  return d;
}

/** Sitesiz kurulumda kasada siteden gelen ürün kaldı mı (test ve durum için) */
export function siteUrunuSayisi(): number {
  return say(db.select({ n: sql<number>`count(*)` }).from(schema.products).where(eq(schema.products.extSource, 'laffogato')).get());
}
