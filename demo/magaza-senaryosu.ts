import { eq } from 'drizzle-orm';
import type { DemoUser } from '@shared/demo';
import { profilOku, type SubeProfili } from '@shared/profil';
import { rolAcik } from '@shared/profil-ekranlari';
import type { BootstrapDTO, OrderDTO } from '@shared/types';
import { DEMO_USERS, ORNEK_HESAP_EN } from '../server/db/seed';

/**
 * Tarayıcı demosunun mağaza çeşidi (KP-25a; docs/DEMO.md): perakende profilli, İngilizce, şilinle çalışan bir ev ve
 * yaşam mağazası. Kasa Asil yönetim panelinden kurulmuş gibi açılır: profil gün kapalıyken uygulanır, kurulum temizliği
 * (server/sync/sitesiz-kurulum.ts) kafenin menüsünü, masalarını ve örnek hesaplarını kaldırır, ödeme türlerini profilden
 * yazar. Mağazanın kataloğu ve ilk günü gerçek uçlardan girilir. Bütün veri uydurmadır: ürünler, fiyatlar, işlem kodları
 * ve mağazanın adı gerçek bir işletmeye ait değildir; barkodlar mağaza içi aralıktadır (20…).
 */

/** Panelin kurulum yanıtındaki profil (perakende; e2e/perakende.mjs'teki mağazanın profiliyle aynı biçim) */
export const MAGAZA_PROFILI = {
  v: 1,
  ulke: 'KE',
  isTuru: 'perakende',
  sektor: 'ev_yasam',
  paraBirimi: 'KES',
  yerel: 'en-KE',
  kesir: 0,
  dil: 'en',
  vergi: { varsayilan: 'B', kodlar: [{ kod: 'B', oran: 16 }, { kod: 'C', oran: 0 }, { kod: 'A', oran: 0, muaf: true }] },
  ozellikler: ['barkod', 'mobilpara', 'stok', 'iade', 'etiket'],
} as const;

export const MAGAZA_SUBESI = { id: 'demo-magaza', ad: 'Sample Store' };
const MAGAZA_ADI = 'Sample Home Store';

/**
 * Mağaza demosunun ilk gününün sürümü (demo/runtime.ts `DEMO_DAY_VERSION`'ın mağaza karşılığı): ilk gün değişince
 * kayıtlı mağaza demosu yeni ilk günle açılır
 */
export const MAGAZA_GUN_SURUMU = 3;

function profil(): SubeProfili {
  const r = profilOku(MAGAZA_PROFILI);
  if (r.durum !== 'gecerli') throw new Error('Mağaza demosunun profili geçersiz');
  return r.profil;
}

/**
 * Mağazada girilebilen örnek hesaplar: işi mağazada kapalı rollerin hesabı (garson, bar ekranı) kurulumda kapanır,
 * açık kalanlar İngilizce adlarıyla (kurulum temizliğinin yazdığı ad; PIN'ler aynı)
 */
export function magazaKullanicilari(): DemoUser[] {
  const p = profil();
  return DEMO_USERS.filter((u) => rolAcik(u.role, p)).map((u) => ({ role: u.role, name: ORNEK_HESAP_EN[u.role] ?? u.name, color: u.color, pin: u.pin }));
}

/**
 * Kurulum: boş kafe kurulumu (seedIfEmpty) panelden kurulan bir mağazaya döner. Sunucu kurulum kodunun yanıtını
 * işlerken ne yapıyorsa o (server/sync/kurulum-kodu.ts `apply`): şube kimliği, profil, kurulum temizliği, uyum
 * denetimi. Ayarlar dosyası, bağlantılar ve dış sistemler yok. Gün açılmadan, uygulama oluşturulmadan önce çağrılır
 */
export async function magazayiKur(now = Date.now()): Promise<void> {
  const [{ updateSettings }, { profilHaber }, { kurulumUyumu, sitesizKurulum }] = await Promise.all([
    import('../server/lib/settings'),
    import('../server/sync/panel-profil'),
    import('../server/sync/sitesiz-kurulum'),
  ]);
  updateSettings({ branchId: MAGAZA_SUBESI.id });
  const sonuc = profilHaber(MAGAZA_PROFILI, now);
  if (sonuc !== 'uygulandi') throw new Error(`Mağaza demosu kurulamadı: profil ${sonuc}`);
  const temizlik = sitesizKurulum({ sube: MAGAZA_SUBESI, isletme: MAGAZA_ADI }, now);
  if (!temizlik.temizlendi) throw new Error(`Mağaza demosu kurulamadı: ${temizlik.neden ?? 'kurulum temizliği yapılmadı'}`);
  kurulumUyumu(undefined, now);
}

type Fetch = (req: Request) => Response | Promise<Response>;
type Rol = 'patron' | 'mudur' | 'kasiyer';

