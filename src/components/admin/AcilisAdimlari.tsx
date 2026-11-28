import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Check, Globe, RefreshCw, ShieldCheck } from 'lucide-react';
import { type ReactNode, useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { type AcilisDurumDTO, type AcilisSubeDTO, SUBE_YOK_ACILIS, YALNIZ_ASIL_ACAR } from '@shared/acilis';
import { Button } from '@/components/ui/Button';
import { Field, Input } from '@/components/ui/Field';
import { Modal } from '@/components/ui/Modal';
import { Notice } from '@/components/ui/misc';
import { PasswordInput } from '@/components/ui/PasswordInput';
import { ApiError, errorMessage, get, post } from '@/lib/api';
import { cn } from '@/lib/cn';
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
const gunYazisi = (d: string) => dayMonth.format(new Date(`${d}T12:00:00Z`));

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
  const [kod, setKod] = useState('');
  const [ikiAdim, setIkiAdim] = useState(ikiAdimBaslangic);
  const [busy, setBusy] = useState<'giris' | 'ertele' | null>(null);
  const [hata, setHata] = useState<string | null>(null);
  const [ag, setAg] = useState<string | null>(durum.agHatasi);
  const [ertelenebilir, setErtelenebilir] = useState(durum.ertelenebilir);
  const [tried, setTried] = useState(false);
  const [adresAcik, setAdresAcik] = useState(false);
  const [adres, setAdres] = useState(durum.adres);
  const epostaHata = EPOSTA_RE.test(kimlik.eposta.trim()) ? null : 'Geçerli bir e-posta yazın';
  const parolaHata = kimlik.parola ? null : 'Parolanızı yazın';
  const kodHata = ikiAdim && !kod.trim() ? 'Doğrulama kodunu yazın' : null;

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
        setAg(e.message);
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
          {durum.canli
            ? 'Kasa gerçek kullanımda ama şubesine bağlanmadı. Yönetim konsolundaki asıl yönetici hesabıyla girin, sonra şubeyi seçin.'
            : 'Kasa gerçek kullanıma şubesine bağlanarak geçer. Yönetim konsolundaki asıl yönetici hesabıyla girin, sonra açılacak şubeyi seçin.'}
        </p>
        <p className="flex items-center gap-2 text-[13px] font-semibold text-ink">
          <ShieldCheck aria-hidden="true" className="size-4 shrink-0" />
          {YALNIZ_ASIL_ACAR}
        </p>
        {ag && (
          <Notice tone="warn" role="alert" title="Yönetim konsoluna ulaşılamadı">
            {ertelenebilir ? 'İnternet yoksa sonraya bırakabilirsiniz: kasa açılır, internet gelince üstteki şeritten bağlarsınız.' : 'İnternet bağlantısını denetleyip yeniden deneyin.'}
          </Notice>
        )}
        {hata && (
          <Notice tone="danger" role="alert">
            {hata}
          </Notice>
        )}
        <Field label="E-posta" error={tried ? epostaHata : null}>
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
        <Field label="Parola" error={tried ? parolaHata : null}>
          <PasswordInput value={kimlik.parola} onChange={(e) => setKimlik({ ...kimlik, parola: e.target.value })} autoComplete="current-password" wide showLabel="Parolayı göster" hideLabel="Parolayı gizle" />
        </Field>
        {ikiAdim && (
          <Field label="İki adımlı doğrulama kodu" hint="Doğrulama uygulamasındaki 6 haneli kod ya da bir kurtarma kodu" error={tried ? kodHata : null}>
            <Input value={kod} onChange={(e) => setKod(e.target.value.slice(0, 64))} inputMode="numeric" autoComplete="one-time-code" autoCapitalize="none" spellCheck={false} autoFocus className="tabular" />
          </Field>
        )}
        {adresAcik ? (
          <Field label="Panelin adresi" hint="Yalnız gerekirse değiştirin: https ile, sonunda yol olmadan">
            <Input value={adres} onChange={(e) => setAdres(e.target.value)} inputMode="url" autoCapitalize="none" spellCheck={false} />
          </Field>
        ) : (
          <div>
            <Button size="sm" variant="ghost" icon={<Globe className="size-4" />} onClick={() => setAdresAcik(true)}>
              Panelin adresini değiştir
            </Button>
          </div>
        )}
        {/* Enter gönderir (alt şeritteki düğme formun dışında) */}
        <button type="submit" hidden tabIndex={-1} aria-hidden="true" />
      </form>
      <AdimFooter el={footerEl}>
        <div className="flex flex-wrap justify-end gap-2">
          <Button variant="secondary" disabled={!!busy} onClick={onClose}>
            Vazgeç
          </Button>
          {ag && ertelenebilir && (
            <Button variant="secondary" loading={busy === 'ertele'} disabled={!!busy} onClick={() => void ertele()}>
              Sonraya bırak
            </Button>
          )}
          <Button variant="primary" loading={busy === 'giris'} disabled={!!busy && busy !== 'giris'} onClick={() => void submit()}>
            {ag ? 'Yeniden dene' : 'Giriş yap'}
          </Button>
        </div>
      </AdimFooter>
    </>
  );
}

