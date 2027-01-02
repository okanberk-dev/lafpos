import ts from 'typescript';
import { describe, expect, it } from 'vitest';
import { cevir, type DilAnahtari, en, tr } from '@shared/dil';
import { ekranYetkiAdi } from '@shared/profil-ekranlari';
import { type SubeProfili, profilOku } from '@shared/profil';
import { ALL_PERMISSIONS, PERMISSIONS } from '@shared/permissions';
import { pushRejectNotice } from '../server/sync/lafmaliyet';
import { olayUyarisi, uyariMetni } from '../src/lib/anomali-metni';
import { birlesikAnahtarlar, uyariAnahtari, uyariCevirisi } from '../src/lib/sunucu-metni';
import { komutOzeti } from '@shared/kontrol';
import { SETTING_LABEL } from '@shared/settings-labels';
import { kaynakOku, metinler, sabitleriOku, tsDosyalari } from './ileti-metinleri';
import { SATIR_KISISI, SATIRLAR } from './uyari-satirlari';

/**
 * Denetim kaydı ve Genel bakış'ın "Dikkat isteyenler" listesi ekranın dilinde (docs/10-DIL.md §4): satır Türkçe yazılır ve
 * öyle durur, İngilizce ekran kendi cümlesini kurar. Bütün satırlar (bilgi, uyarı, alarm) kaynaktan toplanır: mağazanın
 * görebileceği yeni bir satır İngilizcesiyle gelir. Kafeye ve Türkiye'ye özgü olanlar (yazarkasa, paket platformları, site)
 * dosya adıyla ayrılır; `KALAN` yalnız kısalır. Birleşik parçalı cümle (değişen alanlar, neden, ek) kaynaktan örnek değerle
 * tutmaz: cümlesi tanınır, parçaları aşağıdaki gerçek satırlarla denenir
 */
const KAFEYE_OZGU = /^server\/(okc|delivery)\/|^server\/routes\/okc|^server\/sync\/platform-sinama/;
const KALAN = [
  // İletisi değişkenden gelen ya da değiştirilmeden aktarılanlar
  'server/db/schema.ts',
  'server/lib/effects.ts',
  'server/services/reports.ts',
  // Yetki, ayar ve bildirim adlarının listesi
  'role.permissions',
  'method.collect_via',
  "'ayar'",
  // Yazarkasa ve oda sayacı
  'okc.cari_no_customer',
  'okc.credit_limit',
  'okc.room_running',
  'kalan kalemlerin indirimi',
  // Kafenin satırları: seçenek, happy hour, masa ve QR, servis modu, bar, oda, damga, masa çağrısı
  'menu.option_price',
  'happy hour ekledi',
  'QR kodu',
  'masa planını düzenledi',
  'settings.servis_modu',
  'ayar.platform-anahtar',
  'server/services/rooms',
  'server/services/customers',
  'server/sync/table-calls',
  // Sitenin siparişleri (mağazada site kapalı); aynı dosyanın ürün satırları (tükendi, satışa açıldı) mağazada da yazılır
  "action: 'online.",
  'ödeme alınmadan bara gönderdi',
  'order.numarator',
  'masasına taşındı',
  'ile birleştirildi',
  'adisyona taşındı',
  "başka POS'tan çekildi",
  '“Hazır”ı geri aldı',
  'teslimi geri aldı',
  'gel-al teslimden döndü',
  // Sitenin menüsü, yerel ikizler ve Türkiye'deki kafelerin eski kayıtları
  'server/sync/menu-ikiz',
  'server/sync/menu-sync',
  'server/sync/modpos',
  'server/sync/option-profile',
  'server/sync/site-outbox',
  'server/lib/sube',
];
/** Cümlesi hazır adlardan ya da tutardan kurulan satırlar: kaynaktan okunan örnek tutmaz, gerçek satırları aşağıda denenir */
const ORNEKLI = ['geri aldı${whose}', 'message: metin, data: { kip, once', 'tahsil edildi`', 'tahsilatını iptal etti', 'ödemesini kalanı yeniden yazmak'];
const TURKCE_HARF = /[çğıöşüÇĞİÖŞÜ]/;

interface Uyari {
  yer: string;
  metin: string;
  /** Kaynaktan okunamayan ileti (değişken): örnekle ayrıca denetlenir */
  iletiler: string[] | null;
}

