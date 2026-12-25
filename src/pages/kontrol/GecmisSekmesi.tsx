import { useQueryClient } from '@tanstack/react-query';
import { type ReactNode, useState } from 'react';
import { fiyatIziOku, GECMIS_TUR_ETIKET, GUN_SONU_OMRU_MS, type KontrolFiyatIzi, type KontrolGecmisi, type KontrolPaneli } from '@shared/kontrol';
import { paraAyari } from '@shared/money';
import { fiyatMetni } from '@shared/panel-fiyat';
import { fmtTime } from '@shared/time';
import { Button } from '@/components/ui/Button';
import { Card, EmptyState } from '@/components/ui/misc';
import { errorMessage } from '@/lib/api';
import { cn } from '@/lib/cn';
import { useDilDegeri, useT } from '@/lib/dil';
import { tarihSaat } from '@/lib/rapor-bicim';
import { komutIptal, kontrolAnahtari } from '@/lib/kontrol';
import { joinMeta } from '@/lib/text';
import { toast } from '@/lib/toast';
import { GecmisRozeti, NEDEN, NOT, SATIR } from './ortak';
import { bekleyenBitirme, gecmisMetni, iptalNedeni, kimEtiketi } from './yardimci';

/**
 * Geçmiş: kuyrukta bekleyenler (eskiden yeniye, iptal edilebilir) ve bitenler (yeniden eskiye). Reddedilen işlemde
 * kasanın nedeni yazılır. Özet gizli değer taşımaz (bulut `komutOzeti` ile kurar). Fiyat satırında (K1; ayrıntısı olan
 * yeni satır) "Önceki fiyata dön" fiyat penceresini önceki fiyatla doldurur; yazım her zamanki yeni bir yazımdır (geri
 * alma değil: panelin o anki fiyatı ve çakışma denetimi geçerli). İzleyici ve örnek görünümde düğme yok
 */
export function GecmisSekmesi({ panel, onOncekiFiyat }: { panel: KontrolPaneli; onOncekiFiyat?: (iz: KontrolFiyatIzi) => void }) {
  const t = useT();
  const dil = useDilDegeri();
  const qc = useQueryClient();
  const [mesgul, setMesgul] = useState<string | null>(null);
  const iptal = async (k: KontrolGecmisi) => {
    setMesgul(k.id);
    try {
      const r = await komutIptal(k.id, panel.kurulum);
      // Satır bekleyenlerden hemen düşer, geçmişin başına "İptal" olarak geçer
      qc.setQueryData<KontrolPaneli>(kontrolAnahtari.durum, (d) => d && { ...d, bekleyen: d.bekleyen.filter((b) => b.id !== k.id), gecmis: r.komut ? [r.komut, ...d.gecmis.filter((g) => g.id !== r.komut.id)] : d.gecmis });
      void qc.invalidateQueries({ queryKey: kontrolAnahtari.durum });
      toast.ok(t('hesap.gecmis.iptalEdildi'));
    } catch (e) {
      toast.err(errorMessage(e, dil));
      void qc.invalidateQueries({ queryKey: kontrolAnahtari.durum });
    } finally {
      setMesgul(null);
    }
  };
  const bekleyen = [...panel.bekleyen].sort((a, b) => a.at - b.at);
  return (
    <>
      <Card title={t('hesap.gecmis.bekleyen')} subtitle={bekleyen.length ? t('hesap.gecmis.bekleyenSayi', { n: bekleyen.length }) : undefined}>
        {bekleyen.length === 0 ? (
          <EmptyState compact title={t('hesap.gecmis.bekleyenYok')}>
            {t('hesap.gecmis.bekleyenYokMetin')}
          </EmptyState>
        ) : (
          <>
            <ul>
              {bekleyen.map((k) => {
                const kapali = iptalNedeni(panel, k, t);
                return (
                  <GecmisSatiri key={k.id} k={k} ben={panel.ben.eposta} neden={kapali && kapali !== iptalNedeni(panel, undefined, t) ? kapali : null}>
                    <Button size="sm" variant="dangerGhost" loading={mesgul === k.id} disabled={!!kapali} title={kapali ?? undefined} onClick={() => void iptal(k)} aria-label={t('hesap.gecmis.iptalKisi', { ozet: gecmisMetni(k.tur, k.ozet, dil) })}>
                      {t('hesap.gecmis.iptal')}
                    </Button>
                  </GecmisSatiri>
                );
              })}
            </ul>
            <p className={cn('border-t border-[var(--admin-divider)] px-5 py-3', NOT)}>{bekleyenBitirme(panel) ? t('hesap.gecmis.bekleyenNotDeneme', { dk: GUN_SONU_OMRU_MS / 60_000 }) : t('hesap.gecmis.bekleyenNot')}</p>
          </>
        )}
      </Card>
      <Card title={t('hesap.gecmis.bitenler')} subtitle={panel.gecmis.length ? t('hesap.gecmis.bitenSayi', { n: panel.gecmis.length }) : undefined}>
        {panel.gecmis.length === 0 ? (
          <EmptyState compact title={t('hesap.gecmis.bitenYok')}>
            {t('hesap.gecmis.bitenYokMetin')}
          </EmptyState>
        ) : (
          <ul>
            {panel.gecmis.map((k) => {
              // Zamanlı yazımda (ör. "Yarın 05:00") düğme yok: o an fiyat zaten öncekidir, yeni yazım bekleyen fiyatı iptal etmez
              const izi = k.tur === 'fiyat.panel' && onOncekiFiyat && !panel.demo && panel.ben.rol !== 'izleyici' ? fiyatIziOku(k.fiyat) : null;
              const iz = izi?.hemen ? izi : null;
              return (
                <GecmisSatiri key={k.id} k={k} ben={panel.ben.eposta}>
                  {iz && (
                    <Button size="sm" variant="ghost" onClick={() => onOncekiFiyat?.(iz)} title={t('hesap.gecmis.oncekiFiyatNot', { fiyat: fiyatMetni(iz.onceki, paraAyari()) })} aria-label={t('hesap.gecmis.oncekiFiyatUrun', { ad: iz.ad })}>
                      {t('hesap.gecmis.oncekiFiyat')}
                    </Button>
                  )}
                </GecmisSatiri>
              );
            })}
          </ul>
        )}
      </Card>
    </>
  );
}

