import { useMemo, useState } from 'react';
import { elleSecimi, type IkizOzeti, type IkizSatirDurumu, type IkizSatiri, OTO_HARIC, otoSecimi } from '@shared/menu-ikiz';
import { Button } from '@/components/ui/Button';
import { confirmDialog } from '@/components/ui/Confirm';
import { Badge, Card } from '@/components/ui/misc';
import { errorMessage } from '@/lib/api';
import { useBoot } from '@/lib/boot';
import { cn } from '@/lib/cn';
import { useDilDegeri } from '@/lib/dil';
import { ikizNotu } from '@/lib/ikiz-notu';
import { tarihSaat } from '@/lib/rapor-bicim';
import { toast } from '@/lib/toast';
import { NEDEN, NOT, SATIR, type SekmeProps, useYonetimT } from './ortak';
import { elleUygulamaVerisi, gecmisMetni, ikizDisaridaNedeni, ikizDokumu, ikizIstasyonDuzeltmesi, ikizPlatformDuzeltmesi } from './yardimci';

const DURUM_TON: Record<IkizSatirDurumu, 'info' | 'warning' | 'danger' | 'neutral'> = { uygulanir: 'info', 'fiyat-farki': 'warning', belirsiz: 'danger', zaten: 'neutral' };

/**
 * Yerel ikizler (MARINA-İKİZ, `menu.ikiz`): kasada elle açılmış ürünle aynı adlı siteli kopyanın listesi ve üç düğme.
 * "Kuru çalıştır" hiçbir şeyi değiştirmez, listeyi buraya getirir; "Uygula" yalnız gün kapalıyken yedekten sonra, yalnız
 * notsuz kesin satırlarda (`elleSecimi`) yerel kopyayı gizler, siteli kopyayı gösterir (fiyatı farklı olanlara dokunmaz,
 * Büyük boyu olmayanın Büyük boyu kapalı kalır); komut onay penceresinde görülen satırların kimlikleriyle gider, kasa
 * yalnız onların o an hâlâ notsuz kesin olanlarını yazar. Kendiliğinden uygulama onayı beklerken kapalı. Bunu bildirmeyen
 * (`ikiz.elleNotsuz` yok, 0.33.1'den eski) kasada "Uygula" kapalı ve kart "yalnız notsuz satırlar" demez: o kasa bütün
 * "Uygulanır" satırlarını yazardı. "Geri al" hepsini döndürür. Sonuçlar Geçmiş'te. Metinler ekranın dilinde (`ikiz.*`);
 * satırın notları (`not`, `uyari`, `bilgi`) ve son uygulamanın iletisi kasanın yazdığı veridir, çevrilmez
 */
type Nedenler = { dene: string | null; uygula: string | null; geri: string | null; oto: string | null; otoIptal: string | null };
/**
 * Satır düzeltmeleri (0.42.0, yardimci.ts `ikizDuzeltmeNedeni`): alan yoksa düğme görünmez (kasa işlemi bilmiyor), null
 * açık, metin kapalı düğmenin nedeni
 */
type Duzeltmeler = { istasyon?: string | null; platform?: string | null };

