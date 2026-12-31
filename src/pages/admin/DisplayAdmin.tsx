import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Check, ExternalLink, ImagePlus, ImageUp, MonitorPlay, Plus, QrCode as QrCodeIcon, RotateCcw, Save, Trash2, X } from 'lucide-react';
import { type ReactNode, useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { cevir, type Dil, type DilAnahtari } from '@shared/dil';
import { bosTesekkur, gorunenAltYazi, ilkKarsilama } from '@shared/musteri-ekrani';
import { MUSTERI_GORSEL_MAX } from '@shared/musteri-gorselleri';
import { fisDili } from '@shared/profil';
import { CUSTOMER_DISPLAY_THEMES, type CustomerDisplaySettings, type CustomerDisplayTheme, type DisplayConfigDTO, type DisplayStateDTO } from '@shared/types';
import { Badge, Card, CODE, PageHeader, Segmented, SetupNotes } from '@/components/admin/ui';
import { CustomerDisplayView, DISPLAY_DEFAULTS } from '@/components/display/CustomerDisplayView';
import { QrCode } from '@/components/QrCode';
import { Button, buttonClass, IconButton } from '@/components/ui/Button';
import { Field, Input, Toggle } from '@/components/ui/Field';
import { useTabletKoku } from '@/lib/ag-adresi';
import { errorMessage, get, put } from '@/lib/api';
import { useBoot } from '@/lib/boot';
import { useKapi } from '@/lib/profilKapisi';
import { cn } from '@/lib/cn';
import { appUrl } from '@/lib/demo';
import { useDilDegeri, useT, t, parcala } from '@/lib/dil';
import { useMagazaT } from '@/lib/magaza-dili';
import { sunucuMetni } from '@/lib/sunucu-metni';
import { musteriEkraniYolu } from '@/lib/display';
import { useTick } from '@/lib/hooks';
import { type LogoDurumu, logoyuHazirla, useIsletmeLogosu } from '@/lib/isletmeLogosu';
import { GorselHatasi, musteriGorseliHazirla, useMusteriGorselListesi } from '@/lib/musteriGorselleri';
import { toast } from '@/lib/toast';
import { useUnsavedGuard } from '@/lib/unsavedGuard';

const THEMES: Record<CustomerDisplayTheme, { label: string; hint: string; swatch: string; ink: string }> = {
  gece: { get label() { return t('musteriEkraniAyar.tema.gece'); }, get hint() { return t('musteriEkraniAyar.tema.geceIpucu'); }, swatch: 'radial-gradient(60% 50% at 50% 0%, rgb(255 90 31 / 0.3), #050607 75%)', ink: '#eef0ec' },
  porselen: { get label() { return t('musteriEkraniAyar.tema.acik'); }, get hint() { return t('musteriEkraniAyar.tema.acikIpucu'); }, swatch: '#fafaf7', ink: '#0d1012' },
  yesil: { get label() { return t('musteriEkraniAyar.tema.yesil'); }, get hint() { return t('musteriEkraniAyar.tema.yesilIpucu'); }, swatch: 'radial-gradient(130% 95% at 18% 0%, #1d6d56 0%, #155240 46%, #0c3b2d 100%)', ink: '#fbf6f1' },
};

type Preview = 'karsilama' | 'siparis' | 'tesekkur';
const BOS_EKRAN: DisplayStateDTO = { kind: 'idle', at: 0 };
/**
 * Önizlemenin örnekleri (`dil`: şubenin dili; müşterinin göreceği ekranın birebir küçüğü): karşılama, sipariş, teşekkür.
 * Mağaza şubesinde (KP-12) masa ve kahve yerine tezgâh satışı; siteye bağlı olmayan kafede L'Affogato'nun ürünü yerine
 * herkesin kahvesi (0.97.0)
 */
function ornekler(dil: Dil, magaza: boolean, siteBagli: boolean): Record<Preview, DisplayStateDTO> {
  const m = (k: DilAnahtari) => cevir(dil, k);
  return {
    karsilama: BOS_EKRAN,
    siparis: {
      kind: 'order',
      at: 0,
      label: magaza ? m('musteriEkraniAyar.ornek.tezgah') : m('musteriEkraniAyar.ornek.masa'),
      lines: magaza
        ? [
            { name: m('musteriEkraniAyar.ornek.yastik'), size: null, qty: 2, options: '', total: 49000 },
            { name: m('musteriEkraniAyar.ornek.nevresim'), size: null, qty: 1, options: '', total: 28000 },
            { name: m('musteriEkraniAyar.ornek.hediyePaketi'), size: null, qty: 1, options: '', total: 26000 },
          ]
        : [
            { name: 'Latte', size: m('musteriEkraniAyar.ornek.buyuk'), qty: 2, options: m('musteriEkraniAyar.ornek.yulaf'), total: 49000 },
            { name: siteBagli ? "L'Affogato" : m('musteriEkraniAyar.ornek.filtreKahve'), size: null, qty: 1, options: '', total: 28000 },
            { name: 'San Sebastian', size: null, qty: 1, options: '', total: 26000 },
          ],
      discount: 0,
      service: 0,
      total: 103000,
      paid: 0,
      due: 103000,
    },
    tesekkur: { kind: 'thanks', at: 0, total: 103000, call: 'No 34' },
  };
}

/**
 * 1280×720'lik ekranı kabın genişliğine ölçekleyen çerçeve: önizleme gerçek ekranın birebir küçüğüdür. Ekran ince bir
 * kasanın içinde (açık gri çerçeve, saç teli; köşeler eş merkezli: kasa 18, ekran 12): beyaz kartta karanlık bir leke
 * değil, masadaki monitör gibi okunur
 */
function ScaledScreen({ children }: { children: ReactNode }) {
  const box = useRef<HTMLDivElement>(null);
  const [scale, setScale] = useState(0.5);
  useLayoutEffect(() => {
    if (!box.current) return;
    const ro = new ResizeObserver(([e]) => setScale(e.contentRect.width / 1280));
    ro.observe(box.current);
    return () => ro.disconnect();
  }, []);
  return (
    <div className="rounded-[var(--r-card)] bg-[var(--admin-surface-2)] p-1.5 ring-1 ring-inset ring-[var(--admin-border)]">
      <div ref={box} className="relative aspect-video w-full overflow-hidden rounded-[var(--r-tile)] bg-[var(--admin-panel)] shadow-[var(--shadow-control)]">
        <div className="absolute left-0 top-0 h-[720px] w-[1280px] origin-top-left" style={{ transform: `scale(${scale})` }} aria-hidden="true" inert>
          {children}
        </div>
      </div>
    </div>
  );
}

/**
 * Ekran görselleri (sahibin isteği, 7 Ara 2026; shared/musteri-gorselleri.ts): eklenen görsel boştaki ekranda karşılama
 * yerine tam ekran görünür, birden çoksa 10 sn'de bir döner. Ekleme ve kaldırma hemen kaydedilir (Kaydet'i beklemez):
 * görsel ayar taslağının parçası değildir. Sağ alttaki Asil Pos imzası görselin üstünde kalır
 */
function ImagesCard({ ids, thumbs, onChange }: { ids: string[] | undefined; thumbs: { id: string; url: string }[]; onChange: () => Promise<unknown> }) {
  const t = useT();
  const dil = useDilDegeri();
  const [busy, setBusy] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  // Sunucuya giden liste kayıtlı kimliklerden kurulur, inen küçük resimlerden değil: liste yüklenmeden ya da bir küçük
  // resim inmeden yapılan ekleme/kaldırma kayıtlı görseli sessizce silmesin (bağımsız inceleme, #304)
  const saved = ids ?? [];
  const loading = ids === undefined;
  const full = saved.length >= MUSTERI_GORSEL_MAX;
  const write = async (list: string[], done: string) => {
    setBusy(true);
    try {
      await put('/admin/display-images', { gorseller: list });
      await onChange();
      toast.ok(done);
    } catch (e) {
      toast.err(e instanceof GorselHatasi ? sunucuMetni(dil, e.message) : errorMessage(e));
    } finally {
      setBusy(false);
    }
  };
  const add = async (files: FileList | null) => {
    if (!files?.length) return;
    if (loading) return;
    const room = MUSTERI_GORSEL_MAX - saved.length;
    const picked = Array.from(files).slice(0, room);
    setBusy(true);
    let prepared: string[];
    try {
      prepared = await Promise.all(picked.map((f) => musteriGorseliHazirla(f)));
    } catch (e) {
      setBusy(false);
      toast.err(e instanceof GorselHatasi ? sunucuMetni(dil, e.message) : errorMessage(e));
      return;
    }
    // uyari-kodsuz: form
    if (files.length > room) toast.err(t('musteriEkraniAyar.gorsel.fazla', { MUSTERI_GORSEL_MAX, room }));
    await write([...saved, ...prepared], t('musteriEkraniAyar.gorsel.eklendi'));
  };
  return (
    <Card
      title={t('musteriEkraniAyar.gorsel.baslik')}
      subtitle={t('musteriEkraniAyar.gorsel.aciklama')}
      actions={
        <Badge>
          <span className="tabular-nums">
            {saved.length} / {MUSTERI_GORSEL_MAX}
          </span>
          <span className="sr-only">{' '}{t('musteriEkraniAyar.gorsel.sayac')}</span>
        </Badge>
      }
    >
      {saved.length > 0 && (
        <ol className="mb-3 grid grid-cols-2 gap-2 sm:grid-cols-3">
          {saved.map((id, i) => {
            const url = thumbs.find((g) => g.id === id)?.url;
            return (
              <li key={id} className="relative overflow-hidden rounded-[var(--r-tile)] border border-[var(--admin-border)] bg-black">
                {url ? (
                  <img src={url} alt={t('musteriEkraniAyar.gorsel.ad', { i: i + 1 })} className="aspect-video w-full object-contain" draggable={false} />
                ) : (
                  <div role="img" aria-label={t('musteriEkraniAyar.gorsel.yukleniyor', { i: i + 1 })} className="aspect-video w-full animate-pulse bg-[var(--admin-surface-2)]" />
                )}
                <span aria-hidden="true" className="absolute left-1.5 top-1.5 grid size-6 place-items-center rounded-md bg-[var(--admin-surface)] text-xs font-semibold tabular-nums text-[var(--admin-text-soft)]">
                  {i + 1}
                </span>
                <span className="absolute right-1 top-1">
                  <IconButton
                    label={t('musteriEkraniAyar.gorsel.kaldir', { i: i + 1 })}
                    size="sm"
                    disabled={busy}
                    className="bg-[var(--admin-surface)]"
                    onClick={() => void write(saved.filter((x) => x !== id), t('musteriEkraniAyar.gorsel.kaldirildi'))}
                  >
                    <X className="size-4" />
                  </IconButton>
                </span>
              </li>
            );
          })}
        </ol>
      )}
      <input
        ref={input}
        type="file"
        accept="image/jpeg,image/png,image/webp"
        multiple
        className="sr-only"
        tabIndex={-1}
        aria-hidden="true"
        onChange={(e) => {
          void add(e.currentTarget.files);
          e.currentTarget.value = '';
        }}
      />
      <Button icon={<ImagePlus className="size-4" />} loading={busy} disabled={full || loading} onClick={() => input.current?.click()}>
        {full ? t('musteriEkraniAyar.gorsel.enCok', { MUSTERI_GORSEL_MAX }) : t('musteriEkraniAyar.gorsel.ekle')}
      </Button>
      <p className="mt-2 text-xs text-[var(--admin-text-mute)]">{t('musteriEkraniAyar.gorsel.not')}. {t('musteriEkrani.asilpos.gorselNotu')}</p>
    </Card>
  );
}

/** Logo iki temanın da zemininde görülür (yeşil tema seçiliyse sayfanın büyük önizlemesi onu gösterir) */
const LOGO_ONIZLEME: readonly [CustomerDisplayTheme, DilAnahtari][] = [
  ['porselen', 'musteriEkraniAyar.logo.acikta'],
  ['gece', 'musteriEkraniAyar.logo.gecede'],
];

/**
 * İşletme logosu (sahibin isteği, 29 Kas 2026; shared/isletme-logosu.ts): yükleme, değiştirme ve kaldırma görseller gibi
 * hemen kaydedilir (Kaydet'i beklemez). Logo varken müşterinin göreceği karşılama açık ve gece temasında küçük önizlenir;
 * logo açılamıyorsa bunu söyler (ekranda bugünkü çizim kalır)
 */
function LogoCard({ id, loading, logo, siteBagli, gorselVar, onizle, onChange }: { id: string | undefined; loading: boolean; logo: LogoDurumu; siteBagli: boolean; gorselVar: boolean; onizle: (tema: CustomerDisplayTheme) => ReactNode; onChange: () => Promise<unknown> }) {
  const t = useT();
  const dil = useDilDegeri();
  // Çağrı ekranı olmayan şubede (mağaza) metin onu anmaz
  const cagri = useKapi('cagri');
  const [busy, setBusy] = useState<'yukle' | 'kaldir' | null>(null);
  const input = useRef<HTMLInputElement>(null);
  const write = async (file: File | null) => {
    setBusy(file ? 'yukle' : 'kaldir');
    try {
      const gorsel = file && (await logoyuHazirla(file));
      await put<{ isletmeLogosu: string | null }>('/admin/business-logo', { gorsel });
      await onChange();
      toast.ok(t(file ? 'musteriEkraniAyar.logo.yuklendi' : 'musteriEkraniAyar.logo.kaldirildi'));
    } catch (e) {
      toast.err(e instanceof GorselHatasi ? sunucuMetni(dil, e.message) : errorMessage(e));
    } finally {
      setBusy(null);
    }
  };
  return (
    <Card title={t('musteriEkraniAyar.logo.baslik')} subtitle={t(cagri ? 'musteriEkraniAyar.logo.aciklama' : 'musteriEkraniAyar.logo.aciklamaMagaza')}>
      {id && logo && (
        <div className="mb-3 grid gap-3 sm:grid-cols-2">
          {LOGO_ONIZLEME.map(([tema, ad]) => (
            <figure key={tema} data-logo-onizleme={tema} className="min-w-0">
              <ScaledScreen>{onizle(tema)}</ScaledScreen>
              <figcaption className="mt-1.5 text-xs text-[var(--admin-text-soft)]">{t(ad)}</figcaption>
            </figure>
          ))}
        </div>
      )}
      {id && !logo && (
        <p role="status" className="mb-3 text-sm text-[var(--admin-danger-ink)]">
          {t('musteriEkraniAyar.logo.acilamadi')}
        </p>
      )}
      <input
        ref={input}
        type="file"
        accept="image/jpeg,image/png,image/webp"
        data-logo-dosyasi=""
        className="sr-only"
        tabIndex={-1}
        aria-hidden="true"
        onChange={(e) => {
          const file = e.currentTarget.files?.[0];
          if (file) void write(file);
          e.currentTarget.value = '';
        }}
      />
      <div className="flex flex-wrap gap-2">
        <Button icon={<ImageUp className="size-4" />} loading={busy === 'yukle'} disabled={loading || busy === 'kaldir'} onClick={() => input.current?.click()}>
          {t(id ? 'musteriEkraniAyar.logo.degistir' : 'musteriEkraniAyar.logo.yukle')}
        </Button>
        {id && (
          <Button variant="dangerGhost" icon={<Trash2 className="size-4" />} loading={busy === 'kaldir'} disabled={busy === 'yukle'} onClick={() => void write(null)}>
            {t('musteriEkraniAyar.logo.kaldir')}
          </Button>
        )}
      </div>
      <div className="mt-2 space-y-1 text-xs text-[var(--admin-text-mute)]">
        <p>{t(siteBagli ? 'musteriEkraniAyar.logo.yerSite' : 'musteriEkraniAyar.logo.yer')}.</p>
        <p>{t('musteriEkraniAyar.logo.not')}.</p>
        {gorselVar && <p>{t('musteriEkraniAyar.logo.gorselNotu')}.</p>}
      </div>
    </Card>
  );
}

/**
 * Yönetim › Müşteri ekranı: iki ekranlı kasanın müşteriye dönük ekranı. Tema, karşılama ve teşekkür metni, dönen
 * duyurular, karekod ve saat; sağda gerçek ekranın canlı önizlemesi (karşılama, sipariş, teşekkür). Kayıt bütün
 * ayarı yazar, ekran yarım dakika içinde yeni görünüme geçer.
 */
export default function DisplayAdmin() {
  const boot = useBoot();
  // Mağaza şubesinde (KP-12) seçenek grubu yok, önizleme siparişi tezgâh satışı
  const secenekAcik = useKapi('secenek');
  const kafe = useKapi('masa');
  const qc = useQueryClient();
  // Siteye bağlı olmayan kasada AsilPOS karşılaması çizilir; kafenin sloganı (eski varsayılan) formda da yazmaz
  const siteBagli = !!boot.integrations.laffogatoUrl;
  // Müşterinin gördüğü ekranın dili
  const subeDili = fisDili(boot.profil);
  const kayitli = (): CustomerDisplaySettings => {
    const c = { ...DISPLAY_DEFAULTS, ...boot.settings.customerDisplay };
    return { ...c, welcomeSubtitle: gorunenAltYazi(c.welcomeSubtitle, siteBagli) };
  };
  const saved = kayitli();
  const [draft, setDraft] = useState<CustomerDisplaySettings>(saved);
  const [preview, setPreview] = useState<Preview>('karsilama');
  const [newMessage, setNewMessage] = useState('');
  const [saving, setSaving] = useState(false);
  const [tried, setTried] = useState(false);
  const now = useTick(30_000);
  const t = useMagazaT();
  const dil = useDilDegeri();
  // Önizlemenin örnek siparişi ve tema karosunun yazısı şubenin dilinde; Türkçe ekranda Türkçe kalır
  const ornekDili = dil === 'tr' ? 'tr' : subeDili;
  // Ekran görselleri ekranın okuduğu ayardan (kimlikler); görsel bir kez iner
  const displayConfig = useQuery({ queryKey: ['display-config'], queryFn: () => get<DisplayConfigDTO>('/public/display-config') });
  const images = useMusteriGorselListesi(displayConfig.data?.images);
  const logoKimligi = displayConfig.data?.isletmeLogosu;
  const yuklenenLogo = useIsletmeLogosu(logoKimligi);
  const dirty = JSON.stringify(draft) !== JSON.stringify(saved);
  useUnsavedGuard(dirty);
  // Başka bir cihaz kaydederse (canlı ayar olayı) ve burada değişiklik yoksa taslak yenilenir
  const savedKey = JSON.stringify(boot.settings.customerDisplay);
  useEffect(() => {
    if (!dirty) setDraft(kayitli());
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [savedKey]);

  const set = <K extends keyof CustomerDisplaySettings>(k: K, v: CustomerDisplaySettings[K]) => setDraft((d) => ({ ...d, [k]: v }));
  // İşaret alanı yalnız kapalıyken yazılır (shared/types.ts): açılınca alan taslaktan düşer
  const isaretiYaz = (d: CustomerDisplaySettings, acik: boolean): CustomerDisplaySettings => {
    const { welcomeMark: _, ...geri } = d;
    return acik ? geri : { ...geri, welcomeMark: false };
  };
  // "AsilPOS karşılamasına dön": başlık, alt satır, teşekkür ve tema şubenin dilindeki ilk hâline, işaret açık. Yalnız
  // taslağa yazar (Kaydet ile geçer); görsellere, duyurulara ve karekoda dokunmaz
  const asilposaDon = () => {
    setDraft((d) => isaretiYaz({ ...d, ...ilkKarsilama(boot.profil) }, true));
    setPreview('karsilama');
  };
  // Sınır kesilerek değil hatayla: yapıştırılan uzun bağlantı 300'de kesilse geçerli görünen bozuk bir adres kaydedilirdi
  const qrTrim = draft.qrUrl.trim();
  const qrError = !qrTrim ? null : qrTrim.length > 300 ? t('musteriEkraniAyar.qr.uzun') : !/^https?:\/\/\S+$/.test(qrTrim) ? t('musteriEkraniAyar.qr.bicim') : null;
  // Önizleme geçersiz adresi çizmez (kaydedilemeyecek karekod gösterilmesin)
  const shown = { ...draft, thanksTitle: draft.thanksTitle.trim() || bosTesekkur(boot.profil), ...(qrError ? { qrUrl: '' } : {}) };
  const screenUrl = appUrl('/musteri-ekrani?ekran=kasa');
  const addMessage = () => {
    const m = newMessage.trim();
    if (!m || draft.messages.length >= 6) return;
    set('messages', [...draft.messages, m.slice(0, 90)]);
    setNewMessage('');
  };
  const save = async () => {
    if (qrError) {
      setTried(true);
      return;
    }
    setSaving(true);
    const sent = draft;
    try {
      const body: CustomerDisplaySettings = {
        ...draft,
        welcomeTitle: draft.welcomeTitle.trim(),
        welcomeSubtitle: draft.welcomeSubtitle.trim(),
        thanksTitle: draft.thanksTitle.trim(),
        qrUrl: draft.qrUrl.trim(),
        qrLabel: draft.qrLabel.trim(),
        messages: draft.messages.map((m) => m.trim()).filter(Boolean),
      };
      await put('/admin/settings', { customerDisplay: body });
      // Taslak kaydedilen (kırpılmış) biçimi alır: baştaki ya da sondaki boşluk "kaydedilmemiş" diye kalmasın; kayıt
      // sürerken yazılan değişiklik korunur
      setDraft((cur) => (cur === sent ? body : cur));
      await Promise.all([
        qc.invalidateQueries({ queryKey: ['bootstrap'] }),
        qc.invalidateQueries({ queryKey: ['display-config'] }),
        qc.invalidateQueries({ queryKey: ['admin', 'settings'] }),
      ]);
      toast.ok(t('musteriEkraniAyar.kaydedildi'));
    } catch (e) {
      toast.err(errorMessage(e));
    } finally {
      setSaving(false);
    }
  };
  // Tablete yazılacak adres: kasa bilgisayarında localhost değil, ağdaki adres (ağ yoksa bu ekranınki: ikinci monitörde
  // açılır, tablet için nedeni altında yazar)
  const tabletKoku = useTabletKoku();
  const origin = tabletKoku ?? window.location.origin;
  // Telefonda bildirim (kaydedilemedi) yapışkan şeridin üstünde durur: boyu html'de --action-bar-h (lib/toast.tsx;
  // Roller ve adisyondaki gibi). Şerit sökülünce silinir
  const measureActionBar = useCallback((el: HTMLDivElement | null) => {
    if (!el || typeof ResizeObserver === 'undefined') return;
    const root = document.documentElement;
    const ro = new ResizeObserver(() => root.style.setProperty('--action-bar-h', `${Math.ceil(el.getBoundingClientRect().height)}px`));
    ro.observe(el);
    return () => {
      ro.disconnect();
      root.style.removeProperty('--action-bar-h');
    };
  }, []);

  return (
    <>
      <PageHeader
        title={t('yonetim.bolum.musteriEkrani.ad')}
        description={t('musteriEkraniAyar.aciklama')}
        actions={
          <>
            <a href={screenUrl} target="_blank" rel="noreferrer" className={buttonClass('secondary', 'md')}>
              <ExternalLink className="size-4" aria-hidden="true" />
              {t('musteriEkraniAyar.ekraniAc')}
            </a>
            <Button variant="primary" icon={<Save className="size-4" />} loading={saving} disabled={!dirty} onClick={() => void save()}>
              {t('ayarlar.kaydet')}
            </Button>
          </>
        }
      />
      <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_minmax(0,1.2fr)]">
        {/* Önizleme tablette ve telefonda formun önünde: tema ya da metin değişince sonucu iki ekran aşağıda aramak
            gerekmez. Sayfada da önce gelir (görsel sıra ile odak ve okuma sırası aynı; `order` yalnız görüntüyü taşırdı);
            geniş ekranda açık yerleşimle sağ sütunda, kayarken yerinde */}
        <div className="min-w-0 xl:sticky xl:top-4 xl:col-start-2 xl:row-start-1 xl:self-start">
          <Card title={t('musteriEkraniAyar.onizleme')} subtitle={t('musteriEkraniAyar.onizlemeAlt')}>
            {/* Durum seçimi kartın içinde: başlık şeridinde telefonda başlığı tek kelimelik sütuna sıkıştırıyordu */}
            <Segmented<Preview>
              label={t('musteriEkraniAyar.onizlemeDurumu')}
              value={preview}
              onChange={setPreview}
              className="mb-3 max-sm:flex max-sm:w-full max-sm:[&>button]:flex-1"
              options={[
                { value: 'karsilama', label: t('musteriEkraniAyar.durum.karsilama') },
                { value: 'siparis', label: t('musteriEkraniAyar.durum.siparis') },
                { value: 'tesekkur', label: t('musteriEkraniAyar.durum.tesekkur') },
              ]}
            />
            <ScaledScreen>
              <CustomerDisplayView state={ornekler(ornekDili, !kafe, siteBagli)[preview]} config={shown} businessName={boot.settings.businessName} now={now} yuklenenLogo={yuklenenLogo} logo={!!boot.integrations.laffogatoUrl} images={images.map((g) => g.url)} dil={subeDili} />
            </ScaledScreen>
            <p className="mt-2 text-xs text-[var(--admin-text-mute)]">{t('musteriEkrani.asilpos.kalici')}</p>
          </Card>
        </div>

        <div className="min-w-0 space-y-4 xl:col-start-1 xl:row-start-1">
          <Card title={t('musteriEkraniAyar.gorunum')} subtitle={t('musteriEkraniAyar.gorunumAlt')}>
            {/* Tema karosu: üstte temanın örneği, altta adı ve radyo işareti (seçili mürekkep dairede tik, öteki boş halka);
                telefonda üç iri karo alt alta iki ekran boyu tutmasın diye yatay satır, örnek solda */}
            <div role="radiogroup" aria-label={t('musteriEkraniAyar.tema')} className="grid gap-2 sm:grid-cols-3 sm:gap-3">
              {CUSTOMER_DISPLAY_THEMES.map((tema) => {
                const on = draft.theme === tema;
                // Yeşil tema kafenin marka yüzeyidir; öbür işletmede yalnız rengiyle anlatılır
                const sade = tema === 'yesil' && !siteBagli;
                return (
                  <button
                    key={tema}
                    type="button"
                    role="radio"
                    aria-checked={on}
                    onClick={() => set('theme', tema)}
                    className={cn(
                      'flex overflow-hidden rounded-[var(--r-tile)] border bg-[var(--admin-surface)] text-left transition-[border-color,box-shadow] duration-150 sm:flex-col',
                      on ? 'k-picked' : 'border-[var(--admin-border)] hover:border-[var(--admin-border-field)] hover:shadow-[var(--shadow-control)]',
                    )}
                  >
                    {/* Örnek yazı süs: seçeneğin adı temanın adıdır */}
                    <span
                      aria-hidden="true"
                      className="grid shrink-0 place-items-center border-[var(--admin-border)] max-sm:min-h-16 max-sm:w-28 max-sm:border-r sm:h-20 sm:border-b"
                      style={{ background: THEMES[tema].swatch, color: THEMES[tema].ink }}
                    >
                      <span className="font-headline text-[13px] font-extrabold tracking-[-0.03em] sm:text-[15px]">{cevir(ornekDili, 'musteriEkrani.hosGeldiniz')}</span>
                    </span>
                    {/* Telefonda daire satırın sağında ortada; geniş ekranda adın hizasında köşede (açıklama karonun bütün
                        genişliğini kullanır, dar karoda üç satıra kırılmaz) */}
                    <span className="relative flex min-w-0 flex-1 items-center gap-2 px-3 py-2.5 sm:block">
                      <span className="min-w-0 flex-1">
                        <span className="block text-sm font-semibold text-[var(--admin-text)] sm:pr-7">{sade ? t('musteriEkrani.asilpos.temaYesil') : THEMES[tema].label}</span>
                        <span className="block text-xs text-[var(--admin-text-mute)]">{sade ? t('musteriEkrani.asilpos.temaYesilIpucu') : THEMES[tema].hint}</span>
                      </span>
                      {/* Seçili tema yalnız kenarla değil, işaretle de ayrılır (radyo düğmesinin dairesi) */}
                      <span
                        aria-hidden="true"
                        className={cn(
                          'grid size-5 shrink-0 place-items-center rounded-full transition-colors duration-150 sm:absolute sm:right-3 sm:top-2.5',
                          on ? 'bg-[var(--admin-ink-fill)] text-[var(--admin-on-ink)]' : 'border-[1.5px] border-[var(--admin-border-field)] bg-[var(--admin-surface)]',
                        )}
                      >
                        {on && <Check className="size-3.5 stroke-[3]" />}
                      </span>
                    </span>
                  </button>
                );
              })}
            </div>
            <div className="mt-4 space-y-3 border-t border-[var(--admin-divider)] pt-4">
              <Toggle block checked={draft.showClock} onChange={(v) => set('showClock', v)} label={t('musteriEkraniAyar.saat')} hint={t('musteriEkraniAyar.saatIpucu')} />
              {secenekAcik && <Toggle block checked={draft.showOptions} onChange={(v) => set('showOptions', v)} label={t('musteriEkraniAyar.secenekler')} hint={t('musteriEkraniAyar.secenekIpucu')} />}
              {/* Yüklenen logo A'nın yerindeyken anahtarın etkisi yok: kapalı durur ve nedenini söyler */}
              {!siteBagli && <Toggle block disabled={!!logoKimligi} checked={draft.welcomeMark !== false} onChange={(v) => setDraft((d) => isaretiYaz(d, v))} label={t('musteriEkrani.asilpos.isaret')} hint={t(logoKimligi ? 'musteriEkraniAyar.logo.isaretIpucu' : 'musteriEkrani.asilpos.isaretIpucu')} />}
            </div>
          </Card>

          <LogoCard
            id={logoKimligi}
            loading={!displayConfig.data}
            logo={yuklenenLogo}
            siteBagli={siteBagli}
            gorselVar={!!displayConfig.data?.images?.length}
            onizle={(tema) => (
              <CustomerDisplayView state={BOS_EKRAN} config={{ ...shown, theme: tema, messages: [], qrUrl: '' }} businessName={boot.settings.businessName} now={now} yuklenenLogo={yuklenenLogo} logo={siteBagli} dil={subeDili} />
            )}
            onChange={() => qc.invalidateQueries({ queryKey: ['display-config'] })}
          />

          <ImagesCard ids={displayConfig.data?.images} thumbs={images} onChange={() => qc.invalidateQueries({ queryKey: ['display-config'] })} />

          <Card title={t('musteriEkraniAyar.metinler')} subtitle={t('musteriEkraniAyar.metinlerAlt')}>
            <div className="space-y-4">
              <Field label={t('musteriEkraniAyar.karsilamaBasligi')} hint={`${draft.welcomeTitle.length}/60`}>
                <Input value={draft.welcomeTitle} maxLength={60} placeholder={cevir(subeDili, 'musteriEkrani.hosGeldiniz')} onChange={(e) => set('welcomeTitle', e.target.value)} />
              </Field>
              <Field label={t('musteriEkraniAyar.altSatir')} hint={t('musteriEkraniAyar.altSatirIpucu', { welcomeSubtitle: draft.welcomeSubtitle.length })}>
                <Input value={draft.welcomeSubtitle} maxLength={90} placeholder={siteBagli ? 'Drink it. Eat the cup.' : undefined} onChange={(e) => set('welcomeSubtitle', e.target.value)} />
              </Field>
              <Field label={t('musteriEkraniAyar.tesekkurBasligi')} hint={`${draft.thanksTitle.length}/60`}>
                <Input value={draft.thanksTitle} maxLength={60} placeholder={bosTesekkur(boot.profil)} onChange={(e) => set('thanksTitle', e.target.value)} />
              </Field>
              {!siteBagli && (
                <div className="border-t border-[var(--admin-divider)] pt-4">
                  <Button icon={<RotateCcw className="size-4" />} onClick={asilposaDon}>
                    {t('musteriEkrani.asilpos.don')}
                  </Button>
                  <p className="mt-2 text-xs text-[var(--admin-text-mute)]">
                    {t('musteriEkrani.asilpos.donNotu')}
                    {!!displayConfig.data?.images?.length && ` ${t('musteriEkrani.asilpos.donGorsel')}`}
                    {logoKimligi && ` ${t('musteriEkraniAyar.logo.donNotu')}`}
                  </p>
                </div>
              )}
            </div>
          </Card>

          <Card
            title={t('musteriEkraniAyar.duyurular')}
            subtitle={t('musteriEkraniAyar.duyurularAlt')}
            // Kaç yer kaldığı başlıkta: altıncı duyuruda alan kapanır, neden kapandığı önceden görünür
            actions={
              <Badge>
                <span className="tabular-nums">{draft.messages.length} / 6</span>
                <span className="sr-only">{' '}{t('musteriEkraniAyar.duyuruSayac')}</span>
              </Badge>
            }
          >
            {draft.messages.length > 0 && (
              // Duyurular dönme sırasıyla numaralı (karo köşesi 12, kartın içinde açık gri)
              <ol className="mb-3 space-y-2">
                {draft.messages.map((m, i) => (
                  <li key={`${i}-${m}`} className="flex min-h-11 items-center gap-3 rounded-[var(--r-tile)] border border-[var(--admin-border)] bg-[var(--admin-surface-2)] py-1 pl-2 pr-1 text-sm">
                    <span aria-hidden="true" className="grid size-7 shrink-0 place-items-center rounded-lg bg-[var(--admin-surface)] text-xs font-semibold tabular-nums text-[var(--admin-text-soft)] ring-1 ring-inset ring-[var(--admin-border)]">
                      {i + 1}
                    </span>
                    <span className="min-w-0 flex-1 truncate text-[var(--admin-text)]">{m}</span>
                    <IconButton label={t('musteriEkraniAyar.duyuruKaldir', { m })} size="sm" onClick={() => set('messages', draft.messages.filter((_, j) => j !== i))}>
                      <X className="size-4" />
                    </IconButton>
                  </li>
                ))}
              </ol>
            )}
            <div className="flex gap-2">
              <Input
                value={newMessage}
                maxLength={90}
                disabled={draft.messages.length >= 6}
                placeholder={draft.messages.length >= 6 ? t('musteriEkraniAyar.duyuruEnCok') : (kafe ? t('musteriEkraniAyar.duyuruOrnek') : t('musteriEkraniAyar.duyuruOrnekMagaza'))}
                aria-label={t('musteriEkraniAyar.yeniDuyuru')}
                onChange={(e) => setNewMessage(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    addMessage();
                  }
                }}
              />
              <Button icon={<Plus className="size-4" />} disabled={!newMessage.trim() || draft.messages.length >= 6} onClick={addMessage}>
                {t('musteriEkraniAyar.ekle')}
              </Button>
            </div>
          </Card>

          <Card title={t('musteriEkraniAyar.qr.baslik')} subtitle={t('musteriEkraniAyar.qr.aciklama')}>
            {/* Alanların yanında ekrana çizilecek karekod (telefonda yukarıdaki önizleme yeter); adres boş ya da hatalıyken
                kesikli boş kutu. Süs: anlamı alanlar taşır */}
            <div className="grid gap-4 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-start sm:gap-5">
              <div className="min-w-0 space-y-4">
                <Field label={t('musteriEkraniAyar.qr.adres')} error={tried ? qrError : null}>
                  <Input value={draft.qrUrl} inputMode="url" placeholder={siteBagli ? 'https://laffogato.net' : dil === 'tr' ? 'https://ornek.com' : 'https://example.com'} onChange={(e) => set('qrUrl', e.target.value)} />
                </Field>
                <Field label={t('musteriEkraniAyar.qr.yazi')} hint={`${draft.qrLabel.length}/60`}>
                  <Input value={draft.qrLabel} maxLength={60} placeholder={siteBagli ? t('musteriEkraniAyar.qr.yaziOrnek') : t('musteriEkrani.asilpos.karekodOrnegi')} onChange={(e) => set('qrLabel', e.target.value)} />
                </Field>
              </div>
              <div aria-hidden="true" className="grid size-32 place-items-center rounded-[var(--r-tile)] bg-[var(--admin-surface-2)] p-2 ring-1 ring-inset ring-[var(--admin-border)] max-sm:hidden sm:mt-6">
                {shown.qrUrl.trim() ? (
                  <QrCode value={shown.qrUrl.trim()} label={t('musteriEkraniAyar.qr.baslik')} className="size-full" />
                ) : (
                  <span className="grid size-full place-items-center rounded-lg border border-dashed border-[var(--admin-border-field)] text-[var(--admin-text-mute)]">
                    <QrCodeIcon className="size-7" />
                  </span>
                )}
              </div>
            </div>
          </Card>
        </div>
      </div>
      {/* Kurulum bir kez okunur: sayfa sonunda, kapalı (öteki yönetim sayfalarındaki gibi) */}
      <div className="mt-4">
        <SetupNotes summary={t('musteriEkraniAyar.kurulum.baslik')}>
          <ol className="list-decimal space-y-1.5 pl-4">
            <li>
              {parcala(t('musteriEkraniAyar.kurulum.adres'), { parca: <span className={CODE}>{origin}{screenUrl}</span> })}
              {tabletKoku === null && <p className="mt-1 text-pretty">{t('musteriEkrani.agYok')}</p>}
            </li>
            <li>{kafe ? t('musteriEkraniAyar.kurulum.yansit') : t('musteriEkraniAyar.kurulum.yansitMagaza')}</li>
            <li>
              {t('musteriEkrani.adminIkinci')} <span className={CODE}>{origin}{appUrl(musteriEkraniYolu('kasa-2'))}</span>
            </li>
          </ol>
          <p className="flex items-start gap-2">
            <MonitorPlay className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
            {t('musteriEkraniAyar.kurulum.not')}
          </p>
        </SetupNotes>
      </div>
      {/* Uzun formda Kaydet başlıkla birlikte yukarıda kalır: değişiklik varken altta yapışkan şerit (Ayarlar'daki gibi) */}
      {dirty && (
        // Kaydet şeridi zeminde yüzen kart (Ayarlar ve Roller'deki gibi: kartların hizasında, köşe 18, hafif kalkık gölge),
        // alttan 12 px yukarıda; kenara taşan negatif pay yok, telefonda kabın 8 px payını aşmaz. Ev çubuğu payını telefonda
        // altındaki sekme çubuğu (AppShell) alır; bildirim şeridin üstünde durur (data-action-bar, boyu --action-bar-h)
        <div data-action-bar="" ref={measureActionBar} className="pointer-events-none sticky bottom-0 z-10 mt-4 pb-3">
          <div className="pointer-events-auto flex items-center gap-3 rounded-[var(--r-card)] border border-[var(--card-line)] bg-[var(--admin-surface)] px-4 py-3 shadow-[var(--shadow-lift)] sm:px-5">
            {/* Telefonda yazı yalnız ekran okuyucuya: iki düğmenin yanında iki satıra kırılır. Sarı nokta: kaydedilmemiş */}
            <span className="flex items-center gap-2 text-[13px] text-[var(--admin-text-soft)] max-sm:sr-only">
              <span aria-hidden="true" className="size-2 shrink-0 rounded-full bg-[var(--admin-warning)]" />
              {t('ayarlar.kaydedilmemis')}
            </span>
            <span className="flex-1" />
            <Button
              disabled={saving}
              onClick={() => {
                setDraft(saved);
                setTried(false);
                setNewMessage('');
              }}
            >
              {t('ayarlar.vazgec')}
            </Button>
            <Button variant="primary" icon={<Save className="size-4" />} loading={saving} onClick={() => void save()}>
              {t('ayarlar.kaydet')}
            </Button>
          </div>
        </div>
      )}
    </>
  );
}
