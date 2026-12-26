import { useQueryClient } from '@tanstack/react-query';
import { Store, X } from 'lucide-react';
import { type FormEvent, useId, useRef, useState } from 'react';
import { type ParaBicimi, paraAyari } from '@shared/money';
import {
  anMetni,
  ayniFiyat,
  bekleyenMetni,
  bekleyenYerineGecerNotu,
  birlikteEtiketi,
  boyluFiyatMetni,
  degisimOrani,
  type Duzenleyici,
  enBuyukDegisim,
  etkilenenSubeler,
  type FiyatIstegi,
  fiyatMetni,
  fiyatOzeti,
  type FiyatYaniti,
  gonderilecekFiyat,
  kalemRef,
  kaynakEtiketi,
  type KontrolMenuPaneli,
  oranMetni,
  type PanelKalem,
  panelKalemiOku,
  type Takipci,
  takipciBilinir,
  tekBoyMu,
  tuzlaMNotu,
  type PanelBekleyen,
} from '@shared/panel-fiyat';
import { Button } from '@/components/ui/Button';
import { confirmDialog } from '@/components/ui/Confirm';
import { Field, Input, Segmented } from '@/components/ui/Field';
import { Modal } from '@/components/ui/Modal';
import { Notice } from '@/components/ui/misc';
import { ApiError } from '@/lib/api';
import { cn } from '@/lib/cn';
import { useDilDegeri } from '@/lib/dil';
import { useUzaktanT } from '@/lib/magaza-dili';
import { fiyatHatasi, kalemNedeni, yarinEtiketi, yazilmisOlabilirDedi, yazimMesaji } from '@/lib/fiyat-metni';
import { fiyatIptal, fiyatYaz, kontrolAnahtari } from '@/lib/kontrol';
import { toast } from '@/lib/toast';
import { FormAlti, FormHatasi, NOT } from './ortak';
import { fiyatGirdisi, panelFiyatGirdisi } from './yardimci';

type Gecerlilik = 'hemen' | 'yarin' | 'baska';

/**
 * Ana şubenin (Tuzla) yazımında panel öteki şubelerin de etkileneceğini söyledi (409 `taban_etkiler`) ve panel iki seçeneği
 * biliyor (`oku`'nun `takipci` alanı, PR-P1): pencere iki seçenek sunar. Alan yoksa (eski panel) bugünkü onay
 */
interface TakipciSecimi {
  subeler: string[];
  mesaj: string;
}

/** Öteki şubeler için gönderilen seçim: yeni panelde `takipci`, eski panelde bugünkü `tabanOnay` (ikisi asla birlikte değil) */
type OtekiSecim = { takipci: Takipci } | { tabanOnay: true };

/** Tarayıcının uuid'i (güvenli adreste); yoksa rastgele baytlardan (aynı biçim) */
function istekKimligi(): string {
  if (typeof crypto.randomUUID === 'function') return crypto.randomUUID();
  const b = crypto.getRandomValues(new Uint8Array(16));
  b[6] = (b[6]! & 0x0f) | 0x40;
  b[8] = (b[8]! & 0x3f) | 0x80;
  const h = [...b].map((x) => x.toString(16).padStart(2, '0')).join('');
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}

/** `datetime-local` (İstanbul saati) → saat dilimli ISO; biçimi tutmazsa null */
export const yerelAndan = (v: string): string | null => (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(v) ? `${v}:00+03:00` : null);
/** ISO → `datetime-local` değeri (İstanbul saati) */
const yerelDeger = (iso: string) => new Date(Date.parse(iso) + 3 * 3_600_000).toISOString().slice(0, 16);

