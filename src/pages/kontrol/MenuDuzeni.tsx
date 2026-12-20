import { EyeOff, ListPlus, PackageMinus, PackagePlus, Pencil, Plus, RotateCcw, Store, Trash2 } from 'lucide-react';
import { type FormEvent, useId, useMemo, useState } from 'react';
import { type KontrolGecmisi, type KontrolPaneli, type KontrolVergisi, komutOzeti, ozetAdi, type UrunDuzenle } from '@shared/kontrol';
import { paraSimgesi, parseTL, tl, tlShort } from '@shared/money';
import { TR_KDV_ORANLARI, TR_VARSAYILAN_KDV, vergiKoduSecenekleri } from '@shared/vergi';
import { Button } from '@/components/ui/Button';
import { confirmDialog } from '@/components/ui/Confirm';
import { Field, Input, SearchInput, Select } from '@/components/ui/Field';
import { Modal } from '@/components/ui/Modal';
import { Card } from '@/components/ui/misc';
import { errorMessage } from '@/lib/api';
import { useBoot } from '@/lib/boot';
import { cn } from '@/lib/cn';
import { fold } from '@/lib/shell';
import { useProfil } from '@/lib/profilKapisi';
import { joinMeta } from '@/lib/text';
import { toast } from '@/lib/toast';
import { BekliyorRozeti, FormAlti, FormHatasi, NEDEN, NOT, SATIR, type SekmeProps } from './ortak';
import { bekleyenNotu, boyUyarisi, fiyatGirdisi, gecisMetni, type GeriAlKarari, geriAlKarari, gizliUrunIsleri, type KasaUrunu, kasaUrunleri, kasaUrunuIsleri, kasaUrunuUygulanan, urunDuzenlemesi, uzaktanMenuMetinleri } from './yardimci';

type Pencere = 'urun' | 'grup' | 'oge' | null;
type Oge = { ad: string; fiyat: string };

/** Kasa ürünü bu sayıdan çoksa listenin üstünde arama */
const ARAMA_ESIGI = 8;
/** Bekleyen değişikliği olan kasa ürününde Düzenle kapalı: nedeni satırda yazılır (telefonda ipucu görünmez) */
const DUZENLE_BEKLIYOR = 'Gönderilen değişiklik kasaya ulaşınca ya da Geri al ile vazgeçince yeniden düzenlenir';
/** Geri al başka satırla paylaşılan isteği iptal etmez (yardimci.ts paylasilanIsler): bu ürün için ters istek gönderir */
const PAYLASILAN_GERI_AL = 'Aynı adlı başka ürün var: Geri al bekleyen isteği iptal etmez, bu ürün için geri alma isteği gönderir';
/**
 * Satıştan kaldırılmış kasa ürünü (`urun.kaldir`): sitede olmayan, gizli ve satışa kapalı. Hizmet ürünü sayılmaz: gizli
 * hizmet ürünü (saatlik oda ücreti) bilerek gizlidir, uzaktan geri konmaz
 */
const kaldirildiMi = (p: { extSource: string | null; hidden: boolean; active: boolean; isService: boolean }) => !p.extSource && p.hidden && !p.active && !p.isService;

/**
 * Menüyü uzaktan düzenleme (sahibin isteği, 22 Kas 2026): ürün ekle (`urun.ekle`), yeni seçenek grubu (`secenek.grubu`),
 * var olan gruba seçenek ve ürün ekle (`secenek.duzenle`), kasada gizli ürünleri göster (`urun.gorunum`). Görünür ürünü
 * gizlemek satırdaki "Gizle" düğmesiyle (MenuSekmesi). Yalnız kasada satılan ürünün adı, fiyatı, KDV'si ve kategorisi
 * (`urun.duzenle`) değişir, ürün satıştan kalkar (`urun.kaldir`; silinmez, Kasada gizli'den geri gelir; 29 Kas 2026).
 * Siteden gelen ürünün adı, fiyatı, boyu, KDV'si ve kategorisi kaynağında değişir: düğmesi yok, nerede düzenlendiği kartın alt
 * yazısında (`siteUrunuDuzenlemeNotu`; kasa da reddeder). Komutlar kasada kendi
 * yönetim ucuyla uygulanır
 */
