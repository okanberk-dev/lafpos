import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { RefreshCw, Send } from 'lucide-react';
import { useEffect, useState } from 'react';
import type { DilAnahtari } from '@shared/dil';
import type { LicenseState } from '@shared/lisans';
import { AsilPosKaro } from '@/components/AsilPosLogo';
import { Button } from '@/components/ui/Button';
import type { KomutIstegi } from '@shared/kontrol';
import { confirmDialog } from '@/components/ui/Confirm';
import { Field, Input, Label, Segmented, Select } from '@/components/ui/Field';
import { Modal } from '@/components/ui/Modal';
import { Badge, Card, EmptyState, ErrorState, Notice, PageHeader, Skeleton } from '@/components/ui/misc';
import { Stage } from '@/components/ui/Stage';
import { errorMessage, get, post } from '@/lib/api';
import { dukkanPaneliSorgusu, komutGonder, kontrolAnahtari } from '@/lib/kontrol';
import { SurumBolumu } from '@/pages/kontrol/SurumBolumu';
import { guncelSatir, islemNedeni, kasaCevrimici, siraMetni, surumBolumuGorunur } from '@/pages/kontrol/yardimci';
import { disablePush, enablePush, pushState, type PushState } from '@/lib/push';
import { cn } from '@/lib/cn';
import { type Ceviri, type Dil, HesapDilinde, parcala, useDilDegeri, useT } from '@/lib/dil';
import { lisansMetni } from '@/lib/lisans';
import { tarihSaat } from '@/lib/rapor-bicim';
import { gonderimEtiketi, guncellemeEtiketi, kipEngeliMetni } from '@/lib/uzaktan-metni';
import { kisiSozu, sunucuMetni } from '@/lib/sunucu-metni';
import { SurumEtiketi } from '@/components/ui/SurumEtiketi';
import { Terim } from '@/components/ui/Terim';
import { toast } from '@/lib/toast';

type Tone = 'success' | 'warning' | 'danger' | 'info' | 'neutral';

interface Row {
  id: string;
  ad: string | null;
  surum: string | null;
  build: number | null;
  createdAt: number;
  lastSeen: number | null;
  online: boolean;
  gunAcik: boolean | null;
  guncelleme: { durum: string; mesaj: string; etiket: string; kurulumUyari?: string | null } | null;
  /** Gönderilen güncellemenin adımı: Gönderildi → Kasa aldı → Kuruluyor → Kuruldu / Kurulamadı (api/_merkez.ts deliveryStatus) */
  gonderim?: { etiket: string; ton: Tone } | null;
  lisans: { durum: 'bekliyor' | 'aktif' | 'pasif'; bitis?: string | null; state: LicenseState; message: string; soon?: boolean };
  mod: 'elle' | 'otomatik';
  hedef: number | null;
  gonderildi: number | null;
  bekleyen: boolean;
  /** Şube kodu (eski Merkez göndermez) */
  kod?: string | null;
  /** "Şimdi güncelle" istendi, kasa henüz almadı */
  istekBekliyor?: boolean;
  /** Kanalın son sürümü dükkânın menü kipini bilmiyor: gönderilmez, nedeni bu not (api/_merkez.ts; eski Merkez göndermez) */
  kipEngeli?: string | null;
  /**
   * Sürüm sabit (önceki sürüme dönüş ya da "Sürümü sabitle"): kim, ne zaman, neden; `donuldu` kasa o sürümde çalışıyor.
   * Sabitken güncelleme gönderilmez (api/_merkez.ts sabitGorunumu; eski Merkez göndermez)
   */
  sabit?: { build: number; surum: string; at: number; kim: string; neden: string; donus: boolean; donuldu: boolean } | null;
  /** Kasanın Uzaktan'daki şube bağı (null: bağlı değil); hiçbir şubenin kendi anahtarı yoksa ve eski Merkez'de alan yok */
  bag?: string | null;
}

interface Data {
  kurulumlar: Row[];
  enYeni: { version: string; build: number; date: string; not: string | null } | null;
  /** Kendi anahtarı olan şubeler (Uzaktan bağının seçenekleri) */
  bagSubeleri?: string[];
  demo?: boolean;
}

const LICENSE_TONE: Record<LicenseState, Tone> = { aktif: 'success', deneme: 'info', uyari: 'warning', kapali: 'danger' };
const licenseTone = (r: Row): Tone => (r.lisans.state === 'aktif' && r.lisans.soon ? 'warning' : LICENSE_TONE[r.lisans.state]);
const licenseLabel = (r: Row, t: Ceviri) =>
  t(r.lisans.durum === 'bekliyor' && r.lisans.state === 'deneme' ? 'merkez.lisans.bekliyor' : r.lisans.state === 'aktif' && r.lisans.soon ? 'merkez.lisans.bitiyor' : `merkez.lisans.${r.lisans.state}`);
