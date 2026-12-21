/**
 * Önceki sürüme bilinçli dönüş (GERİ1; docs/03-ENTEGRASYON.md §4g). MO-51a kazara inmeyi kapatır (güncelleyici, Merkez ve
 * kurulum kendiliğinden eski derlemeye inmez); bu dosya patronun ya da yöneticinin bilerek başlattığı dönüşün kurallarıdır.
 * Kasa (server/lib/surum-donusu.ts) ve AsilPOS Uzaktan (api/_kontrol.ts) aynı denetimi buradan yapar; tarayıcıda da çalışır.
 *
 * Seçilebilir sürümler güncelleme kanalının `surumler.json`'ındadır (kanal.mjs; son 10 derleme, GitHub Releases'teki son 10
 * kuralıyla aynı sayı): her kayıt o derlemenin `surum.json`'ı, yükü kanalda durur. Yanında `gocler`: depodaki bütün
 * göçlerin ileri uyumlu olup olmadığı (eski sürüm yeni tabloyu ve sütunu yok sayabilir mi).
 *
 * Denetimler (hepsi geçmeden dönülmez):
 * - Gün kapalı: canlı şubede plansız kesinti yok; gün sonundan sonra ya da gün kapalıyken.
 * - Veritabanı: veritabanına uygulanmış son göç (`gocSon`, drizzle'ın `__drizzle_migrations` kaydı) hedefin bildiği son
 *   göçten yeniyse aradaki göçlerin hepsi ileri uyumlu olmalı (yalnız yeni tablo, yeni boş bırakılabilir sütun, dizin);
 *   değilse ya da biri listede yoksa reddedilir, nedeni yazılır.
 * - Menü kipi (MO-51a): kasa menüyü Asil yönetim panelinden alıyorsa ve hedef o kipi bilmiyorsa reddedilir. Kipi kendiliğinden
 *   `site`ye almak menünün kaynağını değiştirir (ürün, fiyat); bu iş panelin ve kasadaki "Menüyü yine siteden al"ın
 *   (K4 geri dönüş yolu, yedekli) kararıdır, dönüşün yan etkisi olamaz. Bu yüzden güvenli olan reddetmektir.
 * - Şube profili (KP-4, profil seviyesi): kasanın profili varsayılan değilse (ülke, para birimi, vergi) ve hedefin profil
 *   seviyesi kasanın gerektirdiğinden düşükse reddedilir (shared/profil.ts `PROFIL_SEVIYESI`). Profili varsayılan olan
 *   kasada gereken seviye 0'dır: bu satır her zaman geçer.
 * - Uzaktan anahtarı (yalnız ortak anahtarı olmayan kasada): 0.88.0'dan eski sürüm şube anahtarını tek başına bilmez,
 *   Uzaktan'ı ve bulut yedeğini sessizce kapatırdı; reddedilir.
 * - Sabitleme: dönülen sürümde otomatik güncelleme kalmalı. Hedef sabitlemeyi biliyorsa (0.5.0 ve sonrası, `sabitleme`)
 *   kendisi tutar; bilmiyorsa Merkez'in hedefi tutar (eski güncelleyiciler Merkez'in derlemesini üst sınır sayar). Kasa
 *   Merkez'e bağlı değilse ve hedef sabitlemeyi bilmiyorsa ertesi gün yine yeni sürüme çıkardı: reddedilir.
 */
import { bilinmeyenKipler, kipListesi, kipSeviyesi } from './menu-kipi-uyumu.js';
import { profilEngeli, profilSeviyesi } from './profil.js';

/** Kanalda tutulan son sürüm sayısı (GitHub Releases'teki son 10 kuralıyla aynı) */
export const SURUM_LISTESI_EN_COK = 10;
/** Dönüş nedeninin uzunluğu */
export const DONUS_NEDENI_EN_COK = 200;

/** Depodaki bir göç: drizzle'ın `when`'i (veritabanındaki `created_at`), adı ve eski sürümün onu yok sayıp sayamayacağı */
export interface GocKaydi {
  when: number;
  ad: string;
  ileriUyumlu: boolean;
  /** Uyumlu değilse kısa nedeni ("sütun siliniyor") */
  neden: string | null;
}

