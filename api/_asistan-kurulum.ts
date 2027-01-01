/**
 * ElevenLabs kurulumunun çekirdeği (docs/ASISTAN-SES.md): AsilPOS Uzaktan'ın asistanını kuran betik
 * (scripts/elevenlabs-setup.ts, `kur`) ile Uzaktan › Erişim › Asistan kartının "Kasa asistanını kur" düğmesi
 * (api/_asistan.ts, `kasaKur`) aynı yazma kapısını, fark denetimini, araç adımını ve ağ istemcisini kullanır.
 *
 * İki ajan ayrıdır: Uzaktan'ınki rapor okur ve sahibin elle oluşturduğu ajandır; kasanınki yalnız kasa araçlarını taşır ve
 * düğmeyle oluşur. `kasaKur`'un yazabildiği yerler bir İZİN LİSTESİDİR: Redis'teki kayıtta duran ajan ve araç kimlikleri
 * (kayıt boşsa Vercel'e girilmiş BOŞ ajan) ve yeni ajan ile yeni araç oluşturma. Başka her yol durur.
 *
 * Yarıda kalma: işaret (rastgele, yalnız bu kurulumun Redis'inde) ajandan önce, ajanın kimliği araçlardan önce, her aracın
 * kimliği sonrakinden önce kaydedilir. Ajan oluşup kimliği kaydedilemediyse sonraki çalıştırma onu etiketindeki işaretle
 * bulur; aynı adlı ya da aynı genel etiketli başka ajan (başka işletmenin AsilPOS'u aynı hesabı kullanabilir) alınmaz.
 * Kimliği kaydedilmiş ajan ElevenLabs'te silindiyse etiket ARANMAZ (ajanın kopyası etiketi de taşır, araçları ortaktır): yeni
 * ajan, yeni işaret, yeni araçlar.
 *
 * Yazılan her ayar geri okunur. `GUVENLIK_KODLARI`'ndan biri tutmazsa ajan etkinleşmez ve kasaya adres verilmez; öbür
 * ayarlar tutmazsa yalnız söylenir. Gizli değer hiçbir çıktıya yazılmaz.
 */
import { createHash, randomBytes } from 'node:crypto';
import type { KasaAyarDegeri, KasaAyarDegisikligi, KasaAyarKodu, KasaKurulumPlani } from '../shared/asistan.js';
import { ISTEMCI_ARACLARI, type IstemciAraci, UZAKTAN_SISTEM_ISTEMI } from '../shared/asistan-istemci.js';
import { KASA_AJAN_AYARI, type KasaAjanAyari } from '../shared/asistan-model.js';
import { KASA_ARACLARI, KASA_DEGISKEN_ORNEKLERI, KASA_SISTEM_ISTEMI, type KasaAraci } from '../shared/kasa-asistan.js';
import { ARACLAR, elevenLabsAraci, type ElevenLabsAraci } from './_asistan-araclar.js';

export type Json = Record<string, unknown>;
const nesne = (v: unknown): Json => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Json) : {});

// ─── Korunan ajanlar ─────────────────────────────────────────────────────────

/** İşletmenin müşteri telefon ajanı (Asil yönetim panelinin kurulum betiğindekiyle aynı): buradan ona ASLA yazılmaz */
export const TELEFON_AJANI = 'agent_8701m8q76jzre71bxj10eyv6ak10';
/** Aynı hesaptaki korunan ajanların kimliklerinin SHA-256 özeti (repo herkese açık: başkasının ajan kimliği yazılmaz) */
export const KORUNAN_OZETLER: readonly string[] = [
  '2e876d542365816212b8e709734616b0603c243d53f6060f0a55137df6e13496',
  '53d584ed5d97f08beda62f06fcfdb43491c740d365ef462bde15f2dff78131e9',
];
/** Metinde (yol ya da gövde) korunan bir ajanın kimliği geçiyor mu; `ek`: ortamdaki ELEVENLABS_KORUNAN_AJANLAR */
export function korunanMi(metin: string, ek: readonly string[] = []): boolean {
  if (ek.some((id) => id.trim() && metin.includes(id.trim()))) return true;
  return (metin.match(/agent_[A-Za-z0-9]+/g) ?? []).some((id) => KORUNAN_OZETLER.includes(createHash('sha256').update(id).digest('hex')));
}
/** Ortamdaki virgüllü liste */
export const korunanlariOku = (v: string | undefined) => (v ?? '').split(',').map((x) => x.trim()).filter(Boolean);

// ─── Yazma kapısı ────────────────────────────────────────────────────────────

export interface YazmaCagrisi {
  yontem: 'POST' | 'PATCH';
  yol: string;
  alanlar: string[];
}

export class KurulumDurdu extends Error {}

/** `kasaKur`'un yazabildiği kimlikler; kurulum ilerledikçe kendi oluşturdukları eklenir */
export interface YazmaIzinleri {
  agents: Set<string>;
  tools: Set<string>;
}

/**
 * TEK yazma kapısı: yol ya da gövde korunan bir ajanın kimliğini taşıyorsa durur (çağrı yapılmaz); `izinli` verildiyse
 * yalnız listedeki ajan ve araçlara ve iki oluşturma yoluna geçirir. Kuruda yalnız listeler
 */
export class YazmaKapisi {
  readonly yazmalar: YazmaCagrisi[] = [];
  constructor(
    readonly kuru: boolean,
    readonly korunan: readonly string[],
    readonly izinli?: YazmaIzinleri,
  ) {}

  async yaz<T>(c: YazmaCagrisi & { govde: unknown }, calistir: () => Promise<T>, kuruSonuc: T): Promise<T> {
    if (korunanMi(`${c.yol} ${JSON.stringify(c.govde ?? null)}`, this.korunan)) throw new KurulumDurdu('Telefon ajanına (korunan ajana) yazma girişimi durduruldu: hiçbir çağrı yapılmadı');
    if (this.izinli && !this.yolIzinli(c.yontem, c.yol)) throw new KurulumDurdu('Bu kurulumun oluşturmadığı bir kayda yazma girişimi durduruldu');
    this.yazmalar.push({ yontem: c.yontem, yol: c.yol, alanlar: [...c.alanlar] });
    return this.kuru ? kuruSonuc : calistir();
  }

  private yolIzinli(yontem: string, yol: string): boolean {
    if (yontem === 'POST') return yol === '/v1/convai/agents/create' || yol === '/v1/convai/tools';
    const m = /^\/v1\/convai\/(agents|tools)\/([A-Za-z0-9_-]+)$/.exec(yol);
    return !!m && this.izinli![m[1] as 'agents' | 'tools'].has(m[2]!);
  }
}

