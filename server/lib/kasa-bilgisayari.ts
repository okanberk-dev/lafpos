import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { eq } from 'drizzle-orm';
import {
  bolumOf,
  etkinSaatler,
  KASA_BILGISAYARI_ETIKET,
  KASA_BILGISAYARI_OGELERI,
  type KasaBilgisayariOgesi,
  type KasaBilgisayariOgeView,
  type KasaBilgisayariView,
  KULLANICI_OGELERI,
  MAKINE_OGELERI,
  OGE_DURUMLARI,
  type OgeDurumu,
} from '@shared/kasa-bilgisayari';
import { posEnv } from '@shared/pos-env';
import { db, schema, tx } from '../db/client';
import { env } from '../env';
import { Effects } from './effects';
import { getSettings, getSyncState, PRIVATE_DEFAULTS, setSyncState, updateSettings } from './settings';
import { kasaGecmisiVar, subeAdi } from './sube';

/**
 * Kasa bilgisayarı modu: sunucu tarafı (docs/05-KASA-BILGISAYARI.md §10). Ayar veritabanında (`kasaBilgisayari`), Windows'a
 * dokunan iki bekçi:
 * - Makine bölümü (güç planı, ağ kartı, Windows Update saatleri, kenar kaydırma, kilit ekranı): sunucu bekçisi (bekci.mjs,
 *   SYSTEM). Köprü dosyalarla, güncelleme isteğinin kalıbı (`guncelleme\istek.json`): sunucu veri klasöründeki
 *   `bilgisayar-modu\istek.json`'u yazar, bekçi 2 sn'de bir bakar, alır, siler ve `app\kasa-bilgisayari.ps1`'i sabit
 *   öğe listesiyle çalıştırır; betiğin durum dosyasını (`bilgisayar-modu\durum.json`) sunucu okur.
 * - Kullanıcı bölümü (duvar kâğıdı, ekran koruyucu, başlangıç gecikmesi, bildirimler, dokunmatik klavye, uyarı sesleri
 *   hoparlörde): kasa bekçisi (kasa-yazici.ps1, oturumdaki kullanıcı). Veri klasörü yalnız SYSTEM ve yöneticilere açık
 *   olduğu için köprü yalnız bu bilgisayardan çağrılan iki uç: `GET /api/kasa/bilgisayar-modu` (istenen) ve
 *   `POST /api/kasa/bilgisayar-durumu` (sonuç). Uyarı sesleri (`hoparlor`, 30 Kasım 2026) varsayılan kapalıdır; açıkken
 *   kasa bekçisi Windows'un varsayılan ses çıkışını dakikada bir yeniden denetler (`-Denetle`): bu öğe isteğin listesinde
 *   geçtiği sürece. Durumu ötekiler gibi bildirimle gelir ("Uygulanamadı: neden"); sunucu yalnız gösterir.
 * İki bekçi de istek gelince ve her yeni derlemeden sonra bir kez uygular. Varsayılan kapalı: var olan kasada (Marina)
 * güncellemeyle hiçbir Windows ayarı kendiliğinden değişmez; mod yalnız Yönetim'den açılınca uygulanır. Yeni kurulum
 * (program klasörü yokken) `bilgisayar-modu\yeni-kurulum.json` işaretini bırakır, sunucu açılışta modu açar.
 */

export type KasaBilgisayariAyari = { acik: boolean; ogeler: Record<KasaBilgisayariOgesi, boolean> };

/** Windows kurulumu (bekçi) mu: mod yalnız orada çalışır (Mac'te, git ile ve tarayıcı demosunda yok) */
export const kasaBilgisayariDestekli = () => posEnv(process.env, 'STDIN_CONTROL') === '1';

const KLASOR = 'bilgisayar-modu';
const dir = (dataDir: string) => resolve(dataDir, KLASOR);
const istekDosyasi = (dataDir: string) => resolve(dir(dataDir), 'istek.json');
const durumDosyasi = (dataDir: string) => resolve(dir(dataDir), 'durum.json');
const isaretDosyasi = (dataDir: string) => resolve(dir(dataDir), 'yeni-kurulum.json');

