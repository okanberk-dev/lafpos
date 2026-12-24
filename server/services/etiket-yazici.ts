import { resolve } from 'node:path';
import { cevir } from '@shared/dil';
import { denemeEtiketi, rasterAyarla } from '@shared/etiket-cizim';
import { DURUM_SORUSU, type EtiketDili, etiketBaytlari, tsplDurumu, tsplHizala, zplDurumu, zplHizala, type Koyuluk } from '@shared/etiket-dil';
import type { BeklemeNedeni, DenemeSonucuDTO, EtiketAyariDTO, EtiketCihaziDTO, EtiketYaziciDurumuDTO, EtiketYaziciEngeli } from '@shared/etiket-ekrani';
import { RULO_HAZIR, type RuloBoyu } from '@shared/etiket';
import { etiketYazicisiSinifi, type EtiketYaziciSinifi, kimlikCoz } from '@shared/etiket-yazici';
import { posEnv } from '@shared/pos-env';
import { fisDili } from '@shared/profil';
import { tx } from '../db/client';
import { env } from '../env';
import type { AuthUser } from '../lib/auth';
import { Effects } from '../lib/effects';
import { etiketAyari, etiketAyariYaz, type EtiketYaziciKaydi, kimlikTutar, type SeciliYazici, type YaziciKimlikKaydi, yarimMi, yarimYaz } from '../lib/etiket-ayar';
import { EtiketKopru, EtiketKopruError, type EtiketYazicisi, SanalYazici, type UsbYazici } from '../lib/etiket-kopru';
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
 * - Kişinin fiş için seçtiği yazıcı hiçbir zaman alınmaz. Fişlerin kendiliğinden gittiği yazıcı, etiket yazıcısı olduğu
 *   kesin değilse ancak kişinin onayıyla.
 * - Seçilen yazıcı çıkarılınca seçili kalır; başka USB kapısına takılsa da kimliğinden tanınıp yeniden bağlanır.
 * - Yarım kalan etiket gönderildiği yazıcıya yazılır. Seçim bırakılsa ya da değişse de o yazıcı kapatılıp açılana dek ona basılmaz.
 *
 * Baskı işi server/services/etiket-is.ts'te. Kafede köprü hiç kurulmaz.
 */

let kopru: EtiketYazicisi | null = null;
/** İçinde yarım etiket varken kaybolan (kapatılan ya da çıkarılan) yazıcılar: geri gelince yarım etiket silinmiş sayılır */
const kaybolanlar = new Set<string>();
/** Yazıcı tek işe ayrılır: baskı işi ya da deneme etiketi */
const kilit: { is: boolean; deneme: EtiketYaziciDurumuDTO['deneme'] } = { is: false, deneme: null };

export const isKilidi = (acik: boolean) => {
  kilit.is = acik;
};

export const etiketYayinla = (kind: 'yazici' | 'is') => {
  bus.publish({ topic: 'etiket', kind });
};

// ─── Köprünün yaşamı ─────────────────────────────────────────────────────────