/** Kanalın listesindeki bir sürüm (surumler.json'daki manifestin kasa ve bulutun okuduğu kısmı) */
export interface SurumKaydi {
  build: number;
  surum: string;
  /** Derlemenin tarihi (ISO) */
  tarih: string;
  /** main'e giren işin başlığı */
  not: string | null;
  /** Sürüm notlarından (CHANGELOG.md) o sürümün maddeleri */
  ozet: string[];
  /** Derlemenin bildiği son göç; bilinmiyorsa null */
  goc: { son: number; ad: string } | null;
  /** Bildiği menü kipleri (MO-51a); alan yoksa null */
  menuKipleri: string[] | null;
  menuKipSeviyesi: number;
  /** Profil yetenek seviyesi (surum.json `profilSeviyesi`; KP-4); alan yoksa 0 (okuyucu hep yazar; yoksa 0 sayılır) */
  profilSeviyesi?: number;
  /** Sürüm sabitlemesini ve önceki sürüme dönüşü biliyor mu (0.5.0 ve sonrası) */
  sabitleme: boolean;
}

export interface SurumListesi {
  surumler: SurumKaydi[];
  gocler: GocKaydi[];
}

/** Kasanın sabitlenmiş sürümü (veri klasöründe guncelleme/sabit.json; nabızla Merkez'e) */
export interface Sabitleme {
  build: number;
  surum: string;
  /** Sabitlendiği an (kasanın saati; kimlik gibi kullanılır: Uzaktan'ın kaldırması bu anı söyler) */
  at: number;
  kim: string;
  neden: string;
  /** Önceki sürüme dönüşle mi sabitlendi (değilse "Sürümü sabitle") */
  donus: boolean;
}

const SEMVER = /^\d{1,5}\.\d{1,5}\.\d{1,5}$/;
const isRecord = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
const metin = (v: unknown, max: number) => (typeof v === 'string' ? v.replace(/[\u0000-\u001f\u007f]+/g, ' ').trim().slice(0, max) : '');
const buildMi = (v: unknown): v is number => Number.isInteger(v) && (v as number) >= 1e9 && (v as number) <= 1e11;

/** Sabitleme kaydı (dosya, nabız): beklenmeyen değer düşer, okunamazsa null */
export function sabitlemeOku(v: unknown): Sabitleme | null {
  if (!isRecord(v) || !buildMi(v.build) || !Number.isSafeInteger(v.at) || (v.at as number) <= 0) return null;
  return { build: v.build, surum: metin(v.surum, 40), at: v.at as number, kim: metin(v.kim, 80), neden: metin(v.neden, DONUS_NEDENI_EN_COK), donus: v.donus === true };
}

/** Kanalın surumler.json'u → liste (bozuk kayıt düşer, en yeni üstte); anlaşılmazsa null */
export function surumListesiOku(v: unknown): SurumListesi | null {
  if (!isRecord(v) || v.v !== 1 || !Array.isArray(v.surumler)) return null;
  const surumler: SurumKaydi[] = [];
  for (const m of v.surumler.slice(0, SURUM_LISTESI_EN_COK * 2)) {
    if (!isRecord(m) || !buildMi(m.build) || typeof m.version !== 'string' || !SEMVER.test(m.version)) continue;
    if (surumler.some((s) => s.build === m.build)) continue;
    const goc = isRecord(m.goc) && Number.isSafeInteger(m.goc.son) && (m.goc.son as number) > 0 ? { son: m.goc.son as number, ad: metin(m.goc.ad, 80) } : null;
    surumler.push({
      build: m.build,
      surum: m.version,
      tarih: typeof m.date === 'string' && m.date.length <= 40 ? m.date : new Date(m.build * 1000).toISOString(),
      not: metin(m.not, 200) || null,
      ozet: Array.isArray(m.ozet) ? m.ozet.slice(0, 8).map((x) => metin(x, 300)).filter(Boolean) : [],
      goc,
      menuKipleri: kipListesi(m.menuKipleri),
      menuKipSeviyesi: kipSeviyesi(m.menuKipSeviyesi),
      profilSeviyesi: profilSeviyesi(m.profilSeviyesi),
      sabitleme: m.sabitleme === 1 || m.sabitleme === true,
    });
  }
  surumler.sort((a, b) => b.build - a.build);
  const gocler: GocKaydi[] = [];
  if (Array.isArray(v.gocler)) {
    for (const g of v.gocler.slice(0, 2000)) {
      if (!isRecord(g) || !Number.isSafeInteger(g.when) || (g.when as number) <= 0) continue;
      gocler.push({ when: g.when as number, ad: metin(g.ad, 80), ileriUyumlu: g.ileriUyumlu === true, neden: metin(g.neden, 120) || null });
    }
  }
  return { surumler: surumler.slice(0, SURUM_LISTESI_EN_COK), gocler };
}

