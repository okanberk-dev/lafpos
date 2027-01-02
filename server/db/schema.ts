import { sql } from 'drizzle-orm';
import { index, integer, primaryKey, real, sqliteTable, text, uniqueIndex } from 'drizzle-orm/sqlite-core';
import type { DegisimFisi } from '@shared/degisim';
import type { Dil } from '@shared/dil';
import type { EtiketTuru } from '@shared/etiket';
import type { EskiFiyatKaynagi } from '@shared/etiket-ekrani';
import type { Role } from '@shared/permissions';
import type { Permission } from '@shared/permissions';
import type { OrderTotals } from '@shared/order-calc';
import type { PlatformId, PlatformOrderPayload, PlatformOrderStatus } from '@shared/platforms';
import type { CashMovePayment, CompKind, CompPersonKind, ProductSource, SelectedOption, ZField, ZSummary } from '@shared/types';
import type { RoomBookingSnapshot } from '@shared/karaoke';
import { TUKENDI_KASA } from '@shared/eski-adlar';

export type { CompKind, ZField, ZSummary };

/**
 * AsilPOS veritabanı şeması (SQLite). Para alanları kuruş tam sayı; zaman alanları epoch milisaniye;
 * iş günü tarihi "YYYY-MM-DD" metin. İşlem kayıtları (adisyon, kalem, ödeme…) ULID ile kimliklenir.
 */

const bool = (name: string) => integer(name, { mode: 'boolean' });
const nowMs = sql`(cast(unixepoch('subsec') * 1000 as integer))`;

// ─── Ayarlar ve personel ────────────────────────────────────────────────────

export const settings = sqliteTable('settings', {
  key: text('key').primaryKey(),
  value: text('value', { mode: 'json' }).$type<unknown>().notNull(),
  updatedAt: integer('updated_at').notNull().default(nowMs),
});

export const users = sqliteTable(
  'users',
  {
    id: text('id').primaryKey(),
    name: text('name').notNull(),
    role: text('role').$type<Role>().notNull(),
    /** HMAC(secret, pin): tekil, böylece yalnız PIN'le giriş yapılabilir */
    pinHash: text('pin_hash').notNull().unique(),
    color: text('color').notNull().default('#245c43'),
    active: bool('active').notNull().default(true),
    permGrant: text('perm_grant', { mode: 'json' }).$type<Permission[]>().notNull().default(sql`'[]'`),
    permRevoke: text('perm_revoke', { mode: 'json' }).$type<Permission[]>().notNull().default(sql`'[]'`),
    /** İndirim üst sınırı (yüzde); yetkili onayı olmadan bundan fazlası yapılamaz */
    maxDiscountPct: integer('max_discount_pct').notNull().default(100),
    createdAt: integer('created_at').notNull().default(nowMs),
    lastLoginAt: integer('last_login_at'),
    /**
     * lafmaliyet (ladmin) personel kaydına bağlantı: `s:<staff.id>` (bordro satırı). Yalnız yönetimde, iki tarafı gösteren
     * onayla elle bağlanır (kendiliğinden eşleşme yok); tekil. Gün sonu gövdesinin `workedStaffRefs`'i bundan, ad gitmez.
     * docs/03-ENTEGRASYON.md §4.8
     */
    staffRef: text('staff_ref'),
    /**
     * Kişinin ekran dili; boşsa ekran cihazın ya da şubenin dilinde açılır (src/lib/dil.ts). Kişi kendisi seçer (Araçlar)
     * ya da personel yetkilisi (Yönetim › Personel). Fiş, müşteri ekranı ve gün sonu metni bundan etkilenmez: şubenin dilinde
     */
    dil: text('dil').$type<Dil>(),
  },
  (t) => [uniqueIndex('users_staff_ref_idx').on(t.staffRef).where(sql`staff_ref IS NOT NULL`)],
);

