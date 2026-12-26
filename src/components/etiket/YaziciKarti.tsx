import { useQueryClient } from '@tanstack/react-query';
import { Minus, Plus } from 'lucide-react';
import { type FormEvent, useEffect, useId, useMemo, useRef, useState } from 'react';
import { baskiOlcusu, boyYazimi, type Etiket, type HazirRulo, hazirMi, RULO_HAZIR, RULO_SINIRI, type RuloBoyu, ruloOlcusu, VARSAYILAN_RULO } from '@shared/etiket';
import { type Koyuluk, KOYULUKLAR } from '@shared/etiket-dil';
import { type DenemeSonucuDTO, type DenemeYaniti, type EtiketAyariDTO, type EtiketCihaziDTO, type EtiketEkraniDTO, KAYDIRMA_ADIMI, KAYDIRMA_EN_COK } from '@shared/etiket-ekrani';
import { paraAyari } from '@shared/money';
import { Button, IconButton } from '@/components/ui/Button';
import { confirmDialog } from '@/components/ui/Confirm';
import { Field, Input, Segmented, Toggle } from '@/components/ui/Field';
import { Badge, Card, Notice } from '@/components/ui/misc';
import { ApiError, errorMessage, patch, post } from '@/lib/api';
import { toast } from '@/lib/toast';
import { kaydirmaTasiyor } from './EtiketResmi';
import { ETIKET_DURUM_KEY } from './IsKarti';
import { denemeBeklemesi, denemeSozu, hazirlikSozu, kopukSozu, useEtiketT } from './metin';

/** Düzgün çıkmayan etiketin nasıl çıktığı; çaresi `etiket.yazici.care.{ad}.metin`. Çerçevenin boyu ayrıca sorulur (`kucuk`, `tasti`) */
const CARELER = ['bos', 'harfler', 'kaymis'] as const;
type Care = (typeof CARELER)[number];

const RULOLAR = Object.keys(RULO_HAZIR) as HazirRulo[];
/** Etiket yazıcısı olarak seçilemeyen */
const engelli = (c: EtiketCihaziDTO) => c.sinif === 'fis' || c.sinif === 'desteklenmiyor' || c.engel === 'fis_secili';

/**
 * Etiket yazıcısı: bağlı mı, neden basmıyor, rulonun boyu ve baskı ayarı. Yazıcı kendiliğinden bağlanır; birden çok ya da
 * tanınmayan yazıcı varsa kişi seçer. Ayar `ayar.yonet` ister, kasiyer yalnız durumu görür
 */
