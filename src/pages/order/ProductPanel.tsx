import { useQuery } from '@tanstack/react-query';
import { SlidersHorizontal, Star, Tag } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { tlShort } from '@shared/money';
import { type Ulke, ulkeBuyukHarf } from '@shared/profil';
import { searchProducts } from '@shared/urun-arama';
import { satistaGorunur, siteMenuIdOf } from '@shared/urun-kaynagi';
import { urunGorselleriAcik } from '@shared/urun-karti';
import type { ProductDTO, Size } from '@shared/types';
import { IsletmeLogosu } from '@/components/IsletmeLogosu';
import { ProductAvailabilityDialog } from '@/components/SoldOutDialog';
import { Button } from '@/components/ui/Button';
import { SearchInput } from '@/components/ui/Field';
import { EmptyState } from '@/components/ui/misc';
import { get } from '@/lib/api';
import { useCan } from '@/lib/auth';
import { productGroups, useBoot } from '@/lib/boot';
import { useCart } from '@/lib/cart';
import { categoryIcon } from '@/lib/categoryIcon';
import { cn } from '@/lib/cn';
import { useLocalPref } from '@/lib/hooks';
import { DEMO, demoProductImage } from '@/lib/demo';
import { useT } from '@/lib/dil';
import { hazirAd } from '@/lib/kafe-dil';
import { sonEklenenUrunler } from '@/lib/sonEklenen';
import { useUzunBasis } from '@/lib/uzunBasis';
import { productTap } from './productTap';

const FAVORITES = '__sik__';

/** Görsel adresinin kısa özeti: site görseli değiştirince kart yeni kopyayı ister */
function imageVersion(url: string): string {
  let h = 5381;
  for (let i = 0; i < url.length; i++) h = ((h << 5) + h + url.charCodeAt(i)) | 0;
  return (h >>> 0).toString(36);
}

/** Görselin sol üst köşesi saydam değilse fotoğraftır (dekupaj değil). Görsel aynı kökenden, tuval okunabilir */
function isOpaque(img: HTMLImageElement): boolean {
  try {
    const c = document.createElement('canvas');
    c.width = c.height = 1;
    const ctx = c.getContext('2d');
    if (!ctx) return false;
    ctx.drawImage(img, 0, 0, 1, 1, 0, 0, 1, 1);
    return ctx.getImageData(0, 0, 1, 1).data[3] > 250;
  } catch {
    return false;
  }
}

/** Kartın görsel adresi: kasada sunucunun küçük kopyası, demoda sitenin küçültme ucu */
const thumbUrl = (p: ProductDTO) => (!p.image ? null : DEMO ? demoProductImage(p.image) : `/media/products/${p.id}?v=${imageVersion(p.image)}`);

/** Görselsiz kartın baş harfleri: büyük harf şubenin ülkesinin kuralıyla (Kenya'da "iced tea" → "IT"; profilsiz kasada Türkçe) */
const initials = (name: string, ulke?: Ulke) =>
  name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => ulkeBuyukHarf(w[0]!, ulke))
    .join('');