/** Son değişiklik (bekçilere giden isteğin numarası: anı) */
const ISTEK_KEY = 'kasa.bilgisayar.istek';
/** Kasa bekçisinin son bildirdiği kullanıcı bölümü ve kasa programının son açılışı */
const KULLANICI_KEY = 'kasa.bilgisayar.kullanici';
const ACILIS_KEY = 'kasa.bilgisayar.acilis';
/** Mod yeni kurulumla açık başladı (kartta söylenir) */
const YENI_KURULUM_KEY = 'kasa.bilgisayar.yeniKurulum';

/** Kayıtlı ayar; bilinmeyen alan düşer, eksik öğe varsayılanla (sonradan eklenen öğe; `hoparlor` kapalı) */
export function kasaBilgisayariAyari(raw: unknown = getSettings().kasaBilgisayari): KasaBilgisayariAyari {
  const r = (raw && typeof raw === 'object' ? raw : {}) as { acik?: unknown; ogeler?: Record<string, unknown> };
  const def = PRIVATE_DEFAULTS.kasaBilgisayari;
  const ogeler = {} as Record<KasaBilgisayariOgesi, boolean>;
  for (const o of KASA_BILGISAYARI_OGELERI) ogeler[o] = typeof r.ogeler?.[o] === 'boolean' ? (r.ogeler[o] as boolean) : def.ogeler[o];
  return { acik: r.acik === true, ogeler };
}

/** Ayar satırı veritabanında var mı (hiç yazılmadıysa varsayılan: kapalı) */
const ayarYazildi = () => !!db.select({ key: schema.settings.key }).from(schema.settings).where(eq(schema.settings.key, 'kasaBilgisayari')).get();

