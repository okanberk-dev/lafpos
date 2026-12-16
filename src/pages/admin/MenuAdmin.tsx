import { useEk, useKapi } from '@/lib/profilKapisi';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Ban, CircleCheck, Coffee, ExternalLink, Eye, EyeOff, Globe, Pencil, Plus, RefreshCw, Save, Star, Trash2 } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'react-router';
import { netMarginPct, paraKesri, paraSimgesi, parseTL, tl, tlPlain } from '@shared/money';
import { type Ulke, ulkeBuyukHarf } from '@shared/profil';
import { type AvailabilityResultDTO, availabilityNotice } from '@shared/tukendi';
import type { ProductDTO } from '@shared/types';
import { menudenKaldirildi, panelMagazaUrunu, panelUrunAdresi, siteMenuIdOf, urunDuzenlemeYeri } from '@shared/urun-kaynagi';
import { type KisimRaporu, oranUyarisi } from '@shared/okc-kisim';
import { etkinVarsayilanVergiOrani, etkinVergiKodlari, etkinVergiKodu, etkinVergiOranlari, oranSecenekleri } from '@shared/vergi';
import { vergiEtiketi } from '@shared/vergi-etiketi';
import { magazaDegisenAlanlar, NITELIK_ADI_EN_COK, NITELIK_DEGERI_EN_COK, NITELIK_EN_COK, nitelikAnahtari, niteliklerOzeti, SATIS_BIRIMLERI, satisBirimiMi, URUN_KODU_EN_COK } from '@shared/urun-alanlari';
import { cevir } from '@shared/dil';
import { newGroupDraft, OptionGroupEditor } from '@/components/admin/OptionGroupEditor';
import { ActionMenu, ActionRow, ActionRows, Badge, Card, CARD, CODE, type Column, DataTable, EmptyState, PageHeader, QuickLook, SearchField, SetupNotes, StatusTabs, TableSkeleton } from '@/components/admin/ui';
import { Button, buttonClass, IconButton } from '@/components/ui/Button';
import { confirmDialog } from '@/components/ui/Confirm';
import { Chip, Field, Input, Label, Select, Toggle } from '@/components/ui/Field';
import { Modal } from '@/components/ui/Modal';
import { ErrorState, Notice } from '@/components/ui/misc';
import { del, errorMessage, get, patch, post, put } from '@/lib/api';
import { useCan } from '@/lib/auth';
import { useBoot } from '@/lib/boot';
import { cn } from '@/lib/cn';
import { useFinePointer, useMediaQuery } from '@/lib/hooks';
import { fold } from '@/lib/shell';
import { REMOTE } from '@/lib/remote';
import { toast } from '@/lib/toast';
import { menuyuYenile } from '@/lib/menuYenile';
import { type Ceviri, useT } from '@/lib/dil';

interface AdminMenu {
  categories: { id: string; name: string; color: string; stationId: string | null; sort: number; active: boolean; extSource: string | null; customizable: boolean }[];
  products: ProductDTO[];
  optionGroups: { id: string; name: string; kind: string; extSource: string | null; active: boolean }[];
  /** Asil yönetim panelinden gelmiş ürünün adı ve fiyatı kasada düzenlenir mi (kip `site`); eski sunucu göndermez: kilitli */
  panelUrunleriKasada?: boolean;
}
interface Preview {
  status: 'degismedi' | 'onizleme' | 'uygulandi';
  preview?: { changes: { kind: string; productId: string | null; extId: string; name: string; detail: string }[]; newCategories: string[]; itemCount: number; siteUpdatedAt: string | null };
  result?: { created: number; updated: number; deactivated: number };
  /** İmzalı panel alınamadı: fiyat ve ürünler uygulanır, Satışta bilgisi değişmez */
  warning?: string;
}
type Category = AdminMenu['categories'][number];
/**
 * Durum sekmeleri yalnız satış durumu; kaynak (siteden, panelden, yerel) ayrı süzgeç: ikisi aynı ürünü kesişen iki boyut.
 * "Kaldırılanlar" (K8): şubenin menüsünden kaldırılan ürünler (`extRemovedAt`); öbür sekmelerde yoklar, satış ekranında da
 */
type Tab = 'tumu' | 'satista' | 'tukendi' | 'gizli' | 'kaldirilan';
type Source = '' | 'site' | 'panel' | 'yerel';

/** Ürünü kim yönetiyor: site eşitlemesi, Asil yönetim paneli ya da kasa (yerel) */
const sourceOf = (p: { extSource: string | null }): Exclude<Source, ''> => (p.extSource === 'panel' ? 'panel' : p.extSource ? 'site' : 'yerel');
const SOURCE_LABEL: Record<Exclude<Source, ''>, string> = { site: 'Siteden', panel: 'Panelden', yerel: 'Yerel' };

const CHANGE_LABEL: Record<string, string> = {
  yeni: 'Yeni',
  fiyat: 'Fiyat',
  ad: 'Ad',
  kdv: 'KDV',
  boy: 'Boy',
  kalkti: 'Satışta değil',
  geri: 'Yeniden satışta',
  kaldirildi: 'Menüden kaldırıldı',
  menude: 'Yeniden menüde',
  diger: 'Diğer',
};

const status = (p: ProductDTO) =>
  menudenKaldirildi(p)
    ? { tone: 'neutral' as const, label: 'Menüden kaldırıldı' }
    : p.hidden
    ? { tone: 'neutral' as const, label: 'POS’ta gizli' }
    : p.active
      ? { tone: 'success' as const, label: 'Satışta' }
      : { tone: 'danger' as const, label: p.soldOutBy === 'site' ? 'Sitede satışta değil' : 'Tükendi' };

/**
 * Ürünün baş harfleri kategori renginin açık tonunda (kasadaki ürün kartıyla aynı dil): dolu renk ve beyaz harf
 * listenin en yüksek sesiydi, açık seçilmiş kategori renginde de okunmazdı. Harf, kategori rengiyle mürekkebin
 * karışımı: iki temada ve her renkte okunur. Büyük harf şubenin ülkesinin kuralıyla (Kenya'da "iced tea" → "IT")
 */
function ProductMark({ name, color, ulke }: { name: string; color: string; ulke?: Ulke }) {
  return (
    <span
      aria-hidden="true"
      className="grid size-9 shrink-0 place-items-center rounded-lg text-xs font-semibold"
      style={
        color
          ? { background: `color-mix(in oklab, ${color} 14%, var(--admin-surface-2))`, color: `color-mix(in oklab, ${color} 45%, var(--admin-text))` }
          : { background: 'var(--admin-panel)', color: 'var(--admin-text-soft)' }
      }
    >
      {ulkeBuyukHarf(
        name
          .split(/\s+/)
          .filter(Boolean)
          .slice(0, 2)
          .map((w) => w[0])
          .join(''),
        ulke,
      )}
    </span>
  );
}

/** Boş hücre: tire değil, kitin soluk uzun çizgisi */
/** Ürünün kaynağı ve öteki adları (tek satır): dar sütunda kısalır, tam hali ipucunda */
export function ProductSource({ p, magaza = false }: { p: ProductDTO; magaza?: boolean }) {
  // Mağaza kasasında (KP-13) stok kodu ve nitelik özeti de ("NV-BEJ-200 · Beige · 200x220"): çeşitler listede ayrılır. Satır
  // mağaza kasasında seçili dilde; kafe kasasında Türkçe kalır (ekranın geri kalanıyla birlikte çevrilir)
  const secili = useT();
  const t: Ceviri = magaza ? secili : (k, d) => cevir('tr', k, d);
  const text = [
    t(`magazaUrun.kaynak.${sourceOf(p)}`),
    magaza && p.sku,
    magaza && niteliklerOzeti(p.attributes),
    p.shortName && t('magazaUrun.kisaAd', { ad: p.shortName }),
    p.posName && t('magazaUrun.panelAdi', { ad: p.posName }),
  ]
    .filter(Boolean)
    .join(' · ');
  return (
    <span className="block truncate text-xs text-[var(--admin-text-mute)]" title={text}>
      {text}
    </span>
  );
}

const EMPTY = <span className="text-[var(--admin-text-mute)]">—</span>;

/**
 * Ürünler (Innex): durum sekmeleri sayılı, tek satır araç çubuğu, kart içinde tablo, satıra tıklayınca sağdan
 * hızlı bakış ve düzenleme (Innex §3 fikir 8). Siteden gelen ürünün adı, fiyatı, boyu ve KDV'si sitede değişir;
 * burada kasa alanları düzenlenir. Adres ?urun=<id> ile açılır, geri tuşu çekmeceyi kapatır.
 */
/** "a, b ve c" */
const veIle = (p: string[]) => (p.length < 2 ? (p[0] ?? '') : `${p.slice(0, -1).join(', ')} ve ${p[p.length - 1]}`);

