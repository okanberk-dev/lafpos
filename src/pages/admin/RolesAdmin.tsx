import { useProfil, useRolAdi } from '@/lib/profilKapisi';
import { ekranYetkiAdi, yetkiGrubuAdi } from '@shared/profil-ekranlari';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Check, Lock, RotateCcw, Save } from 'lucide-react';
import { useCallback, useMemo, useState } from 'react';
import type { Permission, Role } from '@shared/permissions';
import { Badge, CARD, PageHeader, TableSkeleton } from '@/components/admin/ui';
import { Button, IconButton } from '@/components/ui/Button';
import { Field, Select } from '@/components/ui/Field';
import { ErrorState } from '@/components/ui/misc';
import { errorMessage, get, put } from '@/lib/api';
import { useSiteBagli } from '@/lib/boot';
import { cn } from '@/lib/cn';
import { useDilDegeri } from '@/lib/dil';
import { useMagazaT } from '@/lib/magaza-dili';
import { type Dil, VARSAYILAN_DIL } from '@shared/dil';
import type { SubeProfili } from '@shared/profil';
import { useMediaQuery } from '@/lib/hooks';
import { joinMeta } from '@/lib/text';
import { toast } from '@/lib/toast';
import { useUnsavedGuard } from '@/lib/unsavedGuard';

interface RoleRow {
  role: Role;
  label: string;
  locked: boolean;
  permissions: Permission[];
  defaults: Permission[];
  custom: boolean;
  users: number;
}
interface RolesData {
  groups: { key: string; label: string; permissions: Permission[] }[];
  roles: RoleRow[];
}

const sameSet = (a: Permission[], b: Permission[]) => a.length === b.length && a.every((p) => b.includes(p));
/** Yetki grubunun etiketi: cümle düzeninde (büyük harf yalnız kenar çubuğunun grup etiketlerinde) */
const GROUP_LABEL = 'text-[13px] font-semibold text-[var(--admin-text-soft)]';
/** "Kasiyer / Barista" dar sütunda "Kasiyer /" ve "Barista" diye kırılır: eğik çizgi yalnız kalmaz (bölünmez boşluk) */
const keepSlash = (label: string) => label.replace(' / ', '\u00a0/ ');
/**
 * Grubun adı seçili dilde (KS26): Türkçede sunucunun adı aynen (profil ayarı sunucuda, `GET /admin/roles`), başka dilde
 * sözlükten (`yetkiGrubuAdi`)
 */
const grupAdi = (g: { key: string; label: string }, dil: Dil, profil: SubeProfili | null | undefined) => (dil === VARSAYILAN_DIL ? g.label : yetkiGrubuAdi(g.key, g.label, dil, profil));
/** Grubun açık yetki sayısı: "6 / 9"; ekran okuyucuya "açık" eki (seçili dilde) */
const countOf = (on: number, total: number, acik: string) => (
  <>
    {on} / {total}
    <span className="sr-only">{acik}</span>
  </>
);

/**
 * Kilitli rolün (patron) yetkisi: gri kutuda tik. Devre dışı onay kutusu soluk gri çizilir, okunmaz; kutu yerinde kalır
 * (ekran okuyucu "işaretli, devre dışı" okur), görünen işaret bu
 */
function LockedMark({ on, className }: { on: boolean; className?: string }) {
  return (
    <span aria-hidden="true" className={cn('grid shrink-0 place-items-center rounded-md bg-[var(--admin-panel)] text-[var(--admin-text-soft)]', className)}>
      {on && <Check className="size-3.5 stroke-[2.5]" />}
    </span>
  );
}

/** Açık yetkinin oranı: ince hap iz, turuncu dolgu (raporların yatay çubuğu); sayı yanında yazılı, çubuk süs */
function PermMeter({ on, total }: { on: number; total: number }) {
  return (
    <div aria-hidden="true" className="h-1.5 overflow-hidden rounded-[var(--r-track)]" style={{ background: 'var(--chart-track)' }}>
      <div className="h-full rounded-[var(--r-track)] transition-[width] duration-300 motion-reduce:transition-none" style={{ width: `${total ? (on / total) * 100 : 0}%`, background: 'var(--chart-accent)' }} />
    </div>
  );
}

