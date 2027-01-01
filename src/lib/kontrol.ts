import { queryOptions, useQuery } from '@tanstack/react-query';
import { useMemo } from 'react';
import { type DavetRolu, type DavetYaniti, type IkiAdimBaslatYaniti, type IkiAdimDurumu, komutDogrula, type KomutIstegi, type KomutYaniti, type KontrolPaneli, type KontrolVergisi, type UyeGecmisiYaniti, type UyeSubeIstegi, type UzaktanUye } from '@shared/kontrol';
import { type FiyatIstegi, type FiyatYaniti, type IptalIstegi, type IptalYaniti, KONTROL_MENU_YOLU, type KontrolMenuYaniti } from '@shared/panel-fiyat';
import { ASISTAN_AYAR_YOLU, ASISTAN_GECMIS_YOLU, type AsistanAyarIstegi, type AsistanAyarYaniti, type AsistanGecmisYaniti, KASA_KURULUM_ONIZLE_YOLU, KASA_KURULUM_YOLU, type KasaKurulumDurumu, type KasaKurulumPlani, type KasaKurulumSonucu } from '@shared/asistan';
import type { Dil } from '@shared/dil';
import type { BootstrapDTO } from '@shared/types';
import { ApiError, get, post } from './api';
import { REMOTE, REMOTE_STALE_MS, remoteSetupQuery, type UzaktanErisim } from './remote';
import { KullaniciHatasi } from './uyari-sinifi';

/**
 * AsilPOS Uzaktan › Uzaktan yönetim'in istemcisi (docs/UZAKTAN-YONETIM.md; sözleşme shared/kontrol.ts): panel uçları,
 * sorgu anahtarları, yoklama ve PIN şifrelemesi. İstekler seçili dükkânın başlığıyla gider (api.ts).
 *
 * Açık PIN yalnız formun belleğinde durur: gönderirken kasanın açık anahtarıyla burada şifrelenir, buluta yalnız şifreli
 * metin gider. PIN hiçbir günlüğe, hata iletisine ya da depolamaya yazılmaz; form gönderimden sonra alanı boşaltır.
 */

/** Panel uçları (api/_kontrol.ts): okuma GET, her değişiklik POST (e-posta adreste değil gövdede gider) */
export const KONTROL_UCLARI = {
  durum: '/kontrol/durum',
  komut: '/kontrol/komut',
  iptal: '/kontrol/iptal',
  uyeler: '/kontrol/uyeler',
  uyeGecmis: '/kontrol/uye-gecmis',
  uye: '/kontrol/uye',
  uyeRol: '/kontrol/uye-rol',
  uyeSil: '/kontrol/uye-sil',
  uyeSube: '/kontrol/uye-sube',
  uyeIkiAdim: '/kontrol/uye-iki-adim',
} as const;

/** Üyenin kendi iki adımlı girişi (Hesabım; api/_iki-adim.ts): yalnız üye oturumuyla */
export const IKI_ADIM_UCLARI = {
  durum: '/uzaktan/iki-adim',
  baslat: '/uzaktan/iki-adim/baslat',
  onayla: '/uzaktan/iki-adim/onayla',
  kapat: '/uzaktan/iki-adim/kapat',
} as const;

export const kontrolAnahtari = {
  hepsi: ['kontrol'] as const,
  durum: ['kontrol', 'durum'] as const,
  uyeler: ['kontrol', 'uyeler'] as const,
  uyeGecmis: ['kontrol', 'uye-gecmis'] as const,
  ikiAdim: ['kontrol', 'iki-adim'] as const,
};

/**
 * Yoklama: bekleyen işlem varken ve kasa çevrimiçiyken 15 sn (kasa komutu alınca dakikada bir uğrar, sonuç çabuk
 * görünsün), yoksa 60 sn: kasa kapalıyken bekleyen işlem saatlerce sürebilir, her yoklama Redis'i okur. Sekme gizliyken
 * hiç sorulmaz (TanStack Query `refetchIntervalInBackground` kapalı; görünür olunca bir kez yenilenir), src/lib/remote.ts'teki kalıp
 */
