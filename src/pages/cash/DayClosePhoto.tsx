import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Camera, CircleCheck, ImagePlus, RotateCcw, Send } from 'lucide-react';
import { type DragEvent, useEffect, useId, useRef, useState } from 'react';
import { FOTO_FISI, FOTO_METIN, FOTO_TURLERI, type FotoDurumu, fotoFisi, type FotoSonucu } from '@shared/gun-fotografi';
import { kapiAcik } from '@shared/profil-ekranlari';
import type { BootstrapDTO } from '@shared/types';
import { Button } from '@/components/ui/Button';
import { ApiError, errorMessage, get, post } from '@/lib/api';
import { useBoot } from '@/lib/boot';
import { cn } from '@/lib/cn';
import { DEMO } from '@/lib/demo';
import { useDilDegeri, useT } from '@/lib/dil';
import { FotoHazirlikHatasi, fotoHazirla, type HazirFoto } from '@/lib/gunFotografi';
import { REMOTE } from '@/lib/remote';
import { sunucuMetni } from '@/lib/sunucu-metni';

export const GUN_FOTO_KEY = 'gun-fotografi';

/**
 * Kart bu günde görünür mü: gün sonu Asil yönetim paneline gidiyor (bağlantı kurulu), gün eğitim günü değil; AsilPOS
 * Uzaktan'da ve tarayıcı demosunda yok (fotoğraf kasa sunucusundan gider). Yazarkasası olmayan şubede (profilin
 * `yazarkasa` kapısı kapalı: Türkiye dışı; M-K2) fotoğrafı istenecek fiş yoktur, kart hiç çizilmez
 */
export function fotoKartiAcik(boot: Pick<BootstrapDTO, 'integrations' | 'profil'>, day: { trainingDay?: boolean | null }, ortam: { remote: boolean; demo: boolean } = { remote: REMOTE, demo: DEMO }): boolean {
  return !!boot.integrations.lafmaliyetPush && !day.trainingDay && !ortam.remote && !ortam.demo && kapiAcik('yazarkasa', boot.profil);
}

/**
 * Durum ne sıklıkla yeniden sorulur: gün sonu panele ulaşana dek, internet yokken ya da soru düştüyse dakikada bir
 * (sözleşme: ekran açıkken en sık dakikada bir; kasa sunucusu da 60 sn saklar). Öteki durumlarda sorulmaz
 */
export function durumYenileme(d: FotoDurumu | undefined): number | false {
  if (!d) return false;
  return (d.durum === 'gun_yok' && !d.gonderildi) || d.durum === 'internet_yok' || d.durum === 'hata' ? 60_000 : false;
}

/** Fotoğraf panele ulaştı: kartın durumu "açık"a döner (eski "internet yok" ya da hata notu kalmaz), sayı panelinki */
export function gonderimSonrasi(old: FotoDurumu, r: Extract<FotoSonucu, { ok: true }>): FotoDurumu {
  return { ...old, durum: 'acik', mesaj: null, istenir: false, var: r.var ?? old.var + (r.yeni ? 1 : 0) };
}

/**
 * Kart açıkken pencereye bırakılan dosya: kartın dışına bırakılınca tarayıcı dosyayı açıp AsilPOS'tan çıkmasın (kioskta
 * adres çubuğu yok). Kartın kendi bırakma alanı olayı önce karşılar (`defaultPrevented`); dışarıda bırakma kapalıdır
 */
export function pencereSurukleme(e: Pick<globalThis.DragEvent, 'type' | 'defaultPrevented' | 'preventDefault' | 'dataTransfer'>) {
  if (!Array.from(e.dataTransfer?.types ?? []).includes('Files')) return;
  if (e.type === 'drop') {
    e.preventDefault();
    return;
  }
  if (e.defaultPrevented) return;
  e.preventDefault();
  if (e.dataTransfer) e.dataTransfer.dropEffect = 'none';
}

/** Gün sonu sonucunda ve Kasa'nın "gün sonu alındı" ekranında: koşullar `fotoKartiAcik`'ta */
export function DayClosePhotoSlot({ day, device, onSkip }: { day: { id: string; trainingDay?: boolean | null }; device: 'token' | 'pavo' | null; onSkip?: () => void }) {
  const boot = useBoot();
  if (!fotoKartiAcik(boot, day)) return null;
  return <DayClosePhoto dayId={day.id} device={device} onSkip={onSkip} />;
}

