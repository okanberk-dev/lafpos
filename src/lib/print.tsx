import { type QueryClient, useQueryClient } from '@tanstack/react-query';
import { type CSSProperties, Fragment, type ReactNode, useEffect } from 'react';
import { flushSync } from 'react-dom';
import { createRoot } from 'react-dom/client';
import { create } from 'zustand';
import { tlFis, tlKesinPlain, tlPlain } from '@shared/money';
import { lineGross } from '@shared/order-calc';
import { fmtDateTime, fmtDateTimeYerel } from '@shared/time';
import type { BootstrapDTO, CompKind, IadeBelgesiDTO, KalemIadeFisiDTO, OrderDTO, PaymentDTO, PublicSettings } from '@shared/types';
import type { ZSummary } from '@shared/types';
import { hediyeFisiKalemleri, type IadeEdilenAdet } from '@shared/hediye-fisi';
import type { ClosedOrderDetailDTO } from '@shared/history';
import { buyuk, cevir, type Dil, dilEtiketi, etkinDil } from '@shared/dil';
import { barkodCizimi } from '@shared/barkod128';
import { fisKoduGorunumu } from '@shared/fis-kodu';
import { iadeNo } from '@shared/iade';
import { recipientShown } from '@shared/teslim';
import { fisDili, type SubeProfili } from '@shared/profil';
import { kapiAcik, profilKafedenFarkli } from '@shared/profil-ekranlari';
import { cesitliAd } from '@shared/urun-alanlari';
import { kodluMetin } from '@shared/uyari-kodlari';
import { vergiAnahtari } from '@shared/vergi';
import { vergiEtiketi } from '@shared/vergi-etiketi';
import { ApiError, get, post } from './api';
import { hareketNotu } from './hesap-notu';
import { useToasts } from './toastStore';

/** Sunucunun verdiği banka gün sonu kâğıdı (`server/okc/service.ts` `PavoEodSlip`) */
export interface BankEodSlip {
  batchNo: string;
  deviceDateTime: string | null;
  grandTotalKurus: number | null;
  acquirers: { name: string; count: number | null; totalKurus: number | null }[];
  dayCardKurus: number | null;
  trigger: 'otomatik' | 'elle';
  at: number;
  /**
   * Kapanan günün Z'si (eski sunucuda yok): banka gün sonuyla birlikte basılır. `trainingDay`: gün eğitim günüyse ve fişin
   * dili Türkçe değilse (Z'de damga; `egitimGunu`). `exchanges`: günün değişim sayısı (yalnız mağazada, varsa)
   */
  z?: { date: string; zNo: number; closedAt: number | null; summary: ZSummary; trainingDay?: true; exchanges?: number } | null;
}
import { callFor, serviceModeOf } from '@shared/service-mode';

/**
 * 80 mm termal yazıcıya çıktı (kasa bilgisayarında kiosk Chrome, XP-80C gibi). Varsayılan yol doğrudan: fiş görüntüye
 * çevrilip sunucudan ağdaki yazıcıya ESC/POS gider, yazdırma penceresi açılmaz (`printNow`). Olmazsa tarayıcıdan: içerik
 * `.print-area`ya çizilir, `window.print()` çağrılır; sayfanın geri kalanı yazdırmada gizlidir. Fişin bütün görünümü index.css'teki
 * `.rc-*` sınıflarındadır: 80 mm kâğıtta 72 mm ortalı yazı alanı, yalnız siyah (gri ve zemin termal kâğıtta noktalı
 * basılır), sistemin eş aralıklı yazısı (yazdırma anında yüklenmesi gereken yazı tipi yok), sütunlu rakam. Başlıklar,
 * ürün adı ve tutarlar kalın, başlık ve toplam büyük: iki yolda da kâğıda görüntü gider, yazıcının kalın ve büyük yazı
 * komutları (ESC E, GS !) ona etki etmez; kalınlık ve boy da biçemdedir (tests/fis-bicimi.test.ts, e2e/fis.mjs). Tutarlar
 * sunucunun DTO'sundan gelir; burada yeni hesap yok. Dil: sözlükten gelen metin şubenin dilinde (`fisDili(boot.profil)`,
 * `cevir(dil, …)`), cihazın arayüz dilinde (`t()`) değil (KP-19; tests/fis-dili.test.ts)
 */
const usePrint = create<{ content: ReactNode | null; sheet: boolean; set: (c: ReactNode | null, sheet?: boolean) => void }>((set) => ({ content: null, sheet: false, set: (content, sheet = false) => set({ content, sheet }) }));

/** Açılış verisini okumak için (PrintHost kaydeder): doğrudan basma ayarı ve fişin dili yazdırma anında okunur */
let queryClient: QueryClient | null = null;
const acilisVerisi = () => queryClient?.getQueryData<BootstrapDTO>(['bootstrap']);
const directEnabled = () => !!acilisVerisi()?.settings.receiptDirect;

/**
 * Fişin kabının `lang`i: şubenin dili. Bölüm başlığını büyük harfe tarayıcı çevirir (index.css `.rc-caption`), kuralı
 * `lang`den alır; kapta yazılmazsa `<html lang>`, yani cihazın dili geçerli olur: cihaz İngilizceyken Türkiye'nin Z'si
 * "CIRO DIŞI", cihaz Türkçeyken Kenya'nınki "EARLİER DAYS" basar. Fişin HTML'i aynı kalsın diye `.rc`de değil kapta
 */
export const fisKabiDili = (boot: Pick<BootstrapDTO, 'profil'> | undefined) => dilEtiketi(fisDili(boot?.profil));

/**
 * Fişin sağ güvenlik payı (mm; ayar `receiptRightMargin`): kimi yazıcı kâğıdın sağından bir iki milimetreyi basmaz, tutarın
 * son hanesi kesilir. Pay iki basım yolunda da kabın sağ dolgusudur (index.css `[data-sag-pay]`): gövde sağdan daralır,
 * satırlar yeniden kırılır, yazı boyu ve sol kenar aynı kalır; doğrudan basmada görüntü yine 576 nokta, sağ şerit beyaz.
 * Pay yokken kaba hiçbir şey yazılmaz: çıktı payın olmadığı günküyle aynı
 */
const sagPay = (boot: Pick<BootstrapDTO, 'settings'> | undefined) => {
  const mm = boot?.settings.receiptRightMargin ?? 0;
  return mm > 0 ? `${mm}mm` : null;
};

/** Tarayıcı yazdırması: içerik `.print-area`ya çizilir, `window.print()`. `finished`: `afterprint` (en çok 6 sn) */
function browserPrint(content: ReactNode, sheet: boolean): { sent: Promise<void>; finished: Promise<void> } {
  // Kiosk Chrome'da afterprint window.print() içinde gelebilir: dinleyici önce kurulur
  const finished = new Promise<void>((done) => {
    const t = setTimeout(done, 6000);
    window.addEventListener(
      'afterprint',
      () => {
        clearTimeout(t);
        done();
      },
      { once: true },
    );
  });
  usePrint.getState().set(content, sheet);
  // İçerik çizilsin diye bir kare bekle
  const sent = new Promise<void>((done, fail) =>
    requestAnimationFrame(() =>
      setTimeout(() => {
        try {
          window.print();
          done();
        } catch (e) {
          fail(e);
        }
      }, 30),
    ),
  );
  return { sent, finished };
}

/** 80 mm termal yazıcının noktası: 576 nokta = 72 mm (203 dpi); fiş ekranda 72 mm (CSS, `.rc-raster`) çizilip ölçeklenir */
const RASTER_WIDTH = 576;

/** Tuval → 1 bitlik satırlar (en soldaki en yüksek bit, 1 = siyah); saydam beyaz sayılır */
export function packBits(rgba: Uint8ClampedArray, width: number, height: number, threshold = 160): Uint8Array {
  const rowBytes = width / 8;
  const out = new Uint8Array(rowBytes * height);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = (y * width + x) * 4;
      const a = rgba[i + 3]! / 255;
      const lum = (0.299 * rgba[i]! + 0.587 * rgba[i + 1]! + 0.114 * rgba[i + 2]!) * a + 255 * (1 - a);
      if (lum < threshold) out[y * rowBytes + (x >> 3)]! |= 0x80 >> (x & 7);
    }
  }
  return out;
}

const toBase64 = (b: Uint8Array) => {
  let s = '';
  for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode(...b.subarray(i, i + 0x8000));
  return btoa(s);
};

/**
 * Fişi görüntüye çevirip sunucuya yollar (server/lib/escpos.ts: ESC/POS raster ve kesme, yazıcının IP'sine TCP). Fiş
 * bugünkü bileşenle ekran dışında (`.rc-raster`, index.css) çizilir. html-to-image kopyada yazı boyunu aşağı yuvarlayıp
 * 0,1 px küçültür (12 px yazı 11,9 px, 10,5 px yazı 9,9 px çizilir): biçemde boylar tam sayı px. Sunucu basamazsa reddedilir
 */
async function directPrint(content: ReactNode): Promise<void> {
  const host = document.createElement('div');
  host.className = 'rc-raster';
  host.lang = fisKabiDili(acilisVerisi());
  host.setAttribute('aria-hidden', 'true');
  const pay = sagPay(acilisVerisi());
  if (pay) {
    host.dataset.sagPay = '';
    host.style.setProperty('--rc-sag-pay', pay);
  }
  document.body.appendChild(host);
  const root = createRoot(host);
  try {
    flushSync(() => root.render(content));
    const { toCanvas } = await import('html-to-image');
    const shot = await toCanvas(host, {
      pixelRatio: RASTER_WIDTH / host.offsetWidth,
      backgroundColor: '#fff',
      skipFonts: true,
      // Kopya ekran dışındaki konumunu taşımasın (yoksa görüntü boş çıkar)
      style: { position: 'static', left: '0', top: '0' },
    });
    const height = Math.max(1, Math.round((shot.height * RASTER_WIDTH) / shot.width));
    const canvas = document.createElement('canvas');
    canvas.width = RASTER_WIDTH;
    canvas.height = height;
    const g = canvas.getContext('2d');
    if (!g) throw new Error('Tuval yok');
    g.fillStyle = '#fff';
    g.fillRect(0, 0, RASTER_WIDTH, height);
    g.drawImage(shot, 0, 0, RASTER_WIDTH, height);
    const bits = packBits(g.getImageData(0, 0, RASTER_WIDTH, height).data, RASTER_WIDTH, height);
    await post('/kasa/fis', { width: RASTER_WIDTH, height, data: toBase64(bits) });
  } finally {
    root.unmount();
    host.remove();
  }
}

