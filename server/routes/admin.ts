import { and, asc, desc, eq, gte, inArray, isNull, like, lt, lte, ne, or, type SQL, sql } from 'drizzle-orm';
import { setSetupHidden, setupSteps } from '../services/kurulum';
import { effectiveUpdateChoice, merkezBeat, merkezEnabled } from '../sync/merkez';
import { donusSecenekleri, onceSurumeDon, sabitlemeDegistir, surumdeKal } from '../sync/surum-donusu';
import { bulutYedegiDurdu, cloudBackupState, listCloudBackups, restartForRestore, stageRestore, underBekci, uploadBackup } from '../sync/yedek';
import { cloudEnabled } from '../sync/cloud';
import { getOpenDay } from '../services/orders';
import { stokHareketiVar } from '../services/stok';
import { etiketKaydi } from '../services/etiket-stok';
import { fisYazicisiDegisti } from '../services/etiket-yazici';
import { fisYazicisi } from '../services/fis-yazicisi';
import { type Context, Hono } from 'hono';
import { bodyLimit } from 'hono/body-limit';
import { MUSTERI_GORSEL_MAX, MUSTERI_GORSEL_METIN } from '@shared/musteri-gorselleri';
import { musteriGorselleriniYaz } from '../lib/musteri-gorselleri';
import { ISLETME_LOGOSU_METIN } from '@shared/isletme-logosu';
import { isletmeLogosunuYaz, logoKayitli, logoyuCoz } from '../lib/isletme-logosu';
import { z } from 'zod';
import { plainHistoryText } from '@shared/gecmis';
import { tl } from '@shared/money';
import { cevir, DIL_ADI, type DilAnahtari, DILLER } from '@shared/dil';
import { denetimEylemAdi } from '@shared/denetim-eylem';
import { KOMUT_ID_RE } from '@shared/kontrol';
import { csvBicimi, csvDili, type CsvValue, DENETIM_CSV_GUN, TR_CSV, toCsv } from '@shared/report-csv';
import { subeParasi } from '@shared/uzaktan-sube';
import { istanbulParts } from '@shared/time';
import { basePosName, posNameKey, posNamesOf, posSlotOf } from '@shared/pos-name';
import { PAYMENT_CHANNELS } from '@shared/labels';
import { TAHSILAT_YOLU_LABEL, tahsilatYolu } from '@shared/yemek-karti';
import { fisDili, islemKoduAcik, mobilParaAcik } from '@shared/profil';
import { islemKoduAyari, type IslemKoduAyari, islemKoduSorulur } from '@shared/islem-kodu';

/** Denetim kaydının ayar adları (KP-18) */
const KOD_AYARI_ADI: Record<IslemKoduAyari | 'yok', string> = { yok: 'Sorulmaz', istege: 'İsteğe bağlı', zorunlu: 'Zorunlu' };
import { ayarKapisi, baglantiAcik, ekYetkileriniSuz, PROFIL_BAGLANTILARI, type ProfilKapiAnahtari, profilYetkiGrubuAdi, rolAcik, yetkiAcik } from '@shared/profil-ekranlari';
import { etkinVergiKodlari, etkinVergiOranlari, etkinVergiYazimi, kdvOranHatasi } from '@shared/vergi';
import { kasaProfili } from '../lib/profil';
import { gizliYetkileriKoru, kasadaAcik, kasadaEkAcik, odemeCinsiKapisi, profilEkKapaliHatasi, profilKapaliHatasi, profilKapisi, rolKapisi } from '../lib/profil-kapisi';
import { barkodDenkleri, barkodYaz, NITELIK_ADI_EN_COK, NITELIK_DEGERI_EN_COK, NITELIK_EN_COK, nitelikAnahtari, niteliklerMetni, niteliklerOku, SATIS_BIRIMLERI, satisBirimiMi, type UrunNiteligi, URUN_KODU_EN_COK, urunKoduYaz } from '@shared/urun-alanlari';
import { externalMealPlanFor, mealPosPlanFor, okcDeviceAuto } from '../okc/yemek-harici';
import { ALL_PERMISSIONS, effectivePermissions, isPermission, LOCKED_ROLES, type Permission, PERMISSION_GROUPS, PERMISSIONS, type Role, ROLE_DEFAULTS, ROLE_LABELS, rolePermissions, ROLES } from '@shared/permissions';
import { type DB, db, schema, type Tx, tx } from '../db/client';
import { backupNamed, backupNow, dogrulanmisYedek, yedegiBirak } from '../jobs';
import { type AppEnv, assertNotLocked, type AuthUser, can, clearFailures, clientKey, hashPin, isValidPin, recordFailure, recordPinChoice, requirePermission, sessionsChanged } from '../lib/auth';
import { checkFinish, denemeStatus, finishDeneme, isSamplePin, isSamplePinHash } from '../services/deneme';
import { denemeStokOnizlemesi, denemeyiStokluBitir, stokluBitirmeDenetimi, type StokluBitirmeGirdisi, type StokluBitirmeSonucu, type UzaktanKayit } from '../services/deneme-stoklu';
import { type BulutKopyasi, uzaktanBitir, uzaktanOnizle } from '../services/deneme-uzaktan';
import { temizBaslat, temizDenetimi, temizOnizleme } from '../services/deneme-temiz';
import { kasaBakim, setKasaBakim } from '../lib/kasa-bakim';
import { kapanisSaatiDegisti, kasaBilgisayariDestekli, kasaBilgisayariGorunumu, kasaBilgisayariniDegistir } from '../lib/kasa-bilgisayari';
import { KASA_BILGISAYARI_OGELERI, type KasaBilgisayariOgesi } from '@shared/kasa-bilgisayari';
import { installedVersion, kapanisGuncellemesi, pendingUpdateRequest, readSabit, readUpdateStatus, UPDATE_CHOICE_KEY, type UpdateChoiceRecord, writeUpdateRequest } from '../lib/surum';
import { pavoEodRunning } from '../okc/providers/pavo';
import { DONUS_NEDENI_EN_COK, surumAdi } from '@shared/surum-donusu';
import { busyNow } from '../lib/mesgul';
import { connectionView, settingsFile, writeEnvEdits } from '../lib/ayar-dosyasi';
import { panelKisiDili } from '../lib/panel-kisi-dili';
import { TEST_PRINT_KEY } from '../lib/yazici';
import { checkConnValue, CONN_GROUPS, connField } from '@shared/baglanti';
import { Effects } from '../lib/effects';
import { bad, body, clockTime, conflict, HttpError, ileti, kurus, notFound, patchFields, patchOf, query, tamBirim } from '../lib/http';
import { ulid } from '../lib/ids';
import { networkInfo } from '../lib/network';
import { auditForViewer, seesCommission } from '../delivery/commission';
import { cloudState } from '../sync/cloud';
import { subeDegisti } from '../sync/sube-degisti';
import { PANEL_ADI } from '@shared/platform-panel';
import { paneldenSimdiAl } from '../sync/baglanti-dagitim';
import { kasadaDuzenlenir, panelMenuKipi, panelUrunleriKasada } from '../sync/panel-menu';
import { panelMagazaUrunu, urunDuzenlemeYeri, urunGorseliYeri } from '@shared/urun-kaynagi';
import { panelGorunumu } from '../sync/platform-sinama';
import { kurulumGorunumu } from '../sync/kurulum-kodu';
import { ladminBagli } from '../sync/acilis-kasa';
import { acilisBagla, acilisDurumu, acilisErtele, acilisGiris, ertelenebilir, ladminGerekli } from '../sync/ladmin-acilis';
import { siteKaraokePrice } from '../sync/laffogato-karaoke';
import { acceptedBranch, branchLocked, reservedPosName } from '../sync/lafmaliyet';
import { assertLinkable, ladminStaff, linkedUsers, STAFF_REF, STAFF_REFRESH_MIN_MS } from '../sync/lafmaliyet-personel';
import { reopenWithSite, type SiteWrite } from '../sync/laffogato-orders';
import { dropSiteSoldOut, enqueueSiteAvailability, enqueueSiteTables, flushSiteOutbox, retireTableCode } from '../sync/site-outbox';
import { generateTableCode, tableQrUrl } from '@shared/table-qr';
import { getLocalSettings, getSettings, KIMLIK_AYARLARI, panelKimligi, PRIVATE_DEFAULTS, PUBLIC_DEFAULTS, setSyncState, slogansizKayit, turetilenAyarlar, updateSettings } from '../lib/settings';
import { CUSTOMER_DISPLAY_THEMES } from '@shared/types';
import { SERVICE_MODE_LABEL, SERVICE_MODES, serviceModeOf } from '@shared/service-mode';
import { uyariMetni } from '@shared/anomali-metni';
import { kapiAcik } from '@shared/profil-ekranlari';
import { ayarIletisiTam, settingLabel } from '@shared/settings-labels';
import { menuOptionGroups, menuProducts } from '../services/bootstrap';
import { lastZNo } from '../services/days';
import { nextZNo, Z_NO_MAX } from '@shared/z-no';
import { readdirSync, statSync } from 'node:fs';
import { resolve } from 'node:path';
import { env } from '../env';
import { hataListesi } from '../lib/hata-kaydi';

export const adminRoutes = new Hono<AppEnv>();

function changed(topic: 'menu' | 'settings' | 'users' | 'tables', kind: string, userId: string, audit?: { action: string; message: string }) {
  const fx = new Effects();
  if (audit) fx.audit(db, { userId, action: audit.action, message: audit.message });
  fx.emit({ topic, kind, byUserId: userId });
  if (topic === 'tables') fx.emit({ topic: 'settings', kind, byUserId: userId });
  fx.flush();
}

// ─── Hata kaydı (HK1) ────────────────────────────────────────────────────────

/**
 * Son 100 hata ve son 24 saatteki sayı (server/lib/hata-kaydi.ts); ayar yetkisiyle. Kayıtta gövde, PIN ve anahtar yok.
 * `kasa`: çalışan programın sürümü (kopyalanan metnin başlığı; ekranınki farklı olabilir)
 */
adminRoutes.get('/hata-kaydi', (c) => {
  requirePermission(c.get('user'), 'ayar.yonet');
  const { version, build, commit } = installedVersion();
  return c.json({ ...hataListesi(100), kasa: { surum: version || null, build, commit } });
});

// ─── Menü ───────────────────────────────────────────────────────────────────

adminRoutes.get('/menu', (c) => {
  const user = c.get('user');
  requirePermission(user, 'menu.yonet');
  return c.json({
    categories: db.select().from(schema.categories).orderBy(asc(schema.categories.sort)).all(),
    products: menuProducts(db, can(user, 'rapor.maliyet')),
    optionGroups: db.select().from(schema.optionGroups).orderBy(asc(schema.optionGroups.sort)).all(),
    optionItems: db.select().from(schema.optionItems).orderBy(asc(schema.optionItems.sort)).all(),
    groupsForSale: menuOptionGroups(db),
    // Asil yönetim panelinden gelmiş ürünün adı ve fiyatı kasada düzenlenir mi (kip `site`: K2 notu b; kayıtta `panel`
    // iken bağlantı kopsa da kilitli, K4b); eski sunucu göndermez, ekran o zaman kilitli sayar
    panelUrunleriKasada: panelUrunleriKasada(),
  });
});

