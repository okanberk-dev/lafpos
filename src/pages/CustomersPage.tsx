import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Cake, ChevronLeft, Gift, Mail, MapPin, Phone, Plus, Receipt, Wallet } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { paraKesri, paraSimgesi, parseTL, tl, tlPlain } from '@shared/money';
import { fmtDateTime, isCalendarDate } from '@shared/time';
import { collectConfirmFor } from '@shared/odeme-onay';
import { Button } from '@/components/ui/Button';
import { Field, Input, SearchInput, Select, Textarea } from '@/components/ui/Field';
import { confirmDialog, promptDialog } from '@/components/ui/Confirm';
import { Modal } from '@/components/ui/Modal';
import { Badge, Card, EmptyState, ErrorState, ListSkeleton, PageHeader, Skeleton, Stat } from '@/components/ui/misc';
import { cn } from '@/lib/cn';
import { ApiError, errorMessage, get, patch, post } from '@/lib/api';
import { withApproval } from '@/lib/approval';
import { useCan } from '@/lib/auth';
import { useBoot } from '@/lib/boot';
import { useFinePointer, useMediaQuery } from '@/lib/hooks';
import { denemeBirakilir, newRequestId } from '@/lib/requestId';
import { fmtPhone, joinMeta, telHref } from '@/lib/text';
import { toast } from '@/lib/toast';
import { useT } from '@/lib/dil';
import { IslemKoduAlani, islemKoduDurumu, islemKoduGovdesi, yineDeKullanSor } from '@/components/IslemKoduAlani';
import { useEk } from '@/lib/profilKapisi';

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
  ledger: { id: string; kind: 'borc' | 'tahsilat' | 'duzeltme'; amount: number; note: string | null; createdAt: number; paymentId: string | null; methodId: string | null; dayId: string | null }[];
  addresses: { id: string; title: string; address: string; note: string | null }[];
  orders: { id: string; no: number; total: number; openedAt: number; status: string; type: string }[];
}

/** Hesap hareketinin türü, sözlükten (Türkçesi eski metin) */
const LEDGER_LABEL = { borc: 'musteri.hareket.borc', tahsilat: 'musteri.hareket.tahsilat', duzeltme: 'musteri.hareket.duzeltme' } as const;
const emptyForm = () => ({ name: '', phone: '', email: '', birthday: '', note: '', creditLimit: '' });
/** Tutar alanının ipucu; tam ana birimli para biriminde (kesir 0) kuruşsuz örnekle */
const moneyHint = () => (paraKesri() > 0 ? 'Tutarı ör. 500 ya da 1.250,50 biçiminde yazın' : `Tutarı ör. 500 ya da ${tlPlain(125000)} biçiminde yazın`);
const birthdayFmt = new Intl.DateTimeFormat('tr-TR', { timeZone: 'UTC', day: 'numeric', month: 'long' });
/** Doğum günü yılsız: "14 Mayıs" */
const fmtBirthday = (d: string) => (isCalendarDate(d) ? birthdayFmt.format(new Date(`${d}T12:00:00Z`)) : d);

