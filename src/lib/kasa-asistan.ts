/**
 * Kasa içi asistanın araçlarını kasada çalıştırır (KEL-4; docs/ASISTAN-SES.md "Kasa içi asistan"). Her araç kasanın kendi
 * uçlarını oturumdaki kişinin yetkisiyle çağırır; sunucu her uçta yetkiyi, günü ve tutarı kendisi denetler. Para hesabı
 * yoktur: tutar, para üstü ve kalan sunucunun yanıtından okunur.
 *
 * Kurallar:
 * - Ad, boy, seçenek ya da ödeme türü tek kayda oturmazsa HİÇBİR istek gitmez; ajana adaylar döner.
 * - Satış tezgâh satışıdır ve kalemler ödeme alınınca bara gider (kasadaki "Öde" gibi, `hold`): ödeme alınmazsa bara bir
 *   şey düşmez, adisyon açık kalır.
 * - Ödeme ödeme penceresinin yolundan geçer: yazarkasaya giden ödeme cihaza gönderilir (`deviceRoute`), penceredeki onay
 *   (telefondan yemek kartı, cihazsız kart) aynı metinle sorulur (`payConfirmFor`), yetkili PIN'i gerekirse sorulur.
 *   Bölünmüş, kısmen ödenmiş, online ya da platform siparişi ve açık hesap asistanla ödenmez: kart adisyonu açtırır.
 *
 * Yan etkiler `AsistanOrtami` ile içeri verilir (testler sahtesini verir); bu dosya DOM'a dokunmaz.
 */
import { ASISTAN_DISI_TURLER, adaGore, type Adli, anahtar, boyOku, type KalemIstegi, KASA_EKRANLARI, type KasaEkrani, kalemleriOku, kisaMetin, odemeTuruBul, verilenOku } from '@shared/kasa-asistan';
import { tl } from '@shared/money';
import { deviceRoute, offDeviceLabel } from '@shared/odeme-fisi';
import { type PayConfirm, payConfirmFor } from '@shared/odeme-onay';
import type { Permission } from '@shared/permissions';
import type { BootstrapDTO, OrderDTO, OrderItemDTO, PaymentMethodDTO, ProductDTO, Size } from '@shared/types';
import { type AvailabilityResultDTO, availabilityNotice } from '@shared/tukendi';
import { satistaGorunur } from '@shared/urun-kaynagi';
import { tokenOperatorFor } from '@shared/yemek-karti';
import { defaultPicks, missingChoice, pendingProblem, pickSingle, productGroups, sendableOptions } from './boot';
import { productTap } from '../pages/order/productTap';

export interface OdemeYaniti {
  order: OrderDTO;
  closed: boolean;
  change: number;
  amount: number;
  payment?: { id: string; methodName: string; amount: number; tip: number };
}

/** Asistanın kasadaki yan etkileri: bileşen gerçeklerini verir, testler sahtesini */
export interface AsistanOrtami {
  /** Güncel açılış verisi (ürünler, tükenenler, ödeme türleri, masalar) */
  boot: () => BootstrapDTO;
  can: (p: Permission) => boolean;
  get: <T>(yol: string) => Promise<T>;
  post: <T>(yol: string, govde?: unknown) => Promise<T>;
  /** Sunucu yetkili onayı isterse PIN'i sorup yeniden dener (`withApproval`); vazgeçilirse null */
  yetkiliyle: <T>(fn: (approverPin?: string) => Promise<T>) => Promise<T | null>;
  /** Ödeme penceresinin onayı (aynı metin); onaylanırsa true */
  sor: (ask: PayConfirm) => Promise<boolean>;
  /** Tezgâh satışı (bu sekmenin boş taslağı varsa sunucu onu kullanır; `openCounterSale`) */
  tezgahAc: () => Promise<OrderDTO>;
  /** AsilPOS'ta alınan ödemenin müşteri ve işyeri nüshası (`printAfterPayment`) */
  yazdir: (order: OrderDTO, payment: NonNullable<OdemeYaniti['payment']>) => void;
  /** Cihaz ödemesinin nüshası bu ekranda mı basılır (`deviceCopyHere`) */
  nushaBurada: () => boolean;
  /** Ekran açar (yalnız kasanın kendi yolları) */
  ac: (yol: string) => void;
  /** Açılış verisini ve adisyonları yeniden okutur */
  tazele: () => void;
  istekKimligi: () => string;
  hataMetni: (e: unknown) => string;
  hataKodu: (e: unknown) => string | null;
  simdi: () => number;
}

