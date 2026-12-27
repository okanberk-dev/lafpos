import { useQuery } from '@tanstack/react-query';
import { useEffect, useLayoutEffect, useState } from 'react';
import { useSearchParams } from 'react-router';
import { gecerliDil, VARSAYILAN_DIL } from '@shared/dil';
import type { CustomerDisplaySettings, DisplayConfigDTO, DisplayStateDTO } from '@shared/types';
import { CustomerDisplayView, DISPLAY_DEFAULTS, ilkAyar } from '@/components/display/CustomerDisplayView';
import { get } from '@/lib/api';
import { DISPLAY_CONFIG_KEY } from '@/lib/bootDark';
import { varsayilanDil } from '@/lib/dil';
import { sitesizSayfa } from '@/lib/kimlik';
import { useTick } from '@/lib/hooks';
import { useIsletmeLogosu } from '@/lib/isletmeLogosu';
import { useMusteriGorselleri } from '@/lib/musteriGorselleri';
import { paraEkranProfiliniKur } from '@/lib/para';
import { useBusinessName } from '@/lib/publicInfo';
import { staleReload } from '@/lib/staleReload';
import { useTheme } from '@/lib/theme';
import { useWakeLock } from '@/lib/wakelock';

/** "Teşekkürler" bu kadar kalır, sonra hoş geldiniz; çağrı numarası varsa müşteri onu okuyabilsin diye biraz daha */
const THANKS_MS = 10_000;
const THANKS_CALL_MS = 15_000;
/** Son görünüm bu cihazda saklanır: sonraki açılışta ilk kare doğru temada (ayar gelmeden; bootDark okur) */
const CONFIG_KEY = DISPLAY_CONFIG_KEY;
/**
 * Bu kadar süre kasadan yanıt gelmezse (bağlantı koptu, sunucu yeniden başladı) sayfa, kasa yeniden yanıt verince
 * sessizce yenilenir (`staleReload`)
 */
const STALE_RELOAD_MS = 90_000;
/** Yenilemeler arası en az süre (kasa yanıt verdiği halde ekranın sorguları düzelmiyorsa ekran sürekli yanıp sönmesin) */
const RELOAD_GAP_MS = 5 * 60_000;
const RELOAD_KEY = 'asilpos.musteri.yenileme';

function reloadPage() {
  try {
    const last = Number(sessionStorage.getItem(RELOAD_KEY) ?? 0);
    if (Date.now() - last < RELOAD_GAP_MS) return;
    sessionStorage.setItem(RELOAD_KEY, String(Date.now()));
  } catch {
    /* depolama yoksa yine yenile */
  }
  window.location.reload();
}

function cachedConfig(): DisplayConfigDTO | undefined {
  try {
    const raw = localStorage.getItem(CONFIG_KEY);
    if (!raw) return undefined;
    const c = { ...DISPLAY_DEFAULTS, businessName: '', ...JSON.parse(raw) } as DisplayConfigDTO;
    // 0.97.0'dan önce saklanan ayar mağazada kafenin adını taşıyabilir: ad kasadan yeniden gelene dek boş kalır
    return sitesizSayfa() && c.businessName === "L'Affogato" ? { ...c, businessName: '' } : c;
  } catch {
    return undefined;
  }
}

/**
 * Müşteri ekranı (iki ekranlı kasanın ikinci monitörü ya da müşteriye dönük tablet): kasadaki adisyonun kalemleri ve
 * tutarı, ödeme bitince teşekkür, boşta karşılama. Kasa Adisyon › İşlemler › Müşteri ekranı'ndan yansıtır; ekran adı
 * ?ekran=. Personel girişi istemez. Görünüm Yönetim › Müşteri ekranı'ndan (tema, metinler, duyurular, karekod, boştaki
 * görseller); ekranın kendi metinleri şubenin dilinde (ayarın `dil` alanı, KS17);
 * `?tema=acik` ayarın temasını porselene çevirir (eski kurulum adresleri).
 */
