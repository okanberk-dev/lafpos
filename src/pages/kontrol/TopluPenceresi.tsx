import { useQueryClient } from '@tanstack/react-query';
import { Store } from 'lucide-react';
import { type FormEvent, useId, useMemo, useRef, useState } from 'react';
import type { UrunDuzenle } from '@shared/kontrol';
import { birimAdimi, type ParaBicimi, paraAdi, paraAyari } from '@shared/money';
import {
  anMetni,
  FIYAT_SAATLIK_EN_COK,
  type FiyatIstegi,
  fiyatMetni,
  gonderilecekFiyat,
  kalemRef,
  type KontrolMenuPaneli,
  oranMetni,
  type PanelKalem,
  type Takipci,
  takipciBilinir,
  type TopluAdim,
  TOPLU_EN_COK,
  TOPLU_YUZDE_EN_AZ,
  TOPLU_YUZDE_EN_COK,
  type TopluSatir,
  topluBekleyen,
  topluSatiri,
  yuzdeOku,
} from '@shared/panel-fiyat';
import { Button } from '@/components/ui/Button';
import { confirmDialog } from '@/components/ui/Confirm';
import { Field, Input, Segmented } from '@/components/ui/Field';
import { Modal } from '@/components/ui/Modal';
import { Notice } from '@/components/ui/misc';
import { ApiError, errorMessage } from '@/lib/api';
import { cn } from '@/lib/cn';
import { fiyatYaz, kontrolAnahtari } from '@/lib/kontrol';
import { toast } from '@/lib/toast';
import { FormHatasi, NOT } from './ortak';
import { yerelAndan } from './FiyatPenceresi';

type Gecerlilik = 'hemen' | 'yarin' | 'baska';

/** Toplu değişikliğe giren ürün: panel kalemi (siteden ya da panelden gelen) ya da kasada açılmış ürün (komutla) */
export interface TopluUrun {
  id: string;
  ad: string;
  /** Kasadaki fiyat (kuruş) */
  fiyat: number;
  fiyatL: number | null;
  /** Panel kalemi (yol `panel`); kasada açılmış üründe yok */
  kalem: PanelKalem | null;
  /** Kasada açılmış ürün (yol `kasa`) */
  yerel: boolean;
  /** Bu ürünün fiyatı buradan değişmezse nedeni */
  engel: string | null;
}

/** Onaylanan önizleme (dondurulmuş): satırlar, ürünler (kalemin `surum`'u dahil), geçerlilik anı ve öteki şubeler seçimi */
interface Onay {
  satirlar: TopluSatir[];
  urunler: Map<string, TopluUrun>;
  effectiveFrom: string | null;
  takipci: Takipci;
}

interface Sonuc {
  urun: string;
  ad: string;
  ok: boolean;
  metin: string;
}

/** Tarayıcının uuid'i; yoksa rastgele baytlardan (FiyatPenceresi'yle aynı biçim) */
function istekKimligi(): string {
  if (typeof crypto.randomUUID === 'function') return crypto.randomUUID();
  const b = crypto.getRandomValues(new Uint8Array(16));
  b[6] = (b[6]! & 0x0f) | 0x40;
  b[8] = (b[8]! & 0x3f) | 0x80;
  const h = [...b].map((x) => x.toString(16).padStart(2, '0')).join('');
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}
const yerelDeger = (iso: string) => new Date(Date.parse(iso) + 3 * 3_600_000).toISOString().slice(0, 16);

/**
 * Yuvarlama seçenekleri şubenin parasıyla (KP-11/4): Türk lirasında bugünkü "Tam lira", "5 ₺", "Kuruşlu"; tam şilinde
 * "Tam şilin", "KES 5" (kuruşlu yuvarlama yok: kasa ve panel kesirli şilini almaz)
 */
export function yuvarlamaSecenekleri(para: ParaBicimi): { value: string; label: string }[] {
  return [
    { value: '100', label: `Tam ${paraAdi('tr', para).ana}` },
    { value: '500', label: fiyatMetni({ priceMinor: 500, priceMinorL: null }, para) },
    ...(birimAdimi(para.kesir) === 1 ? [{ value: '1', label: 'Kuruşlu' }] : []),
  ];
}

