import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { beforeEach, describe, expect, it } from 'vitest';
import { keepDayCloseDraftFor, markDayCloseResume, resetDayCloseDraft, takeDayCloseResume, useDayCloseDraft } from '../src/lib/dayCloseDraft';
import { endSession } from '../src/lib/sessionEnd';

/**
 * Gün sonu penceresinin taslağı (adım, sayım, slip tutarları, devir, alıcı, "Şimdi sayamıyorum", not ve dönüşte pencerenin yeniden
 * açılması): pencereden bir açık adisyona gidip dönen kişide kaldığı yerden sürer, ama başka kişiye geçmez. İnceleme
 * (29 Kasım 2026): A sayımı yarıda bırakıp çıkınca B'nin gün sonu penceresi A'nın sayımı ve notuyla açılıyor, B saymadan
 * günü kapatabiliyordu; A listeden adisyon açtıysa B Kasa'ya girince pencere kendiliğinden açılıyordu.
 */
const fill = () => {
  useDayCloseDraft.setState({
    count: { countedCash: 123_450, banknotes: { '20000': 6 }, methodCounts: { kart: 50_000 }, touched: true },
    counted: true,
    note: 'A’nın notu',
    // Gün sonu akışı (üç adım): adım, sayılan, devir ve teslimin alıcısı da taslakta
    step: 3,
    totalText: '1234,50',
    keepText: '200',
    handoverText: '',
    lastEdited: 'keep',
    recipient: { kind: 'bank' },
  });
  markDayCloseResume();
};
const empty = () => {
  const d = useDayCloseDraft.getState();
  return (
    d.count.countedCash === 0 &&
    !Object.keys(d.count.banknotes).length &&
    !Object.keys(d.count.methodCounts).length &&
    d.note === '' &&
    d.counted &&
    d.resumeAt == null &&
    d.step === 0 &&
    d.totalText === '' &&
    d.keepText == null &&
    d.recipient == null
  );
};

beforeEach(() => resetDayCloseDraft());

describe('Gün sonu taslağı', () => {
  it('aynı kişi adisyona gidip dönünce taslak durur ve pencere bir kez yeniden açılır', () => {
    keepDayCloseDraftFor('gun-1', 'kisi-a');
    fill();
    keepDayCloseDraftFor('gun-1', 'kisi-a');
    expect(useDayCloseDraft.getState()).toMatchObject({ note: 'A’nın notu', count: { countedCash: 123_450, methodCounts: { kart: 50_000 } }, step: 3, totalText: '1234,50', keepText: '200', recipient: { kind: 'bank' } });
    expect(takeDayCloseResume()).toBe(true);
    expect(takeDayCloseResume()).toBe(false);
  });

  it('oturum kapanınca (çıkış, kilit, 401) sayım, slip, not ve dönüş işareti silinir', () => {
    keepDayCloseDraftFor('gun-1', 'kisi-a');
    fill();
    endSession();
    expect(empty()).toBe(true);
    expect(takeDayCloseResume()).toBe(false);
  });

  it('kişi değişince (çıkışsız geçiş) önceki kişinin taslağı kullanılmaz', () => {
    keepDayCloseDraftFor('gun-1', 'kisi-a');
    fill();
    keepDayCloseDraftFor('gun-1', 'kisi-b');
    expect(empty()).toBe(true);
    expect(takeDayCloseResume()).toBe(false);
    expect(useDayCloseDraft.getState()).toMatchObject({ dayId: 'gun-1', userId: 'kisi-b' });
  });

  it('gün değişince (başka cihazda kapandı, yeni gün) taslak boşalır', () => {
    keepDayCloseDraftFor('gun-1', 'kisi-a');
    fill();
    keepDayCloseDraftFor('gun-2', 'kisi-a');
    expect(empty()).toBe(true);
  });

  it('Kasa ekranı taslağı açık güne ve oturumdaki kişiye bağlar', () => {
    const page = readFileSync(join(__dirname, '../src/pages/cash/CashPage.tsx'), 'utf8');
    expect(page).toMatch(/useAuth\(\(s\) => s\.me\?\.id \?\? null\)/);
    expect(page).toMatch(/keepDayCloseDraftFor\(draftDayId, meId\)/);
  });
});
