import { RotateCcw } from 'lucide-react';
import { useState } from 'react';
import { GUN_SONU_OMRU_MS, type KontrolGecmisi } from '@shared/kontrol';
import { SERVICE_MODES, type ServiceMode } from '@shared/service-mode';
import { Button } from '@/components/ui/Button';
import { confirmDialog } from '@/components/ui/Confirm';
import { Badge, Card } from '@/components/ui/misc';
import { errorMessage } from '@/lib/api';
import { cn } from '@/lib/cn';
import { DENEME_YERI } from '@/lib/download';
import { useTick } from '@/lib/hooks';
import { useKapi } from '@/lib/profilKapisi';
import { toast } from '@/lib/toast';
import { BekliyorRozeti, KasaGuncelDegil, NEDEN, NOT, type SekmeProps, useYonetimT } from './ortak';
import { acilisNedeni, denemeNedeni, genelNeden, gunSonuNedeni, iptalNedeni, islemNedeni, kapanisNedenleri, ikizDuzeltmeNedeni, ikizNedeni, menuPanelNedeni, niyetKilidi, sonNiyet, sonNiyetKomutu } from './yardimci';
import { AcilisKarti, KapanisKarti } from './KasaGunAyarlari';
import { MenuKaynagiKarti } from './MenuKaynagiKarti';
import { DenemeBitti, DenemeKarti } from './DenemeKarti';
import { IkizKarti } from './IkizKarti';
import { SurumBolumu } from './SurumBolumu';
import { PaketAnahtarKarti } from './PaketAnahtarKarti';

/**
 * Kasa: gün sonu ve güncelleme (`gun.sonu`, yalnız sahip ve kasa bağlıyken) ve servis modu (Yönetim › Ayarlar › Servis
 * modu'nun uzaktaki hâli; `ayar.servis`). Seçim gönderilene dek yalnız ekranda; bekleyen istek "Bekliyor" rozetiyle
 * görünür, kasa uygulayınca özet yeni modu getirir. Bekleyen isteği geri almak için kasadaki mod yeniden seçilir (son niyet:
 * kasaya gitmemiş istek iptal edilir, gitmişse ters istek kuyruğa girer); bekleyen gün sonu kartındaki Geri al'la çekilir.
 *
 * Kafeye özel kartlar seçili kasanın profil kapısıyla (KP-11/4; kasanın Ayarlar'ıyla aynı tablo, shared/profil-ekranlari.ts):
 * mağazada servis modu (masa kapısı; mağaza self serviste, kasa `ayar.servis`'i reddeder), paket servis anahtarları
 * (paket platformları) ve yerel ikizler (site) yok. "Tümü"de ve profilsiz kasada kartlar bugünkü gibi
 */
