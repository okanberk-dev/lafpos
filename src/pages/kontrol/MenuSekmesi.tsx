import { useQuery } from '@tanstack/react-query';
import { PackageSearch, Pencil } from 'lucide-react';
import { useMemo, useRef, useState } from 'react';
import type { KontrolGecmisi } from '@shared/kontrol';
import { tlCompact, tlShort } from '@shared/money';
import { duzenleyiciOf, fiyatSatiri, type FiyatSatiri, KAYNAK_IPUCU, type KontrolMenuPaneli, type PanelKalem, panelKalemiBul, PANELDE_KARSILIGI_YOK } from '@shared/panel-fiyat';
import { ANA_SUBE_TUKENDI_NOTU } from '@shared/tukendi';
import { Button } from '@/components/ui/Button';
import { SearchInput, Segmented, Select, Toggle } from '@/components/ui/Field';
import { Card, EmptyState } from '@/components/ui/misc';
import { errorMessage } from '@/lib/api';
import { useBoot } from '@/lib/boot';
import { cn } from '@/lib/cn';
import { useTick } from '@/lib/hooks';
import { fold } from '@/lib/shell';
import { kontrolMenuSorgusu } from '@/lib/kontrol';
import { REMOTE } from '@/lib/remote';
import { joinMeta } from '@/lib/text';
import { toast } from '@/lib/toast';
import { FiyatPenceresi } from './FiyatPenceresi';
import { MenuDuzeni } from './MenuDuzeni';
import { BekliyorRozeti, NEDEN, type SekmeProps } from './ortak';
import { bekleyenNotu, iptalNedeni, kasaCevrimici, menuPaylasilan, niyetKilidi, PAYLASILAN_NOTU, satisGorunumu, satisTabani, secenekGruplari, sonNiyet, sonNiyetKomutu, urunSatirlari } from './yardimci';

type Liste = 'urun' | 'secenek';

/**
 * Menü: ürün ve seçeneklerde Satışta / Tükendi (Tükenen ürünler penceresinin uzaktaki hâli). Liste uzaktan özetin
 * açılış verisinden; anahtar `urun.satis` ya da `secenek.satis` komutu koyar, adı özet için istekle gider. Bekleyen
 * istek ve kasada uygulanıp özete henüz yansımamış işlem satırda görünür (yardimci.ts `satisGorunumu`). Bekleyen istek
 * anahtarı kilitlemez: yeniden basmak son niyeti uygular (yardimci.ts `sonNiyet`; kasaya gitmemiş istek iptal edilir,
 * gitmişse ters istek kuyruğa girer)
 */
