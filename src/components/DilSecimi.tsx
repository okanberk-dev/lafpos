import { cn } from '@/lib/cn';
import { type Dil, useDil, useDilDegeri, useT } from '@/lib/dil';
import { Segmented } from './ui/Field';

/** Dilin kendi adı: seçenek kendi dilinde okunur (ekran okuyucu "TR Türkçe", "EN English") */
const SECENEKLER: { value: Dil; kisa: string; ad: string }[] = [
  { value: 'tr', kisa: 'TR', ad: 'Türkçe' },
  { value: 'en', kisa: 'EN', ad: 'English' },
];

/**
 * Arayüz dili: "TR | EN" segmenti (giriş ekranı ve Araçlar çekmecesi). Seçim bu cihazda saklanır ve anında uygulanır,
 * sayfa yenilenmez. Her seçenek fareyle de en az 44 px (kasa ekranı dokunmatik de olabilir)
 */
export function DilSecimi({ className, odakBirak }: { className?: string; odakBirak?: boolean }) {
  const t = useT();
  const dil = useDilDegeri();
  const setDil = useDil((s) => s.setDil);
  return (
    <Segmented<Dil>
      label={t('dil.etiket')}
      value={dil}
      onChange={(d) => {
        setDil(d);
        // Giriş ekranında: seçilen düğme odakta kalmasın, klavyedeki Enter PIN'i göndersin (LoginPage)
        if (odakBirak && document.activeElement instanceof HTMLElement) document.activeElement.blur();
      }}
      className={cn('[&>button]:min-h-11 [&>button]:min-w-11', className)}
      options={SECENEKLER.map((o) => ({
        value: o.value,
        label: (
          <>
            {o.kisa}
            <span lang={o.value} className="sr-only">
              {' '}
              {o.ad}
            </span>
          </>
        ),
      }))}
    />
  );
}
