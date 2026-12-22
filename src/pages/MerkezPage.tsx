import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { RefreshCw, Send } from 'lucide-react';
import { useEffect, useState } from 'react';
import type { LicenseState } from '@shared/lisans';
import { fmtDateTime } from '@shared/time';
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
import { useHesapT } from '@/lib/dil';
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
const licenseLabel = (r: Row) => (r.lisans.durum === 'bekliyor' && r.lisans.state === 'deneme' ? 'Onay bekliyor' : r.lisans.state === 'aktif' ? (r.lisans.soon ? 'Yakında bitiyor' : 'Aktif') : r.lisans.state === 'deneme' ? 'Deneme' : r.lisans.state === 'uyari' ? 'Uyarı' : 'Satış kapalı');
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
function sentText(r: SendResult): string {
  const surum = r.surum ? ` (${r.surum})` : '';
  const kip = [
    r.kipEngeli ? `${r.kipEngeli} dükkâna gönderilmedi: son sürüm bu dükkânın menü kaynağını ya da şube profilini bilmiyor` : '',
    r.sabit ? `${r.sabit} dükkânın sürümü sabit; önce sabitlemeyi kaldırın` : '',
  ]
    .filter(Boolean)
    .join('. ');
  if (!r.istenen && !r.guncel && kip) return kip;
  if (!r.istenen && r.guncel) return `En güncel sürüm zaten kurulu${surum}; güncelleme gönderilmedi${kip ? `. ${kip}` : ''}`;
  const sent = `${r.istenen} dükkâna gönderildi; kasada "Şimdi" ya da "Gün sonunda" sorulacak`;
  return [r.guncel ? `${sent}. ${r.guncel} dükkân zaten en güncel sürümde${surum}` : sent, kip].filter(Boolean).join('. ');
}

/**
 * Sabitlemenin açıklaması: "0.4.1 sürümüne dönüldü (Ayşe, 1 Ara 23:10). Neden: …". Kurulu sürümden yeni bir sürüm
 * seçildiyse ("Bu sürümde kalsın") kasanın ona gün kapalıyken geçeceği yazılır
 */
function sabitMetni(s: NonNullable<Row['sabit']>, kuruluBuild?: number | null): string {
  const ileri = !s.donus && kuruluBuild != null && s.build > kuruluBuild;
  const ne = s.donus ? (s.donuldu ? `${s.surum || s.build} sürümüne dönüldü` : `${s.surum || s.build} sürümüne dönülüyor`) : ileri ? `Seçilen sürüm: ${s.surum || s.build}` : `Sabit sürüm: ${s.surum || s.build}`;
  return `${ne} (${[s.kim, fmtDateTime(s.at)].filter(Boolean).join(', ')})${s.neden ? `. Neden: ${s.neden}` : ''}. ${ileri ? 'Kasa bu sürüme gün kapalıyken geçer ve orada kalır' : 'Otomatik güncelleme bu sürümde kalır'}`;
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
  const qc = useQueryClient();
  const simdi = row.bag ?? '';
  const [secim, setSecim] = useState(simdi);
  // Kasa bu arada kendisi bağlandıysa seçim ona uyar
  useEffect(() => setSecim(simdi), [simdi]);
  const yaz = useMutation({
    mutationFn: () => post('/merkez/bag', { id: row.id, sube: secim || null }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: merkezQuery.queryKey });
      toast.ok(secim ? `Kasa ${secim} şubesine bağlandı; birkaç dakika içinde gönderir` : 'Bağ kaldırıldı; kasa bir sonraki gönderiminde yeniden bağlanır');
    },
    onError: (e) => toast.err(errorMessage(e)),
  });
  const onayla = async () => {
    const ad = row.ad || 'Adsız dükkân';
    const tamam = await confirmDialog({
      title: secim ? `${ad}: ${secim} şubesine bağlansın mı?` : `${ad}: bağ kaldırılsın mı?`,
      body: secim
        ? `Bu kasanın özetini, raporlarını ve bulut yedeklerini yalnız ${secim} şubesinin anahtarı açar${simdi ? `; ${simdi} şubesinin kasası artık açamaz` : ''}`
        : 'Dükkân hiçbir şubeye bağlı kalmaz; kasa bir sonraki gönderiminde kendi şubesine yeniden bağlanır',
      confirmLabel: secim ? 'Bağla' : 'Bağı kaldır',
      // Bağlamak bir şey silmez; bağı kaldırmak kırmızı kalır
      tone: secim ? 'primary' : 'danger',
    });
    if (tamam) yaz.mutate();
  };
  return (
    <div className="grid gap-2 border-t border-[var(--admin-divider)] pt-4">
      <Label className="mb-0">Uzaktan bağı</Label>
      <div className="flex flex-wrap items-center gap-2">
        <Select value={secim} onChange={(e) => setSecim(e.target.value)} aria-label="Uzaktan bağı" className="min-w-0 flex-[1_1_12rem]">
          <option value="">{simdi ? 'Bağı kaldır' : 'Bağlı değil'}</option>
          {[...new Set([...subeler, ...(simdi ? [simdi] : [])])].map((s) => (
            <option key={s} value={s}>
              {s}
            </option>
          ))}
        </Select>
        <Button variant="secondary" loading={yaz.isPending} disabled={secim === simdi} onClick={() => void onayla()}>
          {secim || !simdi ? 'Bağla' : 'Bağı kaldır'}
        </Button>
      </div>
      <p className="text-pretty text-[13px] leading-5 text-muted">
        {simdi ? `Bu kasanın özeti, raporları ve bulut yedeği ${simdi} şubesinin. Yanlışsa doğru şubeyi seçin` : 'Kasa ilk gönderiminde kendi bağlanır. Kasada "şubenize bağlanamadı" yazıyorsa şubeyi seçin'}
      </p>
    </div>
  );
}