export default function CustomerDisplayPage() {
  const businessName = useBusinessName();
  const now = useTick(2_000);
  const [params] = useSearchParams();
  const code = (params.get('ekran') ?? 'kasa').toLowerCase().replace(/[^a-z0-9-]/g, '').slice(0, 24) || 'kasa';
  useWakeLock(true);
  const config = useQuery({ queryKey: ['display-config'], queryFn: () => get<DisplayConfigDTO>('/public/display-config'), refetchInterval: 30_000, initialData: cachedConfig, initialDataUpdatedAt: 0 });
  useEffect(() => {
    if (!config.data || !config.dataUpdatedAt) return;
    try {
      localStorage.setItem(CONFIG_KEY, JSON.stringify(config.data));
    } catch {
      /* özel pencere */
    }
  }, [config.data, config.dataUpdatedAt]);
  // Para biçimi ekran ayarının şube profilinden (KP-5a), tutar çizilmeden önce: ayar her gelişinde (yerelde saklanan da)
  // yeniden kurulur, profil değişince sonraki okumada izler. Aynı değerle yeniden kurmak zararsız
  if (config.data) paraEkranProfiliniKur(config.data);
  // Sitesiz kasada (mağaza) ayar gelene dek de L'Affogato'nun sloganı ve logosu görünmez (M-K3)
  const sitesiz = sitesizSayfa();
  // Şubenin dili ayarla gelir (KS17; yalnız Türkçe değilse): bu cihazda seçili dil ekranı değiştirmez. Yerelde saklanan
  // ayar da taşır: kasaya ulaşılamayan açılış son bilinen dilde. Hiç ayar yokken cihazda bilinen şube dili (yoksa Türkçe)
  const dil = !config.data ? varsayilanDil() : gecerliDil(config.data.dil) ? config.data.dil : VARSAYILAN_DIL;
  const settings: CustomerDisplaySettings = { ...ilkAyar(dil, !sitesiz), ...config.data, ...(params.get('tema') === 'acik' ? { theme: 'porselen' as const } : {}) };
  // Sayfanın kendi teması ekranın temasını izler (kaydırma çubuğu, odak): porselen açık, gece ve yeşil koyu
  const forced = settings.theme === 'porselen' ? 'light' : 'dark';
  const setForce = useTheme((s) => s.setForce);
  useLayoutEffect(() => {
    setForce(forced);
    // Açılışın teması (bootDark.ts) artık sayfanın kendisinde
    useTheme.getState().releaseBootDark();
    return () => setForce(null);
  }, [forced, setForce]);
  // Oturumsuz ekran: canlı bağlantı yok, sık yoklanır (yalnız bellekten okunan küçük bir yanıt)
  const q = useQuery({ queryKey: ['display', code], queryFn: () => get<DisplayStateDTO>(`/public/display/${code}`), refetchInterval: 1_500 });

  // Sağlamlık: yanıt uzun süre gelmezse sayfa ancak kasa yeniden yanıt verince sessizce yenilenir (kasa kapalıyken
  // yenilemek tarayıcının hata sayfasını getirirdi), kasa yeni sürüme geçtiyse hemen; bu arada son durum ve karşılama
  // ekranı görünmeye devam eder (son ayarlar yerelde)
  const health = useQuery({ queryKey: ['display-health'], queryFn: () => get<{ build?: number | null }>('/health'), refetchInterval: 60_000, retry: false });
  const [firstBuild] = useState<{ v: number | null | undefined }>(() => ({ v: undefined }));
  if (health.data && firstBuild.v === undefined) firstBuild.v = health.data.build ?? null;
  const [stale] = useState(() => staleReload(() => get('/health').then(() => true, () => false), reloadPage));
  useEffect(() => {
    const lastOk = Math.max(q.dataUpdatedAt, health.dataUpdatedAt);
    if (lastOk && now - lastOk > STALE_RELOAD_MS) void stale(now);
    const b = health.data?.build;
    if (typeof b === 'number' && typeof firstBuild.v === 'number' && b !== firstBuild.v) reloadPage();
  }, [now, q.dataUpdatedAt, health.dataUpdatedAt, health.data, firstBuild, stale]);

  const raw = q.data;
  // Boş sepet karşılamaya döner: adisyondaki son kalem silinip adisyonda kalınınca eski sipariş görünmeye devam ediyordu
  const s: DisplayStateDTO | undefined = raw?.kind === 'order' && raw.lines.length === 0 ? { kind: 'idle', at: raw.at } : raw;
  // Teşekkürün süresi bu cihazın saatiyle, teşekkürü ilk gördüğü andan sayılır: tablet ile kasanın saati yerel ağda
  // kolayca 15 sn'den fazla kayar (ileride olan ekran teşekkürü hiç göstermiyor, geride olan bir sonraki siparişe dek
  // tutuyordu). Açılışta zaten duran teşekkür (ekran yeniden yüklendi) sunucunun anına göre de eskiyebilir; yine de en
  // çok süresi kadar kalır. Önceki çizimin bilgisi çizim sırasında saklanır (React'in "önceki değeri saklama" kalıbı)
  const [loaded, setLoaded] = useState(false);
  const [seen, setSeen] = useState<{ at: number; localAt: number; initial: boolean } | null>(null);
  if (s && !loaded) setLoaded(true);
  if (s?.kind === 'thanks' && seen?.at !== s.at) setSeen({ at: s.at, localAt: Date.now(), initial: !loaded });
  const thanksAge = s?.kind !== 'thanks' || seen?.at !== s.at ? 0 : seen.initial ? Math.max(now - seen.localAt, now - s.at) : now - seen.localAt;
  // Ayar hiç gelmemişken (ilk açılış, yerelde saklı ayar yok) adisyon gösterilmez: tutar profilin biçimini bilmeden
  // çizilmesin; ayar okunamazsa (hata) Türk lirasıyla gösterilir
  const paraHazir = !!config.data || config.isError;
  const state: DisplayStateDTO = !s || !paraHazir || (s.kind === 'thanks' && thanksAge > (s.call ? THANKS_CALL_MS : THANKS_MS)) ? { kind: 'idle', at: 0 } : s;

  // Boştaki görseller (Yönetim › Müşteri ekranı › Ekran görselleri): kimlikler ayarla gelir, görsel bir kez iner
  const images = useMusteriGorselleri(config.data?.images);
  // İşletmenin yüklediği logo da öyle; kimliği yerelde saklanan ayarla gelir: kasaya ulaşılamayan açılışta tarayıcının
  // önbelleğinden çizilir, orada da yoksa bugünkü çizim
  const yuklenenLogo = useIsletmeLogosu(config.data?.isletmeLogosu);
  return <CustomerDisplayView className="h-full" state={state} config={settings} businessName={config.data?.businessName || businessName} now={now} images={images} dil={dil} logo={!sitesiz} yuklenenLogo={yuklenenLogo} ayarBekliyor={!config.data} />;
}