export const sessions = sqliteTable(
  'sessions',
  {
    /** sha256(token) */
    id: text('id').primaryKey(),
    userId: text('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    device: text('device').notNull().default(''),
    createdAt: integer('created_at').notNull(),
    lastSeenAt: integer('last_seen_at').notNull(),
    expiresAt: integer('expires_at').notNull(),
  },
  (t) => [index('sessions_user_idx').on(t.userId)],
);

/**
 * Eski personel mesaisi (giriş-çıkış). Mesai özelliği 4 Kasım 2026'da kaldırıldı: tablo ve kayıtları silinmez,
 * hiçbir kod okumaz ya da yazmaz (tablo kalır ki `db:generate` göç üretmesin, eski veriler kaybolmasın).
 */
export const timeEntries = sqliteTable(
  'time_entries',
  {
    id: text('id').primaryKey(),
    userId: text('user_id')
      .notNull()
      .references(() => users.id),
    clockIn: integer('clock_in').notNull(),
    clockOut: integer('clock_out'),
    /** İş günü (YYYY-MM-DD), girişten */
    businessDate: text('business_date').notNull(),
    note: text('note'),
    /** pin, oturum ya da yonetim */
    source: text('source').notNull(),
    /** Kaydı son düzelten yönetici (elle giriş, düzeltme, kapatma) */
    editedBy: text('edited_by').references(() => users.id),
    createdAt: integer('created_at').notNull(),
  },
  (t) => [
    index('time_entries_user_idx').on(t.userId, t.clockIn),
    index('time_entries_date_idx').on(t.businessDate),
    uniqueIndex('time_entries_open_idx').on(t.userId).where(sql`clock_out IS NULL`),
  ],
);

// ─── Masa planı, istasyon, yazıcı ───────────────────────────────────────────

export const sections = sqliteTable('sections', {
  id: text('id').primaryKey(),
  name: text('name').notNull(),
  sort: integer('sort').notNull().default(0),
  active: bool('active').notNull().default(true),
});

export const tables = sqliteTable(
  'tables',
  {
    id: text('id').primaryKey(),
    sectionId: text('section_id')
      .notNull()
      .references(() => sections.id),
    name: text('name').notNull(),
    seats: integer('seats').notNull().default(2),
    shape: text('shape').$type<'square' | 'rect' | 'round' | 'bar'>().notNull().default('square'),
    /** Plan üzerindeki konum ve boyut, bölüm tuvalinin yüzdesi olarak (0-100) */
    x: real('x').notNull().default(0),
    y: real('y').notNull().default(0),
    w: real('w').notNull().default(10),
    h: real('h').notNull().default(10),
    kind: text('kind').$type<'masa' | 'oda'>().notNull().default('masa'),
    /** Karaoke odası gibi süreli alanlarda saatlik ücret (kuruş) */
    hourlyRate: integer('hourly_rate'),
    /** Sitedeki masa adı ("Masa 4"): online masa siparişini etiketle eşlemek için (Yönetim › Masa planı "Sitedeki masa adı") */
    siteTableCode: text('site_table_code'),
    /** Masanın QR kodu: AsilPOS üretir, sitenin biçimiyle (10 simge Crockford; shared/table-qr.ts); QR içeriği sitenin masa adresi */
    qrCode: text('qr_code'),
    sort: integer('sort').notNull().default(0),
    active: bool('active').notNull().default(true),
  },
  (t) => [index('tables_section_idx').on(t.sectionId), uniqueIndex('tables_qr_code_idx').on(t.qrCode)],
);

export const printers = sqliteTable('printers', {
  id: text('id').primaryKey(),
  name: text('name').notNull(),
  kind: text('kind').$type<'ag' | 'tarayici'>().notNull().default('tarayici'),
  host: text('host'),
  port: integer('port').notNull().default(9100),
  widthMm: integer('width_mm').notNull().default(80),
  copies: integer('copies').notNull().default(1),
  /** Hangi belgeler bu yazıcıdan çıkar */
  docs: text('docs', { mode: 'json' }).$type<('adisyon' | 'mutfak' | 'z')[]>().notNull().default(sql`'["adisyon"]'`),
  active: bool('active').notNull().default(true),
});

export const stations = sqliteTable('stations', {
  id: text('id').primaryKey(),
  name: text('name').notNull(),
  kind: text('kind').$type<'bar' | 'mutfak' | 'diger'>().notNull().default('bar'),
  color: text('color').notNull().default('#245c43'),
  printerId: text('printer_id').references(() => printers.id, { onDelete: 'set null' }),
  sort: integer('sort').notNull().default(0),
  active: bool('active').notNull().default(true),
});

// ─── Menü ───────────────────────────────────────────────────────────────────

export const categories = sqliteTable(
  'categories',
  {
    id: text('id').primaryKey(),
    name: text('name').notNull(),
    subtitle: text('subtitle'),
    color: text('color').notNull().default('#245c43'),
    icon: text('icon'),
    sort: integer('sort').notNull().default(0),
    active: bool('active').notNull().default(true),
    stationId: text('station_id').references(() => stations.id, { onDelete: 'set null' }),
    /** İçecek seçenekleri (süt, şurup…) bu kategorideki ürünlere bağlansın mı */
    customizable: bool('customizable').notNull().default(true),
    /** Kategorinin kaynağı: 'laffogato' (site), 'panel' (Asil yönetim paneli) ya da boş (kasada açıldı) */
    extSource: text('ext_source').$type<ProductSource>(),
    extKey: text('ext_key'),
  },
  (t) => [uniqueIndex('categories_ext_idx').on(t.extSource, t.extKey)],
);

export const products = sqliteTable(
  'products',
  {
    id: text('id').primaryKey(),
    categoryId: text('category_id')
      .notNull()
      .references(() => categories.id),
    name: text('name').notNull(),
    /** Düğmede ve fişte görünen kısa ad (boşsa ad) */
    shortName: text('short_name'),
    description: text('description'),
    /** M ya da tek boy fiyat, kuruş, KDV dahil */
    price: integer('price').notNull(),
    /** L boy fiyat; null ise tek boy */
    priceL: integer('price_l'),
    kdvRate: integer('kdv_rate').notNull().default(10),
    /**
     * Vergi kodu (KP-6b; shared/vergi.ts): yalnız şube profilinde vergi bölümü olan kasada yazılır (Kenya: B %16, C %0,
     * A muaf). Kod oranı belirler; boşsa kod orandan çözülür (`vergiKodu`). Türkiye kafesinde hep boş
     */
    taxCode: text('tax_code'),
    stationId: text('station_id').references(() => stations.id, { onDelete: 'set null' }),
    color: text('color'),
    image: text('image'),
    /** Satışta (false = Tükendi) */
    active: bool('active').notNull().default(true),
    /**
     * Tükendi'yi kim kapattı: `TUKENDI_KASA` (eski adla saklanan değer; kasadan, bardan ya da porsiyon bitince) ya da 'site' (sitede satıştan
     * kalktı, senkron kapattı). Kasiyer (`urun.tukendi`) yalnız AsilPOS'un kapattığını açar; menü yöneticisi hepsini
     */
    soldOutBy: text('sold_out_by').$type<typeof TUKENDI_KASA | 'site'>(),
    /** POS ekranında gösterme (sitede durabilir) */
    hidden: bool('hidden').notNull().default(false),
    favorite: bool('favorite').notNull().default(false),
    sort: integer('sort').notNull().default(0),
    tags: text('tags', { mode: 'json' }).$type<string[]>().notNull().default(sql`'[]'`),
    allergens: text('allergens', { mode: 'json' }).$type<string[] | null>(),
    barcode: text('barcode'),
    // ── Mağaza ürün alanları (KP-13; yalnız mağaza şubesinde yazılır, kafede boş; docs/02-PLAN.md "Ürün") ──
    /** Stok kodu (SKU): mağazanın kendi kodu. Mağaza kasasında ürünler arasında tekil (yazma anında, server/routes/admin.ts) */
    sku: text('sku'),
    /** Grup kodu: aynı ürünün çeşitlerini (renk, ebat) bağlar; aynı grup kodunu taşıyan ürünler birbirinin çeşididir */
    groupCode: text('group_code'),
    /**
     * Nitelikler: ad ve değer çiftlerinin JSON metni (`[{"name":"Colour","value":"Beige"}]`; sınırlar shared/urun-alanlari.ts).
     * JSON kipi değil düz metin: bozuk metin okumada atlanır (`niteliklerOku`), ürün listesini düşürmez
     */
    attributes: text('attributes'),
    /** Satış birimi kodu (`adet`, `cift`, `takim` …; liste shared/urun-alanlari.ts `SATIS_BIRIMLERI`) */
    saleUnit: text('sale_unit'),
    /** Liste fiyatı (üstü çizili eski fiyat): alt birim tam sayı, KDV dahil; satış fiyatından (`price`) küçük olamaz */
    listPrice: integer('list_price'),
    /**
     * Az kalan eşiği (0 … 9999; 0 = hiç az kalan sayılmaz): yalnız panelin mağaza kaleminden (`azEsigi`) yazılır. Boşsa
     * Yönetim › Stok'un kendi sınırı geçer (shared/stok-listesi.ts)
     */
    lowStockLimit: integer('low_stock_limit'),
    /**
     * Son bilinen yer ("Raf 3 · Arka depo: R1"; en çok URUN_YERI_EN_COK harf): yalnız panelin mağaza kaleminden (`raf`) yazılır,
     * bitmiş metindir, adet taşımaz. Boşsa bilinmiyordur ve hiçbir ekranda satırı yoktur
     */
    shelfText: text('shelf_text'),
    /** lafmaliyet satış listesinde görünecek ad (boşsa "AD BOY") */
    posName: text('pos_name'),
    /** HİZMET (karaoke saati gibi): lafmaliyet'te ayrı eşlenir */
    isService: bool('is_service').notNull().default(false),
    /** Günlük porsiyon sayacı: null = takip yok; 0'a inince ürün Tükendi olur */
    portionsLeft: integer('portions_left'),
    /** Maliyet (kuruş) — lafmaliyet'ten; yalnız rapor.maliyet yetkisi görür */
    cost: integer('cost'),
    /** Ürünü kim yönetiyor: 'laffogato' (site eşitlemesi), 'panel' (Asil yönetim paneli) ya da boş (kasada açıldı) */
    extSource: text('ext_source').$type<ProductSource>(),
    /** Ürünün kaynağındaki kimliği (`extSource` ile birlikte tekil) */
    extId: text('ext_id'),
    /**
     * laffogato.net kaleminin kimliği (`mnu-0011`), kaynak ne olursa olsun: online sipariş kalemi, adisyon kaleminin
     * `extProductId`'si, Tükendi yazımı, gün sonu satırı ve maliyet bununla eşleşir. Dolu olanlar tekildir: aynı site
     * kalemi iki üründe olamaz. Siteden gelen üründe `extId`'nin kopyası (açılışta doldurulur: server/db/site-kimligi.ts)
     */
    siteMenuId: text('site_menu_id'),
    /** Asil yönetim panelindeki kalemin son uygulanan sürümü (panel eşitlemesi yazar) */
    extRev: integer('ext_rev'),
    /** Şubenin menüsünden kaldırıldığı an (ms); boşsa menüde */
    extRemovedAt: integer('ext_removed_at'),
    /** Sitedeki son bilinen değerlerin özeti: değişiklik önizlemesi için */
    extHash: text('ext_hash'),
    syncedAt: integer('synced_at'),
    createdAt: integer('created_at').notNull().default(nowMs),
    updatedAt: integer('updated_at').notNull().default(nowMs),
  },
  (t) => [
    uniqueIndex('products_ext_idx').on(t.extSource, t.extId),
    uniqueIndex('products_site_menu_idx').on(t.siteMenuId).where(sql`site_menu_id IS NOT NULL`),
    index('products_category_idx').on(t.categoryId),
    // Mağaza ürün alanlarının okuma dizinleri (KP-13): barkodla ve stok koduyla tek ürün (okutma, yazma anındaki tekillik
    // denetimi), grup koduyla çeşitler (KP-14, KP-15). TEKİL DEĞİL: canlı kafede yinelenen barkod olabilir, tekillik mağaza
    // kasasında uygulamada denetlenir. Kısmi: kafede sütunlar boş, dizin boş kalır
    index('products_barcode_idx').on(t.barcode).where(sql`barcode IS NOT NULL`),
    index('products_sku_idx').on(t.sku).where(sql`sku IS NOT NULL`),
    index('products_group_code_idx').on(t.groupCode).where(sql`group_code IS NOT NULL`),
  ],
);

export const optionGroups = sqliteTable(
  'option_groups',
  {
    id: text('id').primaryKey(),
    name: text('name').notNull(),
    /** single: tek seçim, multi: çoklu seçim, counter: adetli (şeker 0-3, ekstra shot) */
    kind: text('kind').$type<'single' | 'multi' | 'counter'>().notNull().default('single'),
    required: bool('required').notNull().default(false),
    maxSelect: integer('max_select').notNull().default(1),
    sort: integer('sort').notNull().default(0),
    active: bool('active').notNull().default(true),
    extSource: text('ext_source').$type<'laffogato'>(),
    /** milk | roast | syrup | extraShot | sugar */
    extKey: text('ext_key'),
  },
  (t) => [uniqueIndex('option_groups_ext_idx').on(t.extSource, t.extKey)],
);

export const optionItems = sqliteTable(
  'option_items',
  {
    id: text('id').primaryKey(),
    groupId: text('group_id')
      .notNull()
      .references(() => optionGroups.id, { onDelete: 'cascade' }),
    name: text('name').notNull(),
    /** Sitedeki kimlik (oat, vanilla…) */
    code: text('code'),
    price: integer('price').notNull().default(0),
    isDefault: bool('is_default').notNull().default(false),
    /** counter gruplarında en fazla adet */
    maxQty: integer('max_qty').notNull().default(1),
    allergens: text('allergens', { mode: 'json' }).$type<string[]>().notNull().default(sql`'[]'`),
    sort: integer('sort').notNull().default(0),
    active: bool('active').notNull().default(true),
    /**
     * Kasada Tükendi (yulaf sütü bitti): kasa satışı bu seçeneği almaz. Yalnız AsilPOS'ta; siteye gitmez, menü
     * senkronu dokunmaz, gün açılışında sıfırlanmaz (ürünün Tükendi'si gibi)
     */
    soldOut: bool('sold_out').notNull().default(false),
  },
  (t) => [index('option_items_group_idx').on(t.groupId)],
);

export const productOptionGroups = sqliteTable(
  'product_option_groups',
  {
    productId: text('product_id')
      .notNull()
      .references(() => products.id, { onDelete: 'cascade' }),
    groupId: text('group_id')
      .notNull()
      .references(() => optionGroups.id, { onDelete: 'cascade' }),
    sort: integer('sort').notNull().default(0),
  },
  (t) => [primaryKey({ columns: [t.productId, t.groupId] })],
);

export const happyHours = sqliteTable('happy_hours', {
  id: text('id').primaryKey(),
  name: text('name').notNull(),
  /** 1 = Pazartesi … 7 = Pazar */
  days: text('days', { mode: 'json' }).$type<number[]>().notNull(),
  start: text('start').notNull(),
  end: text('end').notNull(),
  percent: integer('percent').notNull(),
  categoryIds: text('category_ids', { mode: 'json' }).$type<string[]>().notNull().default(sql`'[]'`),
  productIds: text('product_ids', { mode: 'json' }).$type<string[]>().notNull().default(sql`'[]'`),
  active: bool('active').notNull().default(true),
});

// ─── Kasa ───────────────────────────────────────────────────────────────────


export const paymentMethods = sqliteTable('payment_methods', {
  id: text('id').primaryKey(),
  name: text('name').notNull(),
  /** `mobil`: mobil para (M-Pesa; KP-8), Z'nin Diğer alanına gider; sütun metin, göç yok */
  kind: text('kind').$type<'nakit' | 'kart' | 'yemek' | 'havale' | 'cari' | 'online' | 'diger' | 'mobil'>().notNull(),
  /** lafmaliyet Kasa raporundaki alan */
  zField: text('z_field').$type<ZField>().notNull(),
  /** lafmaliyet komisyon kanalı (pluxee, multinet, edenred, setcard, metropol, yemeksepeti…) */
  channel: text('channel'),
  color: text('color').notNull().default('#245c43'),
  sort: integer('sort').notNull().default(0),
  active: bool('active').notNull().default(true),
  /**
   * Tahsilat yolu (yalnız yemek kartı türlerinde anlamlı; shared/yemek-karti.ts `tahsilatYolu`): `cihaz` yazarkasa POS
   * cihazının yemek kartı uygulamasından, `harici` cihaz dışında (telefondaki üye işyeri uygulaması). Boş: türün
   * varsayılanı, yemek kartında cihaz dışı (sahip, 29 Kas 2026: iki şubede de telefondan alınıyor)
   */
  collectVia: text('collect_via').$type<'cihaz' | 'harici'>(),
  /**
   * İşlem kodu ayarı (KP-18; shared/islem-kodu.ts): boş kod sorulmaz, `istege` isteğe bağlı, `zorunlu` kodsuz ödeme
   * alınmaz. Yalnız profili varsayılan olmayan kasada okunur ve yazılır (shared/profil.ts `islemKoduAcik`)
   */
  reference: text('reference').$type<'istege' | 'zorunlu'>(),
});


export const businessDays = sqliteTable(
  'business_days',
  {
    id: text('id').primaryKey(),
    /** İş günü (05:00 kuralı): lafmaliyet Kasa raporu tarihiyle aynı */
    date: text('date').notNull(),
    zNo: integer('z_no').notNull(),
    openedAt: integer('opened_at').notNull(),
    openedBy: text('opened_by').references(() => users.id),
    openingCash: integer('opening_cash').notNull().default(0),
    closedAt: integer('closed_at'),
    closedBy: text('closed_by').references(() => users.id),
    countedCash: integer('counted_cash'),
    cashCounts: text('cash_counts', { mode: 'json' }).$type<Record<string, number> | null>(),
    expectedCash: integer('expected_cash'),
    cashDiff: integer('cash_diff'),
    note: text('note'),
    summary: text('summary', { mode: 'json' }).$type<ZSummary | null>(),
    lastOrderNo: integer('last_order_no').notNull().default(0),
    exportedAt: integer('exported_at'),
    /** Gün sonundan sonra "Günü yeniden aç" ile açıldığı son an (otomatik gün sonu buna da bakar) */
    reopenedAt: integer('reopened_at'),
    /**
     * Son yeniden açılışın nedeni (en çok 200 karakter): lafmaliyet'e giden gövdenin `correction`'ı (docs/03 §4). Bu
     * alandan önce yeniden açılan günde boş
     */
    reopenReason: text('reopen_reason'),
    /**
     * Kaydedilmiş kasa sayımı gün kapandıktan sonra değiştirildiyse (yetkili onayıyla) düzeltmenin metni: "Kasa sayımı
     * değiştirildi: ₺600,00 → ₺610,00". Günün son düzeltmesi buysa gövdenin `correction`'ı `recount`; yeniden açılış
     * siler (yeni kapanışın sayımı öncekinin yerine geçer)
     */
    recountReason: text('recount_reason'),
    /**
     * `recountReason`'ın yazıldığı an. Düzeltme yalnız ondan (ya da yeniden açılıştan, `reopenedAt`) sonra kurulan ilk
     * kabul edilen gövdeyle gider; sonraki gönderim (Pavo'nun gün sonu, elle "Gönder") düzeltme taşımaz
     */
    recountedAt: integer('recounted_at'),
    /**
     * Açılışta beklenen nakit (kuruş): önceki gerçek günün devri, lafmaliyet'in `nextOpening`'i ya da AsilPOS'un sayımı
     * (services/devir.ts). Önceki gerçek gün yoksa ya da sayılmadıysa boş. docs/03-ENTEGRASYON.md §4.6
     */
    expectedOpening: integer('expected_opening'),
    /** Açılış − beklenen (kuruş, işaretli); beklenen yoksa boş */
    openingDiff: integer('opening_diff'),
    /** Farkın nedeni (en çok 200 karakter): en az ₺1,00 farkta zorunlu, altında isteğe bağlı */
    openingReason: text('opening_reason'),
    /**
     * Açılış nakdi düzeltmesi (KASA-24S, yalnız açık günde): ilk yazılan açılış (kuruş). İlk düzeltmede doldurulur,
     * sonrakilerde değişmez; düzeltilmemiş günde boş. Gövdenin `z.openingCorrection` metni bununla
     */
    openingEntered: integer('opening_entered'),
    /** Açılış nakdinin son düzeltildiği an; düzeltilmemiş günde boş */
    openingCorrectedAt: integer('opening_corrected_at'),
    /**
     * Gün sonu kurulum (eğitim) modunda mı alındı: true eğitim günü, false gerçek gün. null: gün açık ya da bu işaret
     * yokken kapandı (AsilPOS o zaman canlıda değildi). lafmaliyet'e yalnız false giden gün gider (docs/03 §4.3)
     */
    trainingDay: integer('training_day', { mode: 'boolean' }),
    /**
     * "Bugün çalışanlar" düzeltmesi (Kasa › Geçmiş günler): yönetimin seçtiği liste, günün kayıtlarından çıkan listeye
     * göre fark olarak (`add`: ortak girişle çalışan, hiç giriş yapmayan bar personeli; `remove`: yalnız günü kapatan
     * yönetici). Geçerli liste kayıtlardan çıkan + `add` − `remove`: kapanmış günde seçilenin tamamıdır, gün yeniden
     * açılıp kapanırsa sonradan kayıtlara giren de katılır (düzeltme eskiyip onu dışarıda bırakmaz). null: liste
     * kayıtlardan. Gövdenin `workedStaffRefs`'i gönderirken bundan çözülür (docs/03-ENTEGRASYON.md §4.8)
     */
    workedCorrection: text('worked_user_ids', { mode: 'json' }).$type<WorkedCorrection | null>(),
  },
  (t) => [index('business_days_date_idx').on(t.date)],
);

export const cashMovements = sqliteTable(
  'cash_movements',
  {
    id: text('id').primaryKey(),
    dayId: text('day_id')
      .notNull()
      .references(() => businessDays.id),
    /** harcama: kasadan masraf · teslim: patrona/bankaya teslim · giris: kasaya para konması */
    kind: text('kind').$type<'harcama' | 'teslim' | 'giris'>().notNull(),
    amount: integer('amount').notNull(),
    description: text('description').notNull().default(''),
    userId: text('user_id').references(() => users.id),
    createdAt: integer('created_at').notNull(),
    /**
     * Harcamanın lafmaliyet gider kategorisi (`expense_categories.id`; yalnız harcamada, isteğe bağlı) ve yazıldığı
     * andaki adı: kategori lafmaliyet'te sonra değişse ya da liste çekilemese de hareket adını korur. docs/03 §4.7
     */
    categoryId: integer('category_id'),
    categoryName: text('category_name'),
    /**
     * Teslimde parayı kime verildiği (sahibin isteği, 25 Kasım 2026; yalnız teslimde, yenide zorunlu): kullanıcıya
     * teslimde kimliği, adı yazıldığı anki hâliyle `recipientName` (kullanıcı sonra adını değiştirse de kayıt korunur);
     * "Banka" ya da elle yazılan alıcıda yalnız ad. Eski teslimde ikisi de boş ("Belirtilmemiş"). docs/03 §4.7
     */
    recipientUserId: text('recipient_user_id').references(() => users.id),
    recipientName: text('recipient_name'),
    /**
     * Harcamanın ödeme yolu (sahibin isteği, 6 Aralık 2026: "harcamaya kredi kartı da ekle, kasadaki şirket kartı yaz"):
     * `nakit` kasadan çıkar (bugünkü davranış, eski kayıtlar), `sirket_karti` şirketin kredi kartıyla ödendi: çekmecedeki
     * nakitten, beklenen nakitten ve kasa farkından düşmez; Z'de ve raporlarda ayrı görünür. Teslim ve girişte hep
     * `nakit`. Yalnız ekleme (varsayılanlı sütun): önceki sürüm sütunu okumaz. docs/03 §4.7
     */
    payment: text('payment').$type<CashMovePayment>().notNull().default('nakit'),
  },
  (t) => [index('cash_movements_day_idx').on(t.dayId)],
);

/**
 * Vardiya kasa sayımı: gün içinde kasiyer değişirken devreden kasayı sayar; o anki beklenen nakit (ara rapor) ve fark
 * saklanır. Kasa hareketi değildir: beklenen nakdi, Z'yi ve gün sonu sayımını değiştirmez; lafmaliyet'e gitmez.
 */
export const shiftCounts = sqliteTable(
  'shift_counts',
  {
    id: text('id').primaryKey(),
    dayId: text('day_id')
      .notNull()
      .references(() => businessDays.id),
    /** Sayan (devreden) */
    userId: text('user_id')
      .notNull()
      .references(() => users.id),
    /** Devralan; boşsa yalnız ara sayım */
    toUserId: text('to_user_id').references(() => users.id),
    /** Devralan sayımı kendi PIN'iyle onayladı */
    confirmed: bool('confirmed').notNull().default(false),
    counted: integer('counted').notNull(),
    expected: integer('expected').notNull(),
    /** Sayılan − beklenen */
    diff: integer('diff').notNull(),
    /** Banknot ve madenî para adetleri: kuruş değeri → adet (gün sonu sayımıyla aynı biçim); toplam girildiyse boş */
    banknotes: text('banknotes', { mode: 'json' }).$type<Record<string, number> | null>(),
    note: text('note'),
    createdAt: integer('created_at').notNull(),
  },
  (t) => [index('shift_counts_day_idx').on(t.dayId)],
);

// ─── Müşteri ────────────────────────────────────────────────────────────────

export const customers = sqliteTable(
  'customers',
  {
    id: text('id').primaryKey(),
    name: text('name').notNull(),
    phone: text('phone'),
    email: text('email'),
    note: text('note'),
    birthday: text('birthday'),
    /** Açık hesap bakiyesi (kuruş): artı = müşteri borçlu */
    balance: integer('balance').notNull().default(0),
    /** Açık hesap üst sınırı (kuruş), null = sınırsız */
    creditLimit: integer('credit_limit'),
    stamps: integer('stamps').notNull().default(0),
    totalSpent: integer('total_spent').notNull().default(0),
    visits: integer('visits').notNull().default(0),
    lastVisitAt: integer('last_visit_at'),
    tags: text('tags', { mode: 'json' }).$type<string[]>().notNull().default(sql`'[]'`),
    createdAt: integer('created_at').notNull(),
  },
  (t) => [uniqueIndex('customers_phone_idx').on(t.phone)],
);

export const customerAddresses = sqliteTable('customer_addresses', {
  id: text('id').primaryKey(),
  customerId: text('customer_id')
    .notNull()
    .references(() => customers.id, { onDelete: 'cascade' }),
  title: text('title').notNull().default('Ev'),
  address: text('address').notNull(),
  note: text('note'),
});

export const customerLedger = sqliteTable(
  'customer_ledger',
  {
    id: text('id').primaryKey(),
    customerId: text('customer_id')
      .notNull()
      .references(() => customers.id, { onDelete: 'cascade' }),
    /** borc: açık hesaba satış · tahsilat: ödeme alındı · duzeltme: elle düzeltme */
    kind: text('kind').$type<'borc' | 'tahsilat' | 'duzeltme'>().notNull(),
    amount: integer('amount').notNull(),
    orderId: text('order_id'),
    paymentId: text('payment_id'),
    methodId: text('method_id'),
    dayId: text('day_id'),
    note: text('note'),
    userId: text('user_id'),
    createdAt: integer('created_at').notNull(),
  },
  (t) => [index('customer_ledger_customer_idx').on(t.customerId)],
);

// ─── Adisyon ────────────────────────────────────────────────────────────────

/** "Bugün çalışanlar" düzeltmesi: kayıtlardan çıkan listeye eklenen ve ondan çıkarılan kullanıcılar (sıralı) */
export interface WorkedCorrection {
  add: string[];
  remove: string[];
}

export type OrderType = 'masa' | 'tezgah' | 'gelal' | 'paket' | 'online';
export type OrderStatus = 'acik' | 'kapali' | 'iptal' | 'birlesti';
export type ItemStatus = 'yeni' | 'hazirlaniyor' | 'hazir' | 'servis';
export type DeliveryStatus = 'hazirlaniyor' | 'hazir' | 'yolda' | 'teslim';

export const orders = sqliteTable(
  'orders',
  {
    id: text('id').primaryKey(),
    dayId: text('day_id')
      .notNull()
      .references(() => businessDays.id),
    no: integer('no').notNull(),
    type: text('type').$type<OrderType>().notNull(),
    status: text('status').$type<OrderStatus>().notNull().default('acik'),
    tableId: text('table_id').references(() => tables.id),
    customerId: text('customer_id').references(() => customers.id),
    waiterId: text('waiter_id').references(() => users.id),
    guests: integer('guests').notNull().default(1),
    /** Hesap paylaşımı: kaç kişiye eşit bölündü (yoksa null). Paylar ödemelerdeki shareNo/shareOf'tan sayılır */
    splitPeople: integer('split_people'),
    /**
     * Elle paylar: ödenmemiş payların tutarları sırayla (kuruş); eşit bölüşte null. Pay ödenince baştaki düşer. Hesap
     * değişince (toplamlar, `recalc`) ya da bir ödeme iptal edilince silinir ve paylar yeniden eşit bölünür
     */
    splitAmounts: text('split_amounts', { mode: 'json' }).$type<number[]>(),
    /** Elle paylar hesap değiştiği için düştü (an): Paylaş ekranı kısa notla söyler; yeni bölüşte ya da sıradaki payda silinir */
    splitResetAt: integer('split_reset_at'),
    note: text('note'),
    openedAt: integer('opened_at').notNull(),
    openedBy: text('opened_by').references(() => users.id),
    closedAt: integer('closed_at'),
    closedBy: text('closed_by').references(() => users.id),
    discountType: text('discount_type').$type<'percent' | 'amount'>(),
    discountValue: integer('discount_value'),
    discountReason: text('discount_reason'),
    discountBy: text('discount_by'),
    serviceRate: integer('service_rate').notNull().default(0),
    /** Önbelleğe alınmış hesap (her yazmada yeniden hesaplanır) */
    total: integer('total').notNull().default(0),
    paid: integer('paid').notNull().default(0),
    totals: text('totals', { mode: 'json' }).$type<OrderTotals | null>(),
    billPrintedAt: integer('bill_printed_at'),
    billPrints: integer('bill_prints').notNull().default(0),
    /** Adisyonun tamamı ödenmez kapandıysa adına yazılan kayıtlı kişi (kalemlerde de aynısı); geri alınınca silinir */
    compPersonKind: text('comp_person_kind').$type<CompPersonKind>(),
    compPersonId: text('comp_person_id'),
    compPersonName: text('comp_person_name'),
    source: text('source').$type<'pos' | 'laffogato'>().notNull().default('pos'),
    /** Online sipariş: sitedeki kimlik (ord-0042), aşama, teslim türü, etiket; ödemesi sitede alınmış */
    extId: text('ext_id'),
    extNo: integer('ext_no'),
    /** done: AsilPOS'ta son aşamaya getirildi · gone: sitenin listesinden kalktı (sitede tamamlandı, iptal ya da süresi geçti) */
    extStage: text('ext_stage').$type<'new' | 'preparing' | 'ready' | 'done' | 'gone'>(),
    extFulfillment: text('ext_fulfillment').$type<'table' | 'pickup' | 'delivery'>(),
    extLabel: text('ext_label'),
    extPaid: bool('ext_paid').notNull().default(false),
    extTotal: integer('ext_total'),
    /**
     * Sitenin listesinden kalkan siparişin sonucu (`closed`; docs/03-ENTEGRASYON.md §2.3 "Kapanış"): iptal ve iade
     * edilen, kasada ödenen (`till`) ya da başka şubenin çıkan (`other`) online sipariş "Online (sitede ödendi)"
     * toplamına girmez. Boş: bilinmiyor
     */
    extOutcome: text('ext_outcome').$type<'completed' | 'cancelled' | 'refunded' | 'till' | 'other'>(),
    scheduledFor: text('scheduled_for'),
    deliveryName: text('delivery_name'),
    deliveryPhone: text('delivery_phone'),
    deliveryAddress: text('delivery_address'),
    deliveryStatus: text('delivery_status').$type<DeliveryStatus>(),
    courierId: text('courier_id').references(() => users.id),
    mergedInto: text('merged_into'),
    cancelReason: text('cancel_reason'),
    /** Yarı self servis: kasada girilen masa no / numaratör ("12"); bar fişinde, çağrı ekranında numara yerine */
    numarator: text('numarator'),
    /** Paket platformundan gelen sipariş (shared/platforms.ts): platform ve kuryenin söylediği kısa kod */
    platform: text('platform').$type<PlatformId>(),
    platformCode: text('platform_code'),
    updatedAt: integer('updated_at').notNull(),
    version: integer('version').notNull().default(1),
  },
  (t) => [
    index('orders_status_idx').on(t.status),
    index('orders_table_idx').on(t.tableId, t.status),
    index('orders_day_idx').on(t.dayId),
    uniqueIndex('orders_ext_idx').on(t.source, t.extId),
  ],
);

export const orderItems = sqliteTable(
  'order_items',
  {
    id: text('id').primaryKey(),
    orderId: text('order_id')
      .notNull()
      .references(() => orders.id, { onDelete: 'cascade' }),
    productId: text('product_id').references(() => products.id, { onDelete: 'set null' }),
    name: text('name').notNull(),
    size: text('size').$type<'M' | 'L' | 'TEK'>().notNull().default('TEK'),
    options: text('options', { mode: 'json' }).$type<SelectedOption[]>().notNull().default(sql`'[]'`),
    /** "Yulaf · Vanilya · +1 shot" */
    optionsText: text('options_text').notNull().default(''),
    qty: integer('qty').notNull(),
    /** Seçenek farkları ve happy hour dahil birim fiyat */
    unitPrice: integer('unit_price').notNull(),
    /** Ürünün boy fiyatı (seçenek ve indirim öncesi) */
    basePrice: integer('base_price').notNull(),
    kdvRate: integer('kdv_rate').notNull(),
    /**
     * Satış anında dondurulan vergi kodu (KP-6b; oran gibi): ürünün kodu sonradan değişse de kalem değişmez; KDV dökümü
     * profilde vergi varken oran ve kod başınadır. Türkiye kafesinde hep boş (döküm yalnız oran başına)
     */
    taxCode: text('tax_code'),
    /**
     * Satış anında dondurulan nitelik özeti ("Mavi · 28 cm"; shared/urun-alanlari.ts `niteliklerOzeti`): fişte, müşteri
     * ekranında, iadede ve gün yükünün satır adında renk ve beden. Yalnız çeşidi satırda ayıran mağazada yazılır
     * (server/lib/profil-kapisi.ts `cesitSatirda`); niteliği olmayan üründe boş metin. `null`: kafe, Türkçe mağaza ya da bu
     * sütundan önce yazılmış kalem, gün yükü eski adıyla ve eski birleşme kuralıyla kurulur
     */
    nitelikOzeti: text('nitelik_ozeti'),
    discount: integer('discount').notNull().default(0),
    discountReason: text('discount_reason'),
    happyHour: bool('happy_hour').notNull().default(false),
    complimentary: bool('complimentary').notNull().default(false),
    compReason: text('comp_reason'),
    compBy: text('comp_by'),
    /**
     * İkram türü: müşteriye ikram ya da ödenmez (personel yemeği, zayi, patron hesabı). İkisi de ciro dışı; raporda
     * ve Z'de ayrı görünür. Eski kayıtlarda boş = ikram
     */
    compKind: text('comp_kind').$type<CompKind>(),
    /** Ödenmezde adına yazılan kayıtlı kişi: tür, kimlik ve o anki adının kopyası (yalnız AsilPOS'ta kalır) */
    compPersonKind: text('comp_person_kind').$type<CompPersonKind>(),
    compPersonId: text('comp_person_id'),
    compPersonName: text('comp_person_name'),
    voided: bool('voided').notNull().default(false),
    voidReason: text('void_reason'),
    voidBy: text('void_by'),
    voidApprovedBy: text('void_approved_by'),
    voidedAt: integer('voided_at'),
    /** İptal edildiğinde bara/mutfağa gönderilmiş miydi (zayi riski) */
    voidAfterSend: bool('void_after_send').notNull().default(false),
    /**
     * İptal edildiğinde adisyonun hesabı yazdırılmış mıydı (müşteri tutarı görmüştü): iptal anında yazılır. Adisyonun
     * `billPrintedAt`'i sonradan da dolar (iptalden sonra hesap yazdırılır), iptalin ne zaman yapıldığını söylemez
     */
    voidAfterBill: bool('void_after_bill').notNull().default(false),
    note: text('note'),
    stationId: text('station_id'),
    status: text('status').$type<ItemStatus>().notNull().default('yeni'),
    /**
     * Ödeme bekliyor: tezgâh satışında "Öde" ile eklenen kalem ödeme alınana dek bara ve mutfağa düşmez (bar ekranı,
     * çağrı ekranı ve masa planı saymaz). Adisyon kapanınca (ödeme, yazarkasa, ciro dışı ya da ₺0), satır kalemi
     * seçilerek tamamen ödenince, masaya taşınınca ya da "Ödemeden gönder" ile bara gider: o an gönderim anı ve fiş
     * numarası yenilenir.
     * İptal edilen bekleyen kalem bara hiç gitmemiştir
     */
    held: bool('held').notNull().default(false),
    /** Aynı anda gönderilen kalemler aynı fiş numarasını taşır */
    batch: integer('batch').notNull().default(1),
    sentAt: integer('sent_at').notNull(),
    startedAt: integer('started_at'),
    readyAt: integer('ready_at'),
    servedAt: integer('served_at'),
    /**
     * Bar ekranında "Hazır" ve "Teslim edildi" diyen kişi (bar geçmişi: hazırlayan, teslim eden). Geri alınınca silinir;
     * site ve platform akışının kendiliğinden ilerlettiği kalemde boş
     */
    readyBy: text('ready_by'),
    servedBy: text('served_by'),
    paidQty: integer('paid_qty').notNull().default(0),
    isService: bool('is_service').notNull().default(false),
    /** Site kimliği (mnu-0011): lafmaliyet eşlemesi için */
    extProductId: text('ext_product_id'),
    /** Online siparişte satırın sitedeki konumu (`lines[].index`): sitede iptal edilen satır bununla bulunur (§2.3 "Kalem iptali") */
    extLine: integer('ext_line'),
    posName: text('pos_name'),
    createdBy: text('created_by'),
    createdAt: integer('created_at').notNull(),
  },
  (t) => [index('order_items_order_idx').on(t.orderId), index('order_items_status_idx').on(t.status, t.stationId)],
);

export const payments = sqliteTable(
  'payments',
  {
    id: text('id').primaryKey(),
    orderId: text('order_id').references(() => orders.id, { onDelete: 'cascade' }),
    dayId: text('day_id')
      .notNull()
      .references(() => businessDays.id),
    methodId: text('method_id')
      .notNull()
      .references(() => paymentMethods.id),
    methodName: text('method_name').notNull(),
    zField: text('z_field').$type<ZField>().notNull(),
    amount: integer('amount').notNull(),
    tip: integer('tip').notNull().default(0),
    /** Nakitte müşterinin verdiği ve para üstü */
    given: integer('given'),
    change: integer('change'),
    /**
     * Kalem bazlı ödemede seçilen kalemler; `amount` bu adetlere düşen tutar (yazarkasa ve eski ödemelerde yok).
     * Ödeme iptal edilip adet yeniden ödenince kalemin kalanı bununla kuruşu kuruşuna alınır
     */
    items: text('items', { mode: 'json' }).$type<{ itemId: string; qty: number; amount?: number }[] | null>(),
    /** Paylaşımlı hesapta bu ödemenin payı: shareNo / shareOf (ör. 2/4) */
    shareNo: integer('share_no'),
    shareOf: integer('share_of'),
    customerId: text('customer_id'),
    note: text('note'),
    userId: text('user_id'),
    createdAt: integer('created_at').notNull(),
    refundedAt: integer('refunded_at'),
    refundedBy: text('refunded_by'),
    refundReason: text('refund_reason'),
    /**
     * Ödeme denemesinin istemcide üretilen kimliği: yanıtı kaybolan istek yeniden gelirse ödeme ikinci kez yazılmaz,
     * ilk sonuç döner (adisyon başına tekil)
     */
    requestId: text('request_id'),
    /**
     * İşlem kodu (KP-18): M-Pesa işlem kodu ya da kart onay kodu, normal biçimde (boşluksuz, büyük harf). Tür içinde tekildir
     * (iptal edilmemiş ödemeler; mobil parada bütün geçmiş, öbürlerinde aynı gün); tekillik uygulamada, çünkü ikinci kullanım
     * yetkili onayıyla aşılır (server/services/islem-kodu.ts). Türkiye'de hep boş
     */
    reference: text('reference'),
  },
  (t) => [
    index('payments_order_idx').on(t.orderId),
    index('payments_day_idx').on(t.dayId),
    uniqueIndex('payments_request_idx').on(t.orderId, t.requestId),
    index('payments_reference_idx').on(t.reference),
  ],
);

/**
 * Kodun sorulduğu ödemenin cinsi (KP-18; server/services/islem-kodu.ts): ödeme yazılırken türün kod ayarı boş değilse türün
 * cinsi (`mobil`, `kart`…) donar, kod girilmese de. Tekillik bu cinsle aranır, gün sonunun işlem listesi bununla kurulur:
 * türün cinsi ya da kod ayarı sonradan değişse de geçmiş ödeme başka cinse taşınmaz, kapanmış günün listesi değişmez.
 * Ayrı tablo: `payments`'a sütun eklemek SQLite'ın o tablodaki sorgu planını (adisyonun ödemelerini hangi dizinle okuduğunu)
 * ve böylece eşit saatli ödemelerin sırasını değiştiriyordu; Türkiye'nin çıktısı aynı kalsın. Türkiye'de hiç satır yok
 */
export const paymentReferenceKinds = sqliteTable('payment_reference_kinds', {
  paymentId: text('payment_id')
    .primaryKey()
    .references(() => payments.id, { onDelete: 'cascade' }),
  kind: text('kind').notNull(),
});

export const roomSessions = sqliteTable('room_sessions', {
  id: text('id').primaryKey(),
  orderId: text('order_id')
    .notNull()
    .references(() => orders.id, { onDelete: 'cascade' }),
  tableId: text('table_id')
    .notNull()
    .references(() => tables.id),
  hourlyRate: integer('hourly_rate').notNull(),
  startedAt: integer('started_at').notNull(),
  endedAt: integer('ended_at'),
  itemId: text('item_id'),
  startedBy: text('started_by'),
  /**
   * Sayaç sitedeki bir karaoke rezervasyonuna bağlandıysa onun kimliği ("krk-00042"; docs/03-ENTEGRASYON.md §2.4).
   * Bağlı oturum durunca blok rezervasyonun koşuluyla ücretlenir: sitede ödendiyse yalnız aşan süre
   */
  bookingId: text('booking_id'),
  /**
   * Bağlanırken rezervasyonun kasaya ait kısmı (ad ve not yok): sayaç durduğunda rezervasyon artık okunan listede
   * değilse (gün döndü, panel başka güne taşıdı, site ulaşılamıyor) ücret bununla hesaplanır. Durunca: ücretin
   * dayandığı koşul; blok sayılmadıysa (iptal, ödenmemiş, başka güne taşındı) null
   */
  booking: text('booking', { mode: 'json' }).$type<RoomBookingSnapshot>(),
  /**
   * Rezervasyon bloğunun bu oturuma düşen dakikası: sayaç çalışırken bloğun kalanı (aynı rezervasyonun önceki
   * oturumları düşülmüş), durunca bloğun gerçekten karşıladığı dakika (blok yok sayıldıysa 0)
   */
  prepaidMinutes: integer('prepaid_minutes'),
  /**
   * Durunca: köşkte ödenecek bloğun (`paymentStatus: 'none'`) bu oturumun satırına yazılan tutarı (kuruş). Blok tutarı
   * yalnız bu satır duruyorsa (iptal edilmemiş, adisyonu iptal değil) alınmış sayılır; yoksa sonraki oturum yeniden yazar
   */
  blockCharge: integer('block_charge'),
});

export const reservations = sqliteTable(
  'reservations',
  {
    id: text('id').primaryKey(),
    date: text('date').notNull(),
    time: text('time').notNull(),
    durationMin: integer('duration_min').notNull().default(120),
    name: text('name').notNull(),
    phone: text('phone'),
    guests: integer('guests').notNull().default(2),
    tableId: text('table_id').references(() => tables.id, { onDelete: 'set null' }),
    customerId: text('customer_id'),
    status: text('status').$type<'bekliyor' | 'geldi' | 'iptal' | 'gelmedi'>().notNull().default('bekliyor'),
    note: text('note'),
    createdBy: text('created_by'),
    createdAt: integer('created_at').notNull(),
  },
  (t) => [index('reservations_date_idx').on(t.date)],
);

// ─── Denetim, senkron ───────────────────────────────────────────────────────

export const auditLog = sqliteTable(
  'audit_log',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    at: integer('at').notNull(),
    userId: text('user_id'),
    approverId: text('approver_id'),
    action: text('action').notNull(),
    severity: text('severity').$type<'info' | 'uyari' | 'alarm'>().notNull().default('info'),
    orderId: text('order_id'),
    entity: text('entity'),
    entityId: text('entity_id'),
    amount: integer('amount'),
    message: text('message').notNull(),
    data: text('data', { mode: 'json' }).$type<Record<string, unknown> | null>(),
  },
  (t) => [index('audit_at_idx').on(t.at), index('audit_severity_idx').on(t.severity, t.at)],
);

