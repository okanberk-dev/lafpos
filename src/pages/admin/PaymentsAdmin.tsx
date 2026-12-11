import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Banknote, CreditCard, Globe, Landmark, type LucideIcon, NotebookPen, Pencil, Plus, Power, Save, Smartphone, UtensilsCrossed, Wallet } from 'lucide-react';
import { useState } from 'react';
import { PAYMENT_CHANNELS, type PaymentChannel } from '@shared/labels';
import { PLATFORM_LABEL } from '@shared/platforms';
import { islemKoduAcik, mobilParaAcik } from '@shared/profil';
import { type IslemKoduAyari, islemKoduSorulur } from '@shared/islem-kodu';
import { useT } from '@/lib/dil';
import { useKapi } from '@/lib/profilKapisi';
import type { PaymentMethodDTO } from '@shared/types';
import { type ExternalMealPlan, type MealPosPlan, TAHSILAT_YOLU_KISA, TAHSILAT_YOLU_LABEL, type TahsilatYolu } from '@shared/yemek-karti';
import { ActionMenu, Badge, CARD, type Column, DataTable, EmptyState, PageHeader, QuickLook, Segmented, TableSkeleton } from '@/components/admin/ui';
import { Terim } from '@/components/ui/Terim';
import { Button } from '@/components/ui/Button';
import { Field, Input, NumberInput, Select, Toggle } from '@/components/ui/Field';
import { ErrorState } from '@/components/ui/misc';
import { errorMessage, get, patch, post } from '@/lib/api';
import { cn } from '@/lib/cn';
import { useBootQuery } from '@/lib/boot';
import { useFinePointer } from '@/lib/hooks';
import { joinMeta } from '@/lib/text';
import { toast } from '@/lib/toast';

/** Sunucunun satırı; yemek kartında `pos` (POS'tan alınırsa yazarkasa yolu) ve `phone` (telefondan alınırsa mali fiş) */
type Method = PaymentMethodDTO & { sort: number; active: boolean; collectVia: TahsilatYolu; pos?: MealPosPlan; phone?: ExternalMealPlan; deviceAuto?: boolean };
type Draft = Omit<Method, 'id'> & { id?: string };

/** Türler; `mobil` (mobil para, M-Pesa; KP-8) seçicide yalnız profili varsayılan olmayan şubede görünür (shared/profil.ts `mobilParaAcik`) */
const KIND: Record<Method['kind'], string> = { nakit: 'Nakit', kart: 'Kredi kartı', yemek: 'Yemek kartı', havale: 'Havale / EFT', cari: 'Açık hesap', online: 'Yemek platformu', diger: 'Diğer', mobil: 'Mobil para' };
const ZFIELD = { cash: 'Nakit', card: 'Kredi kartı', meal_card: 'Yemek kartı', online: 'Online', other: 'Diğer' };
/** Türün olağan lafmaliyet alanı: tür değişince alan da ona geçer (nakit türü yalnız Nakit alanına gider) */
const ZFIELD_OF: Record<Method['kind'], Method['zField']> = { nakit: 'cash', kart: 'card', yemek: 'meal_card', havale: 'other', cari: 'other', online: 'online', diger: 'other', mobil: 'other' };
/** Türün bağlanabildiği tek alan: nakit yalnız Nakit'e, mobil para yalnız Diğer'e (sunucu da denetler) */
const ONLY_FIELD: Partial<Record<Method['kind'], Method['zField']>> = { nakit: 'cash', mobil: 'other' };
/** Komisyon kanalının ekrandaki adı (kayıtta lafmaliyet'in anahtarı durur: pluxee, getir…); platformlar Paket platformlarındaki adla */
const CHANNEL_LABEL: Record<PaymentChannel, string> = { pluxee: 'Pluxee', multinet: 'Multinet', edenred: 'Edenred', setcard: 'Setcard', metropol: 'Metropol', ...PLATFORM_LABEL };
const channelName = (c: string) => CHANNEL_LABEL[c as PaymentChannel] ?? c;
/** Türün ikonu: kasanın ödeme penceresindeki karoyla aynı (PaymentModal PAY_ICON) */
const KIND_ICON: Record<Method['kind'], LucideIcon> = { nakit: Banknote, kart: CreditCard, yemek: UtensilsCrossed, havale: Landmark, cari: NotebookPen, online: Globe, diger: Wallet, mobil: Smartphone };

