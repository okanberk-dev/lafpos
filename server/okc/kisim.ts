import { asc } from 'drizzle-orm';
import { kisimFor, kisimOrani, type KisimRaporu, kisimRaporu, kisimYokMesaji } from '@shared/okc-kisim';
import { SERVICE_KDV_RATE } from '@shared/order-calc';
import { db, schema, tx } from '../db/client';
import { Effects } from '../lib/effects';
import { type AllSettings, getSettings, getSyncState, setSyncState, updateSettings } from '../lib/settings';
import { kablo, notConnectedMessage } from './token-kablo';
import type { TokenxSection } from './tokenx';
import { tokenx } from './providers/tokenx';

/**
 * Yazarkasanın KDV kısımları: satışta eşlenmemiş oranın cihazdan onarılması, cihazın son okunan kısımları ve yönetimin
 * uyarısının verisi. Kararlar saf (`shared/okc-kisim.ts`); burası cihaza ve ayara dokunan kısım. Ayrıntı:
 * docs/04-YAZARKASA.md §9.4.
 */

/** Token bulutun son okunan kısımları (kablolunun kısımları köprünün durumunda) */
const BULUT_KEY = 'okc.kisimlar';

/** Satışta cihazdan kısım okuma sınırı: en sık 60 sn'de bir (testler değiştirir) */
export const kisimOkuma = { minGapMs: 60_000, lastAt: 0 };

export interface BilinenKisimlar {
  source: 'kablo' | 'bulut';
  at: number | null;
  sections: TokenxSection[];
}

/** Bu bağlantının son bilinen kısımları; `null` okunmadı (bağlı değil, Pavo, eğitim cihazı) */
export function knownSections(s: Pick<AllSettings, 'okcProvider'> = getSettings()): BilinenKisimlar | null {
  if (s.okcProvider === 'tokenkablo') {
    if (!kablo.connected) return null;
    return { source: 'kablo', at: kablo.state.connectedAt, sections: kablo.state.sections };
  }
  if (s.okcProvider === 'tokenx') {
    const saved = getSyncState<{ at: number; sections: TokenxSection[] }>(BULUT_KEY);
    return saved ? { source: 'bulut', at: saved.at, sections: saved.sections } : null;
  }
  return null;
}

/** Token bulutun okunan kısımlarını saklar ("Bağlantıyı dene" ve satıştaki okuma) */
export function rememberCloudSections(sections: TokenxSection[]) {
  setSyncState(BULUT_KEY, { at: Date.now(), sections: sections.slice(0, 50) });
}

/**
 * Cihazdan güncel kısımları okur. `force` olmadan en sık 60 sn'de bir (sınırdaysa son bilinen döner, `read: false`).
 * Okunamazsa `sections` son bilinen (ya da null) ve `reason` neden
 */
export async function readSections(force = false): Promise<{ sections: TokenxSection[] | null; read: boolean; reason: string | null }> {
  const s = getSettings();
  const known = () => knownSections(s)?.sections ?? null;
  if (s.okcProvider === 'tokenkablo' && !kablo.connected) return { sections: null, read: false, reason: notConnectedMessage(kablo.state) };
  if (s.okcProvider !== 'tokenkablo' && s.okcProvider !== 'tokenx') return { sections: null, read: false, reason: null };
  const now = Date.now();
  if (!force && now - kisimOkuma.lastAt < kisimOkuma.minGapMs) return { sections: known(), read: false, reason: null };
  kisimOkuma.lastAt = now;
  try {
    if (s.okcProvider === 'tokenkablo') {
      const sections = await kablo.refreshSections();
      return sections ? { sections, read: true, reason: null } : { sections: known(), read: false, reason: 'cihaz kısımları göndermedi' };
    }
    const c = tokenx();
    if (!c) return { sections: known(), read: false, reason: 'Token bulut bilgileri eksik' };
    const { sections } = await c.getFiscalSections();
    rememberCloudSections(sections ?? []);
    return { sections: sections ?? [], read: true, reason: null };
  } catch (e) {
    return { sections: known(), read: false, reason: e instanceof Error ? e.message : String(e) };
  }
}