const updateTone = (d: string | undefined): Tone => (d === 'geri-dondu' || d === 'hata' ? 'warning' : d === 'guncel' ? 'success' : 'info');

/** Kurulu derleme kanalın son derlemesi (ya da yenisi): güncelleme yeniden gönderilmez (api/_merkez.ts updateAskFor) */
const isCurrent = (r: Pick<Row, 'build'>, enYeni: Data['enYeni']) => !!enYeni && r.build != null && r.build >= enYeni.build;

/** Gönderilemez: kanalın son sürümü dükkânın menü kipini bilmiyor (menüsü Asil yönetim panelinden gelen dükkân) */
const isBlocked = (r: Pick<Row, 'kipEngeli'> | undefined) => !!r?.kipEngeli;

type SendResult = { istenen: number; guncel?: number; kipEngeli?: number; sabit?: number; surum?: string | null };
/**
 * Gönderimin sonucu: kaç dükkâna gitti, kaçı zaten en güncel sürümdeydi, kaçına uyum engeli yüzünden gönderilmedi. Sunucu
 * `kipEngeli`'ne menü kipi (MO-51a) ve şube profili (KP-4) engelini birlikte sayar: metin ikisini de söyler, nedeni satırın notu
 */
export function sentText(r: SendResult, t: Ceviri): string {
  const surum = r.surum ? ` (${r.surum})` : '';
  const kip = [
    r.kipEngeli ? t('merkez.sonuc.kip', { sayi: r.kipEngeli }) : '',
    r.sabit ? t('merkez.sonuc.sabit', { sayi: r.sabit }) : '',
  ]
    .filter(Boolean)
    .join('. ');
  if (!r.istenen && !r.guncel && kip) return kip;
  if (!r.istenen && r.guncel) return `${t('merkez.sonuc.guncel', { surum })}${kip ? `. ${kip}` : ''}`;
  const sent = t('merkez.sonuc.gonderildi', { sayi: r.istenen });
  return [r.guncel ? `${sent}. ${t('merkez.sonuc.zatenGuncel', { sayi: r.guncel, surum })}` : sent, kip].filter(Boolean).join('. ');
}

/**
 * Sabitlemenin açıklaması: "0.4.1 sürümüne dönüldü (Ayşe, 1 Ara 23:10). Neden: …". Kurulu sürümden yeni bir sürüm
 * seçildiyse ("Bu sürümde kalsın") kasanın ona gün kapalıyken geçeceği yazılır
 */
export function sabitMetni(s: NonNullable<Row['sabit']>, kuruluBuild: number | null | undefined, t: Ceviri, dil: Dil): string {
  const ileri = !s.donus && kuruluBuild != null && s.build > kuruluBuild;
  const ne = t(s.donus ? (s.donuldu ? 'merkez.sabit.donuldu' : 'merkez.sabit.donuluyor') : ileri ? 'merkez.sabit.secilen' : 'merkez.sabit.sabit', { surum: s.surum || s.build });
  return `${ne} (${[kisiSozu(dil, s.kim) ?? s.kim, tarihSaat(s.at, dil)].filter(Boolean).join(', ')})${s.neden ? t('merkez.sabit.neden', { neden: s.neden }) : ''}. ${t(ileri ? 'merkez.sabit.ileri' : 'merkez.sabit.kalir')}`;
}

export const merkezQuery = { queryKey: ['merkez'], queryFn: () => get<Data>('/merkez/kurulumlar'), refetchInterval: 30_000 };

/**
 * Bir dükkânın ayarları: ad, lisans, güncellemenin nasıl gideceği ve kasanın sürümü. Pencerenin gövdesi kendi iç payıyla
 * (kitin pencere kalıbı: px-5 sm:px-6, alt pay alt şeridin üstünde), Vazgeç ve Kaydet alt şeritte (telefonda iki eşit düğme,
 * genişte sağa yaslı). Sürüm bölümü Uzaktan yönetim › Kasa sekmesiyle aynı bileşen (SurumBolumu): yalnız sahipte ve kasa
 * önceki sürüme dönüşü biliyorsa
 */