/** Dönülecek kasanın durumu: kasa kendisi bilir, Uzaktan nabızdan */
export interface DonusKasasi {
  /** Kurulu derleme; git ile çalışan sunucuda null */
  build: number | null;
  /** Açık gün var mı; bilinmiyorsa null */
  gunAcik: boolean | null;
  /** Veritabanına uygulanmış son göç (drizzle `created_at`); bilinmiyorsa null */
  gocSon: number | null;
  /** Menü kipinin gerektirdiği kipler ve kasadaki kip yetenek seviyesi (MO-51a) */
  gerekenKipler: readonly string[];
  menuKipSeviyesi: number;
  /**
   * Kasanın gerektirdiği profil seviyesi (KP-4; shared/profil.ts gerekenProfilSeviyesi): profili varsayılan değilse
   * çalışan sürümün seviyesi, yoksa 0. Alan yoksa (eski kasa, nabzında yok) 0: hiçbir şey engellenmez
   */
  profilSeviyesi?: number;
  /**
   * Kasada ortak anahtar yok, yalnız şube anahtarı var (yurt dışı ya da mağaza; docs/07-UZAKTAN-ERISIM.md §6). Kasa kendisi
   * bilir; Uzaktan nabızdan göremez, dönüşü kasa komutu alınca reddeder
   */
  yalnizSubeAnahtari?: boolean;
  /** Kasa Merkez'e bağlı mı (eski güncelleyiciyi Merkez'in hedefi sabit tutar) */
  merkez: boolean;
}

/** Uzaktan'a yalnız şube anahtarıyla bağlanabilen ilk sürüm: öncesinde kasa Uzaktan'ı, Merkez'i ve bulut yedeğini sessizce kapatır */
const YALNIZ_SUBE_ILK_SURUM = [0, 88, 0] as const;
const yalnizSubeBilir = (surum: string): boolean => {
  const p = surum.split('.').map(Number);
  for (const [i, n] of YALNIZ_SUBE_ILK_SURUM.entries()) if (p[i] !== n) return (p[i] ?? 0) > n;
  return true;
};

export type DenetimKodu = 'surum' | 'gun' | 'goc' | 'kip' | 'profil' | 'anahtar' | 'sabitleme';
export interface DonusDenetimi {
  kod: DenetimKodu;
  /** Satırın adı ("Gün kapalı") */
  ad: string;
  tamam: boolean;
  /** Geçtiyse kısa açıklama, geçmediyse nedeni */
  mesaj: string;
}

/** Hedefle kasa arasındaki göçlerden ileri uyumlu olmayanlar ya da bilinmeyen; boşsa veritabanı uyumlu */
export function gocEngeli(hedefGoc: SurumKaydi['goc'], gocSon: number | null, gocler: readonly GocKaydi[]): string | null {
  if (gocSon == null) return 'Kasanın veritabanı düzeyi bilinmiyor';
  if (!hedefGoc) return 'Bu sürümün tanıdığı veritabanı düzeyi bilinmiyor';
  if (gocSon <= hedefGoc.son) return null;
  // Veritabanının son göçü listede yoksa aradaki göçler bilinemez (daha yeni bir sürümden kalmış olabilir)
  if (!gocler.some((g) => g.when === gocSon)) return 'Veritabanındaki son değişiklik güncelleme kanalının listesinde yok; uyumu denetlenemedi';
  const ara = gocler.filter((g) => g.when > hedefGoc.son && g.when <= gocSon);
  const kotu = ara.filter((g) => !g.ileriUyumlu);
  if (!kotu.length) return null;
  const ilk = kotu[0]!;
  return `Veritabanında bu sürümün geri alamayacağı değişiklik var (${ilk.ad}${ilk.neden ? `: ${ilk.neden}` : ''}${kotu.length > 1 ? ` ve ${kotu.length - 1} değişiklik daha` : ''})`;
}

/**
 * Dönüşün denetimleri (saf; sırası ekrandaki sırası). Bir satır geçmezse dönülmez. Yedeği kasa dönüşün hemen öncesinde
 * alır (alınamazsa dönülmez): o satır burada değil, kasadaki işlemde
 */
