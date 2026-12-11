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
  /**
   * Vergi kodu (KP-6b; yalnız vergi kodlu şubede, kodsuz ürünün kodu orandan çözülmüş). Aynı oranlı muaf (A) ile sıfır
   * oranlı (C) kopya fiyatı ve oranı aynı olsa da uygulanmaz: fişteki ve Z'deki vergi satırı değişirdi. Alan yoksa
   * (Türkiye) karşılaştırılmaz
   */
  taxCode?: string;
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
  /** Porsiyon sayacı tanımlı (`portionsLeft`; siteli kopyaya taşınmaz) */
  porsiyon?: boolean;
  /** Bağlı seçenek gruplarının kimlikleri (sıralı, virgüllü; yoksa boş): iki kopyada farklıysa seçenekler ve ek fiyatlar değişir */
  secenekler?: string;
  /**
   * Bağlı etkin seçenek gruplarının içeriği (İKİZ-SEÇENEK, yalnız ekleme): iki kopyada da varsa karşılaştırma kimlikle değil
   * içerikle yapılır (`secenekFarki`); siteli kopyanın grupları sitenin ortak gruplarıdır, yerel kopyanınki kasada açılmış
   * başka gruplar: içerik aynıysa not çıkmaz
   */
  secenekIcerik?: IkizSecenekGrubu[];
}

/** Ürüne bağlı bir seçenek grubunun kimliksiz içeriği */
export interface IkizSecenekGrubu {
  ad: string;
  /** single | multi | counter */
  tur: string;
  zorunlu: boolean;
  enCok: number;
  /**
   * Etkin seçenekler, satıştaki sırayla. `tukendi` geçicidir, seçenekleri karşılaştırmaya girmez; yalnız seçim yapılmadan
   * yazılan ücreti etkiler (isteğe bağlı grubun Tükendi varsayılanı yazılmaz)
   */
  ogeler: { ad: string; fiyat: number; varsayilan: boolean; enCok: number; tukendi?: boolean }[];
}

/**
 * İki kopyanın seçeneklerinin farkı (İKİZ-SEÇENEK, 4 Aralık 2026). Gruplar ve seçenekler adla eşlenir (ikizAnahtari):
 * - `ayni`: ad, tür, zorunluluk, en çok seçim, seçenekler, ek fiyatlar ve varsayılan aynı (yalnız kimlik farklı): zararsız,
 *   not yok;
 * - `gorunum`: kasiyerin gördüğü seçimler değişir ama alınan ücret değişmez (siteli kopyada fazladan seçenek ya da
 *   ücretsiz seçeneği olan grup, siteli kopyada olmayan ücretsiz seçenek ya da grup, ücretsiz grubun kuralı ya da
 *   ücretsiz varsayılan farkı);
 * - `para`: ücret değişebilir: yerelde ücretli bir seçenek siteli kopyada yok, aynı seçeneğin ek fiyatı farklı, ücretli
 *   grubun kuralı (tür, en çok seçim, adet) farklı, zorunlu olan ücretli grupta ücretsiz seçenek yok, seçim yapılmadan
 *   eklenince yazılan ücret farklı (kasa tek seçimlik her grubun varsayılanını yazar; isteğe bağlı grupta Tükendi
 *   varsayılanı yazmaz: server/services/menu.ts `resolveOptions`) ya da bir yanda aynı adlı iki grup veya bir grupta aynı
 *   adlı iki seçenek var (adla eşleme güvenilmez).
 * `detay`: ücret farkları önce, kısa
 */
