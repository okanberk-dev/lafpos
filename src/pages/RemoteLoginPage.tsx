import { useQuery } from '@tanstack/react-query';
import { CheckCircle2, CircleAlert } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { fmtDateTime } from '@shared/time';
import { AcilisBekle } from '@/components/Acilis';
import { AsilPosKaro } from '@/components/AsilPosLogo';
import { Button, buttonClass } from '@/components/ui/Button';
import { Field, Input } from '@/components/ui/Field';
import { PasswordInput } from '@/components/ui/PasswordInput';
import { Notice } from '@/components/ui/misc';
import { ApiError, errorMessage, post, setToken } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { useT } from '@/lib/dil';
import { type RemoteSetup, remoteAutoEnters, remoteSetupQuery, remoteSetupReady } from '@/lib/remote';

function remember(key: string, on: boolean) {
  try {
    if (on) sessionStorage.setItem(key, '1');
    else sessionStorage.removeItem(key);
  } catch {
    /* depolama kapalı: yalnız demo notu görünmez */
  }
}

/** Kurulum adımları: eksik olan varsa giriş yerine ne yapılacağı görünür (parolayı denemeye gerek kalmaz) */
function SetupChecklist({ s }: { s: RemoteSetup }) {
  const steps = [
    { ok: s.secret, label: 'Ortak anahtar (ASILPOS_CLOUD_SECRET)' },
    { ok: s.password, label: 'Uzaktan giriş parolası (ASILPOS_UZAKTAN_PAROLA)' },
    { ok: s.redis, label: 'Upstash Redis bağlantısı' },
  ];
  return (
    <Notice tone="warn" className="mt-5" title="Uzaktan erişimin kurulumu bitmemiş">
      <ul className="mt-2 space-y-1.5">
        {steps.map((x) => (
          <li key={x.label} className="flex items-start gap-2">
            {x.ok ? <CheckCircle2 aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-success-ink" /> : <CircleAlert aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-warning-ink" />}
            <span className={x.ok ? 'text-muted' : 'text-ink'}>
              <span className="sr-only">{x.ok ? 'Tamam: ' : 'Eksik: '}</span>
              {x.label}
            </span>
          </li>
        ))}
      </ul>
      <p className="mt-3">
        Eksikleri Mac’te <code className="whitespace-nowrap rounded bg-surface px-1 py-0.5 text-xs">scripts/vercel/baglanti-kur.sh</code> tek seferde tamamlar; sonra kafedeki kasaya aynı anahtar girilir
      </p>
    </Notice>
  );
}

/**
 * Uzaktan giriş (sitenin "Üye girişi"). Üyelik açıksa (ASILPOS_UYE_EPOSTA) e-posta ve parola: üye ilk girişte davet
 * koduyla parolasını kendisi belirler, sonra aynı ikiliyle girer. İlk giriş formu üyelik hiç açılmamışken kendiliğinden,
 * sonra "Davet kodum var" ile açılır (sahibin panelden davet ettiği yönetici ve izleyici). Üyelik kapalıysa eski düzen:
 * patron parolası (ASILPOS_UZAKTAN_PAROLA) ya da parolasız görünüm. PIN'ler kafedeki kasada kalır. İndirme bağlantısı
 * burada yok, yalnız girişten sonra (İndir).
 *
 * İki adımlı giriş (isteğe bağlı, üye başına; api/_iki-adim.ts): bulut parolayı tuttuktan sonra `totp_required` derse ikinci
 * adım açılır, telefondaki uygulamanın 6 haneli kodu sorulur; e-posta ve parola bellekte kalır, kodla birlikte yeniden
 * gider. İki adımı açmamış üye bu adımı hiç görmez
 */
