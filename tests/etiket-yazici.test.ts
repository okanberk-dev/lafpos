import { describe, expect, it } from 'vitest';
import { NOKTA_203, NOKTA_300 } from '@shared/etiket';
import { ETIKET_MODELLERI, etiketModeli, etiketYazicisiSinifi, kafaEni, kimlikCoz, windowsKimligiTutar } from '@shared/etiket-yazici';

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
    for (const ad of ['XP-H500E', 'XP-TT434B', 'ZDesigner ZT410-600dpi ZPL', 'ZDesigner 110Xi4 600 dpi', 'TSC TE310', 'Brother QL-1110NWB', 'ZDesigner TLP 2844', 'SRP-770III', 'BIXOLON SRP-770II', 'BIXOLON SRP-E770III', 'DYMO LabelWriter 450 Turbo']) expect(etiketModeli(ad)?.tur, ad).toBe('desteklenmiyor');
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
    expect(etiketYazicisiSinifi({ kimlik: kimlikCoz('MFG:Printer;MDL:Label Printer;CMD:TSPL;') })).toEqual({ sinif: 'bilinmiyor', dil: 'TSPL', nokta: 203, enCok: null });
    expect(etiketYazicisiSinifi({ kimlik: kimlikCoz('MFG:Printer;MDL:Label Printer;CMD:XPP,XL;') })).toEqual({ sinif: 'bilinmiyor', dil: null, nokta: null, enCok: null });
    expect(etiketYazicisiSinifi({})).toEqual({ sinif: 'bilinmiyor', dil: null, nokta: null, enCok: null });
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

