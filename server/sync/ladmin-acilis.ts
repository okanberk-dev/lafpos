import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { type AcilisDurumDTO, type AcilisSubeDTO, KURULU_NEDEN } from '@shared/acilis';
import { checkConnValue, connField, VARSAYILAN_PANEL_ADRESI } from '@shared/baglanti';
import { eq } from 'drizzle-orm';
import { db, schema } from '../db/client';
import { env } from '../env';
import { connectionView } from '../lib/ayar-dosyasi';
import type { AuthUser } from '../lib/auth';
import { Effects } from '../lib/effects';
import { HttpError } from '../lib/http';
import { getSettings, setSyncState } from '../lib/settings';
import { MIN_SECRET_LENGTH, signedHeaders } from '../lib/signature';
import { bekleyenOzet } from '../services/ilk-personel';
import { ACILIS_YOLLARI, type AcilisDogrulama, DOGRULAMA_KEY, dogrulama, kasaAlani, personelAlinir, yeniKasa } from './acilis-kasa';
import { ilkPersoneliAl, KOD_DOSYASI, kurulumuUygula, readKodFile, readRedeemAnswer } from './kurulum-kodu';

/**
 * Kasa açılışı: ladmin girişi ve şube seçimi (docs/03-ENTEGRASYON.md §4d; panelin sözleşmesi lafmaliyet
 * docs/ASILPOS.md › Kasa açılışı). Yeni kurulan kasa "Denemeyi bitir, gerçek kullanıma başla" derken asıl yöneticinin
 * ladmin e-postası ve parolasıyla girer, şubesini seçer; kasa şubeye bağlanır (bağlantı bilgileri kurulum kodunun
 * yoluyla yazılır), ilk personelin PIN'leri özet olarak iner. Kurulu (başka kasası olan) şube seçilemez; bilgisayar
 * değişikliği yalnız Yönetim konsolundan ("Kasayı serbest bırak").
 *
 * Kapı: yeni akış yalnız yerel koşullar (acilis-kasa.ts `yeniKasa`) ve panelin açılış ucu yanıt veriyorsa devrededir.
 * Panel, pencere açılınca (GET /api/admin/acilis, patronun işlemi) bir kez yoklanır: açılış ucu panelin kendi JSON'uyla
 * yanıt verirse "var", panelin JSON'u olmayan 404 (eski panel) "yok", yanıt yoksa "ağ". "Denemeyi bitir" ağa çıkmaz:
 * yoklamanın bellekteki sonucunu okur; yoklama yoksa (eski arayüz, doğrudan API) bugünkü gibidir.
 *
 * Parola, belirteç ve düz PIN yalnız bellekte: günlüğe, denetim kaydına, sync_state'e ve ayarlar dosyasına yazılmaz.
 * Belirteç kasa oturumuna bağlıdır ve 15 dakika geçerlidir. Kasa bir şubenin anahtarını taşıyorsa (LAFMALIYET_SYNC_SECRET)
 * giriş ve bağlama istekleri bugünkü imzayla da imzalanır: panel "bu kasa" diyebilir.
 */

const BELIRTEC_MS = 15 * 60_000;
/** Panelin yanıtı ("var" ya da "yok") bu kadar süre yeniden sorulmaz; ağ hatası hemen yeniden sorulur */
const YOKLAMA_MS = 2 * 60_000;
const ZAMAN_ASIMI_MS = 15_000;
const BRANCH_RE = /^[a-z][a-z0-9-]{1,23}$/;

export const AG_METNI = 'Yönetim konsoluna ulaşılamadı: internet bağlantısını denetleyip yeniden deneyin. İnternet yoksa sonraya bırakabilirsiniz';

interface Oturum {
  belirtec: string;
  adres: string;
  kisi: string;
  subeler: AcilisSubeDTO[];
  at: number;
}

/** Kasa oturumu (PIN girişi) başına belirteç: yalnız bellekte */
const oturumlar = new Map<string, Oturum>();
/** Panelin açılış ucunun son yoklaması (çözülen adres için) */
let yoklama: { adres: string; durum: 'var' | 'yok' | 'ag'; at: number } | null = null;
/** Son deneme (yoklama, giriş ya da bağlama) ağ hatasıyla bitti: yalnız o zaman sonraya bırakılabilir */
let sonAg = false;

