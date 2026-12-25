import { EventEmitter } from 'node:events';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { PassThrough } from 'node:stream';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DURUM_SORUSU, tsplDurumu, ZPL_HATA_SORUSU, ZPL_KIMLIK_SORUSU, zplDurumu, zplHatalari, zplKimligi } from '@shared/etiket-dil';
import { kimlikCoz } from '@shared/etiket-yazici';
import { baskaProgramda, EtiketKopru, EtiketKopruError, kapiDurumu, komutSatiri, SANAL_YAZICI, SanalYazici, sanalYaziciAyari, satirCoz, usbKimligi, type UsbYazici } from '../server/lib/etiket-kopru';
import { ETIKET_KOPRU_PS1 } from '../server/lib/etiket-kopru-betik';
import type { BridgeProcess } from '../server/okc/token-kablo';

/**
 * USB etiket yazıcısının köprüsü: satır protokolü, takılan ve çıkarılan yazıcı, süren yazım, yeniden başlama; sahte
 * süreçle. Gerçek betik Windows'ta derlenir ve listeler (.github/workflows/windows.yml, etiket-kopru-dene.ts).
 */

const YOL = '\\\\?\\usb#vid_1234&pid_abcd#seri01#{28d78fad-5a12-11d1-ae5b-0000f803a8c2}';
const BASKA_YOL = '\\\\?\\usb#vid_1234&pid_abcd#6&1a2b3c&0&2#{28d78fad-5a12-11d1-ae5b-0000f803a8c2}';
const cihaz = (ek: Record<string, unknown> = {}) => ({
  yol: YOL,
  ornek: 'USB\\VID_1234&PID_ABCD\\SERI01',
  id1284: 'MFG:Ornek;MDL:ET-100;CMD:TSPL;',
  hata: null,
  kapi: 'USB001',
  kuyruklar: [],
  ...ek,
});

/** Sahte köprü: komutları saklar, yanıtı test verir */
class SahteKopru extends EventEmitter implements BridgeProcess {
  stdout = new PassThrough();
  stderr = new PassThrough();
  komutlar: { id: string; komut: string; hedef: string; veri: number[] }[] = [];
  olduruldu = 0;
  stdin = Object.assign(new EventEmitter(), {
    write: (s: string) => {
      const [id, komut, b64] = s.trimEnd().split('\t');
      const govde = Buffer.from(b64 ?? '', 'base64');
      const i = govde.indexOf(10);
      this.komutlar.push({ id: id!, komut: komut!, hedef: (i < 0 ? govde : govde.subarray(0, i)).toString('utf8'), veri: i < 0 ? [] : [...govde.subarray(i + 1)] });
      return true;
    },
  });
  satir(o: unknown) {
    this.stdout.write(`${JSON.stringify(o)}\n`);
  }
  son(komut: string) {
    return this.komutlar.filter((k) => k.komut === komut).at(-1)!;
  }
  kill() {
    this.olduruldu++;
    this.emit('exit', null);
  }
}

/** Akıştaki satırların işlenmesi (sahte saatte de ilerler) */
const akit = async () => {
  for (let i = 0; i < 5; i++) await new Promise((r) => process.nextTick(r));
};