export function IkizKarti({ ikiz, nedenler, duzeltme = {}, gonder }: { ikiz: IkizOzeti; nedenler: Nedenler; duzeltme?: Duzeltmeler; gonder: SekmeProps['gonder'] }) {
  const boot = useBoot();
  const t = useYonetimT();
  const dil = useDilDegeri();
  const [bekle, setBekle] = useState<'dene' | 'uygula' | 'geri' | null>(null);
  // Gönderilmekte olan satır düzeltmesi (`istasyon:<yerelId>` ya da `platform:<yerelId>`)
  const [duzeltilen, setDuzeltilen] = useState<string | null>(null);
  const [tumu, setTumu] = useState(false);
  const plan = ikiz.plan;
  // Elle "Uygula"nın satırları: dikkat notlu, elle eşlenen, kaldırma ve temizlik dışarıda (nedeni ve yolu satırda). Yalnız
  // bunu bildiren kasada (`elleNotsuz`) anlatılır; eski kasada düğme kapalı (ikizNedeni)
  const notsuz = ikiz.elleNotsuz === true;
  const elle = useMemo(() => (plan ? elleSecimi(plan.satirlar) : { secilen: [], disarida: [] }), [plan]);
  const disaridaNedeni = useMemo(() => new Map<IkizSatiri, string>(elle.disarida.map((d) => [d.satir, ikizDisaridaNedeni(d, t)])), [elle, t]);
  const dokum = ikizDokumu(elle.disarida, t);

  const gonderIstek = async (islem: 'dene' | 'uygula' | 'geri') => {
    if (bekle || nedenler[islem]) return;
    if (islem !== 'dene') {
      // Uygulamanın görünen sonuçları: ad değişen ve Büyük boyu kapanan satırlar (uygulanacaklardan), dışarıda kalanlar
      const uyg = elle.secilen;
      const adDegisen = uyg.filter((s) => s.ikiz && s.ikiz !== s.yerel).length;
      const lKapanan = uyg.filter((s) => s.lKapanir).length;
      const ayrinti = [
        adDegisen ? t('ikiz.ayrinti.ad', { n: adDegisen }) : '',
        lKapanan ? t('ikiz.ayrinti.buyuk', { n: lKapanan }) : '',
        elle.disarida.length ? t('ikiz.ayrinti.disarida', { n: elle.disarida.length, dokum }) : '',
      ].filter(Boolean);
      const ok = await confirmDialog(
        islem === 'uygula'
          ? {
              title: t('ikiz.uygula.soru'),
              body: t('ikiz.uygula.govde', { n: uyg.length, ayrinti: ayrinti.length ? ` ${ayrinti.join('. ')}.` : '' }),
              confirmLabel: t('ikiz.uygula'),
              tone: 'primary',
            }
          : {
              title: t('ikiz.geri.soru'),
              body: t('ikiz.geri.govde'),
              confirmLabel: t('ikiz.geriAl'),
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
    const r = ikizIstasyonDuzeltmesi(s, boot, t);
    if (!r || !('veri' in r) || duzeltilen || duzeltme.istasyon) return;
    const ok = await confirmDialog({
      title: t('ikiz.fis.soru'),
      body: t('ikiz.fis.govde', { ikiz: s.ikiz ?? '', yer: r.yer, yerel: s.yerel }),
      confirmLabel: t('ikiz.fis.esitle'),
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
      title: t('ikiz.platform.soru'),
      body: t('ikiz.platform.govde', { yerel: s.yerel, ikiz: s.ikiz ?? '' }),
      confirmLabel: t('ikiz.platform.onay'),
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
    ? `${t('ikiz.alt.uygulandi', { an: tarihSaat(ikiz.uygulama.at, dil), kim: ikiz.uygulama.kim, n: ikiz.uygulama.urun })}${ikiz.uygulama.lKapali ? t('ikiz.alt.buyukKapali', { n: ikiz.uygulama.lKapali }) : ''}`
    : ikiz.aday
      ? t('ikiz.alt.aday', { n: ikiz.aday })
      : t('ikiz.alt.yok');
  const neden = nedenler.dene ?? nedenler.uygula;

  return (
    <Card
      title={t('ikiz.baslik')}
      subtitle={durum}
      actions={
        <div className="flex flex-wrap gap-2">
          <Button variant="secondary" disabled={!!nedenler.dene || bekle !== null} title={nedenler.dene ?? undefined} loading={bekle === 'dene'} onClick={() => void gonderIstek('dene')}>
            {t('ikiz.dene')}
          </Button>
          <Button variant="primary" disabled={!!nedenler.uygula || bekle !== null} title={nedenler.uygula ?? undefined} loading={bekle === 'uygula'} onClick={() => void gonderIstek('uygula')}>
            {t('ikiz.uygula')}
          </Button>
          {ikiz.uygulama && (
            <Button variant="ghost" disabled={!!nedenler.geri || bekle !== null} title={nedenler.geri ?? undefined} loading={bekle === 'geri'} onClick={() => void gonderIstek('geri')}>
              {t('ikiz.geriAl')}
            </Button>
          )}
        </div>
      }
    >
      {neden && <p className={cn('border-b border-[var(--admin-divider)] px-5 py-2.5', NEDEN)}>{neden}</p>}
      {plan && (
        <>
          <p className={cn('border-b border-[var(--admin-divider)] px-5 py-2.5', NOT)}>
            {t('ikiz.ozet', { an: tarihSaat(plan.at, dil), uygulanir: plan.sayilar.uygulanir, fiyat: plan.sayilar.fiyatFarki, belirsiz: plan.sayilar.belirsiz, zaten: plan.sayilar.zaten })}
            {notsuz && plan.sayilar.uygulanir > 0 && (
              <>
                <br />
                {t('ikiz.ozet.uygula', { n: elle.secilen.length })}
                {elle.disarida.length ? t('ikiz.ozet.disarida', { n: elle.disarida.length, dokum }) : ''}
                {plan.kesilen ? t('ikiz.ozet.kesilen', { n: plan.kesilen }) : ''}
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
                  <Badge tone={DURUM_TON[s.durum]}>{t(`ikiz.durum.${s.durum}`)}</Badge>
                  <span className="text-[13px] text-muted">
                    {s.yerelFiyat}
                    {s.ikizFiyat ? t('ikiz.satir.siteli', { fiyat: s.ikizFiyat }) : ''}
                  </span>
                </div>
                <p className={cn('mt-0.5', NOT)}>{ikizNotu(s.not, dil)}</p>
                {s.uyari && <p className={cn('mt-0.5', NEDEN)}>{t('ikiz.satir.dikkat', { metin: ikizNotu(s.uyari, dil) })}</p>}
                <SatirDuzeltmesi
                  istasyon={duzeltme.istasyon !== undefined ? ikizIstasyonDuzeltmesi(s, boot, t) : null}
                  platform={duzeltme.platform !== undefined && !!ikizPlatformDuzeltmesi(s)}
                  nedenler={duzeltme}
                  bekleyen={duzeltilen}
                  yerelId={s.yerelId}
                  onIstasyon={() => void istasyonEsitle(s)}
                  onPlatform={() => void platformTasi(s)}
                />
                {s.bilgi && <p className={cn('mt-0.5', NOT)}>{t('ikiz.satir.bilgi', { metin: ikizNotu(s.bilgi, dil) })}</p>}
                {notsuz && disaridaNedeni.has(s) && <p className={cn('mt-0.5', NOT)}>{t('ikiz.satir.disinda', { neden: disaridaNedeni.get(s) ?? '' })}</p>}
              </li>
            ))}
          </ul>
          {plan.satirlar.length > 12 && (
            <div className="px-5 py-2">
              <Button size="sm" variant="ghost" onClick={() => setTumu((v) => !v)}>
                {tumu ? t('ikiz.kisalt') : plan.kesilen ? t('ikiz.tumuKesik', { n: plan.satirlar.length, k: plan.kesilen }) : t('ikiz.tumu', { n: plan.satirlar.length })}
              </Button>
            </div>
          )}
        </>
      )}
      {ikiz.geri && !ikiz.uygulama && <p className={cn('border-t border-[var(--admin-divider)] px-5 py-2.5', NOT)}>{t('ikiz.sonGeri', { an: tarihSaat(ikiz.geri.at, dil), kim: ikiz.geri.kim })}</p>}
      {ikiz.oto && <OtoBolumu ikiz={ikiz} neden={nedenler.oto} iptalNedeni={nedenler.otoIptal} gonder={gonder} />}
      <p className={cn('px-5 py-3', NOT)}>
        {t('ikiz.not.dene')} {t(notsuz ? 'ikiz.not.uygula' : 'ikiz.not.eski')} {t('ikiz.not.son')}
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
  const t = useYonetimT();
  if (!istasyon && !platform) return null;
  return (
    <div className="mt-1.5 flex flex-wrap items-center gap-2">
      {istasyon &&
        ('veri' in istasyon ? (
          <Button size="sm" variant="secondary" disabled={!!nedenler.istasyon || bekleyen !== null} title={nedenler.istasyon ?? undefined} loading={bekleyen === `istasyon:${yerelId}`} onClick={onIstasyon}>
            {t('ikiz.fis.esitle')}
          </Button>
        ) : (
          <p className={NOT}>{t('ikiz.fis.olmaz', { neden: istasyon.neden })}</p>
        ))}
      {platform && (
        <Button size="sm" variant="secondary" disabled={!!nedenler.platform || bekleyen !== null} title={nedenler.platform ?? undefined} loading={bekleyen === `platform:${yerelId}`} onClick={onPlatform}>
          {t('ikiz.platform.tasi')}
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
  const t = useYonetimT();
  const dil = useDilDegeri();
  const plan = ikiz.plan;
  const secim = useMemo(() => (plan ? otoSecimi(plan.satirlar) : { secilen: [], disarida: [] }), [plan]);
  const secilen = secim.secilen.filter((s) => !cikan.has(s.yerelId));
  const haric = secim.secilen.filter((s) => cikan.has(s.yerelId)).map((s) => s.yerel);

  const onayla = async () => {
    if (bekle || neden || !plan || !secilen.length) return;
    const adDegisen = secilen.filter((s) => s.ikiz && s.ikiz !== s.yerel).length;
    const lKapanan = secilen.filter((s) => s.lKapanir).length;
    const ok = await confirmDialog({
      title: t('ikiz.oto.soru'),
      body: t('ikiz.oto.govde', {
        n: secilen.length,
        ad: adDegisen ? t('ikiz.oto.govdeAd', { n: adDegisen }) : '',
        buyuk: lKapanan ? t('ikiz.oto.govdeBuyuk', { n: lKapanan }) : '',
        haric: !haric.length ? '' : haric.length > 5 ? t('ikiz.oto.govdeHaricCok', { adlar: haric.slice(0, 5).join(', '), n: haric.length - 5 }) : t('ikiz.oto.govdeHaric', { adlar: haric.join(', ') }),
      }),
      confirmLabel: t('ikiz.oto.onayla'),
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
    const ok = await confirmDialog({ title: t('ikiz.oto.geriCek.soru'), body: t('ikiz.oto.geriCek.govde'), confirmLabel: t('ikiz.oto.geriCek.onay'), tone: 'danger' });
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
          {t('ikiz.oto.baslik')}
        </h3>
        {oto.onay ? (
          <Button variant="ghost" disabled={!!iptalNedeni || bekle} title={iptalNedeni ?? undefined} loading={bekle} onClick={() => void geriCek()}>
            {t('ikiz.oto.geriCek')}
          </Button>
        ) : (
          <Button variant="secondary" disabled={!!neden || bekle || !secilen.length} title={neden ?? undefined} loading={bekle} onClick={() => void onayla()}>
            {plan && !neden ? t('ikiz.oto.onayVerSatir', { n: secilen.length }) : t('ikiz.oto.onayVer')}
          </Button>
        )}
      </div>
      {oto.onay ? (
        <p className={cn('px-5 py-2.5', NOT)} role="status">
          <Badge tone="info">{t('ikiz.oto.bekliyor')}</Badge>{' '}
          {t('ikiz.oto.bekliyorMetin', { kim: oto.onay.kim, an: tarihSaat(oto.onay.at, dil), n: oto.onay.satir, haric: oto.onay.haric.length ? t('ikiz.oto.bekliyorHaric', { adlar: oto.onay.haric.join(', ') }) : '' })}
        </p>
      ) : (
        neden && <p className={cn('px-5 py-2.5', NEDEN)}>{neden}</p>
      )}
      {oto.sonuc && (
        <div className={cn('px-5 py-2.5', NOT)}>
          <p>
            <Badge tone={oto.sonuc.durum === 'uygulandi' ? 'success' : 'warning'}>{oto.sonuc.durum === 'uygulandi' ? t('ikiz.oto.uygulandi') : t('ikiz.oto.uygulanmadi')}</Badge>{' '}
            {t('ikiz.oto.sonuc', { an: tarihSaat(oto.sonuc.at, dil), kim: oto.sonuc.kim, mesaj: gecmisMetni(oto.sonuc.mesaj, dil) })}
          </p>
          {oto.sonuc.adlar.length > 0 && (
            <details className="mt-1">
              <summary className="flex min-h-11 cursor-pointer items-center font-medium text-ink-2">{t('ikiz.oto.uygulananlar', { n: oto.sonuc.adlar.length })}</summary>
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
            {acik ? t('ikiz.oto.gizle') : t('ikiz.oto.gor', { n: secilen.length, toplam: secim.secilen.length })}
          </Button>
          {acik && (
            <>
              <ul aria-label={t('ikiz.oto.satirlar')} className="mt-1">
                {secim.secilen.map((s) => (
                  <li key={s.yerelId}>
                    <label className="flex min-h-11 cursor-pointer items-center gap-3 py-1.5 text-sm">
                      <input type="checkbox" checked={!cikan.has(s.yerelId)} onChange={() => degistir(s.yerelId)} className="size-5 shrink-0 accent-[var(--admin-primary)] pointer-fine:size-4" />
                      <span className="min-w-0 flex-1 text-ink">
                        {s.yerel}
                        {s.ikiz && s.ikiz !== s.yerel ? ` → ${s.ikiz}` : ''}
                        <span className="text-muted"> · {s.yerelFiyat}{s.lKapanir ? t('ikiz.oto.buyukKapali') : ''}</span>
                        {s.bilgi && <span className="block text-[13px] text-muted">{ikizNotu(s.bilgi, dil)}</span>}
                      </span>
                    </label>
                  </li>
                ))}
              </ul>
              {secim.disarida.length > 0 && (
                <>
                  <p className={cn('mt-2', NOT)}>{t('ikiz.oto.disarida', { n: secim.disarida.length })}</p>
                  <ul className={cn('mt-1 list-disc pl-5', NOT)}>
                    {secim.disarida.map(({ satir: s, grup }) => (
                      <li key={`${s.tur}-${s.yerelId}`}>
                        {s.yerel}
                        {s.ikiz ? ` → ${s.ikiz}` : ''}: {ikizDisaridaNedeni({ satir: s, grup }, t, true)}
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
        {t('ikiz.oto.not', { adlar: OTO_HARIC.join(t('ikiz.oto.ve')) })}
      </p>
    </section>
  );
}
