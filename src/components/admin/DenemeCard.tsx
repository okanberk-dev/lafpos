import { useProfil } from '@/lib/profilKapisi';
import { kapiAcik } from '@shared/profil-ekranlari';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Check, FlaskConical, KeyRound, Rocket } from 'lucide-react';
import { useEffect, useState } from 'react';
import { type AcilisDurumDTO, DOGRULAMA_BEKLIYOR, ILK_PERSONEL_ETIKETI, type IlkPersonelOzetiDTO } from '@shared/acilis';
import type { DayRangeDTO, DenemeStatusDTO } from '@shared/types';
import { ACILIS_KEY, type AcikDurum, AdimFooter, adimBasligi, GirisAdimi, type Kimlik, SubeAdimi, useAcilis } from './AcilisAdimlari';
import { Button } from '@/components/ui/Button';
import { Field, Toggle } from '@/components/ui/Field';
import { PasswordInput } from '@/components/ui/PasswordInput';
import { Modal } from '@/components/ui/Modal';
import { Notice } from '@/components/ui/misc';
import { ApiError, errorMessage, get, post } from '@/lib/api';
import { useBoot } from '@/lib/boot';
import { toast } from '@/lib/toast';
import { Badge, Card } from './ui';

const n = (v: number) => v.toLocaleString('tr-TR');
const digits = (v: string) => v.replace(/\D/g, '').slice(0, 6);
const dayMonth = new Intl.DateTimeFormat('tr-TR', { timeZone: 'UTC', day: 'numeric', month: 'long' });
const fmtDay = (date: string) => dayMonth.format(new Date(`${date}T12:00:00Z`));
/** "3 gün (14 Kasım – 16 Kasım)" */
const rangeText = (r: DayRangeDTO) => `${n(r.days)} gün` + (r.from && r.to ? (r.from === r.to ? ` (${fmtDay(r.from)})` : ` (${fmtDay(r.from)} – ${fmtDay(r.to)})`) : '');

/**
 * Yönetim › Ayarlar ve yedek › Deneme modu (yalnız patron). Yeni kurulum deneme modunda açılır: satışlar eğitimdir.
 * "Denemeyi bitir, gerçek kullanıma başla" önce yedek alır, deneme hareketlerini siler, kurulumu bırakır, örnek
 * PIN'leri kapatır (server/services/deneme.ts). Gerçek kullanım başladıysa (`liveSince`) kart çizilmez. Deneme kapanmış
 * ama geçiş yarım kalmışsa (gerçek gün var) kart "Geçişi tamamla"yı gösterir: deneme günleri silinir, gerçek günler kalır
 * (bugünden önceki gerçek görünen günler isteğe bağlı silinir).
 */
export function DenemeCard() {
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
  const blocked = d.dayOpen;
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
              Deneme modu <Badge tone="info">Açık</Badge>
            </span>
          }
          subtitle={kapiAcik('masa', profil) ? 'Kafede her şeyi gönül rahatlığıyla deneyin: satışlar gerçek sayılmaz' : 'Mağazada her şeyi gönül rahatlığıyla deneyin: satışlar gerçek sayılmaz'}
        >
          <div className="grid gap-3 text-sm">
            <p className="text-ink-2">
              Deneme sırasında açılan adisyonlar, ödemeler ve gün sonları eğitimdir: Asil yönetim paneline gitmez, {kapiAcik('yazarkasa', profil) ? 'yazarkasa eğitim simülatöründedir, ' : ''}giriş ekranında örnek PIN’ler durur. Denemeniz bitince
              aşağıdaki düğmeyle gerçek kullanıma geçin; deneme kayıtları silinir, kurulumunuz ({kapiAcik('masa', profil) ? 'menü, personel, masalar, ayarlar' : 'menü, personel, ayarlar'}) kalır.
            </p>
            <p className="tabular text-[13px] text-muted">
              Şu ana kadar: {n(c.orders)} adisyon, {n(c.payments)} ödeme, {n(c.days)} gün
            </p>
            {d.dayOpen && (
              <Notice tone="warn" title="Açık bir gün var">
                Önce Kasa’dan gün sonunu alın, sonra denemeyi bitirin
              </Notice>
            )}
            <div>
              {/* Telefonda etiket kartın eninden uzun: alt satıra iner, düğme karttan taşmaz */}
              <Button variant="primary" wrap className="max-w-full" icon={<Rocket className="size-4" />} disabled={blocked} onClick={() => setOpen(true)}>
                Denemeyi bitir, gerçek kullanıma başla
              </Button>
            </div>
          </div>
        </Card>
      )}
      {open && <FinishDialog status={d} onClose={close} onBitti={() => setBitti(true)} />}
    </>
  );
}

