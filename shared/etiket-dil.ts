import { type EtiketRulosu, NOKTA_300, type NoktaMm } from './etiket';
import type { Raster } from './raster';

/**
 * Etiket yazıcısının iki dili: TSPL (Xprinter, TSC, HPRT, Rongta) ve ZPL (Zebra). Etiket hep hazır görüntü olarak gider,
 * yazıcının yazı tipi ve barkodu kullanılmaz. Ölçü, aralık, koyuluk ve TSPL'de yön her etikette yeniden gönderilir; ZPL'de
 * başka programdan kalıp etiketi bozabilecek ayarlar da her etikette başa döner (`zplSifirla`). Yazıcının kalıcı ayarına
 * hiçbir şey yazılmaz; baskı kayık çıkarsa "Yazıyı kaydır" düzeltir.
 * Saf: DOM'a ve Node'a bağlı değil
 */

export type EtiketDili = 'tspl' | 'zpl';

/** Baskı koyuluğu */
export const KOYULUKLAR = ['acik', 'normal', 'koyu'] as const;
export type Koyuluk = (typeof KOYULUKLAR)[number];

/** TSPL `DENSITY` 0-15; ZPL `^MD` yazıcının kendi ayarına göre fark (-30 ile 30). İkisinde de her etiketle gider */
const TSPL_KOYULUK: Readonly<Record<Koyuluk, number>> = { acik: 5, normal: 8, koyu: 12 };
const ZPL_KOYULUK: Readonly<Record<Koyuluk, number>> = { acik: -6, normal: 0, koyu: 6 };

export interface BaskiIstegi {
  rulo: EtiketRulosu;
  /** Görüntünün çizildiği çözünürlük; TSPL'de hep 203 dpi */
  nokta: NoktaMm;
  kopya: number;
  koyuluk: Koyuluk;
  /** ZPL: yazıcının kayıtlı dikey kaydırması bu etikette sıfır sayılır ("Yazıcının kendi kaydırmasını yok say") */
  ustSifir?: boolean;
}

/** Komut metni; bütün karakterleri ASCII */
const ascii = (metin: string) => Uint8Array.from(metin, (ch) => ch.charCodeAt(0));

function birlestir(...parcalar: Uint8Array[]): Uint8Array {
  const out = new Uint8Array(parcalar.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of parcalar) {
    out.set(p, at);
    at += p.length;
  }
  return out;
}

/** Görüntünün satır baytı; ölçüsü tutmayan görüntü ve geçersiz kopya yazıcıya hiç gitmez (yarım veri sonraki etiketi yutar) */
function denetle(r: Raster, kopya: number): number {
  const satir = r.width / 8;
  if (!Number.isInteger(satir) || satir < 1 || r.height < 1 || r.bits.length !== satir * r.height) throw new Error('Etiket görüntüsünün boyu tutmuyor');
  if (!Number.isInteger(kopya) || kopya < 1) throw new Error('Etiket kopyası en az 1 olmalı');
  return satir;
}

const tsplOlcu = (r: EtiketRulosu) => `SIZE ${r.en} mm,${r.boy} mm\r\nGAP ${r.bosluk} mm,0 mm\r\n`;

/** TSPL etiketi. BITMAP'te 0 siyahtır, görüntü bu yüzden ters çevrilir */
export function tsplEtiket(r: Raster, b: BaskiIstegi): Uint8Array {
  const satir = denetle(r, b.kopya);
  return birlestir(
    ascii(`${tsplOlcu(b.rulo)}DIRECTION 1\r\nDENSITY ${TSPL_KOYULUK[b.koyuluk]}\r\nCLS\r\nBITMAP 0,0,${satir},${r.height},0,`),
    r.bits.map((x) => ~x & 0xff),
    ascii(`\r\nPRINT 1,${b.kopya}\r\n`),
  );
}

/**
 * Her ZPL etiketinin başı: birim nokta ve çevrim yok (^MUD; iki sayı da yazıcının çözünürlüğü), bellekteki resim bir sonraki etikete kalmaz (^MCY), kâğıt bitince
 * yarım kalan etiket yeniden basılır (^JZY), tam çözünürlük (^JMA), başlangıç ve sola kaydırma sıfır (^LH, ^LS), düz, aynasız
 * ve renkleri çevrilmemiş (^PON, ^PMN, ^LRN), alan yönü düz ve sola dayalı (^FWN,0). Hepsi yalnız o ana dek geçerlidir, yazıcıya
 * kaydedilmez. Etiketi ayırma ve ısıtma kipi ile hız (^MM, ^MT, ^PR) yazıcınınkidir, dokunulmaz; yukarı kaydırma (^LT) da
 * öyledir, yalnız kişi "yok say" dediyse sıfırlanır (`ustSifir`)
 */
