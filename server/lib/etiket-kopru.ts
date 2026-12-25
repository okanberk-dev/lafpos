import { type ChildProcess, spawn } from 'node:child_process';
import { EventEmitter } from 'node:events';
import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import type { EtiketDili } from '@shared/etiket-dil';
import { kimlikCoz, ZEBRA_VID } from '@shared/etiket-yazici';
import { posEnv } from '@shared/pos-env';
import type { BridgeProcess } from '../okc/token-kablo';
import { ETIKET_KOPRU_PS1 } from './etiket-kopru-betik';

/**
 * USB etiket yazıcısının köprüsü: takılı USB yazıcıları kendiliğinden bulur, Windows'taki kapısına ve yazıcı adına
 * bağlar, seçilene doğrudan yazar (sürücü ve Windows kuyruğu gerekmez). İş ayrı bir süreçte, PowerShell'de yürür
 * (`etiket-kopru-betik.ts`): köprü çökse de kasa sunucusu düşmez, köprü kendiliğinden yeniden başlar. Hangi yazıcıya
 * yazılacağına bu modül karar vermez; yazıcı `yaz` çağrılmadan hiçbir şey almaz.
 *
 * Kendi kendine başlamaz: `start` çağıran yer (etiket özelliği açık mağaza kasası) sorumludur. Aynı arayüzün denemesi
 * `SanalYazici`: tarayıcı demosu ve uçtan uca testler için.
 */

/** Takılı bir USB yazıcı. Kimliği VID, PID, seri, üretici ve modeldir; `yol` ve `kapi` yalnız o anki bağlantı */
export interface UsbYazici {
  /** Windows'un aygıt yolu: `yaz` ve `durum` bunu ister. Başka USB kapısında değişebilir */
  yol: string;
  /** Dört haneli, büyük harfli onaltılık */
  vid: string | null;
  pid: string | null;
  /** Yazıcının kendi seri no'su; yoksa null (Windows'un kapıya göre uydurduğu ad seri sayılmaz) */
  seri: string | null;
  uretici: string | null;
  model: string | null;
  /** IEEE 1284 kimliğinin tamamı; okunamadıysa null. Komut dili (`CMD`) buradan okunur (shared/etiket-yazici.ts `kimlikCoz`) */
  id1284: string | null;
  /** Aygıt açılamadıysa ya da kimliği okunamadıysa Windows'un nedeni; hata numarası başta ("32: …") */
  hata: string | null;
  /** Windows kapısı ("USB001"); bilinmiyorsa null */
  kapi: string | null;
  /** O kapıdaki Windows yazıcıları */
  kuyruklar: { ad: string; surucu: string }[];
}

/** Bilinmeyen alan null: yazıcı yanıt vermiyorsa baskı bunun için durmaz */
export interface YaziciDurumu {
  kagitYok: boolean | null;
  hata: boolean | null;
  /** Yazıcının soruya yanıtı (TSPL `ESC !?`, ZPL `~HS`); yanıt vermeyen yazıcıda boş */
  yanit: Uint8Array;
  /** Yazıcı açılamadı, başka program tutuyor: soru ona ulaşmadı */
  tutuluyor?: true;
}

/** `desteklenmiyor`: Windows değil. `hata`: köprü açılamadı ya da kapandı (`neden`) */
export type KopruAsamasi = 'kapali' | 'desteklenmiyor' | 'baslatiliyor' | 'hazir' | 'hata';
export interface KopruHali {
  asama: KopruAsamasi;
  /** Teknik neden (günlük ve destek için); ekran metni sözlükten gelir */
  neden: string | null;
}

export type EtiketKopruHataKodu = 'kapali' | 'cihaz_yok' | 'mesgul' | 'yazilamadi' | 'iptal';

export class EtiketKopruError extends Error {
  constructor(
    readonly kod: EtiketKopruHataKodu,
    message: string,
    /**
     * Yazıcıya baytların bir kısmı gitti. `kapali` kodunda (köprü yazım sürerken kapandı) hepsi de gitmiş olabilir: etiketin
     * çıkıp çıkmadığını yalnız kasadaki kişi bilir
     */
    readonly yarim = false,
  ) {
    super(message);
    this.name = 'EtiketKopruError';
  }
}

