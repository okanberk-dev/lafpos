/**
 * Etiket yazıcısını tanıma (saf; sunucu ve arayüz birlikte kullanır). Yazıcı kendini iki yerden anlatır: USB'den okunan
 * IEEE 1284 kimliği (`kimlikCoz`) ve Windows'taki kuyruğunun adı ile sürücüsü. Sınıfı **önce model tablosu** söyler;
 * kimliğin komut listesi (`CMD`) yalnız yazıcının dilini seçer, iki kipli, fiş ya da bilinmeyen bir modeli hiçbir zaman
 * "kesin etiket yazıcısı" yapmaz.
 *
 * Bugünkü kullanımı fiş yazıcısının korunması (server/lib/yazici.ts `etiketYaziciAdlari`): mağaza kasasına etiket yazıcısı
 * takılınca fişler ona gitmez. Desen eklerken: fiş yazıcısını etiket yazıcısı sayan bir desen o kasada kendiliğinden fişi
 * durdurur, emin olunmayan model tabloya yazılmaz (`bilinmiyor` kalır, bugünkü seçim sürer)
 */

/** Yazıcının anladığı etiket dili */
export type EtiketDili = 'TSPL' | 'ZPL';

/**
 * Tablodaki sınıf: `etiket` (yalnız etiket basar), `iki_kipli` (etiket de fiş de basar), `fis` (fiş yazıcısı),
 * `desteklenmiyor` (yalnız etiket basar ama AsilPOS'un dilini ya da çözünürlüğünü bilmediği yazıcı)
 */
export type EtiketModelTuru = 'etiket' | 'iki_kipli' | 'fis' | 'desteklenmiyor';

export interface EtiketModeli {
  /** Satırın örneği (belge ve test): kendi deseninden başka satıra düşmez */
  ornek: string;
  desen: RegExp;
  tur: EtiketModelTuru;
  /** Modelin bilinen dili; kimliğin komut listesi bir dil sayıyorsa o geçer */
  dil?: EtiketDili;
  /** Desteklenmeyenin nedeni: yazıcının dili ya da çözünürlüğü (bugün yalnız 203 dpi) */
  neden?: 'dil' | 'cozunurluk';
}