describe('köprü satırları', () => {
  it('okunur; tanınmayan ve bozuk satır yok sayılır', () => {
    expect(satirCoz('{"t":"ready"}')).toEqual({ t: 'ready' });
    expect(satirCoz('{"t":"bekliyor","id":"e1"}')).toEqual({ t: 'bekliyor', id: 'e1' });
    expect(satirCoz('{"t":"res","id":"e1","ok":true}')).toEqual({ t: 'res', id: 'e1', ok: true, kapi: null, yanit: new Uint8Array() });
    expect(satirCoz('{"t":"res","id":"e1","ok":true,"kapi":24,"yanit":"AAE="}')).toEqual({ t: 'res', id: 'e1', ok: true, kapi: 24, yanit: new Uint8Array([0, 1]) });
    expect(satirCoz('{"t":"res","id":"e1","ok":false,"kod":"iptal","message":null,"yarim":true}')).toEqual({ t: 'res', id: 'e1', ok: false, kod: 'iptal', message: '', yarim: true });
    expect(satirCoz('{"t":"fatal","message":"x"}')).toEqual({ t: 'fatal', message: 'x' });
    for (const s of ['Uyarı', '{bozuk', '{"t":"baska"}', '{"t":"cihaz"}', '{"t":"res"}']) expect(satirCoz(s), s).toBeNull();
  });

  it('yazıcı: kimlik, kapı ve Windows yazıcıları; yolu olmayan satır atlanır', () => {
    const r = satirCoz(JSON.stringify({ t: 'cihaz', liste: [cihaz({ kuyruklar: [{ ad: 'Etiket', surucu: 'Ornek ET' }, {}] }), { ornek: 'x' }, null] }));
    expect(r).toEqual({
      t: 'cihaz',
      liste: [
        {
          yol: YOL, vid: '1234', pid: 'ABCD', seri: 'SERI01', uretici: 'Ornek', model: 'ET-100',
          id1284: 'MFG:Ornek;MDL:ET-100;CMD:TSPL;', hata: null, kapi: 'USB001', kuyruklar: [{ ad: 'Etiket', surucu: 'Ornek ET' }],
        },
      ],
    });
  });

  it('USB kimliği aygıt adından ve yoldan; Windows’un uydurduğu ad seri sayılmaz', () => {
    expect(usbKimligi(YOL)).toEqual({ vid: '1234', pid: 'ABCD', seri: 'SERI01' });
    expect(usbKimligi(BASKA_YOL)).toEqual({ vid: '1234', pid: 'ABCD', seri: null });
    expect(usbKimligi('USB\\VID_1234&PID_ABCD&MI_00\\7&1&0&0000')).toEqual({ vid: '1234', pid: 'ABCD', seri: null });
    expect(usbKimligi('baska')).toEqual({ vid: null, pid: null, seri: null });
  });

  it('kapı durumu: kâğıt yok, hata; boş bayt bilinmiyor', () => {
    expect(kapiDurumu(0x18)).toEqual({ kagitYok: false, hata: false });
    expect(kapiDurumu(0x30)).toEqual({ kagitYok: true, hata: true });
    for (const b of [0, null]) expect(kapiDurumu(b)).toEqual({ kagitYok: null, hata: null });
  });

  it('komut satırı: hedef ile baytlar satır sonuyla ayrılır, her bayt olduğu gibi gider', () => {
    const [id, komut, b64] = komutSatiri('e7', 'yaz', 'yol', new Uint8Array([0, 10, 9, 255])).trimEnd().split('\t');
    expect([id, komut]).toEqual(['e7', 'yaz']);
    expect([...Buffer.from(b64!, 'base64')]).toEqual([...Buffer.from('yol\n'), 0, 10, 9, 255]);
    expect(komutSatiri('k', 'kapat')).toBe('k\tkapat\t\n');
  });

  it('betik: ASCII (PowerShell 5.1 BOM’suz dosyayı ANSI okur) ve protokolün bütün adları', () => {
    expect(/^[\x0a\x20-\x7e]*$/.test(ETIKET_KOPRU_PS1)).toBe(true);
    for (const t of ['ready', 'cihaz', 'bekliyor', 'res', 'fatal']) expect(ETIKET_KOPRU_PS1).toMatch(new RegExp(`\\\\?"t\\\\?":\\\\?"${t}`));
    for (const k of ['yaz', 'durum', 'iptal', 'kapat']) expect(ETIKET_KOPRU_PS1).toContain(`"${k}"`);
  });
});

describe('başka programın tuttuğu yazıcı', () => {
  it('Windows hatası numarasından: erişim yok (5) ve paylaşım çakışması (32)', () => {
    for (const neden of ['5: Erişim engellendi', '32: The process cannot access the file']) expect(baskaProgramda(neden), neden).toBe(true);
    for (const neden of [null, '', '2: Dosya yok', '55: x', '31: aygıt yanıt vermiyor', 'hata 5: x', '5']) expect(baskaProgramda(neden), String(neden)).toBe(false);
  });

  it('betik: hata numarasını yazar; kapıdaki Windows yazıcıları değişince yeniden, meşgulken 30 saniyede bir dener, yazım sürerken denemez', () => {
    expect(ETIKET_KOPRU_PS1).toContain('w.NativeErrorCode + ": " + e.Message');
    expect(ETIKET_KOPRU_PS1).toContain('const int MesgulMs = 30000;');
    expect(ETIKET_KOPRU_PS1).toContain('c.HataKodu == 5 || c.HataKodu == 32');
    expect(ETIKET_KOPRU_PS1).toContain('sirasi && !suruyor && c.Bos.WaitOne(0)');
    expect(ETIKET_KOPRU_PS1).toMatch(/c\.Kapidakiler != adlar\.ToString\(\)[^}]*c\.Deneme = 0;/);
  });
});