/**
 * Dükkânın Uzaktan bağı (docs/07-UZAKTAN-ERISIM.md §6): kasanın özetini, raporlarını ve bulut yedeğini hangi şubenin
 * anahtarı açar. Kasa kendi kanıtıyla bağlanır; bağlanamıyorsa (kasada "şubenize bağlanamadı" yazar) ya da yanlış şubeye
 * bağlıysa sahip burada seçer. "Bağı kaldır" seçilince kasa yeniden kendi bağlanır. Hiçbir şubenin anahtarı yoksa bölüm yok
 */
export function UzaktanBagi({ row, subeler }: { row: Pick<Row, 'id' | 'ad' | 'bag'>; subeler: string[] }) {
  const t = useT();
  const dil = useDilDegeri();
  const qc = useQueryClient();
  const simdi = row.bag ?? '';
  const [secim, setSecim] = useState(simdi);
  // Kasa bu arada kendisi bağlandıysa seçim ona uyar
  useEffect(() => setSecim(simdi), [simdi]);
  const yaz = useMutation({
    mutationFn: () => post('/merkez/bag', { id: row.id, sube: secim || null }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: merkezQuery.queryKey });
      toast.ok(secim ? t('merkez.bag.baglandi', { sube: secim }) : t('merkez.bag.kaldirildi'));
    },
    onError: (e) => toast.err(errorMessage(e, dil)),
  });
  const onayla = async () => {
    const ad = row.ad || t('merkez.adsiz');
    const tamam = await confirmDialog({
      title: secim ? t('merkez.bag.sorBagla', { ad, sube: secim }) : t('merkez.bag.sorKaldir', { ad }),
      body: secim
        ? t('merkez.bag.sorBaglaMetin', { sube: secim, eski: simdi ? t('merkez.bag.sorBaglaEski', { sube: simdi }) : '' })
        : t('merkez.bag.sorKaldirMetin'),
      confirmLabel: t(secim ? 'merkez.bag.bagla' : 'merkez.bag.kaldir'),
      // Bağlamak bir şey silmez; bağı kaldırmak kırmızı kalır
      tone: secim ? 'primary' : 'danger',
      dil,
    });
    if (tamam) yaz.mutate();
  };
  return (
    <div className="grid gap-2 border-t border-[var(--admin-divider)] pt-4">
      <Label className="mb-0">{t('merkez.bag')}</Label>
      <div className="flex flex-wrap items-center gap-2">
        <Select value={secim} onChange={(e) => setSecim(e.target.value)} aria-label={t('merkez.bag')} className="min-w-0 flex-[1_1_12rem]">
          <option value="">{t(simdi ? 'merkez.bag.kaldir' : 'merkez.bag.bagliDegil')}</option>
          {[...new Set([...subeler, ...(simdi ? [simdi] : [])])].map((s) => (
            <option key={s} value={s}>
              {s}
            </option>
          ))}
        </Select>
        <Button variant="secondary" loading={yaz.isPending} disabled={secim === simdi} onClick={() => void onayla()}>
          {t(secim || !simdi ? 'merkez.bag.bagla' : 'merkez.bag.kaldir')}
        </Button>
      </div>
      <p className="text-pretty text-[13px] leading-5 text-muted">
        {simdi ? t('merkez.bag.notBagli', { sube: simdi }) : t('merkez.bag.notBagsiz')}
      </p>
    </div>
  );
}

