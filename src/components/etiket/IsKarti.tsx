import { useQueryClient } from '@tanstack/react-query';
import { ListPlus, RotateCcw } from 'lucide-react';
import { useState } from 'react';
import { IS_ETIKET_EN_COK } from '@shared/etiket';
import type { AdliEtiket, AtlananDTO, EtiketEkraniDTO, EtiketIsiDTO, EtiketYaziciDurumuDTO } from '@shared/etiket-ekrani';
import { paraAyari } from '@shared/money';
import { fmtDateTimeYerel } from '@shared/time';
import { Button, CloseButton } from '@/components/ui/Button';
import { Modal } from '@/components/ui/Modal';
import { Card, Notice } from '@/components/ui/misc';
import { errorMessage, post } from '@/lib/api';
import { yazmaHatasi } from '@/lib/ekran-hatasi';
import { etiketIsiniGizle, etiketleriTamamla } from '@/lib/etiket-listesi';
import { toast } from '@/lib/toast';
import { denemeSozu, hazirlikSozu, isBeklemesi, kalanBeklemesi, kopukSozu, type Soz, useEtiketT } from './metin';

/** Ekranın açılış yanıtının sorgusu (GET /etiket) */
export const ETIKET_DURUM_KEY = ['etiket', 'durum'];

/**
 * Yazıcıdaki iş: ilerleme, yazıcının beklediği (kâğıt, şerit, kapak, yanıt), yarıda kalan işin sorusu ve kapanan işin sonucu.
 * "Basıldı" denmez, "yazıcıya gönderildi" denir: kâğıda çıkanı kasa görmez. Süren işten başkasında başladığı saat yazar,
 * kapanan işin kartı kapatılabilir. Kapanan işin yazıcıda kalan etiketleri de burada izlenir (sayısını söyleyen Zebra); çıkıp
 * çıkmadığı bilinmeyenler sayılmaz, adıyla söylenir. `ayarlar`: kişi yazıcıyı ayarlayabilir (hizalama). `onListeye`: ürünler listeye geri
 * geldi. Sayısı stoktan gelen iş, stok yetkisi olmayana sayısız gelir (`sayiGizli`): kart yalnız ürünlerin adını yazar, iş yine
 * sürdürülür ya da durdurulur
 */
