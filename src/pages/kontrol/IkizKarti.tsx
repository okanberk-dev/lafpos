import { useState } from 'react';
import type { IkizOzeti, IkizSatirDurumu } from '@shared/menu-ikiz';
import { fmtDateTime } from '@shared/time';
import { Button } from '@/components/ui/Button';
import { confirmDialog } from '@/components/ui/Confirm';
import { Badge, Card } from '@/components/ui/misc';
import { errorMessage } from '@/lib/api';
import { cn } from '@/lib/cn';
import { toast } from '@/lib/toast';
import { NEDEN, NOT, SATIR, type SekmeProps } from './ortak';

const DURUM_ETIKET: Record<IkizSatirDurumu, string> = { uygulanir: 'Uygulanır', 'fiyat-farki': 'Fiyat ya da KDV farkı', belirsiz: 'Elle bakılmalı', zaten: 'Zaten tamam' };
const DURUM_TON: Record<IkizSatirDurumu, 'info' | 'warning' | 'danger' | 'neutral'> = { uygulanir: 'info', 'fiyat-farki': 'warning', belirsiz: 'danger', zaten: 'neutral' };

/**
 * Yerel ikizler (MARINA-İKİZ, `menu.ikiz`): kasada elle açılmış ürünle aynı adlı siteli kopyanın listesi ve üç düğme.
 * "Kuru çalıştır" hiçbir şeyi değiştirmez, listeyi buraya getirir; "Uygula" yalnız gün kapalıyken yedekten sonra yerel
 * kopyayı gizler, siteli kopyayı gösterir (fiyatı farklı olanlara dokunmaz, Büyük boyu olmayanın Büyük boyu kapalı kalır);
 * "Geri al" hepsini döndürür. Sonuçlar Geçmiş'te
 */
