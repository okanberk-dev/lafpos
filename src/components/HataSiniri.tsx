import { Component, type ReactNode, useEffect, useState } from 'react';
import { cevir, magazaAnahtari } from '@shared/dil';
import { uyariAnahtari } from '@shared/uyari-kodlari';
import { useT, varsayilanDil } from '@/lib/dil';
import { hatayiBildir } from '@/lib/hata-kaydi';
import { musteriEkrani, UZAKTAN } from '@/lib/ortam';
import { sonUyariEkle } from '@/lib/son-uyarilar';
import { etkinMagaza } from '@/lib/sunucu-metni';
import { uyariSinifi } from '@/lib/uyari-sinifi';
import { AcilisEkrani } from './Acilis';
import { Button } from './ui/Button';
import { KodSatiri } from './ui/Kopyala';
import { ErrorState } from './ui/misc';

/**
 * Hata sınırı (28 Aralık 2026): çizilirken hata veren ekran bütün uygulamayı boş beyaz sayfaya çeviriyordu. Artık ne
 * olduğu, satışların durduğu ve ne yapılacağı yazar (K-901; inmeyen parça dosyasında kendi kodu); hata kaydına gider.
 * İki yerde: kabuğun içinde (menü ve öteki ekranlar çalışır; başka ekrana geçince kendini sıfırlar) ve `kok`te.
 * Müşterinin gördüğü ekranda neden ve kod yazmaz, ekran kendiliğinden yeniden açılır
 */
export class HataSiniri extends Component<{ kok?: boolean; resetKey?: string; children: ReactNode }, { hata: { e: unknown; at: number } | null; kayit: number | null }> {
  override state: { hata: { e: unknown; at: number } | null; kayit: number | null } = { hata: null, kayit: null };

  static getDerivedStateFromError(e: unknown) {
    return { hata: { e, at: Date.now() }, kayit: null };
  }

  override componentDidCatch(e: unknown) {
    void hatayiBildir(e).then((kayit) => {
      if (this.state.hata?.e === e) this.setState({ kayit });
    });
  }

  override componentDidUpdate(onceki: { resetKey?: string }) {
    if (this.state.hata && onceki.resetKey !== this.props.resetKey) this.setState({ hata: null, kayit: null });
  }

  override render() {
    const { hata, kayit } = this.state;
    if (!hata) return this.props.children;
    if (musteriEkrani()) return <MusteriHatasi />;
    return <EkranHatasi hata={hata.e} at={hata.at} kayit={kayit} kok={this.props.kok} />;
  }
}

/** Uygulamanın kökü (tarayıcı demosunda `/demo/`) */
const anaEkran = () => window.location.assign(import.meta.env.BASE_URL);

function EkranHatasi({ hata, at, kayit, kok }: { hata: unknown; at: number; kayit: number | null; kok?: boolean }) {
  const t = useT();
  const kod = uyariSinifi(hata)?.kod ?? (UZAKTAN ? 'U-900' : 'K-901');
  useEffect(() => sonUyariEkle({ kod, kayit }, at), [kod, kayit, at]);
  const taninmayan = kod === 'K-901' || kod === 'U-900';
  const baslik = t(taninmayan ? 'hataSiniri.baslik' : magazaAnahtari(uyariAnahtari(kod, 'baslik'), etkinMagaza()));
  const metin = t(taninmayan ? (UZAKTAN ? 'hataSiniri.uzaktanMetin' : 'hataSiniri.metin') : magazaAnahtari(uyariAnahtari(kod, 'yap'), etkinMagaza()));
  const uyari = { kod, kayit, at };
  if (kok) {
    return (
      <AcilisEkrani
        hata={{
          baslik,
          metin,
          kod: <KodSatiri uyari={uyari} ortali />,
          eylem: (
            <>
              <Button variant="primary" size="lg" onClick={() => window.location.reload()}>
                {t('hataSiniri.yenile')}
              </Button>
              <Button size="lg" variant="ghost" onClick={anaEkran}>
                {t('hataSiniri.anaEkran')}
              </Button>
            </>
          ),
        }}
      />
    );
  }
  return (
    <ErrorState
      large
      title={baslik}
      uyari={uyari}
      className="min-h-[60dvh]"
      action={
        <>
          <Button variant="primary" onClick={() => window.location.reload()}>
            {t('hataSiniri.yenile')}
          </Button>
          <Button variant="ghost" onClick={anaEkran}>
            {t('hataSiniri.anaEkran')}
          </Button>
        </>
      }
    >
      {metin}
    </ErrorState>
  );
}

/** Müşterinin gördüğü ekran şubenin dilinde ve nedensiz; bir dakikada bir kendiliğinden yeniden açılır */
function MusteriHatasi() {
  const [dil] = useState(varsayilanDil);
  useEffect(() => {
    const sayac = setTimeout(() => window.location.reload(), 60_000);
    return () => clearTimeout(sayac);
  }, []);
  return (
    <div className="grid min-h-dvh place-items-center bg-bg px-6 text-center">
      <p className="font-headline text-2xl font-bold text-ink">{cevir(dil, 'hataSiniri.musteri')}</p>
    </div>
  );
}
