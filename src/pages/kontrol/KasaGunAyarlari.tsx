import { useState } from 'react';
import { type AyarKapanis, type KontrolDurumu, otomatikSaatMetni } from '@shared/kontrol';
import { paraSimgesi, parseTL, tl } from '@shared/money';
import { hmToMinutes, type IsGunuSaati, isGunuSaatleri } from '@shared/time';
import { Button } from '@/components/ui/Button';
import { confirmDialog } from '@/components/ui/Confirm';
import { Field, Input, Select, Toggle } from '@/components/ui/Field';
import { Card } from '@/components/ui/misc';
import { errorMessage } from '@/lib/api';
import { cn } from '@/lib/cn';
import type { Ceviri } from '@/lib/dil';
import { useUzaktanT } from '@/lib/magaza-dili';
import { toast } from '@/lib/toast';
import { NEDEN, NOT, type SekmeProps, useYonetimT } from './ortak';
import { fiyatGirdisi } from './yardimci';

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
  const t = useUzaktanT();
  const etiket = (hm: string) => saatEtiketi(hm, t);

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
      title: t('kontrol.kapanis.onay'),
      body: [
        kapanisDegisti && (yeniKapanis ? t('kontrol.kapanis.saatAcik', { saat: etiket(yeniKapanis) }) : t('kontrol.kapanis.saatKapali')),
        otomatikDegisti && (oAcik ? t('kontrol.kapanis.otoAcik', { saat: etiket(otomatikSaatMetni(oSaat)) }) : t('kontrol.kapanis.otoKapali')),
      ]
        .filter(Boolean)
        .join('; '),
      confirmLabel: t('kontrol.kasayaGonder'),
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
      title={t('kontrol.kapanis.baslik')}
      subtitle={t('kontrol.kapanis.altBaslik', {
        kapanis: kapanis.saat ? t('kontrol.kapanis.altKapanis', { saat: etiket(kapanis.saat) }) : t('kontrol.kapanis.altKapanisKapali'),
        otomatik: kapanis.otomatik ? t('kontrol.kapanis.altOto', { saat: etiket(otomatikSaatMetni(kapanis.otomatikSaat)) }) : t('kontrol.kapanis.altOtoKapali'),
      })}
      actions={
        <Button variant="primary" disabled={!degisti || bekleyenVar} title={bekleyenVar ? t('kontrol.istekBekliyor') : undefined} loading={bekle} onClick={() => void kaydet()}>
          {t('kontrol.kasayaGonder')}
        </Button>
      }
    >
      {bekleyenVar && <p className={cn('border-b border-[var(--admin-divider)] px-5 py-2.5', NEDEN)}>{t('kontrol.kapanis.sirada')}</p>}
      <div className="grid gap-5 p-5 sm:grid-cols-2">
        <div>
          <Toggle block checked={kAcik} disabled={!!nedenler.kapanis} onChange={setAcik} label={t('kontrol.kapanis.hatirlatma')} hint={t('kontrol.kapanis.hatirlatmaIpucu')} />
          <label className="mt-2 flex items-center gap-2 text-sm text-muted">
            {t('kontrol.kapanis.kapanis')}
            <Select value={kSaat} disabled={!!nedenler.kapanis || !kAcik} aria-label={t('kontrol.kapanis.kapanisSaati')} onChange={(e) => setSaat(e.target.value)} className="tabular w-40">
              {isGunuSaatleri(/^\d{2}:\d{2}$/.test(kSaat) ? hmToMinutes(kSaat) : null).map((o) => (
                <option key={o.deger} value={o.deger}>
                  {secenekEtiketi(o, t)}
                </option>
              ))}
            </Select>
          </label>
          {nedenler.kapanis && <p className={cn('mt-2', NEDEN)}>{nedenler.kapanis}</p>}
        </div>
        <div>
          <Toggle block checked={oAcik} disabled={!!nedenler.otomatik} onChange={setOtoAcik} label={t('kontrol.kapanis.oto')} hint={t('kontrol.kapanis.otoIpucu')} />
          <label className="mt-2 flex items-center gap-2 text-sm text-muted">
            {t('kontrol.kapanis.saat')}
            <Select value={String(oSaat)} disabled={!!nedenler.otomatik || !oAcik} aria-label={t('kontrol.kapanis.otoSaati')} onChange={(e) => setOtoSaat(Number(e.target.value))} className="tabular w-40">
              {isGunuSaatleri(Math.round(oSaat * 60)).map((o) => (
                <option key={o.dakika} value={String(o.dakika / 60)}>
                  {secenekEtiketi(o, t)}
                </option>
              ))}
            </Select>
          </label>
          {nedenler.otomatik && <p className={cn('mt-2', NEDEN)}>{nedenler.otomatik}</p>}
        </div>
      </div>
      <p className={cn('border-t border-[var(--admin-divider)] px-5 py-3', NOT)}>{t('kontrol.kapanis.not', { gece: t('kontrol.kapanis.geceIpucu') })}</p>
    </Card>
  );
}

