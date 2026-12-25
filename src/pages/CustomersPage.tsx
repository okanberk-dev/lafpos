import { keepPreviousData, useQuery, useQueryClient } from '@tanstack/react-query';
import { Cake, ChevronLeft, Gift, Mail, MapPin, Phone, Plus, Printer, Receipt, Wallet } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { paraKesri, paraSimgesi, parseTL, tl, tlPlain } from '@shared/money';
import { isCalendarDate } from '@shared/time';
import { collectConfirmFor } from '@shared/odeme-onay';
import type { BootstrapDTO, BorcluMusterilerDTO, BorcOzetiDTO } from '@shared/types';
import { Button } from '@/components/ui/Button';
import { Field, Input, SearchInput, Select, Textarea } from '@/components/ui/Field';
import { confirmDialog, promptDialog } from '@/components/ui/Confirm';
import { Modal } from '@/components/ui/Modal';
import { Badge, Card, EmptyState, ErrorState, ListSkeleton, Notice, PageHeader, Skeleton, Stat, Tabs } from '@/components/ui/misc';
import { cn } from '@/lib/cn';
import { ApiError, errorMessage, get, patch, post } from '@/lib/api';
import { withApproval } from '@/lib/approval';
import { useAuth, useCan } from '@/lib/auth';
import { useBoot } from '@/lib/boot';
import { useFinePointer, useMediaQuery } from '@/lib/hooks';
import { denemeBirakilir, newRequestId } from '@/lib/requestId';
import { fmtPhone, joinMeta, telHref } from '@/lib/text';
import { toast } from '@/lib/toast';
import { type DilAnahtari, useDilDegeri, useT } from '@/lib/dil';
import { hazirAd, nedenAdi } from '@/lib/kafe-dil';
import { IslemKoduAlani, islemKoduDurumu, islemKoduGovdesi, yineDeKullanSor } from '@/components/IslemKoduAlani';
import { useEk } from '@/lib/profilKapisi';
import { hareketNotu } from '@/lib/hesap-notu';
import { tarihSaat } from '@/lib/rapor-bicim';
import { HesapHareketleriFisi, printNow, TahsilatFisi } from '@/lib/print';

interface Customer {
  id: string;
  name: string;
  phone: string | null;
  email: string | null;
  note: string | null;
  birthday: string | null;
  balance: number;
  creditLimit: number | null;
  stamps: number;
  totalSpent: number;
  visits: number;
  lastVisitAt: number | null;
}
interface Detail {
  customer: Customer;
  ledger: { id: string; kind: 'borc' | 'tahsilat' | 'duzeltme'; amount: number; note: string | null; createdAt: number; paymentId: string | null; methodId: string | null; dayId: string | null; userId?: string | null }[];
  addresses: { id: string; title: string; address: string; note: string | null }[];
  orders: { id: string; no: number; total: number; openedAt: number; status: string; type: string }[];
}

/** Hesap hareketinin türü, sözlükten (Türkçesi eski metin) */
const LEDGER_LABEL = { borc: 'musteri.hareket.borc', tahsilat: 'musteri.hareket.tahsilat', duzeltme: 'musteri.hareket.duzeltme' } as const;
const emptyForm = () => ({ name: '', phone: '', email: '', birthday: '', note: '', creditLimit: '' });
/** Tutar alanının ipucu; tam ana birimli para biriminde (kesir 0) kuruşsuz örnekle. Metin sözlükten (KS34) */
const moneyHint = (tt: (k: DilAnahtari, d?: Record<string, string | number>) => string) =>
  paraKesri() > 0 ? tt('musteriler.tutarIpucuKesirli') : tt('musteriler.tutarIpucu', { ornek: tlPlain(125000) });
const birthdayFmt = new Intl.DateTimeFormat('tr-TR', { timeZone: 'UTC', day: 'numeric', month: 'long' });
const birthdayFmtEn = new Intl.DateTimeFormat('en-GB', { timeZone: 'UTC', day: 'numeric', month: 'long' });
/** Doğum günü yılsız: "14 Mayıs"; İngilizcede "14 May" */
const fmtBirthday = (d: string, dil: string) => (isCalendarDate(d) ? (dil === 'en' ? birthdayFmtEn : birthdayFmt).format(new Date(`${d}T12:00:00Z`)) : d);

/** Listenin sekmesi: bütün müşteriler (son gelen önce) ya da borcu olanlar (en çok borçlu önce) */
export type MusteriSekmesi = 'tumu' | 'borclu';
/** Borcu olanlar sekmesinin en çok satırı (ucun üst sınırı); daha çok borçlu varsa liste aramayla daraltılır */
export const BORCLU_SATIR = 200;

/**
 * Listenin başı: Tümü / Borcu olanlar sekmeleri (Borcu olanlar'da borçlu müşteri sayısı) ve toplam açık hesap. Toplam
 * yalnız sunucu gönderdiyse yazılır: kör kasada (`kasa.rakam` yetkisi yok) alan gelmez, satır hiç çizilmez. Özet gelmeden
 * sayı ve toplam yok
 */
export function BorcBasligi({ sekme, onSekme, ozet }: { sekme: MusteriSekmesi; onSekme: (s: MusteriSekmesi) => void; ozet: BorcOzetiDTO | undefined }) {
  const tt = useT();
  return (
    <>
      <Tabs<MusteriSekmesi>
        label={tt('musteriler.sekme')}
        size="sm"
        value={sekme}
        onChange={onSekme}
        options={[
          { value: 'tumu', label: tt('musteriler.sekme.tumu') },
          { value: 'borclu', label: tt('musteriler.sekme.borclu'), count: ozet?.sayi },
        ]}
      />
      {ozet?.toplam !== undefined && (
        <p className="flex items-baseline justify-between gap-3 text-sm">
          <span className="text-muted">{tt('musteriler.toplamAcikHesap')}</span>
          <span className={cn('tabular font-semibold', ozet.toplam > 0 && 'text-danger-ink')}>{tl(ozet.toplam)}</span>
        </p>
      )}
    </>
  );
}