/** Ekranda araç sonucunun kartı (ajanın yanıtından ayrı: kişi ne olduğunu kendi gözüyle görür) */
export interface SonucKarti {
  ton: 'ok' | 'bekliyor' | 'uyari';
  baslik: string;
  satirlar: string[];
  /** Kartın düğmesi: adisyonu açar; `odeme`: ödeme alınamadı, ödeme adisyondan alınır (adı: `asistan.adisyonuAc`, `asistan.odemeEkrani`) */
  ac?: { yol: string; tur: 'adisyon' | 'odeme' };
}

export interface AracCalismasi {
  /** Ajana dönen JSON (ElevenLabs `client_tool_result`); tutarlar okunur metin */
  ajana: Record<string, unknown>;
  kart?: SonucKarti;
}

const red = (hata: string, ek: Record<string, unknown> = {}): AracCalismasi => ({ ajana: { tamam: false, hata, ...ek } });
const aday = (hata: string, adaylar: string[]): AracCalismasi => red(hata, adaylar.length ? { adaylar } : {});

/** Satışta görünen ürün (gizli, sitede kaldırılmış ve servis ücreti dışı); adları: kasadaki ad, kısa ad, POS adı */
function urunler(boot: BootstrapDTO): (ProductDTO & Adli)[] {
  return boot.products.filter((p) => satistaGorunur(p) && !p.isService).map((p) => ({ ...p, adlar: [p.name, p.shortName ?? '', p.posName ?? ''].filter((a) => a.trim()) }));
}

const boyAdi = (boot: BootstrapDTO, size: Size) => (size === 'TEK' ? '' : boot.settings.sizeLabels[size]);
const satirAdi = (boot: BootstrapDTO, ad: string, size: Size, secenek: string) => [ad, boyAdi(boot, size) && `(${boyAdi(boot, size)})`, secenek && `· ${secenek}`].filter(Boolean).join(' ');

/** Kasaya giden satır (`POST /orders/:id/items`'in kalemi) ve ekrandaki adı */
export interface CozulenKalem {
  productId: string;
  size: Size;
  qty: number;
  options: { itemId: string; qty: number }[];
  note: string | null;
  ad: string;
}

/**
 * Ajanın satırı → kasanın kalemi. Kasadaki dokunuşun kuralı (`productTap`): iki boylu ürün boy söylenmezse Orta; fiyatı
 * girilen ürün (fiyatı sıfır) ekrandan satılır. Seçenekler ürünün açık gruplarında aranır; isteğe bağlı tek seçimlik
 * grubun varsayılanı (Normal süt) kendiliğinden gelir; zorunlu grupta seçim yoksa sorulur (kasada da pencere açılır)
 */
