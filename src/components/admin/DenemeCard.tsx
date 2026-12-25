import { useEk, useProfil } from '@/lib/profilKapisi';
import type { SubeProfili } from '@shared/profil';
import { kapiAcik, rolAnahtari } from '@shared/profil-ekranlari';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Check, FlaskConical, KeyRound, Rocket } from 'lucide-react';
import { useEffect, useState } from 'react';
import { type AcilisDurumDTO, type IlkPersonelOzetiDTO, type IlkPersonelRolu } from '@shared/acilis';
import type { DayRangeDTO, DenemeStatusDTO } from '@shared/types';
import { ACILIS_KEY, type AcikDurum, AdimFooter, adimBasligi, GirisAdimi, type Kimlik, SubeAdimi, useAcilis } from './AcilisAdimlari';
import { Button } from '@/components/ui/Button';
import { Field, Toggle } from '@/components/ui/Field';
import { PasswordInput } from '@/components/ui/PasswordInput';
import { Modal } from '@/components/ui/Modal';
import { Notice } from '@/components/ui/misc';
import { ApiError, errorMessage, get, post } from '@/lib/api';
import { useBoot } from '@/lib/boot';
import { type Dil, type DilAnahtari, parcala, useDilDegeri, useT } from '@/lib/dil';
import { bitirilemez, silinecekSatirlari } from '@/lib/deneme-silinecek';
import { sayi } from '@/lib/rapor-bicim';
import { sunucuMetni } from '@/lib/sunucu-metni';
import { toast } from '@/lib/toast';
import { StokluKutular, TemizSatiri, useStokluBitirme } from './StokluBitir';
import { type StokSonucu, stokSonucunuGoster } from './StokSonucu';
import { Badge, Card } from './ui';

const digits = (v: string) => v.replace(/\D/g, '').slice(0, 6);
const dayMonth = new Intl.DateTimeFormat('tr-TR', { timeZone: 'UTC', day: 'numeric', month: 'long' });
const dayMonthEn = new Intl.DateTimeFormat('en-GB', { timeZone: 'UTC', day: 'numeric', month: 'long' });
const fmtDay = (date: string, dil: Dil) => (dil === 'en' ? dayMonthEn : dayMonth).format(new Date(`${date}T12:00:00Z`));
type Ceviri = (k: DilAnahtari, d?: Record<string, string | number>) => string;
/** "3 gün (14 Kasım – 16 Kasım)"; İngilizcede "3 days (14 November – 16 November)" (KS34) */
const rangeText = (r: DayRangeDTO, t: Ceviri, dil: Dil) =>
  t(r.days === 1 ? 'deneme.gunSayisiBir' : 'deneme.gunSayisi', { sayi: sayi(r.days, dil) }) + (r.from && r.to ? (r.from === r.to ? ` (${fmtDay(r.from, dil)})` : ` (${fmtDay(r.from, dil)} – ${fmtDay(r.to, dil)})`) : '');
/** İlk personelin rolü ("Patron", "Müdür", "Barista"; shared/acilis.ts ILK_PERSONEL_ETIKETI) sözlükten */
const rolAdi = (t: Ceviri, rol: IlkPersonelRolu, profil: SubeProfili | null) => t(rol === 'kasiyer' && !kapiAcik('mutfak', profil) ? rolAnahtari(rol, profil) : `deneme.rol.${rol}`);

/**
 * Yönetim › Ayarlar ve yedek › Deneme modu (yalnız patron). Yeni kurulum deneme modunda açılır: satışlar eğitimdir.
 * "Denemeyi bitir, gerçek kullanıma başla" önce yedek alır, deneme hareketlerini siler, kurulumu bırakır, örnek
 * PIN'leri kapatır (server/services/deneme.ts). Gerçek kullanım başladıysa (`liveSince`) kart çizilmez. Deneme kapanmış
 * ama geçiş yarım kalmışsa (gerçek gün var) kart "Geçişi tamamla"yı gösterir: deneme günleri silinir, gerçek günler kalır
 * (bugünden önceki gerçek görünen günler isteğe bağlı silinir).
 */