function EditDialog({ row, enYeni, bagSubeleri, onClose }: { row: Row; enYeni: Data['enYeni']; bagSubeleri: string[]; onClose: () => void }) {
  const qc = useQueryClient();
  const [ad, setAd] = useState(row.ad ?? '');
  const [kod, setKod] = useState(row.kod ?? '');
  const [lisans, setLisans] = useState<Row['lisans']['durum']>(row.lisans.durum);
  const [bitis, setBitis] = useState(row.lisans.bitis ?? '');
  const [mod, setMod] = useState<Row['mod']>(row.mod);
  // Sürüm bölümü hesabın dilinde (SurumBolumu)
  const hesapT = useHesapT();
  // Bu dükkânın kasası (seçili şubeden bağımsız): sürüm bölümünün verisi. Uç sahip değilse ya da kasa bağlı değilse bölüm yok
  const panelQ = useQuery({ ...dukkanPaneliSorgusu(row.id), retry: false });
  const panel = panelQ.data;
  const save = useMutation({
    mutationFn: () => post('/merkez/kurulum', { id: row.id, ad, kod, lisans, bitis: lisans === 'aktif' ? bitis || null : undefined, mod }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: merkezQuery.queryKey });
      toast.ok('Kaydedildi; dükkân birkaç dakika içinde alır');
      onClose();
    },
  });
  // Şimdi güncelle: kasa bir sonraki bağlantısında (en geç 5 dakika) yeni sürümü denetler ve indirir; gün açıksa gün
  // sonundan sonra kurar. Sürüm daha yeni bir derlemeye sabitlendiyse ("Bu sürümde kalsın") o derleme kurulur
  const update = useMutation({
    mutationFn: () => post<SendResult>('/merkez/simdi-guncelle', { ids: [row.id] }),
    onSuccess: (r) => {
      void qc.invalidateQueries({ queryKey: merkezQuery.queryKey });
      toast.ok(!r.istenen && (r.guncel || r.kipEngeli || r.sabit) ? sentText(r) : sabitIleri ? `İstendi; dükkân seçilen sürümü (${sabit?.surum || sabit?.build}) gün kapalıyken kurar` : 'İstendi; dükkân birkaç dakika içinde denetler, gün kapalıyken kurar');
    },
    onError: (e) => toast.err(errorMessage(e)),
  });
  // Sürüm sabitlemesini kaldır: Merkez hedefi olağan yoldan verir, kasa kendisindekini de kaldırır (önceki sürüme dönülen
  // eski kasa sabitlemeyi bilmez; onu Merkez tutuyordu)
  const unpin = useMutation({
    mutationFn: () => post('/merkez/sabit-kaldir', { id: row.id }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: merkezQuery.queryKey });
      void qc.invalidateQueries({ queryKey: kontrolAnahtari.hepsi });
      toast.ok('Sabitleme kaldırıldı; dükkân olağan güncellemeye döner');
    },
    onError: (e) => toast.err(errorMessage(e)),
  });
  // Sürüm bölümünün komutu bu dükkânın kasasına (seçili şube başka olsa da): bulutta ve kasada aynı denetimler
  const gonder = async (istek: KomutIstegi) => {
    const r = await komutGonder({ ...istek, hedef: row.id }, row.id);
    void qc.invalidateQueries({ queryKey: kontrolAnahtari.hepsi });
    void qc.invalidateQueries({ queryKey: merkezQuery.queryKey });
    const sira = siraMetni(istek.tur, kasaCevrimici(panel?.kasa?.sonGorulme, Date.now()), false, hesapT);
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
      title={row.ad || 'Adsız dükkân'}
      subtitle={`Kuruluş ${fmtDateTime(row.createdAt)}`}
      footer={
        <div className="grid grid-cols-2 gap-2 sm:flex sm:justify-end">
          <Button onClick={onClose}>Vazgeç</Button>
          <Button variant="primary" loading={save.isPending} onClick={() => save.mutate()}>
            Kaydet
          </Button>
        </div>
      }
    >
      <div className="grid gap-5 px-5 pb-6 pt-4 sm:px-6">
        <Field label="Dükkânın adı">
          <Input value={ad} maxLength={60} onChange={(e) => setAd(e.target.value)} placeholder="Örn. Tuzla" />
        </Field>
        <Field label="Şube kodu" hint="Harf, rakam ve tire; en çok 12 karakter. Fişin başlığında yazılır">
          <Input value={kod} maxLength={12} autoCapitalize="characters" spellCheck={false} onChange={(e) => setKod(e.target.value.toUpperCase())} placeholder="Örn. TZL" />
        </Field>
        {/* Düğme grubu <label> (Field) içine girmez: etikete dokunmak ilk düğmeye tıklardı (SettingsAdmin gibi). Segment
            alanlarla aynı genişlikte, seçenekler eşit (telefonda da sola yapışık kalmaz) */}
        <div className="grid gap-2">
          <Label className="mb-0">Lisans</Label>
          <Segmented
            label="Lisans"
            value={lisans}
            onChange={setLisans}
            className={SEGMENT_TAM}
            options={[
              { value: 'bekliyor', label: 'Onay bekliyor' },
              { value: 'aktif', label: 'Aktif' },
              { value: 'pasif', label: 'Pasif' },
            ]}
          />
        </div>
        {lisans === 'aktif' && (
          <Field label="Son gün" hint="Boş bırakılırsa süresiz">
            <Input type="date" value={bitis} onChange={(e) => setBitis(e.target.value)} />
          </Field>
        )}
        <p className="text-pretty text-[13px] leading-5 text-muted">
          Bitişe 14 gün kala dükkânda uyarı çıkar. Pasif ya da süresi dolan lisansta önce uyarı, 7 gün sonra yeni satış kapanır; kasa internete ulaşamıyorsa satış hiç kapanmaz, yalnız uyarı
          kalır. Kayıtlar, raporlar ve tahsilat hep açık
        </p>
        <div className="grid gap-2 border-t border-[var(--admin-divider)] pt-4">
          <Label className="mb-0">Güncelleme</Label>
          <Segmented
            label="Güncelleme"
            value={mod}
            onChange={setMod}
            className={SEGMENT_TAM}
            options={[
              { value: 'elle', label: 'Ben gönderince' },
              { value: 'otomatik', label: 'Otomatik' },
            ]}
          />
          <p className="text-pretty text-[13px] leading-5 text-muted">{mod === 'otomatik' ? 'Yeni sürüm çıkınca kendiliğinden gider' : 'Siz gönderince gider'}</p>
        </div>
        {/* Sabitleme Sürüm bölümünde de yazılı (kaldırma düğmesiyle): bölüm görünmüyorsa (eski kasa) burada */}
        {sabit && !surumGorunur && (
          <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
            <span className="min-w-0 flex-[1_1_14rem] text-pretty text-[13px] leading-5 text-muted">{sabitMetni(sabit, row.build)}</span>
            <Button variant="secondary" loading={unpin.isPending} onClick={() => unpin.mutate()}>
              Sabitlemeyi kaldır
            </Button>
          </div>
        )}
        <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
          <Button variant="secondary" icon={<RefreshCw className="size-4" />} loading={update.isPending} disabled={row.istekBekliyor || current || blocked || (!!sabit && !sabitIleri)} onClick={() => update.mutate()}>
            Şimdi güncelle
          </Button>
          <span className="min-w-0 flex-[1_1_14rem] text-pretty text-[13px] leading-5 text-muted">
            {row.istekBekliyor
              ? 'İstendi; dükkân bir sonraki bağlantısında alacak'
              : sabitIleri
                ? `Seçilen sürüm ${sabit!.surum || sabit!.build} kurulur (son sürüm değil); gün açıksa gün sonundan sonra`
                : current
                  ? `En güncel sürüm bu${enYeni ? ` (${enYeni.version})` : ''}; yeni sürüm çıkınca gönderilebilir`
                  : sabit
                    ? 'Sürüm sabit; güncellemek için önce sabitlemeyi kaldırın'
                    : blocked
                      ? row.kipEngeli
                      : 'Dükkân birkaç dakika içinde yeni sürümü denetler; gün açıksa gün sonundan sonra kurar'}
          </span>
        </div>
        {bagSubeleri.length > 0 && <UzaktanBagi row={row} subeler={bagSubeleri} />}
        {save.isError && <Notice tone="danger">{errorMessage(save.error)}</Notice>}
        {panel && surumGorunur && <SurumBolumu kap="bolum" panel={panel} neden={(tur) => islemNedeni(panel, tur)} genel={null} gonder={gonder} dukkan={row.ad ?? undefined} />}
      </div>
    </Modal>
  );
}

