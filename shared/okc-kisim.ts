/**
 * Yazarkasanın KDV kısımları (departman): cihazın bildirdiği oranı okuma, menünün oranlarının cihazda karşılığı ve
 * kasiyere giden ileti. Saf (sunucu, yönetim ekranı ve testler aynı kararı okur). Ayrıntı: docs/04-YAZARKASA.md §9.4.
 */

/** Türkiye'de geçerli KDV oranları; 8 ve 18 Temmuz 2023'e kadardı, kısmı güncellenmemiş cihazda kalmış olabilir */
export const KDV_ORANLARI = [0, 1, 8, 10, 18, 20] as const;
/** Eski oranlar (cihazın kısmı böyleyse servis güncellemeli) */
const ESKI = new Set([8, 18]);
/** Token'ın belgelediği ölçek: oran × 100 (2000 = %20) */
const YUZLUK = new Map([
  [100, 1],
  [800, 8],
  [1000, 10],
  [1800, 18],
  [2000, 20],
]);
/** Tahmin: bazı cihazlar oranı tam yüzde bildirebilir (20 ya da "20.00"); iki küme 0 dışında ayrık, karışmaz */
const TAM = new Set([1, 8, 10, 18, 20]);

/**
 * Cihazın bildirdiği `taxPercent`'ten KDV oranı. Token'ın biçimi oran × 100 (2000 = %20, 100 = %1); tam yüzde (20) ve
 * ondalıklı dizge ("20.00", "2000") da kabul edilir, çünkü geçerli oranlarda iki ölçek çakışmaz. Bilinmeyen ya da
 * belirsiz değerde `null`: o kısım hiçbir orana eşlenmez (yanlış KDV'yle mali fiş kesilmez)
 */
export function kisimOrani(taxPercent: unknown): number | null {
  let n: number;
  if (typeof taxPercent === 'number') n = taxPercent;
  else if (typeof taxPercent === 'string') {
    const t = taxPercent.trim().replace(',', '.');
    if (!/^\d+(\.\d+)?$/.test(t)) return null;
    n = Number(t);
  } else return null;
  if (!Number.isFinite(n) || n < 0) return null;
  if (n === 0) return 0;
  const yuzluk = YUZLUK.get(n);
  if (yuzluk != null) return yuzluk;
  return TAM.has(n) ? n : null;
}

export interface CihazKisimi {
  sectionNo: number;
  name: string;
  taxPercent: number;
  /** Token bulut: 0 kapalı kısım (kablolu yanıtta bu alan yok) */
  status?: number;
}

/** Oranı tutan ilk etkin kısım (yoksa null) */
export function kisimFor(sections: CihazKisimi[], rate: number): CihazKisimi | null {
  return sections.find((s) => s.status !== 0 && kisimOrani(s.taxPercent) === rate) ?? null;
}

/** "%20'li", "%10'lu", "%0'lı": sayının okunuşunun son sesine göre */
export function oranEki(rate: number): string {
  const n = Math.abs(Math.trunc(rate));
  const birler = ["'lı", "'li", "'li", "'lü", "'lü", "'li", "'lı", "'li", "'li", "'lu"];
  const onlar = ['', "'lu", "'li", "'lu", "'lı", "'li", "'lı", "'li", "'li", "'lı"];
  if (n === 0) return "'lı";
  if (n % 10) return birler[n % 10]!;
  if (n % 100) return onlar[(n / 10) % 10]!;
  return "'lü";
}

/** Kısmın kısa yazımı: "1 · GIDA %10"; oranı okunamayan kısımda cihazın değeri */
export function kisimYazisi(s: CihazKisimi): string {
  const rate = kisimOrani(s.taxPercent);
  const name = s.name?.trim() ? ` · ${s.name.trim()}` : '';
  const oran = rate == null ? ` (oran okunamadı: ${s.taxPercent})` : ` %${rate}${ESKI.has(rate) ? ' (eski oran)' : ''}`;
  return `${s.sectionNo}${name}${oran}${s.status === 0 ? ' (kapalı)' : ''}`;
}

/** Cihazdaki kısımların kısa listesi (en çok 6, gerisi sayı) */
export function kisimListesi(sections: CihazKisimi[]): string {
  if (!sections.length) return 'cihaz hiç kısım bildirmedi';
  const shown = sections.slice(0, 6).map(kisimYazisi).join(', ');
  return sections.length > 6 ? `${shown} ve ${sections.length - 6} kısım daha` : shown;
}

