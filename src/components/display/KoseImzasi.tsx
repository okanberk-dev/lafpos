import type { CSSProperties } from 'react';
import { AsilPosIsaret } from '@/components/AsilPosLogo';
import { cn } from '@/lib/cn';
import { ASILPOS_ADRES, ASILPOS_AD } from '@/lib/imza';

/**
 * Asil Pos'un kalıcı köşe imzası (sahibin isteği, 22 Ara 2026: "değişse de sağ alt köşede asilpos yazsın ve logo ile
 * asilpos com yazsın"): noktalı A, "Asil Pos" ve adres, kabın sağ alt köşesinde. Müşteri ekranının her temasında ve her
 * durumunda ve sitesiz kasanın giriş ekranında aynı öğe. Koşulu, ayarı ve onu gizleyen bir parametresi yoktur
 * (tests/imza.test.ts). Zemin renginde opak bir köşe sekmesidir: karşılamada zeminden ayırt edilmez, fotoğrafın üstünde
 * yazının okunduğu küçük kâğıt köşe olur. Boyu ve şeridinin yüksekliği kaptan (`d-olcu`, src/styles/musteri-ekrani.css);
 * renkleri çağıranın `--d-*` belirteçleri
 */
export function KoseImzasi({ className, style }: { className?: string; style?: CSSProperties }) {
  return (
    <p data-asilpos-imza="" className={cn('d-olcu d-imza', className)} style={style}>
      <AsilPosIsaret className="d-imza-isaret" />
      <b>{ASILPOS_AD}</b> <span>{ASILPOS_ADRES}</span>
    </p>
  );
}
