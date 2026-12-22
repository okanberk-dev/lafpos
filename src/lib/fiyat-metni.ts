import { cevir, type Dil } from '@shared/dil';
import type { FiyatYaniti, KontrolMenuKapali, KontrolMenuPaneli } from '@shared/panel-fiyat';
import { ApiError, errorMessage, hataCevirisi } from '@/lib/api';
import { etiketMetni } from '@/lib/uzaktan-metni';

/**
 * Uzaktan › Menü'de panel fiyatının metinleri ekranın dilinde (K4). Bulut ve panel Türkçe yazar; İngilizcesi yanıtın
 * kodundan (`hata.<kod>.fiyat`) ya da panelin sabit cümlesinden bulunur. Türkçe ekranda metin aynen döner
 */
const NEDENLER = ['kontrol.fiyatNedeni.secenek', 'kontrol.fiyatNedeni.kasayaUlasmaz', 'kontrol.fiyatNedeni.satirsiz', 'kontrol.fiyatNedeni.anaSube', 'kontrol.fiyatNedeni.iptalYok', 'kontrol.fiyatNedeni.yabanciPara'] as const;

/** Kalemin değiştirilememe ya da zamanlanamama nedeni (panelin `can` ve `zamanli` cümleleri) */
export const kalemNedeni = (neden: string, dil: Dil) => etiketMetni(neden, NEDENLER, dil);

/** Panel yolunun kapalı olma nedeni (`menu.neden`) */
export function kapaliNedeni(m: KontrolMenuKapali, dil: Dil): string {
  const bilinen = kalemNedeni(m.neden, dil);
  return bilinen !== m.neden ? bilinen : (hataCevirisi(m.kod, m.durum, { kural: m.kural }, dil) ?? m.neden);
}

const sabitlenenler = (v: unknown) => (Array.isArray(v) ? v.map((x: { ad?: unknown }) => x?.ad).filter((ad): ad is string => typeof ad === 'string' && !!ad) : []);
/** Bugünkü fiyatında tutulan şubeler; Türkçede panelin iletisi zaten söyler */
const sabitEki = (v: unknown, dil: Dil) => {
  const adlar = sabitlenenler(v);
  return adlar.length ? `.${cevir(dil, 'kontrol.fp.sabitKaldi', { subeler: adlar.join(', ') }).replace(/\.$/, '')}` : '';
};

/** Fiyat yazımının ya da bekleyen fiyat iptalinin hatası; yarım yazım ve sabitlenen şubeler İngilizcede de söylenir */
export function fiyatHatasi(e: unknown, dil: Dil): string {
  if (dil === 'tr' || !(e instanceof ApiError)) return errorMessage(e, dil);
  if (e.data.kismi) return cevir(dil, 'kontrol.fp.kismi') + sabitEki(e.data.sabitlenen, dil);
  const bilinen = kalemNedeni(e.message, dil);
  return (bilinen !== e.message ? bilinen : errorMessage(e, dil)) + sabitEki(e.data.sabitlenen, dil);
}

/** İleti yazımın yapılmış olabileceğini zaten söylüyor mu (panelin zaman aşımı) */
export const yazilmisOlabilirDedi = (e: unknown) => e instanceof ApiError && (e.data.kural === 'fiyatZaman' || /yazılmış olabilir/.test(e.message));

/** Başarılı yazımın iletisi; Türkçede panelin cümlesi */
export const yazimMesaji = (r: Pick<FiyatYaniti, 'mesaj' | 'degisti'>, dil: Dil) => (dil === 'tr' ? r.mesaj : cevir(dil, r.degisti ? 'kontrol.fp.yazildi' : 'kontrol.fp.zatenBu'));

/** "Yarın 05:00 (4 Ara)": panelin etiketi; İngilizcede aynı an "Tomorrow 05:00 (4 Dec)" */
export function yarinEtiketi(m: Pick<KontrolMenuPaneli, 'yarin0500' | 'yarin0500Etiket'>, dil: Dil): string {
  if (dil === 'tr') return m.yarin0500Etiket;
  const an = Date.parse(m.yarin0500);
  const gun = Number.isFinite(an) ? ` (${new Date(an).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'Europe/Istanbul' })})` : '';
  return cevir(dil, /^Bugün/.test(m.yarin0500Etiket) ? 'kontrol.fp.bugun0500' : 'kontrol.toplu.yarin') + gun;
}