/**
 * Gün sonundan sonra yazarkasa fişinin fotoğrafı (GF1, sahibin isteği 30 Kasım 2026): gün kapanınca sonuç ekranında
 * isteğe bağlı kart. Marina'da Pavo'nun gün sonu fişi, Tuzla'da Beko'nun Z raporu; ipucu: fotoğraf WhatsApp Web'den
 * masaüstüne indirilip buradan ya da telefondan Asil yönetim panelinden eklenir. Gün sonunu hiçbir koşulda bekletmez:
 * "Şimdi değil" kartı kapatır, "Bitti" pencereyi her zaman kapatır. Dosya seçilir ya da sürüklenip bırakılır, tarayıcı
 * küçültür, önizleme çıkar, "Gönder" kasa sunucusuna yollar; sunucu panele imzayla iletir (server/sync/gun-fotografi.ts).
 * Aynı fotoğrafın yeniden denemesi panelde ikinci kayıt açmaz. Eski panelde (uç yok) ve internet yokken sade bir not.
 */
export function DayClosePhoto({ dayId, device, onSkip }: { dayId: string; device: 'token' | 'pavo' | null; onSkip?: () => void }) {
  const t = useT();
  const dil = useDilDegeri();
  const qc = useQueryClient();
  const id = useId();
  const status = useQuery({
    queryKey: [GUN_FOTO_KEY, dayId],
    queryFn: () => get<FotoDurumu>(`/sync/lafmaliyet/gun/${dayId}/fotograf`),
    retry: false,
    staleTime: 60_000,
    refetchOnWindowFocus: false,
    refetchInterval: (q) => durumYenileme(q.state.data),
  });
  const [skipped, setSkipped] = useState(false);
  const [photo, setPhoto] = useState<HazirFoto | null>(null);
  const [preparing, setPreparing] = useState(false);
  const [sending, setSending] = useState(false);
  const [problem, setProblem] = useState<{ text: string; retry: boolean } | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const [drag, setDrag] = useState(false);
  const input = useRef<HTMLInputElement>(null);

  useEffect(() => () => void (photo && URL.revokeObjectURL(photo.url)), [photo]);
  useEffect(() => {
    window.addEventListener('dragover', pencereSurukleme);
    window.addEventListener('drop', pencereSurukleme);
    return () => {
      window.removeEventListener('dragover', pencereSurukleme);
      window.removeEventListener('drop', pencereSurukleme);
    };
  }, []);
  const skip = () => {
    setSkipped(true);
    onSkip?.();
  };

  // Yetki yok (403) ya da kasa sunucusu bu ucu tanımıyor: kart hiç görünmez, gün sonu etkilenmez
  if (skipped || status.isError || !status.data || status.data.durum === 'kapali') return null;
  const d = status.data;
  const fis = FOTO_FISI[fotoFisi(device, d)];
  const baslik = sunucuMetni(dil, fis.baslik);
  // Fotoğraf eklenemeyen durumlar: yalnız not (eski panel, son 14 gün dışı, elle rapor, panelin saymadığı gün)
  const closed = d.durum === 'eski_panel' || d.durum === 'gun_disi' || d.durum === 'rapor_elle' || (d.durum === 'gun_yok' && d.gonderildi);

  const pick = async (file: File | undefined) => {
    if (!file || preparing || sending) return;
    setProblem(null);
    setDone(null);
    setPreparing(true);
    try {
      setPhoto(await fotoHazirla(file));
    } catch (e) {
      setProblem({ text: e instanceof FotoHazirlikHatasi ? sunucuMetni(dil, e.message) : sunucuMetni(dil, FOTO_METIN.buyuk), retry: false });
    } finally {
      setPreparing(false);
      if (input.current) input.current.value = '';
    }
  };

  const send = async () => {
    if (!photo || sending) return;
    setSending(true);
    setProblem(null);
    try {
      const r = await post<FotoSonucu>(`/sync/lafmaliyet/gun/${dayId}/fotograf`, { gorsel: photo.gorsel });
      if (r.ok) {
        // Sürmekte olan durum sorusu (internet yokken dakikada bir) eski notu geri yazmasın
        await qc.cancelQueries({ queryKey: [GUN_FOTO_KEY, dayId] });
        qc.setQueryData<FotoDurumu>([GUN_FOTO_KEY, dayId], (old) => (old ? gonderimSonrasi(old, r) : old));
        setDone(r.durum === 'bekliyor' ? t('gunFoto.bekliyor') : t('gunFoto.gonderildi'));
        setPhoto(null);
      } else setProblem({ text: sunucuMetni(dil, r.mesaj), retry: r.yeniden });
    } catch (e) {
      // Kasa sunucusuna ulaşılamadı ya da sunucu hatası: aynı fotoğraf yeniden denenebilir (panelde çift kayıt olmaz)
      setProblem({ text: errorMessage(e), retry: !(e instanceof ApiError) || e.status === 0 || e.status >= 500 });
    } finally {
      setSending(false);
    }
  };

  const onDrop = (e: DragEvent) => {
    e.preventDefault();
    setDrag(false);
    if (!closed) void pick(e.dataTransfer.files?.[0]);
  };

  const note = sunucuMetni(dil, d.durum === 'eski_panel' ? FOTO_METIN.eskiPanel : d.mesaj);

  return (
    <section
      aria-labelledby={id}
      onDragOver={(e) => {
        if (closed) return;
        e.preventDefault();
        setDrag(true);
      }}
      onDragLeave={() => setDrag(false)}
      onDrop={onDrop}
      className={cn('space-y-3 rounded-[var(--r-card)] border bg-surface-2 px-4 py-3', drag ? 'border-[var(--admin-ink-fill)]' : 'border-transparent')}
    >
      <div className="flex flex-wrap items-start gap-x-3 gap-y-1">
        <Camera aria-hidden="true" className="mt-0.5 size-5 shrink-0 text-ink-2" />
        <div className="min-w-0 flex-[1_1_14rem]">
          <h4 id={id} className="text-sm font-semibold text-ink">
            {baslik} <span className="font-normal text-muted">{t('gunFoto.istege')}</span>
          </h4>
          {/* Eklenemeyen durumda "buradan ekleyebilirsiniz" ipucu yok: yalnız aşağıdaki not (telefon yolu) */}
          {!closed && <p className="text-pretty text-sm text-ink-2">{sunucuMetni(dil, fis.metin)}</p>}
        </div>
        {d.var > 0 && (
          <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-success-soft px-2.5 py-1 text-xs font-semibold text-ink">
            <CircleCheck aria-hidden="true" className="size-3.5" />
            {t('gunFoto.eklendi', { sayi: d.var })}
          </span>
        )}
      </div>

      {note && (
        <p role="status" className="text-pretty text-sm text-muted">
          {note}
        </p>
      )}

      {!closed && (
        <>
          <input
            ref={input}
            id={`${id}-dosya`}
            type="file"
            accept={FOTO_TURLERI}
            // Gizli: "Fotoğraf seç" düğmesi açar (1 px'lik görünmez hedef dokunma denetimine takılmasın)
            hidden
            aria-label={t('gunFoto.dosyaSec', { baslik })}
            onChange={(e) => void pick(e.target.files?.[0])}
          />
          {photo && (
            <img src={photo.url} alt={t('gunFoto.onizleme', { baslik })} className="max-h-56 w-auto max-w-full rounded-xl border border-line bg-surface object-contain" />
          )}
          {problem && (
            <p role="alert" className="text-pretty text-[13px] text-danger-ink">
              {problem.text}
            </p>
          )}
          {done && (
            <p role="status" className="text-pretty text-sm font-medium text-ink">
              {done}
            </p>
          )}
          <div className="flex flex-wrap items-center gap-2">
            {photo ? (
              <>
                <Button variant="primary" icon={problem?.retry ? <RotateCcw className="size-4" /> : <Send className="size-4" />} loading={sending} onClick={() => void send()}>
                  {problem?.retry ? t('odeme.yenidenDene') : t('gunFoto.gonder')}
                </Button>
                <Button icon={<ImagePlus className="size-4" />} disabled={sending} loading={preparing} onClick={() => input.current?.click()}>
                  {t('gunFoto.baskaFoto')}
                </Button>
              </>
            ) : (
              <Button icon={<ImagePlus className="size-4" />} loading={preparing} onClick={() => input.current?.click()}>
                {d.var > 0 || done ? t('gunFoto.birDaha') : t('gunFoto.sec')}
              </Button>
            )}
            {!done && (
              <Button variant="ghost" disabled={sending} onClick={skip}>
                {t('gunFoto.simdiDegil')}
              </Button>
            )}
            <span className="text-xs text-muted pointer-coarse:hidden">{t('gunFoto.surukleyin')}</span>
          </div>
        </>
      )}
      {closed && (
        <div>
          <Button variant="ghost" onClick={skip}>
            {t('gunFoto.simdiDegil')}
          </Button>
        </div>
      )}
    </section>
  );
}