describe('köprü yöneticisi', () => {
  let dir: string;
  let surecler: SahteKopru[];
  let k: EtiketKopru;
  let listeler: UsbYazici[][];
  const s = () => surecler.at(-1)!;

  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] });
    vi.spyOn(console, 'error').mockImplementation(() => {});
    dir = mkdtempSync(join(tmpdir(), 'etiket-kopru-'));
    surecler = [];
    listeler = [];
    k = new EtiketKopru({ dir, supported: true, spawner: () => (surecler.push(new SahteKopru()), s()) });
    k.on('cihaz', (l: UsbYazici[]) => listeler.push(l));
  });
  afterEach(() => {
    k.stop();
    vi.useRealTimers();
    vi.restoreAllMocks();
    rmSync(dir, { recursive: true, force: true });
  });
  const ac = async (liste: unknown[] = [cihaz()]) => {
    k.start();
    s().satir({ t: 'ready' });
    s().satir({ t: 'cihaz', liste });
    await akit();
  };
  const hata = (p: Promise<unknown>) => p.then(() => null, (e: EtiketKopruError) => ({ kod: e.kod, yarim: e.yarim }));

  it('Windows dışında süreç açmaz, dosya yazmaz', () => {
    k.configure({ supported: false });
    expect(k.start()).toEqual({ asama: 'desteklenmiyor', neden: null });
    expect(surecler).toHaveLength(0);
    expect(existsSync(join(dir, 'etiket-kopru.ps1'))).toBe(false);
  });

  it('betiği sürümün metniyle yeniler, hazır olunca bildirir; ikinci start yeni süreç açmaz', async () => {
    writeFileSync(join(dir, 'etiket-kopru.ps1'), 'eski');
    expect(k.start().asama).toBe('baslatiliyor');
    expect(readFileSync(join(dir, 'etiket-kopru.ps1'), 'utf8')).toBe(ETIKET_KOPRU_PS1);
    s().satir({ t: 'ready' });
    await akit();
    expect(k.start().asama).toBe('hazir');
    expect(surecler).toHaveLength(1);
  });

  it('yazıcı takılır, başka kapıya geçer, çıkarılır', async () => {
    await ac([]);
    expect(k.cihazlar()).toEqual([]);
    expect(listeler).toEqual([]);
    s().satir({ t: 'cihaz', liste: [cihaz()] });
    s().satir({ t: 'cihaz', liste: [cihaz({ yol: BASKA_YOL, kapi: 'USB002' })] });
    s().satir({ t: 'cihaz', liste: [] });
    await akit();
    expect(listeler.map((l) => l.map((c) => [c.yol, c.kapi, c.vid, c.pid, c.seri, c.model]))).toEqual([
      [[YOL, 'USB001', '1234', 'ABCD', 'SERI01', 'ET-100']],
      [[BASKA_YOL, 'USB002', '1234', 'ABCD', 'SERI01', 'ET-100']],
      [],
    ]);
    expect(k.cihazlar()).toEqual([]);
  });

  it('parça parça gelen satır birleştirilir', async () => {
    k.start();
    s().stdout.write('{"t":"re');
    await akit();
    expect(k.hal.asama).toBe('baslatiliyor');
    s().stdout.write('ady"}\r\n');
    await akit();
    expect(k.hal.asama).toBe('hazir');
  });

  it('yazım: baytlar olduğu gibi gider, yanıtla biter; bitmeden ikincisi girmez', async () => {
    await ac();
    const p = k.yaz(YOL, new Uint8Array([27, 10, 0, 255]));
    expect(s().son('yaz')).toMatchObject({ hedef: YOL, veri: [27, 10, 0, 255] });
    expect(await hata(k.yaz(YOL, new Uint8Array([1])))).toEqual({ kod: 'mesgul', yarim: false });
    s().satir({ t: 'res', id: s().son('yaz').id, ok: true });
    await p;
    void k.yaz(YOL, new Uint8Array([2])).catch(() => {});
    expect(s().komutlar.filter((x) => x.komut === 'yaz').map((x) => x.veri)).toEqual([[27, 10, 0, 255], [2]]);
  });

  it('takılı olmayan yazıcıya ve kapalı köprüye bir şey gitmez', async () => {
    expect(await hata(k.yaz(YOL, new Uint8Array([1])))).toEqual({ kod: 'kapali', yarim: false });
    await ac();
    expect(await hata(k.yaz('baska', new Uint8Array([1])))).toEqual({ kod: 'cihaz_yok', yarim: false });
    expect(s().komutlar).toEqual([]);
  });

  it('takılan yazım bir kez bildirilir, saatlerce bekleyebilir, kâğıt gelince kendiliğinden biter', async () => {
    await ac();
    const bekliyor = vi.fn();
    const bitti = vi.fn();
    const p = k.yaz(YOL, new Uint8Array([1]), bekliyor).then(bitti);
    s().satir({ t: 'bekliyor', id: s().son('yaz').id });
    await akit();
    await vi.advanceTimersByTimeAsync(3 * 3600_000);
    expect(bekliyor).toHaveBeenCalledTimes(1);
    expect(bitti).not.toHaveBeenCalled();
    s().satir({ t: 'res', id: s().son('yaz').id, ok: true });
    await p;
    expect(surecler).toHaveLength(1);
  });

  it('yarım giden yazım öyle bildirilir (kablo çıktı); hiç gitmeyen yarım sayılmaz', async () => {
    await ac();
    const yarim = hata(k.yaz(YOL, new Uint8Array([1])));
    s().satir({ t: 'res', id: s().son('yaz').id, ok: false, kod: 'yazilamadi', message: 'aygıt yok', yarim: true });
    expect(await yarim).toEqual({ kod: 'yazilamadi', yarim: true });
    const acilmadi = hata(k.yaz(YOL, new Uint8Array([1])));
    s().satir({ t: 'res', id: s().son('yaz').id, ok: false, kod: 'yazilamadi', message: 'erişim yok', yarim: false });
    expect(await acilmadi).toEqual({ kod: 'yazilamadi', yarim: false });
  });

  it('iptal süren yazımın bitmesini bekler; yazım iptal koduyla düşer ve yazıcı yeniden yazılabilir', async () => {
    await ac();
    await k.iptal(YOL);
    expect(s().komutlar).toEqual([]);
    const y = hata(k.yaz(YOL, new Uint8Array([1])));
    const i = k.iptal(YOL);
    const yazim = s().son('yaz').id;
    expect(s().son('iptal').hedef).toBe(yazim);
    s().satir({ t: 'res', id: s().son('iptal').id, ok: true });
    s().satir({ t: 'res', id: yazim, ok: false, kod: 'iptal', yarim: true });
    expect(await y).toEqual({ kod: 'iptal', yarim: true });
    await i;
    void k.yaz(YOL, new Uint8Array([2])).catch(() => {});
    expect(s().son('yaz').veri).toEqual([2]);
    expect(s().olduruldu).toBe(0);
  });

  it('köprü yazımı bırakamazsa kapatılır ve yeniden açılır', async () => {
    await ac();
    const y = hata(k.yaz(YOL, new Uint8Array([1])));
    const i = k.iptal(YOL);
    await vi.advanceTimersByTimeAsync(5_000);
    await i;
    expect(await y).toEqual({ kod: 'kapali', yarim: true });
    expect(s().olduruldu).toBe(1);
    await vi.advanceTimersByTimeAsync(3_000);
    expect(surecler).toHaveLength(2);
  });

  it('durum: kapı baytı ve yazıcının yanıtı; yanıtsız, hatalı ve kapalı köprüde bilinmiyor', async () => {
    const bilinmiyor = { kagitYok: null, hata: null, yanit: new Uint8Array() };
    expect(await k.durum(YOL)).toEqual(bilinmiyor);
    await ac();
    const d = k.durum(YOL, new Uint8Array([27, 33, 63]));
    expect(s().son('durum')).toMatchObject({ hedef: YOL, veri: [27, 33, 63] });
    s().satir({ t: 'res', id: s().son('durum').id, ok: true, kapi: 0x30, yanit: 'BA==' });
    expect(await d).toEqual({ kagitYok: true, hata: true, yanit: new Uint8Array([4]) });
    const h = k.durum(YOL);
    s().satir({ t: 'res', id: s().son('durum').id, ok: false, kod: 'okunamadi', message: 'x' });
    expect(await h).toEqual(bilinmiyor);
    const tutulan = k.durum(YOL);
    s().satir({ t: 'res', id: s().son('durum').id, ok: false, kod: 'okunamadi', message: '32: x' });
    expect(await tutulan).toEqual({ ...bilinmiyor, tutuluyor: true });
    const sessiz = k.durum(YOL);
    await vi.advanceTimersByTimeAsync(10_000);
    expect(await sessiz).toEqual(bilinmiyor);
  });

  it('düşen köprü 3, 10, 30, 60, 60 saniye sonra yeniden açılır; listesi boşalır, süren yazım yarım sayılır', async () => {
    await ac();
    const y = hata(k.yaz(YOL, new Uint8Array([1])));
    s().stderr.write('bozuldu\n');
    await akit();
    s().emit('exit', 1);
    expect(await y).toEqual({ kod: 'kapali', yarim: true });
    expect(k.cihazlar()).toEqual([]);
    expect(k.hal).toEqual({ asama: 'hata', neden: 'Köprü kapandı (kod 1): bozuldu' });
    for (const [i, sn] of [3, 10, 30, 60, 60].entries()) {
      await vi.advanceTimersByTimeAsync(sn * 1000 - 1);
      expect(surecler, `${sn} sn`).toHaveLength(i + 1);
      await vi.advanceTimersByTimeAsync(1);
      expect(surecler, `${sn} sn`).toHaveLength(i + 2);
      // Açılır açılmaz düşen köprü aralığı başa döndürmez
      s().satir({ t: 'ready' });
      await akit();
      s().emit('exit', 1);
    }
    await vi.advanceTimersByTimeAsync(60_000);
    s().satir({ t: 'ready' });
    await akit();
    await vi.advanceTimersByTimeAsync(60_000);
    s().emit('exit', 1);
    await vi.advanceTimersByTimeAsync(3_000);
    expect(surecler).toHaveLength(8);
  });

  it('süreç açılamazsa da aralıkla denenir', async () => {
    let n = 0;
    k.configure({ spawner: () => { n++; throw new Error('engellendi'); } });
    expect(k.start()).toEqual({ asama: 'hata', neden: 'engellendi' });
    await vi.advanceTimersByTimeAsync(3_000);
    expect(n).toBe(2);
  });

  it('fatal: nedeni durur, köprü yine aralıkla yeniden denenir ve düzelince açılır', async () => {
    k.start();
    for (const [i, sn] of [3, 10, 30, 60, 60].entries()) {
      s().satir({ t: 'fatal', message: 'derlenemedi' });
      await akit();
      s().emit('exit', 2);
      expect(k.hal).toEqual({ asama: 'hata', neden: 'derlenemedi' });
      await vi.advanceTimersByTimeAsync(sn * 1000 - 1);
      expect(surecler, `${sn} sn`).toHaveLength(i + 1);
      expect(k.hal).toEqual({ asama: 'hata', neden: 'derlenemedi' });
      await vi.advanceTimersByTimeAsync(1);
      expect(surecler, `${sn} sn`).toHaveLength(i + 2);
    }
    s().satir({ t: 'ready' });
    await akit();
    expect(k.hal).toEqual({ asama: 'hazir', neden: null });
    // Sonraki düşüşün nedeni eski fatal değildir
    s().emit('exit', 1);
    expect(k.hal.neden).toBe('Köprü kapandı (kod 1)');
  });

  it('çalışırken gelen fatal sıradan düşüş gibidir: süren yazım yarım sayılır, köprü 3 saniyede açılır', async () => {
    await ac();
    await vi.advanceTimersByTimeAsync(60_000);
    const y = hata(k.yaz(YOL, new Uint8Array([1])));
    s().satir({ t: 'fatal', message: 'beklenmeyen' });
    await akit();
    s().emit('exit', 2);
    expect(await y).toEqual({ kod: 'kapali', yarim: true });
    expect(k.cihazlar()).toEqual([]);
    expect(k.hal).toEqual({ asama: 'hata', neden: 'beklenmeyen' });
    await vi.advanceTimersByTimeAsync(3_000);
    expect(surecler).toHaveLength(2);
  });

  it('fatal veren köprü durdurulursa yeniden denenmez', async () => {
    k.start();
    s().satir({ t: 'fatal', message: 'derlenemedi' });
    await akit();
    s().emit('exit', 2);
    k.stop();
    await vi.advanceTimersByTimeAsync(600_000);
    expect(surecler).toHaveLength(1);
    expect(k.hal.asama).toBe('kapali');
  });

  it('stop düzgün kapatır; kapanmayan süreç 2 saniye sonra öldürülür; yeniden açılmaz', async () => {
    await ac();
    k.stop();
    expect(k.hal.asama).toBe('kapali');
    expect(listeler.at(-1)).toEqual([]);
    expect(s().son('kapat')).toBeDefined();
    await vi.advanceTimersByTimeAsync(2_000);
    expect(s().olduruldu).toBe(1);
    await vi.advanceTimersByTimeAsync(600_000);
    expect(surecler).toHaveLength(1);
    expect(k.running).toBe(false);
  });

  it('kapanırken yeniden istenirse eskisi bitince hemen açılır', async () => {
    await ac();
    k.stop();
    expect(k.start().asama).toBe('baslatiliyor');
    expect(surecler).toHaveLength(1);
    surecler[0]!.emit('exit', 0);
    expect(surecler).toHaveLength(2);
    s().satir({ t: 'ready' });
    await akit();
    expect(k.hal.asama).toBe('hazir');
  });

  it('ölen köprünün girişindeki hata sunucuyu düşürmez', async () => {
    await ac();
    expect(() => s().stdin.emit('error', new Error('EPIPE'))).not.toThrow();
  });
});