/**
 * Türün karosu, kasadaki gibi (PaymentModal PayIcon): rengin açık tonunda yumuşak kare, içinde türün ikonu rengin koyu
 * tonunda; gecede zemin bir ton belirgin (--cat-bg, --cat-ink). Yönetim satırı kasiyerin gördüğünü gösterir, düz renk
 * karesi değil. Kapalı türde karo griye döner; durumu rozet söyler, yazılar okunur kalır
 */
function KindTile({ kind, color, off, small }: { kind: Method['kind']; color: string; off?: boolean; small?: boolean }) {
  const Icon = KIND_ICON[kind] ?? Wallet;
  return (
    <span
      aria-hidden="true"
      className={cn('grid shrink-0 place-items-center rounded-lg', small ? 'size-7 [&>svg]:size-[15px]' : 'size-9 [&>svg]:size-[18px]', off && 'opacity-60 saturate-0')}
      style={{ background: `color-mix(in oklab, ${color} var(--cat-bg, 16%), var(--surface))`, color: `color-mix(in oklab, ${color} var(--cat-ink, 78%), var(--admin-text))` }}
    >
      <Icon className="stroke-2" />
    </span>
  );
}

/**
 * Tahsilat yolu (yalnız yemek kartı): satırda ve çekmecede iki seçenekli segment "Telefondan" / "POS’tan" (sahip, 30 Kas
 * 2026), tek dokunuşla değişir. Uzun adı (`TAHSILAT_YOLU_LABEL`) ipucu ve denetim kaydı söyler; ne olacağı satırın altında
 */
const VIA: { value: TahsilatYolu; label: string }[] = [
  { value: 'harici', label: TAHSILAT_YOLU_KISA.harici },
  { value: 'cihaz', label: TAHSILAT_YOLU_KISA.cihaz },
];

/**
 * Seçili yolun bu kurulumda ne yapacağı (satırın altı, çekmece): telefondan alınan kart kasada onayla alınır ve fişin
 * nasıl kesileceği; POS'tan alınan kartın yazarkasaya nasıl gittiği ya da neden gitmediği (eşleme, araç, uygulama eksik:
 * uyarı rengi). Sunucunun kararıdır (`shared/yemek-karti.ts` `mealPosPlan`, `externalMealPlan`)
 */
function viaNote(m: Pick<Method, 'collectVia' | 'pos' | 'phone' | 'deviceAuto'>): { text: string; warn: boolean } | null {
  if (m.collectVia === 'harici') {
    if (!m.phone) return { text: 'Kasada onayla alınır (“Ödemeyi aldığınıza emin misiniz?”)', warn: false };
    // Otomatik gönderim kapalıysa Öde cihaza bir şey göndermez: bilgi fişi de kesilmez (ödeme penceresinin onayı da öyle der)
    if (m.phone.send && m.deviceAuto === false) return { text: 'Kasada onayla alınır; “Ödemeyi alınca cihaza gönder” kapalı: ödeme AsilPOS’a yazılır, fiş yazarkasadan ayrıca kesilir', warn: false };
    return { text: m.phone.send ? 'Kasada onayla alınır; yazarkasa yalnız bilgi fişini keser' : 'Kasada onayla alınır; ödeme AsilPOS’a yazılır, fiş yazarkasadan ayrıca kesilir', warn: false };
  }
  return m.pos ? { text: m.pos.note, warn: m.pos.warn } : null;
}

function ViaNote({ m, className }: { m: Pick<Method, 'collectVia' | 'pos' | 'phone' | 'deviceAuto'>; className?: string }) {
  const n = viaNote(m);
  if (!n) return null;
  return <span className={cn('block whitespace-normal text-pretty text-xs leading-4', n.warn ? 'font-medium text-[var(--admin-danger-ink)]' : 'text-[var(--admin-text-mute)]', className)}>{n.text}</span>;
}