export default function MenuAdmin() {
  const boot = useBoot();
  const can = useCan();
  const qc = useQueryClient();
  const [params, setParams] = useSearchParams();
  const data = useQuery({ queryKey: ['admin', 'menu'], queryFn: () => get<AdminMenu>('/admin/menu') });
  // Şube profilinin kapıları (KP-12): mağaza şubesinde istasyon, porsiyon ve seçenek grubu sözü geçmez
  const istasyonAcik = useKapi('mutfak');
  const porsiyonAcik = useKapi('porsiyon');
  const secenekAcik = useKapi('secenek');
  // Mağaza ürün alanları (KP-13): yalnız mağaza kasasında listede stok kodu ve nitelikler, aramada barkod ve stok kodu
  const magaza = useEk('magazaUrun');
  const t = useT();
  const [tab, setTab] = useState<Tab>('tumu');
  const [catId, setCatId] = useState('');
  const [source, setSource] = useState<Source>('');
  // Kaynak seçimi telefonda gizli (sm altında, Tailwind'in sm'i 40rem): gizliyken süzmez. Yoksa yatay tutulan telefonda
  // seçilen "Yerel" dikeye dönünce görünür bir denetim olmadan listeyi süzmeye devam eder, siteden gelen ürünler
  // kaybolmuş görünürdü
  const sourceShown = useMediaQuery('(min-width: 40rem)');
  const [q, setQ] = useState('');
  const [preview, setPreview] = useState<Preview | null>(null);
  const [syncing, setSyncing] = useState(false);
  const openId = params.get('urun');
  const refresh = () => {
    qc.invalidateQueries({ queryKey: ['admin', 'menu'] });
    qc.invalidateQueries({ queryKey: ['bootstrap'] });
  };
  const open = (id: string | null) => {
    const next = new URLSearchParams(params);
    if (id) next.set('urun', id);
    else next.delete('urun');
    setParams(next, { replace: !id && !!openId });
  };

  const all = useMemo(() => data.data?.products ?? [], [data.data]);
  const cats = data.data?.categories ?? [];
  const catOf = (p: ProductDTO) => cats.find((c) => c.id === p.categoryId);
  // Şubenin menüsünden kaldırılanlar yalnız kendi sekmesinde (satış ekranında da yoklar)
  const onMenu = useMemo(() => all.filter((p) => !menudenKaldirildi(p)), [all]);
  const counts = {
    tumu: onMenu.length,
    satista: onMenu.filter((p) => p.active && !p.hidden).length,
    tukendi: onMenu.filter((p) => !p.active && !p.hidden).length,
    gizli: onMenu.filter((p) => p.hidden).length,
    kaldirilan: all.length - onMenu.length,
    site: all.filter((p) => sourceOf(p) === 'site').length,
    panel: all.filter((p) => sourceOf(p) === 'panel').length,
    yerel: all.filter((p) => sourceOf(p) === 'yerel').length,
  };
  // Kaynak süzgeci yalnız en az iki tür varken (site bağlantısı yokken her ürün yereldir) ve seçimi göründüğü genişlikte
  const bySource = [counts.site, counts.panel, counts.yerel].filter((n) => n > 0).length > 1;
  const src: Source = bySource && sourceShown ? source : '';
  const rows = useMemo(() => {
    const k = fold(q.trim());
    return all.filter((p) => {
      // lafmaliyet adı da aranır (yer tutucuda yazmasa da)
      if (k && !fold(`${p.name} ${p.shortName ?? ''} ${p.posName ?? ''}${magaza ? ` ${p.barcode ?? ''} ${p.sku ?? ''}` : ''}`).includes(k)) return false;
      if (catId && p.categoryId !== catId) return false;
      if (src && sourceOf(p) !== src) return false;
      if (tab === 'kaldirilan') return menudenKaldirildi(p);
      if (menudenKaldirildi(p)) return false;
      if (tab === 'satista') return p.active && !p.hidden;
      if (tab === 'tukendi') return !p.active && !p.hidden;
      if (tab === 'gizli') return p.hidden;
      return true;
    });
  }, [all, q, catId, src, tab, magaza]);
  // Porsiyon sütunu yalnız günlük porsiyonu izlenen ürün varken (yoksa baştan sona boş sütun)
  const portions = porsiyonAcik && all.some((p) => p.portionsLeft != null);

  const availability = async (p: ProductDTO, active: boolean) => {
    try {
      const r = await post<AvailabilityResultDTO>(`/sync/products/${p.id}/availability`, { active });
      const notice = availabilityNotice(p.name, active, r, { admin: true });
      toast[notice.tone](notice.text);
      refresh();
    } catch (e) {
      toast.err(errorMessage(e));
    }
  };
  const quick = async (p: ProductDTO, body: Record<string, unknown>, done?: string) => {
    try {
      await patch(`/admin/products/${p.id}`, body);
      if (done) toast.ok(done);
      refresh();
    } catch (e) {
      toast.err(errorMessage(e));
    }
  };
  // "Asil yönetim panelinde aç" (K8, M-A4'ün kalanı): yeni sekmede panelin Ürünler'i, ürünün kimliğiyle
  const panelLink = (p: ProductDTO) => {
    const href = panelUrunAdresi(p, boot.integrations.panel);
    return href ? [{ key: 'panel', label: 'Asil yönetim panelinde aç', icon: <ExternalLink />, onSelect: () => void window.open(href, '_blank', 'noopener,noreferrer') }] : [];
  };
  const syncPreview = async () => {
    setSyncing(true);
    try {
      setPreview(await post<Preview>('/sync/menu/preview'));
    } catch (e) {
      toast.err(errorMessage(e));
    } finally {
      setSyncing(false);
    }
  };
  const syncApply = async () => {
    setSyncing(true);
    try {
      const r = await post<Preview>('/sync/menu/apply');
      if (r.warning) toast.warn(`Menü eşitlendi; ${r.warning}`);
      else toast.ok(r.status === 'degismedi' ? 'Site menüsü değişmemiş' : `Menü eşitlendi: ${r.result?.created ?? 0} yeni, ${r.result?.updated ?? 0} güncel`);
      setPreview(null);
      refresh();
    } catch (e) {
      toast.err(errorMessage(e));
    } finally {
      setSyncing(false);
    }
  };

  const selected = openId && openId !== 'yeni' ? all.find((p) => p.id === openId) ?? null : null;
  const cat = cats.find((c) => c.id === catId);

  const columns: Column<ProductDTO>[] = [
    {
      key: 'urun',
      header: 'Ürün',
      cell: (p) => (
        <span className="flex items-center gap-3">
          <ProductMark name={p.name} color={catOf(p)?.color ?? ''} ulke={boot.profil?.ulke} />
          <span className="min-w-0">
            <span className="flex items-center gap-1.5 font-medium text-[var(--admin-text)]">
              {/* Gizli ürün soluk değil (metin AA altına, ⋯ devre dışı görünürdü): ikon ve sakin ad; durum rozeti de söyler */}
              <span className={cn('truncate', p.hidden && 'text-[var(--admin-text-soft)]')} title={p.name}>
                {p.name}
              </span>
              {p.hidden && <EyeOff role="img" aria-label="POS’ta gizli" className="size-3.5 shrink-0 text-[var(--admin-text-mute)]" />}
              {p.favorite && <Star aria-label="Sık kullanılan" className="size-3.5 shrink-0 fill-[var(--admin-warning)] text-[var(--admin-warning)]" />}
            </span>
            <ProductSource p={p} magaza={magaza} />
          </span>
        </span>
      ),
    },
    { key: 'kategori', header: 'Kategori', cell: (p) => <span className="whitespace-nowrap text-[var(--admin-text-soft)]">{catOf(p)?.name ?? EMPTY}</span>, hideOnPhone: true, hideBelow: 'xl' },
    {
      key: 'fiyat',
      header: 'Fiyat',
      align: 'right',
      cell: (p) => (
        <span className="whitespace-nowrap tabular-nums">
          {tl(p.price)}
          {p.priceL != null && <span className="text-[var(--admin-text-mute)]"> / {tl(p.priceL)}</span>}
          {can('rapor.maliyet') && p.cost != null && <span className="block text-xs text-[var(--admin-text-mute)]">maliyet {tl(p.cost)}</span>}
        </span>
      ),
    },
    // Vergi kodlu şubede (KP-6b) kod etiketiyle ("VAT B 16%", "Exempt"); Türkiye'de bugünkü gibi oran
    { key: 'kdv', header: 'KDV', align: 'right', cell: (p) => <span className="tabular-nums">{p.taxCode ? vergiEtiketi({ rate: p.kdvRate, code: p.taxCode }) : <>%{p.kdvRate}</>}</span>, hideOnPhone: true, hideBelow: 'lg' },
    ...(portions ? [{ key: 'porsiyon', header: 'Porsiyon', align: 'right' as const, cell: (p: ProductDTO) => <span className="tabular-nums">{p.portionsLeft ?? EMPTY}</span>, hideOnPhone: true, hideBelow: 'lg' as const }] : []),
    { key: 'durum', header: 'Durum', cell: (p) => <Badge tone={status(p).tone}>{status(p).label}</Badge> },
  ];

  const siteUrl = boot.integrations.laffogatoUrl;
  // Menünün kaynağı panelle paylaşılıyorsa siteden gelen ürünün yeri laffogato.net'in panelinin yanında Asil yönetim paneli de
  const kip = boot.integrations.menuKipi;
  const [yenileniyor, setYenileniyor] = useState(false);
  const yenile = async () => {
    setYenileniyor(true);
    await menuyuYenile(qc);
    setYenileniyor(false);
  };
  // Sitede ya da (geçiş döneminde) Asil yönetim panelinde az önce değişeni hemen alır; her kullanıcı (sunucu 30 sn'de bir)
  const refreshButton = boot.integrations.menuYenile ? (
    <Button icon={<RefreshCw className="size-4" />} loading={yenileniyor} onClick={() => void yenile()}>
      Menüyü yenile
    </Button>
  ) : null;
  const localButton = (primary: boolean) => (
    <Button variant={primary ? 'primary' : 'secondary'} icon={<Plus className="size-4" />} onClick={() => open('yeni')}>
      Yerel ürün
    </Button>
  );
  // Kasada değişen alanlar (başlık ve notlar); mağazada istasyon ve porsiyon yok
  const kasaAlanlari = [istasyonAcik && 'istasyon', 'kısa ad', porsiyonAcik && 'porsiyon'].filter((x): x is string => !!x);
  const header = (
    <PageHeader
      title="Ürünler"
      description={
        siteUrl
          ? `Ad, fiyat ve KDV ${urunDuzenlemeYeri('laffogato', kip)} değişir; burada ${veIle(['satış durumu', ...kasaAlanlari])}`
          : // Site bağı olmayan kasa (DS-2): site sözü geçmez; menü panelden geliyorsa onu söyler
            kip === 'panel'
            ? `Ad, fiyat ve KDV ${urunDuzenlemeYeri('panel', kip)} değişir; burada ${veIle(['satış durumu', ...kasaAlanlari, 'yerel ürünler'])}`
            : `S${veIle(['satış durumu', ...kasaAlanlari, 'yerel ürünler']).slice(1)}`
      }
      actions={
        // Site bağlantısı yokken (LAFFOGATO_URL, varsayılan kapalı) eşitleme hep "kurulmadı" der ve sitede eklenen ürün
        // kasaya gelmez: iki düğme de yok, çalışan tek eylem (Yerel ürün) birincil olur
        siteUrl ? (
          <>
            {refreshButton}
            <Button icon={<RefreshCw className="size-4" />} loading={syncing} onClick={syncPreview}>
              Siteyle eşitle
            </Button>
            {localButton(false)}
            <a href={`${siteUrl.replace(/\/+$/, '')}/admin/menu/yeni`} target="_blank" rel="noreferrer" className={buttonClass('primary')}>
              <ExternalLink className="size-4" aria-hidden="true" />
              Sitede ürün ekle
            </a>
          </>
        ) : (
          <>
            {refreshButton}
            {localButton(true)}
          </>
        )
      }
    />
  );
  // Başlık ve eylemler hemen görünür; liste gelene dek tablo iskeleti
  if (data.isPending)
    return (
      <>
        {header}
        <TableSkeleton />
      </>
    );
  if (data.isError && !data.data)
    return (
      <>
        {header}
        <ErrorState className={CARD} title="Ürünler alınamadı" error={data.error} onRetry={() => void data.refetch()} retrying={data.isFetching} />
      </>
    );
  const clearFilters = () => {
    setQ('');
    setCatId('');
    setSource('');
    setTab('tumu');
  };

  return (
    <>
      {header}

      <StatusTabs
        label="Ürün durumu"
        value={tab}
        onChange={setTab}
        tabs={[
          { value: 'tumu', label: 'Tümü', count: counts.tumu },
          { value: 'satista', label: 'Satışta', count: counts.satista },
          { value: 'tukendi', label: 'Tükendi', count: counts.tukendi },
          { value: 'gizli', label: 'POS’ta gizli', count: counts.gizli },
          // Yalnız kaldırılan ürün varken (ya da sekme seçiliyken): sitesiz kasada boş sekme olmasın
          ...(counts.kaldirilan > 0 || tab === 'kaldirilan' ? [{ value: 'kaldirilan' as const, label: 'Kaldırılanlar', count: counts.kaldirilan }] : []),
        ]}
      />

      <div className="mb-3 flex flex-wrap items-center gap-2">
        <SearchField value={q} onChange={setQ} placeholder={magaza ? t('magazaUrun.ara') : 'Ürün ya da kısa ad ara'} label={magaza ? t('magazaUrun.araEtiket') : 'Ürün ara'} />
        <label className="min-w-0 flex-1 sm:w-56 sm:flex-none">
          <span className="sr-only">Kategori</span>
          <Select value={catId} onChange={(e) => setCatId(e.target.value)} className="[[data-area=admin]_&]:pointer-fine:h-9">
            <option value="">Bütün kategoriler</option>
            {cats.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
                {c.active ? '' : ' (gizli)'}
              </option>
            ))}
          </Select>
        </label>
        {/* Telefonda yok: iki seçim kutusu yan yana sığmaz; satır kartı kaynağı zaten yazar ("Siteden", "Yerel"). Gizliyken
            seçili kaynak da süzmez (sourceShown) */}
        {bySource && (
          <label className="hidden min-w-0 sm:block sm:w-44">
            <span className="sr-only">Kaynak</span>
            <Select value={source} onChange={(e) => setSource(e.target.value as Source)} className="[[data-area=admin]_&]:pointer-fine:h-9">
              <option value="">{counts.panel > 0 ? 'Bütün kaynaklar' : 'Siteden ve yerel'}</option>
              {counts.site > 0 && <option value="site">Siteden ({counts.site})</option>}
              {counts.panel > 0 && <option value="panel">Panelden ({counts.panel})</option>}
              {counts.yerel > 0 && <option value="yerel">Yerel ({counts.yerel})</option>}
            </Select>
          </label>
        )}
        <span className="ml-auto text-xs text-[var(--admin-text-mute)] tabular-nums">{rows.length} ürün</span>
      </div>

      {cat && (
        <CategoryBar
          // Kategori değişince renk taslağı taşınmasın (bekleyen renk öteki kategoriye yazılmasın)
          key={cat.id}
          cat={cat}
          onChange={(body) =>
            patch(`/admin/categories/${cat.id}`, body).then(
              () => {
                refresh();
                // Bütün kasalarda kategoriyi gizler ya da açar: sessiz kalmaz
                if ('active' in body) toast.ok(body.active ? `${cat.name} POS’ta yeniden görünüyor` : `${cat.name} POS’ta gizlendi; ürünleri kasada görünmez`);
                return true;
              },
              (e) => {
                toast.err(errorMessage(e));
                return false;
              },
            )
          }
        />
      )}

      <DataTable
        caption="Ürünler"
        rows={rows}
        columns={columns}
        rowKey={(p) => p.id}
        onOpen={(p) => open(p.id)}
        selectedKey={openId}
        phoneTitle={(p) => columns[0].cell(p)}
        phoneMeta={(p) => (
          <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
            <Badge tone={status(p).tone}>{status(p).label}</Badge>
            {/* Fiyat satır kartının rakamı: mürekkepte ve orta kalın (masaüstündeki Fiyat sütunu gibi), L fiyatı soluk */}
            <span className="font-medium tabular-nums text-[var(--admin-text)]">
              {tl(p.price)}
              {p.priceL != null && <span className="font-normal text-[var(--admin-text-mute)]"> / {tl(p.priceL)}</span>}
            </span>
          </span>
        )}
        actions={(p) => (
          <ActionMenu
            label={`${p.name} eylemleri`}
            items={[
              { key: 'ac', label: 'Hızlı bakış ve düzenle', icon: <Pencil />, onSelect: () => open(p.id) },
              // Şubenin menüsünden kaldırılan ürün kasadan satışa açılmaz (menüye geri konunca eşitleme açar)
              ...(menudenKaldirildi(p)
                ? []
                : [
                    p.active
                      ? { key: 'tukendi', label: 'Tükendi işaretle', icon: <Ban />, onSelect: () => availability(p, false) }
                      : { key: 'satis', label: 'Satışa aç', icon: <CircleCheck />, onSelect: () => availability(p, true) },
                    { key: 'sik', label: p.favorite ? 'Sık kullanılandan çıkar' : 'Sık kullanılana ekle', icon: <Star />, onSelect: () => quick(p, { favorite: !p.favorite }) },
                    { key: 'gizle', label: p.hidden ? 'POS’ta göster' : 'POS’ta gizle', icon: p.hidden ? <Eye /> : <EyeOff />, onSelect: () => quick(p, { hidden: !p.hidden }) },
                  ]),
              // Paneldeki ürün kartına (M-A4; `extId` ile): panelden ya da siteden gelen üründe, panel bağlıyken
              ...panelLink(p),
            ]}
          />
        )}
        empty={
          all.length === 0 ? (
            // İlk kurulum: süzgeç değil, menü boş; ürünün nereden geleceğini söyler
            <EmptyState
              icon={<Coffee />}
              title="Menüde ürün yok"
              action={
                siteUrl ? (
                  <Button variant="primary" icon={<RefreshCw className="size-4" />} loading={syncing} onClick={syncPreview}>
                    Siteyle eşitle
                  </Button>
                ) : (
                  <Button variant="primary" icon={<Plus className="size-4" />} onClick={() => open('yeni')}>
                    Yerel ürün ekle
                  </Button>
                )
              }
            >
              {siteUrl
                ? `Ürünler ${urunDuzenlemeYeri('laffogato', kip)} eklenir; eşitleyince buraya gelir`
                : kip === 'panel'
                  ? `Ürünler ${urunDuzenlemeYeri('panel', kip)} eklenir; gün açıkken kasaya gelir`
                  : 'Kasada satılan ürünleri yerel ürün olarak ekleyin'}
            </EmptyState>
          ) : (
            <EmptyState art="arama" title={q.trim() ? `“${q.trim()}” ile eşleşen ürün yok` : 'Bu süzgeçte ürün yok'} action={<Button onClick={clearFilters}>Süzgeci temizle</Button>}>
              Aramayı ya da süzgeçleri değiştirin
            </EmptyState>
          )
        }
      />

      <div className="mt-4">
        <SetupNotes summary="Menü nasıl çalışır">
          {siteUrl ? (
            <>
              <p>Ürünler {urunDuzenlemeYeri('laffogato', kip)} eklenir; site, uygulama ve kasa aynı menüyü okur. Süt, şurup ve shot site kodundaki sabit listeden gelir; kasaya özel seçenek grubu Seçenekler’de ya da ürünün çekmecesinde (Yeni grup) açılır.</p>
              <p>Yerel ürün yalnız kafede satılan hizmetler içindir (karaoke, etkinlik ücreti gibi).</p>
              <p>
                Site bağlantısı (<code className={CODE}>LAFFOGATO_URL</code>) yoksa sitede eklenen ürün kasaya gelmez. Ayrıntı: <code className={CODE}>docs/06-TEK-SISTEM.md</code>
              </p>
            </>
          ) : (
            <>
              <p>
                {kip === 'panel' ? `Ürünler ${urunDuzenlemeYeri('panel', kip)} eklenir; kasa panelin menüsünü gün açıkken alır.` : 'Ürünler kasada yerel ürün olarak eklenir.'}
                {secenekAcik && ' Seçenek grubu Seçenekler’de ya da ürünün çekmecesinde (Yeni grup) açılır.'}
              </p>
              <p>{`T${veIle(['tükendi', ...kasaAlanlari]).slice(1)} her zaman kasada değişir.`}</p>
            </>
          )}
        </SetupNotes>
      </div>

      {(selected || openId === 'yeni') && (
        <ProductDrawer
          key={openId}
          product={selected}
          cats={cats}
          groups={data.data?.optionGroups ?? []}
          panelUrunleriKasada={data.data?.panelUrunleriKasada === true}
          onClose={() => open(null)}
          onSaved={() => {
            refresh();
            open(null);
          }}
          onAvailability={availability}
          onQuick={quick}
          onGroupCreated={refresh}
        />
      )}

      <Modal
        open={!!preview}
        onClose={() => setPreview(null)}
        size="lg"
        title="Site menüsü"
        subtitle={preview?.status === 'degismedi' ? 'Son eşitlemeden beri sitede değişiklik yok' : `${preview?.preview?.itemCount ?? 0} ürün · ${preview?.preview?.changes.length ?? 0} değişiklik`}
        footer={
          // Telefonda eşit genişlikte düğmeler (onay penceresi gibi); geniş ekranda sağa yaslı
          <div className="flex justify-end gap-2 max-sm:[&>*]:flex-1">
            <Button onClick={() => setPreview(null)}>Kapat</Button>
            {preview?.status === 'onizleme' && (
              <Button variant="primary" loading={syncing} onClick={syncApply}>
                Değişiklikleri uygula
              </Button>
            )}
          </div>
        }
      >
        {/* Gövde payı pencerenin başlık ve alt şeridiyle aynı (20, genişte 24): içerik başlıkla aynı hizada başlar */}
        <div className="px-5 py-4 sm:px-6">
          {preview?.warning ? (
            <Notice tone="warn" className="mb-3">
              {preview.warning}
            </Notice>
          ) : null}
          {preview?.preview?.newCategories.length ? (
            <p className="mb-3 text-sm text-[var(--admin-text-soft)]">
              Yeni kategoriler: <span className="font-medium text-[var(--admin-text)]">{preview.preview.newCategories.join(', ')}</span>
            </p>
          ) : null}
          {preview?.preview?.changes.length ? (
            // Kart içindeki karo (köşe --r-tile); satır tablo satırı gibi en az 44 px, uzun ad dar ekranda kırılır
            <ul className="divide-y divide-[var(--admin-divider)] rounded-[var(--r-tile)] border border-[var(--admin-border)]">
              {preview.preview.changes.map((ch) => (
                <li key={`${ch.extId}-${ch.kind}`} className="flex min-h-11 items-center gap-3 px-3.5 py-2.5 text-sm">
                  <Badge tone={ch.kind === 'yeni' || ch.kind === 'geri' ? 'success' : ch.kind === 'kalkti' ? 'danger' : 'warning'}>{CHANGE_LABEL[ch.kind] ?? ch.kind}</Badge>
                  <span className="min-w-0 flex-1 break-words font-medium text-[var(--admin-text)]">{ch.name}</span>
                  <span className="shrink-0 text-right text-[13px] tabular-nums text-[var(--admin-text-mute)]">{ch.detail}</span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-sm text-[var(--admin-text-mute)]">AsilPOS menüsü sitedekiyle aynı</p>
          )}
        </div>
      </Modal>
    </>
  );
}

function CategoryBar({ cat, onChange }: { cat: Category; onChange: (b: Record<string, unknown>) => Promise<boolean> }) {
  const boot = useBoot();
  // Mağaza şubesinde bar ve mutfak ekranı yok (KP-12): kategorinin istasyonu sorulmaz
  const istasyonAcik = useKapi('mutfak');
  // Renk seçici sürüklerken her harekette olay verir: renk taslakta kalır, el durunca (400 ms) bir kez yazılır. Sunucunun
  // rengi taslağa yetişene dek taslak gösterilir (seçici arada eski renge zıplamaz); yazılamazsa sunucununkine döner
  const [draft, setDraft] = useState<string | null>(null);
  const latest = useRef(onChange);
  useEffect(() => {
    latest.current = onChange;
  });
  useEffect(() => {
    if (draft == null) return;
    if (draft.toLowerCase() === cat.color.toLowerCase()) {
      setDraft(null);
      return;
    }
    const t = setTimeout(() => void latest.current({ color: draft }).then((ok) => !ok && setDraft(null)), 400);
    return () => clearTimeout(t);
  }, [draft, cat.color]);
  const color = draft ?? cat.color;
  return (
    // Kategorinin adı solda, ayarları sağda tek kümede (ayar çubuğu). Telefonda ad üstte; Renk ve İstasyon bir satırda,
    // İstasyon kalan yeri alır (uzun "Yok (bara...)" seçeneği kartın dışına taşmaz), anahtar altta
    <Card className="mb-3" bodyClassName="flex flex-wrap items-center gap-x-6 gap-y-3 py-3 sm:py-3">
      <span className="flex min-w-0 items-center gap-2 text-sm font-semibold text-[var(--admin-text)] sm:mr-auto">
        <span aria-hidden="true" className="size-3 shrink-0 rounded-full ring-1 ring-black/10 dark:ring-white/25" style={{ background: color }} />
        <span className="truncate">{cat.name}</span>
        {cat.extSource && <Badge tone="info">{cat.extSource === 'panel' ? 'Asil paneli kategorisi' : 'Site kategorisi'}</Badge>}
      </span>
      <div className="flex min-w-0 flex-wrap items-center gap-x-5 gap-y-3 max-sm:w-full">
        <label className="flex min-h-11 items-center gap-2 text-[13px] font-medium text-[var(--admin-text-soft)] pointer-fine:min-h-9">
          Renk
          {/* Alanların kenarı ve gölgesi (3:1); renk karesi köşeleri eş merkezli: kutu 10, iç boşluk 4, kare 6 */}
          <input
            type="color"
            value={color}
            onChange={(e) => setDraft(e.target.value)}
            className="h-11 w-12 cursor-pointer rounded-[var(--r-control)] border border-[var(--admin-border-field)] bg-[var(--admin-surface)] p-1 shadow-[var(--shadow-control)] outline-none transition-[border-color,box-shadow] duration-150 hover:border-[var(--admin-text-mute)] focus-visible:border-[var(--admin-primary)] focus-visible:shadow-[0_0_0_3px_var(--admin-primary-soft)] pointer-fine:h-9 pointer-fine:w-11 [&::-moz-color-swatch]:rounded-[var(--r-chip)] [&::-moz-color-swatch]:border-0 [&::-webkit-color-swatch-wrapper]:p-0 [&::-webkit-color-swatch]:rounded-[var(--r-chip)] [&::-webkit-color-swatch]:border-0"
          />
        </label>
        {istasyonAcik && (
        <label className="flex min-w-0 flex-1 basis-40 items-center gap-2 text-[13px] font-medium text-[var(--admin-text-soft)] sm:flex-none sm:basis-auto">
          İstasyon
          <Select value={cat.stationId ?? ''} onChange={(e) => onChange({ stationId: e.target.value || null })} className="min-w-0 flex-1 sm:w-auto sm:flex-none [[data-area=admin]_&]:pointer-fine:h-9">
            <option value="">Yok (bara ya da mutfağa gitmez)</option>
            {boot.stations.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </Select>
        </label>
        )}
        <Toggle checked={cat.active} onChange={(v) => onChange({ active: v })} label="POS’ta göster" />
      </div>
    </Card>
  );
}

/** Hızlı bakış çekmecesi: üstte satış durumu ve fiyat, ortada işlem satırları, altta kasa alanları formu */
function ProductDrawer({
  product,
  cats,
  groups,
  panelUrunleriKasada,
  onClose,
  onSaved,
  onAvailability,
  onQuick,
  onGroupCreated,
}: {
  product: ProductDTO | null;
  cats: Category[];
  groups: AdminMenu['optionGroups'];
  /** Panelden gelmiş ürün kasada düzenlenir (menünün kaynağı yeniden "bugünkü gibi"; sunucu da aynı kuralla) */
  panelUrunleriKasada: boolean;
  onClose: () => void;
  onSaved: () => void;
  onAvailability: (p: ProductDTO, active: boolean) => Promise<void>;
  onQuick: (p: ProductDTO, body: Record<string, unknown>, done?: string) => Promise<void>;
  /** Çekmeceden yeni seçenek grubu açıldı: liste yenilenir, çip görünür */
  onGroupCreated: () => void;
}) {
  const boot = useBoot();
  const can = useCan();
  const fine = useFinePointer();
  // Asil yönetim panelinden gelen ürün: adı, fiyatı ve KDV'si panelde değişir (siteden gelende sitenin panelinde). Menünün
  // kaynağı yeniden "bugünkü gibi" ise panel ürünü artık eşitlenmez, kasada düzenlenir (server/sync/panel-menu.ts `kasadaDuzenlenir`)
  const fromPanel = product?.extSource === 'panel' && !panelUrunleriKasada;
  const synced = !!product?.extSource && (product.extSource !== 'panel' || fromPanel);
  // Şube profilinin vergi kodları (KP-6b); Türkiye'de null: çekmece bugünkü gibi oran seçer
  const vergiKodlari = etkinVergiKodlari();
  // Tükendi / Satışa aç siteye de gider mi: ürünün laffogato.net kimliği varsa (kaynak ne olursa olsun)
  const onSite = !!product && !!siteMenuIdOf(product);
  // Şubenin menüsünden kaldırıldı (K8): satış durumu değişmez, menüye geri konunca eşitleme açar
  const removed = !!product && menudenKaldirildi(product);
  // Paneldeki ürün kartına bağlantı (M-A4'ün kalanı); panel bağlı değilse ya da yerel üründe yok
  const panelHref = product ? panelUrunAdresi(product, boot.integrations.panel) : null;
  // Yazarkasanın alamayacağı KDV oranı formda söylenir (cihazda kısmı yok, Pavo grubu yok, eski oran); kaydı engellemez
  // Şube profilinin kapıları (KP-12): yazarkasa Türkiye'de; istasyon, günlük porsiyon ve seçenek grupları kafede
  const yazarkasaAcik = useKapi('yazarkasa');
  const istasyonAcik = useKapi('mutfak');
  const porsiyonAcik = useKapi('porsiyon');
  const secenekAcik = useKapi('secenek');
  const karaokeAcik = useKapi('karaoke');
  // Mağaza ürün alanları (KP-13; shared/urun-alanlari.ts): yalnız mağaza kasasında "Mağaza bilgileri" bölümü. Kafe kasasında
  // çekmece bugünkü gibi (barkod yerinde, istekte yeni alan yok)
  const magaza = useEk('magazaUrun');
  const magazaIade = useEk('magazaIade');
  // Panelin mağaza ürünü (KP-22a): altı alan panelden gelir, çekmecede salt okunur ve istekte gönderilmez (sunucu da kilitler)
  const magazaPanelden = magaza && fromPanel && !!product && panelMagazaUrunu(product);
  const t = useT();
  const okc = useQuery({ queryKey: ['okc', 'status'], queryFn: () => get<{ kisim?: KisimRaporu }>('/okc/status'), enabled: !REMOTE && can('ayar.yonet') && yazarkasaAcik, staleTime: 60_000 });
  const [saving, setSaving] = useState(false);
  // Eksik alan sessizce soluk düğme yerine Kaydet'e basınca alanın altında söylenir
  const [tried, setTried] = useState(false);
  const [newGroup, setNewGroup] = useState(false);
  const [f, setF] = useState({
    categoryId: product?.categoryId ?? cats.find((c) => !c.extSource)?.id ?? cats[0]?.id ?? '',
    name: product?.name ?? '',
    price: product ? String(product.price / 100).replace('.', ',') : '',
    priceL: product?.priceL != null ? String(product.priceL / 100).replace('.', ',') : '',
    // Yeni ürünün oranı şube profilinden (KP-6a): Türkiye'de %10, Kenya'da varsayılan vergi kodunun oranı
    kdvRate: product?.kdvRate ?? etkinVarsayilanVergiOrani(),
    // Vergi kodu (KP-6b): yalnız vergi kodlu şubede; yeni üründe varsayılan oranın kodu. Türkiye'de boş, istekte yok
    taxCode: product?.taxCode ?? etkinVergiKodu(product?.kdvRate ?? etkinVarsayilanVergiOrani()) ?? '',
    isService: product?.isService ?? false,
    shortName: product?.shortName ?? '',
    posName: product?.posName ?? '',
    barcode: product?.barcode ?? '',
    portionsLeft: product?.portionsLeft != null ? String(product.portionsLeft) : '',
    stationId: product?.stationId ?? '',
    color: product?.color ?? '',
    groupIds: product?.optionGroupIds ?? [],
  });
  const [m, setM] = useState(() => ({
    sku: product?.sku ?? '',
    groupCode: product?.groupCode ?? '',
    saleUnit: product?.saleUnit ?? '',
    listPrice: product?.listPrice != null ? String(product.listPrice / 100).replace('.', ',') : '',
    attributes: (product?.attributes ?? []).map((n) => ({ ...n })),
  }));
  const nameError = !f.name.trim() ? 'Ad gerekli' : null;
  const priceError = synced ? null : !parseTL(f.price || '0') ? (paraKesri() > 0 ? 'Fiyat gerekli (ör. 85 ya da 85,50)' : `Fiyat gerekli (ör. ${tlPlain(8500)})`) : null;
  // Mağaza bilgileri: liste fiyatı satış fiyatından küçük olamaz (sunucu da denetler); nitelikte ad ve değer birlikte, ad tekil
  const listPrice = m.listPrice.trim() ? parseTL(m.listPrice) : null;
  const salePrice = synced ? (product?.price ?? 0) : (parseTL(f.price || '0') ?? 0);
  const attrRows = m.attributes.filter((n) => n.name.trim() || n.value.trim());
  // Mağaza alanları KDV gibi yalnız değiştiyse gönderilir ve denetlenir (yeni üründe hepsi; `magazaDegisenAlanlar`): sonraki bir
  // sürümün yazdığı değer (bilinmeyen satış birimi, 9. nitelik çifti) dokunulmadıkça yerinde kalır
  const magazaDegisen = magaza && !magazaPanelden
    ? magazaDegisenAlanlar(
        { sku: m.sku.trim() || null, groupCode: m.groupCode.trim() || null, attributes: attrRows.map((n) => ({ name: n.name.trim(), value: n.value.trim() })), saleUnit: m.saleUnit || null, listPrice },
        product ?? null,
      )
    : {};
  const { listError, attrError } = magaza ? magazaHatalari(m, salePrice, magazaDegisen, t) : { listError: null, attrError: null };

  const save = async () => {
    if (nameError || priceError || listError || attrError) {
      setTried(true);
      return;
    }
    setSaving(true);
    try {
      const pos = {
        shortName: f.shortName || null,
        posName: f.posName || null,
        // Mağaza kasasında barkodun boşluğu atılır (KP-13)
        ...(magazaPanelden ? {} : { barcode: magaza ? f.barcode.trim() || null : f.barcode || null }),
        // Gizli alan gönderilmez (mağazada porsiyon ve istasyon; KP-12): kafe iken yazılmış değer yerinde kalır
        ...(porsiyonAcik ? { portionsLeft: f.portionsLeft === '' ? null : Number(f.portionsLeft) } : {}),
        ...(istasyonAcik ? { stationId: f.stationId || null } : {}),
        color: f.color || null,
        // Mağaza kasasında stok kodu, grup kodu, nitelikler, satış birimi ve liste fiyatı (KP-13; değişenler)
        ...magazaDegisen,
      };
      // KDV yalnız değiştiyse gönderilir: oranı profilin listesinde olmayan ürün (profilden önce açılmış) de kaydedilebilir
      // Vergi kodlu şubede (KP-6b) kod da, yalnız değiştiyse; kodun oranıyla birlikte (sunucu çelişeni reddeder)
      const kdv = !product || f.kdvRate !== product.kdvRate ? { kdvRate: f.kdvRate } : {};
      const vergi = vergiKodlari ? (!product || f.taxCode !== (product.taxCode ?? '') ? { kdvRate: f.kdvRate, taxCode: f.taxCode } : {}) : kdv;
      const own = { categoryId: f.categoryId, name: f.name, price: parseTL(f.price) ?? 0, priceL: f.priceL ? parseTL(f.priceL) : null, ...vergi, isService: f.isService };
      // Seçenek grupları ürünle tek istekte (sunucuda tek işlem); değişmediyse gönderilmez, bağlar olduğu gibi kalır
      const links = f.groupIds.join('|') !== (product?.optionGroupIds ?? []).join('|') ? { groupIds: f.groupIds } : {};
      if (!product) await post('/admin/products', { ...own, ...pos, ...links });
      else await patch(`/admin/products/${product.id}`, { ...(synced ? pos : { ...own, ...pos }), ...links });
      toast.ok(product ? `${f.name} kaydedildi` : `${f.name} eklendi`);
      onSaved();
    } catch (e) {
      toast.err(errorMessage(e));
    } finally {
      setSaving(false);
    }
  };
  const remove = async () => {
    if (!product || !(await confirmDialog({ title: `${product.name} kaldırılsın mı`, body: 'Satıldıysa gizlenir, hiç satılmadıysa silinir', confirmLabel: 'Ürünü kaldır' }))) return;
    try {
      await del(`/admin/products/${product.id}`);
      toast.ok(`${product.name} kaldırıldı`);
      onSaved();
    } catch (e) {
      toast.err(errorMessage(e));
    }
  };
  const cat = cats.find((c) => c.id === (product?.categoryId ?? f.categoryId));
  const st = product ? status(product) : null;

  return (
    <QuickLook
      open
      onClose={onClose}
      label={product ? `${product.name} ayrıntısı` : 'Yeni yerel ürün'}
      title={product ? product.name : 'Yeni yerel ürün'}
      subtitle={product ? `${SOURCE_LABEL[sourceOf(product)]} · ${cat?.name ?? ''}` : karaokeAcik ? 'Yalnız AsilPOS’ta satılan ürün (karaoke, etkinlik ücreti gibi)' : 'Yalnız AsilPOS’ta satılan ürün'}
      footer={
        <>
          {product && !synced && (
            <Button variant="dangerOutline" icon={<Trash2 className="size-4" />} onClick={() => void remove()}>
              Kaldır
            </Button>
          )}
          <div className="flex-1" />
          <Button onClick={onClose}>Vazgeç</Button>
          <Button variant="primary" icon={<Save className="size-4" />} loading={saving} onClick={() => void save()}>
            Kaydet
          </Button>
        </>
      }
    >
      {product && st && (
        <div className="mb-6 space-y-3">
          {/* Özet tek karoda iki hücre (köşe --r-tile, arada saç teli): rozet ile fiyatın boyu farklı, iki ayrı kutuda
              durum kutusu yarı boş görünürdü. Etiket 13/500 soluk, rakam 20/700 */}
          <div className="grid grid-cols-2 divide-x divide-[var(--admin-divider)] rounded-[var(--r-tile)] border border-[var(--admin-border)]">
            <div className="min-w-0 p-3.5">
              <div className="text-[13px] font-medium text-[var(--admin-text-mute)]">Satış durumu</div>
              <div className="mt-2">
                <Badge tone={st.tone} dot>
                  {st.label}
                </Badge>
              </div>
            </div>
            <div className="min-w-0 p-3.5">
              <div className="text-[13px] font-medium text-[var(--admin-text-mute)]">{product.priceL != null ? 'Fiyat (M / L)' : 'Fiyat'}</div>
              <div className="mt-1 text-xl font-bold leading-7 tracking-[-0.02em] tabular-nums text-[var(--admin-text)]">
                {tl(product.price)}
                {product.priceL != null && <span className="text-sm font-medium tracking-normal text-[var(--admin-text-mute)]"> / {tl(product.priceL)}</span>}
              </div>
              {/* Site ürününde KDV formda yok (sitede değişir): oran burada okunur */}
              <div className="text-xs text-[var(--admin-text-mute)]">{product.taxCode ? vergiEtiketi({ rate: product.kdvRate, code: product.taxCode }) : <>%{product.kdvRate} KDV dahil</>}</div>
              {oranUyarisi(product.kdvRate, okc.data?.kisim) && <div className="mt-0.5 text-xs font-medium text-[var(--admin-danger-ink)] [overflow-wrap:anywhere]">{oranUyarisi(product.kdvRate, okc.data?.kisim)}</div>}
              {/* Maliyet KDV hariç (lafmaliyet): marj KDV hariç fiyattan, M / tek boy fiyatıyla (maliyet M'nin; L'nin
                  maliyeti ayrı tutulmaz). Raporlar › Ürünler'in brüt kârıyla aynı kural */}
              {can('rapor.maliyet') && product.cost != null && (
                <div className="text-xs text-[var(--admin-text-mute)]">
                  maliyet {tl(product.cost)}
                  {netMarginPct(product.price, product.kdvRate, product.cost) != null && ` · KDV hariç marj %${netMarginPct(product.price, product.kdvRate, product.cost)}${product.priceL != null ? ' (M)' : ''}`}
                </div>
              )}
            </div>
          </div>
          <ActionRows>
            {removed ? (
              <ActionRow icon={<Ban />} hue="neutral" label="Bu şubenin menüsünden kaldırıldı" value="satış ekranında yok" />
            ) : product.active ? (
              <ActionRow icon={<Ban />} hue="rose" label="Tükendi işaretle" value={onSite ? 'site de güncellenir' : undefined} onClick={() => onAvailability(product, false)} />
            ) : (
              <ActionRow icon={<CircleCheck />} hue="green" label="Satışa aç" value={onSite ? 'site de güncellenir' : undefined} onClick={() => onAvailability(product, true)} />
            )}
            <ActionRow icon={<Star />} hue="amber" label={product.favorite ? 'Sık kullanılandan çıkar' : 'Sık kullanılana ekle'} onClick={() => onQuick(product, { favorite: !product.favorite }, product.favorite ? 'Sık kullanılandan çıktı' : 'Sık kullanılana eklendi')} />
            <ActionRow icon={product.hidden ? <Eye /> : <EyeOff />} hue="violet" label={product.hidden ? 'POS’ta göster' : 'POS’ta gizle'} value={product.hidden ? 'şu an gizli' : undefined} onClick={() => onQuick(product, { hidden: !product.hidden })} />
            {synced && <ActionRow icon={<Globe />} hue="blue" label="Ad, fiyat ve KDV" value={urunDuzenlemeYeri(fromPanel ? 'panel' : 'laffogato', boot.integrations.menuKipi)} />}
            {panelHref && <ActionRow icon={<ExternalLink />} hue="blue" label="Asil yönetim panelinde aç" onClick={() => void window.open(panelHref, '_blank', 'noopener,noreferrer')} />}
          </ActionRows>
        </div>
      )}

      <div className="space-y-3">
        {/* Bölüm başlığı kart başlığının ölçüsünde (16/600): 13 px alan etiketlerinden ayrılır */}
        <h3 className="text-base font-semibold leading-6 tracking-[-0.015em] text-[var(--admin-text)]">{product ? 'Kasa alanları' : 'Ürün bilgisi'}</h3>
        <div className="grid gap-3 sm:grid-cols-2">
          {/* Siteden ya da Asil yönetim panelinden gelen üründe ad, kategori, KDV ve fiyat kaynağında değişir (yukarıda okunur): devre dışı beş alan kasa
              alanlarını aşağı itmesin diye hiç çizilmez; kayıt da yalnız kasa alanlarını gönderir */}
          {!synced && (
            <>
              <Field label="Ad" className="sm:col-span-2" required error={tried ? nameError : null}>
                <Input value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} autoFocus={!product && fine} />
              </Field>
              <Field label="Kategori">
                <Select value={f.categoryId} onChange={(e) => setF({ ...f, categoryId: e.target.value })}>
                  {cats.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </Select>
              </Field>
              {vergiKodlari ? (
                // Vergi kodlu şubede (KP-6b) oran yerine kod seçilir: kod oranı belirler (%0 sıfır oranlı ile muaf ayrı kod)
                <Field label={t('vergi.kodAlani')}>
                  <Select value={f.taxCode} onChange={(e) => setF({ ...f, taxCode: e.target.value, kdvRate: vergiKodlari.find((k) => k.kod === e.target.value)?.oran ?? f.kdvRate })}>
                    {/* Oranı profilde olmayan ürün (profilden önce açılmış %10'luk): kodu yok, oranı ayrı seçenek olarak
                        seçili görünür; bir kod seçilince oran da o kodun oranı olur */}
                    {!f.taxCode && (
                      <option value="" disabled>
                        {t('vergi.kodsuz', { oran: f.kdvRate })}
                      </option>
                    )}
                    {vergiKodlari.map((k) => (
                      <option key={k.kod} value={k.kod}>
                        {k.muaf ? t('vergi.secenekMuaf', { kod: k.kod }) : t('vergi.secenek', { kod: k.kod, oran: k.oran })}
                      </option>
                    ))}
                  </Select>
                </Field>
              ) : (
                <Field label="KDV">
                  <Select value={f.kdvRate} onChange={(e) => setF({ ...f, kdvRate: Number(e.target.value) })}>
                    {oranSecenekleri(etkinVergiOranlari('urun'), product?.kdvRate).map((r) => (
                      <option key={r} value={r}>
                        %{r}
                      </option>
                    ))}
                  </Select>
                </Field>
              )}
              <Field label={`Fiyat (${paraSimgesi()})`} hint="M ya da tek boy" error={tried ? priceError : null}>
                <Input value={f.price} onChange={(e) => setF({ ...f, price: e.target.value })} inputMode="decimal" />
              </Field>
              <Field label={`L fiyatı (${paraSimgesi()})`} hint="boşsa tek boy">
                <Input value={f.priceL} onChange={(e) => setF({ ...f, priceL: e.target.value })} inputMode="decimal" />
              </Field>
              {oranUyarisi(f.kdvRate, okc.data?.kisim) && (
                <Notice tone="warn" className="text-[13px] sm:col-span-2 [overflow-wrap:anywhere]">
                  {oranUyarisi(f.kdvRate, okc.data?.kisim)}
                </Notice>
              )}
              <Toggle block checked={f.isService} onChange={(v) => setF({ ...f, isService: v })} label="Hizmet ürünü" hint={karaokeAcik ? 'Karaoke, etkinlik ücreti gibi' : 'Montaj, teslimat ücreti gibi'} className="sm:col-span-2" />
            </>
          )}
          <Field label="Kısa ad" hint="düğme ve fişte">
            <Input value={f.shortName} onChange={(e) => setF({ ...f, shortName: e.target.value })} />
          </Field>
          <Field label="Asil paneli adı" hint={product?.priceL != null || (!synced && f.priceL) ? 'boy eki eklenir' : 'boşsa AD BOY'}>
            <Input value={f.posName} onChange={(e) => setF({ ...f, posName: e.target.value })} placeholder="Ör. LATTE" spellCheck={false} />
          </Field>
          {/* İpucu yok: boş seçenek zaten "Kategoriden" der. Uzun ipucu alanın altına inip satırı yanındaki Günlük
              porsiyon'dan uzatıyordu */}
          {istasyonAcik && (
            <Field label="İstasyon">
              <Select value={f.stationId} onChange={(e) => setF({ ...f, stationId: e.target.value })}>
                <option value="">Kategoriden</option>
                {boot.stations.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </Select>
            </Field>
          )}
          {/* Kısa ipucu tek satırda kalır: alan yanındaki İstasyon'la aynı hizada */}
          {porsiyonAcik && (
            <Field label="Günlük porsiyon" hint="boşsa sınırsız">
              <Input value={f.portionsLeft} onChange={(e) => setF({ ...f, portionsLeft: e.target.value.replace(/\D/g, '') })} inputMode="numeric" />
            </Field>
          )}
          {/* Tek sayılı son alan iki sütunu kaplar: sağında boş yarım satır kalmaz. Mağaza kasasında barkod Mağaza bilgileri'nde */}
          {!magaza && (
            <Field label="Barkod" className="sm:col-span-2">
              <Input value={f.barcode} onChange={(e) => setF({ ...f, barcode: e.target.value })} spellCheck={false} />
            </Field>
          )}
        </div>
        {magazaPanelden && <PanelMagazaBilgileri urun={product} />}
        {magaza && !magazaPanelden && (
          <MagazaBilgileri
            barcode={f.barcode}
            onBarcode={(barcode) => setF({ ...f, barcode })}
            value={m}
            onChange={setM}
            listError={tried ? listError : null}
            attrError={tried ? attrError : null}
          />
        )}
        {/* İade edilmez (hijyen; KP-17a): yalnız mağazada iade açıkken ve kayıtlı üründe; ayrı uçla hemen yazılır */}
        {product && magazaIade && <HijyenAlani productId={product.id} />}
        {secenekAcik && (
        <div>
          <Label>Seçenek grupları</Label>
          <div className="flex flex-wrap gap-1.5">
            {groups
              .filter((g) => g.active)
              .map((g) => {
                const on = f.groupIds.includes(g.id);
                // Kitin seçim çipi (Seçenekler'deki gün ve kategori çipiyle aynı): kapsül, mürekkep seçim
                return (
                  <Chip key={g.id} on={on} onClick={() => setF({ ...f, groupIds: on ? f.groupIds.filter((x) => x !== g.id) : [...f.groupIds, g.id] })}>
                    {g.name}
                    {/* Kaynak işareti çipin renginde (soluk yazı değil); ekran okuyucuya "Siteden" */}
                    {g.extSource && <Globe role="img" aria-label="Siteden" className="size-3.5 shrink-0" />}
                  </Chip>
                );
              })}
            {/* Ekleme çipi seçim çipleriyle aynı boyda ve köşede (--r-btn); kesikli kenar "yeni" der */}
            <button
              type="button"
              onClick={() => setNewGroup(true)}
              className="inline-flex min-h-11 items-center gap-1.5 rounded-[var(--r-btn)] border border-dashed border-[var(--admin-border-field)] px-3.5 text-[13px] font-medium text-[var(--admin-text-soft)] transition-colors duration-150 hover:border-[var(--admin-text-mute)] hover:bg-surface-2 hover:text-[var(--admin-text)] active:bg-press pointer-fine:min-h-9"
            >
              <Plus aria-hidden="true" className="size-3.5" />
              Yeni grup
            </button>
          </div>
        </div>
        )}
      </div>
      {newGroup && (
        <OptionGroupEditor
          initial={newGroupDraft()}
          canClose={false}
          note="Kaydedince grup bu ürün için seçilir; ürünü kaydedince bağlanır"
          onClose={() => setNewGroup(false)}
          onSaved={({ id, name }) => {
            setF((cur) => ({ ...cur, groupIds: [...cur.groupIds, id] }));
            setNewGroup(false);
            onGroupCreated();
            toast.ok(`${name} grubu eklendi; ürünü kaydedince bağlanır`);
          }}
        />
      )}
    </QuickLook>
  );
}

/**
 * "İade edilmez (hijyen)" işareti (KP-17a, mağaza): iç giyim, kozmetik gibi ürün yalnız kusurluysa ve hasarlı stoka
 * geri alınır. İşaret ürün kaydından ayrı tutulur (ürün yükü ve kafe değişmez); anahtar hemen yazar, denetim kaydına girer
 */
function HijyenAlani({ productId }: { productId: string }) {
  const t = useT();
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ['iade', 'hijyen'], queryFn: () => get<{ productIds: string[] }>('/iade/hijyen') });
  const [busy, setBusy] = useState(false);
  const on = q.data?.productIds.includes(productId) ?? false;
  const set = async (noReturn: boolean) => {
    setBusy(true);
    try {
      await put(`/iade/hijyen/${productId}`, { noReturn });
      await qc.invalidateQueries({ queryKey: ['iade', 'hijyen'] });
    } catch (e) {
      toast.err(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };
  if (q.isError) return null;
  return <Toggle checked={on} onChange={(v) => void set(v)} disabled={busy || q.isPending} label={t('iade.hijyenAlan')} hint={t('iade.hijyenIpucu')} block className="pt-3" />;
}

/**
 * Yönetim › Ürünler çekmecesinde "Mağaza bilgileri" (KP-13; yalnız mağaza kasasında): barkod, stok kodu, grup kodu, satış
 * birimi, liste fiyatı (şubenin parasıyla) ve nitelikler (ad ve değer; çift ekle ve sil, en çok 8). Sınırlar
 * shared/urun-alanlari.ts'ten; sunucu aynı kuralları denetler, barkod ve stok kodunun tekilliği dahil
 */
type MagazaTaslagi = { sku: string; groupCode: string; saleUnit: string; listPrice: string; attributes: { name: string; value: string }[] };

/**
 * Mağaza bilgilerinin Kaydet'te söylenen hataları (yalnız mağaza kasasında). Liste fiyatı kuralı yalnız liste fiyatı
 * değişirken (sunucuyla aynı): fiyatı sonradan liste fiyatını aşan ürün öbür alanlarıyla kaydedilir. Nitelikte ad ve değer
 * birlikte, ad tekil; yalnız nitelikler değiştiyse
 */
export function magazaHatalari(
  m: MagazaTaslagi,
  salePrice: number,
  degisen: object,
  t: Ceviri = (k, d) => cevir('tr', k, d),
): { listError: string | null; attrError: string | null } {
  const listPrice = m.listPrice.trim() ? parseTL(m.listPrice) : null;
  const attrRows = m.attributes.filter((n) => n.name.trim() || n.value.trim());
  const listError = !m.listPrice.trim() ? null : listPrice == null ? t('magazaUrun.tutarOkunamadi') : 'listPrice' in degisen && listPrice < salePrice ? t('magazaUrun.listeFiyatiKucuk') : null;
  const attrError = !('attributes' in degisen)
    ? null
    : attrRows.some((n) => !n.name.trim() || !n.value.trim())
      ? t('magazaUrun.nitelikEksik')
      : new Set(attrRows.map((n) => nitelikAnahtari(n.name))).size !== attrRows.length
        ? t('magazaUrun.nitelikTekrar')
        : null;
  return { listError, attrError };
}

export function MagazaBilgileri({
  barcode,
  onBarcode,
  value: m,
  onChange,
  listError,
  attrError,
}: {
  barcode: string;
  onBarcode: (v: string) => void;
  value: MagazaTaslagi;
  onChange: (next: MagazaTaslagi) => void;
  listError: string | null;
  attrError: string | null;
}) {
  const t = useT();
  const setAttr = (i: number, key: 'name' | 'value', v: string) => onChange({ ...m, attributes: m.attributes.map((n, j) => (j === i ? { ...n, [key]: v } : n)) });
  const full = m.attributes.length >= NITELIK_EN_COK;
  return (
    <section aria-labelledby="magaza-bilgileri" className="space-y-3 pt-3">
      <h3 id="magaza-bilgileri" className="text-base font-semibold leading-6 tracking-[-0.015em] text-[var(--admin-text)]">
        {t('magazaUrun.baslik')}
      </h3>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label={t('magazaUrun.barkod')}>
          <Input value={barcode} onChange={(e) => onBarcode(e.target.value)} spellCheck={false} maxLength={40} inputMode="numeric" />
        </Field>
        <Field label={t('magazaUrun.stokKodu')} hint={t('magazaUrun.stokKoduIpucu')}>
          <Input value={m.sku} onChange={(e) => onChange({ ...m, sku: e.target.value })} spellCheck={false} maxLength={URUN_KODU_EN_COK} />
        </Field>
        <Field label={t('magazaUrun.grupKodu')} hint={t('magazaUrun.grupKoduIpucu')}>
          <Input value={m.groupCode} onChange={(e) => onChange({ ...m, groupCode: e.target.value })} spellCheck={false} maxLength={URUN_KODU_EN_COK} />
        </Field>
        <Field label={t('magazaUrun.satisBirimi')}>
          <Select value={m.saleUnit} onChange={(e) => onChange({ ...m, saleUnit: e.target.value })}>
            <option value="">{t('magazaUrun.secilmedi')}</option>
            {SATIS_BIRIMLERI.map((b) => (
              <option key={b} value={b}>
                {t(`satisBirimi.${b}`)}
              </option>
            ))}
            {/* Bu sürümün bilmediği kod (yeni sürümden kalmış): yerinde kalsın */}
            {m.saleUnit && !satisBirimiMi(m.saleUnit) && <option value={m.saleUnit}>{m.saleUnit}</option>}
          </Select>
        </Field>
        <Field label={t('magazaUrun.listeFiyati', { simge: paraSimgesi() })} hint={t('magazaUrun.listeFiyatiIpucu')} error={listError} className="sm:col-span-2">
          <Input value={m.listPrice} onChange={(e) => onChange({ ...m, listPrice: e.target.value })} inputMode="decimal" />
        </Field>
      </div>
      <div>
        <Label>{t('magazaUrun.nitelikler')}</Label>
        {m.attributes.length > 0 && (
          <ul className="mb-2 space-y-2">
            {m.attributes.map((n, i) => (
              <li key={i} className="grid grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto] items-center gap-2">
                <Input value={n.name} onChange={(e) => setAttr(i, 'name', e.target.value)} placeholder={t('magazaUrun.nitelikAdiOrnek')} aria-label={t('magazaUrun.nitelikAdi', { sayi: i + 1 })} maxLength={NITELIK_ADI_EN_COK} />
                <Input value={n.value} onChange={(e) => setAttr(i, 'value', e.target.value)} placeholder={t('magazaUrun.nitelikDegeriOrnek')} aria-label={t('magazaUrun.nitelikDegeri', { sayi: i + 1 })} maxLength={NITELIK_DEGERI_EN_COK} />
                <IconButton label={t('magazaUrun.nitelikSil', { sayi: i + 1 })} onClick={() => onChange({ ...m, attributes: m.attributes.filter((_, j) => j !== i) })}>
                  <Trash2 className="size-4" />
                </IconButton>
              </li>
            ))}
          </ul>
        )}
        {attrError && <p className="mb-2 text-xs font-medium text-[var(--admin-danger-ink)]">{attrError}</p>}
        <button
          type="button"
          disabled={full}
          onClick={() => onChange({ ...m, attributes: [...m.attributes, { name: '', value: '' }] })}
          className="inline-flex min-h-11 items-center gap-1.5 rounded-[var(--r-btn)] border border-dashed border-[var(--admin-border-field)] px-3.5 text-[13px] font-medium text-[var(--admin-text-soft)] transition-colors duration-150 hover:border-[var(--admin-text-mute)] hover:bg-surface-2 hover:text-[var(--admin-text)] active:bg-press disabled:cursor-not-allowed disabled:opacity-60 pointer-fine:min-h-9"
        >
          <Plus aria-hidden="true" className="size-3.5" />
          {full ? t('magazaUrun.nitelikEnCok', { sayi: NITELIK_EN_COK }) : t('magazaUrun.nitelikEkle')}
        </button>
      </div>
    </section>
  );
}

/**
 * Panelin mağaza ürününün bilgileri (KP-22a): altı alan Asil yönetim panelinden gelir ve orada değişir, burada yalnız
 * okunur. Boş alan da yazılır (barkodu boş ürün okutulunca bulunmaz, nedeni burada görünsün)
 */
export function PanelMagazaBilgileri({ urun }: { urun: Pick<ProductDTO, 'barcode' | 'sku' | 'groupCode' | 'attributes' | 'saleUnit' | 'listPrice'> }) {
  const t = useT();
  const satirlar: [string, string | null | undefined][] = [
    [t('magazaUrun.barkod'), urun.barcode],
    [t('magazaUrun.stokKodu'), urun.sku],
    [t('magazaUrun.grupKodu'), urun.groupCode],
    [t('magazaUrun.satisBirimi'), urun.saleUnit && (satisBirimiMi(urun.saleUnit) ? t(`satisBirimi.${urun.saleUnit}`) : urun.saleUnit)],
    [t('magazaUrun.listeFiyati', { simge: paraSimgesi() }), urun.listPrice != null ? tlPlain(urun.listPrice) : null],
    [t('magazaUrun.nitelikler'), urun.attributes?.map((n) => `${n.name}: ${n.value}`).join(', ')],
  ];
  return (
    <section aria-labelledby="magaza-bilgileri" className="space-y-3 pt-3">
      <div>
        <h3 id="magaza-bilgileri" className="text-base font-semibold leading-6 tracking-[-0.015em] text-[var(--admin-text)]">
          {t('magazaUrun.baslik')}
        </h3>
        <p className="text-[13px] text-[var(--admin-text-mute)]">{t('magazaUrun.panelden')}</p>
      </div>
      <dl className="grid gap-3 sm:grid-cols-2">
        {satirlar.map(([ad, deger]) => (
          <div key={ad} className="min-w-0">
            <dt className="text-[13px] font-medium text-[var(--admin-text-mute)]">{ad}</dt>
            <dd className={cn('text-sm tabular-nums [overflow-wrap:anywhere]', deger ? 'text-[var(--admin-text)]' : 'text-[var(--admin-text-mute)]')}>{deger || t('magazaUrun.bosDeger')}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
}
