import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Armchair, BellRing, Check, DatabaseBackup, FolderOpen, HandPlatter, HardDrive, Loader2, Lock, type LucideIcon, QrCode, Save } from 'lucide-react';
import { type ReactNode, useEffect, useRef, useState } from 'react';
import { paraSimgesi, parseTL, tlCompact } from '@shared/money';
import { useEk, useKapi, useKart } from '@/lib/profilKapisi';
import { parcala, useDilDegeri, useT } from '@/lib/dil';
import { tarihSaat } from '@/lib/rapor-bicim';
import { type Dil, type DilAnahtari, dilEtiketi } from '@shared/dil';
import { IADE_SURESI_EN_AZ, IADE_SURESI_EN_COK } from '@shared/iade';
import type { IadeAyarDTO } from '@shared/types';
import { SERVICE_MODES, type ServiceMode, serviceModeOf } from '@shared/service-mode';
import { hmToMinutes, isGunuSaatleri } from '@shared/time';
import { nextZNo } from '@shared/z-no';
import { Button } from '@/components/ui/Button';
import { confirmDialog } from '@/components/ui/Confirm';
import { Field, Input, NumberInput, Segmented, Select, Textarea, Toggle } from '@/components/ui/Field';
import { ErrorState, ListSkeleton, Notice, Skeleton } from '@/components/ui/misc';
import { Badge, Card, CARD, CODE, EmptyState, IconBox, PageHeader } from '@/components/admin/ui';
import { DenemeCard } from '@/components/admin/DenemeCard';
import { branchSlug } from '@shared/baglanti';
import { CloudBackupCard } from '@/components/admin/CloudBackupCard';
import { UpdateCard } from '@/components/admin/UpdateCard';
import { PrinterCard } from '@/components/admin/PrinterCard';
import { KasaBilgisayariCard } from '@/components/admin/KasaBilgisayariCard';
import { ApiError, errorMessage, get, post, put } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { useBoot } from '@/lib/boot';
import { cn } from '@/lib/cn';
import { draftConflicts, fromLines, rebaseDraft } from '@/lib/settingsDraft';
import { toast } from '@/lib/toast';
import { REMOTE } from '@/lib/remote';
import { useUnsavedGuard } from '@/lib/unsavedGuard';

type Settings = Record<string, unknown> & {
  /** Asil yönetim panelinden gelen işletme ve şube kimliği (sunucu verir; kayıtta gönderilmez) */
  panelden?: Partial<Record<'businessName' | 'businessAddress' | 'businessPhone' | 'receiptHeader' | 'receiptFooter', string>>;
  /** Kendi adı olmayan mağazada okunurken türetilen, kasada yazılmamış alanlar (şubenin adı; sunucu verir, kayıtta gönderilmez) */
  turetilen?: string[];
  businessName: string;
  businessAddress: string;
  businessPhone: string;
  receiptHeader: string;
  receiptFooter: string;
  receiptCustomerName: boolean;
  receiptVat?: boolean;
  serviceRate: number;
  autoLockMinutes: number;
  keepAwake: boolean;
  asistan?: boolean;
  productImages: boolean;
  askOptions: 'zorunlu' | 'hep';
  voidReasons: string[];
  compReasons: string[];
  odenmezReasons: string[];
  zayiReasons: string[];
  discountReasons: string[];
  discountPresetPct: number;
  quickCash: number[];
  sizeLabels: { M: string; L: string };
  requireDayOpen: boolean;
  /** Banknot banknot sayım (varsayılan kapalı: yalnız toplam nakit) */
  banknoteCount: boolean;
  /** Kapanış saati ("SS:DD"); null: hatırlatma kapalı */
  closingTime: string | null;
  barEnabled: boolean;
  kitchenWarnMinutes: number;
  kitchenAlarmMinutes: number;
  roomBillingStepMinutes: number;
  roomMinimumMinutes: number;
  stampGoal: number;
  demoMode: boolean;
  alertDiscountPct: number;
  alertCashDiffKurus: number;
  backupKeep: number;
  autoDayEnd: boolean;
  autoDayEndHour: number;
  posSizeSuffix: { M: string; L: string; TEK: string };
  serviceMode: ServiceMode;
  zNoStart: number | null;
  /** null: şube seçilmedi (yeni kurulum; ladmin kurulumu verir) */
  branchId: string | null;
};

const lines = (a: string[]) => a.join('\n');
/** Kaydedilmemiş değişiklik karşılaştırması: servis modu seçilince kendisi kaydedilir, sayılmaz */
// Servis modu ve müşteri ekranı kendi ekranlarında kaydedilir: bu taslağın değişikliği sayılmaz, kayıtla gitmez
/** Kartın başlığı büyük harfle başlar ("Bar ekranı, karaoke, uyarılar"; bar kapalıysa "Karaoke, uyarılar"); ekranın dilinde */
const buyukBas = (s: string, dil: Dil) => s.charAt(0).toLocaleUpperCase(dilEtiketi(dil)) + s.slice(1);

/** Servis modunun ekrandaki adı ve ipucu (kayıtta `masa`, `self`… durur) */
const modAdi = (t: (k: DilAnahtari) => string, m: ServiceMode) => t(`ayarlar.mod.${m}.ad` as DilAnahtari);
const modIpucu = (t: (k: DilAnahtari) => string, m: ServiceMode) => t(`ayarlar.mod.${m}.ipucu` as DilAnahtari);

const comparable = (x: Settings) => JSON.stringify({ ...x, serviceMode: null, customerDisplay: null });

/**
 * Tutar alanı (₺): yazarken serbest ("12," yazılabilir), alandan çıkınca kuruşa çevrilip biçimlenir. Her tuşta
 * kuruşa çevirip geri yazmak virgülü siliyordu; geçerli tutar yine her tuşta forma geçer (taslak olduğu gibi kalır),
 * yoksa "değişiklik var"a bağlı Kaydet ilk dokunuşta yalnız alanı bırakırdı
 */
function TlInput({ value, onCommit, ...rest }: { value: number; onCommit: (kurus: number) => void } & Omit<React.InputHTMLAttributes<HTMLInputElement>, 'value' | 'onChange'>) {
  const [draft, setDraft] = useState(tlCompact(value));
  const focused = useRef(false);
  useEffect(() => {
    if (!focused.current) setDraft(tlCompact(value));
  }, [value]);
  const commit = () => {
    const k = parseTL(draft || '0');
    const next = k == null || k < 0 ? value : k;
    setDraft(tlCompact(next));
    if (next !== value) onCommit(next);
  };
  const change = (text: string) => {
    setDraft(text);
    const k = text.trim() === '' ? null : parseTL(text);
    if (k != null && k >= 0 && k !== value) onCommit(k);
  };
  return (
    <Input
      {...rest}
      value={draft}
      inputMode="decimal"
      onChange={(e) => change(e.target.value)}
      onFocus={() => {
        focused.current = true;
      }}
      onBlur={() => {
        focused.current = false;
        commit();
      }}
      onKeyDown={(e) => {
        if (e.key === 'Enter') commit();
      }}
      className="tabular text-right"
    />
  );
}

/**
 * Satır satır liste alanı (nedenler, hızlı nakit): metin kendi taslağında durur, her tuşta ayrıştırılan liste forma
 * geçer (Kaydet ilk tuşta etkin). Ayrıştırılan liste metne geri yazılmaz: yoksa satır sonundaki boşluk ve yeni satır
 * silinir, "Yanlış masa" "Yanlışmasa" olurdu. Alandan çıkınca ya da değer dışarıdan değişince metin yeniden kurulur.
 */
