import { type ReactNode, useEffect, useId, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { cn } from '@/lib/cn';
import { useDilDegeri } from '@/lib/dil';
import { terimTanimi, type TerimAdi } from '@shared/terimler';
import { balonKonumu, kaydirmaSonrasiAcikMi, terimAcikMi, type TerimOlay } from './terim-core';

/**
 * Terim açıklaması (TERİM-1): ekrandaki teknik sözcük kesik alt çizgiyle yazılır; bilgisayarda üzerine gelince, dokunmatikte
 * dokununca, klavyeyle odaklanınca kısa açıklaması (shared/terimler.ts, tek kaynak) açılır. Esc, başka yere dokunmak,
 * kaydırmak ya da pencereyi boyutlandırmak kapatır. Balon sayfaya (portal) çizilir, kartın ya da tablonun kaydırma kabı onu
 * kesmez; açık bir pencerenin (`role="dialog"`) içindeyse o pencereye çizilir. Üstte yer yoksa alta açılır, ekran kenarından
 * taşmaz. Açık ve koyu temada aynı belirteçlerle okunur.
 *
 * Erişilebilirlik: gerçek bir `<button>`dır (klavyeyle odaklanır, Enter ve Boşluk aç/kapar, `aria-expanded`); açıkken
 * `aria-describedby` balona (`role="tooltip"`) bağlanır, klavyeyle odaklanınca balon kendiliğinden açıldığı için ekran
 * okuyucu açıklamayı okur. Açıklama sayfaya yalnız açıkken yazılır: kapalıyken sayfa metnini ve etiket adlarını
 * kirletmez. Dokunmatikte görünmez bir halka dokunma alanını 44 px'e çıkarır; cümlenin içindeki sözcük WCAG 2.5.8'in
 * "satır içi" istisnasındadır (e2e tarayıcısı bu yüzden `data-tap-ok` ile geçer), tek başına duran terim için
 * `blok` verilir: 44 px yüksekliğinde gerçek hedef olur. Sözlükte olmayan kimlik açıklamasız düz metin çizilir (tip denetimi
 * yazım hatasını zaten yakalar).
 *
 * Kullanım: `<Terim ad="geçiş dönemi">geçiş dönemi</Terim>`; çocuk verilmezse sözlükteki yazılış görünür. Ad ve açıklama
 * ekranın dilindedir. Etiketin, düğmenin ya da bağlantının içine konmaz (iç içe etkileşimli öğe olur): onların adı sade yazılır.
 */
export function Terim({ ad, children, className, blok }: { ad: TerimAdi; children?: ReactNode; className?: string; blok?: boolean }) {
  const tanim = terimTanimi(ad, useDilDegeri());
  const ref = useRef<HTMLButtonElement>(null);
  const pointer = useRef('');
  const id = useId();
  const [pos, setPos] = useState<{ x: number; y: number; below: boolean; host: HTMLElement } | null>(null);
  const open = pos !== null;

  const show = () => {
    const el = ref.current;
    if (!el) return;
    // Satır sonunda bölünen terimde ilk parça: balon sözcüğün göründüğü yere açılır
    const r = el.getClientRects()[0] ?? el.getBoundingClientRect();
    const host = el.closest<HTMLElement>('[role="dialog"]') ?? document.body;
    setPos({ ...balonKonumu(r, window.innerWidth), host });
  };
  const gec = (olay: TerimOlay) => (terimAcikMi(open, olay) ? show() : setPos(null));

  // Açıkken Esc, kaydırma, yeniden boyutlandırma ve dışarı dokunma kapatır (sabit konumlu balon yerinde asılı kalmasın;
  // dokunmatikte düğme odak almayabilir, bu yüzden odak kaybına güvenilmez)
  useEffect(() => {
    if (!open) return;
    const kapat = (olay: TerimOlay) => {
      if (!terimAcikMi(true, olay)) setPos(null);
    };
    // Kaydırma balonu yalnız sözcük görünümden çıkınca kapatır; görünür kalıyorsa balon sözcüğü izler. Klavyeyle ekran dışındaki
    // terime Tab ile gelince tarayıcının odak kaydırması da bir scroll olayıdır: balon o anda kapanmasın (klavye ve ekran okuyucu)
    const onScroll = () => {
      const el = ref.current;
      if (!el) return;
      const r = el.getClientRects()[0] ?? el.getBoundingClientRect();
      if (kaydirmaSonrasiAcikMi(r, window.innerHeight)) setPos((p) => (p ? { ...p, ...balonKonumu(r, window.innerWidth) } : p));
      else kapat({ tur: 'kaydirma' });
    };
    const onResize = () => kapat({ tur: 'boyutlandirma' });
    // Yakalama aşamasında ve olay durdurularak: balonu kapatan Esc, içinde durulan pencereyi (Modal, window dinleyicisi)
    // kapatmaz; yazılan sayım kaybolmaz. Balon kapalıyken dinleyici yok, Esc pencereye normal ulaşır.
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      e.stopPropagation();
      kapat({ tur: 'tus', tus: e.key });
    };
    const onDown = (e: PointerEvent) => {
      if (!ref.current?.contains(e.target as Node)) kapat({ tur: 'disari-dokunma' });
    };
    window.addEventListener('scroll', onScroll, { capture: true, passive: true });
    window.addEventListener('resize', onResize);
    document.addEventListener('keydown', onKey, true);
    document.addEventListener('pointerdown', onDown, true);
    return () => {
      window.removeEventListener('scroll', onScroll, { capture: true });
      window.removeEventListener('resize', onResize);
      document.removeEventListener('keydown', onKey, true);
      document.removeEventListener('pointerdown', onDown, true);
    };
  }, [open]);

  if (!tanim) return <>{children ?? ad}</>;

  return (
    <>
      <button
        ref={ref}
        type="button"
        aria-describedby={open ? id : undefined}
        aria-expanded={open}
        data-terim={ad}
        data-tap-ok={blok ? undefined : ''}
        onPointerEnter={(e) => gec({ tur: 'giris', pointer: e.pointerType })}
        onPointerLeave={(e) => gec({ tur: 'cikis', pointer: e.pointerType })}
        onFocus={(e) => gec({ tur: 'odak', gorunurOdak: e.currentTarget.matches(':focus-visible') })}
        onBlur={() => gec({ tur: 'odak-kaybi' })}
        onPointerDown={(e) => {
          pointer.current = e.pointerType;
        }}
        onClick={(e) => {
          e.stopPropagation();
          e.preventDefault();
          // Klavyeyle Enter ve Boşluk da tıklama üretir (pointerdown olmadan): tür boş, açma/kapama olur
          gec(pointer.current ? { tur: 'tikla', pointer: pointer.current } : { tur: 'tus', tus: 'Enter' });
          pointer.current = '';
        }}
        className={cn(
          // Kesik alt çizgi; çevreleyen yazının boyutunu, rengini ve kalınlığını aynen alır
          'relative cursor-help rounded-sm border-0 bg-transparent p-0 text-left align-baseline font-[inherit] text-[length:inherit] leading-[inherit] text-inherit underline decoration-dashed decoration-1 underline-offset-[3px] decoration-[var(--muted)] outline-none hover:decoration-[var(--ink-2)] focus-visible:ring-2 focus-visible:ring-primary',
          blok
            ? 'inline-flex min-h-11 items-center'
            : // Dokunmatikte görünmez halka 44 px'lik dokunma alanı verir (cümlenin akışını bozmaz)
              "pointer-coarse:after:absolute pointer-coarse:after:-inset-x-1 pointer-coarse:after:top-1/2 pointer-coarse:after:h-11 pointer-coarse:after:-translate-y-1/2 pointer-coarse:after:content-['']",
          className,
        )}
      >
        {children ?? tanim.ad}
      </button>
      {pos
        ? createPortal(
            <span
              id={id}
              role="tooltip"
              data-terim-balon={ad}
              style={{ left: pos.x, top: pos.y }}
              className={cn(
                'animate-fade pointer-events-none fixed z-[80] w-64 max-w-[80vw] -translate-x-1/2 rounded-xl bg-ink px-3 py-2 text-left text-xs font-normal normal-case leading-relaxed tracking-normal whitespace-normal text-bg shadow-[0_12px_40px_rgba(0,0,0,0.18)]',
                !pos.below && '-translate-y-full',
              )}
            >
              {tanim.aciklama}
            </span>,
            pos.host,
          )
        : null}
    </>
  );
}
