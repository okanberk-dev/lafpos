import { Minus, Plus } from 'lucide-react';
import { useState } from 'react';
import { tr } from '@shared/dil';
import { paraSimgesi, parseTL, tl, tlShort } from '@shared/money';
import type { ZSummary } from '@shared/types';
import { useBoot } from '@/lib/boot';
import { useT } from '@/lib/dil';
import { hazirAd } from '@/lib/kafe-dil';
import { useKapi } from '@/lib/profilKapisi';
import { countStarted, type CountResult, denominations, slipDiff, slipRows } from '@/lib/cashCount';
import { fieldClass, Segmented } from '@/components/ui/Field';
import { Terim } from '@/components/ui/Terim';
import { cn } from '@/lib/cn';

export { denominations, type CountResult };

/** İşaretli tutar: "+₺50,00", "−₺150,00" (eksi işareti, kısa çizgi değil), "₺0,00"; fazla mı eksik mi ilk bakışta okunur */
export const signedTL = (k: number) => (k > 0 ? `+${tl(k)}` : k < 0 ? `−${tl(-k)}` : tl(0));

/** Kart slibini Pavo kendisi alır (Marina): banka gün sonu kapanışla cihazda alınır, kıyası basılır; elle girilmez */
export const PAVO_CARD_TEXT = tr['sayim.pavo.kart'];
/**
 * Pavo bağlı ama sunucu bu gün gün sonunu kendiliğinden göndermeyecekse (ayar kapalı, kurulum modu, cihaz eşleşmemiş,
 * önceki gün sonu belirsiz, gün yeniden açılıp kapandı): kart slibi satırı görünür, bu metin nedenini söyler
 */
export const PAVO_MANUAL_TEXT = tr['sayim.pavo.elle'];
/** Token (Beko) kasasında slip satırlarının açıklaması: kart toplamı Beko'nun banka gün sonu slibinden */
export const BEKO_SLIP_TEXT = tr['sayim.slip.beko'];

/**
 * Kasa föyü ve vardiya devri sayımı: nakit (banknot banknot sayım ayarı açıksa adet adet de), ödeme türü bazında sayılan
 * tutar (banka POS gün sonu slipi, yemek kartı raporları). Sistemle farkı anında gösterir. `summary` yoksa kör sayımdır
 * (kasiyer `kasa.rakam` yetkisiz): beklenen tutar ve fark gösterilmez, yalnız sayılan yazılır; fark yöneticinin ekranında.
 * Banknot sayımı kapalıyken (varsayılan, Yönetim › Ayarlar › Kasa ve gün) yalnız toplam tutar girilir. Fark tonu sabit
 * eşikle değil yalnız denk ya da farklı diye: alarm eşiği sunucunun ayarıdır
 */
