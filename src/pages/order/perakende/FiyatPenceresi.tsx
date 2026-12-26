import { useState } from 'react';
import { Button } from '@/components/ui/Button';
import { Modal } from '@/components/ui/Modal';
import { Numpad } from '@/components/ui/Numpad';
import { useDilDegeri, useT } from '@/lib/dil';
import { FIYAT_AYARI, type Okutma } from '@/lib/okuyucu/algilayici';
import { useOkuyucu } from '@/lib/okuyucu/useOkuyucu';
import { satisBirimiAdi } from '@shared/urun-alanlari';
import { TypedAmount } from '../TypedAmount';
import { fiyatTusu, yazilanFiyat } from './fiyatSorusu';

/** Fiyatı sorulan ürün: adı, özeti (renk, ebat, stok kodu), eklenecek adet ve satış birimi */
export interface FiyatSorusu {
  ad: string;
  ozet: string | null;
  adet: number;
  birim?: string | null;
}

/**
 * Fiyatı girilmemiş ürünün fiyatı (mağaza satış ekranı): sunucu ürünü fiyatsız satmaz (409 `fiyat_yok`), kasiyer burada yazar
 * ve ürün o fiyatla eklenir. Yazılan fiyat yalnız bu satışındır, ürünün kaydı değişmez. Fiyat değiştirme yetkisi olmayana
 * (`onay`) yetkili PIN'inin isteneceği baştan söylenir. Vazgeç, Kapat ve Escape hiçbir şey eklemez.
 *
 * Yazı kutusu yok, tuş takımı var (dokunmatik kasada ekran klavyesi açılmaz; klavyeden de yazılır, Enter ekler). Pencere
 * açıkken okutulan kod fiyata düşmez ve Enter'ı pencereyi onaylamaz: öncelikli dinleyici (`FIYAT_AYARI`) onu ayırır,
 * `onOkutma` satışın sırasına koyar; `sirada` kaç okutmanın beklediğidir. Her soruda yeniden kurulur (`key`).
 *
 * 320 × 568'de iki satırlık ürün adıyla da bütün tuşlar kaydırmadan görünür (fiyatların çoğu 0 ister): metin kısa, tuşlar 44 px
 */
export function FiyatPenceresi({ soru, sirada, onay, onOkutma, onKapat, onYaz }: { soru: FiyatSorusu; sirada: number; onay: boolean; onOkutma: (o: Okutma) => void; onKapat: () => void; onYaz: (fiyat: number) => void }) {
  const t = useT();
  const dil = useDilDegeri();
  const [metin, setMetin] = useState('');
  useOkuyucu(true, onOkutma, FIYAT_AYARI, true);
  const fiyat = yazilanFiyat(metin);
  const ekle = () => {
    if (fiyat != null) onYaz(fiyat);
  };
  const birim = soru.birim && soru.birim !== 'adet' ? satisBirimiAdi(soru.birim, dil) : null;
  return (
    <Modal
      open
      onClose={onKapat}
      size="sm"
      title={t('perakende.fiyatBaslik')}
      subtitle={
        <>
          <span className="block font-medium text-ink [overflow-wrap:anywhere]">{soru.adet > 1 ? `${soru.adet} × ${soru.ad}` : soru.ad}</span>
          {soru.ozet && <span className="block text-xs [overflow-wrap:anywhere]">{soru.ozet}</span>}
        </>
      }
      footer={
        <div className="grid grid-cols-2 gap-2">
          <Button onClick={onKapat}>{t('perakende.vazgec')}</Button>
          <Button variant="primary" disabled={fiyat == null} onClick={ekle}>
            {t('perakende.fiyatEkle')}
          </Button>
        </div>
      }
    >
      <div className="space-y-3 p-4">
        <p className="text-[13px] leading-5 text-ink-2">
          {t('perakende.fiyatMetin')}
          {onay && <> {t('perakende.fiyatOnay')}</>}
        </p>
        <div>
          {/* Bekleyen okutma tuşların üstünde yazar: dar ekranda kaydırmadan görünür, belirince tuşlar parmağın altından kaymaz */}
          <div className="mb-1 flex flex-wrap items-baseline justify-between gap-x-3 text-xs">
            <p aria-hidden="true" className="text-muted">
              {birim ? t('perakende.fiyatBirimli', { birim }) : t('perakende.fiyatBirim')}
            </p>
            <p role="status" className="font-semibold text-ink">
              {sirada > 0 && t(sirada === 1 ? 'perakende.siradaTek' : 'perakende.sirada', { sayi: sirada })}
            </p>
          </div>
          <output aria-label={birim ? t('perakende.fiyatBirimli', { birim }) : t('perakende.fiyatBirim')} aria-live="polite" className="tabular font-headline block rounded-2xl border border-line-strong bg-surface-2 px-4 py-1.5 text-right text-3xl font-semibold">
            <TypedAmount text={metin} />
          </output>
        </div>
        <Numpad size="sm" decimal keyboard onEnter={ekle} onKey={(k) => setMetin((m) => fiyatTusu(m, k))} />
      </div>
    </Modal>
  );
}
