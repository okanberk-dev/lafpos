import { useEffect, useRef } from 'react';
import type { DegisimDTO } from '@shared/degisim';
import { cevir, type DilAnahtari, etkinDil, magazaAnahtari } from '@shared/dil';
import { afterPaymentParts, afterPaymentPrints, bankEodSlipHere, isKasaHost, printOnce } from '@shared/odeme-fisi';
import { fisDili } from '@shared/profil';
import type { BootstrapDTO, CompKind, OrderDTO } from '@shared/types';
import { kodluMetin } from '@shared/uyari-kodlari';
// Yan modüller göreli yoldan (src/lib'deki öbürleri gibi): test ekranın kararını bu modülü yükleyip dener
// (tests/isyeri-nushasi.test.ts; vitest'te yalnız @shared takma adı var)
import { ApiError, get, post } from './api';
import { useAuth } from './auth';
import { DegisimKagidi } from './degisim-kagidi';
import { onLive, useLive } from './live';
import { BankEodReceipt, type BankEodSlip, BillReceipt, type FisOdemesi, printEach, StoreCopyReceipt, ZReceipt } from './print';
import { type ClaimedStoreCopy, type StoreCopyApi, storeCopyQueue } from './store-copies';
import { etkinMagaza } from './sunucu-metni';
import { useToasts } from './toastStore';
import { yarimKalmisOlabilir, yaziciyaUlasilamadi } from './yazici-uyarisi';

/** Bu sekmede basılmış AsilPOS ödemeleri (ödeme kimliği): aynı ödeme ikinci kez basılmaz */
const once = printOnce();

/**
 * Kendiliğinden basılan kâğıt çıkmadı (K-402): iş kayıtlı, yalnız kâğıt yok. Sessiz kalırsa müşteri fişsiz gider, bar
 * siparişi görmez; söylenir ve nereden yeniden basılacağı yazılır
 */
function kagitCikmadi(anahtar: 'uyariKod.K402.metin' | 'uyariKod.K402.nusha' | 'uyariKod.K402.kapanis' | 'uyariKod.K402.degisim') {
  useToasts.getState().push({ tone: 'warn', text: kodluMetin(etkinDil(), 'K-402', { anahtar: magazaAnahtari(anahtar, etkinMagaza()) }) });
}

/** Cihazın belgesinin fişteki adı (sözlük anahtarı; fişin dilinde, `fisDili`) */
const DOC_LABEL: Record<string, DilAnahtari> = { okc_fis: 'fis.belge.okcFis', bilgi_fisi: 'fis.belge.bilgiFisi', e_arsiv: 'fis.belge.eArsiv', e_fatura: 'fis.belge.eFatura' };

/**
 * Bu ekranda ödemeden sonra basılacak kâğıtlar, sırayla (kasa ekranı ya da fiş yazıcısı yoksa hiçbiri): müşteri nüshası
 * (büyük sipariş no; çağrı için), işyeri nüshası (kalem dökümü; bar için)
 */
const plannedParts = (boot: BootstrapDTO) =>
  afterPaymentParts(afterPaymentPrints({ settings: boot.settings, printer: !!boot.integrations.receiptPrinter, kasaScreen: isKasaHost(window.location.hostname) }));

/**
 * Bu ekran cihaz ödemesinin nüshalarını basar mı: kasa ekranı, fiş yazıcısı ve iki nüshadan (müşteri, işyeri) en az
 * birinin ayarı açık. Sepet cihaza gönderilirken sunucuya söylenir (`storeCopy`): cihaz ödeyince nüsha sunucuda bekler,
 * bir kasa ekranı tam bir kez basar
 */
export function deviceCopyHere(boot: BootstrapDTO): boolean {
  return plannedParts(boot).length > 0;
}

/**
 * AsilPOS'ta alınan ödemeden sonra fiş yazıcısından çıkanlar (yalnız ödemeyi alan ekranda çağrılır): müşteri nüshası ve
 * işyeri nüshası, her biri kendi ayarıyla ve ayrı kâğıt. Kasa ekranı değilse ya da yazıcı yoksa sessizce hiçbir şey
 * olmaz. `key` her ödeme için tektir (ödeme kimlikleri). Cihaz ödemesinin nüshası ayrı yoldan: `useDeviceCopies`
 */
