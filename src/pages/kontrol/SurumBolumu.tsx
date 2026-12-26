import { useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import type { KomutIstegi, KomutTuru, KontrolPaneli } from '@shared/kontrol';
import { kapiAcik } from '@shared/profil-ekranlari';
import { donusOnayi, kalmaOnayi, sabitAciklamasi, SurumSecimi, type SurumSecenegi } from '@/components/admin/SurumSecimi';
import { Button } from '@/components/ui/Button';
import { confirmDialog } from '@/components/ui/Confirm';
import { Card } from '@/components/ui/misc';
import { errorMessage, post } from '@/lib/api';
import { cn } from '@/lib/cn';
import { HesapDilinde, parcala, useHesapDili, useHesapT } from '@/lib/dil';
import { useTick } from '@/lib/hooks';
import { useEkranProfiliOnbellekten } from '@/lib/profilKapisi';
import { magazaAnahtari, sunucuMetni } from '@/lib/sunucu-metni';
import { SurumEtiketi } from '@/components/ui/SurumEtiketi';
import { Terim } from '@/components/ui/Terim';
import { toast } from '@/lib/toast';
import { NEDEN, NOT } from './ortak';
import { donusKasaAdi, gecmisMetni, genelNeden, iptalNedeni, islemNedeni, kalmaDestekli, kasaCevrimici } from './yardimci';

export interface SurumBolumuProps {
  panel: KontrolPaneli;
  /** İşlem kapalıysa nedeni (yardimci.ts islemNedeni: rol, örnek görünüm, kasa durumu) */
  neden: (tur: KomutTuru) => string | null;
  /** Bütün işlemleri kapatan, sayfada zaten yazılı neden (kartta yinelenmez) */
  genel?: string | null;
  /** Komutu panelin kasasına gönderir (KontrolPage ya da Merkez penceresi; hata fırlatır) */
  gonder: (istek: KomutIstegi) => Promise<unknown>;
  /** Şubenin adı: onay penceresi hangi kasaya gittiğini söyler (Tuzla ve Marina aynı panelde) */
  dukkan?: string;
  /**
   * `kart`: Uzaktan yönetim › Kasa sekmesindeki kart; `bolum`: Merkez'in dükkân penceresindeki bölüm (pencerenin iç payı
   * zaten var). İçerik, metinler, denetimler ve rol kuralı ikisinde aynı
   */
  kap: 'kart' | 'bolum';
}

/**
 * Kasanın sürümü (GERİ1): şimdiki sürüm, kanalın son sürümü, kanalın listesi (en çok 10) ve "Bu sürüme dön" (eski sürüm;
 * `surum.donus`) ya da "Bu sürümde kalsın" (kurulu ya da yeni sürüm; `surum.sabit`, kasa biliyorsa). AsilPOS Uzaktan ›
 * Yönetim › Kasa sekmesi ve Merkez'in dükkân penceresi bu tek bileşeni kullanır. Denetimler (gün kapalı, veritabanı uyumu,
 * menünün kaynağı, sabitleme) bulutta kasanın son nabzıyla, kasada yeniden; dönüş öncesi yedek kasada. Yalnız sahip
 * (bulut ve kasa da reddeder); kasa çevrimdışıyken istenmez. Hesabın işi (S-08): seçili şubenin değil hesabın dilinde,
 * seçilmediyse Türkçe
 */
export function SurumBolumu({ panel, neden: nedenTr, genel: genelTr = null, gonder, dukkan, kap }: SurumBolumuProps) {
  const t = useHesapT();
  const dil = useHesapDili();
  const magaza = !kapiAcik('masa', useEkranProfiliOnbellekten());
  const qc = useQueryClient();
  const [bekle, setBekle] = useState(false);
  // Kasanın çevrimiçi olup olmadığı zamanla değişir: düğmeler yoklama gelmeden de kapanır
  const now = useTick(30_000);
  const surum = panel.surum;
  if (!surum) return null;
  // Çağıran nedeni Türkçe verir (kapalı mı, neden kapalı); ekrana hesabın dilinde yazılır
  const neden = (tur: KomutTuru) => (nedenTr(tur) == null ? null : islemNedeni(panel, tur, [], t));
  const genel = genelTr == null ? null : genelNeden(panel, t);
  const cevrimdisi = kasaCevrimici(panel.kasa?.sonGorulme, now) ? null : t('hesap.surum.cevrimdisi');
  const donusNedeni = neden('surum.donus') ?? cevrimdisi;
  const kalVar = kalmaDestekli(panel);
  const kalNedeni = kalVar ? (neden('surum.sabit') ?? cevrimdisi) : null;
  const bekleyenIs = panel.bekleyen.find((b) => (b.tur === 'surum.donus' || b.tur === 'surum.sabit') && !iptalNedeni(panel, b));
  // Son sürüm isteği son 24 saatte reddedildiyse nedeni burada da (Merkez penceresinde Geçmiş sekmesi yok)
  const sonRet = bekleyenIs ? null : (panel.gecmis.find((g) => g.tur === 'surum.donus' || g.tur === 'surum.sabit') ?? null);
  const ret = sonRet?.durum === 'reddedildi' && now - (sonRet.bitti ?? sonRet.at) < 24 * 3_600_000 ? sonRet : null;
  const kapali = donusNedeni ?? (bekleyenIs ? t('hesap.surum.istekBekliyor') : null);
  const kasaAdi = () => donusKasaAdi(dukkan, panel.kasa?.surum, !!panel.kasa, t);
  const son = surum.surumler[0] ?? null;
  const pay = kap === 'kart' ? 'px-5' : '';

  const gonderBekle = async (istek: KomutIstegi) => {
    setBekle(true);
    try {
      await gonder(istek);
    } catch (e) {
      toast.err(sunucuMetni(dil, errorMessage(e, dil)));
    } finally {
      setBekle(false);
    }
  };
  const sureDon = async (s: SurumSecenegi) => {
    // Onay penceresi şubeyi adıyla söyler (Tuzla ve Marina aynı panelde: yanlış şube geri dönmesin)
    const nedenMetni = await donusOnayi(s, kasaAdi(), dil);
    if (!nedenMetni) return;
    await gonderBekle({ tur: 'surum.donus', veri: { build: s.build, surum: s.surum, neden: nedenMetni } });
  };
  const surumdeKal = async (s: SurumSecenegi) => {
    if (!(await kalmaOnayi(s, kasaAdi(), dil))) return;
    await gonderBekle({ tur: 'surum.sabit', veri: { build: s.build, surum: s.surum, neden: '' } });
  };
  const sabitiKaldir = async () => {
    if (!panel.kurulum) return;
    const ok = await confirmDialog({
      title: t('hesap.surum.kaldirSoru'),
      body: t('hesap.surum.kaldirMetin'),
      confirmLabel: t('hesap.surum.kaldir'),
      tone: 'primary',
      dil,
    });
    if (!ok) return;
    setBekle(true);
    try {
      await post('/merkez/sabit-kaldir', { id: panel.kurulum });
      toast.info(t('hesap.surum.kaldirildi'));
      void qc.invalidateQueries();
    } catch (e) {
      toast.err(sunucuMetni(dil, errorMessage(e, dil)));
    } finally {
      setBekle(false);
    }
  };

  const govde = (
    <>
      <dl className={cn('grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-1 border-b border-[var(--admin-divider)] pb-3 text-[13px] leading-5', pay, kap === 'kart' && 'pt-1')}>
        <dt className="text-muted">{t('hesap.surum.suAn')}</dt>
        <dd className="min-w-0 font-medium text-ink">{panel.kasa ? <SurumEtiketi surum={panel.kasa.surum} build={panel.kasa.build} dil={dil} /> : t('hesap.surum.baglanmadi')}</dd>
        <dt className="text-muted">{t('hesap.surum.son')}</dt>
        <dd className="min-w-0 font-medium text-ink">{son ? (son.kurulu ? t('hesap.surum.sonKurulu', { surum: son.surum }) : son.surum) : t('hesap.surum.bilinmiyor')}</dd>
      </dl>
      {surum.sabit && (
        <div className={cn('flex flex-wrap items-center gap-x-3 gap-y-2 border-b border-[var(--admin-divider)] py-3', pay)}>
          <p className={cn('min-w-0 flex-[1_1_14rem]', NOT)}>{sabitAciklamasi(surum.sabit, surum.donuldu, panel.kasa?.build ?? null, dil)}</p>
          {panel.ben.rol === 'sahip' && !panel.demo && (
            <Button size="sm" variant="secondary" loading={bekle} onClick={() => void sabitiKaldir()}>
              {t('hesap.surum.kaldir')}
            </Button>
          )}
        </div>
      )}
      {donusNedeni && donusNedeni !== genel && <p className={cn('border-b border-[var(--admin-divider)] py-2.5', pay, NEDEN)}>{donusNedeni}</p>}
      {bekleyenIs && (
        <div className={cn('border-b border-[var(--admin-divider)] py-2.5', pay)}>
          <p className={NEDEN}>{t('hesap.surum.bekliyor', { ozet: gecmisMetni(bekleyenIs.ozet, dil) })}</p>
        </div>
      )}
      {ret && (
        <p className={cn('border-b border-[var(--admin-divider)] py-2.5', pay, NEDEN, 'text-[var(--admin-danger)]')}>
          {t('hesap.surum.reddedildi', { ozet: gecmisMetni(ret.ozet, dil) })}
          {ret.mesaj ? `. ${gecmisMetni(ret.mesaj, dil)}` : ''}
        </p>
      )}
      <div className={cn('py-4', pay)}>
        {surum.hata ? (
          <p className={NOT}>{sunucuMetni(dil, surum.hata)}</p>
        ) : (
          <SurumSecimi
            surumler={surum.surumler}
            onDon={(s) => void sureDon(s)}
            kapali={kapali ?? (bekle ? t('hesap.surum.gonderiliyor') : null)}
            onKal={kalVar ? (s) => void surumdeKal(s) : undefined}
            kalKapali={kalNedeni ?? (bekleyenIs ? t('hesap.surum.istekBekliyor') : bekle ? t('hesap.surum.gonderiliyor') : null)}
            sabitBuild={surum.sabit?.build ?? null}
          />
        )}
      </div>
      <p className={cn('border-t border-[var(--admin-divider)] py-3', pay, NOT)}>
        {/* Terimin balonu Türkçe sözlükten: başka dilde düz metin */}
        {parcala(t(magazaAnahtari('hesap.surum.not', magaza)), { sabitler: dil === 'tr' ? <Terim ad="sürüm sabitleme">{t('hesap.surum.sabitler')}</Terim> : t('hesap.surum.sabitler') })}
        {kalVar ? t('hesap.surum.kalNot') : ''}
        {t('hesap.surum.yalnizSahip')}
      </p>
    </>
  );

  if (kap === 'kart') {
    return (
      <HesapDilinde>
        <Card title={t('hesap.surum.baslik')} subtitle={panel.kasa?.surum ? t('hesap.surum.kasada', { surum: panel.kasa.surum }) : t('hesap.surum.bilinmiyorAlt')}>
          {govde}
        </Card>
      </HesapDilinde>
    );
  }
  return (
    <HesapDilinde>
      <section aria-labelledby="merkez-surum-baslik" className="grid border-t border-[var(--admin-divider)] pt-4">
        <h3 id="merkez-surum-baslik" className="mb-3 text-base font-semibold text-ink">
          {t('hesap.surum.baslik')}
        </h3>
        {govde}
      </section>
    </HesapDilinde>
  );
}
