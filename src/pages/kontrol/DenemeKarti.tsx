import { CircleCheck, Clock3, PackageCheck, RotateCcw, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { DENEME_SAYI_OMRU_MS, type DenemeBitir, type DenemeOnizlemesi, type DenemeSayilari, GUN_SONU_OMRU_MS, type KontrolGecmisi, type KontrolPaneli, SUBE_ADI_EN_COK, subeAdiBaslar, subeAdiTutar } from '@shared/kontrol';
import { fmtTime } from '@shared/time';
import { Button } from '@/components/ui/Button';
import { Field, Input, Toggle } from '@/components/ui/Field';
import { Card, Notice } from '@/components/ui/misc';
import { errorMessage, hataCevirisi } from '@/lib/api';
import { cn } from '@/lib/cn';
import { useDilDegeri } from '@/lib/dil';
import { sayi, tarihSaat } from '@/lib/rapor-bicim';
import { toast } from '@/lib/toast';
import { NEDEN, NOT, type SekmeProps, useYonetimT } from './ortak';
import { bekleyenBitirme, denemeGeriAlinamadi, gecmisMetni, kasaCevrimici } from './yardimci';

/**
 * Mağazanın denemesini uzaktan bitirme (`deneme.bitir`; yardimci.ts `denemeNedeni`: yalnız sahipte ve kasa bildiriyorsa).
 * "Sayıları getir" hiçbir şeyi silmez: kasa bitirmeyi dener, geri alır, sayıları özetine koyar. Bitirme görülen sayıların
 * izi ve yazılan şube adıyla gider; kasa yeniden hesaplar, sayı değiştiyse hiçbir şey silmez. Stoğu da silen yol burada
 * yoktur. İşaret ve yazılan ad önizlemenin izine bağlıdır: yeni sayılar gelince ikisi de düşer. Bitirme isteği beklerken
 * formun yerinde isteğin durumu durur: süresi, kasanın bağlantısı koptuysa yine de uygulanabileceği ve Geri al. Kasa
 * isteği aldıysa (`teslim`) Geri al yoktur, deneme bitmiş olabilir
 */
export function DenemeKarti({ panel, deneme, nedenler, genel, simdi, gonder, geriAl }: { panel: KontrolPaneli; deneme?: DenemeOnizlemesi; nedenler: { getir: string | null; bitir: string | null }; genel: string | null; simdi: number; gonder: SekmeProps['gonder']; geriAl: SekmeProps['geriAl'] }) {
  const t = useYonetimT();
  const dil = useDilDegeri();
  const [bekle, setBekle] = useState<DenemeBitir['islem'] | 'geriAl' | null>(null);
  const [giris, setGiris] = useState({ iz: '', gordum: false, ad: '' });
  const s = deneme?.sayilar;
  const { gordum, ad } = s && giris.iz === s.iz ? giris : { gordum: false, ad: '' };
  const yaz = (v: Partial<{ gordum: boolean; ad: string }>) => s && setGiris({ iz: s.iz, gordum, ad, ...v });
  // Engel kasanın o anki yanıtıdır: ömrü geçince şimdiki durum gibi yazılmaz, yalnız son isteğin reddi kalır
  const engel = deneme && simdi - deneme.at <= DENEME_SAYI_OMRU_MS ? deneme.engel : undefined;
  const son = panel.gecmis.find((k) => k.tur === 'deneme.bitir');
  const bekleyen = panel.bekleyen?.find((k) => k.tur === 'deneme.bitir');
  const ret = !bekleyen && son?.durum === 'reddedildi' && son.mesaj !== engel?.metin ? son : null;
  const bitirme = bekleyenBitirme(panel);
  const hazir = !!s && !nedenler.bitir;
  const eksik = !hazir ? null : s.gorulmeli && !gordum ? t('denemeUzak.onceListe') : subeAdiTutar(ad, deneme?.sube) ? null : t('denemeUzak.onceAd');
  const tamam = hazir && !eksik;
  // Düğme kapalıysa nedeni yanında (dokunmatikte ipucu görünmez)
  const bitirNedeni = eksik ?? (nedenler.bitir !== nedenler.getir ? nedenler.bitir : null);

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

  const vazgec = async () => {
    if (bekle || !bekleyen) return;
    setBekle('geriAl');
    try {
      const [gecmeyen] = await geriAl([bekleyen]);
      if (gecmeyen) toast.warn(t(denemeGeriAlinamadi(gecmeyen.gecmeme)));
      else toast.info(t('denemeUzak.geriAlindi'));
    } catch (e) {
      toast.err(errorMessage(e));
    } finally {
      setBekle(null);
    }
  };
  const geriAlDugmesi = !bekleyen?.teslim && (
    <Button variant="secondary" icon={<RotateCcw className="size-4" />} disabled={!!bekle} loading={bekle === 'geriAl'} onClick={() => void vazgec()}>
      {t('kontrol.geriAl')}
    </Button>
  );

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
        {nedenler.getir && !genel && (
          <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
            <p className={cn('min-w-0 flex-[1_1_14rem]', NEDEN)}>{nedenler.getir}</p>
            {bekleyen && !bitirme && geriAlDugmesi}
          </div>
        )}
        {ret?.mesaj && (
          <Notice tone="warn" title={t('denemeUzak.sonRet')}>
            <p>{gecmisMetni(ret.tur, ret.mesaj, dil)}</p>
            <p className="tabular mt-1 text-[13px]">{tarihSaat(ret.bitti ?? ret.at, dil)}</p>
          </Notice>
        )}
        {deneme && engel && (
          <Notice tone="warn" title={t('deneme.stoklu.simdiOlmaz')}>
            <p>{hataCevirisi(engel.kod, 409, engel.anahtar ? { anahtar: engel.anahtar } : undefined, dil, engel.metin) ?? engel.metin}</p>
            <p className="tabular mt-1 text-[13px]">{t('denemeUzak.engelAni', { an: tarihSaat(deneme.at, dil) })}</p>
          </Notice>
        )}
        {deneme && s && (
          <>
            <p className={cn('tabular', NOT)}>{t('denemeUzak.an', { an: tarihSaat(deneme.at, dil) })}</p>
            <Sayilar s={s} />
            {s.gorulmeli && !bitirme && <Toggle block checked={gordum} disabled={!hazir} onChange={(v) => yaz({ gordum: v })} label={t('deneme.stoklu.gordum')} hint={t('deneme.stoklu.gordumIpucu')} />}
            {!bitirme && (
              <form
                className="grid gap-3 border-t border-[var(--admin-divider)] pt-4"
                onSubmit={(e) => {
                  e.preventDefault();
                  if (tamam) void iste({ islem: 'bitir', iz: s.iz, ...(gordum ? { gordum: true } : {}), onay: ad.trim() });
                }}
              >
                <Field label={t('denemeUzak.onay', { sube: deneme.sube })} hint={t('denemeUzak.geriYok')} error={subeAdiBaslar(ad, deneme.sube) ? null : t('denemeUzak.adTutmuyor')}>
                  <Input value={ad} disabled={!hazir} onChange={(e) => yaz({ ad: e.target.value })} maxLength={SUBE_ADI_EN_COK} autoCorrect="off" spellCheck={false} />
                </Field>
                <div className="flex flex-wrap items-center gap-3">
                  <Button type="submit" variant="danger" icon={<Trash2 className="size-4" />} disabled={!tamam || !!bekle} loading={bekle === 'bitir'}>
                    {t('denemeUzak.bitir')}
                  </Button>
                  {bitirNedeni && <p className={cn('min-w-0 flex-1 basis-40', NEDEN)}>{bitirNedeni}</p>}
                </div>
              </form>
            )}
          </>
        )}
        {bitirme && (
          <div className="grid gap-3 border-t border-[var(--admin-divider)] pt-4">
            <BekleyenBitirme k={bitirme} cevrimici={kasaCevrimici(panel.kasa?.sonGorulme, simdi)} simdi={simdi} />
            <div className="flex flex-wrap items-center gap-3">
              <Button variant="danger" icon={<Trash2 className="size-4" />} disabled>
                {t('denemeUzak.bitir')}
              </Button>
              {geriAlDugmesi}
            </div>
          </div>
        )}
      </div>
      <p className={cn('border-t border-[var(--admin-divider)] px-5 py-3', NOT)}>{t('denemeUzak.not')}</p>
    </Card>
  );
}