export function printAfterPayment(opts: { key: string; boot: BootstrapDTO; order: OrderDTO; payments: (FisOdemesi & { tip: number })[] }) {
  const { boot, order, payments } = opts;
  const parts = plannedParts(boot);
  if (!parts.length) return;
  if (!once(opts.key)) return;
  // Ödemeyi bu ekrandaki kişi aldı. Ödemeler adisyonun dökümünden değil sunucunun yanıtından gelir: kör kasada
  // (kasa rakamlarını görmeyen kasiyer) kapanan adisyonun dökümü boştur
  const cashier = useAuth.getState().me?.name ?? null;
  const sizeLabel = (s: string) => boot.settings.sizeLabels[s as 'M' | 'L'] ?? s;
  void printEach(
    parts.map((p) =>
      p === 'musteri' ? (
        <BillReceipt key="m" order={order} boot={boot} sizeLabel={sizeLabel} copy cashier={cashier} alinan={payments} />
      ) : (
        <StoreCopyReceipt key="i" order={order} boot={boot} payments={payments} cashier={cashier} />
      ),
    ),
  ).catch(() => kagitCikmadi('uyariKod.K402.metin'));
}

/**
 * Ciro dışı kapanıştan (ikram, ödenmez, zayi) sonra fiş yazıcısından ödemedeki gibi iki ayrı kâğıt: müşteri nüshası ve
 * kalemli işyeri nüshası (bar için; altta kapanış türü). Ödeme sonrası fiş ayarlarına bağlı, kasa ekranında ve yazıcı varken
 */
export function printAfterComp(opts: { boot: BootstrapDTO; order: OrderDTO; kind: CompKind }) {
  const { boot, order } = opts;
  const parts = plannedParts(boot);
  if (!parts.length) return;
  if (!once(`ciro-disi:${order.id}:${order.closedAt ?? ''}`)) return;
  const cashier = useAuth.getState().me?.name ?? null;
  const sizeLabel = (s: string) => boot.settings.sizeLabels[s as 'M' | 'L'] ?? s;
  void printEach(
    parts.map((p) =>
      p === 'musteri' ? (
        <BillReceipt key="m" order={order} boot={boot} sizeLabel={sizeLabel} copy cashier={cashier} />
      ) : (
        <StoreCopyReceipt key="i" order={order} boot={boot} payments={[]} cashier={cashier} comp={cevir(fisDili(boot.profil), `fis.ciroDisi.${opts.kind}`)} />
      ),
    ),
  ).catch(() => kagitCikmadi('uyariKod.K402.kapanis'));
}

/** Değişim bitince müşteri nüshasının yerine tek değişim fişi: aynı ayar (kasa ekranı, fiş yazıcısı, müşteri nüshası açık) */
export function printAfterExchange(boot: BootstrapDTO, belge: DegisimDTO) {
  if (!plannedParts(boot).includes('musteri') || !once(`degisim:${belge.id}`)) return;
  void printEach([<DegisimKagidi key="d" boot={boot} belge={belge} />]).catch(() => kagitCikmadi('uyariKod.K402.degisim'));
}

/** Bu sekmede çıkmış parçalar (`<fiş>:<parça>`): yazıcı ikinci kâğıtta susarsa yeniden denemede birincisi yinelenmez */
const basilanParca = new Set<string>();
/** Kâğıdın hiç çıkmadığı kesin olmayan denemeler: kilit açılınca sıfırlanmaz (`storeCopyQueue`) */
const nushaDenemesi = new Map<string, number>();

/**
 * Sunucudan alınan cihaz ödemesi nüshaları: her ödemenin müşteri ve işyeri nüshası (ayarı açık olanlar) ayrı yazdırma
 * işi, yazıcı her birinin sonunda keser. Fiş ve Z no'su cihazdan, saat ödemenin anı (nüsha geç basılsa da), kasiyer
 * ödemeyi alan kişi (görünmüyorsa bu ekrandaki kişi). Ağdaki yazıcıya ulaşılamadıysa reddedilir (`reddet`); yeniden
 * denemede yalnız çıkmamış parçalar basılır
 */