/**
 * Doğrudan basmayı dener, olmazsa tarayıcıdan basar (fiş kaybolmaz). A4 sayfa ve ayar kapalıyken hep tarayıcıdan.
 * `onlyDirect`: basılamazsa tarayıcıya düşmez, reddedilir (Windows'un varsayılanı etiket yazıcısı). `reddet`: yalnız bu
 * nedenlerde reddedilir; `dustu`: tarayıcıya düştü, nedeniyle. Saf karar (test: tests/fis-dogrudan.test.ts)
 */
export async function printVia<T>(opts: {
  sheet: boolean;
  enabled: boolean;
  onlyDirect?: boolean;
  reddet?: (e: unknown) => boolean;
  dustu?: (e: unknown) => void;
  direct: () => Promise<void>;
  browser: () => T;
}): Promise<{ how: 'direct' } | { how: 'browser'; result: T }> {
  if (!opts.sheet && opts.enabled) {
    try {
      await opts.direct();
      return { how: 'direct' };
    } catch (e) {
      if (opts.onlyDirect || opts.reddet?.(e)) throw e;
      console.warn('[fiş] doğrudan basılamadı, tarayıcıdan basılıyor', e);
      opts.dustu?.(e);
    }
  }
  return { how: 'browser', result: opts.browser() };
}

/** Ağdaki fiş yazıcısı yanıt vermedi (adresi var, kapalı ya da adresi değişmiş). USB yazıcıda (409, adresi yok) değil */
export const yaziciyaUlasilamadi = (e: unknown): boolean => e instanceof ApiError && e.code === 'printer_unreachable';

/** Yazıcı bağlandı ama veriyi alırken sustu ya da koptu: kâğıt yarım çıkmış olabilir */
export const yarimKalmisOlabilir = (e: unknown): boolean => yaziciyaUlasilamadi(e) && (e as ApiError).data.yarim === true;

/** Kendiliğinden basılan kâğıtların yazıcı uyarısı en sık bu arayla: yazıcı kapalıyken her ödemede yinelenmesin */
const YAZICI_UYARI_MS = 10 * 60_000;

/**
 * Ağ yazıcısı yanıt vermeyince kâğıt tarayıcıdan denenir, ama o da çoğu kasada aynı yazıcıya gider: kâğıt çıkmayabilir.
 * Eskiden sessizdi, kasiyer basıldı sanıyordu. Elle istenen kâğıtta her seferinde, kendiliğinden basılanda aralıklı söylenir
 */
export function yaziciUyarisi(goster: (metin: string) => void) {
  let son: number | null = null;
  return {
    ulasilamadi(elle: boolean, now = Date.now()) {
      if (!elle && son != null && now - son < YAZICI_UYARI_MS) return;
      if (!elle) son = now;
      goster(kodluMetin(etkinDil(), 'K-401', { anahtar: 'uyariKod.K401.tarayici' }));
    },
    basildi() {
      son = null;
    },
  };
}
const uyari = yaziciUyarisi((text) => void useToasts.getState().push({ tone: 'warn', text }));

interface BasimSecenegi {
  sheet?: boolean;
  onlyDirect?: boolean;
  /** Yazıcıya ulaşılamadıysa tarayıcıya düşmez, reddedilir */
  reddet?: boolean;
  /** Uyarı: kâğıdı kişi istedi (`elle`), kendiliğinden basıldı ya da çağıran kendisi söylüyor (`yok`) */
  uyar: 'elle' | 'kendiliginden' | 'yok';
}

/** Tek iş: nasıl basıldığı ve (tarayıcıdan basıldıysa) `afterprint`i bekleyen söz */
async function printOne(content: ReactNode, o: BasimSecenegi): Promise<{ how: 'direct' | 'browser'; finished: Promise<void> }> {
  const sheet = !!o.sheet;
  const r = await printVia({
    sheet,
    enabled: directEnabled(),
    onlyDirect: o.onlyDirect,
    reddet: o.reddet ? yaziciyaUlasilamadi : undefined,
    dustu: (e) => {
      if (o.uyar !== 'yok' && yaziciyaUlasilamadi(e)) uyari.ulasilamadi(o.uyar === 'elle');
    },
    direct: () => directPrint(content),
    browser: () => browserPrint(content, sheet),
  });
  if (r.how === 'direct') {
    uyari.basildi();
    return { how: 'direct', finished: Promise.resolve() };
  }
  await r.result.sent;
  return { how: 'browser', finished: r.result.finished };
}

/**
 * Yazdırma sırası (saf; test: tests/fis-sirasi.test.ts). Yazdırma alanı (`.print-area`) tek ve `afterprint` olayı bütün
 * pencereye gelir: sırasız iki zincir (bir saniye arayla alınan iki payın nüshaları, nüsha ile gün sonu kâğıdı) üst üste
 * binince biri ötekinin `afterprint`iyle bitmiş sayılıp ikinci kâğıdını ilki basılırken gönderiyor, içerik yazdırma
 * anından önce değişince biri öbürünün fişini, öteki boş kâğıt basıyordu (inceleme, 23 Kas 2026). Her iş bu sıradan
 * geçer: arayan, iş değerini verince (`value`, ör. yazdırma komutu verildi) devam eder; sıradaki iş ise bu işin
 * bitişini (`finished`: doğrudan basmada sunucunun yanıtı, tarayıcıda `afterprint`) ve kısa bir arayı (`gapMs`; kiosk
 * Chrome art arda gelen `window.print()`i yutabiliyor) bekler. Başarısız iş sırayı durdurmaz; bitmeyen iş (yanıtı
 * gelmeyen istek) sırayı en çok `stallMs` tutar
 */
export function printQueue(opts: { gapMs?: number; stallMs?: number } = {}) {
  const gapMs = opts.gapMs ?? 300;
  const stallMs = opts.stallMs ?? 30_000;
  const wait = (ms: number) => new Promise<void>((done) => setTimeout(done, ms));
  /** İş bitince ya da en çok `ms` sonra (hata da bitiş sayılır) */
  const settled = (p: Promise<unknown>, ms: number) =>
    new Promise<void>((done) => {
      const t = setTimeout(done, ms);
      const end = () => {
        clearTimeout(t);
        done();
      };
      p.then(end, end);
    });
  let tail: Promise<void> = Promise.resolve();
  return function add<T>(job: () => Promise<{ value: T; finished: Promise<void> }>): Promise<T> {
    // İş öncekinin sırası bitince başlar; sıranın yeni sonu bu işin bitişi (ya da süre aşımı) ve ardından ara
    const run = tail.then(job);
    tail = tail.then(() => settled(run.then((r) => r.finished), stallMs)).then(() => wait(gapMs));
    return run.then((r) => r.value);
  };
}

/** Bu sekmenin bütün fiş ve sayfa çıktıları tek sırada (`printQueue`) */
const enqueue = printQueue();

/**
 * Fiş: ayar açıkken (Yönetim › Ayarlar ve yedek › Fiş yazıcısı, varsayılan açık) yazdırma penceresi açılmadan doğrudan
 * ağdaki fiş yazıcısına (`directPrint`); yazıcının adresi yoksa ya da ulaşılamazsa tarayıcıdan. `sheet`: 80 mm fiş değil
 * A4 sayfa (masa kartları; hep tarayıcıdan, index.css `.print-sheet`). Önceki çıktı bitince başlar (`printQueue`). Dönen
 * söz fiş yazıcıya gidince (ya da yazdırma komutu verilince; kiosk Chrome'da `window.print()` fişi yazıcıya gönderip
 * döner) biter. Yazdırılamazsa reddedilir. Yazıcıya ulaşılamadıysa uyarır (`uyarma`: çağıran kendisi söylüyor)
 */
export function printNow(content: ReactNode, opts: { sheet?: boolean; uyarma?: boolean } = {}): Promise<'direct' | 'browser'> {
  return enqueue(async () => {
    const r = await printOne(content, { sheet: opts.sheet, uyar: opts.uyarma ? 'yok' : 'elle' });
    return { value: r.how, finished: r.finished };
  });
}

/**
 * Birkaç fişi ayrı işler olarak basar: her biri ayrı kesilir (saha, 22 Kas 2026: iki nüsha böyle ayrı kâğıt çıkıyor).
 * Parçalar sıraya art arda girer, araya başka bir çıktı girmez; her biri öncekinin bitişini bekler (`printQueue`). Söz
 * hepsi bitince (tarayıcıda sonuncusunun `afterprint`i) biter: işyeri nüshasının "basıldı" onayı bundan sonra gider.
 * Biri basılamazsa reddedilir. Kendiliğinden basılan kâğıtlar bu yoldan çıkar: Windows'un varsayılanı etiket yazıcısıyken
 * (`receiptDirectOnly`) ağdaki yazıcıya ulaşılamazsa tarayıcıdan denenmez.
 *
 * `reddet`: yazıcıya ulaşılamadıysa hiç tarayıcıya düşmez, kalan parçalar da denenmez (işyeri nüshası: kâğıt çıkmadan
 * basıldı sayılmasın, yazıcı dönünce yeniden basılacak; Windows'un kuyruğunda bekleyen kopyası ikinci kâğıt olurdu)
 */
export async function printEach(parts: ReactNode[], opts: { reddet?: boolean } = {}): Promise<void> {
  let yok: { e: unknown } | null = null;
  const done = parts.map((part) =>
    enqueue(async () => {
      if (yok) throw yok.e;
      try {
        const r = await printOne(part, { onlyDirect: !!acilisVerisi()?.integrations.receiptDirectOnly, reddet: opts.reddet, uyar: 'kendiliginden' });
        return { value: r.finished, finished: r.finished };
      } catch (e) {
        if (opts.reddet && yaziciyaUlasilamadi(e)) yok = { e };
        throw e;
      }
    }),
  );
  await Promise.all(done);
}

