import { useKapi, useProfil, useRolAdi } from '@/lib/profilKapisi';
import { ekranYetkiAdi, formRolu, rolAcik, yeniKisiRolu, yetkiAcik, yetkiGrubuAdi, yetkiSayaci } from '@shared/profil-ekranlari';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Check, KeyRound, Lock, Pencil, Plus, Power, Save, SearchX } from 'lucide-react';
import { useMemo, useState } from 'react';
import { useSearchParams } from 'react-router';
import { ALL_PERMISSIONS, effectivePermissions, type Permission, PERMISSION_GROUPS, type Role, ROLE_DEFAULTS, type RoleMatrix, ROLES } from '@shared/permissions';
import { ActionMenu, Badge, CARD, type Column, DataTable, EmptyState, PageHeader, QuickLook, SearchField, StatusTabs, TableSkeleton } from '@/components/admin/ui';
import { Button } from '@/components/ui/Button';
import { Field, Input, Label, NumberInput, Select, Toggle } from '@/components/ui/Field';
import { Avatar, ErrorState, Notice } from '@/components/ui/misc';
import { errorMessage, get, patch, post } from '@/lib/api';
import { useSiteBagli } from '@/lib/boot';
import { useAuth } from '@/lib/auth';
import { DIL_ADI, type Dil, DILLER, gecerliDil, kucuk } from '@shared/dil';
import { cn } from '@/lib/cn';
import { type Ceviri, useDilDegeri, useT } from '@/lib/dil';
import { tarihSaat } from '@/lib/rapor-bicim';
import { useFinePointer } from '@/lib/hooks';
import { fold } from '@/lib/shell';
import { toast } from '@/lib/toast';
import { StaffLinkSection } from './StaffLink';

interface UserRow {
  id: string;
  name: string;
  role: Role;
  color: string;
  active: boolean;
  permGrant: Permission[];
  permRevoke: Permission[];
  maxDiscountPct: number;
  lastLoginAt: number | null;
  /** lafmaliyet personel kaydı (`s:<id>`); eski sunucu göndermez */
  staffRef?: string | null;
  /** Kişinin ekran dili; seçilmemişse alan yok */
  dil?: Dil;
  /** Bağlı panel hesabının dili: kişi kasada seçmediyse ekranı bu dilde; yoksa alan yok */
  panelDil?: Dil;
}
type Draft = Omit<UserRow, 'id' | 'lastLoginAt' | 'staffRef' | 'dil' | 'panelDil'> & { id?: string; pin: string; dil: Dil | null };

const COLORS = ['#1e4031', '#6b1a2b', '#a87c2e', '#3f6b8a', '#5e8f45', '#a23e6b', '#9a3b2f', '#7a6a5f'];

/** Son giriş: "az önce", "12 dk önce", "3 sa önce", sonra tarih (Innex: "Şu an aktif / 3 saat önce"); seçili dilde (KS26) */
function since(t: Ceviri, dil: Dil, at: number | null): string {
  if (!at) return t('personel.hicGirmedi');
  const min = Math.round((Date.now() - at) / 60_000);
  if (min < 2) return t('personel.azOnce');
  if (min < 60) return t('personel.dkOnce', { sayi: min });
  if (min < 24 * 60) return t('personel.saOnce', { sayi: Math.round(min / 60) });
  return tarihSaat(at, dil);
}

/** Ad altındaki satır: "Son giriş 12 dk önce" ya da "Hiç girmedi" (küçük harf dilin kuralıyla) */
const lastSeen = (t: Ceviri, dil: Dil, at: number | null) => (at ? t('personel.sonGiris', { ne: kucuk(since(t, dil, at)) }) : since(t, dil, at));

/**
 * Rol rozeti sakin ve renksiz; her şeyi gören patron Roller'deki kilitle ayrılır (mor online siparişin, kırmızı
 * alarmın rengi: rol bir durum değil)
 */
function RoleBadge({ role }: { role: Role }) {
  const rolAdi = useRolAdi();
  return (
    <Badge>
      {role === 'patron' && <Lock className="size-3" aria-hidden="true" />}
      {rolAdi(role)}
    </Badge>
  );
}