/** İstenen değer gerçekte var mı (alt küme): farklı alanların yolları (boşsa fark yok); metin dizileri sırasız */
export function farklar(istenen: unknown, gercek: unknown, yol = ''): string[] {
  if (istenen === undefined) return [];
  if (Array.isArray(istenen)) {
    if (!Array.isArray(gercek) || gercek.length !== istenen.length) return [yol || '(kök)'];
    if (istenen.every((x) => typeof x !== 'object' || x === null)) {
      const a = [...istenen].map(String).sort();
      const b = [...gercek].map(String).sort();
      return a.every((x, i) => x === b[i]) ? [] : [yol || '(kök)'];
    }
    return istenen.flatMap((x, i) => farklar(x, gercek[i], `${yol}[${i}]`));
  }
  if (istenen && typeof istenen === 'object') {
    if (!gercek || typeof gercek !== 'object' || Array.isArray(gercek)) return [yol || '(kök)'];
    return Object.entries(istenen as Json).flatMap(([k, v]) => farklar(v, (gercek as Json)[k], yol ? `${yol}.${k}` : k));
  }
  return istenen === gercek ? [] : [yol || '(kök)'];
}

// ─── Ağ katmanı ──────────────────────────────────────────────────────────────

const API = 'https://api.elevenlabs.io';
/** Bir isteğin en uzun süresi */
const ISTEK_SURESI_MS = 20_000;
/** Listede en çok sayfa (sayfada 100) */
const SAYFA_EN_COK = 20;

/** Gerçeği aşağıda düz fetch ile, sahtesi testlerde. GET'ler serbest; yazmalar yalnız `YazmaKapisi`'ndan */
export interface KurulumIstemcisi {
  ajanGetir(agentId: string): Promise<Json | null>;
  araclar(): Promise<{ id: string; tool_config: Json }[]>;
  gizliDegerler(): Promise<{ secret_id: string; name: string }[]>;
  gizliOlustur(ad: string, deger: string): Promise<{ secret_id: string }>;
  gizliGuncelle(secretId: string, ad: string, deger: string): Promise<void>;
  aracOlustur(toolConfig: Json): Promise<{ id: string }>;
  aracGuncelle(toolId: string, toolConfig: Json): Promise<void>;
  ajanGuncelle(agentId: string, govde: Json): Promise<void>;
}

/** Kasa asistanının kurulumunun ek uçları */
export interface KasaKurulumIstemcisi extends KurulumIstemcisi {
  aracGetir(toolId: string): Promise<Json | null>;
  /** Etiketi taşıyan ajanların kimlikleri */
  etiketliAjanlar(etiket: string): Promise<string[]>;
  ajanOlustur(govde: Json): Promise<{ agent_id: string }>;
  /** Anahtarın ajan yazma izni; hiçbir kaydı değiştirmez */
  yazmaIzni(): Promise<KasaKurulumPlani['izin']>;
}

/** HTTP hatası: yalnız durum kodu ve ElevenLabs'in kısa durum adı (yanıt gövdesi ve anahtar yazılmaz) */
export class ApiHatasi extends Error {
  constructor(
    readonly status: number,
    readonly durum: string | null = null,
  ) {
    super(`HTTP ${status}`);
    this.name = `ElevenLabs HTTP ${status}`;
  }
}

/** Var olmayan ajan: izin yoklamasının hedefi. Gerçek kimlikler alt çizgi taşımaz, bu ad hiçbir ajana ait olamaz */
export const KASA_IZIN_YOKLAMASI = 'agent_asilpos_izin_yoklama';

/** Düz fetch ile ElevenLabs istemcisi; anahtar yalnız `xi-api-key` başlığında. Korunan ajana giden yazma burada da durur */
export function fetchIstemcisi(apiKey: string, f: typeof fetch = fetch, korunan: readonly string[] = []): KasaKurulumIstemcisi {
  const istek = async (yontem: 'GET' | 'POST' | 'PATCH', yol: string, govde?: unknown): Promise<Json | null> => {
    const body = govde === undefined ? undefined : JSON.stringify(govde);
    if (yontem !== 'GET' && korunanMi(`${yol} ${body ?? ''}`, korunan)) throw new KurulumDurdu('Korunan ajana yazma girişimi durduruldu: hiçbir çağrı yapılmadı');
    const res = await f(`${API}${yol}`, {
      method: yontem,
      headers: { 'xi-api-key': apiKey, accept: 'application/json', ...(body === undefined ? {} : { 'content-type': 'application/json' }) },
      body,
      signal: AbortSignal.timeout(ISTEK_SURESI_MS),
    });
    if (yontem === 'GET' && res.status === 404) return null;
    const text = await res.text();
    if (!res.ok) throw new ApiHatasi(res.status, hataDurumu(text));
    return text ? (JSON.parse(text) as Json) : {};
  };
  /** Sayfalı liste: `next_cursor` bitene kadar */
  const sayfalar = async (yol: string, alan: string): Promise<Json[]> => {
    const out: Json[] = [];
    let imlec: string | null = null;
    for (let i = 0; i < SAYFA_EN_COK; i++) {
      const r: Json | null = await istek('GET', `${yol}${imlec ? `&cursor=${encodeURIComponent(imlec)}` : ''}`);
      out.push(...((r?.[alan] as Json[] | undefined) ?? []));
      imlec = r?.has_more === true && typeof r.next_cursor === 'string' && r.next_cursor ? r.next_cursor : null;
      if (!imlec) break;
    }
    return out;
  };
  return {
    ajanGetir: (id) => istek('GET', `/v1/convai/agents/${encodeURIComponent(id)}`),
    araclar: async () => (await sayfalar('/v1/convai/tools?page_size=100', 'tools')) as { id: string; tool_config: Json }[],
    aracGetir: async (id) => {
      const r = await istek('GET', `/v1/convai/tools/${encodeURIComponent(id)}`);
      return r ? nesne(r.tool_config) : null;
    },
    etiketliAjanlar: async (etiket) =>
      (await sayfalar(`/v1/convai/agents?page_size=100&tags=${encodeURIComponent(etiket)}`, 'agents'))
        .filter((a) => Array.isArray(a.tags) && a.tags.includes(etiket) && typeof a.agent_id === 'string')
        .map((a) => a.agent_id as string),
    ajanOlustur: async (govde) => ({ agent_id: String((await istek('POST', '/v1/convai/agents/create', govde))?.agent_id ?? '') }),
    gizliDegerler: async () => ((await istek('GET', '/v1/convai/secrets'))?.secrets as { secret_id: string; name: string }[] | undefined) ?? [],
    gizliOlustur: async (name, value) => ({ secret_id: String((await istek('POST', '/v1/convai/secrets', { type: 'new', name, value }))?.secret_id ?? '') }),
    gizliGuncelle: async (id, name, value) => void (await istek('PATCH', `/v1/convai/secrets/${encodeURIComponent(id)}`, { type: 'update', name, value })),
    aracOlustur: async (tool_config) => ({ id: String((await istek('POST', '/v1/convai/tools', { tool_config }))?.id ?? '') }),
    aracGuncelle: async (id, tool_config) => void (await istek('PATCH', `/v1/convai/tools/${encodeURIComponent(id)}`, { tool_config })),
    ajanGuncelle: async (id, govde) => void (await istek('PATCH', `/v1/convai/agents/${encodeURIComponent(id)}`, govde)),
    // ElevenLabs izni kayıttan önce denetler: izinsiz anahtar 401/403, izinli anahtar "ajan yok" (404) ya da biçim hatası alır
    yazmaIzni: async () => {
      try {
        await istek('PATCH', `/v1/convai/agents/${KASA_IZIN_YOKLAMASI}`, {});
        return 'bilinmiyor';
      } catch (e) {
        if (!(e instanceof ApiHatasi)) return 'bilinmiyor';
        if (e.status === 401 || e.status === 403) return 'yok';
        return e.status === 400 || e.status === 404 || e.status === 422 ? 'var' : 'bilinmiyor';
      }
    },
  };
}