/**
 * Az önce alınan tahsilatın fişi: tutar, an ve kalan bakiye sunucunun tahsilattan sonra yenilenen kaydından (ekstre satırı
 * ve müşterinin bakiyesi; istemci para hesabı yapmaz). Ödeme türünün ve tahsil edenin adı açılış verisinden, işlem kodu
 * isteğin gönderdiğinden (sunucunun kabul ettiği kod; Türkiye'de yok)
 */
export interface SonTahsilat {
  musteriId: string;
  musteri: string;
  /** Ekstre satırının kimliği ve ödemesi (iptal edilirse fiş düğmesi kalkar) */
  hareketId: string;
  paymentId: string | null;
  tutar: number;
  odeme: string;
  kod: string | null;
  an: number;
  kalan: number;
  alan: string | null;
}

/**
 * Tahsilattan sonra yenilenen kartta az önce yazılan tahsilat satırı: istekten önce ekranda olmayan, aynı ödeme türü ve
 * tutarlı en yeni tahsilat (ekstre en yeni önce gelir). Bulunamazsa null: fiş düğmesi çıkmaz. Yanıt (`/cash/collect`,
 * `{ ok: true }`) değişmez; ödemenin kimliği yanıtta yok, satır kartta aranır
 */
export function sonTahsilatSatiri<L extends Pick<Detail['ledger'][number], 'id' | 'kind' | 'amount' | 'methodId'>>(ledger: readonly L[], onceki: ReadonlySet<string>, istek: { methodId: string; amount: number }): L | null {
  return ledger.find((l) => l.kind === 'tahsilat' && !onceki.has(l.id) && l.methodId === istek.methodId && l.amount === -istek.amount) ?? null;
}

/** Yenilenen karttan fişin verisi (`sonTahsilatSatiri`'nın bulduğu satırla) */
export function sonTahsilatFisi(detay: Pick<Detail, 'customer' | 'ledger'>, satir: Detail['ledger'][number], boot: Pick<BootstrapDTO, 'paymentMethods' | 'users'>, ek: { kod: string | null; ben: string | null }): SonTahsilat {
  return {
    musteriId: detay.customer.id,
    musteri: detay.customer.name,
    hareketId: satir.id,
    paymentId: satir.paymentId,
    tutar: Math.abs(satir.amount),
    odeme: boot.paymentMethods.find((m) => m.id === satir.methodId)?.name ?? '',
    kod: ek.kod,
    an: satir.createdAt,
    kalan: detay.customer.balance,
    // Ekstreyi yazan kullanıcı (tahsilatı alan); açılış verisinde yoksa ekrandaki kişi
    alan: boot.users.find((u) => u.id === satir.userId)?.name ?? ek.ben,
  };
}

/**
 * Tahsilattan sonra kartın üstünde: alınan tutar, tür ve kalan bakiye; "Fiş yazdır" fişi basar (kendiliğinden basılmaz).
 * Düğme dokunmatikte en az 44 px (Button)
 */
export function TahsilatSonucu({ son, onYazdir }: { son: SonTahsilat; onYazdir: () => void }) {
  const tt = useT();
  return (
    <Notice
      tone="success"
      role="status"
      className="w-full"
      title={tt('musteriler.tahsilat.alindi')}
      action={
        <Button size="sm" icon={<Printer className="size-4" />} onClick={onYazdir}>
          {tt('musteriler.tahsilat.fisYazdir')}
        </Button>
      }
    >
      <span className="tabular">{tt('musteriler.tahsilat.sonuc', { tutar: tl(son.tutar), tur: son.odeme, kalan: tl(son.kalan) })}</span>
    </Notice>
  );
}

