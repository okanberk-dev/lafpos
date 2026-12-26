/**
 * AsilPOS Uzaktan'da şube seçimi ve "Tümü" (docs/07-UZAKTAN-ERISIM.md §4 "Şube seçimi"; sahibin isteği, 29 Kasım 2026: iki
 * şubenin kasası canlıda). Bulut (api/uzaktan.ts) ve arayüz (src/lib/remote.ts, src/pages/patron/TumuPaneli.tsx) aynı
 * kuralı kullanır. Tarayıcıda da çalışır: Node'a özgü modül yok.
 *
 * Toplam yeni hesap kuralı değildir: her şubenin kendi patron panelindeki rakamların (kasanın hesapladığı ciro, adisyon,
 * açık hesap; kuruş) toplamıdır. Ortalama adisyon kasadaki kuralla (`server/services/reports.ts` patron: ciro / adisyon,
 * yuvarlanmış) toplamlardan. Kör kasa ve maliyet alanları buraya hiç girmez (yalnız patron panelinin herkese açık üç rakamı).
 *
 * Para birimi (KP-11): toplam ve toplamın günü yalnız ana para birimindeki (Türk lirası) şubelerden. Başka para birimiyle
 * çalışan şube (`para`) kendi satırında kendi simgesiyle durur, toplama girmez; kur çevirisi yok
 */
import { cevir, type Degerler, type Dil, type DilAnahtari } from './dil/index.js';
import type { SubeGunu } from './gun-durumu.js';
import type { OzetParasi } from './kontrol.js';
import { paraBicimi, type ParaProfili, tamBirimMi, VARSAYILAN_PARA } from './money.js';

/** "Tümü" seçimi: dükkân başlığında (`x-laf-dukkan`) ve adreste (`?sube=tumu`). Kurulum kimliği kalıbına uymaz (24 onaltılık) */
import type { GerideKalma } from './surum-geride.js';

export const TUMU = 'tumu';

/** Gün açıkken kasa en geç 5 dakikada bir iter: 10 dakikadır veri yoksa rakamlar eski (src/lib/remote.ts REMOTE_STALE_MS ile aynı) */
export const SUBE_ESKI_MS = 10 * 60_000;
/** Gün kapalıyken de kasa 15 dakikada bir iter: yarım saattir hiç veri yoksa kasa çevrimdışı */
export const SUBE_CEVRIMDISI_MS = 30 * 60_000;

/**
 * Bulutun kasa itmesinden çıkardığı küçük özet (sürüm kaydında `s`; api/uzaktan.ts storeSnapshot). Patron panelinin
 * rakamları olduğu gibi: `t` rakamların iş günü, `n` ciro, `r` adisyon, `oc` açık adisyon, `ot` açık adisyonların tutarı
 */
export interface SubeRakamlari {
  t: string;
  n: number;
  r: number;
  oc: number;
  ot: number;
}

const tamSayi = (v: unknown): v is number => typeof v === 'number' && Number.isSafeInteger(v);
const TARIH_RE = /^\d{4}-\d{2}-\d{2}$/;

/** Kasanın patron özetinden şubenin rakamları; biçim tutmazsa (eski ya da bozuk özet) null: şube toplama girmez */
export function subeRakamlari(patron: unknown): SubeRakamlari | null {
  if (!patron || typeof patron !== 'object') return null;
  const p = patron as { date?: unknown; netSales?: unknown; orders?: unknown; open?: { count?: unknown; total?: unknown } | null };
  if (typeof p.date !== 'string' || !TARIH_RE.test(p.date) || !tamSayi(p.netSales) || !tamSayi(p.orders)) return null;
  const count = p.open?.count;
  const total = p.open?.total;
  return { t: p.date, n: p.netSales, r: p.orders, oc: tamSayi(count) ? count : 0, ot: tamSayi(total) ? total : 0 };
}

/** "Tümü"nün topladığı para birimi: işletmenin ana para birimi */
export const ANA_PARA = VARSAYILAN_PARA.paraBirimi;

/**
 * Şubenin para biçimi, yalnız ana para biriminden farklıysa (KP-11): kasanın açılış verisindeki şube profilinden
 * (`bootstrap.profil`, yalnız varsayılan olmayan kasada gelir) ya da sürüm kaydındaki kopyasından. Profili gelmeyen (kafe ya da
 * eski sürüm) ve Türk lirasıyla çalışan kasada null. Bu derlemenin tanımadığı para birimi de ana para birimi sayılmaz:
 * tutarı yanlış toplama girmez, satırında simge yerine koduyla yazılır (`subeTutari`)
 */
export function subeParasi(profil: unknown): ParaProfili | null {
  if (!profil || typeof profil !== 'object') return null;
  const p = profil as Partial<ParaProfili>;
  if (typeof p.paraBirimi !== 'string' || !/^[A-Z]{3}$/.test(p.paraBirimi) || p.paraBirimi === ANA_PARA) return null;
  const { yerel, kesir } = paraBicimi(p);
  return { paraBirimi: p.paraBirimi, yerel, kesir };
}