/** Denetim satırları: `action` ve `message` alanı olan nesneler */
function uyarilar(): Uyari[] {
  const out: Uyari[] = [];
  sabitleriOku(['server', 'shared'].flatMap(tsDosyalari).map(kaynakOku));
  for (const kaynak of tsDosyalari('server').map(kaynakOku)) {
    if (KAFEYE_OZGU.test(kaynak.fileName)) continue;
    const gez = (n: ts.Node): void => {
      if (ts.isObjectLiteralExpression(n)) {
        const alan = (ad: string) => n.properties.find((p) => p.name?.getText() === ad);
        const ileti = alan('message');
        if (ileti && alan('action')) {
          const m = ts.isPropertyAssignment(ileti) ? metinler(ileti.initializer, false, true) : [null];
          out.push({ yer: `${kaynak.fileName}:${kaynak.getLineAndCharacterOfPosition(n.getStart()).line + 1}`, metin: n.getText(), iletiler: m.every((x) => x != null) ? (m as string[]) : null });
        }
      }
      ts.forEachChild(n, gez);
    };
    gez(kaynak);
  }
  return out;
}

describe('denetim satırları', () => {
  const hepsi = uyarilar();
  const kalan = (u: Uyari) => KALAN.find((k) => (k.includes('/') ? u.yer.startsWith(k) : u.metin.includes(k)));

  it('mağazanın görebileceği her satırın İngilizcesi var, Türkçede aynı', () => {
    expect(hepsi.length).toBeGreaterThan(150);
    const eksik: string[] = [];
    for (const u of hepsi) {
      if (kalan(u) || !u.iletiler || ORNEKLI.some((x) => u.metin.includes(x))) continue;
      for (const m of u.iletiler) {
        const c = uyariCevirisi('en', m);
        if (c == null && uyariAnahtari(m)?.birlesik) continue;
        if (c == null || TURKCE_HARF.test(c)) eksik.push(`${u.yer}: ${m}${c == null ? '' : ` → ${c}`}`);
        expect(uyariMetni('tr', m)).toBe(m);
      }
    }
    expect(eksik).toEqual([]);
  });

  it('listede kalan ad kaynakta duruyor', () => {
    for (const k of KALAN) expect(hepsi.some((u) => kalan(u) === k), k).toBe(true);
  });

  it('iletisi kaynaktan okunamayanlar bilinen sayıda: yenisi buraya örneğiyle eklenir', () => {
    expect(hepsi.filter((u) => !u.iletiler && !kalan(u)).map((u) => u.yer.replace(/:\d+$/, ''))).toEqual([
      'server/lib/adres-takip.ts',
      'server/lib/asistan-izi.ts',
      'server/lib/auth.ts',
      'server/lib/kasa-bilgisayari.ts',
      'server/routes/admin.ts',
      'server/routes/admin.ts',
      'server/services/etiket-yazici.ts',
      'server/sync/bildirim.ts',
      'server/sync/panel-menu.ts',
      'server/sync/panel-menu.ts',
      'server/sync/panel-menu.ts',
      'server/sync/sitesiz-kurulum.ts',
      'server/sync/yedek.ts',
    ]);
  });

  it('gerçek satırlar: içindeki neden, tutar yönü, belge adı ve tarih de çevrilir; kişi, ürün ve not olduğu gibi', () => {
    const ornek: [string, string][] = [
      ['Asistanla ödeme alındı', 'Payment taken with the assistant'],
      ['Asistanla ödeme yazarkasaya gönderildi', 'Payment sent to the cash register with the assistant'],
      ['Asistanla ürün eklendi', 'Items added with the assistant'],
      ['Asistanla seçeneğin satışı değişti', 'Option availability changed with the assistant'],
      ['Asistanla ürünün satışı değişti', 'Product availability changed with the assistant'],
      ['Asistanla etiket yazıcıya gönderildi', 'Labels sent to the printer with the assistant'],
      ['Bath Towel: kasada açılmış ürün panelin ürününe bağlandı (barkod 6001). Fiyat KSh 1,000 → KSh 1,200', 'Bath Towel: the product added at the till is now linked to the panel’s product (barcode 6001). Price KSh 1,000 → KSh 1,200'],
      ['Bath Towel: 6001 kodu kasadaki “Hand Towel” ürününde; bu ürüne yazılmadı. O üründen kodu kaldırın', 'Bath Towel: code 6001 belongs to “Hand Towel” at the till, so it was not written. Remove the code from that product'],
      ['Kasa Asil yönetim panelinden kuruldu: şube Westlands (westlands)', 'The till was set up from the Asil admin panel: branch Westlands (westlands)'],
      ['Kasa Asil yönetim panelinden kuruldu: şube Westlands (westlands); bağlantılar: ORNEK_URL, ORNEK_SECRET', 'The till was set up from the Asil admin panel: branch Westlands (westlands); connections: ORNEK_URL, ORNEK_SECRET'],
      ['Şube profili Asil yönetim panelinden uygulandı (gün kapalıyken): KE, perakende, KES, dil en', 'The branch profile from the Asil admin panel was applied (while the day was closed): KE, retail, KES, language en'],
      ['Owner Z 3 kasa sayımını değiştirdi: KSh 1,000 → KSh 900, fark -KSh 100', 'Owner changed the till count of Z 3: KSh 1,000 → KSh 900, difference -KSh 100'],
      ['Owner gün sonu aldı (Z 3): ciro KSh 1,890, kasa farkı sayılmadı', 'Owner closed the day (Z 3): sales KSh 1,890, till not counted'],
      ['Owner günü açtı (Z 3, açılış KSh 900, beklenen KSh 1,000, KSh 100 eksik: float used for change)', 'Owner opened the day (Z 3, opening cash KSh 900, expected KSh 1,000, KSh 100 short: float used for change)'],
      ['Kasa bilgisayarının ağ adresi değişti: 192.0.2.10 → 192.0.2.77. Tabletler yeni karekod okutulana kadar bağlanamaz', 'The till computer’s network address changed: 192.0.2.10 → 192.0.2.77. Tablets can’t connect until the new QR code is scanned'],
      ['Kasa bilgisayarı eski ağ adresine döndü (192.0.2.10): tabletler yeniden bağlanır', 'The till computer is back on its old network address (192.0.2.10): the tablets connect again'],
      ['Kasa bilgisayarının yeni ağ adresi (192.0.2.77) görüldü: tabletler bağlandı', 'The till computer’s new network address (192.0.2.77) was acknowledged: the tablets are connected'],
      ['Cashier #12 adisyonda 2× Cotton Pillow iptal etti (KSh 3,780, Wrong item), hesap yazdırıldıktan sonra', 'Cashier voided 2× Cotton Pillow on #12 (KSh 3,780, Wrong item), after it was printed'],
      ['Cashier #12 adisyonda 1× Cotton Pillow ödenmez yazdı: Amina adına (personel) (KSh 1,890, Staff use)', 'Cashier marked 1× Cotton Pillow on #12 as no charge, for Amina (staff) (KSh 1,890, Staff use)'],
      ['Owner denemeyi bitirdi, gerçek kullanım başladı: 4 deneme adisyonu, 1 gün, 4 ödeme silindi; yedek y.db. Örnek PIN\'iyle kalan hesaplar kapatıldı: Brian; şube Westlands Yönetim konsolundan doğrulandı (Amina)', 'Owner finished the trial and live use started; deleted: trial sales 4, days 1, payments 4; backup y.db. Accounts still on their sample PIN were closed: Brian; branch Westlands was confirmed from the management console (Amina)'],
      ['Owner denemeyi stoğu koruyarak bitirdi, gerçek kullanım başladı: 4 deneme satışı, 4 ödeme, 1 iade, 2 gün silindi; 3 sayım, 2 mal kabul, 1 stok çıkışı, 1 depo transferi kaldı, 5 ürünün adedi değişti; yedek y.db. Örnek PIN\'iyle kalan hesaplar kapatıldı: Brian', 'Owner finished the trial, the stock was kept and live use started; deleted: trial sales 4, payments 4, returns 1, days 2; kept: stock counts 3, goods receipts 2, stock exits 1, stock transfers 1; products with a new quantity 5; backup y.db. Accounts still on their sample PIN were closed: Brian'],
      ['Owner eksik stok belgelerini Asil yönetim panelinden geri getirdi: 2 sayım, 3 mal kabul, 1 stok çıkışı, 1 depo transferi; 1 sayım onarıldı, 5 ürünün adedi değişti; yedek z.db', 'Owner brought back missing stock documents from the Asil admin panel: stock counts 2, goods receipts 3, stock exits 1, stock transfers 1; counts corrected 1, products with a new quantity 5; backup z.db'],
      ['Cashier #12 adisyona KSh 500 indirim yaptı (%15, adisyonda toplam %20, Damaged box)', 'Cashier gave a KSh 500 discount on #12 (15%, 20% in total, Damaged box)'],
      ['Cashier #12 adisyonda KSh 500 M-Pesa ödemesini iptal etti (Wrong amount); adisyon yeniden açıldı', 'Cashier voided a KSh 500 M-Pesa payment on #12 (Wrong amount); the sale was reopened'],
      ['Owner Z 3 (2 Kas Pzt) çalışan listesini düzeltti: Amina, Brian', 'Owner corrected the list of who worked on Z 3 (Mon, 2 Nov): Amina, Brian'],
      ['2 Kas Pzt (Z 3) gün sonu Asil yönetim paneline gitmedi: HTTP 400', 'The end of day of Mon, 2 Nov (Z 3) didn’t reach the Asil admin panel: HTTP 400'],
      ['Asil yönetim panelinden gelen mal kabul #41 (sürüm 2) kasada bekliyor: kasada karşılığı olmayan ürün var (3)', 'Goods receipt #41 (version 2) from the Asil admin panel is waiting on the till: it has a product the till doesn’t have (3)'],
      ['Asil yönetim paneli onayladı, sayım #7 (sürüm 1) stoğa işlendi: 4 satır, net -2, 1 satır uygulanmadı', 'Asil admin panel approved, Stock count #7 (version 1) was posted to stock: lines 4, net -2, lines not applied: 1'],
      ['Bir personel çok sayıda hatalı yetkili PIN\'i girdi; yetkili onayı 5 dakika kilitlendi. PIN taranıyor olabilir', 'A staff member entered many wrong manager PINs; manager approval is locked for 5 minutes. Someone may be guessing PINs'],
      ['Owner, Brian hesabının Asil paneli personel bağlantısını değiştirdi: s:7 → s:9', 'Owner changed Brian’s link to the Asil panel staff list: s:7 → s:9'],
      ['Denemenin devri (deneme bitti): Asil yönetim paneli bazı stok belgelerini gerçek stok saymadı: panelde yok, iptal edilmiş ya da onaylı değil: #2, #5; panelde başka bir kasaya ait: #3', 'The takeover of the trial documents (trial finished): the Asil admin panel didn’t count some stock documents as live: not in the panel, cancelled or not approved: #2, #5; belongs to another till in the panel: #3'],
      ['Denemenin devri (deneme günü silindi) Asil yönetim paneline gitmedi: Asil yönetim paneli bildirimi kabul etmedi (alan: an). Günde bir yeniden denenir', 'The takeover of the trial documents (trial day deleted) didn’t reach the Asil admin panel: The Asil admin panel didn’t accept the notice (field: an). It’s retried once a day'],
      ['Denemenin devri (deneme bitti) Asil yönetim paneline gitmedi: Asil yönetim paneli bildirimi kabul etmedi (alan: an); kasanın saati Asil yönetim panelininkinden ileri görünüyor, saati denetleyin. Günde bir yeniden denenir', 'The takeover of the trial documents (trial finished) didn’t reach the Asil admin panel: The Asil admin panel didn’t accept the notice (field: an); the till’s clock looks ahead of the Asil admin panel’s, check the clock. It’s retried once a day'],
      ['Denemenin devri (deneme bitti) Asil yönetim paneline gitmedi: Asil yönetim paneli zamanında yanıt vermedi. Saatte bir yeniden denenir', 'The takeover of the trial documents (trial finished) didn’t reach the Asil admin panel: The Asil admin panel didn’t answer in time. It’s retried once an hour'],
      ['Denemenin devri (deneme bitti) Asil yönetim paneline gitmedi: Asil yönetim paneli zamanında yanıt vermedi; bekleyen kayıtlar kasada durur, panel açılınca kendiliğinden gider. Saatte bir yeniden denenir', 'The takeover of the trial documents (trial finished) didn’t reach the Asil admin panel: The Asil admin panel didn’t answer in time; waiting records stay on the till and go by themselves once it is back. It’s retried once an hour'],
      ['Kasanın şubesi değişti: önceki şubenin (merkez) Asil yönetim paneline gitmemiş 2 stok bildirimi bu şubeden gönderilmez, kasada durur', 'The till’s branch changed: stock notices of the previous branch (merkez) that hadn’t reached the Asil admin panel stay on the till and aren’t sent from this branch: 2'],
      ['Buluttan geri yüklendi (Owner): backup-1.db; önceki veritabanı onceki.db', 'Restored from the cloud (Owner): backup-1.db; previous database onceki.db'],
      ['Şube profili kasanın kurulumundan farklı (kurulum: kafe, TR; şimdi: mağaza, KE). Masalar, ödeme türleri ve ürünler değişmedi: masa planı ve bar ekranı mağazada kullanılmıyor, ödeme türleri Yönetim › Ödeme türleri’nde düzenlenir', 'The branch profile differs from how the till was set up (setup: cafe, TR; now: shop, KE). Tables, payment types and products didn’t change: the floor plan and bar screen aren’t used in a shop, payment types are edited in Admin › Payment methods'],
    ];
    for (const [satir, ceviri] of ornek) {
      expect(uyariMetni('en', satir)).toBe(ceviri);
      expect(uyariMetni('tr', satir)).toBe(satir);
    }
  });

  it('birleşik parçalı her cümle gerçek satırla: mağazanın sözüyle, iki sözcüklü ad karışmaz', () => {
    const denenen = new Set<string>();
    for (const [satir, ceviri] of SATIRLAR) {
      expect(uyariMetni('en', satir, SATIR_KISISI, true)).toBe(ceviri);
      expect(uyariMetni('tr', satir, SATIR_KISISI, true)).toBe(satir);
      denenen.add(uyariAnahtari(satir)?.anahtar ?? '');
    }
    // Nedenin içinde denenenler (uzaktan gün sonu) tek başına satır değil
    expect(birlesikAnahtarlar().filter((k) => k.startsWith('uyari.') && !denenen.has(k))).toEqual([]);
  });

  it('kişinin yazdığı ad ve not hiçbir cümlede çevrilmez, kesilmez', () => {
    const AD = /^(?:kisi|kim|ad|urun|hedef|grup|musteri|sahip|alan|sube|not)$/;
    const YAZILAN = ["Su Bardağı 6'lı", '2 adet fazla', '1 adet eksik', 'Diğer', 'Kutu fazla', 'Kutu tükendi', 'fiş 02.11.2026', 'set 2 Kas Pzt %4,5'];
    // Cümlenin kendisi bölünen listeli satırlar ve sayılı "ürün" aşağıda gerçek satırla denenir; hazır adlar kişinin yazdığı değil
    const birlesik = new Set<DilAnahtari>(birlesikAnahtarlar());
    const cumleler = (Object.keys(tr) as DilAnahtari[]).filter((k) => k.startsWith('uyari.') && !k.startsWith('uyari.parca.') && !birlesik.has(k) && uyariAnahtari(tr[k])?.anahtar === k);
    expect(cumleler.length).toBeGreaterThan(110);
    let denenen = 0;
    const yanlis: string[] = [];
    for (const k of cumleler) {
      const parcalar = [...tr[k].matchAll(/\{(\w+)\}/g)].map((m) => m[1]!);
      const doldur = (d: Record<string, string>) => cevir('tr', k, { ...Object.fromEntries(parcalar.map((x) => [x, '7'])), ...d });
      // Sistemin nedeni (tanınmazsa satır olduğu gibi kalır) kişinin yazdığı değil
      const nedenYazilir = k !== 'uyari.saatIleri' && uyariMetni('en', doldur({ neden: 'çizik kutu' })) !== doldur({ neden: 'çizik kutu' });
      const yazilan = parcalar.filter((p) => (p === 'neden' ? nedenYazilir : AD.test(p) && !(p === 'urun' && /^uyari\.(?:deneme|stokGeri)/.test(k))));
      for (const p of yazilan) for (const y of YAZILAN) {
        if (p === 'neden' && y === 'Diğer') continue;
        denenen++;
        const satir = doldur({ [p]: y });
        const cikan = uyariMetni('en', satir, p === 'kisi' ? y : null, true);
        if (!cikan.includes(y) || cikan === satir) yanlis.push(`${k} {${p}} ${satir} → ${cikan}`);
      }
    }
    expect(yanlis).toEqual([]);
    expect(denenen).toBeGreaterThan(1000);
  });

  it('gerçek satırlarda ürün, grup, kişi ve not yerine böyle bir ad: cümle çevrilir, ad olduğu gibi', () => {
    for (const y of ["Su Bardağı 6'lı", '2 adet fazla', '1 adet eksik', 'Diğer', 'Kutu fazla', 'fiş 02.11.2026']) {
      const koy = (s: string) => s.replace(/Bath Towel|Cotton Pillow|Brian Otieno|Gift|Candle|Towels|wrong till|gift, wrong set/g, () => y);
      for (const [satir, ceviri] of SATIRLAR) if (y !== 'Diğer' || !satir.includes('wrong till')) expect(uyariMetni('en', koy(satir), SATIR_KISISI, true)).toBe(koy(ceviri));
    }
  });

  it('fiyat, porsiyon, iade notu ve fazla/eksik', () => {
    for (const [satir, ceviri] of [
      ["Amina Kaya Su Bardağı 6'lı fiyatını değiştirdi: KSh 1,000 → KSh 1,200; kategori Diğer → 2 adet fazla", "Amina Kaya changed the price of Su Bardağı 6'lı: KSh 1,000 → KSh 1,200; category Diğer → 2 adet fazla"],
      ["Amina Kaya: Su Bardağı 6'lı porsiyonu dolduruldu (12), satışa açıldı", "Amina Kaya: portions of Su Bardağı 6'lı refilled (12), on sale again"],
      ['Amina Kaya 02.11.2026 tarihli #12 fişinden IAD-4 iadesi yaptı: KSh 1,000 (Diğer: fiş 02.11.2026, 1 adet eksik); M-Pesa KSh 1,000', 'Amina Kaya made return IAD-4 from receipt #12 of 2 Nov 2026: KSh 1,000 (Other: fiş 02.11.2026, 1 adet eksik); M-Pesa KSh 1,000'],
      ['Amina Kaya günü açtı (Z 3, açılış KSh 900, beklenen KSh 1,000, KSh 100 eksik: 2 adet fazla)', 'Amina Kaya opened the day (Z 3, opening cash KSh 900, expected KSh 1,000, KSh 100 short: 2 adet fazla)'],
    ] as const) expect(uyariMetni('en', satir, SATIR_KISISI, true)).toBe(ceviri);
  });

  it('kasa farkı yokken ve sayılmadığında cümle; şube kurulumunun kalanları', () => {
    for (const [satir, ceviri] of [
      ['Amina Kaya gün sonu aldı (Z 3): ciro KSh 1,890, kasa farkı yok', 'Amina Kaya closed the day (Z 3): sales KSh 1,890, no till difference'],
      ['Amina Kaya gün sonu aldı (Z 3): ciro KSh 1,890, kasa farkı KSh 40', 'Amina Kaya closed the day (Z 3): sales KSh 1,890, till difference KSh 40'],
      ['Otomatik gün sonu alındı (Z 3): ciro KSh 1,890, kasa farkı sayılmadı', 'The day closed automatically (Z 3): sales KSh 1,890, till not counted'],
      ['Otomatik gün sonu alındı (Z 3): ciro KSh 1,890, kasa farkı yok', 'The day closed automatically (Z 3): sales KSh 1,890, no till difference'],
      ['Amina Kaya Z 3 kasa föyünü girdi: sayılan KSh 1,000, fark yok', 'Amina Kaya entered the till sheet of Z 3: counted KSh 1,000, no difference'],
      ['Amina Kaya vardiya sayımı yaptı (Z 3): sayılan KSh 1,000, bu vardiyada fark yok (gün toplamı -KSh 40)', 'Amina Kaya counted the till for the shift (Z 3): counted KSh 1,000, no difference this shift (day total -KSh 40)'],
      ['Şube kurulumu (Westlands): ilk kurulumun örnek menüsü ve masa planı kaldırılmadı: kasada adisyon var', 'Branch setup (Westlands): the sample products and café screens of the first setup weren’t removed: the till has sales'],
    ] as const) expect(uyariMetni('en', satir, SATIR_KISISI, true)).toBe(ceviri);
    expect(uyariMetni('en', 'Şube kurulumu (Westlands): ilk kurulumun örnek menüsü ve masa planı kaldırılmadı: kasada adisyon var', null, false)).toContain('sample menu and floor plan');
  });

  it('bir parçası tanınmayan satırın tamamı yazıldığı gibi kalır', () => {
    for (const s of [
      'Amina Kaya ayarları değiştirdi: Fiş altı, Eski ayar',
      'Amina Kaya Brian Otieno hesabını güncelledi (PIN değişti, bilinmeyen değişiklik)',
      'Uzaktan (patron@ornek.com) isteği reddedildi: Gün sonu (Z) al. Neden: Bilinmeyen bir engel çıktı',
      'Uzaktan (patron@ornek.com) isteği reddedildi: Bilinmeyen iş. Neden: Kasada uzaktan yönetim kapalı',
      'Menü Asil yönetim panelinden eşitlendi: 4 değişiklik (2 yeni, 1 başka iş)',
      'Etiket basımı bitti: yazıcıya 12 / 12 etiket gönderildi, 4 ürün; bilinmeyen ek',
      'Amina Kaya 12 numaralı adisyonu iptal etti',
      '2 Kas Pzt gün sonu Asil yönetim paneline gitmedi: kota tükendi',
    ])
      expect(uyariMetni('en', s, SATIR_KISISI, true)).toBe(s);
  });

  it('yetki değişikliği Roller ekranındaki adla: mağazada kafe ve site sözü geçmez, kafede kendi adı', () => {
    const magaza = { isTuru: 'perakende', ulke: 'KE' } as unknown as SubeProfili;
    for (const p of ALL_PERMISSIONS) {
      const satir = `Müdür rolünün yetkileri değişti (eklenen: ${PERMISSIONS[p]})`;
      expect(uyariMetni('en', satir, null, true), p).toBe(`Permissions of the role Manager changed (added: ${ekranYetkiAdi(p, 'en', false, magaza)})`);
      expect(uyariMetni('en', satir, null, false), p).toBe(`Permissions of the role Manager changed (added: ${ekranYetkiAdi(p, 'en', true, null)})`);
    }
  });

  it('telefona gidemeyen öncelikli bildirim: başlığı ve metni de İngilizce', () => {
    const govde = { date: '2026-11-02', z: { zNo: 3 } };
    const kurulum = 'Şube profili kasanın kurulumundan farklı (kurulum: kafe, TR; şimdi: mağaza, KE). Masalar, ödeme türleri ve ürünler değişmedi: masa planı ve bar ekranı mağazada kullanılmıyor, ödeme türleri Yönetim › Ödeme türleri’nde düzenlenir';
    const gitmedi = (neden: string) => ({ title: 'Gün sonu Asil yönetim paneline gitmedi (Z 3)', body: `2 Kas Pzt: gün kapandı ama gövde kurulamadı (${neden}). Kasa › Geçmiş günler › Z › Gönder ile yeniden deneyin, sürerse destekle görüşün` });
    const TEKRAR = 'Till › Past days › Z › Send';
    for (const [n, ceviri] of [
      [pushRejectNotice(409, { error: 'wrong_branch', sube: 'westlands', expected: 'merkez' }, govde), `The Asil admin panel refused the end of day (Z 3). Mon, 2 Nov: the till is on branch “westlands”, the panel expects “merkez”. Correct the branch ID or the key in the panel (it’s tried once a day), or send it again with ${TEKRAR}`],
      [pushRejectNotice(409, { zNo: 5 }, govde), `The Asil admin panel refused the end of day (Z 3). Mon, 2 Nov: the panel already has Z 5 for this day (HTTP 409). Once the day’s record is deleted in the panel, send it again with ${TEKRAR}`],
      [pushRejectNotice(409, {}, govde), `The Asil admin panel refused the end of day (Z 3). Mon, 2 Nov: the panel already has another Z for this day (HTTP 409). Once the day’s record is deleted in the panel, send it again with ${TEKRAR}`],
      [pushRejectNotice(422, { error: 'bad', field: 'z.vat' }, {}), `The Asil admin panel refused the end of day. the day’s data wasn’t accepted (HTTP 422, bad: z.vat). Update AsilPOS and the panel, then send it again with ${TEKRAR}`],
      [gitmedi('fetch failed'), `The end of day didn’t reach the Asil admin panel (Z 3). Mon, 2 Nov: the day was closed but its data couldn’t be put together (fetch failed). Try again with ${TEKRAR}, and contact support if it continues`],
      [gitmedi('net tutarı (1234.56 KES) tam şilin değil; tutarlar yuvarlanm…'), `The end of day didn’t reach the Asil admin panel (Z 3). Mon, 2 Nov: the day was closed but its data couldn’t be put together (the full reason is in the audit log). Try again with ${TEKRAR}, and contact support if it continues`],
      [{ title: 'Şube profili kurulumdan farklı', body: kurulum }, 'The branch profile differs from the setup. The branch profile differs from how the till was set up (setup: cafe, TR; now: shop, KE). Tables, payment types and products didn’t change: the floor plan and bar screen aren’t used in a shop, payment types are edited in Admin › Payment methods'],
      [{ title: 'Şube profili kurulumdan farklı', body: `${kurulum}. Kafeden kalanlar mağazada uygulanmaz, kayıtları yerinde: 2 etkin happy hour fiyata binmez`.slice(0, 240) }, 'The branch profile differs from the setup. The branch profile differs from how the till was set up (setup: cafe, TR; now: shop, KE). Tables, payment types and products didn’t change: the floor plan and bar screen aren’t used in a shop, payment types are edited in Admin › Payment methods. What is left from the cafe isn’t used in the shop…'],
    ] as const)
      expect(uyariMetni('en', `Telefon bildirimi gönderilemedi (kuyruk doldu): ${n.title}. ${n.body}`, null, true)).toBe(`The phone notification couldn’t be sent (too many were waiting): ${ceviri}`);
    // Tanınmayan bildirim yarım çevrilmez
    const eski = 'Telefon bildirimi gönderilemedi (kuyruk doldu): Kasa fazla: KSh 500. Eski sürümün cümlesi';
    expect(uyariMetni('en', eski, null, true)).toBe(eski);
  });

  it('anlaşılmayan şube profilinin her nedeni İngilizce', () => {
    const iyi = { v: 1, ulke: 'KE', isTuru: 'perakende', paraBirimi: 'KES', dil: 'en' };
    for (const ham of ['x', { ...iyi, v: 0 }, { ...iyi, ulke: 'XX' }, { ...iyi, isTuru: 'x' }, { ...iyi, paraBirimi: 'XXX' }, { ...iyi, dil: 'xx' }, { ...iyi, vergi: {} }]) {
      const r = profilOku(ham);
      const neden = r.durum === 'gecersiz' ? r.neden : '';
      expect(uyariMetni('en', `Asil yönetim panelinden gelen şube profili anlaşılmadı (${neden}); eldeki profil korundu`), neden).toMatch(/^The branch profile from the Asil admin panel wasn’t understood \([a-zA-Z’ ]+\); the current profile was kept$/);
    }
  });

  it('canlı uyarı: iki sözcüklü ad olayın kullanıcısından, ürüne ve müşteriye karışmaz', () => {
    const personel = [{ id: 'u1', name: 'Amina' }, { id: 'u2', name: 'Amina Kaya' }];
    const olay = (message: string, byUserId?: string) => olayUyarisi('en', { message, byUserId }, personel, true);
    expect(olay('Amina Kaya Bath Towel fiyatını KSh 600 yerine KSh 500 girdi (#12)', 'u2')).toBe('Amina Kaya entered KSh 500 instead of KSh 600 as the price of Bath Towel (#12)');
    expect(olay('Amina Kaya Bath Towel fiyatını KSh 600 yerine KSh 500 girdi (#12)', 'u1')).toBe('Amina entered KSh 500 instead of KSh 600 as the price of Kaya Bath Towel (#12)');
    expect(olay('Amina Kaya Brian Otieno açık hesabından alınan KSh 1,890 M-Pesa tahsilatını iptal etti (wrong till)', 'u2')).toBe('Amina Kaya voided a KSh 1,890 M-Pesa collection from Brian Otieno’s account (wrong till)');
    expect(olay('Amina Kaya M-Pesa işlem kodunu değiştirdi: Zorunlu → Sorulmaz', 'u2')).toMatch(/^Amina Kaya changed the transaction code setting of M-Pesa: /);
    expect(olayUyarisi('tr', { message: 'Otomatik gün sonu alındı (Z 3)' }, personel)).toBe('Otomatik gün sonu alındı (Z 3)');
  });

  it('ayar adları ve uzaktan işlemin özeti kaynaktaki listeyle aynı', () => {
    const alanlar = Object.fromEntries((Object.keys(tr) as DilAnahtari[]).filter((k) => k.startsWith('ayarFarki.alan.')).map((k) => [k.slice('ayarFarki.alan.'.length), tr[k]]));
    for (const [k, ad] of Object.entries(SETTING_LABEL)) expect(alanlar[k], k).toBe(ad);
    const red = (ozet: string) => uyariMetni('en', `Uzaktan (parolalı giriş) isteği reddedildi: ${ozet}. Neden: Kasada uzaktan yönetim kapalı`, null, true);
    for (const o of [
      komutOzeti('gun.sonu', { not: '' }),
      komutOzeti('gun.sonu', { not: '', acik: 'iptal' }),
      komutOzeti('personel.duzenle', { id: 'p1', ad: 'Brian', rol: 'kasiyer', aktif: false }, { personel: { p1: 'Brian Otieno' } }),
      komutOzeti('ayar.kapanis', { kapanis: '01:00', otomatik: { acik: true, saat: 2 } }),
      komutOzeti('urun.kaldir', { id: 'u1' }, { urun: { u1: 'Bath Towel' } }),
    ]) {
      expect(red(o), o).toContain('Remote request rejected');
      expect(red(o), o).not.toMatch(TURKCE_HARF);
    }
  });

  it('bilinmeyen satır hiç değişmez: yarım çeviri olmaz', () => {
    for (const s of ['Bilinmeyen bir satır (2 Kas Pzt) %4,5', 'Order note: 1,5% 2 Kas Pzt']) expect(uyariMetni('en', s)).toBe(s);
  });

  it('sözlük: uyarıların İngilizcesinde Türkçe harf yok, yer tutucular aynı', () => {
    const yt = (x: string) => [...x.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();
    const anahtarlar = (Object.keys(tr) as DilAnahtari[]).filter((k) => k.startsWith('uyari.'));
    expect(anahtarlar.length).toBeGreaterThan(130);
    for (const k of anahtarlar) {
      expect(en[k], k).not.toMatch(TURKCE_HARF);
      expect(yt(en[k]!), k).toEqual(yt(tr[k]));
    }
  });
});