export function PrintHost() {
  const content = usePrint((s) => s.content);
  const sheet = usePrint((s) => s.sheet);
  const qc = useQueryClient();
  useEffect(() => {
    queryClient = qc;
  }, [qc]);
  useEffect(() => {
    const done = () => usePrint.getState().set(null);
    window.addEventListener('afterprint', done);
    return () => window.removeEventListener('afterprint', done);
  }, []);
  if (!content) return null;
  if (sheet) return <div className="print-area print-sheet hidden print:block">{content}</div>;
  const pay = sagPay(qc.getQueryData<BootstrapDTO>(['bootstrap']));
  return (
    <div lang={fisKabiDili(qc.getQueryData<BootstrapDTO>(['bootstrap']))} className="print-area hidden print:block" {...(pay ? { 'data-sag-pay': '', style: { '--rc-sag-pay': pay } as CSSProperties } : {})}>
      {content}
    </div>
  );
}

/** İki sütunlu satır: solda metin (uzunsa alt satıra kayar, kesilmez), sağda tutar (kırılmaz, sağa yaslı) */
export const Row = ({ l, r, strong, small }: { l: ReactNode; r?: ReactNode; strong?: boolean; small?: boolean }) => (
  <div className={['rc-row', strong ? 'rc-strong' : '', small ? 'rc-small' : ''].filter(Boolean).join(' ')}>
    <span className="rc-l">{l}</span>
    {r !== undefined && <span className="rc-r">{r}</span>}
  </div>
);
/** Bölüm ayıracı: kesik çizgi */
export const Hr = () => <div className="rc-hr" aria-hidden="true" />;

/**
 * Merkez'deki dükkân adı ve şube kodu (Merkez'e bağlı değilse yok): "Şube Marina · MRN", İngilizce fişte "Branch: …".
 * Mağazada işletmenin adı şubeden geliyorsa ad hemen üstte yazılıdır: satırda yalnız kod kalır, kod da yoksa satır basılmaz
 */
const branchLine = (boot: BootstrapDTO) => {
  const b = boot.branch;
  if (!b || (!b.name && !b.code)) return null;
  const ustte = profilKafedenFarkli(boot.profil) && b.name?.trim() === boot.settings.businessName.trim();
  if (ustte && !b.code) return null;
  return cevir(fisDili(boot.profil), 'fis.sube', { ad: [ustte ? null : b.name, b.code].filter(Boolean).join(' · ') });
};

/** Fişe yazılan ödeme: sunucunun dökümünden ya da ödeme ekranından (verilen nakit ve para üstü varsa) */
export type FisOdemesi = Pick<PaymentDTO, 'id' | 'methodName' | 'amount' | 'reference'> & Partial<Pick<PaymentDTO, 'given' | 'change' | 'userName'>>;

/** Fişin tarihi ve saati: Türkçe fişte bugünkü biçim, öbür dilde profilin yereliyle ("15/12/2026, 18:30", en-KE) */
export const fisTarihi = (boot: BootstrapDTO, ms: number) => (boot.profil && fisDili(boot.profil) !== 'tr' ? fmtDateTimeYerel(ms, boot.profil.yerel) : fmtDateTime(ms));

/**
 * Mağaza düzeni: masa kapısı kapalı şubenin satış fişinde kafe sözü çıkmaz; siparişin yeri ("Tezgâh"), çağrı numarası,
 * garson ve kişi sayısı yerine fiş no ve kasiyer yazılır. Yalnız İngilizce fişte: Türkçe mağazanın fişi bugünkü düzeniyle
 * bayt bayt kilitlidir (tests/fixtures/fis-dili-tr.golden.json) ve bu iş onu değiştirmez
 */
const magazaDuzeni = (boot: BootstrapDTO) => fisDili(boot.profil) !== 'tr' && !kapiAcik('masa', boot.profil);

/**
 * Z'nin iptal satırında "hazırlandıktan sonra" yazılmayan şube: dili Türkçe olmayan, bar ve mutfak ekranı kapalı (mağaza).
 * Z fişi ve Z ekranı (src/pages/cash/ZView.tsx) aynı kapıyı okur; Türkiye'de (kafe ve mağaza) satır yerinde
 */
export const zMutfaksiz = (profil: SubeProfili | null | undefined) => fisDili(profil) !== 'tr' && !kapiAcik('mutfak', profil);

/** Siparişin yeri (kafe düzeni): masanın adı, masa no / numaratör ya da siparişin türü */
const fisYeri = (order: Pick<OrderDTO, 'tableName' | 'numarator' | 'type'>, dil: Dil) =>
  order.tableName ?? (order.numarator ? cevir(dil, 'fis.masaNo', { no: order.numarator }) : cevir(dil, order.type === 'tezgah' ? 'fis.yer.tezgah' : order.type === 'gelal' ? 'fis.yer.gelal' : 'fis.yer.paket'));

/** Fişin ilk satırı: mağaza düzeninde yalnız fiş no, kafede siparişin yeri ve numarası */
const FisNoSatiri = ({ order, boot, dil }: { order: OrderDTO; boot: BootstrapDTO; dil: Dil }) =>
  magazaDuzeni(boot) ? <Row strong l={cevir(dil, 'fis.fisNo')} r={String(order.no)} /> : <Row strong l={fisYeri(order, dil)} r={cevir(dil, 'fis.no', { no: order.no })} />;

/** "İndirim" ya da nedeniyle "İndirim (Öğrenci)" */
const indirimEtiketi = (dil: Dil, neden: string | null | undefined) => `${cevir(dil, 'fis.indirim')}${neden ? ` (${neden})` : ''}`;

/**
 * Toplamdan önceki ara toplam ve indirim (müşterinin fişi, iki nüsha). Mağaza düzeninde satır indirimi ürünün altında
 * zaten yazılı: ara toplam onlar düşülmüş tutardır, indirim satırı yalnız satışın bütününe yapılandır; o yoksa iki satır da
 * yok (ara toplam toplamın aynısı olurdu). Türkçe fişler (kafe ve Türkçe mağaza) bugünkü gibi: brüt ve indirimlerin toplamı
 */
function IndirimSatirlari({ order, boot, dil }: { order: OrderDTO; boot: BootstrapDTO; dil: Dil }) {
  const t = order.totals;
  const magaza = magazaDuzeni(boot);
  const indirim = magaza ? t.orderDiscount : t.lineDiscounts + t.orderDiscount;
  if (indirim <= 0) return null;
  return (
    <>
      <Row l={cevir(dil, 'fis.araToplam')} r={tlPlain(magaza ? t.gross - t.lineDiscounts : t.gross)} />
      <Row l={indirimEtiketi(dil, order.discountReason)} r={`-${tlPlain(indirim)}`} />
    </>
  );
}

/** Ciro dışı kalemin tutarı yerine yazılan türü ("İKRAM") */
const ciroDisiEtiketi = (dil: Dil, tur: CompKind | null | undefined) => cevir(dil, `fis.ciroDisi.${tur ?? 'ikram'}`);

/**
 * Fişin ait olduğu gün eğitim (deneme) günü mü (KP-19/2). Kapanmış günde günün işareti (`business_days.trainingDay`, gün
 * sonunda `trainingDayNow` ile yazılır; işaretten önce kapanmış gün, null, gerçek sayılır); açık günde (X, satış, deneme
 * fişi) gün şimdi kapansa eğitim günü olur mu: açılış verisinin `integrations.trainingDay`'i (sunucuda `trainingDayNow`).
 * İkisi de gerçek kullanım başladıktan (`liveSince`) sonra hep false: canlıya geçmiş kasada deneme yeniden açılsa da gerçek
 * günün fişine damga basılmaz; yazdırma anının kipine (`integrations.deneme`) bakılmaz. Yalnız dili Türkçe olmayan fişte:
 * Türkiye'nin fişine eğitimde de damga basılmıyordu, bayt bayt aynı kalır (tests/fis-gun-sonu-en.test.ts)
 */
export function egitimGunu(boot: Pick<BootstrapDTO, 'profil' | 'integrations'>, gun: { kapali: boolean; trainingDay?: boolean | null }): boolean {
  if (fisDili(boot.profil) === 'tr') return false;
  return gun.kapali ? gun.trainingDay === true : boot.integrations?.trainingDay === true;
}

/**
 * Satışın günü: açılış verisindeki açık günün satışıysa açık gün; başka günün satışında o günün işareti (Siparişler'in
 * kapanan satışı, sunucu yalnız eğitim günüyse yazar). İşareti bilinmeyen başka günün satışı damgasız
 */
const satisGunu = (boot: Pick<BootstrapDTO, 'day'>, order: Pick<OrderDTO, 'dayId'>, trainingDay: boolean | null | undefined) =>
  trainingDay != null ? { kapali: true, trainingDay } : { kapali: !(order.dayId != null && order.dayId === boot.day?.id) };

/**
 * Satış ekranından (mağaza satış ekranı, kafenin adisyon ekranı) yeniden basılan fişin `trainingDay`'i: Siparişler'in "Adisyonu
 * aç"ıyla açılan başka günün satışında o günün işareti kapanmış satışın dökümünden (`/history/orders/:id`; sunucu yalnız
 * eğitim günüyse ve fişin dili Türkçe değilse yazar), Siparişler'deki "Hesabı yeniden yazdır" gibi. Fişin dili Türkçeyse ya
 * da satış açık günün satışıysa döküm sorulmaz, undefined: Türkiye kasasının istekleri ve fişi bugünkü gibi. Döküm
 * alınamazsa hata fırlar; ekran fişi basmaz (eğitim gününün fişi damgasız çıkmasın)
 */
export async function satisGunuIsareti(
  boot: Pick<BootstrapDTO, 'profil' | 'day'>,
  order: Pick<OrderDTO, 'id' | 'dayId'>,
  dokum: (id: string) => Promise<Pick<ClosedOrderDetailDTO, 'trainingDay'>> = (id) => get<ClosedOrderDetailDTO>(`/history/orders/${id}`),
): Promise<boolean | undefined> {
  if (fisDili(boot.profil) === 'tr' || (order.dayId != null && order.dayId === boot.day?.id)) return undefined;
  return (await dokum(order.id)).trainingDay === true;
}

/** Eğitim gününün damgası: fişin başında (başlığın altında) ve sonunda, çerçeveli */
export const EgitimDamgasi = ({ dil }: { dil: Dil }) => <div className="rc-stamp">{cevir(dil, 'fis.egitimDamgasi')}</div>;

/**
 * Adın altına basılan fiş üstü. Mağazada ilk satırı adın aynısıysa o satır düşer: yazılmamış fiş üstü adın kendisidir
 * (server/lib/settings.ts), altına satır eklenen de adla başlar. Kafenin fişi ayarındaki gibi kalır
 */