function EditDialog({ row, enYeni, bagSubeleri, onClose }: { row: Row; enYeni: Data['enYeni']; bagSubeleri: string[]; onClose: () => void }) {
  const t = useT();
  const dil = useDilDegeri();
  const qc = useQueryClient();
  const [ad, setAd] = useState(row.ad ?? '');
  const [kod, setKod] = useState(row.kod ?? '');
  const [lisans, setLisans] = useState<Row['lisans']['durum']>(row.lisans.durum);
  const [bitis, setBitis] = useState(row.lisans.bitis ?? '');
  const [mod, setMod] = useState<Row['mod']>(row.mod);
  // Bu dükkânın kasası (seçili şubeden bağımsız): sürüm bölümünün verisi. Uç sahip değilse ya da kasa bağlı değilse bölüm yok
  const panelQ = useQuery({ ...dukkanPaneliSorgusu(row.id), retry: false });
  const panel = panelQ.data;
  const save = useMutation({
    mutationFn: () => post('/merkez/kurulum', { id: row.id, ad, kod, lisans, bitis: lisans === 'aktif' ? bitis || null : undefined, mod }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: merkezQuery.queryKey });
      toast.ok(t('merkez.kaydedildi'));
      onClose();
    },
  });
  // Şimdi güncelle: kasa bir sonraki bağlantısında (en geç 5 dakika) yeni sürümü denetler ve indirir; gün açıksa gün
  // sonundan sonra kurar. Sürüm daha yeni bir derlemeye sabitlendiyse ("Bu sürümde kalsın") o derleme kurulur
  const update = useMutation({
    mutationFn: () => post<SendResult>('/merkez/simdi-guncelle', { ids: [row.id] }),
    onSuccess: (r) => {
      void qc.invalidateQueries({ queryKey: merkezQuery.queryKey });
      toast.ok(!r.istenen && (r.guncel || r.kipEngeli || r.sabit) ? sentText(r, t) : sabitIleri ? t('merkez.istendiSecilen', { surum: sabit!.surum || sabit!.build }) : t('merkez.istendiDenetler'));
    },
    onError: (e) => toast.err(errorMessage(e, dil)),
  });
  // Sürüm sabitlemesini kaldır: Merkez hedefi olağan yoldan verir, kasa kendisindekini de kaldırır (önceki sürüme dönülen
  // eski kasa sabitlemeyi bilmez; onu Merkez tutuyordu)
  const unpin = useMutation({
    mutationFn: () => post('/merkez/sabit-kaldir', { id: row.id }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: merkezQuery.queryKey });
      void qc.invalidateQueries({ queryKey: kontrolAnahtari.hepsi });
      toast.ok(t('merkez.sabitKaldirildi'));
    },
    onError: (e) => toast.err(errorMessage(e, dil)),
  });
  // Sürüm bölümünün komutu bu dükkânın kasasına (seçili şube başka olsa da): bulutta ve kasada aynı denetimler
  const gonder = async (istek: KomutIstegi) => {
    const r = await komutGonder({ ...istek, hedef: row.id }, row.id);
    void qc.invalidateQueries({ queryKey: kontrolAnahtari.hepsi });
    void qc.invalidateQueries({ queryKey: merkezQuery.queryKey });
    const sira = siraMetni(istek.tur, kasaCevrimici(panel?.kasa?.sonGorulme, Date.now()), false, t);
    (sira.ton === 'ok' ? toast.ok : toast.warn)(sira.metin);
    return r.komut;
  };
  const sabit = row.sabit ?? null;
  // Seçilen sürüm kurulu sürümden yeni ("Bu sürümde kalsın"): "Şimdi güncelle" o sürümü kurar
  const sabitIleri = !!sabit && row.build != null && sabit.build > row.build;
  const current = isCurrent(row, enYeni) && !sabitIleri;
  const blocked = !current && !sabit && isBlocked(row);
  const surumGorunur = surumBolumuGorunur(panel);
  return (
    <Modal
      open
      onClose={onClose}
      title={row.ad || t('merkez.adsiz')}
      subtitle={t('merkez.kurulus', { zaman: tarihSaat(row.createdAt, dil) })}
      footer={
        <div className="grid grid-cols-2 gap-2 sm:flex sm:justify-end">
          <Button onClick={onClose}>{t('ui.vazgec')}</Button>
          <Button variant="primary" loading={save.isPending} onClick={() => save.mutate()}>
            {t('merkez.kaydet')}
          </Button>
        </div>
      }
    >
      <div className="grid gap-5 px-5 pb-6 pt-4 sm:px-6">
        <Field label={t('merkez.ad')}>
          <Input value={ad} maxLength={60} onChange={(e) => setAd(e.target.value)} placeholder={t('merkez.adOrnek')} />
        </Field>
        <Field label={t('merkez.kod')} hint={t('merkez.kodIpucu')}>
          <Input value={kod} maxLength={12} autoCapitalize="characters" spellCheck={false} onChange={(e) => setKod(e.target.value.toUpperCase())} placeholder={t('merkez.kodOrnek')} />
        </Field>
        {/* Düğme grubu <label> (Field) içine girmez: etikete dokunmak ilk düğmeye tıklardı (SettingsAdmin gibi). Segment
            alanlarla aynı genişlikte, seçenekler eşit (telefonda da sola yapışık kalmaz) */}
        <div className="grid gap-2">
          <Label className="mb-0">{t('merkez.lisans')}</Label>
          <Segmented
            label={t('merkez.lisans')}
            value={lisans}
            onChange={setLisans}
            className={SEGMENT_TAM}
            options={[
              { value: 'bekliyor', label: t('merkez.lisans.bekliyor') },
              { value: 'aktif', label: t('merkez.lisans.aktif') },
              { value: 'pasif', label: t('merkez.lisans.pasif') },
            ]}
          />
        </div>
        {lisans === 'aktif' && (
          <Field label={t('merkez.sonGun')} hint={t('merkez.sonGunIpucu')}>
            <Input type="date" value={bitis} onChange={(e) => setBitis(e.target.value)} />
          </Field>
        )}
        <p className="text-pretty text-[13px] leading-5 text-muted">{t('merkez.lisansNotu')}</p>
        <div className="grid gap-2 border-t border-[var(--admin-divider)] pt-4">
          <Label className="mb-0">{t('merkez.guncelleme')}</Label>
          <Segmented
            label={t('merkez.guncelleme')}
            value={mod}
            onChange={setMod}
            className={SEGMENT_TAM}
            options={[
              { value: 'elle', label: t('merkez.mod.elle') },
              { value: 'otomatik', label: t('merkez.mod.otomatik') },
            ]}
          />
          <p className="text-pretty text-[13px] leading-5 text-muted">{t(mod === 'otomatik' ? 'merkez.mod.otomatikNot' : 'merkez.mod.elleNot')}</p>
        </div>
        {/* Sabitleme Sürüm bölümünde de yazılı (kaldırma düğmesiyle): bölüm görünmüyorsa (eski kasa) burada */}
        {sabit && !surumGorunur && (
          <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
            <span className="min-w-0 flex-[1_1_14rem] text-pretty text-[13px] leading-5 text-muted">{sabitMetni(sabit, row.build, t, dil)}</span>
            <Button variant="secondary" loading={unpin.isPending} onClick={() => unpin.mutate()}>
              {t('merkez.sabitlemeyiKaldir')}
            </Button>
          </div>
        )}
        <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
          <Button variant="secondary" icon={<RefreshCw className="size-4" />} loading={update.isPending} disabled={row.istekBekliyor || current || blocked || (!!sabit && !sabitIleri)} onClick={() => update.mutate()}>
            {t('merkez.simdiGuncelle')}
          </Button>
          <span className="min-w-0 flex-[1_1_14rem] text-pretty text-[13px] leading-5 text-muted">
            {row.istekBekliyor
              ? t('merkez.not.istendi')
              : sabitIleri
                ? t('merkez.not.secilen', { surum: sabit!.surum || sabit!.build })
                : current
                  ? t('merkez.not.guncel', { surum: enYeni ? ` (${enYeni.version})` : '' })
                  : sabit
                    ? t('merkez.not.sabit')
                    : blocked
                      ? kipEngeliMetni(row.kipEngeli!, dil)
                      : t('merkez.not.denetler')}
          </span>
        </div>
        {bagSubeleri.length > 0 && <UzaktanBagi row={row} subeler={bagSubeleri} />}
        {save.isError && <Notice tone="danger">{errorMessage(save.error, dil)}</Notice>}
        {panel && surumGorunur && <SurumBolumu kap="bolum" panel={panel} neden={(tur) => islemNedeni(panel, tur)} genel={null} gonder={gonder} dukkan={row.ad ?? undefined} />}
      </div>
    </Modal>
  );
}