/** Hata gövdesinden yalnız kısa durum adı (`missing_permissions`); biçimi tutmayan metin alınmaz */
function hataDurumu(text: string): string | null {
  try {
    const d = nesne(nesne(JSON.parse(text)).detail).status;
    return typeof d === 'string' && /^[a-z_]{1,60}$/.test(d) ? d : null;
  } catch {
    return null;
  }
}

// ─── Araçlar (iki kurulumun ortak adımı) ─────────────────────────────────────

type AracTanimi = ElevenLabsAraci | IstemciAraci | KasaAraci;

/** İstenen araçlar sırayla: var olan (`bul`) farklıysa güncellenir, olmayan oluşturulur. Dönen kimlikler istenen sırada */
async function araclariKur(
  istemci: Pick<KurulumIstemcisi, 'aracOlustur' | 'aracGuncelle'>,
  kapi: YazmaKapisi,
  istenenler: readonly AracTanimi[],
  bul: (ad: string) => { id: string; tool_config: Json } | undefined,
  olustu?: (ad: string, id: string) => Promise<void>,
): Promise<{ kimlikler: string[]; yeni: number; degisen: number }> {
  const kimlikler: string[] = [];
  let yeni = 0;
  let degisen = 0;
  for (const t of istenenler) {
    const var_ = bul(t.name);
    if (var_) {
      kimlikler.push(var_.id);
      const f = farklar(t, var_.tool_config);
      if (f.length) {
        await kapi.yaz({ yontem: 'PATCH', yol: `/v1/convai/tools/${var_.id}`, alanlar: f.map((x) => `tool_config.${x.replace(/\[\d+\].*$/, '')}`), govde: { tool_config: t } }, () => istemci.aracGuncelle(var_.id, t as unknown as Json), undefined);
        degisen++;
      }
    } else {
      const r = await kapi.yaz({ yontem: 'POST', yol: '/v1/convai/tools', alanlar: ['tool_config'], govde: { tool_config: t } }, () => istemci.aracOlustur(t as unknown as Json), { id: `(kuru: ${t.name})` });
      if (!kapi.kuru) await olustu?.(t.name, r.id);
      kimlikler.push(r.id);
      yeni++;
    }
  }
  return { kimlikler, yeni, degisen };
}

// ─── AsilPOS Uzaktan'ın asistanı (scripts/elevenlabs-setup.ts) ───────────────

/** Araç gizli değerinin ElevenLabs'teki adı (convai secrets) */
export const ARAC_GIZLI_ADI = 'asilpos_asistani_arac_gizli';
/** Görüşme başına en çok süre (sn) */
export const GORUSME_EN_COK_SN = 600;
export const DIL = 'tr';
export const SAAT_DILIMI = 'Europe/Istanbul';
/**
 * Yazılı sohbetin tarayıcıda beklediği olaylar (shared/asistan-istemci.ts `gelenOlay`): ajanın metni ve istemci aracı
 * çağrısı. Ajanın listesinde yoksa eklenir; listedeki öbür olaylara (ses, kesme, döküm) dokunulmaz
 */
export const ISTEMCI_OLAYLARI = ['agent_response', 'client_tool_call'] as const;
/**
 * Uzaktan'ın ajanında görüşme başında tarayıcının geçersiz kılmasına izin verilen alanlar
 * (`platform_settings.overrides.conversation_config_override`): yazılı sohbet her görüşmede `conversation.text_only`,
 * İngilizcede ayrıca istemi gönderir (shared/asistan-istemci.ts `baslangicIletisi`). ElevenLabs izni açılmamış alanı görüşme
 * başında reddeder (tests/asistan-kurulum.test.ts iletinin alanlarını izinle karşılaştırır). Kasanın ajanında istem izni
 * KAPALIDIR (`KASA_IZINLERI`)
 */
export const GECERSIZ_KILMA_IZINLERI = { agent: { prompt: { prompt: true } }, conversation: { text_only: true } } as const;
/** Sistem istemi (shared/asistan-istemci.ts): İngilizce görüşmede tarayıcı aynı metni dil kuralıyla gönderir */
export const SISTEM_ISTEMI = UZAKTAN_SISTEM_ISTEMI;

export interface KurulumSecenekleri {
  kuru: boolean;
  /** ELEVENLABS_POS_AGENT_ID */
  agentId: string | undefined;
  /** AsilPOS Uzaktan'ın kökü (https) */
  kok: string;
  /** AGENT_TOOL_SECRET (yalnız ElevenLabs'e gizli değer olarak gider; çıktıya yazılmaz) */
  aracGizlisi: string | undefined;
  gizliYenile: boolean;
  /** ElevenLabs'te elle oluşturulmuş görüşme sonrası webhook'un kimliği (verilirse ajana bağlanır; yalnız döküm, ses yok) */
  webhookId?: string;
  /** Telefon ajanı dışında korunan ajanlar */
  korunan?: readonly string[];
  cikti: (satir: string) => void;
}

export interface KurulumSonucu {
  kod: 0 | 1;
  yazmalar: YazmaCagrisi[];
}