function fisUstu(boot: BootstrapDTO): string {
  const { receiptHeader, businessName } = boot.settings;
  if (!receiptHeader || !profilKafedenFarkli(boot.profil)) return receiptHeader;
  const [ilk, ...kalan] = receiptHeader.split('\n');
  return ilk!.trim() === businessName.trim() ? kalan.join('\n').trim() : receiptHeader;
}

export function Header({ boot, title }: { boot: BootstrapDTO; title: string }) {
  const s = boot.settings;
  const branch = branchLine(boot);
  const ust = fisUstu(boot);
  return (
    <div className="rc-head">
      {/* Adı olmayan mağazada boş satır yok; ad iki kez basılmaz (`fisUstu`) */}
      {s.businessName && <div className="rc-name">{s.businessName}</div>}
      {ust && <div className="rc-sub rc-pre">{ust}</div>}
      {s.businessAddress && <div className="rc-sub">{s.businessAddress}</div>}
      {s.businessPhone && <div className="rc-sub">Tel {s.businessPhone}</div>}
      {branch && <div className="rc-sub">{branch}</div>}
      <div className="rc-title">{title}</div>
    </div>
  );
}

/**
 * KDV dökümü (fiyatlar KDV dahil; tutarlar sunucunun hesabı). Matrah ve KDV kuruş hassasiyetinde: tam şilinde de iki ondalık.
 * Vergi kodlu şubede (KP-6b) satır oran ve kod başına, etiket koddan ("VAT B 16%", "Exempt"); Türkiye'de "%10" aynen (kodsuz
 * oran İngilizce fişte "10%"). `dil`: fişin dili. Başlık bütün fişlerde (satış, iade, Z) sözlükten
 */
export const KdvRows = ({ rows, dil }: { rows: { rate: number; code?: string; base: number; kdv: number }[]; dil: Dil }) =>
  rows.length ? (
    <div className="rc-block">
      <Row small l={cevir(dil, 'fis.kdvBaslik')} r={cevir(dil, 'fis.kdv')} />
      {rows.map((k) => (
        <Row key={vergiAnahtari(k)} small l={`${k.code ? vergiEtiketi(k, dil) : cevir(dil, 'fis.oran', { oran: k.rate })} / ${tlKesinPlain(k.base)}`} r={tlKesinPlain(k.kdv)} />
      ))}
    </div>
  ) : null;

/**
 * Müşteriye verilen fişte (satış ve iade) KDV dökümü basılır mı: ayar `receiptVat`, varsayılan açık (Yönetim › Ayarlar ›
 * İşletme ve fiş). Z ve X bu ayara bakmaz
 */
export const kdvliFis = (boot: BootstrapDTO) => boot.settings.receiptVat !== false;

/**
 * Fişte müşteri adı yalnız ayar açıkken (Yönetim › Ayarlar › İşletme ve fiş; varsayılan kapalı) ve adisyonda müşteri varsa.
 * Mağaza düzeninde (`magazaDuzeni`) satışa bağlı müşteri ayardan bağımsız yazılır (BillReceipt; KS15)
 */
export const receiptCustomerName = (order: Pick<OrderDTO, 'customer'>, settings: Pick<PublicSettings, 'receiptCustomerName'>): string | null =>
  settings.receiptCustomerName && order.customer?.name ? order.customer.name : null;

/**
 * Adisyon (hesap fişi, bilgi fişi). Mali değeri yoktur: mali fiş ÖKC'den (yazarkasa) kesilir. `share`: paylaşımlı
 * hesapta kişinin payı da basılır
 */
/**
 * Ödemenin işlem kodu (KP-18): kodlu ödeme satırının altında kısa satır ("M-Pesa ref SLK4H7Q2XY"). Kod yalnız profili
 * varsayılan olmayan kasada yazılır: Türkiye'nin fişinde satır yok
 */
export function KodSatiri({ p, dil }: { p: { methodName: string; reference?: string }; dil: Dil }) {
  if (!p.reference) return null;
  return <div className="rc-small">{cevir(dil, 'islemKodu.fisSatiri', { tur: p.methodName, kod: p.reference })}</div>;
}

export function BillReceipt({
  order,
  boot,
  sizeLabel,
  share,
  copy,
  cashier,
  alinan,
  trainingDay,
}: {
  order: OrderDTO;
  boot: BootstrapDTO;
  sizeLabel: (s: string) => string;
  share?: { no: number; of: number; amount: number };
  /** Ödemeden sonra müşteri nüshası: sipariş no en büyük öğe, "mali değeri yoktur" */
  copy?: boolean;
  /**
   * Ödeme ekranından basılan fişte ödemeyi alan kişi ve aldığı ödeme (işyeri nüshasıyla aynı bilgi): kör kasada kapanan
   * satışın ödeme dökümü boş gelir. Yalnız mağaza düzeninde okunur
   */
  cashier?: string | null;
  alinan?: FisOdemesi[];
  /** Başka günün satışında o günün eğitim işareti (Siparişler'in kapanan satışı; `egitimGunu`) */
  trainingDay?: boolean | null;
}) {
  const dil = fisDili(boot.profil);
  const egitim = egitimGunu(boot, satisGunu(boot, order, trainingDay));
  const t = order.totals;
  const live = order.items.filter((i) => !i.voided);
  // Self ve yarı self servis: müşterinin numarası ya da masası fişte büyük (numara çağrılınca alır)
  const magaza = magazaDuzeni(boot);
  const call = order.tableName || magaza ? null : callFor(order, serviceModeOf(boot.settings));
  const callLabel = call && cevir(dil, call.kind === 'masa' ? 'fis.masaNo' : 'fis.no', { no: call.value });
  // Mağazada kasiyer müşteriyi satışa kendisi bağlar (İşlemler › Müşteri seç; KS15): adı fişte, ayardan bağımsız. Türkçe
  // fişler (kafe ve Türkçe mağaza) bugünkü gibi ayara bakar
  const customer = magaza ? (order.customer?.name ?? null) : receiptCustomerName(order, boot.settings);
  const dokum: FisOdemesi[] = (order.payments ?? []).filter((p) => !p.refundedAt);
  const payments = magaza && !dokum.length && alinan ? alinan : dokum;
  // Mağazada kasiyer satışı açan değil son ödemeyi alandır (işyeri nüshasındaki ad). Açan yalnız ödenmemiş açık satışta
  // yazılır: kapanmışta ödemeyi alan bilinmiyorsa satır yok, onun yerine başka kasiyerin adı çıkmasın
  const kasiyer = cashier ?? dokum.at(-1)?.userName ?? (order.status === 'acik' ? order.waiterName : null);
  // Fiş no her gün baştan başlar, iade de fiş no ve günle aranır: yeniden yazdırılan fişte satışın kapandığı an yazılır.
  // Türkçe fişin tarihi bugünkü gibi yazdırma anı (sabit dosyaları değişmez)
  const an = dil === 'tr' ? Date.now() : (order.closedAt ?? Date.now());
  return (
    <div className="rc">
      <Header boot={boot} title={cevir(dil, copy ? 'fis.musteriNushasi' : 'fis.adisyon')} />
      {egitim && <EgitimDamgasi dil={dil} />}
      {copy ? (
        // Müşteri nüshası: çağrı için sipariş numarası kâğıdın en büyük öğesi (mağazada fiş no: iade onunla aranır)
        <div className="rc-big">
          <div className="rc-big-label">{magaza ? buyuk(cevir(dil, 'fis.fisNo'), dil) : cevir(dil, order.tableName ? 'fis.masa' : 'fis.siparisNo')}</div>
          <div className="rc-big-no">{order.tableName ?? (call?.kind === 'masa' ? callLabel : String(order.no))}</div>
        </div>
      ) : (
        callLabel && <div className="rc-call">{callLabel}</div>
      )}
      <div className="rc-block">
        {/* Mağazanın müşteri nüshasında fiş no yukarıda, büyük */}
        {!(magaza && copy) && <FisNoSatiri order={order} boot={boot} dil={dil} />}
        <Row l={cevir(dil, 'fis.tarih')} r={fisTarihi(boot, an)} />
        {magaza
          ? kasiyer && <Row l={cevir(dil, 'fis.kasiyer', { ad: kasiyer })} />
          : order.waiterName && <Row l={cevir(dil, 'fis.garson', { ad: order.waiterName })} r={cevir(dil, 'fis.kisi', { sayi: order.guests })} />}
        {customer && <Row l={cevir(dil, 'fis.musteri', { ad: customer })} />}
      </div>
      <Hr />
      <div className="rc-items">
        {live.map((i) => (
          <div key={i.id} className="rc-item">
            <span className="rc-qty">{i.qty}x</span>
            <span className="rc-item-name">
              {cesitliAd(i.name, i.nitelikOzeti)}
              {i.size !== 'TEK' ? ` ${sizeLabel(i.size)}` : ''}
            </span>
            <span className="rc-r">{i.complimentary ? ciroDisiEtiketi(dil, i.compKind) : tlPlain(lineGross(i))}</span>
            {i.optionsText && <span className="rc-item-sub">{i.optionsText}</span>}
            {i.note && <span className="rc-item-sub">{cevir(dil, 'fis.not', { not: i.note })}</span>}
            {i.discount > 0 && (
              <>
                <span className="rc-item-sub rc-item-sub-l">{indirimEtiketi(dil, i.discountReason)}</span>
                <span className="rc-r">-{tlPlain(i.discount)}</span>
              </>
            )}
          </div>
        ))}
      </div>
      <Hr />
      <IndirimSatirlari order={order} boot={boot} dil={dil} />
      {t.service > 0 && <Row l={cevir(dil, 'fis.servis', { oran: order.serviceRate })} r={tlPlain(t.service)} />}
      <div className="rc-total">
        <span>{cevir(dil, 'fis.toplam')}</span>
        <span className="rc-r">{tlFis(t.total)}</span>
      </div>
      {payments.length > 0 && (
        <div className="rc-block">
          {payments.map((p) => (
            <Fragment key={p.id}>
              <Row l={p.methodName} r={tlPlain(p.amount)} />
              <KodSatiri p={p} dil={dil} />
              {/* Para üstü yalnız mağaza düzeninde: kafede bahşiş de verilen paradan düşer, fişte yazmadığı için tutmazdı */}
              {magaza && p.given != null && (p.change ?? 0) > 0 && (
                <>
                  <Row l={cevir(dil, 'fis.verilen')} r={tlPlain(p.given)} />
                  <Row l={cevir(dil, 'fis.paraUstu')} r={tlPlain(p.change ?? 0)} />
                </>
              )}
            </Fragment>
          ))}
        </div>
      )}
      {order.paid > 0 && order.paid < order.total && (
        <>
          <Row l={cevir(dil, 'fis.odenen')} r={tlPlain(order.paid)} />
          <Row strong l={cevir(dil, 'fis.kalan')} r={tlFis(order.total - order.paid)} />
        </>
      )}
      {/* İngilizcede kâğıdın adı "RECEIPT": hiç ödenmemiş açık satışın çıktısı ödeme belgesi sanılmasın, kalan tutar yazılır.
          Türkçesinin adı ("ADİSYON") böyle okunmaz, satır yok */}
      {dil !== 'tr' && order.status === 'acik' && order.paid === 0 && order.total > 0 && <Row strong l={cevir(dil, 'fis.kalan')} r={tlFis(order.total)} />}
      {share && (
        <>
          <Hr />
          <Row strong l={cevir(dil, 'fis.pay', { no: share.no, kisi: share.of })} r={tlFis(share.amount)} />
          <div className="rc-small">{cevir(dil, 'fis.payNotu', { kisi: share.of })}</div>
        </>
      )}
      <Hr />
      {kdvliFis(boot) && <KdvRows rows={t.kdv} dil={dil} />}
      {magaza && order.fisKodu && <IadeKodu kod={order.fisKodu} dil={dil} />}
      {egitim && <EgitimDamgasi dil={dil} />}
      <div className="rc-foot">
        <div className="rc-strong">{cevir(dil, 'fis.alt')}</div>
        {boot.settings.receiptFooter && <div className="rc-pre rc-foot-note">{boot.settings.receiptFooter}</div>}
      </div>
    </div>
  );
}

