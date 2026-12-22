import { useQuery, useQueryClient } from '@tanstack/react-query';
import { BadgePercent, Globe, ListChecks, Plus, Save } from 'lucide-react';
import { useMemo, useState } from 'react';
import { tl } from '@shared/money';
import type { HappyHourDTO, ProductDTO } from '@shared/types';
import { Button } from '@/components/ui/Button';
import { confirmDialog } from '@/components/ui/Confirm';
import { Chip, Field, Input, Label, NumberInput, Toggle } from '@/components/ui/Field';
import { Modal } from '@/components/ui/Modal';
import { ErrorState, ListSkeleton, Skeleton } from '@/components/ui/misc';
import { groupDraft, newGroupDraft, OptionGroupEditor, type OptionGroupDraft } from '@/components/admin/OptionGroupEditor';
import { Badge, Card, CARD, EmptyState, PageHeader, TONE_SOFT } from '@/components/admin/ui';
import { del, errorMessage, get, post, put } from '@/lib/api';
import { useBoot } from '@/lib/boot';
import { cn } from '@/lib/cn';
import { toast } from '@/lib/toast';
import { t, useT } from '@/lib/dil';

interface Group {
  id: string;
  name: string;
  kind: 'single' | 'multi' | 'counter';
  required: boolean;
  maxSelect: number;
  sort: number;
  active: boolean;
  extSource: string | null;
}
interface Item {
  id: string;
  groupId: string;
  name: string;
  price: number;
  isDefault: boolean;
  maxQty: number;
  sort: number;
  active: boolean;
}

const KIND_LABEL = { get single() { return t('secenek.tur.tek'); }, get multi() { return t('secenek.tur.coklu'); }, get counter() { return t('secenek.tur.adetli'); } };
/** Haftanın günleri (1 pazartesi); kısa adları raporların sözlüğünden */
const DAYS = ['pzt', 'sal', 'car', 'per', 'cum', 'cmt', 'paz'] as const;

/** Kuralın günleri okunur biçimde: bütün hafta, hafta içi ve hafta sonu adıyla; öteki günler kısaltmayla */
function dayText(days: number[]): string {
  const sorted = [...days].sort((a, b) => a - b);
  const key = sorted.join();
  if (key === '1,2,3,4,5,6,7') return t('secenek.gun.her');
  if (key === '1,2,3,4,5') return t('secenek.gun.haftaIci');
  if (key === '6,7') return t('secenek.gun.haftaSonu');
  return sorted.map((x) => t(`rapor.haftaGunu.${DAYS[x - 1]}`)).join(', ');
}

