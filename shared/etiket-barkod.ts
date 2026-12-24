import { CODE128_DESENLERI, code128Saglama, START_B, START_C, STOP } from './barkod128';

/**
 * Etiketin barkodu ve metin yardımcıları: Asil yönetim panelinin A4 etiketiyle aynı kurallar (kaynak: lafmaliyet
 * src/lib/perakende/etiket.ts ve src/lib/gs1.ts'in saf kısmı). Panelde bir kural değişirse burada da değişir.
 *
 * Barkod kuralı: çizilen simge okutulunca kaydedilen kodun kendisi ya da kasanın denk saydığı yazımı
 * (shared/urun-alanlari.ts `barkodDenkleri`) okunur. Sağlaması tutmayan 8, 12 ve 13 haneli sayı hiçbir simgeyle çizilmez:
 * okuyucu onu reddeder ya da başka kod sanır; etikette yalnız yazıyla durur.
 *
 * Saf: DOM'a ve Node'a bağlı değil.
 */

// ─── GS1 sağlaması ──────────────────────────────────────────────────────────────────────────────

/** GS1 sağlama hanesi (EAN-13, EAN-8, UPC-A): `veri` sağlama hanesi olmadan verilir */
export function gs1SaglamaHanesi(veri: string): number {
  let toplam = 0;
  for (let i = 0; i < veri.length; i++) toplam += (veri.charCodeAt(veri.length - 1 - i) - 48) * (i % 2 === 0 ? 3 : 1);
  return (10 - (toplam % 10)) % 10;
}

/** Sağlama hanesi dahil kodun sağlaması tutuyor mu */
export function gs1Tutar(kod: string): boolean {
  return /^\d{2,}$/.test(kod) && gs1SaglamaHanesi(kod.slice(0, -1)) === kod.charCodeAt(kod.length - 1) - 48;
}

/** 8 haneli kod UPC-E olarak okunuyor mu: 0 ya da 1 ile başlar ve genişletilmiş UPC-A'nın sağlaması tutar */
function upcEMi(kod: string): boolean {
  if (!/^[01]\d{7}$/.test(kod)) return false;
  const d = kod.slice(1, 7);
  const son = Number(d[5]);
  let govde: string;
  if (son <= 2) govde = `${d.slice(0, 2)}${d[5]}0000${d.slice(2, 5)}`;
  else if (son === 3) govde = `${d.slice(0, 3)}00000${d.slice(3, 5)}`;
  else if (son === 4) govde = `${d.slice(0, 4)}00000${d[4]}`;
  else govde = `${d.slice(0, 5)}0000${d[5]}`;
  return gs1Tutar(`${kod[0]}${govde}${kod[7]}`);
}

// ─── Simge ve çizgiler ──────────────────────────────────────────────────────────────────────────

export type EtiketSimgesi = 'ean_13' | 'upc_a' | 'ean_8' | 'code_128';

export interface BarkodCizimi {
  simge: EtiketSimgesi;
  /** Modüller soldan sağa: "1" çizgi, "0" boşluk (sessiz alan hariç) */
  moduller: string;
  /** Sessiz alan (modül): solda ve sağda en az bu kadar boşluk */
  sessiz: readonly [number, number];
  kod: string;
}

/** `yok`: ürünün barkodu yok; `saglama`: 8, 12, 13 hane ama sağlaması tutmuyor; `karakter`: barkoda yazılamayan karakter; `uzun`: etikete sığmıyor */
export type CizilmemeNedeni = 'yok' | 'saglama' | 'karakter' | 'uzun';

const L = ['0001101', '0011001', '0010011', '0111101', '0100011', '0110001', '0101111', '0111011', '0110111', '0001011'];
const R = L.map((x) => [...x].map((c) => (c === '1' ? '0' : '1')).join(''));
const G = R.map((x) => [...x].reverse().join(''));
/** EAN-13'ün ilk hanesi: sol altı hanenin L/G dizilişi */
const ILK_HANE = ['LLLLLL', 'LLGLGG', 'LLGGLG', 'LLGGGL', 'LGLLGG', 'LGGLLG', 'LGGGLL', 'LGLGLG', 'LGLGGL', 'LGGLGL'];

function ean13Modulleri(kod: string): string {
  const d = [...kod].map(Number);
  const dizilis = ILK_HANE[d[0]!]!;
  const sol = d.slice(1, 7).map((x, i) => (dizilis[i] === 'L' ? L : G)[x]);
  return `101${sol.join('')}01010${d.slice(7).map((x) => R[x]).join('')}101`;
}

