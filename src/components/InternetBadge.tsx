import { useQuery } from '@tanstack/react-query';
import { CloudOff, CloudUpload } from 'lucide-react';
import { get } from '@/lib/api';
import { useT } from '@/lib/dil';
import { type InternetInfo, internetStripShown } from '@/lib/internetStrip';
import { REMOTE } from '@/lib/remote';
import { Badge } from './ui/misc';

const useInternet = () => useQuery({ queryKey: ['sync', 'internet'], queryFn: () => get<InternetInfo>('/sync/internet'), refetchInterval: 60_000, enabled: !REMOTE });

/**
 * Durum alanının internet rozeti (server/sync/catch-up.ts): kasa internetsiz de satar, rozet yalnız dışarı gidecek
 * kayıt beklerken görünür ("İnternet yok · 3 kayıt bekliyor"; gün sonu, internetsiz basılan Tükendi / Satışa aç gibi
 * giden kutusundaki her yazım bir kayıt), internet dönüp hepsi gidince yarım saat "Bekleyenler
 * gönderildi" der. Dış bağlantı kurulmamış kasada ve her şey yolundayken hiçbir şey çizilmez. Canlı akışın `sync`
 * olayı sorguyu yeniler; ayrıca dakikada bir. `compact`: telefonun üst şeridi (ikon ve sayı, tam metin ipucunda)
 */
export function InternetBadge({ compact = false }: { compact?: boolean }) {
  const q = useInternet();
  const t = useT();
  const d = q.data;
  if (!d?.configured) return null;
  if (d.state === 'yok' && d.pending > 0) {
    const text = t('kabuk.internetYok', { sayi: d.pending });
    return (
      <span role="status" title={t('kabuk.internetYokIpucu', { metin: text })} className="inline-flex shrink-0">
        <Badge tone="warning" className="gap-1 whitespace-nowrap">
          <CloudOff aria-hidden="true" className="size-3.5" />
          {compact ? (
            <>
              <span aria-hidden="true">{d.pending}</span>
              <span className="sr-only">{text}</span>
            </>
          ) : (
            text
          )}
        </Badge>
      </span>
    );
  }
  if (d.sent) {
    return (
      <span role="status" title={t('kabuk.gonderildiSayi', { sayi: d.sent.count })} className="inline-flex shrink-0">
        <Badge tone="success" className="gap-1 whitespace-nowrap">
          <CloudUpload aria-hidden="true" className="size-3.5" />
          {compact ? <span className="sr-only">{t('kabuk.gonderildi')}</span> : t('kabuk.gonderildi')}
        </Badge>
      </span>
    );
  }
  return null;
}

/**
 * Kasa ekranlarının üstündeki sakin şerit (internetsiz çalışma, 30 Kas 2026): internet yokken ve site ya da paket
 * platformu bağlıyken her ekranda görünür, bekleyen kayıt olmasa da. Satışı durdurmaz, düğmesi ve sesi yok; internet
 * gelince kendiliğinden kalkar. Deneme şeridiyle aynı ölçüde, uyarı tonunda; gecede nötr yüzeyde küçük nokta
 */
export function InternetStrip() {
  const q = useInternet();
  const t = useT();
  if (!internetStripShown(q.data)) return null;
  return (
    <div
      role="status"
      className="flex shrink-0 items-center justify-center gap-2 border-b border-[var(--admin-warning-line)] bg-[var(--admin-warning-soft)] px-4 py-1.5 text-center text-[13px] font-medium leading-5 text-ink md:rounded-xl md:border dark:border-[var(--admin-border)] dark:bg-surface dark:text-ink-2"
    >
      <CloudOff aria-hidden="true" className="size-4 shrink-0 text-warning-ink" />
      <span className="min-w-0">{t('kabuk.internetSeridi')}</span>
    </div>
  );
}