export function ProductPanel({ onQuickAdd, onCustomize }: { onQuickAdd: (p: ProductDTO, size: Size) => void; onCustomize: (p: ProductDTO, size: Size) => void }) {
  const boot = useBoot();
  const [categoryId, setCategoryId] = useLocalPref<string>('order.category', FAVORITES);
  const [q, setQ] = useState('');
  const searchRef = useRef<HTMLInputElement>(null);
  const t = useT();
  // Son eklenenler: arama kutusu odaktayken ve boşken altında bu cihazda son eklenen birkaç ürün (Toast). Şerit açılırken
  // sıra dondurulur (sonDondur): eklenen ürün başa geçip parmağın altındaki öğeyi kaydırmaz; kutu odağı bırakınca kapanır
  const recent = useCart((s) => s.recent);
  const [sonDondur, setSonDondur] = useState<string[] | null>(null);
  const sonAcik = sonDondur !== null;
  const sonUrunler = useMemo(() => (sonDondur ? sonEklenenUrunler(sonDondur, boot.products) : []), [sonDondur, boot.products]);
  // Karta uzun basınca Tükendi / Satışa aç: "Tükenen ürünler" ile aynı yetki (sunucu da denetler). Ürün her çizimde
  // güncel menüden okunur (yazımdan sonra durum tazelenir)
  const can = useCan();
  const tukendiYetkisi = can('urun.tukendi') || can('menu.yonet');
  const [uzunId, setUzunId] = useState<string | null>(null);
  const uzun = uzunId ? (boot.products.find((p) => p.id === uzunId) ?? null) : null;
  const onLongPress = tukendiYetkisi ? (p: ProductDTO) => setUzunId(p.id) : undefined;

  // Klavyede "/" ürün aramasına götürür (yazı alanındayken değil); Esc aramayı temizler
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== '/' || e.metaKey || e.ctrlKey || e.altKey) return;
      const t = e.target as HTMLElement | null;
      if (t && (t.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(t.tagName))) return;
      if (document.querySelector('[role="dialog"]')) return;
      e.preventDefault();
      searchRef.current?.focus();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  // POS'ta gizli ve şubenin menüsünden kaldırılan (K8, `extRemovedAt`) ürün satış ekranında ve aramada yok
  const visible = useMemo(() => boot.products.filter(satistaGorunur), [boot.products]);
  const categories = useMemo(() => boot.categories.filter((c) => c.active && visible.some((p) => p.categoryId === c.id)), [boot.categories, visible]);
  const counts = useMemo(() => {
    const m = new Map<string, number>();
    for (const p of visible) m.set(p.categoryId, (m.get(p.categoryId) ?? 0) + 1);
    return m;
  }, [visible]);
  const favorites = visible.filter((p) => p.favorite);
  const showFavorites = favorites.length > 0;
  const current = categoryId === FAVORITES && !showFavorites ? (categories[0]?.id ?? '') : categoryId;

  // Arama: Türkçe karakter ve yazım hatası toleranslı, Türkçe ↔ İngilizce karşılıklı, ikizler tek sonuç (shared/urun-arama.ts)
  const found = useMemo(() => searchProducts(visible.map((p) => ({ ...p, site: !!siteMenuIdOf(p) })), q), [q, visible]);
  // En çok satanlar: son 7 günün satışına göre, her zaman açık (arama yokken ızgaranın üstünde)
  const top = useQuery({ queryKey: ['top-products'], queryFn: () => get<{ ids: string[] }>('/top-products?days=7'), refetchInterval: 5 * 60_000, staleTime: 60_000 });
  const topProducts = useMemo(() => (top.data?.ids ?? []).map((id) => visible.find((p) => p.id === id)).filter((p): p is ProductDTO => !!p).slice(0, 6), [top.data, visible]);
  const list = useMemo(() => {
    if (q.trim()) {
      return found.exact;
    }
    if (current === FAVORITES) return favorites;
    return visible.filter((p) => p.categoryId === current);
  }, [q, current, visible, favorites]);
  // Görseller açıkken BÜTÜN kartlar görsel alanıyla çizilir (listeye bağlı değil): kategori ya da arama değişince kart boyu
  // değişmez, bir ürüne fotoğraf eklenince öbürleri kaymaz; fotoğrafı olmayan kartta alanın ortasında soluk logo.
  // Görseller siteden gelir: site bağlantısı kurulmamışken (LAFFOGATO_URL) sunucu onları indirmez, kartlar görselsiz
  // (kısa) çizilir
  const imagesOn = urunGorselleriAcik(boot.settings.productImages, boot.integrations.laffogatoUrl);
  // Kartla aynı kural ve boy (productTap): en çok satanlar ve son eklenenler şeridi
  const tap = (p: ProductDTO) => {
    const { ask, size } = productTap(boot, p);
    return ask ? onCustomize(p, size) : onQuickAdd(p, size);
  };

  // Arama sürerken kategoriye dokunmak o kategoriyi gösterir: arama temizlenir (yoksa ızgara arama sonucunda kalır, dokunuş
  // boşa gider)
  const pick = (id: string) => {
    setQ('');
    setCategoryId(id);
  };

  const categoryItems = [
    ...(showFavorites ? [{ id: FAVORITES, name: t('urunPaneli.sik'), count: favorites.length }] : []),
    ...categories.map((c) => ({ id: c.id, name: c.name, count: counts.get(c.id) ?? 0 })),
  ];

  return (
    // Pano: solda alt menü kartında kategoriler (yönetimin alt menüsüyle tek bileşen: `.lp-subnav`, `.lp-menu-col`,
    // `.lp-menu-item`; ikon, ad, sağda ürün sayısı; seçili mürekkep dolgu), ortada ürün kartları zeminde; hesap sağdaki
    // yaprakta (OrderPage). Tablette ve telefonda kategoriler aynı sekme şeridi (üst çubuğun sekmeleriyle aynı)
    <div className="flex h-full min-h-0 gap-[var(--grid-gap)] bg-[var(--admin-stage)] md:bg-transparent">
      {/* Geniş ekran: alt menü kartı (genişlik --side-w), kategoriler alt alta, sığmazsa kart kendi içinde kayar */}
      <nav aria-label={t('urunPaneli.menu')} className="lp-subnav hidden w-[var(--side-w)] shrink-0 xl:block">
        <div className="lp-menu lp-menu-col">
          <span className="lp-menu-label">{t('urunPaneli.kategoriler')}</span>
          <div role="tablist" aria-orientation="vertical" aria-label={t('urunPaneli.kategoriler')} className="flex flex-col gap-0.5">
            {categoryItems.map((c) => (
              <CategoryItem key={c.id} active={!q && current === c.id} count={c.count} name={c.name} favorite={c.id === FAVORITES} onClick={() => pick(c.id)} />
            ))}
          </div>
        </div>
      </nav>

      <div className="flex min-w-0 flex-1 flex-col">
        <div
          className="px-3 pt-2 md:px-0 md:pt-0"
          onFocus={() => setSonDondur((d) => d ?? recent)}
          onBlur={(e) => {
            if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setSonDondur(null);
          }}
        >
          {/* Ortak arama alanı (hap; temizle düğmesi, Escape); boşken farede "/" kısayolu ipucu */}
          <div className="relative">
            <SearchInput ref={searchRef} value={q} onChange={setQ} label={t('urunPaneli.ara')} placeholder={t('urunPaneli.ara')} className="h-11 rounded-[var(--r-control)] border-[var(--admin-border)] bg-surface" />
            {!q && (
              <kbd aria-hidden="true" className="pointer-events-none absolute right-4 top-1/2 hidden -translate-y-1/2 rounded-md border border-line bg-surface-2 px-1.5 text-xs font-medium text-muted pointer-fine:inline-block">
                /
              </kbd>
            )}
            {!q.trim() && sonAcik && sonUrunler.length > 0 && <SonEklenenler products={sonUrunler} title={t('sonEklenen.baslik')} soldOut={t('sonEklenen.tukendi')} onPick={tap} />}
          </div>
        </div>
        {/* Tablet ve telefon: aynı sekmeler yatay şeritte; sağı solarak biter (devamı belli olur), seçili sekme görünür alana kaydırılır */}
        <div
          role="tablist"
          aria-label={t('urunPaneli.kategoriler')}
          className="lp-menu snap-x snap-proximity scroll-px-3 px-3 py-2.5 [mask-image:linear-gradient(to_right,#000_calc(100%-28px),transparent)] md:px-0 md:py-3 xl:hidden"
        >
          {categoryItems.map((c) => (
            <CategoryItem key={c.id} strip active={!q && current === c.id} count={c.count} name={c.name} favorite={c.id === FAVORITES} onClick={() => pick(c.id)} />
          ))}
        </div>
        <div
          key={q ? 'arama' : current}
          className={cn(
            // Karo ızgarası (`.lp-tiles`, en dar sütun --tile-min 140): 768 px tablette hesabın yanında iki sütun,
            // bilgisayarda üç-dört
            'lp-enter lp-tiles scroll-thin min-h-0 flex-1 overflow-y-auto px-3 pb-3 pt-1 md:px-1 md:pb-2 xl:pt-3.5',
          )}
        >
          {!q.trim() && topProducts.length > 0 && (
            <TopSellers products={topProducts} images={imagesOn} onPick={tap} />
          )}
          {/* Aramada sonuçların başında tek satır: kaç ürün bulundu, ne arandı (kategori başlığının yerini tutar) */}
          {q.trim() && list.length > 0 && (
            <p role="status" className="col-span-full flex items-baseline gap-2 px-1 text-[13px] text-muted">
              <span className="font-semibold text-ink">{t(list.length === 1 ? 'urunPaneli.urunSayiTek' : 'urunPaneli.urunSayi', { sayi: list.length })}</span>
              <span className="min-w-0 truncate">{t('urunPaneli.aramasi', { ara: q.trim() })}</span>
            </p>
          )}
          {list.map((p) => (
            <ProductTile key={p.id} p={p} withImage={imagesOn} onQuickAdd={onQuickAdd} onCustomize={onCustomize} onLongPress={onLongPress} />
          ))}
          {q.trim() && found.similar.length > 0 && (
            <section aria-label={t('urunPaneli.benzer')} className="col-span-full">
              <h3 className="mb-1.5 px-1 text-[13px] font-semibold text-muted">{t('urunPaneli.benzer')}</h3>
              <div className="lp-tiles">
                {found.similar.map((p) => (
                  <ProductTile key={p.id} p={p} withImage={imagesOn} onQuickAdd={onQuickAdd} onCustomize={onCustomize} onLongPress={onLongPress} />
                ))}
              </div>
            </section>
          )}
          {list.length === 0 && found.similar.length === 0 && (
            <div className="col-span-full rounded-[var(--r-tile)] border border-[var(--admin-border)] bg-surface">
              {q.trim() ? (
                <EmptyState
                  compact
                  art="arama"
                  title={t('urunPaneli.eslesmeYok', { ara: q.trim() })}
                  action={
                    <Button size="sm" variant="ghost" onClick={() => setQ('')}>
                      {t('urunPaneli.aramayiTemizle')}
                    </Button>
                  }
                >
                  {t('urunPaneli.aramaMetin')}
                </EmptyState>
              ) : (
                <EmptyState compact art="kategori" title={t('urunPaneli.kategoriBos')} />
              )}
            </div>
          )}
        </div>
      </div>
      <ProductAvailabilityDialog product={uzun} onClose={() => setUzunId(null)} />
    </div>
  );
}

