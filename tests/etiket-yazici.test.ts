import { describe, expect, it } from 'vitest';
import { ETIKET_MODELLERI, etiketModeli, etiketYazicisiSinifi, kimlikCoz, windowsKimligiTutar } from '@shared/etiket-yazici';

/** Etiket yazıcısını tanıma (saf): model tablosu, IEEE 1284 kimliği ve dil seçimi (shared/etiket-yazici.ts) */

describe('IEEE 1284 kimliği', () => {
  it('kısa ve uzun alan adları; boşluk, harf boyu ve sıra fark etmez', () => {
    const beklenen = { uretici: 'Xprinter', model: 'XP-420B', komutlar: ['XPP', 'XL'] };
    expect(kimlikCoz('MFG:Xprinter;CMD:XPP,XL;MDL:XP-420B;CLS:PRINTER;')).toEqual(beklenen);
    expect(kimlikCoz(' manufacturer : Xprinter ; MODEL: XP-420B ;Command  Set: XPP , XL ')).toEqual(beklenen);
  });

  it('baştaki uzunluk baytları, sondaki boş bayt ve değerdeki iki nokta', () => {
    expect(kimlikCoz('\x00\x4dMFG:TSC;MDL:TE200;CMD:TSPL;\0')).toEqual({ uretici: 'TSC', model: 'TE200', komutlar: ['TSPL'] });
    expect(kimlikCoz('MFG:A;MDL:B:C;')).toEqual({ uretici: 'A', model: 'B:C', komutlar: [] });
  });

  it('komut listesi boş ya da hiç yoksa boş liste; üretici ve model yoksa kimlik yok', () => {
    expect(kimlikCoz('MFG:Xprinter;CMD:;MDL:XP-420B;')?.komutlar).toEqual([]);
    expect(kimlikCoz('MDL:XP-420B')).toEqual({ uretici: null, model: 'XP-420B', komutlar: [] });
    for (const x of [null, undefined, '', 'bozuk', 'CMD:TSPL;', 'MFG:;MDL: ;']) expect(kimlikCoz(x), String(x)).toBeNull();
  });
});

describe('model tablosu', () => {
  it('her satırın örneği kendi satırına düşer', () => {
    for (const m of ETIKET_MODELLERI) expect(etiketModeli(m.ornek)?.ornek, m.ornek).toBe(m.ornek);
  });

  it('fiş yazıcıları etiket yazıcısı sayılmaz', () => {
    for (const ad of ['POS-80C', 'POS-58', 'XP-80 Thermal', 'XP-80C', 'XP-58IIH', 'XP-Q80', 'XP-N160II', 'XP-C260K', 'XP-T80A', 'XP-Q200', 'EPSON TM-T20III Receipt', 'EPSON TM-T88V Receipt5', 'BIXOLON SRP-350III', 'BIXOLON SRP-275III', 'Star TSP100 Cutter (TSP143)', 'Citizen CT-S310II', 'RONGTA RP326', 'RP80 Printer', 'HPRT TP805', 'Gprinter GP-80160', 'GP-C80250I Series', 'GP-U80300I', 'GP-H80300', 'GP-5890XIII', 'SRP-275', 'SRP-382'])
      expect(etiketModeli(ad)?.tur, ad).toBe('fis');
  });

  it('tabloda olmayan yazıcı: karar yok', () => {
    for (const ad of ['HP LaserJet Pro M404', 'Canon Ofis', 'KASA', 'Generic / Text Only', 'Microsoft Print to PDF', 'Sewoo SLK-T21EB', 'Gprinter GP-H430F', 'GP-H420F', 'SRP-780', '80mm Series Printer', '', null, undefined]) expect(etiketModeli(ad), String(ad)).toBeNull();
  });

  it('etiket yazıcılarının Windows adları; alt çizgi boşluk yerine geçer', () => {
    for (const ad of ['XP-420B', 'XP-460B (Copy 1)', 'Xprinter_XP-470B', 'XP-D463B', 'XP-DT426B', 'XP-D4601B', 'Xprinter XP-T4601B', 'XP-H500B', 'XP-DT108B LABEL', 'XP-TT437B', 'TSC TE210', 'TSC TDP-225', 'TSC TTP-247', 'ZDesigner GK420d', 'ZDesigner ZD420-203dpi ZPL', 'ZDesigner LP 2824 Plus (ZPL)', 'RONGTA RP421', 'HPRT HT300']) expect(etiketModeli(ad)?.tur, ad).toBe('etiket');
    for (const ad of ['XP-H500E', 'XP-TT434B', 'ZDesigner ZD420-300dpi ZPL', 'ZDesigner GX430t', 'TSC TE310', 'Brother QL-1110NWB', 'ZDesigner TLP 2844', 'SRP-770III', 'BIXOLON SRP-770II', 'BIXOLON SRP-E770III', 'DYMO LabelWriter 450 Turbo']) expect(etiketModeli(ad)?.tur, ad).toBe('desteklenmiyor');
    for (const ad of ['XP-365B', 'XP-235B', 'XP-P323B', 'EPSON TM-L90']) expect(etiketModeli(ad)?.tur, ad).toBe('iki_kipli');
  });
});