export function RemoteLoginPage() {
  const t = useT();
  const init = useAuth((s) => s.init);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [password2, setPassword2] = useState('');
  const [invite, setInvite] = useState('');
  // İkinci adım: bulut kodu istedi (`totp_required`)
  const [kodAdimi, setKodAdimi] = useState(false);
  const [kod, setKod] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const setup = useQuery({ ...remoteSetupQuery, retry: false });
  const ready = !!setup.data && remoteSetupReady(setup.data);
  // Demo ya da parolasız görünüm: parola sorulmaz, doğrudan girilir (form hiç görünmez). Kabuk "Çıkış"ı aynı kuralla
  // gizler (useRemoteSignOut): çıkış bu ekranı açar, bu ekran da aynı oturumu hemen yeniden açardı
  const auto = !!setup.data && remoteAutoEnters(setup.data);
  const autoTried = useRef(false);
  const member = setup.data?.member;
  // Davet edilen kişi: üyelik açık ('ready') ama kendi üyeliği yok; kodla ilk girişi yapar
  const [davetKodum, setDavetKodum] = useState(false);
  const creating = member === 'new' || (!!member && davetKodum);

  /** Oturumu açar; açılamazsa ileti. Parolasız girişte boş gövde gider */
  const enter = async (body: { eposta?: string; parola?: string; davet?: string; kod?: string }, path = '/uzaktan/giris') => {
    setBusy(true);
    setError(null);
    try {
      const res = await post<{ token: string }>(path, body);
      const demo = !body.parola && !!setup.data?.demo;
      remember('asilpos.demo', demo);
      setToken(res.token);
      await init();
      // Jeton alındı ama oturum okunamadı: bekleme ekranında takılı kalınmasın
      if (!useAuth.getState().me) setError('Oturum açılamadı; bağlantıyı kontrol edip yeniden deneyin');
    } catch (err) {
      if (err instanceof ApiError && err.code === 'totp_required') {
        // Parola doğru, iki adım açık: kod sorulur (hata değil)
        setKodAdimi(true);
        setKod('');
        return;
      }
      setError(errorMessage(err));
      // Yanlış ya da kullanılmış kod: alan boşalır, güncel kod yazılır
      if (err instanceof ApiError && err.code === 'bad_totp') setKod('');
      // Üyelik bu arada açılmış olabilir (başka cihazdan): form girişe döner
      if (path === '/uzaktan/uye') void setup.refetch();
    } finally {
      setBusy(false);
    }
  };

  useEffect(() => {
    if (!auto || autoTried.current) return;
    autoTried.current = true;
    void enter({});
    // enter her çizimde yenidir; parolasız giriş açılışta bir kez denenir
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [auto]);

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    if (kodAdimi) {
      if (!kod) return setError(t('ikiAdim.kod.girin'));
      if (kod.length !== 6) return setError(t('ikiAdim.kod.hane'));
      void enter({ eposta: email.trim(), parola: password, kod });
      return;
    }
    if (member) {
      if (!email.trim() || !password) return setError('E-posta ve parolayı girin');
      if (creating && !invite.trim()) return setError('Davet kodunu girin');
      if (creating && password.length < 10) return setError('Parola en az 10 karakter olmalı');
      if (creating && password !== password2) return setError('İki parola aynı değil');
      void enter(creating ? { eposta: email.trim(), parola: password, davet: invite.trim() } : { eposta: email.trim(), parola: password }, creating ? '/uzaktan/uye' : '/uzaktan/giris');
      return;
    }
    if (!password) {
      setError('Parolayı girin');
      return;
    }
    void enter({ parola: password });
  };

  // Kurulum sorulurken ve parolasız giriş sürerken parola formu görünmez (her açılışta bir an "Parola" yanıp sönmesin):
  // açılış ekranı durur, durum satırı aşamayı söyler (önce kurulum, sonra oturum)
  if (setup.isPending || (auto && !error)) return <AcilisBekle asama={setup.isPending ? 'kurulum' : 'oturum'} />;

  return (
    // Kasanın PIN girişiyle aynı dil (29 Kas 2026, sahibin isteği: "daha hoş bir giriş ekranı"): zeminde solda ters kart
    // (marka, ne görüleceği), sağda giriş kartı; telefonda marka ince bir şerit olarak kartın üstünde
    <div className="flex min-h-full items-center justify-center bg-bg p-3 sm:p-6 lg:p-10">
      <div className="grid w-full max-w-md items-stretch gap-3 lg:min-h-[560px] lg:max-w-4xl lg:grid-cols-[1fr_minmax(380px,430px)] lg:gap-5">
        <section className="relative isolate flex items-center gap-4 overflow-hidden rounded-[var(--r-card)] k-inverse px-4 py-3.5 shadow-[var(--shadow-lift)] [--band-muted:var(--k-inv-mute)] [--band-text:var(--k-on-select)] sm:px-5 lg:h-full lg:flex-col lg:items-stretch lg:justify-between lg:rounded-[var(--r-stage)] lg:p-9">
          {/* Süs: sağ üstte yumuşak turuncu ışıltı ve ince halkalar (kasanın girişindeki derinlik); yazının altında kalır */}
          <div aria-hidden="true" className="pointer-events-none absolute -right-28 -top-28 -z-10 size-[380px] rounded-full [background:radial-gradient(closest-side,color-mix(in_oklab,var(--k-accent)_30%,transparent),transparent)]" />
          <div aria-hidden="true" className="pointer-events-none absolute -bottom-40 -left-24 -z-10 hidden size-[420px] rounded-full border border-[color-mix(in_oklab,var(--k-on-select)_8%,transparent)] lg:block" />
          <div aria-hidden="true" className="pointer-events-none absolute -bottom-56 -left-40 -z-10 hidden size-[560px] rounded-full border border-[color-mix(in_oklab,var(--k-on-select)_5%,transparent)] lg:block" />
          <div className="flex items-center gap-3">
            <AsilPosKaro className="shadow-[inset_0_0_0_1px_rgb(255_255_255/0.14)]" />
            <span className="min-w-0">
              <span className="block truncate font-headline text-lg font-bold tracking-[-0.025em]">AsilPOS</span>
              <span className="block text-xs text-[var(--band-muted)]">Uzaktan</span>
            </span>
          </div>
          <p className="hidden max-w-[14ch] text-balance font-headline text-[44px] font-light leading-[1.05] tracking-[-0.04em] lg:block">Kafeniz, bulunduğunuz yerden</p>
          <ul className="hidden space-y-2.5 text-sm font-medium text-[var(--band-text)] lg:block">
            {['Canlı ciro, masalar ve bar', 'Raporlar ve gün sonu', 'Menü, ekip ve kasa ayarları'].map((t) => (
              <li key={t} className="flex items-center gap-2.5">
                <span aria-hidden="true" className="size-1.5 shrink-0 rounded-full bg-[var(--k-accent)]" />
                {t}
              </li>
            ))}
          </ul>
        </section>
      <form onSubmit={submit} noValidate className="flex flex-col justify-center rounded-[var(--r-card)] border border-transparent bg-surface p-5 text-ink shadow-[var(--shadow-leaf)] sm:p-7 lg:rounded-[var(--r-stage)] dark:border-[var(--admin-border)]">
        {/* Sitenin üye girişi: girişten sonra canlı görünüm ve İndir (Windows programı) açılır */}
        <h1 className="font-headline text-2xl font-bold tracking-[-0.035em] sm:text-[28px]">{kodAdimi ? t('ikiAdim.baslik') : creating ? 'Üyeliği oluştur' : 'Üye girişi'}</h1>
        <p className="mt-1 text-pretty text-sm text-muted">
          {kodAdimi
            ? t('ikiAdim.giris.aciklama')
            : creating
              ? 'İlk giriş: e-postanızı ve size verilen davet kodunu yazın, bir parola belirleyin. Sonraki girişlerde yalnız e-posta ve parola sorulur'
              : 'Kafenin canlı durumu (patron paneli, masalar, bar, raporlar) ve Windows programının indirilmesi. Yalnız görüntülenir; işlemler kafedeki kasadan yapılır'}
        </p>
        {setup.isError && (
          <Notice tone="danger" role="alert" className="mt-4">
            Bağlantı kurulamadı; internet bağlantısını kontrol edip sayfayı yenileyin
          </Notice>
        )}
        {setup.data && !ready && <SetupChecklist s={setup.data} />}
        {ready && setup.data && !auto && !creating && !kodAdimi && (
          <p className="mt-3 text-xs text-muted">
            {setup.data.snapshotAt ? `Kafeden son veri: ${fmtDateTime(setup.data.snapshotAt)}` : member ? 'Kafe henüz bağlanmadı; girişten sonra programı indirip kurabilirsiniz' : 'Kafeden henüz veri gelmedi; kasa bilgisayarına aynı anahtar girilince başlar'}
          </p>
        )}
        {auto ? (
          // Parolasız giriş açılamadı: parola istenmez, yeniden denenir
          <>
            <Notice tone="danger" role="alert" className="mt-5">
              {error}
            </Notice>
            <Button variant="primary" size="lg" block className="mt-4" loading={busy} onClick={() => void enter({})}>
              Yeniden dene
            </Button>
          </>
        ) : kodAdimi ? (
          // İkinci adım: e-posta ve parola tuttu; kod 30 saniyede bir değişir, telefonun klavyesi rakam
          <>
            <p className="mt-4 truncate text-sm font-semibold text-ink" title={email.trim()}>
              {email.trim()}
            </p>
            <Field label={t('ikiAdim.kod')} hint={t('ikiAdim.kod.ipucu')} error={error} className="mt-3">
              <Input
                id="kod"
                inputMode="numeric"
                autoComplete="one-time-code"
                pattern="[0-9]*"
                maxLength={7}
                spellCheck={false}
                autoFocus
                className="font-mono text-lg tracking-[0.2em] tabular-nums"
                value={kod}
                onChange={(e) => {
                  setKod(e.target.value.replace(/\D+/g, '').slice(0, 6));
                  setError(null);
                }}
              />
            </Field>
            <Button type="submit" variant="primary" size="lg" block className="mt-4" loading={busy}>
              {t('ikiAdim.giris.gir')}
            </Button>
            <Button
              variant="ghost"
              size="lg"
              block
              className="mt-2"
              disabled={busy}
              onClick={() => {
                setKodAdimi(false);
                setKod('');
                setPassword('');
                setError(null);
              }}
            >
              {t('ikiAdim.giris.geri')}
            </Button>
            <p className="mt-3 text-pretty text-xs text-muted">{t('ikiAdim.giris.kayip')}</p>
          </>
        ) : (
          <>
            {member && (
              <Field label="E-posta" className="mt-5">
                <Input
                  id="eposta"
                  type="email"
                  inputMode="email"
                  autoComplete="username"
                  autoCapitalize="none"
                  spellCheck={false}
                  autoFocus={ready}
                  value={email}
                  onChange={(e) => {
                    setEmail(e.target.value);
                    setError(null);
                  }}
                />
              </Field>
            )}
            {creating && (
              <Field label="Davet kodu" className="mt-3">
                <Input
                  id="davet"
                  autoComplete="one-time-code"
                  autoCapitalize="characters"
                  spellCheck={false}
                  value={invite}
                  onChange={(e) => {
                    setInvite(e.target.value);
                    setError(null);
                  }}
                />
              </Field>
            )}
            <Field label="Parola" hint={creating ? 'En az 10 karakter' : undefined} error={creating ? null : error} className={member ? 'mt-3' : 'mt-5'}>
              <PasswordInput
                id="parola"
                autoComplete={creating ? 'new-password' : 'current-password'}
                // Güç çubuğu yalnız üyelik oluştururken (yeni parola); girişte değil
                strength={creating}
                strengthMin={10}
                strengthLabel="Parola gücü"
                showLabel="Parolayı göster"
                hideLabel="Parolayı gizle"
                autoFocus={ready && !member}
                value={password}
                onChange={(e) => {
                  setPassword(e.target.value);
                  setError(null);
                }}
              />
            </Field>
            {creating && (
              <Field label="Parola (yeniden)" error={error} className="mt-3">
                <PasswordInput
                  id="parola2"
                  autoComplete="new-password"
                  showLabel="Parolayı göster"
                  hideLabel="Parolayı gizle"
                  value={password2}
                  onChange={(e) => {
                    setPassword2(e.target.value);
                    setError(null);
                  }}
                />
              </Field>
            )}
            <Button type="submit" variant="primary" size="lg" block className="mt-4" loading={busy} disabled={!!setup.data && !ready}>
              {creating ? 'Üyeliği oluştur' : 'Giriş'}
            </Button>
            {/* Panelden davet edilen kişi ilk girişi kodla yapar; üyelik hiç açılmamışken form zaten ilk giriş */}
            {member === 'ready' && (
              <Button
                variant="ghost"
                size="lg"
                block
                className="mt-2"
                onClick={() => {
                  setDavetKodum((x) => !x);
                  setError(null);
                  setPassword('');
                  setPassword2('');
                }}
              >
                {davetKodum ? 'Hesabım var, giriş yap' : 'Davet kodum var'}
              </Button>
            )}
            {/* Kafe bağlanmadan önce site demoyu üyeliksiz de açar (tarayıcıdaki örnek kasa, gerçek veri değil) */}
            {member && setup.data?.demo && (
              <a href="/demo/" className={buttonClass('ghost', 'lg', { block: true, className: 'mt-2' })}>
                Demoyu dene
              </a>
            )}
          </>
        )}
      </form>
      </div>
    </div>
  );
}