/**
 * Toplu % fiyat değişikliği (Uzaktan dalga 2; sahibin 5 Ara isteği). Seçili ürünlerin fiyatı aynı yüzdeyle (iki boyda
 * ikisi de), seçilen adıma yuvarlanarak değişir. Önce açık önizleme: her ürünün eski → yeni fiyatı ve değişimi (tek
 * pencereyle aynı kural: ±25 % sarı, ±50 % ya da iki katı kırmızı); yazılamayanlar nedeniyle ayrı. Büyük değişim varsa
 * gönderimden önce kırmızı onay. **Yalnız sahip** onaylar (bulut da her kalemde denetler, `toplu: true`).
 *
 * Gönderim sırayla, her ürün kendi yolundan: panel kalemi Asil yönetim paneline (tek fiyat yazımıyla aynı uç, `surum`
 * önizlemenin okumasından; panel bu arada değiştiyse o ürün yazılmaz), kasada açılmış ürün `urun.duzenle` komutuyla.
 * Ana şubede (Tuzla) siteden gelen ürünlerde öteki şubeler için seçim tek kez yapılır (varsayılan "bugünkü fiyatında
 * kalsın"); panel bu seçimi bilmiyorsa öteki şubeyi etkileyen ürün yazılmaz (tek tek değiştirilir). Sonuçta yazılan ve
 * yazılamayan her ürün nedeniyle görünür; yeniden denemede aynı ürün aynı istek kimliğiyle gider (ikinci kez yazılmaz).
 * Saatlik fiyat yazım sınırına (FIYAT_SAATLIK_EN_COK) takılınca durur. Bir seferde en çok TOPLU_EN_COK ürün.
 *
 * Bekleyen fiyat (`topluBekleyen`): Hemen'de yazılır ama satırın altında "anı gelince yerine geçer" notu (onayda sayılır);
 * zamanlı yazımda o andan önce bekleyen satırı olan ürün yazılmaz (o andaki fiyat önizlemedekinden farklı). Kasada
 * açılmış ürün gönderilmeden önce kasanın güncel fiyatıyla karşılaştırılır (`tazeYerel`): önizlemeden sonra değiştiyse ya
 * da kuyrukta bekleyen düzenlemesi varsa yazılmaz
 */
