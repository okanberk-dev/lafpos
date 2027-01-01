import { useInfiniteQuery } from '@tanstack/react-query';
import {
  AlertOctagon,
  AlertTriangle,
  Bike,
  CalendarDays,
  ChefHat,
  ClipboardList,
  Cloud,
  Clock,
  Coffee,
  CreditCard,
  Download,
  Globe,
  Info,
  KeyRound,
  LayoutGrid,
  type LucideIcon,
  MonitorSmartphone,
  PackageCheck,
  PlugZap,
  QrCode,
  Receipt,
  ReceiptText,
  Settings2,
  ShieldCheck,
  Timer,
  UserRound,
  Users,
  Wallet,
} from 'lucide-react';
import { useMemo, useState } from 'react';
import { tl } from '@shared/money';
import { addDays, fmtDateLong, fmtTime, isCalendarDate, istanbulParts } from '@shared/time';
import { ayarIletisi } from '@shared/settings-labels';
import { DENETIM_CSV_GUN, denetimCsvAraligi } from '@shared/report-csv';
import { Badge, Card, CARD, EmptyState, PageHeader, SearchField, Segmented, StatusTabs, Timeline, type TimelineItem } from '@/components/admin/ui';
import { Field, Input, Select } from '@/components/ui/Field';
import { Button } from '@/components/ui/Button';
import { ErrorState, ListSkeleton } from '@/components/ui/misc';
import { ApiError, errorMessage, get, getToken } from '@/lib/api';
import { PERIOD_LABELS, type PeriodKey, periodLabel, periodRange } from '@/lib/period';
import { uyariMetni } from '@/lib/anomali-metni';
import { etkinMagaza } from '@/lib/sunucu-metni';
import { kisaGun } from '@/lib/rapor-bicim';
import { toast } from '@/lib/toast';
import { cevir, doldur, magazaAnahtari } from '@shared/dil';
import { type Dil, type DilAnahtari, parcala, useDilDegeri, useT } from '@/lib/dil';
import { fold } from '@/lib/shell';

interface AuditRow {
  id: number;
  at: number;
  action: string;
  severity: 'info' | 'uyari' | 'alarm';
  message: string;
  amount: number | null;
  userName: string | null;
  approverName: string | null;
  /** Kaydın ayrıntısı: ciro dışı kayıtlarında tür (`kind`: ikram, odenmez, zayi) ve kişi */
  data?: { kind?: string } | null;
}

/**
 * Sunucunun yazdığı eylem kodunun Türkçe adı (`grep -rn "action: '" server`). Ham kod (`order.bill`) ekranda
 * gösterilmez: burada olmayan kod önekinin genel adını alır (PREFIX_LABEL), o da yoksa etiket hiç çizilmez.
 */
