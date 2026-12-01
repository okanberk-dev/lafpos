import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Camera, CircleCheck, ImagePlus, RotateCcw, Send } from 'lucide-react';
import { type DragEvent, useEffect, useId, useRef, useState } from 'react';
import { FOTO_FISI, FOTO_METIN, FOTO_TURLERI, type FotoDurumu, fotoFisi, type FotoSonucu } from '@shared/gun-fotografi';
import { Button } from '@/components/ui/Button';
import { ApiError, errorMessage, get, post } from '@/lib/api';
import { cn } from '@/lib/cn';
import { FotoHazirlikHatasi, fotoHazirla, type HazirFoto } from '@/lib/gunFotografi';

export const GUN_FOTO_KEY = 'gun-fotografi';

/**
 * Gün sonundan sonra yazarkasa fişinin fotoğrafı (GF1, sahibin isteği 30 Kasım 2026): gün kapanınca sonuç ekranında
 * isteğe bağlı kart. Marina'da Pavo'nun gün sonu fişi, Tuzla'da Beko'nun Z raporu; ipucu: fotoğraf WhatsApp Web'den
 * masaüstüne indirilip buradan ya da telefondan Asil yönetim panelinden eklenir. Gün sonunu hiçbir koşulda bekletmez:
 * "Şimdi değil" kartı kapatır, "Bitti" pencereyi her zaman kapatır. Dosya seçilir ya da sürüklenip bırakılır, tarayıcı
 * küçültür, önizleme çıkar, "Gönder" kasa sunucusuna yollar; sunucu panele imzayla iletir (server/sync/gun-fotografi.ts).
 * Aynı fotoğrafın yeniden denemesi panelde ikinci kayıt açmaz. Eski panelde (uç yok) ve internet yokken sade bir not.
 */
export function DayClosePhoto({ dayId, device }: { dayId: string; device: 'token' | 'pavo' | null }) {
  const qc = useQueryClient();
  const id = useId();
  const status = useQuery({
    queryKey: [GUN_FOTO_KEY, dayId],
    queryFn: () => get<FotoDurumu>(`/sync/lafmaliyet/gun/${dayId}/fotograf`),
    retry: false,
    staleTime: 60_000,
    refetchOnWindowFocus: false,
    // Gün sonu panele ulaşana dek dakikada bir (sözleşme: ekran açıkken en sık dakikada bir)
    refetchInterval: (q) => (q.state.data?.durum === 'gun_yok' && !q.state.data.gonderildi ? 60_000 : false),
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

  // Yetki yok (403) ya da kasa sunucusu bu ucu tanımıyor: kart hiç görünmez, gün sonu etkilenmez
  if (skipped || status.isError || !status.data || status.data.durum === 'kapali') return null;
  const d = status.data;
  const fis = FOTO_FISI[fotoFisi(device, d)];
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
      setProblem({ text: e instanceof FotoHazirlikHatasi ? e.message : FOTO_METIN.buyuk, retry: false });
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
        qc.setQueryData<FotoDurumu>([GUN_FOTO_KEY, dayId], (old) => (old ? { ...old, var: r.var ?? old.var + (r.yeni ? 1 : 0), istenir: false } : old));
        setDone(r.durum === 'bekliyor' ? 'Fotoğraf gönderildi; gün raporu yazılınca bağlanır' : 'Fotoğraf Asil yönetim paneline gönderildi');
        setPhoto(null);
      } else setProblem({ text: r.mesaj, retry: r.yeniden });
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

  const note = d.durum === 'eski_panel' ? FOTO_METIN.eskiPanel : d.mesaj;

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
            {fis.baslik} <span className="font-normal text-muted">· isteğe bağlı</span>
          </h4>
          <p className="text-pretty text-sm text-ink-2">{fis.metin}</p>
        </div>
        {d.var > 0 && (
          <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-success-soft px-2.5 py-1 text-xs font-semibold text-ink">
            <CircleCheck aria-hidden="true" className="size-3.5" />
            Eklendi ({d.var})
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
            aria-label={`${fis.baslik}: dosya seç`}
            onChange={(e) => void pick(e.target.files?.[0])}
          />
          {photo && (
            <img src={photo.url} alt={`${fis.baslik} önizlemesi`} className="max-h-56 w-auto max-w-full rounded-xl border border-line bg-surface object-contain" />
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
                  {problem?.retry ? 'Yeniden dene' : 'Gönder'}
                </Button>
                <Button icon={<ImagePlus className="size-4" />} disabled={sending} loading={preparing} onClick={() => input.current?.click()}>
                  Başka fotoğraf
                </Button>
              </>
            ) : (
              <Button icon={<ImagePlus className="size-4" />} loading={preparing} onClick={() => input.current?.click()}>
                {d.var > 0 || done ? 'Bir fotoğraf daha ekle' : 'Fotoğraf seç'}
              </Button>
            )}
            {!done && (
              <Button variant="ghost" disabled={sending} onClick={() => setSkipped(true)}>
                Şimdi değil
              </Button>
            )}
            <span className="text-xs text-muted pointer-coarse:hidden">ya da fotoğrafı buraya sürükleyin</span>
          </div>
        </>
      )}
      {closed && (
        <div>
          <Button variant="ghost" onClick={() => setSkipped(true)}>
            Şimdi değil
          </Button>
        </div>
      )}
    </section>
  );
}