describe('sınıf ve dil', () => {
  const SINIF = { etiket: 'kesin', iki_kipli: 'iki_kipli', fis: 'fis', desteklenmiyor: 'desteklenmiyor' } as const;

  it('her satır, her komut listesiyle: sınıfı yalnız tablo söyler, komut listesi dili', () => {
    for (const m of ETIKET_MODELLERI) {
      for (const cmd of ['TSPL', 'ZPL', 'XPP,XL', '']) {
        const r = etiketYazicisiSinifi({ kimlik: kimlikCoz(`MFG:${m.ornek.split(' ')[0]};MDL:${m.ornek.split(' ').slice(1).join(' ')};CMD:${cmd};`) });
        expect(r.sinif, `${m.ornek} ${cmd}`).toBe(SINIF[m.tur]);
        const basar = m.tur === 'etiket' || m.tur === 'iki_kipli';
        expect(r.dil, `${m.ornek} ${cmd}`).toBe(!basar ? null : cmd === 'TSPL' || cmd === 'ZPL' ? cmd : (m.dil ?? null));
        expect(r.neden, m.ornek).toBe(m.neden);
      }
    }
  });

  it('bilinmeyen model etiket dili konuşsa da kesin değil', () => {
    expect(etiketYazicisiSinifi({ kimlik: kimlikCoz('MFG:Printer;MDL:Label Printer;CMD:TSPL;') })).toEqual({ sinif: 'bilinmiyor', dil: 'TSPL' });
    expect(etiketYazicisiSinifi({ kimlik: kimlikCoz('MFG:Printer;MDL:Label Printer;CMD:XPP,XL;') })).toEqual({ sinif: 'bilinmiyor', dil: null });
    expect(etiketYazicisiSinifi({})).toEqual({ sinif: 'bilinmiyor', dil: null });
  });

  it('kimlikte tanınmayan model sürücüsünden, sonra kuyruğunun adından; kimlik tanınıyorsa ad önemsiz', () => {
    const bilinmeyen = kimlikCoz('MFG:Printer;MDL:USB;CMD:;');
    expect(etiketYazicisiSinifi({ kimlik: bilinmeyen, surucu: 'Xprinter XP-420B' }).sinif).toBe('kesin');
    expect(etiketYazicisiSinifi({ kimlik: bilinmeyen, surucu: 'Generic / Text Only', kuyruklar: ['Kasa', 'XP-80C'] }).sinif).toBe('fis');
    expect(etiketYazicisiSinifi({ kimlik: kimlikCoz('MFG:Xprinter;MDL:XP-80C;'), kuyruklar: ['XP-420B'] }).sinif).toBe('fis');
  });

  it('birden çok dil: modelin dili listedeyse o; ZPL II ve TSPL2 de aynı dil', () => {
    const y = (cmd: string) => etiketYazicisiSinifi({ kimlik: kimlikCoz(`MFG:Zebra;MDL:ZD220;CMD:${cmd};`) }).dil;
    expect([y('TSPL,ZPL'), y('EPL,ZPL II'), y('TSPL2'), y('EPL')]).toEqual(['ZPL', 'ZPL', 'TSPL', 'ZPL']);
  });
});

describe('Windows kimliği', () => {
  const xp = { uretici: 'Xprinter', model: 'XP-420B' };
  it('sondaki dört karakter sağlamadır, öncesi üretici ve model', () => {
    expect(windowsKimligiTutar('USBPRINT\\XprinterXP-420B4F2A', xp)).toBe(true);
    expect(windowsKimligiTutar('xprinterxp-420b0000', xp)).toBe(true);
    expect(windowsKimligiTutar('USBPRINT\\XprinterXP-460B4F2A', xp)).toBe(false);
    // Kısaltılmamış adın başı yetmez
    expect(windowsKimligiTutar('USBPRINT\\XprinterXP-44F2A', xp)).toBe(false);
    expect(windowsKimligiTutar('4F2A', xp)).toBe(false);
  });
  it('uzun ad 20 karakterde kesilir, boşluk alt çizgidir', () => {
    const zebra = { uretici: 'Zebra Technologies', model: 'ZTC ZD220-203dpi ZPL' };
    expect(windowsKimligiTutar('USBPRINT\\Zebra_TechnologiesZT1A2B', zebra)).toBe(true);
    expect(windowsKimligiTutar('USBPRINT\\Zebra_Techno1A2B', zebra)).toBe(false);
  });
});
