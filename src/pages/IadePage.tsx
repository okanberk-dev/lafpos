import { keepPreviousData, useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowLeft, ArrowRight, CheckCircle2, ChevronLeft, ChevronRight, Printer, Receipt, RotateCcw, Search, ShieldAlert } from 'lucide-react';
import { type FormEvent, type MouseEvent, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router';
import { type DegisimDTO, degisimNo, type DegisimOnizleme } from '@shared/degisim';
import { IADE_NEDENLERI, type IadeNedeni, iadeNo, varsayilanStokaDoner } from '@shared/iade';
import { paraKesri, parseTL, tl, tlPlain } from '@shared/money';
import { iadeSatirTutari } from '@shared/order-calc';
import { islemKoduNormal } from '@shared/islem-kodu';
import { fmtTime } from '@shared/time';
import type { IadeAramaSatiri, IadeBelgesiDTO, IadeBugunSatiri, IadeSiparisDTO, OrderDTO } from '@shared/types';
import { DegisimDugmesi } from '@/components/DegisimDugmesi';
import { Button, buttonClass, IconButton } from '@/components/ui/Button';
import { Chip, Field, Input, Segmented, Stepper, Toggle } from '@/components/ui/Field';
import { Badge, Card, EmptyState, ErrorState, ListSkeleton, Notice, PageHeader } from '@/components/ui/misc';
import { Stage } from '@/components/ui/Stage';
import { ApiError, errorMessage, get, post } from '@/lib/api';
import { withApproval } from '@/lib/approval';
import { useCan } from '@/lib/auth';
import { useBoot } from '@/lib/boot';
import { cn } from '@/lib/cn';
import { DegisimKagidi } from '@/lib/degisim-kagidi';
import { degisimTaslaginiYaz } from '@/lib/degisim-taslagi';
import { useKisaTarih, useT } from '@/lib/dil';
import { degisimSatisi, iadeDonusu, iadeKodu, kapananDurumu, oncekiEkranVar, useSetNavOrigin } from '@/lib/nav';
import { useOkuyucu } from '@/lib/okuyucu/useOkuyucu';
import { fisKabiDili, IadeFisi, printNow } from '@/lib/print';
import { newRequestId } from '@/lib/requestId';
import { toast } from '@/lib/toast';

/**
 * İade (KP-17a; docs/kenya/iade-tasarim.md): mağaza kasasında önceki günlerin fişinden iade. Fişi bul (fiş no, işlem kodu,
 * tarih ve tutar) → satırlar ve adet → neden ve stok durumu → geri ödeme yolları → yetkili onayı (PIN) → iade fişi.
 * Yalnız mağaza şubesinde ve `iade` özelliği açıkken (kafede menüde yok, adresle açılmaz, uçlar 403). Bugünün fişi burada
 * iade edilmez: Siparişler › kapananlardan var olan iadeyle geri alınır; aramayla eşleşirse "bulunamadı" yerine ayrı listede
 * Siparişler › Kapanan'a bağlantıyla gelir (KS14). Tutarı sunucu yeniden hesaplar; ekranın hesabı aynı
 * saf işlevle (shared/order-calc.ts `iadeSatirTutari`). İki girişi var: Kasa › Bugün ve satış ekranının İşlemler menüsü;
 * satıştan gelince (`iadeDonusu`) ekran boyunca "Satışa dön" durur, iade bitince sonuç kartında.
 * İşlemler › Değişim'den gelince (`degisimSatisi`) aynı ekran yalnız seçim yapar: bugünün fişi de seçilir, para alanları yok,
 * hiçbir şey yazılmaz; seçim satışa taslak olarak döner ve yeni ürünler orada okutulur (src/lib/degisim-taslagi.ts)
 */
export default function IadePage() {
  const t = useT();
  const boot = useBoot();
  const [siparisId, setSiparisId] = useState<string | null>(null);
  const [belge, setBelge] = useState<IadeBelgesiDTO | null>(null);
  // Satış ekranından gelindiyse o satış: rayda Satış etkin görünür, "Satışa dön" ona döner
  const konum = useLocation();
  const donus = iadeDonusu(konum.state);
  const degisim = degisimSatisi(konum.state);
  // Satış ekranında okutulan fiş kodu (KS21): ilk aramada bir kez kullanılır (dökümden geri dönünce yeniden aranmaz)
  const [ilkKod, setIlkKod] = useState(() => iadeKodu(konum.state));
  useSetNavOrigin(donus ? '/satis' : null);
  const bitti = !!boot.day && !!belge;

  return (
    <Stage leafLabel={t(degisim ? 'degisim.baslik' : 'iade.baslik')}>
      <div className="lp-leaf-pad mx-auto w-full max-w-3xl space-y-4">
        <PageHeader title={t(degisim ? 'degisim.baslik' : 'iade.baslik')} subtitle={t(degisim ? 'degisim.altBaslik' : 'iade.altBaslik')} actions={donus && !bitti ? <SatisaDon donus={donus} /> : undefined} />
        {!boot.day ? (
          <Notice tone="warn" title={t('iade.gunKapali')} action={<Link to="/kasa" className="font-semibold underline underline-offset-2">{t('iade.kasayaGit')}</Link>} />
        ) : belge ? (
          <Sonuc
            belge={belge}
            donus={donus}
            onYeni={() => {
              setBelge(null);
              setSiparisId(null);
            }}
          />
        ) : siparisId ? (
          <FisDokumu orderId={siparisId} onGeri={() => setSiparisId(null)} onBitti={setBelge} degisim={degisim} />
        ) : (
          <FisAra onSec={setSiparisId} ilkKod={ilkKod} kodKullanildi={() => setIlkKod(null)} bugunDe={!!degisim} />
        )}
        {boot.day && !siparisId && !belge && !degisim && <BugununIadeleri />}
      </div>
    </Stage>
  );
}

/**
 * Geldiği satışa dönüş: geçmişi geri sarar. İade'ye satıştan geçildiği için önceki kayıt o satıştır; satışın ikinci bir kaydı
 * oluşsaydı Geri ilk basışta bir şey yapmaz, satış ödendikten sonra da kapanan satışı açardı (orada okuyucu dinlemez). Önceki
 * kayıt yoksa İade'nin yerine satışın adresi geçer. İki yolda da tarayıcının Geri'si bitmiş iadeyi açmaz
 */
function SatisaDon({ donus, ana }: { donus: string; ana?: boolean }) {
  const t = useT();
  const navigate = useNavigate();
  const donuyor = useRef(false);
  const geriSar = (e: MouseEvent) => {
    if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || !oncekiEkranVar(window.history.state)) return;
    e.preventDefault();
    // Çift dokunuş satıştan bir ekran daha geri gitmesin
    if (donuyor.current) return;
    donuyor.current = true;
    navigate(-1);
  };
  return (
    <Link to={donus} replace onClick={geriSar} className={buttonClass(ana ? 'primary' : 'secondary')}>
      <ArrowLeft aria-hidden="true" className="size-4" />
      {t('iade.satisaDon')}
    </Link>
  );
}