/** Uzaktan'ın asistanının kurulumu: gizli değer, araçlar, ajanın yönetilen alanları */
export async function kur(istemci: KurulumIstemcisi, s: KurulumSecenekleri): Promise<KurulumSonucu> {
  const korunan = [TELEFON_AJANI, ...(s.korunan ?? [])].filter((x) => x.trim());
  const kapi = new YazmaKapisi(s.kuru, korunan);
  const yaz = s.cikti;
  const agentId = s.agentId?.trim() ?? '';
  try {
    if (!agentId) throw new KurulumDurdu('ELEVENLABS_POS_AGENT_ID ortamda yok: ajanı ElevenLabs’te oluşturup kimliğini girin');
    if (korunan.includes(agentId)) throw new KurulumDurdu('ELEVENLABS_POS_AGENT_ID telefon ajanının (korunan ajanın) kimliği: hiçbir çağrı yapılmadı');
    if (!/^https:\/\/[^\s/]+/.test(s.kok)) throw new KurulumDurdu('AsilPOS Uzaktan’ın kökü https:// ile başlamalı (--kok ya da ASISTAN_SES_KOKU)');
    if (!s.aracGizlisi || s.aracGizlisi.trim().length < 32) throw new KurulumDurdu('AGENT_TOOL_SECRET ortamda yok ya da 32 karakterden kısa');

    const ajan = await istemci.ajanGetir(agentId);
    if (!ajan) throw new KurulumDurdu('ELEVENLABS_POS_AGENT_ID ile ajan bulunamadı');
    // Kasanın ajanında istem izni kapalı kalmalı ve rapor araçları olmamalı
    if (metinler(ajan.tags).includes(KASA_ETIKETI)) throw new KurulumDurdu('ELEVENLABS_POS_AGENT_ID kasa asistanının ajanı: Uzaktan’ın asistanı için ayrı ajan açın');
    yaz(`ajan: ${agentId} (var)`);

    // 1. Araç gizli değeri (adıyla)
    const gizli = (await istemci.gizliDegerler()).find((x) => x.name === ARAC_GIZLI_ADI);
    let gizliKimlik: string;
    if (!gizli) {
      const r = await kapi.yaz(
        { yontem: 'POST', yol: '/v1/convai/secrets', alanlar: ['name', 'value'], govde: { name: ARAC_GIZLI_ADI } },
        () => istemci.gizliOlustur(ARAC_GIZLI_ADI, s.aracGizlisi!.trim()),
        { secret_id: '(kuru: oluşturulacak gizli değer)' },
      );
      gizliKimlik = r.secret_id;
      yaz('araç gizli değeri: oluşturulacak');
    } else {
      gizliKimlik = gizli.secret_id;
      if (s.gizliYenile) {
        await kapi.yaz({ yontem: 'PATCH', yol: `/v1/convai/secrets/${gizli.secret_id}`, alanlar: ['name', 'value'], govde: { name: ARAC_GIZLI_ADI } }, () => istemci.gizliGuncelle(gizli.secret_id, ARAC_GIZLI_ADI, s.aracGizlisi!.trim()), undefined);
        yaz('araç gizli değeri: güncellenecek (--gizli-yenile)');
      } else yaz('araç gizli değeri: var (değeri okunamaz; değiştirmek için --gizli-yenile)');
    }

    // 2. Araçlar: yalnız ajanın kendi araçları arasında adıyla (başka ajanın aynı adlı aracına dokunulmaz)
    const promptu = nesne(nesne(nesne(ajan.conversation_config).agent).prompt);
    const ajanAraclari = Array.isArray(promptu.tool_ids) ? (promptu.tool_ids as unknown[]).filter((x): x is string => typeof x === 'string') : [];
    const hepsi = await istemci.araclar();
    // Sunucu araçları (okuma) ve Uzaktan'ın istemci araçları (KEL-2: sayfa açma ve taslaklar; tarayıcıda çalışır, hiçbir
    // şey yazmaz). Kasanın araçları burada yok: kasanın ajanı ayrı (`kasaKur`)
    const istenenler: AracTanimi[] = [...ARACLAR.map((a) => elevenLabsAraci(a, s.kok, gizliKimlik)), ...ISTEMCI_ARACLARI];
    const yonetilen = new Set(istenenler.map((t) => t.name));
    const { kimlikler, yeni, degisen } = await araclariKur(istemci, kapi, istenenler, (ad) => hepsi.find((x) => ajanAraclari.includes(x.id) && x.tool_config?.name === ad));
    yaz(`araçlar: ${kimlikler.length} (${yeni + degisen} yazma)`);
    // Ajanın bizim yönetmediğimiz araçları kalır (eski kurulumun eklediği kasa araçları da)
    const yabanci = ajanAraclari.filter((id) => !yonetilen.has(String(hepsi.find((x) => x.id === id)?.tool_config?.name ?? '')));

    // 3. Ajanın yönetilen alanları
    // Tarayıcıya giden olaylar: ajanın listesi varsa eksik olan eklenir (birleşim; var olan çıkarılmaz), liste yoksa
    // ElevenLabs'in varsayılanı kalır (bilmediğimiz varsayılanı ezmemek için yazılmaz)
    const olaylar = nesne(nesne(ajan.conversation_config).conversation).client_events;
    const istenenOlaylar = Array.isArray(olaylar) ? [...new Set([...olaylar.filter((x): x is string => typeof x === 'string'), ...ISTEMCI_OLAYLARI])] : undefined;
    const istenen: Json = {
      conversation_config: {
        agent: { language: DIL, prompt: { prompt: SISTEM_ISTEMI, tool_ids: [...kimlikler, ...yabanci], timezone: SAAT_DILIMI } },
        conversation: { max_duration_seconds: GORUSME_EN_COK_SN, ...(istenenOlaylar ? { client_events: istenenOlaylar } : {}) },
      },
      platform_settings: {
        auth: { enable_auth: true },
        privacy: { record_voice: false },
        overrides: { conversation_config_override: GECERSIZ_KILMA_IZINLERI },
        ...(s.webhookId?.trim() ? { workspace_overrides: { webhooks: { post_call_webhook_id: s.webhookId.trim(), events: ['transcript'], send_audio: false } } } : {}),
      },
    };
    const f = farklar(istenen, ajan);
    if (f.length) {
      const govde = Object.fromEntries(Object.entries(istenen).filter(([k]) => f.some((x) => x === k || x.startsWith(`${k}.`))));
      await kapi.yaz({ yontem: 'PATCH', yol: `/v1/convai/agents/${agentId}`, alanlar: [...new Set(f.map((x) => x.replace(/\[\d+\].*$/, '')))], govde }, () => istemci.ajanGuncelle(agentId, govde), undefined);
      yaz(`ajan: ${f.length} alan güncellenecek`);
    } else yaz('ajan: fark yok, yazılmadı');
    if (!s.webhookId?.trim()) {
      yaz(
        `görüşme kaydı: ElevenLabs › Settings › Webhooks'ta HMAC'li bir webhook oluşturun (adres ${s.kok.replace(/\/+$/, '')}/api/asistan-ses/webhook), gizli değerini Vercel'e ELEVENLABS_WEBHOOK_SECRET olarak girin ve betiği --webhook <kimlik> ile yeniden çalıştırın (yalnız döküm, ses kapalı)`,
      );
    }
  } catch (e) {
    yaz(`DURDU: ${e instanceof KurulumDurdu ? e.message : `beklenmeyen hata (${e instanceof Error ? e.name : 'hata'})`}`);
    return bitir(1);
  }
  return bitir(0);

  function bitir(kod: 0 | 1): KurulumSonucu {
    if (s.kuru) {
      yaz(`kuru çalıştırma: ${kapi.yazmalar.length} yazma çağrısı YAPILMADI:`);
      for (const c of kapi.yazmalar) yaz(`  ${c.yontem} ${c.yol}: ${c.alanlar.join(', ')}`);
    } else yaz(`yazma çağrısı: ${kapi.yazmalar.length}`);
    return { kod, yazmalar: kapi.yazmalar };
  }
}

// ─── Kasa asistanı (Uzaktan › Erişim › Asistan kartının düğmesi) ─────────────

export const KASA_AJAN_ADI = 'AsilPOS Kasa Asistanı';
/** Bütün AsilPOS kurulumlarının kasa ajanlarında aynı: ElevenLabs'te bulunsun diye. Sahiplenmeye yetmez */
export const KASA_ETIKETI = 'asilpos-kasa-asistani';
/** Yalnız bu kurulumun ajanında: işaret Redis'te */
const isaretEtiketi = (isaret: string) => `asilpos-kasa-${isaret}`;
const ISARET_ETIKETI = /^asilpos-kasa-[0-9a-f]{12,40}$/;
const yeniIsaret = () => randomBytes(9).toString('hex');