export async function printStoreCopies(boot: BootstrapDTO, copies: ClaimedStoreCopy[]): Promise<void> {
  const me = useAuth.getState().me?.name ?? null;
  const parts = plannedParts(boot);
  const sizeLabel = (s: string) => boot.settings.sizeLabels[s as 'M' | 'L'] ?? s;
  const belgeAdi = (tur: string | null | undefined) => (tur && DOC_LABEL[tur] ? cevir(fisDili(boot.profil), DOC_LABEL[tur]) : null);
  const kasiyer = (c: ClaimedStoreCopy) => c.payments.find((x) => x.userName)?.userName ?? me;
  for (const c of copies) {
    for (const p of parts) {
      const parca = `${c.receiptId}:${p}`;
      if (basilanParca.has(parca)) continue;
      await printEach(
        [
          p === 'musteri' ? (
            <BillReceipt key="m" order={c.order} boot={boot} sizeLabel={sizeLabel} copy cashier={kasiyer(c)} alinan={c.payments} />
          ) : (
            <StoreCopyReceipt
              key="i"
              order={c.order}
              boot={boot}
              payments={c.payments}
              device={{ receiptNo: c.device.receiptNo, zNo: c.device.zNo, docId: c.device.docId, docLabel: belgeAdi(c.device.docKind) }}
              cashier={kasiyer(c)}
              at={c.at}
            />
          ),
        ],
        { reddet: true },
      );
      basilanParca.add(parca);
    }
    for (const p of parts) basilanParca.delete(`${c.receiptId}:${p}`);
  }
}

/** Nüshanın sunucu uçları (server/routes/okc.ts › store-copies) */
const storeCopyApi: StoreCopyApi = {
  pending: () => get<{ id: string }[]>('/okc/store-copies'),
  claim: async (id) => {
    try {
      return await post<ClaimedStoreCopy>(`/okc/store-copies/${encodeURIComponent(id)}/claim`);
    } catch (e) {
      // Başka ekran aldı, basıldı ya da artık basılmayacak
      if (e instanceof ApiError && (e.code === 'copy_taken' || e.status === 404)) return null;
      throw e;
    }
  },
  printed: async (id, claim) => {
    try {
      await post(`/okc/store-copies/${encodeURIComponent(id)}/printed`, { claim });
    } catch (e) {
      // Nüsha bu arada başka ekrana verildi: onay yeniden denenmez
      if (e instanceof ApiError && (e.code === 'copy_taken' || e.status === 404)) return;
      throw e;
    }
  },
  birak: async (id, claim, yarim) => {
    await post(`/okc/store-copies/${encodeURIComponent(id)}/birak`, { claim, yarim });
  },
};

/**
 * Uygulama düzeyinde (AppShell) cihaz ödemelerinin nüshaları (müşteri ve işyeri, ayarı açık olanlar): yalnız nüsha
 * basan kasa ekranında (`deviceCopyHere`) ve ödeme alabilen kişide. Ödeme penceresi ya da adisyon ekranı kapanmış olsa
 * da basılır; olay kaçtıysa (ekran kapalı, yenileniyor, kilitli ya da canlı bağlantı kopuk) açılışta ve bağlantı
 * yeniden kurulunca (`src/lib/store-copies.ts`)
 */
