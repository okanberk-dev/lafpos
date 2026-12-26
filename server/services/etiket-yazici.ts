import { resolve } from 'node:path';
import { cevir } from '@shared/dil';
import { denemeEtiketi, rasterAyarla } from '@shared/etiket-cizim';
import { DURUM_SORUSU, type EtiketDili, etiketBaytlari, tsplDurumu, tsplHizala, ZPL_BOSALT, ZPL_HATA_SORUSU, ZPL_KIMLIK_SORUSU, zplDurumu, zplHatalari, zplHizala, type ZplKimligi, zplKimligi, type Koyuluk } from '@shared/etiket-dil';
import type { BeklemeNedeni, DenemeDurumuDTO, DenemeSonucuDTO, DenemeYaniti, EtiketAyariDTO, EtiketCihaziDTO, EtiketYaziciDurumuDTO, EtiketYaziciEngeli } from '@shared/etiket-ekrani';
import { alanAcik, ETIKET_ALANLARI, type EtiketAlani, type EtiketAlanlari, type EtiketDpi, type EtiketTuru, farkliAlanlar, RULO_SINIRI, type RuloBoyu, ruloOlcusu } from '@shared/etiket';
import { DPI_DPM, etiketYazicisiSinifi, type EtiketYaziciSinifi, kimlikCoz, ZEBRA_VID } from '@shared/etiket-yazici';
import { posEnv } from '@shared/pos-env';
import { fisDili } from '@shared/profil';
import { tx } from '../db/client';
import { env } from '../env';
import type { AuthUser } from '../lib/auth';
import { Effects } from '../lib/effects';
import { etiketAyari, etiketAyariYaz, type EtiketYaziciKaydi, kayitliDpi, kayitliOlcu, kimlikAyni, kimlikOkundu, kimlikTutar, type SeciliYazici, type WindowsAdi, type YaziciKimlikKaydi, yarimMi, yarimYaz } from '../lib/etiket-ayar';
import { type BellekObegi, bellegeEkle, bellekBosaldi, bellekEngeli, bellekKimligi, bellekKoprusuDustu, bellekKoptu, bellekSifirla, bellekSustu, bellekTasi, bellekYaniti, bellekYanitli, bellekYolu, sayacSifirla, sessiziBirak } from '../lib/etiket-bellek';
import { baskaProgramda, EtiketKopru, EtiketKopruError, type EtiketYazicisi, SanalYazici, sanalYaziciAyari, type UsbYazici, type YaziciDurumu } from '../lib/etiket-kopru';
import { bus } from '../lib/events';
import { conflict, HttpError, ileti } from '../lib/http';
import { kasaProfili } from '../lib/profil';
import { kasadaEkAcik } from '../lib/profil-kapisi';
import { fisYazicisi } from './fis-yazicisi';

/**
 * Mağaza kasasının etiket yazıcısı: köprünün yaşamı (etiket basımı açıkken çalışır), hangi yazıcıya basılacağı, ayarı,
 * deneme etiketi ve hizalama. Kurallar:
 *
 * - Yalnız etiket bastığı kesin olan tek yazıcı kendiliğinden bağlanır; ötekini kişi seçer. İkisi de değilse yazıcıya hiçbir
 *   şey gönderilmez, deneme etiketi de kendiliğinden basılmaz.
 * - Kişinin fiş için seçtiği yazıcı hiçbir zaman alınmaz, başka USB kapısında da. O olabilecek yazıcı ancak kişi seçerse
 *   bağlanır, önce ona hiçbir bayt gitmez. Fişlerin kendiliğinden gittiği yazıcı, etiket yazıcısı olduğu
 *   kesin değilse ancak kişinin onayıyla.
 * - Seçilen yazıcı çıkarılınca seçili kalır; başka USB kapısına takılsa da kimliğinden tanınıp yeniden bağlanır. O kendi
 *   yolunda takılıyken kimliği aynı ikinci yazıcı başka yazıcıdır: kişi seçerse dili ve çözünürlüğü baştan öğrenilir.
 * - Bağlı ZPL yazıcısına modeli ve çözünürlüğü sorulur (`~HI`); başka hiçbir yazıcıya sorulmaz. 203 ve 300 dpi basılır.
 *   Yazıcı söylemezse deneme etiketine bakan kişi söyler, o da yoksa adı. Hiçbiri bilmiyorsa iş başlamaz.
 * - Yarım kalan etiket gönderildiği yazıcıya yazılır. Seçim bırakılsa ya da değişse de o yazıcı kapatılıp açılana dek ona basılmaz.
 *
 * Baskı işi server/services/etiket-is.ts'te. Kafede köprü hiç kurulmaz.
 */

let kopru: EtiketYazicisi | null = null;
/** İçinde yarım etiket varken kaybolan (kapatılan ya da çıkarılan) yazıcılar: geri gelince yarım etiket silinmiş sayılır */
let kaybolanlar: YaziciKimlikKaydi[] = [];
/**
 * Yazıcı beklerken durumun yeniden sorulma aralığı; canlı ilerleme olayının en sık aralığı; yanıt vermeyen yazıcıya kimliğinin
 * yeniden sorulma aralığı; başka programın tuttuğu yazıcıya yeniden bakılma aralığı. Sayısını söyleyen Zebra'da
 * (server/lib/etiket-bellek.ts): etiketi çoksa yeniden sorma aralığı, sayılardan düşen etiketin kâğıda çıkma süresi, işin ilk
 * etiketinin duran sayacı en çok bekleyeceği süre, sayaç nedensiz durunca yazıcıya hatası sorulana ve iş kapanmışsa izlemenin
 * bitmesine kadar geçen süre, iş sürüyorsa "yanıt vermiyor" denene ve etiketi varken çıkarılıp takılan yazıcı hiç yanıt
 * vermezse beklemekten vazgeçilene kadar geçen süre (testler kısaltır)
 */
export const SURELER = { bekleme: 2_000, yayin: 500, kimlik: 5_000, tutulan: 30_000, hiz: 300, cikti: 1_000, ilk: 700, izleme: 5_000, duran: 30_000 };
/** Yazıcı tek işe ayrılır: baskı işi ya da deneme etiketi */
const kilit: { is: boolean; deneme: DenemeDurumuDTO | null } = { is: false, deneme: null };

/** Son çıkan deneme etiketi: "nasıl çıktı" yanıtı yalnız onun yazıcısına ve ölçüsüne yazılır */
let denenen: (Pick<BagliYazici, 'yol' | 'kimlik'> & Pick<DenemeSonucuDTO, 'dil' | 'dpi'>) | null = null;

export const isKilidi = (acik: boolean) => {
  kilit.is = acik;
};

/** Yazıcı boşaldı (deneme etiketi bitti) ya da bağlandı: içinde kalan etiketler izlenir (server/services/etiket-is.ts) */
let bosalinca: () => void = () => undefined;
export const yaziciBosalinca = (fn: () => void): void => {
  bosalinca = fn;
};
/** Yazıcıda çıkmayı bekleyen etiketler silinmeli mi (fiyatı değişti); server/services/etiket-is.ts verir */
let bellekSilinmeli: () => boolean = () => false;
export const silinmesiGerekince = (fn: () => boolean): void => {
  bellekSilinmeli = fn;
};
export const yaziciDolu = (): boolean => kilit.is || !!kilit.deneme;

export const etiketYayinla = (kind: 'yazici' | 'is') => {
  bus.publish({ topic: 'etiket', kind });
};

// ─── Köprünün yaşamı ─────────────────────────────────────────────────────────

/** Köprüyü (ya da deneme yazıcısını) kurar: demo ve testler kendininkini verir */
export function etiketKoprusunuKur(k: EtiketYazicisi | null): void {
  kopru?.stop();
  kopru = k;
  kaybolanlar = [];
  sorulan = null;
  tutulan = null;
  denenen = null;
  hatasiSusan = null;
  bellekSifirla();
  k?.on('hal', () => {
    if (kopru !== k) return;
    if (k.hal.asama !== 'hazir') bellekKoprusuDustu();
    etiketYayinla('yazici');
  });
  k?.on('cihaz', () => {
    if (kopru === k) cihazDegisti(k);
  });
}