function GecmisSatiri({ k, ben, neden, children }: { k: KontrolGecmisi; ben: string | null; neden?: string | null; children?: ReactNode }) {
  const t = useT();
  const dil = useDilDegeri();
  const an = tarihSaat(k.at, dil);
  const zaman = k.bitti ? `${an} → ${fmtTime(k.bitti)}` : an;
  return (
    <li className={cn(SATIR, 'flex flex-wrap items-start gap-x-4 gap-y-2')}>
      <div className="min-w-0 flex-[1_1_14rem]">
        <p className="text-pretty text-sm font-medium text-ink [overflow-wrap:anywhere]">{gecmisMetni(k.tur, k.ozet, dil) || (GECMIS_TUR_ETIKET[k.tur] ?? k.tur)}</p>
        <p className="mt-0.5 text-[13px] text-muted [overflow-wrap:anywhere]">{joinMeta([kimEtiketi(k.kim, ben, t), zaman])}</p>
        {k.durum === 'reddedildi' && k.mesaj && <p className="mt-1 text-pretty text-[13px] leading-5 text-[var(--admin-danger-ink)]">{gecmisMetni(k.tur, k.mesaj, dil)}</p>}
        {k.tur === 'deneme.bitir' && k.durum === 'uygulandi' && k.mesaj && <p className="mt-0.5 text-pretty text-[13px] leading-5 text-muted">{gecmisMetni(k.tur, k.mesaj, dil)}</p>}
        {(k.durum === 'iptal' || k.tur === 'fiyat.panel' || k.tur === 'kasa.panel') && k.mesaj && <p className="mt-0.5 text-pretty text-[13px] leading-5 text-muted">{gecmisMetni(k.tur, k.mesaj, dil)}</p>}
        {neden && <p className={cn('mt-0.5', NEDEN)}>{neden}</p>}
      </div>
      <div className="flex shrink-0 items-center gap-2">
        <GecmisRozeti durum={k.durum} />
        {children}
      </div>
    </li>
  );
}