function LinesTextarea<T>({ value, format, parse, onChange, className }: { value: T[]; format: (v: T[]) => string; parse: (text: string) => T[]; onChange: (v: T[]) => void; className?: string }) {
  const [draft, setDraft] = useState(() => format(value));
  const focused = useRef(false);
  const key = JSON.stringify(value);
  const prevKey = useRef(key);
  useEffect(() => {
    // Odaktayken de metin yeniden kurulur, kullanıcı yazmadıysa (metin önceki değerin aynısıysa): yoksa ilk tuş eski
    // listeyi yazıp dışarıdan gelen değişikliği (başka cihaz) ezerdi
    if (!focused.current || JSON.stringify(parse(draft)) === prevKey.current) setDraft(format(value));
    prevKey.current = key;
    // Yalnız değer değişince (format her çizimde yeni işlev)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  return (
    <Textarea
      value={draft}
      className={className}
      onFocus={() => {
        focused.current = true;
      }}
      onBlur={() => {
        focused.current = false;
        setDraft(format(value));
      }}
      onChange={(e) => {
        setDraft(e.target.value);
        const next = parse(e.target.value);
        if (JSON.stringify(next) !== key) onChange(next);
      }}
    />
  );
}

const parseQuickCash = (text: string) => fromLines(text).map((x) => parseTL(x) ?? 0).filter((x) => x > 0);
const formatQuickCash = (a: number[]) => a.map((k) => String(k / 100)).join('\n');
/** Satır listesi alanı: en az altı satır, içerik uzadıkça büyür (destekleyen tarayıcıda); liste kaydırmada saklanmaz */
const LIST_AREA = 'min-h-36 field-sizing-content';
/**
 * Kapanış ve otomatik gün sonu saatleri iş günü sırasıyla (KASA-24S): 05:30 … 23:30, 00:00 (gece) … 05:00 (gece); kayıtlı
 * değer ızgarada değilse kendi yerinde. Otomatik gün sonu sayı olarak kaydedilir (22.5 = 22:30)
 */
const closingOptions = (hm: string | null) => isGunuSaatleri(hm && /^\d{2}:\d{2}$/.test(hm) ? hmToMinutes(hm) : null);
const autoHourOptions = (h: number) => isGunuSaatleri(Math.round(h * 60));

/**
 * Modun seçim karosundaki ikonu: masaya servis oturan misafir, yarı self masaya götürülen tepsi, self çağrılan numara, QR
 * masadaki kod
 */
const MODE_ICON: Record<ServiceMode, LucideIcon> = { masa: Armchair, yari_self: HandPlatter, self: BellRing, qr_self: QrCode };

/**
 * Kartın içindeki alt bölüm (Gün sonu ve Z, Boylar...): üstünde satır ayracı, adı 15/600 mürekkep; kart başlığı (16/600)
 * ile alan etiketi (13) arasında bir basamak. Uzun kart bir bakışta bölümlerine ayrılır, alanların sırası değişmez
 */
function Group({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="mt-1 grid gap-3 border-t border-[var(--admin-divider)] pt-4">
      <h3 className="text-[15px] font-semibold leading-5 tracking-[-0.01em] text-[var(--admin-text)]">{title}</h3>
      {children}
    </section>
  );
}

export default function SettingsAdmin() {
  const t = useT();
  const dil = useDilDegeri();
  const iadeKarti = useEk('magazaIade');
  const stokKarti = useEk('magazaStok');
  const boot = useBoot();
  const patron = useAuth((st) => st.me?.role === 'patron');
  const qc = useQueryClient();
  const data = useQuery({ queryKey: ['admin', 'settings'], queryFn: () => get<Settings>('/admin/settings') });
  const backups = useQuery({ queryKey: ['admin', 'backups'], queryFn: () => get<{ dir: string; files: { name: string; size: number; at: number }[] }>('/admin/backups') });
  // Z zinciri `cash` altında: gün açılıp kapanınca ve ayar kaydedilince canlı akış kendiliğinden yeniler
  const zChain = useQuery({ queryKey: ['cash', 'z-chain'], queryFn: () => get<{ lastZ: number | null; nextZ: number }>('/admin/settings/z') });
  // Şube kimliğinin kilidi `sync` altında: lafmaliyet ilk günü kabul edince canlı akış kendiliğinden yeniler
  // `acceptedBranch`: lafmaliyet'in kabul ettiği şube (şu anki kimlik değil; ona dönmek onay istemez)
  const branchLock = useQuery({
    queryKey: ['sync', 'branch-lock'],
    queryFn: () => get<{ locked: boolean; branchId: string | null; acceptedBranch: string | null }>('/admin/settings/branch-lock'),
  });
  // Kasa açılışında Yönetim konsolundan bağlanan kasa (docs/03-ENTEGRASYON.md §4d): şube elle değişmez (sunucu da 409)
  const ladmin = (branchLock.data as { ladmin?: { sube: { id: string; ad: string } } } | undefined)?.ladmin ?? null;
  // Şube profilinin kapıları (KP-12; shared/profil-ekranlari.ts PROFIL_KARTLARI): mağazada servis modu, bar ve karaoke,
  // mağazada ve yurt dışında servis ücreti yok. Kafe ve Türkiye kasasında her kart bugünkü gibi
  const servisModuKarti = useKart('servisModu');
  const servisUcretiKarti = useKart('servisUcreti');
  const barKarti = useKart('bar');
  const odaKarti = useKart('odaUcreti');
  const seceneklerKarti = useKart('seceneklerSor');
  const boylarKarti = useKart('boylar');
  // Mağazada adisyon ve hesap yok: bu metinler satış ve fiş der
  const masali = useKapi('masa');
  const [s, setS] = useState<Settings | null>(null);
  const [modeBusy, setModeBusy] = useState<ServiceMode | null>(null);
  const [saving, setSaving] = useState(false);
  const [backingUp, setBackingUp] = useState(false);
  // Sunucudan yeni veri gelince (odak dönüşü, canlı akış, başka cihaz) kaydedilmemiş alanlar korunur: yalnız
  // kullanıcının dokunmadığı alanlar yeni değeri alır, karşılaştırma tabanı (data.data) güncellenir
  const base = useRef<Settings | null>(null);
  const draftRef = useRef(s);
  // Kapanış saatinin son değeri: anahtar kapatılıp açılınca saat kaybolmaz (kapalıyken kayıtta null)
  const closingDraft = useRef('23:00');
  useEffect(() => {
    draftRef.current = s;
    if (s?.closingTime) closingDraft.current = s.closingTime;
  });
  useEffect(() => {
    const next = data.data;
    if (!next) return;
    const prev = base.current;
    base.current = next;
    // Aynı alanı başka cihaz da değiştirdiyse sessizce ezilmez: söylenir, sunucudaki bir dokunuşla alınır
    const cur = draftRef.current;
    const conflicts = cur && prev && prev !== next ? draftConflicts(prev, cur, next) : [];
    if (conflicts.length) {
      toast.warn(conflicts.length === 1 ? t('ayarlar.cakisma.bir') : t('ayarlar.cakisma.cok', { sayi: conflicts.length }), {
        action: { label: t('ayarlar.cakisma.al'), run: () => setS((d) => (d ? { ...d, ...Object.fromEntries(conflicts.map((k) => [k, next[k]])) } : d)) },
      });
    }
    setS((c) => (c && prev ? rebaseDraft(prev, c, next) : next));
  }, [data.data]);
  const dirty = !!s && !!data.data && comparable(s) !== comparable(data.data);
  // Sekme kapanırken ve uygulama içi geçişte (kenar çubuğu, palet) kaydedilmemiş değişiklik sorulur
  useUnsavedGuard(dirty);
  const panelden = s?.panelden ?? {};
  /** Alan yazılmamış ve bu oturumda da değiştirilmemiş: gösterilen değer türetilmiştir */
  const turetildi = (k: 'businessName' | 'receiptHeader') => !!s?.turetilen?.includes(k) && s[k] === data.data?.[k];
  if (!s) {
    // Başlık hemen; ayarlar gelene dek kart iskeleti, alınamazsa sonsuz yükleme yerine neden ve yeniden dene
    return (
      <div className="space-y-4">
        <PageHeader title={t('ayarlar.baslik')} description={t('ayarlar.aciklama')} />
        {data.isError ? (
          <ErrorState className={CARD} title={t('ayarlar.alinamadi')} error={data.error} onRetry={() => void data.refetch()} retrying={data.isFetching} />
        ) : (
          <div role="status" aria-label={t('ayarlar.yukleniyor')} className="space-y-4">
            <Skeleton className="h-36 rounded-[var(--r-card)]" />
            <div className="grid gap-4 xl:grid-cols-2">
              <Skeleton className="h-80 rounded-[var(--r-card)]" />
              <Skeleton className="h-80 rounded-[var(--r-card)]" />
            </div>
          </div>
        )}
      </div>
    );
  }
  const set = (patch: Partial<Settings>) => setS({ ...s, ...patch });
  const mode = serviceModeOf(s);
  const uyariKartiBasligi = buyukBas([barKarti && t('ayarlar.uyari.bar'), odaKarti && t('ayarlar.uyari.karaoke'), boot.integrations.localStamps && t('ayarlar.uyari.damga'), t('ayarlar.uyari.uyarilar')].filter(Boolean).join(', '), dil);
  // QR + self servis sitenin masa QR'ıyla çalışır: site bağı olmayan kasada seçenek yok (DS-2; seçiliyse görünür kalır)
  const modes = SERVICE_MODES.filter((m) => m !== 'qr_self' || !!boot.integrations.laffogatoUrl || m === mode);
  // İlk Z numarası yalnız değiştiyse denetlenir (sunucu da öyle): zincir geri alınmaz
  const lastZ = zChain.data ? (zChain.data.lastZ ?? 0) : null;
  // Şube kimliği lafmaliyet'le aynı kuralda (docs/03-ENTEGRASYON.md §4): yanlış kimlik günü yanlış şubeye yazar
  // Şubesiz kasa (null) seçene dek hata yok: kayıt şube alanını göndermez
  const branchError = s.branchId === null || /^[a-z][a-z0-9-]{1,23}$/.test(s.branchId) ? null : t('ayarlar.sube.hata');
  const zError =
    s.zNoStart != null && s.zNoStart !== data.data?.zNoStart ? (s.zNoStart < 1 ? t('ayarlar.z.enAz') : lastZ != null && s.zNoStart <= lastZ ? t('ayarlar.z.geri', { son: lastZ }) : null) : null;
  // Alarm uyarıdan önce gelirse sarı hiç görünmez (bar ekranı önce alarma bakar): alanda hata, Kaydet göndermez
  const kitchenError = s.kitchenAlarmMinutes <= s.kitchenWarnMinutes ? t('ayarlar.bar.alarmHata') : null;

  // Servis modu seçilince hemen uygulanır (yalnız bu alan gider): kasalar açılış verisiyle birlikte yenilenir
  const chooseMode = async (next: ServiceMode) => {
    if (next === mode || modeBusy) return;
    setModeBusy(next);
    try {
      await put('/admin/settings', { serviceMode: next });
      setS((cur) => (cur ? { ...cur, serviceMode: next } : cur));
      // Önbellek sunucuyla aynı kalsın: sonraki yenileme yeni nesne getirip taslağı yeniden kurmasın
      qc.setQueryData<Settings>(['admin', 'settings'], (d) => (d ? { ...d, serviceMode: next } : d));
      toast.ok(t('ayarlar.mod.secildi', { mod: modAdi(t, next) }));
      qc.invalidateQueries({ queryKey: ['bootstrap'] });
    } catch (e) {
      toast.err(errorMessage(e));
    } finally {
      setModeBusy(null);
    }
  };

  const save = async () => {
    if (saving) return;
    // Yalnız sunucudaki tabandan farklı alanlar gider: başka cihazın arada kaydettiği alan ezilmez, denetim kaydı yalnız
    // değişeni yazar (uç `patchOf`, eksik alan dokunulmaz kalır). Senkron anahtarları ayrı yetkiyle (Site ve lafmaliyet
    // ekranı) değişir; servis modu seçilince kendisi kaydedilir; müşteri ekranı kendi ekranında (Yönetim › Müşteri
    // ekranı): açılıştaki kopyası geri yazılıp oradaki kaydı ezmesin
    const was = base.current;
    const rest = Object.fromEntries(
      Object.entries(s).filter(([k, v]) => k !== 'menuAutoSync' && k !== 'onlineOrdersSync' && k !== 'serviceMode' && k !== 'customerDisplay' && JSON.stringify(v) !== JSON.stringify(was?.[k])),
    );
    // Gönderilecek fark yoksa istek gitmez (boş kayıt denetime düşmesin): taslak tabana döner
    if (!Object.keys(rest).length) {
      if (was) setS({ ...was, serviceMode: s.serviceMode });
      return;
    }
    // Alanın altında hata yazarken kayıt gitmez ("kaydedildi" ile hata yan yana kalmasın); sunucu da reddeder
    if (kitchenError) {
      // uyari-kodsuz: form
      toast.err(t('ayarlar.bar.alarmKayitHata'));
      return;
    }
    if (branchError) {
      // uyari-kodsuz: form
      toast.err(t('ayarlar.sube.gecersiz'));
      return;
    }
    // Kilitli şube kimliği (lafmaliyet bu kasanın gününü kabul etti) patronun ayrıca onayıyla değişir: onay ayar değil,
    // yalnız bu kayıtla gider. Patron dışındakine sunucu zaten "yalnız patron" der
    const branchChange = typeof rest.branchId === 'string' ? { to: rest.branchId } : null;
    const accepted = branchLock.data?.acceptedBranch ?? null;
    if (branchChange && patron && branchLock.data?.locked && branchChange.to !== accepted) {
      const ok = await confirmDialog({
        title: t('ayarlar.sube.onay.baslik'),
        body: accepted ? t('ayarlar.sube.onay.metinSubeli', { sube: accepted, yeni: branchChange.to }) : t('ayarlar.sube.onay.metin', { yeni: branchChange.to }),
        confirmLabel: t('ayarlar.sube.onay.dugme'),
        tone: 'danger',
      });
      if (!ok) return;
      rest.confirmBranchChange = true;
    }
    setSaving(true);
    try {
      const sent = s;
      // Kayıt ucu kaydedilen ayarları döndürür (GET ile aynı biçim): taslak onunla yeniden kurulur. Ayrı bir yenileme
      // başarısız olsa ya da çevrimdışı diye duraklasa önbellekteki eski ayarlar taslağı geri alırdı
      const saved = await put<Settings>('/admin/settings', rest);
      toast.ok(t('ayarlar.kaydedildi'));
      // Kaydedilen taslak sunucunun biçimini alır (kırpılan metin "kaydedilmemiş" kalmasın); kayıt sürerken yapılan
      // değişiklikler korunur. Taban önce yazılır: önbellek değişince çalışan eşitleme taslağa dokunmaz
      base.current = saved;
      qc.setQueryData(['admin', 'settings'], saved);
      setS((cur) => (cur ? rebaseDraft(sent, cur, saved) : saved));
      void qc.invalidateQueries({ queryKey: ['bootstrap'] });
      if (branchChange) void qc.invalidateQueries({ queryKey: ['sync', 'branch-lock'] });
    } catch (e) {
      // Kilit sayfa açıldıktan sonra kondu (ilk gün o arada kabul edildi): not alanın altında belirir, Kaydet onay sorar
      if (e instanceof ApiError && e.code === 'branch_locked') void branchLock.refetch();
      toast.err(errorMessage(e));
    } finally {
      setSaving(false);
    }
  };
  const backupNow = async () => {
    setBackingUp(true);
    try {
      await post('/admin/backups');
      toast.ok(t('ayarlar.yedek.alindi'));
      void backups.refetch();
    } catch (e) {
      toast.err(errorMessage(e));
    } finally {
      setBackingUp(false);
    }
  };

  return (
    <div className="space-y-4">
      {/* Kaydet yalnız alttaki yapışkan şeritte, değişiklik varken (her genişlikte tek kayıt yolu) */}
      <PageHeader title={t('ayarlar.baslik')} description={t('ayarlar.aciklama')} />
      {/* Kayıtlı değerden çizilir: anahtar kapatılınca uyarı ve anahtar kaybolmaz (sayfa zıplamaz), kayıttan önce geri
          açılabilir; kapanacağı söylenir */}
      {/* Deneme modu ve "gerçek kullanıma başla" yalnız patrona (sunucu da yalnız patrona açar); patron kurulum modunu
          oradan kapatır, aşağıdaki anahtar öbür yöneticiler için */}
      {patron && !REMOTE && <DenemeCard />}
      {data.data?.demoMode && !patron && (
        <Notice tone="warn" title={s.demoMode ? t('ayarlar.kurulum.acik') : t('ayarlar.kurulum.kapanir')}>
          <p>
            {s.demoMode
              ? t('ayarlar.kurulum.acikNot')
              : t('ayarlar.kurulum.kapanirNot')}
          </p>
          {/* Uzun metin anahtarı itmesin: etiket tam genişlik, anahtar sağda */}
          <Toggle block className="mt-2" checked={s.demoMode} onChange={(v) => set({ demoMode: v })} label={t('ayarlar.kurulum.ad')} />
        </Notice>
      )}
      {/* Mağaza şubesinde servis modu yok (KP-12): satış tezgâhta, masa yok */}
      {servisModuKarti && (
      <Card title={t('ayarlar.mod.baslik')} subtitle={t('ayarlar.mod.altBaslik')}>
        <div role="radiogroup" aria-label={t('ayarlar.mod.baslik')} className={cn('grid gap-3 sm:grid-cols-2', modes.length === 4 ? 'xl:grid-cols-4' : 'xl:grid-cols-3')}>
          {modes.map((m) => {
            const on = m === mode;
            const busy = modeBusy === m;
            const Icon = MODE_ICON[m];
            return (
              <button
                key={m}
                type="button"
                role="radio"
                aria-checked={on}
                aria-busy={busy || undefined}
                disabled={!!modeBusy}
                onClick={() => void chooseMode(m)}
                className={cn(
                  // Seçim karosu (köşe 12): telefonda ikon solda, geniş ekranda üstte; seçim dairesi sağ üstte, ikonun
                  // hizasında. Seçili mürekkep kenarda (Keel `.k-picked`), ikon kuyu karosunda; uygulanırken
                  // seçilen karo soluklaşmaz, dairesinde dönen gösterge
                  'relative flex min-h-16 items-start gap-3 rounded-[var(--r-tile)] border p-3.5 pr-11 text-left transition-[background-color,border-color,box-shadow] sm:flex-col sm:pr-3.5',
                  !busy && 'disabled:opacity-60',
                  on
                    ? 'k-picked'
                    : 'border-line bg-surface shadow-[var(--shadow-control)] hover:border-[var(--admin-border-field)] hover:bg-hover',
                )}
              >
                <span
                  aria-hidden="true"
                  className={cn(
                    'grid size-9 shrink-0 place-items-center rounded-[var(--r-control)] [&>svg]:size-[18px]',
                    on ? 'bg-[var(--k-well-2)] text-ink' : 'bg-[var(--admin-panel)] text-[var(--admin-text-soft)]',
                  )}
                >
                  <Icon />
                </span>
                <span className="min-w-0">
                  <span className="block text-sm font-semibold">{modAdi(t, m)}</span>
                  <span className="mt-0.5 block text-xs leading-4 text-muted">{modIpucu(t, m)}</span>
                </span>
                {/* Boş halka alan kenarı tonunda (iki temada 3:1): seçilmemiş kutucuk düz metin kutusu gibi okunmasın */}
                <span
                  aria-hidden="true"
                  className={cn(
                    'absolute right-3.5 top-[22px] grid size-5 place-items-center rounded-full border',
                    on ? 'k-picked-dot' : 'border-[var(--admin-border-field)] bg-surface',
                    busy && 'border-transparent bg-transparent text-ink',
                  )}
                >
                  {busy ? <Loader2 className="size-4 animate-spin motion-reduce:animate-none" /> : on && <Check className="size-3.5 stroke-[2.5]" />}
                </span>
              </button>
            );
          })}
        </div>
      </Card>
      )}
      {/* Geniş ekranda iki sütun: uzun Kasa ve gün sağda iki satır boyu, solda İşletme ve fiş ile Bar ekranı alt alta.
          Nedenler beş liste yan yana olduğu için tam genişlikte, ayrı kartta (yarım kartta her liste 76 px'e iniyordu) */}
      <div className="grid items-start gap-4 xl:grid-cols-2">
        <Card title={t('ayarlar.isletme.baslik')}>
          <div className="grid gap-3">
            {/* Panelden gelen alan (TUT-1: ad ve adres tek yerden) kilitli, panelin değeriyle; kasanın kendi değeri altta saklı */}
            <Field label={t('ayarlar.isletme.ad')} hint={panelden.businessName !== undefined ? t('ayarlar.panelden') : turetildi('businessName') ? t(s.businessName ? 'ayarlar.subeden' : 'ayarlar.subedenYok') : undefined}>
              <Input value={panelden.businessName ?? s.businessName} disabled={panelden.businessName !== undefined} onChange={(e) => set({ businessName: e.target.value })} />
            </Field>
            <Field label={t('ayarlar.isletme.adres')} hint={panelden.businessAddress !== undefined ? t('ayarlar.panelden') : undefined}>
              <Input value={panelden.businessAddress ?? s.businessAddress} disabled={panelden.businessAddress !== undefined} onChange={(e) => set({ businessAddress: e.target.value })} />
            </Field>
            <Field label={t('ayarlar.isletme.telefon')} hint={panelden.businessPhone !== undefined ? t('ayarlar.panelden') : t('ayarlar.isletme.telefonIpucu')}>
              <Input value={panelden.businessPhone ?? s.businessPhone} disabled={panelden.businessPhone !== undefined} inputMode="tel" onChange={(e) => set({ businessPhone: e.target.value })} />
            </Field>
            <Field label={t('ayarlar.isletme.fisUstu')} hint={panelden.receiptHeader !== undefined ? t('ayarlar.panelden') : turetildi('receiptHeader') ? t('ayarlar.fisUstuAddan') : undefined}>
              {/* Yazılmamış fiş üstü boş alandır, işletme adı silik yazı: altına satır eklenince ad kayda geçmez. Boşaltılan
                  alan yazılmamışa döner */}
              <Textarea
                value={panelden.receiptHeader ?? (turetildi('receiptHeader') ? '' : s.receiptHeader)}
                placeholder={turetildi('receiptHeader') ? (panelden.businessName ?? s.businessName) : undefined}
                disabled={panelden.receiptHeader !== undefined}
                onChange={(e) => set({ receiptHeader: !e.target.value && s.turetilen?.includes('receiptHeader') && data.data ? data.data.receiptHeader : e.target.value })}
              />
            </Field>
            <Field label={t('ayarlar.isletme.fisAlti')} hint={panelden.receiptFooter !== undefined ? t('ayarlar.panelden') : t(masali ? 'ayarlar.isletme.fisAltiIpucu' : 'ayarlar.isletme.fisAltiIpucuMagaza')}>
              <Textarea value={panelden.receiptFooter ?? s.receiptFooter} disabled={panelden.receiptFooter !== undefined} onChange={(e) => set({ receiptFooter: e.target.value })} />
            </Field>
            <Toggle
              block
              checked={s.receiptCustomerName}
              onChange={(v) => set({ receiptCustomerName: v })}
              label={t('ayarlar.isletme.musteriAdi')}
              hint={t(masali ? 'ayarlar.isletme.musteriAdiIpucu' : 'ayarlar.isletme.musteriAdiIpucuMagaza')}
            />
            <Toggle block checked={s.receiptVat !== false} onChange={(v) => set({ receiptVat: v })} label={t('ayarlar.isletme.kdv')} hint={t('ayarlar.isletme.kdvIpucu')} />
            {/* Boy ayarları bir arada, kendi bölümünde: kasadaki boy adı ve lafmaliyet'e giden adın boy eki, her alan kendi
                etiketiyle. Mağazada boy yok */}
            {boylarKarti && (
              <Group title={t('ayarlar.boy.baslik')}>
                <div className="grid grid-cols-2 gap-3">
                  <Field label={t('ayarlar.boy.m')}>
                    <Input value={s.sizeLabels.M} onChange={(e) => set({ sizeLabels: { ...s.sizeLabels, M: e.target.value } })} />
                  </Field>
                  <Field label={t('ayarlar.boy.l')}>
                    <Input value={s.sizeLabels.L} onChange={(e) => set({ sizeLabels: { ...s.sizeLabels, L: e.target.value } })} />
                  </Field>
                  <Field label={t('ayarlar.boy.mEki')}>
                    <Input value={s.posSizeSuffix.M} onChange={(e) => set({ posSizeSuffix: { ...s.posSizeSuffix, M: e.target.value } })} />
                  </Field>
                  <Field label={t('ayarlar.boy.lEki')}>
                    <Input value={s.posSizeSuffix.L} onChange={(e) => set({ posSizeSuffix: { ...s.posSizeSuffix, L: e.target.value } })} />
                  </Field>
                </div>
              </Group>
            )}
          </div>
        </Card>
        {/* Üç bölüm: kasa ekranı (başlıksız, kartın adı söyler), gün sonu ve Z, ödeme ve kilit. Anahtarlar sayfanın
            öteki anahtarları gibi yazı solda, anahtar sağda */}
        <Card title={t('ayarlar.kasa.baslik')} className="xl:row-span-2">
          <div className="grid gap-3">
            <Toggle block checked={s.requireDayOpen} onChange={(v) => set({ requireDayOpen: v })} label={t('ayarlar.kasa.gunAcik')} />
            <Toggle block checked={s.keepAwake} onChange={(v) => set({ keepAwake: v })} label={t('ayarlar.kasa.uyanik')} hint={barKarti ? t('ayarlar.kasa.uyanikBar') : t('ayarlar.kasa.uyanikIpucu')} />
            {/* Kasa içi asistan (KEL-4): varsayılan kapalı; çalışması için AsilPOS Uzaktan bağlı olmalı (docs/ASISTAN-SES.md) */}
            <Toggle block checked={!!s.asistan} onChange={(v) => set({ asistan: v })} label={t('ayarlar.kasa.asistan')} hint={t('ayarlar.kasa.asistanIpucu')} />
            {/* Görsel sitenin fotoğrafıdır (ProductPanel yalnız site bağlıyken çizer): site bağı olmayan kasada anahtar yok (DS-2) */}
            {!!boot.integrations.laffogatoUrl && (
              <Toggle block checked={s.productImages} onChange={(v) => set({ productImages: v })} label={t('ayarlar.kasa.gorsel')} hint={t('ayarlar.kasa.gorselIpucu')} />
            )}
            {/* Ürün kartı ve boy düğmesi: hemen ekler ya da seçenek penceresini açar (seçenek profili, docs/02-PLAN.md) */}
            {/* Mağaza şubesinde seçenek grubu yok (KP-12): satır görünmez, kayıtlı değer yerinde (etkisi zaten yok) */}
            {seceneklerKarti && (
            <div>
              <div className="mb-1.5 text-[13px] font-medium text-ink-2">{t('ayarlar.secenek.baslik')}</div>
              <Segmented
                wrap
                label={t('ayarlar.secenek.baslik')}
                value={s.askOptions === 'hep' ? 'hep' : 'zorunlu'}
                onChange={(askOptions) => set({ askOptions })}
                options={[
                  { value: 'zorunlu', label: t('ayarlar.secenek.zorunlu') },
                  { value: 'hep', label: t('ayarlar.secenek.hep') },
                ]}
              />
              <p className="mt-1.5 text-xs text-muted">
                {s.askOptions === 'hep'
                  ? t('ayarlar.secenek.hepNot')
                  : t('ayarlar.secenek.zorunluNot')}
              </p>
            </div>
            )}
            <Group title={t('ayarlar.gunSonu.baslik')}>
              {/* Banknot banknot sayım (sahibin isteği, 30 Kasım 2026; varsayılan kapalı): kapalıyken Günü aç, gün sonu,
                  Kasayı devret ve Kasa föyünde yalnız toplam nakit girilir */}
              <Toggle
                block
                checked={!!s.banknoteCount}
                onChange={(v) => set({ banknoteCount: v })}
                label={t('ayarlar.gunSonu.banknot')}
                hint={t('ayarlar.gunSonu.banknotIpucu')}
              />
              <div>
                {/* Kapanış saati hatırlatması (sahibin isteği): kapanışa 30 dakika kala gün açıksa gün sonu yetkisi olanın
                    ekranında sağ altta "Gün sonu al" kartı. Müdür de değiştirir; kapalıyken saat kilitli */}
                <Toggle
                  block
                  checked={s.closingTime != null}
                  onChange={(v) => set({ closingTime: v ? closingDraft.current : null })}
                  label={t('ayarlar.kapanis.ad')}
                  hint={t('ayarlar.kapanis.ipucu', { gece: t('ayarlar.geceIpucu') })}
                />
                {/* Açılır liste, iş günü sırasıyla (KASA-24S): dokunmatik kasada saat alanı gece yarısından sonrasını
                    belirsiz bırakıyordu ("01:00 olunca yapamıyoruz", sahip 2 Ara 2026). Kayıt biçimi aynı ("SS:DD") */}
                <label className="mt-2 flex items-center gap-2 text-sm text-muted">
                  {t('ayarlar.kapanis.kisa')}
                  <Select
                    value={s.closingTime ?? closingDraft.current}
                    disabled={s.closingTime == null}
                    aria-label={t('ayarlar.kapanis.saat')}
                    onChange={(e) => {
                      if (!/^\d{2}:\d{2}$/.test(e.target.value)) return;
                      closingDraft.current = e.target.value;
                      set({ closingTime: e.target.value });
                    }}
                    className="tabular w-40"
                  >
                    {closingOptions(s.closingTime ?? closingDraft.current).map((o) => (
                      <option key={o.deger} value={o.deger}>
                        {o.gece ? t('ayarlar.gece', { saat: o.deger }) : o.deger}
                      </option>
                    ))}
                  </Select>
                </label>
              </div>
              <div>
                <Toggle block checked={s.autoDayEnd} onChange={(v) => set({ autoDayEnd: v })} label={t('ayarlar.otoGunSonu.ad')} hint={t(masali ? 'ayarlar.otoGunSonu.ipucu' : 'ayarlar.otoGunSonu.ipucuMagaza', { gece: t('ayarlar.geceIpucu') })} />
                {/* Saat "06:00" diye seçilir (çıplak "6" saat mi, kaçta mı belli değildi); anahtar kapalıyken kilitli, gün sonu
                    o saatte alınıyormuş gibi görünmez. Anahtarın yazısının altında, onunla aynı hizadan */}
                <label className="mt-2 flex items-center gap-2 text-sm text-muted">
                  {t('ayarlar.otoGunSonu.kisa')}
                  <Select value={String(s.autoDayEndHour)} disabled={!s.autoDayEnd} aria-label={t('ayarlar.otoGunSonu.saat')} onChange={(e) => set({ autoDayEndHour: Number(e.target.value) })} className="tabular w-40">
                    {autoHourOptions(s.autoDayEndHour).map((o) => (
                      <option key={o.dakika} value={String(o.dakika / 60)}>
                        {o.gece ? t('ayarlar.gece', { saat: o.deger }) : o.deger}
                      </option>
                    ))}
                  </Select>
                </label>
              </div>
              <div>
                <Field
                  label={t('ayarlar.sube.ad')}
                  hint={
                    ladmin
                      ? t('ayarlar.sube.konsol', { ad: ladmin.sube.ad })
                      : boot.integrations.laffogatoUrl
                        ? t('ayarlar.sube.ipucuSite')
                        : t('ayarlar.sube.ipucu')
                  }
                  error={branchError}
                >
                  <Input
                    readOnly={!!ladmin}
                    value={s.branchId ?? ''}
                    // Şubesiz kasada alan boşaltılırsa yine şubesiz (kayıt göndermez); şubesi olanda boş kimlik hata
                    onChange={(e) => {
                      const v = branchSlug(e.target.value);
                      set({ branchId: v === '' && base.current?.branchId == null ? null : v });
                    }}
                    placeholder="marina"
                    autoCapitalize="none"
                    spellCheck={false}
                    aria-describedby={branchLock.data?.locked ? 'branch-lock-info' : undefined}
                    className="sm:max-w-60"
                  />
                </Field>
                {s.branchId === null && (
                  <p className="mt-1.5 flex items-start gap-1.5 text-xs text-muted" data-sube-yok>
                    <span>{t('ayarlar.sube.yok')}</span>
                  </p>
                )}
                {/* lafmaliyet bir günü kabul ettiyse: yanlış değişiklik sonraki günleri başka şubeye yazar. Kayıtta onay sorulur */}
                {branchLock.data?.locked && (
                  <p id="branch-lock-info" className="mt-1.5 flex items-start gap-1.5 text-xs text-muted">
                    <Lock aria-hidden="true" className="mt-px size-3.5 shrink-0" />
                    <span>
                      {branchLock.data.acceptedBranch
                        ? branchLock.data.acceptedBranch !== branchLock.data.branchId
                          ? t('ayarlar.sube.kilit.farkli', { sube: branchLock.data.acceptedBranch, kimlik: String(branchLock.data.branchId) })
                          : t('ayarlar.sube.kilit.ayni', { sube: branchLock.data.acceptedBranch })
                        : t('ayarlar.sube.kilit.kabul')}
                    </span>
                  </p>
                )}
              </div>
              <div>
                <Field label={t('ayarlar.z.ilk')} hint={t('ayarlar.z.ilkIpucu')} error={zError}>
                  <Input
                    value={s.zNoStart == null ? '' : String(s.zNoStart)}
                    onChange={(e) => {
                      const digits = e.target.value.replace(/\D/g, '').slice(0, 8);
                      set({ zNoStart: digits === '' ? null : Number(digits) });
                    }}
                    inputMode="numeric"
                    pattern="[0-9]*"
                    placeholder={lastZ == null ? undefined : lastZ > 0 ? t('ayarlar.z.bosSon') : t('ayarlar.z.bosBir')}
                    aria-describedby="z-chain-info"
                    className="tabular text-right sm:max-w-60"
                  />
                </Field>
                {/* Yüklenirken ya da alınamazsa "yok" yazılmaz */}
                {lastZ == null && !zChain.isError ? (
                  <Skeleton className="mt-2 h-3.5 w-52 rounded" />
                ) : (
                  <p id="z-chain-info" className="tabular mt-1.5 text-xs text-muted">
                    {lastZ == null ? t('ayarlar.z.alinamadi') : `${lastZ ? t('ayarlar.z.son', { z: lastZ }) : t('ayarlar.z.gunYok')} · ${t('ayarlar.z.siradaki', { z: nextZNo(lastZ, zError ? data.data?.zNoStart : s.zNoStart) })}`}
                  </p>
                )}
              </div>
            </Group>
            <Group title={t('ayarlar.odemeKilit.baslik')}>
              <Field label={t('ayarlar.hizliNakit', { simge: paraSimgesi() })}>
                <LinesTextarea value={s.quickCash} format={formatQuickCash} parse={parseQuickCash} onChange={(quickCash) => set({ quickCash })} className={LIST_AREA} />
              </Field>
              {/* İkisinin açıklaması da alanın altında: etiketler tek satır kalır, alanlar her genişlikte aynı hizada */}
              <div className="grid grid-cols-2 gap-3">
                {/* Servis ücreti Türkiye kafesinin (KP-12): oranı Türkiye KDV'siyle, masa siparişine biner */}
                {servisUcretiKarti && (
                  <Field label={t('ayarlar.servisUcreti')} hint={t('ayarlar.servisUcretiIpucu')}>
                    <NumberInput commitOnChange value={s.serviceRate} min={0} max={30} fallback={0} onCommit={(serviceRate) => set({ serviceRate })} />
                  </Field>
                )}
                <Field label={t('ayarlar.kilit')} hint={t('ayarlar.kilitIpucu')}>
                  <NumberInput commitOnChange value={s.autoLockMinutes} min={0} max={120} fallback={0} onCommit={(autoLockMinutes) => set({ autoLockMinutes })} />
                </Field>
              </div>
            </Group>
          </div>
        </Card>
        {/* Eşik adı ne olacağını söyler (sarı, kırmızı, uyarı, alarm); açıklamalar alanın altında, etiketler tek satır.
            Üç bölüm: bar ekranı ve fiş süreleri, karaoke odası, uyarılar */}
        <Card title={uyariKartiBasligi}>
          <div className="grid gap-3">
            {/* Bar ekranı olmayan işletme kapatır (operatör 20 Kas 2026): sipariş bara gitmez, adisyonda "Bara gönder"
                yerine "Kaydet", Bar menüden kalkar; fiş süreleri o zaman kullanılmaz */}
            {barKarti && (
              <>
                <Toggle
                  block
                  checked={s.barEnabled}
                  onChange={(v) => set({ barEnabled: v })}
                  label={t('ayarlar.bar.ad')}
                  hint={t('ayarlar.bar.ipucu')}
                />
                <div className="grid grid-cols-2 gap-3">
                  <Field label={t('ayarlar.bar.uyari')} hint={t('ayarlar.bar.uyariIpucu')}>
                    <NumberInput commitOnChange value={s.kitchenWarnMinutes} min={1} max={120} onCommit={(kitchenWarnMinutes) => set({ kitchenWarnMinutes })} />
                  </Field>
                  <Field label={t('ayarlar.bar.alarm')} hint={t('ayarlar.bar.alarmIpucu')} error={kitchenError}>
                    <NumberInput commitOnChange value={s.kitchenAlarmMinutes} min={1} max={240} onCommit={(kitchenAlarmMinutes) => set({ kitchenAlarmMinutes })} />
                  </Field>
                </div>
              </>
            )}
            {odaKarti && (
            <Group title={t('ayarlar.oda.baslik')}>
              <div className="grid grid-cols-2 gap-3">
                <Field label={t('ayarlar.oda.adim')}>
                  <NumberInput commitOnChange value={s.roomBillingStepMinutes} min={1} max={120} onCommit={(roomBillingStepMinutes) => set({ roomBillingStepMinutes })} />
                </Field>
                <Field label={t('ayarlar.oda.enAz')}>
                  <NumberInput commitOnChange value={s.roomMinimumMinutes} min={0} max={600} fallback={0} onCommit={(roomMinimumMinutes) => set({ roomMinimumMinutes })} />
                </Field>
              </div>
            </Group>
            )}
            <Group title={boot.integrations.localStamps ? t('ayarlar.uyari.damgali') : t('ayarlar.uyari.baslik')}>
              <div className="grid grid-cols-2 gap-3">
                {/* Yerel damga kartı varsayılan kapalı, site bağlantısı kuruluyken hiç yok (tek sadakat programı uygulamada) */}
                {boot.integrations.localStamps && (
                  <Field label={t('ayarlar.uyari.damgaHedef')}>
                    <NumberInput commitOnChange value={s.stampGoal} min={1} max={50} onCommit={(stampGoal) => set({ stampGoal })} />
                  </Field>
                )}
                <Field label={t('ayarlar.uyari.indirim')} hint={t('ayarlar.uyari.indirimIpucu')}>
                  <NumberInput commitOnChange value={s.alertDiscountPct} min={1} max={100} onCommit={(alertDiscountPct) => set({ alertDiscountPct })} />
                </Field>
                <Field label={t('ayarlar.uyari.kasaFarki', { simge: paraSimgesi() })}>
                  <TlInput value={s.alertCashDiffKurus} onCommit={(alertCashDiffKurus) => set({ alertCashDiffKurus })} />
                </Field>
              </div>
            </Group>
          </div>
        </Card>
      </div>
      <Card title={t('ayarlar.neden.baslik')} subtitle={t('ayarlar.neden.altBaslik')}>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5">
          <Field label={t('ayarlar.neden.iptal')}>
            <LinesTextarea value={s.voidReasons} format={lines} parse={fromLines} onChange={(voidReasons) => set({ voidReasons })} className={LIST_AREA} />
          </Field>
          <Field label={t('ayarlar.neden.ikram')}>
            <LinesTextarea value={s.compReasons} format={lines} parse={fromLines} onChange={(compReasons) => set({ compReasons })} className={LIST_AREA} />
          </Field>
          <Field label={t('ayarlar.neden.odenmez')} hint={t(masali ? 'ayarlar.neden.odenmezIpucu' : 'ayarlar.neden.odenmezIpucuMagaza')}>
            <LinesTextarea value={s.odenmezReasons} format={lines} parse={fromLines} onChange={(odenmezReasons) => set({ odenmezReasons })} className={LIST_AREA} />
          </Field>
          <Field label={t('ayarlar.neden.zayi')} hint={t(masali ? 'ayarlar.neden.zayiIpucu' : 'ayarlar.neden.zayiIpucuMagaza')}>
            <LinesTextarea value={s.zayiReasons} format={lines} parse={fromLines} onChange={(zayiReasons) => set({ zayiReasons })} className={LIST_AREA} />
          </Field>
          <Field label={t('ayarlar.neden.indirim')} hint={t('ayarlar.neden.indirimIpucu')}>
            <LinesTextarea value={s.discountReasons} format={lines} parse={fromLines} onChange={(discountReasons) => set({ discountReasons })} className={LIST_AREA} />
          </Field>
          <Field label={t('ayarlar.neden.yuzde')} hint={t('ayarlar.neden.yuzdeIpucu')}>
            <NumberInput commitOnChange value={s.discountPresetPct} min={0} max={100} fallback={0} onCommit={(discountPresetPct) => set({ discountPresetPct })} />
          </Field>
        </div>
      </Card>
      {/* Günler arası iade süresi (KP-17a): yalnız mağazada iade açıkken; kafede kart da istek de yok */}
      {iadeKarti && <IadeSuresiKarti />}
      {/* Ürün bul'da stok adedi (KS35; S-03): yalnız mağazada stok defteri açıkken; kafede kart da istek de yok */}
      {stokKarti && <UrunBulAdetKarti />}
      <Card
        title={t('ayarlar.yedek.baslik')}
        subtitle={t('ayarlar.yedek.altBaslik', { gun: s.backupKeep })}
        actions={
          <Button size="sm" icon={<DatabaseBackup className="size-4" />} loading={backingUp} onClick={() => void backupNow()}>
            {t('ayarlar.yedek.simdi')}
          </Button>
        }
      >
        <div className="grid gap-4 text-sm">
          {/* Yedeğin yeri ve elle kopyalama hatırlatması kartın içindeki karoda (köşe 12, soluk zemin): liste ya da boş
              durum altında kalır */}
          <div className="flex items-start gap-3 rounded-[var(--r-tile)] bg-[var(--admin-surface-2)] p-3">
            <IconBox>
              <FolderOpen />
            </IconBox>
            <p className="min-w-0 pt-1 text-[13px] leading-5 text-muted">
              {backups.data?.dir && (
                <>
                  {parcala(t('ayarlar.yedek.klasor'), { klasor: <code className={CODE}>{backups.data.dir}</code> })}{' '}
                </>
              )}
              {t('ayarlar.yedek.kopyala')}
            </p>
          </div>
          {backups.isPending ? (
            <ListSkeleton rows={3} className="rounded-[var(--r-tile)] border border-line" />
          ) : backups.isError && !backups.data ? (
            <ErrorState compact className="rounded-[var(--r-tile)] border border-line" title={t('ayarlar.yedek.alinamadi')} error={backups.error} onRetry={() => void backups.refetch()} retrying={backups.isFetching} />
          ) : !backups.data?.files.length ? (
            <EmptyState bare icon={<HardDrive />} title={t('ayarlar.yedek.yok')}>
              {t('ayarlar.yedek.yokNot')}
            </EmptyState>
          ) : (
            // Satır: ikon karosu, dosya adı (en yenisinde "Son yedek" rozeti), sağda zamanı ve boyu; telefonda zaman adın
            // altına, adın hizasından iner (sunucu en yeniden eskiye sıralar)
            <ul className="divide-y divide-[var(--admin-divider)] overflow-hidden rounded-[var(--r-tile)] border border-line">
              {backups.data.files.slice(0, 8).map((f, i) => (
                <li key={f.name} className="flex flex-wrap items-center gap-x-3 gap-y-0.5 px-3 py-2.5">
                  <IconBox>
                    <DatabaseBackup />
                  </IconBox>
                  <span className="flex min-w-0 flex-1 flex-wrap items-center gap-x-2 gap-y-1">
                    <span className="min-w-0 break-all font-medium text-[var(--admin-text)]">{f.name}</span>
                    {i === 0 && <Badge tone="success">{t('ayarlar.yedek.son')}</Badge>}
                  </span>
                  <span className="tabular shrink-0 text-[13px] max-sm:w-full max-sm:pl-10">
                    {tarihSaat(f.at, dil)} <span className="text-muted">· {(f.size / 1048576).toLocaleString(dilEtiketi(dil), { maximumFractionDigits: 1 })} MB</span>
                  </span>
                </li>
              ))}
            </ul>
          )}
        </div>
      </Card>
      {!REMOTE && <PrinterCard />}
      {!REMOTE && <CloudBackupCard />}
      {!REMOTE && <UpdateCard />}
      {/* Kasa bilgisayarı modu: yalnız Windows kurulumunda görünür (kart kendisi gizlenir) */}
      {!REMOTE && <KasaBilgisayariCard />}
      {dirty && (
        // Kaydet şeridi zeminde yüzen kart (kartların hizasında, köşe 18, hafif kalkık gölge): kenara taşan negatif pay
        // yok, telefonda kabın 8 px payını aşmaz. Ev çubuğu payını telefonda altındaki sekme çubuğu (AppShell) alır
        <div className="sticky bottom-3 z-10 flex items-center gap-3 rounded-[var(--r-card)] border border-[var(--card-line)] bg-[var(--admin-surface)] px-4 py-3 shadow-[var(--shadow-lift)] sm:px-5">
          {/* Telefonda yazı yalnız ekran okuyucuya: iki düğmenin yanında iki satıra kırılıyordu. Sarı nokta: kaydedilmemiş */}
          <span className="flex items-center gap-2 text-[13px] text-[var(--admin-text-soft)] max-sm:sr-only">
            <span aria-hidden="true" className="size-2 shrink-0 rounded-full bg-[var(--admin-warning)]" />
            {t('ayarlar.kaydedilmemis')}
          </span>
          <span className="flex-1" />
          <Button disabled={saving} onClick={() => data.data && setS({ ...data.data, serviceMode: s.serviceMode })}>
            {t('ayarlar.vazgec')}
          </Button>
          <Button variant="primary" icon={<Save className="size-4" />} loading={saving} onClick={() => void save()}>
            {t('ayarlar.kaydet')}
          </Button>
        </div>
      )}
    </div>
  );
}

/**
 * "Ürün bul'da stok adedini göster" (KS35; sahibin kararı S-03, mağaza): satış ekranının arama sonuçlarında eldeki adet.
 * Varsayılan açık; anahtar hemen yazar (`PUT /urunler/stok-adedi`, denetim kaydına girer). Panelde açık sayım varken
 * sunucu adedi zaten vermez (kör sayım)
 */
function UrunBulAdetKarti() {
  const t = useT();
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ['urunler', 'stok-adedi'], queryFn: () => get<{ goster: boolean }>('/urunler/stok-adedi') });
  const [busy, setBusy] = useState(false);
  const yaz = async (goster: boolean) => {
    setBusy(true);
    try {
      qc.setQueryData(['urunler', 'stok-adedi'], await put<{ goster: boolean }>('/urunler/stok-adedi', { goster }));
      toast.ok(t(goster ? 'stok.urunBul.acildi' : 'stok.urunBul.kapandi'));
    } catch (e) {
      toast.err(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Card title={t('stok.urunBul.baslik')}>
      {q.isPending ? (
        <Skeleton className="h-11 w-40" />
      ) : q.isError ? (
        <ErrorState compact title={t('stok.urunBul.alinamadi')} error={q.error} onRetry={() => void q.refetch()} retrying={q.isFetching} />
      ) : (
        <Toggle block checked={q.data.goster} disabled={busy} onChange={(v) => void yaz(v)} label={t('stok.urunBul.goster')} hint={t('stok.urunBul.not')} />
      )}
    </Card>
  );
}

/**
 * İade süresi (KP-17a, mağaza): önceki günlerin fişinden iade bu kadar gün içinde kasiyerle yapılır; daha eskisi yalnız
 * yetkili onayıyla ("süre dışı"). Ayar kaydından ayrı uçla yazılır (`PUT /iade/ayar`, denetim kaydına girer)
 */
function IadeSuresiKarti() {
  const t = useT();
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ['iade', 'ayar'], queryFn: () => get<IadeAyarDTO>('/iade/ayar') });
  const [gun, setGun] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const deger = gun ?? q.data?.sureGun ?? null;
  const kaydet = async () => {
    if (deger == null) return;
    setBusy(true);
    try {
      await put('/iade/ayar', { sureGun: deger });
      await qc.invalidateQueries({ queryKey: ['iade', 'ayar'] });
      setGun(null);
      toast.ok(t('iade.ayar.kaydedildi'));
    } catch (e) {
      toast.err(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Card title={t('iade.ayar.baslik')}>
      {q.isPending ? (
        <Skeleton className="h-11 w-40" />
      ) : q.isError ? (
        <ErrorState compact title={t('iade.ayar.alinamadi')} error={q.error} onRetry={() => void q.refetch()} retrying={q.isFetching} />
      ) : (
        <div className="flex flex-wrap items-end gap-3">
          <Field label={t('iade.ayar.sure')} hint={t('iade.ayar.not')} className="min-w-0 flex-1 sm:max-w-sm">
            <NumberInput commitOnChange value={deger ?? IADE_SURESI_EN_AZ} min={IADE_SURESI_EN_AZ} max={IADE_SURESI_EN_COK} onCommit={(v) => setGun(v)} />
          </Field>
          <Button variant="primary" icon={<Save className="size-4" />} loading={busy} disabled={gun == null || gun === q.data?.sureGun} onClick={() => void kaydet()}>
            {t('iade.ayar.kaydet')}
          </Button>
        </div>
      )}
    </Card>
  );
}
