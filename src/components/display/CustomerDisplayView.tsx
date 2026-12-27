import { Check } from 'lucide-react';
import { type CSSProperties, useEffect, useRef, useState } from 'react';
import { cevir, type Dil, dilEtiketi, VARSAYILAN_DIL } from '@shared/dil';
import { tl, tlParcala } from '@shared/money';
import { LOGO_ZEMINLERI, satirdaAdla, satiraSigar } from '@shared/isletme-logosu';
import { MUSTERI_GORSEL_DONME_MS } from '@shared/musteri-gorselleri';
import { fmtTime } from '@shared/time';
import type { CustomerDisplaySettings, CustomerDisplayTheme, DisplayStateDTO } from '@shared/types';
import { gorunenAltYazi, KAFE_SLOGANI, MAGAZA_TESEKKURU } from '@shared/musteri-ekrani';
import { LafMark } from '@/components/LafMark';
import { AsilPosKarsilama } from './AsilPosKarsilama';
import { KoseImzasi } from './KoseImzasi';
import { type LogoYeri, YuklenenLogo } from './YuklenenLogo';
import { QrCode } from '@/components/QrCode';
import { cn } from '@/lib/cn';
import type { LogoDurumu } from '@/lib/isletmeLogosu';

/**
 * Sunucunun varsayılanıyla aynı (server/lib/settings.ts): ayar gelmeden ya da eski sunucuda ekran yine çizilir. Boş bırakılan
 * karşılama ve teşekkür buradan değil sözlükten, şubenin dilinde (`musteriEkrani.hosGeldiniz`, `musteriEkrani.tesekkurler`)
 */
export const DISPLAY_DEFAULTS: CustomerDisplaySettings = {
  // Varsayılan açık tema (AsilPOS Keel; sahip, 22 Kas 2026)
  theme: 'porselen',
  welcomeTitle: 'Hoş geldiniz',
  welcomeSubtitle: KAFE_SLOGANI,
  thanksTitle: 'Teşekkürler, afiyet olsun',
  messages: [],
  qrUrl: '',
  qrLabel: 'Uygulamayı indirin, damga kazanın',
  showClock: true,
  showOptions: true,
};

/**
 * Ayar daha hiç gelmemişken (ilk açılış, yerelde saklı ayar yok) ekranın ayarı. Siteye bağlı Türkçe kafede varsayılanın
 * kendisi; başka dilde ya da sitesiz kasada kafenin Türkçe metinleri yok (boş bırakılan sözlükten, şubenin dilinde)
 */
export const ilkAyar = (dil: Dil, siteBagli: boolean): CustomerDisplaySettings =>
  siteBagli && dil === VARSAYILAN_DIL
    ? DISPLAY_DEFAULTS
    : { ...DISPLAY_DEFAULTS, welcomeTitle: '', welcomeSubtitle: '', thanksTitle: dil === VARSAYILAN_DIL ? MAGAZA_TESEKKURU.tr : '', qrLabel: '' };

/**
 * Ekranın kendi paleti: uygulamanın temasından bağımsız (yönetimdeki önizleme açık temada da gece çizer). Gece ve açık
 * uygulamanın iki temasının değerlerinde (AsilPOS turuncusu; tests/koyu-tema.test.ts geceyi eşler), ev yeşili kafenin
 * kendi marka yüzeyi (laffogato.net, docs/BRAND.md); tutar paneli her temada ters karttır. Soluk yazılar kendi zemininde
 * 4.5:1'in üstünde. Kart gölgesi yalnız açık temada; koyu zeminde ayrımı çizgi yapar. Karekod kartı her temada beyaz
 * kâğıt, mürekkebi sabit.
 */