export function secenekFarki(yerel: readonly IkizSecenekGrubu[], dis: readonly IkizSecenekGrubu[], kaynak = 'siteli'): { tur: 'ayni' | 'gorunum' | 'para'; detay: string[] } {
  const para: string[] = [];
  const gorunum: string[] = [];
  const kisa = (s: string) => (s.length > 28 ? `${s.slice(0, 27)}…` : s);
  const ek = (k: number) => `+${(k / 100).toLocaleString('tr-TR')} ₺`;
  const ucretli = (g: IkizSecenekGrubu) => g.ogeler.some((o) => o.fiyat > 0);
  const ucretsizVar = (g: IkizSecenekGrubu) => g.ogeler.some((o) => o.fiyat === 0);
  // Adla eşleme yalnız adlar tekken güvenilir: bir yanda aynı adlı iki grup ya da bir grupta aynı adlı iki seçenek varsa
  // ücret farkı gizlenebilir (iki şurup grubu, "Yulaf" ile "yulaf"): elle bakılır
  const tekrar = (l: readonly IkizSecenekGrubu[]) => {
    const gk = l.map((g) => ikizAnahtari(g.ad));
    if (new Set(gk).size !== gk.length) return 'aynı adlı iki seçenek grubu';
    const g = l.find((x) => new Set(x.ogeler.map((o) => ikizAnahtari(o.ad))).size !== x.ogeler.length);
    return g ? `${kisa(g.ad)} grubunda aynı adlı iki seçenek` : null;
  };
  const ty = tekrar(yerel);
  const td = tekrar(dis);
  if (ty || td) return { tur: 'para', detay: [ty ? `kasada ${ty}` : `${kaynak} kopyada ${td}`] };
  // Seçim yapılmadan eklenen ürünün ücreti (satıştaki kural): tek seçimlik her grubun varsayılanı; isteğe bağlı grupta
  // Tükendi varsayılan yazılmaz
  const varsayilanUcret = (l: readonly IkizSecenekGrubu[]) =>
    l.reduce((t, g) => {
      if (g.tur !== 'single') return t;
      const v = g.ogeler.find((o) => o.varsayilan);
      return t + (v && !(v.tukendi && !g.zorunlu) ? v.fiyat : 0);
    }, 0);
  const vy = varsayilanUcret(yerel);
  const vd = varsayilanUcret(dis);
  if (vy !== vd) para.push(`seçim yapılmadan eklenince ek ücret kasada ${ek(vy)}, ${kaynak} kopyada ${ek(vd)}`);
  const D = new Map(dis.map((g) => [ikizAnahtari(g.ad), g]));
  const Y = new Set(yerel.map((g) => ikizAnahtari(g.ad)));
  // Yerelde olup siteli kopyada olmayan grup ve seçenekler tek maddede: ücretliler (satışı ve fiyatı etkiler) ve ücretsizler
  const eksikUcretli: string[] = [];
  const eksikUcretsiz: string[] = [];
  for (const g of yerel) {
    const h = D.get(ikizAnahtari(g.ad));
    if (!h) {
      const ucretliler = g.ogeler.filter((o) => o.fiyat > 0);
      // Tek seçenekli grup seçenekle aynı adı taşıyorsa ("Ekstra shot") ad bir kez yazılır
      const tek = ucretliler.length === 1 && g.ogeler.length === 1 && ikizAnahtari(ucretliler[0]!.ad) === ikizAnahtari(g.ad);
      if (tek) eksikUcretli.push(`${kisa(g.ad)} (${ek(ucretliler[0]!.fiyat)})`);
      else if (ucretliler.length) eksikUcretli.push(`${kisa(g.ad)} (${ucretliler.slice(0, 2).map((o) => `${kisa(o.ad)} ${ek(o.fiyat)}`).join(', ')}${ucretliler.length > 2 ? ', …' : ''})`);
      else eksikUcretsiz.push(kisa(g.ad));
      continue;
    }
    const grupUcretli = ucretli(g) || ucretli(h);
    if (g.tur !== h.tur || g.enCok !== h.enCok) (grupUcretli ? para : gorunum).push(`${kisa(g.ad)} grubunun seçim kuralı farklı`);
    // Zorunlu olan yanda ücretsiz seçenek yoksa o yanda her satışa ücret yazılır: iki yönde de ücret farkı
    if (g.zorunlu !== h.zorunlu) ((h.zorunlu ? !ucretsizVar(h) : !ucretsizVar(g)) ? para : gorunum).push(`${kisa(g.ad)} ${h.zorunlu ? `${kaynak} kopyada zorunlu` : `${kaynak} kopyada isteğe bağlı`}`);
    const ho = new Map(h.ogeler.map((o) => [ikizAnahtari(o.ad), o]));
    const go = new Set(g.ogeler.map((o) => ikizAnahtari(o.ad)));
    for (const o of g.ogeler) {
      const x = ho.get(ikizAnahtari(o.ad));
      if (!x) (o.fiyat > 0 ? eksikUcretli : eksikUcretsiz).push(`${kisa(g.ad)} grubunda ${kisa(o.ad)}${o.fiyat > 0 ? ` (${ek(o.fiyat)})` : ''}`);
      else if (x.fiyat !== o.fiyat) para.push(`${kisa(o.ad)} kasada ${ek(o.fiyat)}, ${kaynak} kopyada ${ek(x.fiyat)}`);
      else if (x.enCok !== o.enCok) (o.fiyat > 0 ? para : gorunum).push(`${kisa(o.ad)} en çok ${o.enCok} yerine ${x.enCok}`);
      else if (x.varsayilan !== o.varsayilan) gorunum.push(`${kisa(g.ad)} varsayılanı farklı`);
    }
    const fazla = h.ogeler.filter((o) => !go.has(ikizAnahtari(o.ad)));
    if (fazla.length) gorunum.push(`${kaynak} kopyada fazladan ${fazla.slice(0, 2).map((o) => kisa(o.ad)).join(', ')}${fazla.length > 2 ? ` ve ${fazla.length - 2} seçenek` : ''}`);
  }
  const liste = (l: string[]) => `${l.slice(0, 3).join(', ')}${l.length > 3 ? ` ve ${l.length - 3} seçenek daha` : ''}`;
  if (eksikUcretli.length) para.unshift(`yerelde olup ${kaynak} kopyada olmayan: ${liste(eksikUcretli)}`);
  if (eksikUcretsiz.length) gorunum.unshift(`yerelde olup ${kaynak} kopyada olmayan (ücretsiz): ${liste(eksikUcretsiz)}`);
  const fazlaGrup = dis.filter((g) => !Y.has(ikizAnahtari(g.ad)));
  // Siteli kopyada fazladan zorunlu grup, ücretsiz seçeneği yoksa her satışa ücret ekler
  const zorunluUcretli = fazlaGrup.filter((g) => g.zorunlu && !ucretsizVar(g));
  if (zorunluUcretli.length) para.push(`${kaynak} kopyada zorunlu ücretli ${zorunluUcretli.slice(0, 2).map((g) => kisa(g.ad)).join(', ')}`);
  const oteki = fazlaGrup.filter((g) => !zorunluUcretli.includes(g));
  if (oteki.length) gorunum.push(`${kaynak} kopyada fazladan ${oteki.slice(0, 3).map((g) => kisa(g.ad)).join(', ')}${oteki.some((g) => g.zorunlu) ? ' (zorunlu seçim sorulur)' : ''}`);
  if (para.length) return { tur: 'para', detay: [...para, ...gorunum] };
  if (gorunum.length) return { tur: 'gorunum', detay: gorunum };
  return { tur: 'ayni', detay: [] };
}

