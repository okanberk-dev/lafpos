import { networkInterfaces } from 'node:os';
import { istanbulParts } from '@shared/time';
import type { AgAdresiDegisimi, NetAddressDTO } from '@shared/types';
import { db } from '../db/client';
import { Effects } from './effects';
import { gercekAglar, isTailscaleV4, networkInfo } from './network';
import { getSyncState, setSyncState } from './settings';
import { isLoopback } from './surum';

/**
 * Kasa bilgisayarının ağ adresi değişti mi (docs/05-KASA-BILGISAYARI.md §5). Modem bilgisayara yeni IP verince açık
 * tabletler eski adrese sormayı sürdürür, kapanıp açılan sayfa hiç yüklenmez; tabletlerin yapabileceği bir şey yoktur,
 * değişikliği yalnız kasa bilir.
 *
 * - **Tabletlerin bildiği adresler:** ağdaki cihazların kasaya gerçekten bağlandığı adresler (`adresKullanildi`, her istekte
 *   bağlantının kasa tarafındaki ucu). Kart sırasından tahmin edilmez: yazıcıya giden sabit adresli ikinci kart ya da VPN
 *   ilk sırada olabilir. Hiç cihaz bağlanmayan kasada değişiklik de söylenmez. Kasanın iki kartı da kullanılıyorsa ikisi de
 *   izlenir; tabletlerin bir haftadır bıraktığı adres sayılmaz.
 * - **Ne zaman bakar:** kasa açılınca ve dakikada bir; yalnız işletim sisteminin kart listesini okur, ağa istek atmaz.
 * - **Değişiklik:** kullanılan bir adres artık hiçbir gerçek kartta yoksa ve yerine aynı yeni adres art arda görüldüyse:
 *   aynı kartta, aynı ağda ya da tabletlerin zaten kullandığı öbür adreste iki tur, yeni takılan başka kartta on tur. Eski
 *   adres dururken yanında olan ama hiçbir tabletin bağlanmadığı kart (yazıcının ağı) yeni adres diye gösterilmez: modem
 *   kapalıyken tek başına kalır, karekodu tablette açılmaz. Kopan kablo (adres yok) ve takılan ikinci kart (eski adres
 *   duruyor) değişiklik değildir.
 * - **Sonuç:** denetim kaydı, kasa ekranında yeni karekodlu şerit (src/components/AgAdresiSeridi.tsx) ve patronun
 *   telefonuna bir bildirim (`adresTiki`). Kaybolan adres geri gelirse şerit kendiliğinden kalkar.
 * - Adres kendiliğinden sabitlenmez: Windows'a elle IP yazmak başka cihazla çakışabilir ya da modem değişince kasayı
 *   internetten koparır. Kalıcısı modemde yapılan sabitlemedir (şerit de bunu söyler).
 */
const ANAHTAR = 'ag.adres';
/** Kapatılmayan uyarı bu kadar sonra kendiliğinden kalkar: tabletler çoktan bağlandı, kimse "tamam"a basmadı */
const UYARI_MS = 7 * 86_400_000;
const AYNI_AGDA_TUR = 2;
const BASKA_AGDA_TUR = 10;
const EN_COK = 4;
const YAN_EN_COK = 8;
/** Kullanım anı her istekte yazılmaz */
const YAZMA_ARASI_MS = 3_600_000;

interface Kullanilan {
  adres: string;
  kart: string;
  at: number;
}
interface Kayit {
  /** Tabletlerin bağlandığı adresler, son kullanılan sonda */
  kullanilan: Kullanilan[];
  /** Onlar dururken yanlarında olan, hiçbir tabletin bağlanmadığı adresler */
  yan?: string[];
  degisim?: AgAdresiDegisimi | null;
  /** Telefona haberi giden değişikliğin anı ve haberin gittiği an */
  haberi?: number;
  haberAt?: number;
}

/** Geçen turlarda görülen yeni adres ve kaç tur art arda görüldüğü */
let aday: { adres: string; tur: number } | null = null;
/** Son turdan beri bakılmış kasa adresleri: her istekte veritabanına gidilmez */
const bakilan = new Set<string>();
let haberSonra = 0;
export function adresTakibiSifirla() {
  aday = null;
  bakilan.clear();
  haberSonra = 0;
}

const oku = () => getSyncState<Kayit>(ANAHTAR);
const v4 = (adres: string) => adres.replace(/^::ffff:/i, '');
const agi = (adres: string) => adres.slice(0, adres.lastIndexOf('.'));
const bul = (aglar: NetAddressDTO[], adres: string | undefined) => aglar.find((a) => a.address === adres);
/** Tabletlerin bağlanabileceği adresler; sunucu yalnız bu bilgisayarı dinliyorsa hiç yok (Yönetim › Ağ söyler) */
const tabletAglari = (kartlar = networkInterfaces()) => {
  const info = networkInfo(kartlar);
  return info.loopbackOnly ? [] : gercekAglar(info);
};