/**
 * Eşlemesi eksik ya da cihazdakiyle çelişen oranlar (Token): eşli kısım cihazın bilinen kısımlarında yoksa ya da oranı
 * başkaysa o oran eşlenmemiş sayılır (yanlış KDV'yle mali fiş kesilmez)
 */
export function unmappedRates(rates: number[], map: Record<string, number>, sections: TokenxSection[] | null): number[] {
  return rates.filter((rate) => {
    const no = map[String(rate)];
    if (no == null) return true;
    if (!sections?.length) return false;
    const sec = sections.find((x) => x.sectionNo === no);
    return !sec || sec.status === 0 || kisimOrani(sec.taxPercent) !== rate;
  });
}

/**
 * Satıştan önce: sepetin oranlarından cihazda eşlenmemiş ya da yanlış eşlenmiş olanlar için cihazın kısımlarını okur
 * (en sık 60 sn'de bir), oranı tutan etkin kısmı eşlemeye yazar (ayara kalıcı, denetim kaydına). Tutan kısım yoksa
 * `missing` o oranları ve kasiyere gidecek iletiyi verir: sepet gönderilmez
 */
export async function healSectionMap(rates: number[], actorId: string | null): Promise<{ mapped: Record<string, number>; missing: number[]; message: string | null }> {
  const s = getSettings();
  const token = s.okcProvider === 'tokenkablo' || s.okcProvider === 'tokenx';
  if (!token) {
    const missing = s.okcProvider === 'pavo' ? [] : rates.filter((r) => s.okcSectionMap[String(r)] == null);
    return { mapped: {}, missing, message: missing.length ? kisimYokMesaji(missing[0]!, null, { device: 'egitim' }) : null };
  }
  const before = unmappedRates(rates, s.okcSectionMap, knownSections(s)?.sections ?? null);
  if (!before.length) return { mapped: {}, missing: [], message: null };
  const got = await readSections();
  const sections = got.sections;
  const mapped: Record<string, number> = {};
  if (sections) {
    for (const rate of before) {
      const sec = kisimFor(sections, rate);
      if (sec) mapped[String(rate)] = sec.sectionNo;
    }
  }
  if (Object.keys(mapped).length) {
    const fx = new Effects();
    tx((t) => {
      updateSettings({ okcSectionMap: { ...getSettings().okcSectionMap, ...mapped } }, t);
      for (const [rate, no] of Object.entries(mapped)) {
        fx.audit(t, { userId: actorId, action: 'okc.settings', entity: 'settings', entityId: 'okc', message: `%${rate} KDV → kısım ${no}, cihazın kısımlarından eşlendi` });
      }
      fx.emit({ topic: 'settings', kind: 'settings.updated' });
    });
    fx.flush();
  }
  const after = getSettings().okcSectionMap;
  const missing = unmappedRates(before, after, sections);
  return { mapped, missing, message: missing.length ? kisimYokMesaji(missing[0]!, sections, { device: 'token', reason: got.reason }) : null };
}

/** Yönetimin "KDV oranı → cihazdaki kısım" kartı ve Genel bakış'ın dikkat listesi için (okcStatus) */
export function kisimDurumu(s: AllSettings = getSettings()): KisimRaporu {
  const known = knownSections(s);
  const products = db.select({ name: schema.products.name, kdvRate: schema.products.kdvRate }).from(schema.products).orderBy(asc(schema.products.sort), asc(schema.products.name)).all();
  return kisimRaporu({
    provider: s.okcProvider,
    sectionMap: s.okcSectionMap,
    // Hiç kısım bildirmeyen yanıt (biçim tanınmadı) "bilinmiyor" sayılır: eşleme doğrulanamaz, uyarı "okunmadı" der
    sections: known?.sections.length ? known.sections : null,
    source: known?.source ?? null,
    readAt: known?.at ?? null,
    products,
    serviceRate: s.serviceRate > 0 ? SERVICE_KDV_RATE : null,
  });
}