export const KONTROL_HIZLI_MS = 15_000;
export const KONTROL_YAVAS_MS = 60_000;
export const kontrolYoklamaMs = (d: Pick<KontrolPaneli, 'bekleyen' | 'kasa'> | undefined, now = Date.now()) => {
  const sonGorulme = d?.kasa?.sonGorulme;
  const cevrimici = sonGorulme != null && now - sonGorulme <= REMOTE_STALE_MS;
  return d?.bekleyen.length && cevrimici ? KONTROL_HIZLI_MS : KONTROL_YAVAS_MS;
};

export const kontrolDurumSorgusu = queryOptions({
  queryKey: kontrolAnahtari.durum,
  queryFn: () => get<KontrolPaneli>(KONTROL_UCLARI.durum),
  refetchInterval: (q) => kontrolYoklamaMs(q.state.data),
});

/**
 * Belli bir dükkânın paneli (Uzaktan › Merkez'in dükkân penceresi: o kasanın Sürüm bölümü). Seçili şubeden bağımsız:
 * istek `x-laf-dukkan` olarak o kurulumla gider. Pencere açıkken aynı yoklama kuralı
 */
export const dukkanPaneliSorgusu = (dukkan: string) =>
  queryOptions({
    queryKey: [...kontrolAnahtari.hepsi, 'dukkan', dukkan] as const,
    queryFn: () => get<KontrolPaneli>(KONTROL_UCLARI.durum, { dukkan }),
    refetchInterval: (q) => kontrolYoklamaMs(q.state.data),
  });

/**
 * Kabuğun menüsü ve patron panelinin kartı için: Merkez yalnız panelin sahibine, Uzaktan yönetim parolasız görünümde hiç
 * (uçları 403 der, "Yeniden dene" bir şey değiştirmez). Rol, Uzaktan yönetim'in kendi sorgusundan bir kez okunur
 * (açılışta; yoklanmaz, sayfa açıkken sayfanın yoklaması tazeler). Rol bilinmezken (yükleniyor, hata) menü açık kalır:
 * uç zaten denetler
 */
export function useUzaktanErisim(): UzaktanErisim {
  const setup = useQuery({ ...remoteSetupQuery, enabled: REMOTE, staleTime: Infinity, refetchOnWindowFocus: false });
  // Parolasız görünüm gerçek giriş değil; kafe bağlanmadan örnek gün (demo) ise örnek panel açılır
  const parolasiz = !!setup.data?.open && !setup.data.demo;
  const rol = useQuery({ ...kontrolDurumSorgusu, enabled: REMOTE && setup.isSuccess && !parolasiz, refetchInterval: false, staleTime: 5 * 60_000, retry: false, select: (d) => d.ben.rol });
  const merkez = !parolasiz && (rol.data === undefined || rol.data === 'sahip');
  // Aynı değerde aynı nesne: menüyü kuran useMemo'lar her çizimde yeniden kurmasın
  return useMemo(() => ({ merkez, kontrol: !parolasiz }), [merkez, parolasiz]);
}

/** Bu üye denemeyi Uzaktan'dan bitirebilir mi: panelin sahibi ve kasa `deneme.bitir`i bildiriyor (kartın görünme koşulu) */
export const denemeyiUzaktanBitirir = (d: Pick<KontrolPaneli, 'ben' | 'demo' | 'durum'>): boolean => !d.demo && d.ben.rol === 'sahip' && !!d.durum?.turler?.includes('deneme.bitir');

/** Kabuğun deneme şeridi (`acik`: şerit görünüyor): yalnız Uzaktan'da, menünün rol sorgusuyla aynı okuma; bilinmezken false */
export function useDenemeUzaktanBiter(acik: boolean): boolean {
  return useQuery({ ...kontrolDurumSorgusu, enabled: REMOTE && acik, refetchInterval: false, staleTime: 5 * 60_000, retry: false, select: denemeyiUzaktanBitirir }).data === true;
}

/**
 * Uzaktan › Menü'nün fiyatları Asil yönetim panelinden (K5; shared/panel-fiyat.ts): "Panelde bekleyen" ve yazımın güncel
 * `surum`'u. Panelin veritabanı boşta uyur: sekme açıkken dakikada bir, gizliyken hiç sorulmaz; pencere açılınca ayrıca
 * yenilenir. `hedef`: panelin gösterdiği kasa; `panelSube`: eski kasa şubesini özetinde söylemiyorsa açılış verisindeki
 */