export default function CustomersPage() {
  const boot = useBoot();
  const can = useCan();
  const qc = useQueryClient();
  const [q, setQ] = useState('');
  const [sekme, setSekme] = useState<MusteriSekmesi>('tumu');
  const [selected, setSelected] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const list = useQuery({ queryKey: ['customers', 'list', q], queryFn: () => get<Customer[]>(`/customers?q=${encodeURIComponent(q)}&limit=100`), enabled: sekme === 'tumu' });
  // Borcu olanlar ve özeti (sayı, toplam): Tümü'deyken aramasız istenir (başlığın özeti; sekmeye geçince liste hazır).
  // Özet aramadan bağımsız: yazarken önceki yanıt kalır, sayı ve toplam yanıp sönmez
  const borcAra = sekme === 'borclu' ? q : '';
  const borclu = useQuery({
    queryKey: ['customers', 'borclu', borcAra],
    queryFn: () => get<BorcluMusterilerDTO<Customer>>(`/customers?borclu=1&q=${encodeURIComponent(borcAra)}&limit=${BORCLU_SATIR}`),
    placeholderData: keepPreviousData,
  });
  /** Seçili sekmenin sorgusu ve satırları */
  const aktif = sekme === 'tumu' ? list : borclu;
  const rows = sekme === 'tumu' ? list.data : borclu.data?.musteriler;
  const ozet = borclu.data?.ozet;
  const detail = useQuery({ queryKey: ['customers', 'detail', selected], queryFn: () => get<Detail>(`/customers/${selected}`), enabled: !!selected });
  const [form, setForm] = useState(emptyForm);
  const [formError, setFormError] = useState<{ name?: string; creditLimit?: string }>({});
  const [collect, setCollect] = useState<{ methodId: string; amount: string } | null>(null);
  const [collectError, setCollectError] = useState<string | null>(null);
  /** Tahsilatta işlem kodu (KP-18): yalnız kod soran türde (Türkiye'de hiç); "Yine de kullan" onayı denemeye bağlı */
  const [refText, setRefText] = useState('');
  const [refError, setRefError] = useState<string | null>(null);
  const refInput = useRef<HTMLInputElement>(null);
  const refOverride = useRef(false);
  const tt = useT();
  const dil = useDilDegeri();
  /** Süren tahsilat denemesi: aynı ekranda aynı girdilerle yeniden basılan "Tahsil et" ikinci kez yazılmaz */
  const attempt = useRef<{ key: string; id: string } | null>(null);
  const [address, setAddress] = useState<{ title: string; address: string } | null>(null);
  const [addressError, setAddressError] = useState<string | null>(null);
  // Kayıt yazan her düğme istek sürerken kilitli (ikinci dokunuş ikinci müşteriyi, tahsilatı ya da adresi yazmaz)
  const [busy, setBusy] = useState<null | 'save' | 'collect' | 'address' | 'redeem' | 'void'>(null);
  // Yanlış girilen tahsilatın aynı gün iptali (KS33): önce yalnız mağazada (kafede düğme yok, uç 403)
  const tahsilatIptali = useEk('magazaSatis');
  /** Az önce alınan tahsilatın fişi ("Fiş yazdır"; başka müşteri seçilince kalkar) */
  const [sonTahsilat, setSonTahsilat] = useState<SonTahsilat | null>(null);
  const nameRef = useRef<HTMLInputElement>(null);
  const fine = useFinePointer();
  const refresh = () => qc.invalidateQueries({ queryKey: ['customers'] });

  // Telefonda ve tablette (lg altı) liste ile kayıt yer değiştirir: odak gizlenen satırda ya da kalkan geri düğmesinde
  // kaybolmaz. Açılan müşterinin adına (ekran okuyucu adı okur), geri dönünce o müşterinin satırına geçer
  const wide = useMediaQuery('(min-width: 1024px)');
  const rowRefs = useRef(new Map<string, HTMLButtonElement>());
  const detailRef = useRef<HTMLElement>(null);
  const headingRef = useRef<HTMLHeadingElement>(null);
  const focusTo = useRef<{ detail: true } | { row: string } | null>(null);
  const openCustomer = (id: string) => {
    if (id !== selected) setSonTahsilat(null);
    setSelected(id);
    if (!wide) focusTo.current = { detail: true };
  };
  const backToList = () => {
    if (selected) focusTo.current = { row: selected };
    setSonTahsilat(null);
    setSelected(null);
  };
  useEffect(() => {
    const to = focusTo.current;
    if (!to) return;
    if ('row' in to) {
      focusTo.current = null;
      rowRefs.current.get(to.row)?.focus();
      return;
    }
    // Kart gelene dek iskelet: ad gelince ona; kart alınamadıysa geri düğmesine
    if (detail.isPending) return;
    focusTo.current = null;
    (headingRef.current ?? detailRef.current?.querySelector<HTMLElement>('button'))?.focus();
  }, [selected, detail.isPending]);

  const openCreate = () => {
    setFormError({});
    setCreating(true);
  };
  const save = async () => {
    if (busy) return;
    // Zorunlu alan eksikse ileti alanın altında (düğme sessizce soluk kalmaz); yazılamayan sınır "sınırsız" sayılmaz
    const limitBad = !!form.creditLimit.trim() && parseTL(form.creditLimit) == null;
    if (!form.name.trim() || limitBad) {
      setFormError({ name: form.name.trim() ? undefined : tt('musteri.adGerekli'), creditLimit: limitBad ? moneyHint(tt) : undefined });
      if (!form.name.trim()) nameRef.current?.focus();
      return;
    }
    setBusy('save');
    try {
      const body = { name: form.name, phone: form.phone || null, email: form.email || null, birthday: form.birthday || null, note: form.note || null, creditLimit: form.creditLimit.trim() ? parseTL(form.creditLimit) : null };
      const res = await withApproval((pin) => post<{ id: string }>('/customers', { ...body, approverPin: pin }));
      if (!res) return;
      toast.ok(tt('musteriler.kaydedildi'));
      setCreating(false);
      setForm(emptyForm());
      openCustomer(res.id);
      refresh();
    } catch (e) {
      toast.err(errorMessage(e));
    } finally {
      setBusy(null);
    }
  };

  const doCollect = async () => {
    if (!collect || !selected || busy) return;
    const amount = parseTL(collect.amount) ?? 0;
    if (amount <= 0) {
      setCollectError(tt('musteriler.tahsilat.tutarGirin'));
      return;
    }
    // Telefondan alınan yemek kartı (Yönetim › Ödeme türleri › Tahsilat yolu): ödeme penceresindeki gibi önce
    // "Ödemeyi aldığınıza emin misiniz?"; vazgeçilirse tahsilat isteği gitmez (shared/odeme-onay.ts)
    // İşlem kodu (KP-18): zorunluyken boş ya da biçim dışıysa istek gitmez (sunucu da reddeder); Türkiye'de sorulmaz
    const ref = islemKoduDurumu(collectMethod, refText);
    if (ref.eksik || ref.bicim) {
      setRefError(ref.eksik ? tt('islemKodu.gerekli') : tt(ref.bicim === 'mobil' ? 'islemKodu.bicim.mobil' : 'islemKodu.bicim.diger'));
      refInput.current?.focus();
      return;
    }
    const tur = boot.paymentMethods.find((m) => m.id === collect.methodId);
    const ask = collectConfirmFor({ method: tur && { ...tur, name: hazirAd('odeme', tur.name) }, amount }, dil);
    if (ask && !(await confirmDialog(ask))) return;
    // Ekranda görülen bakiye değiştiyse (tahsilat yazıldı, ekran yenilendi) yeni denemedir; kod soran türde kod da
    const key = JSON.stringify([selected, collect.methodId, amount, detail.data?.customer.balance ?? null, ...(ref.sor ? [ref.kod] : [])]);
    if (attempt.current?.key !== key) {
      attempt.current = { key, id: newRequestId() };
      refOverride.current = false;
    }
    const requestId = attempt.current.id;
    // Fiş için: istekten önce ekrandaki hareketler (yenilenen kartta yeni tahsilat satırı bunların dışında aranır)
    const onceki = new Set((detail.data?.ledger ?? []).map((l) => l.id));
    const istek = { musteriId: selected, methodId: collect.methodId, amount, kod: ref.sor && ref.kod ? ref.kod : null };
    const send = (pin?: string) => post('/cash/collect', { customerId: selected, methodId: collect.methodId, amount, ...islemKoduGovdesi(ref, refOverride.current), requestId, approverPin: pin });
    setBusy('collect');
    try {
      const res = await withApproval(async (pin) => {
        try {
          return await send(pin);
        } catch (e) {
          // Kod aynı cinste kullanılmış: önceki kullanım gösterilir, "Yine de kullan" aşmayla yineler (yetkili onayı)
          if (!(await yineDeKullanSor(e, tt))) throw e;
          refOverride.current = true;
          return await send(pin);
        }
      });
      if (res === null) return;
      attempt.current = null;
      setRefText('');
      toast.ok(tt('musteriler.tahsilat.alindi'));
      setCollect(null);
      void sonTahsilatiAl(istek, onceki);
    } catch (e) {
      if (e instanceof ApiError && e.code === 'reference_taken') {
        // "Kodu düzelt": tahsilat yazılmadı, odak kod alanında
        refInput.current?.focus();
        return;
      }
      toast.err(errorMessage(e));
      // Kimlik başka tahsilata ya da iptal edilen tahsilata ait, ya da bakiye değişmiş: bakiye yenilenir, sonraki basış yeni
      // deneme olur (iptalden sonra bakiye eski hâline döndüğünden anahtar aynı kalır; kimlik bırakılmazsa hep 409 alırdı)
      if (e instanceof ApiError && e.status === 409) {
        if (denemeBirakilir(e.code)) attempt.current = null;
        refresh();
      }
    } finally {
      setBusy(null);
    }
  };

  /**
   * Tahsilattan sonra kart yenilenir (bugünkü gibi); gelen kayıttan az önceki tahsilatın fişi hazırlanır. Kalan bakiye ve
   * satır sunucunun yanıtından: yenileme bitmeden ya da satır bulunamazsa fiş düğmesi çıkmaz (tahmin edilen bakiye basılmaz)
   */
  const sonTahsilatiAl = async (istek: { musteriId: string; methodId: string; amount: number; kod: string | null }, onceki: ReadonlySet<string>) => {
    setSonTahsilat(null);
    await refresh();
    const yeni = qc.getQueryData<Detail>(['customers', 'detail', istek.musteriId]);
    const satir = yeni && sonTahsilatSatiri(yeni.ledger, onceki, istek);
    if (yeni && satir) setSonTahsilat(sonTahsilatFisi(yeni, satir, boot, { kod: istek.kod, ben: useAuth.getState().me?.name ?? null }));
  };
  const tahsilatFisiYazdir = (s: SonTahsilat) =>
    void printNow(<TahsilatFisi boot={boot} musteri={s.musteri} tutar={s.tutar} odeme={s.odeme} kod={s.kod} an={s.an} kalan={s.kalan} alan={s.alan} />).catch((e: unknown) => toast.err(errorMessage(e)));
  /** Hesap hareketleri: ekrandaki kayıt (son hareketler ve bakiye) olduğu gibi */
  const hareketleriYazdir = (d: Detail) => void printNow(<HesapHareketleriFisi boot={boot} musteri={d.customer.name} hareketler={d.ledger} bakiye={d.customer.balance} />).catch((e: unknown) => toast.err(errorMessage(e)));

  /**
   * Bugünün iptal edilmemiş tahsilatı (KS33): neden sorulur, yetkili onayıyla iptal edilir; bakiye ve beklenen nakit geri
   * gelir. Ödeme türü ve tutar sorunun gövdesinde
   */
  const voidCollection = async (l: Detail['ledger'][number]) => {
    if (!l.paymentId || busy) return;
    const method = boot.paymentMethods.find((m) => m.id === l.methodId)?.name;
    const reason = await promptDialog({
      title: tt('tahsilatIptali.baslik'),
      body: tt('tahsilatIptali.govde', { odeme: `${method ? `${hazirAd('odeme', method)} · ` : ''}${tl(Math.abs(l.amount))}` }),
      label: tt('odeme.iptal.neden'),
      placeholder: tt('odeme.iptal.ornek'),
      maxLength: 200,
      required: tt('odeme.iptal.gerekli'),
      confirmLabel: tt('tahsilatIptali.onay'),
    });
    if (!reason) return;
    setBusy('void');
    try {
      const res = await withApproval((pin) => post(`/cash/collections/${l.paymentId}/void`, { reason, approverPin: pin }));
      if (res === null) return;
      toast.ok(tt('tahsilatIptali.bildirim'));
      refresh();
    } catch (e) {
      toast.err(errorMessage(e));
      // Zaten iptal edilmiş ya da gün kapanmış: hareketler yenilenir
      if (e instanceof ApiError && e.status === 409) refresh();
    } finally {
      setBusy(null);
    }
  };

  const saveAddress = async () => {
    if (!address || !selected || busy) return;
    if (address.address.trim().length < 3) {
      setAddressError(tt('musteriler.adres.kisa'));
      return;
    }
    setBusy('address');
    try {
      // Başlık boşsa sunucu "Ev" yazar
      await post(`/customers/${selected}/addresses`, { title: address.title.trim() || undefined, address: address.address.trim() });
      toast.ok(tt('musteriler.adres.eklendi'));
      setAddress(null);
      refresh();
    } catch (e) {
      toast.err(errorMessage(e));
    } finally {
      setBusy(null);
    }
  };

  const c = detail.data?.customer;
  const goal = boot.settings.stampGoal;
  // Yerel damga kartı varsayılan kapalı, site bağlantısı kuruluyken hiç yok (tek sadakat programı uygulamada)
  const stamps = boot.integrations.localStamps;
  const collectMethods = boot.paymentMethods.filter((m) => m.kind !== 'cari' && m.kind !== 'online');
  const collectAmount = collect ? (parseTL(collect.amount) ?? 0) : 0;
  const collectMethod = collect ? boot.paymentMethods.find((m) => m.id === collect.methodId) : undefined;
  // İptal edilen tahsilatlar: ekstrede ödemenin ters kaydı (KS33); iptal düğmesi yalnız bugünün iptal edilmemiş tahsilatında
  const iptalEdilen = new Set((detail.data?.ledger ?? []).filter((l) => l.kind === 'duzeltme' && l.paymentId).map((l) => l.paymentId));
  // Az önceki tahsilatın fişi yalnız o müşterinin kartında; tahsilat iptal edildiyse ya da satır kalktıysa düğme yok
  const sonFis =
    sonTahsilat && sonTahsilat.musteriId === selected && detail.data?.ledger.some((l) => l.id === sonTahsilat.hareketId) && !(sonTahsilat.paymentId && iptalEdilen.has(sonTahsilat.paymentId)) ? sonTahsilat : null;
  const iptalEdilebilir = (l: Detail['ledger'][number]) =>
    tahsilatIptali && can('cari.yonet') && l.kind === 'tahsilat' && !!l.paymentId && !iptalEdilen.has(l.paymentId) && !!boot.day && l.dayId === boot.day.id;

  // Tek dokunuş karttaki damgaları düşürür: önce sorulur
  const redeem = async (cust: Customer) => {
    if (busy) return;
    if (!(await confirmDialog({ title: tt('musteriler.damga.soru', { hedef: goal }), body: tt('musteriler.damga.soruNot', { kalan: cust.stamps - goal }), confirmLabel: tt('musteriler.damga.kullan'), tone: 'primary' }))) return;
    setBusy('redeem');
    try {
      const r = await withApproval((pin) => post(`/customers/${cust.id}/redeem`, { approverPin: pin }));
      if (r) {
        toast.ok(tt('musteriler.damga.kullanildi', { hedef: goal }));
        refresh();
      }
    } catch (e) {
      toast.err(errorMessage(e));
    } finally {
      setBusy(null);
    }
  };
  const changeLimit = async (cust: Customer) => {
    const limit = await promptDialog({
      title: tt('musteriler.sinir.baslik'),
      body: cust.name,
      label: tt('musteriler.sinir.etiket', { simge: paraSimgesi() }),
      hint: tt('musteriler.sinir.ipucu'),
      placeholder: tt('musteriler.sinir.ornek'),
      initial: cust.creditLimit != null ? String(cust.creditLimit / 100).replace('.', ',') : '',
      inputMode: 'decimal',
      validate: (v) => (v && parseTL(v) == null ? moneyHint(tt) : null),
      confirmLabel: tt('musteriler.sinir.kaydet'),
      tone: 'primary',
    });
    if (limit === null) return;
    try {
      await withApproval((pin) => patch(`/customers/${cust.id}`, { creditLimit: limit ? parseTL(limit) : null, approverPin: pin }));
      toast.ok(tt('musteriler.sinir.kaydedildi'));
      refresh();
    } catch (e) {
      toast.err(errorMessage(e));
    }
  };

  return (
    // Innex: zeminde iki beyaz kart (liste ve kayıt), Masalar ekranıyla aynı iskelet. Telefon ve tablette biri
    // görünür: liste ya da seçilen müşteri (geri düğmesiyle listeye dönülür); iki kaydırma alanı iç içe sıkışmaz
    // Kitin sahnesi: sahnede iki yaprak (liste ve kayıt)
    // Çok kısa ekranda (küçük telefon, deneme şeridi) başlık ile arama sığmazsa yaprak kayar, liste en az 160 px kalır
    <div className="lp-stage lg:flex-row lg:gap-4">
      <aside className={cn('lp-leaf flex min-h-0 flex-col overflow-hidden max-lg:overflow-y-auto lg:w-[400px] lg:flex-none', selected ? 'max-lg:hidden' : 'flex-1')}>
        <div className="space-y-3 p-4 pb-3">
          <PageHeader
            title={tt('musteriler.baslik')}
            subtitle={stamps ? tt('musteriler.altBaslikDamga') : tt('musteriler.altBaslik')}
            actions={
              <Button variant="primary" icon={<Plus className="size-4" />} onClick={openCreate}>
                {tt('musteri.yeni')}
              </Button>
            }
          />
          {tahsilatIptali && !boot.paymentMethods.some((m) => m.kind === 'cari') && <p className="text-pretty text-[13px] leading-5 text-muted">{tt('musteriler.cariKapali')}</p>}
          <BorcBasligi sekme={sekme} onSekme={setSekme} ozet={ozet} />
          <SearchInput value={q} onChange={setQ} label={tt('musteri.ara')} placeholder={tt('musteriler.araIpucu')} />
        </div>
        <ul className="scroll-thin min-h-0 flex-1 divide-y divide-[var(--admin-divider)] max-lg:min-h-40 overflow-y-auto">
          {aktif.isPending && (
            <li>
              <ListSkeleton rows={8} className="p-4" />
            </li>
          )}
          {aktif.isError && !rows && (
            <li>
              <ErrorState compact title={tt('musteri.alinamadi')} error={aktif.error} retrying={aktif.isFetching} onRetry={() => void aktif.refetch()} />
            </li>
          )}
          {(rows ?? []).map((x) => (
            <li key={x.id}>
              {/* Odak halkası satırın içinde: kaydırılan liste dış halkayı kırpardı */}
              <button
                ref={(el) => {
                  if (el) rowRefs.current.set(x.id, el);
                  else rowRefs.current.delete(x.id);
                }}
                onClick={() => openCustomer(x.id)}
                aria-current={selected === x.id || undefined}
                className={cn(
                  'flex w-full items-center gap-3 px-4 py-2.5 text-left transition-colors duration-150 hover:bg-hover focus-visible:-outline-offset-2 active:bg-press',
                  selected === x.id && 'bg-surface-3 shadow-[inset_2px_0_0_var(--admin-primary)]',
                )}
              >
                <span className="min-w-0 flex-1">
                  {/* Uzun ad kısaltılır; tamamı ipucunda (ve açılan kartın başlığında) */}
                  <span className="block truncate font-medium" title={x.name}>
                    {x.name}
                  </span>
                  <span className="block truncate text-xs text-muted">{joinMeta([x.phone && fmtPhone(x.phone), tt('musteri.ziyaret', { sayi: x.visits })])}</span>
                </span>
                <span className="tabular shrink-0 text-right text-xs">
                  {stamps && (
                    <span className="block font-semibold text-gold-ink">
                      {x.stamps}/{goal}
                    </span>
                  )}
                  {x.balance !== 0 && <span className={x.balance > 0 ? 'text-danger-ink' : 'text-blue-ink'}>{tl(x.balance)}</span>}
                </span>
              </button>
            </li>
          ))}
          {sekme === 'tumu' && list.isSuccess && list.data.length === 0 && (
            <li>
              {/* Ekleme düğmesi başlıkta: boş durum ikinci bir çağrı yapmaz */}
              <EmptyState compact art={q ? 'arama' : 'kupon'} title={q ? tt('musteri.bulunamadi') : tt('musteri.yok')}>
                {q ? tt('musteriler.bulunamadiMetin') : tt('musteriler.yokMetin')}
              </EmptyState>
            </li>
          )}
          {sekme === 'borclu' && borclu.isSuccess && !borclu.isPlaceholderData && borclu.data.musteriler.length === 0 && (
            <li>
              <EmptyState compact art={q ? 'arama' : undefined} icon={<Wallet />} title={q ? tt('musteriler.borclu.bulunamadi') : tt('musteriler.borclu.yok')}>
                {q ? tt('musteriler.bulunamadiMetin') : tt('musteriler.borclu.yokMetin')}
              </EmptyState>
            </li>
          )}
          {/* Sınırdan çok borçlu varsa (aramasız) en çok borçlular gösterilir; gerisi aramayla bulunur */}
          {sekme === 'borclu' && !q && borclu.data && borclu.data.musteriler.length < borclu.data.ozet.sayi && (
            <li className="px-4 py-3 text-center text-xs text-muted">{tt('musteriler.borclu.sinir', { sayi: borclu.data.musteriler.length, toplam: borclu.data.ozet.sayi })}</li>
          )}
        </ul>
      </aside>

      <section ref={detailRef} className={cn('lp-leaf scroll-thin min-h-0 flex-1 overflow-y-auto p-4 md:p-6', !selected && 'max-lg:hidden')}>
        {selected && (
          <Button size="sm" variant="ghost" icon={<ChevronLeft className="size-4" />} className="-ml-2 mb-2 lg:hidden" onClick={backToList}>
            {tt('musteriler.baslik')}
          </Button>
        )}
        {!selected ? (
          <EmptyState icon={<Wallet />} title={tt('musteriler.secin')}>
            {stamps ? tt('musteriler.secinMetinDamga') : tt('musteriler.secinMetin')}
          </EmptyState>
        ) : detail.isPending ? (
          // Seçilen müşterinin kartı gelene dek iskelet ("Bir müşteri seçin" denmez; zaten seçildi)
          <div role="status" aria-label={tt('musteriler.yukleniyor')} className="space-y-4">
            <div className="space-y-2">
              <Skeleton className="h-6 w-40" />
              <Skeleton className="h-4 w-56" />
            </div>
            <div className="grid grid-cols-2 gap-3 lg:grid-cols-3">
              {[0, 1, 2].map((i) => (
                <Skeleton key={i} className="h-[84px] rounded-2xl" />
              ))}
            </div>
          </div>
        ) : !c ? (
          <ErrorState title={tt('musteriler.bilgiAlinamadi')} error={detail.error} retrying={detail.isFetching} onRetry={() => void detail.refetch()} />
        ) : (
          <div className="space-y-4">
            {/* Ad ve eylemler aynı satırda, iletişim ve not altında tam genişlikte; telefonda eylemler en altta, eşit genişlikte */}
            <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
              {/* Telefonda ve tablette satır seçilince odak buraya gelir (liste gizlenir); halka yok, ad okunur */}
              <h2 ref={headingRef} tabIndex={-1} className="min-w-0 flex-1 font-headline text-2xl font-bold tracking-[-0.035em] outline-none [overflow-wrap:anywhere]">
                {c.name}
              </h2>
              {((stamps && c.stamps >= goal) || (can('cari.yonet') && c.balance > 0)) && (
                <div className="flex gap-2 max-sm:order-last max-sm:mt-1 max-sm:w-full max-sm:[&>*]:flex-1">
                  {/* Ödül pirinçte (damga kartının rengi; sarı zamanındır): adisyonun Müşteri penceresiyle aynı düğme */}
                  {stamps && c.stamps >= goal && (
                    <Button variant="gold" icon={<Gift className="size-4" />} loading={busy === 'redeem'} onClick={() => void redeem(c)}>
                      {tt('musteri.hediye')}
                    </Button>
                  )}
                  {/* Tahsilat ticari son adım: mürekkep (DESIGN) */}
                  {can('cari.yonet') && c.balance > 0 && (
                    <Button
                      variant="ink"
                      icon={<Wallet className="size-4" />}
                      onClick={() => {
                        setCollectError(null);
                        setRefText('');
                        setRefError(null);
                        refOverride.current = false;
                        setCollect({ methodId: collectMethods[0]?.id ?? '', amount: String(c.balance / 100).replace('.', ',') });
                      }}
                    >
                      {tt('musteriler.tahsilatAl')}
                    </Button>
                  )}
                </div>
              )}
              {(c.phone || c.email || c.birthday || c.note) && (
                <div className="w-full">
                  {/* İletişim parçaları bölünmez, satır parçaların arasında kırılır; e-posta sığmazsa kendi içinde */}
                  {(c.phone || c.email || c.birthday) && (
                    <div className="flex flex-wrap items-center gap-x-3 text-sm text-muted">
                      {c.phone && (
                        <a href={telHref(c.phone)} className="tabular inline-flex min-h-11 items-center gap-1.5 whitespace-nowrap text-primary-ink pointer-fine:min-h-0">
                          <Phone aria-hidden="true" className="size-3.5" />
                          {fmtPhone(c.phone)}
                        </a>
                      )}
                      {c.email && (
                        <span className="inline-flex min-w-0 items-center gap-1.5 [overflow-wrap:anywhere]">
                          <Mail aria-hidden="true" className="size-3.5 shrink-0" />
                          {c.email}
                        </span>
                      )}
                      {c.birthday && (
                        <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
                          <Cake aria-hidden="true" className="size-3.5" />
                          {tt('musteriler.dogumGunu', { tarih: fmtBirthday(c.birthday, dil) })}
                        </span>
                      )}
                    </div>
                  )}
                  {c.note && <p className="mt-1 text-pretty text-sm italic text-ink-2">{c.note}</p>}
                </div>
              )}
            </div>
            {sonFis && <TahsilatSonucu son={sonFis} onYazdir={() => tahsilatFisiYazdir(sonFis)} />}
            <div className={cn('grid grid-cols-2 gap-3', stamps ? 'lg:grid-cols-4' : 'lg:grid-cols-3')}>
              <Stat label={tt('musteriler.acikHesap')} value={tl(c.balance)} hint={c.creditLimit != null ? tt('musteriler.sinirDeger', { tutar: tl(c.creditLimit) }) : tt('musteriler.sinirsiz')} tone={c.creditLimit != null && c.balance > c.creditLimit ? 'bad' : undefined} />
              {stamps && <Stat label={tt('musteriler.damga')} value={`${c.stamps} / ${goal}`} />}
              <Stat label={tt('musteriler.toplamHarcama')} value={tl(c.totalSpent)} />
              <Stat label={tt('musteriler.ziyaret')} value={String(c.visits)} hint={c.lastVisitAt ? tt('musteriler.sonZiyaret', { zaman: tarihSaat(c.lastVisitAt, dil) }) : undefined} />
            </div>
            <div className="grid gap-3 lg:grid-cols-2 lg:items-start">
              {/* Sınır, bakiyesini değiştirdiği hesabın kartında */}
              <Card
                title={tt('musteriler.hareketler')}
                actions={
                  (detail.data!.ledger.length > 0 || can('cari.yonet')) && (
                    <>
                      {/* Ekrandaki hareketler ve bakiye kâğıda (elle) */}
                      {detail.data!.ledger.length > 0 && (
                        <Button size="sm" icon={<Printer className="size-4" />} aria-label={tt('musteriler.hareketler.yazdirAdi')} onClick={() => hareketleriYazdir(detail.data!)}>
                          {tt('musteriler.hareketler.yazdir')}
                        </Button>
                      )}
                      {can('cari.yonet') && (
                        <Button size="sm" onClick={() => void changeLimit(c)}>
                          {tt('musteriler.sinir.degistir')}
                        </Button>
                      )}
                    </>
                  )
                }
              >
                {detail.data!.ledger.length === 0 ? (
                  <EmptyState compact title={tt('musteriler.hareketYok')}>
                    {tt('musteriler.hareketYokMetin')}
                  </EmptyState>
                ) : (
                  <ul className="divide-y divide-[var(--admin-divider)]">
                    {detail.data!.ledger.map((l) => (
                      // Açıklama üstte, tür ve tarih altında; tutar bakiyeye etkisiyle (borç artı, tahsilat eksi ve yeşil)
                      <li key={l.id} className="flex items-center gap-3 px-4 py-2.5 text-sm">
                        <span className="min-w-0 flex-1">
                          <span className="block truncate font-medium">{l.note ? hareketNotu(l.note, dil, tt, nedenAdi) : tt(LEDGER_LABEL[l.kind])}</span>
                          <span className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted">
                            {l.note && <Badge>{tt(LEDGER_LABEL[l.kind])}</Badge>}
                            {tahsilatIptali && l.kind === 'tahsilat' && l.paymentId && iptalEdilen.has(l.paymentId) && <Badge>{tt('tahsilatIptali.iptalEdildi')}</Badge>}
                            <span className="tabular">{tarihSaat(l.createdAt, dil)}</span>
                          </span>
                        </span>
                        <span className={cn('tabular shrink-0 text-right font-semibold', l.kind === 'tahsilat' && 'text-success-ink')}>
                          {l.amount < 0 ? '−' : '+'}
                          {tl(Math.abs(l.amount))}
                        </span>
                        {iptalEdilebilir(l) && (
                          <Button size="sm" className="shrink-0" aria-label={tt('tahsilatIptali.dugmeAdi', { tutar: tl(Math.abs(l.amount)) })} loading={busy === 'void'} onClick={() => void voidCollection(l)}>
                            {tt('tahsilatIptali.dugme')}
                          </Button>
                        )}
                      </li>
                    ))}
                  </ul>
                )}
              </Card>
              <Card
                title={tt('musteriler.adresler')}
                actions={
                  <Button
                    size="sm"
                    icon={<MapPin className="size-4" />}
                    onClick={() => {
                      setAddressError(null);
                      setAddress({ title: tt('musteriler.adresVarsayilan'), address: '' });
                    }}
                  >
                    {tt('musteriler.adresEkle')}
                  </Button>
                }
              >
                {detail.data!.addresses.length === 0 ? (
                  <EmptyState compact title={tt('musteriler.adresYok')}>
                    {tt('musteriler.adresYokMetin')}
                  </EmptyState>
                ) : (
                  <ul className="divide-y divide-[var(--admin-divider)]">
                    {detail.data!.addresses.map((a) => (
                      <li key={a.id} className="px-4 py-2.5 text-sm">
                        <span className="block font-medium">{a.title}</span>
                        <span className="block text-pretty text-ink-2">{a.address}</span>
                        {a.note && <span className="mt-0.5 block text-xs text-muted">{a.note}</span>}
                      </li>
                    ))}
                  </ul>
                )}
              </Card>
            </div>
            <Card title={tt('musteriler.sonSiparisler')}>
              {detail.data!.orders.length === 0 ? (
                <EmptyState compact icon={<Receipt />} title={tt('musteriler.siparisYok')}>
                  {tt('musteriler.siparisYokMetin')}
                </EmptyState>
              ) : (
                <ul className="divide-y divide-[var(--admin-divider)]">
                  {detail.data!.orders.map((o) => (
                    <li key={o.id} className="flex items-center justify-between gap-3 px-4 py-2.5 text-sm">
                      <span className="tabular min-w-0">
                        #{o.no} <span className="text-muted">· {tarihSaat(o.openedAt, dil)}</span>
                      </span>
                      <span className="tabular shrink-0 font-semibold">{tl(o.total)}</span>
                    </li>
                  ))}
                </ul>
              )}
            </Card>
          </div>
        )}
      </section>

      <Modal
        open={creating}
        onClose={() => setCreating(false)}
        persistent={busy === 'save'}
        title={tt('musteri.yeni')}
        footer={
          <div className="grid grid-cols-2 gap-2 sm:flex sm:justify-end">
            <Button onClick={() => setCreating(false)}>{tt('ui.vazgec')}</Button>
            <Button variant="primary" loading={busy === 'save'} onClick={save}>
              {tt('musteriler.kaydet')}
            </Button>
          </div>
        }
      >
        <div className="grid gap-3 p-5 sm:grid-cols-2">
          <Field label={tt('musteri.ad')} className="sm:col-span-2" required error={formError.name}>
            <Input
              ref={nameRef}
              value={form.name}
              onChange={(e) => {
                setForm({ ...form, name: e.target.value });
                setFormError((x) => ({ ...x, name: undefined }));
              }}
              maxLength={80}
              autoFocus={fine}
              autoCapitalize="words"
              enterKeyHint="next"
            />
          </Field>
          <Field label={tt('musteri.telefon')}>
            <Input type="tel" value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} maxLength={30} inputMode="tel" spellCheck={false} />
          </Field>
          <Field label={tt('musteriler.eposta')}>
            <Input value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} maxLength={120} type="email" spellCheck={false} autoCapitalize="none" />
          </Field>
          <Field label={tt('musteriler.dogumGunuEtiket')}>
            <Input value={form.birthday} onChange={(e) => setForm({ ...form, birthday: e.target.value })} type="date" />
          </Field>
          {can('cari.yonet') && (
            <Field label={tt('musteriler.sinir.etiket', { simge: paraSimgesi() })} hint={tt('musteriler.sinir.ipucu')} error={formError.creditLimit}>
              <Input
                value={form.creditLimit}
                onChange={(e) => {
                  setForm({ ...form, creditLimit: e.target.value });
                  setFormError((x) => ({ ...x, creditLimit: undefined }));
                }}
                inputMode="decimal"
                placeholder={tt('musteriler.sinir.ornek')}
              />
            </Field>
          )}
          <Field label={tt('musteriler.not')} className="sm:col-span-2">
            <Textarea value={form.note} onChange={(e) => setForm({ ...form, note: e.target.value })} maxLength={300} />
          </Field>
          <p className="text-pretty text-xs text-muted sm:col-span-2">{tt('musteriler.kvkk')}</p>
        </div>
      </Modal>

      <Modal
        open={!!collect}
        onClose={() => setCollect(null)}
        persistent={busy === 'collect'}
        size="sm"
        title={tt('musteriler.tahsilat.baslik')}
        subtitle={c ? tt('musteriler.tahsilat.altBaslik', { ad: c.name, tutar: tl(c.balance) }) : ''}
        footer={
          <div className="grid grid-cols-2 gap-2">
            <Button onClick={() => setCollect(null)}>{tt('ui.vazgec')}</Button>
            <Button variant="ink" loading={busy === 'collect'} onClick={doCollect}>
              {collectAmount > 0 ? tt('musteriler.tahsilat.tahsilEtTutar', { tutar: tl(collectAmount) }) : tt('musteriler.tahsilat.tahsilEt')}
            </Button>
          </div>
        }
      >
        {collect && (
          <div className="space-y-3 p-5">
            <p className="text-pretty text-[13px] text-muted">{tt('musteriler.tahsilat.not')}</p>
            <Field label={tt('odeme.tur')}>
              <Select
                value={collect.methodId}
                onChange={(e) => {
                  setCollect({ ...collect, methodId: e.target.value });
                  setRefError(null);
                  refOverride.current = false;
                }}
              >
                {collectMethods.map((m) => (
                  <option key={m.id} value={m.id}>
                    {hazirAd('odeme', m.name)}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label={tt('musteriler.tahsilat.tutar', { simge: paraSimgesi() })} error={collectError}>
              <Input
                value={collect.amount}
                onChange={(e) => {
                  setCollect({ ...collect, amount: e.target.value });
                  setCollectError(null);
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !e.repeat) void doCollect();
                }}
                inputMode="decimal"
                enterKeyHint="done"
                className="tabular text-right"
              />
            </Field>
            {/* İşlem kodu (KP-18): yalnız kod soran türde (profili varsayılan olmayan kasa) */}
            {collectMethod?.reference && (
              <div>
                <IslemKoduAlani
                  method={collectMethod}
                  value={refText}
                  onChange={(v) => {
                    setRefText(v);
                    setRefError(null);
                  }}
                  onEnter={() => void doCollect()}
                  inputRef={refInput}
                  showError={false}
                />
                {refError && (
                  <p role="alert" className="mt-1 text-xs text-[var(--admin-danger-ink)]">
                    {refError}
                  </p>
                )}
              </div>
            )}
          </div>
        )}
      </Modal>

      <Modal
        open={!!address}
        onClose={() => setAddress(null)}
        persistent={busy === 'address'}
        size="sm"
        title={tt('musteriler.adresEkle')}
        subtitle={c?.name}
        footer={
          <div className="grid grid-cols-2 gap-2">
            <Button onClick={() => setAddress(null)}>{tt('ui.vazgec')}</Button>
            <Button variant="primary" loading={busy === 'address'} onClick={saveAddress}>
              {tt('musteriler.adres.kaydet')}
            </Button>
          </div>
        }
      >
        {address && (
          <div className="space-y-3 p-5">
            <Field label={tt('musteriler.adres.baslik')}>
              <Input value={address.title} onChange={(e) => setAddress({ ...address, title: e.target.value })} maxLength={30} placeholder={tt('musteriler.adres.baslikOrnek')} />
            </Field>
            <Field label={tt('musteriler.adres.etiket')} required error={addressError}>
              <Textarea
                value={address.address}
                onChange={(e) => {
                  setAddress({ ...address, address: e.target.value });
                  setAddressError(null);
                }}
                maxLength={400}
                placeholder={tt('musteriler.adres.ornek')}
              />
            </Field>
          </div>
        )}
      </Modal>
    </div>
  );
}