export function YaziciKarti({ ekran, ayarlar, etiket }: { ekran: EtiketEkraniDTO; ayarlar: boolean; etiket: Etiket | null }) {
  const t = useEtiketT();
  const qc = useQueryClient();
  const { yazici: y, ayar } = ekran;
  const { rulo } = baskiOlcusu(ayar);
  const tasiyor = useMemo(() => ayarlar && kaydirmaTasiyor(etiket, ayar), [ayarlar, etiket, ayar]);
  const [mesgul, setMesgul] = useState(false);
  const [deneme, setDeneme] = useState<DenemeSonucuDTO | null>(null);
  /**
   * Dili bilinen yazıcıda etiket düzgün çıkmadı: nasıl çıktığı sorulur (`sor`), çaresi kartta kalır. `ciktiMi`: her şeyini
   * kendisi söyleyen Zebra'nın deneme etiketi; yanıtı saklanmaz, yalnız çareyi açar
   */
  const [care, setCare] = useState<'ciktiMi' | 'sor' | Care | null>(null);
  const isVar = ekran.is?.asama === 'suruyor' || ekran.is?.asama === 'bekliyor';
  const basiyor = isVar || !!y.deneme;
  const kapali = mesgul || basiyor;
  const secilebilir = !y.bagli && y.cihazlar.some((c) => !engelli(c));

  // Yeni bağlanan yazıcı bir kez söylenir (ekran açılırken bağlı olan değil)
  const bagli = y.bagli ? y.bagli.ad || t('etiket.yazici.adsiz') : null;
  const yol = y.cihazlar.find((c) => c.bagli)?.yol ?? null;
  const onceki = useRef(bagli);
  useEffect(() => {
    if (bagli && !onceki.current && !y.sanal) toast.ok(t('etiket.yazici.bagli', { ad: bagli }));
    onceki.current = bagli;
  }, [bagli, y.sanal, t]);
  // Etiketin nasıl çıktığı, onu basan yazıcıya sorulur: başka yazıcı bağlanınca (adı aynı olsa da) soru ve çare kalkar
  useEffect(() => {
    setDeneme(null);
    setCare(null);
  }, [yol]);

  const calistir = async <T,>(fn: () => Promise<T>): Promise<T | undefined> => {
    setMesgul(true);
    try {
      return await fn();
    } catch (e) {
      toast.err(errorMessage(e));
      if (e instanceof ApiError && e.code === 'etiket_deneme_eski') setDeneme(null);
      void qc.invalidateQueries({ queryKey: ETIKET_DURUM_KEY });
    } finally {
      setMesgul(false);
    }
  };
  const yaz = (e: EtiketEkraniDTO) => qc.setQueryData(ETIKET_DURUM_KEY, e);
  const ayarla = (g: Partial<Omit<EtiketAyariDTO, 'surum' | 'enCok' | 'nokta'>> & { cihaz?: string | null; onay?: boolean }) => calistir(async () => yaz(await patch<EtiketEkraniDTO>('/etiket/yazici', g)));
  const sec = async (c: EtiketCihaziDTO) => {
    const iste = (onay?: boolean) => patch<EtiketEkraniDTO>('/etiket/yazici', { cihaz: c.yol, ...(onay ? { onay } : {}) });
    const sor = () => confirmDialog({ title: t('etiket.yazici.fisOnayBaslik'), body: t('etiket.yazici.fisOnayMetin'), confirmLabel: t('etiket.yazici.kullan') });
    await calistir(async () => {
      if (c.engel === 'fis' && !(await sor())) return;
      try {
        yaz(await iste(c.engel === 'fis'));
      } catch (e) {
        // Fişler bu arada bu yazıcıya geçmiş
        if (!(e instanceof ApiError && e.code === 'etiket_yazici_onay')) throw e;
        if (await sor()) yaz(await iste(true));
      }
    });
  };
  const denemeSonucu = (r: DenemeSonucuDTO | undefined) => {
    if (!r) return;
    setDeneme(r.sor ? r : null);
    setCare(!r.sor && r.dil === 'zpl' && !r.bekliyor && !r.neden ? 'ciktiMi' : null);
    // Yazıcı aldı ama kâğıdı yok dedi: etiket çıkmamış olabilir
    if (r.bekliyor) return;
    if (r.neden) toast.warn(t(denemeBeklemesi(r.neden, ayarlar)));
    else if (!r.sor) toast.ok(t('etiket.yazici.gonderildi'));
  };
  const yanitla = async (sonuc: DenemeYaniti, secilen: Care | null = null) => {
    // Dili bilinmiyorsa önce öteki dil denenir; biliniyorsa etiketin nasıl çıktığı sorulur
    if (sonuc === 'bozuk' && y.dil && !secilen) return setCare('sor');
    if (!deneme) return setCare(secilen);
    const r = await calistir(() => post<DenemeSonucuDTO>('/etiket/yazici/deneme-sonucu', { dil: deneme.dil, dpi: deneme.dpi, sonuc }));
    if (!r) return;
    setDeneme(r.sor ? r : null);
    setCare(r.dil ? secilen : null);
    if (!r.dil) toast.err(`${t('etiket.yazici.dilYok')}. ${t('etiket.yazici.calismaz')}`);
    else if (r.neden && !r.bekliyor) toast.warn(t(denemeBeklemesi(r.neden, ayarlar)));
    void qc.invalidateQueries({ queryKey: ETIKET_DURUM_KEY });
  };

  // Çözünürlüğünü yazıcı söylemediyse çerçevenin boyu da sorulur: küçük kalan 300 dpi, taşan 203 dpi denenir
  const yanitlar: [DenemeYaniti, string][] = !deneme
    ? [['duzgun', t('etiket.yazici.yanit.duzgun')], ['bozuk', t('etiket.yazici.yanit.bozuk')]]
    : deneme.dpi
      ? [['duzgun', t('etiket.yazici.yanit.duzgun')], deneme.dpi === 203 ? ['kucuk', t('etiket.yazici.yanit.kucuk')] : ['tasti', t('etiket.yazici.yanit.tasti')], ['bozuk', t('etiket.yazici.yanit.bozuk')]]
      : [['duzgun', t('etiket.evet')], ['bozuk', t('etiket.hayir')]];
  const caresi = CARELER.find((c) => c === care);
  const hazirlik = hazirlikSozu(y, ayarlar);
  const engel = kopukSozu(y);
  const durum = engel
    ? t(...engel)
    : secilebilir
      ? ayarlar
        ? t('etiket.yazici.secin')
        : null
      : t(y.cihazlar.some((c) => c.sinif === 'desteklenmiyor') ? 'etiket.yazici.kullanilamaz' : y.cihazlar.length ? 'etiket.yazici.yalnizFis' : 'etiket.yazici.yok');
  // Kasiyer yazıcı bağlı değilken görür: takılı olanın neden basmadığı yazar, düğmesi yoktur
  const secilecek = (ayarlar || !bagli) && y.cihazlar.some((c) => !c.bagli) ? y.cihazlar : [];
  const sayi = (n: number) => new Intl.NumberFormat(paraAyari().yerel, { maximumFractionDigits: 1 }).format(n);

  return (
    <Card title={t('etiket.yazici.baslik')} actions={y.sanal ? <Badge>{t('etiket.yazici.deneme')}</Badge> : undefined}>
      <div className="space-y-4 p-5">
        {bagli ? (
          <p className="text-sm font-medium">{t('etiket.yazici.bagli', { ad: bagli })}</p>
        ) : (
          <Notice tone={y.kopru === 'baslatiliyor' || y.kopru === 'kapali' ? 'info' : 'warn'}>
            {durum && <p>{durum}</p>}
            {!ayarlar && secilebilir && <p className={durum ? 'mt-1' : undefined}>{t('etiket.yazici.ayarYetkisi')}</p>}
          </Notice>
        )}
        {/* Düğmesi listenin üstünde (IsKarti.tsx YarimUyarisi) */}
        {y.yarim && <p className="text-sm text-[var(--admin-danger-ink)]">{t('etiket.yazici.yarim')}</p>}
        {y.deneme?.asama === 'suruyor' && <p role="status" className="text-sm text-muted">{t(denemeSozu(y.deneme, ayarlar))}</p>}
        {y.deneme?.asama === 'bekliyor' && <Notice tone="warn" role="alert">{t(denemeSozu(y.deneme, ayarlar))}</Notice>}
        {bagli && y.dil === 'zpl' && y.dpi && !deneme?.dpi && <p className="text-sm text-muted">{t('etiket.yazici.dpi', { n: y.dpi })}</p>}
        {bagli && hazirlik && !deneme && !y.deneme && !care && <Notice tone="warn">{t(hazirlik)}</Notice>}
        {bagli && caresi && !deneme && !y.deneme && (
          <Notice tone="warn">
            {/* Dili kişi öğretti: yanlışsa yeniden seçilince baştan sorulur */}
            <p>{t(caresi === 'harfler' && y.dilSorulur ? 'etiket.yazici.care.harfler.sec' : `etiket.yazici.care.${caresi}.metin`)}</p>
            {caresi === 'kaymis' && y.dil === 'zpl' && <p className="mt-1">{t('etiket.yazici.care.kaymis.ust')}</p>}
          </Notice>
        )}
        {y.cihazlar.some((c) => c.baskaProgram) && <Notice tone="warn">{t('hata.etiket_baska_program')}</Notice>}
        {ayar.enCok !== null && ayar.enCok < rulo.en && <p className="text-sm text-muted">{t('etiket.yazici.dar', { n: ayar.enCok })}</p>}
        {y.fisPenceresi && <Notice tone="info">{t('etiket.yazici.fisPenceresi')}</Notice>}
        {y.fisYazicisiYok && !y.fisPenceresi && <p className="text-sm text-muted">{t('etiket.yazici.fisYok')}</p>}
        {bagli && care === 'sor' && !y.deneme && (
          <Notice tone="info" title={t('etiket.yazici.care.sor')}>
            {y.dilSorulur && <p>{t('etiket.yazici.hicCikmadi')}</p>}
            <div className="mt-2 flex flex-wrap gap-2">
              {CARELER.map((ad) => (
                <Button key={ad} size="lg" wrap disabled={kapali} onClick={() => void yanitla('bozuk', ad)}>
                  {t(`etiket.yazici.care.${ad}`)}
                </Button>
              ))}
            </div>
          </Notice>
        )}
        {(deneme ? care !== 'sor' : bagli && care === 'ciktiMi' && !y.deneme) && (
          <Notice tone="info" title={deneme?.dpi ? undefined : t('etiket.yazici.ciktiMi')}>
            {deneme?.dpi && <p>{t('etiket.yazici.nasilCikti', { n: deneme.dpi })}</p>}
            <div className="mt-2 flex flex-wrap gap-2">
              {yanitlar.map(([sonuc, ad]) => (
                <Button key={sonuc} size="lg" wrap disabled={kapali} onClick={() => void yanitla(sonuc)}>
                  {ad}
                </Button>
              ))}
            </div>
          </Notice>
        )}

        {secilecek.length > 0 && (
          <section aria-label={t('etiket.yazici.takili')}>
            <h3 className="text-[13px] font-medium text-muted">{t('etiket.yazici.takili')}</h3>
            <ul className="mt-1 divide-y divide-[var(--admin-divider)]">
              {secilecek.map((c) => (
                <Cihaz key={c.yol} c={c} kapali={kapali} onSec={ayarlar ? () => void sec(c) : null} />
              ))}
            </ul>
          </section>
        )}

        {ayarlar ? (
          <>
            <div>
              <p className="mb-1.5 text-[13px] font-medium">{t('etiket.yazici.boy')}</p>
              <BoySecimi rulo={ayar.rulo} basiyor={basiyor} kapali={kapali} onSec={(yeni) => void ayarla({ rulo: yeni })} />
              {basiyor && <p className="mt-1.5 text-xs text-muted">{t('etiket.yazici.isBitince')}</p>}
            </div>
            {bagli && (
              <div className="space-y-2">
                <div className="flex flex-wrap gap-2">
                  <Button size="lg" disabled={kapali || y.yarim || !y.dil} onClick={() => void calistir(() => post<DenemeSonucuDTO>('/etiket/yazici/hizala', {})).then(denemeSonucu)}>
                    {t('etiket.yazici.hizala')}
                  </Button>
                  <Button size="lg" disabled={kapali || y.yarim} onClick={() => void calistir(() => post<DenemeSonucuDTO>('/etiket/yazici/deneme', {})).then(denemeSonucu)}>
                    {t('etiket.yazici.denemeBas')}
                  </Button>
                </div>
                <p className="text-xs text-muted">{t('etiket.yazici.hizalaIpucu')}</p>
              </div>
            )}
            <details className="group">
              <summary className="flex min-h-11 cursor-pointer items-center text-sm font-medium">{t('etiket.yazici.ayar')}</summary>
              <div className="space-y-4 pt-2">
                <fieldset>
                  <legend className="mb-1.5 text-[13px] font-medium">{t('etiket.yazici.kaydir')}</legend>
                  <div className="space-y-2">
                    {(['sag', 'asagi'] as const).map((alan) => {
                      const ad = t(`etiket.yazici.${alan}`);
                      return (
                        <div key={alan} className="flex items-center gap-2">
                          <span className="min-w-0 flex-1 text-sm">{ad}</span>
                          <IconButton variant="secondary" size="lg" label={t('etiket.yazici.azalt', { ad })} disabled={kapali || ayar[alan] <= -KAYDIRMA_EN_COK} onClick={() => void ayarla({ [alan]: ayar[alan] - KAYDIRMA_ADIMI })}>
                            <Minus className="size-4" />
                          </IconButton>
                          <span className="tabular w-16 text-center text-sm">{t('etiket.yazici.mm', { n: sayi(ayar[alan]) })}</span>
                          <IconButton variant="secondary" size="lg" label={t('etiket.yazici.artir', { ad })} disabled={kapali || ayar[alan] >= KAYDIRMA_EN_COK} onClick={() => void ayarla({ [alan]: ayar[alan] + KAYDIRMA_ADIMI })}>
                            <Plus className="size-4" />
                          </IconButton>
                        </div>
                      );
                    })}
                  </div>
                  {tasiyor && <Notice tone="warn" className="mt-2">{t('etiket.yazici.tasiyor')}</Notice>}
                </fieldset>
                <Toggle block checked={ayar.ters} disabled={kapali} onChange={(ters) => void ayarla({ ters })} label={t('etiket.yazici.ters')} />
                {bagli && y.dil === 'zpl' && <Toggle block checked={!!ayar.ustSifir} disabled={kapali} onChange={(ustSifir) => void ayarla({ ustSifir })} label={t('etiket.yazici.ustSifir')} />}
                <div>
                  <p className="mb-1.5 text-[13px] font-medium">{t('etiket.yazici.koyuluk')}</p>
                  <Segmented<Koyuluk> wrap disabled={basiyor} label={t('etiket.yazici.koyuluk')} value={ayar.koyuluk} onChange={(koyuluk) => koyuluk !== ayar.koyuluk && !kapali && void ayarla({ koyuluk })} options={KOYULUKLAR.map((k) => ({ value: k, label: t(`etiket.yazici.koyuluk.${k}`) }))} />
                </div>
                {(bagli || y.kopuk) && !y.sanal && (
                  <Button disabled={kapali} onClick={() => void ayarla({ cihaz: null })}>
                    {t('etiket.yazici.birak')}
                  </Button>
                )}
              </div>
            </details>
          </>
        ) : (
          <p className="text-sm text-muted">
            {t('etiket.yazici.boy')}: {t('etiket.yazici.boyDeger', { en: rulo.en, boy: rulo.boy })}
          </p>
        )}
      </div>
    </Card>
  );
}