/**
 * Köprüyü etiket basımının kapısına göre başlatır ya da durdurur: açılışta ve şube profili uygulanınca çağrılır. Kapı
 * kapalıysa (her kafe) hiçbir süreç başlamaz. Testlerde ve deneme sunucularında (ASILPOS_NO_JOBS) gerçek köprü kurulmaz
 */
export function etiketKoprusuAyarla(): void {
  if (!kasadaEkAcik('magazaEtiket')) {
    kopru?.stop();
    return;
  }
  if (!kopru) {
    const sanal = sanalYaziciAyari(posEnv(process.env, 'ETIKET_SANAL'));
    if (sanal) etiketKoprusunuKur(new SanalYazici({ ...sanal, dosya: resolve(env.dataDir, 'etiket-sanal.bin') }));
    else if (posEnv(process.env, 'NO_JOBS') !== '1') etiketKoprusunuKur(new EtiketKopru({ dir: resolve(env.dataDir, 'etiket-kopru') }));
  }
  kopru?.start();
}

/** Sunucu kapanırken: süren yazım varsa iş sonraki açılışta yarıda görünür */
export const etiketKoprusunuDurdur = (): void => kopru?.stop();

// ─── Tanıma ve seçim ─────────────────────────────────────────────────────────

interface Takili {
  cihaz: UsbYazici;
}

interface Aday extends Takili {
  ad: string;
  sinif: EtiketYaziciSinifi;
  /** Modelinden ya da kimliğinden bilinen dil */
  dil: EtiketDili | null;
  neden: 'dil' | 'cozunurluk' | null;
  engel: EtiketYaziciEngeli | null;
  /** Basılabilen çözünürlüğü (söyleyen varsa onunki, yoksa adının); null: bilinmiyor */
  dpi: EtiketDpi | null;
  /** Kafasının 203 dpi'da bastığı en büyük genişlik (mm) */
  enCok: number | null;
}

/** Başka programın tuttuğu Zebra: kendi Windows yazıcısı kaldırılınca bağlanır. Fişlerin gittiği yazıcı için söylenmez */
const zebraMi = (c: UsbYazici | null): boolean => !!c && (c.vid === ZEBRA_VID || c.kuyruklar.some((k) => [k.surucu, k.ad].some((ad) => /\b(?:zebra|zdesigner)\b/i.test(ad))));

const kimlikOf = (c: UsbYazici): YaziciKimlikKaydi => ({ vid: c.vid, pid: c.pid, seri: c.seri, uretici: c.uretici, model: c.model });

/** "Xprinter XP-420B"; model üreticiyle başlıyorsa bir kez. Kimlik okunamadıysa Windows'taki adı */
function cihazAdi(c: UsbYazici): string {
  const [u, m] = [c.uretici ?? '', c.model ?? ''];
  return (m.toLowerCase().startsWith(u.toLowerCase()) ? m : `${u} ${m}`).trim() || (c.kuyruklar[0]?.ad ?? '');
}

/** Yazıcı fişler için mi kullanılıyor (dosyanın başındaki kurallar). `onceki`: bu yazıcının etiket yazıcısı olarak kaydı, varsa */
function engelOf(a: Takili, sinif: EtiketYaziciSinifi, fis: ReturnType<typeof fisYazicisi>, onceki: SeciliYazici | null, liste: readonly Takili[]): EtiketYaziciEngeli | null {
  const c = a.cihaz;
  const adlar = c.kuyruklar.map((k) => k.ad);
  const { chosen, pick, printers } = fis;
  if (chosen) {
    const kapi = printers.find((p) => p.name === chosen)?.port ?? null;
    const kapisinda = (x: UsbYazici) => !!kapi && !!x.kapi && kapi.toUpperCase() === x.kapi.toUpperCase();
    // Başka kapıya taşınan yazıcının önceki Windows adları da onundur
    if (kapisinda(c) || kuyrukAdlari(a, onceki, liste).some((k) => k.ad === chosen)) return 'fis_secili';
    // Yazıcının kapısı bilinmiyorsa seçili USB fiş yazıcısının kendisi olabilir
    if (!c.kapi && (!kapi || /^USB/i.test(kapi))) return 'kapi';
    // Fişler için bir etiket yazıcısı seçilmiş ama kendi kapısında görünmüyor: başka kapıya takılmış hali bu olabilir
    if (!onceki && fis.etiketAdlari.has(chosen) && !liste.some((x) => kapisinda(x.cihaz) || x.cihaz.kuyruklar.some((k) => k.ad === chosen))) return 'kapi';
  }
  return sinif !== 'kesin' && pick.auto && pick.name && adlar.includes(pick.name) ? 'fis' : null;
}

function adaylar(): Aday[] {
  const liste: Takili[] = (kopru?.cihazlar() ?? []).map((cihaz) => ({ cihaz }));
  if (!liste.length) return [];
  const fis = fisYazicisi();
  const { secili } = etiketAyari();
  const sanal = kopru instanceof SanalYazici;
  // Seçili yazıcının kendi söylediği model ve çözünürlük, yoksa kişinin yanıtı, adlardan önce gelir
  const kayitli = seciliAday(secili, liste);
  return liste.map((a) => {
    const { cihaz } = a;
    const ad = cihazAdi(cihaz);
    const s = etiketYazicisiSinifi({
      yanit: secili?.dpm && a === kayitli ? { model: secili.model, dpm: secili.dpm } : null,
      kimlik: kimlikCoz(cihaz.id1284),
      surucu: cihaz.kuyruklar[0]?.surucu ?? null,
      kuyruklar: cihaz.kuyruklar.flatMap((k) => [k.surucu, k.ad]).filter(Boolean),
    });
    const sinif = sanal && s.sinif === 'bilinmiyor' ? 'kesin' : s.sinif;
    return { cihaz, ad, sinif, dil: s.dil ? (s.dil.toLowerCase() as EtiketDili) : null, neden: s.neden ?? null, engel: sanal ? null : engelOf(a, sinif, fis, a === kayitli ? secili : null, liste), dpi: s.nokta === 203 || s.nokta === 300 ? s.nokta : null, enCok: s.enCok };
  });
}

const basilabilir = (a: Aday) => a.sinif !== 'fis' && a.sinif !== 'desteklenmiyor' && a.engel !== 'fis_secili';

/**
 * Seçili yazıcının takılı olanı: kimliği aynı olan; birden çoksa son bağlandığı yoldaki, sonra Windows adı tutan. Birinin
 * üretici ve modeli henüz okunmadıysa ancak yolu, serisi ya da Windows adı da tutuyorsa o sayılır: aynı üreticinin fiş ve
 * etiket yazıcısı aynı donanım numarasını taşıyabilir, etiket ona gitmez. Kendi yolunda hâlâ o olabilecek bir yazıcı
 * takılıysa kimliği aynı olan öteki, taşınmış hali değildir: öğrenilen dil ve çözünürlük ona geçmez.
 * `uygun`: aranan yazıcılar (`liste` takılıların hepsidir)
 */
function seciliAday<T extends Takili>(secili: SeciliYazici | null, liste: T[], uygun: (a: T) => boolean = () => true): T | null {
  if (!secili) return null;
  const yoldaki = (a: T) => a.cihaz.yol === secili.yol;
  const adiTutan = (a: T) => a.cihaz.kuyruklar.some((k) => secili.kuyruklar.some((x) => x.ad === k.ad));
  const tutar = (a: T) => kimlikTutar(kimlikOf(a.cihaz), secili.kimlik);
  const aranan = liste.filter(uygun);
  const ayni = aranan.filter((a) => kimlikAyni(kimlikOf(a.cihaz), secili.kimlik));
  const olabilir = aranan.filter((a) => tutar(a) && (yoldaki(a) || adiTutan(a) || a.cihaz.seri !== null));
  const tutan = ayni.length ? ayni : olabilir;
  return tutan.find(yoldaki) ?? (liste.some((a) => yoldaki(a) && tutar(a)) ? null : (tutan.find(adiTutan) ?? tutan[0] ?? null));
}

/** Seçili yazıcı takılı ve ona basılabiliyor. Fiş yazıcısı olabilecek olan (`kapi`) ancak kişi seçtiyse */
function bagliAday(secili: SeciliYazici | null, liste: Aday[]): Aday | null {
  return seciliAday(secili, liste, (a) => basilabilir(a) && (a.engel !== 'kapi' || !!secili?.kisi));
}

