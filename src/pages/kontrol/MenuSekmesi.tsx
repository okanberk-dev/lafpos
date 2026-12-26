import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Image as ImageIcon, PackageSearch, Pencil, Percent } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { type KontrolFiyatIzi, type KontrolGecmisi, kontrolVergisiOku, type UrunDuzenle, type UrunGorsel } from '@shared/kontrol';
import { paraAyari, tlCompact, tlShort } from '@shared/money';
import {
  duzenleyiciOf,
  GECIS_YOKLAMA_MS,
  gecisDurumu,
  type GecisDurumu,
  fiyatSatiri,
  type FiyatSatiri,
  type KontrolMenuPaneli,
  type PanelKalem,
  panelKalemiBul,
  TOPLU_EN_COK,
} from '@shared/panel-fiyat';
import { panelUrunAdresi, siteMenuIdOf } from '@shared/urun-kaynagi';
import type { BootstrapDTO } from '@shared/types';
import { ANA_SUBE_TUKENDI_NOTU } from '@shared/tukendi';
import { Button } from '@/components/ui/Button';
import { SearchInput, Segmented, Select, Toggle } from '@/components/ui/Field';
import { Card, EmptyState, Notice } from '@/components/ui/misc';
import { errorMessage, get } from '@/lib/api';
import { useBoot } from '@/lib/boot';
import { cn } from '@/lib/cn';
import { useDilDegeri } from '@/lib/dil';
import { useUzaktanT } from '@/lib/magaza-dili';
import { kalemNedeni, kapaliNedeni } from '@/lib/fiyat-metni';
import { useTick } from '@/lib/hooks';
import { fold } from '@/lib/shell';
import { kontrolDurumSorgusu, kontrolMenuSorgusu } from '@/lib/kontrol';
import { REMOTE, remoteShopsQuery } from '@/lib/remote';
import { joinMeta } from '@/lib/text';
import { toast } from '@/lib/toast';
import { FiyatPenceresi } from './FiyatPenceresi';
import { GorselPenceresi } from './GorselPenceresi';
import { MenuDuzeni } from './MenuDuzeni';
import { BekliyorRozeti, NEDEN, type SekmeProps, useYonetimT } from './ortak';
import { SubelerYanYana } from './SubelerYanYana';
import { TopluPenceresi, type TopluUrun } from './TopluPenceresi';
import { YerelFiyatPenceresi } from './YerelFiyatPenceresi';
import {
  bekleyenNotu,
  fiyatKapaliIpucu,
  gorselSecenekleri,
  hizliKomutVar,
  iptalNedeni,
  izlemeSuruyor,
  kasaCevrimici,
  kasaUrunleri,
  kasaUrunuBekleyen,
  menuPaylasilan,
  niyetKilidi,
  paylasilanNotu,
  type PanelIzi,
  panelIzleriniIlerlet,
  satisGorunumu,
  satisTabani,
  secenekGruplari,
  sonNiyet,
  sonNiyetKomutu,
  type UrunSatiri,
  urunSatirlari,
  yerelGecisDurumu,
} from './yardimci';

type Liste = 'urun' | 'secenek' | 'yanyana';

/**
 * Menü: ürün ve seçeneklerde Satışta / Tükendi (Tükenen ürünler penceresinin uzaktaki hâli). Liste uzaktan özetin
 * açılış verisinden; anahtar `urun.satis` ya da `secenek.satis` komutu koyar, adı özet için istekle gider. Bekleyen
 * istek ve kasada uygulanıp özete henüz yansımamış işlem satırda görünür (yardimci.ts `satisGorunumu`). Bekleyen istek
 * anahtarı kilitlemez: yeniden basmak son niyeti uygular (yardimci.ts `sonNiyet`; kasaya gitmemiş istek iptal edilir,
 * gitmişse ters istek kuyruğa girer)
 *
 * Fiyat (K1): satırın adına ya da fiyatına dokunmak doğru pencereyi açar. Siteden ya da panelden gelen ürün fiyat
 * penceresini (Asil yönetim paneline yazılır), kasada açılmış ürün yalnız fiyatlık pencereyi (`urun.duzenle` komutu;
 * Menüyü düzenle'nin denetimiyle) açar. Düzenle düğmesi de kalır. Düzenleme kapalıysa nedeni listenin üstünde bir kez
 * yazılır. Yazılan fiyatın kasaya geçişi satırda izlenir: "Kasaya geçiyor" → "Kasaya geçti hh:mm:ss"; panel yolunda
 * izleme sürerken (en çok 3 dk) kasanın açılış verisi 15 sn'de bir okunur (değişmediyse 304)
 *
 * Dalga 2 (sahibin 5 Ara isteği): birden çok şubede "Şubeler yan yana" (SubelerYanYana: iki şubenin fiyatı aynı satırda,
 * her hücre yalnız kendi şubesine yazar); satırda "Görsel" (GorselPenceresi: kasada açılmış üründe `urun.gorsel` komutu,
 * öteki üründe görselin nerede değiştiği); "Toplu % değiştir" ile ürün seçilir ve TopluPenceresi önizlemeyle açılır
 * (yalnız sahip onaylar; en çok TOPLU_EN_COK ürün)
 */