/** Testler için: bellekteki durum sıfırlanır (sunucunun yeniden başlaması gibi) */
export function acilisBelleginiSil() {
  oturumlar.clear();
  yoklama = null;
  sonAg = false;
}

/** Panelin kökü: LAFMALIYET_URL, yoksa kurulum kodu dosyasındaki adres (kullanılmış dosyada da), yoksa yerleşik adres */
export function panelAdresi(dataDir = env.dataDir): string {
  try {
    if (env.lafmaliyetUrl) return new URL(env.lafmaliyetUrl).origin;
  } catch {
    // bozuk adres: sıradaki
  }
  for (const name of [KOD_DOSYASI, `${KOD_DOSYASI}.kullanildi`]) {
    const file = resolve(dataDir, name);
    try {
      if (existsSync(file)) {
        const code = readKodFile(readFileSync(file, 'utf8'));
        if (code) return code.adres;
      }
    } catch {
      // okunamadı: sıradaki
    }
  }
  return VARSAYILAN_PANEL_ADRESI;
}

/** Ekrandan yazılan adres: https (yerel ağda http), yalnız kök; yönetim konsolunun adresi olamaz */
function adresDenetle(raw: string): string {
  const r = checkConnValue(connField('LAFMALIYET_URL')!, raw);
  if ('error' in r) throw new HttpError(422, r.error, 'adres_gecersiz');
  if (!r.value) throw new HttpError(422, 'Adres: https:// ile başlayan panel adresini yazın', 'adres_gecersiz');
  return r.value;
}

const panelJsonu = (j: Record<string, unknown> | null): j is Record<string, unknown> & { ok: false; error: string } => !!j && j.ok === false && typeof j.error === 'string';

/** Panelin `mesaj`'ı ekranda gösterilebilir hâle: tek satır, en çok 200 karakter; yoksa null */
const temiz = (v: unknown) => (typeof v === 'string' && v.trim() ? v.replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, 200) : null);

/** Panele POST: JSON, yönlendirme izlenmez, 15 sn. Kasa bir şubenin anahtarını taşıyorsa imzalı. Ağ hatası fırlatır */
async function panelPost(adres: string, yol: string, body: unknown, imzali: boolean): Promise<{ status: number; json: Record<string, unknown> | null }> {
  const url = new URL(yol, adres);
  const raw = JSON.stringify(body);
  const secret = env.lafmaliyetToken;
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'content-type': 'application/json', accept: 'application/json', ...(imzali && secret.length >= MIN_SECRET_LENGTH ? signedHeaders(secret, 'POST', url, raw) : {}) },
    body: raw,
    signal: AbortSignal.timeout(ZAMAN_ASIMI_MS),
    redirect: 'manual',
  });
  const json = (await res.json().catch(() => null)) as unknown;
  return { status: res.status, json: json && typeof json === 'object' && !Array.isArray(json) ? (json as Record<string, unknown>) : null };
}

/**
 * Panelin açılış ucu var mı: boş gövdeyle giriş ucu sorulur (panel gövdeyi denetleyip 400 `gecersiz` döner, hiçbir
 * sayaca ve kayda dokunmaz). Panelin kendi JSON'u "var", JSON'u olmayan 404 ya da başka yanıt "yok" (eski panel, yanlış
 * adres: bugünkü davranış), 5xx ve ağ hatası "ag"
 */
async function panelYokla(adres: string, now: number): Promise<'var' | 'yok' | 'ag'> {
  if (yoklama && yoklama.adres === adres && yoklama.durum !== 'ag' && now - yoklama.at < YOKLAMA_MS) return yoklama.durum;
  let durum: 'var' | 'yok' | 'ag';
  try {
    const r = await panelPost(adres, ACILIS_YOLLARI.giris, {}, false);
    durum = panelJsonu(r.json) ? 'var' : r.status >= 500 ? 'ag' : 'yok';
  } catch {
    durum = 'ag';
  }
  yoklama = { adres, durum, at: now };
  sonAg = durum === 'ag';
  return durum;
}

/**
 * "Denemeyi bitir" ladmin girişini ister mi (409 `ladmin_gerekli`): kapı açık ve doğrulama yok. Ağa çıkmaz: panelin
 * yoklaması pencere açılınca yapılmıştır; yoklama yoksa ya da panel eskiyse bugünkü gibi
 */
