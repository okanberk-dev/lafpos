import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Banknote, CreditCard, Globe, Landmark, type LucideIcon, NotebookPen, Pencil, Plus, Power, Save, Smartphone, UtensilsCrossed, Wallet } from 'lucide-react';
import { useState } from 'react';
import { PAYMENT_CHANNELS, type PaymentChannel } from '@shared/labels';
import { PLATFORM_LABEL } from '@shared/platforms';
import { islemKoduAcik, mobilParaAcik } from '@shared/profil';
import { type IslemKoduAyari, islemKoduSorulur } from '@shared/islem-kodu';
import { type Ceviri, useDilDegeri, useT } from '@/lib/dil';
import { hazirAd } from '@/lib/kafe-dil';
import { sunucuMetni } from '@/lib/sunucu-metni';
import { type Dil, VARSAYILAN_DIL } from '@shared/dil';
import { useEk, useKapi } from '@/lib/profilKapisi';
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
import { cariKartta, ONLY_FIELD, turunAlani } from '@/lib/odeme-alani';
import { joinMeta } from '@/lib/text';
import { toast } from '@/lib/toast';

/** Sunucunun satırı; yemek kartında `pos` (POS'tan alınırsa yazarkasa yolu) ve `phone` (telefondan alınırsa mali fiş) */
type Method = PaymentMethodDTO & { sort: number; active: boolean; collectVia: TahsilatYolu; pos?: MealPosPlan; phone?: ExternalMealPlan; deviceAuto?: boolean };
type Draft = Omit<Method, 'id'> & { id?: string };

/**
 * Türler; `mobil` (mobil para, M-Pesa; KP-8) seçicide yalnız profili varsayılan olmayan şubede görünür (shared/profil.ts
 * `mobilParaAcik`). Adı seçili dilde (KS27, `odemeTurleri.tur.*`); sıra seçicinin sırası
 */
const KINDS: Method['kind'][] = ['nakit', 'kart', 'yemek', 'havale', 'cari', 'online', 'diger', 'mobil'];
const kindName = (t: Ceviri, k: Method['kind']) => t(`odemeTurleri.tur.${k}`);
/** lafmaliyet Kasa raporunun alanları (kayıttaki anahtar), adı seçili dilde (`odemeTurleri.alan.*`) */
const ZFIELDS: Method['zField'][] = ['cash', 'card', 'meal_card', 'online', 'other'];
const ZFIELD_KEY = { cash: 'cash', card: 'card', meal_card: 'mealCard', online: 'online', other: 'other' } as const;
const zFieldName = (t: Ceviri, z: Method['zField']) => t(`odemeTurleri.alan.${ZFIELD_KEY[z]}`);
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
const viaSecenekleri = (dil: Dil): { value: TahsilatYolu; label: string }[] => [
  { value: 'harici', label: sunucuMetni(dil, TAHSILAT_YOLU_KISA.harici) },
  { value: 'cihaz', label: sunucuMetni(dil, TAHSILAT_YOLU_KISA.cihaz) },
];

/**
 * Seçili yolun bu kurulumda ne yapacağı (satırın altı, çekmece): telefondan alınan kart kasada onayla alınır ve fişin
 * nasıl kesileceği; POS'tan alınan kartın yazarkasaya nasıl gittiği ya da neden gitmediği (eşleme, araç, uygulama eksik:
 * uyarı rengi). Sunucunun kararıdır (`shared/yemek-karti.ts` `mealPosPlan`, `externalMealPlan`)
 */