export function MenuSekmesi({
  panel,
  durum,
  genel,
  neden,
  bekleyen,
  uygulanan,
  gonder,
  geriAl,
  dukkan,
  dolgu,
  dolguBitti,
}: SekmeProps & {
  /** Geçmiş'in "Önceki fiyata dön"ü: ürünün fiyat penceresi bu fiyatla açılır */
  dolgu?: KontrolFiyatIzi | null;
  dolguBitti?: () => void;
}) {
  const boot = useBoot();
  const qc = useQueryClient();
  const t = useYonetimT();
  const dil = useDilDegeri();
  // Kasaya geçiş izlenirken (izleme süresi içinde) satırın süresi (2 dk eşiği) daha sık tazelenir; süre dolunca liste
  // yine 30 sn'de bir çizilir (geçmeyen iz kaldı diye 5 sn'de bir değil)
  const [izler, setIzler] = useState<Record<string, PanelIzi>>({});
  const izAcik = izlemeSuruyor(izler, Date.now());
  const now = useTick(izAcik ? 5_000 : 30_000);
  const izleniyor = izlemeSuruyor(izler, now);
  // Aynı açılış verisi sorgusu: izleme sürerken 15 sn'de bir (ötekisi 5 dk); kasa yeni fiyatı aldıysa satır "geçti" olur
  useQuery({ queryKey: ['bootstrap'], queryFn: () => get<BootstrapDTO>('/bootstrap'), enabled: izleniyor, refetchInterval: izleniyor ? GECIS_YOKLAMA_MS : false });
  const [liste, setListe] = useState<Liste>('urun');
  const subeler = useQuery({ ...remoteShopsQuery, enabled: REMOTE });
  const cokSube = (subeler.data?.length ?? 0) > 1;
  /** Toplu değişiklikte seçili ürünler (null: seçim kapalı) */
  const [secili, setSecili] = useState<Set<string> | null>(null);
  const [topluAcik, setTopluAcik] = useState(false);
  const [gorselUrun, setGorselUrun] = useState<string | null>(null);
  const [gorselBekle, setGorselBekle] = useState(false);
  const [q, setQ] = useState('');
  const [kategori, setKategori] = useState('');
  const [mesgul, setMesgul] = useState<string | null>(null);
  const urunler = useMemo(() => urunSatirlari(boot), [boot]);
  const gruplar = useMemo(() => secenekGruplari(boot), [boot]);
  const kategoriler = useMemo(() => {
    const seen = new Map<string, string>();
    for (const u of urunler) if (!seen.has(u.kategoriId)) seen.set(u.kategoriId, u.kategori);
    return [...seen];
  }, [urunler]);
  const k = fold(q.trim());
  const secenekListesi = liste === 'secenek' && gruplar.length > 0;
  const yanYana = liste === 'yanyana' && cokSube;
  const gorunenUrunler = urunler.filter((u) => (!kategori || u.kategoriId === kategori) && (!k || fold(u.ad).includes(k)));
  const gorunenGruplar = gruplar
    .map((g) => ({ ...g, secenekler: !k || fold(g.ad).includes(k) ? g.secenekler : g.secenekler.filter((s) => fold(s.ad).includes(k)) }))
    .filter((g) => g.secenekler.length > 0);
  const urunNeden = neden('urun.satis');
  const secenekNeden = neden('secenek.satis');
  const durumu = (anahtar: string, asil: boolean) => satisGorunumu(anahtar, asil, bekleyen, uygulanan);
  const tukenenUrun = urunler.filter((u) => !durumu(`urun:${u.id}`, u.satista).satista).length;
  const tukenenSecenek = gruplar.reduce((n, g) => n + g.secenekler.filter((s) => !durumu(`secenek:${s.id}`, s.satista).satista).length, 0);

  const cevrimici = kasaCevrimici(panel.kasa?.sonGorulme, now);
  // Fiyat (K5): siteden ya da panelden gelen ürünün fiyatı Asil yönetim panelinden okunur ve oraya yazılır. Kasa kapalı:
  // çevrimdışı ya da günü kapalı (kasa o zaman fiyatı açılınca alır)
  const panelSube = boot.integrations.panel?.sube ?? null;
  const fiyatlar = useQuery({ ...kontrolMenuSorgusu(panel.kurulum, panelSube), enabled: REMOTE });
  const menu = fiyatlar.data;
  const kasaAcik = cevrimici && durum?.gun !== null && panel.kasa?.gunAcik !== false;
  const panelKipi = boot.integrations.menuKipi === 'karma' || boot.integrations.menuKipi === 'panel';
  const siteBagli = !!boot.integrations.laffogatoUrl;
  const [fiyatUrunu, setFiyatUrunu] = useState<string | null>(null);
  /** Pencere bu fiyatla açılır (Geçmiş'in "Önceki fiyata dön"ü) */
  const [baslangic, setBaslangic] = useState<{ m: number; l: number | null } | null>(null);
  const hizli = hizliKomutVar(durum);
  // Kasada açılmış ürün (siteden ya da panelden gelmeyen, gizli olmayan): fiyatı `urun.duzenle` komutuyla
  const kasaUrunu = useMemo(() => new Map(kasaUrunleri(boot).map((x) => [x.id, x])), [boot]);
  const [yerelUrun, setYerelUrun] = useState<string | null>(null);
  const [yerelBekle, setYerelBekle] = useState(false);
  const yerelNeden = neden('urun.duzenle');
  const fiyatNedeni = !REMOTE
    ? t('kontrol.menu.uzaktandan')
    : panel.demo
      ? t('kontrol.menu.ornekFiyat')
      : panel.ben.rol === 'izleyici'
        ? t('kontrol.menu.yalnizGorme')
        : !menu
          ? fiyatlar.isError
            ? t('kontrol.menu.okunamadi', { hata: errorMessage(fiyatlar.error, dil) })
            : t('kontrol.menu.okunuyor')
          : menu.ok
            ? null
            : kapaliNedeni(menu, dil);
  const urunFiyati = (u: (typeof urunler)[number]) => {
    const d = duzenleyiciOf(u);
    if (d === 'kasa') return { d, satir: null, neden: kasaUrunu.has(u.id) ? yerelNeden : t('kontrol.menu.buradaDegismez'), ozel: null };
    const kalem = menu?.ok ? panelKalemiBul(u, menu.kalemler) : null;
    const satir: FiyatSatiri | null = kalem ? fiyatSatiri(u, kalem, kasaAcik, now, paraAyari(), dil) : null;
    // Ürüne özgü neden satırda yazılır; panel yolunun genel nedeni listenin üstünde bir kez
    const ozel = fiyatNedeni ? null : !kalem ? t('kontrol.menu.karsiligiYokSube') : kalem.can !== true ? kalemNedeni(kalem.can, dil) : null;
    return { d, satir, neden: fiyatNedeni ?? ozel, ozel };
  };
  const acikFiyat = fiyatUrunu ? urunler.find((u) => u.id === fiyatUrunu) : undefined;
  // Pencere açıkken dakikalık okuma bir kez tutmazsa (panel soğuk açılışta geç kaldı: `ok: false`) pencere kapanmasın,
  // yazılan fiyat kaybolmasın: son başarılı okuma ve kalem kalır (pencere `surum`'u kendi gördüğü kalemden gönderir)
  const sonPencere = useRef<{ urun: string; menu: KontrolMenuPaneli; kalem: PanelKalem } | null>(null);
  const tazeKalem = acikFiyat && menu?.ok ? panelKalemiBul(acikFiyat, menu.kalemler) : null;
  if (!acikFiyat) sonPencere.current = null;
  else if (tazeKalem && menu?.ok) sonPencere.current = { urun: acikFiyat.id, menu, kalem: tazeKalem };
  const pencere = acikFiyat && sonPencere.current?.urun === acikFiyat.id ? sonPencere.current : null;

  // Kasanın açılış verisi yenilendi: izlenen satırın kasadaki fiyatı yazılan fiyata geldiyse "geçti" (kasanın anıyla)
  useEffect(() => {
    setIzler((i) => panelIzleriniIlerlet(i, urunler, boot.serverTime, Date.now()));
  }, [urunler, boot.serverTime]);

  const fiyatAc = (u: UrunSatiri, ilk: { m: number; l: number | null } | null = null) => {
    if (duzenleyiciOf(u) === 'kasa') {
      if (kasaUrunu.has(u.id)) setYerelUrun(u.id);
      return;
    }
    // Pencere panelin güncel fiyatıyla açılsın (yazımın `surum`'u)
    void fiyatlar.refetch();
    setBaslangic(ilk);
    setFiyatUrunu(u.id);
  };
  // Geçmiş'ten "Önceki fiyata dön": ürün bulunursa pencere önceki fiyatla açılır; bulunamazsa nedeni söylenir. Panelin
  // okuması gelene dek beklenir (şube denetimi ve satırın kapıları okumayla yapılır); satır kapalıysa (yetki, panel
  // kapalı, kalemin nedeni) pencere yerine neden söylenir
  const [dolguBekle, setDolguBekle] = useState<KontrolFiyatIzi | null>(null);
  useEffect(() => {
    if (!dolgu) return;
    dolguBitti?.();
    setDolguBekle(dolgu);
    // Yalnız yeni dolguda (sekmeye geçişte bir kez)
  }, [dolgu]);
  useEffect(() => {
    if (!dolguBekle || (REMOTE && !menu && !fiyatlar.isError)) return;
    setDolguBekle(null);
    const item = dolguBekle.item;
    const u = urunler.find((x) => ('siteMenuId' in item ? siteMenuIdOf(x) === item.siteMenuId : x.extSource === 'panel' && x.extId === item.id));
    if (!u) return void toast.warn(t('kontrol.menu.bulunamadi', { ad: dolguBekle.ad }));
    if (menu?.ok && menu.sube !== dolguBekle.sube) return void toast.warn(t('kontrol.menu.baskaSube', { sube: dolguBekle.sube }));
    const kapali = urunFiyati(u).neden;
    if (kapali) return void toast.warn(kapali);
    fiyatAc(u, { m: dolguBekle.onceki.priceMinor, l: dolguBekle.onceki.priceMinorL > 0 ? dolguBekle.onceki.priceMinorL : null });
    // Okuma gelince bir kez: menü ve ürün listesi sonradan değişince yeniden açılmaz (dolgu o an temizlenir)
  }, [dolguBekle, menu, fiyatlar.isError]);

  const yerelKaydet = async (ad: string, veri: UrunDuzenle) => {
    setYerelBekle(true);
    try {
      await gonder({ tur: 'urun.duzenle', veri, ad });
      setYerelUrun(null);
    } catch (e) {
      toast.err(errorMessage(e));
    } finally {
      setYerelBekle(false);
    }
  };
  const acikYerel = yerelUrun ? kasaUrunu.get(yerelUrun) : undefined;
  const kapaliIpucu = !menu || menu.ok ? null : fiyatKapaliIpucu(menu.kod, t);
  // Kasada açılmış ürünün fiyatı ayrı kapıdan (yalnız sahip, kasa durumu): kapalıysa nedeni de bir kez (telefonda ipucu görünmez)
  const yerelNotu = REMOTE && kasaUrunu.size > 0 && yerelNeden && yerelNeden !== fiyatNedeni && yerelNeden !== genel ? t('kontrol.menu.yerelNotu', { neden: yerelNeden }) : null;
  // Bekleyen istek varken anahtara basmak: yardimci.ts sonNiyet (iptal edilebilir: kendi isteği, sahipse herkesinki).
  // Aynı adlı başka satırla paylaşılan istek iptal edilmez (öteki satırın isteği olabilir; yardimci.ts paylasilanIsler):
  // kuyrukta kalır, gerekiyorsa yalnız bu satırın kimliğiyle ters istek gider
  const paylasilan = useMemo(() => menuPaylasilan(bekleyen, panel.bekleyen, boot), [bekleyen, panel.bekleyen, boot]);
  const iptalEdilir = (k: KontrolGecmisi) => !iptalNedeni(panel, k, t) && !paylasilan.has(k.id);
  const karari = (anahtar: string, asil: boolean, istenen: boolean) => sonNiyet(istenen, satisTabani(anahtar, asil, uygulanan), bekleyen.get(anahtar), iptalEdilir);

  const degistir = async (anahtar: string, tur: 'urun.satis' | 'secenek.satis', id: string, ad: string, asil: boolean, istenen: boolean) => {
    const isler = bekleyen.get(anahtar) ?? [];
    const karar = karari(anahtar, asil, istenen);
    if (!karar.iptal.length && !karar.komut) return;
    setMesgul(anahtar);
    try {
      const gecmeyen = karar.iptal.length ? await geriAl(karar.iptal) : [];
      const gitmis = new Set(gecmeyen.map((k) => k.id));
      // Kuyrukta kalanlar: iptal edilemeyenler (başkasının) ve kasanın aldıkları; son niyet için ters istek gerekir mi
      const kalan = isler.filter((i) => !karar.iptal.includes(i.komut) || gitmis.has(i.komut.id));
      const komut = sonNiyetKomutu(istenen, satisTabani(anahtar, asil, uygulanan), kalan);
      if (komut) await gonder({ tur, veri: { id, satista: istenen }, ad }, gitmis.size ? { sessiz: true } : undefined);
      if (gitmis.size && komut) toast.warn(t('kontrol.menu.ilkIstek'));
      else if (karar.iptal.length && !komut) toast.info(t('kontrol.menu.geriAlindi', { ad }));
    } catch (e) {
      toast.err(errorMessage(e));
    } finally {
      setMesgul(null);
    }
  };

  // Bekleyen satırın notu: geri alma (paylaşılan istekte öteki satırın isteğine dokunulmadığı), kasa çevrimdışıysa süresi
  const notu = (anahtar: string) => {
    const isler = bekleyen.get(anahtar) ?? [];
    return bekleyenNotu(isler.at(-1)?.komut.at ?? now, cevrimici, isler.some((i) => paylasilan.has(i.komut.id)) ? paylasilanNotu(t) : undefined, t, dil);
  };

  const nedenSatiri = (n: string | null) => n && n !== genel && <p className={cn('border-b border-[var(--admin-divider)] px-5 py-2.5', NEDEN)}>{n}</p>;
  const aramaVar = !!q.trim();
  const bos = (ad: string) => (
    <EmptyState
      compact
      art={aramaVar ? 'arama' : undefined}
      icon={aramaVar ? undefined : <PackageSearch />}
      title={aramaVar ? t('kontrol.menu.eslesenYok', { q: q.trim(), ad }) : t('kontrol.menu.satilanYok', { ad })}
      action={
        aramaVar ? (
          <Button size="sm" variant="ghost" onClick={() => setQ('')}>
            {t('kontrol.menu.aramayiTemizle')}
          </Button>
        ) : undefined
      }
    />
  );

  const gizle = async (id: string, ad: string) => {
    setMesgul(`gizle:${id}`);
    try {
      await gonder({ tur: 'urun.gorunum', veri: { id, gorunur: false }, ad });
      toast.ok(t('kontrol.menu.gizlenecek', { ad }));
    } catch (e) {
      toast.err(errorMessage(e));
    } finally {
      setMesgul(null);
    }
  };
  const gizleNeden = neden('urun.gorunum');

  // Toplu % (dalga 2): ürün seçilir, pencere önizlemeyle açılır. Seçilemeyen ürünün nedeni kutunun ipucunda
  const topluUrunu = (u: UrunSatiri): TopluUrun => {
    const f = urunFiyati(u);
    const yerel = f.d === 'kasa';
    const kalem = !yerel && menu?.ok ? panelKalemiBul(u, menu.kalemler) : null;
    return { id: u.id, ad: u.ad, fiyat: u.fiyat, fiyatL: u.fiyatL, kalem, yerel, engel: yerel && !kasaUrunu.has(u.id) ? t('kontrol.menu.buradaDegismez') : f.neden };
  };
  const topluKapali = !REMOTE ? t('kontrol.menu.uzaktandan') : panel.demo ? t('kontrol.menu.ornekFiyat') : panel.ben.rol === 'izleyici' ? t('kontrol.menu.yalnizGorme') : null;
  const sahip = panel.ben.rol === 'sahip';
  const seciliUrunler = secili ? urunler.filter((u) => secili.has(u.id)) : [];
  const sec = (id: string, v: boolean) =>
    setSecili((s0) => {
      const n = new Set(s0 ?? []);
      if (v && n.size < TOPLU_EN_COK) n.add(id);
      else if (!v) n.delete(id);
      return n;
    });
  const gorunenleriSec = () =>
    setSecili((s0) => {
      const n = new Set(s0 ?? []);
      for (const u of gorunenUrunler) if (n.size < TOPLU_EN_COK && !topluUrunu(u).engel) n.add(u.id);
      return n;
    });

  // Toplu yazımda kasada açılmış ürünün eskimişlik denetimi: kasanın açılış verisi ve kuyruk gönderimden hemen önce
  // yeniden okunur (önizlemeden sonra değişen ya da düzenlemesi bekleyen ürünün üzerine yazılmasın)
  const tazeYerel = async () => {
    const [b, p] = await Promise.all([
      qc.fetchQuery({ queryKey: ['bootstrap'], queryFn: () => get<BootstrapDTO>('/bootstrap'), staleTime: 0 }),
      qc.fetchQuery({ ...kontrolDurumSorgusu, staleTime: 0 }),
    ]);
    const liste = kasaUrunleri(b);
    return { fiyatlar: new Map(liste.map((x) => [x.id, { fiyat: x.fiyat, fiyatL: x.fiyatL ?? null }])), bekleyen: kasaUrunuBekleyen(p.bekleyen, liste) };
  };

  // Ürün görseli (dalga 2): kasada açılmış üründe komutla, öteki üründe nerede değiştiği
  const gorselNeden = neden('urun.gorsel');
  const acikGorsel = gorselUrun ? urunler.find((u) => u.id === gorselUrun) : undefined;
  const gorselKaydet = async (veri: UrunGorsel, ad: string) => {
    setGorselBekle(true);
    try {
      await gonder({ tur: 'urun.gorsel', veri, ad });
      setGorselUrun(null);
    } catch (e) {
      toast.err(errorMessage(e));
    } finally {
      setGorselBekle(false);
    }
  };

  return (
    <div className="flex flex-col gap-[var(--grid-gap)]">
    <Card
      title={t('kontrol.menu.baslik')}
      subtitle={joinMeta([dukkan, secenekListesi ? t('kontrol.menu.secenekTukendi', { n: tukenenSecenek }) : t('kontrol.menu.urunTukendi', { n: tukenenUrun })])}
      actions={
        (gruplar.length > 0 || cokSube) && (
          <Segmented<Liste>
            label={t('kontrol.menu.liste')}
            value={liste}
            onChange={(v) => {
              setListe(v);
              if (v !== 'urun') setSecili(null);
            }}
            options={[
              { value: 'urun', label: t('kontrol.menu.urunler') },
              ...(gruplar.length > 0 ? [{ value: 'secenek' as const, label: t('kontrol.menu.secenekler') }] : []),
              ...(cokSube ? [{ value: 'yanyana' as const, label: t('kontrol.menu.yanYana') }] : []),
            ]}
            wrap
          />
        )
      }
    >
      <div className="flex flex-wrap gap-2 border-b border-[var(--admin-divider)] px-5 py-3">
        <SearchInput
          value={q}
          onChange={setQ}
          label={secenekListesi ? t('kontrol.menu.secenekAra') : t('kontrol.menu.urunAra')}
          placeholder={secenekListesi ? t('kontrol.menu.secenekAraOrnek') : t('kontrol.menu.urunAra')}
          wrapperClassName="min-w-0 flex-[1_1_14rem]"
        />
        {!secenekListesi && !yanYana && kategoriler.length > 1 && (
          <label className="min-w-0 flex-[1_1_10rem]">
            <span className="sr-only">{t('kontrol.menu.kategori')}</span>
            <Select value={kategori} onChange={(e) => setKategori(e.target.value)}>
              <option value="">{t('kontrol.menu.tumKategoriler')}</option>
              {kategoriler.map(([id, ad]) => (
                <option key={id} value={id}>
                  {ad}
                </option>
              ))}
            </Select>
          </label>
        )}
        {!secenekListesi && !yanYana && (
          <Button
            size="sm"
            variant={secili ? 'secondary' : 'ghost'}
            icon={<Percent className="size-4" />}
            disabled={!!topluKapali}
            title={topluKapali ?? (sahip ? t('kontrol.menu.topluIpucu') : t('kontrol.menu.yalnizSahipOnaylar'))}
            aria-pressed={!!secili}
            onClick={() => setSecili((s0) => (s0 ? null : new Set()))}
          >
            {secili ? t('kontrol.menu.secimiKapat') : t('kontrol.menu.topluDegistir')}
          </Button>
        )}
      </div>
      {secili && !yanYana && !secenekListesi && (
        <div className="flex flex-wrap items-center gap-2 border-b border-[var(--admin-divider)] bg-surface-2 px-5 py-2.5">
          <span className="tabular text-sm font-medium text-ink" aria-live="polite">
            {t('kontrol.menu.seciliSayi', { n: secili.size })}
            {secili.size >= TOPLU_EN_COK ? t('kontrol.menu.enCokSeferde', { n: TOPLU_EN_COK }) : ''}
          </span>
          <Button size="sm" variant="ghost" onClick={gorunenleriSec}>
            {t('kontrol.menu.gorunenleriSec')}
          </Button>
          {secili.size > 0 && (
            <Button size="sm" variant="ghost" onClick={() => setSecili(new Set())}>
              {t('kontrol.menu.secimiTemizle')}
            </Button>
          )}
          <Button size="sm" variant="primary" className="ml-auto" disabled={!secili.size} onClick={() => setTopluAcik(true)}>
            {t('kontrol.menu.onizle')}
          </Button>
          {!sahip && <span className={cn('basis-full', NEDEN)}>{t('kontrol.menu.yalnizSahipOnaylar')}</span>}
        </div>
      )}
      {yanYana && subeler.data ? (
        <SubelerYanYana subeler={subeler.data} ara={q} />
      ) : secenekListesi ? (
        <>
          {nedenSatiri(secenekNeden)}
          {gorunenGruplar.length === 0
            ? bos(t('kontrol.menu.secenek'))
            : gorunenGruplar.map((g) => (
                <section key={g.id} aria-label={g.ad}>
                  <h4 className="flex items-baseline gap-2 border-b border-[var(--admin-divider)] bg-surface-2 px-5 py-1.5">
                    <span className="shrink-0 text-[13px] font-semibold text-ink">{g.ad}</span>
                    <span className="min-w-0 truncate text-xs text-muted">{g.kullanan.length > 2 ? t('kontrol.menu.kullanan', { adlar: g.kullanan.slice(0, 2).join(', '), n: g.kullanan.length - 2 }) : g.kullanan.join(', ')}</span>
                  </h4>
                  <ul className="divide-y divide-[var(--admin-divider)] border-b border-[var(--admin-divider)]">
                    {g.secenekler.map((s) => {
                      const anahtar = `secenek:${s.id}`;
                      const d = durumu(anahtar, s.satista);
                      const kilit = niyetKilidi(secenekNeden, karari(anahtar, s.satista, !d.satista));
                      return (
                        <SatisSatiri
                          key={s.id}
                          ad={s.ad}
                          alt={null}
                          fiyat={s.fiyat > 0 ? `+${tlCompact(s.fiyat)}` : null}
                          satista={d.satista}
                          bekliyor={d.bekliyor}
                          not={d.bekliyor && !kilit ? notu(anahtar) : null}
                          disabled={!!kilit || mesgul === anahtar}
                          title={kilit ?? undefined}
                          onChange={(v) => void degistir(anahtar, 'secenek.satis', s.id, s.ozetAdi, s.satista, v)}
                        />
                      );
                    })}
                  </ul>
                </section>
              ))}
        </>
      ) : (
        <>
          {nedenSatiri(urunNeden)}
          {/* Uygulamanın ve webin şubesi (Tuzla): Tükendi uygulamada ve webde de satışı kapatır (kasanın açılış verisinden) */}
          {boot.integrations.anaSube && <p className="border-b border-[var(--admin-divider)] px-5 py-2.5 text-xs text-muted">{ANA_SUBE_TUKENDI_NOTU}</p>}
          {/* Fiyat (K5, K1): hangi şubenin fiyatı; düzenleme kapalıysa nedeni bir kez (satırda düğme kapalı) */}
          {fiyatNedeni && !(fiyatlar.isPending && REMOTE) ? (
            <div className="border-b border-[var(--admin-divider)] px-5 py-3">
              <Notice
                tone="info"
                title={t('kontrol.menu.fiyatKapali')}
                action={
                  menu && !menu.ok && kapaliIpucu?.yeniden ? (
                    <Button size="sm" variant="secondary" loading={fiyatlar.isFetching} onClick={() => void fiyatlar.refetch()}>
                      {t('kontrol.menu.yenidenDene')}
                    </Button>
                  ) : undefined
                }
              >
                {fiyatNedeni}
                {kapaliIpucu ? `. ${kapaliIpucu.metin}` : ''}
                {REMOTE && !panel.demo && !yerelNeden && kasaUrunu.size > 0 ? t('kontrol.menu.yerelYineBuradan') : ''}
              </Notice>
            </div>
          ) : (
            <p className={cn('border-b border-[var(--admin-divider)] px-5 py-2.5', NEDEN)} title={t('kontrol.fiyat.kaynakIpucu')}>
              {menu?.ok ? t('kontrol.menu.fiyatlarSube', { sube: menu.subeAdi }) : t('kontrol.menu.fiyatlarOkunuyor')}
            </p>
          )}
          {yerelNotu && <p className={cn('border-b border-[var(--admin-divider)] px-5 py-2.5', NEDEN)}>{yerelNotu}</p>}
          {gorunenUrunler.length === 0 ? (
            bos(t('kontrol.menu.urun'))
          ) : (
            <ul className="divide-y divide-[var(--admin-divider)]">
              {gorunenUrunler.map((u) => {
                const anahtar = `urun:${u.id}`;
                const d = durumu(anahtar, u.satista);
                const kilit = niyetKilidi(urunNeden, karari(anahtar, u.satista, !d.satista));
                const f = urunFiyati(u);
                const iz = izler[u.id];
                const gecis: GecisDurumu | null =
                  f.d === 'kasa'
                    ? kasaUrunu.has(u.id)
                      ? // Komut yolu günün açılmasını beklemez: gece de kasa çevrimiçiyse uygulanır
                        yerelGecisDurumu(u, panel.bekleyen, panel.gecmis, { cevrimici, now, hizli, dil })
                      : null
                    : iz
                      ? gecisDurumu({ yol: 'panel', kaydedildi: iz.kaydedildi, gecti: iz.gecti, kasaAcik, now, dil })
                      : null;
                const acilir = !f.neden && (f.d !== 'kasa' || kasaUrunu.has(u.id));
                const topluEngel = secili ? topluUrunu(u).engel : null;
                return (
                  <SatisSatiri
                    key={u.id}
                    secim={
                      secili
                        ? {
                            secili: secili.has(u.id),
                            kapali: topluEngel ?? (!secili.has(u.id) && secili.size >= TOPLU_EN_COK ? t('kontrol.menu.seferdeEnCok', { n: TOPLU_EN_COK }) : null),
                            onChange: (v) => sec(u.id, v),
                          }
                        : undefined
                    }
                    onGorsel={secili ? undefined : () => setGorselUrun(u.id)}
                    ad={u.ad}
                    alt={u.kategori}
                    kaynak={f.d === 'kasa' ? (panelKipi ? `${t('kontrol.fiyat.yalnizKasada')} · ${t('kontrol.fiyat.karsiligiYok')}` : t('kontrol.fiyat.yalnizKasada')) : t('kontrol.menu.panelden')}
                    fiyatSatiri={f.satir}
                    gecis={gecis}
                    onFiyat={f.d === 'kasa' && !kasaUrunu.has(u.id) ? undefined : () => fiyatAc(u)}
                    acilir={acilir}
                    fiyatNedeni={f.neden}
                    fiyatNotu={f.ozel}
                    fiyat={u.fiyatL != null ? `${tlShort(u.fiyat)} / ${tlShort(u.fiyatL)}` : tlShort(u.fiyat)}
                    satista={d.satista}
                    site={u.site && !d.satista}
                    bekliyor={d.bekliyor}
                    not={d.bekliyor && !kilit ? notu(anahtar) : null}
                    disabled={!!kilit || mesgul === anahtar}
                    title={kilit ?? undefined}
                    onChange={(v) => void degistir(anahtar, 'urun.satis', u.id, u.ad, u.satista, v)}
                    onGizle={gizleNeden ? undefined : () => void gizle(u.id, u.ad)}
                    gizleMesgul={mesgul === `gizle:${u.id}`}
                  />
                );
              })}
            </ul>
          )}
        </>
      )}
    </Card>
    <MenuDuzeni neden={neden} gonder={gonder} geriAl={geriAl} panel={panel} bekleyenler={panel.bekleyen} gecmis={panel.gecmis} cevrimici={cevrimici} hizli={hizli} istasyonlu={durum?.urunIstasyon === true} vergi={kontrolVergisiOku(durum?.vergi)} paylasilan={paylasilan} />
    {acikFiyat && pencere && (
      <FiyatPenceresi
        key={acikFiyat.id}
        urun={acikFiyat}
        kalem={pencere.kalem}
        menu={pencere.menu}
        duzenleyici={duzenleyiciOf(acikFiyat)}
        siteBagli={siteBagli}
        kasaAcik={kasaAcik}
        hedef={panel.kurulum}
        panelSube={panelSube}
        sahip={panel.ben.rol === 'sahip'}
        baslangic={baslangic}
        onYazildi={(_, yeni) => setIzler((i) => ({ ...i, [acikFiyat.id]: { kaydedildi: Date.now(), hedef: yeni, gecti: null } }))}
        onClose={() => {
          setFiyatUrunu(null);
          setBaslangic(null);
        }}
      />
    )}
    {acikGorsel && (
      <GorselPenceresi
        key={acikGorsel.id}
        urun={acikGorsel}
        duzenleyici={duzenleyiciOf(acikGorsel)}
        secenekler={gorselSecenekleri(urunler, acikGorsel.gorsel ?? null)}
        panelAdresi={panelUrunAdresi(acikGorsel, boot.integrations.panel)}
        neden={kasaUrunu.has(acikGorsel.id) ? gorselNeden : t('kontrol.menu.gorselDegismez')}
        bekle={gorselBekle}
        onClose={() => setGorselUrun(null)}
        onSave={(veri) => void gorselKaydet(veri, acikGorsel.ad)}
      />
    )}
    {topluAcik && secili && seciliUrunler.length > 0 && (
      <TopluPenceresi
        urunler={seciliUrunler.map(topluUrunu)}
        menu={menu?.ok ? menu : null}
        subeAdi={menu?.ok ? menu.subeAdi : (dukkan ?? t('kontrol.menu.buSube'))}
        hedef={panel.kurulum}
        panelSube={panelSube}
        sahip={sahip}
        gonder={async (veri, ad) => {
          await gonder({ tur: 'urun.duzenle', veri, ad }, { sessiz: true });
        }}
        tazeYerel={tazeYerel}
        onClose={() => {
          setTopluAcik(false);
          setSecili(null);
        }}
      />
    )}
    {acikYerel && (
      <YerelFiyatPenceresi
        key={acikYerel.id}
        urun={acikYerel}
        sube={panelSube ? (menu?.ok ? menu.subeAdi : dukkan) : dukkan}
        cevrimici={cevrimici}
        hizli={hizli}
        bekle={yerelBekle}
        onClose={() => setYerelUrun(null)}
        onSave={(veri) => void yerelKaydet(acikYerel.ad, veri)}
      />
    )}
    </div>
  );
}

