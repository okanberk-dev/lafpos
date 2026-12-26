import { eq, isNotNull, sql } from 'drizzle-orm';
import type { Dil } from '@shared/dil';
import { kilitliFark, profilImzasi, profilOku, type SubeProfili, VARSAYILAN_PROFIL, varsayilanProfilMi } from '@shared/profil';
import { ekAcik } from '@shared/profil-ekranlari';
import { profilDegisinceVergiKodu } from '@shared/vergi';
import { type DB, db, schema, tx, type Tx } from '../db/client';
import { Effects } from '../lib/effects';
import { paraProfiliniKur } from '../lib/para';
import { kasaProfili, kasaProfilSeviyesi, PROFIL_KEY, type ProfilKaydi, profilKaydi } from '../lib/profil';
import { ayarOnbelleginiBirak, magazaFisiniSadelestir, trainingDayNow, upgradeRoleSets } from '../lib/settings';
import { writeProfilSeviyesi } from '../lib/surum';
import { etiketTemeli } from '../services/etiket-raf';
import { etiketKoprusuAyarla } from '../services/etiket-yazici';
import { getOpenDay } from '../services/orders';
import { stokProfilDegisti } from '../services/stok';
import { magazaBarkodlariniYaz } from '../services/urun-katalogu';
import { retryCurrencyMismatch } from './lafmaliyet';
import { kurulumUyumu } from './sitesiz-kurulum';

/**
 * Şube profilinin Asil yönetim panelinden alınması (KP-4; docs/03-ENTEGRASYON.md §4i). Profil üç yanıtta gelir: kurulum
 * kodunun yanıtı ve Yönetim konsolu hesabıyla bağlama (üst düzeyde; server/sync/kurulum-kodu.ts) ve 10 dakikalık bağlantı
 * sorusu (server/sync/baglanti-dagitim.ts). Yeni istek ve zamanlayıcı yok (kural 6).
 *
 * - Alan yoksa değişiklik yok: uygulanmış profil düşmez, bağlantı kaldırılınca da (server/lib/profil.ts). Panel varsayılan
 *   şubede alanı hiç göndermediğinden geçerli yanıtta alanın yokluğu "şube varsayılanda" demektir: varsayılan dışı
 *   bekleyen (gün açıkken istenip geri alınan) düşer, uygulanan değişmez. Kurulum ya da bağlama başka şubeye geçirdiyse
 *   alansız yanıt yeni şubenin varsayılan profilidir (eski şubenin profili kasada kalmaz; kilit yine geçerli).
 * - Profili bir kez düzenlenmiş şube varsayılana dönünce panel varsayılanı açıkça gönderir (kafenin özellik kümesiyle);
 *   okuyucu onu alanı hiç gelmeyen kasanın profiline indirger: uygulanınca kayıt boşalır, açılış verisinde alan kalmaz;
 *   profili hiç uygulanmamış kasada değişiklik, denetim kaydı ve yayın yoktur.
 * - Gün açıkken gelen profil bekler (`bekleyen`), gün kapanınca uygulanır (bekleyen bağlantının emsali); gün kapalıyken
 *   (ilk kurulumda gün hiç açılmamışken de) hemen uygulanır.
 * - Kilit: kasada gerçek kullanımda açılmış bir adisyon ya da kapanmış gerçek bir gün varken ülke, para birimi ve iş türü
 *   değişmez; eldeki korunur, denetime uyarı (`profil.kilitli`). Eğitim günü sayılmaz. Dil, vergi ve özellikler kilitlenmez.
 * - Geçersiz profil bütünüyle uygulanmaz, eldeki korunur, denetime uyarı (`profil.gecersiz`).
 * Aynı uyarı her soruda yeniden yazılmaz (kayıttaki `uyarilan`).
 */