const ACTION_LABEL: Record<string, string> = {
  'asistan.sesli': 'Sesli asistan',
  'asistan.yazili': 'Yazılı asistan',
  'auth.global_lock': 'Giriş kilidi',
  'auth.pin_lock': 'PIN kilidi',
  'ayar.baglanti': 'Bağlantı bilgileri',
  'ayar.platform-anahtar': 'Platform anahtarı',
  'ayar.platform-sinama': 'Platform bağlantı sınaması',
  'ayar.yazici': 'Fiş yazıcısı',
  'bildirim.dustu': 'Telefon bildirimi gitmedi',
  'cash.giris': 'Kasaya giriş',
  'cash.harcama': 'Kasadan harcama',
  'cash.shift_count': 'Vardiya sayımı',
  'cash.teslim': 'Kasa teslimi',
  'customer.collect': 'Açık hesap tahsilatı',
  'customer.collect_void': 'Tahsilat iptali',
  'customer.stamps': 'Damga hediyesi',
  'day.auto_skip': 'Otomatik gün sonu',
  'day.close': 'Gün sonu',
  'day.count': 'Kasa sayımı',
  'day.open': 'Gün açılışı',
  'day.open_attempt': 'Gün açma denemesi',
  'day.close_attempt': 'Gün sonu denemesi',
  'day.recount': 'Yeniden sayım',
  'day.reopen': 'Günü yeniden açma',
  'delivery.done': 'Teslim',
  'delivery.undo': 'Teslimi geri alma',
  'deneme.bitir': 'Gerçek kullanıma başlama',
  'stok.geri_getir': 'Eksik stok belgelerini geri getirme',
  'etiket.basim': 'Etiket basımı',
  'etiket.raf': 'Alttaki etiket duruyor',
  'etiket.yazici': 'Etiket yazıcısı',
  'floor.layout': 'Masa planı',
  'item.comp': 'İkram',
  'item.discount': 'Kalem indirimi',
  'item.discount_removed': 'İndirim kaldırma',
  'item.odenmez': 'Ödenmez',
  'item.price_override': 'Elle fiyat',
  'item.uncomp': 'İkramı geri alma',
  'item.void': 'Kalem iptali',
  'item.zayi': 'Zayi',
  'kasa.bakim': 'Kasa penceresi bakımı',
  'ag.adres': 'Kasanın ağ adresi',
  'kitchen.undo': 'Hazır geri alındı',
  'menu.baglandi': 'Ürün panele bağlandı',
  'menu.category': 'Kategori',
  'menu.happy': 'Happy hour',
  'menu.kaynak': 'Menünün kaynağı',
  'menu.option_price': 'Seçenek fiyatı',
  'menu.option_sold_out': 'Seçenek tükendi / açıldı',
  'menu.price': 'Fiyat değişikliği',
  'menu.product': 'Ürün',
  'menu.product_delete': 'Ürün kaldırma',
  'menu.product_groups': 'Seçenek grubu bağı',
  'menu.sync': 'Menü eşitleme',
  'menu.refresh': 'Menü yenilendi',
  'method.collect_via': 'Yemek kartı tahsilat yolu',
  'method.reference': 'İşlem kodu ayarı',
  'okc.apply_failed': 'Yazarkasa işlenemedi',
  'okc.credit_limit': 'Açık hesap sınırı',
  'okc.eod': 'Cihaz gün sonu (banka)',
  'okc.store_copy': 'İşyeri nüshası',
  'okc.underpaid': 'Eksik ödeme',
  'okc.uyari_onay': 'Yazarkasa uyarısı kapatıldı',
  'online.gone': 'Online sipariş',
  'online.line_cancelled': 'Online kalem iptali',
  'online.line_restored': 'Online kalem geri geldi',
  'online.outcome': 'Sitede iptal ya da iade',
  'online.paid_at_till': 'Kasada ödenen online sipariş',
  'online.stage_rejected': 'Online aşama siteye yazılamadı',
  'order.bill': 'Hesap yazdırma',
  'order.cancel': 'Adisyon iptali',
  'order.comp': 'İkram',
  'order.discount': 'İndirim',
  'order.discount_removed': 'İndirim kaldırma',
  'order.gift_receipt': 'Hediye fişi yazdırma',
  'order.merge': 'Birleştirme',
  'order.move': 'Masa taşıma',
  'order.numarator': 'Numaratör',
  'order.odenmez': 'Ödenmez',
  'order.park': 'Satış bekletme',
  'order.recall': 'Bekleyen satışı geri çağırma',
  'order.reopen': 'Yeniden açma',
  'order.refund_items': 'Kalem iadesi',
  'order.release': 'Ödemesiz bara gönderme',
  'order.split': 'Hesap bölme',
  'order.transfer': 'Aktarma',
  'order.waiter': 'Garson değişikliği',
  'order.zayi': 'Zayi',
  'payment.off_device': 'Başka POS’ta kart',
  'payment.refund': 'Ödeme iptali',
  'payment.reference_reuse': 'İşlem kodu yeniden kullanıldı',
  'platform.accept': 'Platform kabulü',
  'platform.auto_accept': 'Otomatik kabul',
  'platform.auto_skip': 'Otomatik kabul edilmedi',
  'platform.notify_retry': 'Reddedilen aşama yeniden denendi',
  'platform.poll_failed': 'Platform yoklanamadı',
  'platform.poll_recovered': 'Platform bağlantısı düzeldi',
  'platform.product_map': 'Ürün eşleme',
  'platform.reject': 'Platform reddi',
  'platform.reject_try': 'Platform reddi denemesi',
  'platform.settings': 'Platform ayarı',
  'platform.settle': 'Platform ödemesi',
  'platform.store_open_failed': 'Restoran platformda açılamadı',
  'platform.store_opened': 'Restoran platformda açıldı',
  'product.available': 'Satışta',
  'product.sold_out': 'Tükendi',
  'role.permissions': 'Rol yetkileri',
  'settings.servis_modu': 'Servis modu',
  'settings.update': 'Ayar değişikliği',
  'settings.z_start': 'İlk Z numarası',
  'sync.lafmaliyet_backfill': 'Asil paneline aktarım',
  'sync.lafmaliyet_failed': "Gün sonu Asil yönetim paneline gitmedi",
  'sync.lafmaliyet_rejected': 'Asil yönetim paneli gün sonunu reddetti',
  'table.qr_created': 'Masa QR',
  'table.qr_rotated': 'Masa QR yenileme',
  'user.create': 'Personel ekleme',
  'user.pin_conflict': 'PIN çakışması',
  'user.update': 'Personel düzenleme',
  'uzaktan.imza': 'Uzaktan isteği doğrulanamadı',
  'uzaktan.red': 'Uzaktan istek reddi',
};