/**
 * Ağdaki bir cihaz kasaya bağlandı: `yerel` bağlantının kasa tarafındaki adresi (server/app.ts, her istek). Yalnız bu
 * bilgisayarın gerçek kartındaki adres saklanır. Söylenmemiş değişikliği örtmez: bilgisayar adıyla bağlanan cihaz yeni adresi
 * kendisi bulur, öbürlerinin adresi listede kalır
 */
export function adresKullanildi(yerel: string | undefined, uzak: string | undefined, kartlar?: ReturnType<typeof networkInterfaces>, now = Date.now()) {
  if (!yerel || !uzak || isLoopback(uzak)) return;
  const adres = v4(yerel);
  if (bakilan.has(adres) || v4(uzak) === adres || isTailscaleV4(adres)) return;
  bakilan.add(adres);
  const ag = bul(tabletAglari(kartlar), adres);
  if (!ag) return;
  const kayit = oku() ?? { kullanilan: [] };
  const once = kayit.kullanilan.find((k) => k.adres === adres);
  if (once && now - once.at < YAZMA_ARASI_MS) return;
  const kullanilan = [...kayit.kullanilan.filter((k) => k !== once), { adres, kart: ag.name, at: now }].slice(-EN_COK);
  setSyncState(ANAHTAR, { ...kayit, kullanilan } satisfies Kayit);
}

/** Tabletlerin son bağlandığı adres */
export const tabletlerinAdresi = (): string | null => oku()?.kullanilan.at(-1)?.adres ?? null;

/** Bir tur. Değişiklik bu turda kesinleştiyse onu verir (bir kez) */
export function adresTuru(kartlar = networkInterfaces(), now = Date.now()): AgAdresiDegisimi | null {
  bakilan.clear();
  const aglar = tabletAglari(kartlar);
  const kayit = oku();
  const sonuncu = kayit?.kullanilan.at(-1);
  if (!aglar.length || !kayit || !sonuncu) {
    aday = null;
    return null;
  }
  const { degisim, kullanilan } = kayit;
  const kayip = kullanilan.filter((k) => !bul(aglar, k.adres) && sonuncu.at - k.at <= UYARI_MS);
  const son = kayip.at(-1);
  if (!son) {
    aday = null;
    // Yazıcısı kapanınca kartı kaybolur: yan adres, bir tablet ondan bağlanana kadar unutulmaz
    const yan = [...new Set([...(kayit.yan ?? []), ...aglar.map((a) => a.address)])].filter((x) => !kullanilan.some((k) => k.adres === x)).slice(-YAN_EN_COK);
    if (degisim && bul(aglar, degisim.eski)) kaydet({ ...kayit, yan, degisim: null }, `Kasa bilgisayarı eski ağ adresine döndü (${degisim.eski}): tabletler yeniden bağlanır`, 'info');
    else if (degisim || yan.join() !== (kayit.yan ?? []).join()) setSyncState(ANAHTAR, { ...kayit, yan, degisim: null } satisfies Kayit);
    return null;
  }
  // Söylenen değişikliğin süresi doldu, kimse "tamam"a basmadı: tabletler çoktan geçti, kaybolan adres unutulur. Sonradan
  // kullanılmış adres izlenir (süre kasa kapalıyken dolmuş, adres yeniden değişmiş olabilir)
  if (degisim && now - degisim.at > UYARI_MS) {
    aday = null;
    const kalan = kullanilan.filter((k) => bul(aglar, k.adres) || k.at > degisim.at);
    const yeni = bul(aglar, degisim.yeni);
    setSyncState(ANAHTAR, { ...kayit, degisim: null, kullanilan: kalan.length || !yeni ? kalan : [{ adres: yeni.address, kart: yeni.name, at: now }] } satisfies Kayit);
    return adresTuru(kartlar, now);
  }
  const kullanilanAg = bul(aglar, kullanilan.findLast((k) => bul(aglar, k.adres))?.adres);
  const yakin = aglar.find((a) => a.name === son.kart) ?? aglar.find((a) => agi(a.address) === agi(son.adres)) ?? kullanilanAg;
  const yeni = (yakin ?? aglar.find((a) => !kayit.yan?.includes(a.address)))?.address;
  // Yeni adres yok ya da zaten söylendi
  if (!yeni || degisim?.yeni === yeni) {
    aday = null;
    return null;
  }
  aday = { adres: yeni, tur: aday?.adres === yeni ? aday.tur + 1 : 1 };
  if (aday.tur < (yakin ? AYNI_AGDA_TUR : BASKA_AGDA_TUR)) return null;
  aday = null;
  const d: AgAdresiDegisimi = { eski: son.adres, yeni, at: now };
  kaydet({ ...kayit, degisim: d }, `Kasa bilgisayarının ağ adresi değişti: ${d.eski} → ${yeni}. Tabletler yeni karekod okutulana kadar bağlanamaz`, 'uyari');
  return d;
}