/** Köprüyü (ya da deneme yazıcısını) kurar: demo ve testler kendininkini verir */
export function etiketKoprusunuKur(k: EtiketYazicisi | null): void {
  kopru?.stop();
  kopru = k;
  kaybolanlar.clear();
  k?.on('hal', () => {
    if (kopru === k) etiketYayinla('yazici');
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
    if (posEnv(process.env, 'ETIKET_SANAL') === '1') etiketKoprusunuKur(new SanalYazici({ dosya: resolve(env.dataDir, 'etiket-sanal.bin') }));
    else if (posEnv(process.env, 'NO_JOBS') !== '1') etiketKoprusunuKur(new EtiketKopru({ dir: resolve(env.dataDir, 'etiket-kopru') }));
  }
  kopru?.start();
}

/** Sunucu kapanırken: süren yazım varsa iş sonraki açılışta yarıda görünür */
export const etiketKoprusunuDurdur = (): void => kopru?.stop();

// ─── Tanıma ve seçim ─────────────────────────────────────────────────────────

interface Aday {
  cihaz: UsbYazici;
  ad: string;
  sinif: EtiketYaziciSinifi;
  /** Modelinden ya da kimliğinden bilinen dil */
  dil: EtiketDili | null;
  neden: 'dil' | 'cozunurluk' | null;
  engel: EtiketYaziciEngeli | null;
}

const kimlikOf = (c: UsbYazici): YaziciKimlikKaydi => ({ vid: c.vid, pid: c.pid, seri: c.seri, uretici: c.uretici, model: c.model });

/** "Xprinter XP-420B"; model üreticiyle başlıyorsa bir kez. Kimlik okunamadıysa Windows'taki adı */
function cihazAdi(c: UsbYazici): string {
  const [u, m] = [c.uretici ?? '', c.model ?? ''];
  return (m.toLowerCase().startsWith(u.toLowerCase()) ? m : `${u} ${m}`).trim() || (c.kuyruklar[0]?.ad ?? '');
}

/** Yazıcı fişler için mi kullanılıyor (dosyanın başındaki kurallar) */
function engelOf(c: UsbYazici, sinif: EtiketYaziciSinifi, fis: ReturnType<typeof fisYazicisi>): EtiketYaziciEngeli | null {
  const adlar = c.kuyruklar.map((k) => k.ad);
  const { chosen, pick, printers } = fis;
  if (chosen) {
    const kapi = printers.find((p) => p.name === chosen)?.port ?? null;
    if (adlar.includes(chosen) || (kapi && c.kapi && kapi.toUpperCase() === c.kapi.toUpperCase())) return 'fis_secili';
    // Yazıcının kapısı bilinmiyorsa seçili USB fiş yazıcısının kendisi olabilir
    if (!c.kapi && (!kapi || /^USB/i.test(kapi))) return 'kapi';
  }
  return sinif !== 'kesin' && pick.auto && pick.name && adlar.includes(pick.name) ? 'fis' : null;
}

function adaylar(): Aday[] {
  const liste = kopru?.cihazlar() ?? [];
  if (!liste.length) return [];
  const fis = fisYazicisi();
  return liste.map((cihaz) => {
    const ad = cihazAdi(cihaz);
    if (kopru instanceof SanalYazici) return { cihaz, ad, sinif: 'kesin', dil: 'tspl', neden: null, engel: null };
    const s = etiketYazicisiSinifi({
      kimlik: kimlikCoz(cihaz.id1284),
      surucu: cihaz.kuyruklar[0]?.surucu ?? null,
      kuyruklar: cihaz.kuyruklar.flatMap((k) => [k.surucu, k.ad]).filter(Boolean),
    });
    return { cihaz, ad, sinif: s.sinif, dil: s.dil ? (s.dil.toLowerCase() as EtiketDili) : null, neden: s.neden ?? null, engel: engelOf(cihaz, s.sinif, fis) };
  });
}

const basilabilir = (a: Aday) => a.sinif !== 'fis' && a.sinif !== 'desteklenmiyor' && a.engel !== 'fis_secili';

/** Seçili yazıcının takılı olanı: kimliği tutan; birden çoksa son bağlandığı yoldaki, sonra Windows adı tutan */
function seciliAday(secili: SeciliYazici | null, liste: Aday[]): Aday | null {
  if (!secili) return null;
  const tutan = liste.filter((a) => basilabilir(a) && kimlikTutar(kimlikOf(a.cihaz), secili.kimlik));
  return tutan.find((a) => a.cihaz.yol === secili.yol) ?? tutan.find((a) => a.cihaz.kuyruklar.some((k) => secili.kuyruklar.includes(k.ad))) ?? tutan[0] ?? null;
}

/** `onceki`: aynı yazıcının bilinen Windows adları; yenisi onlara eklenir */
const seciliKaydi = (a: Aday, kisi: boolean, dil: EtiketDili | null, onceki: readonly string[] = []): SeciliYazici => ({
  kimlik: kimlikOf(a.cihaz),
  yol: a.cihaz.yol,
  ad: a.ad,
  kisi,
  dil,
  kuyruklar: [...new Set([...onceki, ...a.cihaz.kuyruklar.map((k) => k.ad)])],
});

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

const takiliMi = (kimlik: YaziciKimlikKaydi) => !!kopru?.cihazlar().some((c) => kimlikTutar(kimlikOf(c), kimlik));

/** Takılı yazıcılar değişti: tek kesin etiket yazıcısı bağlanır, seçili olanın yolu ve Windows adları tazelenir */
function cihazDegisti(k: EtiketYazicisi): void {
  // Köprü çökünce de liste boşalır ama yazıcı kapanmamıştır: hali aynı turun sonunda belli olur
  queueMicrotask(() => {
    if (kopru !== k || k.hal.asama !== 'hazir') return;
    for (const kimlik of etiketAyari().yarimlar) {
      if (!takiliMi(kimlik)) kaybolanlar.add(JSON.stringify(kimlik));
      else if (kaybolanlar.delete(JSON.stringify(kimlik))) {
        yarimYaz(kimlik, false);
        etiketYayinla('yazici');
      }
    }
  });
  fisDurumuyla(otomatikBagla);
  etiketYayinla('yazici');
}

function otomatikBagla(): void {
  const liste = adaylar();
  const { secili } = etiketAyari();
  if (secili) {
    const a = seciliAday(secili, liste);
    if (!a) return;
    const yeni = seciliKaydi(a, secili.kisi, secili.dil, secili.kuyruklar);
    if (JSON.stringify(yeni) !== JSON.stringify(secili)) etiketAyariYaz({ secili: yeni });
    return;
  }
  const kesin = liste.filter((a) => a.sinif === 'kesin' && basilabilir(a));
  if (kesin.length === 1 && !kesin[0]!.engel) etiketAyariYaz({ secili: seciliKaydi(kesin[0]!, false, null) });
}

export interface BagliYazici {
  yol: string;
  kimlik: YaziciKimlikKaydi;
  ad: string;
  dil: EtiketDili | null;
  /** Dil modelden bilinmiyor: deneme etiketinden sonra sorulur */
  dilSorulur: boolean;
}

export function bagliYazici(): BagliYazici | null {
  if (kopru?.hal.asama !== 'hazir') return null;
  const { secili } = etiketAyari();
  const a = seciliAday(secili, adaylar());
  return a ? { yol: a.cihaz.yol, kimlik: kimlikOf(a.cihaz), ad: a.ad, dil: a.dil ?? secili!.dil, dilSorulur: !a.dil } : null;
}

export function etiketYaziciDurumu(): EtiketYaziciDurumuDTO {
  const kayit = etiketAyari();
  const { secili } = kayit;
  const liste = adaylar();
  const a = kopru?.hal.asama === 'hazir' ? seciliAday(secili, liste) : null;
  const fis = fisYazicisi();
  const sanal = kopru instanceof SanalYazici;
  return {
    kopru: kopru?.hal.asama ?? 'kapali',
    sanal,
    bagli: a ? { ad: a.ad } : null,
    kopuk: secili && !a ? secili.ad : null,
    dil: a ? (a.dil ?? secili!.dil) : null,
    dilSorulur: !!a && !a.dil,
    yarim: yarimMi(kayit),
    deneme: kilit.deneme,
    cihazlar: liste.map((x): EtiketCihaziDTO => ({ yol: x.cihaz.yol, ad: x.ad, sinif: x.sinif, neden: x.neden, engel: x.engel, bagli: x === a })),
    fisPenceresi: fis.yenidenAc,
    fisYazicisiYok: !sanal && fis.printers.length > 0 && !fis.pick.name,
  };
}

export function etiketAyariDTO(k: EtiketYaziciKaydi = etiketAyari()): EtiketAyariDTO {
  return { rulo: k.rulo, sag: k.sag, asagi: k.asagi, ters: k.ters, koyuluk: k.koyuluk, surum: k.surum };
}

// ─── Hatalar ─────────────────────────────────────────────────────────────────

export const yaziciYok = () => conflict(ileti('hata.etiket_yazici_yok'), 'etiket_yazici_yok');
export const yarimEtiket = () => conflict(ileti('hata.etiket_yarim'), 'etiket_yarim');
export const dilBilinmiyor = () => conflict(ileti('hata.etiket_dil_bilinmiyor'), 'etiket_dil_bilinmiyor');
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
  try {
    await kopru.yaz(yol, veri, bekliyor);
  } catch (e) {
    if (e instanceof EtiketKopruError && e.yarim) {
      yarimYaz(kimlik, true);
      // Yazım sürerken çıkarıldı: geri gelince silinmiş sayılır
      if (kopru?.hal.asama === 'hazir' && !takiliMi(kimlik)) kaybolanlar.add(JSON.stringify(kimlik));
    }
    throw e;
  }
}