/**
 * Panelden şube profili geldi (işlem bitti; sonucu ne olursa olsun: uygulandı, aynı, kilitli, bekliyor): şubenin para
 * birimi artık gövdenin birimiyse para birimi uyuşmazlığıyla (409 `currency_mismatch`) bekleyen günler öne alınır (KP-8):
 * günlük denemeyi beklemezler, var olan zamanlayıcı gönderir (yeni istek yok; server/sync/lafmaliyet.ts
 * `retryCurrencyMismatch`). Alan yoksa şube varsayılanda: TRY
 */
function uyusmayanGunleriOneAl(paraBirimi: string) {
  try {
    retryCurrencyMismatch(paraBirimi);
  } catch (e) {
    console.warn('[profil] bekleyen günler öne alınamadı:', e instanceof Error ? e.message : e);
  }
}

export type ProfilSonucu = 'yok' | 'gecersiz' | 'kilitli' | 'ayni' | 'bekliyor' | 'uygulandi';

const say = (r: { n: number } | undefined) => Number(r?.n ?? 0);

/** Gerçek kullanım başladı mı: kapanmış gerçek gün ya da gerçek kullanımdaki açık günde adisyon (eğitim günü sayılmaz) */
export function gercekKullanim(t: Tx | DB = db): boolean {
  if (say(t.select({ n: sql<number>`count(*)` }).from(schema.businessDays).where(eq(schema.businessDays.trainingDay, false)).get())) return true;
  const acik = getOpenDay(t);
  if (!acik || trainingDayNow()) return false;
  return say(t.select({ n: sql<number>`count(*)` }).from(schema.orders).where(eq(schema.orders.dayId, acik.id)).get()) > 0;
}

function yaz(t: Tx, kayit: ProfilKaydi) {
  const now = Date.now();
  t.insert(schema.syncState)
    .values({ key: PROFIL_KEY, value: kayit, updatedAt: now })
    .onConflictDoUpdate({ target: schema.syncState.key, set: { value: kayit, updatedAt: now } })
    .run();
  // Ayarların profil kapıları (KP-12) sonraki okumada yeni profille
  ayarOnbelleginiBirak();
  // Profil seviyesi dosyası işlem bittikten sonra, kaydedilmiş hâlden (geri alınan işlem dosyayı değiştirmez)
  queueMicrotask(profilSeviyesiDosyasi);
}

let yazilan: { seviye: number; dil: Dil } | null = null;
/**
 * Kasanın gerektirdiği profil seviyesini veri klasörüne yazar (guncelleme/profil.json; profil seviyesi, shared/profil.ts):
 * bekçinin güncelleyicisi ve kurulum dosyaları seviyesi bundan düşük sürümü kurmaz. Profil varsayılansa (ya da hiç
 * gelmediyse) dosya silinir: hiçbir şey engellenmez. Uygulanan profilin dili de (Türkçe değilse) dosyada: kasa
 * bilgisayarının betikleri ondan okur. Seviyesi ve dili değişmeyen dosya yeniden yazılmaz; açılışta bir kez
 * (server/index.ts) ve profil kaydı değişince
 */
export function profilSeviyesiDosyasi(): void {
  const seviye = kasaProfilSeviyesi();
  const { dil } = kasaProfili();
  if (yazilan && seviye === yazilan.seviye && dil === yazilan.dil) return;
  if (writeProfilSeviyesi(seviye, undefined, undefined, dil)) yazilan = { seviye, dil };
}

/** Testler: bellekteki "yazılan" kayıt unutulur (sonraki çağrı dosyayı yeniden yazar) */
export function resetProfilSeviyesiDosyasi() {
  yazilan = null;
}

const ozet = (p: SubeProfili) => `${p.ulke}, ${p.isTuru}, ${p.paraBirimi}, dil ${p.dil}`;