const PREFIX_LABEL: Record<string, string> = {
  asistan: 'Asistan',
  auth: 'Giriş',
  ayar: 'Ayar',
  cash: 'Kasa hareketi',
  customer: 'Müşteri',
  day: 'Gün',
  delivery: 'Teslimat',
  floor: 'Masa planı',
  item: 'Kalem',
  kasa: 'Kasa penceresi',
  kitchen: 'Mutfak',
  menu: 'Menü',
  okc: 'Yazarkasa',
  online: 'Online sipariş',
  order: 'Adisyon',
  payment: 'Ödeme',
  platform: 'Paket platformu',
  product: 'Ürün',
  role: 'Rol yetkileri',
  room: 'Oda sayacı',
  settings: 'Ayar',
  sync: 'Senkron',
  table: 'Masa',
  // Mesai kaldırıldı (4 Kas 2026); eski kayıtlar (time.in, time.edit…) adıyla okunur kalır
  time: 'Mesai',
  user: 'Personel',
  uzaktan: 'Uzaktan',
};

/**
 * Kaydın konusu ikonla (önekten): olağan kayıt (bilgi) nötr dairede konusunun ikonuyla, kasadaki ve yönetimdeki ekranın
 * ikonu neyse o (kasa cüzdan, ürün fincan, platform motosiklet, yazarkasa, site bağlantısı...); uyarı ve alarm konusundan
 * bağımsız kendi işaretiyle ve renginde kalır (önem konudan önce gelir). Bilinmeyen önek bilgi işareti alır
 */
const PREFIX_ICON: Record<string, LucideIcon> = {
  auth: KeyRound,
  ayar: Settings2,
  cash: Wallet,
  customer: UserRound,
  day: CalendarDays,
  delivery: PackageCheck,
  floor: LayoutGrid,
  item: ReceiptText,
  kasa: MonitorSmartphone,
  kitchen: ChefHat,
  menu: Coffee,
  okc: MonitorSmartphone,
  online: Globe,
  order: Receipt,
  payment: CreditCard,
  platform: Bike,
  product: Coffee,
  role: ShieldCheck,
  room: Timer,
  settings: Settings2,
  sync: PlugZap,
  table: QrCode,
  time: Clock,
  user: Users,
  uzaktan: Cloud,
};

/** Ciro dışı kaydı geri alma tek kod (`item.uncomp`); adı kaydın türünden (ödenmez ve zayi de geri alınır) */
const UNCOMP_LABEL: Record<string, string> = { ikram: 'İkramı geri alma', odenmez: 'Ödenmezi geri alma', zayi: 'Zayiyi geri alma' };

const actionLabelTr = (a: Pick<AuditRow, 'action' | 'data'>): string | null =>
  (a.action === 'item.uncomp' ? UNCOMP_LABEL[a.data?.kind ?? ''] : undefined) ?? ACTION_LABEL[a.action] ?? PREFIX_LABEL[a.action.split('.')[0]] ?? null;

/**
 * Eylemin adı ekranın dilinde (KS37): Türkçede yukarıdaki listeler, başka dilde sözlükte aynı kodla (`denetim.eylem.`,
 * `denetim.onek.`, `denetim.geriAlma.`; Türkçeleri bu listelerle aynı). Hangi adın seçildiği iki dilde aynı kuralla
 */