/** Pencerede segment alanlarla aynı genişlikte; seçenekler kalan yeri paylaşır, yazısından dar olmaz (320 px'te de sığar) */
const SEGMENT_TAM = 'flex w-full [&>button]:grow';

const PUSH_TEXT: Record<PushState, string> = {
  acik: "Bu telefon bildirim alıyor: büyük iptal ve ikram, kasa farkı, uzun internet kesintisi, kapanış saati, güncelleme, Pavo gün sonu sorunları ve Asil yönetim paneline gitmeyen gün sonu",
  kapali: 'Önemli olaylar bu telefona bildirim olarak gelsin. Eşikler kasada: Yönetim › Ağ ve uzaktan erişim',
  'ana-ekran': 'iPhone’da önce Paylaş › Ana Ekrana Ekle ile siteyi ana ekrana ekleyin, oradan açıp bildirimleri açın',
  engelli: 'Bu tarayıcıda bildirim izni kapalı; telefonun ayarlarından açın',
  desteklenmiyor: 'Bu tarayıcı bildirim desteklemiyor',
};

/** Bu telefonda bildirimler: aç, deneme gönder, kapat */
function PushCard({ readOnly }: { readOnly: boolean }) {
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
      toast.err(e instanceof Error ? e.message : errorMessage(e));
    } finally {
      setBusy(false);
      setState(await pushState().catch(() => 'desteklenmiyor' as const));
    }
  };
  if (!state) return null;
  return (
    <Card title="Telefon bildirimleri" actions={state === 'acik' ? <Badge tone="success" dot>Açık</Badge> : undefined}>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-3 p-5">
        <p className="min-w-0 flex-[1_1_16rem] text-pretty text-sm text-muted">{PUSH_TEXT[state]}</p>
        {state === 'kapali' && (
          <Button variant="primary" loading={busy} disabled={readOnly} onClick={() => void run(enablePush, 'Bildirimler bu telefonda açıldı')}>
            Bu telefonda aç
          </Button>
        )}
        {state === 'acik' && (
          <div className="flex flex-wrap gap-2">
            <Button variant="secondary" loading={busy} onClick={() => void run(() => post('/uzaktan/bildirim/dene'), 'Deneme bildirimi gönderildi')}>
              Deneme gönder
            </Button>
            <Button variant="ghost" disabled={busy} onClick={() => void run(disablePush, 'Bildirimler bu telefonda kapandı')}>
              Kapat
            </Button>
          </div>
        )}
      </div>
    </Card>
  );
}

