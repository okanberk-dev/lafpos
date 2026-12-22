import { MutationObserver, onlineManager, QueryClient, QueryObserver } from '@tanstack/react-query';
import { afterEach, describe, expect, it } from 'vitest';
import { sorguAyarlari } from '../src/lib/sorguAyarlari';

/**
 * Uygulamanın ortak istek ayarı (src/lib/sorguAyarlari.ts): kasada istek kasanın kendi sunucusuna gider, bilgisayarın ağı
 * düşse de satış beklemez; AsilPOS Uzaktan'da istek internete gider, ağ gelene kadar bekler
 */
const bekle = () => new Promise((r) => setTimeout(r, 20));
let qc: QueryClient;

function kur(uzaktan: boolean) {
  qc = new QueryClient({ defaultOptions: sorguAyarlari(uzaktan) });
  qc.mount();
  const giden: string[] = [];
  const yazma = new MutationObserver(qc, { mutationFn: async (x: string) => void giden.push(`yaz ${x}`) });
  const sorgu = new QueryObserver(qc, { queryKey: ['acik'], queryFn: async () => (giden.push('oku'), giden.length), staleTime: 0 });
  return { giden, yazma, sorgu };
}

afterEach(() => {
  onlineManager.setOnline(true);
  qc.unmount();
  qc.clear();
});

describe('ortak istek ayarı', () => {
  it('kasa: tarayıcı çevrimdışıyken yazma ve okuma hemen gider, ağ dönünce yazma yinelenmez', async () => {
    const { giden, yazma, sorgu } = kur(false);
    onlineManager.setOnline(false);
    void yazma.mutate('satış');
    const birak = sorgu.subscribe(() => undefined);
    await bekle();
    expect([...giden].sort()).toEqual(['oku', 'yaz satış']);
    expect(yazma.getCurrentResult().isPaused).toBe(false);
    onlineManager.setOnline(true);
    await bekle();
    // Ağ dönünce ekran bugünkü gibi tazelenir; yazma bir kez gitti
    expect([...giden].sort()).toEqual(['oku', 'oku', 'yaz satış']);
    birak();
  });

  it('Uzaktan: tarayıcı çevrimdışıyken bekler, ağ dönünce bir kez gider', async () => {
    const { giden, yazma, sorgu } = kur(true);
    onlineManager.setOnline(false);
    void yazma.mutate('komut');
    const birak = sorgu.subscribe(() => undefined);
    await bekle();
    expect(giden).toEqual([]);
    expect(yazma.getCurrentResult().isPaused).toBe(true);
    onlineManager.setOnline(true);
    await bekle();
    expect([...giden].sort()).toEqual(['oku', 'yaz komut']);
    birak();
  });

  it('öbür ayarlar değişmedi', () => {
    for (const uzaktan of [false, true]) {
      const a = sorguAyarlari(uzaktan);
      expect(a.queries).toMatchObject({ retry: 1, refetchOnWindowFocus: true, refetchOnReconnect: true, staleTime: 15_000 });
      expect(a.mutations).toMatchObject({ retry: 0 });
    }
  });
});
