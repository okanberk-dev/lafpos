import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Copy, ShieldCheck, ShieldOff } from 'lucide-react';
import { type FormEvent, useId, useState } from 'react';
import type { IkiAdimBaslatYaniti, KontrolPaneli } from '@shared/kontrol';
import { DilSecimi } from '@/components/DilSecimi';
import { QrCode } from '@/components/QrCode';
import { Button } from '@/components/ui/Button';
import { Field, Input } from '@/components/ui/Field';
import { Modal } from '@/components/ui/Modal';
import { PasswordInput } from '@/components/ui/PasswordInput';
import { Badge, Card, ErrorState, ListSkeleton, Notice } from '@/components/ui/misc';
import { cn } from '@/lib/cn';
import { useAuth } from '@/lib/auth';
import { useDilDegeri } from '@/lib/dil';
import { useUzaktanT } from '@/lib/magaza-dili';
import { useFinePointer } from '@/lib/hooks';
import { ikiAdimBaslat, ikiAdimKapat, ikiAdimOnayla, ikiAdimSorgusu } from '@/lib/kontrol';
import { toast } from '@/lib/toast';
import { uyeHatasi } from '@/lib/uyeHatasi';
import { FormAlti, FormHatasi, KartNotu, NEDEN, NOT, SATIR } from './ortak';
import { ikiAdimAnahtari, kodGirdisi } from './yardimci';

/** Sahibin kendisi için tek seferlik sıfırlamanın ortam değişkeni (api/_iki-adim.ts SIFIRLA_ENV) */
const SIFIRLA_ENV = 'ASILPOS_UYE_IKI_ADIM_SIFIRLA';

/**
 * Uzaktan yönetim › Hesabım (her üye; docs/07-UZAKTAN-ERISIM.md "Ekran dili" ve "İki adımlı giriş"): kişinin ekran dili ve
 * kendi iki adımlı girişi.
 * İsteğe bağlı, varsayılan kapalı. Açmak: parola, karekod (ya da elle anahtar) ve uygulamanın ilk kodu; kapatmak: parola
 * ve güncel kod. Sır yalnız açma penceresinin belleğinde durur, pencere kapanınca unutulur
 */
export function HesapSekmesi({ panel }: { panel: KontrolPaneli }) {
  const t = useUzaktanT();
  const qc = useQueryClient();
  const q = useQuery(ikiAdimSorgusu);
  const me = useAuth((s) => s.me);
  const [pencere, setPencere] = useState<'ac' | 'kapat' | null>(null);
  const d = q.data;
  const ornek = panel.demo || !!d?.demo;
  const kapali = !d ? t('ikiAdim.yukleniyor') : ornek ? t('ikiAdim.ornekNeden') : null;
  const bitti = () => {
    setPencere(null);
    void qc.invalidateQueries({ queryKey: ikiAdimSorgusu.queryKey });
  };

  return (
    <>
      <Card
        title={t('ikiAdim.baslik')}
        subtitle={t('ikiAdim.kart.alt')}
        actions={d && (ornek ? <Badge>{t('ikiAdim.ornek')}</Badge> : <Badge tone={d.acik ? 'success' : 'neutral'} dot>{d.acik ? t('ikiAdim.acik') : t('ikiAdim.kapali')}</Badge>)}
      >
        {q.isPending ? (
          <ListSkeleton rows={2} />
        ) : q.isError && !d ? (
          <ErrorState compact title={t('ikiAdim.alinamadi')} error={q.error} onRetry={() => void q.refetch()} retrying={q.isFetching} />
        ) : d ? (
          <>
            <KartNotu>{t('ikiAdim.kart.not')}</KartNotu>
            <ul>
              <li className={cn(SATIR, 'flex flex-wrap items-center gap-x-4 gap-y-3')}>
                <div className="min-w-0 flex-[1_1_14rem]">
                  <p className="text-[13px] text-muted">{t('ikiAdim.kart.hesap')}</p>
                  <p className="font-semibold [overflow-wrap:anywhere]">{panel.ben.eposta ?? '—'}</p>
                  <p className={cn('mt-0.5', NEDEN)}>{d.acik ? t('ikiAdim.kart.acikNot') : t('ikiAdim.kart.kapaliNot')}</p>
                </div>
                {d.acik ? (
                  <Button variant="dangerOutline" icon={<ShieldOff className="size-4" />} disabled={!!kapali} title={kapali ?? undefined} wrap className="max-sm:w-full" onClick={() => setPencere('kapat')}>
                    {t('ikiAdim.kapat')}
                  </Button>
                ) : (
                  <Button variant="primary" icon={<ShieldCheck className="size-4" />} disabled={!!kapali || d.sifirlama} title={kapali ?? undefined} wrap className="max-sm:w-full" onClick={() => setPencere('ac')}>
                    {t('ikiAdim.ac')}
                  </Button>
                )}
              </li>
            </ul>
            {d.sifirlama && (
              <div className="border-t border-[var(--admin-divider)] px-5 py-3">
                <Notice tone="warn" role="note" title={t('ikiAdim.sifirlama.baslik')}>
                  <span className="[overflow-wrap:anywhere]">{t('ikiAdim.sifirlama.not', { ad: SIFIRLA_ENV })}</span>
                </Notice>
              </div>
            )}
            <p className={cn('border-t border-[var(--admin-divider)] px-5 py-3 [overflow-wrap:anywhere]', NOT)}>{panel.ben.rol === 'sahip' ? t('ikiAdim.kayip.sahip', { ad: SIFIRLA_ENV }) : t('ikiAdim.kayip.uye')}</p>
          </>
        ) : null}
      </Card>
      {me && (
        <Card title={t('hesap.dil.baslik')} subtitle={t('hesap.dil.alt')}>
          <div className={cn(SATIR, 'flex flex-wrap items-center gap-x-4 gap-y-3')}>
            <p className={cn('min-w-0 flex-[1_1_14rem]', NOT)}>{me.dil ? t('dil.hesapIpucu') : t(me.tekSube ? 'hesap.dil.secilmediTek' : 'hesap.dil.secilmedi')}</p>
            <DilSecimi hedef="kisi" />
          </div>
        </Card>
      )}
      {pencere === 'ac' && <AcmaPenceresi onClose={() => setPencere(null)} onAcildi={bitti} />}
      {pencere === 'kapat' && <KapatmaPenceresi onClose={() => setPencere(null)} onKapandi={bitti} />}
    </>
  );
}