/**
 * Hediye fişi (KP-36; M-K8): satış fişinin hediyeyle verilen, fiyatsız nüshası; yalnız mağazada (kapısı
 * shared/hediye-fisi.ts ve `magazaSatis` eki, basması src/lib/hediye-fisi.tsx). Başlık, tarih, fiş no, ürünler (satış
 * fişindeki ad, renk ve beden, adet) ve satış fişinin iade kodu: iade bu kâğıt okutularak da açılır. Tutar, toplam, ödeme,
 * vergi, indirim, müşteri ve kasiyer yazılmaz; satır notu da (serbest yazı, tutar geçebilir). Sonraki günlerde iade edilen
 * adet (`iadeEdilen`) düşer: fiş hâlâ müşteride olan ürünleri yazar (yeniden yazdırılan satış fişi asıl satıştır, değişmez).
 * Tarih iki dilde de satışın kapandığı an. Eğitim gününün damgası, kâğıt genişliği ve sağ pay satış fişindeki gibi
 */
export function HediyeFisi({ order, iadeEdilen, boot, sizeLabel, trainingDay }: { order: OrderDTO; iadeEdilen?: IadeEdilenAdet; boot: BootstrapDTO; sizeLabel: (s: string) => string; trainingDay?: boolean | null }) {
  const dil = fisDili(boot.profil);
  const egitim = egitimGunu(boot, satisGunu(boot, order, trainingDay));
  return (
    <div className="rc">
      <Header boot={boot} title={cevir(dil, 'fis.hediye')} />
      {egitim && <EgitimDamgasi dil={dil} />}
      <div className="rc-block">
        <Row strong l={cevir(dil, 'fis.fisNo')} r={String(order.no)} />
        <Row l={cevir(dil, 'fis.tarih')} r={fisTarihi(boot, order.closedAt ?? Date.now())} />
      </div>
      <Hr />
      <div className="rc-items">
        {hediyeFisiKalemleri(order.items, iadeEdilen).map((i) => (
          <div key={i.id} className="rc-item">
            <span className="rc-qty">{i.qty}x</span>
            <span className="rc-item-name">
              {cesitliAd(i.name, i.nitelikOzeti)}
              {i.size !== 'TEK' ? ` ${sizeLabel(i.size)}` : ''}
            </span>
          </div>
        ))}
      </div>
      <Hr />
      {order.fisKodu && <IadeKodu kod={order.fisKodu} dil={dil} />}
      {egitim && <EgitimDamgasi dil={dil} />}
      <div className="rc-foot">
        <div className="rc-strong">{cevir(dil, 'fis.alt')}</div>
        {boot.settings.receiptFooter && <div className="rc-pre rc-foot-note">{boot.settings.receiptFooter}</div>}
      </div>
    </div>
  );
}

/**
 * Satış fişinin iade kodu (KS21; KP-19/4): Code 128 (shared/barkod128.ts), yazı alanı genişliğinde, iki yanda 10 modül sessiz
 * bölgeyle; altında dörtlü gruplarla okunur yazısı (İade aramasına elle de yazılır). Yalnız mağaza düzeninde ve sunucu kodu
 * verdiyse (shared/fis-kodu.ts: mağaza, iade açık, fiş dili Türkçe değil): kafenin ve Türkiye mağazasının fişi bayt bayt aynı.
 * Çizgiler SVG dikdörtgeni (`crispEdges`): doğrudan basmada fişle birlikte 576 noktaya, yazdırmada kâğıda ölçeklenir; modül
 * 80 mm'de ~3,5, 58 mm'de ~2,3 nokta
 */
export function IadeKodu({ kod, dil }: { kod: string; dil: Dil }) {
  const { genislik, cubuklar } = barkodCizimi(kod);
  return (
    <div className="rc-barkod" data-fis-kodu={kod}>
      <div className="rc-small">{cevir(dil, 'fis.iadeKodu')}</div>
      <svg className="rc-barkod-cizgi" viewBox={`0 0 ${genislik} 1`} preserveAspectRatio="none" shapeRendering="crispEdges" aria-hidden="true">
        {cubuklar.map((c) => (
          <rect key={c.x} x={c.x} y={0} width={c.w} height={1} />
        ))}
      </svg>
      <div className="rc-small rc-barkod-yazi">{fisKoduGorunumu(kod)}</div>
    </div>
  );
}

/**
 * İşyeri nüshası: ödemeden sonra fiş yazıcısından çıkan, kasada ve barda kalan kâğıt (bar ve hazırlık için kalem
 * dökümü, indirim ve servisle adisyon toplamı, ödemeler). Müşterinin kâğıdı ayrı: müşteri nüshası (`BillReceipt`
 * `copy`), mali fiş yazarkasadan. `device`: yazarkasanın fiş ve Z no'su (cihazdan geldiyse)
 */
export function StoreCopyReceipt({
  order,
  boot,
  payments,
  device,
  cashier,
  at = Date.now(),
  comp,
}: {
  order: OrderDTO;
  boot: BootstrapDTO;
  payments: Pick<OrderDTO['payments'][number], 'id' | 'methodName' | 'amount' | 'tip' | 'reference'>[];
  device?: { receiptNo: number | null; zNo: number | null; docId?: string | null; docLabel?: string | null } | null;
  cashier: string | null;
  at?: number;
  /** Ciro dışı kapanış (ikram, ödenmez, zayi): "ALINAN" yerine türü yazılır; ad fişin dilinde verilir (src/lib/after-payment.tsx) */
  comp?: string | null;
}) {
  const dil = fisDili(boot.profil);
  const egitim = egitimGunu(boot, satisGunu(boot, order, null));
  const t = order.totals;
  const branch = branchLine(boot);
  const paid = payments.reduce((a, p) => a + p.amount + p.tip, 0);
  return (
    <div className="rc">
      <div className="rc-head">
        {boot.settings.businessName && <div className="rc-name">{boot.settings.businessName}</div>}
        {branch && <div className="rc-sub">{branch}</div>}
        <div className="rc-title">{cevir(dil, 'fis.isyeriNushasi')}</div>
      </div>
      {egitim && <EgitimDamgasi dil={dil} />}
      <div className="rc-block">
        <FisNoSatiri order={order} boot={boot} dil={dil} />
        <Row l={cevir(dil, 'fis.tarih')} r={fisTarihi(boot, at)} />
        {cashier && <Row l={cevir(dil, 'fis.kasiyer', { ad: cashier })} />}
      </div>
      <Hr />
      {/* Bar ve hazırlık için kalem dökümü (seçenekler girintili). Kalemden adisyon toplamına adisyondaki gibi
          (`BillReceipt`): ikram edilen kalemde tutar yerine türü (toplam onu saymaz), indirimli kalemin altında indirimi,
          toplamdan önce ara toplam, indirim ve servis. Eskiden ikram liste fiyatıyla basılıyor, indirim hiç yazılmıyordu:
          kalemler adisyon toplamının üstünde kalıyor, aradaki fark kâğıtta görünmüyordu (inceleme, 23 Kas 2026) */}
      <div className="rc-items">
        {order.items
          .filter((i) => !i.voided)
          .map((i) => (
            <div key={i.id} className="rc-item">
              <span className="rc-qty">{i.qty}x</span>
              <span className="rc-item-name">
                {cesitliAd(i.name, i.nitelikOzeti)}
                {i.size && i.size !== 'TEK' ? ` ${boot.settings.sizeLabels?.[i.size as 'M' | 'L'] ?? i.size}` : ''}
              </span>
              <span className="rc-r">{i.complimentary ? ciroDisiEtiketi(dil, i.compKind) : tlPlain(lineGross(i))}</span>
              {i.optionsText && <span className="rc-item-sub">{i.optionsText}</span>}
              {i.note && <span className="rc-item-sub">{cevir(dil, 'fis.not', { not: i.note })}</span>}
              {i.discount > 0 && (
                <>
                  <span className="rc-item-sub rc-item-sub-l">{indirimEtiketi(dil, i.discountReason)}</span>
                  <span className="rc-r">-{tlPlain(i.discount)}</span>
                </>
              )}
            </div>
          ))}
      </div>
      <Hr />
      <IndirimSatirlari order={order} boot={boot} dil={dil} />
      {t.service > 0 && <Row l={cevir(dil, 'fis.servis', { oran: order.serviceRate })} r={tlPlain(t.service)} />}
      <Row l={cevir(dil, 'fis.adisyonToplami')} r={tlPlain(order.total)} />
      <div className="rc-block">
        {payments.map((p) => (
          <Fragment key={p.id}>
            <Row l={p.tip > 0 ? cevir(dil, 'fis.bahsisli', { tur: p.methodName, tutar: tlPlain(p.tip) }) : p.methodName} r={tlPlain(p.amount + p.tip)} />
            <KodSatiri p={p} dil={dil} />
          </Fragment>
        ))}
      </div>
      {comp ? (
        <div className="rc-total">
          <span>{buyuk(comp, dil)}</span>
          <span className="rc-r">{tlFis(0)}</span>
        </div>
      ) : (
        <>
          <div className="rc-total">
            <span>{cevir(dil, 'fis.alinan')}</span>
            <span className="rc-r">{tlFis(paid)}</span>
          </div>
          {order.total - order.paid > 0 && <Row strong l={cevir(dil, 'fis.kalan')} r={tlFis(order.total - order.paid)} />}
        </>
      )}
      {device && (device.receiptNo != null || device.zNo != null || device.docId) && (
        <div className="rc-block">
          {device.receiptNo != null && <Row l={cevir(dil, 'fis.cihazBelgeNo', { belge: device.docLabel ?? cevir(dil, 'fis.belge.okcFis') })} r={String(device.receiptNo)} />}
          {device.zNo != null && <Row l={cevir(dil, 'fis.zNo')} r={String(device.zNo)} />}
          {device.docId && <Row small l={device.docId} />}
        </div>
      )}
      {egitim && <EgitimDamgasi dil={dil} />}
      <div className="rc-foot">
        <div className="rc-strong">{cevir(dil, 'fis.isyeriAlt')}</div>
      </div>
    </div>
  );
}

