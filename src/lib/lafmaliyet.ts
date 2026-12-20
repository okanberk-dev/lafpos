/**
 * lafmaliyet bağlantısının ekran metinleri (Yönetim › Entegrasyon, Raporlar, patron paneli). Saf: sunucunun
 * `lafmaliyetStatus` ve rapor yanıtlarını okur (server/sync/lafmaliyet.ts), docs/03-ENTEGRASYON.md §4.
 */

import { cevir, type Dil } from '@shared/dil';
import { fmtDateLong } from '@shared/time';
import { ACILIS_KASA, TEL_KAYNAK } from '@shared/eski-adlar';
import { VARSAYILAN_PROFIL } from '@shared/profil';

/** lafmaliyet'in gün sonu yanıtından saklananlar (sunucudaki `DayAnswer`); eski lafmaliyet alanları göndermez */
export interface DayAnswer {
  date: string;
  at: number;
  lines?: number;
  matched?: number;
  unmatched?: string[];
  counted?: boolean;
  switchDay?: string | null;
  /** Ertesi günün beklenen açılışı (TL; kasa zinciri); kasa rakamlarını görmeyene gitmez */
  nextOpening?: { amount: number; source: 'kasa_raporu' | typeof TEL_KAYNAK } | null;
  /** Gövdenin `workedStaffRefs`'inin lafmaliyet'teki karşılığı (§4.8); yalnız personel ya da bağlantı yöneticisine */
  staff?: { counted: string[]; unknown: string[]; otherBranch: string[] };
}

/** lafmaliyet'in saymadığı personel kimlikleri, AsilPOS'taki adıyla (`lafmaliyetStatus` `staffIssues`; ad bu kasada) */
export interface StaffIssues {
  unknown: { ref: string; name: string | null }[];
  otherBranch: { ref: string; name: string | null }[];
}

/**
 * Entegrasyon'da personel satırı: lafmaliyet o gün kaç bağlı kişiyi saydı, hangilerini bulamadı (ladmin'de silinmiş
 * kayıt: Yönetim › Personel'de yeniden bağlanır) ve hangileri başka şubenin kaydı (ladmin Maaşlar'da şubesi
 * düzeltilir). `null`: gün personelsiz gitti ya da lafmaliyet bu alanı bilmiyor
 */
export function staffAnswerText(a: DayAnswer, issues: StaffIssues | null | undefined): { tone: 'ok' | 'warn'; text: string; detail: string | null } | null {
  if (!a.staff) return null;
  const who = (list: { ref: string; name: string | null }[]) => list.map((p) => (p.name ? `${p.name} (${p.ref})` : p.ref)).join(', ');
  const parts = [
    issues?.unknown.length ? `Asil yönetim panelinde bulunamadı: ${who(issues.unknown)}` : null,
    issues?.otherBranch.length ? `başka şubenin kaydı: ${who(issues.otherBranch)}` : null,
  ].filter((x): x is string => !!x);
  const day = dayLabel(a.date);
  if (!parts.length) return { tone: 'ok', text: `${day}: Asil yönetim paneli ${a.staff.counted.length} personelin gününü saydı`, detail: null };
  return {
    tone: 'warn',
    text: `${day}: Asil yönetim paneli ${a.staff.counted.length} personelin gününü saydı; ${parts.join('; ')}`,
    detail: "Bulunamayan kişi Yönetim › Personel'de yeniden bağlanır; başka şubenin kaydı Asil yönetim panelinin Maaşlar ekranında şubesi düzeltilince sayılır",
  };
}

/**
 * Açılış önerisi (`GET /api/cash/day` `opening`; kasa zinciri, docs/03-ENTEGRASYON.md §4.6): `source` beklenenin
 * kaynağı (lafmaliyet'in devri ya da kasanın sayımı); lafmaliyet'inse `ladminSource` onun kaynağı (`kasa_raporu`:
 * panelin Kasa raporu; `TEL_KAYNAK` (telde eski adla): rapor yokken geri söylenen sayım)
 */
export interface OpeningSuggestion {
  suggested: number;
  source: 'lafmaliyet' | typeof ACILIS_KASA;
  ladminSource?: 'kasa_raporu' | typeof TEL_KAYNAK;
  fromDate: string;
}

/**
 * "Günü aç" kartında beklenen açılışın kaynağı. Kasa raporu yalnız lafmaliyet devri gerçekten Kasa raporundan
 * hesapladıysa anılır; rapor yokken lafmaliyet kasanın sayımını geri söyler (gün sonu sayımı). Metin ve gün adı ekranın
 * dilinde (`kasa.ac.kaynak.*`; Türkçesi eski metnin aynısı)
 */
export function openingSourceText(o: Pick<OpeningSuggestion, 'source' | 'ladminSource' | 'fromDate'>, dil: Dil = 'tr'): string {
  const gun = fmtDateLong(o.fromDate, dil);
  if (o.source === ACILIS_KASA) return cevir(dil, 'kasa.ac.kaynak.kasa', { gun });
  if (o.ladminSource === 'kasa_raporu') return cevir(dil, 'kasa.ac.kaynak.rapor', { gun });
  if (o.ladminSource === TEL_KAYNAK) return cevir(dil, 'kasa.ac.kaynak.sayim', { gun });
  return cevir(dil, 'kasa.ac.kaynak.panel', { gun });
}

const dayFmt = new Intl.DateTimeFormat('tr-TR', { timeZone: 'UTC', day: 'numeric', month: 'long' });
/** "2026-11-10" → "10 Kasım" */
export const dayLabel = (date: string) => dayFmt.format(new Date(`${date}T12:00:00Z`));