/** Doğrulama kodunun alanı: telefonun klavyesi rakam, tarayıcı ve parola yöneticisi kodu önerebilir */
function KodAlani({ id, value, onChange, autoFocus }: { id: string; value: string; onChange: (v: string) => void; autoFocus?: boolean }) {
  return (
    <Input
      id={id}
      inputMode="numeric"
      autoComplete="one-time-code"
      pattern="[0-9]*"
      maxLength={7}
      spellCheck={false}
      autoFocus={autoFocus}
      className="font-mono text-lg tracking-[0.2em] tabular-nums"
      value={value}
      onChange={(e) => onChange(kodGirdisi(e.target.value))}
    />
  );
}

/**
 * Açma: önce parola (bulut yeni sırrı 10 dakika bekletir), sonra karekod, elle girilecek anahtar ve uygulamanın ilk kodu.
 * Anahtar görünürken arka plana dokunmak pencereyi kapatmaz (persistent): kurulum yarıda kalmasın
 */
function AcmaPenceresi({ onClose, onAcildi }: { onClose: () => void; onAcildi: () => void }) {
  const t = useUzaktanT();
  const dil = useDilDegeri();
  const fine = useFinePointer();
  const formId = useId();
  const [parola, setParola] = useState('');
  const [kod, setKod] = useState('');
  const [kurulum, setKurulum] = useState<IkiAdimBaslatYaniti | null>(null);
  const [denendi, setDenendi] = useState(false);
  const [hata, setHata] = useState<string | null>(null);
  const [bekle, setBekle] = useState(false);
  const alanHatasi = kurulum ? (!kod ? t('ikiAdim.kod.girin') : kod.length !== 6 ? t('ikiAdim.kod.hane') : null) : !parola ? t('ikiAdim.parola.girin') : null;

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (bekle) return;
    if (alanHatasi) return setDenendi(true);
    setBekle(true);
    setHata(null);
    try {
      if (!kurulum) {
        setKurulum(await ikiAdimBaslat(parola));
        // Parola bellekte kalmasın
        setParola('');
        setDenendi(false);
      } else {
        await ikiAdimOnayla(kod);
        toast.ok(t('ikiAdim.acildi'));
        onAcildi();
      }
    } catch (err) {
      setHata(uyeHatasi(err, dil));
      if (kurulum) setKod('');
    } finally {
      setBekle(false);
    }
  };
  const kopyala = async (anahtar: string) => {
    try {
      await navigator.clipboard.writeText(anahtar);
      toast.ok(t('ikiAdim.kopyalandi'));
    } catch {
      toast.err(t('ikiAdim.kopyalanamadi'));
    }
  };

  return (
    <Modal
      open
      persistent={bekle || !!kurulum}
      hideClose={bekle}
      onClose={onClose}
      title={t('ikiAdim.ac')}
      subtitle={kurulum ? t('ikiAdim.acPencere.okutAlt') : t('ikiAdim.acPencere.parolaAlt')}
      size="sm"
      footer={<FormAlti formId={formId} bekle={bekle} kilitli={bekle} etiket={kurulum ? t('ikiAdim.ac') : t('ikiAdim.devam')} onClose={onClose} />}
    >
      <form id={formId} onSubmit={(e) => void submit(e)} noValidate className="px-5 py-4 sm:px-6">
        {!kurulum ? (
          <Field label={t('ikiAdim.parola')} required error={denendi ? alanHatasi : null}>
            <PasswordInput id="iki-adim-parola" autoComplete="current-password" showLabel={t('ikiAdim.parolaGoster')} hideLabel={t('ikiAdim.parolaGizle')} autoFocus={fine} value={parola} onChange={(e) => setParola(e.target.value)} />
          </Field>
        ) : (
          <div className="grid gap-4">
            <div className="grid justify-items-center gap-3">
              <QrCode value={kurulum.adres} label={t('ikiAdim.karekod')} className="size-44" />
            </div>
            <div className="grid gap-1.5">
              <p className={NOT}>{t('ikiAdim.elle')}</p>
              <div className="flex flex-wrap items-center gap-3 rounded-[var(--r-tile)] border border-[var(--admin-border)] bg-surface-2 px-4 py-3">
                <code aria-label={t('ikiAdim.anahtar')} className="min-w-0 flex-1 select-all font-mono text-base font-semibold tracking-[0.06em] text-ink [overflow-wrap:anywhere]">
                  {ikiAdimAnahtari(kurulum.anahtar)}
                </code>
                <Button size="sm" icon={<Copy className="size-4" />} onClick={() => void kopyala(kurulum.anahtar)}>
                  {t('ikiAdim.kopyala')}
                </Button>
              </div>
            </div>
            <Field label={t('ikiAdim.ilkKod')} hint={t('ikiAdim.kod.ipucu')} required error={denendi ? alanHatasi : null}>
              <KodAlani id="iki-adim-kod" value={kod} onChange={setKod} />
            </Field>
            <p className={NOT}>{t('ikiAdim.sure')}</p>
          </div>
        )}
        <FormHatasi hata={hata} />
      </form>
    </Modal>
  );
}

