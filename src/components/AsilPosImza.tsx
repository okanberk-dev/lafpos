import { cn } from '@/lib/cn';
import { ASILPOS_IMZA } from '@/lib/imza';
import { AsilPosIsaret } from './AsilPosLogo';

/**
 * Asil Pos imzası, yazının içinde: küçük işaret (nokta matrisli "A"; noktalar yazının renginde, çizgisi marka turuncusu;
 * AsilPosLogo ile tek kaynak) ve yanında "Asil Pos · asilpos.com". Çağrı ekranında saatin altında küçük ve soluk durur;
 * rengi ve boyu çağıran verir (`className`). Müşteri ekranının köşe imzası ayrı bileşendir (display/KoseImzasi). Dokunulmaz,
 * kalıcıdır (src/lib/imza.ts)
 */
export function AsilPosImza({ className }: { className?: string }) {
  return (
    <span className={cn('pointer-events-none inline-flex items-center gap-[0.45em] whitespace-nowrap font-medium tracking-wide', className)}>
      {/* Küçük boyda noktalar bir tık iri: imza 12-14 px yazının yanında okunur */}
      <AsilPosIsaret r={1.9} className="size-[1.2em]" />
      {ASILPOS_IMZA}
    </span>
  );
}