/** Kasa bilgisayarının şubesi (duvar kâğıdının alt satırı): şubenin adı, yoksa işletmenin adı. Yalnız harf, rakam ve sade işaretler */
function altYazi(): string {
  const t = (subeAdi() || getSettings().businessName || '').replace(/[^\p{L}\p{N} .,'&()-]/gu, '').trim();
  return t.slice(0, 40);
}

/**
 * Makine bölümünün isteği (bekçinin aldığı `bilgisayar-modu\istek.json`). Yalnız sabit öğe adları, iki saat ve şubenin adı:
 * betiğe komut ya da yol gitmez. Bekçi ayrıca doğrular (bilgisayar-modu.mjs `parseModeRequest`)
 */
export interface MakineIstegi {
  at: number;
  by: string;
  acik: boolean;
  ogeler: string[];
  etkin: { bas: number; bit: number };
  sube: string;
}

function makineIstegi(by: string, at: number): MakineIstegi {
  const a = kasaBilgisayariAyari();
  return {
    at,
    by,
    acik: a.acik,
    ogeler: a.acik ? MAKINE_OGELERI.filter((o) => a.ogeler[o]) : [],
    etkin: etkinSaatler(getSettings().closingTime),
    sube: altYazi(),
  };
}

/** İsteği yazar (yarım dosya okunmasın: geçici dosya ve ad değişikliği) ve anını saklar; kullanıcı bölümü aynı numarayı okur */
function istekGonder(by: string, now = Date.now(), dataDir = env.dataDir): number {
  const req = makineIstegi(by, now);
  mkdirSync(dir(dataDir), { recursive: true });
  const f = istekDosyasi(dataDir);
  writeFileSync(`${f}.tmp`, JSON.stringify(req));
  renameSync(`${f}.tmp`, f);
  setSyncState(ISTEK_KEY, { at: now, by });
  return now;
}

const sonIstek = () => getSyncState<{ at: number; by: string }>(ISTEK_KEY)?.at ?? null;

/** Bildirilen bölüm durumu (betiğin durum dosyası ya da kasa bekçisinin bildirimi), doğrulanmış */
export interface BolumDurumu {
  at: string | null;
  istek: number | null;
  derleme: string | null;
  ogeler: Partial<Record<KasaBilgisayariOgesi, { durum: OgeDurumu; at: string | null; neden: string | null }>>;
}

const str = (v: unknown, n = 300) => (typeof v === 'string' && v ? v.replace(/[\u0000-\u001f\u007f]/g, ' ').slice(0, n) : null);

/** Bölüm durumunu okur: yalnız o bölümün sabit öğeleri, bilinen durumlar; bozuksa null */
export function bolumDurumuOku(raw: unknown, liste: readonly KasaBilgisayariOgesi[]): BolumDurumu | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  const og = (r.ogeler && typeof r.ogeler === 'object' ? r.ogeler : {}) as Record<string, unknown>;
  const ogeler: BolumDurumu['ogeler'] = {};
  for (const o of liste) {
    const x = og[o] as { durum?: unknown; at?: unknown; neden?: unknown } | undefined;
    if (!x || typeof x !== 'object' || !OGE_DURUMLARI.includes(x.durum as OgeDurumu)) continue;
    ogeler[o] = { durum: x.durum as OgeDurumu, at: str(x.at, 40), neden: str(x.neden) };
  }
  const istek = Number(r.istek);
  return { at: str(r.at, 40), istek: Number.isSafeInteger(istek) && istek > 0 ? istek : null, derleme: str(r.derleme, 20), ogeler };
}

/** Makine bölümünün durumu (betik SYSTEM olarak veri klasörüne yazar); yoksa null */
export function makineDurumu(dataDir = env.dataDir): BolumDurumu | null {
  try {
    return bolumDurumuOku(JSON.parse(readFileSync(durumDosyasi(dataDir), 'utf8').replace(/^﻿/, '')), MAKINE_OGELERI);
  } catch {
    return null;
  }
}

const kullaniciDurumu = () => bolumDurumuOku(getSyncState(KULLANICI_KEY), KULLANICI_OGELERI);

/** Öğenin kartta görünen durumu: istenen, bildirilen ve bildirimin hangi isteğe ait olduğu */
function ogeGorunumu(o: KasaBilgisayariOgesi, ayar: KasaBilgisayariAyari, bolum: BolumDurumu | null, degisti: number | null): KasaBilgisayariOgeView {
  const istenen = ayar.ogeler[o];
  const etkin = ayar.acik && istenen;
  const b = bolum?.ogeler[o] ?? null;
  // Bildirim bu isteğe mi ait (bekçi son isteği işledi mi); istek hiç yoksa (yalnız yeni derleme) bildirilen geçerli
  const guncel = !!bolum && (degisti == null || bolum.istek === degisti);
  let durum: KasaBilgisayariOgeView['durum'];
  if (etkin) durum = guncel && b ? (b.durum === 'uygulandi' ? 'uygulandi' : b.durum === 'uygulanamadi' ? 'uygulanamadi' : 'bekliyor') : 'bekliyor';
  else if (!b || b.durum === 'kapali' || b.durum === 'uygulanamadi') durum = 'kapali';
  else if (b.durum === 'geri-alinamadi' && guncel) durum = 'geri-alinamadi';
  else durum = 'bekliyor';
  const { ad, aciklama } = KASA_BILGISAYARI_ETIKET[o];
  return { id: o, bolum: bolumOf(o), ad, aciklama, istenen, durum, neden: durum === 'uygulanamadi' || durum === 'geri-alinamadi' ? (b?.neden ?? null) : null, at: b?.at ?? null };
}

/** Yönetim kartının verisi (`GET /api/admin/kasa-bilgisayari`) */
export function kasaBilgisayariGorunumu(dataDir = env.dataDir): KasaBilgisayariView {
  const ayar = kasaBilgisayariAyari();
  const degisti = sonIstek();
  const makine = makineDurumu(dataDir);
  const kullanici = kullaniciDurumu();
  const acilis = getSyncState<{ ms?: unknown; at?: unknown }>(ACILIS_KEY);
  return {
    destek: kasaBilgisayariDestekli(),
    acik: ayar.acik,
    ogeler: KASA_BILGISAYARI_OGELERI.map((o) => ogeGorunumu(o, ayar, bolumOf(o) === 'makine' ? makine : kullanici, degisti)),
    yeniKurulum: getSyncState<{ at: number }>(YENI_KURULUM_KEY)?.at ?? null,
    degisti,
    sonAcilis: acilis && typeof acilis.ms === 'number' && typeof acilis.at === 'number' ? { ms: acilis.ms, at: acilis.at } : null,
  };
}

/**
 * Kasa bekçisinin sorusu (`GET /api/kasa/bilgisayar-modu`, yalnız bu bilgisayardan): kullanıcı bölümünde uygulanacaklar,
 * isteğin numarası ve duvar kâğıdının alt satırı. Mod kapalıyken öğeler boş: bekçi daha önce uyguladığını geri alır,
 * hiç uygulamadıysa (Marina) hiçbir şey yapmaz. Listede `hoparlor` varsa bekçi ses çıkışını dakikada bir denetler
 */
export function kasaBekcisiIstegi() {
  if (!kasaBilgisayariDestekli()) return { destek: false };
  const a = kasaBilgisayariAyari();
  return { destek: true, acik: a.acik, ogeler: a.acik ? KULLANICI_OGELERI.filter((o) => a.ogeler[o]) : [], istek: sonIstek(), sube: altYazi() };
}

/**
 * PowerShell 5.1'in okuyacağı JSON: ASCII dışı harfler \u kaçışıyla (Invoke-RestMethod yanıtın karakter kümesini her
 * Windows'ta UTF-8 okumaz; şubenin adındaki "ı" bozulmasın)
 */
export const asciiJson = (v: unknown) => JSON.stringify(v).replace(/[\u007f-￿]/g, (ch) => `\\u${ch.charCodeAt(0).toString(16).padStart(4, '0')}`);

/**
 * Kasa bekçisinin bildirimi (`POST /api/kasa/bilgisayar-durumu`): kullanıcı bölümünün durum dosyası ve kasa programının
 * son açılışı (günlüğün "acilis: … toplam N ms" satırı). Yalnız sabit öğeler ve bilinen durumlar saklanır
 */
export function kasaBekcisiBildirimi(raw: unknown, now = Date.now()): { kullanici: boolean; acilis: boolean } {
  const r = (raw && typeof raw === 'object' ? raw : {}) as { kullanici?: unknown; acilis?: { ms?: unknown; at?: unknown } };
  const k = bolumDurumuOku(r.kullanici, KULLANICI_OGELERI);
  if (k) setSyncState(KULLANICI_KEY, { ...k, alindi: now });
  let acilis = false;
  const ms = Number(r.acilis?.ms);
  const at = typeof r.acilis?.at === 'string' && /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}/.test(r.acilis.at) ? Date.parse(r.acilis.at.slice(0, 19).replace(' ', 'T')) : NaN;
  if (Number.isFinite(ms) && ms > 0 && ms < 3_600_000 && Number.isFinite(at)) {
    setSyncState(ACILIS_KEY, { ms: Math.round(ms), at });
    acilis = true;
  }
  return { kullanici: !!k, acilis };
}

