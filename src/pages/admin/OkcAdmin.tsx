import { useQuery, useQueryClient } from '@tanstack/react-query';
import { CheckCircle2, Copy, Landmark, Link2, Pencil, PlugZap, Printer, Radar, RotateCw, Save, ShieldCheck, Wand2, Webhook, XCircle } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Link } from 'react-router';
import type { DocKind } from '@shared/belge-turu';
import { tl } from '@shared/money';
import { type PavoKdvRet, pavoRetMetni, pavoyaOkunacak } from '@shared/pavo-kdv-ret';
import { Button } from '@/components/ui/Button';
import { confirmDialog, type ConfirmOptions } from '@/components/ui/Confirm';
import { Field, Input, Label, Toggle } from '@/components/ui/Field';
import { ErrorState, Notice, Skeleton } from '@/components/ui/misc';
import { UpdateCard } from '@/components/admin/UpdateCard';
import { Badge, Card, CARD, CODE, DefRow, PageHeader, Segmented, SetupNotes, TONE_SOFT } from '@/components/admin/ui';
import { printBankEodSlip } from '@/lib/after-payment';
import { errorMessage, get, post, put } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import type { BankEodSlip } from '@/lib/print';
import { useBoot } from '@/lib/boot';
import { cn } from '@/lib/cn';
import { copyText } from '@/lib/clipboard';
import { REMOTE } from '@/lib/remote';
import { t, useDilDegeri, useT, parcala } from '@/lib/dil';
import { tarihSaat } from '@/lib/rapor-bicim';
import { sunucuMetni } from '@/lib/sunucu-metni';
import { toast } from '@/lib/toast';
import { OkcBekleyenler } from './OkcBekleyen';
import { MealCardMap, PavoQuickSetup, TokenKabloCard, type TokenKabloStatus } from './OkcKurulum';
import { PavoAramaBildirimi, shortAddress } from './PavoArama';
import type { PavoCihazAramasi } from '@shared/types';
import type { ExternalMealPlan, MealPosPlan } from '@shared/yemek-karti';
import { type KisimRaporu, kisimOrani, type OranDurumu } from '@shared/okc-kisim';

interface PavoExchange {
  at: number;
  path: string;
  ok: boolean;
  errorCode: string | null;
  message: string | null;
  dataKeys: string[];
  /** Hatalı yanıtın tamamı, kişi ve kart bilgisi gizli (yoksa başarılı yanıt ya da eski sunucu) */
  yanit?: string;
}
/** Cihazın son banka gün sonu (sunucu `PavoEodRecord`); kör kasada tutarlar null */
interface PavoEod {
  at: number;
  trigger: 'otomatik' | 'elle';
  status: 'ok' | 'failed' | 'unknown' | 'running' | 'skipped';
  batchNo: string | null;
  deviceDateTime: string | null;
  grandTotalKurus: number | null;
  dayCardKurus: number | null;
  /** Kıyas önceki gün sonundan sonraki kart ödemeleriyleyse o gün sonunun batch no'su */
  dayCardSinceBatch?: string | null;
  /** Aynı günün önceki başarılı gün sonları (saklı kalır) */
  earlier: { batchNo: string | null; grandTotalKurus: number | null; at: number }[];
  acquirers: { name: string; count: number | null; totalKurus: number | null }[];
  errorCode: string | null;
  message: string | null;
  verifiedAt?: number | null;
  amountsHidden: boolean;
}
interface OkcStatus {
  provider: 'kapali' | 'tokenx' | 'tokenkablo' | 'pavo' | 'simulator';
  mode: 'anlik' | 'liste';
  sectionMap: Record<string, number>;
  operatorMethods: Record<string, string>;
  /** Pavo: cihazın ödeme aracı no'su → yemek kartı ödeme türü (yoksa eski sunucu) */
  pavoMediatorMethods?: Record<string, string>;
  /** Token kablolu: ödeme türü sepetle gider */
  tokenOdemeSecili?: boolean;
  /** Token kablolu: kablo takılınca kendiliğinden kurulum ve geçiş */
  tokenKabloOto?: boolean;
  /** Token kablolu köprüsünün durumu ve son kurulum (yoksa eski sunucu) */
  tokenKablo?: TokenKabloStatus;
  pavoAutoEod: boolean;
  /** Pavo: ödeme türü cihazda önceden seçili (yoksa eski sunucu: açık sayılır) */
  pavoOdemeSecili?: boolean;
  /** Pavo: banka gün sonu kâğıdı fiş yazıcısından da (yoksa eski sunucu); cihazın kendi slibi ayardan bağımsız */
  pavoEodFis?: boolean;
  /** Ödemeyi alınca cihaza gönder (kasada ödeme) */
  auto: boolean;
  active: { label: string; configured: boolean; capabilities: { instant: boolean; list: boolean; splitPayment: boolean; docKinds: DocKind[] } } | null;
  tokenx: { configured: boolean; terminalId: string | null; branchId: string | null; webhookUrl: string | null; webhookSecret: boolean };
  pavo: {
    configured: boolean;
    /** Bilgiler nereden: yönetimden girilen (`panel`) ya da eski kurulumun ayarlar dosyası (`dosya`) */
    source: 'panel' | 'dosya' | null;
    url: string | null;
    serial: string | null;
    paired: boolean;
    /** Kurulumun Pavo kimliği (salt okunur): `kurulum` ilk eşleştirmede üretildi, `eski` önceki kurulum, `dosya` ayarlar dosyası */
    fingerprint: string;
    fingerprintSource: 'dosya' | 'kurulum' | 'eski' | 'yok';
    certificate: string | null;
    busy: string | null;
    /** Ulaşılamayan cihazın ağda aranması (yoksa eski sunucu) */
    arama?: PavoCihazAramasi;
    exchanges: PavoExchange[];
    eod: PavoEod | null;
    /** Son "Bağlantıyı dene"de okunan ödeme araçları (yemek kartı eşlemesi için) */
    mediators?: { id: number | null; name: string | null }[];
  };
  lastError: { message: string; at: number } | null;
  /** Son hata: cihaz başka programla eşleşmiş (73/74); ekranda doğrudan "Yeniden eşleştir" */
  pairingLost: boolean;
  /** Cihaz dışında alınan yemek kartları ve fişin yolu (yoksa eski sunucu) */
  mealExternal?: Record<string, ExternalMealPlan>;
  /** POS'tan alınan yemek kartları ve yazarkasaya yolu: eşleme, araç ya da uygulama eksikse uyarı (yoksa eski sunucu) */
  mealPos?: Record<string, MealPosPlan>;
  /** KDV oranları ve cihazdaki kısımlar (yoksa eski sunucu) */
  kisim?: KisimRaporu;
  /** Pavo'nun reddettiği KDV oranları, kod 224 (yoksa eski sunucu) */
  kdvRet?: PavoKdvRet[];
}
interface TestResult {
  terminal: { terminalId?: string; branchId?: string; merchantId?: string; error?: string };
  sections: { sectionNo: number; name: string; taxPercent: number }[];
  suggestedSectionMap: Record<string, number>;
  terminals: { id: string; mode: number }[] | null;
}
interface PavoKdvGruplari {
  at: number;
  /** Listeyi veren uç; cihaz hiçbirini tanımadıysa null */
  yol: string | null;
  yanit: string;
}
interface PavoTest {
  ping: { ok: boolean; message: string | null };
  paired: boolean;
  pairingHint: string | null;
  mediators: { id: number | null; name: string | null }[];
  /** Cihaz yanıt verdi ama ödeme araçları tanınan biçimde gelmedi (alan adlarıyla) */
  mediatorsNote?: string | null;
}
/** Ağda arama: yanıt veren Pavo adresleri */
interface PavoFind {
  subnets: string[];
  scanned: number;
  candidates: { url: string; ok: boolean; message: string | null; unrecognized?: boolean }[];
  ms: number;
}
/**
 * Pavo bir KDV oranını reddetti (kod 224): kasanın bildiği (retler, son başarılı satış, geçen oranlar), sırayla yapılacaklar
 * ve Pavo'ya gönderilecek metin. Neden kesin yazılmaz. Ret bitince yalnız oranı geri alınmamış ürünler kalır
 */
function KdvRetKarti({ r, seri }: { r: PavoKdvRet; seri: string | null }) {
  const t = useT();
  const dil = useDilDegeri();
  const { oran } = r;
  const metin = pavoyaOkunacak(r, seri);
  const degisen = r.cevrilen.length > 0 && (
    <Notice tone="warn" title={t('yazarkasa.kdvRet.degisen', { sayi: r.cevrilen.length })} className="text-[13px]">
      <p>{r.cevrilen.map((p) => `${p.name} (%${p.kdvRate})`).join(', ')}</p>
      <p className="mt-1">{t(r.suruyor ? 'yazarkasa.kdvRet.degisenSurer' : 'yazarkasa.kdvRet.degisenBitti', { oran })}</p>
    </Notice>
  );
  if (!r.suruyor) return degisen || null;
  const satirlar: [string, string][] = [
    [t('yazarkasa.kdvRet.yanit'), r.cihazMesaji],
    [t('yazarkasa.kdvRet.ilk'), tarihSaat(r.ilkRet, dil)],
    [t('yazarkasa.kdvRet.sonBasarili', { oran }), r.sonBasarili != null ? tarihSaat(r.sonBasarili, dil) : t('yazarkasa.kdvRet.kayitYok')],
    ...(r.gecenOranlar.length ? ([[t('yazarkasa.kdvRet.gecen'), r.gecenOranlar.map((o) => `%${o}`).join(', ')]] as [string, string][]) : []),
    [t('yazarkasa.kdvRet.urun', { oran }), String(r.urunSayisi)],
  ];
  const kopyala = async () => {
    if (await copyText(metin, t('ui.kopyalanamadi'))) toast.ok(t('yazarkasa.kdvRet.kopyalandi'));
  };
  return (
    <Card title={t('yazarkasa.kdvRet.baslik', { oran })} subtitle={t('yazarkasa.kdvRet.alt')}>
      <div className="space-y-4">
        <dl className="grid gap-x-6 gap-y-2 text-sm sm:grid-cols-[auto_1fr]">
          {satirlar.map(([ad, deger]) => (
            <div key={ad} className="sm:contents">
              <dt className="text-[var(--admin-text-soft)]">{ad}</dt>
              <dd className="font-medium [overflow-wrap:anywhere]">{deger}</dd>
            </div>
          ))}
        </dl>
        <div>
          <h3 className="text-sm font-semibold">{t('yazarkasa.kdvRet.neYapmali')}</h3>
          <ol className="mt-1.5 list-decimal space-y-1.5 pl-5 text-sm text-[var(--admin-text-soft)]">
            {(['adim1', 'adim2'] as const).map((a) => (
              <li key={a}>{t(`yazarkasa.kdvRet.${a}`, { oran })}</li>
            ))}
          </ol>
          <p className="mt-2 text-sm text-[var(--admin-text-soft)]">{t('yazarkasa.kdvRet.gecici', { oran })}</p>
          <p className="mt-2 text-sm font-medium">{t('yazarkasa.kdvRet.oranNot')}</p>
        </div>
        {degisen}
        <div className="space-y-2">
          <h3 className="text-sm font-semibold">{t('yazarkasa.kdvRet.metin')}</h3>
          <p lang="tr" className="whitespace-pre-line rounded-[var(--r-tile)] bg-[var(--admin-surface-2)] p-3 text-[13px] leading-5 ring-1 ring-inset ring-[var(--admin-border)] [overflow-wrap:anywhere]">
            {metin}
          </p>
          <Button size="sm" variant="secondary" icon={<Copy className="size-4" />} onClick={() => void kopyala()}>
            {t('yazarkasa.kdvRet.kopyala')}
          </Button>
        </div>
      </div>
    </Card>
  );
}

