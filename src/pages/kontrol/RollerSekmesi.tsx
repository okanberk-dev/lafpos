import { Lock, RotateCcw } from 'lucide-react';
import { useMemo, useState } from 'react';
import type { KontrolRol } from '@shared/kontrol';
import { ALL_PERMISSIONS, type Permission, permissionLabel, type Role, ROLE_DEFAULTS, ROLES } from '@shared/permissions';
import { rolAcik, yetkiAcik, yetkiAdi, yetkiGrubuAdi } from '@shared/profil-ekranlari';
import { Button } from '@/components/ui/Button';
import { Field, Select } from '@/components/ui/Field';
import { Badge, Card } from '@/components/ui/misc';
import { errorMessage } from '@/lib/api';
import { useSiteBagli } from '@/lib/boot';
import { cn } from '@/lib/cn';
import { useDilDegeri } from '@/lib/dil';
import { useUzaktanT } from '@/lib/magaza-dili';
import { useProfil } from '@/lib/profilKapisi';
import { joinMeta } from '@/lib/text';
import { toast } from '@/lib/toast';
import { useUnsavedGuard } from '@/lib/unsavedGuard';
import { BekliyorRozeti, KasaGuncelDegil, NEDEN, type SekmeProps, useKontrolRolAdi } from './ortak';
import { rolYetkiGorunumu } from './yardimci';

const ayni = (a: Permission[], b: Permission[]) => a.length === b.length && a.every((p) => b.includes(p));
/** Yetki grubunun etiketi: cümle düzeninde (Yönetim › Roller ve yetkiler gibi) */
const GROUP_LABEL = 'text-[13px] font-semibold text-[var(--admin-text-soft)]';

/**
 * Roller: rol başına yetki seti (kasanın özetinden), Yönetim › Roller ve yetkiler'in telefondaki düzeni: rol seçilir,
 * yetkiler gruplar hâlinde onay kutusu. Patron kilitli. Kaydet değişen her rol için bir komut koyar; kasaya ulaşana dek
 * gönderilen set ekranda kalır ("Bekliyor"), kasa uygulayınca özet yeni seti getirir. Rol yetkilerini yalnız sahip değiştirir
 */