/**
 * Şube profilinin vergi kodları değişince (KP-6b) saklı kodu yeni profilde geçersiz kalan ürünler: kod aynı işlemde yeni
 * profile taşınır (eski profilde muaf olan kod yeni profilin aynı orandaki muaf koduna; shared/vergi.ts
 * `profilDegisinceVergiKodu`) ve her ürün fiyat değişikliği gibi denetim kaydına yazılır (`menu.price`, eski → yeni). Muaf
 * ürün sessizce sıfır oranlıya dönmez. Yeni profilde vergi yoksa (Türkiye) ya da kodlu ürün yoksa hiçbir şey yazılmaz
 */
function vergiKodlariniTasi(t: Tx, fx: Effects, eski: SubeProfili, yeni: SubeProfili, now: number): void {
  if (!yeni.vergi) return;
  const P = schema.products;
  let n = 0;
  for (const p of t.select({ id: P.id, name: P.name, kdvRate: P.kdvRate, taxCode: P.taxCode }).from(P).where(isNotNull(P.taxCode)).all()) {
    const kod = profilDegisinceVergiKodu(eski, yeni, p.kdvRate, p.taxCode);
    if (kod === undefined) continue;
    t.update(P).set({ taxCode: kod, updatedAt: now }).where(eq(P.id, p.id)).run();
    fx.audit(t, {
      action: 'menu.price',
      severity: 'uyari',
      entity: 'product',
      entityId: p.id,
      message: `Şube profilinin vergi kodları değişti: ${p.name} vergi kodu ${p.taxCode} → ${kod ?? 'yok'} (KDV %${p.kdvRate})`,
      data: { from: { taxCode: p.taxCode }, to: { taxCode: kod } },
    });
    n++;
  }
  if (n) fx.emit({ topic: 'menu', kind: 'product.updated' });
}

function uygula(t: Tx, fx: Effects, yeni: SubeProfili, now: number) {
  const onceki = kasaProfili(t);
  const stokVardi = ekAcik('magazaStok', onceki);
  // Varsayılana dönüş kaydı boşaltır: profil hiç gelmemiş kasanınkiyle aynı
  yaz(t, { uygulanan: varsayilanProfilMi(yeni) ? null : yeni, bekleyen: null, at: now, uyarilan: null });
  // Mağaza kasasının stok defteri stok açılınca başlar, kapanınca başı silinir (KP-16a; kafede hiçbir şey)
  stokProfilDegisti(t, stokVardi, ekAcik('magazaStok', kasaProfili(t)), now);
  vergiKodlariniTasi(t, fx, onceki, yeni, now);
  // Mağazaya geçen kasada kafe döneminin barkodları okutmanın biçimine çevrilir (KP-14; kafede hiçbir şey)
  if (magazaBarkodlariniYaz(t, fx, now)) fx.emit({ topic: 'menu', kind: 'product.updated' });
  fx.audit(t, {
    action: 'profil.uygulandi',
    severity: 'uyari',
    entity: 'settings',
    entityId: 'profil',
    message: `Şube profili Asil yönetim panelinden uygulandı (gün kapalıyken): ${ozet(yeni)}`,
    data: { profil: yeni },
  });
  fx.emit({ topic: 'settings', kind: 'settings.updated' });
}

/** Kilitli alanı değiştiren profil reddedilir; bekleyen de düşer (panelin şimdiki isteği o değil) */
function reddet(t: Tx, fx: Effects, k: ProfilKaydi, yeni: SubeProfili, eldeki: SubeProfili, now: number) {
  const imza = `kilitli:${profilImzasi(yeni)}`;
  const alanlar = kilitliFark(eldeki, yeni);
  if (k.uyarilan !== imza) {
    fx.audit(t, {
      action: 'profil.kilitli',
      severity: 'uyari',
      entity: 'settings',
      entityId: 'profil',
      message: `Asil yönetim paneli şube profilini değiştirmek istedi (${alanlar.map((a) => `${a}: ${eldeki[a]} → ${yeni[a]}`).join(', ')}) ama kasa gerçek kullanımda; eldeki profil korundu`,
      data: { alanlar, eldeki: ozet(eldeki), istenen: ozet(yeni) },
    });
  }
  if (k.uyarilan !== imza || k.bekleyen) yaz(t, { ...k, bekleyen: null, at: now, uyarilan: imza });
}