/**
 * Roller ve yetkiler: her rolün yetki seti burada düzenlenir,
 * o roldeki herkese uygulanır; kişiye özel ek ya da kaldırılan yetki Personel sayfasında kalır. Patron rolü
 * kilitli. Bilgisayarda roller sütun, yetkiler satır; telefonda rol seçilip yetkileri liste olarak. Matris iki
 * ekran boyu: değişiklik varken altta yapışkan şerit (Vazgeç, Kaydet), sayfadan çıkarken sorulur (Ayarlar gibi).
 */
export default function RolesAdmin() {
  const site = useSiteBagli();
  // Mağaza şubesinde yetki adları kafe sözü geçmeden (KP-12; shared/profil-ekranlari.ts); seçili dilde (KS26)
  const profil = useProfil();
  const t = useMagazaT();
  const dil = useDilDegeri();
  const ad = (p: Permission) => ekranYetkiAdi(p, dil, site, profil);
  /** Rolün ve grubun adı seçili dilde (sunucunun Türkçe `label`'ı yerine; Türkçesi aynı) */
  const adi = useRolAdi();
  const rolAdi = (r: RoleRow) => adi(r.role);
  const qc = useQueryClient();
  const data = useQuery({ queryKey: ['admin', 'roles'], queryFn: () => get<RolesData>('/admin/roles') });
  const [draft, setDraft] = useState<Partial<Record<Role, Permission[]>>>({});
  const [phoneRole, setPhoneRole] = useState<Role>('kasiyer');
  const [saving, setSaving] = useState(false);
  const wide = useMediaQuery('(min-width: 768px)');

  const roles = useMemo(() => data.data?.roles ?? [], [data.data]);
  const current = (r: RoleRow) => draft[r.role] ?? r.permissions;
  const changed = (r: RoleRow) => !!draft[r.role] && !sameSet(draft[r.role]!, r.permissions);
  const dirty = roles.filter(changed);
  // Kenar çubuğu, alt sekme, komut paleti, geri tuşu ve sekmeyi kapatmak kaydedilmemiş değişikliği sorar
  useUnsavedGuard(dirty.length > 0);

  const toggle = (r: RoleRow, p: Permission) => {
    if (r.locked) return;
    const list = current(r);
    setDraft({ ...draft, [r.role]: list.includes(p) ? list.filter((x) => x !== p) : [...list, p] });
  };
  const reset = (r: RoleRow) => setDraft({ ...draft, [r.role]: r.defaults });
  // Telefonda bildirim yapışkan şeridin üstünde durur: şerit telefonda iki satır (yazı, düğmeler), boyu html'de
  // --action-bar-h (lib/toast.tsx; adisyondaki gibi). Şerit sökülünce silinir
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
  // Roller sırayla kaydedilir: biri reddedilirse önce kaydedilenler taslaktan düşer (sayaç kalanları gösterir), ekran
  // sunucudaki durumu yeniden okur, ileti hangi rolün kaydedilemediğini söyler. Başarı bildirimi taslak düştükten sonra:
  // telefonda bildirim şerit varken onun üstünde durur, şerit kalkınca aşağı zıplamasın
  const save = async () => {
    if (saving) return;
    setSaving(true);
    const saved: RoleRow[] = [];
    try {
      for (const r of dirty) {
        try {
          await put(`/admin/roles/${r.role}`, { permissions: draft[r.role] });
        } catch (e) {
          toast.err(saved.length ? t('roller.hataKaydedilenler', { rol: rolAdi(r), hata: errorMessage(e), kaydedilenler: saved.map(rolAdi).join(', ') }) : t('roller.hata', { rol: rolAdi(r), hata: errorMessage(e) }));
          return;
        }
        saved.push(r);
      }
    } finally {
      // Önce sunucunun yeni hâli okunur, sonra taslak düşer (kaydedilen rol bir an eski yetkileriyle görünmesin)
      await qc.invalidateQueries({ queryKey: ['admin', 'roles'] }).catch(() => undefined);
      if (saved.length) {
        setDraft((d) => {
          const next = { ...d };
          for (const r of saved) delete next[r.role];
          return next;
        });
        qc.invalidateQueries({ queryKey: ['users'] });
      }
      setSaving(false);
    }
    toast.ok(saved.length === 1 ? t('roller.kaydedildi', { rol: rolAdi(saved[0]) }) : t('roller.kaydedildiSayi', { sayi: saved.length }));
  };

  // Telefonda Kaydet yalnız alttaki yapışkan şeritte (değişiklik varken); başlıkta gri, dolu bir düğme durmaz
  const header = (
    <PageHeader
      title={t('yonetim.bolum.roller.ad')}
      description={t('roller.aciklama', { yer: t('yonetim.bolum.personel.ad') })}
      actions={
        data.data && wide ? (
          <Button variant="primary" icon={<Save className="size-4" />} loading={saving} disabled={!dirty.length} onClick={() => void save()}>
            {t('roller.kaydet')}
          </Button>
        ) : undefined
      }
    />
  );

  if (data.isPending)
    return (
      <>
        {header}
        <TableSkeleton rows={10} />
      </>
    );
  if (!data.data)
    return (
      <>
        {header}
        <ErrorState className={CARD} title={t('roller.alinamadi')} error={data.error} onRetry={() => void data.refetch()} retrying={data.isFetching} />
      </>
    );
  const groups = data.data.groups;
  const total = groups.reduce((n, g) => n + g.permissions.length, 0);
  const phone = roles.find((r) => r.role === phoneRole) ?? roles[0];

  return (
    <>
      {header}

      {/* Bilgisayar ve tablet: roller sütun */}
      <div className={cn(CARD, 'hidden overflow-hidden md:block')}>
        <div className="overflow-x-auto" data-overflow-ok>
          <table className="w-full border-collapse text-sm">
            <caption className="sr-only">{t('roller.tabloAdi')}</caption>
            <thead>
              {/* Başlık şeridi kitin DataTable'ı gibi (zemini --table-head-bg); yapışkan ilk hücre opak: kayan hücreler altından görünmez */}
              <tr className="border-b border-[var(--admin-border)] bg-[var(--table-head-bg)]">
                <th scope="col" className="sticky left-0 z-[1] h-12 min-w-44 bg-[var(--admin-surface)] px-4 text-left text-[13px] font-medium text-[var(--admin-text-mute)] md:w-[38%]">
                  {t('roller.yetki')}
                </th>
                {roles.map((r) => {
                  const same = sameSet(current(r), r.defaults);
                  return (
                    <th key={r.role} scope="col" className="px-1 py-2 text-center align-bottom">
                      <span className="flex flex-col items-center gap-1">
                        <span className="inline-flex max-w-20 items-center justify-center gap-1 text-center text-[13px] font-semibold leading-tight text-[var(--admin-text)]">
                          {r.locked && <Lock className="size-3.5 shrink-0 text-[var(--admin-text-mute)]" aria-label={t('roller.kilitli')} />}
                          {keepSlash(rolAdi(r))}
                        </span>
                        <span className="text-xs font-normal text-[var(--admin-text-mute)]">{t('roller.kisi', { sayi: r.users })}</span>
                        {/* "Varsayılana dön" yeri her sütunda ayrılır: değişen sütunun başlığı zıplamaz, komşuları ezilmez */}
                        {r.locked ? (
                          <span aria-hidden="true" className="size-8 pointer-coarse:size-11" />
                        ) : (
                          <IconButton
                            label={t('roller.varsayilanaDonRol', { rol: rolAdi(r) })}
                            title={t('roller.varsayilanaDon')}
                            size="sm"
                            onClick={() => reset(r)}
                            disabled={same}
                            aria-hidden={same || undefined}
                            tabIndex={same ? -1 : undefined}
                            className={cn('text-[var(--admin-primary-ink)] hover:bg-[var(--admin-primary-soft)] hover:text-[var(--admin-primary-ink)] active:bg-[var(--admin-primary-soft)]', same && 'invisible')}
                          >
                            <RotateCcw className="size-4" aria-hidden="true" />
                          </IconButton>
                        )}
                      </span>
                    </th>
                  );
                })}
              </tr>
            </thead>
            {groups.map((g) => (
              <GroupRows key={g.key} group={g} roles={roles} current={current} toggle={toggle} />
            ))}
          </table>
        </div>
      </div>

      {/* Telefon: önce rol (seçicide hepsi görünür) ve özeti bir kartta (açık yetki sayısı, oranın çubuğu, varsayılana dön),
          sonra o rolün yetkileri gruplar hâlinde */}
      <div className="md:hidden">
        <div className={cn(CARD, 'mb-4 p-4')}>
          <Field label={t('roller.rol')}>
            <Select value={phone.role} onChange={(e) => setPhoneRole(e.target.value as Role)}>
              {roles.map((r) => (
                <option key={r.role} value={r.role}>
                  {joinMeta([rolAdi(r), t('roller.kisi', { sayi: r.users }), changed(r) && t('roller.degisti')])}
                </option>
              ))}
            </Select>
          </Field>
          {phone.locked ? (
            <p className="mt-3 flex items-center gap-2 text-[13px] text-[var(--admin-text-mute)]">
              <Lock className="size-3.5 shrink-0" aria-hidden="true" />
              {t('roller.patronKilitli')}
            </p>
          ) : (
            <>
              <p className="mt-3 text-[13px] text-[var(--admin-text-mute)]">
                <span className="font-semibold tabular-nums text-[var(--admin-text)]">
                  {current(phone).length} / {total}
                </span>{' '}
                {t('roller.yetkiAcik')}
              </p>
              <div className="mt-2">
                <PermMeter on={current(phone).length} total={total} />
              </div>
              {!sameSet(current(phone), phone.defaults) && (
                <Button icon={<RotateCcw className="size-4" />} onClick={() => reset(phone)} className="mt-3 w-full">
                  {t('roller.varsayilanaDon')}
                </Button>
              )}
            </>
          )}
        </div>
        <div className="space-y-4">
          {groups.map((g) => (
            <section key={g.key}>
              {/* Grubun adı ve açık yetkisi kartın üstünde, zeminde */}
              <h2 className="flex items-baseline justify-between gap-3 px-1 pb-2">
                <span className={GROUP_LABEL}>{grupAdi(g, dil, profil)}</span>
                <span className="text-xs font-medium tabular-nums text-[var(--admin-text-mute)]">{countOf(g.permissions.filter((p) => current(phone).includes(p)).length, g.permissions.length, t('roller.acikEki'))}</span>
              </h2>
              <ul className={cn(CARD, 'divide-y divide-[var(--admin-divider)] overflow-hidden')}>
                {g.permissions.map((p) => {
                  const on = current(phone).includes(p);
                  return (
                    <li key={p}>
                      <label className={cn('flex min-h-14 items-center gap-3 px-4 py-2.5 text-sm', !phone.locked && 'cursor-pointer')}>
                        <input type="checkbox" checked={on} disabled={phone.locked} onChange={() => toggle(phone, p)} className={cn('size-5 shrink-0 accent-[var(--admin-primary)]', phone.locked && 'sr-only')} />
                        {phone.locked && <LockedMark on={on} className="size-5" />}
                        <span className="min-w-0 flex-1">{ad(p)}</span>
                        {/* Varsayılandan fark: seçim olağan bir karar, alarm değil (kırmızı yalnız alarm ve iptal) */}
                        {!phone.locked && on !== phone.defaults.includes(p) && <Badge tone={on ? 'primary' : 'neutral'}>{on ? t('roller.eklendi') : t('roller.kaldirildi')}</Badge>}
                      </label>
                    </li>
                  );
                })}
              </ul>
            </section>
          ))}
        </div>
      </div>

      {dirty.length > 0 && (
        // Ev çubuğu payını telefonda altındaki sekme çubuğu (AppShell) alır. Telefonda bildirim bu şeridin üstünde durur
        // (data-action-bar, boyu --action-bar-h): kaydedilemeyen rolün hatası Vazgeç ve Kaydet'i örtmez. Şerit zeminde
        // yüzen kart (Ayarlar'daki gibi: kartların hizasında, köşe 18, hafif kalkık gölge), alttan 12 px yukarıda; kenara
        // taşan negatif pay yok, telefonda kabın 8 px payını aşmaz
        <div data-action-bar="" className="sticky bottom-0 pointer-events-none z-10 mt-4 pb-3" ref={measureActionBar}>
          <div className="pointer-events-auto flex items-center gap-3 rounded-[var(--r-card)] border border-[var(--card-line)] bg-[var(--admin-surface)] px-4 py-3 shadow-[var(--shadow-lift)] sm:px-5">
            {/* Telefonda yazı yalnız ekran okuyucuya (kısa biçimiyle; hangi rolün değiştiği seçicide "değişti" diye yazar).
                Sarı nokta: kaydedilmemiş */}
            <span className="flex min-w-0 items-center gap-2 text-[13px] text-[var(--admin-text-soft)] max-sm:sr-only">
              <span aria-hidden="true" className="size-2 shrink-0 rounded-full bg-[var(--admin-warning)]" />
              <span className="sm:hidden">{t('roller.kaydedilmemis')}</span>
              <span className="max-sm:hidden">{dirty.length === 1 ? t('roller.kaydedilmemisRol', { rol: rolAdi(dirty[0]) }) : t('roller.kaydedilmemisSayi', { sayi: dirty.length })}</span>
            </span>
            <span className="flex-1" />
            <Button disabled={saving} onClick={() => setDraft({})}>
              {t('ui.vazgec')}
            </Button>
            <Button variant="primary" icon={<Save className="size-4" />} loading={saving} onClick={() => void save()}>
              {t('roller.kaydet')}
            </Button>
          </div>
        </div>
      )}
    </>
  );
}