/**
 * Son eklenenler: arama kutusunun hemen altında açılan kart (absolute; ızgarayı itmez, kapanınca ızgara kaymaz: kutudan
 * çıkan ilk dokunuş karta ya da sekmeye düşer), içinde tek satır hap düğmeler (en az 44 px), sığmayan şeritte kayar.
 * Karta basmak aramanın odağını almaz (onMouseDown): şerit kapanıp dokunuş boşa gitmez. Tükenen soluk, dokunulmaz ve
 * "Tükendi" yazar
 */
function SonEklenenler({ products, title, soldOut, onPick }: { products: ProductDTO[]; title: string; soldOut: string; onPick: (p: ProductDTO) => void }) {
  return (
    <section
      aria-label={title}
      className="absolute inset-x-0 top-full z-30 mt-1.5 min-w-0 rounded-[var(--r-tile)] border border-[var(--admin-border)] bg-surface px-2 pb-1 pt-2 shadow-[var(--shadow-pop)] dark:border-[var(--admin-border-strong)]"
      onMouseDown={(e) => e.preventDefault()}
    >
      <h3 className="mb-1 px-1 text-[13px] font-semibold text-muted">{title}</h3>
      <ol className="scroll-thin -mx-1 flex gap-2 overflow-x-auto px-1 pb-1 [mask-image:linear-gradient(to_right,#000_calc(100%-24px),transparent)]">
        {products.map((p) => {
          const label = p.shortName?.trim() || p.name;
          return (
            <li key={p.id} className="shrink-0">
              <button
                type="button"
                disabled={!p.active}
                onClick={() => onPick(p)}
                title={label}
                className="flex min-h-11 max-w-[220px] items-center gap-2 rounded-[var(--r-control)] border border-[var(--admin-border)] bg-surface px-3 text-left text-sm font-medium text-ink transition-colors duration-150 hover:border-[var(--admin-border-strong)] hover:bg-hover focus-visible:-outline-offset-2 active:bg-press disabled:opacity-50"
              >
                <span className="min-w-0 truncate">{label}</span>
                <span className="shrink-0 text-[13px] font-normal tabular-nums text-muted">{p.active ? tlShort(p.price) : soldOut}</span>
              </button>
            </li>
          );
        })}
      </ol>
    </section>
  );
}

