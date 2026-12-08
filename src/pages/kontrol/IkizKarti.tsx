import { useMemo, useState } from 'react';
import { disaridaDokumu, elleSecimi, type IkizOzeti, type IkizSatirDurumu, type IkizSatiri, OTO_HARIC, otoSecimi } from '@shared/menu-ikiz';
import { fmtDateTime } from '@shared/time';
import { Button } from '@/components/ui/Button';
import { confirmDialog } from '@/components/ui/Confirm';
import { Badge, Card } from '@/components/ui/misc';
import { errorMessage } from '@/lib/api';
import { useBoot } from '@/lib/boot';
import { cn } from '@/lib/cn';
import { toast } from '@/lib/toast';
import { NEDEN, NOT, SATIR, type SekmeProps } from './ortak';
import { elleUygulamaVerisi, ikizIstasyonDuzeltmesi, ikizPlatformDuzeltmesi } from './yardimci';

const DURUM_ETIKET: Record<IkizSatirDurumu, string> = { uygulanir: 'Uygulanır', 'fiyat-farki': 'Fiyat ya da KDV farkı', belirsiz: 'Elle bakılmalı', zaten: 'Zaten tamam' };
const DURUM_TON: Record<IkizSatirDurumu, 'info' | 'warning' | 'danger' | 'neutral'> = { uygulanir: 'info', 'fiyat-farki': 'warning', belirsiz: 'danger', zaten: 'neutral' };

/**
 * Yerel ikizler (MARINA-İKİZ, `menu.ikiz`): kasada elle açılmış ürünle aynı adlı siteli kopyanın listesi ve üç düğme.
 * "Kuru çalıştır" hiçbir şeyi değiştirmez, listeyi buraya getirir; "Uygula" yalnız gün kapalıyken yedekten sonra, yalnız
 * notsuz kesin satırlarda (`elleSecimi`) yerel kopyayı gizler, siteli kopyayı gösterir (fiyatı farklı olanlara dokunmaz,
 * Büyük boyu olmayanın Büyük boyu kapalı kalır); komut onay penceresinde görülen satırların kimlikleriyle gider, kasa
 * yalnız onların o an hâlâ notsuz kesin olanlarını yazar. Kendiliğinden uygulama onayı beklerken kapalı. Bunu bildirmeyen
 * (`ikiz.elleNotsuz` yok, 0.33.1'den eski) kasada "Uygula" kapalı ve kart "yalnız notsuz satırlar" demez: o kasa bütün
 * "Uygulanır" satırlarını yazardı. "Geri al" hepsini döndürür. Sonuçlar Geçmiş'te
 */
type Nedenler = { dene: string | null; uygula: string | null; geri: string | null; oto: string | null; otoIptal: string | null };
/**
 * Satır düzeltmeleri (0.42.0, yardimci.ts `ikizDuzeltmeNedeni`): alan yoksa düğme görünmez (kasa işlemi bilmiyor), null
 * açık, metin kapalı düğmenin nedeni
 */
type Duzeltmeler = { istasyon?: string | null; platform?: string | null };

