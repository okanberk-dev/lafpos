/**
 * Yerel ikizler (MARINA-İKİZ, 3 Aralık 2026): kasada elle açılmış (kaynağı boş, "yerel") bir ürünle siteden ya da Asil
 * yönetim panelinden gelen ürünün aynı ad taşıması. ModPOS döneminden kalan şubede (Marina) yerel kopya satılır, siteli
 * kopya gizlidir; yerel ürün panelden ve siteden fiyat almaz. Bu modül iki şeyi paylaşır:
 *
 * - geçiş raporu (server/sync/panel-menu.ts `gecisPlani`): görünen yerel ürünün ikizi varsa geçişi ENGELLER;
 * - "yerel ikizi gizle, siteli ikizi göster" işi (server/sync/menu-ikiz.ts, AsilPOS Uzaktan `menu.ikiz`): önce kuru
 *   çalıştırma listesi, sonra yalnız gün kapalıyken yedekle uygulama, tek komutla geri alma.
 *
 * Sahibin kararı (3 Ara): şubede müşterinin gördüğü fiyat ve boylar bugünküyle aynı kalır. Bu yüzden fiyatı farklı ikiz
 * uygulanmaz (önce şube fiyatı kasadaki fiyata eşitlenir), yerelde Büyük boyu olmayan ürünün siteli ikizinde Büyük boy
 * (L) bu şubede kapalı tutulur. Eşleme ad üzerinden: büyük/küçük harf, Türkçe harfler (ı/i, ş/s, ç/c, ğ/g, ö/o, ü/u),
 * noktalama ve boşluk yok sayılır. Bu dosya tarayıcıda da çalışır (Uzaktan); Node'a özgü modül içermez.
 */
// Göreli yollar `.js` uzantılı: Vercel api/ işlevlerini dosya dosya Node ESM'e derler (shared/kontrol.ts'in notu)
import { foldTr } from './search.js';