export function DenemeCard() {
  const t = useT();
  const dil = useDilDegeri();
  const n = (v: number) => sayi(v, dil);
  const status = useQuery({ queryKey: ['admin', 'deneme'], queryFn: () => get<DenemeStatusDTO>('/admin/deneme') });
  const [open, setOpen] = useState(false);
  // İlk personelin sonucu pencerede (kim yeni PIN'iyle girer, kim atlandı): gerçek kullanım başlayınca kart kalkar ama
  // pencere Tamam'a basılana dek durur. Pencere bu yüzden kartların dışında, hep aynı yerde çizilir
  const [bitti, setBitti] = useState(false);
  // Açılış verisi kartın çizileceğini önceden söyler (deneme ya da yarım geçiş): yüklenirken yeri ayrılır, kart sonradan
  // gelip sayfayı aşağı itmez (Ayarlar'da kayma)
  const boot = useBoot();
  const profil = useProfil();
  const expected = boot.integrations.deneme || boot.integrations.goLivePending;
  const d = status.data;
  if (!d && expected && status.isPending) return <div aria-hidden="true" className="skeleton h-[26rem] rounded-[var(--r-card)] sm:h-[22rem]" />;
  if (!d || (d.liveSince != null && !bitti)) return null;
  const c = d.counts;
  const kapali = bitirilemez(d, profil);
  const gunAcik = gunBekler(d, kapali);
  const close = () => {
    setOpen(false);
    setBitti(false);
  };
  return (
    <>
      {d.liveSince != null ? null : d.finalizeOnly ? (
        <FinalizeCard status={d} onOpen={() => setOpen(true)} />
      ) : (
        <Card
          title={
            <span className="inline-flex flex-wrap items-center gap-2">
              {`${t('ayarlar.deneme.baslik')} `}<Badge tone="info">{t('ayarlar.deneme.acik')}</Badge>
            </span>
          }
          subtitle={kapiAcik('masa', profil) ? t('ayarlar.deneme.altBaslikKafe') : t('ayarlar.deneme.altBaslik')}
        >
          <div className="grid gap-3 text-sm">
            <p className="text-ink-2">
              {parcala(t(kapali ? 'ayarlar.deneme.notKorunan' : d.stokKorunur ? 'ayarlar.deneme.notStoklu' : kapiAcik('masa', profil) ? 'ayarlar.deneme.not' : 'ayarlar.deneme.notMagaza'), {
                yazarkasa: kapiAcik('yazarkasa', profil) ? t('ayarlar.deneme.yazarkasa') : '',
                kurulum: kapiAcik('masa', profil) ? t('ayarlar.deneme.kurulumMasa') : t('ayarlar.deneme.kurulum'),
              })}
            </p>
            <p className="tabular text-[13px] text-muted">
              {parcala(t(kapiAcik('masa', profil) ? 'ayarlar.deneme.sayac' : 'ayarlar.deneme.sayacMagaza'), { adisyon: n(c.orders), odeme: n(c.payments), gun: n(c.days) })}
            </p>
            <StokUyarisi status={d} kapali={kapali} />
            {gunAcik && (
              <Notice tone="warn" title={t('ayarlar.deneme.gunAcik')}>
                {t('ayarlar.deneme.gunAcikNot')}
              </Notice>
            )}
            <div>
              {/* Telefonda etiket kartın eninden uzun: alt satıra iner, düğme karttan taşmaz */}
              <Button variant="primary" wrap className="max-w-full" icon={<Rocket className="size-4" />} disabled={gunAcik} onClick={() => setOpen(true)}>
                {t('ayarlar.deneme.bitir')}
              </Button>
            </div>
          </div>
        </Card>
      )}
      {open && <FinishDialog status={d} onClose={close} onBitti={() => setBitti(true)} />}
    </>
  );
}

/** Gün açıkken önce gün sonu istenir; bitirme başka nedenle zaten kapalıysa istenmez, pencere açılıp nedeni söyler */
const gunBekler = (d: DenemeStatusDTO, kapali: boolean) => d.dayOpen && !kapali && !d.stokEngel;

/** Kartlardaki uyarı: kasanın sunucusu stoğu koruyan yolu bilmiyor (`kapali`) ya da yolun şimdi bir engeli var */
function StokUyarisi({ status, kapali }: { status: DenemeStatusDTO; kapali: boolean }) {
  const t = useT();
  if (kapali) return <StokKorunuyor />;
  return status.stokEngel ? (
    <Notice tone="warn" title={t('deneme.stoklu.simdiOlmaz')}>
      {t(`hata.${status.stokEngel}`)}
    </Notice>
  ) : null;
}

/** Sayfa yeni, kasanın sunucusu eski: stoğu koruyan yol yok, bitirme düğmesi de yok. İki kartta ve pencerede aynı söz */
function StokKorunuyor() {
  const t = useT();
  return (
    <Notice tone="warn" title={t('deneme.stokKorunuyor')}>
      {t('hata.stok_korunuyor')}
    </Notice>
  );
}

/**
 * Yarım kalmış geçiş (deneme kapanmış, gerçek gün var, `liveSince` yok): örnek PIN'li hesaplar hâlâ açık olabilir.
 * "Geçişi tamamla" deneme günlerini siler; gerçek günler kalır (pencerede seçenek), mağazanın stoğu ve sayımları da kalır.
 * Kasanın sunucusu stoğu koruyan yolu bilmiyorsa kart gün açmadan bitirmeye çağırmaz, nedeni yazar
 */
