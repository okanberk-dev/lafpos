import { useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowLeftRight, Link2, RefreshCw, Unlink } from 'lucide-react';
import { useMemo, useState } from 'react';
import { dilEtiketi, etkinDil } from '@shared/dil';
import { nameMatch, type NameMatch, nameSimilarity } from '@shared/name-match';
import type { Role } from '@shared/permissions';
import { Badge } from '@/components/admin/ui';
import { Button } from '@/components/ui/Button';
import { Modal } from '@/components/ui/Modal';
import { ErrorState, Notice } from '@/components/ui/misc';
import { errorMessage, get, patch } from '@/lib/api';
import { cn } from '@/lib/cn';
import { type Ceviri } from '@/lib/dil';
import { useMagazaT } from '@/lib/magaza-dili';
import { useRolAdi } from '@/lib/profilKapisi';
import { toast } from '@/lib/toast';

/** GET /admin/ladmin-personel (docs/03-ENTEGRASYON.md §4.8) */
interface LadminStaff {
  ref: string;
  name: string;
  active: boolean;
  /** Kayda bağlı lafmaliyet giriş hesabı (görünen adı) */
  account: string | null;
  /** Bu kayda bağlı AsilPOS kullanıcısı */
  linkedUserId: string | null;
}
interface LadminStaffList {
  at: number;
  sube: string;
  items: LadminStaff[];
  missing: { userId: string; staffRef: string }[];
}

/** Ad benzerliğinin ipucu, seçili dilde (KS26) */
const matchText = (t: Ceviri, m: NameMatch) => t(`personel.asil.eslesme.${m}`);
const SECTION_TITLE = 'text-base font-semibold leading-6 tracking-[-0.015em] text-[var(--admin-text)]';
const branchName = (sube: string) => sube.charAt(0).toLocaleUpperCase(dilEtiketi(etkinDil())) + sube.slice(1);
/** "hesap: ayse@… · Marina" */
const accountText = (t: Ceviri, s: Pick<LadminStaff, 'account'>, sube: string) => t('personel.asil.hesapSube', { hesap: s.account ? t('personel.asil.hesap', { hesap: s.account }) : t('personel.asil.hesapYok'), sube: branchName(sube) });

/**
 * Yönetim › Personel › kişi › "lafmaliyet personeli": kişiyi lafmaliyet'in (ladmin) personel kaydına bağlar; yemek kartı
 * ve çalıştığı günler lafmaliyet'e yalnız bu kayıt numarasıyla gider, ad gitmez. Sahibin kararı (23 Kas 2026): doğru
 * hesap bağlanmalı. Bu yüzden hiçbir aday önceden seçili gelmez (aynı ad iki kişide olabilir), ad benzerliği yalnız
 * sıralama ve ipucudur, bağlamadan önce iki taraf yan yana onaylanır; ad benzemiyorsa ya da aynı ada uyan birden çok
 * kayıt varsa ayrıca "Eminim" işaretlenir. Liste yalnız bu bölüm açılınca çekilir (5 dakika önbellek)
 */