/** Hatalı yanıtın tamamı ve kopyası: Pavo'nun teknik desteği cihazın hangi alanı istediğini buradan söyler */
function CihazYaniti({ x }: { x: Pick<PavoExchange, 'at' | 'path' | 'yanit'> & { errorCode?: string | null } }) {
  const t = useT();
  // Pavo Türkçe hizmet verir: kopyanın başlığı ekranın dilinden bağımsız Türkçedir
  const kopyala = async () => {
    const bas = `Pavo ${x.path} · ${tarihSaat(x.at, 'tr')}${x.errorCode ? ` · kod ${x.errorCode}` : ''}`;
    if (await copyText(`${bas}\n${x.yanit}`, t('ui.kopyalanamadi'))) toast.ok(t('yazarkasa.pavo.yanitKopyalandi'));
  };
  return (
    <div className="mt-1.5 space-y-2">
      <pre tabIndex={0} aria-label={t('yazarkasa.pavo.tamYanit', { yol: x.path })} className="tabular max-h-64 overflow-auto whitespace-pre-wrap rounded-[var(--r-tile)] bg-[var(--admin-surface-2)] p-3 font-mono text-xs leading-5 text-[var(--admin-text)] ring-1 ring-inset ring-[var(--admin-border)] [overflow-wrap:anywhere]">
        {x.yanit}
      </pre>
      <Button size="sm" variant="secondary" icon={<Copy className="size-4" />} onClick={() => void kopyala()}>
        {t('yazarkasa.pavo.yanitKopyala')}
      </Button>
    </div>
  );
}

type Provider = OkcStatus['provider'];
type Mode = OkcStatus['mode'];

/** Cihazda her zaman eşlenebilen oranlar; menüde başka bir oran varsa o da listelenir */
const RATES = ['1', '10', '20'];

const PROVIDER_LABEL: Record<Provider, string> = { get kapali() { return t('yazarkasa.saglayici.kapali'); }, get simulator() { return t('yazarkasa.saglayici.egitim'); }, get tokenkablo() { return t('yazarkasa.saglayici.kablo'); }, get tokenx() { return t('yazarkasa.saglayici.bulut'); }, pavo: 'Pavo' };
const MODE_LABEL: Record<Mode, string> = { get anlik() { return t('yazarkasa.mod.kasada'); }, get liste() { return t('yazarkasa.mod.masada'); } };
/** Ödeme yerinin anlamı; Token cihazında aynı mod ayrıca seçilir */
const MODE_HINT: Record<Mode, { what: string; token: string }> = {
  anlik: { get what() { return t('yazarkasa.mod.kasadaNe'); }, get token() { return t('yazarkasa.mod.kasadaToken'); } },
  liste: { get what() { return t('yazarkasa.mod.masadaNe'); }, get token() { return t('yazarkasa.mod.masadaToken'); } },
};
const DOC_LABEL: Record<Exclude<DocKind, 'belge'>, string> = { get okc_fis() { return t('yazarkasa.belge.mali'); }, get bilgi_fisi() { return t('yazarkasa.belge.bilgi'); }, get tahsilat_belgesi() { return t('yazarkasa.belge.tahsilat'); }, get yemek_karti_belgesi() { return t('yazarkasa.belge.yemekKarti'); }, get e_arsiv() { return t('yazarkasa.belge.eArsiv'); }, e_fatura: 'e-Fatura' };

/**
 * Bağlantı değişince sorulur: mali fiş buna bağlı. Kapatmak yıkıcı (kırmızı): adisyon cihaza gitmez, fişi kasiyer
 * yazarkasada elle keser; öteki seçimler bundan sonraki hesapların nereye gideceğini söyler
 */
const PROVIDER_CONFIRM: Record<Provider, ConfirmOptions> = {
  kapali: { get title() { return t('yazarkasa.onay.kapat.baslik'); }, get body() { return t('yazarkasa.onay.kapat.metin'); }, get confirmLabel() { return t('yazarkasa.onay.kapat.dugme'); }, tone: 'danger' },
  simulator: { get title() { return t('yazarkasa.onay.egitim.baslik'); }, get body() { return t('yazarkasa.onay.egitim.metin'); }, get confirmLabel() { return t('yazarkasa.onay.egitim.dugme'); }, tone: 'primary' },
  tokenx: { get title() { return t('yazarkasa.onay.bulut.baslik'); }, get body() { return t('yazarkasa.onay.bulut.metin'); }, get confirmLabel() { return t('yazarkasa.onay.bulut.dugme'); }, tone: 'primary' },
  tokenkablo: {
    get title() { return t('yazarkasa.onay.kablo.baslik'); },
    get body() { return t('yazarkasa.onay.kablo.metin'); },
    get confirmLabel() { return t('yazarkasa.onay.kablo.dugme'); },
    tone: 'primary',
  },
  pavo: {
    get title() { return t('yazarkasa.onay.pavo.baslik'); },
    get body() { return t('yazarkasa.onay.pavo.metin'); },
    get confirmLabel() { return t('yazarkasa.onay.pavo.dugme'); },
    tone: 'primary',
  },
};

/** Bağlantısı henüz olmayan markalar: neden ve üreticiden ne istenecek (docs/04-OKC.md'de ayrıntı) */
const OTHER_VENDORS: { name: string; channel: string; state: string }[] = [
  { name: 'Hugin', channel: 'Cloud Link (TSM)', get state() { return t('yazarkasa.marka.hugin'); } },
  { name: 'Ingenico', channel: 'GMP-3 DLL (Windows)', get state() { return t('yazarkasa.marka.ingenico'); } },
  { name: 'Verifone, Inpos, Profilo, PayGo, Vera', get channel() { return t('yazarkasa.marka.tsm'); }, get state() { return t('yazarkasa.marka.belgeYok'); } },
];

/** Hesabın cihaza gidişi, sırasıyla ("Nasıl çalışır" kartı) */
const STEPS = ['yazarkasa.adimlar.gonder', 'yazarkasa.adimlar.ode', 'yazarkasa.adimlar.sonuc', 'yazarkasa.adimlar.iptal'] as const;

/** Kayıtlı adresteki cihazın sertifikası eşleştirmedekinden farklı: eşleştirme saklı ama geçmez, yenilenmeli */
const eslesmeYenile = (s: OkcStatus) => s.pavo.arama?.sonuc === 'sertifika';

/**
 * Pavo cihazının adresi ve seri numarası (yönetimden; ayarlar dosyasına gerek yok). "Cihazı ağda ara" kasanın ağında
 * Pavo'nun REST portunu açık tutan ve yanıt veren cihazları listeler, dokununca adres alana yazılır. Aynı cihazın yalnız
 * adresi değiştiyse eşleştirme kalır; başka seri no'da sıfırlanır (sunucu) ve sıradaki adım "Eşleştir"
 */