function FinalizeCard({ status, onOpen }: { status: DenemeStatusDTO; onOpen: () => void }) {
  const t = useT();
  const kapali = bitirilemez(status, useProfil());
  const gunAcik = gunBekler(status, kapali);
  return (
    <Card title={t('ayarlar.deneme.gecisBaslik')} subtitle={kapali ? undefined : t('ayarlar.deneme.gecisAltBaslik')}>
      <div className="grid gap-3 text-sm">
        {!kapali && (
          <p className="text-ink-2">
            {t('ayarlar.deneme.gecisNot')}
            {status.stokKorunur && ` ${t('ayarlar.deneme.gecisStoklu')}`}
          </p>
        )}
        <StokUyarisi status={status} kapali={kapali} />
        {status.samplePinUsers.length > 0 && (
          <Notice tone="warn" title={t('ayarlar.deneme.ornekPin')}>
            {status.samplePinUsers.map((u) => u.name).join(', ')}
          </Notice>
        )}
        {gunAcik && (
          <Notice tone="warn" title={t('ayarlar.deneme.gunAcik')}>
            {t('ayarlar.deneme.gecisGunAcikNot')}
          </Notice>
        )}
        <div>
          <Button variant="primary" icon={<Rocket className="size-4" />} disabled={gunAcik} onClick={onOpen}>
            {t('ayarlar.deneme.gecisTamamla')}
          </Button>
        </div>
      </div>
    </Card>
  );
}

/**
 * Üstteki "Deneme modu" şeridinin "Denemeyi bitir" düğmesi (yalnız patron; AppShell tembel yükler): durumu sorar,
 * bitirilebiliyorsa (ya da bitirme şimdi kapalıysa, nedeniyle) kartla aynı pencereyi açar. Açık gün ya da deneme dışı kapanmış gün varsa ne yapılacağını söyler
 */
export function DenemeFinishLauncher({ onClose }: { onClose: () => void }) {
  const t = useT();
  const status = useQuery({ queryKey: ['admin', 'deneme'], queryFn: () => get<DenemeStatusDTO>('/admin/deneme') });
  const d = status.data;
  const profil = useProfil();
  // Denemeyi bu pencere bitirdi ve ilk personelin sonucunu gösteriyor: durum yenilenince ("gerçek kullanım başlamış")
  // pencere uyarıyla kapanmaz, Tamam'a basılana dek durur
  const [bitti, setBitti] = useState(false);
  // Şerit iki durumda da bu pencereyi açar: deneme sürüyorsa "denemeyi bitirin", deneme kapanmış ama geçiş yarımsa
  // "geçişi tamamlayın" (kartlardaki uyarıyla aynı söz; e2e/flows.mjs deneme şeridinin metnini bekler)
  const dayOpenText = d?.deneme ? t('ayarlar.deneme.gunAcikNot') : t('ayarlar.deneme.gecisGunAcikNot');
  const blocked = !d || bitti ? null : d.liveSince != null ? t('deneme.zatenBasladi') : gunBekler(d, bitirilemez(d, profil)) ? dayOpenText : null;
  useEffect(() => {
    if (status.isError) {
      toast.err(errorMessage(status.error));
      onClose();
    } else if (blocked) {
      toast.warn(blocked);
      onClose();
    }
  }, [status.isError, status.error, blocked, onClose]);
  return d && !blocked ? <FinishDialog status={d} onClose={onClose} onBitti={() => setBitti(true)} /> : null;
}

/**
 * "Denemeyi bitir" penceresi. Yeni kasada (kapı açık; docs/03-ENTEGRASYON.md §4d) önce asıl yöneticinin ladmin girişi
 * (1) ve şube (2), sonra bugünkü PIN ve açılış adımı (3; başlıkta şubenin adı). Kapı kapalıysa (canlı kasa, eski panel,
 * yarım geçiş) pencere bugünkü gibi yalnız 3. adımdır. Tek pencere: adım değişince başlık ve alt şerit değişir. Mağazanın
 * stoğu korunuyorsa 3. adım kalacak ve silinecek sayıları gösterir (StokluBitir.tsx). Kasanın sunucusu o yolu bilmiyorsa
 * (`stokKorunur` yok) hiçbir adım yoktur: pencere nedeni gösterir, yalnız kapanır.
 *
 * İlk personel işlendiyse pencere bitince sonucu gösterir. Sonuç pencerenin kendisinde durur ve çağırana haber verilir
 * (`onBitti`): gerçek kullanım başlayınca durum yenilenir, kart ve şerit kalkar; pencereyi açan onu Tamam'a dek tutar
 */