function actionLabel(a: Pick<AuditRow, 'action' | 'data'>, dil: Dil): string | null {
  if (dil === 'tr') return actionLabelTr(a);
  const kind = a.data?.kind ?? '';
  const onek = a.action.split('.')[0];
  const k =
    a.action === 'item.uncomp' && Object.hasOwn(UNCOMP_LABEL, kind)
      ? `denetim.geriAlma.${kind}`
      : Object.hasOwn(ACTION_LABEL, a.action)
        ? `denetim.eylem.${a.action}`
        : Object.hasOwn(PREFIX_LABEL, onek)
          ? `denetim.onek.${onek}`
          : null;
  return k ? cevir(dil, magazaAnahtari(k as DilAnahtari, etkinMagaza())) : null;
}

/**
 * Ayar kaydının iletisi Türkçe alan adlarıyla (`@shared/settings-labels` `ayarIletisi`; sunucu iletiyi de o listeyle yazar,
 * CSV aynı kuralla okur); dörtten uzun liste kısalır, tamamı (`full`) ipucunda ve aramada
 */
function settingsText(a: AuditRow): { text: string; full: string } | null {
  if (a.action !== 'settings.update') return null;
  const p = ayarIletisi(a.message);
  if (!p) return null;
  // "Patron ayarları değiştirdi"
  const { bas: head, adlar: names } = p;
  if (!names.length) return { text: head, full: head };
  const full = `${head}: ${names.join(', ')}`;
  return { full, text: names.length > 4 ? `${head}: ${names.slice(0, 3).join(', ')} ve ${names.length - 3} ayar daha` : full };
}

/** Dönem: "Son kayıtlar" (tarihsiz, bugünkü görünüm) ya da Raporlar'ın dönemleri (gün, hafta, ay, tarih seçimi) */
type Donem = 'son' | PeriodKey;
const DONEMLER: Donem[] = ['son', ...(Object.keys(PERIOD_LABELS) as PeriodKey[])];

/** Bir istekte gelen kayıt: sayfa dolarsa "Daha eski kayıtlar" bir sonrakini (imleçle) getirir */
const SAYFA = 300;

/** Takvim gününün İstanbul'daki başlangıcı (ms): ekrandaki gün başlıklarıyla aynı gün (İstanbul = UTC+3, yaz saati yok) */
const gunBasi = (date: string) => Date.parse(`${date}T00:00:00+03:00`);

/** Sayfanın son kaydından imleç (`<zaman>-<kimlik>`): sunucu bundan eskileri verir, aynı andaki kayıtlar atlanmaz */
const imlec = (a: Pick<AuditRow, 'at' | 'id'>) => `${a.at}-${a.id}`;

/**
 * Denetim kaydı: Innex zaman çizelgesi (§1.5 "Zaman çizelgesi"), önem derecesine göre sayılı sekmeler. Ekran ekranın
 * dilinde (KS37; sözlükte `denetim.`); kaydın iletisi Türkçe yazılır ve öyle durur, ekran cümleyi sözlükten kurar (`uyari.`),
 * tanınmayan cümle olduğu gibi. Açılışta son 300 kayıt
 * (bugünkü görünüm); dönem seçilince o günlerin kayıtları (takvim günü, Raporlar'ın dönem seçimiyle). "Daha eski kayıtlar"
 * sonraki 300'ü imleçle ekler; arama ve önem sekmeleri yüklenen kayıtlarda çalışır. CSV seçili dönemin (son kayıtlarda
 * yüklenenlerin) bütün kayıtlarını seçili önemle indirir (GET /admin/audit.csv)
 */