/** Yukarıdan aşağı, ilk tutan satır. Metin `üretici model` ya da Windows sürücüsünün ve kuyruğunun adıdır */
export const ETIKET_MODELLERI: readonly EtiketModeli[] = [
  // Xprinter: 4 inçlikler yalnız etiket (üç ve dört haneli 4 serisi, H500, DT108B, TT); 2 ve 3 inçlik "B" modelleri fiş
  // kipine de geçer; kalanlar fiş yazıcısı. G4, P4, H6 ve beş haneli modeller doğrulanmadı, tabloda yok
  { ornek: 'Xprinter XP-H500E', desen: /\bXP[- ]?(?:H500E[CR]?|TT434B)\b/i, tur: 'desteklenmiyor', neden: 'cozunurluk' },
  { ornek: 'Xprinter XP-420B', desen: /\bXP[- ]?(?:(?:D|DT|H|T)?4\d{2,3}|H500|DT108B|TT(?:42\d|437))[A-Z]{0,2}\b/i, tur: 'etiket', dil: 'TSPL' },
  { ornek: 'Xprinter XP-365B', desen: /\bXP[- ]?(?:D|DT|P|T)?[23]\d\dB[A-Z]?\b/i, tur: 'iki_kipli', dil: 'TSPL' },
  { ornek: 'Xprinter XP-80C', desen: /\bXP[- ]?(?:(?:58|76|80|90)(?!\d)|T(?:58|80|260|890)|[ACFKNQSV]\d{2,3})/i, tur: 'fis' },
  // TSC
  { ornek: 'TSC TE200', desen: /\bTSC\b.*\b(?:TE2\d\d|TC2\d\d|TH2\d\d|TX2\d\d|DA2\d\d|ML24\d|MH24\d|MB24\d)/i, tur: 'etiket', dil: 'TSPL' },
  { ornek: 'TSC TTP-244 Pro', desen: /\bT(?:TP|DP)[- ]?2[24]\d/i, tur: 'etiket', dil: 'TSPL' },
  { ornek: 'TSC TE300', desen: /\bTSC\b.*\b(?:TE3\d\d|TC3\d\d|TH3\d\d|TX[36]\d\d|DA3\d\d|ML34\d|MH[36]4\d|MB34\d)/i, tur: 'desteklenmiyor', neden: 'cozunurluk' },
  { ornek: 'TSC TTP-345', desen: /\bT(?:TP|DP)[- ]?34\d/i, tur: 'desteklenmiyor', neden: 'cozunurluk' },
  // Zebra: çözünürlük adında yazar ("ZDesigner ZD421-300dpi ZPL"); eski LP/TLP'nin Z'siz modelleri yalnız EPL bilir
  { ornek: 'ZDesigner ZD421-300dpi ZPL', desen: /\b(?:ZEBRA|ZDESIGNER|ZTC)\b.*(?:[36]00 ?DPI|\bG[KX]430)/i, tur: 'desteklenmiyor', neden: 'cozunurluk' },
  { ornek: 'ZDesigner LP 2844-Z', desen: /\b(?:ZEBRA|ZDESIGNER|ZTC)\b.*\bT?LP ?28[24]4(?:-?Z\b| PLUS\b)/i, tur: 'etiket', dil: 'ZPL' },
  { ornek: 'Zebra LP2844', desen: /\b(?:ZEBRA|ZDESIGNER|ZTC)\b.*\bT?LP ?28[24]4/i, tur: 'desteklenmiyor', neden: 'dil' },
  { ornek: 'Zebra Technologies ZTC ZD220-203dpi ZPL', desen: /\b(?:ZEBRA|ZDESIGNER|ZTC)\b.*\b(?:ZD[2-7]\d\d|G[CKX]4[12]0|ZT[1-4]\d\d|ZP[45]\d\d)/i, tur: 'etiket', dil: 'ZPL' },
  // HPRT
  { ornek: 'HPRT HT300', desen: /\bHPRT\b.*\b(?:HT[13]00|SL4[12])/i, tur: 'etiket', dil: 'TSPL' },
  { ornek: 'HPRT HT330', desen: /\bHPRT\b.*\bHT[13]30/i, tur: 'desteklenmiyor', neden: 'cozunurluk' },
  { ornek: 'HPRT LPQ80', desen: /\bLPQ ?(?:58|80)/i, tur: 'iki_kipli', dil: 'TSPL' },
  { ornek: 'HPRT TP808', desen: /\bHPRT\b.*\b(?:TP|POS)[- ]?\d/i, tur: 'fis' },
  // Rongta
  { ornek: 'Rongta RP410', desen: /\bRP[- ]?4[0-2]\d/i, tur: 'etiket', dil: 'TSPL' },
  { ornek: 'Rongta RP326', desen: /\bRP[- ]?(?:58|80|3[23]\d|8\d\d)/i, tur: 'fis' },
  // Gprinter: ikinci hanesi 2 olan 203 dpi, 3 olan 300 dpi. Fiş yazıcısının adı kâğıt eniyle başlar (58, 80); GP-H420F ve
  // GP-H430F doğrulanmadı, tabloda yok
  { ornek: 'Gprinter GP-1324D', desen: /\bGP[- ]?1[1-6]2\d/i, tur: 'etiket', dil: 'TSPL' },
  { ornek: 'Gprinter GP-1134T', desen: /\bGP[- ]?1[1-6]3\d/i, tur: 'desteklenmiyor', neden: 'cozunurluk' },
  { ornek: 'Gprinter GP-3120TU', desen: /\bGP[- ]?[23]1[25]\d/i, tur: 'iki_kipli', dil: 'TSPL' },
  { ornek: 'Gprinter GP-L80160I', desen: /\bGP[- ]?[CHLU]?(?:58|80)/i, tur: 'fis' },
  // Kendi dilini konuşan etiket yazıcıları
  { ornek: 'Brother QL-800', desen: /\bQL[- ]?\d{3,4}/i, tur: 'desteklenmiyor', neden: 'dil' },
  { ornek: 'DYMO LabelWriter 450', desen: /\bLABELWRITER\b/i, tur: 'desteklenmiyor', neden: 'dil' },
  // Bixolon'un 4 inçlik etiket yazıcısı (SLCS); SRP'nin 1-6 ile başlayanları fiş yazıcısı
  { ornek: 'BIXOLON SRP-770III', desen: /\bSRP[- ]?E?770/i, tur: 'desteklenmiyor', neden: 'dil' },
  // Fiş yazıcıları. Epson'un "L" modeli fiş ve etiket kâğıdı alır
  { ornek: 'EPSON TM-L90', desen: /\bTM[- ]?L\d/i, tur: 'iki_kipli' },
  { ornek: 'EPSON TM-T20III', desen: /\bTM[- ]?[HMPTU]\d/i, tur: 'fis' },
  { ornek: 'BIXOLON SRP-350', desen: /\bSRP[- ]?[1-6]\d/i, tur: 'fis' },
  { ornek: 'Star TSP143', desen: /\bTSP[- ]?\d/i, tur: 'fis' },
  { ornek: 'Citizen CT-S310II', desen: /\bCT[- ]?S\d/i, tur: 'fis' },
  { ornek: 'POS-80C', desen: /\bPOS[- ]?(?:58|76|80)(?!\d)/i, tur: 'fis' },
];