export const etiketYazimiBirak = (yol: string): Promise<void> => kopru?.iptal(yol) ?? Promise.resolve();

/**
 * Yazıcının baskıya engel durumu (`neden`, yoksa null) ve sorulara yanıt verip vermediği. Yanıt vermeyen yazıcıda durum
 * bilinmez, baskı sürer. `soru: false`: yazıcının dilindeki soru atlanır, yalnız USB kapısının durumu okunur
 */
export async function etiketDurumuSor(yol: string, dil: EtiketDili, soru: boolean): Promise<{ neden: BeklemeNedeni | null; yanitli: boolean }> {
  if (!kopru) return { neden: null, yanitli: false };
  const d = await kopru.durum(yol, soru ? DURUM_SORUSU[dil] : undefined);
  const y = dil === 'tspl' ? tsplDurumu(d.yanit) : zplDurumu(d.yanit);
  const neden: BeklemeNedeni | null = y?.kapakAcik ? 'kapak' : y?.seritYok ? 'serit' : d.kagitYok || y?.kagitYok || y?.sikisma ? 'kagit' : y?.duraklatildi ? 'durakladi' : null;
  return { neden, yanitli: d.yanit.length > 0 };
}

const yazmaHatasi = (e: unknown): unknown => {
  if (!(e instanceof EtiketKopruError)) return e;
  if (e.kod === 'mesgul') return denemeSuruyor();
  return e.kod === 'yazilamadi' ? conflict(ileti('hata.etiket_yazilamadi'), 'etiket_yazilamadi') : yaziciYok();
};