describe('sanal Zebra', () => {
  it('ayarı: 1 TSPL, zpl203 ZPL, zpl300 çözünürlüğünü söylemeyen ZPL; başkası gerçek yazıcı', () => {
    expect([sanalYaziciAyari('1'), sanalYaziciAyari('zpl203'), sanalYaziciAyari('zpl300'), sanalYaziciAyari(undefined), sanalYaziciAyari('0'), sanalYaziciAyari('zpl')]).toEqual([{ dil: 'tspl' }, { dil: 'zpl', dpm: 8 }, { dil: 'zpl', dpm: null }, null, null, null]);
  });

  it('300 dpi yazıcı kendini söyler; zpl300 ne adında ne yanıtında çözünürlük verir', async () => {
    const tani = async (ayar: ConstructorParameters<typeof SanalYazici>[0]) => {
      const v = new SanalYazici(ayar);
      v.start();
      const [z] = v.cihazlar();
      const r = [z!.model, zplKimligi((await v.durum(z!.yol, ZPL_KIMLIK_SORUSU)).yanit), zplDurumu((await v.durum(z!.yol, DURUM_SORUSU.zpl)).yanit)?.kagitYok];
      v.stop();
      return r;
    };
    expect(await tani({ dil: 'zpl', dpm: 12 })).toEqual(['ZTC ZD421-300dpi ZPL', { model: 'ZD421-300dpi', dpm: 12 }, false]);
    expect(await tani(sanalYaziciAyari('zpl300')!)).toEqual(['ZTC ZD421 ZPL', null, false]);
  });

  it('kendi dilinde yanıtlar: kimlik, durum, kapak ve kâğıt', async () => {
    const v = new SanalYazici({ dil: 'zpl' });
    v.start();
    const [z] = v.cihazlar();
    expect(z).toMatchObject({ vid: '0A5F', uretici: 'Zebra Technologies' });
    expect(kimlikCoz(z!.id1284)).toMatchObject({ uretici: z!.uretici, model: z!.model });
    const sor = async (soru: Uint8Array) => (await v.durum(z!.yol, soru)).yanit;
    expect(zplKimligi(await sor(ZPL_KIMLIK_SORUSU))).toEqual({ model: 'ZD421-203dpi', dpm: 8 });
    expect(zplDurumu(await sor(DURUM_SORUSU.zpl))).toMatchObject({ kagitYok: false, kapakAcik: false });
    v.kapak(true);
    expect(zplDurumu(await sor(DURUM_SORUSU.zpl))).toMatchObject({ kagitYok: false, kapakAcik: true });
    // Kâğıt yokken ~HS'e susar; nedeni ~HQES ve USB kapısı söyler
    v.kagit(false);
    expect((await sor(DURUM_SORUSU.zpl)).length).toBe(0);
    expect(zplHatalari(await sor(ZPL_HATA_SORUSU))).toMatchObject({ kagitYok: true, kapakAcik: true });
    expect(await v.durum(z!.yol)).toMatchObject({ kagitYok: true });
    v.kapak(false);
    v.kagit(true);
    expect(zplDurumu(await sor(DURUM_SORUSU.zpl))).toMatchObject({ kagitYok: false, kapakAcik: false, bekleyenIs: 0, kalanEtiket: 0 });
    expect(zplKimligi((await new SanalYazici({ dil: 'zpl' }).durum(z!.yol, ZPL_KIMLIK_SORUSU)).yanit)).toBeNull();
    v.stop();
  });
});