export function MenuSekmesi({ panel, durum, genel, neden, bekleyen, uygulanan, gonder, geriAl, dukkan }: SekmeProps) {
  const boot = useBoot();
  const now = useTick(30_000);
  const [liste, setListe] = useState<Liste>('urun');
  const [q, setQ] = useState('');
  const [kategori, setKategori] = useState('');
  const [mesgul, setMesgul] = useState<string | null>(null);
  const urunler = useMemo(() => urunSatirlari(boot), [boot]);
  const gruplar = useMemo(() => secenekGruplari(boot), [boot]);
  const kategoriler = useMemo(() => {
    const seen = new Map<string, string>();
    for (const u of urunler) if (!seen.has(u.kategoriId)) seen.set(u.kategoriId, u.kategori);
    return [...seen];
  }, [urunler]);
  const k = fold(q.trim());
  const secenekListesi = liste === 'secenek' && gruplar.length > 0;
  const gorunenUrunler = urunler.filter((u) => (!kategori || u.kategoriId === kategori) && (!k || fold(u.ad).includes(k)));
  const gorunenGruplar = gruplar
    .map((g) => ({ ...g, secenekler: !k || fold(g.ad).includes(k) ? g.secenekler : g.secenekler.filter((s) => fold(s.ad).includes(k)) }))
    .filter((g) => g.secenekler.length > 0);
  const urunNeden = neden('urun.satis');
  const secenekNeden = neden('secenek.satis');
  const durumu = (anahtar: string, asil: boolean) => satisGorunumu(anahtar, asil, bekleyen, uygulanan);
  const tukenenUrun = urunler.filter((u) => !durumu(`urun:${u.id}`, u.satista).satista).length;
  const tukenenSecenek = gruplar.reduce((n, g) => n + g.secenekler.filter((s) => !durumu(`secenek:${s.id}`, s.satista).satista).length, 0);

  const cevrimici = kasaCevrimici(panel.kasa?.sonGorulme, now);
  // Fiyat (K5): siteden ya da panelden gelen ürünün fiyatı Asil yönetim panelinden okunur ve oraya yazılır. Kasa kapalı:
  // çevrimdışı ya da günü kapalı (kasa o zaman fiyatı açılınca alır)
  const panelSube = boot.integrations.panel?.sube ?? null;
  const fiyatlar = useQuery({ ...kontrolMenuSorgusu(panel.kurulum, panelSube), enabled: REMOTE });
  const menu = fiyatlar.data;
  const kasaAcik = cevrimici && durum?.gun !== null && panel.kasa?.gunAcik !== false;
  const panelKipi = boot.integrations.menuKipi === 'karma' || boot.integrations.menuKipi === 'panel';
  const siteBagli = !!boot.integrations.laffogatoUrl;
  const [fiyatUrunu, setFiyatUrunu] = useState<string | null>(null);
  const fiyatNedeni = !REMOTE
    ? 'Fiyat AsilPOS Uzaktan’dan değişir'
    : panel.demo
      ? 'Örnek görünüm: fiyat değiştirilmez'
      : panel.ben.rol === 'izleyici'
        ? 'Yalnız görme yetkiniz var'
        : !menu
          ? fiyatlar.isError
            ? `Asil yönetim panelinden fiyatlar okunamadı: ${errorMessage(fiyatlar.error)}`
            : 'Asil yönetim panelinden fiyatlar okunuyor'
          : menu.ok
            ? null
            : menu.neden;
  const urunFiyati = (u: (typeof urunler)[number]) => {
    const d = duzenleyiciOf(u);
    if (d === 'kasa') return { d, satir: null, neden: null, ozel: null };
    const kalem = menu?.ok ? panelKalemiBul(u, menu.kalemler) : null;
    const satir: FiyatSatiri | null = kalem ? fiyatSatiri(u, kalem, kasaAcik, now) : null;
    // Ürüne özgü neden satırda yazılır; panel yolunun genel nedeni listenin üstünde bir kez
    const ozel = fiyatNedeni ? null : !kalem ? 'Bu ürünün Asil yönetim panelinde bu şubede karşılığı yok' : kalem.can !== true ? kalem.can : null;
    return { d, satir, neden: fiyatNedeni ?? ozel, ozel };
  };
  const acikFiyat = fiyatUrunu ? urunler.find((u) => u.id === fiyatUrunu) : undefined;
  // Pencere açıkken dakikalık okuma bir kez tutmazsa (panel soğuk açılışta geç kaldı: `ok: false`) pencere kapanmasın,
  // yazılan fiyat kaybolmasın: son başarılı okuma ve kalem kalır (pencere `surum`'u kendi gördüğü kalemden gönderir)
  const sonPencere = useRef<{ urun: string; menu: KontrolMenuPaneli; kalem: PanelKalem } | null>(null);
  const tazeKalem = acikFiyat && menu?.ok ? panelKalemiBul(acikFiyat, menu.kalemler) : null;
  if (!acikFiyat) sonPencere.current = null;
  else if (tazeKalem && menu?.ok) sonPencere.current = { urun: acikFiyat.id, menu, kalem: tazeKalem };
  const pencere = acikFiyat && sonPencere.current?.urun === acikFiyat.id ? sonPencere.current : null;
  // Bekleyen istek varken anahtara basmak: yardimci.ts sonNiyet (iptal edilebilir: kendi isteği, sahipse herkesinki).
  // Aynı adlı başka satırla paylaşılan istek iptal edilmez (öteki satırın isteği olabilir; yardimci.ts paylasilanIsler):
  // kuyrukta kalır, gerekiyorsa yalnız bu satırın kimliğiyle ters istek gider
  const paylasilan = useMemo(() => menuPaylasilan(bekleyen, panel.bekleyen, boot), [bekleyen, panel.bekleyen, boot]);
  const iptalEdilir = (k: KontrolGecmisi) => !iptalNedeni(panel, k) && !paylasilan.has(k.id);
  const karari = (anahtar: string, asil: boolean, istenen: boolean) => sonNiyet(istenen, satisTabani(anahtar, asil, uygulanan), bekleyen.get(anahtar), iptalEdilir);

  const degistir = async (anahtar: string, tur: 'urun.satis' | 'secenek.satis', id: string, ad: string, asil: boolean, istenen: boolean) => {
    const isler = bekleyen.get(anahtar) ?? [];
    const karar = karari(anahtar, asil, istenen);
    if (!karar.iptal.length && !karar.komut) return;
    setMesgul(anahtar);
    try {
      const gecmeyen = karar.iptal.length ? await geriAl(karar.iptal) : [];
      const gitmis = new Set(gecmeyen.map((k) => k.id));
      // Kuyrukta kalanlar: iptal edilemeyenler (başkasının) ve kasanın aldıkları; son niyet için ters istek gerekir mi
      const kalan = isler.filter((i) => !karar.iptal.includes(i.komut) || gitmis.has(i.komut.id));
      const komut = sonNiyetKomutu(istenen, satisTabani(anahtar, asil, uygulanan), kalan);
      if (komut) await gonder({ tur, veri: { id, satista: istenen }, ad }, gitmis.size ? { sessiz: true } : undefined);
      if (gitmis.size && komut) toast.warn('Kasa ilk isteği almıştı; geri alma da gönderildi');
      else if (karar.iptal.length && !komut) toast.info(`Geri alındı: ${ad} için istek kasaya gitmeyecek`);
    } catch (e) {
      toast.err(errorMessage(e));
    } finally {
      setMesgul(null);
    }
  };

  // Bekleyen satırın notu: geri alma (paylaşılan istekte öteki satırın isteğine dokunulmadığı), kasa çevrimdışıysa süresi
  const notu = (anahtar: string) => {
    const isler = bekleyen.get(anahtar) ?? [];
    return bekleyenNotu(isler.at(-1)?.komut.at ?? now, cevrimici, isler.some((i) => paylasilan.has(i.komut.id)) ? PAYLASILAN_NOTU : undefined);
  };

  const nedenSatiri = (n: string | null) => n && n !== genel && <p className={cn('border-b border-[var(--admin-divider)] px-5 py-2.5', NEDEN)}>{n}</p>;
  const aramaVar = !!q.trim();
  const bos = (ad: string) => (
    <EmptyState
      compact
      art={aramaVar ? 'arama' : undefined}
      icon={aramaVar ? undefined : <PackageSearch />}
      title={aramaVar ? `“${q.trim()}” ile eşleşen ${ad} yok` : `Kasada satılan ${ad} yok`}
      action={
        aramaVar ? (
          <Button size="sm" variant="ghost" onClick={() => setQ('')}>
            Aramayı temizle
          </Button>
        ) : undefined
      }
    />
  );

  const gizle = async (id: string, ad: string) => {
    setMesgul(`gizle:${id}`);
    try {
      await gonder({ tur: 'urun.gorunum', veri: { id, gorunur: false }, ad });
      toast.ok(`${ad} kasada gizlenecek`);
    } catch (e) {
      toast.err(errorMessage(e));
    } finally {
      setMesgul(null);
    }
  };
  const gizleNeden = neden('urun.gorunum');

  return (
    <div className="flex flex-col gap-[var(--grid-gap)]">
    <Card
      title="Satışta ve tükendi"
      subtitle={joinMeta([dukkan, secenekListesi ? `${tukenenSecenek} seçenek tükendi` : `${tukenenUrun} ürün tükendi`])}
      actions={
        gruplar.length > 0 && (
          <Segmented<Liste>
            label="Liste"
            value={liste}
            onChange={setListe}
            options={[
              { value: 'urun', label: 'Ürünler' },
              { value: 'secenek', label: 'Seçenekler' },
            ]}
          />
        )
      }
    >
      <div className="flex flex-wrap gap-2 border-b border-[var(--admin-divider)] px-5 py-3">
        <SearchInput
          value={q}
          onChange={setQ}
          label={secenekListesi ? 'Seçenek ara' : 'Ürün ara'}
          placeholder={secenekListesi ? 'Seçenek ara (yulaf, karamel…)' : 'Ürün ara'}
          wrapperClassName="min-w-0 flex-[1_1_14rem]"
        />
        {!secenekListesi && kategoriler.length > 1 && (
          <label className="min-w-0 flex-[1_1_10rem]">
            <span className="sr-only">Kategori</span>
            <Select value={kategori} onChange={(e) => setKategori(e.target.value)}>
              <option value="">Tüm kategoriler</option>
              {kategoriler.map(([id, ad]) => (
                <option key={id} value={id}>
                  {ad}
                </option>
              ))}
            </Select>
          </label>
        )}
      </div>
      {secenekListesi ? (
        <>
          {nedenSatiri(secenekNeden)}
          {gorunenGruplar.length === 0
            ? bos('seçenek')
            : gorunenGruplar.map((g) => (
                <section key={g.id} aria-label={g.ad}>
                  <h4 className="flex items-baseline gap-2 border-b border-[var(--admin-divider)] bg-surface-2 px-5 py-1.5">
                    <span className="shrink-0 text-[13px] font-semibold text-ink">{g.ad}</span>
                    <span className="min-w-0 truncate text-xs text-muted">{g.kullanan.length > 2 ? `${g.kullanan.slice(0, 2).join(', ')} ve ${g.kullanan.length - 2} ürün daha` : g.kullanan.join(', ')}</span>
                  </h4>
                  <ul className="divide-y divide-[var(--admin-divider)] border-b border-[var(--admin-divider)]">
                    {g.secenekler.map((s) => {
                      const anahtar = `secenek:${s.id}`;
                      const d = durumu(anahtar, s.satista);
                      const kilit = niyetKilidi(secenekNeden, karari(anahtar, s.satista, !d.satista));
                      return (
                        <SatisSatiri
                          key={s.id}
                          ad={s.ad}
                          alt={null}
                          fiyat={s.fiyat > 0 ? `+${tlCompact(s.fiyat)}` : null}
                          satista={d.satista}
                          bekliyor={d.bekliyor}
                          not={d.bekliyor && !kilit ? notu(anahtar) : null}
                          disabled={!!kilit || mesgul === anahtar}
                          title={kilit ?? undefined}
                          onChange={(v) => void degistir(anahtar, 'secenek.satis', s.id, s.ozetAdi, s.satista, v)}
                        />
                      );
                    })}
                  </ul>
                </section>
              ))}
        </>
      ) : (
        <>
          {nedenSatiri(urunNeden)}
          {/* Uygulamanın ve webin şubesi (Tuzla): Tükendi uygulamada ve webde de satışı kapatır (kasanın açılış verisinden) */}
          {boot.integrations.anaSube && <p className="border-b border-[var(--admin-divider)] px-5 py-2.5 text-xs text-muted">{ANA_SUBE_TUKENDI_NOTU}</p>}
          {/* Fiyat (K5): hangi şubenin fiyatı ve panel yolu kapalıysa nedeni (bir kez; satırda düğme kapalı) */}
          <p className={cn('border-b border-[var(--admin-divider)] px-5 py-2.5', NEDEN)} title={KAYNAK_IPUCU}>
            {menu?.ok
              ? `Fiyatlar ${menu.subeAdi} şubesinin: Düzenle ile Asil yönetim paneline yazılır, kasa oradan alır`
              : fiyatlar.isPending && REMOTE
                ? 'Fiyatlar Asil yönetim panelinden okunuyor…'
                : `Fiyat düzenleme kapalı: ${fiyatNedeni}`}
          </p>
          {gorunenUrunler.length === 0 ? (
            bos('ürün')
          ) : (
            <ul className="divide-y divide-[var(--admin-divider)]">
              {gorunenUrunler.map((u) => {
                const anahtar = `urun:${u.id}`;
                const d = durumu(anahtar, u.satista);
                const kilit = niyetKilidi(urunNeden, karari(anahtar, u.satista, !d.satista));
                const f = urunFiyati(u);
                return (
                  <SatisSatiri
                    key={u.id}
                    ad={u.ad}
                    alt={u.kategori}
                    kaynak={f.d === 'kasa' ? (panelKipi ? `Yalnız kasada · ${PANELDE_KARSILIGI_YOK}` : 'Yalnız kasada') : 'Panelden'}
                    fiyatSatiri={f.satir}
                    onFiyat={
                      f.d === 'kasa'
                        ? undefined
                        : () => {
                            // Pencere panelin güncel fiyatıyla açılsın (yazımın `surum`'u)
                            void fiyatlar.refetch();
                            setFiyatUrunu(u.id);
                          }
                    }
                    fiyatNedeni={f.neden}
                    fiyatNotu={f.ozel}
                    fiyat={u.fiyatL != null ? `${tlShort(u.fiyat)} / ${tlShort(u.fiyatL)}` : tlShort(u.fiyat)}
                    satista={d.satista}
                    site={u.site && !d.satista}
                    bekliyor={d.bekliyor}
                    not={d.bekliyor && !kilit ? notu(anahtar) : null}
                    disabled={!!kilit || mesgul === anahtar}
                    title={kilit ?? undefined}
                    onChange={(v) => void degistir(anahtar, 'urun.satis', u.id, u.ad, u.satista, v)}
                    onGizle={gizleNeden ? undefined : () => void gizle(u.id, u.ad)}
                    gizleMesgul={mesgul === `gizle:${u.id}`}
                  />
                );
              })}
            </ul>
          )}
        </>
      )}
    </Card>
    <MenuDuzeni neden={neden} gonder={gonder} geriAl={geriAl} panel={panel} bekleyenler={panel.bekleyen} gecmis={panel.gecmis} cevrimici={cevrimici} paylasilan={paylasilan} />
    {acikFiyat && pencere && (
      <FiyatPenceresi
        key={acikFiyat.id}
        urun={acikFiyat}
        kalem={pencere.kalem}
        menu={pencere.menu}
        duzenleyici={duzenleyiciOf(acikFiyat)}
        siteBagli={siteBagli}
        kasaAcik={kasaAcik}
        hedef={panel.kurulum}
        panelSube={panelSube}
        onClose={() => setFiyatUrunu(null)}
      />
    )}
    </div>
  );
}