const zplSifirla = ({ nokta, ustSifir }: Pick<BaskiIstegi, 'nokta' | 'ustSifir'>) => `^MUD,${nokta === NOKTA_300 ? '300,300' : '200,200'}^MCY^JZY^JMA^LH0,0^LS0${ustSifir ? '^LT0' : ''}^PON^PMN^LRN^FWN,0`;

/** Ölçü görüntüden gelir: dar kafalı yazıcıda etiket rulodan dardır */
const zplOlcu = (r: Raster) => `^PW${r.width}^LL${r.height}^MNY`;

/** Bir ^GFA komutunun alabildiği en çok bayt */
const GFA_EN_COK = 99_999;

/** ZPL etiketi. ^GFA'da 1 siyahtır; görüntü onaltılık yazılır. Tek komuta sığmayan görüntü aynı etikette alt alta bantlarla gider */
export function zplEtiket(r: Raster, b: BaskiIstegi): Uint8Array {
  const satir = denetle(r, b.kopya);
  const bantBoyu = Math.floor(GFA_EN_COK / satir);
  let bantlar = '';
  for (let y = 0; y < r.height; y += bantBoyu) {
    const bant = r.bits.subarray(y * satir, (y + bantBoyu) * satir);
    const hex = Array.from(bant, (x) => x.toString(16).toUpperCase().padStart(2, '0')).join('');
    bantlar += `^FO0,${y},0^GFA,${bant.length},${bant.length},${satir},${hex}^FS`;
  }
  return ascii(`^XA${zplSifirla(b)}${zplOlcu(r)}^MD${ZPL_KOYULUK[b.koyuluk]}${bantlar}^PQ${b.kopya}^XZ`);
}

export const etiketBaytlari = (dil: EtiketDili, r: Raster, b: BaskiIstegi): Uint8Array => (dil === 'tspl' ? tsplEtiket(r, b) : zplEtiket(r, b));

// ─── Hizalama: yazıcı iki etiket arasındaki boşluğu öğrenir ─────────────────────────────────────

/** Ölçü, aralık, boşluğu öğren */
export const tsplHizala = (rulo: EtiketRulosu): Uint8Array => ascii(`${tsplOlcu(rulo)}GAPDETECT\r\n`);
/** `r`: ardından basılacak etiketin görüntüsü, `nokta` çözünürlüğü */
export const zplHizala = (r: Raster, b: Pick<BaskiIstegi, 'nokta' | 'ustSifir'>): Uint8Array => ascii(`^XA${zplSifirla(b)}${zplOlcu(r)}^XZ~JC`);

/** Yazıcının belleğindeki bütün etiketleri siler (`~JA`); basılmakta olan etiket biter. Kalıcı ayara dokunmaz */
export const ZPL_BOSALT = ascii('~JA\r\n');

// ─── Durum ──────────────────────────────────────────────────────────────────────────────────────

/** Durum sorusu: TSPL `ESC ! ?` (tek bayt yanıt), ZPL `~HS` (üç satır yanıt) */
export const DURUM_SORUSU: Readonly<Record<EtiketDili, Uint8Array>> = { tspl: Uint8Array.of(0x1b, 0x21, 0x3f), zpl: ascii('~HS\r\n') };

export interface EtiketYaziciDurumu {
  kagitYok: boolean;
  kapakAcik: boolean;
  /** Şeritli (termal transfer) yazıcıda şerit bitti */
  seritYok: boolean;
  sikisma: boolean;
  duraklatildi: boolean;
  /** Etiket basıyor ya da sırada etiketi var */
  basiyor: boolean;
  /** Yazıcının saydığı, burada adı olmayan hata */
  baskaHata: boolean;
}

/** TSPL'in durum baytı (bit bit); yanıt tek bayt değilse null: durum bilinmiyor sayılır */
export function tsplDurumu(yanit: Uint8Array): EtiketYaziciDurumu | null {
  if (yanit.length !== 1) return null;
  const b = yanit[0]!;
  const acik = (bit: number) => (b & bit) !== 0;
  return { kapakAcik: acik(0x01), sikisma: acik(0x02), kagitYok: acik(0x04), seritYok: acik(0x08), duraklatildi: acik(0x10), basiyor: acik(0x20), baskaHata: acik(0xc0) };
}

export interface ZplDurumu extends EtiketYaziciDurumu {
  /** Yazıcının aldığı, basmaya daha başlamadığı iş (öbek) */
  bekleyenIs: number;
  /** Basılmakta olan işten kalan etiket */
  kalanEtiket: number;
  /** Etiketi ayıran yazıcıda çıkan etiket alınmadı */
  alinmadi: boolean;
  kafaSicak: boolean;
}