/**
 * Siteden ya da Asil yönetim panelinden gelen ürünün fiyatı (K5-b; tasarım §6). Fiyat panele yazılır (siteye bağlı
 * kalemde laffogato.net'e de), kasa menü işaretiyle, fiyat anında ya da gün açılınca alır; kasa kapalıyken de yazılır.
 * Geçerlilik: Hemen, Yarın 05:00 (gece 05:00'ten önce "Bugün 05:00") ya da başka bir an; ana şubede siteden gelen üründe
 * yalnız Hemen (panel nedenini söyler). Çakışma: panel bu arada değiştiyse güncel fiyat gösterilir, kullanıcı bilerek
 * yeniden yazar; ana şubenin fiyatı başka şubeyi de etkiliyorsa onay istenir. Pencerenin başında hangi şubenin fiyatının
 * değiştiği yazılır.
 *
 * Çakışma koruması (tasarım §9, "son yazan kazanır ama bilerek"): gönderilen `surum` ve "değişen boy" karşılaştırması
 * pencerenin gördüğü kalemden (`gorulen`) gelir, ekranın arka planda yenilenen okumasından değil. Pencere açıkken panelin
 * okuması değişirse (Düzenle'nin yenilemesi, dakikalık okuma) ya da panel 409 `stale` derse görülen kalem yenilenir:
 * kullanıcının dokunmadığı alan yeni değere geçer, dokunduğu kalır, "Panelde bu arada değişti" uyarısı çıkar. İki boylu
 * üründe yalnız değişen boy gönderilir (`gonderilecekFiyat`); kasada Büyük boyu kapalı ürün tek boy sayılır (`tekBoyMu`)
 *
 * Dalga 2: panel Tuzla'nın siteli ürününe de zamanlı fiyatı açtıysa (`zamanli: true`) Tuzla'da da Yarın 05:00 ve Başka an
 * seçilir; yalnız L'nin zamanlı değişiminde satırın M'yi de taşıdığı söylenir. Panelde bekleyen her satırın yanında "İptal
 * et" (panelin okuması `iptal: true` derken): onayla, aynı istek kimliğiyle yeniden denenir; Tuzla'nın satırı Marina'yı da
 * etkiliyorsa panel yalnız sahibe izin verir. `dukkan`: öteki şubenin penceresi (Şubeler yan yana) o kurulumun başlığıyla
 *
 * Tutarlar şubenin para biçimiyle yazılır ve okunur (KP-11/4): `para` verilirse onunla (Şubeler yan yana: sütundaki şubenin
 * parası, seçili şubeninkinden başka olsa da), yoksa ekranın biçimiyle (seçili kasanın profilinden). Fiyat kutusunun ilk
 * değeri o biçimin ondalık ayracıyla; "5,000" şilinli şubede beş bin şilin. Türk lirasında çizim bugünkü gibi
 */