describe('sanal Zebra’nın belleği', () => {
  const etiket = (ad: string, n: number) => Buffer.from(`^XA^FD${ad}^FS^PQ${n}^XZ`);
  const JA = Buffer.from('~JA\r\n');
  const kur = (ayar: ConstructorParameters<typeof SanalYazici>[0] = {}) => {
    const v = new SanalYazici({ dil: 'zpl', ...ayar });
    const cikan: string[] = [];
    v.on('etiket', (b: Uint8Array) => cikan.push(/\^FD(\w+)/.exec(Buffer.from(b).toString('latin1'))?.[1] ?? ''));
    v.start();
    const sayi = async () => {
      const d = zplDurumu((await v.durum('sanal', DURUM_SORUSU.zpl)).yanit);
      return d && [d.bekleyenIs, d.kalanEtiket];
    };
    return { v, cikan, sayi };
  };

  it('kâğıt yokken yazımı alır, kâğıt gelince basar; ~JA belleği siler', async () => {
    const { v, cikan } = kur();
    await v.yaz('sanal', etiket('a', 2));
    expect(cikan).toEqual(['a', 'a']);
    v.kagit(false);
    await v.yaz('sanal', etiket('b', 3));
    await v.yaz('sanal', JA);
    await v.yaz('sanal', etiket('c', 1));
    expect(cikan).toEqual(['a', 'a']);
    v.kagit(true);
    expect(cikan).toEqual(['a', 'a', 'c']);
    v.kagit(false);
    await v.yaz('sanal', etiket('d', 1));
    await v.kapatAc();
    v.kagit(true);
    expect(cikan).toEqual(['a', 'a', 'c']);
    v.stop();
  });

  it('sırayla ve hızıyla basar, kalanını söyler', async () => {
    vi.useFakeTimers();
    try {
      const { v, cikan, sayi } = kur({ hiz: 100 });
      await v.yaz('sanal', etiket('a', 3));
      await v.yaz('sanal', etiket('b', 2));
      expect([cikan, await sayi()]).toEqual([['a'], [1, 3]]);
      await vi.advanceTimersByTimeAsync(200);
      expect([cikan, await sayi()]).toEqual([['a', 'a', 'a'], [1, 1]]);
      v.kagit(false);
      await vi.advanceTimersByTimeAsync(1000);
      expect([cikan.length, await sayi()]).toEqual([3, null]);
      v.kagit(true);
      await vi.advanceTimersByTimeAsync(200);
      expect([cikan, await sayi()]).toEqual([['a', 'a', 'a', 'b', 'b'], [0, 1]]);
      await vi.advanceTimersByTimeAsync(100);
      expect(await sayi()).toEqual([0, 0]);
      v.stop();
    } finally {
      vi.useRealTimers();
    }
  });

  it('birer kopyalık etiketleri de hızıyla basar: arka arkaya gelenler bellekte bekler', async () => {
    vi.useFakeTimers();
    try {
      const { v, cikan, sayi } = kur({ hiz: 100 });
      for (const ad of ['a', 'b', 'c']) {
        await v.yaz('sanal', etiket(ad, 1));
        await vi.advanceTimersByTimeAsync(10);
      }
      expect([cikan, await sayi()]).toEqual([['a'], [2, 1]]);
      await vi.advanceTimersByTimeAsync(80);
      expect([cikan, await sayi()]).toEqual([['a', 'b'], [1, 1]]);
      // Basılmakta olan etiket silinmez, yeniden başlayınca da ikinci kez çıkmaz
      await v.yaz('sanal', JA);
      await v.yaz('sanal', etiket('d', 2));
      await vi.advanceTimersByTimeAsync(100);
      expect(cikan).toEqual(['a', 'b', 'd']);
      v.stop();
      v.start();
      await v.yaz('sanal', etiket('e', 1));
      await vi.advanceTimersByTimeAsync(300);
      expect(cikan).toEqual(['a', 'b', 'd', 'd', 'e']);
      v.stop();
    } finally {
      vi.useRealTimers();
    }
  });

  it('dosyaya kâğıda çıkan yazılır; .kagit ruloda kalan etikettir', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'sanal-zebra-'));
    const dosya = join(dir, 'etiket.bin');
    const { v, cikan } = kur({ dosya });
    writeFileSync(`${dosya}.kagit`, '2');
    await v.yaz('sanal', etiket('a', 3));
    await v.yaz('sanal', etiket('b', 1));
    expect(cikan).toEqual(['a', 'a']);
    expect(readFileSync(dosya, 'utf8')).toBe(etiket('a', 3).toString());
    expect(readFileSync(`${dosya}.kagit`, 'utf8')).toBe('0');
    expect(await v.durum('sanal')).toMatchObject({ kagitYok: true });
    rmSync(`${dosya}.kagit`);
    await vi.waitFor(() => expect(cikan).toEqual(['a', 'a', 'a', 'b']));
    expect(readFileSync(dosya, 'utf8')).toBe(etiket('a', 3).toString() + etiket('b', 1).toString());
    v.stop();
    rmSync(dir, { recursive: true, force: true });
  });
});