export function useDeviceCopies(boot: BootstrapDTO) {
  const canTake = useAuth((s) => !!s.me?.permissions.includes('odeme.al'));
  const active = canTake && deviceCopyHere(boot);
  const ref = useRef(boot);
  useEffect(() => {
    ref.current = boot;
  });
  useEffect(() => {
    if (!active) return;
    // Görünmeyen sekme (simge durumunda, arkada) yazdıramaz: nüsha almaz, görünür olunca sorar
    const visible = () => document.visibilityState === 'visible';
    const queue = storeCopyQueue(storeCopyApi, (copies) => printStoreCopies(ref.current, copies), {
      ready: visible,
      // Ekran kendisi yeniden denediği sürece "adisyondan basın" denmez, iki kâğıt çıkardı; denemeyi bırakınca denir
      hata: (_id, _e, birakti) => kagitCikmadi(birakti ? 'uyariKod.K402.metin' : 'uyariKod.K402.nusha'),
      yaziciYok: yaziciyaUlasilamadi,
      kagitKesinCikmadi: (e) => yaziciyaUlasilamadi(e) && !yarimKalmisOlabilir(e),
      yarimKaldi: yarimKalmisOlabilir,
      yenidenMs: 60_000,
      deneme: nushaDenemesi,
    });
    void queue.acilis();
    const offLive = onLive((e) => void queue.onEvent(e));
    // Canlı bağlantı yeniden kuruldu: kopukken ödenenlerin nüshası
    const offStatus = useLive.subscribe((s, prev) => {
      if (s.status === 'canli' && prev.status !== 'canli') void queue.sync();
    });
    const onVisible = () => {
      if (visible()) void queue.sync();
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      queue.dur();
      offLive();
      offStatus();
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [active]);
}

/**
 * Bu ekran Pavo'nun banka gün sonu kâğıdını basar mı: fiş yazıcılı kasa ekranı ve Pavo bağlantısı (`bankEodSlipHere`);
 * ödeme sonrası nüsha ayarlarına bağlı değil. Kendi ayarını sunucu denetler (`takeEodSlip`)
 */
export function eodSlipHere(boot: BootstrapDTO): boolean {
  return bankEodSlipHere({ printer: !!boot.integrations.receiptPrinter, kasaScreen: isKasaHost(window.location.hostname), provider: boot.integrations.okc.provider });
}

/**
 * Banka gün sonunun kayıt kâğıtları: önce AsilPOS Z'si (kör kasada yok), sonra banka gün sonu ve Pavo - AsilPOS kıyası
 * (Pavo kendi slibini ayrıca basar). Gün sonunda kendiliğinden ve Yönetim › Yazarkasa POS › "Kâğıdı yeniden bas"la
 */
export function printBankEodSlip(boot: BootstrapDTO, slip: BankEodSlip) {
  return printEach([
    ...(slip.z ? [<ZReceipt key="z" boot={boot} date={slip.z.date} zNo={slip.z.zNo} s={slip.z.summary} closedAt={slip.z.closedAt} trainingDay={slip.z.trainingDay} exchanges={slip.z.exchanges} />] : []),
    <BankEodReceipt key="b" boot={boot} slip={slip} />,
  ]);
}

/**
 * Pavo'da banka gün sonu alınınca (gün kapanınca ya da elle) fiş yazıcısından gün sonu kâğıdı: fiş yazıcılı kasa
 * ekranında (`eodSlipHere`; ödeme sonrası nüsha ayarlarına bağlı değil). Sunucu kâğıdı batch başına bir kez, ilk
 * soran ekrana verir; olay kaçtıysa açılışta, bağlantı yeniden kurulunca ve sekme görünür olunca sorulur. Ayar: Yönetim ›
 * Yazarkasa POS › "Gün sonu kâğıdı fiş yazıcısından da çıksın" (kapalıysa sunucu kâğıt vermez)
 */
export function useBankEodSlip(boot: BootstrapDTO) {
  const canTake = useAuth((s) => !!s.me?.permissions.includes('odeme.al'));
  const active = canTake && eodSlipHere(boot);
  const ref = useRef(boot);
  useEffect(() => {
    ref.current = boot;
  });
  useEffect(() => {
    if (!active) return;
    const visible = () => document.visibilityState === 'visible';
    let busy = false;
    const ask = async () => {
      if (busy || !visible()) return;
      busy = true;
      try {
        const { slip } = await post<{ slip: BankEodSlip | null }>('/okc/eod/slip', {});
        if (slip) await printBankEodSlip(ref.current, slip);
      } catch {
        // Sessiz: cihazın kendi slibi var, gün sonu sonucu Yönetim › Yazarkasa POS'ta
      } finally {
        busy = false;
      }
    };
    void ask();
    const offLive = onLive((e) => {
      if (e.topic === 'okc' && e.kind === 'okc.eod') void ask();
    });
    const offStatus = useLive.subscribe((s, prev) => {
      if (s.status === 'canli' && prev.status !== 'canli') void ask();
    });
    const onVisible = () => void ask();
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      offLive();
      offStatus();
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [active]);
}
