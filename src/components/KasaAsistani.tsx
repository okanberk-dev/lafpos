import { useQueryClient } from '@tanstack/react-query';
import { Bot, Send, Sparkles } from 'lucide-react';
import { type FormEvent, useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router';
import { create } from 'zustand';
import { aracSonucuIletisi, elevenLabsAdresiMi, gelenOlay, KULLANICI_EN_COK, kullaniciIletisi, pongIletisi } from '@shared/asistan-istemci';
import { KASA_ASISTAN_OTURUM_YOLU, kasaBaslangicIletisi, type KasaAsistanOturumu } from '@shared/kasa-asistan';
import type { BootstrapDTO } from '@shared/types';
import { deviceCopyHere, printAfterPayment } from '@/lib/after-payment';
import { ApiError, errorMessage, get, post } from '@/lib/api';
import { withApproval } from '@/lib/approvalStore';
import { useCan } from '@/lib/auth';
import { useBoot } from '@/lib/boot';
import { useCart } from '@/lib/cart';
import { cn } from '@/lib/cn';
import { useDilDegeri } from '@/lib/dil';
import { useMagazaT } from '@/lib/magaza-dili';
import { type AsistanOrtami, aracCagrisi, aracCalistir, aracKuyrugu, gecersizKilmaReddi, gorusmeKusagi, kapanisNedeni, kartMetinleri, oturumuAl, type SonucKarti, sepetteBekleyen, soketiKapat } from '@/lib/kasa-asistan';
import { REMOTE } from '@/lib/remote';
import { newRequestId } from '@/lib/requestId';
import { onSessionEnd } from '@/lib/sessionEnd';
import { confirmDialog } from './ui/Confirm';
import { Button, IconButton } from './ui/Button';
import { Badge, Notice } from './ui/misc';
import { Modal } from './ui/Modal';

/**
 * Kasa içi asistan (KEL-4; docs/ASISTAN-SES.md "Kasa içi asistan"): kasada yazılı sohbet. Kasa sunucusu imzalı adresi
 * AsilPOS Uzaktan'dan alır, tarayıcı ElevenLabs'e doğrudan WebSocket'le yalnız metin bağlanır (paket yok, mikrofon yok).
 * Ajanın araçları burada, kasanın uçlarıyla çalışır (src/lib/kasa-asistan.ts): "1 latte kredi kartı" tezgâh satışını açar,
 * ödemeyi ödeme penceresinin yolundan alır. Araçlar sırayla çalışır (iki ödeme aynı anda gitmez); satış, ekleme ya da
 * ödeme onay beklerken gelen ikincisi yapılmaz (`aracKuyrugu`).
 *
 * Görüşme pencere kapanınca sürer (sonraki satışta yeniden bağlanılmaz, günlük sınır boşa gitmez); 5 dakika boşta kalınca,
 * "Görüşmeyi bitir"le ya da oturum kapanınca (kilit, çıkış) biter. Ayar kapalıyken (Yönetim › Ayarlar) ve sipariş alma
 * yetkisi yokken düğme de kısayol (Ctrl J) da yoktur; AsilPOS Uzaktan'da hiç yoktur.
 */

const BOSTA_BITIR_MS = 5 * 60_000;
const SATIR_EN_COK = 80;

type Durum = 'kapali' | 'baglaniyor' | 'acik';
type Satir = { id: number; kim: 'ben' | 'asistan' | 'sistem'; metin: string } | { id: number; kim: 'kart'; kart: SonucKarti };
type YeniSatir = Satir extends infer S ? (S extends Satir ? Omit<S, 'id'> : never) : never;

interface AsistanDeposu {
  acik: boolean;
  durum: Durum;
  satirlar: Satir[];
  hata: string | null;
  calisiyor: number;
  ac: () => void;
  kapat: () => void;
}

export const useKasaAsistani = create<AsistanDeposu>((set) => ({
  acik: false,
  durum: 'kapali',
  satirlar: [],
  hata: null,
  calisiyor: 0,
  ac: () => set({ acik: true }),
  kapat: () => set({ acik: false }),
}));

let sayac = 0;
const ekle = (s: YeniSatir) => useKasaAsistani.setState((x) => ({ satirlar: [...x.satirlar.slice(-SATIR_EN_COK), { ...s, id: ++sayac } as Satir] }));

/** Asistan bu kasada ve bu kişiye açık mı: ayar açık, sipariş alma yetkisi var, Uzaktan değil */
export function useAsistanAcik(): boolean {
  const boot = useBoot();
  const can = useCan();
  return !REMOTE && !!boot.settings.asistan && can('siparis.al');
}

/** Rayın dibinde (tablet ve bilgisayar) ya da telefonun üst şeridinde asistan düğmesi; asistan kapalıyken hiçbir şey */
export function AsistanDugmesi({ yer, className }: { yer: 'ray' | 'telefon'; className?: string }) {
  const t = useMagazaT();
  const acik = useAsistanAcik();
  const ac = useKasaAsistani((s) => s.ac);
  const durum = useKasaAsistani((s) => s.durum);
  if (!acik) return null;
  if (yer === 'telefon') {
    return (
      <IconButton label={t('asistan.baslik')} size="lg" onClick={ac} className={className}>
        <Sparkles className="size-5" />
      </IconButton>
    );
  }
  return (
    <button type="button" onClick={ac} title={t('asistan.acIpucu')} aria-label={t('asistan.baslik')} className="lp-rail-item">
      <span aria-hidden="true" className="lp-rail-icon relative">
        <Sparkles />
        {durum === 'acik' && <span className="absolute -right-0.5 -top-0.5 size-2 rounded-full bg-[var(--band-accent)]" />}
      </span>
      <span className="lp-rail-label">{t('asistan.ac')}</span>
    </button>
  );
}

/**
 * Kabuğa bir kez konur: Ctrl J kısayolu, görüşme ve pencere. Görüşme (WebSocket) burada yaşar, pencere kapansa da sürer
 */
export function KasaAsistaniKoku() {
  const acikMi = useAsistanAcik();
  const acik = useKasaAsistani((s) => s.acik);
  const ws = useRef<WebSocket | null>(null);
  const bosta = useRef<ReturnType<typeof setTimeout> | null>(null);
  const kuyruk = useRef(aracKuyrugu());
  /**
   * Görüşmenin kuşağı (`gorusmeKusagi`): `baslat` ve her bitiş yenisini açar. Bitmiş görüşmenin işi (bağlanırken bitirilen
   * `baslat`, görüşme bitince sonuçlanan araç) yeni görüşmeye dokunmaz: soket açmaz, sonucu yenisinin soketine gitmez
   */
  const kusak = useRef(gorusmeKusagi());
  /**
   * Oturumun kuşağı: yalnız oturum kapanınca (kilit, çıkış) yenilenir. Görüşme bitse de sürmekte olan aracın kartı aynı
   * kasiyerin listesine düşer (onayladığı satışın yapıldığını görür); oturum kapandıysa sonraki kasiyerinkine düşmez
   */
  const oturum = useRef(gorusmeKusagi());
  /** Kişi bu görüşmede yazdı mı: ajanın kendiliğinden ilk iletisi (Uzaktan'la ortak ajanın karşılaması) kasada gösterilmez */
  const yazdi = useRef(false);
  const boot = useBoot();
  const can = useCan();
  const qc = useQueryClient();
  const navigate = useNavigate();
  const t = useMagazaT();
  const dil = useDilDegeri();
  const guncel = useRef({ boot, can, navigate, t, dil });
  guncel.current = { boot, can, navigate, t, dil };

  const bitir = (metin?: string) => {
    kusak.current.yeni();
    if (bosta.current) clearTimeout(bosta.current);
    bosta.current = null;
    const s = ws.current;
    ws.current = null;
    if (s) {
      s.onclose = null;
      s.close();
      ekle({ kim: 'sistem', metin: metin ?? guncel.current.t('asistan.bitti') });
    }
    useKasaAsistani.setState({ durum: 'kapali', calisiyor: 0 });
  };
  const bostaKur = () => {
    if (bosta.current) clearTimeout(bosta.current);
    // Bu görüşmenin bir aracı çalışırken ya da sırada beklerken (onay penceresi, yetkili PIN'i, okuma araçları dahil)
    // görüşme boşta sayılmaz: sonuç ajana gitmeden görüşme bitmesin. Süre yeniden kurulur; araç bitince baştan başlar
    bosta.current = setTimeout(() => (useKasaAsistani.getState().calisiyor > 0 ? bostaKur() : bitir()), BOSTA_BITIR_MS);
  };

  // Oturum kapanınca (kilit, çıkış) görüşme ve satırlar biter: sonraki kasiyer öncekinin sohbetini görmez
  useEffect(
    () =>
      onSessionEnd(() => {
        oturum.current.yeni();
        bitir();
        useKasaAsistani.setState({ acik: false, satirlar: [], hata: null });
      }),
    [],
  );
  useEffect(() => () => bitir(), []);
  // Ayar kapanırsa ya da yetki giderse görüşme biter
  useEffect(() => {
    if (!acikMi) {
      bitir();
      useKasaAsistani.setState({ acik: false });
    }
  }, [acikMi]);
  // Ctrl J (kasa bilgisayarı): pencereyi açar ya da kapatır
  useEffect(() => {
    if (!acikMi) return;
    const on = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey && e.key.toLowerCase() === 'j') {
        e.preventDefault();
        useKasaAsistani.setState((s) => ({ acik: !s.acik }));
      }
    };
    window.addEventListener('keydown', on);
    return () => window.removeEventListener('keydown', on);
  }, [acikMi]);

  const ortam: AsistanOrtami = {
    boot: () => qc.getQueryData<BootstrapDTO>(['bootstrap']) ?? guncel.current.boot,
    can: (p) => guncel.current.can(p),
    get: (yol) => get(yol),
    post: (yol, govde) => post(yol, govde),
    yetkiliyle: (fn) => withApproval(fn),
    sor: (ask) => confirmDialog({ title: ask.title, body: ask.body, confirmLabel: ask.confirmLabel, cancelLabel: ask.cancelLabel, tone: ask.tone, focus: ask.focus }),
    bekleyenKalem: (orderId) => sepetteBekleyen(useCart.getState(), orderId),
    yazdir: (order, payment) => printAfterPayment({ key: `odeme:${payment.id}`, boot: ortam.boot(), order, payments: [payment] }),
    nushaBurada: () => deviceCopyHere(ortam.boot()),
    ac: (yol) => {
      guncel.current.navigate(yol);
      useKasaAsistani.setState({ acik: false });
    },
    tazele: () => void qc.invalidateQueries({ queryKey: ['bootstrap'] }),
    istekKimligi: newRequestId,
    hataMetni: errorMessage,
    hataKodu: (e) => (e instanceof ApiError ? (e.code ?? null) : null),
    hataDurumu: (e) => (e instanceof ApiError ? e.status : null),
    simdi: Date.now,
  };
  const ortamRef = useRef(ortam);
  ortamRef.current = ortam;

  const baslat = async () => {
    if (useKasaAsistani.getState().durum !== 'kapali') return;
    const benim = kusak.current.yeni();
    useKasaAsistani.setState({ durum: 'baglaniyor', hata: null });
    // Bağlanırken görüşme bitirildiyse (düğme, kilit, çıkış) ya da yenisi başladıysa bu adresle soket açılmaz
    const a = await oturumuAl(kusak.current, benim, () => post<KasaAsistanOturumu>(KASA_ASISTAN_OTURUM_YOLU));
    if (a === 'eski') return;
    if ('hata' in a) {
      useKasaAsistani.setState({ durum: 'kapali', hata: errorMessage(a.hata) });
      return;
    }
    const o = a.oturum;
    if (!elevenLabsAdresiMi(o.signedUrl)) {
      useKasaAsistani.setState({ durum: 'kapali', hata: guncel.current.t('asistan.adresHatasi') });
      return;
    }
    soketiKapat(ws.current);
    const s = new WebSocket(o.signedUrl);
    ws.current = s;
    /**
     * Bağlantı açıldı mı ve ElevenLabs görüşmeyi kabul etti mi (`conversation_initiation_metadata`): açılıp kabul gelmeden
     * kapanırsa görüşme başlamadı; kurulum yalnız geçersiz kılma reddinde söylenir (`kapanisNedeni`)
     */
    let acildi = false;
    let basladi = false;
    /** ElevenLabs geçersiz kılmayı reddetti (`override_error`): kurulum eksik */
    let reddedildi = false;
    s.onopen = () => {
      if (ws.current !== s) return;
      acildi = true;
      yazdi.current = false;
      // Yanıtların dili kişinin dili (görüşme başındaki; Türkçede ileti bugünküyle aynı)
      s.send(kasaBaslangicIletisi(o.dinamikDegiskenler, guncel.current.dil));
      useKasaAsistani.setState({ durum: 'acik' });
      ekle({ kim: 'sistem', metin: guncel.current.t('asistan.hazir') });
      bostaKur();
    };
    s.onmessage = (ev) => {
      if (typeof ev.data !== 'string') return;
      const olay = gelenOlay(ev.data);
      if (olay.tur === 'baslangic') basladi = true;
      else if (olay.tur === 'yok' && !basladi && gecersizKilmaReddi(ev.data)) reddedildi = true;
      else if (olay.tur === 'ping') s.send(pongIletisi(olay.id));
      else if (olay.tur === 'yanit') {
        // Ajan Uzaktan'la ortak: ayarlarındaki karşılama cümlesi Uzaktan içindir; kasada önerilerle başlanır
        if (!yazdi.current) return;
        ekle({ kim: 'asistan', metin: olay.metin });
        bostaKur();
      } else if (olay.tur === 'arac') {
        if (!kusak.current.gecerli(benim)) return;
        bostaKur();
        // Sırayla: bir ödeme bitmeden ikinci araç başlamaz (onay penceresi de tek); satış, ekleme ya da ödeme sürerken
        // gelen ikincisi hemen "bekleyen işlem var" döner. Görüşme bu arada biterse sonuç düşer, kart yalnız oturum kapanınca
        void aracCagrisi({ kuyruk: kuyruk.current, kusak: kusak.current, benim, oturum: { kusak: oturum.current, benim: oturum.current.simdi() } }, olay, () => aracCalistir(ortamRef.current, olay.ad, olay.parametreler), {
          calisiyor: (fark) => {
            useKasaAsistani.setState((x) => ({ calisiyor: Math.max(0, x.calisiyor + fark) }));
            if (fark < 0 && ws.current === s) bostaKur();
          },
          kart: (kart) => ekle({ kim: 'kart', kart }),
          gonder: (cagriId, ajana) => {
            if (ws.current === s && s.readyState === WebSocket.OPEN) s.send(aracSonucuIletisi(cagriId, JSON.stringify(ajana), false));
          },
          hataMetni: errorMessage,
        });
      }
    };
    s.onerror = () => {
      if (ws.current === s) useKasaAsistani.setState({ hata: guncel.current.t('asistan.koptu') });
    };
    s.onclose = (ev) => {
      if (ws.current !== s) return;
      ws.current = null;
      kusak.current.yeni();
      if (bosta.current) clearTimeout(bosta.current);
      // ElevenLabs görüşmeyi kabul etmeden kapattı: geçersiz kılma reddiyse kurulum betiği bu sürümle çalıştırılmadı
      // (docs/ASISTAN-SES.md "Kasa içi asistan"), başka nedense (kota, hizmet hatası) yeniden denenir. Hiç açılmadıysa ağ
      const neden = kapanisNedeni({ acildi, basladi, reddedildi, neden: ev.reason });
      useKasaAsistani.setState({ durum: 'kapali', calisiyor: 0, ...(neden ? { hata: guncel.current.t(neden) } : {}) });
      ekle({ kim: 'sistem', metin: guncel.current.t('asistan.bitti') });
    };
  };

  // Pencere açılınca görüşme yoksa kendiliğinden bağlanır
  useEffect(() => {
    if (acik && acikMi && useKasaAsistani.getState().durum === 'kapali' && !useKasaAsistani.getState().hata) void baslat();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [acik, acikMi]);

  const yolla = (metin: string) => {
    const m = metin.trim().slice(0, KULLANICI_EN_COK);
    if (!m || !ws.current || ws.current.readyState !== WebSocket.OPEN) return false;
    ws.current.send(kullaniciIletisi(m));
    yazdi.current = true;
    ekle({ kim: 'ben', metin: m });
    bostaKur();
    return true;
  };

  if (!acikMi) return null;
  return <AsistanPenceresi yolla={yolla} baslat={() => void baslat()} bitir={() => bitir()} />;
}

