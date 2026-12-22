/**
 * Mağaza aramasının eşanlamlıları: ürün adları ve renkler tedarikçi dosyasındaki gibi Türkçe durur, İngilizce yazan kasiyer
 * onları yine bulur ("towel" → "Havlu", "blue mug" → rengi Mavi olan "Kupa"). Tablo YALNIZ aramaya yardım eder; hiçbir ekranda,
 * fişte ya da yanıtta gösterilmez, ürünün adını ve rengini değiştirmez.
 *
 * Tek yönlüdür (İngilizce → Türkçe) ve yalnız dili Türkçe olmayan mağaza şubesinde çalışır (`magazaEsanlamlari`). Kafenin
 * sözlüğü (shared/urun-arama.ts `TR_EN`) ayrıdır ve değişmez. Saf modül; Asil yönetim panelinin ürün araması bu dosyanın
 * kopyasını kullanabilir.
 *
 * Yazım: anahtar tekil, küçük harfli İngilizce sözcük ya da en çok üç sözcüklü ifade; değer `fold`'lu Türkçe kökler, seçenekler
 * `|` ile. Kök adın bir sözcüğünün BAŞINDA aranır ("havlu" → "Havlusu"), sondaki k ve p yumuşayabilir ("tabak" → "Tabağı",
 * "dolap" → "Dolabı"); üç ve daha az harfli kök yalnız aynen eşleşir ("gri" "Grid"i bulmaz).
 */
import { type SubeProfili, VARSAYILAN_PROFIL } from './profil.js';
import { fold, KARSILIK_AYNEN, similarTokens } from './urun-arama.js';