/**
 * Ürün ya da seçenek satırı: ad, kategori, kırmızı "Tükendi" durumu (yazıyla), Bekliyor rozeti ve notu (geri alma,
 * kasa çevrimdışıysa süresi; telefonda ipucu görünmediği için yazıyla), fiyat ve Satışta anahtarı. Fiyat (sahibin isteği, 29 Kas 2026: "uzaktan yönetimde fiyatlar da gözüksün") anahtarın solunda, rakamlar
 * alt alta hizalı; iki boylu üründe "orta / büyük", seçenekte ek ücret. Ürünün kaynağı (`kaynak`) ve fiyat cümleleri (K5:
 * panelde şu an, panelde bekleyen, kasa kapalıysa ne zaman geçeceği) adın altında; siteden ya da panelden gelen üründe
 * "Düzenle" fiyat penceresini açar (kapalıysa nedeni ipucunda, ürüne özgüyse satırda). Telefonda düğmeler adın altına iner
 */
function SatisSatiri({
  ad,
  alt,
  kaynak,
  fiyat,
  fiyatSatiri,
  satista,
  site,
  bekliyor,
  not,
  disabled,
  title,
  onChange,
  onGizle,
  gizleMesgul,
  onFiyat,
  fiyatNedeni,
  fiyatNotu,
}: {
  ad: string;
  alt: string | null;
  /** Fiyatın kaynağı: "Panelden", "Yalnız kasada" */
  kaynak?: string;
  fiyat?: string | null;
  /** Panelin fiyat cümleleri (K5) */
  fiyatSatiri?: FiyatSatiri | null;
  satista: boolean;
  site?: boolean;
  bekliyor: boolean;
  /** Bekleyen işlemin notu (`bekleyenNotu`) */
  not?: string | null;
  disabled: boolean;
  title?: string;
  onChange: (satista: boolean) => void;
  /** Ürünü kasanın ekranında gizle (çift ürün); silmez */
  onGizle?: () => void;
  gizleMesgul?: boolean;
  /** Fiyat penceresi (siteden ya da panelden gelen ürün) */
  onFiyat?: () => void;
  /** Fiyat düğmesi kapalıysa nedeni (düğmenin ipucu) */
  fiyatNedeni?: string | null;
  /** Bu ürüne özgü neden (satırda yazılır: panelde karşılığı yok, seçenek kalemi) */
  fiyatNotu?: string | null;
}) {
  const ek = fiyatSatiri ? [fiyatSatiri.paneldeSimdi, fiyatSatiri.bekleyen, fiyatSatiri.durum].filter((x): x is string => !!x) : [];
  return (
    <li className="flex min-h-14 flex-wrap items-center gap-x-3 gap-y-2 px-5 py-2" title={title}>
      <span className="min-w-0 flex-[1_1_12rem]">
        <span className="block truncate font-medium">{ad}</span>
        <span className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs">
          {alt && <span className="text-muted">{alt}</span>}
          {kaynak && <span className="text-muted">{kaynak}</span>}
          {!satista && <span className="font-semibold text-[var(--admin-danger-ink)]">{site ? 'Sitede satışta değil' : 'Tükendi'}</span>}
          {bekliyor && <BekliyorRozeti />}
        </span>
        {ek.map((x) => (
          <span key={x} className={cn('mt-0.5 block', NEDEN)}>
            {x}
          </span>
        ))}
        {fiyatNotu && <span className={cn('mt-0.5 block', NEDEN)}>{fiyatNotu}</span>}
        {not && <span className={cn('mt-0.5 block', NEDEN)}>{not}</span>}
      </span>
      <span className="ml-auto flex shrink-0 items-center gap-2">
        {fiyat && (
          <span className={cn('tabular shrink-0 whitespace-nowrap text-right text-sm font-medium', satista ? 'text-ink-2' : 'text-muted')}>
            {/* Tasarım §6: panelden gelen üründe rakamın kasadaki fiyat olduğu satırda görünür (panelinki altında ayrı) */}
            {fiyatSatiri && <span className="block text-[11px] font-normal leading-4 text-muted">Kasada şu an</span>}
            {fiyat}
          </span>
        )}
        {onFiyat && (
          <Button size="sm" variant="ghost" className="shrink-0" icon={<Pencil className="size-4" />} disabled={!!fiyatNedeni} title={fiyatNedeni ?? KAYNAK_IPUCU} onClick={onFiyat} aria-label={`Düzenle (fiyat): ${ad}`}>
            Düzenle
          </Button>
        )}
        {onGizle && (
          <Button size="sm" variant="ghost" className="shrink-0" loading={gizleMesgul} onClick={onGizle} aria-label={`${ad}: kasada gizle`}>
            Gizle
          </Button>
        )}
        <Toggle
          checked={satista}
          disabled={disabled}
          onChange={onChange}
          className="shrink-0"
          label={
            <>
              <span className="sr-only">{joinMeta([ad, alt])}: </span>Satışta
            </>
          }
        />
      </span>
    </li>
  );
}