export function ladminGerekli(): boolean {
  if (!yoklama || yoklama.durum === 'yok') return false;
  if (!yeniKasa()) return false;
  return !dogrulama();
}

/** Son deneme ağ hatasıyla mı bitti (pencere "Sonraya bırak"ı gösterir) */
export const ertelenebilir = () => sonAg && !dogrulama();

function oturumAl(sessionId: string, now: number): Oturum | null {
  const o = oturumlar.get(sessionId);
  if (!o) return null;
  if (now - o.at >= BELIRTEC_MS) {
    oturumlar.delete(sessionId);
    return null;
  }
  return o;
}

/** Panelin şube satırı → kasanın satırı. Kurulu satırın nedeni kasanın sözüyle ("değiştirmek için Yönetim konsolu") */
function subeSatiri(raw: unknown): AcilisSubeDTO | null {
  if (!raw || typeof raw !== 'object') return null;
  const o = raw as Record<string, unknown>;
  const ad = temiz(o.ad);
  if (typeof o.id !== 'string' || !BRANCH_RE.test(o.id) || !ad) return null;
  const kasa = (o.kasa && typeof o.kasa === 'object' ? o.kasa : {}) as Record<string, unknown>;
  const kurulu = kasa.durum === 'kurulu';
  const sonGun = typeof kasa.sonGun === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(kasa.sonGun) ? kasa.sonGun : null;
  const buKasa = o.buKasa === true;
  const secilebilir = o.secilebilir === true;
  return { id: o.id, ad: ad.slice(0, 60), durum: kurulu ? 'kurulu' : 'bos', sonGun: kurulu ? sonGun : null, buKasa, secilebilir, neden: secilebilir ? null : kurulu ? KURULU_NEDEN : (temiz(o.neden) ?? 'Seçilemez') };
}

/**
 * Giriş yanıtının şubeleri. Bu kasanın kendi şubesi varsa (kurulum koduyla kurulmuş ya da şube anahtarıyla imzalı)
 * yalnız o seçilebilir: kasa başka bir şubeye taşınmaz
 */
function subeListesi(raw: unknown): AcilisSubeDTO[] {
  const list = (Array.isArray(raw) ? raw : [])
    .slice(0, 100)
    .map(subeSatiri)
    .filter((s): s is AcilisSubeDTO => !!s);
  const kendi = list.find((s) => s.buKasa && s.secilebilir);
  return kendi ? list.map((s) => (s === kendi || !s.secilebilir ? s : { ...s, secilebilir: false, neden: `Bu kasa ${kendi.ad} şubesine bağlı` })) : list;
}

function yenidenBasliyor(): boolean {
  const v = connectionView();
  return v.pending && v.restart === 'otomatik';
}

type Acik = Extract<AcilisDurumDTO, { gerekli: true }>;

function durumOf(user: AuthUser, adim: Acik['adim'], extra: Partial<Acik> = {}): Acik {
  const d = dogrulama();
  const bekleyen = adim === 'hazir' ? bekleyenOzet() : null;
  return {
    gerekli: true,
    adim,
    adres: oturumlar.get(user.sessionId)?.adres ?? panelAdresi(),
    ertelenebilir: adim !== 'hazir' && ertelenebilir(),
    agHatasi: null,
    kisi: d?.kisi ?? null,
    subeler: null,
    sube: d?.sube ?? null,
    yenidenBasliyor: adim === 'hazir' && yenidenBasliyor(),
    canli: getSettings().liveSince != null,
    ...(bekleyen ? { ilkPersonel: bekleyen } : {}),
    ...extra,
  };
}

/**
 * GET /api/admin/acilis: kapı kapalıysa `{gerekli:false}` (ağ çağrısı yok). Açıksa adım: bağlandıysa "hazir" (ağ yok),
 * bellekte geçerli belirteç varsa "sube", yoksa panel yoklanır: eski panelde `{gerekli:false}`, yoksa "giris" ya da
 * (sonraya bırakılmışsa) "bekliyor"
 */