export const kontrolMenuSorgusu = (hedef: string | undefined, panelSube: string | null | undefined, dukkan?: string) =>
  queryOptions({
    queryKey: [...kontrolAnahtari.hepsi, 'menu', hedef ?? '', panelSube ?? '', dukkan ?? ''] as const,
    queryFn: () => {
      const q = new URLSearchParams();
      if (hedef) q.set('hedef', hedef);
      if (panelSube) q.set('panelSube', panelSube);
      // Şubeler yan yana (dalga 2): öteki şubenin okuması o kurulumun başlığıyla (hedef de o kurulum)
      return get<KontrolMenuYaniti>(`${KONTROL_MENU_YOLU}${q.size ? `?${q}` : ''}`, dukkan ? { dukkan } : undefined);
    },
    staleTime: 30_000,
    refetchInterval: 60_000,
  });

/** Fiyatı Asil yönetim paneline yazar (kasaya komut gitmez); hata Türkçe iletiyle, panelin ekleri `ApiError.data`'da */
export const fiyatYaz = (istek: FiyatIstegi, dukkan?: string) => post<FiyatYaniti>(KONTROL_MENU_YOLU, istek, dukkan ? { dukkan } : undefined);

/** Panelde bekleyen (anı gelmemiş) fiyatı iptal eder (dalga 2; panelin okuması `iptal: true` derken) */
export const fiyatIptal = (istek: Omit<IptalIstegi, 'islem'>, dukkan?: string) => post<IptalYaniti>(KONTROL_MENU_YOLU, { islem: 'iptal', ...istek }, dukkan ? { dukkan } : undefined);

/** Şubeler yan yana (dalga 2): öteki şubenin kasasının açılış verisi (ürünler ve kasadaki fiyatlar), o kurulumun başlığıyla */
export const dukkanAcilisSorgusu = (dukkan: string) =>
  queryOptions({
    queryKey: ['bootstrap', 'dukkan', dukkan] as const,
    queryFn: () => get<BootstrapDTO>('/bootstrap', { dukkan }),
    staleTime: 60_000,
    refetchInterval: 5 * 60_000,
  });

/** Panele kim girer (yalnız sahip): elle değişir, yoklanmaz */
export const uyelerSorgusu = queryOptions({
  queryKey: kontrolAnahtari.uyeler,
  queryFn: () => get<{ uyeler: UzaktanUye[] }>(KONTROL_UCLARI.uyeler),
});

/** Panel erişiminin geçmişi (yalnız sahip): Geçmiş açılınca ve Erişim'deki işlemden sonra okunur, panelin yoklamasına binmez */
export const uyeGecmisiSorgusu = queryOptions({
  queryKey: kontrolAnahtari.uyeGecmis,
  queryFn: () => get<UyeGecmisiYaniti>(KONTROL_UCLARI.uyeGecmis),
  refetchOnWindowFocus: false,
});

/**
 * Komutu kuyruğa koyar. Önce sözleşmenin doğrulaması burada da koşar (bulut ve kasa yeniden doğrular): eksik alan
 * istek gitmeden Türkçe iletiyle döner, veri sabit sırayla gider. `guncelle` (yalnız gün sonu) da gider: düşüyordu,
 * "Gün sonu al ve güncelle" güncellemeyi hiç istemiyordu (inceleme, 23 Kas 2026). `hedef`: panelin gösterdiği kasa
 * (KontrolPaneli.kurulum; iki şube, 29 Kas 2026): komut yalnız ona gider, seçim o arada değiştiyse bulut reddeder.
 * `vergi`: seçili kasanın vergi görüntüsü (KS23; `KontrolDurumu.vergi`): ürün komutu bulutla aynı oran ve kodlarla
 * doğrulanır; yoksa Türkiye listesiyle, kodsuz (bugünkü)
 */
export async function komutGonder(istek: KomutIstegi, dukkan?: string, vergi?: KontrolVergisi | null): Promise<KomutYaniti> {
  const v = komutDogrula(istek.tur, istek.veri, vergi);
  if (!v.ok) throw new KullaniciHatasi(v.hata);
  // `dukkan`: istek seçili şube yerine bu kurulumla gider (Merkez'in dükkân penceresi; hedefle aynı olmalı)
  return post<KomutYaniti>(
    KONTROL_UCLARI.komut,
    { tur: v.tur, veri: v.veri, ...(istek.ad ? { ad: istek.ad } : {}), ...(v.tur === 'gun.sonu' && istek.guncelle === true ? { guncelle: true } : {}), ...(istek.hedef ? { hedef: istek.hedef } : {}) },
    dukkan ? { dukkan } : undefined,
  );
}