export default function AuditAdmin() {
  const t = useT();
  const dil = useDilDegeri();
  const [severity, setSeverity] = useState<'tum' | 'uyari' | 'alarm'>('tum');
  const [q, setQ] = useState('');
  const today = istanbulParts(Date.now()).date;
  const [donem, setDonem] = useState<Donem>('son');
  const [custom, setCustom] = useState(() => ({ from: today, to: today }));
  // Seçili günler (takvim günü); tarih alanı boşaltılırsa bugün, ters seçim çevrilir
  const gunler = useMemo(() => {
    if (donem === 'son') return null;
    if (donem !== 'ozel') return periodRange(donem, today);
    const from = isCalendarDate(custom.from) ? custom.from : today;
    const to = isCalendarDate(custom.to) ? custom.to : today;
    return from <= to ? { from, to } : { from: to, to: from };
  }, [donem, custom, today]);
  const aralik = gunler ? { from: gunBasi(gunler.from), to: gunBasi(addDays(gunler.to, 1)) - 1 } : null;
  const data = useInfiniteQuery({
    queryKey: ['admin', 'audit', 'liste', aralik?.from ?? null, aralik?.to ?? null],
    initialPageParam: null as string | null,
    queryFn: ({ pageParam }) =>
      get<AuditRow[]>(`/admin/audit?severity=tum&limit=${SAYFA + 1}${aralik ? `&from=${aralik.from}&to=${aralik.to}` : ''}${pageParam ? `&before=${pageParam}` : ''}`),
    // Bir fazlası istenir: gelirse daha eski kayıt var (boş sayfa için düğme çizilmez)
    getNextPageParam: (last) => (last.length > SAYFA ? imlec(last[SAYFA - 1]!) : null),
  });
  const all = useMemo(() => (data.data?.pages ?? []).flatMap((p) => p.slice(0, SAYFA)), [data.data]);
  const rows = useMemo(() => {
    const k = fold(q.trim());
    // Arama hem yazıldığı hâliyle kayıtta hem ekrandaki cümlede
    return all.filter(
      (a) => (severity === 'tum' || a.severity === severity) && (!k || fold(`${a.message} ${settingsText(a)?.full ?? ''} ${dil === 'tr' ? '' : uyariMetni(dil, settingsText(a)?.full ?? a.message, a.userName)} ${actionLabel(a, dil) ?? ''} ${a.action} ${a.userName ?? ''} ${a.approverName ?? ''}`).includes(k)),
    );
  }, [all, severity, q, dil]);

  const dahaEski = () =>
    void data.fetchNextPage().then((r) => {
      if (r.isError) toast.err(`${t('denetim.dahaEskiAlinamadi')}. ${errorMessage(r.error)}`);
    });

  // CSV: seçili dönem; son kayıtlarda yüklenen en eski kayıttan bu ana. Bitiş en yeni kayıttan önce olmaz (tabletin saati
  // kasadan geride olabilir); yüklenenler 92 günü aşıyorsa dosya son 92 güne kırpılır ve söylenir (sunucu uzununu reddeder).
  // İstek sürerken düğme kilitli (çift dokunuş iki dosya)
  const [indiriliyor, setIndiriliyor] = useState(false);
  const csvIndir = async () => {
    const oldest = all[all.length - 1];
    if (indiriliyor || !oldest) return;
    let r = aralik;
    if (!r) {
      const son = denetimCsvAraligi(all[0]!.at, oldest.at, Date.now());
      r = { from: son.from, to: son.to };
      if (son.kirpildi) toast.info(doldur(t('denetim.csvKirpildi'), { gun: DENETIM_CSV_GUN }));
    }
    setIndiriliyor(true);
    try {
      const res = await fetch(`/api/admin/audit.csv?from=${r.from}&to=${r.to}&severity=${severity}&dil=${dil}`, { headers: { authorization: `Bearer ${getToken()}` } }).catch(() => null);
      if (!res?.ok) {
        // Hata (dönem 92 günden uzun, çok kayıt) dosya olarak inmez: sunucunun iletisi ekranın dilinde
        const body = (await res?.json().catch(() => null)) as Record<string, unknown> | null;
        toast.err(res && body?.error ? errorMessage(new ApiError(res.status, String(body.error), typeof body.code === 'string' ? body.code : null, body)) : t('rapor.csvAlinamadi'));
        return;
      }
      const url = URL.createObjectURL(await res.blob());
      const a = document.createElement('a');
      a.href = url;
      a.download = (res.headers.get('content-disposition') ?? '').match(/filename="([^"]+)"/)?.[1] ?? `asilpos-${t('denetim.csv.dosya')}.csv`;
      // Belgeye bağlı bağlantı (Safari ve iOS bağsız bağlantının tıklamasını yok sayar); adres indirme başladıktan sonra bırakılır
      document.body.append(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    } finally {
      setIndiriliyor(false);
    }
  };

  // Günlere bölünür (İstanbul takvim günü): gün başlıkta bir kez ("Bugün", "Dün", "1 Kasım 2026 Pazar"), satırda yalnız saat
  const dayName = (d: string) => (d === today ? t('denetim.bugun') : d === addDays(today, -1) ? t('denetim.dun') : fmtDateLong(d, dil));
  const groups: { day: string; items: TimelineItem[] }[] = [];
  for (const a of rows) {
    const st = settingsText(a);
    const cumle = (x: string) => uyariMetni(dil, x, a.userName);
    // Kim ve ne, tek sakin satırda: "Kasa · Hesap yazdırma · onaylayan Müdür"; ileti kişinin adıyla başlıyorsa ad yinelenmez
    const meta = [a.userName && !a.message.startsWith(`${a.userName} `) ? a.userName : null, actionLabel(a, dil), a.approverName && t('denetim.onaylayan', { ad: a.approverName })].filter(Boolean).join(' · ');
    const Topic = PREFIX_ICON[a.action.split('.')[0]] ?? Info;
    const item: TimelineItem = {
      key: String(a.id),
      tone: a.severity === 'alarm' ? 'danger' : a.severity === 'uyari' ? 'warning' : 'neutral',
      icon: a.severity === 'alarm' ? <AlertOctagon /> : a.severity === 'uyari' ? <AlertTriangle /> : <Topic />,
      title: st ? <span title={st.full !== st.text ? cumle(st.full) : undefined}>{cumle(st.text)}</span> : cumle(a.message),
      // Telefonda kim ve ne saatin satırında ("19:48 · Platform kabulü"): başlık iki satıra kırılınca kayıt bir satır daha
      // uzamaz; geniş ekranda saat başlığın sağında, kim ve ne altında
      description: meta ? <span className="text-xs text-[var(--admin-text-mute)] max-sm:hidden">{meta}</span> : undefined,
      // Tutar başlık satırının sağında, saatin solunda
      time: (
        <span className="inline-flex flex-wrap items-center gap-x-2 gap-y-1">
          {a.amount != null && <Badge tone={a.severity === 'alarm' ? 'danger' : 'neutral'}>{tl(a.amount)}</Badge>}
          <span>
            {fmtTime(a.at)}
            {meta && <span className="sm:hidden"> · {meta}</span>}
          </span>
        </span>
      ),
    };
    const day = istanbulParts(a.at).date;
    const last = groups[groups.length - 1];
    if (last?.day === day) last.items.push(item);
    else groups.push({ day, items: [item] });
  }
  const query = q.trim();

  const donemAdi = (k: Donem) => (k === 'son' ? t('denetim.son') : periodLabel(k, dil));
  const donemMetni = gunler ? (gunler.from === gunler.to ? kisaGun(gunler.from, dil) : `${kisaGun(gunler.from, dil)} – ${kisaGun(gunler.to, dil)}`) : null;
  // Dönemin bütün kayıtları yüklendiyse boş sekme "bu dönemde" der; değilse yüklenen kayıtların sayısıyla
  const tur = severity === 'alarm' ? t('denetim.tur.alarm') : t('denetim.tur.uyari');

  return (
    <>
      <PageHeader
        title={t('denetim.baslik')}
        description={donemMetni ? `${t('denetim.aciklama')} · ${donemMetni}` : t('denetim.aciklama')}
        actions={
          <>
            {/* Raporlar'ın dönem seçimi: telefonda açılır liste, daha geniş ekranda segment. Sekiz dönem (Son kayıtlar da)
                yatay tablette başlığın yanına sığmaz: 1280 px'e dek kendi satırında */}
            <Select aria-label={t('rapor.donem')} value={donem} onChange={(e) => setDonem(e.target.value as Donem)} className="md:hidden">
              {DONEMLER.map((k) => (
                <option key={k} value={k}>
                  {donemAdi(k)}
                </option>
              ))}
            </Select>
            <div className="max-md:hidden max-xl:w-full">
              <Segmented label={t('rapor.donem')} value={donem} onChange={setDonem} options={DONEMLER.map((k) => ({ value: k, label: donemAdi(k) }))} className="max-xl:w-full max-xl:[&>*]:grow" />
            </div>
          </>
        }
      >
        {donem === 'ozel' && (
          <div className="mt-3 grid grid-cols-2 gap-2 sm:flex sm:items-end sm:gap-3">
            <Field label={t('rapor.baslangic')}>
              <Input type="date" value={custom.from} max={custom.to} onChange={(e) => setCustom({ ...custom, from: e.target.value })} className="sm:w-44 [[data-area=admin]_&]:pointer-fine:h-9" />
            </Field>
            <Field label={t('rapor.bitis')}>
              <Input type="date" value={custom.to} min={custom.from} onChange={(e) => setCustom({ ...custom, to: e.target.value })} className="sm:w-44 [[data-area=admin]_&]:pointer-fine:h-9" />
            </Field>
          </div>
        )}
      </PageHeader>
      <StatusTabs
        label={t('denetim.onem')}
        value={severity}
        onChange={setSeverity}
        tabs={[
          { value: 'tum', label: t('denetim.tumu'), count: all.length },
          { value: 'uyari', label: t('denetim.uyari'), count: all.filter((a) => a.severity === 'uyari').length },
          { value: 'alarm', label: t('denetim.alarm'), count: all.filter((a) => a.severity === 'alarm').length },
        ]}
      />
      <div className="mb-3 flex items-center gap-2">
        <SearchField value={q} onChange={setQ} placeholder={t('denetim.ara')} label={t('denetim.araEtiket')} />
        {all.length > 0 && (
          // Seçili dönemin ve önemin bütün kayıtları (aramadan bağımsız); telefonda yalnız simge, adı ipucunda ve okuyucuda
          <Button size="sm" icon={<Download className="size-4" />} loading={indiriliyor} onClick={() => void csvIndir()} aria-label={t('denetim.csvIndir')} title={t('denetim.csvIndir')} className="ml-auto shrink-0">
            <span className="max-sm:sr-only">{t('denetim.csvIndir')}</span>
          </Button>
        )}
      </div>
      {data.isPending ? (
        <Card>
          <ListSkeleton rows={6} className="p-0" />
        </Card>
      ) : data.isError && !data.data ? (
        <ErrorState className={CARD} title={t('denetim.alinamadi')} error={data.error} onRetry={() => void data.refetch()} retrying={data.isFetching} />
      ) : groups.length ? (
        <Card bodyClassName="[&_ol>li]:pb-4">
          <div className="space-y-6">
            {groups.map((g) => (
              <section key={g.day}>
                {/* Gün başlığı: adı, ince çizgi ve o günün kayıt sayısı (gün gün taranırken nerede olduğunu söyler) */}
                <h2 className="mb-3 flex items-center gap-3 text-[13px] font-semibold text-[var(--admin-text-soft)]">
                  <span className="shrink-0">{dayName(g.day)}</span>
                  <span aria-hidden="true" className="h-px min-w-4 flex-1 bg-[var(--admin-divider)]" />
                  <span className="shrink-0 text-xs font-medium tabular-nums text-[var(--admin-text-mute)]">{parcala(t('denetim.kayitSayisi'), { sayi: g.items.length })}</span>
                </h2>
                <Timeline items={g.items} />
              </section>
            ))}
          </div>
        </Card>
      ) : all.length === 0 ? (
        gunler ? (
          <EmptyState icon={<ClipboardList />} title={t('denetim.donemBos')}>
            {t('denetim.donemBosNot')}
          </EmptyState>
        ) : (
          <EmptyState icon={<ClipboardList />} title={t('denetim.bos')}>
            {t('denetim.bosNot')}
          </EmptyState>
        )
      ) : query ? (
        // Sonuçsuz arama: boş fincan tabağı ve aranan söz (Ürünler'deki gibi)
        <EmptyState
          art="arama"
          title={t('denetim.eslesenYok', { arama: query })}
          action={
            <Button
              onClick={() => {
                setQ('');
                setSeverity('tum');
              }}
            >
              {t('denetim.suzgeciTemizle')}
            </Button>
          }
        >
          {t('denetim.eslesenYokNot')}
        </EmptyState>
      ) : (
        // Boş Uyarı ya da Alarm sekmesi iyi haberdir: hata gibi görünmez (Genel bakış'taki "Her şey yolunda" çizimi)
        <EmptyState art="favori" title={severity === 'alarm' ? t('denetim.alarmYok') : t('denetim.uyariYok')}>
          {gunler && !data.hasNextPage ? parcala(t('denetim.donemdeDusmedi'), { tur }) : parcala(t('denetim.dusmedi'), { tur, sayi: all.length })}
        </EmptyState>
      )}
      {data.hasNextPage && !data.isPending && (
        // Sonraki 300 kayıt (imleçle): arama ve önem sekmeleri onlarda da çalışır
        <div className="mt-4 flex justify-center">
          <Button onClick={dahaEski} loading={data.isFetchingNextPage} className="max-sm:w-full">
            {t('denetim.dahaEski')}
          </Button>
        </div>
      )}
    </>
  );
}