export function KasaSekmesi({ panel, durum, genel, neden, bekleyen, gonder, geriAl, dukkan, denemeSonucu }: SekmeProps & { denemeSonucu?: KontrolGecmisi | null }) {
  const [secim, setSecim] = useState<ServiceMode | null>(null);
  const [bekle, setBekle] = useState(false);
  // UG1 (sahibin kararı: varsayılan iptal): açık adisyon kalmışsa gün sonundan önce iptal edilsin mi
  const [acikIptal, setAcikIptal] = useState(true);
  // Kasanın çevrimiçi olup olmadığı zamanla değişir: gün sonu düğmesi yoklama gelmeden de kapanır
  const now = useTick(30_000);
  const masa = useKapi('masa');
  const paket = useKapi('paketPlatform');
  const site = useKapi('site');
  const t = useYonetimT();
  if (!durum) return <KasaGuncelDegil bagli={panel.kasa !== null} />;
  const isler = bekleyen.get('servis');
  const istenen = isler?.at(-1)?.hedef.mod;
  const simdiki = durum.servisModu;
  // Ekranda seçili görünen: elle seçilen, yoksa bekleyen istek, yoksa kasadaki mod
  const hedef = istenen ?? simdiki;
  const gorunen = secim ?? hedef;
  const iptalEdilir = (k: Parameters<typeof iptalNedeni>[1]) => !iptalNedeni(panel, k, t);
  const karar = secim ? sonNiyet(secim, simdiki, isler, iptalEdilir) : null;
  // Kapalıyken de (kasa güncel değil) yalnız iptal gereken geri alma açık: iptal kasanın durumuna bakmaz
  const kapali = karar ? niyetKilidi(neden('ayar.servis'), karar) : neden('ayar.servis');
  const geriAlinir = !!isler?.some((i) => iptalEdilir(i.komut));

  const uygula = async () => {
    if (!secim || !karar || (!karar.iptal.length && !karar.komut) || bekle) return;
    // Yalnız geri alma (kasadaki mod yeniden seçildi): onay sorulmaz, istek kuyruktan çekilir
    if (!karar.komut && karar.iptal.length) {
      setBekle(true);
      try {
        const gecmeyen = await geriAl(karar.iptal);
        const gitmis = new Set(gecmeyen.map((k) => k.id));
        const kalan = (isler ?? []).filter((i) => !karar.iptal.includes(i.komut) || gitmis.has(i.komut.id));
        if (sonNiyetKomutu(secim, simdiki, kalan)) {
          await gonder({ tur: 'ayar.servis', veri: { mod: secim } }, { sessiz: true });
          toast.warn(t('servisModu.geriGonderildi'));
        } else toast.info(t('servisModu.geriAlindi'));
        setSecim(null);
      } catch (e) {
        toast.err(errorMessage(e));
      } finally {
        setBekle(false);
      }
      return;
    }
    const ok = await confirmDialog({
      title: t('servisModu.soru', { mod: t(`ayarlar.mod.${secim}.ad`) }),
      body: t('servisModu.govde'),
      confirmLabel: t('servisModu.degistir'),
      tone: 'primary',
    });
    if (!ok) return;
    setBekle(true);
    try {
      // Bekleyen başka bir mod isteği önce çekilir (birbirini götüren istekler birikmesin); kasa almışsa yeni istek
      // ardından gider, son niyet kazanır
      if (karar.iptal.length) await geriAl(karar.iptal);
      await gonder({ tur: 'ayar.servis', veri: { mod: secim } });
      setSecim(null);
    } catch (e) {
      toast.err(errorMessage(e));
    } finally {
      setBekle(false);
    }
  };

  // Rol ve kasa durumu, sırada bekleyen gün sonu ve kasa çevrimdışı (bulut da reddeder); gün kapalıysa alt başlık söyler
  const gunNeden = gunSonuNedeni(panel, now, t);
  const gunKapali = panel.kasa?.gunAcik === false;
  const bekleyenGunSonu = panel.bekleyen.filter((b) => b.tur === 'gun.sonu' && !iptalNedeni(panel, b, t));
  const gunSonunuGeriAl = async () => {
    setBekle(true);
    try {
      const gecmeyen = await geriAl(bekleyenGunSonu);
      if (gecmeyen.length) toast.warn(t('kontrol.gunSonu.alinamadiGeriAl'));
      else toast.info(t('kontrol.gunSonu.geriAlindi'));
    } catch (e) {
      toast.err(errorMessage(e));
    } finally {
      setBekle(false);
    }
  };
  // UG1: kasa açık adisyonların iptalini bildiriyorsa seçenek görünür (eski kasada gün sonu açık adisyonda reddedilir)
  const iptalDestekli = durum.gunSonuIptal === true;
  const iptalEt = iptalDestekli && acikIptal;
  const gunSonu = async () => {
    const acikMetni = iptalEt
      ? t('kontrol.gunSonu.acikIptal')
      : t('kontrol.gunSonu.acikVarsa');
    const ok = await confirmDialog({
      title: t('kontrol.gunSonu.onay'),
      body: t('kontrol.gunSonu.onayMetni', { acik: acikMetni, dakika: GUN_SONU_OMRU_MS / 60_000 }),
      confirmLabel: iptalEt ? t('kontrol.gunSonu.iptalEtAl') : t('kontrol.gunSonu.alGuncelle'),
      tone: iptalEt ? 'danger' : 'primary',
      focus: 'cancel',
    });
    if (!ok) return;
    setBekle(true);
    try {
      // Sıraya alındığını gonder duyurur (kasa çevrimdışıysa uyarıyla); burada ikinci kez duyurulmaz
      await gonder({ tur: 'gun.sonu', veri: iptalEt ? { not: '', acik: 'iptal' } : { not: '' }, guncelle: true });
    } catch (e) {
      toast.err(errorMessage(e));
    } finally {
      setBekle(false);
    }
  };

  // KASA-24S: kapanış saati ve açılış nakdi; kasa işlemi bildirmiyorsa (eski sürüm) kartlar hiç görünmez
  const kapanisN = kapanisNedenleri(panel, t);
  const acilis = acilisNedeni(panel, now, t);
  const bekleyenKapanis = panel.bekleyen.some((b) => b.tur === 'ayar.kapanis');
  // GEÇ-OTO: menünün panelden alınması; kasa işlemi bildirmiyorsa ya da geçiş döneminde değilse kart hiç görünmez
  const menuN = menuPanelNedeni(panel, now, t);
  const ikizN = ikizNedeni(panel, now, t);
  // Yalnız denemesi süren, stoğu olan mağazanın sahibinde; öbür kasalarda kart yok
  const denemeN = denemeNedeni(panel, now, t);

  return (
    <>
    {/* Sürüm (GERİ1): Merkez'in dükkân penceresiyle aynı bileşen, aynı metinler ve denetimler
        (S-08 2. dilim: kart, nedenleri, sıraya giriş ve sonuç duyurusu hesabın dilinde, seçilmediyse Türkçe; KontrolPage'in
        `gonder`'i işlemin türüne bakar: yardimci.ts duyuruCevirisi) */}
    <SurumBolumu kap="kart" panel={panel} neden={(tur) => islemNedeni(panel, tur)} genel={genelNeden(panel)} gonder={gonder} dukkan={dukkan} />
    <Card
      title={t('kontrol.gunSonu.baslik')}
      subtitle={gunKapali ? t('kontrol.gunSonu.gunKapali') : t('kontrol.gunSonu.gunAcik')}
      actions={
        <Button variant="primary" disabled={!!gunNeden || gunKapali} title={gunNeden ?? (gunKapali ? t('kontrol.gunSonu.kasadaKapali') : undefined)} loading={bekle} onClick={() => void gunSonu()}>
          {t('kontrol.gunSonu.alGuncelle')}
        </Button>
      }
    >
      {gunNeden && gunNeden !== genel && (
        <div className="flex flex-wrap items-center gap-x-3 gap-y-2 border-b border-[var(--admin-divider)] px-5 py-2.5">
          <p className={cn('min-w-0 flex-[1_1_14rem]', NEDEN)}>{gunNeden}</p>
          {/* Sırada bekleyen gün sonu aynı kartta geri alınır (Geçmiş'e gitmek gerekmez) */}
          {bekleyenGunSonu.length > 0 && (
            <Button size="sm" variant="ghost" icon={<RotateCcw className="size-4" />} loading={bekle} onClick={() => void gunSonunuGeriAl()}>
              {t('kontrol.geriAl')}
            </Button>
          )}
        </div>
      )}
      {!gunNeden && gunKapali && <p className={cn('border-b border-[var(--admin-divider)] px-5 py-2.5', NEDEN)}>{t('kontrol.gunSonu.yok')}</p>}
      {iptalDestekli && !gunKapali && (
        <label className={cn('flex min-h-11 items-start gap-3 border-b border-[var(--admin-divider)] px-5 py-3', gunNeden ? 'cursor-default' : 'cursor-pointer')}>
          <input type="checkbox" checked={acikIptal} disabled={!!gunNeden} onChange={(e) => setAcikIptal(e.target.checked)} className="mt-0.5 size-5 shrink-0 accent-[var(--admin-primary)] pointer-fine:size-4" />
          <span className="min-w-0 flex-1">
            <span className="block font-semibold text-ink">{t('kontrol.gunSonu.iptalSecenegi')}</span>
            <span className="mt-0.5 block text-pretty text-[13px] leading-5 text-muted">{t('kontrol.gunSonu.iptalIpucu')}</span>
          </span>
        </label>
      )}
      <p className="px-5 py-4 text-sm text-muted">{t('kontrol.gunSonu.not')}</p>
    </Card>
    {(denemeSonucu || denemeN) && (
      // Kabuğun deneme şeridindeki düğme buraya getirir (KontrolPage)
      <div id={DENEME_YERI} tabIndex={-1} className="min-w-0 scroll-mt-4 outline-none">
        {denemeSonucu ? <DenemeBitti sonuc={denemeSonucu} /> : denemeN && <DenemeKarti panel={panel} deneme={durum.deneme} nedenler={denemeN} genel={genel} simdi={now} gonder={gonder} geriAl={geriAl} />}
      </div>
    )}
    {acilis && <AcilisKarti gun={durum.gun ?? null} neden={acilis.neden} gonder={gonder} />}
    {kapanisN && durum.kapanis && <KapanisKarti kapanis={durum.kapanis} nedenler={kapanisN} gonder={gonder} bekleyenVar={bekleyenKapanis} />}
    {menuN && durum.menu && <MenuKaynagiKarti menu={durum.menu} nedenler={menuN} gonder={gonder} />}
    {site && ikizN && durum.ikiz && <IkizKarti ikiz={durum.ikiz} nedenler={ikizN} duzeltme={ikizDuzeltmeNedeni(panel, t)} gonder={gonder} />}
    {/* PS1-tel: paket servis anahtarları telefondan; yalnız sahip (uç da denetler), örnek görünümde yok */}
    {paket && panel.ben.rol === 'sahip' && !panel.demo && <PaketAnahtarKarti sube={durum.sube ?? null} />}
    {masa && (
      <Card
        title={t('servisModu.baslik')}
        subtitle={t('servisModu.alt')}
        actions={
          <Button variant="primary" disabled={!!kapali || !secim || secim === hedef} title={kapali ?? undefined} loading={bekle} onClick={() => void uygula()}>
            {karar && !karar.komut && karar.iptal.length ? t('servisModu.geriAl') : t('servisModu.degistir')}
          </Button>
        }
      >
        {kapali && kapali !== genel && <p className={cn('border-b border-[var(--admin-divider)] px-5 py-2.5', NEDEN)}>{kapali}</p>}
        {/* Düğme seçim yokken kapalı: ne yapılacağı yazılı (telefonda ipucu görünmez) */}
        {!kapali && (!secim || secim === hedef) && (
          <p className={cn('border-b border-[var(--admin-divider)] px-5 py-2.5', NEDEN)}>
            {istenen && istenen !== simdiki ? t('servisModu.ipucuGeri') : t('servisModu.ipucuSec')}
          </p>
        )}
        <fieldset className="grid gap-2 p-5 sm:grid-cols-2" disabled={!!kapali && !geriAlinir}>
          <legend className="sr-only">{t('servisModu.baslik')}</legend>
          {SERVICE_MODES.map((m) => {
            const on = gorunen === m;
            return (
              <label
                key={m}
                className={cn(
                  'flex min-h-11 items-start gap-3 rounded-[var(--r-tile)] border px-4 py-3 transition-colors duration-150',
                  on ? 'k-picked' : 'border-[var(--admin-border)] bg-surface',
                  kapali ? 'cursor-default' : 'cursor-pointer hover:border-[var(--admin-border-strong)]',
                )}
              >
                <input type="radio" name="servis-modu" value={m} checked={on} onChange={() => setSecim(m)} className="mt-0.5 size-5 shrink-0 accent-[var(--admin-primary)] pointer-fine:size-4" />
                <span className="min-w-0 flex-1">
                  <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
                    <span className="font-semibold text-ink">{t(`ayarlar.mod.${m}.ad`)}</span>
                    {m === simdiki && <Badge>{t('servisModu.suAn')}</Badge>}
                    {m === istenen && m !== simdiki && <BekliyorRozeti isler={isler} />}
                  </span>
                  <span className="mt-0.5 block text-pretty text-[13px] leading-5 text-muted">{t(`ayarlar.mod.${m}.ipucu`)}</span>
                </span>
              </label>
            );
          })}
        </fieldset>
        <p className={cn('border-t border-[var(--admin-divider)] px-5 py-3', NOT)}>{t('servisModu.not')}</p>
      </Card>
    )}
    </>
  );
}