/** Ürün türü, yer, biçim ve parça sözcükleri: yalnız adda ve kısa adda aranır */
const URUN: Record<string, string> = {
  // Havlu ve banyo
  towel: 'havlu', 'bath towel': 'banyo havlu', 'hand towel': 'el havlu|yuz havlu', 'face towel': 'yuz havlu', 'beach towel': 'plaj havlu',
  'kitchen towel': 'mutfak havlu|kurulama', 'tea towel': 'kurulama|mutfak havlu', 'dish towel': 'kurulama|mutfak havlu',
  bath: 'banyo', bathroom: 'banyo', beach: 'plaj', face: 'yuz', hand: 'el', foot: 'ayak', shower: 'dus', toilet: 'tuvalet|klozet',
  bathrobe: 'bornoz', robe: 'bornoz', mat: 'paspas', 'bath mat': 'banyo paspas', bathmat: 'banyo paspas', 'door mat': 'kapi paspas|kapi onu',
  doormat: 'kapi paspas|kapi onu', soap: 'sabun', 'soap dispenser': 'sivi sabun|sabunluk', 'soap dish': 'sabunluk|kati sabun', brush: 'firca',
  slipper: 'terlik', laundry: 'kirli|camasir', hamper: 'kirli|camasir',
  // Yatak ve ev tekstili
  'duvet cover': 'nevresim', 'quilt cover': 'nevresim', duvet: 'nevresim|yorgan', quilt: 'yorgan|pike', comforter: 'yorgan', bedding: 'nevresim|yatak|uyku',
  'bed linen': 'nevresim|carsaf', 'bed set': 'nevresim|yatak', sheet: 'carsaf', bedsheet: 'carsaf', 'bed sheet': 'carsaf', 'fitted sheet': 'lastikli',
  fitted: 'lastikli', pillow: 'yastik', pillowcase: 'yastik kilif', 'pillow case': 'yastik kilif', 'pillow cover': 'yastik kilif', cushion: 'kirlent|yastik|minder',
  'cushion cover': 'kirlent', cover: 'kilif|ortu', case: 'kilif', blanket: 'battaniye', throw: 'battaniye|sal|sali', shawl: 'sal|sali',
  bedspread: 'yatak ortu|pike', 'bed spread': 'yatak ortu|pike', 'bed cover': 'yatak ortu|pike', coverlet: 'pike|yatak ortu', bed: 'yatak', mattress: 'yatak|alez',
  'mattress protector': 'alez|yatak koruyucu', sofa: 'koltuk', couch: 'koltuk', armchair: 'koltuk', curtain: 'perde', carpet: 'hali|kilim', rug: 'hali|kilim',
  pyjama: 'pijama', pajama: 'pijama', nightgown: 'gecelik', trousseau: 'ceyiz', dowry: 'ceyiz', cloth: 'bez|bezi|ortu', 'cleaning cloth': 'bez|bezi',
  // Sofra ve mutfak
  plate: 'tabak', dish: 'tabak|kase', saucer: 'cay tabak|kahve tabak', 'dinner plate': 'yemek tabak|servis tabak', 'serving plate': 'servis tabak|sunum',
  'dessert plate': 'tatli tabak|pasta tabak', 'cake plate': 'pasta tabak', 'soup plate': 'corba|derin tabak', platter: 'sunum|kayik', serving: 'servis|sunum',
  bowl: 'kase', mug: 'kupa', cup: 'fincan|bardak|kupa', teacup: 'cay fincan|cay bardak', glass: 'bardak|kadeh|cam|camli', tumbler: 'bardak', goblet: 'kadeh',
  jug: 'surahi', pitcher: 'surahi', carafe: 'surahi|karaf', jar: 'kavanoz', 'cookie jar': 'kurabiyelik', 'biscuit jar': 'kurabiyelik', bottle: 'sise|matara',
  flask: 'termos|matara', thermos: 'termos', teapot: 'caydanlik|demlik', kettle: 'caydanlik', 'tea pot': 'caydanlik|demlik', 'coffee pot': 'cezve',
  pot: 'tencere', saucepan: 'tencere', cookware: 'tencere|tava', pan: 'tava|sahan|tencere', 'frying pan': 'tava|sahan', lid: 'kapak', lidded: 'kapakli',
  tray: 'tepsi', 'baking tray': 'firin', 'baking dish': 'firin', 'oven dish': 'firin', oven: 'firin', cutlery: 'catal|kasik', flatware: 'catal|kasik',
  silverware: 'catal|kasik', fork: 'catal', spoon: 'kasik', teaspoon: 'cay kasik', tablespoon: 'yemek kasik', knife: 'bicak', knives: 'bicak',
  board: 'tahta', 'cutting board': 'kesme tahta', 'chopping board': 'kesme tahta', 'sugar bowl': 'sekerlik', 'spice jar': 'baharatlik', spice: 'baharat',
  'salt shaker': 'tuzluk', 'sauce boat': 'sosluk', 'sauce bowl': 'sosluk', 'gravy boat': 'sosluk', sauce: 'sos|sosluk', 'snack bowl': 'cerezlik', snack: 'cerez',
  'milk jug': 'sutluk', creamer: 'sutluk', 'cake stand': 'pasta sunum|kek fanus|kek stand', cake: 'pasta|kek', cookie: 'kurabiye', biscuit: 'kurabiye', sugar: 'seker',
  soup: 'corba', salad: 'salata', breakfast: 'kahvalti', dinner: 'yemek', 'dinner set': 'yemek takim|yemek set', dinnerware: 'yemek takim|tabak',
  tableware: 'tabak|yemek takim', crockery: 'tabak', coffee: 'kahve', tea: 'cay', water: 'su', milk: 'sut', wine: 'sarap', whisky: 'viski', whiskey: 'viski',
  champagne: 'sampanya', 'ice cream': 'dondurma', 'soft drink': 'mesrubat', drink: 'mesrubat|icecek', apron: 'onluk', glove: 'eldiven', mitt: 'eldiven',
  table: 'masa|sehpa', tablecloth: 'masa ortu', 'table cloth': 'masa ortu', 'table cover': 'masa ortu', placemat: 'amerikan servis|supla',
  'place mat': 'amerikan servis|supla', coaster: 'bardak alt', napkin: 'pecete', 'napkin holder': 'pecetelik', kitchen: 'mutfak',
  egg: 'yumurta', bread: 'ekmek', oil: 'yag|yaglik', vinegar: 'sirke', mould: 'kalip', mold: 'kalip', strainer: 'suzgec', grater: 'rende', peeler: 'soyacak',
  squeezer: 'sikacak', juicer: 'sikacak',
  // Ev, dekor, saklama
  lamp: 'abajur|lamba', lampshade: 'abajur', light: 'lamba|aydinlatma', clock: 'saat', watch: 'saat', wall: 'duvar', door: 'kapi', vase: 'vazo', frame: 'cerceve',
  candle: 'mum|mumu|mumlar', 'candle holder': 'mumluk|samdan', candleholder: 'mumluk|samdan', candlestick: 'mumluk|samdan', scented: 'kokulu', scent: 'koku',
  perfume: 'parfum', fragrance: 'koku|parfum', 'room spray': 'oda koku|oda parfum|oda sprey', 'air freshener': 'oda koku|oda parfum', diffuser: 'cubuklu|difuzor',
  cologne: 'kolonya', room: 'oda', figurine: 'biblo', ornament: 'biblo|dekoratif', statue: 'biblo|heykel', trinket: 'biblo', mirror: 'ayna', 'side table': 'sehpa',
  'coffee table': 'sehpa', stool: 'tabure|puf', chair: 'sandalye', box: 'kutu', basket: 'sepet', bin: 'cop', dustbin: 'cop', 'trash can': 'cop', bucket: 'kova',
  storage: 'saklama|organizer', container: 'saklama', organiser: 'organizer|duzenleyici', organizer: 'duzenleyici', hanger: 'aski', hook: 'aski', shelf: 'raf|rafi',
  shelves: 'raf|rafi', suitcase: 'valiz|bavul', luggage: 'valiz|bavul', bag: 'canta|kese', pouch: 'kese', umbrella: 'semsiye',
  lantern: 'fener', 'wind chime': 'ruzgar can', picnic: 'piknik', body: 'vucut', gel: 'jel', sink: 'lavabo', detergent: 'deterjan', softener: 'yumusatici',
  'stain remover': 'leke', wiper: 'silecek', squeegee: 'silecek', sweeper: 'girgir',
  // Kişi, biçim, ölçü, takım
  double: 'cift', single: 'tek', woman: 'kadin', women: 'kadin', lady: 'kadin', ladies: 'kadin', man: 'erkek', men: 'erkek', kid: 'cocuk', child: 'cocuk',
  children: 'cocuk', baby: 'bebek', large: 'buyuk', big: 'buyuk', small: 'kucuk|mini', medium: 'orta', round: 'yuvarlak', square: 'kare',
  rectangle: 'dikdortgen', rectangular: 'dikdortgen', deep: 'derin', plain: 'duz', printed: 'baskili', patterned: 'desenli|baskili', embroidered: 'nakisli|islemeli',
  striped: 'cizgili', lace: 'dantel', fringed: 'sacakli', ruffled: 'firfirli', quilted: 'kapitone', divided: 'bolmeli', set: 'takim', piece: 'parca', pc: 'parca',
};

