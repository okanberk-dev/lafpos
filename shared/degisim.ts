import type { KdvRow } from './order-calc';

/**
 * Tek akışta değişim (mağaza; docs/kenya/iade-tasarim.md §9): sunucu ile ekranın paylaştığı saf hesap. Değişim bir iade ile
 * bir yeni satıştır. İadenin yeni satışı karşılayan kısmı (`gecen`) kasadan çıkmaz: iadenin ödeme türleriyle yeni satışa
 * yazılır, her tür gerçekte el değiştiren paraya iner. Kapı `PROFIL_EKLERI.magazaIade`; yazma server/services/degisim.ts
 */

/** Yeni satışa geçen ödemenin notu: değişim numarasıyla */
export const DEGISIM_NOTU = 'degisim:';

/** İade sonrası yeniden yazılan ödemenin notu, ardından iptal edilen asıl ödemenin kimliği (server/services/orders.ts `refundItems`) */
export const REFUND_REWRITE = 'İade sonrası: ';

interface NotluOdeme {
  id: string;
  note: string | null;
}

/**
 * Ödeme değişimde iadeden geçtiyse geçerken yazılan ödemenin kimliği (notu değişim numarasını taşır), geçmediyse null. Kalem
 * iadesinin yeniden yazdığı kalan, asıl ödemesine kadar izlenir (`odemeler`: satışın iptal edilenler dahil bütün ödemeleri)
 */
export function gecenAsli(odeme: NotluOdeme, odemeler: readonly NotluOdeme[]): string | null {
  let p: NotluOdeme | undefined = odeme;
  for (let i = 0; i <= odemeler.length && p?.note; i++) {
    if (p.note.startsWith(DEGISIM_NOTU)) return p.id;
    if (!p.note.startsWith(REFUND_REWRITE)) return null;
    const asil: string = p.note.slice(REFUND_REWRITE.length);
    p = odemeler.find((o) => o.id === asil);
  }
  return null;
}

/** Ödeme iadeden mi geçti */
export const degisimdenGecen = (odeme: NotluOdeme, odemeler: readonly NotluOdeme[]): boolean => gecenAsli(odeme, odemeler) !== null;

/** Değişim belgesinin numarası: X-000001 */
export const degisimNo = (no: number): string => `X-${String(no).padStart(6, '0')}`;

/** İadenin ödeme yolu: `left` o türle geri verilebilecek tutar; `reference` türün işlem kodu ayarı */
export interface DegisimYolu {
  methodId: string;
  name: string;
  kind: string;
  left: number;
  reference: 'istege' | 'zorunlu' | null;
}

export interface DegisimPlani {
  /** İadeden yeni satışa geçen */
  gecen: number;
  /** Yeni satış eksi iade: artı müşteri öder, eksi müşteriye geri verilir */
  fark: number;
  /** Tür başına: yeni satışa geçen ve gerçekten geri verilen (ikisi de sıfırsa satır yok) */
  yollar: (DegisimYolu & { gecen: number; geri: number })[];
  /** Yolların kalanı iadeyi karşılıyor mu */
  yeter: boolean;
}

/** İşlem kodu isteyen tür önce, nakit en sonda */
const sira = (y: DegisimYolu) => (y.kind === 'nakit' ? 2 : y.reference ? 0 : 1);

/**
 * İade ve yeni satış tutarından yolların dağılımı. Geçen kısım kod isteyen türden başlar, nakit en son geçer; geri verilen
 * kısım ters sırayla: para mümkünse nakit geri verilir, kart ve M-Pesa iptali gerekmez
 */
export function degisimPlani(yollar: readonly DegisimYolu[], iade: number, yeni: number): DegisimPlani {
  const gecenToplam = Math.min(iade, yeni);
  const sirali = yollar
    .map((y, i) => ({ y, i }))
    .sort((a, b) => sira(a.y) - sira(b.y) || a.i - b.i)
    .map(({ y }) => ({ ...y, gecen: 0, geri: 0 }));
  let gecen = gecenToplam;
  for (const y of sirali) {
    y.gecen = Math.min(gecen, Math.max(0, y.left));
    gecen -= y.gecen;
  }
  let geri = iade - gecenToplam;
  for (const y of [...sirali].reverse()) {
    y.geri = Math.min(geri, Math.max(0, y.left) - y.gecen);
    geri -= y.geri;
  }
  return { gecen: gecenToplam, fark: yeni - iade, yollar: sirali.filter((y) => y.gecen > 0 || y.geri > 0), yeter: gecen === 0 && geri === 0 };
}

/** Değişim fişinin satırı: tutar indirimler düşülmüş, vergi dahil pay */
export interface DegisimSatiri {
  name: string;
  qty: number;
  amount: number;
  kdvRate: number;
  taxCode?: string;
}

/** Değişim fişinin içeriği: değişim anında donar (`exchanges.receipt`), yeniden basım aynı fişi verir */
export interface DegisimFisi {
  no: number;
  at: number;
  /** Asıl fiş */
  orderId: string;
  orderNo: number;
  originalDate: string;
  /** Önceki günün fişinde iade belgesinin numarası; bugünün fişinde null */
  returnNo: number | null;
  reason: string;
  note: string | null;
  /** Yeni satış */
  saleId: string;
  saleNo: number;
  returnTotal: number;
  newTotal: number;
  carried: number;
  difference: number;
  returned: (DegisimSatiri & { restock: boolean })[];
  returnedKdv: KdvRow[];
  sold: DegisimSatiri[];
  soldKdv: KdvRow[];
  /** Yeni satışta yapılan indirim (satır tutarlarından düşülmüş; bilgi) */
  discount: number;
  /** İadeden yeni satışa geçen, tür başına */
  carriedBy: { name: string; amount: number }[];
  /** Farkın alındığı ödemeler */
  payments: { name: string; amount: number; given: number | null; change: number; reference: string | null }[];
  /** Müşteriye geri verilen, tür başına */
  refunds: { name: string; kind: string; amount: number; reference: string | null }[];
  training: boolean;
  userName: string | null;
  approverName: string | null;
}

export interface DegisimDTO extends DegisimFisi {
  id: string;
  /** Yeni satış sonradan iptal edildi: fişin içeriği aynı kalır, kâğıt iptali yazar ve iade kodu basmaz */
  iptal?: true;
  /** Yeni satışın fiş kodu (kod basan kasada) */
  fisKodu?: string;
}

/** Seçilen iade satırlarının ön izlemesi: hiçbir şey yazılmaz */
export interface DegisimOnizleme {
  returnTotal: number;
  ways: DegisimYolu[];
}