/** Kimliği şu an okunmamış yazıcının bilinen kimliği ve adı korunur */
const taniniyor = (a: Aday, onceki: SeciliYazici | null | undefined): Pick<SeciliYazici, 'kimlik' | 'ad'> =>
  onceki && kimlikOkundu(onceki.kimlik) && !kimlikOkundu(kimlikOf(a.cihaz)) ? { kimlik: onceki.kimlik, ad: onceki.ad } : { kimlik: kimlikOf(a.cihaz), ad: a.ad };

/**
 * Yazıcının Windows adları: bugün kapısında olanlar ve önceki kapılarında kalanlar. Eski ad, Windows onu bu yazıcının
 * kapısından ayırdıysa (aynı kapıda artık yok) ya da takılı başka yazıcıya bağladıysa düşer: fişler ona gidebilir
 */
function kuyrukAdlari(a: Takili, onceki: SeciliYazici | null | undefined, liste: readonly Takili[]): WindowsAdi[] {
  const { kapi, kuyruklar } = a.cihaz;
  const baskasinda = (ad: string) => liste.some((x) => x !== a && x.cihaz.kuyruklar.some((k) => k.ad === ad));
  const eski = (onceki?.kuyruklar ?? []).filter((e) => !kuyruklar.some((k) => k.ad === e.ad) && !(kapi && e.kapi === kapi) && !baskasinda(e.ad));
  return [...eski, ...kuyruklar.map((k) => ({ ad: k.ad, kapi }))];
}

/**
 * `kayitli`: aynı yazıcının önceki kaydı; söylediği (ya da kişinin söylediği) çözünürlük ve model onunla gelir, başka USB
 * kapısında da. Kimliği okununca TSPL konuştuğu anlaşılan yazıcıda düşer: o hep 203 dpi'dır
 */
function seciliKaydi(a: Aday, liste: readonly Aday[], kisi: boolean, kayitli?: SeciliYazici): SeciliYazici {
  const onceki = kayitli && a.dil === 'tspl' ? cozunurluksuz(kayitli) : kayitli;
  const okundu = kimlikOkundu(kimlikOf(a.cihaz));
  return {
    ...onceki,
    ...taniniyor(a, onceki),
    yol: a.cihaz.yol,
    kisi,
    dil: onceki?.dil ?? null,
    kuyruklar: kuyrukAdlari(a, onceki, liste),
    // Kimliği okunamadan dönen yazıcının adından bilinen çözünürlüğü ve genişliği korunur
    dpi: onceki?.dpm || (!a.dpi && !okundu) ? (onceki?.dpi ?? null) : a.dpi,
    enCok: a.enCok ?? (okundu ? null : (onceki?.enCok ?? null)),
  };
}

/** Yazıcının ya da kişinin söylediği çözünürlük unutulur; adınınki kalır */
const cozunurluksuz = ({ dpm: _dpm, dpmKaynak: _kaynak, model: _model, ...kalan }: SeciliYazici): SeciliYazici => kalan;

/** Fiş yazıcısının ekrandaki durumu değiştiyse açılış verisi yenilensin (seçilen yazıcının adları fişlere ayrılmaz) */
function fisDurumuyla<T>(fn: () => T): T {
  const ozet = () => {
    const f = fisYazicisi();
    return JSON.stringify([f.pick.name, f.otomatikFis, f.yenidenAc, f.yalnizDogrudan]);
  };
  const once = ozet();
  const sonuc = fn();
  if (ozet() !== once) bus.publish({ topic: 'settings', kind: 'ayar.yazici' });
  return sonuc;
}

/** Kimliği okunmamış takılı yazıcı aranan olabilir: o varken yazıcı kapandı sayılmaz */
const takiliMi = (kimlik: YaziciKimlikKaydi) => !!kopru?.cihazlar().some((c) => kimlikTutar(kimlikOf(c), kimlik));

/** Yarım etiketin tek kapısı: konunca da silinince de yazıcının eski "kayboldu" izi düşer (iz sonraki engeli kaldırmasın) */
export function yarimEtiketYaz(kimlik: YaziciKimlikKaydi, var_: boolean): void {
  yarimYaz(kimlik, var_);
  kaybolanlar = kaybolanlar.filter((k) => !kimlikTutar(k, kimlik));
}

/** Takılı yazıcılar değişti: tek kesin etiket yazıcısı bağlanır, seçili olanın yolu ve Windows adları tazelenir */
function cihazDegisti(k: EtiketYazicisi): void {
  // Köprü çökünce de liste boşalır ama yazıcı çıkarılmamıştır (`bellekKoprusuDustu`): hali aynı turun sonunda belli olur
  queueMicrotask(() => {
    if (kopru !== k || k.hal.asama !== 'hazir') return;
    // İçindeki etiketler silinmiş olabilir, geri gelince yeniden sorulur
    const yol = bellekYolu();
    if (yol && !k.cihazlar().some((x) => x.yol === yol)) bellekKoptu(yol);
    bosalinca();
    for (const kimlik of etiketAyari().yarimlar) {
      // Kimliği okunmadan kaybolanın izi, okunmuş haliyle dönen yazıcınındır
      const kayboldu = kaybolanlar.some((k) => kimlikAyni(k, kimlik) || (!kimlikOkundu(k) && kimlikTutar(k, kimlik)));
      if (!takiliMi(kimlik)) {
        if (!kayboldu) kaybolanlar.push(kimlik);
      } else if (kayboldu && (!kimlikOkundu(kimlik) || kopru?.cihazlar().some((c) => kimlikAyni(kimlikOf(c), kimlik)))) {
        // Dönen, kimliği okunmamış başka yazıcı olabilir: engel ancak kimliği okununca kalkar
        yarimEtiketYaz(kimlik, false);
        etiketYayinla('yazici');
      }
    }
  });
  if (!k.cihazlar().some((x) => x.yol === hatasiSusan)) hatasiSusan = null;
  fisDurumuyla(otomatikBagla);
  if (tutulan) {
    const { yol, kuyruklar } = tutulan;
    if (!k.cihazlar().some((x) => x.yol === yol)) tutulan = null;
    // Kapısındaki Windows yazıcısı kaldırılmış olabilir: aralık beklenmez
    else if (kuyruklar !== kuyrukIzi(yol)) void tutulanaBak(tutulan);
  }
  if (sorulan) {
    const c = k.cihazlar().find((x) => x.yol === sorulan!.yol);
    if (!c || (sorulan.okunmadan && !okunmadi(c))) sorulan = null;
  }
  kimligiSor();
  etiketYayinla('yazici');
}

/** Fiş yazıcısı seçimi ya da Windows'un yazıcı listesi değişti: etiket yazıcısı USB'den çıkmadan bağlanabilir ya da bırakılabilir */
export function fisYazicisiDegisti(): void {
  if (!kopru || !kasadaEkAcik('magazaEtiket')) return;
  fisDurumuyla(otomatikBagla);
  kimligiSor();
  etiketYayinla('yazici');
}

/**
 * Takılı, yalnız etiket basan yazıcıların Windows adlarını saklar: fişler onlara gitmez (`taninanlar`). Ad, kapısından
 * ayrıldıysa ya da takılı başka tür bir yazıcının olduysa düşer; kimliği henüz okunmayan yazıcı bir şey değiştirmez
 */
function taninanlariYaz(liste: readonly Aday[]): void {
  const { taninanlar } = etiketAyari();
  const etiketci = (a: Aday) => a.sinif === 'kesin' || a.sinif === 'desteklenmiyor';
  const adi = (a: Aday, ad: string) => a.cihaz.kuyruklar.some((k) => k.ad === ad);
  const yeni = liste.filter(etiketci).flatMap((a) => a.cihaz.kuyruklar.map((k): WindowsAdi => ({ ad: k.ad, kapi: a.cihaz.kapi })));
  const eski = taninanlar.filter((e) => !yeni.some((k) => k.ad === e.ad) && !liste.some((a) => (adi(a, e.ad) ? kimlikOkundu(kimlikOf(a.cihaz)) : a.cihaz.kapi !== null && a.cihaz.kapi === e.kapi)));
  const sonuc = [...eski, ...yeni];
  if (JSON.stringify(sonuc) !== JSON.stringify(taninanlar)) etiketAyariYaz({ taninanlar: sonuc });
}