/** Pencerede segment alanlarla aynı genişlikte; seçenekler kalan yeri paylaşır, yazısından dar olmaz (320 px'te de sığar) */
const SEGMENT_TAM = 'flex w-full [&>button]:grow';

const PUSH_TEXT: Record<PushState, DilAnahtari> = {
  acik: 'merkez.bildirim.acik',
  kapali: 'merkez.bildirim.kapali',
  'ana-ekran': 'merkez.bildirim.anaEkran',
  engelli: 'merkez.bildirim.engelli',
  desteklenmiyor: 'merkez.bildirim.desteklenmiyor',
};

/** Bu telefonda bildirimler: aç, deneme gönder, kapat */
function PushCard({ readOnly }: { readOnly: boolean }) {
  const t = useT();
  const dil = useDilDegeri();
  const [state, setState] = useState<PushState | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    void pushState().then(setState, () => setState('desteklenmiyor'));
  }, []);
  const run = async (fn: () => Promise<unknown>, ok: string) => {
    setBusy(true);
    try {
      await fn();
      toast.ok(ok);
    } catch (e) {
      toast.err(errorMessage(e, dil));
    } finally {
      setBusy(false);
      setState(await pushState().catch(() => 'desteklenmiyor' as const));
    }
  };
  if (!state) return null;
  return (
    <Card title={t('merkez.bildirim.baslik')} actions={state === 'acik' ? <Badge tone="success" dot>{t('merkez.bildirim.durumAcik')}</Badge> : undefined}>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-3 p-5">
        <p className="min-w-0 flex-[1_1_16rem] text-pretty text-sm text-muted">{t(PUSH_TEXT[state])}</p>
        {state === 'kapali' && (
          <Button variant="primary" loading={busy} disabled={readOnly} onClick={() => void run(() => enablePush(t), t('merkez.bildirim.acildi'))}>
            {t('merkez.bildirim.ac')}
          </Button>
        )}
        {state === 'acik' && (
          <div className="flex flex-wrap gap-2">
            <Button variant="secondary" loading={busy} onClick={() => void run(() => post('/uzaktan/bildirim/dene'), t('merkez.bildirim.denendi'))}>
              {t('merkez.bildirim.dene')}
            </Button>
            <Button variant="ghost" disabled={busy} onClick={() => void run(disablePush, t('merkez.bildirim.kapandi'))}>
              {t('merkez.bildirim.kapat')}
            </Button>
          </div>
        )}
      </div>
    </Card>
  );
}

