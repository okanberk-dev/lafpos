import { PackageCheck, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { type DenemeBitir, type DenemeOnizlemesi, type DenemeSayilari, type KontrolPaneli, SUBE_ADI_EN_COK, subeAdiTutar } from '@shared/kontrol';
import { Button } from '@/components/ui/Button';
import { Field, Input, Toggle } from '@/components/ui/Field';
import { Card, Notice } from '@/components/ui/misc';
import { errorMessage, hataCevirisi } from '@/lib/api';
import { cn } from '@/lib/cn';
import { useDilDegeri } from '@/lib/dil';
import { sayi, tarihSaat } from '@/lib/rapor-bicim';
import { sunucuMetni } from '@/lib/sunucu-metni';
import { toast } from '@/lib/toast';
import { NEDEN, NOT, type SekmeProps, useYonetimT } from './ortak';

/**
 * Mağazanın denemesini uzaktan bitirme (`deneme.bitir`; yardimci.ts `denemeNedeni`: yalnız sahipte ve kasa bildiriyorsa).
 * "Sayıları getir" hiçbir şeyi silmez: kasa bitirmeyi dener, geri alır, sayıları özetine koyar. Bitirme görülen sayıların
 * izi ve yazılan şube adıyla gider; kasa yeniden hesaplar, sayı değiştiyse hiçbir şey silmez. Stoğu da silen yol burada
 * yoktur. İşaret ve yazılan ad önizlemenin izine bağlıdır: yeni sayılar gelince ikisi de düşer
 */
export function DenemeKarti({ panel, deneme, nedenler, genel, gonder }: { panel: KontrolPaneli; deneme?: DenemeOnizlemesi; nedenler: { getir: string | null; bitir: string | null }; genel: string | null; gonder: SekmeProps['gonder'] }) {
  const t = useYonetimT();
  const dil = useDilDegeri();
  const [bekle, setBekle] = useState<DenemeBitir['islem'] | null>(null);
  const [giris, setGiris] = useState({ iz: '', gordum: false, ad: '' });
  const s = deneme?.sayilar;
  const { gordum, ad } = s && giris.iz === s.iz ? giris : { gordum: false, ad: '' };
  const yaz = (v: Partial<{ gordum: boolean; ad: string }>) => s && setGiris({ iz: s.iz, gordum, ad, ...v });
  const engel = deneme?.engel;
  const son = panel.gecmis.find((k) => k.tur === 'deneme.bitir');
  const ret = !engel && son?.durum === 'reddedildi' ? son.mesaj : null;
  const hazir = !!s && !nedenler.bitir;
  const tamam = hazir && (!s.gorulmeli || gordum) && subeAdiTutar(ad, deneme?.sube);

  const iste = async (veri: DenemeBitir) => {
    if (bekle) return;
    setBekle(veri.islem);
    try {
      await gonder({ tur: 'deneme.bitir', veri });
      setGiris({ iz: '', gordum: false, ad: '' });
    } catch (e) {
      toast.err(errorMessage(e));
    } finally {
      setBekle(null);
    }
  };

  return (
    <Card
      title={t('denemeUzak.baslik')}
      subtitle={t('denemeUzak.alt')}
      actions={
        <Button variant={s ? 'secondary' : 'primary'} disabled={!!nedenler.getir || !!bekle} loading={bekle === 'onizle'} onClick={() => void iste({ islem: 'onizle' })}>
          {t(s ? 'denemeUzak.yenile' : 'denemeUzak.getir')}
        </Button>
      }
    >
      <div className="grid gap-3 p-5">
        {nedenler.getir && !genel && <p className={NEDEN}>{nedenler.getir}</p>}
        {engel && (
          <Notice tone="warn" title={t('deneme.stoklu.simdiOlmaz')}>
            {hataCevirisi(engel.kod, 409, engel.anahtar ? { anahtar: engel.anahtar } : undefined, dil, engel.metin) ?? engel.metin}
          </Notice>
        )}
        {ret && (
          <Notice tone="warn" title={t('denemeUzak.sonRet')}>
            {sunucuMetni(dil, ret)}
          </Notice>
        )}
        {deneme && s && (
          <>
            <p className={cn('tabular', NOT)}>{t('denemeUzak.an', { an: tarihSaat(deneme.at, dil) })}</p>
            <Sayilar s={s} />
            {s.gorulmeli && <Toggle block checked={gordum} disabled={!hazir} onChange={(v) => yaz({ gordum: v })} label={t('deneme.stoklu.gordum')} hint={t('deneme.stoklu.gordumIpucu')} />}
            <form
              className="grid gap-3 border-t border-[var(--admin-divider)] pt-4"
              onSubmit={(e) => {
                e.preventDefault();
                if (tamam) void iste({ islem: 'bitir', iz: s.iz, ...(gordum ? { gordum: true } : {}), onay: ad.trim() });
              }}
            >
              <Field label={t('denemeUzak.onay', { sube: deneme.sube })} hint={t('denemeUzak.geriYok')}>
                <Input value={ad} disabled={!hazir} onChange={(e) => yaz({ ad: e.target.value })} maxLength={SUBE_ADI_EN_COK} autoCorrect="off" spellCheck={false} />
              </Field>
              <div className="flex flex-wrap items-center gap-3">
                <Button type="submit" variant="danger" icon={<Trash2 className="size-4" />} disabled={!tamam || !!bekle} loading={bekle === 'bitir'}>
                  {t('denemeUzak.bitir')}
                </Button>
                {nedenler.bitir && nedenler.bitir !== nedenler.getir && <p className={cn('min-w-0 flex-1 basis-40', NEDEN)}>{nedenler.bitir}</p>}
              </div>
            </form>
          </>
        )}
      </div>
      <p className={cn('border-t border-[var(--admin-divider)] px-5 py-3', NOT)}>{t('denemeUzak.not')}</p>
    </Card>
  );
}

/** Kasadaki "Denemeyi bitir" penceresinin sözleriyle: kalanlar, silinenler, adedi değişecek ürünler, kapanacak hesaplar */
function Sayilar({ s }: { s: DenemeSayilari }) {
  const t = useYonetimT();
  const dil = useDilDegeri();
  const n = (v: number) => sayi(v, dil);
  const { kalan, silinen, ek } = s;
  const silinecek = Object.values(silinen).some((v) => v > 0);
  const kalanSatir = s.toplam - s.liste.length;
  return (
    <>
      <Notice tone="success" icon={<PackageCheck />} title={t('deneme.stoklu.kalir')}>
        <p className="tabular">{t('deneme.stoklu.kalan', { sayim: n(kalan.sayim), malKabul: n(kalan.malKabul), cikis: n(kalan.cikis), transfer: n(kalan.transfer), urun: n(kalan.urun), adet: n(kalan.adet) })}</p>
        <p className="tabular mt-1">{t('deneme.stoklu.oteki', { musteri: n(kalan.musteri) })}</p>
        {ek.rezervasyon > 0 && <p className="tabular mt-1">{t('deneme.stoklu.rezervasyon', { sayi: n(ek.rezervasyon) })}</p>}
      </Notice>
      {silinecek ? (
        <Notice tone="danger" icon={<Trash2 />} title={t('deneme.stoklu.silinir')}>
          <p className="tabular">{t('deneme.stoklu.silinen', { adisyon: n(silinen.satis), odeme: n(silinen.odeme), iade: n(silinen.iade), gun: n(silinen.gun), hareket: n(silinen.kasaHareketi) })}</p>
          {ek.fis > 0 && <p className="tabular mt-1">{t('deneme.stoklu.fis', { sayi: n(ek.fis) })}</p>}
          {ek.platform > 0 && <p className="tabular mt-1">{t('deneme.stoklu.platform', { sayi: n(ek.platform) })}</p>}
          {ek.denetim > 0 && <p className="tabular mt-1">{t('deneme.stoklu.denetim', { sayi: n(ek.denetim) })}</p>}
          {ek.musteri > 0 && <p className="mt-1">{t('deneme.stoklu.musteri')}</p>}
        </Notice>
      ) : (
        <p className={NOT}>{t('deneme.stoklu.silinecekYok')}</p>
      )}
      {s.liste.length > 0 && (
        <section>
          <p className="tabular text-sm">{s.degisen > 0 ? t('deneme.stoklu.degisecek', { n: n(s.degisen) }) : t('deneme.stoklu.bakilacak', { n: n(s.toplam) })}</p>
          <ul aria-label={t('deneme.stoklu.liste')} tabIndex={0} className="mt-2 max-h-72 divide-y divide-line overflow-y-auto border-y border-line">
            {s.liste.map((x, i) => (
              <li key={i} className="flex items-start justify-between gap-3 py-2 text-sm">
                <div className="min-w-0">
                  <p className="font-medium [overflow-wrap:anywhere]">{x.ad}</p>
                  {x.depo && <p className="text-[13px] text-muted [overflow-wrap:anywhere]">{x.depo}</p>}
                  {(x.belirsiz || x.rafaBak) && <p className={cn('text-[13px]', x.belirsiz ? 'font-semibold text-[var(--admin-warning)]' : 'text-muted')}>{t(x.belirsiz ? 'deneme.stok.belirsiz' : 'deneme.stok.rafaBak')}</p>}
                </div>
                <p className="tabular shrink-0 whitespace-nowrap font-semibold">{t('deneme.stoklu.adet', { once: n(x.once), sonra: n(x.sonra) })}</p>
              </li>
            ))}
          </ul>
          {kalanSatir > 0 && <p className={cn('tabular mt-2', NOT)}>{t('denemeUzak.dahasi', { n: n(kalanSatir) })}</p>}
        </section>
      )}
      {s.panelDisi > 0 && <Notice tone="info">{t('denemeUzak.panelDisi', { n: n(s.panelDisi) })}</Notice>}
      {s.kapanan.length > 0 && <Notice tone="warn">{t('denemeUzak.kapanan', { liste: s.kapanan.join(', ') })}</Notice>}
    </>
  );
}
