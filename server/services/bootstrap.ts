import { asc, eq } from 'drizzle-orm';
import type { AcilisYaniti, BootstrapDTO, MeDTO, OptionGroupDTO } from '@shared/types';
import { type DB, schema, type Tx } from '../db/client';
import { type AuthUser, can } from '../lib/auth';
import { env } from '../env';
import { getPublicSettings, getSettings, getSyncState, okcAutoOn, trainingDayNow, trainingMode } from '../lib/settings';
import { siteKaraokeOn } from '../sync/laffogato-karaoke';
import { localStampsOn, siteBranch, siteLinked, siteSigned } from '../sync/laffogato-link';
import { panelMenuKipi } from '../sync/panel-menu';
import { historyBoot } from '@shared/gecmis';
import { historyStore } from '../sync/modpos';
import { merkezBranch } from '../sync/merkez';
import { kasaSubesi, subeAdi } from '../lib/sube';
import { logoAlani } from '../lib/isletme-logosu';
import { acilisProfili } from '../lib/profil';
import { islemKoduAcik } from '@shared/profil';
import { acilisBekliyor } from '../sync/acilis-kasa';
import { externalMealPlanFor } from '../okc/yemek-harici';
import { paraUyarisiVar } from '../okc/para-uyarisi';
import { autoEodForecast } from '../okc/service';
import { tahsilatYolu } from '@shared/yemek-karti';
import { ekAcik, kapiAcik, odemeCinsiAcik } from '@shared/profil-ekranlari';
import { dayToDTO } from './days';
import { fisYazicisi } from './fis-yazicisi';
import { getOpenDay } from './orders';
import { acilisUrunleri, urunGorunumu } from './urun-katalogu';

/** Oturumdaki kişi. `dil` yalnız kişinin dili belliyse gider: seçmemiş kişinin yanıtı bayt bayt eskisi (tests/kisi-dili-kafe-sabit.test.ts) */
export function meDTO(u: AuthUser): MeDTO {
  return { id: u.id, name: u.name, role: u.role, color: u.color, permissions: [...u.permissions], maxDiscountPct: u.maxDiscountPct, ...(u.dil ? { dil: u.dil } : {}) };
}

/** Ürün listesi server/services/urun-katalogu.ts'te (KP-14): Yönetim › Ürünler ve açılış verisi aynı işlevi okur */
export { menuProducts } from './urun-katalogu';

export function menuOptionGroups(t: Tx | DB): OptionGroupDTO[] {
  const items = t.select().from(schema.optionItems).where(eq(schema.optionItems.active, true)).orderBy(asc(schema.optionItems.sort)).all();
  return t
    .select()
    .from(schema.optionGroups)
    .where(eq(schema.optionGroups.active, true))
    .orderBy(asc(schema.optionGroups.sort))
    .all()
    .map((g) => ({
      id: g.id,
      name: g.name,
      kind: g.kind,
      required: g.required,
      maxSelect: g.maxSelect,
      extKey: g.extKey,
      items: items
        .filter((i) => i.groupId === g.id)
        .map((i) => ({ id: i.id, name: i.name, code: i.code, price: i.price, isDefault: i.isDefault, maxQty: i.maxQty, allergens: i.allergens, soldOut: i.soldOut })),
    }));
}

/**
 * Açılış verisi. Mağaza kasasında ürün listesi yerine `urunIsareti` (KP-14); `urunlerIcinde`: liste yine de içinde (AsilPOS
 * Uzaktan'ın özeti, server/sync/cloud.ts: Uzaktan ürünleri açılış verisinden okur, mağaza kasasının ürün ucuna ulaşmaz)
 */