const PALETTE: Record<CustomerDisplayTheme, Record<string, string>> = {
  gece: {
    '--d-bg': '#050607',
    // Gece (uygulamanın koyu temasıyla aynı palet): sitenin gece zemini; desen yok, yalnız üstte hafif turuncu hale
    '--d-glow': 'radial-gradient(55% 45% at 50% 0%, rgb(255 90 31 / 0.12), transparent 70%)',
    '--d-surface': '#0d1012',
    '--d-chip': '#212426',
    '--d-line': '#212828',
    '--d-text': '#eef0ec',
    '--d-soft': '#bcbfbc',
    '--d-mute': '#9aa59f',
    '--d-accent': '#ff5a1f',
    '--d-letters': '#fbf6f1',
    '--d-bean': '#ff5a1f',
    // Tutar paneli Keel'in ters kartı: gecede açık kart, mürekkep yazı; turuncu vurgu, üstünde mürekkep
    '--d-panel': '#eef0ec',
    '--d-panel-text': '#0d1012',
    '--d-panel-soft': '#3b423e',
    '--d-mint': '#ff5a1f',
    '--d-on-mint': '#0d1012',
    '--d-rule': '#ff5a1f',
    '--d-card-shadow': 'none',
    '--d-qr-ink': '#211c18',
    '--d-qr-shadow': '0 10px 30px rgb(0 0 0 / 0.18)',
  },
  porselen: {
    // AsilPOS açık: sis beyazı zemin, beyaz kart (saç teli ve yumuşak gölge), mürekkep yazı; tutar paneli mürekkep (ters) kart
    '--d-bg': '#fafaf7',
    '--d-glow': 'radial-gradient(55% 45% at 50% 0%, rgb(255 90 31 / 0.1), transparent 70%)',
    '--d-surface': '#ffffff',
    '--d-chip': '#eef0ec',
    '--d-line': '#e9e9ea',
    '--d-text': '#0d1012',
    '--d-soft': '#3b423e',
    '--d-mute': '#5b6560',
    '--d-accent': '#ff5a1f',
    '--d-letters': '#0d1012',
    '--d-bean': '#ff5a1f',
    '--d-panel': '#0d1012',
    '--d-panel-text': '#ffffff',
    '--d-panel-soft': '#a7b0ab',
    '--d-mint': '#ff5a1f',
    '--d-on-mint': '#0d1012',
    '--d-rule': '#ff5a1f',
    '--d-card-shadow': '0 1px 2px rgb(13 16 18 / 0.04), 0 12px 30px -18px rgb(13 16 18 / 0.18)',
    '--d-qr-ink': '#211c18',
    '--d-qr-shadow': '0 10px 30px rgb(13 16 18 / 0.12)',
  },
  yesil: {
    '--d-bg': '#0c3b2d',
    '--d-glow': 'var(--waves-light) 0 0 / 800px 240px repeat, radial-gradient(130% 95% at 18% 0%, #1d6d56 0%, #155240 46%, #0c3b2d 100%)',
    '--d-surface': 'rgb(255 255 255 / 0.07)',
    '--d-chip': 'rgb(255 255 255 / 0.12)',
    '--d-line': 'rgb(255 255 255 / 0.14)',
    '--d-text': '#fbf6f1',
    '--d-soft': 'rgb(251 246 241 / 0.9)',
    '--d-mute': 'rgb(251 246 241 / 0.86)',
    '--d-accent': '#e8c877',
    '--d-letters': '#fbf6f1',
    '--d-bean': '#e8c877',
    '--d-panel': '#fbf8f4',
    '--d-panel-text': '#211c18',
    '--d-panel-soft': '#564d46',
    '--d-mint': '#e8c877',
    '--d-on-mint': '#2e2113',
    '--d-rule': 'linear-gradient(to right, #d3e2d9 0 33.33%, #fbf8f4 33.33% 66.66%, #f6e9ec 66.66% 100%)',
    '--d-card-shadow': 'none',
    '--d-qr-ink': '#211c18',
    '--d-qr-shadow': '0 10px 30px rgb(0 0 0 / 0.18)',
  },
};

/** Siparişin başlık satırı kartın üstünde: açık temada beyaz, gecede bir ton açık, ev yeşilinde zemine yakın */
const SATIR_ZEMINLERI: Record<CustomerDisplayTheme, readonly string[]> = { gece: ['#0d1012'], porselen: ['#ffffff'], yesil: LOGO_ZEMINLERI.yesil };

/** Boştaki duyurular 6 sn'de bir döner (hareket azaltmada yalnız metin değişir) */
function useRotation(count: number, ms = 6000) {
  const [i, setI] = useState(0);
  useEffect(() => {
    if (count < 2) return;
    const t = setInterval(() => setI((x) => (x + 1) % count), ms);
    return () => clearInterval(t);
  }, [count, ms]);
  return count ? i % count : 0;
}

/**
 * Büyük tutarın boyu panelin kendi genişliğinden (panel `@container`): Gabarito 800'de karakter başına ~0,5 em,
 * tutar panelin %95'ine sığar, en çok 88 px (DESIGN: 48-88). Yatay telefonda ve 8" tablette panel dar kalınca tutar
 * küçülür, kesilmez; geniş ekranda 88 px'te durur.
 */
const totalSize = (text: string): CSSProperties => ({ fontSize: `min(5.5rem, ${(190 / Math.max(6, text.length)).toFixed(2)}cqi)` });

/**
 * Müşteri ekranının kendisi: boşta karşılama (siteye bağlı kafede logo, başlık ve slogan; öbür kasalarda AsilPOS
 * karşılaması, `AsilPosKarsilama`; ikisinde de dönen duyurular ve karekod), adisyon açıkken kalemler ve büyük tutar,
 * ödemeden sonra teşekkür (self serviste çağrı numarası). Sağ alt köşede her durumda Asil Pos imzası (`KoseImzasi`):
 * karşılama ona yer bırakır, sipariş ve teşekkür onun şeridini alttan ayırır (`d-seritli`). Sayfa (`/musteri-ekrani`) ve yönetimdeki
 * canlı önizleme aynı bileşeni çizer; kabını doldurur. Yerleşim ve ölçek pencereye değil kabın kendisine göre
 * (`container-type: size`; `@3xl` kabın 768 px'i, `orientation` kabın yatay ya da dikey oluşu): yönetimdeki 1280×720
 * önizleme telefonda da gerçek ekranın birebir küçüğüdür.
 *
 * Dil (KS17): ekranın kendi metinleri şubenin dilinde (`dil`; müşteri ekranı ayarının `dil` alanı, önizlemede açılış
 * verisinin profili), cihazda seçilen dilde değil: kasiyer kendi ekranını başka dile çevirse de müşteri şubenin dilini
 * görür. Verilmezse Türkçe (profilsiz kasa: çıktı eskisiyle aynı). İşletmenin yazdığı metinler (karşılama, teşekkür,
 * duyurular, karekod yazısı) çevrilmez; yalnız boş bırakılan karşılama ve teşekkür sözlükten gelir.
 */
