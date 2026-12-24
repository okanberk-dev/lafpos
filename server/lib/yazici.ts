import { etiketModeli } from '@shared/etiket-yazici';

/**
 * Fiş yazıcısı (Windows kurulumu, kablolu/USB ya da ağdaki Windows yazıcısı). Kasa ekranı Chrome'da `--kiosk-printing`
 * ile açılır: fiş, Z ve X önizlemesiz Windows'un varsayılan yazıcısından çıkar. Kasa programı (`app\kasa-yazici.ps1 -Ac`,
 * kasa kısayolu; oturumdaki kullanıcı) kasa penceresini açtıktan sonra, kasa bekçisi de (`-Bekci`, sürüm 9) kasa açıkken
 * Windows'a yazıcı eklenip kaldırılınca bilgisayardaki yazıcıları bu sunucuya bildirir (`POST /api/kasa/yazicilar`, yalnız bu
 * bilgisayardan) ve yanıttaki yazıcıyı o kullanıcının varsayılan yazıcısı yapar. Yazıcı yönetimden seçilir (Yönetim ›
 * Ayarlar ve yedek › Fiş yazıcısı); seçilmediyse tek fiş yazıcısı kendiliğinden seçilir (`pickReceiptPrinter`).
 * Yazarkasa POS › "Kurulumu yap"ın son adımı da buradan (`printerSetupStep`). Etiket basan mağazada etiket yazıcısı bu
 * seçime girmez (`etiketYaziciAdlari`; kasanın kaydıyla birlikte server/services/fis-yazicisi.ts). Ayrıntı:
 * docs/05-KASA-BILGISAYARI.md §3.
 */

/** Kasa betiğinin son bildirdiği yazıcılar (`sync_state`) */
export const PRINTERS_KEY = 'kasa.yazicilar';
/** Son bildirimden sonra Windows'un varsayılan yazıcısı (null: bilinmiyor) ve o bildirimin anı (`sync_state`; yalnız etiket basan mağazada) */
export const YAZICI_YANIT_KEY = 'kasa.yaziciYanit';

export interface WinPrinter {
  name: string;
  port: string | null;
  driver: string | null;
  /** Kullanıcının şu anki varsayılan yazıcısı */
  isDefault: boolean;
  offline: boolean;
}

/** Kâğıda basmayan Windows yazıcıları (PDF, XPS, OneNote, faks...): fiş yazıcısı sayılmaz */
const VIRTUAL = /pdf|xps|onenote|fax|faks|send to|document writer|anydesk|teamviewer|microsoft print/i;
/** Fiş yazıcısı olduğu adından ya da sürücüsünden anlaşılan (80 mm termal) */
const RECEIPT = /\bpos\b|pos-?\d|receipt|thermal|termal|\b80\s?mm\b|xp-?\d|tm-?[a-z]?\d|rongta|xprinter|epson tm|star tsp|bixolon|sewoo|hprt|gprinter|zjiang|sunmi|sam4s|citizen ct/i;

export const isVirtualPrinter = (p: Pick<WinPrinter, 'name' | 'driver' | 'port'>) => VIRTUAL.test(`${p.name} ${p.driver ?? ''} ${p.port ?? ''}`);

/** Fiş için seçilebilecek yazıcılar: kâğıda basanlar, etiket yazıcısı sayılanlar hariç */
const fisAdaylari = (printers: WinPrinter[], etiketAdlari: ReadonlySet<string>) => printers.filter((p) => !isVirtualPrinter(p) && !etiketAdlari.has(p.name));

/** Üreticiye ve modele bakmadan fiş yazıcısı diyen söz: aynı üretici etiket yazıcısı da yapar, model tablodan tanınır */
const FIS_SOZU = /\bpos\b|pos-?\d|receipt|thermal|termal|\b80\s?mm\b/i;

const ETIKETSIZ: ReadonlySet<string> = new Set();

/** Sürücünün ve adın modeli. Yalnız üreticiyi tanıyan ad, öbürü modeli söylüyorsa sayılmaz ("Zebra" adlı fiş yazıcısı) */
const modelTurleri = (p: WinPrinter) => {
  const modeller = [etiketModeli(p.driver), etiketModeli(p.name)].filter((m) => m !== null);
  const belirli = modeller.filter((m) => !m.genel);
  return (belirli.length ? belirli : modeller).map((m) => m.tur);
};
const adiFiseBenzer = (p: WinPrinter) => RECEIPT.test(`${p.name} ${p.driver ?? ''}`);

/**
 * Kendiliğinden fiş yazıcısı seçilmeyecek Windows yazıcılarının adları (saf; tanıma shared/etiket-yazici.ts). Etiket
 * basımı bu kasada kapalıysa (her kafe) boş: seçim bugünkü gibi. Açıksa adından ya da sürücüsünden yalnız etiket bastığı
 * anlaşılanlar, tek yazıcı olsalar da; etiket de fiş de basanlar (iki kipli) ancak yanlarında adındaki sözden (POS,
 * receipt, 80 mm) ya da model tablosundan fiş yazıcısı olduğu anlaşılan başka bir yazıcı varsa. Yalnız üreticisi bilinen
 * model fiş yazıcısı sayılmaz: seçim bugünkü gibi. `bilinenAdlar` bağlı etiket yazıcısının ve USB kimliğinden yalnız etiket
 * bastığı anlaşılanların Windows'taki adlarıdır (server/lib/etiket-ayar.ts `etiketKuyruklari`), adından anlaşılmasa da ayrılır
 */