export function bootstrap(t: Tx | DB, user: AuthUser, secenek: { urunlerIcinde: true }): BootstrapDTO;
export function bootstrap(t: Tx | DB, user: AuthUser, secenek?: { urunlerIcinde?: boolean }): AcilisYaniti;
export function bootstrap(t: Tx | DB, user: AuthUser, secenek: { urunlerIcinde?: boolean } = {}): AcilisYaniti {
  const profil = acilisProfili(t);
  // Şube profilinin kapıları (KP-12; shared/profil-ekranlari.ts): mağaza şubesinde masa planı yok (masasız kip), Türkiye
  // dışında ModPOS geçmişi yok; yemek kartı türleri mağazada ve yurt dışında listede yok. Profil varsayılansa hepsi açık
  const masa = kapiAcik('masa', profil);
  // AsilPOS öncesi günler (ModPOS): yalnız varsa; Raporlar "Bugün" iken Tarih seç ipucunu bundan yazar. Ağ yok, yerel kayıt
  const history = kapiAcik('oncekiDonem', profil) ? historyBoot(historyStore()) : null;
  return {
    me: meDTO(user),
    settings: getPublicSettings(),
    sections: masa ? t.select().from(schema.sections).where(eq(schema.sections.active, true)).orderBy(asc(schema.sections.sort)).all() : [],
    tables: masa
      ? t
        .select()
        .from(schema.tables)
        .where(eq(schema.tables.active, true))
        .orderBy(asc(schema.tables.sort))
        .all()
        .map((x) => ({
          id: x.id,
          sectionId: x.sectionId,
          name: x.name,
          seats: x.seats,
          shape: x.shape,
          x: x.x,
          y: x.y,
          w: x.w,
          h: x.h,
          kind: x.kind,
          hourlyRate: x.hourlyRate,
          siteTableCode: x.siteTableCode,
          qrCode: x.qrCode,
          sort: x.sort,
        }))
      : [],
    stations: t
      .select()
      .from(schema.stations)
      .where(eq(schema.stations.active, true))
      .orderBy(asc(schema.stations.sort))
      .all()
      .map((s) => ({ id: s.id, name: s.name, kind: s.kind, color: s.color })),
    categories: t
      .select()
      .from(schema.categories)
      .orderBy(asc(schema.categories.sort))
      .all()
      .map((c) => ({
        id: c.id,
        name: c.name,
        subtitle: c.subtitle,
        color: c.color,
        sort: c.sort,
        stationId: c.stationId,
        customizable: c.customizable,
        extKey: c.extKey,
        active: c.active,
      })),
    // Mağazada günlük porsiyon sayacı yok (KP-12): kafe iken yazılmış sayaç kayıtta kalır, satışta sayılmaz, ekranda görünmez.
    // Mağaza kasasında (KP-14) liste yerine işareti: liste GET /api/urunler'den koşullu (server/routes/urunler.ts); AsilPOS
    // Uzaktan'ın özeti listeyi bugünkü gibi taşır (`urunlerIcinde`)
    ...(ekAcik('magazaUrun', profil) && !secenek.urunlerIcinde
      ? { urunIsareti: urunGorunumu(t, can(user, 'rapor.maliyet')).isaret }
      : { products: acilisUrunleri(t, can(user, 'rapor.maliyet')) }),
    optionGroups: menuOptionGroups(t),
    paymentMethods: t
      .select()
      .from(schema.paymentMethods)
      .where(eq(schema.paymentMethods.active, true))
      .orderBy(asc(schema.paymentMethods.sort))
      .all()
      .filter((m) => odemeCinsiAcik(m.kind, profil))
      .map((m) => ({
        id: m.id,
        name: m.name,
        kind: m.kind,
        zField: m.zField,
        channel: m.channel,
        color: m.color,
        collectVia: tahsilatYolu(m),
        // İşlem kodu ayarı (KP-18): yalnız profili varsayılan olmayan kasada ve ayarlıysa; Türkiye'de anahtar yok
        ...(m.reference && islemKoduAcik(profil) ? { reference: m.reference } : {}),
      })),
    // Mağazada happy hour yok (KP-12): kayıtlar yerinde, fiyat tahmini de sunucu gibi indirimsiz (services/menu.ts)
    happyHours: kapiAcik('secenek', profil) ? t.select().from(schema.happyHours).all() : [],
    users: t
      .select()
      .from(schema.users)
      .orderBy(asc(schema.users.name))
      .all()
      .map((u) => ({ id: u.id, name: u.name, role: u.role, color: u.color, active: u.active })),
    day: dayToDTO(t, getOpenDay(t)),
    branch: merkezBranch(),
    branchName: subeAdi(),
    ...(history ? { history } : {}),
    // Şube profili (KP-4): yalnız varsayılan değilse; profili gelmeyen kasanın açılış verisi bugünkü gibi
    ...(profil ? { profil } : {}),
    // İşletmenin yüklediği logonun kimliği (fotoğrafsız ürün kartının yer tutucusu): yalnız logo varken
    ...logoAlani(),
    integrations: {
      okc: { provider: getSettings().okcProvider, mode: getSettings().okcMode, auto: okcAutoOn(), mealMethods: mealOnDevice(t), ...autoEodOf(getOpenDay(t)?.id), ...(!kapiAcik('yazarkasa', profil) && paraUyarisiVar() ? { paraUyarisi: true as const } : {}) },
      ...fisYazicisiAlanlari(),
      laffogatoPanel: siteSigned(),
      lafmaliyetPush: !!env.lafmaliyetUrl && env.lafmaliyetToken.length >= 32,
      // Site Türkiye kafesinin (KP-12): mağaza ve yurt dışı kasada adres yazılı olsa da bağlı sayılmaz (`siteLinked`)
      laffogatoUrl: siteLinked() ? env.laffogatoUrl : '',
      localStamps: localStampsOn(),
      siteKaraoke: siteKaraokeOn(),
      deneme: trainingMode(),
      // Şimdi kapanan gün eğitim günü mü (lafmaliyet'e gitmez): canlı kullanım başladıysa eğitim cihazında da gider
      trainingDay: trainingDayNow(),
      goLivePending: !trainingMode() && getSettings().liveSince == null,
      // Yalnız yeni kasada, ladmin doğrulaması sonraya bırakıldıysa (canlı kasada alan hiç yok)
      ...(acilisBekliyor() ? { acilisBekliyor: true } : {}),
      ...menuAlanlari(),
    },
    serverTime: Date.now(),
  };
}

