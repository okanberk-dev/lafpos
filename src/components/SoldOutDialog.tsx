import { useQueryClient } from '@tanstack/react-query';
import { PackageSearch } from 'lucide-react';
import { useMemo, useState } from 'react';
import type { AvailabilityResultDTO } from '@shared/tukendi';
import type { ProductDTO } from '@shared/types';
import { satistaGorunur } from '@shared/urun-kaynagi';
import { errorMessage, post } from '@/lib/api';
import { useCan } from '@/lib/auth';
import { useBoot } from '@/lib/boot';
import { type Ceviri, useT } from '@/lib/dil';
import { fold } from '@/lib/shell';
import { toast } from '@/lib/toast';
import { Button } from './ui/Button';
import { SearchInput } from './ui/Field';
import { EmptyState, Tabs } from './ui/misc';
import { Modal } from './ui/Modal';

type Tab = 'urun' | 'secenek';

/**
 * Ürüne ne yapılabilir: satıştaysa tükendi işaretlenir, tükendiyse satışa açılır. Sitenin kapattığı ürünü ("Sitede
 * satışta değil") yalnız menü yetkisi olan açar (sunucu da reddeder: `site_closed`)
 */
export function urunDurumEylemi(p: Pick<ProductDTO, 'active' | 'soldOutBy'>, manager: boolean): 'tukendi' | 'satisaAc' | 'yoneticiAcar' {
  if (p.active) return 'tukendi';
  return p.soldOutBy === 'site' && !manager ? 'yoneticiAcar' : 'satisaAc';
}

/**
 * Tükendi / Satışa aç'ın kasadaki bildirimi ekranın dilinde (KS37): shared/tukendi.ts `availabilityNotice`'in kasiyer hâli;
 * Türkçesi onunla harfi harfine aynı (tests/yonetim-dil-ks37.test.ts). Site anahtarı ya da bağlantısı yoksa kasiyere
 * söylenmez
 */
export function tukendiBildirimi(t: Ceviri, name: string, active: boolean, r: AvailabilityResultDTO, opts: { anaSube?: boolean; subeAdi?: string | null } = {}): { tone: 'ok' | 'warn'; text: string } {
  const durum = t(active ? 'urunler.bildirim.acildi' : 'urunler.bildirim.tukendi', { ad: name });
  if (r.site === 'kuyrukta') return { tone: 'warn', text: t(r.neden === 'site' ? 'urunler.bildirim.kuyrukSite' : 'urunler.bildirim.kuyrukInternet', { durum }) };
  if (r.site === 'guncellendi' && !active && opts.anaSube === true) return { tone: 'ok', text: t('tukenen.bildirim.heryerde', { ad: name }) };
  if (r.site === 'guncellendi' && !active && opts.anaSube === false && opts.subeAdi) return { tone: 'ok', text: t('tukenen.bildirim.yalnizSube', { ad: name, sube: opts.subeAdi }) };
  if (r.site === 'guncellendi') return { tone: 'ok', text: t('urunler.bildirim.guncellendi', { durum }) };
  return { tone: 'ok', text: durum };
}

/**
 * Tükendi / Satışa aç yazımı (iki pencerenin ortak yolu): sunucu yetkiyi denetler ve denetim kaydına yazar
 * (`setAvailability`); internet yoksa bildirim uyarı tonunda ("İnternet yok: kasada uygulandı, site internet gelince
 * güncellenecek"). Başarıda `true`
 */
function useSetAvailability() {
  const boot = useBoot();
  const t = useT();
  const qc = useQueryClient();
  const [busy, setBusy] = useState<string | null>(null);
  const set = async (id: string, name: string, active: boolean): Promise<boolean> => {
    setBusy(id);
    try {
      const r = await post<AvailabilityResultDTO>(`/sync/products/${id}/availability`, { active });
      const notice = tukendiBildirimi(t, name, active, r, { anaSube: boot.integrations.anaSube, subeAdi: boot.branchName });
      toast[notice.tone](notice.text);
      await qc.invalidateQueries({ queryKey: ['bootstrap'] });
      return true;
    } catch (e) {
      toast.err(errorMessage(e));
      return false;
    } finally {
      setBusy(null);
    }
  };
  return { busy, set };
}

/**
 * Satış ekranında ürün kartına uzun basınca (sahibin onayı, 14 Aralık 2026; Toast ve Square'deki gibi): ürünün durumu
 * ve tek eylem, "Tükendi işaretle" ya da "Satışa aç". Kasiyer de yapar (`urun.tukendi`); sitenin kapattığını yalnız menü
 * yetkisi olan açar. Uygulamanın ve webin şubesinde bunun uygulamayı ve webi de kapattığı yazar. Yazım bitince kapanır
 */