/**
 * Yalnız siteli kopyada fazladan seçenek (İKİZ-SEÇENEK B türü, sahibin kararı 8 Aralık 2026): yerel kopyanın her grubu
 * siteli kopyada aynı kuralla (tür, en çok seçim, zorunlu) ve her seçeneği aynı ek fiyat, en çok adet ve varsayılanla var;
 * siteli kopyada ayrıca grup ya da seçenek var ve fazladan grup isteğe bağlı ya da zorunluysa tek seçimlik ve varsayılanı
 * ücretsiz. Dokunulmazsa ücret aynı, kasiyer isterse ücretli seçeneği ekler (sitede ve Tuzla'da zaten böyle): satır
 * engellenmez, bilgi notu taşır. Değilse null (A: fark yok; C ya da öbür görünüm farkı: dikkat notu)
 */
export function yalnizFazlaSecenek(yerel: readonly IkizSecenekGrubu[], dis: readonly IkizSecenekGrubu[]): { adlar: string[]; ucretli: boolean; zorunlu: boolean } | null {
  // Ücret farkı, aynı adlı iki grup ya da seçenek, farklı seçimsiz ücret: B değildir
  if (secenekFarki(yerel, dis).tur !== 'gorunum') return null;
  const D = new Map(dis.map((g) => [ikizAnahtari(g.ad), g]));
  const Y = new Set(yerel.map((g) => ikizAnahtari(g.ad)));
  const adlar: string[] = [];
  let ucretli = false;
  let zorunlu = false;
  for (const g of yerel) {
    const h = D.get(ikizAnahtari(g.ad));
    if (!h || h.tur !== g.tur || h.enCok !== g.enCok || h.zorunlu !== g.zorunlu) return null;
    const ho = new Map(h.ogeler.map((o) => [ikizAnahtari(o.ad), o]));
    for (const o of g.ogeler) {
      const x = ho.get(ikizAnahtari(o.ad));
      if (!x || x.fiyat !== o.fiyat || x.enCok !== o.enCok || x.varsayilan !== o.varsayilan) return null;
    }
    const go = new Set(g.ogeler.map((o) => ikizAnahtari(o.ad)));
    const fazla = h.ogeler.filter((o) => !go.has(ikizAnahtari(o.ad)));
    if (!fazla.length) continue;
    adlar.push(`${h.ad} grubunda ${fazla.slice(0, 2).map((o) => o.ad).join(', ')}${fazla.length > 2 ? ` ve ${fazla.length - 2} seçenek` : ''}`);
    if (fazla.some((o) => o.fiyat > 0)) ucretli = true;
  }
  for (const h of dis) {
    if (Y.has(ikizAnahtari(h.ad))) continue;
    if (h.zorunlu) {
      // Zorunlu fazladan grup yalnız tek seçimlik ve varsayılanı ücretsizse: seçim yapılmadan eklenince ücretsiz varsayılan yazılır
      const v = h.ogeler.find((o) => o.varsayilan);
      if (h.tur !== 'single' || !v || v.fiyat !== 0) return null;
      zorunlu = true;
    }
    adlar.push(h.ad);
    if (h.ogeler.some((o) => o.fiyat > 0)) ucretli = true;
  }
  return adlar.length ? { adlar, ucretli, zorunlu } : null;
}