export function kalemiCoz(boot: BootstrapDTO, k: KalemIstegi): { kalem: CozulenKalem } | { hata: string; adaylar: string[] } {
  const liste = urunler(boot);
  const bul = adaGore(liste, k.urun);
  if (!bul.tek) return { hata: bul.adaylar.length ? `"${k.urun}" birden çok ürüne uyuyor` : `"${k.urun}" menüde yok`, adaylar: bul.adaylar };
  const p = bul.tek;
  if (!p.active) return { hata: `${p.name} tükendi`, adaylar: [] };
  const tap = productTap(boot, p);
  if (!tap.twoSizes && p.price <= 0) return { hata: `${p.name}: fiyatı ekrandan girilir`, adaylar: [] };
  let size: Size = tap.size;
  if (k.boy) {
    if (!tap.twoSizes) {
      // Tek boylu üründe "büyük" söylendiyse sessizce tek boy satılmaz: kişi bilsin
      if (boyOku(k.boy, boot.settings.sizeLabels) === 'L') return { hata: `${p.name} tek boy`, adaylar: [] };
    } else {
      const b = boyOku(k.boy, boot.settings.sizeLabels);
      if (!b) return { hata: `${p.name}: "${k.boy}" boyu anlaşılmadı`, adaylar: [boot.settings.sizeLabels.M, boot.settings.sizeLabels.L] };
      size = b;
    }
  }
  const gruplar = productGroups(boot, p);
  let picks = defaultPicks(gruplar);
  for (const s of k.secenekler) {
    const secenekler = gruplar.flatMap((g) => g.items.map((i) => ({ id: i.id, adlar: [i.name, `${g.name} ${i.name}`], g, i })));
    const r = adaGore(secenekler, s);
    if (!r.tek) return { hata: r.adaylar.length ? `${p.name}: "${s}" birden çok seçeneğe uyuyor` : `${p.name} için "${s}" seçeneği yok`, adaylar: r.adaylar.length ? r.adaylar : secenekler.filter((x) => !x.i.soldOut).map((x) => x.i.name).slice(0, 6) };
    const { g, i } = r.tek;
    if (i.soldOut) return { hata: `${i.name} tükendi`, adaylar: g.items.filter((x) => !x.soldOut && x.id !== i.id).map((x) => x.name).slice(0, 6) };
    if (g.kind === 'single') picks = pickSingle(g, picks, i.id);
    else if (g.kind === 'counter') picks = { ...picks, [i.id]: Math.min((picks[i.id] ?? 0) + 1, i.maxQty || 9, 9) };
    else {
      const secili = g.items.filter((x) => (picks[x.id] ?? 0) > 0).length;
      if (!picks[i.id] && g.maxSelect > 0 && secili >= g.maxSelect) return { hata: `${p.name}: ${g.name} için en çok ${g.maxSelect} seçim`, adaylar: [] };
      picks = { ...picks, [i.id]: 1 };
    }
  }
  const eksik = missingChoice(gruplar, picks);
  if (eksik) return { hata: `${p.name}: ${eksik.name} seçilmeli`, adaylar: eksik.items.filter((i) => !i.soldOut).map((i) => i.name).slice(0, 6) };
  const options = Object.entries(picks)
    .filter(([, q]) => q > 0)
    .map(([itemId, qty]) => ({ itemId, qty }));
  const sorun = pendingProblem(boot, p, options);
  if (sorun) return { hata: `${p.name}: ${sorun}`, adaylar: [] };
  const gonderilen = sendableOptions(boot, p.id, options);
  // Ekrandaki ad: seçilen (varsayılan olmayan) seçenekler
  const varsayilan = new Set(Object.keys(defaultPicks(gruplar)));
  const secenekMetni = gonderilen
    .filter((o) => !varsayilan.has(o.itemId))
    .map((o) => {
      const ad = gruplar.flatMap((g) => g.items).find((i) => i.id === o.itemId)?.name ?? '';
      return o.qty > 1 ? `${o.qty}× ${ad}` : ad;
    })
    .join(', ');
  return { kalem: { productId: p.id, size, qty: k.adet, options: gonderilen, note: k.not, ad: satirAdi(boot, p.name, size, secenekMetni) } };
}

/** Bütün satırlar çözülmeden hiçbir istek gitmez: ilk sorunlu satırın hatası ve adayları */
function kalemleriCoz(boot: BootstrapDTO, v: unknown): { kalemler: CozulenKalem[] } | AracCalismasi {
  const ok = kalemleriOku(v);
  if ('hata' in ok) return red(ok.hata);
  const out: CozulenKalem[] = [];
  for (const k of ok.kalemler) {
    const r = kalemiCoz(boot, k);
    if ('hata' in r) return aday(r.hata, r.adaylar);
    out.push(r.kalem);
  }
  return { kalemler: out };
}

const kalemGovdesi = (kalemler: CozulenKalem[]) => kalemler.map(({ productId, size, qty, options, note }) => ({ productId, size, qty, ...(options.length ? { options } : {}), ...(note ? { note } : {}) }));
const satirMetni = (k: CozulenKalem) => `${k.qty}× ${k.ad}`;

/** Ödeme türü sözü → kasanın türü (asistanla alınabilenler) */
function odemeTuru(boot: BootstrapDTO, soz: unknown): { tur: PaymentMethodDTO } | AracCalismasi {
  const s = kisaMetin(soz, 40);
  if (!s) return red('Ödeme türü söylenmedi: kişiye sor');
  const r = odemeTuruBul(s, boot.paymentMethods);
  if (r.tek) return { tur: boot.paymentMethods.find((m) => m.id === r.tek!.id)! };
  if (r.neden) return red(r.neden);
  return aday(`"${s}" ödeme türü anlaşılmadı`, r.adaylar);
}

// ─── Adisyon bulma ───────────────────────────────────────────────────────────

const TUR_ADI: Record<OrderDTO['type'], string> = { masa: 'Masa', tezgah: 'Tezgâh', gelal: 'Gel-al', paket: 'Paket', online: 'Online' };
export const adisyonAdi = (o: Pick<OrderDTO, 'no' | 'type' | 'tableName'>) => `#${o.no} ${o.tableName ?? TUR_ADI[o.type]}`;

