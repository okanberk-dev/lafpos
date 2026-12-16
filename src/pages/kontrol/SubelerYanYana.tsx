import { useQueries } from '@tanstack/react-query';
import { useRef, useState } from 'react';
import { duzenleyiciOf, fiyatSatiri, type KontrolMenuPaneli, type PanelKalem, panelKalemiBul } from '@shared/panel-fiyat';
import { type ParaBicimi, paraAyari, paraBicimi } from '@shared/money';
import { subeEtiketiOf } from '@shared/uzaktan-sube';
import { Notice } from '@/components/ui/misc';
import { errorMessage } from '@/lib/api';
import { cn } from '@/lib/cn';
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
  /** Şubenin para biçimi (kasanın açılış verisindeki profilden; profil yoksa Türk lirası) */
  para: ParaBicimi;
  /**
   * Para birimi ekranınkinden (seçili şubenin parasından) başka: sütun kendi biçimiyle görünür ama burada yazılmaz; fiyat o
   * şube seçiliyken değişir (fiyat penceresi ekranın biçimiyle okur)
   */
  baskaPara: boolean;
}

/** Sütunun para birimi ekranınkinden başkaysa hücrenin nedeni ve sütun başlığının notu */
const BASKA_PARA = 'Başka para biriminde: şubeyi seçip değiştirin';
const ayniBicim = (a: ParaBicimi, b: ParaBicimi) => a.paraBirimi === b.paraBirimi && a.yerel === b.yerel && a.kesir === b.kesir;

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
 * yanında şilinli şube kendi biçimiyle görünür. Para birimi ekranınkinden (seçili şubenin parasından) başka olan sütun
 * burada yazılmaz: fiyat o şube seçiliyken değişir. Profilsiz şubelerde (hepsi Türk lirası) bugünkü gibi
 */
export function SubelerYanYana({ subeler, ara }: { subeler: readonly RemoteShop[]; ara: string }) {
  const boots = useQueries({ queries: subeler.map((s) => ({ ...dukkanAcilisSorgusu(s.id), enabled: REMOTE })) });
  const paneller = useQueries({ queries: subeler.map((s) => ({ ...dukkanPaneliSorgusu(s.id), enabled: REMOTE, refetchInterval: 60_000 })) });
  const menuler = useQueries({
    queries: subeler.map((s, i) => ({ ...kontrolMenuSorgusu(s.id, boots[i]?.data?.integrations.panel?.sube ?? null, s.id), enabled: REMOTE && !!boots[i]?.data })),
  });
  const now = Date.now();
  const ekranPara = paraAyari();

  const sutunlar: Sutun[] = subeler.map((shop, i) => {
    const b = boots[i]?.data;
    const p = paneller[i]?.data;
    const m = menuler[i];
    const okuma = m?.data;
    const neden = !b
      ? boots[i]?.isError
        ? `Kasa okunamadı: ${errorMessage(boots[i]!.error)}`
        : 'Okunuyor…'
      : !okuma
        ? m?.isError
          ? `Asil yönetim panelinden fiyatlar okunamadı: ${errorMessage(m.error)}`
          : 'Fiyatlar okunuyor…'
        : okuma.ok
          ? p?.ben.rol === 'izleyici'
            ? 'Yalnız görme yetkiniz var'
            : p?.demo
              ? 'Örnek görünüm: fiyat değiştirilmez'
              : null
          : okuma.neden;
    const cevrimici = kasaCevrimici(p?.kasa?.sonGorulme, now);
    const para = paraBicimi(b?.profil ?? null);
    return {
      shop,
      ad: okuma?.ok ? okuma.subeAdi : subeEtiketiOf(shop),
      urunler: b ? urunSatirlari(b) : [],
      menu: okuma?.ok ? okuma : null,
      neden,
      sahip: p?.ben.rol === 'sahip',
      kasaAcik: cevrimici && gecerliDurum(p?.durum)?.gun !== null && p?.kasa?.gunAcik !== false,
      panelSube: b?.integrations.panel?.sube ?? null,
      siteBagli: !!b?.integrations.laffogatoUrl,
      para,
      baskaPara: !ayniBicim(para, ekranPara),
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
        Her sütun bir şubenin fiyatı: kasadaki fiyat, panelde farklıysa panelinki ve bekleyen fiyat. Dokunduğunuz hücre yalnız o şubeye yazılır
      </p>
      {ayniSube && (
        <div className="border-b border-[var(--admin-divider)] px-5 py-3">
          <Notice tone="danger" title="Yan yana düzenleme kapalı">
            İki kasa Asil yönetim panelinde aynı şubeyi gösteriyor; fiyatlar karışmasın diye her şubeyi kendi listesinden değiştirin
          </Notice>
        </div>
      )}
      {/* Sütun başlıkları: şubenin adı ve (varsa) neden */}
      <div className="sticky top-0 z-[1] grid gap-2 border-b border-[var(--admin-divider)] bg-surface-2 px-5 py-2" style={sutunSayisi}>
        {sutunlar.map((s) => (
          <div key={s.shop.id} className="min-w-0">
            <p className="truncate text-[13px] font-semibold text-ink">{s.ad}</p>
            {(s.neden || s.baskaPara) && <p className="text-pretty text-[11px] leading-4 text-muted">{s.neden ?? BASKA_PARA}</p>}
          </div>
        ))}
      </div>
      {gorunen.length === 0 ? (
        <p className={cn('px-5 py-6 text-center', NEDEN)}>{k ? `“${ara.trim()}” ile eşleşen ürün yok` : 'Ürünler okunuyor…'}</p>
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
                        Bu şubede yok
                      </span>
                    );
                  }
                  const yerel = duzenleyiciOf(u) === 'kasa';
                  const kalem = !yerel && s.menu ? panelKalemiBul(u, s.menu.kalemler) : null;
                  const f = kalem ? fiyatSatiri(u, kalem, s.kasaAcik, now, s.para) : null;
                  const kapali = ayniSube ? 'Yan yana düzenleme kapalı' : yerel ? 'Kasada açılmış: o şubenin listesinden değişir' : s.neden ? s.neden : s.baskaPara ? BASKA_PARA : !kalem ? 'Panelde bu şubede karşılığı yok' : kalem.can !== true ? kalem.can : null;
                  const fiyat = u.fiyatL != null ? `${s.para.tlShort(u.fiyat)} / ${s.para.tlShort(u.fiyatL)}` : s.para.tlShort(u.fiyat);
                  const icerik = (
                    <>
                      <span className={cn('tabular block text-sm font-medium', u.satista ? 'text-ink-2' : 'text-muted')}>{fiyat}</span>
                      {!u.satista && <span className="block text-[11px] font-semibold text-[var(--admin-danger-ink)]">Tükendi</span>}
                      {f?.paneldeSimdi && <span className="block text-pretty text-[11px] leading-4 text-muted">{f.paneldeSimdi}</span>}
                      {f?.bekleyen && <span className="block text-pretty text-[11px] leading-4 text-muted">{f.bekleyen}</span>}
                      {yerel && <span className="block text-[11px] leading-4 text-muted">Yalnız bu kasada</span>}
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
                      aria-label={`Fiyatı değiştir: ${u.ad}, ${s.ad} şubesi`}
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
          onClose={() => setAcik(null)}
        />
      )}
    </>
  );
}