export const outbox = sqliteTable(
  'outbox',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    /**
     * `lafmaliyet-stok`: kasadan mal girişi (ST1-4k, server/sync/stok-girisi.ts); `lafmaliyet-stok-belge`: mağaza stok
     * belgesinin bildirimleri (KP-16b, server/sync/stok-belgesi.ts); `lafmaliyet-stok-gecis`: denemenin devri
     * (server/sync/stok-devir.ts); `lafmaliyet-stok-transfer`: kasadan depo transferi (server/sync/stok-transfer.ts). Eski sürüm bu hedefleri okumaz, kayıt bekler
     */
    target: text('target').$type<'lafmaliyet' | 'laffogato' | 'lafmaliyet-stok' | 'lafmaliyet-stok-belge' | 'lafmaliyet-stok-gecis' | 'lafmaliyet-stok-transfer'>().notNull(),
    kind: text('kind').notNull(),
    /** Aynı anahtarlı bekleyen kayıt varsa yenisiyle değiştirilir (ör. aynı günün Z'si) */
    dedupeKey: text('dedupe_key'),
    payload: text('payload', { mode: 'json' }).$type<unknown>().notNull(),
    createdAt: integer('created_at').notNull(),
    attempts: integer('attempts').notNull().default(0),
    nextAttemptAt: integer('next_attempt_at').notNull(),
    lastError: text('last_error'),
    sentAt: integer('sent_at'),
    /** Karşı tarafın 200 yanıtından okunan alanlar (lafmaliyet gün sonu: counted, switchDay, matched, unmatched) */
    response: text('response', { mode: 'json' }).$type<Record<string, unknown> | null>(),
  },
  (t) => [index('outbox_pending_idx').on(t.sentAt, t.nextAttemptAt)],
);