function AsistanPenceresi({ yolla, baslat, bitir }: { yolla: (m: string) => boolean; baslat: () => void; bitir: () => void }) {
  const t = useMagazaT();
  const navigate = useNavigate();
  const { acik, durum, satirlar, hata, calisiyor, kapat } = useKasaAsistani();
  const [metin, setMetin] = useState('');
  const liste = useRef<HTMLOListElement | null>(null);
  const alan = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    liste.current?.lastElementChild?.scrollIntoView({ block: 'nearest' });
  }, [satirlar.length, calisiyor]);
  useEffect(() => {
    if (acik && durum === 'acik') requestAnimationFrame(() => alan.current?.focus({ preventScroll: true }));
  }, [acik, durum]);

  const gonder = (e: FormEvent) => {
    e.preventDefault();
    if (yolla(metin)) setMetin('');
  };
  const oneriler = [t('asistan.oneri.satis'), t('asistan.oneri.acik'), t('asistan.oneri.ciro')];

  return (
    <Modal
      open={acik}
      onClose={kapat}
      title={t('asistan.baslik')}
      subtitle={durum === 'baglaniyor' ? t('asistan.baglaniyor') : t('asistan.altBaslik')}
      size="md"
      footer={
        durum === 'acik' ? (
          <form onSubmit={gonder} className="flex w-full gap-2">
            <label htmlFor="kasa-asistan-metin" className="sr-only">
              {t('asistan.yaz')}
            </label>
            <input
              id="kasa-asistan-metin"
              ref={alan}
              value={metin}
              maxLength={KULLANICI_EN_COK}
              onChange={(e) => setMetin(e.target.value)}
              placeholder={t('asistan.ornek')}
              autoComplete="off"
              enterKeyHint="send"
              className="min-h-11 min-w-0 flex-1 rounded-xl border border-line-strong bg-surface px-3.5 text-base text-ink placeholder:text-muted focus:border-[var(--band-accent)] focus:outline-none md:text-sm"
            />
            <Button type="submit" variant="primary" icon={<Send className="size-4" />} disabled={!metin.trim()}>
              {t('asistan.gonder')}
            </Button>
          </form>
        ) : (
          <div className="flex w-full justify-end">
            <Button variant="primary" icon={<Bot className="size-4" />} loading={durum === 'baglaniyor'} onClick={baslat}>
              {t('asistan.yeniden')}
            </Button>
          </div>
        )
      }
    >
      <div className="flex min-h-[18rem] flex-col gap-3 p-4">
        {hata && (
          <Notice tone="danger" role="alert">
            {hata}
          </Notice>
        )}
        <ol ref={liste} aria-label={t('asistan.gorusme')} aria-live="polite" className="flex flex-1 flex-col gap-2">
          {satirlar.map((s) =>
            s.kim === 'kart' ? (
              <li key={s.id}>
                <SonucKartiGorunumu
                  kart={s.kart}
                  ac={(yol) => {
                    navigate(yol);
                    kapat();
                  }}
                />
              </li>
            ) : (
              <li key={s.id} className={cn('text-pretty text-sm', s.kim === 'ben' ? 'text-right text-ink' : s.kim === 'asistan' ? 'text-ink-2' : 'text-center text-xs text-muted')}>
                <span className="sr-only">{s.kim === 'ben' ? `${t('asistan.siz')}: ` : s.kim === 'asistan' ? `${t('asistan.asistan')}: ` : ''}</span>
                <span className={cn('inline-block max-w-[85%] whitespace-pre-wrap rounded-2xl px-3 py-2 text-left', s.kim === 'ben' ? 'bg-[var(--admin-primary-soft)] text-ink' : s.kim === 'asistan' ? 'bg-[var(--k-well)]' : '')}>{s.metin}</span>
              </li>
            ),
          )}
          {calisiyor > 0 && (
            <li role="status" className="text-sm text-muted">
              {t('asistan.calisiyor')}
            </li>
          )}
        </ol>
        {durum === 'acik' && satirlar.every((s) => s.kim === 'sistem') && (
          <div>
            <p className="mb-2 text-xs font-medium text-muted">{t('asistan.oneriler')}</p>
            <div className="flex flex-wrap gap-2">
              {oneriler.map((o) => (
                <Button key={o} size="sm" variant="secondary" onClick={() => yolla(o)}>
                  {o}
                </Button>
              ))}
            </div>
          </div>
        )}
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-line pt-3">
          <p className="min-w-0 flex-1 text-xs text-muted">{t('asistan.not')}</p>
          {durum !== 'kapali' && (
            <Button size="sm" variant="ghost" onClick={bitir}>
              {t('asistan.bitir')}
            </Button>
          )}
        </div>
      </div>
    </Modal>
  );
}