/**
 * Gün sonu (Z) ya da gün açıkken ara rapor (X) çıktısı: X'te kapanış anı yoktur. Metin şubenin dilinde (`cevir(dil, …)`;
 * Türkçesi eski kâğıdın bayt bayt aynısı). Dili Türkçe olmayan fişte mağaza düzeni: kişi sayısı yok, bar ve mutfak
 * ekranı kapalıyken iptalde "hazırlandıktan sonra" yok; yazarkasası olmayan şubede (Türkiye dışı) "Yazarkasadan geçmeyen"
 * yok. `trainingDay`: kapanmış günün eğitim işareti (`egitimGunu`). `exchanges`: günün değişim sayısı (yalnız mağazada, varsa)
 */
export function ZReceipt({ boot, date, zNo, s, closedAt, trainingDay, exchanges }: { boot: BootstrapDTO; date: string; zNo: number; s: ZSummary; closedAt: number | null; trainingDay?: boolean | null; exchanges?: number }) {
  const dil = fisDili(boot.profil);
  const egitim = egitimGunu(boot, { kapali: closedAt != null, trainingDay });
  const mutfaksiz = zMutfaksiz(boot.profil);
  return (
    <div className="rc">
      <Header boot={boot} title={closedAt ? cevir(dil, 'fis.z.baslik', { no: zNo }) : cevir(dil, 'fis.x.baslik')} />
      {egitim && <EgitimDamgasi dil={dil} />}
      <div className="rc-block">
        <Row l={cevir(dil, 'fis.isGunu')} r={date} />
        {closedAt && <Row l={cevir(dil, 'fis.kapanis')} r={fisTarihi(boot, closedAt)} />}
        <Row l={cevir(dil, 'fis.yazdirma')} r={fisTarihi(boot, Date.now())} />
      </div>
      <Hr />
      <Row l={cevir(dil, 'fis.z.brut')} r={tlPlain(s.gross)} />
      <Row l={cevir(dil, 'fis.indirim')} r={`-${tlPlain(s.discounts)}`} />
      {s.service > 0 && <Row l={cevir(dil, 'fis.z.servis')} r={tlPlain(s.service)} />}
      <div className="rc-total">
        <span>{cevir(dil, 'fis.z.netCiro')}</span>
        <span className="rc-r">{tlFis(s.netSales)}</span>
      </div>
      {magazaDuzeni(boot) ? <Row l={cevir(dil, 'fis.z.fisSayisi')} r={String(s.receipts)} /> : <Row l={cevir(dil, 'fis.z.adisyonKisi')} r={`${s.receipts} / ${s.guests}`} />}
      {!!exchanges && <Row l={cevir(dil, 'degisim.z')} r={String(exchanges)} />}
      <Hr />
      <div className="rc-caption">{cevir(dil, 'fis.z.odemeler')}</div>
      {s.payments.map((p) => (
        <Row key={p.methodId} l={`${p.name} (${p.count})`} r={tlPlain(p.amount)} />
      ))}
      {s.tips > 0 && <Row l={cevir(dil, 'fis.z.bahsis')} r={tlPlain(s.tips)} />}
      {/* Mali fişi yazarkasada kesilmeyen kart ve nakit, bahşiş hariç; eski Z'de alan yok, satır da basılmaz. Yazarkasası
          olmayan şubede (kapı `yazarkasa`) hepsi yazarkasa dışıdır, blok basılmaz */}
      {s.offDevice && kapiAcik('yazarkasa', boot.profil) && (
        <>
          <Hr />
          <div className="rc-caption">{cevir(dil, 'fis.z.yazarkasaDisi')}</div>
          <Row l={cevir(dil, 'fis.z.kart')} r={tlPlain(s.offDevice.card)} />
          <Row l={cevir(dil, 'fis.z.nakit')} r={tlPlain(s.offDevice.cash)} />
        </>
      )}
      <Hr />
      <KdvRows rows={s.kdv} dil={dil} />
      <Hr />
      <div className="rc-caption">{cevir(dil, 'fis.z.ciroDisi')}</div>
      <Row l={cevir(dil, 'fis.z.ikram')} r={tlPlain(s.complimentary - (s.odenmez ?? 0) - (s.zayi ?? 0))} />
      {(s.odenmez ?? 0) > 0 && <Row l={cevir(dil, 'fis.z.odenmez')} r={tlPlain(s.odenmez ?? 0)} />}
      {(s.zayi ?? 0) > 0 && <Row l={cevir(dil, 'fis.z.zayi')} r={tlPlain(s.zayi ?? 0)} />}
      <Row l={mutfaksiz ? cevir(dil, 'fis.z.iptal') : cevir(dil, 'fis.z.iptalHazir', { sayi: s.voidAfterSendCount })} r={tlPlain(s.voided)} />
      <Hr />
      <div className="rc-caption">{cevir(dil, 'fis.z.kasa')}</div>
      <Row l={cevir(dil, 'fis.z.acilis')} r={tlPlain(s.openingCash)} />
      <Row l={cevir(dil, 'fis.z.kasaGirisi')} r={tlPlain(s.cashIn)} />
      <Row l={cevir(dil, 'fis.z.harcama')} r={`-${tlPlain(s.cashOut)}`} />
      {/* Önceki günlerin fişinden nakit iade (KP-17a; yalnız mağazada iade varken) beklenen nakitten düşer */}
      {(s.oncekiGunIadeleri?.cash ?? 0) > 0 && <Row l={cevir(dil, 'iade.z.nakit')} r={`-${tlPlain(s.oncekiGunIadeleri?.cash ?? 0)}`} />}
      <Row l={cevir(dil, 'fis.z.teslim')} r={`-${tlPlain(s.handedOver)}`} />
      {/* Teslimin kime gittiği (eski Z'de yok) */}
      {(s.handedOverBy ?? []).map((r) => (
        <Row small key={r.userId ?? `ad:${r.name}`} l={cevir(dil, 'fis.z.kime', { ad: recipientShown(r.name, (k) => cevir(dil, k)) })} r={`-${tlPlain(r.amount)}`} />
      ))}
      {/* Şirket kartıyla ödenen harcama kasadan çıkmaz: işaretsiz, beklenen nakde girmez (eski Z'de yok) */}
      {(s.companyCard ?? 0) > 0 && <Row l={cevir(dil, 'fis.z.sirketKarti')} r={tlPlain(s.companyCard ?? 0)} />}
      {s.cariCollections > 0 && <Row l={cevir(dil, 'fis.z.cari')} r={tlPlain(s.cariCollections)} />}
      {/* İptal edilen açık hesap tahsilatı (KS33; yalnız iptali olan mağaza gününde): beklenen nakde girmez, bilgi */}
      {s.cariIptalleri && <Row small l={cevir(dil, 'fis.z.cariIptal', { sayi: s.cariIptalleri.count })} r={tlPlain(s.cariIptalleri.total)} />}
      <Row strong l={cevir(dil, 'fis.z.beklenen')} r={tlPlain(s.expectedCash)} />
      {s.countedCash != null && <Row l={cevir(dil, 'fis.z.sayilan')} r={tlPlain(s.countedCash)} />}
      {s.cashDiff != null && <Row strong l={cevir(dil, 'fis.z.fark')} r={tlPlain(s.cashDiff)} />}
      {s.onlineOrders > 0 && (
        <>
          <Hr />
          <Row l={cevir(dil, 'fis.z.online', { sayi: s.onlineOrders })} r={tlPlain(s.onlineTotal)} />
        </>
      )}
      <OncekiGunIadeleriZ s={s} dil={dil} />
      <Hr />
      {egitim && <EgitimDamgasi dil={dil} />}
      <div className="rc-foot">{cevir(dil, 'fis.z.alt')}</div>
    </div>
  );
}

/**
 * Z'de önceki gün iadeleri (KP-17a, mağaza): iade belgeleri ciroya girmez, ayrı blokta; yol başına tutar ve KDV dökümü.
 * İade yokken (kafede hep) blok basılmaz: Türkiye'nin Z'si değişmez
 */
function OncekiGunIadeleriZ({ s, dil }: { s: ZSummary; dil: Dil }) {
  const r = s.oncekiGunIadeleri;
  if (!r) return null;
  return (
    <>
      <Hr />
      <div className="rc-caption">{cevir(dil, 'iade.z.baslik')}</div>
      <Row l={cevir(dil, 'iade.z.belge', { sayi: r.count })} r={`-${tlPlain(r.total)}`} />
      {r.payments.map((p) => (
        <Row key={p.methodId} l={`${p.name} (${p.count})`} r={`-${tlPlain(p.amount)}`} />
      ))}
      <KdvRows rows={r.kdv} dil={dil} />
      {r.docs.map((d) => (
        <Row small key={d.id} l={cevir(dil, 'iade.z.belgeSatiri', { no: iadeNo(d.no), fis: d.orderNo, tarih: d.originalDate })} r={`-${tlPlain(d.total)}`} />
      ))}
      <Row small l={cevir(dil, 'iade.z.not')} />
    </>
  );
}