function otomatikBagla(): void {
  yaziciyiBagla();
  bellegiTasi();
}

/**
 * Bağlı yazıcı, bekleyen etiketlerin gittiği yazıcının başka USB kapısındaki hali mi: kimliği tutuyor ve önceki kapısında
 * aynısı durmuyor (`seciliAday` gibi). Öyleyse etiketleri izlenmeye orada devam eder
 */
function bellegiTasi(): void {
  const [yol, kimlik, y] = [bellekYolu(), bellekKimligi(), bagliYazici()];
  if (!kimlik || !y || y.yol === yol || !kimlikTutar(y.kimlik, kimlik)) return;
  if (!kopru?.cihazlar().some((c) => c.yol === yol && kimlikTutar(kimlikOf(c), kimlik))) bellekTasi(y.yol);
}

function yaziciyiBagla(): void {
  taninanlariYaz(adaylar());
  const liste = adaylar();
  const { secili, yarimlar } = etiketAyari();
  if (secili) {
    const a = bagliAday(secili, liste);
    if (a) {
      const yeni = seciliKaydi(a, liste, secili.kisi, secili);
      // Kimliği yeni okunan yazıcının yarım etiketi de tam kimliğiyle durur
      if (JSON.stringify(yeni) !== JSON.stringify(secili)) etiketAyariYaz({ secili: yeni, yarimlar: yarimlar.map((k) => (kimlikAyni(k, secili.kimlik) ? yeni.kimlik : k)) });
      return;
    }
    // Windows adından bağlanmıştı, kimliği okununca basılamayan model çıktı ya da çözünürlüğünü söyledi: takılı görünmeyen
    // yazıcı diye beklenmez. Söylediği çözünürlük, yerine başkası bağlanana dek saklanır: yeniden bağlanıp sorulmaz
    const cikan = secili.kisi || (kimlikOkundu(secili.kimlik) && !secili.dpm) ? null : seciliAday(secili, liste);
    if (cikan?.sinif !== 'fis' && cikan?.sinif !== 'desteklenmiyor') return;
    if (!secili.dpm) etiketAyariYaz({ secili: null });
  }
  const kesin = liste.filter((a) => a.sinif === 'kesin' && basilabilir(a));
  if (kesin.length === 1 && !kesin[0]!.engel) etiketAyariYaz({ secili: seciliKaydi(kesin[0]!, liste, false) });
}

// ─── Yazıcının kendini tanıtması ─────────────────────────────────────────────

/**
 * Kimliği sorulan bağlantı: yazıcı çıkarılıp takılınca ya da kişi yeniden seçince bir daha sorulur. `okunmadan`: yanıt
 * vermediğinde Windows da onu okuyamıyordu; okuyunca baştan sorulur
 */
let sorulan: { yol: string; okunmadan: boolean } | null = null;
/** Yazıcıda süren kimlik sorusu ya da izleme (`siraAl`) */
let suranKimlik: Promise<unknown> | null = null;
/** Onun bitmesini bekleyen baskı ve deneme isteği */
let bekleyenIstek = 0;
export const istekBekliyor = (): boolean => bekleyenIstek > 0;
const KIMLIK_DENEMESI = 3;

/** Windows yazıcının kimliğini okuyamadı ya da aygıtı açamadı */
const okunmadi = (c: UsbYazici) => !kimlikOkundu(kimlikOf(c)) || c.hata !== null;

/**
 * Başka programın tuttuğu yazıcı. Köprü bunu yalnız kimliği okunmamış yazıcıda bildirir (`UsbYazici.hata`); kimliği
 * okunduktan sonra tutulan, soru ya da yazım ona ulaşmayınca anlaşılır. Bırakılana dek arada bir bakılır (bayt gitmez)
 */
let tutulan: { yol: string; kuyruklar: string } | null = null;
/** Süren yazımın yazıcısı: ikinci kez açılamaması kendi yazımımızdandır */
let yazilan: string | null = null;

/** Yazıcının kapısındaki Windows yazıcıları, karşılaştırmak için; takılı değilse boş */
const kuyrukIzi = (yol: string): string => JSON.stringify(kopru?.cihazlar().find((c) => c.yol === yol)?.kuyruklar ?? []);
const tutuluyorMu = (c: UsbYazici) => baskaProgramda(c.hata) || tutulan?.yol === c.yol;

/** Yazıcıya ulaşıldı mı. Tutulan yazıcının kimliği bırakılınca baştan sorulur */
function erisimYaz(yol: string, tutuluyor: boolean): void {
  if (tutuluyor === (tutulan?.yol === yol)) return;
  if (tutuluyor) {
    if (sorulan?.yol === yol) sorulan = null;
    tutulaniIzle((tutulan = { yol, kuyruklar: kuyrukIzi(yol) }));
  } else {
    tutulan = null;
    kimligiSor();
  }
  etiketYayinla('yazici');
}

/** Köprünün `durum`u; yazıcıyı başka programın tutup tutmadığı da yanıttan anlaşılır */
async function yaziciyaSor(yol: string, soru?: Uint8Array): Promise<YaziciDurumu> {
  const yazimda = yazilan === yol;
  const d = await kopru!.durum(yol, soru);
  if (!yazimda && yazilan !== yol) erisimYaz(yol, !!d.tutuluyor);
  return d;
}

function tutulaniIzle(bu: NonNullable<typeof tutulan>): void {
  setTimeout(() => {
    if (tutulan === bu) void tutulanaBak(bu).then(() => tutulan === bu && tutulaniIzle(bu));
  }, SURELER.tutulan).unref?.();
}

/** Yalnız bağlı yazıcıya bakılır: fişler için seçilen ya da bırakılan yazıcı izlenmez. Süren işe ve soruya karışmaz */
async function tutulanaBak(bu: NonNullable<typeof tutulan>): Promise<void> {
  if (bagliYazici()?.yol !== bu.yol) {
    tutulan = null;
    return etiketYayinla('yazici');
  }
  if (kilit.is || kilit.deneme || suranKimlik) return;
  bu.kuyruklar = kuyrukIzi(bu.yol);
  await soruSur(async () => (yaziciDolu() ? null : yaziciyaSor(bu.yol).catch(() => null)));
}

/** Kimliği sorulacak yazıcı: bağlı, ZPL konuşan ve başka programın tutmadığı (tutulan yazıcıya bayt ulaşmaz) */
function sorulacakYazici(): UsbYazici | null {
  const y = bagliYazici();
  const c = y?.dil === 'zpl' ? kopru?.cihazlar().find((x) => x.yol === y.yol) : null;
  return c && !tutuluyorMu(c) ? c : null;
}

/**
 * Baskı ve deneme, süren kimlik sorusunun yanıtından sonra başlar: yanıt yazıcının basamadığını ya da etiketin daha dar
 * çizileceğini söyleyebilir. Baskı sürerken yeni soru gitmez. `istek`in ilk beklemesine kadarki bölümü (denetimler ve yazıcının
 * kilidi) sırada bekleyen sorulardan önce, araya hiçbir şey girmeden çalışır
 */
export async function siraAl<T>(istek: () => T | Promise<T>): Promise<T> {
  bekleyenIstek++;
  try {
    while (suranKimlik) await suranKimlik;
    return istek();
  } finally {
    bekleyenIstek--;
  }
}

/**
 * Soru bitene dek baskı, deneme ve başka soru bekler (`siraAl`); bekleyen istek varsa önce o başlar. Sıra beklendiyse yazıcı
 * bu arada işe başlamış olabilir: soru buna kendisi bakar (`yaziciDolu`). Yanıtını da kendi içinde yazar: bekleyen istek onu
 * görerek başlar
 */
export async function soruSur<T>(sor: () => Promise<T>): Promise<T> {
  // Süren soru bitti ama istek daha başlamadıysa onun sırası gelsin (tek tur sürer)
  while (suranKimlik || bekleyenIstek) await suranKimlik;
  const soru = sor();
  // Sorunun hatası bekleyenleri düşürmez
  const bitti = soru.then(() => undefined, () => undefined);
  suranKimlik = bitti;
  try {
    return await soru;
  } finally {
    if (suranKimlik === bitti) suranKimlik = null;
  }
}

