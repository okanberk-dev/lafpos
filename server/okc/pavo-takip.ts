import type { PavoCihazAramasi } from '@shared/types';
import { findPavo, localAddresses, PAVO_PORTS, type PavoCandidate } from './pavo-bul';
import { pavo, usePavoTakip } from './providers/pavo';

/**
 * Adresi değişen Pavo'yu kasa kendisi bulur (docs/04-YAZARKASA.md §8.1). Modem cihaza yeni IP verince kasa eski adrese
 * sormayı sürdürüyor, "ulaşılamadı" diyor ve satış, sonuç sorgusu, banka gün sonu duruyordu (mağazada yaşandı, 27 Aralık
 * 2026). Cihazı tanıtan adresi değil, eşleştirmede saklanan seri no'su ve sertifikasının izidir.
 *
 * - **Ne zaman:** bir istek cihaza hiç ulaşamayınca (`PavoError.ulasmadi`: satış, sonuç sorgusu, bağlantı denemesi, banka gün
 *   sonu; ayrıca gün açılınca ve gün açıkken sunucu başlayınca giden tek `/Ping`). Kendi zamanlayıcısı yok.
 * - **Nasıl:** önce bilinen adres bir kez yoklanır (cihaz uyanmış olabilir), sonra kasanın kendi özel ağları taranır.
 * - **Kendiliğinden geçiş** yalnız eşleştirmede sertifika saklandıysa ve adres HTTPS ise; orada görülen sertifika birebir
 *   aynıysa, cihaz `/Ping`'i bu seri no ile hatasız yanıtladıysa ve buna uyan tek bilgisayar adresi varsa. Öbür hallerde
 *   (sertifikasız eşleşme, HTTP, birden çok adres, başka sertifika) hiçbir şey kendiliğinden değişmez: bulunan adresler
 *   Yönetim › Yazarkasa POS'ta "Bu adresi kullan" ile gösterilir.
 * - Aynı anda tek arama; sonuçsuz aramadan sonra sıradaki kendiliğinden arama 2, 10, sonra 30 dk bekler.
 * - Arama satışı yeniden göndermez: kasiyer "yeniden gönderin" iletisini görür (`providers/pavo.ts` `send`).
 */

/** `bulundu` yeni adrese geçildi · `ayni` cihaz bilinen adresinde yanıt veriyor · öbürleri sonuçsuz (shared/types.ts) */
export type AramaSonucu = NonNullable<PavoCihazAramasi['sonuc']>;

/**
 * Aramanın süreleri (testler kısaltır). `hosts` ve `ports` yalnız testlerde: sahte cihazın adresleri (verilmezse kasanın
 * özel ağları, cihazın bilinen portu ve Pavo'nun portları)
 */
export const pavoArama = {
  hosts: undefined as string[] | undefined,
  ports: undefined as number[] | undefined,
  connectMs: undefined as number | undefined,
  retryMs: undefined as number | undefined,
  pingMs: undefined as number | undefined,
  /** Bilinen adresin tek yoklaması: az önceki istek zaten 10 sn'ye kadar bekledi */
  eskiMs: 1000,
  /** Sonuçsuz aramadan sonra kendiliğinden yenisi en erken bu kadar sonra (art arda her sonuçsuzda bir sonraki) */
  beklemeMs: [2 * 60_000, 10 * 60_000, 30 * 60_000],
  /** Cihaz bulunduğunda kasa onunla meşgulse (süren istek) boşalması en çok bu kadar beklenir */
  mesgulMs: 60_000,
};

/** Aramanın kasayla bağı (`service.ts` verir): ayar, denetim kaydı ve olaylar orada */
export interface TakipBagi {
  /** Bağlantı Pavo ve tarayıcı demosu değil */
  acik(): boolean;
  /** Eşleştirmede saklanan sertifika izi */
  sertifika(): string | null;
  /** Cihaz yeni adresinde bulundu: adresi kaydeder (eşleştirme kalır). false: ayar bu arada değişti, kaydedilmedi */
  devral(eski: string, serial: string, yeni: string): boolean;
  /** Arama başladı ya da bitti: ekranlar yenilensin */
  degisti(): void;
}
let bag: TakipBagi | null = null;
export function usePavoTakipBagi(b: TakipBagi) {
  bag = b;
}