function SonucKartiGorunumu({ kart, ac }: { kart: SonucKarti; ac: (yol: string) => void }) {
  const t = useMagazaT();
  const { baslik, satirlar } = kartMetinleri(kart, t);
  return (
    <div className="rounded-[var(--r-tile)] border border-line bg-surface px-3 py-2.5">
      <div className="flex flex-wrap items-center gap-2">
        <Badge tone={kart.ton === 'ok' ? 'success' : kart.ton === 'bekliyor' ? 'blue' : 'warning'}>{kart.ton === 'ok' ? t('asistan.kart.ok') : kart.ton === 'bekliyor' ? t('asistan.kart.bekliyor') : t('asistan.kart.uyari')}</Badge>
        <span className="min-w-0 flex-1 text-sm font-semibold text-ink">{baslik}</span>
      </div>
      {satirlar.length > 0 && (
        <ul className="mt-1.5 space-y-0.5 text-sm text-ink-2">
          {satirlar.map((x, i) => (
            <li key={i}>{x}</li>
          ))}
        </ul>
      )}
      {kart.ac && (
        <div className="mt-2">
          <Button size="sm" variant="secondary" onClick={() => ac(kart.ac!.yol)}>
            {kart.ac.tur === 'odeme' ? t('asistan.odemeEkrani') : t('asistan.adisyonuAc')}
          </Button>
        </div>
      )}
    </div>
  );
}