/**
 * Bağlı ZPL yazıcısına modelini ve çözünürlüğünü sorar (`~HI`), bağlantı başına bir kez. Yanıt gelmezse iki kez daha: yeni
 * açılan yazıcı henüz hazır olmayabilir. Baskı ya da deneme sürerken sorulmaz, bitmesi beklenir. Yazıcıyı başka program
 * tutuyorsa soru ona ulaşmamıştır: bırakılınca baştan sorulur (`erisimYaz`). Ardından durumu bir kez sorulur: yanıt veren
 * yazıcı sonra susarsa etiket gitmez, nedeni aranır. Sayısını söyleyen yazıcıya hata sorusu da burada gider: onu yanıtlamayan
 * şimdiden bilinir, sonra gelen iş yanıtsız soruyu beklemez
 */
function kimligiSor(): void {
  const c = sorulacakYazici();
  if (!c || sorulan?.yol === c.yol) return;
  const bu = (sorulan = { yol: c.yol, okunmadan: okunmadi(c) });
  void (async () => {
    for (let n = 0; n < KIMLIK_DENEMESI; ) {
      if (sorulan !== bu || sorulacakYazici()?.yol !== bu.yol) {
        if (sorulan === bu) sorulan = null;
        return;
      }
      if (!yaziciDolu()) {
        const yanit = await soruSur(async () => {
          if (yaziciDolu() || sorulacakYazici()?.yol !== bu.yol) return undefined;
          const kimlik = await yaziciyaSor(bu.yol, ZPL_KIMLIK_SORUSU).then((d) => zplKimligi(d.yanit), () => null);
          // Bekleyen istek yanıtın yazılmış halini görür
          if (kimlik && sorulan === bu) {
            bu.okunmadan = false;
            kimligiYaz(bu.yol, kimlik);
          }
          return kimlik;
        });
        if (yanit !== undefined) n++;
        if (sorulan !== bu) return;
        if (yanit) return durumuTani(bu.yol);
        if (n === KIMLIK_DENEMESI) await durumuTani(bu.yol);
      }
      if (n < KIMLIK_DENEMESI) await new Promise<void>((tamam) => setTimeout(tamam, SURELER.kimlik).unref?.());
    }
  })().catch((e) => console.error('[etiket] yazıcının kimliği yazılamadı:', e instanceof Error ? e.message : e));
}

/** Bağlanan yazıcı durumunu ve hatasını söylüyor mu (yanıtları `etiketDurumuSor` ve `zebraNedeni` yazar) */
async function durumuTani(yol: string): Promise<void> {
  await soruSur(async () => {
    if (yaziciDolu() || yarimMi() || sorulacakYazici()?.yol !== yol) return;
    const d = await etiketDurumuSor(yol, 'zpl', true).catch(() => null);
    if (d?.sayili) await zebraNedeni(yol, true).catch(() => null);
  });
  bosalinca();
}

/** Yazıcının yanıtı saklanır; aynı yanıt hiçbir şeyi değiştirmez */
function kimligiYaz(yol: string, { model, dpm }: ZplKimligi): void {
  const { secili } = etiketAyari();
  if (secili?.yol !== yol || (secili.dpm === dpm && secili.dpmKaynak === 'yazici' && secili.model === model)) return;
  fisDurumuyla(() => {
    etiketAyariYaz({ secili: { ...secili, dpm, dpmKaynak: 'yazici', model } });
    // Kafanın genişliği modelden; çözünürlüğü basılamıyorsa yerine takılı başka yazıcı bağlanabilir
    otomatikBagla();
  });
  etiketYayinla('yazici');
}

export interface BagliYazici {
  yol: string;
  kimlik: YaziciKimlikKaydi;
  ad: string;
  dil: EtiketDili | null;
  /** Dil modelden bilinmiyor: deneme etiketinden sonra sorulur */
  dilSorulur: boolean;
  /** Basılacağı çözünürlük; null: bilinmiyor, iş başlamaz. TSPL yazıcısı hep 203'tür */
  dpi: EtiketDpi | null;
}

export function bagliYazici(): BagliYazici | null {
  if (kopru?.hal.asama !== 'hazir') return null;
  const { secili } = etiketAyari();
  const a = bagliAday(secili, adaylar());
  if (!a) return null;
  const dil = a.dil ?? secili!.dil;
  return { yol: a.cihaz.yol, ...taniniyor(a, secili), dil, dilSorulur: !a.dil, dpi: dil === 'tspl' ? 203 : kayitliDpi(secili) };
}

/** Çözünürlüğü deneme etiketinden sonra kişiye sorulur: ZPL yazıcısı, kendi söylemediyse (adı söylese de) */
const dpiSorulsun = (dil: EtiketDili, secili: SeciliYazici | null): boolean => dil === 'zpl' && !(secili?.dpm && secili.dpmKaynak === 'yazici');

/** Bir soru beklendikten sonra: basılacak yazıcı hâlâ o mu (çıkarılmadı, basılamayan model çıkmadı, fişlere geçmedi) */
export function ayniYazici(y: BagliYazici): boolean {
  const simdi = bagliYazici();
  return simdi?.yol === y.yol && simdi.dil === y.dil;
}

export function etiketYaziciDurumu(): EtiketYaziciDurumuDTO {
  const kayit = etiketAyari();
  const { secili } = kayit;
  const liste = adaylar();
  const a = kopru?.hal.asama === 'hazir' ? bagliAday(secili, liste) : null;
  const dil = a ? (a.dil ?? secili!.dil) : null;
  const fis = fisYazicisi();
  const sanal = kopru instanceof SanalYazici;
  // Takılı ama basılamıyor (çözünürlüğü, fişler için seçilmiş olması): "takılı değil" denmez, nedeni listede yazar
  const basilamaz = !a && !!seciliAday(secili, liste);
  return {
    kopru: kopru?.hal.asama ?? 'kapali',
    sanal,
    bagli: a ? { ad: taniniyor(a, secili).ad } : null,
    kopuk: secili && !a && !basilamaz ? secili.ad : null,
    dil,
    dilSorulur: !!a && !a.dil,
    dpi: dil === 'tspl' ? 203 : dil ? kayitliDpi(secili) : null,
    yarim: yarimMi(kayit),
    deneme: kilit.deneme,
    cihazlar: liste.map((x): EtiketCihaziDTO => ({ yol: x.cihaz.yol, ad: x.ad, sinif: x.sinif, neden: x.neden, engel: x.engel, bagli: x === a, baskaProgram: basilabilir(x) && !x.engel && zebraMi(x.cihaz) && tutuluyorMu(x.cihaz) })),
    fisPenceresi: fis.yenidenAc,
    fisYazicisiYok: !sanal && fis.printers.length > 0 && !fis.pick.name,
  };
}

export function etiketAyariDTO(k: EtiketYaziciKaydi = etiketAyari()): EtiketAyariDTO {
  const { enCok, nokta } = kayitliOlcu(k);
  return { rulo: k.rulo, sag: k.sag, asagi: k.asagi, ters: k.ters, koyuluk: k.koyuluk, enCok, nokta, ...(k.secili?.ustSifir ? { ustSifir: true } : {}), ...(k.alanlar ? { alanlar: k.alanlar } : {}), surum: k.surum };
}

// ─── Hatalar ─────────────────────────────────────────────────────────────────

export const yaziciYok = () => conflict(ileti('hata.etiket_yazici_yok'), 'etiket_yazici_yok');
export const yarimEtiket = () => conflict(ileti('hata.etiket_yarim'), 'etiket_yarim');
export const dilBilinmiyor = () => conflict(ileti('hata.etiket_dil_bilinmiyor'), 'etiket_dil_bilinmiyor');
/** Kimse söylemeden basılmaz: 300 dpi yazıcıda etiket küçük çıkar. TSPL yazıcısında hiç olmaz (`BagliYazici.dpi`) */
export const cozunurlukBilinmiyor = () => conflict(ileti('hata.etiket_cozunurluk_bilinmiyor'), 'etiket_cozunurluk_bilinmiyor');
const denemeEski = () => conflict(ileti('hata.etiket_deneme_eski'), 'etiket_deneme_eski');
const denemeSuruyor = () => conflict(ileti('hata.etiket_yazici_mesgul.deneme'), 'etiket_yazici_mesgul');
const isSuruyor = () => conflict(ileti('hata.etiket_yazici_mesgul.is'), 'etiket_yazici_mesgul');