/**
 * Hata kaydı (HK1; server/lib/hata-kaydi.ts): sunucunun beklenmeyen hataları (500), sürecin yakalanmamış hataları ve kasa
 * ekranlarının bildirdiği hatalar. Destek için: Yönetim › Hata kaydı. En çok `HATA_KAYDI_EN_COK` satır tutulur (eskisi
 * silinir); istek gövdesi, PIN, anahtar ve kişisel veri yazılmaz, ileti kırpılır ve uzun gizli görünen değerler maskelenir
 */
export const errorLog = sqliteTable(
  'error_log',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    at: integer('at').notNull(),
    kaynak: text('kaynak').$type<'sunucu' | 'surec' | 'ekran'>().notNull(),
    ileti: text('ileti').notNull(),
    /** Sunucuda "GET /api/…", ekranda sayfa yolu */
    yer: text('yer'),
    /** Yığının ilk satırları (kırpılmış) */
    ayrinti: text('ayrinti'),
    /** Aynı hata art arda gelince tek satır: kaç kez ve son anı */
    sayi: integer('sayi').notNull().default(1),
    sonAt: integer('son_at').notNull(),
  },
  (t) => [index('error_log_at_idx').on(t.at)],
);

// ─── Mağaza stok defteri (KP-16a; docs/03-ENTEGRASYON.md §4k) ────────────────