/** Renk ve malzeme: adda, kısa adda ve nitelik değerlerinde (Colour, Material) aranır */
const NITELIK: Record<string, string> = {
  white: 'beyaz', black: 'siyah', blue: 'mavi', navy: 'lacivert', 'navy blue': 'lacivert', 'dark blue': 'lacivert|koyu mavi', grey: 'gri', gray: 'gri',
  'dark grey': 'antrasit|koyu gri', 'dark gray': 'antrasit|koyu gri', charcoal: 'antrasit|fume', anthracite: 'antrasit', smoke: 'fume', smoked: 'fume',
  beige: 'bej', cream: 'krem|ekru', ivory: 'ekru|krem', ecru: 'ekru', 'off white': 'ekru|kirik beyaz', pink: 'pembe|pudra', powder: 'pudra', blush: 'pudra',
  fuchsia: 'fusya', red: 'kirmizi', burgundy: 'bordo', maroon: 'bordo', claret: 'bordo', plum: 'murdum', purple: 'mor|murdum', violet: 'mor', lilac: 'lila',
  lavender: 'lavanta|lila', green: 'yesil', khaki: 'haki', turquoise: 'turkuaz', teal: 'petrol|turkuaz', yellow: 'sari', mustard: 'hardal',
  orange: 'turuncu|portakal', brown: 'kahverengi', tan: 'taba', taupe: 'vizon', mink: 'vizon', gold: 'altin', golden: 'gold|altin', silver: 'gumus',
  bronze: 'bronz', copper: 'bakir', salmon: 'somon', coral: 'mercan|somon', terracotta: 'kiremit', brick: 'kiremit', earth: 'toprak', bone: 'kemik',
  clear: 'seffaf', transparent: 'seffaf', natural: 'naturel|dogal', colourful: 'renkli', colorful: 'renkli', multicolour: 'renkli', multicolor: 'renkli',
  multicoloured: 'renkli', multicolored: 'renkli', coloured: 'renkli', colored: 'renkli', standard: 'standart', light: 'acik', dark: 'koyu', rose: 'gul',
  cotton: 'pamuk', satin: 'saten', sateen: 'saten', linen: 'keten', velvet: 'kadife', silk: 'ipek', wool: 'yun|yunlu', ceramic: 'seramik', porcelain: 'porselen',
  glass: 'cam|camli', bamboo: 'bambu', wood: 'ahsap', wooden: 'ahsap', steel: 'celik', 'stainless steel': 'celik|paslanmaz', stone: 'tas', marble: 'mermer',
  granite: 'granit', plastic: 'plastik', leather: 'deri', iron: 'demir|dokum', 'cast iron': 'dokum', fleece: 'polar|wellsoft',
};

