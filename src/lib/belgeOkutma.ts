import type { QueryClient } from '@tanstack/react-query';
import { cevir, type Dil, etkinDil } from '@shared/dil';
import { STOK_OLAY_ADET_EN_COK, type StokBelgeOkutmalariDTO, type StokOkutmaDTO } from '@shared/stok-belgesi';
import { ApiError, errorMessage, get, post } from './api';
import type { Ceviri } from './dil';
import type { BekleyenOkutma, OkutmaSonucu } from './okutma-kuyrugu';
import { KOPMA_MS, type OkuyucuAyari } from './okuyucu/algilayici';

/**
 * Kasadan okutma penceresinin (src/pages/admin/BelgeOkutma.tsx) istekleri ve adet kutusunun kuralları. Okutmanın kendisi
 * kimliğiyle src/lib/okutma-kuyrugu.ts'ten gider.
 *
 * `networkMode: 'always'`: istek internete değil kasanın kendi sunucusuna gider (internet yokken okutma orada bekler).
 * React Query'nin varsayılanı, bilgisayarın ağı düşünce isteği tarayıcıda bekletir: okutma ekranda görünmez, kasiyer
 * yeniden okutur, ağ dönünce hepsi birden giderdi. Sunucuya gerçekten ulaşılamazsa istek hemen hata verir.
 *
 * Belge isteğin değişkenidir, çizimin kapanışından okunmaz: yanıt beklerken pencere başka belgeye geçse de geri alma ve
 * listenin yenilenmesi ilk belgede kalır
 */
const AG = { networkMode: 'always' } as const;

/** Panelin bildirimiyle ve giden kutusunun her gönderimiyle (`sync` konusu) yenilenir */
const anahtar = (belge: number | null) => ['sync', 'stok-okutma', belge] as const;

/** Belgeye bu kasadan okutulanlar */
export const okutmaSorgusu = (belge: number | null) => ({
  ...AG,
  queryKey: anahtar(belge),
  queryFn: () => get<StokBelgeOkutmalariDTO>(`/stock/belge/${belge}`),
  enabled: belge != null,
});

/** Belgenin okutmaları yeniden okunur (okutma sayıldı) */
export const okutmalariYenile = (qc: QueryClient, belge: number) => void qc.invalidateQueries({ queryKey: anahtar(belge) });

/** "Sayılmadı" diye duran okutmanın nedeni, okuyanın dilinde (okutma başka dilde bir ekranda reddedilmiş olabilir) */
export function okutmaNedeni(o: BekleyenOkutma, dil: Dil = etkinDil()): string | null {
  if (o.durum !== 'sayilmadi') return null;
  if (o.panelYazmadi) return cevir(dil, 'stok.okutma.panelYazmadi');
  return o.ret ? errorMessage(new ApiError(o.ret.durum, o.ret.ileti, o.ret.kod, o.ret.veri), dil) : null;
}

/**
 * Kasanın yanıtladığı okutmanın bildirimi. Hızlı sayılan okutma listede görünür, söylenmez; geç yanıtlanan söylenir, çünkü
 * ekranda "doğrulanmadı" ya da "sayılmadı" diye durmuştu. O arada geri alınmış okutmaya "sayıldı" denmez
 */
export function okutmaBildirimi(t: Ceviri, s: OkutmaSonucu): { tur: 'ok' | 'warn' | 'err'; metin: string } | null {
  if ('sayilmadi' in s) return { tur: 'err', metin: okutmaNedeni(s.okutma) ?? t('stok.okutma.sayilmadi') };
  if (!s.gecikti || s.sayildi.geriAlindi) return null;
  const ad = s.sayildi.ad ?? s.okutma.kod;
  // Panel gönderimin bazı okutmalarını yazmadı, hangileri olduğunu söylemedi
  if (s.sayildi.durum === 'denetle') return { tur: 'warn', metin: t('stok.okutma.denetlenecek', { ad, belge: s.okutma.belge.belge }) };
  return { tur: 'ok', metin: t('stok.okutma.sayildi', { ad, sayi: s.okutma.adet }) };
}

export const geriAlIstegi = (qc: QueryClient, onError: (e: unknown) => void) => ({
  ...AG,
  mutationFn: ({ belge, ...g }: { belge: number; olay: string }) => post<StokOkutmaDTO>(`/stock/belge/${belge}/geri-al`, g),
  // Hatada da: yanıtı kaybolan geri alma yazılmış olabilir (sunucu ikincisini reddeder), satır gerçek halini gösterir
  onSettled: (_: unknown, __: unknown, g: { belge: number }) => okutmalariYenile(qc, g.belge),
  onError,
});

/** Adet kutusunun en çok hanesi */
export const ADET_HANE = String(STOK_OLAY_ADET_EN_COK).length;

/**
 * Odak adet kutusundayken okuyucunun ayarı: adet en çok 4 hanedir, KOPMA_MS'lik duraklama olmadan gelen 5 karakter adet
 * olamaz, okutmadır (PIN kutusunun `PIN_AYARI`'ndaki gibi hız değil uzunluk ayırır)
 */
export const ADET_AYARI: Readonly<Partial<OkuyucuAyari>> = { enAzUzunluk: ADET_HANE + 1, sessizEnAz: ADET_HANE + 1, aralikUstMs: KOPMA_MS };

/** Adet kutusuna yazılan: yalnız rakam, en çok 4 hane; `tasti`: daha uzun rakam yazıldı (yavaş okuyucunun barkodu olabilir) */
export function adetYazimi(metin: string): { adet: string; tasti: boolean } {
  const rakam = metin.replace(/[^0-9]/g, '');
  return { adet: rakam.slice(0, ADET_HANE), tasti: rakam.length > ADET_HANE };
}