/** Adın tablodaki satırı (Windows adlarda boşluk yerine alt çizgi de yazar) */
export function etiketModeli(ad: string | null | undefined): EtiketModeli | null {
  const metin = (ad ?? '').replace(/_/g, ' ').trim();
  return metin ? (ETIKET_MODELLERI.find((m) => m.desen.test(metin)) ?? null) : null;
}

/** IEEE 1284 kimliğinin AsilPOS'a gereken alanları */
export interface YaziciKimligi {
  uretici: string | null;
  model: string | null;
  /** Komut listesi, yazıcının yazdığı gibi; boş olabilir */
  komutlar: string[];
}

const ALANLAR: Readonly<Record<string, keyof YaziciKimligi>> = {
  MFG: 'uretici',
  MANUFACTURER: 'uretici',
  MDL: 'model',
  MODEL: 'model',
  CMD: 'komutlar',
  'COMMAND SET': 'komutlar',
};

/**
 * IEEE 1284 kimliğini okur: "MFG:Xprinter;CMD:XPP,XL;MDL:XP-420B;". Kısa ve uzun alan adları, büyük küçük harf ve boşluk
 * fark etmez; baştaki iki baytlık uzunluk atlanır; aynı alan iki kez yazılmışsa ilki geçer. Üretici ve model yoksa null
 */
export function kimlikCoz(id1284: string | null | undefined): YaziciKimligi | null {
  if (!id1284) return null;
  const metin = id1284.charCodeAt(0) < 0x20 ? id1284.slice(2) : id1284;
  const out: YaziciKimligi = { uretici: null, model: null, komutlar: [] };
  for (const parca of metin.split(';')) {
    const ayrac = parca.indexOf(':');
    if (ayrac < 0) continue;
    const alan = ALANLAR[parca.slice(0, ayrac).trim().replace(/\s+/g, ' ').toUpperCase()];
    const deger = parca.slice(ayrac + 1).replace(/\0/g, '').trim();
    if (!alan || !deger) continue;
    if (alan !== 'komutlar') out[alan] ??= deger.slice(0, 200);
    else if (!out.komutlar.length) out.komutlar = deger.split(',').map((k) => k.trim()).filter(Boolean).slice(0, 40);
  }
  return out.uretici || out.model ? out : null;
}