/**
 * Sepette eşlenmemiş oran kaldığında kasiyerin göreceği ileti (tutar ya da değer yok). `sections`: cihazın son okunan
 * kısımları; `null` okunamadı (`reason` nedeni). `device`: Token (gerçek cihaz) mı, eğitim cihazı mı
 */
export function kisimYokMesaji(rate: number, sections: CihazKisimi[] | null, opts: { device: 'token' | 'egitim'; reason?: string | null } = { device: 'token' }): string {
  if (opts.device === 'egitim') return `Eğitim cihazında %${rate} KDV kısmı eşlenmemiş (Yönetim › Yazarkasa POS › KDV oranı → cihazdaki kısım)`;
  if (!sections) {
    return `Cihazda %${rate} KDV'li kısım eşlenmemiş ve cihazın kısımları okunamadı${opts.reason ? ` (${opts.reason})` : ''}. Cihazı satış ekranına alıp Yönetim › Yazarkasa POS › Cihazdan yeniden oku'ya basın; %${rate} KDV'li kısım yoksa Token yetkili servisine tanımlatın.`;
  }
  return `Cihazda %${rate} KDV'li kısım yok. Cihazdaki kısımlar: ${kisimListesi(sections)}. %${rate}${oranEki(rate)} ürünü yazarkasadan geçirmek için Token yetkili servisine %${rate} KDV'li kısım tanımlatın; tanımlanınca kasa kendiliğinden eşler.`;
}

/** Pavo'nun kabul ettiği KDV grupları (`KDV10`, `KDV20`; docs/04-YAZARKASA.md §8.4: başka grup belgede yok) */
export const PAVO_KDV_ORANLARI = [10, 20] as const;

export type OranDurumu =
  /** Cihazda karşılığı var ve eşli */
  | 'tamam'
  /** Eşli değil ama cihazda oranı tutan kısım var: ilk satışta ya da "Cihazdan yeniden oku" ile eşlenir */
  | 'eslenecek'
  /** Cihazda oranı tutan kısım yok: satış gönderilmez */
  | 'cihazda_yok'
  /** Eşli kısım cihazda yok ya da oranı başka */
  | 'eslesmiyor'
  /** Eşli değil, cihazın kısımları bilinmiyor */
  | 'eslenmemis'
  /** Pavo bu KDV grubunu kabul etmiyor */
  | 'pavo_yok';

export interface OranSatiri {
  rate: number;
  /** Bu oranlı ürün sayısı ve ilk üçünün adı */
  products: number;
  sample: string[];
  /** Servis ücreti bu orandan gider */
  service: boolean;
  /** Eşli kısım no (Pavo'da yok) */
  section: number | null;
  sectionName: string | null;
  state: OranDurumu;
  /** Sorun varsa ne olduğu ve ne yapılacağı (bir iki cümle; tutar yok) */
  message: string | null;
}

export interface KisimRaporu {
  provider: string;
  /** Kısımlar nereden okundu: kablolu köprü, Token bulut; `null` okunmadı */
  source: 'kablo' | 'bulut' | null;
  readAt: number | null;
  /** Cihazın bildirdiği kısımlar (oran okunmuş); `null` bilinmiyor */
  sections: (CihazKisimi & { rate: number | null })[] | null;
  /** Menüde (ve servis ücretinde) kullanılan her oran */
  rates: OranSatiri[];
  /** Satışı düşürecek oranlar (yönetimin uyarısı, Genel bakış'ın dikkat listesi) */
  issues: OranSatiri[];
}

const SORUNLU: OranDurumu[] = ['cihazda_yok', 'eslesmiyor', 'eslenmemis', 'pavo_yok'];

/**
 * Menünün oranları cihazda karşılanıyor mu: yönetimin "KDV oranı → cihazdaki kısım" kartı ve Genel bakış'ın dikkat
 * listesi bunu gösterir (satıştan önce görülsün)
 */