/**
 * İade fişi (KP-17a): önceki günün fişinden yapılan iadenin belgesi; asıl fiş, satırlar, KDV dökümü, geri ödeme yolları,
 * yapan ve onaylayan, müşteri imzası. Mali değeri yoktur (mağazada eTIMS kredi notu KP-31'de). Tutarlar sunucunun DTO'su.
 * Aynı gün kalem iadesinin fişi (`KalemIadeFisiDTO`) aynı düzendedir: iade belgesi olmadığından iade numarası, asıl fişin
 * günü ve alıcı yazılmaz, neden kasiyerin yazdığıdır
 */
export function IadeFisi({ boot, belge }: { boot: BootstrapDTO; belge: IadeBelgesiDTO | KalemIadeFisiDTO }) {
  const b = belge;
  const kayit = 'no' in b ? b : null;
  const dil = fisDili(boot.profil);
  // İade belgesinin kendi işareti: belge eğitim gününde yazıldı (sunucuda `trainingDayNow`)
  const egitim = egitimGunu(boot, { kapali: true, trainingDay: b.training });
  // Kişiler: Türkçe fişte sağ sütunda, bugünkü gibi; öbür dilde etiketin yanında, uzun ad alt satıra kayar (sağ sütun
  // kırılmaz, etiketi harf harf bölüyor ve dar kâğıtta taşıyordu; teslim fişindeki kural)
  const kisi = (etiket: string, ad: string) => (dil === 'tr' ? <Row l={etiket} r={ad} /> : <Row l={ad ? `${etiket}: ${ad}` : etiket} />);
  const asilGun = kayit && `${kayit.originalDate} · Z ${kayit.originalZNo}`;
  return (
    <div className="rc">
      <Header boot={boot} title={cevir(dil, 'iade.fis.baslik')} />
      {egitim && <EgitimDamgasi dil={dil} />}
      <div className="rc-block">
        {kayit && <Row l={cevir(dil, 'iade.fis.no')} r={iadeNo(kayit.no)} />}
        <Row l={cevir(dil, 'iade.fis.tarih')} r={fisTarihi(boot, b.at)} />
        <Row l={cevir(dil, 'iade.fis.asil')} r={dil === 'tr' && asilGun ? `#${b.orderNo} · ${asilGun}` : `#${b.orderNo}`} />
        {dil !== 'tr' && asilGun && <Row small l={asilGun} />}
        {kayit ? <Row l={cevir(dil, 'iade.fis.neden')} r={cevir(dil, `iade.neden.${kayit.reason as 'kusurlu'}`)} /> : <Row l={`${cevir(dil, 'iade.fis.neden')}: ${b.reason}`} />}
        {kayit?.note && <Row small l={kayit.note} />}
        {b.training && <Row strong l={cevir(dil, 'iade.egitim')} />}
      </div>
      <Hr />
      {b.lines.map((l) => (
        <Fragment key={l.itemId}>
          <Row strong l={`${l.qty} x ${l.name}`} r={`-${tlPlain(l.amount)}`} />
          {!l.restock && <Row small l={`  ${cevir(dil, 'iade.fis.hasarli')}`} />}
        </Fragment>
      ))}
      <div className="rc-total">
        <span>{cevir(dil, 'iade.fis.toplam')}</span>
        <span className="rc-r">{tlFis(b.total)}</span>
      </div>
      {/* Döküm yokken ayıracı da yok: toplamın alt çizgisinin hemen altına ikinci çizgi düşerdi */}
      {kdvliFis(boot) && (
        <>
          <KdvRows rows={b.kdv} dil={dil} />
          <Hr />
        </>
      )}
      <div className="rc-caption">{cevir(dil, 'iade.fis.yol')}</div>
      {b.payments.map((p) => (
        <Fragment key={p.methodId}>
          <Row l={p.name} r={tlPlain(p.amount)} />
          {p.reference && <Row small l={`  ${p.reference}`} />}
        </Fragment>
      ))}
      <Hr />
      <div className="rc-block">
        {kisi(cevir(dil, 'iade.fis.kasiyer'), b.userName ?? '')}
        {b.approverName && kisi(cevir(dil, 'iade.fis.yetkili'), b.approverName)}
        {kayit && (kayit.buyerName || kayit.buyerPhone) && kisi(cevir(dil, 'iade.fis.alici'), [kayit.buyerName, kayit.buyerPhone].filter(Boolean).join(' · '))}
        <Row l={cevir(dil, 'iade.fis.imza')} />
        <div className="rc-sign" aria-hidden="true" />
      </div>
      {egitim && <EgitimDamgasi dil={dil} />}
      <div className="rc-foot">{cevir(dil, 'iade.fis.alt')}</div>
    </div>
  );
}

/**
 * Gün sonu teslim fişi (gün sonu akışının sonucu, yalnız teslim varken): kör kasiyerin de kanıtı. Tarih, Z, teslim eden,
 * kime, teslim edilen nakit ve kasada kalan; altında iki imza satırı. Mali değeri yoktur; fiş yazıcısına öteki fişler gibi
 * (`printNow`, yazıcının var olan ucu)
 */
export function TeslimReceipt({
  boot,
  date,
  zNo,
  closedAt,
  by,
  to,
  amount,
  keep,
  trainingDay,
}: {
  boot: BootstrapDTO;
  date: string;
  zNo: number;
  closedAt: number | null;
  by: string;
  to: string;
  amount: number;
  keep: number | null;
  /** Kapanan günün eğitim işareti (`egitimGunu`) */
  trainingDay?: boolean | null;
}) {
  const dil = fisDili(boot.profil);
  const egitim = egitimGunu(boot, { kapali: closedAt != null, trainingDay });
  // "Banka" kayıtta Türkçe; fişte ekrandaki gibi dilin karşılığı (Türkçede aynı ad)
  const kime = recipientShown(to, (k) => cevir(dil, k));
  return (
    <div className="rc">
      <Header boot={boot} title={cevir(dil, 'fis.teslim.baslik', { no: zNo })} />
      {egitim && <EgitimDamgasi dil={dil} />}
      <div className="rc-block">
        <Row l={cevir(dil, 'fis.isGunu')} r={date} />
        {closedAt && <Row l={cevir(dil, 'fis.teslim.gunSonu')} r={fisTarihi(boot, closedAt)} />}
        <Row l={cevir(dil, 'fis.yazdirma')} r={fisTarihi(boot, Date.now())} />
      </div>
      <Hr />
      {/* Türkçe fişte ad sağ sütunda (sabit dosya); öbür dilde etiketin yanında, uzun ad alt satıra kayar (sağ sütun kırılmaz,
          dar kâğıtta taşıyordu; e2e/fis.mjs) */}
      {dil === 'tr' ? (
        <>
          <Row l={cevir(dil, 'fis.teslim.eden')} r={by} />
          <Row l={cevir(dil, 'fis.teslim.kime')} r={kime} />
        </>
      ) : (
        <>
          <Row l={`${cevir(dil, 'fis.teslim.eden')}: ${by}`} />
          <Row l={`${cevir(dil, 'fis.teslim.kime')}: ${kime}`} />
        </>
      )}
      <div className="rc-total">
        <span>{cevir(dil, 'fis.teslim.nakit')}</span>
        <span className="rc-r">{tlFis(amount)}</span>
      </div>
      {keep != null && <Row l={cevir(dil, 'fis.teslim.kalan')} r={tlPlain(keep)} />}
      <Hr />
      <div className="rc-block">
        <Row l={cevir(dil, 'fis.teslim.edenImza')} />
        <div className="rc-sign" aria-hidden="true" />
        <Row l={cevir(dil, 'fis.teslim.alanImza')} />
        <div className="rc-sign" aria-hidden="true" />
      </div>
      {egitim && <EgitimDamgasi dil={dil} />}
      <div className="rc-foot">{cevir(dil, 'fis.teslim.alt')}</div>
    </div>
  );
}

/** Cihazda alınan banka gün sonunun kâğıdı (`POST /okc/eod/slip`): bankalar, işlem sayısı, toplam; varsa AsilPOS kıyası */
/**
 * Banka gün sonu kâğıdındaki kıyas bölümünün başlığı. 27 Kasım 2026'dan beri yeni adla; önceki kasalar eski adla basar
 * (`ESKI_BANKA_KIYAS_BASLIGI`). ladmin'in kâğıt okuyucusu ikisini de tanır (lafmaliyet#166, pavo-ocr.ts)
 */
export const BANKA_KIYAS_BASLIGI = 'PAVO - ASILPOS KARŞILAŞTIRMA';

export function BankEodReceipt({ boot, slip }: { boot: BootstrapDTO; slip: BankEodSlip }) {
  const diff = slip.grandTotalKurus != null && slip.dayCardKurus != null ? slip.grandTotalKurus - slip.dayCardKurus : null;
  return (
    <div className="rc">
      <Header boot={boot} title="BANKA GÜN SONU · PAVO" />
      <div className="rc-block">
        <Row l="Batch" r={slip.batchNo} />
        {slip.deviceDateTime && <Row l="Cihaz saati" r={slip.deviceDateTime} />}
        <Row l="Alınış" r={slip.trigger === 'otomatik' ? 'Gün kapanınca' : 'Elle'} />
        <Row l="Yazdırma" r={fmtDateTime(Date.now())} />
      </div>
      <Hr />
      <div className="rc-caption">Bankalar</div>
      {slip.acquirers.length ? (
        slip.acquirers.map((a, i) => <Row key={`${a.name}-${i}`} l={`${a.name}${a.count != null ? ` (${a.count})` : ''}`} r={a.totalKurus != null ? tlPlain(a.totalKurus) : '-'} />)
      ) : (
        <Row l="İşlem yok" />
      )}
      <div className="rc-total">
        <span>TOPLAM</span>
        <span className="rc-r">{slip.grandTotalKurus != null ? tlFis(slip.grandTotalKurus) : '-'}</span>
      </div>
      <Hr />
      {/* Kayıt için kıyas: Pavo'nun (bankanın) kart toplamı ile AsilPOS'ta kartla alınan; fark çıkmamalı. ladmin'in kâğıt
          okuyucusu banka satırlarını bu başlıkta bitirir; eski ve yeni adı ikisini de tanır (shared/eski-adlar.ts) */}
      <div className="rc-caption">{BANKA_KIYAS_BASLIGI}</div>
      <Row l="Pavo kart toplamı" r={slip.grandTotalKurus != null ? tlPlain(slip.grandTotalKurus) : '-'} />
      <Row l="AsilPOS kart toplamı" r={slip.dayCardKurus != null ? tlPlain(slip.dayCardKurus) : '-'} />
      {diff != null ? (
        <>
          <Row strong l="FARK" r={tlPlain(diff)} />
          <div className="rc-total">
            <span>{diff === 0 ? 'UYUMLU' : 'FARK VAR!'}</span>
            <span className="rc-r">{diff === 0 ? 'OK' : diff > 0 ? 'Pavo fazla' : 'Pavo eksik'}</span>
          </div>
        </>
      ) : (
        <Row strong l="Karşılaştırılamadı" />
      )}
      <Hr />
      <div className="rc-foot">Pavo cihazının banka gün sonu özetidir</div>
    </div>
  );
}