/**
 * En çok satanlar (son 7 gün): yatay kaydırmalı ince şerit. Her öğe sıra rozeti, küçük görsel (yoksa baş harfler),
 * iri ad ve fiyat; dokunma alanı 56 px. Sığmayan öğeler şeritte kayar, sağ kenar solarak devamı belli olur
 */
function TopSellers({ products, images, onPick }: { products: ProductDTO[]; images: boolean; onPick: (p: ProductDTO) => void }) {
  const t = useT();
  return (
    <section aria-label={t('urunPaneli.cokSatan')} className="col-span-full min-w-0">
      <h3 className="mb-1.5 px-1 text-[13px] font-semibold text-muted">{t('urunPaneli.cokSatan')}</h3>
      <ol className="scroll-thin -mx-1 flex snap-x snap-proximity scroll-px-1 gap-2 overflow-x-auto px-1 pb-1.5 [mask-image:linear-gradient(to_right,#000_calc(100%-24px),transparent)]">
        {products.map((p, i) => (
          <li key={p.id} className="shrink-0 snap-start">
            <TopSeller p={p} rank={i + 1} image={images} onClick={() => onPick(p)} />
          </li>
        ))}
      </ol>
    </section>
  );
}

function TopSeller({ p, rank, image, onClick }: { p: ProductDTO; rank: number; image: boolean; onClick: () => void }) {
  const [broken, setBroken] = useState(false);
  const label = p.shortName?.trim() || p.name;
  const src = image && !broken ? thumbUrl(p) : null;
  const boot = useBoot();
  const hue = boot.categories.find((c) => c.id === p.categoryId)?.color;
  const heads = <span className="text-[13px] font-semibold text-muted">{initials(label, boot.profil?.ulke)}</span>;
  return (
    <button
      type="button"
      disabled={!p.active}
      onClick={onClick}
      aria-label={`${rank}. ${label}, ${tlShort(p.price)}`}
      className="flex min-h-14 w-[196px] items-center gap-2.5 rounded-[var(--r-tile)] border border-[var(--admin-border)] bg-surface py-1.5 pl-1.5 pr-3 text-left transition-colors duration-150 hover:border-[var(--admin-border-strong)] hover:bg-hover focus-visible:-outline-offset-2 active:bg-press disabled:opacity-50"
    >
      <span aria-hidden="true" className="relative grid size-11 shrink-0 place-items-center overflow-hidden rounded-[0.5rem] bg-surface-2">
        {src ? (
          <img src={src} alt="" loading="lazy" decoding="async" draggable={false} onError={() => setBroken(true)} className="absolute inset-0 m-auto max-h-full max-w-full" />
        ) : (
          // Görseller açıkken fotoğrafı olmayan (ya da yüklenemeyen) ürün küçük soluk logo gösterir; logo yoksa ve görseller
          // kapalıyken baş harfler (bugünkü gibi)
          image ? <IsletmeLogosu tone={hue} className="h-[17px]" fallback={heads} /> : heads
        )}
      </span>
      <span className="flex min-w-0 flex-1 flex-col">
        <span className="flex min-w-0 items-baseline gap-1.5">
          <span aria-hidden="true" className="tabular shrink-0 text-[11px] font-semibold text-[var(--admin-primary-ink)]">
            {rank}
          </span>
          {/* Şerit sabit enli: uzun ad kısalır, tam hali ipucunda (erişilebilir ad düğmede) */}
          <span className="truncate text-[14.5px] font-semibold leading-tight tracking-[-0.01em] text-ink" title={label}>
            {label}
          </span>
        </span>
        <span className="tabular pl-[calc(1ch+0.375rem)] text-[12.5px] font-medium text-muted">{tlShort(p.price)}</span>
      </span>
    </button>
  );
}