/** Gerçek köprünün ve sanal yazıcının ortak yüzü. Olaylar: `hal` (KopruHali), `cihaz` (UsbYazici[]; liste değişti) */
export interface EtiketYazicisi {
  readonly hal: KopruHali;
  start(): KopruHali;
  stop(): void;
  cihazlar(): UsbYazici[];
  /**
   * Yazıcıya olduğu gibi yazar; bütün baytlar yazıcıya geçince döner. 15 saniyede bitmezse `bekliyor` bir kez çağrılır
   * ve yazım sürer: kâğıt takılınca kendiliğinden biter. Vazgeçmek için `iptal`
   */
  yaz(yol: string, veri: Uint8Array, bekliyor?: () => void): Promise<void>;
  /** Süren yazımı bırakır (`yaz` `iptal` koduyla düşer); süren yazım yoksa bir şey yapmaz */
  iptal(yol: string): Promise<void>;
  /** Kâğıt ve hata durumu; `soru` yazıcının dilindeki durum komutu. Hata vermez, bilinmeyeni null döner */
  durum(yol: string, soru?: Uint8Array): Promise<YaziciDurumu>;
  on(olay: 'hal', fn: (h: KopruHali) => void): unknown;
  on(olay: 'cihaz', fn: (liste: UsbYazici[]) => void): unknown;
}

/** Windows'un nedeni "başka program tutuyor" mu: 5 erişim yok, 32 paylaşım çakışması */
export const baskaProgramda = (neden: string | null): boolean => /^(?:5|32): /.test(neden ?? '');

const metin = (v: unknown) => (typeof v === 'string' && v.trim() ? v.trim() : null);