/**
 * Deneme fişi (Yönetim › Ayarlar ve yedek › Fiş yazıcısı): fişlerle aynı düzen. Kenardan kenara çizgi ve sağa yaslı
 * tutar kâğıdın iki yanının da basıldığını, uzun ad kesilmeden alta kaydığını gösterir
 */
export function TestReceipt({ boot, printer }: { boot: BootstrapDTO; printer: string | null }) {
  const dil = fisDili(boot.profil);
  // Bir güne ait değil: kasa şimdi eğitim gününde mi
  const egitim = egitimGunu(boot, { kapali: false });
  return (
    <div className="rc">
      <Header boot={boot} title={cevir(dil, 'fis.deneme.baslik')} />
      {egitim && <EgitimDamgasi dil={dil} />}
      <div className="rc-block">
        <Row l={cevir(dil, 'fis.tarih')} r={fisTarihi(boot, Date.now())} />
        {printer && <Row l={cevir(dil, 'fis.deneme.yazici', { ad: printer })} />}
      </div>
      <Hr />
      <div className="rc-items">
        <div className="rc-item">
          <span className="rc-qty">1x</span>
          <span className="rc-item-name">{cevir(dil, 'fis.deneme.urun')}</span>
          <span className="rc-r">{tlPlain(0)}</span>
        </div>
        <div className="rc-item">
          <span className="rc-qty">12x</span>
          <span className="rc-item-name">{cevir(dil, 'fis.deneme.uzunUrun')}</span>
          <span className="rc-r">{tlPlain(0)}</span>
          <span className="rc-item-sub">{cevir(dil, 'fis.deneme.secenek')}</span>
        </div>
      </div>
      <div className="rc-total">
        <span>{cevir(dil, 'fis.toplam')}</span>
        <span className="rc-r">{tlFis(0)}</span>
      </div>
      {egitim && <EgitimDamgasi dil={dil} />}
      <div className="rc-foot">
        <div className="rc-strong">{cevir(dil, 'fis.deneme.calisiyor')}</div>
        <div className="rc-foot-note">{cevir(dil, 'fis.deneme.genislik')}</div>
      </div>
    </div>
  );
}

/**
 * Açık hesap tahsilatının fişi (Müşteriler: tahsilattan sonra "Fiş yazdır"; kendiliğinden basılmaz): müşteriye ödediğini
 * gösteren kâğıt. İşletme başlığı, tahsilatın tarihi ve saati, müşteri, tahsil eden, alınan tutar ve ödeme türü, varsa
 * işlem kodu (KP-18; Türkiye'de sorulmaz, satır yok), kalan bakiye. Tutar, an ve bakiye sunucunun kaydından (tahsilattan
 * sonra yenilenen müşteri kartının ekstre satırı ve bakiyesi); burada hesap yok. Mali değeri yoktur (`fis.alt`). Metin
 * şubenin dilinde, para şubenin biçiminde. Var olan fişlerden bağımsız: onların düzeni ve sabit dosyaları değişmez
 */
export function TahsilatFisi({
  boot,
  musteri,
  tutar,
  odeme,
  kod,
  an,
  kalan,
  alan,
}: {
  boot: BootstrapDTO;
  musteri: string;
  /** Alınan tutar (alt birim, artı) */
  tutar: number;
  /** Ödeme türünün adı */
  odeme: string;
  /** İşlem kodu (yalnız kod soran türde) */
  kod?: string | null;
  /** Tahsilatın anı (ekstre satırının `createdAt`'i) */
  an: number;
  /** Tahsilattan sonraki bakiye (sunucunun müşteri kaydı) */
  kalan: number;
  /** Tahsil eden kullanıcı */
  alan?: string | null;
}) {
  const dil = fisDili(boot.profil);
  // Tahsilat açık günde alınır: kasa şimdi eğitim gününde mi (yalnız dili Türkçe olmayan fişte damga)
  const egitim = egitimGunu(boot, { kapali: false });
  return (
    <div className="rc">
      <Header boot={boot} title={cevir(dil, 'fis.tahsilat.baslik')} />
      {egitim && <EgitimDamgasi dil={dil} />}
      <div className="rc-block">
        <Row l={cevir(dil, 'fis.tarih')} r={fisTarihi(boot, an)} />
        <Row l={cevir(dil, 'fis.musteri', { ad: musteri })} />
        {alan && <Row l={cevir(dil, 'fis.tahsilat.alan', { ad: alan })} />}
      </div>
      <Hr />
      <div className="rc-total">
        <span>{cevir(dil, 'fis.alinan')}</span>
        <span className="rc-r">{tlFis(tutar)}</span>
      </div>
      <div className="rc-block">
        <Row l={odeme} r={tlPlain(tutar)} />
        <KodSatiri p={{ methodName: odeme, reference: kod ?? undefined }} dil={dil} />
      </div>
      <Hr />
      <Row strong l={cevir(dil, 'fis.tahsilat.kalan')} r={tlFis(kalan)} />
      {egitim && <EgitimDamgasi dil={dil} />}
      <div className="rc-foot">
        <div className="rc-strong">{cevir(dil, 'fis.alt')}</div>
      </div>
    </div>
  );
}

/** Hesap hareketi (GET /customers/:id `ledger` satırı): fişe giden alanlar */
export interface FisHareketi {
  id: string;
  kind: 'borc' | 'tahsilat' | 'duzeltme';
  /** Bakiyeye etkisi: borç artı, tahsilat eksi, düzeltme ikisi de olabilir */
  amount: number;
  note: string | null;
  createdAt: number;
  paymentId: string | null;
}

/** Hareketin türü (Müşteriler ekranındaki adlar) */
const HAREKET_TURU = { borc: 'musteri.hareket.borc', tahsilat: 'musteri.hareket.tahsilat', duzeltme: 'musteri.hareket.duzeltme' } as const;

/**
 * Müşterinin hesap hareketleri (Müşteriler › Hesap hareketleri › "Yazdır"): ekrandaki son hareketler ekrandaki sırayla
 * (en yeni önce; sunucu en çok 100 gönderir), başlıkta "Son N hareket"; her hareketin açıklaması (sunucunun kalıbı fişin
 * dilinde), tutarı bakiyeye etkisiyle (borç artı, tahsilat eksi), tarihi ve türü. İptal edilen tahsilat (KS33) "İptal
 * edildi" diye işaretlenir, ters kaydı (düzeltme) kendi satırında. En altta yazdırma anındaki bakiye (sunucunun müşteri
 * kaydı). Açılış ve kapanış bakiyesi ya da aralık yok: yeni bir para toplamı üretilmez, yalnız ekrandaki kayıt basılır.
 * Mali değeri yoktur
 */
export function HesapHareketleriFisi({ boot, musteri, hareketler, bakiye }: { boot: BootstrapDTO; musteri: string; hareketler: FisHareketi[]; bakiye: number }) {
  const dil = fisDili(boot.profil);
  // Bir güne ait değil (deneme fişi gibi): kasa şimdi eğitim gününde mi
  const egitim = egitimGunu(boot, { kapali: false });
  const tur = (h: FisHareketi) => cevir(dil, HAREKET_TURU[h.kind]);
  // İptal edilen tahsilat: aynı ödemenin ters kaydı (düzeltme) ekstrede (ekrandaki işaretle aynı kural)
  const iptalEdilen = new Set(hareketler.filter((h) => h.kind === 'duzeltme' && h.paymentId).map((h) => h.paymentId));
  return (
    <div className="rc">
      <Header boot={boot} title={cevir(dil, 'fis.hesap.baslik')} />
      {egitim && <EgitimDamgasi dil={dil} />}
      <div className="rc-block">
        <Row l={cevir(dil, 'fis.musteri', { ad: musteri })} />
        <Row l={cevir(dil, 'fis.yazdirma')} r={fisTarihi(boot, Date.now())} />
      </div>
      <Hr />
      <div className="rc-caption">{cevir(dil, hareketler.length === 1 ? 'fis.hesap.sonTek' : 'fis.hesap.son', { sayi: hareketler.length })}</div>
      {hareketler.map((h) => (
        <div key={h.id} className="rc-block">
          <Row l={h.note ? hareketNotu(h.note, dil, (k, d) => cevir(dil, k, d)) : tur(h)} r={`${h.amount < 0 ? '-' : '+'}${tlPlain(Math.abs(h.amount))}`} />
          <Row
            small
            l={[fisTarihi(boot, h.createdAt), h.note ? tur(h) : null, h.kind === 'tahsilat' && h.paymentId && iptalEdilen.has(h.paymentId) ? cevir(dil, 'tahsilatIptali.iptalEdildi') : null].filter(Boolean).join(' · ')}
          />
        </div>
      ))}
      <Hr />
      <div className="rc-total">
        <span>{cevir(dil, 'fis.hesap.bakiye')}</span>
        <span className="rc-r">{tlFis(bakiye)}</span>
      </div>
      {egitim && <EgitimDamgasi dil={dil} />}
      <div className="rc-foot">
        <div className="rc-strong">{cevir(dil, 'fis.alt')}</div>
      </div>
    </div>
  );
}