/** Deneme etiketi; `hizala` ise önce yazıcı iki etiketin arasını öğrenir */
export async function denemeBas(o: { hizala?: boolean; dil?: EtiketDili } = {}): Promise<DenemeSonucuDTO> {
  yaziciBos();
  const a = etiketAyari();
  if (yarimMi(a)) throw yarimEtiket();
  const y = bagliYazici();
  if (!y) throw yaziciYok();
  if (o.hizala && !y.dil) throw dilBilinmiyor();
  const dil = o.dil ?? y.dil ?? 'tspl';
  const rulo = RULO_HAZIR[a.rulo];
  const raster = rasterAyarla(denemeEtiketi(rulo, cevir(fisDili(kasaProfili()), 'etiket.denemeEtiketi')), a);
  const parcalar = [...(o.hizala ? [dil === 'tspl' ? tsplHizala(rulo) : zplHizala(rulo)] : []), etiketBaytlari(dil, raster, { rulo, kopya: 1, koyuluk: a.koyuluk })];
  const veri = new Uint8Array(parcalar.reduce((n, p) => n + p.length, 0));
  parcalar.reduce((n, p) => (veri.set(p, n), n + p.length), 0);
  const sor = y.dilSorulur && !o.hizala;
  kilit.deneme = 'suruyor';
  etiketYayinla('yazici');
  return new Promise<DenemeSonucuDTO>((tamam, red) => {
    const bitti = () => {
      kilit.deneme = null;
      etiketYayinla('yazici');
    };
    etiketYaz(y, veri, () => {
      kilit.deneme = 'bekliyor';
      etiketYayinla('yazici');
      tamam({ dil, sor, bekliyor: true });
    }).then(
      () => {
        bitti();
        tamam({ dil, sor, bekliyor: false });
      },
      (e) => {
        bitti();
        red(yazmaHatasi(e));
      },
    );
  });
}

