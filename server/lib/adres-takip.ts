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
 * - **Tabletlerin bildiği adres:** ağdaki bir cihazın kasaya gerçekten bağlandığı adres (`adresKullanildi`, her istekte
 *   bağlantının kasa tarafındaki ucu). Kart sırasından tahmin edilmez: yazıcıya giden sabit adresli ikinci kart ya da VPN
 *   ilk sırada olabilir. Hiç cihaz bağlanmayan kasada değişiklik de söylenmez.
 * - **Ne zaman bakar:** kasa açılınca ve dakikada bir; yalnız işletim sisteminin kart listesini okur, ağa istek atmaz.
 * - **Değişiklik:** bilinen adres artık hiçbir gerçek kartta yoksa ve yerine aynı yeni adres art arda görüldüyse: aynı
 *   kartta ya da aynı ağda iki tur, başka kartın başka ağındaysa on tur (modem yeniden açılırken yazıcının kartı tek
 *   başına kalır). Kopan kablo (adres yok) ve takılan ikinci kart (eski adres duruyor) değişiklik değildir.
 * - **Sonuç:** denetim kaydı, kasa ekranında yeni karekodlu şerit (src/components/AgAdresiSeridi.tsx) ve patronun
 *   telefonuna bir bildirim (`adresTiki`). Cihazlar geçmeden eski adres geri gelirse şerit kendiliğinden kalkar.
 * - Adres kendiliğinden sabitlenmez: Windows'a elle IP yazmak başka cihazla çakışabilir ya da modem değişince kasayı
 *   internetten koparır. Kalıcısı modemde yapılan sabitlemedir (şerit de bunu söyler).
 */
const ANAHTAR = 'ag.adres';
/** Kapatılmayan uyarı bu kadar sonra kendiliğinden kalkar: tabletler çoktan bağlandı, kimse "tamam"a basmadı */
const UYARI_MS = 7 * 86_400_000;
const AYNI_AGDA_TUR = 2;
const BASKA_AGDA_TUR = 10;

interface Kayit {
  /** Tabletlerin bildiği adres ve kartı */
  bilinen: string;
  kart?: string;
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
 * Ağdaki bir cihaz kasaya bağlandı: `yerel` bağlantının kasa tarafındaki adresi (server/app.ts, her istek). Bilinen adres
 * yokken saklanır; değişiklik söylendikten sonra yeni adrese geçen ilk cihazla o adres bilinen olur (sonra ilk adrese
 * dönülürse o da değişikliktir). Söylenmemiş değişikliği örtmez: bilgisayar adıyla bağlanan cihaz yeni adresi kendisi bulur
 */
export function adresKullanildi(yerel: string | undefined, uzak: string | undefined, kartlar?: ReturnType<typeof networkInterfaces>) {
  if (!yerel || !uzak || isLoopback(uzak)) return;
  const adres = v4(yerel);
  if (bakilan.has(adres) || v4(uzak) === adres || isTailscaleV4(adres)) return;
  bakilan.add(adres);
  const aglar = tabletAglari(kartlar);
  const ag = bul(aglar, adres);
  const kayit = oku();
  if (!ag || kayit?.bilinen === adres) return;
  if (!kayit) return setSyncState(ANAHTAR, { bilinen: adres, kart: ag.name } satisfies Kayit);
  if (!kayit.degisim || bul(aglar, kayit.bilinen)) return;
  setSyncState(ANAHTAR, { ...kayit, bilinen: adres, kart: ag.name, degisim: { ...kayit.degisim, yeni: adres } } satisfies Kayit);
}

export const tabletlerinAdresi = (): string | null => oku()?.bilinen ?? null;

/** Bir tur. Değişiklik bu turda kesinleştiyse onu verir (bir kez) */
export function adresTuru(kartlar = networkInterfaces(), now = Date.now()): AgAdresiDegisimi | null {
  bakilan.clear();
  const aglar = tabletAglari(kartlar);
  const kayit = oku();
  if (!aglar.length || !kayit) {
    aday = null;
    return null;
  }
  const { degisim, bilinen, kart } = kayit;
  if (bul(aglar, bilinen)) {
    aday = null;
    // Cihazlar geçmeden eski adres geri geldi
    if (degisim?.eski === bilinen) kaydet({ ...kayit, degisim: null }, `Kasa bilgisayarı eski ağ adresine döndü (${bilinen}): tabletler yeniden bağlanır`, 'info');
    return null;
  }
  // Bu değişiklik söylendi (uyarının süresi dolmuş olsa da yeniden söylenmez)
  if (degisim?.eski === bilinen && bul(aglar, degisim.yeni)) {
    aday = null;
    return null;
  }
  const yakin = aglar.find((a) => a.name === kart) ?? aglar.find((a) => agi(a.address) === agi(bilinen));
  const yeni = (yakin ?? aglar[0]!).address;
  aday = { adres: yeni, tur: aday?.adres === yeni ? aday.tur + 1 : 1 };
  if (aday.tur < (yakin ? AYNI_AGDA_TUR : BASKA_AGDA_TUR)) return null;
  aday = null;
  const son: AgAdresiDegisimi = { eski: bilinen, yeni, at: now };
  kaydet({ ...kayit, degisim: son }, `Kasa bilgisayarının ağ adresi değişti: ${bilinen} → ${yeni}. Tabletler yeni karekod okutulana kadar bağlanamaz`, 'uyari');
  return son;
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

/** Tablete yazılacak ya da karekodu okutulacak adres: söylenen yeni adres, yoksa tabletlerin bildiği, o da yoksa ilk kart */
export function tabletUrl(kartlar = networkInterfaces(), now = Date.now()): string | null {
  const aglar = tabletAglari(kartlar);
  return (bul(aglar, adresDegisimi(now)?.yeni) ?? bul(aglar, oku()?.bilinen) ?? aglar[0])?.url ?? null;
}

/** "Tabletleri bağladım": yalnız o ekranda görünen adresin uyarısını kapatır (arada yeniden değiştiyse yenisi kalır) */
export function adresGoruldu(yeni: string, userId: string) {
  const kayit = oku();
  if (!kayit?.degisim || kayit.degisim.yeni !== yeni) return;
  const kart = bul(tabletAglari(), yeni)?.name ?? kayit.kart;
  kaydet({ ...kayit, bilinen: yeni, kart, degisim: null }, `Kasa bilgisayarının yeni ağ adresi (${yeni}) görüldü: tabletler bağlandı`, 'info', userId);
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
