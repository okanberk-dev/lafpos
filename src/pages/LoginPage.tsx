import { useQuery } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router';
import { AsilPosKaro } from '@/components/AsilPosLogo';
import { KoseImzasi } from '@/components/display/KoseImzasi';
import { LafTile } from '@/components/LafMark';
import { Button } from '@/components/ui/Button';
import { Avatar, Notice } from '@/components/ui/misc';
import { Numpad, PinDots } from '@/components/ui/Numpad';
import { KodSatiri } from '@/components/ui/Kopyala';
import { errorMessage, get } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { cn } from '@/lib/cn';
import { type Ceviri, type Dil, subeDiliniKur, uzunTarih, useDilDegeri, useT } from '@/lib/dil';
import { ekranHatasi } from '@/lib/ekran-hatasi';
import { ilkKurulumSuruyor } from '@/lib/ilkKurulum';
import { sitesizSayfa, varsayilanIsletmeAdi } from '@/lib/kimlik';
import { PinKorumasi } from '@/lib/okuyucu/PinKorumasi';
import { businessDate, fmtTime } from '@shared/time';
import { DilSecimi } from '@/components/DilSecimi';

interface LoginInfo {
  users: { id: string; name: string; role: string; color: string }[];
  businessName: string;
  demoPins: { name: string; pin: string }[] | null;
  /** Yalnız mağaza kasasında: barkod okuyucu kullanılır, kilitliyken okutulan PIN sayılmaz (src/lib/okuyucu/PinKorumasi.tsx) */
  okuyucu?: true;
  /**
   * Şubenin dili, yalnız Türkçe değilse: cihazda seçim yoksa giriş ekranı o dilde açılır, değer bu cihazda saklanır
   * (src/lib/dil.ts `subeDiliniKur`); alan yoksa Türkçe
   */
  dil?: Dil;
  /** Yalnız yeni kurulan kasada, kurulum kodu Asil yönetim paneline verilene dek (`ilkKurulumSuruyor`) */
  kodBekliyor?: true;
}

/**
 * Saate göre selam (İstanbul saati): giriş kartında saatin üstünde. İngilizcede aralıklar dilin kendi alışkanlığı:
 * öğleye dek "Good morning", 18'e dek "Good afternoon", sonra "Good evening" ("Good night" vedadır, selam değil)
 */
export function greeting(ms: number, t: Ceviri, dil: Dil = 'tr'): string {
  const h = Number(fmtTime(ms).slice(0, 2));
  if (dil === 'en') return t(h >= 5 && h < 12 ? 'giris.selam.sabah' : h >= 12 && h < 18 ? 'giris.selam.gun' : 'giris.selam.aksam');
  return t(h >= 5 && h < 11 ? 'giris.selam.sabah' : h >= 11 && h < 18 ? 'giris.selam.gun' : h >= 18 && h < 23 ? 'giris.selam.aksam' : 'giris.selam.gece');
}