export function IkizKarti({ ikiz, nedenler, duzeltme = {}, gonder }: { ikiz: IkizOzeti; nedenler: Nedenler; duzeltme?: Duzeltmeler; gonder: SekmeProps['gonder'] }) {
  const boot = useBoot();
  const [bekle, setBekle] = useState<'dene' | 'uygula' | 'geri' | null>(null);
  // Gönderilmekte olan satır düzeltmesi (`istasyon:<yerelId>` ya da `platform:<yerelId>`)
  const [duzeltilen, setDuzeltilen] = useState<string | null>(null);
  const [tumu, setTumu] = useState(false);
  const plan = ikiz.plan;
  // Elle "Uygula"nın satırları: dikkat notlu, elle eşlenen, kaldırma ve temizlik dışarıda (nedeni ve yolu satırda). Yalnız
  // bunu bildiren kasada (`elleNotsuz`) anlatılır; eski kasada düğme kapalı (ikizNedeni)
  const notsuz = ikiz.elleNotsuz === true;
  const elle = useMemo(() => (plan ? elleSecimi(plan.satirlar) : { secilen: [], disarida: [] }), [plan]);
  const disaridaNedeni = useMemo(() => new Map<IkizSatiri, string>(elle.disarida.map((d) => [d.satir, d.neden])), [elle]);
  const dokum = disaridaDokumu(elle.disarida);

  const gonderIstek = async (islem: 'dene' | 'uygula' | 'geri') => {
    if (bekle || nedenler[islem]) return;
    if (islem !== 'dene') {
      // Uygulamanın görünen sonuçları: ad değişen ve Büyük boyu kapanan satırlar (uygulanacaklardan), dışarıda kalanlar
      const uyg = elle.secilen;
      const adDegisen = uyg.filter((s) => s.ikiz && s.ikiz !== s.yerel).length;
      const lKapanan = uyg.filter((s) => s.lKapanir).length;
      const ayrinti = [
        adDegisen ? `${adDegisen} üründe ekranda ve fişte görünen ad siteli kopyanın adı olur (ör. büyük harfli ad küçük harfli olur)` : '',
        lKapanan ? `${lKapanan} üründe Büyük boy bu şubede kapanır (bugün tek boy satıldığı gibi)` : '',
        elle.disarida.length ? `${elle.disarida.length} satır dışarıda kalır, dokunulmaz (${dokum}; nedeni ve yolu listede satırın altında)` : '',
      ].filter(Boolean);
      const ok = await confirmDialog(
        islem === 'uygula'
          ? {
              title: 'Yerel ikizler uygulansın mı',
              body: `Kasa önce yedek alır. Adı aynı ve dikkat notu olmayan ${uyg.length} satırda yerel kopya gizlenir, siteli kopya görünür; fiyat ve KDV aynı kalır.${ayrinti.length ? ` ${ayrinti.join('. ')}.` : ''} Kasa yalnız bu satırları yazar; o ana dek durumu değişen satırı atlar. Kasada gün açıldıysa ya da liste bu ekrandakinden farklıysa uygulanmaz; sonuç ve nedeni Geçmiş’te yazar. Geri dönmek için “Geri al”; kasayı önceki bir sürüme döndürmeden önce de “Geri al”`,
              confirmLabel: 'Uygula',
              tone: 'primary',
            }
          : {
              title: 'Yerel ikizler geri alınsın mı',
              body: 'Kasa önce yedek alır; gizlenen ve gösterilen ürünler ile kapatılan Büyük boylar önceki hâline döner.',
              confirmLabel: 'Geri al',
              tone: 'danger',
            },
      );
      if (!ok) return;
    }
    setBekle(islem);
    try {
      // Uygulamada görülen listenin parmak izi (kasa son kuru çalıştırmasıyla karşılaştırır, tutmazsa uygulamaz) ve onay
      // penceresinde sayılan satırlar: kasa yalnız onların o an hâlâ notsuz kesin olanlarını yazar
      await gonder({ tur: 'menu.ikiz', veri: islem === 'uygula' && plan ? elleUygulamaVerisi(plan) : { islem } });
    } catch (e) {
      toast.err(errorMessage(e));
    } finally {
      setBekle(null);
    }
  };

  /**
   * Dikkat notunu gideren tek dokunuş (0.42.0): fişin yeri siteli kopyaya yerel kopyanınki yazılarak (`urun.duzenle`
   * istasyonu), paket eşlemesi siteli kopyaya taşınarak (`platform.ikiz`). Onaydan sonra komut gider; kasa uygulayınca
   * yeniden kuru çalıştırılır, satırda o not kalkar
   */
  const istasyonEsitle = async (s: IkizSatiri) => {
    const r = ikizIstasyonDuzeltmesi(s, boot);
    if (!r || !('veri' in r) || duzeltilen || duzeltme.istasyon) return;
    const ok = await confirmDialog({
      title: 'Sipariş fişinin yeri eşitlensin mi',
      body: `${s.ikiz} (siteli kopya) siparişinin fişi bundan sonra ${r.yer} yerine düşer; yerel kopya ${s.yerel} bugün oraya düşüyor. Kasa bunu Yönetim › Ürünler’deki gibi yazar ve denetim kaydına geçirir; site eşitlemesi istasyonu değiştirmez. Kasa uygulayınca “Kuru çalıştır”la listeyi yenileyin: satırda bu not kalkar`,
      confirmLabel: 'Fişin yerini eşitle',
      tone: 'primary',
    });
    if (!ok) return;
    setDuzeltilen(`istasyon:${s.yerelId}`);
    try {
      await gonder({ tur: 'urun.duzenle', veri: r.veri, ad: s.ikiz ?? undefined });
    } catch (e) {
      toast.err(errorMessage(e));
    } finally {
      setDuzeltilen(null);
    }
  };
  const platformTasi = async (s: IkizSatiri) => {
    const veri = ikizPlatformDuzeltmesi(s);
    if (!veri || duzeltilen || duzeltme.platform) return;
    const ok = await confirmDialog({
      title: 'Paket eşlemesi siteli kopyaya taşınsın mı',
      body: `Paket platformlarında ${s.yerel} (yerel kopya) ürününe bağlı bütün eşlemeler ${s.ikiz} siteli kopyasına bağlanır; platform siparişi bundan sonra siteli kopyaya düşer, fiyat aynı. Kasa tek seferde yazar ve denetim kaydına geçirir; geri almak için kasada Yönetim › Paket platformları › Ürün eşleme. Kasa uygulayınca “Kuru çalıştır”la listeyi yenileyin: satırda bu not kalkar`,
      confirmLabel: 'Eşlemeyi taşı',
      tone: 'primary',
    });
    if (!ok) return;
    setDuzeltilen(`platform:${s.yerelId}`);
    try {
      await gonder({ tur: 'platform.ikiz', veri, ad: s.yerel });
    } catch (e) {
      toast.err(errorMessage(e));
    } finally {
      setDuzeltilen(null);
    }
  };

  const satirlar = plan ? (tumu ? plan.satirlar : plan.satirlar.slice(0, 12)) : [];
  const durum = ikiz.uygulama
    ? `Uygulandı ${fmtDateTime(ikiz.uygulama.at)} (${ikiz.uygulama.kim}): ${ikiz.uygulama.urun} ürün değişti${ikiz.uygulama.lKapali ? `, ${ikiz.uygulama.lKapali} üründe Büyük boy kapalı` : ''}`
    : ikiz.aday
      ? `${ikiz.aday} yerel ürünün siteli kopyası var: kasa yerel kopyayı satıyor, panelin ve sitenin fiyatı ona gelmiyor`
      : 'Yerel ikiz kalmadı';
  const neden = nedenler.dene ?? nedenler.uygula;

  return (
    <Card
      title="Yerel ikizler"
      subtitle={durum}
      actions={
        <div className="flex flex-wrap gap-2">
          <Button variant="secondary" disabled={!!nedenler.dene || bekle !== null} title={nedenler.dene ?? undefined} loading={bekle === 'dene'} onClick={() => void gonderIstek('dene')}>
            Kuru çalıştır
          </Button>
          <Button variant="primary" disabled={!!nedenler.uygula || bekle !== null} title={nedenler.uygula ?? undefined} loading={bekle === 'uygula'} onClick={() => void gonderIstek('uygula')}>
            Uygula
          </Button>
          {ikiz.uygulama && (
            <Button variant="ghost" disabled={!!nedenler.geri || bekle !== null} title={nedenler.geri ?? undefined} loading={bekle === 'geri'} onClick={() => void gonderIstek('geri')}>
              Geri al
            </Button>
          )}
        </div>
      }
    >
      {neden && <p className={cn('border-b border-[var(--admin-divider)] px-5 py-2.5', NEDEN)}>{neden}</p>}
      {plan && (
        <>
          <p className={cn('border-b border-[var(--admin-divider)] px-5 py-2.5', NOT)}>
            Kuru çalıştırma {fmtDateTime(plan.at)}: {plan.sayilar.uygulanir} uygulanır · {plan.sayilar.fiyatFarki} fiyat farkı · {plan.sayilar.belirsiz} elle bakılmalı · {plan.sayilar.zaten} zaten tamam
            {notsuz && plan.sayilar.uygulanir > 0 && (
              <>
                <br />
                “Uygula” yalnız adı aynı ve dikkat notu olmayan {elle.secilen.length} satırı uygular
                {elle.disarida.length ? `; ${elle.disarida.length} satır dışarıda kalır (${dokum})` : ''}
                {plan.kesilen ? `; ${plan.kesilen} satır burada gösterilemedi` : ''}
              </>
            )}
          </p>
          <ul>
            {satirlar.map((s) => (
              <li key={`${s.tur}-${s.yerelId}`} className={SATIR}>
                <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                  <span className="min-w-0 font-medium text-[var(--admin-text)]">
                    {s.yerel}
                    {s.ikiz ? ` → ${s.ikiz}` : ''}
                  </span>
                  <Badge tone={DURUM_TON[s.durum]}>{DURUM_ETIKET[s.durum]}</Badge>
                  <span className="text-[13px] text-muted">
                    {s.yerelFiyat}
                    {s.ikizFiyat ? ` · siteli ${s.ikizFiyat}` : ''}
                  </span>
                </div>
                <p className={cn('mt-0.5', NOT)}>{s.not}</p>
                {s.uyari && <p className={cn('mt-0.5', NEDEN)}>Dikkat: {s.uyari}</p>}
                <SatirDuzeltmesi
                  istasyon={duzeltme.istasyon !== undefined ? ikizIstasyonDuzeltmesi(s, boot) : null}
                  platform={duzeltme.platform !== undefined && !!ikizPlatformDuzeltmesi(s)}
                  nedenler={duzeltme}
                  bekleyen={duzeltilen}
                  yerelId={s.yerelId}
                  onIstasyon={() => void istasyonEsitle(s)}
                  onPlatform={() => void platformTasi(s)}
                />
                {s.bilgi && <p className={cn('mt-0.5', NOT)}>Bilgi: {s.bilgi}</p>}
                {notsuz && disaridaNedeni.has(s) && <p className={cn('mt-0.5', NOT)}>“Uygula” dışında: {disaridaNedeni.get(s)}</p>}
              </li>
            ))}
          </ul>
          {plan.satirlar.length > 12 && (
            <div className="px-5 py-2">
              <Button size="sm" variant="ghost" onClick={() => setTumu((v) => !v)}>
                {tumu ? 'Kısalt' : `Tümünü göster (${plan.satirlar.length}${plan.kesilen ? ` + ${plan.kesilen} gösterilemeyen` : ''})`}
              </Button>
            </div>
          )}
        </>
      )}
      {ikiz.geri && !ikiz.uygulama && <p className={cn('border-t border-[var(--admin-divider)] px-5 py-2.5', NOT)}>Son geri alma {fmtDateTime(ikiz.geri.at)} ({ikiz.geri.kim})</p>}
      {ikiz.oto && <OtoBolumu ikiz={ikiz} neden={nedenler.oto} iptalNedeni={nedenler.otoIptal} gonder={gonder} />}
      <p className={cn('px-5 py-3', NOT)}>
        “Kuru çalıştır” hiçbir şeyi değiştirmez: liste buraya gelir.{' '}
        {notsuz
          ? '“Uygula” yalnız gün kapalıyken ve yedekten sonra, yalnız adı aynı ve dikkat notu olmayan satırlarda; kendiliğinden uygulama onayı beklerken kapalıdır.'
          : '“Uygula” bu kasada kapalı: kasa güncellenince açılır.'}{' '}
        Fiyatı ya da KDV’si farklı ürüne dokunulmaz (önce Asil yönetim panelinde bu şubenin fiyatı kasadaki fiyata eşitlenir), Büyük boyu olmayan ürünün Büyük boyu bu şubede kapalı kalır. Kasa önceki bir sürüme döndürülecekse önce “Geri al”: eski sürüm kapalı Büyük boyu bilmez, siteden yeniden açar.
      </p>
    </Card>
  );
}

