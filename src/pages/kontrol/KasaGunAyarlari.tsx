import { useState } from 'react';
import { type AyarKapanis, type KontrolDurumu, otomatikSaatMetni } from '@shared/kontrol';
import { paraSimgesi, parseTL, tl } from '@shared/money';
import { hmToMinutes, isGunuSaatleri } from '@shared/time';
import { Button } from '@/components/ui/Button';
import { confirmDialog } from '@/components/ui/Confirm';
import { Field, Input, Select, Toggle } from '@/components/ui/Field';
import { Card } from '@/components/ui/misc';
import { errorMessage } from '@/lib/api';
import { cn } from '@/lib/cn';
import { toast } from '@/lib/toast';
import { NEDEN, NOT, type SekmeProps } from './ortak';
import { fiyatGirdisi } from './yardimci';

/** Kapanış ve otomatik gün sonu ipucu (kasadaki Ayarlar'la aynı söz) */
const GECE_IPUCU = 'Gece saatleri o gecenin kapanışıdır (01:00: günün kapanışı ertesi gece 01:00)';
/** Kapalıyken saat kaybolmasın: kasadaki Ayarlar'ın varsayılanı */
const VARSAYILAN_KAPANIS = '23:00';

/**
 * Kapanış saati ve otomatik gün sonu (KASA-24S, `ayar.kapanis`): kasadaki Yönetim › Ayarlar › Gün sonu ve Z'nin aynı
 * listeleri (iş günü sırasıyla, gece saatleri işaretli). Kapanış saatini sahip ve yönetici, otomatik gün sonunu yalnız
 * sahip değiştirir; yalnız değişen kısım gider. Kasa bu işlemi bildirmiyorsa (eski sürüm) çağıran kartı göstermez
 */
