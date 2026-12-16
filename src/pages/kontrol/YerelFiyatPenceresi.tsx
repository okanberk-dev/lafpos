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
  const ozet = yeniVar ? fiyatOzeti({ sube: sube || 'Bu kasa', ad: urun.ad, onceki: { priceMinor: urun.fiyat, priceMinorL: urun.fiyatL }, yeni: { m: pm!, l: pl }, tek, gecerlilik: 'Hemen', para }) : null;

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (bekle) return;
    const r = yerelFiyatDuzenlemesi(urun, { fiyat: m, fiyatL: l });
    setAlan(r.hata);
    if (r.hata) return setHata(null);
    if (!r.veri) return setHata('Fiyat değişmedi');
    setHata(null);
    if (degisim?.seviye === 'tehlike' && degisim.oran != null) {
      const ok = await confirmDialog({ title: 'Fiyat çok değişiyor', body: `${ozet}. Değişim ${oranMetni(degisim.oran)}: yazım hatası olmadığından emin olun`, confirmLabel: 'Yine de gönder', tone: 'danger' });
      if (!ok) return;
    }
    onSave(r.veri);
  };
  const alanin = (a: 'fiyat' | 'fiyatL') => (alan?.alan === a ? alan.metin : null);

  return (
    <Modal open onClose={onClose} title="Fiyatı değiştir" subtitle={`${urun.ad} · yalnız bu kasada satılır`} footer={<FormAlti formId={formId} bekle={bekle} etiket="Kasaya gönder" onClose={onClose} />}>
      <form id={formId} onSubmit={(e) => void submit(e)} noValidate className="px-5 py-4 sm:px-6">
        <p className="flex items-center gap-2 text-sm font-semibold text-ink">
          <Store aria-hidden="true" className="size-4 text-muted" />
          {sube ? `${sube} kasasının fiyatı` : 'Bu kasanın fiyatı'}
        </p>
        <p className={cn('mt-0.5', NOT)}>Asil yönetim panelinde karşılığı yok: fiyat kasaya Uzaktan’dan komutla gider</p>
        <dl className="mt-3 grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 gap-y-1 text-[13px]">
          <dt className="text-muted">Kasada şu an</dt>
          <dd className="tabular text-ink">{fiyatMetni({ priceMinor: urun.fiyat, priceMinorL: urun.fiyatL }, para)}</dd>
        </dl>
        <div className="mt-4 grid gap-4 sm:grid-cols-2">
          <Field label={tek ? `Fiyat (${para.simge})` : `M fiyatı (${para.simge})`} required error={alanin('fiyat')}>
            <Input value={m} onChange={(e) => setM(e.target.value)} inputMode="decimal" placeholder="75" />
          </Field>
          {!tek && (
            <Field label={`L fiyatı (${para.simge})`} required error={alanin('fiyatL')}>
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
            Fiyat {oranMetni(degisim.oran)} değişiyor{degisim.seviye === 'tehlike' ? ': göndermeden önce onay istenir' : ''}
          </Notice>
        )}
        <p className={cn('mt-4', NOT)}>{gecisMetni(cevrimici, hizli)}. Açık adisyondaki ürünler eski fiyatıyla kalır; yeni fiyat bundan sonra eklenene geçer</p>
        <FormHatasi hata={hata} />
      </form>
    </Modal>
  );
}