const ogeListesi = (a: KasaBilgisayariAyari) => KASA_BILGISAYARI_OGELERI.filter((o) => a.ogeler[o]).map((o) => KASA_BILGISAYARI_ETIKET[o].ad);

/**
 * Yönetim'den değişiklik (`PUT /api/admin/kasa-bilgisayari`): ayar, denetim kaydı ve iki bekçiye istek. `acik: false`
 * "Eski hâline döndür"dür: bekçiler uyguladıklarını önceki değerlerine döndürür. Yalnız sabit öğeler (şema denetler)
 */
export function kasaBilgisayariniDegistir(input: { acik: boolean; ogeler?: Partial<Record<KasaBilgisayariOgesi, boolean>> }, user: { id: string; name: string }, now = Date.now()) {
  const once = kasaBilgisayariAyari();
  const sonra: KasaBilgisayariAyari = { acik: input.acik, ogeler: { ...once.ogeler } };
  for (const o of KASA_BILGISAYARI_OGELERI) if (typeof input.ogeler?.[o] === 'boolean') sonra.ogeler[o] = input.ogeler[o] as boolean;
  const ad = (l: KasaBilgisayariOgesi[]) => l.map((o) => KASA_BILGISAYARI_ETIKET[o].ad).join(', ');
  const acilan = KASA_BILGISAYARI_OGELERI.filter((o) => !once.ogeler[o] && sonra.ogeler[o]);
  const kapatilan = KASA_BILGISAYARI_OGELERI.filter((o) => once.ogeler[o] && !sonra.ogeler[o]);
  const degisen = `${acilan.length ? `; açılan: ${ad(acilan)}` : ''}${kapatilan.length ? `; kapatılan: ${ad(kapatilan)}` : ''}`;
  const message = sonra.acik
    ? once.acik
      ? `${user.name} kasa bilgisayarı modunu değiştirdi${degisen || '; yeniden uygulanacak'}`
      : `${user.name} kasa bilgisayarı modunu açtı: ${ogeListesi(sonra).join(', ') || 'öğe seçilmedi'}`
    : `${user.name} kasa bilgisayarını eski hâline döndürdü: Windows ayarları moddan önceki değerlerine döner${degisen}`;
  const fx = new Effects();
  tx((t) => {
    updateSettings({ kasaBilgisayari: sonra }, t);
    fx.audit(t, { userId: user.id, action: 'ayar.kasa_bilgisayari', entity: 'settings', entityId: 'kasaBilgisayari', message, data: { from: once, to: sonra } });
  });
  fx.emit({ topic: 'settings', kind: 'ayar.kasa_bilgisayari', message: 'Kasa bilgisayarı modu değişti', byUserId: user.id });
  istekGonder(user.id, now);
  fx.flush();
  return kasaBilgisayariGorunumu();
}