export function KapanisKarti({ kapanis, nedenler, gonder, bekleyenVar }: { kapanis: NonNullable<KontrolDurumu['kapanis']>; nedenler: { kapanis: string | null; otomatik: string | null }; gonder: SekmeProps['gonder']; bekleyenVar: boolean }) {
  const [acik, setAcik] = useState<boolean | null>(null);
  const [saat, setSaat] = useState<string | null>(null);
  const [otoAcik, setOtoAcik] = useState<boolean | null>(null);
  const [otoSaat, setOtoSaat] = useState<number | null>(null);
  const [bekle, setBekle] = useState(false);

  const kAcik = acik ?? kapanis.saat !== null;
  const kSaat = saat ?? kapanis.saat ?? VARSAYILAN_KAPANIS;
  const oAcik = otoAcik ?? kapanis.otomatik;
  const oSaat = otoSaat ?? kapanis.otomatikSaat;
  const yeniKapanis = kAcik ? kSaat : null;
  const kapanisDegisti = !nedenler.kapanis && yeniKapanis !== kapanis.saat;
  const otomatikDegisti = !nedenler.otomatik && (oAcik !== kapanis.otomatik || oSaat !== kapanis.otomatikSaat);
  const degisti = kapanisDegisti || otomatikDegisti;

  const sifirla = () => {
    setAcik(null);
    setSaat(null);
    setOtoAcik(null);
    setOtoSaat(null);
  };
  const kaydet = async () => {
    if (!degisti || bekle) return;
    const veri: AyarKapanis = {};
    if (kapanisDegisti) veri.kapanis = yeniKapanis;
    if (otomatikDegisti) veri.otomatik = { acik: oAcik, saat: oSaat };
    const ok = await confirmDialog({
      title: 'Gün sonu ayarı kasaya gönderilsin mi',
      body: [
        kapanisDegisti && (yeniKapanis ? `Kapanış saati ${etiket(yeniKapanis)}` : 'Kapanış saati hatırlatması kapalı'),
        otomatikDegisti && (oAcik ? `Otomatik gün sonu ${etiket(otomatikSaatMetni(oSaat))}` : 'Otomatik gün sonu kapalı'),
      ]
        .filter(Boolean)
        .join('; '),
      confirmLabel: 'Kasaya gönder',
      tone: 'primary',
    });
    if (!ok) return;
    setBekle(true);
    try {
      await gonder({ tur: 'ayar.kapanis', veri });
      sifirla();
    } catch (e) {
      toast.err(errorMessage(e));
    } finally {
      setBekle(false);
    }
  };

  return (
    <Card
      title="Kapanış saati ve otomatik gün sonu"
      subtitle={`Kasada: ${kapanis.saat ? `kapanış ${etiket(kapanis.saat)}` : 'kapanış hatırlatması kapalı'}, ${kapanis.otomatik ? `otomatik gün sonu ${etiket(otomatikSaatMetni(kapanis.otomatikSaat))}` : 'otomatik gün sonu kapalı'}`}
      actions={
        <Button variant="primary" disabled={!degisti || bekleyenVar} title={bekleyenVar ? 'Bir istek bekliyor' : undefined} loading={bekle} onClick={() => void kaydet()}>
          Kasaya gönder
        </Button>
      }
    >
      {bekleyenVar && <p className={cn('border-b border-[var(--admin-divider)] px-5 py-2.5', NEDEN)}>Bir gün sonu ayarı isteği sırada: kasa alınca özet yeni değeri getirir</p>}
      <div className="grid gap-5 p-5 sm:grid-cols-2">
        <div>
          <Toggle block checked={kAcik} disabled={!!nedenler.kapanis} onChange={setAcik} label="Kapanış saati hatırlatması" hint="kapanışa 30 dakika kala kasada “Gün sonu al” bildirimi" />
          <label className="mt-2 flex items-center gap-2 text-sm text-muted">
            Kapanış
            <Select value={kSaat} disabled={!!nedenler.kapanis || !kAcik} aria-label="Kapanış saati" onChange={(e) => setSaat(e.target.value)} className="tabular w-40">
              {isGunuSaatleri(/^\d{2}:\d{2}$/.test(kSaat) ? hmToMinutes(kSaat) : null).map((o) => (
                <option key={o.deger} value={o.deger}>
                  {o.etiket}
                </option>
              ))}
            </Select>
          </label>
          {nedenler.kapanis && <p className={cn('mt-2', NEDEN)}>{nedenler.kapanis}</p>}
        </div>
        <div>
          <Toggle block checked={oAcik} disabled={!!nedenler.otomatik} onChange={setOtoAcik} label="Otomatik gün sonu" hint="açık adisyon varsa alınmaz; sayım sonra kasada girilir" />
          <label className="mt-2 flex items-center gap-2 text-sm text-muted">
            Saat
            <Select value={String(oSaat)} disabled={!!nedenler.otomatik || !oAcik} aria-label="Otomatik gün sonu saati" onChange={(e) => setOtoSaat(Number(e.target.value))} className="tabular w-40">
              {isGunuSaatleri(Math.round(oSaat * 60)).map((o) => (
                <option key={o.dakika} value={String(o.dakika / 60)}>
                  {o.etiket}
                </option>
              ))}
            </Select>
          </label>
          {nedenler.otomatik && <p className={cn('mt-2', NEDEN)}>{nedenler.otomatik}</p>}
        </div>
      </div>
      <p className={cn('border-t border-[var(--admin-divider)] px-5 py-3', NOT)}>{GECE_IPUCU}. Gün 05:00’te döner</p>
    </Card>
  );
}

/** "01:00 (gece)" */
const etiket = (hm: string) => isGunuSaatleri(hmToMinutes(hm)).find((o) => o.deger === hm)?.etiket ?? hm;

/**
 * Açılış nakdi düzeltmesi (KASA-24S, `gun.acilis`): günü açarken yanlış yazılan tutar. Sahip ve yönetici; yalnız gün
 * açıkken ve kasa bağlıyken (gün sonu gibi kısa ömürlü). Kasa günü ve eski tutarı yeniden denetler, beklenenden ₺1,00 ve
 * üstü farkta nedeni ister; burada neden her zaman yazılır (kayıtta kimin neden değiştirdiği görünsün)
 */