/** Yazıcıda süren başka iş varsa 409 */
export function yaziciBos(): void {
  if (kilit.is) throw isSuruyor();
  if (kilit.deneme) throw denemeSuruyor();
}

// ─── Yazma ───────────────────────────────────────────────────────────────────

/** Yazıcıya yazar; yarım kalan yazımı kayda geçirir: yazıcı kapatılıp açılana dek ona yeniden basılmaz */
export async function etiketYaz({ yol, kimlik }: BagliYazici, veri: Uint8Array, bekliyor?: () => void): Promise<void> {
  if (!kopru) throw new EtiketKopruError('kapali', 'Etiket yazıcısı köprüsü çalışmıyor');
  yazilan = yol;
  try {
    await kopru.yaz(yol, veri, bekliyor).finally(() => (yazilan = null));
  } catch (e) {
    if (e instanceof EtiketKopruError && !e.yarim && baskaProgramda(e.message)) erisimYaz(yol, true);
    if (e instanceof EtiketKopruError && e.yarim) {
      yarimEtiketYaz(kimlik, true);
      // Yazıcı kapatılıp açılacak: belleğindekiler silinir
      bellekKoptu(yol);
      // Yazım sürerken çıkarıldı: geri gelince silinmiş sayılır
      if (kopru?.hal.asama === 'hazir' && !takiliMi(kimlik)) kaybolanlar.push(kimlik);
    }
    throw e;
  }
  erisimYaz(yol, false);
}

export const etiketYazimiBirak = (yol: string): Promise<void> => kopru?.iptal(yol) ?? Promise.resolve();

export interface SorulanDurum {
  neden: BeklemeNedeni | null;
  yanitli: boolean;
  /** USB kapısı hata bildiriyor; neden bilinmiyorsa (`neden` null) yazıcının susması bundan olabilir */
  hata: boolean;
  /** Yazıcı kaç etiketinin kaldığını söyledi (ZPL) */
  sayili: boolean;
  /** Çıkan etiketin alınması bekleniyor (etiketi ayıran Zebra) */
  alinmadi: boolean;
  /** Yazıcıyı başka program tutuyor: soru ona ulaşmadı */
  tutuluyor: boolean;
}

/**
 * Yazıcının baskıya engel durumu (`neden`, yoksa null) ve sorulara yanıt verip vermediği. Yanıt vermeyen yazıcıda durum
 * bilinmez, baskı sürer. `soru: false`: yazıcının dilindeki soru atlanır, yalnız USB kapısının durumu okunur. Takılalı yanıt
 * vermiş ya da kapısı hata bildiren Zebra susarsa nedeni önce USB kapısından, sonra yazıcının hata listesinden okunur (nedenini
 * söyleyen, yanıt vermiş sayılır)
 */
export async function etiketDurumuSor(yol: string, dil: EtiketDili, soru: boolean): Promise<SorulanDurum> {
  if (!kopru) return { neden: null, yanitli: false, hata: false, sayili: false, alinmadi: false, tutuluyor: false };
  const soruldu = Date.now();
  const d = await yaziciyaSor(yol, soru ? DURUM_SORUSU[dil] : undefined);
  const z = dil === 'zpl' ? zplDurumu(d.yanit) : null;
  const y = dil === 'tspl' ? tsplDurumu(d.yanit) : z;
  const neden: BeklemeNedeni | null = y?.kapakAcik ? 'kapak' : y?.seritYok ? 'serit' : d.kagitYok || y?.kagitYok || y?.sikisma ? 'kagit' : z?.kafaSicak ? 'sicak' : y?.duraklatildi ? 'durakladi' : null;
  if (z) bellekYaniti(yol, z, { cikti: SURELER.cikti, soruldu, engelli: !!neden });
  const sustu = soru && dil === 'zpl' && !z && !d.tutuluyor;
  const aranan = sustu && !neden && (bellekYanitli(yol) || d.hata) ? await zebraNedeni(yol) : null;
  const bulunan = neden ?? aranan;
  if (sustu) {
    bellekSustu(!bulunan && !d.hata);
    sessiziBirak(yol, SURELER.duran);
  } else if (bulunan) sayacSifirla();
  else if (soru && dil === 'zpl' && (!z || z.alinmadi)) bellekEngeli();
  return { neden: bulunan, yanitli: d.yanit.length > 0 || !!aranan, hata: !!d.hata, sayili: !!z, alinmadi: !!z?.alinmadi, tutuluyor: !!d.tutuluyor };
}

/** Sayısını söylerken hata sorusunu yanıtlamayan yazıcının yolu; çıkarılınca unutulur */
let hatasiSusan: string | null = null;

/**
 * Susan ya da sayacı duran Zebra'nın hata listesi (`~HQES`). Baskı isteği bekliyorsa sorulmaz: soru onu geciktirir.
 * `izlerken`: takılalı bir kez yanıtlamadıysa bir daha sorulmaz (yanıtsız soru 1,5 saniye sürer, o arada gelen iş onu bekler)
 */
export async function zebraNedeni(yol: string, izlerken = false): Promise<BeklemeNedeni | null> {
  if (bekleyenIstek || (izlerken && hatasiSusan === yol)) return null;
  const d = await yaziciyaSor(yol, ZPL_HATA_SORUSU);
  const h = zplHatalari(d.yanit);
  if (h) hatasiSusan = null;
  else if (izlerken && !d.tutuluyor && kopru?.cihazlar().some((c) => c.yol === yol)) hatasiSusan = yol;
  const neden = !h ? null : h.kapakAcik ? 'kapak' : h.seritYok ? 'serit' : h.kagitYok ? 'kagit' : h.kafaSicak ? 'sicak' : h.duraklatildi ? 'durakladi' : h.hizalaGerek ? 'hizala' : null;
  if (neden) bellekEngeli();
  return neden;
}

/**
 * Zebra'nın belleğindeki etiketleri siler; silinen öbekler döner. Yazıcı 15 saniyede almazsa yazım bırakılır: yarım etiket
 * gibi, kapatılıp açılınca silinir
 */
export async function bellegiBosalt(y: BagliYazici): Promise<BellekObegi[]> {
  await etiketYaz(y, ZPL_BOSALT, () => void etiketYazimiBirak(y.yol));
  return bellekBosaldi(y);
}

const yazmaHatasi = (e: unknown, y: BagliYazici): unknown => {
  if (!(e instanceof EtiketKopruError)) return e;
  if (e.kod === 'mesgul') return denemeSuruyor();
  if (!e.yarim && baskaProgramda(e.message) && zebraMi(kopru?.cihazlar().find((c) => c.yol === y.yol) ?? null)) return conflict(ileti('hata.etiket_baska_program'), 'etiket_baska_program');
  return e.kod === 'yazilamadi' ? conflict(ileti('hata.etiket_yazilamadi'), 'etiket_yazilamadi') : yaziciYok();
};

/** Deneme etiketi yazıcının bu durumlarında hiç gönderilmez: kişi düzeltip yeniden basar */
const HAZIR_DEGIL = { kapak: 'hata.etiket_yazici_hazir_degil.kapak', serit: 'hata.etiket_yazici_hazir_degil.serit', durakladi: 'hata.etiket_yazici_hazir_degil.durakladi', sicak: 'hata.etiket_yazici_hazir_degil.sicak', alinmadi: 'hata.etiket_yazici_hazir_degil.alinmadi' } as const;

/**
 * Deneme etiketi; `hizala` ise önce yazıcı iki etiketin arasını öğrenir. Yazıcının durumu önce sorulur (dili bilinmiyorsa
 * yalnız USB kapısından). "Kâğıt yok" diyen yazıcıya yine gönderilir: rulo takılı ama arası öğrenilmemişse de öyle der ve
 * çaresi hizalamadır (arasını bulamadığını söyleyene de); neden sonuçla birlikte döner. Çözünürlüğü bilinmeyen yazıcıya 203 dpi basılır (`dpi`: kişinin denettiği
 * çözünürlük); ZPL yazıcısı kendi söylemediyse hizalamadan sonra da sorulur. Takılan yazımın nedeni yazım bitene dek yeniden okunur. Yazıcı
 * yanıtını verirken değişebilir (modeli okunur, çıkarılır): etiket ondan sonra çizilir
 */
