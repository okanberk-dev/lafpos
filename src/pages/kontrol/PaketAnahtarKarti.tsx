import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { alanAdi, checkConnValue, connField } from '@shared/baglanti';
import type { PaketAnahtarDurumu, PaketAnahtarYaniti } from '@shared/paket-anahtar';
import { Button } from '@/components/ui/Button';
import { confirmDialog } from '@/components/ui/Confirm';
import { Field, Input } from '@/components/ui/Field';
import { Badge, Card } from '@/components/ui/misc';
import { PasswordInput } from '@/components/ui/PasswordInput';
import { ApiError, errorMessage, get, post } from '@/lib/api';
import { useBootQuery } from '@/lib/boot';
import { cn } from '@/lib/cn';
import { type Ceviri, type Dil, useDilDegeri, useT } from '@/lib/dil';
import { toast } from '@/lib/toast';
import { NEDEN, NOT } from './ortak';

/** Uç (api/_paket-anahtar.ts): okuma GET, yazma POST; değer hiçbir yanıtta dönmez */
const UC = '/kontrol/paket-anahtarlari';

const zaman = (at: number | null, dil: Dil) => (at ? new Date(at).toLocaleString(dil === 'en' ? 'en-GB' : 'tr-TR', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : null);

/**
 * Bulutun reddettiği değerin nedeni (400 `bad_value`) ekranın dilinde: alan kuralı istemcide de var (`checkConnValue`),
 * gönderilen değerler yeniden denetlenir. Türkçede ve istemcinin bulamadığı nedende null (sunucunun iletisi kalır)
 */
export function paketDegerHatasi(degerler: Record<string, string | null>, dil: Dil): string | null {
  if (dil === 'tr') return null;
  const hatalar = Object.entries(degerler).flatMap(([key, deger]) => {
    const f = deger === null ? undefined : connField(key);
    const r = f && checkConnValue(f, deger!, dil);
    return r && 'error' in r ? [r.error] : [];
  });
  return hatalar.join(' · ') || null;
}

/** Alanın kaynağı ve durumu, tek satır (değer yok) */
function kaynak(a: PaketAnahtarDurumu, t: Ceviri, dil: Dil): { metin: string; ton: 'ok' | 'uyari' | 'yok' } {
  if (a.uzaktan?.cozulemedi) return { metin: t('paketAnahtar.kaynak.okunamiyor'), ton: 'uyari' };
  if (a.uzaktan) return { metin: [t('paketAnahtar.kaynak.uzaktan'), zaman(a.uzaktan.at, dil), a.uzaktan.kim].filter(Boolean).join(' · '), ton: 'ok' };
  if (a.vercel) return { metin: t('paketAnahtar.kaynak.vercel'), ton: 'ok' };
  return { metin: a.istegeBagli ? t('paketAnahtar.kaynak.istegeBagli') : t('paketAnahtar.kaynak.yok'), ton: 'yok' };
}

/**
 * Paket servis anahtarları telefondan (PS1-tel): yalnız sahip görür. Kart kapalı başlar; açılınca bir kez okunur (yoklama
 * yok, Redis'e yalnız açınca ve kaydedince gidilir). Değerler bir daha gösterilmez: alan boşsa değişmez, doluysa yazılır;
 * "Kaldır" Uzaktan'daki kaydı siler (Vercel'deki değer varsa o geçerli olur). Kasa en geç 10 dakikada alır; panelde bu
 * şube için değer varsa kasada o geçer; buradan gelen anahtar platformu kendiliğinden açmaz
 */
export function PaketAnahtarKarti({ sube: kasaEtiketi }: { sube: string | null }) {
  const t = useT();
  const dil = useDilDegeri();
  // Alanın adı Bağlantı bilgileri'ndekiyle aynı: tanınan alan ekranın dilinde, tanınmayan bulutun yazdığı adla
  const alan = (a: PaketAnahtarDurumu) => {
    const f = connField(a.key);
    return f ? alanAdi(f, dil) : a.ad;
  };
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
      setTaslak((x) => Object.fromEntries(Object.entries(x).filter(([k]) => !(k in degerler))));
      const silindi = Object.values(degerler).every((v) => v === null);
      toast.ok(silindi ? t('paketAnahtar.kaldirildi') : t('paketAnahtar.kaydedildi'));
    },
    onError: (e, degerler) => toast.err((e instanceof ApiError && e.code === 'bad_value' && paketDegerHatasi(degerler, dil)) || errorMessage(e, dil)),
  });

  const kaydet = (alanlar: PaketAnahtarDurumu[]) => {
    const degerler = Object.fromEntries(alanlar.map((a) => [a.key, (taslak[a.key] ?? '').trim()]).filter(([, v]) => v !== ''));
    if (Object.keys(degerler).length) yaz.mutate(degerler);
  };
  const kaldir = async (a: PaketAnahtarDurumu, grup: string) => {
    const ok = await confirmDialog({
      title: t('paketAnahtar.kaldir.soru', { grup, ad: alan(a) }),
      body: a.vercel ? t('paketAnahtar.kaldir.vercel') : t('paketAnahtar.kaldir.govde'),
      confirmLabel: t('paketAnahtar.kaldir'),
      tone: 'danger',
    });
    if (ok) yaz.mutate({ [a.key]: null });
  };

  return (
    <Card
      title={t('paketAnahtar.baslik')}
      subtitle={t('paketAnahtar.alt')}
      actions={
        <Button variant={acik ? 'ghost' : 'secondary'} disabled={!sube} title={sube ? undefined : t('paketAnahtar.subeYok')} onClick={() => setAcik((v) => !v)} aria-expanded={acik}>
          {acik ? t('paketAnahtar.kapat') : t('paketAnahtar.gir')}
        </Button>
      }
    >
      {!sube && <p className={cn('px-5 py-3', NEDEN)}>{t('paketAnahtar.subeYokYol')}</p>}
      {acik && sube && (
        <>
          {q.isPending && <p className="px-5 py-4 text-sm text-muted" role="status">{t('paketAnahtar.yukleniyor')}</p>}
          {q.isError && <p className={cn('px-5 py-3', NEDEN)} role="alert">{errorMessage(q.error, dil)}</p>}
          {q.data?.gruplar.map((g) => {
            const dolu = g.alanlar.some((a) => (taslak[a.key] ?? '').trim() !== '');
            return (
              <section key={g.id} className="border-b border-[var(--admin-divider)] px-5 py-4" aria-label={g.ad}>
                <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                  <h4 className="text-sm font-semibold text-ink">{g.ad}</h4>
                  <Button size="sm" variant="primary" disabled={!dolu} loading={yaz.isPending} onClick={() => kaydet(g.alanlar)}>
                    {t('paketAnahtar.kaydet')}
                  </Button>
                </div>
                {g.id === 'getir' && (
                  <p className="mb-3 text-pretty text-[13px] leading-5 text-muted">{t('paketAnahtar.getirNotu')}</p>
                )}
                <div className="grid gap-3 sm:grid-cols-2">
                  {g.alanlar.map((a) => {
                    const k = kaynak(a, t, dil);
                    const giris = {
                      value: taslak[a.key] ?? '',
                      autoComplete: 'off',
                      placeholder: a.uzaktan || a.vercel ? t('paketAnahtar.yeniDeger') : undefined,
                      onChange: (e: React.ChangeEvent<HTMLInputElement>) => setTaslak((x) => ({ ...x, [a.key]: e.target.value })),
                    };
                    return (
                      <div key={a.key} className="min-w-0">
                        <Field label={alan(a)}>{a.gizli ? <PasswordInput {...giris} showLabel={t('paketAnahtar.goster')} hideLabel={t('paketAnahtar.gizle')} /> : <Input {...giris} />}</Field>
                        <div className="mt-1.5 flex min-h-11 flex-wrap items-center gap-x-2 gap-y-1">
                          <Badge tone={k.ton === 'ok' ? 'success' : k.ton === 'uyari' ? 'warning' : 'neutral'}>{k.metin}</Badge>
                          {a.uzaktan && (
                            <Button size="sm" variant="ghost" loading={yaz.isPending} onClick={() => void kaldir(a, g.ad)}>
                              {t('paketAnahtar.kaldir')}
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
              {t('paketAnahtar.not', { sube: q.data.sube })}
            </p>
          )}
        </>
      )}
    </Card>
  );
}