/** Kasa deneme modunda mı: açılış verisinin `integrations.deneme`si (kabuğun "Deneme modu" şeridini de o açar). Bildirmeyen eski kasa: hayır */
export const subeDenemede = (boot: unknown): boolean => (boot as { integrations?: { deneme?: unknown } | null } | null | undefined)?.integrations?.deneme === true;

/** Başka para birimli şubenin tutarı kendi simgesi ve ondalığıyla: "KES 5,260" */
export function subeTutari(k: number, para: ParaProfili): string {
  const b = paraBicimi(para);
  return b.paraBirimi === para.paraBirimi ? b.tl(k) : `${para.paraBirimi}\u00a0${b.tlPlain(k)}`;
}

/**
 * Uzaktan işleminin metnindeki tutar (shared/kontrol.ts `komutOzeti`) şubenin para birimiyle: "KES 5,260 → 5,300"; tam birim
 * olmayan tutar (kasanın reddettiği) yuvarlanmadan iki ondalıkla ("KES 52.60"). Türk lirasında ve para birimini bildirmeyen
 * şubede yok: metin bugünkü "400 → 450 ₺" (`LIRA_OZETI`)
 */
export function subeOzetParasi(profil: unknown): OzetParasi | undefined {
  const para = subeParasi(profil);
  if (!para) return undefined;
  const b = paraBicimi(para);
  const on = b.paraBirimi === para.paraBirimi ? `${b.simge}${b.ara}` : `${para.paraBirimi}\u00a0`;
  return { sayi: (k) => (tamBirimMi(k, b.kesir) ? b.tlPlain(k) : b.tlKesinPlain(k)), yaz: (m) => `${on}${m}` };
}

/** `GET /api/uzaktan/tumu` satırı: bir şube (dükkân) */
export interface TumuSube {
  /** Dükkân kimliği (Merkez kurulum kimliği; Merkez'e bağlı olmayan eski kasa `default`) */
  id: string;
  /** Merkez'deki ad, yoksa kasanın bildirdiği şube adı */
  ad: string | null;
  /** Kasanın son itmesi (nabız dahil) */
  at: number;
  /** Gün açık mı (son itmede) */
  gunAcik: boolean;
  /** Patron panelinin rakamları; özet eski biçimdeyse ya da hiç gelmediyse null */
  rakam: SubeRakamlari | null;
  /**
   * Gün durumu (son sipariş, son gün sonu ve Z no, açık günün açılışı; shared/gun-durumu.ts): satırın altındaki küçük satır.
   * Eski bulut göndermez, eski kasanın özetinde yok ya da kısmi: yoksa satır gösterilmez
   */
  gun?: SubeGunu | null;
  /** Merkez'in bildiği son nabız, kurulu sürüm ve derleme; Merkez'de kayıt yoksa null */
  sonGorulme: number | null;
  surum: string | null;
  build: number | null;
  /**
   * Kasa güncel sürümün gerisinde (shared/surum-geride.ts; TUT-1): son sürüm, ne zamandan beri ve uyarı eşiği geçti mi.
   * Güncelse, sürümü sabitlenmişse ya da kanal okunamadıysa null; eski bulut göndermez
   */
  geride?: GerideKalma | null;
  /** Şube başka para birimiyle çalışıyorsa biçimi (`subeParasi`); Türk lirasında alan yok. `rakam` o para biriminin alt birimi */
  para?: ParaProfili;
  /** Kasa deneme modunda (`subeDenemede`): rozet "Canlı" yerine "Deneme". Gerçek kullanımdaki ve bildirmeyen (eski) kasada alan yok */
  deneme?: true;
}

/**
 * Şubenin toplamdaki yeri: `dahil` toplamda; `baska-gun` rakamları başka iş gününün; `veri-yok` rakam gelmedi;
 * `eski-kurulum` aynı şubenin kasası yeniden kuruldu (yeni Merkez kimliği), bu eski kurulumun son rakamları (U2);
 * `baska-para` şube başka para birimiyle çalışıyor (rakamı gelse de gelmese de, hangi günde olursa olsun toplama girmez)
 */
export type TumuDahil = 'dahil' | 'baska-gun' | 'veri-yok' | 'eski-kurulum' | 'baska-para';

const adAnahtari = (ad: string | null) => ad?.trim().toLocaleLowerCase('tr') || null;