/** Yetki grubunun etiketi: cümle düzeninde (büyük harf yalnız kenar çubuğunun grup etiketlerinde) */
const GROUP_LABEL = 'text-[13px] font-semibold text-[var(--admin-text-soft)]';
/** Çekmecenin bölüm başlığı kart başlığının ölçüsünde (16/600): 13 px alan etiketlerinden ayrılır (Ödeme türleri gibi) */
const SECTION_TITLE = 'text-base font-semibold leading-6 tracking-[-0.015em] text-[var(--admin-text)]';

/** Açık yetkinin oranı: ince hap iz, turuncu dolgu (raporların yatay çubuğu); sayı yanında yazılı, çubuk süs */
function PermMeter({ on, total }: { on: number; total: number }) {
  return (
    <div aria-hidden="true" className="h-1.5 overflow-hidden rounded-[var(--r-track)]" style={{ background: 'var(--chart-track)' }}>
      <div className="h-full rounded-[var(--r-track)] transition-[width] duration-300 motion-reduce:transition-none" style={{ width: `${total ? (on / total) * 100 : 0}%`, background: 'var(--chart-accent)' }} />
    </div>
  );
}

/**
 * Personel (Innex personel listesi ve §3 fikir 9): rol rozeti, kişiye özel ek ve kaldırılan yetki satırda, son giriş
 * adın altında "3 sa önce" biçiminde; düzenleme sağdan açılan çekmecede, yetkiler tablo olarak. ?kisi=<id>|yeni,
 * "PIN değiştir" ayrıca &odak=pin (PIN alanı odaklı açılır).
 */