function PavoDeviceForm({ s, onCancel }: { s: OkcStatus; onCancel?: () => void }) {
  const t = useT();
  const dil = useDilDegeri();
  const qc = useQueryClient();
  const [address, setAddress] = useState(() => shortAddress(s.pavo.url));
  const [serial, setSerial] = useState(s.pavo.serial ?? '');
  const [doing, setDoing] = useState<'save' | 'find' | null>(null);
  const [found, setFound] = useState<(PavoFind & { serial: boolean }) | null>(null);
  const [error, setError] = useState<{ field: 'address' | 'serial' | null; message: string } | null>(null);

  const save = async () => {
    if (doing) return;
    if (!address.trim()) return setError({ field: 'address', message: t('yazarkasa.pavo.adresGerekli') });
    if (!serial.trim()) return setError({ field: 'serial', message: t('yazarkasa.pavo.seriGerekli') });
    setDoing('save');
    setError(null);
    try {
      const next = await put<OkcStatus>('/okc/pavo', { address, serial });
      qc.setQueryData(['okc', 'status'], next);
      toast.ok(!next.pavo.paired || eslesmeYenile(next) ? t('yazarkasa.pavo.cihazKaydedildi') : next.pavo.url !== s.pavo.url ? t('yazarkasa.pavo.adresKaydedildi') : t('yazarkasa.pavo.bilgiKaydedildi'));
      onCancel?.();
    } catch (e) {
      const code = (e as { code?: string | null }).code;
      setError({ field: code === 'pavo_address' ? 'address' : code === 'pavo_serial' ? 'serial' : null, message: errorMessage(e) });
    } finally {
      setDoing(null);
      void qc.invalidateQueries({ queryKey: ['okc', 'status'] });
    }
  };
  const find = async () => {
    if (doing) return;
    setDoing('find');
    setFound(null);
    try {
      // Seri no yazıldıysa cihaz onu denetler: hangi cihazın bu olduğu listede görünür
      const r = await post<PavoFind>('/okc/pavo/find', { serial: serial.trim() || null });
      setFound({ ...r, serial: !!serial.trim() });
      // Tek cihaz bulunduysa adresi kendiliğinden yazar; birden çoksa kasiyer seçer
      const match = r.candidates.filter((c) => c.ok);
      const pick = r.candidates.length === 1 ? r.candidates[0] : match.length === 1 ? match[0] : null;
      if (pick) setAddress(shortAddress(pick.url));
    } catch (e) {
      toast.err(errorMessage(e));
    } finally {
      setDoing(null);
    }
  };

  return (
    <form
      className="max-w-2xl space-y-4"
      onSubmit={(e) => {
        e.preventDefault();
        void save();
      }}
    >
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label={t('yazarkasa.pavo.adres')} hint={t('yazarkasa.pavo.adresNot')} error={error?.field === 'address' ? error.message : null}>
          <Input value={address} onChange={(e) => setAddress(e.target.value)} placeholder="192.168.1.50" inputMode="url" autoCapitalize="none" spellCheck={false} className="tabular" />
        </Field>
        <Field label={t('yazarkasa.pavo.seri')} hint={t('yazarkasa.pavo.seriNotUzun')} error={error?.field === 'serial' ? error.message : null}>
          <Input value={serial} onChange={(e) => setSerial(e.target.value.toUpperCase())} placeholder="PAV860…" autoCapitalize="characters" spellCheck={false} className="tabular" />
        </Field>
      </div>
      {error && !error.field && (
        <Notice tone="danger" className="text-[13px] [overflow-wrap:anywhere]">
          {error.message}
        </Notice>
      )}
      {found && (
        <div className="space-y-2 rounded-[var(--r-tile)] bg-[var(--admin-surface-2)] p-4 ring-1 ring-inset ring-[var(--admin-border)]">
          {found.candidates.length ? (
            <>
              <p className="text-xs font-medium text-[var(--admin-text-mute)]">{t('yazarkasa.pavo.agdaki')}</p>
              <ul className="divide-y divide-[var(--admin-divider)]">
                {found.candidates.map((c) => (
                  <li key={c.url} className="flex flex-wrap items-center gap-2.5 py-1.5">
                    <span className="min-w-0 flex-1 text-sm">
                      <span className="tabular block font-medium text-[var(--admin-text)] [overflow-wrap:anywhere]">{shortAddress(c.url)}</span>
                      {/* Seri no yazılıysa cihaz onu denetledi: tutuyorsa onay, tutmuyorsa cihazın sözü */}
                      {c.unrecognized ? (
                        <span className="block text-xs text-[var(--admin-text-mute)]">{t('yazarkasa.pavo.secDogrula', { cihaz: sunucuMetni(dil, c.message) ?? '' })}</span>
                      ) : found.serial && (
                        <span className={cn('block text-xs', c.ok ? 'text-[var(--admin-success)]' : 'text-[var(--admin-text-mute)]')}>
                          {c.ok ? t('yazarkasa.pavo.seriTutuyor') : t('yazarkasa.pavo.cihazSozu', { ek: c.message ? sunucuMetni(dil, c.message) : t('yazarkasa.pavo.seriTutmuyor') })}
                        </span>
                      )}
                    </span>
                    <Button size="sm" variant="soft" onClick={() => setAddress(shortAddress(c.url))} disabled={shortAddress(c.url) === address.trim()}>
                      {shortAddress(c.url) === address.trim() ? t('yazarkasa.pavo.secildi') : t('yazarkasa.pavo.bunuKullan')}
                    </Button>
                  </li>
                ))}
              </ul>
            </>
          ) : (
            <p className="text-sm text-[var(--admin-text-soft)]">
              {found.scanned
                ? t('yazarkasa.pavo.bulunamadi', { join: found.subnets.join(', ') })
                : t('yazarkasa.pavo.agYok')}
            </p>
          )}
        </div>
      )}
      <div className="flex flex-wrap gap-2 max-sm:[&>*]:grow">
        <Button type="submit" variant="primary" icon={<Save className="size-4" />} loading={doing === 'save'} disabled={!!doing && doing !== 'save'}>
          {t('ayarlar.kaydet')}
        </Button>
        <Button icon={<Radar className="size-4" />} loading={doing === 'find'} disabled={!!doing && doing !== 'find'} onClick={() => void find()}>
          {t('yazarkasa.pavo.agdaAra')}
        </Button>
        {onCancel && (
          <Button variant="ghost" disabled={!!doing} onClick={onCancel}>
            {t('ayarlar.vazgec')}
          </Button>
        )}
      </div>
      {doing === 'find' && <p className="text-xs text-muted">{t('yazarkasa.pavo.taraniyor')}</p>}
    </form>
  );
}

/** Pavo kurulumu: cihazın kendi ayarları (Pavo seçiliyse kartının altında; bilgiler eksikse açık) */
function PavoSetup({ open }: { open?: boolean }) {
  const t = useT();
  return (
    <SetupNotes open={open}>
      <p>
        {t('yazarkasa.pavo.kurulum1')}
      </p>
      <p>
        {parcala(t('yazarkasa.pavo.kurulum2'), { kod: <code className={CODE}>docs/04-YAZARKASA.md</code> })}
      </p>
    </SetupNotes>
  );
}

/** Token kurulumu: Token seçiliyse kartının hemen altında (eksikse açık), değilse sayfa sonunda kapalı */
function TokenSetup({ open }: { open?: boolean }) {
  const t = useT();
  return (
    <SetupNotes open={open}>
      <p>
        {parcala(t('yazarkasa.token.kurulum1'), { bag: <Link to="/yonetim/baglanti-bilgileri" className="font-semibold text-[var(--admin-primary-ink)] underline underline-offset-2">
          {t('yazarkasa.token.baglantiBilgileri')}
        </Link> })}
      </p>
      <p>
        {parcala(t('yazarkasa.token.kurulum2'), { kod: <code className={CODE}>docs/04-YAZARKASA.md</code> })}
      </p>
    </SetupNotes>
  );
}

const EOD_BADGE: Record<PavoEod['status'], { tone: 'success' | 'danger' | 'warning' | 'info' | 'neutral'; label: string }> = {
  ok: { tone: 'success', get label() { return t('yazarkasa.bankaGunSonu.durum.alindi'); } },
  failed: { tone: 'danger', get label() { return t('yazarkasa.bankaGunSonu.durum.alinamadi'); } },
  unknown: { tone: 'warning', get label() { return t('yazarkasa.bankaGunSonu.durum.belirsiz'); } },
  running: { tone: 'info', get label() { return t('yazarkasa.bankaGunSonu.durum.suruyor'); } },
  skipped: { tone: 'neutral', get label() { return t('yazarkasa.bankaGunSonu.durum.atlandi'); } },
};

/**
 * Pavo banka gün sonu: cihaz bankalardaki kart işlemlerini kapatır (batch). Son sonuç (durum, batch, cihaz saati,
 * toplam ve banka satırları), gün kapanınca otomatik alma anahtarı, elle alma ve doğrulama. Tutarlar kör kasada gelmez
 */
