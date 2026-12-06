import { ExternalLink, ImageOff } from 'lucide-react';
import { type FormEvent, useId, useState } from 'react';
import { komutDogrula, type UrunGorsel } from '@shared/kontrol';
import { type Duzenleyici } from '@shared/panel-fiyat';
import { urunGorseliYeri } from '@shared/urun-kaynagi';
import { Button } from '@/components/ui/Button';
import { Field, Input } from '@/components/ui/Field';
import { Modal } from '@/components/ui/Modal';
import { cn } from '@/lib/cn';
import { FormAlti, FormHatasi, NOT } from './ortak';
import { gorselGecerli } from './yardimci';

/** Küçük görsel: yalnız laffogato.net adresi; yüklenemezse yer tutucu */
function Kucuk({ adres, ad, buyuk }: { adres: string | null | undefined; ad: string; buyuk?: boolean }) {
  const [bozuk, setBozuk] = useState(false);
  const boy = buyuk ? 'size-24' : 'size-14';
  if (!gorselGecerli(adres) || bozuk) {
    return (
      <span className={cn('grid shrink-0 place-items-center rounded-xl bg-surface-2 text-muted', boy)} aria-hidden="true">
        <ImageOff className="size-5" />
      </span>
    );
  }
  return <img src={adres} alt={ad} loading="lazy" decoding="async" draggable={false} onError={() => setBozuk(true)} className={cn('shrink-0 rounded-xl border border-[var(--admin-border)] bg-surface object-cover', boy)} />;
}

/**
 * Ürünün görseli (Uzaktan dalga 2, sahibin 5 Ara isteği "ürün görseli düğmesi"). Kasada açılmış üründe görsel kasaya
 * `urun.gorsel` komutuyla gider: bu kasanın menüsündeki görsellerden biri seçilir, laffogato.net adresi yapıştırılır ya
 * da görsel kaldırılır (kasanın kuralı: yalnız `https://laffogato.net/` adresi; komutun denetimi gönderimden önce burada
 * da koşar). Siteden ya da Asil yönetim panelinden gelen ürünün görseli kaynağında değişir (kasa reddeder): pencere
 * nerede değiştiğini söyler, panelden gelen üründe Asil yönetim panelindeki kartını açar
 */
export function GorselPenceresi({
  urun,
  duzenleyici,
  secenekler,
  panelAdresi,
  neden,
  bekle,
  onClose,
  onSave,
}: {
  urun: { id: string; ad: string; gorsel?: string | null; extSource: string | null };
  duzenleyici: Duzenleyici;
  /** Seçilebilecek görseller (bu kasanın menüsünden; `gorselSecenekleri`) */
  secenekler: readonly { adres: string; ad: string }[];
  /** Ürünün Asil yönetim panelindeki kartı (`panelUrunAdresi`); yoksa null */
  panelAdresi: string | null;
  /** `urun.gorsel` komutu kapalıysa nedeni */
  neden: string | null;
  bekle: boolean;
  onClose: () => void;
  onSave: (veri: UrunGorsel) => void;
}) {
  const formId = useId();
  const yerel = duzenleyici === 'kasa';
  const simdiki = urun.gorsel ?? null;
  const [secilen, setSecilen] = useState<string | null>(gorselGecerli(simdiki) ? simdiki : null);
  const [adres, setAdres] = useState('');
  const [hata, setHata] = useState<string | null>(null);
  const yeni = adres.trim() || secilen;

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (bekle || !yerel || neden) return;
    const gorsel = yeni || null;
    const v = komutDogrula('urun.gorsel', { id: urun.id, gorsel });
    if (!v.ok) return setHata('Görsel adresi https://laffogato.net/ ile başlamalı (sitedeki görselin adresi)');
    if (gorsel === simdiki) return setHata('Görsel değişmedi');
    setHata(null);
    onSave({ id: urun.id, gorsel });
  };

  if (!yerel) {
    return (
      <Modal open onClose={onClose} title="Ürün görseli" subtitle={urun.ad} footer={<Button variant="secondary" onClick={onClose}>Kapat</Button>}>
        <div className="flex items-start gap-4 px-5 py-4 sm:px-6">
          <Kucuk adres={simdiki} ad={urun.ad} buyuk />
          <div className="min-w-0">
            <p className="text-sm text-ink">Bu ürünün görseli {urunGorseliYeri(urun.extSource)} değişir; kasa oradan alır.</p>
            {panelAdresi && urun.extSource === 'panel' && (
              <a href={panelAdresi} target="_blank" rel="noopener noreferrer" className="mt-3 inline-flex min-h-11 items-center gap-2 rounded-xl px-1 text-sm font-medium text-ink underline underline-offset-4">
                <ExternalLink aria-hidden="true" className="size-4" />
                Asil yönetim panelinde aç
              </a>
            )}
          </div>
        </div>
      </Modal>
    );
  }

  return (
    <Modal open onClose={onClose} title="Ürün görseli" subtitle={`${urun.ad} · yalnız bu kasada satılır`} footer={<FormAlti formId={formId} bekle={bekle} etiket="Kasaya gönder" onClose={onClose} kapali={!!neden} />}>
      <form id={formId} onSubmit={submit} noValidate className="px-5 py-4 sm:px-6">
        <div className="flex items-center gap-4">
          <Kucuk adres={yeni} ad={urun.ad} buyuk />
          <p className={NOT}>{yeni ? (yeni === simdiki ? 'Şu anki görsel' : 'Yeni görsel (gönderince kasaya geçer)') : simdiki ? 'Görsel kaldırılacak' : 'Bu ürünün görseli yok'}</p>
        </div>
        {neden && <p className={cn('mt-3', NOT)}>{neden}</p>}
        {secenekler.length > 0 && (
          <fieldset className="mt-4">
            <legend className="mb-1.5 text-sm font-medium text-ink">Menüdeki görsellerden seçin</legend>
            <div className="flex max-h-56 flex-wrap gap-2 overflow-y-auto">
              {secenekler.map((s) => (
                <button
                  key={s.adres}
                  type="button"
                  aria-pressed={secilen === s.adres && !adres.trim()}
                  aria-label={`${s.ad} görseli`}
                  title={s.ad}
                  onClick={() => {
                    setSecilen(s.adres);
                    setAdres('');
                  }}
                  className={cn('rounded-xl p-0.5 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--focus)]', secilen === s.adres && !adres.trim() ? 'ring-2 ring-[var(--admin-ink-fill)]' : 'ring-1 ring-transparent')}
                >
                  <Kucuk adres={s.adres} ad={s.ad} />
                </button>
              ))}
            </div>
          </fieldset>
        )}
        <Field label="Ya da laffogato.net görsel adresi" className="mt-4">
          <Input value={adres} onChange={(e) => setAdres(e.target.value)} inputMode="url" placeholder="https://laffogato.net/…" />
        </Field>
        {(simdiki || secilen) && (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="mt-3"
            icon={<ImageOff className="size-4" />}
            onClick={() => {
              setSecilen(null);
              setAdres('');
            }}
          >
            Görseli kaldır
          </Button>
        )}
        <p className={cn('mt-4', NOT)}>Görsel kasaya Uzaktan’dan komutla gider; kasada ürün kartında ve müşteri ekranında görünür</p>
        <FormHatasi hata={hata} />
      </form>
    </Modal>
  );
}