/** Çekmecenin bölüm başlığı kart başlığının ölçüsünde (16/600): 13 px alan etiketlerinden ayrılır (Ürünler'deki gibi) */
const SECTION_TITLE = 'text-base font-semibold leading-6 tracking-[-0.015em] text-[var(--admin-text)]';

export default function PaymentsAdmin() {
  const qc = useQueryClient();
  const data = useQuery({ queryKey: ['admin', 'methods'], queryFn: () => get<Method[]>('/admin/payment-methods') });
  const fine = useFinePointer();
  // Mobil para yalnız profili varsayılan olmayan şubede seçilir: Türkiye'nin seçicisi bugünkü yedi tür
  const profil = useBootQuery().data?.profil;
  const mobilAcik = mobilParaAcik(profil);
  // İşlem kodu ayarı (KP-18) yalnız profili varsayılan olmayan şubede: Türkiye'nin çekmecesi ve isteği bugünkü gibi
  const kodAcik = islemKoduAcik(profil);
  const tt = useT();
  const KOD_AYARI: { value: IslemKoduAyari | 'yok'; label: string }[] = [
    { value: 'yok', label: tt('islemKodu.ayar.yok') },
    { value: 'istege', label: tt('islemKodu.ayar.istege') },
    { value: 'zorunlu', label: tt('islemKodu.ayar.zorunlu') },
  ];
  // Yemek kartı, platform türü ve komisyon kanalları Türkiye kafesinin (KP-12): mağazada ve yurt dışında seçicide yok
  const yemekAcik = useKapi('yemekKarti');
  const platformAcik = useKapi('paketPlatform');
  const [edit, setEdit] = useState<Draft | null>(null);
  const [saving, setSaving] = useState(false);
  const [tried, setTried] = useState(false);
  const openEdit = (d: Draft) => {
    setTried(false);
    setEdit(d);
  };
  const refresh = () => {
    qc.invalidateQueries({ queryKey: ['admin', 'methods'] });
    qc.invalidateQueries({ queryKey: ['bootstrap'] });
  };
  const nameError = edit && !edit.name.trim() ? 'Ad gerekli' : null;
  const save = async () => {
    if (!edit) return;
    if (nameError) {
      setTried(true);
      return;
    }
    setSaving(true);
    try {
      // Tahsilat yolu yalnız yemek kartında gider (öteki türde sunucu saklamaz); `pos`, `phone` ve `deviceAuto` sunucunun kararı, gitmez
      // eslint-disable-next-line @typescript-eslint/no-unused-vars
      const { id, collectVia, pos, phone, deviceAuto, reference, ...rest } = edit;
      // İşlem kodu ayarı yalnız kapı açıkken gider ("Sorulmaz" boş yazar); Türkiye'de gövde bugünkü gibi
      const kodlu = kodAcik ? { reference: islemKoduSorulur(rest.kind) ? (reference ?? null) : null } : {};
      const body = { ...(rest.kind === 'yemek' ? { ...rest, collectVia } : rest), ...kodlu };
      if (id) await patch(`/admin/payment-methods/${id}`, body);
      else await post('/admin/payment-methods', body);
      toast.ok(`${edit.name} kaydedildi`);
      setEdit(null);
      refresh();
    } catch (e) {
      toast.err(errorMessage(e));
    } finally {
      setSaving(false);
    }
  };
  // Personel'deki gibi: kapatma onay sormaz, bildirimdeki "Geri al" eski durumu yazar
  const setActive = async (m: Method, active: boolean) => {
    try {
      await patch(`/admin/payment-methods/${m.id}`, { active });
      toast.ok(`${m.name} ${active ? 'etkinleştirildi' : 'kapatıldı'}`, { action: { label: 'Geri al', run: () => void setActive(m, !active) } });
      refresh();
    } catch (e) {
      toast.err(errorMessage(e));
    }
  };
  // Tahsilat yolu tek dokunuşla (Yönetim › Ödeme türleri; sunucu ayar.yonet ister ve denetim kaydına yazar). Bildirimdeki
  // "Geri al" eski yolu yazar; eşleme silinmez, POS'a geri alınca yazarkasa eskisi gibi o kartın uygulamasını açar
  const setCollect = async (m: Method, to: TahsilatYolu) => {
    if (m.collectVia === to) return;
    try {
      await patch(`/admin/payment-methods/${m.id}`, { collectVia: to });
      toast.ok(to === 'harici' ? `${m.name} telefondan alınıyor: kasada onayla alınır, yazarkasada kart işlemi başlamaz` : `${m.name} POS’tan alınıyor: ödeme yazarkasa POS’a gider`, { action: { label: 'Geri al', run: () => void setCollect({ ...m, collectVia: to }, m.collectVia) } });
      refresh();
    } catch (e) {
      toast.err(errorMessage(e));
    }
  };
  const swatch = (m: Method) => <KindTile kind={m.kind} color={m.color} off={!m.active} />;
  // Ad ve tür: tabloda türün karosunun yanında, telefonun satır kartında başlık (karo kartın solunda, alt satır adın
  // hizasından başlar)
  const named = (m: Method) => (
    <span className="min-w-0">
      <span className={cn('block font-medium md:whitespace-nowrap', m.active ? 'text-[var(--admin-text)]' : 'text-[var(--admin-text-soft)]')}>{m.name}</span>
      {/* Tür adla aynıysa yinelenmez ("Nakit / Nakit") */}
      {KIND[m.kind] !== m.name && <span className="block text-xs text-[var(--admin-text-mute)] md:whitespace-nowrap">{KIND[m.kind]}</span>}
    </span>
  );
  const columns: Column<Method>[] = [
    {
      key: 'ad',
      header: 'Ödeme türü',
      cell: (m) => (
        <span className="flex items-center gap-3">
          {swatch(m)}
          {named(m)}
        </span>
      ),
    },
    // Tablette (alt menü kartıyla dar sahne) tahsilat yoluna yer açmak için yalnız geniş ekranda; alan çekmecede ve
    // telefonun satır kartında (türden farklıysa) görünür
    { key: 'z', header: 'Asil paneli alanı', cell: (m) => ZFIELD[m.zField], hideBelow: 'xl' },
    { key: 'kanal', header: 'Komisyon kanalı', cell: (m) => (m.channel ? channelName(m.channel) : <span className="text-[var(--admin-text-mute)]">Yok</span>) },
    {
      key: 'yol',
      header: 'Tahsilat yolu',
      cell: (m) =>
        m.kind === 'yemek' ? (
          // Segment sütunda daralmaz (kendi kaydırıcısında "Telefondan" gizlenirdi): sütun ona göre genişler. Altında seçili
          // yolun bu kurulumda ne yaptığı; eşleme ya da uygulama eksikse uyarı rengi
          <span className="flex flex-col items-start gap-1" title={TAHSILAT_YOLU_LABEL[m.collectVia]}>
            <Segmented label={`${m.name} tahsilat yolu`} value={m.collectVia} onChange={(v) => void setCollect(m, v)} options={VIA} className="max-w-none shrink-0 overflow-visible" />
            <ViaNote m={m} className="max-w-[18rem]" />
          </span>
        ) : (
          <span className="text-[var(--admin-text-mute)]">—</span>
        ),
      hideOnPhone: true,
    },
    // İç sıra numarası: tablette adlara ve tahsilat yoluna yer açmak için yalnız geniş ekranda
    { key: 'sira', header: 'Sıra', align: 'right', cell: (m) => <span className="tabular-nums">{m.sort}</span>, hideOnPhone: true, hideBelow: 'xl' },
    { key: 'durum', header: 'Durum', cell: (m) => <Badge tone={m.active ? 'success' : 'neutral'} dot>{m.active ? 'Etkin' : 'Kapalı'}</Badge> },
  ];

  // Yeni tür yemek kartıyla açılır; yemek kartı olmayan kasada (KP-12) kartla
  const newMethod = () => openEdit(yemekAcik ? { name: '', kind: 'yemek', zField: 'meal_card', channel: null, color: '#3f6b8a', sort: 20, active: true, collectVia: 'harici' } : { name: '', kind: 'kart', zField: 'card', channel: null, color: '#3f6b8a', sort: 20, active: true, collectVia: 'cihaz' });

  return (
    <>
      <PageHeader
        title="Ödeme türleri"
        /* Terim açıklaması başlığın ilk satırında kalır: telefonda açıklama 2-3 satırda kesilir, kesik kalan satırdaki düğmeye ulaşılamaz (e2e) */
        description={<>Her tür, varsa <Terim ad="komisyon kanalı">komisyon kanalına</Terim> ve Asil yönetim panelinin Kasa raporunda bir alana bağlanır</>}
        actions={
          <Button variant="primary" icon={<Plus className="size-4" />} onClick={newMethod}>
            Tür ekle
          </Button>
        }
      />
      {data.isPending ? (
        <TableSkeleton rows={5} />
      ) : data.isError && !data.data ? (
        <ErrorState className={CARD} title="Ödeme türleri alınamadı" error={data.error} onRetry={() => void data.refetch()} retrying={data.isFetching} />
      ) : (
        <DataTable
          caption="Ödeme türleri"
          rows={data.data ?? []}
          columns={columns}
          rowKey={(m) => m.id}
          onOpen={(m) => openEdit({ ...m })}
          selectedKey={edit?.id ?? null}
          phoneLead={swatch}
          phoneTitle={named}
          // Telefonda yalnız türden farklı olan söylenir: lafmaliyet alanı türle aynıysa yazılmaz, kanal markanın adıyla
          phoneMeta={(m) => (
            <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
              {!m.active && <Badge>Kapalı</Badge>}
              <span>
                {joinMeta([
                  ZFIELD[m.zField] !== KIND[m.kind] && `Asil paneli: ${ZFIELD[m.zField]}`,
                  m.channel && `Komisyon: ${channelName(m.channel)}`,
                  m.kind === 'yemek' && `Tahsilat: ${TAHSILAT_YOLU_KISA[m.collectVia]}`,
                  kodAcik && m.reference && `${tt('islemKodu.ayar')}: ${tt(m.reference === 'zorunlu' ? 'islemKodu.ayar.zorunlu' : 'islemKodu.ayar.istege')}`,
                ])}
              </span>
              {m.kind === 'yemek' && <ViaNote m={m} className="w-full" />}
            </span>
          )}
          actions={(m) => (
            <ActionMenu
              label={`${m.name} eylemleri`}
              items={[
                { key: 'duzenle', label: 'Düzenle', icon: <Pencil />, onSelect: () => openEdit({ ...m }) },
                // Telefonda satır tek düğme (içinde segment olmaz): yol eylem menüsünden değişir
                ...(m.kind === 'yemek'
                  ? [
                      m.collectVia === 'harici'
                        ? { key: 'yol', label: 'POS’tan al', icon: <CreditCard />, onSelect: () => void setCollect(m, 'cihaz') }
                        : { key: 'yol', label: 'Telefondan al', icon: <Smartphone />, onSelect: () => void setCollect(m, 'harici') },
                    ]
                  : []),
                { key: 'durum', label: m.active ? 'Kapat' : 'Etkinleştir', icon: <Power />, danger: m.active, onSelect: () => void setActive(m, !m.active) },
              ]}
            />
          )}
          empty={
            <EmptyState icon={<CreditCard />} title="Ödeme türü yok" action={<Button variant="primary" icon={<Plus className="size-4" />} onClick={newMethod}>Tür ekle</Button>}>
              Kasada her tür bir ödeme düğmesi olur; nakit ve kredi kartıyla başlayın
            </EmptyState>
          }
        />
      )}
      <QuickLook
        open={!!edit}
        onClose={() => setEdit(null)}
        label="Ödeme türü"
        title={edit?.id ? edit.name.trim() || 'Ödeme türü' : 'Yeni ödeme türü'}
        subtitle="Kasada ödeme düğmesi, Z’de bir satır, Asil yönetim panelinde bir alan"
        footer={
          <>
            {edit && <Toggle checked={edit.active} onChange={(v) => setEdit({ ...edit, active: v })} label="Etkin" />}
            <div className="flex-1" />
            <Button onClick={() => setEdit(null)}>Vazgeç</Button>
            <Button variant="primary" icon={<Save className="size-4" />} loading={saving} onClick={() => void save()}>
              Kaydet
            </Button>
          </>
        }
      >
        {edit && (
          // İki bölüm: kasiyerin gördüğü düğme (ad, tür, sıra, renk ve canlı önizlemesi) ve lafmaliyet'e giden satır
          <div className="space-y-6">
            <section aria-labelledby="odeme-kasa" className="space-y-3">
              <h3 id="odeme-kasa" className={SECTION_TITLE}>
                Kasa düğmesi
              </h3>
              <div className="grid gap-3 sm:grid-cols-2">
                <Field label="Ad" className="sm:col-span-2" required error={tried ? nameError : null}>
                  <Input value={edit.name} onChange={(e) => setEdit({ ...edit, name: e.target.value })} autoFocus={!edit.id && fine} placeholder="Ör. Multinet" />
                </Field>
                <Field label="Tür">
                  <Select
                    value={edit.kind}
                    onChange={(e) => {
                      const kind = e.target.value as Method['kind'];
                      // Yemek kartına geçen türün yolu varsayılandan (telefon), öteki türler hep cihaz
                      setEdit({ ...edit, kind, zField: ONLY_FIELD[kind] || edit.zField === 'cash' ? ZFIELD_OF[kind] : edit.zField, collectVia: kind === 'yemek' ? (edit.kind === 'yemek' ? edit.collectVia : 'harici') : 'cihaz' });
                    }}
                  >
                    {Object.entries(KIND)
                      .filter(([k]) => (k !== 'mobil' || mobilAcik || edit.kind === 'mobil') && (k !== 'yemek' || yemekAcik || edit.kind === 'yemek') && (k !== 'online' || platformAcik || edit.kind === 'online'))
                      .map(([k, v]) => (
                        <option key={k} value={k}>
                          {v}
                        </option>
                      ))}
                  </Select>
                </Field>
                <Field label="Sıra" hint="küçük olan önce">
                  <NumberInput value={edit.sort} min={0} max={999} fallback={0} onCommit={(sort) => setEdit({ ...edit, sort })} />
                </Field>
                <Field label="Renk" hint="kasadaki düğme" className="sm:col-span-2">
                  <span className="flex items-center gap-3">
                    {/* Kenar, köşe, gölge ve boy alanlarla aynı (3:1 kenar, köşe 10; fareyle 36, dokunmatikte 44 px) */}
                    <input
                      type="color"
                      value={edit.color}
                      onChange={(e) => setEdit({ ...edit, color: e.target.value })}
                      className="h-10 w-16 shrink-0 cursor-pointer rounded-xl border border-line-strong bg-surface p-1 shadow-[var(--shadow-control)] hover:border-[var(--admin-text-mute)] pointer-coarse:h-11 [[data-area=admin]_&]:pointer-fine:h-9"
                    />
                    {/* Canlı önizleme: kasanın ödeme penceresindeki düğme (karo ve ad); renk, tür ya da ad değişince hemen
                        görünür. Etiketin adına karışmaz (aria-hidden) */}
                    <span aria-hidden="true" className="flex h-10 min-w-0 flex-1 items-center gap-2 rounded-xl border border-line bg-surface pl-1.5 pr-3 text-sm font-semibold text-ink pointer-coarse:h-11 [[data-area=admin]_&]:pointer-fine:h-9">
                      <KindTile kind={edit.kind} color={edit.color} small />
                      <span className="min-w-0 truncate">{edit.name.trim() || KIND[edit.kind]}</span>
                    </span>
                  </span>
                </Field>
              </div>
            </section>
            {edit.kind === 'yemek' && (
              <section aria-labelledby="odeme-yol" className="space-y-3 border-t border-[var(--admin-divider)] pt-5">
                <h3 id="odeme-yol" className={SECTION_TITLE}>
                  Tahsilat yolu
                </h3>
                <Segmented
                  label="Tahsilat yolu"
                  value={edit.collectVia}
                  onChange={(collectVia) => setEdit({ ...edit, collectVia })}
                  options={VIA}
                />
                <p className="text-pretty text-xs leading-5 text-[var(--admin-text-mute)]">
                  {edit.collectVia === 'harici'
                    ? 'Para telefondaki üye işyeri uygulamasından alınır. Kasada Öde’ye basınca “Ödemeyi aldığınıza emin misiniz?” sorulur; onaylanınca ödeme alınmış sayılır, vazgeçilirse alınmaz. Yazarkasada kart işlemi başlamaz, cihaz yalnız fişi keser (kesemiyorsa ödeme AsilPOS’a yazılır, fiş cihazdan ayrıca kesilir). Gün sonunda uygulamanın günlük toplamı girilir'
                    : 'Kasada seçilince ödeme yazarkasa POS’a gider, cihaz bu kartın uygulamasını açar (Pavo’da eşlenen ödeme aracı, Token kabloluda kartın operatörü; Yönetim › Yazarkasa POS › Yemek kartları cihazda). Gün sonunda slip toplamı girilir'}
                </p>
                {/* Kaydedilmiş türde bu kurulumun kararı: eşleme, araç ya da uygulama eksikse uyarı */}
                {edit.id && <ViaNote m={edit} className="text-sm leading-5" />}
              </section>
            )}
            {kodAcik && islemKoduSorulur(edit.kind) && (
              <section aria-labelledby="odeme-kod" className="space-y-3 border-t border-[var(--admin-divider)] pt-5">
                <h3 id="odeme-kod" className={SECTION_TITLE}>
                  {tt('islemKodu.ayar')}
                </h3>
                <Segmented label={tt('islemKodu.ayar')} value={edit.reference ?? 'yok'} onChange={(v) => setEdit({ ...edit, reference: v === 'yok' ? undefined : v })} options={KOD_AYARI} />
                <p className="text-pretty text-xs leading-5 text-[var(--admin-text-mute)]">{tt('islemKodu.ayarNot')}</p>
              </section>
            )}
            <section aria-labelledby="odeme-rapor" className="space-y-3 border-t border-[var(--admin-divider)] pt-5">
              <h3 id="odeme-rapor" className={SECTION_TITLE}>
                Asil yönetim panelinin Kasa raporu
              </h3>
              <div className="grid gap-3 sm:grid-cols-2">
                <Field label="Asil paneli alanı">
                  <Select value={edit.zField} onChange={(e) => setEdit({ ...edit, zField: e.target.value as Method['zField'] })}>
                    {Object.entries(ZFIELD)
                      .filter(([k]) => (k !== 'meal_card' || yemekAcik || edit.zField === 'meal_card') && (k !== 'online' || platformAcik || edit.zField === 'online'))
                      .map(([k, v]) => (
                      <option key={k} value={k} disabled={ONLY_FIELD[edit.kind] ? ONLY_FIELD[edit.kind] !== k : k === 'cash'}>
                        {v}
                      </option>
                    ))}
                  </Select>
                </Field>
                {(yemekAcik || !!edit.channel) && (
                  <Field label="Komisyon kanalı">
                    <Select value={edit.channel ?? ''} onChange={(e) => setEdit({ ...edit, channel: e.target.value || null })}>
                      <option value="">Yok</option>
                      {PAYMENT_CHANNELS.map((c) => (
                        <option key={c} value={c}>
                          {CHANNEL_LABEL[c]}
                        </option>
                      ))}
                    </Select>
                  </Field>
                )}
              </div>
            </section>
          </div>
        )}
      </QuickLook>
    </>
  );
}