export function TopluPenceresi({
  urunler,
  menu,
  subeAdi,
  hedef,
  panelSube,
  sahip,
  gonder,
  tazeYerel,
  onClose,
}: {
  urunler: readonly TopluUrun[];
  /** Panelin okuması (yoksa yalnız kasada açılmış ürünler yazılır) */
  menu: KontrolMenuPaneli | null;
  subeAdi: string;
  hedef: string | undefined;
  panelSube: string | null | undefined;
  sahip: boolean;
  /** Kasada açılmış ürünün komutu (sessiz: sonuç bu pencerede) */
  gonder: (veri: UrunDuzenle, ad: string) => Promise<void>;
  /** Kasada açılmış ürünlerin güncel fiyatı (kasanın açılış verisi yeniden okunur) ve kuyrukta düzenlemesi bekleyenler */
  tazeYerel: () => Promise<{ fiyatlar: Map<string, { fiyat: number; fiyatL: number | null }>; bekleyen: Set<string> }>;
  onClose: () => void;
}) {
  const qc = useQueryClient();
  const formId = useId();
  // Seçili şubenin parası (pencere yalnız seçili şubenin listesinden açılır)
  const para = paraAyari();
  const [yuzde, setYuzde] = useState('');
  const [adim, setAdim] = useState<TopluAdim>(100);
  const [gec, setGec] = useState<Gecerlilik>('hemen');
  const [an, setAn] = useState(() => (menu ? yerelDeger(menu.yarin0500) : ''));
  const [takipci, setTakipci] = useState<Takipci>('sabitle');
  const [hata, setHata] = useState<string | null>(null);
  const [bekle, setBekle] = useState(false);
  const [ilerleme, setIlerleme] = useState(0);
  const [sonuclar, setSonuclar] = useState<Sonuc[] | null>(null);
  /** Ürün başına istek kimliği: aynı gövdenin yeniden denemesi aynı kimlikle (panel ikinci kez yazmaz) */
  const kimlikler = useRef(new Map<string, { ozet: string; id: string }>());

  const y = yuzdeOku(yuzde);
  const yuzdeHatasi = yuzde.trim() && (y == null || y === 0 || y < TOPLU_YUZDE_EN_AZ || y > TOPLU_YUZDE_EN_COK) ? `Yüzdeyi ${TOPLU_YUZDE_EN_AZ} ile +${TOPLU_YUZDE_EN_COK} arasında yazın (ör. 10 ya da -5)` : null;
  const zamanli = gec !== 'hemen';
  const effectiveFrom = !zamanli || !menu ? null : gec === 'yarin' ? menu.yarin0500 : yerelAndan(an);
  const gecerlilikMetni = !effectiveFrom ? 'Hemen' : gec === 'yarin' ? (menu?.yarin0500Etiket ?? 'Yarın 05:00') : `${anMetni(effectiveFrom)} itibarıyla`;
  const ikiSecenek = takipciBilinir(menu);
  const tuzlaSiteli = !!menu?.home && urunler.some((u) => u.kalem?.siteMenuId);

  const satirlar: TopluSatir[] = useMemo(() => {
    if (y == null || yuzdeHatasi) return [];
    return urunler.map((u) => {
      const panelde = !!u.kalem;
      const tek = u.fiyatL == null || (u.kalem ? u.kalem.tekBoy : false);
      // Panel kaleminde önceki fiyat panelin şimdiki fiyatıdır (yazım onun üzerinden), kasada açılmışta kasanınki
      const onceki = u.kalem ? { m: u.kalem.fiyat.priceMinor, l: tek ? null : u.kalem.fiyat.priceMinorL || null } : { m: u.fiyat, l: u.fiyatL };
      const bek = u.kalem ? topluBekleyen(u.kalem.bekleyen, effectiveFrom, Date.now(), para) : { engel: null, not: null };
      const engel = u.engel ?? (zamanli && (!panelde || u.kalem?.zamanli !== true) ? (typeof u.kalem?.zamanli === 'string' ? u.kalem.zamanli : 'Bu ürünün fiyatı yalnız hemen değişir') : bek.engel);
      return topluSatiri({ urun: u.id, ad: u.ad, yol: panelde ? 'panel' : 'kasa', onceki, yuzde: y, adim, engel, not: bek.not });
    });
  }, [urunler, y, yuzdeHatasi, adim, zamanli, effectiveFrom, para]);
  const yazilacak = satirlar.filter((s) => !s.engel && s.yeni);
  const atlanan = satirlar.filter((s) => s.engel);
  const tehlike = yazilacak.filter((s) => s.degisim?.seviye === 'tehlike');
  const uyari = yazilacak.filter((s) => s.degisim?.seviye === 'uyari');
  const notlu = yazilacak.filter((s) => s.not);

  /**
   * Sahibin onayladığı önizleme: ürünler (kalemin `surum`'u dahil) ve satırlar onay anında dondurulur. Panelin dakikalık
   * okuması pencere açıkken yenilense de gönderilen fiyat onaylanandır; bu arada panelde değişen ürün 409 `stale` ile
   * yazılmaz. Geçerlilik anı (`yarin0500` gece yarısından sonra bir sonraki güne geçer) ve öteki şubeler seçimi de
   * dondurulur: yeniden deneme aynı güne, aynı seçimle, aynı istek kimliğiyle yazar
   */
  const onaylanan = useRef<Onay | null>(null);

  const birUrun = async (s: TopluSatir, o: Onay, yerel: Awaited<ReturnType<typeof tazeYerel>> | null): Promise<Sonuc> => {
    const u = o.urunler.get(s.urun)!;
    const yeni = s.yeni!;
    if (s.yol === 'kasa') {
      // Önizlemeden sonra kasada değişen ya da kuyrukta düzenlemesi bekleyen ürünün üzerine yazılmaz
      const taze = yerel?.fiyatlar.get(u.id);
      if (!yerel || !taze) return { urun: u.id, ad: u.ad, ok: false, metin: 'Kasanın güncel fiyatı okunamadı: yazılmadı, yeniden deneyin' };
      if (yerel.bekleyen.has(u.id)) return { urun: u.id, ad: u.ad, ok: false, metin: 'Kasada bekleyen bir düzenlemesi var: yazılmadı, sonuçlanınca yeniden deneyin' };
      if (taze.fiyat !== u.fiyat || (taze.fiyatL ?? null) !== (u.fiyatL ?? null)) return { urun: u.id, ad: u.ad, ok: false, metin: 'Kasada bu arada değişti: yazılmadı, ürünün penceresinden bakın' };
      const veri: UrunDuzenle = { id: u.id, fiyat: yeni.m, ...(u.fiyatL != null && yeni.l != null ? { fiyatL: yeni.l } : {}) };
      await gonder(veri, u.ad);
      return { urun: u.id, ad: u.ad, ok: true, metin: 'Kasaya gönderildi' };
    }
    const k = u.kalem!;
    const tek = k.tekBoy || u.fiyatL == null;
    const govde: Omit<FiyatIstegi, 'requestId'> = {
      item: kalemRef(k),
      set: gonderilecekFiyat({ m: yeni.m, l: tek ? null : yeni.l }, k.fiyat, tek),
      effectiveFrom: o.effectiveFrom,
      surum: k.surum,
      // Ana şubede siteden gelen üründe öteki şubeler için tek seçim (panel biliyorsa); Marina'da gönderilmez
      ...(menu?.home && k.siteMenuId && ikiSecenek ? { takipci: o.takipci } : {}),
      ad: u.ad,
      toplu: true,
      ...(hedef ? { hedef } : {}),
      ...(panelSube ? { sube: panelSube } : {}),
    };
    const ozet = JSON.stringify(govde);
    const eski = kimlikler.current.get(u.id);
    const requestId = eski?.ozet === ozet ? eski.id : istekKimligi();
    kimlikler.current.set(u.id, { ozet, id: requestId });
    const r = await fiyatYaz({ requestId, ...govde });
    return { urun: u.id, ad: u.ad, ok: true, metin: r.mesaj };
  };

  const calistir = async (liste: TopluSatir[], o: Onay) => {
    setBekle(true);
    setIlerleme(0);
    const out: Sonuc[] = [];
    let durdu = false;
    const yerel = liste.some((s) => s.yol === 'kasa') ? await tazeYerel().catch(() => null) : null;
    for (const s of liste) {
      if (durdu) {
        out.push({ urun: s.urun, ad: s.ad, ok: false, metin: 'Yazılmadı: saatlik fiyat sınırı doldu, biraz sonra yeniden deneyin' });
        continue;
      }
      try {
        out.push(await birUrun(s, o, yerel));
      } catch (e) {
        const kod = e instanceof ApiError ? e.code : null;
        if (kod === 'rate_limited') durdu = true;
        const metin =
          kod === 'stale'
            ? 'Panelde bu arada değişti: yazılmadı, ürünün penceresinden bakın'
            : kod === 'taban_etkiler'
              ? 'Öteki şubeyi de etkiliyor: yazılmadı, ürünün penceresinden değiştirin'
              : errorMessage(e);
        out.push({ urun: s.urun, ad: s.ad, ok: false, metin });
      }
      setIlerleme(out.length);
    }
    setSonuclar(out);
    setBekle(false);
    void qc.invalidateQueries({ queryKey: [...kontrolAnahtari.hepsi, 'menu'] });
    void qc.invalidateQueries({ queryKey: kontrolAnahtari.durum });
    void qc.invalidateQueries({ queryKey: ['bootstrap'] });
    const ok = out.filter((x) => x.ok).length;
    if (ok === out.length) toast.ok(`${ok} ürünün fiyatı yazıldı`);
    else toast.warn(`${ok} ürün yazıldı, ${out.length - ok} ürün yazılamadı`);
  };

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (bekle) return;
    if (!sahip) return setHata('Toplu fiyat değişikliğini yalnız sahip onaylar');
    if (y == null || yuzdeHatasi) return setHata(yuzdeHatasi ?? 'Yüzdeyi yazın (ör. 10 ya da -5)');
    if (zamanli && (!effectiveFrom || Date.parse(effectiveFrom) < Date.now() - 5 * 60_000)) return setHata('Geçerlilik anını seçin (geçmiş olamaz)');
    if (!yazilacak.length) return setHata('Değişecek ürün yok');
    setHata(null);
    // Önizlemenin (bu çizimin) ürünleri, anı ve seçimi: onaydan sonra okuma yenilense de gönderilen bunlar
    const anlik: Onay = { satirlar: yazilacak, urunler: new Map(urunler.map((u) => [u.id, u])), effectiveFrom, takipci: takipci === 'birlikte' && sahip ? 'birlikte' : 'sabitle' };
    const ozet = `${subeAdi} · ${yazilacak.length} ürün ${oranMetni(y / 100)} · ${gecerlilikMetni}`;
    const ok = await confirmDialog({
      title: tehlike.length ? 'Fiyatlar çok değişiyor' : 'Toplu fiyat değişikliği',
      body: `${ozet}.${tehlike.length ? ` ${tehlike.length} üründe değişim yarıdan büyük ya da iki katını aşıyor: yazım hatası olmadığından emin olun.` : ''}${notlu.length ? ` ${notlu.length} üründe bekleyen fiyat var: anı gelince yeni fiyatın yerine geçer.` : ''}${atlanan.length ? ` ${atlanan.length} ürün değişmeyecek.` : ''} Açık adisyondaki ürünler eski fiyatıyla kalır`,
      confirmLabel: `${yazilacak.length} ürünü değiştir`,
      tone: tehlike.length ? 'danger' : 'primary',
    });
    if (!ok) return;
    onaylanan.current = anlik;
    await calistir(anlik.satirlar, anlik);
  };

  const yeniden = () => {
    const kalan = new Set((sonuclar ?? []).filter((x) => !x.ok).map((x) => x.urun));
    const o = onaylanan.current;
    const liste = o ? o.satirlar.filter((s) => kalan.has(s.urun)) : [];
    if (o && liste.length) void calistir(liste, o);
  };

  const fiyatYazisi = (p: { m: number; l: number | null }) => fiyatMetni({ priceMinor: p.m, priceMinorL: p.l }, para);
  const radyo = 'mt-0.5 size-5 shrink-0 accent-[var(--admin-ink-fill)]';
  const zamanSecilir = !!menu && urunler.some((u) => u.kalem?.zamanli === true);
  const basarisiz = (sonuclar ?? []).filter((x) => !x.ok).length;

  const footer = sonuclar ? (
    <div className="flex justify-end gap-2">
      {basarisiz > 0 && (
        <Button onClick={yeniden} loading={bekle} wrap>
          Yazılamayanları yeniden dene
        </Button>
      )}
      <Button variant="primary" onClick={onClose} disabled={bekle}>
        Kapat
      </Button>
    </div>
  ) : (
    <div className="flex justify-end gap-2">
      <Button onClick={onClose} disabled={bekle}>
        Vazgeç
      </Button>
      <Button type="submit" form={formId} variant="primary" loading={bekle} disabled={!sahip || !yazilacak.length} wrap className="max-sm:flex-1">
        {yazilacak.length ? `${yazilacak.length} ürünü değiştir` : 'Değiştir'}
      </Button>
    </div>
  );

  return (
    <Modal open onClose={bekle ? () => {} : onClose} title="Toplu fiyat değişikliği" subtitle={`${urunler.length} ürün seçili · ${subeAdi} şubesi`} footer={footer}>
      <form id={formId} onSubmit={(e) => void submit(e)} noValidate className="px-5 py-4 sm:px-6">
        <p className="flex items-center gap-2 text-sm font-semibold text-ink">
          <Store aria-hidden="true" className="size-4 text-muted" />
          {subeAdi} şubesinin fiyatları
        </p>
        <p className={cn('mt-0.5', NOT)}>Yalnız bu şube değişir. Panelden gelen ürünler Asil yönetim paneline, kasada açılmış ürünler kasaya komutla gider</p>
        {!sahip && (
          <Notice tone="info" className="mt-3">
            Toplu fiyat değişikliğini yalnız sahip onaylar; önizlemeye bakabilirsiniz
          </Notice>
        )}
        {!sonuclar && (
          <>
            <div className="mt-4 grid gap-4 sm:grid-cols-2">
              <Field label="Değişim (%)" required error={yuzdeHatasi}>
                <Input value={yuzde} onChange={(e) => setYuzde(e.target.value)} inputMode="decimal" placeholder="10 ya da -5"/>
              </Field>
              <fieldset>
                <legend className="mb-1.5 text-[13px] font-semibold text-ink">Yuvarlama</legend>
                <Segmented<string>
                  label="Yuvarlama"
                  value={String(adim)}
                  onChange={(v) => setAdim(Number(v) as TopluAdim)}
                  options={yuvarlamaSecenekleri(para)}
                  wrap
                />
              </fieldset>
            </div>
            <fieldset className="mt-4">
              <legend className="mb-1.5 text-sm font-medium text-ink">Geçerlilik</legend>
              <Segmented<Gecerlilik>
                label="Geçerlilik"
                value={zamanSecilir ? gec : 'hemen'}
                onChange={setGec}
                options={
                  zamanSecilir && menu
                    ? [
                        { value: 'hemen', label: 'Hemen' },
                        { value: 'yarin', label: menu.yarin0500Etiket },
                        { value: 'baska', label: 'Başka an' },
                      ]
                    : [{ value: 'hemen', label: 'Hemen' }]
                }
                wrap
              />
              {zamanSecilir && gec === 'baska' && (
                <Field label="An (İstanbul saati)" className="mt-3">
                  <Input type="datetime-local" value={an} onChange={(e) => setAn(e.target.value)} />
                </Field>
              )}
              {zamanli && <p className={cn('mt-1.5', NOT)}>Kasada açılmış ürünler ve zamanlı fiyatı olmayanlar yalnız hemen değişir: önizlemede atlanır</p>}
            </fieldset>
            {tuzlaSiteli && ikiSecenek && (
              <fieldset className="mt-4 rounded-2xl border border-[var(--admin-border)] px-4 py-3">
                <legend className="px-1 text-sm font-semibold text-ink">Öteki şubeler ne olsun</legend>
                <p className={NOT}>Siteden gelen bir ürünün {subeAdi} fiyatını kendi fiyatı olmayan şube de izliyorsa</p>
                <div className="mt-2 grid gap-1">
                  <label className="flex min-h-11 cursor-pointer items-start gap-3 py-1.5 text-sm text-ink">
                    <input type="radio" name={`${formId}-takipci`} className={radyo} checked={takipci === 'sabitle'} onChange={() => setTakipci('sabitle')} />
                    <span>Yalnız {subeAdi} (öteki şubeler bugünkü fiyatında kalsın)</span>
                  </label>
                  <label className={cn('flex min-h-11 items-start gap-3 py-1.5 text-sm', sahip ? 'cursor-pointer text-ink' : 'text-muted')}>
                    <input type="radio" name={`${formId}-takipci`} className={radyo} checked={takipci === 'birlikte'} disabled={!sahip} onChange={() => setTakipci('birlikte')} />
                    <span>Öteki şubelerde de değişsin</span>
                  </label>
                </div>
              </fieldset>
            )}
            {tuzlaSiteli && !ikiSecenek && <p className={cn('mt-3', NOT)}>Öteki şubeyi de etkileyen ürün toplu yazılmaz; onu kendi penceresinden değiştirin</p>}
          </>
        )}

        {/* Önizleme ya da sonuç */}
        {sonuclar ? (
          <section className="mt-4" aria-label="Sonuç">
            <p className="text-sm font-semibold text-ink" role="status">
              {sonuclar.length - basarisiz} ürün yazıldı{basarisiz ? `, ${basarisiz} ürün yazılamadı` : ''}
            </p>
            <ul className="mt-2 divide-y divide-[var(--admin-divider)] rounded-2xl border border-[var(--admin-border)]">
              {sonuclar.map((x) => (
                <li key={x.urun} className="px-3 py-2 text-[13px]">
                  <span className={cn('font-medium', x.ok ? 'text-ink' : 'text-[var(--admin-danger-ink)]')}>{x.ad}</span>
                  <span className="mt-0.5 block text-pretty text-xs text-muted">{x.metin}</span>
                </li>
              ))}
            </ul>
          </section>
        ) : satirlar.length > 0 ? (
          <section className="mt-4" aria-label="Önizleme">
            <p className="tabular text-sm font-semibold text-ink" aria-live="polite">
              {yazilacak.length} ürün değişecek{atlanan.length ? `, ${atlanan.length} ürün atlanacak` : ''} · {gecerlilikMetni}
            </p>
            {(tehlike.length > 0 || uyari.length > 0) && (
              <Notice tone={tehlike.length ? 'danger' : 'warn'} className="mt-2">
                {tehlike.length ? `${tehlike.length} üründe fiyat yarıdan fazla ya da iki katından çok değişiyor: göndermeden önce onay istenir` : `${uyari.length} üründe fiyat %25'ten fazla değişiyor`}
              </Notice>
            )}
            {notlu.length > 0 && (
              <Notice tone="warn" className="mt-2">
                {notlu.length} üründe panelde bekleyen fiyat var: anı gelince bu değişikliğin yerine geçer (satırın altında). İstemiyorsanız önce ürünün penceresinden iptal edin
              </Notice>
            )}
            <ul className="mt-2 max-h-72 divide-y divide-[var(--admin-divider)] overflow-y-auto rounded-2xl border border-[var(--admin-border)]">
              {satirlar.map((s) => (
                <li key={s.urun} className="flex flex-wrap items-baseline justify-between gap-x-3 px-3 py-2 text-[13px]">
                  <span className={cn('min-w-0 font-medium', s.engel ? 'text-muted' : 'text-ink')}>{s.ad}</span>
                  {s.engel || !s.yeni ? (
                    <span className="text-pretty text-xs text-muted">{s.engel}</span>
                  ) : (
                    <span className="tabular text-right">
                      <span className="text-muted">{fiyatYazisi(s.onceki)}</span> → <span className="font-semibold text-ink">{fiyatYazisi(s.yeni)}</span>
                      {s.degisim?.oran != null && (
                        <span className={cn('ml-1 text-xs', s.degisim.seviye === 'tehlike' ? 'font-semibold text-[var(--admin-danger-ink)]' : s.degisim.seviye === 'uyari' ? 'font-semibold text-[var(--admin-warning)]' : 'text-muted')}>
                          ({oranMetni(s.degisim.oran)})
                        </span>
                      )}
                    </span>
                  )}
                  {s.not && <span className="basis-full text-pretty text-xs font-medium text-[var(--admin-warning)]">{s.not}</span>}
                </li>
              ))}
            </ul>
          </section>
        ) : (
          <p className={cn('mt-4', NOT)}>Yüzdeyi yazınca her ürünün yeni fiyatı burada görünür; göndermeden önce bakın</p>
        )}
        {bekle && (
          <p className="tabular mt-3 text-sm text-ink" role="status">
            {ilerleme} / {yazilacak.length} yazılıyor…
          </p>
        )}
        <p className={cn('mt-4', NOT)}>
          Bir seferde en çok {TOPLU_EN_COK} ürün; saatte en çok {FIYAT_SAATLIK_EN_COK} fiyat yazımı. Her ürün Geçmiş’e ayrı satır olarak düşer
        </p>
        <FormHatasi hata={hata} />
      </form>
    </Modal>
  );
}