/**
 * Yanıttaki profil (ham; `undefined` alan yok) okunur ve saklanır. Uygulanınca açık ekranlar ayarları yeniden alsın diye
 * `settings` konusu yayılır. Saklama tek işlemde, olaylar işlem bittikten sonra
 */
export function profilHaber(ham: unknown, now = Date.now()): ProfilSonucu {
  const r = profilOku(ham);
  if (r.durum === 'yok') return 'yok';
  const fx = new Effects();
  const sonuc = tx((t): ProfilSonucu => {
    const k = profilKaydi(t);
    if (r.durum === 'gecersiz') {
      const imza = `gecersiz:${r.neden}`;
      if (k.uyarilan !== imza) {
        fx.audit(t, {
          action: 'profil.gecersiz',
          severity: 'uyari',
          entity: 'settings',
          entityId: 'profil',
          message: `Asil yönetim panelinden gelen şube profili anlaşılmadı (${r.neden}); eldeki profil korundu`,
          data: { neden: r.neden },
        });
        yaz(t, { ...k, uyarilan: imza });
      }
      return 'gecersiz';
    }
    const yeni = r.profil;
    const eldeki = k.uygulanan ?? VARSAYILAN_PROFIL;
    if (profilImzasi(yeni) === profilImzasi(eldeki)) {
      // Panel bekleyen değişikliği geri aldı ya da eskiden uyarılan durum düzeldi; hiç kayıt yoksa bir şey yazılmaz
      if (k.bekleyen || k.uyarilan) yaz(t, { ...k, bekleyen: null, uyarilan: null, at: now });
      return 'ayni';
    }
    if (kilitliFark(eldeki, yeni).length && gercekKullanim(t)) {
      reddet(t, fx, k, yeni, eldeki, now);
      return 'kilitli';
    }
    if (getOpenDay(t)) {
      if (!k.bekleyen || profilImzasi(k.bekleyen) !== profilImzasi(yeni) || k.uyarilan) yaz(t, { ...k, bekleyen: yeni, uyarilan: null, at: now });
      return 'bekliyor';
    }
    uygula(t, fx, yeni, now);
    return 'uygulandi';
  });
  // Para biçimi işlem bittikten sonra kaydedilmiş profilden (KP-5a; server/lib/para.ts), açık ekranlar `settings` olayıyla
  // açılış verisini yeniden almadan önce
  if (sonuc === 'uygulandi') paraProfiliniKur();
  if (sonuc === 'uygulandi') ekYetkileriniEkle();
  // Dili Türkçe olmayan mağazanın sade fişi (bir kez); açık ekranlar ayarı aşağıdaki `settings` olayıyla alır
  if (sonuc === 'uygulandi') magazaFisiniSadelestir();
  // Etiket basımı şimdi açıldıysa raftaki etiketler bugünkü fiyatla başlar (bir kez); yazıcının köprüsü kapısıyla açılır, kapanır
  if (sonuc === 'uygulandi') etiketTemeli();
  if (sonuc === 'uygulandi') etiketKoprusuAyarla();
  if (r.durum === 'gecerli') uyusmayanGunleriOneAl(r.profil.paraBirimi);
  fx.flush();
  return sonuc;
}

/**
 * Geçerli yanıtta alan yok: panelde şube varsayılanda. Uygulanan profil değişmez; varsayılan dışı bekleyen geri alınmıştır,
 * düşer (varsayılan bekleyen, yani şube değişiminden kalan dönüş, alanın yokluğuyla uyuşur ve kalır)
 */