export async function acilisDurumu(user: AuthUser, now = Date.now()): Promise<AcilisDurumDTO> {
  if (!yeniKasa()) return { gerekli: false };
  const d = dogrulama();
  if (d?.sube) return durumOf(user, 'hazir');
  const o = oturumAl(user.sessionId, now);
  if (o) return durumOf(user, 'sube', { kisi: o.kisi, subeler: o.subeler, adres: o.adres });
  const y = await panelYokla(panelAdresi(), now);
  if (y === 'yok') {
    // Eski panel: doğrulanacak bir şey yok, sonraya bırakılmış doğrulama da kalkar (şerit kaybolur)
    if (d?.bekliyor) dogrulamayiSil();
    return { gerekli: false };
  }
  return durumOf(user, d?.bekliyor ? 'bekliyor' : 'giris', { agHatasi: y === 'ag' ? AG_METNI : null, ertelenebilir: y === 'ag' && !d });
}

function dogrulamayiSil() {
  db.delete(schema.syncState).where(eq(schema.syncState.key, DOGRULAMA_KEY)).run();
}

const agHatasi = () => new HttpError(503, AG_METNI, 'ladmin_ulasilamadi', { ertelenebilir: !dogrulama() });

/** Panelin giriş ve bağlama hatası → kasanın okunur cümlesi ve kodu (401 kasada oturumu kapatır: kullanılmaz) */
function girisHatasi(status: number, j: Record<string, unknown> & { error: string }): HttpError {
  const mesaj = temiz(j.mesaj);
  switch (j.error) {
    case 'hatali':
      return new HttpError(422, 'E-posta ya da parola hatalı', 'ladmin_hatali');
    case 'kod_hatali':
      return new HttpError(422, 'İki adımlı doğrulama kodu tutmadı: uygulamadaki güncel kodu ya da bir kurtarma kodunu yazın', 'ladmin_kod_hatali', { ikiAdim: true });
    case 'asil_yonetici_degil':
      return new HttpError(403, 'Kasayı yalnız asıl yönetici açar: Yönetim konsolundaki asıl yönetici hesabıyla girin', 'ladmin_asil_degil');
    case 'iki_adim_kurulmali':
      return new HttpError(403, 'Bu hesapta iki adımlı doğrulama zorunlu: önce Yönetim konsolunda Hesabım’dan kurun, sonra yeniden girin', 'ladmin_iki_adim_kurulmali');
    case 'kilitli':
      return new HttpError(429, mesaj ? `Hesap geçici olarak kilitli. ${mesaj}` : 'Hesap çok fazla hatalı denemeden sonra geçici olarak kilitlendi; biraz sonra yeniden deneyin', 'ladmin_kilitli', j.ikiAdim === true ? { ikiAdim: true } : {});
    case 'cok_deneme':
      return new HttpError(429, 'Çok fazla deneme yapıldı; birkaç dakika sonra yeniden deneyin', 'ladmin_cok_deneme');
    case 'oturum_doldu':
      return new HttpError(409, 'Giriş süresi doldu ya da hesap değişti; yeniden giriş yapın', 'ladmin_oturum_doldu');
    case 'sunucu':
      return new HttpError(502, 'Yönetim konsolu şu an yanıt veremedi; biraz sonra yeniden deneyin', 'ladmin_sunucu');
    default:
      return new HttpError(502, `Yönetim konsolu isteği kabul etmedi (HTTP ${status})${mesaj ? `: ${mesaj}` : ''}`, 'ladmin_yanit');
  }
}

/**
 * POST /api/admin/acilis/giris: e-posta, parola, gerekirse iki adımlı kod; isteğe bağlı ekrandan yazılan adres. Başarıda
 * belirteç bellekte kalır (kasaya dönmez), şubeler döner. Hesapta iki adımlı açıksa `{ ikiAdim: true }`: pencere kodu
 * sorar, parola yalnız pencerenin belleğinde
 */