function PavoEodCard({ s, onAuto, savingAuto, onFis, savingFis }: { s: OkcStatus; onAuto: (v: boolean) => void; savingAuto: boolean; onFis: (v: boolean) => void; savingFis: boolean }) {
  const t = useT();
  const dil = useDilDegeri();
  const qc = useQueryClient();
  const [running, setRunning] = useState<'eod' | 'verify' | 'reprint' | null>(null);
  const boot = useBoot();
  const canReprint = useAuth((a) => !!a.me?.permissions.includes('kasa.gun'));
  const eod = s.pavo.eod;
  const ready = s.pavo.configured && s.pavo.paired;

  // Kayıt kâğıdı ilk soran ekrana verildiği anda "basıldı" sayılır: yazıcı kapalıysa ya da kâğıt bittiyse buradan
  const reprint = async () => {
    if (running) return;
    setRunning('reprint');
    try {
      const { slip } = await post<{ slip: BankEodSlip }>('/okc/eod/slip', { again: true });
      await printBankEodSlip(boot, slip);
      toast.ok(t('yazarkasa.bankaGunSonu.kagitGonderildi'));
    } catch (e) {
      toast.err(errorMessage(e));
    } finally {
      setRunning(null);
    }
  };

  const run = async (what: 'eod' | 'verify') => {
    if (running) return;
    if (
      what === 'eod' &&
      !(await confirmDialog({
        title: t('yazarkasa.bankaGunSonu.onay'),
        body: t('yazarkasa.bankaGunSonu.onayMetni'),
        confirmLabel: t('yazarkasa.bankaGunSonu.onayDugme'),
        tone: 'primary',
      }))
    )
      return;
    setRunning(what);
    try {
      if (what === 'eod') {
        await post('/okc/eod', {});
        toast.ok(t('yazarkasa.bankaGunSonu.alindi'));
      } else {
        // Değişen sonuç ya "alındı" (cihazda bulundu) ya da "alınmamış" (yeniden denenmeli)
        const r = await post<{ changed: boolean; message: string; record: Pick<PavoEod, 'status'> | null }>('/okc/eod/verify', {});
        if (!r.changed) toast.info(sunucuMetni(dil, r.message));
        else if (r.record?.status === 'ok') toast.ok(sunucuMetni(dil, r.message));
        else toast.warn(sunucuMetni(dil, r.message));
      }
    } catch (e) {
      toast.err(errorMessage(e));
    } finally {
      setRunning(null);
      void qc.invalidateQueries({ queryKey: ['okc', 'status'] });
    }
  };

  const badge = eod ? EOD_BADGE[eod.status] : null;
  const diff = eod && eod.status === 'ok' && eod.grandTotalKurus != null && eod.dayCardKurus != null ? eod.grandTotalKurus - eod.dayCardKurus : 0;
  return (
    <Card
      title={t('yazarkasa.bankaGunSonu.baslik')}
      actions={
        badge ? (
          <Badge tone={badge.tone} dot>
            {badge.label}
          </Badge>
        ) : undefined
      }
      bodyClassName="space-y-4 text-sm"
    >
      <p className="text-muted">{t('yazarkasa.bankaGunSonu.aciklama')}</p>
      {eod ? (
        <div className="max-w-2xl">
          <DefRow label={t('yazarkasa.bankaGunSonu.sonDeneme')}>
            {tarihSaat(eod.at, dil)} · {eod.trigger === 'elle' ? t('yazarkasa.tetikElle') : t('yazarkasa.bankaGunSonu.kendiliginden')}
          </DefRow>
          {eod.batchNo && (
            <DefRow label={t('yazarkasa.bankaGunSonu.batch')}>
              <span className="tabular">{eod.batchNo}</span>
            </DefRow>
          )}
          {eod.deviceDateTime && (
            <DefRow label={t('yazarkasa.bankaGunSonu.cihazSaati')}>
              <span className="tabular">{eod.deviceDateTime}</span>
            </DefRow>
          )}
          {eod.status === 'ok' && (eod.grandTotalKurus != null || eod.amountsHidden) && (
            <DefRow label={t('yazarkasa.bankaGunSonu.toplam')}>{eod.amountsHidden ? <span className="font-normal text-[var(--admin-text-mute)]">{t('yazarkasa.bankaGunSonu.gizli')}</span> : <span className="tabular">{tl(eod.grandTotalKurus!)}</span>}</DefRow>
          )}
          {diff !== 0 && (
            <DefRow label={eod.dayCardSinceBatch ? t('yazarkasa.bankaGunSonu.kartSonrasi', { dayCardSinceBatch: eod.dayCardSinceBatch }) : t('yazarkasa.bankaGunSonu.kartToplami')}>
              <span className="tabular">{tl(eod.dayCardKurus!)}</span>
            </DefRow>
          )}
          {eod.earlier.length > 0 && (
            <DefRow label={t('yazarkasa.bankaGunSonu.oncekiler')}>
              <span className="tabular">{eod.earlier.map((b) => b.batchNo ?? t('yazarkasa.bankaGunSonu.batchYok')).join(', ')}</span>
            </DefRow>
          )}
        </div>
      ) : (
        <p className="text-muted">{t('yazarkasa.bankaGunSonu.yok')}</p>
      )}
      {eod && eod.status === 'ok' && eod.acquirers.length > 0 && (
        <div>
          <p className="text-xs font-medium text-[var(--admin-text-mute)]">{t('yazarkasa.bankaGunSonu.bankalar')}</p>
          <ul className="mt-1 max-w-md divide-y divide-[var(--admin-divider)]">
            {eod.acquirers.map((a, i) => (
              <li key={`${a.name}-${i}`} className="flex items-center gap-2.5 py-1.5">
                <span className="min-w-0 flex-1 truncate text-[var(--admin-text)]">{a.name}</span>
                {a.count != null && <span className="shrink-0 text-xs tabular-nums text-[var(--admin-text-mute)]">{t('yazarkasa.bankaGunSonu.islem', { count: a.count })}</span>}
                {a.totalKurus != null && <span className="shrink-0 tabular-nums font-medium text-[var(--admin-text)]">{tl(a.totalKurus)}</span>}
              </li>
            ))}
          </ul>
        </div>
      )}
      {diff !== 0 && (
        <Notice tone="warn" title={t('yazarkasa.bankaGunSonu.fark')} className="text-[13px]">
          {t('yazarkasa.bankaGunSonu.farkNot')}
        </Notice>
      )}
      {eod && eod.status !== 'ok' && eod.message && (
        <Notice tone={eod.status === 'failed' ? 'danger' : eod.status === 'unknown' ? 'warn' : 'info'} title={eod.status === 'unknown' ? t('yazarkasa.bankaGunSonu.onceDogrula') : undefined} className="text-[13px] [overflow-wrap:anywhere]">
          {sunucuMetni(dil, eod.message)}
        </Notice>
      )}
      <div className="max-w-2xl border-t border-[var(--admin-divider)] pt-4">
        <Toggle
          block
          checked={s.pavoAutoEod}
          disabled={savingAuto}
          onChange={onAuto}
          label={t('yazarkasa.bankaGunSonu.oto')}
          hint={t('yazarkasa.bankaGunSonu.otoNot')}
        />
        {s.pavoEodFis !== undefined && (
          <Toggle
            block
            className="mt-3"
            checked={s.pavoEodFis}
            disabled={savingFis}
            onChange={onFis}
            label={t('yazarkasa.bankaGunSonu.fis')}
            hint={t('yazarkasa.bankaGunSonu.fisNot')}
          />
        )}
      </div>
      <div className="flex flex-wrap gap-2 border-t border-[var(--admin-divider)] pt-4 max-sm:[&>*]:grow">
        <Button icon={<Landmark className="size-4" />} loading={running === 'eod'} disabled={!ready || !!running || !!s.pavo.busy} onClick={() => void run('eod')}>
          {t('yazarkasa.bankaGunSonu.al')}
        </Button>
        <Button icon={<ShieldCheck className="size-4" />} loading={running === 'verify'} disabled={!ready || !!running || !!s.pavo.busy} onClick={() => void run('verify')}>
          {t('yazarkasa.bankaGunSonu.dogrula')}
        </Button>
        {canReprint && eod?.status === 'ok' && eod.batchNo && (
          <Button icon={<Printer className="size-4" />} loading={running === 'reprint'} disabled={!!running} onClick={() => void reprint()}>
            {t('yazarkasa.bankaGunSonu.yenidenBas')}
          </Button>
        )}
      </div>
      {running === 'eod' ? (
        <p className="text-xs text-muted">{t('yazarkasa.bankaGunSonu.baglaniyor')}</p>
      ) : (
        !ready && <p className="text-xs text-muted">{t('yazarkasa.bankaGunSonu.eslesmeGerek')}</p>
      )}
    </Card>
  );
}

const ORAN_ROZET: Record<OranDurumu, { tone: 'success' | 'info' | 'warning' | 'danger'; label: string }> = {
  tamam: { tone: 'success', get label() { return t('yazarkasa.kisim.durum.esli'); } },
  eslenecek: { tone: 'info', get label() { return t('yazarkasa.kisim.durum.satista'); } },
  cihazda_yok: { tone: 'danger', get label() { return t('yazarkasa.kisim.durum.yok'); } },
  eslesmiyor: { tone: 'warning', get label() { return t('yazarkasa.kisim.durum.celisiyor'); } },
  eslenmemis: { tone: 'warning', get label() { return t('yazarkasa.kisim.durum.eslenmedi'); } },
  pavo_yok: { tone: 'danger', get label() { return t('yazarkasa.kisim.durum.pavo'); } },
};

/**
 * Cihazın bildirdiği kısımlar (no, ad, oran) ve menüde kullanılan her oranın durumu: cihazda karşılığı olmayan oran
 * satıştan önce görülür (kaç ürün, ilk üçü, ne yapılacağı)
 */