/** Redis'teki kayıt: yazılabilecek kimlikler (izin listesi) ve ajanın kullanılabilir olup olmadığı */
export interface KasaAjanKaydi {
  /** Ajandan önce yazılan rastgele işaret; ajanın etiketinde de durur */
  isaret: string;
  ajan: string | null;
  /** Araç adı → ElevenLabs kimliği */
  araclar: Record<string, string>;
  /** Güvenlik ayarları geri okunup tuttu mu: kasaya yalnız etkin ajanın adresi verilir */
  etkin: boolean;
  /** Harcama sınırları da tuttu mu (`SES_KODLARI`): tutmadıysa sesli görüşmeye adres verilmez. Ses öncesi kayıtta yok */
  ses: boolean;
  /** Kurulumun ajana yazdığı ses; ajandaki bundan farklıysa sahibin seçimidir */
  yazilanSes: string | null;
  /** Son tamamlanan kurulumun `kurulumSurumu` */
  surum: string | null;
  at: number | null;
  kim: string | null;
}

const KIMLIK = /^[A-Za-z0-9_-]{8,64}$/;
const metinYaDaNull = (v: unknown) => (typeof v === 'string' && v ? v.slice(0, 200) : null);

/** Redis'teki kayıt; bozuksa null. Biçimi tutmayan ajan kimliği yok sayılır (etkin de değildir) */
export function kasaAjanOku(raw: unknown): KasaAjanKaydi | null {
  if (typeof raw !== 'string') return null;
  let v: Json;
  try {
    v = nesne(JSON.parse(raw));
  } catch {
    return null;
  }
  if (typeof v.isaret !== 'string' || !/^[0-9a-f]{12,40}$/.test(v.isaret)) return null;
  const ajan = typeof v.ajan === 'string' && KIMLIK.test(v.ajan) ? v.ajan : null;
  const araclar = Object.fromEntries(Object.entries(nesne(v.araclar)).filter((x): x is [string, string] => /^kasa_[a-z_]{1,50}$/.test(x[0]) && typeof x[1] === 'string' && KIMLIK.test(x[1])));
  const etkin = !!ajan && v.etkin === true;
  return { isaret: v.isaret, ajan, araclar, etkin, ses: etkin && v.ses === true, yazilanSes: metinYaDaNull(v.yazilanSes), surum: metinYaDaNull(v.surum), at: typeof v.at === 'number' ? v.at : null, kim: metinYaDaNull(v.kim) };
}

/**
 * Kasanın ajanında görüşme başında değiştirilebilenler: YALNIZ dil ve yalnız-yazı. İstem ajanda durur: imzalı adres
 * tarayıcıya gider, istem izni açık olsaydı adresi alan kişi istemi işletmenin parasıyla değiştirirdi. (Yazdığı ileti ve
 * değişkenler yine isteme girer: bu, başka iş yaptırmayı zorlaştırır, sınır değildir. Sınır, araçların kasadaki yetkisi
 * ve görüşme sayısıdır)
 */
export const KASA_IZINLERI = {
  agent: { language: true, first_message: false, prompt: { prompt: false, llm: false, reasoning_effort: false, tool_ids: false, knowledge_base: false } },
  conversation: { text_only: true, max_duration_seconds: false },
} as const;
const KASA_ACIK_IZINLER: readonly string[] = ['conversation_config_override.agent.language', 'conversation_config_override.conversation.text_only'];

/** Tarayıcıya giden olaylar. İlk beşi olmadan yazılı ya da sesli görüşme çalışmaz: geri okumada onlar aranır */
const KASA_OLAYLARI = ['client_tool_call', 'agent_response', 'user_transcript', 'audio', 'interruption', 'agent_response_correction', 'conversation_initiation_metadata', 'ping'];
const GEREKLI_OLAYLAR = KASA_OLAYLARI.slice(0, 5);

/** Bunlardan biri geri okununca tutmazsa ajan etkinleşmez (olaylar eksikse görüşme zaten çalışmaz) */
export const GUVENLIK_KODLARI: readonly KasaAyarKodu[] = ['giris', 'izinler', 'istem', 'araclar', 'ekler', 'olaylar', 'sesKaydi'];

/** Bunlardan biri tutmazsa yalnız ses açılmaz: sesin dakikası ücretli, ElevenLabs'in kendi sınırı son kapıdır */
const SES_KODLARI: readonly KasaAyarKodu[] = ['sinir', 'sure'];
const SES_YOLU = 'conversation_config.tts.voice_id';
/** Kurulum sesi bir kez yazdıktan sonra ajandaki ses değiştiyse sahip ElevenLabs'te başka ses seçmiştir: güncelleme onu ezmez */
const sahibinSesi = (ajan: Json, yazilan: string | null): boolean => {
  const v = oku(ajan, SES_YOLU);
  return yazilan !== null && typeof v === 'string' && !!v && v !== yazilan;
};

/** Ajanın yönetilen bir alanı */
interface Alan {
  kod: KasaAyarKodu;
  /** Ajandaki yol (noktalı) */
  yol: string;
  deger: unknown;
  /** Geri okunan değer tutuyor mu; verilmezse istenen değer gerçekte var mı (`farklar`) */
  tutar?: (gercek: unknown) => boolean;
  /** Önizlemede yazılacak değer; verilmezse alan önizlemede tek başına değer yazmaz */
  goster?: (v: unknown) => KasaAyarDegeri;
  /** Zorunlu alan reddedilirse kurulum durur; öbürleri kodlarıyla ayrı ayrı denenir */
  zorunlu?: boolean;
}

const oku = (v: unknown, yol: string): unknown => yol.split('.').reduce<unknown>((x, k) => nesne(x)[k], v);
const acikIzinler = (v: unknown, yol = ''): string[] =>
  v && typeof v === 'object' ? Object.entries(v).flatMap(([k, x]) => acikIzinler(x, yol ? `${yol}.${k}` : k)) : v === true ? [yol] : [];
const yalin = (v: unknown): KasaAyarDegeri => (typeof v === 'string' || typeof v === 'number' || typeof v === 'boolean' ? v : null);
const metinler = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : []);
/** ElevenLabs kullanılmayan alanı boş metin, boş liste ya da değerleri null nesne olarak da döner */
const dolu = (v: unknown): boolean => (typeof v === 'string' ? !!v.trim() : Array.isArray(v) ? v.length > 0 : v && typeof v === 'object' ? Object.values(v).some((x) => x != null) : !!v);

const PROMPT = 'conversation_config.agent.prompt';
const HAZIR_ARACLAR = `${PROMPT}.built_in_tools`;
/** Kasanın ajanında olmaması gerekenler: MCP sunucusu, bilgi tabanı ve ElevenLabs'in hazır araçları (numaraya aktarma…) */
const EK_ALANLAR = [`${PROMPT}.mcp_server_ids`, `${PROMPT}.native_mcp_server_ids`, `${PROMPT}.knowledge_base`] as const;