/**
 * "Masa 5", "5", "B3" → masa; "#12", "12 numara", "adisyon 12" → adisyon numarası. Yalnız rakamsa önce o adlı masa,
 * yoksa adisyon numarası
 */
export function adisyonHedefi(boot: BootstrapDTO, soz: string): { masa: BootstrapDTO['tables'][number] } | { no: number } | { hata: string; adaylar: string[] } {
  const s = kisaMetin(soz, 40);
  const k = anahtar(s);
  if (!k) return { hata: 'Masa ya da adisyon söylenmedi', adaylar: [] };
  const masalar = boot.tables.map((t) => ({ ...t, adlar: [t.name, `masa ${t.name}`, `oda ${t.name}`] }));
  const n = /^(?:(adisyon|fis|siparis|no|numara)\s+)?(\d{1,6})(?:\s+(numara|numarali|nolu|no))?$/.exec(k);
  if (n) {
    const acikca = s.trim().startsWith('#') || !!n[1] || !!n[3];
    const masa = acikca ? undefined : masalar.find((t) => anahtar(t.name) === k);
    return masa ? { masa } : { no: Number(n[2]) };
  }
  const r = adaGore(masalar, s);
  if (r.tek) return { masa: r.tek };
  return { hata: r.adaylar.length ? `"${s}" birden çok masaya uyuyor` : `"${s}" adında masa yok`, adaylar: r.adaylar };
}

async function acikAdisyonlar(o: AsistanOrtami): Promise<OrderDTO[]> {
  return o.get<OrderDTO[]>('/orders?status=acik&limit=200');
}

/** Söylenen masanın ya da numaranın açık adisyonu; masada açık adisyon yoksa `bos` */
async function adisyonBul(o: AsistanOrtami, soz: unknown): Promise<{ adisyon: OrderDTO } | { bos: BootstrapDTO['tables'][number] } | AracCalismasi> {
  const h = adisyonHedefi(o.boot(), kisaMetin(soz, 40));
  if ('hata' in h) return aday(h.hata, h.adaylar);
  const acik = await acikAdisyonlar(o);
  if ('no' in h) {
    const a = acik.find((x) => x.no === h.no);
    return a ? { adisyon: a } : red(`#${h.no} numaralı açık adisyon yok`);
  }
  const masada = acik.filter((x) => x.tableId === h.masa.id);
  if (masada.length === 1) return { adisyon: masada[0]! };
  if (masada.length > 1) return aday(`${h.masa.name}'da ${masada.length} açık adisyon var`, masada.map((x) => `#${x.no}`));
  return { bos: h.masa };
}

// ─── Ödeme ───────────────────────────────────────────────────────────────────

type Odeme = { durum: 'kapandi' | 'acik' | 'yazarkasada'; tutar: number; paraUstu: number | null } | { durum: 'vazgecildi' } | { durum: 'ekrandan'; neden: string } | { durum: 'hata'; neden: string };

/**
 * Adisyonun kalanını ödeme penceresinin kuralıyla alır. Yalnız hiç ödeme alınmamış, bölünmemiş, kasada açılmış adisyon:
 * başkası ödeme ekranından (`ekrandan`)
 */