/**
 * Kategori satırı (yönetimin alt menüsüyle tek bileşen, operatör 20 Kas 2026: "componentleri bir yap, farklı olmasın"):
 * `.lp-menu-item`: tek renk ikon (adından eşlenir, yoksa etiket), ad, sağda ürün sayısı; üstüne gelince çok açık gri,
 * seçili mürekkep dolguda beyaz yazı ve kalın. Geniş ekranda alt menü kartında alt alta, darda yatay sekme şeridinde
 * (`strip`: seçili sekme görünür alana kaydırılır)
 */
function CategoryItem({ active, count, name, favorite, strip, onClick }: { active: boolean; count: number; name: string; favorite?: boolean; strip?: boolean; onClick: () => void }) {
  const t = useT();
  const ref = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (strip && active) ref.current?.scrollIntoView({ inline: 'nearest', block: 'nearest' });
  }, [strip, active]);
  const Icon = favorite ? Star : (categoryIcon(name) ?? Tag);
  return (
    <button ref={ref} type="button" role="tab" aria-selected={active} onClick={onClick} className={cn('lp-menu-item focus-visible:-outline-offset-2', strip && 'snap-start')}>
      <Icon aria-hidden="true" />
      {/* Şeritte yer dar: sık kullanılanlar yıldızla "Sık" */}
      <span className="min-w-0 flex-1 truncate" data-text={favorite && strip ? t('urunPaneli.sikKisa') : name}>
        {favorite && strip ? t('urunPaneli.sikKisa') : name}
      </span>
      {!strip && <span className="n">{count}</span>}
    </button>
  );
}