export function IkizKarti({ ikiz, nedenler, gonder }: { ikiz: IkizOzeti; nedenler: { dene: string | null; uygula: string | null; geri: string | null }; gonder: SekmeProps['gonder'] }) {
  const [bekle, setBekle] = useState<'dene' | 'uygula' | 'geri' | null>(null);
  const [tumu, setTumu] = useState(false);
  const plan = ikiz.plan;

  const gonderIstek = async (islem: 'dene' | 'uygula' | 'geri') => {
    if (bekle || nedenler[islem]) return;
    if (islem !== 'dene') {
      // Uygulamanın görünen sonuçları: ad değişen, Büyük boyu kapanan ve dikkat isteyen satırlar (listede görünenlerden)
      const uyg = plan?.satirlar.filter((s) => s.durum === 'uygulanir') ?? [];
      const adDegisen = uyg.filter((s) => s.ikiz && s.ikiz !== s.yerel).length;
      const lKapanan = uyg.filter((s) => s.lKapanir).length;
      const dikkat = uyg.filter((s) => s.uyari).length;
      const ayrinti = [
        adDegisen ? `${adDegisen} üründe ekranda ve fişte görünen ad siteli kopyanın adı olur (ör. büyük harfli ad küçük harfli olur)` : '',
        lKapanan ? `${lKapanan} üründe Büyük boy bu şubede kapanır (bugün tek boy satıldığı gibi)` : '',
        dikkat ? `${dikkat} satırda “Dikkat” notu var (sipariş fişinin düştüğü yer, kategori ya da paket platformu eşlemesi değişir)` : '',
        plan?.kesilen ? `Listenin ${plan.kesilen} satırı burada gösterilemedi; kasadaki tam liste uygulanır` : '',
      ].filter(Boolean);
      const ok = await confirmDialog(
        islem === 'uygula'
          ? {
              title: 'Yerel ikizler uygulansın mı',
              body: `Kasa önce yedek alır. Listede “Uygulanır” yazan ${plan?.sayilar.uygulanir ?? 0} satırda yerel kopya gizlenir, siteli kopya görünür; fiyat ve KDV aynı kalır.${ayrinti.length ? ` ${ayrinti.join('. ')}.` : ''} Kasada gün açıldıysa ya da liste bu ekrandakinden farklıysa uygulanmaz, nedeni Geçmiş’te yazar. Geri dönmek için “Geri al”; kasayı önceki bir sürüme döndürmeden önce de “Geri al”`,
              confirmLabel: 'Uygula',
              tone: 'primary',
            }
          : {
              title: 'Yerel ikizler geri alınsın mı',
              body: 'Kasa önce yedek alır; gizlenen ve gösterilen ürünler ile kapatılan Büyük boylar önceki hâline döner.',
              confirmLabel: 'Geri al',
              tone: 'danger',
            },
      );
      if (!ok) return;
    }
    setBekle(islem);
    try {
      // Uygulamada görülen listenin parmak izi: kasa son kuru çalıştırmasıyla karşılaştırır, tutmazsa uygulamaz
      await gonder({ tur: 'menu.ikiz', veri: islem === 'uygula' && plan ? { islem, iz: plan.iz } : { islem } });
    } catch (e) {
      toast.err(errorMessage(e));
    } finally {
      setBekle(null);
    }
  };

  const satirlar = plan ? (tumu ? plan.satirlar : plan.satirlar.slice(0, 12)) : [];
  const durum = ikiz.uygulama
    ? `Uygulandı ${fmtDateTime(ikiz.uygulama.at)} (${ikiz.uygulama.kim}): ${ikiz.uygulama.urun} ürün değişti${ikiz.uygulama.lKapali ? `, ${ikiz.uygulama.lKapali} üründe Büyük boy kapalı` : ''}`
    : ikiz.aday
      ? `${ikiz.aday} yerel ürünün siteli kopyası var: kasa yerel kopyayı satıyor, panelin ve sitenin fiyatı ona gelmiyor`
      : 'Yerel ikiz kalmadı';
  const neden = nedenler.dene ?? nedenler.uygula;

  return (
    <Card
      title="Yerel ikizler"
      subtitle={durum}
      actions={
        <div className="flex flex-wrap gap-2">
          <Button variant="secondary" disabled={!!nedenler.dene || bekle !== null} title={nedenler.dene ?? undefined} loading={bekle === 'dene'} onClick={() => void gonderIstek('dene')}>
            Kuru çalıştır
          </Button>
          <Button variant="primary" disabled={!!nedenler.uygula || bekle !== null} title={nedenler.uygula ?? undefined} loading={bekle === 'uygula'} onClick={() => void gonderIstek('uygula')}>
            Uygula
          </Button>
          {ikiz.uygulama && (
            <Button variant="ghost" disabled={!!nedenler.geri || bekle !== null} title={nedenler.geri ?? undefined} loading={bekle === 'geri'} onClick={() => void gonderIstek('geri')}>
              Geri al
            </Button>
          )}
        </div>
      }
    >
      {neden && <p className={cn('border-b border-[var(--admin-divider)] px-5 py-2.5', NEDEN)}>{neden}</p>}
      {plan && (
        <>
          <p className={cn('border-b border-[var(--admin-divider)] px-5 py-2.5', NOT)}>
            Kuru çalıştırma {fmtDateTime(plan.at)}: {plan.sayilar.uygulanir} uygulanır · {plan.sayilar.fiyatFarki} fiyat farkı · {plan.sayilar.belirsiz} elle bakılmalı · {plan.sayilar.zaten} zaten tamam
          </p>
          <ul>
            {satirlar.map((s) => (
              <li key={`${s.tur}-${s.yerelId}`} className={SATIR}>
                <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                  <span className="min-w-0 font-medium text-[var(--admin-text)]">
                    {s.yerel}
                    {s.ikiz ? ` → ${s.ikiz}` : ''}
                  </span>
                  <Badge tone={DURUM_TON[s.durum]}>{DURUM_ETIKET[s.durum]}</Badge>
                  <span className="text-[13px] text-muted">
                    {s.yerelFiyat}
                    {s.ikizFiyat ? ` · siteli ${s.ikizFiyat}` : ''}
                  </span>
                </div>
                <p className={cn('mt-0.5', NOT)}>{s.not}</p>
                {s.uyari && <p className={cn('mt-0.5', NEDEN)}>Dikkat: {s.uyari}</p>}
              </li>
            ))}
          </ul>
          {plan.satirlar.length > 12 && (
            <div className="px-5 py-2">
              <Button size="sm" variant="ghost" onClick={() => setTumu((v) => !v)}>
                {tumu ? 'Kısalt' : `Tümünü göster (${plan.satirlar.length}${plan.kesilen ? ` + ${plan.kesilen} gösterilemeyen` : ''})`}
              </Button>
            </div>
          )}
        </>
      )}
      {ikiz.geri && !ikiz.uygulama && <p className={cn('border-t border-[var(--admin-divider)] px-5 py-2.5', NOT)}>Son geri alma {fmtDateTime(ikiz.geri.at)} ({ikiz.geri.kim})</p>}
      <p className={cn('px-5 py-3', NOT)}>
        “Kuru çalıştır” hiçbir şeyi değiştirmez: liste buraya gelir. “Uygula” yalnız gün kapalıyken ve yedekten sonra; fiyatı ya da KDV’si farklı ürüne dokunmaz (önce Asil yönetim panelinde bu şubenin fiyatı kasadaki fiyata eşitlenir), Büyük boyu olmayan ürünün Büyük boyu bu şubede kapalı kalır. Kasa önceki bir sürüme döndürülecekse önce “Geri al”: eski sürüm kapalı Büyük boyu bilmez, siteden yeniden açar.
      </p>
    </Card>
  );
}