export const denemeBas = (o: DenemeIstegi = {}): Promise<DenemeSonucuDTO> => siraAl(() => denemeyiBas(o));

interface DenemeIstegi {
  hizala?: boolean;
  dil?: EtiketDili;
  dpi?: EtiketDpi;
}

/** Yazıcı ilk `await`ten önce ayrılır (`siraAl`) */
async function denemeyiBas(o: DenemeIstegi): Promise<DenemeSonucuDTO> {
  yaziciBos();
  if (yarimMi()) throw yarimEtiket();
  const y = bagliYazici();
  if (!y) throw yaziciYok();
  if (o.hizala && !y.dil) throw dilBilinmiyor();
  const dil = o.dil ?? y.dil ?? ilkDil(y);
  const denemeYaz = (d: DenemeDurumuDTO | null) => {
    kilit.deneme = d;
    etiketYayinla('yazici');
    if (!d) bosalinca();
  };
  denemeYaz({ asama: 'suruyor', neden: null });
  let neden: BeklemeNedeni | null;
  let veri: Uint8Array;
  let ortak: Pick<DenemeSonucuDTO, 'dil' | 'dpi' | 'sor'>;
  try {
    ({ neden } = await etiketDurumuSor(y.yol, dil, !!y.dil).catch(() => ({ neden: null })));
    if (neden && neden !== 'kagit' && neden !== 'hizala' && neden !== 'yanit') throw new HttpError(409, ileti(HAZIR_DEGIL[neden]), 'etiket_yazici_hazir_degil', { neden });
    const simdi = ayniYazici(y) ? bagliYazici() : null;
    if (!simdi) throw yaziciYok();
    const dpi = dil === 'tspl' ? 203 : (o.dpi ?? simdi.dpi ?? 203);
    const dpiSorulur = dpiSorulsun(dil, etiketAyari().secili);
    ortak = { dil, dpi: dpiSorulur ? dpi : null, sor: dpiSorulur || (y.dilSorulur && !o.hizala) };
    veri = denemeVerisi(dil, !!o.hizala, dpi);
  } catch (e) {
    denemeYaz(null);
    throw e;
  }
  const cikan = { yol: y.yol, kimlik: y.kimlik, dil: ortak.dil, dpi: ortak.dpi };
  return new Promise<DenemeSonucuDTO>((tamam, red) => {
    let suruyor = true;
    const bitti = () => {
      suruyor = false;
      denemeYaz(null);
    };
    const takildi = async (ilk: BeklemeNedeni | null) => {
      let son: BeklemeNedeni = ilk ?? 'yanit';
      denemeYaz({ asama: 'bekliyor', neden: son });
      denenen = cikan;
      tamam({ ...ortak, bekliyor: true, neden: son });
      while (suruyor) {
        // Yazıcıda bekleyen etiketin fiyatı değişti: silme komutu süren yazımın arkasından gitmez, yazıcı kapatılıp açılınca silinir
        if (dil === 'zpl' && bellekYanitli(y.yol) && bellekSilinmeli()) return etiketYazimiBirak(y.yol);
        await new Promise((r) => setTimeout(r, SURELER.bekleme));
        const d = suruyor ? await etiketDurumuSor(y.yol, dil, false).catch(() => null) : null;
        if (!d || !suruyor || (d.neden ?? 'yanit') === son) continue;
        son = d.neden ?? 'yanit';
        denemeYaz({ asama: 'bekliyor', neden: son });
      }
    };
    etiketYaz(y, veri, () => void takildi(neden)).then(
      () => {
        if (dil === 'zpl') bellegeEkle(y, DENEME_OBEGI);
        bitti();
        denenen = cikan;
        tamam({ ...ortak, bekliyor: false, neden });
      },
      (e) => {
        bitti();
        red(yazmaHatasi(e, y));
      },
    );
  });
}

/** Deneme etiketi yazıcının belleğinde yalnız sayılır */
const DENEME_OBEGI: BellekObegi = { is: '', satir: 0, kopya: 0, once: 0, adet: 1, productId: '', ad: '', fiyat: 0, eski: null };

/** Deneme etiketinin baytları; `hizala` ise önce iki etiketin arasını öğreten komut */
function denemeVerisi(dil: EtiketDili, hizala: boolean, dpi: EtiketDpi): Uint8Array {
  const a = etiketAyari();
  const olcu = kayitliOlcu(a, dpi);
  const { rulo } = olcu;
  const zpl = { ...olcu, ustSifir: !!a.secili?.ustSifir };
  const raster = rasterAyarla(denemeEtiketi(olcu, cevir(fisDili(kasaProfili()), 'etiket.denemeEtiketi')), a, olcu);
  const parcalar = [...(hizala ? [dil === 'tspl' ? tsplHizala(rulo) : zplHizala(raster, zpl)] : []), etiketBaytlari(dil, raster, { ...zpl, kopya: 1, koyuluk: a.koyuluk })];
  const veri = new Uint8Array(parcalar.reduce((n, p) => n + p.length, 0));
  parcalar.reduce((n, p) => (veri.set(p, n), n + p.length), 0);
  return veri;
}

/** Dili bilinmeyen yazıcıda önce denenen: Zebra'da ZPL */
const ilkDil = (y: BagliYazici): EtiketDili => (y.kimlik.vid === ZEBRA_VID ? 'zpl' : 'tspl');

/**
 * Son deneme etiketine bakan kişinin yanıtı; bağlı yazıcı ya da etiket artık o değilse 409. Yalnız `duzgun` saklanır: dili
 * bilinmeyen yazıcının dili ve kendi söylemeyen ZPL yazıcısının çözünürlüğü (`dpi`: etiketin çizildiği). `kucuk`: çerçeve
 * küçük kaldı, 300 dpi denenir; `tasti`: çerçeve taştı, 203 dpi denenir. `bozuk`: dil bilinmiyorsa öteki dil denenir, ikisi
 * de olmadıysa bilinmez kalır; biliniyorsa (modelden ya da önceki yanıttan) bir şey basılmaz ve silinmez, çaresi hizalamadır.
 * Yanlış öğretilen dil, yazıcı bırakılıp yeniden seçilince baştan sorulur
 */
export const denemeSonucu = (user: AuthUser, o: { dil: EtiketDili; dpi?: EtiketDpi | null; sonuc: DenemeYaniti }): Promise<DenemeSonucuDTO> => siraAl(() => sonucuUygula(user, o));

function sonucuUygula(user: AuthUser, o: Parameters<typeof denemeSonucu>[1]): DenemeSonucuDTO | Promise<DenemeSonucuDTO> {
  yaziciBos();
  const y = bagliYazici();
  const { secili } = etiketAyari();
  if (!y || !secili) throw yaziciYok();
  if (denenen?.yol !== y.yol || !kimlikTutar(denenen.kimlik, y.kimlik) || denenen.dil !== o.dil || denenen.dpi !== (o.dpi ?? null)) throw denemeEski();
  const dil = y.dil ?? o.dil;
  const bitti = (bilinen: EtiketDili | null): DenemeSonucuDTO => ({ dil: bilinen, dpi: null, sor: false, bekliyor: false, neden: null });
  const dpiSorulur = dpiSorulsun(dil, secili);
  switch (o.sonuc) {
    case 'duzgun':
      sonucuKaydet(user, secili, y.dil ? null : dil, dpiSorulur ? (o.dpi ?? null) : null);
      kimligiSor();
      return bitti(dil);
    case 'kucuk':
    case 'tasti':
      return dpiSorulur ? denemeBas({ dil, dpi: o.sonuc === 'kucuk' ? 300 : 203 }) : bitti(dil);
    case 'bozuk':
      if (y.dil) return bitti(dil);
      return dil === ilkDil(y) ? denemeBas({ dil: dil === 'tspl' ? 'zpl' : 'tspl' }) : bitti(null);
  }
}