/**
 * Stok hareketinin türü: satış ve onun geri alınması (`satis`, `iptal`, `iade`, `iade_hasarli`) kasada satışla aynı
 * işlemde yazılır (server/services/stok.ts); `mal_kabul`, `cikis`, `sayim`, `acilis` ve `transfer` panelin onaylı stok
 * belgesinden gelir (KP-16b; `transfer`: depo transferi, toplamı değiştirmeyen iki hareket, docs/03-ENTEGRASYON.md §4l
 * seviye 3)
 */
export const STOK_HAREKET_TURLERI = ['satis', 'iptal', 'iade', 'iade_hasarli', 'mal_kabul', 'cikis', 'sayim', 'acilis', 'transfer'] as const;
export type StokHareketTuru = (typeof STOK_HAREKET_TURLERI)[number];

/**
 * Stok hareketleri: yalnız profili mağaza (`perakende`) ve `stok` özelliği açık kasada yazılır; kafe kasasında tablo boş
 * kalır. `qty` işaretli adettir (satış eksi, iptal ve iade artı). `at` hareketin yazıldığı an: geriye tarihli hareket
 * yoktur. `ref` satış türlerinde siparişin (adisyonun) kimliği, belge türlerinde panelin belge numarası
 */
export const stockMoves = sqliteTable(
  'stock_moves',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    productId: text('product_id')
      .notNull()
      .references(() => products.id),
    qty: integer('qty').notNull(),
    type: text('type').$type<StokHareketTuru>().notNull(),
    ref: text('ref'),
    at: integer('at').notNull(),
    /** Panelden gelen belge hareketinin etkin anı (panelin onay anı, kasa saatine çevrilmiş; KP-16b); satışta boş */
    effectiveAt: integer('effective_at'),
    userId: text('user_id'),
    /**
     * Hareketin yeri: boş = Mağaza (satış alanı; satış, iade ve iptal her zaman boş), dolu = iç depo (`stock_locations.id`).
     * Var olan tabloya eklenen sütun olduğundan bilerek yabancı anahtarsız ve varsayılansızdır (yalnız ekleme göçü)
     */
    locationId: integer('location_id'),
    /**
     * İlk düzeltmeden önceki adet: sayım farkı deneme satışları silinince yeniden hesaplanırsa yazılır (sonradan eklenen
     * sıfırlama satırında 0). Boş: hiç düzeltilmedi (server/services/stok-yeniden-kur.ts)
     */
    originalQty: integer('original_qty'),
  },
  (t) => [index('stock_moves_product_at_idx').on(t.productId, t.at), index('stock_moves_ref_idx').on(t.ref)],
);

