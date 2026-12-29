import { MonitorUp } from 'lucide-react';
import { TabletAdresi } from '@/components/display/TabletAdresi';
import { Button } from '@/components/ui/Button';
import { Segmented, Toggle } from '@/components/ui/Field';
import { Modal } from '@/components/ui/Modal';
import { appUrl } from '@/lib/demo';
import { useT } from '@/lib/dil';
import { type EkranAdi, ekranAdiniHatirla, hatirlananEkranAdi, KASA_PC, musteriEkraniYolu, musteriPencereAdi, sendDisplay } from '@/lib/display';

/**
 * Mağaza satış ekranı › İşlemler › Müşteri ekranı (KS17; açık E): bu cihazdaki satışlar müşteri ekranına yansısın mı,
 * hangisine. Kafedeki pencerenin (OrderPage) aynısı, mağaza sözüyle ve sözlükten: anahtar açılınca son seçilen ekran
 * (`hatirlananEkranAdi`), kapatılınca ekran önce karşılamaya döner; tablet ya da telefon "Kasa" ile "Kasa 2" arasında seçer
 * (iki kasa aynı ekranı ezmez), ekran değişince eskisi boşa döner. Kasa bilgisayarı ikinci monitörüne yansıtır: orada
 * seçici yok. Yansıtılan ekranın adı satış ekranının durumudur (`code`, `onCode`): açılan ekran o satışta yansımaya başlar
 */
export function MusteriEkraniPenceresi({ open, onClose, code, onCode }: { open: boolean; onClose: () => void; code: string; onCode: (v: string) => void }) {
  const t = useT();
  return (
    <Modal open={open} onClose={onClose} title={t('perakende.musteriEkrani')} subtitle={t('perakende.musteriEkraniAlt')} size="sm">
      <div className="space-y-4 p-5">
        <Toggle
          checked={!!code}
          onChange={(v) => {
            if (!v) sendDisplay(code, { kind: 'idle' });
            onCode(v ? hatirlananEkranAdi() : '');
          }}
          label={t('perakende.musteriEkraniYansit')}
        />
        {!!code && !KASA_PC && (
          <div className="space-y-1.5">
            <Segmented<EkranAdi>
              wrap
              label={t('musteriEkrani.ad')}
              value={code === 'kasa-2' ? 'kasa-2' : 'kasa'}
              onChange={(v) => {
                if (v === code) return;
                // Eski ekran boşa döner: iki ekranda aynı satış kalmasın
                sendDisplay(code, { kind: 'idle' });
                ekranAdiniHatirla(v);
                onCode(v);
              }}
              options={[
                { value: 'kasa', label: t('musteriEkrani.kasa') },
                { value: 'kasa-2', label: t('musteriEkrani.kasa2') },
              ]}
            />
            <p className="text-pretty text-xs text-muted">{t('musteriEkrani.adIpucu')}</p>
          </div>
        )}
        <Button block icon={<MonitorUp className="size-4" />} onClick={() => window.open(appUrl(musteriEkraniYolu(code)), musteriPencereAdi(code))}>
          {t('perakende.musteriEkraniAc')}
        </Button>
        <TabletAdresi metin="perakende.musteriEkraniAdres" code={code} />
      </div>
    </Modal>
  );
}