function KisimDurumu({ kisim }: { kisim: KisimRaporu }) {
  const t = useT();
  const dil = useDilDegeri();
  return (
    <div className="space-y-3">
      {kisim.issues.map((r) => (
        <Notice key={r.rate} tone={r.state === 'cihazda_yok' ? 'danger' : 'warn'} title={t('yazarkasa.kisim.kdv', { rate: r.rate })} className="text-[13px] [overflow-wrap:anywhere]">
          {sunucuMetni(dil, r.message)}
        </Notice>
      ))}
      <div className="grid grid-cols-1 gap-3 lg:grid-cols-2 [&>*]:min-w-0">
        <div className="rounded-[var(--r-tile)] bg-[var(--admin-surface-2)] p-4 ring-1 ring-inset ring-[var(--admin-border)]">
          <p className="text-xs font-medium text-[var(--admin-text-mute)] [overflow-wrap:anywhere]">
            {t('yazarkasa.kisim.cihazdaki', { ek: kisim.readAt ? ` · ${tarihSaat(kisim.readAt, dil)}` : '' })}
          </p>
          {kisim.sections ? (
            <ul className="mt-1 divide-y divide-[var(--admin-divider)]">
              {kisim.sections.map((x) => (
                <li key={x.sectionNo} className="flex items-center gap-2.5 py-1.5 text-sm">
                  <span className="grid size-6 shrink-0 place-items-center rounded-[var(--r-chip)] bg-[var(--admin-surface)] text-xs font-semibold tabular-nums text-[var(--admin-text-soft)] ring-1 ring-inset ring-[var(--admin-border)]">{x.sectionNo}</span>
                  <span className="min-w-0 flex-1 truncate text-[var(--admin-text)]">{x.name}</span>
                  <span className="shrink-0 tabular-nums text-[var(--admin-text-mute)]">{kisimOrani(x.taxPercent) == null ? t('yazarkasa.kisim.oranOkunamadi', { taxPercent: x.taxPercent }) : t('yazarkasa.oran', { oran: kisimOrani(x.taxPercent)! })}</span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="mt-1 text-sm text-[var(--admin-text-soft)]">
              {kisim.provider === 'simulator' ? t('yazarkasa.kisim.egitim') : t('yazarkasa.kisim.okunmadi')}
            </p>
          )}
        </div>
        <div className="rounded-[var(--r-tile)] bg-[var(--admin-surface-2)] p-4 ring-1 ring-inset ring-[var(--admin-border)]">
          <p className="text-xs font-medium text-[var(--admin-text-mute)]">{t('yazarkasa.kisim.menudeki')}</p>
          {kisim.rates.length ? (
            <ul className="mt-1 divide-y divide-[var(--admin-divider)]">
              {kisim.rates.map((r) => (
                <li key={r.rate} className="flex items-center gap-2.5 py-1.5 text-sm">
                  <span className="w-10 shrink-0 font-semibold tabular-nums text-[var(--admin-text)]">{t('yazarkasa.oran', { oran: r.rate })}</span>
                  <span className="min-w-0 flex-1 truncate text-[var(--admin-text-soft)]">
                    {r.products ? t('yazarkasa.kisim.urun', { products: r.products }) : ''}
                    {r.service ? t('yazarkasa.kisim.servis', { ek: r.products ? ' · ' : '' }) : ''}
                    {r.section != null && r.state !== 'pavo_yok' ? t('yazarkasa.kisim.no', { section: r.section, ek: r.sectionName ? ` ${r.sectionName}` : '' }) : ''}
                  </span>
                  <Badge tone={ORAN_ROZET[r.state].tone}>{ORAN_ROZET[r.state].label}</Badge>
                </li>
              ))}
            </ul>
          ) : (
            <p className="mt-1 text-sm text-[var(--admin-text-soft)]">{t('yazarkasa.kisim.urunYok')}</p>
          )}
        </div>
      </div>
    </div>
  );
}

export default function OkcAdmin() {
  const t = useT();
  const dil = useDilDegeri();
  const boot = useBoot();
  const qc = useQueryClient();
  const status = useQuery({ queryKey: ['okc', 'status'], queryFn: () => get<OkcStatus>('/okc/status') });
  const [map, setMap] = useState<Record<string, string>>({});
  // Elle değiştirilen eşleme sunucudan gelen yenilemeyle (bağlantı ya da ödeme yeri kaydı, canlı akış) ezilmez
  const [mapDirty, setMapDirty] = useState(false);
  const [test, setTest] = useState<TestResult | null>(null);
  const [pavoTest, setPavoTest] = useState<PavoTest | null>(null);
  const [kdvGrup, setKdvGrup] = useState<PavoKdvGruplari | null>(null);
  // Ayar kaydı (bağlantı, ödeme yeri, eşleme) ile Token'a giden istek (deneme, webhook) ayrı izlenir: bulut yanıt
  // vermezse deneme 10–40 sn sürer, o arada bağlantıyı kapatmak ya da eşlemeyi kaydetmek beklemez, dokunuş yutulmaz
  const [saving, setSaving] = useState<'map' | 'provider' | 'mode' | 'eod' | 'auto' | 'secili' | 'fis' | 'oto' | null>(null);
  const [checking, setChecking] = useState<'test' | 'webhook' | 'pair' | 'kisim' | 'kur' | 'kdvGrup' | null>(null);
  // Pavo'nun adresi ve seri no'su kayıtlıyken form kapalı durur; "Adresi değiştir" açar
  const [editDevice, setEditDevice] = useState(false);
  // "Bu adresi kullan"a basılan adres (kayıt sürerken)
  const [kullanilan, setKullanilan] = useState<string | null>(null);

  useEffect(() => {
    if (status.data && !mapDirty) setMap(Object.fromEntries(Object.entries(status.data.sectionMap).map(([k, v]) => [k, String(v)])));
  }, [status.data, mapDirty]);

  const editMap = (next: Record<string, string>) => {
    setMap(next);
    setMapDirty(true);
  };
  /** Ayar kaydı: sunucu güncel durumu döndürür, ekran onunla hemen güncellenir (seçim bir an eski değerde kalmaz) */
  const save = async (body: Record<string, unknown>, done = t('yazarkasa.kaydedildi')) => {
    try {
      const next = await put<OkcStatus>('/okc/settings', body);
      qc.setQueryData(['okc', 'status'], next);
      toast.ok(done);
      void qc.invalidateQueries({ queryKey: ['okc'] });
      void qc.invalidateQueries({ queryKey: ['bootstrap'] });
      return true;
    } catch (e) {
      toast.err(errorMessage(e));
      return false;
    }
  };
  const saveMap = async () => {
    if (saving) return;
    setSaving('map');
    if (await save({ sectionMap: Object.fromEntries(Object.entries(map).filter(([, v]) => v).map(([k, v]) => [k, Number(v)])) }, t('yazarkasa.kisim.kaydedildi'))) setMapDirty(false);
    setSaving(null);
  };
  const registerWebhook = async () => {
    setChecking('webhook');
    try {
      const r = await post<{ url: string }>('/okc/webhook/register');
      toast.ok(t('yazarkasa.token.webhookKaydedildi', { url: r.url }));
    } catch (e) {
      toast.err(errorMessage(e));
    } finally {
      setChecking(null);
    }
  };
  /** Token: cihazın kısımlarını şimdi okur ve eşlemeyi kurar (servis kısım tanımladıktan sonra) */
  const rereadSections = async () => {
    if (checking) return;
    setChecking('kisim');
    try {
      const r = await post<{ applied: string[]; status: OkcStatus }>('/okc/kisimlar/oku');
      qc.setQueryData(['okc', 'status'], r.status);
      setMapDirty(false);
      toast.ok(r.applied.length ? t('yazarkasa.kisim.okundu', { join: sunucuMetni(dil, r.applied.join('; ')) }) : t('yazarkasa.kisim.okunduUygun'));
    } catch (e) {
      toast.err(errorMessage(e));
    } finally {
      setChecking(null);
      void qc.invalidateQueries({ queryKey: ['okc'] });
    }
  };
  /** Token kablolu: "Kurulumu yap" (Token kablolu kartındakiyle aynı iş; adımlar o kartta) */
  const runSetup = async () => {
    if (checking) return;
    setChecking('kur');
    try {
      await post('/okc/token-kablo/kur');
      toast.info(t('yazarkasa.kablo.kurulumBasladi'));
    } catch (e) {
      toast.err(errorMessage(e));
    } finally {
      setChecking(null);
      void qc.invalidateQueries({ queryKey: ['okc'] });
    }
  };
  const runTest = async () => {
    setChecking('test');
    try {
      const r = await post<TestResult>('/okc/test');
      setTest(r);
      toast.ok(t('yazarkasa.token.calisiyor'));
    } catch (e) {
      toast.err(errorMessage(e));
    } finally {
      setChecking(null);
    }
  };
  /** Pavo: deneme ve eşleştirme cihaza gider; bitince durum (son yanıtlar) yenilenir */
  const runPavo = async (what: 'test' | 'pair') => {
    if (checking) return;
    setChecking(what);
    try {
      if (what === 'pair') {
        await post('/okc/pair');
        toast.ok(t('yazarkasa.pavo.eslestirildiBildirim'));
        setPavoTest(null);
      } else {
        const r = await post<PavoTest>('/okc/test');
        setPavoTest(r);
        if (r.paired) toast.ok(t('yazarkasa.pavo.calisiyor'));
        else toast.warn(t('yazarkasa.pavo.eslesmeGerekli'));
      }
    } catch (e) {
      toast.err(errorMessage(e));
    } finally {
      setChecking(null);
      void qc.invalidateQueries({ queryKey: ['okc', 'status'] });
    }
  };

  /** Cihazın KDV grupları: yalnız okur, gelen yanıt olduğu gibi gösterilir */
  const kdvGruplariniOku = async () => {
    if (checking) return;
    setChecking('kdvGrup');
    try {
      setKdvGrup(await post<PavoKdvGruplari>('/okc/pavo/kdv-gruplari'));
    } catch (e) {
      toast.err(errorMessage(e));
    } finally {
      setChecking(null);
      void qc.invalidateQueries({ queryKey: ['okc', 'status'] });
    }
  };

  /** Ağda bulunan adres (kasa kendiliğinden geçemedi): seri no aynı kalır */
  const bulunaniKullan = async (serial: string, address: string) => {
    if (kullanilan) return;
    setKullanilan(address);
    try {
      const next = await put<OkcStatus>('/okc/pavo', { address, serial });
      qc.setQueryData(['okc', 'status'], next);
      toast.ok(next.pavo.paired && !eslesmeYenile(next) ? t('yazarkasa.pavo.adresKaydedildi') : t('yazarkasa.pavo.cihazKaydedildi'));
    } catch (e) {
      toast.err(errorMessage(e));
    } finally {
      setKullanilan(null);
      void qc.invalidateQueries({ queryKey: ['okc'] });
    }
  };

  const header = <PageHeader title={t('yonetim.bolum.yazarkasa.ad')} description={t('yazarkasa.aciklama')} />;
  if (!status.data)
    return (
      <div className="space-y-4">
        {header}
        {status.isError ? (
          <ErrorState className={CARD} title={t('yazarkasa.alinamadi')} error={status.error} onRetry={() => void status.refetch()} retrying={status.isFetching} />
        ) : (
          <div role="status" aria-label={t('ui.yukleniyor')} className="space-y-4">
            <Skeleton className="h-40 rounded-[var(--r-card)]" />
            <Skeleton className="h-28 rounded-[var(--r-card)]" />
          </div>
        )}
      </div>
    );
  const s = status.data;
  const kdvRet = s.kdvRet ?? [];
  // Süren ret kendi kartında yazar: aynı söz "Son hata"da yinelenmez
  const sonHata = kdvRet.some((r) => r.suruyor) && pavoRetMetni(s.lastError?.message) ? null : s.lastError;

  // Bağlantı tek dokunuşla değişmez: sorulur, istek sürerken seçim kilitli (ikinci dokunuş ikinci istek göndermez).
  // Token denemesi ve webhook kaydı kilitlemez: bulut yanıt vermezken de bağlantı kapatılabilir
  const setProvider = async (v: Provider) => {
    if (v === s.provider || saving) return;
    if (!(await confirmDialog(PROVIDER_CONFIRM[v]))) return;
    setSaving('provider');
    await save({ provider: v }, v === 'kapali' ? t('yazarkasa.baglantiKapandi') : t('yazarkasa.baglantiSecildi', { PROVIDER_LABEL: PROVIDER_LABEL[v] }));
    setSaving(null);
  };
  const setMode = async (v: Mode) => {
    if (v === s.mode || saving) return;
    setSaving('mode');
    await save({ mode: v }, t('yazarkasa.odemeYeriSecildi', { MODE_LABEL: MODE_LABEL[v] }));
    setSaving(null);
  };
  const setAuto = async (v: boolean) => {
    if (v === s.auto || saving) return;
    setSaving('auto');
    await save({ auto: v }, v ? t('yazarkasa.oto.acildi') : t('yazarkasa.oto.kapandi'));
    setSaving(null);
  };
  const setSecili = async (v: boolean) => {
    if (saving) return;
    setSaving('secili');
    await save(s.provider === 'tokenkablo' ? { tokenOdemeSecili: v } : { pavoOdemeSecili: v }, v ? t('yazarkasa.secili.acildi') : t('yazarkasa.secili.kapandi'));
    setSaving(null);
  };
  const setOto = async (v: boolean) => {
    if (saving) return;
    setSaving('oto');
    await save({ tokenKabloOto: v }, v ? t('yazarkasa.kablo.otoAcildi') : t('yazarkasa.kablo.otoKapandi'));
    setSaving(null);
  };
  const setEodFis = async (v: boolean) => {
    if (v === s.pavoEodFis || saving) return;
    setSaving('fis');
    // Cihaz kendi slibini ayardan bağımsız basar: ayar yalnız fiş yazıcısının kâğıdını açıp kapatır
    await save({ pavoEodFis: v }, v ? t('yazarkasa.bankaGunSonu.fisAcildi') : t('yazarkasa.bankaGunSonu.fisKapandi'));
    setSaving(null);
  };
  const setAutoEod = async (v: boolean) => {
    if (v === s.pavoAutoEod || saving) return;
    setSaving('eod');
    await save({ pavoAutoEod: v }, v ? t('yazarkasa.bankaGunSonu.otoAcildi') : t('yazarkasa.bankaGunSonu.otoKapandi'));
    setSaving(null);
  };
  // Ayarlar sırayla kaydedilir: biri kaydedilirken iki ray da soluk ve kilitli (dokunuş sessizce yutulmaz, kilit görünür)
  const locked = (key: 'provider' | 'mode') => ({ 'aria-busy': saving === key || undefined, className: cn('transition-opacity duration-150', saving && 'pointer-events-none opacity-60') });

  const caps = s.active
    ? [
        s.active.capabilities.instant && t('yazarkasa.mod.kasada'),
        s.active.capabilities.list && t('yazarkasa.mod.masada'),
        s.active.capabilities.splitPayment && t('yazarkasa.bolunmusOdeme'),
        ...s.active.capabilities.docKinds.map((d) => d !== 'belge' && DOC_LABEL[d]),
      ].filter((x): x is string => !!x)
    : [];

  // Menüde kullanılan oranlar (küçükten büyüğe) cihazda eşlenmeli: eşlenmeyen oranlı hesap kasada gönderilemez
  // %0 da: kısmı yoksa o ürünlü hesap da gönderilemez (uyarı kartta). Eşlenmemiş oran kaydı engellemez: cihazda
  // karşılığı olmayan orana kısım no yazmaya zorlamak yanlış KDV'li fişe götürürdü
  const usedRates = [...new Set(boot.products.map((p) => String(p.kdvRate)))].sort((a, b) => Number(a) - Number(b));
  const rates = [...new Set([...RATES, ...usedRates])].sort((a, b) => Number(a) - Number(b));
  const missing = usedRates.filter((r) => !map[r]);
  const invalid = rates.filter((r) => map[r] && Number(map[r]) < 1);
  const kisim = s.kisim;

  return (
    <div className="space-y-4">
      {header}
      {kdvRet.map((r) => (
        <KdvRetKarti key={r.oran} r={r} seri={s.pavo.serial} />
      ))}
      {/* Program güncellemesi burada da (sahibin isteği): kasada Pavo ile uğraşırken Ayarlar ve yedek'e gitmeden "Şimdi güncelle" */}
      {!REMOTE && <UpdateCard />}
      {/* Bağlantı ve ödeme yeri tek seçimli ray (Paket platformlarındaki mod seçimi gibi): oklar gezer, seçim Enter ya da
          dokunuşla; telefonda ray tam genişlik, sığmayan seçenek alt satıra iner */}
      <Card title={t('yazarkasa.baglanti')} bodyClassName="space-y-4">
        <div {...locked('provider')}>
          <Segmented
            label={t('yazarkasa.baglantiAdi')}
            value={s.provider}
            onChange={(v) => void setProvider(v)}
            options={(['kapali', 'simulator', 'tokenkablo', 'tokenx', 'pavo'] as const).map((value) => ({ value, label: PROVIDER_LABEL[value] }))}
          />
        </div>
        {s.provider === 'kapali' && <p className="text-sm text-muted">{t('yazarkasa.kapaliNot')}</p>}
        {caps.length > 0 && (
          // Cihazın yapabildikleri sakin bir onay listesi (kutu kalabalığı değil): yeşil tik, soluk yazı
          <div>
            <span className="text-xs font-medium text-[var(--admin-text-mute)]">{t('yazarkasa.destekliyor')}</span>
            <ul className="mt-1.5 flex flex-wrap gap-x-4 gap-y-1.5">
              {caps.map((ad) => (
                <li key={ad} className="inline-flex items-center gap-1.5 text-[13px] text-[var(--admin-text-soft)]">
                  <CheckCircle2 aria-hidden="true" className="size-3.5 shrink-0 text-[var(--admin-success)]" />
                  {ad}
                </li>
              ))}
            </ul>
          </div>
        )}
        {s.provider === 'simulator' && (
          <p className="text-sm text-muted">
            {parcala(t('yazarkasa.egitimNot'), { bag: <Link to="/cihaz" className="font-semibold text-[var(--admin-primary-ink)] underline underline-offset-2">{t('yazarkasa.egitimCihaziAdi')}</Link> })}
          </p>
        )}
        {(s.provider === 'pavo' || s.provider === 'tokenkablo') && (
          <p className="border-t border-[var(--admin-divider)] pt-4 text-sm text-muted">
            {t('yazarkasa.odemeYeriKasada', { ek: s.provider === 'pavo' ? 'Pavo' : t('yazarkasa.kabloluToken') })}
          </p>
        )}
        {s.provider !== 'kapali' && s.provider !== 'pavo' && s.provider !== 'tokenkablo' && (
          // Bağlantıdan sonra ikinci karar: satır ayracıyla ayrı bölüm (seçim rayı ve açıklaması birlikte)
          <div className="border-t border-[var(--admin-divider)] pt-4">
            <Label>{t('yazarkasa.odemeYeri')}</Label>
            <div {...locked('mode')}>
              <Segmented label={t('yazarkasa.odemeYeri')} value={s.mode} onChange={(v) => void setMode(v)} options={(['anlik', 'liste'] as const).map((value) => ({ value, label: MODE_LABEL[value] }))} />
            </div>
            {/* Seçime göre tek cümle; Token cihazının kendi ayarı yalnız Token seçiliyken */}
            <p className="mt-1.5 text-xs text-muted">{s.provider === 'tokenx' ? `${MODE_HINT[s.mode].what}; ${MODE_HINT[s.mode].token}` : MODE_HINT[s.mode].what}</p>
          </div>
        )}
        {s.provider !== 'kapali' && s.mode === 'anlik' && (
          <div className="max-w-2xl border-t border-[var(--admin-divider)] pt-4">
            <Toggle
              block
              checked={s.auto}
              disabled={saving === 'auto'}
              onChange={(v) => void setAuto(v)}
              label={t('yazarkasa.oto.ad')}
              hint={t('yazarkasa.oto.not', { ek: s.provider === 'simulator' ? t('yazarkasa.oto.egitim') : '' })}
            />
            {(s.provider === 'pavo' || s.provider === 'tokenkablo') && (
              <Toggle
                block
                className="mt-3"
                checked={s.provider === 'tokenkablo' ? s.tokenOdemeSecili !== false : s.pavoOdemeSecili !== false}
                disabled={saving === 'secili'}
                onChange={(v) => void setSecili(v)}
                label={t('yazarkasa.secili.ad')}
                hint={
                  s.provider === 'tokenkablo'
                    ? t('yazarkasa.secili.tokenNot')
                    : t('yazarkasa.secili.pavoNot')
                }
              />
            )}
          </div>
        )}
      </Card>

      <OkcBekleyenler />

      {s.tokenKablo && (s.provider === 'tokenkablo' || s.provider === 'kapali' || s.provider === 'simulator') && (
        <TokenKabloCard status={s.tokenKablo} active={s.provider === 'tokenkablo'} oto={s.tokenKabloOto !== false} onOto={(v) => void setOto(v)} savingOto={saving === 'oto'} />
      )}
      {(s.provider === 'kapali' || s.provider === 'simulator') && (
        <Card title={t('yazarkasa.pavo.tekDugme')} subtitle={t('yazarkasa.pavo.tekDugmeNot')}>
          <PavoQuickSetup />
        </Card>
      )}

      {s.provider === 'pavo' && (
        <>
          <Card
            title={t('yazarkasa.pavo.baslik')}
            actions={
              s.pavo.configured ? (
                <Badge tone={s.pavo.paired && !eslesmeYenile(s) ? 'success' : 'warning'} dot>
                  {!s.pavo.paired ? t('yazarkasa.pavo.eslesmedi') : eslesmeYenile(s) ? t('yazarkasa.pavo.eslesmeYenile') : t('yazarkasa.pavo.eslesti')}
                </Badge>
              ) : (
                <Badge tone="danger" dot>
                  {t('yazarkasa.pavo.bilgiEksik')}
                </Badge>
              )
            }
            bodyClassName="space-y-4 text-sm"
          >
            {!s.pavo.configured || editDevice ? (
              <>
                {!s.pavo.configured && (
                  <>
                    <p className="text-muted">{t('yazarkasa.pavo.adimTek')}</p>
                    <PavoQuickSetup className="border-b border-[var(--admin-divider)] pb-4" />
                    <p className="text-muted">{t('yazarkasa.pavo.adimElle')}</p>
                  </>
                )}
                <PavoDeviceForm s={s} onCancel={s.pavo.configured ? () => setEditDevice(false) : undefined} />
              </>
            ) : (
              <div className="max-w-2xl">
                <DefRow label={t('yazarkasa.pavo.cihazAdresi')}>
                  <span className="tabular break-all">{shortAddress(s.pavo.url)}</span>
                </DefRow>
                <DefRow label={t('yazarkasa.pavo.seriNo')}>
                  <span className="tabular break-all">{s.pavo.serial}</span>
                </DefRow>
                {s.pavo.source === 'dosya' && (
                  <DefRow label={t('yazarkasa.pavo.kaynak')}>
                    <span className="font-normal text-[var(--admin-text-mute)]">{t('yazarkasa.pavo.kaynakDosya')}</span>
                  </DefRow>
                )}
                <DefRow label={t('yazarkasa.pavo.programKimligi')}>
                  <span className="tabular break-all">
                    {s.pavo.fingerprint}
                    <span className="font-normal text-[var(--admin-text-mute)]">
                      {s.pavo.fingerprintSource === 'yok' ? t('yazarkasa.pavo.kimlikIlk') : s.pavo.fingerprintSource === 'dosya' ? t('yazarkasa.pavo.kimlikDosya') : s.pavo.fingerprintSource === 'eski' ? t('yazarkasa.pavo.kimlikEski') : ''}
                    </span>
                  </span>
                </DefRow>
                {s.pavo.certificate && (
                  <DefRow label={t('yazarkasa.pavo.sertifika')}>
                    <span className="tabular break-all text-xs">{s.pavo.certificate.slice(0, 23)}…</span>
                  </DefRow>
                )}
                {s.pavo.busy && (
                  <DefRow label={t('yazarkasa.pavo.suAn')}>
                    <span>{s.pavo.busy === 'GUNSONU' ? t('yazarkasa.pavo.mesgulGunSonu') : t('yazarkasa.pavo.mesgulSatis')}</span>
                  </DefRow>
                )}
              </div>
            )}
            {s.pavo.configured && s.pavo.arama && (
              <PavoAramaBildirimi
                arama={s.pavo.arama}
                kullanilan={kullanilan}
                kilitli={!!checking || !!kullanilan}
                eslesiyor={checking === 'pair'}
                onKullan={(a) => void bulunaniKullan(s.pavo.serial ?? '', a.url)}
                onEslestir={() => void runPavo('pair')}
              />
            )}
            {sonHata && (
              <Notice tone="danger" title={t('yazarkasa.sonHata', { at: tarihSaat(sonHata.at, dil) })} className="text-[13px]">
                {sunucuMetni(dil, sonHata.message)}
                {s.pairingLost && s.pavo.configured && (
                  <div className="mt-2">
                    <Button size="sm" variant="primary" icon={<Link2 className="size-4" />} loading={checking === 'pair'} disabled={!!checking} onClick={() => void runPavo('pair')}>
                      {t('yazarkasa.pavo.yenidenEslestir')}
                    </Button>
                  </div>
                )}
              </Notice>
            )}
            {pavoTest && (
              <div className="space-y-3 rounded-[var(--r-tile)] bg-[var(--admin-surface-2)] p-4 ring-1 ring-inset ring-[var(--admin-border)]">
                <p className="flex items-center gap-2">
                  {pavoTest.ping.ok ? (
                    <CheckCircle2 aria-hidden="true" className="size-4 shrink-0 text-[var(--admin-success)]" />
                  ) : (
                    <XCircle aria-hidden="true" className="size-4 shrink-0 text-[var(--admin-danger-ink)]" />
                  )}
                  {pavoTest.ping.ok ? t('yazarkasa.pavo.yanitVeriyor') : t('yazarkasa.pavo.yanit', { ek: pavoTest.ping.message ? sunucuMetni(dil, pavoTest.ping.message) : t('yazarkasa.hataKisa') })}
                </p>
                {pavoTest.pairingHint && <p className="text-[var(--admin-danger-ink)] [overflow-wrap:anywhere]">{sunucuMetni(dil, pavoTest.pairingHint)}</p>}
                {pavoTest.mediatorsNote && <p className="text-[13px] text-muted [overflow-wrap:anywhere]">{sunucuMetni(dil, pavoTest.mediatorsNote)}</p>}
                {pavoTest.mediators.length > 0 && (
                  <div>
                    <p className="text-xs font-medium text-[var(--admin-text-mute)]">{t('yazarkasa.pavo.araclar')}</p>
                    <ul className="mt-1 max-w-md divide-y divide-[var(--admin-divider)]">
                      {pavoTest.mediators.map((m, i) => (
                        <li key={`${m.id}-${i}`} className="flex items-center gap-2.5 py-1.5">
                          <span className="grid size-6 shrink-0 place-items-center rounded-[var(--r-chip)] bg-[var(--admin-surface)] text-xs font-semibold tabular-nums text-[var(--admin-text-soft)] ring-1 ring-inset ring-[var(--admin-border)]">
                            {m.id ?? '–'}
                          </span>
                          <span className="min-w-0 flex-1 truncate text-[var(--admin-text)]">{m.name ?? t('yazarkasa.yemek.adsiz')}</span>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
              </div>
            )}
            {kdvGrup && (
              <div role="status" className="rounded-[var(--r-tile)] bg-[var(--admin-surface-2)] p-4 text-sm ring-1 ring-inset ring-[var(--admin-border)]">
                <p className="font-medium text-[var(--admin-text)]">{t(kdvGrup.yol ? 'yazarkasa.pavo.kdvGrup.geldi' : 'yazarkasa.pavo.kdvGrup.yok')}</p>
                <CihazYaniti x={{ at: kdvGrup.at, path: kdvGrup.yol ?? '/TaxGroups', yanit: kdvGrup.yanit }} />
              </div>
            )}
            <div className="flex flex-wrap gap-2 border-t border-[var(--admin-divider)] pt-4 max-sm:[&>*]:grow">
              <Button
                variant={s.pavo.configured && !s.pavo.paired ? 'primary' : 'secondary'}
                icon={<Link2 className="size-4" />}
                loading={checking === 'pair'}
                disabled={!s.pavo.configured || !!checking}
                onClick={() => void runPavo('pair')}
              >
                {t('yazarkasa.pavo.eslestir')}
              </Button>
              <Button icon={<PlugZap className="size-4" />} loading={checking === 'test'} disabled={!s.pavo.configured || !!checking} onClick={() => void runPavo('test')}>
                {t('yazarkasa.baglantiyiDene')}
              </Button>
              <Button icon={<RotateCw className="size-4" />} loading={checking === 'kdvGrup'} disabled={!s.pavo.paired || !!checking || !!s.pavo.busy} onClick={() => void kdvGruplariniOku()}>
                {t('yazarkasa.pavo.kdvGrup.oku')}
              </Button>
              {s.pavo.configured && !editDevice && (
                <Button variant="ghost" icon={<Pencil className="size-4" />} disabled={!!checking || !!s.pavo.busy} onClick={() => setEditDevice(true)}>
                  {t('yazarkasa.pavo.adresDegistir')}
                </Button>
              )}
            </div>
            {checking === 'pair' && <p className="text-xs text-muted">{t('yazarkasa.pavo.onayla')}</p>}
          </Card>
          {s.pavo.configured && <PavoEodCard s={s} onAuto={(v) => void setAutoEod(v)} savingAuto={saving === 'eod'} onFis={(v) => void setEodFis(v)} savingFis={saving === 'fis'} />}
          {s.pavo.exchanges.length > 0 && (
            // Destek için: başarılı yanıtın özeti (gövde değil), hatalı yanıtın tamamı; belgesiz yanıt biçimi buradan tanınır
            <SetupNotes summary={t('yazarkasa.pavo.sonYanitlar')}>
              <p>{t('yazarkasa.pavo.sonYanitlarNot')}</p>
              <ul className="divide-y divide-[var(--admin-divider)]">
                {s.pavo.exchanges.map((x, i) => (
                  <li key={`${x.at}-${i}`} className="py-2 first:pt-0">
                    <p className="text-[13px] font-medium text-[var(--admin-text)]">
                      {x.path} <span className="font-normal text-[var(--admin-text-mute)]">· {tarihSaat(x.at, dil)} · {x.ok ? t('yazarkasa.tamamKisa') : t('yazarkasa.hataKisa')}</span>
                    </p>
                    {(x.message || x.errorCode) && (
                      <p className="[overflow-wrap:anywhere]">
                        {sunucuMetni(dil, x.message)}
                        {x.errorCode ? t('yazarkasa.kod', { kod: x.errorCode }) : ''}
                      </p>
                    )}
                    {x.dataKeys.length > 0 && <p className="text-xs [overflow-wrap:anywhere]">{t('yazarkasa.pavo.alanlar', { join: x.dataKeys.join(', ') })}</p>}
                    {x.yanit && <CihazYaniti x={x} />}
                  </li>
                ))}
              </ul>
            </SetupNotes>
          )}
          <PavoSetup open={!s.pavo.configured} />
        </>
      )}

      {s.provider === 'tokenx' && (
        <>
          {/* Durum başlığın sağında rozet (Genel bakış'ın sistem sağlığı gibi); tanımlı bilgiler etiket ve değer satırları,
              Token'a giden iki istek kartın dibinde kendi şeridinde */}
          <Card
            title={t('yazarkasa.token.baslik')}
            actions={
              s.tokenx.configured ? (
                <Badge tone="success" dot>
                  {t('yazarkasa.token.tanimli')}
                </Badge>
              ) : (
                <Badge tone="danger" dot>
                  {t('yazarkasa.pavo.bilgiEksik')}
                </Badge>
              )
            }
            bodyClassName="space-y-4 text-sm"
          >
            {!s.tokenx.configured && (
              <p className="flex items-center gap-2">
                <XCircle aria-hidden="true" className="size-5 shrink-0 text-[var(--admin-danger-ink)]" />
                {t('yazarkasa.token.eksik')}
              </p>
            )}
            {((s.tokenx.configured && (s.tokenx.terminalId || s.tokenx.branchId)) || s.tokenx.webhookUrl) && (
              // Okunur genişlikte: geniş ekranda etiket ile değer kartın iki ucuna kaçmaz
              <div className="max-w-2xl">
                {s.tokenx.configured && s.tokenx.terminalId && (
                  <DefRow label={t('yazarkasa.token.terminal')}>
                    <span className="tabular break-all">{s.tokenx.terminalId}</span>
                  </DefRow>
                )}
                {s.tokenx.configured && s.tokenx.branchId && (
                  <DefRow label={t('yazarkasa.token.sube')}>
                    <span className="tabular break-all">{s.tokenx.branchId}</span>
                  </DefRow>
                )}
                {s.tokenx.webhookUrl && (
                  <DefRow label={t('yazarkasa.token.webhook')}>
                    <span className="break-all">{s.tokenx.webhookUrl}</span>
                  </DefRow>
                )}
              </div>
            )}
            {!s.tokenx.webhookUrl && (
              <p className="text-xs text-muted">{t('yazarkasa.token.webhookYok')}</p>
            )}
            {sonHata && (
              <Notice tone="danger" title={t('yazarkasa.sonHata', { at: tarihSaat(sonHata.at, dil) })} className="text-[13px]">
                {sunucuMetni(dil, sonHata.message)}
              </Notice>
            )}
            {test && (
              // Denemenin sonucu kart içinde karo: cihaz ve kısımları (no, ad, oran), altında önerilen eşleme
              <div className="space-y-3 rounded-[var(--r-tile)] bg-[var(--admin-surface-2)] p-4 ring-1 ring-inset ring-[var(--admin-border)]">
                <div>
                  <p className="text-xs font-medium text-[var(--admin-text-mute)]">{t('yazarkasa.kablo.cihaz')}</p>
                  <p className={cn('mt-0.5 [overflow-wrap:anywhere]', test.terminal.error ? 'text-[var(--admin-danger-ink)]' : 'tabular font-medium text-[var(--admin-text)]')}>
                    {test.terminal.error ? t('yazarkasa.token.terminalAlinamadi', { neden: sunucuMetni(dil, test.terminal.error) }) : t('yazarkasa.token.terminalSube', { terminalId: String(test.terminal.terminalId), branchId: String(test.terminal.branchId) })}
                  </p>
                </div>
                <div>
                  <p className="text-xs font-medium text-[var(--admin-text-mute)]">{t('yazarkasa.token.kisimlar')}</p>
                  <ul className="mt-1 max-w-md divide-y divide-[var(--admin-divider)]">
                    {test.sections.map((x) => (
                      <li key={x.sectionNo} className="flex items-center gap-2.5 py-1.5">
                        <span className="grid size-6 shrink-0 place-items-center rounded-[var(--r-chip)] bg-[var(--admin-surface)] text-xs font-semibold tabular-nums text-[var(--admin-text-soft)] ring-1 ring-inset ring-[var(--admin-border)]">{x.sectionNo}</span>
                        <span className="min-w-0 flex-1 truncate text-[var(--admin-text)]">{x.name}</span>
                        <span className="shrink-0 tabular-nums text-[var(--admin-text-mute)]">{kisimOrani(x.taxPercent) == null ? t('yazarkasa.kisim.oranOkunamadi', { taxPercent: x.taxPercent }) : t('yazarkasa.oran', { oran: kisimOrani(x.taxPercent)! })}</span>
                      </li>
                    ))}
                  </ul>
                </div>
                <Button size="sm" variant="soft" onClick={() => editMap(Object.fromEntries(Object.entries(test.suggestedSectionMap).map(([k, v]) => [k, String(v)])))}>
                  {t('yazarkasa.token.onerilen')}
                </Button>
              </div>
            )}
            <div className="flex flex-wrap gap-2 border-t border-[var(--admin-divider)] pt-4 max-sm:[&>*]:grow">
              <Button icon={<PlugZap className="size-4" />} loading={checking === 'test'} disabled={!s.tokenx.configured} onClick={() => void runTest()}>
                {t('yazarkasa.baglantiyiDene')}
              </Button>
              <Button icon={<Webhook className="size-4" />} loading={checking === 'webhook'} disabled={!s.tokenx.configured || !s.tokenx.webhookUrl || !s.tokenx.webhookSecret} onClick={() => void registerWebhook()}>
                {t('yazarkasa.token.webhookKaydet')}
              </Button>
            </div>
          </Card>
          {/* Bilgiler eksikken açık gelir: o an gereken tek şey bu, sayfanın sonunda aranmaz */}
          <TokenSetup open={!s.tokenx.configured} />
        </>
      )}

      {(s.provider === 'tokenkablo' || s.provider === 'tokenx' || s.provider === 'pavo') && (
        <MealCardMap provider={s.provider} operatorMethods={s.operatorMethods} pavoMediatorMethods={s.pavoMediatorMethods ?? {}} mediators={pavoTest?.mediators ?? s.pavo.mediators ?? []} external={s.mealExternal} pos={s.mealPos} />
      )}

      {s.provider !== 'kapali' && s.provider !== 'pavo' && (
        // Açıklama kartın alt satırında (13 px soluk); Kaydet kartın dibinde ayraçlı şeritte, alanların hizasında (telefonda tam genişlik)
        <Card
          title={t('yazarkasa.kisim.baslik')}
          subtitle={t('yazarkasa.kisim.aciklama', { ek: usedRates.length ? t('yazarkasa.kisim.kullanilan', { join: usedRates.map((r) => t('yazarkasa.oran', { oran: r })).join(', ') }) : t('yazarkasa.kisim.oranYok') })}
          bodyClassName="space-y-4"
        >
          <div className="grid grid-cols-3 gap-3 sm:max-w-lg">
            {rates.map((r) => {
              const used = usedRates.includes(r);
              return (
                <Field
                  key={r}
                  // İki satırlık etiket her alanda aynı: dar ekranda kırılan ipucu alanları kaydırmaz
                  label={
                    <>
                      <span className="block">{t('yazarkasa.kisim.kdvOrani', { r })}</span>
                      {/* Menüde olan oran turuncu noktalı: eşlenmesi gereken oranlar bir bakışta ayrılır */}
                      <span className="flex items-center gap-1.5 text-xs font-normal text-muted">
                        <span aria-hidden="true" className={cn('size-1.5 shrink-0 rounded-full', used ? 'bg-[var(--admin-primary)]' : 'bg-[var(--admin-border-field)]')} />
                        {used ? t('yazarkasa.kisim.menudeVar') : t('yazarkasa.kisim.menudeYok')}
                      </span>
                    </>
                  }
                  error={invalid.includes(r) ? t('yazarkasa.kisim.noSinir') : missing.includes(r) ? t('yazarkasa.kisim.durum.eslenmedi') : null}
                >
                  <Input value={map[r] ?? ''} onChange={(e) => editMap({ ...map, [r]: e.target.value.replace(/\D/g, '').slice(0, 2) })} inputMode="numeric" maxLength={2} placeholder={t('yazarkasa.kisim.noAdi')} className="tabular" />
                </Field>
              );
            })}
          </div>
          {kisim && <KisimDurumu kisim={kisim} />}
          {/* Bağlantı ya da ödeme yeri kaydedilirken kapalı görünür (tıklama yutulmaz); Token denemesi sürerken kaydeder */}
          <div className="flex flex-wrap gap-2 border-t border-[var(--admin-divider)] pt-4 max-sm:[&>*]:grow">
            <Button variant="primary" icon={<Save className="size-4" />} loading={saving === 'map'} disabled={!!saving || !mapDirty || invalid.length > 0} onClick={() => void saveMap()}>
              {t('yazarkasa.kisim.kaydet')}
            </Button>
            {(s.provider === 'tokenkablo' || s.provider === 'tokenx') && (
              <Button icon={<RotateCw className="size-4" />} loading={checking === 'kisim'} disabled={!!checking || (s.provider === 'tokenkablo' && s.tokenKablo?.phase !== 'bagli')} onClick={() => void rereadSections()}>
                {t('yazarkasa.kisim.yenidenOku')}
              </Button>
            )}
            {s.provider === 'tokenkablo' && (
              <Button icon={<Wand2 className="size-4" />} loading={checking === 'kur' || !!s.tokenKablo?.setup?.running} disabled={!!checking || !!s.tokenKablo?.setup?.running || s.tokenKablo?.phase === 'desteklenmiyor'} onClick={() => void runSetup()}>
                {t('yazarkasa.kablo.kur')}
              </Button>
            )}
          </div>
        </Card>
      )}

      {s.provider === 'pavo' && kisim && kisim.issues.length > 0 && (
        <Card title={t('yazarkasa.kisim.oranlar')} subtitle={t('yazarkasa.kisim.pavoOranlar')} bodyClassName="space-y-3">
          {kisim.issues.map((r) => (
            <Notice key={r.rate} tone="warn" title={t('yazarkasa.kisim.kdv', { rate: r.rate })} className="text-[13px] [overflow-wrap:anywhere]">
              {sunucuMetni(dil, r.message)}
            </Notice>
          ))}
        </Card>
      )}

      {/* Dört adım numaralı karolarda (yumuşak turuncu dairede sıra no): telefonda alt alta, genişte ikişer; sırayı liste söyler,
          daire yalnız göz için */}
      <Card title={t('yazarkasa.nasil')}>
        <ol className="grid gap-3 sm:grid-cols-2">
          {STEPS.map((step, i) => (
            <li key={i} className="flex gap-3 rounded-[var(--r-tile)] bg-[var(--admin-surface-2)] p-3.5 text-sm text-[var(--admin-text-soft)] ring-1 ring-inset ring-[var(--admin-border)]">
              <span aria-hidden="true" className={cn('grid size-6 shrink-0 place-items-center rounded-full text-xs font-semibold tabular-nums', TONE_SOFT.primary)}>
                {i + 1}
              </span>
              <span className="min-w-0 pt-0.5 leading-5">{t(step)}</span>
            </li>
          ))}
        </ol>
      </Card>

      {s.provider !== 'tokenx' && <TokenSetup />}
      {s.provider !== 'pavo' && (
        <SetupNotes summary={t('yazarkasa.pavoKurulumu')}>
          <p>{parcala(t('yazarkasa.nasilPavo'), { kod: <code className={CODE}>docs/04-YAZARKASA.md</code> })}</p>
        </SetupNotes>
      )}

      {/* Geliştirici bilgisi ana akışta kart değil: kurulum notu gibi kapalı durur, telefonda tablo yerine liste */}
      <SetupNotes summary={t('yazarkasa.digerMarkalar')}>
        <ul className="divide-y divide-[var(--admin-divider)]">
          {OTHER_VENDORS.map((v) => (
            <li key={v.name} className="py-2 first:pt-0">
              <p className="text-[13px] font-medium text-[var(--admin-text)]">
                {v.name} <span className="font-normal text-[var(--admin-text-mute)]">· {v.channel}</span>
              </p>
              <p>{v.state}</p>
            </li>
          ))}
        </ul>
        <p>{t('yazarkasa.digerMarkalarNot')}</p>
      </SetupNotes>
    </div>
  );
}