describe('sanal yazıcı', () => {
  const VERI = new Uint8Array([1, 2]);

  it('kapalıyken yazıcı yok; açılınca bir yazıcı, yazılan kabul edilir', async () => {
    const v = new SanalYazici();
    expect(v.cihazlar()).toEqual([]);
    await expect(v.yaz('sanal', VERI)).rejects.toMatchObject({ kod: 'kapali' });
    const olaylar: number[] = [];
    v.on('cihaz', (l: UsbYazici[]) => olaylar.push(l.length));
    expect(v.start().asama).toBe('hazir');
    expect(v.cihazlar()).toEqual([SANAL_YAZICI]);
    expect(kimlikCoz(SANAL_YAZICI.id1284)).toEqual({ uretici: SANAL_YAZICI.uretici, model: SANAL_YAZICI.model, komutlar: ['TSPL'] });
    await v.yaz('sanal', VERI);
    await expect(v.yaz('baska', VERI)).rejects.toMatchObject({ kod: 'cihaz_yok' });
    v.stop();
    expect(olaylar).toEqual([1, 0]);
  });

  it('kâğıt bitince bekler, gelince biter; iptal ve kablo çıkması yarım bırakır', async () => {
    const v = new SanalYazici();
    v.start();
    v.kagit(false);
    expect(await v.durum('sanal')).toMatchObject({ kagitYok: true, hata: true });
    const bekliyor = vi.fn();
    const p = v.yaz('sanal', VERI, bekliyor);
    expect(bekliyor).toHaveBeenCalledTimes(1);
    await expect(v.yaz('sanal', VERI)).rejects.toMatchObject({ kod: 'mesgul' });
    v.kagit(true);
    await p;
    v.kagit(false);
    const birakilan = v.yaz('sanal', VERI);
    await v.iptal('sanal');
    await expect(birakilan).rejects.toMatchObject({ kod: 'iptal', yarim: true });
    const kopan = v.yaz('sanal', VERI);
    v.takili(false);
    await expect(kopan).rejects.toMatchObject({ kod: 'yazilamadi', yarim: true });
    expect(v.cihazlar()).toEqual([]);
  });

  it('gelen baytları dosyanın sonuna ekler; bırakılan yazım eklenmez', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'sanal-yazici-'));
    const dosya = join(dir, 'etiket.bin');
    const v = new SanalYazici({ dosya });
    v.start();
    await v.yaz('sanal', VERI);
    v.kagit(false);
    const birakilan = v.yaz('sanal', new Uint8Array([9]));
    await v.iptal('sanal');
    await expect(birakilan).rejects.toBeInstanceOf(EtiketKopruError);
    v.kagit(true);
    await v.yaz('sanal', new Uint8Array([3]));
    expect([...readFileSync(dosya)]).toEqual([1, 2, 3]);
    rmSync(dir, { recursive: true, force: true });
  });

  it('başka yol: iptal süren yazıma dokunmaz, durum bilinmiyor (gerçek köprü gibi)', async () => {
    const v = new SanalYazici();
    v.start();
    v.kagit(false);
    const p = v.yaz('sanal', VERI);
    await v.iptal('baska');
    await expect(v.yaz('sanal', VERI)).rejects.toMatchObject({ kod: 'mesgul' });
    expect(await v.durum('baska')).toEqual({ kagitYok: null, hata: null, yanit: new Uint8Array() });
    v.kagit(true);
    await p;
  });

  it('kapak açıkken bekler ve durumu kâğıttan ayrılır; durum bildirmeyen yazıcı bilinmiyor', async () => {
    const v = new SanalYazici();
    v.start();
    v.kapak(true);
    expect(await v.durum('sanal')).toMatchObject({ kagitYok: false, hata: true });
    // Dilindeki soruya kapağı ayrı söyler
    expect(tsplDurumu((await v.durum('sanal', DURUM_SORUSU.tspl)).yanit)).toMatchObject({ kapakAcik: true, kagitYok: false });
    const bekliyor = vi.fn();
    const bitti = vi.fn();
    const p = v.yaz('sanal', VERI, bekliyor).then(bitti);
    v.kagit(false);
    v.kapak(false);
    await akit();
    expect(bekliyor).toHaveBeenCalledTimes(1);
    expect(bitti).not.toHaveBeenCalled();
    v.sessiz(true);
    expect(await v.durum('sanal')).toMatchObject({ kagitYok: null, hata: null });
    v.kagit(true);
    await p;
    v.sessiz(false);
    expect(await v.durum('sanal')).toMatchObject({ kagitYok: false, hata: false });
  });

  it('dosyaya yazılamazsa yazım yazilamadi koduyla düşer ve yazıcı meşgul kalmaz', async () => {
    const v = new SanalYazici({ dosya: join(tmpdir(), 'olmayan-klasor', 'yok', 'etiket.bin') });
    v.start();
    await expect(v.yaz('sanal', VERI)).rejects.toMatchObject({ kod: 'yazilamadi', yarim: true });
    v.kagit(false);
    const p = v.yaz('sanal', VERI);
    const sonuc = expect(p).rejects.toMatchObject({ kod: 'yazilamadi', yarim: true });
    expect(() => v.kagit(true)).not.toThrow();
    await sonuc;
    await expect(v.yaz('sanal', VERI)).rejects.toMatchObject({ kod: 'yazilamadi' });
  });
});
