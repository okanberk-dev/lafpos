import { useQueries } from '@tanstack/react-query';
import { useRef, useState } from 'react';
import { duzenleyiciOf, fiyatSatiri, type KontrolMenuPaneli, type PanelKalem, panelKalemiBul } from '@shared/panel-fiyat';
import { type ParaBicimi, paraBicimi } from '@shared/money';
import { subeEtiketiOf } from '@shared/uzaktan-sube';
import { Notice } from '@/components/ui/misc';
import { errorMessage } from '@/lib/api';
import { cn } from '@/lib/cn';
import { useDilDegeri } from '@/lib/dil';
import { useUzaktanT } from '@/lib/magaza-dili';
import { kalemNedeni, kapaliNedeni } from '@/lib/fiyat-metni';
import { dukkanAcilisSorgusu, dukkanPaneliSorgusu, kontrolMenuSorgusu } from '@/lib/kontrol';
import { REMOTE, type RemoteShop } from '@/lib/remote';
import { fold } from '@/lib/shell';
import { FiyatPenceresi } from './FiyatPenceresi';
import { NEDEN } from './ortak';
import { gecerliDurum, kasaCevrimici, type UrunSatiri, urunSatirlari, yanYanaSatirlar } from './yardimci';

/** Bir şubenin sütunu: kasanın açılış verisi, panelin okuması ve oturumun o kasadaki rolü (hepsi o kurulumun başlığıyla) */
interface Sutun {
  shop: RemoteShop;
  ad: string;
  urunler: UrunSatiri[];
  menu: KontrolMenuPaneli | null;
  /** Panel yolu kapalıysa ya da okunamadıysa nedeni */
  neden: string | null;
  sahip: boolean;
  kasaAcik: boolean;
  panelSube: string | null;
  siteBagli: boolean;
  /** Şubenin para biçimi (kasanın açılış verisindeki profilden; profil yoksa Türk lirası); fiyat penceresi de bununla okur */
  para: ParaBicimi;
}

/**
 * Şubeler yan yana (Uzaktan dalga 2; sahibin 5 Ara isteği "iki şube tek pencerede"). Her şubenin ürünü kendi sütununda:
 * kasadaki fiyat, panelde şu an farklıysa panelinki ve bekleyen (zamanlı) satır. Ürünler site ya da panel kimliğiyle
 * eşlenir (`subeAnahtari`): kasada açılmış ürün yalnız kendi şubesinin sütununda görünür, adı aynı olsa da eşlenmez.
 *
 * Şubeler karışmasın diye: her sütun kendi kurulumunun başlığıyla okunur ve yazar (`dukkan`, `hedef` o kurulum), pencere
 * başlığında şube adı yazar, sütunun adı panelin şube adıdır. İki kasa panelde aynı şubeyi gösteriyorsa (kurulum hatası)
 * yan yana düzenleme kapanır. Kasada açılmış ürünün fiyatı burada değişmez (o şubenin kendi listesinden, komutla).
 *
 * Her sütun kendi şubesinin parasıyla yazar (KP-11/2; kasanın açılış verisindeki profil): Türk lirasıyla çalışan şubenin
 * yanında şilinli şube kendi biçimiyle görünür. Fiyat penceresi sütunun parasını alır (KP-11/4): para birimi seçili
 * şubeninkinden başka olan sütun da burada yazılır, kutu o şubenin biçimiyle okunur ("5,000" şilinli sütunda beş bin
 * şilin). Profilsiz şubelerde (hepsi Türk lirası) bugünkü gibi
 */
