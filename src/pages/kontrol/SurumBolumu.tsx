import { useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import type { KomutIstegi, KomutTuru, KontrolPaneli } from '@shared/kontrol';
import { donusOnayi, kalmaOnayi, sabitAciklamasi, SurumSecimi, type SurumSecenegi } from '@/components/admin/SurumSecimi';
import { Button } from '@/components/ui/Button';
import { confirmDialog } from '@/components/ui/Confirm';
import { Card } from '@/components/ui/misc';
import { errorMessage, post } from '@/lib/api';
import { cn } from '@/lib/cn';
import { SabitDil } from '@/lib/dil';
import { useTick } from '@/lib/hooks';
import { SurumEtiketi } from '@/components/ui/SurumEtiketi';
import { Terim } from '@/components/ui/Terim';
import { toast } from '@/lib/toast';
import { NEDEN, NOT } from './ortak';
import { donusKasaAdi, iptalNedeni, kalmaDestekli, kasaCevrimici } from './yardimci';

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
 * (bulut ve kasa da reddeder); kasa çevrimdışıyken istenmez
 */
export function SurumBolumu({ panel, neden, genel = null, gonder, dukkan, kap }: SurumBolumuProps) {
  const qc = useQueryClient();
  const [bekle, setBekle] = useState(false);
  // Kasanın çevrimiçi olup olmadığı zamanla değişir: düğmeler yoklama gelmeden de kapanır
  const now = useTick(30_000);
  const surum = panel.surum;
  if (!surum) return null;
  const cevrimdisi = kasaCevrimici(panel.kasa?.sonGorulme, now) ? null : 'Kasa şu an çevrimdışı: sürüm seçimi yalnız kasa bağlıyken yapılır';
  const donusNedeni = neden('surum.donus') ?? cevrimdisi;
  const kalVar = kalmaDestekli(panel);
  const kalNedeni = kalVar ? (neden('surum.sabit') ?? cevrimdisi) : null;
  const bekleyenIs = panel.bekleyen.find((b) => (b.tur === 'surum.donus' || b.tur === 'surum.sabit') && !iptalNedeni(panel, b));
  // Son sürüm isteği son 24 saatte reddedildiyse nedeni burada da (Merkez penceresinde Geçmiş sekmesi yok)
  const sonRet = bekleyenIs ? null : (panel.gecmis.find((g) => g.tur === 'surum.donus' || g.tur === 'surum.sabit') ?? null);
  const ret = sonRet?.durum === 'reddedildi' && now - (sonRet.bitti ?? sonRet.at) < 24 * 3_600_000 ? sonRet : null;
  const kapali = donusNedeni ?? (bekleyenIs ? 'Bir sürüm isteği bekliyor' : null);
  const kasaAdi = () => donusKasaAdi(dukkan, panel.kasa?.surum, !!panel.kasa);
  const son = surum.surumler[0] ?? null;
  const pay = kap === 'kart' ? 'px-5' : '';

  const gonderBekle = async (istek: KomutIstegi) => {
    setBekle(true);
    try {
      await gonder(istek);
    } catch (e) {
      toast.err(errorMessage(e, 'tr'));
    } finally {
      setBekle(false);
    }
  };
  const sureDon = async (s: SurumSecenegi) => {
    // Onay penceresi şubeyi adıyla söyler (Tuzla ve Marina aynı panelde: yanlış şube geri dönmesin)
    const nedenMetni = await donusOnayi(s, kasaAdi(), 'tr');
    if (!nedenMetni) return;
    await gonderBekle({ tur: 'surum.donus', veri: { build: s.build, surum: s.surum, neden: nedenMetni } });
  };
  const surumdeKal = async (s: SurumSecenegi) => {
    if (!(await kalmaOnayi(s, kasaAdi(), 'tr'))) return;
    await gonderBekle({ tur: 'surum.sabit', veri: { build: s.build, surum: s.surum, neden: '' } });
  };
  const sabitiKaldir = async () => {
    if (!panel.kurulum) return;
    const ok = await confirmDialog({
      title: 'Sürüm sabitlemesi kaldırılsın mı',
      body: 'Kasa olağan güncellemeye döner: yeni sürüm gün kapalıyken kurulur (Merkez’de “Ben gönderince” seçiliyse siz gönderince)',
      confirmLabel: 'Sabitlemeyi kaldır',
      tone: 'primary',
      dil: 'tr',
    });
    if (!ok) return;
    setBekle(true);
    try {
      await post('/merkez/sabit-kaldir', { id: panel.kurulum });
      toast.info('Sabitleme kaldırıldı; kasa bir sonraki bağlantısında alır');
      void qc.invalidateQueries();
    } catch (e) {
      toast.err(errorMessage(e, 'tr'));
    } finally {
      setBekle(false);
    }
  };

  const govde = (
    <>
      <dl className={cn('grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-1 border-b border-[var(--admin-divider)] pb-3 text-[13px] leading-5', pay, kap === 'kart' && 'pt-1')}>
        <dt className="text-muted">Kasada şu an</dt>
        <dd className="min-w-0 font-medium text-ink">{panel.kasa ? <SurumEtiketi surum={panel.kasa.surum} build={panel.kasa.build} /> : 'Kasa henüz bağlanmadı'}</dd>
        <dt className="text-muted">Son sürüm</dt>
        <dd className="min-w-0 font-medium text-ink">{son ? `${son.surum}${son.kurulu ? ' (kurulu)' : ''}` : 'Bilinmiyor'}</dd>
      </dl>
      {surum.sabit && (
        <div className={cn('flex flex-wrap items-center gap-x-3 gap-y-2 border-b border-[var(--admin-divider)] py-3', pay)}>
          <p className={cn('min-w-0 flex-[1_1_14rem]', NOT)}>{sabitAciklamasi(surum.sabit, surum.donuldu, panel.kasa?.build ?? null, 'tr')}</p>
          {panel.ben.rol === 'sahip' && !panel.demo && (
            <Button size="sm" variant="secondary" loading={bekle} onClick={() => void sabitiKaldir()}>
              Sabitlemeyi kaldır
            </Button>
          )}
        </div>
      )}
      {donusNedeni && donusNedeni !== genel && <p className={cn('border-b border-[var(--admin-divider)] py-2.5', pay, NEDEN)}>{donusNedeni}</p>}
      {bekleyenIs && (
        <div className={cn('border-b border-[var(--admin-divider)] py-2.5', pay)}>
          <p className={NEDEN}>Bekliyor: {bekleyenIs.ozet}</p>
        </div>
      )}
      {ret && (
        <p className={cn('border-b border-[var(--admin-divider)] py-2.5', pay, NEDEN, 'text-[var(--admin-danger)]')}>
          Reddedildi: {ret.ozet}
          {ret.mesaj ? `. ${ret.mesaj}` : ''}
        </p>
      )}
      <div className={cn('py-4', pay)}>
        {surum.hata ? (
          <p className={NOT}>{surum.hata}</p>
        ) : (
          <SurumSecimi
            surumler={surum.surumler}
            onDon={(s) => void sureDon(s)}
            kapali={kapali ?? (bekle ? 'Gönderiliyor' : null)}
            onKal={kalVar ? (s) => void surumdeKal(s) : undefined}
            kalKapali={kalNedeni ?? (bekleyenIs ? 'Bir sürüm isteği bekliyor' : bekle ? 'Gönderiliyor' : null)}
            sabitBuild={surum.sabit?.build ?? null}
          />
        )}
      </div>
      <p className={cn('border-t border-[var(--admin-divider)] py-3', pay, NOT)}>
        Önceki sürüme dönüş yalnız gün kapalıyken yapılır; kasa veritabanı ve menü kaynağı uyumunu yeniden denetler, önce yedek alır ve dönülen sürümü <Terim ad="sürüm sabitleme">sabitler</Terim>.
        {kalVar ? ' Seçilen daha yeni sürüme kasa gün kapalıyken geçer (“Şimdi güncelle” de gün açıkken kurmaz) ve orada kalır.' : ''} Yalnız panelin sahibi
      </p>
    </>
  );

  // Sürüm seçimi hesabın işi (S-08): seçili mağaza şubesi İngilizceyken de Türkçe (ortak liste ve pencereleri dahil)
  if (kap === 'kart') {
    return (
      <SabitDil dil="tr">
        <Card title="Sürüm" subtitle={panel.kasa?.surum ? `Kasada ${panel.kasa.surum}` : 'Kasanın sürümü bilinmiyor'}>
          {govde}
        </Card>
      </SabitDil>
    );
  }
  return (
    <SabitDil dil="tr">
      <section aria-labelledby="merkez-surum-baslik" className="grid border-t border-[var(--admin-divider)] pt-4">
        <h3 id="merkez-surum-baslik" className="mb-3 text-base font-semibold text-ink">
          Sürüm
        </h3>
        {govde}
      </section>
    </SabitDil>
  );
}