export function LoginPage() {
  const login = useAuth((s) => s.login);
  const navigate = useNavigate();
  const t = useT();
  const dil = useDilDegeri();
  const [pin, setPin] = useState('');
  // Hata nesnesi saklanır, metni çizerken kurulur: dil değişince ileti de o dilde görünür
  const [error, setError] = useState<unknown>(null);
  // Mağazada: kilitliyken barkod okutuldu, PIN sayılmadı; sonraki tuşa dek "önce giriş yapın" yazar
  const [okutuldu, setOkutuldu] = useState(false);
  const [busy, setBusy] = useState(false);
  const [now, setNow] = useState(Date.now());
  // Şubenin dili yanıt ekrana verilmeden önce kurulur (queryFn): kişiler şubenin dilindeki ekranla birlikte gelir. Dil
  // cihazda saklandığı için yalnız ilk açılış (ya da şubenin dili değişince ilk yanıt) bir an önceki dilde çizilir
  const info = useQuery({
    queryKey: ['login-info'],
    queryFn: () =>
      get<LoginInfo>('/auth/users').then((r) => {
        subeDiliniKur(r.dil);
        return r;
      }),
    retry: 2,
    // "Kasa sunucusuna ulaşılamıyor" kendiliğinden kalksın: kilit ekranı kasada saatlerce açık durur, odak ya da ağ
    // olayı gelmeyebilir. Hata sürerken 5 sn'de bir yeniden sorulur, yanıt gelince sorgu durur. Yeni kurulan kasada
    // şubenin dili kurulum kodunun yanıtıyla birkaç saniye sonra gelir: o gelene dek de sorulur (yazılan PIN'e dokunmaz)
    refetchInterval: (q) => (q.state.status === 'error' || ilkKurulumSuruyor(q.state.data) ? 5000 : false),
  });

  // Kasa bilgisayarında "kasa programı yanıt vermiyor", başka cihazda "bu cihaz kasaya ulaşamıyor": Wi-Fi'ye yanlış yere baktırmaz
  const hata = info.isError ? ekranHatasi(info.error, dil) : null;

  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 15_000);
    return () => clearInterval(t);
  }, []);

  const submit = async (value: string) => {
    if (value.length < 4 || busy) return;
    setBusy(true);
    setError(null);
    setOkutuldu(false);
    try {
      await login(value);
      navigate('/', { replace: true });
    } catch (e) {
      setError(e);
      setPin('');
    } finally {
      setBusy(false);
    }
  };

  const press = (k: string) => {
    if (busy) return;
    setError(null);
    setOkutuldu(false);
    if (k === 'back') {
      setPin(pin.slice(0, -1));
      return;
    }
    if (k === 'clear') {
      setPin('');
      return;
    }
    if (k === 'ok') {
      void submit(pin);
      return;
    }
    const next = (pin + k).slice(0, 6);
    setPin(next);
    // 6 hane dolunca kendiliğinden girer; 4-5 haneli PIN için "Giriş"e basılır
    if (next.length === 6) void submit(next);
  };

  // Okutulan barkod tuş takımına düşmez; önceki yarım PIN de boşalır: kişi baştan, temiz kutuya yazar
  const barkodOkutuldu = () => {
    setPin('');
    setError(null);
    setOkutuldu(true);
  };

  const today = businessDate(now);
  const users = info.data?.users ?? [];
  const sitesiz = sitesizSayfa();
  const isletme = info.data?.businessName ?? varsayilanIsletmeAdi();
  return (
    // Pano girişi (Keel): zeminde solda ters kart (mürekkep zemin; logo, işletme, iri saat, tarih ve ekip),
    // sağda beyaz PIN kartı. Telefonda marka ve saat şerit olarak kartın üstünde. Zemin belirteçten gelir: ray beyaz
    // olunca bu kartın yazıları görünmez kalmıştı (22 Kas 2026)
    <div className={cn('flex min-h-full items-center justify-center bg-bg p-3 sm:p-6 lg:p-10', sitesiz && 'd-giris')}>
      <div className="grid w-full max-w-5xl items-stretch gap-3 lg:min-h-[580px] lg:grid-cols-[1fr_minmax(380px,430px)] lg:gap-5">
        <section className="relative isolate flex items-center justify-between gap-4 overflow-hidden rounded-[var(--r-card)] k-inverse px-4 py-3.5 shadow-[var(--shadow-lift)] [--band-muted:var(--k-inv-mute)] [--band-text:var(--k-on-select)] sm:px-5 lg:h-full lg:flex-col lg:items-stretch lg:justify-between lg:rounded-[var(--r-stage)] lg:p-9">
          {/* Süs: sağ üstte yumuşak turuncu ışıltı ve ince halkalar (Keel'in koyu kartındaki derinlik); yazının altında kalır */}
          <div aria-hidden="true" className="pointer-events-none absolute -right-28 -top-28 -z-10 size-[380px] rounded-full [background:radial-gradient(closest-side,color-mix(in_oklab,var(--k-accent)_30%,transparent),transparent)]" />
          <div aria-hidden="true" className="pointer-events-none absolute -bottom-40 -left-24 -z-10 hidden size-[420px] rounded-full border border-[color-mix(in_oklab,var(--k-on-select)_8%,transparent)] lg:block" />
          <div aria-hidden="true" className="pointer-events-none absolute -bottom-56 -left-40 -z-10 hidden size-[560px] rounded-full border border-[color-mix(in_oklab,var(--k-on-select)_5%,transparent)] lg:block" />
          <div className="flex items-center gap-3">
            {/* Siteye bağlı kasada işletmenin L'Af karosu; sitesiz kasada (mağaza) AsilPOS karosu (M-K3) */}
            {sitesizSayfa() ? <AsilPosKaro className="shadow-[inset_0_0_0_1px_rgb(255_255_255/0.14)]" /> : <LafTile className="shadow-[inset_0_0_0_1px_rgb(255_255_255/0.14)]" />}
            <span className="min-w-0">
              {isletme && <span className="block truncate font-headline text-lg font-bold tracking-[-0.025em]">{isletme}</span>}
              <span className="block text-xs text-[var(--band-muted)]">{t('giris.urun')}</span>
            </span>
          </div>
          <div className="shrink-0 text-right lg:text-left">
            <div className="mb-3 hidden text-[15px] font-medium text-[var(--band-muted)] lg:block">{greeting(now, t, dil)}</div>
            <div className="tabular font-headline text-3xl font-light leading-none tracking-[-0.04em] lg:text-[112px]">
              {fmtTime(now).slice(0, 2)}
              <span className="text-[var(--band-muted)]">:</span>
              {fmtTime(now).slice(3)}
            </div>
            <div className="mt-1 hidden text-sm text-[var(--band-muted)] sm:block lg:mt-4 lg:text-base">{uzunTarih(today, dil)}</div>
          </div>
          {!!users.length && (
            // Ekip bir liste: düğme gibi kapsül değil (dokunmatik kasada adına dokunan bir şey olacağını sanmasın)
            <div className="hidden lg:block">
              <div className="mb-3 text-[13px] font-medium text-[var(--band-muted)]">{t('giris.ekip')}</div>
              <ul className="flex flex-wrap gap-x-5 gap-y-2.5">
                {users.map((u) => (
                  <li key={u.id} className="inline-flex items-center gap-2 text-sm font-medium text-[var(--band-text)]">
                    {/* Kitin avatarı (kabuk, yönetim ve personel ekranlarıyla aynı); gecede açık halka */}
                    <Avatar name={u.name} color={u.color} className="size-7 text-[11px] ring-white/25 dark:ring-white/25" />
                    {u.name}
                  </li>
                ))}
              </ul>
            </div>
          )}
        </section>

        <section className="flex flex-col justify-center rounded-[var(--r-card)] border border-transparent bg-surface p-5 text-ink shadow-[var(--shadow-leaf)] sm:p-7 lg:rounded-[var(--r-stage)] dark:border-[var(--admin-border)]">
          {/* Tuş takımı PIN tuşu ölçüsünde kalır: dikey tablette kart geniş, tuşlar 640 px'e yayılmaz */}
          <div className="mx-auto flex w-full max-w-[400px] flex-col">
            {info.isError && (
              // PIN yazılmadan önce söylenir: yoğun sabahta aynı PIN'i defalarca denemesin
              <Notice
                tone="danger"
                role="alert"
                className="mb-4"
                action={
                  <Button size="sm" loading={info.isFetching} onClick={() => void info.refetch()}>
                    {t('giris.yenidenDene')}
                  </Button>
                }
              >
                {hata?.uyari ? hata.metin : t('giris.sunucuYok')}
                {hata?.uyari && <KodSatiri uyari={hata.uyari} />}
              </Notice>
            )}
            {/* Başlığın sağında dil seçimi (TR | EN): yalnız bu cihazın giriş ekranı; giren kişi kendi dilini görür */}
            <div className="mb-5 flex items-start justify-between gap-3">
              <div className="min-w-0">
                <h1 className="font-headline text-2xl font-bold tracking-[-0.035em] sm:text-[28px]">{t('giris.hosgeldiniz')}</h1>
                <p className="mt-1 text-[13px] text-muted">{t('giris.pinGirin')}</p>
              </div>
              {/* Odak bırakılır: fareyle seçilen dil düğmesi odakta kalırsa klavyeyle yazılan PIN'in Enter'ı girişe değil
                  düğmeye basar (useNumpadKeys odaktaki başka düğmenin Enter'ını bırakır; örnek PIN çipleriyle aynı) */}
              <DilSecimi className="shrink-0" odakBirak />
            </div>
            <PinDots filled={pin.length} className="mb-2 justify-start gap-3.5 [&>span]:size-3.5" />
            <div role="alert" className="mb-3 min-h-5 text-balance text-[13px] font-medium text-[var(--admin-danger-ink)]">
              {error != null ? errorMessage(error) : okutuldu && <span className="text-warning-ink">{t('giris.okutma')}</span>}
            </div>
            <PinKorumasi etkin={info.data?.okuyucu === true} onOkutma={barkodOkutuldu} />
            {/* Ortak tuş takımı; fiziksel klavye de girer (rakam, Backspace, Delete, Enter) */}
            <Numpad size="lg" keyboard onKey={press} confirm={{ label: t('giris.giris'), disabled: pin.length < 4 || busy, onPress: () => press('ok') }} />
            {info.data?.demoPins && (
              // Deneme modu: örnek PIN'e dokunmak o kişiyle oturum açar
              <Notice tone="warn" className="mt-4" title={t('giris.demoBaslik')}>
                {/* Gövde ikonun altından başlar (kitin ikon payı 16 + 12 px): telefonda örnek PIN'ler iki satıra sığar */}
                <div className="-ml-7">
                  <div className="mt-2 flex flex-wrap gap-1.5">
                    {info.data.demoPins.map((d) => (
                      <button
                        key={d.name}
                        type="button"
                        onClick={(e) => {
                          // Giriş hatalı dönerse sayfa açık kalır: çip odakta kalırsa klavyeyle yazılan PIN'in Enter'ı
                          // çipe basar, çipin PIN'i yeniden gider. Odak bırakılır
                          e.currentTarget.blur();
                          void submit(d.pin);
                        }}
                        className="inline-flex min-h-8 items-center gap-1 rounded-full bg-surface px-3 text-xs font-medium text-ink ring-1 ring-inset ring-warning-line transition-[box-shadow,background-color] duration-150 hover:ring-[var(--admin-warning)] active:bg-press pointer-coarse:min-h-11"
                      >
                        {d.name} <b className="tabular font-semibold">{d.pin}</b>
                      </button>
                    ))}
                  </div>
                  <p className="mt-2 text-xs">{t('giris.demoNot')}</p>
                </div>
              </Notice>
            )}
          </div>
        </section>
      </div>
      {/* Sitesiz kasada müşteri ekranındaki köşe imzası girişte de; siteye bağlı kasanın girişi değişmez */}
      {sitesiz && <KoseImzasi />}
    </div>
  );
}