/** Yazılacak izinler: bizimkiler ve ajanda bugün açık olan başka her izin adıyla false (PATCH adı geçmeyeni açık bırakır) */
function yazilacakIzinler(bugunku: unknown): Json {
  const out = structuredClone({ conversation_config_override: KASA_IZINLERI }) as Json;
  for (const yol of acikIzinler(bugunku).filter((x) => !KASA_ACIK_IZINLER.includes(x))) {
    const adimlar = yol.split('.');
    let n = out;
    for (const k of adimlar.slice(0, -1)) n = n[k] = nesne(n[k]);
    n[adimlar.at(-1)!] = false;
  }
  return out;
}

/**
 * Ajanın yönetilen alanları; `ajan`: bugünkü hâli (açık izinler adlarıyla kapatılır, hazır araçlara adlarıyla null yazılır);
 * `yazilanSes`: kurulumun daha önce yazdığı ses
 */
function kasaAlanlari(aracKimlikleri: readonly string[], etiketler: readonly string[], a: KasaAjanAyari, ajan: Json = {}, yazilanSes: string | null = null): Alan[] {
  const c = 'conversation_config';
  const p = 'platform_settings';
  const yedek = a.yedekler.length ? { preference: 'override', order: [...a.yedekler] } : { preference: 'disabled' };
  // Realtime modelde düşünme, ses ve dinleme tek modeldedir: bunlar yazılmaz
  const ayriModeller: Alan[] = [
    { kod: 'model', yol: `${c}.agent.prompt.llm`, deger: a.llm, goster: yalin },
    { kod: 'model', yol: `${c}.agent.prompt.temperature`, deger: a.sicaklik },
    { kod: 'dusunme', yol: `${c}.agent.prompt.reasoning_effort`, deger: a.dusunme, goster: yalin },
    { kod: 'yedek', yol: `${c}.agent.prompt.backup_llm_config`, deger: yedek, goster: (v) => (nesne(v).preference === 'disabled' ? false : metinler(nesne(v).order).join(', ') || null) },
    { kod: 'yedek', yol: `${c}.agent.prompt.cascade_timeout_seconds`, deger: a.yedekSuresiSn },
    { kod: 'ses', yol: `${c}.tts.model_id`, deger: a.sesModeli, goster: yalin },
    { kod: 'dinleme', yol: `${c}.asr.provider`, deger: a.dinleme, goster: yalin },
  ];
  if (a.sesKimligi && !sahibinSesi(ajan, yazilanSes)) ayriModeller.push({ kod: 'konusanSes', yol: SES_YOLU, deger: a.sesKimligi, goster: (v) => (v === a.sesKimligi ? a.sesAdi : 'ElevenLabs') });
  return [
    { kod: 'giris', yol: `${p}.auth.enable_auth`, deger: true, goster: yalin, zorunlu: true },
    {
      kod: 'izinler',
      yol: `${p}.overrides`,
      deger: yazilacakIzinler(oku(ajan, `${p}.overrides`)),
      // Yalnız bizim yazdıklarımız değil, açık kalan HER izin bakılır
      tutar: (v) => farklar({ conversation_config_override: { agent: { language: true }, conversation: { text_only: true } } }, v).length === 0 && acikIzinler(v).every((x) => KASA_ACIK_IZINLER.includes(x)),
      zorunlu: true,
    },
    { kod: 'istem', yol: `${c}.agent.prompt.prompt`, deger: KASA_SISTEM_ISTEMI, zorunlu: true },
    { kod: 'araclar', yol: `${c}.agent.prompt.tool_ids`, deger: [...aracKimlikleri], zorunlu: true },
    ...EK_ALANLAR.map((yol): Alan => ({ kod: 'ekler', yol, deger: [], tutar: (v) => !dolu(v), goster: dolu, zorunlu: true })),
    { kod: 'ekler', yol: HAZIR_ARACLAR, deger: Object.fromEntries(Object.keys(nesne(oku(ajan, HAZIR_ARACLAR))).map((ad) => [ad, null])), tutar: (v) => !dolu(v), goster: dolu, zorunlu: true },
    { kod: 'olaylar', yol: `${c}.conversation.client_events`, deger: KASA_OLAYLARI, tutar: (v) => GEREKLI_OLAYLAR.every((x) => metinler(v).includes(x)), zorunlu: true },
    { kod: 'temel', yol: 'tags', deger: [...etiketler], tutar: (v) => etiketler.every((x) => metinler(v).includes(x)), zorunlu: true },
    { kod: 'temel', yol: `${c}.agent.language`, deger: DIL, zorunlu: true },
    { kod: 'temel', yol: `${c}.agent.first_message`, deger: '', tutar: (v) => !v, zorunlu: true },
    { kod: 'temel', yol: `${c}.agent.dynamic_variables.dynamic_variable_placeholders`, deger: { ...KASA_DEGISKEN_ORNEKLERI }, zorunlu: true },
    { kod: 'temel', yol: `${c}.agent.prompt.timezone`, deger: SAAT_DILIMI, zorunlu: true },
    { kod: 'sesKaydi', yol: `${p}.privacy.record_voice`, deger: false, goster: yalin, zorunlu: true },
    { kod: 'saklama', yol: `${p}.privacy.retention_days`, deger: a.saklamaGun, goster: yalin, zorunlu: true },
    { kod: 'sure', yol: `${c}.conversation.max_duration_seconds`, deger: a.enUzunSn, goster: yalin, zorunlu: true },
    { kod: 'sinir', yol: `${p}.call_limits.daily_limit`, deger: a.gunlukGorusme, goster: yalin },
    { kod: 'esZamanli', yol: `${p}.call_limits.agent_concurrency_limit`, deger: a.esZamanli, goster: yalin },
    // Eş zamanlı sınır aşılınca iki kat ücretle sürmesin
    { kod: 'esZamanli', yol: `${p}.call_limits.bursting_enabled`, deger: false },
    { kod: 'realtime', yol: `${c}.realtime_model`, deger: a.realtime, tutar: (v) => (v ?? null) === a.realtime, goster: (v) => yalin(v) ?? false },
    ...(a.realtime ? [] : ayriModeller),
    { kod: 'sira', yol: `${c}.turn.turn_model`, deger: a.siraModeli, goster: yalin },
    { kod: 'bekleme', yol: `${c}.turn.turn_timeout`, deger: a.seslenmeSn, goster: yalin },
    { kod: 'bekleme', yol: `${c}.turn.silence_end_call_timeout`, deger: a.sessizlikSn },
    { kod: 'sabir', yol: `${c}.turn.turn_eagerness`, deger: a.sabir, goster: yalin },
    { kod: 'erken', yol: `${c}.turn.speculative_turn`, deger: a.erkenYanit, goster: yalin },
    { kod: 'arkaPlan', yol: `${c}.vad.background_voice_detection`, deger: a.arkaPlanSesi, goster: yalin },
    { kod: 'ingilizce', yol: `${c}.language_presets`, deger: { en: { overrides: {} } }, tutar: (v) => 'en' in nesne(v), goster: (v) => 'en' in nesne(v) },
  ];
}

const alanTutar = (x: Alan, ajan: Json) => (x.tutar ? x.tutar(oku(ajan, x.yol)) : farklar(x.deger, oku(ajan, x.yol)).length === 0);