export function ProductAvailabilityDialog({ product, onClose }: { product: ProductDTO | null; onClose: () => void }) {
  const boot = useBoot();
  const can = useCan();
  const t = useT();
  const { busy, set } = useSetAvailability();
  const p = product;
  if (!p) return null;
  const eylem = urunDurumEylemi(p, can('menu.yonet'));
  const durum = p.active ? t('urunDurum.satista') : p.soldOutBy === 'site' ? t('urunDurum.siteKapatti') : t('urunDurum.tukendi');
  return (
    <Modal
      open
      onClose={onClose}
      size="sm"
      title={p.name}
      subtitle={durum}
      hideClose={eylem !== 'yoneticiAcar'}
      footer={
        eylem === 'yoneticiAcar' ? undefined : (
          <div className="flex flex-wrap justify-end gap-2">
            <Button variant="ghost" onClick={onClose} disabled={!!busy}>
              {t('urunDurum.vazgec')}
            </Button>
            <Button variant="primary" loading={busy === p.id} onClick={() => void set(p.id, p.name, eylem === 'satisaAc').then((ok) => ok && onClose())}>
              {eylem === 'satisaAc' ? t('urunDurum.satisaAc') : t('urunDurum.tukendiIsaretle')}
            </Button>
          </div>
        )
      }
    >
      <div className="space-y-2 p-5 text-pretty text-sm text-ink-2">
        <p>{eylem === 'yoneticiAcar' ? t('urunDurum.yoneticiAcar') : eylem === 'satisaAc' ? t('urunDurum.satisaAcIpucu') : t('urunDurum.tukendiIpucu')}</p>
        {boot.integrations.anaSube && eylem === 'tukendi' && <p className="text-xs text-muted">{t('tukenen.anaSubeNotu')}</p>}
      </div>
    </Modal>
  );
}

/**
 * Kasadan ve bardan "tükendi" (`urun.tukendi` yetkisi). Siteden gelen ürün
 * sitede ve uygulamada da tükenir; internet yokken kasada hemen geçerli olur, site internet gelince güncellenir
 * (shared/tukendi.ts); tükenenler listenin başında. Sitenin kapattığı ürünü ("Sitede satışta değil")
 * yalnız menü yetkisi olan açar: kasiyerde düğmesi yok, sunucu da reddeder. Seçenekler sekmesi (yulaf sütü bitti)
 * yalnız AsilPOS'ta değişir: seçenek penceresinde gri görünür, kasa satışı almaz. Şubenin menüsünden kaldırılan ürün
 * (K8, `extRemovedAt`) listede yok. Uygulamanın ve webin şubesinin kasasında (`anaSube`) başlığın altında bunun
 * uygulamayı ve webi de kapattığı yazar.
 */