const categoryShape = z.object({
  name: z.string().min(1).max(60),
  color: z.string().regex(/^#[0-9a-fA-F]{6}$/).optional(),
  stationId: z.string().nullish(),
  sort: z.number().int().optional(),
  active: z.boolean().optional(),
  customizable: z.boolean().optional(),
});

/**
 * Kapısı kapalı ürün ve kategori alanı (KP-12; mağaza şubesinde istasyon `mutfak`, günlük porsiyon `porsiyon`): kayıtlı
 * değerden farklı dolu değer 403 `profil_kapali`; kayıtlı değerin aynısı (bütün formu yeniden gönderen kayıt, kafe iken
 * yazılmış değer) yazılmaz, yerinde kalır; boşaltmak serbesttir. Yeni kayıtta kayıtlı değer `null`. Kapı açıksa dokunmaz
 */
function kapaliAlan<T extends object>(input: T, key: keyof T & string, kayitli: unknown, kapi: ProfilKapiAnahtari): void {
  kapaliAlanKurali(input, key, kayitli, () => kasadaAcik(kapi), () => profilKapaliHatasi(kapi));
}

/**
 * `kapaliAlan`'ın kuralı, açıklık ve hata dışarıdan: kapılar (kafeye özel alan mağazada) ve ekler (mağazaya özel alan kafede,
 * KP-13) aynı kuralla. Kayıtlı değerle eşitlik nesnede (nitelik listesi) JSON metniyle
 */
function kapaliAlanKurali<T extends object>(input: T, key: keyof T & string, kayitli: unknown, acik: () => boolean, hata: () => HttpError): void {
  const v = (input as Record<string, unknown>)[key];
  if (v === undefined || acik()) return;
  const k = kayitli ?? null;
  if (v === k || (typeof v === 'object' && v !== null && JSON.stringify(v) === JSON.stringify(k))) {
    delete (input as Record<string, unknown>)[key];
    return;
  }
  if (v !== null) throw hata();
}

adminRoutes.post('/categories', async (c) => {
  const user = c.get('user');
  requirePermission(user, 'menu.yonet');
  const input = await body(c, categoryShape);
  kapaliAlan(input, 'stationId', null, 'mutfak');
  const id = ulid();
  db.insert(schema.categories).values({ id, name: input.name, color: input.color ?? '#245c43', stationId: input.stationId ?? null, sort: input.sort ?? 50, active: input.active ?? true, customizable: input.customizable ?? false }).run();
  changed('menu', 'category.created', user.id, { action: 'menu.category', message: `${user.name} "${input.name}" kategorisini ekledi` });
  return c.json({ id });
});

adminRoutes.patch('/categories/:id', async (c) => {
  const user = c.get('user');
  requirePermission(user, 'menu.yonet');
  const input = await body(c, patchOf(categoryShape));
  const cat = db.select().from(schema.categories).where(eq(schema.categories.id, c.req.param('id'))).get();
  if (!cat) throw notFound('Kategori');
  kapaliAlan(input, 'stationId', cat.stationId, 'mutfak');
  // Siteden gelen kategoride ad ve sıra sitenin; AsilPOS'ta yalnız renk, istasyon ve görünürlük değişir
  const patch = cat.extSource ? { color: input.color, stationId: input.stationId, active: input.active } : input;
  db.update(schema.categories).set(patchFields(patch)).where(eq(schema.categories.id, cat.id)).run();
  changed('menu', 'category.updated', user.id);
  return c.json({ ok: true });
});

const productLocal = z.object({
  categoryId: z.string(),
  name: z.string().min(1).max(80),
  description: z.string().max(300).nullish(),
  price: kurus,
  priceL: kurus.nullish(),
  // Oranlar şube profilinden (KP-6a; shared/vergi.ts): Türkiye'de 0, 10, 20 ("KDV 0, 10 ya da 20 olmalı"); %1 kullanılmaz:
  // köşkün sattığı bütün gıda %10 (laffogato CLAUDE.md "KDV": %1 hiçbir üründe kullanılmaz). Profilde vergi bölümü varsa
  // (Kenya) yalnız profilin oranları (16, 0); Uzaktan'ın ürün komutu da bu uçtan yazılır
  kdvRate: z
    .number()
    .int()
    .superRefine((v, ctx) => {
      const oranlar = etkinVergiOranlari('urun');
      if (!oranlar.includes(v)) ctx.addIssue({ code: 'custom', message: kdvOranHatasi(oranlar) });
    }),
  // Vergi kodu (KP-6b; shared/vergi.ts `vergiYazimi`): yalnız profilinde vergi bölümü olan kasada okunur ve doğrulanır
  // (`urunVergisi`: metin değilse, profilde yoksa ya da oranla çelişirse 400 `vergi_kodu`); kod oranı belirler. Türkiye'de
  // alan biçimi ne olursa olsun yok sayılır, hiçbir şey yazılmaz (bilinmeyen alan gibi)
  taxCode: z.unknown().optional(),
  isService: z.boolean().optional(),
});

/**
 * Ürün yazımının vergi kodu ve oranı: profilin kodlarıyla çelişen istek 400 `vergi_kodu`. Kod yalnız vergi kodlu şubede
 * okunur (metin ya da boş olmalı); Türkiye'de gelen alan hiç okunmaz
 */
function urunVergisi(girdi: { kdvRate?: number; taxCode?: unknown }, p?: ProductRow) {
  const kodlu = etkinVergiKodlari() != null;
  const kod = kodlu ? girdi.taxCode : undefined;
  if (kod != null && (typeof kod !== 'string' || kod.length > 4)) throw bad('Vergi kodu en çok 4 karakterlik metin olmalı', 'vergi_kodu');
  const v = etkinVergiYazimi({ oran: girdi.kdvRate, kod }, p ? { oran: p.kdvRate, kod: p.taxCode } : undefined);
  if (!v.ok) throw bad(v.hata, 'vergi_kodu');
  return v;
}
const productPos = z.object({
  shortName: z.string().max(30).nullish(),
  stationId: z.string().nullish(),
  color: z.string().regex(/^#[0-9a-fA-F]{6}$/).nullish(),
  hidden: z.boolean().optional(),
  favorite: z.boolean().optional(),
  posName: z.string().max(60).nullish(),
  portionsLeft: z.number().int().min(0).max(9999).nullish(),
  barcode: z.string().max(40).nullish(),
  sort: z.number().int().optional(),
  // Kasadaki görsel (uzaktan `urun.gorsel`): yalnız https; küçük kopya yalnız sitenin adresinden çekilir (services/media.ts)
  image: z.string().max(300).regex(/^https:\/\//).nullish(),
});

type ProductRow = typeof schema.products.$inferSelect;

// ─── Mağaza ürün alanları (KP-13) ───────────────────────────────────────────

/**
 * Stok kodu ve grup kodu: saklanan hali `urunKoduYaz` (boşluk atılır, iç boşluklar teke iner, harfler büyür: 'nv-bej-200' ile
 * 'NV-BEJ-200' aynı kod), boş metin alanı boşaltır; sınır çevrilmiş metinde
 */
const urunKodu = (kural: 'stokKoduUzun' | 'grupKoduUzun') =>
  z
    .string()
    .nullish()
    .transform((v) => (v == null ? v : urunKoduYaz(v)))
    .refine((v) => v == null || v.length <= URUN_KODU_EN_COK, { message: `En çok ${URUN_KODU_EN_COK} harf olmalı`, params: { kural } });
const nitelikShape = z.strictObject({ name: z.string().trim().min(1).max(NITELIK_ADI_EN_COK), value: z.string().trim().min(1).max(NITELIK_DEGERI_EN_COK) });
/**
 * Ürünün mağaza alanları (sınırlar shared/urun-alanlari.ts): stok kodu, grup kodu, nitelikler (en çok 8 çift, ad tekil),
 * satış birimi (kararlı kod listesi) ve liste fiyatı (alt birim). Boş nitelik listesi alanı boşaltır. Yalnız mağaza kasasında
 * yazılır (`magazaAlanKapisi`)
 */
const productMagaza = z.object({
  sku: urunKodu('stokKoduUzun'),
  groupCode: urunKodu('grupKoduUzun'),
  attributes: z
    .array(nitelikShape)
    .max(NITELIK_EN_COK)
    .superRefine((l, ctx) => {
      const adlar = l.map((n) => nitelikAnahtari(n.name));
      if (new Set(adlar).size !== adlar.length) ctx.addIssue({ code: 'custom', message: 'Aynı nitelik adı iki kez yazılamaz', params: { kural: 'nitelikTekrar' } });
    })
    .nullish()
    .transform((v) => (v && !v.length ? null : v)),
  // Kod listesi `satisBirimiKurali`'nda: kayıtlı kodun aynısı (yeni sürümün birimi) bu sürümde de geçer
  saleUnit: z.string().max(20).nullish(),
  listPrice: kurus.nullish(),
});
/** Doğrulama hatasında kural alanı (`kural`) yalnız mağaza kasasında: kafe kasasının hata gövdesi alan alan aynı kalır */
const magazaKurali = () => kasadaEkAcik('magazaUrun');
type MagazaGirdisi = { sku?: string | null; groupCode?: string | null; attributes?: UrunNiteligi[] | null; saleUnit?: string | null; listPrice?: number | null };
const MAGAZA_ALANLARI = ['sku', 'groupCode', 'attributes', 'saleUnit', 'listPrice'] as const;

/**
 * Mağaza alanlarının kapısı: mağaza kasasında (profil `isTuru: perakende`) serbest; kafe kasasında yazılamaz ama kayıtlı
 * değerin aynısı geçer (bütün formu yeniden gönderen kayıt; profil mağazadan kafeye dönmüş kasa) ve boşaltmak serbest:
 * KP-12'nin `kapaliAlan` kuralı, ters yönde (403 `profil_kapali`, `ek: magazaUrun`)
 */
function magazaAlanKapisi(m: MagazaGirdisi, p: ProductRow | null): void {
  const kayitli = { sku: p?.sku ?? null, groupCode: p?.groupCode ?? null, attributes: niteliklerOku(p?.attributes), saleUnit: p?.saleUnit ?? null, listPrice: p?.listPrice ?? null };
  for (const k of MAGAZA_ALANLARI) kapaliAlanKurali(m, k, kayitli[k], () => kasadaEkAcik('magazaUrun'), () => profilEkKapaliHatasi('magazaUrun'));
}

/**
 * Satış birimi bu sürümün kod listesinden (`SATIS_BIRIMLERI`). Kayıtlı kodun aynısı geçer ve yazılmaz (KP-12 `kapaliAlan`
 * düzeni): sonraki bir sürümün birimiyle kaydedilmiş ürün, bilinçli dönüşle (§4g) inilen bu derlemede de öbür alanlarıyla
 * kaydedilebilir. Başka bilinmeyen kod 422 `validation`
 */
function satisBirimiKurali(m: MagazaGirdisi, p: ProductRow | null): void {
  const v = m.saleUnit;
  if (v == null || satisBirimiMi(v)) return;
  if (p && v === p.saleUnit) {
    delete m.saleUnit;
    return;
  }
  throw new HttpError(422, `Geçersiz alan: saleUnit (bilinmeyen satış birimi “${v}”; ${SATIS_BIRIMLERI.join(', ')} olmalı)`, 'validation', { kural: 'satisBirimi', deger: v });
}

/**
 * Panelin mağaza ürününde (`r<numara>`, KP-22a) barkod, stok kodu, grup kodu, nitelikler, satış birimi ve liste fiyatı
 * panelindir: menü eşitlemesi onları her çekimde yazar, kasadaki değişiklik sessizce geri alınırdı (409 `synced_field`,
 * `kural: magaza`). Kayıtlı değerin aynısı geçer (bütün formu gönderen kayıt). Kafe kasasında, panelin sayısal kimlikli
 * satış kaleminde ve menü panelden alınmazken (`kasadaDuzenlenir`) alanlar kasanındır
 */
function panelMagazaKilidi(barcode: string | null | undefined, m: MagazaGirdisi, p: ProductRow): void {
  if (!panelMagazaUrunu(p) || kasadaDuzenlenir(p) || !kasadaEkAcik('magazaUrun')) return;
  const yazim = magazaYazimi(m);
  const degisti = (barcode !== undefined && barcode !== p.barcode) || MAGAZA_ALANLARI.some((k) => yazim[k] !== undefined && yazim[k] !== p[k]);
  if (!degisti) return;
  throw new HttpError(409, cevir('tr', 'hata.synced_field.magaza'), 'synced_field', { kural: 'magaza' });
}

/** Mağaza alanlarının ürün tablosuna yazılan hali: gönderilmeyen alan yok, nitelikler JSON metni */
function magazaYazimi(m: MagazaGirdisi): Partial<Pick<ProductRow, (typeof MAGAZA_ALANLARI)[number]>> {
  const out: Partial<Pick<ProductRow, (typeof MAGAZA_ALANLARI)[number]>> = {};
  if (m.sku !== undefined) out.sku = m.sku;
  if (m.groupCode !== undefined) out.groupCode = m.groupCode;
  if (m.attributes !== undefined) out.attributes = niteliklerMetni(m.attributes);
  if (m.saleUnit !== undefined) out.saleUnit = m.saleUnit;
  if (m.listPrice !== undefined) out.listPrice = m.listPrice;
  return out;
}

/**
 * Mağaza kasasında barkod ve stok kodu ürünler arasında tekildir (KP-14'ün okutması tek ürün bulsun). Veritabanında tekil
 * dizin YOK (canlı kafede yinelenen barkod olabilir, göç düşmesin): yazma anında denetlenir, yalnız değişen değer için (eski
 * bir yinelenme ilgisiz kaydı engellemez), ürünün kendisi hariç. Kasada gizli ve şubenin menüsünden kaldırılmış ürün de
 * sayılır (geri gelebilir, okutma onu bulur); silinmiş ürün sayılmaz. Karşılaştırma saklanan haliyle ve dizinle: stok kodu
 * `urunKoduYaz`, barkod `barkodYaz` ile çevrildiği için ikisi de büyük / küçük harf ve boşluk farkı gözetmez ('nv-bej-200'
 * 'NV-BEJ-200'ye takılır). Okutma okunan metni hem barkod hem stok kodu olarak aradığı için çapraz da denetlenir (barkod başka
 * ürünün stok koduyla aynı olamaz) ve GTIN denkleri aynı sayılır (`barkodDenkleri`: UPC-A `036000291452` ile EAN-13
 * `0036000291452`). Kafe kasasında barkod kuralı bugünkü gibi: tekillik yok.
 * 409 `barcode_taken` / `sku_taken`, sahibi `productId`'de; değer, ürünün adı ve yeri (`deger`, `urun`, `yer`) istemcinin çevirisi için;
 * çapraz çakışmada (barkod başka ürünün stok kodu ya da tersi) ayrıca `kural: 'capraz'` (sözlükte `hata.<code>.capraz`)
 */
function magazaTekilligi(t: Tx | DB, alanlar: { barcode?: string | null; sku?: string | null }, selfId: string | null): void {
  if (!kasadaEkAcik('magazaUrun', t)) return;
  const P = schema.products;
  // Okutma (KP-14) okunan metni hem barkod hem stok kodu olarak ve GTIN denkleriyle arar: barkod başka ürünün barkodu ya da
  // stok koduyla, stok kodu başka ürünün stok kodu ya da barkoduyla çakışamaz (inceleme, 11 Ara 2026)
  const kurallar = [
    ['barcode', 'barcode', P.barcode, 'barcode_taken', false],
    ['barcode', 'sku', P.sku, 'barcode_taken', true],
    ['sku', 'sku', P.sku, 'sku_taken', false],
    ['sku', 'barcode', P.barcode, 'sku_taken', true],
  ] as const;
  for (const [alan, karsi, kolon, kod, capraz] of kurallar) {
    const v = alanlar[alan];
    if (!v) continue;
    const degerler = barkodDenkleri(karsi === 'barcode' ? (barkodYaz(v) ?? v) : v);
    // Barkodun karşısındaki stok kodu iç boşluğuyla saklanır ('AB 12'); okutma 'AB 12'yi barkod olarak 'AB12'ye çevirir.
    // Boşluksuz biçimi de karşılaştırılır (dizinsiz tarama, yalnız yazma anında)
    const eslesme =
      alan === 'barcode' && karsi === 'sku' ? or(inArray(kolon, degerler), inArray(sql`replace(${P.sku}, ' ', '')`, degerler)) : inArray(kolon, degerler);
    const o = t
      .select({ id: P.id, name: P.name, hidden: P.hidden, extRemovedAt: P.extRemovedAt })
      .from(P)
      .where(selfId ? and(eslesme, ne(P.id, selfId)) : eslesme)
      .get();
    if (!o) continue;
    // İleti sözlükten (Türkçesi); değer, ürün ve yeri yanıtta da: istemci etkin dilde kurar (`hata.barcode_taken`, çapraz
    // çakışmada `hata.barcode_taken.capraz`)
    const yer = o.extRemovedAt != null ? 'kaldirildi' : o.hidden ? 'gizli' : null;
    const doldurma = { deger: v, urun: o.name, yer: yer ? cevir('tr', `hata.urunYeri.${yer}`) : '' };
    const ileti = capraz ? cevir('tr', `hata.${kod}.capraz`, doldurma) : cevir('tr', `hata.${kod}`, doldurma);
    throw new HttpError(409, ileti, kod, { productId: o.id, deger: v, urun: o.name, ...(yer ? { yer } : {}), ...(capraz ? { kural: 'capraz' } : {}) });
  }
}

/**
 * Liste fiyatı (üstü çizili eski fiyat): kesri olmayan para biriminde tam ana birim (KES'te tam şilin; `tamBirim`) ve
 * mağaza kasasında satış fiyatından küçük olamaz (eşitse ya da boşsa indirim yok). Kural YALNIZ liste fiyatının kendisi
 * değişirken (yeni üründe dolu gelince, düzenlemede kayıtlı değerden farklı gelince) uygulanır; aynı istekte fiyat da
 * değişiyorsa yeni fiyatla, değişmiyorsa kayıtlı fiyatla karşılaştırılır. Satış fiyatını yükselten yazım (bu uç, AsilPOS
 * Uzaktan'ın fiyat komutu, panel ve site eşitlemesi) liste fiyatına bakmaz: satış fiyatı liste fiyatına ulaşınca ya da onu
 * aşınca indirim gösterilmez (`listeFiyatiIndirimli`), kayıt engellenmez. Bu yüzden kural bir veri değişmezi değil, girilen
 * liste fiyatının yazma anındaki denetimidir; aynı anda gelen iki düzenleme de yalnız indirimsiz bir ürün bırakabilir.
 * 422 `list_price_below_price` (tutarlar `listPrice` ve `price` alanında da: istemci etkin dilde kurar)
 */
function listeFiyatiKurali(m: MagazaGirdisi, price: number | undefined, p: ProductRow | null): void {
  tamBirim('hata.tutarAlani.listeFiyati', m.listPrice);
  if (m.listPrice == null || m.listPrice === (p?.listPrice ?? null) || !kasadaEkAcik('magazaUrun')) return;
  const liste = m.listPrice;
  const satis = price ?? p?.price ?? 0;
  if (liste < satis) {
    throw new HttpError(422, cevir('tr', 'hata.list_price_below_price', { liste: tl(liste), satis: tl(satis) }), 'list_price_below_price', { listPrice: liste, price: satis });
  }
}

/** Mağaza kasasında barkodun saklanan hali `barkodYaz` (boşluklar atılır, harfler büyür); boş metin barkodu boşaltır (kafede barkod bugünkü gibi) */
function magazaBarkodu<T extends { barcode?: string | null }>(input: T): void {
  if (typeof input.barcode === 'string' && kasadaEkAcik('magazaUrun')) input.barcode = barkodYaz(input.barcode);
}

/**
 * lafmaliyet adı başka bir ürünün ya da boyun adıyla çakışmasın: lafmaliyet bir günde bir ada bir satır ister ve adı
 * büyük / küçük harf farkı gözetmeden eşleştirir. Aynı adı taşıyan iki yerel ürün tek satırda toplanır (ModPOS'taki
 * gibi), çakışma sayılmaz; siteye bağlı bir kalemin ya da boyun adını almak sayılır.
 */
function assertPosNameFree(self: Pick<ProductRow, 'name' | 'posName' | 'priceL' | 'siteMenuId'> & { id: string | null }) {
  if (!self.posName?.trim()) return;
  const suffix = getSettings().posSizeSuffix;
  // İletideki adlar kasanın yazacağı gibi (büyük harf şubenin ülkesinin kuralıyla); çakışma anahtarı ülkeden bağımsız
  const ulke = kasaProfili().ulke;
  // Siteye bağlı kalem site kimliğiyle ayrılır (gün sonu satırının anahtarı: site kimliği + boy)
  const extOf = (p: Pick<ProductRow, 'siteMenuId'>) => p.siteMenuId || null;
  const rowKey = (p: Pick<ProductRow, 'siteMenuId'>, size: 'M' | 'L' | 'TEK') => `${extOf(p) ?? ''}|${posSlotOf(extOf(p), size) ?? ''}`;
  const mine = posNamesOf(self, suffix, ulke).map((n) => ({ ...n, key: posNameKey(n.name), row: rowKey(self, n.size) }));
  for (const m of mine) {
    const r = reservedPosName(m.name);
    if (!r) continue;
    const own =
      (r.siteId !== null && extOf(self) === r.siteId) ||
      (r.feeProduct && !!self.id && posNameKey(db.select({ posName: schema.products.posName }).from(schema.products).where(eq(schema.products.id, self.id)).get()?.posName ?? '') === m.key);
    if (!own) throw conflict(`"${m.name}" Asil paneli adını kasa kendi satırı için kullanıyor (servis ücreti, platform ücreti ya da ek); başka bir ad yazın`, 'pos_name_reserved');
  }
  const others = db.select().from(schema.products).all().filter((p) => p.id !== self.id);
  for (const o of others) {
    for (const n of posNamesOf(o, suffix, ulke)) {
      const hit = mine.find((m) => m.key === posNameKey(n.name) && m.row !== rowKey(o, n.size));
      if (hit) throw conflict(`"${hit.name}" Asil paneli adı ${o.name}${n.size === 'TEK' ? '' : ` (${n.size})`} ürününde kullanılıyor; başka bir ad yazın`, 'pos_name_taken');
    }
  }
}

// ─── Seçenek grubu ↔ ürün bağı ──────────────────────────────────────────────

/** Bir ürüne bağlanabilecek en çok grup (çekmecedeki çipler; gruptan bağlarken de aşılmaz) */
const MAX_PRODUCT_GROUPS = 12;
const groupIdsShape = z.array(z.string()).max(MAX_PRODUCT_GROUPS);

/** Bağ değişikliğinin denetim metninde en çok bu kadar ad yazılır; tam liste `data`da */
const nameList = (names: string[], max = 10) => (names.length > max ? `${names.slice(0, max).join(', ')} ve ${names.length - max} tane daha` : names.join(', '));

function linkSummary(added: string[], removed: string[]) {
  return [added.length ? `eklenen ${nameList(added)}` : '', removed.length ? `çıkarılan ${nameList(removed)}` : ''].filter(Boolean).join('; ');
}

/**
 * Gönderilen kimlikler yazmadan önce denetlenir (sitedeki Satışta isteğinden de önce): aynısı iki kez 409, olmayanı
 * 422. Veritabanı kısıtına bırakılmaz; kayıtların adı denetim metni için döner.
 */
function knownIds(table: typeof schema.optionGroups | typeof schema.products, ids: string[], what: string) {
  if (new Set(ids).size !== ids.length) throw conflict(`Aynı ${what} iki kez gönderildi`, 'duplicate');
  const names = new Map(db.select({ id: table.id, name: table.name }).from(table).all().map((r) => [r.id, r.name]));
  if (ids.some((id) => !names.has(id))) throw new HttpError(422, `Gönderilen ${what} bulunamadı (silinmiş olabilir); ekranı yenileyip yeniden deneyin`, 'invalid_reference');
  return names;
}

/** Ürünün grupları gönderilen sırayla yazılır; üyelik değiştiyse denetim kaydı (aynı işlemde) */
function writeProductGroups(t: Tx, fx: Effects, user: AuthUser, product: { id: string; name: string }, groupIds: string[], names: Map<string, string>) {
  const before = t.select({ groupId: schema.productOptionGroups.groupId }).from(schema.productOptionGroups).where(eq(schema.productOptionGroups.productId, product.id)).orderBy(asc(schema.productOptionGroups.sort)).all().map((l) => l.groupId);
  if (before.join('|') === groupIds.join('|')) return;
  t.delete(schema.productOptionGroups).where(eq(schema.productOptionGroups.productId, product.id)).run();
  groupIds.forEach((groupId, i) => t.insert(schema.productOptionGroups).values({ productId: product.id, groupId, sort: i }).run());
  const added = groupIds.filter((g) => !before.includes(g)).map((g) => names.get(g) ?? g);
  const removed = before.filter((g) => !groupIds.includes(g)).map((g) => names.get(g) ?? g);
  if (!added.length && !removed.length) return; // yalnız sıra değişti
  fx.audit(t, { userId: user.id, action: 'menu.product_groups', entity: 'product', entityId: product.id, message: `${user.name} ${product.name} ürününün seçenek grupları: ${linkSummary(added, removed)}`, data: { added, removed } });
}

/**
 * Grubun bağlı olduğu ürünler: listede olmayanın bağı kalkar, yeni bağ ürünün öteki gruplarının sonuna eklenir,
 * kalanların sırası değişmez. Üyelik değiştiyse denetim kaydı (aynı işlemde)
 */
function writeGroupProducts(t: Tx, fx: Effects, user: AuthUser, group: { id: string; name: string }, productIds: string[], names: Map<string, string>) {
  const links = t.select().from(schema.productOptionGroups).all();
  const before = links.filter((l) => l.groupId === group.id).map((l) => l.productId);
  const added = productIds.filter((p) => !before.includes(p));
  const removed = before.filter((p) => !productIds.includes(p));
  if (!added.length && !removed.length) return;
  for (const productId of removed) t.delete(schema.productOptionGroups).where(and(eq(schema.productOptionGroups.productId, productId), eq(schema.productOptionGroups.groupId, group.id))).run();
  for (const productId of added) {
    const own = links.filter((l) => l.productId === productId);
    if (own.length >= MAX_PRODUCT_GROUPS) throw conflict(`${names.get(productId)} ürününde en çok ${MAX_PRODUCT_GROUPS} seçenek grubu olabilir`, 'too_many_groups');
    t.insert(schema.productOptionGroups).values({ productId, groupId: group.id, sort: Math.max(-1, ...own.map((l) => l.sort)) + 1 }).run();
  }
  const addedNames = added.map((p) => names.get(p) ?? p);
  const removedNames = removed.map((p) => names.get(p) ?? p);
  fx.audit(t, { userId: user.id, action: 'menu.product_groups', entity: 'option_group', entityId: group.id, message: `${user.name} ${group.name} grubunun ürünleri: ${linkSummary(addedNames, removedNames)}`, data: { added: addedNames, removed: removedNames } });
}

adminRoutes.post('/products', async (c) => {
  const user = c.get('user');
  requirePermission(user, 'menu.yonet');
  // Seçenek grupları ürünle aynı istekte ve aynı işlemde: ikinci istek düşüp ürün grupsuz kalmasın
  const { groupIds, sku, groupCode, attributes, saleUnit, listPrice, taxCode, ...input } = await body(c, productLocal.merge(productPos).merge(productMagaza).extend({ groupIds: groupIdsShape.optional() }), magazaKurali);
  tamBirim('hata.tutarAlani.urunFiyati', input.price, input.priceL);
  // Vergi kodu (KP-6b): profilde vergi yoksa yazılmaz (`kod` boş), varsa gelen kod ya da orandan çözülen kod
  const vergi = urunVergisi({ kdvRate: input.kdvRate, taxCode });
  // Mağaza şubesinde seçenek grubu, istasyon ve günlük porsiyon sayacı yok (KP-12): dolu gelirse 403 `profil_kapali`
  if (groupIds?.length) profilKapisi('secenek');
  kapaliAlan(input, 'portionsLeft', null, 'porsiyon');
  kapaliAlan(input, 'stationId', null, 'mutfak');
  // Mağaza alanları (KP-13) yalnız mağaza kasasında; orada barkod ve stok kodu tekil, liste fiyatı satış fiyatından küçük değil
  const magaza: MagazaGirdisi = { sku, groupCode, attributes, saleUnit, listPrice };
  magazaAlanKapisi(magaza, null);
  satisBirimiKurali(magaza, null);
  magazaBarkodu(input);
  listeFiyatiKurali(magaza, input.price, null);
  magazaTekilligi(db, { barcode: input.barcode, sku: magaza.sku }, null);
  if (!db.select().from(schema.categories).where(eq(schema.categories.id, input.categoryId)).get()) throw notFound('Kategori');
  assertPosNameFree({ id: null, name: input.name, posName: input.posName ?? null, priceL: input.priceL ?? null, siteMenuId: null });
  const groupNames = groupIds ? knownIds(schema.optionGroups, groupIds, 'seçenek grubu') : null;
  const id = ulid();
  const fx = new Effects();
  tx((t) => {
    magazaTekilligi(t, { barcode: input.barcode, sku: magaza.sku }, null);
    t.insert(schema.products)
      .values({ id, ...input, ...(vergi.kod ? { taxCode: vergi.kod } : {}), ...magazaYazimi(magaza), priceL: input.priceL ?? null, isService: input.isService ?? false, active: true })
      .run();
    fx.audit(t, { userId: user.id, action: 'menu.product', entity: 'product', entityId: id, message: `${user.name} yerel ürün ekledi: ${input.name}` });
    if (groupIds && groupNames) writeProductGroups(t, fx, user, { id, name: input.name }, groupIds, groupNames);
  });
  fx.emit({ topic: 'menu', kind: 'product.created', byUserId: user.id }).flush();
  return c.json({ id });
});

adminRoutes.patch('/products/:id', async (c) => {
  const user = c.get('user');
  requirePermission(user, 'menu.yonet');
  const p = db.select().from(schema.products).where(eq(schema.products.id, c.req.param('id'))).get();
  if (!p) throw notFound('Ürün');
  // groupIds gönderilmezse bağlar değişmez; gönderilirse ürün alanlarıyla aynı işlemde yazılır
  const { groupIds, sku, groupCode, attributes, saleUnit, listPrice, taxCode, ...input } = await body(
    c,
    patchOf(productLocal).merge(patchOf(productPos)).merge(patchOf(productMagaza)).extend({ groupIds: groupIdsShape.optional() }),
    magazaKurali,
  );
  tamBirim('hata.tutarAlani.urunFiyati', input.price, input.priceL);
  // Vergi kodu (KP-6b): yalnız kod gelirse oran koddan; yalnız oran gelirse kod orandan (eski kod o oranda geçerliyse kalır).
  // Türkiye'de kod yok sayılır
  const vergi = urunVergisi({ kdvRate: input.kdvRate, taxCode }, p);
  const vergiKodlu = etkinVergiKodlari() != null && taxCode != null;
  if (vergi.oran !== undefined) input.kdvRate = vergi.oran;
  const yeniKod = vergi.kod !== undefined && vergi.kod !== p.taxCode ? vergi.kod : undefined;
  if (groupIds?.length) profilKapisi('secenek');
  kapaliAlan(input, 'portionsLeft', p.portionsLeft, 'porsiyon');
  kapaliAlan(input, 'stationId', p.stationId, 'mutfak');
  // Mağaza alanları (KP-13) kasa alanıdır; yalnız panelin mağaza ürününde panelindir (KP-22a), orada değişmez
  const magaza: MagazaGirdisi = { sku, groupCode, attributes, saleUnit, listPrice };
  magazaAlanKapisi(magaza, p);
  satisBirimiKurali(magaza, p);
  magazaBarkodu(input);
  panelMagazaKilidi(input.barcode, magaza, p);
  listeFiyatiKurali(magaza, input.price, p);
  // Tekillik yalnız değişen değer için: kayıtlı değeri yeniden gönderen form eski bir yinelenmeye takılmaz
  const tekil = { barcode: input.barcode !== undefined && input.barcode !== p.barcode ? input.barcode : undefined, sku: magaza.sku !== undefined && magaza.sku !== p.sku ? magaza.sku : undefined };
  magazaTekilligi(db, tekil, p.id);
  const groupNames = groupIds ? knownIds(schema.optionGroups, groupIds, 'seçenek grubu') : null;
  // Bilinmeyen istasyon yazılmaz (uzaktan `urun.duzenle` istasyonu da bu uçtan): genel yabancı anahtar iletisi yerine adıyla
  if (input.stationId && !db.select({ id: schema.stations.id }).from(schema.stations).where(eq(schema.stations.id, input.stationId)).get()) {
    throw new HttpError(422, 'Hazırlık yeri (istasyon) kasada yok; ekranı yenileyip yeniden deneyin', 'invalid_reference');
  }
  // Ürünü kasa yönetmiyorsa (siteden ya da Asil yönetim panelinden geliyor) sahibinin alanları kasada değişmez: sonraki
  // eşitleme kasadaki değişikliği sessizce ezerdi. Kasa alanları (istasyon, kısa ad, renk, Gizle, porsiyon) serbest. Panelden
  // gelmiş ürün kip `site` iken (panel şubeyi siteye aldı) kasada düzenlenir: artık hiçbir eşitleme onu yazmaz (K2 notu b)
  const synced = !kasadaDuzenlenir(p);
  const panelden = synced && p.extSource === 'panel';
  if (synced && (input.name !== undefined || input.price !== undefined || input.priceL !== undefined || input.kdvRate !== undefined || vergiKodlu || input.categoryId !== undefined)) {
    // Nerede düzenleneceği kipe ve ürünün kaynağına göre (shared/urun-kaynagi.ts): siteden gelen ürün laffogato.net'in
    // panelinde, panel de menüyü veriyorsa (karma) Asil yönetim panelinde (Ürünler) de; panelden gelen yalnız Asil yönetim panelinde
    throw conflict(`Bu ürün ${panelden ? 'Asil yönetim panelinden' : 'siteden'} geliyor: ad, fiyat, boy, KDV ve kategori ${urunDuzenlemeYeri(p.extSource, panelMenuKipi())} değişir. AsilPOS'ta yalnız kasa alanları düzenlenir`, 'synced_field');
  }
  // Hizmet işareti de panelin (menü ucunun `service` alanı): kasadaki değişikliği sonraki eşitleme geri alırdı
  if (panelden && input.isService !== undefined && input.isService !== p.isService) {
    throw conflict('Bu ürün Asil yönetim panelinden geliyor: hizmet ürünü olup olmadığı Asil yönetim panelinde değişir', 'synced_field');
  }
  // Görsel de sitenin: menü eşitlemesi siteden gelen ürünün görselini her seferinde yeniden yazar, kasada verilen görsel
  // (uzaktan `urun.gorsel`) "Uygulandı" deyip sonraki eşitlemede siliniyordu. Yönetim ekranı görsel göndermez (inceleme,
  // 23 Kas 2026). Asil yönetim panelinden gelen ürünün görseli de panelindir
  if (synced && input.image !== undefined) {
    throw conflict(
      panelden
        ? `Bu ürünün görseli Asil yönetim panelinden gelir: ${urunGorseliYeri(p.extSource)} değiştirin. Kasada görsel yalnız kasada açılan ürüne verilir`
        : `Bu ürünün görseli siteden gelir: ${urunGorseliYeri(p.extSource)} değiştirin. Kasada görsel yalnız sitede olmayan ürüne verilir`,
      'synced_field',
    );
  }
  const suffix = getSettings().posSizeSuffix;
  // Ad değişince panelin (lafmaliyet) satış satırı korunur: yerel ürünün satırı adla eşleşir, lafmaliyet adı boşken ad
  // büyük harfle gider; "Karaoke saati" → "Karaoke 1 saat" paneldeki reçete eşleşmesini koparırdı ("eşleşmeyen ürün").
  // lafmaliyet adı boşsa eski etkin adla sabitlenir (ürün yazımıyla aynı işlemde, denetim kaydında); doluysa ya da istek
  // yenisini veriyorsa dokunulmaz. L boyu eklenip kaldırılınca satır adı boy ekiyle kaçınılmaz olarak değişir (Uzaktan
  // penceresi kaydetmeden önce söyler)
  // Sabitlenen ad kasanın o ana dek yazdığıyla aynı: büyük harf şubenin ülkesinin kuralıyla (Kenya'da "PILLOW")
  const ulke = kasaProfili().ulke;
  const keptPosName = !synced && input.name !== undefined && input.name !== p.name && !p.posName?.trim() && !input.posName?.trim() ? basePosName(p, suffix, ulke) : null;
  if (keptPosName) input.posName = keptPosName;
  // Yalnız lafmaliyet adı değişiyorsa denetlenir: eski bir çakışma istasyon ya da renk kaydını engellemesin
  const next = { ...p, name: input.name ?? p.name, priceL: input.priceL !== undefined ? input.priceL : p.priceL, posName: input.posName !== undefined ? input.posName : p.posName };
  const namesOf = (x: typeof next) => posNamesOf(x, suffix, ulke).map((n) => `${n.size}:${posNameKey(n.name)}`).join('|');
  if (namesOf(next) !== namesOf(p)) assertPosNameFree(next);
  const patch = { ...Object.fromEntries(Object.entries(input).filter(([, v]) => v !== undefined)), ...(yeniKod ? { taxCode: yeniKod } : {}), ...magazaYazimi(magaza) };
  // Porsiyon doldurulunca (sayaç 0'dan yukarı) ürün satışa açılır. Kapalı ve siteye bağlıysa önce sitede (yalnız
  // yerelde açılan ürünü sitenin sonraki senkronu yeniden kapatırdı); site kabul etmezse 502 ve hiçbir alan kaydedilmez.
  // Sayaç bitmemişken yapılan kayıt (istasyon, renk, aynı sayaç) Satışta bilgisine dokunmaz: sitenin ya da kasiyerin
  // Tükendi'si yerinde kalır, siteye istek gitmez. Şubenin menüsünden kaldırılan ürünün (K8) yalnız sayacı yazılır:
  // satışa açılmaz, siteye "Satışa aç" gitmez
  const refill = p.portionsLeft === 0 && input.portionsLeft != null && input.portionsLeft > 0 && p.extRemovedAt == null;
  if (refill) Object.assign(patch, { active: true, soldOutBy: null });
  const save = (site: SiteWrite | null) => {
    const fx = new Effects();
    tx((t) => {
      magazaTekilligi(t, tekil, p.id);
      t.update(schema.products).set({ ...patch, updatedAt: Date.now() }).where(eq(schema.products.id, p.id)).run();
      if (groupIds && groupNames) writeProductGroups(t, fx, user, { id: p.id, name: input.name ?? p.name }, groupIds, groupNames);
      auditProductEdit(t, fx, user, p, { ...input, listPrice: magaza.listPrice, ...(yeniKod ? { taxCode: yeniKod } : {}) }, keptPosName);
      if (site) {
        // İnternet yokken ürün kasada açılır, sitenin yazımı giden kutusunda bekler (aynı ürünün bekleyeninin yerini alır)
        if (site === 'kuyrukta') enqueueSiteAvailability(t, p, true, user.name);
        else dropSiteSoldOut(t, p.siteMenuId);
        fx.audit(t, {
          userId: user.id,
          action: 'product.available',
          entity: 'product',
          entityId: p.id,
          message: `${user.name}: ${p.name} porsiyonu dolduruldu (${input.portionsLeft}), satışa açıldı${site === 'guncellendi' ? ' (site ve uygulama da güncellendi)' : site === 'kuyrukta' ? ' (site: kuyrukta, internet gelince gider)' : ''}`,
        });
      }
    });
    // Olay işlem bittikten sonra (AGENTS kural 5): ekranlar yeni fiyatı ve adı denetim kaydıyla birlikte görür
    fx.emit({ topic: 'menu', kind: site ? 'product.available' : 'product.updated', byUserId: user.id }).flush();
    return site;
  };
  const site = refill && !p.active ? await reopenWithSite(p, user.name, save) : save(null);
  return c.json({ ok: true, ...(site ? { site } : {}) });
});

/**
 * Kasa ürününün ad, kategori, fiyat ve KDV değişikliği denetim kaydına, ürün yazımıyla aynı işlemde (AGENTS kural 4 ve 5;
 * yazım düşerse kayıt da yok): fiyat eski → yeni, L boyu dahil ("Karaoke saati fiyatını değiştirdi: ₺400,00 → ₺450,00").
 * Fiyat ya da KDV değiştiyse `menu.price`, yalnız ad ya da kategori değiştiyse `menu.product`. Siteden gelen ürünün bu
 * alanları kasada değişmez (409 `synced_field`; siteden ya da Asil yönetim panelinden gelen fiyat "menü senkronu" kaydıyla). Uzaktan'dan gelende kişi
 * "Uzaktan (e-posta)" (remoteActor). Kayıt yeni fiyatı adisyona taşımaz: açık adisyondaki kalem eklendiği fiyatla kalır
 */
function auditProductEdit(
  t: Tx,
  fx: Effects,
  user: AuthUser,
  p: ProductRow,
  input: { name?: string; categoryId?: string; price?: number; priceL?: number | null; kdvRate?: number; taxCode?: string; stationId?: string | null; listPrice?: number | null },
  keptPosName: string | null,
) {
  const nextL = input.priceL !== undefined ? (input.priceL ?? null) : p.priceL;
  // Liste fiyatı (mağaza, KP-13) fiyat değişikliği gibi: eski → yeni, `menu.price`
  const nextList = input.listPrice !== undefined ? (input.listPrice ?? null) : p.listPrice;
  const listChanged = nextList !== p.listPrice;
  const price = input.price !== undefined && input.price !== p.price ? input.price : null;
  const sizeL = nextL !== p.priceL;
  const kdv = input.kdvRate !== undefined && input.kdvRate !== p.kdvRate ? input.kdvRate : null;
  // Vergi kodu (KP-6b; yalnız vergi kodlu şubede): fiyat değişikliği gibi `menu.price`, eski → yeni
  const kod = input.taxCode !== undefined && input.taxCode !== p.taxCode ? input.taxCode : null;
  const name = input.name !== undefined && input.name !== p.name ? input.name : null;
  const categoryId = input.categoryId !== undefined && input.categoryId !== p.categoryId ? input.categoryId : null;
  // Sipariş fişinin yeri (0.42.0): yalnız değişince; uzaktan "Fişin yerini eşitle" de bu uçtan, kayıtta eski → yeni
  const station = input.stationId !== undefined && (input.stationId ?? null) !== p.stationId;
  const nextStation = station ? (input.stationId ?? null) : p.stationId;
  if (price === null && !sizeL && kdv === null && kod === null && name === null && categoryId === null && !station && !listChanged) return;
  const sized = p.priceL != null || nextL != null;
  const money = (k: number | null) => (k == null ? 'yok' : tl(k));
  const catName = (id: string) => t.select({ name: schema.categories.name }).from(schema.categories).where(eq(schema.categories.id, id)).get()?.name ?? 'bilinmeyen kategori';
  const stationName = (id: string | null) => (id == null ? 'kategorinin yeri' : `“${t.select({ name: schema.stations.name }).from(schema.stations).where(eq(schema.stations.id, id)).get()?.name ?? 'bilinmeyen istasyon'}”`);
  const prices = [price !== null && `${sized ? 'M ' : ''}${tl(p.price)} → ${tl(price)}`, sizeL && `L ${money(p.priceL)} → ${money(nextL)}`].filter((x): x is string => !!x);
  if (listChanged) prices.push(`liste fiyatı ${money(p.listPrice)} → ${money(nextList)}`);
  const others = [
    kdv !== null && `KDV %${p.kdvRate} → %${kdv}`,
    kod !== null && `vergi kodu ${p.taxCode ?? 'yok'} → ${kod}`,
    name !== null && `ad “${p.name}” → “${name}”`,
    categoryId !== null && `kategori ${catName(p.categoryId)} → ${catName(categoryId)}`,
    keptPosName !== null && `panel satış adı korundu: ${keptPosName}`,
    station && `sipariş fişinin yeri ${stationName(p.stationId)} → ${stationName(nextStation)}`,
  ].filter((x): x is string => !!x);
  const verb = price === null && !sizeL && listChanged ? 'liste fiyatını değiştirdi' : prices.length ? 'fiyatını değiştirdi' : kdv !== null ? 'KDV oranını değiştirdi' : kod !== null ? 'vergi kodunu değiştirdi' : 'ürününü düzenledi';
  const from: Record<string, unknown> = {};
  const to: Record<string, unknown> = {};
  if (price !== null) [from.price, to.price] = [p.price, price];
  if (sizeL) [from.priceL, to.priceL] = [p.priceL, nextL];
  if (kdv !== null) [from.kdvRate, to.kdvRate] = [p.kdvRate, kdv];
  if (kod !== null) [from.taxCode, to.taxCode] = [p.taxCode, kod];
  if (name !== null) [from.name, to.name] = [p.name, name];
  if (categoryId !== null) [from.categoryId, to.categoryId] = [p.categoryId, categoryId];
  if (keptPosName !== null) [from.posName, to.posName] = [p.posName, keptPosName];
  if (station) [from.stationId, to.stationId] = [p.stationId, nextStation];
  if (listChanged) [from.listPrice, to.listPrice] = [p.listPrice, nextList];
  fx.audit(t, {
    userId: user.id,
    action: prices.length || kdv !== null || kod !== null ? 'menu.price' : 'menu.product',
    entity: 'product',
    entityId: p.id,
    message: `${user.name} ${p.name} ${verb}: ${[...prices, ...others].join('; ')}`,
    data: { from, to },
  });
}

/**
 * Yerel ürünü kaldırır: hiç satılmadıysa siler, satıldıysa gizler ve satışa kapatır (geçmiş raporlar bozulmasın). Uzaktan'dan
 * (`urun.kaldir`) hiç silmez: satılmamış ürün de gizlenip satışa kapanır, Uzaktan'da Kasada gizli › Geri koy ile geri gelir
 * (yanlış dokunuş telefondan geri alınabilsin). Yazım ve denetim kaydı tek işlemde, olay sonra
 */
adminRoutes.delete('/products/:id', (c) => {
  const user = c.get('user');
  requirePermission(user, 'menu.yonet');
  const p = db.select().from(schema.products).where(eq(schema.products.id, c.req.param('id'))).get();
  if (!p) throw notFound('Ürün');
  if (!kasadaDuzenlenir(p)) {
    throw conflict(
      `${p.extSource === 'panel' ? 'Asil yönetim panelinden' : 'Siteden'} gelen ürün ${urunGorseliYeri(p.extSource)} kaldırılır; AsilPOS'ta "Gizle" kullanın`,
      'synced_field',
    );
  }
  const remote = user.id === 'uzaktan';
  const fx = new Effects();
  const hidden = tx((t) => {
    const sold = t.select({ n: sql<number>`count(*)` }).from(schema.orderItems).where(eq(schema.orderItems.productId, p.id)).get();
    // Stok hareketi olan ürün de (mağaza kasası, KP-16a; kafede tablo boş) silinmez, gizlenir: defter ürüne bağlı
    const keep = (sold?.n ?? 0) > 0 || remote || stokHareketiVar(t, p.id);
    if (keep) t.update(schema.products).set({ hidden: true, active: false, updatedAt: Date.now() }).where(eq(schema.products.id, p.id)).run();
    else t.delete(schema.products).where(eq(schema.products.id, p.id)).run();
    fx.audit(t, {
      userId: user.id,
      action: 'menu.product_delete',
      entity: 'product',
      entityId: p.id,
      message: `${user.name} ${p.name} ürününü kaldırdı${keep ? ': satıştan çıktı, kasada gizli (geçmiş satışlar ve raporlar değişmez)' : ': hiç satılmamıştı, silindi'}`,
    });
    return keep;
  });
  fx.emit({ topic: 'menu', kind: 'product.deleted', byUserId: user.id }).flush();
  return c.json({ ok: true, deleted: !hidden });
});

adminRoutes.put('/products/:id/groups', async (c) => {
  const user = c.get('user');
  requirePermission(user, 'menu.yonet');
  // Geriye uyum: yeni istemci groupIds'i ürünün POST / PATCH gövdesinde gönderir (tek işlem)
  const { groupIds } = await body(c, z.object({ groupIds: groupIdsShape }));
  const p = db.select({ id: schema.products.id, name: schema.products.name }).from(schema.products).where(eq(schema.products.id, c.req.param('id'))).get();
  if (!p) throw new HttpError(422, 'Ürün bulunamadı (silinmiş olabilir); ekranı yenileyip yeniden deneyin', 'invalid_reference');
  const names = knownIds(schema.optionGroups, groupIds, 'seçenek grubu');
  const fx = new Effects();
  tx((t) => writeProductGroups(t, fx, user, p, groupIds, names));
  fx.emit({ topic: 'menu', kind: 'product.groups', byUserId: user.id }).flush();
  return c.json({ ok: true });
});

const groupShape = z.object({ name: z.string().min(1).max(40), kind: z.enum(['single', 'multi', 'counter']), required: z.boolean().default(false), maxSelect: z.number().int().min(1).max(10).default(1), sort: z.number().int().default(50), active: z.boolean().default(true) });
const itemShape = z.object({ name: z.string().min(1).max(40), price: kurus.default(0), isDefault: z.boolean().default(false), maxQty: z.number().int().min(1).max(9).default(1), sort: z.number().int().default(0), active: z.boolean().default(true) });
/** Gruba bağlı ürünler (Seçenekler'deki düzenleyici); gönderilmezse bağlar değişmez */
const productIdsShape = z.array(z.string()).max(500);

type PricedItem = { id: string; name: string; price: number; active: boolean; isDefault: boolean };
type GroupKind = 'single' | 'multi' | 'counter';

/** Tek seçimlik grubun etkin varsayılanı: kasa satışında seçeneksiz gelen gruba sunucu bunu yazar (`resolveOptions`) */
const effectiveDefault = (kind: GroupKind, items: PricedItem[]) => (kind === 'single' ? (items.find((i) => i.isDefault) ?? null) : null);

/**
 * Seçenek ek fiyatı denetim kaydına yazılır (AGENTS kural 4): eski → yeni fiyat, eklenen ve kaldırılan seçenek, ve
 * tek seçimlik grubun etkin varsayılanı ücretli bir seçenekten ya da ücretli bir seçeneğe geçtiyse (seçeneksiz kasa
 * satışının tutarı değişir: "varsayılan Cam → Karton +₺5,00"). Etkin varsayılan grubun açıklığına bağlıdır: kapalı
 * grup kasada yoktur, varsayılanı yazılmaz. Ücretli varsayılanlı grubu kapatmak "grup kapatıldı; varsayılan Karton
 * +₺5,00 → yok", açmak tersini yazar. Yalnız ad, adet sınırı, ücretsizden ücretsize varsayılan ya da ücretsiz
 * varsayılanlı grubun açılıp kapanması kayıt yazmaz.
 */
function auditOptionPrices(
  t: Tx,
  fx: Effects,
  user: AuthUser,
  group: { id: string; name: string },
  before: PricedItem[],
  after: PricedItem[],
  { created = false, kinds, active }: { created?: boolean; kinds?: { from: GroupKind; to: GroupKind }; active?: { from: boolean; to: boolean } } = {},
) {
  const was = before.filter((i) => i.active);
  const now = after.filter((i) => i.active);
  const changes = now.flatMap((a) => {
    const b = was.find((x) => x.id === a.id);
    return b && b.price !== a.price ? [{ id: a.id, name: a.name, from: b.price, to: a.price }] : [];
  });
  const added = now.filter((a) => !was.some((b) => b.id === a.id)).map(({ id, name, price }) => ({ id, name, price }));
  const removed = was.filter((b) => !now.some((a) => a.id === b.id)).map(({ id, name, price }) => ({ id, name, price }));
  const d0 = kinds && (active?.from ?? true) ? effectiveDefault(kinds.from, was) : null;
  const d1 = kinds && (active?.to ?? true) ? effectiveDefault(kinds.to, now) : null;
  const toggled = active && active.from !== active.to ? active.to : null;
  const defaultChange =
    d0?.id !== d1?.id && ((d0?.price ?? 0) > 0 || (d1?.price ?? 0) > 0)
      ? { from: d0 && { name: d0.name, price: d0.price }, to: d1 && { name: d1.name, price: d1.price } }
      : null;
  if (!changes.length && !added.length && !removed.length && !defaultChange) return;
  const priced = (i: { name: string; price: number }) => (i.price ? `${i.name} +${tl(i.price)}` : i.name);
  const parts = [
    toggled === null ? '' : toggled ? 'grup açıldı' : 'grup kapatıldı',
    ...changes.map((ch) => `${ch.name} ${tl(ch.from)} → ${tl(ch.to)}`),
    added.length ? `eklenen ${added.map(priced).join(', ')}` : '',
    removed.length ? `kaldırılan ${removed.map((i) => i.name).join(', ')}` : '',
    defaultChange ? `varsayılan ${defaultChange.from ? priced(defaultChange.from) : 'yok'} → ${defaultChange.to ? priced(defaultChange.to) : 'yok'}` : '',
  ].filter(Boolean);
  fx.audit(t, {
    userId: user.id,
    action: 'menu.option_price',
    entity: 'option_group',
    entityId: group.id,
    message: created ? `${user.name} "${group.name}" seçenek grubunu ekledi: ${parts.join('; ')}` : `${user.name} ${group.name} seçeneklerini değiştirdi: ${parts.join('; ')}`,
    data: { changes, added, removed, ...(defaultChange ? { defaultChange } : {}), ...(toggled === null ? {} : { groupActive: toggled }) },
  });
}

adminRoutes.post('/option-groups', async (c) => {
  const user = c.get('user');
  requirePermission(user, 'menu.yonet');
  const input = await body(c, groupShape.extend({ items: z.array(itemShape).max(30).default([]), productIds: productIdsShape.optional() }));
  tamBirim('hata.tutarAlani.secenekFiyati', ...input.items.map((i) => i.price));
  const productNames = input.productIds ? knownIds(schema.products, input.productIds, 'ürün') : null;
  const id = ulid();
  const fx = new Effects();
  tx((t) => {
    t.insert(schema.optionGroups).values({ id, name: input.name, kind: input.kind, required: input.required, maxSelect: input.maxSelect, sort: input.sort, active: input.active }).run();
    const after = input.items.map((it, i) => {
      const row = { id: ulid(), groupId: id, ...it, sort: it.sort || i };
      t.insert(schema.optionItems).values(row).run();
      return row;
    });
    auditOptionPrices(t, fx, user, { id, name: input.name }, [], after, { created: true });
    if (input.productIds && productNames) writeGroupProducts(t, fx, user, { id, name: input.name }, input.productIds, productNames);
  });
  fx.emit({ topic: 'menu', kind: 'group.created', byUserId: user.id }).flush();
  return c.json({ id });
});

adminRoutes.put('/option-groups/:id', async (c) => {
  const user = c.get('user');
  requirePermission(user, 'menu.yonet');
  const g = db.select().from(schema.optionGroups).where(eq(schema.optionGroups.id, c.req.param('id'))).get();
  if (!g) throw notFound('Seçenek grubu');
  if (g.extSource) throw conflict('Süt, şurup ve shot sitenin sabit listesinden gelir, site koduyla değişir; kasaya özel seçenek için yerel grup ekleyin', 'site_group');
  const input = await body(c, groupShape.extend({ items: z.array(itemShape.extend({ id: z.string().optional() })).max(30), productIds: productIdsShape.optional() }));
  tamBirim('hata.tutarAlani.secenekFiyati', ...input.items.map((i) => i.price));
  const productNames = input.productIds ? knownIds(schema.products, input.productIds, 'ürün') : null;
  const fx = new Effects();
  tx((t) => {
    t.update(schema.optionGroups).set({ name: input.name, kind: input.kind, required: input.required, maxSelect: input.maxSelect, sort: input.sort, active: input.active }).where(eq(schema.optionGroups.id, g.id)).run();
    const existing = t.select().from(schema.optionItems).where(eq(schema.optionItems.groupId, g.id)).orderBy(asc(schema.optionItems.sort)).all();
    const keep = new Set<string>();
    const after: PricedItem[] = [];
    input.items.forEach((it, i) => {
      const { id, ...rest } = it;
      if (id && existing.some((e) => e.id === id)) {
        keep.add(id);
        t.update(schema.optionItems).set({ ...rest, sort: i }).where(eq(schema.optionItems.id, id)).run();
        after.push({ id, ...rest });
      } else {
        const row = { id: ulid(), groupId: g.id, ...rest, sort: i };
        t.insert(schema.optionItems).values(row).run();
        after.push(row);
      }
    });
    for (const e of existing) if (!keep.has(e.id)) t.update(schema.optionItems).set({ active: false }).where(eq(schema.optionItems.id, e.id)).run();
    auditOptionPrices(t, fx, user, { id: g.id, name: input.name }, existing, after, { kinds: { from: g.kind, to: input.kind }, active: { from: g.active, to: input.active } });
    if (input.productIds && productNames) writeGroupProducts(t, fx, user, { id: g.id, name: input.name }, input.productIds, productNames);
  });
  fx.emit({ topic: 'menu', kind: 'group.updated', byUserId: user.id }).flush();
  return c.json({ ok: true });
});

/** Gruptan ürünlere bağlama: yalnız bağlar değişir (site grubunda da; grubun kendisi sitenin) */
adminRoutes.put('/option-groups/:id/products', async (c) => {
  const user = c.get('user');
  requirePermission(user, 'menu.yonet');
  const g = db.select({ id: schema.optionGroups.id, name: schema.optionGroups.name }).from(schema.optionGroups).where(eq(schema.optionGroups.id, c.req.param('id'))).get();
  if (!g) throw notFound('Seçenek grubu');
  const { productIds } = await body(c, z.object({ productIds: productIdsShape }));
  const names = knownIds(schema.products, productIds, 'ürün');
  const fx = new Effects();
  tx((t) => writeGroupProducts(t, fx, user, g, productIds, names));
  fx.emit({ topic: 'menu', kind: 'group.products', byUserId: user.id }).flush();
  return c.json({ ok: true });
});

const happyShape = z.object({
  name: z.string().min(1).max(60),
  // Haftanın günleri (1 pazartesi … 7 pazar), tekrarsız ve sıralı
  days: z
    .array(z.number().int().min(1).max(7))
    .min(1)
    .transform((d) => [...new Set(d)].sort((a, b) => a - b)),
  start: clockTime,
  end: clockTime,
  percent: z.number().int().min(1).max(100),
  categoryIds: z.array(z.string()).default([]),
  productIds: z.array(z.string()).default([]),
  active: z.boolean().default(true),
});

adminRoutes.get('/happy-hours', (c) => {
  requirePermission(c.get('user'), 'menu.yonet');
  return c.json(db.select().from(schema.happyHours).all());
});
adminRoutes.post('/happy-hours', async (c) => {
  const user = c.get('user');
  requirePermission(user, 'menu.yonet');
  const input = await body(c, happyShape);
  const id = ulid();
  db.insert(schema.happyHours).values({ id, ...input }).run();
  changed('menu', 'happy.created', user.id, { action: 'menu.happy', message: `${user.name} happy hour ekledi: ${input.name} %${input.percent}` });
  return c.json({ id });
});
adminRoutes.put('/happy-hours/:id', async (c) => {
  const user = c.get('user');
  requirePermission(user, 'menu.yonet');
  const input = await body(c, happyShape);
  db.update(schema.happyHours).set(input).where(eq(schema.happyHours.id, c.req.param('id'))).run();
  changed('menu', 'happy.updated', user.id);
  return c.json({ ok: true });
});
adminRoutes.delete('/happy-hours/:id', (c) => {
  const user = c.get('user');
  requirePermission(user, 'menu.yonet');
  db.delete(schema.happyHours).where(eq(schema.happyHours.id, c.req.param('id'))).run();
  changed('menu', 'happy.deleted', user.id);
  return c.json({ ok: true });
});

// ─── Masa planı ─────────────────────────────────────────────────────────────

/** Karaoke odasının saat ücreti sitedekiyle aynı mı: sitenin fiyatı (ekran başına bir okuma; docs/03-ENTEGRASYON.md §2.4) */
adminRoutes.get('/floor/site-karaoke-price', async (c) => {
  requirePermission(c.get('user'), 'ayar.yonet');
  return c.json(await siteKaraokePrice());
});

adminRoutes.get('/floor', (c) => {
  requirePermission(c.get('user'), 'ayar.yonet');
  return c.json({ sections: db.select().from(schema.sections).orderBy(asc(schema.sections.sort)).all(), tables: db.select().from(schema.tables).orderBy(asc(schema.tables.sort)).all() });
});

adminRoutes.post('/sections', async (c) => {
  const user = c.get('user');
  requirePermission(user, 'ayar.yonet');
  const input = await body(c, z.object({ name: z.string().min(1).max(40) }));
  const id = ulid();
  const max = db.select({ m: sql<number>`coalesce(max(${schema.sections.sort}), 0)` }).from(schema.sections).get();
  db.insert(schema.sections).values({ id, name: input.name, sort: (max?.m ?? 0) + 1 }).run();
  changed('tables', 'section.created', user.id);
  return c.json({ id });
});

adminRoutes.patch('/sections/:id', async (c) => {
  const user = c.get('user');
  requirePermission(user, 'ayar.yonet');
  const input = await body(c, z.object({ name: z.string().min(1).max(40).optional(), active: z.boolean().optional(), sort: z.number().int().optional() }));
  const section = db.select({ id: schema.sections.id }).from(schema.sections).where(eq(schema.sections.id, c.req.param('id'))).get();
  if (!section) throw notFound('Bölüm');
  db.update(schema.sections).set(patchFields(input)).where(eq(schema.sections.id, section.id)).run();
  changed('tables', 'section.updated', user.id);
  return c.json({ ok: true });
});

const tableShape = z.object({
  sectionId: z.string(),
  name: z.string().min(1).max(30),
  seats: z.number().int().min(1).max(40).default(2),
  shape: z.enum(['square', 'rect', 'round', 'bar']).default('square'),
  x: z.number().min(0).max(100).default(5),
  y: z.number().min(0).max(100).default(5),
  w: z.number().min(3).max(100).default(12),
  h: z.number().min(3).max(100).default(16),
  kind: z.enum(['masa', 'oda']).default('masa'),
  hourlyRate: kurus.nullish(),
  siteTableCode: z.string().max(40).nullish(),
  active: z.boolean().default(true),
});

adminRoutes.post('/tables', async (c) => {
  const user = c.get('user');
  requirePermission(user, 'ayar.yonet');
  const input = await body(c, tableShape);
  const id = ulid();
  const max = db.select({ m: sql<number>`coalesce(max(${schema.tables.sort}), 0)` }).from(schema.tables).get();
  db.insert(schema.tables).values({ id, ...input, hourlyRate: input.hourlyRate ?? null, siteTableCode: input.siteTableCode ?? null, sort: (max?.m ?? 0) + 1 }).run();
  changed('tables', 'table.created', user.id);
  return c.json({ id });
});

adminRoutes.patch('/tables/:id', async (c) => {
  const user = c.get('user');
  requirePermission(user, 'ayar.yonet');
  const input = await body(c, patchOf(tableShape));
  const table = db.select({ id: schema.tables.id }).from(schema.tables).where(eq(schema.tables.id, c.req.param('id'))).get();
  if (!table) throw notFound('Masa');
  const id = table.id;
  const fields = patchFields(input);
  if (input.active === false) {
    const open = db.select({ id: schema.orders.id }).from(schema.orders).where(and(eq(schema.orders.tableId, id), eq(schema.orders.status, 'acik'))).get();
    if (open) throw conflict('Açık adisyonu olan masa kaldırılamaz');
  }
  tx((t) => {
    t.update(schema.tables).set(fields).where(eq(schema.tables.id, id)).run();
    // QR'lı masanın adı ya da etkinliği değişti: sitenin masa listesi yenilenir (kodu olmayan masa siteye gitmez)
    const row = t.select({ qrCode: schema.tables.qrCode }).from(schema.tables).where(eq(schema.tables.id, id)).get();
    if (row?.qrCode && (input.name !== undefined || input.active !== undefined)) enqueueSiteTables(t);
  });
  changed('tables', 'table.updated', user.id);
  return c.json({ ok: true });
});

/** Masaya benzersiz QR kodu yazar; çakışma (2^50'de bir) yeniden çekilir */
function assignTableCode(t: Tx | DB, id: string): string {
  for (let attempt = 0; attempt < 5; attempt++) {
    const code = generateTableCode();
    if (t.select({ id: schema.tables.id }).from(schema.tables).where(eq(schema.tables.qrCode, code)).get()) continue;
    t.update(schema.tables).set({ qrCode: code }).where(eq(schema.tables.id, id)).run();
    return code;
  }
  throw new HttpError(500, 'Benzersiz masa kodu üretilemedi', 'qr_code');
}

/**
 * Kodu olmayan bütün etkin masalara (oda değil) QR üretir. Kod sunucunundur: elle yazılmaz, PATCH ile değişmez
 * (`tableShape`'te yok). Sitenin de tanıması için liste giden kutusundan siteye gider (docs/03-ENTEGRASYON.md §2.3)
 */
adminRoutes.post('/tables/qr', (c) => {
  const user = c.get('user');
  requirePermission(user, 'ayar.yonet');
  const rows = db
    .select({ id: schema.tables.id })
    .from(schema.tables)
    .where(and(eq(schema.tables.active, true), eq(schema.tables.kind, 'masa'), isNull(schema.tables.qrCode)))
    .orderBy(asc(schema.tables.sort))
    .all();
  tx((t) => {
    for (const r of rows) assignTableCode(t, r.id);
    if (rows.length) enqueueSiteTables(t);
  });
  if (rows.length) {
    changed('tables', 'table.qr', user.id, { action: 'table.qr_created', message: `${user.name} ${rows.length} masaya QR kodu üretti` });
    void flushSiteOutbox();
  }
  return c.json({ created: rows.length });
});

/** Masanın QR kodu: yoksa üretir; `rotate` ile yeniler (basılı eski kart o anda geçersiz olur, denetime yazılır) */
adminRoutes.post('/tables/:id/qr', async (c) => {
  const user = c.get('user');
  requirePermission(user, 'ayar.yonet');
  const input = await body(c, z.object({ rotate: z.boolean().optional() }));
  const table = db.select().from(schema.tables).where(eq(schema.tables.id, c.req.param('id'))).get();
  if (!table) throw notFound('Masa');
  // Oda (karaoke) sitede masa değildir: QR yalnız masaya (toplu üretim ve kart sayfasıyla aynı kural)
  if (table.kind !== 'masa') throw bad('QR yalnız masaya üretilir; odaya değil', 'not_table');
  if (table.qrCode && !input.rotate) return c.json({ qrCode: table.qrCode, url: tableQrUrl(table.qrCode), changed: false });
  const code = tx((t) => {
    // Eski kod sitede de kapansın: pasif olarak listeye girer
    if (table.qrCode) retireTableCode(table.qrCode);
    const next = assignTableCode(t, table.id);
    enqueueSiteTables(t);
    return next;
  });
  changed('tables', 'table.qr', user.id, {
    action: table.qrCode ? 'table.qr_rotated' : 'table.qr_created',
    message: table.qrCode ? `${user.name} ${table.name} masasının QR kodunu yeniledi; eski kod siteye pasif olarak bildirilir` : `${user.name} ${table.name} masasına QR kodu üretti`,
  });
  void flushSiteOutbox();
  return c.json({ qrCode: code, url: tableQrUrl(code), changed: true });
});

/** Yönetim › Entegrasyon: masa kodlarını siteye yeniden gönder (site ucu sonradan açıldıysa beklemeden) */
adminRoutes.post('/tables/qr/sync', async (c) => {
  const user = c.get('user');
  requirePermission(user, 'ayar.yonet');
  const queued = enqueueSiteTables(db);
  if (!queued) throw conflict('Site bağlantı anahtarı tanımlı değil (LAFFOGATO_SYNC_SECRET)', 'not_configured');
  const r = await flushSiteOutbox();
  return c.json({ ok: true, sent: r.sent, failed: r.failed });
});

/** Plan düzenleyiciden toplu konum kaydı */
adminRoutes.put('/tables/layout', async (c) => {
  const user = c.get('user');
  requirePermission(user, 'ayar.yonet');
  const { tables } = await body(c, z.object({ tables: z.array(z.object({ id: z.string(), x: z.number().min(0).max(100), y: z.number().min(0).max(100), w: z.number().min(3).max(100), h: z.number().min(3).max(100) })).max(300) }));
  tx((t) => {
    for (const tb of tables) t.update(schema.tables).set({ x: tb.x, y: tb.y, w: tb.w, h: tb.h }).where(eq(schema.tables.id, tb.id)).run();
  });
  changed('tables', 'layout', user.id, { action: 'floor.layout', message: `${user.name} masa planını düzenledi` });
  return c.json({ ok: true });
});

// ─── İstasyon ve yazıcı ─────────────────────────────────────────────────────

adminRoutes.get('/stations', (c) => {
  requirePermission(c.get('user'), 'ayar.yonet');
  return c.json({ stations: db.select().from(schema.stations).orderBy(asc(schema.stations.sort)).all(), printers: db.select().from(schema.printers).all() });
});
adminRoutes.post('/stations', async (c) => {
  const user = c.get('user');
  requirePermission(user, 'ayar.yonet');
  const input = await body(c, z.object({ name: z.string().min(1).max(30), kind: z.enum(['bar', 'mutfak', 'diger']), color: z.string().regex(/^#[0-9a-fA-F]{6}$/).default('#245c43') }));
  const id = ulid();
  db.insert(schema.stations).values({ id, ...input, sort: 9 }).run();
  changed('menu', 'station.created', user.id);
  return c.json({ id });
});
adminRoutes.patch('/stations/:id', async (c) => {
  const user = c.get('user');
  requirePermission(user, 'ayar.yonet');
  const input = await body(c, z.object({ name: z.string().min(1).max(30).optional(), active: z.boolean().optional(), color: z.string().optional(), printerId: z.string().nullish() }));
  const station = db.select({ id: schema.stations.id }).from(schema.stations).where(eq(schema.stations.id, c.req.param('id'))).get();
  if (!station) throw notFound('İstasyon');
  db.update(schema.stations).set(patchFields(input)).where(eq(schema.stations.id, station.id)).run();
  changed('menu', 'station.updated', user.id);
  return c.json({ ok: true });
});

// ─── Personel ───────────────────────────────────────────────────────────────

adminRoutes.get('/users', (c) => {
  requirePermission(c.get('user'), 'personel.yonet');
  // Kaldırılmış yetkinin anahtarı listede gelmez: ekran onu geri gönderse "Bilinmeyen yetki" diye düzenleme düşerdi
  return c.json(
    db
      .select({
        id: schema.users.id,
        name: schema.users.name,
        role: schema.users.role,
        color: schema.users.color,
        active: schema.users.active,
        permGrant: schema.users.permGrant,
        permRevoke: schema.users.permRevoke,
        maxDiscountPct: schema.users.maxDiscountPct,
        lastLoginAt: schema.users.lastLoginAt,
        staffRef: schema.users.staffRef,
        dil: schema.users.dil,
      })
      .from(schema.users)
      .orderBy(asc(schema.users.name))
      .all()
      // Dil yalnız seçilmişse gider (`panelDil`: bağlı panel hesabınınki): kimsenin seçmediği kasada liste eskisi gibi
      .map(({ dil, ...u }) => {
        const panelDil = panelKisiDili(u.staffRef);
        return { ...u, permGrant: u.permGrant.filter(isPermission), permRevoke: u.permRevoke.filter(isPermission), ...(dil ? { dil } : {}), ...(panelDil ? { panelDil } : {}) };
      }),
  );
});

/**
 * lafmaliyet (ladmin) personel listesi (Yönetim › Personel › kişi › ladmin personeli; docs/03-ENTEGRASYON.md §4.8): yalnız
 * istenince çekilir, bellekte en çok 5 dakika. Her kaydın hangi AsilPOS kullanıcısına bağlı olduğu (`linkedUserId`) ve
 * bağlı olup listede bulunmayan kullanıcılar (`missing`: ladmin'de silinmiş ya da başka şubeye taşınmış). `?yenile=1`
 * önbelleği atlar (en sık 30 saniyede bir). Bağlantı yoksa ya da ladmin'e ulaşılamazsa 503
 */
adminRoutes.get('/ladmin-personel', async (c) => {
  requirePermission(c.get('user'), 'personel.yonet');
  const q = query(c, z.object({ yenile: z.enum(['1']).optional() }));
  const list = await ladminStaff(q.yenile ? { maxAgeMs: STAFF_REFRESH_MIN_MS } : {});
  const linked = linkedUsers();
  const refs = new Set(list.items.map((i) => i.ref));
  return c.json({
    at: list.at,
    sube: list.sube,
    items: list.items.map((i) => ({ ...i, linkedUserId: linked.get(i.ref)?.id ?? null })),
    missing: [...linked.entries()].filter(([ref]) => !refs.has(ref)).map(([staffRef, u]) => ({ userId: u.id, staffRef })),
  });
});

const permList = z.array(z.string().refine((p) => (ALL_PERMISSIONS as string[]).includes(p), 'Bilinmeyen yetki'));
const userShape = z.object({
  name: z.string().min(1).max(40),
  role: z.enum(ROLES),
  color: z.string().regex(/^#[0-9a-fA-F]{6}$/).default('#245c43'),
  // Varsayılan %15: hazır indirim nedenleri (Öğrenci, Çalışan) %15; barista onaysız uygulayabilsin
  maxDiscountPct: z.number().int().min(0).max(100).default(15),
  permGrant: permList.default([]),
  permRevoke: permList.default([]),
  // Kişinin ekran dili; null ya da gönderilmezse seçilmemiş: ekran cihazın ya da şubenin dilinde
  dil: z.enum(DILLER).nullable().optional(),
});


// ─── Roller (ModPOS "Pozisyonlar" gibi) ───────────────────────────────────────

adminRoutes.get('/roles', (c) => {
  requirePermission(c.get('user'), 'personel.yonet');
  const matrix = getSettings().rolePermissions;
  const counts = db
    .select({ role: schema.users.role, n: sql<number>`count(*)` })
    .from(schema.users)
    .where(eq(schema.users.active, true))
    .groupBy(schema.users.role)
    .all();
  // Şube profilinin kapısı kapalı ekranın yetkileri (mağazada masa, bar, rezervasyon; KP-12) rol ekranında görünmez; işi
  // kapalı ekranda olan rol (garson, bar ekranı) hesabı yoksa listede yok. Kayıtlı setler olduğu gibi döner
  const profil = kasaProfili();
  return c.json({
    groups: PERMISSION_GROUPS.map((g) => ({ ...g, label: profilYetkiGrubuAdi(g.key, g.label, profil), permissions: g.permissions.filter((p) => yetkiAcik(p, profil)) })).filter((g) => g.permissions.length),
    roles: ROLES.filter((role) => rolAcik(role, profil) || counts.some((x) => x.role === role && x.n > 0)).map((role) => ({
      role,
      label: ROLE_LABELS[role],
      locked: LOCKED_ROLES.includes(role),
      // Mağazaya özel ekin yetkileri (iade) ek kapalıyken setlerde yok: kafede yanıt bugünkü gibi
      permissions: ekYetkileriniSuz(rolePermissions(role, matrix), profil),
      defaults: ekYetkileriniSuz(ROLE_DEFAULTS[role], profil),
      custom: !!matrix[role],
      users: counts.find((x) => x.role === role)?.n ?? 0,
    })),
  });
});

/** Rolün yetki setini yazar; varsayılanla aynıysa özel kaydı siler. Patron rolü kilitli. */
adminRoutes.put('/roles/:role', async (c) => {
  const user = c.get('user');
  requirePermission(user, 'personel.yonet');
  const role = ROLES.find((r) => r === c.req.param('role'));
  if (!role) throw notFound('Rol');
  if (LOCKED_ROLES.includes(role)) throw bad('Patron rolü her yetkiye sahiptir, değiştirilemez', 'role_locked');
  const input = await body(c, z.object({ permissions: permList }));
  const matrix = { ...getSettings().rolePermissions };
  const profil = kasaProfili();
  // Mağazaya özel ekin yetkileri (iade, KP-17a) ek kapalıyken varsayılan sette yok sayılır; kayıtlı (özel) setteki hâlleri
  // korunur. Kafede rolün kaydı bugünkü gibi
  const kayitli = rolePermissions(role, matrix);
  const before = matrix[role] ? kayitli : ekYetkileriniSuz(kayitli, profil);
  // Kapalı ekranın yetkileri (mağazada masa, bar, rezervasyon; KP-12) rol ekranında görünmez: kayıtlı setteki hâlleri korunur
  const kept = gizliYetkileriKoru(ALL_PERMISSIONS.filter((p) => (input.permissions as string[]).includes(p)), before);
  const next = ALL_PERMISSIONS.filter((p) => kept.includes(p));
  const defaults = ekYetkileriniSuz(ROLE_DEFAULTS[role], profil);
  assertCanManage(user, ekYetkileriniSuz(before, profil), undefined, 'rolü');
  assertCanGrant(user, next.filter((p) => !before.includes(p)));
  if (next.length === defaults.length && next.every((p) => defaults.includes(p))) delete matrix[role];
  else matrix[role] = next;
  updateSettings({ rolePermissions: matrix });
  // Açık canlı akışlar yeni yetkiyle süzülsün (patron paneli alınanın uyarıları kesilir)
  sessionsChanged();
  const added = next.filter((p) => !before.includes(p));
  const removed = before.filter((p) => !next.includes(p));
  if (added.length || removed.length) {
    const parts = [added.length && `eklenen: ${added.map((p) => PERMISSIONS[p]).join(', ')}`, removed.length && `kaldırılan: ${removed.map((p) => PERMISSIONS[p]).join(', ')}`].filter(Boolean);
    const fx = new Effects();
    fx.audit(db, { userId: user.id, action: 'role.permissions', severity: 'uyari', message: `${ROLE_LABELS[role]} rolünün yetkileri değişti (${parts.join('; ')})` });
    fx.emit({ topic: 'users', kind: 'roles', byUserId: user.id });
    fx.flush();
  }
  return c.json({ role, permissions: ekYetkileriniSuz(rolePermissions(role, matrix), profil), custom: !!matrix[role] });
});

/**
 * Yetki yükseltme yok: kimse sahip olmadığı yetkiyi bir role ya da kişiye veremez (inceleme, 26 Eki 2026).
 * Patron her yetkiye sahip olduğu için onu kısıtlamaz.
 */
function assertCanGrant(actor: AuthUser, gained: Permission[]) {
  const missing = gained.filter((p) => !actor.permissions.has(p));
  if (missing.length) throw new HttpError(403, `Sahip olmadığınız yetkiyi veremezsiniz: ${missing.map((p) => PERMISSIONS[p]).join(', ')}`, 'escalation');
}

/**
 * Üstündekine dokunulmaz (inceleme, 26 Eki 2026): patron olmayan yetkili yalnız yetkileri kendi yetkilerinin içinde
 * kalan kişiyi ve rolü değiştirebilir. Yoksa üstündekinin PIN'ini değiştirip onun hesabıyla girer, onu kapatır ya da
 * rolünü boşaltırdı. İndirim sınırı da kendi sınırını aşamaz (kukla hesapla sınırsız indirim olmasın).
 */
function assertCanManage(actor: AuthUser, targetPerms: Iterable<Permission>, targetDiscountPct?: number, what = 'kişiyi') {
  if (actor.role === 'patron') return;
  const missing = [...targetPerms].filter((p) => !actor.permissions.has(p));
  if (missing.length) throw new HttpError(403, `Sizden fazla yetkisi olan ${what} değiştiremezsiniz (${missing.map((p) => PERMISSIONS[p]).join(', ')})`, 'escalation');
  assertDiscountCap(actor, targetDiscountPct);
}

function assertDiscountCap(actor: AuthUser, pct: number | undefined) {
  if (actor.role !== 'patron' && pct !== undefined && pct > actor.maxDiscountPct) {
    throw new HttpError(403, `İndirim sınırı sizinkini (%${actor.maxDiscountPct}) aşamaz`, 'escalation');
  }
}

/** Kişinin kayıt sonrası etkin yetkileri (rol seti + kişiye özel) */
function userPermissions(u: { role: Role; permGrant: Permission[]; permRevoke: Permission[] }): Set<Permission> {
  return new Set(ekYetkileriniSuz(effectivePermissions(u.role, { grant: u.permGrant, revoke: u.permRevoke }, getSettings().rolePermissions), kasaProfili()));
}

/** En az bir etkin patron, personel yönetimiyle kalmalı: panel kimseye kilitlenmesin */
function assertPatronRemains(t: Tx | DB, changedId: string, next: { role: Role; active: boolean; permGrant: Permission[]; permRevoke: Permission[] }) {
  const others = t
    .select()
    .from(schema.users)
    .where(and(eq(schema.users.role, 'patron'), eq(schema.users.active, true)))
    .all()
    .filter((u) => u.id !== changedId && userPermissions(u).has('personel.yonet'));
  const stays = next.role === 'patron' && next.active && userPermissions(next).has('personel.yonet');
  if (!stays && !others.length) throw conflict('Personel yönetimi olan son etkin patron hesabı kapatılamaz, rolü değiştirilemez', 'last_patron');
}

/**
 * PIN tekil olmalı (giriş yalnız PIN'le), bu yüzden "kullanılamaz" yanıtı PIN'in başka birinde olduğunu söyler.
 * Personel yöneticisi kukla hesaba PIN verip tarayarak patronun PIN'ini bulamasın (denetim, 26 Eki 2026): patron
 * olmayanın her PIN verme denemesi kişi ve cihaz başına sayılır (uzun vadede saatte 12, kilit denetim kaydına
 * alarm yazar), yanıt PIN'in kimde olduğunu söylemez, çakışma denetim kaydına düşer. Patron her hesabı zaten
 * yönetir (PIN'ini değiştirip girebilir); kurulumda bütün ekibe art arda PIN verir, sınır ona uygulanmaz.
 */
function pinFree(c: Context<AppEnv>, pin: string, target: { id?: string; name: string }) {
  const actor = c.get('user');
  if (!isValidPin(pin)) throw bad('PIN 4-6 haneli rakam olmalı', 'pin_invalid');
  // Gerçek kullanımda deneme döneminin örnek PIN'leri verilmez (giriş ekranında ve belgelerde yazıyorlardı)
  if (getSettings().liveSince != null && isSamplePin(pin)) throw bad('Bu PIN deneme döneminin örnek PIN’i, herkes biliyor: başka bir PIN seçin', 'pin_sample');
  if (actor.role !== 'patron') {
    const addr = clientKey(c);
    assertNotLocked('pin', addr, actor.id);
    recordPinChoice(addr, actor);
  }
  const other = db.select({ id: schema.users.id }).from(schema.users).where(eq(schema.users.pinHash, hashPin(pin))).get();
  if (other && other.id !== target.id) {
    // Kaydı okuyan yönetici de PIN'in kimde olduğunu metinden öğrenmesin; kayıt PIN sahibine bağlı (entityId)
    const fx = new Effects();
    fx.audit(db, {
      userId: actor.id,
      action: 'user.pin_conflict',
      severity: actor.role === 'patron' ? 'info' : 'uyari',
      entity: 'user',
      entityId: other.id,
      message: `${actor.name}, ${target.name} için başka bir personelin kullandığı PIN'i seçti; PIN verilmedi. O personelin PIN'i değiştirilmeli`,
    });
    fx.flush();
    throw conflict('Bu PIN kullanılamaz; farklı bir PIN seçin', 'pin_taken');
  }
}

adminRoutes.post('/users', async (c) => {
  const user = c.get('user');
  requirePermission(user, 'personel.yonet');
  const input = await body(c, userShape.extend({ pin: z.string() }));
  if (input.role === 'patron' && user.role !== 'patron') throw conflict('Patron hesabını yalnız patron açabilir');
  // Mağaza şubesinde garson ve bar ekranı rolü açılmaz; kapalı ekranın yetkisi kişiye verilmez (KP-12)
  rolKapisi(input.role);
  input.permGrant = gizliYetkileriKoru(input.permGrant as Permission[], []);
  input.permRevoke = gizliYetkileriKoru(input.permRevoke as Permission[], []);
  assertCanGrant(user, [...userPermissions({ role: input.role, permGrant: input.permGrant as Permission[], permRevoke: input.permRevoke as Permission[] })]);
  assertDiscountCap(user, input.maxDiscountPct);
  pinFree(c, input.pin, { name: input.name });
  const id = ulid();
  db.insert(schema.users).values({ id, name: input.name, role: input.role, color: input.color, maxDiscountPct: input.maxDiscountPct, permGrant: input.permGrant as Permission[], permRevoke: input.permRevoke as Permission[], pinHash: hashPin(input.pin), dil: input.dil ?? null }).run();
  changed('users', 'user.created', user.id, { action: 'user.create', message: `${user.name} personel ekledi: ${input.name} (${input.role})` });
  return c.json({ id });
});

adminRoutes.patch('/users/:id', async (c) => {
  const user = c.get('user');
  requirePermission(user, 'personel.yonet');
  const input = await body(
    c,
    patchOf(userShape).extend({
      pin: z.string().optional(),
      active: z.boolean().optional(),
      // lafmaliyet personel kaydı (`s:<staff.id>`); null bağlantıyı kaldırır. Bağlamak taze liste ister (internet yokken
      // 503), kaldırmak istemez (docs/03-ENTEGRASYON.md §4.8)
      staffRef: z.string().regex(STAFF_REF, 'Asil paneli personel kimliği s:<sayı> biçiminde olmalı').nullable().optional(),
    }),
  );
  const target = db.select().from(schema.users).where(eq(schema.users.id, c.req.param('id'))).get();
  if (!target) throw notFound('Personel');
  if ((target.role === 'patron' || input.role === 'patron') && user.role !== 'patron') throw conflict('Patron hesabını yalnız patron değiştirebilir');
  // Mağaza şubesinde garson ve bar ekranı rolüne geçilmez; kapalı ekranın yetkileri görünmez, kişinin kaydındaki hâlleri
  // korunur (KP-12). Var olan hesap rolünde kalır
  if (input.role !== undefined && input.role !== target.role) rolKapisi(input.role);
  if (input.permGrant) input.permGrant = gizliYetkileriKoru(input.permGrant as Permission[], target.permGrant);
  if (input.permRevoke) input.permRevoke = gizliYetkileriKoru(input.permRevoke as Permission[], target.permRevoke);
  if (input.active === false && target.id === user.id) throw conflict('Kendi hesabınızı kapatamazsınız');
  // Denemeden sonra örnek PIN'iyle kapatılan hesap yeni PIN'siz açılmaz
  if (input.active === true && !target.active && !input.pin && getSettings().liveSince != null && isSamplePinHash(target.pinHash)) {
    throw bad('Bu hesabın PIN’i deneme döneminin örnek PIN’i: açmadan önce yeni PIN verin', 'pin_sample');
  }
  const next = {
    role: input.role ?? target.role,
    active: input.active ?? target.active,
    permGrant: (input.permGrant as Permission[] | undefined) ?? target.permGrant,
    permRevoke: (input.permRevoke as Permission[] | undefined) ?? target.permRevoke,
  };
  const before = userPermissions(target);
  const after = userPermissions(next);
  const permsChange = next.role !== target.role || [...before].some((p) => !after.has(p)) || [...after].some((p) => !before.has(p)) || (input.maxDiscountPct !== undefined && input.maxDiscountPct !== target.maxDiscountPct);
  if (target.id === user.id && permsChange) throw new HttpError(403, 'Kendi rolünüzü, yetkilerinizi ve indirim sınırınızı değiştiremezsiniz; başka bir yetkili değiştirsin', 'self_edit');
  if (target.id !== user.id) assertCanManage(user, before, target.maxDiscountPct);
  assertDiscountCap(user, input.maxDiscountPct);
  assertCanGrant(user, [...after].filter((p) => !before.has(p)));
  if (target.role === 'patron') assertPatronRemains(db, target.id, next);
  const patch: Partial<typeof schema.users.$inferInsert> = {};
  for (const k of ['name', 'role', 'color', 'maxDiscountPct', 'active', 'dil'] as const) if (input[k] !== undefined) (patch as Record<string, unknown>)[k] = input[k];
  if (input.permGrant) patch.permGrant = input.permGrant as Permission[];
  if (input.permRevoke) patch.permRevoke = input.permRevoke as Permission[];
  if (input.pin) {
    pinFree(c, input.pin, target);
    patch.pinHash = hashPin(input.pin);
  }
  // Ekran her kayıtta rolü ve yetkileri de gönderir: oturumu yalnız gerçek değişiklik kapatır (adı, rengi ya da ekran dili
  // değişen kişi çalışmayı sürdürür)
  const ayniKume = (a: readonly string[], b: readonly string[]) => new Set(a).size === new Set(b).size && a.every((x) => b.includes(x));
  const oturumKapanir = !!input.pin || input.active === false || next.role !== target.role || !ayniKume(next.permGrant, target.permGrant) || !ayniKume(next.permRevoke, target.permRevoke);
  const link = input.staffRef !== undefined && input.staffRef !== target.staffRef ? { staffRef: input.staffRef, previous: target.staffRef } : null;
  if (link) {
    // Bağlamak taze listeye karşı (etkin, listede, boşta); öteki denetimlerden sonra, yazmadan hemen önce. Beklemeden sonra
    // yazıma dek başka await yok: liste beklenirken başka bir istek bağladıysa assertLinkable'ın son bakışı görür
    if (link.staffRef) await assertLinkable(link.staffRef, target.id);
    patch.staffRef = link.staffRef;
  }
  const fields = patchFields(patch);
  const others = Object.keys(fields).some((k) => k !== 'staffRef');
  const fx = new Effects();
  tx((t) => {
    t.update(schema.users).set(fields).where(eq(schema.users.id, target.id)).run();
    // Yetki ya da PIN değişince açık oturumlar kapanır
    if (oturumKapanir) t.delete(schema.sessions).where(eq(schema.sessions.userId, target.id)).run();
    // Bağlantı ayrı denetim satırı: AsilPOS adı ve kimlik, ladmin'deki ad yazılmaz (KVKK; ad yalnız seçicide görünür)
    if (link) {
      const message = !link.staffRef
        ? `${user.name}, ${target.name} hesabının Asil paneli personel bağlantısını kaldırdı (${link.previous})`
        : link.previous
          ? `${user.name}, ${target.name} hesabının Asil paneli personel bağlantısını değiştirdi: ${link.previous} → ${link.staffRef}`
          : `${user.name}, ${target.name} hesabını Asil panelindeki personele bağladı (${link.staffRef})`;
      fx.audit(t, { userId: user.id, action: 'user.staff_link', severity: link.previous ? 'uyari' : 'info', entity: 'user', entityId: target.id, message, data: { staffRef: link.staffRef, previous: link.previous } });
    }
  });
  fx.flush();
  // Oturumu kapanan ya da yetkisi değişen kişinin açık canlı akışı hemen kapanır ya da yeni yetkiyle süzülür
  sessionsChanged();
  // PIN değişikliği modu değiştirmez: deneme yalnız "Denemeyi bitir"le biter (sahada patronun PIN değişikliği denemeyi
  // sessizce kapatıyordu; örnek PIN'li hesaplar açık, sonraki gün gerçek sayılıp bankada gün sonu alınıyordu)
  const ayrinti = [
    ...(input.pin ? ['PIN değişti'] : []),
    ...(input.dil !== undefined && input.dil !== target.dil ? [`ekran dili: ${input.dil ? DIL_ADI[input.dil] : 'varsayılan'}`] : []),
  ];
  changed('users', 'user.updated', user.id, others ? { action: 'user.update', message: `${user.name} ${target.name} hesabını güncelledi${ayrinti.length ? ` (${ayrinti.join(', ')})` : ''}` } : undefined);
  return c.json({ ok: true });
});

// ─── Ödeme türleri ──────────────────────────────────────────────────────────

const methodShape = z.object({
  name: z.string().min(1).max(30),
  // `mobil` (mobil para, KP-8) yalnız profili varsayılan olmayan şubede seçilir (`assertMobil`)
  kind: z.enum(['nakit', 'kart', 'yemek', 'havale', 'cari', 'online', 'diger', 'mobil']),
  zField: z.enum(['cash', 'card', 'meal_card', 'online', 'other']),
  // lafmaliyet'in komisyon anahtarı: serbest metin değil, seçim (lafmaliyet src/lib/commission/channels.ts)
  channel: z.enum(PAYMENT_CHANNELS).nullish(),
  color: z.string().regex(/^#[0-9a-fA-F]{6}$/).default('#245c43'),
  sort: z.number().int().default(20),
  active: z.boolean().default(true),
  // Tahsilat yolu: yalnız yemek kartında saklanır (shared/yemek-karti.ts `tahsilatYolu`); gönderilmezse türün varsayılanı
  collectVia: z.enum(['cihaz', 'harici']).nullish(),
  // İşlem kodu ayarı (KP-18): yalnız profili varsayılan olmayan şubede okunur (`kodAyari`); Türkiye'de alan yok sayılır
  reference: z.unknown().optional(),
});

/**
 * Gövdenin işlem kodu ayarı (KP-18; shared/islem-kodu.ts): kapı kapalıysa (Türkiye) ya da alan gelmediyse `undefined`
 * (yazılmaz, yanıt bugünkü gibi); açıkken boş, `istege` ya da `zorunlu`, başkası 400
 */
function kodAyari(v: unknown, kind: string): IslemKoduAyari | null | undefined {
  if (v === undefined || !islemKoduAcik(kasaProfili())) return undefined;
  if (v === null || v === '') return null;
  const a = islemKoduAyari(v);
  if (!a) throw bad('İşlem kodu ayarı sorulmaz, isteğe bağlı ya da zorunlu olur', 'reference_setting');
  if (!islemKoduSorulur(kind)) throw bad('Nakit, açık hesap ve yemek platformu türünde işlem kodu sorulmaz', 'reference_setting');
  return a;
}
/**
 * Nakit türü (`kind = 'nakit'`; para üstü, çekmece) yalnız Z'nin Nakit alanına gider, Nakit alanına da yalnız nakit
 * türü. Beklenen nakit ve Z nakdi ikisi de ödemeye dondurulan `zField`'dan sayılır (services/days.ts); eşleşme,
 * kasada nakit alınan paranın beklenen nakde de girmesini sağlar.
 */
function assertCashPair(kind: string, zField: string) {
  if ((kind === 'nakit') !== (zField === 'cash')) throw bad('Nakit türü yalnız Asil yönetim panelinin Nakit alanına bağlanır; Nakit alanına da yalnız nakit türü', 'cash_pair');
}

/**
 * Mobil para (M-Pesa; KP-8, shared/profil.ts `mobilParaAcik`): yalnız profili varsayılan olmayan şubede seçilir (Türkiye'nin
 * ödeme ayarları aynı) ve yalnız Asil yönetim panelinin Diğer alanına bağlanır (yeni Z alanı yok; gün sonu gövdesinde
 * `zField: other`, `kind: mobil`). `yeni`: tür mobil paraya şimdi çevriliyor (düzenlemede zaten mobil olan türün adı
 * değişebilir, profil sonradan varsayılana dönse de)
 */
function assertMobil(kind: string, zField: string, yeni: boolean) {
  if (kind !== 'mobil') return;
  if (yeni && !mobilParaAcik(kasaProfili())) throw bad('Mobil para yalnız Türkiye dışındaki şubede seçilir (şube profili Asil yönetim panelinden gelir)', 'mobil_profil');
  if (zField !== 'other') throw bad('Mobil para Asil yönetim panelinin Diğer alanına bağlanır', 'mobil_alan');
}

/**
 * Tahsilat yolu varsayılanı uygulanmış satır: yemek kartında boşsa cihaz dışı, öteki türlerde hep cihaz. Yemek kartında
 * ek alan (yalnız ekleme): `pos`, POS'tan alınırsa bu kurulumda yazarkasaya nasıl gider (eşleme, araç ya da uygulama
 * eksikse, otomatik gönderim kapalıysa `warn`; `shared/yemek-karti.ts` `mealPosPlan`), `phone`, telefondan alınırsa
 * mali fiş (`externalMealPlan`), `deviceAuto`, Öde ödemeyi kendiliğinden cihaza gönderir mi (kapalıysa fiş ayrıca kesilir)
 */
const methodRow = ({ reference, ...m }: typeof schema.paymentMethods.$inferSelect) => ({
  ...m,
  // İşlem kodu ayarı yalnız profili varsayılan olmayan kasada ve ayarlıysa (Türkiye'nin yanıtında anahtar yok)
  ...(reference && islemKoduAcik(kasaProfili()) ? { reference } : {}),
  collectVia: tahsilatYolu(m),
  ...(m.kind === 'yemek' ? { pos: mealPosPlanFor(m), phone: externalMealPlanFor(m), deviceAuto: okcDeviceAuto() } : {}),
});

adminRoutes.get('/payment-methods', (c) => {
  requirePermission(c.get('user'), 'ayar.yonet');
  return c.json(db.select().from(schema.paymentMethods).orderBy(asc(schema.paymentMethods.sort)).all().map(methodRow));
});
adminRoutes.post('/payment-methods', async (c) => {
  const user = c.get('user');
  requirePermission(user, 'ayar.yonet');
  const input = await body(c, methodShape);
  // Yemek kartı Türkiye kafesinin (KP-12): mağazada ve yurt dışında bu cinste tür açılmaz
  odemeCinsiKapisi(input.kind);
  assertCashPair(input.kind, input.zField);
  assertMobil(input.kind, input.zField, true);
  const { reference, ...rest } = input;
  const kod = kodAyari(reference, input.kind);
  const id = ulid();
  db.insert(schema.paymentMethods).values({ id, ...rest, channel: input.channel ?? null, collectVia: input.kind === 'yemek' ? (input.collectVia ?? null) : null, ...(kod ? { reference: kod } : {}) }).run();
  changed('settings', 'method.created', user.id);
  return c.json({ id });
});
adminRoutes.patch('/payment-methods/:id', async (c) => {
  const user = c.get('user');
  requirePermission(user, 'ayar.yonet');
  const { reference: kodHam, ...input } = await body(c, patchOf(methodShape));
  const m = db.select().from(schema.paymentMethods).where(eq(schema.paymentMethods.id, c.req.param('id'))).get();
  if (!m) throw notFound('Ödeme türü');
  // Kod sorulmayan türe (nakit, açık hesap, platform) çevrilen türün ayarı kendiliğinden düşer (kapı kapalıysa dokunulmaz)
  const kodTuru = input.kind ?? m.kind;
  const kod = kodHam === undefined && m.reference && !islemKoduSorulur(kodTuru) && islemKoduAcik(kasaProfili()) ? null : kodAyari(kodHam, kodTuru);
  // Tür yemek kartına çevrilmez (KP-12); var olan yemek kartı türü kapatılabilir
  if (input.kind !== undefined && input.kind !== m.kind) odemeCinsiKapisi(input.kind);
  // Yalnız tür ya da alan değişiyorsa: eski bir uyumsuz kayıt kapatılabilsin ("Kapat" yalnız `active` gönderir)
  if (input.kind !== undefined || input.zField !== undefined) assertCashPair(input.kind ?? m.kind, input.zField ?? m.zField);
  if (input.kind !== undefined || input.zField !== undefined) assertMobil(input.kind ?? m.kind, input.zField ?? m.zField, input.kind === 'mobil' && m.kind !== 'mobil');
  const kind = input.kind ?? m.kind;
  if (input.collectVia === 'harici' && kind !== 'yemek') throw bad('Cihaz dışında tahsilat yalnız yemek kartı türlerinde seçilir', 'collect_via_kind');
  // Tahsilat yolu yalnız yemek kartında saklanır; tür yemek kartından çıkınca silinir (varsayılanı "cihaz")
  const fields = patchFields({ ...input, ...(kind !== 'yemek' ? { collectVia: m.collectVia != null ? null : undefined } : {}), ...(kod !== undefined ? { reference: kod } : {}) });
  const before = tahsilatYolu(m);
  const after = tahsilatYolu({ kind, collectVia: input.collectVia !== undefined ? input.collectVia : m.collectVia });
  const fx = new Effects();
  tx((t) => {
    t.update(schema.paymentMethods).set(fields).where(eq(schema.paymentMethods.id, m.id)).run();
    // Tahsilat yolu yazarkasanın davranışını değiştirir (cihazda yemek kartı işlemi başlar ya da başlamaz): ayrı ve okunur kayıt
    if (before !== after) {
      fx.audit(t, {
        userId: user.id,
        action: 'method.collect_via',
        severity: 'uyari',
        entity: 'payment_method',
        entityId: m.id,
        message: `${user.name} ${m.name} tahsilat yolunu değiştirdi: ${TAHSILAT_YOLU_LABEL[before]} → ${TAHSILAT_YOLU_LABEL[after]}`,
        data: { from: before, to: after },
      });
    }
    // İşlem kodu ayarı (KP-18) ödeme kabulünü değiştirir: gevşetme de sıkılaştırma da ayrı kayıt
    if (kod !== undefined && kod !== (m.reference ?? null)) {
      fx.audit(t, {
        userId: user.id,
        action: 'method.reference',
        severity: 'uyari',
        entity: 'payment_method',
        entityId: m.id,
        message: `${user.name} ${m.name} işlem kodunu değiştirdi: ${KOD_AYARI_ADI[m.reference ?? 'yok']} → ${KOD_AYARI_ADI[kod ?? 'yok']}`,
        data: { from: m.reference ?? null, to: kod },
      });
    }
    // Kod soran türün cinsi değişince (ör. kart → havale) yeni ödemelerin kodu başka cinste denetlenir; geçmiş ödemelerin
    // cinsi ödemeye donmuştur (payment_reference_kinds). Yine de okunur kayıt: tekilliğin alanını değiştirir. Türkiye'de
    // türün kod ayarı hep boş: kayıt yazılmaz
    if (input.kind !== undefined && input.kind !== m.kind && m.reference) {
      fx.audit(t, {
        userId: user.id,
        action: 'method.reference',
        severity: 'uyari',
        entity: 'payment_method',
        entityId: m.id,
        message: `${user.name} işlem kodu soran ${m.name} türünün cinsini değiştirdi: ${m.kind} → ${input.kind}; önceki ödemelerin kodu eski cinste kalır`,
        data: { kindFrom: m.kind, kindTo: input.kind, reference: kod !== undefined ? kod : m.reference },
      });
    }
  });
  fx.emit({ topic: 'settings', kind: 'method.updated', byUserId: user.id });
  fx.flush();
  return c.json({ ok: true });
});

// ─── Ayarlar ────────────────────────────────────────────────────────────────

/**
 * Yönetim › Ayarlar'ın biçimi: kasanın kendi kayıtlı ayarları ve `panelden` (Asil yönetim panelinden gelen işletme ve
 * şube kimliği, TUT-1). Panelden gelen alan ekranda kilitli gösterilir; yerel değer altta saklı kalır. Kendi adı olmayan
 * mağazada türetilen değerler (server/lib/settings.ts `adsizMagazaAyarlari`) yerindedir ve `turetilen` hangi işletme
 * alanlarının yazılmadığını söyler; türetilen yoksa (her kafe) alan da yok
 */
function ayarlarYaniti() {
  const t = turetilenAyarlar();
  const turetilen = KIMLIK_AYARLARI.filter((k) => t[k] !== undefined);
  return { ...getLocalSettings(), ...t, panelden: panelKimligi(), ...(turetilen.length ? { turetilen } : {}) };
}

adminRoutes.get('/settings', (c) => {
  requirePermission(c.get('user'), 'ayar.yonet');
  return c.json(ayarlarYaniti());
});

/** Z zinciri (Ayarlar › İlk Z numarası'nın altındaki bilgi): kayıtlı en büyük Z ve açılacak günün Z'si */
adminRoutes.get('/settings/z', (c) => {
  requirePermission(c.get('user'), 'ayar.yonet');
  const lastZ = lastZNo(db);
  return c.json({ lastZ: lastZ || null, nextZ: nextZNo(lastZ, getSettings().zNoStart) });
});

/**
 * Şube kimliğinin kilidi (Ayarlar › Şube kimliği'nin altındaki not ve kayıttaki onay adımı): lafmaliyet bu kasanın bir
 * gününü kabul ettiyse kimlik yalnız patronun ayrıca onayıyla değişir (PUT /settings `confirmBranchChange`).
 * `acceptedBranch`: lafmaliyet'in en son kabul ettiği gövdenin şubesi (şu anki kimlikten farklı olabilir); ona dönmek
 * onay istemez
 */
adminRoutes.get('/settings/branch-lock', (c) => {
  requirePermission(c.get('user'), 'ayar.yonet');
  const locked = branchLocked();
  // `ladmin`: kasa açılışında Yönetim konsolundan bağlanan şube (alan elle değişmez); bağlanmamış kasada alan yok
  const bagli = ladminBagli();
  return c.json({ locked, branchId: getSettings().branchId, acceptedBranch: locked ? acceptedBranch() : null, ...(bagli ? { ladmin: { sube: bagli } } : {}) });
});

const settingsShape = patchOf(
  z.object({
    businessName: z.string().max(60),
    businessAddress: z.string().max(200),
    businessPhone: z.string().max(30),
    receiptHeader: z.string().max(300),
    receiptFooter: z.string().max(300),
    receiptCustomerName: z.boolean(),
    receiptStoreCopy: z.boolean(),
    receiptInfoSlip: z.boolean(),
    receiptDirect: z.boolean(),
    receiptVat: z.boolean(),
    // Fişin sağ güvenlik payı (mm): 80 mm kâğıtta en çok 12 mm, daha genişi fişi okunmaz daraltır
    receiptRightMargin: z.number().int().min(0).max(12),
    serviceRate: z.number().int().min(0).max(30),
    autoLockMinutes: z.number().int().min(0).max(120),
    keepAwake: z.boolean(),
    asistan: z.boolean(),
    productImages: z.boolean(),
    askOptions: z.enum(['zorunlu', 'hep']),
    voidReasons: z.array(z.string().max(40)).max(12),
    compReasons: z.array(z.string().max(40)).max(12),
    odenmezReasons: z.array(z.string().max(40)).max(12),
    zayiReasons: z.array(z.string().max(40)).max(12),
    discountReasons: z.array(z.string().max(40)).max(12),
    discountPresetPct: z.number().int().min(0).max(100),
    quickCash: z.array(kurus).max(8),
    sizeLabels: z.object({ M: z.string().max(12), L: z.string().max(12) }),
    requireDayOpen: z.boolean(),
    // Banknot banknot sayım (varsayılan kapalı): kapalıyken her yerde yalnız toplam nakit
    banknoteCount: z.boolean(),
    // Kapanış saati (SS:DD); null: hatırlatma kapalı, kayıt silinir (varsayılan null)
    closingTime: clockTime.nullable(),
    kitchenWarnMinutes: z.number().int().min(1).max(120),
    kitchenAlarmMinutes: z.number().int().min(1).max(240),
    roomBillingStepMinutes: z.number().int().min(1).max(120),
    roomMinimumMinutes: z.number().int().min(0).max(600),
    stampGoal: z.number().int().min(1).max(50),
    stampCategoryKeys: z.array(z.string().max(30)).max(20),
    demoMode: z.boolean(),
    menuAutoSync: z.boolean(),
    onlineOrdersSync: z.boolean(),
    posSizeSuffix: z.object({ M: z.string().max(12), L: z.string().max(12), TEK: z.string().max(12) }),
    alertDiscountPct: z.number().int().min(1).max(100),
    alertCashDiffKurus: kurus,
    backupKeep: z.number().int().min(1).max(365),
    // Şube kimliği lafmaliyet'teki kuralla aynı olmalı (docs/SUBE.md): harfle başlar,
    // küçük harf / rakam / tire, 2-24 karakter. Yanlış yazılırsa gün yanlış şubeye gider
    branchId: z.string().regex(/^[a-z][a-z0-9-]{1,23}$/, 'Şube kimliği harfle başlamalı; küçük harf, rakam ve tire'),
    autoDayEnd: z.boolean(),
    autoDayEndHour: z.number().min(0).max(23.5).multipleOf(0.5),
    serviceMode: z.enum(SERVICE_MODES),
    tipsEnabled: z.boolean(),
    barEnabled: z.boolean(),
    zNoStart: z.number().int().min(1).max(Z_NO_MAX).nullable(),
    // Müşteri ekranı bütün olarak gelir (Yönetim › Müşteri ekranı formu); adres yalnız http(s), boşsa karekod yok
    customerDisplay: z.object({
      theme: z.enum(CUSTOMER_DISPLAY_THEMES),
      welcomeTitle: z.string().trim().max(60),
      welcomeSubtitle: z.string().trim().max(90),
      thanksTitle: z.string().trim().max(60),
      messages: z.array(z.string().trim().min(1).max(90)).max(6),
      qrUrl: z.union([z.literal(''), z.string().trim().max(300).regex(/^https?:\/\/\S+$/, 'Adres http:// ya da https:// ile başlamalı')]),
      qrLabel: z.string().trim().max(60),
      showClock: z.boolean(),
      showOptions: z.boolean(),
      // Yalnız kapalıyken yazılır (shared/types.ts): işareti açık kasanın kaydı ve yanıtı bugünkü gibi
      welcomeMark: z.literal(false).optional(),
    }),
    // Uzaktan yönetim (docs/UZAKTAN-YONETIM.md): yalnız patron değiştirir (PATRON_SETTINGS)
    remoteControl: z.boolean(),
  }),
);

/**
 * Ayarın değeri aynı mı: nesneler anahtar sırası gözetmeden (aynı müşteri ekranı ya da boy adları başka sırayla da
 * gelebilir), diziler sırasıyla karşılaştırılır
 */
function sameSetting(a: unknown, b: unknown): boolean {
  const canonical = (v: unknown) =>
    JSON.stringify(v, (_k, x: unknown) => (x && typeof x === 'object' && !Array.isArray(x) ? Object.fromEntries(Object.entries(x).sort(([p], [q]) => (p < q ? -1 : p > q ? 1 : 0))) : x));
  return canonical(a) === canonical(b);
}

/**
 * Yalnız patronun değiştirebildiği ayarlar: mali ve defter sonucu, bir de uzaktan yönetim (kasayı internetten yönetmeye
 * izin verir; personel ve PIN değiştirir)
 */
const PATRON_SETTINGS = ['branchId', 'zNoStart', 'autoDayEnd', 'demoMode', 'remoteControl'] as const;

/**
 * Yönetim › Müşteri ekranı › Ekran görselleri (shared/musteri-gorselleri.ts): sıralı liste bütün olarak gelir; öğe var
 * olan görselin kimliği ya da yeni görselin base64'ü (tarayıcıda küçültülmüş). Ayar yetkisi; denetim kaydına sayı düşer.
 * Ekran yeni listeyi yarım dakika içinde alır
 */
adminRoutes.put(
  '/display-images',
  bodyLimit({ maxSize: 10 * 1024 * 1024, onError: (c) => c.json({ error: MUSTERI_GORSEL_METIN.buyuk, code: 'too_large' }, 413) }),
  async (c) => {
    const user = c.get('user');
    requirePermission(user, 'ayar.yonet');
    const input = await body(c, z.object({ gorseller: z.array(z.string().min(1).max(3_000_000)).max(MUSTERI_GORSEL_MAX) }));
    const ids = musteriGorselleriniYaz(input.gorseller);
    changed('settings', 'display_images', user.id, { action: 'settings.display_images', message: `${user.name} müşteri ekranının görsellerini değiştirdi (${ids.length} görsel)` });
    return c.json({ images: ids });
  },
);

/**
 * Yönetim › Müşteri ekranı › İşletme logosu (shared/isletme-logosu.ts): yeni logonun base64'ü (tarayıcıda küçültülmüş) ya
 * da kaldırmak için null. Ekran görselleriyle aynı yetki ve denetim kaydı; logo ve kaydı tek işlemde. Aynı logo yeniden
 * gelirse ya da kaldırılacak logo yoksa bir şey yazılmaz. Müşteri ekranı yeni logoyu yarım dakika içinde alır
 */
adminRoutes.put(
  '/business-logo',
  bodyLimit({ maxSize: 2 * 1024 * 1024, onError: (c) => c.json({ error: ISLETME_LOGOSU_METIN.buyuk, code: 'too_large' }, 413) }),
  async (c) => {
    const user = c.get('user');
    requirePermission(user, 'ayar.yonet');
    const { gorsel } = await body(c, z.object({ gorsel: z.string().min(1).nullable() }));
    const yeni = gorsel === null ? null : logoyuCoz(gorsel);
    if (!logoKayitli(yeni)) {
      const fx = new Effects();
      tx((t) => {
        isletmeLogosunuYaz(t, yeni);
        fx.audit(t, { userId: user.id, action: 'settings.business_logo', message: yeni ? `${user.name} işletmenin logosunu yükledi` : `${user.name} işletmenin logosunu kaldırdı` });
      });
      fx.emit({ topic: 'settings', kind: 'business_logo', byUserId: user.id }).flush();
    }
    return c.json({ isletmeLogosu: yeni?.id ?? null });
  },
);

adminRoutes.put('/settings', async (c) => {
  const user = c.get('user');
  requirePermission(user, 'ayar.yonet');
  // `confirmBranchChange`: kilitli şube kimliğini değiştirmenin onayı (ayar değil, saklanmaz)
  const { confirmBranchChange, ...input } = await body(c, settingsShape.extend({ confirmBranchChange: z.boolean().optional() }));
  // Panelden gelen kimlik alanı kasada yazılmaz (TUT-1): bütün formu yeniden gönderen kayıt yerel değeri ezmesin
  const panelden = panelKimligi();
  for (const k of KIMLIK_AYARLARI) if (panelden[k] !== undefined) delete (input as Record<string, unknown>)[k];
  // Türetilen değer (şubeden gelen ad) aynen geri gelirse kayda geçmez: şubenin adı değişince izlemeye devam eder
  const turetilen = turetilenAyarlar();
  for (const k of KIMLIK_AYARLARI) if (turetilen[k] !== undefined && (input as Record<string, unknown>)[k] === turetilen[k]) delete (input as Record<string, unknown>)[k];
  const prev = getSettings();
  // Şube profilinin kapısı kapalı ayarı (mağazada servis modu, bar, bahşiş; yurt dışında yazarkasa; KP-12) değişmez: farklı
  // değer 403 `profil_kapali`, etkin değerin aynısı (bütün formu gönderen kayıt) yazılmaz, kayıtlı değer yerinde kalır
  for (const k of Object.keys(input)) {
    const kapi = ayarKapisi(k);
    if (!kapi || kasadaAcik(kapi)) continue;
    if (!sameSetting((input as Record<string, unknown>)[k], (prev as unknown as Record<string, unknown>)[k])) throw profilKapaliHatasi(kapi);
    delete (input as Record<string, unknown>)[k];
  }
  if (input.menuAutoSync !== undefined || input.onlineOrdersSync !== undefined) requirePermission(user, 'senkron.yonet');
  // Bar fişi alarmı uyarıdan uzun olmalı: bar ekranı önce alarma bakar, kısa ya da eşit alarmda fiş amberi hiç
  // göstermez. Yalnız çift değişiyorsa denetlenir (bütün formu yeniden gönderen kayıt eski bir çifte takılmasın)
  const warn = input.kitchenWarnMinutes ?? prev.kitchenWarnMinutes;
  const alarm = input.kitchenAlarmMinutes ?? prev.kitchenAlarmMinutes;
  if ((warn !== prev.kitchenWarnMinutes || alarm !== prev.kitchenAlarmMinutes) && alarm <= warn) throw new HttpError(422, 'Bar fişi alarmı uyarıdan uzun olmalı', 'kitchen_alarm');
  // Gerçek kullanım başladıktan sonra kurulum modu (örnek PIN'ler) geri açılmaz: örnek PIN'li hesaplar kapandı
  if (input.demoMode === true && !prev.demoMode && prev.liveSince != null) throw new HttpError(422, 'Gerçek kullanım başladı: kurulum modu yeniden açılmaz', 'live');
  // Mali ve defter sonucunu değiştiren ayarlar yalnız patronda: şube kimliği (yanlışı lafmaliyet'te 409 wrong_branch,
  // günler birikir), ilk Z numarası, otomatik gün sonu, kurulum modu. Değişmeyen değeri yeniden göndermek serbest
  // (bütün formu gönderen kayıt müdürde de çalışır)
  const was0 = prev as unknown as Record<string, unknown>;
  const sent0 = input as Record<string, unknown>;
  const patronChanged = PATRON_SETTINGS.filter((k) => sent0[k] !== undefined && !sameSetting(sent0[k], was0[k]));
  if (patronChanged.length && user.role !== 'patron') {
    throw new HttpError(403, `${patronChanged.map(settingLabel).join(', ')} yalnız patron değiştirir`, 'patron_only');
  }
  // Kasa açılışında ladmin hesabıyla şubeye bağlanan kasa (docs/03-ENTEGRASYON.md §4d): şube elle değişmez, kurulu
  // şubeye geçiş yalnız Yönetim konsolundan ("Kasayı serbest bırak"). Bağlanmamış kasada (Marina) kural bugünkü gibi
  const bagli = patronChanged.includes('branchId') ? ladminBagli() : null;
  if (bagli) {
    throw new HttpError(409, `Bu kasa Yönetim konsolundan ${bagli.ad} şubesine bağlandı; şube kimliği elle değiştirilemez. Değiştirmek için Yönetim konsolu`, 'branch_managed');
  }
  // Şube kimliği lafmaliyet bir günü kabul ettikten sonra kilitli: yanlış değişiklik sonraki günleri başka şubeye
  // yazdırır (ya da 409 wrong_branch ile biriktirir). Patron ayrıca onaylarsa değişir (Yönetim › Ayarlar'da onay adımı).
  // lafmaliyet'in kabul ettiği şubeye dönmek onay istemez; metin o şubeyi söyler, şu anki kimliği değil
  const accepted = patronChanged.includes('branchId') && branchLocked() ? acceptedBranch() : null;
  const branchLock = patronChanged.includes('branchId') && branchLocked() && input.branchId !== accepted;
  if (branchLock && confirmBranchChange !== true) {
    throw new HttpError(
      409,
      `Şube kimliği kilitli: Asil yönetim paneli bu kasanın günlerini ${accepted ? `"${accepted}" şubesine kaydetti` : 'kabul etti'}. "${String(input.branchId)}" yapmak patronun ayrıca onayını ister; sonraki günler o şubeye gider`,
      'branch_locked',
    );
  }
  const before = serviceModeOf(prev);
  const zFrom = prev.zNoStart;
  // İlk Z numarası yalnız değiştiyse denetlenir ve kayda düşer (aynı değeri yeniden göndermek değişiklik değil)
  const zChanged = input.zNoStart !== undefined && input.zNoStart !== zFrom;
  const fx = new Effects();
  tx((t) => {
    // Z zinciri geri alınmaz: ilk Z numarası kayıtlı en büyük Z'den büyük olmalı (boşaltmak serbest, zinciri değiştirmez)
    if (zChanged && input.zNoStart != null) {
      const last = lastZNo(t);
      if (input.zNoStart <= last) throw new HttpError(422, `Z numarası geri alınamaz; son Z ${last}`, 'z_start_low');
    }
    updateSettings(input, t);
    // Denetime yalnız gerçekten değişen ayarlar, Türkçe adlarıyla (Denetim kaydı ", " ile böler); hiçbiri değişmediyse
    // kayıt yok. Servis modu ve ilk Z numarası aşağıdaki kendi okunur kayıtlarına düşer, burada ikinci kez yazılmaz
    const was = prev as unknown as Record<string, unknown>;
    const sent = input as Record<string, unknown>;
    const changedKeys = Object.keys(sent).filter((k) => k !== 'serviceMode' && k !== 'zNoStart' && sent[k] !== undefined && !sameSetting(sent[k], was[k]));
    if (changedKeys.length) fx.audit(t, { userId: user.id, action: 'settings.update', message: `${user.name} ayarları değiştirdi: ${changedKeys.map(settingLabel).join(', ')}` });
    // Servis modu bütün sistemin akışını değiştirir (açılış ekranı, menü, tezgâh satışı): ayrı ve okunur kayıt
    if (input.serviceMode && input.serviceMode !== before) {
      fx.audit(t, {
        userId: user.id,
        action: 'settings.servis_modu',
        entity: 'settings',
        entityId: 'serviceMode',
        message: `${user.name} servis modunu değiştirdi: ${SERVICE_MODE_LABEL[before]} → ${SERVICE_MODE_LABEL[input.serviceMode]}`,
        data: { from: before, to: input.serviceMode },
      });
    }
    // Patron ayarları (ilk Z numarası aşağıda kendi kaydına düşer): eski → yeni, önemli kayıt
    for (const k of patronChanged) {
      if (k === 'zNoStart') continue;
      const show = (v: unknown) => (v === true ? 'açık' : v === false ? 'kapalı' : v == null || v === '' ? 'boş' : String(v));
      fx.audit(t, {
        userId: user.id,
        action: `settings.${k}`,
        severity: 'uyari',
        entity: 'settings',
        entityId: k,
        message: `${user.name} ${settingLabel(k)} ayarını değiştirdi: ${show(was0[k])} → ${show(sent0[k])}${k === 'branchId' && branchLock ? " (kilitliydi: Asil yönetim paneline gün gönderilmişti, patron onayladı)" : ''}`,
        data: { from: was0[k] ?? null, to: sent0[k] ?? null, ...(k === 'branchId' && branchLock ? { locked: true } : {}) },
      });
    }
    if (zChanged) {
      const show = (n: number | null | undefined) => (n == null ? 'boş' : String(n));
      fx.audit(t, {
        userId: user.id,
        action: 'settings.z_start',
        severity: 'uyari',
        entity: 'settings',
        entityId: 'zNoStart',
        message: `${user.name} ilk Z numarasını değiştirdi: ${show(zFrom)} → ${show(input.zNoStart)}`,
        data: { from: zFrom, to: input.zNoStart },
      });
    }
  });
  fx.emit({ topic: 'settings', kind: 'settings.updated', byUserId: user.id });
  fx.flush();
  // Şube değişti: eski şubenin devri, personel listesi ve platform anahtarları bırakılır, yenisininkiler beklemeden çekilir;
  // şube retiyle ya da şubesizken bekleyen günler hemen gider (beklenmez; çekim olmazsa kayıt yine başarılı)
  if (patronChanged.includes('branchId')) subeDegisti(prev.branchId);
  // Kapanış saati Windows Update'in çalışma saatlerini belirler: kasa bilgisayarı modu açıksa bekçiye yeni saatler gider
  if (input.closingTime !== undefined && !sameSetting(input.closingTime, prev.closingTime)) kapanisSaatiDegisti(user.id);
  return c.json(ayarlarYaniti());
});

adminRoutes.get('/settings/defaults', (c) => {
  requirePermission(c.get('user'), 'ayar.yonet');
  return c.json({ ...PUBLIC_DEFAULTS, ...PRIVATE_DEFAULTS });
});

// ─── Denetim kaydı ve yedek ─────────────────────────────────────────────────

/** Denetim kaydı CSV'sinin en uzun dönemi (gün; ekranla ortak) ve en çok satırı: aşılınca dosya kesilmez, açık hata döner */
export { DENETIM_CSV_GUN };
export const DENETIM_CSV_SATIR = 50_000;

const ONEM = z.enum(['info', 'uyari', 'alarm', 'tum']);

/**
 * "Daha eski kayıtlar" imleci: ekrandaki son kaydın zamanı ve kimliği (`<at>-<id>`). Sıra zaman, aynı anda kimlik (ikisi de
 * yeniden eskiye): aynı milisaniyedeki kayıtlar sayfa sınırında atlanmaz ve yinelenmez
 */
const IMLEC = z
  .string()
  .regex(/^\d{1,15}-\d{1,15}$/)
  .transform((v) => {
    const [at, id] = v.split('-').map(Number);
    return { at: at!, id: id! };
  });

/** Denetim kaydını patron paneli yetkilisi ya da ayar yöneticisi okur (liste ve CSV aynı) */
function denetimYetkisi(user: AuthUser) {
  if (!can(user, 'patron.panel')) requirePermission(user, 'ayar.yonet');
}

/**
 * Kayıtlar okuyanın gördüğü biçimde (liste ve CSV aynı): kişinin ve onaylayanın adı, sade ileti, maliyeti görmeyene
 * komisyon oranı maskeli. `sira` liste için yeniden eskiye, CSV için eskiden yeniye (zaman, aynı anda kimlik)
 */
function denetimSatirlari(user: AuthUser, conds: (SQL | undefined)[], limit: number, sira: 'yeni' | 'eski' = 'yeni') {
  const names = new Map(db.select({ id: schema.users.id, name: schema.users.name }).from(schema.users).all().map((u) => [u.id, u.name]));
  const yon = sira === 'yeni' ? desc : asc;
  const rows = db
    .select()
    .from(schema.auditLog)
    .where(conds.length ? and(...conds) : undefined)
    // Kimlik zamanın eşitinde sırayı sabitler (imleç); zaman dizini kimliği zaten bu sırayla taşır, parametresiz yanıt aynı
    .orderBy(yon(schema.auditLog.at), yon(schema.auditLog.id))
    .limit(limit)
    .all()
    .map((a) => ({ ...a, userName: a.userId ? (names.get(a.userId) ?? null) : null, approverName: a.approverId ? (names.get(a.approverId) ?? null) : null }));
  // Patron paneli yetkilisi maliyeti görmeyebilir: platform ayarının komisyon oranı ona maskelenir
  const sees = seesCommission(user);
  // Eski kayıtlar "ModPOS dönemi" der (MK4-a): satır DB'de aynen kalır, yalnız yanıtta sade gider
  return rows.map((a) => etiketKaydi(user, auditForViewer(slogansizKayit({ ...a, message: plainHistoryText(a.message) }), sees)));
}

/** Zaman aralığının ve önemin koşulları (liste ve CSV) */
function denetimKosullari(q: { from?: number; to?: number; severity: z.infer<typeof ONEM> }) {
  const conds: (SQL | undefined)[] = [];
  if (q.from) conds.push(gte(schema.auditLog.at, q.from));
  if (q.to) conds.push(lte(schema.auditLog.at, q.to));
  if (q.severity !== 'tum') conds.push(eq(schema.auditLog.severity, q.severity));
  return conds;
}

adminRoutes.get('/audit', (c) => {
  const user = c.get('user');
  denetimYetkisi(user);
  const q = query(
    c,
    z.object({
      from: z.coerce.number().optional(),
      to: z.coerce.number().optional(),
      severity: ONEM.default('tum'),
      limit: z.coerce.number().int().min(1).max(1000).default(200),
      // Yalnız uzaktan yönetimin kayıtları (Ağ ve uzaktan erişim › Uzaktan yönetim kartının "son uzaktan işlem"i)
      uzaktan: z.enum(['1']).optional(),
      // "Daha eski kayıtlar": bu kayıttan (zaman, kimlik) eskiler
      before: IMLEC.optional(),
    }),
  );
  const conds = denetimKosullari(q);
  if (q.uzaktan) conds.push(or(eq(schema.auditLog.userId, 'uzaktan'), like(schema.auditLog.action, 'uzaktan.%'), like(schema.auditLog.message, 'Uzaktan (%')));
  if (q.before) conds.push(or(lt(schema.auditLog.at, q.before.at), and(eq(schema.auditLog.at, q.before.at), lt(schema.auditLog.id, q.before.id))));
  return c.json(denetimSatirlari(user, conds, q.limit));
});

/**
 * Denetim kaydının CSV'si (Yönetim › Denetim kaydı › CSV indir): seçili dönemin (`from`, `to`; ms) ve önemin bütün kayıtları,
 * eskiden yeniye. Yetki ve maskeleme listeyle aynı (`denetimSatirlari`). Sütunlar: tarih, önem, işlem, kişi, onaylayan,
 * ileti; hepsi indirenin ekranının dilinde (`dil`, yoksa şubenin): ekrandaki adlar (`denetim.` sözlüğü) ve ekrandaki cümle
 * (`uyariMetni`). Kayıt Türkçe durur, tanınmayan cümle yazıldığı gibi iner.
 * Biçim şubenin: ana para birimli şubede Excel'in Türkçe ayarı, başka para birimli şubede virgül ayraç ve "2026-12-11 19:20"
 * (shared/report-csv.ts; formül koruması ikisinde de). Dönem en çok DENETIM_CSV_GUN gün, satır en çok DENETIM_CSV_SATIR:
 * aşılınca dosya kesilmez, 422 ile söylenir
 */
adminRoutes.get('/audit.csv', async (c) => {
  const user = c.get('user');
  denetimYetkisi(user);
  const q = query(c, z.object({ from: z.coerce.number().int().min(0), to: z.coerce.number().int().min(0), severity: ONEM.default('tum') }));
  // Ters verilen aralık çevrilir (raporların dönemi gibi)
  const r = q.from <= q.to ? { ...q } : { ...q, from: q.to, to: q.from };
  if (r.to - r.from > DENETIM_CSV_GUN * 86_400_000) throw new HttpError(422, ileti('hata.audit_range_too_long'), 'audit_range_too_long');
  // Sınırlar her zaman yazılır: `from=0` (ya da boş) zaman koşulunu düşürüp bütün kaydı indirtmesin
  const conds = [...denetimKosullari({ severity: r.severity }), gte(schema.auditLog.at, r.from), lte(schema.auditLog.at, r.to)];
  const rows = denetimSatirlari(user, conds, DENETIM_CSV_SATIR + 1, 'eski');
  if (rows.length > DENETIM_CSV_SATIR) throw new HttpError(422, ileti('hata.audit_too_many_rows'), 'audit_too_many_rows');
  const profil = kasaProfili();
  const para = subeParasi(profil);
  const bicim = para ? csvBicimi(para.kesir) : TR_CSV;
  const dil = csvDili(c.req.query('dil'), fisDili(profil));
  const b = (k: DilAnahtari) => cevir(dil, k);
  const magaza = !kapiAcik('masa', profil);
  const onem = { info: b('denetim.bilgi'), uyari: b('denetim.uyari'), alarm: b('denetim.alarm') } as const;
  const satirlar: CsvValue[][] = [
    [b('denetim.csv.tarih'), b('denetim.csv.onem'), b('denetim.csv.islem'), b('denetim.csv.kisi'), b('denetim.csv.onaylayan'), b('denetim.csv.ileti')],
  ];
  for (const [i, a] of rows.entries()) {
    // Binlerce cümle çevrilirken kasa satışa yanıt vermeyi sürdürür (tarayıcı demosunda `setImmediate` yok)
    if (dil !== 'tr' && i % 200 === 199) await new Promise((r) => setTimeout(r, 0));
    satirlar.push([
      bicim.tarih(a.at),
      onem[a.severity] ?? a.severity,
      denetimEylemAdi(a, dil, magaza),
      a.userName ?? '',
      a.approverName ?? '',
      uyariMetni(dil, (a.action === 'settings.update' ? ayarIletisiTam(a.message) : null) ?? a.message, a.userName, magaza),
    ]);
  }
  c.header('content-type', 'text/csv; charset=utf-8');
  c.header('content-disposition', `attachment; filename="asilpos-${b('denetim.csv.dosya')}-${istanbulParts(r.from).date}_${istanbulParts(r.to).date}.csv"`);
  return c.body(toCsv(satirlar, bicim));
});

/** Tablet ve telefonların bağlanacağı adresler (Yönetim › Ağ ve uzaktan erişim); patron uzaktan da açar */
adminRoutes.get('/network', (c) => {
  const user = c.get('user');
  if (!can(user, 'ayar.yonet')) requirePermission(user, 'patron.panel');
  const { lastSize: _size, ...cloud } = cloudState();
  return c.json({ ...networkInfo(), cloud, bekci: underBekci(), kasaBakim: kasaBakim()?.until ?? null });
});

/**
 * Kasa penceresinin bakım arası (lib/kasa-bakim.ts): `on` 15 dakika boyunca kasa bekçisi kapatılan pencereyi yeniden
 * açmaz; `off` hemen bitirir. Yalnız Windows kurulumunda (bekçi yoksa anlamı yok). Denetim kaydına yazılır
 */
adminRoutes.post('/kasa-bakim', async (c) => {
  const user = c.get('user');
  requirePermission(user, 'ayar.yonet');
  const input = await body(c, z.object({ on: z.boolean() }));
  if (!underBekci()) throw new HttpError(409, 'Kasa penceresi bekçisi yalnız Windows kurulumunda var', 'not_installed');
  const r = setKasaBakim(input.on, user.id);
  const fx = new Effects();
  fx.audit(db, {
    userId: user.id,
    action: 'kasa.bakim',
    message: input.on ? 'Kasa penceresine 15 dakikalık bakım arası verildi (bekçi bu sürede yeniden açmaz)' : 'Kasa penceresinin bakım arası bitirildi',
  });
  fx.emit({ topic: 'settings', kind: 'kasa.bakim', byUserId: user.id });
  fx.flush();
  return c.json({ kasaBakim: r?.until ?? null });
});

/**
 * Kasa bilgisayarı modu (Ayarlar ve yedek kartı; lib/kasa-bilgisayari.ts). `destek`: yalnız Windows kurulumunda (bekçi);
 * değilse kart görünmez, yazma 409. Yazma tek ana anahtar (`acik`) ve sabit öğe listesinin bayrakları: listede olmayan öğe
 * 422. `acik: false` "Eski hâline döndür": bekçiler uyguladıklarını önceki değerlerine döndürür. Denetim kaydına yazılır
 */
const kasaBilgisayariShape = z
  .object({
    acik: z.boolean(),
    ogeler: z.object(Object.fromEntries(KASA_BILGISAYARI_OGELERI.map((o) => [o, z.boolean().optional()])) as Record<KasaBilgisayariOgesi, z.ZodOptional<z.ZodBoolean>>).strict().optional(),
  })
  .strict();

adminRoutes.get('/kasa-bilgisayari', (c) => {
  requirePermission(c.get('user'), 'ayar.yonet');
  return c.json(kasaBilgisayariGorunumu());
});

adminRoutes.put('/kasa-bilgisayari', async (c) => {
  const user = c.get('user');
  requirePermission(user, 'ayar.yonet');
  const input = await body(c, kasaBilgisayariShape);
  if (!kasaBilgisayariDestekli()) throw new HttpError(409, 'Kasa bilgisayarı modu yalnız Windows kurulumunda var; bu sunucuda desteklenmiyor', 'not_installed');
  return c.json(kasaBilgisayariniDegistir(input, user));
});

/**
 * Sürüm ve otomatik güncelleme (Ayarlar ve yedek kartı). `canRequest`: "Şimdi güncelle" yalnız Windows kurulumunda
 * (bekçi güncelleyicisi); `request`: bekçinin henüz almadığı istek; `dayOpen`: düğme gün açıkken onay ister
 */
adminRoutes.get('/guncelleme', (c) => {
  requirePermission(c.get('user'), 'ayar.yonet');
  return c.json(guncellemeGorunumu());
});

/** Sürüm kartının verisi; `sabit`: sabitlenen sürüm (GERİ1), yoksa null */
function guncellemeGorunumu() {
  return { installed: installedVersion(), status: readUpdateStatus(), canRequest: underBekci(), request: pendingUpdateRequest(), dayOpen: !!getOpenDay(db), sabit: readSabit() };
}

/**
 * "Şimdi güncelle": güncelleyiciye (bekçi) hemen denetlemesini söyler; yeni sürüm varsa indirip kurar. Gün kapalıyken
 * hemen, açıkken gün sonunda kurar; `simdi` gün açıkken de hemen kurar (yalnız patron: AsilPOS bir dakika kadar kapanır,
 * tabletler bekler). Otomatik güncelleme kapalı olsa da çalışır. Denetim kaydına yazılır
 */
adminRoutes.post('/guncelleme', async (c) => {
  const user = c.get('user');
  requirePermission(user, 'ayar.yonet');
  const input = await body(c, z.object({ simdi: z.boolean().optional() }));
  if (!underBekci()) throw new HttpError(409, 'Elle güncelleme yalnız Windows kurulumunda yapılır; bu sunucu elle güncellenir', 'not_installed');
  // Sürüm sabitken (GERİ1) "Şimdi güncelle" sabitlenen sürümü kurar, kanalın son sürümünü değil (guncelle.mjs
  // sabitHedefi): sabitlenen derleme kurulandan yeniyse istenir, gün açıkken hiç kurulmaz (seçilen sürüm gün kapalıyken
  // geçer; `simdi` yok sayılır). Sabitlenen sürüm kuruluysa (ya da eskiyse) güncellenecek bir şey yok: önce sabitleme kalkar
  const sabit = readSabit();
  const kuruluBuild = installedVersion().build;
  const sabitYeni = !!sabit && kuruluBuild != null && sabit.build > kuruluBuild;
  if (sabit && !sabitYeni) throw new HttpError(409, `Sabit sürüm: ${surumAdi(sabit)}; güncellemek için önce sabitlemeyi kaldırın`, 'sabit');
  const dayOpen = !!getOpenDay(db);
  const simdi = input.simdi === true && dayOpen && !sabitYeni;
  if (simdi && user.role !== 'patron') throw new HttpError(403, 'Gün açıkken hemen kurmayı yalnız patron seçer', 'patron_only');
  writeUpdateRequest({ at: Date.now(), by: user.id, simdi });
  const fx = new Effects();
  fx.audit(db, {
    userId: user.id,
    action: 'guncelleme',
    message: sabitYeni ? `Elle güncelleme istendi: sabit sürüm ${surumAdi(sabit!)} gün kapalıyken kurulacak` : simdi ? 'Elle güncelleme istendi: gün açıkken hemen kurulacak' : 'Elle güncelleme istendi',
  });
  fx.emit({ topic: 'settings', kind: 'guncelleme', message: 'Güncelleme denetleniyor', byUserId: user.id });
  fx.flush();
  return c.json({ ...guncellemeGorunumu(), canRequest: true, dayOpen });
});

/**
 * Önceki sürüme bilinçli dönüş (GERİ1; sync/surum-donusu.ts). Liste: kanalın son 10 sürümü ve her biri için denetimler
 * (gün kapalı, veritabanı uyumu, menünün kaynağı, sabitleme). Dönüş patron ya da yöneticinin (`ayar.yonet`): denetimler,
 * adlı yedek, sabitleme, denetim kaydı, güncelleyiciye istek (Merkez'e bağlı kasada Merkez sabitlemeyi alınca). AsilPOS
 * Uzaktan'ın `surum.donus` komutu da bu uca gelir (uzaktan kimliği: nabız zaten atılıyor, burada yeniden atılmaz)
 */
const donebilir = (user: AuthUser) => user.role === 'patron' || user.role === 'mudur';

adminRoutes.get('/guncelleme/surumler', async (c) => {
  requirePermission(c.get('user'), 'ayar.yonet');
  return c.json(await donusSecenekleri(merkezEnabled()));
});

adminRoutes.post('/guncelleme/donus', async (c) => {
  const user = c.get('user');
  requirePermission(user, 'ayar.yonet');
  if (!donebilir(user)) throw new HttpError(403, 'Önceki sürüme dönüşü yalnız patron ya da yönetici başlatır', 'forbidden');
  const input = await body(c, z.object({ build: z.number().int().positive(), neden: z.string().trim().min(1).max(DONUS_NEDENI_EN_COK) }));
  const uzaktan = user.id === 'uzaktan';
  const merkez = merkezEnabled();
  const r = await onceSurumeDon({ build: input.build, neden: input.neden, kim: user.name, userId: user.id, merkez, uzaktan });
  let istendi = r.istendi;
  // Merkez'e bağlı kasada sabitleme Merkez'e hemen gitsin (dönülen eski sürümü Merkez'in hedefi tutar): bir nabız öne
  // alınır; yanıt sabitlemeyi onaylayınca istek yazılır. Uzaktan komutunda bunu komutun ek nabzı yapar
  if (!istendi && merkez && !uzaktan) {
    await merkezBeat(Date.now(), true).catch(() => false);
    istendi = pendingUpdateRequest()?.donus?.build === r.hedef.build;
  }
  return c.json({
    ...guncellemeGorunumu(),
    istendi,
    mesaj: istendi
      ? `${surumAdi(r.hedef)} sürümüne dönülüyor; AsilPOS bir dakika kadar kapanıp eski sürümle açılır`
      : `${surumAdi(r.hedef)} sürümüne dönüş hazır; sabitleme Merkez'e ulaşınca başlar (internet bekleniyor)`,
  });
});

adminRoutes.post('/guncelleme/sabit', async (c) => {
  const user = c.get('user');
  requirePermission(user, 'ayar.yonet');
  if (!donebilir(user)) throw new HttpError(403, 'Sürüm sabitlemeyi yalnız patron ya da yönetici değiştirir', 'forbidden');
  // `build` (isteğe bağlı): "Bu sürümde kalsın" listeden seçilen kurulu ya da daha yeni sürüm (surumdeKal); yoksa kurulu
  // sürüm ("Sürümü sabitle"). AsilPOS Uzaktan'ın `surum.sabit` komutu da bu uca gelir
  const input = await body(c, z.object({ sabit: z.boolean(), neden: z.string().trim().max(DONUS_NEDENI_EN_COK).optional(), build: z.number().int().positive().optional() }));
  if (input.sabit && !underBekci()) throw new HttpError(409, 'Sürüm sabitleme yalnız Windows kurulumunda var; bu sunucu elle güncellenir', 'not_installed');
  if (input.sabit && input.build != null) await surumdeKal({ build: input.build, neden: input.neden ?? '', kim: user.name, userId: user.id, uzaktan: user.id === 'uzaktan' });
  else sabitlemeDegistir({ sabit: input.sabit, neden: input.neden ?? '', kim: user.name, userId: user.id });
  // Merkez de bilsin (sabitlemeyi bilmeyen sürüm için hedef; kaldırınca yeniden kanalın sonu). Uzaktan komutunda bunu
  // komutun ek nabzı yapar (dönüşteki gibi)
  if (merkezEnabled() && user.id !== 'uzaktan') await merkezBeat(Date.now(), true).catch(() => false);
  return c.json(guncellemeGorunumu());
});

/**
 * Kasadaki güncelleme teklifi (kabuktaki pencere; `UpdateOffer`): yeni sürüm indirilmiş ve gün açıkken bekliyorsa kasada
 * iki seçenek sorulur: "Şimdi güncelle" (satış ve ödeme yokken hemen kurulur, AsilPOS kendiliğinden yeniden açılır; açık
 * masalar veritabanında, gönderilmemiş sepet ve oturum cihazda durur) ya da "Gün sonunda güncelle" (gün kapanınca).
 * Kasayı yöneten (gün açıp kapatan) ya da ayar yetkisi olan görür ve seçer. Sahip sürümü Merkez'den gönderdiyse sorulmaz:
 * seçim kendiliğinden "gün sonunda" (`secimKaynak: 'merkez'`); kasada yine "Şimdi güncelle" seçilebilir
 */
const canDecideUpdate = (user: AuthUser) => can(user, 'ayar.yonet') || can(user, 'kasa.gun');
function updateOffer() {
  const status = readUpdateStatus();
  // Seçilen (sabitlenen) sürüm gün açıkken kurulmaz (GERİ1): indirilmiş olsa da kasada "Şimdi güncelle" sorulmaz, gün
  // kapanınca kurulur
  const sabit = readSabit();
  const yeni = status?.yeni && !(sabit && status.yeni.build === sabit.build) ? status.yeni : null;
  const choice = effectiveUpdateChoice(yeni);
  return {
    installed: installedVersion(),
    durum: status?.durum ?? null,
    mesaj: status?.mesaj ?? null,
    yeni,
    secim: choice?.secim ?? null,
    secimKaynak: choice?.kaynak ?? null,
    dayOpen: !!getOpenDay(db),
    canRequest: underBekci(),
    mesgul: busyNow(),
  };
}

adminRoutes.get('/guncelleme/teklif', (c) => {
  if (!canDecideUpdate(c.get('user'))) throw new HttpError(403, 'Bu işlem için yetkiniz yok', 'forbidden');
  return c.json(updateOffer());
});

/**
 * Gün sonu penceresinin güncelleme iletisi (KAPANIŞTA-GÜNCELLE; lib/surum.ts kapanisGuncellemesi): gün kapanınca bekleyen
 * sürüm kuruluyor mu ("bilgisayarı kapatmayın"), bitti mi ("kapatabilirsiniz"). `since`: gün sonunun anı (son 30 dakika;
 * eskisi 30 dakika öncesi sayılır). Bu bilgisayardaki dosyadan okunur, dışarıya istek gitmez. Gün kapatan ya da ayar yetkisi olan görür
 */
adminRoutes.get('/guncelleme/kapanis', (c) => {
  if (!canDecideUpdate(c.get('user'))) throw new HttpError(403, 'Bu işlem için yetkiniz yok', 'forbidden');
  const now = Date.now();
  const raw = Number(c.req.query('since'));
  // Gelecekteki an şimdiye, 30 dakikadan eskisi 30 dakika öncesine çekilir (eskiyse "kapatmayın" denmez: denetim ve kurulum
  // pencereleri dolmuştur)
  const since = Number.isFinite(raw) ? Math.max(now - 30 * 60_000, Math.min(raw, now)) : now;
  return c.json(kapanisGuncellemesi({ status: readUpdateStatus(), canRequest: underBekci(), since, now, istekBekliyor: !!pendingUpdateRequest(), eodSuruyor: pavoEodRunning() }));
});

adminRoutes.post('/guncelleme/secim', async (c) => {
  const user = c.get('user');
  if (!canDecideUpdate(user)) throw new HttpError(403, 'Bu işlem için yetkiniz yok', 'forbidden');
  const input = await body(c, z.object({ secim: z.enum(['simdi', 'gunsonu']) }));
  const offer = updateOffer();
  if (!offer.yeni) throw new HttpError(409, 'Bekleyen yeni sürüm yok', 'no_update');
  if (input.secim === 'simdi') {
    if (!offer.canRequest) throw new HttpError(409, 'Elle güncelleme yalnız Windows kurulumunda yapılır; bu sunucu elle güncellenir', 'not_installed');
    // Satış ya da ödeme sürerken asla: kasiyer işi bitirip yeniden dener (güncelleyici de kurmadan önce yeniden sorar)
    if (offer.mesgul) throw new HttpError(409, 'Şu an satış ya da ödeme sürüyor. Bitince yeniden deneyin', 'busy');
    writeUpdateRequest({ at: Date.now(), by: user.id, simdi: true });
  }
  setSyncState(UPDATE_CHOICE_KEY, { build: offer.yeni.build, secim: input.secim, at: Date.now(), by: user.name } satisfies UpdateChoiceRecord);
  const fx = new Effects();
  fx.audit(db, {
    userId: user.id,
    action: 'guncelleme',
    message: input.secim === 'simdi' ? `Güncelleme şimdi kurulacak (${offer.yeni.surum}): AsilPOS kısa süre kapanıp kendiliğinden açılır` : `Güncelleme gün sonuna bırakıldı (${offer.yeni.surum})`,
  });
  fx.emit({ topic: 'settings', kind: 'guncelleme', message: input.secim === 'simdi' ? 'Güncelleme kuruluyor' : 'Güncelleme gün sonunda kurulacak', byUserId: user.id });
  fx.flush();
  return c.json(updateOffer());
});

adminRoutes.get('/backups', (c) => {
  requirePermission(c.get('user'), 'ayar.yonet');
  const dir = resolve(env.dataDir, 'backups');
  let files: { name: string; size: number; at: number }[] = [];
  try {
    files = readdirSync(dir)
      .filter((f) => f.endsWith('.db'))
      .map((f) => {
        const st = statSync(resolve(dir, f));
        return { name: f, size: st.size, at: st.mtimeMs };
      })
      .sort((a, b) => b.at - a.at);
  } catch {
    files = [];
  }
  return c.json({ dir, files });
});

adminRoutes.post('/backups', async (c) => {
  requirePermission(c.get('user'), 'ayar.yonet');
  const file = await backupNow();
  return c.json({ file });
});

// ─── Karşılama sihirbazı (services/kurulum.ts) ───────────────────────────────

adminRoutes.get('/kurulum', (c) => {
  requirePermission(c.get('user'), 'ayar.yonet');
  return c.json(setupSteps());
});

adminRoutes.put('/kurulum', async (c) => {
  requirePermission(c.get('user'), 'ayar.yonet');
  const input = await body(c, z.object({ hidden: z.boolean() }));
  setSetupHidden(input.hidden);
  return c.json(setupSteps());
});

// ─── Bulut yedeği (server/sync/yedek.ts) ─────────────────────────────────────

adminRoutes.get('/bulut-yedek', (c) => {
  requirePermission(c.get('user'), 'ayar.yonet');
  return c.json({ ready: cloudEnabled(), restore: underBekci(), state: cloudBackupState(), ...(bulutYedegiDurdu() ? { durdu: true } : {}) });
});

/** Bulut yedekleri (dükkân verilirse onun: bilgisayar değiştiyse eski kurulumun yedekleri) */
adminRoutes.post('/bulut-yedek/liste-dukkan', async (c) => {
  requirePermission(c.get('user'), 'ayar.yonet');
  if (!cloudEnabled()) throw new HttpError(409, 'AsilPOS Uzaktan kurulu değil', 'not_configured');
  const input = await body(c, z.object({ dukkan: z.string().regex(/^[a-z0-9-]{1,40}$/).optional() }));
  try {
    return c.json(await listCloudBackups(input.dukkan));
  } catch (e) {
    throw new HttpError(502, e instanceof Error ? e.message : 'Yedekler okunamadı', 'cloud');
  }
});

/** Şimdi yedekle: günün yedeği alınır ve buluta yüklenir */
adminRoutes.post('/bulut-yedek', async (c) => {
  requirePermission(c.get('user'), 'ayar.yonet');
  if (!cloudEnabled()) throw new HttpError(409, 'AsilPOS Uzaktan kurulu değil', 'not_configured');
  const file = await backupNow();
  try {
    return c.json(await uploadBackup(file));
  } catch (e) {
    throw new HttpError(502, e instanceof Error ? e.message : 'Yedek yüklenemedi', 'cloud');
  }
});

/**
 * Buluttan geri yükle: yalnız patron, kendi PIN'iyle (denetim kaydına yazılır). Açık gün varken yapılmaz (günün
 * satışları kaybolurdu). Yedek indirilip doğrulanır; sunucu kapanır, bekçi mevcut veritabanının kopyasını alıp yedeği
 * yerine koyar ve AsilPOS'u yeniden açar (Windows kurulumu)
 */
adminRoutes.post('/bulut-yedek/geri-yukle', async (c) => {
  const user = c.get('user');
  requirePermission(user, 'ayar.yonet');
  if (user.role !== 'patron') throw new HttpError(403, 'Geri yüklemeyi yalnız patron yapar', 'patron_only');
  if (!underBekci()) throw new HttpError(409, 'Geri yükleme yalnız Windows kurulumunda yapılır', 'not_installed');
  const input = await body(c, z.object({ pathname: z.string().max(120), pin: z.string().max(12) }));
  const addr = clientKey(c);
  assertNotLocked('onay', addr, user.id);
  const me = db.select({ pinHash: schema.users.pinHash }).from(schema.users).where(eq(schema.users.id, user.id)).get();
  if (!me || !isValidPin(input.pin) || hashPin(input.pin) !== me.pinHash) {
    recordFailure('onay', addr, user);
    throw new HttpError(403, 'PIN hatalı: kendi PIN’inizi yazın', 'pin_invalid');
  }
  clearFailures('onay', addr, user.id);
  if (getOpenDay(db)) throw new HttpError(409, 'Önce gün sonu alın: açık günün satışları geri yüklemede kaybolur', 'day_open');
  try {
    await stageRestore(input.pathname, user.id, user.name);
  } catch (e) {
    // Başka şubenin yedeği (409 wrong_branch) olduğu gibi; gerisi bulut hatası
    if (e instanceof HttpError) throw e;
    throw new HttpError(502, e instanceof Error ? e.message : 'Yedek indirilemedi', 'cloud');
  }
  const fx = new Effects();
  fx.audit(db, { userId: user.id, action: 'yedek', message: `Buluttan geri yükleme: ${input.pathname}` });
  fx.flush();
  restartForRestore();
  return c.json({ ok: true });
});

// ─── Fiş yazıcısı (lib/yazici.ts): kasa betiğinin bildirdiği Windows yazıcıları, seçilen ve kullanılan ────────────

function printerView() {
  const { reportedAt, printers, chosen, pick, etiketAdlari, yenidenAc } = fisYazicisi();
  return {
    reportedAt,
    printers,
    chosen,
    effective: pick.name,
    auto: pick.auto,
    // Yalnız etiket yazıcısı takılı mağazada; öbür kasalarda alanlar yok
    ...(etiketAdlari.size ? { labelPrinters: [...etiketAdlari] } : {}),
    ...(yenidenAc ? { reopen: true as const } : {}),
  };
}

adminRoutes.get('/yazici', (c) => {
  requirePermission(c.get('user'), 'ayar.yonet');
  return c.json(printerView());
});

/** Fiş yazıcısını seçer (null: kendiliğinden); kasa ekranı bir sonraki açılışta onu varsayılan yapar */
adminRoutes.put('/yazici', async (c) => {
  const user = c.get('user');
  requirePermission(user, 'ayar.yonet');
  const input = await body(c, z.object({ name: z.string().trim().min(1).max(200).nullable() }));
  const fx = new Effects();
  tx((t) => {
    updateSettings({ receiptPrinter: input.name }, t);
    fx.audit(t, { userId: user.id, action: 'ayar.yazici', message: input.name ? `Fiş yazıcısı: ${input.name}` : 'Fiş yazıcısı kendiliğinden seçilecek' });
    fx.emit({ topic: 'settings', kind: 'ayar.yazici', message: 'Fiş yazıcısı değişti', byUserId: user.id });
  });
  fx.flush();
  fisYazicisiDegisti();
  return c.json(printerView());
});

/**
 * Deneme fişi basıldı (Ayarlar ve yedek › Fiş yazıcısı ya da Yazarkasa POS › Kurulumu yap; arayüz yazdırma komutu
 * yazıcıya gidince bildirir). Karşılama sihirbazının Fiş adımını tamamlar (services/kurulum.ts); para ya da fişle ilgisi
 * yok, denetim kaydına yazılmaz
 */
adminRoutes.post('/yazici/deneme', async (c) => {
  const user = c.get('user');
  requirePermission(user, 'ayar.yonet');
  const input = await body(c, z.object({ how: z.enum(['direct', 'browser']) }));
  setSyncState(TEST_PRINT_KEY, { at: Date.now(), how: input.how, userId: user.id });
  const fx = new Effects();
  fx.emit({ topic: 'settings', kind: 'ayar.yazici', byUserId: user.id });
  fx.flush();
  return c.json({ ok: true });
});

// ─── Bağlantı bilgileri: ayarlar dosyasındaki dış sistem adresleri ve anahtarları (lib/ayar-dosyasi.ts) ──────────

/** Görünüm: ayar yetkisi; gizli anahtarların değeri hiç dönmez, yalnız tanımlı mı */
adminRoutes.get('/baglanti', (c) => {
  requirePermission(c.get('user'), 'ayar.yonet');
  return c.json(baglantiView());
});

/**
 * Bağlantı bilgileri, şube kurulumunun durumu (ladmin kurulum kodu, şube, hata; sync/kurulum-kodu.ts) ve Asil yönetim
 * panelinden gelen paket servis anahtarlarının durumu (sınama sonucu; değersiz, sync/platform-sinama.ts)
 */
const baglantiView = () => {
  const v = connectionView();
  // Şube profilinin kapısı (KP-12): kapısı kapalı kart (yurt dışında Token yazarkasası; mağazada ve yurt dışında paket
  // platformları ve site) görünümde yok. Profil varsayılansa görünüm aynen
  const p = kasaProfili();
  const groups = v.groups.every((g) => baglantiAcik(g.id, p)) ? v.groups : v.groups.filter((g) => baglantiAcik(g.id, p));
  return { ...v, groups, kurulum: kurulumGorunumu(), panel: panelGorunumu() };
};

/**
 * "Panelden şimdi al": Asil yönetim paneline bağlantı sorusunu bir kez hemen sorar, paket servis anahtarlarını uygular ve
 * bağlantıyı sınar (sync/baglanti-dagitim.ts `paneldenSimdiAl`). Bağlantı bilgilerini değiştirebilen kişi (yalnız patron):
 * gelen anahtar platformu kendiliğinden açabilir. En sık 30 saniyede bir (429). Anahtar ve mod değişimi kendi denetim
 * kaydını yazar; yanıt yalnız görünümdür (değer dönmez)
 */
adminRoutes.post('/baglanti/panelden-al', async (c) => {
  const user = c.get('user');
  requirePermission(user, 'ayar.yonet');
  if (user.role !== 'patron') throw new HttpError(403, 'Panelden almayı yalnız patron başlatır', 'patron_only');
  await paneldenSimdiAl();
  const fx = new Effects();
  fx.audit(db, { userId: user.id, action: 'senkron', message: `Paket servis anahtarları ${PANEL_ADI}nden istendi (Panelden şimdi al)` });
  fx.flush();
  return c.json(baglantiView());
});

/**
 * Yazma: yalnız patron (dış sistemin adresi ve anahtarı: yanlış adrese satış verisi gidebilir). Gövdede yalnız
 * değişenler: değer yazılır, boş ya da null satırı kaldırır. Bilinmeyen anahtar 400. Denetim kaydına anahtarların adı
 * (adresin yenisi de) yazılır, gizli değer yazılmaz. Bekçi dosyanın değiştiğini görüp sunucuyu yeniden başlatır
 */
adminRoutes.put('/baglanti', async (c) => {
  const user = c.get('user');
  requirePermission(user, 'ayar.yonet');
  if (user.role !== 'patron') throw new HttpError(403, 'Bağlantı bilgilerini yalnız patron değiştirir', 'patron_only');
  const file = settingsFile();
  if (!file) throw new HttpError(409, 'Bu kurulumda bağlantı bilgileri ayarlar dosyasından (.env) elle girilir', 'not_installed');
  const input = await body(c, z.object({ values: z.record(z.string().max(80), z.string().max(600).nullable()) }));
  const edits: Record<string, string | null> = {};
  for (const [key, raw] of Object.entries(input.values)) {
    const field = connField(key);
    if (!field) throw bad(`Bilinmeyen ayar: ${key}`, 'unknown_key');
    // Kapısı kapalı kartın anahtarı yazılmaz (KP-12; shared/profil-ekranlari.ts `PROFIL_BAGLANTILARI`)
    const kapi = PROFIL_BAGLANTILARI[CONN_GROUPS.find((g) => g.fields.some((f) => f.key === key))?.id ?? ''];
    if (kapi) profilKapisi(kapi);
    const r = checkConnValue(field, raw ?? '');
    if ('error' in r) throw bad(r.error, 'invalid_value');
    edits[key] = r.value;
  }
  if (!Object.keys(edits).length) return c.json({ ...baglantiView(), changed: [] as string[] });
  try {
    writeEnvEdits(file, edits);
  } catch (e) {
    throw new HttpError(500, `Ayarlar dosyasına yazılamadı: ${e instanceof Error ? e.message : String(e)}`, 'write_failed');
  }
  const said = Object.entries(edits).map(([k, v]) => (v == null ? `${k} kaldırıldı` : connField(k)!.kind === 'url' ? `${k}=${v}` : `${k} değişti`));
  const fx = new Effects();
  fx.audit(db, { userId: user.id, action: 'ayar.baglanti', message: `Bağlantı bilgileri: ${said.join(', ')}`, data: { keys: Object.keys(edits) } });
  fx.emit({ topic: 'settings', kind: 'ayar.baglanti', message: 'Bağlantı bilgileri değişti; AsilPOS yeniden başlıyor', byUserId: user.id });
  fx.flush();
  return c.json({ ...baglantiView(), changed: Object.keys(edits) });
});

// ─── Kasa açılışı: ladmin girişi ve şube seçimi (sync/ladmin-acilis.ts, docs/03-ENTEGRASYON.md §4d) ─────────────

/** Yalnız patron (Denemeyi bitir'le aynı); yazan uçlar onay kilidindeyken (çok hatalı PIN) çalışmaz */
function acilisPatronu(c: Context<AppEnv>, write = false): AuthUser {
  const user = c.get('user');
  requirePermission(user, 'ayar.yonet');
  if (user.role !== 'patron') throw new HttpError(403, 'Kasa açılışını yalnız patron yapar', 'patron_only');
  if (write) assertNotLocked('onay', clientKey(c), user.id);
  return user;
}

adminRoutes.get('/acilis', async (c) => c.json(await acilisDurumu(acilisPatronu(c))));

adminRoutes.post('/acilis/giris', async (c) => {
  const user = acilisPatronu(c, true);
  const input = await body(
    c,
    z.object({ eposta: z.string().trim().min(3).max(200), parola: z.string().min(1).max(200), kod: z.string().trim().max(64).optional(), adres: z.string().trim().max(300).optional() }),
  );
  return c.json(await acilisGiris(user, { eposta: input.eposta, parola: input.parola, kod: input.kod || undefined, adres: input.adres || undefined }));
});

adminRoutes.post('/acilis/bagla', async (c) => {
  const user = acilisPatronu(c, true);
  const input = await body(c, z.object({ sube: z.string().trim().regex(/^[a-z][a-z0-9-]{1,23}$/) }));
  return c.json(await acilisBagla(user, input));
});

adminRoutes.post('/acilis/ertele', (c) => c.json(acilisErtele(acilisPatronu(c, true))));

// ─── Deneme modu: "Denemeyi bitir, gerçek kullanıma başla" (services/deneme.ts) ──────────────────────────────

adminRoutes.get('/deneme', (c) => {
  const user = c.get('user');
  requirePermission(user, 'ayar.yonet');
  if (user.role !== 'patron') throw new HttpError(403, 'Denemeyi yalnız patron bitirir', 'patron_only');
  return c.json(denemeStatus(user));
});

/** Patronun kendi PIN'i (denemeyi bitirme, stok belgelerini geri getirme); deneme sınırı yetkili onayındaki gibi */
export function patronPiniDogrula(c: Context<AppEnv>, user: AuthUser, pin: string): void {
  const addr = clientKey(c);
  assertNotLocked('onay', addr, user.id);
  const me = db.select({ pinHash: schema.users.pinHash }).from(schema.users).where(eq(schema.users.id, user.id)).get();
  if (!me || !isValidPin(pin) || hashPin(pin) !== me.pinHash) {
    recordFailure('onay', addr, user);
    throw new HttpError(403, 'PIN hatalı: kendi PIN’inizi yazın', 'pin_invalid');
  }
  clearFailures('onay', addr, user.id);
}

/**
 * Yeni kasa (kapı açık): önce ladmin girişi ve şube (ya da internet yokken "Sonraya bırak"). Ağa çıkmaz; kapı
 * kapalıysa (canlı kasa, eski panel, yoklama yok) bugünkü gibi
 */
function ladminKapisi(): void {
  if (ladminGerekli()) throw new HttpError(409, 'Önce Yönetim konsolundaki asıl yönetici hesabıyla girip şubeyi seçin', 'ladmin_gerekli', { ertelenebilir: ertelenebilir() });
}

/**
 * Patron kendi PIN'iyle onaylar (deneme sınırı yetkili onayındaki gibi). Sıra: ön koşullar (patron, açık gün yok,
 * yeni PIN geçerli; `purgeReal` yalnız bütün gerçek günler bugünden önceyse) → yedek (alınamazsa hiçbir şey silinmez) → tek işlemde silme ve ayarlar. Gerçek
 * kullanım başladıktan sonra yalnız `already: true` döner, hiçbir şey silinmez
 */
adminRoutes.post('/deneme/bitir', async (c) => {
  const user = c.get('user');
  requirePermission(user, 'ayar.yonet');
  if (user.role !== 'patron') throw new HttpError(403, 'Denemeyi yalnız patron bitirir', 'patron_only');
  const input = await body(c, z.object({ pin: z.string().max(12), newPin: z.string().max(12).optional(), purgeReal: z.boolean().optional() }));
  patronPiniDogrula(c, user, input.pin);
  const newPin = input.newPin || undefined;
  const purgeReal = input.purgeReal === true;
  if (checkFinish(user, { newPin, purgeReal }).already) return c.json({ already: true, backup: null, deleted: null, closedUsers: [] });
  ladminKapisi();
  let backup: string;
  try {
    backup = await backupNamed('deneme-oncesi');
  } catch (e) {
    console.error('[deneme] yedek alınamadı', e);
    throw new HttpError(500, 'Yedek alınamadı; hiçbir şey silinmedi. Diskte yer olduğundan emin olup yeniden deneyin', 'backup_failed');
  }
  const result = finishDeneme(user, { newPin, purgeReal }, backup);
  if (!result.already) sessionsChanged();
  return c.json(result);
});

// Mağazanın denemesini stoğu ve sayımları koruyarak bitirme (services/deneme-stoklu.ts): önizleme, dosyası ve bitirme

/** Önizleme sorusu: yalnız patron. `purgeReal=1` yarım kalmış geçişte bitirmenin aynı adlı seçeneğidir */
function stokOnizlemesi(c: Context<AppEnv>) {
  const user = c.get('user');
  requirePermission(user, 'ayar.yonet');
  if (user.role !== 'patron') throw new HttpError(403, ileti('hata.deneme.patronBitirir'), 'patron_only');
  return denemeStokOnizlemesi(user, c.req.query('purgeReal') === '1');
}

adminRoutes.get('/deneme/bitir-stoklu', (c) => c.json(stokOnizlemesi(c)));

/** Önizlemenin listesi Excel dosyası olarak: başlıklar indirenin ekranının dilinde, biçim şubenin (`/audit.csv` gibi) */
adminRoutes.get('/deneme/bitir-stoklu.csv', (c) => {
  const { liste } = stokOnizlemesi(c);
  const profil = kasaProfili();
  const para = subeParasi(profil);
  const bicim = para ? csvBicimi(para.kesir) : TR_CSV;
  const dil = csvDili(c.req.query('dil'), fisDili(profil));
  const b = (k: DilAnahtari) => cevir(dil, k);
  const satirlar: CsvValue[][] = [
    [b('deneme.stok.csv.urun'), b('deneme.stok.csv.barkod'), b('deneme.stok.csv.kod'), b('deneme.stok.csv.yer'), b('deneme.stok.csv.once'), b('deneme.stok.csv.sonra'), b('deneme.stok.csv.neden'), b('deneme.stok.csv.not')],
    ...liste.map((x) => [
      x.name,
      x.barcode ?? '',
      x.sku ?? '',
      x.depo?.name ?? b('stok.yer.magaza'),
      x.once,
      x.sonra,
      b(`deneme.stok.neden.${x.neden}`),
      x.belirsiz ? b('deneme.stok.belirsiz') : x.rafaBak ? b('deneme.stok.rafaBak') : '',
    ]),
  ];
  c.header('content-type', 'text/csv; charset=utf-8');
  c.header('content-disposition', `attachment; filename="asilpos-${b('deneme.stok.csv.dosya')}-${istanbulParts(Date.now()).date}.csv"`);
  return c.body(toCsv(satirlar, bicim));
});

/**
 * Sıra: patronun PIN'i → retler (services/deneme-stoklu.ts `stokluBitirmeDenetimi`) → ladmin kapısı → doğrulanmış yedek →
 * tek işlemde bitirme; retler işlemin içinde yeniden bakılır. Herhangi biri tutmazsa hiçbir şey silinmez
 */
adminRoutes.post('/deneme/bitir-stoklu', async (c) => {
  const user = c.get('user');
  requirePermission(user, 'ayar.yonet');
  if (user.role !== 'patron') throw new HttpError(403, ileti('hata.deneme.patronBitirir'), 'patron_only');
  const g = await body(
    c,
    z.object({ pin: z.string().max(12), newPin: z.string().max(12).optional(), purgeReal: z.boolean().optional(), parmak: z.string().max(64).optional(), gordum: z.boolean().optional() }),
  );
  patronPiniDogrula(c, user, g.pin);
  const input = { newPin: g.newPin || undefined, purgeReal: g.purgeReal === true, parmak: g.parmak, gordum: g.gordum === true };
  return c.json(await stokluBitir(user, input));
});

/**
 * Kasadaki ve Uzaktan'daki bitirmenin ortak sırası. `yedekten`: doğrulanmış yedek alındı, henüz hiçbir şey silinmedi;
 * döndürdüğü iz bitirmenin denetim satırına girer. Ladmin kapısı kasadaki pencerenindir: uzaktan yolu sahibin imzalı
 * komutu açar (`uzaktan` yalnız süreç içi uçtan gelir, `stokluBitirmeDenetimi` kimliği yeniden denetler), kapının
 * istediği giriş uzaktan yapılamaz
 */
async function stokluBitir(user: AuthUser, input: StokluBitirmeGirdisi, yedekten?: (dosya: string) => Promise<UzaktanKayit | undefined>): Promise<StokluBitirmeSonucu> {
  if (stokluBitirmeDenetimi(user, input).already) return { already: true, backup: null, deleted: null, closedUsers: [] };
  if (!input.uzaktan) ladminKapisi();
  let backup: string;
  try {
    backup = await dogrulanmisYedek('deneme-oncesi');
  } catch (e) {
    console.error('[deneme] yedek alınamadı', e);
    throw new HttpError(500, ileti('hata.yedek.alinamadi'), 'backup_failed');
  }
  const kayit = await yedekten?.(backup);
  const result = denemeyiStokluBitir(user, kayit ? { ...input, kayit } : input, backup);
  if (result.already) yedegiBirak(backup);
  else sessionsChanged();
  return result;
}

// AsilPOS Uzaktan'ın `deneme.bitir` komutu (services/deneme-uzaktan.ts): yalnız süreç içi isteğin sahip kimliği girer, ağdan
// gelen istek ve kasadaki hesaplar 403 alır. Stoğu silen yol, gün silme ve kafenin bitirmesi bu kimliği reddeder

adminRoutes.post('/deneme/uzaktan/onizle', (c) => c.json(uzaktanOnizle(c.get('user'))));

/** Buluta yükleme bitirmeyi en çok bu kadar bekletir; sürerse arkada biter, sonuç "doğrulanamadı" der */
const BULUT_BEKLE_MS = 2 * 60_000;

adminRoutes.post('/deneme/uzaktan/bitir', async (c) => {
  const user = c.get('user');
  const g = await body(c, z.object({ iz: z.string().max(64), gordum: z.boolean().optional(), onay: z.string().max(200), komut: z.string().regex(KOMUT_ID_RE).optional() }));
  return c.json(
    await uzaktanBitir(user, { iz: g.iz, gordum: g.gordum === true, onay: g.onay }, async (input) => {
      let bulut: BulutKopyasi = 'yok';
      const sonuc = await stokluBitir(user, input, async (dosya) => {
        const kayit = () => (g.komut ? { komut: g.komut, bulut } : undefined);
        if (!cloudEnabled()) return kayit();
        let sayac: ReturnType<typeof setTimeout> | undefined;
        const sure = new Promise<'gitmedi'>((ok) => (sayac = setTimeout(() => ok('gitmedi'), BULUT_BEKLE_MS)));
        const yukle = uploadBackup(dosya).then(
          () => 'gitti' as const,
          () => 'gitmedi' as const,
        );
        bulut = await Promise.race([yukle, sure]);
        clearTimeout(sayac);
        return kayit();
      });
      return { sonuc, bulut };
    }),
  );
});

// Temiz başlangıç: denemeyi mağazanın stoğunu ve sayımlarını da silerek bitirme (services/deneme-temiz.ts). Kendi ucu, kendi
// parmak izi ve yazılı onayı vardır; yukarıdaki uçların hiçbiri stoğu silmez

adminRoutes.get('/deneme/temiz-baslangic', (c) => {
  const user = c.get('user');
  requirePermission(user, 'ayar.yonet');
  return c.json(temizOnizleme(user));
});

/** Sıra `bitir-stoklu` gibi: PIN → yazılı onay ve retler → ladmin kapısı → doğrulanmış yedek → tek işlemde silme */
adminRoutes.post('/deneme/temiz-baslangic', async (c) => {
  const user = c.get('user');
  requirePermission(user, 'ayar.yonet');
  if (user.role !== 'patron') throw new HttpError(403, ileti('hata.deneme.patronBitirir'), 'patron_only');
  const g = await body(c, z.object({ pin: z.string().max(12), newPin: z.string().max(12).optional(), stokSil: z.boolean().optional(), soz: z.string().max(60).optional(), parmak: z.string().max(64).optional() }));
  patronPiniDogrula(c, user, g.pin);
  const input = { newPin: g.newPin || undefined, stokSil: g.stokSil, soz: g.soz, parmak: g.parmak };
  if (temizDenetimi(user, input).already) return c.json({ already: true, backup: null, deleted: null, closedUsers: [] });
  ladminKapisi();
  let backup: string;
  try {
    backup = await dogrulanmisYedek('deneme-oncesi');
  } catch (e) {
    console.error('[deneme] yedek alınamadı', e);
    throw new HttpError(500, ileti('hata.yedek.alinamadi'), 'backup_failed');
  }
  const result = temizBaslat(user, input, backup);
  if (result.already) yedegiBirak(backup);
  else sessionsChanged();
  return c.json(result);
});

