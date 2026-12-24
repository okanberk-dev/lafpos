import { ArrowLeft } from 'lucide-react';
import { type MouseEvent, useRef } from 'react';
import { Link, useNavigate } from 'react-router';
import { buttonClass } from '@/components/ui/Button';
import { useT } from '@/lib/dil';
import { oncekiEkranVar } from '@/lib/nav';

/**
 * Geldiği satışa dönüş: geçmişi geri sarar. İade'ye (ve Etiket bas'a) satıştan geçildiği için önceki kayıt o satıştır; satışın ikinci bir kaydı
 * oluşsaydı Geri ilk basışta bir şey yapmaz, satış ödendikten sonra da kapanan satışı açardı (orada okuyucu dinlemez). Önceki
 * kayıt yoksa ekranın yerine satışın adresi geçer. İki yolda da tarayıcının Geri'si bitmiş işi açmaz
 */
export function SatisaDon({ donus, ana }: { donus: string; ana?: boolean }) {
  const t = useT();
  const navigate = useNavigate();
  const donuyor = useRef(false);
  const geriSar = (e: MouseEvent) => {
    if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || !oncekiEkranVar(window.history.state)) return;
    e.preventDefault();
    // Çift dokunuş satıştan bir ekran daha geri gitmesin
    if (donuyor.current) return;
    donuyor.current = true;
    navigate(-1);
  };
  return (
    <Link to={donus} replace onClick={geriSar} className={buttonClass(ana ? 'primary' : 'secondary')}>
      <ArrowLeft aria-hidden="true" className="size-4" />
      {t('iade.satisaDon')}
    </Link>
  );
}