const buyukBasla = (s: string) => (s ? s.charAt(0).toLocaleUpperCase('tr-TR') + s.slice(1) : s);

/**
 * Seçenek farkının notu (içerikle; iki kopyada da içerik yoksa eski kimlik karşılaştırması, o zaman hep dikkat notu):
 * `uyari` dikkat notu (toplu uygulanmaz), `bilgi` engellemeyen bilgi (yalnız siteli kopyada fazladan seçenek)
 */
function secenekNotu(y: IkizUrunu, d: IkizUrunu, kaynak: string): { uyari?: string; bilgi?: string } {
  if (y.secenekIcerik && d.secenekIcerik) {
    const f = secenekFarki(y.secenekIcerik, d.secenekIcerik, kaynak);
    if (f.tur === 'ayni') return {};
    const b = f.tur === 'gorunum' ? yalnizFazlaSecenek(y.secenekIcerik, d.secenekIcerik) : null;
    if (b) {
      const adlar = `${b.adlar.slice(0, 4).join(', ')}${b.adlar.length > 4 ? ` ve ${b.adlar.length - 4} grup daha` : ''}`;
      const ek = [b.ucretli ? 'ücretli seçim isteğe bağlı' : 'hepsi ücretsiz', ...(b.zorunlu ? ['zorunlu seçimin varsayılanı ücretsiz'] : [])].join('; ');
      return { bilgi: `${buyukBasla(kaynak)} kopyada fazladan seçenek: ${adlar} (${ek})` };
    }
    const ozet = buyukBasla(f.detay.slice(0, 2).join('; ')) + (f.detay.length > 2 ? ` (+${f.detay.length - 2})` : '');
    return { uyari: f.tur === 'para' ? `Seçenekler farklı, ücret değişir. ${ozet}` : `Seçenekler farklı, ücret aynı. ${ozet}` };
  }
  return y.secenekler !== undefined && d.secenekler !== undefined && y.secenekler !== d.secenekler ? { uyari: 'Seçenekler farklı: kasada seçilebilenler ve ek fiyatları değişir' } : {};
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
   * Uygulanır ama dikkat (yalnız ekleme; yoksa alan yok): sipariş fişinin düştüğü yer değişir, yerel kopya Tükendi ya da
   * porsiyon sayaçlı, seçenekler farklı (siteli kopyada yalnız fazladan seçenek dışında), paket platformunun ürün eşlemesi
   * yerel kopyaya bağlı. Bu alan olan satır toplu uygulanmaz (`notsuzKesinler`)
   */
  uyari?: string;
  /**
   * Engellemeyen bilgi (8 Aralık 2026, yalnız ekleme; yoksa alan yok): kategori değişir, siteli kopyada fazladan seçenek
   * (`yalnizFazlaSecenek`). Toplu uygulamaya bakmaz. Bu sürümden önce bu notlar `uyari`ydı: eski kasa onları yine `uyari`
   * gönderir ve kasa da Uzaktan da o satırı dışarıda bırakır; yeni kasa `bilgi` gönderir, eski Uzaktan alanı düşürür ama
   * satırı kasa gibi seçer (uyarı yok)
   */
  bilgi?: string;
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
/**
 * Uzaktan'ın ikiz kartında tek dokunuşla giderilen dikkat notlarının başı (0.42.0): sipariş fişinin yeri ("Fişin yerini
 * eşitle", `urun.duzenle` istasyonu) ve paket platformu eşlemesi ("Paket eşlemesini siteli kopyaya taşı", `platform.ikiz`).
 * Not metni bu sürümden önce de aynıydı: eski kasanın notu da tanınır
 */
export const IKIZ_ISTASYON_NOTU = 'Sipariş fişi başka yere düşer';
export const IKIZ_PLATFORM_NOTU = 'Paket platformunun ürün eşlemesi yerel kopyaya bağlı';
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
export function ikizPlani(
  urunler: readonly IkizUrunu[],
  now: number,
  kapaliL: ReadonlySet<string> = new Set(),
): { plan: IkizPlani; degisiklikler: IkizDegisikligi[]; gruplar: IkizGrubu[] } {
  const satirlar: IkizSatiri[] = [];
  const degisiklikler: IkizDegisikligi[] = [];
  const gruplar: IkizGrubu[] = [];
  const ekle = (s: IkizSatiri, d: IkizDegisikligi[]) => {
    satirlar.push(s);
    gruplar.push({ satir: s, degisiklikler: s.durum === 'uygulanir' ? d : [] });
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
    // Vergi kodu (KP-6b): oran aynıyken de (Kenya'da muaf A ile sıfır oranlı C) fişteki ve Z'deki vergi satırı değişirdi
    const kodFarki = !kdvFarki && y.taxCode != null && d.taxCode != null && y.taxCode !== d.taxCode;
    if (fiyatFarki || kdvFarki || kodFarki) {
      const neden = [
        ...(fiyatFarki ? [`Fiyat farklı: kasada bugün ${yerelFiyat}, ${kaynak} kopyada ${ikizFiyat}`] : []),
        ...(kdvFarki ? [`KDV farklı: kasada %${y.kdvRate}, ${kaynak} kopyada %${d.kdvRate} (fişteki vergi ve yazarkasanın KDV kısmı değişirdi)`] : []),
        ...(kodFarki ? [`Vergi kodu farklı: kasada ${y.taxCode}, ${kaynak} kopyada ${d.taxCode} (fişteki ve Z'deki vergi satırı değişirdi)`] : []),
      ];
      const yap = [
        ...(fiyatFarki ? [`bu şubenin fiyatı Asil yönetim panelinde (Fiyatlar › Şube fiyatı) ${yerelFiyat} yapılmalı`] : []),
        ...(kdvFarki ? ['iki kopyanın KDV oranı eşitlenmeli'] : []),
        ...(kodFarki ? ['iki kopyanın vergi kodu eşitlenmeli'] : []),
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
    const sn = secenekNotu(y, d, kaynak);
    const uyarilar = [
      ...(y.istasyon !== undefined && d.istasyon !== undefined && y.istasyon !== d.istasyon ? [`${IKIZ_ISTASYON_NOTU}: kasada ${yerAdi(y.istasyon)}, ${kaynak} kopyada ${yerAdi(d.istasyon)}`] : []),
      // Kasada bugün Tükendi ya da porsiyonla satılan yerel kopya: siteli kopya satışa açık görünür, sayaç taşınmaz
      ...(y.satista === false ? [`Yerel kopya bugün satışta değil (Tükendi): ${kaynak} kopya satışa açık görünür`] : []),
      ...(y.porsiyon ? [`Yerel kopyada porsiyon sayacı var: ${kaynak} kopyaya taşınmaz`] : []),
      ...(sn.uyari ? [sn.uyari] : []),
      ...(y.platform ? [`${IKIZ_PLATFORM_NOTU}: platform siparişi gizli yerel kopyaya düşer (Yönetim › Paket platformları › Ürün eşleme'de ${kaynak} kopyaya bağlanmalı)`] : []),
    ];
    // Engellemeyen bilgi (sahibin kararı, 8 Aralık 2026): kategori yalnız satış ekranındaki sekmeyi ve rapordaki kategoriyi
    // değiştirir; siteli kopyada fazladan seçenekte dokunulmazsa ücret aynı
    const bilgiler = [
      ...(y.kategori !== undefined && d.kategori !== undefined && y.kategori !== d.kategori ? [`Kategori değişir: “${y.kategori ?? '-'}” → “${d.kategori ?? '-'}” (satış ekranındaki sekme ve rapordaki kategori)`] : []),
      ...(sn.bilgi ? [sn.bilgi] : []),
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
        ...(bilgiler.length ? { bilgi: bilgiler.join('. ') } : {}),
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
    gruplar,
  };
}

/** Planın bir satırı ve uygulamada ona düşen yazımlar (yalnız `uygulanir` satırında dolu; liste kesilmez) */
export interface IkizGrubu {
  satir: IkizSatiri;
  degisiklikler: IkizDegisikligi[];
}

// ─── Gün kapalıyken kendiliğinden uygulama (İKİZ-OTO) ────────────────────────

/**
 * Sahibin onayında her zaman hariç tutulan adlar (3 Ara onayı): adı benzer, ürünü başka. Bugün `ESLENMEZ` onları zaten
 * eşlemez; ileride eşleme kuralı değişse de kendiliğinden uygulanmazlar
 */
export const OTO_HARIC: readonly string[] = ['HİNDİ FÜME BAGEL', 'Limon Melisa'];
/** Onayda en çok bu kadar satır (bulutun komut gövdesi 8 KB) */
export const OTO_SATIR_EN_COK = IKIZ_SATIR_EN_COK;
/** Onay bu kadar süre geçerli: bir hafta içinde gün kapalı bir an yakalanmazsa düşer, yeniden verilir */
export const OTO_ONAY_OMRU_MS = 7 * 86_400_000;

/**
 * Kendiliğinden uygulamaya giren satırlar ve dışarıda kalan "Uygulanır" satırlarının nedeni. Yalnız adı birebir aynı
 * (`kesin`), dikkat notu (`uyari`) taşımayan ve hariç listesinde olmayan "Uygulanır" satırları girer; bilgi notu (`bilgi`)
 * engellemez. Fiyat ya da KDV farkı ve
 * "elle bakılmalı" satırlar zaten uygulanmaz (burada listelenmez). `haric`: onaydaki adlar (yerel ya da siteli kopyanın
 * adı; `OTO_HARIC` her zaman eklenir). Kasa uygulamada, Uzaktan önizlemede aynı kuralla seçer; elle "Uygula" da
 * (`elleSecimi`)
 */
export function otoSecimi(satirlar: readonly IkizSatiri[], haric: readonly string[] = []): IkizSecimi {
  return notsuzKesinler(satirlar, haric, 'Onayda hariç tutuldu');
}

/**
 * Elle "Uygula"nın satırları (4 Aralık 2026 akşam, kasa 0.33.1; özette `IkizOzeti.elleNotsuz`): kendiliğinden uygulamayla
 * aynı kural, sahibin hariç tuttukları yok (`OTO_HARIC` yine dışarıda). Dikkat notlu satır (sipariş fişinin yeri, Tükendi,
 * porsiyon, seçenekler ve ücret, paket platformu), elle eşlenen ad, sahibin kaldırdığı ve temizlenecek ürün toplu
 * uygulanmaz. Yalnız bilgi notu (`bilgi`: kategori, siteli kopyada fazladan seçenek) taşıyan satır uygulanır.
 * Dikkat notlu satır notun nedeni giderilince, elle eşlenen satır yerel kopyanın adı siteli kopyanınkiyle aynı yapılınca
 * (`kesin` olur) toplu uygulanır; ürünü elle gizleyip açmak Büyük boyu kapalı tutmaz (`BOY_KAPALI`'ye yalnız uygulama
 * yazar). `disarida` kartta nedene göre sayılır (`disaridaDokumu`). Parmak izi (`IkizPlani.iz`) bütün "Uygulanır"
 * satırlarındandır, bu seçim onu değiştirmez
 */
export function elleSecimi(satirlar: readonly IkizSatiri[]): IkizSecimi {
  return notsuzKesinler(satirlar, [], 'Her zaman hariç (adı benzer, ürünü başka)');
}

/**
 * Dışarıda kalan "Uygulanır" satırının nedeni: dikkat notu (KDV, istasyon ya da happy hour notu dahil), elle eşlenen ad,
 * sahibin kaldırdığı ürün, temizlenecek ürün, hariç tutulan ad
 */
export type IkizDisaridaGrubu = 'notlu' | 'elle' | 'kaldirma' | 'temizlik' | 'haric';

/** "Uygulanır" satırların toplu uygulanabilenleri ve dışarıda kalanların nedeni */
export interface IkizSecimi {
  secilen: IkizSatiri[];
  disarida: { satir: IkizSatiri; neden: string; grup: IkizDisaridaGrubu }[];
}

/** Büyük boyu kapanacak satırda elle yolun eksiği (yalnız uygulama `BOY_KAPALI`'ye yazar) */
const boyNotu = (s: IkizSatiri) => (s.lKapanir ? ' (ürünü elle gizleyip açmak Büyük boyu kapalı tutmaz)' : '');

function notsuzKesinler(satirlar: readonly IkizSatiri[], haric: readonly string[], haricNedeni: string): IkizSecimi {
  const haricler = new Set([...OTO_HARIC, ...haric].map(ikizAnahtari));
  const secilen: IkizSatiri[] = [];
  const disarida: IkizSecimi['disarida'] = [];
  for (const s of satirlar) {
    if (s.durum !== 'uygulanir') continue;
    const d: [IkizDisaridaGrubu, string] | null =
      s.tur === 'elle'
        ? ['elle', `Adı elle eşlendi: toplu uygulanmaz. Yerel kopyanın adı siteli kopyanınkiyle aynı yapılınca toplu uygulanır${boyNotu(s)}`]
        : s.tur !== 'kesin'
          ? s.tur === 'kaldir'
            ? ['kaldirma', 'Sahibin kaldırdığı ürün: toplu gizlenmez, ürün ürün gizlenir']
            : ['temizlik', 'Temizlenecek ürün: toplu gizlenmez, ürün ürün gizlenir']
          : haricler.has(ikizAnahtari(s.yerel)) || (s.ikiz != null && haricler.has(ikizAnahtari(s.ikiz)))
            ? ['haric', haricNedeni]
            : s.uyari
              ? ['notlu', `Dikkat notu var (sipariş fişinin yeri, Tükendi, porsiyon sayacı, seçenekler ya da paket platformu): toplu uygulanmaz; notun nedeni giderilince toplu uygulanır${boyNotu(s)}`]
              : /kdv farkl|happy hour|istasyon/i.test(s.not)
                ? ['notlu', `KDV, istasyon ya da happy hour notu var: toplu uygulanmaz; notun nedeni giderilince toplu uygulanır${boyNotu(s)}`]
                : null;
    if (d) disarida.push({ satir: s, neden: d[1], grup: d[0] });
    else secilen.push(s);
  }
  return { secilen, disarida };
}

const DISARIDA_ADI: Record<IkizDisaridaGrubu, string> = { notlu: 'dikkat notlu', elle: 'elle eşlenen', kaldirma: 'sahibin kaldırdığı', temizlik: 'temizlenecek', haric: 'hariç tutulan' };

/** Dışarıda kalanların nedene göre dökümü: "2 dikkat notlu, 1 elle eşlenen, 1 temizlenecek" (yoksa boş metin) */
export function disaridaDokumu(disarida: IkizSecimi['disarida']): string {
  const say = new Map<IkizDisaridaGrubu, number>();
  for (const d of disarida) say.set(d.grup, (say.get(d.grup) ?? 0) + 1);
  return (Object.keys(DISARIDA_ADI) as IkizDisaridaGrubu[])
    .filter((g) => say.get(g))
    .map((g) => `${say.get(g)} ${DISARIDA_ADI[g]}`)
    .join(', ');
}

/**
 * Bekleyen kendiliğinden uygulama onayı varken elle "Uygula" (arayüz, bulut ve kasa aynı metni yazar). Onayı geri çekmeyi
 * önermez: eski kasada geri çekmek düğmeyi yine açmaz (`IKIZ_ELLE_KASA_ESKI`) ve o geceki kendiliğinden uygulamayı iptal
 * eder
 */
export const IKIZ_ONAY_BEKLIYOR = 'Kendiliğinden uygulama onaylı: kasa gün kapalı olduğu ilk anda onaylı satırları kendisi uygular. O zamana dek elle “Uygula” kapalı';

/**
 * Özetinde `elleNotsuz` olmayan (0.33.1'den eski) kasada elle "Uygula": o kasa dikkat notlu, elle eşlenen, kaldırma ve
 * temizlik satırlarını da yazardı. Arayüz düğmeyi kapatır, bulut 409 `kasa_eski` ile reddeder (aynı metin). Ürünü elle
 * gizleyip açmak Büyük boyu kapalı tutmaz (`BOY_KAPALI`'ye yalnız uygulama yazar; sahibin kararı: boylar bugünküyle aynı).
 * Güncellemenin ne zaman geleceğini söylemez: kasa Merkez'de "Otomatik"te gün sonunda kendisi alır, "Ben gönderince"de
 * ya da sürümü sabitlenmişken kendiliğinden almaz
 */
export const IKIZ_ELLE_KASA_ESKI = 'Kasa eski sürümde: elle “Uygula” kasa güncellenince açılır. Kasa yeni sürümü gün kapalıyken kurar; ne zaman alacağı Merkez’deki güncelleme ayarına bağlıdır. O zamana dek ikiz ürünleri elle gizleyip açmayın: Büyük boy kapalı kalmaz';

/** Onay beklerken elle "Uygula"nın nedeni; kasa ayrıca eskiyse ikinci cümle (onay düşünce düğme açılmaz) */
export const ikizOnayNedeni = (kasaEski: boolean) => (kasaEski ? `${IKIZ_ONAY_BEKLIYOR}. ${IKIZ_ELLE_KASA_ESKI}` : IKIZ_ONAY_BEKLIYOR);

/** Sahibin bekleyen onayı (Uzaktan özeti; seçilen satırların kimlikleri kasada kalır) */
export interface IkizOtoOnayi {
  at: number;
  /** Onaylayan ("Uzaktan (e-posta)") */
  kim: string;
  /** Onaylanan listenin parmak izi (`IkizPlani.iz`) */
  iz: string;
  /** Kendiliğinden uygulanacak satır sayısı */
  satir: number;
  /** Onayda hariç tutulan adlar (sahibin seçtikleri ve `OTO_HARIC`) */
  haric: string[];
}

/** Son kendiliğinden uygulamanın (ya da uygulanmamasının) sonucu */
export interface IkizOtoSonucu {
  at: number;
  durum: 'uygulandi' | 'uygulanmadi';
  /** Sade Türkçe sonuç: kaç satır, yedek, neden uygulanmadı */
  mesaj: string;
  /** Uygulanan satırlar ("AMERICANO → Americano"); uygulanmadıysa boş */
  adlar: string[];
  /** Onayı veren */
  kim: string;
}

/** Uzaktan özetinin `oto` alanı: yeni kasa her zaman gönderir (eski kasa göndermez: kart onay düğmesini göstermez) */
export interface IkizOtoDurumu {
  onay: IkizOtoOnayi | null;
  sonuc: IkizOtoSonucu | null;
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
  /** Gün kapalıyken kendiliğinden uygulama (İKİZ-OTO, yalnız ekleme): bekleyen onay ve son sonuç */
  oto?: IkizOtoDurumu;
  /**
   * Yetenek (0.33.1, yalnız ekleme; yalnız `true`): kasa elle "Uygula"da yalnız notsuz kesin satırları yazar
   * (`elleSecimi`). Eski kasa göndermez ve bütün "Uygulanır" satırlarını yazar: bulut ona elle `uygula` göndermez (409
   * `kasa_eski`), arayüz düğmeyi kapatır ve "yalnız notsuz satırlar" demez. Kuru çalıştırma, geri alma ve İKİZ-OTO bu
   * alana bakmaz
   */
  elleNotsuz?: true;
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
        ...(typeof r.bilgi === 'string' && r.bilgi ? { bilgi: metin(r.bilgi, 300)! } : {}),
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
  const oto = otoTemiz(v.oto);
  return { aday: v.aday, plan, uygulama, geri, ...(oto ? { oto } : {}), ...(v.elleNotsuz === true ? { elleNotsuz: true as const } : {}) };
}

const metinler = (v: unknown, en: number, max: number): string[] => (Array.isArray(v) ? v.slice(0, en).map((x) => metin(x, max)).filter((x): x is string => !!x) : []);

function otoTemiz(v: unknown): IkizOtoDurumu | undefined {
  if (!kayit(v)) return undefined;
  const o = v.onay;
  const onay: IkizOtoOnayi | null =
    kayit(o) && sayi(o.at) && typeof o.kim === 'string' && typeof o.iz === 'string' && sayi(o.satir)
      ? { at: o.at, kim: metin(o.kim, 120) ?? '', iz: o.iz.slice(0, 20), satir: o.satir, haric: metinler(o.haric, 40, 80) }
      : null;
  const r = v.sonuc;
  const sonuc: IkizOtoSonucu | null =
    kayit(r) && sayi(r.at) && (r.durum === 'uygulandi' || r.durum === 'uygulanmadi') && typeof r.mesaj === 'string'
      ? { at: r.at, durum: r.durum, mesaj: metin(r.mesaj, 400) ?? '', adlar: metinler(r.adlar, OTO_SATIR_EN_COK, 170), kim: metin(r.kim, 120) ?? '' }
      : null;
  return { onay, sonuc };
}

/**
 * Uzaktan özetinin bayt sınırı. Bulut kasanın bütün özetini 64 KB'a kadar saklar (api/_kontrol.ts `DURUM_EN_COK`); ikiz
 * listesi onun bir parçası, sınırı aşarsa özetin tamamı (gün, personel) eskide kalırdı. Liste bu bütçeye sığdırılır;
 * kasa ayrıca özetin geri kalanını ölçüp bütçeyi ona göre daraltır (server/sync/kontrol.ts `ikizAlani`).
 * 40 KB'tı: Marina'nın 6 Aralık listesi (101 satır, satır başı ~445 bayt) sığmadı, son 11 satır Uzaktan'a ulaşmadı ve
 * kendiliğinden uygulama onayı kilitli kaldı. Özetin geri kalanı ~5 KB (personel, roller, ayarlar): 56 KB ~125 satır taşır
 */
export const IKIZ_OZET_EN_COK_BAYT = 56 * 1024;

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