/** Uydurma katalog: [kategori, ad, fiyat (kuruş: 189_000 = KES 1,890), KDV oranı, barkod, indirimden önceki liste fiyatı] */
const KATALOG: [string, string, number, number, string, number?][] = [
  ['Bedding', 'Cotton Pillow 50x70', 189_000, 16, '2001234500012'],
  ['Bedding', 'Fleece Blanket Double', 345_000, 16, '2001234500029'],
  ['Bedding', 'Bed Sheet Set Queen', 420_000, 16, '2001234500036'],
  ['Bath', 'Bath Towel 70x140', 125_000, 16, '2001234500043'],
  ['Bath', 'Hand Towel 40x70', 45_000, 16, '2001234500050'],
  ['Bath', 'Bath Mat', 99_000, 16, '2001234500067'],
  ['Kitchen', 'Ceramic Mug 350 ml', 38_000, 16, '2001234500074'],
  ['Kitchen', 'Glass Storage Jar 1 L', 65_000, 16, '2001234500081'],
  ['Kitchen', 'Kitchen Knife Set', 275_000, 16, '2001234500098'],
  ['Home Decor', 'Scented Candle', 72_000, 16, '2001234500104', 90_000],
  ['Home Decor', 'Cushion Cover 45x45', 56_000, 16, '2001234500111', 80_000],
  ['Home Decor', 'Photo Frame A4', 84_000, 16, '2001234500128'],
  ['Home Decor', 'Gift Wrap', 10_000, 0, '2001234500135'],
];

/** Son bilinen yeri yazılı ürün: yer kasada girilmez, panelden gelir; demoda panel olmadığından doğrudan yazılır */
const YERI_BILINEN = { ad: 'Bath Towel 70x140', yer: 'Shelf 3 · Back room: R1, R4' };

/**
 * Mağazanın ilk günü (gerçek uçlarla, demo/scenario.ts gibi): katalog, gün açık (açılış nakdi KES 5,000), nakit, kart
 * ve M-Pesa ile kapanmış satışlar. Satış, iade ve gün sonu bu günle denenir
 */
export async function seedMagazaGunu(fetch: Fetch): Promise<void> {
  const tokens = new Map<Rol, string>();

  async function call<T>(rol: Rol | null, method: string, path: string, body?: unknown): Promise<T> {
    const token = rol ? tokens.get(rol) : null;
    const res = await fetch(
      new Request(`http://demo/api${path}`, {
        method,
        headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) },
        body: body === undefined ? undefined : JSON.stringify(body),
      }),
    );
    const data = (await res.json()) as T & { error?: string };
    if (!res.ok) throw new Error(`Mağaza demosunun ilk günü kurulamadı: ${method} ${path} → ${res.status} ${data?.error ?? ''}`);
    return data;
  }

  for (const u of magazaKullanicilari()) {
    const { token } = await call<{ token: string }>(null, 'POST', '/auth/login', { pin: u.pin, device: 'Demo kurulumu' });
    tokens.set(u.role as Rol, token);
  }

  const kategoriler = new Map<string, string>();
  const renk: Record<string, string> = { Bedding: '#3f6b8a', Bath: '#5e8f45', Kitchen: '#a87c2e', 'Home Decor': '#6b1a2b' };
  const urunler = new Map<string, string>();
  for (const [kategori, name, price, kdvRate, barcode, listPrice] of KATALOG) {
    if (!kategoriler.has(kategori)) kategoriler.set(kategori, (await call<{ id: string }>('patron', 'POST', '/admin/categories', { name: kategori, color: renk[kategori] })).id);
    const p = await call<{ id: string }>('patron', 'POST', '/admin/products', { categoryId: kategoriler.get(kategori), name, price, kdvRate, barcode, ...(listPrice ? { listPrice } : {}) });
    urunler.set(name, p.id);
  }
  const { db, schema } = await import('../server/db/client');
  db.update(schema.products).set({ shelfText: YERI_BILINEN.yer }).where(eq(schema.products.id, urunler.get(YERI_BILINEN.ad)!)).run();

  const boot = await call<BootstrapDTO>('kasiyer', 'GET', '/bootstrap');
  const odeme = (name: string) => {
    const m = boot.paymentMethods.find((x) => x.name === name);
    if (!m) throw new Error(`Mağaza demosunun ilk günü kurulamadı: ödeme türü ${name} yok`);
    return m.id;
  };

  await call('kasiyer', 'POST', '/cash/day/open', { openingCash: 500_000 });

  // Kapanmış satışlar: [kalemler, ödeme türü, işlem kodu (M-Pesa ve kart ister; uydurma)]
  const satislar: [[string, number][], string, string | null][] = [
    [[['Cotton Pillow 50x70', 2], ['Hand Towel 40x70', 1]], 'Cash', null],
    [[['Bed Sheet Set Queen', 1]], 'M-Pesa', 'DMQ4K7R2XA'],
    [[['Ceramic Mug 350 ml', 4], ['Scented Candle', 1]], 'Card', '482193'],
    [[['Bath Towel 70x140', 2], ['Bath Mat', 1]], 'Cash', null],
    [[['Kitchen Knife Set', 1], ['Gift Wrap', 1]], 'M-Pesa', 'DMQ8P3T5WB'],
  ];
  for (const [kalemler, tur, kod] of satislar) {
    const o = await call<OrderDTO>('kasiyer', 'POST', '/orders', { type: 'tezgah' });
    const dolu = await call<OrderDTO>('kasiyer', 'POST', `/orders/${o.id}/items`, { items: kalemler.map(([ad, qty]) => ({ productId: urunler.get(ad), qty })) });
    await call('kasiyer', 'POST', `/orders/${o.id}/payments`, { methodId: odeme(tur), amount: dolu.total, ...(kod ? { reference: kod } : {}) });
  }

  // Kurulumun oturumları kapanır: demoyu açan kişi kendi rolüyle girer
  for (const rol of tokens.keys()) await call(rol, 'POST', '/auth/logout');
}