export async function odemeAl(o: AsistanOrtami, order: OrderDTO, method: PaymentMethodDTO, verilen: number | null): Promise<Odeme> {
  const boot = o.boot();
  if (order.status !== 'acik') return { durum: 'hata', neden: `${adisyonAdi(order)} açık değil` };
  if (order.extPaid || order.type === 'online' || order.platform) return { durum: 'ekrandan', neden: 'Online ya da platform siparişi asistanla tahsil edilmez' };
  if (ASISTAN_DISI_TURLER.includes(method.kind)) return { durum: 'ekrandan', neden: `${method.name} ödeme ekranından alınır` };
  if (order.split && order.split.shares.length > 0) return { durum: 'ekrandan', neden: 'Hesap bölünmüş: ödeme ekranından alın' };
  if (order.paid > 0) return { durum: 'ekrandan', neden: 'Adisyonda alınmış ödeme var: kalanı ödeme ekranından alın' };
  if (order.room) return { durum: 'ekrandan', neden: 'Oda sayacı olan adisyon ödeme ekranından kapanır' };
  const kalan = order.total - order.paid;
  if (kalan <= 0) return { durum: 'hata', neden: 'Ödenecek tutar yok' };
  const given = method.kind === 'nakit' ? verilen : null;
  if (given != null && given < kalan) return { durum: 'hata', neden: `Verilen ${tl(given)} hesaptan (${tl(kalan)}) az` };
  const okc = boot.integrations.okc;
  const route = deviceRoute({
    provider: okc.provider,
    mode: okc.mode,
    auto: !!okc.auto,
    canSend: o.can('odeme.al'),
    methodKind: method.kind,
    tip: 0,
    payMode: 'tutar',
    splitActive: false,
    amount: kalan,
    remaining: kalan,
    pickedCount: 0,
    amountPaidHere: false,
    nothingPaid: true,
    mealOnDevice: method.kind === 'yemek' && okc.mealMethods ? okc.mealMethods.includes(method.id) : undefined,
    mealExternal: method.kind === 'yemek' && method.collectVia === 'harici',
  });
  if (route.block) return { durum: 'ekrandan', neden: route.reason ?? 'Ödeme ekranından alın' };
  // Token kablolu'da şirketi bilinmeyen POS yemek kartı: pencere uyarı gösterir; asistan ekranı açar
  if (okc.provider === 'tokenkablo' && route.send && method.kind === 'yemek' && method.collectVia !== 'harici' && tokenOperatorFor(method.id, method.channel, {}) == null)
    return { durum: 'ekrandan', neden: `${method.name} ödeme ekranından alınır` };
  const off = offDeviceLabel(route, method, kalan);
  const ask = payConfirmFor({ method, amount: kalan, tip: 0, withoutDevice: false, offDeviceConfirm: !!off?.confirm, toDevice: route.send });
  if (ask && !(await o.sor(ask))) return { durum: 'vazgecildi' };
  if (route.send) {
    try {
      await o.post(`/okc/orders/${order.id}/send`, { items: null, storeCopy: o.nushaBurada(), ...(method.kind === 'nakit' || method.kind === 'kart' || method.kind === 'yemek' ? { odeme: method.kind, methodId: method.id } : {}) });
    } catch (e) {
      const kod = o.hataKodu(e);
      // Zaten cihazda bekliyor ya da yanıtı alınamadı: sepet cihazda, sonuç cihazdan gelir (ödeme penceresiyle aynı)
      if (kod !== 'okc_pending' && kod !== 'okc_unknown') return { durum: 'hata', neden: o.hataMetni(e) };
    }
    return { durum: 'yazarkasada', tutar: kalan, paraUstu: null };
  }
  const requestId = o.istekKimligi();
  let res: OdemeYaniti | null;
  try {
    res = await o.yetkiliyle((pin) => o.post<OdemeYaniti>(`/orders/${order.id}/payments`, { methodId: method.id, amount: kalan, tip: 0, given, items: null, requestId, approverPin: pin }));
  } catch (e) {
    return { durum: 'hata', neden: o.hataMetni(e) };
  }
  if (!res) return { durum: 'vazgecildi' };
  if (res.payment) o.yazdir(res.order, res.payment);
  return { durum: res.closed ? 'kapandi' : 'acik', tutar: res.amount, paraUstu: method.kind === 'nakit' && given != null ? res.change : null };
}

function odemeSonucu(order: OrderDTO, method: PaymentMethodDTO, r: Odeme, satirlar: string[], acikNeden: string): AracCalismasi {
  const yol = `/adisyon/${order.id}`;
  const ad = adisyonAdi(order);
  if (r.durum === 'kapandi' || r.durum === 'acik' || r.durum === 'yazarkasada') {
    const tutar = tl(r.tutar);
    const ustu = r.paraUstu != null ? tl(r.paraUstu) : null;
    const durum = r.durum === 'yazarkasada' ? 'yazarkasaya gönderildi: müşteri cihazda ödeyince kapanır' : r.durum === 'kapandi' ? 'ödendi, adisyon kapandı' : 'ödeme alındı, adisyon açık';
    return {
      ajana: { tamam: true, adisyon: ad, kalemler: satirlar, tutar, odemeTuru: method.name, durum, ...(ustu ? { paraUstu: ustu } : {}) },
      kart: {
        ton: r.durum === 'yazarkasada' ? 'bekliyor' : 'ok',
        baslik: `${ad} · ${tutar} · ${method.name}`,
        satirlar: [...satirlar, r.durum === 'yazarkasada' ? 'Yazarkasada: müşteri cihazda ödeyince kapanır' : r.durum === 'kapandi' ? 'Ödendi, kapandı' : 'Ödeme alındı', ...(ustu ? [`Para üstü ${ustu}`] : [])],
        ac: { yol, tur: 'adisyon' },
      },
    };
  }
  const neden = 'neden' in r ? r.neden : 'Ödeme alınmadı (vazgeçildi)';
  return {
    ajana: { tamam: false, hata: `${neden}. ${acikNeden}`, adisyon: ad, kalemler: satirlar },
    kart: { ton: 'uyari', baslik: `${ad}: ödeme alınmadı`, satirlar: [...satirlar, neden, acikNeden], ac: { yol, tur: 'odeme' } },
  };
}

