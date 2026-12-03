import { useQueryClient } from '@tanstack/react-query';
import { Store } from 'lucide-react';
import { type FormEvent, useId, useRef, useState } from 'react';
import { parseTL } from '@shared/money';
import { anMetni, ayniFiyat, bekleyenMetni, boyluFiyatMetni, type Duzenleyici, etkilenenSubeler, type FiyatIstegi, fiyatMetni, gonderilecekFiyat, kalemRef, KAYNAK_IPUCU, kaynakEtiketi, type KontrolMenuPaneli, type PanelKalem, panelKalemiOku, tekBoyMu } from '@shared/panel-fiyat';
import { confirmDialog } from '@/components/ui/Confirm';
import { Field, Input, Segmented } from '@/components/ui/Field';
import { Modal } from '@/components/ui/Modal';
import { Notice } from '@/components/ui/misc';
import { ApiError, errorMessage } from '@/lib/api';
import { cn } from '@/lib/cn';
import { fiyatYaz, kontrolAnahtari } from '@/lib/kontrol';
import { toast } from '@/lib/toast';
import { FormAlti, FormHatasi, NOT } from './ortak';
import { fiyatGirdisi } from './yardimci';

type Gecerlilik = 'hemen' | 'yarin' | 'baska';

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
  onClose: () => void;
}) {
  const qc = useQueryClient();
  const formId = useId();
  const tek = tekBoyMu(urun, kalem);
  /** Pencerenin gördüğü kalem: `surum` ve "hangi boy değişti" bundan; panel bu arada değiştiyse yenilenir (uyarıyla) */
  const [gorulen, setGorulen] = useState(kalem);
  const [degisti, setDegisti] = useState(false);
  const [m, setM] = useState(fiyatGirdisi(kalem.fiyat.priceMinor));
  const [l, setL] = useState(tek ? '' : fiyatGirdisi(kalem.fiyat.priceMinorL));
  const [gec, setGec] = useState<Gecerlilik>('hemen');
  const [an, setAn] = useState(() => yerelDeger(menu.yarin0500));
  const [alan, setAlan] = useState<{ alan: 'm' | 'l' | 'an'; metin: string } | null>(null);
  const [hata, setHata] = useState<string | null>(null);
  const [bekle, setBekle] = useState(false);
  /** Gönderim sürerken (taban onayı penceresi dahil) ikinci gönderim yok: aynı istek kimliği panelde 409 `in_progress` olurdu */
  const gonderiliyor = useRef(false);
  /** Aynı gövdenin yeniden denemesi aynı istek kimliğiyle (zaman aşımından sonra panel ikinci satır yazmaz) */
  const son = useRef<{ ozet: string; id: string } | null>(null);

  /** Panelin daha yeni okuması: dokunulmamış alan yeni değere geçer, dokunulan kalır; uyarı çıkar */
  const gorulenYenile = (yeni: PanelKalem) => {
    if (yeni.surum === gorulen.surum) return;
    const eski = gorulen.fiyat;
    setM((x) => (parseTL(x) === eski.priceMinor ? fiyatGirdisi(yeni.fiyat.priceMinor) : x));
    if (!tek) setL((x) => (parseTL(x) === eski.priceMinorL ? fiyatGirdisi(yeni.fiyat.priceMinorL) : x));
    setGorulen(yeni);
    setDegisti(true);
  };
  // Ekranın okuması pencere açıkken değişti (Düzenle'nin yenilemesi, dakikalık okuma): görülen kalem sessizce değişmez
  const [sonOkuma, setSonOkuma] = useState(kalem.surum);
  if (kalem.surum !== sonOkuma) {
    setSonOkuma(kalem.surum);
    gorulenYenile(kalem);
  }

  const k = gorulen;
  const zamanli = k.zamanli === true;
  const now = Date.now();
  const bekleyenler = k.bekleyen.filter((b) => Date.parse(b.effectiveFrom) > now);
  const paneldeFarkli = !ayniFiyat(urun, k.fiyat, tek);

  const gonder = async (tabanOnay = false): Promise<void> => {
    const pm = parseTL(m);
    if (pm == null || pm <= 0) return setAlan({ alan: 'm', metin: 'Fiyatı yazın (ör. 75)' });
    const pl = tek ? null : parseTL(l);
    if (!tek && (pl == null || pl <= 0)) return setAlan({ alan: 'l', metin: 'L fiyatını yazın (ör. 100)' });
    const effectiveFrom = gec === 'hemen' || !zamanli ? null : gec === 'yarin' ? menu.yarin0500 : yerelAndan(an);
    if (gec === 'baska' && zamanli && (!effectiveFrom || Date.parse(effectiveFrom) < Date.now() - 5 * 60_000)) return setAlan({ alan: 'an', metin: 'Geçerlilik anını seçin (geçmiş olamaz)' });
    setAlan(null);
    setHata(null);
    const govde: Omit<FiyatIstegi, 'requestId'> = {
      item: kalemRef(k),
      set: gonderilecekFiyat({ m: pm, l: pl }, k.fiyat, tek),
      effectiveFrom,
      surum: k.surum,
      ...(tabanOnay ? { tabanOnay: true } : {}),
      ad: urun.ad,
      ...(hedef ? { hedef } : {}),
      ...(panelSube ? { sube: panelSube } : {}),
    };
    const ozet = JSON.stringify(govde);
    const requestId = son.current?.ozet === ozet ? son.current.id : istekKimligi();
    son.current = { ozet, id: requestId };
    setBekle(true);
    try {
      const r = await fiyatYaz({ requestId, ...govde });
      void qc.invalidateQueries({ queryKey: [...kontrolAnahtari.hepsi, 'menu'] });
      void qc.invalidateQueries({ queryKey: kontrolAnahtari.durum });
      if (r.degisti) toast.ok(`${r.mesaj}. ${effectiveFrom ? 'Kasa o anda alır' : kasaAcik ? 'Kasaya birkaç dakika içinde geçer' : 'Kasa açılınca uygulanır'}`);
      else toast.info(r.mesaj);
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
          if (kismi) setHata(errorMessage(e));
          void qc.invalidateQueries({ queryKey: [...kontrolAnahtari.hepsi, 'menu'] });
          return;
        }
      }
      if (e instanceof ApiError && e.code === 'taban_etkiler' && !tabanOnay) {
        const subeler = etkilenenSubeler(e.data.subeler).map((s) => s.ad);
        setBekle(false);
        const ok = await confirmDialog({ title: 'Başka şubede de değişecek', body: `${e.message}${subeler.length ? ` (${subeler.join(', ')})` : ''}`, confirmLabel: 'Yine de değiştir', tone: 'primary' });
        // `await`: ikinci istek bitmeden bu çağrının `finally`'si düğmeyi açmasın
        if (ok) return await gonder(true);
        return;
      }
      setHata(errorMessage(e));
    } finally {
      setBekle(false);
    }
  };
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (bekle || gonderiliyor.current) return;
    gonderiliyor.current = true;
    void gonder().finally(() => {
      gonderiliyor.current = false;
    });
  };

  const secenekler: { value: Gecerlilik; label: string }[] = zamanli
    ? [
        { value: 'hemen', label: 'Hemen' },
        { value: 'yarin', label: menu.yarin0500Etiket },
        { value: 'baska', label: 'Başka an' },
      ]
    : [{ value: 'hemen', label: 'Hemen' }];
  const alanin = (a: 'm' | 'l' | 'an') => (alan?.alan === a ? alan.metin : null);

  return (
    <Modal open onClose={onClose} title="Fiyatı değiştir" subtitle={`${urun.ad} · ${menu.subeAdi} şubesi`} footer={<FormAlti formId={formId} bekle={bekle} etiket={degisti ? 'Yine de yaz' : 'Panele yaz'} onClose={onClose} />}>
      <form id={formId} onSubmit={submit} noValidate className="px-5 py-4 sm:px-6">
        {/* Hangi şubenin fiyatı: iki şubede yanlış şubeye yazılmasın */}
        <p className="flex items-center gap-2 text-sm font-semibold text-ink">
          <Store aria-hidden="true" className="size-4 text-muted" />
          {menu.subeAdi} şubesinin fiyatı
        </p>
        <p className={cn('mt-0.5', NOT)} title={KAYNAK_IPUCU}>
          {kaynakEtiketi(duzenleyici, siteBagli)}
        </p>
        <dl className="mt-3 grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 gap-y-1 text-[13px]">
          <dt className="text-muted">Kasada şu an</dt>
          <dd className="tabular text-ink">{fiyatMetni({ priceMinor: urun.fiyat, priceMinorL: tek ? 0 : urun.fiyatL })}</dd>
          {paneldeFarkli && (
            <>
              <dt className="text-muted">Panelde şu an</dt>
              <dd className="tabular text-ink">
                {boyluFiyatMetni(k.fiyat, tek)} <span className="text-muted">({kasaAcik ? 'kasaya geçiyor' : 'kasa açılınca uygulanır'})</span>
              </dd>
            </>
          )}
          {bekleyenler.map((b) => (
            <div key={b.effectiveFrom} className="contents">
              <dt className="text-muted">Panelde bekleyen</dt>
              <dd className="tabular text-ink">
                {bekleyenMetni(b, tek)} <span className="text-muted">({anMetni(b.effectiveFrom)} itibarıyla)</span>
              </dd>
            </div>
          ))}
        </dl>
        <div className="mt-4 grid gap-4 sm:grid-cols-2">
          <Field label={tek ? 'Fiyat (₺)' : 'M fiyatı (₺)'} required error={alanin('m')}>
            <Input value={m} onChange={(e) => setM(e.target.value)} inputMode="decimal" placeholder="75" />
          </Field>
          {!tek && (
            <Field label="L fiyatı (₺)" required error={alanin('l')}>
              <Input value={l} onChange={(e) => setL(e.target.value)} inputMode="decimal" placeholder="100" />
            </Field>
          )}
        </div>
        <fieldset className="mt-4">
          <legend className="mb-1.5 text-sm font-medium text-ink">Geçerlilik</legend>
          <Segmented<Gecerlilik> label="Geçerlilik" value={zamanli ? gec : 'hemen'} onChange={setGec} options={secenekler} wrap />
          {!zamanli && <p className={cn('mt-1.5', NOT)}>{typeof k.zamanli === 'string' ? k.zamanli : 'Bu ürünün fiyatı hemen geçerli olur'}</p>}
          {zamanli && gec === 'baska' && (
            <Field label="An (İstanbul saati)" error={alanin('an')} className="mt-3">
              <Input type="datetime-local" value={an} onChange={(e) => setAn(e.target.value)} />
            </Field>
          )}
        </fieldset>
        <p className={cn('mt-4', NOT)}>
          {kasaAcik ? 'Kasa açık: Hemen seçilirse birkaç dakika içinde kasaya geçer, zamanlı fiyat o anda kendiliğinden geçer' : 'Kasa kapalı: fiyat panele şimdi yazılır, kasa açılınca uygulanır'}. Açık adisyondaki ürün eklendiği fiyatla kalır
        </p>
        {degisti && (
          <Notice tone="warn" role="alert" className="mt-4">
            Panelde bu arada değişti: şu an {boyluFiyatMetni(k.fiyat, tek)}. Dokunmadığınız alan bu fiyata geçti; yine de yazarsanız yazdığınız fiyat geçerli olur
          </Notice>
        )}
        <FormHatasi hata={hata} />
      </form>
    </Modal>
  );
}