/** "Etiket düzgün çıktı mı?": evet dili saklar; hayır öteki dille yeniden dener, ikisi de olmadıysa dil bilinmez kalır */
export async function denemeSonucu(user: AuthUser, o: { dil: EtiketDili; dogru: boolean }): Promise<DenemeSonucuDTO> {
  yaziciBos();
  const y = bagliYazici();
  const { secili } = etiketAyari();
  if (!y || !secili) throw yaziciYok();
  if (!y.dilSorulur) return { dil: y.dil, sor: false, bekliyor: false };
  if (o.dogru) {
    kaydet(user, { secili: { ...secili, dil: o.dil } }, `Etiket yazıcısının dili: ${o.dil.toUpperCase()}`);
    return { dil: o.dil, sor: false, bekliyor: false };
  }
  if (o.dil === 'tspl') return denemeBas({ dil: 'zpl' });
  if (secili.dil) kaydet(user, { secili: { ...secili, dil: null } }, 'Etiket yazıcısının dili bilinmiyor');
  return { dil: null, sor: false, bekliyor: false };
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
  rulo?: RuloBoyu;
  sag?: number;
  asagi?: number;
  ters?: boolean;
  koyuluk?: Koyuluk;
}

const KOYULUK_ADI: Record<Koyuluk, string> = { acik: 'açık', normal: 'normal', koyu: 'koyu' };

export function etiketYaziciAyarla(user: AuthUser, g: YaziciAyarIstegi): void {
  yaziciBos();
  const once = etiketAyari();
  const degisen: Partial<EtiketYaziciKaydi> = {};
  const sozler: string[] = [];
  if (g.cihaz) {
    const a = adaylar().find((x) => x.cihaz.yol === g.cihaz);
    if (!a) throw yaziciYok();
    if (a.engel === 'fis_secili' || a.sinif === 'fis') throw conflict(ileti('hata.etiket_yazici_secilemez.fis'), 'etiket_yazici_secilemez');
    if (a.sinif === 'desteklenmiyor') throw conflict(ileti('hata.etiket_yazici_secilemez.model'), 'etiket_yazici_secilemez');
    if (a.engel === 'fis' && !g.onay) throw new HttpError(409, ileti('hata.etiket_yazici_secilemez.onay'), 'etiket_yazici_onay');
    const ayni = !!once.secili && kimlikTutar(kimlikOf(a.cihaz), once.secili.kimlik);
    degisen.secili = ayni ? seciliKaydi(a, true, once.secili!.dil, once.secili!.kuyruklar) : seciliKaydi(a, true, null);
    sozler.push(`Etiket yazıcısı: ${a.ad || 'USB yazıcı'}`);
  } else if (g.cihaz === null) {
    degisen.secili = null;
    sozler.push('Etiket yazıcısı seçimi kaldırıldı');
  }
  if (g.rulo && g.rulo !== once.rulo) {
    degisen.rulo = g.rulo;
    degisen.surum = once.surum + 1;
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
  if (!sozler.length) return;
  const soz = sozler.join(', ');
  fisDurumuyla(() => {
    kaydet(user, degisen, soz[0]!.toLocaleUpperCase('tr-TR') + soz.slice(1));
    // Seçim kaldırıldıysa tek kesin etiket yazıcısı yine kendiliğinden bağlanır
    if (g.cihaz === null) otomatikBagla();
  });
}

/** Kişi yazıcıyı kapatıp açtı (kapanınca USB'den düşmeyen yazıcı için) */
export function yarimiTemizle(): void {
  yaziciBos();
  const k = etiketAyari();
  if (!yarimMi(k)) return;
  yarimYaz(k.secili!.kimlik, false);
  etiketYayinla('yazici');
}