/** Satırın düzeltme düğmeleri (fiş yeri, paket eşlemesi); düzeltilecek bir şey yoksa hiçbir şey çizilmez */
function SatirDuzeltmesi({
  istasyon,
  platform,
  nedenler,
  bekleyen,
  yerelId,
  onIstasyon,
  onPlatform,
}: {
  istasyon: ReturnType<typeof ikizIstasyonDuzeltmesi>;
  platform: boolean;
  nedenler: Duzeltmeler;
  bekleyen: string | null;
  yerelId: string;
  onIstasyon: () => void;
  onPlatform: () => void;
}) {
  if (!istasyon && !platform) return null;
  return (
    <div className="mt-1.5 flex flex-wrap items-center gap-2">
      {istasyon &&
        ('veri' in istasyon ? (
          <Button size="sm" variant="secondary" disabled={!!nedenler.istasyon || bekleyen !== null} title={nedenler.istasyon ?? undefined} loading={bekleyen === `istasyon:${yerelId}`} onClick={onIstasyon}>
            Fişin yerini eşitle
          </Button>
        ) : (
          <p className={NOT}>Fişin yeri buradan eşitlenemez: {istasyon.neden}</p>
        ))}
      {platform && (
        <Button size="sm" variant="secondary" disabled={!!nedenler.platform || bekleyen !== null} title={nedenler.platform ?? undefined} loading={bekleyen === `platform:${yerelId}`} onClick={onPlatform}>
          Paket eşlemesini siteli kopyaya taşı
        </Button>
      )}
    </div>
  );
}