export function CashCount({
  summary,
  value,
  onChange,
  cashOnly,
  baseDiff = 0,
  defaultMode,
  blindNote,
  afterSave,
}: {
  summary: ZSummary | null;
  value: CountResult;
  onChange: (v: CountResult) => void;
  /** Yalnız nakit (vardiya devri): ödeme türü slipleri sorulmaz */
  cashOnly?: boolean;
  /** Vardiya devrinde önceki sayımın farkı: beklenen bu vardiyanınki olur (fark sunucunun shiftDiff'i), gün toplamı ayrıca */
  baseDiff?: number;
  /** Banknot sayımı açıkken yeni sayımın ilk sekmesi (Kasayı devret toplam tutarla açılır); verilmezse eski kural */
  defaultMode?: 'banknot' | 'toplam';
  /** Kör sayımda "beklenen tutar ve fark bu rolde görünmez;"den sonraki yer (verilmezse yöneticinin ekranı ve Z raporu) */
  blindNote?: string;
  /**
   * Özet yok ama kullanıcı kasa rakamlarını görür (`kasa.rakam`, rapor yetkisi yok: "Sayımı şimdi gir"): kör sayım metni
   * yerine "beklenen tutar ve fark kayıttan sonra gösterilir" (sunucu farkı sayım yanıtında döndürür)
   */
  afterSave?: boolean;
}) {
  const boot = useBoot();
  const t = useT();
  // Banknot banknot sayım ayarı kapalıyken (varsayılan) yalnız toplam tutar
  const banknotes = !!boot.settings.banknoteCount;
  // Yalnız toplamı kaydedilmiş sayım (föy düzeltme) toplam tutarla açılır; banknotlu sayım ve yeni sayım adet adet
  const [picked, setMode] = useState<'banknot' | 'toplam'>(() => (value.countedCash > 0 && !Object.values(value.banknotes).some((n) => n > 0) ? 'toplam' : (defaultMode ?? 'banknot')));
  const mode = banknotes ? picked : 'toplam';
  const [totalText, setTotalText] = useState(value.countedCash ? String(value.countedCash / 100).replace('.', ',') : '');
  const blind = !summary;

  const setNote = (d: number, n: number) => onChange({ ...value, ...withBanknote(value.banknotes, d, n), touched: true });
  // Sayım başlamadan fark yazılmaz (boş çekmece "eksik" görünmesin): bir adet ya da tutar girilince (sıfır da). Gün
  // sonu aynı kuralla gönderir: "Sayılmadı" görünen sayaç ₺0 sayılmış gibi kaydedilmez (countStarted)
  const touched = countStarted(value);
  // Vardiya devrinde beklenen bu vardiyanınki: önceki devirde bulunan fark eklenir, üç hücre birbirini tutar
  // (sayılan − beklenen = fark, sunucunun shiftDiff'i); günün başından biriken fark notta
  const expected = summary ? summary.expectedCash + baseDiff : 0;
  const diff = value.countedCash - expected;
  const dayDiff = summary ? value.countedCash - summary.expectedCash : 0;

  return (
    <div className="space-y-5">
      <section>
        <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
          <h3 className="font-semibold">{t('sayim.nakit')}</h3>
          {banknotes && (
            <Segmented
              size="sm"
              label={t('sayim.bicim')}
              value={mode}
              onChange={setMode}
              options={[
                { value: 'banknot', label: t('sayim.adetAdet') },
                { value: 'toplam', label: t('sayim.toplam') },
              ]}
            />
          )}
        </div>
        {mode === 'banknot' ? (
          <BanknoteRows banknotes={value.banknotes} onSet={setNote} />
        ) : (
          <input
            value={totalText}
            onChange={(e) => {
              setTotalText(e.target.value);
              // Silinip boş bırakılan tutar sayım değildir: yeniden "Sayılmadı"
              onChange({ ...value, countedCash: parseTL(e.target.value) ?? 0, banknotes: {}, touched: e.target.value.trim() !== '' });
            }}
            inputMode="decimal"
            autoComplete="off"
            aria-label={t('sayim.cekmece')}
            placeholder={t('sayim.cekmece')}
            className={cn(fieldClass, 'tabular font-headline h-14 rounded-2xl px-4 text-right text-2xl font-semibold')}
          />
        )}
        {summary ? (
          <div className="mt-3 space-y-2">
            <div className="grid grid-cols-3 gap-2 text-sm">
              <Cell label={t('sayim.beklenen')} value={tl(expected)} hint={baseDiff !== 0 ? t('sayim.buVardiya') : undefined} />
              <Cell label={t('sayim.sayilan')} value={tl(value.countedCash)} />
              <Cell
                label={t('sayim.fark')}
                value={touched ? signedTL(diff) : '—'}
                hint={!touched ? t('sayim.sayilmadi') : diff > 0 ? t('sayim.fazla') : diff < 0 ? t('sayim.eksik') : t('sayim.tuttu')}
                tone={!touched ? undefined : diff === 0 ? 'ok' : 'warn'}
              />
            </div>
            {baseDiff !== 0 && (
              <p className="text-pretty text-xs text-muted">
                {`${t('sayim.onceki.on')} `}
                <Terim ad="vardiya devri">{t('sayim.onceki.terim')}</Terim>
                {` ${t('sayim.onceki.son', { fark: signedTL(baseDiff) })}`}
                {touched && `; ${dayDiff === 0 ? t('kasa.devirler.toplamFarkYok') : t('kasa.devirler.toplamFark', { fark: signedTL(dayDiff) })}`}
              </p>
            )}
          </div>
        ) : (
          <div className="mt-3 grid gap-2 text-sm sm:grid-cols-[auto_1fr] sm:items-center">
            <Cell label={t('sayim.sayilan')} value={tl(value.countedCash)} hint={touched ? undefined : t('sayim.sayilmadi')} />
            <p className="text-xs text-muted">
              {afterSave ? (
                t('sayim.kayittanSonra')
              ) : (
                <>
                  <Terim ad="kör sayım">{t('sayim.korSayim')}</Terim>
                  {`: ${t('sayim.korMetin', { yer: blindNote ?? (cashOnly ? t('sayim.korNotDevir') : t('kasa.foy.korNot')) })}`}
                </>
              )}
            </p>
          </div>
        )}
      </section>

      {!cashOnly && <SlipCounts summary={summary} value={value} onChange={onChange} />}
    </div>
  );
}

