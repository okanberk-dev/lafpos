import { useEffect, useState } from 'react';
import { uyariAnahtari, uyariKoduMu } from '@shared/uyari-kodlari';
import { cn } from '@/lib/cn';
import { useDilDegeri } from '@/lib/dil';
import { useMagazaT } from '@/lib/magaza-dili';
import { tarihSaat } from '@/lib/rapor-bicim';
import { type SonUyari, useSonUyarilar } from '@/lib/son-uyarilar';
import { Button } from './ui/Button';
import { KodSatiri } from './ui/Kopyala';
import { Card } from './ui/misc';

/**
 * Son uyarılar (28 Aralık 2026; src/lib/son-uyarilar.ts): bu cihazda son 24 saatte çıkan kodlu uyarılar, Yardım'ın üstünde.
 * Bildirim kapandıysa kodu buradan bulunur; satırdaki "Kopyala" geliştiriciye gidecek metni alır. Uyarı yoksa çizilmez
 */
export function SonUyarilarKarti({ className }: { className?: string }) {
  const t = useMagazaT();
  const { liste, yenile, temizle } = useSonUyarilar();
  useEffect(yenile, [yenile]);
  if (!liste.length) return null;
  return (
    <Card title={t('sonUyari.baslik')} subtitle={t('sonUyari.alt')} actions={<Button size="sm" variant="ghost" onClick={temizle}>{t('sonUyari.temizle')}</Button>} className={className}>
      <SonUyarilarListesi liste={liste} />
    </Card>
  );
}

/** İlk bakışta görünen satır: sorular listenin altında kaybolmasın */
const ILK = 3;

/** Listenin satırları (dışa açık: testler sunucuda çizer) */
export function SonUyarilarListesi({ liste }: { liste: SonUyari[] }) {
  const t = useMagazaT();
  const dil = useDilDegeri();
  const [hepsi, setHepsi] = useState(false);
  return (
    <>
      <ul data-son-uyarilar className="divide-y divide-line px-4 pb-2 sm:px-5">
        {(hepsi ? liste : liste.slice(0, ILK)).map((u) => (
          <li key={`${u.kod}-${u.at}-${u.kayit ?? ''}`} className="flex flex-col gap-x-4 py-2 sm:flex-row sm:items-center">
            <div className="min-w-0 flex-1">
              <p className="text-sm font-medium text-ink">{t(uyariAnahtari(u.kod, 'baslik'))}</p>
              <p className="tabular text-[13px] text-muted">{tarihSaat(u.at, dil)}</p>
            </div>
            <KodSatiri uyari={{ kod: u.kod, kayit: u.kayit, at: u.at, yol: u.yol, surum: u.surum, gecmis: 'bu-cihaz' }} className="shrink-0" />
          </li>
        ))}
      </ul>
      {!hepsi && liste.length > ILK && (
        <div className="px-3 pb-3 sm:px-4">
          <Button size="sm" variant="ghost" onClick={() => setHepsi(true)}>
            {t('sonUyari.tumu', { sayi: liste.length })}
          </Button>
        </div>
      )}
    </>
  );
}

/** Aranan kodun açıklaması. Panelin kodu (P) panelde anlatılır; listede olmayan kod bilinmediğini söyler */
export function KodKarti({ kod, className }: { kod: string; className?: string }) {
  const t = useMagazaT();
  const bilinen = uyariKoduMu(kod) ? kod : null;
  return (
    <Card title={t('uyariKod.arama', { kod })} className={cn('max-w-2xl', className)}>
      <div role="status" data-kod-karti={kod} className="space-y-2 px-4 pb-4 pt-1 text-sm leading-6 text-ink-2 sm:px-5">
        {bilinen ? (
          <>
            <p className="font-semibold text-ink">{t(uyariAnahtari(bilinen, 'baslik'))}</p>
            <p>{t(uyariAnahtari(bilinen, 'neden'))}</p>
            <p>{t(uyariAnahtari(bilinen, 'yap'))}</p>
          </>
        ) : (
          <p>{t(kod.startsWith('P-') ? 'uyariKod.panelKodu' : 'uyariKod.aramaYok', { kod })}</p>
        )}
      </div>
    </Card>
  );
}