export function StaffLinkSection({ user, configured, names }: { user: { id: string; name: string; role: Role; staffRef: string | null }; configured: boolean; names: Map<string, string> }) {
  const qc = useQueryClient();
  const t = useMagazaT();
  const rolAdi = useRolAdi();
  const list = useQuery({
    queryKey: ['admin', 'ladmin-personel'],
    queryFn: () => get<LadminStaffList>('/admin/ladmin-personel'),
    enabled: configured,
    staleTime: 60_000,
    retry: false,
  });
  const [picking, setPicking] = useState(!user.staffRef);
  const [chosen, setChosen] = useState<string | null>(null);
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const refreshUsers = () => {
    void qc.invalidateQueries({ queryKey: ['users'] });
    void qc.invalidateQueries({ queryKey: ['admin', 'ladmin-personel'] });
  };
  const linked = list.data?.items.find((i) => i.ref === user.staffRef) ?? null;
  // Aday sırası: ad benzerliği, sonra etkin olan, sonra ad. Seçim kullanıcının: hiçbiri önceden işaretli değil
  const candidates = useMemo(
    () =>
      (list.data?.items ?? [])
        .map((i) => ({ ...i, score: nameSimilarity(user.name, i.name), match: nameMatch(user.name, i.name) }))
        .sort((a, b) => b.score - a.score || Number(b.active) - Number(a.active) || a.name.localeCompare(b.name, 'tr')),
    [list.data, user.name],
  );
  const pick = candidates.find((c) => c.ref === chosen) ?? null;
  const strongMatches = candidates.filter((c) => c.match === 'yuksek' && c.active && (!c.linkedUserId || c.linkedUserId === user.id)).length;

  const refresh = async () => {
    setRefreshing(true);
    try {
      qc.setQueryData(['admin', 'ladmin-personel'], await get<LadminStaffList>('/admin/ladmin-personel?yenile=1'));
    } catch (e) {
      toast.err(errorMessage(e));
    } finally {
      setRefreshing(false);
    }
  };
  const save = async (staffRef: string | null) => {
    setBusy(true);
    try {
      await patch(`/admin/users/${user.id}`, { staffRef });
      toast.ok(t(staffRef ? 'personel.asil.baglandi' : 'personel.asil.kaldirildi', { ad: user.name }));
      setConfirming(false);
      setChosen(null);
      setPicking(!staffRef);
      refreshUsers();
    } catch (e) {
      toast.err(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <section aria-labelledby="kisi-ladmin" className="mt-6 border-t border-[var(--admin-divider)] pt-5">
      <h3 id="kisi-ladmin" className={SECTION_TITLE}>
        {t('personel.asil.baslik')}
      </h3>
      <p className="mt-1 text-[13px] text-[var(--admin-text-mute)]">{t('personel.asil.aciklama')}</p>

      {user.staffRef && (
        // Bağlı kayıt: ad ve hesap tam okunur (dar ekranda kesilmez), eylemler altta
        <div className="mt-3 rounded-[var(--r-tile)] border border-[var(--admin-border)] px-3 py-2.5 text-sm">
          <div className="flex items-start gap-3">
            <Link2 aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-[var(--admin-text-mute)]" />
            <span className="min-w-0 flex-1 [overflow-wrap:anywhere]">
              <span className="block font-medium">{linked ? linked.name : t('personel.asil.kayit', { ref: user.staffRef })}</span>
              <span className="block text-xs text-[var(--admin-text-mute)]">{linked && list.data ? `${accountText(t, linked, list.data.sube)} · ${user.staffRef}` : user.staffRef}</span>
            </span>
            {list.data && !linked && <Badge tone="warning">{t('personel.asil.bulunamadi')}</Badge>}
            {linked && !linked.active && <Badge tone="warning">{t('personel.asil.pasif')}</Badge>}
          </div>
          <div className="mt-2 flex flex-wrap justify-end gap-2">
            {configured && !picking && (
              <Button size="sm" icon={<ArrowLeftRight className="size-4" />} onClick={() => setPicking(true)}>
                {t('personel.asil.degistir')}
              </Button>
            )}
            {/* Kaldırmak internetsiz de olur (lafmaliyet'e sorulmaz) */}
            <Button size="sm" variant="dangerOutline" icon={<Unlink className="size-4" />} loading={busy && !confirming} onClick={() => void save(null)}>
              {t('personel.asil.baglantiyiKaldir')}
            </Button>
          </div>
        </div>
      )}
      {user.staffRef && list.data && !linked && (
        <p className="mt-2 text-[13px] text-[var(--admin-text-mute)]">{t('personel.asil.kayitYok')}</p>
      )}

      {!configured ? (
        <Notice tone="info" className="mt-3">
          {t('personel.asil.tanimliDegil', { yer: `${t('nav.yonetim.ad')} › ${t('yonetim.bolum.baglantiBilgileri.ad')}` })}
        </Notice>
      ) : (
        picking && (
          <div className="mt-3 space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-[13px] font-medium text-[var(--admin-text-soft)]">{list.data ? t('personel.asil.hangisi', { sube: branchName(list.data.sube), ad: user.name }) : t('personel.asil.baslik')}</p>
              <Button size="sm" variant="ghost" icon={<RefreshCw className="size-4" />} loading={refreshing} onClick={() => void refresh()}>
                {t('personel.asil.listeyiYenile')}
              </Button>
            </div>
            {list.isPending ? (
              <p className="text-sm text-[var(--admin-text-mute)]">{t('personel.asil.aliniyor')}</p>
            ) : list.isError ? (
              <ErrorState compact title={t('personel.asil.alinamadi')} error={list.error} retrying={list.isFetching} onRetry={() => void list.refetch()} />
            ) : candidates.length === 0 ? (
              <Notice tone="info">{t('personel.asil.personelYok')}</Notice>
            ) : (
              <div role="radiogroup" aria-label={t('personel.asil.secim', { ad: user.name })} className="divide-y divide-[var(--admin-divider)] overflow-hidden rounded-[var(--r-tile)] border border-[var(--admin-border)]">
                {candidates.map((c) => {
                  const takenBy = c.linkedUserId && c.linkedUserId !== user.id ? (names.get(c.linkedUserId) ?? t('personel.asil.baskasi')) : null;
                  const current = c.ref === user.staffRef;
                  const disabled = !c.active || !!takenBy || current;
                  return (
                    <button
                      key={c.ref}
                      type="button"
                      role="radio"
                      aria-checked={chosen === c.ref}
                      disabled={disabled}
                      onClick={() => setChosen(c.ref)}
                      className={cn(
                        'flex min-h-11 w-full items-center gap-3 px-3 py-2 text-left text-sm transition-colors',
                        disabled ? 'cursor-not-allowed bg-[var(--admin-surface-2)] text-[var(--admin-text-soft)]' : 'hover:bg-hover',
                        chosen === c.ref && 'bg-[var(--k-well)]',
                      )}
                    >
                      <span aria-hidden="true" className={cn('grid size-4 shrink-0 place-items-center rounded-full border', chosen === c.ref ? 'border-[var(--k-select)]' : 'border-[var(--admin-border-strong)]')}>
                        {chosen === c.ref && <span className="size-2 rounded-full bg-[var(--admin-primary)]" />}
                      </span>
                      {/* Ad ve hesap kesilmez (doğru kişiyi seçmek için tamamı okunmalı): dar ekranda alt satıra iner */}
                      <span className="min-w-0 flex-1 [overflow-wrap:anywhere]">
                        <span className="block font-medium">{c.name}</span>
                        <span className="block text-xs text-[var(--admin-text-mute)]">{list.data ? accountText(t, c, list.data.sube) : ''}</span>
                      </span>
                      {current ? (
                        <Badge>{t('personel.asil.suAnBagli')}</Badge>
                      ) : !c.active ? (
                        <Badge>{t('personel.asil.pasif')}</Badge>
                      ) : takenBy ? (
                        <Badge>{t('personel.asil.bagli', { ad: takenBy })}</Badge>
                      ) : (
                        <Badge tone={c.match === 'yuksek' ? 'success' : c.match === 'orta' ? 'neutral' : 'warning'}>{matchText(t, c.match)}</Badge>
                      )}
                    </button>
                  );
                })}
              </div>
            )}
            <div className="flex flex-wrap justify-end gap-2">
              {user.staffRef && (
                <Button
                  size="sm"
                  onClick={() => {
                    setPicking(false);
                    setChosen(null);
                  }}
                >
                  {t('ui.vazgec')}
                </Button>
              )}
              <Button size="sm" variant="primary" icon={<Link2 className="size-4" />} disabled={!pick} onClick={() => setConfirming(true)}>
                {pick ? t('personel.asil.baglaUc') : t('personel.asil.kisiSecin')}
              </Button>
            </div>
          </div>
        )
      )}

      {confirming && pick && list.data && (
        <ConfirmLink
          asilpos={`${user.name} · ${rolAdi(user.role)}`}
          ladmin={`${pick.name} · ${accountText(t, pick, list.data.sube)}`}
          refText={pick.ref}
          // Ad benzemiyorsa ya da aynı ada uyan birden çok etkin kayıt varsa ayrıca "Eminim" istenir
          needsSure={pick.match !== 'yuksek' || strongMatches > 1}
          why={pick.match !== 'yuksek' ? matchText(t, pick.match) : t('personel.asil.birdenCok')}
          busy={busy}
          onClose={() => setConfirming(false)}
          onConfirm={() => void save(pick.ref)}
          sureName={pick.name}
        />
      )}
    </section>
  );
}

function ConfirmLink({
  asilpos,
  ladmin,
  refText,
  needsSure,
  why,
  sureName,
  busy,
  onClose,
  onConfirm,
}: {
  asilpos: string;
  ladmin: string;
  refText: string;
  needsSure: boolean;
  why: string;
  sureName: string;
  busy: boolean;
  onClose: () => void;
  onConfirm: () => void;
}) {
  const [sure, setSure] = useState(false);
  const t = useMagazaT();
  return (
    <Modal
      open
      onClose={onClose}
      size="md"
      hideClose
      title={t('personel.asil.onayBaslik')}
      subtitle={t('personel.asil.onayAltBaslik')}
      footer={
        <>
          <div className="flex-1" />
          <Button onClick={onClose}>{t('ui.vazgec')}</Button>
          <Button variant="primary" icon={<Link2 className="size-4" />} loading={busy} disabled={needsSure && !sure} onClick={onConfirm}>
            {t('personel.asil.bagla')}
          </Button>
        </>
      }
    >
      <div className="space-y-3 p-4">
        <dl className="grid gap-2 text-sm">
          <div className="rounded-[var(--r-tile)] border border-[var(--admin-border)] px-3 py-2.5">
            <dt className="text-xs text-[var(--admin-text-mute)]">AsilPOS</dt>
            <dd className="font-medium">{asilpos}</dd>
          </div>
          <div className="rounded-[var(--r-tile)] border border-[var(--admin-border)] px-3 py-2.5">
            <dt className="text-xs text-[var(--admin-text-mute)]">{t('personel.asil.panelKaydi', { ref: refText })}</dt>
            <dd className="font-medium">{ladmin}</dd>
          </div>
        </dl>
        {needsSure && (
          <>
            <Notice tone="warn">{t('personel.asil.yanlisKisi', { neden: why })}</Notice>
            <label className="flex min-h-11 cursor-pointer items-center gap-3 rounded-[var(--r-tile)] border border-[var(--admin-border)] px-3 py-2 text-sm">
              <input type="checkbox" checked={sure} onChange={(e) => setSure(e.target.checked)} className="size-5 shrink-0 accent-[var(--admin-primary)] pointer-fine:size-4" />
              <span>{t('personel.asil.eminim', { ad: sureName })}</span>
            </label>
          </>
        )}
      </div>
    </Modal>
  );
}
