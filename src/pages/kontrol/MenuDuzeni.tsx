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
import { type Ceviri, useDilDegeri } from '@/lib/dil';
import { useUzaktanT } from '@/lib/magaza-dili';
import { fold } from '@/lib/shell';
import { useProfil } from '@/lib/profilKapisi';
import { joinMeta } from '@/lib/text';
import { toast } from '@/lib/toast';
import { BekliyorRozeti, FormAlti, FormHatasi, NEDEN, NOT, SATIR, type SekmeProps, useYonetimT } from './ortak';
import { bekleyenNotu, boyUyarisi, fiyatGirdisi, gecisMetni, type GeriAlKarari, geriAlKarari, gizliUrunIsleri, type KasaUrunu, kasaUrunleri, kasaUrunuIsleri, kasaUrunuUygulanan, urunDuzenlemesi, uzaktanMenuMetinleri } from './yardimci';

type Pencere = 'urun' | 'grup' | 'oge' | null;
type Oge = { ad: string; fiyat: string };

/** Kasa ürünü bu sayıdan çoksa listenin üstünde arama */
const ARAMA_ESIGI = 8;
/** Vergi kodu seçeneğinin etiketi (shared/vergi.ts `vergiKoduSecenekleri`'nin etiketi; Türkçede aynı) */
const kodEtiketi = (x: { kod: string; oran: number; muaf: boolean }, t: Ceviri) => (x.muaf ? t('kontrol.duzen.muafKod', { kod: x.kod }) : t('kontrol.duzen.oranKod', { oran: x.oran, kod: x.kod }));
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
  const t = useYonetimT();
  const dil = useDilDegeri();
  /** Bekleyen değişikliği olan kasa ürününde Düzenle kapalı: nedeni satırda yazılır (telefonda ipucu görünmez) */
  const DUZENLE_BEKLIYOR = t('kontrol.duzen.bekliyor');
  /** Geri al başka satırla paylaşılan isteği iptal etmez (yardimci.ts paylasilanIsler): bu ürün için ters istek gönderir */
  const PAYLASILAN_GERI_AL = t('kontrol.duzen.paylasilanGeriAl');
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
  const metin = uzaktanMenuMetinleri(boot.integrations, t);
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
      title: t('kontrol.duzen.kaldirOnay', { ad: u.ad }),
      body: t('kontrol.duzen.kaldirMetni', { geri: u.hizmet ? t('kontrol.duzen.hizmetGeri') : t('kontrol.duzen.gizliGeri'), gecis: gecisMetni(cevrimici, hizli, t) }),
      confirmLabel: t('kontrol.duzen.kaldir'),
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
      if (!kalan.length) toast.info(t('kontrol.duzen.geriAlindi', { ad }));
      else if (await ters(kalan)) toast.warn(gecmeyen.length ? t('kontrol.duzen.ilkIstek') : t('kontrol.duzen.tersGonderildi'));
      else toast.warn(gecmeyen.length ? t('kontrol.duzen.degisiklikAlinmis') : t('kontrol.duzen.kuyruktaKaldi'));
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
    geriAlKarari(panel, isler, { paylasilan, tersVar: (k) => k.tur === 'urun.kaldir', tersNeden: geriKoyNeden, tersGitti: tersGitti(isler, u.id, u.ad, true) }, t);
  const gizliGeriAl = (p: { id: string; name: string }, isler: KontrolGecmisi[]) =>
    geriAlKarari(panel, isler, { paylasilan, tersVar: () => true, tersNeden: geriKoyNeden, tersGitti: tersGitti(isler, p.id, p.name, false) }, t);
  /** Bekleyen satırın notu: Geri al ne yapar (kapalıysa nedeni), kasa çevrimdışıysa süresi */
  const geriAlNotu = (isler: KontrolGecmisi[], karar: GeriAlKarari<KontrolGecmisi>, acik: string) =>
    bekleyenNotu(isler.at(-1)!.at, cevrimici, karar.kilit ? t('kontrol.duzen.geriAlKapali', { neden: karar.kilit }) : isler.some((k) => paylasilan.has(k.id)) ? PAYLASILAN_GERI_AL : acik, t, dil);

  // Kartın üstündeki neden (ürün ekleme kapalı) satırlarda yinelenmez; yalnız bu işleme özgü olan (kasa sürümü) yazılır
  const satirNedeni = [duzenleNeden, kaldirNeden].find((n) => n && n !== kapali);
  const gizliNeden = [neden('urun.gorunum'), neden('urun.satis')].find((n) => n && n !== kapali);

  return (
    <Card title={t('kontrol.duzen.baslik')} subtitle={`${t('kontrol.duzen.altBaslik')}${metin.kaynak ? ` ${metin.kaynak}` : ''}`}>
      {kapali && <p className={`border-b border-[var(--admin-divider)] px-5 py-2.5 ${NEDEN}`}>{kapali}</p>}
      <div className="flex flex-wrap gap-2 px-5 py-4 max-sm:[&>*]:grow">
        <Button icon={<PackagePlus className="size-4" />} disabled={!!kapali} onClick={() => setPencere('urun')}>
          {t('kontrol.duzen.urunEkle')}
        </Button>
        <Button icon={<ListPlus className="size-4" />} disabled={!!kapali} onClick={() => setPencere('grup')}>
          {t('kontrol.duzen.grupEkle')}
        </Button>
        <Button icon={<Plus className="size-4" />} disabled={!!kapali || !gruplar.length} onClick={() => setPencere('oge')}>
          {t('kontrol.duzen.grubaEkle')}
        </Button>
        {!kapali && !gruplar.length && <p className={cn('basis-full', NEDEN)}>{t('kontrol.duzen.onceGrup')}</p>}
      </div>
      <section aria-labelledby="kasa-urunleri" className="border-t border-[var(--admin-divider)]">
        <h4 id="kasa-urunleri" className="flex items-center gap-2 bg-surface-2 px-5 py-1.5 text-[13px] font-semibold text-ink">
          <Store aria-hidden="true" className="size-3.5 text-muted" />
          {t('kontrol.duzen.yalnizKasada', { n: kasaUrunu.length })}
        </h4>
        <p className={cn('border-b border-[var(--admin-divider)] px-5 py-2.5', NOT)}>
          {metin.liste}
        </p>
        {satirNedeni && <p className={cn('border-b border-[var(--admin-divider)] px-5 py-2.5', NEDEN)}>{satirNedeni}</p>}
        {kasaUrunu.length > ARAMA_ESIGI && (
          <div className="border-b border-[var(--admin-divider)] px-5 py-3">
            <SearchInput value={q} onChange={setQ} label={t('kontrol.duzen.kasaUrunuAra')} placeholder={t('kontrol.duzen.kasaUrunuAra')} />
          </div>
        )}
        {kasaUrunu.length === 0 ? (
          <p className={cn('px-5 py-3', NOT)}>
            {metin.bos}
          </p>
        ) : gorunenKasaUrunu.length === 0 ? (
          <p className={cn('px-5 py-3', NOT)}>{t('kontrol.duzen.eslesenYok', { q: q.trim() })}</p>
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
                      <span className="tabular text-muted">{joinMeta([u.fiyatL == null ? tlShort(u.fiyat) : `M ${tlShort(u.fiyat)} · L ${tlShort(u.fiyatL)}`, u.kategori, u.vergiKodu ? t('kontrol.duzen.kdvKod', { oran: u.kdv, kod: u.vergiKodu }) : t('kontrol.duzen.kdv', { oran: u.kdv })])}</span>
                      {!u.satista && <span className="font-semibold text-[var(--admin-danger-ink)]">{t('kontrol.menu.tukendi')}</span>}
                      {bekliyor && <BekliyorRozeti />}
                      {uygulandi && <span className="font-medium text-[var(--admin-success)]">{t('kontrol.duzen.uygulandi')}</span>}
                    </span>
                    {isler && geri && <span className={cn('mt-0.5 block', NEDEN)}>{geriAlNotu(isler, geri, t('kontrol.duzen.vazgecBekliyor', { bekliyor: DUZENLE_BEKLIYOR }))}</span>}
                  </div>
                  <div className="flex gap-2">
                    <Button size="sm" icon={<Pencil className="size-4" />} disabled={!!duzenleNeden || bekliyor || kaldirilan === u.id} title={duzenleNeden ?? (bekliyor ? DUZENLE_BEKLIYOR : undefined)} onClick={() => setDuzenlenen(u)} aria-label={t('kontrol.duzen.duzenleAria', { ad: u.ad })}>
                      {t('kontrol.menu.duzenle')}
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
                        aria-label={t('kontrol.geriAlAria', { ad: u.ad })}
                      >
                        {t('kontrol.geriAl')}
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
                        aria-label={t('kontrol.duzen.kaldirAria', { ad: u.ad })}
                      >
                        {t('kontrol.duzen.kaldirKisa')}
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
        <section aria-label={t('kontrol.duzen.gizliUrunler')} className="border-t border-[var(--admin-divider)]">
          <h4 className="flex items-center gap-2 bg-surface-2 px-5 py-1.5 text-[13px] font-semibold text-ink">
            <EyeOff aria-hidden="true" className="size-3.5 text-muted" />
            {t('kontrol.duzen.gizli', { n: gizli.length })}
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
                      <span className={cn('mt-0.5 block', NEDEN)}>{geriAlNotu(isler, geri, t('kontrol.duzen.vazgecebilirsiniz'))}</span>
                    </span>
                    <Button
                      size="sm"
                      variant="ghost"
                      icon={<RotateCcw className="size-4" />}
                      loading={geriAlinan === p.id}
                      disabled={!!geri.kilit}
                      title={geri.kilit ?? undefined}
                      onClick={() => void geriAlVe(p.id, geri, p.name, (g) => gostermeTersi(p, g))}
                      aria-label={t('kontrol.geriAlAria', { ad: p.name })}
                    >
                      {t('kontrol.geriAl')}
                    </Button>
                  </li>
                );
              }
              return kaldirildiMi(p) ? (
                // Satıştan kaldırılmış kasa ürünü: görünür olur ve satışa açılır (iki istek, sırayla uygulanır)
                <li key={p.id} className="flex min-h-14 items-center gap-3 px-5 py-2">
                  <span className="min-w-0 flex-1">
                    <span className="block truncate font-medium">{p.name}</span>
                    <span className="block text-xs text-muted">{t('kontrol.duzen.kaldirildi')}</span>
                  </span>
                  <span className="tabular text-sm text-muted">{tl(p.price)}</span>
                  <Button size="sm" variant="ghost" disabled={mesgul || !!neden('urun.gorunum') || !!neden('urun.satis')} onClick={() => void geriKoy(p)} aria-label={t('kontrol.duzen.geriKoyAria', { ad: p.name })}>
                    {t('kontrol.duzen.geriKoy')}
                  </Button>
                </li>
              ) : (
                <li key={p.id} className="flex min-h-14 items-center gap-3 px-5 py-2">
                  <span className="min-w-0 flex-1 truncate font-medium">{p.name}</span>
                  <span className="tabular text-sm text-muted">{tl(p.price)}</span>
                  <Button size="sm" variant="ghost" disabled={mesgul || !!neden('urun.gorunum')} onClick={() => void gonderVe({ tur: 'urun.gorunum', veri: { id: p.id, gorunur: true }, ad: p.name }, t('kontrol.duzen.gorunecek', { ad: p.name }))}>
                    {t('kontrol.duzen.goster')}
                  </Button>
                </li>
              );
            })}
          </ul>
        </section>
      )}
      <UrunEkle altYazi={metin.ekle} open={pencere === 'urun'} onClose={() => setPencere(null)} kategoriler={kategoriler} vergi={vergi} mesgul={mesgul} onSave={(veri) => void gonderVe({ tur: 'urun.ekle', veri, ad: veri.ad }, t('kontrol.duzen.eklenecek', { ad: veri.ad }))} />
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
        onYeni={(veri) => void gonderVe({ tur: 'secenek.grubu', veri }, t('kontrol.duzen.grupEklenecek', { ad: veri.ad }))}
        onEkle={(veri, ad) => void gonderVe({ tur: 'secenek.duzenle', veri }, t('kontrol.duzen.grubaGidecek', { ad }))}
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
  const t = useUzaktanT();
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
    if (!ad.trim()) return setHata(t('kontrol.duzen.adYazin'));
    if (!kategori) return setHata(t('kontrol.duzen.kategoriSecin'));
    if (k == null || k <= 0) return setHata(t('kontrol.duzen.fiyatYazin'));
    setHata(null);
    onSave(secilen ? { ad: ad.trim(), kategori, fiyat: k, kdv: secilen.oran, gruplar: [], kod: secilen.kod } : { ad: ad.trim(), kategori, fiyat: k, kdv: Number(kdv), gruplar: [] });
  };
  return (
    <Modal
      open={open}
      onClose={onClose}
      title={t('kontrol.duzen.urunEkle')}
      subtitle={altYazi}
      footer={
        <div className="grid w-full grid-cols-2 gap-2 sm:flex sm:justify-end">
          <Button onClick={onClose}>{t('ui.vazgec')}</Button>
          <Button variant="primary" loading={mesgul} onClick={kaydet}>
            {t('kontrol.duzen.kasayaEkle')}
          </Button>
        </div>
      }
    >
      <div className="space-y-3 p-5">
        <Field label={t('kontrol.duzen.urunAdi')}>
          <Input value={ad} onChange={(e) => setAd(e.target.value)} maxLength={80} placeholder={t('kontrol.duzen.urunAdiOrnek')} />
        </Field>
        <Field label={t('kontrol.duzen.kategori')}>
          <Select value={kategori} onChange={(e) => setKategori(e.target.value)}>
            <option value="">{t('kontrol.duzen.secin')}</option>
            {kategoriler.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </Select>
        </Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label={t('kontrol.duzen.fiyat', { simge: paraSimgesi() })}>
            <Input value={fiyat} onChange={(e) => setFiyat(e.target.value)} inputMode="decimal" placeholder="250" />
          </Field>
          {kodlar ? (
            <Field label={t('kontrol.duzen.kdvKoduAlan')}>
              <Select value={secilen?.kod ?? ''} onChange={(e) => setKod(e.target.value)}>
                {kodlar.map((x) => (
                  <option key={x.kod} value={x.kod}>
                    {kodEtiketi(x, t)}
                  </option>
                ))}
              </Select>
            </Field>
          ) : (
            <Field label={t('kontrol.duzen.kdvAlan')}>
              <Select value={kdv} onChange={(e) => setKdv(e.target.value)}>
                {TR_KDV_ORANLARI.uzaktanSecenek.map((r) => (
                  <option key={r} value={String(r)}>{t('kontrol.duzen.oran', { oran: r })}</option>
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
  const t = useUzaktanT();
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
    const r = urunDuzenlemesi(urun, { ad, kategori, fiyat, fiyatL, kdv, ...(istasyonlar ? { istasyon } : {}), ...(kodlar ? { kod } : {}) }, t);
    setAlanHatasi(r.hata);
    if (r.hata) return setHata(null);
    if (!r.veri) return setHata(t('kontrol.duzen.degisiklikYok'));
    setHata(null);
    // Büyük boy eklenip kaldırılınca paneldeki satış adı değişir: gönderilmeden önce söylenir, onay istenir
    const uyari = boyUyarisi(urun, r.veri, ulke, t);
    if (uyari && !(await confirmDialog({ title: t('kontrol.duzen.satisAdiOnay'), body: uyari, confirmLabel: t('kontrol.duzen.yineDeGonder'), tone: 'primary' }))) return;
    onSave(r.veri);
  };
  const alanin = (alan: 'ad' | 'fiyat' | 'fiyatL') => (alanHatasi?.alan === alan ? alanHatasi.metin : null);
  // Kategorinin yeri seçilen kategoriye göre ("Kategorinin yeri (Bar)")
  const katYeri = kategoriler.find((c) => c.id === kategori)?.stationId ?? null;
  const katYeriAdi = katYeri ? (istasyonlar?.find((x) => x.id === katYeri)?.name ?? t('kontrol.duzen.bilinmeyenYer')) : t('kontrol.duzen.hazirlikYok');
  return (
    <Modal open onClose={onClose} title={t('kontrol.duzen.urunuDuzenle')} subtitle={t('kontrol.duzen.yalnizBuKasada', { ad: urun.ad })} footer={<FormAlti formId={formId} bekle={bekle} etiket={t('kontrol.kasayaGonder')} onClose={onClose} />}>
      <form id={formId} onSubmit={(e) => void submit(e)} noValidate className="px-5 py-4 sm:px-6">
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label={t('kontrol.duzen.urunAdi')} required error={alanin('ad')} className="sm:col-span-2">
            <Input value={ad} maxLength={80} onChange={(e) => setAd(e.target.value)} />
          </Field>
          <Field label={t('kontrol.duzen.fiyat', { simge: paraSimgesi() })} required error={alanin('fiyat')}>
            <Input value={fiyat} onChange={(e) => setFiyat(e.target.value)} inputMode="decimal" placeholder="250" />
          </Field>
          <Field label={t('kontrol.duzen.lFiyati', { simge: paraSimgesi() })} hint={t('kontrol.duzen.bossaTekBoy')} error={alanin('fiyatL')}>
            <Input value={fiyatL} onChange={(e) => setFiyatL(e.target.value)} inputMode="decimal" placeholder={t('kontrol.duzen.tekBoy')} />
          </Field>
          <Field label={t('kontrol.duzen.kategori')}>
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
            <Field label={t('kontrol.duzen.kdvKoduAlan')} hint={t('kontrol.duzen.fiyataDahil')}>
              <Select
                value={kod}
                onChange={(e) => {
                  setKod(e.target.value);
                  setKdv(kodlar.find((x) => x.kod === e.target.value)?.oran ?? urun.kdv);
                }}
              >
                {!ilkKod && <option value="">{t('kontrol.duzen.oran', { oran: urun.kdv })}</option>}
                {kodlar.map((x) => (
                  <option key={x.kod} value={x.kod}>
                    {kodEtiketi(x, t)}
                  </option>
                ))}
              </Select>
            </Field>
          ) : (
            <Field label={t('kontrol.duzen.kdvAlan')} hint={t('kontrol.duzen.fiyataDahil')}>
              <Select value={String(kdv)} onChange={(e) => setKdv(Number(e.target.value))}>
                {!TR_KDV_ORANLARI.uzaktan.includes(urun.kdv) && <option value={String(urun.kdv)}>{t('kontrol.duzen.oran', { oran: urun.kdv })}</option>}
                {TR_KDV_ORANLARI.uzaktanSecenek.map((r) => (
                  <option key={r} value={String(r)}>{t('kontrol.duzen.oran', { oran: r })}</option>
                ))}
              </Select>
            </Field>
          )}
          {istasyonlar && (
            <Field label={t('kontrol.duzen.fisYeri')} hint={t('kontrol.duzen.istasyon')} className="sm:col-span-2">
              <Select value={istasyon} onChange={(e) => setIstasyon(e.target.value)}>
                <option value="">{t('kontrol.duzen.kategorininYeri', { yer: katYeriAdi })}</option>
                {urun.istasyonId && !istasyonlar.some((x) => x.id === urun.istasyonId) && <option value={urun.istasyonId}>{t('kontrol.duzen.bilinmeyenYerB')}</option>}
                {istasyonlar.map((x) => (
                  <option key={x.id} value={x.id}>
                    {x.name}
                  </option>
                ))}
              </Select>
            </Field>
          )}
        </div>
        <p className={cn('mt-4', NOT)}>{t('kontrol.duzen.acikAdisyon', { gecis: gecisMetni(cevrimici, hizli, t) })}</p>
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
  const t = useUzaktanT();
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
    if (cevrilmis.some((o) => o.fiyat == null || o.fiyat < 0)) return setHata(t('kontrol.duzen.fiyatlariSayi'));
    const temiz = cevrilmis as { ad: string; fiyat: number }[];
    if (yeni) {
      if (!ad.trim()) return setHata(t('kontrol.duzen.grupAdiYazin'));
      if (!temiz.length) return setHata(t('kontrol.duzen.enAzSecenek'));
      setHata(null);
      return onYeni({ ad: ad.trim(), zorunlu: false, ogeler: temiz.map((o, i) => ({ ...o, varsayilan: i === 0 })), urunler: [...secili] });
    }
    if (!grup) return setHata(t('kontrol.duzen.grupSecin'));
    if (!temiz.length && !secili.size) return setHata(t('kontrol.duzen.secenekYaDaUrun'));
    setHata(null);
    onEkle({ grup, ogeler: temiz, urunler: [...secili] }, gruplar.find((g) => g.id === grup)?.name ?? t('kontrol.duzen.secilen'));
  };
  return (
    <Modal
      open={open}
      onClose={onClose}
      size="lg"
      title={yeni ? t('kontrol.duzen.grupEkle') : t('kontrol.duzen.grubaEkle')}
      subtitle={yeni ? t('kontrol.duzen.grupAlt') : t('kontrol.duzen.grubaAlt')}
      footer={
        <div className="grid w-full grid-cols-2 gap-2 sm:flex sm:justify-end">
          <Button onClick={onClose}>{t('ui.vazgec')}</Button>
          <Button variant="primary" loading={mesgul} onClick={kaydet}>
            {t('kontrol.kasayaGonder')}
          </Button>
        </div>
      }
    >
      <div className="space-y-4 p-5">
        {yeni ? (
          <Field label={t('kontrol.duzen.grupAdi')}>
            <Input value={ad} onChange={(e) => setAd(e.target.value)} maxLength={40} placeholder={t('kontrol.duzen.grupAdiOrnek')} />
          </Field>
        ) : (
          <Field label={t('kontrol.duzen.grup')}>
            <Select value={grup} onChange={(e) => setGrup(e.target.value)}>
              <option value="">{t('kontrol.duzen.secin')}</option>
              {gruplar.map((g) => (
                <option key={g.id} value={g.id}>
                  {g.name}
                </option>
              ))}
            </Select>
          </Field>
        )}
        <fieldset className="space-y-2">
          <legend className="mb-1 text-sm font-medium text-ink">{t('kontrol.duzen.seceneklerAlan', { simge: paraSimgesi() })}</legend>
          {ogeler.map((o, i) => (
            <div key={i} className="flex gap-2">
              <Input aria-label={t('kontrol.duzen.secenekAdi', { n: i + 1 })} value={o.ad} onChange={(e) => setOgeler((l) => l.map((x, j) => (j === i ? { ...x, ad: e.target.value } : x)))} maxLength={40} placeholder={i === 0 && yeni ? t('kontrol.duzen.ornekKlasik') : t('kontrol.duzen.ornekSpanish')} className="min-w-0 flex-1" />
              <Input aria-label={t('kontrol.duzen.secenekFiyati', { n: i + 1 })} value={o.fiyat} onChange={(e) => setOgeler((l) => l.map((x, j) => (j === i ? { ...x, fiyat: e.target.value } : x)))} inputMode="decimal" placeholder="0" className="w-24" />
              <Button variant="ghost" aria-label={t('kontrol.duzen.secenekSil', { n: i + 1 })} icon={<Trash2 className="size-4" />} disabled={ogeler.length === 1} onClick={() => setOgeler((l) => l.filter((_, j) => j !== i))} />
            </div>
          ))}
          <Button size="sm" variant="ghost" icon={<Plus className="size-4" />} disabled={ogeler.length >= 30} onClick={() => setOgeler((l) => [...l, { ad: '', fiyat: '' }])}>
            {t('kontrol.duzen.secenekEkle')}
          </Button>
        </fieldset>
        <fieldset>
          <legend className="mb-1 text-sm font-medium text-ink">{t('kontrol.duzen.baglanacak', { n: secili.size })}</legend>
          <SearchInput value={q} onChange={setQ} label={t('kontrol.duzen.urunAra')} placeholder={t('kontrol.duzen.urunAra')} wrapperClassName="mb-2" />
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