/** Aygıt kimliğinden (`USB\VID_1234&PID_ABCD\SERI`) ya da yoldan VID, PID ve seri */
export function usbKimligi(ornek: string): Pick<UsbYazici, 'vid' | 'pid' | 'seri'> {
  const m = /vid_([0-9a-f]{4})&pid_([0-9a-f]{4})[^\\#]*[\\#]([^\\#]+)/i.exec(ornek);
  if (!m) return { vid: null, pid: null, seri: null };
  // Serisi olmayan aygıta Windows kapıya göre ad verir; içinde "&" olur
  return { vid: m[1]!.toUpperCase(), pid: m[2]!.toUpperCase(), seri: m[3]!.includes('&') ? null : m[3]!.toUpperCase() };
}

/**
 * USB yazıcı kapısının durum baytı (0x20 kâğıt yok, 0x08 hata yok). Hiçbir biti dolu olmayan bayt bilinmiyor sayılır:
 * durum bildirmeyen yazıcı da onu gönderir
 */
export function kapiDurumu(bayt: number | null): Pick<YaziciDurumu, 'kagitYok' | 'hata'> {
  if (!bayt) return { kagitYok: null, hata: null };
  return { kagitYok: (bayt & 0x20) !== 0, hata: (bayt & 0x08) === 0 };
}

/** Köprünün bir satırı (JSON); tanınmayan satır `null` */
export type EtiketKopruSatiri =
  | { t: 'ready' }
  | { t: 'cihaz'; liste: UsbYazici[] }
  | { t: 'bekliyor'; id: string }
  | { t: 'res'; id: string; ok: true; kapi: number | null; yanit: Uint8Array }
  | { t: 'res'; id: string; ok: false; kod: string; message: string; yarim: boolean }
  | { t: 'fatal'; message: string };

export function satirCoz(satir: string): EtiketKopruSatiri | null {
  const s = satir.trim();
  if (!s.startsWith('{')) return null;
  let o: Record<string, unknown>;
  try {
    o = JSON.parse(s) as Record<string, unknown>;
  } catch {
    return null;
  }
  switch (o.t) {
    case 'ready':
      return { t: 'ready' };
    case 'cihaz':
      return Array.isArray(o.liste) ? { t: 'cihaz', liste: o.liste.map(yaziciCoz).filter((c) => c !== null) } : null;
    case 'bekliyor':
      return typeof o.id === 'string' ? { t: 'bekliyor', id: o.id } : null;
    case 'res':
      if (typeof o.id !== 'string') return null;
      return o.ok === true
        ? { t: 'res', id: o.id, ok: true, kapi: typeof o.kapi === 'number' ? o.kapi : null, yanit: new Uint8Array(Buffer.from(metin(o.yanit) ?? '', 'base64')) }
        : { t: 'res', id: o.id, ok: false, kod: metin(o.kod) ?? 'yazilamadi', message: metin(o.message) ?? '', yarim: o.yarim === true };
    case 'fatal':
      return { t: 'fatal', message: metin(o.message) ?? '' };
    default:
      return null;
  }
}

function yaziciCoz(ham: unknown): UsbYazici | null {
  const o = (ham ?? {}) as Record<string, unknown>;
  if (typeof o.yol !== 'string' || !o.yol) return null;
  const id1284 = metin(o.id1284);
  const kuyruklar = (Array.isArray(o.kuyruklar) ? o.kuyruklar : []).flatMap((k: { ad?: unknown; surucu?: unknown } | null) =>
    typeof k?.ad === 'string' ? [{ ad: k.ad, surucu: typeof k.surucu === 'string' ? k.surucu : '' }] : [],
  );
  const kimlik = kimlikCoz(id1284);
  return { yol: o.yol, ...usbKimligi(metin(o.ornek) ?? o.yol), uretici: kimlik?.uretici ?? null, model: kimlik?.model ?? null, id1284, hata: metin(o.hata), kapi: metin(o.kapi), kuyruklar };
}

/** Komut satırı: `kimlik<TAB>komut<TAB>base64(gövde)`; yazıcıya giden komutta gövde `hedef<LF>baytlar` */
export function komutSatiri(id: string, komut: string, hedef = '', veri?: Uint8Array): string {
  const govde = veri ? Buffer.concat([Buffer.from(`${hedef}\n`, 'utf8'), veri]) : Buffer.from(hedef, 'utf8');
  return `${id}\t${komut}\t${govde.toString('base64')}\n`;
}

export type EtiketSpawner = (betik: string, klasor: string) => BridgeProcess;

/** 64 bit Windows PowerShell (32 bit süreçten Sysnative ile; yalnız orada görünür) */
export function powershell64(): string {
  const root = process.env.SystemRoot || 'C:\\Windows';
  const yol = (klasor: string) => join(root, klasor, 'WindowsPowerShell', 'v1.0', 'powershell.exe');
  return existsSync(yol('Sysnative')) ? yol('Sysnative') : yol('System32');
}

export const gercekSpawn: EtiketSpawner = (betik, klasor) =>
  spawn(powershell64(), ['-NoLogo', '-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', betik], {
    cwd: klasor,
    windowsHide: true,
    stdio: ['pipe', 'pipe', 'pipe'],
  }) as ChildProcess as unknown as BridgeProcess;

/** Yeniden başlatma aralıkları (köprü düşerse): 3 sn, 10 sn, 30 sn, sonra dakikada bir */
const BEKLEME_MS = [3_000, 10_000, 30_000, 60_000];
/** Bu kadar çalışan köprü sağlam sayılır, aralık başa döner (açılır açılmaz düşen köprü 3 saniyede bir denenmez) */
const SAGLAM_MS = 60_000;
/** Yazıcının durum sorusunun en uzun süresi (köprüdeki beklemelerin toplamından uzun) */
const DURUM_MS = 10_000;
/** İptal edilen yazım bu sürede bitmezse köprü kapatılır: süreç bitince Windows yazımı kendisi bırakır */
const IPTAL_MS = 5_000;

export interface EtiketKopruAyari {
  spawner?: EtiketSpawner;
  /** Betiğin yazıldığı klasör; kasada veri klasörünün altındaki `etiket-kopru` */
  dir?: string;
  /** Bu bilgisayarda çalışabilir mi (Windows; testte sahte süreçle her yerde) */
  supported?: boolean;
}

interface Bekleyen {
  bitir: (r: Extract<EtiketKopruSatiri, { t: 'res' }>) => void;
  kopru: () => void;
  bekliyor?: () => void;
}

/** Köprü yöneticisi: süreci başlatır, satırları okur, takılı yazıcıları ve süren yazımları tutar */
export class EtiketKopru extends EventEmitter implements EtiketYazicisi {
  hal: KopruHali = { asama: 'kapali', neden: null };
  private proc: BridgeProcess | null = null;
  private liste: UsbYazici[] = [];
  private sira = 0;
  private bekleyen = new Map<string, Bekleyen>();
  /** Yazıcının yolu → süren yazımın kimliği */
  private yazimlar = new Map<string, string>();
  private zamanlayici: NodeJS.Timeout | null = null;
  private dusus = 0;
  private hazirOlali = 0;
  private istenen = false;
  private kapaniyor = false;
  private sonHata = '';
  /** Köprü nedenini kendisi bildirdi (`fatal`): ardından gelen kapanış onu ezmez */
  private olumcul = false;

  constructor(private ayar: EtiketKopruAyari = {}) {
    super();
  }

  /** Veri klasörü ve testlerin sahte süreci */
  configure(ayar: EtiketKopruAyari) {
    this.ayar = { ...this.ayar, ...ayar };
  }

  get running(): boolean {
    return !!this.proc;
  }

  cihazlar(): UsbYazici[] {
    return this.liste;
  }

  private halYaz(asama: KopruAsamasi, neden: string | null = null) {
    this.hal = { asama, neden };
    this.emit('hal', this.hal);
  }

  private listeYaz(liste: UsbYazici[]) {
    if (!liste.length && !this.liste.length) return;
    this.liste = liste;
    this.emit('cihaz', liste);
  }

  /** Köprüyü başlatır (açıksa bir şey yapmaz) */
  start(): KopruHali {
    if (!(this.ayar.supported ?? process.platform === 'win32')) {
      this.halYaz('desteklenmiyor');
      return this.hal;
    }
    this.istenen = true;
    // Kapanmakta olan köprü bitince yenisi hemen açılır (onExit)
    if (this.proc) {
      if (this.kapaniyor) this.halYaz('baslatiliyor');
      return this.hal;
    }
    if (this.zamanlayici) clearTimeout(this.zamanlayici);
    this.zamanlayici = null;
    this.halYaz('baslatiliyor');
    let p: BridgeProcess;
    try {
      const dir = this.ayar.dir ?? resolve(posEnv(process.env, 'DATA_DIR') ?? 'data', 'etiket-kopru');
      mkdirSync(dir, { recursive: true });
      // Betik sürümün kendi metniyle yazılır (eski sürümden kalan betik çalışmaz)
      const betik = join(dir, 'etiket-kopru.ps1');
      if (!existsSync(betik) || readFileSync(betik, 'utf8') !== ETIKET_KOPRU_PS1) writeFileSync(betik, ETIKET_KOPRU_PS1, 'utf8');
      p = (this.ayar.spawner ?? gercekSpawn)(betik, dir);
    } catch (e) {
      this.halYaz('hata', e instanceof Error ? e.message : String(e));
      this.yenidenBaslat();
      return this.hal;
    }
    this.proc = p;
    this.kapaniyor = false;
    this.hazirOlali = 0;
    this.sonHata = '';
    this.olumcul = false;
    let buf = '';
    p.stdout?.setEncoding?.('utf8');
    p.stdout?.on('data', (parca: string | Buffer) => {
      if (this.proc !== p) return;
      buf += String(parca);
      let i: number;
      while ((i = buf.indexOf('\n')) >= 0) {
        const satir = buf.slice(0, i);
        buf = buf.slice(i + 1);
        const m = satirCoz(satir);
        if (m) this.onSatir(m);
        else if (satir.trim()) console.log(`[etiket-kopru] ${satir.trim().slice(0, 300)}`);
      }
    });
    p.stderr?.on('data', (parca: string | Buffer) => {
      const s = String(parca).trim();
      if (!s) return;
      this.sonHata = s.split(/\r?\n/).filter(Boolean).at(-1)!.slice(0, 300);
      console.error(`[etiket-kopru] ${this.sonHata}`);
    });
    // Ölen köprünün girişine yazmak sunucuyu düşürmez; kapandığını `exit` bildirir
    (p.stdin as Partial<EventEmitter> | null)?.on?.('error', () => {});
    p.on('error', (e) => this.onExit(p, null, e.message));
    p.on('exit', (kod) => this.onExit(p, kod));
    return this.hal;
  }

  /** Köprüyü durdurur; süren yazım varsa yarım kalır */
  stop() {
    this.istenen = false;
    if (this.zamanlayici) clearTimeout(this.zamanlayici);
    this.zamanlayici = null;
    this.dusus = 0;
    this.listeYaz([]);
    this.halYaz('kapali');
    const p = this.proc;
    if (!p || this.kapaniyor) return;
    this.kapaniyor = true;
    try {
      p.stdin?.write(komutSatiri('kapat', 'kapat'));
    } catch {
      // süreç zaten kapanıyor
    }
    setTimeout(() => {
      if (this.proc === p) p.kill();
    }, 2_000).unref?.();
  }

  private onExit(p: BridgeProcess, kod: number | null, hata?: string) {
    if (this.proc !== p) return;
    this.proc = null;
    const kapaniyordu = this.kapaniyor;
    this.kapaniyor = false;
    const bekleyen = [...this.bekleyen.values()];
    this.bekleyen.clear();
    for (const b of bekleyen) b.kopru();
    this.listeYaz([]);
    if (!this.istenen) return;
    if (kapaniyordu) {
      this.start();
      return;
    }
    if (!this.olumcul) {
      const neden = hata ?? this.sonHata;
      this.halYaz('hata', `Köprü kapandı${kod != null ? ` (kod ${kod})` : ''}${neden ? `: ${neden}` : ''}`);
    }
    if (this.hazirOlali && Date.now() - this.hazirOlali >= SAGLAM_MS) this.dusus = 0;
    this.yenidenBaslat();
  }

  private yenidenBaslat() {
    if (!this.istenen || this.zamanlayici) return;
    const sure = BEKLEME_MS[Math.min(this.dusus, BEKLEME_MS.length - 1)]!;
    this.dusus++;
    this.zamanlayici = setTimeout(() => {
      this.zamanlayici = null;
      if (this.istenen && !this.proc) this.start();
    }, sure);
    this.zamanlayici.unref?.();
  }

  private onSatir(m: EtiketKopruSatiri) {
    // Kapanmakta olan köprüden yalnız süren yazımın sonucu dinlenir
    if (this.kapaniyor && m.t !== 'res') return;
    switch (m.t) {
      case 'ready':
        this.hazirOlali = Date.now();
        this.halYaz('hazir');
        return;
      case 'fatal':
        // Neden geçici olabilir (açılışta dolu bellek, virüs taraması): süreç bitince her düşüş gibi aralıkla denenir
        this.olumcul = true;
        this.halYaz('hata', m.message);
        return;
      case 'cihaz':
        this.listeYaz(m.liste);
        return;
      case 'bekliyor':
        this.bekleyen.get(m.id)?.bekliyor?.();
        return;
      case 'res': {
        const b = this.bekleyen.get(m.id);
        this.bekleyen.delete(m.id);
        b?.bitir(m);
      }
    }
  }

  private gonder(komut: string, hedef: string, veri: Uint8Array | undefined, b: Bekleyen): string {
    const id = `e${++this.sira}`;
    this.bekleyen.set(id, b);
    try {
      this.proc!.stdin!.write(komutSatiri(id, komut, hedef, veri));
    } catch {
      this.bekleyen.delete(id);
      b.kopru();
    }
    return id;
  }

  yaz(yol: string, veri: Uint8Array, bekliyor?: () => void): Promise<void> {
    if (this.hal.asama !== 'hazir') return Promise.reject(new EtiketKopruError('kapali', 'Etiket yazıcısı köprüsü çalışmıyor'));
    if (!this.liste.some((c) => c.yol === yol)) return Promise.reject(new EtiketKopruError('cihaz_yok', 'Etiket yazıcısı takılı değil'));
    // İki yazım iç içe girmez: yarım resmin içine düşen etiket ikisini de bozar
    if (this.yazimlar.has(yol)) return Promise.reject(new EtiketKopruError('mesgul', 'Etiket yazıcısında süren yazım var'));
    return new Promise<void>((tamam, red) => {
      this.yazimlar.set(yol, '');
      const id = this.gonder('yaz', yol, veri, {
        bekliyor,
        bitir: (r) => {
          this.yazimlar.delete(yol);
          if (r.ok) tamam();
          else red(new EtiketKopruError(hataKodu(r.kod), r.message || 'Etiket yazıcısına yazılamadı', r.yarim));
        },
        kopru: () => {
          this.yazimlar.delete(yol);
          red(new EtiketKopruError('kapali', 'Etiket yazıcısı köprüsü kapandı', true));
        },
      });
      if (this.yazimlar.has(yol)) this.yazimlar.set(yol, id);
    });
  }

  iptal(yol: string): Promise<void> {
    const yazim = this.yazimlar.get(yol);
    const p = this.proc;
    if (!yazim || !p) return Promise.resolve();
    return new Promise<void>((tamam) => {
      // Yazımın bittiği beklenir; köprü bırakamazsa süreç kapatılır (yazım `kapali` koduyla düşer, köprü yeniden başlar)
      const sure = setTimeout(() => {
        if (this.proc === p && this.bekleyen.has(yazim)) p.kill();
        tamam();
      }, IPTAL_MS);
      const asil = this.bekleyen.get(yazim)!;
      const bitince = () => {
        clearTimeout(sure);
        tamam();
      };
      this.bekleyen.set(yazim, {
        ...asil,
        bitir: (r) => {
          asil.bitir(r);
          bitince();
        },
        kopru: () => {
          asil.kopru();
          bitince();
        },
      });
      this.gonder('iptal', yazim, undefined, { bitir: () => {}, kopru: () => {} });
    });
  }

  durum(yol: string, soru: Uint8Array = new Uint8Array()): Promise<YaziciDurumu> {
    const bilinmiyor: YaziciDurumu = { ...kapiDurumu(null), yanit: new Uint8Array() };
    if (this.hal.asama !== 'hazir' || !this.liste.some((c) => c.yol === yol)) return Promise.resolve(bilinmiyor);
    return new Promise((tamam) => {
      const bitir = (d: YaziciDurumu) => {
        clearTimeout(sure);
        tamam(d);
      };
      const sure = setTimeout(() => {
        this.bekleyen.delete(id);
        bitir(bilinmiyor);
      }, DURUM_MS);
      const id = this.gonder('durum', yol, soru, {
        bitir: (r) => bitir(r.ok ? { ...kapiDurumu(r.kapi), yanit: r.yanit } : baskaProgramda(r.message) ? { ...bilinmiyor, tutuluyor: true } : bilinmiyor),
        kopru: () => bitir(bilinmiyor),
      });
    });
  }
}

const KODLAR: readonly string[] = ['cihaz_yok', 'mesgul', 'iptal'] satisfies EtiketKopruHataKodu[];
const hataKodu = (kod: string): EtiketKopruHataKodu => (KODLAR.includes(kod) ? (kod as EtiketKopruHataKodu) : 'yazilamadi');

export interface SanalYaziciAyari {
  /** Gelen baytların eklendiği dosya */
  dosya?: string;
  dil?: EtiketDili;
  /** ZPL yazıcısının söylediği çözünürlük (nokta/mm); null: ne adı ne `~HI` yanıtı söyler, kişiye sorulur */
  dpm?: number | null;
  /** ZPL yazıcısı her etiketi bu kadar ms'de basar, basılan da kalanlarda sayılır; yoksa beklemeden */
  hiz?: number;
}

/** Deneme Zebra'sının belleğindeki parça: etiket (basılmamış kopyasıyla) ya da ayar */
interface SanalParca {
  /** Dosyaya daha yazılmamış baytlar */
  veri: Uint8Array;
  kopya: number;
  etiket?: Uint8Array;
}

/**
 * `ASILPOS_ETIKET_SANAL`: `1` TSPL konuşan deneme yazıcısı, `zpl203` çözünürlüğünü söyleyen 203 dpi Zebra, `zpl300`
 * çözünürlüğünü söylemeyen Zebra; başka değer ya da boş: gerçek yazıcı
 */
export const sanalYaziciAyari = (deger: string | undefined): SanalYaziciAyari | null =>
  deger === '1' ? { dil: 'tspl' } : deger === 'zpl203' ? { dil: 'zpl', dpm: 8 } : deger === 'zpl300' ? { dil: 'zpl', dpm: null } : null;

/** Demonun ve uçtan uca testlerin yazıcısı: yalnız etiket basan, TSPL konuşan bir model */
export const SANAL_YAZICI: UsbYazici = {
  yol: 'sanal',
  vid: null,
  pid: null,
  seri: null,
  uretici: 'AsilPOS',
  model: 'Deneme',
  id1284: 'MFG:AsilPOS;MDL:Deneme;CMD:TSPL;CLS:PRINTER;',
  hata: null,
  kapi: null,
  kuyruklar: [],
};

/** ZPL konuşan deneme yazıcısının modeli */
const zebraModeli = (dpm: number | null) => `ZD421${dpm === null ? '' : dpm === 12 ? '-300dpi' : '-203dpi'}`;
/** ZPL konuşan deneme yazıcısı: gerçek bir Zebra'nın kimliğiyle, tanıma da denenir */
const sanalZebra = (dpm: number | null): UsbYazici => ({
  ...SANAL_YAZICI,
  vid: ZEBRA_VID,
  uretici: 'Zebra Technologies',
  model: `ZTC ${zebraModeli(dpm)} ZPL`,
  id1284: `MFG:Zebra Technologies;MDL:ZTC ${zebraModeli(dpm)} ZPL;CMD:ZPL;CLS:PRINTER;`,
});

/**
 * Gerçek köprüyle aynı yüz, süreçsiz ve kâğıtsız: tarayıcı demosu ve uçtan uca testler. Gelen baytları `dosya`
 * verildiyse sonuna ekler. `kagit`, `kapak`, `sessiz` ve `takili` ile kâğıt bitmesi, açık kapak, durum bildirmeyen
 * yazıcı ve kablonun çıkması denenir. ZPL konuşan yazıcı Zebra gibidir: gelen etiketleri belleğine alır, kâğıt oldukça
 * basar, kaç etiketinin kaldığını söyler, `~JA` ile boşaltılır ve yalnız kâğıt yokken `~HS`'e susar. `dosya`ya kâğıda çıkan
 * yazılır; yanındaki `.kagit` dosyası varsa takılı ruloda kalan etiket sayısıdır (uçtan uca test kâğıdı onunla bitirir)
 */
export class SanalYazici extends EventEmitter implements EtiketYazicisi {
  hal: KopruHali = { asama: 'kapali', neden: null };
  private takiliMi = true;
  private kagitVar = true;
  private kapakAcik = false;
  private sessizMi = false;
  private bellek: SanalParca[] = [];
  private saat: ReturnType<typeof setTimeout> | null = null;
  /** `hiz` ile basılmakta olan etiketin parçası */
  private basilan: SanalParca | null = null;
  private suren: { tamam: () => void; red: (e: Error) => void } | null = null;

  private readonly dpm: number | null;

  constructor(private ayar: SanalYaziciAyari = {}) {
    super();
    this.dpm = ayar.dpm === undefined ? 8 : ayar.dpm;
  }

  start(): KopruHali {
    if (this.hal.asama === 'hazir') return this.hal;
    this.halYaz('hazir');
    if (this.takiliMi) this.emit('cihaz', this.cihazlar());
    return this.hal;
  }

  stop() {
    if (this.hal.asama === 'kapali') return;
    this.halYaz('kapali');
    if (this.takiliMi) this.emit('cihaz', []);
    this.suren?.red(new EtiketKopruError('kapali', 'Etiket yazıcısı köprüsü kapandı', true));
    if (this.saat) clearTimeout(this.saat);
    this.saat = null;
    this.basildi();
  }

  private halYaz(asama: KopruAsamasi) {
    this.hal = { asama, neden: null };
    this.emit('hal', this.hal);
  }

  cihazlar(): UsbYazici[] {
    return this.hal.asama === 'hazir' && this.takiliMi ? [this.ayar.dil === 'zpl' ? sanalZebra(this.dpm) : SANAL_YAZICI] : [];
  }

  /** Kabloyu takar ya da çıkarır */
  takili(olsun: boolean) {
    if (olsun === this.takiliMi) return;
    this.takiliMi = olsun;
    if (this.hal.asama === 'hazir') this.emit('cihaz', this.cihazlar());
    if (!olsun) this.suren?.red(new EtiketKopruError('yazilamadi', 'Etiket yazıcısı çıkarıldı', true));
  }

  /** Kâğıt bitince yazım bekler, takılınca kendiliğinden biter */
  kagit(olsun: boolean) {
    this.kagitVar = olsun;
    this.surdur();
  }

  /** Kapak açıkken de yazım bekler; durumu hata bildirir, kâğıt yok demez */
  kapak(acik: boolean) {
    this.kapakAcik = acik;
    this.surdur();
  }

  /** Durum bildirmeyen yazıcı: `durum` bilinmiyor döner, yazım bundan etkilenmez */
  sessiz(olsun: boolean) {
    this.sessizMi = olsun;
  }

  private get basabilir(): boolean {
    return this.kagitVar && !this.kapakAcik;
  }

  private surdur() {
    if (this.basabilir) this.suren?.tamam();
    this.bas();
  }

  /** Yazıcı kapatılıp açılır: belleği silinir */
  async kapatAc() {
    this.bellek = [];
    this.takili(false);
    await new Promise((r) => setTimeout(r, 5));
    this.takili(true);
  }

  /** Ruloda etiket kaldıysa birini harcar */
  private kagitHarca(harca: boolean): boolean {
    const yol = this.ayar.dosya && `${this.ayar.dosya}.kagit`;
    if (!yol || !existsSync(yol)) return true;
    const n = Number(readFileSync(yol, 'utf8'));
    if (n > 0 && harca) writeFileSync(yol, String(n - 1));
    return n > 0;
  }

  private get kagitliMi(): boolean {
    return this.kagitVar && this.kagitHarca(false);
  }

  /** Basılmakta olan etiket bitti: kalanlardan düşer */
  private basildi() {
    const p = this.basilan;
    this.basilan = null;
    if (p && --p.kopya <= 0 && this.bellek[0] === p) this.bellek.shift();
  }

  private sonraBas(ms: number) {
    this.saat = setTimeout(() => {
      this.saat = null;
      this.basildi();
      this.bas();
    }, ms);
    this.saat.unref?.();
  }

  /** Bellektekileri kâğıt oldukça basar; `hiz` varsa her etiketten sonra, kâğıt yoksa ara ara yeniden bakar */
  private bas() {
    if (this.saat || this.hal.asama !== 'hazir') return;
    const hiz = this.ayar.hiz ?? 0;
    while (this.bellek.length && this.basabilir && this.kagitHarca(this.bellek[0]!.kopya > 0)) {
      const p = this.bellek[0]!;
      const etiket = p.kopya > 0;
      const surer = etiket && hiz > 0;
      if (surer) {
        this.basilan = p;
        this.sonraBas(hiz);
      }
      if (p.veri.length && this.ayar.dosya) appendFileSync(this.ayar.dosya, p.veri);
      if (etiket) this.emit('etiket', (p.etiket ??= p.veri));
      p.veri = new Uint8Array(0);
      if (surer) return;
      p.kopya--;
      if (p.kopya <= 0) this.bellek.shift();
    }
    if (this.bellek.length && (hiz || this.ayar.dosya)) this.sonraBas(hiz || 100);
  }

  /** ZPL baytları belleğe: her `^XA`…`^XZ` ayrı iş, kopyası `^PQ`'da (yoksa ayar); `~JA` belleği siler */
  private bellegeAl(veri: Uint8Array) {
    const metin = Buffer.from(veri).toString('latin1');
    if (metin.startsWith('~JA')) {
      // Basılmakta olan etiket biter, kalanı silinir
      this.bellek = [];
      return;
    }
    let once = 0;
    for (const m of metin.matchAll(/\^XZ/g)) {
      const son = m.index + 3;
      this.bellek.push({ veri: veri.slice(once, son), kopya: Number(/\^PQ(\d+)/.exec(metin.slice(once, son))?.[1] ?? 0) });
      once = son;
    }
    if (once < veri.length) this.bellek.push({ veri: veri.slice(once), kopya: 0 });
    this.bas();
  }

  yaz(yol: string, veri: Uint8Array, bekliyor?: () => void): Promise<void> {
    if (this.hal.asama !== 'hazir') return Promise.reject(new EtiketKopruError('kapali', 'Etiket yazıcısı köprüsü çalışmıyor'));
    if (!this.cihazlar().some((c) => c.yol === yol)) return Promise.reject(new EtiketKopruError('cihaz_yok', 'Etiket yazıcısı takılı değil'));
    if (this.suren) return Promise.reject(new EtiketKopruError('mesgul', 'Etiket yazıcısında süren yazım var'));
    return new Promise<void>((tamam, red) => {
      this.suren = {
        tamam: () => {
          this.suren = null;
          try {
            if (this.ayar.dil === 'zpl') this.bellegeAl(veri);
            else if (this.ayar.dosya) appendFileSync(this.ayar.dosya, veri);
            tamam();
          } catch (e) {
            red(new EtiketKopruError('yazilamadi', e instanceof Error ? e.message : String(e), true));
          }
        },
        red: (e) => {
          this.suren = null;
          red(e);
        },
      };
      if (this.basabilir || this.ayar.dil === 'zpl') this.suren.tamam();
      else bekliyor?.();
    });
  }

  iptal(yol: string): Promise<void> {
    if (yol === SANAL_YAZICI.yol) this.suren?.red(new EtiketKopruError('iptal', 'Yazım bırakıldı', true));
    return Promise.resolve();
  }

  /** Yazıcının dilindeki sorunun yanıtı; durumda kapak ve kâğıt ayrı (shared/etiket-dil.ts `tsplDurumu`, `zplDurumu`, `zplKimligi`) */
  private yanitla(soru: Uint8Array): Uint8Array {
    if (this.ayar.dil !== 'zpl') return Uint8Array.of((this.kapakAcik ? 0x01 : 0) | (this.kagitVar ? 0 : 0x04));
    const metin = Buffer.from(soru).toString('latin1');
    const kimlik = metin.startsWith('~HI');
    const kagit = this.kagitliMi;
    if (metin.startsWith('~HQES')) {
      const hata = (kagit ? 0 : 1) | (this.kapakAcik ? 4 : 0);
      return new Uint8Array(Buffer.from(`\x02\r\n  PRINTER STATUS\r\n   ERRORS:         ${hata ? 1 : 0} 00000000 0000000${hata}\r\n   WARNINGS:       0 00000000 00000000\r\n\x03`, 'latin1'));
    }
    if (kimlik ? this.dpm === null : !kagit) return new Uint8Array();
    // Basılmaya başlayan iş sıradan düşer, kalan etiketi ayrı sayılır
    const isler = this.bellek.filter((p) => p.kopya > 0);
    const uc = (n: number) => String(n).padStart(3, '0');
    const satirlar = kimlik
      ? [`${zebraModeli(this.dpm)},V93.21.26Z,${this.dpm},8192KB`]
      : [`030,0,0,0240,${uc(Math.max(0, isler.length - 1))},0,0,0,000,0,0,0`, `000,0,${this.kapakAcik ? 1 : 0},0,0,2,4,0,${String(isler[0]?.kopya ?? 0).padStart(8, '0')},1,000`, '1234,0'];
    return new Uint8Array(Buffer.from(satirlar.map((s) => `\x02${s}\x03\r\n`).join(''), 'latin1'));
  }

  durum(yol: string, soru?: Uint8Array): Promise<YaziciDurumu> {
    const bilinen = !this.sessizMi && this.cihazlar().some((c) => c.yol === yol);
    const yanit = bilinen && soru?.length ? this.yanitla(soru) : new Uint8Array();
    return Promise.resolve({ kagitYok: bilinen ? !this.kagitliMi : null, hata: bilinen ? !this.basabilir || !this.kagitliMi : null, yanit });
  }
}