// ─── Fişi bul ───────────────────────────────────────────────────────────────

/** Sonuç satırının ödemeleri: aranan işlem koduyla başlayan ödeme önce (dar ekranda da görünsün) */
function odemeSirasi(payments: IadeAramaSatiri['payments'], kod: string) {
  const eslesir = (p: IadeAramaSatiri['payments'][number]) => kod.length >= 4 && !!p.reference && islemKoduNormal(p.reference).startsWith(kod);
  return [...payments.filter(eslesir).map((p) => ({ ...p, eslesti: true })), ...payments.filter((p) => !eslesir(p)).map((p) => ({ ...p, eslesti: false }))];
}

/**
 * Fişi bul. Okuyucu ekranda kurulu (KS21; KP-19/4): fişin iade kodu (ya da fiş no, işlem kodu) kutuya odaklanılmadan da okutulur,
 * kutuya yazılır ve aranır; kod tek satışa çıkınca döküm açılır. Satış ekranından kodla gelince (`ilkKod`) bir kez aranır.
 * `bugunDe`: değişimde bugünün fişi de burada seçilir
 */
function FisAra({ onSec, ilkKod, kodKullanildi, bugunDe }: { onSec: (orderId: string) => void; ilkKod?: string | null; kodKullanildi?: () => void; bugunDe?: boolean }) {
  const t = useT();
  const kisaTarih = useKisaTarih();
  const [aranan, setAranan] = useState('');
  const [q, setQ] = useState('');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [min, setMin] = useState('');
  const [max, setMax] = useState('');
  const [sureDisi, setSureDisi] = useState(false);
  const [suzgec, setSuzgec] = useState(false);
  const [busy, setBusy] = useState(false);
  const [sonuc, setSonuc] = useState<IadeAramaSatiri[] | null>(null);
  // Aramayla eşleşen bugünün fişleri (KS14): burada iade edilmez, Siparişler › Kapanan'a götürür
  const [bugunku, setBugunku] = useState<IadeBugunSatiri[]>([]);
  const [hata, setHata] = useState<string | null>(null);
  const alan = useRef<HTMLInputElement>(null);

  const ara = async (e?: FormEvent, metin = q) => {
    e?.preventDefault();
    setBusy(true);
    setHata(null);
    try {
      const body = {
        q: metin.trim() || null,
        from: from || null,
        to: to || null,
        min: min.trim() ? parseTL(min) : null,
        max: max.trim() ? parseTL(max) : null,
        sureDisi,
      };
      const r = await withApproval((approverPin) => post<{ rows: IadeAramaSatiri[]; todayRows?: IadeBugunSatiri[] }>('/iade/ara', { ...body, approverPin }));
      if (!r) return;
      setSonuc(r.rows);
      setBugunku(r.todayRows ?? []);
      setAranan(islemKoduNormal(metin));
      // Okutulan ya da yazılan kod tek fişe çıktıysa doğrudan açılır (bugünün fişi de eşleştiyse seçim kasiyerin)
      if (r.rows.length === 1 && metin.trim() && !r.todayRows?.length) onSec(r.rows[0]!.orderId);
      else if (bugunDe && metin.trim() && r.rows.length === 0 && r.todayRows?.length === 1) onSec(r.todayRows[0]!.orderId);
    } catch (err) {
      // Bozuk ya da başka şubenin fiş kodu (KS21): önceki aramanın sonucu kalmaz, yalnız ileti
      if (err instanceof ApiError && err.code?.startsWith('fis_kodu_')) {
        setSonuc(null);
        setBugunku([]);
      }
      setHata(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };
  const okutulanla = (kod: string) => {
    setQ(kod);
    void ara(undefined, kod);
  };
  useOkuyucu(true, (okutma) => {
    const kod = okutma.kod.trim();
    if (kod) okutulanla(kod);
  });
  const araRef = useRef(okutulanla);
  araRef.current = okutulanla;
  useEffect(() => {
    if (!ilkKod) return;
    kodKullanildi?.();
    araRef.current(ilkKod);
  }, [ilkKod, kodKullanildi]);

  return (
    <Card title={t('iade.ara.baslik')}>
      <form onSubmit={(e) => void ara(e)} className="space-y-3 px-4 pb-4 pt-1">
        <Field label={t('iade.ara.alan')} hint={t('iade.ara.ipucu')}>
          <Input ref={alan} value={q} onChange={(e) => setQ(e.target.value)} inputMode="text" autoCapitalize="characters" enterKeyHint="search" maxLength={40} />
        </Field>
        {/* Süzgeç kendi düğmesiyle açılır: kapalı <details> içindeki alanlar telefonda kırpılmış sayılıyordu */}
        <div className="rounded-[var(--r-tile)] border border-line px-3">
          <button
            type="button"
            aria-expanded={suzgec}
            onClick={() => setSuzgec((v) => !v)}
            className="flex min-h-11 w-full cursor-pointer items-center gap-2 text-left text-sm font-medium text-ink-2"
          >
            <ChevronRight aria-hidden="true" className={cn('size-4 shrink-0 transition-transform duration-150 motion-reduce:transition-none', suzgec && 'rotate-90')} />
            {t('iade.ara.suzgec')}
          </button>
          {suzgec && (
            <div id="iade-suzgec" className="grid gap-3 pb-3 sm:grid-cols-2">
              <Field label={t('iade.ara.tarihten')}>
                <Input type="date" value={from} onChange={(e) => setFrom(e.target.value)} />
              </Field>
              <Field label={t('iade.ara.tarihe')}>
                <Input type="date" value={to} onChange={(e) => setTo(e.target.value)} />
              </Field>
              <Field label={t('iade.ara.enAz')}>
                <Input value={min} onChange={(e) => setMin(e.target.value)} inputMode="decimal" className="tabular text-right" />
              </Field>
              <Field label={t('iade.ara.enCok')}>
                <Input value={max} onChange={(e) => setMax(e.target.value)} inputMode="decimal" className="tabular text-right" />
              </Field>
            </div>
          )}
        </div>
        <Toggle checked={sureDisi} onChange={setSureDisi} label={t('iade.ara.sureDisi')} block />
        <Button type="submit" variant="primary" size="lg" block icon={<Search className="size-4" />} loading={busy}>
          {t('iade.ara.dugme')}
        </Button>
      </form>
      {hata && (
        <Notice tone="danger" role="alert" className="mx-4 mb-4">
          {hata}
        </Notice>
      )}
      {sonuc &&
        (sonuc.length === 0 ? (
          // Yalnız bugünün fişi eşleştiyse "bulunamadı" yok: aşağıdaki liste Siparişler'e götürür
          bugunku.length > 0 ? null : (
            <EmptyState icon={<Receipt />} title={t('iade.ara.bos')}>
              {t('iade.ara.bosMetin')}
            </EmptyState>
          )
        ) : (
          <>
            <p className="border-t border-[var(--admin-divider)] px-4 pb-1 pt-3 text-xs font-medium text-muted">{t('iade.ara.sonuc', { sayi: sonuc.length })}</p>
            <ul className="divide-y divide-[var(--admin-divider)]">
              {sonuc.map((r) => (
                <li key={r.orderId}>
                  <button
                    type="button"
                    onClick={() => onSec(r.orderId)}
                    className="flex min-h-14 w-full items-center gap-3 px-4 py-2.5 text-left transition-colors hover:bg-surface-2 focus-visible:bg-surface-2 focus-visible:outline-none"
                  >
                    <span className="min-w-0 flex-1">
                      <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
                        <span className="text-sm font-semibold">{t('iade.fisNo', { no: r.orderNo })}</span>
                        <span className="text-xs text-muted">{t('iade.fisGunu', { tarih: kisaTarih(r.date), z: r.zNo })}</span>
                        {r.late && <Badge tone="warn">{t('iade.sureDisiRozet')}</Badge>}
                        {r.returned > 0 && <Badge>{t('iade.iadeEdilmis', { tutar: tl(r.returned) })}</Badge>}
                      </span>
                      {/* Ödemeler kırpılmaz, sarar: aranan işlem kodu telefonda da görünür (önce o ödeme) */}
                      {r.payments.length > 0 && (
                        <span className="mt-0.5 flex flex-wrap gap-x-2 gap-y-0.5 text-xs text-muted" data-iade-odemeler>
                          {odemeSirasi(r.payments, aranan).map((p, i) => (
                            <span key={i} className={cn('min-w-0 [overflow-wrap:anywhere]', p.eslesti && 'font-semibold text-ink-2')}>
                              {[p.name, tl(p.amount), p.reference].filter(Boolean).join(' ')}
                            </span>
                          ))}
                        </span>
                      )}
                    </span>
                    <span className="tabular shrink-0 text-sm font-semibold">{tl(r.total)}</span>
                  </button>
                </li>
              ))}
            </ul>
          </>
        ))}
      {sonuc && bugunku.length > 0 && <BugununFisleri rows={bugunku} aranan={aranan} onSec={bugunDe ? onSec : undefined} />}
    </Card>
  );
}

/**
 * Aramayla eşleşen bugünün fişleri (KS14; KP-19/3): burada iade edilmez (sunucu 409 `iade_bugun`), "bulunamadı" yerine ayrı
 * listede. Satır Siparişler › Kapanan'ı o fişin numarasıyla aranmış ve dökümü açık açar (kalem iadesi, satışın iptali);
 * Siparişler'e giremeyen rolde (ne `siparis.al` ne `paket.yonet`) bağlantısız, notu işi yetkiliye bırakır. `onSec`: değişimde
 * bugünün fişi de seçilir, satır düğmedir
 */
export function BugununFisleri({ rows, aranan, onSec }: { rows: IadeBugunSatiri[]; aranan: string; onSec?: (orderId: string) => void }) {
  const t = useT();
  const can = useCan();
  // Siparişler'e girebilen rol (adresin koruması gibi); giremeyen özel rolde satır bağlantısız, not ne yapılacağını söyler
  const acabilir = can('siparis.al') || can('paket.yonet');
  return (
    <section aria-labelledby="iade-bugunun-fisi" className="border-t border-[var(--admin-divider)]" data-iade-bugun>
      <div className="px-4 pb-1 pt-3">
        <h3 id="iade-bugunun-fisi" className="text-sm font-semibold">
          {t('siparisler.bugunFis.baslik')}
        </h3>
        {!onSec && <p className="mt-0.5 text-xs text-muted">{t('siparisler.bugunFis.metin')}</p>}
      </div>
      <ul className="divide-y divide-[var(--admin-divider)]">
        {rows.map((r) => {
          const icerik = (
            <>
              <span className="min-w-0 flex-1">
                <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
                  <span className="text-sm font-semibold">{t('iade.fisNo', { no: r.orderNo })}</span>
                  {r.closedAt != null && <span className="text-xs text-muted">{t('siparisler.bugunFis.saat', { saat: fmtTime(r.closedAt) })}</span>}
                </span>
                {r.payments.length > 0 && (
                  <span className="mt-0.5 flex flex-wrap gap-x-2 gap-y-0.5 text-xs text-muted" data-iade-odemeler>
                    {odemeSirasi(r.payments, aranan).map((p, i) => (
                      <span key={i} className={cn('min-w-0 [overflow-wrap:anywhere]', p.eslesti && 'font-semibold text-ink-2')}>
                        {[p.name, tl(p.amount), p.reference].filter(Boolean).join(' ')}
                      </span>
                    ))}
                  </span>
                )}
                {onSec ? null : acabilir ? (
                  <span className="mt-0.5 block text-xs font-semibold text-primary-ink">{t('siparisler.bugunFis.ac')}</span>
                ) : (
                  <span className="mt-0.5 block text-xs text-muted">{t('siparisler.bugunFis.yetkisiz')}</span>
                )}
              </span>
              <span className="tabular shrink-0 text-sm font-semibold">{tl(r.total)}</span>
              {(acabilir || !!onSec) && <ChevronRight aria-hidden="true" className="size-4 shrink-0 text-muted" />}
            </>
          );
          const satir = 'flex min-h-14 w-full items-center gap-3 px-4 py-2.5 text-left';
          return (
            <li key={r.orderId}>
              {onSec ? (
                <button type="button" onClick={() => onSec(r.orderId)} className={cn(satir, 'transition-colors hover:bg-surface-2 focus-visible:bg-surface-2 focus-visible:outline-none')}>
                  {icerik}
                </button>
              ) : acabilir ? (
                <Link
                  to="/siparisler"
                  state={kapananDurumu(r.orderId, r.orderNo)}
                  className={cn(satir, 'transition-colors hover:bg-surface-2 focus-visible:bg-surface-2 focus-visible:outline-none')}
                >
                  {icerik}
                </Link>
              ) : (
                <div className={satir}>{icerik}</div>
              )}
            </li>
          );
        })}
      </ul>
    </section>
  );
}

// ─── Fişin dökümü ve iade ───────────────────────────────────────────────────

/** Yolların kendiliğinden dağıtımı: sırayla, her yolun kalanı kadar */
function dagit(toplam: number, yollar: IadeSiparisDTO['ways']): Record<string, number> {
  let kalan = toplam;
  const out: Record<string, number> = {};
  for (const w of yollar) {
    const a = Math.min(kalan, w.left);
    out[w.methodId] = Math.max(0, a);
    kalan -= out[w.methodId]!;
  }
  return out;
}

/**
 * Seçilen fişin dökümü. `degisim` (satışın kimliği) verilince yalnız seçim: alıcı ve geri ödeme alanları yok, tutarı sunucunun ön
 * izlemesi verir (bugünün fişinde de), düğme seçimi satışa taslak yazıp yeni ürünü okutmaya döner
 */
function FisDokumu({ orderId, onGeri, onBitti, degisim }: { orderId: string; onGeri: () => void; onBitti: (b: IadeBelgesiDTO) => void; degisim?: string | null }) {
  const t = useT();
  const kisaTarih = useKisaTarih();
  const qc = useQueryClient();
  const navigate = useNavigate();
  const fis = useQuery({ queryKey: ['iade', degisim ? 'degisim' : 'siparis', orderId], queryFn: () => get<IadeSiparisDTO>(degisim ? `/exchanges/receipt/${orderId}` : `/iade/siparis/${orderId}`) });
  const [adet, setAdet] = useState<Record<string, number>>({});
  const [doner, setDoner] = useState<Record<string, boolean>>({});
  const [neden, setNeden] = useState<IadeNedeni | null>(null);
  const [not, setNot] = useState('');
  const [aliciAd, setAliciAd] = useState('');
  const [aliciTel, setAliciTel] = useState('');
  const [yolElle, setYolElle] = useState<Record<string, string> | null>(null);
  const [kodlar, setKodlar] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [hata, setHata] = useState<string | null>(null);
  const istek = useRef(newRequestId());
  // İstek yoldayken ekrandan çıkılabilir ("Satışa dön", "Başka fiş", ray): sonucu yazacak yer kalmadıysa bildirim söyler
  const ekranda = useRef(true);
  useEffect(() => {
    ekranda.current = true;
    return () => {
      ekranda.current = false;
    };
  }, []);
  const kesir = paraKesri();

  const d = fis.data;
  const satirlar = useMemo(
    () =>
      (d?.lines ?? []).map((l) => {
        const kalan = l.qty - l.returnedQty;
        // Döküm yenilenince (başka kasa iade etti) seçim kalan adede iner
        const n = l.blocked ? 0 : Math.min(adet[l.itemId] ?? 0, Math.max(0, kalan));
        return { ...l, kalan, n, tutar: iadeSatirTutari(l.net, l.qty, l.returnedQty, l.returnedAmount, n, kesir) };
      }),
    [d, adet, kesir],
  );
  const toplam = satirlar.reduce((a, s) => a + s.tutar, 0);
  const otomatik = useMemo(() => dagit(toplam, d?.ways ?? []), [toplam, d]);
  const yolTutari = (id: string) => (yolElle ? (parseTL(yolElle[id] ?? '') ?? 0) : (otomatik[id] ?? 0));
  const yollarToplami = (d?.ways ?? []).reduce((a, w) => a + yolTutari(w.methodId), 0);
  const fark = toplam - yollarToplami;
  // Adet değişince elle yazılan dağıtım geçersizleşir: yeniden kendiliğinden
  useEffect(() => setYolElle(null), [toplam]);

  const secili = satirlar.filter((s) => s.n > 0);
  const hijyenEngel = secili.some((s) => s.noReturn && (neden !== 'kusurlu' || (doner[s.itemId] ?? true)));
  const iadeSatirlari = neden ? secili.map((s) => ({ itemId: s.itemId, qty: s.n, restock: doner[s.itemId] ?? varsayilanStokaDoner(neden) })) : [];
  const onizlemeGovdesi = { orderId, returnLines: iadeSatirlari, reason: neden };
  const onizleme = useQuery({
    queryKey: ['iade', 'degisimOnizleme', onizlemeGovdesi],
    queryFn: () => post<DegisimOnizleme>('/exchanges/preview', onizlemeGovdesi),
    enabled: !!degisim && iadeSatirlari.length > 0 && !hijyenEngel,
    placeholderData: keepPreviousData,
    retry: false,
    gcTime: 0,
  });
  // Fiş başka yerde değişmiş: `yap`taki gibi döküm yenilenir, adetler ve engeller doğru görünür; ileti sonraki seçime dek durur
  const { refetch: fisiYenile } = fis;
  useEffect(() => {
    if (!degisim || !(onizleme.error instanceof ApiError) || onizleme.error.status !== 409) return;
    setHata(errorMessage(onizleme.error));
    void fisiYenile();
  }, [degisim, onizleme.error, fisiYenile]);

  if (fis.isPending) return <ListSkeleton rows={5} />;
  if (fis.isError || !d) {
    return (
      <div className="space-y-3">
        <Button variant="ghost" icon={<ChevronLeft className="size-4" />} onClick={onGeri}>
          {t('iade.geri')}
        </Button>
        <ErrorState compact title={t('iade.dokum.alinamadi')} error={fis.error} onRetry={() => void fis.refetch()} retrying={fis.isFetching} />
      </div>
    );
  }

  const nedenSecildi = (n: IadeNedeni) => {
    if (degisim) setHata(null);
    setNeden(n);
    // Stok durumu nedenden gelir (kusurlu → hasarlı); kasiyer satır başına değiştirir
    setDoner(Object.fromEntries(d.lines.map((l) => [l.itemId, l.noReturn ? false : varsayilanStokaDoner(n)])));
  };
  const kodEksik = d.ways.some((w) => w.reference === 'zorunlu' && yolTutari(w.methodId) > 0 && !(kodlar[w.methodId] ?? '').trim());
  const hazir = secili.length > 0 && !!neden && (neden !== 'diger' || !!not.trim()) && fark === 0 && toplam > 0 && !hijyenEngel && !kodEksik;

  const iadeTutari = degisim && secili.length > 0 && neden && onizleme.data && !onizleme.isPlaceholderData ? onizleme.data.returnTotal : null;
  const secimHazir = iadeTutari != null && onizleme.isSuccess && !!neden && (neden !== 'diger' || !!not.trim()) && !hijyenEngel;
  /** Seçim satışa taslak olarak yazılır, satış ekranına dönülür: yeni ürünler orada okutulur */
  const yeniUruneGec = () => {
    if (!secimHazir || !degisim || !neden || iadeTutari == null) return;
    degisimTaslaginiYaz({
      saleId: degisim,
      orderId,
      orderNo: d.orderNo,
      bugun: !!d.bugun,
      returnLines: iadeSatirlari,
      reason: neden,
      note: not.trim() || null,
      sureDisi: d.late,
      returnTotal: iadeTutari,
      requestId: newRequestId(),
    });
    if (oncekiEkranVar(window.history.state)) navigate(-1);
    else navigate(iadeDonusu({ satis: degisim })!, { replace: true });
  };

  const yap = async () => {
    if (!hazir || !neden) return;
    setBusy(true);
    setHata(null);
    try {
      const govde = {
        orderId,
        lines: secili.map((s) => ({ itemId: s.itemId, qty: s.n, restock: doner[s.itemId] ?? varsayilanStokaDoner(neden) })),
        reason: neden,
        note: not.trim() || null,
        buyerName: aliciAd.trim() || null,
        buyerPhone: aliciTel.trim() || null,
        payments: d.ways.filter((w) => yolTutari(w.methodId) > 0).map((w) => ({ methodId: w.methodId, amount: yolTutari(w.methodId), reference: (kodlar[w.methodId] ?? '').trim() || null })),
        expectTotal: toplam,
        sureDisi: d.late,
        requestId: istek.current,
      };
      const b = await withApproval((approverPin) => post<IadeBelgesiDTO>('/iade', { ...govde, approverPin }));
      if (!b) return;
      toast.ok(t('iade.yapildi', { no: iadeNo(b.no) }));
      void qc.invalidateQueries({ queryKey: ['iade'] });
      void qc.invalidateQueries({ queryKey: ['cash'] });
      onBitti(b);
    } catch (err) {
      if (!ekranda.current) {
        // Yalnız sunucunun geri çevirdiği (4xx) iade yapılmadı denir; bağlantı koptuysa yazılmış olabilir
        const reddedildi = err instanceof ApiError && err.status >= 400 && err.status < 500;
        toast.err(reddedildi ? t('iade.yapilmadi', { neden: errorMessage(err) }) : t('iade.sonucBilinmiyor'));
        return;
      }
      // Fiş değiştiyse (başka iade, ya da yanıtı kaybolan ilk istek yazılmış) döküm yenilenir; yeni deneme yeni istek kimliğiyle
      if (err instanceof ApiError && ['iade_degisti', 'iade_adet', 'request_reused'].includes(err.code ?? '')) {
        istek.current = newRequestId();
        void fis.refetch();
      }
      setHata(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <Button variant="ghost" icon={<ChevronLeft className="size-4" />} onClick={onGeri}>
          {t('iade.geri')}
        </Button>
        <span className="text-sm font-semibold">{t('iade.fisNo', { no: d.orderNo })}</span>
        <span className="text-sm text-muted">{t('iade.fisGunu', { tarih: kisaTarih(d.date), z: d.zNo })}</span>
        <span className="tabular ml-auto text-sm font-semibold">{tl(d.total)}</span>
      </div>
      {d.late && (
        <Notice tone="warn" icon={<ShieldAlert />} role="alert">
          {t('iade.sureDisiUyari', { gun: d.sureGun })}
        </Notice>
      )}

      <Card title={t('iade.dokum.baslik')}>
        <ul className="divide-y divide-[var(--admin-divider)]">
          {satirlar.map((s) => {
            const engel = s.blocked ? t(`iade.engel.${s.blocked}`) : s.kalan <= 0 ? t('iade.engel.tamam') : null;
            return (
              <li key={s.itemId} className={cn('space-y-2 px-4 py-3', engel && 'text-muted')}>
                {/* Metin sütunu en az 11rem: dar telefonda (320) adet grubu alt satıra iner, ad harf harf kırılmaz ve hijyen
                    rozetinin üstüne binmez */}
                <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
                  <div className="min-w-0 flex-1 basis-44">
                    <p className="break-words text-sm font-semibold">{s.name}</p>
                    <p className="text-xs text-muted">
                      {t('iade.dokum.satir', { adet: s.qty, tutar: tl(s.net) })}
                      {s.returnedQty > 0 && ` · ${t('iade.dokum.iadeEdildi', { adet: s.returnedQty })}`}
                    </p>
                    {s.noReturn && (
                      <p className="mt-1 flex flex-wrap items-center gap-1.5 text-xs">
                        <Badge tone="warn">{t('iade.hijyen')}</Badge>
                        <span className="text-muted">{t('iade.hijyenNot')}</span>
                      </p>
                    )}
                  </div>
                  {engel ? (
                    <Badge className="shrink-0">{engel}</Badge>
                  ) : (
                    <div className="ml-auto flex shrink-0 items-center gap-3" data-iade-adet>
                      {s.n > 0 && <span className="tabular text-sm font-semibold">{tl(s.tutar)}</span>}
                      <Stepper
                        value={s.n}
                        max={s.kalan}
                        label={t('iade.dokum.adet')}
                        onChange={(n) => {
                          if (degisim) setHata(null);
                          setAdet((a) => ({ ...a, [s.itemId]: n }));
                        }}
                      />
                    </div>
                  )}
                </div>
                {s.n > 0 && neden && (
                  <Segmented
                    size="md"
                    label={t('iade.stok.etiket')}
                    value={(doner[s.itemId] ?? varsayilanStokaDoner(neden)) ? 'satilabilir' : 'hasarli'}
                    onChange={(v) => setDoner((x) => ({ ...x, [s.itemId]: v === 'satilabilir' }))}
                    options={[
                      { value: 'satilabilir', label: t('iade.stok.satilabilir') },
                      { value: 'hasarli', label: t('iade.stok.hasarli') },
                    ]}
                  />
                )}
              </li>
            );
          })}
        </ul>
      </Card>

      <Card title={t('iade.neden.baslik')}>
        <div className="space-y-3 px-4 pb-4 pt-1">
          <div className="flex flex-wrap gap-2" role="group" aria-label={t('iade.neden.baslik')}>
            {IADE_NEDENLERI.map((n) => (
              <Chip key={n} tone="ink" on={neden === n} onClick={() => nedenSecildi(n)}>
                {t(`iade.neden.${n}`)}
              </Chip>
            ))}
          </div>
          <Field label={t('iade.not')} required={neden === 'diger'} error={neden === 'diger' && !not.trim() ? t('iade.notZorunlu') : null}>
            <Input value={not} onChange={(e) => setNot(e.target.value)} maxLength={200} />
          </Field>
          {!degisim && (
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label={t('iade.alici.ad')} hint={t('iade.alici.ipucu')}>
                <Input value={aliciAd} onChange={(e) => setAliciAd(e.target.value)} maxLength={80} autoComplete="off" />
              </Field>
              <Field label={t('iade.alici.telefon')}>
                <Input value={aliciTel} onChange={(e) => setAliciTel(e.target.value)} maxLength={30} inputMode="tel" autoComplete="off" />
              </Field>
            </div>
          )}
        </div>
      </Card>

      {!degisim && (
        <Card title={t('iade.yol.baslik')}>
          <div className="space-y-3 px-4 pb-4 pt-1">
            {d.ways.length === 0 ? (
              <Notice tone="warn">{t('iade.yol.yok')}</Notice>
            ) : (
              d.ways.map((w) => (
                <div key={w.methodId} className="grid gap-2 sm:grid-cols-2">
                  <Field label={t('iade.yol.tutar', { ad: w.name })} hint={t('iade.yol.sinir', { tutar: tl(w.left) })}>
                    <Input
                      value={yolElle ? (yolElle[w.methodId] ?? '') : otomatik[w.methodId] ? tlPlain(otomatik[w.methodId]!) : ''}
                      onChange={(e) => {
                        const v = e.target.value;
                        setYolElle((x) => ({ ...(x ?? Object.fromEntries(d.ways.map((y) => [y.methodId, otomatik[y.methodId] ? tlPlain(otomatik[y.methodId]!) : '']))), [w.methodId]: v }));
                      }}
                      inputMode="decimal"
                      className="tabular text-right"
                      disabled={w.left <= 0}
                    />
                  </Field>
                  {w.reference && yolTutari(w.methodId) > 0 && (
                    <Field label={t('iade.yol.kod')} hint={t('iade.yol.kodIpucu')} required={w.reference === 'zorunlu'}>
                      <Input value={kodlar[w.methodId] ?? ''} onChange={(e) => setKodlar((k) => ({ ...k, [w.methodId]: e.target.value.toUpperCase() }))} maxLength={20} autoCapitalize="characters" />
                    </Field>
                  )}
                </div>
              ))
            )}
            {toplam > 0 && fark !== 0 && (
              <p role="status" className="text-sm text-[var(--admin-danger-ink)]">
                {fark > 0 ? t('iade.yol.eksik', { tutar: tl(fark) }) : t('iade.yol.fazla', { tutar: tl(-fark) })}
              </p>
            )}
          </div>
        </Card>
      )}

      {(hata || (degisim && onizleme.isError)) && (
        <Notice tone="danger" role="alert">
          {hata ?? errorMessage(onizleme.error)}
        </Notice>
      )}
      <div className="flex flex-wrap items-center gap-3 rounded-[var(--r-card)] border border-line bg-surface px-4 py-3">
        <div className="min-w-0 flex-1">
          <p className="text-xs text-muted">{t('iade.toplam')}</p>
          <p className="tabular font-headline text-2xl font-semibold">{tl(iadeTutari ?? toplam)}</p>
          {secili.length === 0 && <p className="text-xs text-muted">{t('iade.secimYok')}</p>}
        </div>
        {degisim ? (
          <Button variant="primary" size="lg" icon={<ArrowRight className="size-4" />} disabled={!secimHazir} onClick={yeniUruneGec} className="max-sm:w-full">
            {t('degisim.yeniUrun')}
          </Button>
        ) : (
          <Button variant="primary" size="lg" icon={<RotateCcw className="size-4" />} loading={busy} disabled={!hazir} onClick={() => void yap()} className="max-sm:w-full">
            {t('iade.yap')}
          </Button>
        )}
      </div>
    </div>
  );
}

// ─── Sonuç ve bugünün iadeleri ──────────────────────────────────────────────

function Sonuc({ belge, donus, onYeni }: { belge: IadeBelgesiDTO; donus: string | null; onYeni: () => void }) {
  const t = useT();
  const boot = useBoot();
  // Satıştan gelindi ve o satışta ürün var: kasiyer yarım satışına döner, değişim ikinci düğme
  const satisId = donus?.split('/').pop() ?? '';
  const satis = useQuery({ queryKey: ['order', satisId], queryFn: () => get<OrderDTO>(`/orders/${satisId}`), enabled: !!satisId });
  const doluSatis = !!donus && !!satis.data?.items.some((i) => !i.voided);
  const yazdir = () => void printNow(<IadeFisi boot={boot} belge={belge} />).catch((e: unknown) => toast.err(errorMessage(e)));
  return (
    <Card>
      <div className="space-y-4 p-5 text-center">
        <CheckCircle2 aria-hidden="true" className="mx-auto size-12 text-[var(--admin-success-ink,currentColor)]" />
        <div>
          <h2 className="text-lg font-semibold">{t('iade.sonuc.baslik')}</h2>
          <p className="mt-1 text-sm text-muted">
            {iadeNo(belge.no)} · {t('iade.sonuc.metin', { tutar: tl(belge.total) })}
          </p>
          {belge.training && <Badge className="mt-2">{t('iade.egitim')}</Badge>}
        </div>
        <div lang={fisKabiDili(boot)} className="mx-auto max-w-sm rounded-[var(--r-tile)] border border-line bg-white p-3 text-left text-black">
          <IadeFisi boot={boot} belge={belge} />
        </div>
        <div className="flex flex-wrap justify-center gap-2 max-sm:[&>*]:flex-1">
          {doluSatis && <SatisaDon donus={donus} ana />}
          <DegisimDugmesi tutar={belge.total} yollar={belge.payments.map((p) => p.name)} ikincil={doluSatis} yerine />
          <Button icon={<Printer className="size-4" />} onClick={yazdir}>
            {t('iade.sonuc.yazdir')}
          </Button>
          <Button icon={<RotateCcw className="size-4" />} onClick={onYeni}>
            {t('iade.sonuc.yeni')}
          </Button>
          {donus && !doluSatis && <SatisaDon donus={donus} />}
        </div>
      </div>
    </Card>
  );
}

function BugununIadeleri() {
  const t = useT();
  const boot = useBoot();
  const q = useQuery({ queryKey: ['iade', 'bugun'], queryFn: () => get<{ rows: IadeBelgesiDTO[] }>('/iade/bugun') });
  const rows = q.data?.rows ?? [];
  // Değişimin iadesinde tutarın bir kısmı ya da tamamı yeni satışa geçti: iade fişi değil değişimin tek fişi basılır
  const bas = async (b: IadeBelgesiDTO) => {
    try {
      await printNow(b.exchange ? <DegisimKagidi boot={boot} belge={await get<DegisimDTO>(`/exchanges/sale/${b.exchange.saleId}`)} /> : <IadeFisi boot={boot} belge={b} />);
    } catch (e) {
      toast.err(errorMessage(e));
    }
  };
  return (
    <Card title={t('iade.bugun.baslik')}>
      {q.isPending ? (
        <ListSkeleton rows={2} />
      ) : q.isError ? (
        <ErrorState compact title={t('iade.bugun.alinamadi')} error={q.error} onRetry={() => void q.refetch()} retrying={q.isFetching} className="m-4" />
      ) : rows.length === 0 ? (
        <p className="px-4 pb-4 text-sm text-muted">{t('iade.bugun.bos')}</p>
      ) : (
        <ul className="divide-y divide-[var(--admin-divider)]">
          {rows.map((b) => (
            <li key={b.id} className="flex items-center gap-3 px-4 py-2">
              <span className="min-w-0 flex-1">
                <span className="block text-sm font-semibold">
                  {iadeNo(b.no)} <span className="font-normal text-muted">· {t('iade.fisNo', { no: b.orderNo })}</span>
                </span>
                <span className="block text-xs text-muted [overflow-wrap:anywhere]">
                  {fmtTime(b.at)} · {t(`iade.neden.${b.reason as IadeNedeni}`)} · {b.exchange ? `${t('degisim.baslik')} ${degisimNo(b.exchange.no)}` : b.payments.map((p) => p.name).join(', ')}
                </span>
              </span>
              <span className="tabular text-sm font-semibold">{tl(b.total)}</span>
              <IconButton label={t(b.exchange ? 'degisim.fisYazdir' : 'iade.sonuc.yazdir')} onClick={() => void bas(b)}>
                <Printer className="size-4" />
              </IconButton>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}
