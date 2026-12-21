import { useLayoutEffect, useSyncExternalStore } from 'react';
import { t } from '@shared/dil';
import { REMOTE } from './remote';

/**
 * Açılış ekranı (DESIGN.md §3 "Açılış ekranı"): index.html'deki `#acilis`, React'in kabının (#root) üstünde sabit duran
 * tek marka ekranı. Durağan HTML ve satır içi biçemle JS gelmeden çizilir; satır içi betik temasını seçer, 8 sn'de
 * "Bağlantı yavaş, bekleniyor", 20 sn'de "Yeniden dene" gösterir, betik ya da biçem dosyası yüklenemezse hatayı yazar.
 *
 * Bu modül React tarafı: açılışın aşamasını yazar (durum satırı ve ilerleme çizgisi gerçek aşamaya bağlı) ve ekranı
 * kaldırır. Açılışı bekleten her bileşen (`useAcilisTut`: oturum, açılış verisi, Uzaktan kurulumu, ilk ekranın parçası
 * ve verisi) takılıyken ekran kalır; sonuncusu kalkınca bir kare sonra ekran söner (altında uygulama hazır ve
 * dokunulabilir, zorla bekletme yok). Ekran bir kez kalkar, geri gelmez: sonraki beklemeler kendi göstergesini çizer.
 */

export type AcilisAsamasi = 'kurulum' | 'demo' | 'oturum' | 'veri' | 'ekran';

/**
 * Durum satırı: o an ne yapıldığı (açılış verisi Uzaktan'da kafenin özetidir). Aşamalar ekranın dilinde (sözlükten;
 * dil açılışta, ilk aşamadan önce kurulur: main.tsx `initDil`); Uzaktan'ın aşamaları da (S-08 2. dilim: seçili mağazanın
 * dili, Türkçede bugünkü "Kafeye bağlanılıyor", "Kafenin son durumu alınıyor")
 */
export function asamaMetni(a: AcilisAsamasi, uzaktan = REMOTE): string {
  switch (a) {
    case 'kurulum':
      return t('uzaktan.acilis.kurulum');
    case 'demo':
      return t('acilis.asama.demo');
    case 'oturum':
      return t('acilis.asama.oturum');
    case 'veri':
      return uzaktan ? t('uzaktan.acilis.veri') : t('acilis.asama.veri');
    case 'ekran':
      return t('acilis.asama.ekran');
  }
}

/** İlerleme çizgisinin aşamadaki doluluğu (durağan sayfada "Uygulama yükleniyor" 0,3; bitince 1). Geri gitmez */
export const ASAMA_ORANI: Record<AcilisAsamasi, number> = { kurulum: 0.45, demo: 0.45, oturum: 0.55, veri: 0.7, ekran: 0.88 };

/** "Bağlantı yavaş, bekleniyor" ve "Yeniden dene" (index.html'in betiği ve React'teki açılış ekranı aynı süreler) */
export const YAVAS_MS = 8000;
export const YENIDEN_DENE_MS = 20_000;

const ekran = (): HTMLElement | null => (typeof document === 'undefined' ? null : document.getElementById('acilis'));

let acik = !!ekran();
let tutan = 0;
let plan = false;
const dinleyenler = new Set<() => void>();

/** index.html'in açılış ekranı hâlâ duruyor mu (kalkınca bir daha açılmaz) */
export function acilisAcik(): boolean {
  return acik;
}

/** Durum satırını ve ilerleme çizgisini aşamaya getirir; ekran kalkmışsa ya da hata gösteriyorsa bir şey yapmaz */
export function acilisAsama(a: AcilisAsamasi) {
  const e = ekran();
  if (!acik || !e || e.dataset.durum !== 'yukleniyor') return;
  e.dataset.asama = a;
  const simdi = Number(e.style.getPropertyValue('--acilis-oran')) || 0;
  e.style.setProperty('--acilis-oran', String(Math.max(simdi, ASAMA_ORANI[a])));
  const satir = e.querySelector('.acilis-asama');
  const metin = asamaMetni(a);
  if (satir && satir.textContent !== metin) satir.textContent = metin;
}

/** Uygulamanın biçemi (index.html'de bekletmeden yüklenir, vite.config.ts) yerinde mi: yoksa ekran kalkmaz */
function bicemHazir(): boolean {
  try {
    return getComputedStyle(document.documentElement).getPropertyValue('--k-canvas').trim() !== '';
  } catch {
    return true;
  }
}

function hareketAzaltildi(): boolean {
  try {
    return matchMedia('(prefers-reduced-motion: reduce)').matches;
  } catch {
    return false;
  }
}

/**
 * Ekranı kaldırır: çizgi dolar, ekran 220 ms'de söner (hareket azaltmada hemen kalkar), sönerken altındaki uygulamaya
 * dokunulabilir. Betiğin ya da biçemin yüklenemediğini söyleyen hata ekranı kalır (yeniden yüklemeden düzelmez)
 */
export function acilisKapat() {
  if (!acik) return;
  const e = ekran();
  if (e?.dataset.durum === 'hata') return;
  if (!bicemHazir()) {
    setTimeout(() => tutan === 0 && acilisKapat(), 50);
    return;
  }
  acik = false;
  for (const f of dinleyenler) f();
  if (!e) return;
  e.style.setProperty('--acilis-oran', '1');
  e.dataset.durum = 'bitti';
  let silindi = false;
  const sil = () => {
    if (silindi) return;
    silindi = true;
    e.remove();
  };
  if (hareketAzaltildi()) return sil();
  e.addEventListener('transitionend', (ev) => ev.target === e && ev.propertyName === 'opacity' && sil());
  setTimeout(sil, 600);
}

/**
 * Bekleyen kalmadıysa ekranı kaldırır: bir kare sonra bakılır, aynı anda biten ve başlayan bekleme (yönlendirme,
 * tembel yüklenen ekran) arada ekranı indirmesin
 */
export function kapatmayiPlanla() {
  if (!acik || plan) return;
  plan = true;
  const bak = () => {
    plan = false;
    if (tutan === 0) acilisKapat();
  };
  if (typeof requestAnimationFrame === 'function' && document.visibilityState === 'visible') requestAnimationFrame(() => setTimeout(bak, 0));
  else setTimeout(bak, 16);
}

/** Açılış ekranını tutar; dönen işlev bırakır (bir kez) */
export function acilisTut(): () => void {
  tutan++;
  let birakildi = false;
  return () => {
    if (birakildi) return;
    birakildi = true;
    tutan--;
    kapatmayiPlanla();
  };
}

function abone(f: () => void) {
  dinleyenler.add(f);
  return () => {
    dinleyenler.delete(f);
  };
}

export function useAcilisAcik(): boolean {
  return useSyncExternalStore(abone, acilisAcik, () => false);
}

/**
 * Açılış ekranı açıksa bileşen takılı kaldıkça onu tutar ve aşamasını yazar; tutuyorsa true döner (bileşen o zaman
 * kendisi bir şey çizmez). Ekran çoktan kalktıysa false: bileşen kendi göstergesini çizer
 */
export function useAcilisTut(asama?: AcilisAsamasi): boolean {
  const tutuyor = useAcilisAcik();
  useLayoutEffect(() => (acilisAcik() ? acilisTut() : undefined), []);
  useLayoutEffect(() => {
    if (asama) acilisAsama(asama);
  }, [asama]);
  return tutuyor;
}