/**
 * Ürünün stok bakiyesi: hareketlerin toplamı (bütün yerler), hareketle aynı işlemde güncellenir; eksiye düşebilir (satış
 * engellenmez)
 */
export const stockBalances = sqliteTable('stock_balances', {
  productId: text('product_id')
    .primaryKey()
    .references(() => products.id),
  qty: integer('qty').notNull().default(0),
  updatedAt: integer('updated_at').notNull(),
});

/**
 * Mağazanın iç depoları (stok sözleşmesi seviye 3): panelin `magaza_depolari` satırlarının kopyası, kimlik panelin
 * kimliğidir (otomatik artmaz). Panelin belge listesindeki `depolar`'dan yazılır; listede olmayan silinmez, "Denemeyi
 * bitir" de silmez (ürünler gibi panelin ana verisi). Mağaza (satış alanı) satır değildir: hareketin yeri boştur
 */
export const stockLocations = sqliteTable('stock_locations', {
  id: integer('id').primaryKey(),
  name: text('name').notNull(),
  code: text('code'),
  /** false: panelde arşivde. Kasa uygulamada buna bakmaz (yalnız ekranda) */
  active: bool('active').notNull().default(true),
  updatedAt: integer('updated_at').notNull(),
});

/**
 * Deponun ürün bakiyesi: yalnız iç depolar, o depoyu taşıyan hareketlerin toplamı (hareketle aynı işlemde). Mağaza'nınki
 * türetilir: `stock_balances.qty − Σ` (ürünün bütün depo bakiyeleri)
 */
export const stockLocationBalances = sqliteTable(
  'stock_location_balances',
  {
    productId: text('product_id')
      .notNull()
      .references(() => products.id),
    locationId: integer('location_id')
      .notNull()
      .references(() => stockLocations.id),
    qty: integer('qty').notNull().default(0),
    updatedAt: integer('updated_at').notNull(),
  },
  (t) => [primaryKey({ columns: [t.productId, t.locationId] }), index('stock_location_balances_location_idx').on(t.locationId)],
);

/**
 * Uygulanan sayımın ayrıntısı (`stock_docs_applied.detail`): uygulandığı andaki yer, bitiş, kapsam, karar ve satırlar,
 * o anki ürün eşlemesiyle. Anlar kasa saatinde (ms). Sayım, altındaki satışlar silinince bununla yeniden hesaplanır
 * (server/services/stok-sayim-duzelt.ts); eski sayımda boştur
 */