/**
 * Menünün açılış verisindeki alanları (K8): ana şube mi (sitenin son imzalı okumasındaki `homeBranch`; yoksa alan yok),
 * "Menüyü yenile" anlamlı mı (site bağlı ya da menü panelden de geliyor: `karma` ya da `panel`), panelin adresi (yalnız
 * köken) ve şube; menü kaynağı panelle paylaşılıyorsa kipi (`menuKipi`, yalnız `karma` ve `panel`). Alanlar yalnız varken girer: menüsü yenilenmeyen kasanın açılış verisi bugünkü gibi kalır
 * (tests/acilis-marina.test.ts alan listesini denetler); istemci olmayan `menuYenile`'yi false sayar
 */
function menuAlanlari(): { anaSube?: boolean; menuYenile?: true; panel?: { adres: string; sube: string | null }; menuKipi?: 'karma' | 'panel' } {
  const home = getSyncState<{ homeBranch?: unknown }>('laffogato.menu')?.homeBranch;
  const sube = siteBranch();
  let adres: string | null = null;
  try {
    adres = env.lafmaliyetUrl ? new URL(env.lafmaliyetUrl).origin : null;
  } catch {
    adres = null;
  }
  const kip = panelMenuKipi();
  return {
    ...(siteLinked() && typeof home === 'string' && home && sube ? { anaSube: home === sube } : {}),
    // Menünün kaynağı panelle paylaşılıyorsa (`karma`) ya da panelse: ürünün nerede düzenleneceğini ekranlar söyler
    ...(kip !== 'site' ? { menuKipi: kip } : {}),
    ...(siteLinked() || kip !== 'site' ? { menuYenile: true as const } : {}),
    ...(adres ? { panel: { adres, sube: kasaSubesi() } } : {}),
  };
}

/**
 * Kasa bilgisayarında fiş yazıcısı var mı: kasa kısayolu (Windows) yazıcıları bildirdi ve kullanılacak biri belli.
 * Ödeme sonrası işyeri nüshası ve bilgi fişi yalnız o zaman kendiliğinden basılır (yazıcı yoksa sessizce atlanır).
 * Windows'un varsayılanı etiket yazıcısıysa (services/fis-yazicisi.ts `yenidenAc`) fiş rulo etikete gitmesin diye yok
 * sayılır; fiş doğrudan ağdaki yazıcıya gidiyorsa sürer, `receiptDirectOnly` tarayıcıya düşmesini önler (yalnız o durumda var)
 */
function fisYazicisiAlanlari(): Pick<BootstrapDTO['integrations'], 'receiptPrinter' | 'receiptDirectOnly'> {
  const { otomatikFis, yalnizDogrudan } = fisYazicisi();
  return { receiptPrinter: otomatikFis, ...(yalnizDogrudan ? { receiptDirectOnly: true as const } : {}) };
}

/**
 * Pavo'da gün açıkken sunucunun kararı: gün kapanınca banka gün sonu kendiliğinden alınacak mı (`autoEod`), alınmayacaksa
 * kısa neden (`autoEodReason`). Gün kapalıyken ve Pavo dışında alan yok (yalnız ekleme: eski istemci yok sayar)
 */
function autoEodOf(dayId: string | undefined): { autoEod?: boolean; autoEodReason?: string } {
  if (!dayId) return {};
  const f = autoEodForecast(dayId);
  if (!f) return {};
  return f.expected ? { autoEod: true } : { autoEod: false, ...(f.reason ? { autoEodReason: f.reason } : {}) };
}

/**
 * Kasada seçilince cihaza giden yemek kartı ödeme türleri: Pavo'da yalnız cihazın ödeme aracına eşlenenler (eşlenmemiş
 * yemek kartı cihaz yanıtında tanınmaz), Token ve eğitim cihazında hepsi; yazarkasa kapalıyken hiçbiri. Cihaz dışında
 * alınan yemek kartı (tahsilat yolu `harici`) yalnız cihaz fişi işlem başlatmadan kesebiliyorsa (`externalMealPlan`)
 */
function mealOnDevice(t: Tx | DB): string[] {
  const s = getSettings();
  if (s.okcProvider === 'kapali') return [];
  const meal = t.select().from(schema.paymentMethods).all().filter((m) => m.kind === 'yemek' && m.active);
  const mapped = new Set(Object.values(s.okcPavoMediatorMethods));
  return meal
    .filter((m) => (tahsilatYolu(m) === 'harici' ? externalMealPlanFor(m).send : s.okcProvider !== 'pavo' || mapped.has(m.id)))
    .map((m) => m.id);
}