/** Bir banknotun adedi değişince adetler ve toplam: sayaç toplamı doldurur */
export function withBanknote(banknotes: Record<string, number>, d: number, n: number): { banknotes: Record<string, number>; countedCash: number } {
  const next = { ...banknotes, [String(d)]: Math.max(0, n) };
  return { banknotes: next, countedCash: denominations().reduce((a, x) => a + x * (next[String(x)] ?? 0), 0) };
}

/** Banknot ve madeni para satırları (adet adet sayım; yalnız banknot banknot sayım ayarı açıkken) */
export function BanknoteRows({ banknotes, onSet }: { banknotes: Record<string, number>; onSet: (d: number, n: number) => void }) {
  const t = useT();
  // Kodla yazılan para biriminde ("KES 1,000") etiket sütunu geniş; tek harfli simgede bugünkü gibi
  const labelWidth = paraSimgesi().length > 1 ? 'w-[5.25rem] whitespace-nowrap' : 'w-14';
  return (
    <div className="grid grid-cols-1 gap-2 min-[480px]:grid-cols-2 lg:grid-cols-3">
      {denominations().map((d) => {
        const n = banknotes[String(d)] ?? 0;
        // ₺ başta, uygulamanın her yerindeki gibi (₺200, ₺0,50)
        const label = tlShort(d);
        return (
          // Satır tek kutu (kuyu); etiket sütunu sabit, adet alanı kalanı alır: eksi, alan ve artı her satırda aynı yerde
          <div key={d} className="flex items-center gap-2 rounded-xl bg-surface-2 px-2 py-1.5">
            <span className={`tabular ${labelWidth} shrink-0 text-sm font-semibold`}>{label}</span>
            <button type="button" aria-label={t('sayim.kupur.azalt', { kupur: label })} className={STEP} disabled={!n} onClick={() => onSet(d, n - 1)}>
              <Minus className="size-3.5" />
            </button>
            <input
              value={n || ''}
              onChange={(e) => onSet(d, Number(e.target.value.replace(/\D/g, '')) || 0)}
              inputMode="numeric"
              autoComplete="off"
              aria-label={t('sayim.kupur.adet', { kupur: label })}
              className={cn(fieldClass, 'tabular h-8 min-w-0 flex-1 px-1 text-center text-sm pointer-coarse:h-11')}
              placeholder="0"
            />
            <button type="button" aria-label={t('sayim.kupur.artir', { kupur: label })} className={STEP} onClick={() => onSet(d, n + 1)}>
              <Plus className="size-3.5" />
            </button>
          </div>
        );
      })}
    </div>
  );
}

/**
 * Nakit dışı ödeme türlerinin sayılan tutarları (banka POS gün sonu slipi, yemek kartı raporları; isteğe bağlı). Pavo
 * bağlıyken (Marina) ve sunucu gün sonunu kendiliğinden alacağını söylüyorsa (`integrations.okc.autoEod`) kart satırı yok:
 * Pavo banka gün sonunu kapanışta kendisi alır, yerinde bilgi satırı. Almayacaksa (ya da bilinmiyorsa) kart satırı görünür
 * ve metin elle almayı söyler. Token (Tuzla) bağlıyken açıklama Beko'nun banka gün sonu slibini adıyla söyler. Kör sayımda
 * sistem tarafı ve fark yok. `title` verilmezse "Diğer ödeme türleri" (`sayim.slip.digerOdeme`)
 */