export function CustomerDisplayView({
  state,
  config,
  businessName,
  now,
  images = [],
  className,
  dil = VARSAYILAN_DIL,
  logo = true,
  yuklenenLogo = null,
  ayarBekliyor = false,
}: {
  state: DisplayStateDTO;
  config: CustomerDisplaySettings;
  businessName: string;
  now: number;
  /** Boştayken karşılama yerine sırayla gösterilen görsellerin adresleri (Yönetim › Müşteri ekranı › Ekran görselleri) */
  images?: readonly string[];
  className?: string;
  /** Şubenin dili; verilmezse Türkçe */
  dil?: Dil;
  /**
   * İşletmenin L'Af logosu (siteye bağlı kasa; `IsletmeLogosu` ve açılış ekranıyla aynı kural). false: sitesiz kasa (mağaza,
   * yurt dışı, franchise): AsilPOS karşılaması, satışta ve teşekkürde logo yerine işletmenin adı (M-K3)
   */
  logo?: boolean;
  /**
   * İşletmenin yüklediği logo (shared/isletme-logosu.ts; sayfada ve önizlemede `useIsletmeLogosu`). Her kasada aynı kural:
   * varken L'Af'ın, karşılamadaki A'nın ve satıştaki adın yerine geçer; yokken ya da açılamadıysa çizim bugünkü. Sağ
   * alttaki Asil Pos imzası değişmez
   */
  yuklenenLogo?: LogoDurumu;
  /** Ayar daha hiç gelmedi: sitesiz kasanın karşılamasında yazı yok, yalnız işaret ve ışık (kafenin çizimi değişmez) */
  ayarBekliyor?: boolean;
}) {
  const metin = (anahtar: Parameters<typeof cevir>[1], degerler?: Parameters<typeof cevir>[2]) => cevir(dil, anahtar, degerler);
  const messages = config.messages.filter((x) => x.trim());
  const shown = useRotation(messages.length);
  const style = PALETTE[config.theme] as CSSProperties;
  const welcome = config.welcomeTitle.trim() || metin('musteriEkrani.hosGeldiniz');
  const thanks = config.thanksTitle.trim() || metin('musteriEkrani.tesekkurler');
  const qr = config.qrUrl.trim();
  const altYazi = gorunenAltYazi(config.welcomeSubtitle, logo).trim();
  // Siteye bağlı olmayan kasanın boştaki ekranı: kendi zeminini çizer, temanın halesi üstüne binmez
  const asilpos = !logo && state.kind === 'idle';
  // Alçak kapta (kasa bilgisayarı 1093 × 614, yatay telefon) çağrı numaralı teşekkür bir tık küçülür: im üstteki mağaza adına,
  // bilet köşe imzasına değmez. Siteye bağlı kafede yalnız bileti imzanın sütununa uzanan uzun masa adında ("Masa Bahçe 12");
  // "No 34" ve "Masa 12" ortada kalır, ölçüleri değişmez
  const sikisik = state.kind === 'thanks' && !!state.call && (!logo || state.call.length > 8);

  // Kasada eklenen kalem listenin sonuna düşer: liste kendiliğinden en alta kayar (ikinci monitörde kimse kaydırmaz).
  // Üstte kalan kalemler varken listenin üst kenarı solar: "yukarıda daha var"
  const listRef = useRef<HTMLUListElement>(null);
  const [moreAbove, setMoreAbove] = useState(false);
  const lineCount = state.kind === 'order' ? state.lines.length : 0;
  useEffect(() => {
    const el = listRef.current;
    if (!el || !lineCount) return;
    const overflows = el.scrollHeight > el.clientHeight + 1;
    setMoreAbove(overflows);
    if (overflows) el.scrollTo({ top: el.scrollHeight, behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
  }, [lineCount]);

  // Yüklenen logo: kareye yakınsa yanında, satıra sığmıyorsa (çok dik, çok uzun) yerinde işletmenin adı. L'Af yalnız
  // yüklenen logo yokken; logo inerken onun yeri boş kalır, eski logo bir an belirmez
  const yuklu = yuklenenLogo === 'bekliyor' ? null : yuklenenLogo;
  const laf = logo && !yuklenenLogo;
  const yazilanAd = (adBicimi: string) =>
    businessName.trim() ? (
      <span data-isletme-adi className={cn('truncate font-headline font-semibold tracking-[-0.02em] text-[var(--d-text)]', adBicimi)}>
        {businessName}
      </span>
    ) : null;
  const mark = (cls: string, adBicimi: string, yer: Exclude<LogoYeri, 'orta' | 'cagri'>) => {
    const oran = yuklu ? yuklu.en / yuklu.boy : 0;
    if (yuklu && (yer === 'kafe' || satiraSigar(oran))) {
      const ad = yer !== 'kafe' && satirdaAdla(oran) ? yazilanAd(adBicimi) : null;
      const cizim = <YuklenenLogo logo={yuklu} yer={yer} zeminler={yer === 'satir' ? SATIR_ZEMINLERI[config.theme] : LOGO_ZEMINLERI[config.theme]} ad={ad ? '' : businessName} />;
      // Başlık satırında ikisi satırın kendi öğeleridir (adın en çok eni satıra göre)
      return ad ? (
        <span className={yer === 'satir' ? 'contents' : 'flex min-w-0 items-center gap-3'}>
          {cizim}
          {ad}
        </span>
      ) : (
        cizim
      );
    }
    if (laf) return <LafMark className={cn('text-[var(--d-letters)]', cls)} bean="var(--d-bean)" title={businessName} />;
    return logo && yuklenenLogo === 'bekliyor' ? <span aria-hidden="true" className={cn('block', cls)} /> : yazilanAd(adBicimi);
  };
  const rule = <span aria-hidden="true" className="mx-auto block h-1.5 w-14 rounded-full" style={{ background: 'var(--d-rule)' }} />;
  const qrCard = qr ? (
    <div className="flex max-w-full items-center gap-4 rounded-3xl bg-white p-3 pr-5 text-[var(--d-qr-ink)] shadow-[var(--d-qr-shadow)]">
      <QrCode value={qr} label={config.qrLabel || metin('musteriEkrani.karekod')} className="size-24 border-0 @3xl:size-28 [@container(height<36rem)]:size-20!" />
      {config.qrLabel && <p className="max-w-[18ch] text-pretty text-base font-medium leading-snug @3xl:text-lg">{config.qrLabel}</p>}
    </div>
  ) : null;
  // Tutar iki parçada (kuruş soluk; kesir 0'da kuyruk yok): tlParcala
  const [amountHead, amountTail] = state.kind === 'order' ? tlParcala(state.paid > 0 ? state.due : state.total) : ['', ''];
  const amount = amountHead + amountTail;
  const count = state.kind === 'order' ? state.lines.reduce((a, l) => a + l.qty, 0) : 0;
  // Kısmi ödemede ilerleme çubuğunun doluluğu: yalnız görsel oran, tutar hesabı değil
  const paidShare = state.kind === 'order' && state.total > 0 ? Math.min(100, Math.round((state.paid / state.total) * 100)) : 0;

  return (
    // surface-soft: Yönetim › Müşteri ekranı'ndaki önizlemede de kasanın köşeleri (gerçek ekranın birebir küçüğü)
    <div
      // Ekran okuyucu ve tire kuralları şubenin dilinde (yalnız Türkçe değilse: profilsiz kasanın çıktısı aynı kalır)
      lang={dil === VARSAYILAN_DIL ? undefined : dilEtiketi(dil)}
      className={cn('surface-soft relative h-full w-full overflow-hidden text-[var(--d-text)] [container-type:size]', className)}
      style={{ ...style, background: 'var(--d-bg)' }}
    >
      {!asilpos && <div aria-hidden="true" className="pointer-events-none absolute inset-0" style={{ background: 'var(--d-glow)' }} />}

      {state.kind === 'order' ? (
        // Yatay kapta liste ve tutar yan yana; dikeyde liste kalan boyu alıp kayar, tutar paneli kendi boyunda altta
        // (yatay telefonda ve 8" tablette panel ikiye bölünüp tutarı kesmez)
        <div className="d-olcu d-seritli relative grid h-full min-h-0 grid-rows-[minmax(0,1fr)_auto] gap-4 p-3 @3xl:p-6 [@container(orientation:landscape)]:grid-cols-[minmax(0,1.45fr)_minmax(0,1fr)] [@container(orientation:landscape)]:grid-rows-1">
          <section className="flex min-h-0 flex-col overflow-hidden rounded-[28px] border border-[var(--d-line)] bg-[var(--d-surface)] shadow-[var(--d-card-shadow)]">
            <header className="flex items-center gap-3 border-b border-[var(--d-line)] px-5 py-4 @3xl:px-7 @3xl:py-5 [@container(height<36rem)]:py-3!">
              {mark('h-7 shrink-0 @[100rem]:h-9', 'min-w-0 max-w-[40%] border-r border-[var(--d-line)] pr-3 text-base text-[var(--d-soft)] @3xl:text-lg @[100rem]:text-xl', 'satir')}
              {/* Dar ekranda uzun mağaza adı kısalır; başlık ve sipariş numarası okunur kalır (logolu kafede düzen aynı) */}
              <h1 className={cn('font-headline text-xl font-semibold tracking-[-0.02em] @3xl:text-2xl @[100rem]:text-3xl', !laf && 'shrink-0')}>{metin('musteriEkrani.siparisiniz')}</h1>
              <span className="flex-1" />
              {state.label && (
                <span data-siparis-no="" className={cn('truncate rounded-full bg-[var(--d-chip)] px-3 py-1 text-sm font-medium text-[var(--d-soft)] @3xl:px-3.5 @3xl:text-base @[100rem]:px-4 @[100rem]:text-lg', !laf && 'max-w-[40%] shrink-0')}>
                  {state.label}
                </span>
              )}
            </header>
            {state.lines.length === 0 ? (
              // Adisyon açıldı, kalem henüz yok: boş kart yerine ne olacağını söyleyen tek satır
              <p className="m-auto max-w-[24ch] text-pretty px-6 text-center text-lg text-[var(--d-mute)] @3xl:text-xl">{metin('musteriEkrani.bosSiparis')}</p>
            ) : (
              // Ayraçlar kartın kenarına dayanmaz (liste içerden boşluklu): fiş gibi değil, kart gibi okunur
              <ul
                ref={listRef}
                onScroll={(e) => setMoreAbove(e.currentTarget.scrollTop > 4)}
                className={cn('no-scrollbar min-h-0 flex-1 divide-y divide-[var(--d-line)] overflow-y-auto px-5 @3xl:px-7', moreAbove && '[mask-image:linear-gradient(to_bottom,transparent,black_48px)]')}
              >
                {state.lines.map((l, i) => {
                  // Renk ve beden (mağaza), boy ve seçenekler adın altında tek satır: ad tek başına okunur, uzun adda fiyatla yarışmaz
                  const detail = [l.nitelik, l.size, config.showOptions && l.options].filter(Boolean).join(' · ');
                  return (
                    // Kasada eklenen kalem belirerek gelir (hareket azaltmada animasyon kapalı: index.css)
                    <li key={`${l.name}-${i}`} className="animate-fade flex items-start gap-4 py-3.5 @3xl:py-4 @[100rem]:py-5">
                      {/* Birden çok adet vurgu tonunda: müşteri "2×"yi bir bakışta görür */}
                      <span
                        className={cn(
                          'tabular grid h-10 min-w-10 place-items-center rounded-full px-2 font-headline text-lg font-semibold @[100rem]:h-12 @[100rem]:min-w-12 @[100rem]:text-xl',
                          l.qty > 1 ? 'bg-[color-mix(in_oklab,var(--d-accent)_22%,transparent)]' : 'bg-[var(--d-chip)]',
                        )}
                      >
                        {l.qty}
                      </span>
                      <span className="flex min-h-10 min-w-0 flex-1 flex-col justify-center @[100rem]:min-h-12">
                        <span className="block text-lg font-medium leading-snug tracking-[-0.01em] @3xl:text-xl @[100rem]:text-2xl">{l.name}</span>
                        {detail && <span className="block text-sm text-[var(--d-mute)] @3xl:text-base @[100rem]:text-lg">{detail}</span>}
                      </span>
                      <span className="tabular flex h-10 items-center whitespace-nowrap font-headline text-lg font-semibold @3xl:text-xl @[100rem]:h-12 @[100rem]:text-2xl">
                        {l.total ? (
                          <>
                            {tlParcala(l.total)[0]}
                            {tlParcala(l.total)[1] && <span className="text-[var(--d-mute)]">{tlParcala(l.total)[1]}</span>}
                          </>
                        ) : (
                          <span className="rounded-full bg-[color-mix(in_oklab,var(--d-accent)_22%,transparent)] px-3 py-1 font-sans text-sm font-medium @3xl:text-base">{metin('musteriEkrani.ikram')}</span>
                        )}
                      </span>
                    </li>
                  );
                })}
              </ul>
            )}
          </section>
          {/* Panel kendi kabı: tutar onun genişliğine göre, iç yazılar geniş panelde (büyük ekran, dikey tablet) bir boy büyük.
              Üstte başlık ve saat, ortada tutar (yatayda panelin boşluğunu ortalar), altında döküm, en altta karekod ve duyuru */}
          <section
            className="@container relative isolate flex flex-col gap-5 overflow-hidden rounded-[28px] p-6 text-[var(--d-panel-text)] @3xl:p-8 [@container(height<36rem)]:gap-3! [@container(height<36rem)]:p-5!"
            style={{ background: 'var(--d-panel)' }}
          >
            {/* Keel'in koyu kartındaki derinlik: sağ üstte vurgu ışıltısı */}
            <span aria-hidden="true" className="pointer-events-none absolute -right-24 -top-24 -z-10 size-72 rounded-full [background:radial-gradient(closest-side,color-mix(in_oklab,var(--d-mint)_28%,transparent),transparent)]" />
            <div className="flex items-center justify-between gap-3 text-lg font-medium text-[var(--d-panel-soft)] @lg:text-xl @2xl:text-2xl">
              <span>{state.paid > 0 ? metin('musteriEkrani.odemeAliniyor') : metin('musteriEkrani.hesapOzeti')}</span>
              {config.showClock && <span className="tabular font-headline font-semibold">{fmtTime(now)}</span>}
            </div>
            <div className="my-auto">
              <p className="flex items-center gap-2 text-lg text-[var(--d-panel-soft)] @lg:text-xl @2xl:text-2xl">
                {state.paid > 0 ? metin('musteriEkrani.kalanTutar') : metin('musteriEkrani.toplam')}
                <span className="tabular rounded-full bg-[var(--d-mint)] px-2.5 py-0.5 text-sm font-medium text-[var(--d-on-mint)] @lg:text-base @2xl:px-3 @2xl:text-lg">{metin(count === 1 ? 'musteriEkrani.urunSayisiTek' : 'musteriEkrani.urunSayisi', { sayi: count })}</span>
              </p>
              <p className="tabular mt-2 whitespace-nowrap font-headline font-medium leading-none tracking-[-0.045em]" style={totalSize(amount)}>
                {/* AsilPOS Keel: tutar iri, kuruş soluk */}
                {amountHead}
                {amountTail && <span className="opacity-50">{amountTail}</span>}
              </p>
            </div>
            {(state.discount > 0 || state.service > 0 || state.paid > 0) && (
              // Döküm panelin içinde bir ton ayrı kuyu: tutarla yarışmaz. Kısmi ödemede toplam, ödenen ve dolan çubuk
              <div className="space-y-2 rounded-2xl bg-[color-mix(in_oklab,var(--d-panel-text)_7%,transparent)] px-4 py-3 text-base @lg:px-5 @lg:py-4 @lg:text-lg @2xl:text-xl [@container(height<36rem)]:space-y-1! [@container(height<36rem)]:py-2!">
                {state.discount > 0 && <PanelRow label={metin('musteriEkrani.indirim')} value={`−${tl(state.discount)}`} />}
                {state.service > 0 && <PanelRow label={metin('musteriEkrani.servis')} value={tl(state.service)} />}
                {state.paid > 0 && (
                  <>
                    <PanelRow label={metin('musteriEkrani.toplam')} value={tl(state.total)} />
                    <PanelRow label={metin('musteriEkrani.odenen')} value={tl(state.paid)} />
                    <div aria-hidden="true" className="!mt-3 h-1.5 overflow-hidden rounded-full bg-[color-mix(in_oklab,var(--d-panel-text)_14%,transparent)] [@container(height<36rem)]:!mt-2">
                      <div className="h-full rounded-full bg-[var(--d-mint)]" style={{ width: `${paidShare}%` }} />
                    </div>
                  </>
                )}
              </div>
            )}
            {(messages.length > 0 || qr) && (
              // Kasada beklerken: karekod (yalnız yatay kapta; dikeyde liste alanını yemez) ve dönen duyuru. Alçak kapta
              // (yatay telefon) ve dar dikey kapta (telefon) şerit hiç çizilmez: tutar kesilmez, liste daralmaz
              <div
                className={cn(
                  'flex items-center gap-4 border-t border-current/15 pt-4 [@container(height<36rem)]:hidden [@container(orientation:portrait)_and_(width<40rem)]:hidden',
                  messages.length === 0 && '[@container(orientation:portrait)]:hidden',
                )}
              >
                {qr && <QrCode value={qr} label={config.qrLabel || metin('musteriEkrani.karekod')} className="size-20 rounded-xl border-0 @lg:size-24 @2xl:size-28 [@container(orientation:portrait)]:hidden" />}
                <div className="min-w-0 flex-1 space-y-1">
                  {qr && config.qrLabel && <p className="text-pretty text-base font-medium leading-snug @lg:text-lg @2xl:text-xl [@container(orientation:portrait)]:hidden">{config.qrLabel}</p>}
                  {messages.length > 0 && (
                    <p key={shown} className="animate-fade text-pretty text-base leading-snug text-[var(--d-panel-soft)] @lg:text-lg @2xl:text-xl">
                      {messages[shown]}
                    </p>
                  )}
                </div>
              </div>
            )}
          </section>
        </div>
      ) : state.kind === 'idle' && images.length > 0 ? (
        <ImageScreen images={images} />
      ) : asilpos ? (
        <AsilPosKarsilama
          tema={config.theme}
          karsilama={ayarBekliyor ? '' : welcome}
          ad={ayarBekliyor ? '' : businessName.trim()}
          altYazi={altYazi}
          saat={config.showClock ? fmtTime(now) : null}
          duyuru={messages[shown] ?? null}
          duyuruSirasi={shown}
          qr={qr ? { adres: qr, yazi: config.qrLabel, etiket: config.qrLabel || metin('musteriEkrani.karekod') } : null}
          isaret={config.welcomeMark !== false}
          logo={yuklenenLogo}
        />
      ) : (
        <div className={cn('relative flex h-full flex-col', state.kind === 'thanks' && 'd-olcu d-seritli')}>
          <div className="flex items-center justify-between gap-4 px-6 pt-5 @3xl:px-10 @3xl:pt-8 [@container(height<36rem)]:px-6! [@container(height<36rem)]:pt-3!">
            {/* Sol üstte düz ad yerine L'Af logosu (sitenin logosu, depoda SVG; iki renk: harfler temanın yazısı, çekirdek vurgu) */}
            {mark('h-8 shrink-0 @3xl:h-10', 'min-w-0 text-xl @3xl:text-2xl [@container(height<36rem)]:text-lg!', 'ust') ?? <span />}
            {config.showClock && <span className="tabular font-headline text-xl font-semibold text-[var(--d-soft)] @3xl:text-2xl">{fmtTime(now)}</span>}
          </div>
          {/* Izgara öğesi içeriğin en geniş kelimesine göre büyümesin: uzun masa no telefonda taşmasın. Alçak kapta
              (yatay telefon: 576 px'ten kısa) logo, simge ve aralıklar küçülür: alt şerit başlığın üstüne binmez */}
          <div className={cn('grid min-h-0 flex-1 place-items-center px-6 py-6 text-center @3xl:px-10', sikisik ? '[@container(36rem<=height<44rem)]:py-2! [@container(height<36rem)]:py-0!' : '[@container(height<36rem)]:py-2!')}>
            <div className="w-full min-w-0">
              {state.kind === 'thanks' ? (
                <>
                  {/* Onay imi yumuşak bir haleyle: düz daire yerine ışıyan mühür */}
                  <span
                    className={cn('mx-auto grid size-20 place-items-center rounded-full bg-[var(--d-mint,var(--d-accent))] text-[var(--d-on-mint,var(--d-bg))] @3xl:size-24', sikisik ? '[@container(36rem<=height<44rem)]:size-14! [@container(height<36rem)]:size-9! [@container(height<36rem)]:[--hale:5px]' : '[@container(height<36rem)]:size-12!')}
                    style={{ boxShadow: '0 0 0 var(--hale,10px) color-mix(in oklab, var(--d-mint, var(--d-accent)) 18%, transparent)' }}
                  >
                    <Check aria-hidden="true" className="size-10 stroke-[2.5] @3xl:size-12 [@container(height<36rem)]:size-6!" />
                  </span>
                  <h1 className={cn('mt-9 font-headline text-[clamp(2.25rem,6cqw,4.5rem)] font-semibold leading-[1.05] tracking-[-0.04em]', sikisik ? '[@container(36rem<=height<44rem)]:mt-5! [@container(36rem<=height<44rem)]:text-[clamp(2rem,4.5cqw,3rem)]! [@container(height<36rem)]:mt-3! [@container(height<36rem)]:text-[clamp(2rem,5cqw,3rem)]!' : '[@container(height<36rem)]:mt-4!')}>{thanks}</h1>
                  {/* Tutar çıplak sayı değil, ne olduğunu söyleyen hap: "Ödeme alındı" (ikram satışta, 0 TL, yazılmaz) */}
                  {state.total > 0 && (
                    <p className="tabular mx-auto mt-5 flex w-fit max-w-full items-center gap-2.5 rounded-full border border-[var(--d-line)] bg-[var(--d-surface)] px-5 py-2 text-lg shadow-[var(--d-card-shadow)] @3xl:text-xl [@container(height<36rem)]:mt-2! [@container(height<36rem)]:py-1! [@container(height<36rem)]:text-base!">
                      <span className="text-[var(--d-mute)]">{metin('musteriEkrani.odemeAlindi')}</span>
                      <span className="font-headline font-semibold">{tl(state.total)}</span>
                    </p>
                  )}
                  {state.call && <CallNumber call={state.call} dil={dil} sikisik={sikisik} />}
                </>
              ) : (
                <>
                  {mark('mx-auto h-20 @3xl:h-28 [@container(height<36rem)]:h-14!', '', 'kafe')}
                  <h1 className="mt-8 font-headline text-[clamp(2.5rem,7cqw,5.25rem)] font-semibold leading-[1.02] tracking-[-0.045em] [@container(height<36rem)]:mt-4! [@container(height<36rem)]:text-[clamp(2.25rem,5cqw,3.5rem)]!">{welcome}</h1>
                  <div className="mt-5 [@container(height<36rem)]:mt-3!">{rule}</div>
                  {altYazi && (
                    <p className="mx-auto mt-5 max-w-[32ch] text-pretty text-xl font-light text-[var(--d-soft)] @3xl:text-2xl [@container(height<36rem)]:mt-3! [@container(height<36rem)]:text-lg!">{altYazi}</p>
                  )}
                </>
              )}
            </div>
          </div>
          {state.kind !== 'thanks' && (messages.length > 0 || qrCard) && (
            // Yatayda duyuru solda, karekod sağda; dikey kapta ikisi alt alta ve ortada (logonun ve başlığın hizasında)
            // Köşe imzasına yer: karekod kartı imzanın üstünde biter, duyuru dikeyde onun üstünde, yatayda soluna sığar (`d-dibi`)
            <div
              data-kart={qr ? '' : undefined}
              className={cn(
                'd-olcu d-dibi flex flex-wrap items-end justify-between gap-4 px-6 pb-6 @3xl:px-10 @3xl:pb-10 [@container(height<36rem)]:flex-nowrap! [@container(height<36rem)]:px-6! [@container(orientation:portrait)]:flex-col [@container(orientation:portrait)]:flex-nowrap [@container(orientation:portrait)]:items-center',
                !qr && '[@container(height<36rem)]:pb-4!',
              )}
            >
              {messages.length > 0 ? (
                <p
                  key={shown}
                  className="animate-fade max-w-full text-pretty rounded-full bg-[var(--d-surface)] px-5 py-3 text-base font-medium text-[var(--d-soft)] shadow-[var(--d-card-shadow)] backdrop-blur-sm @3xl:text-lg [@container(orientation:landscape)]:rounded-full [@container(orientation:portrait)]:text-center [@container(height<36rem)]:rounded-3xl! [@container(height<36rem)]:text-base!"
                >
                  {messages[shown]}
                </p>
              ) : (
                <span className="[@container(orientation:portrait)]:hidden" />
              )}
              {qrCard}
            </div>
          )}
        </div>
      )}
      {/* Asil Pos imzası (sahibin isteği, 22 Ara 2026: "değişse de sağ alt köşede asilpos yazsın ve logo ile asilpos com
          yazsın"): her temada ve her görünümde, görselin üstünde de. Ayar değildir, kapatılamaz */}
      <KoseImzasi />
    </div>
  );
}

/**
 * Boştaki görsel ekranı (sahibin isteği, 7 Ara 2026: "biz hangi ekranı eklersek o gözüksün"): eklenen görsel kabı
 * kesilmeden doldurur (`object-contain`); arta kalan kenarı aynı görselin bulanık ve koyulaşmış büyüğü doldurur (dikey
 * afiş yatay ekranda da boş şerit bırakmaz). Birden çok görsel 10 sn'de bir belirerek döner; aynı anda tek görsel
 * çizilir (kasa bilgisayarının ekran kartı yorulmasın)
 */
function ImageScreen({ images }: { images: readonly string[] }) {
  const i = useRotation(images.length, MUSTERI_GORSEL_DONME_MS);
  const src = images[i] ?? images[0]!;
  return (
    <div key={src} data-gorsel-ekrani="" className="animate-fade absolute inset-0 bg-black">
      <img src={src} alt="" aria-hidden="true" draggable={false} className="absolute inset-0 size-full scale-110 object-cover opacity-60 blur-2xl" />
      <img src={src} alt="" draggable={false} className="absolute inset-0 size-full object-contain" />
    </div>
  );
}

function PanelRow({ label, value }: { label: string; value: string }) {
  return (
    <div className="tabular flex justify-between gap-4">
      <span className="text-[var(--d-panel-soft)]">{label}</span>
      <span className="font-medium">{value}</span>
    </div>
  );
}

/**
 * Self servisin çağrı kimliği teşekkürde: "No 34" numara (müşteri çağrı ekranında bekler), "Masa 12" masa (personel
 * getirir). Kasa `callText` biçiminde gönderir.
 */
function CallNumber({ call, dil, sikisik }: { call: string; dil: Dil; sikisik: boolean }) {
  const no = /^No (.+)$/.exec(call)?.[1];
  const masa = /^Masa (.+)$/.exec(call)?.[1];
  const shown = no ?? (masa ? cevir(dil, 'fis.masaNo', { no: masa }) : call);
  // Uzun kimlik ("Masa WWWWWW"): çağrı ekranındaki gibi ekranla küçülen yazı ve kırılan kelime (390 px'te taşmasın)
  const long = shown.length > 5;
  return (
    <div
      className={cn(
        'mx-auto mt-8 w-fit min-w-56 max-w-full rounded-[28px] border border-[var(--d-line)] bg-[var(--d-surface)] px-8 py-5 shadow-[var(--d-card-shadow)] @max-[40rem]:min-w-0 @max-[40rem]:px-5 [@container(height<36rem)]:py-2!',
        sikisik ? '[@container(36rem<=height<44rem)]:mt-4! [@container(36rem<=height<44rem)]:py-3! [@container(height<36rem)]:mt-2!' : '[@container(height<36rem)]:mt-3!',
      )}
    >
      <p className="text-lg font-medium text-[var(--d-mute)] [@container(height<36rem)]:text-base!">{cevir(dil, no ? 'musteriEkrani.numaraniz' : 'musteriEkrani.siparisiniz')}</p>
      <p
        className={cn(
          'tabular font-headline font-semibold leading-[1.05] tracking-[-0.04em] [overflow-wrap:anywhere]',
          long ? 'text-[clamp(2.25rem,9cqw,5rem)] [@container(height<36rem)]:text-[clamp(2rem,6cqw,3.5rem)]!' : 'text-7xl @3xl:text-8xl [@container(height<36rem)]:text-6xl!',
          sikisik && (long ? '[@container(36rem<=height<44rem)]:text-[clamp(2.25rem,6.5cqw,4.5rem)]!' : '[@container(36rem<=height<44rem)]:text-7xl!'),
        )}
      >
        {shown}
      </p>
      {/* Bilet gibi: numara üstte, ne olacağı kesikli çizginin altında */}
      <p className="mt-3 border-t border-dashed border-[var(--d-line)] pt-3 text-lg text-[var(--d-soft)] [@container(height<36rem)]:mt-1! [@container(height<36rem)]:pt-1! [@container(height<36rem)]:text-base!">{cevir(dil, no ? 'musteriEkrani.cagriEkraninda' : 'musteriEkrani.masaniza')}</p>
    </div>
  );
}