export function AcilisKarti({ gun, neden, gonder }: { gun: NonNullable<KontrolDurumu['gun']> | null; neden: string | null; gonder: SekmeProps['gonder'] }) {
  const [tutar, setTutar] = useState('');
  const [aciklama, setAciklama] = useState('');
  const [hata, setHata] = useState<{ tutar?: string; neden?: string }>({});
  const [bekle, setBekle] = useState(false);
  const yeni = tutar.trim() ? parseTL(tutar) : null;

  const gonderIstek = async () => {
    if (!gun || neden || bekle) return;
    const h: typeof hata = {};
    if (yeni == null || yeni < 0) h.tutar = 'Doğru tutarı girin';
    else if (yeni === gun.acilis) h.tutar = 'Yeni tutar şimdikiyle aynı';
    if (!aciklama.trim()) h.neden = 'Neden gerekli';
    setHata(h);
    if (h.tutar || h.neden || yeni == null) return;
    const ok = await confirmDialog({
      title: 'Açılış nakdi düzeltilsin mi',
      body: `Z ${gun.z}: ${tl(gun.acilis)} → ${tl(yeni)}. Kasa en geç 5 dakikada uygular; kasada açılış bu arada değiştiyse ya da gün kapandıysa düzeltme yapılmaz, nedeni Geçmiş’te yazar. Denetim kaydına adınızla düşer`,
      confirmLabel: 'Açılışı düzelt',
      tone: 'primary',
    });
    if (!ok) return;
    setBekle(true);
    try {
      await gonder({ tur: 'gun.acilis', veri: { gun: gun.id, eski: gun.acilis, yeni, neden: aciklama.trim() } });
      setTutar('');
      setAciklama('');
    } catch (e) {
      toast.err(errorMessage(e));
    } finally {
      setBekle(false);
    }
  };

  return (
    <Card
      title="Açılış nakdi"
      subtitle={gun ? `Z ${gun.z} · açılış ${tl(gun.acilis)}${gun.acan ? `, açan ${gun.acan}` : ''}` : 'Gün kapalı'}
      actions={
        <Button variant="primary" disabled={!!neden || !gun} title={neden ?? undefined} loading={bekle} onClick={() => void gonderIstek()}>
          Açılışı düzelt
        </Button>
      }
    >
      {neden && <p className={cn('border-b border-[var(--admin-divider)] px-5 py-2.5', NEDEN)}>{neden}</p>}
      <div className="grid gap-4 p-5 sm:grid-cols-2">
        <Field label={`Doğru açılış nakdi (${paraSimgesi()})`} error={hata.tutar}>
          <Input
            inputMode="decimal"
            value={tutar}
            disabled={!!neden || !gun}
            onChange={(e) => {
              setTutar(e.target.value);
              setHata((x) => ({ ...x, tutar: undefined }));
            }}
            placeholder={gun ? fiyatGirdisi(gun.acilis) : ''}
            className="tabular"
          />
        </Field>
        <Field label="Neden" hint="kayda yazılır" error={hata.neden}>
          <Input
            value={aciklama}
            maxLength={200}
            disabled={!!neden || !gun}
            onChange={(e) => {
              setAciklama(e.target.value);
              setHata((x) => ({ ...x, neden: undefined }));
            }}
            placeholder="Ör. açılışta 1.500 yerine 150 yazılmış"
          />
        </Field>
      </div>
      <p className={cn('border-t border-[var(--admin-divider)] px-5 py-3', NOT)}>
        Günü açarken yanlış yazılan tutar düzeltilir; kasa devredildiyse devirlerin beklenen tutarı da kayar. Kapanmış gün buradan düzeltilmez. Sahip ve yönetici
      </p>
    </Card>
  );
}