function FinishDialog({ status, onClose, onBitti }: { status: DenemeStatusDTO; onClose: () => void; onBitti: () => void }) {
  const t = useT();
  const qc = useQueryClient();
  // ladmin'den gelen ilk personel: bitince sonuç pencerede (işlenen ve atlanan kişiler)
  const [sonuc, setSonuc] = useState<IlkPersonelOzetiDTO | null>(null);
  // Yarım geçişte (gerçek gün var) kapı hep kapalı: sorulmaz, pencere bugünkü gibi. Sonuç gösterilirken de sorulmaz
  const kapali = bitirilemez(status, useProfil());
  const korunuyor = !sonuc && kapali;
  const acilis = useAcilis(!status.finalizeOnly && !sonuc && !korunuyor);
  const [footerEl, setFooterEl] = useState<HTMLDivElement | null>(null);
  const [kimlik, setKimlik] = useState<Kimlik>({ eposta: '', parola: '' });
  const [girise, setGirise] = useState<{ ikiAdim: boolean } | null>(null);
  const [busy, setBusy] = useState(false);
  // 3. adımın alt yazısı adımın içinden (silinecek gün seçimi)
  const [pinBaslik, setPinBaslik] = useState<{ subtitle: string } | null>(null);
  const set = (n: AcilisDurumDTO) => {
    setGirise(null);
    qc.setQueryData(ACILIS_KEY, n);
    // Bağlanınca ilk personel ve PIN zorunluluğu değişir
    if (n.gerekli && n.adim === 'hazir') void qc.invalidateQueries({ queryKey: ['admin', 'deneme'] });
  };
  const yukleniyor = !status.finalizeOnly && acilis.isPending;
  const acik = !status.finalizeOnly && acilis.data?.gerekli ? acilis.data : null;
  const adim = yukleniyor ? 'yukleniyor' : acik && (girise || acik.adim === 'giris') ? 'giris' : acik?.adim === 'sube' ? 'sube' : 'pin';
  const pinBasligi = status.finalizeOnly ? t('deneme.baslik.gecis') : acik?.adim === 'hazir' && acik.sube ? t('deneme.baslik.baslaSube', { sube: acik.sube.ad }) : t('deneme.baslik.basla');
  const baslik = sonuc
    ? { title: t('deneme.basladi'), subtitle: t('deneme.ilkPersonel') }
    : adim === 'giris' || adim === 'sube'
      ? adimBasligi({ ...acik!, adim }, 3, t)
      : adim === 'yukleniyor'
        ? { title: t('deneme.baslik.basla'), subtitle: t('deneme.durumSoruluyor') }
        : { title: pinBasligi, subtitle: pinBaslik?.subtitle ?? t('deneme.geriAlinmaz') };
  if (korunuyor) {
    return (
      <Modal
        open
        onClose={onClose}
        title={status.finalizeOnly ? t('deneme.baslik.gecis') : t('deneme.baslik.basla')}
        subtitle={t('deneme.stokKorunuyorAlt')}
        footer={
          <div className="flex justify-end">
            <Button variant="secondary" onClick={onClose}>
              {t('ui.kapat')}
            </Button>
          </div>
        }
      >
        <div className="px-5 py-4 text-sm sm:px-6">
          <StokKorunuyor />
        </div>
      </Modal>
    );
  }
  return (
    <Modal open persistent onClose={() => !busy && onClose()} title={baslik.title} subtitle={baslik.subtitle} footer={<div ref={setFooterEl} />}>
      {/* Şimdi bitirilemiyorsa giriş ve şube adımından önce söylenir: boşuna giriş yapılmaz */}
      {status.stokEngel && (adim === 'giris' || adim === 'sube') && !sonuc && (
        <div className="px-5 pt-4 text-sm sm:px-6">
          <StokUyarisi status={status} kapali={false} />
        </div>
      )}
      {sonuc ? (
        <IlkPersonelSonucu sonuc={sonuc} footerEl={footerEl} onClose={onClose} />
      ) : adim === 'yukleniyor' ? (
        <div className="grid gap-3 px-5 py-4 sm:px-6" aria-busy="true">
          <div className="skeleton h-5 w-2/3 rounded-md" />
          <div className="skeleton h-11 rounded-[var(--r-control)]" />
          <div className="skeleton h-11 rounded-[var(--r-control)]" />
        </div>
      ) : adim === 'giris' ? (
        <GirisAdimi key={girise?.ikiAdim ? 'kod' : 'giris'} durum={acik!} kimlik={kimlik} setKimlik={setKimlik} onDurum={set} onClose={onClose} footerEl={footerEl} ikiAdimBaslangic={girise?.ikiAdim} />
      ) : adim === 'sube' ? (
        <SubeAdimi durum={acik!} kimlik={kimlik} onDurum={set} onGiris={(ikiAdim) => setGirise({ ikiAdim })} onClose={onClose} footerEl={footerEl} />
      ) : (
        <PinAdimi
          status={status}
          acik={acik}
          onClose={onClose}
          footerEl={footerEl}
          onBusy={setBusy}
          onBaslik={setPinBaslik}
          onSonuc={(s) => {
            setSonuc(s);
            onBitti();
          }}
          onBagla={() => setGirise({ ikiAdim: false })}
          onLadminGerekli={() => void qc.invalidateQueries({ queryKey: ACILIS_KEY })}
        />
      )}
    </Modal>
  );
}