/** Adın eşleme anahtarı: "L'AF CHOCOLATE" ile "L'Af Chocolate", "KUZU KULAGI" ile "Kuzu Kulağı" aynı anahtarı verir */
export function ikizAnahtari(ad: string): string {
  return foldTr(ad)
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

/**
 * Adı farklı ama elle doğrulanmış, fiyatı aynı ikizler (Marina kuru çalıştırma raporu, "Olası ikizler"): yerelin anahtarı →
 * siteli ikizin anahtarı. "HİNDİ FÜME BAGEL ↔ Hindi Fümeli Sandviç" (140 / 350 ₺) ve "Limon Melisa ↔ Limonlu
 * Cheesecake" benzerlik yanılgısıdır, listede yok
 */
export const ELLE_IKIZLER: ReadonlyMap<string, string> = new Map([
  ['fistikli magnolya', 'fistikli magnolia'],
  ['velvet magnolya', 'velvet magnolia'],
  ['dubai magnolya', 'dubai magnolia'],
  ['lotus magnolya', 'lotus magnolia'],
  ['cilekli magnolya', 'cilek magnolia'],
  ['crunchy granola bar', 'crunchy granola bar kenya'],
  ['laffo mango', 'l af mango'],
  ['iced white ch mocha', 'iced white chocolate mocha'],
  ['koska findik krokan', 'koska findik'],
  ['panini roastbeef sandvic', 'rosbeef sandvic'],
  ['truf tiramisu', 'tiramisu'],
  ['zuber hindistan cevizi', 'hindistan cevizli bar'],
]);

/** Hiçbir zaman eşlenmeyen yereller (ad benzer, ürün başka): ikizsiz yerel kalır */
export const ESLENMEZ: ReadonlySet<string> = new Set(['hindi fume bagel', 'limon melisa']);

/** Sahibin kaldırdığı ürün: yerel ve siteli kopyası gizli kalır, siteli ikizi gösterilmez */
export const KALDIRILAN: ReadonlySet<string> = new Set(['l af chocolate']);

/** Kasadan kalkacak yerel ürünler (KASA-TEMİZ): gizlenir, satış geçmişi silinmez; geri alınabilir */
export const TEMIZLENECEK: ReadonlySet<string> = new Set(['burger yiyelim medium tea', 'deneme 2']);

/** Planın ürünü okuduğu alanlar (kasanın `products` satırı) */
export interface IkizUrunu {
  id: string;
  name: string;
  /** Boş: kasada açılmış (yerel); `laffogato` siteden; `panel` Asil yönetim panelinden */
  extSource: string | null;
  /** Şubenin menüsünden kaldırılmış siteli ya da panelli ürün ikiz sayılmaz */
  extRemovedAt: number | null;
  hidden: boolean;
  price: number;
  priceL: number | null;
  /**
   * KDV oranı (yüzde). Yazarkasanın KDV kısmı ürünün oranından seçilir: oranı farklı ikiz fiyatı aynı olsa da uygulanmaz.
   * Alan yoksa karşılaştırılmaz (aşağıdakiler de: hepsi yalnız ekleme)
   */
  kdvRate?: number;
  /** Satışta mı (false: Tükendi, kasadan ya da siteden kapatılmış) */
  satista?: boolean;
  /** Siparişin düştüğü hazırlık yerinin adı (ürünün ya da kategorisinin istasyonu; yoksa null) */
  istasyon?: string | null;
  /** Kategorinin adı */
  kategori?: string | null;
  /** Ürünü kapsayan etkin happy hour kurallarının kimlikleri (ürün ya da kategori üzerinden; sıralı, virgüllü; yoksa boş) */
  happyHour?: string;
  /** Paket platformunun Ürün eşlemesi bu ürüne bağlı */
  platform?: boolean;
}

export type IkizTuru =
  /** Aynı anahtar: yerel ↔ siteli/panelli */
  | 'kesin'
  /** `ELLE_IKIZLER`'den */
  | 'elle'
  /** Sahibin kaldırdığı ürün (`KALDIRILAN`): gizlenir */
  | 'kaldir'
  /** Kasadan kalkacak yerel ürün (`TEMIZLENECEK`): gizlenir */
  | 'temiz';

export type IkizSatirDurumu =
  /** Uygulamada değişir */
  | 'uygulanir'
  /** Fiyat, Büyük boy fiyatı ya da KDV oranı farklı: önce eşitlenir, o zamana dek dokunulmaz */
  | 'fiyat-farki'
  /**
   * Aynı anahtarda birden çok siteli/panelli ürün, siteli kopya satışta değil ya da happy hour kuralları iki kopyada
   * farklı: elle bakılır, dokunulmaz
   */
  | 'belirsiz'
  /** Zaten istenen hâlde */
  | 'zaten';

export interface IkizSatiri {
  tur: IkizTuru;
  durum: IkizSatirDurumu;
  /** Yerel ürünün adı (kaldırılan siteli üründe ürünün kendi adı) */
  yerel: string;
  yerelId: string;
  /** Gösterilecek siteli/panelli ikiz (kaldırma ve temizlikte yok) */
  ikiz: string | null;
  ikizId: string | null;
  /** Fiyatlar okunur metin ("185 ₺", "50 / 75 ₺") */
  yerelFiyat: string;
  ikizFiyat: string | null;
  /** İkizin Büyük boyu bu şubede kapatılır (yerelde Büyük boy yok) */
  lKapanir: boolean;
  /** Sade Türkçe açıklama */
  not: string;
  /**
   * Uygulanır ama dikkat (yalnız ekleme; yoksa alan yok): sipariş fişinin düştüğü yer ya da kategori değişir, paket
   * platformunun ürün eşlemesi yerel kopyaya bağlı
   */
  uyari?: string;
}

/** Uygulamanın ürüne tek yazımı: gizle/göster ve Büyük boyu kapat */
export interface IkizDegisikligi {
  urunId: string;
  hidden: boolean;
  lKapat: boolean;
}

export interface IkizPlani {
  /** Kuru çalıştırmanın anı (kasanın saati, ms) */
  at: number;
  /** Uygulanacak değişikliklerin parmak izi: uygulama anında yeniden çıkan planla aynı olmalı */
  iz: string;
  sayilar: { uygulanir: number; fiyatFarki: number; belirsiz: number; zaten: number };
  /** Önce uygulanacaklar, sonra fiyat farkı, belirsiz, zaten; en çok `IKIZ_SATIR_EN_COK` */
  satirlar: IkizSatiri[];
  kesilen: number;
}

/** Planda (ve Uzaktan özetinde) en çok bu kadar satır */
export const IKIZ_SATIR_EN_COK = 150;

const SIRA: IkizSatirDurumu[] = ['uygulanir', 'fiyat-farki', 'belirsiz', 'zaten'];
const lira = (k: number) => `${(k / 100).toLocaleString('tr-TR')} ₺`;
/** "185 ₺" ya da "50 / 75 ₺" */
export const fiyatMetni = (price: number, priceL: number | null) => (priceL != null ? `${(price / 100).toLocaleString('tr-TR')} / ${lira(priceL)}` : lira(price));
const kaynakAdi = (s: string | null) => (s === 'panel' ? 'panelli' : 'siteli');
const yerAdi = (s: string | null | undefined) => (s ? `“${s}”` : 'hazırlık yeri yok');

/** Yerel ↔ dış (siteli/panelli) eşleşmesi; `belirsiz`: aynı anahtarda birden çok dış ürün */
export interface IkizCifti {
  yerel: IkizUrunu;
  dis: IkizUrunu | null;
  disler: IkizUrunu[];
  tur: 'kesin' | 'elle';
}

/**
 * Yerel ürünlerin siteli/panelli ikizleri (kaldırılan ve temizlenecek adlar hariç). Geçiş raporu ve plan aynı kuralla
 * eşler: aynı anahtar ya da `ELLE_IKIZLER`; `ESLENMEZ` hiç eşlenmez. Menüden kaldırılmış dış ürün ikiz sayılmaz
 */
export function ikizCiftleri(urunler: readonly IkizUrunu[]): IkizCifti[] {
  const dislar = new Map<string, IkizUrunu[]>();
  for (const p of urunler) {
    if (!p.extSource || p.extRemovedAt != null) continue;
    const k = ikizAnahtari(p.name);
    dislar.set(k, [...(dislar.get(k) ?? []), p]);
  }
  const out: IkizCifti[] = [];
  for (const y of urunler) {
    if (y.extSource) continue;
    const k = ikizAnahtari(y.name);
    if (!k || ESLENMEZ.has(k) || KALDIRILAN.has(k) || TEMIZLENECEK.has(k)) continue;
    const elle = ELLE_IKIZLER.get(k);
    const disler = dislar.get(k) ?? (elle ? (dislar.get(elle) ?? []) : []);
    if (!disler.length) continue;
    out.push({ yerel: y, dis: disler.length === 1 ? disler[0]! : null, disler, tur: dislar.has(k) ? 'kesin' : 'elle' });
  }
  return out;
}

/** 53 bitlik cyrb53, onaltılık (değişiklik tespiti; güvenlik için değil) */
function iz53(s: string): string {
  let h1 = 0xdeadbeef;
  let h2 = 0x41c6ce57;
  for (let i = 0; i < s.length; i++) {
    const ch = s.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return (4294967296 * (2097151 & h2) + (h1 >>> 0)).toString(16).padStart(14, '0');
}

/**
 * Kuru çalıştırma: hiçbir şey yazmaz. `kapaliL`: Büyük boyu bu şubede zaten kapalı ürünler (önceki uygulama). Dönen
 * değişiklikler yalnız `uygulanir` satırlarındandır; fiyatı farklı ikiz uygulanmaz (sahibin kararı: fiyat ve boylar
 * bugünküyle aynı kalır)
 */
export function ikizPlani(urunler: readonly IkizUrunu[], now: number, kapaliL: ReadonlySet<string> = new Set()): { plan: IkizPlani; degisiklikler: IkizDegisikligi[] } {
  const satirlar: IkizSatiri[] = [];
  const degisiklikler: IkizDegisikligi[] = [];
  const ekle = (s: IkizSatiri, d: IkizDegisikligi[]) => {
    satirlar.push(s);
    if (s.durum === 'uygulanir') degisiklikler.push(...d);
  };

  for (const c of ikizCiftleri(urunler)) {
    const y = c.yerel;
    const yerelFiyat = fiyatMetni(y.price, y.priceL);
    if (!c.dis) {
      ekle({ tur: c.tur, durum: 'belirsiz', yerel: y.name, yerelId: y.id, ikiz: c.disler.map((d) => d.name).join(', '), ikizId: null, yerelFiyat, ikizFiyat: null, lKapanir: false, not: `Aynı adda ${c.disler.length} siteli/panelli ürün var; elle bakılmalı, dokunulmaz` }, []);
      continue;
    }
    const d = c.dis;
    const ikizFiyat = fiyatMetni(d.price, d.priceL);
    const kaynak = kaynakAdi(d.extSource);
    const Kaynak = kaynak === 'panelli' ? 'Panelli' : 'Siteli';
    const temel = { tur: c.tur, yerel: y.name, yerelId: y.id, ikiz: d.name, ikizId: d.id, yerelFiyat, ikizFiyat };
    // İki kopya da gizli: ürün bugün bu şubede satılmıyor; uygulama onu menüye çıkarmasın
    if (y.hidden && d.hidden) {
      ekle({ ...temel, durum: 'zaten', lKapanir: false, not: 'İki kopya da gizli: ürün bugün bu şubede satılmıyor; dokunulmaz' }, []);
      continue;
    }
    // Yerelde Büyük boy yoksa siteli ikizin Büyük boyu bu şubede kapalı kalır (zaten kapalıysa yeniden yazılmaz)
    const lKapanir = y.priceL == null && d.priceL != null && !kapaliL.has(d.id);
    const zaten = y.hidden && !d.hidden && !lKapanir;
    if (zaten) {
      ekle({ ...temel, durum: 'zaten', lKapanir: false, not: `Yerel kopya zaten gizli, ${kaynak} kopya görünür` }, []);
      continue;
    }
    const fiyatFarki = d.price !== y.price || (y.priceL != null && d.priceL !== y.priceL);
    // KDV: müşterinin ödediği aynı kalsa da fişteki vergi ve yazarkasanın KDV kısmı ürünün oranından seçilir
    const kdvFarki = y.kdvRate != null && d.kdvRate != null && y.kdvRate !== d.kdvRate;
    if (fiyatFarki || kdvFarki) {
      const neden = [
        ...(fiyatFarki ? [`Fiyat farklı: kasada bugün ${yerelFiyat}, ${kaynak} kopyada ${ikizFiyat}`] : []),
        ...(kdvFarki ? [`KDV farklı: kasada %${y.kdvRate}, ${kaynak} kopyada %${d.kdvRate} (fişteki vergi ve yazarkasanın KDV kısmı değişirdi)`] : []),
      ];
      const yap = [
        ...(fiyatFarki ? [`bu şubenin fiyatı Asil yönetim panelinde (Fiyatlar › Şube fiyatı) ${yerelFiyat} yapılmalı`] : []),
        ...(kdvFarki ? ['iki kopyanın KDV oranı eşitlenmeli'] : []),
      ];
      ekle({ ...temel, durum: 'fiyat-farki', lKapanir, not: `${neden.join('. ')}. Önce ${yap.join(' ve ')}; o zamana dek dokunulmaz` }, []);
      continue;
    }
    // Satılamayacak ya da indirimi değişecek kopya gösterilmez
    const hhFarki = y.happyHour != null && d.happyHour != null && y.happyHour !== d.happyHour;
    const engel =
      d.satista === false && y.satista !== false
        ? `${Kaynak} kopya satışta değil (Tükendi); önce satışa açılmalı`
        : hhFarki
          ? `Happy hour kuralları iki kopyada farklı: ${y.happyHour ? 'yerel kopyanın indirimi' : `${kaynak} kopyanın indirimi`} değişirdi; önce kural ${kaynak} kopyaya da bağlanmalı (ya da ondan kaldırılmalı)`
          : null;
    if (engel) {
      ekle({ ...temel, durum: 'belirsiz', lKapanir, not: `${engel}; elle bakılmalı, dokunulmaz` }, []);
      continue;
    }
    const uyarilar = [
      ...(y.istasyon !== undefined && d.istasyon !== undefined && y.istasyon !== d.istasyon ? [`Sipariş fişi başka yere düşer: kasada ${yerAdi(y.istasyon)}, ${kaynak} kopyada ${yerAdi(d.istasyon)}`] : []),
      ...(y.kategori !== undefined && d.kategori !== undefined && y.kategori !== d.kategori ? [`Kategori değişir: “${y.kategori ?? '-'}” → “${d.kategori ?? '-'}”`] : []),
      ...(y.platform ? [`Paket platformunun ürün eşlemesi yerel kopyaya bağlı: platform siparişi gizli yerel kopyaya düşer (Yönetim › Paket platformları › Ürün eşleme'de ${kaynak} kopyaya bağlanmalı)`] : []),
    ];
    const adNotu = d.name !== y.name ? `; adı ekranda ve fişte “${d.name}” olur` : '';
    const kdvNotu = y.kdvRate != null ? `, KDV %${y.kdvRate}` : '';
    ekle(
      {
        ...temel,
        durum: 'uygulanir',
        lKapanir,
        not: `${Kaynak} kopya görünür, yerel kopya gizlenir; fiyat aynı (${yerelFiyat}${kdvNotu})${lKapanir ? `; Büyük boy (${lira(d.priceL!)}) bu şubede kapalı kalır` : ''}${adNotu}`,
        ...(uyarilar.length ? { uyari: uyarilar.join('. ') } : {}),
      },
      [
        ...(y.hidden ? [] : [{ urunId: y.id, hidden: true, lKapat: false }]),
        ...(d.hidden || lKapanir ? [{ urunId: d.id, hidden: false, lKapat: lKapanir }] : []),
      ],
    );
  }

  // Kaldırılan (yerel ve siteli) ve temizlenecek (yerel) ürünler gizlenir. Kaldırma yalnız ürünün yerel kopyası olan
  // şubede (ModPOS'tan kalan): ikizi olmayan şubede siteli ürüne bu iş dokunmaz
  const yereldeKaldirilan = new Set(urunler.filter((p) => !p.extSource && KALDIRILAN.has(ikizAnahtari(p.name))).map((p) => ikizAnahtari(p.name)));
  for (const p of urunler) {
    const k = ikizAnahtari(p.name);
    const kaldir = yereldeKaldirilan.has(k) && (p.extSource == null || p.extRemovedAt == null);
    const temiz = !p.extSource && TEMIZLENECEK.has(k);
    if (!kaldir && !temiz) continue;
    const tur: IkizTuru = kaldir ? 'kaldir' : 'temiz';
    const neden = kaldir ? 'Sahip kaldırdı' : 'Kasadan kalkar (satış geçmişi silinmez)';
    ekle(
      {
        tur,
        durum: p.hidden ? 'zaten' : 'uygulanir',
        yerel: p.name,
        yerelId: p.id,
        ikiz: null,
        ikizId: null,
        yerelFiyat: fiyatMetni(p.price, p.priceL),
        ikizFiyat: null,
        lKapanir: false,
        not: p.hidden ? `${neden}: zaten gizli` : `${neden}: ${p.extSource ? `${kaynakAdi(p.extSource)} kopya` : 'yerel kopya'} gizlenir`,
      },
      p.hidden ? [] : [{ urunId: p.id, hidden: true, lKapat: false }],
    );
  }

  satirlar.sort((a, b) => SIRA.indexOf(a.durum) - SIRA.indexOf(b.durum) || a.yerel.localeCompare(b.yerel, 'tr'));
  degisiklikler.sort((a, b) => (a.urunId < b.urunId ? -1 : a.urunId > b.urunId ? 1 : 0));
  const say = (d: IkizSatirDurumu) => satirlar.filter((s) => s.durum === d).length;
  return {
    plan: {
      at: now,
      iz: iz53(JSON.stringify(degisiklikler)),
      sayilar: { uygulanir: say('uygulanir'), fiyatFarki: say('fiyat-farki'), belirsiz: say('belirsiz'), zaten: say('zaten') },
      satirlar: satirlar.slice(0, IKIZ_SATIR_EN_COK),
      kesilen: Math.max(0, satirlar.length - IKIZ_SATIR_EN_COK),
    },
    degisiklikler,
  };
}

// ─── Uzaktan özeti ───────────────────────────────────────────────────────────

/** Son uygulamanın özeti (geri alınabilir) */
export interface IkizUygulamasi {
  at: number;
  /** Uygulayan (kasada kişinin adı, Uzaktan'dan "Uzaktan (e-posta)") */
  kim: string;
  /** Önceden alınan yedeğin dosya adı */
  yedek: string | null;
  /** Değişen ürün sayısı (birikimli: geri alma hepsini döndürür) */
  urun: number;
  /** Büyük boyu bu şubede kapatılan ürün sayısı */
  lKapali: number;
}

/**
 * Kasanın Uzaktan'a bildirdiği özet (`KontrolDurumu.ikiz`, yalnız ekleme; eski kasa göndermez). `aday`: şu an uygulanacak
 * ya da fiyat farkı yüzünden bekleyen satır sayısı (canlı); `plan` son kuru çalıştırma; `uygulama` geri alınabilir son
 * uygulama; `geri` son geri alma. Hiçbiri yoksa kasa alanı göndermez (ikizi olmayan şube)
 */
export interface IkizOzeti {
  aday: number;
  plan: IkizPlani | null;
  uygulama: IkizUygulamasi | null;
  geri: { at: number; kim: string } | null;
}

const DURUMLAR: readonly string[] = SIRA;
const TURLER: readonly string[] = ['kesin', 'elle', 'kaldir', 'temiz'];
const sayi = (v: unknown): v is number => typeof v === 'number' && Number.isSafeInteger(v) && v >= 0;
const metin = (v: unknown, max: number): string | null => (typeof v === 'string' ? v.replace(/[\u0000-\u001f\u007f]+/g, ' ').slice(0, max) : null);
const kayit = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

/** Bulutun ve arayüzün okuması: biçimi tutmayan alan düşer (Uzaktan kartı göstermez) */
export function ikizOzetiTemiz(v: unknown): IkizOzeti | undefined {
  if (!kayit(v) || !sayi(v.aday)) return undefined;
  let plan: IkizPlani | null = null;
  const p = v.plan;
  if (kayit(p) && sayi(p.at) && typeof p.iz === 'string' && kayit(p.sayilar) && Array.isArray(p.satirlar) && sayi(p.kesilen)) {
    const s = p.sayilar;
    const satirlar: IkizSatiri[] = [];
    for (const r of p.satirlar.slice(0, IKIZ_SATIR_EN_COK)) {
      if (!kayit(r) || typeof r.durum !== 'string' || !DURUMLAR.includes(r.durum) || typeof r.tur !== 'string' || !TURLER.includes(r.tur)) continue;
      const yerel = metin(r.yerel, 80);
      const yerelFiyat = metin(r.yerelFiyat, 40);
      if (!yerel || yerelFiyat === null) continue;
      satirlar.push({
        tur: r.tur as IkizTuru,
        durum: r.durum as IkizSatirDurumu,
        yerel,
        yerelId: metin(r.yerelId, 40) ?? '',
        ikiz: metin(r.ikiz, 160),
        ikizId: metin(r.ikizId, 40),
        yerelFiyat,
        ikizFiyat: metin(r.ikizFiyat, 40),
        lKapanir: r.lKapanir === true,
        not: metin(r.not, 300) ?? '',
        ...(typeof r.uyari === 'string' && r.uyari ? { uyari: metin(r.uyari, 300)! } : {}),
      });
    }
    if (sayi(s.uygulanir) && sayi(s.fiyatFarki) && sayi(s.belirsiz) && sayi(s.zaten)) {
      plan = { at: p.at, iz: p.iz.slice(0, 20), sayilar: { uygulanir: s.uygulanir, fiyatFarki: s.fiyatFarki, belirsiz: s.belirsiz, zaten: s.zaten }, satirlar, kesilen: p.kesilen };
    }
  }
  const u = v.uygulama;
  const uygulama: IkizUygulamasi | null =
    kayit(u) && sayi(u.at) && typeof u.kim === 'string' && sayi(u.urun) && sayi(u.lKapali)
      ? { at: u.at, kim: metin(u.kim, 120) ?? '', yedek: metin(u.yedek, 120), urun: u.urun, lKapali: u.lKapali }
      : null;
  const g = v.geri;
  const geri = kayit(g) && sayi(g.at) && typeof g.kim === 'string' ? { at: g.at, kim: metin(g.kim, 120) ?? '' } : null;
  return { aday: v.aday, plan, uygulama, geri };
}

/**
 * Uzaktan özetinin bayt sınırı. Bulut kasanın bütün özetini 64 KB'a kadar saklar (api/_kontrol.ts `DURUM_EN_COK`); ikiz
 * listesi onun bir parçası, sınırı aşarsa özetin tamamı (gün, personel) eskide kalırdı. Liste bu bütçeye sığdırılır
 */
export const IKIZ_OZET_EN_COK_BAYT = 40 * 1024;

const bayt = (v: unknown) => new TextEncoder().encode(JSON.stringify(v)).length;

/**
 * Özeti `enCok` bayta sığdırır: listenin sonundan (önce "zaten", sonra "elle bakılmalı"…) satır düşer, `kesilen` artar.
 * Sayılar ve parmak izi değişmez (uygulama kasadaki tam listeyle karşılaştırır)
 */
export function ikizOzetiniSigdir(o: IkizOzeti, enCok = IKIZ_OZET_EN_COK_BAYT): IkizOzeti {
  if (!o.plan || bayt(o) <= enCok) return o;
  const bos = bayt({ ...o, plan: { ...o.plan, satirlar: [], kesilen: o.plan.kesilen + o.plan.satirlar.length } });
  const satirlar: IkizSatiri[] = [];
  let toplam = bos;
  for (const r of o.plan.satirlar) {
    const b = bayt(r) + 1;
    if (toplam + b > enCok) break;
    satirlar.push(r);
    toplam += b;
  }
  return { ...o, plan: { ...o.plan, satirlar, kesilen: o.plan.kesilen + (o.plan.satirlar.length - satirlar.length) } };
}