export default function CustomersPage() {
  const boot = useBoot();
  const can = useCan();
  const qc = useQueryClient();
  const [q, setQ] = useState('');
  const [selected, setSelected] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const list = useQuery({ queryKey: ['customers', 'list', q], queryFn: () => get<Customer[]>(`/customers?q=${encodeURIComponent(q)}&limit=100`) });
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
  /** Süren tahsilat denemesi: aynı ekranda aynı girdilerle yeniden basılan "Tahsil et" ikinci kez yazılmaz */
  const attempt = useRef<{ key: string; id: string } | null>(null);
  const [address, setAddress] = useState<{ title: string; address: string } | null>(null);
  const [addressError, setAddressError] = useState<string | null>(null);
  // Kayıt yazan her düğme istek sürerken kilitli (ikinci dokunuş ikinci müşteriyi, tahsilatı ya da adresi yazmaz)
  const [busy, setBusy] = useState<null | 'save' | 'collect' | 'address' | 'redeem' | 'void'>(null);
  // Yanlış girilen tahsilatın aynı gün iptali (KS33): önce yalnız mağazada (kafede düğme yok, uç 403)
  const tahsilatIptali = useEk('magazaSatis');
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
    setSelected(id);
    if (!wide) focusTo.current = { detail: true };
  };
  const backToList = () => {
    if (selected) focusTo.current = { row: selected };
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
      setFormError({ name: form.name.trim() ? undefined : 'Ad soyad gerekli', creditLimit: limitBad ? moneyHint() : undefined });
      if (!form.name.trim()) nameRef.current?.focus();
      return;
    }
    setBusy('save');
    try {
      const body = { name: form.name, phone: form.phone || null, email: form.email || null, birthday: form.birthday || null, note: form.note || null, creditLimit: form.creditLimit.trim() ? parseTL(form.creditLimit) : null };
      const res = await withApproval((pin) => post<{ id: string }>('/customers', { ...body, approverPin: pin }));
      if (!res) return;
      toast.ok('Müşteri kaydedildi');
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
      setCollectError('Tutarı girin');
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
    const ask = collectConfirmFor({ method: boot.paymentMethods.find((m) => m.id === collect.methodId), amount });
    if (ask && !(await confirmDialog(ask))) return;
    // Ekranda görülen bakiye değiştiyse (tahsilat yazıldı, ekran yenilendi) yeni denemedir; kod soran türde kod da
    const key = JSON.stringify([selected, collect.methodId, amount, detail.data?.customer.balance ?? null, ...(ref.sor ? [ref.kod] : [])]);
    if (attempt.current?.key !== key) {
      attempt.current = { key, id: newRequestId() };
      refOverride.current = false;
    }
    const requestId = attempt.current.id;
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
      toast.ok('Tahsilat alındı');
      setCollect(null);
      refresh();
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
   * Bugünün iptal edilmemiş tahsilatı (KS33): neden sorulur, yetkili onayıyla iptal edilir; bakiye ve beklenen nakit geri
   * gelir. Ödeme türü ve tutar sorunun gövdesinde
   */
  const voidCollection = async (l: Detail['ledger'][number]) => {
    if (!l.paymentId || busy) return;
    const method = boot.paymentMethods.find((m) => m.id === l.methodId)?.name;
    const reason = await promptDialog({
      title: tt('tahsilatIptali.baslik'),
      body: tt('tahsilatIptali.govde', { odeme: `${method ? `${method} · ` : ''}${tl(Math.abs(l.amount))}` }),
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
      setAddressError('Adres en az 3 harf olmalı');
      return;
    }
    setBusy('address');
    try {
      // Başlık boşsa sunucu "Ev" yazar
      await post(`/customers/${selected}/addresses`, { title: address.title.trim() || undefined, address: address.address.trim() });
      toast.ok('Adres eklendi');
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
  const iptalEdilebilir = (l: Detail['ledger'][number]) =>
    tahsilatIptali && can('cari.yonet') && l.kind === 'tahsilat' && !!l.paymentId && !iptalEdilen.has(l.paymentId) && !!boot.day && l.dayId === boot.day.id;

  // Tek dokunuş karttaki damgaları düşürür: önce sorulur
  const redeem = async (cust: Customer) => {
    if (busy) return;
    if (!(await confirmDialog({ title: `${goal} damga kullanılsın mı`, body: `Müşteriye bir içecek ikram edilir; kartta ${cust.stamps - goal} damga kalır`, confirmLabel: 'Damgaları kullan', tone: 'primary' }))) return;
    setBusy('redeem');
    try {
      const r = await withApproval((pin) => post(`/customers/${cust.id}/redeem`, { approverPin: pin }));
      if (r) {
        toast.ok(`${goal} damga kullanıldı; bir içecek ikram edin`);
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
      title: 'Açık hesap sınırı',
      body: cust.name,
      label: `Açık hesap sınırı (${paraSimgesi()})`,
      hint: 'boşsa sınırsız',
      placeholder: 'Ör. 500',
      initial: cust.creditLimit != null ? String(cust.creditLimit / 100).replace('.', ',') : '',
      inputMode: 'decimal',
      validate: (v) => (v && parseTL(v) == null ? moneyHint() : null),
      confirmLabel: 'Sınırı kaydet',
      tone: 'primary',
    });
    if (limit === null) return;
    try {
      await withApproval((pin) => patch(`/customers/${cust.id}`, { creditLimit: limit ? parseTL(limit) : null, approverPin: pin }));
      toast.ok('Açık hesap sınırı kaydedildi');
      refresh();
    } catch (e) {
      toast.err(errorMessage(e));
    }
  };

  return (
    // Innex: zeminde iki beyaz kart (liste ve kayıt), Masalar ekranıyla aynı iskelet. Telefon ve tablette biri
    // görünür: liste ya da seçilen müşteri (geri düğmesiyle listeye dönülür); iki kaydırma alanı iç içe sıkışmaz
    // Kitin sahnesi: sahnede iki yaprak (liste ve kayıt)
    <div className="lp-stage lg:flex-row lg:gap-4">
      <aside className={cn('lp-leaf flex min-h-0 flex-col overflow-hidden lg:w-[400px] lg:flex-none', selected ? 'max-lg:hidden' : 'flex-1')}>
        <div className="space-y-3 p-4 pb-3">
          <PageHeader
            title="Müşteriler"
            subtitle={stamps ? 'Damga kartı, açık hesap ve adresler' : 'Açık hesap ve adresler'}
            actions={
              <Button variant="primary" icon={<Plus className="size-4" />} onClick={openCreate}>
                Yeni müşteri
              </Button>
            }
          />
          <SearchInput value={q} onChange={setQ} label="Müşteri ara" placeholder="Ad ya da telefon" />
        </div>
        <ul className="scroll-thin min-h-0 flex-1 divide-y divide-[var(--admin-divider)] overflow-y-auto">
          {list.isPending && (
            <li>
              <ListSkeleton rows={8} className="p-4" />
            </li>
          )}
          {list.isError && !list.data && (
            <li>
              <ErrorState compact title="Müşteriler alınamadı" error={list.error} retrying={list.isFetching} onRetry={() => void list.refetch()} />
            </li>
          )}
          {(list.data ?? []).map((x) => (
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
                  <span className="block truncate font-medium">{x.name}</span>
                  <span className="block truncate text-xs text-muted">{joinMeta([x.phone && fmtPhone(x.phone), `${x.visits} ziyaret`])}</span>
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
          {list.isSuccess && list.data.length === 0 && (
            <li>
              {/* Ekleme düğmesi başlıkta: boş durum ikinci bir çağrı yapmaz */}
              <EmptyState compact art={q ? 'arama' : 'kupon'} title={q ? 'Müşteri bulunamadı' : 'Henüz müşteri yok'}>
                {q ? 'Ad ya da telefonun bir bölümünü yazın' : 'Açık hesap ve adres için müşteri kaydı açın'}
              </EmptyState>
            </li>
          )}
        </ul>
      </aside>

      <section ref={detailRef} className={cn('lp-leaf scroll-thin min-h-0 flex-1 overflow-y-auto p-4 md:p-6', !selected && 'max-lg:hidden')}>
        {selected && (
          <Button size="sm" variant="ghost" icon={<ChevronLeft className="size-4" />} className="-ml-2 mb-2 lg:hidden" onClick={backToList}>
            Müşteriler
          </Button>
        )}
        {!selected ? (
          <EmptyState icon={<Wallet />} title="Bir müşteri seçin">
            {stamps ? 'Açık hesap bakiyesi, tahsilat, damga kartı ve sipariş geçmişi burada görünür' : 'Açık hesap bakiyesi, tahsilat ve sipariş geçmişi burada görünür'}
          </EmptyState>
        ) : detail.isPending ? (
          // Seçilen müşterinin kartı gelene dek iskelet ("Bir müşteri seçin" denmez; zaten seçildi)
          <div role="status" aria-label="Müşteri yükleniyor…" className="space-y-4">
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
          <ErrorState title="Müşteri bilgisi alınamadı" error={detail.error} retrying={detail.isFetching} onRetry={() => void detail.refetch()} />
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
                      Hediye içecek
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
                      Tahsilat al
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
                          doğum günü {fmtBirthday(c.birthday)}
                        </span>
                      )}
                    </div>
                  )}
                  {c.note && <p className="mt-1 text-pretty text-sm italic text-ink-2">{c.note}</p>}
                </div>
              )}
            </div>
            <div className={cn('grid grid-cols-2 gap-3', stamps ? 'lg:grid-cols-4' : 'lg:grid-cols-3')}>
              <Stat label="Açık hesap" value={tl(c.balance)} hint={c.creditLimit != null ? `sınır ${tl(c.creditLimit)}` : 'sınırsız'} tone={c.creditLimit != null && c.balance > c.creditLimit ? 'bad' : undefined} />
              {stamps && <Stat label="Damga" value={`${c.stamps} / ${goal}`} />}
              <Stat label="Toplam harcama" value={tl(c.totalSpent)} />
              <Stat label="Ziyaret" value={String(c.visits)} hint={c.lastVisitAt ? `son ${fmtDateTime(c.lastVisitAt)}` : undefined} />
            </div>
            <div className="grid gap-3 lg:grid-cols-2 lg:items-start">
              {/* Sınır, bakiyesini değiştirdiği hesabın kartında */}
              <Card
                title="Hesap hareketleri"
                actions={
                  can('cari.yonet') && (
                    <Button size="sm" onClick={() => void changeLimit(c)}>
                      Sınırı değiştir
                    </Button>
                  )
                }
              >
                {detail.data!.ledger.length === 0 ? (
                  <EmptyState compact title="Hareket yok">
                    Açık hesaba yazılan satış ve tahsilat burada
                  </EmptyState>
                ) : (
                  <ul className="divide-y divide-[var(--admin-divider)]">
                    {detail.data!.ledger.map((l) => (
                      // Açıklama üstte, tür ve tarih altında; tutar bakiyeye etkisiyle (borç artı, tahsilat eksi ve yeşil)
                      <li key={l.id} className="flex items-center gap-3 px-4 py-2.5 text-sm">
                        <span className="min-w-0 flex-1">
                          <span className="block truncate font-medium">{l.note || tt(LEDGER_LABEL[l.kind])}</span>
                          <span className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted">
                            {l.note && <Badge>{tt(LEDGER_LABEL[l.kind])}</Badge>}
                            {tahsilatIptali && l.kind === 'tahsilat' && l.paymentId && iptalEdilen.has(l.paymentId) && <Badge>{tt('tahsilatIptali.iptalEdildi')}</Badge>}
                            <span className="tabular">{fmtDateTime(l.createdAt)}</span>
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
                title="Adresler"
                actions={
                  <Button
                    size="sm"
                    icon={<MapPin className="size-4" />}
                    onClick={() => {
                      setAddressError(null);
                      setAddress({ title: 'Ev', address: '' });
                    }}
                  >
                    Adres ekle
                  </Button>
                }
              >
                {detail.data!.addresses.length === 0 ? (
                  <EmptyState compact title="Adres yok">
                    Paket siparişte adres buradan seçilir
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
            <Card title="Son siparişler">
              {detail.data!.orders.length === 0 ? (
                <EmptyState compact icon={<Receipt />} title="Henüz sipariş yok">
                  Bu müşteri adisyona eklenince siparişleri burada görünür
                </EmptyState>
              ) : (
                <ul className="divide-y divide-[var(--admin-divider)]">
                  {detail.data!.orders.map((o) => (
                    <li key={o.id} className="flex items-center justify-between gap-3 px-4 py-2.5 text-sm">
                      <span className="tabular min-w-0">
                        #{o.no} <span className="text-muted">· {fmtDateTime(o.openedAt)}</span>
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
        title="Yeni müşteri"
        footer={
          <div className="grid grid-cols-2 gap-2 sm:flex sm:justify-end">
            <Button onClick={() => setCreating(false)}>Vazgeç</Button>
            <Button variant="primary" loading={busy === 'save'} onClick={save}>
              Müşteriyi kaydet
            </Button>
          </div>
        }
      >
        <div className="grid gap-3 p-5 sm:grid-cols-2">
          <Field label="Ad soyad" className="sm:col-span-2" required error={formError.name}>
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
          <Field label="Telefon">
            <Input type="tel" value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} maxLength={30} inputMode="tel" spellCheck={false} />
          </Field>
          <Field label="E-posta">
            <Input value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} maxLength={120} type="email" spellCheck={false} autoCapitalize="none" />
          </Field>
          <Field label="Doğum günü">
            <Input value={form.birthday} onChange={(e) => setForm({ ...form, birthday: e.target.value })} type="date" />
          </Field>
          {can('cari.yonet') && (
            <Field label={`Açık hesap sınırı (${paraSimgesi()})`} hint="boşsa sınırsız" error={formError.creditLimit}>
              <Input
                value={form.creditLimit}
                onChange={(e) => {
                  setForm({ ...form, creditLimit: e.target.value });
                  setFormError((x) => ({ ...x, creditLimit: undefined }));
                }}
                inputMode="decimal"
                placeholder="Ör. 500"
              />
            </Field>
          )}
          <Field label="Not" className="sm:col-span-2">
            <Textarea value={form.note} onChange={(e) => setForm({ ...form, note: e.target.value })} maxLength={300} />
          </Field>
          <p className="text-pretty text-xs text-muted sm:col-span-2">Kişisel veriler yalnız bu kafe bilgisayarında tutulur, başka sisteme gönderilmez (KVKK)</p>
        </div>
      </Modal>

      <Modal
        open={!!collect}
        onClose={() => setCollect(null)}
        persistent={busy === 'collect'}
        size="sm"
        title="Açık hesap tahsilatı"
        subtitle={c ? `${c.name} · bakiye ${tl(c.balance)}` : ''}
        footer={
          <div className="grid grid-cols-2 gap-2">
            <Button onClick={() => setCollect(null)}>Vazgeç</Button>
            <Button variant="ink" loading={busy === 'collect'} onClick={doCollect}>
              {collectAmount > 0 ? `${tl(collectAmount)} tahsil et` : 'Tahsil et'}
            </Button>
          </div>
        }
      >
        {collect && (
          <div className="space-y-3 p-5">
            <p className="text-pretty text-[13px] text-muted">Tahsilat ciroya girmez (satış zaten açık hesaba yazıldı); nakitse kasaya girer</p>
            <Field label="Ödeme türü">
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
                    {m.name}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label={`Tutar (${paraSimgesi()})`} error={collectError}>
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
        title="Adres ekle"
        subtitle={c?.name}
        footer={
          <div className="grid grid-cols-2 gap-2">
            <Button onClick={() => setAddress(null)}>Vazgeç</Button>
            <Button variant="primary" loading={busy === 'address'} onClick={saveAddress}>
              Adresi kaydet
            </Button>
          </div>
        }
      >
        {address && (
          <div className="space-y-3 p-5">
            <Field label="Başlık">
              <Input value={address.title} onChange={(e) => setAddress({ ...address, title: e.target.value })} maxLength={30} placeholder="Ör. ev, iş" />
            </Field>
            <Field label="Adres" required error={addressError}>
              <Textarea
                value={address.address}
                onChange={(e) => {
                  setAddress({ ...address, address: e.target.value });
                  setAddressError(null);
                }}
                maxLength={400}
                placeholder="Mahalle, cadde, no, daire"
              />
            </Field>
          </div>
        )}
      </Modal>
    </div>
  );
}