const BOS: PavoCihazAramasi = { suruyor: false, at: null, sonrakiAt: null, sonuc: null, eski: null, yeni: null, adaylar: [] };
let durum: PavoCihazAramasi = BOS;
let suren: Promise<AramaSonucu | null> | null = null;
/** Süren arama hangi bilgilerle başladı (`nesil`) */
let surenNesil = 0;
let sonucsuz = 0;
let sonrakiAt = 0;
/** Cihazın bilinen adresinde bir isteği son yanıtladığı an */
let yanitAt = 0;
/** Cihazın bilgileri değiştikçe artar: eski bilgilerle başlamış aramanın sonucu kullanılmaz */
let nesil = 0;

export const aramaDurumu = (): PavoCihazAramasi => durum;
/** Bugünkü bilgilerle başlamış arama sürüyor mu (bilgiler değiştiyse eskisinin bitmesi kimseyi bekletmez) */
export const aramaSuruyor = (): boolean => !!suren && surenNesil === nesil;

/** Sıradaki kendiliğinden arama beklemesin (gün açıldı, cihaz yanıt verdi) */
export function beklemeyiSifirla() {
  sonucsuz = 0;
  sonrakiAt = 0;
}

/** Son aramada bu adreste eşleştirmedekinden başka sertifika mı görüldü */
export const sertifikasiBaska = (url: string): boolean => durum.adaylar.some((a) => a.url === url && a.sertifika === 'baska') || (durum.sonuc === 'sertifika' && durum.eski === url);

/**
 * Cihazın bilgileri değişti: süren aramanın sonucu ve ekrandaki eski bulgu geçersiz. `baskaSertifika`: seçilen adreste
 * başka sertifika görülmüştü; ekran cihaz yanıt verene (yeniden eşleştirilene) dek onu söyler
 */
export function aramayiSifirla(baskaSertifika: string | null = null) {
  nesil++;
  beklemeyiSifirla();
  durum = baskaSertifika ? { ...BOS, at: Date.now(), sonuc: 'sertifika', eski: baskaSertifika } : BOS;
}