/**
 * Ürün ya da seçenek satırı: ad, kategori, kırmızı "Tükendi" durumu (yazıyla), Bekliyor rozeti ve notu (geri alma,
 * kasa çevrimdışıysa süresi; telefonda ipucu görünmediği için yazıyla), fiyat ve Satışta anahtarı. Fiyat (sahibin isteği, 29 Kas 2026: "uzaktan yönetimde fiyatlar da gözüksün") anahtarın solunda, rakamlar
 * alt alta hizalı; iki boylu üründe "orta / büyük", seçenekte ek ücret. Ürünün kaynağı (`kaynak`) ve fiyat cümleleri (K5:
 * panelde şu an, panelde bekleyen, kasa kapalıysa ne zaman geçeceği) adın altında; siteden ya da panelden gelen üründe
 * "Düzenle" fiyat penceresini açar (kapalıysa nedeni ipucunda, ürüne özgüyse satırda). Telefonda düğmeler adın altına iner.
 * K1: düzenleme açıksa adın ve fiyatın kendisi de pencereyi açar (`acilir`); yazılan fiyatın kasaya geçişi (`gecis`)
 * fiyat cümlelerinin altında, durumuna göre renkli ve ekran okuyucuya duyurulur
 */
function SatisSatiri({
  ad,
  alt,
  kaynak,
  fiyat,
  fiyatSatiri,
  satista,
  site,
  bekliyor,
  not,
  disabled,
  title,
  onChange,
  onGizle,
  gizleMesgul,
  onFiyat,
  fiyatNedeni,
  fiyatNotu,
  gecis,
  acilir,
  secim,
  onGorsel,
}: {
  ad: string;
  alt: string | null;
  /** Fiyatın kaynağı: "Panelden", "Yalnız kasada" */
  kaynak?: string;
  fiyat?: string | null;
  /** Panelin fiyat cümleleri (K5) */
  fiyatSatiri?: FiyatSatiri | null;
  satista: boolean;
  site?: boolean;
  bekliyor: boolean;
  /** Bekleyen işlemin notu (`bekleyenNotu`) */
  not?: string | null;
  disabled: boolean;
  title?: string;
  onChange: (satista: boolean) => void;
  /** Ürünü kasanın ekranında gizle (çift ürün); silmez */
  onGizle?: () => void;
  gizleMesgul?: boolean;
  /** Fiyat penceresi (siteden ya da panelden gelen ürün) */
  onFiyat?: () => void;
  /** Fiyat düğmesi kapalıysa nedeni (düğmenin ipucu) */
  fiyatNedeni?: string | null;
  /** Bu ürüne özgü neden (satırda yazılır: panelde karşılığı yok, seçenek kalemi) */
  fiyatNotu?: string | null;
  /** Buradan yazılan fiyatın kasaya geçişi (K1) */
  gecis?: GecisDurumu | null;
  /** Ad ve fiyat da fiyat penceresini açar (düzenleme açık) */
  acilir?: boolean;
  /** Toplu % için seçim kutusu (dalga 2); seçilemiyorsa nedeni */
  secim?: { secili: boolean; kapali: string | null; onChange: (v: boolean) => void };
  /** Ürün görseli penceresi (dalga 2) */
  onGorsel?: () => void;
}) {
  const t = useUzaktanT();
  // Geçiş izleniyorsa panelin genel "Kasaya geçiyor" cümlesi yerine o yazılır
  const ek = fiyatSatiri ? [fiyatSatiri.paneldeSimdi, fiyatSatiri.bekleyen, gecis ? null : fiyatSatiri.durum].filter((x): x is string => !!x) : [];
  const ac = acilir && onFiyat ? onFiyat : undefined;
  const fiyatYazisi = fiyat && (
    <>
      {/* Tasarım §6: panelden gelen üründe rakamın kasadaki fiyat olduğu satırda görünür (panelinki altında ayrı) */}
      {fiyatSatiri && <span className="block text-[11px] font-normal leading-4 text-muted">{t('kontrol.menu.kasadaSimdi')}</span>}
      {fiyat}
    </>
  );
  return (
    <li className="flex min-h-14 flex-wrap items-center gap-x-3 gap-y-2 px-5 py-2" title={title}>
      {secim && (
        <label className={cn('-my-2 -ml-2 grid size-11 shrink-0 place-items-center', secim.kapali ? 'cursor-not-allowed' : 'cursor-pointer')} title={secim.kapali ?? undefined}>
          <input
            type="checkbox"
            className="size-5 accent-[var(--admin-ink-fill)]"
            checked={secim.secili}
            disabled={!!secim.kapali && !secim.secili}
            onChange={(e) => secim.onChange(e.target.checked)}
            aria-label={t('kontrol.menu.topluSec', { ad })}
          />
        </label>
      )}
      <span className="min-w-0 flex-[1_1_12rem]">
        {ac ? (
          // Aynı işi gören Düzenle düğmesi yanında, tam boyda: ad küçük hedef sayılmaz (WCAG 2.5.8 "eşdeğer" istisnası)
          <button type="button" data-tap-ok onClick={ac} aria-label={t('kontrol.menu.fiyatiDegistir', { ad })} title={t('kontrol.menu.dokunun')} className="block max-w-full cursor-pointer truncate rounded-md text-left font-medium underline-offset-4 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--focus)]">
            {ad}
          </button>
        ) : (
          <span className="block truncate font-medium">{ad}</span>
        )}
        <span className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs">
          {alt && <span className="text-muted">{alt}</span>}
          {kaynak && <span className="text-muted">{kaynak}</span>}
          {!satista && <span className="font-semibold text-[var(--admin-danger-ink)]">{site ? t('kontrol.menu.siteSatista') : t('kontrol.menu.tukendi')}</span>}
          {bekliyor && <BekliyorRozeti />}
        </span>
        {ek.map((x) => (
          <span key={x} className={cn('mt-0.5 block', NEDEN)}>
            {x}
          </span>
        ))}
        {gecis && (
          <span
            role="status"
            className={cn(
              'mt-0.5 block text-pretty text-xs font-medium',
              gecis.tur === 'gecti' ? 'text-[var(--admin-success)]' : gecis.tur === 'reddedildi' ? 'text-[var(--admin-danger-ink)]' : gecis.tur === 'almadi' || gecis.tur === 'kapali' ? 'text-[var(--admin-warning)]' : 'text-ink-2',
            )}
          >
            {gecis.metin}
          </span>
        )}
        {fiyatNotu && <span className={cn('mt-0.5 block', NEDEN)}>{fiyatNotu}</span>}
        {not && <span className={cn('mt-0.5 block', NEDEN)}>{not}</span>}
      </span>
      {/* Sağ grup satırdan genişse sarar (telefon: fiyat ve düğmeler alt satıra iner, yaprak yana kaymaz); sığıyorsa tek sıra */}
      <span className="ml-auto flex max-w-full shrink-0 flex-wrap items-center justify-end gap-2">
        {fiyat &&
          (ac ? (
            // Fiyata dokunmak da pencereyi açar; klavyede adın düğmesi yeter (aynı işlem iki kez sekmede durmasın)
            <button type="button" tabIndex={-1} aria-hidden="true" onClick={ac} className={cn('tabular shrink-0 cursor-pointer whitespace-nowrap rounded-md text-right text-sm font-medium underline-offset-4 hover:underline', satista ? 'text-ink-2' : 'text-muted')}>
              {fiyatYazisi}
            </button>
          ) : (
            <span className={cn('tabular shrink-0 whitespace-nowrap text-right text-sm font-medium', satista ? 'text-ink-2' : 'text-muted')}>{fiyatYazisi}</span>
          ))}
        {onFiyat && (
          <Button size="sm" variant="ghost" className="shrink-0" icon={<Pencil className="size-4" />} disabled={!!fiyatNedeni} title={fiyatNedeni ?? t('kontrol.fiyat.kaynakIpucu')} onClick={onFiyat} aria-label={t('kontrol.menu.duzenleFiyat', { ad })}>
            {t('kontrol.menu.duzenle')}
          </Button>
        )}
        {onGorsel && (
          <Button size="sm" variant="ghost" className="shrink-0" icon={<ImageIcon className="size-4" />} onClick={onGorsel} aria-label={t('kontrol.menu.gorselAria', { ad })} title={t('kontrol.menu.urunGorseli')}>
            <span className="max-sm:sr-only">{t('kontrol.menu.gorsel')}</span>
          </Button>
        )}
        {onGizle && (
          <Button size="sm" variant="ghost" className="shrink-0" loading={gizleMesgul} onClick={onGizle} aria-label={t('kontrol.menu.gizleAria', { ad })}>
            {t('kontrol.menu.gizle')}
          </Button>
        )}
        <Toggle
          checked={satista}
          disabled={disabled}
          onChange={onChange}
          className="shrink-0"
          label={
            <>
              <span className="sr-only">{joinMeta([ad, alt])}: </span>{t('kontrol.menu.satista')}
            </>
          }
        />
      </span>
    </li>
  );
}