/** Alanlardan tek gövde (iç içe nesne) */
function govdeKur(alanlar: readonly Alan[]): Json {
  const out: Json = {};
  for (const x of alanlar) {
    const adimlar = x.yol.split('.');
    let n = out;
    for (const k of adimlar.slice(0, -1)) n = (n[k] ??= {}) as Json;
    n[adimlar.at(-1)!] = x.deger;
  }
  return out;
}

/** Bu derlemenin kuracağı ajanın özeti: istem, araç ya da ayar değişince kart "Güncelle" der */
export const kurulumSurumu = (a: KasaAjanAyari = KASA_AJAN_AYARI) =>
  createHash('sha256')
    .update(JSON.stringify([KASA_ARACLARI, kasaAlanlari([], [], a).map((x) => [x.yol, x.deger])]))
    .digest('hex')
    .slice(0, 12);
export const KURULUM_SURUMU = kurulumSurumu();

export interface KasaKurGirdisi {
  istemci: KasaKurulumIstemcisi;
  /** Redis'teki kayıt (`kasaAjanOku`) */
  kayit: KasaAjanKaydi | null;
  /** Kaydı yazar; yazamazsa ATMALI (kurulum orada durur) */
  kaydet: (k: KasaAjanKaydi) => Promise<void>;
  /** Vercel'deki ELEVENLABS_POS_AGENT_ID; Uzaktan'ın asistanı kuruluysa (kimlik onundur) null */
  ortamAjani: string | null;
  korunan?: readonly string[];
  kuru: boolean;
  /** Kuranın e-postası (yalnız kayıtta) */
  kim: string | null;
  now: number;
  /** Testler başka model dener; verilmezse shared/asistan-model.ts */
  ayar?: KasaAjanAyari;
}

export interface KasaKurCiktisi {
  plan: KasaKurulumPlani;
  etkin: boolean;
  /** Geri okununca tutmayan ayarlar (kuruda boş) */
  tutmayan: KasaAyarKodu[];
}

/** Dolu olması ajanın başka iş için kullanıldığını gösteren alanlar */
const DOLULUK_ALANLARI = [`${PROMPT}.prompt`, 'conversation_config.agent.first_message', `${PROMPT}.tool_ids`, `${PROMPT}.tools`, HAZIR_ARACLAR, ...EK_ALANLAR, `${PROMPT}.custom_llm`, 'platform_settings.data_collection', 'platform_settings.evaluation.criteria', 'phone_numbers', 'whatsapp_accounts', 'procedures', 'workflow.edges'];

/**
 * Ortamdaki ajan kasaya verilebilir mi: YALNIZ elle açılmış boş ajan. Kurulum istemi, ilk iletiyi ve araç listesini ezer;
 * biri doluysa ajan başka bir işindir. İşaret etiketi taşıyan, başka bir AsilPOS kurulumunun yarıda kalan ajanıdır
 */
const kasayaUygun = (ajan: Json): boolean => !DOLULUK_ALANLARI.some((yol) => dolu(oku(ajan, yol))) && !metinler(ajan.tags).some((t) => ISARET_ETIKETI.test(t));

/** Anahtarların sırasından bağımsız özet (ElevenLabs aynı ayarı başka sırayla dönebilir) */
const sirali = (v: unknown): unknown => (Array.isArray(v) ? v.map(sirali) : v && typeof v === 'object' ? Object.entries(v).sort(([x], [y]) => (x < y ? -1 : 1)).map(([k, x]) => [k, sirali(x)]) : (v ?? null));

