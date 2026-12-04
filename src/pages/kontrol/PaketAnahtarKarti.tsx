import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import type { PaketAnahtarDurumu, PaketAnahtarYaniti } from '@shared/paket-anahtar';
import { Button } from '@/components/ui/Button';
import { confirmDialog } from '@/components/ui/Confirm';
import { Field, Input } from '@/components/ui/Field';
import { Badge, Card } from '@/components/ui/misc';
import { PasswordInput } from '@/components/ui/PasswordInput';
import { errorMessage, get, post } from '@/lib/api';
import { useBootQuery } from '@/lib/boot';
import { cn } from '@/lib/cn';
import { toast } from '@/lib/toast';
import { NEDEN, NOT } from './ortak';

/** Uç (api/_paket-anahtar.ts): okuma GET, yazma POST; değer hiçbir yanıtta dönmez */
const UC = '/kontrol/paket-anahtarlari';

const zaman = (at: number | null) => (at ? new Date(at).toLocaleString('tr-TR', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : null);

/** Alanın kaynağı ve durumu, tek satır (değer yok) */
function kaynak(a: PaketAnahtarDurumu): { metin: string; ton: 'ok' | 'uyari' | 'yok' } {
  if (a.uzaktan?.cozulemedi) return { metin: 'Kayıt okunamıyor (Uzaktan’ın anahtarı değişti): yeniden girin', ton: 'uyari' };
  if (a.uzaktan) return { metin: ['Uzaktan’dan girildi', zaman(a.uzaktan.at), a.uzaktan.kim].filter(Boolean).join(' · '), ton: 'ok' };
  if (a.vercel) return { metin: 'Vercel’de tanımlı', ton: 'ok' };
  return { metin: a.istegeBagli ? 'Tanımlı değil (isteğe bağlı)' : 'Tanımlı değil', ton: 'yok' };
}

/**
 * Paket servis anahtarları telefondan (PS1-tel): yalnız sahip görür. Kart kapalı başlar; açılınca bir kez okunur (yoklama
 * yok, Redis'e yalnız açınca ve kaydedince gidilir). Değerler bir daha gösterilmez: alan boşsa değişmez, doluysa yazılır;
 * "Kaldır" Uzaktan'daki kaydı siler (Vercel'deki değer varsa o geçerli olur). Kasa en geç 10 dakikada alır; panelde bu
 * şube için değer varsa kasada o geçer; buradan gelen anahtar platformu kendiliğinden açmaz
 */
export function PaketAnahtarKarti({ sube: kasaEtiketi }: { sube: string | null }) {
  const qc = useQueryClient();
  // Kasanın şube kimliği (ayarlardaki branchId: kasanın çekimindeki `?sube=`); açılış verisinde panel bağlıyken var,
  // yoksa özetteki şube etiketi (yalnız şube anahtarlı kasa gönderir)
  const sube = useBootQuery().data?.integrations.panel?.sube ?? kasaEtiketi;
  const [acik, setAcik] = useState(false);
  const [taslak, setTaslak] = useState<Record<string, string>>({});
  const anahtar = ['kontrol', 'paket-anahtarlari', sube] as const;
  const q = useQuery({
    queryKey: anahtar,
    queryFn: () => get<PaketAnahtarYaniti>(`${UC}?sube=${encodeURIComponent(sube ?? '')}`),
    enabled: acik && !!sube,
    staleTime: Infinity,
    refetchOnWindowFocus: false,
  });
  const yaz = useMutation({
    mutationFn: (degerler: Record<string, string | null>) => post<PaketAnahtarYaniti>(UC, { sube, degerler }),
    onSuccess: (y, degerler) => {
      qc.setQueryData(anahtar, y);
      setTaslak((t) => Object.fromEntries(Object.entries(t).filter(([k]) => !(k in degerler))));
      const silindi = Object.values(degerler).every((v) => v === null);
      toast.ok(silindi ? 'Kaldırıldı; kasa en geç 10 dakikada bırakır' : 'Kaydedildi; kasa en geç 10 dakikada alır');
    },
    onError: (e) => toast.err(errorMessage(e)),
  });

  const kaydet = (alanlar: PaketAnahtarDurumu[]) => {
    const degerler = Object.fromEntries(alanlar.map((a) => [a.key, (taslak[a.key] ?? '').trim()]).filter(([, v]) => v !== ''));
    if (Object.keys(degerler).length) yaz.mutate(degerler);
  };
  const kaldir = async (a: PaketAnahtarDurumu, grup: string) => {
    const ok = await confirmDialog({
      title: `${grup}: ${a.ad} kaldırılsın mı`,
      body: a.vercel ? 'Uzaktan’dan girilen değer silinir; Vercel’deki değer geçerli olur' : 'Uzaktan’dan girilen değer silinir; kasa bu alanı en geç 10 dakikada bırakır',
      confirmLabel: 'Kaldır',
      tone: 'danger',
    });
    if (ok) yaz.mutate({ [a.key]: null });
  };

  return (
    <Card
      title="Paket servis anahtarları"
      subtitle="Trendyol, Yemeksepeti ve Getir bilgileri telefondan; değerler bir daha gösterilmez"
      actions={
        <Button variant={acik ? 'ghost' : 'secondary'} disabled={!sube} title={sube ? undefined : 'Kasanın şube kimliği bilinmiyor'} onClick={() => setAcik((v) => !v)} aria-expanded={acik}>
          {acik ? 'Kapat' : 'Anahtarları gir'}
        </Button>
      }
    >
      {!sube && <p className={cn('px-5 py-3', NEDEN)}>Kasanın şube kimliği bilinmiyor: kasada Yönetim › Ayarlar ve yedek › Kasa ve gün › Şube kimliği girilince kart açılır</p>}
      {acik && sube && (
        <>
          {q.isPending && <p className="px-5 py-4 text-sm text-muted" role="status">Yükleniyor…</p>}
          {q.isError && <p className={cn('px-5 py-3', NEDEN)} role="alert">{errorMessage(q.error)}</p>}
          {q.data?.gruplar.map((g) => {
            const dolu = g.alanlar.some((a) => (taslak[a.key] ?? '').trim() !== '');
            return (
              <section key={g.id} className="border-b border-[var(--admin-divider)] px-5 py-4" aria-label={g.ad}>
                <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                  <h4 className="text-sm font-semibold text-ink">{g.ad}</h4>
                  <Button size="sm" variant="primary" disabled={!dolu} loading={yaz.isPending} onClick={() => kaydet(g.alanlar)}>
                    Kaydet
                  </Button>
                </div>
                {g.id === 'getir' && (
                  <p className="mb-3 text-pretty text-[13px] leading-5 text-muted">Kasa 0.29.0 ve sonrası Getir anahtarını buradan alır; eski sürüm yok sayar. Getir’i açmak kasada (Yönetim › Paket platformları)</p>
                )}
                <div className="grid gap-3 sm:grid-cols-2">
                  {g.alanlar.map((a) => {
                    const k = kaynak(a);
                    const giris = {
                      value: taslak[a.key] ?? '',
                      autoComplete: 'off',
                      placeholder: a.uzaktan || a.vercel ? 'Değiştirmek için yeni değeri yazın' : undefined,
                      onChange: (e: React.ChangeEvent<HTMLInputElement>) => setTaslak((t) => ({ ...t, [a.key]: e.target.value })),
                    };
                    return (
                      <div key={a.key} className="min-w-0">
                        <Field label={a.ad}>{a.gizli ? <PasswordInput {...giris} showLabel="Değeri göster" hideLabel="Değeri gizle" /> : <Input {...giris} />}</Field>
                        <div className="mt-1.5 flex min-h-11 flex-wrap items-center gap-x-2 gap-y-1">
                          <Badge tone={k.ton === 'ok' ? 'success' : k.ton === 'uyari' ? 'warning' : 'neutral'}>{k.metin}</Badge>
                          {a.uzaktan && (
                            <Button size="sm" variant="ghost" loading={yaz.isPending} onClick={() => void kaldir(a, g.ad)}>
                              Kaldır
                            </Button>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </section>
            );
          })}
          {q.data && (
            <p className={cn('px-5 py-3', NOT)}>
              Şube {q.data.sube}. Kasa en geç 10 dakikada alır. Asil yönetim panelinde bu şube için girilmiş anahtar varsa kasada o geçer. Buradan gelen anahtar platformu kendiliğinden
              açmaz: kasada Yönetim › Paket platformları
            </p>
          )}
        </>
      )}
    </Card>
  );
}
