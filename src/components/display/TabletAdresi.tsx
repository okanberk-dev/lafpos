import { QrCode } from '@/components/QrCode';
import { useTabletKoku } from '@/lib/ag-adresi';
import { appUrl } from '@/lib/demo';
import { parcala, useT } from '@/lib/dil';
import { musteriEkraniYolu } from '@/lib/display';

/**
 * Müşteri ekranının tablette açılacak adresi: cümlenin içinde koyu ve kırılabilir, altında karekodu. Kasa bilgisayarında
 * `localhost` yazmaz (tablette hiç açılmazdı; lib/ag-adresi.ts). "Kasa" ekranı adressiz (varsayılan), "Kasa 2" adıyla;
 * demoda /demo öneki korunur. Kasa ağda görünmüyorsa adres yerine nedeni yazar
 */
export function TabletAdresi({ metin, code }: { metin: 'siparis.ekranAdres' | 'perakende.musteriEkraniAdres'; code: string }) {
  const t = useT();
  const koku = useTabletKoku();
  if (koku === undefined) return null;
  if (koku === null) return <p className="text-pretty text-xs text-muted">{t('musteriEkrani.agYok')}</p>;
  const adres = new URL(appUrl(code && code !== 'kasa' ? musteriEkraniYolu(code) : '/musteri-ekrani'), koku).href;
  return (
    <div className="space-y-3">
      <p className="text-pretty text-xs text-muted">{parcala(t(metin), { adres: <span className="break-all font-medium text-ink-2">{adres}</span> })}</p>
      <QrCode value={adres} label={t('ag.karekod', { adres })} className="mx-auto size-32" />
    </div>
  );
}