/** Dükkân satırı: seçim kutusu, ad ve durum; satıra basınca ayarlar */
function ShopRow({ row, selected, onToggle, onOpen, readOnly }: { row: Row; selected: boolean; onToggle: () => void; onOpen: () => void; readOnly: boolean }) {
  const t = useT();
  const dil = useDilDegeri();
  const ad = row.ad || t('merkez.adsiz');
  return (
    <li className="flex items-center gap-1 border-b border-[var(--admin-divider)] last:border-b-0">
      <label className="grid size-11 shrink-0 cursor-pointer place-items-center pl-2" title={t('merkez.sec')}>
        <input type="checkbox" checked={selected} disabled={readOnly} onChange={onToggle} aria-label={t('merkez.secAd', { ad })} className="size-5 accent-[var(--admin-primary)] pointer-fine:size-4" />
      </label>
      <button type="button" onClick={onOpen} disabled={readOnly} className="flex min-h-[64px] min-w-0 flex-1 flex-wrap items-center gap-x-4 gap-y-1.5 py-3 pr-5 text-left disabled:cursor-default">
        <span className="min-w-0 flex-[1_1_12rem] max-sm:basis-full">
          <span className="flex items-center gap-2">
            <span aria-hidden="true" className={cn('size-2 shrink-0 rounded-full', row.online ? 'bg-[var(--admin-success)]' : 'bg-[var(--admin-border-strong)]')} />
            <span className="truncate font-semibold">{ad}</span>
            {row.kod && <span className="shrink-0 text-[13px] font-medium text-muted">{row.kod}</span>}
          </span>
          {row.bag && <span className="mt-0.5 block text-[13px] leading-5 text-muted">{t('merkez.bagDeger', { sube: row.bag })}</span>}
          {/* Kurulu derleme ve bağlantı ayrı satırlarda: telefonda cümle ortasından kırılmaz */}
          <span className="mt-0.5 block text-[13px] leading-5 text-muted">
            <SurumEtiketi surum={row.surum} build={row.build} dil={dil} />
          </span>
          <span className="block text-[13px] leading-5 text-muted">{row.online ? t(row.gunAcik == null ? 'merkez.cevrimici' : row.gunAcik ? 'merkez.cevrimiciAcik' : 'merkez.cevrimiciKapali') : row.lastSeen ? t('merkez.sonGorulme', { zaman: tarihSaat(row.lastSeen, dil) }) : t('merkez.hicBaglanmadi')}</span>
        </span>
        <span className="flex flex-wrap items-center gap-1.5">
          {row.bekleyen && <Badge tone="info">{t('merkez.gonderilmedi')}</Badge>}
          {/* Kanalın son sürümü dükkânın menü kipini bilmiyor (menü Asil yönetim panelinden): gönderilmez, nedeni üstünde */}
          {row.kipEngeli && (
            <Badge tone="warning" title={kipEngeliMetni(row.kipEngeli, dil)} className="max-w-full whitespace-normal">
              {t('merkez.sonSurumGonderilmez')}
            </Badge>
          )}
          {row.istekBekliyor && <Badge tone="info">{t('merkez.istendi')}</Badge>}
          {/* Sürüm sabit: önceki sürüme dönüldüyse "X sürümüne dönüldü"; kim, ne zaman, neden ipucunda */}
          {row.sabit && (
            <Badge tone="warning" title={sabitMetni(row.sabit, row.build, t, dil)} className="max-w-full whitespace-normal">
              {row.sabit.donus && row.sabit.donuldu
                ? t('merkez.sabit.donuldu', { surum: row.sabit.surum || row.sabit.build })
                : !row.sabit.donus && row.build != null && row.sabit.build > row.build
                  ? t('merkez.sabit.secilen', { surum: row.sabit.surum || row.sabit.build })
                  : parcala(t('merkez.sabit.rozet'), { sabit: <Terim ad="sürüm sabitleme">{t('merkez.sabit.rozetSozcuk')}</Terim>, surum: row.sabit.surum || row.sabit.build })}
            </Badge>
          )}
          {/* Gönderilen güncelleme varsa onun adımı (Gönderildi 22:20 → Kasa aldı · gün sonunda kurulacak → Kuruluyor →
              Kuruldu 22:41 · sürüm … / Kurulamadı: …); yoksa güncelleme durumu: Güncel / Kasada seçim bekliyor / Sorun çıktı */}
          {row.gonderim ? (
            <Badge tone={row.gonderim.ton} title={sunucuMetni(dil, row.guncelleme?.mesaj) ?? undefined} className="max-w-full whitespace-normal">
              {gonderimEtiketi(row.gonderim.etiket, dil, row.guncelleme?.mesaj)}
            </Badge>
          ) : row.guncelleme && (
            <Badge tone={updateTone(row.guncelleme.durum)} title={sunucuMetni(dil, row.guncelleme.mesaj)}>
              {guncellemeEtiketi(row.guncelleme.etiket, dil)}
            </Badge>
          )}
          {/* Güncelleme kurulumun kök dosyalarını ya da kısayollarını yenileyemedi: kasada AsilPOS-Kur.cmd yeniden çalıştırılır */}
          {row.guncelleme?.kurulumUyari && (
            <Badge tone="warning" title={sunucuMetni(dil, row.guncelleme.kurulumUyari)}>
              {t('merkez.kurulumuYenileyin')}
            </Badge>
          )}
          <Badge tone={licenseTone(row)} dot title={lisansMetni(row.lisans, dil)}>
            {licenseLabel(row, t)}
          </Badge>
        </span>
      </button>
    </li>
  );
}