export default function UsersAdmin() {
  const qc = useQueryClient();
  const me = useAuth((s) => s.me);
  const t = useT();
  const dil = useDilDegeri();
  const rolAdi = useRolAdi();
  // Mağazada adisyon yok, satış var
  const masali = useKapi('masa');
  const [params, setParams] = useSearchParams();
  const data = useQuery({ queryKey: ['users', 'admin'], queryFn: () => get<UserRow[]>('/admin/users') });
  // lafmaliyet bağlantısı tanımlı mı: kişi çekmecesinin "lafmaliyet personeli" bölümü (liste yalnız bağlıyken çekilir)
  const sync = useQuery({ queryKey: ['sync', 'status'], queryFn: () => get<{ lafmaliyet?: { configured: boolean } }>('/sync/status'), staleTime: 60_000 });
  // Rol yetkileri Roller sayfasında değişebilir: "rol varsayılanı" o anki rol setidir
  const roles = useQuery({ queryKey: ['admin', 'roles'], queryFn: () => get<{ roles: { role: Role; permissions: Permission[]; custom: boolean }[] }>('/admin/roles') });
  const matrix: RoleMatrix = Object.fromEntries((roles.data?.roles ?? []).filter((r) => r.custom).map((r) => [r.role, r.permissions]));
  const [tab, setTab] = useState<'tumu' | 'etkin' | 'kapali'>('etkin');
  const [q, setQ] = useState('');
  const openId = params.get('kisi');
  const refresh = () => {
    qc.invalidateQueries({ queryKey: ['users'] });
    qc.invalidateQueries({ queryKey: ['bootstrap'] });
  };
  const open = (id: string | null, focus?: 'pin') => {
    const next = new URLSearchParams(params);
    if (id) next.set('kisi', id);
    else next.delete('kisi');
    if (id && focus) next.set('odak', focus);
    else next.delete('odak');
    setParams(next, { replace: !id && !!openId });
  };

  const all = useMemo(() => data.data ?? [], [data.data]);
  const rows = useMemo(() => {
    const k = fold(q.trim());
    return all.filter((u) => (tab === 'tumu' || (tab === 'etkin' ? u.active : !u.active)) && (!k || fold(`${u.name} ${rolAdi(u.role)}`).includes(k)));
    // Rol adı seçili dilde aranır (`rolAdi` her çizimde yeni: süzgeç dil değişince de yenilenir)
  }, [all, q, tab, rolAdi]);

  // Kapatma onay sormaz, geri alınabilir: bildirimdeki "Geri al" eski durumu yazar
  const setActive = async (u: UserRow, active: boolean) => {
    try {
      await patch(`/admin/users/${u.id}`, { active });
      toast.ok(t(active ? 'personel.etkinlestirildi' : 'personel.kapatildi', { ad: u.name }), { action: { label: t('personel.geriAl'), run: () => void setActive(u, !active) } });
      refresh();
    } catch (e) {
      toast.err(errorMessage(e));
    }
  };

  const selected = openId && openId !== 'yeni' ? all.find((u) => u.id === openId) ?? null : null;

  // Kapalı kişi: rozet durumu söyler; yalnız avatar solar, yazılar okunur kalır (bütün satırı soldurmak AA altı)
  const avatar = (u: UserRow) => <Avatar name={u.name} color={u.color} className={u.active ? undefined : 'opacity-50 grayscale'} />;
  // Personel hücresinin yazısı: tabloda avatarın yanında, telefonun satır kartında başlık (avatar kartın solunda, alt
  // satır adın hizasından başlar)
  const who = (u: UserRow) => (
    <span className="min-w-0">
      <span className={cn('block truncate font-medium', u.active ? 'text-[var(--admin-text)]' : 'text-[var(--admin-text-soft)]')}>{u.name}</span>
      <span className="block text-xs text-[var(--admin-text-mute)]">{u.id === me?.id ? t('personel.siz') : lastSeen(t, dil, u.lastLoginAt)}</span>
    </span>
  );
  const columns: Column<UserRow>[] = [
    {
      key: 'kisi',
      header: t('personel.baslik'),
      cell: (u) => (
        <span className="flex items-center gap-3">
          {avatar(u)}
          {who(u)}
        </span>
      ),
    },
    { key: 'rol', header: t('personel.rol'), cell: (u) => <RoleBadge role={u.role} /> },
    {
      key: 'yetki',
      header: t('personel.sutun.ozel'),
      cell: (u) =>
        u.permGrant.length || u.permRevoke.length ? (
          <span className="flex flex-wrap gap-1">
            {u.permGrant.length > 0 && <Badge tone="primary">{t('personel.ek', { sayi: u.permGrant.length })}</Badge>}
            {u.permRevoke.length > 0 && <Badge>{t('personel.kaldirildi', { sayi: u.permRevoke.length })}</Badge>}
          </span>
        ) : (
          <span className="text-[var(--admin-text-mute)]">
            <span aria-hidden="true">—</span>
            <span className="sr-only">{t('personel.rolunYetkileri')}</span>
          </span>
        ),
      hideOnPhone: true,
      hideBelow: 'xl',
    },
    { key: 'indirim', header: t('personel.sutun.indirim'), align: 'right', cell: (u) => <span className="tabular-nums">{t('personel.oran', { oran: u.maxDiscountPct })}</span> },
    { key: 'durum', header: t('personel.sutun.durum'), cell: (u) => <Badge tone={u.active ? 'success' : 'neutral'} dot>{u.active ? t('personel.etkin') : t('personel.kapali')}</Badge> },
  ];

  return (
    <>
      <PageHeader
        title={t('personel.baslik')}
        description={t('personel.aciklama')}
        actions={
          <Button variant="primary" icon={<Plus className="size-4" />} onClick={() => open('yeni')}>
            {t('personel.ekle')}
          </Button>
        }
      />
      {data.isPending ? (
        <TableSkeleton rows={6} />
      ) : data.isError && !data.data ? (
        <ErrorState className={CARD} title={t('personel.alinamadi')} error={data.error} onRetry={() => void data.refetch()} retrying={data.isFetching} />
      ) : (
        <>
          <StatusTabs
            label={t('personel.durumEtiketi')}
            value={tab}
            onChange={setTab}
            tabs={[
              { value: 'etkin', label: t('personel.etkin'), count: all.filter((u) => u.active).length },
              { value: 'kapali', label: t('personel.kapali'), count: all.filter((u) => !u.active).length },
              { value: 'tumu', label: t('personel.tumu'), count: all.length },
            ]}
          />
          <div className="mb-3 flex items-center gap-2">
            <SearchField value={q} onChange={setQ} placeholder={t('personel.araYerTutucu')} label={t('personel.ara')} />
          </div>
          <DataTable
            caption={t('personel.baslik')}
            rows={rows}
            columns={columns}
            rowKey={(u) => u.id}
            onOpen={(u) => open(u.id)}
            selectedKey={openId}
            phoneLead={avatar}
            phoneTitle={who}
            phoneMeta={(u) => (
              <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
                <RoleBadge role={u.role} />
                {!u.active && <Badge>{t('personel.kapali')}</Badge>}
              </span>
            )}
            actions={(u) => (
              <ActionMenu
                label={t('personel.eylemler', { ad: u.name })}
                items={[
                  { key: 'duzenle', label: t('personel.duzenle'), icon: <Pencil />, onSelect: () => open(u.id) },
                  { key: 'pin', label: t('personel.pinDegistir'), icon: <KeyRound />, onSelect: () => open(u.id, 'pin') },
                  // "Kapat" çekmecenin × düğmesinin de adı: hesabı kapatan eylem nesnesiyle adlandırılır
                  ...(u.id === me?.id ? [] : [{ key: 'durum', label: u.active ? t('personel.hesabiKapat') : t('personel.etkinlestir'), icon: <Power />, danger: u.active, onSelect: () => void setActive(u, !u.active) }]),
                ]}
              />
            )}
            empty={
              <EmptyState
                icon={<SearchX />}
                title={q.trim() ? t('personel.bos.arama', { q: q.trim() }) : tab === 'kapali' ? t('personel.bos.kapali') : t('personel.bos.suzgec')}
                action={
                  q.trim() || tab !== 'etkin' ? (
                    <Button
                      onClick={() => {
                        setQ('');
                        setTab('etkin');
                      }}
                    >
                      {q.trim() ? t('ui.aramayiTemizle') : t('personel.etkinleriGoster')}
                    </Button>
                  ) : undefined
                }
              >
                {q.trim() ? t('personel.bos.aramaIpucu') : t(masali ? 'personel.bos.kapaliIpucu' : 'personel.bos.kapaliIpucuMagaza')}
              </EmptyState>
            }
          />
        </>
      )}

      {(selected || openId === 'yeni') && (
        <UserDrawer
          key={openId}
          user={selected}
          isMe={selected?.id === me?.id}
          focusPin={!!selected && params.get('odak') === 'pin'}
          matrix={matrix}
          ladmin={sync.data?.lafmaliyet?.configured ?? false}
          names={new Map(all.map((u) => [u.id, u.name]))}
          onClose={() => open(null)}
          onSaved={() => {
            refresh();
            open(null);
          }}
        />
      )}
    </>
  );
}