function ean8Modulleri(kod: string): string {
  const d = [...kod].map(Number);
  return `101${d.slice(0, 4).map((x) => L[x]).join('')}01010${d.slice(4).map((x) => R[x]).join('')}101`;
}

const B_GEC = 100;
const C_GEC = 99;

/**
 * Code 128 değerleri: rakam dizileri çift çift (C kümesi) kısalır, gerisi B kümesinde. Fişin kodlayıcısı
 * (shared/barkod128.ts) küme değiştirmez; ürün kodu karışık olduğundan etikette dar kâğıda ancak böyle sığar. Desenler ve
 * sağlama oradakidir
 */
function code128Degerleri(kod: string): number[] {
  const out: number[] = [];
  let kume: 'B' | 'C' | null = null;
  let i = 0;
  while (i < kod.length) {
    const rakam = /^\d*/.exec(kod.slice(i))![0].length;
    const ucta = i === 0 || i + rakam === kod.length;
    // C kümesi yalnız kısalttığında: uçta 4, ortada 6 rakam; tek sayıda rakamın ilki B'de kalır
    if (rakam % 2 === 0 && (rakam >= (ucta ? 4 : 6) || (kod.length === 2 && rakam === 2))) {
      if (kume !== 'C') out.push(kume === null ? START_C : C_GEC);
      kume = 'C';
      for (const son = i + rakam; i < son; i += 2) out.push(Number(kod.slice(i, i + 2)));
      continue;
    }
    if (kume !== 'B') out.push(kume === null ? START_B : B_GEC);
    kume = 'B';
    out.push(kod.charCodeAt(i) - 32);
    i++;
  }
  return out;
}

function code128Modulleri(kod: string): string {
  const v = code128Degerleri(kod);
  return [...v, code128Saglama(v), STOP].map((x) => [...CODE128_DESENLERI[x]!].map((n, i) => (i % 2 === 0 ? '1' : '0').repeat(Number(n))).join('')).join('');
}

const code128 = (kod: string): BarkodCizimi => ({ simge: 'code_128', moduller: code128Modulleri(kod), sessiz: [10, 10], kod });

/**
 * Kaydedilen barkodun çizimi ya da çizilmeme nedeni. 13 hane EAN-13, 12 hane UPC-A, 8 hane EAN-8 (GS1 sağlaması tutarsa);
 * EAN-8 sağlaması tutmayan ama UPC-E olan 8 hane ve başka her kod Code 128 (okuyucu metnin kendisini verir). Sağlaması tutmayan
 * 12 ve 13 hane ile hiçbir okunuşu tutmayan 8 hane çizilmez. "]" ile başlayan metni okuyucu simge kimliği sayabilir
 */
export function etiketBarkodu(kod: string | null | undefined): BarkodCizimi | { simge: null; neden: Exclude<CizilmemeNedeni, 'uzun'> } {
  if (!kod) return { simge: null, neden: 'yok' };
  if (/^(\d{8}|\d{12}|\d{13})$/.test(kod)) {
    if (!gs1Tutar(kod)) return upcEMi(kod) ? code128(kod) : { simge: null, neden: 'saglama' };
    if (kod.length === 13) return { simge: 'ean_13', moduller: ean13Modulleri(kod), sessiz: [11, 7], kod };
    // UPC-A'nın çizgileri başına sıfır eklenmiş EAN-13'ünkiyle aynıdır
    if (kod.length === 12) return { simge: 'upc_a', moduller: ean13Modulleri(`0${kod}`), sessiz: [9, 9], kod };
    return { simge: 'ean_8', moduller: ean8Modulleri(kod), sessiz: [7, 7], kod };
  }
  if (!/^[\x21-\x7e]+$/.test(kod) || kod.startsWith(']')) return { simge: null, neden: 'karakter' };
  return code128(kod);
}

// ─── Yazı ───────────────────────────────────────────────────────────────────────────────────────

/**
 * Yazı tipinde (shared/etiket-yazi.ts) bulunan karakterler. Dışında kalanın yerine benzeri yazılır (`BENZER`), o da yoksa "?"
 */
const YAZILIR = /^[\u0020-\u007e\u00a0-\u00ac\u00ae-\u0148\u014a-\u017f\u2013\u2014\u2018-\u201d\u2022\u2026\u203a\u20ba\u2192\u2212]$/;
const BENZER: Readonly<Record<string, string>> = {
  '\u2032': "'",
  '\u2033': '"',
  '\u2010': '-',
  '\u2011': '-',
  '\u2009': ' ',
  '\u202f': ' ',
  '\u2007': ' ',
  '\u2002': ' ',
  '\u2003': ' ',
  '\u0219': '\u015f',
  '\u0218': '\u015e',
  '\u021b': '\u0163',
  '\u021a': '\u0162',
};