/** Etiketin boyu: hazır boylar ya da kişinin yazdığı. "Başka boy" yalnız alanları açar, boy Kaydet'e basınca değişir */
function BoySecimi({ rulo, basiyor, kapali, onSec }: { rulo: RuloBoyu; basiyor: boolean; kapali: boolean; onSec: (rulo: RuloBoyu) => void }) {
  const t = useEtiketT();
  const [acik, setAcik] = useState(false);
  // Kaydedilen ya da başka ekranda değişen boy yeniden kayıttan okunur
  useEffect(() => setAcik(false), [rulo]);
  const kendi = acik || !hazirMi(rulo);
  const sec = (v: HazirRulo | 'baska') => {
    setAcik(v === 'baska');
    if (v !== 'baska' && v !== rulo && !kapali) onSec(v);
  };
  return (
    <>
      <Segmented<HazirRulo | 'baska'>
        wrap
        disabled={basiyor}
        label={t('etiket.yazici.boy')}
        value={kendi ? 'baska' : (rulo as HazirRulo)}
        onChange={sec}
        options={[...RULOLAR.map((r) => ({ value: r, label: `${RULO_HAZIR[r].en} x ${RULO_HAZIR[r].boy}` })), { value: 'baska', label: t('etiket.yazici.baskaBoy') }]}
      />
      {kendi && <KendiBoyu key={rulo} rulo={rulo} kapali={kapali} onKaydet={(yeni) => (yeni === rulo ? setAcik(false) : onSec(yeni))} />}
    </>
  );
}