/** Komut listesinin saydığı etiket dilleri; başka sözcük (XPP, XL, EPL, ESC/POS) hiçbir şey kanıtlamaz */
function komutDilleri(komutlar: readonly string[]): EtiketDili[] {
  const diller: EtiketDili[] = [];
  for (const k of komutlar) {
    const dil = /^TSPL ?(?:2|II)?$/i.test(k) ? 'TSPL' : /^ZPL ?(?:2|II)?$/i.test(k) ? 'ZPL' : null;
    if (dil && !diller.includes(dil)) diller.push(dil);
  }
  return diller;
}

/**
 * - `kesin`: yalnız etiket basan, tanınan model
 * - `iki_kipli`: fiş yazıcısı da olabilir, kişiye sorulur
 * - `bilinmiyor`: tabloda yok, kişi isterse seçer
 * - `fis`: fiş yazıcısı, etiket için seçilemez
 * - `desteklenmiyor`: etiket yazıcısı ama basılamaz (`neden`)
 */
export type EtiketYaziciSinifi = 'kesin' | 'iki_kipli' | 'bilinmiyor' | 'fis' | 'desteklenmiyor';

/**
 * Yazıcının sınıfı ve dili. Model önce 1284 kimliğinden, orada tanınmazsa Windows sürücüsünden, sonra kuyruk adlarından.
 * Dil kimliğin komut listesinden; liste bir dil saymıyorsa modelin bilinen dili, o da yoksa null (deneme etiketiyle sorulur)
 */
export function etiketYazicisiSinifi(y: { kimlik?: YaziciKimligi | null; surucu?: string | null; kuyruklar?: readonly string[] }): {
  sinif: EtiketYaziciSinifi;
  dil: EtiketDili | null;
  neden?: 'dil' | 'cozunurluk';
} {
  const adlar = [[y.kimlik?.uretici, y.kimlik?.model].filter(Boolean).join(' '), y.surucu, ...(y.kuyruklar ?? [])];
  let model: EtiketModeli | null = null;
  for (const ad of adlar) if ((model = etiketModeli(ad))) break;
  if (model?.tur === 'fis') return { sinif: 'fis', dil: null };
  if (model?.tur === 'desteklenmiyor') return { sinif: 'desteklenmiyor', dil: null, ...(model.neden ? { neden: model.neden } : {}) };
  const diller = komutDilleri(y.kimlik?.komutlar ?? []);
  const dil = model?.dil && (!diller.length || diller.includes(model.dil)) ? model.dil : (diller[0] ?? null);
  return { sinif: !model ? 'bilinmiyor' : model.tur === 'etiket' ? 'kesin' : 'iki_kipli', dil };
}

/** Windows'un donanım kimliğine yazdığı üretici ve model en çok bu uzunlukta */
const WINDOWS_KIMLIK_BOYU = 20;

/**
 * Windows'un yazıcı kimliği ("USBPRINT\XprinterXP-420B4F2A") bu üretici ve modelin mi: son dört karakter sağlamadır, öncesi
 * üretici ve modelin (boşluklar alt çizgi) baştan en çok 20 karakteridir
 */
export function windowsKimligiTutar(windowsKimligi: string, kimlik: Pick<YaziciKimligi, 'uretici' | 'model'>): boolean {
  const duz = (s: string) => s.replace(/ /g, '_').toUpperCase();
  const govde = duz(windowsKimligi.slice(windowsKimligi.lastIndexOf('\\') + 1).slice(0, -4));
  const tam = duz(`${kimlik.uretici ?? ''}${kimlik.model ?? ''}`);
  return govde.length > 0 && govde.length >= Math.min(tam.length, WINDOWS_KIMLIK_BOYU) && tam.startsWith(govde);
}