/**
 * ZPL'in `~HS` yanıtı: STX ile başlayıp ETX ile biten üç satır, virgülle ayrılmış alanlar. İlk satır: 2. alan kâğıt yok,
 * 3. duraklatıldı, 5. alınmış ama basılmamış iş, 10. bellek hatası, 11. soğuk, 12. sıcak kafa. İkinci satır: 3. alan kapak açık,
 * 4. şerit yok, 8. etiket alınmadı, 9. işten kalan etiket. İlk iki satır tam gelmediyse ya da bu alanlardan biri sayı değilse null:
 * durum bilinmiyor sayılır. Öteki alanlara bakılmaz (ikinci satırın 6. alanı, baskı kipi, harf olabilir). Kâğıt ya da şerit
 * bitince, kapak açılınca ve kafa ısınınca birçok yazıcı hiç yanıt vermez: nedeni `zplHatalari` söyler
 */
export function zplDurumu(yanit: Uint8Array): ZplDurumu | null {
  const metin = Array.from(yanit, (x) => String.fromCharCode(x)).join('');
  const [a, b] = [...metin.matchAll(/\x02([^\x02\x03]*)\x03/g)].map((m) => m[1]!.split(',').map((x) => x.trim()));
  if (!a || !b || a.length < 12 || b.length < 11) return null;
  if (![...[1, 2, 4, 9, 10, 11].map((i) => a[i]!), ...[2, 3, 7, 8].map((i) => b[i]!)].every((x) => /^\d+$/.test(x))) return null;
  const [n, m] = [a.map(Number), b.map(Number)];
  return {
    kagitYok: n[1] === 1,
    duraklatildi: n[2] === 1,
    kapakAcik: m[2] === 1,
    seritYok: m[3] === 1,
    sikisma: false,
    basiyor: n[4]! > 0 || m[8]! > 0,
    baskaHata: n[9] === 1 || n[10] === 1 || n[11] === 1,
    bekleyenIs: n[4]!,
    kalanEtiket: m[8]!,
    alinmadi: m[7] === 1,
    kafaSicak: n[11] === 1,
  };
}

/** ZPL yazıcısının hata ve uyarıları (`~HQES`): `~HS`'e yanıt vermeyen yazıcının nedeni */
export const ZPL_HATA_SORUSU = ascii('~HQES\r\n');

export interface ZplHatalari extends Pick<EtiketYaziciDurumu, 'kagitYok' | 'seritYok' | 'kapakAcik' | 'duraklatildi'> {
  kafaSicak: boolean;
  /** Yazıcı etiketlerin arasını bulamıyor: hizalama ister */
  hizalaGerek: boolean;
}

/**
 * `~HQES` yanıtı: "ERRORS:" ve "WARNINGS:" satırlarında var/yok, sonra sekizer onaltılık haneli iki sayı; ikincisinin bitleri
 * okunur. Hata: 1 kâğıt, 2 şerit, 4 kapak, 10 sıcak kafa, 20 sıcak motor, 10000 duraklatıldı. Uyarı: 1 hizalama gerek.
 * İki satır da tam gelmediyse null
 */
export function zplHatalari(yanit: Uint8Array): ZplHatalari | null {
  const metin = Array.from(yanit, (x) => String.fromCharCode(x)).join('');
  const bitler = (ad: string) => {
    const m = new RegExp(`${ad}:\\s*([01])\\s+[0-9A-Fa-f]{8}\\s+([0-9A-Fa-f]{8})(?![0-9A-Fa-f])`).exec(metin);
    return m ? (m[1] === '1' ? parseInt(m[2]!, 16) : 0) : null;
  };
  const [hata, uyari] = [bitler('ERRORS'), bitler('WARNINGS')];
  if (hata === null || uyari === null) return null;
  const var_ = (bit: number) => (hata & bit) !== 0;
  return { kagitYok: var_(0x1), seritYok: var_(0x2), kapakAcik: var_(0x4), kafaSicak: var_(0x30), duraklatildi: var_(0x10000), hizalaGerek: (uyari & 0x1) !== 0 };
}

// ─── Yazıcının kendini tanıtması ─────────────────────────────────────────────────────────────────

/** ZPL yazıcısına modelini ve çözünürlüğünü sorar (`~HI`); yalnız bağlı etiket yazıcısına gönderilir */
export const ZPL_KIMLIK_SORUSU = ascii('~HI\r\n');

export interface ZplKimligi {
  /** Yazıcının yazdığı gibi: "ZD421-203dpi", "GK420d-200dpi" */
  model: string;
  /** Milimetredeki nokta: 6, 8 (203 dpi), 12 (300 dpi) ya da 24 */
  dpm: number;
}

/** `~HI` yanıtı: STX ile ETX arasında "model,sürüm,nokta/mm,bellek,seçenekler". Tanınmayan ya da bozuk yanıt null */
export function zplKimligi(yanit: Uint8Array): ZplKimligi | null {
  const metin = Array.from(yanit, (x) => String.fromCharCode(x)).join('');
  for (const [, govde] of metin.matchAll(/\x02([^\x02\x03]*)\x03/g)) {
    const [model, , dpm, bellek] = govde!.split(',').map((x) => x.trim());
    if (model && bellek && /^(?:6|8|12|24)$/.test(dpm ?? '')) return { model: model.slice(0, 40), dpm: Number(dpm) };
  }
  return null;
}