/** Kasanın ajanını kurar ya da günceller; `kuru`: yalnız plan (hiçbir şey yazmaz, kaydetmez) */
export async function kasaKur(g: KasaKurGirdisi): Promise<KasaKurCiktisi> {
  const { istemci } = g;
  const korunan = g.korunan ?? [];
  const ayar = g.ayar ?? KASA_AJAN_AYARI;
  const izinler: YazmaIzinleri = { agents: new Set(), tools: new Set() };
  const kapi = new YazmaKapisi(g.kuru, korunan, izinler);
  const kayit: KasaAjanKaydi = g.kayit ? { ...g.kayit, araclar: { ...g.kayit.araclar } } : { isaret: yeniIsaret(), ajan: null, araclar: {}, etkin: false, ses: false, yazilanSes: null, surum: null, at: null, kim: null };
  const kaydet = async () => {
    if (!g.kuru) await g.kaydet({ ...kayit, araclar: { ...kayit.araclar } });
  };

  // 1. Hedef ajan: kayıttaki; kimliği hiç kaydedilmediyse yarıda kalan kurulumunki; yoksa Vercel'e girilen boş ajan;
  // hiçbiri yoksa yenisi
  let nasil: KasaKurulumPlani['ajan'] = 'yeni';
  let ajan: Json | null = null;
  let ortamAtlandi = false;
  let oncekiYok = false;
  if (kayit.ajan) {
    if (korunanMi(kayit.ajan, korunan)) throw new KurulumDurdu('Kayıttaki ajan korunan bir ajan: hiçbir şey yazılmadı');
    ajan = await istemci.ajanGetir(kayit.ajan);
    if (ajan) nasil = 'var';
    else {
      // ElevenLabs'te silinmiş. Eski işaret aranmaz: onu taşıyan ajan silinenin kopyasıdır, sahibi başka iş için
      // değiştirmiş olabilir. Yeni işaret, yarıda kalırsa sonraki basışın da kopyayı almamasını sağlar. Kopya eski araç
      // kayıtlarını da kullanır: onlar bırakılır, yeni ajanın araçları yeniden oluşur
      oncekiYok = true;
      Object.assign(kayit, { isaret: yeniIsaret(), ajan: null, araclar: {}, etkin: false, ses: false, yazilanSes: null });
    }
  }
  const isaret = isaretEtiketi(kayit.isaret);
  if (!ajan && g.kayit && !oncekiYok) {
    for (const id of await istemci.etiketliAjanlar(isaret)) {
      if (!KIMLIK.test(id) || korunanMi(id, korunan)) continue;
      const a = await istemci.ajanGetir(id);
      if (!a || !metinler(a.tags).includes(isaret)) continue;
      nasil = 'bulundu';
      ajan = a;
      kayit.ajan = id;
      break;
    }
  }
  if (!ajan && g.ortamAjani) {
    const uygunKimlik = KIMLIK.test(g.ortamAjani) && !korunanMi(g.ortamAjani, korunan);
    const a = uygunKimlik ? await istemci.ajanGetir(g.ortamAjani) : null;
    if (a && kasayaUygun(a)) {
      nasil = 'ortam';
      ajan = a;
      kayit.ajan = g.ortamAjani;
    } else ortamAtlandi = true;
  }
  if (nasil === 'yeni') {
    const temel = kasaAlanlari([], [KASA_ETIKETI, isaret], ayar).filter((x) => x.zorunlu && x.kod !== 'araclar' && x.kod !== 'ekler');
    const govde = { name: KASA_AJAN_ADI, ...govdeKur(temel) };
    // İşaret ajandan önce kaydedilir: ajan oluşup kimliği kaydedilemezse sonraki çalıştırma onu bulur
    await kaydet();
    const r = await kapi.yaz({ yontem: 'POST', yol: '/v1/convai/agents/create', alanlar: Object.keys(govde), govde }, () => istemci.ajanOlustur(govde), { agent_id: '' });
    if (!g.kuru) {
      if (!KIMLIK.test(r.agent_id) || korunanMi(r.agent_id, korunan)) throw new KurulumDurdu('ElevenLabs yeni ajanın kimliğini vermedi');
      kayit.ajan = r.agent_id;
      await kaydet();
      ajan = await istemci.ajanGetir(r.agent_id);
      if (!ajan) throw new KurulumDurdu('Yeni ajan geri okunamadı');
    }
  } else if (nasil !== 'var') await kaydet();
  if (kayit.ajan) izinler.agents.add(kayit.ajan);
  const onceki = nasil === 'yeni' ? {} : ajan!;

  // 2. Araçlar: yalnız kayıttaki kimlikler; ElevenLabs'te silinen yeniden oluşur
  const bulunan = new Map<string, { id: string; tool_config: Json }>();
  await Promise.all(
    KASA_ARACLARI.map(async ({ name }) => {
      const id = kayit.araclar[name];
      const t = id ? await istemci.aracGetir(id) : null;
      if (id && t && t.name === name) bulunan.set(name, { id, tool_config: t });
    }),
  );
  for (const { id } of bulunan.values()) izinler.tools.add(id);
  kayit.araclar = Object.fromEntries([...bulunan].map(([ad, x]) => [ad, x.id]));
  const { kimlikler, yeni, degisen } = await araclariKur(istemci, kapi, KASA_ARACLARI, (ad) => bulunan.get(ad), async (ad, id) => {
    if (!KIMLIK.test(id) || korunanMi(id, korunan)) throw new KurulumDurdu('ElevenLabs yeni aracın kimliğini vermedi');
    kayit.araclar[ad] = id;
    izinler.tools.add(id);
    await kaydet();
  });

  // 3. Ajanın yönetilen alanları: yalnız tutmayanlar yazılır
  const etiketler = [...new Set([...metinler(ajan?.tags), KASA_ETIKETI, isaret])];
  const alanlar = kasaAlanlari(kimlikler, etiketler, ayar, ajan ?? {}, kayit.yazilanSes);
  const eksik = (a: Json) => alanlar.filter((x) => !alanTutar(x, a));
  const ayarlar = degisiklikler(eksik(onceki), onceki);
  const yazilacak = eksik(ajan ?? {});
  if (!g.kuru && yazilacak.length) await ajaniYaz(istemci, kapi, kayit.ajan!, yazilacak);

  const plan: KasaKurulumPlani = {
    ajan: nasil,
    ajanAdi: typeof ajan?.name === 'string' && ajan.name ? ajan.name.slice(0, 80) : KASA_AJAN_ADI,
    oncekiYok,
    ortamAtlandi,
    yeniAraclar: yeni,
    degisenAraclar: degisen,
    ayniAraclar: KASA_ARACLARI.length - yeni - degisen,
    ayarlar,
    izin: g.kuru ? await istemci.yazmaIzni() : 'var',
    // Ajanda fark yokken kaydın sürümü eskiyse de onaylanabilir (yalnız kayıt yenilenir): yoksa kart "Güncelle"de kalırdı
    degisiklikVar: nasil !== 'var' || yeni + degisen > 0 || ayarlar.length > 0 || !kayit.etkin || kayit.surum !== kurulumSurumu(ayar),
    // Ajanın yönetilen alanlarının bugünkü değerleri de özettedir: istem gibi değeri ekranda yazılmayan bir alan
    // önizlemeden sonra değiştiyse de yeni önizleme istenir
    onay: createHash('sha256')
      .update(JSON.stringify([kurulumSurumu(ayar), nasil, nasil === 'yeni' ? null : kayit.ajan, yeni, degisen, ayarlar, alanlar.map((x) => [x.yol, sirali(oku(onceki, x.yol))])]))
      .digest('hex')
      .slice(0, 24),
  };
  if (g.kuru) return { plan, etkin: kayit.etkin, tutmayan: [] };

  // 4. Geri oku: tutmayan ayar söylenir, güvenlik ayarı tutmazsa ajan etkinleşmez
  const son = await istemci.ajanGetir(kayit.ajan!);
  if (!son) throw new KurulumDurdu('Ajan geri okunamadı');
  const tutmayan = [...new Set(eksik(son).map((x) => x.kod))];
  const etkin = !tutmayan.some((k) => GUVENLIK_KODLARI.includes(k));
  const sesYazildi = alanlar.some((x) => x.yol === SES_YOLU) && oku(son, SES_YOLU) === ayar.sesKimligi;
  Object.assign(kayit, { etkin, ses: etkin && !tutmayan.some((k) => SES_KODLARI.includes(k)), ...(sesYazildi ? { yazilanSes: ayar.sesKimligi } : {}), surum: kurulumSurumu(ayar), at: g.now, kim: g.kim });
  await kaydet();
  return { plan, etkin: kayit.etkin, tutmayan };
}

/** Önizleme satırları: ayar başına bir satır, değeri `goster`'li alanından */
function degisiklikler(eksik: readonly Alan[], onceki: Json): KasaAyarDegisikligi[] {
  const out = new Map<KasaAyarKodu, KasaAyarDegisikligi>();
  for (const x of eksik) {
    const v = oku(onceki, x.yol);
    if (!out.has(x.kod) || x.goster) out.set(x.kod, { kod: x.kod, eski: x.goster && v !== undefined ? x.goster(v) : null, yeni: x.goster ? x.goster(x.deger) : null });
  }
  return [...out.values()];
}

/**
 * Ajanın alanlarını yazar: önce hepsi tek istekte. ElevenLabs gövdeyi reddederse (400, 422) zorunlular birlikte, öbürleri
 * ayar ayar yazılır: reddedilen denemelik ayar atlanır (geri okumada tutmayan diye çıkar), zorunlular reddedilirse durur
 */
async function ajaniYaz(istemci: KurulumIstemcisi, kapi: YazmaKapisi, ajanId: string, alanlar: readonly Alan[]): Promise<void> {
  const yaz = async (parca: readonly Alan[]) => {
    if (!parca.length) return;
    const govde = govdeKur(parca);
    await kapi.yaz({ yontem: 'PATCH', yol: `/v1/convai/agents/${ajanId}`, alanlar: parca.map((x) => x.yol), govde }, () => istemci.ajanGuncelle(ajanId, govde), undefined);
  };
  const reddedildi = (e: unknown) => e instanceof ApiHatasi && (e.status === 400 || e.status === 422);
  try {
    return await yaz(alanlar);
  } catch (e) {
    if (!reddedildi(e)) throw e;
  }
  await yaz(alanlar.filter((x) => x.zorunlu));
  const denemelik = alanlar.filter((x) => !x.zorunlu);
  for (const kod of new Set(denemelik.map((x) => x.kod))) {
    try {
      await yaz(denemelik.filter((x) => x.kod === kod));
    } catch (e) {
      if (!reddedildi(e)) throw e;
    }
  }
}