function alanYok(now: number): ProfilSonucu {
  uyusmayanGunleriOneAl(VARSAYILAN_PROFIL.paraBirimi);
  const geriAlindi = (k: ProfilKaydi) => !!k.bekleyen && !varsayilanProfilMi(k.bekleyen);
  if (!geriAlindi(profilKaydi())) return 'yok';
  tx((t) => {
    const k = profilKaydi(t);
    if (geriAlindi(k)) yaz(t, { ...k, bekleyen: null, at: now });
  });
  return 'yok';
}

/** Bağlantı sorusunun yanıtından: yalnız geçerli yanıtta (`ok: true`); alan yoksa uygulanan değişmez, bekleyen düşer */
export function profilYanittanHaber(json: unknown, now = Date.now()): ProfilSonucu {
  if (!json || typeof json !== 'object' || (json as { ok?: unknown }).ok !== true) return 'yok';
  const ham = (json as { profil?: unknown }).profil;
  const sonuc = ham === undefined ? alanYok(now) : profilHaber(ham, now);
  // Sonradan gelen profil kurulumu değiştirmez; kasanın kurulduğundan başkaysa yöneticiye uyarı (KP-12)
  if (sonuc === 'uygulandi') kurulumUyumuDene(now);
  return sonuc;
}

/**
 * Profil uygulandıktan sonra (işlem bittikten sonra, para biçiminden sonra): profil ekine bağlı sonradan eklenen yetkiler
 * kayıtlı rol setlerine bir kez (ör. mağazanın iadesi, KP-17a; server/lib/settings.ts `upgradeRoleSets`). Kafede ek
 * kapalıdır: hiçbir şey yazılmaz
 */
function ekYetkileriniEkle() {
  upgradeRoleSets();
}

function kurulumUyumuDene(now: number) {
  try {
    kurulumUyumu(db, now);
  } catch (e) {
    console.warn('[profil] kurulum uyumu denetlenemedi:', e instanceof Error ? e.message : e);
  }
}

/**
 * Kurulum kodunun ve Yönetim konsolu hesabıyla bağlamanın yanıtından (şube kilitli değilken; server/sync/kurulum-kodu.ts).
 * Alan varsa okunur. Yoksa ve kasa başka şubeye geçtiyse yeni şubenin profili varsayılandır (gün açıksa bekler, gerçek
 * kullanımda ülke, para birimi ve iş türü yine kilitli); şube aynıysa bağlantı sorusundaki gibi yalnız bekleyen düşer
 */
export function profilKurulumdan(answer: { profil?: unknown }, subeDegisti: boolean, now = Date.now()): ProfilSonucu {
  if ('profil' in answer) return profilHaber(answer.profil, now);
  return subeDegisti ? profilHaber(VARSAYILAN_PROFIL, now) : alanYok(now);
}

/**
 * Bekleyen profili uygular: yalnız gün kapalıyken (gün kapanınca ve bağlantı turunda çağrılır). Bu arada gerçek kullanım
 * başladıysa ve profil kilitli alanı değiştiriyorsa reddedilir
 */
export function applyPendingProfil(now = Date.now()): boolean {
  if (!profilKaydi().bekleyen) return false;
  const fx = new Effects();
  const uygulandi = tx((t) => {
    const k = profilKaydi(t);
    if (!k.bekleyen || getOpenDay(t)) return false;
    const eldeki = k.uygulanan ?? VARSAYILAN_PROFIL;
    if (kilitliFark(eldeki, k.bekleyen).length && gercekKullanim(t)) {
      reddet(t, fx, k, k.bekleyen, eldeki, now);
      return false;
    }
    uygula(t, fx, k.bekleyen, now);
    return true;
  });
  if (uygulandi) paraProfiliniKur();
  if (uygulandi) ekYetkileriniEkle();
  if (uygulandi) magazaFisiniSadelestir();
  if (uygulandi) etiketTemeli();
  if (uygulandi) etiketKoprusuAyarla();
  fx.flush();
  if (uygulandi) kurulumUyumuDene(now);
  return uygulandi;
}
