import { create } from 'zustand';
import type { IadeNedeni } from '@shared/iade';

/**
 * Yarım değişim (mağaza; docs/kenya/iade-tasarim.md §8): getirilen ürünün fişi, seçilen satırlar ve neden, yeni ürünlerin
 * okutulduğu açık satışın kimliğiyle bu sekmede durur. Sunucuda hiçbir şey yazılmamıştır: iade ile yeni satış ancak "Değişimi
 * bitir"de birlikte yazılır. Kasiyer ekrandan ayrılırsa satış yarım kalan her satış gibi bulunur, taslak onunla geri gelir;
 * sekme kapanırsa yalnız seçim kaybolur
 */
export interface DegisimTaslagi {
  saleId: string;
  orderId: string;
  orderNo: number;
  /** Bugünün fişi: geri ödemenin kodu isteğe bağlı (kalem iadesindeki gibi) */
  bugun: boolean;
  returnLines: { itemId: string; qty: number; restock: boolean }[];
  reason: IadeNedeni;
  note: string | null;
  sureDisi: boolean;
  /** Sunucunun ön izlemesindeki iade tutarı (kuruş) */
  returnTotal: number;
  /** Yazma isteğinin kimliği: yanıtı kaybolan istek aynı kimlikle yinelenir */
  requestId: string;
}

const KEY = 'asilpos.degisim';
/** Sekmede en çok bu kadar yarım değişim durur, eskisi düşer */
const EN_COK = 10;

type Taslaklar = Record<string, DegisimTaslagi>;

const gecerli = (x: unknown): x is DegisimTaslagi => {
  const d = x as Partial<DegisimTaslagi> | null;
  return !!d && typeof d === 'object' && typeof d.saleId === 'string' && typeof d.orderId === 'string' && typeof d.requestId === 'string' && typeof d.returnTotal === 'number' && Array.isArray(d.returnLines) && d.returnLines.length > 0;
};

function oku(): Taslaklar {
  try {
    const ham = JSON.parse(globalThis.sessionStorage.getItem(KEY) ?? '{}') as Record<string, unknown>;
    return Object.fromEntries(Object.entries(ham).filter((e): e is [string, DegisimTaslagi] => gecerli(e[1]) && e[1].saleId === e[0]));
  } catch {
    return {};
  }
}

const useTaslaklar = create<{ taslaklar: Taslaklar }>(() => ({ taslaklar: oku() }));

function yaz(taslaklar: Taslaklar): void {
  useTaslaklar.setState({ taslaklar });
  try {
    globalThis.sessionStorage.setItem(KEY, JSON.stringify(taslaklar));
  } catch {
    /* saklanmaz: ekran açıkken bellekte durur */
  }
}

const oburleri = (saleId: string) => Object.entries(useTaslaklar.getState().taslaklar).filter(([id]) => id !== saleId);

export function degisimTaslaginiYaz(d: DegisimTaslagi): void {
  yaz(Object.fromEntries([...oburleri(d.saleId), [d.saleId, d] as const].slice(-EN_COK)));
}

/** Değişim bitti, vazgeçildi ya da satış iptal edildi */
export function degisimTaslaginiSil(saleId: string): void {
  if (degisimTaslagi(saleId)) yaz(Object.fromEntries(oburleri(saleId)));
}

export const degisimTaslagi = (saleId: string): DegisimTaslagi | null => useTaslaklar.getState().taslaklar[saleId] ?? null;

/** Satışın yarım değişimi; yoksa null */
export const useDegisimTaslagi = (saleId: string): DegisimTaslagi | null => useTaslaklar((s) => s.taslaklar[saleId] ?? null);