function UserDrawer({
  user,
  isMe,
  focusPin,
  matrix,
  ladmin,
  names,
  onClose,
  onSaved,
}: {
  user: UserRow | null;
  isMe: boolean;
  focusPin: boolean;
  matrix: RoleMatrix;
  ladmin: boolean;
  names: Map<string, string>;
  onClose: () => void;
  onSaved: () => void;
}) {
  const site = useSiteBagli();
  const t = useT();
  const dil = useDilDegeri();
  const rolAdi = useRolAdi();
  // Şube profilinin kapısı kapalı ekranın yetkileri (mağazada masa, bar, rezervasyon; KP-12) görünmez, kayıttaki hâlleri
  // sunucuda korunur; işi kapalı ekranda olan rol (garson, bar ekranı) yeni seçimde yok
  const profil = useProfil();
  const [taslak, setD] = useState<Draft>(user ? { name: user.name, role: user.role, color: user.color, active: user.active, permGrant: user.permGrant, permRevoke: user.permRevoke, maxDiscountPct: user.maxDiscountPct, pin: '', dil: user.dil ?? null } : { name: '', role: yeniKisiRolu(profil), color: COLORS[3], active: true, permGrant: [], permRevoke: [], maxDiscountPct: 10, pin: '', dil: null });
  // Kutuda görünen rol ile kaydedilen hep aynı (`formRolu`)
  const d: Draft = { ...taslak, role: formRolu(taslak.role, user?.role, profil) };
  const fine = useFinePointer();
  const [saving, setSaving] = useState(false);
  // Eksik ya da hatalı alan Kaydet'e basınca alanın altında söylenir (düğme sessizce soluk kalmaz)
  const [tried, setTried] = useState(false);
  // Sayım taslaktan: rol, indirim ya da yetki değişince başlıktaki sayı da değişir (kayıtlı değer formla çelişmez)
  const effective = effectivePermissions(d.role, { grant: d.permGrant, revoke: d.permRevoke }, matrix);
  // Başlıktaki sayaç: kafede mağazanın iade yetkileri (ROLE_DEFAULTS'ta var, ekranda yok) sayılmaz
  const sayac = yetkiSayaci(effective, profil);
  const gruplar = PERMISSION_GROUPS.map((g) => ({ ...g, label: yetkiGrubuAdi(g.key, g.label, dil, profil), permissions: g.permissions.filter((p) => yetkiAcik(p, profil)) })).filter((g) => g.permissions.length);
  const roleBase = (role: Role) => (role === 'patron' ? ALL_PERMISSIONS : (matrix[role] ?? ROLE_DEFAULTS[role]));
  const pinOk = user ? !d.pin || /^\d{4,6}$/.test(d.pin) : /^\d{4,6}$/.test(d.pin);
  const toggle = (p: Permission) => {
    const byRole = roleBase(d.role).includes(p);
    const on = effective.has(p);
    if (byRole) setD({ ...d, permRevoke: on ? [...d.permRevoke, p] : d.permRevoke.filter((x) => x !== p) });
    else setD({ ...d, permGrant: on ? d.permGrant.filter((x) => x !== p) : [...d.permGrant, p] });
  };
  const nameError = !d.name.trim() ? t('personel.adGerekli') : null;
  const pinError = pinOk ? null : !d.pin ? t('personel.pinGerekli') : t('personel.pinHaneRakam');
  const save = async () => {
    if (nameError || pinError) {
      setTried(true);
      return;
    }
    setSaving(true);
    try {
      const body = { name: d.name, role: d.role, color: d.color, maxDiscountPct: d.maxDiscountPct, permGrant: d.permGrant, permRevoke: d.permRevoke, active: d.active, ...(d.pin ? { pin: d.pin } : {}), ...(d.dil !== (user?.dil ?? null) ? { dil: d.dil } : {}) };
      if (user) await patch(`/admin/users/${user.id}`, body);
      else await post('/admin/users', { ...body, pin: d.pin });
      toast.ok(t('personel.kaydedildi', { ad: d.name }));
      onSaved();
    } catch (e) {
      toast.err(errorMessage(e));
    } finally {
      setSaving(false);
    }
  };

  return (
    <QuickLook
      open
      onClose={onClose}
      label={user ? t('personel.ayrinti', { ad: user.name }) : t('personel.yeni')}
      title={
        <span className="flex items-center gap-2.5">
          <Avatar name={d.name || '?'} color={d.color} />
          {user ? user.name : t('personel.yeni')}
        </span>
      }
      subtitle={user ? t('personel.altBaslik', { rol: rolAdi(user.role), son: kucuk(lastSeen(t, dil, user.lastLoginAt)) }) : t('personel.yeniAltBaslik')}
      footer={
        <>
          {/* Anahtarın adı ayarı söyler, durumu anahtarın kendisi (Ödeme türündeki gibi) */}
          {user && !isMe && <Toggle checked={d.active} onChange={(v) => setD({ ...d, active: v })} label={t('personel.etkin')} />}
          <div className="flex-1" />
          <Button onClick={onClose}>{t('ui.vazgec')}</Button>
          <Button variant="primary" icon={<Save className="size-4" />} loading={saving} onClick={() => void save()}>
            {t('personel.kaydet')}
          </Button>
        </>
      }
    >
      {/* Kendi kaydında kilitli alanların nedeni en üstte: soluk alanlara bakıp aşağıda aranmasın */}
      {isMe && (
        <Notice tone="info" className="mb-4">
          {t('personel.kendiNotu')}
        </Notice>
      )}
      {/* İki bölüm: kişinin kendisi (ad, rol, PIN, indirim, renk) ve yetkileri; başlıklar 16/600, araları ince çizgi */}
      <section aria-labelledby="kisi-bilgi" className="space-y-3">
        <h3 id="kisi-bilgi" className={SECTION_TITLE}>
          {t('personel.kisi')}
        </h3>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label={t('personel.form.ad')} required error={tried ? nameError : null}>
            <Input value={d.name} onChange={(e) => setD({ ...d, name: e.target.value })} autoFocus={!user && fine} autoCapitalize="words" />
          </Field>
          <Field label={t('personel.rol')}>
            <Select value={d.role} disabled={isMe} onChange={(e) => setD({ ...d, role: e.target.value as Role, permGrant: [], permRevoke: [] })}>
              {ROLES.filter((r) => rolAcik(r, profil) || r === user?.role).map((r) => (
                <option key={r} value={r}>
                  {rolAdi(r)}
                </option>
              ))}
            </Select>
          </Field>
          {/* Kısa ipucu etiketle aynı satırda kalır: PIN alanı yanındaki İndirim sınırıyla aynı hizada */}
          <Field label={user ? t('personel.form.yeniPin') : t('personel.form.pin')} hint={user ? t('personel.form.pinIpucu') : t('personel.form.pinHane')} error={(d.pin || tried) && pinError ? pinError : null}>
            <div className="relative">
              <KeyRound className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-[var(--admin-text-mute)]" aria-hidden="true" />
              {/* "PIN değiştir" ile açılınca alan odaklı: kişi doğrudan yeni PIN'i yazar */}
              <Input value={d.pin} onChange={(e) => setD({ ...d, pin: e.target.value.replace(/\D/g, '').slice(0, 6) })} inputMode="numeric" autoComplete="off" autoFocus={focusPin} className="pl-9 tracking-[0.3em]" />
            </div>
          </Field>
          <Field label={t('personel.form.indirim')} hint={t('personel.form.indirimIpucu')}>
            <NumberInput value={d.maxDiscountPct} min={0} max={100} fallback={0} disabled={isMe} onCommit={(maxDiscountPct) => setD({ ...d, maxDiscountPct })} />
          </Field>
          {/* Kişi bunu Araçlar'dan kendisi de seçer; fişin ve müşteri ekranının dili şubenindir */}
          <Field label={t('dil.kisi')} className="sm:col-span-2" hint={!d.dil && user?.panelDil ? `${t('dil.panelden', { dil: DIL_ADI[user.panelDil] })}; ${t('dil.kisiIpucu')}` : t('dil.kisiIpucu')}>
            <Select value={d.dil ?? ''} onChange={(e) => setD({ ...d, dil: gecerliDil(e.target.value) ? e.target.value : null })}>
              <option value="">{t('dil.varsayilan')}</option>
              {DILLER.map((x) => (
                <option key={x} value={x} lang={x}>
                  {DIL_ADI[x]}
                </option>
              ))}
            </Select>
          </Field>
          <div className="sm:col-span-2" role="group" aria-label={t('personel.form.renk')}>
            <Label>{t('personel.form.renk')}</Label>
            {/* Telefonda sekiz renk tek satır (8 × 44 px), arada boşluk yok: satır çekmecenin 20 px'lik payına 6 px uzanır (ilk
                dairenin kenarı alanların kenarıyla hizalı; düğmenin 44 px'i dairenin 6 px dışına taşar), 390 px'te sekizi sığar;
                geniş ekranda 4 px aralık */}
            <div className="flex flex-wrap gap-0 max-sm:-mx-1.5 sm:gap-1">
              {COLORS.map((c, i) => (
                <button key={c} type="button" aria-label={t('personel.form.renkNo', { sayi: i + 1 })} aria-pressed={d.color === c} onClick={() => setD({ ...d, color: c })} className="grid size-11 place-items-center rounded-full">
                  {/* Seçili renk halkayla ve beyaz tikle (renk tek başına seçimi söylemez); renkler koyu, tik 3:1 üstünde */}
                  <span
                    className={cn(
                      'grid size-8 place-items-center rounded-full text-white transition-shadow duration-150',
                      d.color === c ? 'ring-2 ring-[var(--admin-ink-fill)] ring-offset-2 ring-offset-[var(--admin-surface)]' : 'ring-1 ring-inset ring-black/5 dark:ring-white/15',
                    )}
                    style={{ background: c }}
                  >
                    {d.color === c && <Check aria-hidden="true" className="size-4 stroke-[3]" />}
                  </span>
                </button>
              ))}
            </div>
          </div>
        </div>
      </section>

      {/* lafmaliyet personel bağlantısı: kayıtlı kişide, sahibin kararıyla elle ve onaylı (docs/03-ENTEGRASYON.md §4.8) */}
      {user && <StaffLinkSection user={{ id: user.id, name: user.name, role: user.role, staffRef: user.staffRef ?? null }} configured={ladmin} names={names} />}

      <section aria-labelledby="kisi-yetki" className="mt-6 border-t border-[var(--admin-divider)] pt-5">
        <h3 id="kisi-yetki" className={cn('flex items-baseline justify-between gap-3', SECTION_TITLE)}>
          {t('personel.yetkiler')}
          <span className="text-[13px] font-medium tabular-nums text-[var(--admin-text-mute)]">
            {sayac.acik} / {sayac.toplam}
            <span className="sr-only">{t('personel.yetkiAcikEki')}</span>
          </span>
        </h3>
        <div className="mt-2">
          <PermMeter on={gruplar.reduce((n, g) => n + g.permissions.filter((p) => effective.has(p)).length, 0)} total={gruplar.reduce((n, g) => n + g.permissions.length, 0)} />
        </div>
        {!isMe && <p className="mt-2.5 text-[13px] text-[var(--admin-text-mute)]">{t('personel.yetkiNotu', { yer: t('yonetim.bolum.roller.ad') })}</p>}
        <div className="mt-4 space-y-3">
          {gruplar.map((g) => (
            // Grup karosu (köşe 12): başlık şeridi gri, sağında grubun açık yetkisi
            <div key={g.key} className="overflow-hidden rounded-[var(--r-tile)] border border-[var(--admin-border)]">
              <div className="flex items-center justify-between gap-3 bg-[var(--admin-panel)] px-3 py-2">
                <span className={GROUP_LABEL}>{g.label}</span>
                <span className="text-xs font-medium tabular-nums text-[var(--admin-text-mute)]">
                  {g.permissions.filter((p) => effective.has(p)).length} / {g.permissions.length}
                  <span className="sr-only">{t('personel.acikEki')}</span>
                </span>
              </div>
              {g.permissions.map((p) => {
                const on = effective.has(p);
                const byRole = roleBase(d.role).includes(p);
                // Rolden fark sakin: kaldırma olağan bir karar, gri (kırmızı yalnız alarm ve iptal); ek yumuşak turuncu (eklenen)
                const source = byRole ? (on ? null : { tone: 'neutral' as const, text: t('personel.kisidenKaldirildi') }) : on ? { tone: 'primary' as const, text: t('personel.kisiyeEk') } : null;
                return (
                  <label key={p} className={cn('flex min-h-11 items-center gap-3 border-t border-[var(--admin-divider)] px-3 py-2 text-sm', isMe ? 'opacity-70' : 'cursor-pointer transition-colors hover:bg-hover')}>
                    <input type="checkbox" checked={on} disabled={isMe} onChange={() => toggle(p)} className="size-5 shrink-0 accent-[var(--admin-primary)] pointer-fine:size-4" />
                    <span className="min-w-0 flex-1">{ekranYetkiAdi(p, dil, site, profil)}</span>
                    {source && <Badge tone={source.tone}>{source.text}</Badge>}
                  </label>
                );
              })}
            </div>
          ))}
        </div>
      </section>
    </QuickLook>
  );
}