/** Tablonun kökleri: her seçenek, hepsi bulunması gereken köklerin listesi */
const coz = (tablo: Record<string, string>) => new Map(Object.entries(tablo).map(([en, tr]) => [en, tr.split('|').map((s) => s.split(' '))]));
const URUN_KOK = coz(URUN);
const NITELIK_KOK = coz(NITELIK);
/** Bir ifadede en çok bu kadar sözcük */
const IFADE_EN_COK = Math.max(...[...URUN_KOK.keys(), ...NITELIK_KOK.keys()].map((k) => k.split(' ').length));
/** Sorguda anlam taşımayan sözcükler ("cover for sofa"); sorgu yalnız bunlardan oluşuyorsa atılmaz */
const DOLGU = new Set(['a', 'an', 'and', 'for', 'in', 'of', 'the', 'with']);

/** Türkçe eşanlamlılar bu şubede aransın mı: dili Türkçe olmayan mağaza (kafe ve Türkçe mağaza bugünkü gibi) */
export const magazaEsanlamlari = (p: Pick<SubeProfili, 'isTuru' | 'dil'>): boolean => p.isTuru === 'perakende' && p.dil !== VARSAYILAN_PROFIL.dil;

/** İngilizce çoğulun tekili ("towels" → "towel", "glasses" → "glass", "dishes" → "dish"); çoğul değilse aynısı */
export function tekil(w: string): string {
  if (w.length <= 3 || !w.endsWith('s') || /(ss|us|is)$/.test(w)) return w === 'pcs' ? 'pc' : w;
  if (/(ss|sh|ch|x)es$/.test(w)) return w.slice(0, -2);
  return w.slice(0, -1);
}

/** Sorgunun bir parçası (sözcük ya da tablodaki ifade) ve ürün adında, nitelikte aranacak Türkçe kökleri */
export interface AramaParcasi {
  /** Yazıldığı gibi, katlanmış */
  yazilan: string[];
  tekil: string[];
  urun: string[][];
  nitelik: string[][];
}