function GroupRows({
  group,
  roles,
  current,
  toggle,
}: {
  group: RolesData['groups'][number];
  roles: RoleRow[];
  current: (r: RoleRow) => Permission[];
  toggle: (r: RoleRow, p: Permission) => void;
}) {
  const site = useSiteBagli();
  // Mağaza şubesinde yetki adları kafe sözü geçmeden (KP-12; shared/profil-ekranlari.ts); seçili dilde (KS26)
  const profil = useProfil();
  const t = useMagazaT();
  const rolAdi = useRolAdi();
  const dil = useDilDegeri();
  const ad = (p: Permission) => ekranYetkiAdi(p, dil, site, profil);
  // Her grup kendi gövdesi: grup başlığı yalnız kendi satırlarına (rowgroup); ilk sütun yatay kaydırmada yerinde kalır
  return (
    <tbody>
      <tr className="border-t border-[var(--admin-border)] bg-[var(--admin-panel)]">
        <th scope="rowgroup" className={cn('sticky left-0 z-[1] bg-[var(--admin-panel)] px-4 py-2 text-left', GROUP_LABEL)}>
          {grupAdi(group, dil, profil)}
        </th>
        {/* Ara toplam: her rolün bu gruptaki açık yetkisi ("6 / 9"), sütununun hizasında */}
        {roles.map((r) => (
          <td key={r.role} className="px-1 py-2 text-center text-xs font-medium tabular-nums text-[var(--admin-text-mute)]">
            {countOf(group.permissions.filter((p) => current(r).includes(p)).length, group.permissions.length, t('roller.acikEki'))}
          </td>
        ))}
      </tr>
      {group.permissions.map((p) => (
        <tr key={p} className="group border-t border-[var(--admin-divider)] hover:bg-[var(--hover-solid)]">
          <th scope="row" className="sticky left-0 z-[1] bg-[var(--admin-surface)] px-4 py-2 text-left font-normal text-[var(--admin-text)] group-hover:bg-[var(--hover-solid)]">
            {ad(p)}
          </th>
          {roles.map((r) => {
            const on = current(r).includes(p);
            const changed = !r.locked && on !== r.defaults.includes(p);
            return (
              <td key={r.role} className="px-1 py-1 text-center">
                <label className={cn('inline-grid size-11 place-items-center rounded-md pointer-fine:size-8', !r.locked && 'cursor-pointer hover:bg-[var(--admin-panel)]', changed && 'bg-[var(--admin-primary-soft)]')}>
                  <input
                    type="checkbox"
                    checked={on}
                    disabled={r.locked}
                    onChange={() => toggle(r, p)}
                    aria-label={t('roller.hucre', { rol: rolAdi(r.role), yetki: ad(p) })}
                    className={cn('size-4 accent-[var(--admin-primary)]', r.locked && 'sr-only')}
                  />
                  {r.locked && <LockedMark on={on} className="size-4" />}
                </label>
              </td>
            );
          })}
        </tr>
      ))}
    </tbody>
  );
}