export function FiyatPenceresi({
  urun,
  kalem,
  menu,
  duzenleyici,
  siteBagli,
  kasaAcik,
  hedef,
  panelSube,
  sahip,
  baslangic,
  dukkan,
  para = paraAyari(),
  onYazildi,
  onClose,
}: {
  urun: { ad: string; fiyat: number; fiyatL: number | null };
  kalem: PanelKalem;
  menu: KontrolMenuPaneli;
  duzenleyici: Duzenleyici;
  siteBagli: boolean;
  kasaAcik: boolean;
  hedef: string | undefined;
  panelSube: string | null | undefined;
  /** Oturum sahibin: öteki şubelerde de değiştirmek (birlikte) yalnız onun (bulut da denetler) */
  sahip: boolean;
  /** Geçmiş'in "Önceki fiyata dön"ü: alanlar bu fiyatla açılır (kuruş; tek boyda L null) */
  baslangic?: { m: number; l: number | null } | null;
  /** İstek seçili şube yerine bu kuruluma gider (Şubeler yan yana: öteki şubenin penceresi) */
  dukkan?: string;
  /** Şubenin para biçimi (Şubeler yan yana: sütunun şubesininki); verilmezse ekranın biçimi */
  para?: ParaBicimi;
  /** Hemen yazılan fiyat (satır kasaya geçişi izler) */
  onYazildi?: (r: FiyatYaniti, yeni: { m: number; l: number | null }) => void;
  onClose: () => void;
}) {
  const qc = useQueryClient();
  const formId = useId();
  const t = useUzaktanT();
  const dil = useDilDegeri();
  const sure = t('kontrol.fiyat.panelSuresi');
  const tek = tekBoyMu(urun, kalem);
  /** Pencerenin gördüğü kalem: `surum` ve "hangi boy değişti" bundan; panel bu arada değiştiyse yenilenir (uyarıyla) */
  const [gorulen, setGorulen] = useState(kalem);
  const [degisti, setDegisti] = useState(false);
  const [m, setM] = useState(fiyatGirdisi(baslangic?.m ?? kalem.fiyat.priceMinor, para));
  const [l, setL] = useState(tek ? '' : fiyatGirdisi(baslangic?.l ?? kalem.fiyat.priceMinorL, para));
  /** Ana şubenin yazımında öteki şubeler için seçim (409 `taban_etkiler`'den sonra, panel biliyorsa); varsayılan "yalnız bu şube" */
  const [secim, setSecim] = useState<TakipciSecimi | null>(null);
  const [takipci, setTakipci] = useState<Takipci>('sabitle');
  const [gec, setGec] = useState<Gecerlilik>('hemen');
  const [an, setAn] = useState(() => yerelDeger(menu.yarin0500));
  const [alan, setAlan] = useState<{ alan: 'm' | 'l' | 'an'; metin: string } | null>(null);
  const [hata, setHata] = useState<string | null>(null);
  const [bekle, setBekle] = useState(false);
  /** Gönderim sürerken (taban onayı penceresi dahil) ikinci gönderim yok: aynı istek kimliği panelde 409 `in_progress` olurdu */
  const gonderiliyor = useRef(false);
  /** Aynı gövdenin yeniden denemesi aynı istek kimliğiyle (zaman aşımından sonra panel ikinci satır yazmaz) */
  const son = useRef<{ ozet: string; id: string } | null>(null);
  /**
   * Büyük değişim onayının verildiği yazım (fiyatlar, geçerlilik, paneldeki önceki fiyat): panel 409 `taban_etkiler`
   * deyip öteki şubeler için seçim istediğinde aynı yazım yeniden onaya sorulmaz; fiyat ya da önceki değişirse sorulur
   */
  const onayli = useRef<string | null>(null);

  /** Panelin daha yeni okuması: dokunulmamış alan yeni değere geçer, dokunulan kalır; uyarı çıkar */
  const gorulenYenile = (yeni: PanelKalem) => {
    if (yeni.surum === gorulen.surum) return;
    const eski = gorulen.fiyat;
    setM((x) => (para.parse(x) === eski.priceMinor ? fiyatGirdisi(yeni.fiyat.priceMinor, para) : x));
    if (!tek) setL((x) => (para.parse(x) === eski.priceMinorL ? fiyatGirdisi(yeni.fiyat.priceMinorL, para) : x));
    setGorulen(yeni);
    setDegisti(true);
  };
  // Ekranın okuması pencere açıkken değişti (Düzenle'nin yenilemesi, dakikalık okuma): görülen kalem sessizce değişmez
  const [sonOkuma, setSonOkuma] = useState(kalem.surum);
  if (kalem.surum !== sonOkuma) {
    setSonOkuma(kalem.surum);
    gorulenYenile(kalem);
  }

  /** İptal sürüyor (satırın anı) ve iptalin istek kimliği (aynı satırın yeniden denemesi aynı kimlikle) */
  const [iptalBekle, setIptalBekle] = useState<string | null>(null);
  const iptalKimligi = useRef<{ ozet: string; id: string } | null>(null);

  const k = gorulen;
  const zamanli = k.zamanli === true;
  const now = Date.now();
  const bekleyenler = k.bekleyen.filter((b) => Date.parse(b.effectiveFrom) > now);
  const paneldeFarkli = !ayniFiyat(urun, k.fiyat, tek);

  const gecerlilikMetni = (effectiveFrom: string | null) => (!effectiveFrom ? t('kontrol.fp.hemen') : gec === 'yarin' ? yarinEtiketi(menu, dil) : t('kontrol.fp.itibariyla', { an: anMetni(effectiveFrom, dil) }));

  /** Panel öteki şubeler için iki seçeneği biliyor (PR-P1); "onlarda da değişsin"i ayrıca biliyor mu */
  const ikiSecenek = takipciBilinir(menu);
  const birlikteVar = takipciBilinir(menu, 'birlikte');

  /**
   * Gönderim. `oteki`: öteki şubeler için seçim (yalnız panel 409 `taban_etkiler` dedikten sonra). `onaylandi`: büyük
   * değişimin onayı verildi (aynı gönderimin seçimle tekrarında yeniden sorulmaz)
   */
  const gonder = async (oteki?: OtekiSecim, onaylandi = false): Promise<void> => {
    const girdi = panelFiyatGirdisi({ m, l, tek }, para, t);
    if (!girdi.ok) return setAlan({ alan: girdi.alan, metin: girdi.metin });
    const { m: pm, l: pl } = girdi;
    const effectiveFrom = gec === 'hemen' || !zamanli ? null : gec === 'yarin' ? menu.yarin0500 : yerelAndan(an);
    if (gec === 'baska' && zamanli && (!effectiveFrom || Date.parse(effectiveFrom) < Date.now() - 5 * 60_000)) return setAlan({ alan: 'an', metin: t('kontrol.fp.anSecin') });
    setAlan(null);
    setHata(null);
    // Büyük değişim (±50 % ya da 2 katı): yazım hatası olmasın, kırmızı onay (tasarım §3)
    const d = enBuyukDegisim([degisimOrani(k.fiyat.priceMinor, pm), ...(tek || pl == null ? [] : [degisimOrani(k.fiyat.priceMinorL || null, pl)])]);
    const onayAnahtari = JSON.stringify([pm, pl, effectiveFrom, k.fiyat.priceMinor, k.fiyat.priceMinorL]);
    if (!onaylandi && onayli.current !== onayAnahtari && d.seviye === 'tehlike' && d.oran != null) {
      const ozet = fiyatOzeti({ sube: menu.subeAdi, ad: urun.ad, onceki: k.fiyat, yeni: { m: pm, l: pl }, tek, gecerlilik: gecerlilikMetni(effectiveFrom), para, dil });
      const ok = await confirmDialog({ title: t('kontrol.fp.cokDegisiyor'), body: t('kontrol.fp.cokDegisiyorMetni', { ozet, oran: oranMetni(d.oran, para) }), confirmLabel: t('kontrol.fp.yineDeYaz'), tone: 'danger' });
      if (!ok) return;
      onayli.current = onayAnahtari;
    }
    const govde: Omit<FiyatIstegi, 'requestId'> = {
      item: kalemRef(k),
      set: gonderilecekFiyat({ m: pm, l: pl }, k.fiyat, tek),
      effectiveFrom,
      surum: k.surum,
      ...(oteki ?? {}),
      ad: urun.ad,
      ...(hedef ? { hedef } : {}),
      ...(panelSube ? { sube: panelSube } : {}),
    };
    const ozet = JSON.stringify(govde);
    const requestId = son.current?.ozet === ozet ? son.current.id : istekKimligi();
    son.current = { ozet, id: requestId };
    setBekle(true);
    try {
      const r = await fiyatYaz({ requestId, ...govde }, dukkan);
      void qc.invalidateQueries({ queryKey: [...kontrolAnahtari.hepsi, 'menu'] });
      void qc.invalidateQueries({ queryKey: kontrolAnahtari.durum });
      // Kasa açılış verisini hemen yeniden sorar (değişmediyse 304); satır kasaya geçişi 15 sn'de bir izler
      void qc.invalidateQueries({ queryKey: ['bootstrap'] });
      // Panelin iletisi sabitlenen şubeyi zaten söyler (" · Marina bugünkü fiyatında kaldı"); söylemiyorsa eklenir
      const mesaj = yazimMesaji(r, dil);
      const sabit = r.sabitlenen?.length && !mesaj.includes('bugünkü fiyatında') ? t('kontrol.fp.sabitKaldi', { subeler: r.sabitlenen.map((x) => x.ad).join(', ') }) : '';
      if (r.degisti) toast.ok(`${mesaj}.${sabit} ${effectiveFrom ? t('kontrol.fp.oAnda') : kasaAcik ? t('kontrol.fp.kasayaGecer', { sure }) : t('kontrol.fp.acilincaUygulanir')}`);
      else toast.info(mesaj);
      if (r.degisti && r.hemen) onYazildi?.(r, { m: pm, l: tek ? null : pl });
      onClose();
    } catch (e) {
      // Ana şubede M yazılıp L yazılamadı: panelin iletisi ("M fiyatı yazıldı, L yazılamadı: …") her durumda görünür
      const kismi = e instanceof ApiError && !!e.data.kismi;
      if (kismi) void qc.invalidateQueries({ queryKey: [...kontrolAnahtari.hepsi, 'menu'] });
      if (e instanceof ApiError && e.code === 'stale') {
        const yeni = panelKalemiOku(e.data.item);
        if (yeni) {
          gorulenYenile(yeni);
          setDegisti(true);
          if (kismi) setHata(fiyatHatasi(e, dil));
          void qc.invalidateQueries({ queryKey: [...kontrolAnahtari.hepsi, 'menu'] });
          return;
        }
      }
      if (e instanceof ApiError && e.code === 'taban_etkiler' && !oteki) {
        const subeler = etkilenenSubeler(e.data.subeler).map((x) => x.ad);
        setBekle(false);
        // Panel iki seçeneği biliyor (PR-P1): seçenekler pencerede görünür (varsayılan "yalnız bu şube"), kullanıcı
        // seçip yeniden yazar
        if (ikiSecenek) {
          setTakipci('sabitle');
          setSecim({ subeler, mesaj: fiyatHatasi(e, dil) });
          return;
        }
        // Eski panel: bugünkü onay ("Yine de değiştir" öteki şubelerde de değiştirir); yalnız sahip (bulut da denetler)
        if (!sahip) return setHata(t('kontrol.fp.yalnizSahip', { mesaj: fiyatHatasi(e, dil) }));
        const ok = await confirmDialog({ title: t('kontrol.fp.baskaSube'), body: `${fiyatHatasi(e, dil)}${subeler.length ? ` (${subeler.join(', ')})` : ''}`, confirmLabel: t('kontrol.fp.yineDeDegistir'), tone: 'primary' });
        // `await`: ikinci istek bitmeden bu çağrının `finally`'si düğmeyi açmasın
        if (ok) return await gonder({ tabanOnay: true }, true);
        return;
      }
      // Sabitlemeden sonra bir şey yazılamadı: panelin metni sabitlenen şubeyi zaten söyler; ekran güncel fiyatı yeniden okur
      if (e instanceof ApiError && Array.isArray(e.data.sabitlenen)) void qc.invalidateQueries({ queryKey: [...kontrolAnahtari.hepsi, 'menu'] });
      // Zaman aşımı ya da bağlantı kopması: panel yazmış olabilir; aynı gövdeyle yeniden basmak aynı istek kimliğini kullanır
      const belirsiz = e instanceof ApiError && (e.status === 0 || e.status === 504 || e.code === 'panel_ulasilamadi');
      setHata(belirsiz && !yazilmisOlabilirDedi(e) ? `${fiyatHatasi(e, dil)}. ${t('kontrol.fp.yazilmisOlabilir')}` : fiyatHatasi(e, dil));
    } finally {
      setBekle(false);
    }
  };
  /**
   * Bekleyen satırın iptali (dalga 2): onay sorulur, panel satırı siler (siteli üründe önce sitede); pencere açık kalır,
   * görülen kalem panelin yanıtındaki güncel kalem olur. Panel bu arada değiştiyse güncel kalem gösterilir
   */
  const iptalEt = async (b: PanelBekleyen) => {
    if (bekle || iptalBekle || gonderiliyor.current) return;
    const ne = t('kontrol.fp.iptalNe', { sube: menu.subeAdi, ad: urun.ad, an: anMetni(b.effectiveFrom, dil), fiyat: bekleyenMetni(b, tek, para, dil) });
    const ok = await confirmDialog({
      title: t('kontrol.fp.iptalBaslik'),
      body: `${t('kontrol.fp.iptalMetni', { ne })}${menu.home ? t('kontrol.fp.iptalHome') : ''}`,
      confirmLabel: t('kontrol.fp.iptalEt'),
      cancelLabel: t('ui.vazgec'),
      tone: 'danger',
    });
    if (!ok) return;
    const govde = { item: kalemRef(k), effectiveFrom: b.effectiveFrom, surum: k.surum, ad: urun.ad, ...(hedef ? { hedef } : {}), ...(panelSube ? { sube: panelSube } : {}) };
    const ozet = JSON.stringify(govde);
    const requestId = iptalKimligi.current?.ozet === ozet ? iptalKimligi.current.id : istekKimligi();
    iptalKimligi.current = { ozet, id: requestId };
    setHata(null);
    setIptalBekle(b.effectiveFrom);
    try {
      const r = await fiyatIptal({ requestId, ...govde }, dukkan);
      void qc.invalidateQueries({ queryKey: [...kontrolAnahtari.hepsi, 'menu'] });
      void qc.invalidateQueries({ queryKey: kontrolAnahtari.durum });
      toast.ok(dil === 'tr' ? r.mesaj : t('kontrol.fp.iptalEdildi'));
      if (r.item) {
        // Panelin güncel kalemi: ekranın sonraki okuması aynı özetle gelir, "bu arada değişti" sayılmaz
        setGorulen(r.item);
        setSonOkuma(r.item.surum);
      }
    } catch (e) {
      if (e instanceof ApiError && e.code === 'stale') {
        const yeni = panelKalemiOku(e.data.item);
        if (yeni) gorulenYenile(yeni);
        void qc.invalidateQueries({ queryKey: [...kontrolAnahtari.hepsi, 'menu'] });
      }
      const belirsiz = e instanceof ApiError && (e.status === 0 || e.status === 504 || e.code === 'panel_ulasilamadi');
      setHata(belirsiz ? t('kontrol.fp.iptalOlabilir', { hata: fiyatHatasi(e, dil) }) : fiyatHatasi(e, dil));
    } finally {
      setIptalBekle(null);
    }
  };

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (bekle || gonderiliyor.current) return;
    gonderiliyor.current = true;
    // Öteki şubeler için seçim görünüyorsa seçilenle (yalnız sahip "birlikte" seçebilir; bulut ve panel de denetler)
    void gonder(secim ? { takipci: takipci === 'birlikte' && sahip ? 'birlikte' : 'sabitle' } : undefined).finally(() => {
      gonderiliyor.current = false;
    });
  };

  const secenekler: { value: Gecerlilik; label: string }[] = zamanli
    ? [
        { value: 'hemen', label: t('kontrol.fp.hemen') },
        { value: 'yarin', label: yarinEtiketi(menu, dil) },
        { value: 'baska', label: t('kontrol.fp.baskaAn') },
      ]
    : [{ value: 'hemen', label: t('kontrol.fp.hemen') }];
  const alanin = (a: 'm' | 'l' | 'an') => (alan?.alan === a ? alan.metin : null);
  // Özet satırı ve değişimin büyüklüğü (yazılan değerden, her tuşta)
  const ym = para.parse(m);
  const yl = tek ? null : para.parse(l);
  const yeniVar = ym != null && ym > 0 && (tek || (yl != null && yl > 0));
  const efSecim = gec === 'hemen' || !zamanli ? null : gec === 'yarin' ? menu.yarin0500 : yerelAndan(an);
  const ozetSatiri = yeniVar ? fiyatOzeti({ sube: menu.subeAdi, ad: urun.ad, onceki: k.fiyat, yeni: { m: ym!, l: yl }, tek, gecerlilik: gecerlilikMetni(efSecim), para, dil }) : null;
  const degisim = yeniVar ? enBuyukDegisim([degisimOrani(k.fiyat.priceMinor, ym!), ...(tek || yl == null ? [] : [degisimOrani(k.fiyat.priceMinorL || null, yl)])]) : null;
  const digerleri = secim?.subeler.length ? secim.subeler.join(', ') : t('kontrol.fp.otekiSubeler');
  // Dalga 2: Tuzla'nın zamanlı satırı yalnız L'yi değiştirse de M'yi taşır; Hemen yazılırken bekleyen fiyat anı gelince yerine geçer
  const gidecekFiyat = yeniVar ? gonderilecekFiyat({ m: ym!, l: yl }, k.fiyat, tek) : null;
  const mNotu = gidecekFiyat && efSecim ? tuzlaMNotu({ home: menu.home, siteli: !!k.siteMenuId, hemen: false, set: gidecekFiyat, m: k.fiyat.priceMinor, an: gecerlilikMetni(efSecim) }, para, dil) : null;
  const yerineNotu = !efSecim ? bekleyenYerineGecerNotu(bekleyenler, now, para, dil) : null;
  const iptalVar = menu.iptal === true;
  const radyo = 'mt-0.5 size-5 shrink-0 accent-[var(--admin-ink-fill)]';

  return (
    <Modal open onClose={onClose} title={t('kontrol.fp.baslik')} subtitle={t('kontrol.fp.altBaslik', { ad: urun.ad, sube: menu.subeAdi })} footer={<FormAlti formId={formId} bekle={bekle} etiket={degisti ? t('kontrol.fp.yineDeYaz') : t('kontrol.fp.panelYaz')} onClose={onClose} />}>
      <form id={formId} onSubmit={submit} noValidate className="px-5 py-4 sm:px-6">
        {/* Hangi şubenin fiyatı: iki şubede yanlış şubeye yazılmasın */}
        <p className="flex items-center gap-2 text-sm font-semibold text-ink">
          <Store aria-hidden="true" className="size-4 text-muted" />
          {t('kontrol.fp.subeninFiyati', { sube: menu.subeAdi })}
        </p>
        <p className={cn('mt-0.5', NOT)} title={t('kontrol.fiyat.kaynakIpucu')}>
          {kaynakEtiketi(duzenleyici, siteBagli, dil)}
        </p>
        <dl className="mt-3 grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 gap-y-1 text-[13px]">
          <dt className="text-muted">{t('kontrol.menu.kasadaSimdi')}</dt>
          <dd className="tabular text-ink">{fiyatMetni({ priceMinor: urun.fiyat, priceMinorL: tek ? 0 : urun.fiyatL }, para)}</dd>
          {paneldeFarkli && (
            <>
              <dt className="text-muted">{t('kontrol.fp.paneldeSimdi')}</dt>
              <dd className="tabular text-ink">
                {boyluFiyatMetni(k.fiyat, tek, para)} <span className="text-muted">({kasaAcik ? t('kontrol.fp.kasayaGeciyor') : t('kontrol.fp.kasaAcilinca')})</span>
              </dd>
            </>
          )}
          {bekleyenler.map((b) => (
            <div key={b.effectiveFrom} className="contents">
              <dt className="self-center text-muted">{t('kontrol.fp.paneldeBekleyen')}</dt>
              <dd className="tabular flex flex-wrap items-center gap-x-2 text-ink">
                <span className="min-w-0">
                  {bekleyenMetni(b, tek, para, dil)} <span className="text-muted">{t('kontrol.fp.itibariylaParantez', { an: anMetni(b.effectiveFrom, dil) })}</span>
                </span>
                {iptalVar && (
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    icon={<X className="size-4" />}
                    loading={iptalBekle === b.effectiveFrom}
                    disabled={bekle || (iptalBekle !== null && iptalBekle !== b.effectiveFrom)}
                    onClick={() => void iptalEt(b)}
                    aria-label={t('kontrol.fp.iptalAria', { an: anMetni(b.effectiveFrom, dil) })}
                  >
                    {t('kontrol.fp.iptalEt')}
                  </Button>
                )}
              </dd>
            </div>
          ))}
        </dl>
        <div className="mt-4 grid gap-4 sm:grid-cols-2">
          <Field label={tek ? t('kontrol.fp.fiyat', { simge: para.simge }) : t('kontrol.fp.mFiyati', { simge: para.simge })} required error={alanin('m')}>
            <Input value={m} onChange={(e) => setM(e.target.value)} inputMode="decimal" placeholder="75" />
          </Field>
          {!tek && (
            <Field label={t('kontrol.fp.lFiyati', { simge: para.simge })} required error={alanin('l')}>
              <Input value={l} onChange={(e) => setL(e.target.value)} inputMode="decimal" placeholder="100" />
            </Field>
          )}
        </div>
        <fieldset className="mt-4">
          <legend className="mb-1.5 text-sm font-medium text-ink">{t('kontrol.fp.gecerlilik')}</legend>
          <Segmented<Gecerlilik> label={t('kontrol.fp.gecerlilik')} value={zamanli ? gec : 'hemen'} onChange={setGec} options={secenekler} wrap />
          {!zamanli && <p className={cn('mt-1.5', NOT)}>{typeof k.zamanli === 'string' ? kalemNedeni(k.zamanli, dil) : t('kontrol.fp.hemenGecerli')}</p>}
          {zamanli && gec === 'baska' && (
            <Field label={t('kontrol.fp.an')} error={alanin('an')} className="mt-3">
              <Input type="datetime-local" value={an} onChange={(e) => setAn(e.target.value)} />
            </Field>
          )}
        </fieldset>
        {ozetSatiri && (
          <p className="tabular mt-4 text-pretty text-sm font-medium text-ink" aria-live="polite">
            {ozetSatiri}
          </p>
        )}
        {mNotu && <p className={cn('mt-3', NOT)}>{mNotu}</p>}
        {yerineNotu && <p className={cn('mt-3', NOT)}>{yerineNotu}</p>}
        {degisim && degisim.oran != null && (degisim.seviye === 'uyari' || degisim.seviye === 'tehlike') && (
          <Notice tone={degisim.seviye === 'tehlike' ? 'danger' : 'warn'} className="mt-3">
            {t('kontrol.fp.degisiyor', { oran: oranMetni(degisim.oran, para) })}
            {degisim.seviye === 'tehlike' ? t('kontrol.fp.onayIstenir') : ''}
          </Notice>
        )}
        {secim && (
          <fieldset className="mt-4 rounded-2xl border border-[var(--admin-border)] px-4 py-3" aria-describedby={`${formId}-secim`}>
            <legend className="px-1 text-sm font-semibold text-ink">{t('kontrol.fp.neOlsun', { digerleri })}</legend>
            <p id={`${formId}-secim`} className={NOT}>
              {secim.mesaj}
            </p>
            <div className="mt-2 grid gap-1">
              <label className="flex min-h-11 cursor-pointer items-start gap-3 py-1.5 text-sm text-ink">
                <input type="radio" name={`${formId}-takipci`} className={radyo} checked={takipci === 'sabitle'} onChange={() => setTakipci('sabitle')} />
                <span>
                  {t('kontrol.fp.yalnizBu', { sube: menu.subeAdi, digerleri })}
                </span>
              </label>
              {birlikteVar && (
                <label className={cn('flex min-h-11 items-start gap-3 py-1.5 text-sm', sahip ? 'cursor-pointer text-ink' : 'text-muted')}>
                  <input type="radio" name={`${formId}-takipci`} className={radyo} checked={takipci === 'birlikte'} disabled={!sahip} onChange={() => setTakipci('birlikte')} />
                  <span>
                    {birlikteEtiketi(secim.subeler, dil)}
                    {!sahip && <span className="mt-0.5 block text-xs">{t('kontrol.fp.yalnizSahipSecer')}</span>}
                  </span>
                </label>
              )}
            </div>
          </fieldset>
        )}
        <p className={cn('mt-4', NOT)}>
          {t('kontrol.fp.not', { durum: kasaAcik ? t('kontrol.fp.kasaAcik', { sure }) : t('kontrol.fp.kasaKapali') })}
        </p>
        {degisti && (
          <Notice tone="warn" role="alert" className="mt-4">
            {t('kontrol.fp.degisti', { fiyat: boyluFiyatMetni(k.fiyat, tek, para) })}
          </Notice>
        )}
        <FormHatasi hata={hata} />
      </form>
    </Modal>
  );
}
