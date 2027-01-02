import { useQueryClient } from '@tanstack/react-query';
import { Bot, Mic, Send, Sparkles, Undo2 } from 'lucide-react';
import { type FormEvent, type KeyboardEvent as ReactKeyboardEvent, useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router';
import { create } from 'zustand';
import { aracSonucuIletisi, elevenLabsAdresiMi, gelenOlay, KULLANICI_EN_COK, kullaniciIletisi, pongIletisi } from '@shared/asistan-istemci';
import type { DilAnahtari } from '@shared/dil';
import { KASA_ASISTAN_OTURUM_YOLU, KASA_BOSTA_MS, type KasaKanali, kasaBaslangicIletisi, type KasaAsistanOturumu } from '@shared/kasa-asistan';
import { ekAcik } from '@shared/profil-ekranlari';
import type { BootstrapDTO } from '@shared/types';
import { deviceCopyHere, printAfterPayment } from '@/lib/after-payment';
import { ApiError, errorMessage, get, post } from '@/lib/api';
import { useApproval, withApproval } from '@/lib/approvalStore';
import { asistanSorusu } from '@/lib/asistan-sorusu';
import { useCan } from '@/lib/auth';
import { useBoot } from '@/lib/boot';
import { useCart } from '@/lib/cart';
import { cn } from '@/lib/cn';
import { useDilDegeri } from '@/lib/dil';
import { useMagazaT } from '@/lib/magaza-dili';
import { mikrofonIzniAl, sesOrtami } from '@/lib/mikrofon';
import { type AsistanOrtami, aracCagrisi, aracCalistir, aracKuyrugu, GERI_AL_MS, gecersizKilmaReddi, geriAlCalistir, gorusmeKusagi, KART_DUGMELERI, kapanisNedeni, kartMetinleri, oturumaBagla, oturumuAl, type SonucKarti, sepetteBekleyen, soketiKapat } from '@/lib/kasa-asistan';
import { basisKarari, mikrofonuTut, type SesBitisi, type SesGorunumu, SesHatasi, type SesIstemcisi, sesEngeli, sesIstemcisi, sesPaketi } from '@/lib/kasa-asistan-ses';
import { REMOTE } from '@/lib/remote';
import { newRequestId } from '@/lib/requestId';
import { onSessionEnd } from '@/lib/sessionEnd';
import { AsistanSorusu } from './AsistanSorusu';
import { Button, IconButton } from './ui/Button';
import { Badge, Notice } from './ui/misc';
import { Modal } from './ui/Modal';

/**
 * Kasa içi asistan (KEL-4; docs/ASISTAN-SES.md "Kasa içi asistan"): kasada yazılı sohbet ve bas konuş. Kasa sunucusu imzalı
 * adresi AsilPOS Uzaktan'dan alır. Yazılı görüşmede tarayıcı ElevenLabs'e doğrudan WebSocket'le yalnız metin bağlanır (paket
 * yok, mikrofon yok); sesli görüşme mikrofon düğmesi ya da F8 ile açılır (src/lib/kasa-asistan-ses.ts). Satış ve ödemeyi
 * pencerenin altındaki soru iki kez onaylatır (AsistanSorusu.tsx), ajan onaylayamaz.
 * Ajanın araçları burada, kasanın uçlarıyla çalışır (src/lib/kasa-asistan.ts): "1 latte kredi kartı" tezgâh satışını açar,
 * ödemeyi ödeme penceresinin yolundan alır. Araçlar sırayla çalışır (iki ödeme aynı anda gitmez); satış, ekleme ya da
 * ödeme onay beklerken gelen ikincisi yapılmaz (`aracKuyrugu`).
 *
 * Yazılı görüşme pencere kapanınca sürer (sonraki satışta yeniden bağlanılmaz, günlük sınır boşa gitmez); 5 dakika boşta kalınca,
 * "Görüşmeyi bitir"le ya da oturum kapanınca (kilit, çıkış) biter. Ayar kapalıyken (Yönetim › Ayarlar) ve sipariş alma
 * yetkisi yokken düğme de kısayollar (Ctrl J, F8) da yoktur; AsilPOS Uzaktan'da hiç yoktur.
 */

const SATIR_EN_COK = 80;

type Durum = 'kapali' | 'baglaniyor' | 'acik';
type Satir = { id: number; kim: 'ben' | 'asistan' | 'sistem'; metin: string } | { id: number; kim: 'kart'; kart: SonucKarti; /** Kartın düştüğü an ("Geri al" süresi) */ an: number };
type YeniSatir = Satir extends infer S ? (S extends Satir ? Omit<S, 'id'> : never) : never;

interface AsistanDeposu {
  acik: boolean;
  durum: Durum;
  satirlar: Satir[];
  hata: string | null;
  calisiyor: number;
  /** Açık görüşme sesli mi; sesin aşaması (yazılı görüşme sürerken de bağlanabilir); mikrofon açık mı; ajan konuşuyor mu */
  sesli: boolean;
  ses: SesGorunumu['asama'];
  dinliyor: boolean;
  konusuyor: boolean;
  ac: () => void;
}

export const useKasaAsistani = create<AsistanDeposu>((set) => ({
  acik: false,
  durum: 'kapali',
  satirlar: [],
  hata: null,
  calisiyor: 0,
  sesli: false,
  ses: 'kapali',
  dinliyor: false,
  konusuyor: false,
  ac: () => set({ acik: true }),
}));

let sayac = 0;
const ekle = (s: YeniSatir) => useKasaAsistani.setState((x) => ({ satirlar: [...x.satirlar.slice(-SATIR_EN_COK), { ...s, id: ++sayac } as Satir] }));

/** Sesli görüşmenin kendiliğinden bitişi → ekrandaki satır */
const SES_BITISI: Record<SesBitisi, DilAnahtari> = { sessizlik: 'asistan.ses.sessizlik', sure: 'asistan.ses.sure', koptu: 'asistan.koptu', bitti: 'asistan.bitti' };

/** Asistan bu kasada ve bu kişiye açık mı: ayar açık, sipariş alma yetkisi var, Uzaktan değil */
export function useAsistanAcik(): boolean {
  const boot = useBoot();
  const can = useCan();
  return !REMOTE && !!boot.settings.asistan && can('siparis.al');
}

/** Bu cihazda ve bu ayarla ses açılamıyorsa nedeni (düğme yerine yazılır, F8 çalışmaz) */
function useSesNedeni(): DilAnahtari | null {
  return sesEngeli(sesOrtami(useBoot().settings.autoLockMinutes));
}

/** Rayın dibinde (tablet ve bilgisayar) ya da telefonun üst şeridinde asistan düğmesi; asistan kapalıyken hiçbir şey */
export function AsistanDugmesi({ yer, className }: { yer: 'ray' | 'telefon'; className?: string }) {
  const t = useMagazaT();
  const acik = useAsistanAcik();
  const ac = useKasaAsistani((s) => s.ac);
  const durum = useKasaAsistani((s) => s.durum);
  const sesNedeni = useSesNedeni();
  if (!acik) return null;
  if (yer === 'telefon') {
    return (
      <IconButton label={t('asistan.baslik')} size="lg" onClick={ac} className={className}>
        <Sparkles className="size-5" />
      </IconButton>
    );
  }
  return (
    <button type="button" onClick={ac} title={t(sesNedeni ? 'asistan.acIpucuSessiz' : 'asistan.acIpucu')} aria-label={t('asistan.baslik')} className="lp-rail-item">
      <span aria-hidden="true" className="lp-rail-icon relative">
        <Sparkles />
        {durum === 'acik' && <span className="absolute -right-0.5 -top-0.5 size-2 rounded-full bg-[var(--band-accent)]" />}
      </span>
      <span className="lp-rail-label">{t('asistan.ac')}</span>
    </button>
  );
}

/**
 * Kabuğa bir kez konur: kısayollar (Ctrl J, F8), görüşme ve pencere. Yazılı görüşme pencere kapansa da sürer; kişi pencereyi
 * kapatınca sesli görüşme ve açık soru kapanır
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
  /** Kişi bu görüşmede yazdı mı: ajanın kendiliğinden ilk iletisi (karşılama) kasada gösterilmez */
  const yazdi = useRef(false);
  const boot = useBoot();
  const can = useCan();
  const qc = useQueryClient();
  const navigate = useNavigate();
  const t = useMagazaT();
  const dil = useDilDegeri();
  const guncel = useRef({ boot, can, navigate, t, dil });
  guncel.current = { boot, can, navigate, t, dil };

  const ses = useRef<SesIstemcisi | null>(null);
  /** Yazılı görüşme açık ya da bağlanıyor: ses hazırlanırken ekranda o kalır */
  const yazili = useRef(false);

  /** Yazılı görüşmenin bağlantısını bırakır; açık mıydı */
  const yaziyiBirak = (): boolean => {
    kusak.current.yeni();
    yazili.current = false;
    if (bosta.current) clearTimeout(bosta.current);
    bosta.current = null;
    const s = ws.current;
    ws.current = null;
    if (!s) return false;
    s.onclose = null;
    s.close();
    return true;
  };
  const bitir = () => {
    const sesAcikti = ses.current?.gorunum().asama === 'acik';
    ses.current?.kapat();
    if (yaziyiBirak() || sesAcikti) ekle({ kim: 'sistem', metin: guncel.current.t('asistan.bitti') });
    useKasaAsistani.setState({ durum: 'kapali', calisiyor: 0 });
  };
  /** Kişi görüşmeyi bitirdi: açık soru vazgeçilmiş sayılır */
  const gorusmeyiBitir = () => {
    asistanSorusu.vazgec();
    bitir();
  };
  /** Kişi pencereyi kapattı: görünmeyen soruyla iş yapılmaz, mikrofon açık kalmaz */
  const pencereyiKapat = () => {
    asistanSorusu.vazgec();
    if (useKasaAsistani.getState().sesli) bitir();
    else ses.current?.kapat();
    useKasaAsistani.setState({ acik: false });
  };
  const bostaKur = () => {
    if (bosta.current) clearTimeout(bosta.current);
    // Bu görüşmenin bir aracı çalışırken ya da sırada beklerken (onay penceresi, yetkili PIN'i, okuma araçları dahil)
    // görüşme boşta sayılmaz: sonuç ajana gitmeden görüşme bitmesin. Süre yeniden kurulur; araç bitince baştan başlar
    bosta.current = setTimeout(() => (useKasaAsistani.getState().calisiyor > 0 ? bostaKur() : bitir()), KASA_BOSTA_MS.yazili);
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
        if (useKasaAsistani.getState().acik) pencereyiKapat();
        else useKasaAsistani.setState({ acik: true });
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
    sor: (soru) => asistanSorusu.para(soru, false),
    geriSayim: asistanSorusu.geriSayim,
    teyit: asistanSorusu.teyit,
    koruma: asistanSorusu.koruma,
    bekleyenKalem: (orderId) => sepetteBekleyen(useCart.getState(), orderId),
    isSirada: () => kuyruk.current.bekleyen() > 0,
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
  /** Aracı başlatan kişiye bağlı ortam: onay beklerken kişi değişirse kalan istekler gitmez. `kanal` denetim kaydına düşer */
  const bagliOrtam = (kanal?: KasaKanali): AsistanOrtami => {
    const kisi = oturum.current.simdi();
    return oturumaBagla({ ...ortamRef.current, ...(kanal ? { post: (yol, govde) => post(yol, govde, { asistan: kanal }) } : {}) }, () => oturum.current.gecerli(kisi));
  };
  const calisiyor = (fark: 1 | -1) => useKasaAsistani.setState((x) => ({ calisiyor: Math.max(0, x.calisiyor + fark) }));

  /** Yazılı görüşmenin işi ya da sorusu sürüyor: ses onun yerine geçmez */
  const mesgul = () => useKasaAsistani.getState().calisiyor > 0 || asistanSorusu.acikMi();

  ses.current ??= sesIstemcisi({
    mikrofon: mikrofonIzniAl,
    tut: () => mikrofonuTut(navigator.mediaDevices),
    devral: () => {
      if (yazili.current && mesgul()) return false;
      yaziyiBirak();
      return true;
    },
    yukle: sesPaketi,
    oturum: async () => {
      const o = await post<KasaAsistanOturumu>(KASA_ASISTAN_OTURUM_YOLU, { kanal: 'sesli' satisfies KasaKanali });
      if (!elevenLabsAdresiMi(o.signedUrl)) throw new SesHatasi('asistan.adresHatasi');
      return o;
    },
    sorular: asistanSorusu,
    kuyruk: kuyruk.current,
    kusak: kusak.current,
    oturumKusagi: oturum.current,
    ortam: () => bagliOrtam('sesli'),
    dil: () => guncel.current.dil,
    hataMetni: errorMessage,
    cikis: {
      gorunum: (g) => useKasaAsistani.setState({ ses: g.asama, dinliyor: g.dinliyor, konusuyor: g.konusuyor, ...(yazili.current ? {} : { durum: g.asama, sesli: g.asama !== 'kapali' }) }),
      satir: (kim, metin) => ekle({ kim, metin }),
      kart: (kart) => ekle({ kim: 'kart', kart, an: Date.now() }),
      calisiyor,
      bitti: (neden) => {
        useKasaAsistani.setState({ calisiyor: 0, ...(neden === 'koptu' ? { hata: guncel.current.t('asistan.koptu') } : {}) });
        ekle({ kim: 'sistem', metin: guncel.current.t(SES_BITISI[neden]) });
      },
      // ElevenLabs görüşmeyi nedeniyle kapattıysa (kota, ayar) ağ sorunu denmez
      hata: (e) =>
        useKasaAsistani.setState({
          hata: e instanceof ApiError ? errorMessage(e) : guncel.current.t(e instanceof SesHatasi ? e.anahtar : (e as { closeReason?: string } | null)?.closeReason ? 'asistan.baslamadi' : 'asistan.ses.acilamadi'),
        }),
    },
  });
  const sesNedeni = useSesNedeni();
  const bas = () => {
    const karar = basisKarari({ pin: !!useApproval.getState().pending, yazili: yazili.current, mesgul: mesgul() });
    if (karar === 'yok') return;
    if (karar === 'bas') {
      useKasaAsistani.setState({ hata: null });
      ses.current!.bas();
    }
    useKasaAsistani.setState({ acik: true });
  };
  const birak = () => ses.current!.birak();
  const basRef = useRef(bas);
  basRef.current = bas;
  // F8 (kasa bilgisayarı): basılıyken dinler, pencereyi de açar
  useEffect(() => {
    if (!acikMi || sesNedeni) return;
    const f8 = (e: KeyboardEvent) => e.key === 'F8' && !e.ctrlKey && !e.metaKey && !e.altKey && !e.shiftKey;
    const indi = (e: KeyboardEvent) => {
      if (!f8(e)) return;
      e.preventDefault();
      if (!e.repeat) basRef.current();
    };
    const kalkti = (e: KeyboardEvent) => e.key === 'F8' && birak();
    window.addEventListener('keydown', indi);
    window.addEventListener('keyup', kalkti);
    return () => {
      window.removeEventListener('keydown', indi);
      window.removeEventListener('keyup', kalkti);
    };
  }, [acikMi, sesNedeni]);
  // Başka programa ya da sekmeye geçilince mikrofon susar: dokunarak açılmış dinleme de
  useEffect(() => {
    const gitti = () => ses.current!.odakGitti();
    const gizlendi = () => document.hidden && gitti();
    window.addEventListener('blur', gitti);
    document.addEventListener('visibilitychange', gizlendi);
    return () => {
      window.removeEventListener('blur', gitti);
      document.removeEventListener('visibilitychange', gizlendi);
    };
  }, []);
  // Otomatik kilit ayarı değişip ses kapandıysa sesli görüşme biter
  useEffect(() => {
    if (!sesNedeni) return;
    if (useKasaAsistani.getState().sesli) bitir();
    else ses.current!.kapat();
  }, [sesNedeni]);
  // Yetkili PIN'i girilirken mikrofon kapalı: PIN sesten alınmaz
  useEffect(() => {
    ses.current!.engelle(!!useApproval.getState().pending);
    return useApproval.subscribe((s) => ses.current!.engelle(!!s.pending));
  }, []);
  // Soru gelince pencere açılır: onaylar orada
  useEffect(() => asistanSorusu.depo.subscribe((s, o) => void (s.acik && !o.acik && useKasaAsistani.setState({ acik: true }))), []);

  const baslat = async () => {
    if (useKasaAsistani.getState().durum !== 'kapali') return;
    const benim = kusak.current.yeni();
    yazili.current = true;
    useKasaAsistani.setState({ durum: 'baglaniyor', hata: null });
    // Bağlanırken görüşme bitirildiyse (düğme, kilit, çıkış) ya da yenisi başladıysa bu adresle soket açılmaz
    const a = await oturumuAl(kusak.current, benim, () => post<KasaAsistanOturumu>(KASA_ASISTAN_OTURUM_YOLU));
    if (a === 'eski') return;
    if ('hata' in a) {
      yazili.current = false;
      useKasaAsistani.setState({ durum: 'kapali', hata: errorMessage(a.hata) });
      return;
    }
    const o = a.oturum;
    if (!elevenLabsAdresiMi(o.signedUrl)) {
      yazili.current = false;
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
      // İstem ajanda; buradan yalnız "yalnız metin" ve değişkenler gider (yanıt dili kişinin dili, görüşme başındaki)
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
        // Kasada karşılama cümlesi yok (ajanda da boş): önerilerle başlanır
        if (!yazdi.current) return;
        ekle({ kim: 'asistan', metin: olay.metin });
        bostaKur();
      } else if (olay.tur === 'arac') {
        if (!kusak.current.gecerli(benim)) return;
        bostaKur();
        // Sırayla: bir ödeme bitmeden ikinci araç başlamaz (onay penceresi de tek); satış, ekleme ya da ödeme sürerken
        // gelen ikincisi hemen "bekleyen işlem var" döner. Görüşme bu arada biterse sonuç düşer, kart yalnız oturum kapanınca
        void aracCagrisi({ kuyruk: kuyruk.current, kusak: kusak.current, benim, oturum: { kusak: oturum.current, benim: oturum.current.simdi() } }, olay, () => aracCalistir(bagliOrtam('yazili'), olay.ad, olay.parametreler), {
          calisiyor: (fark) => {
            calisiyor(fark);
            if (fark < 0 && ws.current === s) bostaKur();
          },
          kart: (kart) => ekle({ kim: 'kart', kart, an: Date.now() }),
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
      yazili.current = false;
      kusak.current.yeni();
      if (bosta.current) clearTimeout(bosta.current);
      // ElevenLabs görüşmeyi kabul etmeden kapattı: geçersiz kılma reddiyse ajan bu sürümün ayarlarıyla kurulmamış
      // (docs/ASISTAN-SES.md "Kasa asistanının ajanı"), başka nedense (kota, hizmet hatası) yeniden denenir. Hiç açılmadıysa ağ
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
    if (m && ses.current!.yaz(m)) {
      ekle({ kim: 'ben', metin: m });
      return true;
    }
    if (!m || !ws.current || ws.current.readyState !== WebSocket.OPEN) return false;
    asistanSorusu.yazdi(m);
    ws.current.send(kullaniciIletisi(m));
    yazdi.current = true;
    ekle({ kim: 'ben', metin: m });
    bostaKur();
    return true;
  };

  /** Kartın "Geri al"ı: düğme hemen kalkar, sonucu yeni kart olur */
  const geriAl = async (satir: Extract<Satir, { kim: 'kart' }>) => {
    const g = satir.kart.geriAl;
    if (!g) return;
    useKasaAsistani.setState((x) => ({ satirlar: x.satirlar.map((s) => (s.id === satir.id && s.kim === 'kart' ? { ...s, kart: { ...s.kart, geriAl: undefined } } : s)) }));
    const kisi = oturum.current.simdi();
    const kart = await geriAlCalistir(bagliOrtam(), g);
    if (oturum.current.gecerli(kisi)) ekle({ kim: 'kart', kart, an: Date.now() });
  };

  if (!acikMi) return null;
  return <AsistanPenceresi yolla={yolla} baslat={() => void baslat()} bitir={gorusmeyiBitir} kapat={pencereyiKapat} geriAl={(s) => void geriAl(s)} sesNedeni={sesNedeni} bas={bas} birak={birak} />;
}

interface PencereProps {
  yolla: (m: string) => boolean;
  baslat: () => void;
  bitir: () => void;
  kapat: () => void;
  geriAl: (s: Extract<Satir, { kim: 'kart' }>) => void;
  sesNedeni: DilAnahtari | null;
  bas: () => void;
  birak: () => void;
}

/** Alçak ekranda (yatay telefon) soru: mikrofon düğmesi sorunun yanında, sığmayan soru kendi içinde kayar */
const ALCAK_SORU = '[@media(max-height:34rem)]:max-h-[calc(100dvh-7rem)] [@media(max-height:34rem)]:flex-row [@media(max-height:34rem)]:items-end [@media(max-height:34rem)]:overflow-y-auto [@media(max-height:34rem)]:[&>*]:min-w-0 [@media(max-height:34rem)]:[&>*]:flex-1';

function AsistanPenceresi({ yolla, baslat, bitir, kapat, geriAl, sesNedeni, bas, birak }: PencereProps) {
  const t = useMagazaT();
  const boot = useBoot();
  const navigate = useNavigate();
  const { acik, durum, satirlar, hata, calisiyor, sesli } = useKasaAsistani();
  const soruVar = asistanSorusu.depo((s) => s.acik != null);
  const [metin, setMetin] = useState('');
  const liste = useRef<HTMLOListElement | null>(null);
  const alan = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    liste.current?.lastElementChild?.scrollIntoView({ block: 'nearest' });
  }, [satirlar.length, calisiyor, soruVar]);
  // Soru açıkken yazı alanı yoktur: satıştan ve eklemeden sonra odak ona döner, sıradaki ileti fareye dokunmadan yazılır
  useEffect(() => {
    if (acik && durum === 'acik' && !sesli && !soruVar) requestAnimationFrame(() => alan.current?.focus({ preventScroll: true }));
  }, [acik, durum, sesli, soruVar]);

  const gonder = (e: FormEvent) => {
    e.preventDefault();
    if (yolla(metin)) setMetin('');
  };
  const oneriler = [t('asistan.oneri.satis'), t(ekAcik('magazaStok', boot.profil) ? 'asistan.oneri.stok' : 'asistan.oneri.acik'), t('asistan.oneri.ciro')];

  return (
    <Modal
      open={acik}
      onClose={kapat}
      title={t('asistan.baslik')}
      subtitle={durum === 'baglaniyor' ? t('asistan.baglaniyor') : t('asistan.altBaslik')}
      size="md"
      footer={
        <div className={cn('flex w-full flex-col gap-3', soruVar && ALCAK_SORU)}>
          <AsistanSorusu />
          {!sesNedeni && (sesli || !soruVar) && <MikrofonDugmesi bas={bas} birak={birak} />}
          {soruVar ? null : durum === 'acik' ? (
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
          )}
        </div>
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
                  an={s.an}
                  geriAl={() => geriAl(s)}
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
          {calisiyor > 0 && !soruVar && (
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
        {/* Soru açıkken küçük ekranda yer onundur */}
        <div className={cn('flex flex-wrap items-center justify-between gap-2 border-t border-line pt-3', soruVar && 'hidden')}>
          <div className="min-w-56 flex-1 space-y-1 text-pretty text-xs text-muted">
            <p>{t(sesli ? 'asistan.ses.not' : 'asistan.not')}</p>
            {sesNedeni && <p>{t(sesNedeni)}</p>}
          </div>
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

/**
 * Bas konuş düğmesi: basılı tutulurken dinler, kısa dokunuş açar ve kapatır (src/lib/kasa-asistan-ses.ts). Boşluk ve Enter
 * de basılı tutulur; ekran okuyucunun tıklaması kısa dokunuş sayılır
 */
function MikrofonDugmesi({ bas, birak }: { bas: () => void; birak: () => void }) {
  const t = useMagazaT();
  const { ses, dinliyor, konusuyor } = useKasaAsistani();
  const tus = (e: ReactKeyboardEvent<HTMLButtonElement>, is: () => void) => {
    if (e.key !== ' ' && e.key !== 'Enter') return;
    e.preventDefault();
    if (!e.repeat) is();
  };
  return (
    <Button
      size="xl"
      block
      variant={dinliyor ? 'ink' : 'soft'}
      ring={false}
      icon={<Mic className={cn('size-5', dinliyor && 'motion-safe:animate-pulse')} />}
      title={t('asistan.ses.ipucu')}
      aria-pressed={dinliyor}
      className="touch-none select-none"
      onContextMenu={(e) => e.preventDefault()}
      onPointerDown={(e) => {
        if (e.button !== 0) return;
        e.currentTarget.setPointerCapture(e.pointerId);
        bas();
      }}
      onPointerUp={birak}
      onPointerCancel={birak}
      onKeyDown={(e) => tus(e, bas)}
      onKeyUp={(e) => tus(e, birak)}
      onClick={(e) => {
        if (e.detail !== 0) return;
        bas();
        birak();
      }}
    >
      <span aria-live="polite">{t(dinliyor ? 'asistan.ses.dinliyor' : ses === 'baglaniyor' ? 'asistan.baglaniyor' : konusuyor ? 'asistan.ses.konusuyor' : 'asistan.ses.bas')}</span>
    </Button>
  );
}

const KART_TONU = { ok: 'success', bekliyor: 'blue', uyari: 'warning', bilgi: 'neutral' } as const satisfies Record<SonucKarti['ton'], string>;

/** Kartın "Geri al" süresi sürüyor mu: dolunca düğme kalkar */
function useGeriAlinir(an: number): boolean {
  const [acik, setAcik] = useState(() => Date.now() - an < GERI_AL_MS);
  useEffect(() => {
    const z = setTimeout(() => setAcik(false), Math.max(0, an + GERI_AL_MS - Date.now()));
    return () => clearTimeout(z);
  }, [an]);
  return acik;
}

function SonucKartiGorunumu({ kart, an, ac, geriAl }: { kart: SonucKarti; an: number; ac: (yol: string) => void; geriAl: () => void }) {
  const t = useMagazaT();
  const geriAlinir = useGeriAlinir(an) && !!kart.geriAl;
  const { baslik, satirlar } = kartMetinleri(kart, t);
  return (
    <div className="rounded-[var(--r-tile)] border border-line bg-surface px-3 py-2.5">
      <div className="flex flex-wrap items-center gap-2">
        <Badge tone={KART_TONU[kart.ton]}>{t(`asistan.kart.${kart.ton}`)}</Badge>
        <span className="min-w-0 flex-1 text-sm font-semibold text-ink">{baslik}</span>
      </div>
      {satirlar.length > 0 && (
        <ul className="mt-1.5 space-y-0.5 text-sm text-ink-2">
          {satirlar.map((x, i) => (
            <li key={i}>{x}</li>
          ))}
        </ul>
      )}
      {(kart.ac || geriAlinir) && (
        <div className="mt-2 flex flex-wrap gap-2">
          {kart.ac && (
            <Button size="sm" variant="secondary" onClick={() => ac(kart.ac!.yol)}>
              {t(KART_DUGMELERI[kart.ac.tur])}
            </Button>
          )}
          {geriAlinir && (
            <Button size="sm" variant="ghost" icon={<Undo2 className="size-4" />} onClick={geriAl}>
              {t('asistan.kart.geriAl')}
            </Button>
          )}
        </div>
      )}
    </div>
  );
}