/** Aralığın dışındaki boy gönderilmez: aralık yazar, eski boy kalır (sunucu da aynı `ruloOlcusu` ile denetler) */
function KendiBoyu({ rulo, kapali, onKaydet }: { rulo: RuloBoyu; kapali: boolean; onKaydet: (rulo: RuloBoyu) => void }) {
  const t = useEtiketT();
  const olcu = ruloOlcusu(rulo) ?? RULO_HAZIR[VARSAYILAN_RULO];
  const kayitli = hazirMi(rulo) ? null : olcu;
  const uyariId = useId();
  const [yazilan, setYazilan] = useState({ en: `${kayitli?.en ?? ''}`, boy: `${kayitli?.boy ?? ''}` });
  const [hatali, setHatali] = useState(false);
  const yazim = boyYazimi(yazilan);
  const kaydet = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setHatali(!yazim.rulo);
    if (!yazim.rulo) e.currentTarget.querySelectorAll('input')[yazim.hatali.en ? 0 : 1]?.focus();
    else if (!kapali) onKaydet(yazim.rulo);
  };
  const { enEnAz, enEnCok, boyEnAz, boyEnCok } = RULO_SINIRI;
  return (
    <form noValidate onSubmit={kaydet} className="mt-3 space-y-2" data-etiket-kendi-boyu>
      <div className="flex flex-wrap items-end gap-2">
        {([['en', 'genislik', enEnAz, enEnCok], ['boy', 'yukseklik', boyEnAz, boyEnCok]] as const).map(([alan, ad, enAz, enCok]) => (
          <Field key={alan} label={t(`etiket.yazici.${ad}`)} className="min-w-0 flex-[1_1_6.5rem]">
            <Input
              inputMode="numeric"
              enterKeyHint="done"
              maxLength={6}
              placeholder={`${enAz}-${enCok}`}
              value={yazilan[alan]}
              disabled={kapali}
              aria-invalid={(hatali && yazim.hatali[alan]) || undefined}
              aria-describedby={hatali && yazim.hatali[alan] ? uyariId : undefined}
              onChange={(e) => {
                setYazilan({ ...yazilan, [alan]: e.target.value });
                setHatali(false);
              }}
            />
          </Field>
        ))}
        <Button type="submit" disabled={kapali} className="max-sm:w-full">
          {t('etiket.yazici.boyuKaydet')}
        </Button>
      </div>
      {!hatali && yazim.rulo !== rulo && <p className="text-[13px] leading-5 text-muted">{t('etiket.yazici.boyuKaydedilmedi', { en: olcu.en, boy: olcu.boy })}</p>}
      {hatali && (
        <p id={uyariId} role="alert" className="text-[13px] leading-5 text-[var(--admin-danger-ink)]">
          {t('hata.etiket_boyu', RULO_SINIRI)}
        </p>
      )}
    </form>
  );
}