export async function acilisGiris(
  user: AuthUser,
  input: { eposta: string; parola: string; kod?: string; adres?: string },
  now = Date.now(),
): Promise<AcilisDurumDTO | { ikiAdim: true; mesaj: string }> {
  if (!yeniKasa()) return { gerekli: false };
  if (dogrulama()?.sube) return durumOf(user, 'hazir');
  const cozulen = panelAdresi();
  const adres = input.adres ? adresDenetle(input.adres) : cozulen;
  const ozel = adres !== cozulen;
  const kasa = await kasaAlani({ acikAnahtar: false });
  let r: Awaited<ReturnType<typeof panelPost>>;
  try {
    // İmza yalnız kasanın bildiği panele (ekrandan yazılan başka adrese imzalı istek gitmez)
    r = await panelPost(adres, ACILIS_YOLLARI.giris, { eposta: input.eposta.trim(), parola: input.parola, ...(input.kod ? { kod: input.kod.trim() } : {}), kasa }, !ozel);
  } catch {
    sonAg = true;
    if (!ozel) yoklama = { adres, durum: 'ag', at: now };
    throw agHatasi();
  }
  sonAg = false;
  if (r.json?.ok !== true && !panelJsonu(r.json)) {
    if (r.status >= 500) {
      sonAg = true;
      throw agHatasi();
    }
    // Panelin açılış ucu yok: çözülen adreste eski panel (bugünkü davranış), ekrandan yazılan adreste yanlış adres
    if (!ozel) {
      yoklama = { adres, durum: 'yok', at: now };
      if (dogrulama()?.bekliyor) dogrulamayiSil();
      return { gerekli: false };
    }
    throw new HttpError(422, 'Bu adreste Yönetim konsolunun kasa açılışı yanıt vermedi: adresi denetleyin', 'adres_yanlis');
  }
  if (!ozel) yoklama = { adres, durum: 'var', at: now };
  const j = r.json!;
  if (r.status === 200 && j.ok === true) {
    const belirtec = typeof j.belirtec === 'string' && j.belirtec.length <= 4000 ? j.belirtec : '';
    if (!belirtec) throw new HttpError(502, 'Yönetim konsolunun yanıtı anlaşılmadı; yeniden deneyin', 'ladmin_yanit');
    const kisi = temiz((j.kisi as { ad?: unknown } | undefined)?.ad) ?? 'Asıl yönetici';
    const subeler = subeListesi(j.subeler);
    oturumlar.set(user.sessionId, { belirtec, adres, kisi, subeler, at: now });
    return durumOf(user, 'sube', { kisi, subeler, adres });
  }
  if (r.status === 200 && j.ikiAdim === true && j.error === 'iki_adim') return { ikiAdim: true, mesaj: 'İki adımlı doğrulama kodunu girin' };
  throw girisHatasi(r.status, j as Record<string, unknown> & { error: string });
}

const SATIR_NEDENI: Record<string, string> = {
  sube_yok: 'Yönetim konsolunda böyle bir şube yok',
  sube_kapali: 'Şube kapalı',
  sube_fiziksel_degil: 'Fiziksel şube değil; kasası olmaz',
  sube_hazir_degil: 'Kasa kurulumu için hazırlanmadı: Yönetim konsolunda Bilgisayara kur',
};

/**
 * POST /api/admin/acilis/bagla: seçilen şubeye bağlanır. Bağlantı bilgileri kurulum kodunun yoluyla yazılır
 * (kurulum-kodu.ts `kurulumuUygula`: şube kimliği, ayarlar dosyası; dosya değişince bekçi yeniden başlatır), doğrulama
 * kaydı (`{ sube, at, kisi }`) ve ilk personelin özetleri ondan ÖNCE yazılır: pencere yeniden başlamadan sonra
 * kaldığı adımdan sürer. Kurulu şube her zaman 409 (panel anahtar vermez; satır griye döner)
 */