export function donusDenetimleri(hedef: SurumKaydi, kasa: DonusKasasi, gocler: readonly GocKaydi[]): DonusDenetimi[] {
  const out: DonusDenetimi[] = [];
  const surumMesaji =
    kasa.build == null
      ? 'Kurulu sürümün derleme numarası bilinmiyor (bu sunucu elle güncellenir)'
      : hedef.build === kasa.build
        ? 'Bu sürüm zaten kurulu'
        : hedef.build > kasa.build
          ? 'Bu sürüm kurulu sürümden yeni; yeni sürüme "Şimdi güncelle" ile geçilir'
          : null;
  out.push({ kod: 'surum', ad: 'Önceki sürüm', tamam: !surumMesaji, mesaj: surumMesaji ?? `Kurulu sürümden eski (${hedef.surum})` });
  out.push({
    kod: 'gun',
    ad: 'Gün kapalı',
    tamam: kasa.gunAcik === false,
    mesaj: kasa.gunAcik === false ? 'Kasada açık gün yok' : kasa.gunAcik === true ? 'Kasada gün açık: dönüş gün sonundan sonra yapılır' : 'Kasada günün açık olup olmadığı bilinmiyor',
  });
  const goc = gocEngeli(hedef.goc, kasa.gocSon, gocler);
  out.push({ kod: 'goc', ad: 'Veritabanı uyumu', tamam: !goc, mesaj: goc ?? 'Bu sürüm veritabanını okuyabilir' });
  const kipler = bilinmeyenKipler(kasa.gerekenKipler, hedef.menuKipleri, kasa.menuKipSeviyesi, hedef.menuKipSeviyesi);
  out.push({
    kod: 'kip',
    ad: 'Menünün kaynağı',
    tamam: !kipler.length,
    mesaj: kipler.length
      ? 'Bu sürüm menünün Asil yönetim panelinden alınmasını bilmiyor; menü bozulmasın diye dönülmez. Önce kasada "Menüyü yine siteden al" ya da Asil yönetim panelinde menünün kaynağını siteye alın, sonra yeniden deneyin'
      : 'Bu sürüm kasanın menü kaynağını biliyor',
  });
  const gerekenProfil = profilSeviyesi(kasa.profilSeviyesi);
  const profil = profilEngeli(gerekenProfil, hedef.profilSeviyesi);
  out.push({
    kod: 'profil',
    ad: 'Şube profili',
    tamam: !profil,
    mesaj: profil
      ? 'Bu sürüm şube profilini (ülke, para birimi, vergi) bilmiyor; tutarlar ve vergi yanlış görünmesin diye dönülmez'
      : gerekenProfil
        ? 'Bu sürüm şube profilini (ülke, para birimi, vergi) biliyor'
        : 'Kasa olağan şube profilinde (Türkiye, TL); her sürüm uygun',
  });
  // Yalnız şube anahtarı olan kasada (kafede satır yok): eski sürüm bulutu ve yedeği hiçbir uyarı vermeden kapatırdı
  if (kasa.yalnizSubeAnahtari) {
    const bilir = yalnizSubeBilir(hedef.surum);
    out.push({
      kod: 'anahtar',
      ad: 'Uzaktan anahtarı',
      tamam: bilir,
      mesaj: bilir ? 'Bu sürüm yalnız şube anahtarıyla AsilPOS Uzaktan’a bağlanır' : 'Bu sürüm yalnız şube anahtarıyla AsilPOS Uzaktan’a bağlanamaz: uzaktan görünüm ve bulut yedeği kapanırdı, dönülmez',
    });
  }
  const sabit = hedef.sabitleme || kasa.merkez;
  out.push({
    kod: 'sabitleme',
    ad: 'Sürüm sabitlenir',
    tamam: sabit,
    mesaj: hedef.sabitleme
      ? 'Otomatik güncelleme bu sürümde kalır; "Sabitlemeyi kaldır" ile yeniden açılır'
      : kasa.merkez
        ? 'Otomatik güncelleme bu sürümde kalır (Merkez tutar); "Sabitlemeyi kaldır" ile yeniden açılır'
        : 'Bu sürüm sürüm sabitlemeyi bilmiyor ve kasa Merkez’e bağlı değil: ertesi gün yine yeni sürüme çıkardı',
  });
  return out;
}

/** İlk geçmeyen denetimin nedeni; hepsi geçtiyse null */
export const donusEngeli = (d: readonly DonusDenetimi[]) => d.find((x) => !x.tamam)?.mesaj ?? null;

/**
 * "Bu sürümde kalsın" (sabitleme; kurulu ya da daha yeni sürüm) verilebilir mi; verilemezse nedeni (saf). Kurulu sürüm
 * sabitlenir; daha yeni sürüm sabitlenince kasa ona gün kapalıyken (ya da "Şimdi güncelle"yle, gün açıkken asla) geçer ve
 * orada kalır. Eski sürüm buradan seçilmez: ona yalnız dönüş (`donusDenetimleri`, yedek ve göç uyumuyla) iner. Menünün
 * kaynağı (MO-51a): kasanın menü kipini bilmeyen daha yeni sürüm de sabitlenmez (güncelleyici zaten kurmaz); şube
 * profilini uygulayamayan da (KP-4)
 */