/**
 * Yarım kalmış geçiş (deneme kapanmış, gerçek gün var, `liveSince` yok): örnek PIN'li hesaplar hâlâ açık olabilir.
 * "Geçişi tamamla" deneme günlerini siler; gerçek günler kalır (pencerede seçenek)
 */
function FinalizeCard({ status, onOpen }: { status: DenemeStatusDTO; onOpen: () => void }) {
  return (
    <Card title="Gerçek kullanıma geçiş tamamlanmadı" subtitle="Gün açmadan önce geçişi tamamlayın">
      <div className="grid gap-3 text-sm">
        <p className="text-ink-2">
          Deneme modu kapanmış ama “gerçek kullanıma başla” adımı yapılmamış. Geçişi tamamlayınca deneme günleri silinir, başlangıç kaydedilir, örnek PIN’li hesaplar kapanır. Ne
          silineceğini açılan pencere tek tek yazar; önce yedek alınır.
        </p>
        {status.samplePinUsers.length > 0 && (
          <Notice tone="warn" title="Örnek PIN’li hesaplar açık">
            {status.samplePinUsers.map((u) => u.name).join(', ')}
          </Notice>
        )}
        {status.dayOpen && (
          <Notice tone="warn" title="Açık bir gün var">
            Önce Kasa’dan gün sonunu alın, sonra geçişi tamamlayın
          </Notice>
        )}
        <div>
          <Button variant="primary" icon={<Rocket className="size-4" />} disabled={status.dayOpen} onClick={onOpen}>
            Geçişi tamamla
          </Button>
        </div>
      </div>
    </Card>
  );
}

/**
 * Üstteki "Deneme modu" şeridinin "Denemeyi bitir" düğmesi (yalnız patron; AppShell tembel yükler): durumu sorar,
 * bitirilebiliyorsa kartla aynı pencereyi açar. Açık gün ya da deneme dışı kapanmış gün varsa ne yapılacağını söyler
 */
export function DenemeFinishLauncher({ onClose }: { onClose: () => void }) {
  const status = useQuery({ queryKey: ['admin', 'deneme'], queryFn: () => get<DenemeStatusDTO>('/admin/deneme') });
  const d = status.data;
  // Denemeyi bu pencere bitirdi ve ilk personelin sonucunu gösteriyor: durum yenilenince ("gerçek kullanım başlamış")
  // pencere uyarıyla kapanmaz, Tamam'a basılana dek durur
  const [bitti, setBitti] = useState(false);
  // Şerit iki durumda da bu pencereyi açar: deneme sürüyorsa "denemeyi bitirin", deneme kapanmış ama geçiş yarımsa
  // "geçişi tamamlayın" (kartlardaki uyarıyla aynı söz; e2e/flows.mjs deneme şeridinin metnini bekler)
  const dayOpenText = d?.deneme ? 'Önce Kasa’dan gün sonunu alın, sonra denemeyi bitirin' : 'Önce Kasa’dan gün sonunu alın, sonra geçişi tamamlayın';
  const blocked = !d || bitti ? null : d.liveSince != null ? 'Gerçek kullanım zaten başlamış' : d.dayOpen ? dayOpenText : null;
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
 * yarım geçiş) pencere bugünkü gibi yalnız 3. adımdır. Tek pencere: adım değişince başlık ve alt şerit değişir.
 *
 * İlk personel işlendiyse pencere bitince sonucu gösterir. Sonuç pencerenin kendisinde durur ve çağırana haber verilir
 * (`onBitti`): gerçek kullanım başlayınca durum yenilenir, kart ve şerit kalkar; pencereyi açan onu Tamam'a dek tutar
 */