/**
 * Bekleyen işlemi kuyruktan çeker; yanıt geçmişe yazılan "İptal" satırıdır. Kasaya gitmiş işlem ve (sahip değilse)
 * başkasının işlemi iptal edilmez: ileti sunucudan. `hedef`: panelin gösterdiği kasa (birden çok şubede bulut seçimle
 * karşılaştırır; `KomutIstegi.hedef`)
 */
export const komutIptal = (id: string, hedef?: string) => post<KomutYaniti>(KONTROL_UCLARI.iptal, { id, ...(hedef ? { hedef } : {}) });

/** Kişiyi panele ekler (yeniden davet eskisinin yerine geçer); davet kodu yalnız bu yanıtta bir kez görünür. `dil` null: seçilmedi */
export const uyeDavetEt = (eposta: string, rol: DavetRolu, subeler: string[] | null, dil?: Dil | null) => post<DavetYaniti>(KONTROL_UCLARI.uye, { eposta, rol, subeler, ...(dil === undefined ? {} : { dil }) });
export const uyeRolDegistir = (eposta: string, rol: DavetRolu) => post<{ ok: true }>(KONTROL_UCLARI.uyeRol, { eposta, rol });
/** Kişinin göreceği şubeler (null: bütün şubeler); ortamdaki sahipte sahiplikten çıkınca kalacağı rolle birlikte */
export const uyeSubeleriniYaz = (istek: UyeSubeIstegi) => post<{ ok: true }>(KONTROL_UCLARI.uyeSube, istek);
/** Kişinin sonraki isteği oturumu kapatır */
export const uyeKaldir = (eposta: string) => post<{ ok: true }>(KONTROL_UCLARI.uyeSil, { eposta });
/** Kişinin iki adımlı girişini sıfırlar (yalnız sahip, kendisi değil): kişi yalnız parolasıyla girer, oturumu düşmez */
export const uyeIkiAdimSifirla = (eposta: string) => post<{ ok: true }>(KONTROL_UCLARI.uyeIkiAdim, { eposta });

/** Hesabım: iki adımlı giriş açık mı; elle değişir, yoklanmaz */
export const ikiAdimSorgusu = queryOptions({
  queryKey: kontrolAnahtari.ikiAdim,
  queryFn: () => get<IkiAdimDurumu>(IKI_ADIM_UCLARI.durum),
  refetchInterval: false,
  refetchOnWindowFocus: false,
});
/**
 * Açmanın ilk adımı (parolayla): yanıtta karekodun adresi ve elle girilecek anahtar. Sır yalnız bu yanıtta ve pencerenin
 * belleğinde durur; günlüğe ve depolamaya yazılmaz
 */
export const ikiAdimBaslat = (parola: string) => post<IkiAdimBaslatYaniti>(IKI_ADIM_UCLARI.baslat, { parola });
/** Uygulamanın ilk koduyla açar */
export const ikiAdimOnayla = (kod: string) => post<{ ok: true; acik: true }>(IKI_ADIM_UCLARI.onayla, { kod });
/** Parola ve güncel kodla kapatır */
export const ikiAdimKapat = (parola: string, kod: string) => post<{ ok: true; acik: false }>(IKI_ADIM_UCLARI.kapat, { parola, kod });

// ─── PIN şifrelemesi ─────────────────────────────────────────────────────────

/** Web Crypto yalnız güvenli adreste (https) ve güncel tarayıcıda var */
export const SIFRELEME_YOK = 'Bu tarayıcı PIN’i şifreleyemiyor: güncel bir tarayıcıyla ve https adresinden açın';

/** Tarayıcının (ve testte Node'un) Web Crypto'su; tür adı ortamdan bağımsız */
type Subtle = typeof globalThis.crypto.subtle;

export function sifrelemeVar(): boolean {
  return typeof globalThis.crypto !== 'undefined' && !!globalThis.crypto.subtle;
}