export function IsKarti({ is, yazici: y, ayarlar, onListeye }: { is: EtiketIsiDTO; yazici: EtiketYaziciDurumuDTO; ayarlar: boolean; onListeye?: () => void }) {
  const t = useEtiketT();
  const qc = useQueryClient();
  const [mesgul, setMesgul] = useState(false);
  const [soru, setSoru] = useState(false);
  const { gonderilen: n, toplam, sayiGizli: gizli } = is;
  const acik = is.asama === 'suruyor' || is.asama === 'bekliyor';

  const istek = async (yol: string, govde?: object) => {
    setMesgul(true);
    try {
      const yeni = await post<EtiketIsiDTO>(`/etiket/is/${is.id}/${yol}`, govde ?? {});
      qc.setQueryData<EtiketEkraniDTO>(ETIKET_DURUM_KEY, (d) => d && { ...d, is: yeni });
    } catch (e) {
      toast.err(yazmaHatasi(e, t('etiket.is.olmadi'), t('etiket.is.olmadi.belirsiz')));
    } finally {
      setMesgul(false);
      setSoru(false);
      void qc.invalidateQueries({ queryKey: ETIKET_DURUM_KEY });
    }
  };
  /** Silinen ve çıktığı bilinmeyen etiketler görüldü, sonraki işin kartına taşınmaz. Ulaşmazsa orada yeniden yazar */
  const goruldu = (productIds?: string[]) => {
    if (is.silinen.length || is.bilinmeyen.length || is.atlanan.length) void post(`/etiket/is/${is.id}/goruldu`, { productIds }).catch(() => undefined);
  };
  const kapali = is.asama === 'bitti' || is.asama === 'iptal';
  const listeye = (satirlar: EtiketIsiDTO['satirlar'], eklendi: (n: number) => string) => {
    const eklenen = etiketleriTamamla(satirlar.map(({ productId, kopya, stoktan }) => ({ productId, kopya, eski: null, elle: true as const, stoktan })));
    // uyari-kodsuz: form
    if (eklenen === null) toast.err(t('etiket.once.cok', { n: IS_ETIKET_EN_COK }));
    else if (eklenen) toast.ok(eklendi(eklenen));
    else toast.info(t('etiket.ekle.hepsiVar'));
    if (eklenen !== null) goruldu(satirlar.map((s) => s.productId));
    if (eklenen) onListeye?.();
  };
  // Fiyatı değişen ürünün çıkan etiketleri de geçersiz (atılır): bütün sayısıyla yeniden listeye girer
  const degisenler = new Set(is.atlanan.filter((a) => a.neden === 'degisti').map((a) => a.productId));
  const kalan = is.kalan.reduce((x, s) => x + s.kopya, 0);
  // Yarıda kalan iş yazıcı hazır olunca sürer. Yarım etiketin sözü ve düğmesi kartın altında (YarimUyarisi)
  const hazirlik = hazirlikSozu(y, ayarlar);
  const engel: Soz | null = is.asama !== 'yarida' || y.yarim ? null : !y.bagli ? (kopukSozu(y) ?? ['etiket.once.yazici']) : y.deneme ? [denemeSozu(y.deneme, ayarlar)] : hazirlik ? [hazirlik] : null;
  const ciktiMi = (a: AtlananDTO) => a.gonderilen + a.belirsiz > 0;
  const cikan = (degisti: boolean) =>
    is.atlanan
      .filter((a) => ciktiMi(a) && (a.neden === 'degisti') === degisti)
      .map((a) => (gizli ? (degisti ? t('etiket.is.eskiFiyatlaSayisiz', { ad: a.ad }) : a.ad) : t(a.belirsiz ? (degisti ? 'etiket.is.eskiFiyatlaEnCok' : 'etiket.is.enCokAdet') : degisti ? 'etiket.is.eskiFiyatla' : 'etiket.is.eskiAdet', { ad: a.ad, n: a.gonderilen + a.belirsiz })));
  const adet = (e: AdliEtiket) => (e.sayiGizli ? e.ad : t('etiket.is.eskiAdet', { ad: e.ad, n: e.kopya }));
  const sorulan = is.sonEtiket ? [...(is.sonEtiket.once ?? []), is.sonEtiket] : [];

  const baslik = gizli
    ? t(`etiket.is.sayisiz.${is.asama === 'bekliyor' ? 'suruyor' : is.asama}`)
    : is.asama === 'yarida' ? t('etiket.is.yarida', { n, toplam }) : is.asama === 'bitti' ? t('etiket.is.bitti', { n }) : is.asama === 'iptal' ? t('etiket.is.iptal', { n, toplam }) : t('etiket.is.gonderilen', { n, toplam });
  return (
    <Card title={t('etiket.is.baslik')} actions={kapali ? <CloseButton onClick={() => (etiketIsiniGizle(is), goruldu())} /> : undefined}>
      <div className="space-y-3 p-5" data-etiket-is={is.asama}>
        <p role="status" className="tabular text-sm font-medium">
          {baslik}
        </p>
        {gizli && <p className="text-[13px] text-muted">{t('etiket.is.sayiGizli')}</p>}
        {!acik && <p className="tabular text-[13px] text-muted">{fmtDateTimeYerel(is.at, paraAyari().yerel)}</p>}
        {acik && !gizli && (
          <div role="progressbar" aria-label={t('etiket.is.baslik')} aria-valuemin={0} aria-valuemax={toplam} aria-valuenow={n} className="h-2 overflow-hidden rounded-full bg-[var(--k-well-2)]">
            <div className="h-full rounded-full bg-[var(--admin-primary)] transition-[width] duration-300" style={{ width: `${toplam ? (n * 100) / toplam : 0}%` }} />
          </div>
        )}
        {is.neden && !is.iptalEdiliyor && <Notice tone="warn" role="alert">{t((kapali ? kalanBeklemesi : isBeklemesi)(is.neden, ayarlar))}</Notice>}
        {kapali && is.yazicida > 0 && (is.asama === 'iptal' || is.neden) && <p className="text-sm text-muted">{t('etiket.is.yazicida')}</p>}
        {is.iptalEdiliyor && <p className="text-sm text-muted">{t('etiket.is.durduruluyor')}</p>}
        <Atlananlar baslik={t('etiket.is.basilmayan')} adlar={is.atlanan.filter((a) => !ciktiMi(a) && a.neden !== 'degisti').map((a) => a.ad)} />
        <Atlananlar baslik={t('etiket.is.degisen')} adlar={is.atlanan.filter((a) => !ciktiMi(a) && a.neden === 'degisti').map((a) => a.ad)} />
        <Atlananlar baslik={t('etiket.is.eskiKalan')} adlar={cikan(true)} />
        <Atlananlar baslik={t('etiket.is.kalkan')} adlar={cikan(false)} />
        <Atlananlar baslik={t('etiket.is.silinen')} adlar={is.silinen.map((s) => (!s.degisti ? adet(s) : s.sayiGizli ? t('etiket.is.eskiFiyatlaSayisiz', { ad: s.ad }) : t('etiket.is.silinenEski', { ad: s.ad, n: s.kopya })))} not={t('etiket.is.silinenNot')} />
        {is.yinelenen > 0 && <Notice tone="info">{t('etiket.is.yinelenen', { n: is.yinelenen })}</Notice>}
        <Atlananlar baslik={t('etiket.is.bilinmeyen')} adlar={is.bilinmeyen.map(adet)} />
        <Atlananlar baslik={t('etiket.is.gizliKalan')} adlar={is.gizliKalan ?? []} not={t('etiket.is.gizliKalanNot')} />
        {engel && <Notice tone="warn">{t(...engel)}</Notice>}
        <div className="flex flex-wrap gap-2">
          {acik && (
            <Button size="lg" loading={mesgul} disabled={is.iptalEdiliyor} onClick={() => void istek('iptal')}>
              {t('etiket.is.durdur')}
            </Button>
          )}
          {is.asama === 'yarida' && (
            <>
              <Button variant="primary" size="lg" loading={mesgul} disabled={y.yarim || !!engel} onClick={() => (is.sonEtiket ? setSoru(true) : void istek('devam', { sonEtiketCikti: true }))}>
                {t('etiket.is.devam')}
              </Button>
              <Button size="lg" disabled={mesgul} onClick={() => void istek('iptal')}>
                {t('etiket.is.birak')}
              </Button>
            </>
          )}
          {/* Durdurulan işte değişenler kalanların içinde */}
          {kalan > 0 && (
            <Button size="lg" wrap icon={<ListPlus className="size-4" />} onClick={() => listeye(is.kalan, (n) => t('etiket.ekle.eklendi', { n }))}>
              {t('etiket.is.kalanEkle', { n: kalan })}
            </Button>
          )}
          {degisenler.size > 0 && !kalan && !gizli && (
            <Button size="lg" icon={<ListPlus className="size-4" />} onClick={() => listeye(is.satirlar.filter((s) => degisenler.has(s.productId)), (n) => t('etiket.ekle.eklendi', { n }))}>
              {t('etiket.is.degisenEkle')}
            </Button>
          )}
          {kapali && is.satirlar.length > 0 && (
            <Button size="lg" icon={<RotateCcw className="size-4" />} onClick={() => listeye(is.satirlar, () => t('etiket.is.tekrarEklendi'))}>
              {t('etiket.is.tekrar')}
            </Button>
          )}
        </div>
      </div>
      <Modal
        open={soru}
        onClose={() => setSoru(false)}
        title={t(sorulan.length > 1 ? 'etiket.is.ciktilarMi' : 'etiket.is.ciktiMi')}
        size="sm"
        footer={
          <div className="flex flex-wrap justify-end gap-2">
            <Button size="lg" disabled={mesgul} onClick={() => void istek('devam', { sonEtiketCikti: false })}>
              {t('etiket.is.cikmadi')}
            </Button>
            <Button size="lg" disabled={mesgul} onClick={() => void istek('devam', { sonEtiketCikti: true })}>
              {t('etiket.is.cikti')}
            </Button>
          </div>
        }
      >
        {sorulan.length === 1 && !gizli && <p className="p-5 text-sm [overflow-wrap:anywhere]">{t('etiket.is.ciktiMetin', { ad: sorulan[0]!.ad, n: sorulan[0]!.kopya })}</p>}
        {(sorulan.length > 1 || (gizli && sorulan.length === 1)) && (
          <div className="space-y-3 p-5 text-sm [overflow-wrap:anywhere]">
            <ul>
              {sorulan.map((e, n) => (
                <li key={n}>{adet(e)}</li>
              ))}
            </ul>
            <p>{t('etiket.is.ciktilarMetin')}</p>
          </div>
        )}
      </Modal>
    </Card>
  );
}