/**
 * Gün kapalıyken kendiliğinden uygulama (İKİZ-OTO): sahip bir kez onay verir, kasa gün kapalı olduğu ilk anda (gün
 * sonundan hemen sonra ya da açılışta gün açılmadan önce) kuru çalıştırmayı yeniden yapar ve liste aynıysa yalnız seçili
 * kesin satırları yedekten sonra uygular. Onay tek seferliktir; sonuç burada. Kasa `oto` alanını göndermiyorsa (eski
 * sürüm) bölüm hiç görünmez
 */
function OtoBolumu({ ikiz, neden, iptalNedeni, gonder }: { ikiz: IkizOzeti; neden: string | null; iptalNedeni: string | null; gonder: SekmeProps['gonder'] }) {
  const [bekle, setBekle] = useState(false);
  const [acik, setAcik] = useState(false);
  // Sahibin kendiliğinden uygulamadan çıkardığı satırlar (yerel ürün kimliği)
  const [cikan, setCikan] = useState<ReadonlySet<string>>(new Set());
  const oto = ikiz.oto!;
  const plan = ikiz.plan;
  const secim = useMemo(() => (plan ? otoSecimi(plan.satirlar) : { secilen: [], disarida: [] }), [plan]);
  const secilen = secim.secilen.filter((s) => !cikan.has(s.yerelId));
  const haric = secim.secilen.filter((s) => cikan.has(s.yerelId)).map((s) => s.yerel);

  const onayla = async () => {
    if (bekle || neden || !plan || !secilen.length) return;
    const adDegisen = secilen.filter((s) => s.ikiz && s.ikiz !== s.yerel).length;
    const lKapanan = secilen.filter((s) => s.lKapanir).length;
    const ok = await confirmDialog({
      title: 'Gün kapalıyken kendiliğinden uygulansın mı',
      body: `Kasa, gün kapalı olduğu ilk anda (gün sonundan hemen sonra ya da açılışta gün açılmadan önce) listeyi yeniden çıkarır; liste bu ekrandakiyle aynıysa önce yedek alır ve yalnız seçili ${secilen.length} satırda yerel kopyayı gizler, siteli kopyayı gösterir. Fiyat ve KDV aynı kalır.${adDegisen ? ` ${adDegisen} üründe ekranda ve fişte görünen ad siteli kopyanın adı olur.` : ''}${lKapanan ? ` ${lKapanan} üründe Büyük boy bu şubede kapalı kalır.` : ''} Elle eşlenen, dikkat notlu, fiyatı farklı ve hariç tutulan satırlara dokunulmaz${haric.length ? ` (hariç: ${haric.slice(0, 5).join(', ')}${haric.length > 5 ? ` ve ${haric.length - 5} satır` : ''})` : ''}. Onay tek seferliktir; liste değişirse uygulanmaz. Sonuç burada görünür, “Geri al” her zaman çalışır`,
      confirmLabel: 'Onayla',
      tone: 'primary',
    });
    if (!ok) return;
    setBekle(true);
    try {
      await gonder({ tur: 'menu.ikiz', veri: { islem: 'oto', iz: plan.iz, secilen: secilen.map((s) => s.yerelId), haric: haric.slice(0, 40) } });
      setCikan(new Set());
      setAcik(false);
    } catch (e) {
      toast.err(errorMessage(e));
    } finally {
      setBekle(false);
    }
  };

  const geriCek = async () => {
    if (bekle || iptalNedeni) return;
    const ok = await confirmDialog({ title: 'Onay geri çekilsin mi', body: 'Kasa kendiliğinden hiçbir şey uygulamaz; liste olduğu gibi kalır.', confirmLabel: 'Geri çek', tone: 'danger' });
    if (!ok) return;
    setBekle(true);
    try {
      await gonder({ tur: 'menu.ikiz', veri: { islem: 'oto-iptal' } });
    } catch (e) {
      toast.err(errorMessage(e));
    } finally {
      setBekle(false);
    }
  };

  const degistir = (id: string) =>
    setCikan((c) => {
      const n = new Set(c);
      if (n.has(id)) n.delete(id);
      else n.add(id);
      return n;
    });

  return (
    <section aria-labelledby="ikiz-oto-baslik" className="border-t border-[var(--admin-divider)]">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2 px-5 pt-3">
        <h3 id="ikiz-oto-baslik" className="min-w-0 flex-1 text-sm font-semibold text-ink">
          Gün kapalıyken kendiliğinden uygula
        </h3>
        {oto.onay ? (
          <Button variant="ghost" disabled={!!iptalNedeni || bekle} title={iptalNedeni ?? undefined} loading={bekle} onClick={() => void geriCek()}>
            Onayı geri çek
          </Button>
        ) : (
          <Button variant="secondary" disabled={!!neden || bekle || !secilen.length} title={neden ?? undefined} loading={bekle} onClick={() => void onayla()}>
            Onay ver{plan && !neden ? ` (${secilen.length} satır)` : ''}
          </Button>
        )}
      </div>
      {oto.onay ? (
        <p className={cn('px-5 py-2.5', NOT)} role="status">
          <Badge tone="info">Onay bekliyor</Badge> {oto.onay.kim}, {fmtDateTime(oto.onay.at)}: kasada gün kapalı olduğu ilk anda {oto.onay.satir} satır uygulanır
          {oto.onay.haric.length ? `; hariç: ${oto.onay.haric.join(', ')}` : ''}. Liste o ana dek değişirse uygulanmaz.
        </p>
      ) : (
        neden && <p className={cn('px-5 py-2.5', NEDEN)}>{neden}</p>
      )}
      {oto.sonuc && (
        <div className={cn('px-5 py-2.5', NOT)}>
          <p>
            <Badge tone={oto.sonuc.durum === 'uygulandi' ? 'success' : 'warning'}>{oto.sonuc.durum === 'uygulandi' ? 'Kendiliğinden uygulandı' : 'Uygulanmadı'}</Badge> {fmtDateTime(oto.sonuc.at)} ({oto.sonuc.kim} onayı): {oto.sonuc.mesaj}
          </p>
          {oto.sonuc.adlar.length > 0 && (
            <details className="mt-1">
              <summary className="flex min-h-11 cursor-pointer items-center font-medium text-ink-2">Uygulanan satırlar ({oto.sonuc.adlar.length})</summary>
              <ul className="list-disc pl-5">
                {oto.sonuc.adlar.map((a) => (
                  <li key={a}>{a}</li>
                ))}
              </ul>
            </details>
          )}
        </div>
      )}
      {!oto.onay && plan && !neden && (
        <div className="px-5 pb-2">
          <Button size="sm" variant="ghost" aria-expanded={acik} onClick={() => setAcik((v) => !v)}>
            {acik ? 'Satırları gizle' : `Satırları gör ve seç (${secilen.length}/${secim.secilen.length})`}
          </Button>
          {acik && (
            <>
              <ul aria-label="Kendiliğinden uygulanacak satırlar" className="mt-1">
                {secim.secilen.map((s) => (
                  <li key={s.yerelId}>
                    <label className="flex min-h-11 cursor-pointer items-center gap-3 py-1.5 text-sm">
                      <input type="checkbox" checked={!cikan.has(s.yerelId)} onChange={() => degistir(s.yerelId)} className="size-5 shrink-0 accent-[var(--admin-primary)] pointer-fine:size-4" />
                      <span className="min-w-0 flex-1 text-ink">
                        {s.yerel}
                        {s.ikiz && s.ikiz !== s.yerel ? ` → ${s.ikiz}` : ''}
                        <span className="text-muted"> · {s.yerelFiyat}{s.lKapanir ? ' · Büyük boy kapalı kalır' : ''}</span>
                        {s.bilgi && <span className="block text-[13px] text-muted">{s.bilgi}</span>}
                      </span>
                    </label>
                  </li>
                ))}
              </ul>
              {secim.disarida.length > 0 && (
                <>
                  <p className={cn('mt-2', NOT)}>Kendiliğinden uygulanmayanlar ({secim.disarida.length}), nedeni ve yolu:</p>
                  <ul className={cn('mt-1 list-disc pl-5', NOT)}>
                    {secim.disarida.map(({ satir: s, neden: n }) => (
                      <li key={`${s.tur}-${s.yerelId}`}>
                        {s.yerel}
                        {s.ikiz ? ` → ${s.ikiz}` : ''}: {n}
                      </li>
                    ))}
                  </ul>
                </>
              )}
            </>
          )}
        </div>
      )}
      <p className={cn('px-5 pb-3', NEDEN)}>
        Kasa gün sonundan hemen sonra kapatılıyorsa “Uygula” anı yakalanamaz: onay verilince kasa işi kendisi yapar. Yalnız adı aynı, fiyatı ve KDV’si aynı, dikkat notu olmayan satırlar (kategori değişmesi ve siteli kopyada fazladan seçenek yalnız bilgidir, engellemez); {OTO_HARIC.join(' ve ')} her zaman hariç. Onayı yalnız sahip verir.
      </p>
    </section>
  );
}