// ─── Araçlar ─────────────────────────────────────────────────────────────────

type Arac = (o: AsistanOrtami, p: Record<string, unknown>) => Promise<AracCalismasi>;

const urunAra: Arac = async (o, p) => {
  const boot = o.boot();
  const sorgu = kisaMetin(p.sorgu);
  if (!sorgu) return red('Aranacak ad söylenmedi');
  const k = anahtar(sorgu).split(' ');
  const liste = urunler(boot).filter((x) => x.adlar.some((a) => k.every((s) => ` ${anahtar(a)}`.includes(` ${s}`))));
  const bulunan = (liste.length ? liste : urunler(boot).filter((x) => x.adlar.some((a) => anahtar(a).includes(anahtar(sorgu))))).slice(0, 8);
  if (!bulunan.length) return red(`"${sorgu}" menüde yok`);
  return {
    ajana: {
      tamam: true,
      urunler: bulunan.map((x) => ({
        ad: x.name,
        fiyat: tl(x.price),
        ...(x.priceL != null ? { boylar: { [boot.settings.sizeLabels.M]: tl(x.price), [boot.settings.sizeLabels.L]: tl(x.priceL) } } : {}),
        satista: x.active,
        ...(productGroups(boot, x).length
          ? { secenekler: productGroups(boot, x).map((g) => ({ grup: g.name, zorunlu: g.required, secenekler: g.items.map((i) => `${i.name}${i.price ? ` (+${tl(i.price)})` : ''}${i.soldOut ? ' (tükendi)' : ''}`) })) }
          : {}),
      })),
    },
  };
};

const acikListesi: Arac = async (o) => {
  const acik = await acikAdisyonlar(o);
  const simdi = o.simdi();
  return {
    ajana: {
      tamam: true,
      sayi: acik.length,
      adisyonlar: acik.slice(0, 30).map((x) => ({ adisyon: adisyonAdi(x), tutar: tl(x.total), kalan: tl(x.total - x.paid), dakika: Math.max(0, Math.round((simdi - x.openedAt) / 60_000)), kalem: x.items.filter((i) => !i.voided).length })),
    },
  };
};

const kalemOzeti = (i: OrderItemDTO, boot: BootstrapDTO) => `${i.qty}× ${satirAdi(boot, i.name, i.size, i.optionsText)}${i.voided ? ' (iptal)' : i.complimentary ? ' (ikram)' : i.held ? ' (ödeme bekliyor)' : ''}`;

const adisyonDetay: Arac = async (o, p) => {
  const b = await adisyonBul(o, p.adisyon);
  if ('ajana' in b) return b;
  if ('bos' in b) return red(`${b.bos.name}'da açık adisyon yok`);
  const a = await o.get<OrderDTO>(`/orders/${b.adisyon.id}`);
  const boot = o.boot();
  return { ajana: { tamam: true, adisyon: adisyonAdi(a), kalemler: a.items.map((i) => kalemOzeti(i, boot)).slice(0, 40), tutar: tl(a.total), odenen: tl(a.paid), kalan: tl(a.total - a.paid) } };
};

const odemeTurleri: Arac = async (o) => {
  const boot = o.boot();
  return { ajana: { tamam: true, turler: boot.paymentMethods.filter((m) => !ASISTAN_DISI_TURLER.includes(m.kind)).map((m) => m.name) } };
};