export async function acilisBagla(user: AuthUser, input: { sube: string }, now = Date.now()): Promise<AcilisDurumDTO> {
  if (!yeniKasa()) return { gerekli: false };
  if (dogrulama()?.sube) return durumOf(user, 'hazir');
  const o = oturumAl(user.sessionId, now);
  if (!o) throw new HttpError(409, 'Giriş süresi doldu; yeniden giriş yapın', 'ladmin_oturum_doldu');
  const satir = o.subeler.find((s) => s.id === input.sube);
  if (!satir || !satir.secilebilir) throw new HttpError(409, satir?.neden ?? 'Bu şube seçilemez', 'sube_secilemez', { subeler: o.subeler });
  const alinir = personelAlinir();
  const kasa = await kasaAlani({ acikAnahtar: alinir });
  let r: Awaited<ReturnType<typeof panelPost>>;
  try {
    r = await panelPost(o.adres, ACILIS_YOLLARI.bagla, { belirtec: o.belirtec, sube: satir.id, kasa }, o.adres === panelAdresi());
  } catch {
    sonAg = true;
    throw agHatasi();
  }
  sonAg = false;
  const j = r.json;
  if (r.status === 200 && j?.ok === true) {
    const answer = readRedeemAnswer(j);
    if (!answer || answer.sube.id !== satir.id) throw new HttpError(502, 'Yönetim konsolunun yanıtı anlaşılmadı; yeniden deneyin', 'ladmin_yanit');
    const kayit: AcilisDogrulama = { sube: answer.sube, at: now, kisi: o.kisi };
    // Önce doğrulama ve ilk personel (yeniden başlamaya karşı), sonra bağlantılar
    setSyncState(DOGRULAMA_KEY, kayit);
    const atlanan = alinir ? await ilkPersoneliAl(j.personel, answer, o.adres, now) : [];
    const fx = new Effects();
    fx.audit(db, {
      userId: user.id,
      action: 'acilis.bagla',
      severity: 'uyari',
      entity: 'settings',
      entityId: 'branchId',
      message: `Kasa Yönetim konsolu hesabıyla ${answer.sube.ad} şubesine bağlandı (${o.kisi})`,
      data: { sube: answer.sube.id, keys: Object.keys(answer.edits) },
    });
    fx.flush();
    kurulumuUygula(answer, now);
    oturumlar.delete(user.sessionId);
    return durumOf(user, 'hazir', atlanan.length ? { ilkPersonelAtlanan: atlanan } : {});
  }
  if (!panelJsonu(j)) {
    if (r.status >= 500) {
      sonAg = true;
      throw agHatasi();
    }
    throw new HttpError(502, `Yönetim konsolunun yanıtı anlaşılmadı (HTTP ${r.status}); yeniden deneyin`, 'ladmin_yanit');
  }
  if (j.error === 'oturum_doldu' || j.error === 'asil_yonetici_degil') oturumlar.delete(user.sessionId);
  if (j.error === 'zaten_kurulu' || j.error in SATIR_NEDENI) {
    // Şube arada kuruldu ya da seçilemez oldu: satır griye döner, liste yenilenir (yeniden giriş gerekmez)
    const kurulu = j.error === 'zaten_kurulu';
    const sonGun = (j.kasa as { sonGun?: unknown } | undefined)?.sonGun;
    o.subeler = o.subeler.map((s) =>
      s.id === satir.id
        ? {
            ...s,
            secilebilir: false,
            buKasa: false,
            ...(kurulu ? { durum: 'kurulu' as const, sonGun: typeof sonGun === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(sonGun) ? sonGun : null, neden: KURULU_NEDEN } : { neden: SATIR_NEDENI[j.error]! }),
          }
        : s,
    );
    const mesaj = kurulu ? `${satir.ad} şubesinde kurulu bir kasa var. Bilgisayar değişecekse Yönetim konsolunda Kasayı serbest bırak` : `${satir.ad}: ${SATIR_NEDENI[j.error]}`;
    throw new HttpError(409, mesaj, kurulu ? 'ladmin_zaten_kurulu' : 'ladmin_sube_secilemez', { subeler: o.subeler });
  }
  throw girisHatasi(r.status, j);
}

/**
 * POST /api/admin/acilis/ertele: yalnız son deneme ağ hatasıyla bittiyse. İnternet yokken açılış engellenmez:
 * doğrulama "bekliyor" yazılır, kabukta "ladmin doğrulaması bekliyor" şeridi kalır; internet gelince patron bağlar
 */
export function acilisErtele(user: AuthUser, now = Date.now()): AcilisDurumDTO {
  if (!yeniKasa()) return { gerekli: false };
  const d = dogrulama();
  if (d) return durumOf(user, d.sube ? 'hazir' : 'bekliyor');
  if (!sonAg) throw new HttpError(409, 'Yalnız Yönetim konsoluna ulaşılamıyorsa sonraya bırakılabilir; önce giriş yapmayı deneyin', 'ertele_olmaz');
  setSyncState(DOGRULAMA_KEY, { bekliyor: true, at: now, kisi: user.name } satisfies AcilisDogrulama);
  const fx = new Effects();
  fx.audit(db, { userId: user.id, action: 'acilis.ertele', severity: 'uyari', message: 'Yönetim konsolu doğrulaması sonraya bırakıldı: Yönetim konsoluna ulaşılamadı (internet yok)' });
  fx.flush();
  return durumOf(user, 'bekliyor');
}