/** Dükkân satırı: seçim kutusu, ad ve durum; satıra basınca ayarlar */
function ShopRow({ row, selected, onToggle, onOpen, readOnly }: { row: Row; selected: boolean; onToggle: () => void; onOpen: () => void; readOnly: boolean }) {
  return (
    <li className="flex items-center gap-1 border-b border-[var(--admin-divider)] last:border-b-0">
      <label className="grid size-11 shrink-0 cursor-pointer place-items-center pl-2" title="Seç">
        <input type="checkbox" checked={selected} disabled={readOnly} onChange={onToggle} aria-label={`${row.ad || 'Adsız dükkân'} seç`} className="size-5 accent-[var(--admin-primary)] pointer-fine:size-4" />
      </label>
      <button type="button" onClick={onOpen} disabled={readOnly} className="flex min-h-[64px] min-w-0 flex-1 flex-wrap items-center gap-x-4 gap-y-1.5 py-3 pr-5 text-left disabled:cursor-default">
        <span className="min-w-0 flex-[1_1_12rem] max-sm:basis-full">
          <span className="flex items-center gap-2">
            <span aria-hidden="true" className={cn('size-2 shrink-0 rounded-full', row.online ? 'bg-[var(--admin-success)]' : 'bg-[var(--admin-border-strong)]')} />
            <span className="truncate font-semibold">{row.ad || 'Adsız dükkân'}</span>
            {row.kod && <span className="shrink-0 text-[13px] font-medium text-muted">{row.kod}</span>}
          </span>
          {row.bag && <span className="mt-0.5 block text-[13px] leading-5 text-muted">Uzaktan bağı: {row.bag}</span>}
          {/* Kurulu derleme ve bağlantı ayrı satırlarda: telefonda cümle ortasından kırılmaz */}
          <span className="mt-0.5 block text-[13px] leading-5 text-muted">
            <SurumEtiketi surum={row.surum} build={row.build} />
          </span>
          <span className="block text-[13px] leading-5 text-muted">{row.online ? (row.gunAcik == null ? 'Çevrimiçi' : row.gunAcik ? 'Çevrimiçi · gün açık' : 'Çevrimiçi · gün kapalı') : row.lastSeen ? `Son görülme ${fmtDateTime(row.lastSeen)}` : 'Hiç bağlanmadı'}</span>
        </span>
        <span className="flex flex-wrap items-center gap-1.5">
          {row.bekleyen && <Badge tone="info">Güncelleme gönderilmedi</Badge>}
          {/* Kanalın son sürümü dükkânın menü kipini bilmiyor (menü Asil yönetim panelinden): gönderilmez, nedeni üstünde */}
          {row.kipEngeli && (
            <Badge tone="warning" title={row.kipEngeli} className="max-w-full whitespace-normal">
              Son sürüm bu dükkâna gönderilmez
            </Badge>
          )}
          {row.istekBekliyor && <Badge tone="info">Güncelleme istendi</Badge>}
          {/* Sürüm sabit: önceki sürüme dönüldüyse "X sürümüne dönüldü"; kim, ne zaman, neden ipucunda */}
          {row.sabit && (
            <Badge tone="warning" title={sabitMetni(row.sabit, row.build)} className="max-w-full whitespace-normal">
              {row.sabit.donus && row.sabit.donuldu
                ? `${row.sabit.surum || row.sabit.build} sürümüne dönüldü`
                : !row.sabit.donus && row.build != null && row.sabit.build > row.build
                  ? `Seçilen sürüm: ${row.sabit.surum || row.sabit.build}`
                  : (
                      <>
                        Sürüm <Terim ad="sürüm sabitleme">sabit</Terim>: {row.sabit.surum || row.sabit.build}
                      </>
                    )}
            </Badge>
          )}
          {/* Gönderilen güncelleme varsa onun adımı (Gönderildi 22:20 → Kasa aldı · gün sonunda kurulacak → Kuruluyor →
              Kuruldu 22:41 · sürüm … / Kurulamadı: …); yoksa güncelleme durumu: Güncel / Kasada seçim bekliyor / Sorun çıktı */}
          {row.gonderim ? (
            <Badge tone={row.gonderim.ton} title={row.guncelleme?.mesaj} className="max-w-full whitespace-normal">
              {row.gonderim.etiket}
            </Badge>
          ) : row.guncelleme && (
            <Badge tone={updateTone(row.guncelleme.durum)} title={row.guncelleme.mesaj}>
              {row.guncelleme.etiket}
            </Badge>
          )}
          {/* Güncelleme kurulumun kök dosyalarını ya da kısayollarını yenileyemedi: kasada AsilPOS-Kur.cmd yeniden çalıştırılır */}
          {row.guncelleme?.kurulumUyari && (
            <Badge tone="warning" title={row.guncelleme.kurulumUyari}>
              Kurulumu yenileyin
            </Badge>
          )}
          <Badge tone={licenseTone(row)} dot title={row.lisans.message}>
            {licenseLabel(row)}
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
    // indirir; gün açıksa kasada "Şimdi güncelle / Gün sonunda güncelle" sorulur, gün kapalıysa hemen kurulur
    mutationFn: (ids: string[]) => post<SendResult>('/merkez/simdi-guncelle', { ids }),
    onSuccess: (r) => {
      setPicked(new Set());
      void qc.invalidateQueries({ queryKey: merkezQuery.queryKey });
      toast.ok(sentText(r));
    },
    onError: (e) => toast.err(errorMessage(e)),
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
      leafLabel="Merkez"
      float
      hero={
        d
          ? [
              { label: 'Dükkân', value: rows.length },
              { label: 'Çevrimiçi', value: rows.filter((r) => r.online).length, tone: rows.length && rows.every((r) => r.online) ? ('ok' as const) : undefined },
              ...(d.enYeni ? [{ label: 'Son sürüm', value: d.enYeni.version }] : []),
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
              Merkez
            </span>
          }
          subtitle="AsilPOS kurulumlarınız: dükkânlar, lisanslar ve güncellemeler"
          actions={
            // Tek dükkân varken seçmeye gerek yok; birden çok dükkânda önce seçilir
            <Button variant="primary" ring disabled={!targets.length || readOnly} loading={send.isPending} onClick={() => send.mutate(targets)}>
              <Send aria-hidden="true" className="size-4" />
              {picked.size ? `Güncellemeyi şimdi gönder (${picked.size})` : 'Güncellemeyi şimdi gönder'}
            </Button>
          }
        />
        {readOnly && <Notice tone="info">Örnek görünüm: kafe bağlanınca gerçek dükkânlar burada görünür</Notice>}
        {!readOnly && d?.enYeni && allCurrent && (
          <Notice tone="success" title={`En güncel sürüm bu: ${d.enYeni.version}`}>
            {chosen.length > 1 ? 'Seçilen dükkânların hepsinde' : 'Dükkânda'} en güncel sürüm kurulu; gönderilecek güncelleme yok. Yeni sürüm çıkınca burada görünür
          </Notice>
        )}
        {!readOnly && d?.enYeni && blockedChosen.length > 0 && targets.length === 0 && (
          <Notice tone="warn" title={`Son sürüm ${d.enYeni.version} gönderilmez`}>
            {blockedChosen[0]!.kipEngeli}
          </Notice>
        )}
        {d?.enYeni && waiting.length > 0 && (
          <Notice
            tone="info"
            title={`Yeni sürüm hazır: ${d.enYeni.version}`}
            action={
              !readOnly && (
                <Button size="sm" variant="secondary" onClick={() => setPicked(new Set(waiting.map((r) => r.id)))}>
                  Bekleyenleri seç
                </Button>
              )
            }
          >
            {d.enYeni.not ? `${d.enYeni.not} · ` : ''}
            {waiting.length} dükkâna henüz gönderilmedi
          </Notice>
        )}
        <Card title="Dükkânlar" subtitle={rows.length ? `${rows.length} kurulum · ${rows.filter((r) => r.online).length} çevrimiçi` : undefined}>
          {q.isPending ? (
            <div className="grid gap-3 p-5">
              <Skeleton className="h-12" />
              <Skeleton className="h-12" />
            </div>
          ) : q.isError && !d ? (
            <ErrorState compact title="Dükkânlar alınamadı" error={q.error} onRetry={() => void q.refetch()} retrying={q.isFetching} />
          ) : rows.length === 0 ? (
            <EmptyState compact title="Henüz dükkân yok">
              AsilPOS kurulan bilgisayar internete bağlanınca burada "Onay bekliyor" olarak görünür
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