const gunOzeti: Arac = async (o) => {
  if (!o.can('rapor.gor')) return red('Bu kişinin rapor görme yetkisi yok');
  const [ozet, urun] = await Promise.all([
    o.get<{ netSales: number; receipts: number; avgCheck: number; payments: { name: string; amount: number; count: number }[] }>('/reports/summary'),
    o.get<{ products: { name: string; size: string; qty: number; revenue: number }[] }>('/reports/products'),
  ]);
  const acik = await acikAdisyonlar(o);
  // Maliyet ve kâr alanları hiç okunmaz: yalnız ad, adet ve ciro (rapor.maliyet olsa da bu kanaldan gitmez)
  return {
    ajana: {
      tamam: true,
      ciro: tl(ozet.netSales),
      fisSayisi: ozet.receipts,
      ortalamaFis: tl(ozet.avgCheck),
      odemeler: ozet.payments.slice(0, 8).map((x) => ({ tur: x.name, tutar: tl(x.amount), adet: x.count })),
      enCokSatanlar: urun.products.slice(0, 5).map((x) => ({ urun: [x.name, x.size].filter(Boolean).join(' '), adet: x.qty, ciro: tl(x.revenue) })),
      acikAdisyon: acik.length,
      acikTutar: tl(acik.reduce((a, x) => a + x.total - x.paid, 0)),
    },
  };
};

const satisYap: Arac = async (o, p) => {
  const boot = o.boot();
  if (!o.can('siparis.al')) return red('Bu kişinin satış yetkisi yok');
  // Önce her şey çözülür: ödeme türü, sonra satırlar. Tutmayan bir şey varsa hiçbir istek gitmez
  const t = odemeTuru(boot, p.odeme_turu);
  if ('ajana' in t) return t;
  if (ASISTAN_DISI_TURLER.includes(t.tur.kind)) return red(`${t.tur.name} asistanla alınmaz; ödeme ekranından alın`);
  const verilen = verilenOku(p.verilen);
  const k = kalemleriCoz(boot, p.kalemler);
  if ('ajana' in k) return k;
  let order: OrderDTO;
  try {
    order = await o.tezgahAc();
    order = await o.yetkiliyle((pin) => o.post<OrderDTO>(`/orders/${order.id}/items`, { items: kalemGovdesi(k.kalemler), hold: true, clientBatchId: o.istekKimligi(), approverPin: pin })) ?? order;
  } catch (e) {
    return red(o.hataMetni(e));
  }
  const satirlar = k.kalemler.map(satirMetni);
  if (!order.items.some((i) => !i.voided)) return red('Kalemler eklenemedi');
  const r = await odemeAl(o, order, t.tur, verilen);
  o.tazele();
  return odemeSonucu(order, t.tur, r, satirlar, 'Satış açık kaldı, kalemler ödeme alınınca bara gider');
};

const adisyonaEkle: Arac = async (o, p) => {
  const boot = o.boot();
  if (!o.can('siparis.al')) return red('Bu kişinin sipariş alma yetkisi yok');
  const k = kalemleriCoz(boot, p.kalemler);
  if ('ajana' in k) return k;
  const b = await adisyonBul(o, p.adisyon);
  if ('ajana' in b) return b;
  let order: OrderDTO;
  try {
    if ('bos' in b) {
      if (b.bos.kind !== 'masa') return red(`${b.bos.name}'da açık adisyon yok; oda ekrandan açılır`);
      order = await o.post<OrderDTO>('/orders', { type: 'masa', tableId: b.bos.id });
    } else order = b.adisyon;
    if (order.extPaid || order.type === 'online' || order.platform) return red('Online ya da platform siparişine asistanla ekleme yapılmaz');
    order = (await o.yetkiliyle((pin) => o.post<OrderDTO>(`/orders/${order.id}/items`, { items: kalemGovdesi(k.kalemler), clientBatchId: o.istekKimligi(), approverPin: pin }))) ?? order;
  } catch (e) {
    return red(o.hataMetni(e));
  }
  o.tazele();
  const satirlar = k.kalemler.map(satirMetni);
  const ad = adisyonAdi(order);
  return {
    ajana: { tamam: true, adisyon: ad, eklenen: satirlar, durum: 'bara gönderildi', toplam: tl(order.total), kalan: tl(order.total - order.paid) },
    kart: { ton: 'ok', baslik: `${ad} · eklendi`, satirlar: [...satirlar, `Toplam ${tl(order.total)}`], ac: { yol: `/adisyon/${order.id}`, tur: 'adisyon' } },
  };
};