const karsilik = (ch: string): string | null => (YAZILIR.test(ch) ? ch : (BENZER[ch] ?? null));

/** Etikete yazılacak metin: ayrık yazılmış harf birleşik olur ("s" + kuyruk = "ş"), yazı tipinde olmayan karakter "?" */
export function etiketMetni(metin: string): string {
  return [...metin.normalize('NFC')].map((ch) => karsilik(ch) ?? '?').join('');
}

/** Metnin bütün karakterleri yazılabiliyor mu */
export function yazilabilir(metin: string): boolean {
  return [...metin.normalize('NFC')].every((ch) => karsilik(ch) !== null);
}

/** Metnin genişliği; birimi çağıranındır (etikette nokta) */
export type Olcer = (metin: string) => number;

/** Genişliğe sığmayan metin sonunda "…" ile kısalır */
export function kisalt(metin: string, enCok: number, en: Olcer): string {
  if (en(metin) <= enCok) return metin;
  const harfler = [...metin];
  while (harfler.length > 1 && en(`${harfler.join('').trimEnd()}…`) > enCok) harfler.pop();
  return `${harfler.join('').trimEnd()}…`;
}

const NITELIK_AYRACI = ' · ';

/**
 * Sığmayan nitelik ("Kırık Beyaz Desenli · 200x220"): sondan kesilmez, her adımda en uzun değer bir harf kısalır. Kısa kalan
 * değer (ebat) bütün durur; yalnız ebadı farklı çeşitlerin etiketi ayrılsın
 */
export function nitelikKisalt(metin: string, enCok: number, en: Olcer): string {
  if (en(metin) <= enCok) return metin;
  const degerler = metin.split(NITELIK_AYRACI).map((m) => ({ harfler: [...m], yazi: m, en: en(m) }));
  const birlesik = () => degerler.map((d) => d.yazi).join(NITELIK_AYRACI);
  while (en(birlesik()) > enCok) {
    const uzun = degerler.filter((d) => d.harfler.length > 1).sort((a, b) => b.en - a.en)[0];
    if (!uzun) return kisalt(birlesik(), enCok, en);
    uzun.harfler.pop();
    uzun.yazi = `${uzun.harfler.join('').trimEnd()}…`;
    uzun.en = en(uzun.yazi);
  }
  return birlesik();
}

/**
 * Genişliğe sığmayan metin ortasından "…" ile kısalır: ürün adlarını çoğu zaman sonları ayırır ("… Tek Kişilik",
 * "… Çift Kişilik"), başı ve sonu kalır
 */
export function ortadanKisalt(metin: string, enCok: number, en: Olcer): string {
  if (en(metin) <= enCok) return metin;
  const harfler = [...metin];
  const kalani = (n: number) => `${harfler.slice(0, Math.ceil(n / 2)).join('').trimEnd()}…${harfler.slice(harfler.length - Math.floor(n / 2)).join('').trimStart()}`;
  let n = harfler.length - 1;
  while (n > 1 && en(kalani(n)) > enCok) n--;
  return kalani(n);
}

/** Metni sözcüklerden satırlara böler (satıra sığmayan sözcük harften bölünür); `satir`ı aşan metnin son satırı ortasından kısalır */
export function satirlaraBol(metin: string, enCok: number, satir: number, en: Olcer): string[] {
  const out: string[] = [];
  let kalan = metin.trim();
  while (kalan) {
    if (en(kalan) <= enCok) return [...out, kalan];
    if (out.length === satir - 1) return [...out, ortadanKisalt(kalan, enCok, en)];
    const harfler = [...kalan];
    let n = harfler.length - 1;
    while (n > 1 && en(harfler.slice(0, n).join('')) > enCok) n--;
    // Satırın sonu sözcüğün ortasındaysa önceki boşluğa dön; satırda boşluk yoksa harften böl
    let kes = n;
    if (harfler[n] !== ' ') {
      const bosluk = harfler.lastIndexOf(' ', n - 1);
      if (bosluk > 0) kes = bosluk;
    }
    out.push(harfler.slice(0, kes).join('').trimEnd());
    kalan = harfler.slice(kes).join('').trimStart();
  }
  return out;
}