/**
 * Son gönderilen günün lafmaliyet'teki durumu. `idle`: hata değil, sakin bilgi (geçiş gününden önceki günler deneme
 * olarak saklanır, hesaplara girmez; sahibin kararı). Geçiş gününün sahibi lafmaliyet'tir, AsilPOS yalnız yanıtı okur.
 */
export function answerText(a: DayAnswer): { tone: 'ok' | 'idle'; text: string } {
  const day = dayLabel(a.date);
  if (a.counted === true) {
    return { tone: 'ok', text: a.switchDay ? `${day} Asil yönetim panelinde sayılıyor (geçiş günü ${dayLabel(a.switchDay)})` : `${day} Asil yönetim panelinde sayılıyor` };
  }
  if (a.counted === false) {
    return {
      tone: 'idle',
      text: a.switchDay
        ? `Asil yönetim paneli ${day} gününü saymıyor (geçiş günü ${dayLabel(a.switchDay)}): deneme olarak saklandı, hesaplara girmez`
        : `Asil yönetim paneli ${day} gününü saymıyor: geçiş günü seçilmedi, AsilPOS henüz asıl kasa sayılmıyor. Gün deneme olarak saklandı, hesaplara girmez`,
    };
  }
  return { tone: 'idle', text: `${day} Asil yönetim paneline gönderildi (panel geçiş gününü bildirmedi)` };
}

const dayFmtEn = new Intl.DateTimeFormat('en-GB', { timeZone: 'UTC', day: 'numeric', month: 'long' });

/** "Gönder" sonrası kısa bildirim; ekranın dilinde (`kasa.z.gonderildi*`; Türkçesi eski metnin aynısı) */
export function pushToast(a: DayAnswer | null | undefined, dil: Dil = 'tr'): string {
  if (a?.counted === false) {
    const gun = (d: string) => (dil === 'tr' ? dayLabel(d) : dayFmtEn.format(new Date(`${d}T12:00:00Z`)));
    const gecis = a.switchDay ? cevir(dil, 'kasa.z.gecisGunu', { tarih: gun(a.switchDay) }) : cevir(dil, 'kasa.z.gecisYok');
    return cevir(dil, 'kasa.z.gonderildiDeneme', { gecis });
  }
  return cevir(dil, 'kasa.z.gonderildi');
}

/**
 * lafmaliyet'te ürüne bağlanamayan satır sayısı. lafmaliyet en çok 50 ad gönderir; gerçek sayı `lines - matched`
 * (`matched` ürüne ya da hizmete bağlanan satırlar). İkisi yoksa (eski lafmaliyet) gelen adların sayısı
 */
export function unmatchedCount(a: DayAnswer): number {
  if (typeof a.lines === 'number' && typeof a.matched === 'number') return Math.max(0, a.lines - a.matched);
  return a.unmatched?.length ?? 0;
}

/** lafmaliyet'te ürüne bağlanamayan adlar: ilk birkaçı ve kalan sayı (`total`: gerçek sayı, gelen adlardan çok olabilir) */
export function unmatchedText(names: string[], total = names.length, shown = 5): string {
  const head = names.slice(0, shown).join(', ');
  const rest = Math.max(total, names.length) - Math.min(shown, names.length);
  return rest > 0 ? (head ? `${head} ve ${rest} ad daha` : `${rest} ad`) : head;
}

/**
 * Eşleşmeyen ürünler satırının dili, kasanın şube profiline göre (panelin P12 artığı). Panel ana para birimi olmayan
 * şubenin satırlarını ürüne bağlamaz (P7) ve o şubenin Ayarlar › AsilPOS bölümünde Bağla yoktur; yanıtın `unmatched`
 * listesi yine gelir (panelde testle sabit). Profili gelmeyen ya da para birimi varsayılan profilinki olan kasada metin
 * bugünkü gibi (dikkat, Bağla'nın yolu); başka para birimli kasada sakin bilgi, yol yok. `paraBirimi` profilin
 * `paraBirimi`'si (yoksa varsayılan)
 */
export function unmatchedLine(paraBirimi: string | null | undefined): { idle: boolean; title: string; detail: string } {
  if (!paraBirimi || paraBirimi === VARSAYILAN_PROFIL.paraBirimi) {
    return {
      idle: false,
      title: 'Asil yönetim panelinde eşleşmeyen',
      detail: 'Asil yönetim paneli › Ayarlar › AsilPOS (kasa) bölümünde Bağla ya da Ürünler › Site menüsü; kayıtlı günler yeniden gönderilmeden bağlanır',
    };
  }
  return {
    idle: true,
    title: 'Asil yönetim panelinde ürüne bağlanmayan',
    detail: 'Bu şubede ürün bağlama yok: satırlar panelin ürünlerine bağlanmaz, gün yine sayılır',
  };
}

/** Maliyetler bu kadar günden eskiyse raporlarda uyarı (kendiliğinden yenileme her gün sonunda) */
export const COSTS_STALE_DAYS = 7;

/** "Maliyetler 9 gün önce alındı": yalnız maliyet yetkisi olanın ekranında; sunucu `costsAt`'i başkasına göndermez */
export function staleCostsText(costsAt: number | null | undefined, now = Date.now(), dil: Dil = 'tr'): string | null {
  if (!costsAt) return null;
  const days = Math.floor((now - costsAt) / 86_400_000);
  return days > COSTS_STALE_DAYS ? cevir(dil, 'rapor.maliyetEski', { gun: days }) : null;
}
