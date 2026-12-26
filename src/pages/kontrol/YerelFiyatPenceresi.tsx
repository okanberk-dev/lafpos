import { Store } from 'lucide-react';
import { type FormEvent, useId, useState } from 'react';
import type { UrunDuzenle } from '@shared/kontrol';
import { paraAyari, parseTL } from '@shared/money';
import { degisimOrani, enBuyukDegisim, fiyatMetni, fiyatOzeti, oranMetni } from '@shared/panel-fiyat';
import { confirmDialog } from '@/components/ui/Confirm';
import { Field, Input } from '@/components/ui/Field';
import { Modal } from '@/components/ui/Modal';
import { Notice } from '@/components/ui/misc';
import { cn } from '@/lib/cn';
import { useDilDegeri } from '@/lib/dil';
import { useUzaktanT } from '@/lib/magaza-dili';
import { FormAlti, FormHatasi, NOT } from './ortak';
import { fiyatGirdisi, gecisMetni, type KasaUrunu, yerelFiyatDuzenlemesi } from './yardimci';

/**
 * Kasada açılmış ürünün fiyatı (K1; Uzaktan › Menü'de satıra dokununca). Bu ürünün Asil yönetim panelinde karşılığı yok:
 * fiyat kasaya `urun.duzenle` komutuyla gider (Menüyü düzenle'nin kasa ürünü penceresiyle aynı komut ve denetim, yalnız
 * fiyat). Pencere özet satırını, açık adisyon notunu, değişimin büyüklüğünü (±25 % uyarı, ±50 % ve 2 katı kırmızı onay;
 * 1 ₺ altı kabul edilmez) ve kasaya beklenen süreyi (kasanın sürümüne göre) yazar. Tutarlar seçili kasanın parasıyla
 * (KP-11/2: ekranın biçimi o kasanın profilinden; "5,000" şilinli kasada beş bin şilin) yazılır ve okunur
 */
export function YerelFiyatPenceresi({
  urun,
  sube,
  cevrimici,
  hizli,
  bekle,
  onClose,
  onSave,
}: {
  urun: KasaUrunu;
  /** Şubenin adı (özet satırı); bilinmiyorsa "Bu kasa" */
  sube: string | undefined;
  cevrimici: boolean;
  /** Kasa hızlı komut sorusunu biliyor (genelde 1 dk) */
  hizli: boolean;
  bekle: boolean;
  onClose: () => void;
  onSave: (veri: UrunDuzenle) => void;
}) {
  const formId = useId();
  const t = useUzaktanT();
  const dil = useDilDegeri();
  const para = paraAyari();
  const tek = urun.fiyatL == null;
  const [m, setM] = useState(fiyatGirdisi(urun.fiyat));
  const [l, setL] = useState(fiyatGirdisi(urun.fiyatL));
  const [alan, setAlan] = useState<{ alan: 'fiyat' | 'fiyatL'; metin: string } | null>(null);
  const [hata, setHata] = useState<string | null>(null);

  const pm = parseTL(m);
  const pl = tek ? null : parseTL(l);
  const yeniVar = pm != null && pm > 0 && (tek || (pl != null && pl > 0));
  const degisim = yeniVar ? enBuyukDegisim([degisimOrani(urun.fiyat, pm!), ...(tek ? [] : [degisimOrani(urun.fiyatL, pl!)])]) : null;
  const ozet = yeniVar ? fiyatOzeti({ sube: sube || t('kontrol.yerel.buKasa'), ad: urun.ad, onceki: { priceMinor: urun.fiyat, priceMinorL: urun.fiyatL }, yeni: { m: pm!, l: pl }, tek, gecerlilik: t('kontrol.fp.hemen'), para, dil }) : null;

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (bekle) return;
    const r = yerelFiyatDuzenlemesi(urun, { fiyat: m, fiyatL: l }, t);
    setAlan(r.hata);
    if (r.hata) return setHata(null);
    if (!r.veri) return setHata(t('kontrol.yerel.degismedi'));
    setHata(null);
    if (degisim?.seviye === 'tehlike' && degisim.oran != null) {
      const ok = await confirmDialog({ title: t('kontrol.fp.cokDegisiyor'), body: t('kontrol.fp.cokDegisiyorMetni', { ozet: ozet ?? '', oran: oranMetni(degisim.oran, para) }), confirmLabel: t('kontrol.duzen.yineDeGonder'), tone: 'danger' });
      if (!ok) return;
    }
    onSave(r.veri);
  };
  const alanin = (a: 'fiyat' | 'fiyatL') => (alan?.alan === a ? alan.metin : null);

  return (
    <Modal open onClose={onClose} title={t('kontrol.fp.baslik')} subtitle={t('kontrol.duzen.yalnizBuKasada', { ad: urun.ad })} footer={<FormAlti formId={formId} bekle={bekle} etiket={t('kontrol.kasayaGonder')} onClose={onClose} />}>
      <form id={formId} onSubmit={(e) => void submit(e)} noValidate className="px-5 py-4 sm:px-6">
        <p className="flex items-center gap-2 text-sm font-semibold text-ink">
          <Store aria-hidden="true" className="size-4 text-muted" />
          {sube ? t('kontrol.yerel.kasasininFiyati', { sube }) : t('kontrol.yerel.buKasaninFiyati')}
        </p>
        <p className={cn('mt-0.5', NOT)}>{t('kontrol.yerel.karsiligiYok')}</p>
        <dl className="mt-3 grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 gap-y-1 text-[13px]">
          <dt className="text-muted">{t('kontrol.menu.kasadaSimdi')}</dt>
          <dd className="tabular text-ink">{fiyatMetni({ priceMinor: urun.fiyat, priceMinorL: urun.fiyatL }, para)}</dd>
        </dl>
        <div className="mt-4 grid gap-4 sm:grid-cols-2">
          <Field label={tek ? t('kontrol.fp.fiyat', { simge: para.simge }) : t('kontrol.fp.mFiyati', { simge: para.simge })} required error={alanin('fiyat')}>
            <Input value={m} onChange={(e) => setM(e.target.value)} inputMode="decimal" placeholder="75" />
          </Field>
          {!tek && (
            <Field label={t('kontrol.fp.lFiyati', { simge: para.simge })} required error={alanin('fiyatL')}>
              <Input value={l} onChange={(e) => setL(e.target.value)} inputMode="decimal" placeholder="100" />
            </Field>
          )}
        </div>
        {ozet && (
          <p className="tabular mt-4 text-pretty text-sm font-medium text-ink" aria-live="polite">
            {ozet}
          </p>
        )}
        {degisim && degisim.oran != null && (degisim.seviye === 'uyari' || degisim.seviye === 'tehlike') && (
          <Notice tone={degisim.seviye === 'tehlike' ? 'danger' : 'warn'} className="mt-3">
            {t('kontrol.fp.degisiyor', { oran: oranMetni(degisim.oran, para) })}
            {degisim.seviye === 'tehlike' ? t('kontrol.yerel.onayIstenir') : ''}
          </Notice>
        )}
        <p className={cn('mt-4', NOT)}>{t('kontrol.yerel.not', { gecis: gecisMetni(cevrimici, hizli, t) })}</p>
        <FormHatasi hata={hata} />
      </form>
    </Modal>
  );
}