/** Yazıcıda yarım etiket var: baskı kişi yazıcıyı kapatıp açana dek durur. İşin kartının altında, listenin üstünde */
export function YarimUyarisi() {
  const t = useEtiketT();
  const qc = useQueryClient();
  const [mesgul, setMesgul] = useState(false);
  const acildi = async () => {
    setMesgul(true);
    try {
      qc.setQueryData(ETIKET_DURUM_KEY, await post<EtiketEkraniDTO>('/etiket/yazici/acildi', {}));
    } catch (e) {
      toast.err(errorMessage(e));
      void qc.invalidateQueries({ queryKey: ETIKET_DURUM_KEY });
    } finally {
      setMesgul(false);
    }
  };
  return (
    <Notice tone="danger" role="alert">
      <p>{t('etiket.yazici.yarim')}</p>
      <Button className="mt-2" loading={mesgul} onClick={() => void acildi()}>
        {t('etiket.yazici.acildi')}
      </Button>
    </Notice>
  );
}

function Atlananlar({ baslik, adlar, not }: { baslik: string; adlar: string[]; not?: string }) {
  if (!adlar.length) return null;
  return (
    <Notice tone="warn" title={baslik}>
      <ul className="max-h-40 overflow-y-auto">
        {adlar.map((ad, n) => (
          <li key={n}>{ad}</li>
        ))}
      </ul>
      {not && <p className="mt-1">{not}</p>}
    </Notice>
  );
}