/** Şube satırının durum yazısı */
function satirYazisi(s: AcilisSubeDTO): string {
  if (s.buKasa) return 'Bu kasa';
  if (!s.secilebilir) return s.neden ?? 'Seçilemez';
  return 'Kasa kurulu değil';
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
      if (e instanceof ApiError && e.code === 'ladmin_ulasilamadi') setAg({ mesaj: e.message, ertelenebilir: e.data.ertelenebilir === true });
      else if (e instanceof ApiError && e.code === 'ladmin_oturum_doldu') {
        toast.warn(e.message);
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
            <p className="text-[17px] font-semibold text-ink">{tek.ad} açılacak</p>
            <p className="mt-1 text-pretty text-ink-2">Kasa {tek.ad} şubesine bağlanır: şubenin bağlantı bilgileri ve ilk personeli kasaya iner. Sonra PIN’inizle gerçek kullanıma başlarsınız.</p>
          </div>
        ) : secilebilir.length > 1 ? (
          <p className="text-ink-2">Bu kasanın açılacağı şubeyi seçin. Kasası kurulu şube seçilemez.</p>
        ) : (
          <Notice tone="warn" title="Açılabilecek şube yok">
            {SUBE_YOK_ACILIS}
          </Notice>
        )}
        {ag && (
          <Notice tone="warn" role="alert" title="Yönetim konsoluna ulaşılamadı">
            {ag.ertelenebilir ? 'İnternet yoksa sonraya bırakabilirsiniz: kasa açılır, internet gelince üstteki şeritten bağlarsınız.' : 'İnternet bağlantısını denetleyip yeniden deneyin.'}
          </Notice>
        )}
        {hata && (
          <Notice tone="danger" role="alert">
            {hata}
          </Notice>
        )}
        {!tek && subeler.length > 0 && (
          <div role="radiogroup" aria-label="Şube" className="grid gap-2">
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
                      {satirYazisi(s)}
                      {s.durum === 'kurulu' && s.sonGun ? ` · son gün ${gunYazisi(s.sonGun)}` : ''}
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
            {secilebilir.length ? 'Geri' : 'Vazgeç'}
          </Button>
          {ag?.ertelenebilir && (
            <Button variant="secondary" loading={busy === 'ertele'} disabled={!!busy} onClick={() => void ertele()}>
              Sonraya bırak
            </Button>
          )}
          {secilebilir.length === 0 ? (
            <Button variant="primary" icon={<RefreshCw className="size-4" />} loading={busy === 'yenile'} disabled={!!busy && busy !== 'yenile'} onClick={() => void yenile()}>
              Yenile
            </Button>
          ) : (
            <Button variant="primary" loading={busy === 'bagla'} disabled={!hedef || (!!busy && busy !== 'bagla')} onClick={() => void bagla()}>
              {hedef ? `${hedef.ad} şubesini aç` : 'Şube seçin'}
            </Button>
          )}
        </div>
      </AdimFooter>
    </>
  );
}

/** Adımın başlığı ve alt yazısı (pencere tek; adım değişince başlık değişir) */
export function adimBasligi(d: AcikDurum, toplam: 2 | 3): { title: string; subtitle: string } {
  if (d.adim === 'sube') {
    const secilebilir = (d.subeler ?? []).filter((s) => s.secilebilir);
    const title = secilebilir.length === 1 ? `${secilebilir[0]!.ad} açılacak` : secilebilir.length ? 'Hangi şube açılacak' : 'Açılabilecek şube yok';
    return { title, subtitle: `Adım 2 / ${toplam}${d.kisi ? ` · ${d.kisi} olarak girildi` : ''}` };
  }
  return { title: 'Asıl yönetici girişi', subtitle: `Adım 1 / ${toplam} · Kasa, Yönetim konsolundaki hesapla şubesine bağlanır` };
}

/**
 * Kabuktaki "ladmin doğrulaması bekliyor" şeridinin "Bağla"sı (gerçek kullanım internet yokken başladı): giriş ve şube.
 * Bağlanınca şerit kalkar
 */
export function AcilisBaglaLauncher({ onClose }: { onClose: () => void }) {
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
      if (n.sube) toast.ok(`Kasa ${n.sube.ad} şubesine bağlandı`);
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
  const baslik = adim ? adimBasligi(adim, 2) : { title: 'Kasayı şubesine bağla', subtitle: 'Yönetim konsolu soruluyor' };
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