/** Kapatma: parola ve telefondaki güncel kod (telefonu elinde olmayan sahip Erişim'den sıfırlatır) */
function KapatmaPenceresi({ onClose, onKapandi }: { onClose: () => void; onKapandi: () => void }) {
  const t = useUzaktanT();
  const dil = useDilDegeri();
  const fine = useFinePointer();
  const formId = useId();
  const [parola, setParola] = useState('');
  const [kod, setKod] = useState('');
  const [denendi, setDenendi] = useState(false);
  const [hata, setHata] = useState<string | null>(null);
  const [bekle, setBekle] = useState(false);
  const parolaHatasi = !parola ? t('ikiAdim.parola.girin') : null;
  const kodHatasi = !kod ? t('ikiAdim.kod.girin') : kod.length !== 6 ? t('ikiAdim.kod.hane') : null;

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (bekle) return;
    if (parolaHatasi || kodHatasi) return setDenendi(true);
    setBekle(true);
    setHata(null);
    try {
      await ikiAdimKapat(parola, kod);
      toast.ok(t('ikiAdim.kapatildi'));
      onKapandi();
    } catch (err) {
      setHata(uyeHatasi(err, dil));
      setKod('');
    } finally {
      setBekle(false);
    }
  };

  return (
    <Modal
      open
      persistent={bekle}
      hideClose={bekle}
      onClose={onClose}
      title={t('ikiAdim.kapat')}
      subtitle={t('ikiAdim.kapatPencere.alt')}
      size="sm"
      footer={<FormAlti formId={formId} bekle={bekle} kilitli={bekle} etiket={t('ikiAdim.kapat')} onClose={onClose} />}
    >
      <form id={formId} onSubmit={(e) => void submit(e)} noValidate className="px-5 py-4 sm:px-6">
        <div className="grid gap-4">
          <Field label={t('ikiAdim.parola')} required error={denendi ? parolaHatasi : null}>
            <PasswordInput id="iki-adim-kapat-parola" autoComplete="current-password" showLabel={t('ikiAdim.parolaGoster')} hideLabel={t('ikiAdim.parolaGizle')} autoFocus={fine} value={parola} onChange={(e) => setParola(e.target.value)} />
          </Field>
          <Field label={t('ikiAdim.kod')} hint={t('ikiAdim.kod.ipucu')} required error={denendi ? kodHatasi : null}>
            <KodAlani id="iki-adim-kapat-kod" value={kod} onChange={setKod} />
          </Field>
        </div>
        <FormHatasi hata={hata} />
      </form>
    </Modal>
  );
}