function FinishDialog({ status, onClose, onBitti }: { status: DenemeStatusDTO; onClose: () => void; onBitti: () => void }) {
  const qc = useQueryClient();
  // ladmin'den gelen ilk personel: bitince sonuç pencerede (işlenen ve atlanan kişiler)
  const [sonuc, setSonuc] = useState<IlkPersonelOzetiDTO | null>(null);
  // Yarım geçişte (gerçek gün var) kapı hep kapalı: sorulmaz, pencere bugünkü gibi. Sonuç gösterilirken de sorulmaz
  const acilis = useAcilis(!status.finalizeOnly && !sonuc);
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
  const pinBasligi = status.finalizeOnly ? 'Gerçek kullanıma geçişi tamamla' : acik?.adim === 'hazir' && acik.sube ? `Gerçek kullanıma başla · ${acik.sube.ad}` : 'Gerçek kullanıma başla';
  const baslik = sonuc
    ? { title: 'Gerçek kullanım başladı', subtitle: 'Yönetim konsolundan gelen ilk personel' }
    : adim === 'giris' || adim === 'sube'
      ? adimBasligi({ ...acik!, adim }, 3)
      : adim === 'yukleniyor'
        ? { title: 'Gerçek kullanıma başla', subtitle: 'Kasanın durumu soruluyor' }
        : { title: pinBasligi, subtitle: pinBaslik?.subtitle ?? 'Bu işlem geri alınmaz; öncesinde yedek alınır' };
  return (
    <Modal open persistent onClose={() => !busy && onClose()} title={baslik.title} subtitle={baslik.subtitle} footer={<div ref={setFooterEl} />}>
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
  const qc = useQueryClient();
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
  const patronGelir = !!ilk?.some((k) => k.rol === 'patron');
  // Bekleyen patron PIN'i geçer; patron isterse kendi yeni PIN'ini yazar (o geçer)
  const [kendiPin, setKendiPin] = useState(false);
  const early = status.finalizeOnly ? status.earlyRealDays : null;
  // Gerçek görünen günleri silmek bilinçli bir seçim: varsayılan işaretsiz (dün kapanmış ilk gerçek gün ertesi sabah silinmesin)
  const [purgeReal, setPurgeReal] = useState(false);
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
  const newError = !showNew || (!needNew && !newPin) ? null : !/^\d{4,6}$/.test(newPin) ? 'Yeni PIN 4–6 hane rakam' : newPin === pin ? 'Yeni PIN eskisinden farklı olmalı' : null;
  const repeatError = newPin && newPin2 !== newPin ? 'İki PIN aynı değil' : null;
  const pinError = /^\d{4,6}$/.test(pin) ? null : 'Şu anki PIN’inizi yazın';

  const submit = async () => {
    setTried(true);
    if (pinError || newError || repeatError) return;
    setBusy(true);
    try {
      const r = await post<{ already: boolean; finalized?: boolean; purged?: { days: number }; backup: string | null; closedUsers: string[]; ilkPersonel?: IlkPersonelOzetiDTO }>('/admin/deneme/bitir', {
        pin,
        ...(showNew && newPin ? { newPin } : {}),
        ...(finalize && early && purgeReal ? { purgeReal: true } : {}),
      });
      const done = r.finalized ? (r.purged?.days ? `Geçiş tamamlandı: ${n(r.purged.days)} deneme günü silindi` : 'Geçiş tamamlandı') : 'Gerçek kullanım başladı';
      if (r.already) toast.info('Gerçek kullanım zaten başlamış; hiçbir şey silinmedi');
      else toast.ok(r.closedUsers.length ? `${done}. Örnek PIN’li hesaplar kapatıldı: ${r.closedUsers.join(', ')}` : done);
      // İlk personel işlendiyse pencere kim geçti, kim atlandı söyler; yoksa bugünkü gibi kapanır
      if (r.ilkPersonel) onSonuc(r.ilkPersonel);
      else onClose();
      void qc.invalidateQueries();
    } catch (e) {
      toast.err(errorMessage(e));
      // Kasa arada ladmin istedi (yeni kasa): pencere giriş adımına döner
      if (e instanceof ApiError && e.code === 'ladmin_gerekli') onLadminGerekli();
    } finally {
      setBusy(false);
    }
  };

  const restarting = acik?.adim === 'hazir' && acik.yenidenBasliyor;
  const altYazi = `${acik?.adim === 'hazir' ? 'Adım 3 / 3 · ' : ''}${finalize && gone && gone.days === 0 ? 'Hiçbir kayıt silinmez; öncesinde yedek alınır' : 'Bu işlem geri alınmaz; öncesinde yedek alınır'}`;
  useEffect(() => {
    onBaslik({ subtitle: altYazi });
  }, [altYazi, onBaslik]);
  return (
    <>
      <AdimFooter el={footerEl}>
        <div className="flex flex-wrap justify-end gap-2">
          <Button variant="secondary" disabled={busy} onClick={onClose}>
            Vazgeç
          </Button>
          <Button variant="danger" loading={busy} disabled={restarting} icon={<Rocket className="size-4" />} onClick={() => void submit()}>
            {finalize ? 'Geçişi tamamla' : 'Denemeyi bitir'}
          </Button>
        </div>
      </AdimFooter>
      <div className="grid gap-4 px-5 py-4 text-sm sm:px-6">
        {acik?.adim === 'hazir' && acik.sube && (
          <Notice tone="success" icon={<Check />} title={`Şube bağlandı: ${acik.sube.ad}`}>
            {acik.kisi ? `${acik.kisi} hesabıyla. ` : ''}Bağlantı bilgileri kasaya yazıldı.
          </Notice>
        )}
        {restarting && (
          <Notice tone="info" role="status" title="AsilPOS yeni bağlantılarla yeniden başlıyor">
            Birkaç saniye sürer; bitince düğme açılır
          </Notice>
        )}
        {acik?.adim === 'bekliyor' && (
          <Notice
            tone="warn"
            title={`${DOGRULAMA_BEKLIYOR.charAt(0).toUpperCase()}${DOGRULAMA_BEKLIYOR.slice(1)}`}
            action={
              <Button size="sm" variant="soft" onClick={onBagla}>
                Şimdi bağla
              </Button>
            }
          >
            İnternet yokken sonraya bıraktınız. Kasa açılır; internet gelince üstteki şeritten şubeye bağlayın
          </Notice>
        )}
        {ilk && ilk.length > 0 && (
          <section>
            <h3 className="font-semibold">Yönetim konsolundan gelen ilk personel</h3>
            <ul className="mt-1.5 list-disc space-y-0.5 pl-5 text-ink-2">
              {ilk.map((k) => (
                <li key={k.rol}>
                  {ILK_PERSONEL_ETIKETI[k.rol]}: <b className="font-semibold text-ink">{k.ad}</b>
                </li>
              ))}
            </ul>
            <p className="mt-1.5 text-[13px] text-muted">PIN’leri Yönetim konsolunda girildiği gibi geçerli olur; kasada PIN’i elle değiştirilmiş hesap korunur.</p>
          </section>
        )}
        {acik?.adim === 'hazir' && acik.ilkPersonelAtlanan && acik.ilkPersonelAtlanan.length > 0 && (
          <Notice tone="warn" title="Kasaya inmeyen kişiler">
            {acik.ilkPersonelAtlanan.map((a) => `${ILK_PERSONEL_ETIKETI[a.rol]} (${a.ad}): ${a.neden}`).join('. ')}. PIN’lerini Yönetim › Personel’den verin
          </Notice>
        )}
        {finalize ? (
          <>
            <section>
              <h3 className="font-semibold">Silinecek günler</h3>
              <p className="mt-1.5 text-ink-2">
                {gone && gone.days > 0 ? (
                  <>
                    <b className="tabular font-semibold text-ink">{rangeText(gone)}</b> silinir: o günlerin adisyonları, ödemeleri, kasa hareketleri, vardiya sayımları, yazarkasa fişleri ve
                    Z raporları. AsilPOS raporlarında görünmezler; Asil yönetim paneline gönderilmiş bir gün orada kalır.
                  </>
                ) : (
                  'Silinecek deneme günü yok.'
                )}
              </p>
              {trial.days > 0 && <p className="tabular mt-1 text-[13px] text-muted">Deneme günleri: {rangeText(trial)}</p>}
            </section>
            {early && (
              <Toggle
                block
                checked={purgeReal}
                onChange={setPurgeReal}
                label="Bugünden önceki gerçek görünen günler de denemeydi, onları da sil"
                hint={`${rangeText(early)} gerçek kaydedilmiş görünüyor ama Pavo fişi yok, Asil yönetim paneline de gitmemiş. Yalnız bu günlerde gerçek satış yapmadıysanız işaretleyin${status.provenRealDays ? `. Pavo fişli ya da Asil yönetim paneline gitmiş ${n(status.provenRealDays)} gün silinmez` : ''}`}
              />
            )}
            <section>
              <h3 className="font-semibold">Kalacaklar</h3>
              <p className="mt-1.5 text-ink-2">
                {!early || !purgeReal ? `Gerçek günler (${n(status.realDays)}) ve kayıtları. ` : ''}Menü ve fiyatlar, personel ve roller, {kapiAcik('masa', profil) ? 'masa planı, ' : ''}ödeme türleri, yazıcılar, müşteriler
                ve bütün ayarlar.
              </p>
            </section>
            {status.samplePinUsers.length > 0 && (
              <p className="text-ink-2">
                Örnek PIN’iyle duran hesaplar kapatılır: <b className="font-semibold text-ink">{status.samplePinUsers.map((u) => u.name).join(', ')}</b>. Personel’den yeni PIN verip açabilirsiniz
              </p>
            )}
          </>
        ) : (
          <>
        <section>
          <h3 className="font-semibold">Silinecek deneme kayıtları</h3>
          <ul className="mt-1.5 list-disc space-y-0.5 pl-5 text-ink-2">
            <li>
              Adisyonlar ve satırları ({n(c.orders)}), ödemeler ({n(c.payments)}), yazarkasa fişleri ({n(c.fiscalReceipts)})
            </li>
            <li>
              İş günleri ve Z raporları ({n(c.days)}), kasa hareketleri ({n(c.cashMovements)}) ve vardiya sayımları
            </li>
            <li>
              Rezervasyonlar ({n(c.reservations)}), paket platformu siparişleri ({n(c.platformOrders)})
            </li>
            <li>Müşteriler ve açık hesapları ({n(c.customers)})</li>
            <li>Denetim kaydı ({n(c.audit)}); yerine bu işlemin kaydı yazılır</li>
          </ul>
        </section>
        <section>
          <h3 className="font-semibold">Kalacaklar</h3>
          <p className="mt-1.5 text-ink-2">
            Menü ve fiyatlar, personel ve roller, {kapiAcik('masa', profil) ? 'masa planı ve QR kodları, ' : ''}ödeme türleri, {kapiAcik('mutfak', profil) ? 'istasyonlar, ' : ''}yazıcılar ve bütün ayarlar.
          </p>
        </section>
        <section>
          <h3 className="font-semibold">Ayrıca</h3>
          <ul className="mt-1.5 list-disc space-y-0.5 pl-5 text-ink-2">
            <li>Önce veritabanının yedeği alınır (Yedek listesinde “deneme-oncesi” adıyla durur, silinmez)</li>
            {status.okcProvider === 'simulator' && <li>Yazarkasa eğitim simülatöründen “Kapalı”ya geçer; Pavo’yu Yönetim › Yazarkasa POS’tan seçin</li>}
            <li>Satışlar bundan sonra gerçektir ve gün sonları Asil yönetim paneline gider; Z numarası baştan (ya da İlk Z numarasından) başlar</li>
            {status.samplePinUsers.length > 0 && (
              <li>
                Örnek PIN’iyle duran hesaplar kapatılır: <b className="font-semibold text-ink">{status.samplePinUsers.map((u) => u.name).join(', ')}</b>. Personel’den yeni PIN verip açabilirsiniz
              </li>
            )}
          </ul>
        </section>
          </>
        )}
        {needNew && (
          <Notice tone="warn" icon={<KeyRound />} title="PIN’iniz hâlâ örnek PIN">
            Herkesin bildiği PIN gerçek kullanımda kalamaz: yeni PIN’inizi seçin
          </Notice>
        )}
        {!needNew && patronGelir && status.liveSince == null && (
          <Toggle block checked={kendiPin} onChange={setKendiPin} label="Kendi yeni PIN’imi seçeceğim" hint="Seçmezseniz PIN’iniz Yönetim konsolunda Patron için girilen PIN olur" />
        )}
        <div className="grid gap-3 sm:grid-cols-2">
          {showNew && (
            <>
              <Field label="Yeni PIN’iniz" hint="4–6 hane" error={(tried || newPin.length >= 4) && newError ? newError : null}>
                <PasswordInput value={newPin} onChange={(e) => setNewPin(digits(e.target.value))} inputMode="numeric" autoComplete="new-password" wide showLabel="PIN’i göster" hideLabel="PIN’i gizle" />
              </Field>
              <Field label="Yeni PIN (tekrar)" error={tried && repeatError ? (newPin2 ? repeatError : 'Yeni PIN’i tekrar yazın') : null}>
                <PasswordInput value={newPin2} onChange={(e) => setNewPin2(digits(e.target.value))} inputMode="numeric" autoComplete="new-password" wide showLabel="PIN’i göster" hideLabel="PIN’i gizle" />
              </Field>
            </>
          )}
          <Field label="Onay için şu anki PIN’iniz" error={tried && pinError ? pinError : null}>
            <PasswordInput value={pin} onChange={(e) => setPin(digits(e.target.value))} inputMode="numeric" autoComplete="off" wide showLabel="PIN’i göster" hideLabel="PIN’i gizle" />
          </Field>
        </div>
        <p className="flex items-start gap-2 text-[13px] text-muted">
          <FlaskConical aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
          Deneme kayıtları yalnız yedekte kalır; gerekirse yedekten geri dönülebilir.
        </p>
      </div>
    </>
  );
}

/** Bitince ilk personelin sonucu: kim yeni PIN'iyle girer, kim atlandı (nedeniyle; PIN yok) */
function IlkPersonelSonucu({ sonuc, footerEl, onClose }: { sonuc: IlkPersonelOzetiDTO; footerEl: HTMLElement | null; onClose: () => void }) {
  return (
    <>
      <AdimFooter el={footerEl}>
        <div className="flex justify-end">
          <Button variant="primary" onClick={onClose}>
            Tamam
          </Button>
        </div>
      </AdimFooter>
      <div className="grid gap-4 px-5 py-4 text-sm sm:px-6" role="status">
        {sonuc.islenen.length > 0 && (
          <section>
            <h3 className="font-semibold">Yeni PIN’iyle girenler</h3>
            <ul className="mt-1.5 list-disc space-y-0.5 pl-5 text-ink-2">
              {sonuc.islenen.map((k) => (
                <li key={k.rol}>
                  {ILK_PERSONEL_ETIKETI[k.rol]}: <b className="font-semibold text-ink">{k.ad}</b>
                </li>
              ))}
            </ul>
          </section>
        )}
        {sonuc.atlanan.length > 0 && (
          <section>
            <h3 className="font-semibold">Atlananlar</h3>
            <ul className="mt-1.5 list-disc space-y-0.5 pl-5 text-ink-2">
              {sonuc.atlanan.map((k) => (
                <li key={k.rol}>
                  {ILK_PERSONEL_ETIKETI[k.rol]} ({k.ad}): {k.neden}
                </li>
              ))}
            </ul>
          </section>
        )}
      </div>
    </>
  );
}
