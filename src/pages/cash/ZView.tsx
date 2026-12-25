import { PaymentBar } from '@/pages/patron/TodayStats';
import { Check, ClipboardCopy, Download, MessageCircle, Printer, Send } from 'lucide-react';
import { type ReactNode, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { roundHalfUp, tl, tlKesin } from '@shared/money';
import { cevir, type DilAnahtari } from '@shared/dil';
import { kisiYazisi } from '@shared/rapor-dili';
import { recipientShown } from '@shared/teslim';
import { fmtDateLong, fmtDateTime, fmtDateTimeYerel, fmtTime, istanbulParts } from '@shared/time';
import type { BusinessDayDTO, ZSummary } from '@shared/types';
import { Button } from '@/components/ui/Button';
import { Card, EmptyState, Stat } from '@/components/ui/misc';
import { errorMessage, get, getToken, post } from '@/lib/api';
import { useCan } from '@/lib/auth';
import { useDilDegeri, useT } from '@/lib/dil';
import { hazirAd } from '@/lib/kafe-dil';
import { useBoot } from '@/lib/boot';
import { useKapi, useProfil } from '@/lib/profilKapisi';
import { copyText } from '@/lib/clipboard';
import { cn } from '@/lib/cn';
import { type DayAnswer, pushToast } from '@/lib/lafmaliyet';
import { printNow, zMutfaksiz, ZReceipt } from '@/lib/print';
import { joinMeta } from '@/lib/text';
import { toast } from '@/lib/toast';
import { signedTL } from './CashCount';
import { IslemKodlari } from './IslemKodlari';
import { Terim } from '@/components/ui/Terim';
import { iadeNo } from '@shared/iade';
import { vergiAnahtari } from '@shared/vergi';
import { vergiEtiketi } from '@shared/vergi-etiketi';

/**
 * lafmaliyet Kasa raporu formunun alanları (aynı sırayla). Etiket sözlükte (`kasa.z.alan.<alan>`): ekranda dilde,
 * "Kopyala"nın metninde Türkçe (panelin formuna yapıştırılır; değerler de Türkçe biçimde)
 */
const LAF_FIELDS = ['z_no', 'receipts', 'z_total', 'cash', 'card', 'meal_card', 'online', 'other', 'off_revenue', 'discounts', 'opening_cash', 'cash_out', 'counted_cash', 'handed_over', 'cash_diff'] as const;
const lafEtiketi = (k: (typeof LAF_FIELDS)[number]): DilAnahtari => `kasa.z.alan.${k}`;

const fmtLaf = (v: unknown, yerel = 'tr-TR') => (v == null ? '' : typeof v === 'number' ? v.toLocaleString(yerel, { minimumFractionDigits: Number.isInteger(v) ? 0 : 2, maximumFractionDigits: 2 }) : String(v));

/**
 * Z raporu (kapanmış gün) ya da ara rapor (X, açık gün; `title` verilir, tarih sayfa başlığında). `children` rakam
 * şeridinin hemen altına gelir (kasa hareketleri ve vardiya devirleri: düğmelerinin yakınında, dökümden önce).
 * `siliniyor`: gün siliniyor, ona ait hiçbir şey yeniden sorulmaz.
 */
export function ZView({ day, summary, lafmaliyet, title, siliniyor = false, children }: { day: BusinessDayDTO; summary: ZSummary; lafmaliyet: Record<string, unknown> | null; title?: string; siliniyor?: boolean; children?: ReactNode }) {
  const boot = useBoot();
  const can = useCan();
  const t = useT();
  const dil = useDilDegeri();
  const profil = useProfil();
  // Yemek kartı ve online sipariş (site, paket platformları) Türkiye kafesinin (KP-12): mağazada ve yurt dışında panel
  // alanlarının tablosunda satırı yok. Gövde ve "Kopyala" metni değişmez (panelin formuyla aynı sıra)
  const yemekKarti = useKapi('yemekKarti');
  const siteAcik = useKapi('site');
  const platformAcik = useKapi('paketPlatform');
  const online = siteAcik || platformAcik;
  // Mağazada kafe satırları yok (Z fişiyle aynı kapılar, src/lib/print.tsx ZReceipt): yazarkasası olmayan şubede her ödeme
  // yazarkasa dışıdır, "Yazarkasadan geçmeyen" bloğu çizilmez; dili Türkçe olmayan, bar ve mutfak ekranı kapalı şubede
  // iptalde "hazırlandıktan sonra" yok. Türkiye'de (kafe ve mağaza) ikisi de yerinde
  const yazarkasa = useKapi('yazarkasa');
  const mutfaksiz = zMutfaksiz(profil);
  // Panel alanlarının değerleri ekranda dilin biçimiyle (Türkçede bugünkü gibi); kopyalanan metin Türkçe biçimde
  const lafYerel = dil === 'tr' ? 'tr-TR' : (profil?.yerel ?? 'en-GB');
  const [copied, setCopied] = useState(false);
  const [waCopied, setWaCopied] = useState(false);
  const [sending, setSending] = useState(false);
  // İki kopyalama düğmesi de aynı yoldan (`copyText`): pano API'si yoksa (telefonda http://192.168.x.x) eski kopyalama,
  // o da olmazsa hata bildirimi
  const copy = async () => {
    if (!lafmaliyet) return;
    const text = LAF_FIELDS.map((k) => `${cevir('tr', `kasa.z.alan.${k}`)}\t${fmtLaf(lafmaliyet[k])}`).join('\n');
    if (!(await copyText(text, t('kasa.z.panoyaKopyalanamadi')))) return;
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };
  // WhatsApp metni Asil yönetim panelinin Kasa raporu metniyle aynı biçimde (TUT-1 PR-3; kasa sunucusu kurar,
  // shared/kasa-raporu-metni.ts): pencere açılınca alınır, düğmeye basınca beklemeden panoya (telefonda pano dokunuşun
  // içinde ister). İnternetsiz de çalışır
  const wa = useQuery({
    queryKey: ['cash', 'whatsapp', day.id, day.closedAt],
    queryFn: () => get<{ text: string }>(`/cash/days/${day.id}/whatsapp`),
    enabled: !!day.closedAt && !siliniyor,
    staleTime: 30_000,
  });
  const copyDay = async () => {
    const text = wa.data?.text ?? (await wa.refetch().then((r) => r.data?.text ?? null, () => null));
    if (!text) {
      toast.err(wa.error ? errorMessage(wa.error) : t('kasa.z.metinAlinamadi'));
      return;
    }
    if (!(await copyText(text, t('ui.kopyalanamadi')))) return;
    setWaCopied(true);
    setTimeout(() => setWaCopied(false), 2000);
  };
  const download = async () => {
    const res = await fetch(`/api/cash/days/${day.id}/lafmaliyet.json`, { headers: { authorization: `Bearer ${getToken()}` } });
    const blob = await res.blob();
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `asilpos-z-${day.date}.json`;
    a.click();
    URL.revokeObjectURL(a.href);
  };
  const send = async () => {
    setSending(true);
    try {
      const r = await post<{ answer?: DayAnswer | null }>(`/sync/lafmaliyet/gun/${day.id}/push`);
      toast.ok(pushToast(r?.answer, dil));
    } catch (e) {
      toast.err(errorMessage(e));
    } finally {
      setSending(false);
    }
  };
  const d = summary.cashDiff;
  // Kurulum modunda (ya da eğitim işaretinden önce) kapanan gün lafmaliyet'e gitmez (docs/03-ENTEGRASYON.md §4.3)
  const trainingDay = !!day.closedAt && day.trainingDay !== false;
  // Günün içindeki an yalnız saatiyle; gece yarısından sonraki kapanış gibi başka takvim gününe düşen an tarihiyle (Türkçe
  // olmayan ekranda şubenin yerel biçimiyle)
  const at = (ms: number) => (istanbulParts(ms).date === day.date ? fmtTime(ms) : dil === 'tr' ? fmtDateTime(ms) : fmtDateTimeYerel(ms, profil?.yerel ?? 'en-GB'));
  // Ara raporda (başlık verilmiş, gün açık) tarih ve açılış sayfanın başlığında yazılı: tekrarlanmaz
  const showMeta = !!day.closedAt || !title;
  const paidTotal = summary.payments.reduce((a, p) => a + p.amount, 0);
  const ikram = summary.complimentary - (summary.odenmez ?? 0) - (summary.zayi ?? 0);
  const canPush = boot.integrations.lafmaliyetPush && !!day.closedAt && !trainingDay && (can('kasa.gun') || can('senkron.yonet'));

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        {/* Kapanmış günde iki düğme var: dar ekranda başlık onlarla sıkışmaz, kendi satırına geçer */}
        <div className={cn('min-w-0', day.closedAt ? 'flex-[1_1_12rem]' : 'flex-1')}>
          <h2 className="text-base font-semibold">{title ?? `Z ${day.zNo}`}</h2>
          {showMeta && <p className="text-pretty text-[13px] text-muted">{joinMeta([fmtDateLong(day.date, dil), t('kasa.acilisSaati', { saat: at(day.openedAt) }), day.closedAt && t('kasa.kapanisSaati', { saat: at(day.closedAt) })])}</p>}
        </div>
        {day.closedAt && (
          <Button icon={waCopied ? <Check className="size-4" /> : <MessageCircle className="size-4" />} onClick={copyDay}>
            {waCopied ? t('kasa.z.kopyalandi') : t('kasa.z.whatsapp')}
          </Button>
        )}
        <Button icon={<Printer className="size-4" />} onClick={() => printNow(<ZReceipt boot={boot} date={day.date} zNo={day.zNo} s={summary} closedAt={day.closedAt} trainingDay={day.trainingDay} exchanges={day.exchanges} />)}>
          {t('kasa.z.yazdir')}
        </Button>
      </div>

      {/* Telefonda büyüyebilen iki tutar (net ciro, beklenen nakit) tam satır, adisyon ve dördüncü karo yan yana: 2 / 2 / 1+1;
          beş haneli tutar yarım karonun kenarına dayanır. Tablette ve bilgisayarda sıra değişmez */}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat label={t('kasa.z.netCiro')} value={tl(summary.netSales)} strong className="max-sm:col-span-2" />
        <Stat label={t('kasa.z.adisyon')} value={`${summary.receipts}`} hint={summary.receipts ? t('kasa.z.ortalama', { tutar: tl(roundHalfUp(summary.netSales / summary.receipts)) }) : undefined} className="max-sm:order-1" />
        <Stat label={t('kasa.z.beklenenNakit')} value={tl(summary.expectedCash)} className="max-sm:col-span-2" />
        {day.closedAt ? (
          <Stat
            label={t('kasa.z.kasaFarki')}
            value={d == null ? '—' : signedTL(d)}
            hint={d == null ? t('kasa.z.sayilmadi') : d > 0 ? t('kasa.z.fazla') : d < 0 ? t('kasa.z.eksik') : t('kasa.z.tuttu')}
            tone={d == null ? undefined : d === 0 ? 'ok' : 'bad'}
            className="max-sm:order-1"
          />
        ) : (
          // Açık günde sayım yalnız gün sonunda: fark karosu hep boş kalırdı; yerine beklenen nakdin başlangıcı
          <Stat label={t('kasa.acilisNakdi')} value={tl(summary.openingCash)} hint={t('kasa.z.acilisNotu')} className="max-sm:order-1" />
        )}
      </div>

      {children}

      <div className="grid gap-3 lg:grid-cols-2 lg:items-start">
        <Card title={t('kasa.z.odemeTurleri')}>
          {summary.payments.length === 0 ? (
            <EmptyState compact title={day.closedAt ? t('kasa.z.odemeYokGun') : t('kasa.z.odemeYok')} />
          ) : (
            <>
              {/* Dağılım bir bakışta (patron panelindeki çubukla aynı gruplar: nakit, kart, yemek kartı, diğer) */}
              <PaymentBar payments={summary.payments} className="mx-4 mb-2 mt-1" />
              <ul className="divide-y divide-[var(--admin-divider)] text-sm">
              {summary.payments.map((p) => (
                <li key={p.methodId} className="flex justify-between gap-3 px-4 py-2">
                  <span className="min-w-0">
                    {hazirAd('odeme', p.name)} <span className="text-muted">({p.count})</span>
                  </span>
                  <span className="tabular whitespace-nowrap font-medium">{tl(p.amount)}</span>
                </li>
              ))}
              {summary.payments.length > 1 && (
                <li className="flex justify-between gap-3 px-4 py-2 font-semibold">
                  <span>{t('kasa.z.toplam')}</span>
                  <span className="tabular whitespace-nowrap">{tl(paidTotal)}</span>
                </li>
              )}
              {summary.tips > 0 && (
                <li className="flex justify-between gap-3 px-4 py-2 text-muted">
                  <span>{t('kasa.z.bahsis')}</span>
                  <span className="tabular whitespace-nowrap font-medium">{tl(summary.tips)}</span>
                </li>
              )}
              {/* Mali fişi yazarkasada kesilmeyen kart ve nakit (shared/order-calc.ts offDeviceTotals); eski Z'de yok, satır da yok.
                  Yazarkasası olmayan şubede (kapı `yazarkasa`) hepsi yazarkasa dışıdır, blok çizilmez */}
              {summary.offDevice && yazarkasa && (
                <>
                  <Group>{t('kasa.z.yazarkasaDisi')}</Group>
                  <Line l={t('kasa.z.kart')} k={summary.offDevice.card} />
                  <Line l={t('kasa.z.nakit')} k={summary.offDevice.cash} />
                  <li className="text-pretty px-4 py-2 text-xs text-muted">{t('kasa.z.yazarkasaDisiNot')}</li>
                </>
              )}
            </ul>
            </>
          )}
        </Card>
        <Card title={t('kasa.z.dokum')}>
          <ul className="divide-y divide-[var(--admin-divider)] text-sm">
            <Group>{t('kasa.z.satis')}</Group>
            <Line l={t('kasa.z.brut')} k={summary.gross} />
            <Line l={t('kasa.z.indirim')} k={summary.discounts} minus />
            <Line l={t('kasa.z.ikram')} k={ikram} />
            {(summary.odenmez ?? 0) > 0 && <Line l={t('kasa.z.odenmez')} k={summary.odenmez ?? 0} />}
            {/* Ödenmez dökümü kişiyle (kimin adına); eski Z'lerde yok. Personel adı maliyet yetkisi olmayana "Personel" */}
            {(summary.odenmezPeople ?? []).map((p) => (
              <li key={`${p.kind ?? 'yok'}:${p.id ?? p.name}`} className="flex justify-between gap-3 py-1.5 pl-8 pr-4 text-[13px] text-muted">
                <span className="min-w-0 truncate">{t('kasa.z.adina', { ad: kisiYazisi(dil, p.name), adet: p.qty })}</span>
                <span className="tabular whitespace-nowrap">{tl(p.amount)}</span>
              </li>
            ))}
            {(summary.zayi ?? 0) > 0 && <Line l={t('kasa.z.zayi')} k={summary.zayi ?? 0} />}
            <Line l={summary.voidAfterSendCount > 0 && !mutfaksiz ? t('kasa.z.iptalHazir', { sayi: summary.voidAfterSendCount }) : t('kasa.z.iptal')} k={summary.voided} />
            {/* Günün değişimleri (yalnız mağazada, varsa): satışta tam, iadede tam sayılır; burada yalnız kaç tane olduğu */}
            {!!day.exchanges && (
              <li className="flex justify-between gap-3 px-4 py-2" data-degisim-sayisi>
                <span>{t('degisim.z')}</span>
                <span className="tabular whitespace-nowrap font-medium">{day.exchanges}</span>
              </li>
            )}
            {summary.onlineOrders > 0 && <Line l={t('kasa.z.online', { sayi: summary.onlineOrders })} k={summary.onlineTotal} />}
            <Group>{t('kasa.z.kasa')}</Group>
            <Line l={t('kasa.acilisNakdi')} k={summary.openingCash} />
            <Line l={t('kasa.z.kasaGirisi')} k={summary.cashIn} />
            <Line l={t('kasa.z.harcama')} k={summary.cashOut} />
            {/* Önceki günlerin fişinden nakit iade (KP-17a; yalnız mağazada iade varken): beklenen nakitten düşer */}
            {(summary.oncekiGunIadeleri?.cash ?? 0) > 0 && <Line l={t('iade.z.nakit')} k={summary.oncekiGunIadeleri?.cash ?? 0} minus />}
            <Line l={t('kasa.z.teslim')} k={summary.handedOver} />
            {/* Teslimin kime gittiği (alıcıya göre; eski Z'lerde yok). Alıcısız eski teslim "Belirtilmemiş"; "Banka" kayıtta
                Türkçe, ekranda dilin karşılığı */}
            {(summary.handedOverBy ?? []).map((r) => (
              <li key={r.userId ?? `ad:${r.name}`} className="flex justify-between gap-3 py-1.5 pl-8 pr-4 text-[13px] text-muted">
                <span className="min-w-0 truncate">
                  {t('kasa.hareket.kime', { ad: recipientShown(r.name, t) })}
                  {r.count > 1 ? ` · ${t('kasa.z.teslimSayisi', { sayi: r.count })}` : ''}
                </span>
                <span className="tabular whitespace-nowrap">{tl(r.amount)}</span>
              </li>
            ))}
            {/* Şirket kartıyla ödenen harcama: kasadan çıkmaz, beklenen nakde girmez (yalnız varken; eski Z'lerde yok) */}
            {(summary.companyCard ?? 0) > 0 && <Line l={t('kasa.z.sirketKarti')} k={summary.companyCard ?? 0} />}
            {/* Kart ve havaleyle alınan tahsilat da bu tutarda (çekmeceye yalnız nakdi girer, beklenen nakit onu sayar) */}
            {summary.cariCollections > 0 && <Line l={t('kasa.z.cari')} k={summary.cariCollections} />}
            {/* İptal edilen açık hesap tahsilatı (KS33; yalnız iptali olan mağaza gününde): tahsilat toplamına ve beklenen nakde girmez */}
            {summary.cariIptalleri && <Line l={t('tahsilatIptali.zSatiri', { sayi: summary.cariIptalleri.count })} k={summary.cariIptalleri.total} />}
            {summary.kdv.length > 0 && <Group>{t('kasa.z.kdv')}</Group>}
            {summary.kdv.map((k) => (
              <Line key={vergiAnahtari(k)} l={`${vergiEtiketi(k, dil)} · ${t('kasa.z.matrah', { tutar: tlKesin(k.base) })}`} k={k.kdv} kesin />
            ))}
          </ul>
        </Card>
      </div>

      {summary.oncekiGunIadeleri && <OncekiGunIadeleriKart r={summary.oncekiGunIadeleri} />}

      {/* İşlem kodları (KP-18): yalnız profili varsayılan olmayan kasada ve rakamları görene; Türkiye'de bölüm de istek de yok */}
      <IslemKodlari dayId={day.id} date={day.date} siliniyor={siliniyor} />

      {lafmaliyet && (
        <Card
          title={t('kasa.z.panelRaporu')}
          actions={
            // Telefonda düğmeler yalnız ikon (başlık kırpılmasın); ad ekran okuyucuda kalır
            <div className="flex gap-1.5">
              <Button size="sm" icon={copied ? <Check className="size-4" /> : <ClipboardCopy className="size-4" />} onClick={copy}>
                <span className="max-sm:sr-only">{copied ? t('kasa.z.kopyalandi') : t('kasa.z.kopyala')}</span>
              </Button>
              <Button size="sm" icon={<Download className="size-4" />} aria-label={t('kasa.z.jsonIndir')} title={t('kasa.z.jsonIndir')} onClick={download}>
                <span className="max-sm:sr-only">JSON</span>
              </Button>
              {canPush && (
                <Button size="sm" variant="primary" icon={<Send className="size-4" />} loading={sending} onClick={send}>
                  <span className="max-sm:sr-only">{t('kasa.z.gonder')}</span>
                </Button>
              )}
            </div>
          }
        >
          <div className="grid grid-cols-1 gap-x-6 gap-y-1 px-4 py-3 text-sm min-[480px]:grid-cols-2 lg:grid-cols-3">
            {LAF_FIELDS.filter((k) => (k === 'meal_card' ? yemekKarti : k === 'online' ? online : true)).map((k) => (
              <div key={k} className="flex justify-between gap-2 border-b border-dashed border-line py-1">
                <span className="text-muted">{k === 'z_no' ? <Terim ad="z no">{t(lafEtiketi(k))}</Terim> : t(lafEtiketi(k))}</span>
                <span className="tabular font-medium">{fmtLaf(lafmaliyet[k], lafYerel) || '—'}</span>
              </div>
            ))}
          </div>
          <p className="px-4 pb-3 text-xs text-muted">
            {t('kasa.z.panelNotu')}{' '}
            {trainingDay ? (day.trainingDay ? t('kasa.z.panelNotu.egitim') : t('kasa.z.panelNotu.isaretOncesi')) : t('kasa.z.panelNotu.gider')}
          </p>
        </Card>
      )}

      {summary.topProducts.length > 0 && (
        <Card title={t('kasa.z.enCokSatanlar')}>
          <ul className="divide-y divide-[var(--admin-divider)] text-sm">
            {summary.topProducts.slice(0, 10).map((p) => (
              <li key={p.name} className="flex justify-between gap-3 px-4 py-2">
                <span className="min-w-0">
                  {p.name} <span className="text-muted">× {p.qty}</span>
                </span>
                <span className="tabular whitespace-nowrap font-medium">{tl(p.amount)}</span>
              </li>
            ))}
          </ul>
        </Card>
      )}
    </div>
  );
}