/** Takılı bir yazıcı: etiket yazıcısı olabiliyorsa düğmesi (`onSec` null: kişi seçemez), olamıyorsa nedeni */
function Cihaz({ c, kapali, onSec }: { c: EtiketCihaziDTO; kapali: boolean; onSec: (() => void) | null }) {
  const t = useEtiketT();
  const kapaliCihaz = engelli(c);
  const sorulur = !kapaliCihaz && (c.sinif === 'bilinmiyor' || c.engel === 'kapi');
  const not =
    c.engel === 'fis_secili'
      ? t(onSec ? 'etiket.yazici.fisSecili' : 'etiket.yazici.fis')
      : c.sinif === 'desteklenmiyor'
        ? t(c.neden === 'cozunurluk' ? 'etiket.yazici.cozunurluk' : 'etiket.yazici.calismaz')
        : c.sinif === 'fis'
          ? t('etiket.yazici.fis')
          : onSec && sorulur && !c.bagli
            ? t('etiket.yazici.sor')
            : null;
  return (
    <li className="flex flex-wrap items-center gap-x-3 gap-y-2 py-3">
      <div className="min-w-0 flex-[1_1_10rem]">
        <p className="text-sm font-medium [overflow-wrap:anywhere]">{c.ad || t('etiket.yazici.adsiz')}</p>
        {not && <p className="text-xs text-muted">{not}</p>}
      </div>
      {c.bagli ? (
        <Badge tone="green">{t('etiket.yazici.kullanilan')}</Badge>
      ) : (
        !kapaliCihaz &&
        onSec && (
          <Button size="lg" wrap disabled={kapali} onClick={onSec}>
            {t(sorulur ? 'etiket.yazici.evetEtiket' : 'etiket.yazici.kullan')}
          </Button>
        )
      )}
    </li>
  );
}