export function etiketYaziciAdlari(printers: WinPrinter[], etiketAcik: boolean, bilinenAdlar: readonly string[] = []): ReadonlySet<string> {
  if (!etiketAcik) return ETIKETSIZ;
  const adlar = new Set<string>(bilinenAdlar.filter((ad) => printers.some((p) => p.name === ad)));
  const ikiKipli: string[] = [];
  let fisYazicisiVar = false;
  for (const p of printers) {
    if (isVirtualPrinter(p) || adlar.has(p.name)) continue;
    const turler = modelTurleri(p);
    if (turler.includes('etiket') || turler.includes('desteklenmiyor')) adlar.add(p.name);
    else if (turler.includes('iki_kipli')) ikiKipli.push(p.name);
    else if (turler.includes('fis') || FIS_SOZU.test(`${p.name} ${p.driver ?? ''}`)) fisYazicisiVar = true;
  }
  if (fisYazicisiVar) for (const ad of ikiKipli) adlar.add(ad);
  return adlar;
}

/**
 * Kullanılacak fiş yazıcısı (saf): seçilen bilgisayarda varsa o (etiket yazıcısı olsa da); değilse etiket yazıcıları
 * (`etiketAdlari`) çıkarılınca gerçek (sanal olmayan) tek yazıcı ya da adından fiş yazıcısı olduğu anlaşılan tek yazıcı.
 * Çıkarılan etiket yazıcısı varsa ve adı fişe benzeyen kalmadıysa model tablosunun fiş yazıcısı dediği tek yazıcı.
 * Kararsızsa null (yönetimden seçilir)
 */
export function pickReceiptPrinter(printers: WinPrinter[], chosen: string | null, etiketAdlari: ReadonlySet<string> = ETIKETSIZ): { name: string | null; auto: boolean } {
  if (chosen && printers.some((p) => p.name === chosen)) return { name: chosen, auto: false };
  const real = fisAdaylari(printers, etiketAdlari);
  if (real.length === 1) return { name: real[0]!.name, auto: true };
  let receipt = real.filter(adiFiseBenzer);
  if (!receipt.length && etiketAdlari.size) receipt = real.filter((p) => modelTurleri(p).includes('fis'));
  if (receipt.length === 1) return { name: receipt[0]!.name, auto: true };
  return { name: null, auto: false };
}

/** Yazıcı hiç görünmüyorsa "Kurulumu yap"ın söylediği (yazarkasa kurulumunu düşürmez, uyarıdır) */
export const NO_PRINTER_HINT = 'Yazıcı görünmüyor: USB kablosunu ve Windows sürücüsünü kontrol edin, sonra AsilPOS Kasa’yı kapatıp açın';

/**
 * "Kurulumu yap"ın Fiş yazıcısı adımı (saf; Yönetim › Yazarkasa POS, Token kablolu ve Pavo). Kasa programının son
 * bildirdiği listeden: kullanılacak yazıcı belliyse tamam ("<ad> · kendiliğinden seçildi" ya da "· seçildi", birden çok
 * yazıcı varsa sayısı); belli değilse uyarı (birden çok yazıcı var ve hiçbiri seçilmedi, ya da hiç yazıcı yok). Uyarı
 * hata değildir: yazarkasa kurulumu yine tamamlanır. Etiket yazıcıları (`etiketAdlari`) sayılmaz
 */
export function printerSetupStep(printers: WinPrinter[], chosen: string | null, etiketAdlari: ReadonlySet<string> = ETIKETSIZ): { status: 'tamam' | 'uyari'; detail: string } {
  const real = fisAdaylari(printers, etiketAdlari);
  const pick = pickReceiptPrinter(printers, chosen, etiketAdlari);
  if (pick.name) {
    const more = real.length > 1 ? ` · bilgisayarda ${real.length} yazıcı var` : '';
    return { status: 'tamam', detail: `${pick.name} · ${pick.auto ? 'kendiliğinden seçildi' : 'seçildi'}${more}` };
  }
  if (real.length > 1) return { status: 'uyari', detail: `Bilgisayarda ${real.length} yazıcı var ve fişin çıkacağı seçilmedi: “Yazıcıyı seç”e basın` };
  return { status: 'uyari', detail: NO_PRINTER_HINT };
}

/** Son deneme fişi (Yönetim › Ayarlar ve yedek › Fiş yazıcısı ya da "Kurulumu yap"): karşılama sihirbazının Fiş adımı */
export const TEST_PRINT_KEY = 'kasa.denemeFisi';

/** Kasa betiğinin gönderdiği listeyi okur: Get-CimInstance Win32_Printer alanları (tek yazıcıda nesne, çokta dizi) */
export function parsePrinters(input: unknown): WinPrinter[] {
  const list = Array.isArray(input) ? input : input && typeof input === 'object' ? [input] : [];
  const out: WinPrinter[] = [];
  for (const raw of list.slice(0, 60)) {
    if (!raw || typeof raw !== 'object') continue;
    const r = raw as Record<string, unknown>;
    const name = typeof r.Name === 'string' ? r.Name.trim().slice(0, 200) : typeof r.name === 'string' ? r.name.trim().slice(0, 200) : '';
    if (!name || out.some((p) => p.name === name)) continue;
    const str = (v: unknown) => (typeof v === 'string' && v.trim() ? v.trim().slice(0, 200) : null);
    out.push({
      name,
      port: str(r.PortName ?? r.port),
      driver: str(r.DriverName ?? r.driver),
      isDefault: r.Default === true || r.isDefault === true,
      offline: r.WorkOffline === true || r.offline === true,
    });
  }
  return out;
}
