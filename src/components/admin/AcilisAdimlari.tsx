import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Check, Globe, RefreshCw, ShieldCheck } from 'lucide-react';
import { type ReactNode, useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { type AcilisDurumDTO, type AcilisSubeDTO } from '@shared/acilis';
import { Button } from '@/components/ui/Button';
import { Field, Input } from '@/components/ui/Field';
import { Modal } from '@/components/ui/Modal';
import { Notice } from '@/components/ui/misc';
import { PasswordInput } from '@/components/ui/PasswordInput';
import { ApiError, errorMessage, get, post } from '@/lib/api';
import { cn } from '@/lib/cn';
import { type Ceviri, type Dil, parcala, useDilDegeri, useT } from '@/lib/dil';
import { gunAy } from '@/lib/rapor-bicim';
import { sunucuMetni } from '@/lib/sunucu-metni';
import { toast } from '@/lib/toast';

/**
 * Kasa açılışının adımları (docs/03-ENTEGRASYON.md §4d; sunucu server/sync/ladmin-acilis.ts): yeni kasa "Denemeyi
 * bitir"de önce asıl yöneticinin ladmin hesabıyla girer (1), şubesini seçer (2), sonra bugünkü PIN ve açılış adımı (3,
 * DenemeCard.tsx). Kurulu şube gri ve seçilemez: değiştirmek için Yönetim konsolu. İnternet yoksa sonraya bırakılır,
 * kabukta şerit kalır; şeridin "Bağla"sı 1 ve 2. adımı açar (`AcilisBaglaLauncher`). Parola yalnız pencerenin
 * belleğinde; belirteç kasaya hiç gelmez (sunucunun belleğinde).
 */

export type AcikDurum = Extract<AcilisDurumDTO, { gerekli: true }>;
export interface Kimlik {
  eposta: string;
  parola: string;
}

export const ACILIS_KEY = ['admin', 'acilis'] as const;

/** Kapının durumu (pencere açılınca bir kez; panel yoklanır). Bağlandıktan sonra AsilPOS yeniden başlarken sık sorulur */
export function useAcilis(enabled: boolean) {
  return useQuery({
    queryKey: ACILIS_KEY,
    queryFn: () => get<AcilisDurumDTO>('/admin/acilis'),
    enabled,
    staleTime: 0,
    gcTime: 0,
    retry: 2,
    refetchOnWindowFocus: false,
    refetchInterval: (q) => {
      const d = q.state.data;
      return d?.gerekli && d.adim === 'hazir' && d.yenidenBasliyor ? 2500 : false;
    },
  });
}

/** Adımın düğmeleri pencerenin alt şeridine (tek pencere, adımlar arasında yeniden açılmaz) */
export function AdimFooter({ el, children }: { el: HTMLElement | null; children: ReactNode }) {
  return el ? createPortal(children, el) : null;
}

const EPOSTA_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const dayMonth = new Intl.DateTimeFormat('tr-TR', { timeZone: 'UTC', day: 'numeric', month: 'short' });
const gunYazisi = (d: string, dil: Dil) => (dil === 'tr' ? dayMonth.format(new Date(`${d}T12:00:00Z`)) : gunAy(d, dil));

/** Adım 1: asıl yöneticinin e-postası, parolası ve gerekirse iki adımlı kodu */
export function GirisAdimi({
  durum,
  kimlik,
  setKimlik,
  onDurum,
  onClose,
  footerEl,
  ikiAdimBaslangic = false,
}: {
  durum: AcikDurum;
  kimlik: Kimlik;
  setKimlik: (k: Kimlik) => void;
  onDurum: (d: AcilisDurumDTO) => void;
  onClose: () => void;
  footerEl: HTMLElement | null;
  ikiAdimBaslangic?: boolean;
}) {
  const t = useT();
  const [kod, setKod] = useState('');
  const [ikiAdim, setIkiAdim] = useState(ikiAdimBaslangic);
  const [busy, setBusy] = useState<'giris' | 'ertele' | null>(null);
  const [hata, setHata] = useState<string | null>(null);
  const [ag, setAg] = useState<string | null>(durum.agHatasi);
  const [ertelenebilir, setErtelenebilir] = useState(durum.ertelenebilir);
  const [tried, setTried] = useState(false);
  const [adresAcik, setAdresAcik] = useState(false);
  const [adres, setAdres] = useState(durum.adres);
  const epostaHata = EPOSTA_RE.test(kimlik.eposta.trim()) ? null : t('kasaAcilis.epostaHata');
  const parolaHata = kimlik.parola ? null : t('kasaAcilis.parolaHata');
  const kodHata = ikiAdim && !kod.trim() ? t('kasaAcilis.kodHata') : null;

  const submit = async () => {
    setTried(true);
    if (epostaHata || parolaHata || kodHata) return;
    setBusy('giris');
    setHata(null);
    try {
      const body = { eposta: kimlik.eposta.trim(), parola: kimlik.parola, ...(ikiAdim && kod.trim() ? { kod: kod.trim() } : {}), ...(adres.trim() !== durum.adres ? { adres: adres.trim() } : {}) };
      const r = await post<AcilisDurumDTO | { ikiAdim: true; mesaj: string }>('/admin/acilis/giris', body);
      setAg(null);
      if ('ikiAdim' in r) {
        setIkiAdim(true);
        setTried(false);
        return;
      }
      onDurum(r);
    } catch (e) {
      if (e instanceof ApiError && e.code === 'ladmin_ulasilamadi') {
        setAg(errorMessage(e));
        setErtelenebilir(e.data.ertelenebilir === true);
      } else {
        setAg(null);
        setHata(errorMessage(e));
        if (e instanceof ApiError && e.data.ikiAdim === true) {
          setIkiAdim(true);
          setKod('');
        }
      }
    } finally {
      setBusy(null);
    }
  };

  const ertele = async () => {
    setBusy('ertele');
    try {
      onDurum(await post<AcilisDurumDTO>('/admin/acilis/ertele'));
    } catch (e) {
      setHata(errorMessage(e));
    } finally {
      setBusy(null);
    }
  };

  return (
    <>
      <form
        className="grid gap-4 px-5 py-4 text-sm sm:px-6"
        noValidate
        onSubmit={(e) => {
          e.preventDefault();
          void submit();
        }}
      >
        <p className="text-pretty text-ink-2">
          {durum.canli ? t('kasaAcilis.giris.canli') : t('kasaAcilis.giris.not')}
        </p>
        <p className="flex items-center gap-2 text-[13px] font-semibold text-ink">
          <ShieldCheck aria-hidden="true" className="size-4 shrink-0" />
          {t('kasaAcilis.yalnizAsil')}
        </p>
        {ag && (
          <Notice tone="warn" role="alert" title={t('kasaAcilis.ulasilamadi')}>
            {ertelenebilir ? t('kasaAcilis.ertelenebilir') : t('kasaAcilis.interneti')}
          </Notice>
        )}
        {hata && (
          <Notice tone="danger" role="alert">
            {hata}
          </Notice>
        )}
        <Field label={t('kasaAcilis.eposta')} error={tried ? epostaHata : null}>
          <Input
            type="email"
            inputMode="email"
            autoComplete="username"
            autoCapitalize="none"
            spellCheck={false}
            value={kimlik.eposta}
            onChange={(e) => setKimlik({ ...kimlik, eposta: e.target.value })}
            autoFocus={!ikiAdim}
          />
        </Field>
        <Field label={t('kasaAcilis.parola')} error={tried ? parolaHata : null}>
          <PasswordInput value={kimlik.parola} onChange={(e) => setKimlik({ ...kimlik, parola: e.target.value })} autoComplete="current-password" wide showLabel={t('kasaAcilis.parolaGoster')} hideLabel={t('kasaAcilis.parolaGizle')} />
        </Field>
        {ikiAdim && (
          <Field label={t('kasaAcilis.kod')} hint={t('kasaAcilis.kodIpucu')} error={tried ? kodHata : null}>
            <Input value={kod} onChange={(e) => setKod(e.target.value.slice(0, 64))} inputMode="numeric" autoComplete="one-time-code" autoCapitalize="none" spellCheck={false} autoFocus className="tabular" />
          </Field>
        )}
        {adresAcik ? (
          <Field label={t('kasaAcilis.adres')} hint={t('kasaAcilis.adresIpucu')}>
            <Input value={adres} onChange={(e) => setAdres(e.target.value)} inputMode="url" autoCapitalize="none" spellCheck={false} />
          </Field>
        ) : (
          <div>
            <Button size="sm" variant="ghost" icon={<Globe className="size-4" />} onClick={() => setAdresAcik(true)}>
              {t('kasaAcilis.adresDegistir')}
            </Button>
          </div>
        )}
        {/* Enter gönderir (alt şeritteki düğme formun dışında) */}
        <button type="submit" hidden tabIndex={-1} aria-hidden="true" />
      </form>
      <AdimFooter el={footerEl}>
        <div className="flex flex-wrap justify-end gap-2">
          <Button variant="secondary" disabled={!!busy} onClick={onClose}>
            {t('ui.vazgec')}
          </Button>
          {ag && ertelenebilir && (
            <Button variant="secondary" loading={busy === 'ertele'} disabled={!!busy} onClick={() => void ertele()}>
              {t('kasaAcilis.sonraya')}
            </Button>
          )}
          <Button variant="primary" loading={busy === 'giris'} disabled={!!busy && busy !== 'giris'} onClick={() => void submit()}>
            {ag ? t('kasaAcilis.yenidenDene') : t('kasaAcilis.girisYap')}
          </Button>
        </div>
      </AdimFooter>
    </>
  );
}

/** Şube satırının durum yazısı */
function satirYazisi(s: AcilisSubeDTO, t: Ceviri, dil: Dil): string {
  if (s.buKasa) return t('kasaAcilis.sube.buKasa');
  // Nedeni Yönetim konsolu yazar (Türkçe): bilinen neden ekranın dilinde
  if (!s.secilebilir) return sunucuMetni(dil, s.neden) ?? t('kasaAcilis.sube.secilemez');
  return t('kasaAcilis.sube.kurulmamis');
}

/**
 * Adım 2: şube. Tek seçilebilir şube varsa liste çıkmaz, "<Şube> açılacak" onayı; birden çoksa liste (kurulu şube gri,
 * seçilemez); hiç yoksa nedenleriyle liste ve Yenile (aynı hesapla yeniden giriş)
 */
export function SubeAdimi({
  durum,
  kimlik,
  onDurum,
  onGiris,
  onClose,
  footerEl,
}: {
  durum: AcikDurum;
  kimlik: Kimlik;
  onDurum: (d: AcilisDurumDTO) => void;
  /** Girişe dön (oturum doldu ya da yenilerken iki adımlı kod gerekti) */
  onGiris: (ikiAdim: boolean) => void;
  onClose: () => void;
  footerEl: HTMLElement | null;
}) {
  const t = useT();
  const dil = useDilDegeri();
  const subeler = durum.subeler ?? [];
  const secilebilir = subeler.filter((s) => s.secilebilir);
  const tek = secilebilir.length === 1 ? secilebilir[0]! : null;
  const [secili, setSecili] = useState<string | null>(tek?.id ?? null);
  const [busy, setBusy] = useState<'bagla' | 'yenile' | 'ertele' | null>(null);
  const [hata, setHata] = useState<string | null>(null);
  const [ag, setAg] = useState<{ mesaj: string; ertelenebilir: boolean } | null>(null);
  const hedef = subeler.find((s) => s.id === (tek?.id ?? secili) && s.secilebilir) ?? null;

  const bagla = async () => {
    if (!hedef) return;
    setBusy('bagla');
    setHata(null);
    try {
      const r = await post<AcilisDurumDTO>('/admin/acilis/bagla', { sube: hedef.id });
      setAg(null);
      onDurum(r);
    } catch (e) {
      if (e instanceof ApiError && e.code === 'ladmin_ulasilamadi') setAg({ mesaj: errorMessage(e), ertelenebilir: e.data.ertelenebilir === true });
      else if (e instanceof ApiError && e.code === 'ladmin_oturum_doldu') {
        toast.warn(errorMessage(e));
        onGiris(false);
      } else {
        setHata(errorMessage(e));
        // Şube arada kuruldu ya da seçilemez oldu: liste yenilenir, satır gri
        if (e instanceof ApiError && Array.isArray(e.data.subeler)) {
          onDurum({ ...durum, subeler: e.data.subeler as AcilisSubeDTO[] });
          setSecili(null);
        }
      }
    } finally {
      setBusy(null);
    }
  };

  const yenile = async () => {
    setBusy('yenile');
    setHata(null);
    try {
      const r = await post<AcilisDurumDTO | { ikiAdim: true }>('/admin/acilis/giris', { eposta: kimlik.eposta.trim(), parola: kimlik.parola });
      if ('ikiAdim' in r) onGiris(true);
      else onDurum(r);
    } catch (e) {
      setHata(errorMessage(e));
    } finally {
      setBusy(null);
    }
  };

  const ertele = async () => {
    setBusy('ertele');
    try {
      onDurum(await post<AcilisDurumDTO>('/admin/acilis/ertele'));
    } catch (e) {
      setHata(errorMessage(e));
    } finally {
      setBusy(null);
    }
  };

  return (
    <>
      <div className="grid gap-4 px-5 py-4 text-sm sm:px-6">
        {tek ? (
          <div className="rounded-[var(--r-tile)] bg-[var(--k-well)] px-4 py-3.5">
            <p className="text-[17px] font-semibold text-ink">{parcala(t('kasaAcilis.sube.acilacak'), { ad: tek.ad })}</p>
            <p className="mt-1 text-pretty text-ink-2">{parcala(t('kasaAcilis.sube.tekNot'), { ad: tek.ad })}</p>
          </div>
        ) : secilebilir.length > 1 ? (
          <p className="text-ink-2">{t('kasaAcilis.sube.secin')}</p>
        ) : (
          <Notice tone="warn" title={t('kasaAcilis.sube.yok')}>
            {t('kasaAcilis.sube.yokNot')}
          </Notice>
        )}
        {ag && (
          <Notice tone="warn" role="alert" title={t('kasaAcilis.ulasilamadi')}>
            {ag.ertelenebilir ? t('kasaAcilis.ertelenebilir') : t('kasaAcilis.interneti')}
          </Notice>
        )}
        {hata && (
          <Notice tone="danger" role="alert">
            {hata}
          </Notice>
        )}
        {!tek && subeler.length > 0 && (
          <div role="radiogroup" aria-label={t('kasaAcilis.sube')} className="grid gap-2">
            {subeler.map((s) => {
              const on = s.secilebilir && secili === s.id;
              return (
                <button
                  key={s.id}
                  type="button"
                  role="radio"
                  aria-checked={on}
                  aria-disabled={!s.secilebilir || undefined}
                  onClick={() => s.secilebilir && setSecili(s.id)}
                  className={cn(
                    'relative flex min-h-[3.25rem] items-center gap-3 rounded-[var(--r-tile)] border px-4 py-2.5 pr-11 text-left transition-[background-color,border-color,box-shadow]',
                    !s.secilebilir
                      ? 'cursor-not-allowed border-[var(--admin-border)] bg-[var(--k-well)] text-muted'
                      : on
                        ? 'k-picked'
                        : 'border-line bg-surface shadow-[var(--shadow-control)] hover:border-[var(--admin-border-field)] hover:bg-hover',
                  )}
                >
                  <span className="min-w-0 flex-1">
                    <span className={cn('block font-semibold', s.secilebilir ? 'text-ink' : 'text-muted')}>{s.ad}</span>
                    <span className="mt-0.5 block text-xs leading-4 text-muted">
                      {satirYazisi(s, t, dil)}
                      {s.durum === 'kurulu' && s.sonGun ? ` · ${t('kasaAcilis.sube.sonGun', { gun: gunYazisi(s.sonGun, dil) })}` : ''}
                    </span>
                  </span>
                  {s.secilebilir && (
                    <span aria-hidden="true" className={cn('absolute right-3.5 top-1/2 grid size-5 -translate-y-1/2 place-items-center rounded-full border', on ? 'k-picked-dot' : 'border-[var(--admin-border-field)] bg-surface')}>
                      {on && <Check className="size-3.5 stroke-[2.5]" />}
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        )}
      </div>
      <AdimFooter el={footerEl}>
        <div className="flex flex-wrap justify-end gap-2">
          <Button variant="secondary" disabled={!!busy} onClick={secilebilir.length ? () => onGiris(false) : onClose}>
            {secilebilir.length ? t('kasaAcilis.geri') : t('ui.vazgec')}
          </Button>
          {ag?.ertelenebilir && (
            <Button variant="secondary" loading={busy === 'ertele'} disabled={!!busy} onClick={() => void ertele()}>
              {t('kasaAcilis.sonraya')}
            </Button>
          )}
          {secilebilir.length === 0 ? (
            <Button variant="primary" icon={<RefreshCw className="size-4" />} loading={busy === 'yenile'} disabled={!!busy && busy !== 'yenile'} onClick={() => void yenile()}>
              {t('kasaAcilis.yenile')}
            </Button>
          ) : (
            <Button variant="primary" loading={busy === 'bagla'} disabled={!hedef || (!!busy && busy !== 'bagla')} onClick={() => void bagla()}>
              {hedef ? t('kasaAcilis.sube.ac', { ad: hedef.ad }) : t('kasaAcilis.sube.seciniz')}
            </Button>
          )}
        </div>
      </AdimFooter>
    </>
  );
}

/** Adımın başlığı ve alt yazısı (pencere tek; adım değişince başlık değişir) */
export function adimBasligi(d: AcikDurum, toplam: 2 | 3, t: Ceviri): { title: string; subtitle: string } {
  if (d.adim === 'sube') {
    const secilebilir = (d.subeler ?? []).filter((s) => s.secilebilir);
    const title = secilebilir.length === 1 ? t('kasaAcilis.sube.acilacak', { ad: secilebilir[0]!.ad }) : secilebilir.length ? t('kasaAcilis.sube.hangi') : t('kasaAcilis.sube.yok');
    return { title, subtitle: d.kisi ? t('kasaAcilis.adim2Kisi', { toplam, kisi: d.kisi }) : t('kasaAcilis.adim2', { toplam }) };
  }
  return { title: t('kasaAcilis.giris.baslik'), subtitle: t('kasaAcilis.adim1', { toplam }) };
}

/**
 * Kabuktaki "ladmin doğrulaması bekliyor" şeridinin "Bağla"sı (gerçek kullanım internet yokken başladı): giriş ve şube.
 * Bağlanınca şerit kalkar
 */
export function AcilisBaglaLauncher({ onClose }: { onClose: () => void }) {
  const t = useT();
  const qc = useQueryClient();
  const acilis = useAcilis(true);
  const [footerEl, setFooterEl] = useState<HTMLDivElement | null>(null);
  const [kimlik, setKimlik] = useState<Kimlik>({ eposta: '', parola: '' });
  const [girise, setGirise] = useState<{ ikiAdim: boolean } | null>(null);
  const d = acilis.data;
  const set = (n: AcilisDurumDTO) => {
    setGirise(null);
    qc.setQueryData(ACILIS_KEY, n);
    if (n.gerekli && n.adim === 'hazir') {
      if (n.sube) toast.ok(t('kasaAcilis.baglandi', { ad: n.sube.ad }));
      void qc.invalidateQueries();
      onClose();
    }
  };
  // Sorulamadı ya da gerekmiyor (eski panel: sonraya bırakılmış doğrulama kalktı): pencere kapanır, şerit yenilenir
  useEffect(() => {
    if (acilis.isError) {
      toast.err(errorMessage(acilis.error));
      onClose();
    } else if (d && !d.gerekli) {
      void qc.invalidateQueries();
      onClose();
    }
  }, [acilis.isError, acilis.error, d, qc, onClose]);
  const acik = d?.gerekli ? d : null;
  const adim: AcikDurum | null = acik ? (girise || acik.adim !== 'sube' ? { ...acik, adim: 'giris' } : acik) : null;
  const baslik = adim ? adimBasligi(adim, 2, t) : { title: t('kasaAcilis.bagla.baslik'), subtitle: t('kasaAcilis.bagla.soruluyor') };
  return (
    <Modal open persistent onClose={onClose} title={baslik.title} subtitle={baslik.subtitle} footer={<div ref={setFooterEl} />}>
      {!d ? (
        <div className="grid gap-3 px-5 py-4 sm:px-6" aria-busy="true">
          <div className="skeleton h-5 w-2/3 rounded-md" />
          <div className="skeleton h-11 rounded-[var(--r-control)]" />
          <div className="skeleton h-11 rounded-[var(--r-control)]" />
        </div>
      ) : !adim ? null : adim.adim === 'sube' ? (
        <SubeAdimi durum={adim} kimlik={kimlik} onDurum={set} onGiris={(ikiAdim) => setGirise({ ikiAdim })} onClose={onClose} footerEl={footerEl} />
      ) : (
        <GirisAdimi key={girise?.ikiAdim ? 'kod' : 'giris'} durum={adim} kimlik={kimlik} setKimlik={setKimlik} onDurum={set} onClose={onClose} footerEl={footerEl} ikiAdimBaslangic={girise?.ikiAdim} />
      )}
    </Modal>
  );
}