export function SubelerYanYana({ subeler, ara }: { subeler: readonly RemoteShop[]; ara: string }) {
  const t = useUzaktanT();
  const dil = useDilDegeri();
  const boots = useQueries({ queries: subeler.map((s) => ({ ...dukkanAcilisSorgusu(s.id), enabled: REMOTE })) });
  const paneller = useQueries({ queries: subeler.map((s) => ({ ...dukkanPaneliSorgusu(s.id), enabled: REMOTE, refetchInterval: 60_000 })) });
  const menuler = useQueries({
    queries: subeler.map((s, i) => ({ ...kontrolMenuSorgusu(s.id, boots[i]?.data?.integrations.panel?.sube ?? null, s.id), enabled: REMOTE && !!boots[i]?.data })),
  });
  const now = Date.now();

  const sutunlar: Sutun[] = subeler.map((shop, i) => {
    const b = boots[i]?.data;
    const p = paneller[i]?.data;
    const m = menuler[i];
    const okuma = m?.data;
    const neden = !b
      ? boots[i]?.isError
        ? t('kontrol.yanyana.kasaOkunamadi', { hata: errorMessage(boots[i]!.error, dil) })
        : t('kontrol.yanyana.okunuyor')
      : !okuma
        ? m?.isError
          ? t('kontrol.menu.okunamadi', { hata: errorMessage(m.error, dil) })
          : t('kontrol.yanyana.fiyatlarOkunuyor')
        : okuma.ok
          ? p?.ben.rol === 'izleyici'
            ? t('kontrol.menu.yalnizGorme')
            : p?.demo
              ? t('kontrol.menu.ornekFiyat')
              : null
          : kapaliNedeni(okuma, dil);
    const cevrimici = kasaCevrimici(p?.kasa?.sonGorulme, now);
    const para = paraBicimi(b?.profil ?? null);
    return {
      shop,
      ad: okuma?.ok ? okuma.subeAdi : subeEtiketiOf(shop, dil),
      urunler: b ? urunSatirlari(b) : [],
      menu: okuma?.ok ? okuma : null,
      neden,
      sahip: p?.ben.rol === 'sahip',
      kasaAcik: cevrimici && gecerliDurum(p?.durum)?.gun !== null && p?.kasa?.gunAcik !== false,
      panelSube: b?.integrations.panel?.sube ?? null,
      siteBagli: !!b?.integrations.laffogatoUrl,
      para,
    };
  });

  // İki kasa panelde aynı şubeyi gösteriyorsa fiyatlar karışır: yan yana yazım kapanır (her kasa kendi listesinden)
  const okunan = sutunlar.filter((s) => s.menu).map((s) => s.menu!.sube);
  const ayniSube = new Set(okunan).size !== okunan.length;

  const satirlar = yanYanaSatirlar(sutunlar.map((s) => ({ kasa: s.shop.id, urunler: s.urunler })));
  const k = fold(ara.trim());
  const gorunen = k ? satirlar.filter((r) => fold(r.ad).includes(k) || Object.values(r.urunler).some((u) => fold(u.ad).includes(k))) : satirlar;

  // Açık pencere: hangi şube, hangi ürün. Okuma bir kez tutmazsa pencere son okumayla kalır (MenuSekmesi'yle aynı)
  const [acik, setAcik] = useState<{ kasa: string; urun: string } | null>(null);
  const son = useRef<{ kasa: string; urun: string; menu: KontrolMenuPaneli; kalem: PanelKalem } | null>(null);
  const acikSutun = acik ? sutunlar.find((s) => s.shop.id === acik.kasa) : undefined;
  const acikUrun = acik && acikSutun ? acikSutun.urunler.find((u) => u.id === acik.urun) : undefined;
  const taze = acikUrun && acikSutun?.menu ? panelKalemiBul(acikUrun, acikSutun.menu.kalemler) : null;
  if (!acik || !acikUrun) son.current = null;
  else if (taze && acikSutun?.menu) son.current = { kasa: acik.kasa, urun: acik.urun, menu: acikSutun.menu, kalem: taze };
  const pencere = acik && son.current?.kasa === acik.kasa && son.current.urun === acik.urun ? son.current : null;

  const sutunSayisi = { gridTemplateColumns: `repeat(${sutunlar.length}, minmax(0, 1fr))` };

  return (
    <>
      <p className={cn('border-b border-[var(--admin-divider)] px-5 py-2.5', NEDEN)}>
        {t('kontrol.yanyana.aciklama')}
      </p>
      {ayniSube && (
        <div className="border-b border-[var(--admin-divider)] px-5 py-3">
          <Notice tone="danger" title={t('kontrol.yanyana.kapali')}>
            {t('kontrol.yanyana.ayniSube')}
          </Notice>
        </div>
      )}
      {/* Sütun başlıkları: şubenin adı ve (varsa) neden */}
      <div className="sticky top-0 z-[1] grid gap-2 border-b border-[var(--admin-divider)] bg-surface-2 px-5 py-2" style={sutunSayisi}>
        {sutunlar.map((s) => (
          <div key={s.shop.id} className="min-w-0">
            <p className="truncate text-[13px] font-semibold text-ink">{s.ad}</p>
            {s.neden && <p className="text-pretty text-[11px] leading-4 text-muted">{s.neden}</p>}
          </div>
        ))}
      </div>
      {gorunen.length === 0 ? (
        <p className={cn('px-5 py-6 text-center', NEDEN)}>{k ? t('kontrol.yanyana.eslesenYok', { q: ara.trim() }) : t('kontrol.yanyana.urunlerOkunuyor')}</p>
      ) : (
        <ul className="divide-y divide-[var(--admin-divider)]">
          {gorunen.map((r) => (
            <li key={r.anahtar} className="px-5 py-2">
              <p className="truncate text-sm font-medium text-ink">{r.ad}</p>
              <p className="text-xs text-muted">{r.kategori}</p>
              <div className="mt-1 grid gap-2" style={sutunSayisi}>
                {sutunlar.map((s) => {
                  const u = r.urunler[s.shop.id];
                  if (!u) {
                    return (
                      <span key={s.shop.id} className="text-xs text-muted">
                        {t('kontrol.yanyana.buSubedeYok')}
                      </span>
                    );
                  }
                  const yerel = duzenleyiciOf(u) === 'kasa';
                  const kalem = !yerel && s.menu ? panelKalemiBul(u, s.menu.kalemler) : null;
                  const f = kalem ? fiyatSatiri(u, kalem, s.kasaAcik, now, s.para, dil) : null;
                  const kapali = ayniSube ? t('kontrol.yanyana.kapali') : yerel ? t('kontrol.yanyana.kasadaAcilmis') : s.neden ? s.neden : !kalem ? t('kontrol.yanyana.karsiligiYok') : kalem.can !== true ? kalemNedeni(kalem.can, dil) : null;
                  const fiyat = u.fiyatL != null ? `${s.para.tlShort(u.fiyat)} / ${s.para.tlShort(u.fiyatL)}` : s.para.tlShort(u.fiyat);
                  const icerik = (
                    <>
                      <span className={cn('tabular block text-sm font-medium', u.satista ? 'text-ink-2' : 'text-muted')}>{fiyat}</span>
                      {!u.satista && <span className="block text-[11px] font-semibold text-[var(--admin-danger-ink)]">{t('kontrol.menu.tukendi')}</span>}
                      {f?.paneldeSimdi && <span className="block text-pretty text-[11px] leading-4 text-muted">{f.paneldeSimdi}</span>}
                      {f?.bekleyen && <span className="block text-pretty text-[11px] leading-4 text-muted">{f.bekleyen}</span>}
                      {yerel && <span className="block text-[11px] leading-4 text-muted">{t('kontrol.yanyana.yalnizBuKasada')}</span>}
                    </>
                  );
                  return kapali ? (
                    <span key={s.shop.id} className="min-w-0" title={kapali}>
                      {icerik}
                    </span>
                  ) : (
                    <button
                      key={s.shop.id}
                      type="button"
                      onClick={() => {
                        void menuler[sutunlar.indexOf(s)]?.refetch();
                        setAcik({ kasa: s.shop.id, urun: u.id });
                      }}
                      aria-label={t('kontrol.yanyana.fiyatiDegistir', { ad: u.ad, sube: s.ad })}
                      className="min-h-11 min-w-0 rounded-lg px-1 text-left underline-offset-4 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--focus)]"
                    >
                      {icerik}
                    </button>
                  );
                })}
              </div>
            </li>
          ))}
        </ul>
      )}
      {acikUrun && acikSutun && pencere && (
        <FiyatPenceresi
          key={`${acikSutun.shop.id}:${acikUrun.id}`}
          urun={acikUrun}
          kalem={pencere.kalem}
          menu={pencere.menu}
          duzenleyici={duzenleyiciOf(acikUrun)}
          siteBagli={acikSutun.siteBagli}
          kasaAcik={acikSutun.kasaAcik}
          hedef={acikSutun.shop.id}
          panelSube={acikSutun.panelSube}
          sahip={acikSutun.sahip}
          dukkan={acikSutun.shop.id}
          para={acikSutun.para}
          onClose={() => setAcik(null)}
        />
      )}
    </>
  );
}