export function SoldOutDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const boot = useBoot();
  const can = useCan();
  const t = useT();
  const manager = can('menu.yonet');
  const qc = useQueryClient();
  const [tab, setTab] = useState<Tab>('urun');
  const [q, setQ] = useState('');
  const { busy: productBusy, set } = useSetAvailability();
  const [optionBusy, setBusy] = useState<string | null>(null);
  const busy = productBusy ?? optionBusy;
  // Kasada satılan bir ürüne bağlı gruplar; başlığın yanında hangi ürünlerde olduğu (iki "Şeker" grubu karışmasın).
  // Sitenin "hiçbiri" seçeneği (Şurup yok) tükenmez: listelenmez
  const groups = useMemo(() => {
    const sold = boot.products.filter((p) => satistaGorunur(p) && !p.isService);
    return boot.optionGroups
      .map((g) => ({ ...g, items: g.items.filter((i) => i.code !== 'none'), usedBy: sold.filter((p) => p.optionGroupIds.includes(g.id)).map((p) => p.shortName?.trim() || p.name) }))
      .filter((g) => g.usedBy.length > 0 && g.items.length > 0);
  }, [boot.optionGroups, boot.products]);
  const optionTab = tab === 'secenek' && groups.length > 0;
  const rows = useMemo(() => {
    if (optionTab) return [];
    const k = fold(q.trim());
    return boot.products
      .filter((p) => satistaGorunur(p) && !p.isService && (!k || fold(p.name).includes(k)))
      .sort((a, b) => Number(a.active) - Number(b.active) || a.name.localeCompare(b.name, 'tr'));
  }, [boot.products, q, optionTab]);
  const optionRows = useMemo(() => {
    if (!optionTab) return [];
    const k = fold(q.trim());
    return groups
      .map((g) => ({ ...g, items: !k || fold(g.name).includes(k) ? g.items : g.items.filter((i) => fold(i.name).includes(k)) }))
      .filter((g) => g.items.length > 0);
  }, [groups, q, optionTab]);
  const soldProducts = boot.products.filter((p) => !p.active && satistaGorunur(p)).length;
  const soldOptions = groups.reduce((a, g) => a + g.items.filter((i) => i.soldOut).length, 0);

  const setOption = async (id: string, name: string, soldOut: boolean) => {
    setBusy(id);
    try {
      await post(`/option-items/${id}/sold-out`, { soldOut });
      toast.ok(t(soldOut ? 'urunler.bildirim.tukendi' : 'urunler.bildirim.acildi', { ad: name }));
      await qc.invalidateQueries({ queryKey: ['bootstrap'] });
    } catch (e) {
      toast.err(errorMessage(e));
    } finally {
      setBusy(null);
    }
  };

  const sold = optionTab ? soldOptions : soldProducts;
  const searching = !!q.trim();
  const alt = optionTab ? (sold ? t('tukenen.secenekTukendi', { sayi: sold }) : t('tukenen.secenekYok')) : sold ? t('tukenen.urunTukendi', { sayi: sold }) : t('tukenen.urunYok');
  return (
    // Başlık sekmeyle değişmez (e2e pencereyi "Tükenen ürünler" adıyla bulur); hangi listede olunduğunu alt satır söyler
    <Modal open={open} onClose={onClose} title={t('tukenen.baslik')} subtitle={alt} size="md">
      <div className="sticky top-0 z-10 space-y-2 border-b border-line bg-surface p-3">
        {groups.length > 0 && (
          <Tabs<Tab>
            label={t('tukenen.sekmeler')}
            value={tab}
            onChange={setTab}
            options={[
              { value: 'urun', label: t('tukenen.urunler'), count: soldProducts },
              { value: 'secenek', label: t('tukenen.secenekler'), count: soldOptions },
            ]}
          />
        )}
        <SearchInput value={q} onChange={setQ} label={optionTab ? t('tukenen.secenekAra') : t('tukenen.urunAra')} placeholder={optionTab ? t('tukenen.secenekAraOrnek') : t('tukenen.urunAra')} />
        {boot.integrations.anaSube && !optionTab && <p className="text-xs text-muted">{t('tukenen.anaSubeNotu')}</p>}
      </div>
      {(optionTab ? optionRows.length : rows.length) === 0 && (
        // Sonuçsuz arama her yerde boş fincan tabağıyla (DESIGN §2 çizimler); hiç ürün yoksa simge
        <EmptyState
          compact
          art={searching ? 'arama' : undefined}
          icon={searching ? undefined : <PackageSearch />}
          title={searching ? t(optionTab ? 'tukenen.eslesenSecenekYok' : 'tukenen.eslesenUrunYok', { arama: q.trim() }) : t(optionTab ? 'tukenen.satilanSecenekYok' : 'tukenen.satilanUrunYok')}
          action={searching ? <Button size="sm" variant="ghost" onClick={() => setQ('')}>{t('ui.aramayiTemizle')}</Button> : undefined}
        />
      )}
      {optionTab &&
        optionRows.map((g) => (
          <section key={g.id} aria-label={g.name}>
            <h3 className="flex items-baseline gap-2 border-b border-line bg-surface-2 px-4 py-1.5">
              <span className="shrink-0 text-[13px] font-semibold text-ink">{g.name}</span>
              <span className="min-w-0 truncate text-xs text-muted">{g.usedBy.length > 2 ? t('tukenen.veDaha', { adlar: g.usedBy.slice(0, 2).join(', '), sayi: g.usedBy.length - 2 }) : g.usedBy.join(', ')}</span>
            </h3>
            <ul className="divide-y divide-line border-b border-line">
              {g.items.map((i) => (
                <li key={i.id} className="flex min-h-14 items-center gap-3 px-4 py-2">
                  <span className="min-w-0 flex-1">
                    <span className="block truncate font-medium">{i.name}</span>
                    {i.soldOut && <span className="text-xs font-semibold text-[var(--admin-danger-ink)]">{t('urunDurum.tukendi')}</span>}
                  </span>
                  {/* Kırmızı durumu söyler (adın altındaki "Tükendi"), eylemi değil: işaretleme sakin, satışa açma yumuşak turuncu */}
                  <Button variant={i.soldOut ? 'soft' : 'secondary'} loading={busy === i.id} disabled={!!busy && busy !== i.id} onClick={() => setOption(i.id, `${i.name} (${g.name})`, !i.soldOut)} className="shrink-0 text-sm font-semibold">
                    {i.soldOut ? t('urunDurum.satisaAc') : t('tukenen.isaretle')}
                  </Button>
                </li>
              ))}
            </ul>
          </section>
        ))}
      <ul className="divide-y divide-line">
        {rows.map((p) => {
          const siteClosed = !p.active && p.soldOutBy === 'site';
          return (
            <li key={p.id} className="flex min-h-14 items-center gap-3 px-4 py-2">
              <span className="min-w-0 flex-1">
                <span className="block truncate font-medium">{p.name}</span>
                {!p.active && <span className="text-xs font-semibold text-[var(--admin-danger-ink)]">{siteClosed ? t('urunDurum.siteKapatti') : t('urunDurum.tukendi')}</span>}
              </span>
              {siteClosed && !manager ? (
                <span className="shrink-0 text-xs text-muted">{t('tukenen.yoneticiAcar')}</span>
              ) : (
                <Button variant={p.active ? 'secondary' : 'soft'} loading={busy === p.id} disabled={!!busy && busy !== p.id} onClick={() => void set(p.id, p.name, !p.active)} className="shrink-0 text-sm font-semibold">
                  {p.active ? t('tukenen.isaretle') : t('urunDurum.satisaAc')}
                </Button>
              )}
            </li>
          );
        })}
      </ul>
    </Modal>
  );
}