export function kisimRaporu(i: {
  provider: string;
  sectionMap: Record<string, number>;
  sections: CihazKisimi[] | null;
  source: 'kablo' | 'bulut' | null;
  readAt: number | null;
  products: { name: string; kdvRate: number }[];
  /** Servis ücreti açıksa oranı */
  serviceRate: number | null;
}): KisimRaporu {
  const byRate = new Map<number, string[]>();
  for (const p of i.products) (byRate.get(p.kdvRate) ?? byRate.set(p.kdvRate, []).get(p.kdvRate)!).push(p.name);
  if (i.serviceRate != null && !byRate.has(i.serviceRate)) byRate.set(i.serviceRate, []);
  const pavo = i.provider === 'pavo';
  const token = i.provider === 'tokenkablo' || i.provider === 'tokenx';
  const sections = token ? i.sections : null;
  const rates: OranSatiri[] = [...byRate.entries()]
    .sort((a, b) => a[0] - b[0])
    .map(([rate, names]) => {
      const service = i.serviceRate === rate;
      const who = names.length
        ? `${names.length} ürün (${names.slice(0, 3).join(', ')}${names.length > 3 ? '…' : ''})${service ? ' ve servis ücreti' : ''}`
        : 'Servis ücreti';
      const row: OranSatiri = { rate, products: names.length, sample: names.slice(0, 3), service, section: null, sectionName: null, state: 'tamam', message: null };
      if (pavo) {
        if (!(PAVO_KDV_ORANLARI as readonly number[]).includes(rate)) {
          row.state = 'pavo_yok';
          row.message = `Pavo %${rate} KDV grubunu kabul etmiyor: ${who} cihaza gönderilemez. Bu kalemli hesabı AsilPOS’ta alıp fişi cihazdan elle kesin ya da ürünün KDV oranını düzeltin`;
        }
        return row;
      }
      const no = i.sectionMap[String(rate)];
      const mapped = no != null ? (sections?.find((s) => s.sectionNo === no) ?? null) : null;
      row.section = no ?? null;
      row.sectionName = mapped?.name ?? null;
      if (!sections) {
        if (no == null) {
          row.state = 'eslenmemis';
          row.message =
            i.provider === 'simulator'
              ? `%${rate} KDV eşlenmemiş: ${who} eğitim cihazına gönderilemez. Aşağıya kısım no yazın`
              : `%${rate} KDV eşlenmemiş ve cihazın kısımları okunmadı: ${who} yazarkasaya gönderilemeyebilir. Cihaz bağlıyken “Cihazdan yeniden oku”ya basın`;
        }
        return row;
      }
      const there = kisimFor(sections, rate);
      if (no != null && mapped && mapped.status !== 0 && kisimOrani(mapped.taxPercent) === rate) return row;
      if (no != null && there) {
        row.state = 'eslesmiyor';
        row.message = `%${rate} KDV, kısım ${no} ile eşli ama cihazda ${mapped ? `kısım ${kisimYazisi(mapped)}` : `kısım ${no} yok`}; cihazdaki %${rate} kısmı ${there.sectionNo}. “Cihazdan yeniden oku” eşlemeyi düzeltir`;
        return row;
      }
      if (no == null && there) {
        row.state = 'eslenecek';
        row.section = there.sectionNo;
        row.sectionName = there.name;
        row.message = `Cihazda %${rate} kısmı var (${kisimYazisi(there)}): ilk satışta ya da “Cihazdan yeniden oku” ile eşlenir`;
        return row;
      }
      row.state = 'cihazda_yok';
      row.message = `Cihazda %${rate} KDV'li kısım yok: ${who} yazarkasaya gönderilemez. Token yetkili servisine %${rate} KDV'li kısım tanımlatın; tanımlanınca kasa kendiliğinden eşler (o zamana dek bu hesapları AsilPOS’ta alıp fişi cihazdan elle kesin)`;
      return row;
    });
  return {
    provider: i.provider,
    source: sections ? i.source : null,
    readAt: sections ? i.readAt : null,
    sections: sections ? sections.map((s) => ({ ...s, rate: kisimOrani(s.taxPercent) })) : null,
    rates,
    issues: rates.filter((r) => SORUNLU.includes(r.state)),
  };
}

/**
 * Ürün formunun uyarısı: bu oran bugünkü yazarkasada satılabilir mi (rapordan). `null` sorun yok ya da bilinmiyor
 */
export function oranUyarisi(rate: number, rapor: KisimRaporu | null | undefined): string | null {
  if (!rapor) return null;
  if (rapor.provider === 'pavo') {
    return (PAVO_KDV_ORANLARI as readonly number[]).includes(rate) ? null : `Pavo %${rate} KDV grubunu kabul etmiyor: bu ürünlü hesap yazarkasaya gönderilemez`;
  }
  if (ESKI.has(rate)) return `%${rate} eski KDV oranı (Temmuz 2023'ten beri %${rate === 8 ? 10 : 20}); yazarkasada bu oranlı kısım olmamalı`;
  if (rapor.provider !== 'tokenkablo' && rapor.provider !== 'tokenx') return null;
  if (!rapor.sections) return null;
  if (kisimFor(rapor.sections, rate)) return null;
  return `Cihazda %${rate} KDV'li kısım yok: bu ürünlü hesap yazarkasaya gönderilemez (Yönetim › Yazarkasa POS)`;
}