/** Sorguyu parçalara böler: en uzun ifade önce ("blue duvet covers" → "blue" + "duvet cover") */
export function aramaParcalari(q: string): AramaParcasi[] {
  const hepsi = similarTokens(fold(q));
  const anlamli = hepsi.filter((w) => !DOLGU.has(w));
  const ws = anlamli.length ? anlamli : hepsi;
  const out: AramaParcasi[] = [];
  for (let i = 0; i < ws.length; ) {
    let n = Math.min(IFADE_EN_COK, ws.length - i);
    for (; n > 1; n--) {
      const k = ws.slice(i, i + n).map(tekil).join(' ');
      if (URUN_KOK.has(k) || NITELIK_KOK.has(k)) break;
    }
    const yazilan = ws.slice(i, i + n);
    const t = yazilan.map(tekil);
    const bul = (m: Map<string, string[][]>) => m.get(yazilan.join(' ')) ?? m.get(t.join(' ')) ?? [];
    out.push({ yazilan, tekil: t, urun: bul(URUN_KOK), nitelik: bul(NITELIK_KOK) });
    i += n;
  }
  return out;
}

/** Aranan ürünün katlanmış sözcükleri (server/services/urun-katalogu.ts arama dizini) */
export interface MagazaSatiri {
  /** Ad, kısa ad, kodlar ve nitelik değerleri tek metin */
  icerik: string;
  /** Ad ve kısa adın sözcükleri */
  sozcukler: string[];
  /** Nitelik değerlerinin sözcükleri */
  nitelikler: string[];
  /** Kategori yolunun sözcükleri (panelden İngilizce gelir) */
  kategori: string[];
}

/** Kök sözcüklerden birinin başında mı; sondaki k ve p yumuşayabilir */
function kokVar(kok: string, sozcukler: string[]): boolean {
  if (kok.length <= KARSILIK_AYNEN) return sozcukler.includes(kok);
  const yumusak = kok.endsWith('k') ? `${kok.slice(0, -1)}g` : kok.endsWith('p') ? `${kok.slice(0, -1)}b` : null;
  return sozcukler.some((t) => t.startsWith(kok) || (yumusak !== null && t.startsWith(yumusak)));
}

/**
 * Sorgunun HER parçası üründe karşılık buluyor mu: yazıldığı gibi ya da tekili bir sözcüğün başında (iki ve daha az harf ya
 * da rakam yalnız tam sözcük: "6" barkodun içindeki 6'yı bulmaz; rakamlı uzun sözcük kodların içinde de), Türkçe eşanlamlısı ya
 * da (`kategoriyle`) kategori yolunda. Ürün sözcüğü nitelikte aranmaz ("coffee" rengi Kahverengi olan ürünü getirmesin)
 */
export function magazaEslesir(parcalar: AramaParcasi[], u: MagazaSatiri, kategoriyle: boolean): boolean {
  const hepsi = [...u.sozcukler, ...u.nitelikler];
  const basinda = (w: string, sozcukler: string[]) => (w.length <= 2 ? sozcukler.includes(w) : sozcukler.some((t) => t.startsWith(w)));
  return (
    parcalar.length > 0 &&
    parcalar.every(
      (p) =>
        p.yazilan.every((w) => basinda(w, hepsi) || (w.length > 2 && /\d/.test(w) && u.icerik.includes(w))) ||
        p.tekil.every((w) => basinda(w, hepsi)) ||
        p.urun.some((s) => s.every((k) => kokVar(k, u.sozcukler))) ||
        p.nitelik.some((s) => s.every((k) => kokVar(k, hepsi))) ||
        (kategoriyle && p.tekil.every((w) => w.length > 2 && basinda(w, u.kategori))),
    )
  );
}

/**
 * Sorgunun bütün sözcükleri tabloda mı: öyleyse sözcüğün ORTASINDA kalan yazılışlar ("bag" → "Tabağı", "bin" → "Robin")
 * aranan ürün değildir, eşanlamlılardan sonra gelir
 */
export const hepsiTabloda = (parcalar: AramaParcasi[]): boolean => parcalar.length > 0 && parcalar.every((p) => p.urun.length > 0 || p.nitelik.length > 0);