/**
 * Yeniden kurulan kasanın eski kaydı (U2, #209 incelemesi: "yeniden kurulan kasanın çift sayılması"): kasa yeniden kurulunca
 * Merkez'de yeni kimlik alır, eski kimliğin son rakamları bulutta yedi gün durur; kurulum günü ikisi aynı iş gününde olduğundan
 * "Tümü" o şubeyi iki kez sayıyordu. Aynı adı taşıyan şubelerden en son veri göndereni geçer; ötekiler, ondan en az
 * `SUBE_CEVRIMDISI_MS` önce susmuşsa eski kurulum sayılır. İkisi de veri gönderiyorsa (aynı adla iki canlı kasa) hiçbiri
 * ayıklanmaz: rakam gizlenmez, ad karışıklığı şube satırlarında görünür. Adsız şube ayıklanmaz
 */
export function eskiKurulumlar(subeler: Pick<TumuSube, 'id' | 'ad' | 'at'>[]): Set<string> {
  const son = new Map<string, number>();
  for (const s of subeler) {
    const k = adAnahtari(s.ad);
    if (k) son.set(k, Math.max(son.get(k) ?? 0, s.at));
  }
  const out = new Set<string>();
  for (const s of subeler) {
    const k = adAnahtari(s.ad);
    if (k && son.get(k)! - s.at >= SUBE_CEVRIMDISI_MS) out.add(s.id);
  }
  return out;
}

export interface TumuYaniti {
  /** Toplamın iş günü: ana para birimindeki şubelerin rakam günlerinin en yenisi; hiç rakam yoksa null */
  tarih: string | null;
  toplam: { ciro: number; adisyon: number; ortalama: number; acikAdet: number; acikTutar: number };
  /** Toplama giren şubeler (kimlik) */
  dahil: string[];
  subeler: (TumuSube & { dahil: TumuDahil })[];
}

/**
 * Şubelerin toplamı. Yalnız ana para birimindeki (Türk lirası) şubelerin aynı iş gününün rakamları toplanır: en yeni gün
 * toplamın günüdür, başka günde kalan şube (gece kapanmış ve bugün açılmamış, ya da günlerdir çevrimdışı kasa) toplama
 * girmez, satırında söylenir. Başka para birimli şube ne toplama ne günün seçimine girer: yeni güne önce geçen Kenya
 * mağazası kafeleri toplamdan düşürmez. Eski veri
 * (çevrimdışı kasa, aynı gün) toplamda kalır, satırı işaretlenir (`subeDurumu`): toplam hangi şubeleri içerdiğini söyler.
 * Kuruş tam sayı; ortalama kasadaki kuralla (ciro / adisyon, yuvarlanmış)
 */
export function tumuToplami(subeler: TumuSube[]): TumuYaniti {
  const eski = eskiKurulumlar(subeler);
  const tarih = subeler.reduce<string | null>((max, s) => (s.rakam && !s.para && !eski.has(s.id) && (max == null || s.rakam.t > max) ? s.rakam.t : max), null);
  const rows = subeler.map((s) => ({ ...s, dahil: (eski.has(s.id) ? 'eski-kurulum' : s.para ? 'baska-para' : !s.rakam ? 'veri-yok' : s.rakam.t === tarih ? 'dahil' : 'baska-gun') as TumuDahil }));
  const ic = rows.filter((s) => s.dahil === 'dahil');
  const sum = (f: (r: SubeRakamlari) => number) => ic.reduce((a, s) => a + f(s.rakam!), 0);
  const ciro = sum((r) => r.n);
  const adisyon = sum((r) => r.r);
  return {
    tarih,
    toplam: { ciro, adisyon, ortalama: adisyon > 0 ? Math.round(ciro / adisyon) : 0, acikAdet: sum((r) => r.oc), acikTutar: sum((r) => r.ot) },
    dahil: ic.map((s) => s.id),
    subeler: rows,
  };
}

/** Şubenin bağlantısı (ekranın kendi saatiyle): `canli`; `eski` gün açık ama 10 dakikadır veri yok; `cevrimdisi` yarım saattir hiç */
export type SubeBaglantisi = 'canli' | 'eski' | 'cevrimdisi';
export function subeDurumu(s: Pick<TumuSube, 'at' | 'gunAcik'>, now: number): SubeBaglantisi {
  const age = now - s.at;
  if (age > SUBE_CEVRIMDISI_MS) return 'cevrimdisi';
  return s.gunAcik && age > SUBE_ESKI_MS ? 'eski' : 'canli';
}

/** Seçicide ve başlıkta şubenin adı: ad yoksa kimliğin başı ("Şube 3f2a"; İngilizcede "Branch 3f2a"). Dil ya da ekranın çevirisi hep verilir */
export const subeEtiketiOf = (s: { id: string; ad: string | null }, dil: Dil | ((anahtar: DilAnahtari, degerler?: Degerler) => string)) => {
  const kimlik = { kimlik: s.id.slice(0, 4) };
  return s.ad?.trim() || (typeof dil === 'function' ? dil('tumu.subeAdsiz', kimlik) : cevir(dil, 'tumu.subeAdsiz', kimlik));
};
