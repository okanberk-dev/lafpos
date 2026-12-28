import { Check, Copy } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { kayitNoOf } from '@shared/uyari-kodlari';
import { cn } from '@/lib/cn';
import { panoyaYaz } from '@/lib/clipboard';
import { useT } from '@/lib/dil';
import { type EkranUyarisi, uyariKopyasi } from '@/lib/uyari-baglami';

/**
 * Uyarının "Kopyala"sı (28 Aralık 2026): sahibin geliştiriciye göndereceği birkaç satırı (shared/uyari-kopya.ts) panoya alır.
 * Dokununca 2 sn "Kopyalandı" yazar. Tarayıcı iki yolla da izin vermezse (kafe ağında http) metin aynı yerde seçili, salt
 * okunur bir kutuda çıkar. İstek atmaz: giriş ekranında ve hata sınırında da çizilir, açılış verisini okuyan kanca kullanmaz
 */
export function useKopyala(uyari: EkranUyarisi) {
  const [durum, setDurum] = useState<'hazir' | 'alindi' | 'kutu'>('hazir');
  const [metin, setMetin] = useState('');
  const sayac = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => void (sayac.current && clearTimeout(sayac.current)), []);
  const kopyala = async () => {
    const m = uyariKopyasi(uyari);
    setMetin(m);
    const oldu = await panoyaYaz(m);
    setDurum(oldu ? 'alindi' : 'kutu');
    if (!oldu) return;
    if (sayac.current) clearTimeout(sayac.current);
    sayac.current = setTimeout(() => setDurum('hazir'), 2000);
  };
  return { durum, metin, kopyala };
}

/** Kopyalanamayan metin: salt okunur, açılınca seçili. `satir`: görünen satır (bildirimde az: küçük telefonda ekrandan taşmasın) */
export function KopyaKutusu({ metin, satir = 9, className }: { metin: string; satir?: number; className?: string }) {
  const t = useT();
  const alan = useRef<HTMLTextAreaElement>(null);
  useEffect(() => {
    alan.current?.focus();
    alan.current?.select();
  }, []);
  return (
    <div className={cn('w-full text-left', className)}>
      <p className="text-[13px] leading-snug">{t('uyariKod.kopyaKutu')}</p>
      <textarea
        ref={alan}
        readOnly
        rows={Math.min(satir, metin.split('\n').length)}
        value={metin}
        aria-label={t('uyariKod.kopyalaAd')}
        onFocus={(e) => e.currentTarget.select()}
        className="mt-1.5 block w-full resize-none rounded-[10px] border border-[var(--admin-border-field)] bg-surface px-3 py-2 font-mono text-base leading-snug text-ink md:text-[13px]"
      />
    </div>
  );
}

/** Tam ekran hatanın ve kartın altındaki küçük satır: "K-201 · kayıt 12" ve Kopyala */
export function KodSatiri({ uyari, ortali, className }: { uyari: EkranUyarisi; ortali?: boolean; className?: string }) {
  const t = useT();
  const k = useKopyala(uyari);
  const no = kayitNoOf(uyari.kayit);
  return (
    <div className={cn('text-[13px] text-muted', className)} data-kod={uyari.kod}>
      <div className={cn('flex flex-wrap items-center gap-x-2', ortali && 'justify-center')}>
        <span>
          {uyari.kod}
          {no != null && ` · ${t('uyariKod.kayit', { no })}`}
        </span>
        <button
          type="button"
          onClick={() => void k.kopyala()}
          className="-mx-1 inline-flex min-h-9 items-center gap-1.5 rounded-[10px] px-2 font-semibold text-ink-2 transition-colors hover:bg-hover hover:text-ink pointer-coarse:min-h-11"
        >
          {k.durum === 'alindi' ? <Check aria-hidden="true" className="size-4" /> : <Copy aria-hidden="true" className="size-4" />}
          <span aria-live="polite">{t(k.durum === 'alindi' ? 'uyariKod.kopyalandi' : 'uyariKod.kopyala')}</span>
        </button>
      </div>
      {k.durum === 'kutu' && <KopyaKutusu metin={k.metin} className="mt-2" />}
    </div>
  );
}