export function SlipCounts({
  summary,
  value,
  onChange,
  title,
  autoEod,
}: {
  summary: ZSummary | null;
  value: CountResult;
  onChange: (v: CountResult) => void;
  title?: string;
  /**
   * Pavo gün sonu kararı: true kendiliğinden alır, false almaz, null bilinmiyor (eski sunucu: kart satırı görünür, iddia
   * yok). Verilmezse (geçmiş günün föyü) eski davranış: açılış verisi bugünün kararıdır, geçmiş güne uygulanmaz
   */
  autoEod?: boolean | null;
}) {
  const boot = useBoot();
  const t = useT();
  const yemekKarti = useKapi('yemekKarti');
  const blind = !summary;
  const provider = boot.integrations.okc.provider;
  const pavo = provider === 'pavo';
  // Kart satırını gizleyen ve "Pavo alacak" diyen yalnız sunucunun kararı: gün sonu gerçekten kendiliğinden gidecek
  const pavoAuto = pavo && (autoEod === undefined || autoEod === true);
  const pavoManual = pavo && autoEod === false;
  // Tuzla (Token kablolu Beko): kart toplamı Beko'nun banka gün sonu slibinden (sahibin isteği, 30 Kasım 2026)
  const beko = provider === 'tokenkablo' || provider === 'tokenx';
  const cardIds = new Set(boot.paymentMethods.filter((m) => m.zField === 'card').map((m) => m.id));
  const methods = slipRows(summary, boot.paymentMethods).filter((m) => !(pavoAuto && cardIds.has(m.methodId)));
  // Açık hesap satırı slipe değil müşterilere yazılan borca (veresiye defterine) bakar
  const cari = new Set(boot.paymentMethods.filter((m) => m.kind === 'cari').map((m) => m.id));
  if (!methods.length && !pavoAuto && !pavoManual) return null;
  return (
    <section>
      <h3 className="mb-1 font-semibold">{title ?? t('sayim.slip.digerOdeme')}</h3>
      {pavoAuto && <p className="mb-2 text-pretty rounded-xl bg-surface-2 px-3 py-2 text-sm text-ink-2">{t('sayim.pavo.kart')}</p>}
      {pavoManual && (
        <p className="mb-2 text-pretty rounded-xl bg-surface-2 px-3 py-2 text-sm text-ink-2">
          {t('sayim.pavo.elle')}
          {boot.integrations.okc.autoEodReason && <span className="mt-0.5 block text-xs text-muted">{boot.integrations.okc.autoEodReason}</span>}
        </p>
      )}
      {methods.length > 0 && (
        <p className="mb-2 text-xs text-muted">
          {yemekKarti
            ? pavoAuto
              ? t('sayim.slip.yemek')
              : beko
                ? t('sayim.slip.beko')
                : t('sayim.slip.bankaYemek')
            : // Mağazada ve yurt dışında yemek kartı yok (KP-12)
              pavoAuto
              ? t('sayim.slip.oteki')
              : beko
                ? t('sayim.slip.bekoOteki')
                : t('sayim.slip.bankaOteki')}
          {methods.some((m) => m.phoneApp) && ` ${t('sayim.slip.telefon')}`}
          {`; ${blind ? t('sayim.slip.bosKaydedilmez') : t('sayim.slip.bosKarsilastirilmaz')}`}
        </p>
      )}
      <div className="space-y-2">
        {methods.map((m) => {
          const counted = value.methodCounts[m.methodId];
          const d = slipDiff(m, counted);
          const isCari = cari.has(m.methodId);
          // Geri verilen alınandan fazlaysa slipin toplamı eksidir: yazılacak tutar yok (önceden yazılmışsa düzeltilsin diye durur)
          const netIade = (m.expected ?? 0) < 0 && counted == null;
          // Satırın notları kutunun yanındaki dar sütunda çok satıra iner: varsa satırın altında, kutuyla farkın da altından geçer
          const notlar = [
            m.oncekiGunden ? t('sayim.slip.degisimden', { tutar: tl(m.oncekiGunden) }) : null,
            m.iade ? t('sayim.slip.iadeden', { tutar: tl(m.iade) }) : null,
            netIade ? t('sayim.slip.netIade') : null,
          ].filter((x) => x !== null);
          return (
            <div key={m.methodId} className="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-xl bg-surface-2 px-3 py-2">
              {/* Satır sarar: en dar telefonda ad ve sistem tutarı kutunun altında kalmaz. Notsuz satır yalnız ad ya da tutar
                  gerçekten sığmadığında (en uzun kelime) sarar, öbür ekranlarda tek satırdır */}
              <span className={cn('min-w-0', notlar.length > 0 ? 'flex-[1_1_5.5rem]' : 'flex-[1_1_min-content]', 'text-sm')}>
                <span className="font-medium">{hazirAd('odeme', m.name)}</span>
                {/* Telefondan alınan yemek kartının slibi yok: uygulamanın günlük toplamı sorulur */}
                {m.phoneApp && <span className="block text-xs text-ink-2">{t('sayim.slip.telefonToplam')}</span>}
                {m.expected != null && (
                  <span className="block text-xs text-muted">
                    {t('sayim.slip.sistem', { tutar: m.expected < 0 ? signedTL(m.expected) : tl(m.expected) })}
                    {m.tips ? ` ${t('sayim.slip.bahsisDahil', { tutar: tl(m.tips) })}` : ''}
                    {` · ${t('sayim.slip.islem', { sayi: m.count ?? 0 })}`}
                  </span>
                )}
              </span>
              {/* Okuma sırası adın ardından (kutudan önce), yeri en altta */}
              {notlar.length > 0 && (
                <span className="order-last basis-full text-pretty text-xs text-muted" data-slip-not="">
                  {notlar.map((x) => (
                    <span key={x} className="block">
                      {x}
                    </span>
                  ))}
                </span>
              )}
              {!netIade && (
                <input
                  defaultValue={counted != null ? String(counted / 100).replace('.', ',') : ''}
                  onChange={(e) => {
                    const v = parseTL(e.target.value);
                    const next = { ...value.methodCounts };
                    if (v == null) delete next[m.methodId];
                    else next[m.methodId] = v;
                    onChange({ ...value, methodCounts: next });
                  }}
                  inputMode="decimal"
                  autoComplete="off"
                  aria-label={t(isCari ? 'sayim.slip.defterTutari' : m.phoneApp ? 'sayim.slip.uygulamaTutari' : 'sayim.slip.slipTutari', { ad: hazirAd('odeme', m.name) })}
                  placeholder={isCari ? t('sayim.slip.defter') : m.phoneApp ? t('sayim.slip.uygulama') : t('sayim.slip.slip')}
                  className={cn(fieldClass, 'tabular h-11 w-28 shrink-0 px-3 text-right')}
                />
              )}
              {!blind && <span className={cn('tabular ml-auto w-24 shrink-0 text-right text-sm font-semibold', d == null ? 'text-muted' : d === 0 ? 'text-success-ink' : 'text-danger-ink')}>{d == null ? '—' : signedTL(d)}</span>}
            </div>
          );
        })}
      </div>
    </section>
  );
}

