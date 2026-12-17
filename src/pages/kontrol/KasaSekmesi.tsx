import { RotateCcw } from 'lucide-react';
import { useState } from 'react';
import { GUN_SONU_OMRU_MS } from '@shared/kontrol';
import { SERVICE_MODE_HINT, SERVICE_MODE_LABEL, SERVICE_MODES, type ServiceMode } from '@shared/service-mode';
import { Button } from '@/components/ui/Button';
import { confirmDialog } from '@/components/ui/Confirm';
import { Badge, Card } from '@/components/ui/misc';
import { errorMessage } from '@/lib/api';
import { cn } from '@/lib/cn';
import { useTick } from '@/lib/hooks';
import { useKapi } from '@/lib/profilKapisi';
import { toast } from '@/lib/toast';
import { BekliyorRozeti, KasaGuncelDegil, NEDEN, NOT, type SekmeProps } from './ortak';
import { acilisNedeni, gunSonuNedeni, iptalNedeni, kapanisNedenleri, ikizDuzeltmeNedeni, ikizNedeni, menuPanelNedeni, niyetKilidi, sonNiyet, sonNiyetKomutu } from './yardimci';
import { AcilisKarti, KapanisKarti } from './KasaGunAyarlari';
import { MenuKaynagiKarti } from './MenuKaynagiKarti';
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
export function KasaSekmesi({ panel, durum, genel, neden, bekleyen, gonder, geriAl, dukkan }: SekmeProps) {
  const [secim, setSecim] = useState<ServiceMode | null>(null);
  const [bekle, setBekle] = useState(false);
  // UG1 (sahibin kararı: varsayılan iptal): açık adisyon kalmışsa gün sonundan önce iptal edilsin mi
  const [acikIptal, setAcikIptal] = useState(true);
  // Kasanın çevrimiçi olup olmadığı zamanla değişir: gün sonu düğmesi yoklama gelmeden de kapanır
  const now = useTick(30_000);
  const masa = useKapi('masa');
  const paket = useKapi('paketPlatform');
  const site = useKapi('site');
  if (!durum) return <KasaGuncelDegil bagli={panel.kasa !== null} />;
  const isler = bekleyen.get('servis');
  const istenen = isler?.at(-1)?.hedef.mod;
  const simdiki = durum.servisModu;
  // Ekranda seçili görünen: elle seçilen, yoksa bekleyen istek, yoksa kasadaki mod
  const hedef = istenen ?? simdiki;
  const gorunen = secim ?? hedef;
  const iptalEdilir = (k: Parameters<typeof iptalNedeni>[1]) => !iptalNedeni(panel, k);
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
          toast.warn('Kasa ilk isteği almıştı; geri alma da gönderildi');
        } else toast.info('Geri alındı: servis modu isteği kasaya gitmeyecek');
        setSecim(null);
      } catch (e) {
        toast.err(errorMessage(e));
      } finally {
        setBekle(false);
      }
      return;
    }
    const ok = await confirmDialog({
      title: `Servis modu “${SERVICE_MODE_LABEL[secim]}” olsun mu`,
      body: 'Kasa en geç 5 dakikada geçer; açılış ekranı, menü ve tezgâh satışının akışı buna göre değişir',
      confirmLabel: 'Servis modunu değiştir',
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
  const gunNeden = gunSonuNedeni(panel, now);
  const gunKapali = panel.kasa?.gunAcik === false;
  const bekleyenGunSonu = panel.bekleyen.filter((b) => b.tur === 'gun.sonu' && !iptalNedeni(panel, b));
  const gunSonunuGeriAl = async () => {
    setBekle(true);
    try {
      const gecmeyen = await geriAl(bekleyenGunSonu);
      if (gecmeyen.length) toast.warn('Kasa gün sonu isteğini almıştı; geri alınamadı, sonucu Geçmiş’te görünür');
      else toast.info('Geri alındı: gün sonu isteği kasaya gitmeyecek');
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
      ? 'Kasada açık adisyon kaldıysa önce sizin adınıza iptal edilir (nedeni “Uzaktan gün sonu”, denetim kaydına tek tek); boş olanlar silinir. Yazarkasada bekleyen ya da fişi kesilmiş, online ödenmiş, kısmen ödenmiş, oda sayacı çalışan ya da kafede az önce dokunulan adisyon varsa hiçbiri iptal edilmez ve gün sonu alınmaz'
      : 'Kasada açık adisyon varsa gün sonu alınmaz';
    const ok = await confirmDialog({
      title: 'Gün sonu alınsın ve güncelleme kurulsun mu',
      body: `Kasa en geç 5 dakikada gün sonunu (Z) sayımsız alır: Pavo banka gün sonu, Asil yönetim paneli ve e-postalar kendiliğinden gider. Gün kapanınca yeni sürüm kurulur (AsilPOS bir dakika kadar kapanır). ${acikMetni}. Gün sonu alınmazsa nedeni Geçmiş’te yazar ve güncelleme de hemen kurulmaz; istek ${GUN_SONU_OMRU_MS / 60_000} dakikada kasaya ulaşmazsa ya da bu arada kasada gün değişirse de alınmaz. Kasa sayımını sonra Kasa › Geçmiş günler › Kasa föyü’nden girin`,
      confirmLabel: iptalEt ? 'Açıkları iptal et, gün sonu al' : 'Gün sonu al ve güncelle',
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
  const kapanisN = kapanisNedenleri(panel);
  const acilis = acilisNedeni(panel, now);
  const bekleyenKapanis = panel.bekleyen.some((b) => b.tur === 'ayar.kapanis');
  // GEÇ-OTO: menünün panelden alınması; kasa işlemi bildirmiyorsa ya da geçiş döneminde değilse kart hiç görünmez
  const menuN = menuPanelNedeni(panel, now);
  const ikizN = ikizNedeni(panel, now);

  return (
    <>
    {/* Sürüm (GERİ1): Merkez'in dükkân penceresiyle aynı bileşen, aynı metinler ve denetimler */}
    <SurumBolumu kap="kart" panel={panel} neden={neden} genel={genel} gonder={gonder} dukkan={dukkan} />
    <Card
      title="Gün sonu ve güncelleme"
      subtitle={gunKapali ? 'Gün kapalı' : 'Kasada gün açık'}
      actions={
        <Button variant="primary" disabled={!!gunNeden || gunKapali} title={gunNeden ?? (gunKapali ? 'Kasada gün kapalı' : undefined)} loading={bekle} onClick={() => void gunSonu()}>
          Gün sonu al ve güncelle
        </Button>
      }
    >
      {gunNeden && gunNeden !== genel && (
        <div className="flex flex-wrap items-center gap-x-3 gap-y-2 border-b border-[var(--admin-divider)] px-5 py-2.5">
          <p className={cn('min-w-0 flex-[1_1_14rem]', NEDEN)}>{gunNeden}</p>
          {/* Sırada bekleyen gün sonu aynı kartta geri alınır (Geçmiş'e gitmek gerekmez) */}
          {bekleyenGunSonu.length > 0 && (
            <Button size="sm" variant="ghost" icon={<RotateCcw className="size-4" />} loading={bekle} onClick={() => void gunSonunuGeriAl()}>
              Geri al
            </Button>
          )}
        </div>
      )}
      {!gunNeden && gunKapali && <p className={cn('border-b border-[var(--admin-divider)] px-5 py-2.5', NEDEN)}>Kasada gün kapalı: alınacak gün sonu yok. Yeni sürüm gün kapalıyken kendiliğinden kurulur</p>}
      {iptalDestekli && !gunKapali && (
        <label className={cn('flex min-h-11 items-start gap-3 border-b border-[var(--admin-divider)] px-5 py-3', gunNeden ? 'cursor-default' : 'cursor-pointer')}>
          <input type="checkbox" checked={acikIptal} disabled={!!gunNeden} onChange={(e) => setAcikIptal(e.target.checked)} className="mt-0.5 size-5 shrink-0 accent-[var(--admin-primary)] pointer-fine:size-4" />
          <span className="min-w-0 flex-1">
            <span className="block font-semibold text-ink">Açık adisyon kaldıysa iptal edilsin</span>
            <span className="mt-0.5 block text-pretty text-[13px] leading-5 text-muted">Sizin adınıza, denetim kaydına tek tek. Yazarkasada, online ödenmiş ya da kısmen ödenmiş adisyon varsa hiçbiri iptal edilmez, gün sonu alınmaz</span>
          </span>
        </label>
      )}
      <p className="px-5 py-4 text-sm text-muted">Kafede kimse gün sonu almadıysa kasa bağlıyken buradan alınır; ardından yeni AsilPOS sürümü kendiliğinden kurulur. Yalnız panelin sahibi.</p>
    </Card>
    {acilis && <AcilisKarti gun={durum.gun ?? null} neden={acilis.neden} gonder={gonder} />}
    {kapanisN && durum.kapanis && <KapanisKarti kapanis={durum.kapanis} nedenler={kapanisN} gonder={gonder} bekleyenVar={bekleyenKapanis} />}
    {menuN && durum.menu && <MenuKaynagiKarti menu={durum.menu} nedenler={menuN} gonder={gonder} />}
    {site && ikizN && durum.ikiz && <IkizKarti ikiz={durum.ikiz} nedenler={ikizN} duzeltme={ikizDuzeltmeNedeni(panel)} gonder={gonder} />}
    {/* PS1-tel: paket servis anahtarları telefondan; yalnız sahip (uç da denetler), örnek görünümde yok */}
    {paket && panel.ben.rol === 'sahip' && !panel.demo && <PaketAnahtarKarti sube={durum.sube ?? null} />}
    {masa && (
      <Card
        title="Servis modu"
        subtitle="İşletmenin siparişi nasıl aldığı: açılış ekranı, menü ve tezgâh satışının akışı"
        actions={
          <Button variant="primary" disabled={!!kapali || !secim || secim === hedef} title={kapali ?? undefined} loading={bekle} onClick={() => void uygula()}>
            {karar && !karar.komut && karar.iptal.length ? 'İsteği geri al' : 'Servis modunu değiştir'}
          </Button>
        }
      >
        {kapali && kapali !== genel && <p className={cn('border-b border-[var(--admin-divider)] px-5 py-2.5', NEDEN)}>{kapali}</p>}
        {/* Düğme seçim yokken kapalı: ne yapılacağı yazılı (telefonda ipucu görünmez) */}
        {!kapali && (!secim || secim === hedef) && (
          <p className={cn('border-b border-[var(--admin-divider)] px-5 py-2.5', NEDEN)}>
            {istenen && istenen !== simdiki ? 'Bekleyen isteği geri almak için “Kasada şu an” yazan modu seçin' : 'Değiştirmek için aşağıdan başka bir mod seçin'}
          </p>
        )}
        <fieldset className="grid gap-2 p-5 sm:grid-cols-2" disabled={!!kapali && !geriAlinir}>
          <legend className="sr-only">Servis modu</legend>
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
                    <span className="font-semibold text-ink">{SERVICE_MODE_LABEL[m]}</span>
                    {m === simdiki && <Badge>Kasada şu an</Badge>}
                    {m === istenen && m !== simdiki && <BekliyorRozeti isler={isler} />}
                  </span>
                  <span className="mt-0.5 block text-pretty text-[13px] leading-5 text-muted">{SERVICE_MODE_HINT[m]}</span>
                </span>
              </label>
            );
          })}
        </fieldset>
        <p className={cn('border-t border-[var(--admin-divider)] px-5 py-3', NOT)}>Ödeme kuralları ve bara gidiş her modda aynıdır; değişen açılış ekranı, menü ve tezgâh satışının akışıdır</p>
      </Card>
    )}
    </>
  );
}