function kaydet(kayit: Kayit, message: string, severity: 'info' | 'uyari', userId: string | null = null) {
  const fx = new Effects();
  db.transaction((t) => {
    setSyncState(ANAHTAR, kayit);
    fx.audit(t, { userId, action: 'ag.adres', severity, message, data: { ...kayit.degisim } });
  });
  fx.emit({ topic: 'settings', kind: 'ag.adres', byUserId: userId ?? undefined });
  fx.flush();
}

/** Ekranda duran uyarı; kapatıldıysa, eski adres döndüyse ya da 7 gün geçtiyse yok */
export function adresDegisimi(now = Date.now()): AgAdresiDegisimi | null {
  const d = oku()?.degisim;
  return d && now - d.at <= UYARI_MS ? d : null;
}

/**
 * Tablete yazılacak ya da karekodu okutulacak adres: söylenen yeni adres, yoksa tabletlerin son bağlandığı, o da yoksa ilk
 * kart. Yalnız yazıcının ağı kaldıysa hiç yok (ekran kasanın ağda görünmediğini yazar)
 */
export function tabletUrl(kartlar = networkInterfaces(), now = Date.now()): string | null {
  const aglar = tabletAglari(kartlar);
  const kayit = oku();
  const kullanilan = kayit?.kullanilan.findLast((k) => bul(aglar, k.adres));
  return (bul(aglar, adresDegisimi(now)?.yeni) ?? bul(aglar, kullanilan?.adres) ?? aglar.find((a) => !kayit?.yan?.includes(a.address)))?.url ?? null;
}

/**
 * "Tabletleri bağladım": yalnız o ekranda görünen adresin uyarısını kapatır (arada yeniden değiştiyse yenisi kalır). Kaybolan
 * adresler unutulur, tabletler artık yeni adrestedir
 */
export function adresGoruldu(yeni: string, userId: string) {
  const kayit = oku();
  if (!kayit?.degisim || kayit.degisim.yeni !== yeni) return;
  const aglar = tabletAglari();
  const kart = bul(aglar, yeni)?.name ?? kayit.kullanilan.at(-1)?.kart ?? '';
  const kullanilan = [...kayit.kullanilan.filter((k) => k.adres !== yeni && bul(aglar, k.adres)), { adres: yeni, kart, at: Date.now() }];
  kaydet({ ...kayit, kullanilan, degisim: null }, `Kasa bilgisayarının yeni ağ adresi (${yeni}) görüldü: tabletler bağlandı`, 'info', userId);
}

/** Patronun telefonuna giden haber (api/_bildirim.ts metni alıcının dilinde yazar) */
export const adresBildirimi = (d: AgAdresiDegisimi) => ({
  kind: 'ag' as const,
  title: 'Kasa bilgisayarının ağ adresi değişti',
  body: `Tablet ve telefonlar eski adresle (${d.eski}) kasaya bağlanamaz. Kasa ekranındaki yeni karekodu okutun; yeni adres ${d.yeni}`,
});

/** Haber yalnız gündüz: modem gece adres verdiyse sabah, tabletler açılmadan */
const HABER_SAATLERI = [8, 23] as const;
/** Oynayan kablo telefonu doldurmasın */
const HABER_ARASI_MS = 6 * 3_600_000;
const HABER_YENIDEN_MS = 10 * 60_000;

/**
 * Dakikada bir (server/jobs.ts): adrese bakar; duran değişikliğin haberi gitmediyse gönderir. Haber kuyruğa girmez
 * (`anlikBildirim`): internet o sırada çoğu kez yoktur, dönünce eski adres de dönmüşse haber bayattır; öbür bildirimlerin
 * yerini de almaz
 */
export async function adresTiki(o: { gonder: (n: ReturnType<typeof adresBildirimi>) => Promise<boolean>; kartlar?: ReturnType<typeof networkInterfaces>; now?: number }): Promise<void> {
  const now = o.now ?? Date.now();
  adresTuru(o.kartlar, now);
  const d = adresDegisimi(now);
  const kayit = oku();
  if (!d || kayit?.haberi === d.at || now < haberSonra) return;
  if (kayit?.haberAt != null && now - kayit.haberAt < HABER_ARASI_MS) return;
  const saat = istanbulParts(now).hour;
  if (saat < HABER_SAATLERI[0] || saat >= HABER_SAATLERI[1]) return;
  haberSonra = now + HABER_YENIDEN_MS;
  if (!(await o.gonder(adresBildirimi(d)))) return;
  haberSonra = 0;
  const son = oku();
  if (son) setSyncState(ANAHTAR, { ...son, haberi: d.at, haberAt: now } satisfies Kayit);
}