/**
 * Kapanış saati değişti (Yönetim › Ayarlar): mod açık ve Windows Update saatleri seçiliyse bekçiye yeni saatlerle istek
 * gider. Mod kapalıysa (Marina) bir şey yazılmaz
 */
export function kapanisSaatiDegisti(by: string): boolean {
  if (!kasaBilgisayariDestekli()) return false;
  const a = kasaBilgisayariAyari();
  if (!a.acik || !a.ogeler.etkinSaatler) return false;
  istekGonder(by);
  return true;
}

/**
 * Yeni kurulum işareti (sunucu açılışında, göçlerden sonra): kurulum dosyası (asilpos.nsi) ve siteden kurulum
 * (web-kurucu.ps1) yalnız program klasörü önceden yokken veri klasörüne `bilgisayar-modu\yeni-kurulum.json` bırakır;
 * üstüne kurulum ve güncelleme bırakmaz. İşaret alınır ve silinir. Mod yalnız ayar hiç yazılmadıysa ve kasanın geçmişi
 * yoksa (iş günü, lafmaliyet'e gün, gerçek kullanım) açılır: kaldırılıp yeniden kurulan eski kasa kapalı kalır. Dönen:
 * günlüğe yazılacak satır (işaret yoksa null)
 */
export function yeniKurulumIsaretiniAl(dataDir = env.dataDir, now = Date.now()): string | null {
  if (!kasaBilgisayariDestekli()) return null;
  const f = isaretDosyasi(dataDir);
  if (!existsSync(f)) return null;
  try {
    rmSync(f, { force: true });
  } catch {
    /* silinemezse bir sonraki açılışta da aynı karar verilir (ayar o zaman yazılmış olur) */
  }
  if (ayarYazildi()) return '[kasa bilgisayarı] yeni kurulum işareti yok sayıldı: ayar zaten var';
  if (kasaGecmisiVar()) return '[kasa bilgisayarı] yeni kurulum işareti yok sayıldı: kasanın geçmişi var';
  const ayar: KasaBilgisayariAyari = { acik: true, ogeler: kasaBilgisayariAyari().ogeler };
  const fx = new Effects();
  tx((t) => {
    updateSettings({ kasaBilgisayari: ayar }, t);
    setSyncState(YENI_KURULUM_KEY, { at: now });
    fx.audit(t, { userId: null, action: 'ayar.kasa_bilgisayari', entity: 'settings', entityId: 'kasaBilgisayari', message: `Yeni kurulum: kasa bilgisayarı modu açık başladı (${ogeListesi(ayar).join(', ')})` });
  });
  fx.flush();
  istekGonder('kurulum', now, dataDir);
  return '[kasa bilgisayarı] yeni kurulum: mod açık başladı';
}