export interface StokSayimAyrintisi {
  /**
   * `kasa`: ayrıntıyı belgeyi uygulayan kasa yazdı. `panel`: sonradan panelin arşivinden geldi, ürünler o günün değil bugünün
   * kataloğuyla (hareketler başka eşlemeyle yazılmış olabilir). `geri`: belge arşivden geri kondu, hareketleri de bu
   * ayrıntıdan yazıldı
   */
  kaynak: 'kasa' | 'panel' | 'geri';
  /** Sayılan yer: iç depo ya da null (Mağaza) */
  yer: number | null;
  /** Sayımın bitiş anı: sıfırlanan ürünün hareketi bu anladır */
  bitti: number;
  /** Açılış sayımı: hareketlerinin türü `acilis` (hiç satırı yoksa hareketten anlaşılmaz) */
  acilis: boolean;
  kapsam: 'tam' | 'bolum';
  /** Yalnız `bolum`'de: `[perakende kimliği, kasa ürünü]` (kasada karşılığı yoksa null) */
  kapsamUrunler: [number, string | null][];
  /** Sayılmayanlar için verilen karar */
  sayilmayanlar: 'degistirme' | 'sifirla';
  /** Uygulanan sayılmış satırlar: `[perakende kimliği, kasa ürünü, sayılan, ilk okutma]` (ürün yalnız panelden gelen ayrıntıda null olabilir) */
  satirlar: [number, string | null, number, number][];
  /** Sayılıp panelde onaylanmayan satırlar, aynı biçimde (bilinmeyen değer null); null: hangileri olduğu bilinmiyor */
  reddedilen: [number, string | null, number | null, number | null][] | null;
  /**
   * `reddedilen` eksik: bir satırın kasada ürünü vardı ama hangisi olduğu yazılmamış (eski sürümün hesapladığı sonuç; ürünü
   * null) ya da 0.139.1'den önce sonuç kaydı yokken yalnız aynı ürünün onaylanan satırıyla gruplanan reddedilenler yazılmış
   */
  reddedilenEksik?: true;
  /** Onaylanıp uygulanmayan satırlar: `[perakende kimliği, kasa ürünü]` (karşılığı yok, kesirli birim, hizmet) */
  uygulanmayan: [number, string | null][];
  /**
   * `sifirla` kararının dokunmadığı kasa ürünleri: kapsamda olup sayılmayan ve perakende kimliği olmayan, kesirli birimli,
   * hizmet ya da bitişte adedi sıfır olmadığı hâlde belgede yer almayan. `degistirme`'de boş (sayılmayana hiç dokunulmaz)
   */
  disarida: string[];
}

/** Kasada uygulanan panel stok belgeleri (KP-16b): aynı belgenin ikinci kez uygulanmasını engeller. KP-16a yalnız tabloyu açar */
export const stockDocsApplied = sqliteTable('stock_docs_applied', {
  panelDocId: integer('panel_doc_id').primaryKey(),
  kind: text('kind').$type<'sayim' | 'mal_kabul' | 'cikis' | 'transfer'>().notNull(),
  isaret: integer('isaret').notNull(),
  appliedAt: integer('applied_at').notNull(),
  egitim: bool('egitim').notNull().default(false),
  reportedAt: integer('reported_at'),
  /**
   * Belgenin defterdeki sırası: uygulanmadan önceki en büyük hareket numarası (`stock_moves.id`). Hareket kendi
   * numarasında, belge bu numaranın hemen ardında durur; eşitse önce uygulanan önce. Eski belgede boş
   */
  sira: integer('sira'),
  /** Sayımın ayrıntısı; öbür belgelerde ve eski sayımda boş */
  detail: text('detail', { mode: 'json' }).$type<StokSayimAyrintisi>(),
});

export const syncState = sqliteTable('sync_state', {
  key: text('key').primaryKey(),
  value: text('value', { mode: 'json' }).$type<unknown>().notNull(),
  updatedAt: integer('updated_at').notNull(),
});

// ─── Yazarkasa POS (ÖKC) ────────────────────────────────────────────────────

export type FiscalStatus = 'gonderildi' | 'kilitli' | 'tamamlandi' | 'iptal' | 'hata' | 'silindi' | 'fis_iptal';

/**
 * Cihaz ödemesinin işyeri nüshası (fiş yazıcısından çıkan kısa kayıt, docs/04-YAZARKASA.md §4.1): `bekliyor` basılacak,
 * `basiliyor` bir kasa ekranı aldı ve basıyor, `basildi` basıldı onayı geldi
 */
export type StoreCopyState = 'bekliyor' | 'basiliyor' | 'basildi';

/**
 * Cihaza (ör. Token ÖKC, TokenX Connect) gönderilen sepetler. `id` sepetin kimliğidir (basketID, UUID).
 * Ödeme ve mali fiş cihazda olur; sonuç (Z no, fiş no, ödeme kalemleri) buraya ve adisyonun ödemelerine yazılır.
 */
export const fiscalReceipts = sqliteTable(
  'fiscal_receipts',
  {
    id: text('id').primaryKey(),
    orderId: text('order_id')
      .notNull()
      .references(() => orders.id),
    provider: text('provider').$type<'tokenx' | 'tokenkablo' | 'pavo' | 'simulator'>().notNull(),
    mode: text('mode').$type<'anlik' | 'liste'>().notNull(),
    terminalId: text('terminal_id'),
    status: text('status').$type<FiscalStatus>().notNull(),
    amount: integer('amount').notNull(),
    /** Sepetteki kalemler, adetleri ve satır tutarları (kalem bazlı ödeme için; tutar eski sepette yok) */
    items: text('items', { mode: 'json' }).$type<{ itemId: string; qty: number; amount?: number }[]>().notNull(),
    basket: text('basket', { mode: 'json' }).$type<unknown>().notNull(),
    result: text('result', { mode: 'json' }).$type<unknown>(),
    zNo: integer('z_no'),
    receiptNo: integer('receipt_no'),
    paymentIds: text('payment_ids', { mode: 'json' }).$type<string[]>().notNull().default(sql`'[]'`),
    error: text('error'),
    sentBy: text('sent_by'),
    lockedBy: text('locked_by'),
    createdAt: integer('created_at').notNull(),
    updatedAt: integer('updated_at').notNull(),
    completedAt: integer('completed_at'),
    /**
     * İşyeri nüshası: sepeti nüsha basan kasa ekranı gönderdiyse `bekliyor` yazılır; cihaz ödeyince (tamamlandi) bir kasa
     * ekranı alır, basar ve "basıldı" der. null: nüsha istenmedi (telefondan ya da yazıcısız ekrandan giden sepet, eski kayıt)
     */
    storeCopy: text('store_copy').$type<StoreCopyState>(),
    /** Nüshayı alan ekranın anahtarı: "basıldı" onayı yalnız bununla kabul edilir */
    storeCopyClaim: text('store_copy_claim'),
    /** Nüshanın son durum değişikliği (alındığı ya da basıldığı an); alınıp süresinde basılmayan nüsha yeniden verilir */
    storeCopyAt: integer('store_copy_at'),
  },
  (t) => [index('fiscal_order_idx').on(t.orderId), index('fiscal_status_idx').on(t.status), index('fiscal_store_copy_idx').on(t.storeCopy)],
);

/**
 * Paket platformlarından gelen siparişler (shared/platforms.ts). Kabul edilene dek burada bekler; kabulde POS
 * adisyonu (paket ya da gel-al) açılır ve `orderId` ona bağlanır. Aynı platform kimliği ikinci kez gelirse
 * (platformlar yeniden dener) yeni kayıt açılmaz.
 */
export const platformOrders = sqliteTable(
  'platform_orders',
  {
    id: text('id').primaryKey(),
    platform: text('platform').$type<PlatformId>().notNull(),
    externalId: text('external_id').notNull(),
    status: text('status').$type<PlatformOrderStatus>().notNull().default('bekliyor'),
    payload: text('payload', { mode: 'json' }).$type<PlatformOrderPayload>().notNull(),
    receivedAt: integer('received_at').notNull(),
    expiresAt: integer('expires_at'),
    orderId: text('order_id').references(() => orders.id),
    decidedAt: integer('decided_at'),
    decidedBy: text('decided_by').references(() => users.id),
    reason: text('reason'),
    /** Platforma son bildirimin hatası (gerçek bağlantıda; denemede boş) */
    lastError: text('last_error'),
    /** Platforma yazılan son aşama: picked (kabul), hazir, yolda, teslim, unsupplied (ret); canlı bağlantıda (server/delivery/live.ts) */
    notifiedStatus: text('notified_status'),
    /** Platform iptal etti ama adisyon kapatılamadı (kasada alınmış ödeme): her turda yeniden denenir, alarm bir kez */
    cancelPendingAt: integer('cancel_pending_at'),
    /** Platform bildirimi kalıcı olarak reddetti (4xx): yeniden denenmez, Yönetim ve denetim kaydı gösterir */
    notifyParkedAt: integer('notify_parked_at'),
  },
  (t) => [uniqueIndex('platform_orders_ext_idx').on(t.platform, t.externalId), index('platform_orders_status_idx').on(t.status)],
);

/**
 * Platform ürünü → AsilPOS ürünü: platformdan gelen her kalem (platform ürün kimliğiyle) burada görülür; eşlenmemişse
 * (`productId` boş) ada göre eşlenir, Yönetim › Paket platformları › Ürün eşleme'den bağlanır
 */