/**
 * PIN'i kasanın açık anahtarıyla (`KontrolDurumu.anahtar`: RSA-OAEP 2048, SHA-256; SPKI, base64) şifreler, base64
 * döner. Şifreyi yalnız kasa çözer. Hata iletisi PIN'i içermez
 */
export async function pinSifrele(pin: string, anahtar: string, subtle: Subtle | null = globalThis.crypto?.subtle ?? null): Promise<string> {
  if (!subtle) throw new ApiError(0, SIFRELEME_YOK, 'pin_sifreleme', {});
  const key = await (async () => {
    try {
      return await subtle.importKey('spki', base64Bytes(anahtar), { name: 'RSA-OAEP', hash: 'SHA-256' }, false, ['encrypt']);
    } catch {
      throw new ApiError(0, 'Kasanın PIN anahtarı okunamadı: kasa bir sonraki bağlantısında yeniler, birkaç dakika sonra yeniden deneyin', 'pin_anahtari', {});
    }
  })();
  const sifreli = await subtle.encrypt({ name: 'RSA-OAEP' }, key, new TextEncoder().encode(pin));
  return bytesBase64(new Uint8Array(sifreli));
}

/** base64 ya da base64url (dolgulu ya da dolgusuz) → bayt */
function base64Bytes(b64: string): Uint8Array<ArrayBuffer> {
  let s = b64.replace(/\s+/g, '').replace(/-/g, '+').replace(/_/g, '/');
  while (s.length % 4) s += '=';
  const bin = atob(s);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

function bytesBase64(b: Uint8Array): string {
  let s = '';
  for (const x of b) s += String.fromCharCode(x);
  return btoa(s);
}

/**
 * Kasa Asistanının ayarı (yalnız sahip; api/_asistan.ts, shared/asistan.ts): ortam var/yok ve ayar. Kart açılınca bir kez
 * okunur; yoklanmaz, odağa dönünce de sorulmaz (ortam hazır değilken bulut Redis'e de gitmez)
 */
export const asistanAyarSorgusu = queryOptions({
  queryKey: ['asistan', 'ayar'] as const,
  queryFn: () => get<AsistanAyarYaniti>(ASISTAN_AYAR_YOLU),
  staleTime: 5 * 60_000,
  refetchInterval: false,
  refetchOnWindowFocus: false,
});

/** Asistan ayarını değiştirir (yalnız gönderilen alan); yanıt yeni ayar */
export const asistanAyarYaz = (istek: AsistanAyarIstegi) => post<AsistanAyarYaniti>(ASISTAN_AYAR_YOLU, istek);

/**
 * Kasa asistanının kurulum durumu (yalnız sahip; api/_asistan.ts `kurulumUcu`): kurulu mu, bu sürümün ayarlarıyla mı. Kart
 * açılınca bir kez okunur, yoklanmaz
 */
export const kasaKurulumSorgusu = queryOptions({
  queryKey: ['asistan', 'kasa-kurulum'] as const,
  queryFn: () => get<KasaKurulumDurumu>(KASA_KURULUM_YOLU),
  staleTime: 5 * 60_000,
  refetchInterval: false,
  refetchOnWindowFocus: false,
});

/** Kurulumun kuru çalıştırması: hiçbir şey yazmaz */
export const kasaKurulumOnizle = () => post<KasaKurulumPlani>(KASA_KURULUM_ONIZLE_YOLU);

/** Önizlemesi onaylanan kurulum (`onay`: planın özeti; plan değiştiyse bulut yazmaz) */
export const kasaKurulumYap = (onay: string) => post<KasaKurulumSonucu>(KASA_KURULUM_YOLU, { onay });

/**
 * Asistanın son görüşmeleri (yalnız sahip; api/_asistan.ts `gecmisUcu`): özet, süre, kanal, rapor sayısı. Kart açılınca bir
 * kez okunur; yoklanmaz, "Yenile" ile yeniden sorulur
 */
export const asistanGecmisSorgusu = queryOptions({
  queryKey: ['asistan', 'gecmis'] as const,
  queryFn: () => get<AsistanGecmisYaniti>(ASISTAN_GECMIS_YOLU),
  staleTime: 5 * 60_000,
  refetchInterval: false,
  refetchOnWindowFocus: false,
});