/** "01:00 (gece)"; Türkçede `isGunuSaatleri`nin etiketiyle aynı */
const secenekEtiketi = (o: IsGunuSaati, t: Ceviri) => (o.gece ? t('ayarlar.gece', { saat: o.deger }) : o.deger);
const saatEtiketi = (hm: string, t: Ceviri) => {
  const o = isGunuSaatleri(hmToMinutes(hm)).find((x) => x.deger === hm);
  return o ? secenekEtiketi(o, t) : hm;
};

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
  const t = useYonetimT();
  const yeni = tutar.trim() ? parseTL(tutar) : null;

  const gonderIstek = async () => {
    if (!gun || neden || bekle) return;
    const h: typeof hata = {};
    if (yeni == null || yeni < 0) h.tutar = t('kontrol.acilisNakdi.dogruTutar');
    else if (yeni === gun.acilis) h.tutar = t('kontrol.acilisNakdi.ayni');
    if (!aciklama.trim()) h.neden = t('kontrol.acilisNakdi.nedenGerekli');
    setHata(h);
    if (h.tutar || h.neden || yeni == null) return;
    const ok = await confirmDialog({
      title: t('kontrol.acilisNakdi.onay'),
      body: t('kontrol.acilisNakdi.onayMetni', { z: gun.z, eski: tl(gun.acilis), yeni: tl(yeni) }),
      confirmLabel: t('kontrol.acilisNakdi.duzelt'),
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
      title={t('kontrol.acilisNakdi.baslik')}
      subtitle={gun ? t('kontrol.acilisNakdi.alt', { z: gun.z, tutar: tl(gun.acilis) }) + (gun.acan ? t('kontrol.acilisNakdi.altAcan', { ad: gun.acan }) : '') : t('kontrol.acilisNakdi.gunKapali')}
      actions={
        <Button variant="primary" disabled={!!neden || !gun} title={neden ?? undefined} loading={bekle} onClick={() => void gonderIstek()}>
          {t('kontrol.acilisNakdi.duzelt')}
        </Button>
      }
    >
      {neden && <p className={cn('border-b border-[var(--admin-divider)] px-5 py-2.5', NEDEN)}>{neden}</p>}
      <div className="grid gap-4 p-5 sm:grid-cols-2">
        <Field label={t('kontrol.acilisNakdi.dogruAcilis', { simge: paraSimgesi() })} error={hata.tutar}>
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
        <Field label={t('kontrol.alan.neden')} hint={t('kontrol.kaydaYazilir')} error={hata.neden}>
          <Input
            value={aciklama}
            maxLength={200}
            disabled={!!neden || !gun}
            onChange={(e) => {
              setAciklama(e.target.value);
              setHata((x) => ({ ...x, neden: undefined }));
            }}
            placeholder={t('kontrol.acilisNakdi.ornek')}
          />
        </Field>
      </div>
      <p className={cn('border-t border-[var(--admin-divider)] px-5 py-3', NOT)}>
        {t('kontrol.acilisNakdi.not')}
      </p>
    </Card>
  );
}