/**
 * AsilPOS Uzaktan › Merkez: dükkânlar, lisans ve seçerek güncelleme (api/_merkez.ts). Yeni kurulum internete ilk
 * çıktığında "Onay bekliyor" olarak gelir; sahip ad ve lisans verir, dükkânları seçip güncelleme gönderir
 */
export default function MerkezPage() {
  // Şubeye ait değil: hesabın dilinde (S-08; HesapDilinde)
  return (
    <HesapDilinde>
      <Merkez />
    </HesapDilinde>
  );
}

function Merkez() {
  const t = useT();
  const dil = useDilDegeri();
  const qc = useQueryClient();
  const q = useQuery(merkezQuery);
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [editing, setEditing] = useState<Row | null>(null);
  const d = q.data;
  const readOnly = !!d?.demo;
  const rows = d?.kurulumlar ?? [];
  const waiting = rows.filter((r) => r.bekleyen);
  const send = useMutation({
    // Güncellemeyi şimdi gönder: hedef kanalın son sürümü ve kasaya "hemen denetle" isteği. Kasa en geç 5 dakikada alır,
    // indirir ve sormadan kurar: gün kapalıysa hemen, açıksa gün sonunda (server/sync/merkez.ts effectiveUpdateChoice).
    // Hemen isteyen kasada Yönetim › Ayarlar ve yedek › Şimdi güncelle'ye basar
    mutationFn: (ids: string[]) => post<SendResult>('/merkez/simdi-guncelle', { ids }),
    onSuccess: (r) => {
      setPicked(new Set());
      void qc.invalidateQueries({ queryKey: merkezQuery.queryKey });
      toast.ok(sentText(r, t));
    },
    onError: (e) => toast.err(errorMessage(e, dil)),
  });
  const chosen = picked.size ? [...picked] : rows.length === 1 ? [rows[0]!.id] : [];
  // En güncel sürümdeki dükkâna yeniden gönderilmez (sunucu da göndermez); hepsi günceldeyse düğme kapalı. Son sürümü
  // menü kipi yüzünden alamayan dükkân da hedef değildir
  const rowOf = (id: string) => rows.find((r) => r.id === id);
  const targets = chosen.filter((id) => !isCurrent(rowOf(id) ?? { build: null }, d?.enYeni ?? null) && !isBlocked(rowOf(id)));
  const blockedChosen = chosen.map(rowOf).filter((r): r is Row => !!r && isBlocked(r) && !isCurrent(r, d?.enYeni ?? null));
  const allCurrent = chosen.length > 0 && targets.length === 0 && blockedChosen.length === 0;
  const toggle = (id: string) =>
    setPicked((s) => {
      const n = new Set(s);
      if (n.has(id)) n.delete(id);
      else n.add(id);
      return n;
    });

  return (
    // Başlık (29 Kas 2026, sahibin isteği: "Merkez yazan kısmı estetik tasarla, logoyu AsilPOS'un logosu yap"): AsilPOS
    // karosu ve "Merkez", altında ne yönetildiği; yanında büyük sayılar (dükkân, çevrimiçi, son sürüm)
    <Stage
      leafLabel={t('nav.merkez.ad')}
      float
      hero={
        d
          ? [
              { label: t('merkez.dukkan'), value: rows.length },
              { label: t('merkez.cevrimici'), value: rows.filter((r) => r.online).length, tone: rows.length && rows.every((r) => r.online) ? ('ok' as const) : undefined },
              ...(d.enYeni ? [{ label: t('merkez.sonSurum'), value: d.enYeni.version }] : []),
            ]
          : undefined
      }
    >
      <div className="lp-leaf-pad grid gap-[var(--grid-gap)]">
        <PageHeader
          title={
            <span className="inline-flex items-center gap-3">
              {/* Telefonda karo üst şeritte zaten var: başlıkta yalnız ad */}
              <AsilPosKaro size="lg" className="max-md:hidden" />
              {t('nav.merkez.ad')}
            </span>
          }
          subtitle={t('merkez.altBaslik')}
          actions={
            // Tek dükkân varken seçmeye gerek yok; birden çok dükkânda önce seçilir
            <Button variant="primary" ring disabled={!targets.length || readOnly} loading={send.isPending} onClick={() => send.mutate(targets)}>
              <Send aria-hidden="true" className="size-4" />
              {picked.size ? t('merkez.gonderSayi', { sayi: picked.size }) : t('merkez.gonder')}
            </Button>
          }
        />
        {readOnly && <Notice tone="info">{t('merkez.ornek')}</Notice>}
        {!readOnly && d?.enYeni && allCurrent && (
          <Notice tone="success" title={t('merkez.guncelBaslik', { surum: d.enYeni.version })}>
            {t(chosen.length > 1 ? 'merkez.guncelHepsi' : 'merkez.guncelTek')}
          </Notice>
        )}
        {!readOnly && d?.enYeni && blockedChosen.length > 0 && targets.length === 0 && (
          <Notice tone="warn" title={t('merkez.gonderilmez', { surum: d.enYeni.version })}>
            {kipEngeliMetni(blockedChosen[0]!.kipEngeli!, dil)}
          </Notice>
        )}
        {d?.enYeni && waiting.length > 0 && (
          <Notice
            tone="info"
            title={t('merkez.yeniHazir', { surum: d.enYeni.version })}
            action={
              !readOnly && (
                <Button size="sm" variant="secondary" onClick={() => setPicked(new Set(waiting.map((r) => r.id)))}>
                  {t('merkez.bekleyenleriSec')}
                </Button>
              )
            }
          >
            {/* Sürüm notu kişilerin yazdığı Türkçe metin: İngilizcede yalnız sürüm (kasadaki Güncelleme kartı gibi) */}
            {dil === 'tr' && d.enYeni.not ? `${d.enYeni.not} · ` : ''}
            {t('merkez.henuzGonderilmedi', { sayi: waiting.length })}
          </Notice>
        )}
        <Card title={t('merkez.dukkanlar')} subtitle={rows.length ? t('merkez.kurulumSayisi', { sayi: rows.length, cevrimici: rows.filter((r) => r.online).length }) : undefined}>
          {q.isPending ? (
            <div className="grid gap-3 p-5">
              <Skeleton className="h-12" />
              <Skeleton className="h-12" />
            </div>
          ) : q.isError && !d ? (
            <ErrorState compact title={t('merkez.alinamadi')} error={q.error} onRetry={() => void q.refetch()} retrying={q.isFetching} />
          ) : rows.length === 0 ? (
            <EmptyState compact title={t('merkez.yok')}>
              {t('merkez.yokMetin')}
            </EmptyState>
          ) : (
            <ul>
              {rows.map((r) => (
                <ShopRow key={r.id} row={r} selected={picked.has(r.id)} onToggle={() => toggle(r.id)} onOpen={() => setEditing(r)} readOnly={readOnly} />
              ))}
            </ul>
          )}
        </Card>
        <PushCard readOnly={readOnly} />
      </div>
      {/* Pencere satırın güncel hâlini alır (açılırken alınan kopyayı değil): sabitleme ve bekleyen istek pencere açıkken değişebilir */}
      {editing && <EditDialog row={guncelSatir(rows, editing)} enYeni={d?.enYeni ?? null} bagSubeleri={d?.bagSubeleri ?? []} onClose={() => setEditing(null)} />}
    </Stage>
  );
}