describe('Zebra', () => {
  const y = (o: Parameters<typeof etiketYazicisiSinifi>[0]) => etiketYazicisiSinifi(o);
  const ad = (kuyruk: string) => y({ kuyruklar: [kuyruk] });

  it('fiş yazıcıları: kuyruğu, sürücüsü ya da çıplak adıyla', () => {
    for (const x of ['Zebra KR203', 'ZDesigner KR403', 'KR203', 'Zebra TTP 2030', 'Zebra TTP-7030', 'Zebra TTP 8200', 'Zebra MZ320', 'Zebra RW 420', 'Zebra ZQ110', 'ZDesigner ZQ220']) expect(ad(x).sinif, x).toBe('fis');
  });

  it('ZPL bilmeyenler: LP ve TLP (Z ya da Plus değilse), kart ve başka dilli yazıcılar', () => {
    for (const x of ['ZDesigner LP 2844', 'ZDesigner TLP 2844', 'ZDesigner LP 2824', 'Zebra TLP3842', 'Zebra QL320', 'Zebra ZSB-DP14', 'Zebra ZC300', 'Zebra ZXP Series 3', 'Zebra P110i', 'Zebra P330m']) expect(ad(x), x).toMatchObject({ sinif: 'desteklenmiyor', neden: 'dil', dil: null });
    for (const x of ['ZDesigner LP 2844-Z', 'ZDesigner TLP 2844-Z', 'ZDesigner LP 2824 Plus (ZPL)', 'ZDesigner TLP 2824 Plus', 'Zebra LP2844Z']) expect(ad(x), x).toMatchObject({ sinif: 'kesin', dil: 'ZPL', nokta: 203 });
  });

  it('300 dpi modeller tanınır, 600 dpi basılamaz', () => {
    for (const x of ['ZDesigner ZD421-300dpi ZPL', 'ZTC ZD421-300dpi ZPL', 'ZDesigner GX430t', 'Zebra GK430t', 'ZDesigner TLP 3844-Z', 'ZTC ZT230-300dpi ZPL', 'ZDesigner ZM400 300 dpi (ZPL)']) expect(ad(x), x).toMatchObject({ sinif: 'kesin', dil: 'ZPL', nokta: 300 });
    for (const x of ['ZDesigner ZT410-600dpi ZPL', 'ZTC ZT411-600dpi ZPL', 'ZDesigner 110Xi4 600 dpi']) expect(ad(x), x).toMatchObject({ sinif: 'desteklenmiyor', neden: 'cozunurluk', dil: null });
  });

  it('TSPL yazıcısının 300 dpi modelleri basılamaz; tanınanı hep 203 dpi', () => {
    for (const x of ['TSC TE300', 'TSC TTP-345', 'XP-TT434B']) expect(ad(x), x).toMatchObject({ sinif: 'desteklenmiyor', neden: 'cozunurluk' });
    expect(y({ kuyruklar: ['XP-420B'], yanit: { dpm: 12 } })).toMatchObject({ sinif: 'kesin', dil: 'TSPL', nokta: 203 });
  });

  it('cep yazıcıları sorulur', () => {
    for (const x of ['Zebra QLn320', 'Zebra iMZ320', 'Zebra ZQ320', 'Zebra ZQ520', 'Zebra ZQ630 Plus']) expect(ad(x), x).toMatchObject({ sinif: 'iki_kipli', dil: 'ZPL', nokta: 203 });
  });

  it('kalan her model etiket yazıcısı, tanınmayan yenisi de; GK420d (EPL) de ZPL konuşur', () => {
    for (const x of ['ZDesigner ZD411-203dpi ZPL', 'ZDesigner ZD888-203dpi ZPL', 'ZDesigner GC420d (EPL)', 'ZDesigner GK420d (EPL)', 'ZDesigner GX420t', 'ZDesigner GT800 (ZPL)', 'ZDesigner ZT111-203dpi ZPL', 'ZDesigner ZM400 200 dpi (ZPL)', 'ZDesigner S4M-200dpi ZPL', 'ZDesigner 105SLPlus-203dpi ZPL', 'ZDesigner 110XiIII 200 dpi', 'Zebra ZE511', 'Zebra Yeni Model', 'ZTC ZD230-203dpi ZPL', 'GK420d', 'ZT230', 'GT800 (Kopya 1)']) expect(ad(x), x).toMatchObject({ sinif: 'kesin', dil: 'ZPL' });
  });

  it('Zebra sözü olmadan yalnız modeli yazan adlar aynı sınıfa düşer', () => {
    for (const x of ['TLP 2642', 'TLP 3742', 'LP 2443', 'LP2844', 'ZSB-DP12', 'ZC300', 'ZXP Series 7', 'P330i', 'P110m']) expect(ad(x), x).toMatchObject({ sinif: 'desteklenmiyor', neden: 'dil' });
    for (const x of ['TTP 2030', 'TTP-2110', 'TTP 7030', 'TTP 8200', 'RW 420', 'MZ 320', 'MZ220']) expect(ad(x).sinif, x).toBe('fis');
    expect(ad('TLP 2844-Z')).toMatchObject({ sinif: 'kesin', dil: 'ZPL' });
  });

  it('başka üreticinin benzer adı Zebra sayılmaz', () => {
    // TSC'nin dört hanelileri, UTAX ve Kyocera'nın lazerleri, Riso'nun baskı makinesi
    expect(ad('TTP-2410MT')).toMatchObject({ sinif: 'kesin', dil: 'TSPL' });
    for (const x of ['TTP-2610MT', 'LP 3130', 'LP 4022', 'MZ 770', 'RW 1000', 'P3300DN']) expect(etiketModeli(x), x).toBeNull();
    expect(ad('TSC TTP-247')).toMatchObject({ sinif: 'kesin', dil: 'TSPL' });
    expect(ad('Brother QL-800')).toMatchObject({ sinif: 'desteklenmiyor', neden: 'dil' });
    for (const x of ['Ornek ZD421', 'Ornek 300 dpi', 'Kasa KR203 yedek', 'Ornek P110i']) expect(etiketModeli(x), x).toBeNull();
  });

  it('üretici adı modelin yerine geçmez: modeli söyleyen öteki ad kazanır', () => {
    const kimlik = kimlikCoz('MFG:Zebra Technologies;MDL:ZTC USB;');
    expect(y({ kimlik, surucu: 'ZDesigner KR403' }).sinif).toBe('fis');
    expect(y({ kimlik, surucu: 'ZDesigner ZD421-300dpi ZPL' })).toMatchObject({ sinif: 'kesin', nokta: 300 });
    expect(y({ kimlik }).sinif).toBe('kesin');
  });

  it('çözünürlük addan, söylemiyorsa bilinmiyor; yazıcının yanıtı adından önce gelir', () => {
    const [bilinen, bilinmeyen] = ['ZDesigner ZD421-203dpi ZPL', 'ZDesigner ZD421'];
    expect([ad(bilinen).nokta, ad(bilinmeyen).nokta, ad('ZDesigner GK420d').nokta, ad('ZDesigner GT820').nokta, ad('ZDesigner ZT230').nokta]).toEqual([203, null, 203, 203, null]);
    expect(y({ kuyruklar: [bilinmeyen], yanit: { model: 'ZD421-203dpi', dpm: 8 } })).toMatchObject({ sinif: 'kesin', nokta: 203 });
    for (const [dpm, nokta] of [[6, 152], [24, 600]] as const) expect(y({ kuyruklar: [bilinen], yanit: { model: 'ZD421', dpm } }), String(dpm)).toMatchObject({ sinif: 'desteklenmiyor', neden: 'cozunurluk', dil: null, nokta });
    expect(y({ kuyruklar: [bilinen], yanit: { model: 'ZD421-300dpi', dpm: 12 } })).toMatchObject({ sinif: 'kesin', dil: 'ZPL', nokta: 300 });
    // Windows'ta 300 dpi sürücüsüyle kurulmuş 203 dpi yazıcı
    expect(y({ kuyruklar: ['ZDesigner ZD421-300dpi ZPL'], yanit: { model: 'ZD421-203dpi', dpm: 8 } })).toMatchObject({ sinif: 'kesin', dil: 'ZPL', nokta: 203 });
  });

  it('kafası dar modeller: addan ya da yazıcının yanıtından', () => {
    for (const x of ['ZDesigner ZD410-203dpi ZPL', 'ZDesigner ZD411-203dpi ZPL', 'ZTC ZD611R-203dpi ZPL', 'ZDesigner LP 2824 Plus (ZPL)']) expect(ad(x).enCok, x).toBe(56);
    for (const x of ['Zebra QLn220', 'Zebra iMZ220', 'Zebra ZQ310', 'Zebra ZQ610']) expect(ad(x).enCok, x).toBe(48);
    for (const x of ['Zebra QLn320', 'Zebra iMZ320', 'Zebra ZQ320', 'Zebra ZQ510', 'Zebra ZQ511', 'Zebra ZQ620']) expect(ad(x).enCok, x).toBe(72);
    for (const x of ['ZDesigner ZD421-203dpi ZPL', 'Zebra ZQ520', 'Zebra ZQ630', 'ZDesigner GK420d', 'XP-420B', 'Kasa']) expect(ad(x).enCok, x).toBeNull();
    expect(y({ kuyruklar: ['Zebra'], yanit: { model: 'ZD611-203dpi', dpm: 8 } }).enCok).toBe(56);
    expect(y({ kuyruklar: ['ZDesigner ZD411'], yanit: { model: 'ZD421-203dpi', dpm: 8 } }).enCok).toBeNull();
    // 56 mm'lik kafa 300 dpi'da 54 mm basar
    expect([kafaEni(56, NOKTA_203), kafaEni(56, NOKTA_300), kafaEni(48, NOKTA_300), kafaEni(null, NOKTA_300)]).toEqual([56, 54, 48, null]);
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