/** Adım 3 (kapı kapalıyken tek adım): bugünkü PIN ve açılış; bağlanan şube, ilk personel ve sonraya bırakılmış doğrulama */
function PinAdimi({
  status,
  acik,
  onClose,
  footerEl,
  onBusy,
  onBaslik,
  onSonuc,
  onBagla,
  onLadminGerekli,
}: {
  status: DenemeStatusDTO;
  acik: AcikDurum | null;
  onClose: () => void;
  footerEl: HTMLElement | null;
  onBusy: (b: boolean) => void;
  onBaslik: (b: { subtitle: string }) => void;
  /** İlk personel işlendi: sonuç pencerede gösterilir (pencere kapanmaz) */
  onSonuc: (s: IlkPersonelOzetiDTO) => void;
  onBagla: () => void;
  onLadminGerekli: () => void;
}) {
  const t = useT();
  const dil = useDilDegeri();
  const qc = useQueryClient();
  const n = (v: number) => sayi(v, dil);
  // Mağaza ve yurt dışı şubede masa planı, istasyon ve QR yok (KP-12): kalacaklar listesi onları saymaz
  const profil = useProfil();
  const [pin, setPin] = useState('');
  const [newPin, setNewPin] = useState('');
  const [newPin2, setNewPin2] = useState('');
  const [busy, setBusyState] = useState(false);
  const setBusy = (b: boolean) => {
    setBusyState(b);
    onBusy(b);
  };
  const [tried, setTried] = useState(false);
  const ilk = status.ilkPersonel ?? (acik?.adim === 'hazir' ? acik.ilkPersonel : undefined) ?? null;
  // Mağazada iki listede de görünen kişi (yeni PIN'iyle girecek) "örnek PIN'i kapanır" listesinde sayılmaz: hesabı sürer
  const magaza = useEk('magazaSatis');
  const kapananlar = magaza && ilk ? status.samplePinUsers.filter((u) => !ilk.some((k) => k.ad === u.name)) : status.samplePinUsers;
  const patronGelir = !!ilk?.some((k) => k.rol === 'patron');
  // Bekleyen patron PIN'i geçer; patron isterse kendi yeni PIN'ini yazar (o geçer)
  const [kendiPin, setKendiPin] = useState(false);
  const early = status.finalizeOnly ? status.earlyRealDays : null;
  // Gerçek görünen günleri silmek bilinçli bir seçim: varsayılan işaretsiz (dün kapanmış ilk gerçek gün ertesi sabah silinmesin)
  const [purgeReal, setPurgeReal] = useState(false);
  const stoklu = !!status.stokKorunur;
  const s = useStokluBitirme(stoklu, !!early && purgeReal);
  const c = status.counts;
  const finalize = status.finalizeOnly;
  const trial = status.trialDays;
  const gone: DayRangeDTO | null = !finalize
    ? null
    : purgeReal && early
      ? { days: trial.days + early.days, from: [trial.from, early.from].filter(Boolean).sort()[0] ?? null, to: [trial.to, early.to].filter(Boolean).sort().at(-1) ?? null }
      : trial;
  const needNew = status.mustChangeOwnPin;
  const showNew = needNew || kendiPin;
  const newError = !showNew || (!needNew && !newPin) ? null : !/^\d{4,6}$/.test(newPin) ? t('deneme.pin.bicim') : newPin === pin ? t('deneme.pin.ayni') : null;
  const repeatError = newPin && newPin2 !== newPin ? t('deneme.pin.eslesmiyor') : null;
  const pinError = /^\d{4,6}$/.test(pin) ? null : t('deneme.pin.simdiki');

  const submit = async () => {
    setTried(true);
    if (stoklu && s.eksik === 'liste') toast.warn(t('hata.liste_gorulmedi'));
    if (pinError || newError || repeatError || (stoklu && (s.eksik || !s.hazir))) return;
    const { yol, govde } = stoklu ? s.istek() : { yol: '/admin/deneme/bitir', govde: finalize && early && purgeReal ? { purgeReal: true } : {} };
    setBusy(true);
    try {
      const r = await post<{ already: boolean; finalized?: boolean; purged?: { days: number }; backup: string | null; closedUsers: string[]; ilkPersonel?: IlkPersonelOzetiDTO; stok?: StokSonucu }>(yol, {
        pin,
        ...(showNew && newPin ? { newPin } : {}),
        ...govde,
      });
      const done = r.finalized ? (r.purged?.days ? t('deneme.bitti.gecisSilindi', { sayi: n(r.purged.days) }) : t('deneme.bitti.gecis')) : t('deneme.basladi');
      const bildir = () => {
        if (r.already) toast.info(t('deneme.bitti.zaten'));
        else toast.ok(r.closedUsers.length ? t('deneme.bitti.kapatildi', { sonuc: done, kisiler: r.closedUsers.join(', ') }) : done);
      };
      if (!r.stok) bildir();
      // İlk personel işlendiyse pencere kim geçti, kim atlandı söyler; yoksa bugünkü gibi kapanır
      if (r.ilkPersonel) onSonuc(r.ilkPersonel);
      else onClose();
      // Bitmiş denemenin önizlemesi yeniden sorulmaz (pencere kapanırken sunucu reddederdi)
      void qc.invalidateQueries({ predicate: (q) => !(q.queryKey[0] === 'admin' && q.queryKey[1] === 'deneme' && q.queryKey.length > 2) });
      // Bildirim pencereden sonra: telefonda ürün adlarının üstüne gelmesin
      if (r.stok) void stokSonucunuGoster(t, t('deneme.stoklu.sonuc'), r.stok).then(bildir);
    } catch (e) {
      // Sayılar arada değişti: pencere yenilerini kendisi getirir
      toast.err(stoklu && e instanceof ApiError && e.code === 'sayilar_degisti' ? t('deneme.stoklu.yenilendi') : errorMessage(e));
      // Reddin nedeni sayılardadır ya da yanıt yolda kaybolmuştur: durum ve önizleme yeniden sorulur
      if (stoklu || (e instanceof ApiError && e.code === 'sayfa_eski')) void qc.invalidateQueries({ queryKey: ['admin', 'deneme'] });
      // Kasa arada ladmin istedi (yeni kasa): pencere giriş adımına döner
      if (e instanceof ApiError && e.code === 'ladmin_gerekli') onLadminGerekli();
    } finally {
      setBusy(false);
    }
  };

  const restarting = acik?.adim === 'hazir' && acik.yenidenBasliyor;
  const altYazi = `${acik?.adim === 'hazir' ? t('deneme.adim3') : ''}${finalize && gone && gone.days === 0 ? t('deneme.hicbirSilinmez') : t('deneme.geriAlinmaz')}`;
  useEffect(() => {
    onBaslik({ subtitle: altYazi });
  }, [altYazi, onBaslik]);
  const ayricaSatirlari = (
    <>
      <li>{t('deneme.ayrica.yedek')}</li>
      {status.okcProvider === 'simulator' && <li>{t('deneme.ayrica.simulator')}</li>}
      {!finalize && <li>{t('deneme.ayrica.gercek')}</li>}
      {kapananlar.length > 0 && (
        <li>{parcala(t('deneme.ornekPinKapanir'), { kisiler: <b className="font-semibold text-ink">{kapananlar.map((u) => u.name).join(', ')}</b> })}</li>
      )}
    </>
  );
  // Yol değişince PIN'ler yeniden yazılır: bir yol için yazılan PIN öbürünü onaylamaz
  const temizSecim = {
    ...s,
    setTemiz: (v: boolean) => {
      for (const sil of [setPin, setNewPin, setNewPin2]) sil('');
      setTried(false);
      s.setTemiz(v);
    },
  };
  // Stoğu korunan mağazada PIN ancak sayılar gelince sorulur
  const pinSorulur = !stoklu || s.hazir;
  return (
    <>
      <AdimFooter el={footerEl}>
        <div className="flex flex-wrap justify-end gap-2">
          <Button variant="secondary" disabled={busy} onClick={onClose}>
            {t('ui.vazgec')}
          </Button>
          {/* Stoğu korunan mağazada sayılar görünmeden düğme yok */}
          {(!stoklu || s.hazir) && (
            <Button variant="danger" wrap={stoklu} loading={busy} disabled={restarting} icon={<Rocket className="size-4" />} onClick={() => void submit()}>
              {stoklu && s.temiz ? t('deneme.temiz.bitir') : finalize ? t('ayarlar.deneme.gecisTamamla') : stoklu ? t('deneme.stoklu.bitir') : t('deneme.bitir')}
            </Button>
          )}
        </div>
      </AdimFooter>
      <div className="grid gap-4 px-5 py-4 text-sm sm:px-6">
        {acik?.adim === 'hazir' && acik.sube && (
          <Notice tone="success" icon={<Check />} title={t('deneme.subeBaglandi', { sube: acik.sube.ad })}>
            {acik.kisi ? t('deneme.baglandiKisi', { kisi: acik.kisi }) : t('deneme.baglandi')}
          </Notice>
        )}
        {restarting && (
          <Notice tone="info" role="status" title={t('deneme.yenidenBasliyor')}>
            {t('deneme.yenidenBasliyorNot')}
          </Notice>
        )}
        {acik?.adim === 'bekliyor' && (
          <Notice
            tone="warn"
            title={t('deneme.dogrulamaBekliyor')}
            action={
              <Button size="sm" variant="soft" onClick={onBagla}>
                {t('deneme.simdiBagla')}
              </Button>
            }
          >
            {t('deneme.sonrayaBirakildi')}
          </Notice>
        )}
        {ilk && ilk.length > 0 && (
          <section>
            <h3 className="font-semibold">{t('deneme.ilkPersonel')}</h3>
            <ul className="mt-1.5 list-disc space-y-0.5 pl-5 text-ink-2">
              {ilk.map((k) => (
                <li key={k.rol}>
                  {rolAdi(t, k.rol, profil)}: <b className="font-semibold text-ink">{k.ad}</b>
                </li>
              ))}
            </ul>
            <p className="mt-1.5 text-[13px] text-muted">{t('deneme.ilkPersonelNot')}</p>
          </section>
        )}
        {acik?.adim === 'hazir' && acik.ilkPersonelAtlanan && acik.ilkPersonelAtlanan.length > 0 && (
          <Notice tone="warn" title={t('deneme.inmeyenler')}>
            {t('deneme.inmeyenlerNot', { liste: acik.ilkPersonelAtlanan.map((a) => `${rolAdi(t, a.rol, profil)} (${a.ad}): ${sunucuMetni(dil, a.neden)}`).join('. ') })}
          </Notice>
        )}
        {finalize ? (
          <>
            <section>
              <h3 className="font-semibold">{t('deneme.silinecekGunler')}</h3>
              <p className="mt-1.5 text-ink-2">
                {gone && gone.days > 0 ? (
                  <>{parcala(t(kapiAcik('masa', profil) ? 'deneme.silinecekGunlerNot' : 'deneme.silinecekGunlerNotMagaza'), { aralik: <b className="tabular font-semibold text-ink">{rangeText(gone, t, dil)}</b> })}</>
                ) : (
                  t('deneme.silinecekYok')
                )}
              </p>
              {trial.days > 0 && <p className="tabular mt-1 text-[13px] text-muted">{t('deneme.denemeGunleri', { aralik: rangeText(trial, t, dil) })}</p>}
            </section>
            {early && (
              <Toggle
                block
                checked={purgeReal}
                onChange={setPurgeReal}
                label={t('deneme.erkenSil')}
                hint={t('deneme.erkenSilIpucu', { aralik: rangeText(early, t, dil) }) + (status.provenRealDays ? t('deneme.erkenSilKanitli', { sayi: n(status.provenRealDays) }) : '')}
              />
            )}
            {stoklu ? (
              <StokluKutular b={s} status={status} ayrica={ayricaSatirlari} />
            ) : (
              <section>
                <h3 className="font-semibold">{t('deneme.kalacaklar')}</h3>
                <p className="mt-1.5 text-ink-2">
                  {t(kapiAcik('masa', profil) ? 'deneme.kalacaklarGecis' : 'deneme.kalacaklarGecisMagaza', { gercek: !early || !purgeReal ? t('deneme.gercekGunler', { sayi: n(status.realDays) }) : '', masa: kapiAcik('masa', profil) ? t('deneme.masaPlani') : '' })}
                </p>
              </section>
            )}
            {!stoklu && kapananlar.length > 0 && (
              <p className="text-ink-2">{parcala(t('deneme.ornekPinKapanir'), { kisiler: <b className="font-semibold text-ink">{kapananlar.map((u) => u.name).join(', ')}</b> })}</p>
            )}
          </>
        ) : stoklu ? (
          <StokluKutular b={s} status={status} ayrica={ayricaSatirlari} />
        ) : (
          <>
            <section>
              <h3 className="font-semibold">{t('deneme.silinecekKayitlar')}</h3>
              <ul className="mt-1.5 list-disc space-y-0.5 pl-5 text-ink-2">
                {silinecekSatirlari(c, profil, dil).map((x) => (
                  <li key={x.anahtar}>{t(x.anahtar, x.degerler)}</li>
                ))}
              </ul>
            </section>
            <section>
              <h3 className="font-semibold">{t('deneme.kalacaklar')}</h3>
              <p className="mt-1.5 text-ink-2">
                {t(kapiAcik('masa', profil) ? 'deneme.kalacaklarDeneme' : 'deneme.kalacaklarDenemeMagaza', { masa: kapiAcik('masa', profil) ? t('deneme.masaPlaniQr') : '', istasyon: kapiAcik('mutfak', profil) ? t('deneme.istasyonlar') : '' })}
              </p>
            </section>
            <section>
              <h3 className="font-semibold">{t('deneme.ayrica')}</h3>
              <ul className="mt-1.5 list-disc space-y-0.5 pl-5 text-ink-2">
                {ayricaSatirlari}
              </ul>
            </section>
          </>
        )}
        {pinSorulur && needNew && (
          <Notice tone="warn" icon={<KeyRound />} title={t('deneme.pin.ornek')}>
            {t('deneme.pin.ornekNot')}
          </Notice>
        )}
        {pinSorulur && !needNew && patronGelir && status.liveSince == null && (
          <Toggle block checked={kendiPin} onChange={setKendiPin} label={t('deneme.pin.kendi')} hint={t('deneme.pin.kendiIpucu')} />
        )}
        {pinSorulur && (
          <div className="grid gap-3 sm:grid-cols-2">
            {showNew && (
              <>
                <Field label={t('deneme.pin.yeni')} hint={t('deneme.pin.hane')} error={(tried || newPin.length >= 4) && newError ? newError : null}>
                  <PasswordInput value={newPin} onChange={(e) => setNewPin(digits(e.target.value))} inputMode="numeric" autoComplete="new-password" wide showLabel={t('deneme.pin.goster')} hideLabel={t('deneme.pin.gizle')} />
                </Field>
                <Field label={t('deneme.pin.tekrar')} error={tried && repeatError ? (newPin2 ? repeatError : t('deneme.pin.tekrarYazin')) : null}>
                  <PasswordInput value={newPin2} onChange={(e) => setNewPin2(digits(e.target.value))} inputMode="numeric" autoComplete="new-password" wide showLabel={t('deneme.pin.goster')} hideLabel={t('deneme.pin.gizle')} />
                </Field>
              </>
            )}
            <Field label={t('deneme.pin.onay')} error={tried && pinError ? pinError : null}>
              <PasswordInput value={pin} onChange={(e) => setPin(digits(e.target.value))} inputMode="numeric" autoComplete="off" wide showLabel={t('deneme.pin.goster')} hideLabel={t('deneme.pin.gizle')} />
            </Field>
          </div>
        )}
        <p className="flex items-start gap-2 text-[13px] text-muted">
          <FlaskConical aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
          {t(stoklu && !s.temiz ? 'deneme.stoklu.yedekteKalir' : 'deneme.yedekteKalir')}
        </p>
        {status.stokSilinebilir && !finalize && <TemizSatiri b={temizSecim} tried={tried} disabled={busy} />}
      </div>
    </>
  );
}