export const platformProducts = sqliteTable(
  'platform_products',
  {
    id: text('id').primaryKey(),
    platform: text('platform').$type<PlatformId>().notNull(),
    externalId: text('external_id').notNull(),
    name: text('name').notNull(),
    productId: text('product_id').references(() => products.id),
    lastSeenAt: integer('last_seen_at').notNull(),
    createdAt: integer('created_at').notNull(),
  },
  (t) => [uniqueIndex('platform_products_ext_idx').on(t.platform, t.externalId)],
);

// ─── Günler arası iade (KP-17a; docs/kenya/iade-tasarim.md) ─────────────────

/**
 * Önceki iş günlerinin fişinden iade belgesi (yalnız mağaza kasası, `iade` özelliği): asıl sipariş ve kalemleri hiç değişmez,
 * kapanmış günün Z'si ve gövdesi aynı kalır. `dayId` iadenin yapıldığı (bugünün) iş günü, `orderDayId` asıl satışın. `no`
 * şube içinde artan belge no'su (fişte R-000001; sayaç `sync_state` `iade.no`). Türkiye'de hiç satır yok
 */
export const returns = sqliteTable(
  'returns',
  {
    id: text('id').primaryKey(),
    no: integer('no').notNull(),
    orderId: text('order_id')
      .notNull()
      .references(() => orders.id),
    orderDayId: text('order_day_id')
      .notNull()
      .references(() => businessDays.id),
    dayId: text('day_id')
      .notNull()
      .references(() => businessDays.id),
    createdAt: integer('created_at').notNull(),
    userId: text('user_id').notNull(),
    approverId: text('approver_id'),
    /** Neden kodu (shared/iade.ts `IADE_NEDENLERI`) */
    reason: text('reason').notNull(),
    note: text('note'),
    /** Alıcının adı ve telefonu (isteğe bağlı; denetim kaydına ve gün yüküne yazılmaz) */
    buyerName: text('buyer_name'),
    buyerPhone: text('buyer_phone'),
    total: integer('total').notNull(),
    /** İade süresinin dışında, yetkili istisnasıyla yapıldı */
    late: bool('late').notNull().default(false),
    /** Deneme kipinde yapıldı (eğitim kaydı) */
    training: bool('training').notNull().default(false),
    /** İsteğin istemcide üretilen kimliği: yanıtı kaybolan istek yeniden gelirse belge ikinci kez yazılmaz, ilki döner */
    requestId: text('request_id'),
  },
  (t) => [uniqueIndex('returns_no_idx').on(t.no), index('returns_order_idx').on(t.orderId), index('returns_day_idx').on(t.dayId), uniqueIndex('returns_request_idx').on(t.requestId)],
);

/** İade belgesinin satırları: adet, tutar (kalemin ödenen payından), oran ve vergi kodu asıl kalemden donmuş; `restock` satılabilir */
export const returnItems = sqliteTable(
  'return_items',
  {
    id: text('id').primaryKey(),
    returnId: text('return_id')
      .notNull()
      .references(() => returns.id, { onDelete: 'cascade' }),
    orderItemId: text('order_item_id')
      .notNull()
      .references(() => orderItems.id),
    productId: text('product_id'),
    name: text('name').notNull(),
    qty: integer('qty').notNull(),
    amount: integer('amount').notNull(),
    kdvRate: integer('kdv_rate').notNull(),
    taxCode: text('tax_code'),
    restock: bool('restock').notNull(),
  },
  (t) => [index('return_items_return_idx').on(t.returnId), index('return_items_item_idx').on(t.orderItemId)],
);

/** İade belgesinin geri ödeme yolları: tür adı, Z alanı ve cinsi iade anında donar; `reference` geri ödemenin işlem kodu */
export const returnPayments = sqliteTable(
  'return_payments',
  {
    id: text('id').primaryKey(),
    returnId: text('return_id')
      .notNull()
      .references(() => returns.id, { onDelete: 'cascade' }),
    methodId: text('method_id')
      .notNull()
      .references(() => paymentMethods.id),
    methodName: text('method_name').notNull(),
    zField: text('z_field').$type<ZField>().notNull(),
    kind: text('kind').notNull(),
    amount: integer('amount').notNull(),
    reference: text('reference'),
  },
  (t) => [index('return_payments_return_idx').on(t.returnId)],
);

/**
 * "İade edilmez (hijyen)" ürünleri (mağaza kasası): satır varsa ürün yalnız kusurlu ve satılamaz olarak iade edilir. Ayrı
 * tablo: `products`'a sütun Türkiye'nin ürün satırlarını değiştirirdi. Türkiye'de hiç satır yok
 */
export const productNoReturn = sqliteTable('product_no_return', {
  productId: text('product_id')
    .primaryKey()
    .references(() => products.id, { onDelete: 'cascade' }),
  setAt: integer('set_at').notNull(),
  setBy: text('set_by'),
});

// ─── Bekletilen satış (KP-15b) ──────────────────────────────────────────────

/**
 * Mağazanın beklettiği satışlar (satış ekranı › İşlemler › Beklet): satır varsa açık satış bekliyor, geri çağrılınca satır
 * silinir. Satış başka yoldan kapanır ya da iptal edilirse satır kalabilir: bekleyen olan yalnız `orders.status`'ı `acik`
 * olandır (server/services/bekleyen-satis.ts). Ayrı tablo: `orders`'a sütun kafenin adisyon satırlarını değiştirirdi.
 * Kafede hiç satır yok. `label` kasiyerin verdiği kısa ad ("mavi montlu")
 */
export const parkedSales = sqliteTable('parked_sales', {
  orderId: text('order_id')
    .primaryKey()
    .references(() => orders.id, { onDelete: 'cascade' }),
  parkedAt: integer('parked_at').notNull(),
  parkedBy: text('parked_by').notNull(),
  label: text('label'),
});

// ─── Değişim (mağaza) ───────────────────────────────────────────────────────

/**
 * Tek akışta değişim (yalnız mağaza kasası, `iade` özelliği; docs/kenya/iade-tasarim.md §9): bir iade ile bir yeni satışı
 * birbirine bağlar. Para ve stok iadenin ve satışın kendi satırlarındadır; burada tutar yalnız bilgidir. `orderId` asıl
 * fişin satışı, `returnId` önceki günün fişinde iade belgesi (bugünün fişinde null: iade asıl satışın üstüne yazılır),
 * `saleId` yeni satış. `carried` iadeden yeni satışa geçen, `difference` yeni satış eksi iade (artı: müşteri öder, eksi:
 * geri verilir). `receipt` fişin değişim anında donmuş içeriği (yeniden basım). Kafede hiç satır yok
 */
export const exchanges = sqliteTable(
  'exchanges',
  {
    id: text('id').primaryKey(),
    no: integer('no').notNull(),
    orderId: text('order_id')
      .notNull()
      .references(() => orders.id, { onDelete: 'cascade' }),
    returnId: text('return_id').references(() => returns.id, { onDelete: 'cascade' }),
    saleId: text('sale_id')
      .notNull()
      .references(() => orders.id, { onDelete: 'cascade' }),
    carried: integer('carried').notNull(),
    difference: integer('difference').notNull(),
    dayId: text('day_id')
      .notNull()
      .references(() => businessDays.id, { onDelete: 'cascade' }),
    createdAt: integer('created_at').notNull(),
    userId: text('user_id').notNull(),
    approverId: text('approver_id'),
    /** İsteğin istemcide üretilen kimliği: yinelenen istek ilk sonucu döner, ikinci değişim yazılmaz */
    requestId: text('request_id').notNull(),
    /**
     * Basılan fişin donmuş içeriği. Ekrana gitmeyen iki alan: `istek` yazan isteğin ödemeleri ve geri ödemeleri (yinelemede
     * karşılaştırılır), `kaynaklar` geçen ödemenin kimliğinden asıl fişteki ödemeninkine (0.104.0'dan önceki kayıtta yok)
     */
    receipt: text('receipt', { mode: 'json' }).$type<DegisimFisi & { istek: string[]; kaynaklar?: Record<string, string> }>().notNull(),
  },
  (t) => [
    uniqueIndex('exchanges_no_idx').on(t.no),
    uniqueIndex('exchanges_request_idx').on(t.requestId),
    uniqueIndex('exchanges_sale_idx').on(t.saleId),
    index('exchanges_order_idx').on(t.orderId),
    index('exchanges_day_idx').on(t.dayId),
  ],
);

// ─── Raftaki etiketler (mağaza) ─────────────────────────────────────────────

/**
 * Ürünün yazıcıya gönderilen son etiketi, türüyle ayrı (yalnız etiket basımı açık mağaza; server/services/etiket-raf.ts):
 * indirim etiketi rafa takılınca ürün etiketi altında kalır. `price` ve `oldPrice` etikette basılı tutarlardır (alt birim tam
 * sayı), `oldSource` üstü çizili fiyatın nereden geldiği (panelin liste fiyatı ya da ürünün son etiketi), `copies` o etiketten
 * giden sayı, `at` bu tutarlarla ilk basıldığı an. `copies` 0: temel satırı, AsilPOS'tan basılmadı, rafta o günün fiyatı duruyor sayılır (`userId` boş).
 * "Denemeyi bitir" silmez: kâğıt etiket rafta kalır. Kafede hiç satır yok
 */
export const labelPrints = sqliteTable(
  'label_prints',
  {
    productId: text('product_id')
      .notNull()
      .references(() => products.id, { onDelete: 'cascade' }),
    tur: text('tur').$type<EtiketTuru>().notNull(),
    price: integer('price').notNull(),
    oldPrice: integer('old_price'),
    oldSource: text('old_source').$type<EskiFiyatKaynagi>(),
    copies: integer('copies').notNull(),
    userId: text('user_id'),
    at: integer('at').notNull(),
  },
  (t) => [primaryKey({ columns: [t.productId, t.tur] })],
);