/**
 * Ürün kartı: dokununca eklenir (iki boyluda boy düğmeleri; zorunlu seçimi olan iki boylu ürün seçenek penceresiyle). Görselli düzende üstte sitedeki ürün fotoğrafı
 * (kırpılmadan sığar, yumuşak gri sahnede), görseli olmayan üründe işletmenin soluk logosu (yoksa adın baş harfleri). Seçenekli üründe köşede seçenek düğmesi;
 * durum (tükendi, son porsiyon) küçük rozet. Yetkiliye uzun basış (`onLongPress`): Tükendi / Satışa aç penceresi; uzun
 * basıştan sonra ürün eklenmez. Tükenen kartın düğmeleri kapalı olduğundan basışı kartın kendisi alır
 */
function ProductTile({
  p,
  withImage,
  onQuickAdd,
  onCustomize,
  onLongPress,
}: {
  p: ProductDTO;
  withImage: boolean;
  onQuickAdd: (p: ProductDTO, size: Size) => void;
  onCustomize: (p: ProductDTO, size: Size) => void;
  onLongPress?: (p: ProductDTO) => void;
}) {
  const t = useT();
  const boot = useBoot();
  const [broken, setBroken] = useState(false);
  // Fotoğraf (saydam köşesi yok) yuvarlatılır; dekupaj (saydam köşe) sahnede çerçevesiz durur
  const [photo, setPhoto] = useState(false);
  const soldOut = !p.active;
  // Açık gruplardan (asksOptions ve needsChoice ile aynı kaynak): tek grubu kapatılmış ürün hızlı eklenir, simgesi çıkmaz
  const hasOptions = productGroups(boot, p).length > 0;
  const label = p.shortName?.trim() || p.name;
  // Kart, boy düğmesi ve en çok satanlar şeridi aynı kuralla ekler ya da seçenek penceresini açar (productTap)
  const { twoSizes, ask, size: tapSize } = productTap(boot, p);
  const addSize = (size: Size) => (ask ? onCustomize(p, size) : onQuickAdd(p, size));
  const src = broken ? null : thumbUrl(p);
  // Görseli olmayan üründe sahne ve yer tutucu kategori renginin tonunda (kart ızgarada kategorisiyle tanınır)
  const hue = boot.categories.find((c) => c.id === p.categoryId)?.color;
  const basis = useUzunBasis(onLongPress ? () => onLongPress(p) : undefined);

  return (
    <div
      {...basis}
      data-product-tile={p.id}
      className={cn(
        // Sade karo (operatör 20 Kas 2026: "satış kısmını minimalist, temiz"): beyaz, saç teli çerçeve, köşe --r-tile;
        // gölge, kalkma ve süs şerit yok. Üstüne gelince çerçeve bir ton koyu, basılan parça hafif gri
        'group relative flex flex-col overflow-hidden rounded-[var(--r-tile)] border border-[var(--admin-border)] bg-surface transition-colors duration-150 hover:border-[var(--admin-border-strong)]',
        withImage ? 'min-h-[192px]' : 'min-h-[92px]',
        soldOut && 'opacity-50',
        // Uzun basışta metin seçilmesin, iOS'un bağlantı menüsü çıkmasın; kapalı düğme olay göndermediği için tükenen
        // kartta basış kartın kabına düşer
        onLongPress && 'select-none [-webkit-touch-callout:none]',
        onLongPress && soldOut && '[&_button]:pointer-events-none',
      )}
    >
      <button
        disabled={soldOut}
        onClick={() => addSize(tapSize)}
        aria-haspopup={ask ? 'dialog' : undefined}
        // İki boylu kartta ad tek satırsa düğme 41 px kalıyordu: dokunmatikte 44 (kart da pencereyi açabilir)
        className="flex min-h-11 flex-1 flex-col items-stretch text-left transition-colors duration-150 hover:bg-hover focus-visible:-outline-offset-2 active:bg-press disabled:hover:bg-transparent pointer-fine:min-h-0"
      >
        {withImage && (
          <span
            aria-hidden="true"
            // Sabit yükseklikte yumuşak sahne; görsel hiç kırpılmadan sığar (site fotoğrafları kare: geniş alanda
            // object-cover onları şeride kesip aşırı yakın gösteriyordu). Fotoğraf yuvarlak köşeli kare olarak ortada,
            // dekupaj sahnenin üstünde serbest durur; görseli olmayan üründe aynı alanda soluk logo (ya da baş harfler)
            className="relative mx-1.5 mt-1.5 grid h-[104px] place-items-center overflow-hidden rounded-[0.5rem] bg-surface-2 p-1.5"
            style={!src && hue ? { background: `color-mix(in oklab, ${hue} 12%, var(--surface-2))` } : undefined}
          >
            {src ? (
              <img
                src={src}
                alt=""
                loading="lazy"
                decoding="async"
                draggable={false}
                onError={() => setBroken(true)}
                onLoad={(e) => setPhoto(isOpaque(e.currentTarget))}
                // Görsel sabit: süs yakınlaşma yok; basılı durumu kartın kendi zemini verir
                // Mutlak konum + kenar boşluğu sınırları: görsel kendi oranını korur, sahnenin içinde ortalanır (ızgara hücresinde
                // max-h-full çözülmüyor, görsel taşıp kırpılıyordu)
                className={cn('absolute inset-1.5 m-auto max-h-[calc(100%-0.75rem)] max-w-[calc(100%-0.75rem)]', photo && 'rounded-[0.4rem] shadow-[0_1px_2px_rgb(13_16_18/0.12)]')}
              />
            ) : (
              // Sahnenin ortasında küçük, soluk logo (sahnenin yüksekliğinin ~%38'i); logo yoksa baş harfler
              <IsletmeLogosu
                tone={hue}
                className="h-10"
                fallback={
                  <span className="text-xl font-semibold tracking-tight text-[var(--admin-border-field)]/80" style={hue ? { color: `color-mix(in oklab, ${hue} 55%, var(--surface-2))` } : undefined}>
                    {initials(label, boot.profil?.ulke)}
                  </span>
                }
              />
            )}
          </span>
        )}
        <span className={cn('flex flex-1 flex-col items-start gap-1 px-3 pb-2.5', withImage ? 'pt-2' : 'justify-between pt-2.5')}>
          {/* Seçenek düğmesi sağ üstte: ad onun altına girmesin */}
          <span className={cn('line-clamp-2 text-[14.5px] font-semibold leading-[1.25] tracking-[-0.01em]', !withImage && hasOptions && 'pr-7')}>{label}</span>
          {/* Durum yalnız yazıyla (rozet kutusu yok): tükendi kırmızı, son porsiyon sarı */}
          {soldOut ? (
            <span className="text-[11px] font-medium text-[var(--admin-danger-ink)]">{t('urunPaneli.tukendi')}</span>
          ) : p.portionsLeft != null ? (
            <span className="tabular text-[11px] font-medium text-[var(--admin-warning)]">{t('urunPaneli.son', { sayi: p.portionsLeft })}</span>
          ) : null}
          {/* Tek boylu üründe fiyat dipte; kartın tamamı ekler (ayrı ekle işareti yok) */}
          {!twoSizes && <span className="tabular mt-auto text-[15px] font-semibold tracking-[-0.01em] text-ink">{tlShort(p.price)}</span>}
        </span>
      </button>
      {hasOptions && (
        <button
          disabled={soldOut}
          onClick={() => onCustomize(p, tapSize)}
          aria-label={t('urunPaneli.secenekleri', { ad: label })}
          title={t('urunPaneli.secenekler')}
          className="absolute right-0 top-0 grid size-11 place-items-center text-muted transition-colors duration-150 hover:text-ink focus-visible:-outline-offset-2 active:text-primary-ink"
        >
          {/* Seçenekler: zeminsiz soluk simge (fotoğrafın üstünde okunsun diye beyaz daire); dokunma alanı 44 px */}
          <span className={cn('grid size-7 place-items-center rounded-full', withImage && 'bg-surface/90 shadow-[0_1px_3px_rgb(13_16_18/0.18)] backdrop-blur-sm')}>
            <SlidersHorizontal className="size-4" />
          </span>
        </button>
      )}
      {twoSizes && (
        // İki boy kartın dibinde ikiye bölünmüş sade şerit: üstte saç teli, ortada ayraç; dokununca zemin bir ton koyulaşır
        <div className="grid grid-cols-2 divide-x divide-[var(--admin-divider)] border-t border-[var(--admin-divider)]">
          <SizeButton disabled={soldOut} dialog={ask} label={hazirAd('boy', boot.settings.sizeLabels.M)} price={p.price} onClick={() => addSize('M')} />
          <SizeButton disabled={soldOut} dialog={ask} label={hazirAd('boy', boot.settings.sizeLabels.L)} price={p.priceL!} onClick={() => addSize('L')} />
        </div>
      )}
    </div>
  );
}

function SizeButton({ label, price, onClick, disabled, dialog }: { label: string; price: number; onClick: () => void; disabled?: boolean; dialog?: boolean }) {
  return (
    <button
      disabled={disabled}
      onClick={onClick}
      aria-label={`${label} ${tlShort(price)}`}
      aria-haspopup={dialog ? 'dialog' : undefined}
      className="flex min-h-11 flex-col items-center justify-center gap-px py-1.5 leading-tight transition-colors duration-150 hover:bg-[var(--k-well)] focus-visible:-outline-offset-2 active:bg-[var(--k-well-2)] disabled:hover:bg-transparent pointer-fine:min-h-10"
    >
      <span className="text-[11px] font-medium text-muted">{label}</span>
      <span className="tabular text-[14px] font-semibold text-ink">{tlShort(price)}</span>
    </button>
  );
}