/** Bitince ilk personelin sonucu: kim yeni PIN'iyle girer, kim atlandı (nedeniyle; PIN yok) */
function IlkPersonelSonucu({ sonuc, footerEl, onClose }: { sonuc: IlkPersonelOzetiDTO; footerEl: HTMLElement | null; onClose: () => void }) {
  const t = useT();
  const dil = useDilDegeri();
  const profil = useProfil();
  return (
    <>
      <AdimFooter el={footerEl}>
        <div className="flex justify-end">
          <Button variant="primary" onClick={onClose}>
            {t('deneme.tamam')}
          </Button>
        </div>
      </AdimFooter>
      <div className="grid gap-4 px-5 py-4 text-sm sm:px-6" role="status">
        {sonuc.islenen.length > 0 && (
          <section>
            <h3 className="font-semibold">{t('deneme.girenler')}</h3>
            <ul className="mt-1.5 list-disc space-y-0.5 pl-5 text-ink-2">
              {sonuc.islenen.map((k) => (
                <li key={k.rol}>
                  {rolAdi(t, k.rol, profil)}: <b className="font-semibold text-ink">{k.ad}</b>
                </li>
              ))}
            </ul>
          </section>
        )}
        {sonuc.atlanan.length > 0 && (
          <section>
            <h3 className="font-semibold">{t('deneme.atlananlar')}</h3>
            <ul className="mt-1.5 list-disc space-y-0.5 pl-5 text-ink-2">
              {sonuc.atlanan.map((k) => (
                <li key={k.rol}>
                  {rolAdi(t, k.rol, profil)} ({k.ad}): {sunucuMetni(dil, k.neden)}
                </li>
              ))}
            </ul>
          </section>
        )}
      </div>
    </>
  );
}