const adisyonuOde: Arac = async (o, p) => {
  const boot = o.boot();
  const t = odemeTuru(boot, p.odeme_turu);
  if ('ajana' in t) return t;
  const b = await adisyonBul(o, p.adisyon);
  if ('ajana' in b) return b;
  if ('bos' in b) return red(`${b.bos.name}'da açık adisyon yok`);
  const order = await o.get<OrderDTO>(`/orders/${b.adisyon.id}`);
  const r = await odemeAl(o, order, t.tur, verilenOku(p.verilen));
  o.tazele();
  return odemeSonucu(order, t.tur, r, [], 'Adisyon açık');
};

const tukendi: Arac = async (o, p) => {
  const boot = o.boot();
  if (!o.can('urun.tukendi')) return red('Bu kişinin tükendi işaretleme yetkisi yok');
  const ad = kisaMetin(p.ad);
  const satista = p.satista === true;
  if (p.satista !== true && p.satista !== false) return red('Tükendi mi satışa açma mı anlaşılmadı');
  if (p.tur === 'secenek') {
    const liste = boot.optionGroups.flatMap((g) => g.items.map((i) => ({ id: i.id, adlar: [i.name, `${g.name} ${i.name}`], ad: i.name })));
    const r = adaGore(liste, ad);
    if (!r.tek) return aday(r.adaylar.length ? `"${ad}" birden çok seçeneğe uyuyor` : `"${ad}" seçeneği yok`, r.adaylar);
    try {
      await o.post(`/option-items/${r.tek.id}/sold-out`, { soldOut: !satista });
    } catch (e) {
      return red(o.hataMetni(e));
    }
    o.tazele();
    const metin = `${r.tek.ad} ${satista ? 'satışa açıldı' : 'tükendi'}`;
    return { ajana: { tamam: true, durum: metin }, kart: { ton: 'ok', baslik: metin, satirlar: [] } };
  }
  const r = adaGore(urunler(boot), ad);
  if (!r.tek) return aday(r.adaylar.length ? `"${ad}" birden çok ürüne uyuyor` : `"${ad}" menüde yok`, r.adaylar);
  let bildirim: ReturnType<typeof availabilityNotice>;
  try {
    // Kasadaki Tükendi penceresinin yolu ve bildirimi (site ve şube notu dahil)
    const sonuc = await o.post<AvailabilityResultDTO>(`/sync/products/${r.tek.id}/availability`, { active: satista });
    bildirim = availabilityNotice(r.tek.name, satista, sonuc, { anaSube: boot.integrations.anaSube, subeAdi: boot.branchName });
  } catch (e) {
    return red(o.hataMetni(e));
  }
  o.tazele();
  return { ajana: { tamam: true, durum: bildirim.text }, kart: { ton: bildirim.tone === 'ok' ? 'ok' : 'bekliyor', baslik: bildirim.text, satirlar: [] } };
};

const ekranAc: Arac = async (o, p) => {
  const e = typeof p.ekran === 'string' && Object.hasOwn(KASA_EKRANLARI, p.ekran) ? (p.ekran as KasaEkrani) : null;
  if (!e) return red(`Bu ekran açılamaz; açılabilenler: ${Object.keys(KASA_EKRANLARI).join(', ')}`);
  o.ac(KASA_EKRANLARI[e]);
  return { ajana: { tamam: true, durum: 'ekran açıldı' } };
};

export const KASA_ARAC_ISLEVLERI: Record<string, Arac> = {
  kasa_urun_ara: urunAra,
  kasa_acik_adisyonlar: acikListesi,
  kasa_adisyon_detay: adisyonDetay,
  kasa_odeme_turleri: odemeTurleri,
  kasa_gun_ozeti: gunOzeti,
  kasa_satis_yap: satisYap,
  kasa_adisyona_ekle: adisyonaEkle,
  kasa_adisyonu_ode: adisyonuOde,
  kasa_tukendi: tukendi,
  kasa_ekran_ac: ekranAc,
};

/** Aracı çalıştırır; bilinmeyen araç ya da beklenmeyen hata ajana hata olarak döner (görüşme sürer) */
export async function aracCalistir(o: AsistanOrtami, ad: string, p: Record<string, unknown>): Promise<AracCalismasi> {
  const f = Object.hasOwn(KASA_ARAC_ISLEVLERI, ad) ? KASA_ARAC_ISLEVLERI[ad]! : null;
  if (!f) return red('Bu araç kasada yok');
  try {
    return await f(o, p && typeof p === 'object' ? p : {});
  } catch (e) {
    return red(o.hataMetni(e));
  }
}