/**
 * Önceki gün iadeleri (KP-17a, mağaza): bu gün yapılan, önceki günlerin fişine iade belgeleri. Ciroya girmez; yol başına
 * tutar, KDV dökümü ve belgeler. Yalnız iade varken (kafede hiç): Türkiye'nin Z ekranı değişmez
 */
function OncekiGunIadeleriKart({ r }: { r: NonNullable<ZSummary['oncekiGunIadeleri']> }) {
  const t = useT();
  return (
    <Card title={t('iade.z.baslik')} subtitle={t('iade.z.not')}>
      <ul className="divide-y divide-[var(--admin-divider)] text-sm">
        <Line l={t('iade.z.belge', { sayi: r.count })} k={r.total} minus />
        {r.payments.map((p) => (
          <Line key={p.methodId} l={`${hazirAd('odeme', p.name)} (${p.count})`} k={p.amount} minus />
        ))}
        {r.kdv.length > 0 && <Group>{t('iade.z.kdv')}</Group>}
        {r.kdv.map((k) => (
          <Line key={vergiAnahtari(k)} l={`${vergiEtiketi(k)} · ${t('iade.z.matrah', { tutar: tlKesin(k.base) })}`} k={k.kdv} kesin />
        ))}
        <Group>{t('iade.z.baslik')}</Group>
        {r.docs.map((d) => (
          <li key={d.id} className="flex justify-between gap-3 py-1.5 pl-8 pr-4 text-[13px] text-muted">
            <span className="min-w-0 truncate">{t('iade.z.belgeSatiri', { no: iadeNo(d.no), fis: d.orderNo, tarih: d.originalDate })}</span>
            <span className="tabular whitespace-nowrap">−{tl(d.total)}</span>
          </li>
        ))}
      </ul>
    </Card>
  );
}

/** Dökümün bölüm etiketi (Satış, Kasa, KDV): kuyu zeminde küçük gri yazı, satırlarla aynı liste içinde */
const Group = ({ children }: { children: ReactNode }) => <li className="bg-surface-2 px-4 pb-1 pt-2.5 text-xs font-medium text-muted">{children}</li>;

/** Döküm satırı: sıfır tutarlı satır soluk (yapı sabit kalır, göz dolu satırlara gider); `minus` düşülen tutar (yalnız sıfırdan büyükse eksi) */
/** `kesin`: KDV matrahı ve vergisi, tam şilinde de iki ondalık (tlKesin; Türk lirasında tl ile aynı) */
const Line = ({ l, k, minus, kesin }: { l: string; k: number; minus?: boolean; kesin?: boolean }) => (
  <li className={cn('flex justify-between gap-3 px-4 py-2', k === 0 && 'text-muted')}>
    <span className={cn('min-w-0', k !== 0 && 'text-ink-2')}>{l}</span>
    <span className="tabular whitespace-nowrap font-medium">{minus && k > 0 ? `−${tl(k)}` : kesin ? tlKesin(k) : tl(k)}</span>
  </li>
);