export function kalmaEngeli(hedef: SurumKaydi, kasa: Pick<DonusKasasi, 'build' | 'gerekenKipler' | 'menuKipSeviyesi' | 'profilSeviyesi'>): string | null {
  if (kasa.build == null) return 'Kurulu sürümün derleme numarası bilinmiyor (bu sunucu elle güncellenir)';
  if (hedef.build < kasa.build) return 'Bu sürüm kurulu sürümden eski: eski sürüme “Bu sürüme dön” ile dönülür';
  if (hedef.build > kasa.build && bilinmeyenKipler(kasa.gerekenKipler, hedef.menuKipleri, kasa.menuKipSeviyesi, hedef.menuKipSeviyesi).length) {
    return 'Bu sürüm menünün Asil yönetim panelinden alınmasını bilmiyor; menü bozulmasın diye bu sürüme geçilmez';
  }
  // Şube profili (KP-4): profilini uygulayamayan daha yeni sürüm de sabitlenmez (güncelleyici kurmaz)
  if (hedef.build > kasa.build && profilEngeli(kasa.profilSeviyesi, hedef.profilSeviyesi)) {
    return 'Bu sürüm şube profilini (ülke, para birimi, vergi) bilmiyor; tutarlar ve vergi yanlış görünmesin diye bu sürüme geçilmez';
  }
  return null;
}

/** Uzaktan'daki "Sürüm" kartı (KontrolPaneli.surum): kasanın sabitlemesi ve dönülebilecek sürümler, denetimleriyle */
export interface UzaktanSurumBilgisi {
  sabit: Sabitleme | null;
  /** Sabitlenen sürüme dönüldü (kasa o derlemede çalışıyor) */
  donuldu: boolean;
  /** `kalEngel`: "Bu sürümde kalsın"ın nedeni (`kalmaEngeli`); null verilebilir. Bu işten önceki bulut alanı göndermez */
  surumler: (SurumKaydi & { denetimler: DonusDenetimi[]; engel: string | null; kurulu: boolean; kalEngel?: string | null })[];
  /** Kanalın listesi okunamadıysa nedeni */
  hata: string | null;
}

/**
 * Merkez'in kaydından (kurulum ve nabız birleşik: build, gunAcik, gocSon, gerekenKipler, menuKipSeviyesi, profilSeviyesi,
 * sabit, sabitKaldirildi) Uzaktan'ın sürüm kartı. Denetimler kasanın son nabzına göredir; kasa komutu alınca yeniden denetler
 */
export function uzaktanSurumBilgisi(liste: SurumListesi | null, kayit: Record<string, unknown>): UzaktanSurumBilgisi {
  const s0 = sabitlemeOku(kayit.sabit);
  const sabit = s0 && kayit.sabitKaldirildi !== s0.at ? s0 : null;
  const build = buildMi(kayit.build) ? kayit.build : null;
  const donuldu = !!sabit && build === sabit.build;
  if (!liste) return { sabit, donuldu, surumler: [], hata: 'Güncelleme kanalının sürüm listesi okunamadı' };
  const kasa: DonusKasasi = {
    build,
    gunAcik: typeof kayit.gunAcik === 'boolean' ? kayit.gunAcik : null,
    gocSon: Number.isSafeInteger(kayit.gocSon) && (kayit.gocSon as number) > 0 ? (kayit.gocSon as number) : null,
    gerekenKipler: kipListesi(kayit.gerekenKipler) ?? [],
    menuKipSeviyesi: kipSeviyesi(kayit.menuKipSeviyesi),
    profilSeviyesi: profilSeviyesi(kayit.profilSeviyesi),
    merkez: true,
  };
  return {
    sabit,
    donuldu,
    hata: null,
    surumler: liste.surumler.map((s) => {
      const denetimler = donusDenetimleri(s, kasa, liste.gocler);
      return { ...s, denetimler, engel: donusEngeli(denetimler), kurulu: s.build === build, kalEngel: kalmaEngeli(s, kasa) };
    }),
  };
}

/** Ekranda ve kayıtta sürümün adı ve derleme numarası: "0.4.1 (1796122969)" */
export const surumAdi = (s: { surum: string; build: number }) => `${s.surum || 'sürüm'} (${s.build})`;