export default function OptionsAdmin() {
  const t = useT();
  const boot = useBoot();
  const qc = useQueryClient();
  const data = useQuery({ queryKey: ['admin', 'menu'], queryFn: () => get<{ categories: { id: string; name: string; sort: number }[]; products: ProductDTO[]; optionGroups: Group[]; optionItems: Item[] }>('/admin/menu') });
  const hh = useQuery({ queryKey: ['admin', 'happy'], queryFn: () => get<HappyHourDTO[]>('/admin/happy-hours') });
  const [edit, setEdit] = useState<OptionGroupDraft | null>(null);
  const [happy, setHappy] = useState<(Omit<HappyHourDTO, 'id'> & { id?: string }) | null>(null);
  const [saving, setSaving] = useState(false);
  // Eksik alan Kaydet'e basınca alanın altında söylenir (düğme sessizce soluk kalmaz)
  const [tried, setTried] = useState(false);
  const refresh = () => {
    qc.invalidateQueries({ queryKey: ['admin'] });
    qc.invalidateQueries({ queryKey: ['bootstrap'] });
  };

  const happyErrors = happy ? { name: happy.name.trim() ? null : t('secenek.kural.adGerekli'), days: happy.days.length ? null : t('secenek.kural.gunGerekli') } : null;
  const openHappy = (h: NonNullable<typeof happy>) => {
    setTried(false);
    setHappy(h);
  };

  const saveHappy = async () => {
    if (!happy) return;
    if (happyErrors?.name || happyErrors?.days) {
      setTried(true);
      return;
    }
    setSaving(true);
    try {
      const { id, ...body } = happy;
      if (id) await put(`/admin/happy-hours/${id}`, body);
      else await post('/admin/happy-hours', body);
      toast.ok(t('secenek.kural.kaydedildi'));
      setHappy(null);
      refresh();
    } catch (e) {
      toast.err(errorMessage(e));
    } finally {
      setSaving(false);
    }
  };
  const removeHappy = async (h: HappyHourDTO) => {
    if (!(await confirmDialog({ title: t('secenek.kural.silOnay', { name: h.name }), body: t('secenek.kural.silMetni'), confirmLabel: t('secenek.kural.sil') }))) return;
    try {
      await del(`/admin/happy-hours/${h.id}`);
      toast.ok(t('secenek.kural.silindi', { name: h.name }));
      refresh();
    } catch (e) {
      toast.err(errorMessage(e));
    }
  };

  const groups = data.data?.optionGroups ?? [];
  const items = data.data?.optionItems ?? [];
  const products = useMemo(() => data.data?.products ?? [], [data.data]);
  // Düzenleyicinin ürün listesi kategori sırasıyla, kategori adıyla
  const productChoices = useMemo(() => {
    const cats = data.data?.categories ?? [];
    const order = new Map(cats.map((c, i) => [c.id, i]));
    return [...products]
      .sort((a, b) => (order.get(a.categoryId) ?? 999) - (order.get(b.categoryId) ?? 999))
      .map((p) => ({ id: p.id, name: p.name, category: cats.find((c) => c.id === p.categoryId)?.name }));
  }, [products, data.data]);
  const linkedTo = (groupId: string) => products.filter((p) => p.optionGroupIds.includes(groupId)).map((p) => p.id);
  const localCount = groups.filter((g) => !g.extSource).length;
  const newGroup = () => setEdit(newGroupDraft());
  const newHappy = () => openHappy({ name: '', days: [1, 2, 3, 4, 5], start: '15:00', end: '17:00', percent: 15, categoryIds: [], productIds: [], active: true });

  return (
    <div className="space-y-4">
      <PageHeader
        title={t('yonetim.bolum.secenekler.ad')}
        // Site bağı olmayan kasada (DS-2) sitenin sabit listesi yok: gruplar kasada açılır
        description={boot.integrations.laffogatoUrl ? t('secenek.aciklama.site') : t('secenek.aciklama.sade')}
        actions={
          <Button variant="primary" icon={<Plus className="size-4" />} onClick={newGroup}>
            {t('secenek.grupEkle')}
          </Button>
        }
      />
      {data.isPending ? (
        <div role="status" aria-label={t('ui.yukleniyor')} className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
          {[0, 1, 2].map((i) => (
            <Skeleton key={i} className="h-32 rounded-[var(--r-card)]" />
          ))}
        </div>
      ) : data.isError && !data.data ? (
        <ErrorState className={CARD} title={t('secenek.alinamadi')} error={data.error} onRetry={() => void data.refetch()} retrying={data.isFetching} />
      ) : groups.length === 0 ? (
        <EmptyState icon={<ListChecks />} title={t('secenek.grupYok')} action={<Button variant="primary" icon={<Plus className="size-4" />} onClick={newGroup}>{t('secenek.grupEkle')}</Button>}>
          {boot.integrations.laffogatoUrl ? t('secenek.grupYokNot.site') : t('secenek.grupYokNot.sade')}
        </EmptyState>
      ) : (
      <section aria-labelledby="secenek-gruplari" className="space-y-3">
        {/* Bölüm başlığı kart başlığının ölçüsünde (16/600); yanında kaçının siteden, kaçının yerel olduğu: rozetleri açıklar
            ve kartların ızgarasını aşağıdaki Happy hour kartından ayırır */}
        <div className="flex flex-wrap items-baseline gap-x-2">
          <h2 id="secenek-gruplari" className="text-base font-semibold leading-6 tracking-[-0.015em] text-[var(--admin-text)]">
            {t('secenek.gruplar')}
          </h2>
          <span className="text-[13px] tabular-nums text-[var(--admin-text-mute)]">
            {t('secenek.grupSayisi', { groups: groups.length, localCount: localCount > 0 ? t('secenek.yerelSayisi', { localCount }) : '' })}
          </span>
        </div>
      <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
        {groups.map((g) => {
          const its = items.filter((i) => i.groupId === g.id && i.active);
          const linked = linkedTo(g.id);
          return (
            <Card flush
              key={g.id}
              // Kapalı grup soluk değil (metin AA altına düşer, Düzenle devre dışı görünür): gri zemin ve "Kapalı" rozeti
              className={cn(!g.active && 'bg-[var(--admin-surface-2)]')}
              title={
                <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
                  {g.name}
                  {/* Kaynak bilgidir, olumlu durum değil: sitenin her yerdeki tonu (kategori çubuğunda "Site kategorisi") */}
                  {g.extSource ? (
                    <Badge tone="info">
                      <Globe aria-hidden="true" className="size-3" />{' '}{t('secenek.site')}
                    </Badge>
                  ) : (
                    <Badge>{t('secenek.yerel')}</Badge>
                  )}
                  {!g.active && <Badge>{t('secenek.kapali')}</Badge>}
                </span>
              }
              // Grubun türü ve kapsamı kartın alt satırında (13 px, kitin kart başlığı): başlık bloğu iki satır olunca
              // Düzenle onun ortasında durur, site grubunun düğmesiz kartıyla çipler aynı hizadan başlar
              subtitle={
                <>
                  {KIND_LABEL[g.kind]}
                  {g.kind === 'multi' && t('secenek.enCokSecim', { maxSelect: g.maxSelect })}
                  {/* Adetli grupta zorunluluk sayılmaz (sıfır adet de geçerli) */}
                  {g.required && g.kind !== 'counter' && t('secenek.zorunluEk')}
                  {` · ${linked.length ? t('secenek.urunSayisi', { linked: linked.length }) : t('secenek.urunsuz')}`}
                </>
              }
              actions={
                !g.extSource && (
                  <Button size="sm" onClick={() => setEdit(groupDraft(g, its, linked))}>
                    {t('secenek.duzenle')}
                  </Button>
                )
              }
            >
              {/* Seçenek çipleri: ad mürekkepte, ek ücret ve adet sınırı ikincil tonda (tablo rakamı); varsayılan gri zeminde */}
              {its.length ? (
                <ul className="flex flex-wrap gap-1.5 px-4 pb-4 sm:px-5 sm:pb-5">
                  {its.map((i) => (
                    <li key={i.id} className={cn('inline-flex items-baseline gap-1.5 rounded-[var(--r-chip)] border border-[var(--admin-border)] px-2.5 py-1 text-xs text-[var(--admin-text)]', i.isDefault && 'bg-[var(--admin-panel)]')}>
                      <span>{i.name}</span>
                      {i.price > 0 && <span className="tabular-nums text-[var(--admin-text-soft)]">+{tl(i.price)}</span>}
                      {g.kind === 'counter' && i.maxQty > 1 && <span className="text-[var(--admin-text-mute)]">{t('secenek.enCokAdet', { maxQty: i.maxQty })}</span>}
                      {i.isDefault && <span className="text-[11px] text-[var(--admin-text-mute)]">{t('secenek.varsayilan')}</span>}
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="px-4 pb-4 text-[13px] text-[var(--admin-text-mute)] sm:px-5 sm:pb-5">{t('secenek.acikYok')}</p>
              )}
            </Card>
          );
        })}
      </div>
      </section>
      )}

      {/* Izgaradan bir boy açık durur (kartlar arası 12, bölümler arası 24): ayrı bir bölüm olduğu okunur */}
      <Card
        className="mt-6"
        title={t('secenek.happyHour')}
        subtitle={t('secenek.happyHourAlt')}
        actions={
          <Button size="sm" icon={<Plus className="size-4" />} onClick={newHappy}>
            {t('secenek.kural.ekle')}
          </Button>
        }
        flush
      >
        {hh.isPending ? (
          <ListSkeleton rows={2} />
        ) : hh.isError && !hh.data ? (
          <ErrorState compact title={t('secenek.kural.alinamadi')} error={hh.error} onRetry={() => void hh.refetch()} retrying={hh.isFetching} />
        ) : !hh.data?.length ? (
          <EmptyState bare icon={<BadgePercent />} title={t('secenek.kural.yok')} action={<Button size="sm" icon={<Plus className="size-4" />} onClick={newHappy}>{t('secenek.kural.ekle')}</Button>}>
            {t('secenek.kural.yokNot')}
          </EmptyState>
        ) : (
        <ul className="divide-y divide-[var(--admin-divider)]">
          {hh.data.map((h) => (
            // Solda indirim oranı karoda (açık kuralda yumuşak turuncu, kapalıda gri): kurallar bir bakışta oranla
            // ayrılır. Telefonda düğmeler adın altına, adın hizasından başlayan kendi satırına iner (ad sıkışmaz)
            <li key={h.id} className="flex flex-wrap items-center gap-x-3 gap-y-2 px-4 py-3.5 text-sm sm:px-5">
              <span className={cn('grid size-11 shrink-0 place-items-center rounded-[var(--r-tile)] text-sm font-bold tabular-nums tracking-[-0.02em]', h.active ? TONE_SOFT.primary : TONE_SOFT.neutral)}>%{h.percent}</span>
              <span className="min-w-0 flex-[1_1_12rem]">
                <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
                  <span className="font-semibold text-[var(--admin-text)]">{h.name}</span>
                  <Badge tone={h.active ? 'success' : 'neutral'} dot>
                    {h.active ? t('secenek.kural.acik') : t('secenek.kapali')}
                  </Badge>
                </span>
                <span className="mt-0.5 block text-[13px] text-[var(--admin-text-mute)]">
                  {dayText(h.days)} · {h.start}–{h.end} · {h.categoryIds.length ? h.categoryIds.map((c) => boot.categories.find((x) => x.id === c)?.name).filter(Boolean).join(', ') : t('secenek.kural.butunMenu')}
                </span>
              </span>
              <span className="flex shrink-0 gap-2 max-sm:w-full max-sm:pl-14">
                <Button size="sm" onClick={() => openHappy({ ...h })}>
                  {t('secenek.duzenle')}
                </Button>
                <Button size="sm" variant="dangerOutline" onClick={() => void removeHappy(h)}>
                  {t('secenek.kural.silKisa')}
                </Button>
              </span>
            </li>
          ))}
        </ul>
        )}
      </Card>

      {edit && (
        <OptionGroupEditor
          key={edit.id ?? 'yeni'}
          initial={edit}
          products={productChoices}
          onClose={() => setEdit(null)}
          onSaved={({ name }) => {
            toast.ok(t('secenek.kaydedildi', { name }));
            setEdit(null);
            refresh();
          }}
        />
      )}

      <Modal
        open={!!happy}
        onClose={() => setHappy(null)}
        title={t('secenek.kural.baslik')}
        footer={
          // Telefonda iki eşit düğme (onay penceresi gibi); geniş ekranda sağa yaslı
          <div className="flex justify-end gap-2 max-sm:[&>*]:flex-1">
            <Button onClick={() => setHappy(null)}>{t('ui.vazgec')}</Button>
            <Button variant="primary" icon={<Save className="size-4" />} loading={saving} onClick={() => void saveHappy()}>
              {t('ayarlar.kaydet')}
            </Button>
          </div>
        }
      >
        {happy && (
          <div className="space-y-3 p-5">
            {/* Başlangıç ve bitiş telefonda da yan yana (bir aralığın iki ucu, saat alanı dar sütuna sığar); ad ve oran
                telefonda tam genişlikte */}
            <div className="grid grid-cols-2 gap-3">
              <Field label={t('secenek.kural.ad')} className="col-span-2 sm:col-span-1" required error={tried ? happyErrors?.name : null}>
                <Input value={happy.name} onChange={(e) => setHappy({ ...happy, name: e.target.value })} placeholder={t('secenek.kural.adOrnek')} />
              </Field>
              <Field label={t('secenek.kural.indirim')} className="col-span-2 sm:col-span-1" hint="1–100">
                <NumberInput value={happy.percent} min={1} max={100} onCommit={(percent) => setHappy({ ...happy, percent })} />
              </Field>
              <Field label={t('secenek.kural.baslangic')}>
                <Input type="time" value={happy.start} onChange={(e) => setHappy({ ...happy, start: e.target.value })} />
              </Field>
              <Field label={t('secenek.kural.bitis')}>
                <Input type="time" value={happy.end} onChange={(e) => setHappy({ ...happy, end: e.target.value })} />
              </Field>
            </div>
            <div role="group" aria-label={t('secenek.kural.gunler')}>
              <Label hint={t('secenek.kural.gunlerNot')}>{t('secenek.kural.gunler')}</Label>
              {/* Yedi gün tek sırada eşit hücrelerde: telefonda "Paz" alt satıra tek başına düşmez. Kitin seçim çipi (ürün
                  çekmecesindeki seçenek grubu çipiyle aynı): kapsül, mürekkep seçim */}
              <div className="grid grid-cols-7 gap-1.5">
                {DAYS.map((d, i) => {
                  const on = happy.days.includes(i + 1);
                  return (
                    <Chip key={d} on={on} onClick={() => setHappy({ ...happy, days: on ? happy.days.filter((x) => x !== i + 1) : [...happy.days, i + 1].sort((a, b) => a - b) })} className="px-0">
                      {t(`rapor.haftaGunu.${d}`)}
                    </Chip>
                  );
                })}
              </div>
              {tried && happyErrors?.days && (
                <p role="alert" className="mt-1.5 text-[13px] text-[var(--admin-danger-ink)]">
                  {happyErrors.days}
                </p>
              )}
            </div>
            <div role="group" aria-label={t('secenek.kural.kategoriler')}>
              <Label hint={t('secenek.kural.kategorilerNot')}>{t('secenek.kural.kategoriler')}</Label>
              <div className="flex flex-wrap gap-1.5">
                {boot.categories.map((c) => {
                  const on = happy.categoryIds.includes(c.id);
                  return (
                    <Chip key={c.id} on={on} onClick={() => setHappy({ ...happy, categoryIds: on ? happy.categoryIds.filter((x) => x !== c.id) : [...happy.categoryIds, c.id] })}>
                      {c.name}
                    </Chip>
                  );
                })}
              </div>
            </div>
            {/* Seçenek grubundaki "Grup açık" gibi: etiket ve ipucu solda, anahtar sağda */}
            <div className="border-t border-[var(--admin-divider)] pt-3">
              <Toggle block checked={happy.active} onChange={(v) => setHappy({ ...happy, active: v })} label={t('secenek.kural.acikMi')} hint={t('secenek.kural.acikMiNot')} />
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
}