/** Düzgün çıkan deneme etiketi: öğrenilen dil ve çözünürlük (`null`: bu yazıcıda sorulmadı). Değişen yoksa yazılmaz */
function sonucuKaydet(user: AuthUser, secili: SeciliYazici, dil: EtiketDili | null, dpi: EtiketDpi | null): void {
  const yeni: SeciliYazici = {
    ...(dil === 'tspl' ? cozunurluksuz(secili) : secili),
    ...(dil ? { dil } : {}),
    ...(dpi ? { dpm: DPI_DPM[dpi], dpmKaynak: 'kisi' as const } : {}),
  };
  const sozler = [yeni.dil !== secili.dil && `dili ${yeni.dil!.toUpperCase()}`, yeni.dpm && yeni.dpm !== secili.dpm && `çözünürlüğü ${dpi} dpi`].filter(Boolean);
  if (sozler.length) kaydet(user, { secili: yeni }, `Etiket yazıcısının ${sozler.join(', ')}`);
}

// ─── Ayar ────────────────────────────────────────────────────────────────────

function kaydet(user: AuthUser, degisen: Partial<EtiketYaziciKaydi>, message: string): void {
  const fx = new Effects();
  tx((t) => {
    etiketAyariYaz(degisen);
    fx.audit(t, { userId: user.id, action: 'etiket.yazici', message });
    fx.emit({ topic: 'etiket', kind: 'yazici', byUserId: user.id });
  });
  fx.flush();
}

export interface YaziciAyarIstegi {
  /** Etiket yazıcısı olarak seçilen (`yol`); null: seçimi bırak */
  cihaz?: string | null;
  /** Fişlerin kendiliğinden gittiği yazıcı bilerek seçiliyor */
  onay?: boolean;
  /** Hazır boy ya da mağazanın kendi yazdığı: gövdeden geldiği gibi, `ruloOlcusu` denetler */
  rulo?: string;
  sag?: number;
  asagi?: number;
  ters?: boolean;
  koyuluk?: Koyuluk;
  /** Zebra'nın kendi dikey kaydırması yok sayılır */
  ustSifir?: boolean;
  /** Etikette nelerin yazacağı: yalnız değişenler, öbürleri olduğu gibi kalır */
  alanlar?: EtiketAlanlari;
}

const KOYULUK_ADI: Record<Koyuluk, string> = { acik: 'açık', normal: 'normal', koyu: 'koyu' };
const ETIKET_TURU_SOZU: Record<EtiketTuru, string> = { urun: 'ürün etiketinde', indirim: 'indirim etiketinde' };
const ETIKET_ALANI_SOZU: Record<EtiketAlani, string> = { nitelik: 'renk ve ebat', barkod: 'barkod', sku: 'stok kodu', yuzde: 'indirim yüzdesi', tasarruf: 'indirim tutarı', magaza: 'mağaza adı' };

/**
 * Fişler için seçilen yazıcının etiket yazıcısı kaydındaki adı, seçim kaldırılsa ya da değişse de saklanır: genel
 * sürücüyle kurulan yazıcı başka USB kapısında yalnız bu kayıttan tanınır, ona bayt gitmez (`engelOf`)
 */
function fisAdiKalir({ secili, taninanlar }: EtiketYaziciKaydi): WindowsAdi[] {
  const { chosen } = fisYazicisi();
  const ad = [...taninanlar, ...(secili?.kuyruklar ?? [])].find((x) => x.ad === chosen);
  return ad ? [{ ad: ad.ad, kapi: ad.kapi }] : [];
}

export function etiketYaziciAyarla(user: AuthUser, g: YaziciAyarIstegi): void {
  yaziciBos();
  const once = etiketAyari();
  const degisen: Partial<EtiketYaziciKaydi> = {};
  const sozler: string[] = [];
  if (g.cihaz) {
    const liste = adaylar();
    const a = liste.find((x) => x.cihaz.yol === g.cihaz);
    if (!a) throw yaziciYok();
    if (a.engel === 'fis_secili' || a.sinif === 'fis') throw conflict(ileti('hata.etiket_yazici_secilemez.fis'), 'etiket_yazici_secilemez');
    if (a.sinif === 'desteklenmiyor') throw conflict(ileti('hata.etiket_yazici_secilemez.model'), 'etiket_yazici_secilemez');
    if (a.engel === 'fis' && !g.onay) throw new HttpError(409, ileti('hata.etiket_yazici_secilemez.onay'), 'etiket_yazici_onay');
    const ayni = once.secili && seciliAday(once.secili, liste, (x) => x === a) ? once.secili : undefined;
    degisen.secili = seciliKaydi(a, liste, true, ayni);
    if (!ayni) degisen.taninanlar = [...once.taninanlar, ...fisAdiKalir(once).filter((x) => !once.taninanlar.some((t) => t.ad === x.ad))];
    sozler.push(`Etiket yazıcısı: ${degisen.secili.ad || 'USB yazıcı'}`);
  } else if (g.cihaz === null) {
    // Takılı olmayan yazıcıların adları da unutulur, fişler için seçileninki kalır
    Object.assign(degisen, { secili: null, taninanlar: fisAdiKalir(once) });
    sozler.push('Etiket yazıcısı seçimi kaldırıldı');
  }
  if (g.rulo !== undefined && !ruloOlcusu(g.rulo)) throw new HttpError(422, ileti('hata.etiket_boyu', RULO_SINIRI), 'etiket_boyu');
  if (g.rulo !== undefined && g.rulo !== once.rulo) {
    degisen.rulo = g.rulo as RuloBoyu;
    sozler.push(`etiket boyu ${g.rulo} mm`);
  }
  for (const [alan, soz] of [['sag', 'sağa kaydırma'], ['asagi', 'aşağı kaydırma']] as const) {
    const v = g[alan];
    if (v === undefined || v === once[alan]) continue;
    degisen[alan] = v;
    sozler.push(`${soz} ${String(v).replace('.', ',')} mm`);
  }
  if (g.ters !== undefined && g.ters !== once.ters) {
    degisen.ters = g.ters;
    sozler.push(g.ters ? 'ters baskı açık' : 'ters baskı kapalı');
  }
  if (g.koyuluk && g.koyuluk !== once.koyuluk) {
    degisen.koyuluk = g.koyuluk;
    sozler.push(`baskı koyuluğu ${KOYULUK_ADI[g.koyuluk]}`);
  }
  if (g.ustSifir !== undefined) {
    const secili = degisen.secili ?? once.secili;
    if (bagliYazici()?.dil !== 'zpl' || !secili) throw yaziciYok();
    if (g.ustSifir !== !!secili.ustSifir) {
      degisen.secili = { ...secili, ustSifir: g.ustSifir };
      sozler.push(g.ustSifir ? 'yazıcının kendi kaydırması yok sayılıyor' : 'yazıcının kendi kaydırması geçerli');
    }
  }
  if (g.alanlar) {
    const { urun, indirim } = g.alanlar;
    const yeni = farkliAlanlar({ urun: { ...once.alanlar?.urun, ...urun }, indirim: { ...once.alanlar?.indirim, ...indirim } });
    for (const tur of Object.keys(ETIKET_ALANLARI) as EtiketTuru[])
      for (const alan of Object.keys(ETIKET_ALANLARI[tur]) as EtiketAlani[]) {
        const acik = alanAcik(yeni, tur, alan);
        if (acik === alanAcik(once.alanlar, tur, alan)) continue;
        degisen.alanlar = yeni;
        sozler.push(`${ETIKET_TURU_SOZU[tur]} ${ETIKET_ALANI_SOZU[alan]} ${acik ? 'yazar' : 'yazmaz'}`);
      }
  }
  if (!sozler.length) return;
  const soz = sozler.join(', ');
  fisDurumuyla(() => {
    kaydet(user, degisen, soz[0]!.toLocaleUpperCase('tr-TR') + soz.slice(1));
    // Seçim kaldırıldıysa tek kesin etiket yazıcısı yine kendiliğinden bağlanır
    if (g.cihaz === null) otomatikBagla();
    else if (g.cihaz) bellegiTasi();
  });
  if (g.cihaz !== undefined) sorulan = null;
  kimligiSor();
}

/** Kişi yazıcıyı kapatıp açtı (kapanınca USB'den düşmeyen yazıcı için) */
export function yarimiTemizle(): void {
  yaziciBos();
  const k = etiketAyari();
  if (!yarimMi(k)) return;
  yarimEtiketYaz(k.secili!.kimlik, false);
  const y = bagliYazici();
  // Kapatılıp açılan yazıcının belleği boştur; öyle olduğunu kendisi söyleyene dek iş beklemez
  if (y) bellekKoptu(y.yol);
  bosalinca();
  etiketYayinla('yazici');
}