function viaNote(t: Ceviri, m: Pick<Method, 'collectVia' | 'pos' | 'phone' | 'deviceAuto'>): { text: string; warn: boolean } | null {
  if (m.collectVia === 'harici') {
    if (!m.phone) return { text: t('odemeTurleri.yol.onay'), warn: false };
    // Otomatik gönderim kapalıysa Öde cihaza bir şey göndermez: bilgi fişi de kesilmez (ödeme penceresinin onayı da öyle der)
    if (m.phone.send && m.deviceAuto === false) return { text: t('odemeTurleri.yol.gonderKapali'), warn: false };
    return { text: m.phone.send ? t('odemeTurleri.yol.bilgiFisi') : t('odemeTurleri.yol.ayriFis'), warn: false };
  }
  return m.pos ? { text: m.pos.note, warn: m.pos.warn } : null;
}

function ViaNote({ m, className }: { m: Pick<Method, 'collectVia' | 'pos' | 'phone' | 'deviceAuto'>; className?: string }) {
  const dil = useDilDegeri();
  const n = viaNote(useT(), m);
  if (!n) return null;
  return <span className={cn('block whitespace-normal text-pretty text-xs leading-4', n.warn ? 'font-medium text-[var(--admin-danger-ink)]' : 'text-[var(--admin-text-mute)]', className)}>{sunucuMetni(dil, n.text)}</span>;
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
  const dil = useDilDegeri();
  const KOD_AYARI: { value: IslemKoduAyari | 'yok'; label: string }[] = [
    { value: 'yok', label: tt('islemKodu.ayar.yok') },
    { value: 'istege', label: tt('islemKodu.ayar.istege') },
    { value: 'zorunlu', label: tt('islemKodu.ayar.zorunlu') },
  ];
  // Yemek kartı, platform türü ve komisyon kanalları Türkiye kafesinin (KP-12): mağazada ve yurt dışında seçicide yok
  const yemekAcik = useKapi('yemekKarti');
  const platformAcik = useKapi('paketPlatform');
  const magaza = useEk('magazaSatis');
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
  const nameError = edit && !edit.name.trim() ? tt('odemeTurleri.adGerekli') : null;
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
      toast.ok(tt('odemeTurleri.kaydedildi', { ad: hazirAd('odeme', edit.name) }));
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
      toast.ok(tt(active ? 'odemeTurleri.etkinlestirildi' : 'odemeTurleri.kapatildi', { ad: hazirAd('odeme', m.name) }), { action: { label: tt('odemeTurleri.geriAl'), run: () => void setActive(m, !active) } });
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
      toast.ok(tt(to === 'harici' ? 'odemeTurleri.telefondanAliniyor' : 'odemeTurleri.postanAliniyor', { ad: hazirAd('odeme', m.name) }), { action: { label: tt('odemeTurleri.geriAl'), run: () => void setCollect({ ...m, collectVia: to }, m.collectVia) } });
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
      <span className={cn('block font-medium md:whitespace-nowrap', m.active ? 'text-[var(--admin-text)]' : 'text-[var(--admin-text-soft)]')}>{hazirAd('odeme', m.name)}</span>
      {/* Tür adla aynıysa yinelenmez ("Nakit / Nakit") */}
      {kindName(tt, m.kind) !== hazirAd('odeme', m.name) && <span className="block text-xs text-[var(--admin-text-mute)] md:whitespace-nowrap">{kindName(tt, m.kind)}</span>}
    </span>
  );
  const columns: Column<Method>[] = [
    {
      key: 'ad',
      header: tt('odemeTurleri.sutun.tur'),
      cell: (m) => (
        <span className="flex items-center gap-3">
          {swatch(m)}
          {named(m)}
        </span>
      ),
    },
    // Tablette (alt menü kartıyla dar sahne) tahsilat yoluna yer açmak için yalnız geniş ekranda; alan çekmecede ve
    // telefonun satır kartında (türden farklıysa) görünür
    { key: 'z', header: tt('odemeTurleri.sutun.alan'), cell: (m) => zFieldName(tt, m.zField), hideBelow: 'xl' },
    { key: 'kanal', header: tt('odemeTurleri.sutun.kanal'), cell: (m) => (m.channel ? channelName(m.channel) : <span className="text-[var(--admin-text-mute)]">{tt('odemeTurleri.yok')}</span>) },
    {
      key: 'yol',
      header: tt('odemeTurleri.sutun.yol'),
      cell: (m) =>
        m.kind === 'yemek' ? (
          // Segment sütunda daralmaz (kendi kaydırıcısında "Telefondan" gizlenirdi): sütun ona göre genişler. Altında seçili
          // yolun bu kurulumda ne yaptığı; eşleme ya da uygulama eksikse uyarı rengi
          <span className="flex flex-col items-start gap-1" title={sunucuMetni(dil, TAHSILAT_YOLU_LABEL[m.collectVia])}>
            <Segmented label={tt('odemeTurleri.yolEtiketi', { ad: hazirAd('odeme', m.name) })} value={m.collectVia} onChange={(v) => void setCollect(m, v)} options={viaSecenekleri(dil)} className="max-w-none shrink-0 overflow-visible" />
            <ViaNote m={m} className="max-w-[18rem]" />
          </span>
        ) : (
          <span className="text-[var(--admin-text-mute)]">—</span>
        ),
      hideOnPhone: true,
    },
    // İç sıra numarası: tablette adlara ve tahsilat yoluna yer açmak için yalnız geniş ekranda
    { key: 'sira', header: tt('odemeTurleri.sutun.sira'), align: 'right', cell: (m) => <span className="tabular-nums">{m.sort}</span>, hideOnPhone: true, hideBelow: 'xl' },
    { key: 'durum', header: tt('odemeTurleri.sutun.durum'), cell: (m) => <Badge tone={m.active ? 'success' : 'neutral'} dot>{m.active ? tt('odemeTurleri.etkin') : tt('odemeTurleri.kapali')}</Badge> },
  ];

  // Yeni tür yemek kartıyla açılır; yemek kartı olmayan kasada (KP-12) kartla
  const newMethod = () => openEdit(yemekAcik ? { name: '', kind: 'yemek', zField: 'meal_card', channel: null, color: '#3f6b8a', sort: 20, active: true, collectVia: 'harici' } : { name: '', kind: 'kart', zField: 'card', channel: null, color: '#3f6b8a', sort: 20, active: true, collectVia: 'cihaz' });

  // Açıklamanın terimi (`{terim}`) iki parçanın arasında. Terimin balonu Türkçe sözlükten: başka dilde düz metin
  const [aciklamaBas, aciklamaSon] = tt('odemeTurleri.aciklama').split('{terim}');
  return (
    <>
      <PageHeader
        title={tt('yonetim.bolum.odeme.ad')}
        /* Terim açıklaması başlığın ilk satırında kalır: telefonda açıklama 2-3 satırda kesilir, kesik kalan satırdaki düğmeye ulaşılamaz (e2e) */
        description={<>{aciklamaBas}{dil === VARSAYILAN_DIL ? <Terim ad="komisyon kanalı">{tt('odemeTurleri.komisyonKanalina')}</Terim> : tt('odemeTurleri.komisyonKanalina')}{aciklamaSon}</>}
        actions={
          <Button variant="primary" icon={<Plus className="size-4" />} onClick={newMethod}>
            {tt('odemeTurleri.turEkle')}
          </Button>
        }
      />
      {data.isPending ? (
        <TableSkeleton rows={5} />
      ) : data.isError && !data.data ? (
        <ErrorState className={CARD} title={tt('odemeTurleri.alinamadi')} error={data.error} onRetry={() => void data.refetch()} retrying={data.isFetching} />
      ) : (
        <DataTable
          caption={tt('yonetim.bolum.odeme.ad')}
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
              {!m.active && <Badge>{tt('odemeTurleri.kapali')}</Badge>}
              <span>
                {joinMeta([
                  zFieldName(tt, m.zField) !== kindName(tt, m.kind) && tt('odemeTurleri.meta.alan', { alan: zFieldName(tt, m.zField) }),
                  m.channel && tt('odemeTurleri.meta.kanal', { kanal: channelName(m.channel) }),
                  m.kind === 'yemek' && tt('odemeTurleri.meta.yol', { yol: sunucuMetni(dil, TAHSILAT_YOLU_KISA[m.collectVia]) }),
                  kodAcik && m.reference && tt('odemeTurleri.meta.kod', { ayar: tt('islemKodu.ayar'), deger: tt(m.reference === 'zorunlu' ? 'islemKodu.ayar.zorunlu' : 'islemKodu.ayar.istege') }),
                ])}
              </span>
              {m.kind === 'yemek' && <ViaNote m={m} className="w-full" />}
            </span>
          )}
          actions={(m) => (
            <ActionMenu
              label={tt('odemeTurleri.eylemler', { ad: hazirAd('odeme', m.name) })}
              items={[
                { key: 'duzenle', label: tt('odemeTurleri.duzenle'), icon: <Pencil />, onSelect: () => openEdit({ ...m }) },
                // Telefonda satır tek düğme (içinde segment olmaz): yol eylem menüsünden değişir
                ...(m.kind === 'yemek'
                  ? [
                      m.collectVia === 'harici'
                        ? { key: 'yol', label: tt('odemeTurleri.postanAl'), icon: <CreditCard />, onSelect: () => void setCollect(m, 'cihaz') }
                        : { key: 'yol', label: tt('odemeTurleri.telefondanAl'), icon: <Smartphone />, onSelect: () => void setCollect(m, 'harici') },
                    ]
                  : []),
                { key: 'durum', label: m.active ? tt('odemeTurleri.kapat') : tt('odemeTurleri.etkinlestir'), icon: <Power />, danger: m.active, onSelect: () => void setActive(m, !m.active) },
              ]}
            />
          )}
          empty={
            <EmptyState icon={<CreditCard />} title={tt('odemeTurleri.bos.baslik')} action={<Button variant="primary" icon={<Plus className="size-4" />} onClick={newMethod}>{tt('odemeTurleri.turEkle')}</Button>}>
              {tt('odemeTurleri.bos.ipucu')}
            </EmptyState>
          }
        />
      )}
      <QuickLook
        open={!!edit}
        onClose={() => setEdit(null)}
        label={tt('odemeTurleri.tekil')}
        title={edit?.id ? hazirAd('odeme', edit.name.trim()) || tt('odemeTurleri.tekil') : tt('odemeTurleri.yeni')}
        subtitle={tt('odemeTurleri.altBaslik')}
        footer={
          <>
            {edit && <Toggle checked={edit.active} onChange={(v) => setEdit({ ...edit, active: v })} label={tt('odemeTurleri.etkin')} />}
            <div className="flex-1" />
            <Button onClick={() => setEdit(null)}>{tt('ui.vazgec')}</Button>
            <Button variant="primary" icon={<Save className="size-4" />} loading={saving} onClick={() => void save()}>
              {tt('odemeTurleri.kaydet')}
            </Button>
          </>
        }
      >
        {edit && (
          // İki bölüm: kasiyerin gördüğü düğme (ad, tür, sıra, renk ve canlı önizlemesi) ve lafmaliyet'e giden satır
          <div className="space-y-6">
            <section aria-labelledby="odeme-kasa" className="space-y-3">
              <h3 id="odeme-kasa" className={SECTION_TITLE}>
                {tt('odemeTurleri.kasaDugmesi')}
              </h3>
              <div className="grid gap-3 sm:grid-cols-2">
                <Field label={tt('odemeTurleri.form.ad')} className="sm:col-span-2" required error={tried ? nameError : null} hint={hazirAd('odeme', edit.name.trim()) !== edit.name.trim() ? tt('odemeTurleri.form.adGorunen', { ad: hazirAd('odeme', edit.name.trim()) }) : undefined}>
                  <Input value={edit.name} onChange={(e) => setEdit({ ...edit, name: e.target.value })} autoFocus={!edit.id && fine} placeholder={tt('odemeTurleri.form.adOrnek')} />
                </Field>
                <Field label={tt('odemeTurleri.form.tur')}>
                  <Select
                    value={edit.kind}
                    onChange={(e) => {
                      const kind = e.target.value as Method['kind'];
                      // Yemek kartına geçen türün yolu varsayılandan (telefon), öteki türler hep cihaz
                      setEdit({ ...edit, kind, zField: turunAlani(kind, edit, magaza), collectVia: kind === 'yemek' ? (edit.kind === 'yemek' ? edit.collectVia : 'harici') : 'cihaz' });
                    }}
                  >
                    {KINDS.filter((k) => (k !== 'mobil' || mobilAcik || edit.kind === 'mobil') && (k !== 'yemek' || yemekAcik || edit.kind === 'yemek') && (k !== 'online' || platformAcik || edit.kind === 'online')).map((k) => (
                      <option key={k} value={k}>
                        {kindName(tt, k)}
                      </option>
                    ))}
                  </Select>
                </Field>
                <Field label={tt('odemeTurleri.form.sira')} hint={tt('odemeTurleri.form.siraIpucu')}>
                  <NumberInput value={edit.sort} min={0} max={999} fallback={0} onCommit={(sort) => setEdit({ ...edit, sort })} />
                </Field>
                <Field label={tt('odemeTurleri.form.renk')} hint={tt('odemeTurleri.form.renkIpucu')} className="sm:col-span-2">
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
                      <span className="min-w-0 truncate">{hazirAd('odeme', edit.name.trim()) || kindName(tt, edit.kind)}</span>
                    </span>
                  </span>
                </Field>
              </div>
            </section>
            {edit.kind === 'yemek' && (
              <section aria-labelledby="odeme-yol" className="space-y-3 border-t border-[var(--admin-divider)] pt-5">
                <h3 id="odeme-yol" className={SECTION_TITLE}>
                  {tt('odemeTurleri.tahsilatYolu')}
                </h3>
                <Segmented
                  label={tt('odemeTurleri.tahsilatYolu')}
                  value={edit.collectVia}
                  onChange={(collectVia) => setEdit({ ...edit, collectVia })}
                  options={viaSecenekleri(dil)}
                />
                <p className="text-pretty text-xs leading-5 text-[var(--admin-text-mute)]">
                  {edit.collectVia === 'harici' ? tt('odemeTurleri.yol.hariciNot') : tt('odemeTurleri.yol.cihazNot')}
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
                {tt('odemeTurleri.raporBaslik')}
              </h3>
              <div className="grid gap-3 sm:grid-cols-2">
                <Field label={tt('odemeTurleri.form.alan')}>
                  <Select value={edit.zField} onChange={(e) => setEdit({ ...edit, zField: e.target.value as Method['zField'] })}>
                    {ZFIELDS.filter((k) => (k !== 'meal_card' || yemekAcik || edit.zField === 'meal_card') && (k !== 'online' || platformAcik || edit.zField === 'online')).map((k) => (
                      <option key={k} value={k} disabled={ONLY_FIELD[edit.kind] ? ONLY_FIELD[edit.kind] !== k : k === 'cash'}>
                        {zFieldName(tt, k)}
                      </option>
                    ))}
                  </Select>
                </Field>
                {cariKartta(edit, magaza) && (
                  <p role="status" className="self-center text-pretty text-xs font-medium leading-5 text-[var(--admin-danger-ink)]">
                    {tt('odemeTurleri.cariKart')}
                  </p>
                )}
                {(yemekAcik || !!edit.channel) && (
                  <Field label={tt('odemeTurleri.form.kanal')}>
                    <Select value={edit.channel ?? ''} onChange={(e) => setEdit({ ...edit, channel: e.target.value || null })}>
                      <option value="">{tt('odemeTurleri.yok')}</option>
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