/** Kasanın bu adresi arayacağı bir ağ var mı: cihaz bu bilgisayarın kendisinde (tünel) olamaz, ağ kartı yoksa taranmaz */
function aranabilir(url: string): boolean {
  if (pavoArama.hosts) return true;
  const host = new URL(url).hostname;
  return !/^(127\.|localhost$|\[?::1)/.test(host) && localAddresses().length > 0;
}

const uyu = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

/**
 * Cihazı ağda arar. Süren arama varsa ona katılır; `zorla` (Bağlantıyı dene) sonuçsuz aramanın bekleme süresine bakmaz.
 * Aranamıyorsa (Pavo seçili değil, demo, bekleme süresi dolmadı) null
 */
export function pavoAra(zorla = false): Promise<AramaSonucu | null> | null {
  // Eski bilgilerle başlamış arama sürerken ikincisi başlamaz: elle istenen onun bitmesini bekler
  if (suren) return surenNesil === nesil ? suren : zorla ? suren.then(() => pavoAra(true)) : null;
  if (!zorla && Date.now() < sonrakiAt) return null;
  const c = pavo();
  if (!c || !bag?.acik() || !aranabilir(c.cfg.url)) return null;
  const benim = (surenNesil = nesil);
  const eski = c.cfg.url;
  durum = { ...BOS, suruyor: true, at: Date.now(), eski };
  suren = calis(eski, c.cfg.serial, bag.sertifika(), benim)
    .catch((e: unknown): PavoCihazAramasi => {
      console.error('[pavo] cihaz aranamadı', e instanceof Error ? e.message : e);
      return { ...BOS, at: Date.now(), eski, sonuc: 'yok' };
    })
    .then((d) => {
      suren = null;
      // Arama sürerken cihazın bilgileri değişti: bulgu eski bilgilere ait, gösterilmez
      if (benim !== nesil) return null;
      if (d.sonuc === 'yok' || d.sonuc === 'secim' || d.sonuc === 'sertifika') {
        sonrakiAt = Date.now() + pavoArama.beklemeMs[Math.min(sonucsuz, pavoArama.beklemeMs.length - 1)]!;
        sonucsuz++;
      } else if (d.sonuc === 'ayni') {
        // Bir görünüp bir kaybolan cihaz (Wi-Fi) her istekte aratmasın; cihaz bir isteği yanıtlayınca süre sıfırlanır
        sonrakiAt = Date.now() + pavoArama.beklemeMs[0]!;
      }
      durum = { ...d, sonrakiAt: sonrakiAt > Date.now() ? sonrakiAt : null };
      bag?.degisti();
      return d.sonuc;
    });
  bag.degisti();
  return suren;
}

async function calis(eski: string, serial: string, sertifika: string | null, benim: number): Promise<PavoCihazAramasi> {
  const basladi = Date.now();
  const u = new URL(eski);
  const port = Number(u.port) || (u.protocol === 'https:' ? 443 : 80);
  const bitti = (sonuc: AramaSonucu, ek: Partial<PavoCihazAramasi> = {}): PavoCihazAramasi => ({ suruyor: false, at: Date.now(), sonrakiAt: null, sonuc, eski, yeni: null, adaylar: [], ...ek });
  /** Bizim cihazımız: seri no'yu kabul etti ve (eşleştirmede sertifika görüldüyse) sertifikası birebir aynı */
  const bizim = (a: PavoCandidate) => a.ok && (!sertifika || (a.sertifika === 'ayni' && a.url.startsWith('https:')));
  const ortak = { serial, sertifika, pingMs: pavoArama.pingMs };

  const burada = await findPavo({ ...ortak, hosts: [u.hostname], ports: [port], connectMs: pavoArama.eskiMs, retryMs: 0 });
  if (burada.candidates.some((a) => a.url === eski && bizim(a))) return bitti('ayni');

  const ports = pavoArama.ports ?? [...new Set([port, ...PAVO_PORTS])];
  const { candidates } = await findPavo({ ...ortak, hosts: pavoArama.hosts, ports, connectMs: pavoArama.connectMs, retryMs: pavoArama.retryMs, once: u.hostname });
  if (yanitAt > basladi || candidates.some((a) => a.url === eski && bizim(a))) return bitti('ayni');

  // Aynı bilgisayar iki portta yanıt verirse tek adrestir: cihazın bilinen portu öne geçer
  const sirali = [...candidates].sort((a, b) => Number(b.url.endsWith(`:${port}`)) - Number(a.url.endsWith(`:${port}`)));
  const uyanlar = sirali.filter(bizim).filter((a, i, l) => l.findIndex((b) => new URL(b.url).hostname === new URL(a.url).hostname) === i);
  const tek = sertifika && eski.startsWith('https:') && uyanlar.length === 1 ? uyanlar[0]!.url : null;
  if (tek) {
    // Kasanın süren isteği varken adres değişmez (istek eski adrese gitti; bağlantısı kurulamıyorsa saniyeler içinde düşer)
    for (const son = Date.now() + pavoArama.mesgulMs; pavo()?.busyWith && Date.now() < son; ) await uyu(200);
    if (yanitAt > basladi) return bitti('ayni');
    if (benim === nesil && !pavo()?.busyWith && bag!.devral(eski, serial, tek)) return bitti('bulundu', { yeni: tek });
  }

  // Bilinen adreste biri yanıt verdiyse öbür adreslerden yalnız seri no'yu kabul edenler gösterilir
  const eskide = [...burada.candidates, ...candidates].find((a) => a.url === eski);
  const adaylar = candidates.filter((a) => a.url !== eski && (a.ok || !eskide)).map((a) => ({ url: a.url, ok: a.ok, message: a.message, ...(a.sertifika ? { sertifika: a.sertifika } : {}) }));
  if (adaylar.length) return bitti('secim', { adaylar });
  return bitti(!eskide ? 'yok' : eskide.sertifika === 'baska' ? 'sertifika' : 'ayni');
}

/** Süren aramayı en çok `ms` bekler; bitmezse `suruyor`, arama yoksa null */
export async function aramayiBekle(is: Promise<AramaSonucu | null> | null, ms: number): Promise<AramaSonucu | 'suruyor' | null> {
  if (!is) return null;
  let sayac: NodeJS.Timeout | undefined;
  const doldu = new Promise<'suruyor'>((r) => (sayac = setTimeout(() => r('suruyor'), Math.max(0, ms))));
  return Promise.race([is, doldu]).finally(() => clearTimeout(sayac));
}

usePavoTakip({
  ulasamadi: () => void pavoAra(),
  yanitladi: () => {
    yanitAt = Date.now();
    beklemeyiSifirla();
    // Cihaz bilinen adresinde: "bulunamadı" ve eski adaylar ekranda kalmaz ("bulundu" bildirimi durur)
    if (!suren && durum.sonuc !== 'bulundu') durum = BOS;
  },
  suruyor: aramaSuruyor,
  bekle: (ms) => aramayiBekle(aramaSuruyor() ? suren : null, ms),
});