/** Banknot adedi düğmesi: farede 32, dokunmatikte 44 px; sıfırdayken eksi kapalı */
const STEP =
  'grid size-8 shrink-0 place-items-center rounded-lg bg-surface-3 text-ink-2 transition-[background-color,opacity] duration-150 hover:bg-[var(--admin-border)] active:bg-[var(--admin-border)] disabled:opacity-40 disabled:hover:bg-surface-3 pointer-coarse:size-11';

/** Beklenen, sayılan ve fark: tonlu hücrenin kenarı durum çizgisi (iki temada da görünür); ipucu rakamın altında, kelime rakamın yerine geçmez */
function Cell({ label, value, hint, tone }: { label: string; value: string; hint?: string; tone?: 'ok' | 'warn' | 'bad' }) {
  return (
    <div className={cn('min-w-0 rounded-xl border px-2.5 py-2 sm:px-3', tone === 'bad' ? 'border-danger-line bg-danger-soft' : tone === 'warn' ? 'border-warning-line bg-warning-soft' : tone === 'ok' ? 'border-success-line bg-success-soft' : 'border-line')}>
      <div className="text-xs text-muted">{label}</div>
      <div className="tabular font-semibold [overflow-wrap:anywhere]">{value}</div>
      {hint && <div className="text-xs text-muted">{hint}</div>}
    </div>
  );
}