export function RollerSekmesi({ panel, durum, genel, neden, bekleyen, gonder }: SekmeProps) {
  const t = useUzaktanT();
  const rolAdi = useKontrolRolAdi();
  const dil = useDilDegeri();
  const site = useSiteBagli();
  const profil = useProfil();
  const roller = useMemo<KontrolRol[]>(
    () => ROLES.map((r) => durum?.roller.find((x) => x.rol === r) ?? { rol: r, izinler: r === 'patron' ? ALL_PERMISSIONS : ROLE_DEFAULTS[r], ozel: false, kisi: 0 }),
    [durum?.roller],
  );
  const [secili, setSecili] = useState<Role>('kasiyer');
  const [taslak, setTaslak] = useState<Partial<Record<Role, Permission[]>>>({});
  // Gönderilip henüz kasaya ulaşmamış set (komut kimliğiyle): kuyruktan düşünce kasanın özeti geçerli olur
  const [gonderilen, setGonderilen] = useState<Partial<Record<Role, { izinler: Permission[]; id: string }>>>({});
  const [kaydediyor, setKaydediyor] = useState(false);
  const bekleyenIdler = new Set(panel.bekleyen.map((b) => b.id));
  const taban = (x: KontrolRol) => {
    const g = gonderilen[x.rol];
    return g && bekleyenIdler.has(g.id) ? g.izinler : x.izinler;
  };
  const gorunen = (x: KontrolRol) => taslak[x.rol] ?? taban(x);
  const degisen = roller.filter((x) => taslak[x.rol] && !ayni(taslak[x.rol]!, taban(x)));
  // Kenar çubuğu, alt sekme ve sekmeyi kapatmak kaydedilmemiş değişikliği sorar
  useUnsavedGuard(degisen.length > 0);
  if (!durum) return <KasaGuncelDegil bagli={panel.kasa !== null} />;

  const r = roller.find((x) => x.rol === secili) ?? roller[0];
  const kilitli = r.rol === 'patron';
  const kayitNeden = neden('rol.yetki');
  const kapali = kilitli || !!kayitNeden;
  const liste = gorunen(r);
  // Kasanın bildirmediği mağaza yetkisi (kafede iade.yap, iade.onay) ekranda yok; toplam ve varsayılan da onsuz
  const { toplam: hepsi, varsayilan, gruplar: butunGruplar } = rolYetkiGorunumu(roller);
  // Seçili kasa mağazaysa İngilizce ekranda yalnız kasanın rol ekranındaki roller ve yetkiler (masa, bar, garson yok; Türkçede
  // bugünkü liste). Yalnız çizim: gönderilen set ve varsayılan bütün yetkilerle, gizli olanı kasa zaten korur
  const magaza = dil !== 'tr' && !!profil;
  const gruplar = magaza ? butunGruplar.map((g) => ({ ...g, permissions: g.permissions.filter((p) => yetkiAcik(p, profil)) })).filter((g) => g.permissions.length) : butunGruplar;
  const toplam = magaza ? gruplar.reduce((n, g) => n + g.permissions.length, 0) : hepsi;
  const acikSayi = magaza ? gruplar.reduce((n, g) => n + g.permissions.filter((p) => liste.includes(p)).length, 0) : liste.length;
  const bekliyor = (x: KontrolRol) => bekleyen.has(`rol:${x.rol}`) || (!!gonderilen[x.rol] && bekleyenIdler.has(gonderilen[x.rol]!.id));

  const toggle = (p: Permission) =>
    setTaslak((x) => {
      const l = x[r.rol] ?? taban(r);
      return { ...x, [r.rol]: l.includes(p) ? l.filter((y) => y !== p) : [...l, p] };
    });
  const kaydet = async () => {
    if (kaydediyor) return;
    setKaydediyor(true);
    try {
      // Roller sırayla: biri reddedilirse önce gönderilenler taslaktan düşer, ileti hangi rolün gitmediğini söyler
      for (const x of degisen) {
        const izinler = taslak[x.rol]!;
        try {
          const komut = await gonder({ tur: 'rol.yetki', veri: { rol: x.rol, izinler } });
          setGonderilen((g) => ({ ...g, [x.rol]: { izinler, id: komut.id } }));
        } catch (e) {
          toast.err(`${rolAdi(x.rol)}: ${errorMessage(e, dil)}`);
          return;
        }
        setTaslak((onceki) => {
          const n = { ...onceki };
          delete n[x.rol];
          return n;
        });
      }
    } finally {
      setKaydediyor(false);
    }
  };

  return (
    <>
      <Card title={t('hesap.roller.baslik')} subtitle={t('hesap.roller.alt')}>
        <div className="grid gap-3 p-5">
          <Field label={t('personel.rol')}>
            <Select value={r.rol} onChange={(e) => setSecili(e.target.value as Role)}>
              {roller.filter((x) => !magaza || rolAcik(x.rol, profil) || x.kisi > 0 || x.rol === r.rol).map((x) => (
                <option key={x.rol} value={x.rol}>
                  {joinMeta([rolAdi(x.rol), t('hesap.roller.kisi', { n: x.kisi }), bekliyor(x) && t('hesap.roller.bekliyor'), degisen.includes(x) && t('hesap.roller.degisti')])}
                </option>
              ))}
            </Select>
          </Field>
          <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
            {kilitli ? (
              <p className="flex items-center gap-2 text-[13px] text-muted">
                <Lock aria-hidden="true" className="size-3.5 shrink-0" />
                {t('roller.patronKilitli')}
              </p>
            ) : (
              <p className="text-[13px] text-muted">
                <span className="font-semibold tabular-nums text-ink">
                  {acikSayi} / {toplam}
                </span>{' '}
                {t('hesap.roller.acik')}
              </p>
            )}
            {r.ozel && !kilitli && <Badge>{t('hesap.roller.farkli')}</Badge>}
            {bekliyor(r) && <BekliyorRozeti isler={bekleyen.get(`rol:${r.rol}`)} />}
            <span className="flex-1" />
            {!kilitli && !ayni(liste, varsayilan(r.rol)) && (
              <Button size="sm" variant="ghost" icon={<RotateCcw className="size-4" />} disabled={!!kayitNeden} onClick={() => setTaslak((x) => ({ ...x, [r.rol]: varsayilan(r.rol) }))}>
                {t('roller.varsayilanaDon')}
              </Button>
            )}
          </div>
          {kayitNeden && kayitNeden !== genel && <p className={NEDEN}>{kayitNeden}</p>}
        </div>
      </Card>

      {gruplar.map((g) => (
        <section key={g.key} aria-labelledby={`yetki-${g.key}`}>
          <h3 id={`yetki-${g.key}`} className="flex items-baseline justify-between gap-3 px-1 pb-2">
            <span className={GROUP_LABEL}>{dil === 'tr' ? g.label : yetkiGrubuAdi(g.key, g.label, dil, profil)}</span>
            <span className="text-xs font-medium tabular-nums text-muted">
              {g.permissions.filter((p) => liste.includes(p)).length} / {g.permissions.length}
              <span className="sr-only">{t('roller.acikEki')}</span>
            </span>
          </h3>
          <ul className="divide-y divide-[var(--admin-divider)] overflow-hidden rounded-[var(--r-card)] border border-[var(--card-line)] bg-surface shadow-[var(--card-shadow)]">
            {g.permissions.map((p) => {
              const on = liste.includes(p);
              const once = taban(r).includes(p);
              return (
                <li key={p}>
                  <label className={cn('flex min-h-12 items-center gap-3 px-4 py-2.5 text-sm', kapali ? 'cursor-default' : 'cursor-pointer hover:bg-hover')}>
                    <input type="checkbox" checked={on} disabled={kapali} onChange={() => toggle(p)} className="size-5 shrink-0 accent-[var(--admin-primary)] pointer-fine:size-4" />
                    <span className={cn('min-w-0 flex-1', kapali && 'text-ink-2')}>{dil === 'tr' ? permissionLabel(p, site) : yetkiAdi(p, dil, site, profil)}</span>
                    {/* Kaydedilmemiş fark: seçim olağan bir karar, alarm değil */}
                    {on !== once && <Badge tone={on ? 'primary' : 'neutral'}>{on ? t('hesap.roller.eklenecek') : t('hesap.roller.kaldirilacak')}</Badge>}
                  </label>
                </li>
              );
            })}
          </ul>
        </section>
      ))}

      {degisen.length > 0 && (
        // Kaydet telefonda başparmağın altında: değişiklik varken zeminde yüzen yapışkan şerit (Roller ve yetkiler gibi)
        <div data-action-bar="" className="pointer-events-none sticky bottom-0 z-10 pb-3">
          <div className="pointer-events-auto flex flex-wrap items-center gap-3 rounded-[var(--r-card)] border border-[var(--card-line)] bg-surface px-4 py-3 shadow-[var(--shadow-lift)] sm:px-5">
            <span className="flex min-w-0 flex-[1_1_12rem] items-center gap-2 text-[13px] text-ink-2">
              <span aria-hidden="true" className="size-2 shrink-0 rounded-full bg-[var(--admin-warning)]" />
              {degisen.length === 1 ? t('roller.kaydedilmemisRol', { rol: rolAdi(degisen[0].rol) }) : t('roller.kaydedilmemisSayi', { sayi: degisen.length })}
            </span>
            <div className="flex gap-2 max-sm:w-full max-sm:[&>*]:flex-1">
              <Button disabled={kaydediyor} onClick={() => setTaslak({})}>
                {t('ui.vazgec')}
              </Button>
              <Button variant="primary" loading={kaydediyor} disabled={!!kayitNeden} title={kayitNeden ?? undefined} onClick={() => void kaydet()}>
                {t('personel.kaydet')}
              </Button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