/**
 * Gönderilmiş bitirme isteği: kasa onu yalnız `GUN_SONU_OMRU_MS` içinde uygular, bağlantısı arada kopup gelse de. Kasa
 * aldıysa süre bir şey söylemez: sonucu gelmediyse de silmiş olabilir
 */
function BekleyenBitirme({ k, cevrimici, simdi }: { k: KontrolGecmisi; cevrimici: boolean; simdi: number }) {
  const t = useYonetimT();
  const son = k.at + GUN_SONU_OMRU_MS;
  const d = { dk: GUN_SONU_OMRU_MS / 60_000, son: fmtTime(son) };
  const gecti = simdi > son;
  const metin = k.teslim ? (cevrimici && !gecti ? 'denemeUzak.bekliyorAldi' : 'denemeUzak.bekliyorAldiKopuk') : gecti ? 'denemeUzak.bekliyorGecti' : cevrimici ? 'denemeUzak.bekliyorMetin' : 'denemeUzak.bekliyorKopuk';
  return (
    <Notice tone={cevrimici && !gecti ? 'info' : 'warn'} icon={<Clock3 />} title={t('denemeUzak.bekliyor')} role="status">
      <p className="tabular">{t(metin, d)}</p>
    </Notice>
  );
}

/** Deneme bitti: kart kalkınca yerinde kasanın sonucu durur, sayfadan çıkılana dek (KontrolPage) */
export function DenemeBitti({ sonuc }: { sonuc: KontrolGecmisi }) {
  const t = useYonetimT();
  const dil = useDilDegeri();
  return (
    <Notice tone="success" icon={<CircleCheck />} title={t('denemeUzak.bitti')}>
      {sonuc.mesaj && <p>{gecmisMetni(sonuc.tur, sonuc.mesaj, dil)}</p>}
      <p className="tabular mt-1 text-[13px]">{tarihSaat(sonuc.bitti ?? sonuc.at, dil)}</p>
    </Notice>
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
        <p className="mt-1">{t('denemeUzak.acikSayim')}</p>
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
          <p className="tabular text-sm">{s.degisen > 0 ? t('deneme.stoklu.degisecek', { n: n(s.degisen) }) : t('deneme.stoklu.bakilacak', { n: n(s.urun) })}</p>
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