export function MenuDuzeni({
  panel,
  neden,
  gonder,
  geriAl,
  bekleyenler,
  gecmis,
  cevrimici,
  hizli = false,
  istasyonlu = false,
  vergi = null,
  paylasilan,
}: Pick<SekmeProps, 'neden' | 'gonder' | 'geriAl'> & {
  panel: Pick<KontrolPaneli, 'ben' | 'demo'>;
  bekleyenler: KontrolGecmisi[];
  gecmis: KontrolGecmisi[];
  cevrimici: boolean;
  /** Kasa hızlı komut sorusunu biliyor (K1): süre "genelde 1 dk" */
  hizli?: boolean;
  /** Kasa `urun.duzenle`'nin istasyon alanını biliyor (`urunIstasyon`, 0.42.0): düzenleme penceresinde fiş yeri seçilir */
  istasyonlu?: boolean;
  /**
   * Seçili kasanın vergi görüntüsü (KS23, KP-11/5; `KontrolDurumu.vergi`): ürün formlarında KDV yerine kasanın vergi
   * kodları (%16 · B, %0 · C, Muaf · A). Yoksa (Türkiye kasası, eski kasa) bugünkü Türkiye listesi
   */
  vergi?: KontrolVergisi | null;
  /** Aynı adlı başka satırla paylaşılan bekleyen istekler (yardimci.ts menuPaylasilan): Geri al bunları iptal etmez */
  paylasilan: Set<string>;
}) {
  const boot = useBoot();
  const [pencere, setPencere] = useState<Pencere>(null);
  const [mesgul, setMesgul] = useState(false);
  const [duzenlenen, setDuzenlenen] = useState<KasaUrunu | null>(null);
  const [kaldirilan, setKaldirilan] = useState<string | null>(null);
  const [q, setQ] = useState('');
  // Gizli hizmet ürünü (saatlik oda ücreti) bilerek gizli: listelenmez, uzaktan gösterilmez
  const gizli = boot.products.filter((p) => p.hidden && !p.isService);
  const kategoriler = useMemo(() => [...boot.categories].sort((a, b) => a.sort - b.sort), [boot.categories]);
  const kasaUrunu = useMemo(() => kasaUrunleri(boot), [boot]);
  // Kasa siteye bağlı mı (kasanın özetindeki açılış verisi; DS-2, U-4): bağlı değilse metinde site, uygulama ve web yok
  const metin = uzaktanMenuMetinleri(boot.integrations);
  const bekleyenUrun = useMemo(() => kasaUrunuIsleri(bekleyenler, kasaUrunu), [bekleyenler, kasaUrunu]);
  const bekleyenGizli = useMemo(() => gizliUrunIsleri(bekleyenler, boot.products.filter((p) => p.hidden).map((p) => ({ id: p.id, ad: p.name }))), [bekleyenler, boot.products]);
  const [geriAlinan, setGeriAlinan] = useState<string | null>(null);
  // Kasada uygulandı, açılış verisi henüz eski: satır söyler (liste bir sonraki özette yenilenir)
  const uygulananUrun = useMemo(() => kasaUrunuUygulanan(gecmis, boot.serverTime, kasaUrunu), [gecmis, boot.serverTime, kasaUrunu]);
  const k = fold(q.trim());
  const gorunenKasaUrunu = kasaUrunu.filter((u) => !k || fold(u.ad).includes(k));
  const duzenleNeden = neden('urun.duzenle');
  const kaldirNeden = neden('urun.kaldir');
  // Sitenin sabit grupları (süt, şurup, shot) kasada değişmez: kasa reddeder, nedeni Geçmiş'te yazar
  const gruplar = boot.optionGroups;
  const kapali = neden('urun.ekle') ?? neden('secenek.grubu');

  const gonderVe = async (istek: Parameters<SekmeProps['gonder']>[0], tamam: string) => {
    setMesgul(true);
    try {
      await gonder(istek);
      toast.ok(tamam);
      setPencere(null);
    } catch (e) {
      toast.err(errorMessage(e));
    } finally {
      setMesgul(false);
    }
  };

  const duzenle = async (veri: UrunDuzenle, ad: string) => {
    setMesgul(true);
    try {
      // Sıraya alındığını gonder duyurur (kasa çevrimdışıysa uyarıyla)
      await gonder({ tur: 'urun.duzenle', veri, ad });
      setDuzenlenen(null);
    } catch (e) {
      toast.err(errorMessage(e));
    } finally {
      setMesgul(false);
    }
  };

  const kaldir = async (u: KasaUrunu) => {
    const ok = await confirmDialog({
      title: `${u.ad} satıştan kaldırılsın mı`,
      body: `Kasanın satış ekranından kalkar; silinmez. Geçmiş satışlar ve raporlar değişmez; ${u.hizmet ? 'hizmet ürünü kasada Yönetim › Ürünler’den geri açılır' : 'bu kartta Kasada gizli › Geri koy ile geri gelir'}. ${gecisMetni(cevrimici, hizli)}`,
      confirmLabel: 'Satıştan kaldır',
    });
    if (!ok) return;
    setKaldirilan(u.id);
    try {
      await gonder({ tur: 'urun.kaldir', veri: { id: u.id }, ad: u.ad });
    } catch (e) {
      toast.err(errorMessage(e));
    } finally {
      setKaldirilan(null);
    }
  };

  const geriKoy = async (p: { id: string; name: string }) => {
    setMesgul(true);
    try {
      await gonder({ tur: 'urun.gorunum', veri: { id: p.id, gorunur: true }, ad: p.name });
      await gonder({ tur: 'urun.satis', veri: { id: p.id, satista: true }, ad: p.name });
    } catch (e) {
      toast.err(errorMessage(e));
    } finally {
      setMesgul(false);
    }
  };

  /**
   * Bekleyen işlemi satırın Geri al düğmesiyle çeker (yardimci.ts geriAlKarari; Geçmiş'teki İptal'in ucu). Kasanın almış
   * olduğu (409) ya da iptal edilemeyen (başkasının, yalnız sahip iptal eder; aynı adlı başka satırla paylaşılan) isteğin
   * tersi kuyruğa girer; düzenlemenin eski değerleri burada yok, sahibe söylenir
   */
  const geriAlVe = async (id: string, karar: GeriAlKarari<KontrolGecmisi>, ad: string, ters: (kalan: KontrolGecmisi[]) => Promise<boolean>) => {
    if (karar.kilit) return void toast.err(karar.kilit);
    setGeriAlinan(id);
    try {
      const gecmeyen = karar.iptal.length ? await geriAl(karar.iptal) : [];
      const kalan = [...gecmeyen, ...karar.ters];
      if (!kalan.length) toast.info(`Geri alındı: ${ad} için istek kasaya gitmeyecek`);
      else if (await ters(kalan)) toast.warn(gecmeyen.length ? 'Kasa ilk isteği almıştı; geri alma da gönderildi' : 'Geri alma isteği gönderildi; ilk istek kuyrukta kalır, kasa ikisini sırayla uygular');
      else toast.warn(gecmeyen.length ? 'Kasa değişikliği almıştı: geri almak için ürünü yeniden düzenleyin' : 'Düzenleme kuyrukta kaldı: Geçmiş’ten iptal edin ya da ürünü yeniden düzenleyin');
    } catch (e) {
      toast.err(errorMessage(e));
    } finally {
      setGeriAlinan(null);
    }
  };
  // Kasanın almış olduğu (ya da iptal edilemeyen) isteğin tersi. Kaldırmanın tersi Geri koy'un istekleri: görünür, ürün
  // kaldırmadan önce satıştaysa satışta da (Tükendi'yken kaldırılan Tükendi döner). Düzenlemenin tersi yok (false). Göster
  // ve Geri koy'un tersi: hangisi kaldıysa gizle ve satışa kapat
  const kaldirmaTersi = async (p: { id: string; name: string }, kalan: KontrolGecmisi[], satista: boolean) => {
    if (!kalan.some((k) => k.tur === 'urun.kaldir')) return false;
    await gonder({ tur: 'urun.gorunum', veri: { id: p.id, gorunur: true }, ad: p.name }, { sessiz: true });
    if (satista) await gonder({ tur: 'urun.satis', veri: { id: p.id, satista: true }, ad: p.name }, { sessiz: true });
    return true;
  };
  const gostermeTersi = async (p: { id: string; name: string }, kalan: KontrolGecmisi[]) => {
    if (kalan.some((k) => k.tur === 'urun.gorunum')) await gonder({ tur: 'urun.gorunum', veri: { id: p.id, gorunur: false }, ad: p.name }, { sessiz: true });
    if (kalan.some((k) => k.tur === 'urun.satis')) await gonder({ tur: 'urun.satis', veri: { id: p.id, satista: false }, ad: p.name }, { sessiz: true });
    return true;
  };
  // Ters istek zaten kuyrukta mı (bekleyenlerden sonra gönderilmiş, aynı ürün için): ikinci kez gitmez, düğme nedeniyle kapanır
  const tersGitti = (isler: KontrolGecmisi[], id: string, ad: string, gorunur: boolean) => {
    const ozet = komutOzeti('urun.gorunum', { id, gorunur }, { urun: { [id]: ozetAdi(ad) } });
    const son = Math.max(...isler.map((k) => k.at));
    return bekleyenler.some((k) => k.tur === 'urun.gorunum' && k.ozet === ozet && k.at > son);
  };
  const geriKoyNeden = neden('urun.gorunum') ?? neden('urun.satis');
  const kasaGeriAl = (u: KasaUrunu, isler: KontrolGecmisi[]) =>
    geriAlKarari(panel, isler, { paylasilan, tersVar: (k) => k.tur === 'urun.kaldir', tersNeden: geriKoyNeden, tersGitti: tersGitti(isler, u.id, u.ad, true) });
  const gizliGeriAl = (p: { id: string; name: string }, isler: KontrolGecmisi[]) =>
    geriAlKarari(panel, isler, { paylasilan, tersVar: () => true, tersNeden: geriKoyNeden, tersGitti: tersGitti(isler, p.id, p.name, false) });
  /** Bekleyen satırın notu: Geri al ne yapar (kapalıysa nedeni), kasa çevrimdışıysa süresi */
  const geriAlNotu = (isler: KontrolGecmisi[], karar: GeriAlKarari<KontrolGecmisi>, acik: string) =>
    bekleyenNotu(isler.at(-1)!.at, cevrimici, karar.kilit ? `Geri al kapalı: ${karar.kilit}` : isler.some((k) => paylasilan.has(k.id)) ? PAYLASILAN_GERI_AL : acik);

  // Kartın üstündeki neden (ürün ekleme kapalı) satırlarda yinelenmez; yalnız bu işleme özgü olan (kasa sürümü) yazılır
  const satirNedeni = [duzenleNeden, kaldirNeden].find((n) => n && n !== kapali);
  const gizliNeden = [neden('urun.gorunum'), neden('urun.satis')].find((n) => n && n !== kapali);

  return (
    <Card title="Menüyü düzenle" subtitle={`Kasaya uzaktan ürün ve seçenek ekleyin, kasada açılmış ürünün adını ve fiyatını değiştirin; istek bir sonraki nabızda (en geç 5 dk) uygulanır.${metin.kaynak ? ` ${metin.kaynak}` : ''}`}>
      {kapali && <p className={`border-b border-[var(--admin-divider)] px-5 py-2.5 ${NEDEN}`}>{kapali}</p>}
      <div className="flex flex-wrap gap-2 px-5 py-4 max-sm:[&>*]:grow">
        <Button icon={<PackagePlus className="size-4" />} disabled={!!kapali} onClick={() => setPencere('urun')}>
          Ürün ekle
        </Button>
        <Button icon={<ListPlus className="size-4" />} disabled={!!kapali} onClick={() => setPencere('grup')}>
          Seçenek grubu ekle
        </Button>
        <Button icon={<Plus className="size-4" />} disabled={!!kapali || !gruplar.length} onClick={() => setPencere('oge')}>
          Gruba seçenek ekle
        </Button>
        {!kapali && !gruplar.length && <p className={cn('basis-full', NEDEN)}>Gruba seçenek eklemek için önce seçenek grubu ekleyin</p>}
      </div>
      <section aria-labelledby="kasa-urunleri" className="border-t border-[var(--admin-divider)]">
        <h4 id="kasa-urunleri" className="flex items-center gap-2 bg-surface-2 px-5 py-1.5 text-[13px] font-semibold text-ink">
          <Store aria-hidden="true" className="size-3.5 text-muted" />
          Yalnız kasada satılanlar ({kasaUrunu.length})
        </h4>
        <p className={cn('border-b border-[var(--admin-divider)] px-5 py-2.5', NOT)}>
          {metin.liste}
        </p>
        {satirNedeni && <p className={cn('border-b border-[var(--admin-divider)] px-5 py-2.5', NEDEN)}>{satirNedeni}</p>}
        {kasaUrunu.length > ARAMA_ESIGI && (
          <div className="border-b border-[var(--admin-divider)] px-5 py-3">
            <SearchInput value={q} onChange={setQ} label="Kasa ürünü ara" placeholder="Kasa ürünü ara" />
          </div>
        )}
        {kasaUrunu.length === 0 ? (
          <p className={cn('px-5 py-3', NOT)}>
            {metin.bos}
          </p>
        ) : gorunenKasaUrunu.length === 0 ? (
          <p className={cn('px-5 py-3', NOT)}>“{q.trim()}” ile eşleşen kasa ürünü yok</p>
        ) : (
          <ul>
            {gorunenKasaUrunu.map((u) => {
              const isler = bekleyenUrun.get(u.id);
              const bekliyor = !!isler;
              const geri = isler ? kasaGeriAl(u, isler) : null;
              const uygulandi = !bekliyor && uygulananUrun.has(u.id);
              return (
                <li key={u.id} className={cn(SATIR, 'flex flex-wrap items-center gap-x-4 gap-y-2')}>
                  <div className="min-w-0 flex-[1_1_12rem]">
                    <span className="block truncate font-medium">{u.ad}</span>
                    <span className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs">
                      <span className="tabular text-muted">{joinMeta([u.fiyatL == null ? tlShort(u.fiyat) : `M ${tlShort(u.fiyat)} · L ${tlShort(u.fiyatL)}`, u.kategori, u.vergiKodu ? `KDV %${u.kdv} · ${u.vergiKodu}` : `KDV %${u.kdv}`])}</span>
                      {!u.satista && <span className="font-semibold text-[var(--admin-danger-ink)]">Tükendi</span>}
                      {bekliyor && <BekliyorRozeti />}
                      {uygulandi && <span className="font-medium text-[var(--admin-success)]">Uygulandı; liste birazdan yenilenir</span>}
                    </span>
                    {isler && geri && <span className={cn('mt-0.5 block', NEDEN)}>{geriAlNotu(isler, geri, `Geri al ile vazgeçebilirsiniz. ${DUZENLE_BEKLIYOR}`)}</span>}
                  </div>
                  <div className="flex gap-2">
                    <Button size="sm" icon={<Pencil className="size-4" />} disabled={!!duzenleNeden || bekliyor || kaldirilan === u.id} title={duzenleNeden ?? (bekliyor ? DUZENLE_BEKLIYOR : undefined)} onClick={() => setDuzenlenen(u)} aria-label={`Düzenle: ${u.ad}`}>
                      Düzenle
                    </Button>
                    {geri ? (
                      // Bekleyen düzenleme ya da kaldırma: aynı yerde geri alınır (son niyet; Geçmiş'e gitmek gerekmez).
                      // Kapalıysa nedeni yukarıdaki notta yazılı
                      <Button
                        size="sm"
                        variant="ghost"
                        icon={<RotateCcw className="size-4" />}
                        loading={geriAlinan === u.id}
                        disabled={!!geri.kilit}
                        title={geri.kilit ?? undefined}
                        onClick={() => void geriAlVe(u.id, geri, u.ad, (g) => kaldirmaTersi({ id: u.id, name: u.ad }, g, u.satista))}
                        aria-label={`Geri al: ${u.ad}`}
                      >
                        Geri al
                      </Button>
                    ) : (
                      <Button
                        size="sm"
                        variant="dangerOutline"
                        icon={<PackageMinus className="size-4" />}
                        loading={kaldirilan === u.id}
                        disabled={!!kaldirNeden}
                        title={kaldirNeden ?? undefined}
                        onClick={() => void kaldir(u)}
                        aria-label={`Kaldır: ${u.ad}`}
                      >
                        Kaldır
                      </Button>
                    )}
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </section>
      {gizli.length > 0 && (
        <section aria-label="Kasada gizli ürünler" className="border-t border-[var(--admin-divider)]">
          <h4 className="flex items-center gap-2 bg-surface-2 px-5 py-1.5 text-[13px] font-semibold text-ink">
            <EyeOff aria-hidden="true" className="size-3.5 text-muted" />
            Kasada gizli ({gizli.length})
          </h4>
          {gizliNeden && <p className={cn('border-b border-[var(--admin-divider)] px-5 py-2.5', NEDEN)}>{gizliNeden}</p>}
          <ul className="divide-y divide-[var(--admin-divider)]">
            {gizli.map((p) => {
              const isler = bekleyenGizli.get(p.id);
              // Geri koy ya da Göster gönderildi, kasa henüz uygulamadı: satır bekler, düğme isteği geri alır (ikinci
              // istek birikmez); kasa almışsa ya da istek iptal edilemiyorsa (başkasının, paylaşılan) tersi (gizle)
              // kuyruğa girer. Kapalıysa (örnek görünüm, izleyici, ters istek gitmiş) nedeni notta yazılı
              if (isler) {
                const geri = gizliGeriAl(p, isler);
                return (
                  <li key={p.id} className="flex min-h-14 items-center gap-3 px-5 py-2">
                    <span className="min-w-0 flex-1">
                      <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
                        <span className="min-w-0 truncate font-medium">{p.name}</span>
                        <BekliyorRozeti isler={isler.map((komut) => ({ komut, hedef: { anahtar: `urun:${p.id}` } }))} />
                      </span>
                      <span className={cn('mt-0.5 block', NEDEN)}>{geriAlNotu(isler, geri, 'Geri al ile vazgeçebilirsiniz')}</span>
                    </span>
                    <Button
                      size="sm"
                      variant="ghost"
                      icon={<RotateCcw className="size-4" />}
                      loading={geriAlinan === p.id}
                      disabled={!!geri.kilit}
                      title={geri.kilit ?? undefined}
                      onClick={() => void geriAlVe(p.id, geri, p.name, (g) => gostermeTersi(p, g))}
                      aria-label={`Geri al: ${p.name}`}
                    >
                      Geri al
                    </Button>
                  </li>
                );
              }
              return kaldirildiMi(p) ? (
                // Satıştan kaldırılmış kasa ürünü: görünür olur ve satışa açılır (iki istek, sırayla uygulanır)
                <li key={p.id} className="flex min-h-14 items-center gap-3 px-5 py-2">
                  <span className="min-w-0 flex-1">
                    <span className="block truncate font-medium">{p.name}</span>
                    <span className="block text-xs text-muted">Satıştan kaldırıldı</span>
                  </span>
                  <span className="tabular text-sm text-muted">{tl(p.price)}</span>
                  <Button size="sm" variant="ghost" disabled={mesgul || !!neden('urun.gorunum') || !!neden('urun.satis')} onClick={() => void geriKoy(p)} aria-label={`Satışa geri koy: ${p.name}`}>
                    Geri koy
                  </Button>
                </li>
              ) : (
                <li key={p.id} className="flex min-h-14 items-center gap-3 px-5 py-2">
                  <span className="min-w-0 flex-1 truncate font-medium">{p.name}</span>
                  <span className="tabular text-sm text-muted">{tl(p.price)}</span>
                  <Button size="sm" variant="ghost" disabled={mesgul || !!neden('urun.gorunum')} onClick={() => void gonderVe({ tur: 'urun.gorunum', veri: { id: p.id, gorunur: true }, ad: p.name }, `${p.name} kasada yeniden görünecek`)}>
                    Göster
                  </Button>
                </li>
              );
            })}
          </ul>
        </section>
      )}
      <UrunEkle altYazi={metin.ekle} open={pencere === 'urun'} onClose={() => setPencere(null)} kategoriler={kategoriler} vergi={vergi} mesgul={mesgul} onSave={(veri) => void gonderVe({ tur: 'urun.ekle', veri, ad: veri.ad }, `${veri.ad} kasaya eklenecek`)} />
      {duzenlenen && (
        <UrunDuzenlePenceresi
          key={duzenlenen.id}
          urun={duzenlenen}
          kategoriler={kategoriler}
          istasyonlar={istasyonlu ? boot.stations : null}
          vergi={vergi}
          cevrimici={cevrimici}
          hizli={hizli}
          bekle={mesgul}
          onClose={() => setDuzenlenen(null)}
          onSave={(veri) => void duzenle(veri, duzenlenen.ad)}
        />
      )}
      <GrupPenceresi
        open={pencere === 'grup' || pencere === 'oge'}
        yeni={pencere === 'grup'}
        onClose={() => setPencere(null)}
        gruplar={gruplar}
        urunler={boot.products.filter((p) => !p.isService)}
        mesgul={mesgul}
        onYeni={(veri) => void gonderVe({ tur: 'secenek.grubu', veri }, `"${veri.ad}" grubu kasaya eklenecek`)}
        onEkle={(veri, ad) => void gonderVe({ tur: 'secenek.duzenle', veri }, `${ad} grubuna ekleme kasaya gidecek`)}
      />
    </Card>
  );
}

export function UrunEkle({
  altYazi,
  open,
  onClose,
  kategoriler,
  vergi,
  mesgul,
  onSave,
}: {
  /** Pencerenin alt yazısı (`uzaktanMenuMetinleri`: site bağına göre) */
  altYazi: string;
  open: boolean;
  onClose: () => void;
  kategoriler: { id: string; name: string }[];
  /** Seçili kasanın vergi görüntüsü (KS23): varsa kasanın kodları, ilk seçim varsayılan kod */
  vergi: KontrolVergisi | null;
  mesgul: boolean;
  onSave: (v: { ad: string; kategori: string; fiyat: number; kdv: number; gruplar: string[]; kod?: string }) => void;
}) {
  const [ad, setAd] = useState('');
  const [kategori, setKategori] = useState('');
  const [fiyat, setFiyat] = useState('');
  // Vergi görüntüsü yoksa Türkiye'nin varsayılanı (%10); varsa kasanın varsayılan kodu (KS23)
  const [kdv, setKdv] = useState(String(TR_VARSAYILAN_KDV));
  const [kod, setKod] = useState('');
  const kodlar = vergi ? vergiKoduSecenekleri(vergi) : null;
  // Seçilen kod görüntüde yoksa (görüntü sonradan geldi ya da şube değişti) varsayılan kod, o da yoksa ilki
  const secilen = kodlar ? (kodlar.find((x) => x.kod === kod) ?? kodlar.find((x) => x.kod === vergi?.varsayilan) ?? kodlar[0]) : undefined;
  const [hata, setHata] = useState<string | null>(null);
  const kaydet = () => {
    const k = parseTL(fiyat);
    if (!ad.trim()) return setHata('Ürün adını yazın');
    if (!kategori) return setHata('Kategori seçin');
    if (k == null || k <= 0) return setHata('Fiyatı yazın (ör. 250)');
    setHata(null);
    onSave(secilen ? { ad: ad.trim(), kategori, fiyat: k, kdv: secilen.oran, gruplar: [], kod: secilen.kod } : { ad: ad.trim(), kategori, fiyat: k, kdv: Number(kdv), gruplar: [] });
  };
  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Ürün ekle"
      subtitle={altYazi}
      footer={
        <div className="grid w-full grid-cols-2 gap-2 sm:flex sm:justify-end">
          <Button onClick={onClose}>Vazgeç</Button>
          <Button variant="primary" loading={mesgul} onClick={kaydet}>
            Kasaya ekle
          </Button>
        </div>
      }
    >
      <div className="space-y-3 p-5">
        <Field label="Ürün adı">
          <Input value={ad} onChange={(e) => setAd(e.target.value)} maxLength={80} placeholder="Ör. Meyveli Cup" />
        </Field>
        <Field label="Kategori">
          <Select value={kategori} onChange={(e) => setKategori(e.target.value)}>
            <option value="">Seçin</option>
            {kategoriler.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </Select>
        </Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label={`Fiyat (${paraSimgesi()})`}>
            <Input value={fiyat} onChange={(e) => setFiyat(e.target.value)} inputMode="decimal" placeholder="250" />
          </Field>
          {kodlar ? (
            <Field label="KDV (vergi kodu)">
              <Select value={secilen?.kod ?? ''} onChange={(e) => setKod(e.target.value)}>
                {kodlar.map((x) => (
                  <option key={x.kod} value={x.kod}>
                    {x.etiket}
                  </option>
                ))}
              </Select>
            </Field>
          ) : (
            <Field label="KDV">
              <Select value={kdv} onChange={(e) => setKdv(e.target.value)}>
                {TR_KDV_ORANLARI.uzaktanSecenek.map((r) => (
                  <option key={r} value={String(r)}>{`%${r}`}</option>
                ))}
              </Select>
            </Field>
          )}
        </div>
        {hata && <p role="alert" className="text-[13px] font-medium text-[var(--admin-danger-ink)]">{hata}</p>}
      </div>
    </Modal>
  );
}

/**
 * Kasa ürününü düzenle: ad, kategori, fiyat, L fiyatı (boşsa tek boy), KDV ve (kasa bildiriyorsa, 0.42.0) sipariş
 * fişinin yeri; yalnız değişen alanlar kuruş olarak gider (`urunDuzenlemesi`). Kasa yönetim ekranının kuralıyla uygular;
 * fiyat ve fiş yeri değişikliği kasanın denetim kaydına eski → yeni
 */
export function UrunDuzenlePenceresi({
  urun,
  kategoriler,
  istasyonlar,
  vergi,
  cevrimici,
  hizli,
  bekle,
  onClose,
  onSave,
}: {
  urun: KasaUrunu;
  kategoriler: { id: string; name: string; stationId?: string | null }[];
  /** Kasanın istasyonları; null: kasa alanı bilmiyor, seçim görünmez */
  istasyonlar: { id: string; name: string }[] | null;
  /** Seçili kasanın vergi görüntüsü (KS23): varsa KDV yerine kasanın kodları; kod değişince oranla birlikte gider */
  vergi: KontrolVergisi | null;
  cevrimici: boolean;
  hizli: boolean;
  bekle: boolean;
  onClose: () => void;
  onSave: (veri: UrunDuzenle) => void;
}) {
  const formId = useId();
  // Satış adının büyük harfi seçili kasanın ülkesiyle (boy uyarısı; "Tümü"de ve profilsiz kasada Türkiye)
  const ulke = useProfil()?.ulke;
  const [ad, setAd] = useState(urun.ad);
  const [kategori, setKategori] = useState(urun.kategoriId);
  const [fiyat, setFiyat] = useState(fiyatGirdisi(urun.fiyat));
  const [fiyatL, setFiyatL] = useState(fiyatGirdisi(urun.fiyatL));
  const [kdv, setKdv] = useState(urun.kdv);
  const kodlar = vergi ? vergiKoduSecenekleri(vergi) : null;
  // Ürünün kodu görüntüde yoksa (profilden önce açılmış ürün) '' : ürünün kendi oranı ayrı seçenek, değişmez
  const ilkKod = urun.vergiKodu && kodlar?.some((x) => x.kod === urun.vergiKodu) ? urun.vergiKodu : '';
  const [kod, setKod] = useState(ilkKod);
  // '' kategorinin yeri (ürünün kendi istasyonu yok)
  const [istasyon, setIstasyon] = useState(urun.istasyonId ?? '');
  const [alanHatasi, setAlanHatasi] = useState<{ alan: 'ad' | 'fiyat' | 'fiyatL'; metin: string } | null>(null);
  const [hata, setHata] = useState<string | null>(null);
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (bekle) return;
    const r = urunDuzenlemesi(urun, { ad, kategori, fiyat, fiyatL, kdv, ...(istasyonlar ? { istasyon } : {}), ...(kodlar ? { kod } : {}) });
    setAlanHatasi(r.hata);
    if (r.hata) return setHata(null);
    if (!r.veri) return setHata('Değişiklik yok');
    setHata(null);
    // Büyük boy eklenip kaldırılınca paneldeki satış adı değişir: gönderilmeden önce söylenir, onay istenir
    const uyari = boyUyarisi(urun, r.veri, ulke);
    if (uyari && !(await confirmDialog({ title: 'Paneldeki satış adı değişecek', body: uyari, confirmLabel: 'Yine de gönder', tone: 'primary' }))) return;
    onSave(r.veri);
  };
  const alanin = (alan: 'ad' | 'fiyat' | 'fiyatL') => (alanHatasi?.alan === alan ? alanHatasi.metin : null);
  // Kategorinin yeri seçilen kategoriye göre ("Kategorinin yeri (Bar)")
  const katYeri = kategoriler.find((c) => c.id === kategori)?.stationId ?? null;
  const katYeriAdi = katYeri ? (istasyonlar?.find((x) => x.id === katYeri)?.name ?? 'bilinmeyen yer') : 'hazırlık yeri yok';
  return (
    <Modal open onClose={onClose} title="Ürünü düzenle" subtitle={`${urun.ad} · yalnız bu kasada satılır`} footer={<FormAlti formId={formId} bekle={bekle} etiket="Kasaya gönder" onClose={onClose} />}>
      <form id={formId} onSubmit={(e) => void submit(e)} noValidate className="px-5 py-4 sm:px-6">
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Ürün adı" required error={alanin('ad')} className="sm:col-span-2">
            <Input value={ad} maxLength={80} onChange={(e) => setAd(e.target.value)} />
          </Field>
          <Field label={`Fiyat (${paraSimgesi()})`} required error={alanin('fiyat')}>
            <Input value={fiyat} onChange={(e) => setFiyat(e.target.value)} inputMode="decimal" placeholder="250" />
          </Field>
          <Field label={`L fiyatı (${paraSimgesi()})`} hint="boşsa tek boy" error={alanin('fiyatL')}>
            <Input value={fiyatL} onChange={(e) => setFiyatL(e.target.value)} inputMode="decimal" placeholder="Tek boy" />
          </Field>
          <Field label="Kategori">
            <Select value={kategori} onChange={(e) => setKategori(e.target.value)}>
              {!kategoriler.some((c) => c.id === urun.kategoriId) && <option value={urun.kategoriId}>{urun.kategori}</option>}
              {kategoriler.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </Select>
          </Field>
          {kodlar ? (
            <Field label="KDV (vergi kodu)" hint="fiyata dahil">
              <Select
                value={kod}
                onChange={(e) => {
                  setKod(e.target.value);
                  setKdv(kodlar.find((x) => x.kod === e.target.value)?.oran ?? urun.kdv);
                }}
              >
                {!ilkKod && <option value="">%{urun.kdv}</option>}
                {kodlar.map((x) => (
                  <option key={x.kod} value={x.kod}>
                    {x.etiket}
                  </option>
                ))}
              </Select>
            </Field>
          ) : (
            <Field label="KDV" hint="fiyata dahil">
              <Select value={String(kdv)} onChange={(e) => setKdv(Number(e.target.value))}>
                {!TR_KDV_ORANLARI.uzaktan.includes(urun.kdv) && <option value={String(urun.kdv)}>%{urun.kdv}</option>}
                {TR_KDV_ORANLARI.uzaktanSecenek.map((r) => (
                  <option key={r} value={String(r)}>{`%${r}`}</option>
                ))}
              </Select>
            </Field>
          )}
          {istasyonlar && (
            <Field label="Sipariş fişinin yeri" hint="istasyon" className="sm:col-span-2">
              <Select value={istasyon} onChange={(e) => setIstasyon(e.target.value)}>
                <option value="">Kategorinin yeri ({katYeriAdi})</option>
                {urun.istasyonId && !istasyonlar.some((x) => x.id === urun.istasyonId) && <option value={urun.istasyonId}>Bilinmeyen yer</option>}
                {istasyonlar.map((x) => (
                  <option key={x.id} value={x.id}>
                    {x.name}
                  </option>
                ))}
              </Select>
            </Field>
          )}
        </div>
        <p className={cn('mt-4', NOT)}>{gecisMetni(cevrimici, hizli)}. Açık adisyondaki ürün eklendiği fiyatla kalır; yeni fiyat bundan sonra eklenene geçer</p>
        <FormHatasi hata={hata} />
      </form>
    </Modal>
  );
}

export function GrupPenceresi({
  open,
  yeni,
  onClose,
  gruplar,
  urunler,
  mesgul,
  onYeni,
  onEkle,
}: {
  open: boolean;
  yeni: boolean;
  onClose: () => void;
  gruplar: { id: string; name: string }[];
  urunler: { id: string; name: string; hidden: boolean }[];
  mesgul: boolean;
  onYeni: (v: { ad: string; zorunlu: boolean; ogeler: { ad: string; fiyat: number; varsayilan: boolean }[]; urunler: string[] }) => void;
  onEkle: (v: { grup: string; ogeler: { ad: string; fiyat: number }[]; urunler: string[] }, ad: string) => void;
}) {
  const [ad, setAd] = useState('');
  const [grup, setGrup] = useState('');
  const [ogeler, setOgeler] = useState<Oge[]>([{ ad: '', fiyat: '' }]);
  const [secili, setSecili] = useState<Set<string>>(() => new Set());
  const [q, setQ] = useState('');
  const [hata, setHata] = useState<string | null>(null);
  const k = fold(q.trim());
  const liste = urunler.filter((u) => !u.hidden && (!k || fold(u.name).includes(k)));
  const kaydet = () => {
    const dolu = ogeler.filter((o) => o.ad.trim());
    const cevrilmis = dolu.map((o) => ({ ad: o.ad.trim(), fiyat: o.fiyat.trim() ? parseTL(o.fiyat) : 0 }));
    if (cevrilmis.some((o) => o.fiyat == null || o.fiyat < 0)) return setHata('Fiyatları sayı olarak yazın (ör. 50); ücretsizse boş bırakın');
    const temiz = cevrilmis as { ad: string; fiyat: number }[];
    if (yeni) {
      if (!ad.trim()) return setHata('Grup adını yazın');
      if (!temiz.length) return setHata('En az bir seçenek yazın');
      setHata(null);
      return onYeni({ ad: ad.trim(), zorunlu: false, ogeler: temiz.map((o, i) => ({ ...o, varsayilan: i === 0 })), urunler: [...secili] });
    }
    if (!grup) return setHata('Grup seçin');
    if (!temiz.length && !secili.size) return setHata('Seçenek ya da ürün ekleyin');
    setHata(null);
    onEkle({ grup, ogeler: temiz, urunler: [...secili] }, gruplar.find((g) => g.id === grup)?.name ?? 'Seçilen');
  };
  return (
    <Modal
      open={open}
      onClose={onClose}
      size="lg"
      title={yeni ? 'Seçenek grubu ekle' : 'Gruba seçenek ekle'}
      subtitle={yeni ? 'Tek seçimli grup (ör. Latte çeşidi); ilk seçenek varsayılan gelir' : 'Var olan seçenekler ve bağlı ürünler olduğu gibi kalır; yalnız eklenir'}
      footer={
        <div className="grid w-full grid-cols-2 gap-2 sm:flex sm:justify-end">
          <Button onClick={onClose}>Vazgeç</Button>
          <Button variant="primary" loading={mesgul} onClick={kaydet}>
            Kasaya gönder
          </Button>
        </div>
      }
    >
      <div className="space-y-4 p-5">
        {yeni ? (
          <Field label="Grup adı">
            <Input value={ad} onChange={(e) => setAd(e.target.value)} maxLength={40} placeholder="Ör. Latte çeşidi" />
          </Field>
        ) : (
          <Field label="Grup">
            <Select value={grup} onChange={(e) => setGrup(e.target.value)}>
              <option value="">Seçin</option>
              {gruplar.map((g) => (
                <option key={g.id} value={g.id}>
                  {g.name}
                </option>
              ))}
            </Select>
          </Field>
        )}
        <fieldset className="space-y-2">
          <legend className="mb-1 text-sm font-medium text-ink">{`Seçenekler (ad ve ek fiyat ${paraSimgesi()})`}</legend>
          {ogeler.map((o, i) => (
            <div key={i} className="flex gap-2">
              <Input aria-label={`Seçenek ${i + 1} adı`} value={o.ad} onChange={(e) => setOgeler((l) => l.map((x, j) => (j === i ? { ...x, ad: e.target.value } : x)))} maxLength={40} placeholder={i === 0 && yeni ? 'Ör. Klasik' : 'Ör. Spanish Latte'} className="min-w-0 flex-1" />
              <Input aria-label={`Seçenek ${i + 1} ek fiyatı`} value={o.fiyat} onChange={(e) => setOgeler((l) => l.map((x, j) => (j === i ? { ...x, fiyat: e.target.value } : x)))} inputMode="decimal" placeholder="0" className="w-24" />
              <Button variant="ghost" aria-label={`Seçenek ${i + 1} sil`} icon={<Trash2 className="size-4" />} disabled={ogeler.length === 1} onClick={() => setOgeler((l) => l.filter((_, j) => j !== i))} />
            </div>
          ))}
          <Button size="sm" variant="ghost" icon={<Plus className="size-4" />} disabled={ogeler.length >= 30} onClick={() => setOgeler((l) => [...l, { ad: '', fiyat: '' }])}>
            Seçenek ekle
          </Button>
        </fieldset>
        <fieldset>
          <legend className="mb-1 text-sm font-medium text-ink">Bağlanacak ürünler ({secili.size})</legend>
          <SearchInput value={q} onChange={setQ} label="Ürün ara" placeholder="Ürün ara" wrapperClassName="mb-2" />
          <ul className="max-h-64 divide-y divide-[var(--admin-divider)] overflow-y-auto rounded-[var(--r-tile)] border border-[var(--admin-border)]">
            {liste.map((u) => (
              <li key={u.id}>
                <label className="flex min-h-11 cursor-pointer items-center gap-3 px-3">
                  <input
                    type="checkbox"
                    className="size-5 accent-[var(--admin-ink-fill)]"
                    checked={secili.has(u.id)}
                    onChange={(e) =>
                      setSecili((s) => {
                        const n = new Set(s);
                        if (e.target.checked) n.add(u.id);
                        else n.delete(u.id);
                        return n;
                      })
                    }
                  />
                  <span className="min-w-0 truncate">{u.name}</span>
                </label>
              </li>
            ))}
          </ul>
        </fieldset>
        {hata && <p role="alert" className="text-[13px] font-medium text-[var(--admin-danger-ink)]">{hata}</p>}
      </div>
    </Modal>
  );
}
